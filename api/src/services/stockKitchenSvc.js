// src/services/stockKitchenSvc.js
//
// A central kitchen that supplies the venues (inventory.central-kitchen,
// migration 420; docs/INVENTORY.md 6.5). The rules are shared/centralKitchen.js;
// this reads and keeps them. A venue asks through routes/purchasingKitchen.js,
// the kitchen works from routes/stockKitchen.js, and food goes as a transfer
// (routes/stockTransfers.js) with the request's id on it.
//
//   KITCHEN_COLS, kitchenView(row)
//   kitchensFor(tx, tenantId, venueId)     the kitchens that supply a venue now: { id, venue_id, name, timezone, settings }
//   suppliedTo(tx, tenantId, venueId, itemIds)  Map item -> the kitchen's name: what comes to a venue from a kitchen
//   suppliedItems(tx, tenantId, kitchenId) [{ item_id, name, base_unit, keep_base, since }] in order, those in use
//   loadAsks(tx, tenantId, pick)           requests with their lines, transfers and both ends' names; pick: { ids } or
//                                          { from | to, open, since } (since: open ones, and the rest from that day on)
//   askedFor(tx, tenantId, venueId, itemIds, { today, exceptAskId })  what a venue asked for that isn't sent, its day not over
//   lockAsk(tx, tenantId, id), settleAsk(tx, tenantId, id, close)
//   isCentralKitchen(tx, tenantId, venueId), kitchenHolds(tx, tenantId, itemIds)
//
// A request is locked before its transfer, everywhere.

import { httpError } from '../middleware/error.js'
import { wholeGroup } from '../config/venueLimit.js'
import { anySent, askLines, askState, changeProblem, SHORT_TOLD_HOURS } from '../../../shared/centralKitchen.js'

/** A kitchen's days under a supplier's names, as shared/procurement.js reads them. */
export const kitchenSettings = k => ({
  delivery_days: (k.delivery_days || []).map(Number), lead_days: k.lead_days, cutoff_time: k.cutoff_time ? String(k.cutoff_time).slice(0, 5) : null,
})

export async function kitchensFor(tx, tenantId, venueId) {
  const [rows, names] = await Promise.all([
    tx`SELECT k.id, k.venue_id, k.delivery_days, k.lead_days, k.cutoff_time
         FROM central_kitchens k JOIN central_kitchen_venues kv ON kv.kitchen_id = k.id AND kv.tenant_id = k.tenant_id AND kv.venue_id = ${venueId}
        WHERE k.tenant_id = ${tenantId} AND k.is_active`,
    // The kitchen by its name and clock: the one thing of it someone limited to the venue is told.
    wholeGroup(tx, () => tx`SELECT v.id, v.name, v.timezone FROM central_kitchens k JOIN venues v ON v.id = k.venue_id AND v.tenant_id = k.tenant_id
                             WHERE k.tenant_id = ${tenantId} AND v.is_active`),
  ])
  const of = new Map(names.map(n => [n.id, n]))
  return rows.filter(k => of.has(k.venue_id))
    .map(k => ({ id: k.id, venue_id: k.venue_id, name: of.get(k.venue_id).name, timezone: of.get(k.venue_id).timezone, settings: kitchenSettings(k) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function suppliedTo(tx, tenantId, venueId, itemIds) {
  if (!itemIds.length) return new Map()
  const kitchens = await kitchensFor(tx, tenantId, venueId)
  if (!kitchens.length) return new Map()
  const name = new Map(kitchens.map(k => [k.id, k.name]))
  const rows = await tx`SELECT item_id, kitchen_id FROM central_kitchen_items
                         WHERE tenant_id = ${tenantId} AND kitchen_id = ANY(${[...name.keys()]}::uuid[]) AND item_id = ANY(${itemIds}::uuid[])`
  return new Map(rows.map(r => [r.item_id, name.get(r.kitchen_id)]))
}

/** since: for a kept batch, the first whole day it was kept: before it, its history is its ingredients'. */
export function suppliedItems(tx, tenantId, kitchenId) {
  return tx`
    SELECT s.item_id, i.name, i.base_unit, s.keep_base::float8 AS keep_base, i.prep_recipe_id,
           (SELECT (max(b.held_from)::date + 1)::text FROM stock_batches b WHERE b.item_id = i.id AND b.tenant_id = i.tenant_id AND b.held_until IS NULL) AS since
      FROM central_kitchen_items s JOIN inv_items i ON i.id = s.item_id AND i.tenant_id = s.tenant_id AND i.is_active
     WHERE s.tenant_id = ${tenantId} AND s.kitchen_id = ${kitchenId} ORDER BY s.sort_order, lower(i.name)`
}

export async function isCentralKitchen(tx, tenantId, venueId) {
  const [k] = await tx`SELECT 1 FROM central_kitchens WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active`
  return !!k
}

export async function loadAsks(tx, tenantId, { ids = null, from = null, to = null, since = null }) {
  const asks = await tx`
    SELECT a.id, a.kitchen_id, a.from_venue_id, a.to_venue_id, a.day::text AS day, a.note, a.version, a.asked_at, a.asked_by, a.changed_at, a.changed_by,
           a.cancelled_at, a.cancelled_by, a.settled_at, a.closed_at, a.closed_by, a.closed_note, a.closed_with
      FROM kitchen_asks a
     WHERE a.tenant_id = ${tenantId}
       ${ids ? tx`AND a.id = ANY(${ids}::uuid[])` : tx`AND ${from ? tx`a.from_venue_id = ${from}` : tx`a.to_venue_id = ${to}`}
         AND (a.day >= ${since}::date OR a.closed_at > now() - make_interval(hours => ${SHORT_TOLD_HOURS}) OR (a.cancelled_at IS NULL AND a.closed_at IS NULL AND a.settled_at IS NULL))`}
     ORDER BY a.day, a.asked_at`
  if (!asks.length) return []
  const all = asks.map(a => a.id)
  const [lines, sent, venues] = await Promise.all([
    tx`SELECT l.ask_id, l.item_id, i.name, i.base_unit, i.prep_recipe_id, l.qty::float8 AS qty, l.unit, l.qty_base::float8 AS qty_base
         FROM kitchen_ask_lines l JOIN inv_items i ON i.id = l.item_id AND i.tenant_id = l.tenant_id
        WHERE l.tenant_id = ${tenantId} AND l.ask_id = ANY(${all}::uuid[]) ORDER BY l.sort_order, lower(i.name)`,
    tx`SELECT t.ask_id, t.id, t.number, t.status, t.sent_at,
              json_agg(json_build_object('item_id', l.item_id, 'qty_base', l.qty_base::float8, 'received_base', l.received_base::float8)) AS lines
         FROM stock_transfers t JOIN stock_transfer_lines l ON l.transfer_id = t.id AND l.tenant_id = t.tenant_id
        WHERE t.tenant_id = ${tenantId} AND t.ask_id = ANY(${all}::uuid[]) GROUP BY t.id ORDER BY t.sent_at`,
    wholeGroup(tx, () => tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId} AND id = ANY(${[...new Set(asks.flatMap(a => [a.from_venue_id, a.to_venue_id]))]}::uuid[])`),
  ])
  const name = new Map(venues.map(v => [v.id, v.name]))
  return asks.map(a => {
    const transfers = sent.filter(t => t.ask_id === a.id)
    const own = askLines(lines.filter(l => l.ask_id === a.id), transfers)
    return { ...a, from_name: name.get(a.from_venue_id), to_name: name.get(a.to_venue_id), transfers, lines: own, state: askState(a, own, transfers) }
  })
}

/** What someone is shown of a request. settings and now (the kitchen's clock): whether its venue can still change it. */
export function askView(a, { settings = null, now = null } = {}) {
  const why = settings ? changeProblem(a, a.lines, settings, now, a.from_name) : null
  const sent = anySent(a.lines, a.transfers)
  return {
    id: a.id, kitchen_id: a.kitchen_id, from_name: a.from_name, to_name: a.to_name, day: a.day, note: a.note, version: a.version, state: a.state,
    asked_at: a.asked_at, asked_by: a.asked_by, changed_at: a.changed_at, changed_by: a.changed_by, cancelled_at: a.cancelled_at, cancelled_by: a.cancelled_by,
    closed_at: a.closed_at, closed_by: a.closed_by, closed_note: a.closed_note, settled_at: a.settled_at,
    lines: a.lines.map(({ ask_id, prep_recipe_id, ...l }) => l),
    transfers: a.transfers.map(({ id, number, status, sent_at }) => ({ id, number, status, sent_at })),
    ...(settings ? { can_change: !why, why_not: why, can_cancel: !a.cancelled_at && !a.closed_at && !sent } : {}),
  }
}

/** -> Map item -> [{ day, qty }], for loadIncoming(): a request whose day is over hides no need. */
export async function askedFor(tx, tenantId, venueId, itemIds, { today, exceptAskId = null }) {
  const open = await tx`SELECT id FROM kitchen_asks WHERE tenant_id = ${tenantId} AND to_venue_id = ${venueId} AND day >= ${today}::date
                           AND cancelled_at IS NULL AND closed_at IS NULL AND settled_at IS NULL AND (${exceptAskId}::uuid IS NULL OR id <> ${exceptAskId}::uuid)`
  const out = new Map()
  if (!open.length) return out
  const want = new Set(itemIds)
  for (const a of await loadAsks(tx, tenantId, { ids: open.map(o => o.id) })) {
    for (const l of a.lines) if (want.has(l.item_id) && l.to_send_base > 0) out.set(l.item_id, [...(out.get(l.item_id) || []), { day: a.day, qty: l.to_send_base }])
  }
  return out
}

export async function lockAsk(tx, tenantId, id) {
  const [a] = await tx`SELECT id, from_venue_id, to_venue_id, day::text AS day, version, cancelled_at, closed_at, closed_with FROM kitchen_asks WHERE id = ${id} AND tenant_id = ${tenantId} FOR UPDATE`
  if (!a) throw httpError(404, 'Request not found')
  return a
}

export const changedMeanwhile = what => httpError(409, what + ' was changed, or some of it was sent, while you had it open. Look at it again first.', { code: 'changed_meanwhile' })

/**
 * After a transfer of a request was sent, changed or cancelled, under lockAsk(): whether all of it is sent now.
 * close: { by, transferId } when whoever sends says this is all; reopen: a transfer cancelled, whose word goes with it.
 */
export async function settleAsk(tx, tenantId, id, { close = null, reopen = null } = {}) {
  const [a] = await loadAsks(tx, tenantId, { ids: [id] })
  const all = a.lines.every(l => l.to_send_base <= 0)
  await tx`
    UPDATE kitchen_asks SET version = version + 1, settled_at = CASE WHEN ${all} THEN COALESCE(settled_at, now()) END
      ${close && !all ? tx`, closed_at = now(), closed_by = ${close.by}, closed_with = ${close.transferId}` : tx``}
      ${reopen && a.closed_with === reopen ? tx`, closed_at = NULL, closed_by = NULL, closed_with = NULL` : tx``}
     WHERE id = ${id} AND tenant_id = ${tenantId}`
}

/**
 * Why items can't be merged, or stopped being kept: a kitchen supplies one, one is asked for and not sent, or on
 * its way for a request (cancelling that transfer would open the request again). -> words or null
 */
export async function kitchenHolds(tx, tenantId, itemIds) {
  const [s] = await wholeGroup(tx, () => tx`
    SELECT i.name, v.name AS kitchen, true AS supplied FROM central_kitchen_items c JOIN central_kitchens k ON k.id = c.kitchen_id AND k.tenant_id = c.tenant_id
      JOIN venues v ON v.id = k.venue_id AND v.tenant_id = k.tenant_id JOIN inv_items i ON i.id = c.item_id AND i.tenant_id = c.tenant_id
     WHERE c.tenant_id = ${tenantId} AND c.item_id = ANY(${itemIds}::uuid[])
    UNION ALL
    SELECT i.name, v.name, false FROM kitchen_ask_lines l JOIN kitchen_asks a ON a.id = l.ask_id AND a.tenant_id = l.tenant_id
      JOIN venues v ON v.id = a.from_venue_id AND v.tenant_id = a.tenant_id JOIN inv_items i ON i.id = l.item_id AND i.tenant_id = l.tenant_id
     WHERE l.tenant_id = ${tenantId} AND l.item_id = ANY(${itemIds}::uuid[]) AND a.cancelled_at IS NULL
       AND ((a.closed_at IS NULL AND a.settled_at IS NULL) OR EXISTS (SELECT 1 FROM stock_transfers t WHERE t.ask_id = a.id AND t.tenant_id = a.tenant_id AND t.status = 'sent'))
     LIMIT 1`)
  if (!s) return null
  return s.supplied ? `${s.name} is supplied by ${s.kitchen}: take it off what it supplies first (Stock, Settings, Central kitchen).`
    : `${s.name} is asked for from ${s.kitchen} and not sent, or not received, yet: finish or close that request first (Stock, Kitchen).`
}
