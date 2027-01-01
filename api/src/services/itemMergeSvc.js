// src/services/itemMergeSvc.js
//
// Two inventory items that are the same thing made one (inventory.merge-items,
// migration 410), called by POST /api/inventory/items/:id/merge.
//
// What is used from now on moves to the item that is kept: supplier prices with
// their price history, venues' own prices and allergens; usual suppliers and own
// units it doesn't have itself; recipe lines (and the kept versions of those
// recipes, so a past cost still finds its prices); option rules; order lists with
// their usual amounts; storage areas and key item lists; what can be ordered
// instead; drafts, requests and orders not booked in yet. The other item is
// switched off with merged_into, for good.
//
// What was recorded stays where it is: counts, deliveries, returns, waste,
// transfers, sales, closed periods. The stock ledger carries over what was left
// at the merge (mergeMoves() in services/stockSvc.js), so nothing here writes a
// stock figure or an average paid.
//
//   mergeItems(tx, req, { keepId, fromId })   does it, and says what it did (the
//       preview is the same run, rolled back by the route); what stands in the
//       way is in `problems`, and then nothing was changed

import { kitchenHolds } from './stockKitchenSvc.js'
import { createHash } from 'node:crypto'
import { httpError } from '../middleware/error.js'
import { resolveQuotes, itemCodeConflicts } from './purchasingSvc.js'
import { creepBefore, priceChanged } from './priceCreepSvc.js'
import { allergensChanged } from './allergenCheckSvc.js'
import { loadStockOnHand } from './stockSvc.js'
import { usesOf } from './itemMerges.js'
import { packLabel, formatBase, orderNoIn, quotePrice } from '../../../shared/procurement.js'
import { unitChoices } from '../../../shared/costing.js'

const COUNTED = { g: 'weight', ml: 'volume', each: 'number' }
const low = s => String(s ?? '').trim().toLowerCase()
const names = rows => [...new Set(rows.map(r => r.name))]
const listed = (words, n = 5) => words.slice(0, n).join(', ') + (words.length > n ? ' and ' + (words.length - n) + ' more' : '')
const FILLS = [['category_id', 'category'], ['code', 'our code'], ['barcode', 'barcode'], ['notes', 'notes'],
  ['kcal_per_100g', 'energy'], ['kcal_each', 'energy']]

/** Swaps one item's id for another in a rule's extra things (recipe_option_rules.also). */
const swapped = (also, from, to) => (also || []).map(l => (l?.item_id === from ? { ...l, item_id: to } : l))

async function whatStops(tx, tenantId, keep, from) {
  const out = []
  if (keep.id === from.id) return ['Pick another item: this is the one you are keeping.']
  if (keep.merged_into) return [`${keep.name} was merged into another item. Open that one instead.`]
  if (from.merged_into) return [`${from.name} was already merged into another item.`]
  const batch = [keep, from].find(i => i.prep_recipe_id)
  if (batch) return [`${batch.name} is a prep batch you keep as stock: it is made by its recipe, so it can't be merged with an item.`]
  const held = await kitchenHolds(tx, tenantId, [keep.id, from.id])
  if (held) out.push(held)
  if (!keep.is_active) out.push(`${keep.name} is switched off. Switch it on first, or keep the other one.`)
  if (keep.base_unit !== from.base_unit) {
    out.push(`${keep.name} is kept by ${COUNTED[keep.base_unit]} and ${from.name} by ${COUNTED[from.base_unit]}, so their prices, recipes and counts are in amounts that can't be added up. ` +
      `Add ${from.name}'s prices to ${keep.name} by hand, change its recipes, then switch ${from.name} off.`)
    return out
  }
  const counts = await tx`
    SELECT DISTINCT v.name FROM stock_counts c JOIN venues v ON v.id = c.venue_id AND v.tenant_id = c.tenant_id
     WHERE c.tenant_id = ${tenantId} AND c.status IN ('draft', 'submitted')
       AND (c.kind = 'full' OR c.key_item_ids && ${[keep.id, from.id]}::uuid[]
            OR EXISTS (SELECT 1 FROM stock_count_lines l WHERE l.count_id = c.id AND l.tenant_id = c.tenant_id AND l.item_id IN (${keep.id}, ${from.id})))
     ORDER BY v.name`
  if (counts.length) out.push(`A stock count that takes in these items isn't finished at ${listed(names(counts))}. Finish it (or cancel it) first.`)
  const units = await tx`
    SELECT a.name, a.base_qty::float8 AS keep_qty, b.base_qty::float8 AS from_qty
      FROM inv_item_units a JOIN inv_item_units b ON lower(btrim(b.name)) = lower(btrim(a.name)) AND b.item_id = ${from.id} AND b.tenant_id = ${tenantId}
     WHERE a.item_id = ${keep.id} AND a.tenant_id = ${tenantId} AND abs(a.base_qty - b.base_qty) > 0.00001 ORDER BY a.name`
  for (const u of units) {
    out.push(`Both have a unit called ${u.name}, of different sizes (${formatBase(u.keep_qty, keep.base_unit)} and ${formatBase(u.from_qty, keep.base_unit)}). Rename one of them first.`)
  }
  const orders = await tx`
    SELECT DISTINCT v.name FROM supply_orders o
      JOIN venues v ON v.id = o.venue_id AND v.tenant_id = o.tenant_id
      JOIN supply_order_lines a ON a.order_id = o.id AND a.tenant_id = o.tenant_id AND a.item_id = ${keep.id} AND a.qty > 0
      JOIN supply_order_lines b ON b.order_id = o.id AND b.tenant_id = o.tenant_id AND b.item_id = ${from.id} AND b.qty > 0
     WHERE o.tenant_id = ${tenantId} AND o.status IN ('draft', 'requested') ORDER BY v.name`
  if (orders.length) out.push(`Both are on an order not placed yet at ${listed(names(orders))}. Place it, or take one of them off it, first.`)
  const swaps = await tx`
    SELECT COALESCE(o.label, r.option_label) AS name FROM recipe_option_rules r LEFT JOIN menu_variant_options o ON o.id = r.option_id AND o.tenant_id = r.tenant_id
     WHERE r.tenant_id = ${tenantId} AND r.action = 'swap'
       AND ((r.item_id = ${keep.id} AND r.swap_item_id = ${from.id}) OR (r.item_id = ${from.id} AND r.swap_item_id = ${keep.id}))`
  if (swaps.length) out.push(`The option ${listed(names(swaps))} swaps one of them for the other, which means nothing once they are one item. Change that option's rule on Recipes first.`)
  if (from.is_active) {
    // Codes the two share already show on Check for mistakes; anything else is another item's.
    const clash = (await itemCodeConflicts(tx, tenantId, [from.id])).filter(c => c.other_item_id !== keep.id)
    if (clash.length) out.push(`${from.name}'s code ${clash[0].code} at ${clash[0].supplier_name} is also on ${clash[0].other_item_name}. Change one of the codes first.`)
  }
  return out
}

/** Which price each venue orders these items on now: Map venue id -> { [item id]: words }. */
async function picksBy(tx, tenantId, venues, ids) {
  const out = new Map()
  for (const v of venues) {
    const { picks } = await resolveQuotes(tx, tenantId, v.id, ids)
    out.set(v.id, Object.fromEntries(ids.map(id => {
      const q = picks.get(id)?.quote
      return [id, q ? { quote_id: q.id, supplier: q.supplier_name, pack: packLabel(q), price: quotePrice(q, v.id) } : null]
    })))
  }
  return out
}

/** What the person saw: anything that would now move differently gives another stamp. */
const stampOf = out => createHash('sha1').update(JSON.stringify([out.keep, out.from, out.moves, out.amounts, out.orders_on, out.units, out.filled, out.yield])).digest('hex')

export async function mergeItems(tx, req, { keepId, fromId, sees_stock = false }) {
  const tenantId = req.tenantId
  const rows = await tx`
    SELECT i.*, i.yield_pct::float8 AS yield_pct, c.name AS category_name FROM inv_items i
      LEFT JOIN inv_categories c ON c.id = i.category_id AND c.tenant_id = i.tenant_id
     WHERE i.id = ANY(${[keepId, fromId]}::uuid[]) AND i.tenant_id = ${tenantId} ORDER BY i.id FOR UPDATE OF i`
  const keep = rows.find(r => r.id === keepId)
  const from = rows.find(r => r.id === fromId)
  if (!keep || !from) throw httpError(404, 'Item not found')
  const head = i => ({ id: i.id, name: i.name, base_unit: i.base_unit, is_active: i.is_active })
  const out = { keep: head(keep), from: head(from), problems: await whatStops(tx, tenantId, keep, from) }
  if (out.problems.length) return out

  const venues = await tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId} AND is_active ORDER BY lower(name), id`
  const recipes = await tx`
    SELECT DISTINCT r.id, r.name FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id AND r.tenant_id = l.tenant_id
     WHERE l.tenant_id = ${tenantId} AND l.item_id = ${from.id} ORDER BY r.name, r.id`
  const picksBefore = await picksBy(tx, tenantId, venues, [keep.id, from.id])
  const handBefore = sees_stock ? await loadStockOnHand(tx, tenantId, { itemIds: [keep.id, from.id] }) : []
  const snap = await creepBefore(tx, tenantId, { source: 'merge', itemIds: [keep.id, from.id], recipeIds: recipes.map(r => r.id), venueIds: venues.map(v => v.id) })

  // Supplier prices. Their history, venue prices and allergens hang on the price, so they come along. The live
  // prices of an item that was switched off were not offered to anybody: they come switched off.
  const quotes = await tx`
    UPDATE inv_quotes SET item_id = ${keep.id}, is_active = is_active AND ${from.is_active}, updated_at = now()
     WHERE item_id = ${from.id} AND tenant_id = ${tenantId} RETURNING id`
  if (from.is_active) {
    await tx`
      UPDATE inv_preferred p SET item_id = ${keep.id}
       WHERE p.item_id = ${from.id} AND p.tenant_id = ${tenantId}
         AND NOT EXISTS (SELECT 1 FROM inv_preferred k WHERE k.item_id = ${keep.id} AND k.tenant_id = ${tenantId} AND k.venue_id IS NOT DISTINCT FROM p.venue_id)`
  }
  await tx`DELETE FROM inv_preferred WHERE item_id = ${from.id} AND tenant_id = ${tenantId}`

  // Own units it doesn't have (one of the same name is the same size: whatStops()).
  const units = await tx`
    UPDATE inv_item_units u SET item_id = ${keep.id}
     WHERE u.item_id = ${from.id} AND u.tenant_id = ${tenantId}
       AND NOT EXISTS (SELECT 1 FROM inv_item_units k WHERE k.item_id = ${keep.id} AND k.tenant_id = ${tenantId} AND lower(btrim(k.name)) = lower(btrim(u.name)))
    RETURNING name`

  // What named it until now: sales from before the merge, worked out again later, still come off it (ctxBefore()).
  const rules = await tx`
    SELECT id, item_id, swap_item_id, also FROM recipe_option_rules
     WHERE tenant_id = ${tenantId} AND (item_id = ${from.id} OR swap_item_id = ${from.id} OR also @> ${tx.json([{ item_id: from.id }])})`
  const uses = usesOf(recipes.length ? await tx`
    SELECT recipe_id, item_id, qty::float8 AS qty, unit FROM recipe_lines
     WHERE recipe_id = ANY(${recipes.map(r => r.id)}::uuid[]) AND tenant_id = ${tenantId} ORDER BY recipe_id, sort_order, id` : [], rules, from.id, keep.id)

  // Recipes. A line with no yield of its own used the item's: it keeps that figure when the two differ. The kept
  // versions the same, so a cost in the past still finds the prices that moved, and nothing reads as a recipe change.
  const lineYield = Math.abs(keep.yield_pct - from.yield_pct) > 1e-9 ? from.yield_pct : null
  await tx`
    UPDATE recipe_versions v SET content = jsonb_set(v.content, '{lines}', (
             SELECT jsonb_agg(CASE WHEN l.value->>'item_id' = ${from.id}::text
                      THEN l.value || jsonb_build_object('item_id', ${keep.id}::text)
                        || CASE WHEN ${lineYield}::float8 IS NOT NULL AND l.value->>'yield_pct' IS NULL THEN jsonb_build_object('yield_pct', ${lineYield}::float8) ELSE '{}'::jsonb END
                      ELSE l.value END ORDER BY l.ordinality)
               FROM jsonb_array_elements(v.content->'lines') WITH ORDINALITY l))
     WHERE v.tenant_id = ${tenantId} AND v.content->'lines' @> ${tx.json([{ item_id: from.id }])}`
  await tx`
    UPDATE recipe_versions SET content_hash = md5(content::text)
     WHERE tenant_id = ${tenantId} AND content_hash <> md5(content::text) AND content->'lines' @> ${tx.json([{ item_id: keep.id }])}`
  if (recipes.length) {
    await tx`
      UPDATE recipe_lines SET item_id = ${keep.id}, yield_pct = COALESCE(yield_pct, ${lineYield}::numeric)
       WHERE item_id = ${from.id} AND tenant_id = ${tenantId}`
    await tx`UPDATE recipes SET updated_at = now() WHERE id = ANY(${recipes.map(r => r.id)}::uuid[]) AND tenant_id = ${tenantId}`
  }
  for (const r of rules) {
    await tx`
      UPDATE recipe_option_rules SET item_id = ${r.item_id === from.id ? keep.id : r.item_id},
             swap_item_id = ${r.swap_item_id === from.id ? keep.id : r.swap_item_id}, also = ${tx.json(swapped(r.also, from.id, keep.id))}
       WHERE id = ${r.id} AND tenant_id = ${tenantId}`
  }

  // Order lists. On one that has both, the kept item's usual amount stands and the other's fills where it has none.
  const both = await tx`
    SELECT l.name AS list, v.name AS venue, k.par_base::float8 AS kept, p.par_base::float8 AS dropped
      FROM order_list_items lf JOIN order_list_items lk ON lk.list_id = lf.list_id AND lk.item_id = ${keep.id} AND lk.tenant_id = lf.tenant_id
      JOIN order_lists l ON l.id = lf.list_id AND l.tenant_id = lf.tenant_id
      JOIN order_list_pars p ON p.list_item_id = lf.id AND p.tenant_id = lf.tenant_id
      JOIN order_list_pars k ON k.list_item_id = lk.id AND k.venue_id = p.venue_id AND k.tenant_id = lf.tenant_id
      JOIN venues v ON v.id = p.venue_id AND v.tenant_id = lf.tenant_id
     WHERE lf.item_id = ${from.id} AND lf.tenant_id = ${tenantId} AND k.par_base <> p.par_base ORDER BY l.name, v.name`
  await tx`
    INSERT INTO order_list_pars (list_item_id, venue_id, tenant_id, par_base)
    SELECT lk.id, p.venue_id, p.tenant_id, p.par_base
      FROM order_list_items lf JOIN order_list_items lk ON lk.list_id = lf.list_id AND lk.item_id = ${keep.id} AND lk.tenant_id = lf.tenant_id
      JOIN order_list_pars p ON p.list_item_id = lf.id AND p.tenant_id = lf.tenant_id
     WHERE lf.item_id = ${from.id} AND lf.tenant_id = ${tenantId}
    ON CONFLICT DO NOTHING`
  const lists = await tx`
    SELECT l.name FROM order_list_items li JOIN order_lists l ON l.id = li.list_id AND l.tenant_id = li.tenant_id
     WHERE li.item_id = ${from.id} AND li.tenant_id = ${tenantId} ORDER BY l.name`
  // A place in a list the kept item isn't in yet becomes its place; where it already is, the other's goes.
  const places = async (table, group) => {
    await tx`DELETE FROM ${tx(table)} f WHERE f.item_id = ${from.id} AND f.tenant_id = ${tenantId}
              AND EXISTS (SELECT 1 FROM ${tx(table)} k WHERE k.item_id = ${keep.id} AND k.tenant_id = ${tenantId} AND k.${tx(group)} = f.${tx(group)})`
    return tx`UPDATE ${tx(table)} SET item_id = ${keep.id} WHERE item_id = ${from.id} AND tenant_id = ${tenantId} RETURNING id`
  }
  await places('order_list_items', 'list_id')
  await places('stock_area_items', 'area_id')
  await places('stock_key_list_items', 'list_id')
  // How long it keeps thawed, opened, cut (migration 450): the kept item's own figure stands. Containers in the kitchen stay what they are.
  await places('food_keeps', 'state')
  await places('work_levels', 'state')
  await tx`UPDATE work_ready SET item_id = ${keep.id} WHERE item_id = ${from.id} AND tenant_id = ${tenantId}`

  // What can be ordered instead, both ways round, never itself.
  await tx`DELETE FROM inv_substitutes WHERE tenant_id = ${tenantId} AND ((item_id = ${keep.id} AND substitute_item_id = ${from.id}) OR (item_id = ${from.id} AND substitute_item_id = ${keep.id}))`
  for (const [mine, other] of [['item_id', 'substitute_item_id'], ['substitute_item_id', 'item_id']]) {
    await tx`DELETE FROM inv_substitutes f WHERE f.${tx(mine)} = ${from.id} AND f.tenant_id = ${tenantId}
              AND EXISTS (SELECT 1 FROM inv_substitutes k WHERE k.${tx(mine)} = ${keep.id} AND k.tenant_id = ${tenantId} AND k.${tx(other)} = f.${tx(other)})`
    await tx`UPDATE inv_substitutes SET ${tx(mine)} = ${keep.id} WHERE ${tx(mine)} = ${from.id} AND tenant_id = ${tenantId}`
  }

  // Orders not placed yet: only one of the two has a quantity (whatStops()). A line with none is a remembered pick.
  const open = await tx`
    SELECT o.id, v.name FROM supply_orders o JOIN venues v ON v.id = o.venue_id AND v.tenant_id = o.tenant_id
      JOIN supply_order_lines l ON l.order_id = o.id AND l.tenant_id = o.tenant_id AND l.item_id = ${from.id} AND l.qty > 0
     WHERE o.tenant_id = ${tenantId} AND o.status IN ('draft', 'requested') ORDER BY v.name, o.id`
  if (open.length) {
    const ids = open.map(o => o.id)
    await tx`DELETE FROM supply_order_lines WHERE order_id = ANY(${ids}::uuid[]) AND item_id = ${keep.id} AND tenant_id = ${tenantId}`
    await tx`UPDATE supply_order_lines SET item_id = ${keep.id} WHERE order_id = ANY(${ids}::uuid[]) AND item_id = ${from.id} AND tenant_id = ${tenantId}`
    await tx`UPDATE supply_orders SET updated_at = now() WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${tenantId}`
  }
  await tx`
    DELETE FROM supply_order_lines l USING supply_orders o
     WHERE o.id = l.order_id AND o.tenant_id = l.tenant_id AND o.status IN ('draft', 'requested') AND l.item_id = ${from.id} AND l.tenant_id = ${tenantId}`
  // A line that stands in for the merged one now stands in for the kept one (never for itself).
  await tx`
    UPDATE supply_order_lines l SET instead_of = CASE WHEN l.item_id = ${keep.id} THEN NULL ELSE ${keep.id}::uuid END
      FROM supply_orders o
     WHERE o.id = l.order_id AND o.tenant_id = l.tenant_id AND o.status IN ('draft', 'requested') AND l.tenant_id = ${tenantId}
       AND (l.instead_of = ${from.id} OR (l.item_id = ${keep.id} AND l.instead_of = ${keep.id}))`
  // What was asked for, shown against the approver's changes; the suggestions made for a line that is gone are no longer its latest.
  await tx`
    UPDATE supply_orders SET requested_lines = (requested_lines - ${from.id}::text) || jsonb_build_object(${keep.id}::text, COALESCE(requested_lines->${keep.id}::text, requested_lines->${from.id}::text))
     WHERE tenant_id = ${tenantId} AND status = 'requested' AND requested_lines ? ${from.id}::text`
  await tx`UPDATE supply_order_suggestions SET latest = false WHERE item_id = ${from.id} AND tenant_id = ${tenantId} AND latest`
  // Orders placed and not booked in: what arrives goes into the kept item's stock.
  const coming = await tx`
    UPDATE purchase_order_lines l SET item_id = ${keep.id} FROM purchase_orders po
     WHERE po.id = l.po_id AND po.tenant_id = l.tenant_id AND po.status IN ('to_send', 'sent') AND l.item_id = ${from.id} AND l.tenant_id = ${tenantId}
    RETURNING po.id, po.number`

  // What the kept item doesn't say itself.
  const fill = {}
  const filled = []
  for (const [k, words] of FILLS) if ((keep[k] == null || keep[k] === '') && from[k] != null && from[k] !== '') { fill[k] = from[k]; filled.push(words) }
  if (fill.kcal_per_100g !== undefined || fill.kcal_each !== undefined) fill.kcal_source = from.kcal_source
  const ownUnits = await tx`SELECT name, base_qty::float8 AS base_qty FROM inv_item_units WHERE item_id = ${keep.id} AND tenant_id = ${tenantId}`
  const known = unitChoices({ base_unit: keep.base_unit, units: ownUnits }).map(low)
  for (const k of ['recipe_unit', 'count_unit']) if (!keep[k] && from[k] && known.includes(low(from[k]))) fill[k] = from[k]
  const custom = { ...(from.custom || {}), ...Object.fromEntries(Object.entries(keep.custom || {}).filter(([, v]) => v != null && v !== '')) }
  await tx`UPDATE inv_items SET ${tx({ ...fill, custom: tx.json(custom) })}, updated_at = now() WHERE id = ${keep.id} AND tenant_id = ${tenantId}`
  // To the millisecond, as the ledger's moves are read, so nothing falls between the two.
  await tx`
    UPDATE inv_items SET is_active = false, merged_into = ${keep.id}, merged_at = date_trunc('milliseconds', clock_timestamp()), merged_by = ${req.user?.email ?? null}, merged_uses = ${tx.json(uses)}, updated_at = now()
     WHERE id = ${from.id} AND tenant_id = ${tenantId}`

  const picksAfter = await picksBy(tx, tenantId, venues, [keep.id])
  Object.assign(out, {
    moves: {
      prices: quotes.length, prices_off: !from.is_active, recipes: recipes.map(r => r.name), option_rules: rules.length, lists: names(lists),
      open_orders: open.map(o => o.name), coming: [...new Map(coming.map(p => [p.id, p])).values()].sort((a, b) => a.number - b.number).map(p => orderNoIn(p.number)),
    },
    units: units.map(u => u.name).sort(), filled: [...new Set(filled)],
    yield: lineYield == null ? null : { keep: keep.yield_pct, from: from.yield_pct },
    amounts: both.map(b => ({ list: b.list, venue: b.venue, kept: formatBase(b.kept, keep.base_unit), dropped: formatBase(b.dropped, keep.base_unit) })),
    // Which price each venue orders on, where that changes: for the kept item (it had another one, or none), and for
    // whatever used the other, which orders and costs at the kept item's from now on.
    orders_on: venues.map(v => ({ venue_id: v.id, venue: v.name, before: picksBefore.get(v.id)[keep.id], other: picksBefore.get(v.id)[from.id], after: picksAfter.get(v.id)[keep.id] }))
      .filter(r => (r.before?.quote_id ?? null) !== (r.after?.quote_id ?? null) || (r.other && r.other.quote_id !== r.after?.quote_id)),
  })
  out.stamp = stampOf(out)
  if (sees_stock) {
    const after = await loadStockOnHand(tx, tenantId, { itemIds: [keep.id] })
    const at = (list, v, id) => list.find(h => h.venue_id === v && h.item_id === id)
    out.stock = venues.map(v => {
      const [k, f, n] = [at(handBefore, v.id, keep.id), at(handBefore, v.id, from.id), at(after, v.id, keep.id)]
      // Stock moved here and never counted: what is left of it isn't known, so the merge can't say either.
      const count_it = (!n || n.on_hand == null) && [k, f].some(h => h && h.on_hand == null)
      return k || f ? { venue: v.name, keep: k?.on_hand ?? null, from: f?.on_hand ?? null, after: n?.on_hand ?? null, count_it } : null
    }).filter(Boolean)
  }
  out.hooks = async () => {
    await priceChanged(tx, req, { before: snap, itemIds: [keep.id, from.id], recipeIds: recipes.map(r => r.id), source: 'merge' })
    await allergensChanged(tx, req, { kind: 'quote', itemIds: [keep.id] })
  }
  return out
}
