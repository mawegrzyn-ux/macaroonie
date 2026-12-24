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
//   -> { goods, charges, subtotal, vat, total, sums, credits, credit_net, agrees }
//     sums     { lines: true | false | null, total: true | false | null }  null: the invoice doesn't say
//     credits  [{ key, reason, line_id, item_id, name, pack_label, qty, price, vat_rate, net, charged?, came?, ordered_price? }]
//       short        charged for more packs than came
//       overcharged  a price above the one ordered at, on the packs that came
//       not_ordered  a line of the invoice that nothing was booked in for
//       charge       a delivery charge above the one expected
//   CLAIM_REASONS    those four in words

import { round2, lineAmounts, fmtNum } from './procurement.js'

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
const DELIVERY = /deliver|carriage|freight|shipping/i
// Under this a difference is rounding, not money to ask for.
const LEAST = 0.05

export function invoiceMatch({ invoice, lines = [], deliveryCharge = null, noOrder = false } = {}) {
  const read = invoice?.lines || []
  const mine = lines.filter(l => l.invoice_id && l.invoice_id === invoice?.id)
  const products = read.filter(l => !l.is_charge)
  const chargeLines = read.filter(l => l.is_charge)

  const sumOf = list => { const n = list.map(netOf); return n.some(x => x == null) ? null : round2(n.reduce((a, b) => a + b, 0)) }
  const goods = sumOf(products)
  const onLines = sumOf(chargeLines)
  // The delivery charge is given apart, on a line of its own, or both: counted once.
  const apart = known(invoice?.delivery_charge) ? Number(invoice.delivery_charge) : 0
  const both = apart && chargeLines.some(l => netOf(l) != null && Math.abs(netOf(l) - apart) < 0.005)
  const charges = onLines == null ? null : round2(onLines + (both ? 0 : apart))

  // Each line was rounded by itself, so the sum may be out by up to half a penny a line (VAT taken off ones that include it: a penny).
  const near = (a, b, n) => Math.abs(a - b) <= Math.max(0.02, n * (invoice?.prices_include_vat ? 0.01 : 0.005)) + 1e-9
  const all = goods == null || charges == null ? null : round2(goods + charges)
  const vatUnknown = invoice?.prices_include_vat && read.some(l => l.vat_rate == null)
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
    if (!known(l.invoice_price)) continue
    const price = Number(l.invoice_price), vat_rate = known(l.invoice_vat_rate) ? Number(l.invoice_vat_rate) : num(l.vat_rate)
    const base = { line_id: l.id, item_id: l.item_id ?? null, name: l.item_name, pack_label: l.pack_label, vat_rate }
    const came = num(l.received_qty)
    const charged = known(l.invoice_qty) ? Number(l.invoice_qty) : null
    if (charged != null && charged - came > 0.0005) add({ ...base, key: 'short:' + l.id, reason: 'short', qty: round3(charged - came), price, charged, came })
    const ordered = noOrder || l.added_on_receipt || l.receive_status === 'substituted' ? null : num(l.price)
    const paidFor = charged == null ? came : Math.min(charged, came)
    if (ordered != null && price - ordered > 0.0005 && paidFor > 0) {
      add({ ...base, key: 'over:' + l.id, reason: 'overcharged', qty: round3(paidFor), price: Math.round((price - ordered) * 10000) / 10000, charged_price: price, ordered_price: ordered })
    }
  }
  // Only once somebody has booked the invoice in: until then nothing on it has been placed.
  if (invoice?.applied_at) {
    for (const l of products) {
      if (used.has(l.idx)) continue
      const net = netOf(l)
      const qty = known(l.qty) && Number(l.qty) > 0 ? Number(l.qty) : 1
      if (net != null && net > 0) add({ key: 'line:' + l.idx, reason: 'not_ordered', line_id: null, item_id: null, name: l.description, pack_label: l.pack_text || 'pack', qty, price: Math.round((net / qty) * 10000) / 10000, vat_rate: num(l.vat_rate), charged: qty, came: 0 })
    }
  }
  const delivery = chargeLines.find(l => DELIVERY.test(l.description || ''))
  const charged = apart || (delivery ? netOf(delivery) : null)
  if (known(deliveryCharge) && !noOrder && charged != null && charged - Number(deliveryCharge) > 0.0005) {
    add({ key: 'delivery', reason: 'charge', line_id: null, item_id: null, name: 'Delivery charge', pack_label: 'charge', qty: 1, price: round2(charged - Number(deliveryCharge)), vat_rate: num(delivery?.vat_rate), charged_price: charged, ordered_price: Number(deliveryCharge) })
  }
  const credit_net = round2(credits.reduce((n, c) => n + c.net, 0))
  return { goods, charges, subtotal, vat, total, sums, credits, credit_net, agrees: !credits.length && sums.lines !== false && sums.total !== false }
}

/** A credit in words: "Charged for 10, 8 came". money: how to write pounds, left out without prices. */
export function creditWords(c, money = null) {
  if (c.reason === 'short') return 'Charged for ' + fmtNum(c.charged) + ', ' + fmtNum(c.came) + ' came'
  if (c.reason === 'not_ordered') return 'On the invoice, and nothing was booked in for it'
  if (!money) return CLAIM_REASONS[c.reason]
  return c.reason === 'overcharged'
    ? 'Charged ' + money(c.charged_price) + ' for one, ordered at ' + money(c.ordered_price)
    : 'Charged ' + money(c.charged_price) + ', ' + money(c.ordered_price) + ' was expected'
}
