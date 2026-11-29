// Switching the kitchen flow as an event (kitchen.flow_switched, 29 Nov
// 2026): the shape and the rule (decideFlowSwitch()), the flow in use as the
// sequencer's state (withFlowInUse(), venueState().flow), switches counting
// from the next event, a kitchen that is off, held courses through a Splitter
// fired after a switch (shared out the way they were sent), the venue hub's
// copy (shared/pos/mirror.js) and the cloud deciding the same events alike,
// and what a kitchen screen shows (screenFlow(), waitingFlowSwitch(),
// flowSwitchNotice()). Review fixes: the hub keeping the flow it followed
// until its set-up has the cloud's (flowWaiting), switchNeedsSetup(),
// flowNoticeStep() between the hub and the cloud, flowReadyForScreens().
// Second review fixes: the hub's own switch coming back taken without a
// set-up load (ownSwitchTaken()), and a screen's first sync after starting
// compared with what it knew when it was turned off (flowBeforeSync()).
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import { ulid } from '../ids.js'
import { createSequencer } from '../sequencer.js'
import { createMirror } from '../mirror.js'
import { printJobKey } from '../printing.js'
import {
  KITCHEN_FLOW_SWITCH, KITCHEN_EVENTS, KITCHEN_DEVICE_EVENTS, KITCHEN_SERVER_EVENTS, kitchenEventProblem, kitchenOrdersTouched,
  applyKitchenEvent, flowInUse, withFlowInUse, decideFlowSwitch, FLOW_SWITCH_STALE_MINS, screenFlow, waitingFlowSwitch,
  flowSwitchNotice, onlineOrderId, balanceTicket, itemRoute,
  flowNoticeStep, flowReadyForScreens, flowEmptyText, FLOW_SWITCH_SETUP_CODES, flowBeforeSync,
} from '../kitchen.js'
import { createBench } from '../kitchenBench.js'

const uuid = () => globalThis.crypto.randomUUID()
const VENUE = uuid()
const HUB = uuid()
const ANNA = uuid()
const MAINS = uuid(), STARTERS = uuid()
const TABLE5 = uuid()
const WINGS = uuid(), SALAD = uuid(), FOOD = uuid()
const staffById = { [ANNA]: { id: ANNA, name: 'Anna', permissions: { transfer: true } } }

// Stations: a Splitter between two wok cooks, a grill, a fryer, the pass.
const SPLIT = uuid(), WOK1 = uuid(), WOK2 = uuid(), GRILL = uuid(), FRYER = uuid(), PASS = uuid(), PRINTER = uuid()
const st = (id, name, kind, settings = {}) => ({ id, name, kind, settings })
const stations = Object.fromEntries([
  st(SPLIT, 'Splitter', 'balance'), st(WOK1, 'Wok 1', 'prep'), st(WOK2, 'Wok 2', 'prep'),
  st(GRILL, 'Grill', 'prep'), st(FRYER, 'Fryer', 'prep'), st(PASS, 'Pass', 'expo'),
].map(s => [s.id, s]))
const link = (from, to, targets = []) => ({ id: uuid(), from, to, targets, exclude: false, always: false })

// Flow A shares between the woks; B has no Splitter; C has the Splitter feeding the grill and fryer.
const A = uuid(), B = uuid(), C = uuid(), EMPTY = uuid()
const flows = [
  { id: A, name: 'Wok way', links: [link(null, SPLIT), link(SPLIT, WOK1), link(SPLIT, WOK2), link(WOK1, PASS), link(WOK2, PASS)] },
  { id: B, name: 'Grill way', links: [link(null, GRILL), link(GRILL, PASS)] },
  { id: C, name: 'Grill and fryer', links: [link(null, SPLIT), link(SPLIT, GRILL), link(SPLIT, FRYER), link(GRILL, PASS), link(FRYER, PASS)] },
  { id: EMPTY, name: 'Not made yet', links: [] },
]
const kitchen = {
  enabled: true, stations, flows,
  courses: { [STARTERS]: { name: 'Starters', sort_order: 1 }, [MAINS]: { name: 'Mains', sort_order: 2 } },
  tables: { [TABLE5]: { label: '5' } }, staff: { [ANNA]: { name: 'Anna' } }, order_types: {}, revenue_streams: {}, prep_times: {},
}
const KDS = uuid(), KDS_OFF = uuid(), TILL = uuid()
const devices = {
  [KDS]: { short_code: 'K1', kind: 'kds', name: 'Pass screen', can_switch_flow: true },
  [KDS_OFF]: { short_code: 'K2', kind: 'kds', name: 'Grill screen', can_switch_flow: false },
  [TILL]: { short_code: 'T1', kind: 'terminal' },
}
const context = {
  staffById, print: { printers: {}, tables: {}, staff: {}, courses: {}, settings: {}, venue: { name: 'Ware' }, devices: {} },
  settings: { day_starts_at: '04:00' }, timezone: 'Europe/London', kitchen, devices,
}

let clock = Date.parse('2026-11-29T12:00:00Z')
const now = () => new Date(clock)
function ev(type, payload, { check_id = null, staff_id = ANNA, device_id = TILL } = {}) {
  clock += 1000
  return { id: ulid(clock), venue_id: VENUE, device_id, staff_id, check_id, type, payload, client_at: new Date(clock).toISOString() }
}
const sw = (flowId, { device_id = KDS, by } = {}) => ev(KITCHEN_FLOW_SWITCH, { flow_id: flowId, ...(by !== undefined ? { by } : {}) }, { device_id, staff_id: null })
const ok = r => { assert.ok(r.ok, r.error); return r }

function orderIn(n, item = WINGS) {
  const id = uuid()
  return ev('kitchen.order_in', { order: { id: onlineOrderId(id), order_id: id, number: String(n), items: [{ id: 'i' + n, item_id: item, section_id: FOOD, name: 'Dish ' + n, qty: 1 }] } }, { device_id: null, staff_id: null })
}
const way = o => Object.keys(o.items[0].route).sort()

/** A cloud: the sequencer over memory, keeping the flow in use as its state, and hub/sync as the API answers it. */
function memoryCloud(ctx = context) {
  const s = {
    events: [], byId: new Map(), rejections: new Map(), checks: new Map(), checkSeq: new Map(), orders: new Map(), orderSeq: new Map(),
    state: { last_seq: 0, numbers: {}, day: null, flow: null }, turns: {}, jobs: [], ctx,
  }
  let queue = Promise.resolve()
  const store = {
    run: (_v, fn) => (queue = queue.then(fn, fn)),
    findEvent: id => s.byId.get(id) || null,
    findRejection: id => s.rejections.get(id) || null,
    context: () => s.ctx,
    venueState: () => structuredClone(s.state),
    openDay: ({ business_date }) => { const d = { id: uuid(), business_date }; s.state.day = d; return d },
    loadChecks: ids => Object.fromEntries(ids.filter(id => s.checks.has(id)).map(id => [id, structuredClone(s.checks.get(id))])),
    openCheckCount: () => 0,
    saveEvent: e => { s.events.push(e); s.byId.set(e.id, e) },
    saveChecks: (changed, e) => { for (const [id, c] of Object.entries(changed)) { s.checks.set(id, structuredClone(c)); s.checkSeq.set(id, e.seq) } },
    saveJobs: (jobs, e) => { for (const j of jobs) s.jobs.push({ ...j, event_id: e.id }) },
    saveRejection: (e, error, code) => { s.rejections.set(e.id, { error, code }) },
    saveVenueState: v => { s.state.last_seq = v.last_seq; if (v.numbers) s.state.numbers = v.numbers; if (v.flow) s.state.flow = structuredClone(v.flow) },
    closeDay: () => { s.state.day = null },
    loadKitchenOrders: ids => Object.fromEntries(ids.filter(id => s.orders.has(id)).map(id => [id, structuredClone(s.orders.get(id))])),
    saveKitchenOrders: (changed, e) => { for (const [id, o] of Object.entries(changed)) { s.orders.set(id, structuredClone(o)); s.orderSeq.set(id, e.seq) } },
    saveKitchenLog: () => {},
    loadOpenKitchenOrders: () => Object.fromEntries([...s.orders].filter(([, o]) => ['active', 'ready'].includes(o.status)).map(([id, o]) => [id, structuredClone(o)])),
    loadBalanceTurns: () => ({ ...s.turns }),
    saveBalanceTurns: picks => { Object.assign(s.turns, picks) },
  }
  const seq = createSequencer(store)
  return {
    s, store, seq,
    submit: (e, at = now()) => seq.submit(structuredClone(e), { now: at }),
    /** The hub's upload decided again, each at the hub's time. */
    upload: async events => {
      const out = []
      for (const e of events) {
        const { hub_printed, hub_at, hub_jobs, ...raw } = e
        const r = await seq.submit(raw, { now: new Date(hub_at) })
        out.push({ id: e.id, ok: r.ok, seq: r.seq, duplicate: !!r.duplicate, error: r.error, code: r.code })
      }
      return out
    },
    sync: since => ({
      reset: !since, seq: s.state.last_seq,
      events: s.events.filter(e => e.seq > since).map(e => ({ id: e.id, seq: e.seq })),
      checks: [...s.checks.values()].filter(c => !since || s.checkSeq.get(c.id) > since).map(c => structuredClone(c)),
      kitchen: [...s.orders.values()].filter(o => !since || s.orderSeq.get(o.id) > since).map(o => ({ state: structuredClone(o), updated_at: now().toISOString() })),
      day: s.state.day, numbers: structuredClone(s.state.numbers), turns: { ...s.turns },
      flow: { ...(s.state.flow || { switched_at: null, switched_by: null }), id: flowInUse(s.ctx.kitchen, s.state.flow)?.id || null },
    }),
  }
}

test('the event: no order needed, its shape checked, nothing changes on an order, kept out of the device and server lists', () => {
  assert.ok(KITCHEN_EVENTS.includes(KITCHEN_FLOW_SWITCH))
  assert.ok(!KITCHEN_DEVICE_EVENTS.includes(KITCHEN_FLOW_SWITCH), 'not a live view or bench tap')
  assert.ok(!KITCHEN_SERVER_EVENTS.includes(KITCHEN_FLOW_SWITCH), 'kitchen screens may send it')
  assert.equal(kitchenEventProblem(sw(B)), null)
  assert.match(kitchenEventProblem(sw('nope')), /flow_id/)
  assert.match(kitchenEventProblem(sw(B, { by: 'Sam' })), /by/, 'a device never says who switched')
  assert.equal(kitchenEventProblem(sw(B, { device_id: null, by: 'sam@example.com' })), null)
  assert.match(kitchenEventProblem(sw(B, { device_id: null, by: 'x'.repeat(121) })), /by/)
  assert.deepEqual(kitchenOrdersTouched(sw(B)), [])
  const r = applyKitchenEvent({}, sw(B), withFlowInUse(kitchen, null))
  assert.deepEqual(r, { ok: true, orders: {}, log: [] }, 'a screen replaying its outbox passes over it')
})

test('the flow in use: the one named, else the first; a config without flows keeps its own', () => {
  assert.equal(flowInUse(kitchen, { id: B }).id, B)
  assert.equal(flowInUse(kitchen, { id: uuid() }).id, A, 'a flow gone: the first')
  assert.equal(flowInUse(kitchen, null).id, A, 'none named: the first')
  assert.equal(flowInUse({ flows: [] }, { id: B }), null)
  const k = withFlowInUse(kitchen, { id: B })
  assert.equal(k.flow_id, B)
  assert.deepEqual(k.flow, flows[1].links)
  assert.equal(kitchen.flow, undefined, 'the context itself is left alone')
  const fixed = { enabled: true, stations, flow: flows[0].links }
  assert.equal(withFlowInUse(fixed, { id: B }), fixed, 'a screen\'s or a test\'s config carries its own flow')
  assert.equal(withFlowInUse(null, { id: B }), null)
})

test('who may switch, and what it keeps', () => {
  const at = '2026-11-29T12:00:00.000Z'
  const with_ = (e, current = null, k = kitchen) => decideFlowSwitch({ ...e, received_at: at }, { kitchen: k, devices }, current)
  const mine = with_(sw(B))
  assert.deepEqual(mine.state, { id: B, switched_at: at, switched_by: 'Pass screen' }, 'switched at the event\'s own time, by the screen')
  assert.deepEqual(mine.flow, { id: B, name: 'Grill way', switched_at: at, switched_by: 'Pass screen', changed: true })
  const off = with_(sw(B, { device_id: KDS_OFF }))
  assert.equal(off.code, 'permission')
  assert.match(off.error, /Store tech/)
  assert.equal(with_(sw(B, { device_id: TILL })).code, 'permission', 'a till')
  assert.equal(with_(sw(B, { device_id: 'live:' + KDS })).code, 'permission', 'the live view is no device of the venue')
  const server = with_(sw(B, { device_id: null, by: 'sam@example.com' }))
  assert.equal(server.state.switched_by, 'sam@example.com', 'Store tech: the person')
  assert.equal(with_(sw(uuid())).code, 'flow', 'another venue\'s, another company\'s, or deleted')

  // Already in use: accepted, nothing changes; "the first" gets written down.
  const kept = { id: B, switched_at: '2026-11-29T11:00:00.000Z', switched_by: 'Anna' }
  const same = with_(sw(B), kept)
  assert.equal(same.state, null)
  assert.deepEqual(same.flow, { id: B, name: 'Grill way', switched_at: kept.switched_at, switched_by: 'Anna', changed: false })
  const first = with_(sw(A), null)
  assert.deepEqual(first.state, { id: A, switched_at: null, switched_by: null }, 'the first, now written down')
  assert.equal(first.flow.changed, false)

  // A screen can't put in use a flow that sends dishes nowhere here; Store tech can.
  assert.equal(with_(sw(EMPTY)).code, 'flow_empty')
  assert.match(with_(sw(EMPTY)).error, /Not made yet sends dishes nowhere/)
  assert.equal(with_(sw(EMPTY, { device_id: null, by: 'sam' })).ok, true)
  // Kept on a screen too long (no connection): switch again.
  const old = sw(B)
  const stale = decideFlowSwitch({ ...old, received_at: new Date(Date.parse(old.client_at) + (FLOW_SWITCH_STALE_MINS + 1) * 60_000).toISOString() }, { kitchen, devices }, null)
  assert.equal(stale.code, 'stale')
  assert.match(stale.error, /waited too long/)
  const fresh = decideFlowSwitch({ ...old, received_at: new Date(Date.parse(old.client_at) + 5 * 60_000).toISOString() }, { kitchen, devices }, null)
  assert.equal(fresh.ok, true)
})

test('the sequencer: a switch counts from the next event, is saved with a seq, and is decided at a kitchen that is off', async () => {
  const cloud = memoryCloud()
  const first = ok(await cloud.submit(orderIn(1)))
  const s = ok(await cloud.submit(sw(B)))
  assert.equal(s.flow.changed, true)
  assert.ok(s.seq > first.seq)
  const second = ok(await cloud.submit(orderIn(2)))
  assert.deepEqual(way(first.kitchen[Object.keys(first.kitchen)[0]]).includes(WOK1) || way(first.kitchen[Object.keys(first.kitchen)[0]]).includes(WOK2), true, 'before: the wok way')
  assert.deepEqual(way(second.kitchen[Object.keys(second.kitchen)[0]]), [GRILL, PASS].sort(), 'after: the grill way')
  assert.equal(cloud.s.state.flow.id, B)
  assert.equal(cloud.s.state.flow.switched_by, 'Pass screen')
  // One batch: a switch in the middle counts from the next event.
  const batch = await cloud.seq.submitAll([orderIn(3), sw(A), orderIn(4)].map(e => structuredClone(e)), { now: now() })
  assert.ok(batch.every(r => r.ok))
  const o3 = cloud.s.orders.get([...cloud.s.orders.keys()][2])
  const o4 = cloud.s.orders.get([...cloud.s.orders.keys()][3])
  assert.deepEqual(way(o3), [GRILL, PASS].sort())
  assert.ok(way(o4).includes(PASS) && (way(o4).includes(WOK1) || way(o4).includes(WOK2)))
  // The same flow again: accepted with a seq, changed false.
  const again = ok(await cloud.submit(sw(A)))
  assert.equal(again.flow.changed, false)
  assert.ok(again.seq > batch.at(-1).seq)
  // The same event sent twice: its first answer.
  const e = sw(B)
  ok(await cloud.submit(e))
  assert.equal((await cloud.submit(e)).duplicate, true)

  // A venue with no kitchen: a bump is refused, a switch decided.
  const off = memoryCloud({ ...context, kitchen: { enabled: false, stations: {}, flows: flows.map(f => ({ ...f, links: [] })) } })
  assert.equal((await off.submit(ev('kitchen.bumped', { order_id: ulid(), station_id: PASS }, { device_id: KDS, staff_id: null }))).code, 'kitchen_off')
  const offSwitch = ok(await off.submit(sw(B, { device_id: null, by: 'Store tech' })))
  assert.equal(offSwitch.flow.changed, true)
  assert.equal(off.s.state.flow.id, B)
})

/** Open a table, send a starter and a held main (both shared out by the Splitter in flow A). */
async function heldMain(submit) {
  const check = ulid()
  ok(await submit(ev('check.opened', { mode: 'table', table_id: TABLE5, number: 7 }, { check_id: check })))
  const starter = { id: ulid(), item_id: SALAD, section_id: FOOD, name: 'Salad', qty: 1, unit_price: 500, modifiers: [], vat_rate: 20, course_id: STARTERS }
  const main = { id: ulid(), item_id: WINGS, section_id: FOOD, name: 'Wings', qty: 1, unit_price: 900, modifiers: [], vat_rate: 20, course_id: MAINS }
  ok(await submit(ev('line.added', { line: starter }, { check_id: check })))
  ok(await submit(ev('line.added', { line: main }, { check_id: check })))
  const sent = ok(await submit(ev('lines.sent', { send_id: ulid(), line_ids: [starter.id, main.id], held_course_ids: [MAINS] }, { check_id: check })))
  return { check, starter, main, sent }
}

for (const [to, what] of [[B, 'a flow without the Splitter'], [C, 'a flow whose Splitter feeds other stations']]) {
  test('a held course fired after a switch to ' + what + ' is shared out the way it was sent, at the hub as in the cloud', async () => {
    const cloud = memoryCloud()
    const { check, main, sent } = await heldMain(e => cloud.submit(e))
    assert.ok(sent.kitchen[check].items.find(i => i.id === main.id).route[SPLIT], 'held: still through the Splitter')
    ok(await cloud.submit(sw(to)))
    const fired = ok(await cloud.submit(ev('course.fired', { course_id: MAINS }, { check_id: check })))
    const item = fired.kitchen[check].items.find(i => i.id === main.id)
    const at = Object.keys(item.route)
    assert.ok(!item.route[SPLIT], 'the Splitter is decided')
    assert.equal(at.filter(id => id === WOK1 || id === WOK2).length, 1, 'exactly one of the woks: ' + at)
    assert.ok(item.route[PASS], 'then the pass')
    assert.ok(!item.route[GRILL] && !item.route[FRYER], 'not the new flow\'s stations')

    // The same events decided by the venue hub, offline, then the copy rebuilt with a new set-up.
    const hub = createMirror({ hubId: HUB, context })
    await hub.ready
    for (const e of cloud.s.events) ok(await hub.submit(structuredClone(e), { now: new Date(e.received_at) }))
    const hubItem = hub.kitchenOrders().find(o => o.id === check).items.find(i => i.id === main.id)
    assert.deepEqual(hubItem.route, item.route, 'the hub sends it the same way')
    await hub.setContext(structuredClone(context))
    assert.deepEqual(hub.kitchenOrders().find(o => o.id === check).items.find(i => i.id === main.id).route, item.route, 'a set-up reload re-decides nothing differently')
  })
}

test('the hub offline: its switch counts there at once; the office switching meanwhile; the hub\'s counts last once it uploads', async () => {
  const cloud = memoryCloud()
  const hub = createMirror({ hubId: HUB, context })
  await hub.ready
  await hub.applyCloud(cloud.sync(0))
  assert.equal(hub.kitchenSync({}).flow.id, A, 'the first, named')
  const rev0 = hub.rev

  // The internet goes. A dish, a switch at the venue, another dish.
  const before = orderIn(11)
  ok(await hub.submit(before, { now: now() }))
  const s = ok(await hub.submit(sw(B), { now: now() }))
  assert.equal(s.flow.switched_by, 'Pass screen')
  assert.ok(hub.rev > rev0, 'screens polling the hub see it')
  const ks = hub.kitchenSync({ since: 0 })
  assert.equal(ks.flow.id, B)
  assert.equal(ks.flow.switched_by, 'Pass screen')
  const after = orderIn(12)
  ok(await hub.submit(after, { now: now() }))
  const hubAfter = hub.kitchenOrders().find(o => o.order_id === after.payload.order.order_id)
  assert.deepEqual(way(hubAfter), [GRILL, PASS].sort(), 'the hub routes by its switch')
  const hubSwitchAt = s.flow.switched_at

  // Meanwhile Store tech puts flow C in use in the cloud.
  const office = ok(await cloud.submit(sw(C, { device_id: null, by: 'sam@example.com' })))
  assert.equal(office.flow.changed, true)

  // The line is back: the hub's events go up in its order, then it follows.
  const results = await cloud.upload(hub.toSend())
  assert.ok(results.every(r => r.ok), JSON.stringify(results))
  await hub.confirm(results)
  await hub.applyCloud(cloud.sync(0))
  assert.equal(cloud.s.state.flow.id, B, 'decided later in the cloud: the venue\'s switch wins')
  assert.equal(cloud.s.state.flow.switched_at, hubSwitchAt, 'at the time the hub decided it')
  const cloudBefore = [...cloud.s.orders.values()].find(o => o.order_id === before.payload.order.order_id)
  const cloudAfter = [...cloud.s.orders.values()].find(o => o.order_id === after.payload.order.order_id)
  // Deciding twice: the dish the hub sent before its switch came after the
  // office's switch in the cloud, so it goes the office's way there.
  assert.equal(way(cloudBefore).filter(id => id === GRILL || id === FRYER).length, 1, 'sent before the hub\'s switch: the office\'s flow in the cloud')
  assert.deepEqual(way(cloudAfter), [GRILL, PASS].sort(), 'sent after it: the hub\'s flow, in the cloud too')
  assert.deepEqual(way(hub.kitchenOrders().find(o => o.order_id === before.payload.order.order_id)), way(cloudBefore), 'the hub follows the cloud')
  assert.equal(hub.status().pending, 0)
  assert.equal(hub.kitchenSync({}).flow.id, B, 'the hub agrees')
})

test('the cloud refusing the hub\'s switch takes it back at the hub, and dishes sent after it are decided again', async () => {
  const cloud = memoryCloud()
  const hub = createMirror({ hubId: HUB, context })
  await hub.ready
  await hub.applyCloud(cloud.sync(0))
  ok(await hub.submit(sw(B), { now: now() }))
  const after = orderIn(21)
  ok(await hub.submit(after, { now: now() }))
  assert.deepEqual(way(hub.kitchenOrders()[0]), [GRILL, PASS].sort())
  // Store tech turned the screen's switching off before the hub uploaded.
  cloud.s.ctx = { ...context, devices: { ...devices, [KDS]: { ...devices[KDS], can_switch_flow: false } } }
  const results = await cloud.upload(hub.toSend())
  assert.equal(results[0].ok, false)
  assert.equal(results[0].code, 'permission')
  await hub.confirm(results)
  assert.equal(hub.kitchenSync({}).flow.id, A, 'the view goes back')
  assert.ok(hub.status().conflicts.some(c => c.type === KITCHEN_FLOW_SWITCH), 'a conflict for a manager')
  const redecided = hub.kitchenOrders().find(o => o.order_id === after.payload.order.order_id)
  assert.ok(way(redecided).includes(WOK1) || way(redecided).includes(WOK2), 'the dish after it goes the wok way again')
})

test('a set-up reload never moves a pending dish; the snapshot keeps the flow; hub_jobs carry the printed keys', async () => {
  const cloud = memoryCloud()
  const hub = createMirror({ hubId: HUB, context })
  await hub.ready
  await hub.applyCloud(cloud.sync(0))
  const dish = orderIn(31)
  ok(await hub.submit(dish, { now: now() }))
  // Store tech switches to B in the cloud; the hub reloads its set-up before it follows.
  ok(await cloud.submit(sw(B, { device_id: null, by: 'sam' })))
  await hub.setContext(structuredClone(context))
  const pending = hub.kitchenOrders().find(o => o.order_id === dish.payload.order.order_id)
  assert.ok(way(pending).includes(WOK1) || way(pending).includes(WOK2), 'the set-up says nothing of the flow in use: the dish stays')
  // A restart: the view comes back with its flow.
  ok(await hub.submit(sw(C), { now: now() }))
  const again = createMirror({ hubId: HUB, snapshot: JSON.parse(JSON.stringify(hub.snapshot())) })
  await again.ready
  assert.equal(again.kitchenSync({}).flow.id, C)
  assert.equal(again.cloudFlow.id, A)

  // A ticket the hub printed is sent up by its key.
  const P1 = uuid()
  const withPrinter = {
    ...context,
    kitchen: {
      ...kitchen,
      stations: { ...stations, [PRINTER]: st(PRINTER, 'Grill printer', 'printer', { printer_id: P1 }) },
      flows: flows.map(f => (f.id === B ? { ...f, links: [...f.links, link(null, PRINTER)] } : f)),
    },
  }
  const printing = createMirror({ hubId: HUB, context: withPrinter })
  await printing.ready
  ok(await printing.submit(sw(B), { now: now() }))
  const r = ok(await printing.submit(orderIn(32), { now: now() }))
  assert.equal(r.jobs.length, 1)
  const up = printing.toSend().at(-1)
  assert.equal(up.hub_printed, true)
  assert.deepEqual(up.hub_jobs, [printJobKey(r.jobs[0])])
  assert.equal(printing.toSend()[0].hub_jobs, undefined, 'nothing printed for the switch')
})

test('a kitchen screen: the flow from its sync, a switch waiting, and what it says', () => {
  const config = { active_flow_id: A, flow_switched_at: '2026-11-29T10:00:00.000Z', flow_switched_by: 'Anna' }
  assert.deepEqual(screenFlow(null, config), { id: A, switched_at: config.flow_switched_at, switched_by: 'Anna' }, 'before its first sync: the config')
  const synced = { id: B, switched_at: '2026-11-29T11:00:00.000Z', switched_by: 'Pass screen' }
  assert.equal(screenFlow(synced, config), synced, 'then the sync')

  const bump = ev('kitchen.bumped', { order_id: ulid(), station_id: PASS }, { device_id: KDS, staff_id: null })
  assert.equal(waitingFlowSwitch([bump], A), null)
  const toB = sw(B)
  assert.equal(waitingFlowSwitch([toB, bump], A), toB)
  assert.equal(waitingFlowSwitch([toB], B), null, 'already in use: nothing waits')
  const toC = sw(C)
  assert.equal(waitingFlowSwitch([toB, bump, toC], A), toC, 'the last one')

  const names = { [A]: 'Wok way', [B]: 'Grill way', [C]: 'Grill and fryer' }
  const a = { id: A, switched_at: '2026-11-29T09:00:00.000Z', switched_by: 'Anna' }
  const b = { id: B, switched_at: '2026-11-29T10:00:00.000Z', switched_by: 'Pass screen' }
  assert.equal(flowSwitchNotice(a, a, { names }), null)
  assert.equal(flowSwitchNotice(null, b, { names }), null)
  assert.equal(flowSwitchNotice(a, b, { names }), 'Kitchen flow now: Grill way (Pass screen)')
  assert.equal(flowSwitchNotice(b, a, { names, seen: [a] }), 'Kitchen flow back to Wok way: the switch to Grill way wasn\'t kept')
  assert.equal(flowSwitchNotice(b, { ...a, switched_at: '2026-11-29T12:00:00.000Z', switched_by: 'sam' }, { names, seen: [a] }), 'Kitchen flow now: Wok way (sam)', 'switched again later: not "back"')
  assert.match(flowSwitchNotice(b, a, { names, hubGone: true }), /venue hub isn't answering/)
})

test('a Splitter shares dishes sent under two flows each between the stations of its own way', () => {
  const target = { item_id: WINGS, section_id: FOOD }
  const viaA = withFlowInUse(kitchen, { id: A })
  const viaC = withFlowInUse(kitchen, { id: C })
  const one = { id: 'a', qty: 1, item_id: WINGS, route: itemRoute(target, viaA) }
  const two = { id: 'b', qty: 1, item_id: WINGS, route: itemRoute(target, viaC) }
  assert.ok(one.route[SPLIT] && two.route[SPLIT])
  const picks = {}
  balanceTicket([one, two], { ...withFlowInUse(kitchen, { id: B }), balance: { open: {}, recent: {}, last: {}, picks } }, now().toISOString())
  assert.equal(Object.keys(one.route).filter(id => id === WOK1 || id === WOK2).length, 1, 'the first between the woks')
  assert.equal(Object.keys(two.route).filter(id => id === GRILL || id === FRYER).length, 1, 'the second between the grill and the fryer')
  assert.ok(one.route[PASS] && two.route[PASS])
  assert.ok(picks[SPLIT], 'the box\'s last pick is kept')
})

// ── Review fixes (29 Nov 2026) ──────────────────────────────────
// The hub's set-up behind the cloud's (a flow made or given links in the
// office moments ago), what a kitchen screen says between the hub and the
// cloud, and Not ready by the sequencer's own rule.

const NEW = uuid()
const withNew = (links = [link(null, FRYER), link(FRYER, PASS)]) => ({ ...context, kitchen: { ...kitchen, flows: [...flows, { id: NEW, name: 'Fryer way', links }] } })
const hubOrder = (hub, e) => hub.kitchenOrders().find(o => o.order_id === e.payload.order.order_id)

test('an office switch to a flow the hub\'s set-up hasn\'t got: the hub keeps the flow it followed, never the first, until a set-up has it', async () => {
  const cloud = memoryCloud()
  const hub = createMirror({ hubId: HUB, context })
  await hub.ready
  ok(await cloud.submit(sw(B, { device_id: null, by: 'anna@example.com' })))
  await hub.applyCloud(cloud.sync(0))
  assert.equal(hub.kitchenSync({}).flow.id, B)
  // Store tech makes Fryer way, draws it and puts it in use before the hub's next set-up.
  cloud.s.ctx = withNew()
  const office = ok(await cloud.submit(sw(NEW, { device_id: null, by: 'sam@example.com' })))
  await hub.applyCloud(cloud.sync(0))
  const held = hub.kitchenSync({}).flow
  assert.equal(held.id, B, 'the flow it followed: not Wok way, the first')
  assert.equal(held.switched_by, 'anna@example.com', 'stamped as that switch, not the new one')
  assert.equal(hub.flowWaiting.id, NEW)
  assert.equal(hub.cloudFlow.id, NEW, 'the cloud\'s as last said')
  assert.equal(hub.flowFollowed.id, B)
  const dish = orderIn(41)
  ok(await hub.submit(dish, { now: now() }))
  assert.deepEqual(way(hubOrder(hub, dish)), [GRILL, PASS].sort(), 'dishes at the hub go the way it followed')
  // A restart keeps the wait.
  const again = createMirror({ hubId: HUB, snapshot: JSON.parse(JSON.stringify(hub.snapshot())) })
  await again.ready
  assert.equal(again.flowWaiting.id, NEW)
  assert.equal(again.kitchenSync({}).flow.id, B)
  // Told the set-up isn't ready (it didn't load): still waiting, even with the flow known.
  await hub.setContext(withNew())
  await hub.applyCloud(cloud.sync(0), { setupReady: false })
  assert.equal(hub.kitchenSync({}).flow.id, B)
  // Loaded after the switch: taken, with the office's stamp; the pending dish is decided again as the cloud will.
  await hub.applyCloud(cloud.sync(0))
  assert.equal(hub.flowWaiting, null)
  assert.deepEqual(hub.kitchenSync({}).flow, { id: NEW, switched_at: office.flow.switched_at, switched_by: 'sam@example.com' })
  const next = orderIn(42)
  ok(await hub.submit(next, { now: now() }))
  assert.deepEqual(way(hubOrder(hub, next)), [FRYER, PASS].sort(), 'then the new flow\'s way')
  const results = await cloud.upload(hub.toSend())
  assert.ok(results.every(r => r.ok))
  const cloudDish = [...cloud.s.orders.values()].find(o => o.order_id === dish.payload.order.order_id)
  assert.deepEqual(way(hubOrder(hub, dish)), way(cloudDish), 'the hub and the cloud agree on the dish sent while it waited')
})

test('an office switch to a flow whose links the hub has from before waits for a set-up loaded after it', async () => {
  const cloud = memoryCloud(withNew())
  // The hub loaded the set-up while Fryer way had no links yet.
  const hub = createMirror({ hubId: HUB, context: withNew([]) })
  await hub.ready
  await hub.applyCloud(cloud.sync(0))
  ok(await cloud.submit(sw(NEW, { device_id: null, by: 'sam' })))
  await hub.applyCloud(cloud.sync(0), { setupReady: false })
  assert.equal(hub.kitchenSync({}).flow.id, A, 'not along Fryer way\'s links from before (none)')
  const dish = orderIn(43)
  ok(await hub.submit(dish, { now: now() }))
  assert.ok(way(hubOrder(hub, dish)).includes(PASS), 'the dish goes somewhere')
  await hub.setContext(withNew())
  await hub.applyCloud(cloud.sync(0))
  assert.equal(hub.kitchenSync({}).flow.id, NEW)
  assert.deepEqual(way(hubOrder(hub, dish)), [FRYER, PASS].sort(), 'decided again with the links as they are')
})

test('a screen\'s switch the hub\'s set-up can\'t decide yet is asked about first, by the sequencer\'s own rule', async () => {
  // The hub's set-up: Fryer way without its links, the Grill screen not allowed to switch.
  const hub = createMirror({ hubId: HUB, context: withNew([]) })
  await hub.ready
  assert.deepEqual(await hub.switchNeedsSetup(sw(uuid()), now()), { error: 'Kitchen flow not found', code: 'flow' }, 'a flow made since')
  assert.equal((await hub.switchNeedsSetup(sw(NEW), now())).code, 'flow_empty', 'links drawn since')
  assert.equal((await hub.switchNeedsSetup(sw(B, { device_id: KDS_OFF }), now())).code, 'permission', 'a screen allowed since')
  assert.equal(await hub.switchNeedsSetup(sw(B), now()), null, 'decided as it is')
  const old = sw(B)
  old.client_at = new Date(clock - (FLOW_SWITCH_STALE_MINS + 5) * 60_000).toISOString()
  assert.equal(await hub.switchNeedsSetup(old, now()), null, 'waited too long: no set-up changes that')
  assert.equal(await hub.switchNeedsSetup(orderIn(44), now()), null, 'only switches')
  assert.equal(hub.status().pending, 0, 'asking changes nothing')
  assert.equal(hub.kitchenSync({}).flow.id, A)
  for (const code of ['flow', 'flow_empty', 'permission']) assert.ok(FLOW_SWITCH_SETUP_CODES.includes(code))
  // The set-up the cloud has: the same switch is taken.
  await hub.setContext(withNew())
  assert.equal(await hub.switchNeedsSetup(sw(NEW), now()), null)
  ok(await hub.submit(sw(NEW), { now: now() }))
  assert.equal(hub.kitchenSync({}).flow.id, NEW)
})

test('what a kitchen screen says between the hub and the cloud: back through another source is no switch not kept', () => {
  const names = { [A]: 'Main flow', [B]: 'Grill down' }
  const s0 = { id: A, switched_at: '2026-11-29T10:00:00.000Z', switched_by: 'Anna' }
  const s1 = { id: B, switched_at: '2026-11-29T12:10:00.000Z', switched_by: 'Grill' }
  const viaHub = 'hub:' + HUB
  let seen = []
  const step = (prev, next, from, to) => {
    const r = flowNoticeStep(seen, prev, next, { names, from, to })
    seen = r.seen
    return r.text
  }
  // Switched through the hub; the hub stops answering; its switch counts once it is back.
  assert.equal(step(s0, s1, viaHub, viaHub), 'Kitchen flow now: Grill down (Grill)')
  assert.match(step(s1, s0, viaHub, 'cloud'), /^Kitchen flow now: Main flow\. The venue hub isn't answering/)
  assert.equal(step(s0, s1, 'cloud', 'cloud'), 'Kitchen flow now: Grill down (Grill)', 'the cloud took the hub\'s switch: who switched, not "wasn\'t kept"')
  // Or the screen goes back to the hub.
  seen = []
  step(s0, s1, viaHub, viaHub)
  step(s1, s0, viaHub, 'cloud')
  assert.equal(step(s0, s1, 'cloud', viaHub), 'Kitchen flow now: Grill down (Grill)', 'the hub answers again')
  // A call to the hub timed out once (to the cloud and back, the flow the same), then a switch.
  seen = []
  step(s0, s1, viaHub, viaHub)
  step(s1, s1, viaHub, 'cloud')
  step(s1, s1, 'cloud', viaHub)
  assert.equal(step(s1, s0, viaHub, viaHub), 'Kitchen flow now: Main flow (Anna)', 'states seen before the detour are not compared')
  // The hub took back a switch the cloud refused: still said.
  seen = []
  step(s0, s1, viaHub, viaHub)
  assert.equal(step(s1, s0, viaHub, viaHub), 'Kitchen flow back to Main flow: the switch to Grill down wasn\'t kept')
  // Nothing moved: nothing said.
  assert.equal(flowNoticeStep(seen, s0, s0, { names, from: viaHub, to: viaHub }).text, null)
  assert.deepEqual(flowNoticeStep([s0], s1, s1, { names, from: viaHub, to: 'cloud' }).seen, [], 'another source: what was seen goes')
})

test('Not ready on a kitchen screen is the sequencer\'s own rule: a flow with no link from Orders in', () => {
  // Half drawn: Grill to Pass, no arrow from Orders in yet.
  const late = { id: uuid(), name: 'Late', links: [link(GRILL, PASS)] }
  assert.equal(flowReadyForScreens(late, true), false, 'stations in it, none reached')
  assert.equal(flowReadyForScreens(flows[1], true), true)
  assert.equal(flowReadyForScreens({ links: [] }, false), true, 'a kitchen that is off')
  const k = { ...kitchen, flows: [...flows, late] }
  const at = now().toISOString()
  const refused = decideFlowSwitch({ ...sw(late.id), received_at: at }, { kitchen: k, devices }, null)
  assert.deepEqual(refused, { ok: false, error: flowEmptyText('Late'), code: 'flow_empty' })
  assert.equal(decideFlowSwitch({ ...sw(late.id), received_at: at }, { kitchen: { ...k, enabled: false }, devices }, null).ok, true)
  // The test bench's screens get the same word, from the rule it decides switches with.
  const data = {
    venue: { id: VENUE, name: 'Ware' }, settings: {},
    stations: Object.values(stations),
    flows: [...flows, late].map(f => ({ id: f.id, name: f.name, station_ids: [...new Set(f.links.map(l => l.to))], links: f.links })),
    active_flow_id: A, items: {}, section_items: {},
  }
  const shown = createBench(data, { now: () => at }).screenConfig({ id: KDS, name: 'Pass screen', settings: {} }).flows
  assert.deepEqual(Object.fromEntries(shown.map(f => [f.name, f.ready])), { 'Wok way': true, 'Grill way': true, 'Grill and fryer': true, 'Not made yet': false, Late: false })
  assert.deepEqual(shown.find(f => f.name === 'Late').station_ids, [PASS], 'the old test (stations in it) offered Switch')
})

// Second review fixes (29 Nov 2026).
test('the hub\'s own switch coming back from the cloud is followed whether the set-up loaded or not; one not taken yet still counts on top', async () => {
  const cloud = memoryCloud()
  const hub = createMirror({ hubId: HUB, context })
  await hub.ready
  await hub.applyCloud(cloud.sync(0))
  // Offline: the Pass screen switches to the Grill way, then to Grill and fryer.
  const first = ok(await hub.submit(sw(B), { now: now() }))
  const second = ok(await hub.submit(sw(C), { now: now() }))
  // The line is back: the first goes up, the second only after the hub follows.
  const [up] = hub.toSend()
  const results = await cloud.upload([up])
  assert.ok(results[0].ok, results[0].error)
  await hub.confirm(results)
  // The set-up didn't load (venue.js follow()): the hub's own switch is followed all the same.
  await hub.applyCloud(cloud.sync(0), { setupReady: false })
  assert.equal(hub.flowWaiting, null, 'nothing waits: the hub decided this switch with its own set-up')
  assert.deepEqual(hub.flowFollowed, { id: B, switched_at: first.flow.switched_at, switched_by: 'Pass screen' })
  assert.deepEqual(hub.kitchenSync({}).flow, { id: C, switched_at: second.flow.switched_at, switched_by: 'Pass screen' }, 'the second on top, as decided')
  const dish = orderIn(51)
  ok(await hub.submit(dish, { now: now() }))
  // Everything else goes up; still no set-up load.
  const rest = await cloud.upload(hub.toSend())
  assert.ok(rest.every(r => r.ok), JSON.stringify(rest))
  await hub.confirm(rest)
  await hub.applyCloud(cloud.sync(0), { setupReady: false })
  assert.equal(hub.status().pending, 0)
  assert.equal(hub.flowWaiting, null)
  assert.deepEqual(hub.kitchenSync({}).flow, { id: C, switched_at: second.flow.switched_at, switched_by: 'Pass screen' })
  const cloudDish = [...cloud.s.orders.values()].find(o => o.order_id === dish.payload.order.order_id)
  assert.ok(way(cloudDish).includes(PASS) && way(cloudDish).some(id => id === GRILL || id === FRYER), 'Grill and fryer\'s way')
  assert.deepEqual(way(hubOrder(hub, dish)), way(cloudDish), 'the hub and the cloud agree')
  // An office switch is not the hub's own: it still waits for a set-up loaded after it.
  ok(await cloud.submit(sw(A, { device_id: null, by: 'sam@example.com' })))
  await hub.applyCloud(cloud.sync(0), { setupReady: false })
  assert.equal(hub.flowWaiting?.id, A)
  assert.equal(hub.kitchenSync({}).flow.id, C)
})

test('a switch the hub took that the cloud refused is no switch of its own to follow: the cloud\'s flow still waits for the set-up', async () => {
  const cloud = memoryCloud()
  const hub = createMirror({ hubId: HUB, context })
  await hub.ready
  await hub.applyCloud(cloud.sync(0))
  ok(await hub.submit(sw(B), { now: now() }))
  // Meanwhile the office puts Grill and fryer in use and turns the screen's switching off.
  ok(await cloud.submit(sw(C, { device_id: null, by: 'sam@example.com' })))
  cloud.s.ctx = { ...context, devices: { ...devices, [KDS]: { ...devices[KDS], can_switch_flow: false } } }
  const results = await cloud.upload(hub.toSend())
  assert.equal(results[0].code, 'permission')
  await hub.confirm(results)
  await hub.applyCloud(cloud.sync(0), { setupReady: false })
  assert.equal(hub.flowWaiting?.id, C, 'the office\'s switch waits for the set-up')
  assert.equal(hub.kitchenSync({}).flow.id, A, 'the flow it followed')
})

test('a kitchen screen turned on after a switch says the flow changed and who changed it, from what it knew when it was turned off', () => {
  const names = { [A]: 'Breakfast', [B]: 'Lunch' }
  const breakfast = { id: A, switched_at: '2026-11-29T06:00:00.000Z', switched_by: 'Anna' }
  const lunch = { id: B, switched_at: '2026-11-29T10:55:00.000Z', switched_by: 'manager@example.com' }
  // The screen's saved sync (or, from before, its saved config) said Breakfast; the first sync brings Lunch.
  const config = { active_flow_id: A, flow_switched_at: breakfast.switched_at, flow_switched_by: 'Anna' }
  for (const started of [screenFlow(breakfast, null), screenFlow(null, config)]) {
    const prev = flowBeforeSync({ first: true, started, now: screenFlow(null, { active_flow_id: B }) })
    assert.deepEqual(prev, started, 'not the config loaded again at start')
    assert.equal(flowNoticeStep([], prev, lunch, { names, from: 'cloud', to: 'cloud' }).text, 'Kitchen flow now: Lunch (manager@example.com)')
  }
  // Nothing switched while it was off: nothing said.
  assert.equal(flowNoticeStep([], flowBeforeSync({ first: true, started: lunch, now: lunch }), lunch, { names }).text, null)
  // Off while connected to the venue hub, on with the hub not answering: says so.
  const viaHub = 'hub:' + HUB
  assert.match(flowNoticeStep([], flowBeforeSync({ first: true, started: lunch }), breakfast, { names, from: viaHub, to: 'cloud' }).text, /^Kitchen flow now: Breakfast\. The venue hub isn't answering/)
  // A screen just linked, the bench, the live view: it knew no flow, so nothing to compare.
  const fresh = flowBeforeSync({ first: true, started: screenFlow(null, null), now: breakfast })
  assert.equal(fresh, null)
  assert.deepEqual(flowNoticeStep([], fresh, lunch, { names }), { text: null, seen: [] })
  // Every later sync compares with the flow it has.
  assert.deepEqual(flowBeforeSync({ first: false, started: breakfast, now: lunch }), lunch)
  assert.equal(flowBeforeSync({}), null)
})
