// shared/invoiceMatch.js
//
// A supplier's invoice against what was booked in (inventory.invoice-matching,
// migration 411): whether the invoice adds up, what it charges for that never
// came, what it charges above the price ordered at, and so the credit to ask
// for. Plain ESM, the one implementation: the order's page, POST
// /purchasing/pos/:id/claims (which works it out again, never from the page's
// figures) and the tests. Money is before VAT, per pack.
//
//   invoiceMatch({ invoice, lines, deliveryCharge, noOrder })
//     invoice         a purchase_invoices row: lines (the reading), subtotal, vat, delivery_charge, total
//     lines           the order's lines: invoice_id, invoice_qty (packs charged), invoice_idxs, invoice_price,
//                     invoice_vat_rate, received_qty, price (ordered at), added_on_receipt, qty
//     deliveryCharge  the delivery charge the order expected (null: not known)
//     returned        packs going back by line id (returnedOf()): a return is credited at the whole price already
//   -> { goods, charges, subtotal, vat, total, sums, credits, credit_net, agrees }
//     sums     { lines: true | false | null, total: true | false | null }  null: the invoice doesn't say
//     credits  [{ key, reason, line_id, item_id, name, pack_label, qty, price, vat_rate, net, charged?, came?, ordered_price? }]
//       short        charged for more packs than came
//       overcharged  a price above the one ordered at, on the packs that came
//       not_ordered  a line of the invoice that nothing was booked in for. It may have come and not be stock
//                    (paper towels), so it is only `maybe`: asked about, in no sum of what is owed
//       charge       a delivery charge above the one expected
//   chargedFor(lines, line)   what several lines of a reading charged for one of the order's lines: { qty, price }
//   CLAIM_REASONS    those four in words

import { round2, lineAmounts, fmtNum, packBaseQty } from './procurement.js'

export const CLAIM_REASONS = {
  short: 'Charged for, didn\'t come',
  overcharged: 'Charged above the price ordered at',
  not_ordered: 'On the invoice, not on the delivery',
  charge: 'A charge above the one agreed',
}

const num = v => (v == null || v === '' ? 0 : Number(v))
const round3 = n => Math.round(Number(n) * 1000) / 1000
const known = v => v != null && v !== '' && Number.isFinite(Number(v))
/** What a line of the reading comes to: its own total, else its quantity at its price. */
const netOf = l => (known(l.line_total) ? Number(l.line_total) : known(l.qty) && known(l.unit_price) ? round2(Number(l.qty) * Number(l.unit_price)) : null)
/**
 * What these lines of a reading (one product, maybe over several) charged for a line of the order,
 * in that line's packs. line: { id?, quote_id?, pack_base_qty, base_unit }.
 *   qty    null when one of them can't be said in its packs (invoiced by the kilo against a case, and
 *          not converted): never guessed, or a full delivery would look short
 *   price  per pack before VAT, over all of them by quantity; null when none has a price
 */
export function chargedFor(read, line) {
  const packs = l => {
    const matched = (line?.id && l.match?.line_id === line.id) || (line?.quote_id && l.match?.quote_id === line.quote_id)
    if (matched && l.qty_known === true && known(l.qty_packs)) return Number(l.qty_packs)
    const size = l.pack && line?.base_unit ? packBaseQty({ pack_count: l.pack.count, pack_qty: l.pack.qty, pack_unit: l.pack.unit }, line.base_unit) : null
    return size && known(l.qty) && Math.abs(size - num(line.pack_base_qty)) < 1e-6 * Math.max(1, size) ? Number(l.qty) : null
  }
  const each = read.map(packs)
  const priced = read.map((l, i) => ({ price: known(l.price_pack) ? Number(l.price_pack) : null, qty: each[i] ?? num(l.qty_packs) })).filter(x => x.price != null)
  const total = priced.reduce((n, x) => n + x.qty, 0)
  return {
    qty: each.includes(null) ? null : Math.max(0, round3(each.reduce((a, b) => a + b, 0))),
    price: !priced.length ? null : priced.length === 1 || !(total > 0) ? priced[0].price
      : Math.round(priced.reduce((n, x) => n + x.price * x.qty, 0) / total * 10000) / 10000,
  }
}

const DELIVERY = /deliver|carriage|freight|shipping/i
// Under this a difference is rounding, not money to ask for.
const LEAST = 0.05

export function invoiceMatch({ invoice, lines = [], deliveryCharge = null, noOrder = false, returned = new Map() } = {}) {
  const read = invoice?.lines || []
  const mine = lines.filter(l => l.invoice_id && l.invoice_id === invoice?.id)
  const products = read.filter(l => !l.is_charge)
  const chargeLines = read.filter(l => l.is_charge)

  const sumOf = list => { const n = list.map(netOf); return n.some(x => x == null) ? null : round2(n.reduce((a, b) => a + b, 0)) }
  const goods = sumOf(products)
  const onLines = sumOf(chargeLines)
  // The delivery charge is given apart, on a line of its own, or both: counted once.
  const delivery = chargeLines.find(l => DELIVERY.test(l.description || ''))
  // Prices with VAT in them: the line has it taken off, the charge given apart may not, so the line is the one read.
  const incVat = !!invoice?.prices_include_vat
  const given = known(invoice?.delivery_charge) ? Number(invoice.delivery_charge) : 0
  const apart = incVat ? 0 : given
  const both = apart && chargeLines.some(l => netOf(l) != null && Math.abs(netOf(l) - apart) < 0.005)
  const charges = onLines == null ? null : round2(onLines + (both ? 0 : apart))

  // Each line was rounded by itself, so the sum may be out by up to half a penny a line (VAT taken off ones that include it: a penny).
  const near = (a, b, n) => Math.abs(a - b) <= Math.max(0.02, n * (invoice?.prices_include_vat ? 0.01 : 0.005)) + 1e-9
  const all = goods == null || charges == null ? null : round2(goods + charges)
  const noRate = l => incVat && l?.vat_rate == null
  const vatUnknown = read.some(noRate) || (incVat && given > 0 && !delivery)
  const subtotal = known(invoice?.subtotal) ? Number(invoice.subtotal) : null
  const vat = known(invoice?.vat) ? Number(invoice.vat) : null
  const total = known(invoice?.total) ? Number(invoice.total) : null
  const sums = {
    // A subtotal is before or after the delivery charge: either is right.
    lines: all == null || subtotal == null || vatUnknown ? null : near(all, subtotal, read.length) || near(round2(all - (charges || 0)), subtotal, read.length) || near(round2(all - apart), subtotal, read.length),
    total: subtotal == null || vat == null || total == null ? null : near(round2(subtotal + vat), total, 1) || near(round2(subtotal + vat + apart), total, 1),
  }

  const credits = []
  const add = c => {
    const { net } = lineAmounts({ qty: c.qty, price: c.price, vat_rate: c.vat_rate })
    if (net >= LEAST) credits.push({ ...c, net })
  }
  const used = new Set()
  for (const l of mine) {
    for (const i of l.invoice_idxs || []) used.add(i)
    // What can't be compared is never asked for: no price, packs that couldn't be converted, or VAT nobody could take off.
    if (!known(l.invoice_price) || !known(l.invoice_qty) || (l.invoice_idxs || []).some(i => noRate(read[i]))) continue
    const price = Number(l.invoice_price), vat_rate = known(l.invoice_vat_rate) ? Number(l.invoice_vat_rate) : num(l.vat_rate)
    const base = { line_id: l.id, item_id: l.item_id ?? null, name: l.item_name, pack_label: l.pack_label, vat_rate }
    const came = num(l.received_qty)
    const charged = Number(l.invoice_qty)
    if (charged - came > 0.0005) add({ ...base, key: 'short:' + l.id, reason: 'short', qty: round3(charged - came), price, charged, came })
    const ordered = noOrder || l.added_on_receipt || l.receive_status === 'substituted' ? null : num(l.price)
    const paidFor = Math.max(0, round3(Math.min(charged, came - (returned.get(l.id) || 0))))
    if (ordered != null && price - ordered > 0.0005 && paidFor > 0) {
      add({ ...base, key: 'over:' + l.id, reason: 'overcharged', qty: round3(paidFor), price: Math.round((price - ordered) * 10000) / 10000, charged_price: price, ordered_price: ordered })
    }
  }
  // Only once somebody has booked the invoice in: until then nothing on it has been placed.
  if (invoice?.applied_at) {
    for (const l of products) {
      if (used.has(l.idx) || noRate(l)) continue
      const net = netOf(l)
      const qty = known(l.qty) && Number(l.qty) > 0 ? Number(l.qty) : 1
      if (net != null && net > 0) add({ key: 'line:' + l.idx, reason: 'not_ordered', maybe: true, line_id: null, item_id: null, name: l.description, pack_label: l.pack_text || '', qty, price: Math.round((net / qty) * 10000) / 10000, vat_rate: num(l.vat_rate), charged: qty, came: 0 })
    }
  }
  const charged = apart || (delivery && !noRate(delivery) ? netOf(delivery) : null)
  if (known(deliveryCharge) && !noOrder && charged != null && charged - Number(deliveryCharge) > 0.0005) {
    add({ key: 'delivery', reason: 'charge', line_id: null, item_id: null, name: 'Delivery charge', pack_label: '', qty: 1, price: round2(charged - Number(deliveryCharge)), vat_rate: num(delivery?.vat_rate), charged_price: charged, ordered_price: Number(deliveryCharge) })
  }
  const credit_net = round2(credits.filter(c => !c.maybe).reduce((n, c) => n + c.net, 0))
  return { goods, charges, subtotal, vat, total, sums, credits, credit_net, agrees: !credits.length && sums.lines !== false && sums.total !== false }
}

/** A credit in words: "Charged for 10, 8 came". money: how to write pounds, left out without prices. */
export function creditWords(c, money = null) {
  if (c.reason === 'short') return 'Charged for ' + fmtNum(c.charged) + ', ' + fmtNum(c.came) + ' came'
  if (c.reason === 'not_ordered') return 'On the invoice, and nothing was booked in for it. Did it come?'
  if (!money) return CLAIM_REASONS[c.reason]
  return c.reason === 'overcharged'
    ? 'Charged ' + money(c.charged_price) + ' for one, ordered at ' + money(c.ordered_price)
    : 'Charged ' + money(c.charged_price) + ', ' + money(c.ordered_price) + ' was expected'
}
