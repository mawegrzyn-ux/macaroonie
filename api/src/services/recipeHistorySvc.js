// src/services/recipeHistorySvc.js
//
// Recipe history (inventory.recipe-cost-history, migration 379): a recipe's
// kept versions with what changed in each and what it cost, and every
// recipe's cost at a past moment. The versions are written by the database
// (recipe_versions' triggers); this only reads them. Costs are at standard
// prices (each venue's supplier choice, else the group's, else the cheapest),
// as the Recipe costs report and price creep judge.
//
//   recipeHistory(tx, tenantId, recipeId, { venueId, costs })
//       -> { versions: [{ valid_from, seeded, current, changes: [text], lines,
//            coverage_then, (costs:) cost_then, per_unit_then, cost_today_prices,
//            per_unit_today_prices, unit }], more }
//       newest first, at most VERSION_KEEP. cost_then: the recipe and its prep
//       recipes as they were when it was saved, at that moment's supplier prices
//       (the current version: today's, as it is still in use)
//       (pricesAt() over the price history); cost_today_prices: that version's
//       lines at today's prices and today's prep recipes, so two versions
//       compare on their lines alone. null when the recipe isn't the group's.
//   costsAt(tx, tenantId, venueId, ats, { strict })
//       -> [{ at, rows: [{ recipe, cost }], unknown, added }] for each moment:
//       every recipe of the group as it was then, costed at the prices of
//       that moment (the report subject Recipe costs on past days); one read.
//   dayEnd(tx, tenantId, venueId, day)  the moment a day ends at the venue.
//   venueToday(tx, tenantId, venueId)  today at the venue, in its time zone.

import { loadRecipes, loadVersions, loadCosting, lineItemIds } from './costingSvc.js'
import { historyFor } from './priceCreepSvc.js'
import { zonedToUtc } from './orderSvc.js'
import { recipeCost } from '../../../shared/costing.js'
import { pricesAt } from '../../../shared/priceCreep.js'
import { recipesAt, asRecipe, versionChanges, VERSION_KEEP } from '../../../shared/recipeHistory.js'

/** Supplier prices as they were at `at`, over every quote of the ctx. */
function quotesAt(ctx, history, at, strict = false) {
  const then = pricesAt(ctx.quotes, history, at, { strict })
  return { quotes: new Map([...ctx.quotes, ...then.quotes]), unknown: then.unknown }
}

/** The ctx (now) with every item any version uses, and the price history of all their quotes. */
async function historyCtx(tx, tenantId, venueId, now, versions) {
  const old = lineItemIds(versions.map(v => ({ lines: v.content?.lines || [] })))
  const ctx = await loadCosting(tx, tenantId, venueId, { recipes: now, itemIds: old })
  const quoteIds = [...ctx.quotes.values()].flat().map(q => q.id)
  const history = quoteIds.length ? await historyFor(tx, tenantId, quoteIds) : []
  return { ctx, history }
}

export async function recipeHistory(tx, tenantId, recipeId, { venueId = null, costs = false } = {}) {
  const [now, versions] = await Promise.all([loadRecipes(tx, tenantId), loadVersions(tx, tenantId)])
  const recipe = now.get(recipeId)
  if (!recipe) return null
  const own = versions.filter(v => v.recipe_id === recipeId)
  const shown = own.slice(-VERSION_KEEP)
  const { ctx, history } = await historyCtx(tx, tenantId, venueId, now, versions)
  const names = { items: new Map([...ctx.items].map(([id, i]) => [id, i.name])), recipes: new Map([...now].map(([id, r]) => [id, r.name])) }
  const out = shown.map((v, i) => {
    const prev = own[own.length - shown.length + i - 1]
    const mine = asRecipe(recipe, v.content)
    const changes = prev
      ? versionChanges(asRecipe(recipe, prev.content), mine, names).map(c => c.text)
      : [v.seeded ? 'As it was when recipe history started' : 'Made']
    // Then: every recipe as it was at this version's moment, at that moment's prices.
    const at = v.valid_from
    const thenRecipes = recipesAt(now, versions, at).recipes
    const thenCtx = { ...ctx, recipes: thenRecipes, quotes: quotesAt(ctx, history, at).quotes, _memo: new Map() }
    // This version's lines at today's prices (and today's prep recipes): its own object, never the stored one.
    const today = recipeCost(mine, { ...ctx, _memo: new Map() })
    // The current version's cost then is today's: it is still in use.
    const t = i === shown.length - 1 ? today : recipeCost(thenRecipes.get(recipeId) || mine, thenCtx)
    return {
      valid_from: v.valid_from, seeded: v.seeded, current: i === shown.length - 1,
      changes, lines: mine.lines.length, coverage_then: t.coverage, unit: today.unit,
      ...(costs ? { cost_then: t.cost, per_unit_then: t.per_unit, cost_today_prices: today.cost, per_unit_today_prices: today.per_unit } : {}),
    }
  }).reverse()
  return { versions: out, more: own.length > shown.length, costs_shown: costs }
}

export async function costsAt(tx, tenantId, venueId, ats, { strict = false } = {}) {
  const [now, versions] = await Promise.all([loadRecipes(tx, tenantId), loadVersions(tx, tenantId)])
  const { ctx, history } = await historyCtx(tx, tenantId, venueId, now, versions)
  return (Array.isArray(ats) ? ats : [ats]).map(at => {
    const then = recipesAt(now, versions, at, { strict })
    const thenCtx = { ...ctx, recipes: then.recipes, quotes: quotesAt(ctx, history, at, strict).quotes, _memo: new Map() }
    const rows = [...then.recipes.values()].map(r => ({ recipe: r, cost: recipeCost(r, thenCtx) }))
    return { at, rows, unknown: then.unknown, added: then.added }
  })
}

/** The moment a trading day ends at a venue (the next day's midnight in its time zone), for strict readings. */
export async function dayEnd(tx, tenantId, venueId, day) {
  const [v] = venueId ? await tx`SELECT timezone FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}` : []
  const next = new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)
  return zonedToUtc(next, '00:00', v?.timezone || 'Europe/London')
}

/** Today at a venue (its time zone), YYYY-MM-DD. */
export async function venueToday(tx, tenantId, venueId, now = new Date()) {
  const [v] = venueId ? await tx`SELECT timezone FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}` : []
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: v?.timezone || 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  } catch {
    return now.toISOString().slice(0, 10)
  }
}
