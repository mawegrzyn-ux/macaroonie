// src/routes/stockKitchen.js
//
// The central kitchen's side (inventory.central-kitchen, migration 420;
// docs/INVENTORY.md 6.5), mounted at /api/stock: :venueId is the kitchen.
// What the venues ask it for is routes/purchasingKitchen.js; sending is a
// transfer with the request on it (stockTransfers.js).
//
//   GET  /venues/:venueId/kitchen?day=            what is asked for up to and including a day: what to make, to get
//                                                 in, and each venue's request (day: the first one waiting)
//   POST /venues/:venueId/kitchen/asks/:askId/close  { version, note }: nothing more is coming                    Use
//   GET  /venues/:venueId/kitchen/setup           this venue as a kitchen: on, days, items, venues
//   PUT  /venues/:venueId/kitchen/setup           SetupBody, whole                                             Manage

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { isOpen, kitchenNeeds, supplyProblem } from '../../../shared/centralKitchen.js'
import { recipeUsage } from '../../../shared/costing.js'
import { loadCountItems, loadStockOnHand, venueDay, wasteCtx } from '../services/stockSvc.js'
import { askView, changedMeanwhile, isCentralKitchen, kitchenSettings, loadAsks, lockAsk, suppliedItems } from '../services/stockKitchenSvc.js'
import { stockAccess, stockPerson, venueProblem } from './stock.js'

const canView = requirePermission('stock', 'view')
const canUse = requirePermission('stock', 'use')
const canManage = requirePermission('stock', 'manage')
const Id = z.string().uuid()
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

// The kitchen's set-up, whole. keep_base: what it keeps back for itself, in the item's base unit.
export const SetupBody = z.object({
  is_active: z.boolean(),
  delivery_days: z.array(z.number().int().min(0).max(6)).max(7),
  lead_days: z.number().int().min(0).max(14),
  cutoff_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  items: z.array(z.object({ item_id: Id, keep_base: z.number().positive().max(100000000).nullable().optional() }).strict()).max(500),
  venue_ids: z.array(Id).max(500),
}).strict()
export const CloseBody = z.object({ version: z.number().int().positive(), note: z.string().trim().max(500).nullable().optional() }).strict()

/** The kept batches a batch of each takes: partsOf(item, base qty), by the recipes as they are now. */
async function partsReader(tx, tenantId) {
  const ctx = (await wasteCtx(tx, tenantId)).at(new Date())
  const held = ctx.held || new Map()
  const recipeOf = new Map([...held].map(([recipeId, h]) => [h.item_id, { recipe: ctx.recipes.get(recipeId), per: h.per_unit }]))
  return (itemId, qty) => {
    const r = recipeOf.get(itemId)
    return r?.recipe ? recipeUsage(r.recipe, qty / r.per, ctx).items.filter(i => i.item_id !== itemId && recipeOf.has(i.item_id)) : []
  }
}

async function setupOf(tx, tenantId, venueId) {
  const [k] = await tx`SELECT id, is_active, delivery_days, lead_days, cutoff_time, updated_at, updated_by FROM central_kitchens WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
  // Everything it was set to supply, one switched off since too: the save sends the whole list back.
  const items = k ? await tx`
    SELECT s.item_id, i.name, i.base_unit, i.is_active, s.keep_base::float8 AS keep_base FROM central_kitchen_items s JOIN inv_items i ON i.id = s.item_id AND i.tenant_id = s.tenant_id
     WHERE s.kitchen_id = ${k.id} AND s.tenant_id = ${tenantId} ORDER BY s.sort_order, lower(i.name)` : []
  const units = await loadCountItems(tx, tenantId, items.map(i => i.item_id))
  const supplied = k ? await tx`SELECT venue_id FROM central_kitchen_venues WHERE kitchen_id = ${k.id} AND tenant_id = ${tenantId}` : []
  const others = await tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId} AND is_active AND id <> ${venueId} ORDER BY name`
  // A kept batch comes off at every venue that sells it (outstanding item 550): one that neither gets it from a kitchen nor logs any goes below zero.
  const quiet = await tx`
    SELECT v.name FROM venues v
     WHERE v.tenant_id = ${tenantId} AND v.is_active AND v.id <> ${venueId}
       AND EXISTS (SELECT 1 FROM stock_batches b WHERE b.tenant_id = v.tenant_id AND b.held_until IS NULL)
       AND NOT EXISTS (SELECT 1 FROM central_kitchen_venues kv WHERE kv.venue_id = v.id AND kv.tenant_id = v.tenant_id)
       AND NOT EXISTS (SELECT 1 FROM stock_production p WHERE p.venue_id = v.id AND p.tenant_id = v.tenant_id AND p.undone_at IS NULL AND p.made_at > now() - interval '28 days')
     ORDER BY v.name`
  return {
    is_active: !!k?.is_active, ...(k ? kitchenSettings(k) : { delivery_days: [], lead_days: 1, cutoff_time: null }), updated_at: k?.updated_at ?? null, updated_by: k?.updated_by ?? null,
    items: items.map(i => ({ ...i, units: units.get(i.item_id)?.count_units || [], default_unit: units.get(i.item_id)?.default_unit || i.base_unit })),
    venue_ids: supplied.map(s => s.venue_id), venues: others, not_supplied: quiet.map(q => q.name),
  }
}

export default async function stockKitchenRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))

  app.get('/venues/:venueId/kitchen', { preHandler: canView }, async req => {
    const q = z.object({ day: Day.optional() }).parse(req.query || {})
    const access = await stockAccess(req)
    const venueId = req.params.venueId
    return withTenant(req.tenantId, async tx => {
      const today = await venueDay(tx, req.tenantId, venueId)
      const on = await isCentralKitchen(tx, req.tenantId, venueId)
      const [k] = await tx`SELECT id FROM central_kitchens WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      const all = await loadAsks(tx, req.tenantId, { from: venueId, since: today })
      const open = all.filter(isOpen)
      // One forgotten is on every later day's list: it never opens the list on its own day, before today's work.
      const first = open[0]?.day
      const day = q.day || (first && first > today ? first : today)
      const due = open.filter(a => a.day <= day)
      const need = new Map(), info = new Map()
      for (const a of due) for (const l of a.lines) {
        info.set(l.item_id, l)
        if (l.to_send_base > 0) need.set(l.item_id, (need.get(l.item_id) || 0) + l.to_send_base)
      }
      const supplied = on ? await suppliedItems(tx, req.tenantId, k.id) : []
      const keep = new Map(supplied.filter(s => s.keep_base > 0).map(s => [s.item_id, s.keep_base]))
      const partsOf = await partsReader(tx, req.tenantId)
      // Once for which items there are (a batch in a batch), then with what is on hand of them.
      const ids = kitchenNeeds({ need, keep, partsOf }).map(r => r.item_id)
      const every = [...new Set([...ids, ...keep.keys(), ...due.flatMap(a => a.lines.map(l => l.item_id))])]
      const [hand, items] = await Promise.all([
        every.length ? loadStockOnHand(tx, req.tenantId, { venueIds: [venueId], itemIds: every, allItems: true }) : [],
        loadCountItems(tx, req.tenantId, every),
      ])
      const handOf = new Map(hand.map(h => [h.item_id, h.on_hand]))
      const recipes = new Map((every.length ? await tx`SELECT id, prep_recipe_id FROM inv_items WHERE tenant_id = ${req.tenantId} AND id = ANY(${every}::uuid[]) AND prep_recipe_id IS NOT NULL` : []).map(r => [r.id, r.prep_recipe_id]))
      const rows = kitchenNeeds({ need, keep, hand: handOf, partsOf }).map(r => {
        const i = items.get(r.item_id)
        return { ...r, name: i?.name || info.get(r.item_id)?.name, base_unit: i?.base_unit || info.get(r.item_id)?.base_unit, recipe_id: recipes.get(r.item_id) || null }
      }).sort((a, b) => String(a.name).localeCompare(String(b.name)))
      const days = new Map()
      for (const a of open) days.set(a.day, (days.get(a.day) || 0) + 1)
      const problem = venueProblem(req, venueId)
      return {
        is_kitchen: on, today, day, days: [...days].map(([d, n]) => ({ day: d, count: n, late: d < today })),
        to_make: rows.filter(r => r.recipe_id), to_get_in: rows.filter(r => !r.recipe_id),
        // What waits up to the day, then what is over for that day, so a change of mind is seen.
        asks: [...due, ...all.filter(a => !isOpen(a) && a.day === day)].map(a => ({
          ...askView(a), venue_id: a.to_venue_id,
          lines: a.lines.map(({ ask_id, prep_recipe_id, ...l }) => ({
            ...l, on_hand: handOf.get(l.item_id) ?? null, units: items.get(l.item_id)?.count_units || [], default_unit: items.get(l.item_id)?.default_unit || l.base_unit,
          })),
        })),
        can_act: access.can_count && !problem, venue_problem: problem,
      }
    })
  })

  app.post('/venues/:venueId/kitchen/asks/:askId/close', { preHandler: canUse }, async req => {
    const b = CloseBody.parse(req.body || {})
    const { by } = await stockPerson(req)
    const why = venueProblem(req, req.params.venueId)
    if (why) throw httpError(403, why, { code: 'venue' })
    return withTenant(req.tenantId, async tx => {
      const a = await lockAsk(tx, req.tenantId, req.params.askId)
      if (a.from_venue_id !== req.params.venueId) throw httpError(404, 'Request not found')
      if (a.version !== b.version) throw changedMeanwhile('This request')
      const [full] = await loadAsks(tx, req.tenantId, { ids: [a.id] })
      if (!isOpen(full)) throw httpError(409, 'Nothing more was coming of this request already.', { code: 'ask_over' })
      await tx`UPDATE kitchen_asks SET closed_at = now(), closed_by = ${by}, closed_note = ${b.note || null}, version = version + 1 WHERE id = ${a.id} AND tenant_id = ${req.tenantId}`
      return askView((await loadAsks(tx, req.tenantId, { ids: [a.id] }))[0])
    })
  })

  app.get('/venues/:venueId/kitchen/setup', { preHandler: canView }, async req =>
    withTenant(req.tenantId, tx => setupOf(tx, req.tenantId, req.params.venueId)))

  app.put('/venues/:venueId/kitchen/setup', { preHandler: canManage }, async req => {
    const b = SetupBody.parse(req.body || {})
    const { by } = await stockPerson(req)
    const venueId = req.params.venueId
    const itemIds = b.items.map(i => i.item_id)
    if (new Set(itemIds).size !== itemIds.length) throw httpError(422, 'An item is on the list twice', { code: 'twice' })
    const venueIds = [...new Set(b.venue_ids)]
    return withTenant(req.tenantId, async tx => {
      // One set-up at a time: the check below is about every kitchen of the group.
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'central_kitchens:' + req.tenantId}))`
      const items = await tx`SELECT id, name FROM inv_items WHERE tenant_id = ${req.tenantId} AND id = ANY(${itemIds}::uuid[]) AND merged_into IS NULL`
      if (items.length !== itemIds.length) throw httpError(404, 'Item not found')
      const venues = await tx`SELECT id, name FROM venues WHERE tenant_id = ${req.tenantId}`
      if (venueIds.some(id => !venues.some(v => v.id === id))) throw httpError(404, 'Venue not found')
      const names = new Map([...items, ...venues].map(x => [x.id, x.name]))
      if (b.is_active) {
        if (!itemIds.length || !venueIds.length) throw httpError(422, !itemIds.length ? 'Say what it supplies' : 'Say which venues it supplies', { code: 'setup' })
        const others = await tx`
          SELECT k.venue_id, ARRAY(SELECT item_id FROM central_kitchen_items i WHERE i.kitchen_id = k.id AND i.tenant_id = k.tenant_id) AS items,
                 ARRAY(SELECT v.venue_id FROM central_kitchen_venues v WHERE v.kitchen_id = k.id AND v.tenant_id = k.tenant_id) AS venues
            FROM central_kitchens k WHERE k.tenant_id = ${req.tenantId} AND k.is_active AND k.venue_id <> ${venueId}`
        const problem = supplyProblem([...others.map(o => ({ ...o, name: names.get(o.venue_id) })), { venue_id: venueId, name: names.get(venueId), items: itemIds, venues: venueIds }], id => names.get(id) || 'It')
        if (problem) throw httpError(422, problem, { code: 'supply' })
      }
      const [k] = await tx`
        INSERT INTO central_kitchens (tenant_id, venue_id, is_active, delivery_days, lead_days, cutoff_time, updated_by)
        VALUES (${req.tenantId}, ${venueId}, ${b.is_active}, ${[...new Set(b.delivery_days)]}::smallint[], ${b.lead_days}, ${b.cutoff_time}, ${by})
        ON CONFLICT (venue_id) DO UPDATE SET is_active = EXCLUDED.is_active, delivery_days = EXCLUDED.delivery_days, lead_days = EXCLUDED.lead_days,
          cutoff_time = EXCLUDED.cutoff_time, updated_by = EXCLUDED.updated_by, updated_at = now() RETURNING id`
      await tx`DELETE FROM central_kitchen_items WHERE kitchen_id = ${k.id} AND tenant_id = ${req.tenantId}`
      await tx`DELETE FROM central_kitchen_venues WHERE kitchen_id = ${k.id} AND tenant_id = ${req.tenantId}`
      if (b.items.length) await tx`INSERT INTO central_kitchen_items ${tx(b.items.map((i, n) => ({ tenant_id: req.tenantId, kitchen_id: k.id, item_id: i.item_id, sort_order: n, keep_base: i.keep_base ?? null })))}`
      if (venueIds.length) await tx`INSERT INTO central_kitchen_venues ${tx(venueIds.map(v => ({ tenant_id: req.tenantId, kitchen_id: k.id, venue_id: v })))}`
      return setupOf(tx, req.tenantId, venueId)
    })
  })
}
