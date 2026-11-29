// shared/pos/kitchenTimes.js
//
// Kitchen dish times (28 Nov 2026, migration 322): one row per dish per
// station it passed through, worked out from the kitchen order the
// sequencer keeps (kds_orders.state), the ONE rule for the rows kept in
// kds_dish_times. The Postgres store writes them whenever it saves a kitchen
// order (api/src/services/posSvc.js saveKitchenOrders() through
// keepDishTimes() in kitchenSvc.js), so they follow bumps, remakes, recalls
// and voids; the backfill (backfillDishTimes()) fills orders kept before.
// Nothing here runs on the kitchen screens or the venue hub.
//
// A row is a dish done at a station someone taps (prep, expo, runner:
// BUMP_KINDS), or printed at a kitchen printer. A meal deal is one row at a
// station that gets every part of it; at a station that makes only some of
// its parts (a burger part at the grill, the fries at the fryer), a row for
// each part made there. Times come from flowTimes() (kitchen.js), never
// worked out again in SQL:
//   reached_at       flowTimes().arrived(station) when the dish was done there
//   done_at          item.done[station] (a printer: its first print there)
//   seconds_at_station   done - reached
//   asleep_seconds   what the Sleepers before the station held it (0: none)
//   fired_at         when the dish went live (liveSince())
//   trading_day, hour  the venue's trading day and hour of reached_at (one
//                    moment, so a day then hour breakdown always agrees)
//
// How it was finished there, and when it reached the station, are kept by the
// kitchen the moment the dish is done (item.timed[station] = { at, how,
// reached, asleep }, timeDone() in kitchen.js), so nothing changed after it
// can change them: a Sleeper's delay, the dish moved or merged onto another
// check (it takes its record with it), a pass's tick taken back, the rest of
// its ticket finished another way. `how`:
//   tapped         done on its own: a tap of the dish (kitchen.item_done), or
//                  the tick that bumped the ticket at the pass or a runner
//                  (kitchen.item_checked with bump when checked)
//   alone          bumped on a ticket where it was the only dish at that station
//   with_ticket    bumped together with other dishes
//   later_station  finished there by a later station: the pass or a runner
//                  bumped, ticked or tapped it through before this station did
//   order_ready    the whole order was set ready or collected from outside
//                  (an online or GloriaFood order marked ready in the office)
//   printed        a kitchen printer printed it
// Only 'tapped' and 'alone' time the dish itself: the learned prep times
// (the median per venue, station and dish) read those rows, voided left out.
// 'later_station' and 'order_ready' rows aren't time the station took: the
// report's figures leave them out (Finished elsewhere counts them).
// A dish done before the kitchen kept item.timed (orders kept before
// DISH_TIMES_V 2) is read from what the order proves at that moment: a bump
// at its done time, or the order set ready then; anything else is
// with_ticket, never an own time. Its arrival is worked out with today's
// kitchen config: an arrival after its done time (a Sleeper's delay raised
// since) gives no row.
//
// remade    remakes asked for at this station (item.remade; an order kept
//           before 28 Nov 2026: 1 when the dish was remade here, from item.reset)
// recalled  how many bumps that finished it here were brought back (Prev, or
//           a dish undone)
//           A meal deal's parts made at one station: both counts sit on its
//           first part's row there (the remake or recall was of the dish once)
// voided    a dish voided after it was done here keeps its rows, marked
//           voided: the station did the work (its load and speed), and a
//           report or the learning leaves them out with the flag
// prints    how many times a printer printed it (once per way in, kitchenPrint.js)

import { BUMP_KINDS, flowTimes, liveSince, isFired, sleptBefore } from './kitchen.js'
import { businessDate } from './reports.js'

export const DISH_TIME_HOWS = ['tapped', 'alone', 'with_ticket', 'later_station', 'order_ready', 'printed']
/** The ways of finishing that time the dish itself (learned prep times read only these). */
export const OWN_TIME_HOWS = ['tapped', 'alone']
/** The ways of finishing where another station or the office finished the dish: not time the station took. */
export const ELSEWHERE_HOWS = ['later_station', 'order_ready']

const ms = v => (v ? Date.parse(v) : NaN)
const secs = (from, to) => {
  const s = Math.round((ms(to) - ms(from)) / 1000)
  return Number.isFinite(s) && s > 0 ? s : 0
}
const isOrderLevel = kind => kind === 'expo' || kind === 'runner'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const asUuid = v => (typeof v === 'string' && UUID.test(v) ? v : null)
const minTime = list => list.filter(Boolean).reduce((a, t) => (!a || ms(t) < ms(a) ? t : a), null)

const holds = (b, itemId, sid) => (b.set || []).some(([x, n]) => x === itemId && n === sid)

/** The kitchen's own record of how the dish was done at `sid` (timeDone() in kitchen.js), when it is for its done time now. */
function timedAt(item, sid) {
  const t = item.timed?.[sid]
  return t && t.at === item.done?.[sid] && DISH_TIME_HOWS.includes(t.how) ? t : null
}

/** How a dish was finished at bump station `sid` (see the head of this file). */
export function howFinished(o, item, sid) {
  const d = item.done?.[sid]
  if (!d) return null
  const t = timedAt(item, sid)
  if (t) return t.how
  // Done before the kitchen kept how: only what the order proves at that moment.
  const b = (o.bumps || []).find(x => !x.recalled_at && x.at === d && holds(x, item.id, sid))
  if (b) return b.station_id !== sid ? 'later_station' : (b.set || []).filter(([, n]) => n === sid).length > 1 ? 'with_ticket' : 'alone'
  if (d === o.ready_at || d === o.collected_at) return 'order_ready'
  return 'with_ticket'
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
  const head = {
    kitchen_order_id: o.id,
    order_number: o.number || null,
    order_source: ['till', 'online', 'gloriafood'].includes(o.source) ? o.source : 'till',
    order_type_id: asUuid(o.type),
    revenue_stream_id: asUuid(o.stream),
  }
  // The trading day and the hour of the moment the dish reached the station.
  const timing = (reached, done, asleep) => ({
    reached_at: reached, done_at: done, seconds_at_station: secs(reached, done),
    trading_day: businessDate(reached, timeZone, dayStartsAt), hour: hourIn(reached, timeZone), asleep_seconds: asleep,
  })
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

      if (isPrinter) {
        if (!item.printed?.[sid]) continue
        const via = item.printed_via?.[sid]
        for (const { unit, ways } of units) {
          // Printed before printed_via was kept: every way printed at the first print.
          const printed = via ? ways.filter(w => via[w]) : ways
          if (!printed.length) continue
          const printOf = w => (via ? via[w] : item.printed[sid])
          const first = minTime(printed.map(printOf))
          // A printer prints as the dish comes along a way. A way started again
          // after it printed (a remake from the pass: the printer doesn't print
          // again) no longer says when the dish came for that print: the print does.
          const reached = minTime(printed.map(w => {
            const a = f.arrivedVia(sid, w)
            return a && ms(a) <= ms(printOf(w)) ? a : printOf(w)
          }))
          out.push({ ...base, ...unit, ...timing(reached, first, sleptBefore(item, sid, cfg, f)), how: 'printed', prints: printed.length, remade: 0, recalled: 0 })
        }
        continue
      }

      const done = item.done?.[sid]
      if (!done) continue
      // As the kitchen kept it when the dish was done here; an order kept
      // before that: worked out now, with today's kitchen config.
      const t = timedAt(item, sid)
      const reached = (t ? t.reached : f.arrived(sid)) || done
      // An arrival after the done time can't be: no row (see the head of this file).
      if (ms(reached) > ms(done)) continue
      const asleep = t ? Number(t.asleep) || 0 : sleptBefore(item, sid, cfg, f)
      const how = howFinished(o, item, sid)
      const remade = item.remade ? (item.remade[sid] || 0) : (item.reset?.[sid] ? 1 : 0)
      const recalled = (o.bumps || []).filter(b => b.recalled_at && holds(b, item.id, sid)).length
      units.forEach(({ unit }, n) => {
        // Several parts made here together: none of them was timed on its own.
        const own = units.length > 1 && OWN_TIME_HOWS.includes(how) ? 'with_ticket' : how
        // The dish's remakes and recalls here once, on its first row.
        out.push({ ...base, ...unit, ...timing(reached, done, asleep), how: own, prints: 0, remade: n ? 0 : remade, recalled: n ? 0 : recalled })
      })
    }
  }
  return out
}

/** A kitchen order's rows keyed for comparing (tests, the backfill's check). */
export const dishTimeKey = r => [r.kitchen_order_id, r.item_key, r.part_index ?? '', r.station_id].join('|')
