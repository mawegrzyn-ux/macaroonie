// src/services/stockBatchSvc.js
//
// Prep recipes kept as stock (inventory.production, migration 414;
// docs/INVENTORY.md 6.1, decision D5). A group picks them; one it keeps has a
// stock item of its own (inv_items.prep_recipe_id), so counts, waste, transfers
// and values work on it as on any item. What is sold or wasted while it is kept
// takes the batch off, before and after that its ingredients: the cost engine's
// walk is handed what was kept at the moment (ctx.held), only where something
// comes off stock. A recipe's cost, margins, allergens and price creep never see
// it: they are of the ingredients, whoever keeps what.
//
//   loadHolds(tx, tenantId)   every time a prep recipe was kept: [{ recipe_id, item_id, from, until, base_unit }]
//   heldAt(holds)             (ctx, at) -> the ctx with what was kept then (ctx itself when nothing was)
//   perUnit(recipe, item)     how many of the item's base unit one of the recipe's own unit is
//   batchCost(holds, ctx, itemId)   what a batch item costs by its recipe at the ctx's prices, for one
//                             nobody has logged making yet: { per_base, name } (per_base null while the
//                             recipe can't be costed in full), or null for an item that is no batch
//   keepProblem(recipe)       why a prep recipe can't be kept as stock, or null
//   keepBatch(), stopBatch()  start and stop keeping one
//   recipeKeptProblem(tx, tenantId, id, next)   why a recipe kept as stock, now or before, can't be saved so (next null: deleted; 'off': switched off)
//   followRecipe(tx, tenantId, id)   its item takes the recipe's name

import { httpError } from '../middleware/error.js'
import { recipeCost, recipeMakes, recipeUnit } from '../../../shared/costing.js'
import { UNITS } from '../../../shared/procurement.js'

const BASE_OF = { mass: 'g', volume: 'ml', count: 'each' }
/** The base unit a batch of this recipe is kept in: g or ml, or each for what is counted (portions too). */
export const batchBase = recipe => BASE_OF[UNITS[recipeUnit(recipe)]?.kind] || 'each'
export const perUnit = (recipe, item) => {
  const own = UNITS[recipeUnit(recipe)], base = UNITS[item?.base_unit]
  return own && base && own.kind === base.kind ? own.factor / base.factor : 1
}

export async function loadHolds(tx, tenantId) {
  return tx`
    SELECT b.recipe_id, b.item_id, b.held_from AS from, b.held_until AS until, i.base_unit
      FROM stock_batches b JOIN inv_items i ON i.id = b.item_id AND i.tenant_id = b.tenant_id
     WHERE b.tenant_id = ${tenantId} ORDER BY b.held_from`
}

export function heldAt(holds) {
  const made = new WeakMap() // ctx -> what was kept, as text -> the ctx with it
  return (ctx, at) => {
    const t = new Date(at).getTime()
    const now = holds.filter(h => new Date(h.from).getTime() <= t && (h.until == null || t < new Date(h.until).getTime()))
    if (!now.length) return ctx
    const key = now.map(h => h.recipe_id).join('|')
    if (!made.has(ctx)) made.set(ctx, new Map())
    const kept = made.get(ctx)
    if (!kept.has(key)) {
      kept.set(key, { ...ctx, held: new Map(now.map(h => [h.recipe_id, { item_id: h.item_id, per_unit: perUnit(ctx.recipes?.get(h.recipe_id), h) }])) })
    }
    return kept.get(key)
  }
}

export function batchCost(holds, ctx, itemId) {
  const h = holds.find(x => x.item_id === itemId)
  if (!h) return null
  const recipe = ctx.recipes?.get(h.recipe_id)
  if (!recipe) return { per_base: null, name: 'A prep batch' }
  const c = recipeCost(recipe, ctx)
  return { per_base: c.coverage === 'full' && c.per_unit != null ? c.per_unit / perUnit(recipe, h) : null, name: recipe.name }
}

export function keepProblem(recipe) {
  if (!recipe) return 'Recipe not found'
  if (recipe.kind !== 'prep') return recipe.name + ' is a dish: only prep recipes are kept as stock'
  if (!(recipeMakes(recipe) > 0)) return 'Say how much ' + recipe.name + ' makes on the Recipes page first'
  return null
}

/** Keep a prep recipe as stock from now on: its item made, or the one it had taken up again. */
export async function keepBatch(tx, tenantId, recipe, by) {
  const why = keepProblem(recipe)
  if (why) throw httpError(422, why, { code: 'cant_keep' })
  await tx`SELECT pg_advisory_xact_lock(hashtext(${'stock_batches:' + tenantId}))`
  const [now] = await tx`SELECT item_id FROM stock_batches WHERE tenant_id = ${tenantId} AND recipe_id = ${recipe.id} AND held_until IS NULL`
  if (now) return now.item_id
  const base = batchBase(recipe)
  let [item] = await tx`SELECT id, base_unit FROM inv_items WHERE tenant_id = ${tenantId} AND prep_recipe_id = ${recipe.id}`
  if (item && item.base_unit !== base) {
    throw httpError(422, recipe.name + ' was kept as stock before, measured in ' + item.base_unit + '. Say what it makes in that kind of unit again to keep it.', { code: 'unit' })
  }
  if (item) await tx`UPDATE inv_items SET is_active = true, name = ${recipe.name}, updated_at = now() WHERE id = ${item.id} AND tenant_id = ${tenantId}`
  else [item] = await tx`INSERT INTO inv_items (tenant_id, name, base_unit, storage, prep_recipe_id) VALUES (${tenantId}, ${recipe.name}, ${base}, 'chilled', ${recipe.id}) RETURNING id`
  await tx`INSERT INTO stock_batches (tenant_id, recipe_id, item_id, started_by) VALUES (${tenantId}, ${recipe.id}, ${item.id}, ${by})`
  return item.id
}

/** Stop keeping it: what sells from now on takes its ingredients again, and its item goes off the lists. */
export async function stopBatch(tx, tenantId, recipeId, by) {
  await tx`SELECT pg_advisory_xact_lock(hashtext(${'stock_batches:' + tenantId}))`
  const [row] = await tx`
    UPDATE stock_batches SET held_until = now(), stopped_by = ${by}
     WHERE tenant_id = ${tenantId} AND recipe_id = ${recipeId} AND held_until IS NULL RETURNING item_id`
  if (row) await tx`UPDATE inv_items SET is_active = false, updated_at = now() WHERE id = ${row.item_id} AND tenant_id = ${tenantId}`
  return !!row
}

/**
 * One kept before and stopped: what sold while it was kept still takes the batch when its day is worked out
 * again, in the unit it was kept in, and its batches are in the history. So what it makes stays in that kind
 * of unit, and it is switched off, never deleted.
 */
async function wasKeptProblem(tx, tenantId, recipeId, next) {
  const [was] = await tx`
    SELECT i.base_unit, r.name, r.is_active FROM stock_batches b
      JOIN inv_items i ON i.id = b.item_id AND i.tenant_id = b.tenant_id JOIN recipes r ON r.id = b.recipe_id AND r.tenant_id = b.tenant_id
     WHERE b.tenant_id = ${tenantId} AND b.recipe_id = ${recipeId} LIMIT 1`
  if (!was || next === 'off') return null
  if (!next) return was.name + ' was kept as stock, and its history needs it: switch it off instead'
  if (next.kind !== 'prep' || !(recipeMakes(next) > 0) || batchBase(next) !== was.base_unit) {
    return was.name + ' was kept as stock in ' + was.base_unit + ', so what it makes stays in that kind of unit. Make a new recipe for the other'
  }
  return null
}

export async function recipeKeptProblem(tx, tenantId, recipeId, next = null) {
  const [h] = await tx`
    SELECT i.base_unit, r.name FROM stock_batches b
      JOIN inv_items i ON i.id = b.item_id AND i.tenant_id = b.tenant_id JOIN recipes r ON r.id = b.recipe_id AND r.tenant_id = b.tenant_id
     WHERE b.tenant_id = ${tenantId} AND b.recipe_id = ${recipeId} AND b.held_until IS NULL`
  if (!h) return wasKeptProblem(tx, tenantId, recipeId, next)
  const stop = ': stop keeping it on Stock, Prep first'
  if (!next) return h.name + ' is kept as stock' + stop
  if (next === 'off') return h.name + ' is kept as stock, so it can\'t be switched off' + stop
  if (next.kind !== 'prep') return h.name + ' is kept as stock, so it stays a prep recipe' + stop
  if (next.is_active === false) return h.name + ' is kept as stock, so it can\'t be switched off' + stop
  if (!(recipeMakes(next) > 0) || batchBase(next) !== h.base_unit) return h.name + ' is kept as stock in ' + h.base_unit + ', so what it makes stays in that kind of unit' + stop
  return null
}

export async function followRecipe(tx, tenantId, recipeId) {
  await tx`
    UPDATE inv_items i SET name = r.name, updated_at = now() FROM recipes r
     WHERE r.id = ${recipeId} AND r.tenant_id = ${tenantId} AND i.prep_recipe_id = r.id AND i.tenant_id = r.tenant_id AND i.name <> r.name`
}
