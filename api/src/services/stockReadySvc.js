// src/services/stockReadySvc.js
//
// How long food keeps and the containers of it with their dates
// (docs/PROCESS_FLOWS.md 4.7, migration 450). The rules are
// shared/foodKeeps.js's; what is here loads and keeps the rows.
//
//   loadKeeps(tx, tenantId)                  every food_keeps row with its item's or recipe's name
//   venueClock(tx, tenantId, venueId)        { zone, day_starts_at }
//   loadReady(tx, tenantId, venueId, { ids, logId, things })   the venue's containers: open ones not long past,
//                                            and those ended in the last day; or the ones named. things: every one of
//                                            those items and recipes, however many
//   addContainers(tx, tenantId, row, n, mark)   n rows of one save -> log_id
//   batchContainers(tx, tenantId, batch, n)  the containers a prep batch went into, with its allergens (routes/stockProduction.js)
//   endBatch(tx, tenantId, productionId, by) they end with the batch when it is undone

import { randomUUID } from 'node:crypto'
import { FORGET_DAYS } from '../../../shared/foodKeeps.js'
import { readyLabel } from '../../../shared/foodLabels.js'
import { loadAllergenCtx } from './allergenCheckSvc.js'

const MAX_ROWS = 500
const DAY_MS = 86400_000

export async function loadKeeps(tx, tenantId) {
  return tx`
    SELECT k.id, k.item_id, k.recipe_id, k.state, k.ready_after_mins, k.keeps_mins, k.counted_from, k.end_of_day, k.top_up, k.updated_by, k.updated_at,
           COALESCE(i.name, r.name) AS name
      FROM food_keeps k
      LEFT JOIN inv_items i ON i.id = k.item_id AND i.tenant_id = k.tenant_id
      LEFT JOIN recipes r ON r.id = k.recipe_id AND r.tenant_id = k.tenant_id
     WHERE k.tenant_id = ${tenantId} ORDER BY lower(COALESCE(i.name, r.name)), k.state`
}

export async function venueClock(tx, tenantId, venueId) {
  const [v] = await tx`
    SELECT v.timezone, ps.day_starts_at::text AS day_starts_at FROM venues v
      LEFT JOIN pos_settings ps ON ps.venue_id = v.id AND ps.tenant_id = v.tenant_id
     WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId}`
  return { zone: v?.timezone || 'Europe/London', day_starts_at: v?.day_starts_at || '04:00' }
}

/** Containers, soonest use-by first, then those ended. One nobody tapped goes off the list FORGET_DAYS after its time. */
export async function loadReady(tx, tenantId, venueId, { ids = null, logId = null, things = null, now = new Date() } = {}) {
  const ago = days => new Date(now.getTime() - days * DAY_MS)
  return tx`
    SELECT w.id, w.log_id, w.item_id, w.recipe_id, w.production_id, w.from_id, w.name, w.state, w.created_at, w.started_at, w.ready_at, w.use_by, w.use_by_from, w.not_after, w.top_up,
           w.contains, w.may_contain, w.allergens_known, w.holds_qty::float8 AS holds_qty, w.holds_unit, w.made_by, w.ended_at, w.ended_how, w.ended_by, f.name AS from_name, f.state AS from_state
      FROM work_ready w LEFT JOIN work_ready f ON f.id = w.from_id AND f.tenant_id = w.tenant_id
     WHERE w.tenant_id = ${tenantId} AND w.venue_id = ${venueId}
       ${ids ? tx`AND w.id = ANY(${ids}::uuid[])`
         : logId ? tx`AND w.log_id = ${logId}`
         : tx`AND (w.ended_at > ${ago(1)} OR (w.ended_at IS NULL AND CASE WHEN w.use_by IS NULL THEN w.created_at > ${ago(FORGET_DAYS.undated)} ELSE w.use_by > ${ago(FORGET_DAYS.past)} END))`}
       ${things ? tx`AND (w.item_id = ANY(${things}::uuid[]) OR w.recipe_id = ANY(${things}::uuid[]))` : tx``}
     ORDER BY w.ended_at NULLS FIRST, COALESCE(w.use_by, w.not_after) NULLS LAST, lower(w.name), w.created_at, w.id LIMIT ${things ? null : MAX_ROWS}`
}

/** n containers of one save. Only the first carries the save's key, so the same save sent twice finds it (savedBefore()). */
export async function addContainers(tx, tenantId, row, n, mark = {}) {
  const log_id = randomUUID()
  const none = { save_key: null, save_hash: null }
  const rows = Array.from({ length: n }, (_, i) => ({ tenant_id: tenantId, log_id, ...row, ...(i ? none : { ...none, ...mark }) }))
  await tx`INSERT INTO work_ready ${tx(rows, 'tenant_id', 'log_id', 'venue_id', 'item_id', 'recipe_id', 'production_id', 'from_id', 'name', 'state', 'started_at', 'day',
    'ready_at', 'use_by', 'use_by_from', 'not_after', 'contains', 'may_contain', 'allergens_known', 'top_up', 'holds_qty', 'holds_unit', 'made_by', 'save_key', 'save_hash')}`
  return log_id
}

/** What a label says a container holds, as its row keeps it. */
export const heldOn = ({ contains, may_contain, allergens_known }) => ({ contains, may_contain, allergens_known })

/** The containers of a prep batch just logged, its amount shared over them. One logged late, past its use-by already, has none left to find. */
export async function batchContainers(tx, tenantId, b, n) {
  if (b.use_by && new Date(b.use_by) <= new Date()) return null
  const { ctx } = await loadAllergenCtx(tx, tenantId)
  const label = readyLabel({ thing: { kind: 'recipe', id: b.recipe_id, name: b.name }, state: 'made', started_at: b.made_at, dates: { ready_at: null, use_by: b.use_by, missing: [], bad: false } }, b.venue_id, ctx)
  const each = Math.round((b.qty_base / n) * 1000) / 1000
  return addContainers(tx, tenantId, {
    venue_id: b.venue_id, item_id: null, recipe_id: b.recipe_id, production_id: b.id, from_id: null, name: b.name, state: 'made', started_at: b.made_at, day: b.day,
    ready_at: null, use_by: b.use_by, use_by_from: b.use_by ? 'keeps' : null, not_after: null, ...heldOn(label), top_up: null, holds_qty: each > 0 ? each : null, holds_unit: each > 0 ? b.base_unit : null, made_by: b.made_by,
  }, n)
}

export const endBatch = (tx, tenantId, productionId, by) => tx`
  UPDATE work_ready SET ended_at = now(), ended_how = 'undone', ended_by = ${by}
   WHERE production_id = ${productionId} AND tenant_id = ${tenantId} AND ended_at IS NULL`
