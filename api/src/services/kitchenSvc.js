// src/services/kitchenSvc.js
//
// Kitchen screens (KDS), cloud side. docs/POS.md section 9; the rules are in
// shared/pos/kitchen.js and run inside the sequencer (services/posSvc.js).
//
//   loadKitchenConfig()     what the sequencer's kitchen rules need (stations,
//                           every flow the venue may use with its links,
//                           courses, tables, staff, revenue centres); which
//                           flow is in use is the sequencer's state
//                           (flowState(), the store's venueState().flow)
//   kitchenConfigNow()      the same with the flow in use (withFlowInUse()),
//                           for pages that route dishes outside the sequencer
//   kdsConfig()             what a kitchen screen downloads (/pos-api/config),
//                           with the screen designs its venue's screens draw
//                           (looks, look_default; migration 355)
//   checkKdsDesign() / screensOnDesigns() / venueSections() / designSectionNames()
//                           kitchen screen designs (kds_designs, migration
//                           355; routes/kitchenDesigns.js): a screen's pick
//                           checked, the screens on each design, the
//                           sections a venue's dish names are coloured by,
//                           and every section name the designer offers
//   loadFlows() / ensureFlows() / activeFlowOf()
//                           a venue's kitchen flows (migration 177): its own,
//                           then the ones shared by every location (migration
//                           192), and the one in use
//                           (pos_settings.kds_active_flow_id, else the first)
//   flowsWithLinks() / loadFlow() / flowPlace()
//                           flows' links at a venue: a shared flow's named
//                           boxes and filters become the venue's stations,
//                           streams and tills (resolveSharedFlow())
//   flowState() / flowInUseNow()
//                           the flow in use as kept in pos_settings (raw), and
//                           with "the first" named (kitchen sync, the hub's sync)
//   pinActiveFlows()        writes down each venue's flow in use before shared
//                           flows are added, moved or deleted, so no venue's
//                           "first flow" changes under it
//   switchFlow()            put another flow in use (Store tech, or a kitchen
//                           screen's PUT /pos-api/kitchen/flow): the event
//                           kitchen.flow_switched, decided by the sequencer
//                           like a kitchen screen's own (29 Nov 2026), so
//                           dishes sent after it follow it and dishes already
//                           sent keep their way (item.route); pos_settings is
//                           its projection
//   kitchenSync()           kitchen orders since a sequence number, and the
//                           flow in use
//   submitServerEvent()     a kitchen event made by the server (online orders,
//                           a switch from Store tech)
//   kitchenOnOnlineOrder()  called by orderSvc after an online order changes:
//                           accepted -> into the kitchen, ready / completed /
//                           cancelled -> the kitchen follows; safe to call
//                           again (one ticket per order: kds_orders.id
//                           'web-' + the order's id), so orderSvc's catch-up
//                           sweep (catchUpOnlineOrders()) calls it too
//   onlineMoves() / applyOnlineMoves()
//                           online and GloriaFood orders the kitchen just
//                           finished or handed over, and moving them on
//                           (after kitchen events in routes/posApi.js, and
//                           the catch-up sweep); safe to run again
//   kitchenOnGloriaFood()   the same for GloriaFood orders (migration 178),
//                           called after orders are stored (push, poll) and
//                           after a board move; gloriaFoodTypes() is which
//                           order type each GloriaFood type goes to
//   kitchenPrintsDue()      the minute sweep: orders for later print at the
//                           kitchen printers when their time comes (migration 191)
//   announceKitchen()       tell the venue's screens to sync
//   boardFor()              order ready board numbers for a venue (all
//                           counter / online orders, and per board station)
//   kitchenTestToken() / readKitchenTestToken() / kitchenTestData()
//                           the kitchen test bench's signed link and what it
//                           works from (pos/src/kitchen/Bench.jsx)
//   kitchenLiveToken() / readKitchenLiveToken() / kitchenLiveData()
//                           the live kitchen view's signed link and what it
//                           works from (pos/src/kitchen/Live.jsx): the venue's
//                           real kitchen screens, with kitchenSync() for orders
//   saveDishTimes()         kitchen dish times (migration 322): an order's rows in
//                           kds_dish_times replaced from dishTimes()
//                           (shared/pos/kitchenTimes.js)
//   keepDishTimes()         saveDishTimes() for the Postgres store's
//                           saveKitchenOrders() in the sequencer's transaction,
//                           in a savepoint: a dish times problem never refuses a tap
//   backfillDishTimes()     the same for orders kept before (dish_times_v below
//                           DISH_TIMES_V), run by the kitchen-dish-times job
//   loadPrepTimes()         prep times (migration 323, kds_prep_times): the
//                           time used for each dish at each prep station (set,
//                           else learned from PREP_LEARN_MIN dishes), for a
//                           Finish together Sleeper (the config's prep_times)
//   learnPrepTimes() / learnAllPrepTimes()
//                           the learned times: the median of each dish's own
//                           times (kds_dish_times) over PREP_LEARN_DAYS trading
//                           days, on demand and every night (kitchen-prep-times job)
//   prepTimesView() / savePrepTimes()
//                           Store tech's Prep times card and the Sleeper's
//                           editor: the times, the dishes each station and
//                           each Sleeper gets, and the times typed by a person
//
// Every query filters tenant_id itself.

import { withTenant, systemSql, withSystem } from '../config/db.js'
import { itemType, showsInKitchen } from '../../../shared/catalogue.js'
import { broadcast } from '../config/ws.js'
import { httpError } from '../middleware/error.js'
import { travelOf } from '../../../shared/delivery.js'
import { ulid } from '../../../shared/pos/ids.js'
import {
  onlineOrderId, gloriaFoodOrderId, stationSettings, boardFeed, STALE_HOURS, BUMP_KINDS, resolveSharedFlow,
  usedPrepSecs, finishAfter, dishRoute, dealPicks, togetherBefore, PREP_LEARN_DAYS, PREP_LEARN_MIN,
  KITCHEN_FLOW_SWITCH, withFlowInUse, flowReadyForScreens, linksInUse, offStations, offNames,
} from '../../../shared/pos/kitchen.js'
import { businessDate } from '../../../shared/pos/reports.js'
import { typeLabel as gfTypeLabel } from '../../../shared/gloriafood.js'
import { gloriaFoodTypes, GF_TYPES } from './gloriafoodMappingSvc.js'
import { createHash } from 'node:crypto'
import { makeLink, readLink } from './previewLinks.js'
import { printLayouts, designLayouts } from './printDesignSvc.js'
import { hasPrinters, printsDue } from '../../../shared/pos/kitchenPrint.js'
import { sectionKey } from '../../../shared/pos/kitchenColours.js'
import { normaliseKitchenLook, screenLook } from '../../../shared/pos/kitchenLook.js'
import { resolveTimers, timerResults, timerLabel } from '../../../shared/pos/kitchenTimers.js'
import { pullTimes } from '../../../shared/pos/pullTimes.js'
import { dishTimes } from '../../../shared/pos/kitchenTimes.js'
import { orderBoardScreens } from './screenSvc.js'
import { screensOrigin } from './platformHost.js'

const by = (rows, f = r => r) => Object.fromEntries(rows.map(r => [r.id, f(r)]))

export async function loadStations(tx, tenantId, venueId, { activeOnly = true } = {}) {
  return tx`
    SELECT id, name, kind, colour, settings, sort_order, is_active FROM kds_stations
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ${activeOnly ? tx`AND is_active` : tx``}
     ORDER BY sort_order, name`
}

/**
 * A venue's kitchen flows in their order: its own, then the shared ones
 * (venue_id NULL, migration 192). [{ id, name, layout, sort_order,
 * off_station_ids, shared, boxes, box_links, timers }]
 */
export async function loadFlows(tx, tenantId, venueId) {
  return tx`
    SELECT id, name, layout, sort_order, off_station_ids, venue_id IS NULL AS shared, boxes, box_links, timers FROM kds_flows
     WHERE tenant_id = ${tenantId} AND (venue_id = ${venueId} OR venue_id IS NULL)
     ORDER BY (venue_id IS NULL), sort_order, created_at, id`
}

/** The venue's flows, making the first one ("Main flow") when there are none, shared ones included. */
export async function ensureFlows(tx, tenantId, venueId) {
  const flows = await loadFlows(tx, tenantId, venueId)
  if (flows.length) return flows
  await tx`
    INSERT INTO kds_flows (tenant_id, venue_id, name) VALUES (${tenantId}, ${venueId}, 'Main flow')
    ON CONFLICT DO NOTHING`
  return loadFlows(tx, tenantId, venueId)
}

/** The flow in use: the one pos_settings names, else the first. */
export function activeFlowOf(flows, activeId) {
  return flows.find(f => f.id === activeId) || flows[0] || null
}

/**
 * What a shared flow's names are matched against at a venue: its stations
 * (as given), revenue streams and tills / kiosks.
 */
export async function flowPlace(tx, tenantId, venueId, stations) {
  const [streams, devices] = await Promise.all([
    // Ordered, so two with one name always match the same way (device rows
    // move in a scan whenever a device calls in).
    tx`SELECT id, name FROM pos_revenue_streams WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY name, id`,
    tx`SELECT id, name FROM pos_devices
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind IN ('terminal', 'kiosk') AND revoked_at IS NULL
        ORDER BY name, id`,
  ])
  return { stations, streams, devices }
}

/**
 * Flows with their links at the venue: [{ ...flow, links: [{ id, from, to,
 * targets, exclude, always }] }] in the order given. stations: all of the
 * venue's (loadStations() with activeOnly false): a link through one switched
 * off stays while it leads on to one in use (linksInUse()), for
 * nextStations() to pass it, which needs cfg.off. flows: rows from
 * loadFlows() (loaded when not given). The venue's own flows' links come in
 * one query; a shared flow is resolved at the venue: place = flowPlace()
 * (loaded once when a shared flow needs it).
 */
export async function flowsWithLinks(tx, tenantId, venueId, stations, { flows = null, place = null } = {}) {
  const list = flows || await loadFlows(tx, tenantId, venueId)
  const own = list.filter(f => !f.shared).map(f => f.id)
  const rows = own.length ? await tx`
    SELECT flow_id, id, from_station_id AS "from", to_station_id AS "to", targets, exclude, always
      FROM kds_flow_edges WHERE tenant_id = ${tenantId} AND flow_id = ANY(${own}::uuid[])
     ORDER BY flow_id, sort_order, created_at, id` : []
  const at = list.some(f => f.shared) ? (place || await flowPlace(tx, tenantId, venueId, stations)) : null
  return list.map(f => ({
    ...f,
    links: linksInUse(f.shared
      ? resolveSharedFlow({ boxes: f.boxes, links: f.box_links }, at).links
      : rows.filter(r => r.flow_id === f.id).map(({ flow_id, ...l }) => l), stations),
  }))
}

/**
 * One flow's links, as flowsWithLinks(): [{ id, from, to, targets, exclude, always }].
 * flow is a row from loadFlows() (or an id of the venue's own flow). A shared
 * flow is resolved at the venue: place = flowPlace() (loaded when not given).
 */
export async function loadFlow(tx, tenantId, flow, stations, { venueId = null, place = null } = {}) {
  if (!flow) return []
  const row = typeof flow === 'string' ? { id: flow, shared: false } : flow
  const [out] = await flowsWithLinks(tx, tenantId, venueId, stations, { flows: [row], place })
  return out.links
}

/**
 * Before shared flows change (added, moved, deleted): every venue whose flow
 * in use is "the first" gets it written down, so it doesn't change under it.
 */
export async function pinActiveFlows(tx, tenantId) {
  const rows = await tx`
    SELECT ps.venue_id,
           (SELECT f.id FROM kds_flows f
             WHERE f.tenant_id = ps.tenant_id AND (f.venue_id = ps.venue_id OR f.venue_id IS NULL)
             ORDER BY (f.venue_id IS NULL), f.sort_order, f.created_at, f.id LIMIT 1) AS first
      FROM pos_settings ps
     WHERE ps.tenant_id = ${tenantId} AND ps.kds_active_flow_id IS NULL`
  for (const r of rows) {
    // Only while still unnamed: a switch committed meanwhile (the sequencer's projection) stays.
    if (r.first) await tx`UPDATE pos_settings SET kds_active_flow_id = ${r.first} WHERE venue_id = ${r.venue_id} AND tenant_id = ${tenantId} AND kds_active_flow_id IS NULL`
  }
}

/**
 * The kitchen flow in use as kept (pos_settings, the projection of the
 * kitchen.flow_switched events): { id (null: the first), switched_at (ISO),
 * switched_by }. The Postgres sequencer store's venueState().flow.
 */
export async function flowState(tx, tenantId, venueId) {
  const [s] = await tx`
    SELECT kds_active_flow_id, kds_flow_switched_at, kds_flow_switched_by FROM pos_settings
     WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
  return {
    id: s?.kds_active_flow_id || null,
    switched_at: s?.kds_flow_switched_at ? new Date(s.kds_flow_switched_at).toISOString() : null,
    switched_by: s?.kds_flow_switched_by || null,
  }
}

/**
 * The flow in use as flowState() keeps it, with "the first" named (a NULL id
 * or a flow deleted since: activeFlowOf()), for kitchen screens' and the
 * venue hub's syncs: never NULL while the venue has a flow.
 */
export async function flowInUseNow(tx, tenantId, venueId) {
  const [state, flows] = await Promise.all([
    flowState(tx, tenantId, venueId),
    tx`SELECT id FROM kds_flows WHERE tenant_id = ${tenantId} AND (venue_id = ${venueId} OR venue_id IS NULL)
        ORDER BY (venue_id IS NULL), sort_order, created_at, id`,
  ])
  return { ...state, id: activeFlowOf(flows, state.id)?.id || null }
}

const stationView = s => ({ id: s.id, name: s.name, kind: s.kind, colour: s.colour, settings: stationSettings(s) })
// Stations that make a venue have a kitchen: something to bump, or a kitchen
// printer in the flow (migration 191).
export const KITCHEN_KINDS = [...BUMP_KINDS, 'printer']

/**
 * What the venue's printer boxes draw their tickets with: { venue: the
 * venue's kitchen ticket design (print_design_uses) or null for the built-in
 * one, own: { [designId]: layout } the boxes' own designs (settings.design_id,
 * 28 Nov 2026) }, every one with this venue's words and hidden blocks,
 * through designLayouts() (printDesignSvc.js) as printLayouts() does. A box's
 * id that isn't one of the company's kitchen designs (deleted, another
 * company's, a receipt design) isn't in own.
 */
async function printerDesigns(tx, tenantId, venueId, stations) {
  const boxes = stations.filter(s => s.kind === 'printer')
  if (!boxes.length) return { venue: null, own: {} }
  const [layouts, own] = await Promise.all([
    printLayouts(tx, tenantId, venueId),
    designLayouts(tx, tenantId, venueId, boxes.map(s => s.settings?.design_id), { kind: 'kitchen' }),
  ])
  return { venue: layouts.kitchen || null, own }
}

/** A printer box with its own design's layout as ticket_layout; a design that's gone is taken off (the venue's prints). */
function withDesign(v, designs) {
  if (v.kind !== 'printer' || !v.settings?.design_id) return v
  const own = designs.own[v.settings.design_id]
  return own ? { ...v, ticket_layout: own } : { ...v, settings: { ...v.settings, design_id: null } }
}

/**
 * The sequencer's kitchen config. enabled = the venue has an active station
 * with something to bump (prep, expo or runner) or a kitchen printer. A
 * printer box whose printer is gone or switched off prints nothing
 * (settings.printer_id null); ticket_layout = the venue's kitchen ticket
 * design (print designs, migration 190), and a printer box with a kitchen
 * design of its own (settings.design_id) carries that design's layout as
 * stations[id].ticket_layout (kitchenPrintJobs() uses it over the venue's;
 * the venue hub decides with this same config). A station switched off is
 * in `off` by its kind, so a dish passes it (nextStations()). flows = every flow the venue
 * may use (its own, then the shared ones, loadFlows() order) with its links
 * at the venue: [{ id, name, links }]. Which one is in use isn't here (29 Nov
 * 2026): the sequencer reads it per event from its store (venueState().flow,
 * flowState()) and routes with withFlowInUse(), so this config, and the venue
 * hub's context made from it, stays the same when the flow is switched. A
 * venue with no kitchen gets its flows with no links (a switch is still
 * decided there). prep_times = the time used for each dish at each prep
 * station in use (loadPrepTimes()), when a Sleeper in use is set to Finish
 * together (the venue hub decides holds with this same config); {} otherwise.
 * Lists end their order on a unique column: the hub's context is hashed.
 */
export async function loadKitchenConfig(tx, tenantId, venueId) {
  const all = await loadStations(tx, tenantId, venueId, { activeOnly: false }), stations = all.filter(s => s.is_active)
  const flows = await loadFlows(tx, tenantId, venueId)
  if (!stations.some(s => KITCHEN_KINDS.includes(s.kind))) {
    return { enabled: false, stations: {}, flows: flows.map(f => ({ id: f.id, name: f.name, links: [] })) }
  }
  const together = stations.some(s => s.kind === 'sleeper' && stationSettings(s).hold_mode === 'together')
  const [withLinks, courses, tables, staff, types, streams, printers, designs, prepTimes] = await Promise.all([
    flowsWithLinks(tx, tenantId, venueId, all, { flows }),
    tx`SELECT id, name, sort_order FROM pos_courses WHERE tenant_id = ${tenantId} ORDER BY id`,
    tx`SELECT id, label FROM tables WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY id`,
    tx`SELECT id, name FROM cash_staff WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY id`,
    tx`SELECT id, name FROM order_types WHERE tenant_id = ${tenantId} ORDER BY id`,
    tx`SELECT id, name FROM pos_revenue_streams WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY id`,
    stations.some(s => s.kind === 'printer')
      ? tx`SELECT id FROM pos_printers WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active ORDER BY id`
      : [],
    printerDesigns(tx, tenantId, venueId, stations),
    together ? loadPrepTimes(tx, tenantId, venueId, stations) : {},
  ])
  const live = new Set(printers.map(p => p.id))
  const view = s => {
    const v = stationView(s)
    if (v.kind === 'printer' && !live.has(v.settings.printer_id)) v.settings = { ...v.settings, printer_id: null }
    return withDesign(v, designs)
  }
  return {
    enabled: true,
    stations: by(stations, view),
    off: offStations(all),
    off_names: offNames(all),
    ticket_layout: designs.venue,
    flows: withLinks.map(f => ({ id: f.id, name: f.name, links: f.links })),
    courses: by(courses, c => ({ name: c.name, sort_order: c.sort_order })),
    tables: by(tables, t => ({ label: t.label })),
    staff: by(staff, s => ({ name: s.name })),
    order_types: by(types, t => ({ name: t.name })),
    // A kitchen order keeps its stream's name for order ready boards' filters.
    revenue_streams: by(streams, r => ({ name: r.name })),
    // Finish together Sleepers: { [stationId]: { [itemId]: seconds } }.
    prep_times: prepTimes,
  }
}

/**
 * The kitchen config with the flow in use now (cfg.flow, cfg.flow_id), for
 * what routes dishes outside the sequencer (the prep times view): the
 * sequencer's config (loadKitchenConfig()) with flowState().
 */
export async function kitchenConfigNow(tx, tenantId, venueId) {
  return withFlowInUse(await loadKitchenConfig(tx, tenantId, venueId), await flowState(tx, tenantId, venueId))
}

/** At most this many kitchen orders are read for a period's timers. */
export const TIMER_ORDERS_MAX = 20000

/**
 * The kitchen report's timers (OUTSTANDING 44.9, shared/pos/kitchenTimers.js):
 * every timer on the venue's flows (its own and the shared ones, in the
 * kitchen screens' order), each worked out over the kitchen orders sent in
 * the period (kds_orders, the venue's days from..to in tz). A dish counts
 * whichever flow sent it, so long as it passed both of the timer's points.
 * A shared flow's timer at a box the venue has no station for is listed
 * with missing: true and no figures. Returns { timers, capped }.
 */
export async function kitchenTimers(tx, tenantId, venueId, { tz, from, to }) {
  const [stations, flows, state] = await Promise.all([
    loadStations(tx, tenantId, venueId),
    loadFlows(tx, tenantId, venueId),
    flowState(tx, tenantId, venueId),
  ])
  const withTimers = flows.filter(f => (f.timers || []).length)
  if (!withTimers.length) return { timers: [], capped: false }
  const inUse = activeFlowOf(flows, state.id)?.id || null
  const place = withTimers.some(f => f.shared) ? await flowPlace(tx, tenantId, venueId, stations) : null
  const rows = await tx`
    SELECT state->'items' AS items, state->>'number' AS number
      FROM kds_orders
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
       AND created_at >= (${from}::date)::timestamp AT TIME ZONE ${tz}
       AND created_at < ((${to}::date) + 1)::timestamp AT TIME ZONE ${tz}
     ORDER BY created_at
     LIMIT ${TIMER_ORDERS_MAX + 1}`
  const capped = rows.length > TIMER_ORDERS_MAX
  const orders = capped ? rows.slice(0, TIMER_ORDERS_MAX) : rows
  const cfg = { stations: by(stations, stationView) }
  const at = new Date().toISOString()
  const out = []
  for (const f of withTimers) {
    let timers = f.timers
    let missing = []
    // A shared flow names boxes: the venue's stations of those names.
    let names = Object.fromEntries(stations.map(s => [s.id, s.name]))
    if (f.shared) {
      const r = resolveSharedFlow({ boxes: f.boxes, links: f.box_links }, place)
      ;({ timers, missing } = resolveTimers(f.timers, r.matches))
      names = { ...names, ...Object.fromEntries((f.boxes || []).map(b => [b.id, b.name])) }
    }
    const gone = new Set(missing.map(t => t.id))
    for (const t of f.timers) {
      const live = timers.find(x => x.id === t.id)
      const base = {
        flow_id: f.id, flow_name: f.name, flow_in_use: f.id === inUse, id: t.id,
        name: timerLabel(t, names), from_name: t.from === 'start' ? 'Orders in' : (names[t.from] || null), to_name: names[t.to] || null,
        from_when: t.from_when, per: t.per, target_mins: t.target_mins,
      }
      if (gone.has(t.id) || !live) { out.push({ ...base, missing: true, count: 0 }); continue }
      out.push({ ...base, missing: false, ...timerResults(orders, live, cfg, at) })
    }
  }
  return { timers: out, capped }
}

// ── Kitchen dish times (migration 322) ──────────────────────────

/**
 * The version of the dish times rule an order's rows are written with
 * (kds_orders.dish_times_v). Raise it when dishTimes() changes what it
 * writes: the backfill then rewrites every order kept before.
 *   1  28 Nov 2026, the first rule
 *   2  29 Nov 2026: how a dish was finished and when it reached the station
 *      as the kitchen kept them when it was done (item.timed), the trading
 *      day of reaching the station, a meal deal's remakes counted once
 */
export const DISH_TIMES_V = 2

const DISH_TIME_COLUMNS = [
  'tenant_id', 'venue_id', 'kitchen_order_id', 'order_number', 'order_source', 'order_type_id', 'revenue_stream_id',
  'item_key', 'part_index', 'item_id', 'item_name', 'meal_item_id', 'meal_name', 'qty', 'section_id',
  'station_id', 'station_name', 'station_kind', 'trading_day', 'hour', 'fired_at', 'reached_at', 'done_at',
  'seconds_at_station', 'asleep_seconds', 'how', 'prints', 'remade', 'recalled', 'voided', 'voided_at',
]

/**
 * Replace kitchen orders' dish times (kds_dish_times) with what dishTimes()
 * makes of them now. Inside the caller's transaction: the sequencer's (the
 * Postgres store's saveKitchenOrders(), straight after the orders are
 * saved) or the backfill's. The orders must be saved already.
 *   orders  { [id]: kitchen order }
 *   cfg     the sequencer's kitchen config (stations with kinds, names, Sleepers' delays)
 *   timeZone, dayStartsAt  the venue's clock and when its trading day starts
 *   at      the time now (the event's)
 * Returns how many rows were written.
 */
export async function saveDishTimes(tx, tenantId, venueId, orders, { cfg, timeZone, dayStartsAt, at }) {
  const list = Object.values(orders || {}).filter(o => o?.id)
  if (!list.length) return 0
  const rows = []
  for (const o of list) {
    for (const r of dishTimes(o, cfg, at, { timeZone, dayStartsAt })) {
      const row = { ...r, tenant_id: tenantId, venue_id: venueId }
      rows.push(Object.fromEntries(DISH_TIME_COLUMNS.map(c => [c, row[c] ?? null])))
    }
  }
  await tx`DELETE FROM kds_dish_times WHERE tenant_id = ${tenantId} AND kitchen_order_id = ANY(${list.map(o => o.id)}::text[])`
  // A few hundred rows a statement keeps each well under the parameter limit.
  for (let i = 0; i < rows.length; i += 400) {
    await tx`INSERT INTO kds_dish_times ${tx(rows.slice(i, i + 400), ...DISH_TIME_COLUMNS)}`
  }
  return rows.length
}

/**
 * saveDishTimes() for the sequencer (the Postgres store's
 * saveKitchenOrders()), in a savepoint: a row the table refuses, or anything
 * else that goes wrong with the dish times, is logged and leaves those orders
 * to the backfill (dish_times_v 0: the next API start writes them again),
 * and the kitchen's tap or the till's event goes ahead. Analytics never
 * refuse a bump.
 */
export async function keepDishTimes(tx, tenantId, venueId, orders, opts) {
  try {
    return await tx.savepoint(sp => saveDishTimes(sp, tenantId, venueId, orders, opts))
  } catch (err) {
    const ids = Object.values(orders || {}).map(o => o?.id).filter(Boolean)
    console.warn('[kitchen] dish times not written', venueId, ids.join(', '), err.message)
    if (ids.length) await tx`UPDATE kds_orders SET dish_times_v = 0 WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::text[])`
    return 0
  }
}

/** A venue's clock for its dish times: { timeZone, dayStartsAt } (the till's trading day, pos_settings). */
export async function dishTimesClock(tx, tenantId, venueId) {
  const [v] = await tx`
    SELECT v.timezone, s.day_starts_at FROM venues v
      LEFT JOIN pos_settings s ON s.venue_id = v.id AND s.tenant_id = v.tenant_id
     WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId}`
  return { timeZone: v?.timezone || 'Europe/London', dayStartsAt: v?.day_starts_at || '04:00' }
}

/**
 * Kitchen orders kept before their dish times were (dish_times_v below
 * DISH_TIMES_V) get them here, once: run by the kitchen-dish-times job when
 * the API starts. System mode: a venue at a time under its sequencer's lock
 * (so no event rewrites an order half way), a batch per transaction, one
 * process at a time; every query filtered by the tenant found. The venue's
 * kitchen config is today's (a station deleted since gives no rows, a
 * Sleeper's delay is the one set now). Idempotent. Returns how many orders.
 */
export async function backfillDishTimes(log, { batch = 200, max = 1e9, afterPick = null } = {}) {
  let done = 0
  // Passes in a row that found a venue but nothing left there: an event saved
  // its last ones while this waited for the venue's lock (they have their rows).
  let empty = 0
  for (;;) {
    const n = await withSystem(async tx => {
      const [lock] = await tx`SELECT pg_try_advisory_xact_lock(hashtext('kds:dish-times')) AS ok`
      if (!lock.ok) return -1
      const [v] = await tx`SELECT tenant_id, venue_id FROM kds_orders WHERE dish_times_v < ${DISH_TIMES_V} LIMIT 1`
      if (!v) return -1
      // A test's hook: what a kitchen event does between the pick and the lock.
      if (afterPick) await afterPick(v)
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'pos:' + v.venue_id}))`
      const rows = await tx`
        SELECT id, state FROM kds_orders
         WHERE tenant_id = ${v.tenant_id} AND venue_id = ${v.venue_id} AND dish_times_v < ${DISH_TIMES_V}
         ORDER BY id LIMIT ${batch}`
      const cfg = await loadKitchenConfig(tx, v.tenant_id, v.venue_id)
      const clock = await dishTimesClock(tx, v.tenant_id, v.venue_id)
      const at = new Date().toISOString()
      for (const r of rows) {
        try {
          await tx.savepoint(sp => saveDishTimes(sp, v.tenant_id, v.venue_id, { [r.id]: r.state }, { cfg, ...clock, at }))
        } catch (err) {
          // An order that can't be read is left without rows and not tried again.
          log?.warn({ err, kitchen_order_id: r.id }, 'Kitchen dish times: an order was skipped')
        }
      }
      await tx`
        UPDATE kds_orders SET dish_times_v = ${DISH_TIMES_V}
         WHERE tenant_id = ${v.tenant_id} AND id = ANY(${rows.map(r => r.id)}::text[])`
      return rows.length
    })
    // -1: another process is filling, or nothing is left anywhere.
    if (n < 0) break
    // 0: the venue picked had nothing left by the time this held its lock; try the next.
    if (n === 0 && ++empty >= 20) break
    if (n > 0) empty = 0
    done += n
    if (done >= max) break
  }
  if (done) log?.info({ orders: done }, 'Kitchen dish times filled in for orders kept before')
  return done
}

// ── Prep times (migration 323) ───────────────────────────────────
//
// How long each dish takes at each prep station, for a Sleeper set to
// Finish together (shared/pos/kitchen.js finishAfter(), decideHolds()). One
// row per venue, station and dish in kds_prep_times: learned (the median of
// the dish's own times at the station, kds_dish_times) and set (typed by a
// person, used over it). usedPrepSecs() is the one rule for which counts.

/**
 * The venue's prep times lock, until the transaction ends: every writer of
 * kds_prep_times takes it first (learnPrepTimes(), savePrepTimes()). Learning
 * upserts all the venue's rows in one statement and then clears and deletes
 * across the venue, while a save upserts its pairs one by one in the order
 * they were sent: without it the two lock the same rows in different orders
 * and Postgres aborts one (deadlock, a 500 or a venue the nightly job skips).
 */
async function lockPrepTimes(tx, venueId) {
  await tx`SELECT pg_advisory_xact_lock(hashtext(${'prep:' + venueId}))`
}

/**
 * The time used for each dish at each of these stations' prep stations (in
 * use): { [stationId]: { [itemId]: seconds } }, dishes with no time left out.
 * Ordered, so the config's version (the venue hub's) only changes with them.
 */
export async function loadPrepTimes(tx, tenantId, venueId, stations) {
  const ids = (stations || []).filter(s => s.kind === 'prep' && s.is_active !== false).map(s => s.id)
  if (!ids.length) return {}
  const rows = await tx`
    SELECT station_id, item_id, learned_secs, learned_n, set_secs FROM kds_prep_times
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND station_id = ANY(${ids}::uuid[])
     ORDER BY station_id, item_id`
  const out = {}
  for (const r of rows) {
    const secs = usedPrepSecs(r)
    if (secs == null) continue
    ;(out[r.station_id] ||= {})[r.item_id] = secs
  }
  return out
}

/**
 * The learned prep times of one venue, now: for each prep station and dish,
 * the median of the dish's own times there (kds_dish_times: finished
 * 'tapped' or 'alone', OWN_TIME_HOWS in shared/pos/kitchenTimes.js, as the
 * index kds_dish_times_own reads them; not voided; the dish's own row, not a
 * meal deal's part) over the last PREP_LEARN_DAYS trading days of the venue
 * (pos_settings day_starts_at, its time zone), and how many dishes it is
 * from. A dish with none left in the window loses its learned time; a row
 * with no time set and nothing learned goes. Inside the caller's
 * transaction (withTenant), holding the venue's prep times lock
 * (lockPrepTimes()). Returns how many station and dish times were learned.
 */
export async function learnPrepTimes(tx, tenantId, venueId, { now = new Date() } = {}) {
  await lockPrepTimes(tx, venueId)
  const at = new Date(now)
  const clock = await dishTimesClock(tx, tenantId, venueId)
  const today = businessDate(at, clock.timeZone, clock.dayStartsAt)
  const learned = await tx`
    WITH own AS (
      SELECT d.station_id, d.item_id, count(*)::int AS n,
             round(percentile_cont(0.5) WITHIN GROUP (ORDER BY d.seconds_at_station))::int AS secs
        FROM kds_dish_times d
        JOIN kds_stations s ON s.id = d.station_id AND s.tenant_id = d.tenant_id AND s.venue_id = d.venue_id AND s.kind = 'prep'
       WHERE d.tenant_id = ${tenantId} AND d.venue_id = ${venueId}
         AND d.how IN ('tapped', 'alone') AND NOT d.voided
         AND d.station_kind = 'prep' AND d.part_index IS NULL AND d.item_id IS NOT NULL
         AND d.trading_day > ${today}::date - ${PREP_LEARN_DAYS}::int
       GROUP BY d.station_id, d.item_id
    )
    INSERT INTO kds_prep_times (tenant_id, venue_id, station_id, item_id, learned_secs, learned_n, learned_at)
    SELECT ${tenantId}, ${venueId}, station_id, item_id, secs, n, ${at} FROM own
    ON CONFLICT (station_id, item_id) DO UPDATE
       SET learned_secs = EXCLUDED.learned_secs, learned_n = EXCLUDED.learned_n, learned_at = EXCLUDED.learned_at, updated_at = now()
    RETURNING id`
  await tx`
    UPDATE kds_prep_times SET learned_secs = NULL, learned_n = 0, learned_at = ${at}, updated_at = now()
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND learned_at IS DISTINCT FROM ${at} AND (learned_n > 0 OR learned_secs IS NOT NULL)`
  await tx`DELETE FROM kds_prep_times WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND set_secs IS NULL AND learned_n = 0`
  return learned.length
}

/**
 * Every venue's learned prep times (the kitchen-prep-times job, every
 * night): the venues with dish times lately or learned times to clear, each
 * in its own transaction as its tenant. Never throws. Returns { venues, times }.
 */
export async function learnAllPrepTimes(log = console, { now = new Date() } = {}) {
  const out = { venues: 0, times: 0 }
  let venues = []
  try {
    venues = await systemSql`
      SELECT tenant_id, venue_id FROM kds_dish_times WHERE trading_day > current_date - ${PREP_LEARN_DAYS + 2}::int
      UNION
      SELECT tenant_id, venue_id FROM kds_prep_times WHERE learned_n > 0
      ORDER BY 1, 2`
  } catch (err) {
    log.warn?.({ err }, 'Prep times: the venues could not be read')
    return out
  }
  for (const v of venues) {
    try {
      out.times += await withTenant(v.tenant_id, tx => learnPrepTimes(tx, v.tenant_id, v.venue_id, { now }))
      out.venues++
    } catch (err) {
      log.warn?.({ err, venue: v.venue_id }, 'Prep times: a venue was not learned')
    }
  }
  return out
}

/**
 * What Store tech's Prep times card and a Sleeper's editor show:
 *   stations  the venue's prep stations in use [{ id, name, extra_mins }]
 *   dishes    the dishes on the venue's menus that go to the kitchen [{ id, name, section_id, section }]
 *   times     [{ station_id, item_id, learned_secs, learned_n, learned_at, set_secs, set_by, set_at, used_secs }]
 *   reach     { [stationId]: [itemId] } the dishes the flow in use sends to each
 *             prep station (for each order type and revenue stream, and none;
 *             a meal deal by its picks, as the kitchen routes it: every choice
 *             it offers, dishRoute() and dealPicks())
 *   sleepers  the Sleepers in use [{ id, name, hold_mode, delay_mins, dishes:
 *             [{ item_id, stations: [prep station ids after it], finish_secs,
 *             missing: [stations with no time for it], before: the Finish
 *             together Sleeper before it that holds the dish instead (null:
 *             none, togetherBefore()) }] }]: the dishes it holds in the flow
 *             in use, with their time to finish after it (finishAfter(), with
 *             the times used now)
 *   learn     { days, min, at: when times were last learned (the latest
 *             learned_at), own: the dishes timed on their own at the venue's
 *             prep stations in the window (what learning reads), timed: every
 *             dish timed there (the rest were bumped with their ticket and
 *             don't count) }
 */
export async function prepTimesView(tx, tenantId, venueId) {
  const stations = await loadStations(tx, tenantId, venueId)
  const cfg = await kitchenConfigNow(tx, tenantId, venueId)
  const prepIds = stations.filter(s => s.kind === 'prep').map(s => s.id)
  const clock = await dishTimesClock(tx, tenantId, venueId)
  const today = businessDate(new Date(), clock.timeZone, clock.dayStartsAt)
  const [rows, dishes, types, streams, [seenTimes]] = await Promise.all([
    tx`SELECT station_id, item_id, learned_secs, learned_n, learned_at, set_secs, set_by, set_at FROM kds_prep_times
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY station_id, item_id`,
    tx`SELECT i.id, i.name, i.section_id, s.title AS section, i.item_type, s.item_type AS section_type, m.item_type AS menu_type, i.kind, i.combo
         FROM menu_items i
         JOIN menu_sections s ON s.id = i.section_id AND s.tenant_id = i.tenant_id
         JOIN menus m ON m.id = s.menu_id AND m.tenant_id = s.tenant_id
        WHERE i.tenant_id = ${tenantId} AND (m.venue_id IS NULL OR m.venue_id = ${venueId})
        ORDER BY m.sort_order, m.name, s.sort_order, i.sort_order, i.name, i.id`,
    tx`SELECT id FROM order_types WHERE tenant_id = ${tenantId} AND is_active ORDER BY sort_order, id`,
    tx`SELECT id FROM pos_revenue_streams WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY sort_order, id`,
    // What learning has to go on (learnPrepTimes() reads the own ones).
    tx`SELECT count(*) FILTER (WHERE d.how IN ('tapped', 'alone') AND d.item_id IS NOT NULL)::int AS own, count(*)::int AS timed
         FROM kds_dish_times d
         JOIN kds_stations s ON s.id = d.station_id AND s.tenant_id = d.tenant_id AND s.venue_id = d.venue_id AND s.kind = 'prep'
        WHERE d.tenant_id = ${tenantId} AND d.venue_id = ${venueId} AND NOT d.voided
          AND d.station_kind = 'prep' AND d.part_index IS NULL
          AND d.trading_day > ${today}::date - ${PREP_LEARN_DAYS}::int`,
  ])
  // A meal deal's choices, as the till offers them (the venue's menus' dishes).
  const itemsById = {}
  const sectionItems = {}
  for (const d of dishes) {
    if (itemsById[d.id]) continue
    itemsById[d.id] = d
    ;(sectionItems[d.section_id] ||= []).push(d.id)
  }
  const kitchenDishes = []
  const seen = new Set()
  const picksOf = {}
  for (const d of dishes) {
    if (seen.has(d.id) || !showsInKitchen(itemType(d, { item_type: d.section_type }, { item_type: d.menu_type }))) continue
    seen.add(d.id)
    kitchenDishes.push({ id: d.id, name: d.name, section_id: d.section_id, section: d.section })
    picksOf[d.id] = dealPicks(d, { itemsById, sectionItems })
  }
  // Every time used now, whatever the Sleepers' mode, so the editor can show it.
  const prepCfg = { ...cfg, prep_times: {} }
  for (const r of rows) {
    const secs = usedPrepSecs(r)
    if (secs != null && prepIds.includes(r.station_id)) (prepCfg.prep_times[r.station_id] ||= {})[r.item_id] = secs
  }
  const sleepers = Object.values(cfg.stations || {}).filter(s => s.kind === 'sleeper')
  const reach = Object.fromEntries(prepIds.map(id => [id, []]))
  const held = Object.fromEntries(sleepers.map(s => [s.id, []]))
  const targets = []
  for (const t of [null, ...types.map(x => x.id)]) for (const r of [null, ...streams.map(x => x.id)]) targets.push({ order_type_id: t, revenue_stream_id: r })
  for (const d of kitchenDishes) {
    const routes = cfg.enabled
      ? targets.map(t => dishRoute({ item_id: d.id, section_id: d.section_id }, t, cfg, picksOf[d.id]))
      : []
    const onWay = new Set(routes.flatMap(r => Object.keys(r)))
    for (const id of prepIds) if (onWay.has(id)) reach[id].push(d.id)
    for (const z of sleepers) {
      const through = routes.filter(r => r[z.id])
      if (!through.length) continue
      const each = through.map(r => finishAfter(r, d.id, z.id, prepCfg))
      const after = [...new Set(each.flatMap(x => x.prep.map(p => p.station_id)))]
      const missing = [...new Set(each.flatMap(x => x.missing))]
      held[z.id].push({
        item_id: d.id, stations: after, missing,
        finish_secs: missing.length ? null : Math.max(0, ...each.map(x => x.secs)),
        before: through.map(r => togetherBefore(r, z.id, cfg)).find(Boolean) || null,
      })
    }
  }
  const learnedAt = rows.map(r => r.learned_at).filter(Boolean).sort((a, b) => b - a)[0] || null
  return {
    stations: stations.filter(s => s.kind === 'prep' && s.is_active)
      .map(s => ({ id: s.id, name: s.name, extra_mins: stationSettings(s).extra_mins || 0 })),
    dishes: kitchenDishes,
    times: rows.map(r => ({ ...r, used_secs: usedPrepSecs(r) })),
    reach,
    sleepers: sleepers.map(z => ({
      id: z.id, name: z.name, hold_mode: z.settings.hold_mode === 'together' ? 'together' : 'fixed', delay_mins: z.settings.delay_mins,
      dishes: held[z.id],
    })),
    flow_id: cfg.flow_id || null,
    learn: { days: PREP_LEARN_DAYS, min: PREP_LEARN_MIN, at: learnedAt, own: seenTimes?.own || 0, timed: seenTimes?.timed || 0 },
  }
}

/**
 * Times typed by a person: [{ station_id, item_id, set_secs }] (null clears
 * the time set; the learned one counts again). Only the pairs given change.
 * Every station must be one of the venue's prep stations and every dish on
 * one of the company's menus for the venue (its own or every venue's), or
 * nothing is saved. `by`: who typed them (an email). Holds the venue's prep
 * times lock (lockPrepTimes()), so it waits for a learning under way.
 */
export async function savePrepTimes(tx, tenantId, venueId, times, by = null) {
  if (!times.length) return 0
  await lockPrepTimes(tx, venueId)
  const stationIds = [...new Set(times.map(t => t.station_id))]
  const itemIds = [...new Set(times.map(t => t.item_id))]
  const [stations, items] = await Promise.all([
    tx`SELECT id FROM kds_stations WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = 'prep' AND id = ANY(${stationIds}::uuid[])`,
    tx`SELECT DISTINCT i.id FROM menu_items i
         JOIN menu_sections s ON s.id = i.section_id AND s.tenant_id = i.tenant_id
         JOIN menus m ON m.id = s.menu_id AND m.tenant_id = s.tenant_id
        WHERE i.tenant_id = ${tenantId} AND i.id = ANY(${itemIds}::uuid[]) AND (m.venue_id IS NULL OR m.venue_id = ${venueId})`,
  ])
  if (stations.length !== stationIds.length) throw httpError(422, 'Prep station not found at this venue')
  if (items.length !== itemIds.length) throw httpError(422, 'Dish not found on this venue\'s menus')
  const who = by ? String(by).slice(0, 120) : null
  for (const t of times) {
    await tx`
      INSERT INTO kds_prep_times (tenant_id, venue_id, station_id, item_id, set_secs, set_by, set_at)
      VALUES (${tenantId}, ${venueId}, ${t.station_id}, ${t.item_id}, ${t.set_secs}, ${t.set_secs == null ? null : who}, ${t.set_secs == null ? null : new Date()})
      ON CONFLICT (station_id, item_id) DO UPDATE
         SET set_secs = EXCLUDED.set_secs, set_by = EXCLUDED.set_by, set_at = EXCLUDED.set_at, updated_at = now()
       WHERE kds_prep_times.tenant_id = ${tenantId}`
  }
  await tx`DELETE FROM kds_prep_times WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND set_secs IS NULL AND learned_n = 0`
  return times.length
}

/**
 * Put another of the venue's flows in use (Store tech's Use this flow now, a
 * kitchen screen's PUT /pos-api/kitchen/flow): the event kitchen.flow_switched,
 * submitted to the venue's sequencer like any kitchen event and decided by
 * the same rule as a kitchen screen's own (decideFlowSwitch(), at the venue
 * hub too), so the order of switches is the same everywhere. device: the
 * kitchen screen that asked ({ id }; who switched is its name), else the
 * server's own with `by` (a person). Dishes sent from the next event follow
 * it; dishes already sent keep their way. Runs its own transaction (the
 * sequencer's): call it outside withTenant. Returns { flow_id, name,
 * switched_at, switched_by, changed } (changed false: it was already in use).
 */
export async function switchFlow(tenantId, venueId, flowId, { device = null, by = null } = {}) {
  // A flow that isn't the venue's never reaches the event log.
  const [flow] = await withTenant(tenantId, tx => tx`
    SELECT id FROM kds_flows
     WHERE id = ${flowId} AND tenant_id = ${tenantId} AND (venue_id = ${venueId} OR venue_id IS NULL)`)
  if (!flow) throw httpError(404, 'Kitchen flow not found')
  const payload = device ? { flow_id: flowId } : { flow_id: flowId, by: String(by || '').slice(0, 120) || null }
  const r = await submitServerEvent(tenantId, venueId, KITCHEN_FLOW_SWITCH, payload, { deviceId: device?.id || null })
  if (!r.ok) throw httpError(r.code === 'flow' ? 404 : r.code === 'permission' ? 403 : 422, r.error, { code: r.code })
  const f = r.flow
  return { flow_id: f.id, name: f.name, switched_at: f.switched_at, switched_by: f.switched_by, changed: f.changed }
}

/** What a kitchen screen needs: its venue, the stations, its own settings. */
export async function kdsConfig(tx, tenantId, venueId) {
  const [venue] = await tx`SELECT id, name, timezone FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
  const [settings] = await tx`
    SELECT day_starts_at, kds_online_orders, kds_online_ready, kds_active_flow_id, kds_flow_switched_at, kds_flow_switched_by,
           pull_content_secs, pull_live_secs, pull_screen_secs, pull_board_secs
      FROM pos_settings
     WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
  const all = await loadStations(tx, tenantId, venueId, { activeOnly: false }), stations = all.filter(s => s.is_active)
  const courses = await tx`SELECT id, name, short_name, colour, sort_order FROM pos_courses WHERE tenant_id = ${tenantId} AND is_active ORDER BY sort_order, name`
  // The tenant's order types (migration 170): the screen's filters and ticket badges.
  const orderTypes = await tx`SELECT id, name, colour, sort_order FROM order_types WHERE tenant_id = ${tenantId} AND is_active ORDER BY sort_order, name`
  // The venue's flows (migration 177) for the flow button: each with the
  // stations it sends dishes to, whether a screen may put it in use (ready:
  // the sequencer's own rule, flowReadyForScreens(), over the same links and
  // whether the venue has a kitchen, as loadKitchenConfig() has them), and
  // the one in use.
  const flows = await loadFlows(tx, tenantId, venueId)
  const kitchenOn = stations.some(s => KITCHEN_KINDS.includes(s.kind))
  const active = activeFlowOf(flows, settings?.kds_active_flow_id)
  const linksOf = (await flowsWithLinks(tx, tenantId, venueId, all, { flows })).map(f => f.links)
  const order = Object.fromEntries(stations.map((s, i) => [s.id, i]))
  // Kitchen screen designs (migration 355, shared/pos/kitchenLook.js): the
  // group's default and every design one of this venue's screens picks, each
  // as a screen draws it (dish names by section id). The screen picks its
  // own with lookFor(). Never in loadKitchenConfig(): a look change must not
  // touch the sequencer's context, whose version the venue hub watches.
  const designs = (await tx`
    SELECT id, name, look, is_default FROM kds_designs
     WHERE tenant_id = ${tenantId}
       AND (is_default OR id::text IN (
         SELECT settings->>'kds_design_id' FROM pos_devices
          WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = 'kds' AND revoked_at IS NULL
            AND settings->>'kds_design_id' IS NOT NULL))
     ORDER BY id`).map(d => ({ ...d, look: normaliseKitchenLook(d.look) }))
  const sections = designs.some(d => d.look.colours.sections.length) ? await venueSections(tx, tenantId, venueId) : []
  const config = {
    kind: 'kds',
    venue: { id: venue?.id, name: venue?.name, timezone: venue?.timezone || 'Europe/London' },
    settings: {
      day_starts_at: settings?.day_starts_at || '04:00',
      kds_online_orders: settings?.kds_online_orders ?? true,
      kds_online_ready: settings?.kds_online_ready ?? true,
    },
    // How often this screen asks for changes (migration 216: the whole config only).
    pull: pullTimes(settings || {}),
    stations: stations.map(stationView),
    // The ones switched off, for the mark on a dish that skipped one (skippedBy()).
    off: offStations(all),
    off_names: offNames(all),
    // The screen draws where dishes come from and go to; their ways are
    // worked out when they are sent (item.route), not on the screen. The flow
    // in use here is the starting value: the screen follows the one its
    // kitchen sync names (kitchenSync(), the venue hub's too).
    flow: active ? linksOf[flows.indexOf(active)] : [],
    flows: flows.map((f, i) => ({
      id: f.id, name: f.name, shared: f.shared,
      station_ids: [...new Set(linksOf[i].map(e => e.to))].filter(id => order[id] != null).sort((a, b) => order[a] - order[b]),
      ready: flowReadyForScreens({ links: linksOf[i] }, kitchenOn),
    })),
    active_flow_id: active?.id || null,
    flow_switched_at: settings?.kds_flow_switched_at || null,
    flow_switched_by: settings?.kds_flow_switched_by || null,
    courses,
    order_types: orderTypes,
    looks: Object.fromEntries(designs.map(d => [d.id, { id: d.id, name: d.name, look: screenLook(d.look, sections) }])),
    look_default: designs.find(d => d.is_default)?.id || null,
    // Printers plugged into kitchen screens (migration 191): a screen prints
    // the tickets queued for its own (pos pos/src/lib/devicePrint.js).
    printers: await tx`
      SELECT p.id, p.name, p.connection, p.device_id, p.columns, p.is_active FROM pos_printers p
        JOIN pos_devices d ON d.id = p.device_id AND d.tenant_id = p.tenant_id AND d.kind = 'kds'
       WHERE p.tenant_id = ${tenantId} AND p.venue_id = ${venueId} AND p.connection = 'device' AND p.is_active
       ORDER BY p.sort_order, p.name`,
  }
  config.version = createHash('sha256').update(JSON.stringify(config)).digest('hex').slice(0, 16)
  return config
}

// ── Kitchen screen designs (migration 355) ──────────────────────

/** A kitchen screen's design pick is the tenant's (read FOR SHARE: a delete waits for it). */
export async function checkKdsDesign(tx, tenantId, id) {
  const [d] = await tx`SELECT id FROM kds_designs WHERE id = ${id} AND tenant_id = ${tenantId} FOR SHARE`
  if (!d) throw httpError(422, 'Kitchen screen design not found', { code: 'kds_design' })
  return d
}

/**
 * The tenant's kitchen screens (in use) on each of its designs:
 * { [designId]: [{ id, name, venue_id, venue_name, own }] }. own: the screen
 * picked the design itself; a screen with no pick, or a pick of a design
 * gone since, is on the default (own false), as lookFor() draws it. The one
 * answer for a design's Used on, the delete check and whom a save tells.
 */
export async function screensOnDesigns(tx, tenantId) {
  const designs = await tx`SELECT id, is_default FROM kds_designs WHERE tenant_id = ${tenantId} ORDER BY id`
  const out = Object.fromEntries(designs.map(d => [d.id, []]))
  const def = designs.find(d => d.is_default)?.id || null
  const screens = await tx`
    SELECT p.id, p.name, p.venue_id, v.name AS venue_name, p.settings->>'kds_design_id' AS pick
      FROM pos_devices p
      JOIN venues v ON v.id = p.venue_id AND v.tenant_id = p.tenant_id
     WHERE p.tenant_id = ${tenantId} AND p.kind = 'kds' AND p.revoked_at IS NULL
     ORDER BY v.name, p.name, p.id`
  for (const s of screens) {
    const own = !!(s.pick && out[s.pick])
    const on = own ? s.pick : def
    if (on) out[on].push({ id: s.id, name: s.name, venue_id: s.venue_id, venue_name: s.venue_name, own })
  }
  return out
}

/**
 * A venue's menu sections ({ id, title }) for dish name colours: every
 * section of its menus by its published name (what the tills and online
 * ordering send) and by its draft name (a section added or renamed before
 * publishing). kdsConfig() and kitchenTestData() (the designer's preview).
 */
export async function venueSections(tx, tenantId, venueId) {
  const { loadMenuVersions } = await import('./menuReleases.js')
  const live = (await loadMenuVersions(tx, tenantId, { venueId })).flatMap(m => m.sections || [])
  const draft = await tx`
    SELECT s.id, s.title FROM menu_sections s
      JOIN menus m ON m.id = s.menu_id AND m.tenant_id = s.tenant_id
     WHERE s.tenant_id = ${tenantId} AND (m.venue_id IS NULL OR m.venue_id = ${venueId})
     ORDER BY s.id`
  return [...live.map(s => ({ id: s.id, title: s.title })), ...draft]
}

/** Every menu section name of the group, once each (case and spaces ignored), sorted: what the designer offers to colour. */
export async function designSectionNames(tx, tenantId) {
  const rows = await tx`
    SELECT s.title FROM menu_sections s
      JOIN menus m ON m.id = s.menu_id AND m.tenant_id = s.tenant_id
     WHERE s.tenant_id = ${tenantId}
     ORDER BY s.title, s.id`
  const seen = new Map()
  for (const r of rows) {
    const name = String(r.title ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
    const key = sectionKey(name)
    if (key && !seen.has(key)) seen.set(key, name)
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
}

// ── The kitchen test bench ───────────────────────────────────────
//
// Store tech > Kitchen screens > Test the kitchen opens a page on the till
// app (pos/src/kitchen/Bench.jsx) with every kitchen screen of a venue side
// by side. The bench runs its own pretend kitchen in the browser with the
// shared rules (shared/pos/kitchen.js): test orders never reach the real
// screens, the sequencer or the reports. The signed link is the key (no
// pairing), and only reads.

const BENCH_HOURS = 8

export function kitchenTestToken({ tenantId, venueId }) {
  return makeLink('kitchen_test', { t: tenantId, v: venueId }, BENCH_HOURS)
}

export async function readKitchenTestToken(token) {
  const p = await readLink('kitchen_test', token)
  return p ? { tenantId: p.t, venueId: p.v, expiresAt: p.expires_at } : null
}

/**
 * What the bench works from: the kitchen screen's config (stations, order
 * types, courses), every flow with its links, the venue's kitchen screens,
 * tables, revenue streams and the live menus' dishes (names and where they
 * sit, no prices), the kitchen ticket designs printer boxes print with
 * (ticket_layout, a box's own as its ticket_layout, as loadKitchenConfig()),
 * the prep times (prep_times, loadPrepTimes()), and the screen designs
 * (looks, look_default) with the venue's sections for the designer's preview.
 */
export async function kitchenTestData(tx, tenantId, venueId) {
  const { tillMenuData } = await import('./posSvc.js')
  const { loadStreams } = await import('./taxSvc.js')
  const base = await kdsConfig(tx, tenantId, venueId)
  if (!base.venue?.id) throw httpError(404, 'Venue not found')
  const all = await loadStations(tx, tenantId, venueId, { activeOnly: false }), stations = all.filter(s => s.is_active)
  const flows = await loadFlows(tx, tenantId, venueId)
  const place = await flowPlace(tx, tenantId, venueId, all)
  const links = (await flowsWithLinks(tx, tenantId, venueId, all, { flows, place })).map(f => f.links)
  const [screens, tables, streams, designs, prepTimes] = await Promise.all([
    tx`SELECT id, name, short_code, settings FROM pos_devices
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = 'kds' AND revoked_at IS NULL
        ORDER BY created_at`,
    tx`SELECT id, label FROM tables WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND NOT is_unallocated ORDER BY sort_order, label`,
    loadStreams(tx, tenantId, venueId, { activeOnly: true }),
    printerDesigns(tx, tenantId, venueId, stations),
    loadPrepTimes(tx, tenantId, venueId, stations),
  ])
  const { menus, items, section_items } = await tillMenuData(tx, tenantId, venueId, streams, { allStreams: streams })
  const dish = it => ({
    id: it.id, name: it.name, kitchen_name: it.kitchen_name, section_id: it.section_id,
    course_id: it.course_id, kind: it.kind, combo: it.combo,
  })
  return {
    venue: base.venue,
    settings: base.settings,
    // Printer boxes with their own design's layout, and the venue's, as the
    // sequencer has them (loadKitchenConfig()), so the bench's tickets match.
    stations: base.stations.map(s => withDesign(s, designs)),
    off: base.off,
    off_names: base.off_names,
    ticket_layout: designs.venue,
    courses: base.courses,
    order_types: base.order_types,
    // The screen designs the venue's screens draw (kdsConfig()), and every
    // section of the venue by id and name, so the designer's preview can
    // colour a section first named in its draft (screenLook()).
    looks: base.looks,
    look_default: base.look_default,
    sections: await venueSections(tx, tenantId, venueId),
    flows: flows.map((f, i) => ({ id: f.id, name: f.name, shared: f.shared, station_ids: base.flows[i]?.station_ids || [], links: links[i] })),
    // The tills and kiosks a test order can be sent from (flow links filtered by device).
    devices: place.devices.map(d => ({ id: d.id, name: d.name })),
    active_flow_id: base.active_flow_id,
    screens: screens.map(s => ({ id: s.id, name: s.name, short_code: s.short_code, settings: s.settings || {} })),
    tables: tables.map(t => ({ id: t.id, label: t.label })),
    streams: streams.map(r => ({ id: r.id, name: r.name })),
    menus: menus.map(m => ({ id: m.id, name: m.name, sections: m.sections.map(s => ({ id: s.id, title: s.title, item_ids: s.item_ids })) })),
    items: Object.fromEntries(Object.values(items).map(it => [it.id, dish(it)])),
    section_items,
    // The prep times a Finish together Sleeper holds dishes by, as the sequencer has them.
    prep_times: prepTimes,
  }
}

// ── The live kitchen view ────────────────────────────────────────
//
// Store tech > Kitchen screens > Live view opens a page on the kitchen
// screens' address (pos/src/kitchen/Live.jsx) with every kitchen screen of a
// venue side by side, each showing the venue's real kitchen orders as they
// are now (kitchenSync(), followed through the socket: config/ws.js joins the
// link to the venue's till room). The signed link is the key (no pairing).
// It watches, unless the person who made the link may change Store tech
// (canBump, signed into the link with their email as `by`): then the page's
// Allow bumping switch (off at every visit, confirmed before it goes on)
// sends kitchen taps to POST /pos-api/kitchen-live/events.

const LIVE_HOURS = 12

export function kitchenLiveToken({ tenantId, venueId, canBump = false, by = null }) {
  const data = { t: tenantId, v: venueId }
  if (canBump) data.b = 1
  if (canBump && by) data.by = String(by).slice(0, 120)
  return makeLink('kitchen_live', data, LIVE_HOURS)
}

export async function readKitchenLiveToken(token) {
  const p = await readLink('kitchen_live', token)
  return p ? { tenantId: p.t, venueId: p.v, expiresAt: p.expires_at, canBump: p.b === 1, by: p.by || null } : null
}

/**
 * What the live view works from: the kitchen screen's config (stations,
 * flows, order types, courses, screen designs), the venue's kitchen
 * screens as set up in Store tech, each with its own settings (stations,
 * view, columns, text size, ticket title) and whether a device is linked,
 * and its order ready boards: the menu screens showing an Order status
 * block (orderBoardScreens()) and the board stations, each shown by the
 * screen player in live mode (routes/screenApi.js /live/*).
 */
export async function kitchenLiveData(tx, tenantId, venueId) {
  const config = await kdsConfig(tx, tenantId, venueId)
  if (!config.venue?.id) throw httpError(404, 'Venue not found')
  const screens = await tx`
    SELECT id, name, short_code, settings, secret_hash IS NOT NULL AS linked, last_seen_at
      FROM pos_devices
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = 'kds' AND revoked_at IS NULL
     ORDER BY created_at`
  const boardStations = (await loadStations(tx, tenantId, venueId)).filter(st => st.kind === 'board')
  // Printers plugged into screens print from the screens themselves, never from here.
  const { printers: _printers, ...shown } = config
  return {
    venue: config.venue,
    config: shown,
    screens: screens.map(s => ({
      id: s.id, name: s.name, short_code: s.short_code, settings: s.settings || {}, linked: s.linked, last_seen_at: s.last_seen_at,
    })),
    boards: {
      screens: await orderBoardScreens(tx, tenantId, venueId),
      stations: boardStations.map(st => ({ id: st.id, name: st.name })),
      // The players' address: each board is a frame of screens.<root>/?board_live=.
      address: screensOrigin(),
    },
  }
}

/**
 * Kitchen orders for a screen. since = 0 (or a sequence the server doesn't
 * know): everything still in the kitchen plus the last STALE_HOURS (for
 * bringing tickets back and the speed figures); else what changed since.
 * Every reply carries the flow in use (flowInUseNow(): { id, switched_at,
 * switched_by }), which the screen shows and its flow button switches from.
 */
export async function kitchenSync(tx, tenantId, venueId, since) {
  const [st] = await tx`SELECT last_seq FROM pos_venue_state WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
  const seq = Number(st?.last_seq || 0)
  const server_time = new Date().toISOString()
  const flow = await flowInUseNow(tx, tenantId, venueId)
  if (!since || since > seq) {
    const rows = await tx`
      SELECT state FROM kds_orders
       WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
         AND (status = 'active' OR updated_at > now() - make_interval(hours => ${STALE_HOURS}))
       ORDER BY created_at DESC LIMIT 800`
    return { reset: true, seq, orders: rows.map(r => r.state), flow, server_time }
  }
  if (since === seq) return { seq, orders: [], flow, server_time }
  const rows = await tx`
    SELECT state FROM kds_orders
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND last_seq > ${since}
     ORDER BY last_seq LIMIT 800`
  return { seq, orders: rows.map(r => r.state), flow, server_time }
}

/** Tell the venue's tills and kitchen screens that kitchen orders changed. */
export function announceKitchen(venueId, seq, from = null) {
  broadcast('pos:' + venueId, { type: 'pos.seq', seq, from, kinds: ['kitchen'] })
  broadcast('screens:' + venueId, { type: 'kitchen.board' })
}

/**
 * A kitchen event made by the server (no staff): online orders, the minute
 * sweep, a switch of the kitchen flow. deviceId: the kitchen screen it is
 * made for (PUT /pos-api/kitchen/flow, decided as that screen's), else none.
 */
export async function submitServerEvent(tenantId, venueId, type, payload, { deviceId = null } = {}) {
  const { sequencer } = await import('./posSvc.js')
  const e = { id: ulid(), venue_id: venueId, device_id: deviceId, staff_id: null, type, payload, client_at: new Date().toISOString() }
  const r = await sequencer(tenantId, venueId, { deviceId }).submit(e)
  if (r.ok && !r.duplicate && !r.nothing) announceKitchen(venueId, r.seq)
  // Kitchen printer tickets: whoever prints for those printers collects them.
  if (r.ok && r.jobs?.length && !r.duplicate) broadcast('pos:' + venueId, { type: 'pos.print' })
  return r
}

/**
 * The minute sweep (jobs/hold-sweep.js): at each venue with a kitchen printer,
 * when a dish waiting for its time (an order for later) has come due for a
 * printer, send kitchen.print_due so the sequencer prints it. Returns how
 * many venues printed; never throws.
 */
export async function kitchenPrintsDue(log = console) {
  let n = 0
  try {
    const venues = await systemSql`
      SELECT DISTINCT s.tenant_id, s.venue_id FROM kds_stations s
        JOIN kds_orders o ON o.tenant_id = s.tenant_id AND o.venue_id = s.venue_id AND o.status IN ('active', 'ready')
       WHERE s.kind = 'printer' AND s.is_active AND s.settings->>'printer_id' IS NOT NULL
         AND o.created_at > now() - make_interval(hours => ${STALE_HOURS})`
    for (const v of venues) {
      try {
        const due = await withTenant(v.tenant_id, async tx => {
          const cfg = await loadKitchenConfig(tx, v.tenant_id, v.venue_id)
          if (!hasPrinters(cfg)) return false
          const rows = await tx`
            SELECT id, state FROM kds_orders
             WHERE tenant_id = ${v.tenant_id} AND venue_id = ${v.venue_id} AND status IN ('active', 'ready')
               AND created_at > now() - make_interval(hours => ${STALE_HOURS})`
          return printsDue(Object.fromEntries(rows.map(r => [r.id, r.state])), cfg, new Date().toISOString())
        })
        if (!due) continue
        const r = await submitServerEvent(v.tenant_id, v.venue_id, 'kitchen.print_due', {})
        if (r.ok && r.jobs?.length) n++
      } catch (e) {
        log.warn?.({ err: e, venue: v.venue_id }, 'kitchen print sweep failed for a venue')
      }
    }
  } catch (e) {
    log.warn?.({ err: e }, 'kitchen print sweep failed')
  }
  return n
}

const firstName = s => String(s || '').trim().split(/\s+/)[0]?.slice(0, 40) || null

/**
 * An online order goes to the kitchen once it is at most this long until it
 * is due. The kitchen drops an order STALE_HOURS (16) after it arrived there
 * (shared/pos/kitchen.js isStale()), so one sent when it was placed two days
 * ahead was gone from the screens before its time; and numbers start again
 * each day, so tomorrow's #1 stood beside today's. The minute sweep
 * (orderSvc.js catchUpOnlineOrders()) sends the ones held back.
 */
export const KITCHEN_AHEAD_HOURS = 10

/** When the food has to be ready: a delivery's time less the road, in ms, or null. */
const readyBy = order => (order.promised_at ? new Date(order.promised_at).getTime() - travelOf(order) * 60000 : null)

/** The kitchen's copy of an online order (kitchen.order_in payload). A delivery's time here is when it leaves. */
async function onlineSnapshot(tx, order) {
  const items = await tx`
    SELECT id, menu_item_id, name, options, parts, qty, note FROM order_items
     WHERE order_id = ${order.id} AND tenant_id = ${order.tenant_id} ORDER BY sort_order`
  const ids = [...new Set(items.map(i => i.menu_item_id).filter(Boolean))]
  // Each dish's section, and whether it goes to the kitchen at all: retail
  // goods and services don't (migration 267, shared/catalogue.js).
  const sections = ids.length
    ? await tx`SELECT i.id, i.section_id, i.item_type, s.item_type AS section_type, m.item_type AS menu_type
                 FROM menu_items i
                 JOIN menu_sections s ON s.id = i.section_id
                 JOIN menus m ON m.id = s.menu_id
                WHERE i.tenant_id = ${order.tenant_id} AND i.id = ANY(${ids}::uuid[])`
    : []
  const sectionOf = Object.fromEntries(sections.map(s => [s.id, s.section_id]))
  const notKitchen = new Set(sections
    .filter(s => !showsInKitchen(itemType(s, { item_type: s.section_type }, { item_type: s.menu_type })))
    .map(s => s.id))
  let fireAt = null
  if (!order.is_asap && order.promised_at) {
    const [s] = await tx`SELECT lead_time_mins FROM ordering_settings WHERE venue_id = ${order.venue_id} AND tenant_id = ${order.tenant_id}`
    const lead = Number(s?.lead_time_mins ?? 20)
    const t = readyBy(order) - lead * 60000
    if (t > Date.now()) fireAt = new Date(t).toISOString()
  }
  const [type] = order.order_type_id
    ? await tx`SELECT id, name FROM order_types WHERE id = ${order.order_type_id} AND tenant_id = ${order.tenant_id}`
    : []
  const [stream] = order.revenue_stream_id
    ? await tx`SELECT id, name FROM pos_revenue_streams
                WHERE id = ${order.revenue_stream_id} AND tenant_id = ${order.tenant_id} AND venue_id = ${order.venue_id}`
    : []
  return {
    id: onlineOrderId(order.id), order_id: order.id,
    number: String(order.order_number ?? ''),
    guest: firstName(order.guest_name),
    type: type?.id || null,
    type_name: type ? String(type.name).slice(0, 40) : null,
    stream: stream?.id || null,
    stream_name: stream ? String(stream.name).slice(0, 80) : null,
    promised_at: order.promised_at ? new Date(readyBy(order)).toISOString() : null,
    fire_at: fireAt,
    note: order.notes ? String(order.notes).slice(0, 500) : null,
    allergy: order.allergy_note ? String(order.allergy_note).slice(0, 500) : null,
    items: items.filter(i => !notKitchen.has(i.menu_item_id)).map(i => ({
      id: String(i.id), item_id: i.menu_item_id || null, section_id: sectionOf[i.menu_item_id] || null,
      revenue_stream_id: order.revenue_stream_id || null,
      name: String(i.name).slice(0, 200), qty: Number(i.qty) || 1,
      options: (Array.isArray(i.options) ? i.options : []).map(o => ({ label: String(o.label || '').slice(0, 120), mode: o.mode || null })),
      // A combo's picks (migration 171).
      parts: Array.isArray(i.parts) && i.parts.length ? i.parts.slice(0, 60).map(p => ({
        name: String(p.name || 'Item').slice(0, 200), kitchen_name: p.kitchen_name ? String(p.kitchen_name).slice(0, 60) : null,
        item_id: p.item_id || null, section_id: p.section_id || null,
        options: (Array.isArray(p.options) ? p.options : []).map(o => ({ label: String(o.label || '').slice(0, 120), mode: o.mode || null })),
      })) : null,
      note: i.note ? String(i.note).slice(0, 300) : null,
    })),
  }
}

const ONLINE_TO_KITCHEN = { ready: 'ready', completed: 'collected', cancelled: 'cancelled', rejected: 'cancelled' }

/**
 * After an online order changes (orderSvc afterPlaced / afterStatus, and the
 * catch-up sweep catchUpOnlineOrders()). Safe to call again: an order already
 * in the kitchen isn't sent twice (its ticket's id is 'web-' + the order's
 * id, and kitchen.order_in refuses one the kitchen has). Returns true when an
 * event went in. Never throws: the kitchen copy is best effort, the order
 * itself is already saved.
 *
 * Planned from the order's status as it is now, never the caller's copy: the
 * sweep's rows were read before its loop reached this one, and a change's
 * own call can run after a later change. And a change made while a ticket is
 * on its way in (a cancel between this read and the ticket's commit) finds no
 * ticket to copy itself to, so once a ticket went in the order is read again
 * and a status it has moved to since is copied after it (review of
 * outstanding 283): of the two, whichever commits last sees the other.
 */
export async function kitchenOnOnlineOrder(order, { follow = true } = {}) {
  try {
    if (!order?.tenant_id || !order?.venue_id) return false
    const tenantId = order.tenant_id
    const venueId = order.venue_id
    const kid = onlineOrderId(order.id)
    const plan = await withTenant(tenantId, async tx => {
      const [now] = await tx`SELECT status, promised_at FROM orders WHERE id = ${order.id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`
      if (!now) return null
      const status = now.status
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM kds_stations WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active AND kind = ANY(${KITCHEN_KINDS})`
      if (!n) return null
      const [s] = await tx`SELECT kds_online_orders FROM pos_settings WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
      const [existing] = await tx`SELECT status FROM kds_orders WHERE id = ${kid} AND tenant_id = ${tenantId}`
      if (['accepted', 'preparing'].includes(status)) {
        if (existing || s?.kds_online_orders === false) return null
        // Not yet: the sweep sends it when it is near enough (KITCHEN_AHEAD_HOURS).
        if (now.promised_at && new Date(now.promised_at).getTime() > Date.now() + KITCHEN_AHEAD_HOURS * 3600_000) return null
        return { type: 'kitchen.order_in', payload: { order: await onlineSnapshot(tx, order) } }
      }
      const to = ONLINE_TO_KITCHEN[status]
      if (!existing || !to || existing.status === to || ['collected', 'cancelled', 'merged'].includes(existing.status)) return null
      return { type: 'kitchen.order_status', payload: { order_id: kid, status: to } }
    })
    if (!plan) return false
    if (plan.type === 'kitchen.order_in' && !plan.payload.order.items.length) return false
    const r = await submitServerEvent(tenantId, venueId, plan.type, plan.payload)
    if (!r.ok && r.code !== 'duplicate') console.warn('[kitchen] online order', order.id, r.error)
    const went = !!(r.ok && !r.duplicate)
    // The ticket is in: a cancel, rejection or move made since the read above
    // reaches it now (once: the ticket is there, so this can't send it again).
    if (went && follow && plan.type === 'kitchen.order_in') await kitchenOnOnlineOrder(order, { follow: false })
    return went
  } catch (err) {
    console.warn('[kitchen] online order failed', order?.id, err.message)
    return false
  }
}

/**
 * Online and GloriaFood orders the kitchen just finished (or handed over) in
 * these sequencer results: [{ source: 'online' | 'gloriafood', order_id,
 * status: 'ready' | 'completed' }]. The caller moves the order on
 * (orderSvc.changeStatus, or the GloriaFood board status) when the venue
 * wants it (pos_settings.kds_online_ready).
 */
export function onlineMoves(results) {
  const out = []
  for (const r of results) {
    if (!r.ok || r.duplicate) continue
    for (const o of Object.values(r.kitchen || {})) {
      if (!['online', 'gloriafood'].includes(o.source) || !o.order_id) continue
      if (o.status === 'ready' && o.ready_event === r.event?.id) out.push({ source: o.source, order_id: o.order_id, status: 'ready' })
      if (o.status === 'collected' && o.collected_event === r.event?.id) out.push({ source: o.source, order_id: o.order_id, status: 'completed' })
    }
  }
  return out
}

/**
 * Move online and GloriaFood orders on as the kitchen finished them (moves
 * from onlineMoves(), or the catch-up sweep's own: orderSvc
 * catchUpOnlineOrders()), when the venue wants it (pos_settings
 * kds_online_ready). Safe to run again: each move happens only while the
 * order isn't past it (ready from accepted or preparing, completed from
 * ready), and changeStatus() checks that again under the order's lock, so the
 * guest's ready email (queued by changeStatus) goes once. actor: who moved
 * it, for the order's history. Returns how many orders moved; never throws.
 */
export async function applyOnlineMoves(tenantId, venueId, moves, { actor, log = console } = {}) {
  let moved = 0
  try {
    if (!moves?.length) return 0
    const [s] = await withTenant(tenantId, tx => tx`
      SELECT kds_online_ready FROM pos_settings WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`)
    if (s && s.kds_online_ready === false) return 0
    const { changeStatus } = await import('./orderSvc.js')
    let gfMoved = false
    for (const m of moves) {
      try {
        if (m.source === 'gloriafood') {
          const from = m.status === 'ready' ? ['accepted', 'preparing'] : ['accepted', 'preparing', 'ready']
          const [g] = await withTenant(tenantId, tx => tx`
            UPDATE gloriafood_orders
               SET board_status = ${m.status}, board_status_by = ${actor},
                   board_status_at = now(), updated_at = now()
             WHERE id = ${m.order_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}
               AND status = 'accepted' AND received_via <> 'import' AND board_status = ANY(${from}::text[])
            RETURNING id`)
          if (g) { gfMoved = true; moved++ }
          continue
        }
        const [o] = await withTenant(tenantId, tx => tx`
          SELECT status FROM orders WHERE id = ${m.order_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`)
        if (!o) continue
        if (m.status === 'ready' && !['accepted', 'preparing'].includes(o.status)) continue
        if (m.status === 'completed' && o.status !== 'ready') continue
        await changeStatus(tenantId, m.order_id, m.status, { actor })
        moved++
      } catch (err) {
        log.warn?.({ err, order: m.order_id }, 'kitchen: online order status change failed')
      }
    }
    if (gfMoved) broadcast(venueId, { type: 'order.updated', source: 'gloriafood' })
  } catch (err) {
    log.warn?.({ err }, 'kitchen: online order moves failed')
  }
  return moved
}

// ── GloriaFood orders (migration 178) ────────────────────────────

// An order whose time is further behind us than this isn't sent: a push or
// poll that comes very late, or an old order sent again because it changed.
const GF_LATE_HOURS = 2
// Which order type each of GloriaFood's goes to is one rule for the kitchen and for usage from sales.
export { gloriaFoodTypes, GF_TYPES }
const GF_TO_KITCHEN = { ready: 'ready', completed: 'collected' }

const dishKey = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * GloriaFood dishes carry only a name: find the venue's menu dish with the
 * same name (live menus, case and spaces ignored), so dish and section links
 * in the kitchen flow apply to it, and it shows under the menu's own name
 * (kitchen name if set), as till orders do. name -> { item_id, section_id, name } | null
 */
async function dishMatcher(tx, tenantId, venueId) {
  const { loadMenuVersions } = await import('./menuReleases.js')
  const menus = await loadMenuVersions(tx, tenantId, { venueId })
  const map = new Map()
  for (const m of menus) {
    for (const s of m.sections || []) {
      for (const i of s.items || []) {
        const k = dishKey(i.name)
        if (k && !map.has(k)) map.set(k, { item_id: i.id, section_id: s.id, name: i.kitchen_name || i.name })
      }
    }
  }
  return name => map.get(dishKey(name)) || null
}

/** The kitchen's copy of a stored GloriaFood order (kitchen.order_in payload). */
function gloriaFoodSnapshot(r, { map, names, match, leadMins }) {
  const typeId = r.order_type ? map[r.order_type] || null : null
  let fireAt = null
  if (r.for_later && r.fulfill_at) {
    const t = new Date(r.fulfill_at).getTime() - Number(leadMins ?? 20) * 60000
    if (t > Date.now()) fireAt = new Date(t).toISOString()
  }
  const test = r.source === 'admin'
  const note = [test ? 'GloriaFood test order' : null, r.instructions].filter(Boolean).join(': ')
  return {
    id: gloriaFoodOrderId(r.id), order_id: r.id,
    number: String(r.gf_order_id).slice(0, 20),
    guest: firstName(r.client_name),
    table: r.table_number ? String(r.table_number).slice(0, 20) : null,
    type: typeId,
    type_name: (typeId ? names[typeId] : r.order_type ? gfTypeLabel(r.order_type) : null)?.slice(0, 40) || null,
    promised_at: r.fulfill_at ? new Date(r.fulfill_at).toISOString() : null,
    fire_at: fireAt,
    note: note ? note.slice(0, 500) : null,
    allergy: null,
    items: (r.items || []).slice(0, 200).map((d, i) => {
      const hit = match(d.name)
      return {
        id: String(i), item_id: hit?.item_id || null, section_id: hit?.section_id || null, revenue_stream_id: null,
        name: String(hit?.name || d.name || 'Item').slice(0, 200),
        qty: Math.min(999, Math.max(1, Math.round(Number(d.qty) || 1))),
        options: (d.options || []).slice(0, 40)
          .map(o => ({ label: ((Number(o.qty) > 1 ? o.qty + ' x ' : '') + (o.name || '')).slice(0, 120), mode: null }))
          .filter(o => o.label),
        note: d.note ? String(d.note).slice(0, 300) : null,
      }
    }),
  }
}

/**
 * After GloriaFood orders are stored (push, poll) or moved on the Online
 * orders board (ids = gloriafood_orders ids). An accepted order goes into the
 * kitchen when the venue sends GloriaFood orders there
 * (pos_settings.kds_gloriafood); for one already in the kitchen, a
 * cancellation in GloriaFood or Ready / Collected on the board is copied
 * there. One venue at a time (advisory lock), so an order and its
 * cancellation arriving together land in that order. Imported orders never
 * go. Returns [{ id, type }] of the events sent; never throws.
 */
export async function kitchenOnGloriaFood(tenantId, venueId, ids) {
  const sent = []
  if (!tenantId || !venueId || !ids?.length) return sent
  try {
    await withTenant(tenantId, async tx => {
      await tx`SELECT pg_advisory_xact_lock(hashtext('gf-kitchen:' || ${venueId}::text))`
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM kds_stations WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active AND kind = ANY(${KITCHEN_KINDS})`
      if (!n) return
      const [s] = await tx`
        SELECT kds_gloriafood, kds_gloriafood_types, kds_gloriafood_lead_mins FROM pos_settings
         WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
      const rows = await tx`
        SELECT * FROM gloriafood_orders
         WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND id = ANY(${ids}::uuid[])
           AND received_via <> 'import'
         ORDER BY accepted_at NULLS LAST, gf_order_id`
      if (!rows.length) return
      const kids = rows.map(r => gloriaFoodOrderId(r.id))
      const have = by(await tx`
        SELECT id, status FROM kds_orders
         WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND id = ANY(${kids}::text[])`)
      let ctx = null
      for (const r of rows) {
        const kid = gloriaFoodOrderId(r.id)
        const k = have[kid]
        let plan = null
        if (k) {
          if (['collected', 'cancelled', 'merged'].includes(k.status)) continue
          const to = ['canceled', 'cancelled'].includes(r.status) ? 'cancelled' : GF_TO_KITCHEN[r.board_status]
          if (!to || to === k.status) continue
          plan = { type: 'kitchen.order_status', payload: { order_id: kid, status: to } }
        } else {
          if (!s?.kds_gloriafood || r.status !== 'accepted' || ['ready', 'completed'].includes(r.board_status)) continue
          const when = r.fulfill_at || r.accepted_at
          if (when && new Date(when).getTime() < Date.now() - GF_LATE_HOURS * 3600_000) continue
          ctx ||= {
            ...(await gloriaFoodTypes(tx, tenantId, s.kds_gloriafood_types)),
            match: await dishMatcher(tx, tenantId, venueId),
            leadMins: s.kds_gloriafood_lead_mins,
          }
          const order = gloriaFoodSnapshot(r, ctx)
          if (!order.items.length) continue
          plan = { type: 'kitchen.order_in', payload: { order } }
        }
        const res = await submitServerEvent(tenantId, venueId, plan.type, plan.payload)
        if (res.ok) sent.push({ id: r.id, type: plan.type })
        else if (res.code !== 'duplicate') console.warn('[kitchen] GloriaFood order', r.id, res.error)
      }
    })
  } catch (err) {
    console.warn('[kitchen] GloriaFood orders failed', venueId, err.message)
  }
  return sent
}

/**
 * Order ready board numbers for a venue (menu screens' Order status block):
 *   { preparing, ready }   every counter and online order
 *   boards: { [board station name, lower case]: { preparing, ready } }
 *                          per order ready board in the kitchen flow (the
 *                          block picks one by name, so one board design can
 *                          serve "ORB 1" at every venue)
 */
export async function boardFor(tenantId, venueId, { clearMins = 10 } = {}) {
  const { rows, cfg } = await withTenant(tenantId, async tx => {
    const stations = await loadStations(tx, tenantId, venueId)
    const rows = await tx`
      SELECT state FROM kds_orders
       WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
         AND status IN ('active', 'ready') AND updated_at > now() - make_interval(hours => ${STALE_HOURS})
       ORDER BY created_at DESC LIMIT 300`
    return { rows, cfg: { stations: by(stations, stationView) } }
  })
  const orders = Object.fromEntries(rows.map(r => [r.state.id, r.state]))
  return boardFeed(orders, new Date().toISOString(), { clearMins, max: 40, cfg })
}
