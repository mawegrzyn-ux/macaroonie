// Kitchen screen (KDS) tests: kitchen orders made from till events, the
// kitchen flow (prep stations passing dishes on, expos, runners and order
// ready boards), bump / recall / remake / priority / collected, online orders,
// what each station shows, on-order counts, speed figures, and the sequencer
// storing it all (in-memory store, as the hub's will be).
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import { ulid } from '../ids.js'
import { applyEvent } from '../checks.js'
import { createSequencer } from '../sequencer.js'
import {
  kitchenForCheckEvent, applyKitchenEvent, stationTickets, onOrderCounts, stationStats, boardNumbers,
  laterOrders, recentBumps, itemState, ageTone, clockSince, kitchenEventProblem, onlineOrderId, gloriaFoodOrderId, isOrderId,
  itemRoute, routeOrder, flowProblems, flowWarnings, readyOrders, boardState, itemWhere, START,
  resolveBalances, stationLoad, orderStatus, statusOf, STATUS_LOOKS, STATUS_ANIMS, linkRank, isExcept,
  stationPace, typeWaiting, PACE_TICKETS, PACE_MINUTES,
  balanceTicket, flowReadyForScreens, linksInUse, offStations, nodeState, isBumpKind, skippedBy, partRows,
} from '../kitchen.js'
import { skipWords } from '../flowWords.js'
import { ticketLook } from '../kitchenColours.js'

const uuid = () => globalThis.crypto.randomUUID()

const VENUE = uuid()
const ANNA = uuid()
const staffById = { [ANNA]: { id: ANNA, name: 'Anna', permissions: { void: true, transfer: true, discount_max_pct: 0 } } }
const FOOD = uuid(), DRINKS = uuid(), SIDES = uuid(), BURGERS = uuid(), WINGSEC = uuid()
const STARTERS = uuid(), MAINS = uuid()
const RC_REST = uuid(), RC_TAKEAWAY = uuid()
const EAT = uuid(), OUT = uuid(), DEL = uuid(), COL = uuid()
const TABLE5 = uuid()
const WINGS = uuid(), BONELESS = uuid(), FRIES = uuid(), COLA = uuid(), MEAL = uuid(), BURGER = uuid()
const LEMON = uuid()

const link = (from, to, ...targets) => ({ id: uuid(), from, to, targets: targets.map(([kind, id]) => ({ kind, id })) })
const byId = list => Object.fromEntries(list.map(s => [s.id, s]))
const common = {
  enabled: true,
  courses: { [STARTERS]: { name: 'Starters', sort_order: 1 }, [MAINS]: { name: 'Mains', sort_order: 2 } },
  tables: { [TABLE5]: { label: '5' } },
  staff: { [ANNA]: { name: 'Anna' } },
  order_types: { [EAT]: { name: 'Eat in' }, [OUT]: { name: 'Take out' }, [DEL]: { name: 'Delivery' }, [COL]: { name: 'Collection' } },
  revenue_streams: { [RC_REST]: { name: 'Restaurant' }, [RC_TAKEAWAY]: { name: 'Takeaway' } },
}

// A simple kitchen: grill, fryer and bar, with or without a pass.
const GRILL = uuid(), FRYER = uuid(), BAR = uuid(), PASS = uuid()
const simple = {
  GRILL: { id: GRILL, name: 'Grill', kind: 'prep', settings: { target_mins: 5, late_mins: 10 } },
  FRYER: { id: FRYER, name: 'Fryer', kind: 'prep', settings: {} },
  BAR: { id: BAR, name: 'Bar', kind: 'prep', settings: {} },
  PASS: { id: PASS, name: 'Pass', kind: 'expo', settings: {} },
}
const startLinks = [link(null, GRILL), link(null, BAR, ['section', DRINKS]), link(null, FRYER, ['section', SIDES])]
const withExpo = {
  ...common,
  stations: byId(Object.values(simple)),
  flow: [...startLinks, link(GRILL, PASS), link(FRYER, PASS), link(BAR, PASS)],
}
const noExpo = { ...common, stations: byId([simple.GRILL, simple.FRYER, simple.BAR]), flow: startLinks }

// The flow from the brief: Prep 1 and Prep 2 bump to Expo 1, Prep 3 to Expo 2,
// ORB 1 shows orders once both expos are done. Burgers go Prep 1 (bun) >
// Prep 2 (protein) > Expo 1; fries go Prep 1 > Expo 1.
const P1 = uuid(), P2 = uuid(), P3 = uuid(), E1 = uuid(), E2 = uuid(), ORB = uuid(), RUN = uuid()
const kit = {
  P1: { id: P1, name: 'Prep 1', kind: 'prep', settings: {} },
  P2: { id: P2, name: 'Prep 2', kind: 'prep', settings: {} },
  P3: { id: P3, name: 'Prep 3', kind: 'prep', settings: {} },
  E1: { id: E1, name: 'Expo 1', kind: 'expo', settings: {} },
  E2: { id: E2, name: 'Expo 2', kind: 'expo', settings: {} },
  ORB: { id: ORB, name: 'ORB 1', kind: 'board', settings: {} },
  RUN: { id: RUN, name: 'Runner', kind: 'runner', settings: {} },
}
const flowBase = [
  link(null, P1, ['section', BURGERS], ['section', SIDES]),
  link(null, P3, ['section', WINGSEC]),
  link(P1, P2, ['section', BURGERS]),
  link(P1, E1),
  link(P2, E1),
  link(P3, E2),
  link(E2, ORB),
]
const kitchen = extra => ({ ...common, stations: byId(Object.values(kit)), flow: [...flowBase, ...extra] })
const brief = kitchen([link(E1, ORB)])

let clock = Date.parse('2026-10-16T12:00:00Z')
const at = () => new Date(clock).toISOString()
function ev(type, payload, { check_id = null, staff_id = ANNA, device = 'T1' } = {}) {
  clock += 1000
  const t = new Date(clock).toISOString()
  return { id: ulid(clock), venue_id: VENUE, device_id: device, staff_id, check_id, type, payload, client_at: t, received_at: t }
}
const kev = (type, payload) => ev(type, payload, { staff_id: null, device: 'K1' })
const ok = r => { assert.ok(r.ok, r.error); return r }

function lineOf(name, item_id, section_id, extra = {}) {
  return { id: ulid(), item_id, section_id, name, qty: 1, unit_price: 500, modifiers: [], vat_rate: 20, ...extra }
}
const burger = () => lineOf('Burger', BURGER, BURGERS)
const fries = () => lineOf('Fries', FRIES, SIDES)
const wings = () => lineOf('Wings', WINGS, WINGSEC)

/** Run check events through the check rules and the kitchen, like the sequencer does. */
function till(cfg) {
  let checks = {}
  let orders = {}
  return {
    cfg,
    get checks() { return checks },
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
    tickets(station) { return stationTickets(orders, station, at(), this.cfg) },
    bump(orderId, station) { return this.kitchen(kev('kitchen.bumped', { order_id: orderId, station_id: station.id })) },
  }
}

function openTable(t, extra = {}) {
  const id = ulid()
  t.send({ ...ev('check.opened', { mode: 'table', table_id: TABLE5, revenue_stream_id: RC_REST, order_type_id: EAT, number: 12, ...extra }, { check_id: id }) })
  return id
}
function openCounter(t, orderNo = 57) {
  const id = ulid()
  t.send({ ...ev('check.opened', { mode: 'counter', revenue_stream_id: RC_TAKEAWAY, order_type_id: OUT, tent: '14', number: 3, order_no: orderNo }, { check_id: id }) })
  return id
}
function addAndSend(t, checkId, lines, held = []) {
  for (const l of lines) t.send(ev('line.added', { line: l }, { check_id: checkId }))
  return t.send(ev('lines.sent', { send_id: ulid(), line_ids: lines.map(l => l.id), held_course_ids: held }, { check_id: checkId }))
}

test('event shapes: kitchen events need no staff, server-only shapes are checked', () => {
  assert.equal(kitchenEventProblem(kev('kitchen.bumped', { order_id: ulid(), station_id: GRILL })), null)
  assert.match(kitchenEventProblem(kev('kitchen.bumped', { order_id: 'nope', station_id: GRILL })), /order_id/)
  assert.match(kitchenEventProblem(kev('kitchen.item_done', { order_id: ulid(), station_id: GRILL, item_id: 'x' })), /done/)
  assert.match(kitchenEventProblem(kev('kitchen.order_in', { order: { id: 'web-x', items: [] } })), /order/)
})

test('flow: each dish takes the most specific links from each station', () => {
  assert.deepEqual(itemRoute({ item_id: BURGER, section_id: BURGERS }, brief),
    { [P1]: [START], [P2]: [P1], [E1]: [P2], [ORB]: [E1] })
  assert.deepEqual(itemRoute({ item_id: FRIES, section_id: SIDES }, brief),
    { [P1]: [START], [E1]: [P1], [ORB]: [E1] })
  assert.deepEqual(itemRoute({ item_id: WINGS, section_id: WINGSEC }, brief),
    { [P3]: [START], [E2]: [P3], [ORB]: [E2] })
  assert.deepEqual(itemRoute({ item_id: COLA, section_id: DRINKS }, brief), {}, 'no link takes drinks: not a kitchen dish')
  assert.deepEqual(routeOrder(itemRoute({ section_id: BURGERS }, brief)), [P1, P2, E1, ORB])
  // A dish link beats a section link: this burger skips Prep 2.
  const plain = kitchen([link(E1, ORB), link(P1, E1, ['item', BURGER])])
  assert.deepEqual(Object.keys(itemRoute({ item_id: BURGER, section_id: BURGERS }, plain)).sort(), [P1, E1, ORB].sort())
  // Order type: eat in to the runner, everything else to the board.
  const byType = kitchen([link(E1, RUN, ['order_type', EAT]), link(E1, ORB)])
  assert.ok(itemRoute({ section_id: SIDES, order_type_id: EAT }, byType)[RUN])
  assert.equal(itemRoute({ section_id: SIDES, order_type_id: EAT }, byType)[ORB], undefined)
  assert.ok(itemRoute({ section_id: SIDES, order_type_id: OUT }, byType)[ORB])
  // Links with the same filter both apply: expo to the board and the runner at once.
  const both = kitchen([link(E1, ORB), link(E1, RUN)])
  const r = itemRoute({ section_id: SIDES }, both)
  assert.deepEqual([r[ORB], r[RUN]], [[E1], [E1]])
})

test('flow problems block saving; warnings point out loose ends', () => {
  const list = Object.values(kit)
  const flowOnly = flowBase.concat(link(E1, ORB))
  assert.deepEqual(flowProblems(list, flowOnly), [])
  assert.match(flowProblems(list, [link(P1, P1)]).join(), /links to itself/)
  assert.match(flowProblems(list, [link(ORB, E1)]).join(), /order ready board/)
  assert.match(flowProblems(list, [link(P1, E1), link(P1, E1)]).join(), /twice/)
  assert.match(flowProblems(list, [link(P1, P2), link(P2, E1), link(E1, P1)]).join(), /Prep 1 > Prep 2 > Expo 1 > Prep 1 goes round in a circle/)
  assert.match(flowProblems(list, [link(P1, uuid())]).join(), /isn't there/)
  const w = flowWarnings(list, [link(P1, E1)])
  assert.ok(w.some(x => /Nothing comes in/.test(x)))
  assert.ok(w.includes('Prep 3 isn\'t on the way of any dish.'))
  assert.ok(!flowWarnings(list, flowOnly.concat(link(E1, RUN))).length)
})

// A link set to All except these (exclude, migration 204).
const except = (from, to, ...targets) => ({ ...link(from, to, ...targets), exclude: true })

test('flow: a link set to Except takes every dish its filter doesn\'t name', () => {
  const cfg = flow => ({ ...common, stations: byId(Object.values(kit)), flow })
  const burgerT = { item_id: BURGER, section_id: BURGERS, order_type_id: EAT }
  const colaT = { item_id: COLA, section_id: DRINKS, order_type_id: EAT }
  const one = cfg([except(null, P1, ['section', DRINKS]), link(P1, E1)])
  assert.deepEqual(itemRoute(burgerT, one), { [P1]: [START], [E1]: [P1] })
  assert.deepEqual(itemRoute(colaT, one), {}, 'drinks are left out')
  // Any entry leaves a dish out: drinks, and every delivery order.
  const two = cfg([except(null, P1, ['section', DRINKS], ['order_type', DEL])])
  assert.deepEqual(itemRoute({ ...burgerT, order_type_id: DEL }, two), {})
  assert.deepEqual(Object.keys(itemRoute(burgerT, two)), [P1])
  // The same entries without Except: only drinks and deliveries.
  assert.deepEqual(Object.keys(itemRoute(colaT, cfg([link(null, P1, ['section', DRINKS], ['order_type', DEL])]))), [P1])
  assert.deepEqual(itemRoute(burgerT, cfg([link(null, P1, ['section', DRINKS], ['order_type', DEL])])), {})

  // A link whose filter names the dish takes it first: wings go to Prep 3 only.
  const named = cfg([except(null, P1, ['section', DRINKS]), link(null, P3, ['section', WINGSEC])])
  assert.deepEqual(Object.keys(itemRoute({ item_id: WINGS, section_id: WINGSEC }, named)), [P3])
  assert.deepEqual(Object.keys(itemRoute(burgerT, named)), [P1])
  // An Except link comes before a link for every dish, which takes what it leaves out.
  const rest = cfg([except(null, P1, ['section', DRINKS]), link(null, P2)])
  assert.deepEqual(Object.keys(itemRoute(burgerT, rest)), [P1])
  assert.deepEqual(Object.keys(itemRoute(colaT, rest)), [P2])
  // Two Except links rank the same: a dish neither leaves out takes both.
  const pair = cfg([except(null, P1, ['section', DRINKS]), except(null, P2, ['section', SIDES])])
  assert.deepEqual(Object.keys(itemRoute(burgerT, pair)).sort(), [P1, P2].sort())
  assert.deepEqual(Object.keys(itemRoute({ item_id: FRIES, section_id: SIDES }, pair)), [P1])
  assert.deepEqual(Object.keys(itemRoute(colaT, pair)), [P2])

  // Ranks: a filter naming the dish < Except < every dish; Except with nothing listed is every dish.
  const exceptLink = except(null, P1, ['section', DRINKS])
  assert.ok(linkRank(link(null, P1, ['order_type', EAT]), burgerT) < linkRank(exceptLink, burgerT))
  assert.ok(linkRank(exceptLink, burgerT) < linkRank(link(null, P1), burgerT))
  assert.equal(linkRank(exceptLink, colaT), Infinity)
  assert.equal(linkRank({ targets: [], exclude: true }, colaT), linkRank(link(null, P1), colaT))
  assert.equal(isExcept({ targets: [], exclude: true }), false)
  assert.equal(isExcept(exceptLink), true)

  // Links out of a Splitter can't be Except either; nor can Except leave out every dish.
  const list = Object.values(kit)
  assert.deepEqual(flowProblems(list, [except(null, P1, ['section', DRINKS]), link(P1, E1)]), [])
  assert.match(flowProblems(list, [{ ...link(null, P1), targets: [{ kind: 'default' }], exclude: true }]).join(), /can't leave out every dish/)
  const box = { id: uuid(), name: 'Wing box', kind: 'balance' }
  assert.match(flowProblems([...list, box], [link(null, box.id), except(box.id, P1, ['section', DRINKS]), link(box.id, P2)]).join(), /remove their filters/)
})

test('a till order through an Except link: the cola never reaches the grill', () => {
  const cfg = { ...common, stations: byId(Object.values(simple)), flow: [except(null, GRILL, ['section', DRINKS]), link(null, BAR, ['section', DRINKS]), link(GRILL, PASS), link(BAR, PASS)] }
  const t = till(cfg)
  const c = openTable(t)
  addAndSend(t, c, [burger(), lineOf('Cola', COLA, DRINKS)])
  assert.deepEqual(t.tickets(simple.GRILL)[0].items.map(i => i.name), ['Burger'])
  assert.deepEqual(t.tickets(simple.BAR)[0].items.map(i => i.name), ['Cola'])
})

test('the brief: preps pass dishes on, two expos, ORB 1 ready once both expos are done', () => {
  const t = till(brief)
  const c = openCounter(t, 41)
  const b = burger(), f = fries(), w = wings(), cola = lineOf('Cola', COLA, DRINKS)
  addAndSend(t, c, [b, f, w, cola])
  const o = t.orders[c]
  assert.equal(o.type, OUT)
  assert.equal(o.type_name, 'Take out')
  assert.equal(o.tent, '14')

  // Prep 1 makes the bun and the fries; Prep 2 has nothing yet.
  const p1 = t.tickets(kit.P1)
  assert.deepEqual(p1[0].items.map(i => [i.name, i.state, i.next]), [['Burger', 'active', [P2]], ['Fries', 'active', [E1]]])
  assert.equal(t.tickets(kit.P2).length, 0)
  assert.equal(t.tickets(kit.P3)[0].items[0].name, 'Wings')
  // Expo 1 sees the order coming (dishes still at Prep 1), and that the wings go to Expo 2.
  const e1 = t.tickets(kit.E1)[0]
  assert.deepEqual(e1.items.map(i => [i.name, i.state, i.where]), [['Burger', 'upcoming', [P1]], ['Fries', 'upcoming', [P1]]])
  assert.deepEqual(e1.elsewhere, [{ station_id: E2, count: 1 }])
  assert.deepEqual(t.tickets(kit.E2)[0].elsewhere, [{ station_id: E1, count: 2 }])
  assert.deepEqual(boardNumbers(t.orders, at(), { boardId: ORB, cfg: brief }).preparing.map(x => x.number), ['41'])

  // Prep 2 can't bump a burger that hasn't left Prep 1.
  const early = t.bump(c, kit.P2)
  assert.equal(early.code, 'upcoming')
  assert.match(early.error, /Still at Prep 1/)

  ok(t.bump(c, kit.P1))
  const p2 = t.tickets(kit.P2)[0].items
  assert.deepEqual(p2.map(i => [i.name, i.state, i.from, i.next]), [['Burger', 'active', [P1], [E1]]])
  assert.deepEqual(t.tickets(kit.E1)[0].items.map(i => [i.name, i.state]), [['Burger', 'upcoming'], ['Fries', 'active']])
  assert.deepEqual(itemWhere(t.orders[c].items[0], brief, at()), [P2])

  ok(t.bump(c, kit.P2))
  assert.deepEqual(t.tickets(kit.E1)[0].items.map(i => i.state), ['active', 'active'])
  ok(t.bump(c, kit.E1))
  assert.equal(t.orders[c].status, 'active', 'the wings are still to come')
  assert.equal(boardState(t.orders[c], ORB, brief, at()).state, 'preparing')
  ok(t.bump(c, kit.P3))
  ok(t.bump(c, kit.E2))
  assert.equal(t.orders[c].status, 'ready')
  assert.deepEqual(boardNumbers(t.orders, at(), { boardId: ORB, cfg: brief }).ready.map(x => x.number), ['41'])
  assert.equal(t.tickets(kit.E1).length, 0)
  assert.deepEqual(readyOrders(t.orders, kit.E1, at()).map(x => x.id), [c])
  ok(t.kitchen(kev('kitchen.collected', { order_id: c })))
  assert.equal(t.orders[c].status, 'collected')
  assert.equal(boardNumbers(t.orders, at(), { boardId: ORB, cfg: brief }).ready.length, 0)
})

test('the expo can bump dishes still at the preps (finishing them there); recall puts them back', () => {
  const t = till(brief)
  const c = openCounter(t, 42)
  const b = burger()
  addAndSend(t, c, [b])
  const r = ok(t.bump(c, kit.E1))
  assert.equal(r.log[0].items, 1)
  assert.equal(t.tickets(kit.P1).length, 0)
  assert.equal(t.orders[c].status, 'ready')
  const set = t.orders[c].bumps[0].set.map(([, n]) => n).sort()
  assert.deepEqual(set, [P1, P2, E1].sort())
  ok(t.kitchen(kev('kitchen.recalled', { order_id: c, station_id: E1 })))
  assert.equal(t.orders[c].status, 'active')
  assert.equal(t.tickets(kit.P1)[0].items[0].state, 'active')

  // A dish done by hand at the expo does the same.
  ok(t.kitchen(kev('kitchen.item_done', { order_id: c, station_id: E1, item_id: b.id, done: true })))
  assert.equal(t.orders[c].status, 'ready')

  // A prep station never finishes dishes for an earlier one, even when it shows them.
  const shows = { ...brief, stations: { ...brief.stations, [P2]: { ...kit.P2, settings: { show_upcoming: true } } } }
  const t2 = till(shows)
  const c2 = openCounter(t2, 43)
  const b2 = burger()
  addAndSend(t2, c2, [b2])
  assert.equal(t2.tickets(shows.stations[P2])[0].items[0].state, 'upcoming')
  assert.equal(t2.bump(c2, shows.stations[P2]).code, 'upcoming')
  assert.equal(t2.kitchen(kev('kitchen.item_done', { order_id: c2, station_id: P2, item_id: b2.id, done: true })).code, 'upcoming')
})

test('bringing back or undoing a dish another station has already done is refused', () => {
  const t = till(brief)
  const c = openCounter(t, 44)
  const b = burger()
  addAndSend(t, c, [b])
  ok(t.bump(c, kit.P1))
  ok(t.bump(c, kit.P2))
  const undo = t.kitchen(kev('kitchen.item_done', { order_id: c, station_id: P1, item_id: b.id, done: false }))
  assert.equal(undo.code, 'moved_on')
  const back = t.kitchen(kev('kitchen.recalled', { order_id: c, station_id: P1 }))
  assert.equal(back.code, 'moved_on')
  assert.match(back.error, /Prep 2/)
  ok(t.kitchen(kev('kitchen.recalled', { order_id: c, station_id: P2 })))
  assert.equal(t.tickets(kit.P2)[0].items[0].state, 'active')
  // Fries and burger bumped together at Prep 1, then the burger moves on: only the fries come back.
  const c2 = openCounter(t, 45)
  const b2 = burger(), f2 = fries()
  addAndSend(t, c2, [b2, f2])
  ok(t.bump(c2, kit.P1))
  ok(t.bump(c2, kit.P2))
  ok(t.kitchen(kev('kitchen.recalled', { order_id: c2, station_id: P1 })))
  assert.deepEqual(t.tickets(kit.P1).find(x => x.order.id === c2).items.filter(i => i.state === 'active').map(i => i.name), ['Fries'])
})

test('remake: from a prep station it goes back there; from the expo it starts again', () => {
  const t = till(brief)
  const c = openCounter(t, 46)
  const b = burger()
  addAndSend(t, c, [b])
  ok(t.bump(c, kit.P1))
  ok(t.bump(c, kit.P2))
  ok(t.bump(c, kit.E1))
  assert.equal(t.orders[c].status, 'ready')
  clock += 60_000
  const rm = ok(t.kitchen(kev('kitchen.remake', { order_id: c, station_id: P2, item_id: b.id, reason: 'Underdone' })))
  assert.equal(rm.log[0].kind, 'remake')
  assert.equal(t.orders[c].status, 'active')
  assert.equal(t.tickets(kit.P1).length, 0, 'the bun stays done')
  const p2 = t.tickets(kit.P2)[0]
  assert.equal(p2.items[0].state, 'active')
  assert.equal(p2.since, at(), 'its timer starts again')
  assert.equal(t.tickets(kit.E1)[0].items[0].state, 'upcoming')
  ok(t.kitchen(kev('kitchen.remake', { order_id: c, station_id: E1, item_id: b.id, reason: 'Dropped' })))
  assert.equal(t.tickets(kit.P1)[0].items[0].state, 'active')
  assert.equal(t.orders[c].items[0].remakes, 2)
})

test('runner: beside the board, between the expo and the board, or for eat in only', () => {
  // Expo 1 to ORB 1 and the runner at once: ready on the board, gone once the runner takes it.
  const both = kitchen([link(E1, ORB), link(E1, RUN)])
  let t = till(both)
  let c = openTable(t)
  addAndSend(t, c, [fries()])
  assert.equal(t.tickets(kit.RUN).length, 0, 'the runner sees orders once the expo is done')
  ok(t.bump(c, kit.P1))
  ok(t.bump(c, kit.E1))
  assert.equal(t.orders[c].status, 'ready')
  assert.equal(t.tickets(kit.RUN)[0].items[0].state, 'active')
  assert.deepEqual(readyOrders(t.orders, kit.RUN, at()).map(x => x.id), [c])
  ok(t.bump(c, kit.RUN))
  assert.equal(t.orders[c].status, 'collected', 'the runner handed it over')

  // Expo 1 > runner > ORB 1: ready once the runner brings it to the counter.
  const chain = kitchen([link(E1, RUN), link(RUN, ORB)])
  t = till(chain)
  c = openCounter(t, 47)
  addAndSend(t, c, [fries()])
  ok(t.bump(c, kit.P1))
  ok(t.bump(c, kit.E1))
  assert.equal(t.orders[c].status, 'active')
  assert.equal(boardState(t.orders[c], ORB, chain, at()).state, 'preparing')
  ok(t.bump(c, kit.RUN))
  assert.equal(t.orders[c].status, 'ready')
  assert.deepEqual(boardNumbers(t.orders, at(), { boardId: ORB, cfg: chain }).ready.map(x => x.number), ['47'])
  ok(t.kitchen(kev('kitchen.collected', { order_id: c })))

  // By order type: eat in to the runner, takeaway to the board.
  const byType = kitchen([link(E1, RUN, ['order_type', EAT]), link(E1, ORB)])
  t = till(byType)
  const table = openTable(t)
  const counter = openCounter(t, 48)
  addAndSend(t, table, [fries()])
  addAndSend(t, counter, [fries()])
  for (const id of [table, counter]) { ok(t.bump(id, kit.P1)); ok(t.bump(id, kit.E1)) }
  assert.deepEqual(t.tickets(kit.RUN).map(x => x.order.id), [table])
  assert.deepEqual(boardNumbers(t.orders, at(), { boardId: ORB, cfg: byType }).ready.map(x => x.number), ['48'])
  ok(t.bump(table, kit.RUN))
  assert.equal(t.orders[table].status, 'collected')
  assert.equal(t.orders[counter].status, 'ready')
})

test('a station taken out of the flow is passed straight through', () => {
  const t = till(brief)
  const c = openCounter(t, 49)
  addAndSend(t, c, [burger()])
  const { [P2]: _gone, ...rest } = brief.stations
  t.cfg = { ...brief, stations: rest, flow: brief.flow.filter(l => l.from !== P2 && l.to !== P2) }
  ok(t.bump(c, kit.P1))
  assert.equal(t.tickets(kit.E1)[0].items[0].state, 'active')
})

test('voids show at the stations that have seen the dish', () => {
  const t = till(brief)
  const c = openCounter(t, 50)
  const b = burger(), f = fries(), w = wings()
  addAndSend(t, c, [b, f, w])
  t.send(ev('line.voided', { line_id: f.id, reason: 'Changed order' }, { check_id: c }))
  t.send(ev('line.voided', { line_id: b.id, reason: 'Changed order' }, { check_id: c }))
  assert.equal(t.tickets(kit.P1)[0].voids, 2)
  assert.equal(t.tickets(kit.E1)[0].voids, 2, 'the expo shows dishes before they arrive')
  assert.equal(t.tickets(kit.P2).length, 0, 'Prep 2 never had the burger')
  ok(t.bump(c, kit.P1))
  assert.equal(t.tickets(kit.P1).length, 0)
})

test('sending dishes makes a kitchen order: meal deal parts split by station, held course waits', () => {
  const t = till(withExpo)
  const c = openTable(t)
  const deal = lineOf('Wing meal', MEAL, FOOD, {
    combo: [
      { item_id: WINGS, section_id: FOOD, name: '8pc Wings', modifiers: [{ label: 'Lemon Pepper', option_id: LEMON, base: true, price: 0 }] },
      { item_id: FRIES, section_id: SIDES, name: 'Fries', modifiers: [{ label: 'Salt', prefix: 'no', price: 0 }] },
    ],
  })
  const cola = lineOf('Cola', COLA, DRINKS)
  const steak = lineOf('Boneless', BONELESS, FOOD, { course_id: MAINS, note: 'extra crispy', allergies: ['Celery'] })
  const k = addAndSend(t, c, [deal, cola, steak], [MAINS])
  const o = k[c]
  assert.equal(o.source, 'till')
  assert.equal(o.table, '5')
  assert.equal(o.number, '12')
  assert.equal(o.type, EAT)
  assert.equal(o.items.length, 3)
  const item = id => o.items.find(i => i.id === id)
  assert.deepEqual(Object.keys(item(deal.id).route).sort(), [GRILL, FRYER, PASS].sort())
  assert.deepEqual(item(deal.id).route[PASS].sort(), [GRILL, FRYER].sort())
  assert.deepEqual(Object.keys(item(cola.id).route).sort(), [BAR, PASS].sort())
  assert.equal(itemState(item(steak.id), simple.GRILL, at(), withExpo), 'held')

  // The grill sees the deal (wings part only) and the held mains.
  const grill = t.tickets(simple.GRILL)
  assert.equal(grill.length, 1)
  const gDeal = grill[0].items.find(i => i.id === deal.id)
  assert.deepEqual(gDeal.parts.map(p => p.name), ['8pc Wings'])
  assert.equal(gDeal.parts[0].mods[0].kind, 'base')
  assert.equal(grill[0].held, 1)
  // The fryer sees the fries part, with "No Salt" as a removal.
  const fryer = t.tickets(simple.FRYER)
  assert.deepEqual(fryer[0].items[0].parts.map(p => p.name), ['Fries'])
  assert.equal(fryer[0].items[0].parts[0].mods[0].kind, 'remove')
  // The pass sees everything, the deal with both parts.
  const pass = t.tickets(simple.PASS)[0]
  assert.equal(pass.items.length, 3)
  assert.equal(pass.items.find(i => i.id === deal.id).parts.length, 2)
})

test('bump at each station, the pass marks it ready, recall brings it back', () => {
  const t = till(withExpo)
  const c = openTable(t)
  const w = lineOf('Wings', WINGS, FOOD)
  const cola = lineOf('Cola', COLA, DRINKS)
  addAndSend(t, c, [w, cola])
  clock += 4 * 60_000
  const g = ok(t.bump(c, simple.GRILL))
  assert.equal(g.log.length, 1)
  assert.equal(g.log[0].kind, 'bump')
  assert.ok(g.log[0].seconds >= 240)
  assert.equal(t.tickets(simple.GRILL).length, 0)
  assert.equal(t.tickets(simple.BAR).length, 1)
  assert.equal(t.orders[c].status, 'active')
  assert.equal(t.bump(c, simple.GRILL).code, 'nothing')
  // The pass has the wings, the cola is still at the bar.
  const pass = t.tickets(simple.PASS)[0]
  assert.equal(pass.items.find(i => i.id === w.id).state, 'active')
  assert.equal(pass.items.find(i => i.id === cola.id).state, 'upcoming')
  ok(t.bump(c, simple.PASS))
  assert.equal(t.orders[c].status, 'ready')
  assert.equal(t.tickets(simple.BAR).length, 0)
  assert.equal(t.tickets(simple.PASS).length, 0)
  // Recall at the pass: active again, the cola back on the bar.
  ok(t.kitchen(kev('kitchen.recalled', { order_id: c, station_id: PASS })))
  assert.equal(t.orders[c].status, 'active')
  assert.equal(t.tickets(simple.BAR).length, 1)
  assert.equal(recentBumps(t.orders, simple.GRILL, at()).length, 1)
})

test('without a pass the order is ready once every station is done; dishes done one by one count as the bump', () => {
  const t = till(noExpo)
  const c = openTable(t)
  const w = lineOf('Wings', WINGS, FOOD)
  const f = lineOf('Fries', FRIES, SIDES)
  addAndSend(t, c, [w, f])
  ok(t.bump(c, simple.GRILL))
  assert.equal(t.orders[c].status, 'active')
  const r = ok(t.kitchen(kev('kitchen.item_done', { order_id: c, station_id: FRYER, item_id: f.id, done: true })))
  assert.equal(r.log.length, 1, 'last dish done counts as a bump')
  assert.equal(t.orders[c].status, 'ready')
  ok(t.kitchen(kev('kitchen.item_done', { order_id: c, station_id: FRYER, item_id: f.id, done: false })))
  assert.equal(t.orders[c].status, 'active')
})

test('firing a held course, adding dishes later, voids and partial voids', () => {
  const t = till(noExpo)
  const c = openTable(t)
  const starter = lineOf('Wings', WINGS, FOOD, { course_id: STARTERS })
  const main = lineOf('Boneless', BONELESS, FOOD, { course_id: MAINS, qty: 3 })
  addAndSend(t, c, [starter, main], [MAINS])
  ok(t.bump(c, simple.GRILL))
  assert.equal(t.orders[c].status, 'active', 'the mains are still to come')
  t.send(ev('course.fired', { course_id: MAINS }, { check_id: c }))
  assert.equal(t.orders[c].status, 'active')
  assert.equal(t.tickets(simple.GRILL)[0].items.filter(i => i.state === 'active').length, 1)

  // Two of the three mains voided: the ticket shows 1 to make and the void.
  const newId = ulid()
  t.send(ev('line.voided', { line_id: main.id, qty: 2, new_line_id: newId, reason: 'Changed order' }, { check_id: c }))
  const o = t.orders[c]
  assert.equal(o.items.find(i => i.id === main.id).qty, 1)
  assert.ok(o.items.find(i => i.id === newId).voided_at)
  assert.equal(t.tickets(simple.GRILL)[0].voids, 1)
  const f = lineOf('Fries', FRIES, SIDES)
  addAndSend(t, c, [f])
  assert.equal(t.orders[c].items.find(i => i.id === f.id).added, true)
  ok(t.bump(c, simple.GRILL))
  assert.equal(t.tickets(simple.GRILL).length, 0)
})

test('everything voided cancels the kitchen order', () => {
  const t = till(withExpo)
  const c = openTable(t)
  const w = lineOf('Wings', WINGS, FOOD)
  addAndSend(t, c, [w])
  t.send(ev('line.voided', { line_id: w.id, reason: 'Wrong table' }, { check_id: c }))
  assert.equal(t.orders[c].status, 'cancelled')
})

test('remake puts a dish back, priority, collected, the all-orders board', () => {
  const t = till(withExpo)
  const id = openCounter(t, 57)
  const w = lineOf('Wings', WINGS, FOOD)
  addAndSend(t, id, [w])
  assert.equal(t.orders[id].number, '57')
  assert.equal(t.orders[id].board, true)
  assert.equal(t.orders[id].type, OUT)
  assert.deepEqual(boardNumbers(t.orders, at()).preparing.map(x => x.number), ['57'])
  const tile = boardNumbers(t.orders, at()).preparing[0]
  assert.equal(tile.tent, '14', 'a board number carries the tent')
  assert.equal(tile.type_name, t.orders[id].type_name)
  ok(t.kitchen(kev('kitchen.priority', { order_id: id, on: true })))
  ok(t.bump(id, simple.GRILL))
  ok(t.bump(id, simple.PASS))
  assert.deepEqual(boardNumbers(t.orders, at()).ready.map(x => x.number), ['57'])
  const rm = ok(t.kitchen(kev('kitchen.remake', { order_id: id, station_id: PASS, item_id: w.id, reason: 'Dropped' })))
  assert.equal(rm.log[0].kind, 'remake')
  assert.equal(t.orders[id].status, 'active')
  assert.equal(t.tickets(simple.GRILL).length, 1)
  ok(t.bump(id, simple.GRILL))
  ok(t.bump(id, simple.PASS))
  ok(t.kitchen(kev('kitchen.collected', { order_id: id })))
  assert.equal(t.orders[id].status, 'collected')
  assert.equal(boardNumbers(t.orders, at()).ready.length, 0)
  assert.equal(t.kitchen(kev('kitchen.collected', { order_id: id })).code, 'not_ready')
  assert.equal(t.bump(id, { id: ORB, kind: 'board' }).code, 'station', 'not a station of this kitchen')
})

test('order ready boards learn each order\'s revenue stream, from the till and online', () => {
  const t = till(withExpo)
  const id = openCounter(t, 61)
  addAndSend(t, id, [lineOf('Wings', WINGS, FOOD)])
  assert.equal(t.orders[id].stream, RC_TAKEAWAY)
  assert.equal(boardNumbers(t.orders, at()).preparing[0].stream, 'Takeaway', 'a board entry names the stream')
  t.send(ev('check.stream_set', { revenue_stream_id: RC_REST }, { check_id: id }))
  assert.equal(t.orders[id].stream_name, 'Restaurant', 'moving the check to another stream moves its kitchen order')
  assert.equal(boardNumbers(t.orders, at()).preparing[0].stream, 'Restaurant')

  const oid = uuid()
  const order = extra => ({
    id: onlineOrderId(oid), order_id: oid, number: 'W20', guest: 'Jo', type: COL, type_name: 'Collection',
    items: [{ id: uuid(), item_id: WINGS, section_id: FOOD, name: 'Wings', qty: 1, options: [] }], ...extra,
  })
  assert.match(kitchenEventProblem(kev('kitchen.order_in', { order: order({ stream: 'nope' }) })), /order\.stream/)
  ok(t.kitchen(kev('kitchen.order_in', { order: order({ stream: RC_TAKEAWAY, stream_name: 'Takeaway' }) })))
  const web = boardNumbers(t.orders, at()).preparing.find(x => x.number === 'W20')
  assert.equal(web.stream, 'Takeaway')
  assert.equal(web.type_name, 'Collection')
})

test('a board has nothing to bump', () => {
  const t = till(brief)
  const c = openCounter(t, 58)
  addAndSend(t, c, [fries()])
  const r = t.bump(c, kit.ORB)
  assert.equal(r.code, 'station')
  assert.match(r.error, /nothing to bump/)
  assert.deepEqual(stationTickets(t.orders, kit.ORB, at(), brief), [])
})

test('online orders: in the kitchen at once, or held until their time; the orders board can cancel', () => {
  const t = till(withExpo)
  const orderId = uuid()
  const now = Date.parse(at())
  const mk = (oid, fire) => kev('kitchen.order_in', { order: {
    id: onlineOrderId(oid), order_id: oid, number: 'W12', guest: 'Sam', type: COL, type_name: 'Collection',
    promised_at: new Date(now + 3600_000).toISOString(), fire_at: fire, note: null, allergy: 'Peanuts',
    items: [{ id: uuid(), item_id: WINGS, section_id: FOOD, name: 'Wings', qty: 2, options: [{ label: 'Lemon Pepper', mode: 'base' }] },
            { id: uuid(), item_id: COLA, section_id: DRINKS, name: 'Cola', qty: 1, options: [] }],
  } })
  ok(t.kitchen(mk(orderId, null)))
  const oid = onlineOrderId(orderId)
  assert.equal(t.orders[oid].source, 'online')
  assert.equal(t.tickets(simple.GRILL).length, 1)
  assert.equal(t.kitchen(mk(orderId, null)).code, 'duplicate')

  const later = uuid()
  const fireAt = new Date(now + 40 * 60_000).toISOString()
  ok(t.kitchen(mk(later, fireAt)))
  assert.equal(t.tickets(simple.GRILL).length, 1, 'the later one waits')
  assert.equal(laterOrders(t.orders, at()).length, 1)
  const then = new Date(now + 41 * 60_000).toISOString()
  assert.equal(stationTickets(t.orders, simple.GRILL, then, withExpo).length, 2, 'and shows once its time comes')

  ok(t.kitchen(kev('kitchen.order_status', { order_id: oid, status: 'ready' })))
  assert.equal(t.orders[oid].status, 'ready')
  assert.equal(t.tickets(simple.BAR).length, 0, 'ready from the orders board finishes every station')
  ok(t.kitchen(kev('kitchen.order_status', { order_id: onlineOrderId(later), status: 'cancelled' })))
  assert.equal(t.orders[onlineOrderId(later)].status, 'cancelled')
  assert.equal(stationTickets(t.orders, simple.GRILL, then, withExpo).length, 0)
})

test('online orders follow the flow by order type', () => {
  const byType = kitchen([link(E1, RUN, ['order_type', EAT]), link(E1, ORB)])
  const t = till(byType)
  const oid = uuid()
  ok(t.kitchen(kev('kitchen.order_in', { order: {
    id: onlineOrderId(oid), order_id: oid, number: 'W13', guest: 'Jo', type: DEL, type_name: 'Delivery',
    items: [{ id: uuid(), item_id: BURGER, section_id: BURGERS, name: 'Burger', qty: 1, options: [] }],
  } })))
  const item = t.orders[onlineOrderId(oid)].items[0]
  assert.deepEqual(routeOrder(item.route), [P1, P2, E1, ORB])
})

test('GloriaFood orders: their own id and source, a table, dishes without menu ids go by the default links', () => {
  const t = till(withExpo)
  const gid = uuid()
  const kid = gloriaFoodOrderId(gid)
  assert.ok(isOrderId(kid))
  ok(t.kitchen(kev('kitchen.order_in', { order: {
    id: kid, order_id: gid, number: '776113', guest: 'Ann', table: '7', type: EAT, type_name: 'Eat in',
    items: [{ id: '0', item_id: null, section_id: null, name: 'Pad Thai', qty: 1, options: [{ label: 'Chicken' }] }],
  } })))
  const o = t.orders[kid]
  assert.equal(o.source, 'gloriafood')
  assert.equal(o.table, '7')
  assert.equal(o.order_id, gid)
  assert.equal(stationTickets(t.orders, simple.GRILL, at(), withExpo).length, 1, 'no dish id: the default links')
  ok(t.kitchen(kev('kitchen.bumped', { order_id: kid, station_id: simple.GRILL.id })))
  ok(t.kitchen(kev('kitchen.order_status', { order_id: kid, status: 'cancelled' })))
  assert.equal(t.orders[kid].status, 'cancelled')
  // A till check id can't pose as a server-made order.
  assert.match(kitchenEventProblem(kev('kitchen.order_in', { order: { id: uuid(), order_id: gid, number: '1', items: [{ id: '0', name: 'X', qty: 1 }] } })), /order\.id/)
})

test('on-order counts: per dish, or summary groups adding up pieces; the expo counts what is coming', () => {
  const t = till(noExpo)
  const c = openTable(t)
  addAndSend(t, c, [
    lineOf('8pc Boneless', BONELESS, FOOD, { qty: 2 }),
    lineOf('Wings', WINGS, FOOD, { modifiers: [{ label: '6 Lemon Pepper Wings', base: true, price: 0 }] }),
  ])
  const plain = onOrderCounts(t.orders, simple.GRILL, at(), noExpo)
  assert.deepEqual(plain.map(x => [x.name, x.count]), [['8pc Boneless', 2], ['Wings', 1]])
  const grouped = { ...simple.GRILL, settings: { summary_groups: [
    { id: 'b', name: 'Boneless', members: [{ kind: 'dish', id: BONELESS, label: '8pc Boneless', qty: 8 }] },
    { id: 'w', name: 'Wings', members: [{ kind: 'option', label: '6 Lemon Pepper Wings', qty: 6 }] },
    { id: 't', name: 'Tenders', members: [] },
  ] } }
  assert.deepEqual(onOrderCounts(t.orders, grouped, at(), noExpo).map(x => [x.name, x.count]), [['Boneless', 16], ['Wings', 6], ['Tenders', 0]])

  const t2 = till(brief)
  const c2 = openCounter(t2, 60)
  addAndSend(t2, c2, [burger(), fries()])
  assert.deepEqual(onOrderCounts(t2.orders, kit.E1, at(), brief).map(x => [x.name, x.count]), [['Burger', 1], ['Fries', 1]])
  assert.deepEqual(onOrderCounts(t2.orders, kit.P2, at(), brief).map(x => x.name), ['Burger'])
})

test('speed figures and ticket colours; prep timers start when the dish arrives', () => {
  const t = till(noExpo)
  for (const mins of [2, 6]) {
    const c = openTable(t)
    addAndSend(t, c, [lineOf('Wings', WINGS, FOOD)])
    clock += mins * 60_000
    ok(t.bump(c, simple.GRILL))
  }
  const s = stationStats(t.orders, simple.GRILL)
  assert.equal(s.done, 2)
  assert.equal(s.on_time_pct, 50, 'target 5 minutes: one of two on time')
  const since = new Date(clock - 7 * 60_000).toISOString()
  assert.equal(ageTone(since, at(), simple.GRILL), 'warn')
  assert.equal(ageTone(new Date(clock - 11 * 60_000).toISOString(), at(), simple.GRILL), 'late')
  assert.equal(clockSince(new Date(clock - 65_000).toISOString(), at()), '1:05')

  const t2 = till(brief)
  const c2 = openCounter(t2, 61)
  addAndSend(t2, c2, [burger()])
  clock += 5 * 60_000
  ok(t2.bump(c2, kit.P1))
  clock += 2 * 60_000
  const r = ok(t2.bump(c2, kit.P2))
  assert.ok(r.log[0].seconds >= 120 && r.log[0].seconds < 180, 'Prep 2 counts from when the bun reached it')
  const e = ok(t2.bump(c2, kit.E1))
  assert.ok(e.log[0].seconds >= 420, 'the expo counts from when the order came in')
})

test('moving dishes and merging checks moves them in the kitchen', () => {
  const t = till(noExpo)
  const a = openTable(t)
  const b = openTable(t)
  const w = lineOf('Wings', WINGS, FOOD)
  const f = lineOf('Fries', FRIES, SIDES)
  addAndSend(t, a, [w, f])
  t.send(ev('lines.moved', { to_check_id: b, line_ids: [f.id] }, { check_id: a }))
  assert.deepEqual(t.orders[a].items.map(i => i.id), [w.id])
  assert.deepEqual(t.orders[b].items.map(i => i.id), [f.id])
  t.send(ev('check.merged', { into_check_id: b }, { check_id: a }))
  assert.equal(t.orders[a].status, 'merged')
  assert.equal(t.orders[b].items.length, 2)
})

function memoryStore(kitchenCfg) {
  const s = { events: new Map(), rejections: new Map(), checks: new Map(), orders: new Map(), log: [], state: { last_seq: 0, numbers: {}, day: null }, days: [] }
  let queue = Promise.resolve()
  return {
    data: s,
    run: (_v, fn) => (queue = queue.then(fn, fn)),
    findEvent: id => s.events.get(id) || null,
    findRejection: id => s.rejections.get(id) || null,
    context: () => ({ staffById, print: { routes: [] }, settings: {}, timezone: 'Europe/London', kitchen: kitchenCfg }),
    venueState: () => ({ ...s.state }),
    openDay: ({ business_date }) => { const d = { id: uuid(), business_date }; s.days.push(d); s.state.day = d; return d },
    loadChecks: ids => Object.fromEntries(ids.filter(id => s.checks.has(id)).map(id => [id, s.checks.get(id)])),
    openCheckCount: () => 0,
    saveEvent: e => { s.events.set(e.id, e) },
    saveChecks: changed => { for (const [id, c] of Object.entries(changed)) s.checks.set(id, c) },
    saveJobs: () => {},
    saveRejection: (e, error, code) => { s.rejections.set(e.id, { error, code }) },
    saveVenueState: v => { Object.assign(s.state, v) },
    closeDay: () => {},
    loadKitchenOrders: ids => Object.fromEntries(ids.filter(id => s.orders.has(id)).map(id => [id, s.orders.get(id)])),
    saveKitchenOrders: changed => { for (const [id, o] of Object.entries(changed)) s.orders.set(id, o) },
    saveKitchenLog: rows => { s.log.push(...rows) },
  }
}

test('sequencer: till events build the kitchen, kitchen events need no staff or trading day, refused when no stations', async () => {
  const store = memoryStore(withExpo)
  const seq = createSequencer(store)
  const missing = await seq.submit(kev('kitchen.bumped', { order_id: ulid(), station_id: GRILL }))
  assert.equal(missing.code, 'missing')
  assert.equal(store.data.days.length, 0, 'a kitchen event doesn\'t open a trading day')

  const c = ulid()
  await seq.submit(ev('check.opened', { mode: 'table', table_id: TABLE5 }, { check_id: c }))
  const l = lineOf('Wings', WINGS, FOOD)
  await seq.submit(ev('line.added', { line: l }, { check_id: c }))
  const sent = await seq.submit(ev('lines.sent', { send_id: ulid(), line_ids: [l.id] }, { check_id: c }))
  assert.ok(sent.kitchen[c])
  assert.equal(store.data.orders.get(c).items.length, 1)
  const b = await seq.submit(kev('kitchen.bumped', { order_id: c, station_id: GRILL }))
  assert.ok(b.ok, b.error)
  assert.equal(store.data.log.length, 1)
  const again = await seq.submit(kev('kitchen.bumped', { order_id: c, station_id: GRILL }))
  assert.equal(again.code, 'nothing')

  const off = createSequencer(memoryStore({ ...withExpo, enabled: false }))
  const r = await off.submit(kev('kitchen.bumped', { order_id: c, station_id: GRILL }))
  assert.equal(r.code, 'kitchen_off')
})

test('combos: each station shows the combo name with its own picks; a typed-in pick goes with the combo', () => {
  const t = till(noExpo)
  const c = openTable(t)
  // The combo sits in Drinks, so a typed-in choice (no dish) goes to the bar with it.
  const meal = lineOf('Burger meal', MEAL, DRINKS, {
    combo: [
      { step: 'Main', item_id: BURGER, section_id: FOOD, name: 'Burger', modifiers: [{ label: 'Cheese', price: 100, depth: 0 }], upcharge: 0 },
      { step: 'Side', item_id: FRIES, section_id: SIDES, name: 'Fries', modifiers: [], upcharge: 0 },
      { step: 'Drink', item_id: COLA, section_id: DRINKS, name: 'Cola', modifiers: [], upcharge: 0 },
      { step: 'Toy', item_id: null, section_id: null, name: 'Surprise toy', kitchen_name: 'TOY', modifiers: [], upcharge: 0, custom: true },
    ],
  })
  addAndSend(t, c, [meal])
  const names = st => t.tickets(st).flatMap(tk => tk.items.map(i => [i.name, i.parts.map(p => p.name)]))
  assert.deepEqual(names(simple.GRILL), [['Burger meal', ['Burger']]])
  assert.deepEqual(names(simple.FRYER), [['Burger meal', ['Fries']]])
  assert.deepEqual(names(simple.BAR), [['Burger meal', ['Cola', 'TOY']]])
  assert.equal(t.tickets(simple.GRILL)[0].items[0].parts[0].mods[0].text, 'Cheese')
})

test('combos from online orders: picks go to their own stations', () => {
  const t = till(noExpo)
  const orderId = uuid()
  ok(t.kitchen(kev('kitchen.order_in', { order: {
    id: onlineOrderId(orderId), order_id: orderId, number: 'W7', guest: 'Sam', type: COL, type_name: 'Collection',
    promised_at: null, fire_at: null, note: null, allergy: null,
    items: [{ id: uuid(), item_id: MEAL, section_id: DRINKS, name: 'Burger meal', qty: 1, options: [], parts: [
      { name: 'Burger', item_id: BURGER, section_id: FOOD, options: [{ label: 'Bacon', mode: 'extra' }] },
      { name: 'Fries', item_id: FRIES, section_id: SIDES, options: [] },
      { name: 'Ketchup pot', item_id: null, section_id: null, options: [] },
    ] }],
  } })))
  const parts = st => t.tickets(st).flatMap(tk => tk.items.flatMap(i => i.parts.map(p => p.name)))
  assert.deepEqual(parts(simple.GRILL), ['Burger'])
  assert.deepEqual(parts(simple.FRYER), ['Fries'])
  assert.deepEqual(parts(simple.BAR), ['Ketchup pot'])
  assert.equal(t.tickets(simple.GRILL)[0].items[0].parts[0].mods[0].text, 'Bacon')
  // A bad part is refused.
  const bad = kitchenEventProblem(kev('kitchen.order_in', { order: {
    id: onlineOrderId(uuid()), order_id: uuid(), number: '1', items: [{ id: 'x', name: 'Meal', qty: 1, parts: [{ name: '' }] }],
  } }))
  assert.match(bad, /parts/)
})

// ── Splitters (migration 183) ──────────────────────────────
// Wings go through a Splitter shared by two wingmen; everything else on
// the ticket goes to the fryer. Pieces: "10 Wings" counts 10, "8 Wings" 8,
// Boneless (the dish) 6 each.
const W1 = uuid(), W2 = uuid(), FRY2 = uuid(), PASS2 = uuid(), BOX = uuid(), ORB2 = uuid()
const wingKit = {
  W1: { id: W1, name: 'Wingman 1', kind: 'prep', settings: {} },
  W2: { id: W2, name: 'Wingman 2', kind: 'prep', settings: {} },
  FRY2: { id: FRY2, name: 'Fryer', kind: 'prep', settings: {} },
  PASS2: { id: PASS2, name: 'Pass', kind: 'expo', settings: {} },
  BOX: { id: BOX, name: 'Wings', kind: 'balance', settings: { pieces: [
    { kind: 'option', label: '10 Wings', qty: 10 }, { kind: 'option', label: '8 Wings', qty: 8 }, { kind: 'dish', id: BONELESS, qty: 6 },
  ] } },
}
const wingFlow = [
  link(null, BOX, ['section', WINGSEC]), link(null, FRY2),
  link(BOX, W1), link(BOX, W2), link(W1, PASS2), link(W2, PASS2), link(FRY2, PASS2),
]
const wingLine = (n, extra = {}) => lineOf('Wings', WINGS, WINGSEC, { modifiers: [{ label: n + ' Wings', base: true, price: 0 }], ...extra })

/**
 * A till whose kitchen config carries the open orders and the box's last
 * pick, as the sequencer gives it (`balance` adds to it, e.g. recent orders).
 */
function balancedTill(box = {}, balance = {}) {
  const last = {}
  const kit = { ...wingKit, BOX: { ...wingKit.BOX, settings: { ...wingKit.BOX.settings, ...box } } }
  const base = { ...common, stations: byId(Object.values(kit)), flow: wingFlow }
  const t = till(base)
  Object.defineProperty(t, 'cfg', { get() { return { ...base, balance: { open: t.orders, last, picks: last, ...balance } } } })
  return t
}
const wayOf = (k, checkId, lineId) => Object.keys(k[checkId].items.find(i => i.id === lineId).route).sort()

test('balance: a box\'s way keeps both stations until it is decided', () => {
  const cfg = { ...common, stations: byId(Object.values(wingKit)), flow: wingFlow }
  const full = itemRoute({ item_id: WINGS, section_id: WINGSEC }, cfg)
  assert.deepEqual(Object.keys(full).sort(), [BOX, W1, W2, PASS2].sort(), 'Check a dish shows both wingmen')
  const one = resolveBalances(full, cfg, () => W2)
  assert.deepEqual(one, { [W2]: [START], [PASS2]: [W2] }, 'the box drops out, the other wingman too')
  assert.deepEqual(Object.keys(itemRoute({ item_id: FRIES, section_id: SIDES }, cfg)).sort(), [FRY2, PASS2].sort(), 'other dishes don\'t go near it')
  assert.deepEqual(resolveBalances(full, cfg, () => null), {}, 'nothing to share with: nowhere')
})

test('balance: each ticket goes to the wingman with the fewest pieces to cook, taking turns on a tie', () => {
  const t = balancedTill()
  const c1 = openTable(t)
  const w10 = wingLine(10), f1 = fries()
  let k = addAndSend(t, c1, [w10, f1])
  assert.deepEqual(wayOf(k, c1, w10.id), [W1, PASS2].sort(), 'both empty: the first')
  assert.deepEqual(wayOf(k, c1, f1.id), [FRY2, PASS2].sort(), 'the fries go to the fryer')
  assert.equal(t.cfg.balance.last[BOX], W1, 'the pick is kept')

  const c2 = openTable(t)
  const w8 = wingLine(8)
  k = addAndSend(t, c2, [w8])
  assert.deepEqual(wayOf(k, c2, w8.id), [W2, PASS2].sort(), '10 pieces at Wingman 1: Wingman 2')

  const c3 = openTable(t)
  const a = wingLine(10), b = lineOf('Boneless', BONELESS, WINGSEC)
  k = addAndSend(t, c3, [a, b])
  assert.deepEqual(wayOf(k, c3, a.id), [W2, PASS2].sort(), '8 is fewer than 10')
  assert.deepEqual(wayOf(k, c3, b.id), [W2, PASS2].sort(), 'a ticket\'s wings stay together')
  assert.equal(stationLoad(t.orders, W2, wingKit.BOX.settings.pieces, t.cfg, at()), 8 + 10 + 6)

  ok(t.bump(c1, wingKit.W1))
  assert.equal(stationLoad(t.orders, W1, wingKit.BOX.settings.pieces, t.cfg, at()), 0, 'bumped: nothing left at Wingman 1')
  const c4 = openTable(t)
  const w6 = wingLine(6)
  k = addAndSend(t, c4, [w6])
  assert.deepEqual(wayOf(k, c4, w6.id), [W1, PASS2].sort(), 'Wingman 1 is free now')
  assert.equal(stationLoad(t.orders, W1, wingKit.BOX.settings.pieces, t.cfg, at()), 1, 'a dish no piece names counts its quantity')

  // Both clear: take turns after the last pick (Wingman 1).
  ok(t.bump(c4, wingKit.W1))
  ok(t.bump(c2, wingKit.W2))
  ok(t.bump(c3, wingKit.W2))
  const c5 = openTable(t)
  const w5 = wingLine(10)
  k = addAndSend(t, c5, [w5])
  assert.deepEqual(wayOf(k, c5, w5.id), [W2, PASS2].sort(), 'a tie goes to the next one')
  assert.equal(t.tickets(wingKit.W1).filter(x => x.order.id === c5).length, 0, 'not on the other wingman\'s screen')
  assert.equal(t.tickets(wingKit.W2).filter(x => x.order.id === c5).length, 1)
})

test('balance: a held course is decided when it is fired; online orders as they come in', () => {
  const t = balancedTill()
  const c1 = openTable(t)
  const busy = wingLine(10)
  addAndSend(t, c1, [busy])          // Wingman 1 has 10
  const c2 = openTable(t)
  const later = wingLine(8, { course_id: MAINS })
  let k = addAndSend(t, c2, [later], [MAINS])
  assert.ok(k[c2].items[0].route[BOX], 'held: still shared')
  ok(t.bump(c1, wingKit.W1))         // Wingman 1 clears before the course is fired
  const c3 = openTable(t)
  const w = wingLine(8)
  addAndSend(t, c3, [w])             // goes to Wingman 2 (turns), 8 there now
  k = t.send(ev('course.fired', { course_id: MAINS }, { check_id: c2 }))
  assert.deepEqual(Object.keys(k[c2].items[0].route).sort(), [W1, PASS2].sort(), 'fired: the wingman free now')

  const r = ok(t.kitchen(kev('kitchen.order_in', { order: {
    id: onlineOrderId(uuid()), order_id: uuid(), number: '41', type: OUT,
    items: [{ id: 'a', item_id: WINGS, section_id: WINGSEC, name: 'Wings', qty: 1, options: [{ label: '10 Wings', mode: 'base' }] },
      { id: 'b', item_id: FRIES, section_id: SIDES, name: 'Fries', qty: 1 }],
  } })))
  const o = Object.values(r.orders)[0]
  assert.equal(Object.keys(o.items[0].route).length, 2, 'an online order is decided as it comes in')
  assert.ok(!o.items[0].route[BOX])
  assert.ok(o.items[1].route[FRY2])
})

test('balance: a big ticket stays on one station unless the box shares big tickets', () => {
  // Keep together (the default): 28 pieces all on one wingman.
  const t = balancedTill()
  const c1 = openTable(t)
  const a = wingLine(10), b = wingLine(10), c = wingLine(8)
  let k = addAndSend(t, c1, [a, b, c])
  assert.deepEqual([a, b, c].map(l => wayOf(k, c1, l.id)), [[W1, PASS2].sort(), [W1, PASS2].sort(), [W1, PASS2].sort()], 'one ticket, one wingman')

  // Share above 20: 20 pieces stay together, 26 are shared, biggest first,
  // each to the wingman with fewer pieces counting what this ticket put there.
  const s = balancedTill({ split_above: 20 })
  const d1 = openTable(s)
  const x = wingLine(10), y = wingLine(10)
  k = addAndSend(s, d1, [x, y])
  assert.deepEqual([x, y].map(l => wayOf(k, d1, l.id)), [[W1, PASS2].sort(), [W1, PASS2].sort()], '20 is not more than 20: together')
  const d2 = openTable(s)
  const p = wingLine(10), q = wingLine(10), r = lineOf('Boneless', BONELESS, WINGSEC), f = fries()
  k = addAndSend(s, d2, [r, p, q, f])
  assert.deepEqual(wayOf(k, d2, p.id), [W2, PASS2].sort(), 'first 10 to the empty wingman')
  assert.deepEqual(wayOf(k, d2, q.id), [W2, PASS2].sort(), 'next 10: 10 there is still fewer than 20')
  assert.deepEqual(wayOf(k, d2, r.id), [W1, PASS2].sort(), 'the 6 boneless: level at 20, so the next in turn')
  assert.deepEqual(wayOf(k, d2, f.id), [FRY2, PASS2].sort(), 'the fries still go to the fryer')
  assert.equal(s.cfg.balance.last[BOX], W1, 'the last pick is kept')
  assert.equal(stationLoad(s.orders, W1, wingKit.BOX.settings.pieces, s.cfg, at()), 26)
  assert.equal(stationLoad(s.orders, W2, wingKit.BOX.settings.pieces, s.cfg, at()), 20)
  assert.equal(s.tickets(wingKit.W1).filter(tk => tk.order.id === d2).length, 1, 'the ticket shows on both wingmen')
  assert.equal(s.tickets(wingKit.W2).filter(tk => tk.order.id === d2).length, 1)

  // One line is never split, however big.
  const u = balancedTill({ split_above: 10 })
  const e1 = openTable(u)
  const big = wingLine(10, { qty: 3 })
  k = addAndSend(u, e1, [big])
  assert.deepEqual(wayOf(k, e1, big.id), [W1, PASS2].sort(), '3 x 10 wings stay on one wingman')

  // Level: ties take turns as the ticket is shared.
  const e2 = openTable(u)
  const m = wingLine(10), n = wingLine(8), o = wingLine(6)
  ok(u.bump(e1, wingKit.W1))
  k = addAndSend(u, e2, [o, n, m])
  assert.deepEqual(wayOf(k, e2, m.id), [W2, PASS2].sort(), 'both empty: the one after the last pick')
  assert.deepEqual(wayOf(k, e2, n.id), [W1, PASS2].sort())
  assert.deepEqual(wayOf(k, e2, o.id), [W1, PASS2].sort(), '8 at Wingman 1 is fewer than 10')
})

test('balance: a shared big ticket splits a meal deal by its parts, and online orders too', () => {
  const t = balancedTill({ split_above: 10 })
  const c = openTable(t)
  const meal = lineOf('Wing feast', MEAL, WINGSEC, {
    combo: [
      { step: 'Wings', item_id: WINGS, section_id: WINGSEC, name: 'Wings', modifiers: [{ label: '10 Wings', base: true, price: 0 }], upcharge: 0 },
      { step: 'More wings', item_id: WINGS, section_id: WINGSEC, name: 'Wings', modifiers: [{ label: '8 Wings', base: true, price: 0 }], upcharge: 0 },
      { step: 'Side', item_id: FRIES, section_id: SIDES, name: 'Fries', modifiers: [], upcharge: 0 },
    ],
  })
  const k = addAndSend(t, c, [meal])
  const item = k[c].items[0]
  assert.deepEqual(Object.keys(item.parts[0].route).sort(), [W1, PASS2].sort(), 'the 10 to one wingman')
  assert.deepEqual(Object.keys(item.parts[1].route).sort(), [W2, PASS2].sort(), 'the 8 to the other')
  assert.deepEqual(Object.keys(item.parts[2].route).sort(), [FRY2, PASS2].sort())
  assert.deepEqual(Object.keys(item.route).sort(), [W1, W2, FRY2, PASS2].sort(), 'the dish goes everywhere its parts go')
  assert.deepEqual(t.tickets(wingKit.W1).flatMap(tk => tk.items.flatMap(i => i.parts.map(pt => pt.mods[0].text))), ['10 Wings'])
  assert.deepEqual(t.tickets(wingKit.W2).flatMap(tk => tk.items.flatMap(i => i.parts.map(pt => pt.mods[0].text))), ['8 Wings'])

  const r = ok(t.kitchen(kev('kitchen.order_in', { order: {
    id: onlineOrderId(uuid()), order_id: uuid(), number: '42', type: OUT,
    items: [{ id: 'a', item_id: WINGS, section_id: WINGSEC, name: 'Wings', qty: 1, options: [{ label: '10 Wings', mode: 'base' }] },
      { id: 'b', item_id: WINGS, section_id: WINGSEC, name: 'Wings', qty: 1, options: [{ label: '8 Wings', mode: 'base' }] }],
  } })))
  const o = Object.values(r.orders)[0]
  // Wingman 1 has 10, Wingman 2 has 8: the 10 goes to Wingman 2 (18), then the 8 to Wingman 1 (18).
  assert.ok(o.items[0].route[W2] && !o.items[0].route[W1])
  assert.ok(o.items[1].route[W1] && !o.items[1].route[W2])
})

// Past tickets a station bumped: [reached, bumped] in seconds before now and
// how many pieces ("N Wings" options), as kitchen orders carry them.
function pastBumps(stationId, tickets, extra = {}) {
  const now = clock
  return Object.fromEntries(tickets.map(([reached, bumped, n]) => {
    const id = 'past-' + uuid()
    const item = { id: id + '-i', item_id: WINGS, name: 'Wings', qty: 1, mods: [{ text: n + ' Wings', label: n + ' Wings', kind: 'base', depth: 0 }], route: { [stationId]: [START] }, done: {} }
    const bump = { id: ulid(), station_id: stationId, kind: 'prep', at: new Date(now - bumped * 1000).toISOString(),
      started_at: new Date(now - reached * 1000).toISOString(), set: [[item.id, stationId]], items: 1, recalled_at: null, ...extra }
    return [id, { id, source: 'till', status: 'collected', created_at: bump.started_at, items: [item], bumps: [bump] }]
  }))
}
const PIECES = wingKit.BOX.settings.pieces

test('pace: seconds a piece over a station\'s last bumps, not counting time spent waiting behind other tickets', () => {
  // Reached 400 s ago, bumped 340 s ago (60 s); the next reached 390 s ago
  // but waited behind it, bumped 300 s ago (40 s of work): 100 s for 20 pieces.
  const orders = pastBumps(W1, [[400, 340, 10], [390, 300, 10]])
  assert.equal(stationPace(orders, W1, PIECES, null, at()), 5)
  assert.equal(stationPace(pastBumps(W1, [[400, 340, 10]]), W1, PIECES, null, at()), null, 'one bump: not enough to go on')
  assert.equal(stationPace(orders, W2, PIECES, null, at()), null, 'another station\'s bumps don\'t count')
  // A recalled bump doesn't count; a bump of dishes not named counts their quantity.
  const recalled = { ...orders, ...pastBumps(W1, [[200, 100, 10]], { recalled_at: at() }) }
  assert.equal(stationPace(recalled, W1, PIECES, null, at()), 5)
  assert.equal(stationPace(orders, W1, [], null, at()), 50, 'no pieces list: each dish counts its quantity (1)')
  // Older than the window: left out, but still the bump before the first one
  // in it. The second ticket reached 1900 s ago, behind one bumped 1860 s ago:
  // it counts 70 s (1860 - 1790), not 110 s; the last counts 40 s.
  const old = PACE_MINUTES * 60
  const mixed = pastBumps(W1, [[old + 160, old + 60, 10], [old + 100, old - 10, 10], [100, 60, 10]])
  assert.equal(stationPace(mixed, W1, PIECES, null, at()), 5.5)
  // Only the last PACE_TICKETS.
  const many = pastBumps(W1, Array.from({ length: PACE_TICKETS + 4 }, (_, k) => {
    const end = 1000 - k * 50
    return [end + (k < 4 ? 500 : 20), end, 10]
  }))
  assert.equal(stationPace(many, W1, PIECES, null, at()), 2, 'the four slow old ones are past the last eight')
  // Never under a second a piece.
  assert.equal(stationPace(pastBumps(W1, [[10, 10, 10], [9, 9, 10]]), W1, PIECES, null, at()), 1)
})

/** Where four tickets of 10 wings go, one after another: ['W1' | 'W2']. */
function fourTickets(t, n = 4) {
  const went = []
  for (let k = 0; k < n; k++) {
    const c = openTable(t)
    const w = wingLine(10)
    went.push(wayOf(addAndSend(t, c, [w]), c, w.id).includes(W1) ? 'W1' : 'W2')
  }
  return went
}
// Wingman 1 has been doing 10 wings a minute, Wingman 2 a ticket every three minutes.
const fastAndSlow = () => ({ ...pastBumps(W1, [[900, 840, 10], [700, 640, 10]]), ...pastBumps(W2, [[900, 720, 10], [700, 520, 10]]) })

test('balance, Smart: tickets go where they should be done soonest, so a station falling behind gets fewer', () => {
  const recent = fastAndSlow()
  assert.equal(stationPace(recent, W1, PIECES, null, at()), 6)
  assert.equal(stationPace(recent, W2, PIECES, null, at()), 18)
  // Empty: 10 x 6 beats 10 x 18; 20 x 6 still does; 30 x 6 = 10 x 18, a tie
  // (turns); then 30 x 6 beats 20 x 18.
  assert.deepEqual(fourTickets(balancedTill({ share_mode: 'speed' }, { recent })), ['W1', 'W1', 'W2', 'W1'],
    'three of four to the faster wingman (by pieces alone: turn about)')
  // Without any pace to go on it shares by pieces, as before.
  assert.deepEqual(fourTickets(balancedTill({ share_mode: 'speed' })), ['W1', 'W2', 'W1', 'W2'])
  // One station's pace unknown: it counts as fast as the others' average.
  assert.deepEqual(fourTickets(balancedTill({ share_mode: 'speed' }, { recent: pastBumps(W2, [[900, 720, 10], [700, 520, 10]]) })), ['W1', 'W2', 'W1', 'W2'])
  // Fewest pieces (the default) ignores the pace.
  assert.deepEqual(fourTickets(balancedTill({}, { recent })), ['W1', 'W2', 'W1', 'W2'])
})

test('balance, Smart: a big ticket shared by speed', () => {
  const t = balancedTill({ share_mode: 'speed', split_above: 10 }, { recent: fastAndSlow() })
  const c = openTable(t)
  const a = wingLine(10), b = wingLine(10), d = wingLine(10)
  const k = addAndSend(t, c, [a, b, d])
  // 10 x 6 < 10 x 18; 20 x 6 < 10 x 18; 30 x 6 = 10 x 18 (a tie: the next after Wingman 1).
  assert.deepEqual([a, b, d].map(l => wayOf(k, c, l.id).includes(W1) ? 'W1' : 'W2'), ['W1', 'W1', 'W2'])
})

test('balance, busy order type: from a set count of waiting orders of a type, it goes to its own station', () => {
  const t = balancedTill({ rush_type_id: DEL, rush_count: 2, rush_station_id: W1 })
  const side = c => wayOf(t.orders, c, t.orders[c].items.at(-1).id).includes(W1) ? 'W1' : 'W2'
  const send = (type, n) => { const c = openTable(t, { order_type_id: type }); addAndSend(t, c, [wingLine(n)]); return c }
  const d1 = send(DEL, 10)
  assert.equal(side(d1), 'W1', 'one delivery waiting: shared as usual (both empty: the first)')
  // More wings on the same delivery: still one delivery waiting, so by pieces.
  addAndSend(t, d1, [wingLine(10)])
  assert.equal(side(d1), 'W2', 'the same order isn\'t counted twice')
  const d2 = send(DEL, 8)
  assert.equal(side(d2), 'W1', 'the second delivery: busy, so Wingman 1 (by pieces it would be Wingman 2)')
  assert.equal(typeWaiting(t.orders, DEL, [W1, W2], t.cfg, at()), 2)
  const e1 = send(EAT, 10)
  assert.equal(side(e1), 'W2', 'eat in goes to the other wingman')
  const e2 = send(EAT, 10)
  assert.equal(side(e2), 'W2', 'even when Wingman 2 has more to cook (30 against 18)')
  // An online delivery while it's busy: Wingman 1; an online take out: the other.
  const online = (type, label) => ok(t.kitchen(kev('kitchen.order_in', { order: {
    id: onlineOrderId(uuid()), order_id: uuid(), number: label, type,
    items: [{ id: 'a', item_id: WINGS, section_id: WINGSEC, name: 'Wings', qty: 1, options: [{ label: '8 Wings', mode: 'base' }] }],
  } }))).orders
  const od = Object.values(online(DEL, '61'))[0]
  assert.ok(od.items[0].route[W1] && !od.items[0].route[W2])
  const oo = Object.values(online(OUT, '62'))[0]
  assert.ok(oo.items[0].route[W2] && !oo.items[0].route[W1])
  // The deliveries leave the wingmen: no longer busy, back to sharing by pieces.
  for (const c of [d1, d2]) ok(t.bump(c, wingKit.W1))
  ok(t.bump(d1, wingKit.W2))
  ok(t.kitchen(kev('kitchen.bumped', { order_id: od.id, station_id: W1 })))
  assert.equal(typeWaiting(t.orders, DEL, [W1, W2], t.cfg, at()), 0, 'done at the wingmen: not waiting')
  const e3 = send(EAT, 10)
  assert.equal(side(e3), 'W1', 'not busy: eat in may go to Wingman 1 again (0 against 28)')
  const d3 = send(DEL, 6)
  assert.equal(side(d3), 'W1', 'one delivery: by pieces (10 against 28)')

  // The station named isn't one the box links to: the rule never applies.
  const x = balancedTill({ rush_type_id: DEL, rush_count: 1, rush_station_id: FRY2 })
  const xc = openTable(x, { order_type_id: DEL }); addAndSend(x, xc, [wingLine(10)])
  const xd = openTable(x, { order_type_id: DEL }); addAndSend(x, xd, [wingLine(10)])
  assert.ok(x.orders[xd].items[0].route[W2], 'shared as usual')
  const warn = flowWarnings(Object.values({ ...wingKit, BOX: { ...wingKit.BOX, settings: { rush_type_id: DEL, rush_station_id: FRY2 } } }), wingFlow)
  assert.ok(warn.some(w => /Wings sends busy orders to Fryer but doesn't link to it/.test(w)), warn.join('; '))
  assert.ok(!flowWarnings(Object.values({ ...wingKit, BOX: { ...wingKit.BOX, settings: { rush_type_id: DEL, rush_station_id: W1 } } }), wingFlow).length)
})

test('sequencer: a Smart Splitter reads the orders bumped lately; one by pieces doesn\'t', async () => {
  for (const mode of ['speed', 'pieces']) {
    const kitchen = { ...common, stations: byId(Object.values({ ...wingKit, BOX: { ...wingKit.BOX, settings: { ...wingKit.BOX.settings, share_mode: mode } } })), flow: wingFlow }
    const store = memoryStore(kitchen)
    const asked = []
    Object.assign(store, {
      loadOpenKitchenOrders: () => Object.fromEntries(store.data.orders),
      loadRecentKitchenOrders: minutes => { asked.push(minutes); return Object.fromEntries(store.data.orders) },
      loadBalanceTurns: () => ({}),
      saveBalanceTurns: () => {},
    })
    const seq = createSequencer(store)
    const c = ulid()
    await seq.submit(ev('check.opened', { mode: 'table', table_id: TABLE5 }, { check_id: c }))
    const l = wingLine(10)
    await seq.submit(ev('line.added', { line: l }, { check_id: c }))
    const r = await seq.submit(ev('lines.sent', { send_id: ulid(), line_ids: [l.id] }, { check_id: c }))
    assert.ok(r.ok, r.error)
    assert.deepEqual(asked, mode === 'speed' ? [PACE_MINUTES * 2] : [], mode)
  }
})

test('balance: flow checks and nothing to bump', () => {
  const st = Object.values(wingKit)
  assert.deepEqual(flowProblems(st, wingFlow), [])
  assert.match(flowProblems([...st, { id: ORB2, name: 'ORB', kind: 'board' }], [...wingFlow, link(BOX, ORB2)])[0], /link it to prep stations/)
  assert.match(flowProblems(st, [...wingFlow.filter(l => l.from !== BOX || l.to !== W2), link(BOX, W2, ['item', WINGS])])[0], /remove their filters/)
  assert.ok(flowWarnings(st, wingFlow.filter(l => !(l.from === BOX && l.to === W2))).some(w => /only one station to share with/.test(w)))
  const t = balancedTill()
  const c1 = openTable(t)
  addAndSend(t, c1, [wingLine(10)])
  const r = t.kitchen(kev('kitchen.bumped', { order_id: c1, station_id: BOX }))
  assert.equal(r.ok, false)
  assert.match(r.error, /Splitter has nothing to bump/)
  assert.deepEqual(stationTickets(t.orders, wingKit.BOX, at(), t.cfg), [])
})

// ── Sleepers (migration 200) ───────────────────────────────────

const SLEEP = uuid()
const sleepKit = {
  ...simple,
  SLEEP: { id: SLEEP, name: 'Delivery wait', kind: 'sleeper', settings: { delay_mins: 10 } },
}
// Delivery dishes wait 10 minutes before the grill; everything else goes straight there.
const sleepFlow = [link(null, GRILL), link(null, SLEEP, ['order_type', DEL]), link(SLEEP, GRILL), link(GRILL, PASS)]
const sleepCfg = () => ({ ...common, stations: byId(Object.values(sleepKit)), flow: sleepFlow })

test('sleeper: holds delivery dishes for its time, then they reach the grill by themselves', () => {
  const t = till(sleepCfg())
  const del = openTable(t, { order_type_id: DEL })
  const eat = openTable(t)
  const db = burger(), eb = burger()
  addAndSend(t, del, [db])
  const sentAt = at()
  addAndSend(t, eat, [eb])
  assert.deepEqual(Object.keys(t.orders[del].items[0].route).sort(), [SLEEP, GRILL, PASS].sort())
  assert.deepEqual(t.orders[del].items[0].route[GRILL], [SLEEP])
  // The grill sees only the eat in order; the delivery one sleeps.
  assert.deepEqual(t.tickets(simple.GRILL).map(tk => tk.order.id), [eat])
  assert.equal(itemState(t.orders[del].items[0], sleepKit.SLEEP, at(), t.cfg), 'sleeping')
  assert.deepEqual(itemWhere(t.orders[del].items[0], t.cfg, at()), [SLEEP])
  const wake = new Date(Date.parse(sentAt) + 10 * 60_000).toISOString()
  // The pass shows it coming, asleep until its time, with its clock from then.
  const pass = t.tickets(simple.PASS).find(tk => tk.order.id === del)
  assert.equal(pass.sleeping_until, wake)
  assert.deepEqual(pass.items[0].sleeps, [{ station_id: SLEEP, until: wake }])
  assert.deepEqual(pass.items[0].where, [])
  assert.equal(pass.since, wake)
  // The grill can't bump it yet.
  const early = t.bump(del, simple.GRILL)
  assert.equal(early.ok, false)
  assert.match(early.error, /Still at Delivery wait/)
  // The Sleeper itself has nothing to bump and no screen.
  assert.match(t.kitchen(kev('kitchen.bumped', { order_id: del, station_id: SLEEP })).error, /Sleeper passes dishes on by itself/)
  assert.deepEqual(stationTickets(t.orders, sleepKit.SLEEP, at(), t.cfg), [])

  clock = Date.parse(wake) + 30_000
  const grill = t.tickets(simple.GRILL).find(tk => tk.order.id === del)
  assert.ok(grill, 'awake: on the grill')
  assert.equal(grill.items[0].state, 'active')
  assert.equal(grill.since, wake, 'its grill timer starts when it woke')
  assert.equal(t.tickets(simple.PASS).find(tk => tk.order.id === del).sleeping_until, null)
  ok(t.bump(del, simple.GRILL))
  ok(t.bump(del, simple.PASS))
  assert.equal(t.orders[del].status, 'ready')
})

test('sleeper: the pass can wake it; a remade dish does not wait again', () => {
  const t = till(sleepCfg())
  const c = openTable(t, { order_type_id: DEL })
  const b = burger()
  addAndSend(t, c, [b])
  // The pass shows dishes before they arrive, so its bump finishes everything, the wait too.
  ok(t.bump(c, simple.PASS))
  assert.equal(t.orders[c].status, 'ready')
  assert.ok(t.orders[c].items[0].done[SLEEP])

  const u = till(sleepCfg())
  const d = openTable(u, { order_type_id: DEL })
  const b2 = burger()
  addAndSend(u, d, [b2])
  clock += 11 * 60_000
  ok(u.bump(d, simple.GRILL))
  ok(u.bump(d, simple.PASS))
  ok(u.kitchen(kev('kitchen.remake', { order_id: d, station_id: PASS, item_id: b2.id, reason: 'Dropped' })))
  const again = u.tickets(simple.GRILL).find(tk => tk.order.id === d)
  assert.ok(again && again.items[0].state === 'active', 'back on the grill at once')
  assert.ok(u.orders[d].items[0].slept[SLEEP])
})

test('sleeper: a delay of 0 passes straight through; flow warnings', () => {
  const cfg = sleepCfg()
  cfg.stations = { ...cfg.stations, [SLEEP]: { ...sleepKit.SLEEP, settings: { delay_mins: 0 } } }
  const t = till(cfg)
  const c = openTable(t, { order_type_id: DEL })
  addAndSend(t, c, [burger()])
  assert.ok(t.tickets(simple.GRILL).some(tk => tk.order.id === c))
  const st = Object.values(sleepKit)
  assert.deepEqual(flowProblems(st, sleepFlow), [])
  assert.ok(flowWarnings(st, sleepFlow.filter(l => l.from !== SLEEP)).some(w => /Delivery wait holds dishes but sends them nowhere/.test(w)))
  // Filters out of a Sleeper are fine (unlike a Splitter's).
  assert.deepEqual(flowProblems(st, [...sleepFlow.filter(l => l.from !== SLEEP), link(SLEEP, GRILL, ['item', BURGER])]), [])
})

test('sleeper: an online order set ready from outside wakes it', () => {
  const t = till(sleepCfg())
  const id = onlineOrderId(uuid())
  ok(t.kitchen(kev('kitchen.order_in', { order: {
    id, order_id: uuid(), number: '7', type: DEL,
    items: [{ id: 'a', item_id: BURGER, section_id: BURGERS, name: 'Burger', qty: 1 }],
  } })))
  assert.equal(itemState(t.orders[id].items[0], sleepKit.SLEEP, at(), t.cfg), 'sleeping')
  ok(t.kitchen(kev('kitchen.order_status', { order_id: id, status: 'ready' })))
  assert.ok(t.orders[id].items[0].done[SLEEP], 'the wait counts as over')
  assert.equal(itemState(t.orders[id].items[0], simple.GRILL, at(), t.cfg), 'done')
})

// ── Setters (migration 203) ────────────────────────────────────

const SET_IN = uuid(), SET_BAG = uuid(), BOARD1 = uuid()
const setKit = {
  ...simple,
  IN: { id: SET_IN, name: 'In the kitchen', kind: 'setter', settings: { status_look: 'light', status_colour: '#FF0000', status_lamp: 1, status_anim: 'pulse' } },
  BAG: { id: SET_BAG, name: 'Bagging', kind: 'setter', settings: { status_look: 'flag', status_text: 'Nearly there', status_anim: 'nope' } },
  ORB1: { id: BOARD1, name: 'ORB', kind: 'board', settings: {} },
}
// Orders in > In the kitchen > Grill > Bagging > Pass > ORB.
const setFlow = [link(null, SET_IN), link(SET_IN, GRILL), link(GRILL, SET_BAG), link(SET_BAG, PASS), link(PASS, BOARD1)]
const setCfg = () => ({ ...common, stations: byId(Object.values(setKit)), flow: setFlow })

test('setter: passes dishes straight on and sets the order status as they pass', () => {
  const t = till(setCfg())
  const c = openCounter(t, 61)
  addAndSend(t, c, [burger()])
  // Straight through the first Setter: the grill has it at once.
  assert.ok(t.tickets(simple.GRILL).some(tk => tk.order.id === c))
  assert.deepEqual(stationTickets(t.orders, setKit.IN, at(), t.cfg), [])
  assert.match(t.kitchen(kev('kitchen.bumped', { order_id: c, station_id: SET_IN })).error, /Setter only sets the order's status/)
  let st = orderStatus(t.orders[c], t.cfg, at())
  assert.equal(st.name, 'In the kitchen')
  assert.deepEqual([st.text, st.look, st.colour, st.anim, st.lamp], ['In the kitchen', 'light', '#ff0000', 'pulse', 1])
  let board = boardNumbers(t.orders, at(), { boardId: BOARD1, cfg: t.cfg })
  assert.deepEqual(board.preparing.map(x => [x.number, x.status?.name]), [['61', 'In the kitchen']])
  clock += 60_000
  ok(t.bump(c, simple.GRILL))
  st = orderStatus(t.orders[c], t.cfg, at())
  assert.equal(st.name, 'Bagging', 'the later Setter wins')
  assert.deepEqual([st.text, st.look, st.anim], ['Nearly there', 'flag', 'none'], 'words override the name; unknown animation is still')
  board = boardNumbers(t.orders, at(), { boardId: BOARD1, cfg: t.cfg })
  assert.equal(board.preparing[0].status.text, 'Nearly there')
  clock += 60_000
  ok(t.bump(c, simple.PASS))
  board = boardNumbers(t.orders, at(), { boardId: BOARD1, cfg: t.cfg })
  assert.deepEqual(board.ready.map(x => [x.number, x.status?.name]), [['61', 'Bagging']], 'ready tiles keep the last status')
  // Without cfg (or Setters) there is no status.
  assert.equal(boardNumbers(t.orders, at(), { boardId: BOARD1 }).ready[0]?.status, undefined)
})

test('setter: status needs a fired dish; looks and animations listed; a Setter at the end of a way', () => {
  assert.deepEqual(STATUS_LOOKS.map(x => x.key), ['text', 'flag', 'border', 'light', 'square', 'circle'])
  assert.ok(STATUS_ANIMS.some(x => x.key === 'pulse') && STATUS_ANIMS.some(x => x.key === 'turn'))
  assert.deepEqual(statusOf({ id: 'x', name: 'Ready soon', settings: { status_colour: 'red', status_lamp: 7 } }),
    { id: 'x', name: 'Ready soon', text: 'Ready soon', look: 'text', colour: '#f59e0b', anim: 'none', lamp: 2 })
  // The pass ends at a Setter: the order is ready when the pass bumps (a Setter isn't waited on).
  const cfg = { ...common, stations: byId(Object.values(setKit)), flow: [link(null, GRILL), link(GRILL, PASS), link(PASS, SET_BAG)] }
  const t = till(cfg)
  const c = openTable(t)
  addAndSend(t, c, [burger()])
  assert.equal(orderStatus(t.orders[c], t.cfg, at()), null)
  ok(t.bump(c, simple.GRILL))
  ok(t.bump(c, simple.PASS))
  assert.equal(t.orders[c].status, 'ready')
  assert.equal(orderStatus(t.orders[c], t.cfg, at()).name, 'Bagging')
  assert.deepEqual(flowProblems(Object.values(setKit), setFlow), [])
})

// ── The pass's packing check (kitchen.item_checked) ─────────────
// Burgers go to the grill, fries to the fryer, both on to the pass.

const passWith = settings => ({ ...withExpo, stations: { ...withExpo.stations, [PASS]: { ...simple.PASS, settings } } })
const tick = (t, c, item, checked = true, station = PASS) => t.kitchen(kev('kitchen.item_checked', { order_id: c, station_id: station, item_id: item.id, checked }))

test('packing check: the pass ticks dishes off; the ticket stays, CHECKED, until READY', () => {
  const t = till(withExpo)
  const c = openTable(t)
  const b = burger(), f = fries()
  addAndSend(t, c, [b, f])
  ok(t.bump(c, simple.GRILL))
  ok(tick(t, c, b))
  let tk = t.tickets(simple.PASS)[0]
  assert.deepEqual(tk.items.map(i => [i.name, i.state, i.ticked]), [['Burger', 'active', true], ['Fries', 'upcoming', false]])
  assert.equal(tk.ticked, 1)
  assert.equal(tk.all_ticked, false)
  assert.equal(t.orders[c].items[0].done[PASS], undefined, 'a tick isn\'t done: the burger stays at the pass')
  // The fries are still at the fryer: ticking them off at the pass finishes them there.
  ok(tick(t, c, f))
  assert.ok(t.orders[c].items[1].done[FRYER])
  assert.equal(t.tickets(simple.FRYER).length, 0)
  tk = t.tickets(simple.PASS)[0]
  assert.equal(tk.all_ticked, true)
  assert.equal(tk.ticked, 2)
  assert.equal(t.orders[c].status, 'active', 'every dish ticked off: still waiting for READY')
  assert.equal(t.orders[c].bumps.filter(x => x.station_id === PASS).length, 0)
  // Ticking off again, or a dish not ticked, says so; a dish can be unticked.
  assert.equal(tick(t, c, f).code, 'nothing')
  ok(tick(t, c, f, false))
  assert.equal(tick(t, c, f, false).code, 'nothing')
  assert.equal(t.tickets(simple.PASS)[0].all_ticked, false)
  ok(tick(t, c, f))
  // READY sends the order on as before.
  const r = ok(t.bump(c, simple.PASS))
  assert.equal(r.log[0].kind, 'bump')
  assert.equal(t.orders[c].status, 'ready')
  assert.equal(t.tickets(simple.PASS).length, 0)
  // Once bumped, a tick has nothing left to do here.
  assert.equal(tick(t, c, b, false).code, 'nothing')
  // Prep stations mark dishes done, not ticked off.
  const c2 = openTable(t)
  const b2 = burger()
  addAndSend(t, c2, [b2])
  const atGrill = tick(t, c2, b2, true, GRILL)
  assert.equal(atGrill.code, 'station')
  assert.match(atGrill.error, /pass and runners/)
  assert.match(kitchenEventProblem(kev('kitchen.item_checked', { order_id: c2, station_id: PASS, item_id: b2.id })), /checked/)
})

test('packing check with "bump when every dish is ticked": the last tick bumps the ticket', () => {
  const t = till(passWith({ bump_when_checked: true }))
  const c = openTable(t)
  const b = burger(), f = fries()
  addAndSend(t, c, [b, f])
  ok(t.bump(c, simple.GRILL))
  ok(t.bump(c, simple.FRYER))
  ok(tick(t, c, b))
  ok(tick(t, c, b, false))
  ok(tick(t, c, f))
  assert.equal(t.orders[c].status, 'active', 'the burger was unticked: nothing bumped yet')
  const r = ok(tick(t, c, b))
  assert.equal(r.log.length, 1)
  assert.equal(r.log[0].kind, 'bump')
  const bump = t.orders[c].bumps.find(x => x.station_id === PASS)
  assert.equal(bump.by_items, true)
  assert.equal(bump.items, 2)
  assert.equal(t.orders[c].status, 'ready')
  assert.equal(t.tickets(simple.PASS).length, 0)
})

test('packing check: a dish on its way needs a pass that shows it; remakes and recalls', () => {
  const hidden = till(passWith({ show_upcoming: false }))
  const c0 = openTable(hidden)
  const b0 = burger()
  addAndSend(hidden, c0, [b0])
  assert.equal(tick(hidden, c0, b0).code, 'upcoming')

  const t = till(withExpo)
  const c = openTable(t)
  const b = burger(), f = fries()
  addAndSend(t, c, [b, f])
  ok(t.bump(c, simple.GRILL))
  ok(t.bump(c, simple.FRYER))
  ok(tick(t, c, b))
  ok(tick(t, c, f))
  // READY then Prev: the ticket comes back with its ticks.
  ok(t.bump(c, simple.PASS))
  ok(t.kitchen(kev('kitchen.recalled', { order_id: c, station_id: PASS })))
  assert.equal(t.tickets(simple.PASS)[0].all_ticked, true)
  // A remade dish is ticked off again: the burger goes back to the grill.
  ok(t.kitchen(kev('kitchen.remake', { order_id: c, station_id: PASS, item_id: b.id, reason: 'Cold' })))
  const tk = t.tickets(simple.PASS)[0]
  assert.deepEqual(tk.items.map(i => [i.name, i.state, i.ticked]), [['Burger', 'upcoming', false], ['Fries', 'active', true]])
  assert.equal(tk.all_ticked, false)
  // A dish taken back by the station before the pass isn't ticked off any more:
  // undone at the fryer, its tick goes and it is on its way to the pass again.
  ok(tick(t, c, f, false))
  ok(tick(t, c, f))
  ok(t.kitchen(kev('kitchen.item_done', { order_id: c, station_id: FRYER, item_id: f.id, done: false })))
  assert.deepEqual(t.tickets(simple.PASS)[0].items.map(i => [i.name, i.state, i.ticked]), [['Burger', 'upcoming', false], ['Fries', 'upcoming', false]])
  assert.deepEqual(t.orders[c].items[1].checked, {})
  // Ticked off again at the pass: done at the fryer by it.
  ok(tick(t, c, f))
  assert.ok(t.orders[c].items[1].done[FRYER])
  // A bump at the fryer recalled there takes the fries back and their tick with them.
  const c3 = openTable(t)
  const f3 = fries()
  addAndSend(t, c3, [f3])
  ok(t.bump(c3, simple.FRYER))
  ok(tick(t, c3, f3))
  ok(t.kitchen(kev('kitchen.recalled', { order_id: c3, station_id: FRYER })))
  assert.equal(t.orders[c3].items[0].done[FRYER], undefined)
  assert.deepEqual(t.orders[c3].items[0].checked, {})
  assert.equal(t.tickets(simple.PASS).find(tk => tk.order.id === c3).ticked, 0)
  // Voided and held dishes can't be ticked off.
  const c2 = openTable(t)
  const s = lineOf('Soup', uuid(), BURGERS, { course_id: STARTERS }), m = lineOf('Steak', uuid(), BURGERS, { course_id: MAINS })
  addAndSend(t, c2, [s, m], [MAINS])
  assert.equal(tick(t, c2, m).code, 'held')
  t.send(ev('line.voided', { line_id: s.id, reason: 'Wrong' }, { check_id: c2 }))
  assert.equal(tick(t, c2, s).code, 'voided')
})

test('kitchen dishes keep their menu section (for the screens\' section colours)', () => {
  const t = till(noExpo)
  const c = openTable(t)
  const meal = lineOf('Burger meal', MEAL, DRINKS, {
    combo: [
      { step: 'Main', item_id: BURGER, section_id: FOOD, name: 'Burger', modifiers: [], upcharge: 0 },
      { step: 'Toy', item_id: null, section_id: null, name: 'Surprise toy', modifiers: [], upcharge: 0, custom: true },
    ],
  })
  addAndSend(t, c, [burger(), meal])
  const [b, m] = t.orders[c].items
  assert.equal(b.section_id, BURGERS)
  assert.equal(m.section_id, DRINKS)
  assert.deepEqual(m.parts.map(p => p.section_id), [FOOD, DRINKS], 'a typed-in pick takes the combo\'s section')
  const orderId = uuid()
  const r = ok(t.kitchen(kev('kitchen.order_in', { order: {
    id: onlineOrderId(orderId), order_id: orderId, number: 'W8', items: [
      { id: 'a', item_id: FRIES, section_id: SIDES, name: 'Fries', qty: 1 },
      { id: 'b', item_id: MEAL, section_id: DRINKS, name: 'Burger meal', qty: 1, parts: [
        { name: 'Burger', item_id: BURGER, section_id: FOOD }, { name: 'Ketchup pot', item_id: null, section_id: null },
      ] },
    ],
  } })))
  const items = r.orders[onlineOrderId(orderId)].items
  assert.deepEqual(items.map(i => i.section_id), [SIDES, DRINKS])
  assert.deepEqual(items[1].parts.map(p => p.section_id), [FOOD, DRINKS])
})

test('retail goods and services (no_kitchen, migration 267) are sent with the order but never reach a kitchen screen', () => {
  const t = till(withExpo)
  const c = openTable(t)
  const mug = lineOf('Mug', uuid(), FOOD, { no_kitchen: true })
  const b = burger()
  addAndSend(t, c, [b, mug])
  // On the check both are sent ...
  assert.deepEqual(t.checks[c].lines.map(l => [l.name, l.status, !!l.no_kitchen]), [['Burger', 'sent', false], ['Mug', 'sent', true]])
  // ... but the kitchen has the burger only.
  const names = Object.values(t.orders).flatMap(o => o.items.map(i => i.name))
  assert.deepEqual(names, ['Burger'])
  // A mug on its own makes no kitchen order at all.
  const c2 = openTable(t)
  addAndSend(t, c2, [lineOf('Mug', uuid(), FOOD, { no_kitchen: true })])
  assert.equal(Object.values(t.orders).filter(o => o.check_id === c2).length, 0)
})

// ── A station switched off (the owner, 1 Jan 2027) ────────────
// A dish sent while a station is off skips it and goes on to the next.

const OFF_KINDS = { g: 'prep', f: 'prep', c: 'prep', s: 'sleeper', x: 'balance', p: 'expo', r: 'runner', t: 'printer' }
/** A kitchen with these links, and these stations switched off. */
const offCfg = (flow, off = '', more = {}) => {
  const rows = Object.entries(OFF_KINDS).map(([id, kind]) => ({ id, name: id, kind, settings: {}, is_active: !off.includes(id) }))
  return { stations: Object.fromEntries(rows.filter(s => s.is_active).map(s => [s.id, s])), off: offStations(rows), flow: flow.map(([from, to, targets = [], o = {}]) => ({ from: from || null, to, targets, exclude: false, always: false, ...o })), ...more }
}
const dessert = { item_id: 'cake', section_id: 'sweet' }, steak = { item_id: 'steak', section_id: 'mains' }
const SWEET = [{ kind: 'section', id: 'sweet' }]

test('a station switched off is skipped: the dish goes on to the next one in use', () => {
  const line = [['', 'g'], ['g', 'c'], ['c', 'p']]
  assert.deepEqual(itemRoute(steak, offCfg(line)), { g: ['start'], c: ['g'], p: ['c'] })
  assert.deepEqual(itemRoute(steak, offCfg(line, 'c')), { g: ['start'], p: ['g'] }, 'in the middle')
  assert.deepEqual(itemRoute(steak, offCfg(line, 'g')), { c: ['start'], p: ['c'] }, 'the first')
  assert.deepEqual(itemRoute(steak, offCfg(line, 'gc')), { p: ['start'] }, 'two in a row')
  assert.deepEqual(itemRoute(steak, offCfg(line, 'p')), { g: ['start'], c: ['g'] }, 'the last')
  // A Sleeper switched off holds nothing; a printer after a station switched off prints when the dish gets there.
  assert.deepEqual(itemRoute(steak, offCfg([['', 's'], ['s', 'g']], 's')), { g: ['start'] })
  assert.deepEqual(itemRoute(steak, offCfg([['', 'g'], ['g', 't'], ['g', 'p'], ['p', 't']], 'g')), { t: ['start', 'p'], p: ['start'] })
})

test('a station switched off is passed by the dishes whose link leads there, each by its own way on', () => {
  const flow = [['', 'g'], ['', 'c', SWEET], ['g', 'p'], ['c', 'p', [{ kind: 'order_type', id: 'in' }]], ['c', 'r', [{ kind: 'order_type', id: 'out' }]]]
  assert.deepEqual(itemRoute({ ...dessert, order_type_id: 'in' }, offCfg(flow, 'c')), { p: ['start'] })
  assert.deepEqual(itemRoute({ ...dessert, order_type_id: 'out' }, offCfg(flow, 'c')), { r: ['start'] })
  assert.deepEqual(itemRoute({ ...steak, order_type_id: 'in' }, offCfg(flow, 'c')), { g: ['start'], p: ['g'] })
  // Nothing after it for this order: its link isn't there, and the next closest takes the dish.
  assert.deepEqual(itemRoute({ ...dessert, order_type_id: 'other' }, offCfg(flow, 'c')), { g: ['start'], p: ['g'] })
  assert.deepEqual(itemRoute(dessert, offCfg([['', 'g']], 'g')), {}, 'and with no other link it goes nowhere')
  // An Always link is followed past it as well.
  assert.deepEqual(itemRoute(steak, offCfg([['', 'g'], ['', 'c', [], { always: true }], ['g', 'p'], ['c', 'r']], 'c')), { r: ['start'], g: ['start'], p: ['g'] })
  // Links to printers are still judged on their own.
  assert.deepEqual(itemRoute(steak, offCfg([['', 'c', [{ kind: 'item', id: 'steak' }]], ['', 't'], ['c', 'p']], 'c')), { p: ['start'], t: ['start'] })
})

test('a Splitter shares between its stations in use; switched off it sends to one, never to all', () => {
  const flow = [['', 'x'], ['x', 'g'], ['x', 'f'], ['g', 'p'], ['f', 'p']]
  assert.deepEqual(itemRoute(steak, offCfg(flow)), { x: ['start'], g: ['x'], f: ['x'], p: ['g', 'f'] })
  assert.deepEqual(itemRoute(steak, offCfg(flow, 'g')), { x: ['start'], f: ['x'], p: ['f'] }, 'the Pass is no station to share with')
  assert.deepEqual(itemRoute(steak, offCfg(flow, 'gf')), { p: ['start'] }, 'none left: passed like a closed one, and nothing is shared')
  assert.deepEqual(itemRoute(steak, offCfg(flow, 'x')), { g: ['start'], p: ['g'] })
  assert.deepEqual(itemRoute(steak, offCfg(flow, 'xg')), { f: ['start'], p: ['f'] })
  // The first as the stations stand in the list, however the links were drawn.
  assert.deepEqual(itemRoute(steak, offCfg([['', 'x'], ['x', 'f'], ['x', 'g'], ['g', 'p'], ['f', 'p']], 'x')), { g: ['start'], p: ['g'] })
  // None left, and what follows them is nobody's to share either: a Sleeper, or two stations that both get the dish.
  assert.deepEqual(itemRoute(steak, offCfg([['', 'x'], ['x', 'g'], ['x', 'f'], ['g', 's'], ['f', 's'], ['s', 'p']], 'gf')), { s: ['start'], p: ['s'] })
  assert.deepEqual(itemRoute(steak, offCfg([['', 'x'], ['x', 'g'], ['x', 'f'], ['g', 'c'], ['g', 'p'], ['f', 'c'], ['f', 'p'], ['c', 'p']], 'gf')), { c: ['start'], p: ['start', 'c'] })
  // Decided, the dish is at one of them, and past a Splitter with none left at the Pass.
  const sent = off => { const cfg = offCfg(flow, off), item = { id: 'i', qty: 1, route: itemRoute(steak, cfg) }; balanceTicket([item], cfg, new Date().toISOString()); return item.route }
  assert.deepEqual(sent('g'), { f: ['start'], p: ['f'] })
  assert.deepEqual(sent('gf'), { p: ['start'] })
  // A course held while it was all on, and fired after something was switched off.
  const held = { x: ['start'], g: ['x'], f: ['x'], p: ['g', 'f'] }
  const fired = off => { const cfg = offCfg(flow, off), item = { id: 'i', qty: 1, route: held, fired_at: '2027-01-01T12:00:00.000Z' }; balanceTicket([item], cfg, '2027-01-01T12:00:00.000Z'); return Object.keys(OFF_KINDS).filter(id => cfg.stations[id] && nodeState(item, id, cfg, '2027-01-01T12:00:01.000Z') === 'active') }
  assert.deepEqual([fired('x'), fired('xg'), fired('gf'), fired('xgf')], [['g'], ['f'], ['p'], ['p']], 'made once, or at the Pass when nobody is left to make it')
})

test('a closed station is skipped only towards someone who works on the dish', () => {
  const b = { b: 'board', d: 'setter' }
  const cfg = (flow, off) => { const c = offCfg(flow, off); for (const [id, kind] of Object.entries(b)) c.stations[id] = { id, name: id, kind, settings: {} }; return c }
  const rest = [['', 'g'], ['g', 'b']]
  // Only the guests' board after it, a printer, or a box with nothing after: the Grill gets the dish, as the next closest link says.
  for (const after of [[['c', 'b']], [['c', 't']], [['c', 'd']], [['c', 's']], [['c', 's'], ['s', 't']], []]) {
    assert.deepEqual(itemRoute(dessert, cfg([['', 'c', SWEET], ...after, ...rest], 'c')), { g: ['start'], b: ['g'] }, JSON.stringify(after))
  }
  // With no other link for it: a printer still prints it, and a board alone never calls it ready.
  assert.deepEqual(itemRoute(dessert, cfg([['', 'c', SWEET], ['c', 't']], 'c')), { t: ['start'] })
  assert.deepEqual(itemRoute(dessert, cfg([['', 'c', SWEET], ['c', 'b']], 'c')), {})
  // The same through a Sleeper, a Setter or a Splitter that is on itself.
  for (const box of ['s', 'd', 'x']) assert.deepEqual(itemRoute(dessert, cfg([['', box, SWEET], [box, 'c'], ...rest], 'c')), { g: ['start'], b: ['g'] }, box)
  // Nothing closed on its way: a board or a Sleeper with nothing after it takes its dishes, as ever.
  assert.deepEqual(itemRoute(dessert, cfg([['', 'b', SWEET], ...rest], 'c')), { b: ['start'] })
  assert.deepEqual(itemRoute(dessert, cfg([['', 's', SWEET], ...rest], 'c')), { s: ['start'] })
})

test('the links a venue\'s config carries: through a station switched off only while it leads somewhere', () => {
  const rows = off => Object.entries(OFF_KINDS).map(([id, kind]) => ({ id, kind, is_active: !off.includes(id) }))
  const links = [['', 'g'], ['g', 'c'], ['c', 'p'], ['', 'f']].map(([from, to]) => ({ from: from || null, to }))
  const kept = off => linksInUse(links, rows(off)).map(l => (l.from || '') + '>' + l.to)
  assert.deepEqual(kept(''), ['>g', 'g>c', 'c>p', '>f'])
  assert.deepEqual(kept('gc'), ['>g', 'g>c', 'c>p', '>f'])
  assert.deepEqual(kept('cp'), ['>g', '>f'])
  assert.deepEqual(kept('f'), ['>g', 'g>c', 'c>p'])
  assert.equal(flowReadyForScreens({ links: linksInUse(links, rows('gcpf')) }, true), false)
  assert.equal(flowReadyForScreens({ links: linksInUse(links, rows('gcf')) }, true), true)
})

test('random flows with stations switched off: the way drawn with them, those taken out, is the way the dish takes', () => {
  let n = 20270102
  const rand = k => { n = (n * 1103515245 + 12345) % 2147483648; return Math.floor(n / 65536) % k }
  const ends = [['', 'g'], ['', 'f'], ['', 'c'], ['', 's'], ['', 'x'], ['s', 'g'], ['s', 'f'], ['x', 'g'], ['x', 'f'], ['g', 'c'], ['f', 'c'], ['g', 'p'], ['f', 'p'], ['c', 'p'], ['p', 'r'], ['c', 't'], ['', 't']]
  let skipped = 0
  for (let i = 0; i < 1500; i++) {
    const off = Object.keys(OFF_KINDS).filter(() => !rand(4)).join('')
    const flow = ends.filter(() => rand(2)).map(([a, b]) => [a, b, a === 'x' || rand(3) ? [] : [{ kind: 'section', id: rand(2) ? 'sweet' : 'mains' }], a === 'x' ? {} : { exclude: !rand(4), always: !rand(5) }])
    for (const dish of [dessert, steak]) {
      const cfg = offCfg(flow, off), way = itemRoute(dish, cfg), drawn = itemRoute(dish, { ...cfg, show_off: true })
      assert.ok(Object.keys(way).every(id => cfg.stations[id]), 'only stations in use')
      assert.equal(Object.keys(way).length > 0, Object.keys(drawn).length > 0)
      const passed = Object.keys(drawn).filter(id => !way[id])
      assert.ok(passed.every(id => cfg.off[id] || (id === 'x' && flow.every(l => l[0] !== 'x' || cfg.off[l[1]]))), 'passed: closed, or a Splitter with none left')
      // Nobody loses a dish by it: whoever had it made when the links to closed stations were left out still does.
      const work = r => Object.keys(r).some(id => isBumpKind(cfg.stations[id].kind)), before = itemRoute(dish, { stations: cfg.stations, flow: cfg.flow.filter(l => cfg.stations[l.to] && (!l.from || cfg.stations[l.from])) })
      assert.ok(!work(before) || work(way), 'made before, nobody makes it now: ' + JSON.stringify({ off, flow }))
      // What the config carries gives the same way.
      const rows = Object.entries(OFF_KINDS).map(([id, kind]) => ({ id, kind, is_active: !off.includes(id) }))
      assert.deepEqual(itemRoute(dish, { ...cfg, flow: linksInUse(cfg.flow, rows) }), way, 'trimmed')
      // Take those out of the way drawn: what was before one is before what follows it.
      const from = (id, k = 0) => [...new Set(drawn[id].flatMap(p => (p === 'start' || way[p] || k > 20 ? [p] : from(p, k + 1))))]
      const joined = Object.fromEntries(Object.keys(drawn).filter(id => way[id]).map(id => [id, from(id).sort()]))
      assert.deepEqual(Object.fromEntries(Object.entries(way).map(([id, p]) => [id, [...p].sort()])), joined, JSON.stringify({ off, flow }))
      if (Object.keys(drawn).length > Object.keys(way).length) skipped++
      // With nothing switched off the rule is what it was.
      const on = offCfg(flow)
      assert.deepEqual(itemRoute(dish, on), itemRoute(dish, { ...on, show_off: true }))
    }
  }
  assert.ok(skipped > 300, 'stations are skipped: ' + skipped)
})

// ── The mark on a dish that skipped a closed station ─────────────

test('a dish says which closed station it skipped: as it was sent, closed since, and open again', () => {
  const named = (flow, off = '') => { const c = offCfg(flow, off); return { ...c, enabled: true, off_names: Object.fromEntries(Object.keys(c.off).map(id => [id, 'Station ' + id])) } }
  const STEAK = uuid(), CAKE = uuid(), SEC = uuid(), line = [['', 'g'], ['g', 'c'], ['c', 'p']], at = '2027-01-01T12:00:00.000Z', open = named(line)
  const order = (cfg, item = {}) => {
    const orderId = crypto.randomUUID(), id = onlineOrderId(orderId)
    const r = applyKitchenEvent({}, { id: ulid(), venue_id: VENUE, device_id: null, staff_id: null, check_id: null, type: 'kitchen.order_in', client_at: at, received_at: at, payload: { order: { id, order_id: orderId, number: '1', items: [{ id: '1', item_id: STEAK, section_id: SEC, name: 'Steak', qty: 1, ...item }] } } }, cfg)
    assert.ok(r.ok, r.error)
    return r.orders[id]
  }
  const say = (o, cfg, id = 'p') => { const t = stationTickets({ [o.id]: o }, cfg.stations[id], at, cfg)[0]; return t && skipWords(t.items[0].skipped) }
  const sent = order(named(line, 'g'))
  assert.deepEqual(sent.items[0].skips, [{ id: 'g', name: 'Station g', from: ['start'] }])
  assert.deepEqual([say(sent, named(line, 'g'), 'c'), say(sent, open, 'c')], ['Station g is off', 'g was off'], 'on again, it still says so')
  assert.equal(say(order(named(line, 'gc')), named(line, 'gc')), 'Station g and Station c are off')
  assert.equal(say(order(named(line, 'gc')), named(line, 'c')), 'Station c is off, g was off')
  // Sent while it was on, closed before the dish was done there; done there first, nothing to say.
  const before = order(open)
  assert.equal(before.items[0].skips, undefined)
  assert.equal(say(before, named(line, 'g'), 'c'), 'Station g is off')
  Object.assign(before.items[0], { done: { g: at }, timed: { g: { at, how: 'tapped' } } })
  assert.equal(say(before, named(line, 'g'), 'c'), '')
  // Only where dishes are made: a Sleeper or a printer that is off is nobody missing. A dish another link took was made.
  assert.equal(order(named([['', 's'], ['s', 'p']], 's')).items[0].skips, undefined)
  assert.equal(order(named([['', 'c', [{ kind: 'item', id: STEAK }]], ['', 'g'], ['g', 'p']], 'c')).items[0].skips, undefined)
  // A meal deal says it on the part that skipped it.
  const deal = order(named([['', 'g', [{ kind: 'item', id: STEAK }]], ['', 'c'], ['g', 'p'], ['c', 'p']], 'g'), { item_id: uuid(), parts: [{ item_id: STEAK, section_id: SEC, name: 'Steak' }, { item_id: CAKE, section_id: SEC, name: 'Cake' }] })
  const shut = named([], 'g'), view = stationTickets({ [deal.id]: deal }, shut.stations.p, at, shut)[0]
  assert.equal(deal.items[0].skips, undefined)
  assert.deepEqual(deal.items[0].parts.map(p => (p.skips || []).map(s => s.id)), [['g'], []])
  assert.deepEqual([view.items[0].skipped, view.items[0].parts.map(p => skipWords(p.skipped))], [[], ['Station g is off', '']])
})

const KID = Object.fromEntries(Object.keys(OFF_KINDS).map(x => [x, uuid()])), letter = id => Object.keys(KID).find(x => KID[x] === id) || id

/** A little kitchen: named stations, one order sent, events at its stations, and what a station's ticket says. */
function markKitchen(line, off = '') {
  const at = n => new Date(Date.parse('2027-01-01T12:00:00.000Z') + n * 1000).toISOString(), SEC = uuid()
  let shut = off, orders = {}, n = 0, id = null
  // The stations by letter, with real ids for the events.
  const on = (o, f) => Object.fromEntries(Object.entries(o).map(([x, v]) => [KID[x], f(v, x)]))
  const cfg = () => {
    const c = offCfg(line, shut)
    return {
      enabled: true, stations: on(c.stations, (v, x) => ({ ...v, id: KID[x], settings: { show_upcoming: true } })), off: on(c.off, v => v), off_names: on(c.off, (v, x) => 'Station ' + x),
      flow: c.flow.map(l => ({ ...l, from: l.from && KID[l.from], to: KID[l.to] })), balance: { open: {}, last: {} },
    }
  }
  const event = (type, payload) => {
    const r = applyKitchenEvent(orders, { id: ulid(), venue_id: VENUE, device_id: 'K1', staff_id: null, check_id: null, type, client_at: at(++n), received_at: at(n), payload }, cfg())
    assert.ok(r.ok, r.error)
    orders = { ...orders, ...r.orders }
  }
  const ticket = station => stationTickets(orders, cfg().stations[KID[station]], at(n + 1), cfg())[0]
  return {
    send: items => { const o = crypto.randomUUID(); id = onlineOrderId(o); event('kitchen.order_in', { order: { id, order_id: o, number: '1', items: items.map((x, i) => ({ id: String(i), item_id: uuid(), section_id: SEC, name: 'Steak', qty: 1, ...x })) } }) },
    shut: x => { shut = x },
    done: (station, payload = {}) => event('kitchen.item_done', { order_id: id, station_id: KID[station], item_id: '0', done: true, ...payload }),
    check: (station, checked = true) => event('kitchen.item_checked', { order_id: id, station_id: KID[station], item_id: '0', checked }),
    bump: station => event('kitchen.bumped', { order_id: id, station_id: KID[station] }),
    says: station => { const i = ticket(station)?.items[0]; return i && (i.parts ? i.parts.map(p => skipWords(p.skipped)) : skipWords(i.skipped)) },
    top: station => ticketLook(ticket(station), cfg().stations[KID[station]]).key,
    get item() { return orders[id].items[0] },
    ticket, cfg,
  }
}

test('the mark stays true: made there or not, taken early, closed and open again', () => {
  const line = [['', 'g'], ['g', 'c'], ['c', 'p'], ['p', 'r']]
  // Cooked at the grill, then the next prep station is closed: marked, and the pass still says PREPARED.
  let k = markKitchen(line); k.send([{}]); k.done('g'); k.shut('c')
  assert.deepEqual([k.says('p'), k.top('p')], ['Station c is off', 'head_prepared'])
  // Nobody made it anywhere: not PREPARED.
  k = markKitchen(line, 'gc'); k.send([{}])
  assert.deepEqual([k.says('p'), k.top('p')], ['Station g and Station c are off', 'head'])
  // The pass takes it early past the closed grill: that is not made there, ticked, unticked or bumped.
  k = markKitchen(line); k.send([{}]); k.shut('g'); k.check('p')
  assert.equal(k.says('p'), 'Station g is off')
  k.check('p', false)
  assert.equal(k.says('p'), 'Station g is off')
  k = markKitchen(line); k.send([{}]); k.shut('g'); k.bump('p')
  assert.equal(k.says('r'), 'Station g is off')
  // A later station has worked on it: open again, it says the grill was off, until the grill makes it after all.
  k = markKitchen(line); k.send([{}]); k.shut('g'); k.done('c'); k.shut('')
  assert.deepEqual([k.says('p'), k.says('g')], ['g was off', ''])
  k.done('g')
  assert.equal(k.says('p'), '')
  // Open again before anyone else worked on it: the grill makes it, nothing to say.
  k = markKitchen(line); k.send([{}]); k.shut('g'); k.shut('')
  assert.equal(k.says('p'), '')
})

test('the mark on a meal deal is each part\'s own', () => {
  const parts = [{ item_id: uuid(), name: 'Steak' }, { item_id: uuid(), name: 'Ribs' }]
  const k = markKitchen([['', 'g'], ['g', 'p']]); k.send([{ parts }]); k.done('g', { parts: [0] }); k.shut('g')
  assert.deepEqual(k.says('p'), ['', 'Station g is off'])
  // Two of the same part, one made and one not, are two rows.
  const same = markKitchen([['', 'g'], ['g', 'p']]); same.send([{ parts: [parts[0], parts[0]] }]); same.done('g', { parts: [0] }); same.shut('g')
  assert.deepEqual(partRows(same.ticket('p').items[0].parts).map(r => [r.count, r.indexes, skipWords(r.part.skipped)]), [[1, [0], ''], [1, [1], 'Station g is off']])
})

test('a dish that only the pass got, as nobody works after the closed station, is marked; one another station made is not', () => {
  const MAINS = uuid(), mains = [{ kind: 'section', id: MAINS }]
  let k = markKitchen([['', 'g', mains], ['', 'p']], 'g'); k.send([{ section_id: MAINS }])
  assert.deepEqual([k.says('p'), k.top('p')], ['Station g is off', 'head'])
  k = markKitchen([['', 'g', mains], ['', 'f'], ['f', 'p']], 'g'); k.send([{ section_id: MAINS }])
  assert.equal(k.says('p'), '')
  // A dish that never goes to a prep station has nothing to say.
  k = markKitchen([['', 'g', mains], ['', 'p']], 'g'); k.send([{ }])
  assert.equal(k.says('p'), '')
})

test('behind a Splitter only the station picked counts, and a held course says nothing before it is decided', () => {
  // g then c, or f then the pass: c is off.
  const k = markKitchen([['', 'x'], ['x', 'g'], ['x', 'f'], ['g', 'c'], ['f', 'p'], ['c', 'p']], 'c'); k.send([{}])
  assert.equal(k.says('p'), k.item.route[KID.g] ? 'Station c is off' : '')
  const held = { route: { [KID.x]: ['start'], [KID.g]: [KID.x], [KID.f]: [KID.x], [KID.p]: [KID.g, KID.f] }, done: {} }, cfg = markKitchen([['', 'x']], 'g').cfg()
  assert.deepEqual(skippedBy(held, cfg), [])
  let n = 20270103
  const rand = m => { n = (n * 1103515245 + 12345) % 2147483648; return Math.floor(n / 65536) % m }
  const ends = [['', 'x'], ['', 'g'], ['', 'f'], ['x', 'g'], ['x', 'f'], ['x', 'c'], ['g', 'c'], ['f', 'c'], ['f', 's'], ['s', 'c'], ['g', 'p'], ['c', 'p'], ['f', 'p'], ['p', 'r']]
  let marked = 0
  for (let i = 0; i < 1500; i++) {
    const off = ['g', 'f', 'c', 's'].filter(() => !rand(3)).join(''), line = ends.filter(() => rand(3)), t = markKitchen(line, off)
    t.send([{}])
    const route = t.item.route, c = t.cfg(), drawn = itemRoute({}, { ...c, show_off: true }), ids = (t.item.skips || []).map(s => s.id)
    if (!Object.keys(route).some(id => c.stations[id]?.kind === 'prep')) continue
    // What it passes walking the way drawn, by the stations it was really given.
    const met = new Set(['start'])
    for (let more = true; more;) { more = false; for (const [id, preds] of Object.entries(drawn)) if (!met.has(id) && (route[id] || c.off[id] || id === KID.x) && preds.some(p => met.has(p))) { met.add(id); more = true } }
    assert.deepEqual([...ids].sort(), [...met].filter(id => c.off[id] === 'prep').sort(), JSON.stringify({ off, line, route: Object.keys(route).map(letter), ids: ids.map(letter) }))
    marked += ids.length
  }
  assert.ok(marked > 200, 'marks: ' + marked)
})

