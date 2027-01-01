// src/routes/stockProduction.js
//
// Prep batches kept as stock (inventory.production, migration 414;
// docs/INVENTORY.md 6.1 and decision D5). A group picks the prep recipes it
// keeps (all its venues; off to begin with). A batch logged takes its
// ingredients off and puts the batch on, at the same moment and at what the
// ingredients cost there then; from the moment it is kept, a dish that uses it
// takes the batch, never the ingredients a second time (services/stockBatchSvc.js).
//
//   GET    /venues/:venueId/production?days=   what is kept with how much there is, the batches logged
//                                              in the last `days` trading days (7), and for Manage the
//                                              prep recipes that could be kept, each with why not
//   POST   /venues/:venueId/production/preview ProductionBody: what it would take off and add, nothing saved   Use
//   POST   /venues/:venueId/production         ProductionBody: logged (save_key as waste's)                    Use
//   POST   /production/:productionId/undo      it was never made: on its day whoever logged it, or Manage      Use
//   PUT    /production/recipes/:recipeId       { keep }: keep it as stock from now, or stop                    Manage

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { COUNT_BACK_DAYS, productionUndoProblem } from '../../../shared/stock.js'
import { recipeUnit, recipeUnitChoices, recipeMakes, inRecipeUnit, recipeUsage } from '../../../shared/costing.js'
import { venueDay, wasteCtx, loadStockOnHand, itemCostsAt, saveMark, savedBefore, changedSince } from '../services/stockSvc.js'
import { pricesAt } from '../services/stockVarianceSvc.js'
import { keepBatch, stopBatch, keepProblem, perUnit } from '../services/stockBatchSvc.js'
import { kitchenHolds } from '../services/stockKitchenSvc.js'
import { batchContainers, endBatch } from '../services/stockReadySvc.js'
import { CONTAINERS_MAX } from '../../../shared/foodKeeps.js'
import { stockAccess, stockPerson, venueProblem } from './stock.js'

const canView = requirePermission('stock', 'view')
const canUse = requirePermission('stock', 'use')
const canManage = requirePermission('stock', 'manage')
const Id = z.string().uuid()
const MAX_DAYS = 31
const MAX_ROWS = 200

// How much was made: in batches ('batch'), or in a unit of what the recipe makes. `batches`: how
// many batches' ingredients went in, when what came out wasn't what the recipe says it makes.
export const ProductionBody = z.object({
  recipe_id: Id,
  qty: z.number().positive().max(1000000),
  unit: z.string().trim().min(1).max(40),
  batches: z.number().positive().max(10000).optional(),
  made_at: z.string().datetime({ offset: true }).optional(),
  note: z.string().trim().max(500).optional(),
  // The tubs or trays it went into, each on the list of what is ready until its use-by (routes/stockReady.js).
  containers: z.number().int().min(1).max(CONTAINERS_MAX).default(1),
  save_key: Id.optional(),
}).strict()

const r2 = n => (n == null ? null : Math.round(n * 100) / 100)
const r4 = n => Math.round(Number(n) * 10000) / 10000

function madeAt(iso) {
  const at = iso ? new Date(iso) : new Date()
  if (at.getTime() > Date.now() + 5 * 60_000 || at.getTime() < Date.now() - COUNT_BACK_DAYS * 86400_000) {
    throw httpError(422, 'A batch is logged for now or up to ' + COUNT_BACK_DAYS + ' days back', { code: 'made_at' })
  }
  return at
}

/** 403 when a shared device's person acts at another venue than the device's. */
function mustBeAt(req, venueId) {
  const why = venueProblem(req, venueId)
  if (why) throw httpError(403, why, { code: 'venue' })
}

/** What a batch takes off and adds: { recipe, item_id, qty_base, base_unit, items, gaps, cost, cost_per_base, unpriced, use_by }. */
async function planBatch(tx, tenantId, venueId, b, at) {
  const ctx = (await wasteCtx(tx, tenantId)).at(at)
  const rec = ctx.recipes.get(b.recipe_id)
  if (!rec) throw httpError(404, 'Recipe not found')
  const [hold] = await tx`
    SELECT b.item_id, b.held_from, i.base_unit, r.shelf_life_hours FROM stock_batches b
      JOIN inv_items i ON i.id = b.item_id AND i.tenant_id = b.tenant_id JOIN recipes r ON r.id = b.recipe_id AND r.tenant_id = b.tenant_id
     WHERE b.tenant_id = ${tenantId} AND b.recipe_id = ${rec.id} AND b.held_until IS NULL`
  if (!hold) throw httpError(422, rec.name + ' isn\'t kept as stock: someone with Stock manage can keep it, on this page', { code: 'not_kept' })
  if (at < new Date(hold.held_from)) throw httpError(422, rec.name + ' wasn\'t kept as stock then: a dish sold at that time took its ingredients', { code: 'before_kept' })
  const why = keepProblem(rec)
  if (why) throw httpError(422, why, { code: 'cant_keep' })
  const makes = recipeMakes(rec)
  const conv = b.unit === 'batch' ? { qty: b.qty * makes, problem: null } : inRecipeUnit(b.qty, b.unit, rec)
  if (conv.problem) throw httpError(422, conv.problem, { code: 'unit' })
  const qty_base = r4(conv.qty * perUnit(rec, hold))
  if (!(qty_base > 0)) throw httpError(422, 'That is too little to keep', { code: 'qty' })
  const u = recipeUsage(rec, b.batches ? b.batches * makes : conv.qty, ctx)
  const gaps = u.uncosted.map(g => g.text)
  if (!u.items.length) throw httpError(422, 'Nothing in ' + rec.name + '\'s recipe can be taken off stock: ' + (gaps[0] || 'it has no ingredients yet') + '. Put it right on the Recipes page first.', { code: 'nothing_taken' })
  const ids = u.items.map(i => i.item_id)
  const [info, prices] = await Promise.all([
    tx`SELECT id, name, base_unit FROM inv_items WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])`,
    pricesAt(tx, tenantId, venueId, ids, at),
  ])
  const of = new Map(info.map(i => [i.id, i]))
  const items = u.items.filter(i => of.has(i.item_id)).map(i => {
    const per = prices.get(i.item_id)?.per_base ?? null
    return { item_id: i.item_id, name: of.get(i.item_id).name, base_unit: of.get(i.item_id).base_unit, qty_base: r4(i.qty_base), cost_per_base: per, value: per == null ? null : i.qty_base * per }
  }).sort((x, y) => x.name.localeCompare(y.name))
  const unpriced = items.filter(i => i.value == null).length
  // A cost is only one with everything in it: an ingredient with no price, or one that couldn't be measured, leaves it unknown.
  const cost = unpriced || gaps.length ? null : items.reduce((s, i) => s + i.value, 0)
  return {
    recipe: rec, item_id: hold.item_id, base_unit: hold.base_unit, qty_base, items, gaps, unpriced,
    cost, cost_per_base: cost == null ? null : cost / qty_base,
    use_by: hold.shelf_life_hours ? new Date(at.getTime() + hold.shelf_life_hours * 3600_000) : null,
  }
}

const planView = (p, access) => ({
  recipe_id: p.recipe.id, name: p.recipe.name, qty_base: p.qty_base, base_unit: p.base_unit, use_by: p.use_by, gaps: p.gaps,
  items: p.items.map(({ cost_per_base, value, ...i }) => (access.sees_values ? { ...i, value: r2(value) } : i)),
  ...(access.sees_values ? { cost: r2(p.cost), unpriced: p.unpriced } : {}),
})

/** Batches logged (newest first), or the ones named, with what went into each and what this person may do. */
async function loadBatches(tx, tenantId, venueId, { days = null, id = null, access, person }) {
  const today = await venueDay(tx, tenantId, venueId)
  const rows = await tx`
    SELECT p.id, p.venue_id, p.recipe_id, p.item_id, p.name, p.made_at, p.day::text AS day, p.qty::float8 AS qty, p.unit, p.qty_base::float8 AS qty_base,
           i.base_unit, p.cost::float8 AS cost, p.unpriced, p.gaps, p.use_by, p.note, p.made_by, p.undone_at, p.undone_by
      FROM stock_production p JOIN inv_items i ON i.id = p.item_id AND i.tenant_id = p.tenant_id
     WHERE p.tenant_id = ${tenantId} AND p.venue_id = ${venueId}
       ${id ? tx`AND p.id = ${id}` : tx`AND p.day > ${today}::date - ${days}::int`}
     ORDER BY p.made_at DESC, p.created_at DESC LIMIT ${MAX_ROWS}`
  const items = rows.length ? await tx`
    SELECT x.production_id, x.item_id, i.name, i.base_unit, x.qty_base::float8 AS qty_base, x.cost_per_base::float8 AS cost_per_base
      FROM stock_production_items x JOIN inv_items i ON i.id = x.item_id AND i.tenant_id = x.tenant_id
     WHERE x.tenant_id = ${tenantId} AND x.production_id = ANY(${rows.map(r => r.id)}::uuid[]) ORDER BY lower(i.name)` : []
  return rows.map(({ cost, unpriced, ...r }) => {
    const why = productionUndoProblem(r, { today, me: person.ids, canUse: access.can_count, canManage: access.can_manage })
    return {
      ...r, ...(access.sees_values ? { cost: r2(cost), unpriced } : {}),
      items: items.filter(i => i.production_id === r.id).map(({ production_id, cost_per_base, ...i }) => (access.sees_values ? { ...i, value: cost_per_base == null ? null : r2(i.qty_base * cost_per_base) } : i)),
      can_undo: !why, why_not: why,
    }
  })
}

export default async function stockProductionRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))

  app.get('/venues/:venueId/production', { preHandler: canView }, async req => {
    const q = z.object({ days: z.coerce.number().int().min(1).max(MAX_DAYS).default(7) }).parse(req.query || {})
    const venueId = req.params.venueId
    const problem = venueProblem(req, venueId)
    const all = await stockAccess(req)
    const access = problem ? { ...all, can_count: false, can_manage: false } : all
    const person = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      const ctx = await wasteCtx(tx, req.tenantId)
      const held = await tx`
        SELECT b.recipe_id, b.item_id, b.held_from, b.started_by, i.base_unit, r.shelf_life_hours
          FROM stock_batches b JOIN inv_items i ON i.id = b.item_id AND i.tenant_id = b.tenant_id JOIN recipes r ON r.id = b.recipe_id AND r.tenant_id = b.tenant_id
         WHERE b.tenant_id = ${req.tenantId} AND b.held_until IS NULL ORDER BY lower(r.name)`
      const ids = held.map(h => h.item_id)
      const [onHand, costs, batches, last] = await Promise.all([
        ids.length ? loadStockOnHand(tx, req.tenantId, { venueIds: [venueId], itemIds: ids, allItems: true }) : [],
        access.sees_values ? itemCostsAt(tx, req.tenantId, venueId, ids) : new Map(),
        loadBatches(tx, req.tenantId, venueId, { days: q.days, access, person }),
        ids.length ? tx`SELECT item_id, max(made_at) AS at FROM stock_production WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND undone_at IS NULL AND item_id = ANY(${ids}::uuid[]) GROUP BY item_id` : [],
      ])
      const on = new Map(onHand.map(r => [r.item_id, r]))
      const lastOf = new Map(last.map(l => [l.item_id, l.at]))
      const kept = held.map(h => {
        const rec = ctx.recipes.get(h.recipe_id)
        const o = on.get(h.item_id)
        const per = costs.get(h.item_id) ?? null
        return {
          recipe_id: h.recipe_id, item_id: h.item_id, name: rec?.name, base_unit: h.base_unit, held_from: h.held_from, started_by: h.started_by,
          makes: rec ? recipeMakes(rec) : null, unit: rec ? recipeUnit(rec) : null, units: rec ? recipeUnitChoices(rec) : [], shelf_life_hours: h.shelf_life_hours,
          on_hand: o?.on_hand ?? null, last_made_at: lastOf.get(h.item_id) || null,
          ...(access.sees_values ? { value: per == null || o?.on_hand == null ? null : r2(o.on_hand * per) } : {}),
        }
      })
      const has = new Set(held.map(h => h.recipe_id))
      return {
        kept, batches, today: await venueDay(tx, req.tenantId, venueId), days: q.days,
        can_log: access.can_count, can_manage: access.can_manage, sees_values: access.sees_values, venue_problem: problem,
        others: access.can_manage
          ? [...ctx.recipes.values()].filter(r => r.kind === 'prep' && r.is_active !== false && !has.has(r.id))
              .map(r => ({ recipe_id: r.id, name: r.name, makes: recipeMakes(r), unit: recipeUnit(r), problem: keepProblem(r) })).sort((a, b) => a.name.localeCompare(b.name))
          : [],
      }
    })
  })

  app.post('/venues/:venueId/production/preview', { preHandler: canUse }, async req => {
    const b = ProductionBody.parse(req.body || {})
    const access = await stockAccess(req)
    const at = madeAt(b.made_at)
    return withTenant(req.tenantId, async tx => planView(await planBatch(tx, req.tenantId, req.params.venueId, b, at), access))
  })

  app.post('/venues/:venueId/production', { preHandler: canUse }, async (req, reply) => {
    const b = ProductionBody.parse(req.body || {})
    const access = await stockAccess(req)
    const person = await stockPerson(req)
    const venueId = req.params.venueId
    const at = madeAt(b.made_at)
    mustBeAt(req, venueId)
    const mark = saveMark(b)
    const row = await withTenant(req.tenantId, async tx => {
      const before = await savedBefore(tx, req.tenantId, 'stock_production', venueId, mark)
      if (before) {
        const [e] = await loadBatches(tx, req.tenantId, venueId, { id: before.id, access, person })
        if (!before.same) throw changedSince(e.id, 'a batch of ' + e.name + ' (' + e.qty + ' ' + e.unit + ') is logged', 'undo that one and log it again, or log this as well')
        return { ...e, again: true }
      }
      const p = await planBatch(tx, req.tenantId, venueId, b, at)
      const day = await venueDay(tx, req.tenantId, venueId, at)
      const [w] = await tx`
        INSERT INTO stock_production (tenant_id, venue_id, recipe_id, item_id, name, made_at, day, qty, unit, qty_base, cost, cost_per_base, unpriced, gaps, use_by, note, made_by, save_key, save_hash)
        VALUES (${req.tenantId}, ${venueId}, ${p.recipe.id}, ${p.item_id}, ${p.recipe.name}, ${at}, ${day}, ${r4(b.qty)}, ${b.unit}, ${p.qty_base}, ${p.cost}, ${p.cost_per_base},
                ${p.unpriced}, ${tx.json(p.gaps)}, ${p.use_by}, ${b.note || null}, ${person.by}, ${mark.save_key}, ${mark.save_hash}) RETURNING id`
      await tx`INSERT INTO stock_production_items ${tx(p.items.map(i => ({
        tenant_id: req.tenantId, production_id: w.id, item_id: i.item_id, qty_base: i.qty_base, cost_per_base: i.cost_per_base,
      })), 'tenant_id', 'production_id', 'item_id', 'qty_base', 'cost_per_base')}`
      await batchContainers(tx, req.tenantId, { id: w.id, venue_id: venueId, recipe_id: p.recipe.id, name: p.recipe.name, made_at: at, day, use_by: p.use_by, qty_base: p.qty_base, base_unit: p.base_unit, made_by: person.by }, b.containers)
      return (await loadBatches(tx, req.tenantId, venueId, { id: w.id, access, person }))[0]
    })
    return reply.code(row.again ? 200 : 201).send(row)
  })

  app.post('/production/:productionId/undo', { preHandler: canUse }, async req => {
    const access = await stockAccess(req)
    const person = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      const [e] = await tx`SELECT id, venue_id, day::text AS day, made_by, undone_at FROM stock_production WHERE id = ${req.params.productionId} AND tenant_id = ${req.tenantId} FOR UPDATE`
      if (!e) throw httpError(404, 'Batch not found')
      mustBeAt(req, e.venue_id)
      const today = await venueDay(tx, req.tenantId, e.venue_id)
      const why = productionUndoProblem(e, { today, me: person.ids, canUse: access.can_count, canManage: access.can_manage })
      if (why) throw httpError(e.undone_at ? 409 : 403, why, { code: 'undo' })
      await tx`UPDATE stock_production SET undone_at = now(), undone_by = ${person.by}, save_key = NULL WHERE id = ${e.id} AND tenant_id = ${req.tenantId}`
      await endBatch(tx, req.tenantId, e.id, person.by)
      return (await loadBatches(tx, req.tenantId, e.venue_id, { id: e.id, access, person }))[0]
    })
  })

  app.put('/production/recipes/:recipeId', { preHandler: canManage }, async req => {
    const { keep } = z.object({ keep: z.boolean() }).strict().parse(req.body || {})
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      const [recipe] = await tx`SELECT id, name, kind, is_active, yield_qty, yield_unit, loss_pct, portions FROM recipes WHERE id = ${req.params.recipeId} AND tenant_id = ${req.tenantId} FOR UPDATE`
      if (!recipe) throw httpError(404, 'Recipe not found')
      if (keep) {
        if (!recipe.is_active) throw httpError(422, recipe.name + ' is switched off on the Recipes page', { code: 'off' })
        const item_id = await keepBatch(tx, req.tenantId, recipe, by)
        return { recipe_id: recipe.id, name: recipe.name, kept: true, item_id }
      }
      const [item] = await tx`SELECT id FROM inv_items WHERE prep_recipe_id = ${recipe.id} AND tenant_id = ${req.tenantId}`
      const held = item && await kitchenHolds(tx, req.tenantId, [item.id])
      if (held) throw httpError(422, held, { code: 'supplied' })
      await stopBatch(tx, req.tenantId, recipe.id, by)
      return { recipe_id: recipe.id, name: recipe.name, kept: false }
    })
  })
}
