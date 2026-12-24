// src/services/invoiceMatchSvc.js
//
// Invoices against the deliveries they came with (inventory.invoice-matching,
// migration 411). The rule is shared/invoiceMatch.js; this loads what it needs
// and knows which credits were asked for already:
//
//   invoiceChecks(tx, tenantId, po, lines, { prices })   one entry per invoice booked in with the order
//
// Without purchasing prices only what was charged for and didn't come shows,
// with no money.

import { invoiceMatch, creditWords } from '../../../shared/invoiceMatch.js'
import { returnNumberLabel, creditOwed } from '../../../shared/returns.js'
import { returnedOnPo } from './purchaseReturnsSvc.js'

const low = s => String(s || '').trim().toLowerCase()

export async function invoiceChecks(tx, tenantId, po, lines, { prices = false } = {}) {
  const invoices = await tx`
    SELECT id, invoice_number, lines, prices_include_vat, applied_at, subtotal::float8 AS subtotal, vat::float8 AS vat,
           delivery_charge::float8 AS delivery_charge, total::float8 AS total
      FROM purchase_invoices WHERE po_id = ${po.id} AND tenant_id = ${tenantId} AND kind = 'invoice' AND applied_at IS NOT NULL
     ORDER BY applied_at, id`
  // One read again (or a second one) took the lines over: only those still holding some of the order say anything.
  const held = invoices.filter(i => lines.some(l => l.invoice_id === i.id && l.invoice_idxs))
  if (!held.length) return []
  const asked = await tx`
    SELECT rl.claim_key, rl.reason, rl.item_name, rl.credit_expected::float8 AS net, r.id, r.number, r.status, r.invoice_id, i.invoice_number
      FROM purchase_return_lines rl
      JOIN purchase_returns r ON r.id = rl.return_id AND r.tenant_id = rl.tenant_id
      LEFT JOIN purchase_invoices i ON i.id = r.invoice_id AND i.tenant_id = r.tenant_id
     WHERE rl.tenant_id = ${tenantId} AND r.po_id = ${po.id} AND r.kind = 'claim' AND r.status <> 'cancelled'`
  const last = invoices[invoices.length - 1]
  const returned = await returnedOnPo(tx, tenantId, po.id)
  // An order keeps 0 for a supplier with no delivery charge filled in: nothing was agreed, so nothing is too much.
  const deliveryCharge = !po.no_order && Number(po.delivery_charge) > 0 ? Number(po.delivery_charge) : null
  return held.map(inv => {
    // Only the latest invoice's leftover lines mean anything: an earlier one's may be on the later.
    const m = invoiceMatch({ invoice: inv === last ? inv : { ...inv, applied_at: null }, lines, deliveryCharge, noOrder: !!po.no_order, returned })
    // The same invoice, read again or not: by its number, and with none (on either) any of the order's may be it.
    const mine = a => a.invoice_id === inv.id || !inv.invoice_number || !a.invoice_number || a.invoice_number === inv.invoice_number
    // A line of the invoice is known by what it is: read again, its place may be another.
    const same = (a, c) => (c.maybe ? a.reason === c.reason && low(a.item_name) === low(c.name) && Math.abs(a.net - c.net) < 0.005 : a.claim_key === c.key)
    const about = c => asked.find(a => mine(a) && same(a, c))
    // Asked for, and the delivery was corrected (or goods went back) since: the request says another amount than is owed.
    const wrong = asked.filter(a => mine(a) && creditOwed(a) && a.reason !== 'not_ordered').flatMap(a => {
      const now = m.credits.find(c => same(a, c))?.net ?? 0
      return Math.abs(now - a.net) < 0.005 ? [] : [{ id: a.id, label: returnNumberLabel(a.number), name: a.item_name, ...(prices ? { asked: a.net, now } : {}) }]
    })
    const credits = m.credits.map(c => {
      const a = about(c)
      const out = { key: c.key, reason: c.reason, line_id: c.line_id, name: c.name, pack_label: c.pack_label, qty: c.qty, charged: c.charged ?? null, came: c.came ?? null, maybe: !!c.maybe,
        asked: a ? { id: a.id, label: returnNumberLabel(a.number), status: a.status, ...(prices ? { net: a.net } : {}) } : null }
      return prices ? { ...c, ...out } : { ...out, words: creditWords(c) }
    }).filter(c => prices || ['short', 'not_ordered'].includes(c.reason))
    if (!prices) return { invoice_id: inv.id, invoice_number: inv.invoice_number, credits, wrong, agrees: !credits.length && !wrong.length }
    return { ...m, invoice_id: inv.id, invoice_number: inv.invoice_number, credits, wrong, agrees: m.agrees && !wrong.length }
  })
}
