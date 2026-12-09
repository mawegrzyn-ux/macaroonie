// src/services/rotaRules.js
//
// Rota rules by week (migration 342, RR1): a tip or pay rule changed from a
// week applies to that week and the weeks after it; earlier weeks keep the
// rule they had.
//
// Each rule field of a subject (a shift, role, person, person and shift,
// tip pot, service charge source, or the group for tip rounding) keeps a
// timeline in rota_rule_changes: rows of (from_week, value). A week uses
// the row with the latest from_week on or before its Monday. A field with
// no rows uses its live column in every week, as every rule did before. The
// live column always holds this week's value (no change is ever made for a
// later week), so readers of "the rule as set up now" stay right.
// '-infinity' (from '' here) is the value before the field's first change.
//
//   RULES                the registry: each rule's subject, label, Zod value
//                        schema, readTail() (the live column) and writeTail()
//   timelines(rows)      Map 'rule|subjectKey' -> [{ id, from, value }], sorted
//   valueAt(...)         a field's value in the week of a Monday
//   normalise(list)      equal neighbours merged, a lone '-infinity' row dropped
//   sameTimeline(...)    two timelines give every week the same value
//   nextTimeline(...)    a field's timeline after a change (pure)
//   withoutPot(potId, { on })
//                        a source's timeline with a pot taken out of it from
//                        a week (a pot switched off or deleted; pure), never
//                        left feeding a pot that is off (offPotsOut(),
//                        potOffFrom(), the pots' On from potsOn())
//   RULE_GROUPS          rules that change together (a person's pay: pay
//                        type, basis, rate and own shift rates; groupOf(),
//                        ownerOf()): setRules() fills in the ones a change
//                        leaves out, removeRuleChange() takes a week's
//                        changes of the group away together
//   tookOf(), tookTimeline(), sameTook(), restoreFrom()
//                        a source's timeline from a week on as the bin's
//                        switch-off records it on its Off row (took), so
//                        the Off's undo can put it back
//   noneFrom(...)        the first week a source feeds no pot after a change
//                        and fed one before it
//   thisWeekFor(...)     this week's Monday, in the venue's (or first venue's) zone
//   fromWeekFor(...)     the week a change starts from (default this week)
//   setRules(...)        the one writer: dry run, impact, rows, live column
//   removeRuleChange()   undo a change (a person's pay: the week's whole pay;
//                        a pot's On: its sources as switching it off leaves
//                        them; a pot's Off: its sources as they were before
//                        the switch-off, from what it recorded, took), with
//                        a dry run; one that moves no week is refused
//                        (blocked)
//   changeWeek(...)      the first week two timelines differ in, else null
//   wcText(monday)       "w/c 7 Dec 2026"
//   ruleImpact(...)      the rota weeks and wage lists a change reaches
//   potScWeeks(), carryWeeks(), partPaid()
//                        what counts as a week with tips from Cash Recon, and
//                        a wage left part paid (one definition, shared with
//                        owedRows in rotaWeeks.js and the reports'
//                        candidateWeeks())
//
// Readers resolve a week's rules through loadRuleBook() / rulesAt() and
// loadRotaWeeks() (services/rotaWeeks.js), never from the live columns.
// Everything here is pure apart from the writers, and nothing here imports
// rotaWeeks.js (which imports this file).

import { z } from 'zod'
import { httpError } from '../middleware/error.js'
import { whoDid } from '../middleware/sharedDevice.js'
import { addDays, isYmd, mondayOf, todayIn } from '../../../shared/reports/period.js'
import { cleanSurcharges } from '../../../shared/tipPots.js'

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$|^24:00(:00)?$/
const UUID = z.string().uuid()
const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100

// Surcharges as stored (blank names null, 0% rows dropped): the one rule is
// shared/tipPots.js, which the admin's pot editor uses too.
export { cleanSurcharges }

// ── Value schemas (what a row's value and a live column hold) ─────────────

// A number, or one written in a string as the route bodies' z.coerce takes
// it; never null or '' (which z.coerce would take as 0).
const toNumber = v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v)
// Numbers as the numeric(..., 2) columns keep them.
const Num = max => z.preprocess(toNumber, z.number().min(0).max(max)).transform(round2)
// Times as Postgres prints a time column: 'HH:MM:SS'.
const Time = z.string().regex(TIME_RE).transform(t => (t.length === 5 ? t + ':00' : t))

const VALUES = {
  tip_round_to:   z.preprocess(toNumber, z.number().min(0.01).max(1000)).transform(round2).nullable(),
  tip_round_mode: z.enum(['nearest', 'up', 'down']),
  points:         Num(100),
  time:           Time,
  active:         z.boolean(),
  multiplier:     Num(100),
  roleId:         UUID.nullable(),
  payType:        z.enum(['hourly', 'fixed']),
  payBasis:       z.enum(['week', 'day', 'shift']),
  money:          Num(1_000_000).nullable(),
  payMethod:      z.enum(['cash', 'bank', 'split']),
  distribution:   z.enum(['house', 'points', 'manual']),
  surcharges:     z.array(z.object({
    name: z.string().trim().max(60).nullable().optional(),
    pct:  z.coerce.number().min(0).max(100),
  })).max(10).transform(cleanSurcharges),
  payoutMethod:   z.enum(['cash', 'bank']),
  payoutTo:       z.enum(['shares', 'people']),
  potId:          UUID.nullable(),
}

// ── Live columns ──────────────────────────────────────────────────────────

// The group's tip rounding (rota_settings, one row per tenant; no row = the
// column defaults, as loadSettings() gives them).
function settingsColumn(column, fallback) {
  return {
    async readTail(tx, tenantId) {
      const [r] = column === 'tip_round_to'
        ? await tx`SELECT tip_round_to::float8 AS v FROM rota_settings WHERE tenant_id = ${tenantId}`
        : await tx`SELECT tip_round_mode AS v FROM rota_settings WHERE tenant_id = ${tenantId}`
      return r ? r.v : fallback
    },
    async writeTail(tx, tenantId, subj, value) {
      await tx`
        INSERT INTO rota_settings (tenant_id, ${tx(column)}) VALUES (${tenantId}, ${value})
        ON CONFLICT (tenant_id) DO UPDATE SET ${tx(column)} = EXCLUDED.${tx(column)}, updated_at = now()
      `
    },
  }
}

// A column of a subject's own row. cast: 'num' (numeric read as a number),
// 'time' (read as 'HH:MM:SS'), 'json' (jsonb), else as it is.
function rowColumn(table, column, idKey, cast) {
  return {
    async readTail(tx, tenantId, subj) {
      const id = subj[idKey]
      const [r] = cast === 'num'
        ? await tx`SELECT ${tx(column)}::float8 AS v FROM ${tx(table)} WHERE id = ${id} AND tenant_id = ${tenantId}`
        : cast === 'time'
          ? await tx`SELECT ${tx(column)}::text AS v FROM ${tx(table)} WHERE id = ${id} AND tenant_id = ${tenantId}`
          : await tx`SELECT ${tx(column)} AS v FROM ${tx(table)} WHERE id = ${id} AND tenant_id = ${tenantId}`
      return r ? r.v : undefined
    },
    async writeTail(tx, tenantId, subj, value) {
      const v = cast === 'json' ? tx.json(value) : value
      if (table === 'tip_pots') {
        await tx`UPDATE tip_pots SET ${tx(column)} = ${v}, updated_at = now() WHERE id = ${subj[idKey]} AND tenant_id = ${tenantId}`
      } else {
        await tx`UPDATE ${tx(table)} SET ${tx(column)} = ${v} WHERE id = ${subj[idKey]} AND tenant_id = ${tenantId}`
      }
    },
  }
}

// A person's own rate for a shift (staff_shift_rates; null = no own rate).
const shiftRate = {
  async readTail(tx, tenantId, subj) {
    const [[staff], [shift]] = await Promise.all([
      tx`SELECT id FROM cash_staff WHERE id = ${subj.staff_id} AND tenant_id = ${tenantId}`,
      tx`SELECT id FROM rota_shifts WHERE id = ${subj.shift_id} AND tenant_id = ${tenantId}`,
    ])
    if (!staff) throw httpError(404, 'Staff member not found')
    if (!shift) throw httpError(404, 'Shift not found')
    const [r] = await tx`
      SELECT rate::float8 AS v FROM staff_shift_rates
       WHERE staff_id = ${subj.staff_id} AND shift_id = ${subj.shift_id} AND tenant_id = ${tenantId}
    `
    return r ? r.v : null
  },
  async writeTail(tx, tenantId, subj, value) {
    if (value == null) {
      await tx`DELETE FROM staff_shift_rates WHERE staff_id = ${subj.staff_id} AND shift_id = ${subj.shift_id} AND tenant_id = ${tenantId}`
      return
    }
    await tx`
      INSERT INTO staff_shift_rates (tenant_id, staff_id, shift_id, rate)
      VALUES (${tenantId}, ${subj.staff_id}, ${subj.shift_id}, ${value})
      ON CONFLICT (staff_id, shift_id) DO UPDATE SET rate = EXCLUDED.rate
    `
  },
}

// Values that name a row of the tenant's (rule 4).
const ownRole = async (tx, tenantId, id) => {
  if (id == null) return
  const [r] = await tx`SELECT id FROM staff_roles WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!r) throw httpError(404, 'Role not found')
}
const ownPot = async (tx, tenantId, id) => {
  if (id == null) return
  const [r] = await tx`SELECT id FROM tip_pots WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!r) throw httpError(404, 'Tip pot not found')
}

/**
 * Every rule that has a timeline, by its stored name. subject is what the
 * rule belongs to; value checks (and tidies) a value; readTail / writeTail
 * read and write the live column; check, where there is one, refuses a
 * value naming another tenant's row.
 */
export const RULES = {
  tip_round_to:             { subject: 'tenant', label: 'Tip rounding', value: VALUES.tip_round_to, ...settingsColumn('tip_round_to', null) },
  tip_round_mode:           { subject: 'tenant', label: 'Rounding direction', value: VALUES.tip_round_mode, ...settingsColumn('tip_round_mode', 'nearest') },
  'shift.points':           { subject: 'shift', label: 'Points', value: VALUES.points, ...rowColumn('rota_shifts', 'points', 'shift_id', 'num') },
  'shift.start_time':       { subject: 'shift', label: 'Start time', value: VALUES.time, ...rowColumn('rota_shifts', 'start_time', 'shift_id', 'time') },
  'shift.end_time':         { subject: 'shift', label: 'End time', value: VALUES.time, ...rowColumn('rota_shifts', 'end_time', 'shift_id', 'time') },
  'shift.active':           { subject: 'shift', label: 'On the rota', value: VALUES.active, ...rowColumn('rota_shifts', 'is_active', 'shift_id') },
  'role.points_multiplier': { subject: 'role', label: 'Points multiplier', value: VALUES.multiplier, ...rowColumn('staff_roles', 'points_multiplier', 'role_id', 'num') },
  'staff.role_id':          { subject: 'staff', label: 'Role', value: VALUES.roleId, check: ownRole, ...rowColumn('cash_staff', 'role_id', 'staff_id') },
  'staff.pay_type':         { subject: 'staff', label: 'Pay type', value: VALUES.payType, ...rowColumn('cash_staff', 'pay_type', 'staff_id') },
  'staff.pay_basis':        { subject: 'staff', label: 'Paid per', value: VALUES.payBasis, ...rowColumn('cash_staff', 'pay_basis', 'staff_id') },
  'staff.default_rate':     { subject: 'staff', label: 'Rate', value: VALUES.money, ...rowColumn('cash_staff', 'default_rate', 'staff_id', 'num') },
  'staff.pay_method':       { subject: 'staff', label: 'Paid by', value: VALUES.payMethod, ...rowColumn('cash_staff', 'pay_method', 'staff_id') },
  'staff.bank_amount':      { subject: 'staff', label: 'Bank amount', value: VALUES.money, ...rowColumn('cash_staff', 'bank_amount', 'staff_id', 'num') },
  'staff.shift_rate':       { subject: 'staff_shift', label: 'Shift rate', value: VALUES.money, ...shiftRate },
  'pot.distribution':       { subject: 'pot', label: 'Shared by', value: VALUES.distribution, ...rowColumn('tip_pots', 'distribution', 'pot_id') },
  'pot.surcharges':         { subject: 'pot', label: 'Taken off first', value: VALUES.surcharges, ...rowColumn('tip_pots', 'surcharges', 'pot_id', 'json') },
  'pot.payout_method':      { subject: 'pot', label: 'Paid out in', value: VALUES.payoutMethod, ...rowColumn('tip_pots', 'payout_method', 'pot_id') },
  'pot.payout_to':          { subject: 'pot', label: 'Paid out to', value: VALUES.payoutTo, ...rowColumn('tip_pots', 'payout_to', 'pot_id') },
  'pot.active':             { subject: 'pot', label: 'Pot on', value: VALUES.active, ...rowColumn('tip_pots', 'is_active', 'pot_id') },
  'source.pot':             { subject: 'source', label: 'Tip pot', value: VALUES.potId, check: ownPot, ...rowColumn('cash_sc_sources', 'tip_pot_id', 'source_id') },
}

/** The subject columns of each kind of subject. */
export const SUBJECTS = {
  tenant:      [],
  shift:       ['shift_id'],
  role:        ['role_id'],
  staff:       ['staff_id'],
  staff_shift: ['staff_id', 'shift_id'],
  pot:         ['pot_id'],
  source:      ['source_id'],
}
const SUBJECT_COLUMNS = ['shift_id', 'role_id', 'staff_id', 'pot_id', 'source_id']
const NOT_FOUND = {
  shift: 'Shift not found', role: 'Role not found', staff: 'Staff member not found',
  staff_shift: 'Staff member not found', pot: 'Tip pot not found', source: 'Service charge source not found',
}

/** A personal rule (a person's role and pay), which only their own weeks hold. */
export const personal = rule => rule.startsWith('staff.')

/**
 * The rules that can change what the rota pays (pay, bank_pay), so a wage
 * list filled into Cash Recon from the Rota page can go out of date: a
 * person's pay and shift rates, and a shift's times and whether it is on
 * (hourly periods and per-shift pay count the shifts they overlap). Tips
 * never go into the wages fill-wages writes (pay and bank_pay only).
 */
export const PAY_RULES = new Set([
  'staff.pay_type', 'staff.pay_basis', 'staff.default_rate', 'staff.pay_method', 'staff.bank_amount',
  'staff.shift_rate', 'shift.start_time', 'shift.end_time', 'shift.active',
])

/**
 * Rules that are one thing and change together, by owner. A person's pay is
 * their pay type, what a fixed pay is paid per, the rate and their own rate
 * for each shift: computeRotaWeek() reads an own rate in the unit of the pay
 * type (an hourly rate for hourly pay, an amount per shift for fixed pay per
 * shift; fixed pay by the week or day doesn't use it). A rate or an own rate
 * set from an earlier week that replaced only its own later changes would
 * keep a later switch of pay type, and from that switch pay the amount in
 * the other unit. So a change of any part of a person's pay from a week
 * sets every other part to its value in force at that week (the earliest
 * value for every week), which replaces every later change of the whole
 * pay: every week from it pays in one unit (setRules(), filled: true). A
 * filled-in change that moves no week writes nothing, as any other.
 * Removing a change takes the group's changes of the same owner from the
 * same week with it (removeRuleChange()).
 *   name      the group's name
 *   rules     the rules it is made of
 *   owner     the subject columns all its fields share (the person)
 *   fields(tx, tenantId, owner, rows)
 *             every field of the group for that owner, [{ rule, subj }]:
 *             the person's pay type, paid per and rate, and their own rate
 *             for each shift they hold one for now or have changes of in
 *             rows (rota_rule_changes rows; others are ignored)
 *   rows(tx, tenantId, owner)
 *             the owner's rows of the group's rules, oldest first
 */
export const RULE_GROUPS = [{
  name: 'pay',
  rules: ['staff.pay_type', 'staff.pay_basis', 'staff.default_rate', 'staff.shift_rate'],
  owner: ['staff_id'],
  async fields(tx, tenantId, owner, rows) {
    const held = await tx`SELECT shift_id FROM staff_shift_rates WHERE tenant_id = ${tenantId} AND staff_id = ${owner.staff_id}`
    const shifts = new Set([
      ...held.map(r => r.shift_id),
      ...rows.filter(r => r.rule === 'staff.shift_rate' && r.staff_id === owner.staff_id).map(r => r.shift_id),
    ])
    return [
      ...['staff.pay_type', 'staff.pay_basis', 'staff.default_rate'].map(rule => ({ rule, subj: { staff_id: owner.staff_id } })),
      ...[...shifts].sort().map(shift_id => ({ rule: 'staff.shift_rate', subj: { staff_id: owner.staff_id, shift_id } })),
    ]
  },
  rows(tx, tenantId, owner) {
    return tx`
      SELECT ${RULE_COLUMNS(tx)} FROM rota_rule_changes
       WHERE tenant_id = ${tenantId} AND rule = ANY(${this.rules}::text[]) AND staff_id = ${owner.staff_id}
       ORDER BY rota_rule_changes.from_week, id
    `
  },
}]

/** The group a rule is in (RULE_GROUPS), else null. */
export const groupOf = rule => RULE_GROUPS.find(g => g.rules.includes(rule)) ?? null

/** The owner of a subject in a group: the group's owner columns of it. */
export const ownerOf = (group, subj) => Object.fromEntries(group.owner.map(c => [c, subj?.[c] ?? null]))

// ── Timelines (pure) ──────────────────────────────────────────────────────

/** The key of a row's subject: its five subject columns, blanks for none. */
export function subjectKey(row) {
  return SUBJECT_COLUMNS.map(c => row?.[c] ?? '').join(':')
}

/** Just the subject columns a rule's subject has, from any object. */
export function subjectOf(rule, row) {
  return Object.fromEntries(SUBJECTS[RULES[rule].subject].map(c => [c, row?.[c] ?? null]))
}

const fromOf = w => (w === '-infinity' ? '' : String(w).slice(0, 10))
const byFrom = (a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)

/**
 * Rows of rota_rule_changes (from_week as text) by field: Map 'rule|subject'
 * -> [{ id, from, value }], oldest first, '-infinity' as ''.
 */
export function timelines(rows) {
  const out = new Map()
  for (const r of rows) {
    const key = r.rule + '|' + subjectKey(r)
    const list = out.get(key)
    const entry = { id: r.id, from: fromOf(r.from_week), value: r.value }
    if (list) list.push(entry)
    else out.set(key, [entry])
  }
  for (const list of out.values()) list.sort(byFrom)
  return out
}

/** The value of one timeline in the week of `monday` ('' = before every week), else tail. */
export function valueIn(list, monday, tail) {
  let value = tail
  for (const e of list ?? []) {
    if (e.from <= monday) value = e.value
    else break
  }
  return value
}

/**
 * The value the weeks before `monday` have (the last entry from before it),
 * else tail: what a change from `monday` leaves earlier weeks with.
 */
export function valueBefore(list, monday, tail) {
  let value = tail
  for (const e of list ?? []) {
    if (e.from < monday) value = e.value
    else break
  }
  return value
}

/** A rule field's value in the week of `monday`; tail (the live column) when it has no rows. */
export function valueAt(tl, rule, subj, monday, tail) {
  return valueIn(tl.get(rule + '|' + subjectKey(subj)), monday, tail)
}

// Values compared as JSON with object keys in order (jsonb keeps its own order).
function canon(v) {
  if (Array.isArray(v)) return v.map(canon)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])]))
  return v
}
export const sameValue = (a, b) => JSON.stringify(canon(a ?? null)) === JSON.stringify(canon(b ?? null))

/**
 * A timeline with each row equal to the one before it merged into that one
 * (the earlier row stays), and a lone '-infinity' row dropped: a field whose
 * only row is the value before any change is the same as one with no rows.
 */
export function normalise(list) {
  const out = []
  for (const e of [...list].sort(byFrom)) {
    if (out.length && sameValue(out[out.length - 1].value, e.value)) continue
    out.push(e)
  }
  return out.length === 1 && out[0].from === '' ? [] : out
}

/**
 * Whether two timelines of a field give every week the same value: each
 * normalised, a field with no rows its live value (tail) in every week.
 * A change whose timeline after it is the one before it writes nothing.
 */
export function sameTimeline(a, aTail, b, bTail) {
  const full = (list, tail) => {
    const n = normalise(list)
    return n.length ? n : [{ from: '', value: tail }]
  }
  const x = full(a, aTail), y = full(b, bTail)
  return x.length === y.length && x.every((e, i) => e.from === y[i].from && sameValue(e.value, y[i].value))
}

/**
 * A field's timeline after setting `value` from `from` ('start' = every
 * week, else a Monday): { list, replaces }. Rows of the old list keep their
 * ids; a row without one is new. replaces = the changes from that week on
 * that this one takes the place of.
 */
export function nextTimeline(list, { from, value, tail }) {
  if (from === 'start') return { list: [], replaces: list.filter(e => e.from !== '') }
  const base = list.length ? list : [{ from: '', value: tail }]
  return {
    list: normalise([...base.filter(e => e.from < from), { from, value }]),
    replaces: base.filter(e => e.id && e.from >= from),
  }
}

/**
 * The first week in [a, b) (b null: no end) in which a pot is off, else
 * null. on: Map pot id -> { list, tail }, each pot's pot.active timeline and
 * its live is_active (potsOn()); a pot it doesn't hold is taken as on.
 */
export function potOffFrom(on, potId, a, b = null) {
  const p = on?.get(potId)
  if (!p) return null
  const weeks = [a, ...p.list.map(e => e.from).filter(w => w > a && (b == null || w < b))]
  return weeks.find(w => valueIn(p.list, w, p.tail) === false) ?? null
}

/**
 * A source.pot timeline that never feeds a pot that is off, from `from`
 * ('' = every week) on: where a row's value (up to the next row) names a
 * pot that offFrom(potId, a, b) finds off in some week of it, the source
 * feeds no pot from the first such week until that next row. An off pot
 * still shares the money of a source feeding it (buildWeek() keeps it), so
 * a source falling back to one would pay it out. Weeks before `from` stay
 * as they are. Pure; a row given null has no id (written new).
 */
export function offPotsOut(list, from, offFrom) {
  const sorted = [...list].sort(byFrom)
  const out = []
  sorted.forEach((e, i) => {
    const end = sorted[i + 1]?.from ?? null
    const a = e.from > from ? e.from : from
    const off = e.value != null && (end == null || end > a) ? offFrom(e.value, a, end) : null
    if (off == null) out.push(e)
    else if (off === e.from) out.push({ from: e.from, value: null })
    else out.push(e, { from: off, value: null })
  })
  return out
}

/**
 * A pot taken out of a source's source.pot timeline from `from` ('' = every
 * week), for a pot switched off or deleted (setRules()'s `timeline`): a row
 * naming the pot that starts on or after `from` is removed, so the value
 * before it carries on (a source moved into the pot later goes back to the
 * pot it fed before); when the pot is still the value in force at `from`
 * (from a row before it, or the live column with no rows), the source feeds
 * no pot from `from` until its next row. Every other row stays, so a later
 * move to another pot is kept. list is the full timeline (its '' row first).
 * With on (potsOn(): every pot's On), a value carried on that names a pot
 * off in some week from `from` feeds no pot from that week (offPotsOut()),
 * so the order pots are binned in never matters; this pot counts as off
 * from `from`.
 */
export function withoutPot(potId, { on = null } = {}) {
  return (list, from) => {
    const kept = list.filter(e => e.from === '' || e.from < from || !sameValue(e.value, potId))
    const out = sameValue(valueIn(kept, from), potId)
      ? [...kept.filter(e => e.from !== from), { from, value: null }].sort(byFrom)
      : kept
    if (!on) return out
    return offPotsOut(out, from, (id, a, b) => (sameValue(id, potId) ? a : potOffFrom(on, id, a, b)))
  }
}

/**
 * A source's source.pot timeline from a week on, as a switch-off records it
 * (rota_rule_changes.took): [{ from_week: null, value }] with the value in
 * force just before `from`, then { from_week, value } for each row from
 * `from` on. list is the field's rows, oldest first ([] = its live value,
 * tail, in every week). Pure.
 */
export function tookOf(list, tail, from) {
  return [
    { from_week: null, value: valueBefore(list, from, tail) ?? null },
    ...list.filter(e => e.from !== '' && e.from >= from).map(e => ({ from_week: e.from, value: e.value ?? null })),
  ]
}

/** A took list (tookOf()) as a timeline, '' for the value before its week. */
export const tookTimeline = took => (took ?? []).map(e => ({ from: e.from_week ?? '', value: e.value ?? null }))

/**
 * Whether two took lists (tookOf()) give every week from `from` on the
 * same value: what the weeks before it have is not compared.
 */
export function sameTook(a, b, from) {
  const x = tookTimeline(a), y = tookTimeline(b)
  const weeks = [...new Set([from, ...x.map(e => e.from), ...y.map(e => e.from)])].filter(w => w >= from)
  return weeks.every(w => sameValue(valueIn(x, w, null), valueIn(y, w, null)))
}

/**
 * A full timeline (its '' row first) with a took list (tookOf()) put back
 * from `from` on: its rows before `from` as they are, then the took list's
 * value at `from` and each of its later rows, equal neighbours merged (the
 * earlier kept; a lone '' row too). value maps each value put back. Pure;
 * a row put back has no id.
 */
export function restoreFrom(list, took, from, value = v => v) {
  const back = tookTimeline(took)
  const out = [
    ...list.filter(e => e.from < from),
    { from, value: value(valueIn(back, from, null)) },
    ...back.filter(e => e.from > from).map(e => ({ from: e.from, value: value(e.value) })),
  ].sort(byFrom)
  return out.filter((e, i) => i === 0 || !sameValue(out[i - 1].value, e.value))
}

/**
 * The first week from `from` ('' = every week) in which a source feeds no
 * pot after a change and fed one before it, else null: before / after its
 * source.pot timelines, each with its live value for a field with no rows.
 * A source going back to a pot that is off from a later week feeds no pot
 * from then (offPotsOut()), which the value at the start week alone hides.
 */
export function noneFrom(before, beforeTail, after, afterTail, from) {
  const weeks = [...new Set([from, ...before.map(e => e.from), ...after.map(e => e.from)])].filter(w => w >= from).sort()
  return weeks.find(w => valueIn(after, w, afterTail) == null && valueIn(before, w, beforeTail) != null) ?? null
}

/**
 * A shift whose start and end are the same time in any week from `from`
 * ('' = every week) up to this week: the week it happens in, else null.
 * starts / ends are the shift's two timelines, with their live values.
 */
export function zeroLengthWeek(starts, ends, startTail, endTail, from) {
  const weeks = [...new Set([from, ...starts.map(e => e.from), ...ends.map(e => e.from)])]
    .filter(w => w >= from).sort()
  for (const w of weeks) {
    const s = valueIn(starts, w, startTail), e = valueIn(ends, w, endTail)
    if (String(s).slice(0, 5) === String(e).slice(0, 5)) return w
  }
  return null
}

/**
 * The Monday a change starts from: 'start' (every week), this week when
 * none is given, else the Monday of the day given. A later week is refused.
 */
export function pickFromWeek(fromWeek, thisMonday) {
  if (fromWeek == null || fromWeek === '') return thisMonday
  if (fromWeek === 'start') return 'start'
  if (!isYmd(fromWeek)) throw httpError(400, `Invalid date: ${fromWeek}`)
  const monday = mondayOf(fromWeek)
  if (monday > thisMonday) throw httpError(422, 'Pick this week or an earlier one')
  return monday
}

// ── Reading the database ──────────────────────────────────────────────────

/** The time zone "this week" is taken in: the venue's, else the first venue's, else London. */
async function zoneFor(tx, tenantId, venueId) {
  const [v] = venueId
    ? await tx`SELECT timezone FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
    : []
  if (v?.timezone) return v.timezone
  const [first] = await tx`
    SELECT timezone FROM venues WHERE tenant_id = ${tenantId} ORDER BY is_active DESC, name, id LIMIT 1
  `
  return first?.timezone || 'Europe/London'
}

/** This week's Monday in the venue's time zone (else the first venue's, else London). */
export async function thisWeekFor(tx, tenantId, venueId = null, now = new Date()) {
  return mondayOf(todayIn(await zoneFor(tx, tenantId, venueId), now))
}

/** "w/c 7 Dec 2026", as the Rota page names a week. */
export const wcText = monday => 'w/c ' + new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  .format(new Date(monday + 'T12:00:00Z'))

// Days go in as text: postgres.js would send a date parameter through
// new Date(), which can't take '-infinity'.
const dayParam = d => d ?? '-infinity'

/**
 * A Cash Recon wage row left part paid: some paid in cash, less than the
 * total paid in all. What is left carries into the next rota week's pay
 * (owedRows in rotaWeeks.js). A fragment of a WHERE on the entry `e`.
 */
export const partPaid = (tx, e = 'e') =>
  tx`${tx(e)}.staff_id IS NOT NULL AND ${tx(e)}.cash_amount > 0 AND ${tx(e)}.cash_amount + ${tx(e)}.bank_amount < ${tx(e)}.total`

/**
 * The weeks Cash Recon service charge reaches a tip pot in: an amount of a
 * source that feeds a pot now or fed one under a source.pot change, by the
 * venue and Monday of its day, with the day in [lo, hi) when given (lo null
 * = '-infinity'; both Mondays). A fragment of rows (venue_id, monday). The
 * rota (weekData) and the reports' candidateWeeks() both read it.
 */
export function potScWeeks(tx, tenantId, { lo = null, hi = null } = {}) {
  return tx`
    SELECT r.venue_id, (r.report_date - (EXTRACT(ISODOW FROM r.report_date)::int - 1))::date AS monday
      FROM cash_sc_entries e
      JOIN cash_daily_reports r ON r.id = e.report_id AND r.tenant_id = e.tenant_id
      JOIN cash_sc_sources s ON s.id = e.source_id AND s.tenant_id = e.tenant_id
     WHERE e.tenant_id = ${tenantId} AND e.amount <> 0
       AND (s.tip_pot_id IS NOT NULL
            OR EXISTS (SELECT 1 FROM rota_rule_changes h
                        WHERE h.tenant_id = ${tenantId} AND h.rule = 'source.pot' AND h.source_id = s.id))
       ${hi ? tx`AND r.report_date >= ${dayParam(lo)}::text::date AND r.report_date < ${hi}::text::date` : tx``}
  `
}

/**
 * The venue weeks some tip pot holds money in, with the Monday in [lo, hi)
 * (both Mondays; lo null = '-infinity'): service charge that reaches a pot
 * (potScWeeks()), or an amount other than 0 on a pot's line or a manual
 * share. Tip rounding changes no other week: every share of £0 rounds to
 * £0. A fragment of rows (venue_id, monday).
 */
function potMoneyWeeks(tx, tenantId, { lo = null, hi }) {
  const inRange = col => tx`${tx(col)} >= ${dayParam(lo)}::text::date AND ${tx(col)} < ${hi}::text::date`
  return tx`
    ${potScWeeks(tx, tenantId, { lo, hi })}
    UNION SELECT venue_id, week_start FROM rota_week_pot_lines
     WHERE tenant_id = ${tenantId} AND amount <> 0 AND ${inRange('week_start')}
    UNION SELECT venue_id, week_start FROM rota_week_pot_manual
     WHERE tenant_id = ${tenantId} AND amount <> 0 AND ${inRange('week_start')}
  `
}

/**
 * The rota weeks a part-paid Cash Recon wage row carries into (the week after
 * its wage week), with the Monday in [lo, hi) when given; with staffIds only
 * those people's. A fragment of rows (venue_id, monday). The rota
 * (weekData) and the reports' candidateWeeks() both read it.
 */
export function carryWeeks(tx, tenantId, { lo = null, hi = null, staffIds = null } = {}) {
  return tx`
    SELECT r.venue_id, (r.week_start + 7)::date AS monday
      FROM cash_wage_reports r
      JOIN cash_wage_entries e ON e.wage_report_id = r.id AND e.tenant_id = r.tenant_id
     WHERE r.tenant_id = ${tenantId} AND ${partPaid(tx, 'e')}
       ${hi ? tx`AND r.week_start + 7 >= ${dayParam(lo)}::text::date AND r.week_start + 7 < ${hi}::text::date` : tx``}
       ${staffIds ? tx`AND e.staff_id = ANY(${staffIds}::uuid[])` : tx``}
  `
}

/**
 * Each venue week holding rota data with its Monday in [lo, hi) ('-infinity'
 * when lo is null): entries, or a week's own rows (people's week settings,
 * tip moves, pot amounts and payees, pay adjustments), a wage carried in
 * from Cash Recon, and (for the whole group) service charge that feeds a
 * pot. With staffIds, only those people's. A fragment of rows (venue_id,
 * monday).
 */
function weekData(tx, tenantId, { lo, hi, staffIds }) {
  const from = dayParam(lo)
  const mine = col => (staffIds ? tx`AND ${tx(col)} = ANY(${staffIds}::uuid[])` : tx``)
  const inRange = col => tx`${tx(col)} >= ${from}::text::date AND ${tx(col)} < ${hi}::text::date`
  return tx`
    SELECT venue_id, (work_date - (EXTRACT(ISODOW FROM work_date)::int - 1))::date AS monday
      FROM rota_entries WHERE tenant_id = ${tenantId} AND ${inRange('work_date')} ${mine('staff_id')}
    UNION SELECT venue_id, week_start FROM rota_week_staff
     WHERE tenant_id = ${tenantId} AND ${inRange('week_start')} ${mine('staff_id')}
    UNION SELECT m.venue_id, m.week_start FROM rota_tip_moves m
     WHERE m.tenant_id = ${tenantId} AND ${inRange('week_start')}
       ${staffIds ? tx`AND (m.from_staff_id = ANY(${staffIds}::uuid[]) OR EXISTS (
             SELECT 1 FROM rota_tip_move_lines l
              WHERE l.move_id = m.id AND l.tenant_id = ${tenantId} AND l.to_staff_id = ANY(${staffIds}::uuid[])))` : tx``}
    ${staffIds ? tx`` : tx`UNION SELECT venue_id, week_start FROM rota_week_pot_lines
     WHERE tenant_id = ${tenantId} AND ${inRange('week_start')}`}
    UNION SELECT venue_id, week_start FROM rota_week_pot_manual
     WHERE tenant_id = ${tenantId} AND ${inRange('week_start')} ${mine('staff_id')}
    UNION SELECT venue_id, week_start FROM rota_week_pot_payees
     WHERE tenant_id = ${tenantId} AND ${inRange('week_start')} ${staffIds ? tx`AND staff_ids && ${staffIds}::uuid[]` : tx``}
    UNION SELECT venue_id, week_start FROM rota_pay_adjustments
     WHERE tenant_id = ${tenantId} AND ${inRange('week_start')} ${mine('staff_id')}
    UNION ${carryWeeks(tx, tenantId, { lo: from, hi, staffIds })}
    ${staffIds ? tx`` : tx`UNION ${potScWeeks(tx, tenantId, { lo: from, hi })}`}
  `
}

/**
 * The week a change starts from: { from: 'start' | Monday, from_week,
 * every_week, this_week }. No week given = this week, in the venue's time
 * zone (else the first venue's); a later week is refused (422). When the
 * rota holds nothing before that week (the group's, or with staffIds those
 * people's), the change applies to every week.
 */
export async function fromWeekFor(tx, tenantId, fromWeek, { venueId = null, staffIds = null, now = new Date() } = {}) {
  const thisWeek = await thisWeekFor(tx, tenantId, venueId, now)
  const picked = pickFromWeek(fromWeek, thisWeek)
  if (picked === 'start') return { from: 'start', from_week: null, every_week: true, this_week: thisWeek }
  const [{ found }] = await tx`SELECT EXISTS (${weekData(tx, tenantId, { lo: null, hi: picked, staffIds })}) AS found`
  return found
    ? { from: picked, from_week: picked, every_week: false, this_week: thisWeek }
    : { from: 'start', from_week: picked, every_week: true, this_week: thisWeek }
}

// The venues a pot's rules can reach: those whose service charge feeds it
// (now or under a source.pot change) or that hold its own amounts or
// payees in some week.
async function potVenues(tx, tenantId, potId) {
  const rows = await tx`
    SELECT s.venue_id FROM cash_sc_sources s
     WHERE s.tenant_id = ${tenantId}
       AND (s.tip_pot_id = ${potId} OR EXISTS (SELECT 1 FROM rota_rule_changes h
             WHERE h.tenant_id = ${tenantId} AND h.rule = 'source.pot' AND h.source_id = s.id
               AND h.value #>> '{}' = ${potId}))
    UNION SELECT l.venue_id FROM rota_week_pot_lines l
      JOIN tip_pot_lines t ON t.id = l.line_id AND t.tenant_id = l.tenant_id
     WHERE l.tenant_id = ${tenantId} AND t.pot_id = ${potId}
    UNION SELECT venue_id FROM rota_week_pot_manual
     WHERE tenant_id = ${tenantId} AND pot_id = ${potId}
    UNION SELECT venue_id FROM rota_week_pot_payees
     WHERE tenant_id = ${tenantId} AND pot_id = ${potId}
  `
  return rows.map(r => r.venue_id)
}

/**
 * Every pot's On by week: Map pot id -> { list, tail }, its pot.active
 * timeline and its live is_active, for withoutPot() / potOffFrom().
 */
export async function potsOn(tx, tenantId) {
  const [pots, rows] = await Promise.all([
    tx`SELECT id, is_active FROM tip_pots WHERE tenant_id = ${tenantId}`,
    tx`SELECT ${RULE_COLUMNS(tx)} FROM rota_rule_changes WHERE tenant_id = ${tenantId} AND rule = 'pot.active' ORDER BY rota_rule_changes.from_week, id`,
  ])
  const tl = timelines(rows)
  return new Map(pots.map(p => [p.id, { list: tl.get('pot.active|' + subjectKey({ pot_id: p.id })) ?? [], tail: p.is_active }]))
}

const weekKey = (venueId, monday) => venueId + '|' + monday

/**
 * Which venue weeks each planned change can reach, in [lo, hi): one test
 * (venueId, monday) -> boolean per change, in the order of planned, null for
 * every venue week. A person's rules reach every week they are read in
 * (ruleImpact already narrows them to the person's own rows). A shift's reach
 * the venue weeks with a tick of that shift or any hourly period (every
 * period is split by the shifts on that week: rotaCalc's entryPieces()). A
 * source reaches its own venue; a pot the venues its money is in; the
 * group's tip rounding the venue weeks some pot holds money in
 * (potMoneyWeeks()); a role's multiplier the venues of the people holding
 * the role that week. A rule not named here reaches every venue week: safe,
 * but loud.
 */
async function reachOf(tx, tenantId, planned, { lo, hi }) {
  const shiftIds = [...new Set(planned.filter(p => p.rule.startsWith('shift.')).map(p => p.subj.shift_id))]
  const shiftWeeks = new Map()   // shift id ('' = hourly periods) -> Set of venue|monday
  if (shiftIds.length) {
    const rows = await tx`
      SELECT DISTINCT venue_id, shift_id,
             (work_date - (EXTRACT(ISODOW FROM work_date)::int - 1))::date::text AS monday
        FROM rota_entries
       WHERE tenant_id = ${tenantId} AND (shift_id = ANY(${shiftIds}::uuid[]) OR shift_id IS NULL)
         AND work_date >= ${dayParam(lo)}::text::date AND work_date < ${hi}::text::date
    `
    for (const r of rows) {
      const k = r.shift_id ?? ''
      if (!shiftWeeks.has(k)) shiftWeeks.set(k, new Set())
      shiftWeeks.get(k).add(weekKey(r.venue_id, r.monday))
    }
  }
  const pots = new Map()   // pot id -> Set of venue ids
  const venuesOfPot = async potId => {
    if (!pots.has(potId)) pots.set(potId, new Set(await potVenues(tx, tenantId, potId)))
    return pots.get(potId)
  }
  let moneyWeeks = null    // Set of venue|monday with money in some pot
  const withMoney = async () => {
    moneyWeeks ??= new Set((await tx`
      SELECT DISTINCT venue_id, monday::text AS monday FROM (${potMoneyWeeks(tx, tenantId, { lo, hi })}) d
    `).map(r => weekKey(r.venue_id, r.monday)))
    return moneyWeeks
  }
  let holders = null
  const holds = async roleId => {
    if (!holders) {
      const [staff, rows] = await Promise.all([
        tx`SELECT id, venue_id, role_id FROM cash_staff WHERE tenant_id = ${tenantId}`,
        tx`SELECT ${RULE_COLUMNS(tx)} FROM rota_rule_changes WHERE tenant_id = ${tenantId} AND rule = 'staff.role_id' ORDER BY rota_rule_changes.from_week, id`,
      ])
      holders = { staff, tl: timelines(rows) }
    }
    const { staff, tl } = holders
    return (venueId, monday) => staff.some(s =>
      s.venue_id === venueId && valueAt(tl, 'staff.role_id', { staff_id: s.id }, monday, s.role_id) === roleId)
  }
  const tests = []
  for (const p of planned) {
    if (personal(p.rule)) {
      tests.push(null)
    } else if (p.rule.startsWith('shift.')) {
      const own = shiftWeeks.get(p.subj.shift_id), periods = shiftWeeks.get('')
      tests.push((venueId, monday) => !!(own?.has(weekKey(venueId, monday)) || periods?.has(weekKey(venueId, monday))))
    } else if (p.rule === 'tip_round_to' || p.rule === 'tip_round_mode') {
      const weeks = await withMoney()
      tests.push((venueId, monday) => weeks.has(weekKey(venueId, monday)))
    } else if (p.rule.startsWith('pot.')) {
      const venues = await venuesOfPot(p.subj.pot_id)
      tests.push(venueId => venues.has(venueId))
    } else if (p.rule === 'source.pot') {
      const [s] = await tx`SELECT venue_id FROM cash_sc_sources WHERE id = ${p.subj.source_id} AND tenant_id = ${tenantId}`
      tests.push(venueId => !!s && venueId === s.venue_id)
    } else if (p.rule === 'role.points_multiplier') {
      tests.push(await holds(p.subj.role_id))
    } else {
      tests.push(null)
    }
  }
  return tests
}

/**
 * Whether a planned change moves the value its field has in the week of
 * `monday`: the field's value then before the change and after it differ.
 * A change without its timelines (a shift or pot just made) moves every
 * week from its start.
 */
function movesWeek(p, monday) {
  if (!p.next) return true
  return !sameValue(valueIn(p.before, monday, p.tail), valueIn(p.next, monday, p.value))
}

/**
 * What a change from `week` reaches: past_weeks, the venue weeks before this
 * week already on the rota whose figures it changes ([{ venue_id,
 * venue_name, from, to, weeks }]); this_week_changes, whether this week also
 * has rota data it changes; and wage_weeks, the Cash Recon wage lists of
 * those past weeks with people on them ([{ venue_id, week_start }]), which
 * keep their figures until filled again from the Rota page: never a week the
 * rota holds nothing for (a wage typed in by hand), which Fill Cash Recon
 * wages can't redo. A week counts only when a change reaches it (reachOf())
 * and moves its value (a change from an earlier week to the value those
 * weeks have already changes nothing there). Only a change that can move
 * pay (PAY_RULES) has wage_weeks: tips never go into them. planned: the
 * changes ([{ rule, subj }], with setRules()'s before / next / tail / value
 * where it has them). With staffIds, only those people's.
 */
export async function ruleImpact(tx, tenantId, week, { staffIds = null, planned = null } = {}) {
  const lo = week.from === 'start' ? null : week.from
  const hi = addDays(week.this_week, 7)
  const none = { past_weeks: [], wage_weeks: [], this_week_changes: false }
  if (lo != null && lo > week.this_week) return none
  const tests = planned ? await reachOf(tx, tenantId, planned, { lo, hi }) : null
  // Whether a change (a pay one, with pay) reaches and moves a venue week.
  const changes = (venueId, monday, pay = false) => !planned || planned.some((p, i) =>
    (!pay || PAY_RULES.has(p.rule)) && (!tests[i] || tests[i](venueId, monday)) && movesWeek(p, monday))
  const wages = !planned || planned.some(p => PAY_RULES.has(p.rule))
  const [rows, wageRows] = await Promise.all([
    tx`
      SELECT DISTINCT d.venue_id, v.name AS venue_name, d.monday::text AS monday
        FROM (${weekData(tx, tenantId, { lo, hi, staffIds })}) d
        JOIN venues v ON v.id = d.venue_id AND v.tenant_id = ${tenantId}
       ORDER BY v.name, d.venue_id, monday
    `,
    wages && (lo == null || lo < week.this_week)
      ? tx`
        SELECT r.venue_id, r.week_start::text AS week_start
          FROM cash_wage_reports r
         WHERE r.tenant_id = ${tenantId}
           AND r.week_start >= ${dayParam(lo)}::text::date AND r.week_start < ${week.this_week}::text::date
           AND EXISTS (SELECT 1 FROM cash_wage_entries e
                        WHERE e.wage_report_id = r.id AND e.tenant_id = ${tenantId} AND e.staff_id IS NOT NULL
                          ${staffIds ? tx`AND e.staff_id = ANY(${staffIds}::uuid[])` : tx``})
         ORDER BY r.venue_id, r.week_start
      `
      : [],
  ])
  const reached = rows.filter(r => changes(r.venue_id, r.monday))
  const before = reached.filter(r => r.monday < week.this_week)
  const past = new Map()
  for (const r of before) {
    const p = past.get(r.venue_id)
    if (!p) past.set(r.venue_id, { venue_id: r.venue_id, venue_name: r.venue_name, from: r.monday, to: r.monday, weeks: 1 })
    else { p.to = r.monday; p.weeks++ }
  }
  // The wage lists of the past weeks a pay change moves: weeks the rota
  // holds (for staffIds, those people's), so fill-wages can redo them.
  const onRota = new Set(before.filter(r => changes(r.venue_id, r.monday, true)).map(r => weekKey(r.venue_id, r.monday)))
  return {
    past_weeks: [...past.values()],
    wage_weeks: wageRows.filter(w => onRota.has(weekKey(w.venue_id, w.week_start)))
      .map(w => ({ venue_id: w.venue_id, week_start: w.week_start })),
    this_week_changes: reached.some(r => r.monday === week.this_week),
  }
}

const RULE_COLUMNS = tx => tx`id, rule, shift_id, role_id, staff_id, pot_id, source_id, from_week::text AS from_week, value`

/** One row of a timeline, written. from '' is '-infinity'. The value goes in
 *  as JSON text: a jsonb parameter would turn a JSON null into SQL NULL. */
export async function insertChange(tx, tenantId, rule, subj, from, value, changedBy) {
  const cols = subjectOf(rule, subj)
  await tx`
    INSERT INTO rota_rule_changes (tenant_id, rule, shift_id, role_id, staff_id, pot_id, source_id,
                                   from_week, value, changed_by)
    VALUES (${tenantId}, ${rule}, ${cols.shift_id ?? null}, ${cols.role_id ?? null}, ${cols.staff_id ?? null},
            ${cols.pot_id ?? null}, ${cols.source_id ?? null}, ${from || '-infinity'}::text::date,
            ${JSON.stringify(value ?? null)}::text::jsonb, ${changedBy ?? null})
  `
}

// Writes a field's new timeline over its old one: rows gone are deleted,
// rows without an id inserted.
async function writeTimeline(tx, tenantId, rule, subj, before, after, changedBy) {
  const kept = new Set(after.filter(e => e.id).map(e => e.id))
  const gone = before.filter(e => !kept.has(e.id)).map(e => e.id)
  if (gone.length) await tx`DELETE FROM rota_rule_changes WHERE tenant_id = ${tenantId} AND id = ANY(${gone}::uuid[])`
  for (const e of after.filter(e => !e.id)) await insertChange(tx, tenantId, rule, subj, e.from, e.value, changedBy)
}

const lockRules = (tx, tenantId) => tx`SELECT pg_advisory_xact_lock(hashtext(${'rota-rules:' + tenantId}))`

// A shift's start and end timelines after the planned changes: refuses a
// week in which the shift would have no length.
async function checkShiftLengths(tx, tenantId, planned, tl, from) {
  const shiftIds = new Set(planned.filter(p => p.rule === 'shift.start_time' || p.rule === 'shift.end_time').map(p => p.subj.shift_id))
  for (const shiftId of shiftIds) {
    const side = rule => {
      const p = planned.find(x => x.rule === rule && x.subj.shift_id === shiftId)
      return p ? { list: p.next, tail: p.value } : null
    }
    const [s, e] = [side('shift.start_time'), side('shift.end_time')]
    const subj = { shift_id: shiftId }
    const start = s ?? { list: tl.get('shift.start_time|' + subjectKey(subj)) ?? [], tail: await RULES['shift.start_time'].readTail(tx, tenantId, subj) }
    const end = e ?? { list: tl.get('shift.end_time|' + subjectKey(subj)) ?? [], tail: await RULES['shift.end_time'].readTail(tx, tenantId, subj) }
    if (zeroLengthWeek(start.list, end.list, start.tail, end.tail, from === 'start' ? '' : from)) {
      throw httpError(400, 'A shift must have a length')
    }
  }
}

/**
 * The first Monday from `from` ('' = every week) whose value differs
 * between two timelines (each with its live value for a field with no
 * rows), else null: the change moves no week.
 */
export function changeWeek(before, tail, next, value, from) {
  const weeks = [...new Set([from, ...before.map(e => e.from), ...next.map(e => e.from)])].filter(w => w >= from).sort()
  return weeks.find(w => !sameValue(valueIn(before, w, tail), valueIn(next, w, value))) ?? null
}

/** The first Monday from `from` whose value differs between two timelines, else `from`. */
function firstChange(before, tail, next, value, from) {
  return changeWeek(before, tail, next, value, from) ?? from
}

/**
 * The one writer of dated rules, inside the route's own withTenant()
 * transaction. changes: [{ rule, subj, value, derived }] (subj holds the
 * subject's ids, e.g. { shift_id }; derived marks a change worked out from a
 * list, such as a pot's sources or a person's shift rates, not one the
 * caller named), or [{ rule, subj, timeline }]: timeline(list, from) gives
 * the field's whole timeline after it from the full one before it (its ''
 * row first; the live column when it has no rows) and the start ('' = every
 * week), as withoutPot() does for a pot's sources; the live column becomes
 * that timeline's value this week. opts: fromWeek ('start', a day, or none
 * for this week), dryRun, venueId (whose time zone "this week" is in).
 *
 * A change the caller named, or a timeline, is skipped when it changes no
 * week (the field's timeline after it would be the one it has); a derived
 * change when its value is the field's value this week. A change of a rule
 * in RULE_GROUPS brings every other field of the owner's group with it (a
 * person's pay: pay type, paid per, rate and each own shift rate), each at
 * its value in force at the start (filled: true in changes), so the later
 * changes of the whole group are replaced too; a derived change in such a
 * group is never skipped as equal to now. Returns the impact,
 * before anything is written: { from_week, every_week, this_week, changes:
 * [{ rule, subj, from, to, kept, filled?, none_from? }], replaces: [{ id,
 * rule, subj, from_week, value }], past_weeks, wage_weeks, this_week_changes }
 * (ruleImpact()). from
 * and to are the values the start week has before and after (for every week:
 * the week picked when one was, which the rota held nothing before, else
 * this week; for a timeline, the first week from then whose value it
 * changes), kept the one the weeks before it keep (null for every week).
 * none_from, on a source's change whose to is a pot: the later week it
 * feeds no pot from (that pot is off from then; noneFrom()).
 * replaces are the field's changes from the start on that it removes. With
 * dryRun nothing is written. Rows are written with changed_by = whoDid(req):
 * the person switched in on a shared device, else the account. With took
 * (only the bin's switch-off passes it), a pot's Off row the save writes
 * keeps what the save did to the sources it changed (writeTook()), with
 * what the pot's Off rows it replaces had kept, so that removing the row
 * puts them all back (removeRuleChange()).
 */
export async function setRules(tx, req, changes, { fromWeek, dryRun = false, venueId = null, took = false } = {}) {
  const tenantId = req.tenantId
  await lockRules(tx, tenantId)

  // Each field once (the last change of a field wins), checked.
  const wanted = new Map()
  for (const c of changes) {
    const def = RULES[c.rule]
    if (!def) throw httpError(400, `Unknown rule: ${c.rule}`)
    const subj = subjectOf(c.rule, c.subj)
    for (const [col, id] of Object.entries(subj)) {
      if (!UUID.safeParse(id).success) throw httpError(404, NOT_FOUND[def.subject] ?? `Unknown ${col}`)
    }
    const timeline = typeof c.timeline === 'function' ? c.timeline : null
    wanted.set(c.rule + '|' + subjectKey(subj), {
      rule: c.rule, subj, value: timeline ? undefined : def.value.parse(c.value), derived: !!c.derived, timeline,
    })
  }
  const list = [...wanted.values()]
  const staffIds = list.length && list.every(c => personal(c.rule))
    ? [...new Set(list.map(c => c.subj.staff_id))]
    : null
  const week = await fromWeekFor(tx, tenantId, fromWeek, { venueId, staffIds })

  // The groups a change touches (RULE_GROUPS), by owner: their rules are
  // read too.
  const touched = new Map()
  for (const c of list) {
    const g = c.timeline ? null : groupOf(c.rule)
    if (!g) continue
    const owner = ownerOf(g, c.subj)
    touched.set(g.name + '|' + subjectKey(owner), { g, owner })
  }
  const groupRules = [...touched.values()].flatMap(t => t.g.rules)
  const rules = [...new Set([...list.map(c => c.rule), ...groupRules, 'shift.start_time', 'shift.end_time'])]
  const rows = list.length
    ? await tx`SELECT ${RULE_COLUMNS(tx)} FROM rota_rule_changes WHERE tenant_id = ${tenantId} AND rule = ANY(${rules}::text[]) ORDER BY rota_rule_changes.from_week, id`
    : []
  const tl = timelines(rows)

  // Every field of a touched group is set from the start as one: a field
  // the change names keeps its value (and is never skipped as derived: the
  // group is set as a whole); one it leaves out is filled in with its value
  // in force at the start (the earliest value for every week), so the later
  // changes of the whole group are replaced together. A change that moves
  // no week is skipped below, filled or not.
  for (const { g, owner } of touched.values()) {
    for (const f of await g.fields(tx, tenantId, owner, rows)) {
      const key = f.rule + '|' + subjectKey(f.subj)
      const named = wanted.get(key)
      if (named) { named.derived = false; continue }
      const tail = await RULES[f.rule].readTail(tx, tenantId, f.subj)
      if (tail === undefined) throw httpError(404, NOT_FOUND[RULES[f.rule].subject])
      const value = valueIn(tl.get(key), week.from === 'start' ? '' : week.from, tail)
      const filled = { rule: f.rule, subj: f.subj, value, derived: false, timeline: null, filled: true }
      wanted.set(key, filled)
      list.push(filled)
    }
  }

  // The week the impact's from and to are read at: the start, else (every
  // week) the week picked, else this week.
  const at = week.from !== 'start' ? week.from : week.from_week
  const planned = []
  for (const c of list) {
    const def = RULES[c.rule]
    if (def.check && !c.timeline) await def.check(tx, tenantId, c.value)
    const tail = await def.readTail(tx, tenantId, c.subj)
    if (tail === undefined) throw httpError(404, NOT_FOUND[def.subject])
    const before = tl.get(c.rule + '|' + subjectKey(c.subj)) ?? []
    let value = c.value, next, replaces
    if (c.timeline) {
      // The whole timeline after it, as the caller works it out; the live
      // column takes its value this week.
      const start = week.from === 'start' ? '' : week.from
      const after = c.timeline(before.length ? before : [{ from: '', value: tail }], start)
      value = valueIn(after, week.this_week, tail)
      next = normalise(after)
      const kept = new Set(next.filter(e => e.id).map(e => e.id))
      replaces = before.filter(e => e.id && e.from !== '' && e.from >= start && !kept.has(e.id))
    } else {
      // A change worked out from a list (derived) equal to this week's value
      // is skipped, so a whole list saved for every week, or from an earlier
      // week, never flattens the items it leaves as they are.
      if (c.derived && sameValue(c.value, tail)) continue
      ;({ list: next, replaces } = nextTimeline(before, { from: week.from, value: c.value, tail }))
    }
    // A change is skipped only when it changes no week: the field's
    // timeline after it is the one it has. The same value from an earlier
    // week than a later change of it moves that change back.
    if (sameTimeline(before, tail, next, value)) continue
    // A timeline is read at the first week from then whose value it
    // changes (a source moved into a pot after the week picked, taken out
    // of it again, changes nothing at the week picked itself).
    const read = c.timeline ? firstChange(before, tail, next, value, at ?? week.this_week) : at
    const to = valueIn(next, read ?? week.this_week, value)
    planned.push({
      ...c, value, tail, before, next, replaces,
      was: read ? valueIn(before, read, tail) : tail,
      to,
      kept: week.from === 'start' ? null : valueBefore(before, week.from, tail),
      // A source going back to a pot that is off from a later week: the
      // week it feeds no pot from.
      none: c.rule === 'source.pot' && to != null ? noneFrom(before, tail, next, value, read ?? week.this_week) : null,
    })
  }
  await checkShiftLengths(tx, tenantId, planned, tl, week.from)

  const impact = {
    from_week: week.from_week,
    every_week: week.every_week,
    this_week: week.this_week,
    changes: planned.map(p => ({
      rule: p.rule, subj: p.subj, from: p.was, to: p.to, kept: p.kept,
      ...(p.filled ? { filled: true } : {}), ...(p.none ? { none_from: p.none } : {}),
    })),
    replaces: planned.flatMap(p => p.replaces.map(e => ({ id: e.id, rule: p.rule, subj: p.subj, from_week: e.from, value: e.value }))),
    ...(planned.length
      ? await ruleImpact(tx, tenantId, week, { staffIds, planned })
      : { past_weeks: [], wage_weeks: [], this_week_changes: false }),
  }
  if (dryRun) return impact

  // A pot's Off rows this save replaces keep what their own switch-offs
  // did (took): read before the rows go.
  const prior = took ? await replacedTook(tx, tenantId, planned) : []
  const changedBy = whoDid(req)
  for (const p of planned) {
    await writeTimeline(tx, tenantId, p.rule, p.subj, p.before, p.next, changedBy)
    await RULES[p.rule].writeTail(tx, tenantId, p.subj, p.value)
  }
  if (took) await writeTook(tx, tenantId, planned, week.from, prior)
  return impact
}

// The Off rows (pot.active false) a save's pot changes replace that hold a
// took, latest first: [{ pot_id, from_week, took }].
async function replacedTook(tx, tenantId, planned) {
  const ids = planned.filter(p => p.rule === 'pot.active')
    .flatMap(p => (p.replaces ?? []).filter(e => e.value === false).map(e => e.id))
  if (!ids.length) return []
  return tx`
    SELECT pot_id, from_week::text AS from_week, took FROM rota_rule_changes
     WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[]) AND took IS NOT NULL
     ORDER BY changed_at DESC, rota_rule_changes.from_week DESC
  `
}

/**
 * A pot's Off row a switch-off has just written (a new pot.active row at
 * the start week with value false; none for every week, or when the save
 * leaves the pot's On as it was) keeps the timeline of each source the
 * save changed, from that week on, before it and after it (took: tookOf()).
 * The pot's Off rows the save replaced (prior: replacedTook()) took sources
 * out too: a source still as such a switch-off left it is recorded with its
 * timeline from before that switch-off as well (latest first), so removing
 * the new row undoes both. A source whose before and after give every week
 * from then the same value is left out.
 */
async function writeTook(tx, tenantId, planned, from, prior = []) {
  if (from === 'start') return
  const full = (list, tail) => (list.length ? list : [{ from: '', value: tail ?? null }])
  for (const p of planned.filter(x => x.rule === 'pot.active')) {
    if (!p.next.some(e => !e.id && e.from === from && e.value === false)) continue
    // Each source: its timeline before this save (base) and after it.
    const fed = new Map(planned.filter(s => s.rule === 'source.pot')
      .map(s => [s.subj.source_id, { base: full(s.before, s.tail), after: full(s.next, s.value) }]))
    const olds = prior.filter(r => r.pot_id === p.subj.pot_id && Array.isArray(r.took))
    const others = [...new Set(olds.flatMap(r => r.took.map(t => t?.source_id)))]
      .filter(id => UUID.safeParse(id).success && !fed.has(id))
    if (others.length) {
      const [live, rows] = await Promise.all([
        tx`SELECT id, tip_pot_id FROM cash_sc_sources WHERE tenant_id = ${tenantId} AND id = ANY(${others}::uuid[])`,
        tx`SELECT ${RULE_COLUMNS(tx)} FROM rota_rule_changes
            WHERE tenant_id = ${tenantId} AND rule = 'source.pot' AND source_id = ANY(${others}::uuid[])
            ORDER BY rota_rule_changes.from_week, id`,
      ])
      const tl = timelines(rows)
      for (const s of live) {
        const list = full(tl.get('source.pot|' + subjectKey({ source_id: s.id })) ?? [], s.tip_pot_id)
        fed.set(s.id, { base: list, after: list })
      }
    }
    for (const old of olds) {
      for (const t of old.took) {
        const f = fed.get(t?.source_id)
        if (!f || !sameTook(tookOf(f.base, null, old.from_week), t.after, old.from_week)) continue
        f.base = restoreFrom(f.base, t.before, old.from_week)
      }
    }
    const took = [...fed]
      .map(([source_id, f]) => ({ source_id, before: tookOf(f.base, null, from), after: tookOf(f.after, null, from) }))
      .filter(t => !sameTook(t.before, t.after, from))
      .sort((a, b) => (a.source_id < b.source_id ? -1 : a.source_id > b.source_id ? 1 : 0))
    await tx`
      UPDATE rota_rule_changes SET took = ${tx.json(took)}
       WHERE tenant_id = ${tenantId} AND rule = 'pot.active' AND pot_id = ${p.subj.pot_id}
         AND from_week = ${from}::text::date
    `
  }
}

/**
 * Undo a change: the weeks it covered take the value before it. A change of
 * a group (RULE_GROUPS, a person's pay) takes every change of the owner's
 * group from the same week with it, all in this transaction, so a week's
 * pay never splits into two units (an hourly rate paid as a weekly wage).
 * An undo that turns something back on undoes all of what switching it off
 * did, and one that leaves something off does exactly what switching it off
 * does:
 *   - A source's pot that would go back to a pot off in some of those weeks
 *     feeds no pot from then instead (offPotsOut()), as a pot's delete
 *     leaves it.
 *   - A pot's On taken away, so that the pot is off in weeks it was on: each
 *     source naming the pot is taken out of it as withoutPot() does for a
 *     switch-off. A row naming the pot that starts in a week the pot is off
 *     after the undo goes, so the value before it carries on; one from a
 *     week it is on again stays. Then a source never feeds a pot that is off
 *     (offPotsOut() with every pot's On after the undo): it goes back to its
 *     earlier pot while that pot is on, and feeds no pot where it is off.
 *     An off pot still shares the money of a source feeding it
 *     (buildWeek()).
 *   - A pot's Off taken away, so that the pot is on again in weeks it was
 *     off. An Off row the bin's switch-off wrote keeps what that save did
 *     to each source it changed (took: its timeline from the Off week on,
 *     before and after; writeTook()). A source whose timeline from that
 *     week is still what the switch-off left gets its timeline before it
 *     back from that week on (a move into the pot that the switch-off
 *     undid comes back too, whatever week it was from); one changed since
 *     is left as it is and listed in left. An Off row written any other way
 *     (no took): the source.pot rows from the same week with no pot and the
 *     pot just before it (withoutPot()'s) go with it. Either way each
 *     source is put back with offPotsOut() against every pot's On after
 *     the undo, so it never falls back into a pot that is off.
 * Each field's live column is written too. A Remove that moves no week (a
 * source's no-pot row while the pot it fed is still off, which offPotsOut()
 * writes again) writes nothing: the dry run says why in blocked, and the
 * write is refused (422) with the same words. The '-infinity' row (how it
 * was before the first change) can't be removed. Another tenant's id, or
 * none, is 404. With dryRun nothing is written; the reply is the same
 * either way:
 *   id, rule, subj, from_week, value, now
 *                 the change asked for; now = its field's value this week
 *                 after it
 *   every_week (false), this_week
 *   removed       the rows it removes, [{ id, rule, subj, from_week, value,
 *                 before }] (before = the field's value before that row),
 *                 in RULES order. A source a pot's Off undo puts back is
 *                 listed at the Off week with its value then as the
 *                 switch-off left it (a pot, or null), and the id of its
 *                 row from that week (null when it has none: the
 *                 switch-off took away a move into the pot and wrote no row)
 *   changes       each field it changes, in RULES order: [{ rule, subj,
 *                 week, was, to, from, now, kept, none_from?, off_pot? }]:
 *                 week, the first week from from_week whose value it moves;
 *                 was and to, its value in that week before and after it
 *                 (from = was); now, this week after it; kept, what the
 *                 weeks before from_week keep; none_from, for a source, the
 *                 first week from then it feeds no pot after it and fed one
 *                 before (noneFrom()), and off_pot, the pot it would feed
 *                 then that is off. A field it doesn't move isn't listed.
 *   left          a pot's Off with took: each source its switch-off changed
 *                 that was changed again since, so stays as it is: [{
 *                 source_id, text }] ("Online tips (Ware) was changed after
 *                 the switch-off, so it stays as it is."), by text; else []
 *   blocked       why nothing would be removed, else null
 *   replaces      [] (an undo replaces nothing)
 *   past_weeks, wage_weeks, this_week_changes    ruleImpact()
 */
export async function removeRuleChange(tx, req, id, { dryRun = false } = {}) {
  const tenantId = req.tenantId
  if (!UUID.safeParse(id).success) throw httpError(404, 'Change not found')
  await lockRules(tx, tenantId)
  const [row] = await tx`SELECT ${RULE_COLUMNS(tx)}, took FROM rota_rule_changes WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!row) throw httpError(404, 'Change not found')
  if (row.from_week === '-infinity') throw httpError(422, 'That is how it was before the first change')
  const from = row.from_week
  const asked = subjectOf(row.rule, row)

  // The rows it can change: the owner's group's (every one of them from the
  // same week goes), else the field's own.
  const group = groupOf(row.rule)
  const rows = group ? await group.rows(tx, tenantId, ownerOf(group, row)) : await fieldRows(tx, tenantId, row.rule, asked)
  const tl = timelines(rows)
  const gone = group ? rows.filter(r => r.from_week === from) : [row]
  const on = gone.some(r => r.rule === 'source.pot' || r.rule === 'pot.active') ? await potsOn(tx, tenantId) : null

  // Each field's timeline before (its rows) and after: planned as setRules()
  // plans a change, its live value before (tail) and after (value).
  // intended, for a source: its timeline before offPotsOut() took it out of
  // the pots that are off.
  const planned = []
  const plan = async (rule, subj, before, after, intended = null) => {
    const tail = await RULES[rule].readTail(tx, tenantId, subj)
    if (tail === undefined) throw httpError(404, NOT_FOUND[RULES[rule].subject])
    const next = normalise(after)
    const value = after.length ? after[after.length - 1].value : tail
    const p = { rule, subj, before, next, tail, value, intended }
    planned.push(p)
    return p
  }
  const takes = []   // [{ r, p }]: each row it removes, with its field's plan
  const left = []    // [{ source_id, text }]: a switch-off's sources changed since, left as they are
  for (const r of gone) {
    const subj = subjectOf(r.rule, r)
    const before = tl.get(r.rule + '|' + subjectKey(r)) ?? []
    const rest = before.filter(e => e.id !== r.id)
    const p = r.rule === 'source.pot'
      ? await plan(r.rule, subj, before, offPotsOut(rest, from, (potId, a, b) => potOffFrom(on, potId, a, b)), rest)
      : await plan(r.rule, subj, before, rest)
    takes.push({ r, p })
  }

  // A pot's On or Off taken away: the pot as it is after it (every pot's On
  // with this one's after), and its sources as switching it off or on again
  // leaves them.
  const potPlan = takes.find(t => t.r.rule === 'pot.active')?.p
  if (potPlan) {
    const potId = potPlan.subj.pot_id
    const after = new Map(on)
    after.set(potId, { list: potPlan.next, tail: potPlan.value })
    const offBefore = w => valueIn(potPlan.before, w, potPlan.tail) === false
    const offAfter = w => valueIn(potPlan.next, w, potPlan.value) === false
    const weeks = [...new Set([from, ...potPlan.before.map(e => e.from), ...potPlan.next.map(e => e.from)])].filter(w => w >= from)
    const outOf = (pid, a, b) => potOffFrom(after, pid, a, b)

    // Off in weeks it was on: every source naming it, as a switch-off.
    if (weeks.some(w => !offBefore(w) && offAfter(w))) {
      const sources = await tx`
        SELECT s.id, s.tip_pot_id FROM cash_sc_sources s
         WHERE s.tenant_id = ${tenantId}
           AND (s.tip_pot_id = ${potId} OR EXISTS (SELECT 1 FROM rota_rule_changes h
                 WHERE h.tenant_id = ${tenantId} AND h.rule = 'source.pot' AND h.source_id = s.id
                   AND h.value #>> '{}' = ${potId}))
         ORDER BY s.id
      `
      const fed = sources.length ? timelines(await tx`
        SELECT ${RULE_COLUMNS(tx)} FROM rota_rule_changes
         WHERE tenant_id = ${tenantId} AND rule = 'source.pot' AND source_id = ANY(${sources.map(s => s.id)}::uuid[])
         ORDER BY rota_rule_changes.from_week, id
      `) : new Map()
      for (const s of sources) {
        const subj = { source_id: s.id }
        const before = fed.get('source.pot|' + subjectKey(subj)) ?? []
        const full = before.length ? before : [{ from: '', value: s.tip_pot_id }]
        const kept = full.filter(e => !(e.from !== '' && e.from >= from && sameValue(e.value, potId) && offAfter(e.from)))
        await plan('source.pot', subj, before, offPotsOut(kept, from, outOf), kept)
      }
    }

    // On again in weeks it was off, from an Off row the bin's switch-off
    // wrote (took): each source that switch-off changed goes back to its
    // timeline before it from that week on, unless it was changed since.
    const tookIds = new Set(Array.isArray(row.took) ? row.took.map(t => t?.source_id).filter(s => UUID.safeParse(s).success) : [])
    if (weeks.some(w => offBefore(w) && !offAfter(w)) && Array.isArray(row.took)) {
      const ids = [...tookIds]
      const [live, fedRows] = ids.length ? await Promise.all([
        tx`SELECT s.id, s.tip_pot_id, s.name, v.name AS venue FROM cash_sc_sources s
             LEFT JOIN venues v ON v.id = s.venue_id AND v.tenant_id = s.tenant_id
            WHERE s.tenant_id = ${tenantId} AND s.id = ANY(${ids}::uuid[])`,
        tx`SELECT ${RULE_COLUMNS(tx)} FROM rota_rule_changes
            WHERE tenant_id = ${tenantId} AND rule = 'source.pot' AND source_id = ANY(${ids}::uuid[])
            ORDER BY rota_rule_changes.from_week, id`,
      ]) : [[], []]
      const fed = timelines(fedRows)
      // A pot deleted since (no longer the group's) is fed by nothing.
      const known = v => ((v != null && on.has(v)) ? v : null)
      for (const s of [...live].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
        const t = row.took.find(x => x?.source_id === s.id)
        const subj = { source_id: s.id }
        const before = fed.get('source.pot|' + subjectKey(subj)) ?? []
        if (!sameTook(tookOf(before, s.tip_pot_id, from), t.after, from)) {
          const who = s.venue ? `${s.name} (${s.venue})` : s.name
          left.push({ source_id: s.id, text: `${who} was changed after the switch-off, so it stays as it is.` })
          continue
        }
        // Its weeks before the Off as they are, then its timeline before
        // the switch-off from that week on (a row it still has with the
        // same week and value keeps its id). A row naming the pot from a
        // week it is still off in after the undo (switched off again later)
        // goes, as a switch-off from then takes it (withoutPot()).
        const full = before.length ? before : [{ from: '', value: s.tip_pot_id }]
        const restored = restoreFrom(full, t.before, from, known)
          .filter(e => !(e.from !== '' && e.from > from && sameValue(e.value, potId) && offAfter(e.from)))
          .map(e => {
            if (e.id) return e
            const same = before.find(x => x.from === e.from && sameValue(x.value, e.value))
            return same ? { ...e, id: same.id } : e
          })
        const p = await plan('source.pot', subj, before, offPotsOut(restored, from, outOf), restored)
        const own = before.find(e => e.from === from)
        takes.push({ r: { id: own?.id ?? null, rule: 'source.pot', source_id: s.id, from_week: from, value: valueIn(full, from, null) }, p })
      }
      left.sort((a, b) => a.text.localeCompare(b.text))
    }
    // On again in weeks it was off, for every Off row (with or without took):
    // the no-pot rows from the same week whose value before is this pot go
    // with it. Other saves write them because this pot is off then (another
    // pot's switch-off sends a source back here, or an earlier Off's undo
    // takes it out again), and took never lists them. A source took lists
    // is put back or left above, never here.
    if (weeks.some(w => offBefore(w) && !offAfter(w))) {
      const nulls = await tx`
        SELECT DISTINCT source_id FROM rota_rule_changes
         WHERE tenant_id = ${tenantId} AND rule = 'source.pot' AND from_week = ${from}::text::date
           AND jsonb_typeof(value) = 'null'
      `
      const ids = nulls.map(n => n.source_id).sort()
      const fed = ids.length ? timelines(await tx`
        SELECT ${RULE_COLUMNS(tx)} FROM rota_rule_changes
         WHERE tenant_id = ${tenantId} AND rule = 'source.pot' AND source_id = ANY(${ids}::uuid[])
         ORDER BY rota_rule_changes.from_week, id
      `) : new Map()
      for (const sourceId of ids) {
        if (tookIds.has(sourceId)) continue
        const subj = { source_id: sourceId }
        const before = fed.get('source.pot|' + subjectKey(subj)) ?? []
        const own = before.find(e => e.from === from && e.value == null)
        if (!own || !sameValue(valueBefore(before, from, null), potId)) continue
        const rest = before.filter(e => e.id !== own.id)
        const p = await plan('source.pot', subj, before, offPotsOut(rest, from, outOf), rest)
        takes.push({ r: { id: own.id, rule: 'source.pot', source_id: sourceId, from_week: from, value: null }, p })
      }
    }
  }

  for (const p of planned.filter(x => x.rule === 'shift.start_time' || x.rule === 'shift.end_time')) {
    const shiftTl = timelines(await tx`
      SELECT ${RULE_COLUMNS(tx)} FROM rota_rule_changes
       WHERE tenant_id = ${tenantId} AND shift_id = ${p.subj.shift_id} AND rule IN ('shift.start_time', 'shift.end_time')
    `)
    await checkShiftLengths(tx, tenantId, [p], shiftTl, '')
  }

  // The first week each field moves; one that moves none is left as it is.
  for (const p of planned) p.week = changeWeek(p.before, p.tail, p.next, p.value, from)
  const moving = planned.filter(p => p.week != null)
  const mine = planned.find(p => p.rule === row.rule && subjectKey(p.subj) === subjectKey(asked))
  const blocked = moving.length ? null : await stuckText(tx, tenantId, row, mine, on)

  // This week: a person's in their venue's time zone, as their PATCH takes it.
  const [staff] = personal(row.rule)
    ? await tx`SELECT venue_id FROM cash_staff WHERE id = ${row.staff_id} AND tenant_id = ${tenantId}`
    : []
  const thisWeek = await thisWeekFor(tx, tenantId, staff?.venue_id ?? null)
  const week = { from, from_week: from, every_week: false, this_week: thisWeek }
  const staffIds = moving.every(p => personal(p.rule)) ? [...new Set(moving.map(p => p.subj.staff_id))] : null
  const changes = moving.map(p => {
    const was = valueIn(p.before, p.week, p.tail)
    const none = p.rule === 'source.pot' ? noneFrom(p.before, p.tail, p.next, p.value, from) : null
    const offPot = none && p.intended ? valueIn(p.intended, none, p.tail) : null
    return {
      rule: p.rule, subj: p.subj, week: p.week, was, to: valueIn(p.next, p.week, p.value), from: was,
      now: valueIn(p.next, thisWeek, p.value), kept: valueBefore(p.before, from, p.tail),
      ...(none ? { none_from: none } : {}), ...(offPot != null ? { off_pot: offPot } : {}),
    }
  }).sort(byRule)
  const removed = takes.filter(t => t.p.week != null).map(({ r, p }) => ({
    id: r.id, rule: r.rule, subj: p.subj, from_week: from, value: r.value, before: valueBefore(p.before, from, p.tail),
  })).sort(byRule)
  const reply = {
    id, rule: row.rule, subj: asked, from_week: from, value: row.value,
    now: valueIn(mine.next, thisWeek, mine.value),
    every_week: false, this_week: thisWeek, removed, changes, left, blocked, replaces: [],
    ...(moving.length
      ? await ruleImpact(tx, tenantId, week, { staffIds, planned: moving })
      : { past_weeks: [], wage_weeks: [], this_week_changes: false }),
  }
  if (dryRun) return reply
  if (blocked) throw httpError(422, blocked)

  const changedBy = whoDid(req)
  for (const p of moving) {
    await writeTimeline(tx, tenantId, p.rule, p.subj, p.before, p.next, changedBy)
    await RULES[p.rule].writeTail(tx, tenantId, p.subj, p.value)
  }
  return reply
}

// Changes and rows in the order RULES lists their rules, then by subject.
const RULE_ORDER = Object.keys(RULES)
function byRule(a, b) {
  const [x, y] = [subjectKey(a.subj), subjectKey(b.subj)]
  return RULE_ORDER.indexOf(a.rule) - RULE_ORDER.indexOf(b.rule) || (x < y ? -1 : x > y ? 1 : 0)
}

// Why a Remove would move no week, in plain words, with what to do instead:
// a source's no-pot row while the pot it fed before is still off (offPotsOut()
// puts it back), else that nothing moves. p is the plan of the row's field.
async function stuckText(tx, tenantId, row, p, on) {
  const from = row.from_week
  const potId = row.rule === 'source.pot' && p?.intended ? valueIn(p.intended, from, p.tail) : null
  const pot = potId != null ? on?.get(potId) : null
  if (pot && valueIn(pot.list, from, pot.tail) === false) {
    const [[source], [named]] = await Promise.all([
      tx`SELECT s.name, v.name AS venue FROM cash_sc_sources s
           LEFT JOIN venues v ON v.id = s.venue_id AND v.tenant_id = s.tenant_id
          WHERE s.id = ${row.source_id} AND s.tenant_id = ${tenantId}`,
      tx`SELECT name FROM tip_pots WHERE id = ${potId} AND tenant_id = ${tenantId}`,
    ])
    if (source && named) {
      const who = source.venue ? `${source.name} (${source.venue})` : source.name
      const owns = named.name.endsWith('s') ? named.name + "'" : named.name + "'s"
      // The week its Off is from: its latest row on or before the week.
      const since = [...pot.list].reverse().find(e => e.from <= from)?.from ?? ''
      return since
        ? `${who} stays in no pot while ${named.name} is off from ${wcText(since)}. Remove ${owns} switch-off instead.`
        : `${who} stays in no pot while ${named.name} is off. Switch ${named.name} on again first.`
    }
  }
  return 'Removing this change moves no week, so there is nothing to remove.'
}

// The rows of one field (a rule of one subject), oldest first.
function fieldRows(tx, tenantId, rule, subj) {
  return tx`
    SELECT ${RULE_COLUMNS(tx)} FROM rota_rule_changes
     WHERE tenant_id = ${tenantId} AND rule = ${rule}
       AND shift_id IS NOT DISTINCT FROM ${subj.shift_id ?? null}::uuid
       AND role_id IS NOT DISTINCT FROM ${subj.role_id ?? null}::uuid
       AND staff_id IS NOT DISTINCT FROM ${subj.staff_id ?? null}::uuid
       AND pot_id IS NOT DISTINCT FROM ${subj.pot_id ?? null}::uuid
       AND source_id IS NOT DISTINCT FROM ${subj.source_id ?? null}::uuid
     ORDER BY rota_rule_changes.from_week, id
  `
}
