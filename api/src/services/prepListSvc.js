// src/services/prepListSvc.js
//
// Today's prep and thaw list (docs/PROCESS_FLOWS.md step 8, migration 451). The
// rule is shared/prepList.js's; what is here loads the rows for it.
//
//   loadLevels(tx, tenantId, venueId, { id })   the group's levels with this venue's own and its last count, in the stations' order
//   loadPrepList(tx, tenantId, venueId, { now })   { day, zone, day_starts_at, levels, lines }: today's lines, a station at a time
//   loadSuggested(tx, tenantId, venueId, { now })   [{ level_id, each_qty, each_unit, why, week, days }]: what sales say to have ready (step 9)

import { atVenue, containerBase, prepLines, suggestAmounts, weekdayOf } from '../../../shared/prepList.js'
import { keepFor, tradingDay } from '../../../shared/foodKeeps.js'
import { historyDays } from '../../../shared/forecast.js'
import { addDays } from '../../../shared/procurement.js'
import { openDatesOrNull } from './openDays.js'
import { nightlyWeeks } from './salesForecastSvc.js'
import { usageAhead } from './stockForecastSvc.js'
import { loadKeeps, loadReady, venueClock } from './stockReadySvc.js'

const DAY_MS = 86400_000
// As far ahead as prepLines() looks.
const AHEAD_DAYS = 32
const datesFrom = (day, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(day + 'T12:00:00Z') + i * DAY_MS).toISOString().slice(0, 10))

export async function loadLevels(tx, tenantId, venueId, { id = null } = {}) {
  return tx`
    SELECT l.id, l.item_id, l.recipe_id, l.state, l.station_id, s.name AS station, s.colour AS station_colour, l.amounts, to_char(l.need_at, 'HH24:MI') AS need_at, l.days_before,
           l.each_qty::float8 AS each_qty, l.each_unit, l.updated_by, l.updated_at, COALESCE(i.name, r.name) AS name, COALESCE(i.is_active, r.is_active) AS is_active,
           o.amounts AS own_amounts, to_char(o.need_at, 'HH24:MI') AS own_need_at, o.count_day::text AS count_day, o.count_left::float8 AS count_left, o.counted_at, o.counted_by,
           r.kind AS recipe_kind, r.yield_qty::float8 AS yield_qty, r.yield_unit, r.loss_pct::float8 AS loss_pct, r.shelf_life_hours,
           EXISTS (SELECT 1 FROM stock_batches b WHERE b.recipe_id = l.recipe_id AND b.tenant_id = l.tenant_id AND b.held_until IS NULL) AS kept_as_stock
      FROM work_levels l
      LEFT JOIN inv_items i ON i.id = l.item_id AND i.tenant_id = l.tenant_id
      LEFT JOIN recipes r ON r.id = l.recipe_id AND r.tenant_id = l.tenant_id
      LEFT JOIN work_stations s ON s.id = l.station_id AND s.tenant_id = l.tenant_id
      LEFT JOIN work_level_venues o ON o.level_id = l.id AND o.venue_id = ${venueId} AND o.tenant_id = l.tenant_id
     WHERE l.tenant_id = ${tenantId} ${id ? tx`AND l.id = ${id}` : tx``}
     ORDER BY s.sort_order NULLS LAST, lower(s.name), lower(COALESCE(i.name, r.name)), l.state`
}

const recipeOf = l => (l.recipe_id ? { id: l.recipe_id, name: l.name, kind: l.recipe_kind, yield_qty: l.yield_qty, yield_unit: l.yield_unit, loss_pct: l.loss_pct } : null)

export async function loadPrepList(tx, tenantId, venueId, { now = new Date() } = {}) {
  const clock = await venueClock(tx, tenantId, venueId)
  const day = tradingDay(now, clock.zone, clock.day_starts_at)
  const levels = (await loadLevels(tx, tenantId, venueId)).filter(l => l.is_active)
  if (!levels.length) return { day, ...clock, levels: 0, lines: [] }
  const dates = datesFrom(day, AHEAD_DAYS)
  const [keeps, rows, open] = await Promise.all([loadKeeps(tx, tenantId), loadReady(tx, tenantId, venueId, { now, things: levels.map(l => l.item_id || l.recipe_id) }), openDatesOrNull(tx, tenantId, venueId, dates)])
  // No opening hours set up: every day counts as open.
  const isOpen = d => !open || open.includes(d)
  const lines = levels.flatMap(l => {
    const keep = keepFor({ kind: l.item_id ? 'item' : 'recipe', id: l.item_id || l.recipe_id, shelf_life_hours: l.shelf_life_hours }, l.state, keeps)
    return prepLines({ level: atVenue(l), keep, rows, recipe: recipeOf(l), now, isOpen, ...clock }).map(line => ({
      level_id: l.id, item_id: l.item_id, recipe_id: l.recipe_id, name: l.name, state: l.state, station_id: l.station_id, station: l.station, station_colour: l.station_colour,
      each_qty: l.each_qty, each_unit: l.each_unit, kept_as_stock: l.kept_as_stock, wait_mins: l.state === 'made' ? 0 : keep?.ready_after_mins || 0, weekday: weekdayOf(line.day), ...line,
    }))
  })
  return { day, ...clock, levels: levels.length, lines }
}

/**
 * What sales say to have ready at a venue, a level each. An item is used as
 * dishes sell; a prep recipe only where it is kept as stock, as sales take its
 * ingredients otherwise. The days ahead are usageAhead()'s, as the suggested
 * order reads them. why: null, or what stops it: 'size' (nobody said what a
 * container holds), 'not_kept', 'no_sales'.
 */
export async function loadSuggested(tx, tenantId, venueId, { now = new Date() } = {}) {
  const clock = await venueClock(tx, tenantId, venueId)
  const levels = (await loadLevels(tx, tenantId, venueId)).filter(l => l.is_active)
  // A batch has sales of its own from the first whole day it was kept: before that its ingredients were used.
  // The venue's own day: kept at 1 in the morning is still the day before.
  const counted = new Map((await tx`
    SELECT i.id AS thing, i.id AS item_id, i.base_unit, NULL::timestamptz AS held_from FROM inv_items i WHERE i.tenant_id = ${tenantId} AND i.id = ANY(${levels.filter(l => l.item_id).map(l => l.item_id)}::uuid[])
    UNION ALL
    SELECT b.recipe_id, b.item_id, i.base_unit, b.held_from FROM stock_batches b JOIN inv_items i ON i.id = b.item_id AND i.tenant_id = b.tenant_id
     WHERE b.tenant_id = ${tenantId} AND b.held_until IS NULL AND b.recipe_id = ANY(${levels.filter(l => l.recipe_id).map(l => l.recipe_id)}::uuid[])`).map(({ held_from, ...r }) => [r.thing, { ...r, since: held_from && addDays(tradingDay(held_from, clock.zone, clock.day_starts_at), 1) }]))
  const asked = levels.map(l => {
    const item = counted.get(l.item_id || l.recipe_id)
    const size = item ? containerBase(l, item.base_unit, recipeOf(l)) : null
    return { level: l, item, size, why: !item ? 'not_kept' : !size ? 'size' : null }
  })
  const ids = [...new Set(asked.filter(a => !a.why).map(a => a.item.item_id))]
  // To the end of next week: the weeks the nightly sales forecast has made. A day past them is worked out from years of sales.
  const today = tradingDay(now, clock.zone, clock.day_starts_at)
  const last = addDays(nightlyWeeks(today).at(-1), 6)
  const ahead = ids.length ? await usageAhead(tx, tenantId, { venueId, ids, days: datesFrom(today, 14).filter(d => d <= last), now }) : null
  return asked.map(({ level: l, item, size, why }) => {
    const f = why ? null : ahead.forecastOf(item)
    // What it was worked out for goes with it: a size changed since makes it wrong.
    const says = { level_id: l.id, each_qty: l.each_qty, each_unit: l.each_unit }
    if (f?.has_history) return { ...says, why: null, ...suggestAmounts(f.days, size) }
    return { ...says, why: why || (item.since > historyDays(today)[0] ? 'kept_lately' : 'no_sales'), week: null, days: {} }
  })
}
