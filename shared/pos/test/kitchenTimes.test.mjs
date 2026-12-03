// Kitchen dish times (migration 322): a row per dish per station it passed
// through, from kitchen orders run through the kitchen's own rules
// (applyKitchenEvent), with the times flowTimes() gives, how each dish was
// finished, remakes, recalls, voids, a Sleeper on the way, a meal deal's
// parts, kitchen printers and the trading day; and, since the review fixes
// (29 Nov 2026), what the kitchen keeps when a dish is done (item.timed): it
// holds through merges and moves, a Sleeper's delay changed afterwards, a
// tick taken back, the rest of the ticket finished another way and remakes.
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import { ulid } from '../ids.js'
import { applyKitchenEvent, kitchenForCheckEvent, flowTimes, START } from '../kitchen.js'
import { kitchenPrintJobs } from '../kitchenPrint.js'
import { dishTimes, howFinished, DISH_TIME_HOWS, OWN_TIME_HOWS } from '../kitchenTimes.js'

const uuid = () => globalThis.crypto.randomUUID()
const BURGER = uuid(), FRIES = uuid(), SHAKE = uuid(), MEAL = uuid(), MAINS = uuid(), SIDES = uuid(), DRINKS = uuid()
const GRILL = uuid(), FRYER = uuid(), PASS = uuid(), RUNNER = uuid(), NAP = uuid(), PRINTER = uuid(), EAT = uuid()

const station = (id, name, kind, settings = {}) => ({ id, name, kind, settings })
const link = (from, to, ...targets) => ({ id: uuid(), from, to, targets: targets.map(([kind, id]) => ({ kind, id })) })

/** A kitchen: Grill (mains), Fryer (sides), both to the Pass; drinks straight to the Pass. */
function kitchen(extra = {}, flow = null, stationsExtra = {}) {
  const stations = {
    [GRILL]: station(GRILL, 'Grill', 'prep'),
    [FRYER]: station(FRYER, 'Fryer', 'prep'),
    [PASS]: station(PASS, 'Pass', 'expo', extra.pass || {}),
    ...stationsExtra,
  }
  return {
    enabled: true, stations, courses: {}, tables: {}, staff: {}, order_types: { [EAT]: { name: 'Eat in' } }, revenue_streams: {},
    flow: flow || [
      link(null, GRILL, ['section', MAINS]), link(null, FRYER, ['section', SIDES]), link(null, PASS, ['section', DRINKS]),
      link(GRILL, PASS), link(FRYER, PASS),
    ],
  }
}

let clock = Date.parse('2026-11-28T12:00:00Z')
const at = () => new Date(clock).toISOString()
function ev(type, payload, mins = 1) {
  clock += Math.round(mins * 60_000)
  const t = at()
  return { id: ulid(clock), venue_id: uuid(), device_id: 'K1', staff_id: null, type, payload, client_at: t, received_at: t }
}

function run(cfg) {
  let orders = {}
  const apply = (type, payload, mins) => {
    const r = applyKitchenEvent(orders, ev(type, payload, mins), cfg)
    assert.ok(r.ok, type + ': ' + r.error)
    orders = { ...orders, ...r.orders }
    return r
  }
  return {
    get orders() { return orders },
    order(items, extra = {}) {
      const orderId = uuid()
      const id = 'web-' + orderId
      apply('kitchen.order_in', { order: { id, order_id: orderId, number: String(100 + Object.keys(orders).length), type: EAT, type_name: 'Eat in', items, ...extra } }, 0)
      return id
    },
    bump: (id, sid, mins = 1) => apply('kitchen.bumped', { order_id: id, station_id: sid }, mins),
    done: (id, sid, itemId, mins = 1, extra = {}) => apply('kitchen.item_done', { order_id: id, station_id: sid, item_id: itemId, done: true, ...extra }, mins),
    undo: (id, sid, itemId, mins = 1) => apply('kitchen.item_done', { order_id: id, station_id: sid, item_id: itemId, done: false }, mins),
    tick: (id, sid, itemId, mins = 1) => apply('kitchen.item_checked', { order_id: id, station_id: sid, item_id: itemId, checked: true }, mins),
    untick: (id, sid, itemId, mins = 1) => apply('kitchen.item_checked', { order_id: id, station_id: sid, item_id: itemId, checked: false }, mins),
    // A till check event (moves and merges) as the sequencer runs it on the kitchen's orders.
    check(type, checkId, payload, mins = 1) {
      const e = { ...ev(type, payload, mins), check_id: checkId }
      const checks = Object.fromEntries(Object.keys(orders).map(id => [id, { id, mode: 'table', lines: [] }]))
      orders = { ...orders, ...kitchenForCheckEvent(e, checks, checks, orders, cfg) }
    },
    recall: (id, sid, mins = 1) => apply('kitchen.recalled', { order_id: id, station_id: sid }, mins),
    remake: (id, sid, itemId, mins = 1) => apply('kitchen.remake', { order_id: id, station_id: sid, item_id: itemId, reason: 'Cold' }, mins),
    status: (id, status, mins = 1) => apply('kitchen.order_status', { order_id: id, status }, mins),
  }
}

const burger = (id = 'b1') => ({ id, item_id: BURGER, section_id: MAINS, name: 'Burger', qty: 1 })
const fries = (id = 'f1') => ({ id, item_id: FRIES, section_id: SIDES, name: 'Fries', qty: 1 })
const shake = (id = 's1') => ({ id, item_id: SHAKE, section_id: DRINKS, name: 'Shake', qty: 2 })
const rowsOf = (k, id, cfg) => dishTimes(k.orders[id], cfg, at(), { timeZone: 'Europe/London', dayStartsAt: '04:00' })
const row = (rows, itemKey, sid, part = null) => rows.find(r => r.item_key === itemKey && r.station_id === sid && r.part_index === part)

test('a row per dish per station it was done at, timed by flowTimes()', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const id = k.order([burger(), fries(), shake()])
  k.bump(id, GRILL, 6)
  k.done(id, FRYER, 'f1', 2)
  let rows = rowsOf(k, id, cfg)
  assert.deepEqual(rows.map(r => r.station_name + ' ' + r.item_name).sort(), ['Fryer Fries', 'Grill Burger'], 'nothing is done at the pass yet')
  k.bump(id, PASS, 3)
  rows = rowsOf(k, id, cfg)
  assert.equal(rows.length, 5)
  const o = k.orders[id]
  for (const r of rows) {
    const item = o.items.find(i => i.id === r.item_key)
    const f = flowTimes(item, cfg, at())
    assert.equal(r.reached_at, f.arrived(r.station_id), 'reached: the one rule')
    assert.equal(r.done_at, item.done[r.station_id])
    assert.equal(r.seconds_at_station, Math.round((Date.parse(r.done_at) - Date.parse(r.reached_at)) / 1000))
    assert.equal(r.asleep_seconds, 0)
    assert.ok(DISH_TIME_HOWS.includes(r.how))
  }
  assert.equal(row(rows, 'b1', GRILL).seconds_at_station, 360)
  assert.equal(row(rows, 'b1', GRILL).how, 'alone', 'the only dish the grill bumped')
  assert.equal(row(rows, 'f1', FRYER).how, 'tapped', 'the fryer marked it done on its own')
  assert.equal(row(rows, 'f1', FRYER).seconds_at_station, 480)
  assert.equal(row(rows, 'b1', PASS).how, 'with_ticket')
  assert.equal(row(rows, 's1', PASS).seconds_at_station, 660, 'the shake went straight to the pass')
  assert.equal(row(rows, 's1', PASS).qty, 2)
  const g = row(rows, 'b1', GRILL)
  assert.deepEqual([g.order_source, g.order_type_id, g.item_id, g.section_id, g.station_kind, g.kitchen_order_id], ['online', EAT, BURGER, MAINS, 'prep', id])
  assert.equal(g.fired_at, o.items[0].sent_at)
  assert.equal(g.voided, false)
})

test('bumped with others, tapped while the ticket stays, and tapped then bumped', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const two = k.order([burger('b1'), burger('b2')])
  k.bump(two, GRILL, 5)
  let rows = rowsOf(k, two, cfg)
  assert.deepEqual(rows.map(r => r.how), ['with_ticket', 'with_ticket'])

  const three = k.order([burger('b1'), burger('b2'), burger('b3')])
  k.done(three, GRILL, 'b1', 2)
  rows = rowsOf(k, three, cfg)
  assert.equal(row(rows, 'b1', GRILL).how, 'tapped', 'the ticket is still on the grill: no bump yet')
  k.bump(three, GRILL, 3)
  rows = rowsOf(k, three, cfg)
  assert.equal(row(rows, 'b1', GRILL).how, 'tapped', 'the rest were bumped after it')
  assert.equal(row(rows, 'b2', GRILL).how, 'with_ticket')
  assert.equal(row(rows, 'b1', GRILL).seconds_at_station, 120)
  assert.equal(row(rows, 'b3', GRILL).seconds_at_station, 300)
  assert.ok(OWN_TIME_HOWS.includes('tapped') && OWN_TIME_HOWS.includes('alone') && OWN_TIME_HOWS.length === 2)
})

test('the pass bumping a dish still at the grill finishes it there as a later station', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const id = k.order([burger(), fries()])
  k.bump(id, FRYER, 2)
  // The pass shows dishes on their way (show_upcoming): its bump finishes the grill's too.
  k.bump(id, PASS, 3)
  const rows = rowsOf(k, id, cfg)
  assert.equal(row(rows, 'b1', GRILL).how, 'later_station')
  assert.equal(row(rows, 'b1', GRILL).done_at, row(rows, 'b1', PASS).done_at)
  assert.equal(row(rows, 'b1', PASS).seconds_at_station, 0, 'it reached the pass as the pass bumped it')
  assert.equal(row(rows, 'f1', FRYER).how, 'alone')
})

test('ticking off at the pass: the tick that bumps is tapped, the others went with the ticket', () => {
  const cfg = kitchen({ pass: { bump_when_checked: true } })
  const k = run(cfg)
  const id = k.order([shake('s1'), shake('s2')])
  k.tick(id, PASS, 's1', 1)
  k.tick(id, PASS, 's2', 2)
  const rows = rowsOf(k, id, cfg)
  assert.equal(row(rows, 's2', PASS).how, 'tapped')
  assert.equal(row(rows, 's1', PASS).how, 'with_ticket')
  assert.equal(row(rows, 's1', PASS).done_at, row(rows, 's2', PASS).done_at)

  // Ticked off at the pass while still at the grill: the grill never bumped it.
  const early = k.order([burger()])
  k.tick(early, PASS, 'b1', 2)
  const earlyRows = rowsOf(k, early, cfg)
  assert.equal(row(earlyRows, 'b1', GRILL).how, 'later_station')
  assert.equal(row(earlyRows, 'b1', PASS).how, 'tapped')
  assert.equal(k.orders[early].status, 'ready', 'set ready by the pass, not from outside')
})

test('a remake: the row is the dish made again, with the remake counted where it was asked for', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const id = k.order([burger()])
  k.bump(id, GRILL, 4)
  k.bump(id, PASS, 1)
  k.remake(id, GRILL, 'b1', 2)
  let rows = rowsOf(k, id, cfg)
  assert.equal(rows.length, 0, 'made again: nothing done until the grill bumps it again')
  const remadeAt = at()
  k.bump(id, GRILL, 5)
  rows = rowsOf(k, id, cfg)
  assert.equal(row(rows, 'b1', GRILL).reached_at, remadeAt)
  assert.equal(row(rows, 'b1', GRILL).seconds_at_station, 300)
  assert.equal(row(rows, 'b1', GRILL).remade, 1)
  k.bump(id, PASS, 1)
  k.remake(id, PASS, 'b1', 1)
  k.bump(id, GRILL, 3)
  k.bump(id, PASS, 1)
  rows = rowsOf(k, id, cfg)
  assert.equal(row(rows, 'b1', GRILL).remade, 1)
  assert.equal(row(rows, 'b1', PASS).remade, 1, 'the pass asked for it once')
  assert.equal(row(rows, 'b1', GRILL).seconds_at_station, 180, 'from the pass\'s remake, made from the start')
  // An order kept before item.remade: the station it was last remade at, once.
  const old = structuredClone(k.orders[id])
  for (const i of old.items) { delete i.remade; i.reset = { [GRILL]: i.sent_at } }
  const oldRows = dishTimes(old, cfg, at())
  assert.equal(row(oldRows, 'b1', GRILL).remade, 1)
  assert.equal(row(oldRows, 'b1', PASS).remade, 0)
})

test('brought back and bumped again: one row, counted as brought back; undone taps reopen', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const id = k.order([burger('b1'), burger('b2')])
  k.bump(id, GRILL, 3)
  k.recall(id, GRILL, 1)
  assert.equal(rowsOf(k, id, cfg).length, 0)
  k.bump(id, GRILL, 2)
  let rows = rowsOf(k, id, cfg)
  assert.equal(rows.length, 2)
  assert.deepEqual(rows.map(r => r.recalled), [1, 1])
  assert.equal(row(rows, 'b1', GRILL).seconds_at_station, 360, 'still timed from when it reached the grill')

  // Tapped one by one (the last tap is the bump), then one undone: the other stays tapped.
  const taps = k.order([burger('b1'), burger('b2')])
  k.done(taps, GRILL, 'b1', 1)
  k.done(taps, GRILL, 'b2', 1)
  rows = rowsOf(k, taps, cfg)
  assert.deepEqual(rows.map(r => r.how), ['tapped', 'tapped'])
  k.undo(taps, GRILL, 'b2', 1)
  rows = rowsOf(k, taps, cfg)
  assert.equal(rows.length, 1)
  assert.equal(row(rows, 'b1', GRILL).how, 'tapped')
  assert.equal(row(rows, 'b1', GRILL).recalled, 1, 'the ticket\'s bump was undone')
})

test('a dish voided after the grill did it keeps its row, marked voided', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const id = k.order([burger(), fries()])
  k.bump(id, GRILL, 4)
  // Voids come from the till; here as the kitchen order would keep it.
  const o = structuredClone(k.orders[id])
  o.items[0].voided_at = at()
  const rows = dishTimes(o, cfg, at())
  assert.equal(row(rows, 'b1', GRILL).voided, true)
  assert.equal(row(rows, 'b1', GRILL).voided_at, o.items[0].voided_at)
  assert.equal(rows.filter(r => r.voided).length, 1)
})

test('a Sleeper on the way: held time on the rows after it, never in the time at the station', () => {
  const stations = { [NAP]: station(NAP, 'Wait', 'sleeper', { delay_mins: 5 }) }
  const cfg = kitchen({}, [link(null, GRILL), link(GRILL, NAP), link(NAP, PASS)], stations)
  const k = run(cfg)
  const id = k.order([burger()])
  k.bump(id, GRILL, 2)
  clock += 7 * 60_000
  k.bump(id, PASS, 0)
  const rows = rowsOf(k, id, cfg)
  assert.equal(rows.length, 2, 'no row for the Sleeper itself')
  const pass = row(rows, 'b1', PASS)
  assert.equal(pass.asleep_seconds, 300)
  assert.equal(pass.seconds_at_station, 120, 'from the wake to the bump')
  assert.equal(row(rows, 'b1', GRILL).asleep_seconds, 0, 'the Sleeper is after the grill')
})

test('a meal deal: a row per part at the stations that make some of it, one at the pass', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const id = k.order([{
    id: 'm1', item_id: MEAL, section_id: MAINS, name: 'Burger meal', qty: 1,
    parts: [{ item_id: BURGER, section_id: MAINS, name: 'Burger' }, { item_id: FRIES, section_id: SIDES, name: 'Fries' }],
  }])
  k.bump(id, GRILL, 5)
  k.bump(id, FRYER, 1)
  k.bump(id, PASS, 1)
  const rows = rowsOf(k, id, cfg)
  assert.equal(rows.length, 3)
  const g = row(rows, 'm1', GRILL, 0)
  assert.deepEqual([g.item_id, g.item_name, g.meal_item_id, g.meal_name, g.how], [BURGER, 'Burger', MEAL, 'Burger meal', 'alone'])
  assert.equal(row(rows, 'm1', FRYER, 1).item_id, FRIES)
  assert.equal(row(rows, 'm1', FRYER, 1).seconds_at_station, 360)
  const p = row(rows, 'm1', PASS)
  assert.deepEqual([p.item_id, p.part_index, p.meal_item_id], [MEAL, null, null])

  // Two parts made at one station together: neither was timed on its own.
  const two = k.order([{
    id: 'm2', item_id: MEAL, section_id: MAINS, name: 'Double meal', qty: 1,
    parts: [{ item_id: BURGER, section_id: MAINS, name: 'Burger' }, { item_id: BURGER, section_id: MAINS, name: 'Burger' }, { item_id: FRIES, section_id: SIDES, name: 'Fries' }],
  }])
  k.bump(two, GRILL, 4)
  const twoRows = rowsOf(k, two, cfg)
  assert.deepEqual(twoRows.map(r => [r.part_index, r.how]), [[0, 'with_ticket'], [1, 'with_ticket']])
})

test('an order set ready from outside finishes its dishes as order_ready', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const id = k.order([burger()])
  k.status(id, 'ready', 9)
  const rows = rowsOf(k, id, cfg)
  assert.deepEqual(rows.map(r => [r.station_name, r.how]).sort(), [['Grill', 'order_ready'], ['Pass', 'order_ready']])
})

test('a kitchen printer: when it printed, once a row, with the ways it printed on', () => {
  const PRINTER_ID = uuid()
  const stations = { [PRINTER]: station(PRINTER, 'Kitchen printer', 'printer', { printer_id: PRINTER_ID }) }
  const cfg = kitchen({}, [link(null, GRILL), link(null, PRINTER), link(GRILL, PRINTER), link(GRILL, PASS)], stations)
  const k = run(cfg)
  const id = k.order([burger()])
  const print = () => {
    const orders = structuredClone(k.orders)
    kitchenPrintJobs(orders, cfg, at())
    return orders[id]
  }
  let o = print()
  let rows = dishTimes(o, cfg, at())
  const p = row(rows, 'b1', PRINTER)
  assert.deepEqual([p.how, p.prints, p.station_kind, p.done_at, p.seconds_at_station], ['printed', 1, 'printer', o.items[0].printed[PRINTER], 0])
  k.bump(id, GRILL, 4)
  // The order as the sequencer keeps it: printed again when the grill bumped it.
  const kept = structuredClone(k.orders[id])
  kept.items[0].printed = o.items[0].printed
  kept.items[0].printed_via = o.items[0].printed_via
  const orders = { [id]: kept }
  kitchenPrintJobs(orders, cfg, at())
  o = orders[id]
  rows = dishTimes(o, cfg, at())
  assert.equal(row(rows, 'b1', PRINTER).prints, 2)
  assert.equal(row(rows, 'b1', PRINTER).done_at, o.items[0].printed[PRINTER], 'its first print')
  assert.equal(rows.filter(r => r.station_id === PRINTER).length, 1, 'one row a dish, however many times it printed')
  assert.equal(o.items[0].printed_via[PRINTER][START], o.items[0].printed[PRINTER])
})

test('the trading day and the hour are the venue\'s, of the moment the dish reached the station', () => {
  const cfg = kitchen()
  const k = run(cfg)
  clock = Date.parse('2026-11-28T03:30:00Z')
  const id = k.order([burger()])
  k.bump(id, GRILL, 45)
  const early = dishTimes(k.orders[id], cfg, at(), { timeZone: 'Europe/London', dayStartsAt: '04:00' })
  assert.equal(early[0].trading_day, '2026-11-27', 'before 04:00 it is still the day before')
  assert.equal(early[0].hour, 3)
  const midnight = dishTimes(k.orders[id], cfg, at(), { timeZone: 'Europe/London', dayStartsAt: '00:00' })
  assert.equal(midnight[0].trading_day, '2026-11-28')
  const ny = dishTimes(k.orders[id], cfg, at(), { timeZone: 'America/New_York', dayStartsAt: '04:00' })
  assert.equal(ny[0].trading_day, '2026-11-27')
  assert.equal(ny[0].hour, 22)
})

test('stations no longer in the config, merged orders and dishes not fired give no rows', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const id = k.order([burger()])
  k.bump(id, GRILL, 2)
  const gone = { ...cfg, stations: { [PASS]: cfg.stations[PASS] } }
  assert.equal(dishTimes(k.orders[id], gone, at()).length, 0)
  assert.equal(dishTimes({ ...k.orders[id], status: 'merged' }, cfg, at()).length, 0)
  assert.equal(howFinished(k.orders[id], k.orders[id].items[0], PASS, cfg, at()), null, 'not done at the pass')
  const later = k.order([burger()], { fire_at: new Date(clock + 3600_000).toISOString() })
  assert.equal(dishTimes(k.orders[later], cfg, at()).length, 0)
})

// ── How a dish was finished is kept when it is done (item.timed), review fixes 29 Nov 2026 ──

test('dishes merged or moved onto another check keep how they were finished', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const t4 = k.order([burger('t4a'), burger('t4b')])
  const t5 = k.order([burger('t5a')])
  k.bump(t4, GRILL, 8)
  k.bump(t5, GRILL, 4)
  assert.deepEqual(rowsOf(k, t4, cfg).map(r => r.how), ['with_ticket', 'with_ticket'])
  // Table 4 merged into table 5 to pay: its dishes come with their done times, their bump stays behind.
  k.check('check.merged', t4, { into_check_id: t5 }, 38)
  assert.equal(k.orders[t4].status, 'merged')
  assert.deepEqual(rowsOf(k, t4, cfg), [])
  const rows = rowsOf(k, t5, cfg)
  assert.deepEqual(rows.map(r => [r.item_key, r.how, r.seconds_at_station]).sort(), [['t4a', 'with_ticket', 480], ['t4b', 'with_ticket', 480], ['t5a', 'alone', 720]])

  // A dish tapped done on its own and moved to another check is still its own time.
  const a = k.order([burger('m1'), burger('m2')])
  const b = k.order([burger('m3')])
  k.done(a, GRILL, 'm1', 3)
  k.bump(b, GRILL, 2)
  k.check('lines.moved', a, { to_check_id: b, line_ids: ['m1'] }, 5)
  assert.equal(row(rowsOf(k, b, cfg), 'm1', GRILL).how, 'tapped')
})

test('a Sleeper\'s delay changed after a dish passed it changes nothing the dish was timed with', () => {
  const stations = { [NAP]: station(NAP, 'Wait', 'sleeper', { delay_mins: 5 }) }
  const cfg = kitchen({}, [link(null, NAP), link(NAP, GRILL), link(GRILL, PASS)], stations)
  const k = run(cfg)
  const id = k.order([burger()])
  clock += 5 * 60_000
  k.bump(id, GRILL, 3)
  const was = row(rowsOf(k, id, cfg), 'b1', GRILL)
  assert.deepEqual([was.seconds_at_station, was.asleep_seconds, was.how], [180, 300, 'alone'])
  const longer = { ...cfg, stations: { ...cfg.stations, [NAP]: station(NAP, 'Wait', 'sleeper', { delay_mins: 10 }) } }
  const shorter = { ...cfg, stations: { ...cfg.stations, [NAP]: station(NAP, 'Wait', 'sleeper', { delay_mins: 1 }) } }
  clock += 12 * 60_000
  for (const c of [longer, shorter]) {
    const r = row(rowsOf(k, id, c), 'b1', GRILL)
    assert.deepEqual([r.reached_at, r.done_at, r.seconds_at_station, r.asleep_seconds, r.how], [was.reached_at, was.done_at, 180, 300, 'alone'])
  }
  // The Sleeper's hold is kept on the dish too (item.holds, 29 Nov 2026):
  // worked out again from the order alone, the longer delay moves nothing.
  const kept = structuredClone(k.orders[id])
  for (const i of kept.items) delete i.timed
  assert.equal(row(dishTimes(kept, longer, at()), 'b1', GRILL).seconds_at_station, 180)
  // An order kept before the kitchen kept either: worked out now, and an arrival after the done time gives no row.
  const old = structuredClone(kept)
  for (const i of old.items) delete i.holds
  assert.equal(row(dishTimes(old, longer, at()), 'b1', GRILL), undefined)
  assert.equal(row(dishTimes(old, cfg, at()), 'b1', GRILL).seconds_at_station, 180)
})

test('a pass\'s tick on a dish still at the grill, taken back, still reads as the pass\'s', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const id = k.order([burger('b1'), burger('b2')])
  k.tick(id, PASS, 'b1', 1)
  k.untick(id, PASS, 'b1', 0.2)
  assert.equal(row(rowsOf(k, id, cfg), 'b1', GRILL).how, 'later_station')
  k.bump(id, GRILL, 6)
  const rows = rowsOf(k, id, cfg)
  assert.equal(row(rows, 'b1', GRILL).how, 'later_station', 'the grill never did it on its own')
  assert.equal(row(rows, 'b2', GRILL).how, 'alone')
})

test('a dish tapped done on its own stays tapped whatever finishes the rest of its ticket', () => {
  const cfg = kitchen()
  // The pass bumps the rest through.
  let k = run(cfg)
  let id = k.order([burger('b1'), burger('b2')])
  k.done(id, GRILL, 'b1', 3)
  assert.equal(row(rowsOf(k, id, cfg), 'b1', GRILL).how, 'tapped')
  k.bump(id, PASS, 10)
  let rows = rowsOf(k, id, cfg)
  assert.deepEqual([row(rows, 'b1', GRILL).how, row(rows, 'b1', GRILL).seconds_at_station], ['tapped', 180])
  assert.equal(row(rows, 'b2', GRILL).how, 'later_station')
  // The order set ready from the office.
  k = run(cfg)
  id = k.order([burger('b1'), burger('b2')])
  k.done(id, GRILL, 'b1', 3)
  k.status(id, 'ready', 10)
  rows = rowsOf(k, id, cfg)
  assert.deepEqual([row(rows, 'b1', GRILL).how, row(rows, 'b2', GRILL).how], ['tapped', 'order_ready'])
  // The pass ticking off each dish, the last tick bumping.
  const ticks = kitchen({ pass: { bump_when_checked: true } })
  k = run(ticks)
  id = k.order([burger('b1'), burger('b2')])
  k.done(id, GRILL, 'b1', 3)
  k.tick(id, PASS, 'b1', 1)
  k.tick(id, PASS, 'b2', 1)
  rows = rowsOf(k, id, ticks)
  assert.deepEqual([row(rows, 'b1', GRILL).how, row(rows, 'b2', GRILL).how], ['tapped', 'later_station'])
})

test('after a remake, how the dish is finished again decides, never the bump before the remake', () => {
  const cfg = kitchen({}, [link(null, GRILL)])
  const k = run(cfg)
  const id = k.order([burger()])
  k.bump(id, GRILL, 5)
  assert.equal(row(rowsOf(k, id, cfg), 'b1', GRILL).how, 'alone')
  k.remake(id, GRILL, 'b1', 1)
  k.status(id, 'ready', 30)
  const g = row(rowsOf(k, id, cfg), 'b1', GRILL)
  assert.deepEqual([g.how, g.seconds_at_station], ['order_ready', 1800])

  const two = k.order([burger('b1'), burger('b2')])
  k.bump(two, GRILL, 5)
  k.remake(two, GRILL, 'b1', 1)
  k.done(two, GRILL, 'b1', 4)
  const rows = rowsOf(k, two, cfg)
  assert.deepEqual([row(rows, 'b1', GRILL).how, row(rows, 'b1', GRILL).seconds_at_station, row(rows, 'b2', GRILL).how], ['tapped', 240, 'with_ticket'])
})

test('a kitchen printer\'s row after a remake from the pass is the print it made', () => {
  const PRINTER_ID = uuid()
  const stations = { [PRINTER]: station(PRINTER, 'Kitchen printer', 'printer', { printer_id: PRINTER_ID }) }
  const cfg = kitchen({}, [link(null, GRILL), link(null, PRINTER), link(GRILL, PASS)], stations)
  const k = run(cfg)
  clock = Date.parse('2026-11-28T12:50:00Z')
  const id = k.order([burger()])
  kitchenPrintJobs(k.orders, cfg, at())
  const printedAt = k.orders[id].items[0].printed[PRINTER]
  k.bump(id, GRILL, 10)
  k.bump(id, PASS, 6)
  k.remake(id, PASS, 'b1', 7)
  kitchenPrintJobs(k.orders, cfg, at())
  assert.equal(k.orders[id].items[0].printed_via[PRINTER][START], printedAt, 'not printed again')
  const p = row(rowsOf(k, id, cfg), 'b1', PRINTER)
  assert.deepEqual([p.reached_at, p.done_at, p.seconds_at_station, p.hour], [printedAt, printedAt, 0, 12])
})

test('an order for later sits on the trading day its dishes were made, the hour with it', () => {
  const cfg = kitchen()
  const k = run(cfg)
  // Accepted on Friday night for Saturday lunch: it fires at 12:10.
  clock = Date.parse('2026-11-27T22:00:00Z')
  const id = k.order([burger()], { fire_at: '2026-11-28T12:10:00.000Z', promised_at: '2026-11-28T12:30:00.000Z' })
  clock = Date.parse('2026-11-28T12:15:00Z')
  k.bump(id, GRILL, 5)
  const g = row(rowsOf(k, id, cfg), 'b1', GRILL)
  assert.deepEqual([g.trading_day, g.hour, g.reached_at], ['2026-11-28', 12, '2026-11-28T12:10:00.000Z'])
})

test('a meal deal\'s remakes and recalls at a station count once, on its first part\'s row', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const meal = id => ({
    id, item_id: MEAL, section_id: MAINS, name: 'Double meal', qty: 1,
    parts: [{ item_id: BURGER, section_id: MAINS, name: 'Burger' }, { item_id: BURGER, section_id: MAINS, name: 'Burger' }, { item_id: FRIES, section_id: SIDES, name: 'Fries' }],
  })
  const id = k.order([meal('m1')])
  k.bump(id, GRILL, 4)
  k.remake(id, GRILL, 'm1', 1)
  k.bump(id, GRILL, 3)
  let grill = rowsOf(k, id, cfg).filter(r => r.station_id === GRILL)
  assert.deepEqual(grill.map(r => [r.part_index, r.remade]), [[0, 1], [1, 0]])
  const again = k.order([meal('m2')])
  k.bump(again, GRILL, 4)
  k.recall(again, GRILL, 1)
  k.bump(again, GRILL, 2)
  grill = rowsOf(k, again, cfg).filter(r => r.station_id === GRILL)
  assert.deepEqual(grill.map(r => [r.part_index, r.recalled]), [[0, 1], [1, 0]])
})

test('dishes done before the kitchen kept how: only a bump or the order set ready at that moment says so', () => {
  const cfg = kitchen()
  const k = run(cfg)
  const id = k.order([burger('b1'), burger('b2'), fries('f1')])
  k.done(id, GRILL, 'b1', 2)
  k.bump(id, GRILL, 2)
  k.bump(id, FRYER, 1)
  k.status(id, 'ready', 3)
  const old = structuredClone(k.orders[id])
  for (const i of old.items) delete i.timed
  const rows = dishTimes(old, cfg, at())
  assert.equal(row(rows, 'b1', GRILL).how, 'with_ticket', 'no bump at its tap: never claimed as its own time')
  assert.equal(row(rows, 'b2', GRILL).how, 'alone')
  assert.equal(row(rows, 'f1', FRYER).how, 'alone')
  assert.equal(row(rows, 'b1', PASS).how, 'order_ready')
  // As the kitchen keeps it now.
  const kept = rowsOf(k, id, cfg)
  assert.deepEqual([row(kept, 'b1', GRILL).how, row(kept, 'b2', GRILL).how, row(kept, 'b1', PASS).how], ['tapped', 'alone', 'order_ready'])
})
