// shared/pos/kitchen.js
//
// The kitchen screens' rules (KDS, docs/POS.md section 9). ONE implementation
// used by:
//   - the sequencer (shared/pos/sequencer.js), run by the cloud now and by
//     the venue hub later: turns till events (dishes sent, courses fired,
//     voids, moves) and kitchen events (bump, recall, remake, ...) into
//     kitchen orders, stored as a projection (kds_orders) like pos_checks
//   - the kitchen screen (pos/src/kitchen): applies its own taps at once
//     (local first) and draws tickets, the pass, the on-order counts and
//     the speed figures from the same kitchen orders
//   - the admin flow designer (checking a dish's way through the kitchen)
//
// A kitchen order is one order in the kitchen: a till check (id = check id),
// an online order (id = 'web-<orders.id>') or a GloriaFood order (id =
// 'gf-<gloriafood_orders.id>', migration 178). Its items are the dishes sent
// to the kitchen.
//
// The kitchen is a flow (Store tech > Kitchen screens > Kitchen flow):
// stations are prep (Grill, Fryer, ...), expo (the pass), runner, and order
// ready boards; links go from "Orders in" (the till and online orders) to
// stations and from station to station. A link can carry a filter (dishes,
// sections, revenue centres, order types); from each point a dish takes the
// links with the most specific filter it matches (dish, then section, then
// revenue centre, then order type, then the links with no filter), so a burger
// can go Prep 1 > Prep 2 > Expo 1 while the fries go Prep 1 > Expo 1. When the
// dish is sent its whole way (item.route: node -> the nodes before it) is
// worked out and kept on the item, so a flow changed during service only
// affects dishes sent after the change.
//
// A Splitter (station kind 'balance', migration 183) shares work between
// the stations it links to: each ticket's dishes that reach it go on to just
// one of them, the one with the fewest pieces still to cook there (the box's
// pieces list, like On order counts: an 8pc dish counts 8, a "10 Wings"
// option 10), taking turns on a tie. Smart (settings.share_mode 'speed')
// weighs those pieces by how fast each station has been bumping lately
// (stationPace(): seconds per piece), so the ticket goes where it should be
// done soonest and a station falling behind gets fewer tickets until it
// catches up. A box can share big tickets instead (settings.split_above):
// when more than that many pieces of one ticket reach it, each dish line
// goes, biggest first, to whichever station has the least to do counting
// what this ticket already put there. A busy order type rule
// (settings.rush_type_id, rush_count, rush_station_id) splits by order type
// while that type is busy: once rush_count or more orders of the type are
// waiting at the box's stations, its tickets all go to rush_station_id and
// every other ticket to the other stations. The choice is made when the
// dishes are sent (a held till course: when it's fired, balanceTicket()) and
// the box then drops out of the dish's way, so nothing after that knows it
// was there. The sequencer passes the open kitchen orders, the orders bumped
// lately (for Smart) and the box's last pick in cfg.balance; without them
// every station counts as empty and as fast as the others.
//
// A Sleeper (station kind 'sleeper', migration 200) holds the dishes that
// reach it for settings.delay_mins, then passes them on by itself: nobody
// bumps it. Which dishes it holds is decided by the links into it, like any
// station (a filter by order type, revenue stream, till, dish, section, or
// none for every dish). Its wait counts from when a dish reaches it, so its
// clock needs `at`: flowTimes() counts it done only once the time has come.
// Expo's Bump (or an order set ready from outside) wakes it at once, and a
// remade dish doesn't wait at a Sleeper it has already been through
// (item.slept).
//
// A Sleeper holds in one of two ways (settings.hold_mode, 29 Nov 2026):
// 'fixed' (a Fixed wait: every dish for delay_mins) or 'together' (Finish
// together: the dishes sent together finish together). In Finish together
// each dish of a group (the dishes one send fires, a held course when it is
// fired, an online order as it comes in) is held for the group's longest time
// to finish less its own, so the slowest goes straight through and the
// quicker ones start later; delay_mins is then the most it holds a dish. A
// dish's time to finish is finishAfter(): the prep times (kds_prep_times, set
// by a person or learned from kitchen dish times, cfg.prep_times) and extra
// times (a prep station's settings.extra_mins) on its way after the Sleeper.
// How long each Sleeper holds a dish is decided once, when the dish is fired
// (decideHolds()), and kept on it (item.holds), so a prep time edited later,
// a learned time recomputed overnight or a config reload never moves a dish
// already held. Afterwards a hold only gets shorter: a dish still asleep goes
// on as soon as the dishes it waits for are done (bumped early, voided:
// wakeWaiting(), with every status change; it waits for its own group and
// the earlier groups it was held to finish with, holds[].joins, never for a
// group fired after it), and a Rush (kitchen.priority on)
// wakes what a Finish together Sleeper holds; a dish of a Rush order not at
// the Sleeper yet keeps its hold aside (holds[].rush) and gets it back if the
// Rush is taken off first. A meal deal goes where its picks go (dishRoute()),
// in the kitchen and wherever a page says where a dish goes; a Finish
// together Sleeper after another one passes its dishes straight on
// (togetherBefore()).
//
// A Setter (station kind 'setter', migration 203) sets the order's status
// as a dish passes it: its name is the status (one per name at a venue), and
// how the status shows on order ready boards is in its settings (look,
// colour, words, lamp, animation). It passes dishes straight on, like a
// board. An order's status is the Setter its dishes reached last
// (orderStatus()); none reached = no status.
//
// A dish reaches a station when every station before it on its way has done
// it, and is done there when that station bumps it. Expo and runner stations
// work on whole orders: their bump also finishes what is still at earlier
// stations (when the station shows dishes before they arrive). Order ready
// boards have nothing to bump: an order is ready on a board once every dish on
// its way to that board has reached it.
//
// At the pass and runners, tapping a dish ticks it off (kitchen.item_checked,
// item.checked[station] = when): a packing check that changes nothing about
// where the dish is, so the ticket stays until READY / DONE is pressed. A dish
// still at an earlier station counts as done there once the pass ticks it off
// (it is in front of the pass). With the station's bump_when_checked on,
// ticking off the last dish bumps the ticket, as READY would. A tick goes
// when the dish is made again (remake) or sent back to an earlier station
// (undone, recalled there); READY then Prev at the pass keeps it. Prep
// stations mark dishes done instead (kitchen.item_done): each one goes on at
// once, and the last one done counts as the bump.
//
// A meal deal's parts can be ticked one by one (kitchen.item_done and
// kitchen.item_checked with parts: [indexes into item.parts]): the parts a
// station shows (a prep station: those made there; the pass and runners:
// all of them) are kept in item.part_ticks[station] = { [index]: when } until
// the last one is ticked, which counts as the whole dish done (prep) or
// ticked off (pass, runner) there. So part ticks are always some, never all,
// of a station's parts, and the dish still moves on as one. Undoing one part
// of a dish done there undoes the dish and keeps its other parts ticked;
// undoing the whole dish, a remake, or the dish sent back to an earlier
// station drops them.
//
// Pure: no I/O, no clock. Times come from events (received_at, set by the
// sequencer, else client_at) or from the `now` the screen passes in.

import { modifierText, groupModifiers } from './pricing.js'
import { countParts, comboOf, stepChoices } from '../combos.js'
import { isId } from './ids.js'
import { numberText } from './numbers.js'
import { allergyText } from './allergy.js'
import { tableLabel } from './tables.js'

export const KITCHEN_DEVICE_EVENTS = [
  'kitchen.item_done', 'kitchen.item_checked', 'kitchen.bumped', 'kitchen.recalled', 'kitchen.remake', 'kitchen.priority', 'kitchen.collected',
]
// Made by the server only (online and GloriaFood orders), never accepted from a device.
// kitchen.print_due (migration 191): the minute sweep's nudge when a dish's
// time has come and a kitchen printer is waiting for it (kitchenPrint.js).
export const KITCHEN_SERVER_EVENTS = ['kitchen.order_in', 'kitchen.order_status', 'kitchen.print_due']
// The kitchen flow put in use (29 Nov 2026): from a kitchen screen's flow
// button, or the server (Store tech's Use this flow now, payload.by). Decided
// by the sequencer in order with everything else (decideFlowSwitch()), at the
// venue hub too, so a switch counts from the next event wherever it is
// decided. Kept out of KITCHEN_DEVICE_EVENTS on purpose: the live view's
// route, the bench's taps and the Kitchen report's taps read that list, and
// the live view never switches.
export const KITCHEN_FLOW_SWITCH = 'kitchen.flow_switched'
export const KITCHEN_EVENTS = [...KITCHEN_DEVICE_EVENTS, ...KITCHEN_SERVER_EVENTS, KITCHEN_FLOW_SWITCH]

// Till events that change what the kitchen shows.
export const KITCHEN_CHECK_EVENTS = [
  'lines.sent', 'course.fired', 'line.voided', 'lines.moved', 'check.merged',
  'check.table_moved', 'check.tables_joined', 'check.tables_split', 'check.renamed', 'check.covers_set', 'check.server_changed', 'check.note_set',
  'check.order_type_set', 'check.stream_set', 'check.tent_set', 'check.allergy_set',
]

// Order types are the tenant's own (order_types, migration 170): a kitchen
// order carries the type's id (type) and name (type_name) as sent.

// Station kinds. prep: makes dishes; expo: checks whole orders (the pass);
// runner: takes orders out; board: an order ready board (no bumping);
// balance: a Splitter in the flow (shares tickets between the stations it
// links to; no screen, nothing to bump); printer: a kitchen printer
// (settings.printer_id; dishes reaching it print there, kitchenPrint.js);
// sleeper: a Sleeper (holds dishes settings.delay_mins, or Finish together,
// then passes them on);
// setter: a Setter (sets the order's status when a dish passes it).
export const STATION_KINDS = ['prep', 'expo', 'runner', 'board', 'balance', 'printer', 'sleeper', 'setter']
export const KIND_LABELS = { prep: 'Prep station', expo: 'Expo (pass)', runner: 'Runner', board: 'Order ready board', balance: 'Splitter', printer: 'Kitchen printer', sleeper: 'Sleeper', setter: 'Setter' }
export const BUMP_KINDS = ['prep', 'expo', 'runner']
export const isBumpKind = kind => BUMP_KINDS.includes(kind)
// Nodes nobody bumps: done as soon as a dish reaches them (a Sleeper: once
// its wait is over, flowTimes()).
const noBump = kind => kind === 'board' || kind === 'balance' || kind === 'printer' || kind === 'sleeper' || kind === 'setter'
const isSleeper = (cfg, id) => cfg?.stations?.[id]?.kind === 'sleeper'
export const SLEEP_MINS_MAX = 240
/** How a Sleeper holds dishes: a Fixed wait (delay_mins) or Finish together (delay_mins at most). */
export const HOLD_MODES = ['fixed', 'together']
/** A Sleeper set to Finish together. */
export const isTogether = (cfg, id) => isSleeper(cfg, id) && cfg.stations[id].settings?.hold_mode === 'together'
/** A Fixed wait's time, or the most Finish together holds a dish, in ms (delay_mins). */
const sleepMs = (cfg, id) => Math.min(SLEEP_MINS_MAX, Math.max(0, Number(cfg?.stations?.[id]?.settings?.delay_mins) || 0)) * 60_000
// A prep station's extra time: minutes added to every dish there (Finish together).
export const EXTRA_MINS_MAX = 60
// Prep times (kds_prep_times): a learned time is the median of the dish's own
// times at the station over the last PREP_LEARN_DAYS trading days, used from
// PREP_LEARN_MIN dishes; a time set by a person is used over it. At most PREP_SECS_MAX.
export const PREP_LEARN_DAYS = 28
export const PREP_LEARN_MIN = 10
export const PREP_SECS_MAX = 4 * 3600
export const isOrderLevel = st => st?.kind === 'expo' || st?.kind === 'runner'

// Where an item comes from before its first station.
export const START = 'start'
// What a flow link's filter can name, most specific first.
export const FLOW_TARGET_KINDS = ['item', 'section', 'device', 'revenue_stream', 'order_type', 'default']
// A till or kiosk (device) names where an order came from more closely than
// its revenue stream (a stream groups tills). A link set to Except (every dish
// but the ones its filter names) comes after every filter that names the
// dish, and before a link with no filter.
const RANK = { item: 0, section: 1, device: 2, revenue_stream: 3, order_type: 4, except: 5, default: 6 }

export const STATION_DEFAULTS = {
  target_mins: 8, late_mins: 12, show_held: true, summary_groups: [], pieces: [], split_above: null, delay_mins: 5,
  // A Sleeper: how it holds (HOLD_MODES). A prep station: minutes added to every dish there (Finish together).
  hold_mode: 'fixed', extra_mins: 0,
  // The pass and runners: ticking off every dish bumps the ticket (off: it waits for READY / DONE).
  bump_when_checked: false,
  // A Splitter: how it shares (SHARE_MODES) and its busy order type rule (off: no rush_type_id).
  share_mode: 'pieces', rush_type_id: null, rush_count: 5, rush_station_id: null,
  // A Setter's status look (STATUS_LOOKS, STATUS_ANIMS): status_text '' = its name.
  status_look: 'text', status_colour: '#f59e0b', status_text: '', status_anim: 'none', status_lamp: 2,
}

// How a Splitter shares: 'pieces' to the station with the fewest pieces still
// to cook; 'speed' (Smart) to the one that should be done soonest, those
// pieces times its pace.
export const SHARE_MODES = ['pieces', 'speed']
// A station's pace is measured from its last few bumps in the last half hour.
export const PACE_TICKETS = 8
export const PACE_MINUTES = 30
// The busy order type rule's count: 1 to this many waiting orders.
export const RUSH_COUNT_MAX = 99

// How a Setter's status shows on an order ready board tile.
export const STATUS_LOOKS = [
  { key: 'text', label: 'Words' }, { key: 'flag', label: 'Flag' }, { key: 'border', label: 'Coloured border' },
  { key: 'light', label: 'Traffic light' }, { key: 'square', label: 'Square' }, { key: 'circle', label: 'Dot' },
]
export const STATUS_ANIMS = [
  { key: 'none', label: 'Still' }, { key: 'pulse', label: 'Pulse' }, { key: 'turn', label: 'Turn' },
  { key: 'blink', label: 'Blink' }, { key: 'bounce', label: 'Bounce' }, { key: 'shake', label: 'Shake' }, { key: 'glow', label: 'Glow' },
]
const LOOK_KEYS = STATUS_LOOKS.map(x => x.key)
const ANIM_KEYS = STATUS_ANIMS.map(x => x.key)
const HEX6 = /^#[0-9a-f]{6}$/i

/** A Setter's status as boards show it: { id, name, text, look, colour, anim, lamp }. */
export function statusOf(station) {
  const st = stationSettings(station)
  return {
    id: station.id, name: station.name,
    text: String(st.status_text || '').trim() || station.name,
    look: LOOK_KEYS.includes(st.status_look) ? st.status_look : 'text',
    colour: HEX6.test(st.status_colour || '') ? st.status_colour.toLowerCase() : STATION_DEFAULTS.status_colour,
    anim: ANIM_KEYS.includes(st.status_anim) ? st.status_anim : 'none',
    lamp: [1, 2, 3].includes(Number(st.status_lamp)) ? Number(st.status_lamp) : 2,
  }
}

/**
 * An order's status: the Setter its dishes reached last (statusOf() plus
 * at), or null. Voided dishes and dishes not fired don't count.
 */
export function orderStatus(o, cfg, at) {
  let best = null
  for (const i of liveItems(o)) {
    if (!isFired(i, at)) continue
    const f = flowTimes(i, cfg, at)
    for (const id of Object.keys(i.route || {})) {
      const station = cfg?.stations?.[id]
      if (station?.kind !== 'setter') continue
      const t = f.arrived(id)
      if (t && (!best || ms(t) > ms(best.at))) best = { station, at: t }
    }
  }
  return best ? { ...statusOf(best.station), at: best.at } : null
}

// Kitchen orders older than this drop off the screens even if nobody bumped
// them (a table left open overnight, a test order).
export const STALE_HOURS = 16

const isUuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const isText = (v, max = 300) => typeof v === 'string' && v.length <= max
const optText = (v, max) => v == null || isText(v, max)
// A meal deal's parts tapped together: places in item.parts (60 at most, as parts are).
const PARTS_MAX = 60
const partsOk = v => v == null || (Array.isArray(v) && v.length >= 1 && v.length <= PARTS_MAX && v.every(n => Number.isInteger(n) && n >= 0 && n < PARTS_MAX))
const isTime = v => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v))
const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)))
const ms = v => (v ? Date.parse(v) : NaN)
const later = (a, b) => (!a ? b : !b ? a : ms(b) > ms(a) ? b : a)

export const isOrderId = v => isId(v) || (typeof v === 'string' && /^(web|gf)-[0-9a-f-]{36}$/i.test(v))
export const onlineOrderId = orderId => 'web-' + orderId
export const gloriaFoodOrderId = orderId => 'gf-' + orderId
// Where an order made by the server came from, by its id.
const sourceOfId = id => (String(id).startsWith('gf-') ? 'gloriafood' : 'online')

/**
 * A station's settings with the defaults filled in. show_upcoming: show
 * orders before their dishes reach this station (on at the pass, off
 * elsewhere unless set).
 */
export function stationSettings(station) {
  return { ...STATION_DEFAULTS, show_upcoming: station?.kind === 'expo', ...(station?.settings || {}) }
}

// ── Shape checks ───────────────────────────────────────────────

function onlineOrderProblem(o) {
  if (!o || typeof o !== 'object') return 'order missing'
  if (!isOrderId(o.id) || isId(o.id)) return 'order.id'
  if (!isUuid(o.order_id)) return 'order.order_id'
  if (!isText(o.number || '', 20)) return 'order.number'
  if (!optText(o.guest, 80)) return 'order.guest'
  if (!optText(o.table, 20)) return 'order.table'
  if (o.type != null && !isUuid(o.type)) return 'order.type'
  if (!optText(o.type_name, 40)) return 'order.type_name'
  if (o.stream != null && !isUuid(o.stream)) return 'order.stream'
  if (!optText(o.stream_name, 80)) return 'order.stream_name'
  if (o.promised_at != null && !isTime(o.promised_at)) return 'order.promised_at'
  if (o.fire_at != null && !isTime(o.fire_at)) return 'order.fire_at'
  if (!optText(o.note, 500) || !optText(o.allergy, 500)) return 'order.note'
  if (!Array.isArray(o.items) || !o.items.length || o.items.length > 200) return 'order.items'
  for (const i of o.items) {
    if (!isText(i.id, 64) || !i.id) return 'item.id'
    if (!isText(i.name, 200) || !i.name) return 'item.name'
    if (!(Number.isInteger(i.qty) && i.qty >= 1 && i.qty <= 999)) return 'item.qty'
    if (i.item_id != null && !isUuid(i.item_id)) return 'item.item_id'
    if (i.section_id != null && !isUuid(i.section_id)) return 'item.section_id'
    if (i.revenue_stream_id != null && !isUuid(i.revenue_stream_id)) return 'item.revenue_stream_id'
    if (i.options != null && !(Array.isArray(i.options) && i.options.every(x => x && isText(x.label || '', 120)))) return 'item.options'
    if (!optText(i.note, 300)) return 'item.note'
    // A combo's picks (shared/combos.js): each goes to its own stations.
    if (i.parts != null) {
      if (!Array.isArray(i.parts) || i.parts.length > 60) return 'item.parts'
      for (const pt of i.parts) {
        if (!pt || !isText(pt.name || '', 200) || !pt.name) return 'item.parts name'
        if (pt.item_id != null && !isUuid(pt.item_id)) return 'item.parts item_id'
        if (pt.section_id != null && !isUuid(pt.section_id)) return 'item.parts section_id'
        if (pt.options != null && !(Array.isArray(pt.options) && pt.options.every(x => x && isText(x.label || '', 120)))) return 'item.parts options'
      }
    }
  }
  return null
}

/** What is wrong with a kitchen event's shape, or null. Doesn't look at state. */
export function kitchenEventProblem(e) {
  if (!e || typeof e !== 'object') return 'Not an event'
  if (!isId(e.id)) return 'Bad event id'
  if (!KITCHEN_EVENTS.includes(e.type)) return 'Unknown event type'
  if (e.staff_id != null && !isUuid(e.staff_id)) return 'Bad staff member'
  const p = e.payload || {}
  const bad = what => 'Bad ' + e.type + ': ' + what
  if (e.type === 'kitchen.order_in') {
    const why = onlineOrderProblem(p.order)
    return why ? bad(why) : null
  }
  if (e.type === 'kitchen.print_due') return null
  if (e.type === KITCHEN_FLOW_SWITCH) {
    if (!isUuid(p.flow_id)) return bad('flow_id')
    // Who switched comes from the device, or from the server's own event:
    // a device never names it.
    if (p.by != null && (e.device_id != null || !isText(p.by, 120))) return bad('by')
    return null
  }
  if (!isOrderId(p.order_id)) return bad('order_id')
  switch (e.type) {
    case 'kitchen.item_done':
      if (!isUuid(p.station_id)) return bad('station_id')
      if (!isText(p.item_id, 64) || !p.item_id) return bad('item_id')
      if (!partsOk(p.parts)) return bad('parts')
      return typeof p.done === 'boolean' ? null : bad('done')
    case 'kitchen.item_checked':
      if (!isUuid(p.station_id)) return bad('station_id')
      if (!isText(p.item_id, 64) || !p.item_id) return bad('item_id')
      if (!partsOk(p.parts)) return bad('parts')
      return typeof p.checked === 'boolean' ? null : bad('checked')
    case 'kitchen.bumped':
    case 'kitchen.recalled':
      return isUuid(p.station_id) ? null : bad('station_id')
    case 'kitchen.remake':
      if (!isUuid(p.station_id)) return bad('station_id')
      if (!isText(p.item_id, 64) || !p.item_id) return bad('item_id')
      return optText(p.reason, 200) ? null : bad('reason')
    case 'kitchen.priority':
      return typeof p.on === 'boolean' ? null : bad('on')
    case 'kitchen.collected':
      return null
    case 'kitchen.order_status':
      return ['ready', 'collected', 'cancelled'].includes(p.status) ? null : bad('status')
    default:
      return null
  }
}

/** Ids of the kitchen orders a kitchen event reads or changes. */
export function kitchenOrdersTouched(e) {
  const p = e.payload || {}
  if (e.type === 'kitchen.order_in') return p.order?.id ? [p.order.id] : []
  if (e.type === 'kitchen.print_due' || e.type === KITCHEN_FLOW_SWITCH) return []
  return p.order_id ? [p.order_id] : []
}

/** Ids of the kitchen orders a till event may change (they share the check ids). */
export function kitchenOrdersForCheckEvent(e) {
  if (!KITCHEN_CHECK_EVENTS.includes(e.type)) return []
  const p = e.payload || {}
  const ids = [e.check_id]
  if (e.type === 'lines.moved' && p.to_check_id) ids.push(p.to_check_id)
  if (e.type === 'check.merged' && p.into_check_id) ids.push(p.into_check_id)
  return [...new Set(ids.filter(Boolean))]
}

// ── The flow ───────────────────────────────────────────────────
//
// cfg.stations  { [id]: { id, name, kind, settings } }  (stations in use)
// cfg.off       { [id]: kind } the ones switched off (In use off): a dish
//               sent to one goes on to the stations after it (nextStations())
// cfg.off_names { [id]: name } what they are called, for the mark on a dish
//               that skipped one (skippedBy())
// cfg.flows     [{ id, name, links }] every flow the venue may use (its own,
//               then the shared ones), in their order: the sequencer's
//               context. Which one is in use is sequencer state (the
//               store's venueState().flow), so each event gets cfg.flow /
//               cfg.flow_id from withFlowInUse(); a config without flows
//               (a screen's, a test's) carries its cfg.flow as it is.
// cfg.flow      [{ id, from: stationId | null, to: stationId, targets: [{ kind, id }], exclude, always }]
//               from null = Orders in; targets [] = everything. exclude: the
//               link takes every dish but the ones its targets name (Except);
//               with no targets it means nothing (every dish). always: every
//               dish the link takes follows it, whatever the other links out
//               of the same box decide (migration 255). A shared flow
//               (resolveSharedFlow()) arrives here already in this shape.

/** Does one filter entry name the dish? */
function targetHits(x, target) {
  switch (x.kind) {
    case 'default': return true
    case 'item': return !!target.item_id && x.id === target.item_id
    case 'section': return !!target.section_id && x.id === target.section_id
    case 'device': return !!target.device_id && x.id === target.device_id
    case 'revenue_stream': return !!target.revenue_stream_id && x.id === target.revenue_stream_id
    case 'order_type': return !!target.order_type_id && x.id === target.order_type_id
    default: return false
  }
}

/** Is the link set to Except (with something to except)? */
export const isExcept = link => !!link?.exclude && (link.targets || []).length > 0

/**
 * How specifically a link's filter matches a dish (lower = more), or Infinity.
 * An Except link takes every dish none of its filters names, ranked after
 * any filter that names the dish and before a link with no filter.
 */
export function linkRank(link, target) {
  if (isExcept(link)) return link.targets.some(x => targetHits(x, target)) ? Infinity : RANK.except
  const list = link.targets && link.targets.length ? link.targets : [{ kind: 'default' }]
  let best = Infinity
  for (const x of list) {
    if (targetHits(x, target) && RANK[x.kind] < best) best = RANK[x.kind]
  }
  return best
}

/** cfg.off of a venue's stations (rows with is_active): the ones switched off, by kind. */
export const offStations = stations => Object.fromEntries((stations || []).filter(s => s.is_active === false).map(s => [s.id, s.kind]))

// Boxes in use that send a dish on with nobody working at them.
const PASSERS = ['sleeper', 'setter', 'balance']

/** cfg.off_names of them: what they are called. */
export const offNames = stations => Object.fromEntries((stations || []).filter(s => s.is_active === false).map(s => [s.id, s.name]))

/**
 * A flow's links that can take a dish somewhere: between stations in use, and
 * through ones switched off that lead on to one in use where someone works,
 * or to a kitchen printer. A Sleeper, Setter or Splitter in use that leads
 * nowhere but to closed stations isn't somewhere. What a venue's config
 * carries, so a link from Orders in says that dishes come in. The same as
 * nextStations() finds dish by dish, for any dish.
 */
export function linksInUse(links, stations) {
  const kind = Object.fromEntries((stations || []).map(s => [s.id, s.kind])), off = offStations(stations)
  const known = (links || []).filter(l => kind[l.to] && (!l.from || kind[l.from]))
  const grow = (start, joins) => {
    const set = new Set(Object.keys(kind).filter(start))
    for (let more = true; more;) {
      more = false
      for (const l of known) if (l.from && !set.has(l.from) && joins(l.from) && set.has(l.to)) { set.add(l.from); more = true }
    }
    return set
  }
  const passes = id => !!off[id] || PASSERS.includes(kind[id])
  const leads = grow(id => !off[id] && (isBumpKind(kind[id]) || kind[id] === 'printer'), passes)
  const closed = grow(id => !!off[id], id => !off[id] && PASSERS.includes(kind[id]))
  const on = id => leads.has(id) || !closed.has(id)
  return known.filter(l => on(l.to) && (!l.from || on(l.from)))
}

/**
 * One dish's links, box by box: next(from) the stations it goes on to
 * (nextStations()), drawn(from) the same with the boxes it passes.
 */
function followFlow(target, cfg) {
  const on = id => !!cfg.stations?.[id], kindAt = id => cfg.stations?.[id]?.kind ?? cfg.off?.[id]
  const outs = {}
  for (const l of cfg.flow || []) if (kindAt(l.to)) (outs[l.from || START] ||= []).push(l)
  const linksOf = id => outs[id || START] || []
  // Each worked out once; a flow that goes in a circle can't be saved, and stops here at what it has so far.
  const once = (start, f) => { const had = {}; return id => { const k = id || START; if (!(k in had)) { had[k] = start; had[k] = f(id) } return had[k] } }
  // Passed: a station switched off, and a Splitter with no station left to share with.
  const passed = once(false, id => !on(id) || (kindAt(id) === 'balance' && linksOf(id).length > 0 && linksOf(id).every(l => !on(l.to))))
  // A box nobody works at whose way on meets a closed station.
  const meetsClosed = once(false, id => linksOf(id).some(l => passed(l.to) || (PASSERS.includes(kindAt(l.to)) && meetsClosed(l.to))))
  // What comes of a dish from here on: 2 someone works on it, 1 it only prints, 0 neither.
  const worthOf = once(0, id => (isBumpKind(kindAt(id)) ? 2 : kindAt(id) === 'printer' ? 1 : kindAt(id) === 'board' ? 0 : worth(next(id))))
  const worth = ids => Math.max(0, ...ids.map(worthOf))
  const view = l => {
    const open = !passed(l.to), to = open ? [l.to] : next(l.to)
    return { link: l, to, worth: open && !(PASSERS.includes(kindAt(l.to)) && meetsClosed(l.to)) ? 2 : worth(to) }
  }
  const taken = once([], from => {
    const all = linksOf(from).map(view).filter(x => x.worth && linkRank(x.link, target) !== Infinity)
    if (from && kindAt(from) === 'balance') {
      if (!passed(from)) return all.filter(x => on(x.link.to))
      // One of its stations, never all: the first in use, as they stand in the list, else the first that leads on.
      const order = [...Object.keys(cfg.stations || {}), ...Object.keys(cfg.off || {})], at = x => order.indexOf(x.link.to)
      return all.sort((a, b) => on(b.link.to) - on(a.link.to) || b.worth - a.worth || at(a) - at(b)).slice(0, 1)
    }
    const out = new Set(), kinds = [false, true].map(printer => {
      const mine = all.filter(x => (kindAt(x.link.to) === 'printer') === printer)
      // A link past a closed station that only prints the dish: when no other takes it.
      return mine.some(x => x.worth === 2) ? mine.filter(x => x.worth === 2) : mine
    })
    for (const mine of kinds) mine.filter(x => x.link.always).forEach(x => out.add(x))
    for (const mine of kinds) {
      const rest = mine.filter(x => !x.link.always), best = Math.min(...rest.map(x => linkRank(x.link, target)))
      rest.filter(x => linkRank(x.link, target) === best).forEach(x => out.add(x))
    }
    return [...out]
  })
  const next = once([], from => [...new Set(taken(from).flatMap(x => x.to))])
  return { next, drawn: from => [...new Set(taken(from).map(x => x.link.to))] }
}

/**
 * The stations a dish goes on to from `from` (null = Orders in): the most
 * specific links that take it (ties all apply), and every Always link that
 * takes it. Links to kitchen printers are ranked only against other links to
 * kitchen printers, so a printer taking every dish still gets the dishes a
 * more specific link sends to a station.
 *
 * A station switched off (cfg.off) is passed: the dish goes on to where that
 * station would have sent it, as if it came from `from` (the owner, 1 Jan
 * 2027). Only towards someone: when nobody works on the dish after it (nothing
 * there, or an order ready board), its link isn't there and the next closest
 * link takes the dish; when it would only print, it does so if no other link
 * takes it. The same for a Sleeper, Setter or Splitter whose way on is closed.
 * A Splitter shares between its stations in use; switched off, or with none of
 * them in use, it is passed by its first station, never by all of them.
 * With nothing switched off none of this applies.
 */
export const nextStations = (from, target, cfg) => followFlow(target, cfg).next(from)

/**
 * A dish's way through the kitchen: { [stationId]: [the nodes before it] },
 * START standing for Orders in. Empty when the flow sends it nowhere. With
 * cfg.show_off the boxes it passes because they are closed are in it too, as
 * the flow designer draws them.
 *   target  { item_id, section_id, device_id, revenue_stream_id, order_type_id }
 *           (device_id: the till or kiosk that sent it; online orders none)
 */
export function itemRoute(target, cfg) {
  const follow = followFlow(target, cfg), nextOf = cfg.show_off ? follow.drawn : follow.next
  const route = {}
  const seen = new Set()
  const queue = [null]
  while (queue.length && seen.size < 200) {
    const node = queue.shift()
    const key = node || START
    if (seen.has(key)) continue
    seen.add(key)
    if (node && cfg.stations?.[node]?.kind === 'board') continue
    for (const next of nextOf(node)) {
      const preds = route[next] || (route[next] = [])
      if (!preds.includes(key)) preds.push(key)
      if (!seen.has(next)) queue.push(next)
    }
  }
  return route
}

function mergeRoutes(routes) {
  const out = {}
  for (const r of routes) {
    for (const [node, preds] of Object.entries(r || {})) {
      const list = out[node] || (out[node] = [])
      for (const p of preds) if (!list.includes(p)) list.push(p)
    }
  }
  return out
}

/**
 * The way one pick of a meal deal takes: a dish picked goes where that dish
 * goes; a typed-in choice (no dish) goes where the deal itself goes.
 *   pick    { item_id, section_id } (item_id null: typed in)
 *   dish    the deal { item_id, section_id }
 *   target  the rest of itemRoute()'s target (order type, stream, till)
 */
function pickRoute(pick, dish, target, cfg) {
  const own = pick?.item_id
    ? { item_id: pick.item_id, section_id: pick.section_id || null }
    : { item_id: dish?.item_id || null, section_id: dish?.section_id || null }
  return itemRoute({ ...target, ...own }, cfg)
}

// ── The mark on a dish that skipped a closed station ───────────
//
// Kept on the dish, or on a meal deal's part, as skips: [{ id, name, from }]:
// prep stations nobody made it at because they were switched off. Written as
// it is sent (skipsOf()), settled when its Splitters are (settleSkips()), and
// added to when a later station works on a dish that passed one closed since
// (keepSkips()). Read with skippedBy().

/**
 * The closed prep stations a dish skips as it is sent: the ones it passes on
 * its way; and, when nobody on that way makes it, the ones it would have gone
 * to had they been open (its link wasn't there, and another only took it to
 * the pass or a printer). way: the route it was given. { skips } or {}.
 * from: what it came from there, for settleSkips().
 */
function skipsOf(pick, dish, target, cfg, way) {
  const shut = Object.keys(cfg.off || {}).filter(id => cfg.off[id] === 'prep')
  if (!shut.length) return {}
  const drawn = pickRoute(pick, dish, target, { ...cfg, show_off: true }), skips = new Map()
  const from = (id, k = 0) => [...new Set((drawn[id] || []).flatMap(p => (p === START || way[p] || k > 40 ? [p] : from(p, k + 1))))]
  for (const id of shut) if (drawn[id] && !way[id]) skips.set(id, { id, name: cfg.off_names?.[id] || 'A station', from: from(id) })
  if (!Object.keys(way).some(id => cfg.stations?.[id]?.kind === 'prep')) {
    const open = { ...cfg, off: {}, stations: { ...cfg.stations, ...Object.fromEntries(Object.entries(cfg.off).map(([id, kind]) => [id, { kind }])) } }
    const ideal = pickRoute(pick, dish, target, open)
    for (const id of shut) if (ideal[id] && !skips.has(id)) skips.set(id, { id, name: cfg.off_names?.[id] || 'A station', from: [START] })
  }
  return skips.size ? { skips: [...skips.values()] } : {}
}

/** Its Splitters decided: a skip on the way of a station not picked isn't one. */
function settleSkips(thing) {
  if (!thing.skips) return
  const left = thing.skips.filter(s => !s.from || s.from.some(f => f === START || thing.route?.[f]))
  if (left.length) thing.skips = left
  else delete thing.skips
}

/** Did someone make it at this station? index: one part of a meal deal. A done the pass wrote past a closed station isn't (timeDone()). */
const madeAt = (item, id, index = null) => !!item.timed?.[id] || (index != null && item.part_ticks?.[id]?.[index] != null)

/** `node` works on a dish now: the closed prep stations before it that nobody made it at are kept on it. */
function keepSkips(item, node, cfg) {
  const shut = ancestors(item.route, node).filter(id => cfg.off?.[id] === 'prep')
  const keep = (thing, index) => {
    const more = shut.filter(id => thing.route?.[id] && !madeAt(item, id, index) && !(thing.skips || []).some(s => s.id === id))
    if (more.length) thing.skips = [...(thing.skips || []), ...more.map(id => ({ id, name: cfg.off_names?.[id] || 'A station' }))]
  }
  if (shut.length && item.parts) item.parts.forEach(keep)
  else if (shut.length) keep(item, null)
}

/**
 * The prep stations nobody made this dish at because they were closed: the
 * ones kept on it, and ones on its way switched off now. [{ id, name, off }],
 * off: still switched off. A meal deal's part: thing is the part, item the
 * dish, index its place. While a Splitter on its way isn't decided (a held
 * course) nobody can say, so none.
 */
export function skippedBy(thing, cfg, item = thing, index = null) {
  if (routeHasBalance(thing.route, cfg || {})) return []
  const kept = (thing.skips || []).filter(s => !(thing.route?.[s.id] && madeAt(item, s.id, index)))
  const now = Object.keys(thing.route || {}).filter(id => cfg?.off?.[id] === 'prep' && !madeAt(item, id, index) && !kept.some(s => s.id === id))
  return [...kept, ...now.map(id => ({ id, name: 'A station' }))]
    .map(s => ({ id: s.id, name: cfg?.off_names?.[s.id] || cfg?.stations?.[s.id]?.name || s.name, off: !!cfg?.off?.[s.id] }))
}

/** It skipped a closed station, and nobody made it at another: the ticket isn't prepared (ticketLook()). */
const unmadeBy = (thing, skipped, cfg, item = thing, index = null) => skipped.length > 0
  && !Object.keys(thing.route || {}).some(id => cfg?.stations?.[id]?.kind === 'prep' && madeAt(item, id, index))

/**
 * A menu dish's way through the kitchen, as the kitchen routes it
 * (itemFromLine(), itemFromOnline()): a meal deal's picks each go their own
 * way and the ways are merged, so the deal reaches every station a pick goes
 * to; any other dish, or a deal with no picks, goes its own way. Places
 * that say where a dish goes without an order (the flow designer's Check a
 * dish, the prep times view) pass every choice a deal offers (dealPicks()),
 * so the way is every station it may reach.
 *   dish    { item_id, section_id }
 *   target  { device_id, revenue_stream_id, order_type_id }
 *   picks   [{ item_id, section_id }] (item_id null: typed in), or null
 */
export function dishRoute(dish, target, cfg, picks = null) {
  if (!picks?.length) return pickRoute(null, dish, target || {}, cfg)
  return mergeRoutes(picks.map(p => pickRoute(p, dish, target || {}, cfg)))
}

/**
 * Every choice a meal deal offers, as picks for dishRoute(): [{ item_id,
 * section_id }] (a typed-in choice once, as item_id null); null when the dish
 * isn't a meal deal. ctx as shared/combos.js stepChoices(): { itemsById
 * (with kind and section_id), sectionItems }; a dish not in it is left out,
 * as on the till.
 */
export function dealPicks(item, ctx = {}) {
  const combo = comboOf(item)
  if (!combo) return null
  const out = []
  const seen = new Set()
  for (const step of combo.steps) {
    for (const c of stepChoices(step, { ...ctx, soldOut: null, selfId: item.id })) {
      const key = c.item_id || 'typed'
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ item_id: c.item_id || null, section_id: c.item_id ? c.section_id ?? null : null })
    }
  }
  return out
}

/** The stations on a dish's way, in the order it meets them. */
export function routeOrder(route) {
  const nodes = Object.keys(route || {})
  const depth = {}
  const d = (id, n = 0) => {
    if (depth[id] != null) return depth[id]
    if (n > 50) return 0
    const preds = (route[id] || []).filter(p => p !== START)
    depth[id] = preds.length ? Math.max(...preds.map(p => d(p, n + 1))) + 1 : 0
    return depth[id]
  }
  return nodes.sort((a, b) => d(a) - d(b))
}

/** The nodes right after `node` on a dish's way. */
export function routeNext(route, node) {
  return Object.keys(route || {}).filter(id => (route[id] || []).includes(node))
}

function descendants(route, node) {
  const out = new Set()
  const queue = [node]
  while (queue.length) {
    for (const n of routeNext(route, queue.shift())) if (!out.has(n)) { out.add(n); queue.push(n) }
  }
  return [...out]
}

function ancestors(route, node) {
  const out = new Set()
  const queue = [node]
  while (queue.length) {
    for (const p of route[queue.shift()] || []) if (p !== START && !out.has(p)) { out.add(p); queue.push(p) }
  }
  return [...out]
}

// ── The flow in use ────────────────────────────────────────────
//
// The flow in use is sequencer state, not set-up (29 Nov 2026): the cloud
// keeps it in pos_settings (kds_active_flow_id, kds_flow_switched_at /
// _by) and the venue hub in its copy (mirror.js), and both change it only
// through kitchen.flow_switched, decided by decideFlowSwitch() in order with
// the other events. So a switch counts from the next event wherever it is
// decided, and the hub and the cloud send each dish the same way.

/** A switch kept on a screen (no connection) longer than this counts no more. */
export const FLOW_SWITCH_STALE_MINS = 15
export const FLOW_SWITCH_OFF = 'This screen can\'t switch the kitchen flow: it can be allowed in Store tech, Kitchen screens'
/**
 * Refusals of a kitchen screen's switch that a newer set-up may lift: a flow
 * made, given its links, or the screen allowed to switch in the office since
 * the set-up was loaded. The venue hub loads its set-up again before it
 * refuses one of these (hub/src/venue.js), as the cloud loads its context
 * again for a flow it lacks (the sequencer's reloadContext()).
 */
export const FLOW_SWITCH_SETUP_CODES = ['flow', 'flow_empty', 'permission']

/**
 * Whether a kitchen screen may put a flow in use: it sends dishes somewhere
 * at the venue (a link from Orders in, of linksInUse()), or the venue's kitchen is off (no
 * dish goes anywhere). Store tech may put any flow in use (the designer shows
 * what it does). The one rule for decideFlowSwitch() and the screens' Not
 * ready (kdsConfig()'s and the bench's flows[].ready). flow: { links } as
 * the sequencer's context has them; kitchenOn: context().kitchen.enabled.
 */
export function flowReadyForScreens(flow, kitchenOn) {
  return !kitchenOn || (flow?.links || []).some(l => !l.from)
}

/** Why a kitchen screen can't put a flow that isn't ready in use (flowReadyForScreens()). */
export const flowEmptyText = name => (name || 'This flow') + ' sends dishes nowhere at this venue: fix it in the Kitchen flow designer'

/**
 * The flow in use: the one `state` names ({ id } as kept), else the first of
 * the venue's flows (a NULL id, a flow deleted since or one the config
 * doesn't have), as activeFlowOf() in the API. kitchen.flows: [{ id, name, links }].
 */
export function flowInUse(kitchen, state) {
  const flows = kitchen?.flows || []
  return flows.find(f => f.id === state?.id) || flows[0] || null
}

/**
 * The kitchen config for one event: the sequencer's context (every flow)
 * with the links of the flow in use as cfg.flow and its id as cfg.flow_id.
 * A config without a list of flows (a kitchen screen's, the bench's, a
 * test's) already carries its own cfg.flow and is given back as it is.
 */
export function withFlowInUse(kitchen, state) {
  if (!kitchen || !Array.isArray(kitchen.flows)) return kitchen
  const f = flowInUse(kitchen, state)
  return { ...kitchen, flow: f?.links || [], flow_id: f?.id || null }
}

/**
 * Decide kitchen.flow_switched (the sequencer, at the cloud and at the venue
 * hub alike). e: the stored event (received_at is when it is decided).
 * ctx: { kitchen (flows, enabled), devices ({ [id]: { kind, name,
 * can_switch_flow } }) }. current: the flow in use as kept ({ id,
 * switched_at, switched_by }, venueState().flow). Who may switch: a kitchen
 * screen of the venue allowed to (its name is who switched), or the server
 * (device_id null: Store tech, payload.by). The flow must be one of the
 * venue's (its own or a shared one). A screen's switch kept offline longer
 * than FLOW_SWITCH_STALE_MINS is refused, and a screen can't put in use a
 * flow that sends dishes nowhere at the venue (Store tech can: the designer
 * shows it). A switch to the flow already in use is accepted and changes
 * nothing, but writes the id down when it was only "the first".
 * -> { ok: false, error, code } or { ok: true, state: what to keep (null:
 * nothing changes), flow: { id, name, switched_at, switched_by, changed } }
 */
export function decideFlowSwitch(e, ctx, current) {
  const p = e.payload || {}
  const no = (error, code) => ({ ok: false, error, code })
  let by = null
  if (e.device_id != null) {
    const d = ctx?.devices?.[e.device_id]
    if (!d || d.kind !== 'kds') return no('Only a kitchen screen can switch the kitchen flow', 'permission')
    if (d.can_switch_flow === false) return no(FLOW_SWITCH_OFF, 'permission')
    by = String(d.name || 'A kitchen screen').slice(0, 120)
  } else {
    by = p.by ? String(p.by).slice(0, 120) : null
  }
  const flow = (ctx?.kitchen?.flows || []).find(f => f.id === p.flow_id)
  if (!flow) return no('Kitchen flow not found', 'flow')
  const at = eventTime(e)
  if (e.device_id != null && e.client_at && ms(at) - ms(e.client_at) > FLOW_SWITCH_STALE_MINS * 60_000) {
    return no('This switch to ' + flow.name + ' waited too long on the screen: switch again', 'stale')
  }
  const was = flowInUse(ctx.kitchen, current)
  if (was?.id === flow.id) {
    const kept = { switched_at: current?.switched_at ?? null, switched_by: current?.switched_by ?? null }
    return {
      ok: true,
      state: current?.id === flow.id ? null : { id: flow.id, ...kept },
      flow: { id: flow.id, name: flow.name, ...kept, changed: false },
    }
  }
  if (e.device_id != null && !flowReadyForScreens(flow, ctx.kitchen?.enabled)) return no(flowEmptyText(flow.name), 'flow_empty')
  return {
    ok: true,
    state: { id: flow.id, switched_at: at, switched_by: by },
    flow: { id: flow.id, name: flow.name, switched_at: at, switched_by: by, changed: true },
  }
}

/**
 * The flow in use as a kitchen screen knows it: what its last kitchen sync
 * said (sync.flow, from the cloud or the venue hub), else its config's
 * starting value (active_flow_id, flow_switched_at / _by).
 */
export function screenFlow(synced, config) {
  if (synced?.id) return synced
  return { id: config?.active_flow_id || null, switched_at: config?.flow_switched_at || null, switched_by: config?.flow_switched_by || null }
}

/** The last switch a screen still has to send, when it would change the flow in use: the event, or null. */
export function waitingFlowSwitch(outbox, inUseId) {
  const e = [...(outbox || [])].reverse().find(x => x.type === KITCHEN_FLOW_SWITCH)
  return e && e.payload?.flow_id !== inUseId ? e : null
}

/**
 * What a kitchen screen says when the flow in use changes (null: nothing).
 * prev / next: { id, switched_at, switched_by } before and now; names: {
 * [flowId]: name }; seen: the states the screen had before ({ id,
 * switched_at }): back to one of them means a switch wasn't kept (the cloud
 * refused one the venue hub had taken). hubGone: the venue hub stopped
 * answering and the screen went back to the cloud, which may not have the
 * switches made through the hub yet.
 */
export function flowSwitchNotice(prev, next, { names = {}, seen = [], hubGone = false } = {}) {
  if (!prev?.id || !next?.id || prev.id === next.id) return null
  const name = id => names[id] || 'another flow'
  if (hubGone) return 'Kitchen flow now: ' + name(next.id) + '. The venue hub isn\'t answering: a switch made through it counts once it is back'
  if (seen.some(x => x.id === next.id && (x.switched_at || null) === (next.switched_at || null))) {
    return 'Kitchen flow back to ' + name(next.id) + ': the switch to ' + name(prev.id) + ' wasn\'t kept'
  }
  return 'Kitchen flow now: ' + name(next.id) + (next.switched_by ? ' (' + next.switched_by + ')' : '')
}

/**
 * One kitchen sync's flow notice, with the states a screen keeps for it
 * (the screen calls this on every sync and keeps `seen` for the next).
 * seen: the flows in use the screen had before ({ id, switched_at }), from
 * the same source; prev / next: the flow in use before this sync and now;
 * from / to: who answered the sync before and now ('cloud' or 'hub:<id>').
 * A switch not kept can only be seen through one source: the venue hub's
 * view takes back a switch the cloud refused. Moving between the hub and
 * the cloud is not that: their views differ for a while (the cloud hasn't
 * had the hub's switches yet), so the states seen through the other source
 * are dropped, and going back to the hub, or the cloud taking the hub's
 * switch, says who switched, as any switch does.
 * -> { text (flowSwitchNotice(), null: nothing to say), seen (to keep) }
 */
export function flowNoticeStep(seen, prev, next, { names = {}, from = 'cloud', to = 'cloud' } = {}) {
  const moved = (from || 'cloud') !== (to || 'cloud')
  const kept = moved ? [] : (seen || [])
  if (!prev?.id || !next?.id || prev.id === next.id) return { text: null, seen: kept }
  const at = x => x.switched_at || null
  const earlier = kept.filter(x => x.id !== prev.id || at(x) !== at(prev))
  const hubGone = moved && String(from || '').startsWith('hub:') && (to || 'cloud') === 'cloud'
  const text = flowSwitchNotice(prev, next, { names, seen: earlier, hubGone })
  // A state of the other source isn't kept to compare with.
  return { text, seen: moved ? [] : [...earlier, { id: prev.id, switched_at: at(prev) }].slice(-6) }
}

/**
 * The flow in use a kitchen screen compares a kitchen sync with
 * (flowNoticeStep()'s prev). first: no sync since the screen started;
 * started: the flow it knew when it started (screenFlow() of its saved sync
 * and its saved config, read before the config is loaded again); now: the
 * flow it has (flowNow()). The first sync compares with what the screen
 * knew when it was turned off, so a screen turned on after a switch (from
 * the office overnight, another screen while it reloaded) says the flow
 * changed and who changed it. A screen that started knowing no flow (just
 * linked, the bench, the live view) has nothing to compare: null, nothing
 * is said.
 */
export function flowBeforeSync({ first = false, started = null, now = null } = {}) {
  if (!first) return now || null
  return started?.id ? started : null
}

// ── Splitters ──────────────────────────────────────────────

const lower = s => String(s || '').trim().toLowerCase()

/** How many a list of dish / option members counts in some dishes (On order counts, Splitter pieces). */
function memberCount(units, members, qty) {
  let count = 0
  for (const u of units) {
    for (const m of members || []) {
      const per = Number(m.qty) || 1
      if (m.kind === 'dish' && m.id && u.item_id === m.id) count += per * qty
      if (m.kind === 'option' && m.label) {
        for (const mod of u.mods || []) if (mod.kind !== 'remove' && lower(mod.label) === lower(m.label)) count += per * qty
      }
    }
  }
  return count
}

/**
 * The pieces one dish counts at a station, with `members` (a dish counts its
 * quantity when no member names it; a meal deal counts its parts that go
 * there).
 */
function piecesAt(i, stationId, members) {
  const qty = Number(i.qty) || 0
  const parts = i.parts ? i.parts.filter(pt => pt.route?.[stationId]) : null
  const units = parts && parts.length ? parts.map(pt => ({ item_id: pt.item_id, mods: pt.mods })) : [{ item_id: i.item_id, mods: i.mods }]
  if (parts && parts.length) units.push({ item_id: null, mods: i.mods })
  return memberCount(units, members, qty) || qty * (parts && parts.length ? parts.length : 1)
}

const toDoAt = (i, stationId, cfg, at) => {
  const s = nodeState(i, stationId, cfg, at)
  return s === 'active' || s === 'upcoming'
}

/**
 * Pieces still to cook at a station: every fired dish on its way there not
 * yet done (here or still on its way), counted with `members` (piecesAt()).
 */
export function stationLoad(orders, stationId, members, cfg, at) {
  let load = 0
  for (const o of Object.values(orders || {})) {
    if (!['active', 'ready'].includes(o.status) || isStale(o, at)) continue
    for (const i of o.items) if (toDoAt(i, stationId, cfg, at)) load += piecesAt(i, stationId, members)
  }
  return load
}

/**
 * How fast a station is getting through its work: seconds per piece over its
 * last bumps (up to PACE_TICKETS, made in the PACE_MINUTES before `at`). A
 * ticket counts from when it reached the station or the station's bump before
 * it, whichever is later, so the time it waited behind other tickets isn't
 * counted twice. Pieces as stationLoad(). null with fewer than two bumps to
 * go on; never under one second a piece.
 */
export function stationPace(orders, stationId, members, cfg, at) {
  const bumps = []
  for (const o of Object.values(orders || {})) {
    for (const b of o.bumps || []) {
      if (b.station_id !== stationId || b.recalled_at || !b.items) continue
      const t = ms(b.at)
      if (!Number.isFinite(t) || (at && t > ms(at))) continue
      let pieces = 0
      for (const [itemId, node] of b.set || []) {
        if (node !== stationId) continue
        const i = o.items.find(x => x.id === itemId)
        if (i) pieces += piecesAt(i, stationId, members)
      }
      if (pieces > 0) bumps.push({ at: t, start: ms(b.started_at), pieces })
    }
  }
  bumps.sort((x, y) => x.at - y.at)
  const from = at ? ms(at) - PACE_MINUTES * 60_000 : -Infinity
  let secs = 0
  let pieces = 0
  let n = 0
  for (let k = bumps.length - 1; k >= 0 && n < PACE_TICKETS; k--) {
    const b = bumps[k]
    if (b.at < from) break
    const prev = k > 0 ? bumps[k - 1].at : null
    const start = Number.isFinite(b.start) ? (prev != null ? Math.max(b.start, prev) : b.start) : prev
    if (start == null) continue
    secs += Math.max(0, b.at - start) / 1000
    pieces += b.pieces
    n++
  }
  return n >= 2 && pieces > 0 ? Math.max(1, secs / pieces) : null
}

/**
 * Orders of one order type with something still to cook at any of these
 * stations (the busy order type rule), leaving out the order `exceptId`.
 */
export function typeWaiting(orders, typeId, stationIds, cfg, at, exceptId = null) {
  let n = 0
  for (const o of Object.values(orders || {})) {
    if (!typeId || o.type !== typeId || o.id === exceptId) continue
    if (!['active', 'ready'].includes(o.status) || isStale(o, at)) continue
    if (o.items.some(i => stationIds.some(id => toDoAt(i, id, cfg, at)))) n++
  }
  return n
}

/**
 * The stations a ticket may go to at a Splitter. With its busy order type
 * rule on and rush_count or more orders of that type waiting at the box's
 * stations (counting this one): that type's tickets go to rush_station_id
 * only, every other ticket to the others. Otherwise (and when the box doesn't
 * link to that station) all of them.
 */
function busyTypeStations(settings, outs, ko, open, cfg, at) {
  const type = settings.rush_type_id
  const to = settings.rush_station_id
  if (!type || !to || !ko || outs.length < 2 || !outs.includes(to)) return outs
  const mine = ko.type === type
  const waiting = typeWaiting(open, type, outs, cfg, at, ko.id) + (mine ? 1 : 0)
  if (waiting < Math.max(1, Number(settings.rush_count) || 1)) return outs
  return mine ? [to] : outs.filter(id => id !== to)
}

/** Each station's pace, the unknown ones at the others' average (none known: all the same). */
function fillPaces(list) {
  const known = list.filter(p => p != null)
  const avg = known.length ? known.reduce((t, p) => t + p, 0) / known.length : 1
  return list.map(p => p ?? avg)
}

/**
 * The Splitters on a ticket's ways, upstream ones first. Read from the ways
 * themselves (item.route, decided when the dishes were sent), never from the
 * flow in use: a held course fired after a switch of the kitchen flow still
 * has the boxes of the flow it was sent by.
 */
function routeBoxes(units, cfg) {
  return routeOrder(mergeRoutes(units.map(u => u.route))).filter(id => isSplitter(cfg, id))
}

/** A Splitter in use, or one switched off since the dish was sent (a held course). */
const isSplitter = (cfg, id) => cfg.stations?.[id]?.kind === 'balance' || cfg.off?.[id] === 'balance'

/** The stations a Splitter shares one dish between, from the dish's own way, in station order. */
function routeOutputs(route, box, cfg) {
  return Object.keys(cfg.stations || {}).filter(id => isBumpKind(cfg.stations[id]?.kind) && (route?.[id] || []).includes(box))
}

/** The pieces one part of a ticket counts at a Splitter (a dish its quantity when no piece names it). */
function unitPieces(u, members) {
  const qty = Number(u.item.qty) || 0
  const units = [u.part ? { item_id: u.part.item_id, mods: u.part.mods } : { item_id: u.item.item_id, mods: u.item.mods }]
  // A meal deal's own options count with its first part that reaches the box.
  if (u.part && u.first) units.push({ item_id: null, mods: u.item.mods })
  return memberCount(units, members, qty) || qty
}

/**
 * Decides every Splitter on a ticket's dishes (the dishes sent or fired
 * together; held ones are left for course.fired), changing their ways in
 * place. `ko` is the kitchen order they're on (its order type for the busy
 * order type rule). Each box sends what reaches it to the station with the
 * fewest pieces still to cook (stationLoad over cfg.balance.open) or, Smart,
 * the one that should be done soonest (those pieces plus the ticket's, times
 * stationPace over cfg.balance.recent), a tie going to the first after the
 * box's last pick (cfg.balance.last), so they take turns. With the busy order
 * type rule on, only the stations busyTypeStations() leaves count. The whole
 * ticket goes to one station unless the box shares big tickets
 * (settings.split_above = N) and more than N pieces reach it: then each dish
 * line (or meal deal part) goes, biggest first, to the station with the least
 * to do counting what this ticket has already put there. One line is never
 * split. Records each box's last pick in cfg.balance.picks for the caller to
 * keep.
 *
 * Which boxes there are and the stations each shares between come from the
 * dishes' own ways (item.route), not from cfg.flow (29 Nov 2026): a course
 * held under one flow and fired after a switch to another is shared out the
 * way it was sent. Dishes whose ways give a box different stations (sent
 * under two flows) are shared out separately, each between its own.
 */
export function balanceTicket(items, cfg, at, ko = null) {
  const units = []
  for (const item of items || []) {
    if (item.parts && item.parts.length) item.parts.forEach(part => units.push({ item, part, route: part.route }))
    else units.push({ item, part: null, route: item.route })
  }
  if (!units.some(u => routeHasBalance(u.route, cfg))) return
  const b = cfg.balance || {}
  for (const box of routeBoxes(units, cfg)) {
    const reaching = units.filter(u => u.route && u.route[box])
    if (!reaching.length) continue
    const settings = stationSettings(cfg.stations?.[box])
    const members = settings.pieces || []
    // The dishes by the stations their ways give the box (one group as a rule).
    const groups = new Map()
    for (const u of reaching) {
      const outs = routeOutputs(u.route, box, cfg)
      const key = outs.join(',')
      if (!groups.has(key)) groups.set(key, { outs, here: [] })
      groups.get(key).here.push(u)
    }
    let lastId = b.last?.[box] || null
    let picked = false
    // What this ticket has put at each station so far (a split ticket, or an earlier group).
    const added = {}
    for (const { outs, here } of groups.values()) {
      if (!outs.length || !cfg.stations?.[box]) {
        // Switched off itself, or its stations all are, since the dishes were
        // sent (a held course): one station's way, never every one's. A closed
        // one is passed there (flowTimes()), so the one that leads on counts.
        // With no station at all the dishes go nowhere past the box.
        for (const u of here) {
          const ways = [...outs, ...Object.keys(cfg.off || {}).filter(id => isBumpKind(cfg.off[id]) && (u.route[id] || []).includes(box))].map(id => collapseBalance(u.route, box, id))
          u.route = ways.find(r => Object.keys(r).some(id => isBumpKind(cfg.stations?.[id]?.kind))) || ways[0] || collapseBalance(u.route, box, null)
        }
        continue
      }
      let last = outs.indexOf(lastId || '')
      const loads = outs.map(id => stationLoad(b.open || {}, id, members, cfg, at) + (added[id] || 0))
      // Smart: seconds a piece at each station; fewest pieces: all the same.
      const paces = settings.share_mode === 'speed'
        ? fillPaces(outs.map(id => stationPace(b.recent || b.open || {}, id, members, cfg, at)))
        : outs.map(() => 1)
      const allowed = busyTypeStations(settings, outs, ko, b.open || {}, cfg, at)
      // The least to do once `add` more pieces are there, a tie to the first
      // station after the last pick.
      const next = add => {
        const score = id => (loads[outs.indexOf(id)] + add) * paces[outs.indexOf(id)]
        const low = Math.min(...allowed.map(score))
        const ring = [...outs.slice(last + 1), ...outs.slice(0, last + 1)]
        const to = ring.find(id => allowed.includes(id) && score(id) - low < 1e-6)
        last = outs.indexOf(to)
        return to
      }
      const seen = new Set()
      for (const u of here) {
        u.first = !!u.part && !seen.has(u.item)
        seen.add(u.item)
        u.pieces = unitPieces(u, members)
      }
      const total = here.reduce((t, u) => t + u.pieces, 0)
      const share = allowed.length > 1 && settings.split_above != null && total > Number(settings.split_above)
      if (!share) {
        const to = next(total)
        added[to] = (added[to] || 0) + total
        for (const u of here) u.route = collapseBalance(u.route, box, to)
      } else {
        // Biggest first; a dish's parts keep their order among equals.
        const biggest = here.map((u, i) => [u, i]).sort((x, y) => y[0].pieces - x[0].pieces || x[1] - y[1]).map(([u]) => u)
        for (const u of biggest) {
          const to = next(u.pieces)
          loads[outs.indexOf(to)] += u.pieces
          added[to] = (added[to] || 0) + u.pieces
          u.route = collapseBalance(u.route, box, to)
        }
      }
      lastId = outs[last]
      picked = true
    }
    if (b.picks && picked) b.picks[box] = lastId
  }
  for (const item of items) {
    const mine = units.filter(u => u.item === item)
    if (item.parts && item.parts.length) {
      for (const u of mine) { u.part.route = u.route; settleSkips(u.part) }
      item.route = mergeRoutes(item.parts.map(pt => pt.route))
    } else if (mine.length) {
      item.route = mine[0].route
      settleSkips(item)
    }
  }
}

/** A dish's way with a Splitter taken out: its dishes go on to `to` only. */
function collapseBalance(route, box, to) {
  const out = {}
  for (const [n, preds] of Object.entries(route)) if (n !== box) out[n] = [...preds]
  const boxPreds = route[box] || []
  for (const [n, preds] of Object.entries(out)) {
    const i = preds.indexOf(box)
    if (i < 0) continue
    preds.splice(i, 1)
    if (n === to) for (const p of boxPreds) if (!preds.includes(p)) preds.push(p)
  }
  // Drop what only the stations not picked led to.
  for (let gone = true; gone;) {
    gone = false
    for (const n of Object.keys(out)) {
      if (out[n].length) continue
      delete out[n]
      gone = true
      for (const preds of Object.values(out)) { const j = preds.indexOf(n); if (j >= 0) preds.splice(j, 1) }
    }
  }
  return out
}

/** Does this way still go through a Splitter (a held course not fired yet)? */
export function routeHasBalance(route, cfg) {
  return Object.keys(route || {}).some(id => isSplitter(cfg, id))
}

/** A dish's way with every Splitter on it decided (`pick(boxId)` -> station id | null). */
export function resolveBalances(route, cfg, pick) {
  let r = route
  for (let n = 0; n < 20; n++) {
    const box = routeOrder(r).find(id => cfg.stations?.[id]?.kind === 'balance')
    if (!box) return r
    r = collapseBalance(r, box, pick(box))
  }
  return r
}

/**
 * What is wrong with a flow (blocks saving): [message].
 *   stations  [{ id, name, kind }]
 *   links     [{ from, to, targets }]
 */
export function flowProblems(stations, links) {
  const byId = Object.fromEntries((stations || []).map(s => [s.id, s]))
  const name = id => (id ? byId[id]?.name || 'a removed station' : 'Orders in')
  const out = []
  const pairs = new Set()
  for (const l of links || []) {
    if (!byId[l.to]) { out.push('A link goes to a station that isn\'t there any more'); continue }
    if (l.from && !byId[l.from]) { out.push('A link comes from a station that isn\'t there any more'); continue }
    if (l.from && l.from === l.to) out.push(name(l.to) + ' links to itself')
    if (l.from && byId[l.from].kind === 'board') out.push(name(l.from) + ' is an order ready board: nothing goes on from it')
    if (l.from && byId[l.from].kind === 'balance') {
      if (!isBumpKind(byId[l.to].kind)) out.push(name(l.from) + ' shares dishes between kitchen stations: link it to prep stations, an expo or runners')
      if ((l.targets || []).length) out.push('Links out of ' + name(l.from) + ' take every dish it gets: remove their filters')
      if (l.always) out.push('Links out of ' + name(l.from) + ' share its dishes: they can\'t be set to Always')
    }
    const key = (l.from || START) + '>' + l.to
    if (pairs.has(key)) out.push(name(l.from) + ' links to ' + name(l.to) + ' twice')
    pairs.add(key)
    for (const t of l.targets || []) {
      if (!FLOW_TARGET_KINDS.includes(t.kind)) out.push('A link has a filter the kitchen doesn\'t know')
      // Every dish but every dish: the link would take nothing.
      else if (t.kind === 'default' && isExcept(l)) out.push('A link set to Except can\'t leave out every dish')
    }
  }
  // Circles: a dish could never get out of one.
  const next = {}
  for (const l of links || []) if (l.from && byId[l.from] && byId[l.to]) (next[l.from] = next[l.from] || []).push(l.to)
  const state = {}
  const path = []
  let circle = null
  const visit = id => {
    if (circle) return
    state[id] = 1
    path.push(id)
    for (const n of next[id] || []) {
      if (state[n] === 1) { circle = [...path.slice(path.indexOf(n)), n]; return }
      if (!state[n]) visit(n)
      if (circle) return
    }
    path.pop()
    state[id] = 2
  }
  for (const id of Object.keys(next)) if (!state[id] && !circle) visit(id)
  if (circle) out.push(circle.map(name).join(' > ') + ' goes round in a circle')
  return [...new Set(out)]
}

/** Things worth knowing about a flow (don't block saving): [message]. */
export function flowWarnings(stations, links) {
  const out = []
  const live = (stations || []).filter(s => s.is_active !== false)
  if (!live.length) return out
  if (!(links || []).some(l => !l.from)) out.push('Nothing comes in yet: link Orders in to the stations that make the dishes.')
  const reach = new Set()
  const queue = [null]
  while (queue.length) {
    const n = queue.shift()
    for (const l of links || []) {
      if ((l.from || null) === n && !reach.has(l.to)) { reach.add(l.to); queue.push(l.to) }
    }
  }
  for (const s of live) if (!reach.has(s.id)) out.push(s.name + ' isn\'t on the way of any dish.')
  for (const s of live) {
    if (s.kind !== 'sleeper') continue
    if (!(links || []).some(l => l.from === s.id)) out.push(s.name + ' holds dishes but sends them nowhere: link it to the stations they go to next.')
  }
  for (const s of live) {
    if (s.kind !== 'balance') continue
    const outs = new Set((links || []).filter(l => l.from === s.id).map(l => l.to))
    if (outs.size < 2) out.push(s.name + (outs.size ? ' has only one station to share with: link it to another.' : ' shares with no stations yet: link it to two or more.'))
    // The busy order type rule sends to a station the box doesn't link to: it never applies.
    const to = s.settings?.rush_type_id && s.settings?.rush_station_id
    if (to && outs.size && !outs.has(to)) {
      const name = (stations || []).find(x => x.id === to)?.name || 'a station'
      out.push(s.name + ' sends busy orders to ' + name + ' but doesn\'t link to it: link it there, or its busy order type rule never applies.')
    }
  }
  return out
}

// ── Shared flows (migration 192) ───────────────────────────────
//
// A shared flow (kds_flows.venue_id NULL) is used by every location. Its
// boxes are named stations; at a location each box is that location's
// station with the same name (case and spaces ignored), so one flow sends
// each location's dishes to its own Grill, Fryer and Pass. Its filters name
// dishes, sections and order types by id (the company's) and revenue streams
// and tills / kiosks by name (each location has its own).
//   flow.boxes  [{ id, name, kind }]
//   flow.links  [{ id, from: boxId | null, to: boxId, targets: [{ kind, id } | { kind, name }], exclude, always }]

/** A station, stream or till name as matched across locations. */
export const flowName = v => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
/** Filters a shared flow keeps by name: each location's own streams and tills. */
export const NAMED_TARGET_KINDS = ['device', 'revenue_stream']

function byFlowName(list) {
  const out = {}
  for (const r of list || []) (out[flowName(r.name)] = out[flowName(r.name)] || []).push(r)
  return out
}

/**
 * A shared flow at one location: { links, matches: { [boxId]: stationId },
 * missing: [box], differs: [{ box, station }] }.
 *   place  { stations: [{ id, name, kind }], streams: [{ id, name }],
 *            devices: [{ id, name }] } (the location's)
 * Links to or from a box the location has no station for are left out, so no
 * dish goes there; a filter naming a stream or till the location doesn't
 * have matches no dish (so an Except link keeps every dish: it stays an
 * Except link, ranked as at the other locations). Of two stations of one name
 * the first counts, one in use before one switched off.
 */
export function resolveSharedFlow(flow, place = {}) {
  const isOff = s => s.is_active === false, list = place.stations || []
  const stations = byFlowName([...list.filter(s => !isOff(s)), ...list.filter(isOff)])
  const named = { revenue_stream: byFlowName(place.streams), device: byFlowName(place.devices) }
  const matches = {}
  const missing = []
  const differs = []
  for (const b of flow?.boxes || []) {
    const st = stations[flowName(b.name)]?.[0]
    if (!st) { missing.push(b); continue }
    matches[b.id] = st.id
    if (b.kind && st.kind !== b.kind) differs.push({ box: b, station: st })
  }
  const targets = list => (list || []).flatMap(t => {
    if (!NAMED_TARGET_KINDS.includes(t.kind)) return [t]
    const hits = named[t.kind][flowName(t.name)] || []
    // Nothing of that name here: an id of null matches no dish.
    return hits.length ? hits.map(h => ({ kind: t.kind, id: h.id })) : [{ kind: t.kind, id: null }]
  })
  const links = []
  for (const l of flow?.links || []) {
    const to = matches[l.to]
    const from = l.from ? matches[l.from] : null
    if (!to || (l.from && !from)) continue
    links.push({ id: l.id, from, to, targets: targets(l.targets), exclude: isExcept(l), always: !!l.always })
  }
  return { links, matches, missing, differs }
}

/**
 * A location's own flow as a shared one: { boxes, links }. Its stations
 * become boxes (box id = station id) and its stream and till filters names.
 *   stations  the location's stations in the flow [{ id, name, kind }]
 *   names     { revenue_stream: { id: name }, device: { id: name } }
 * Of two stations with one name the first is kept; links to the other go,
 * and so do filters naming a stream or till that has gone (an Except link
 * left with none takes every dish).
 */
export function shareFlow(links, stations, names = {}) {
  const boxes = []
  const seen = new Set()
  for (const s of stations || []) {
    const n = flowName(s.name)
    if (!n || seen.has(n)) continue
    seen.add(n)
    boxes.push({ id: s.id, name: String(s.name).trim().replace(/\s+/g, ' '), kind: s.kind })
  }
  const ids = new Set(boxes.map(b => b.id))
  const out = []
  for (const l of links || []) {
    if (!ids.has(l.to) || (l.from && !ids.has(l.from))) continue
    const targets = []
    for (const t of l.targets || []) {
      if (!NAMED_TARGET_KINDS.includes(t.kind)) { targets.push(t); continue }
      const name = names[t.kind]?.[t.id]
      if (name && !targets.some(x => x.kind === t.kind && flowName(x.name) === flowName(name))) targets.push({ kind: t.kind, name })
    }
    // A link whose every filter has gone took only those dishes: it goes too
    // (an Except link took the rest: it now takes every dish).
    if ((l.targets || []).length && !targets.length && !isExcept(l)) continue
    out.push({ id: l.id, from: l.from || null, to: l.to, targets, exclude: isExcept(l) && targets.length > 0, always: !!l.always })
  }
  return { boxes, links: out }
}

/** What is wrong with a shared flow's boxes (blocks saving): [message]. */
export function boxProblems(boxes) {
  const out = []
  const seen = new Set()
  for (const b of boxes || []) {
    const n = flowName(b.name)
    if (!n) out.push('Every box needs a name')
    else if (seen.has(n)) out.push('Two boxes are called ' + String(b.name).trim() + ': each venue finds its station by name')
    seen.add(n)
    if (!STATION_KINDS.includes(b.kind)) out.push('A box has a kind the kitchen doesn\'t know')
  }
  return [...new Set(out)]
}

// ── Building orders and items ──────────────────────────────────

const eventTime = e => e.received_at || e.client_at || null

function kitchenMods(mods = []) {
  return groupModifiers(mods).map(m => ({
    text: modifierText(m),
    label: m.label || '',
    kind: m.prefix === 'no' ? 'remove' : m.base ? 'base' : 'add',
    depth: m.depth || 0,
  }))
}

function headerFromCheck(check, cfg) {
  const number = check.order_no != null ? String(check.order_no)
    : (numberText(check) || '')
  return {
    number,
    counter: check.mode === 'counter',
    board: check.mode === 'counter',
    // "4", or "4 + 5" with tables combined (shared/pos/tables.js).
    table: tableLabel(check, cfg.tables),
    tab: check.table_id ? null : (check.tab_name || null),
    covers: check.covers ?? null,
    server: cfg.staff?.[check.server_id]?.name || null,
    type: check.order_type_id || null,
    type_name: cfg.order_types?.[check.order_type_id]?.name || null,
    // The check's revenue stream: order ready boards can show one stream's
    // orders, matched by name (boards are shared by every location).
    stream: check.revenue_stream_id || null,
    stream_name: cfg.revenue_streams?.[check.revenue_stream_id]?.name || null,
    tent: check.tent || null,
    note: check.note || null,
    // The order's allergy flag (shared/pos/allergy.js) as one line, like an online order's.
    allergy: allergyText(check.allergy) || null,
  }
}

function newOrder(fields, at) {
  return {
    id: null, source: 'till', check_id: null, order_id: null,
    number: '', counter: false, board: false, table: null, tab: null, guest: null,
    covers: null, server: null, type: null, type_name: null, stream: null, stream_name: null, tent: null, promised_at: null, note: null, allergy: null,
    priority: false, status: 'active',
    created_at: at, ready_at: null, ready_event: null, collected_at: null, cancelled_at: null, merged_into: null,
    items: [], bumps: [], changed_at: null, events: 0, updated_at: at,
    ...fields,
  }
}

function itemFromLine(line, check, cfg, at, held, type, deviceId) {
  const rs = line.revenue_stream_id ?? check.revenue_stream_id
  // Splitters stay on the way until balanceTicket() decides them. The
  // till or kiosk that sends the dish counts for links filtered by device.
  const target = { device_id: deviceId || null, revenue_stream_id: rs, order_type_id: type }
  const dish = { item_id: line.item_id, section_id: line.section_id }
  let parts = null
  let route
  if (line.combo && line.combo.length) {
    // Each pick goes where that dish goes; a typed-in choice (no dish)
    // goes where the combo itself goes (pickRoute()), and takes the combo's
    // section (for the screens' section colours, kitchenColours.js).
    parts = line.combo.map(p => {
      const way = pickRoute(p, dish, target, cfg)
      return {
        item_id: p.item_id || null, section_id: (p.item_id ? p.section_id : line.section_id) || null,
        name: p.kitchen_name || p.name, mods: kitchenMods(p.modifiers),
        route: way, ...skipsOf(p, dish, target, cfg, way),
      }
    })
    route = mergeRoutes(parts.map(p => p.route))
  } else {
    route = dishRoute(dish, target, cfg)
  }
  const course = line.course_id ? cfg.courses?.[line.course_id] : null
  return {
    id: line.id, item_id: line.item_id || null, section_id: line.section_id || null, name: line.kitchen_name || line.name, qty: line.qty,
    mods: kitchenMods(line.modifiers), parts,
    note: line.note || null, allergies: line.allergies || [], seat: line.seat ?? null,
    course_id: line.course_id || null, course: course?.name || null, course_sort: course?.sort_order ?? null,
    route, ...(parts ? {} : skipsOf(null, dish, target, cfg, route)),
    sent_at: at, fired_at: held ? null : at, fire_at: null, since: held ? null : at,
    done: {}, reset: {}, voided_at: null, void_reason: null, void_seen: {}, remakes: 0, added: false,
  }
}

function itemFromOnline(i, cfg, at, fireAt, type) {
  const onlineMods = opts => (opts || []).map(o => ({ text: o.label, label: o.label, kind: o.mode === 'base' ? 'base' : 'add', depth: 0 }))
  const target = { revenue_stream_id: i.revenue_stream_id || null, order_type_id: type }
  const dish = { item_id: i.item_id, section_id: i.section_id }
  // A combo's picks, each to its own stations (a typed-in choice goes with the combo: pickRoute()).
  const parts = Array.isArray(i.parts) && i.parts.length ? i.parts.map(p => {
    const way = pickRoute(p, dish, target, cfg)
    return {
      item_id: p.item_id || null, section_id: (p.item_id ? p.section_id : i.section_id) || null,
      name: p.kitchen_name || p.name, mods: onlineMods(p.options),
      route: way, ...skipsOf(p, dish, target, cfg, way),
    }
  }) : null
  const route = parts ? mergeRoutes(parts.map(p => p.route)) : dishRoute(dish, target, cfg)
  return {
    id: String(i.id), item_id: i.item_id || null, section_id: i.section_id || null, name: i.name, qty: i.qty,
    mods: onlineMods(i.options),
    parts, note: i.note || null, allergies: [], seat: null,
    course_id: null, course: null, course_sort: null,
    route, ...(parts ? {} : skipsOf(null, dish, target, cfg, route)),
    sent_at: at, fired_at: fireAt ? null : at, fire_at: fireAt || null, since: fireAt ? null : at,
    done: {}, reset: {}, voided_at: null, void_reason: null, void_seen: {}, remakes: 0, added: false,
  }
}

// ── Item and order state ───────────────────────────────────────

/** Has this item been fired (sent, or its held course fired, or its time come) by `at`? */
export function isFired(item, at) {
  if (item.fired_at) return true
  return !!(item.fire_at && at && ms(item.fire_at) <= ms(at))
}

/** When this item went live in the kitchen (for timers). */
export function liveSince(item) {
  return item.since || item.fired_at || item.fire_at || item.sent_at
}

/**
 * When a dish reached / was done at each node of its way.
 *   arrived(id)  every node before it done (or Orders in: fired), else null
 *   done(id)     bumped there; a board is done when reached; a station no
 *                longer in the flow is passed straight through; a Sleeper
 *                is done its hold after the dish reached it, once `at` is
 *                that late (null before, and with no `at`)
 *   wakes(id)    a Sleeper: when the dish leaves it (arrived + its hold, the
 *                one kept on the dish, holdMs()), even if that is still to
 *                come; null elsewhere or not reached
 *   arrivedVia(id, way)  when the dish came to `id` along one way into it
 *                (`way`: one of item.route[id], START = when it was fired,
 *                another node = when it was done there), else null. Only a
 *                kitchen printer reads its ways one by one (it prints on each,
 *                kitchenPrint.js); arrived() is still the join of them all.
 */
export function flowTimes(item, cfg, at) {
  const route = item.route || {}
  const fired = isFired(item, at) ? liveSince(item) : null
  const gone = id => !!cfg?.stations && !cfg.stations[id]
  const arrived = (id, n = 0) => {
    const preds = route[id] || []
    if (!preds.length || n > 60) return null
    let t = null
    for (const p of preds) {
      const pt = p === START ? fired : done(p, n + 1)
      if (!pt) return null
      t = later(t, pt)
    }
    return later(t, item.reset?.[id] || null)
  }
  const wakes = (id, n = 0) => {
    const a = arrived(id, n)
    if (!a) return null
    if (item.slept?.[id]) return a
    return new Date(ms(a) + holdMs(item, id, cfg)).toISOString()
  }
  const done = (id, n = 0) => {
    if (item.done?.[id]) return item.done[id]
    if (!gone(id) && isSleeper(cfg, id)) {
      const w = wakes(id, n)
      return w && at && ms(w) <= ms(at) ? w : null
    }
    if (gone(id) || noBump(cfg?.stations?.[id]?.kind)) return arrived(id, n)
    return null
  }
  const arrivedVia = (id, way) => {
    if (!(route[id] || []).includes(way)) return null
    const t = way === START ? fired : done(way, 1)
    return t ? later(t, item.reset?.[id] || null) : null
  }
  return {
    arrived: id => arrived(id),
    done: id => done(id),
    wakes: id => (isSleeper(cfg, id) && !gone(id) ? wakes(id) : null),
    arrivedVia: (id, way) => arrivedVia(id, way),
  }
}

/**
 * How long Sleeper `id` holds a dish once it gets there, in ms: the hold
 * decided when the dish was fired and kept on it (item.holds[id].secs,
 * decideHolds()), so nothing changed since moves it. A dish fired before the
 * kitchen kept holds: a Fixed wait's delay_mins as set now (Finish together:
 * not held).
 */
function holdMs(item, id, cfg) {
  const secs = Number(item.holds?.[id]?.secs)
  if (item.holds?.[id] && Number.isFinite(secs)) return Math.max(0, secs) * 1000
  return isTogether(cfg, id) ? 0 : sleepMs(cfg, id)
}

/**
 * An item's state at one node:
 *   'voided' | 'held' (course not fired / order for later) | 'upcoming'
 *   (still at an earlier station) | 'active' | 'done' | 'sleeping' (a
 *   Sleeper holding it now) | null (not on its way)
 */
export function nodeState(item, nodeId, cfg, at) {
  if (!item.route?.[nodeId]) return null
  if (item.voided_at) return 'voided'
  if (!isFired(item, at)) return 'held'
  const f = flowTimes(item, cfg, at)
  if (item.done?.[nodeId]) return 'done'
  if (isSleeper(cfg, nodeId) && f.arrived(nodeId)) return f.done(nodeId) ? 'done' : 'sleeping'
  if (f.arrived(nodeId)) return noBump(cfg?.stations?.[nodeId]?.kind) ? 'done' : 'active'
  return 'upcoming'
}

/** An item's state at a station (nodeState for that station). */
export function itemState(item, station, at, cfg) {
  return nodeState(item, station?.id, cfg, at)
}

/** The stations a dish is waiting at now (reached, not done; boards left out, Sleepers holding it in). */
export function itemWhere(item, cfg, at) {
  if (item.voided_at || !isFired(item, at)) return []
  const f = flowTimes(item, cfg, at)
  return Object.keys(item.route || {}).filter(id =>
    cfg?.stations?.[id] && (!noBump(cfg.stations[id].kind) || isSleeper(cfg, id)) && f.arrived(id) && !f.done(id))
}

/** The Sleepers holding a dish now: [{ station_id, until }]. */
export function itemSleeps(item, cfg, at) {
  if (item.voided_at || !isFired(item, at)) return []
  const f = flowTimes(item, cfg, at)
  return Object.keys(item.route || {})
    .filter(id => isSleeper(cfg, id) && f.arrived(id) && !f.done(id))
    .map(id => ({ station_id: id, until: f.wakes(id) }))
}

/**
 * When a dish's work can start: when it first reached a station that makes
 * or checks dishes. Without a Sleeper on its way that is when it was fired
 * (liveSince); a dish a Sleeper still holds starts when it wakes (a time
 * still to come).
 */
export function workSince(item, cfg, at) {
  const ids = Object.keys(item.route || {})
  if (!ids.some(id => isSleeper(cfg, id))) return liveSince(item)
  const f = flowTimes(item, cfg, at)
  return minTime(ids.filter(id => isBumpKind(cfg?.stations?.[id]?.kind)).map(id => f.arrived(id)))
    || minTime(ids.map(id => f.wakes(id)).filter(w => w && (!at || ms(w) > ms(at))))
    || liveSince(item)
}

// ── Finish together: prep times and holds ──────────────────────

/** The prep time a person set, else the learned one from PREP_LEARN_MIN dishes, else null (seconds). */
export function usedPrepSecs(row) {
  const set = row?.set_secs
  if (set != null && Number.isFinite(Number(set))) return Math.max(0, Math.round(Number(set)))
  const learned = row?.learned_secs
  if (learned != null && Number(row?.learned_n) >= PREP_LEARN_MIN && Number.isFinite(Number(learned))) return Math.max(0, Math.round(Number(learned)))
  return null
}

/** A dish's prep time at a station, in seconds, from cfg.prep_times[station][item_id] (null: none). */
export function prepTimeAt(cfg, stationId, itemId) {
  if (!itemId) return null
  const v = cfg?.prep_times?.[stationId]?.[itemId]
  return Number.isFinite(v) && v >= 0 ? v : null
}

/** A prep station's extra time, in seconds (settings.extra_mins). */
export function extraSecs(cfg, stationId) {
  const st = cfg?.stations?.[stationId]
  if (st?.kind !== 'prep') return 0
  return Math.min(EXTRA_MINS_MAX, Math.max(0, Math.round(Number(st.settings?.extra_mins) || 0))) * 60
}

/** Seconds as the kitchen reads a prep time: "4:30" (null: ""). */
export function prepTimeText(secs) {
  if (secs == null || !Number.isFinite(Number(secs))) return ''
  const s = Math.max(0, Math.round(Number(secs)))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

/**
 * A prep time typed by a person, in seconds: "4:30", "4.5" or "4" (minutes),
 * "" = none (null). Anything else, or over PREP_SECS_MAX: NaN.
 */
export function parsePrepTime(text) {
  const t = String(text ?? '').trim().replace(',', '.')
  if (!t) return null
  let secs = NaN
  const mmss = /^(\d{1,3}):([0-5]\d)$/.exec(t)
  if (mmss) secs = Number(mmss[1]) * 60 + Number(mmss[2])
  else if (/^\d{1,3}(\.\d{1,2})?$/.test(t)) secs = Math.round(Number(t) * 60)
  return Number.isFinite(secs) && secs >= 0 && secs <= PREP_SECS_MAX ? secs : NaN
}

/**
 * A dish's time to finish after Sleeper `sid` (Finish together), the ONE
 * definition: along its way from the Sleeper to where the order's dishes
 * meet (the pass or a runner, an order ready board, or the end of its way),
 * each prep station adds the dish's prep time there (prepTimeAt()) plus the
 * station's extra time (extraSecs()); stations one after another add up, and
 * where the way splits the longer branch counts. Other boxes (a kitchen
 * printer, a Setter, another Sleeper, a Splitter in the designer, a station
 * no longer in use) add nothing. A prep station on the way with no prep time
 * for the dish leaves it with no time to finish (secs null): a Finish
 * together Sleeper doesn't hold it. No prep station on the way: 0 (nothing
 * to make: it waits for the slowest dish, and goes on as soon as the dishes
 * it waits for are done, wakeWaiting()).
 *   route   item.route (or dishRoute() where there is no order: the designer,
 *           the prep times view)
 *   itemId  the dish (a meal deal: the meal deal's own times, at the
 *           stations its picks go to)
 * -> { secs, prep: [{ station_id, prep_secs, extra_secs }], missing: [station ids] }
 */
export function finishAfter(route, itemId, sid, cfg) {
  const r = route || {}
  const prep = []
  const missing = []
  const memo = {}
  const walk = (n, depth) => {
    if (memo[n] !== undefined) return memo[n]
    if (depth > 60) return 0
    const kind = cfg?.stations?.[n]?.kind
    if (kind === 'expo' || kind === 'runner' || kind === 'board') return (memo[n] = 0)
    let own = 0
    if (kind === 'prep') {
      const p = prepTimeAt(cfg, n, itemId)
      const extra = extraSecs(cfg, n)
      prep.push({ station_id: n, prep_secs: p, extra_secs: extra })
      if (p == null) missing.push(n)
      else own = p + extra
    }
    memo[n] = 0
    const next = routeNext(r, n)
    memo[n] = own + (next.length ? Math.max(...next.map(x => walk(x, depth + 1))) : 0)
    return memo[n]
  }
  const first = routeNext(r, sid)
  const secs = first.length ? Math.max(...first.map(n => walk(n, 0))) : 0
  return { secs: missing.length ? null : secs, prep, missing }
}

/**
 * The Finish together Sleeper before Sleeper `sid` on a dish's way, or null.
 * That one holds the dish for its group already (its time to finish counts
 * the stations after `sid` too), so `sid` passes it straight on: two Finish
 * together Sleepers in a row would otherwise hold the quick dishes twice.
 */
export function togetherBefore(route, sid, cfg) {
  const r = route || {}
  const seen = new Set()
  const queue = [...(r[sid] || [])]
  while (queue.length && seen.size < 200) {
    const n = queue.shift()
    if (n === START || seen.has(n)) continue
    seen.add(n)
    if (isTogether(cfg, n)) return n
    queue.push(...(r[n] || []))
  }
  return null
}

/** Is a dish behind Finish together Sleeper `sid` still being made (a prep station after it not done yet)? */
function stillCooking(item, sid, cfg, at) {
  if (item.voided_at || !isFired(item, at) || !item.route?.[sid] || item.holds?.[sid]?.finish == null) return false
  const after = finishAfter(item.route, item.item_id, sid, cfg).prep.map(x => x.station_id)
  if (!after.length) return false
  const f = flowTimes(item, cfg, at)
  return after.some(n => !f.done(n))
}

/**
 * When a dish still being made behind Finish together Sleeper `sid` should
 * be done, in ms: when it left the Sleeper plus its kept time to finish, or,
 * remade since (item.remade_at), the remake plus that time (it is made again
 * from there; a remake at the second of two prep stations counts both).
 * null: it hasn't reached the Sleeper.
 */
function expectedEnd(item, sid, cfg, at) {
  const w = flowTimes(item, cfg, at).wakes(sid)
  if (!w) return null
  const from = item.remade_at ? Math.max(ms(w), ms(item.remade_at)) : ms(w)
  return from + item.holds[sid].finish * 1000
}

/**
 * How long each Sleeper on their way holds a group of dishes (the dishes one
 * send fires, a held course as it is fired, an online order as it comes in),
 * decided once and kept on each dish, changing them in place:
 *   item.holds[sleeperId] = { secs, finish, group, joins, rush }
 *     secs    how long the Sleeper holds the dish once it gets there
 *     finish  Finish together only: its time to finish after the Sleeper
 *             (finishAfter()), null when it has no prep time
 *     group   Finish together only: the group, named by the id of its first
 *             dish (line ids are unique, so groups stay apart when checks
 *             are merged or dishes moved)
 *     joins   Finish together only, when there are any: the groups of the
 *             order's dishes still cooking behind the Sleeper and not yet
 *             past their due time (expectedEnd()), the ones this group was
 *             held to finish with; wakeWaiting() waits for those and the
 *             group's own dishes, never for a group decided later
 *     rush    a Rush order's dish: the hold it would have (secs is 0 while
 *             the Rush is on; restoreHeld() gives it back if the Rush is
 *             taken off before the dish gets there)
 * A Fixed wait holds every dish delay_mins. Finish together: the group's
 * longest time to finish less the dish's own, so the slowest goes straight
 * through; when the order has dishes still cooking behind the Sleeper from
 * before (a dish added later), the group finishes with the latest of them
 * (expectedEnd(): its wake, or its remake, plus its kept finish) if it can,
 * else goes as it would alone. Never longer than delay_mins; a dish with no
 * prep time isn't held, nor one held already by a Finish together Sleeper
 * before this one (togetherBefore()). A dish that already has a hold at a
 * Sleeper keeps it; afterwards a hold only gets shorter (wakeWaiting(), a
 * Rush). `o`: the kitchen order the group is on (its other dishes, its
 * priority).
 */
export function decideHolds(group, o, cfg, at) {
  const sleepers = Object.keys(cfg?.stations || {}).filter(id => isSleeper(cfg, id))
  if (!sleepers.length || !group?.length) return
  const mine = new Set(group)
  const gid = (group.find(i => !i.holds) || group[0]).id ?? null
  for (const sid of sleepers) {
    const here = group.filter(i => !i.voided_at && i.route?.[sid] && !i.holds?.[sid])
    if (!here.length) continue
    const keep = (i, h) => { i.holds = { ...(i.holds || {}), [sid]: h } }
    const cap = sleepMs(cfg, sid) / 1000
    if (!isTogether(cfg, sid)) {
      for (const i of here) keep(i, { secs: cap })
      continue
    }
    const finish = here.map(i => finishAfter(i.route, i.item_id, sid, cfg).secs)
    const known = finish.filter(v => v != null)
    const longest = known.length ? Math.max(...known) : 0
    // Dishes of this order from before, still being made behind this Sleeper:
    // when they should be done, and the groups of those still due (the ones
    // this group joins; one overdue already is not waited for).
    let target = null
    const joins = new Set()
    for (const j of o?.items || []) {
      if (mine.has(j) || !stillCooking(j, sid, cfg, at)) continue
      const end = expectedEnd(j, sid, cfg, at)
      if (end == null || end <= ms(at)) continue
      if (target == null || end > target) target = end
      if (j.holds[sid].group != null) joins.add(j.holds[sid].group)
    }
    const kept = { group: gid, ...(joins.size ? { joins: [...joins] } : {}) }
    here.forEach((i, k) => {
      const fin = finish[k]
      if (fin == null || togetherBefore(i.route, sid, cfg)) { keep(i, { secs: 0, finish: fin, ...kept }); return }
      let wait = longest - fin
      const a = target != null ? flowTimes(i, cfg, at).arrived(sid) : null
      if (a) wait = Math.max(wait, (target - ms(a)) / 1000 - fin)
      const secs = Math.min(cap, Math.max(0, Math.round(wait)))
      keep(i, o?.priority ? { secs: 0, finish: fin, ...kept, ...(secs > 0 ? { rush: secs } : {}) } : { secs, finish: fin, ...kept })
    })
  }
}

// A hold a Finish together Sleeper decided (it keeps the dish's finish,
// null too); a Fixed wait's is { secs } alone.
const isTogetherHold = h => !!h && typeof h === 'object' && 'finish' in h

/**
 * A Rush (kitchen.priority on, or dishes joining a Rush order): a dish a
 * Finish together Sleeper holds goes on now. One that hasn't reached the
 * Sleeper yet (an online order for later, a dish on its way to it) won't
 * wait there while the Rush is on: its hold is kept aside (`rush`) for
 * restoreHeld(). A dish with no hold yet (a course not fired) gets none
 * here: decideHolds() sees the Rush when it is fired. A Fixed wait isn't
 * woken. Changes the order's dishes in place.
 */
function wakeHeld(o, cfg, at) {
  for (const i of o.items || []) {
    if (i.voided_at || !i.holds) continue
    const f = flowTimes(i, cfg, at)
    for (const [sid, h] of Object.entries(i.holds)) {
      if (!isTogetherHold(h) || i.slept?.[sid] || f.done(sid)) continue
      const a = f.arrived(sid)
      if (a) {
        const secs = Math.max(0, Math.floor((ms(at) - ms(a)) / 1000))
        if (Number(h.secs) > secs) i.holds = { ...i.holds, [sid]: { ...h, secs } }
      } else if (Number(h.secs) > 0) {
        i.holds = { ...i.holds, [sid]: { ...h, secs: 0, rush: Number(h.secs) } }
      }
    }
  }
}

/**
 * A Rush taken off (or dishes moved to an order that isn't one): a dish
 * whose hold was kept aside for the Rush (`rush`, wakeHeld() or
 * decideHolds()) gets it back if it hasn't reached the Sleeper yet; one that
 * went through while the Rush was on stays gone.
 */
function restoreHeld(o, cfg, at) {
  for (const i of o.items || []) {
    if (!i.holds) continue
    const f = flowTimes(i, cfg, at)
    for (const [sid, h] of Object.entries(i.holds)) {
      if (h?.rush == null) continue
      const { rush, ...kept } = h
      i.holds = { ...i.holds, [sid]: f.arrived(sid) ? kept : { ...kept, secs: rush } }
    }
  }
}

/**
 * Finish together: a dish a Sleeper still holds, waiting for the order's
 * other dishes, goes on as soon as they no longer need it to wait (bumped
 * sooner than their prep times say, voided). A dish waits only for its own
 * group (the dishes fired with it) and the earlier groups it was held to
 * finish with (holds[].joins, decideHolds()), never for a group decided
 * after it: a course fired later, or a dish added later, never holds back
 * a group sent before it. The dishes of a group still asleep there then
 * finish together with the latest of those dishes still being made behind
 * the Sleeper (expectedEnd()), or among themselves when none is. Groups go
 * after the groups they join, so a later group counts an earlier one's new
 * times in the same event. A hold only ever gets shorter here.
 * refreshStatus() runs it before it works out the order's status, so a dish
 * with nothing to make (a drink straight to an order ready board) that
 * waited for the last dish bumped reaches the board in that same event and
 * the order turns ready: nothing runs on a Sleeper's wake by itself. While a
 * dish a group waits for is on its way to the Sleeper (fired, not there
 * yet) that group changes nothing there: when that one gets there isn't
 * known. Changes the order's dishes in place.
 */
function wakeWaiting(o, cfg, at) {
  const now = ms(at)
  if (!Number.isFinite(now)) return
  const behind = {}
  for (const i of liveItems(o)) {
    if (!isFired(i, at)) continue
    for (const [sid, h] of Object.entries(i.holds || {})) {
      if (isTogetherHold(h) && h.finish != null && i.route?.[sid]) (behind[sid] ||= []).push(i)
    }
  }
  for (const [sid, items] of Object.entries(behind)) {
    if (!isSleeper(cfg, sid)) continue
    const groups = new Map()
    for (const i of items) {
      const g = i.holds[sid].group ?? null
      if (!groups.has(g)) groups.set(g, [])
      groups.get(g).push(i)
    }
    const joinsOf = g => (groups.get(g)[0].holds[sid].joins || []).filter(j => j !== g && groups.has(j))
    // Each group after the groups it joins (they were decided before it).
    const order = []
    const seen = new Set()
    const visit = g => {
      if (seen.has(g)) return
      seen.add(g)
      for (const j of joinsOf(g)) visit(j)
      order.push(g)
    }
    for (const g of groups.keys()) visit(g)
    for (const g of order) {
      const mine = groups.get(g)
      const asleep = []
      let target = -Infinity
      let unknown = false
      for (const i of [...mine, ...joinsOf(g).flatMap(j => groups.get(j))]) {
        const f = flowTimes(i, cfg, at)
        const a = f.arrived(sid)
        if (!a) { unknown = true; break }
        if (mine.includes(i) && !i.slept?.[sid] && !f.done(sid)) {
          asleep.push([i, a])
          target = Math.max(target, now + i.holds[sid].finish * 1000)
        } else if (stillCooking(i, sid, cfg, at)) {
          target = Math.max(target, expectedEnd(i, sid, cfg, at) ?? -Infinity)
        }
      }
      if (unknown || !asleep.length) continue
      for (const [i, a] of asleep) {
        const h = i.holds[sid]
        const wake = Math.max(now, target - h.finish * 1000)
        const secs = Math.max(0, Math.floor((wake - ms(a)) / 1000))
        if (secs < Number(h.secs)) i.holds = { ...i.holds, [sid]: { ...h, secs } }
      }
    }
  }
}

const liveItems = o => o.items.filter(i => !i.voided_at)
const kindOf = (cfg, id) => cfg?.stations?.[id]?.kind
const routeNodes = (item, cfg) => Object.keys(item.route || {}).filter(id => !cfg?.stations || cfg.stations[id])

/**
 * Where an order stands:
 *   ready        every dish has reached every board and runner on its way,
 *                and dishes with neither are done everywhere
 *   finished     every dish is done at every station on its way
 *   handedOver   finished, and every dish's way ends at a runner (the runner
 *                took it out, so nobody collects it from a board)
 */
export function orderFacts(o, cfg, at) {
  let ready = true
  let finished = true
  let runnerEnds = true
  let any = false
  for (const i of liveItems(o)) {
    if (!isFired(i, at)) { ready = false; finished = false; runnerEnds = false; continue }
    const nodes = routeNodes(i, cfg)
    if (!nodes.length) continue
    any = true
    const f = flowTimes(i, cfg, at)
    const ends = nodes.filter(id => ['board', 'runner'].includes(kindOf(cfg, id)))
    const bumpNodes = nodes.filter(id => !noBump(kindOf(cfg, id)))
    const allDone = bumpNodes.every(id => f.done(id))
    if (ends.length ? !ends.every(id => f.arrived(id)) : !allDone) ready = false
    if (!allDone) finished = false
    const endsAtRunner = nodes.some(id => kindOf(cfg, id) === 'runner' && !nodes.some(n => (i.route[n] || []).includes(id)))
    if (!endsAtRunner) runnerEnds = false
  }
  return { ready, finished, handedOver: any && finished && runnerEnds }
}

function touch(o, at) {
  o.events = (o.events || 0) + 1
  o.updated_at = at || o.updated_at
}

/**
 * Keep the order's status in step with its items.
 *   - everything voided: cancelled
 *   - not ready (new work, a remake, a dish brought back): active
 *   - ready (orderFacts): ready; handed over by a runner: collected
 * First, dishes a Finish together Sleeper holds for dishes now done go on
 * (wakeWaiting()), so the status this event leaves is the one they make.
 */
function refreshStatus(o, cfg, at, eventId) {
  if (o.status === 'merged') return
  wakeWaiting(o, cfg, at)
  const live = liveItems(o)
  if (!live.length) {
    if (o.items.length && o.status !== 'cancelled') { o.status = 'cancelled'; o.cancelled_at = at }
    return
  }
  if (o.status === 'cancelled') {
    if (o.cancelled_by_server) return
    o.status = 'active'
    o.cancelled_at = null
  }
  const f = orderFacts(o, cfg, at)
  if (!f.ready) {
    if (o.status !== 'active') {
      o.status = 'active'
      o.ready_at = null
      o.ready_event = null
      o.collected_at = null
    }
    return
  }
  if (o.status === 'active') {
    o.status = 'ready'
    o.ready_at = at
    o.ready_event = eventId || null
  }
  if (o.status === 'ready' && f.handedOver) {
    o.status = 'collected'
    o.collected_at = at
    o.collected_event = eventId || null
  }
}

// ── Till events ────────────────────────────────────────────────

/**
 * Kitchen orders a sequenced till event changes.
 *   e       the event (with received_at)
 *   before  { [checkId]: check } before the event
 *   after   { [checkId]: check } the checks it changed
 *   orders  { [id]: kitchen order } the ones kitchenOrdersForCheckEvent(e) names that exist
 *   cfg     kitchen config: { enabled, stations, flow, courses, tables, staff, order_types }
 * Returns { [id]: order } (new objects; the input is never changed).
 */
export function kitchenForCheckEvent(e, before = {}, after = {}, orders = {}, cfg = {}) {
  if (!cfg.enabled || !KITCHEN_CHECK_EVENTS.includes(e.type)) return {}
  const at = eventTime(e)
  const p = e.payload || {}
  const out = {}
  const get = id => out[id] || (orders[id] ? (out[id] = clone(orders[id])) : null)
  const check = after[e.check_id] || before[e.check_id]
  if (!check) return {}

  const ensure = c => {
    const o = get(c.id)
    if (o) return o
    out[c.id] = newOrder({ id: c.id, source: 'till', check_id: c.id, ...headerFromCheck(c, cfg) }, at)
    return out[c.id]
  }
  const refreshHeader = (o, c) => {
    const h = headerFromCheck(c, cfg)
    for (const k of ['number', 'counter', 'board', 'table', 'tab', 'covers', 'server', 'type', 'type_name', 'stream', 'stream_name', 'tent', 'note', 'allergy']) o[k] = h[k]
  }

  switch (e.type) {
    case 'lines.sent': {
      const ids = new Set(p.line_ids)
      const was = before[e.check_id]
      // A retail or service line (no_kitchen, migration 267) is sent with the
      // rest but never reaches a kitchen screen or ticket.
      const lines = check.lines.filter(l => ids.has(l.id) && l.send_id === p.send_id && !l.no_kitchen
        && (was?.lines.find(x => x.id === l.id)?.status ?? 'new') === 'new')
      if (!lines.length) return {}
      const o = ensure(check)
      refreshHeader(o, check)
      const hadItems = o.items.length > 0
      const sent = []
      for (const l of lines) {
        if (o.items.some(i => i.id === l.id)) continue
        const item = itemFromLine(l, check, cfg, at, l.held, o.type, e.device_id)
        item.added = hadItems
        o.items.push(item)
        sent.push(item)
      }
      // Splitters for what goes now; a held course keeps its boxes until it's
      // fired. Then how long each Sleeper holds what goes now (Finish together).
      balanceTicket(sent.filter(i => i.fired_at), cfg, at, o)
      decideHolds(sent.filter(i => i.fired_at), o, cfg, at)
      if (hadItems) o.changed_at = at
      refreshStatus(o, cfg, at, e.id)
      touch(o, at)
      break
    }

    case 'course.fired': {
      const o = get(e.check_id)
      if (!o) return {}
      const fired = []
      for (const i of o.items) {
        if (i.course_id === p.course_id && !i.fired_at && !i.voided_at) {
          i.fired_at = at
          i.since = at
          fired.push(i)
        }
      }
      if (!fired.length) return {}
      // Splitters on the course's way are decided now, with the kitchen as it
      // is, then its Sleepers' holds (the course finishes together).
      balanceTicket(fired, cfg, at, o)
      decideHolds(fired, o, cfg, at)
      o.changed_at = at
      refreshStatus(o, cfg, at, e.id)
      touch(o, at)
      break
    }

    case 'line.voided': {
      const o = get(e.check_id)
      if (!o) return {}
      const item = o.items.find(i => i.id === p.line_id)
      if (!item || item.voided_at) return {}
      const reason = String(p.reason || '').trim() || null
      if (p.qty != null && p.qty < item.qty && p.new_line_id) {
        item.qty -= p.qty
        o.items.splice(o.items.indexOf(item) + 1, 0, { ...clone(item), id: p.new_line_id, qty: p.qty, voided_at: at, void_reason: reason, void_seen: {} })
      } else {
        item.voided_at = at
        item.void_reason = reason
      }
      o.changed_at = at
      refreshStatus(o, cfg, at, e.id)
      touch(o, at)
      break
    }

    case 'lines.moved': {
      const from = get(e.check_id)
      if (!from) return {}
      const ids = new Set(p.line_ids)
      const moving = from.items.filter(i => ids.has(i.id))
      if (!moving.length) return {}
      const target = after[p.to_check_id]
      if (!target) return {}
      const to = ensure(target)
      refreshHeader(to, target)
      from.items = from.items.filter(i => !ids.has(i.id))
      to.items.push(...moving.map(i => ({ ...i, added: to.items.length > 0 })))
      // Finish together holds follow the order the dishes are on now: a Rush or not.
      if (to.priority) wakeHeld(to, cfg, at)
      else restoreHeld(to, cfg, at)
      from.changed_at = at
      to.changed_at = at
      if (!from.items.length) { from.status = 'merged'; from.merged_into = to.id }
      else refreshStatus(from, cfg, at, e.id)
      refreshStatus(to, cfg, at, e.id)
      touch(from, at)
      touch(to, at)
      break
    }

    case 'check.merged': {
      const from = get(e.check_id)
      if (!from || !from.items.length) return {}
      const target = after[p.into_check_id]
      if (!target) return {}
      const to = ensure(target)
      refreshHeader(to, target)
      to.items.push(...from.items.map(i => ({ ...i, added: to.items.length > 0 })))
      to.priority = to.priority || from.priority
      // A Rush (either one's) wakes what Finish together Sleepers hold, the joined dishes' too.
      if (to.priority) wakeHeld(to, cfg, at)
      else restoreHeld(to, cfg, at)
      from.items = []
      from.status = 'merged'
      from.merged_into = to.id
      to.changed_at = at
      refreshStatus(to, cfg, at, e.id)
      touch(from, at)
      touch(to, at)
      break
    }

    default: {
      // Header changes: table moved, renamed, covers, server, note, allergy flag.
      const o = get(e.check_id)
      if (!o) return {}
      refreshHeader(o, check)
      touch(o, at)
    }
  }
  return out
}

// ── Kitchen events ─────────────────────────────────────────────

const fail = (error, code = 'refused') => ({ ok: false, error, code })

/** Has this station had the dish in front of it (reached it, or shows dishes early)? */
function seenAt(item, station, cfg) {
  const preds = item.route?.[station.id]
  if (!preds) return false
  if (stationSettings(station).show_upcoming || preds.includes(START)) return true
  const f = flowTimes({ ...item, voided_at: null }, cfg, item.voided_at)
  return !!f.arrived(station.id)
}

function voidsToSee(o, station, cfg) {
  return o.items.filter(i => i.voided_at && i.route?.[station.id] && !i.done[station.id] && !i.void_seen?.[station.id] && seenAt(i, station, cfg))
}

function qtyOf(items) {
  return items.reduce((s, i) => s + (Number(i.qty) || 0), 0)
}

/** When the station's work on these dishes started (the pass: the order's age;
 *  elsewhere: when the dishes reached it). */
function startedAt(items, station, cfg, at) {
  const times = items.map(i => {
    if (station.kind === 'expo') return workSince(i, cfg, at)
    return flowTimes(i, cfg, at).arrived(station.id) || liveSince(i)
  }).map(ms).filter(Number.isFinite)
  return times.length ? new Date(Math.min(...times)).toISOString() : at
}

function bumpRecord(e, station, at, set, items, cfg, extra = {}) {
  const start = startedAt(items, station, cfg, at)
  return {
    id: e.id, station_id: station.id, kind: station.kind, at, set,
    started_at: start,
    seconds: Math.max(0, Math.round((ms(at) - ms(start)) / 1000)),
    items: qtyOf(items), recalled_at: null, ...extra,
  }
}

const nameOf = (cfg, id) => cfg?.stations?.[id]?.name || 'another station'

/**
 * What the Sleepers before `node` on a dish's way held it for, in seconds
 * (kitchen dish times' asleep_seconds). `f`: the dish's flowTimes().
 */
export function sleptBefore(item, node, cfg, f) {
  let total = 0
  for (const z of ancestors(item.route || {}, node)) {
    if (!isSleeper(cfg, z)) continue
    const a = f.arrived(z)
    const d = f.done(z)
    const s = a && d ? Math.round((ms(d) - ms(a)) / 1000) : 0
    if (s > 0) total += s
  }
  return total
}

/**
 * Kitchen dish times (shared/pos/kitchenTimes.js): when and how a dish was
 * done at a station someone taps, kept the moment it is done there, so
 * nothing changed afterwards (a Sleeper's delay, a move to another check, a
 * tick taken back, another dish's bump) can change what it says:
 *   item.timed[station] = { at, how, reached, asleep }
 *     at       its done time there (item.done[station] when it was written)
 *     how      'tapped' (done on its own: a prep tap, or the tick that bumped
 *              the pass), 'alone' / 'with_ticket' (a bump of this one dish /
 *              of several), 'later_station' (a later station took it
 *              through), 'order_ready' (the order set ready or collected
 *              from outside)
 *     reached  flowTimes().arrived(station) at that moment
 *     asleep   sleptBefore() at that moment
 * `done`: [[node, how]] just marked done on this item. Every write of
 * item.done goes through here; notDone() takes both back.
 */
function timeDone(item, done, cfg, at) {
  const list = done.filter(([n]) => isBumpKind(cfg?.stations?.[n]?.kind))
  if (!list.length) return
  const f = flowTimes(item, cfg, at)
  item.timed = { ...(item.timed || {}) }
  for (const [n, how] of list) item.timed[n] = { at, how, reached: f.arrived(n) || at, asleep: sleptBefore(item, n, cfg, f) }
}

/** A dish isn't done at `node` any more (undone, recalled, remade). */
function notDone(item, node) {
  delete item.done[node]
  if (item.timed?.[node]) {
    item.timed = { ...item.timed }
    delete item.timed[node]
  }
}

/** Mark a dish done everywhere before `node` (it is at `node` now): a later station took it through. */
function finishBefore(item, node, at, set, cfg) {
  keepSkips(item, node, cfg)
  timeDone(item, markBefore(item, node, at, set), cfg, at)
}

function markBefore(item, node, at, set) {
  const done = []
  for (const a of ancestors(item.route, node)) {
    if (!item.done[a]) { item.done[a] = at; set.push([item.id, a]); done.push([a, 'later_station']) }
  }
  return done
}

/** Mark a dish done at `node` (`how`, timeDone()) and, for a forced finish, everywhere before it. */
function finish(item, node, at, set, force, how, cfg) {
  keepSkips(item, node, cfg)
  const done = force ? markBefore(item, node, at, set) : []
  if (!item.done[node]) { item.done[node] = at; set.push([item.id, node]); done.push([node, how]) }
  timeDone(item, done, cfg, at)
}

/** A dish sent back to `node` (undone, recalled) isn't ticked off after it any more. */
function untickAfter(item, node) {
  dropPartTicks(item, descendants(item.route, node))
  const after = item.checked ? descendants(item.route, node).filter(n => item.checked[n]) : []
  if (!after.length) return
  const checked = { ...item.checked }
  for (const n of after) delete checked[n]
  item.checked = checked
}

// ── A meal deal's parts ticked one by one ──────────────────────

/** The places in item.parts a station shows: a prep station, the parts made there; the pass and runners, all of them. */
export function stationPartIndexes(item, station) {
  const parts = Array.isArray(item?.parts) ? item.parts : []
  const all = parts.map((_, i) => i)
  return isOrderLevel(station) ? all : all.filter(i => parts[i]?.route?.[station?.id])
}

/** The parts ticked off at a station (not counting the whole dish being done or ticked off there). */
function partTicksAt(item, stationId) {
  return Object.keys(item.part_ticks?.[stationId] || {}).map(Number).filter(Number.isInteger)
}

/** Keep these parts ticked off at a station (none: the station's part ticks go), each with when it was ticked. */
function setPartTicks(item, stationId, indexes, at) {
  const was = item.part_ticks?.[stationId] || {}
  const ticks = { ...(item.part_ticks || {}) }
  const list = [...new Set(indexes)].sort((a, b) => a - b)
  if (list.length) ticks[stationId] = Object.fromEntries(list.map(i => [i, was[i] || at]))
  else delete ticks[stationId]
  if (Object.keys(ticks).length) item.part_ticks = ticks
  else delete item.part_ticks
}

function dropPartTicks(item, stationIds) {
  if (!item.part_ticks || !stationIds.some(id => item.part_ticks[id])) return
  const ticks = { ...item.part_ticks }
  for (const id of stationIds) delete ticks[id]
  if (Object.keys(ticks).length) item.part_ticks = ticks
  else delete item.part_ticks
}

/**
 * The parts an event names, checked against the parts the station shows.
 * Returns { parts, here } (parts null: the whole dish), or a refusal.
 */
function partsTapped(item, station, p) {
  if (p.parts == null) return { parts: null, here: stationPartIndexes(item, station) }
  const here = stationPartIndexes(item, station)
  if (!here.length) return fail('This dish has no parts to tick off one by one', 'parts')
  const parts = [...new Set(p.parts)]
  const away = parts.filter(i => !here.includes(i))
  if (away.length) {
    const pt = item.parts?.[away[0]]
    return fail(pt ? pt.name + ' isn\'t made at ' + station.name : 'That part isn\'t on this dish', 'parts')
  }
  return { parts, here }
}

/**
 * The dishes a station's bump finishes: those it has now, and at the pass or
 * a runner showing dishes before they arrive, those still on their way.
 */
function bumpable(o, station, st, cfg, at) {
  const early = isOrderLevel(station) && st.show_upcoming
  return liveItems(o).filter(i => {
    if (!i.route?.[station.id]) return false
    const s = nodeState(i, station.id, cfg, at)
    return s === 'active' || (early && s === 'upcoming')
  })
}

/**
 * A station's bump (BUMP / READY / DONE, or the last dish ticked off): its
 * dishes done there (the pass's and a runner's dishes still on their way done
 * everywhere before it too), its voids seen, and a bump record. Returns null,
 * or a refusal when there is nothing to bump.
 */
function bumpStation(o, station, st, cfg, at, e, log, extra = {}) {
  const mine = liveItems(o).filter(i => i.route?.[station.id])
  const active = mine.filter(i => nodeState(i, station.id, cfg, at) === 'active')
  const upcoming = isOrderLevel(station) && st.show_upcoming
    ? mine.filter(i => nodeState(i, station.id, cfg, at) === 'upcoming') : []
  const voids = voidsToSee(o, station, cfg)
  if (!active.length && !upcoming.length && !voids.length) {
    const coming = mine.filter(i => nodeState(i, station.id, cfg, at) === 'upcoming')
    if (coming.length) return fail('Still at ' + [...new Set(coming.flatMap(i => itemWhere(i, cfg, at)))].map(id => nameOf(cfg, id)).join(', '), 'upcoming')
    return fail('Nothing to bump at ' + station.name, 'nothing')
  }
  const set = []
  // How each was finished here (timeDone()): the dish whose tick bumped the
  // ticket was done on its own; the others went with it, or alone.
  const several = active.length + upcoming.length > 1
  const how = i => (extra.by_items && i.checked?.[station.id] === at ? 'tapped' : several ? 'with_ticket' : 'alone')
  for (const i of active) finish(i, station.id, at, set, false, how(i), cfg)
  for (const i of upcoming) finish(i, station.id, at, set, true, how(i), cfg)
  for (const v of voids) v.void_seen = { ...(v.void_seen || {}), [station.id]: at }
  const bumped = [...active, ...upcoming]
  const rec = bumpRecord(e, station, at, set, bumped, cfg, { voids: voids.map(v => v.id), ...extra })
  o.bumps.push(rec)
  if (bumped.length) log.push({ kind: 'bump', station, at, seconds: rec.seconds, items: rec.items })
  return null
}

/**
 * Apply one kitchen event.
 *   orders  { [id]: kitchen order } with every order kitchenOrdersTouched(e) names that exists
 *   cfg     kitchen config (stations by id, flow, ...)
 * Returns { ok: true, orders: { [id]: order }, log: [...] } (only what changed;
 * the input is never changed), or { ok: false, error, code }.
 * log rows: { kind: 'bump' | 'remake' | 'recall', ... } for kds_log.
 */
export function applyKitchenEvent(orders, e, cfg = {}) {
  const shape = kitchenEventProblem(e)
  if (shape) return fail(shape, 'invalid')
  const at = eventTime(e)
  const p = e.payload || {}
  const log = []

  // Nothing changes but the time: the sequencer prints what has come due.
  if (e.type === 'kitchen.print_due') return { ok: true, orders: {}, log }
  // No order changes: the sequencer decides a switch (decideFlowSwitch()),
  // and a screen replaying its outbox passes over it.
  if (e.type === KITCHEN_FLOW_SWITCH) return { ok: true, orders: {}, log }

  if (e.type === 'kitchen.order_in') {
    const src = p.order
    if (orders[src.id]) return fail('This order is already in the kitchen', 'duplicate')
    const fireAt = src.fire_at && ms(src.fire_at) > ms(at) ? src.fire_at : null
    const o = newOrder({
      id: src.id, source: sourceOfId(src.id), order_id: src.order_id, number: src.number || '',
      counter: false, board: true, guest: src.guest || null, table: src.table || null,
      type: src.type || null, type_name: src.type_name || null,
      stream: src.stream || null, stream_name: src.stream_name || null,
      promised_at: src.promised_at || null, note: src.note || null, allergy: src.allergy || null,
    }, at)
    o.items = src.items.map(i => itemFromOnline(i, cfg, at, fireAt, src.type))
    // Splitters are decided as the order comes in, an order for later too,
    // and so are its Sleepers' holds.
    balanceTicket(o.items, cfg, at, o)
    decideHolds(o.items, o, cfg, at)
    refreshStatus(o, cfg, at, e.id)
    touch(o, at)
    return { ok: true, orders: { [o.id]: o }, log }
  }

  const current = orders[p.order_id]
  if (!current) return fail('That order isn\'t in the kitchen', 'missing')
  const o = clone(current)
  const station = p.station_id ? cfg.stations?.[p.station_id] : null
  if (p.station_id && !station) return fail('Kitchen station not found', 'station')
  if (station && station.kind === 'board') return fail('An order ready board has nothing to bump', 'station')
  if (station && station.kind === 'balance') return fail('A Splitter has nothing to bump', 'station')
  if (station && station.kind === 'sleeper') return fail('A Sleeper passes dishes on by itself: nothing to bump', 'station')
  if (station && station.kind === 'setter') return fail('A Setter only sets the order\'s status: nothing to bump', 'station')
  const st = station ? stationSettings(station) : null

  switch (e.type) {
    case 'kitchen.item_done': {
      if (!['active', 'ready'].includes(o.status)) return fail('This order is no longer in the kitchen', 'closed')
      const item = o.items.find(i => i.id === p.item_id)
      if (!item) return fail('Dish not found on this order', 'missing')
      if (item.voided_at) return fail('This dish was voided', 'voided')
      if (!isFired(item, at)) return fail('This dish hasn\'t been fired yet', 'held')
      if (!item.route?.[station.id]) return fail('This dish doesn\'t come to ' + station.name, 'station')
      const state = nodeState(item, station.id, cfg, at)
      // A meal deal's parts one by one (the pass and runners tick parts off with kitchen.item_checked).
      if (p.parts != null && isOrderLevel(station)) return fail('At the pass, tap a part to tick it off', 'station')
      const tapped = partsTapped(item, station, p)
      if (tapped.ok === false) return tapped
      const { parts, here } = tapped
      if (p.done) {
        if (state === 'done') return fail('Already done', 'nothing')
        if (state === 'upcoming' && !(isOrderLevel(station) && st.show_upcoming)) {
          return fail('Still at ' + itemWhere(item, cfg, at).map(id => nameOf(cfg, id)).join(', '), 'upcoming')
        }
        if (parts) {
          const ticked = partTicksAt(item, station.id)
          const fresh = parts.filter(i => !ticked.includes(i))
          if (!fresh.length) return fail('Already done', 'nothing')
          const next = [...ticked, ...fresh]
          // Some parts still to make here: the dish stays (the last part done is the dish done).
          if (!here.every(i => next.includes(i))) {
            setPartTicks(item, station.id, next, at)
            break
          }
        }
        dropPartTicks(item, [station.id])
        const set = []
        finish(item, station.id, at, set, state === 'upcoming', 'tapped', cfg)
        // The last dish of a ticket done one by one counts as the bump.
        const left = o.items.filter(i => {
          const s = nodeState(i, station.id, cfg, at)
          return s === 'active' || (s === 'upcoming' && st.show_upcoming)
        })
        if (!left.length) {
          const inBump = id => o.bumps.some(b => b.station_id === station.id && !b.recalled_at && b.set.some(([x, n]) => x === id && n === station.id))
          const doneHere = o.items.filter(i => i.route?.[station.id] && i.done[station.id] && !i.voided_at && !inBump(i.id))
          const pairs = [...set.filter(([, n]) => n !== station.id), ...doneHere.map(i => [i.id, station.id])]
          const rec = bumpRecord(e, station, at, pairs, doneHere, cfg, { by_items: true })
          for (const v of voidsToSee(o, station, cfg)) v.void_seen = { ...(v.void_seen || {}), [station.id]: at }
          o.bumps.push(rec)
          log.push({ kind: 'bump', station, at, seconds: rec.seconds, items: rec.items })
        }
      } else {
        if (!item.done[station.id]) {
          // Parts done here, the dish not yet: those parts aren't done any more.
          const ticked = partTicksAt(item, station.id)
          const undone = parts ? parts.filter(i => ticked.includes(i)) : ticked
          if (!undone.length) return fail('Not done yet', 'nothing')
          setPartTicks(item, station.id, ticked.filter(i => !undone.includes(i)), at)
          break
        }
        const onward = descendants(item.route, station.id).filter(n => item.done[n])
        if (onward.length) return fail('Already moved on to ' + onward.map(id => nameOf(cfg, id)).join(', '), 'moved_on')
        const doneAt = item.done[station.id]
        notDone(item, station.id)
        untickAfter(item, station.id)
        // One part undone: the dish isn't done here, its other parts still are (since the dish was).
        setPartTicks(item, station.id, parts ? here.filter(i => !parts.includes(i)) : [], doneAt)
        // Undoing a dish reopens the ticket: its last bump no longer counts.
        for (const b of o.bumps) {
          if (!b.recalled_at && b.station_id === station.id && b.set.some(([id, n]) => id === item.id && n === station.id)) {
            b.recalled_at = at
            log.push({ kind: 'recall', bump_event_id: b.id })
          }
        }
      }
      refreshStatus(o, cfg, at, e.id)
      break
    }

    case 'kitchen.item_checked': {
      if (!['active', 'ready'].includes(o.status)) return fail('This order is no longer in the kitchen', 'closed')
      if (!isOrderLevel(station)) return fail('Dishes are ticked off at the pass and runners: tap a dish here to mark it done', 'station')
      const item = o.items.find(i => i.id === p.item_id)
      if (!item) return fail('Dish not found on this order', 'missing')
      if (item.voided_at) return fail('This dish was voided', 'voided')
      if (!isFired(item, at)) return fail('This dish hasn\'t been fired yet', 'held')
      if (!item.route?.[station.id]) return fail('This dish doesn\'t come to ' + station.name, 'station')
      const state = nodeState(item, station.id, cfg, at)
      if (state === 'done') return fail('Already done here: Prev brings the ticket back', 'nothing')
      const tapped = partsTapped(item, station, p)
      if (tapped.ok === false) return tapped
      const { parts, here } = tapped
      const was = !!item.checked?.[station.id]
      const ticked = partTicksAt(item, station.id)
      if (p.checked) {
        if (was) return fail('Already ticked off', 'nothing')
        if (state === 'upcoming' && !st.show_upcoming) {
          return fail('Still at ' + itemWhere(item, cfg, at).map(id => nameOf(cfg, id)).join(', '), 'upcoming')
        }
        if (parts) {
          const fresh = parts.filter(i => !ticked.includes(i))
          if (!fresh.length) return fail('Already ticked off', 'nothing')
          const next = [...ticked, ...fresh]
          // Parts still to tick: the dish isn't ticked off yet (the last part is the dish).
          if (!here.every(i => next.includes(i))) {
            setPartTicks(item, station.id, next, at)
            break
          }
        }
        dropPartTicks(item, [station.id])
        // In front of the pass now: done wherever it was still waiting.
        if (state === 'upcoming') finishBefore(item, station.id, at, [], cfg)
        else keepSkips(item, station.id, cfg)
        item.checked = { ...(item.checked || {}), [station.id]: at }
        // Every dish ticked off: the ticket waits for READY, or with
        // bump_when_checked it is bumped now.
        const left = bumpable(o, station, st, cfg, at)
        if (st.bump_when_checked && left.length && left.every(i => i.checked?.[station.id])) {
          const why = bumpStation(o, station, st, cfg, at, e, log, { by_items: true })
          if (why) return why
        }
      } else {
        if (!was) {
          // Parts ticked off, the dish not yet: those parts aren't any more.
          const unticked = parts ? parts.filter(i => ticked.includes(i)) : ticked
          if (!unticked.length) return fail('Not ticked off', 'nothing')
          setPartTicks(item, station.id, ticked.filter(i => !unticked.includes(i)), at)
          break
        }
        const checkedAt = item.checked[station.id]
        const checked = { ...item.checked }
        delete checked[station.id]
        item.checked = checked
        // One part unticked: the dish isn't ticked off, its other parts still are.
        setPartTicks(item, station.id, parts ? here.filter(i => !parts.includes(i)) : [], checkedAt)
      }
      refreshStatus(o, cfg, at, e.id)
      break
    }

    case 'kitchen.bumped': {
      if (!['active', 'ready'].includes(o.status)) return fail('This order is no longer in the kitchen', 'closed')
      const why = bumpStation(o, station, st, cfg, at, e, log)
      if (why) return why
      refreshStatus(o, cfg, at, e.id)
      break
    }

    case 'kitchen.recalled': {
      const last = [...o.bumps].reverse().find(b => b.station_id === station.id && !b.recalled_at)
      if (!last) return fail('Nothing to bring back at ' + station.name, 'nothing')
      const inSet = new Set(last.set.map(([id, n]) => id + '|' + n))
      const moved = new Set()
      for (const [itemId, node] of last.set) {
        const i = o.items.find(x => x.id === itemId)
        if (!i) continue
        const onward = descendants(i.route, node).filter(n => i.done[n] && !inSet.has(itemId + '|' + n))
        if (onward.length) moved.add(itemId)
      }
      const restore = last.set.filter(([id]) => !moved.has(id))
      if (!restore.length && last.set.length) {
        const i = o.items.find(x => x.id === last.set[0][0])
        const onward = i ? descendants(i.route, station.id).filter(n => i.done[n]) : []
        return fail('Already moved on to ' + (onward.map(id => nameOf(cfg, id)).join(', ') || 'the next station'), 'moved_on')
      }
      for (const [itemId, node] of restore) {
        const i = o.items.find(x => x.id === itemId)
        if (i) { notDone(i, node); untickAfter(i, node) }
      }
      for (const id of last.voids || []) {
        const v = o.items.find(x => x.id === id)
        if (v?.void_seen) delete v.void_seen[station.id]
      }
      last.recalled_at = at
      refreshStatus(o, cfg, at, e.id)
      log.push({ kind: 'recall', bump_event_id: last.id })
      break
    }

    case 'kitchen.remake': {
      if (['cancelled', 'merged'].includes(o.status)) return fail('This order is no longer in the kitchen', 'closed')
      const item = o.items.find(i => i.id === p.item_id)
      if (!item) return fail('Dish not found on this order', 'missing')
      if (item.voided_at) return fail('This dish was voided', 'voided')
      if (!isFired(item, at)) return fail('This dish hasn\'t been fired yet', 'held')
      if (!item.route?.[station.id]) return fail('This dish doesn\'t come to ' + station.name, 'station')
      // A remade dish doesn't wait at a Sleeper it has already been through.
      const f = flowTimes(item, cfg, at)
      const slept = Object.keys(item.route).filter(n => isSleeper(cfg, n) && f.done(n))
      if (slept.length) item.slept = { ...(item.slept || {}), ...Object.fromEntries(slept.map(n => [n, at])) }
      if (isOrderLevel(station)) {
        // From the pass or a runner: made again from the start of its way.
        item.done = {}
        delete item.timed
        item.reset = {}
        item.since = at
        delete item.part_ticks
      } else {
        const again = [station.id, ...descendants(item.route, station.id)]
        for (const n of again) notDone(item, n)
        dropPartTicks(item, again)
        item.reset = { ...(item.reset || {}), [station.id]: at }
      }
      // A dish made again is ticked off again at the pass.
      delete item.checked
      item.remakes = (item.remakes || 0) + 1
      item.remade_at = at
      // Where each remake was asked for (kitchenTimes.js: a dish's remakes at each station).
      item.remade = { ...(item.remade || {}), [station.id]: ((item.remade || {})[station.id] || 0) + 1 }
      o.changed_at = at
      refreshStatus(o, cfg, at, e.id)
      // dish_id, line_id and qty: what usage from sales takes off again (inventory.remakes-usage).
      log.push({ kind: 'remake', station, at, item_name: item.name, dish_id: item.item_id || null, line_id: String(item.id), qty: item.qty ?? 1, reason: String(p.reason || '').trim() || null })
      break
    }

    case 'kitchen.priority':
      if (o.priority === p.on) return fail(p.on ? 'Already a priority' : 'Not a priority', 'nothing')
      o.priority = p.on
      // A Rush: what Finish together Sleepers hold goes on now. Taken off:
      // dishes not at the Sleeper yet get their holds back.
      if (p.on) wakeHeld(o, cfg, at)
      else restoreHeld(o, cfg, at)
      refreshStatus(o, cfg, at, e.id)
      break

    case 'kitchen.collected':
      if (o.status !== 'ready') return fail(o.status === 'collected' ? 'Already collected' : 'This order isn\'t ready yet', 'not_ready')
      o.status = 'collected'
      o.collected_at = at
      o.collected_event = e.id
      break

    case 'kitchen.order_status': {
      if (o.status === p.status) return fail('No change', 'nothing')
      const finishAll = () => {
        for (const i of o.items) if (!i.fired_at && !i.voided_at) { i.fired_at = at; i.since = i.since || at }
        for (const i of liveItems(o)) {
          const done = Object.keys(i.route || {}).filter(n => !i.done[n] && (!noBump(kindOf(cfg, n)) || isSleeper(cfg, n)))
          for (const n of done) i.done[n] = at
          timeDone(i, done.map(n => [n, 'order_ready']), cfg, at)
        }
      }
      if (p.status === 'cancelled') {
        o.status = 'cancelled'
        o.cancelled_at = at
        o.cancelled_by_server = true
      } else if (p.status === 'ready') {
        finishAll()
        o.status = 'ready'
        o.ready_at = at
        o.ready_event = e.id
      } else if (p.status === 'collected') {
        if (o.status !== 'ready') {
          finishAll()
          o.ready_at = o.ready_at || at
        }
        o.status = 'collected'
        o.collected_at = at
      }
      break
    }

    default:
      return fail('Not handled: ' + e.type, 'invalid')
  }
  touch(o, at)
  o.last_event_id = e.id
  return { ok: true, orders: { [o.id]: o }, log }
}

// ── What the screens show ──────────────────────────────────────

const isStale = (o, now) => o.created_at && ms(now) - ms(o.created_at) > STALE_HOURS * 3600_000
const minTime = list => {
  const t = list.filter(Boolean).map(ms).filter(Number.isFinite)
  return t.length ? new Date(Math.min(...t)).toISOString() : null
}

/**
 * Tickets for one station, oldest first (priority orders first).
 * A ticket = one kitchen order at this station:
 *   { order, items, since, held, voids, elsewhere }
 * items: the order's dishes that come to this station, each with
 *   state  'active' | 'upcoming' | 'done' | 'held' | 'voided'
 *   ticked ticked off here (the pass, a runner: the packing check)
 *   where  stations an upcoming dish is at now
 *   from   stations it came from (not Orders in)
 *   next   stations it goes on to
 *   parts  meal deal parts made here (prep) / all parts (pass, runner), each
 *          with index (its place in the item's parts, what a tap names) and
 *          ticked (done / ticked off here, or the whole dish is)
 *   parts_ticked  how many of those parts are ticked
 * elsewhere (pass, runner): [{ station_id, count }] dishes of the order going
 * another way (e.g. to the other expo). ticked (pass, runner): how many of
 * the dishes its bump would finish are ticked off; all_ticked: all of them.
 * A ticket shows while the station has something to do: dishes here, or
 * (show_upcoming) dishes still at earlier stations, or a void to see.
 */
export function stationTickets(orders, station, now, cfg) {
  if (!station || noBump(station.kind)) return []
  const st = stationSettings(station)
  const orderLevel = isOrderLevel(station)
  const out = []
  for (const o of Object.values(orders || {})) {
    if (!['active', 'ready'].includes(o.status) || isStale(o, now)) continue
    const mine = o.items.filter(i => i.route?.[station.id])
    if (!mine.length) continue
    const voids = voidsToSee(o, station, cfg)
    const view = mine.map(i => {
      const state = nodeState(i, station.id, cfg, now)
      const entry = (i.route[station.id] || []).includes(START)
      const ticked = !!i.checked?.[station.id]
      // A meal deal's parts shown here, each with its place in i.parts and
      // whether it is ticked off here (all of them once the dish is).
      const whole = state === 'done' || ticked
      const partTicks = i.part_ticks?.[station.id] || {}
      const parts = i.parts
        ? stationPartIndexes(i, station).map(index => {
          const part = i.parts[index], skipped = skippedBy(part, cfg, i, index).filter(s => s.id !== station.id)
          return { ...part, index, ticked: whole || !!partTicks[index], skipped, unmade: unmadeBy(part, skipped, cfg, i, index) }
        })
        : null
      // The closed stations it skipped (a meal deal's are on its parts), at its own station nothing.
      const skipped = i.parts ? [] : skippedBy(i, cfg).filter(s => s.id !== station.id)
      return {
        ...i, state,
        entry,
        ticked,
        where: state === 'upcoming' ? itemWhere(i, cfg, now).filter(id => !isSleeper(cfg, id)) : [],
        sleeps: state === 'upcoming' ? itemSleeps(i, cfg, now) : [],
        from: (i.route[station.id] || []).filter(x => x !== START),
        next: routeNext(i.route, station.id),
        parts,
        skipped, unmade: parts ? parts.some(pt => pt.unmade) : unmadeBy(i, skipped, cfg),
        parts_ticked: parts ? parts.filter(pt => pt.ticked).length : 0,
      }
    })
    const active = view.filter(i => i.state === 'active')
    const upcoming = view.filter(i => i.state === 'upcoming')
    if (!active.length && !voids.length && !(st.show_upcoming && upcoming.length)) continue
    const items = view.filter(i => {
      if (i.state === 'voided') return voids.some(v => v.id === i.id)
      if (i.state === 'upcoming') return st.show_upcoming
      if (i.state === 'held') return st.show_held && (i.entry || orderLevel)
      return true
    })
    // The pass times the whole order; other stations from when dishes reached
    // them. Dishes a Sleeper holds count from when they wake.
    const since = station.kind === 'expo'
      ? minTime(view.filter(i => ['active', 'upcoming', 'done'].includes(i.state)).map(i => workSince(i, cfg, now)))
      : minTime(active.map(i => flowTimes(i, cfg, now).arrived(station.id))) || minTime(upcoming.map(i => workSince(i, cfg, now)))
    // Nothing to do here yet but dishes still asleep: when the first wakes.
    const asleep = upcoming.filter(i => i.sleeps.length)
    const sleeping_until = !active.length && asleep.length && asleep.length === upcoming.length
      ? minTime(asleep.flatMap(i => i.sleeps.map(x => x.until))) : null
    let elsewhere = []
    if (orderLevel) {
      const counts = new Map()
      for (const i of liveItems(o)) {
        if (i.route?.[station.id] || !isFired(i, now) || !Object.keys(i.route || {}).length) continue
        const ends = Object.keys(i.route).filter(id => isOrderLevel(cfg?.stations?.[id]))
        const key = ends[0] || Object.keys(i.route)[0]
        counts.set(key, (counts.get(key) || 0) + (Number(i.qty) || 0))
      }
      elsewhere = [...counts.entries()].map(([station_id, count]) => ({ station_id, count }))
    }
    // The packing check: the dishes READY / DONE would finish, ticked off.
    const toBump = orderLevel ? view.filter(i => i.state === 'active' || (st.show_upcoming && i.state === 'upcoming')) : []
    const ticked = toBump.filter(i => i.ticked).length
    out.push({
      order: o, items,
      since: since || minTime(voids.map(v => v.voided_at)) || o.created_at,
      held: items.filter(i => i.state === 'held').length,
      voids: voids.length,
      upcoming: upcoming.length,
      sleeping_until,
      elsewhere,
      ticked,
      all_ticked: toBump.length > 0 && ticked === toBump.length,
    })
  }
  return out.sort((a, b) => (b.order.priority ? 1 : 0) - (a.order.priority ? 1 : 0) || ms(a.since) - ms(b.since))
}

/**
 * A ticket dish's parts (stationTickets() items' parts) as the screen shows
 * them: the same part twice ("2 x Ketchup pot") once, with the places a tap
 * on it ticks off together. [{ part, count, indexes, ticked }]: ticked when
 * all of them are. One that skipped a closed station apart from one that didn't.
 */
export function partRows(parts) {
  const list = Array.isArray(parts) ? parts : []
  const skips = k => (list[k].skipped || []).map(s => s.id).sort().join()
  const rows = countParts(list).flatMap(r => [...new Set(r.indexes.map(skips))].map(key => r.indexes.filter(k => skips(k) === key)))
  return rows.map(indexes => ({ part: list[indexes[0]], count: indexes.length, indexes })).map(r => ({
    part: r.part,
    count: r.count,
    indexes: r.indexes.map(k => list[k].index ?? k),
    ticked: r.indexes.every(k => !!list[k].ticked),
  }))
}


/** Orders for later (online orders with a collection time): { order, fire_at } soonest first. */
export function laterOrders(orders, now) {
  return Object.values(orders || {})
    .filter(o => o.status === 'active' && !isStale(o, now))
    .map(o => {
      const waiting = o.items.filter(i => !i.voided_at && !i.fired_at && i.fire_at && ms(i.fire_at) > ms(now))
      return waiting.length && waiting.length === liveItems(o).length ? { order: o, fire_at: minTime(waiting.map(i => i.fire_at)) } : null
    })
    .filter(Boolean)
    .sort((a, b) => ms(a.fire_at) - ms(b.fire_at))
}

/** Recently bumped tickets at a station, newest first (to bring one back). */
export function recentBumps(orders, station, now, limit = 30) {
  const out = []
  for (const o of Object.values(orders || {})) {
    if (isStale(o, now) || o.status === 'merged') continue
    const b = [...(o.bumps || [])].reverse().find(x => x.station_id === station.id && !x.recalled_at)
    if (b) out.push({ order: o, bump: b })
  }
  return out.sort((a, b) => ms(b.bump.at) - ms(a.bump.at)).slice(0, limit)
}

/**
 * Orders ready to collect that a station sees: ready, with a dish that came
 * through this station (no station: every ready counter / online order).
 * Newest first.
 */
export function readyOrders(orders, station, now) {
  const list = Object.values(orders || {}).filter(o => o.status === 'ready' && !isStale(o, now))
  const out = station
    ? list.filter(o => o.items.some(i => !i.voided_at && i.route?.[station.id]))
    : list.filter(o => o.board)
  return out.sort((a, b) => ms(b.ready_at) - ms(a.ready_at))
}

/** Ticket colour by age: 'ok' | 'warn' | 'late'. */
export function ageTone(since, now, station) {
  const st = stationSettings(station)
  const mins = (ms(now) - ms(since)) / 60000
  if (!Number.isFinite(mins)) return 'ok'
  if (mins >= st.late_mins) return 'late'
  if (mins >= st.target_mins) return 'warn'
  return 'ok'
}

/** "4:05" style elapsed time. */
export function clockSince(since, now) {
  const s = Math.max(0, Math.floor((ms(now) - ms(since)) / 1000))
  if (!Number.isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  if (m >= 100) return Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0')
  return m + ':' + String(s % 60).padStart(2, '0')
}

/**
 * What is on order at a station now (the On order screen and the SUM panel):
 * dishes and options this station still has to do (here or on their way),
 * counted. With summary groups (station settings) each group adds up its
 * members (dish or option, times `qty`, e.g. "8pc Boneless" counts 8 towards
 * Boneless); without, one row per dish. Returns [{ id, name, count }].
 */
export function onOrderCounts(orders, station, now, cfg) {
  const groups = stationSettings(station).summary_groups || []
  const todo = []
  for (const o of Object.values(orders || {})) {
    if (!['active', 'ready'].includes(o.status) || isStale(o, now)) continue
    for (const i of o.items) {
      const s = nodeState(i, station.id, cfg, now)
      if (s !== 'active' && s !== 'upcoming') continue
      const parts = i.parts ? (isOrderLevel(station) ? i.parts : i.parts.filter(pt => pt.route?.[station.id])) : null
      todo.push({ item: i, parts })
    }
  }
  if (!groups.length) {
    const byName = new Map()
    for (const { item, parts } of todo) {
      const names = parts && parts.length ? parts.map(pt => pt.name) : [item.name]
      for (const n of names) byName.set(n, (byName.get(n) || 0) + (Number(item.qty) || 0))
    }
    return [...byName.entries()].map(([name, count]) => ({ id: name, name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  }
  return groups.map(g => {
    let count = 0
    for (const { item, parts } of todo) {
      const qty = Number(item.qty) || 0
      const units = parts && parts.length ? parts.map(pt => ({ item_id: pt.item_id, mods: pt.mods })) : [{ item_id: item.item_id, mods: item.mods }]
      if (parts && parts.length) units.push({ item_id: null, mods: item.mods })
      count += memberCount(units, g.members, qty)
    }
    return { id: g.id, name: g.name, count }
  })
}

/**
 * Speed figures for a station from the bumps on the orders this screen has:
 *   { done, avg_secs, moving_secs (last 10), on_time_pct }
 * `from` limits to bumps at or after that time (the start of the trading day).
 */
export function stationStats(orders, station, from = null) {
  const st = stationSettings(station)
  const bumps = []
  for (const o of Object.values(orders || {})) {
    for (const b of o.bumps || []) {
      if (b.station_id !== station.id || b.recalled_at || !b.items) continue
      if (from && ms(b.at) < ms(from)) continue
      bumps.push(b)
    }
  }
  bumps.sort((a, b) => ms(a.at) - ms(b.at))
  const avg = list => (list.length ? Math.round(list.reduce((s, b) => s + b.seconds, 0) / list.length) : null)
  const onTime = bumps.filter(b => b.seconds <= st.target_mins * 60).length
  return {
    done: bumps.length,
    avg_secs: avg(bumps),
    moving_secs: avg(bumps.slice(-10)),
    on_time_pct: bumps.length ? Math.round(onTime * 100 / bumps.length) : null,
  }
}

/** "4:05" from seconds (null: "-"). */
export function clockSecs(secs) {
  if (secs == null) return '-'
  const m = Math.floor(secs / 60)
  return m + ':' + String(secs % 60).padStart(2, '0')
}

/** An order on one board: { state: 'ready' | 'preparing', at } or null (not on it). */
export function boardState(o, boardId, cfg, now) {
  const items = liveItems(o).filter(i => i.route?.[boardId])
  if (!items.length) return null
  let readyAt = null
  for (const i of items) {
    const t = flowTimes(i, cfg, now).arrived(boardId)
    if (!t) return items.some(x => isFired(x, now)) ? { state: 'preparing', at: o.created_at } : null
    readyAt = later(readyAt, t)
  }
  return { state: 'ready', at: readyAt }
}

/**
 * The numbers for an order ready board.
 *   boardId null: every counter and online order (ready = the order is ready)
 *   boardId:      the orders with dishes on their way to that board (ready
 *                 once all of them have reached it)
 *   preparing  something fired, not ready yet (oldest first)
 *   ready      ready, not collected, ready less than clearMins ago (newest first)
 */
export function boardNumbers(orders, now, { clearMins = 10, max = 30, boardId = null, cfg = null } = {}) {
  const preparing = []
  const ready = []
  const fresh = t => !clearMins || ms(now) - ms(t) < clearMins * 60000
  for (const o of Object.values(orders || {})) {
    if (!o.number || isStale(o, now) || !['active', 'ready'].includes(o.status)) continue
    if (!boardId) {
      if (!o.board) continue
      if (o.status === 'active' && o.items.some(i => !i.voided_at && isFired(i, now))) preparing.push({ o, at: o.created_at })
      else if (o.status === 'ready' && fresh(o.ready_at)) ready.push({ o, at: o.ready_at })
      continue
    }
    const b = boardState(o, boardId, cfg, now)
    if (!b) continue
    if (b.state === 'preparing') preparing.push({ o, at: o.created_at })
    else if (fresh(b.at)) ready.push({ o, at: b.at })
  }
  preparing.sort((a, b) => ms(a.at) - ms(b.at))
  ready.sort((a, b) => ms(b.at) - ms(a.at))
  // What a tile can show (shared/orderInfo.js): the guest's first name online,
  // the name typed on a till or kiosk, the tent, table and order type.
  // The order's status from the Setters in the kitchen flow (needs cfg).
  const view = ({ o, at }) => {
    const status = cfg ? orderStatus(o, cfg, now) : null
    return {
      id: o.id, number: o.number, name: o.guest || o.tab || null, tent: o.tent || null, table: o.table || null,
      type_name: o.type_name || null, stream: o.stream_name || null, source: o.source, at,
      ...(status ? { status: { name: status.name, text: status.text, look: status.look, colour: status.colour, anim: status.anim, lamp: status.lamp } } : {}),
    }
  }
  return { preparing: preparing.slice(0, max).map(view), ready: ready.slice(0, max).map(view) }
}

/**
 * What an order ready board's player reads (GET /screen-api/orders): every
 * counter and online order, plus each board box's own numbers by its name
 * (`boards[name]`, lower case). The cloud (kitchenSvc.js boardFor()) and the
 * venue hub (from its copy of the venue) both answer with this.
 */
export function boardFeed(orders, now, { clearMins = 10, max = 40, cfg = null } = {}) {
  const out = boardNumbers(orders, now, { clearMins, max, cfg })
  out.boards = {}
  for (const st of Object.values(cfg?.stations || {})) {
    if (st.kind !== 'board') continue
    out.boards[String(st.name || '').trim().toLowerCase()] = boardNumbers(orders, now, { clearMins, max, boardId: st.id, cfg })
  }
  return out
}
