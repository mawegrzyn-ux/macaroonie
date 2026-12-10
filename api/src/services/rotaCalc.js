// src/services/rotaCalc.js
//
// The one implementation of rota maths: hours, pay, tip points and tip
// shares for a venue's week. Pure functions, no DB access. Used by
// routes/rota.js for GET /pay and POST /fill-wages, so the figures on the
// Rota page and the wages it writes can never disagree.
//
// Times are "HH:MM" or "HH:MM:SS" strings. A range whose end is at or
// before its start runs past midnight (end + 24h). Everything is compared
// in minutes from the start of the work date, so a 18:00-02:00 shift is
// [1080, 1560).
//
// Rules:
//   Day-parts entry (shift_id set): counts that whole shift.
//   Hourly entry (start/end set):   counts its own minutes; for each shift
//     it overlaps, that shift counts in proportion (overlap / shift length).
//     A shift switched off that week (is_active false, the week's own rule,
//     migration 342) isn't overlapped: its minutes are outside every shift.
//     A day-parts entry naming it still counts it.
//
//   Status (rota_entries.status, migration 129):
//     on    worked: hours, pay and tip points.
//     pto   paid time off: paid exactly like working it (hourly minutes,
//           day / shift counts), but no tip points and not worked hours.
//     sick, uto, abs  unpaid, no points; reported in absence_hours only.
//   hours = worked (on) hours; paid_hours = on + pto (what fill-wages writes).
//
//   Points  = sum(shift.points x fraction worked) x role multiplier
//             + the week's point moves + its +/- point taps
//             (points_nudge, migration 151). Never below 0 for sharing.
//   Pay:
//     hourly             minutes in a shift at that shift's hourly rate
//                        (staff_shift_rates, else default_rate); minutes
//                        outside every shift at default_rate.
//     fixed / week       default_rate if the person works at all that week.
//     fixed / day        default_rate x days worked.
//     fixed / shift      sum(shift amount x fraction worked); shift amount =
//                        staff_shift_rates.rate, else default_rate.
//     A pay_override for the week replaces the computed pay (base_pay).
//   Pay adjustments (rota_pay_adjustments, migration 137) then apply:
//     pay = base_pay + extra - deductions + advance - advance_repay
//           + carried_owed, never below 0 (pay_shortfall = what didn't fit).
//     pay is then split by the person's pay method (cash_staff.pay_method,
//     migration 140) into bank_pay and cash_pay by shared/payMethod.js.
//     advance is cash given early this week; its advance_repay row sits in
//     the next week. carried_owed is what last week's Cash Recon wage row
//     left unpaid (total - cash paid, part-paid rows only), passed in by
//     the route.
//   Tip pots (tip_pots, migration 108): each pot's gross is its allocated
//   service charge sources plus its manual lines for the week. A line is £
//   (kind 'amount') or % (kind 'percent', migration 115); either may be
//   negative. Percent lines are a % of sources + £ lines (never below 0),
//   so they never compound with each other. The gross never goes below 0.
//   Surcharges (migration 116, e.g. card fees then tax) are applied in order,
//   each taking its pct off what is left after the ones before it, so they
//   stack; what is left (total) is what gets shared. By the pot's distribution:
//     house   kept by the house, nobody gets a share.
//     points  pot x person's points / everyone's points, then rounded to a
//             multiple of tipRounding.to (nearest / up / down) when set.
//     manual  whatever payroll entered per person for that pot.
//   Tip moves (rota_tip_moves, migration 113): each move takes points or £
//   from one person and gives it to one or more others. Migration 117 adds
//   one-sided adjustments: action 'add' gives the lines extra (a bonus) and
//   'remove' takes the lines' amounts off those people; nobody else gains or
//   loses. They are summed into
//   points_adjustment (added to earned points, floored at 0) and
//   tip_adjustment (£). A person's tip_share is the sum of their shares
//   across pots plus tip_adjustment plus tip_unallocated, never below 0.
//   points_nudge (migration 151) is the person's net +/- point tap, half a
//   point each. A minus tap puts half a point in the week's spare points, a
//   plus tap gives one out of them, like the £ taps. Spare points still count
//   when a points pot is shared, so taking points off someone changes nobody
//   else's share: what the spare points are worth stays unallocated
//   (each pot's `unallocated`, totals.tips_unallocated_points).
//   carriedIn is what was left unallocated in earlier weeks (£ plus what
//   spare points were worth), passed in by the route: it adds to this week's
//   £ unallocated pot, and totals.tips_carry_out is what goes on to next week.
//   tip_unallocated (migration 119) is the person's net +/- nudge: a minus
//   tap moves money from them to the week's unallocated pot, a plus tap
//   moves it back out to someone. totals.tips_unallocated is what is left
//   in that pot (minus the sum of everyone's nudges). Each pot
//   reports distributed and difference (distributed - total): rounding can
//   push a points pot slightly over or under; a manual pot is under while
//   not everything has been handed out.
//   Paying tips out (migration 143): each pot is paid in cash or by bank
//   (payout_method). payout_to 'shares' pays every person their own share
//   of the pot that way; 'people' pays the whole pot to the payees picked
//   for the week, split equally: its real total for a points pot (so a bank
//   transfer is exactly the money that came in, whatever the shares rounded
//   to), what was entered (`distributed`) for a manual pot. Each
//   person must still receive their tip_share overall, so the difference
//   (tip_share - what the pots paid them) is settled in cash, or by bank
//   when no pot is paid in cash: tip_balance. That also pays out tip moves
//   and nudges, which belong to no pot.
//   tip_cash comes out below 0 when the bank pots paid someone more than
//   their tip_share (a pot paid to them, or a bank share they then moved
//   on, took out or tapped away): they hand that much on. tip_bank is never
//   below 0.
//   Pots with no payees for the week are paid as shares (no_payees).
//   What stays (RR2): tips_cash_left = the non-house pots paid in cash (their
//   total) less everyone's tip_cash, signed (money handed on counts as paid
//   back); tips_bank_left the same for bank. Below 0 means more is paid that
//   way than those pots hold. They add up to: left over - paid over (points
//   pots), + not shared - typed over (manual pots), + taken out - added,
//   + set aside (this week's net £ taps) + what spare points hold, - what the
//   £0 floor on a person's tips paid. Nothing is moved: shown only. Money is
//   handed on only in the cash, and only when settled in cash: every pot pays
//   a person 0 or more and the settling channel takes the balance.

import { splitPay } from '../../../shared/payMethod.js'

export function toMinutes(t) {
  if (t == null) return null
  const [h, m] = String(t).split(':').map(Number)
  return h * 60 + (m || 0)
}

/** [start, end) in minutes; end past midnight when end <= start. */
export function span(start, end) {
  const s = toMinutes(start)
  let e = toMinutes(end)
  if (e <= s) e += 24 * 60
  return [s, e]
}

function overlap([a1, a2], [b1, b2]) {
  return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1))
}

const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100
const num = v => (v == null || v === '' ? 0 : Number(v) || 0)

/** `amount` split into n parts in whole pence, the odd pence to the first parts. */
export function splitPence(amount, n) {
  if (n <= 0) return []
  const pence = Math.round(num(amount) * 100)
  const each = Math.trunc(pence / n)
  let rest = pence - each * n
  return Array.from({ length: n }, () => {
    const step = rest > 0 ? 1 : rest < 0 ? -1 : 0
    rest -= step
    return (each + step) / 100
  })
}

/**
 * Round an amount to a multiple of `to` (e.g. 0.5, 1, 5), in whole pence so
 * floating point never produces 12.499999. mode: 'nearest' | 'up' | 'down'.
 * No `to` (null / 0) = to the penny.
 */
export function roundTip(amount, to, mode = 'nearest') {
  const pence = Math.round(num(amount) * 100)
  const unit = Math.round(num(to) * 100)
  if (!unit || unit <= 0) return pence / 100
  const q = pence / unit
  const n = mode === 'up' ? Math.ceil(q - 1e-9) : mode === 'down' ? Math.floor(q + 1e-9) : Math.round(q)
  return (n * unit) / 100
}

/** Shifts by id, each with its span in minutes: what entryPieces() reads. */
export function shiftIndex(shifts) {
  return new Map(shifts.map(s => [s.id, { ...s, span: span(s.start_time, s.end_time) }]))
}

/**
 * One rota entry's pieces of work: each shift it covers ({ shift, minutes,
 * fraction }) and its minutes outside every shift (loose); minutes is all of
 * them. A shift entry is that whole shift, even one switched off; a period
 * counts its own minutes, and each shift on that week (is_active not false)
 * it overlaps in proportion. null when the entry's shift is no longer there.
 */
export function entryPieces(e, shiftById) {
  const pieces = []
  let loose = 0
  if (e.shift_id) {
    const sh = shiftById.get(e.shift_id)
    if (!sh) return null
    pieces.push({ shift: sh, minutes: sh.span[1] - sh.span[0], fraction: 1 })
  } else {
    const period = span(e.start_time, e.end_time)
    const total = period[1] - period[0]
    let inShifts = 0
    for (const sh of shiftById.values()) {
      if (sh.is_active === false) continue
      const len = sh.span[1] - sh.span[0]
      const ov = overlap(period, sh.span)
      if (ov > 0 && len > 0) {
        pieces.push({ shift: sh, minutes: ov, fraction: ov / len })
        inShifts += ov
      }
    }
    loose = Math.max(0, total - inShifts)
  }
  return { pieces, loose, minutes: pieces.reduce((t, pc) => t + pc.minutes, 0) + loose }
}

const STATUSES = ['on', 'pto', 'sick', 'uto', 'abs']

/**
 * Each person's day on the rota, by the minutes rules computeRotaWeek()
 * counts a week by: [{ staff_id, date, entries, minutes: { on, pto, sick,
 * uto, abs }, worked, paid, kind }]. worked / paid are what the week counts
 * as a day worked / paid (an entry whose shift is gone still counts its
 * day); kind is what the day was: worked when anything was, else the time
 * off with the most minutes (ties in the order holiday, sick, unpaid,
 * absent), else the first entry's.
 */
export function computeRotaDays({ shifts, entries }) {
  const shiftById = shiftIndex(shifts)
  const days = new Map()
  for (const e of entries) {
    const status = STATUSES.includes(e.status) ? e.status : 'on'
    const date = String(e.work_date).slice(0, 10)
    const key = e.staff_id + '|' + date
    let d = days.get(key)
    if (!d) {
      d = { staff_id: e.staff_id, date, entries: 0, minutes: { on: 0, pto: 0, sick: 0, uto: 0, abs: 0 }, worked: false, paid: false, first: status }
      days.set(key, d)
    }
    d.entries++
    if (status === 'on') d.worked = true
    if (status === 'on' || status === 'pto') d.paid = true
    const work = entryPieces(e, shiftById)
    if (work) d.minutes[status] += work.minutes
  }
  return [...days.values()].map(({ first, ...d }) => {
    let kind = d.worked ? 'on' : null
    if (!kind) {
      for (const s of STATUSES.slice(1)) if (d.minutes[s] > 0 && (!kind || d.minutes[s] > d.minutes[kind])) kind = s
    }
    return { ...d, kind: kind || first }
  })
}

/** True when any two hourly periods (same person, same day) overlap. */
export function periodsOverlap(periods) {
  const spans = periods.map(p => span(p.start_time, p.end_time)).sort((a, b) => a[0] - b[0])
  for (let i = 1; i < spans.length; i++) {
    if (spans[i][0] < spans[i - 1][1]) return true
  }
  return false
}

/**
 * @param {object} p
 * @param {Array}  p.shifts     rota_shifts rows as they were that week (all, incl. ones
 *                              switched off, so day-parts entries naming them still price)
 * @param {Array}  p.staff      cash_staff rows + role_multiplier + shift_rates {shift_id: rate}
 * @param {Array}  p.entries    rota_entries rows for the week
 * @param {Array}  p.weekStaff  rota_week_staff rows (pay_override, tip_unallocated, points_nudge)
 * @param {Array}  p.moves      tip moves [{ kind: 'points'|'money', action: 'move'|'add'|'remove', from_staff_id, lines: [{ to_staff_id, amount }] }]
 * @param {number} p.tipPot     amount to share out
 */
export function computeRotaWeek({ shifts, staff, entries, weekStaff = [], moves = [], pots = [], tipRounding = null, payAdjustments = [], carriedOwed = {}, carriedIn = 0 }) {
  const shiftById = shiftIndex(shifts)
  const adjByStaff = new Map(weekStaff.map(w => [w.staff_id, w]))
  const moved = { points: new Map(), money: new Map() }
  const bump = (map, id, v) => map.set(id, (map.get(id) ?? 0) + v)
  const adjusted = { added: 0, removed: 0 }   // £ added / taken out (not moves)
  for (const m of moves) {
    const map = moved[m.kind]
    if (!map) continue
    const action = m.action ?? 'move'
    for (const l of m.lines ?? []) {
      const a = num(l.amount)
      if (action === 'remove') {
        bump(map, l.to_staff_id, -a)
        if (m.kind === 'money') adjusted.removed += a
      } else {
        bump(map, l.to_staff_id, a)
        if (action === 'move') bump(map, m.from_staff_id, -a)
        else if (m.kind === 'money') adjusted.added += a
      }
    }
  }

  const rows = staff.map(st => {
    const mine = entries.filter(e => e.staff_id === st.id)
    const rates = st.shift_rates ?? {}
    const multiplier = st.role_multiplier == null ? 1 : num(st.role_multiplier)
    const payType = st.pay_type ?? 'fixed'
    const basis = st.pay_basis ?? 'week'
    const defaultRate = num(st.default_rate)

    let minutes = 0          // worked (on)
    let paidMinutes = 0      // on + pto
    const absenceMinutes = { sick: 0, pto: 0, uto: 0, abs: 0 }
    let basePoints = 0
    let pay = 0
    const days = new Set()       // days worked (on)
    const paidDays = new Set()   // days paid (on or pto)
    // fraction of each shift worked, summed over the week, for display
    const shiftFractions = {}

    for (const e of mine) {
      const status = e.status ?? 'on'
      const worked = status === 'on'
      const paid = worked || status === 'pto'
      const day = String(e.work_date).slice(0, 10)
      if (worked) days.add(day)
      if (paid) paidDays.add(day)
      // Pieces of work: { shift, minutes, fraction } plus unassigned minutes.
      const work = entryPieces(e, shiftById)
      if (!work) continue
      const { pieces, loose } = work

      const entryMinutes = work.minutes
      if (!worked) absenceMinutes[status] = (absenceMinutes[status] ?? 0) + entryMinutes
      if (!paid) continue
      paidMinutes += entryMinutes
      if (worked) minutes += entryMinutes

      for (const pc of pieces) {
        if (worked) {
          basePoints += num(pc.shift.points) * pc.fraction
          shiftFractions[pc.shift.id] = (shiftFractions[pc.shift.id] ?? 0) + pc.fraction
        }
        if (payType === 'hourly') {
          const hourly = rates[pc.shift.id] != null ? num(rates[pc.shift.id]) : defaultRate
          pay += (pc.minutes / 60) * hourly
        } else if (basis === 'shift') {
          const amount = rates[pc.shift.id] != null ? num(rates[pc.shift.id]) : defaultRate
          pay += amount * pc.fraction
        }
      }
      if (payType === 'hourly') pay += (loose / 60) * defaultRate
    }

    if (payType !== 'hourly') {
      if (basis === 'week') pay = paidDays.size > 0 ? defaultRate : 0
      if (basis === 'day') pay = defaultRate * paidDays.size
    }

    const adj = adjByStaff.get(st.id)
    const points = round2(basePoints * multiplier)
    const adjustment = round2(moved.points.get(st.id) ?? 0)
    const nudge = round2(num(adj?.points_nudge))
    const computedPay = round2(pay)
    const payOverride = adj?.pay_override == null ? null : round2(num(adj.pay_override))
    const basePay = payOverride ?? computedPay
    const myAdj = payAdjustments.filter(a => a.staff_id === st.id)
    const sumKind = k => round2(myAdj.filter(a => a.kind === k).reduce((s, a) => s + num(a.amount), 0))
    const extra = sumKind('extra'), deductions = sumKind('deduction')
    const advance = sumKind('advance'), advanceRepay = sumKind('advance_repay')
    const owed = round2(num(carriedOwed[st.id]))
    const rawPay = round2(basePay + extra - deductions + advance - advanceRepay + owed)
    const payMethod = st.pay_method ?? 'cash'
    const split = splitPay(Math.max(0, rawPay), payMethod, st.bank_amount)

    return {
      staff_id:        st.id,
      name:            st.name,
      role_name:       st.role_name ?? null,
      role_multiplier: multiplier,
      pay_type:        payType,
      pay_basis:       basis,
      days_worked:     days.size,
      entry_count:     mine.length,
      hours:           round2(minutes / 60),
      paid_hours:      round2(paidMinutes / 60),
      paid_days:       paidDays.size,
      absence_hours:   Object.fromEntries(Object.entries(absenceMinutes).map(([k, m]) => [k, round2(m / 60)])),
      shift_fractions: shiftFractions,
      computed_pay:    computedPay,
      pay_override:    payOverride,
      base_pay:        basePay,
      adjustments:     myAdj.map(a => ({ id: a.id, kind: a.kind, amount: round2(num(a.amount)), note: a.note ?? null, source_id: a.source_id ?? null })),
      extra_pay:       extra,
      deductions,
      advance,
      advance_repay:   advanceRepay,
      carried_owed:    owed,
      pay:             Math.max(0, rawPay),
      pay_shortfall:   rawPay < 0 ? round2(-rawPay) : 0,
      pay_method:      payMethod,
      bank_pay:        split.bank,
      cash_pay:        split.cash,
      base_points:     points,
      points_adjustment: adjustment,
      points_nudge:    nudge,
      tip_adjustment:  round2(moved.money.get(st.id) ?? 0),
      tip_unallocated: round2(num(adj?.tip_unallocated)),
      points:          round2(Math.max(0, points + adjustment + nudge)),
    }
  })

  const totalPoints = round2(rows.reduce((s, r) => s + r.points, 0))
  // Spare points (minus taps not given out again) still take their part of
  // each points pot; that part stays unallocated.
  const sparePoints = round2(Math.max(0, -weekStaff.reduce((s, w) => s + num(w.points_nudge), 0)))
  const shareBase = round2(totalPoints + sparePoints)
  const roundTo = tipRounding?.to ? num(tipRounding.to) : null
  const roundMode = tipRounding?.mode ?? 'nearest'
  for (const r of rows) { r.pot_shares = {}; r.pot_shares_exact = {}; r.tip_share = 0 }

  const potSummaries = pots.map(pot => {
    const sourcesTotal = round2(num(pot.sources_total))
    const raw = (pot.lines ?? []).map(l => ({ ...l, kind: l.kind === 'percent' ? 'percent' : 'amount', amount: round2(num(l.amount)) }))
    // £ lines first; % lines are a percentage of sources + £ lines.
    const base = round2(Math.max(0, sourcesTotal + raw.filter(l => l.kind === 'amount').reduce((s, l) => s + l.amount, 0)))
    const lines = raw.map(l => ({ ...l, value: l.kind === 'percent' ? round2(base * l.amount / 100) : l.amount }))
    const gross = round2(Math.max(0, lines.reduce((s, l) => s + l.value, sourcesTotal)))
    let remaining = gross
    const surcharges = (Array.isArray(pot.surcharges) ? pot.surcharges : []).map(s => {
      const pct = Math.min(100, Math.max(0, num(s.pct)))
      const amount = round2(remaining * pct / 100)
      remaining = round2(remaining - amount)
      return { name: s.name || null, pct, amount }
    })
    const surcharge = round2(gross - remaining)
    const total = remaining   // available to share
    let distributed = 0
    let unallocated = 0
    if (pot.distribution === 'points') {
      let exactSum = 0
      for (const r of rows) {
        const exact = shareBase > 0 ? round2(total * r.points / shareBase) : 0
        const share = roundTo ? roundTip(exact, roundTo, roundMode) : exact
        r.pot_shares_exact[pot.id] = exact
        r.pot_shares[pot.id] = share
        distributed += share
        exactSum += exact
      }
      // The spare points' part is what people's exact shares leave, so the
      // odd penny goes with it rather than showing as left over.
      if (sparePoints > 0 && shareBase > 0) unallocated = round2(Math.max(0, total - exactSum))
    } else if (pot.distribution === 'manual') {
      const manual = pot.manual ?? {}
      for (const r of rows) {
        const share = round2(num(manual[r.staff_id]))
        r.pot_shares[pot.id] = share
        distributed += share
      }
    }
    distributed = round2(distributed)
    return {
      id: pot.id,
      name: pot.name,
      distribution: pot.distribution,
      sources_total: sourcesTotal,
      sources: pot.sources ?? [],
      lines,
      gross,
      surcharges,
      surcharge,
      total,
      distributed,
      unallocated,
      kept_by_house: pot.distribution === 'house' ? total : 0,
      difference: pot.distribution === 'house' ? 0 : round2(distributed + unallocated - total),
    }
  })
  for (const r of rows) {
    r.tip_share_from_pots = round2(Object.values(r.pot_shares).reduce((s, v) => s + v, 0))
    r.tip_share = round2(Math.max(0, r.tip_share_from_pots + r.tip_adjustment + r.tip_unallocated))
  }

  // Paying out: what each pot pays whom, in cash or by bank.
  const rowById = new Map(rows.map(r => [r.staff_id, r]))
  const paid = new Map(rows.map(r => [r.staff_id, { cash: 0, bank: 0 }]))
  pots.forEach((pot, i) => {
    const summary = potSummaries[i]
    const method = pot.payout_method === 'bank' ? 'bank' : 'cash'
    const wantsPeople = pot.payout_to === 'people'
    summary.payout_method = method
    summary.payout_to = wantsPeople ? 'people' : 'shares'
    summary.payees = []
    summary.no_payees = false
    if (pot.distribution === 'house') return
    const payees = wantsPeople ? [...new Set(pot.payees ?? [])].filter(id => rowById.has(id)) : []
    if (payees.length) {
      const amount = pot.distribution === 'manual' ? summary.distributed : round2(summary.total - summary.unallocated)
      summary.paid_to_people = amount
      splitPence(amount, payees.length).forEach((amount, k) => {
        paid.get(payees[k])[method] += amount
        summary.payees.push({ staff_id: payees[k], name: rowById.get(payees[k]).name, amount })
      })
    } else {
      summary.no_payees = wantsPeople
      for (const r of rows) paid.get(r.staff_id)[method] += r.pot_shares[pot.id] ?? 0
    }
  })
  const settleIn = pots.some(p => p.distribution !== 'house' && p.payout_method !== 'bank') ? 'cash' : 'bank'
  for (const r of rows) {
    const got = paid.get(r.staff_id)
    const balance = round2(r.tip_share - got.cash - got.bank)
    r.tip_balance = balance
    r.tip_cash = round2(got.cash + (settleIn === 'cash' ? balance : 0))
    r.tip_bank = round2(got.bank + (settleIn === 'bank' ? balance : 0))
  }

  const unallocatedMoney = round2(num(carriedIn) - rows.reduce((s, r) => s + r.tip_unallocated, 0))
  const unallocatedPoints = round2(potSummaries.reduce((s, p) => s + p.unallocated, 0))

  // What stays in the cash or bank after paying out (RR2): each channel's pots
  // (house pots aside) against what people are paid that way, SIGNED, so money
  // a person hands on counts as paid back. In whole pence, never float sums.
  const pn = n => Math.round(num(n) * 100)
  const sharedPots = potSummaries.filter(s => s.distribution !== 'house')
  const inBy = m => sharedPots.filter(s => s.payout_method === m).reduce((t, s) => t + pn(s.total), 0)
  const cashIn = inBy('cash'), bankIn = inBy('bank')
  const cashOut = rows.reduce((t, r) => t + pn(r.tip_cash), 0)
  const bankOut = rows.reduce((t, r) => t + pn(r.tip_bank), 0)
  const off = (dist, sign) => sharedPots.filter(s => s.distribution === dist)
    .reduce((t, s) => t + Math.max(0, sign * pn(s.difference)), 0)
  const floored = rows.reduce((t, r) =>
    t + Math.max(0, -(pn(r.tip_share_from_pots) + pn(r.tip_adjustment) + pn(r.tip_unallocated))), 0)
  const setAside = 0 - rows.reduce((t, r) => t + pn(r.tip_unallocated), 0)   // 0 - x, never -x: no -0

  return {
    rows,
    pots: potSummaries,
    totals: {
      hours:  round2(rows.reduce((s, r) => s + r.hours, 0)),
      paid_hours: round2(rows.reduce((s, r) => s + r.paid_hours, 0)),
      pay:    round2(rows.reduce((s, r) => s + r.pay, 0)),
      pay_bank: round2(rows.reduce((s, r) => s + r.bank_pay, 0)),
      pay_cash: round2(rows.reduce((s, r) => s + r.cash_pay, 0)),
      points: totalPoints,
      tips_gross:  round2(potSummaries.reduce((s, p) => s + p.gross, 0)),
      surcharges:  round2(potSummaries.reduce((s, p) => s + p.surcharge, 0)),
      tips_in:     round2(potSummaries.reduce((s, p) => s + p.total, 0)),
      tips_shared: round2(rows.reduce((s, r) => s + r.tip_share, 0)),
      kept_by_house: round2(potSummaries.reduce((s, p) => s + p.kept_by_house, 0)),
      tips_added:    round2(adjusted.added),
      tips_taken_out: round2(adjusted.removed),
      tips_carried_in: round2(num(carriedIn)),
      tips_unallocated: unallocatedMoney,
      points_unallocated: sparePoints,
      tips_unallocated_points: unallocatedPoints,
      tips_carry_out: round2(unallocatedMoney + unallocatedPoints),
      tips_bank:      round2(rows.reduce((s, r) => s + r.tip_bank, 0)),
      tips_cash:      round2(rows.reduce((s, r) => s + Math.max(0, r.tip_cash), 0)),
      tips_handed_on: round2(rows.reduce((s, r) => s + Math.max(0, -r.tip_cash) + Math.max(0, -r.tip_bank), 0)),
      tips_cash_in:    cashIn / 100,
      tips_bank_in:    bankIn / 100,
      tips_cash_left:  (cashIn - cashOut) / 100,
      tips_bank_left:  (bankIn - bankOut) / 100,
      tips_left_over:  off('points', -1) / 100,
      tips_paid_over:  off('points', 1) / 100,
      tips_not_shared: off('manual', -1) / 100,
      tips_typed_over: off('manual', 1) / 100,
      tips_set_aside:  setAside / 100,
      tips_floored:    floored / 100,
    },
    tip_settled_in: settleIn,
    tip_rounding: roundTo ? { to: roundTo, mode: roundMode } : null,
  }
}
