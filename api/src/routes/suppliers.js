// src/routes/suppliers.js
//
// Suppliers for purchasing (migration 153), mounted at /api/suppliers:
// contact details, how orders reach them (email / print / Excel / PDF),
// cutoff, lead days, delivery days, minimum order, whether marking an order
// sent needs their order reference (migration 233), the days it is closed
// and whether it stops for bank holidays (migration 407), and per-venue
// settings: account number, delivery days, cutoff and days' notice, plus
// the venue's delivery phone, driver instructions and delivery slot
// (migration 233). Setup data: purchasing_setup view to read, manage to
// change. Every query filters tenant_id itself.

import { z }          from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError }  from '../middleware/error.js'
import { openOrderVenues, loadPoLines } from '../services/purchasingSvc.js'
import { stockPerson } from '../services/stockSvc.js'
import { addDays, packLabel, QUICK_COLUMNS, QUICK_SEPARATORS, quickLayoutProblem } from '../../../shared/procurement.js'
import { allergensChanged, firesRuleEvents } from '../services/allergenCheckSvc.js'
import { CustomInput, customValues, writeCustom } from '../services/customFields.js'

const uuid = z.string().uuid()
const optText = (max = 500) => z.string().trim().max(max).nullable().optional()
  .transform(v => (v === undefined ? undefined : v || null))
const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable()
const days = z.array(z.number().int().min(0).max(6)).max(7)
const money = z.number().min(0).max(1000000).nullable()

export const SupplierBody = z.object({
  name:             z.string().trim().min(1).max(200),
  contact_name:     optText(200),
  phone:            optText(60),
  email:            optText(200).refine(v => v == null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email address'),
  cc_emails:        optText(1000),
  website:          optText(500),
  account_ref:      optText(100),
  send_method:      z.enum(['email', 'print', 'excel', 'pdf']).optional(),
  email_attachment: z.enum(['none', 'pdf', 'excel']).optional(),
  cutoff_time:      time.optional(),
  lead_days:        z.number().int().min(0).max(30).optional(),
  delivery_days:    days.optional(),
  min_order:        money.optional(),
  delivery_charge:  money.optional(),
  notes:            optText(4000),
  is_active:        z.boolean().optional(),
  ref_required:     z.boolean().optional(),
  no_bank_holidays: z.boolean().optional(),
  // Days its credit notes may take before they are chased; null: the usual 14 (shared/returns.js creditDays()).
  credit_days:      z.number().int().min(1).max(180).nullable().optional(),
  // How its website wants a quick order (supplierQuickOrder()); null: the usual layout.
  quick_order:      z.object({
    as:        z.enum(['text', 'file']),
    separator: z.enum(QUICK_SEPARATORS.map(s => s.key)),
    heading:   z.boolean(),
    columns:   z.array(z.object({ key: z.enum(QUICK_COLUMNS.map(c => c.key)), title: z.string().trim().max(60).optional() }).strict()).min(2).max(QUICK_COLUMNS.length),
  }).strict().superRefine((l, ctx) => { const p = quickLayoutProblem(l); if (p) ctx.addIssue({ code: 'custom', message: p }) }).nullable().optional(),
  // The group's own fields (migration 285): checked against their definitions, never stored as sent.
  custom:           CustomInput.optional(),
})

const VenuesBody = z.object({
  venues: z.array(z.object({
    venue_id:            uuid,
    account_ref:         optText(100),
    delivery_days:       days.nullable().optional(),
    cutoff_time:         time.optional(),
    lead_days:           z.number().int().min(0).max(30).nullable().optional(),
    delivery_phone:      optText(60),
    driver_instructions: optText(1000),
    slot_from:           time.optional(),
    slot_to:             time.optional(),
  }).refine(v => !(v.slot_from && v.slot_to) || v.slot_from.slice(0, 5) < v.slot_to.slice(0, 5),
    { message: 'The delivery slot must end after it starts', path: ['slot_to'] })).max(500),
})

// When the supplier is closed (migration 407): whole list each time, dates that exist, up to a year long each.
const realDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => addDays(d, 0) === d, 'That date doesn\'t exist')
const ClosuresBody = z.object({
  closures: z.array(z.object({ date_from: realDay, date_to: realDay, note: optText(200) })
    .refine(c => c.date_to >= c.date_from, { message: 'The last closed day is before the first', path: ['date_to'] })
    .refine(c => c.date_to <= addDays(c.date_from, 366), { message: 'A closure can be up to a year long', path: ['date_to'] })).max(100),
}).strict()

// The per-venue columns, as read back.
const VENUE_COLS = tx => tx`
  sv.account_ref, sv.delivery_days, sv.cutoff_time::text AS cutoff_time, sv.lead_days,
  sv.delivery_phone, sv.driver_instructions, sv.slot_from::text AS slot_from, sv.slot_to::text AS slot_to`

const canView   = requirePermission('purchasing_setup', 'view')
const canManage = requirePermission('purchasing_setup', 'manage')

const SUPPLIER_COLS = tx => tx`
  s.id, s.name, s.contact_name, s.phone, s.email, s.cc_emails, s.website, s.account_ref,
  s.send_method, s.email_attachment, s.cutoff_time::text AS cutoff_time, s.lead_days, s.delivery_days,
  s.min_order::float8 AS min_order, s.delivery_charge::float8 AS delivery_charge, s.notes, s.is_active,
  s.ref_required, s.no_bank_holidays, s.credit_days, s.quick_order, s.custom, s.created_at, s.updated_at`

async function loadSupplier(tx, tenantId, id) {
  const [s] = await tx`
    SELECT ${SUPPLIER_COLS(tx)},
           (SELECT count(*)::int FROM purchase_orders po WHERE po.supplier_id = s.id AND po.tenant_id = ${tenantId}) AS po_count
      FROM suppliers s WHERE s.id = ${id} AND s.tenant_id = ${tenantId}
  `
  if (!s) throw httpError(404, 'Supplier not found')
  s.venues = await tx`
    SELECT sv.venue_id, v.name AS venue_name, ${VENUE_COLS(tx)}
      FROM supplier_venues sv JOIN venues v ON v.id = sv.venue_id AND v.tenant_id = ${tenantId}
     WHERE sv.supplier_id = ${id} AND sv.tenant_id = ${tenantId}
     ORDER BY v.name
  `
  s.closures = await tx`
    SELECT date_from::text AS date_from, date_to::text AS date_to, note FROM supplier_closures
     WHERE supplier_id = ${id} AND tenant_id = ${tenantId}
     ORDER BY date_from, date_to
  `
  s.quotes = await tx`
    SELECT q.id, q.item_id, i.name AS item_name, i.base_unit, i.is_active AS item_active,
           q.supplier_code, q.product_name, q.pack_name, q.pack_unit, q.is_active,
           q.pack_count::float8 AS pack_count, q.pack_qty::float8 AS pack_qty, q.pack_base_qty::float8 AS pack_base_qty,
           q.price::float8 AS price, q.vat_rate::float8 AS vat_rate, q.updated_at
      FROM inv_quotes q JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${tenantId}
     WHERE q.supplier_id = ${id} AND q.tenant_id = ${tenantId}
     ORDER BY lower(i.name), q.pack_base_qty
  `
  return s
}

function clean(b) {
  const out = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined))
  if (out.delivery_days) out.delivery_days = [...new Set(out.delivery_days)].sort()
  return out
}

/** The fields as the columns take them (jsonb). */
const stored = (tx, b) => (b.quick_order ? { ...b, quick_order: tx.json(b.quick_order) } : b)

export default async function supplierRoutes(app) {
  app.addHook('preHandler', requireAuth)
  // An allergen check this route's change opens again tells the group's rules once answered.
  firesRuleEvents(app)

  app.get('/', { preHandler: canView }, async req => withTenant(req.tenantId, tx => tx`
    SELECT ${SUPPLIER_COLS(tx)},
           (SELECT count(*)::int FROM inv_quotes q WHERE q.supplier_id = s.id AND q.tenant_id = ${req.tenantId}) AS quote_count,
           (SELECT count(*)::int FROM purchase_orders po WHERE po.supplier_id = s.id AND po.tenant_id = ${req.tenantId}) AS po_count,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('venue_id', sv.venue_id, 'account_ref', sv.account_ref,
                                                         'delivery_days', sv.delivery_days, 'cutoff_time', sv.cutoff_time::text,
                                                         'lead_days', sv.lead_days, 'delivery_phone', sv.delivery_phone,
                                                         'driver_instructions', sv.driver_instructions,
                                                         'slot_from', sv.slot_from::text, 'slot_to', sv.slot_to::text))
                       FROM supplier_venues sv WHERE sv.supplier_id = s.id AND sv.tenant_id = ${req.tenantId}), '[]'::jsonb) AS venues
      FROM suppliers s
     WHERE s.tenant_id = ${req.tenantId}
     ORDER BY s.is_active DESC, lower(s.name)
  `))

  app.get('/:id', { preHandler: canView }, async req =>
    withTenant(req.tenantId, tx => loadSupplier(tx, req.tenantId, req.params.id)))

  // An order of theirs to see a quick order layout on: the latest one with their codes at a venue the caller
  // has, else a few of their products at one pack each (order null). No prices.
  app.get('/:id/quick-order-sample', { preHandler: canView }, async req => withTenant(req.tenantId, async tx => {
    const [s] = await tx`SELECT id FROM suppliers WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
    if (!s) throw httpError(404, 'Supplier not found')
    const [po] = await tx`
      SELECT po.id, po.number, v.name AS venue_name, po.delivery_date::text AS delivery_date
        FROM purchase_orders po JOIN venues v ON v.id = po.venue_id AND v.tenant_id = ${req.tenantId}
       WHERE po.supplier_id = ${s.id} AND po.tenant_id = ${req.tenantId} AND NOT po.no_order AND po.status <> 'cancelled'
         AND EXISTS (SELECT 1 FROM purchase_order_lines l WHERE l.po_id = po.id AND l.tenant_id = ${req.tenantId}
                       AND l.qty > 0 AND btrim(COALESCE(l.supplier_code, '')) <> '')
       ORDER BY po.created_at DESC, po.id LIMIT 1`
    const lines = po ? (await loadPoLines(tx, req.tenantId, po.id)).filter(l => !l.added_on_receipt)
      .map(l => ({ code: l.supplier_code, name: l.product_name || l.item_name, pack: l.pack_label, qty: l.qty })) : (await tx`
      SELECT q.supplier_code, q.product_name, i.name, q.pack_name, q.pack_count::float8 AS pack_count, q.pack_qty::float8 AS pack_qty, q.pack_unit
        FROM inv_quotes q JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${req.tenantId} AND i.is_active
       WHERE q.supplier_id = ${s.id} AND q.tenant_id = ${req.tenantId} AND q.is_active AND btrim(COALESCE(q.supplier_code, '')) <> ''
       ORDER BY lower(i.name), q.id LIMIT 5`).map(q => ({ code: q.supplier_code, name: q.product_name || q.name, pack: packLabel(q), qty: 1 }))
    return { order: po ? { number: po.number, venue_name: po.venue_name, delivery_date: po.delivery_date } : null, lines }
  }))

  app.post('/', { preHandler: canManage }, async req => {
    const { custom, ...given } = clean(SupplierBody.parse(req.body || {}))
    return withTenant(req.tenantId, async tx => {
      const b = stored(tx, given)
      const values = await customValues(tx, req.tenantId, 'purchasing.suppliers', custom, { create: true })
      const [s] = await tx`INSERT INTO suppliers ${tx({ ...b, tenant_id: req.tenantId })} RETURNING id`
      await writeCustom(tx, req.tenantId, 'purchasing.suppliers', s.id, values)
      return loadSupplier(tx, req.tenantId, s.id)
    })
  })

  app.patch('/:id', { preHandler: canManage }, async req => {
    const { custom, ...given } = clean(SupplierBody.partial().parse(req.body || {}))
    return withTenant(req.tenantId, async tx => {
      const b = stored(tx, given)
      const [s] = await tx`SELECT id, name, is_active FROM suppliers WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      if (!s) throw httpError(404, 'Supplier not found')
      await writeCustom(tx, req.tenantId, 'purchasing.suppliers', s.id, await customValues(tx, req.tenantId, 'purchasing.suppliers', custom))
      if (Object.keys(b).length) {
        await tx`UPDATE suppliers SET ${tx(b)}, updated_at = now() WHERE id = ${s.id} AND tenant_id = ${req.tenantId}`
      }
      // Switched off or on: its products leave or join what venues choose from (the recipes area's
      // allergen checks, inventory phase 8b).
      if (b.is_active !== undefined && b.is_active !== s.is_active) {
        const quoteIds = (await tx`SELECT id FROM inv_quotes WHERE supplier_id = ${s.id} AND tenant_id = ${req.tenantId}`).map(q => q.id)
        if (quoteIds.length) await allergensChanged(tx, req, { kind: 'supplier', quoteIds, supplier: b.name || s.name, on: b.is_active })
      }
      return loadSupplier(tx, req.tenantId, s.id)
    })
  })

  // A supplier with purchase orders can only be switched off (orders keep it).
  app.delete('/:id', { preHandler: canManage }, async req => withTenant(req.tenantId, async tx => {
    const [s] = await tx`SELECT id, name FROM suppliers WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
    if (!s) throw httpError(404, 'Supplier not found')
    const [po] = await tx`SELECT 1 FROM purchase_orders WHERE supplier_id = ${s.id} AND tenant_id = ${req.tenantId} LIMIT 1`
    if (po) throw httpError(409, 'This supplier has orders. Switch it off instead of deleting it.')
    // Its prices go with it: not while an open order has a quantity on one.
    const quoteIds = (await tx`SELECT id FROM inv_quotes WHERE supplier_id = ${s.id} AND tenant_id = ${req.tenantId}`).map(q => q.id)
    const venues = await openOrderVenues(tx, req.tenantId, quoteIds)
    if (venues.length) {
      throw httpError(409, `This supplier's prices are on an open order at ${venues.join(', ')}. Switch the supplier off instead: those orders then ask for another price.`,
        { code: 'on_open_order' })
    }
    // The items it priced, read before the delete: its prices go with it (ON DELETE CASCADE).
    const itemIds = (await tx`SELECT DISTINCT item_id FROM inv_quotes WHERE supplier_id = ${s.id} AND tenant_id = ${req.tenantId}`).map(r => r.item_id)
    await tx`DELETE FROM suppliers WHERE id = ${s.id} AND tenant_id = ${req.tenantId}`
    // Its products leave what venues choose from (the recipes area's allergen checks, inventory phase 8b): by
    // item, since the prices are gone.
    if (itemIds.length) await allergensChanged(tx, req, { kind: 'supplier', itemIds, supplier: s.name, on: false, deleted: true })
    return { ok: true }
  }))

  // Replaces the days the supplier is closed (past ones too: send back every one to keep).
  app.put('/:id/closures', { preHandler: canManage }, async req => {
    const { closures } = ClosuresBody.parse(req.body || {})
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      const [s] = await tx`SELECT id FROM suppliers WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId} FOR UPDATE`
      if (!s) throw httpError(404, 'Supplier not found')
      // Who added a row that stays as it was, and when, stay with it.
      const had = new Map((await tx`
        SELECT date_from::text AS date_from, date_to::text AS date_to, note, created_by, created_at FROM supplier_closures
         WHERE supplier_id = ${s.id} AND tenant_id = ${req.tenantId}`).map(c => [[c.date_from, c.date_to, c.note].join('|'), c]))
      const was = c => had.get([c.date_from, c.date_to, c.note ?? null].join('|'))
      await tx`DELETE FROM supplier_closures WHERE supplier_id = ${s.id} AND tenant_id = ${req.tenantId}`
      if (closures.length) {
        await tx`INSERT INTO supplier_closures ${tx(closures.map(c => ({
          tenant_id: req.tenantId, supplier_id: s.id, date_from: c.date_from, date_to: c.date_to, note: c.note ?? null,
          created_by: was(c) ? was(c).created_by : by, created_at: was(c)?.created_at ?? new Date(),
        })))}`
      }
      return loadSupplier(tx, req.tenantId, s.id)
    })
  })

  // Replaces every per-venue setting for the supplier. A venue left out (or
  // with nothing set) uses the supplier's own settings.
  app.put('/:id/venues', { preHandler: canManage }, async req => {
    const { venues } = VenuesBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const [s] = await tx`SELECT id FROM suppliers WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      if (!s) throw httpError(404, 'Supplier not found')
      const ids = venues.map(v => v.venue_id)
      if (ids.length) {
        const own = await tx`SELECT id FROM venues WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${req.tenantId}`
        if (own.length !== new Set(ids).size) throw httpError(404, 'Venue not found')
      }
      await tx`DELETE FROM supplier_venues WHERE supplier_id = ${s.id} AND tenant_id = ${req.tenantId}`
      const rows = venues
        .filter(v => v.account_ref || v.delivery_days != null || v.cutoff_time || v.lead_days != null ||
          v.delivery_phone || v.driver_instructions || v.slot_from || v.slot_to)
        .map(v => ({
          supplier_id: s.id, venue_id: v.venue_id, tenant_id: req.tenantId,
          account_ref: v.account_ref ?? null,
          delivery_days: v.delivery_days == null ? null : [...new Set(v.delivery_days)].sort(),
          cutoff_time: v.cutoff_time ?? null,
          lead_days: v.lead_days ?? null,
          delivery_phone: v.delivery_phone ?? null,
          driver_instructions: v.driver_instructions ?? null,
          slot_from: v.slot_from ?? null,
          slot_to: v.slot_to ?? null,
        }))
      if (rows.length) await tx`INSERT INTO supplier_venues ${tx(rows)}`
      return loadSupplier(tx, req.tenantId, s.id)
    })
  })
}
