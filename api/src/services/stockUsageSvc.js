// src/services/stockUsageSvc.js
//
// Usage from sales (inventory phase 5, migration 311; docs/INVENTORY.md 7,
// decisions D9 and D10): each venue's trading day of sales broken into the
// items they took off stock, kept in stock_usage_days (per item, with how
// much came from each channel and the cost then) and dish_cost_days (per
// dish, revenue stream, order type and channel: units, sales, net,
// theoretical cost and what couldn't be costed). Stock on hand takes the
// first off (services/stockSvc.js MOVE_SOURCES); Menu margins' Sold tab, the
// reports and Pepper read the second.
//
// The rules:
//   - What was sold is read once, by loadSoldLines() in
//     services/recipeCoverageSvc.js (the same channels coverage reads: till
//     and kiosk on the till's own trading day, online orders on their
//     service date, other tills' receipts and GloriaFood orders through the item
//     mapping; and what the kitchen made again, channel 'remake', for no
//     money; test till sales and voids left out: a void marked wasted is
//     waste by itself). Each sold dish is broken in by usageOf() in
//     shared/costing.js at its venue, revenue stream and order type.
//   - A dish taken off every menu since it sold is costed as the newest
//     release that went live with it had it (goneDishes()), so working its
//     day out again later still takes its sales off; it is left out as
//     'gone' only when no recipe is known for it.
//   - A day is replaced whole, in one transaction (computeDays()).
//   - The job (jobs/stock-usage.js, every few minutes) claims each venue with
//     a lease (stock_usage_venues.running_until, FOR UPDATE SKIP LOCKED), so
//     two API processes never work one venue out at once, and works out again
//     each of the last USAGE_DAYS trading days whose sales changed since (a
//     fingerprint per channel: lines, quantity, the last change, and for other
//     tills how their lines are mapped), or that a recipe, link, option rule
//     or setting marked (dirty_from), or that has never been worked out.
//     Today is worked out too, so on hand takes sales off "up to the last
//     run" (the time shown beside it).
//   - Closed periods never change (D9; phase 6a, migration 312): a day
//     inside a closed period (isDayClosed(), from the venue's closed periods
//     read once per run) is never worked out again. When its sales change
//     after all (a late sale), the lines sold now less the lines it was kept
//     with (its mark's `sold`, migration 405) are worked out by themselves and
//     kept apart (keepLateUsage(): stock_usage_late, and its dishes beside the
//     day's own in dish_cost_days with late_id), landing in the next open
//     period, marked: a recipe changed since the day was closed is never in
//     them. A closed day is compared, and its late sales worked
//     out, under the refunds setting it was kept with (its mark says it), so
//     switching the setting never makes late sales of days whose sales are
//     the same.
//   - Each item's quantity is also kept by what used it, food, drinks or retail
//     goods (kinds; shared/drinks.js: a dish is a drink by its menu section), so
//     food cost % and drink cost % can be told apart (migration 405).
//   - Costs are pounds per base unit at the day's last sale: the weighted average
//     paid at the venue carried through its ledger, else the last paid (costLookup()),
//     else the standard price (chooseQuote()); none is a gap, the dish is
//     uncosted.
//
//   USAGE_DAYS, RECOMPUTE_MAX_DAYS, usageHooks, isDayClosed(venueId, day, ranges)
//   markUsageDirty(tx, tenantId, { venueIds, from })   a recipe, link, rule or
//                         setting changed: work the open days out again
//   venueToday(tx, tenantId, venueId, now)   the venue's trading day and zone
//   goneDishes(tx, tenantId, ids, { lines, links })   sold dishes on no menu now, as last released
//   dayFingerprints(tx, tenantId, venueId, from, to, { refunds })
//   keptRefunds(fingerprint, fallback)   the refunds setting a day's mark was worked out with
//   workDays(tx, tenantId, venueId, days, { settings, now })   the days worked out, nothing written
//   computeDays(tx, tenantId, venueId, days, { fingerprints, now })
//   soldKey(line)         a sold line as the day's mark keeps it (what it is, never when)
//   changedLines(was, now)   the lines sold now and not then, and those then and not now (qty below zero)
//   keepLateUsage(tx, tenantId, venueId, days, { fingerprints })   closed days' late sales
//   runVenueUsage(tx, tenantId, venueId, { days, force, now })
//   claimVenue(tx, tenantId, venueId) / releaseVenue(...)   a manual Recompute's lease
//   sweepStockUsage(log, { now })   the job

import { systemSql, withSystem, withTenant } from '../config/db.js'
import { usageOf, pickMix, itemCost, dishMap, COVERAGE_DAYS } from '../../../shared/costing.js'
import { isCombo } from '../../../shared/combos.js'
import { loadSoldLines, loadPickMix, coverageCtx, SOLD_FROM, gloriaDayRows, remakeMarks } from './recipeCoverageSvc.js'
import { appSales } from './deliveryAppsSvc.js'
import { itemMerges, ctxBefore } from './itemMerges.js'
import { loadHolds, heldAt, batchCost } from './stockBatchSvc.js'
import { costLookup, venueTradingDay, DAY_STARTS_AT } from './stockSvc.js'
import { closedRanges, dayInRanges, landingPeriod } from './stockVarianceSvc.js'
import { isDrinkSection, drinkSections, saleKind } from '../../../shared/drinks.js'

export const USAGE_DAYS = 14
export const RECOMPUTE_MAX_DAYS = 31
const LEASE_MINUTES = 10
const CLAIM = 25
// A venue is looked at again after this many minutes (sooner when something marked it).
const AGAIN_MINUTES = 4
const MAX_GAPS = 5

/**
 * Whether a trading day is inside a closed period (D9: never worked out
 * again; phase 6a, migration 312). ranges: the venue's closed periods'
 * trading days, read once per run by closedRanges() (services/
 * stockVarianceSvc.js), so the check per day costs nothing.
 */
export function isDayClosed(venueId, day, ranges = []) { // eslint-disable-line no-unused-vars
  return dayInRanges(day, ranges)
}
// The hooks the run calls (a test can watch them).
export const usageHooks = { isDayClosed }

const DAY = 86400000
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10)
export function daysBetween(from, to) {
  const out = []
  for (let d = from; d <= to && out.length <= 400; d = addDays(d, 1)) out.push(d)
  return out
}
const round4 = n => Math.round(Number(n) * 10000) / 10000
const round6 = n => Math.round(Number(n) * 1e6) / 1e6

/**
 * Mark venues' open days to be worked out again (a recipe, a link, an option
 * rule or a setting changed): from the first day the job looks at (today
 * less USAGE_DAYS) unless `from` says later. venueIds null: every venue of
 * the group. Kept in stock_usage_venues.dirty_from; the next run clears it.
 */
export async function markUsageDirty(tx, tenantId, { venueIds = null, from = null } = {}) {
  const ids = venueIds?.filter(Boolean)
  if (ids && !ids.length) return 0
  const rows = await tx`
    INSERT INTO stock_usage_venues (venue_id, tenant_id, dirty_from, dirty_at)
    SELECT v.id, v.tenant_id, COALESCE(${from}::date, current_date - ${USAGE_DAYS}::int), now()
      FROM venues v
     WHERE v.tenant_id = ${tenantId} ${ids ? tx`AND v.id = ANY(${ids}::uuid[])` : tx``}
       -- Only a group the job works for (sweepStockUsage()'s test), or a venue it has worked before:
       -- a menu or an item saved by a group with no recipes starts nothing.
       AND (EXISTS (SELECT 1 FROM recipes r WHERE r.tenant_id = v.tenant_id)
            OR EXISTS (SELECT 1 FROM stock_usage_venues u WHERE u.venue_id = v.id AND u.tenant_id = v.tenant_id))
    ON CONFLICT (venue_id) DO UPDATE
       SET dirty_from = LEAST(COALESCE(stock_usage_venues.dirty_from, EXCLUDED.dirty_from), EXCLUDED.dirty_from),
           dirty_at = now()
     WHERE stock_usage_venues.tenant_id = ${tenantId}
    RETURNING venue_id`
  return rows.length
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Mark usage for recomputing after every change a route plugin answers (a
 * recipe, a link, an option rule saved or deleted: routes/recipes.js,
 * recipeLinks.js, recipeOptions.js call it), before the answer goes out, so
 * the next run works the open days out again. A change for one venue (a body
 * naming venue_id) marks that venue; anything else every venue of the group.
 * skip: paths whose writes change no recipe (a preview). only: just these
 * (['PATCH /:id', ...], as the plugin registers them: routes/menus.js, where a
 * menu's venue says nothing about where its dishes sell, so every venue is
 * marked). Never fails the change.
 */
export function marksUsageOnChange(app, { skip = [], only = null } = {}) {
  app.addHook('onSend', async (req, reply, payload) => {
    if (req.method === 'GET' || req.method === 'HEAD' || reply.statusCode >= 300 || !req.tenantId) return payload
    const path = String(req.routeOptions?.url || req.url || '')
    if (skip.some(s => path.endsWith(s))) return payload
    if (only && !only.some(o => { const [method, end] = o.split(' '); return method === req.method && path === app.prefix + (end === '/' ? '' : end) })) return payload
    const venue = !only && typeof req.body?.venue_id === 'string' && UUID.test(req.body.venue_id) ? [req.body.venue_id] : null
    await withTenant(req.tenantId, tx => markUsageDirty(tx, req.tenantId, { venueIds: venue }))
      .catch(err => req.log?.warn?.({ err: err?.message }, 'Usage not marked for recomputing'))
    return payload
  })
}

/** The venue's trading day now (its till's day start, else 04:00, in its time zone): { today, timezone, day_starts_at }. */
export async function venueToday(tx, tenantId, venueId, now = new Date()) {
  const [v] = await tx`
    SELECT v.timezone, ps.day_starts_at FROM venues v
      LEFT JOIN pos_settings ps ON ps.venue_id = v.id AND ps.tenant_id = v.tenant_id
     WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId}`
  const timezone = v?.timezone || 'Europe/London'
  const start = v?.day_starts_at || DAY_STARTS_AT
  return { today: venueTradingDay({ timezone, day_starts_at: start }, now), timezone, day_starts_at: start }
}

/**
 * Each day's fingerprint of what sold (from the same channel fragments as
 * the sold lines): per channel the lines, their quantity and the last change;
 * other tills' lines with how they are mapped, GloriaFood's orders. Map day -> text.
 */
/**
 * Wave 6 (inventory.count-moment): the moments of the venue's counts (any but cancelled) around
 * these trading days, earliest first. A day's sales are split at the first of them that falls
 * between its first and last sale (workDays()), so a count taken mid-trading has what sold
 * before it inside it and the rest after it.
 */
export async function countMoments(tx, tenantId, venueId, from, to) {
  const rows = await tx`
    SELECT counted_at FROM stock_counts
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND status <> 'cancelled'
       AND counted_at >= ${from}::date - 1 AND counted_at < ${to}::date + 3
     ORDER BY counted_at`
  return rows.map(r => new Date(r.counted_at))
}

// The moments that can fall inside a trading day: from its calendar day's start less 14 hours to
// the next day's start plus 14 (every time zone and day start), for its fingerprint.
const aroundDay = (moments, day) => {
  const a = new Date(day + 'T00:00:00Z').getTime() - 14 * 3600000
  const b = new Date(day + 'T00:00:00Z').getTime() + 38 * 3600000
  return moments.filter(m => m.getTime() >= a && m.getTime() < b).map(m => m.getTime())
}

export async function dayFingerprints(tx, tenantId, venueId, from, to, { refunds = false } = {}) {
  const v = [venueId]
  const [till, online, imported, gloria, moments, remakes, apps] = await Promise.all([
    tx`SELECT d.business_date::text AS day, count(*)::int AS n, sum(l.qty)::float8 AS q, max(c.updated_at) AS t
       ${SOLD_FROM.till(tx, tenantId, v, from, to)} GROUP BY 1`,
    tx`SELECT o.service_date::text AS day, count(*)::int AS n, sum(i.qty)::float8 AS q, max(o.updated_at) AS t
       ${SOLD_FROM.online(tx, tenantId, v, from, to)} GROUP BY 1`,
    tx`SELECT e.business_date::text AS day, count(*)::int AS n, sum(l.qty)::float8 AS q, max(e.updated_at) AS t,
              sum((SELECT COALESCE(sum(hashtext(concat_ws('|', p.role, p.item_id, p.option_id, p.combo_id, p.qty))), 0)
                     FROM ext_line_parts p WHERE p.line_id = l.id AND p.tenant_id = l.tenant_id))::text AS h
       ${SOLD_FROM.imported(tx, tenantId, v, from, to, { refunds })} GROUP BY 1`,
    gloriaDayRows(tx, tenantId, venueId, from, to),
    countMoments(tx, tenantId, venueId, from, to),
    remakeMarks(tx, tenantId, venueId, from, to),
    appSales(tx, tenantId, v, from, to),
  ])
  const by = new Map()
  const put = (day, k, val) => { if (!by.has(day)) by.set(day, {}); by.get(day)[k] = val }
  const ms = t => (t ? new Date(t).getTime() : 0)
  for (const r of till) put(r.day, 'till', [r.n, round4(r.q), ms(r.t)])
  for (const r of online) put(r.day, 'online', [r.n, round4(r.q), ms(r.t)])
  for (const r of imported) put(r.day, 'imported', [r.n, round4(r.q), ms(r.t), r.h])
  for (const [key, list] of [['gloriafood', gloria], ['delivery', apps]]) {
    const g = new Map()
    for (const r of list) {
      const e = g.get(r.day) || [0, 0]
      g.set(r.day, [e[0] + 1, Math.max(e[1], ms(r.updated_at))])
    }
    for (const [day, val] of g) put(day, key, val)
  }
  // Only a day with remakes has the key, so one kept before they counted reads as it did.
  for (const r of remakes) put(r.day, 'remake', [r.n, round4(r.q), ms(r.t)])
  // Wave 6: a count around the day splits its sales, so a count made, moved or cancelled works it out again.
  for (const day of daysBetween(from, to)) {
    const near = aroundDay(moments, day)
    // A day with sales only: one with none has nothing to split.
    if (near.length && by.get(day)) put(day, 'counts', near)
  }
  const out = new Map()
  for (const day of daysBetween(from, to)) out.set(day, JSON.stringify({ refunds: !!refunds, ...(by.get(day) || {}) }))
  return out
}

/**
 * The refunds setting a day was worked out with, from its mark's fingerprint
 * (dayFingerprints() keeps it there), else `fallback` (the group's now).
 */
export function keptRefunds(fingerprint, fallback = false) {
  try {
    const f = JSON.parse(fingerprint || '{}')
    return typeof f?.refunds === 'boolean' ? f.refunds : !!fallback
  } catch {
    return !!fallback
  }
}

async function loadSettings(tx, tenantId) {
  const [[s], [c]] = await Promise.all([
    tx`SELECT refunds_return_stock FROM stock_settings WHERE tenant_id = ${tenantId}`,
    tx`SELECT drink_sections FROM costing_settings WHERE tenant_id = ${tenantId}`,
  ])
  return { refunds: !!s?.refunds_return_stock, drinks: drinkSections(c?.drink_sections) }
}

/**
 * Dishes sold that are on no menu now (taken off since, or their menu
 * deleted), so a day worked out again later still takes their sales off: each
 * as the newest release that went live with it had it (its type, options and
 * a meal deal's steps), in dishMap()'s shape. One no release holds becomes a
 * stand-in when the sale says enough: a meal deal sold with its picks, or a
 * dish whose recipe link is still kept (links outlive a dish for a while:
 * sweepTenantLinks()). Map id -> dish.
 */
export async function goneDishes(tx, tenantId, ids, { lines = [], links = [] } = {}) {
  const out = new Map()
  if (!ids.length) return out
  const rows = await tx`
    SELECT DISTINCT ON (i.item->>'id') i.item->>'id' AS dish_id, i.item, s.sec->>'id' AS section_id, s.sec->>'title' AS section,
           s.sec->>'item_type' AS section_type, r.menu_id, r.snapshot->>'name' AS menu, r.snapshot->>'item_type' AS menu_type
      FROM menu_releases r
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.snapshot->'sections') = 'array' THEN r.snapshot->'sections' ELSE '[]'::jsonb END) AS s(sec)
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.sec->'items') = 'array' THEN s.sec->'items' ELSE '[]'::jsonb END) AS i(item)
     WHERE r.tenant_id = ${tenantId} AND r.cancelled_at IS NULL AND r.goes_live_at <= now()
       AND i.item->>'id' = ANY(${ids}::text[])
     ORDER BY i.item->>'id', r.goes_live_at DESC, r.created_at DESC`
  const found = dishMap(rows.map(r => ({
    id: r.menu_id, name: r.menu, item_type: r.menu_type ?? null,
    sections: [{ id: r.section_id, title: r.section, item_type: r.section_type ?? null, items: [r.item] }],
  })))
  for (const [id, d] of found) out.set(id, d)
  const linked = new Set(links.map(k => k.dish_id))
  for (const id of ids) {
    if (out.has(id)) continue
    const sold = lines.find(l => l.dish_id === id)
    const stub = { id, name: sold?.name || 'A dish no longer on a menu', item_type: 'food', section_id: null, section: null }
    if (sold && Array.isArray(sold.picks) && sold.picks.length) out.set(id, { ...stub, kind: 'combo', combo: null })
    else if (linked.has(id)) out.set(id, stub)
  }
  return out
}

/** A dish costing ctx with the dishes no longer on a menu added (goneDishes()), leaving the menus' own as they are. */
function withGone(ctx, gone) {
  if (!gone.size) return ctx
  const dishes = new Map(ctx.dishes)
  for (const [id, d] of gone) if (!dishes.has(id)) dishes.set(id, d)
  const combo = ctx.combo ? { ...ctx.combo, itemsById: { ...Object.fromEntries(gone), ...ctx.combo.itemsById } } : ctx.combo
  return { ...ctx, dishes, combo }
}

const gapOf = g => ({ reason: g.reason, text: g.text, fix: g.fix ?? null, ...(g.recipe_id ? { recipe_id: g.recipe_id } : {}), ...(g.option_id ? { option_id: g.option_id } : {}) })
const NO_DISH = {
  open: { reason: 'open', text: 'An open item typed in on the till: not a menu dish, so it has no recipe', fix: null },
  online: { reason: 'open', text: 'An online line with no menu dish: nothing to cost', fix: null },
  map: m => ({ reason: 'map', text: m === 'kept' ? 'Another till\'s line kept as sold, not on a menu dish' : m === 'bucket' ? 'Another till\'s line counted under a section, not on a menu dish' : 'Another till\'s line not mapped to a menu dish', fix: 'Map it to a menu dish on the Item mapping page, then link the dish to its recipe.' }),
  gloriafood: m => (m === 'ask'
    ? { reason: 'gloriafood_till', text: 'This venue has another till as well, and nobody has said whether its GloriaFood orders are rung up on it too', fix: 'Say so on the Item mapping page, GloriaFood: until then these orders take nothing off, so nothing is taken off twice.' }
    : m === 'kept' ? { reason: 'map', text: 'A GloriaFood dish kept as sold, not on a menu dish', fix: 'Map it to a menu dish on the Item mapping page, GloriaFood, if it uses stock.' }
      : { reason: 'gloriafood', text: 'A GloriaFood order names its dishes only, and this name isn\'t mapped to a menu dish', fix: 'Map it to a menu dish on the Item mapping page, GloriaFood, then link the dish to its recipe.' }),
  delivery: m => (m === 'ask'
    ? { reason: 'delivery_till', text: 'Nobody has said whether this venue rings its Deliveroo and Just Eat orders up on a till too', fix: 'Say so in Cash-up settings, Deliveroo and Just Eat: until then these orders take nothing off, so nothing is taken off twice.' }
    : { reason: m === 'kept' ? 'map' : 'delivery', text: m === 'kept' ? 'A Deliveroo or Just Eat dish kept as sold, not on a menu dish' : 'Deliveroo and Just Eat name their dishes only, and this name isn\'t mapped to a menu dish', fix: 'Map it to a menu dish on the Item mapping page, Deliveroo and Just Eat, then link the dish to its recipe.' }),
  gone: { reason: 'gone', text: 'No longer on a menu, and no recipe is linked to it: its sales take nothing off stock', fix: null },
}
const NO_COST = name => ({ reason: 'no_cost', text: name + ' has no price here: nothing paid at this venue and no supplier price', fix: 'Add a supplier price for ' + name + ' on the Items and prices page, or book a delivery in.' })

// ── The lines a day was worked out from (inventory.late-sales-apart) ──

const optOf = o => ({
  ...(o.option_id ? { option_id: o.option_id } : { group: o.group ?? null, label: o.label ?? null }),
  ...(o.prefix ? { prefix: o.prefix } : {}), ...(o.qty != null && Number(o.qty) !== 1 ? { qty: Number(o.qty) } : {}),
})
const pickOf = p => ({
  ...(p.step_id ? { step_id: p.step_id } : {}), item_id: p.item_id || p.dish_id || null,
  ...(Array.isArray(p.options) ? { options: p.options.filter(Boolean).map(optOf) } : {}),
  ...(!Array.isArray(p.options) && Array.isArray(p.modifiers) ? { modifiers: p.modifiers.filter(m => m?.option_id).map(optOf) } : {}),
})

/**
 * A sold line (loadSoldLines()) as its day's mark keeps it: what was sold,
 * where and for how much, its options and picks, and nothing about when (a
 * line saved again unchanged is the same line).
 */
export function soldKey(l) {
  return {
    channel: l.channel, dish_id: l.dish_id ?? null, name: l.name ?? null, qty: round4(l.qty || 0),
    sales_pence: Math.round(Number(l.sales_pence) || 0), net_pence: Math.round(Number(l.net_pence) || 0),
    revenue_stream_id: l.revenue_stream_id ?? null, order_type_id: l.order_type_id ?? null,
    options: (l.options || []).filter(Boolean).map(optOf), picks: Array.isArray(l.picks) ? l.picks.filter(Boolean).map(pickOf) : null,
    mapping: l.mapping ?? null, ...(l.src ? { src: l.src, src_qty: round4(l.src_qty || 0) } : {}), ...(l.uncounted ? { uncounted: true } : {}),
  }
}

/**
 * What changed between the lines a day was kept with (soldKey()s, from jsonb:
 * its keys in any order) and the ones sold now: { added (only now, as they are),
 * gone (only then, their quantity and money below zero), kept (what the day's
 * mark keeps next) }. Lines alike are told apart by how many there are. A
 * GloriaFood dish or a remake is known by where it stands in its order (src) and
 * how many: a rule made since, or an answer about the venue's till, may make
 * other lines of it, and never makes late sales of a closed day (D9). What it was
 * counted as stays in the mark, so one cancelled later takes back what it took.
 * (A line kept before there was a src is found by its name and quantity.)
 */
export function changedLines(was = [], now = []) {
  const key = l => JSON.stringify(soldKey(l))
  const srcKey = l => l.src + '|' + round4(l.src_qty || 0)
  const named = l => l.channel + '|' + String(l.name).toLowerCase() + '|' + round4(l.src_qty ?? l.qty ?? 0)
  const bySrc = c => c === 'gloriafood' || c === 'delivery' || c === 'remake'
  const put = (map, k, l) => map.set(k, [...(map.get(k) || []), l])
  const left = new Map(), srcs = new Map(), names = new Map()
  for (const l of was || []) {
    if (l.src) put(srcs, srcKey(l), l)
    else if (bySrc(l.channel)) put(names, named(l), l)
    else put(left, key(l), l)
  }
  const added = [], kept = []
  const theirs = new Map() // each source's lines now, together
  for (const l of now || []) {
    if (l.src) { put(theirs, srcKey(l), l); continue }
    const same = left.get(key(l))
    if (same?.length) same.pop()
    else added.push(l)
    kept.push(l)
  }
  for (const [k, lines] of theirs) {
    const before = srcs.get(k)
    const old = before ? null : names.get(named(lines[0]))
    if (before) { kept.push(...before); srcs.delete(k) } else if (old?.length) kept.push(old.pop())
    else { added.push(...lines); kept.push(...lines) }
  }
  const gone = [...left.values(), ...srcs.values(), ...names.values()].flat().map(l => ({ ...l, qty: -l.qty, sales_pence: -l.sales_pence, net_pence: -l.net_pence }))
  return { added, gone, kept }
}

/**
 * Work these days out at one venue from their sales, writing nothing:
 * { usageRows, dishRows, counts (day -> { lines, uncosted }), lastAt (day ->
 * the day's last sale), lines (the sold lines read), settings }. computeDays()
 * writes what it gives. sold: these lines instead of the days' own (a closed
 * day's late ones, keepLateUsage()); costAt: Map day -> the moment its items
 * are costed at, else the day's last sale.
 */
export async function workDays(tx, tenantId, venueId, days, { settings = null, now = new Date(), sold: given = null, costAt = null } = {}) {
  const set = settings || await loadSettings(tx, tenantId)
  const want = new Set(days)
  const from = days.reduce((a, b) => (a < b ? a : b))
  const to = days.reduce((a, b) => (a > b ? a : b))
  const [sold, { ctxFor }, moments, merges, holds] = await Promise.all([
    given || loadSoldLines(tx, tenantId, { venueId, from, to, refunds: set.refunds }),
    coverageCtx(tx, tenantId),
    countMoments(tx, tenantId, venueId, from, to),
    itemMerges(tx, tenantId),
    loadHolds(tx, tenantId),
  ])
  // What sold before an item was merged into another came off that one: its recipes as they named it then.
  // And what sold while a prep recipe was kept as stock takes the batch, never its ingredients a second time.
  const merged = ctxBefore(merges)
  const kept = heldAt(holds)
  const ctxAt = (c, t) => kept(merged(c, t), t)
  const lines = sold.filter(l => want.has(l.day))
  // A GloriaFood order rung up on a till too is that till's sale, and a gift card is none: kept with the day's lines, counted nowhere.
  const counted = lines.filter(l => !l.uncounted)
  // Wave 6 (inventory.count-moment): each day's split, the first count moment strictly after its
  // first sale and before its last. A sale at the count's very moment is inside the count.
  const span = new Map()
  for (const l of counted) {
    const t = (l.at ? new Date(l.at) : now).getTime()
    const sp = span.get(l.day) || span.set(l.day, { first: t, last: t }).get(l.day)
    sp.first = Math.min(sp.first, t)
    sp.last = Math.max(sp.last, t)
  }
  const splitOf = new Map()
  for (const [day, sp] of span) {
    const m = moments.find(x => x.getTime() >= sp.first && x.getTime() < sp.last)
    if (m) splitOf.set(day, m.getTime())
  }
  const beforeAt = new Map() // day -> the last sale at or before its split
  const menuCtx = ctxFor(venueId)
  // A dish taken off every menu since it sold still takes its sales off when its day is worked out again.
  const onMenu = menuCtx.dishes
  const soldIds = new Set()
  for (const l of lines) {
    if (l.dish_id) soldIds.add(l.dish_id)
    for (const p of Array.isArray(l.picks) ? l.picks : []) if (p && (p.dish_id || p.item_id)) soldIds.add(p.dish_id || p.item_id)
  }
  const goneIds = [...soldIds].filter(id => !onMenu.has(id))
  const ctx = goneIds.length ? withGone(menuCtx, await goneDishes(tx, tenantId, goneIds, { lines, links: menuCtx.links || [] })) : menuCtx
  // A meal deal sold with no picks (another till's) takes its typical picks: what guests picked in the last 30 days.
  const dealIds = [...new Set(lines.filter(l => l.dish_id && l.picks == null && isCombo(ctx.dishes.get(l.dish_id))).map(l => l.dish_id))]
  if (dealIds.length) {
    ctx.pickMix = pickMix(await loadPickMix(tx, tenantId, dealIds, { from: addDays(to, -COVERAGE_DAYS), to }))
  }

  // Each line broken in; items per day (with each channel's part), dishes per day and scope.
  const usage = new Map() // day|item -> { day, item_id, qty, channels, at }
  const dishes = new Map() // key -> row
  const lastAt = new Map() // day -> the day's last sale
  const counts = new Map() // day -> { lines, uncosted }
  for (const l of counted) {
    const t = l.at ? new Date(l.at) : now
    if (!lastAt.has(l.day) || t > lastAt.get(l.day)) lastAt.set(l.day, t)
    const c = counts.get(l.day) || counts.set(l.day, { lines: 0, uncosted: 0 }).get(l.day)
    // A dish made again is in what sales took, never a line sold.
    const soldLine = l.channel !== 'remake'
    if (soldLine) c.lines++
    const scope = { venue_id: venueId, revenue_stream_id: l.revenue_stream_id ?? null, order_type_id: l.order_type_id ?? null }
    let u = null
    let gaps = []
    let leftOut = null
    if (!l.dish_id) {
      if (l.channel === 'delivery') gaps = [NO_DISH.delivery(l.mapping)]
      else if (l.channel === 'gloriafood' || l.mapping === 'gloriafood') gaps = [NO_DISH.gloriafood(l.mapping)]
      else if (l.channel === 'imported') gaps = [NO_DISH.map(l.mapping)]
      else { leftOut = 'open'; gaps = [l.channel === 'online' ? NO_DISH.online : NO_DISH.open] }
    } else {
      u = usageOf({ dish_id: l.dish_id, qty: l.qty, options: l.options || [], picks: l.picks ?? null }, scope, ctxAt(ctx, t))
      gaps = u.uncosted.map(gapOf)
      if (u.kind === 'service') leftOut = 'service'
      // Gone: on no menu now and no recipe known for it (its link went too), so nothing can be taken off or fixed.
      else if (!onMenu.has(l.dish_id) && !u.recipe) { leftOut = 'gone'; gaps = [NO_DISH.gone] }
    }
    if (gaps.length && !leftOut && soldLine) c.uncosted++
    const split = splitOf.get(l.day)
    const before = split != null && t.getTime() <= split
    if (before && (!beforeAt.has(l.day) || t > beforeAt.get(l.day))) beforeAt.set(l.day, t)
    const dish = l.dish_id ? ctx.dishes.get(l.dish_id) : null
    // Food, a drink or retail goods (shared/drinks.js), for the dish's sales and for what it took off alike.
    const drink = !!dish && isDrinkSection({ id: dish.section_id, title: dish.section, menu: dish.menu }, set.drinks)
    const kind = saleKind({ item_type: dish?.item_type ?? null, left_out: leftOut, drink })
    for (const i of u?.items || []) {
      const k = l.day + '|' + i.item_id
      const row = usage.get(k) || usage.set(k, { day: l.day, item_id: i.item_id, qty: 0, before: 0, channels: {}, kinds: {} }).get(k)
      row.qty += i.qty_base
      if (kind) row.kinds[kind] = round4((row.kinds[kind] || 0) + i.qty_base)
      if (before) row.before += i.qty_base
      row.channels[l.channel] = round4((row.channels[l.channel] || 0) + i.qty_base)
    }
    const key = [l.day, l.channel, l.dish_id || 'name:' + String(l.name).toLowerCase(), scope.revenue_stream_id, scope.order_type_id].join('|')
    const d = dishes.get(key) || dishes.set(key, {
      day: l.day, channel: l.channel, dish_id: l.dish_id ?? null, name: dish?.name || l.name || 'A dish',
      section_id: dish?.section_id ?? null, section: dish?.section ?? null, item_type: dish?.item_type ?? null,
      menu_id: dish?.menu_id ?? null, menu: dish?.menu ?? null, drink,
      revenue_stream_id: scope.revenue_stream_id, order_type_id: scope.order_type_id,
      recipe_id: u?.recipe?.id ?? null, recipe_name: u?.recipe?.name ?? null,
      qty: 0, sales_pence: 0, net_pence: 0, before_net: 0, items: new Map(), uncosted_qty: 0, typical_qty: 0, left_out: leftOut, gaps: [],
    }).get(key)
    d.qty += Number(l.qty) || 0
    d.sales_pence += Number(l.sales_pence) || 0
    d.net_pence += Number(l.net_pence) || 0
    if (before) d.before_net += Number(l.net_pence) || 0
    if (!d.recipe_id && u?.recipe) { d.recipe_id = u.recipe.id; d.recipe_name = u.recipe.name }
    for (const i of u?.items || []) d.items.set(i.item_id, (d.items.get(i.item_id) || 0) + i.qty_base)
    if (gaps.length && !leftOut) d.uncosted_qty += Number(l.qty) || 0
    if (u?.typical) d.typical_qty += Number(l.qty) || 0
    for (const g of gaps) if (d.gaps.length < MAX_GAPS && !d.gaps.some(x => x.text === g.text)) d.gaps.push(g)
  }

  // What each item cost at the day's last sale: the average paid there, else the last paid, else the standard price.
  const itemIds = [...new Set([...usage.values()].map(r => r.item_id))]
  const costingAt = day => costAt?.get(day) || lastAt.get(day) || now
  const latest = lastAt.size ? new Date(Math.max(...[...lastAt.keys()].map(d => new Date(costingAt(d)).getTime()))) : now
  const paid = itemIds.length ? await costLookup(tx, tenantId, [venueId], itemIds, latest, { how: true }) : () => null
  const costs = new Map() // day|item -> { per_base, how }
  const costOf = (day, itemId) => {
    const k = day + '|' + itemId
    if (!costs.has(k)) {
      const p = paid(venueId, itemId, costingAt(day))
      if (p) costs.set(k, p)
      else {
        const item = ctx.items?.get ? ctx.items.get(itemId) : ctx.items?.[itemId]
        // A batch nobody has logged making yet costs what its recipe does.
        const s = item ? itemCost(item, venueId, ctx, 'standard').per_base : batchCost(holds, ctx, itemId)?.per_base ?? null
        costs.set(k, s == null ? null : { per_base: s, how: 'standard' })
      }
    }
    return costs.get(k)
  }
  const usageRows = [...usage.values()].map(r => ({ ...r, qty: round4(r.qty) })).filter(r => r.qty !== 0).map(r => {
    const c = costOf(r.day, r.item_id)
    return {
      tenant_id: tenantId, venue_id: venueId, day: r.day, item_id: r.item_id, qty_base: r.qty,
      cost_per_base: c?.per_base ?? null, cost_how: c?.how ?? null, channels: r.channels, kinds: r.kinds, at: lastAt.get(r.day) || now,
      // Wave 6: what sold before a count taken mid-trading, at the last sale before it (null: no split).
      before_qty: splitOf.has(r.day) && round4(r.before) !== 0 ? round4(r.before) : null,
      before_at: splitOf.has(r.day) && round4(r.before) !== 0 ? beforeAt.get(r.day) : null,
    }
  })
  const dishRows = [...dishes.values()].map(d => {
    let cost = 0
    let priced = 0
    let missing = false
    for (const [itemId, q] of d.items) {
      const c = costOf(d.day, itemId)
      if (c?.per_base == null) {
        missing = true
        const item = ctx.items?.get ? ctx.items.get(itemId) : null
        const batch = item ? null : batchCost(holds, ctx, itemId)
        const g = batch ? { reason: 'no_cost', text: batch.name + ' is kept as stock, and what a batch costs isn\'t known: no batch logged here, and its recipe has gaps', fix: 'Log a batch on Stock, Prep, or fix the gaps of its recipe on the Recipes page.' } : NO_COST(item?.name || 'An item')
        if (d.gaps.length < MAX_GAPS && !d.gaps.some(x => x.text === g.text)) d.gaps.push(g)
      } else {
        cost += q * c.per_base
        priced++
      }
    }
    // An item with no price at all leaves the dish uncosted too.
    if (missing && !d.left_out) d.uncosted_qty = d.qty
    return {
      tenant_id: tenantId, venue_id: venueId, day: d.day, channel: d.channel, dish_id: d.dish_id, name: String(d.name).slice(0, 300),
      section_id: d.section_id, section: d.section, item_type: d.item_type, menu_id: d.menu_id, menu: d.menu, drink: d.drink,
      before_net_pence: Math.round(d.before_net), revenue_stream_id: d.revenue_stream_id, order_type_id: d.order_type_id,
      recipe_id: d.recipe_id, recipe_name: d.recipe_name, qty: round4(d.qty), sales_pence: Math.round(d.sales_pence),
      // The theoretical cost of the items that had a price; null when none had one (nothing could be costed), never 0.
      net_pence: Math.round(d.net_pence), cost: priced ? round6(cost) : null, uncosted_qty: round4(d.uncosted_qty),
      typical_qty: round4(d.typical_qty), left_out: d.left_out, gaps: d.gaps,
    }
  })
  return { usageRows, dishRows, counts, lastAt, beforeAt, lines, settings: set }
}

/** Write a day's dish rows, or a late batch's (late_id). */
async function insertDishRows(tx, dishRows, lateId = null) {
  for (let i = 0; i < dishRows.length; i += 500) {
    const chunk = dishRows.slice(i, i + 500).map(r => ({ ...r, late_id: lateId, gaps: tx.json(r.gaps) }))
    await tx`INSERT INTO dish_cost_days ${tx(chunk, 'tenant_id', 'venue_id', 'day', 'channel', 'dish_id', 'name', 'section_id', 'section', 'item_type',
      'menu_id', 'menu', 'drink', 'before_net_pence', 'late_id',
      'revenue_stream_id', 'order_type_id', 'recipe_id', 'recipe_name', 'qty', 'sales_pence', 'net_pence', 'cost', 'uncosted_qty', 'typical_qty', 'left_out', 'gaps')}`
  }
}

/**
 * Work out these days at one venue and replace what was kept for them, in
 * the caller's transaction: stock_usage_days, dish_cost_days and each day's
 * mark (its fingerprint, the lines read, how many couldn't be costed).
 * fingerprints: Map day -> text (dayFingerprints()). Returns { days, lines, items, dishes }.
 */
export async function computeDays(tx, tenantId, venueId, days, { fingerprints = null, settings = null, now = new Date() } = {}) {
  if (!days.length) return { days: 0, lines: 0, items: 0, dishes: 0 }
  const from = days.reduce((a, b) => (a < b ? a : b))
  const to = days.reduce((a, b) => (a > b ? a : b))
  const { usageRows, dishRows, counts, lastAt, beforeAt, lines, settings: set } = await workDays(tx, tenantId, venueId, days, { settings, now })

  // Replaced whole: the days' rows go and come back in this one transaction.
  await tx`DELETE FROM stock_usage_days WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND day = ANY(${days}::date[])`
  await tx`DELETE FROM dish_cost_days WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND day = ANY(${days}::date[])`
  for (let i = 0; i < usageRows.length; i += 500) {
    const chunk = usageRows.slice(i, i + 500).map(r => ({ ...r, channels: tx.json(r.channels), kinds: tx.json(r.kinds) }))
    await tx`INSERT INTO stock_usage_days ${tx(chunk, 'tenant_id', 'venue_id', 'day', 'item_id', 'qty_base', 'cost_per_base', 'cost_how', 'channels', 'kinds', 'at', 'before_qty', 'before_at')}`
  }
  await insertDishRows(tx, dishRows)
  const fps = fingerprints || await dayFingerprints(tx, tenantId, venueId, from, to, { refunds: set.refunds })
  const soldOf = new Map(days.map(d => [d, []]))
  for (const l of lines) soldOf.get(l.day)?.push(soldKey(l))
  const marks = days.map(day => ({
    tenant_id: tenantId, venue_id: venueId, day, fingerprint: fps.get(day) || '{}',
    lines: counts.get(day)?.lines || 0, uncosted_lines: counts.get(day)?.uncosted || 0, last_sale_at: lastAt.get(day) || null,
    before_at: beforeAt.get(day) || null, sold: tx.json(soldOf.get(day)),
  }))
  await tx`
    INSERT INTO stock_usage_marks ${tx(marks, 'tenant_id', 'venue_id', 'day', 'fingerprint', 'lines', 'uncosted_lines', 'last_sale_at', 'before_at', 'sold')}
    ON CONFLICT (tenant_id, venue_id, day) DO UPDATE
       SET fingerprint = EXCLUDED.fingerprint, lines = EXCLUDED.lines, uncosted_lines = EXCLUDED.uncosted_lines,
           last_sale_at = EXCLUDED.last_sale_at, before_at = EXCLUDED.before_at, sold = EXCLUDED.sold, computed_at = now()`
  return { days: days.length, lines: lines.length, items: usageRows.length, dishes: dishRows.length }
}

/**
 * One venue's run: the days to work out (asked for, else the last
 * USAGE_DAYS trading days up to today), closed ones left alone, and of the
 * rest those whose sales changed, that were marked, or never worked out
 * (all of them with force). A closed day whose sales changed since it was
 * kept (late sales) is never worked out again: what changed is kept apart
 * and lands in the next open period (keepLateUsage(), phase 6a). In the
 * caller's transaction.
 */
export async function runVenueUsage(tx, tenantId, venueId, { days = null, force = false, now = new Date(), dirtyFrom = undefined } = {}) {
  const { today } = await venueToday(tx, tenantId, venueId, now)
  const window = (days || daysBetween(addDays(today, -(USAGE_DAYS - 1)), today)).filter(d => d <= today)
  if (!window.length) return { venue_id: venueId, today, days: 0, worked: [], late: { days: 0, batches: 0 } }
  // The venue's closed periods, read once: the hook is asked for every day and must cost nothing.
  const ranges = await closedRanges(tx, tenantId, venueId)
  const open = window.filter(d => !usageHooks.isDayClosed(venueId, d, ranges))
  const closed = window.filter(d => !open.includes(d))
  const settings = await loadSettings(tx, tenantId)
  const from = window[0], to = window[window.length - 1]
  const [fps, marks, state] = await Promise.all([
    dayFingerprints(tx, tenantId, venueId, from, to, { refunds: settings.refunds }),
    tx`SELECT day::text AS day, fingerprint, sold IS NULL AS unkept FROM stock_usage_marks WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND day BETWEEN ${from}::date AND ${to}::date`,
    dirtyFrom !== undefined ? [{ dirty_from: dirtyFrom }] : tx`SELECT dirty_from::text AS dirty_from FROM stock_usage_venues WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`,
  ])
  const markOf = new Map(marks.map(m => [m.day, m.fingerprint]))
  const unkept = new Set(marks.filter(m => m.unkept).map(m => m.day))
  const dirty = state[0]?.dirty_from || null
  const todo = force ? open : open.filter(d => !markOf.has(d) || markOf.get(d) !== fps.get(d) || (dirty && d >= dirty))
  const r = await computeDays(tx, tenantId, venueId, todo, { fingerprints: fps, settings, now })
  // A closed day whose sales changed since it was kept (a recipe change marks nothing there: D9).
  // Each is compared, and its late sales worked out, under the refunds setting it was kept with
  // (keptRefunds(), from its mark): the setting changed since is no change of its sales, so it
  // never makes late sales (the setting reaches the day again only if its period is reopened).
  const late = { days: 0, batches: 0 }
  for (const refunds of [false, true]) {
    const group = closed.filter(d => (markOf.has(d) ? keptRefunds(markOf.get(d), settings.refunds) : !!settings.refunds) === refunds)
    if (!group.length) continue
    const fpsAs = refunds === !!settings.refunds ? fps : await dayFingerprints(tx, tenantId, venueId, group[0], group[group.length - 1], { refunds })
    const none = JSON.stringify({ refunds })
    // One kept before its lines were is looked at once, so its lines are there for the next late sale.
    const due = group.filter(d => unkept.has(d) || (markOf.has(d) ? markOf.get(d) !== fpsAs.get(d) : fpsAs.get(d) !== none))
    if (!due.length) continue
    const k = await keepLateUsage(tx, tenantId, venueId, due, { fingerprints: fpsAs, settings: { ...settings, refunds }, now })
    late.days += k.days
    late.batches += k.batches
  }
  return { venue_id: venueId, today, ...r, worked: todo, late }
}

/**
 * Late sales on closed days (D9; phase 6a, migration 312; found line by line
 * since migration 405, inventory.late-sales-apart): the lines sold now that
 * the day wasn't kept with (and, taken back, those it was kept with that are
 * gone or changed), worked out by themselves and kept apart in
 * stock_usage_late (the items, and what they add to net sales, net food and
 * drink sales and theoretical cost) with their dishes in dish_cost_days
 * (late_id), landing in the first open period after the closed one
 * (landingPeriod()), else the period running since the latest full count. The
 * lines the day was kept with are left alone, so a recipe, link or option rule
 * changed since is never in the late figures. The day's own rows never change;
 * its mark takes the new fingerprint and lines (so the same sales aren't kept
 * twice) and keeps its last sale (the day's place on the ledger, inside the
 * closed period). A day kept before its lines were (sold null) starts keeping
 * them now: what it was kept with can't be told, so nothing is late yet.
 * -> { days, batches }
 */
export async function keepLateUsage(tx, tenantId, venueId, days, { fingerprints = null, settings = null, now = new Date() } = {}) {
  if (!days.length) return { days: 0, batches: 0 }
  const set = settings || await loadSettings(tx, tenantId)
  const from = days.reduce((a, b) => (a < b ? a : b))
  const to = days.reduce((a, b) => (a > b ? a : b))
  const [sold, marks] = await Promise.all([
    loadSoldLines(tx, tenantId, { venueId, from, to, refunds: set.refunds }),
    tx`SELECT day::text AS day, lines, last_sale_at, sold FROM stock_usage_marks WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND day = ANY(${days}::date[])`,
  ])
  const markOf = new Map(marks.map(m => [m.day, m]))
  const nowOf = new Map(days.map(d => [d, []]))
  for (const l of sold) nowOf.get(l.day)?.push(l)
  const atOf = new Map() // day -> its place on the ledger: its last sale when it was kept
  const changes = new Map() // day -> { added, gone }
  const keeps = new Map() // day -> the lines its mark keeps from now on
  for (const day of days) {
    const mark = markOf.get(day)
    const last = nowOf.get(day).reduce((t, l) => (l.at && (!t || new Date(l.at) > t) ? new Date(l.at) : t), null)
    atOf.set(day, mark?.last_sale_at || last || now)
    if (mark && mark.sold == null) continue
    const c = changedLines(mark?.sold, nowOf.get(day))
    keeps.set(day, c.kept)
    // Deliveroo and Just Eat before anybody has said about the till: no sale of theirs to be late.
    const said = l => !(l.channel === 'delivery' && l.mapping === 'ask')
    c.added = c.added.filter(said)
    c.gone = c.gone.filter(said)
    if (c.added.length || c.gone.length) changes.set(day, c)
  }
  const late = [...changes].flatMap(([day, c]) => [...c.added, ...c.gone].map(l => ({ ...l, day, at: atOf.get(day), venue_id: venueId })))
  const work = late.length ? await workDays(tx, tenantId, venueId, [...changes.keys()], { settings: set, now, sold: late, costAt: atOf }) : { usageRows: [], dishRows: [] }
  const sumOf = (rows, f) => rows.reduce((t, r) => t + (Number(f(r)) || 0), 0)
  let batches = 0
  for (const day of days) {
    const c = changes.get(day)
    const items = work.usageRows.filter(r => r.day === day)
    // A line changed for one just like it (another option) leaves a dish at nothing: not a row.
    const dishes = work.dishRows.filter(r => r.day === day && (r.qty || r.sales_pence || r.net_pence || r.cost))
    const mark = markOf.get(day)
    if (items.length || dishes.length) {
      const land = await landingPeriod(tx, tenantId, venueId, day)
      const net = kind => sumOf(dishes.filter(r => !kind || saleKind(r) === kind), r => r.net_pence)
      const [batch] = await tx`
        INSERT INTO stock_usage_late (tenant_id, venue_id, day, closed_period_id, period_id, at, lines, net_pence, net_food_pence, net_drink_pence, cost)
        VALUES (${tenantId}, ${venueId}, ${day}, ${land.closed_period_id}, ${land.period_id}, ${atOf.get(day)},
                ${c.added.length - c.gone.length}, ${net()}, ${net('food')}, ${net('drink')}, ${round6(sumOf(dishes, r => r.cost))})
        RETURNING id`
      if (items.length) {
        await tx`INSERT INTO stock_usage_late_items ${tx(items.map(x => ({
          tenant_id: tenantId, late_id: batch.id, item_id: x.item_id, qty_base: x.qty_base, cost_per_base: x.cost_per_base, kinds: tx.json(x.kinds),
        })), 'tenant_id', 'late_id', 'item_id', 'qty_base', 'cost_per_base', 'kinds')}`
      }
      // Its dishes beside the day's own (nothing of them before a count: the whole batch sits at the day's last sale).
      await insertDishRows(tx, dishes.map(r => ({ ...r, before_net_pence: 0 })), batch.id)
      batches++
    }
    const fp = (fingerprints || new Map()).get(day) || '{}'
    await tx`
      INSERT INTO stock_usage_marks (tenant_id, venue_id, day, fingerprint, lines, uncosted_lines, last_sale_at, sold)
      VALUES (${tenantId}, ${venueId}, ${day}, ${fp}, ${mark?.lines ?? 0}, 0, ${mark?.last_sale_at || (nowOf.get(day).length ? atOf.get(day) : null)},
              ${tx.json((keeps.get(day) || nowOf.get(day)).map(soldKey))})
      ON CONFLICT (tenant_id, venue_id, day) DO UPDATE SET fingerprint = EXCLUDED.fingerprint, sold = EXCLUDED.sold`
  }
  return { days: days.length, batches }
}

/**
 * A manual Recompute's lease on a venue, in the caller's transaction: the
 * venue's row locked and held (null when the job is working it out now).
 */
export async function claimVenue(tx, tenantId, venueId) {
  await tx`
    INSERT INTO stock_usage_venues (venue_id, tenant_id) VALUES (${venueId}, ${tenantId})
    ON CONFLICT (venue_id) DO NOTHING`
  const [row] = await tx`
    UPDATE stock_usage_venues SET running_until = now() + make_interval(mins => ${LEASE_MINUTES})
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
       AND (running_until IS NULL OR running_until < now())
    RETURNING venue_id, dirty_from::text AS dirty_from, extract(epoch FROM dirty_at)::text AS dirty_at`
  return row || null
}

/**
 * A lease let go after a run: when, any error, and the mark cleared when
 * nothing marked it again meanwhile. ran false (a manual Recompute of some
 * days): only the lease goes. last_run_at is the job's whole-window run, so
 * "taken off up to the last run" (salesTakenOff()) never moves for days a
 * Recompute didn't look at.
 */
export async function releaseVenue(tx, tenantId, venueId, { error = null, dirtyAt = null, clearDirty = false, ran = true } = {}) {
  if (!ran) {
    await tx`UPDATE stock_usage_venues SET running_until = NULL WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
    return
  }
  await tx`
    UPDATE stock_usage_venues
       SET running_until = NULL, last_run_at = now(), last_error = ${error ? String(error).slice(0, 500) : null},
           dirty_from = CASE WHEN ${clearDirty} AND extract(epoch FROM dirty_at)::text IS NOT DISTINCT FROM ${dirtyAt}::text THEN NULL ELSE dirty_from END,
           dirty_at = CASE WHEN ${clearDirty} AND extract(epoch FROM dirty_at)::text IS NOT DISTINCT FROM ${dirtyAt}::text THEN NULL ELSE dirty_at END
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
}

/**
 * The job (jobs/stock-usage.js): every active venue of a group that has
 * recipes gets a row; the ones due (not looked at for AGAIN_MINUTES, or
 * marked) are claimed under FOR UPDATE SKIP LOCKED with a lease, each run in
 * its own transaction in system mode (every query filtered by the venue's
 * group), and let go. { venues, days, failed }.
 */
export async function sweepStockUsage(log = null, { now = new Date(), limit = CLAIM, again = AGAIN_MINUTES } = {}) {
  await systemSql`
    INSERT INTO stock_usage_venues (venue_id, tenant_id)
    SELECT v.id, v.tenant_id FROM venues v
     WHERE v.is_active AND EXISTS (SELECT 1 FROM recipes r WHERE r.tenant_id = v.tenant_id)
    ON CONFLICT (venue_id) DO NOTHING`
  const claimed = await systemSql`
    UPDATE stock_usage_venues s SET running_until = now() + make_interval(mins => ${LEASE_MINUTES})
     WHERE s.venue_id IN (
       SELECT u.venue_id FROM stock_usage_venues u
         JOIN venues v ON v.id = u.venue_id AND v.tenant_id = u.tenant_id AND v.is_active
        WHERE (u.running_until IS NULL OR u.running_until < now())
          AND (u.last_run_at IS NULL OR u.last_run_at <= now() - make_interval(mins => ${again}) OR u.dirty_from IS NOT NULL)
        ORDER BY u.dirty_from IS NULL, u.last_run_at NULLS FIRST
        LIMIT ${limit}
        FOR UPDATE OF u SKIP LOCKED)
    RETURNING s.venue_id, s.tenant_id, s.dirty_from::text AS dirty_from, extract(epoch FROM s.dirty_at)::text AS dirty_at`
  const total = { venues: claimed.length, days: 0, failed: 0, ran: claimed.map(c => c.venue_id) }
  for (const c of claimed) {
    let error = null
    try {
      const r = await withSystem(tx => runVenueUsage(tx, c.tenant_id, c.venue_id, { now, dirtyFrom: c.dirty_from }))
      total.days += r.days
    } catch (err) {
      error = err?.message || String(err)
      total.failed++
      log?.warn?.({ err: error, venueId: c.venue_id, tenantId: c.tenant_id }, 'Stock usage failed for a venue')
    }
    await withSystem(tx => releaseVenue(tx, c.tenant_id, c.venue_id, { error, dirtyAt: c.dirty_at, clearDirty: !error }))
      .catch(err => log?.warn?.({ err: err?.message, venueId: c.venue_id }, 'Stock usage lease not let go'))
  }
  return total
}
