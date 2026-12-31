// src/routes/menuMargins.js
//
// Menu margins (inventory phase 2; docs/INVENTORY.md 8.2), mounted at
// /api/menu-margins, for the Menu margins page and Pepper's menu_margins.
// Every dish of a menu at a venue, an optional revenue stream of it and an
// order type: its price there (the menu's: a dish has one price, and only its
// VAT changes with where and how it is sold), net of VAT (taxFor()), its cost
// (dishCost(): the recipe the links pick there, times its portions), GP and
// cost %, banded against the group's targets; priced options with their own
// margin, meal deals with the range their picks give. Worked out by
// menuMargins() in shared/costing.js on every read: nothing is stored.
//
//   GET  /            ?menu_id &venue_id &revenue_stream_id &order_type_id
//                     &version (live, the default: what is sold; draft: the
//                     menu as it is being edited)   the choices, and with a
//                     menu its rows, uncosted dishes first in `uncosted`
//   GET  /sold        ?venue_id &from &to (days, up to SOLD_MAX_DAYS; the last 7 up to
//                     yesterday when left out)   what sold, by dish and section: units,
//                     sales, net, theoretical cost, GP and cost % (soldMargins() over
//                     dish_cost_days, inventory phase 5: usage from sales)
//   GET  /engineering ?venue_id &from &to (days, up to SOLD_MAX_DAYS; the last 28 up to
//                     yesterday when left out, or &days up to yesterday) &menu_id (that
//                     menu's sections only)
//                     menu engineering from what sold (inventory phase 7a): each
//                     section's dishes as stars, plough-horses, puzzles and dogs by
//                     Kasavana and Smith (engineer() in shared/engineering.js over
//                     dish_cost_days), with GP per unit, total GP and cost %
//   GET  /settings    the target and limit cost %, with sections' own
//   PUT  /settings    { target_pct, limit_pct, dishes (a dish's own, wave 5), alerts_basis (the prices
//                     the price alerts follow: standard, last or average; wave 5), sections: [{ section_id,
//                     target_pct, limit_pct }] } the whole of it (rule 13)
//
// Reading needs Costing view (a cost tells what suppliers charge); the
// targets need Costing manage. The Sold tab's sales, net, GP, cost % and band
// need till reports view as well (pos_reports: sales are the till's figures). Ids are the group's (rule 4): the menu, the
// venue, the stream (its venue's), the order type, the sections.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission, permissionLevels } from '../middleware/auth.js'
import { permissionAtLeast } from '../config/modules.js'
import { httpError } from '../middleware/error.js'
import { loadMenuVersion } from '../services/menuReleases.js'
import { loadDishCosting, loadScopes, loadCostingSettings, dishIdsOnMenus } from '../services/dishCostSvc.js'
import { loadTaxRates } from '../services/taxSvc.js'
import { menuMargins, thresholdProblem, scopeText, soldMargins, pickMix, BASIS_KEYS, COVERAGE_DAYS, DEFAULT_TARGET_PCT, DEFAULT_LIMIT_PCT } from '../../../shared/costing.js'
import { isDrinkSection, looksLikeDrinks } from '../../../shared/drinks.js'
import { markUsageDirty } from '../services/stockUsageSvc.js'
import { loadPickMix } from '../services/recipeCoverageSvc.js'
import { resolveItemTypes } from '../../../shared/catalogue.js'
import { CLASSES } from '../../../shared/engineering.js'
import { engineeringFor } from '../services/menuEngineeringSvc.js'
import { leaveTrainingOut, leftOutWords } from '../services/training.js'
import { ALERT_BASES, ALERT_BASIS_KEYS } from '../../../shared/priceCreep.js'

const uuid = z.string().uuid()
const Query = z.object({
  menu_id: uuid.optional(), venue_id: uuid.optional(), revenue_stream_id: uuid.optional(), order_type_id: uuid.optional(),
  version: z.enum(['live', 'draft']).optional(),
  // inventory.margins-paid-basis: standard (today's supplier prices), last paid or the weighted average paid.
  basis: z.enum(BASIS_KEYS).optional(),
})
// The Sold tab (inventory phase 5): what sold at a venue (or every venue) on some days, from usage from sales.
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const SoldQuery = z.object({ venue_id: uuid.optional(), from: Day.optional(), to: Day.optional() })
export const SOLD_MAX_DAYS = 93
// Menu engineering (inventory phase 7a): the same days, a menu's sections only when one is named.
const EngineeringQuery = SoldQuery.extend({ menu_id: uuid.optional(), days: z.coerce.number().int().min(1).max(93).optional() })
export const ENGINEERING_DAYS = 28
// What the Sold tab leaves out without till reports view: the sales and what is worked out from them.
export const SALES_FIELDS = ['sales_pence', 'net_pence', 'costed_net_pence', 'costed_share_pct', 'gp_pence', 'cost_pct', 'gp_pct', 'band']
const Pct = z.number().gt(0).lt(100)
// Every section shown, ticked as a drink or not (the whole list: rule 13).
export const DrinksBody = z.object({ sections: z.array(z.object({ section_id: uuid, drink: z.boolean() }).strict()).max(2000) }).strict()
export const SettingsBody = z.object({
  target_pct: Pct,
  limit_pct:  Pct,
  sections:   z.array(z.object({ section_id: uuid, target_pct: Pct, limit_pct: Pct }).strict()).max(500),
  // inventory.margins-charges-targets: a dish's own (plain menu_items ids, the dish on a menu's draft or live).
  dishes:     z.array(z.object({ dish_id: uuid, target_pct: Pct, limit_pct: Pct }).strict()).max(1000),
  // inventory.alerts-basis-decision: the prices the price alerts, the sweep and Today follow.
  alerts_basis: z.enum(ALERT_BASIS_KEYS),
}).strict()

/** Draft dishes by id with their menu's name: Map id -> { name, menu }. */
async function dishNames(tx, tenantId, ids) {
  if (!ids.length) return new Map()
  const rows = await tx`
    SELECT i.id, i.name, m.name AS menu FROM menu_items i
      JOIN menu_sections s ON s.id = i.section_id AND s.tenant_id = i.tenant_id
      JOIN menus m ON m.id = s.menu_id AND m.tenant_id = s.tenant_id
     WHERE i.tenant_id = ${tenantId} AND i.id = ANY(${ids}::uuid[])`
  return new Map(rows.map(r => [r.id, { name: r.name, menu: r.menu }]))
}

const canView = requirePermission('costing', 'view')

/** The days a Sold or Engineering read covers: the query's, else the last `days` up to yesterday; refused past SOLD_MAX_DAYS. */
export async function soldDays(tx, q, days = 7) {
  const [range] = await tx`SELECT (current_date - ${days}::int)::text AS from, (current_date - 1)::text AS to`
  const from = q.from || range.from
  const to = q.to || range.to
  if (from > to) throw httpError(422, 'The first day is after the last', { code: 'range' })
  if ((Date.parse(to) - Date.parse(from)) / 86400000 + 1 > SOLD_MAX_DAYS) throw httpError(422, 'Show up to ' + SOLD_MAX_DAYS + ' days at a time', { code: 'range' })
  return { from, to }
}

const canManage = requirePermission('costing', 'manage')
const who = req => req.user?.email ?? req.user?.sub ?? null

/** The choices the page offers: menus, venues with their streams, order types. */
async function choices(tx, tenantId, scopes) {
  const menus = await tx`
    SELECT m.id, m.name, m.venue_id, EXISTS (SELECT 1 FROM menu_releases r WHERE r.menu_id = m.id AND r.tenant_id = m.tenant_id AND r.cancelled_at IS NULL AND r.goes_live_at <= now()) AS live
      FROM menus m WHERE m.tenant_id = ${tenantId} ORDER BY m.sort_order, m.name`
  return {
    menus,
    venues: scopes.venues.filter(v => v.is_active).map(v => ({
      id: v.id, name: v.name,
      streams: scopes.streams.filter(s => s.venue_id === v.id && s.is_active).map(s => ({ id: s.id, name: s.name })),
    })),
    order_types: scopes.types.filter(t => t.is_active).map(t => ({ id: t.id, name: t.name })),
  }
}

export default async function menuMarginRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/', { preHandler: canView }, async req => {
    const q = Query.parse(req.query || {})
    return withTenant(req.tenantId, async tx => {
      const scopes = await loadScopes(tx, req.tenantId)
      const offered = await choices(tx, req.tenantId, scopes)
      const settings = await loadCostingSettings(tx, req.tenantId)
      // A dish's own target names its dish (the Cost targets card lists those of other menus too).
      const named = await dishNames(tx, req.tenantId, settings.dishes.map(d => d.dish_id))
      const out = { choices: offered, settings: { ...settings, dishes: settings.dishes.map(d => ({ ...d, name: named.get(d.dish_id)?.name ?? null, menu: named.get(d.dish_id)?.menu ?? null })) } }
      if (!q.menu_id) return out
      if (!offered.menus.some(m => m.id === q.menu_id)) throw httpError(404, 'Menu not found')
      const venue = q.venue_id ? scopes.venues.find(v => v.id === q.venue_id) : null
      if (q.venue_id && !venue) throw httpError(404, 'Venue not found')
      const stream = q.revenue_stream_id ? scopes.streams.find(s => s.id === q.revenue_stream_id) : null
      if (q.revenue_stream_id && !stream) throw httpError(404, 'Revenue stream not found')
      if (stream && venue && stream.venue_id !== venue.id) throw httpError(422, stream.name + ' is another venue\'s revenue stream', { code: 'stream_venue' })
      if (q.order_type_id && !scopes.types.some(t => t.id === q.order_type_id)) throw httpError(404, 'Order type not found')
      const version = q.version || 'live'
      const loaded = await loadMenuVersion(tx, q.menu_id, req.tenantId, { version })
      if (!loaded) {
        return { ...out, menu: { id: q.menu_id, version, missing: true }, rows: [], uncosted: [], message: 'This menu has nothing live yet: publish it, or look at the draft.' }
      }
      const menu = resolveItemTypes(loaded)
      const scope = { venue_id: stream?.venue_id || venue?.id || null, revenue_stream_id: stream?.id || null, order_type_id: q.order_type_id || null }
      const basis = q.basis || 'standard'
      const [ctx, rates] = await Promise.all([loadDishCosting(tx, req.tenantId, scope.venue_id, { menus: [], basis, only: true }), loadTaxRates(tx, req.tenantId)])
      // A meal deal's typical cost (inventory.margins-deal-typical): at the picks guests made most over the
      // last COVERAGE_DAYS days (pickMix()), else each step's first.
      const dealIds = (menu.sections || []).flatMap(s => (s.items || []).filter(i => i.kind === 'combo').map(i => i.id))
      if (dealIds.length) {
        const [range] = await tx`SELECT (current_date - ${COVERAGE_DAYS}::int)::text AS from, (current_date - 1)::text AS to`
        // The picks at the venue looked at (every venue's when none): inventory.margins-basis-more.
        ctx.pickMix = pickMix(await loadPickMix(tx, req.tenantId, dealIds, { from: range.from, to: range.to, venueIds: scope.venue_id ? [scope.venue_id] : null }))
      }
      const rows = menuMargins(menu, scope, ctx, { rates, settings })
      const uncosted = rows.filter(r => r.coverage === 'none').map(r => ({ dish_id: r.dish_id, name: r.name, section: r.section, kind: r.kind, fix: r.gaps[0]?.fix ?? null, text: r.gaps[0]?.text ?? null, goods_item: r.goods_item }))
      return {
        ...out,
        menu: { id: menu.id, name: menu.name, version, venue_id: menu.venue_id ?? null, release_goes_live_at: menu.release_goes_live_at ?? null },
        scope, where: scopeText(scope, ctx.names), basis,
        sections: (menu.sections || []).map(s => ({ id: s.id, title: s.title })),
        rows, uncosted,
        counts: {
          dishes: rows.length, costed: rows.filter(r => r.coverage === 'full').length, partial: rows.filter(r => r.coverage === 'partial').length,
          uncosted: uncosted.length, over: rows.filter(r => r.band === 'over').length, watch: rows.filter(r => r.band === 'watch').length,
        },
      }
    })
  })

  // What sold, with its theoretical cost (inventory phase 5): dish_cost_days summed by soldMargins().
  app.get('/sold', { preHandler: [canView, leaveTrainingOut] }, async req => {
    const q = SoldQuery.parse(req.query || {})
    // Sales are the till's figures: in pounds (and so GP, cost % and the band against the targets) only with till
    // reports view, as Recipes' coverage and the report subject Dish sales; Costing view alone sees units and costs.
    const lv = await permissionLevels(req, ['pos_reports'])
    const sales = permissionAtLeast(lv.pos_reports, 'view')
    return withTenant(req.tenantId, async tx => {
      if (q.venue_id) {
        const [v] = await tx`SELECT id FROM venues WHERE id = ${q.venue_id} AND tenant_id = ${req.tenantId}`
        if (!v) throw httpError(404, 'Venue not found')
      }
      const { from, to } = await soldDays(tx, q, 7)
      const [rows, settings, [run]] = await Promise.all([
        tx`
          SELECT d.dish_id, d.name, d.section_id, d.section, d.left_out, d.order_type_id, d.revenue_stream_id, ot.name AS order_type,
                 rs.name || (CASE WHEN ${!q.venue_id} THEN ' (' || v.name || ')' ELSE '' END) AS revenue_stream,
                 (d.cost IS NULL) AS no_cost, (d.uncosted_qty = 0) AS whole, sum(d.qty)::float8 AS qty, sum(d.sales_pence)::bigint AS sales_pence,
                 sum(d.net_pence)::bigint AS net_pence, sum(d.cost)::float8 AS cost, sum(d.uncosted_qty)::float8 AS uncosted_qty,
                 sum(d.typical_qty)::float8 AS typical_qty
            FROM dish_cost_days d
            LEFT JOIN order_types ot ON ot.id = d.order_type_id AND ot.tenant_id = d.tenant_id
            LEFT JOIN pos_revenue_streams rs ON rs.id = d.revenue_stream_id AND rs.tenant_id = d.tenant_id
            LEFT JOIN venues v ON v.id = d.venue_id AND v.tenant_id = d.tenant_id
           -- What the kitchen made again wasn't sold: it is in usage and the week's food cost, never a dish's margin.
           WHERE d.tenant_id = ${req.tenantId} AND d.day BETWEEN ${from}::date AND ${to}::date AND d.channel <> 'remake'
             ${q.venue_id ? tx`AND d.venue_id = ${q.venue_id}` : tx``}
           -- Rows costed whole, in part and not at all are summed apart: costedPart() reads each sum as one row.
           GROUP BY d.dish_id, d.name, d.section_id, d.section, d.left_out, d.order_type_id, d.revenue_stream_id, 8, 9, 10, 11`,
        loadCostingSettings(tx, req.tenantId),
        tx`SELECT max(computed_at) AS at FROM stock_usage_marks WHERE tenant_id = ${req.tenantId} ${q.venue_id ? tx`AND venue_id = ${q.venue_id}` : tx``}`,
      ])
      const sold = soldMargins(rows.map(r => ({ ...r, sales_pence: Number(r.sales_pence), net_pence: Number(r.net_pence) })), settings)
      const shown = row => (sales ? row : Object.fromEntries(Object.entries(row).filter(([k]) => !SALES_FIELDS.includes(k))))
      return {
        venue_id: q.venue_id || null, from, to, max_days: SOLD_MAX_DAYS, worked_out_at: run?.at ?? null, sees_sales: sales, training_note: leftOutWords(req.trainingLeftOut),
        dishes: sold.dishes.map(shown), sections: sold.sections.map(shown), order_types: sold.order_types.map(shown), streams: sold.streams.map(shown), total: shown(sold.total),
      }
    })
  })

  // Menu engineering (inventory phase 7a): each section's dishes by Kasavana and Smith, from what sold.
  app.get('/engineering', { preHandler: [canView, leaveTrainingOut] }, async req => {
    const q = EngineeringQuery.parse(req.query || {})
    // GP, net, cost % and the classes (worked out from GP) are the till's sales: till reports view too, as the Sold tab.
    const lv = await permissionLevels(req, ['pos_reports'])
    const sales = permissionAtLeast(lv.pos_reports, 'view')
    return withTenant(req.tenantId, async tx => {
      if (q.venue_id) {
        const [v] = await tx`SELECT id FROM venues WHERE id = ${q.venue_id} AND tenant_id = ${req.tenantId}`
        if (!v) throw httpError(404, 'Venue not found')
      }
      if (q.menu_id) {
        const [m] = await tx`SELECT id FROM menus WHERE id = ${q.menu_id} AND tenant_id = ${req.tenantId}`
        if (!m) throw httpError(404, 'Menu not found')
      }
      const { from, to } = await soldDays(tx, q, q.days || ENGINEERING_DAYS)
      const e = await engineeringFor(tx, req.tenantId, { venueIds: q.venue_id ? [q.venue_id] : null, from, to, menuId: q.menu_id || null, sales })
      return {
        venue_id: q.venue_id || null, menu_id: q.menu_id || null, from, to, max_days: SOLD_MAX_DAYS, sees_sales: sales, training_note: leftOutWords(req.trainingLeftOut),
        classes: CLASSES, ...e,
      }
    })
  })

  app.get('/settings', { preHandler: canView }, async req => withTenant(req.tenantId, async tx => {
    const settings = await loadCostingSettings(tx, req.tenantId)
    const ids = settings.sections.map(s => s.section_id)
    const names = ids.length ? await tx`
      SELECT s.id, s.title, m.name AS menu FROM menu_sections s JOIN menus m ON m.id = s.menu_id AND m.tenant_id = s.tenant_id
       WHERE s.tenant_id = ${req.tenantId} AND s.id = ANY(${ids}::uuid[])` : []
    const named = await dishNames(tx, req.tenantId, settings.dishes.map(d => d.dish_id))
    const dishOf = id => named.get(id)
    return {
      ...settings,
      sections: settings.sections.map(s => ({ ...s, ...(names.find(n => n.id === s.section_id) ? { title: names.find(n => n.id === s.section_id).title, menu: names.find(n => n.id === s.section_id).menu } : { title: null, menu: null }) })),
      dishes: settings.dishes.map(d => ({ ...d, name: dishOf(d.dish_id)?.name ?? null, menu: dishOf(d.dish_id)?.menu ?? null })),
      alert_bases: ALERT_BASES,
    }
  }))

  // Which menu sections are drinks (inventory.drink-cost, shared/drinks.js): what each one's name says, and
  // the group's own ticks, which only the ones that differ from it keep (costing_settings.drink_sections).
  const drinkList = async (tx, tenantId) => {
    const [rows, [saved]] = await Promise.all([
      tx`SELECT s.id AS section_id, s.title, m.id AS menu_id, m.name AS menu FROM menu_sections s JOIN menus m ON m.id = s.menu_id AND m.tenant_id = s.tenant_id
          WHERE s.tenant_id = ${tenantId} AND COALESCE(s.item_type, m.item_type, 'food') = 'food' ORDER BY m.sort_order, m.name, s.sort_order, s.title, s.id`,
      tx`SELECT drink_sections FROM costing_settings WHERE tenant_id = ${tenantId}`,
    ])
    return {
      saved: saved?.drink_sections || [],
      sections: rows.map(r => ({
        ...r, by_name: looksLikeDrinks(r.title, r.menu), drink: isDrinkSection({ id: r.section_id, title: r.title, menu: r.menu }, saved?.drink_sections),
      })),
    }
  }

  app.get('/drinks', { preHandler: canView }, async req => withTenant(req.tenantId, async tx => ({ sections: (await drinkList(tx, req.tenantId)).sections })))

  app.put('/drinks', { preHandler: canManage }, async req => {
    const b = DrinksBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const { sections, saved } = await drinkList(tx, req.tenantId)
      const of = new Map(sections.map(s => [s.section_id, s]))
      if (new Set(b.sections.map(s => s.section_id)).size !== b.sections.length) throw httpError(422, 'A section is listed twice', { code: 'drinks' })
      if (b.sections.some(s => !of.has(s.section_id))) throw httpError(404, 'Menu section not found')
      const own = b.sections.filter(s => s.drink !== of.get(s.section_id).by_name)
      await tx`
        INSERT INTO costing_settings (tenant_id, target_pct, limit_pct, drink_sections, updated_by, updated_at)
        VALUES (${req.tenantId}, ${DEFAULT_TARGET_PCT}, ${DEFAULT_LIMIT_PCT}, ${tx.json(own)}, ${who(req)}, now())
        ON CONFLICT (tenant_id) DO UPDATE SET drink_sections = EXCLUDED.drink_sections, updated_by = EXCLUDED.updated_by, updated_at = now()`
      // The open days are worked out again with it; a closed period keeps what it was closed with.
      const same = own.length === saved.length && own.every(o => saved.some(s => s.section_id === o.section_id && s.drink === o.drink))
      if (!same) await markUsageDirty(tx, req.tenantId)
      return { sections: (await drinkList(tx, req.tenantId)).sections }
    })
  })

  app.put('/settings', { preHandler: canManage }, async req => {
    const b = SettingsBody.parse(req.body || {})
    const problem = thresholdProblem(b) || b.sections.map(thresholdProblem).find(Boolean) || b.dishes.map(thresholdProblem).find(Boolean)
    if (problem) throw httpError(422, problem, { code: 'thresholds' })
    const ids = [...new Set(b.sections.map(s => s.section_id))]
    if (ids.length !== b.sections.length) throw httpError(422, 'A section is listed twice', { code: 'thresholds' })
    const dishIds = [...new Set(b.dishes.map(d => d.dish_id))]
    if (dishIds.length !== b.dishes.length) throw httpError(422, 'A dish is listed twice', { code: 'thresholds' })
    return withTenant(req.tenantId, async tx => {
      if (ids.length) {
        const found = await tx`SELECT id FROM menu_sections WHERE tenant_id = ${req.tenantId} AND id = ANY(${ids}::uuid[])`
        if (found.length !== ids.length) throw httpError(404, 'Menu section not found')
      }
      if (dishIds.length) {
        const on = await dishIdsOnMenus(tx, req.tenantId)
        if (dishIds.some(id => !on.has(id))) throw httpError(404, 'Dish not found')
      }
      await tx`
        INSERT INTO costing_settings (tenant_id, target_pct, limit_pct, sections, dishes, alerts_basis, updated_by, updated_at)
        VALUES (${req.tenantId}, ${b.target_pct}, ${b.limit_pct}, ${tx.json(b.sections)}, ${tx.json(b.dishes)}, ${b.alerts_basis}, ${who(req)}, now())
        ON CONFLICT (tenant_id) DO UPDATE SET target_pct = EXCLUDED.target_pct, limit_pct = EXCLUDED.limit_pct,
          sections = EXCLUDED.sections, dishes = EXCLUDED.dishes, alerts_basis = EXCLUDED.alerts_basis,
          updated_by = EXCLUDED.updated_by, updated_at = now()`
      return loadCostingSettings(tx, req.tenantId)
    })
  })
}
