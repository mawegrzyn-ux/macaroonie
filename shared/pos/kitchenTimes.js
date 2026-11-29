// shared/pos/kitchenTimes.js
//
// Kitchen dish times (28 Nov 2026, migration 322): one row per dish per
// station it passed through, worked out from the kitchen order the
// sequencer keeps (kds_orders.state), the ONE rule for the rows kept in
// kds_dish_times. The Postgres store writes them whenever it saves a kitchen
// order (api/src/services/posSvc.js saveKitchenOrders() through
// saveDishTimes() in kitchenSvc.js), so they follow bumps, remakes, recalls
// and voids; the backfill (backfillDishTimes()) fills orders kept before.
// Nothing here runs on the kitchen screens or the venue hub.
//
// A row is a dish done at a station someone taps (prep, expo, runner:
// BUMP_KINDS), or printed at a kitchen printer. A meal deal is one row at a
// station that gets every part of it; at a station that makes only some of
// its parts (a burger part at the grill, the fries at the fryer), a row for
// each part made there. Times come from flowTimes() (kitchen.js), never
// worked out again in SQL:
//   reached_at       flowTimes().arrived(station): every box before it done
//   done_at          item.done[station] (a printer: its first print there)
//   seconds_at_station   done - reached
//   asleep_seconds   what the Sleepers before the station held it (0: none)
//   fired_at         when the dish went live (liveSince())
//
// How it was finished there (`how`), from what the order keeps (its bumps'
// sets: [[item id, station id]], their by_items mark, and the dish's done and
// checked times; an event's time is the same everywhere it wrote):
//   tapped         marked done on its own: a prep tap (kitchen.item_done),
//                  or the tick that bumped the ticket at the pass or a runner
//                  (kitchen.item_checked with bump when checked)
//   alone          bumped on a ticket where it was the only dish at that station
//   with_ticket    bumped together with other dishes (or a dish moved here
//                  from another order after it was bumped: its bump stays
//                  with the order it came from)
//   later_station  finished there by a later station: the pass or a runner
//                  bumped or ticked it off before this station did
//   order_ready    the whole order was set ready or collected from outside
//                  (an online or GloriaFood order marked ready in the office)
//   printed        a kitchen printer printed it
// Only 'tapped' and 'alone' time the dish itself: the learned prep times
// (the median per venue, station and dish) read those rows, voided left out.
//
// remade    remakes asked for at this station (item.remade; an order kept
//           before 28 Nov 2026: 1 when the dish was remade here, from item.reset)
// recalled  how many bumps that finished it here were brought back (Prev, or
//           a dish undone); an undone tap that no bump held leaves no trace
// voided    a dish voided after it was done here keeps its rows, marked
//           voided: the station did the work (its load and speed), and a
//           report or the learning leaves them out with the flag
// prints    how many times a printer printed it (once per way in, kitchenPrint.js)

import { BUMP_KINDS, START, flowTimes, liveSince, isFired, nodeState } from './kitchen.js'
import { businessDate } from './reports.js'

export const DISH_TIME_HOWS = ['tapped', 'alone', 'with_ticket', 'later_station', 'order_ready', 'printed']
/** The ways of finishing that time the dish itself (learned prep times read only these). */
export const OWN_TIME_HOWS = ['tapped', 'alone']

const ms = v => (v ? Date.parse(v) : NaN)
const secs = (from, to) => {
  const s = Math.round((ms(to) - ms(from)) / 1000)
  return Number.isFinite(s) && s > 0 ? s : 0
}
const isOrderLevel = kind => kind === 'expo' || kind === 'runner'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const asUuid = v => (typeof v === 'string' && UUID.test(v) ? v : null)
const minTime = list => list.filter(Boolean).reduce((a, t) => (!a || ms(t) < ms(a) ? t : a), null)

/** Every node before `id` on a way (START left out). */
function before(route, id) {
  const seen = new Set()
  const walk = [...(route[id] || [])]
  while (walk.length && seen.size < 200) {
    const p = walk.pop()
    if (p === START || seen.has(p)) continue
    seen.add(p)
    walk.push(...(route[p] || []))
  }
  return seen
}

/** Every node after `id` on a way. */
function after(route, id) {
  const seen = new Set()
  const walk = [id]
  while (walk.length && seen.size < 200) {
    const n = walk.pop()
    for (const [k, preds] of Object.entries(route)) {
      if (!seen.has(k) && (preds || []).includes(n)) { seen.add(k); walk.push(k) }
    }
  }
  return seen
}

const holds = (b, itemId, sid) => (b.set || []).some(([x, n]) => x === itemId && n === sid)

/** How a dish was finished at bump station `sid` (see the head of this file). */
export function howFinished(o, item, sid, cfg, at) {
  const d = item.done?.[sid]
  if (!d) return null
  const route = item.route || {}
  const bumps = o.bumps || []
  const live = bumps.filter(b => !b.recalled_at && holds(b, item.id, sid))
  const b = live[live.length - 1] || null
  if (b && b.station_id !== sid) return 'later_station'
  // Set ready or collected from outside: every station finished at that moment, with no bump.
  if (!b && (d === o.ready_at || d === o.collected_at) && !bumps.some(x => !x.recalled_at && x.at === d)) return 'order_ready'
  // A later station's tap (a pass's tick or bump of a dish still on its way) wrote the same moment.
  const later = [...after(route, sid)].filter(n => BUMP_KINDS.includes(cfg?.stations?.[n]?.kind))
  if (later.some(n => item.done?.[n] === d || item.checked?.[n] === d)) return 'later_station'
  const kind = cfg?.stations?.[sid]?.kind
  if (b) {
    const others = new Set((b.set || []).filter(([, n]) => n === sid).map(([x]) => x))
    if (b.by_items) {
      // A prep station: each dish was tapped done. The pass or a runner: the last tick bumped the ticket.
      if (!isOrderLevel(kind) || d !== b.at) return 'tapped'
      if (!item.checked?.[sid] || item.checked[sid] === b.at) return 'tapped'
    }
    return others.size > 1 ? 'with_ticket' : 'alone'
  }
  // No bump holds it: tapped done while the ticket stayed (another dish still
  // there, or bumped after it). With neither, it came from another order.
  const stillThere = (o.items || []).some(i => i.id !== item.id && !i.voided_at && i.route?.[sid]
    && ['active', 'upcoming'].includes(nodeState(i, sid, cfg, at)))
  const bumpedAfter = bumps.some(x => !x.recalled_at && x.station_id === sid && ms(x.at) > ms(d))
  return stillThere || bumpedAfter ? 'tapped' : 'with_ticket'
}

/** The hour (0-23) of a moment on a venue's clock. */
function hourIn(at, timeZone) {
  try {
    const h = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at)).find(p => p.type === 'hour')
    const n = Number(h?.value)
    return Number.isInteger(n) && n >= 0 && n <= 23 ? n : 0
  } catch {
    return new Date(at).getUTCHours()
  }
}

/** The parts of a meal deal that come to station `sid`, with their places in item.parts (null: not a meal deal). */
function partsAt(item, sid) {
  if (!Array.isArray(item.parts) || !item.parts.length) return null
  const here = item.parts.map((p, index) => ({ p, index })).filter(({ p }) => p?.route?.[sid])
  return here.length ? here : null
}

/**
 * A kitchen order as dish time rows.
 *   o    a kitchen order (kds_orders.state)
 *   cfg  the sequencer's kitchen config ({ stations }: kinds, names, Sleepers' delays)
 *   now  the time now (a Sleeper counts as done once its time is past); never
 *        earlier than the order's last change (o.updated_at)
 *   opts { timeZone, dayStartsAt }: the venue's clock and when its trading day starts
 * -> [row] with the columns of kds_dish_times but tenant_id and venue_id.
 */
export function dishTimes(o, cfg, now, { timeZone = 'Europe/London', dayStartsAt = '00:00' } = {}) {
  const out = []
  if (!o || o.status === 'merged' || !Array.isArray(o.items)) return out
  // Never earlier than the order's last change: its done times are as of then.
  const at = !now ? o.updated_at : !o.updated_at ? now : (ms(o.updated_at) > ms(now) ? o.updated_at : now)
  const stations = cfg?.stations || {}
  const dayOf = moment => businessDate(moment, timeZone, dayStartsAt)
  const tradingDay = dayOf(o.created_at || at)
  const head = {
    kitchen_order_id: o.id,
    order_number: o.number || null,
    order_source: ['till', 'online', 'gloriafood'].includes(o.source) ? o.source : 'till',
    order_type_id: asUuid(o.type),
    revenue_stream_id: asUuid(o.stream),
    trading_day: tradingDay,
  }
  for (const item of o.items) {
    if (!item?.route || !isFired(item, at)) continue
    const f = flowTimes(item, cfg, at)
    const route = item.route
    const fired = liveSince(item) || null
    const nodes = new Set([...Object.keys(route), ...(item.parts || []).flatMap(p => Object.keys(p?.route || {}))])
    for (const sid of nodes) {
      const st = stations[sid]
      if (!st) continue
      const isPrinter = st.kind === 'printer'
      if (!isPrinter && !BUMP_KINDS.includes(st.kind)) continue
      const base = {
        ...head, item_key: String(item.id), station_id: asUuid(sid), station_name: st.name || 'Station', station_kind: st.kind,
        fired_at: fired, voided: !!item.voided_at, voided_at: item.voided_at || null,
      }
      const dish = {
        part_index: null, item_id: asUuid(item.item_id), item_name: item.name || 'Dish',
        meal_item_id: null, meal_name: null, qty: Number(item.qty) || 1, section_id: asUuid(item.section_id),
      }
      const partRow = ({ p, index }) => ({
        part_index: index, item_id: asUuid(p.item_id), item_name: p.name || item.name || 'Dish',
        meal_item_id: asUuid(item.item_id), meal_name: item.name || null, qty: Number(item.qty) || 1, section_id: asUuid(p.section_id || item.section_id),
      })
      const here = partsAt(item, sid)
      // Every part comes here (the pass always shows them all): one row for the meal deal.
      const units = !here || here.length === item.parts.length || isOrderLevel(st.kind) ? [{ unit: dish, ways: route[sid] || [] }]
        : here.map(h => ({ unit: partRow(h), ways: h.p.route[sid] || [] }))
      const timing = (reached, done) => ({
        reached_at: reached, done_at: done, seconds_at_station: secs(reached, done),
        hour: hourIn(reached, timeZone), asleep_seconds: asleep(item, sid, cfg, f),
      })

      if (isPrinter) {
        if (!item.printed?.[sid]) continue
        const via = item.printed_via?.[sid]
        for (const { unit, ways } of units) {
          // Printed before printed_via was kept: every way printed at the first print.
          const printed = via ? ways.filter(w => via[w]) : ways
          if (!printed.length) continue
          const first = via ? minTime(printed.map(w => via[w])) : item.printed[sid]
          const reached = minTime(printed.map(w => f.arrivedVia(sid, w))) || first
          out.push({ ...base, ...unit, ...timing(reached, first), how: 'printed', prints: printed.length, remade: 0, recalled: 0 })
        }
        continue
      }

      const done = item.done?.[sid]
      if (!done) continue
      const reached = f.arrived(sid) || done
      const how = howFinished(o, item, sid, cfg, at)
      const remade = item.remade ? (item.remade[sid] || 0) : (item.reset?.[sid] ? 1 : 0)
      const recalled = (o.bumps || []).filter(b => b.recalled_at && holds(b, item.id, sid)).length
      for (const { unit } of units) {
        // Several parts made here together: none of them was timed on its own.
        const own = units.length > 1 && OWN_TIME_HOWS.includes(how) ? 'with_ticket' : how
        out.push({ ...base, ...unit, ...timing(reached, done), how: own, prints: 0, remade, recalled })
      }
    }
  }
  return out
}

/** What the Sleepers before station `sid` on the dish's way held it for, in seconds. */
function asleep(item, sid, cfg, f) {
  let total = 0
  for (const z of before(item.route || {}, sid)) {
    if (cfg?.stations?.[z]?.kind !== 'sleeper') continue
    const a = f.arrived(z)
    const d = f.done(z)
    if (a && d) total += secs(a, d)
  }
  return total
}

/** A kitchen order's rows keyed for comparing (tests, the backfill's check). */
export const dishTimeKey = r => [r.kitchen_order_id, r.item_key, r.part_index ?? '', r.station_id].join('|')
