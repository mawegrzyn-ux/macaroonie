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
import { returnNumberLabel } from '../../../shared/returns.js'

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
    SELECT rl.claim_key, r.id, r.number, r.status, r.invoice_id, i.invoice_number
      FROM purchase_return_lines rl
      JOIN purchase_returns r ON r.id = rl.return_id AND r.tenant_id = rl.tenant_id
      LEFT JOIN purchase_invoices i ON i.id = r.invoice_id AND i.tenant_id = r.tenant_id
     WHERE rl.tenant_id = ${tenantId} AND r.po_id = ${po.id} AND r.kind = 'claim' AND r.status <> 'cancelled'`
  const last = invoices[invoices.length - 1]
  return held.map(inv => {
    // Only the latest invoice's leftover lines mean anything: an earlier one's may be on the later.
    const m = invoiceMatch({ invoice: inv === last ? inv : { ...inv, applied_at: null }, lines, deliveryCharge: po.no_order ? null : po.delivery_charge, noOrder: !!po.no_order })
    const about = c => asked.find(a => a.claim_key === c.key && (c.line_id || a.invoice_id === inv.id || (inv.invoice_number && a.invoice_number === inv.invoice_number)))
    const credits = m.credits.map(c => {
      const a = about(c)
      const out = { key: c.key, reason: c.reason, line_id: c.line_id, name: c.name, pack_label: c.pack_label, qty: c.qty, charged: c.charged ?? null, came: c.came ?? null,
        asked: a ? { id: a.id, label: returnNumberLabel(a.number), status: a.status } : null }
      return prices ? { ...c, ...out } : { ...out, words: creditWords(c) }
    }).filter(c => prices || ['short', 'not_ordered'].includes(c.reason))
    if (!prices) return { invoice_id: inv.id, invoice_number: inv.invoice_number, credits, agrees: !credits.length }
    return { ...m, invoice_id: inv.id, invoice_number: inv.invoice_number, credits }
  })
}
