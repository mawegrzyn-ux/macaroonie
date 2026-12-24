// src/routes/purchaseInvoices.js
//
// Suppliers' invoices once a delivery is booked in, mounted at /api/purchasing
// (inventory wave 9, migration 411). Reading one is routes/documentRead.js,
// booking in with it routes/purchasing.js.
//
//   GET  /invoices/:id/files/:n   a photo or PDF of an invoice or credit note; the only way to
//                                 one (services/invoiceFiles.js), for people who see purchasing prices
//   POST /pos/:id/claims          { invoice_id, items: [{ key, net }], note } asks for the credit the
//                                 invoice owes: a purchase_returns row of kind 'claim', which is then
//                                 sent, credited and chased as a return is. What is owed is worked out
//                                 again here (shared/invoiceMatch.js); net is what the page showed
//   GET  /venues/:venueId/to-price   deliveries with something booked in without a price
//   PUT  /pos/:id/prices          { lines: [{ id, price, vat_rate }] } what those cost, for people who see prices

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requireAnyPermission, permissionLevel } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { stockPerson } from '../services/stockSvc.js'
import { loadPo, loadPoLines, loadVenue } from '../services/purchasingSvc.js'
import { readStream, sizeOf } from '../services/privateStore.js'
import { invoiceChecks } from '../services/invoiceMatchSvc.js'
import { nextReturnNumber, loadReturn, returnViews } from '../services/purchaseReturnsSvc.js'
import { creepBefore, priceChanged, firesCostAlerts } from '../services/priceCreepSvc.js'
import { returnTotals } from '../../../shared/returns.js'
import { PRICES_MODULE, seesPurchasingPrices, orderTotals } from '../../../shared/procurement.js'

const Id = z.string().uuid()
export const ClaimBody = z.object({
  invoice_id: Id,
  items: z.array(z.object({ key: z.string().min(1).max(80), net: z.number().min(0).max(10000000) }).strict()).min(1).max(200),
  note: z.string().trim().max(500).nullable().optional(),
}).strict()
export const PricesBody = z.object({
  lines: z.array(z.object({ id: Id, price: z.number().min(0).max(10000000), vat_rate: z.number().min(0).max(100).optional() }).strict()).min(1).max(200),
}).strict()

const canRead = requireAnyPermission(['purchasing', 'purchasing_setup', 'purchasing_approve'], 'view')
const canOrderOrApprove = requireAnyPermission(['purchasing', 'purchasing_approve'], 'manage')
const mustSeePrices = async (req, words) => {
  if (!seesPurchasingPrices(await permissionLevel(req, PRICES_MODULE))) throw httpError(403, words, { code: 'prices' })
}

export default async function purchaseInvoiceRoutes(app) {
  app.addHook('preHandler', requireAuth)
  firesCostAlerts(app)

  app.get('/invoices/:id/files/:n', { preHandler: canRead }, async (req, reply) => {
    await mustSeePrices(req, 'An invoice shows what the supplier charges, and your role doesn\'t see prices')
    const { id, n } = z.object({ id: Id, n: z.coerce.number().int().min(0).max(50) }).parse(req.params)
    const [row] = await withTenant(req.tenantId, tx => tx`SELECT files FROM purchase_invoices WHERE id = ${id} AND tenant_id = ${req.tenantId}`)
    const f = row?.files?.[n]
    const size = f?.key ? await sizeOf(f.key) : null
    if (size == null) throw httpError(404, 'This file isn\'t here any more')
    reply.header('Content-Type', f.media_type || 'application/octet-stream')
    reply.header('Content-Length', size)
    reply.header('Content-Disposition', 'inline')
    reply.header('Cache-Control', 'private, no-store')
    reply.header('X-Content-Type-Options', 'nosniff')
    return reply.send(readStream(f.key))
  })

  app.post('/pos/:id/claims', { preHandler: canOrderOrApprove }, async (req, reply) => {
    const b = ClaimBody.parse(req.body || {})
    await mustSeePrices(req, 'Asking for a credit needs to see what the supplier charged, and your role doesn\'t see prices')
    const { by } = await stockPerson(req)
    const level = await permissionLevel(req, 'purchasing_approve')
    const view = await withTenant(req.tenantId, async tx => {
      // The delivery locked: two people can't both ask for the same credit.
      const [lock] = await tx`SELECT id FROM purchase_orders WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId} FOR UPDATE`
      if (!lock) throw httpError(404, 'This order isn\'t here any more')
      const po = await loadPo(tx, req.tenantId, lock.id)
      const lines = await loadPoLines(tx, req.tenantId, po.id)
      const check = (await invoiceChecks(tx, req.tenantId, po, lines, { prices: true })).find(c => c.invoice_id === b.invoice_id)
      const picked = b.items.map(i => {
        const c = check?.credits.find(x => x.key === i.key)
        if (!c || c.asked || Math.abs(c.net - i.net) >= 0.005) {
          throw httpError(409, c?.asked ? `The credit for ${c.name} was asked for already, on ${c.asked.label}.` : 'What this invoice owes you changed while you had it open. Look at it again first.', { code: 'changed_meanwhile' })
        }
        return c
      })
      if (new Set(picked.map(c => c.key)).size !== picked.length) throw httpError(422, 'Something is picked twice')
      const byId = new Map(lines.map(l => [l.id, l]))
      const rows = picked.map((c, i) => {
        const l = c.line_id ? byId.get(c.line_id) : null
        const size = l ? l.pack_base_qty : 1
        return {
          tenant_id: req.tenantId, claim_key: c.key, po_line_id: l?.id ?? null, item_id: l?.item_id ?? null, item_name: c.name,
          product_name: l?.invoice_name ?? l?.product_name ?? null, supplier_code: l?.invoice_code ?? l?.supplier_code ?? null,
          pack_label: c.pack_label, base_unit: l?.base_unit ?? 'each', pack_base_qty: size, qty: c.qty, qty_base: Math.round(c.qty * size * 10000) / 10000,
          price: c.price, vat_rate: c.vat_rate, credit_expected: c.net, reason: c.reason, note: null, sort_order: i,
        }
      })
      const totals = returnTotals(rows)
      const [ret] = await tx`
        INSERT INTO purchase_returns ${tx({
          tenant_id: req.tenantId, number: await nextReturnNumber(tx, req.tenantId), kind: 'claim', invoice_id: b.invoice_id, venue_id: po.venue_id, po_id: po.id,
          supplier_id: po.supplier_id, status: 'open', note: b.note || null, returned_at: new Date(), created_by: by, credit_expected: totals.net, credit_vat: totals.vat,
        })} RETURNING id`
      await tx`INSERT INTO purchase_return_lines ${tx(rows.map(r => ({ ...r, return_id: ret.id })))}`
      const canApprove = level === 'manage'
      return (await returnViews(tx, req.tenantId, [await loadReturn(tx, req.tenantId, ret.id)], { prices: true, canStart: true, canApprove }))[0]
    })
    return reply.code(201).send(view)
  })

  app.get('/venues/:venueId/to-price', { preHandler: canOrderOrApprove }, async req => {
    if (!seesPurchasingPrices(await permissionLevel(req, PRICES_MODULE))) return []
    return withTenant(req.tenantId, async tx => {
      await loadVenue(tx, req.tenantId, req.params.venueId)
      return tx`
        SELECT po.id, po.number, po.no_order, po.delivery_date::text AS delivery_date, s.name AS supplier_name, count(*)::int AS items
          FROM purchase_order_lines l
          JOIN purchase_orders po ON po.id = l.po_id AND po.tenant_id = l.tenant_id
          JOIN suppliers s ON s.id = po.supplier_id AND s.tenant_id = po.tenant_id
         WHERE l.tenant_id = ${req.tenantId} AND l.price_missing AND l.received_qty > 0 AND po.venue_id = ${req.params.venueId} AND po.status = 'received'
         GROUP BY po.id, s.name ORDER BY po.delivery_date, po.number LIMIT 100`
    })
  })

  // What was booked in without a price is given one, once; a price that is there is corrected with the delivery.
  app.put('/pos/:id/prices', { preHandler: canOrderOrApprove }, async req => {
    const b = PricesBody.parse(req.body || {})
    await mustSeePrices(req, 'Your role doesn\'t see supplier prices, so it can\'t add one')
    return withTenant(req.tenantId, async tx => {
      const [po] = await tx`SELECT id, venue_id, no_order, status FROM purchase_orders WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId} FOR UPDATE`
      if (!po) throw httpError(404, 'This order isn\'t here any more')
      if (po.status !== 'received') throw httpError(409, 'Prices are added once the delivery is booked in')
      const by = new Map((await loadPoLines(tx, req.tenantId, po.id)).map(l => [l.id, l]))
      for (const g of b.lines) {
        const l = by.get(g.id)
        if (!l) throw httpError(404, 'Line not found')
        if (!l.price_missing) throw httpError(409, `${l.item_name} has a price already: somebody added it meanwhile`, { code: 'changed_meanwhile' })
      }
      const itemIds = [...new Set(b.lines.map(g => by.get(g.id).item_id).filter(Boolean))]
      const snap = await creepBefore(tx, req.tenantId, { source: 'delivery', itemIds, venueIds: [po.venue_id] })
      for (const g of b.lines) {
        await tx`
          UPDATE purchase_order_lines SET invoice_price = ${g.price}, price = CASE WHEN quote_id IS NULL THEN ${g.price} ELSE price END, price_missing = false ${g.vat_rate === undefined ? tx`` : tx`, invoice_vat_rate = ${g.vat_rate}`}
           WHERE id = ${g.id} AND tenant_id = ${req.tenantId}`
      }
      // Goods of it already going back were on their return with no price: what they are worth is asked for now.
      const back = await tx`
        SELECT rl.id, rl.return_id, rl.po_line_id, rl.qty::float8 AS qty FROM purchase_return_lines rl
          JOIN purchase_returns r ON r.id = rl.return_id AND r.tenant_id = rl.tenant_id
         WHERE rl.tenant_id = ${req.tenantId} AND rl.po_line_id = ANY(${b.lines.map(g => g.id)}::uuid[]) AND rl.claim_key IS NULL AND r.status IN ('open', 'sent') FOR UPDATE OF r`
      for (const l of back) {
        const g = b.lines.find(x => x.id === l.po_line_id)
        const vat_rate = g.vat_rate ?? Number(by.get(g.id).invoice_vat_rate ?? by.get(g.id).vat_rate)
        await tx`UPDATE purchase_return_lines SET price = ${g.price}, vat_rate = ${vat_rate}, credit_expected = ${returnTotals([{ qty: l.qty, price: g.price, vat_rate }]).net} WHERE id = ${l.id} AND tenant_id = ${req.tenantId}`
      }
      for (const id of new Set(back.map(l => l.return_id))) {
        const t = returnTotals(await tx`SELECT qty::float8 AS qty, price::float8 AS price, vat_rate::float8 AS vat_rate FROM purchase_return_lines WHERE return_id = ${id} AND tenant_id = ${req.tenantId}`)
        await tx`UPDATE purchase_returns SET credit_expected = ${t.net}, credit_vat = ${t.vat}, updated_at = now() WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      }
      if (po.no_order) {
        const t = orderTotals((await loadPoLines(tx, req.tenantId, po.id)).map(l => ({ qty: Number(l.received_qty), price: Number(l.invoice_price ?? l.price), vat_rate: Number(l.invoice_vat_rate ?? l.vat_rate) })))
        await tx`UPDATE purchase_orders SET subtotal = ${t.subtotal}, vat = ${t.vat}, total = ${t.total}, updated_at = now() WHERE id = ${po.id} AND tenant_id = ${req.tenantId}`
      }
      await priceChanged(tx, req, { before: snap, itemIds, venueIds: [po.venue_id], source: 'delivery', poId: po.id })
      return { ok: true, left: [...by.values()].filter(l => l.price_missing && !b.lines.some(g => g.id === l.id)).length }
    })
  })
}
