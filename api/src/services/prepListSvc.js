// src/services/prepListSvc.js
//
// Today's prep and thaw list (docs/PROCESS_FLOWS.md step 8, migration 451). The
// rule is shared/prepList.js's; what is here loads the rows for it.
//
//   loadLevels(tx, tenantId, venueId, { id })   the group's levels with this venue's own and its last count, in the stations' order
//   loadPrepList(tx, tenantId, venueId, { now })   { day, zone, day_starts_at, levels, lines }: today's lines, a station at a time

import { atVenue, prepLines, weekdayOf } from '../../../shared/prepList.js'
import { keepFor, tradingDay } from '../../../shared/foodKeeps.js'
import { openDatesOrNull } from './openDays.js'
import { loadKeeps, loadReady, venueClock } from './stockReadySvc.js'

const DAY_MS = 86400_000
// As far ahead as prepLines() looks.
const AHEAD_DAYS = 32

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
  const dates = Array.from({ length: AHEAD_DAYS }, (_, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * DAY_MS).toISOString().slice(0, 10))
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
