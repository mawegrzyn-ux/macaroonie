// shared/pos/reports.js
//
// Trading-day figures (X report while trading, Z report when the day is
// closed). ONE implementation for the till (offline X report), the cloud
// (Z report, POS reports page, Cash Recon feed) and later the hub.
//
// A trading day (pos_days) opens with the first event after the last Z
// report. Checks belong to the day they were opened in (Z needs every check
// closed first); payments, refunds and voids count on the day they happened
// (each carries day_id), so a refund on yesterday's check counts today.

import { checkTotals, isActiveLine, lineGross, voucherVat } from './pricing.js'
import { TENDERS, GIFT_VOUCHER } from './checks.js'
import { numberText } from './numbers.js'

/** Venue-local date a moment belongs to, when the trading day starts at `dayStartsAt` ('04:00'). */
export function businessDate(at, timeZone = 'Europe/London', dayStartsAt = '00:00') {
  const [h, m] = String(dayStartsAt || '00:00').split(':').map(Number)
  const shifted = new Date(new Date(at).getTime() - ((h || 0) * 60 + (m || 0)) * 60000)
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(shifted)
  const v = Object.fromEntries(parts.map(x => [x.type, x.value]))
  return v.year + '-' + v.month + '-' + v.day
}

const add = (map, key, init) => {
  if (!map.has(key)) map.set(key, init())
  return map.get(key)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const asUuid = v => (typeof v === 'string' && UUID.test(v) ? v : null)
const pence = v => Math.round(Number(v) || 0)

/**
 * The version of the breakdowns below a stored check carries (pos_checks.proj_v).
 * Raising it makes backfillCheckProjections() (api/src/services/posSvc.js, at
 * the API's start) write every older check's breakdowns again from today's
 * checkBreakdowns(); migration 365 moved the partial index the backfill finds
 * them by (pos_checks_unprojected, proj_v < 2) with it. 2 (gift vouchers R1):
 * an item voucher's discount is stored as kind voucher.
 */
export const CHECK_BREAKDOWNS_V = 2

/**
 * A check's discounts, charges and VAT by rate as rows to store beside it
 * (pos_check_discounts, pos_check_charges, pos_check_vat), with who
 * cancelled it and what it was worth. All of it comes from checkTotals()
 * and the check itself, the way dayFigures() reads them, so a report that
 * adds the rows up gets the till's own figures (docs/REPORTS.md 5.4).
 *
 * A discount's kind: discount | comp | promotion | combo (an automatic meal
 * deal) | reward (a loyalty reward) | voucher (an item gift voucher taking
 * its dishes to nothing, docs/VOUCHERS.md 7: R1 keeps it out of the day's
 * discounts). Discounts that came to nothing aren't kept; nor are charges
 * that neither counted nor would have.
 */
export function checkBreakdowns(check, totals = checkTotals(check)) {
  const own = Object.fromEntries((check.discounts || []).map(d => [d.id, d]))
  const discounts = []
  for (const d of totals.discounts) {
    if (!(d.amount > 0)) continue
    const o = d.promotion ? null : own[d.id]
    discounts.push({
      idx: discounts.length,
      kind: d.promotion ? (d.combo ? 'combo' : 'promotion') : d.comp ? 'comp' : o?.loyalty_redemption_id ? 'reward' : o?.voucher_hold_id ? 'voucher' : 'discount',
      name: String(d.name || (d.promotion ? 'Promotion' : d.comp ? 'Comp' : 'Discount')).slice(0, 200),
      scope: d.scope === 'line' ? 'line' : 'check',
      amount: pence(d.amount),
      reason: o?.reason ? String(o.reason).slice(0, 300) : null,
      applied_by: asUuid(o?.by),
      approved_by: asUuid(o?.approved_by),
      applied_at: o?.at ?? null,
    })
  }
  const charges = []
  totals.charges.forEach((x, i) => {
    if (!x.amount && !x.would_be) return
    const o = (check.charges || [])[i] || {}
    charges.push({
      idx: charges.length,
      name: String(x.name || 'Charge').slice(0, 200),
      kind: x.kind === 'amount' ? 'amount' : 'percent',
      optional: !!x.optional,
      amount: pence(x.amount),
      would_be: pence(x.would_be),
      removed: !!x.removed,
      waiting: !!x.waiting,
      vat_rate: Number(x.vat_rate) || 0,
      remove_reason: x.removed && o.reason ? String(o.reason).slice(0, 300) : null,
      removed_by: x.removed ? asUuid(o.removed_by) : null,
      approved_by: x.removed ? asUuid(o.approved_by) : null,
    })
  })
  const vat = totals.vat.map(v => ({ rate: Number(v.rate) || 0, net: pence(v.net), vat: pence(v.vat), gross: pence(v.gross) }))
  const c = check.cancelled
  const cancelled = c ? {
    at: c.at ?? null,
    reason: c.reason ? String(c.reason).slice(0, 300) : null,
    // What it was worth when cancelled; older ones: every line left on it (as dayFigures() reads it).
    value: pence(c.value ?? (check.lines || []).reduce((s, l) => s + lineGross(l), 0)),
    by: asUuid(c.by),
    approved_by: asUuid(c.approved_by),
    day_id: asUuid(c.day_id ?? check.day_id),
  } : null
  return { discounts, charges, vat, cancelled }
}


const ITEM_VOUCHERS_NONE = () => ({ count: 0, gross: 0, net: 0, vat: 0 })
const voucherCounts = () => ({ count: 0, amount: 0, by_kind: { money: { count: 0, amount: 0 }, item: ITEM_VOUCHERS_NONE() } })
/**
 * One gift voucher sold (check.vouchers) into a voucherCounts(); an item
 * voucher's VAT by its rate into vat. Its VAT is voucherVat() (pricing.js),
 * the rule the check and the receipt use.
 */
function countVoucher(into, v, vat) {
  const { amount, rate, vat: tax, net } = voucherVat(v)
  into.count++; into.amount += amount
  if (v.kind === 'item') {
    const k = into.by_kind.item
    k.count++; k.gross += amount; k.vat += tax; k.net += net
    if (vat && rate != null) {
      const row = add(vat, rate, () => ({ rate, net: 0, vat: 0, gross: 0, item_vouchers: true }))
      row.gross += amount; row.vat += tax; row.net += net
    }
  } else {
    into.by_kind.money.count++; into.by_kind.money.amount += amount
  }
}

/**
 * Figures for one trading day.
 *   checks  every check opened that day, plus any older check with a
 *           payment, refund or void that day
 *   dayId   the day
 * Returns plain numbers in pence (see the fields below).
 *
 * Gift vouchers (docs/VOUCHERS.md 7, step R1) are never sales:
 *   vouchers.sold      the vouchers sold on checks that closed with them that
 *                      day (count, amount; by_kind money { count, amount } and
 *                      item { count, gross, net, vat }): a money voucher has no
 *                      VAT (multi-purpose), an item voucher its VAT at sale
 *                      (single-purpose), also in vat as rows marked item_vouchers
 *   vouchers.refunded  vouchers sold whose sale was refunded that day (a refund
 *                      naming voucher_ids), the same shape; the refund itself is
 *                      in refunds and the tenders as any other
 *   vouchers.redeemed  gift voucher payments that day (the gift_voucher tender:
 *                      count, amount) and refunds back onto vouchers (refunds)
 *   vouchers.items_redeemed  item vouchers spent on dishes of the day's closed
 *                      checks: count, cover (what came off the dishes: the
 *                      discount of kind voucher) and face (what they were sold for)
 *   vouchers.checks    closed checks of the day that only sold vouchers (no
 *                      active line): not in counts.closed, covers, order_types
 *                      or staff checks, so Checks and Average check are the
 *                      food checks (their money is in the tenders as any other)
 * sales and discounts leave the item vouchers' cover out (a covered dish counts
 * its units with net 0, and no VAT: that was paid at sale); tenders include
 * gift_voucher and takings keep their meaning (every tender plus tips, less
 * refunds); takings_money is takings without the gift_voucher tender.
 */
export function dayFigures(checks, dayId) {
  const counts = { closed: 0, open: 0, void: 0, merged: 0 }
  let covers = 0
  const sales = { gross: 0, discounts: 0, net: 0, service_charge: 0, total: 0, vat_total: 0 }
  const vat = new Map()
  const byStream = new Map()
  const byType = new Map()
  const byTender = new Map()
  const byStaff = new Map()
  const discounts = new Map()
  // Charges by name (shared/pos/charges.js): what they came to, and how
  // often and how much was taken off.
  const charges = new Map()
  const items = new Map()
  const voids = { count: 0, qty: 0, value: 0, lines: [] }
  const refunds = { count: 0, amount: 0, lines: [] }
  // Orders called off with Cancel order (checks.js check.closed cancel_reason).
  const cancelled = { count: 0, lines: [] }
  const openChecks = []
  let tips = 0
  // Gift vouchers (the doc above); their VAT rows go in vatVouchers, then into vat marked item_vouchers.
  const vouchers = {
    sold: voucherCounts(), refunded: voucherCounts(),
    redeemed: { count: 0, amount: 0, refunds: 0 },
    items_redeemed: { count: 0, cover: 0, face: 0 },
    checks: 0,
  }
  const vatVouchers = new Map()

  for (const c of checks) {
    const inDay = c.day_id === dayId
    // A counter sale of gift vouchers alone: a check, but not a meal (vouchers.checks).
    const vouchersOnly = c.status === 'closed' && (c.vouchers || []).length > 0 && !(c.lines || []).some(isActiveLine)
    if (inDay && vouchersOnly) vouchers.checks++
    else if (inDay) counts[c.status] = (counts[c.status] || 0) + 1

    if (c.cancelled && (c.cancelled.day_id ?? c.day_id) === dayId) {
      // What it was worth when cancelled (checks.js); older ones: every line left on it.
      const value = c.cancelled.value ?? (c.lines || []).reduce((s, l) => s + lineGross(l), 0)
      cancelled.count++
      cancelled.lines.push({ check_id: c.id, number: numberText(c), order_no: c.order_no ?? null, reason: c.cancelled.reason, value, by: c.cancelled.by, approved_by: c.cancelled.approved_by || null, at: c.cancelled.at })
    }

    if (inDay && c.status === 'open') {
      const t = checkTotals(c)
      openChecks.push({ id: c.id, number: numberText(c), order_no: c.order_no, table_id: c.table_id, tab_name: c.tab_name, total: t.total, balance: t.balance, server_id: c.server_id })
    }

    // Sold: locked when the check closed with them, on the day they were added.
    for (const v of c.vouchers || []) {
      if (v.locked && (v.day_id ?? c.day_id) === dayId) countVoucher(vouchers.sold, v, vatVouchers)
    }

    if (inDay && c.status === 'closed') {
      const t = checkTotals(c)
      // What item gift vouchers took off dishes: not sales, not a discount.
      const cover = t.voucher_cover || 0
      if (!vouchersOnly) covers += Number(c.covers) || 0
      sales.gross += t.subtotal - cover
      sales.discounts += t.discount - cover
      sales.net += t.net
      sales.service_charge += t.service_charge
      sales.total += t.total
      sales.vat_total += t.vat_total
      for (const v of t.vat) {
        const row = add(vat, v.rate, () => ({ rate: v.rate, net: 0, vat: 0, gross: 0 }))
        row.net += v.net; row.vat += v.vat; row.gross += v.gross
      }
      const lineById = Object.fromEntries(c.lines.map(l => [l.id, l]))
      for (const lt of t.lines) {
        const l = lineById[lt.id]
        const sid = l.revenue_stream_id || c.revenue_stream_id || null
        const rs = add(byStream, sid, () => ({ id: sid, net: 0, vat: 0, gross: 0, discount: 0, items: 0 }))
        const lv = lt.voucher || 0
        rs.net += lt.net; rs.vat += lt.vat; rs.gross += lt.gross - lv; rs.discount += lt.discount - lv; rs.items += l.qty
        const it = add(items, l.item_id || l.name, () => ({ item_id: l.item_id || null, name: l.name, qty: 0, net: 0 }))
        it.qty += l.qty; it.net += lt.net
      }
      for (const x of t.charges) {
        if (!x.amount && !(x.removed && x.would_be)) continue
        const row = add(charges, x.name, () => ({ name: x.name, count: 0, amount: 0, removed: 0, removed_value: 0 }))
        if (x.amount) { row.count++; row.amount += x.amount }
        if (x.removed) { row.removed++; row.removed_value += x.would_be }
      }
      const own = Object.fromEntries((c.discounts || []).map(d => [d.id, d]))
      for (const d of t.discounts) {
        if (d.amount <= 0) continue
        if (d.voucher) {
          // An item gift voucher spent: Item vouchers redeemed, never a discount.
          vouchers.items_redeemed.count++
          vouchers.items_redeemed.cover += d.amount
          vouchers.items_redeemed.face += Number(own[d.id]?.face) || 0
          continue
        }
        const row = add(discounts, (d.promotion ? 'promo:' : d.comp ? 'comp:' : 'disc:') + d.name, () => ({ name: d.name, comp: !!d.comp, promotion: !!d.promotion, count: 0, amount: 0 }))
        row.count++; row.amount += d.amount
      }
      if (!vouchersOnly) {
        const ot = add(byType, c.order_type_id || null, () => ({ id: c.order_type_id || null, checks: 0, net: 0, total: 0 }))
        ot.checks++; ot.net += t.net; ot.total += t.total
        const s = add(byStaff, c.server_id, () => ({ id: c.server_id, checks: 0, net: 0, total: 0, tips: 0, covers: 0 }))
        s.checks++; s.net += t.net; s.total += t.total; s.covers += Number(c.covers) || 0
      }
    }

    for (const p of c.payments || []) {
      if (p.voided || p.day_id !== dayId) continue
      const row = add(byTender, p.tender, () => ({ tender: p.tender, count: 0, amount: 0, tips: 0, refunds: 0 }))
      row.count++; row.amount += p.amount; row.tips += p.tip || 0
      if (p.tender === GIFT_VOUCHER) { vouchers.redeemed.count++; vouchers.redeemed.amount += p.amount }
      tips += p.tip || 0
      const s = add(byStaff, p.by, () => ({ id: p.by, checks: 0, net: 0, total: 0, tips: 0, covers: 0 }))
      s.tips += p.tip || 0
    }
    for (const r of c.refunds || []) {
      if (r.day_id !== dayId) continue
      refunds.count++; refunds.amount += r.amount
      refunds.lines.push({ check_id: c.id, number: numberText(c), tender: r.tender, amount: r.amount, reason: r.reason, by: r.by, approved_by: r.approved_by || null, at: r.at })
      const row = add(byTender, r.tender, () => ({ tender: r.tender, count: 0, amount: 0, tips: 0, refunds: 0 }))
      row.refunds += r.amount
      if (r.tender === GIFT_VOUCHER) vouchers.redeemed.refunds += r.amount
      // A sale refund: the vouchers it names, sold on this check, are refunded.
      for (const id of r.voucher_ids || []) {
        const v = (c.vouchers || []).find(x => x.voucher_id === id)
        if (v) countVoucher(vouchers.refunded, v, null)
      }
    }
    for (const l of c.lines || []) {
      if (isActiveLine(l) || l.voided?.day_id !== dayId) continue
      const value = lineGross(l)
      voids.count++; voids.qty += l.qty; voids.value += value
      voids.lines.push({ check_id: c.id, number: numberText(c), name: l.name, qty: l.qty, value, reason: l.voided.reason, waste: l.voided.waste, by: l.voided.by, approved_by: l.voided.approved_by, at: l.voided.at })
    }
  }

  const tenders = [...byTender.values()].map(t => ({
    ...t, label: TENDERS.find(x => x.key === t.tender)?.label || t.tender, net: t.amount - t.refunds,
  }))
  const cash = byTender.get('cash')
  const takings = tenders.reduce((s, t) => s + t.amount + t.tips - t.refunds, 0)
  const gift = tenders.find(t => t.tender === GIFT_VOUCHER)
  return {
    counts, covers,
    sales: { ...sales, average_check: counts.closed ? Math.round(sales.total / counts.closed) : 0, per_cover: covers ? Math.round(sales.total / covers) : 0 },
    // VAT by rate on sales, then item vouchers sold by rate (item_vouchers: true).
    vat: [...[...vat.values()].sort((a, b) => a.rate - b.rate), ...[...vatVouchers.values()].sort((a, b) => a.rate - b.rate)],
    revenue_streams: [...byStream.values()],
    order_types: [...byType.values()],
    tenders,
    takings,
    // Money taken: every tender but gift vouchers (they were paid for when sold).
    takings_money: takings - (gift ? gift.amount + gift.tips - gift.refunds : 0),
    vouchers,
    tips,
    refunds,
    voids,
    cancelled,
    discounts: [...discounts.values()].sort((a, b) => b.amount - a.amount),
    charges: [...charges.values()].sort((a, b) => b.amount - a.amount),
    items: [...items.values()].sort((a, b) => b.qty - a.qty),
    staff: [...byStaff.values()],
    open_checks: openChecks,
    cash_expected: cash ? cash.amount + cash.tips - cash.refunds : 0,
  }
}
