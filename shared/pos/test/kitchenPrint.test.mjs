// Kitchen printers in the kitchen flow (shared/pos/kitchenPrint.js, migration
// 191): what prints where and when (sent, held course as HOLD then FIRE, a
// printer after a screen printing when the screen bumps, voids, meal deal
// parts split between printers), orders for later printing when their time
// comes (kitchen.print_due through the sequencer), the venue's ticket design,
// the flow checks for printer boxes, a print per way in (28 Nov 2026), and
// printerPrints() (Check a dish's words) against what the kitchen prints,
// and a printer box's own ticket design printing slips (28 Nov 2026).
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import { ulid } from '../ids.js'
import { applyEvent } from '../checks.js'
import { createSequencer } from '../sequencer.js'
import { kitchenForCheckEvent, applyKitchenEvent, flowProblems, onlineOrderId, nodeState, itemRoute, START } from '../kitchen.js'
import { kitchenPrintJobs, printsDue, hasPrinters, printerPrints, printerLayout } from '../kitchenPrint.js'
import { toText } from '../tickets.js'
import { defaultLayout } from '../ticketLayout.js'

const uuid = () => globalThis.crypto.randomUUID()
const VENUE = uuid()
const ANNA = uuid()
const staffById = { [ANNA]: { id: ANNA, name: 'Anna', permissions: { void: true } } }
const FOOD = uuid(), DRINKS = uuid()
const STARTERS = uuid(), MAINS = uuid()
const TABLE5 = uuid()
const SALAD = uuid(), PAD_THAI = uuid(), COLA = uuid(), MEAL = uuid(), BURGER = uuid()

const link = (from, to, ...targets) => ({ id: uuid(), from, to, targets: targets.map(([kind, id]) => ({ kind, id })) })
const byId = list => Object.fromEntries(list.map(s => [s.id, s]))

// The grill has a screen and a printer side by side; drinks print at the
// bar; once the pass bumps a dish the runner's printer prints it.
const GRILL = uuid(), PASS = uuid(), KP = uuid(), BP = uuid(), RP = uuid()
const stations = {
  GRILL: { id: GRILL, name: 'Grill', kind: 'prep', settings: {} },
  PASS: { id: PASS, name: 'Pass', kind: 'expo', settings: {} },
  KP: { id: KP, name: 'Kitchen printer', kind: 'printer', settings: { printer_id: 'pK' } },
  BP: { id: BP, name: 'Bar printer', kind: 'printer', settings: { printer_id: 'pB' } },
  RP: { id: RP, name: 'Runner printer', kind: 'printer', settings: { printer_id: 'pR' } },
}
const cfg = {
  enabled: true,
  courses: { [STARTERS]: { name: 'Starters', sort_order: 1 }, [MAINS]: { name: 'Mains', sort_order: 2 } },
  tables: { [TABLE5]: { label: '5' } },
  staff: { [ANNA]: { name: 'Anna' } },
  order_types: {},
  stations: byId(Object.values(stations)),
  flow: [
    link(null, KP, ['section', FOOD]),
    link(null, GRILL, ['section', FOOD]),
    link(null, BP, ['section', DRINKS]),
    link(GRILL, PASS),
    link(PASS, RP),
  ],
}

let clock = Date.parse('2026-10-19T12:00:00Z')
const at = () => new Date(clock).toISOString()
function ev(type, payload, { check_id = null, staff_id = ANNA, device = 'T1' } = {}) {
  clock += 1000
  const t = new Date(clock).toISOString()
  return { id: ulid(clock), venue_id: VENUE, device_id: device, staff_id, check_id, type, payload, client_at: t, received_at: t }
}
const kev = (type, payload) => ev(type, payload, { staff_id: null, device: 'K1' })
const ok = r => { assert.ok(r.ok, r.error); return r }
const lineOf = (name, item_id, section_id, extra = {}) => ({ id: ulid(), item_id, section_id, name, qty: 1, unit_price: 500, modifiers: [], vat_rate: 20, ...extra })

function till(kcfg = cfg) {
  let checks = {}
  let orders = {}
  const printed = []
  const run = changed => {
    const r = kitchenPrintJobs(changed, kcfg, at())
    printed.push(...r.jobs)
    return r.jobs
  }
  return {
    get orders() { return orders },
    printed,
    send(e) {
      const before = checks
      const r = ok(applyEvent(checks, e, { staffById }))
      checks = { ...checks, ...r.checks }
      const k = kitchenForCheckEvent(e, before, r.checks, orders, kcfg)
      orders = { ...orders, ...k }
      return run(k)
    },
    kitchen(e) {
      const r = ok(applyKitchenEvent(orders, e, kcfg))
      orders = { ...orders, ...r.orders }
      return run(r.orders)
    },
  }
}
function openTable(t) {
  const id = ulid()
  t.send({ ...ev('check.opened', { mode: 'table', table_id: TABLE5, number: 12 }, { check_id: id }) })
  return id
}
function addAndSend(t, checkId, lines, held = []) {
  for (const l of lines) t.send(ev('line.added', { line: l }, { check_id: checkId }))
  return t.send(ev('lines.sent', { send_id: ulid(), line_ids: lines.map(l => l.id), held_course_ids: held }, { check_id: checkId }))
}
const textOf = (jobs, printer, kind = 'kitchen') => toText(jobs.find(j => j.printer_id === printer && j.kind === kind)?.ops || [])

test('sent dishes print once at the printers on their way; held courses as HOLD then FIRE; meal deal parts split', () => {
  const t = till()
  const c = openTable(t)
  const salad = lineOf('Salad', SALAD, FOOD, { course_id: STARTERS, allergies: ['Peanuts'], note: 'No dressing' })
  const padThai = lineOf('Pad Thai', PAD_THAI, FOOD, { course_id: MAINS, modifiers: [{ label: 'Onion', prefix: 'no', price: 0 }] })
  const cola = lineOf('Cola', COLA, DRINKS)
  const meal = lineOf('Burger meal', MEAL, FOOD, { combo: [
    { step: 'Main', item_id: BURGER, section_id: FOOD, name: 'Burger', modifiers: [], upcharge: 0 },
    { step: 'Drink', item_id: COLA, section_id: DRINKS, name: 'Cola', modifiers: [], upcharge: 0 },
  ] })
  const jobs = addAndSend(t, c, [salad, padThai, cola, meal], [MAINS])
  assert.deepEqual(jobs.map(j => [j.printer_id, j.kind]).sort(), [['pB', 'kitchen'], ['pK', 'kitchen']])
  const kitchen = textOf(jobs, 'pK')
  assert.match(kitchen, /KITCHEN PRINTER/i)
  assert.match(kitchen, /T A B L E {3}5/)
  assert.match(kitchen, /STARTERS/)
  assert.match(kitchen, /MAINS {2}- HOLD/)
  assert.match(kitchen, /1 x Pad Thai/)
  assert.match(kitchen, /- No Onion/)
  assert.match(kitchen, /ALLERGY: PEANUTS/)
  assert.match(kitchen, /> Burger/)
  assert.doesNotMatch(kitchen, /Cola/)
  const bar = textOf(jobs, 'pB')
  assert.match(bar, /1 x Cola/)
  assert.match(bar, /> Cola/, 'the meal deal\'s drink prints at the bar')
  assert.doesNotMatch(bar, /Burger\b(?! meal)/)
  const job = jobs.find(j => j.printer_id === 'pK')
  assert.equal(job.station_id, KP)
  assert.equal(job.kitchen_order_id, c)
  assert.equal(job.check_id, c)

  // Nothing new: nothing prints again.
  assert.deepEqual(kitchenPrintJobs(t.orders, cfg, at()).jobs, [])
  // Dishes that only reach printers are done there; the grill still has its own.
  const o = t.orders[c]
  assert.equal(nodeState(o.items.find(i => i.id === cola.id), BP, cfg, at()), 'done')

  // Fire the mains: a FIRE ticket at the kitchen printer, nothing at the bar.
  const fired = t.send(ev('course.fired', { course_id: MAINS }, { check_id: c }))
  assert.deepEqual(fired.map(j => [j.printer_id, j.kind]), [['pK', 'fire']])
  assert.match(textOf(fired, 'pK', 'fire'), /FIRE MAINS/)
  assert.match(textOf(fired, 'pK', 'fire'), /Pad Thai/)
  assert.doesNotMatch(textOf(fired, 'pK', 'fire'), /Salad/)

  // Void the salad: a VOID ticket where it printed.
  const voided = t.send(ev('line.voided', { line_id: salad.id, reason: 'Changed mind' }, { check_id: c }))
  assert.deepEqual(voided.map(j => [j.printer_id, j.kind]), [['pK', 'void']])
  assert.match(textOf(voided, 'pK', 'void'), /V O I D/)
  assert.match(textOf(voided, 'pK', 'void'), /Salad/)
  assert.deepEqual(t.send(ev('line.voided', { line_id: cola.id, reason: 'Spilt' }, { check_id: c })).map(j => j.printer_id), ['pB'])
})

test('a printer after a kitchen screen prints when the dish reaches it (the pass bumps)', () => {
  const t = till()
  const c = openTable(t)
  const salad = lineOf('Salad', SALAD, FOOD)
  addAndSend(t, c, [salad])
  assert.equal(t.printed.filter(j => j.printer_id === 'pR').length, 0)
  assert.deepEqual(t.kitchen(kev('kitchen.bumped', { order_id: c, station_id: GRILL })), [])
  const atPass = t.kitchen(kev('kitchen.bumped', { order_id: c, station_id: PASS }))
  assert.deepEqual(atPass.map(j => [j.printer_id, j.kind]), [['pR', 'kitchen']])
  assert.match(toText(atPass[0].ops), /Salad/)
  assert.doesNotMatch(toText(atPass[0].ops), /HOLD|FIRE/)
})

test('orders for later print when their time comes; the venue\'s ticket design is used', async () => {
  const layout = defaultLayout('kitchen')
  layout.blocks.push({ id: 'k9', type: 'text', opts: { text: 'CHECK ALLERGIES' } })
  const kcfg = { ...cfg, ticket_layout: layout }
  const orders = new Map()
  const saved = { jobs: [], events: [] }
  const store = {
    run: (_v, fn) => fn(),
    findEvent: () => null, findRejection: () => null,
    context: () => ({ staffById, print: {}, settings: {}, timezone: 'Europe/London', kitchen: kcfg }),
    venueState: () => ({ last_seq: saved.events.length, numbers: {}, day: null }),
    saveEvent: e => { saved.events.push(e) },
    saveRejection: () => {},
    saveVenueState: () => {},
    saveJobs: jobs => { saved.jobs.push(...jobs) },
    loadKitchenOrders: ids => Object.fromEntries(ids.filter(id => orders.has(id)).map(id => [id, structuredClone(orders.get(id))])),
    loadOpenKitchenOrders: () => Object.fromEntries([...orders].map(([id, o]) => [id, structuredClone(o)])),
    saveKitchenOrders: changed => { for (const [id, o] of Object.entries(changed)) orders.set(id, structuredClone(o)) },
    saveKitchenLog: () => {},
  }
  const seq = createSequencer(store)
  const orderId = uuid()
  const now = new Date('2026-10-19T12:00:00Z')
  const fireAt = '2026-10-19T12:30:00Z'
  const r = ok(await seq.submit(kev('kitchen.order_in', { order: {
    id: onlineOrderId(orderId), order_id: orderId, number: 'W7', guest: 'Sam', type: null, type_name: 'Collection',
    promised_at: '2026-10-19T12:45:00Z', fire_at: fireAt, note: null, allergy: null,
    items: [{ id: uuid(), item_id: SALAD, section_id: FOOD, name: 'Salad', qty: 2, options: [] }],
  } }), { now }))
  assert.equal(r.jobs.length, 0, 'not yet: its time hasn\'t come')
  assert.equal(printsDue(Object.fromEntries(orders), kcfg, now.toISOString()), false)

  const later = new Date('2026-10-19T12:31:00Z')
  assert.equal(printsDue(Object.fromEntries(orders), kcfg, later.toISOString()), true)
  const early = await seq.submit(kev('kitchen.print_due', {}), { now })
  assert.equal(early.nothing, true)
  const events = saved.events.length
  const due = ok(await seq.submit(kev('kitchen.print_due', {}), { now: later }))
  assert.equal(saved.events.length, events + 1)
  assert.deepEqual(due.jobs.map(j => [j.printer_id, j.kind]), [['pK', 'kitchen']])
  const text = toText(due.jobs[0].ops)
  assert.match(text, /O N L I N E {3}W 7/)
  assert.match(text, /2 x Salad/)
  assert.match(text, /CHECK ALLERGIES/)
  assert.equal(saved.jobs.length, 1)
  // Once printed, the sweep has nothing more.
  const again = await seq.submit(kev('kitchen.print_due', {}), { now: new Date('2026-10-19T12:32:00Z') })
  assert.equal(again.nothing, true)
})

test('flow checks: printers take links in and out; a Splitter can\'t share with a printer; no printer, no printing', () => {
  const box = { id: uuid(), name: 'Wings balance', kind: 'balance', settings: {} }
  const list = [...Object.values(stations), box]
  assert.deepEqual(flowProblems(list, [link(null, KP), link(KP, PASS)]), [])
  assert.match(flowProblems(list, [link(null, box.id), link(box.id, KP)]).join(' '), /link it to prep stations/)
  assert.equal(hasPrinters(cfg), true)
  assert.equal(hasPrinters({ stations: { x: { kind: 'printer', settings: {} } } }), false, 'a printer box with no printer picked prints nothing')
})

test('a Sleeper before a printer: the ticket prints once the wait is over (the minute sweep)', () => {
  const SLEEP = uuid()
  const kcfg = {
    ...cfg,
    stations: byId([...Object.values(stations), { id: SLEEP, name: 'Hold 5', kind: 'sleeper', settings: { delay_mins: 5 } }]),
    flow: [link(null, SLEEP, ['section', FOOD]), link(SLEEP, KP)],
  }
  const t = till(kcfg)
  const c = openTable(t)
  const jobs = addAndSend(t, c, [lineOf('Salad', SALAD, FOOD)])
  assert.deepEqual(jobs, [], 'nothing yet: the Sleeper holds it')
  assert.equal(printsDue(t.orders, kcfg, at()), false)
  const wake = new Date(clock + 5 * 60_000 + 1000).toISOString()
  assert.equal(printsDue(t.orders, kcfg, wake), true)
  const due = kitchenPrintJobs(structuredClone(t.orders), kcfg, wake)
  assert.deepEqual(due.jobs.map(j => [j.printer_id, j.kind]), [['pK', 'kitchen']])
})

test('a printer taking every dish gets them beside more specific links to stations; printers rank among themselves', () => {
  const CURRY = uuid(), GOT = uuid(), MAIN = uuid(), BARP = uuid()
  const st = byId([
    { id: CURRY, name: 'Curry station', kind: 'prep', settings: {} },
    { id: GOT, name: 'We got it', kind: 'setter', settings: {} },
    { id: MAIN, name: 'Main kitchen printer', kind: 'printer', settings: { printer_id: 'pM' } },
    { id: BARP, name: 'Bar printer', kind: 'printer', settings: { printer_id: 'pB' } },
  ])
  const flow = [
    link(null, CURRY, ['section', FOOD]),
    { ...link(null, GOT, ['section', FOOD]), exclude: true },
    link(null, MAIN),
    link(null, BARP, ['section', DRINKS]),
  ]
  const c = { stations: st, flow }
  const curry = itemRoute({ item_id: PAD_THAI, section_id: FOOD }, c)
  assert.deepEqual(Object.keys(curry).sort(), [CURRY, MAIN].sort(), 'a curry: its station and the main printer')
  const drink = itemRoute({ item_id: COLA, section_id: DRINKS }, c)
  assert.deepEqual(Object.keys(drink).sort(), [GOT, BARP].sort(), 'a drink: the setter, and the bar printer over the every-dish printer')
  const other = itemRoute({ item_id: BURGER, section_id: uuid() }, c)
  assert.deepEqual(Object.keys(other).sort(), [GOT, MAIN].sort())
})

test('an Always link takes every dish it matches beside the most specific links; Always out of a Splitter is refused', () => {
  const CURRY = uuid(), GRILL = uuid(), BAR = uuid(), SPLIT = uuid()
  const st = byId([
    { id: CURRY, name: 'Curry station', kind: 'prep', settings: {} },
    { id: GRILL, name: 'Grill', kind: 'prep', settings: {} },
    { id: BAR, name: 'Bar', kind: 'prep', settings: {} },
  ])
  const flow = [
    link(null, CURRY, ['section', FOOD]),
    link(null, BAR, ['section', DRINKS]),
    { ...link(null, GRILL), always: true },
  ]
  const c = { stations: st, flow }
  const curry = itemRoute({ item_id: PAD_THAI, section_id: FOOD }, c)
  assert.deepEqual(Object.keys(curry).sort(), [CURRY, GRILL].sort(), 'a curry goes to its station and the Always link')
  const drink = itemRoute({ item_id: COLA, section_id: DRINKS }, c)
  assert.deepEqual(Object.keys(drink).sort(), [BAR, GRILL].sort())
  const plain = itemRoute({ item_id: PAD_THAI, section_id: FOOD }, { stations: st, flow: flow.map(l => ({ ...l, always: false })) })
  assert.deepEqual(Object.keys(plain), [CURRY], 'without Always the more specific link wins as before')
  const onlyDrinks = itemRoute({ item_id: PAD_THAI, section_id: FOOD }, { stations: st, flow: [link(null, CURRY, ['section', FOOD]), { ...link(null, BAR, ['section', DRINKS]), always: true }] })
  assert.deepEqual(Object.keys(onlyDrinks), [CURRY], 'an Always link only takes the dishes it matches')

  const st2 = byId([{ id: SPLIT, name: 'Split', kind: 'balance', settings: {} }, { id: CURRY, name: 'C', kind: 'prep', settings: {} }, { id: GRILL, name: 'G', kind: 'prep', settings: {} }])
  const probs = flowProblems(Object.values(st2), [link(null, SPLIT), { ...link(SPLIT, CURRY), always: true }, link(SPLIT, GRILL)])
  assert.ok(probs.some(p => /can't be set to Always/.test(p)), probs.join('; '))
})

// A printer prints a dish once for each way into it (28 Nov 2026). The
// owner's Main flow: Orders in -> Wingman (prep) -> Pilot (the pass) -> ORB
// (the board); the KITCHEN printer has an Always arrow from Orders in and
// another from Pilot.
const WING = uuid(), PILOT = uuid(), ORB = uuid(), KITCHEN = uuid(), WINGS = uuid()
const ownerStations = [
  { id: WING, name: 'Wingman', kind: 'prep', settings: {} },
  { id: PILOT, name: 'Pilot', kind: 'expo', settings: {} },
  { id: ORB, name: 'ORB', kind: 'board', settings: {} },
  { id: KITCHEN, name: 'KITCHEN', kind: 'printer', settings: { printer_id: 'pKitchen' } },
]
const always = l => ({ ...l, always: true })
function ownerCfg({ plain = false, more = [], flow = [] } = {}) {
  const a = plain ? l => l : always
  return {
    ...cfg,
    stations: byId([...ownerStations, ...more]),
    flow: [link(null, WING), link(WING, PILOT), link(PILOT, ORB), a(link(null, KITCHEN)), a(link(PILOT, KITCHEN)), ...flow],
  }
}
const wings = (extra = {}) => lineOf('Wings', WINGS, FOOD, extra)
const kinds = jobs => jobs.map(j => [j.printer_id, j.kind])
const bump = (t, c, station) => t.kitchen(kev('kitchen.bumped', { order_id: c, station_id: station }))

test('the owner\'s flow: the KITCHEN printer prints at order in and again when Pilot bumps, nothing else', () => {
  const kcfg = ownerCfg()
  const t = till(kcfg)
  const c = openTable(t)
  const sent = addAndSend(t, c, [wings()])
  const item = t.orders[c].items[0]
  assert.deepEqual([...item.route[KITCHEN]].sort(), ['start', PILOT].sort(), 'two ways into the printer')
  assert.deepEqual(kinds(sent), [['pKitchen', 'kitchen']], 'one ticket when the order is sent')
  assert.match(textOf(sent, 'pKitchen'), /1 x Wings/)
  assert.deepEqual(bump(t, c, WING), [], 'Wingman\'s bump prints nothing')
  const atPilot = bump(t, c, PILOT)
  assert.deepEqual(kinds(atPilot), [['pKitchen', 'kitchen']], 'one ticket when Pilot bumps')
  assert.match(textOf(atPilot, 'pKitchen'), /1 x Wings/)
  assert.doesNotMatch(textOf(atPilot, 'pKitchen'), /HOLD|FIRE|V O I D/)
  const done = t.orders[c].items[0]
  assert.deepEqual(Object.keys(done.printed_via[KITCHEN]).sort(), ['start', PILOT].sort())
  assert.ok(done.printed[KITCHEN] < done.printed_via[KITCHEN][PILOT], 'printed keeps the first print')
  // Nothing more, now or later.
  assert.deepEqual(kitchenPrintJobs(t.orders, kcfg, at()).jobs, [])
  assert.equal(printsDue(t.orders, kcfg, new Date(clock + 60 * 60_000).toISOString()), false)
  assert.equal(t.printed.filter(j => j.printer_id === 'pKitchen').length, 2)
})

test('the same flow with plain (not Always) arrows routes and prints the same way', () => {
  const kcfg = ownerCfg({ plain: true })
  assert.deepEqual([...itemRoute({ item_id: WINGS, section_id: FOOD }, kcfg)[KITCHEN]].sort(), ['start', PILOT].sort(),
    'a printer is ranked only against printers, so plain arrows take every dish too')
  const t = till(kcfg)
  const c = openTable(t)
  assert.deepEqual(kinds(addAndSend(t, c, [wings()])), [['pKitchen', 'kitchen']])
  assert.deepEqual(bump(t, c, WING), [])
  assert.deepEqual(kinds(bump(t, c, PILOT)), [['pKitchen', 'kitchen']])
  assert.equal(printsDue(t.orders, kcfg, at()), false)
})

test('a held course: HOLD at send, FIRE when fired (the Orders in arrow), then a plain ticket when Pilot bumps', () => {
  const kcfg = ownerCfg()
  const t = till(kcfg)
  const c = openTable(t)
  const sent = addAndSend(t, c, [wings({ course_id: MAINS })], [MAINS])
  assert.deepEqual(kinds(sent), [['pKitchen', 'kitchen']])
  assert.match(textOf(sent, 'pKitchen'), /MAINS {2}- HOLD/)
  const fired = t.send(ev('course.fired', { course_id: MAINS }, { check_id: c }))
  assert.deepEqual(kinds(fired), [['pKitchen', 'fire']])
  assert.match(textOf(fired, 'pKitchen', 'fire'), /FIRE MAINS/)
  assert.deepEqual(bump(t, c, WING), [])
  const atPilot = bump(t, c, PILOT)
  assert.deepEqual(kinds(atPilot), [['pKitchen', 'kitchen']], 'not FIRE again: that is only the Orders in arrow')
  assert.match(textOf(atPilot, 'pKitchen'), /1 x Wings/)
  assert.doesNotMatch(textOf(atPilot, 'pKitchen'), /HOLD|FIRE/)
  assert.equal(printsDue(t.orders, kcfg, at()), false)
})

test('a void prints one VOID ticket at the printer, after both prints or after only the first', () => {
  const kcfg = ownerCfg()
  const t = till(kcfg)
  const c = openTable(t)
  const line = wings()
  addAndSend(t, c, [line, lineOf('Fries', uuid(), FOOD)])
  bump(t, c, WING)
  bump(t, c, PILOT)
  const voided = t.send(ev('line.voided', { line_id: line.id, reason: 'Dropped' }, { check_id: c }))
  assert.deepEqual(kinds(voided), [['pKitchen', 'void']])
  assert.match(textOf(voided, 'pKitchen', 'void'), /V O I D/)
  assert.equal((textOf(voided, 'pKitchen', 'void').match(/Wings/g) || []).length, 1)
  assert.deepEqual(kitchenPrintJobs(t.orders, kcfg, at()).jobs, [])

  const t2 = till(kcfg)
  const c2 = openTable(t2)
  const line2 = wings()
  addAndSend(t2, c2, [line2, lineOf('Fries', uuid(), FOOD)])
  const voided2 = t2.send(ev('line.voided', { line_id: line2.id, reason: 'Changed mind' }, { check_id: c2 }))
  assert.deepEqual(kinds(voided2), [['pKitchen', 'void']], 'printed only at order in: one VOID too')
  bump(t2, c2, WING)
  const atPilot = bump(t2, c2, PILOT)
  assert.doesNotMatch(atPilot.map(j => toText(j.ops)).join('\n'), /Wings/, 'a voided dish never prints on the Pilot arrow')
  assert.equal(printsDue(t2.orders, kcfg, at()), false)
})

test('a dish printed before printed_via was kept counts as printed on every way (no reprint after the change)', () => {
  const kcfg = ownerCfg()
  const t = till(kcfg)
  const c = openTable(t)
  addAndSend(t, c, [wings()])
  // The old record: printed[sid] only.
  const item = t.orders[c].items[0]
  delete item.printed_via
  assert.ok(item.printed[KITCHEN])
  assert.deepEqual(bump(t, c, WING), [])
  assert.deepEqual(bump(t, c, PILOT), [], 'Pilot\'s bump prints nothing on an old record')
  assert.equal(printsDue(t.orders, kcfg, new Date(clock + 60 * 60_000).toISOString()), false)
})

test('two ways that both come by one run print the dish once on that run\'s ticket', () => {
  // Orders in -> Setter -> KITCHEN beside Orders in -> KITCHEN: a Setter
  // passes the dish straight through, so both ways come at send.
  const SET = uuid()
  const kcfg = ownerCfg({
    more: [{ id: SET, name: 'Got it', kind: 'setter', settings: {} }],
    flow: [link(null, SET), link(SET, KITCHEN)],
  })
  const t = till(kcfg)
  const c = openTable(t)
  const sent = addAndSend(t, c, [wings()])
  assert.deepEqual(kinds(sent), [['pKitchen', 'kitchen']])
  assert.equal((textOf(sent, 'pKitchen').match(/Wings/g) || []).length, 1, 'the dish is on the ticket once')
  assert.deepEqual(Object.keys(t.orders[c].items[0].printed_via[KITCHEN]).sort(), ['start', SET].sort(), 'both ways marked')
  assert.deepEqual(bump(t, c, WING), [])
  assert.deepEqual(kinds(bump(t, c, PILOT)), [['pKitchen', 'kitchen']], 'Pilot\'s way is still to print')
})

test('a Sleeper as one way in: the printer prints at send and again when the Sleeper wakes (the minute sweep)', () => {
  const SLEEP = uuid()
  const kcfg = {
    ...cfg,
    stations: byId([...Object.values(stations), { id: SLEEP, name: 'Hold 5', kind: 'sleeper', settings: { delay_mins: 5 } }]),
    flow: [link(null, SLEEP, ['section', FOOD]), link(SLEEP, KP), always(link(null, KP))],
  }
  const t = till(kcfg)
  const c = openTable(t)
  const sent = addAndSend(t, c, [lineOf('Salad', SALAD, FOOD)])
  assert.deepEqual(kinds(sent), [['pK', 'kitchen']], 'the Orders in way prints at once')
  assert.equal(printsDue(t.orders, kcfg, at()), false, 'the Sleeper still holds the other way')
  const wake = new Date(clock + 5 * 60_000 + 1000).toISOString()
  assert.equal(printsDue(t.orders, kcfg, wake), true)
  const due = kitchenPrintJobs(t.orders, kcfg, wake)
  assert.deepEqual(kinds(due.jobs), [['pK', 'kitchen']])
  assert.deepEqual(due.changed, [c])
  assert.equal(printsDue(t.orders, kcfg, new Date(Date.parse(wake) + 60_000).toISOString()), false)
})

test('a box after a printer still waits for every way into the printer', () => {
  const RUN = uuid()
  const kcfg = ownerCfg({ more: [{ id: RUN, name: 'Runner', kind: 'runner', settings: {} }], flow: [link(KITCHEN, RUN)] })
  const t = till(kcfg)
  const c = openTable(t)
  assert.equal(addAndSend(t, c, [wings()]).length, 1, 'printed on the Orders in way')
  const item = () => t.orders[c].items[0]
  assert.equal(nodeState(item(), KITCHEN, kcfg, at()), 'upcoming', 'the printer is not done until Pilot\'s way comes')
  assert.equal(nodeState(item(), RUN, kcfg, at()), 'upcoming')
  bump(t, c, WING)
  assert.equal(nodeState(item(), RUN, kcfg, at()), 'upcoming')
  bump(t, c, PILOT)
  assert.equal(nodeState(item(), KITCHEN, kcfg, at()), 'done')
  assert.equal(nodeState(item(), RUN, kcfg, at()), 'active', 'the runner gets it once every way has come')
})

test('a meal deal\'s parts print on the way they come by', () => {
  // The drink part goes straight to the printer; the burger part goes there
  // after the grill bumps it.
  const kcfg = {
    ...cfg,
    stations: byId([stations.GRILL, stations.KP]),
    flow: [link(null, GRILL, ['section', FOOD]), link(GRILL, KP), link(null, KP, ['section', DRINKS])],
  }
  const t = till(kcfg)
  const c = openTable(t)
  const meal = lineOf('Burger meal', MEAL, FOOD, { combo: [
    { step: 'Main', item_id: BURGER, section_id: FOOD, name: 'Burger', modifiers: [], upcharge: 0 },
    { step: 'Drink', item_id: COLA, section_id: DRINKS, name: 'Cola', modifiers: [], upcharge: 0 },
  ] })
  const sent = addAndSend(t, c, [meal])
  assert.deepEqual(kinds(sent), [['pK', 'kitchen']])
  assert.match(textOf(sent, 'pK'), /> Cola/)
  assert.doesNotMatch(textOf(sent, 'pK'), /> Burger/)
  const grill = bump(t, c, GRILL)
  assert.deepEqual(kinds(grill), [['pK', 'kitchen']])
  assert.match(textOf(grill, 'pK'), /> Burger/)
  assert.doesNotMatch(textOf(grill, 'pK'), /> Cola/)
})

test('a meal deal\'s VOID lists only the parts that printed at that printer', () => {
  // The drink part comes straight from Orders in; the burger part only once
  // the grill bumps it.
  const kcfg = {
    ...cfg,
    stations: byId([stations.GRILL, stations.KP]),
    flow: [link(null, GRILL, ['section', FOOD]), link(GRILL, KP), link(null, KP, ['section', DRINKS])],
  }
  const meal = extra => lineOf('Burger meal', MEAL, FOOD, { ...extra, combo: [
    { step: 'Main', item_id: BURGER, section_id: FOOD, name: 'Burger', modifiers: [], upcharge: 0 },
    { step: 'Drink', item_id: COLA, section_id: DRINKS, name: 'Cola', modifiers: [], upcharge: 0 },
  ] })
  const voidIt = (t, c, m) => t.send(ev('line.voided', { line_id: m.id, reason: 'Changed mind' }, { check_id: c }))

  // Voided before the grill bumps: only the drink printed here.
  const t = till(kcfg)
  const c = openTable(t)
  const m = meal()
  addAndSend(t, c, [m])
  const voided = voidIt(t, c, m)
  assert.deepEqual(kinds(voided), [['pK', 'void']])
  assert.match(textOf(voided, 'pK', 'void'), /> Cola/)
  assert.doesNotMatch(textOf(voided, 'pK', 'void'), /> Burger/, 'the burger never printed here')
  assert.equal(printsDue(t.orders, kcfg, at()), false)

  // Voided after the grill bumped: both parts printed, both voided.
  const t2 = till(kcfg)
  const c2 = openTable(t2)
  const m2 = meal()
  addAndSend(t2, c2, [m2])
  bump(t2, c2, GRILL)
  const voided2 = voidIt(t2, c2, m2)
  assert.deepEqual(kinds(voided2), [['pK', 'void']])
  assert.match(textOf(voided2, 'pK', 'void'), /> Burger/)
  assert.match(textOf(voided2, 'pK', 'void'), /> Cola/)

  // A held course: HOLD lists the drink (the Orders in way); voided before
  // it is fired, the VOID lists the drink only.
  const t3 = till(kcfg)
  const c3 = openTable(t3)
  const m3 = meal({ course_id: MAINS })
  const held = addAndSend(t3, c3, [m3], [MAINS])
  assert.match(textOf(held, 'pK'), /MAINS {2}- HOLD/)
  assert.match(textOf(held, 'pK'), /> Cola/)
  assert.doesNotMatch(textOf(held, 'pK'), /> Burger/)
  const voided3 = voidIt(t3, c3, m3)
  assert.deepEqual(kinds(voided3), [['pK', 'void']])
  assert.match(textOf(voided3, 'pK', 'void'), /> Cola/)
  assert.doesNotMatch(textOf(voided3, 'pK', 'void'), /> Burger/)

  // Printed before printed_via was kept (one print, with every part): the
  // VOID lists every part.
  const t4 = till(kcfg)
  const c4 = openTable(t4)
  const m4 = meal()
  addAndSend(t4, c4, [m4])
  delete t4.orders[c4].items[0].printed_via
  const voided4 = voidIt(t4, c4, m4)
  assert.match(textOf(voided4, 'pK', 'void'), /> Burger/)
  assert.match(textOf(voided4, 'pK', 'void'), /> Cola/)
})

// Check a dish's words come from printerPrints(): these say what it gives
// for a flow and that the kitchen prints just that.
const kindIn = kcfg => id => kcfg.stations[id]?.kind
const WINGS_TARGET = { item_id: WINGS, section_id: FOOD }

test('printerPrints(): a print per moment, so a way through a Setter prints with the Orders in way', () => {
  const owner = ownerCfg()
  assert.deepEqual(printerPrints(itemRoute(WINGS_TARGET, owner), KITCHEN, kindIn(owner)), [{ if: null, prints: [[[START]], [[PILOT]]] }],
    'the owner\'s flow: when sent, and again when Pilot bumps (two tickets, the test above)')
  const SET = uuid()
  const kcfg = ownerCfg({ more: [{ id: SET, name: 'Got it', kind: 'setter', settings: {} }], flow: [link(null, SET), link(SET, KITCHEN)] })
  const route = itemRoute(WINGS_TARGET, kcfg)
  assert.deepEqual([...route[KITCHEN]].sort(), [START, PILOT, SET].sort(), 'three ways in')
  assert.deepEqual(printerPrints(route, KITCHEN, kindIn(kcfg)), [{ if: null, prints: [[[START]], [[PILOT]]] }], 'but two prints')
  const t = till(kcfg)
  const c = openTable(t)
  assert.equal(addAndSend(t, c, [wings()]).length, 1)
  bump(t, c, WING)
  assert.equal(bump(t, c, PILOT).length, 1)
  assert.equal(t.printed.length, 2, 'two tickets, as printerPrints() says')
  // A printer after a printer comes when the first is done (all its ways).
  const K2 = uuid()
  const after = ownerCfg({ more: [{ id: K2, name: 'K2', kind: 'printer', settings: { printer_id: 'pK2' } }], flow: [link(KITCHEN, K2)] })
  assert.deepEqual(printerPrints(itemRoute(WINGS_TARGET, after), K2, kindIn(after)), [{ if: null, prints: [[[PILOT]]] }])
})

test('printerPrints(): a Splitter\'s stations are one or the other, as the kitchen keeps only the one it picks', () => {
  const SPLIT = uuid(), WING2 = uuid(), PASS2 = uuid()
  const more = [
    { id: SPLIT, name: 'Split', kind: 'balance', settings: {} },
    { id: WING2, name: 'Wingman 2', kind: 'prep', settings: {} },
    { id: PASS2, name: 'Pass 2', kind: 'expo', settings: {} },
  ]
  // The Splitter picks the station after the one it picked last.
  const splitCfg = (flow, last) => ({ ...cfg, stations: byId([...ownerStations, ...more]), flow, balance: { last: { [SPLIT]: last } } })
  const both = [link(null, SPLIT), link(SPLIT, WING), link(SPLIT, WING2), always(link(WING, KITCHEN)), always(link(WING2, KITCHEN))]
  const kcfg = splitCfg(both, WING2)
  const route = itemRoute(WINGS_TARGET, kcfg)
  assert.deepEqual([...route[KITCHEN]].sort(), [WING, WING2].sort(), 'the designer\'s way has both')
  assert.deepEqual(flowProblems(Object.values(kcfg.stations), both), [])
  assert.deepEqual(printerPrints(route, KITCHEN, kindIn(kcfg)), [{ if: null, prints: [[[WING, WING2]]] }], 'one print, at either')
  for (const [pick, last] of [[WING, WING2], [WING2, WING]]) {
    const t = till(splitCfg(both, last))
    const c = openTable(t)
    assert.deepEqual(addAndSend(t, c, [wings()]), [])
    assert.deepEqual(t.orders[c].items[0].route[KITCHEN], [pick], 'the kitchen keeps one way in')
    assert.deepEqual(kinds(bump(t, c, pick)), [['pKitchen', 'kitchen']])
    assert.equal(t.printed.length, 1)
    assert.equal(printsDue(t.orders, splitCfg(both, last), new Date(clock + 60 * 60_000).toISOString()), false)
  }

  // The two stations going on different ways: a print for each pick.
  const apart = [link(null, SPLIT), link(SPLIT, WING), link(SPLIT, WING2), always(link(WING, KITCHEN)), link(WING2, PASS2), always(link(PASS2, KITCHEN))]
  const said = printerPrints(itemRoute(WINGS_TARGET, splitCfg(apart, WING2)), KITCHEN, kindIn(kcfg))
  assert.deepEqual(said, [
    { if: { [SPLIT]: [WING] }, prints: [[[WING]]] },
    { if: { [SPLIT]: [WING2] }, prints: [[[PASS2]]] },
  ])
  const t = till(splitCfg(apart, WING))
  const c = openTable(t)
  addAndSend(t, c, [wings()])
  assert.deepEqual(bump(t, c, WING2), [], 'Wingman 2 picked: nothing at its bump')
  assert.deepEqual(kinds(bump(t, c, PASS2)), [['pKitchen', 'kitchen']])
  assert.equal(t.printed.length, 1)

  // Only one of them goes to the printer: the other pick doesn't print.
  const one = [link(null, SPLIT), link(SPLIT, WING), link(SPLIT, WING2), always(link(WING, KITCHEN))]
  assert.deepEqual(printerPrints(itemRoute(WINGS_TARGET, splitCfg(one, WING2)), KITCHEN, kindIn(kcfg)), [
    { if: { [SPLIT]: [WING] }, prints: [[[WING]]] },
    { if: { [SPLIT]: [WING2] }, prints: [] },
  ])
})

// A printer box's own ticket design (settings.design_id, its layout as
// cfg.stations[id].ticket_layout) and slips (layout.print_as, 28 Nov 2026).
const slipsLayout = how => ({ ...defaultLayout('kitchen'), print_as: how })
const venueLayout = () => {
  const l = defaultLayout('kitchen')
  return { ...l, blocks: [...l.blocks, { id: 'k9', type: 'text', opts: { text: 'VENUE DESIGN' } }] }
}
const withOwn = (base, own) => ({
  ...base,
  ticket_layout: venueLayout(),
  stations: Object.fromEntries(Object.entries(base.stations).map(([id, st]) => [id, own[id] ? { ...st, ticket_layout: own[id] } : st])),
})
const titles = (jobs, printer) => jobs.filter(j => j.printer_id === printer).map(j => j.title)
const texts = (jobs, printer) => jobs.filter(j => j.printer_id === printer).map(j => toText(j.ops))

test('printerLayout(): a box\'s own design, else the venue\'s, else the built-in one', () => {
  const own = slipsLayout('dish')
  const kcfg = withOwn(cfg, { [KP]: own })
  assert.equal(printerLayout(kcfg, KP), own)
  assert.equal(printerLayout(kcfg, BP), kcfg.ticket_layout, 'a box with no design of its own prints the venue\'s')
  assert.equal(printerLayout(cfg, BP), null, 'no designs at all: the built-in layout')
})

test('a box whose design prints a slip per dish: a job per slip, each with the order\'s header and slip n of m; HOLD, FIRE and VOID too', () => {
  const kcfg = withOwn(cfg, { [KP]: slipsLayout('dish') })
  const t = till(kcfg)
  const c = openTable(t)
  const salad = lineOf('Salad', SALAD, FOOD, { course_id: STARTERS })
  const padThai = lineOf('Pad Thai', PAD_THAI, FOOD, { course_id: MAINS })
  const cola = lineOf('Cola', COLA, DRINKS)
  const meal = lineOf('Burger meal', MEAL, FOOD, { combo: [
    { step: 'Main', item_id: BURGER, section_id: FOOD, name: 'Burger', modifiers: [], upcharge: 0 },
    { step: 'Drink', item_id: COLA, section_id: DRINKS, name: 'Cola', modifiers: [], upcharge: 0 },
  ] })
  const jobs = addAndSend(t, c, [salad, padThai, cola, meal], [MAINS])
  // The kitchen printer: the meal (no course), the salad, the held Pad Thai.
  assert.deepEqual(titles(jobs, 'pK'), ['Table 5 · slip 1 of 3', 'Table 5 · slip 2 of 3', 'Table 5 · slip 3 of 3'])
  assert.ok(jobs.filter(j => j.printer_id === 'pK').every(j => j.kind === 'kitchen' && j.station_id === KP && j.kitchen_order_id === c))
  const [mealSlip, saladSlip, heldSlip] = texts(jobs, 'pK')
  for (const [i, s] of [mealSlip, saladSlip, heldSlip].entries()) {
    assert.match(s, /KITCHEN PRINTER/)
    assert.match(s, /T A B L E {3}5/, 'every slip has the order title')
    assert.match(s, new RegExp('SLIP ' + (i + 1) + ' OF 3'))
    assert.doesNotMatch(s, /VENUE DESIGN/, 'the box\'s own design, not the venue\'s')
  }
  assert.match(mealSlip, /1 x Burger meal/)
  assert.match(mealSlip, /> Burger/, 'a meal deal\'s slip has the parts that come to this printer')
  assert.doesNotMatch(mealSlip, /> Cola/)
  assert.match(saladSlip, /STARTERS/)
  assert.doesNotMatch(saladSlip, /Pad Thai|Burger/)
  assert.match(heldSlip, /MAINS {2}- HOLD/)
  assert.match(heldSlip, /1 x Pad Thai/)
  // The bar printer has no design of its own: the venue's, one ticket.
  assert.deepEqual(titles(jobs, 'pB'), ['Table 5'])
  assert.match(texts(jobs, 'pB')[0], /VENUE DESIGN/)
  assert.match(texts(jobs, 'pB')[0], /1 x Cola/)
  assert.match(texts(jobs, 'pB')[0], /> Cola/)
  assert.doesNotMatch(texts(jobs, 'pB')[0], /SLIP/)

  // Firing the mains: a FIRE slip, counted on its own.
  const fired = t.send(ev('course.fired', { course_id: MAINS }, { check_id: c }))
  assert.deepEqual(fired.map(j => [j.printer_id, j.kind, j.title]), [['pK', 'fire', 'Fire Table 5 · slip 1 of 1']])
  assert.match(toText(fired[0].ops), /FIRE MAINS/)
  assert.match(toText(fired[0].ops), /SLIP 1 OF 1/)
  // Dishes added later: a new run, counted from 1 again.
  const later = addAndSend(t, c, [lineOf('Soup', uuid(), FOOD, { course_id: STARTERS }), lineOf('Bread', uuid(), FOOD, { course_id: STARTERS })])
  assert.deepEqual(titles(later, 'pK'), ['Table 5 · slip 1 of 2', 'Table 5 · slip 2 of 2'])
  // Voids: a VOID slip per dish.
  const voided = t.send(ev('line.voided', { line_id: salad.id, reason: 'Changed mind' }, { check_id: c }))
  assert.deepEqual(voided.map(j => [j.printer_id, j.kind, j.title]), [['pK', 'void', 'Void Table 5 · slip 1 of 1']])
  assert.match(toText(voided[0].ops), /V O I D/)
  assert.match(toText(voided[0].ops), /Salad/)
  assert.deepEqual(kitchenPrintJobs(t.orders, kcfg, at()).jobs, [], 'nothing prints twice')
})

test('a design printing a slip for each one: a slip per portion, VOID too', () => {
  const kcfg = withOwn(cfg, { [BP]: slipsLayout('each') })
  const t = till(kcfg)
  const c = openTable(t)
  const colas = lineOf('Cola', COLA, DRINKS, { qty: 2 })
  const jobs = addAndSend(t, c, [colas, lineOf('Lemonade', uuid(), DRINKS)])
  assert.deepEqual(titles(jobs, 'pB'), ['Table 5 · slip 1 of 3', 'Table 5 · slip 2 of 3', 'Table 5 · slip 3 of 3'])
  const [one, two, three] = texts(jobs, 'pB')
  assert.match(one, /1 x Cola/)
  assert.match(two, /1 x Cola/)
  assert.doesNotMatch(one + two, /2 x Cola/, 'two slips of 1 x Cola, never 2 x')
  assert.match(three, /1 x Lemonade/)
  const voided = t.send(ev('line.voided', { line_id: colas.id, reason: 'Spilt' }, { check_id: c }))
  assert.deepEqual(voided.map(j => j.title), ['Void Table 5 · slip 1 of 2', 'Void Table 5 · slip 2 of 2'])
  assert.ok(voided.every(j => /V O I D/.test(toText(j.ops)) && /1 x Cola/.test(toText(j.ops))))
})

test('an ALLERGY UPDATE stays one ticket for the order at a box printing slips', () => {
  const kcfg = withOwn(cfg, { [BP]: slipsLayout('dish') })
  const t = till(kcfg)
  const c = openTable(t)
  addAndSend(t, c, [lineOf('Cola', COLA, DRINKS), lineOf('Lemonade', uuid(), DRINKS)])
  const r = t.send(ev('check.allergy_set', { allergy: { allergens: [{ code: 'milk', name: 'Milk' }], diets: [], note: '' } }, { check_id: c }))
  assert.deepEqual(r.filter(j => j.printer_id === 'pB').map(j => [j.kind, j.title]), [['allergy', 'Allergy Table 5']])
  const text = toText(r.find(j => j.printer_id === 'pB').ops)
  assert.match(text, /A L L E R G Y {3}U P D A T E/)
  assert.doesNotMatch(text, /SLIP/)
})

test('a later way into the printer counts its own slips (the owner\'s flow: Orders in and Pilot)', () => {
  const kcfg = withOwn(ownerCfg(), { [KITCHEN]: slipsLayout('dish') })
  const t = till(kcfg)
  const c = openTable(t)
  const sent = addAndSend(t, c, [wings(), lineOf('Fries', uuid(), FOOD)])
  assert.deepEqual(titles(sent, 'pKitchen'), ['Table 5 · slip 1 of 2', 'Table 5 · slip 2 of 2'])
  assert.deepEqual(bump(t, c, WING), [])
  assert.deepEqual(titles(bump(t, c, PILOT), 'pKitchen'), ['Table 5 · slip 1 of 2', 'Table 5 · slip 2 of 2'], 'Pilot\'s bump prints its own 1 of 2, 2 of 2')
  assert.equal(printsDue(t.orders, kcfg, at()), false)
})

test('a printed dish says which closed station it skipped, a meal deal on its part, a VOID nothing', () => {
  // The grill is closed: food goes on to the pass, and its printer prints as the order is sent.
  const { [GRILL]: gone, ...open } = cfg.stations
  const shut = { ...cfg, stations: open, off: { [GRILL]: 'prep' }, off_names: { [GRILL]: 'Grill' }, flow: [link(null, KP), link(null, GRILL, ['item', PAD_THAI], ['item', BURGER]), link(null, PASS), link(GRILL, PASS)] }
  const t = till(shut), c = openTable(t)
  const pad = lineOf('Pad Thai', PAD_THAI, FOOD)
  const text = textOf(addAndSend(t, c, [pad, lineOf('Salad', SALAD, FOOD), lineOf('Burger meal', MEAL, FOOD, { combo: [{ item_id: BURGER, section_id: FOOD, name: 'Burger' }, { item_id: COLA, section_id: DRINKS, name: 'Cola' }] })]), 'pK')
  const rows = text.split('\n').map(x => x.trim()).filter(Boolean)
  const after = name => rows[rows.findIndex(r => r.includes(name)) + 1]
  assert.deepEqual([after('1 x Pad Thai'), after('> Burger')], ['! GRILL IS OFF', '! GRILL IS OFF'], text)
  assert.equal(rows.filter(r => r.includes('GRILL IS OFF')).length, 2, text)
  const voided = t.send(ev('line.voided', { line_id: pad.id, reason: 'Mistake' }, { check_id: c }))
  assert.doesNotMatch(textOf(voided, 'pK', 'void'), /GRILL/)
  assert.ok(gone)
})
