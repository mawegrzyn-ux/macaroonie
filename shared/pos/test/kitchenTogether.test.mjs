// A Sleeper set to Finish together (29 Nov 2026, migration 323): the dishes
// sent together finish together. Each dish waits the group's longest time to
// finish less its own (finishAfter(): prep times and prep stations' extra
// times on its way after the Sleeper), at most the Sleeper's minutes; the
// hold is decided when the dish is fired and kept on it (item.holds), so a
// prep time changed later, a learned time recomputed or a config reload
// moves nothing. Groups (a send, a held course fired, an online order), a
// dish's own time and extra time, the cap, no prep time, a dish added later,
// a remake, a Rush, the Fixed wait kept too, the screens' "at" times, a
// printer after the Sleeper printing at the wake, and the prep time helpers.
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import { ulid } from '../ids.js'
import { applyEvent } from '../checks.js'
import {
  kitchenForCheckEvent, applyKitchenEvent, stationTickets, flowTimes, nodeState, itemSleeps, onlineOrderId, itemRoute,
  finishAfter, decideHolds, usedPrepSecs, prepTimeText, parsePrepTime, prepTimeAt, extraSecs, isTogether, orderStatus,
  stationSettings, HOLD_MODES, PREP_LEARN_MIN, PREP_SECS_MAX,
} from '../kitchen.js'
import { kitchenPrintJobs, printsDue } from '../kitchenPrint.js'
import { dishTimes } from '../kitchenTimes.js'

const uuid = () => globalThis.crypto.randomUUID()
const VENUE = uuid()
const ANNA = uuid()
const staffById = { [ANNA]: { id: ANNA, name: 'Anna', permissions: { void: true } } }
const MAINS_SEC = uuid(), SIDES = uuid(), DRINKS = uuid()
const STARTERS = uuid(), MAINS = uuid()
const TABLE5 = uuid()
const EAT = uuid(), DEL = uuid()
const STEAK = uuid(), FRIES = uuid(), SALAD = uuid(), SOUP = uuid(), COLA = uuid(), MYSTERY = uuid(), MEAL = uuid()

const link = (from, to, ...targets) => ({ id: uuid(), from, to, targets: targets.map(([kind, id]) => ({ kind, id })) })
const byId = list => Object.fromEntries(list.map(s => [s.id, s]))

// Orders in > Together > Grill (steaks), Fryer (fries), Cold (salads, soup) > Pass.
const WAIT = uuid(), GRILL = uuid(), FRYER = uuid(), COLD = uuid(), PASS = uuid(), KP = uuid()
const kit = {
  WAIT: { id: WAIT, name: 'Together', kind: 'sleeper', settings: { hold_mode: 'together', delay_mins: 20 } },
  GRILL: { id: GRILL, name: 'Grill', kind: 'prep', settings: {} },
  FRYER: { id: FRYER, name: 'Fryer', kind: 'prep', settings: {} },
  COLD: { id: COLD, name: 'Cold', kind: 'prep', settings: {} },
  PASS: { id: PASS, name: 'Pass', kind: 'expo', settings: {} },
}
const flow = [
  link(null, WAIT),
  link(WAIT, GRILL, ['item', STEAK], ['item', MEAL]),
  link(WAIT, FRYER, ['item', FRIES], ['item', MEAL]),
  link(WAIT, COLD, ['item', SALAD], ['item', SOUP], ['item', MYSTERY]),
  link(WAIT, PASS, ['section', DRINKS]),
  link(GRILL, PASS), link(FRYER, PASS), link(COLD, PASS),
]
// Prep times in seconds, as loadKitchenConfig() resolves them (set or learned).
const prepTimes = () => ({
  [GRILL]: { [STEAK]: 600 },
  [FRYER]: { [FRIES]: 240 },
  [COLD]: { [SALAD]: 120, [SOUP]: 540 },
})
const config = ({ stations = {}, times = prepTimes(), links = flow } = {}) => ({
  enabled: true,
  courses: { [STARTERS]: { name: 'Starters', sort_order: 1 }, [MAINS]: { name: 'Mains', sort_order: 2 } },
  tables: { [TABLE5]: { label: '5' } },
  staff: { [ANNA]: { name: 'Anna' } },
  order_types: { [EAT]: { name: 'Eat in' }, [DEL]: { name: 'Delivery' } },
  revenue_streams: {},
  stations: byId(Object.values({ ...kit, ...stations })),
  flow: links,
  prep_times: times,
})
const withSettings = (st, patch) => ({ [st.id.toUpperCase()]: { ...st, settings: { ...st.settings, ...patch } } })

let clock = Date.parse('2026-11-29T18:00:00Z')
const at = () => new Date(clock).toISOString()
const plus = (iso, secs) => new Date(Date.parse(iso) + secs * 1000).toISOString()
function ev(type, payload, { check_id = null, staff_id = ANNA, device = 'T1' } = {}) {
  clock += 1000
  const t = new Date(clock).toISOString()
  return { id: ulid(clock), venue_id: VENUE, device_id: device, staff_id, check_id, type, payload, client_at: t, received_at: t }
}
const kev = (type, payload) => ev(type, payload, { staff_id: null, device: 'K1' })
const ok = r => { assert.ok(r.ok, r.error); return r }
const lineOf = (name, item_id, section_id, extra = {}) => ({ id: ulid(), item_id, section_id, name, qty: 1, unit_price: 900, modifiers: [], vat_rate: 20, ...extra })
const steak = (extra) => lineOf('Steak', STEAK, MAINS_SEC, extra)
const fries = (extra) => lineOf('Fries', FRIES, SIDES, extra)
const salad = (extra) => lineOf('Salad', SALAD, SIDES, extra)
const soup = (extra) => lineOf('Soup', SOUP, SIDES, extra)
const cola = () => lineOf('Cola', COLA, DRINKS)

function till(cfg) {
  let checks = {}
  let orders = {}
  return {
    cfg,
    get orders() { return orders },
    send(e) {
      const before = checks
      const r = ok(applyEvent(checks, e, { staffById }))
      checks = { ...checks, ...r.checks }
      const k = kitchenForCheckEvent(e, before, r.checks, orders, this.cfg)
      orders = { ...orders, ...k }
      return k
    },
    kitchen(e) {
      const r = applyKitchenEvent(orders, e, this.cfg)
      if (r.ok) orders = { ...orders, ...r.orders }
      return r
    },
    tickets(station, when = at()) { return stationTickets(orders, station, when, this.cfg) },
    bump(orderId, station) { return this.kitchen(kev('kitchen.bumped', { order_id: orderId, station_id: station.id })) },
    item(orderId, lineId) { return orders[orderId].items.find(i => i.id === lineId) },
  }
}
function openTable(t, extra = {}) {
  const id = ulid()
  t.send(ev('check.opened', { mode: 'table', table_id: TABLE5, order_type_id: EAT, number: 12, ...extra }, { check_id: id }))
  return id
}
function addAndSend(t, checkId, lines, held = []) {
  for (const l of lines) t.send(ev('line.added', { line: l }, { check_id: checkId }))
  t.send(ev('lines.sent', { send_id: ulid(), line_ids: lines.map(l => l.id), held_course_ids: held }, { check_id: checkId }))
  return t.orders[checkId]
}
const holdOf = (t, c, l) => t.item(c, l.id).holds?.[WAIT]
const wakeOf = (t, c, l, when = at()) => flowTimes(t.item(c, l.id), t.cfg, when).wakes(WAIT)

test('a group sent together: the slowest goes straight through, the quicker ones wait the difference', () => {
  const t = till(config())
  const c = openTable(t)
  const s = steak(), f = fries(), sa = salad()
  addAndSend(t, c, [s, f, sa])
  const sent = t.item(c, s.id).sent_at
  assert.deepEqual(holdOf(t, c, s), { secs: 0, finish: 600 }, 'the steak takes longest: no wait')
  assert.deepEqual(holdOf(t, c, f), { secs: 360, finish: 240 }, 'the fries wait 10 - 4 minutes')
  assert.deepEqual(holdOf(t, c, sa), { secs: 480, finish: 120 })
  // The grill has the steak now; the fryer and the cold station nothing yet.
  assert.deepEqual(t.tickets(kit.GRILL).map(k => k.order.id), [c])
  assert.deepEqual(t.tickets(kit.FRYER), [])
  assert.equal(nodeState(t.item(c, f.id), WAIT, t.cfg, at()), 'sleeping')
  // Every dish finishes at the same moment, if each takes its prep time.
  for (const [l, fin] of [[s, 600], [f, 240], [sa, 120]]) assert.equal(plus(wakeOf(t, c, l), fin), plus(sent, 600))
  // The pass shows the fries and salad asleep until their time.
  const pass = t.tickets(kit.PASS)[0]
  assert.deepEqual(pass.items.find(i => i.id === f.id).sleeps, [{ station_id: WAIT, until: plus(sent, 360) }])
  // Six minutes on, the fries are on the fryer, the salad still waits.
  clock = Date.parse(plus(sent, 361))
  assert.deepEqual(t.tickets(kit.FRYER).map(k => k.order.id), [c])
  assert.equal(t.tickets(kit.FRYER)[0].since, plus(sent, 360), 'the fryer\'s timer starts when they woke')
  assert.deepEqual(t.tickets(kit.COLD), [])
  clock = Date.parse(plus(sent, 481))
  assert.deepEqual(t.tickets(kit.COLD).map(k => k.order.id), [c])
})

test('a prep station that shows dishes before they arrive says when a held one comes: "at" the wake', () => {
  const cfg = config({ stations: withSettings(kit.FRYER, { show_upcoming: true }) })
  const t = till(cfg)
  const c = openTable(t)
  const s = steak(), f = fries()
  addAndSend(t, c, [s, f])
  const tk = t.tickets(cfg.stations[FRYER])[0]
  assert.equal(tk.sleeping_until, wakeOf(t, c, f), 'the kitchen screen shows "at HH:MM" from this')
  assert.equal(tk.items[0].state, 'upcoming')
  assert.deepEqual(itemSleeps(t.item(c, f.id), cfg, at()), [{ station_id: WAIT, until: wakeOf(t, c, f) }])
})

test('a prep station\'s extra time counts in every dish\'s time to finish there', () => {
  const cfg = config({ stations: withSettings(kit.GRILL, { extra_mins: 2 }) })
  assert.equal(extraSecs(cfg, GRILL), 120)
  assert.equal(extraSecs(config(), GRILL), 0)
  const t = till(cfg)
  const c = openTable(t)
  const s = steak(), f = fries()
  addAndSend(t, c, [s, f])
  assert.deepEqual(holdOf(t, c, s), { secs: 0, finish: 720 })
  assert.deepEqual(holdOf(t, c, f), { secs: 480, finish: 240 }, '12 minutes less the fries\' 4')
})

test('the Sleeper\'s minutes are the most it holds a dish', () => {
  const cfg = config({ stations: withSettings(kit.WAIT, { delay_mins: 5 }) })
  const t = till(cfg)
  const c = openTable(t)
  const s = steak(), sa = salad()
  addAndSend(t, c, [s, sa])
  assert.equal(holdOf(t, c, sa).secs, 300, 'would be 8 minutes: held 5 at most')
})

test('a dish with no prep time isn\'t held and doesn\'t count as the slowest', () => {
  const t = till(config())
  const c = openTable(t)
  const m = lineOf('Mystery', MYSTERY, SIDES)
  const f = fries(), sa = salad()
  addAndSend(t, c, [m, f, sa])
  assert.deepEqual(holdOf(t, c, m), { secs: 0, finish: null })
  assert.equal(holdOf(t, c, f).secs, 0, 'the fries are the slowest of the dishes with a time')
  assert.equal(holdOf(t, c, sa).secs, 120)
  assert.deepEqual(t.tickets(kit.COLD)[0].items.map(i => [i.name, i.state]), [['Mystery', 'active']])
  // A drink with no prep station on its way has nothing to make: it waits for the slowest.
  const d = openTable(t)
  const co = cola(), s = steak()
  addAndSend(t, d, [co, s])
  assert.deepEqual(holdOf(t, d, co), { secs: 600, finish: 0 })
})

test('finishAfter(): stations one after another add up, a split takes the longer branch, it stops where the dishes meet', () => {
  const ASSEMBLY = uuid()
  const stations = { ...kit, ASSEMBLY: { id: ASSEMBLY, name: 'Assembly', kind: 'prep', settings: { extra_mins: 1 } } }
  const cfg = {
    stations: byId(Object.values(stations)),
    prep_times: { [GRILL]: { [STEAK]: 600 }, [ASSEMBLY]: { [STEAK]: 90 }, [FRYER]: { [STEAK]: 700 } },
  }
  // Wait > Grill > Assembly > Pass: 10:00 + 1:30 + 1:00 extra.
  const serial = { [WAIT]: ['start'], [GRILL]: [WAIT], [ASSEMBLY]: [GRILL], [PASS]: [ASSEMBLY] }
  assert.deepEqual(finishAfter(serial, STEAK, WAIT, cfg).secs, 600 + 90 + 60)
  // Wait > Grill and Fryer side by side > Pass: the longer.
  const split = { [WAIT]: ['start'], [GRILL]: [WAIT], [FRYER]: [WAIT], [PASS]: [GRILL, FRYER] }
  assert.equal(finishAfter(split, STEAK, WAIT, cfg).secs, 700)
  // After the pass nothing counts (the dishes have met).
  const after = { [WAIT]: ['start'], [PASS]: [WAIT], [GRILL]: [PASS] }
  assert.equal(finishAfter(after, STEAK, WAIT, cfg).secs, 0)
  // A station with no time for the dish: no time to finish, and which station it is.
  const r = finishAfter(serial, FRIES, WAIT, cfg)
  assert.equal(r.secs, null)
  assert.deepEqual(r.missing.sort(), [GRILL, ASSEMBLY].sort())
  assert.deepEqual(finishAfter(serial, STEAK, WAIT, cfg).prep.map(p => [p.station_id, p.prep_secs, p.extra_secs]),
    [[GRILL, 600, 0], [ASSEMBLY, 90, 60]])
  // A typed-in dish (no item id) has no prep time anywhere.
  assert.equal(prepTimeAt(cfg, GRILL, null), null)
  // The designer's way, with a station no longer in use: passed straight through.
  const designer = itemRoute({ item_id: STEAK }, { stations: byId(Object.values(kit)), flow })
  assert.equal(finishAfter(designer, STEAK, WAIT, { ...config(), stations: { ...config().stations, [GRILL]: undefined } }).secs, 0)
})

test('a dish added later finishes with what is still cooking if it can, else goes straight away', () => {
  const t = till(config())
  const c = openTable(t)
  const s = steak(), f = fries()
  addAndSend(t, c, [s, f])
  const sent = t.item(c, s.id).sent_at
  // Three minutes on, a salad (2 min) is added: the steak should be done at 10, so the salad waits 5.
  clock = Date.parse(plus(sent, 180))
  const sa = salad()
  addAndSend(t, c, [sa])
  const added = t.item(c, sa.id).sent_at
  assert.equal(holdOf(t, c, sa).secs, Math.round((Date.parse(plus(sent, 600)) - Date.parse(added)) / 1000) - 120)
  assert.equal(plus(wakeOf(t, c, sa), 120), plus(sent, 600), 'it finishes with the steak')
  // A soup (9 min) added then can't make it: it goes straight away.
  const so = soup()
  addAndSend(t, c, [so])
  assert.equal(holdOf(t, c, so).secs, 0)
  // The grill done with the steak and the fryer with the fries: the soup is
  // still cooking (due 9 minutes after it was added), so a salad added now
  // finishes with the soup.
  const soupEnd = plus(t.item(c, so.id).sent_at, 540)
  ok(t.bump(c, kit.GRILL))
  clock = Date.parse(plus(sent, 400))
  ok(t.bump(c, kit.FRYER))
  const sa2 = salad()
  addAndSend(t, c, [sa2])
  assert.equal(plus(wakeOf(t, c, sa2), 120), soupEnd)
  // Everything done at the cold station too: nothing is still cooking, a later salad goes as it would alone.
  clock = Date.parse(soupEnd)
  ok(t.bump(c, kit.COLD))
  const sa3 = salad()
  addAndSend(t, c, [sa3])
  assert.equal(holdOf(t, c, sa3).secs, 0)
})

test('a later group waits for the order\'s slower dishes still cooking, and finishes together itself', () => {
  const t = till(config())
  const c = openTable(t)
  const so = soup()
  addAndSend(t, c, [so])
  const sent = t.item(c, so.id).sent_at
  clock = Date.parse(plus(sent, 60))
  const s = steak(), f = fries()
  addAndSend(t, c, [s, f])
  // The soup is due at 9:00; the steak sent at 1:00+ can only finish at 11:00+: the group finishes on its own.
  assert.equal(holdOf(t, c, s).secs, 0)
  assert.equal(holdOf(t, c, f).secs, 360)
})

test('a held course is a group when it is fired; an online order is a group as it comes in', () => {
  const t = till(config())
  const c = openTable(t)
  const st = salad({ course_id: STARTERS })
  const s = steak({ course_id: MAINS }), f = fries({ course_id: MAINS })
  addAndSend(t, c, [st, s, f], [MAINS])
  assert.deepEqual(holdOf(t, c, st), { secs: 0, finish: 120 }, 'the starter goes alone')
  assert.equal(holdOf(t, c, f), undefined, 'not decided until the course is fired')
  clock += 15 * 60_000
  t.send(ev('course.fired', { course_id: MAINS }, { check_id: c }))
  assert.deepEqual([holdOf(t, c, s).secs, holdOf(t, c, f).secs], [0, 360])

  const id = onlineOrderId(uuid())
  ok(t.kitchen(kev('kitchen.order_in', { order: {
    id, order_id: uuid(), number: '21', type: DEL,
    items: [{ id: 'a', item_id: STEAK, name: 'Steak', qty: 1 }, { id: 'b', item_id: SALAD, name: 'Salad', qty: 1 }],
  } })))
  assert.deepEqual(t.orders[id].items.map(i => i.holds[WAIT].secs), [0, 480])
})

test('the hold is kept on the dish: prep times changed, learned again, the config reloaded or the mode switched move nothing', () => {
  const t = till(config())
  const c = openTable(t)
  const s = steak(), f = fries()
  addAndSend(t, c, [s, f])
  const wake = wakeOf(t, c, f)
  for (const cfg of [
    config({ times: { [GRILL]: { [STEAK]: 1200 }, [FRYER]: { [FRIES]: 60 } } }),
    config({ times: {} }),
    config({ stations: withSettings(kit.WAIT, { hold_mode: 'fixed', delay_mins: 1 }) }),
    structuredClone(t.cfg),
  ]) {
    assert.equal(flowTimes(t.item(c, f.id), cfg, at()).wakes(WAIT), wake)
  }
  // Dishes sent after the change follow it.
  t.cfg = config({ times: { [GRILL]: { [STEAK]: 1200 }, [FRYER]: { [FRIES]: 60 } } })
  const d = openTable(t)
  const f2 = fries(), s2 = steak()
  addAndSend(t, d, [s2, f2])
  assert.equal(holdOf(t, d, f2).secs, 1140)
})

test('a Fixed wait is kept on the dish too: its minutes changed afterwards move nothing already sent', () => {
  const fixed = config({ stations: withSettings(kit.WAIT, { hold_mode: 'fixed', delay_mins: 10 }) })
  assert.equal(isTogether(fixed, WAIT), false)
  assert.equal(isTogether(config(), WAIT), true)
  const t = till(fixed)
  const c = openTable(t)
  const s = steak(), f = fries()
  addAndSend(t, c, [s, f])
  assert.deepEqual([holdOf(t, c, s), holdOf(t, c, f)], [{ secs: 600 }, { secs: 600 }])
  const longer = config({ stations: withSettings(kit.WAIT, { hold_mode: 'fixed', delay_mins: 30 }) })
  assert.equal(flowTimes(t.item(c, f.id), longer, at()).wakes(WAIT), plus(t.item(c, f.id).sent_at, 600))
  // A dish kept before the kitchen kept holds: the minutes as set now (Finish together: not held).
  const old = structuredClone(t.item(c, f.id))
  delete old.holds
  assert.equal(flowTimes(old, longer, at()).wakes(WAIT), plus(old.sent_at, 1800))
  assert.equal(flowTimes(old, config(), at()).wakes(WAIT), old.sent_at)
})

test('a remade dish doesn\'t wait again; the pass\'s bump wakes what is held', () => {
  const t = till(config())
  const c = openTable(t)
  const s = steak(), f = fries()
  addAndSend(t, c, [s, f])
  const sent = t.item(c, s.id).sent_at
  clock = Date.parse(plus(sent, 400))
  ok(t.bump(c, kit.FRYER))
  ok(t.kitchen(kev('kitchen.remake', { order_id: c, station_id: PASS, item_id: f.id, reason: 'Dropped' })))
  assert.ok(t.item(c, f.id).slept[WAIT], 'it went through the Sleeper once')
  assert.deepEqual(t.tickets(kit.FRYER)[0].items.map(i => [i.name, i.state]), [['Fries', 'active']], 'straight back on the fryer')

  const d = openTable(t)
  const s2 = steak(), f2 = fries()
  addAndSend(t, d, [s2, f2])
  ok(t.bump(d, kit.PASS))
  assert.equal(t.orders[d].status, 'ready', 'the pass finishes everything, the waits too')
})

test('a Rush wakes everything a Finish together Sleeper holds; dishes sent to a Rush order aren\'t held', () => {
  const t = till(config())
  const c = openTable(t)
  const s = steak(), f = fries(), sa = salad()
  addAndSend(t, c, [s, f, sa])
  clock += 60_000
  ok(t.kitchen(kev('kitchen.priority', { order_id: c, on: true })))
  const now = at()
  assert.equal(wakeOf(t, c, f), plus(t.item(c, f.id).sent_at, t.item(c, f.id).holds[WAIT].secs))
  assert.ok(Date.parse(wakeOf(t, c, f)) <= Date.parse(now), 'woken now')
  assert.deepEqual(t.tickets(kit.FRYER).map(k => k.order.id), [c])
  assert.deepEqual(t.tickets(kit.COLD).map(k => k.order.id), [c])
  assert.equal(holdOf(t, c, s).secs, 0, 'the steak was never held')
  // A dish sent to it now goes straight on.
  const so = salad()
  addAndSend(t, c, [so])
  assert.equal(holdOf(t, c, so).secs, 0)
  // A Rush taken off holds nothing again.
  ok(t.kitchen(kev('kitchen.priority', { order_id: c, on: false })))
  assert.ok(Date.parse(wakeOf(t, c, f)) <= Date.parse(at()))
  // A Fixed wait isn't woken by a Rush (as before).
  const fixed = config({ stations: withSettings(kit.WAIT, { hold_mode: 'fixed', delay_mins: 10 }) })
  const u = till(fixed)
  const d = openTable(u)
  const f2 = fries()
  addAndSend(u, d, [f2])
  ok(u.kitchen(kev('kitchen.priority', { order_id: d, on: true })))
  assert.equal(nodeState(u.item(d, f2.id), WAIT, fixed, at()), 'sleeping')
})

test('a printer after the Sleeper prints each dish when it wakes (the minute sweep\'s rule)', () => {
  const printer = { id: KP, name: 'Fryer printer', kind: 'printer', settings: { printer_id: 'pF' } }
  const cfg = config({ stations: { KP: printer }, links: [...flow, link(WAIT, KP, ['item', FRIES])] })
  const t = till(cfg)
  const c = openTable(t)
  const s = steak(), f = fries()
  addAndSend(t, c, [s, f])
  const wake = wakeOf(t, c, f)
  assert.deepEqual(kitchenPrintJobs(structuredClone(t.orders), cfg, at()).jobs, [], 'held: nothing to print yet')
  assert.equal(printsDue(t.orders, cfg, plus(wake, -1)), false)
  assert.equal(printsDue(t.orders, cfg, wake), true)
  const due = kitchenPrintJobs(structuredClone(t.orders), cfg, plus(wake, 30))
  assert.deepEqual(due.jobs.map(j => [j.printer_id, j.kind]), [['pF', 'kitchen']])
})

test('order status and dish times follow the kept hold', () => {
  const SET = uuid()
  const setter = { id: SET, name: 'Cooking', kind: 'setter', settings: {} }
  const cfg = config({ stations: { SET: setter }, links: [...flow, link(FRYER, SET)] })
  const t = till(cfg)
  const c = openTable(t)
  const s = steak(), f = fries()
  addAndSend(t, c, [s, f])
  const wake = wakeOf(t, c, f)
  clock = Date.parse(plus(wake, 100))
  ok(t.bump(c, kit.FRYER))
  assert.equal(orderStatus(t.orders[c], cfg, at()).name, 'Cooking')
  const row = dishTimes(t.orders[c], cfg, at()).find(r => r.item_key === f.id && r.station_id === FRYER)
  assert.deepEqual([row.reached_at, row.asleep_seconds, row.seconds_at_station], [wake, 360, 101])
})

test('a meal deal uses its own prep times (its parts\' are left out for now)', () => {
  const t = till(config({ times: { ...prepTimes(), [GRILL]: { [STEAK]: 600, [MEAL]: 480 }, [FRYER]: { [FRIES]: 240, [MEAL]: 240 } } }))
  const c = openTable(t)
  const meal = lineOf('Steak meal', MEAL, MAINS_SEC)
  const s = steak()
  addAndSend(t, c, [meal, s])
  assert.deepEqual(holdOf(t, c, meal), { secs: 120, finish: 480 }, 'the meal deal\'s longest station, grill 8 min')
  const u = till(config())
  const d = openTable(u)
  const meal2 = lineOf('Steak meal', MEAL, MAINS_SEC)
  addAndSend(u, d, [meal2, fries()])
  assert.deepEqual(holdOf(u, d, meal2), { secs: 0, finish: null }, 'no time of its own: not held')
})

test('decideHolds() leaves a dish that has a hold, and anything with no Sleeper', () => {
  const cfg = config()
  const item = { id: 'x', item_id: FRIES, route: { [WAIT]: ['start'], [FRYER]: [WAIT], [PASS]: [FRYER] }, holds: { [WAIT]: { secs: 99, finish: 240 } }, sent_at: at(), fired_at: at(), since: at(), done: {} }
  decideHolds([item], { items: [item] }, cfg, at())
  assert.equal(item.holds[WAIT].secs, 99)
  const plain = { id: 'y', item_id: FRIES, route: { [FRYER]: ['start'] }, sent_at: at(), fired_at: at(), since: at(), done: {} }
  decideHolds([plain], { items: [plain] }, cfg, at())
  assert.equal(plain.holds, undefined)
})

test('prep times: set over learned, learned from ' + PREP_LEARN_MIN + ' dishes, typed as minutes and seconds', () => {
  assert.equal(usedPrepSecs({ learned_secs: 300, learned_n: PREP_LEARN_MIN - 1 }), null, 'too few dishes to go on')
  assert.equal(usedPrepSecs({ learned_secs: 300, learned_n: PREP_LEARN_MIN }), 300)
  assert.equal(usedPrepSecs({ learned_secs: 300, learned_n: 40, set_secs: 420 }), 420, 'a time set by a person wins')
  assert.equal(usedPrepSecs({ learned_secs: 300, learned_n: 40, set_secs: 0 }), 0)
  assert.equal(usedPrepSecs({ learned_secs: null, learned_n: 0, set_secs: null }), null)
  assert.equal(usedPrepSecs(null), null)
  assert.equal(prepTimeText(270), '4:30')
  assert.equal(prepTimeText(45), '0:45')
  assert.equal(prepTimeText(null), '')
  for (const [text, secs] of [['4:30', 270], ['4.5', 270], ['4', 240], [' 12 ', 720], ['0:45', 45], ['4,5', 270], ['', null], ['  ', null]]) {
    assert.equal(parsePrepTime(text), secs, text)
  }
  for (const bad of ['4:75', 'abc', '-3', '4:3', '1:2:3', String(PREP_SECS_MAX / 60 + 1)]) assert.ok(Number.isNaN(parsePrepTime(bad)), bad)
  assert.equal(parsePrepTime(String(PREP_SECS_MAX / 60)), PREP_SECS_MAX)
  assert.deepEqual(HOLD_MODES, ['fixed', 'together'])
  assert.deepEqual([stationSettings({ kind: 'sleeper' }).hold_mode, stationSettings({ kind: 'prep' }).extra_mins], ['fixed', 0])
})
