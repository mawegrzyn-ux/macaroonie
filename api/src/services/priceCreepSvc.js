// src/services/priceCreepSvc.js
//
// Price creep (inventory phase 7b, migration 315; docs/INVENTORY.md 8.2,
// 10.4). Public: the purchasing area's routes call priceChanged() after each
// change of a supplier price (a price typed in or edited, a venue's own price,
// an inventory import, a supplier's price list by code, an invoice's prices
// applied), in the same transaction, and register firesCostAlerts() once per
// plugin so the rule events go out after the change is saved.
//
//   priceCreep(tx, tenantId, change)   the work: the dishes whose recipes use
//       the changed items (the index from item to recipes to dishes,
//       dishesUsing() in shared/priceCreep.js, and the meal deals that can hold
//       them), costed at each venue and order type before the change (the price
//       history as it was: pricesAt()) and after it, by menuMargins() at today's
//       standard prices; the ones that crossed their cost target or limit
//       (priceCrossings(), the sweep's crossing rule) recorded in cost_alerts
//       with what moved (dishMoves(): a meal deal at the picks it crossed at,
//       its highest cost %; the rises first, crossingMoves()), and
//       cost_target_states kept by keepCrossings() (services/stockFoodCostSvc.js,
//       the one function the hourly sweep keeps them by), so the rule trigger
//       dish_over_target fires once whichever of the two notices a crossing
//       first. The lock (lockCostTargets()) is taken before the prices, the
//       price history and the states are read, as the sweep takes it, so two
//       price changes at once never cost one against prices the other is
//       still changing.
//       change: { quoteIds, venueIds (null: every venue: a company price),
//                 source (CREEP_SOURCE_KEYS), by, poId, itemIds, recipeIds,
//                 before (creepBefore()'s snapshot, read before the change:
//                 a usual supplier, a price switched off or deleted, a
//                 recipe, a delivery or a credit note) }
//       Inventory wave 5 (migration 402): on the group's alerts basis
//       (costing_settings.alerts_basis: standard, the default, or last or
//       average paid; creepFollows() says which sources move it), with the
//       dishes that fell back under (priceFalls(), direction 'down')
//   creepBefore(tx, tenantId, { source, itemIds, recipeIds, venueIds })
//                                      the snapshot a route reads before its change
//       -> { worked: [dish ids], alerts: [cost_alerts rows], events: [rule events] }
//   priceChanged(tx, req, change)      the hook: priceCreep() in a savepoint
//       (a failure never stops the price being saved; it is logged), its rule
//       events kept on the request for firesCostAlerts()
//   firesCostAlerts(app)               an onResponse hook: the request's rule
//       events offered to the group's rules once the change was answered with
//       success (fireRulesLater(): never waited for)
//   loadCostAlerts(tx, tenantId, { venueId, since, unseen, dishId, limit })
//   historyFor(tx, tenantId, quoteIds) the price history rows pricesAt() reads
//   whyCostChanged(tx, tenantId, { dishId, venueId, orderTypeId, since })
//       a live dish's cost now against its cost at the start of a day (Pepper's
//       why_cost_changed, GET /api/cost-alerts/why): then = the recipes as they
//       were (recipe_versions, loadRecipesAt()) at that day's supplier prices
//       (pricesAt() over the price history), on the menu live then; now =
//       today's. The change is split (changeSplit()) into recipe changes
//       (today's recipes at then's prices, less then) and supplier prices
//       (now, less that), each item that moved and what that did to a serving
//       on today's recipe (dishMoves()), its cost % then at the menu price live
//       then and now at today's (a meal deal's cost, what moved and its cost %
//       all at the picks its cost % is judged at then and now: bandedPicks(),
//       its highest), the recipes changed since with what changed
//       (versionChanges()), the items with no price history back then, the
//       recipes with no version back then (recipes_no_history), and the cost
//       alerts recorded for it since

import { fireRulesLater } from '../ai/ruleRunner.js'
import { loadRecipes, loadRecipesAt, lineItemIds, loadPaidMany } from './costingSvc.js'
import { loadItemQuotes, loadPreferred } from './purchasingSvc.js'
import { loadDishCosting, loadLinks, loadCostingSettings, menusFor } from './dishCostSvc.js'
import { loadTaxRates } from './taxSvc.js'
import { keepCrossings, lockCostTargets, localDay } from './stockFoodCostSvc.js'
import { menuMargins, dishMap, dishMargin, usageOf, bandedPct, bandedPicks } from '../../../shared/costing.js'
import { overTarget } from '../../../shared/foodCost.js'
import { menuCtx, comboItemIds, isCombo } from '../../../shared/combos.js'
import { resolveItemTypes } from '../../../shared/catalogue.js'
import { variantRules } from '../../../shared/orderPricing.js'
import { zonedToUtc } from './orderSvc.js'
import { httpError } from '../middleware/error.js'
import { loadMenuVersions } from './menuReleases.js'
import { changeSplit, versionChanges } from '../../../shared/recipeHistory.js'
import {
  pricesAt, dishesUsing, dealsHolding, dishMoves, priceCrossings, priceFalls, crossingMoves, causeWords, creepFollows,
  CREEP_SOURCES, CREEP_SOURCE_KEYS, ALERT_BASIS_KEYS,
} from '../../../shared/priceCreep.js'

export const ALERT_COLS = `a.id, a.venue_id, v.name AS venue, a.dish_id, a.name, a.menu_id, a.menu, a.section, a.order_type_id, a.order_type,
  a.old_cost_pct::float8 AS old_cost_pct, a.new_cost_pct::float8 AS new_cost_pct, a.old_band, a.new_band,
  a.threshold_pct::float8 AS threshold_pct, a.target_pct::float8 AS target_pct, a.limit_pct::float8 AS limit_pct,
  a.source, a.cause, a.causes, a.po_id, a.changed_by, a.day::text AS day, a.at, a.seen_by, a.seen_at,
  a.direction, a.basis, a.snoozed_until::text AS snoozed_until, a.snoozed_by, a.note, a.noted_by, a.noted_at`

/** The price history of these supplier prices, oldest first (what pricesAt() reads). */
export function historyFor(tx, tenantId, quoteIds) {
  if (!quoteIds.length) return []
  return tx`
    SELECT quote_id, venue_id, price::float8 AS price, pack_base_qty::float8 AS pack_base_qty, changed_at
      FROM inv_price_history
     WHERE tenant_id = ${tenantId} AND quote_id = ANY(${quoteIds}::uuid[])
     ORDER BY changed_at, id`
}

/** The recipes linked to these dishes (at any scope) and every prep recipe inside them: Map id -> recipe. */
function recipesFor(recipes, links, dishIds) {
  const out = new Map()
  const todo = links.filter(l => dishIds.has(l.dish_id)).map(l => l.recipe_id)
  while (todo.length) {
    const id = todo.pop()
    if (out.has(id) || !recipes.has(id)) continue
    const r = recipes.get(id)
    out.set(id, r)
    for (const l of r.lines || []) if (l.sub_recipe_id && !out.has(l.sub_recipe_id)) todo.push(l.sub_recipe_id)
  }
  return out
}

// A ctx with one menu's dishes in it, as menuMargins() makes it (a meal deal's picks come from the menu).
const onMenu = (ctx, menu) => ({ ...ctx, dishes: dishMap([menu], ctx.dishes), combo: menuCtx(menu) })

/**
 * What a change is about to move, read before it (inventory wave 5: a usual
 * supplier switched, a supplier price switched off or deleted, a recipe saved,
 * a delivery booked in or a credit note): the items' supplier prices and usual
 * suppliers, the recipes as they are, and on a paid basis what was paid at the
 * venues, so priceCreep() can cost the dishes before and after. The group's
 * alerts basis decides whether the source can move a cost at all
 * (creepFollows()): { skip: true } when it can't, and the hook then works
 * nothing out.
 */
export async function creepBefore(tx, tenantId, { source, itemIds = [], recipeIds = [], venueIds = null } = {}) {
  const settings = await loadCostingSettings(tx, tenantId)
  const basis = settings.alerts_basis || 'standard'
  if (!creepFollows(source, basis)) return { skip: true, basis }
  const recs = [...new Set((recipeIds || []).filter(Boolean))]
  // The lock before anything is read, as the sweep and the price hook take it: a price change committed
  // between this snapshot and priceCreep() would otherwise be alerted twice (review fix, wave 5).
  await lockCostTargets(tx, tenantId)
  const recipes = recs.length ? await loadRecipes(tx, tenantId, recs) : new Map()
  // The items the recipes used before the change too: one a save takes out must still be priced "before".
  const items = [...new Set([...(itemIds || []), ...lineItemIds(recipes)].filter(Boolean))]
  const [quotes, preferred, paid] = await Promise.all([
    loadItemQuotes(tx, tenantId, items), loadPreferred(tx, tenantId, items),
    basis !== 'standard' && items.length && venueIds?.length ? loadPaidMany(tx, tenantId, venueIds, items) : new Map(),
  ])
  return { basis, itemIds: items, recipeIds: recs, venueIds: venueIds || null, quotes, preferred, recipes, paid }
}

export async function priceCreep(tx, tenantId, change = {}) {
  const empty = { worked: [], alerts: [], events: [] }
  const snap = change.before || null
  if (snap?.skip) return empty
  const quoteIds = [...new Set((change.quoteIds || []).filter(Boolean))]
  const recipeIds = [...new Set([...(change.recipeIds || []), ...(snap?.recipeIds || [])].filter(Boolean))]
  if (!quoteIds.length && !snap) return empty
  const source = CREEP_SOURCE_KEYS.includes(change.source) ? change.source : 'manual'
  const settings0 = await loadCostingSettings(tx, tenantId)
  // inventory.alerts-basis-decision: the basis the group's alerts follow; a source that can't move it is no alert.
  const basis = ALERT_BASIS_KEYS.includes(settings0.alerts_basis) ? settings0.alerts_basis : 'standard'
  if (!creepFollows(source, basis)) return empty
  const items = quoteIds.length ? await tx`SELECT DISTINCT item_id FROM inv_quotes WHERE tenant_id = ${tenantId} AND id = ANY(${quoteIds}::uuid[])` : []
  const itemIds = [...new Set([...items.map(r => r.item_id), ...(change.itemIds || []), ...(snap?.itemIds || [])].filter(Boolean))]
  if (!itemIds.length && !recipeIds.length) return empty

  // The index: the recipes using the items (or changed), up through the prep recipes they sit in, to the dishes linked to any of them.
  const [recipes, links] = await Promise.all([loadRecipes(tx, tenantId), loadLinks(tx, tenantId)])
  const { dishIds } = dishesUsing(itemIds, recipes, links, { recipeIds })
  if (!dishIds.size) return empty
  // On a live menu (what is sold), with the meal deals that can hold them.
  const live = (await menusFor(tx, tenantId, 'live')).map(m => resolveItemTypes(m))
  const work = new Set([...dishIds, ...dealsHolding(live, dishIds)])
  const menus = live.filter(m => (m.sections || []).some(s => (s.items || []).some(i => work.has(i.id))))
  if (!menus.length) return empty
  // What costing them needs: their recipes, and those of every dish a deal among them can hold.
  const need = new Set(work)
  for (const m of menus) {
    const mctx = menuCtx(m)
    for (const s of m.sections || []) for (const i of s.items || []) if (work.has(i.id) && isCombo(i)) for (const id of comboItemIds(i, mctx)) need.add(id)
  }
  // The lock first, as the sweep takes it, then the prices, their history and the states. Read before
  // it, another price change still holding it could have left these prices stale against the states it
  // writes (a crossing it kept then cleared here, and fired again by the next sweep). The recipes, links
  // and menus read above are no price change's to write.
  await lockCostTargets(tx, tenantId)
  // A recipe saved: every recipe in the ctx (the one saved may have held a prep recipe it holds no more).
  const ctxRecipes = recipeIds.length ? recipes : recipesFor(recipes, links, need)
  const [ctx, types, rates, settings, venueRows, [{ now }]] = await Promise.all([
    loadDishCosting(tx, tenantId, null, { basis, recipes: ctxRecipes, itemIds: snap?.itemIds || [], only: true }),
    tx`SELECT id, name FROM order_types WHERE tenant_id = ${tenantId} AND is_active ORDER BY sort_order, name`,
    loadTaxRates(tx, tenantId), loadCostingSettings(tx, tenantId),
    tx`SELECT id, name, timezone FROM venues WHERE tenant_id = ${tenantId} AND is_active ORDER BY created_at`,
    tx`SELECT now() AS now`,
  ])
  const venues = change.venueIds?.length ? venueRows.filter(v => change.venueIds.includes(v.id)) : venueRows
  let before
  if (snap) {
    // Before is what the snapshot read before the change: the items' prices and usual suppliers, the recipes, what was paid.
    const quotesB = new Map(ctx.quotes)
    const prefB = new Map(ctx.preferred)
    for (const id of snap.itemIds) {
      quotesB.set(id, snap.quotes.get(id) || [])
      if (snap.preferred.has(id)) prefB.set(id, snap.preferred.get(id)); else prefB.delete(id)
    }
    const recipesB = new Map(ctx.recipes)
    for (const id of snap.recipeIds) {
      if (snap.recipes.has(id)) recipesB.set(id, snap.recipes.get(id)); else recipesB.delete(id)
    }
    before = { ...ctx, quotes: quotesB, preferred: prefB, recipes: recipesB, _memo: new Map() }
  } else {
    // The changed items' supplier prices as they were before this change: its history rows carry the
    // transaction's own moment, so "before" is every row strictly before it.
    const changedQuotes = itemIds.flatMap(id => (ctx.quotes.get(id) || []).map(q => q.id))
    const history = await historyFor(tx, tenantId, changedQuotes)
    const then = pricesAt(new Map(itemIds.map(id => [id, ctx.quotes.get(id) || []])), history, now, { strict: true })
    const priorQuotes = new Map(ctx.quotes)
    for (const [id, qs] of then.quotes) priorQuotes.set(id, qs)
    before = { ...ctx, quotes: priorQuotes, _memo: new Map() }
  }
  const after = { ...ctx, _memo: new Map() }
  if (basis !== 'standard') {
    // On a paid basis, what was paid at each venue now (its stock ledger); before, the snapshot's for the items it read.
    const paid = await loadPaidMany(tx, tenantId, venues.map(v => v.id), [...ctx.items.keys()])
    after.paid = paid
    before.paid = new Map([...paid, ...(snap?.paid || new Map())])
  }
  const scopes = types.length ? types : [{ id: null, name: null }]

  const alerts = []
  const events = []
  for (const v of venues) {
    const here = menus.filter(m => !m.venue_id || m.venue_id === v.id)
    if (!here.length) continue
    const b = { ...before, venueId: v.id }
    const a = { ...after, venueId: v.id }
    const rowsB = []
    const rowsA = []
    for (const m of here) {
      for (const t of scopes) {
        const scope = { venue_id: v.id, revenue_stream_id: null, order_type_id: t.id }
        const tag = r => ({ ...r, menu_id: m.id, menu: m.name, order_type_id: t.id, order_type: t.name })
        for (const r of menuMargins(m, scope, b, { rates, settings, withOptions: false, only: work })) rowsB.push(tag(r))
        for (const r of menuMargins(m, scope, a, { rates, settings, withOptions: false, only: work })) rowsA.push(tag(r))
      }
    }
    // The states first (the rule trigger, by the sweep's own function), then the alerts.
    events.push(...await keepCrossings(tx, tenantId, v, overTarget(rowsA), { only: work }))
    const day = localDay(v.timezone, new Date(now))
    // What crossed up, then what fell back under (inventory.cost-alerts-more).
    for (const c of [...priceCrossings(rowsB, rowsA).map(c => ({ ...c, direction: 'up' })), ...priceFalls(rowsB, rowsA)]) {
      const menu = here.find(m => m.id === c.menu_id)
      const scope = { venue_id: v.id, revenue_stream_id: null, order_type_id: c.order_type_id }
      // A meal deal at the picks it crossed at (its highest cost %), not its typical ones.
      const moves = menu ? dishMoves(c.dish_id, scope, onMenu(b, menu), onMenu(a, menu), { picksBefore: c.picks_before, picksAfter: c.picks_after }) : { items: [] }
      // A rise is named by what rose first; a fall by what fell.
      const ordered = c.direction === 'down' ? [...crossingMoves(moves.items)].reverse() : crossingMoves(moves.items)
      const causes = ordered.map(m => ({
        item_id: m.item_id, name: m.name, base_unit: m.base_unit, qty_base: m.qty_base,
        before: m.before, after: m.after, pct: m.pct, effect: m.effect, quote_before: m.quote_before, quote_after: m.quote_after,
      }))
      const cause = (causeWords(causes) || CREEP_SOURCES[source]).slice(0, 500)
      const [row] = await tx`
        INSERT INTO cost_alerts (tenant_id, venue_id, dish_id, name, menu_id, menu, section, order_type_id, order_type,
                                 old_cost_pct, new_cost_pct, old_band, new_band, threshold_pct, target_pct, limit_pct,
                                 source, cause, causes, po_id, changed_by, day, at, direction, basis)
        VALUES (${tenantId}, ${v.id}, ${c.dish_id}, ${String(c.name).slice(0, 200)}, ${c.menu_id}, ${c.menu}, ${c.section}, ${c.order_type_id}, ${c.order_type},
                ${c.old_cost_pct}, ${c.new_cost_pct}, ${c.old_band}, ${c.new_band}, ${c.threshold_pct}, ${c.target_pct}, ${c.limit_pct},
                ${source}, ${cause}, ${tx.json(causes)}, ${change.poId ?? null}, ${change.by ?? null}, ${day}, ${now}, ${c.direction}, ${basis})
        RETURNING id`
      const { picks_before: _pb, picks_after: _pa, ...crossing } = c
      alerts.push({ id: row.id, venue_id: v.id, venue: v.name, ...crossing, source, basis, cause, causes, day })
    }
  }
  return { worked: [...work], alerts, events }
}

/**
 * The hook the purchasing routes call after a supplier price changes, in the
 * transaction that changed it: priceCreep() in a savepoint, so a failure in
 * it never stops the price being saved (it is logged); the rule events are
 * kept on the request and sent by firesCostAlerts() once the answer went out.
 */
export async function priceChanged(tx, req, change = {}) {
  try {
    const r = await tx.savepoint(sp => priceCreep(sp, req.tenantId, { by: req.user?.email ?? null, ...change }))
    if (r.events.length) (req.costEvents ||= []).push(...r.events)
    return r
  } catch (err) {
    req.log?.warn?.({ err: err?.message }, 'Price creep not worked out')
    return { worked: [], alerts: [], events: [], failed: true }
  }
}

/** Once per route plugin that calls priceChanged(): its rule events go to the group's rules after a successful answer. */
export function firesCostAlerts(app) {
  app.addHook('onResponse', async (req, reply) => {
    // Price creep's events, and the allergen hook's (allergen_check_opened) on the same request.
    const events = [...(req.costEvents || []), ...(req.ruleEvents || [])]
    req.costEvents = null
    req.ruleEvents = null
    if (!events.length || reply.statusCode >= 400 || !req.tenantId) return
    for (const e of events) fireRulesLater(app, req.tenantId, e, req.log)
  })
}

/** Cost alerts, newest first: at a venue, since a day, not seen yet, for a dish. */
export function loadCostAlerts(tx, tenantId, { venueId = null, since = null, unseen = false, dishId = null, limit = 200, today = null } = {}) {
  return tx`
    SELECT ${tx.unsafe(ALERT_COLS)}
      FROM cost_alerts a
      JOIN venues v ON v.id = a.venue_id AND v.tenant_id = a.tenant_id
     WHERE a.tenant_id = ${tenantId}
       ${venueId ? tx`AND a.venue_id = ${venueId}` : tx``}
       ${since ? tx`AND a.day >= ${since}::date` : tx``}
       ${unseen ? tx`AND a.seen_at IS NULL AND (a.snoozed_until IS NULL OR a.snoozed_until <= ${today || new Date().toISOString().slice(0, 10)}::date)` : tx``}
       ${dishId ? tx`AND a.dish_id = ${dishId}` : tx``}
     ORDER BY a.at DESC, a.name, a.id
     LIMIT ${limit}`
}

/** A dish on a live menu: { menu, section, item }, or null. */
function liveDish(menus, dishId) {
  for (const m of menus) for (const s of m.sections || []) for (const i of s.items || []) if (i.id === dishId) return { menu: m, section: s, item: i }
  return null
}

export async function whyCostChanged(tx, tenantId, { dishId, venueId = null, orderTypeId = null, since }) {
  const live = (await menusFor(tx, tenantId, 'live')).map(m => resolveItemTypes(m))
  const found = liveDish(live, dishId)
  if (!found) throw httpError(404, 'Dish not found on a live menu')
  const { menu, section, item } = found
  const [venue] = venueId ? await tx`SELECT id, name, timezone FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}` : [null]
  if (venueId && !venue) throw httpError(404, 'Venue not found')
  const types = await tx`SELECT id, name FROM order_types WHERE tenant_id = ${tenantId} AND is_active ORDER BY sort_order, name`
  const type = orderTypeId ? types.find(t => t.id === orderTypeId) : types[0] || null
  if (orderTypeId && !type) throw httpError(404, 'Order type not found')
  const tz = venue?.timezone || 'Europe/London'
  const at = zonedToUtc(since, '00:00', tz)
  const scope = { venue_id: venue?.id ?? null, revenue_stream_id: null, order_type_id: type?.id ?? null }
  // The recipes as they were then (recipe_versions, migration 379), and the menu as it was live then.
  // A recipe made since is taken as its first version (and named as made since).
  const history = await loadRecipesAt(tx, tenantId, at, { later: 'first' })
  const [ctx, rates, settings, menusThen] = await Promise.all([
    loadDishCosting(tx, tenantId, scope.venue_id, { menus: [menu], recipes: history.now, itemIds: lineItemIds(history.recipes) }),
    loadTaxRates(tx, tenantId), loadCostingSettings(tx, tenantId),
    loadMenuVersions(tx, tenantId, { menuIds: [menu.id], at }),
  ])
  const thenFound = liveDish(menusThen.map(m => resolveItemTypes(m)), dishId)
  const now = onMenu({ ...ctx, _memo: new Map() }, menu)
  // The items one serving can use then or now (a meal deal: every dish its steps can hold, since it is
  // judged at the picks with its highest cost %, then and now), and their supplier prices as they were.
  const mctx = menuCtx(menu)
  const parts = isCombo(item) ? [dishId, ...comboItemIds(item, mctx)] : [dishId]
  const recipesThenCtx = onMenu({ ...ctx, recipes: history.recipes, _memo: new Map() }, thenFound?.menu || menu)
  const itemIds = [...new Set(parts.flatMap(id => [
    ...usageOf({ dish_id: id, qty: 1 }, scope, now).items, ...usageOf({ dish_id: id, qty: 1 }, scope, recipesThenCtx).items,
  ].map(i => i.item_id)))]
  const quotes = new Map(itemIds.map(id => [id, ctx.quotes.get(id) || []]))
  const priceRows = await historyFor(tx, tenantId, [...quotes.values()].flat().map(q => q.id))
  const then = pricesAt(quotes, priceRows, at)
  const priorQuotes = new Map(ctx.quotes)
  for (const [id, qs] of then.quotes) priorQuotes.set(id, qs)
  // Three costs: then (then's recipes and prices, on the menu as it was), today's recipes at then's
  // prices (mid), and now. Recipe changes are mid less then, supplier prices now less mid.
  const before = onMenu({ ...ctx, quotes: priorQuotes, _memo: new Map() }, menu)
  const thenCtx = onMenu({ ...ctx, recipes: history.recipes, quotes: priorQuotes, _memo: new Map() }, thenFound?.menu || menu)
  const rules = variantRules(menu)
  const rowMid = dishMargin(item, section, menu, scope, before, { rates, settings, rules, mctx, withOptions: false })
  const rowNow = dishMargin(item, section, menu, scope, now, { rates, settings, rules, mctx, withOptions: false })
  const rowThen = thenFound
    ? dishMargin(thenFound.item, thenFound.section, thenFound.menu, scope, thenCtx,
      { rates, settings, rules: variantRules(thenFound.menu), mctx: menuCtx(thenFound.menu), withOptions: false })
    : dishMargin(item, section, menu, scope, thenCtx, { rates, settings, rules, mctx, withOptions: false })
  // What moved in supplier prices, on today's recipe, at the picks the cost % is judged at on each side.
  const moves = dishMoves(dishId, scope, before, now, { picksBefore: bandedPicks(rowMid), picksAfter: bandedPicks(rowNow) })
  const costThen = usageOf({ dish_id: dishId, qty: 1, picks: bandedPicks(rowThen) ?? null }, scope, thenCtx).cost
  const split = changeSplit(costThen, moves.cost_before, moves.cost_after)
  // The recipes this dish uses that changed since, with what changed (their version then against now).
  const recipeIds = [...new Set(ctx.links.filter(l => parts.includes(l.dish_id)).map(l => l.recipe_id))]
  const names = { items: new Map([...ctx.items].map(([id, i]) => [id, i.name])), recipes: new Map([...history.now].map(([id, r]) => [id, r.name])) }
  const changed = recipeIds.map(id => {
    const nowR = history.now.get(id)
    if (!nowR) return null
    const kept = history.versions.filter(v => v.recipe_id === id)
    const since = kept.filter(v => new Date(v.valid_from) > at && !v.seeded)
    if (history.added.includes(id)) {
      const changes = versionChanges(history.recipes.get(id), nowR, names).map(c => c.text)
      return { name: nowR.name, at: kept.at(-1)?.valid_from ?? nowR.created_at, added: true, changes }
    }
    if (!since.length) return null
    const changes = versionChanges(history.recipes.get(id), nowR, names)
    if (!changes.length) return null
    return { name: nowR.name, at: since.at(-1).valid_from, added: false, changes: changes.map(c => c.text) }
  }).filter(Boolean).sort((a, b) => new Date(b.at) - new Date(a.at))
  const unknownItems = [...new Set(then.unknown.map(qid => [...quotes.entries()].find(([, qs]) => qs.some(q => q.id === qid))?.[0]).filter(Boolean))]
    .map(id => ctx.items.get(id)?.name).filter(Boolean)
  // Recipes with no version back then: taken at their first kept version (made when history started, at their last change before it).
  const unknownRecipes = history.unknown.filter(id => recipeIds.includes(id)).map(id => ({
    name: history.now.get(id)?.name, as_of: history.versions.find(v => v.recipe_id === id)?.valid_from ?? null,
  })).filter(r => r.name)
  const alerts = await loadCostAlerts(tx, tenantId, { venueId: scope.venue_id, since, dishId })
  const pctOf = (a, b) => (a > 0 && b != null ? Math.round((b - a) / a * 1000) / 10 : null)
  return {
    dish: { id: item.id, name: item.name, menu: menu.name, section: section.title ?? null, kind: rowNow.kind },
    venue: venue ? { id: venue.id, name: venue.name } : null, order_type: type ? { id: type.id, name: type.name } : null,
    since, at,
    cost_then: costThen ?? null, cost_now: moves.cost_after, change: split.change, change_pct: pctOf(costThen, moves.cost_after),
    // The change split: recipe changes (then's recipes to today's, at then's prices) and supplier prices.
    from_recipes: split.from_recipes, from_prices: split.from_prices,
    // Cost % then at the menu price live then; now at today's.
    // Not on the live menu then: no price then, so no cost % then (the cost then is still the recipes then).
    cost_pct_then: thenFound ? bandedPct(rowThen) : null, cost_pct_now: bandedPct(rowNow),
    band_then: thenFound ? rowThen.band ?? null : null, band_now: rowNow.band ?? null,
    // A meal deal: the dishes its cost and cost % are taken at, then and now (its highest cost %).
    picks_then: thenFound && rowThen.kind === 'deal' ? rowThen.range?.cost_pct_max_picks ?? null : null,
    picks_now: rowNow.kind === 'deal' ? rowNow.range?.cost_pct_max_picks ?? null : null,
    price_pence: rowNow.price_pence ?? null, price_then_pence: thenFound ? rowThen.price_pence ?? null : null,
    on_menu_then: !!thenFound, thresholds: rowNow.thresholds,
    items: moves.items, uncosted: moves.uncosted,
    no_history: unknownItems, recipes_no_history: unknownRecipes, recipes_changed: changed,
    alerts,
  }
}
