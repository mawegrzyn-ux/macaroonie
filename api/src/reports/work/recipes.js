// src/reports/work/recipes.js
//
// What each recipe costs at each venue, worked out in code for a report run
// (inventory phase 1), merged into WORKS in work/index.js: one row per recipe
// per venue of the report (every venue when it names none), by the Recipes
// page's own rule (loadCosting() in services/costingSvc.js, recipeCost() in
// shared/costing.js) at the venue's standard supplier prices. Money is in
// pounds, before VAT; the catalogue keeps it behind Costing view.
//
// Dish margins (phase 2): one row per live menu dish at each venue (of its
// menu's venues) and each active order type, by the Menu margins page's own
// rule (menuMargins() in shared/costing.js on loadDishCosting()'s ctx): the
// menu price and the price net of VAT in pence, the cost in pounds, GP in
// pence, cost % and its band against the targets.
//
// Not by period: a cost is today's prices. A report's venues narrow the rows.
//
// Recipe coverage (phase 3): one row per dish sold on a trading day at a
// venue (and revenue stream, order type, channel) in the report's period
// (the last 30 days when it has none), from the Recipes page's own reading
// (loadSold() in services/recipeCoverageSvc.js: till, kiosk, online and
// imported sales, test till sales left out) and judged by its rule
// (salesCoverage() in shared/costing.js): costed or not, and why, at
// today's recipes and prices.
//
// Recipe costs on past days (recipe history, migration 379): one row per
// recipe at each venue at the end of each day the report names (each
// range's first and last day, today when it has none), the recipe as it was
// then (recipe_versions) at that day's standard prices (the price history),
// by costsAt() in services/recipeHistorySvc.js.
//
// Menu engineering (phase 7a): one row per dish sold in each menu section
// over the report's period (the last 28 days to yesterday when it has none;
// a comparison period is left out), the report's venues together, by the
// Engineering tab's own rule (engineer() in shared/engineering.js over
// dish_cost_days, read by services/menuEngineeringSvc.js): its class, units,
// share, GP per unit against the section's average, total GP and cost %.

// Allergen checks by venue and Allergens unknown by venue (inventory.allergen-reports, 23 Dec
// 2026): each food dish and meal deal on the menus' drafts at each venue it is sold at, its check
// worked out now at that venue's scopes only (checkRows() with perVenue in
// services/allergenCheckSvc.js, the Allergens tab's own rule, never stored by a report), with the
// dish's stored decision; and one row for each gap there (an ingredient whose allergens aren't
// known, a dish with no recipe, a typed-in deal choice...), from the check's own gaps.

import { loadRecipes, loadCosting } from '../../services/costingSvc.js'
import { recipeCost } from '../../../../shared/costing.js'

// A check at one venue on its own: its differences, its gaps and what the list says of it there.
const venueState = (status, c) => (!c.checkable ? 'not_checkable' : status && (c.differences.length || status === 'accepted') ? status : c.differences.length ? 'open' : c.complete ? 'agree' : 'incomplete')

/** checkRows() at each venue (perVenue), not stored, the venues of the report only. */
async function allergenVenueRows(tx, tenantId, venueIds) {
  const { checkRows } = await import('../../services/allergenCheckSvc.js')
  const { rows, bundle } = await checkRows(tx, tenantId, { store: false, perVenue: true })
  const want = venueIds ? new Set(venueIds) : null
  const out = []
  for (const r of rows) {
    for (const v of r.venues || []) {
      if (want && !want.has(v.venue_id)) continue
      out.push({ r, venue_id: v.venue_id, c: v.check })
    }
  }
  return { out, bundle }
}

export const RECIPE_WORKS = {
  recipe_costs: {
    columns: [
      ['tenant_id', 'uuid'], ['id', 'text'], ['venue_id', 'uuid'], ['recipe_id', 'uuid'],
      ['name', 'text'], ['kind', 'text'], ['category', 'text'], ['status', 'text'], ['active', 'boolean'],
      ['cost', 'numeric'], ['per_unit', 'numeric'], ['unit', 'text'], ['makes', 'numeric'],
      ['coverage', 'text'], ['gaps', 'int'], ['lines', 'int'], ['costed_lines', 'int'],
    ],
    async fill(tx, { tenantId, venueIds }) {
      const venues = venueIds || (await tx`SELECT id FROM venues WHERE tenant_id = ${tenantId} ORDER BY created_at`).map(v => v.id)
      const recipes = await loadRecipes(tx, tenantId)
      if (!recipes.size) return []
      const rows = []
      for (const venueId of venues) {
        const ctx = await loadCosting(tx, tenantId, venueId, { recipes, only: true })
        for (const r of recipes.values()) {
          const c = recipeCost(r, ctx)
          rows.push({
            tenant_id: tenantId, id: r.id + '|' + venueId, venue_id: venueId, recipe_id: r.id,
            name: r.name, kind: r.kind, category: r.category, status: r.status, active: r.is_active,
            cost: c.cost, per_unit: c.per_unit, unit: c.unit, makes: c.makes,
            coverage: c.coverage, gaps: c.gaps.length, lines: c.lines.length, costed_lines: c.lines.filter(l => l.cost != null).length,
          })
        }
      }
      return rows
    },
  },

  // Recipe history (migration 379): every recipe at each venue as it was at the end of each day the
  // report names (each range's first and last day; today when it has none), at that day's prices.
  recipe_cost_history: {
    columns: [
      ['tenant_id', 'uuid'], ['id', 'text'], ['venue_id', 'uuid'], ['recipe_id', 'uuid'], ['date', 'date'],
      ['name', 'text'], ['kind', 'text'], ['status', 'text'], ['active', 'boolean'],
      ['cost', 'numeric'], ['per_unit', 'numeric'], ['unit', 'text'], ['makes', 'numeric'],
      ['coverage', 'text'], ['gaps', 'int'], ['lines', 'int'], ['known', 'boolean'],
    ],
    async fill(tx, { tenantId, venueIds, ranges }) {
      const { costsAt, dayEnd, venueToday } = await import('../../services/recipeHistorySvc.js')
      const venues = venueIds || (await tx`SELECT id FROM venues WHERE tenant_id = ${tenantId} ORDER BY created_at`).map(v => v.id)
      const rows = []
      for (const venueId of venues) {
        // The venue's own today (its time zone), not the server's: a day after it hasn't ended.
        const today = await venueToday(tx, tenantId, venueId)
        const days = ranges?.length ? [...new Set(ranges.flatMap(r => [r.from, r.to]))].filter(d => d <= today).sort() : [today]
        const ats = []
        for (const d of days) ats.push(await dayEnd(tx, tenantId, venueId, d))
        const sets = await costsAt(tx, tenantId, venueId, ats, { strict: true })
        sets.forEach((set, i) => {
          for (const { recipe: r, cost: c } of set.rows) {
            rows.push({
              tenant_id: tenantId, id: [r.id, venueId, days[i]].join('|'), venue_id: venueId, recipe_id: r.id, date: days[i],
              name: r.name, kind: r.kind, status: r.status, active: r.is_active,
              cost: c.cost, per_unit: c.per_unit, unit: c.unit, makes: c.makes,
              coverage: c.coverage, gaps: c.gaps.length, lines: c.lines.length, known: !set.unknown.includes(r.id),
            })
          }
        })
      }
      return rows
    },
  },

  recipe_coverage: {
    columns: [
      ['tenant_id', 'uuid'], ['id', 'text'], ['venue_id', 'uuid'], ['date', 'date'], ['dish_id', 'uuid'],
      ['dish', 'text'], ['menu', 'text'], ['channel', 'text'], ['where_sold', 'text'],
      ['sales_pence', 'bigint'], ['qty', 'numeric'], ['state', 'text'], ['costed', 'boolean'],
      ['fix_kind', 'text'], ['why', 'text'], ['recipe', 'text'],
    ],
    async fill(tx, { tenantId, venueIds, ranges }) {
      // Loaded when a run asks for it: the sales and menu loaders reach other areas' files.
      const { loadSold, coverageCtx, lastDays } = await import('../../services/recipeCoverageSvc.js')
      const { salesCoverage, LEFT_OUT_WHY } = await import('../../../../shared/costing.js')
      const span = ranges?.length
        ? { from: ranges.map(r => r.from).sort()[0], to: ranges.map(r => r.to).sort().at(-1) }
        : await lastDays(tx)
      const rows = await loadSold(tx, tenantId, { venueIds, from: span.from, to: span.to, byDay: true })
      if (!rows.length) return []
      const { ctxFor } = await coverageCtx(tx, tenantId)
      const judged = []
      salesCoverage(rows, ctxFor, { judged })
      return judged.map(({ row: r, state: st }, i) => ({
        tenant_id: tenantId, id: [r.day, r.venue_id, r.dish_id || r.name, r.revenue_stream_id, r.order_type_id, r.channel, i].join('|'),
        venue_id: r.venue_id, date: r.day, dish_id: r.dish_id, dish: st.dish?.name || r.name, menu: st.dish?.menu ?? null,
        channel: r.channel, where_sold: st.where, sales_pence: r.sales_pence, qty: r.qty, state: st.state, costed: st.state === 'costed',
        fix_kind: st.fixes[0]?.kind ?? null,
        why: st.state === 'left_out' ? LEFT_OUT_WHY[st.reason] : st.fixes.map(f => f.text).join(' ') || null,
        recipe: st.recipe?.name ?? null,
      }))
    },
  },

  menu_engineering: {
    columns: [
      ['tenant_id', 'uuid'], ['id', 'text'], ['date', 'date'], ['venue_id', 'uuid'], ['menu_id', 'uuid'], ['section_id', 'uuid'], ['dish_id', 'uuid'],
      ['dish', 'text'], ['section', 'text'], ['menu', 'text'], ['kind', 'text'], ['class', 'text'], ['popular', 'boolean'], ['profitable', 'boolean'],
      ['units', 'numeric'], ['share_pct', 'numeric'], ['popular_pct', 'numeric'], ['costed_units', 'numeric'], ['uncosted_units', 'numeric'],
      ['net_pence', 'bigint'], ['cost_pence', 'bigint'], ['gp_pence', 'bigint'], ['gp_per_unit_pence', 'numeric'], ['avg_gp_per_unit_pence', 'numeric'],
      ['cost_pct', 'numeric'], ['suggestion', 'text'],
    ],
    async fill(tx, { tenantId, venueIds, ranges, periods }) {
      // Loaded when a run asks for it: the reading of usage from sales sits with the recipes area's services.
      const { engineeringFor } = await import('../../services/menuEngineeringSvc.js')
      const { classWords } = await import('../../../../shared/engineering.js')
      const [last] = await tx`SELECT (current_date - 28)::text AS from, (current_date - 1)::text AS to`
      // One figure over the period as asked (periods): the ranges a weekly report widens by up to six days
      // would engineer days past it and date every row after it, where the period's filter drops them.
      const asked = periods !== undefined ? periods : ranges
      const span = asked?.length ? asked[0] : last
      // inventory.engineering-more: each venue engineered on its own (its own sales, its own sections' averages).
      // Every venue with sales in the span, switched off since or not (review fix).
      const venues = venueIds
        ? (await tx`SELECT id FROM venues WHERE tenant_id = ${tenantId} AND id = ANY(${venueIds}::uuid[]) ORDER BY created_at`)
        : (await tx`SELECT DISTINCT venue_id AS id FROM dish_cost_days WHERE tenant_id = ${tenantId} AND day BETWEEN ${span.from}::date AND ${span.to}::date`)
      const rows = []
      for (const { id: venueId } of venues) {
       const e = await engineeringFor(tx, tenantId, { venueIds: [venueId], from: span.from, to: span.to })
       for (const s of e.sections) {
        for (const d of s.dishes) {
          rows.push({
            tenant_id: tenantId, id: venueId + '|' + s.section_id + '|' + d.dish_id, date: span.to, venue_id: venueId, menu_id: s.menu_id, section_id: s.section_id, dish_id: d.dish_id,
            dish: d.name, section: s.section, menu: s.menu, kind: d.kind || 'dish', class: d.class || 'not_costed', popular: !!d.popular, profitable: d.profitable === true,
            units: d.units, share_pct: d.share_pct, popular_pct: s.popular_pct, costed_units: d.costed_units, uncosted_units: d.uncosted_units,
            net_pence: d.net_pence, cost_pence: d.cost_pence, gp_pence: d.gp_pence, gp_per_unit_pence: d.gp_per_unit_pence,
            avg_gp_per_unit_pence: s.avg_gp_per_unit_pence, cost_pct: d.cost_pct, suggestion: classWords(d.class).suggestion,
          })
        }
       }
      }
      return rows
    },
  },

  dish_margins: {
    columns: [
      ['tenant_id', 'uuid'], ['id', 'text'], ['venue_id', 'uuid'], ['menu_id', 'uuid'], ['dish_id', 'uuid'], ['order_type_id', 'uuid'],
      ['dish', 'text'], ['menu', 'text'], ['section', 'text'], ['kind', 'text'], ['order_type', 'text'],
      ['recipe', 'text'], ['why', 'text'], ['has_recipe', 'boolean'],
      ['price_pence', 'int'], ['net_pence', 'int'], ['vat_rate', 'numeric'],
      ['cost', 'numeric'], ['cost_low', 'numeric'], ['cost_high', 'numeric'], ['gp_pence', 'int'], ['cost_pct', 'numeric'],
      ['band', 'text'], ['target_pct', 'numeric'], ['coverage', 'text'], ['gaps', 'int'],
      // inventory.margins-basis-more: the same dish at what was paid there (last paid, average paid).
      ['cost_last', 'numeric'], ['gp_last_pence', 'int'], ['cost_pct_last', 'numeric'],
      ['cost_average', 'numeric'], ['gp_average_pence', 'int'], ['cost_pct_average', 'numeric'],
    ],
    async fill(tx, { tenantId, venueIds }) {
      // Loaded when a run asks for it: the menu and dish loaders reach the menus' own files.
      const { loadDishCosting, loadCostingSettings, menusFor } = await import('../../services/dishCostSvc.js')
      const { loadTaxRates } = await import('../../services/taxSvc.js')
      const { menuMargins } = await import('../../../../shared/costing.js')
      const venues = venueIds
        ? (await tx`SELECT id FROM venues WHERE tenant_id = ${tenantId} AND id = ANY(${venueIds}::uuid[]) ORDER BY created_at`)
        : (await tx`SELECT id FROM venues WHERE tenant_id = ${tenantId} AND is_active ORDER BY created_at`)
      const menus = await menusFor(tx, tenantId, 'live')
      if (!venues.length || !menus.length) return []
      const [types, rates, settings, recipes] = await Promise.all([
        tx`SELECT id, name FROM order_types WHERE tenant_id = ${tenantId} AND is_active ORDER BY sort_order, name`,
        loadTaxRates(tx, tenantId), loadCostingSettings(tx, tenantId), loadRecipes(tx, tenantId),
      ])
      const rows = []
      for (const { id: venueId } of venues) {
        // One ctx (at a venue it holds what was paid there too), looked at on each basis.
        const ctx = await loadDishCosting(tx, tenantId, venueId, { recipes })
        const on = basis => ({ ...ctx, basis, _memo: new Map() })
        const last = on('last')
        const average = on('average')
        for (const menu of menus.filter(m => !m.venue_id || m.venue_id === venueId)) {
          for (const t of types) {
            const scope = { venue_id: venueId, revenue_stream_id: null, order_type_id: t.id }
            const paid = c => new Map(menuMargins(menu, scope, c, { rates, settings, withOptions: false }).map(r => [r.dish_id, r]))
            const [byLast, byAverage] = [paid(last), paid(average)]
            const pctOf = r => (!r ? null : r.kind === 'deal' ? r.cost_pct_max : r.cost_pct)
            for (const r of menuMargins(menu, scope, ctx, { rates, settings, withOptions: false })) {
              const l = byLast.get(r.dish_id)
              const a = byAverage.get(r.dish_id)
              rows.push({
                cost_last: l?.cost ?? null, gp_last_pence: l?.gp_pence ?? null, cost_pct_last: pctOf(l),
                cost_average: a?.cost ?? null, gp_average_pence: a?.gp_pence ?? null, cost_pct_average: pctOf(a),
                tenant_id: tenantId, id: [r.dish_id, venueId, t.id].join('|'), venue_id: venueId, menu_id: menu.id, dish_id: r.dish_id,
                order_type_id: t.id, dish: r.name, menu: menu.name, section: r.section, kind: r.kind, order_type: t.name,
                recipe: r.recipe?.name ?? null, why: r.why, has_recipe: !!r.recipe,
                price_pence: r.price_pence, net_pence: r.net_pence, vat_rate: r.vat_rate,
                cost: r.cost, cost_low: r.cost_min ?? null, cost_high: r.cost_max ?? null,
                gp_pence: r.gp_pence ?? null, cost_pct: r.kind === 'deal' ? r.cost_pct_max : r.cost_pct,
                band: r.band, target_pct: r.thresholds.target_pct, coverage: r.coverage, gaps: r.gaps.length,
              })
            }
          }
        }
      }
      return rows
    },
  },
}

// inventory.allergen-reports (23 Dec 2026): the allergen check by venue, from the check's own rule.
export const ALLERGEN_WORKS = {
  allergen_venues: {
    columns: [
      ['tenant_id', 'uuid'], ['id', 'text'], ['venue_id', 'uuid'], ['dish_id', 'uuid'], ['menu_id', 'uuid'],
      ['dish', 'text'], ['menu', 'text'], ['section', 'text'], ['kind', 'text'], ['state', 'text'], ['status', 'text'],
      ['differences', 'int'], ['what_differs', 'text'], ['allergens', 'text'], ['suggested', 'text'], ['declared', 'text'],
      ['gaps', 'int'], ['unknown', 'text'], ['complete', 'boolean'], ['recipe', 'text'], ['decided_by', 'text'], ['note', 'text'],
    ],
    async fill(tx, { tenantId, venueIds }) {
      const { ALLERGEN_LABELS, ALLERGEN_KEYS, levelWords } = await import('../../../../shared/allergenCheck.js')
      const words = levels => ALLERGEN_KEYS.filter(k => levels?.[k]).map(k => ALLERGEN_LABELS[k] + (levels[k] === 'contains' ? '' : ' (' + levelWords(levels[k]) + ')')).join(', ') || null
      const { out } = await allergenVenueRows(tx, tenantId, venueIds)
      return out.map(({ r, venue_id, c }) => ({
        tenant_id: tenantId, id: r.dish_id + '|' + venue_id, venue_id, dish_id: r.dish_id, menu_id: r.menu_id,
        dish: r.dish, menu: r.menu, section: r.section, kind: r.kind, state: venueState(r.status, c), status: r.status,
        differences: c.checkable ? c.differences.length : 0,
        what_differs: c.checkable ? c.differences.map(d => d.text).join('; ') || null : null,
        allergens: c.checkable ? c.differences.map(d => d.label).join(', ') || null : null,
        suggested: c.checkable ? words(c.suggested) : null, declared: words(c.declared),
        gaps: c.gaps.length, unknown: c.gaps.slice(0, 10).map(g => g.text).join('; ') || null, complete: c.complete,
        recipe: [...new Set(c.groups.map(g => g.recipe ? (g.recipe.deal ? 'Its dishes' : g.recipe.name) : null).filter(Boolean))].join(', ') || null,
        decided_by: r.decided_by ?? null, note: r.note ?? null,
      }))
    },
  },

  allergen_gaps: {
    columns: [
      ['tenant_id', 'uuid'], ['id', 'text'], ['venue_id', 'uuid'], ['dish_id', 'uuid'], ['dish', 'text'], ['menu', 'text'],
      ['reason', 'text'], ['item_id', 'uuid'], ['item', 'text'], ['supplier', 'text'], ['product', 'text'], ['what', 'text'], ['fix', 'text'],
    ],
    async fill(tx, { tenantId, venueIds }) {
      const { out } = await allergenVenueRows(tx, tenantId, venueIds)
      const rows = []
      for (const { r, venue_id, c } of out) {
        c.gaps.forEach((g, i) => rows.push({
          tenant_id: tenantId, id: [r.dish_id, venue_id, i].join('|'), venue_id, dish_id: r.dish_id, dish: r.dish, menu: r.menu,
          reason: g.reason, item_id: g.item_id ?? null, item: g.item ?? null, supplier: g.supplier ?? null, product: g.product ?? null,
          what: g.text, fix: g.fix ?? null,
        }))
      }
      return rows
    },
  },
}
