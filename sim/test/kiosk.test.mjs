// Kiosk orders (docs/SIMULATOR.md 9.4 story 5, S3a): the plan's kiosk orders,
// the scenario's keys, the kiosk's addresses and planned calls, its queue
// (one guest at a time: two overlapping orders on one kiosk are served one
// after the other, and no second card payment starts before the first
// order's events have gone), a decline that is not tried again sending
// nothing, the counter taking the cash, and the report's counts.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPlan, planHash, planRun } from '../lib/plan.mjs'
import { loadScenario, outcomeFloor, scenarioProblems } from '../lib/scenario.mjs'
import { hasKiosk, kioskCount } from '../lib/setup.mjs'
import { K, placeOf, plannedPeaks, venueAddresses } from '../lib/addresses.mjs'
import { cardResults, kioskBasket, kioskGuest, kioskOrderType, makeKioskQueue } from '../lib/actors/kiosk.mjs'
import { expectedChannels, expectedDay, kioskPlaced, kioskWaits, makeLedger } from '../lib/ledger.mjs'
import { kioskCounts } from '../lib/report.mjs'
import { ulid } from '../lib/events.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const scen = name => path.join(here, '..', 'scenarios', name)
const small = loadScenario(scen('s1-small.json'))
const chainSmall = loadScenario(scen('chain-small.json'))
const KIOSK_CFG = { card: 0.7, decline: 0.3, retry: 0.5, basket: [1, 3] }
const withKiosk = (s, kiosk = 8, cfg = KIOSK_CFG, kiosks = 1) => ({
  ...s, guests: { ...s.guests, kiosk }, kiosk: cfg, devices: { ...(s.devices || {}), kiosks },
})
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// ── The plan ──

test('a scenario without kiosk keys keeps its plan and hash', () => {
  assert.equal(planHash(buildPlan(small, '42')), '4a3f0097be87d860')
  assert.equal(planRun(chainSmall, '42').hash, '5325ad4512978b5f')
  assert.equal('kiosk' in buildPlan(small, '42'), false, 'no kiosk key on a plan that has none')
  assert.equal('kiosk' in buildPlan({ ...small, guests: { ...small.guests, kiosk: 0 } }, '42'), false)
})

test('kiosk orders: same seed, same orders; on forks of their own, so the rest of the plan does not move', () => {
  const s = withKiosk(small)
  const a = buildPlan(s, '42'), b = buildPlan(s, '42')
  assert.deepEqual(a, b)
  assert.notEqual(planHash(buildPlan(s, '43')), planHash(a))
  const plain = buildPlan(small, '42')
  for (const k of ['guests', 'walkIns', 'counter']) assert.deepEqual(a[k], plain[k], k + ' are as without kiosk orders')
  assert.equal(a.kiosk.length, 8)
  // Online orders and kiosk orders do not move each other.
  const both = buildPlan({ ...s, guests: { ...s.guests, online: 5 }, online: { pay_at_venue: 0.5, demo_fail: 0, basket: [1, 2] } }, '42')
  assert.deepEqual(both.kiosk, a.kiosk)
})

test('each kiosk order is in the service, on a kiosk the venue has, its method and payment planned', () => {
  const s = withKiosk(small, 60, KIOSK_CFG, 2)
  const names = new Set(small.menu.sections.flatMap(x => x.items.map(d => d.name)))
  const [opens, closes] = [small.service.opens, small.service.closes].map(t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)))
  const p = buildPlan(s, 'kiosk')
  assert.deepEqual(p.kiosk.map(o => o.n).sort((x, y) => x - y), Array.from({ length: 60 }, (_, i) => i + 1))
  for (let i = 1; i < p.kiosk.length; i++) assert.ok(p.kiosk[i - 1].at <= p.kiosk[i].at, 'sorted by time')
  for (const o of p.kiosk) {
    assert.ok(o.at >= opens && o.at <= closes - 30)
    assert.ok([0, 1].includes(o.kiosk))
    const dishes = o.lines.reduce((t, l) => t + l.qty, 0)
    assert.ok(dishes >= 1 && dishes <= 3, 'basket of 1 to 3')
    assert.ok(o.lines.every(l => names.has(l.dish)))
    assert.ok(['card', 'counter'].includes(o.method))
    if (o.method === 'card') {
      assert.equal(typeof o.decline, 'boolean')
      assert.equal('retry' in o, o.decline, 'retry only when the first tap is declined')
      assert.equal('walk' in o, false)
    } else {
      assert.ok(o.walk >= 1 && o.walk <= 3)
      assert.ok(o.server >= 0 && o.server < small.staff.servers.length)
      assert.equal('decline' in o, false)
    }
    assert.ok(['items', 'bump'].includes(o.kitchen[0]))
    assert.equal(o.cook.length, 1)
  }
  assert.ok(p.kiosk.some(o => o.method === 'card') && p.kiosk.some(o => o.method === 'counter'), 'both methods drawn')
  assert.ok(p.kiosk.some(o => o.decline && o.retry) && p.kiosk.some(o => o.decline && !o.retry), 'retried and left')
  assert.ok(p.kiosk.some(o => o.kiosk === 1), 'the second kiosk is used')
  const allCard = buildPlan(withKiosk(small, 20, { card: 1, decline: 0, retry: 0, basket: [2, 2] }), 'x').kiosk
  assert.ok(allCard.every(o => o.method === 'card' && !o.decline && o.lines.reduce((t, l) => t + l.qty, 0) === 2))
})

// ── The scenario ──

test('the scenario\'s kiosk keys: valid, and each problem named', () => {
  assert.deepEqual(scenarioProblems(withKiosk(small)), [])
  const problems = s => scenarioProblems(s).join(' | ')
  assert.match(problems({ ...small, guests: { ...small.guests, kiosk: 2 } }), /kiosk is an object/)
  assert.match(problems(withKiosk(small, 2, { ...KIOSK_CFG, card: 2 })), /kiosk.card/)
  assert.match(problems(withKiosk(small, 2, { ...KIOSK_CFG, decline: -1 })), /kiosk.decline/)
  assert.match(problems(withKiosk(small, 2, { ...KIOSK_CFG, retry: 'yes' })), /kiosk.retry/)
  assert.match(problems(withKiosk(small, 2, { ...KIOSK_CFG, basket: [3, 2] })), /kiosk.basket/)
  assert.match(problems({ ...withKiosk(small), guests: { ...small.guests, kiosk: 1.5 } }), /guests.kiosk is a whole number/)
  assert.match(problems(withKiosk(small, 2, KIOSK_CFG, 5)), /devices.kiosks is 0 to 4/)
  assert.match(problems(withKiosk(small, 2, KIOSK_CFG, 0)), /devices.kiosks is at least 1/)
  assert.match(problems({ ...withKiosk(small, 2), expect: { min_kiosk_orders: 3 } }), /min_kiosk_orders is at most/)
  assert.match(problems(withKiosk(small, 600)), /at most 500 checks a venue/)
})

test('the kiosk floor: at least one order placed when any guest orders at a kiosk', () => {
  assert.equal(outcomeFloor(small).min_kiosk_orders, 0)
  assert.equal(outcomeFloor(withKiosk(small)).min_kiosk_orders, 1)
  assert.equal(outcomeFloor({ ...withKiosk(small), expect: { min_kiosk_orders: 5 } }).min_kiosk_orders, 5)
})

test('how many kiosks a venue has: the template\'s, one by default, none without kiosk guests', () => {
  assert.equal(hasKiosk(small), false)
  assert.equal(kioskCount(small), 0)
  assert.equal(kioskCount({ ...small, devices: { kiosks: 2 } }), 0, 'no kiosk guests, no kiosk')
  assert.equal(kioskCount({ ...withKiosk(small), devices: {} }), 1)
  assert.equal(kioskCount(withKiosk(small, 4, KIOSK_CFG, 2)), 2)
})

// ── Addresses and planned calls ──

test('kiosks sit at places 35 to 38 of the venue\'s block, clear of the kitchen and the spare pool', () => {
  assert.equal(K.kiosk, 35)
  assert.ok(K.kiosk > K.kitchen && K.kiosk + 3 < K.spare)
  const { names } = venueAddresses(3, { devices: { tills: 2, counters: 1, kiosks: 2 } })
  assert.deepEqual(names.kiosk, [placeOf(3, 35)])
  assert.deepEqual(names['kiosk-2'], [placeOf(3, 36)])
  assert.equal(placeOf(3, 36) - placeOf(3, 0), 36)
  assert.equal('kiosk' in venueAddresses(3, { devices: { tills: 1 } }).names, false, 'no kiosk address without kiosks')
  const all = Object.values(names).flat()
  assert.equal(new Set(all).size, all.length, 'every place once')
})

test('planned calls: a card order two a tap and the order; a decline that leaves, two; a counter order, the kiosk and the counter', () => {
  const s = withKiosk(small)
  const at = 18 * 60
  const plan = {
    guests: [], walkIns: [], counter: [],
    kiosk: [
      { n: 1, at, kiosk: 0, method: 'card', decline: false, cook: [5], kitchen: ['bump'], lines: [] },
      { n: 2, at, kiosk: 0, method: 'card', decline: true, retry: true, cook: [5], kitchen: ['bump'], lines: [] },
      { n: 3, at, kiosk: 0, method: 'card', decline: true, retry: false, cook: [5], kitchen: ['bump'], lines: [] },
      { n: 4, at, kiosk: 1, method: 'counter', walk: 2, server: 0, cook: [5], kitchen: ['bump'], lines: [] },
    ],
  }
  const span = 24 * 60
  const peaks = plannedPeaks({ plan, scenario: { ...s, service: { opens: '00:00', closes: '23:59' } }, minutes: span, devices: { tills: 1, counters: 1, kiosks: 2 } })
  // One service minute a real minute: each order's calls fall in their own minute.
  assert.equal(peaks.kiosk, 3 + 5 + 2, 'card 3, declined then approved 5, declined and left 2')
  assert.equal(peaks['kiosk-2'], 1)
  assert.equal(peaks.counter, 1, 'the counter takes the cash once')
})

// ── The queue ──

test('the kiosk queue runs one task at a time, in the order given', async () => {
  const q = makeKioskQueue()
  const log = []
  const task = (name, ms) => async () => { log.push(name + ' start'); await sleep(ms); log.push(name + ' end'); return name }
  const got = await Promise.all([q.run(task('a', 30)), q.run(task('b', 5)), q.run(task('c', 1))])
  assert.deepEqual(got, ['a', 'b', 'c'])
  assert.deepEqual(log, ['a start', 'a end', 'b start', 'b end', 'c start', 'c end'])
  assert.equal(q.most_at_once, 1)
  assert.equal(q.served, 3)
  assert.equal(q.waiting, 0)
  // A task that fails does not hold up the next.
  const after = []
  await Promise.allSettled([q.run(async () => { throw new Error('no') }), q.run(async () => after.push('ran'))])
  assert.deepEqual(after, ['ran'])
})

// ── The actor, on a fake kiosk ──

const uuid = () => globalThis.crypto.randomUUID()
const VENUE = uuid(), STREAM = uuid(), TAKE_OUT = uuid(), EAT_IN = uuid(), SECTION = uuid(), R20 = uuid()
const DISHES = [{ name: 'Pad thai', price_pence: 1200 }, { name: 'Spring rolls', price_pence: 550 }]
const ITEMS = DISHES.map(d => ({ id: uuid(), name: d.name, section_id: SECTION, price_pence: d.price_pence, kind: 'dish', tax: [{}, {}, {}], variant_groups: [] }))
const config = () => ({
  venue: { id: VENUE, name: 'Fake', timezone: 'Europe/London' },
  stream: { id: STREAM, name: 'Kiosk' },
  tax_rates: [{ id: R20, name: 'Standard', is_default: true, values: { [VENUE]: 20 } }],
  items: Object.fromEntries(ITEMS.map(i => [i.id, structuredClone(i)])),
  groups: {},
  section_items: { [SECTION]: ITEMS.map(i => i.id) },
  order_types: [{ id: EAT_IN, name: 'Eat in', is_default: true }, { id: TAKE_OUT, name: 'Take out' }],
  promotions: [], sold_out: [],
  card_machine: { id: uuid(), name: 'Kiosk card machine' },
  device: { short_code: 'KS1', settings: {} },
  trading_day: '2026-12-18',
})

/**
 * A fake venue with one kiosk (and one counter till): every call is logged
 * with its start and end; card payments and event batches take `ms` each.
 * The card machine refuses a second payment while one is pending, as
 * cardSvc.js does (409 busy).
 */
function fakeWorld({ ms = 15, approveAll = false } = {}) {
  const calls = []
  let open = 0, mostOpen = 0, pending = null
  const device = (name, id) => ({
    name, id,
    async post(p, body) {
      const call = { who: name, path: p, body, start: Date.now(), end: null }
      calls.push(call)
      open++
      mostOpen = Math.max(mostOpen, open)
      try {
        await sleep(ms)
        if (p === '/pos-api/card/payments') {
          if (pending) throw Object.assign(new Error('busy'), { status: 409 })
          pending = { id: uuid(), amount: body.amount }
          return { data: { id: pending.id, status: 'pending', amount: body.amount } }
        }
        const tap = p.match(/^\/pos-api\/card\/payments\/([^/]+)\/test$/)
        if (tap) {
          if (!pending || pending.id !== tap[1]) throw new Error('no such payment')
          pending = null
          return { data: { id: tap[1], status: approveAll || body.result === 'approve' ? 'approved' : 'declined', card_text: 'Test card' } }
        }
        if (p === '/pos-api/events') return { data: { results: body.events.map((e, i) => ({ id: e.id, ok: true, seq: calls.length * 100 + i })) } }
        throw new Error('unexpected ' + p)
      } finally {
        open--
        call.end = Date.now()
      }
    },
  })
  const kiosk = Object.assign(device('Kiosk', uuid()), { key: 'kiosk', config: config(), numbers: null })
  const counter = device('Counter', uuid())
  const world = {
    s: { menu: { sections: [{ title: 'Mains', items: DISHES }] } },
    ledger: makeLedger(),
    v: { venueId: VENUE, kiosks: [kiosk], counters: [counter], devices: { counter }, takeOut: TAKE_OUT, staff: { servers: ['st1', 'st2'] } },
    clock: { until: async () => {}, pause: async () => {} },
    kioskQueues: { kiosk: makeKioskQueue() },
    tillDate: '2026-12-18',
  }
  return { world, kiosk, counter, calls, mostOpen: () => mostOpen }
}

const order = (n, extra = {}) => ({
  n, at: 1080, kiosk: 0, method: 'card', decline: false, lines: [{ dish: 'Pad thai', qty: 1 }, { dish: 'Spring rolls', qty: 2 }],
  cook: [8], kitchen: ['bump'], ...extra,
})

test('two overlapping orders on one kiosk are served one after the other: no second payment starts before the first order has gone', async () => {
  const f = fakeWorld()
  await Promise.all([kioskGuest(f.world, order(1)), kioskGuest(f.world, order(2))])
  const { ledger } = f.world
  assert.deepEqual(ledger.failures, [])
  assert.equal(f.mostOpen(), 1, 'never two calls at once from the kiosk')
  assert.deepEqual(f.calls.map(c => c.path.replace(/\/[0-9a-f-]{36}\//, '/:id/')),
    ['/pos-api/card/payments', '/pos-api/card/payments/:id/test', '/pos-api/events', '/pos-api/card/payments', '/pos-api/card/payments/:id/test', '/pos-api/events'])
  const [, , firstEvents, secondPayment] = f.calls
  assert.ok(secondPayment.start >= firstEvents.end, 'the second payment starts after the first order\'s events')
  const first = firstEvents.body.events, second = f.calls[5].body.events
  assert.ok(first.every(e => e.check_id === first[0].check_id) && second[0].check_id !== first[0].check_id, 'one check each')
  // Each order: opened in counter mode on the kiosk's stream, paid by the card machine, sent and closed.
  for (const [i, evs] of [first, second].entries()) {
    assert.deepEqual(evs.map(e => e.type), ['check.opened', 'line.added', 'line.added', 'payment.added', 'lines.sent', 'check.closed'])
    assert.equal(evs[0].payload.mode, 'counter')
    assert.equal(evs[0].payload.revenue_stream_id, STREAM)
    assert.equal(evs[0].payload.order_type_id, TAKE_OUT)
    assert.equal(evs[0].payload.number, i + 1, 'the kiosk numbers its own orders')
    assert.ok(evs.every(e => e.staff_id === f.kiosk.id && e.device_id === f.kiosk.id))
    const pay = evs[3].payload.payment
    assert.equal(pay.tender, 'card_integrated')
    assert.equal(pay.amount, 1200 + 2 * 550)
    assert.equal(pay.card_payment_id, f.calls[i * 3 + 1].path.split('/')[4], 'names the attempt that was approved')
  }
  // The ledger: both placed and closed, on the kiosk channel; the second waited for the first.
  const rows = [ledger.kiosk[1], ledger.kiosk[2]]
  assert.deepEqual(rows.map(r => r.state), ['placed', 'placed'])
  assert.ok(rows.every(r => r.closed && ledger.checks[r.check_id].closed && ledger.checks[r.check_id].kiosk))
  const [w1, w2] = [rows[0].wait_ms, rows[1].wait_ms].sort((a, b) => a - b)
  assert.ok(w1 < 15, 'the first guest did not wait')
  assert.ok(w2 >= 3 * 15 - 5, 'the second waited for the first order (three calls): ' + w2)
  assert.equal(f.world.kioskQueues.kiosk.most_at_once, 1)
  const waits = kioskWaits(ledger).kiosk
  assert.equal(waits.orders, 2)
  assert.equal(waits.longest_wait_ms, w2)
  assert.equal(waits.mean_wait_ms, Math.round((w1 + w2) / 2))
  assert.deepEqual(expectedChannels(ledger), { till: { orders: 0, total: 0 }, kiosk: { orders: 2, total: 2 * 2300 } })
  assert.equal(expectedDay(ledger).total, 2 * 2300, 'kiosk checks are in the day')
})

test('a declined card that is not tried again sends nothing; one tried again is approved on the second attempt', async () => {
  const f = fakeWorld({ ms: 2 })
  await kioskGuest(f.world, order(1, { decline: true, retry: false }))
  await kioskGuest(f.world, order(2, { decline: true, retry: true }))
  const { ledger } = f.world
  assert.deepEqual(ledger.failures, [])
  const left = ledger.kiosk[1], retried = ledger.kiosk[2]
  assert.equal(left.state, 'declined')
  assert.equal(left.attempts.length, 1)
  assert.equal(left.attempts[0].status, 'declined')
  assert.ok(left.check_id && !ledger.checks[left.check_id], 'its check id kept, but no check in the ledger')
  const batches = f.calls.filter(c => c.path === '/pos-api/events')
  assert.equal(batches.length, 1, 'only the retried order sent events')
  assert.ok(batches[0].body.events.every(e => e.check_id === retried.check_id))
  assert.equal(retried.state, 'placed')
  assert.deepEqual(retried.attempts.map(a => a.status), ['declined', 'approved'])
  const pay = batches[0].body.events.find(e => e.type === 'payment.added').payload.payment
  assert.equal(pay.card_payment_id, retried.attempts[1].card_payment_id)
  assert.deepEqual(kioskPlaced(ledger).map(r => r.n), [2])
  const c = kioskCounts(ledger)
  assert.equal(c.kiosk_orders, 1)
  assert.equal(c.kiosk_declined, 1)
  assert.equal(c.kiosk_retried, 1)
  assert.equal(c.kiosk_card_attempts, 3)
  assert.equal(c.kiosk_total, 2300)
})

test('a tap asked to decline but answered approved is a fault, not a payment: nothing is sent and the order is not placed (finding correctness-A)', async () => {
  // A test card machine that ignores the result asked for and approves everything.
  for (const retry of [false, true]) {
    const f = fakeWorld({ ms: 2, approveAll: true })
    await kioskGuest(f.world, order(1, { decline: true, retry }))
    const { ledger } = f.world
    assert.equal(ledger.failures.length, 1)
    assert.match(ledger.failures[0].error, /asked to decline and answered approved/)
    const row = ledger.kiosk[1]
    assert.equal(row.state, 'started', 'neither placed nor declined')
    assert.deepEqual(row.attempts.map(a => [a.result, a.status]), [['decline', 'approved']], 'no second tap')
    assert.deepEqual(f.calls.filter(c => c.path === '/pos-api/events'), [], 'no events sent')
    assert.equal(ledger.checks[row.check_id], undefined)
    assert.deepEqual(kioskPlaced(ledger), [])
    assert.equal(kioskCounts(ledger).kiosk_not_placed, 1)
  }
})

test('an order paid at the counter: the kiosk sends it unpaid and unsent; the counter sends it, takes the cash and closes it', async () => {
  const f = fakeWorld({ ms: 2 })
  await kioskGuest(f.world, order(1, { method: 'counter', walk: 2, server: 1, decline: undefined }))
  const { ledger } = f.world
  assert.deepEqual(ledger.failures, [])
  assert.deepEqual(f.calls.map(c => c.who + ' ' + c.path), ['Kiosk /pos-api/events', 'Counter /pos-api/events'])
  const [atKiosk, atCounter] = f.calls.map(c => c.body.events)
  assert.deepEqual(atKiosk.map(e => e.type), ['check.opened', 'line.added', 'line.added'])
  assert.deepEqual(atCounter.map(e => e.type), ['lines.sent', 'payment.added', 'check.closed'])
  assert.ok(atCounter.every(e => e.check_id === atKiosk[0].check_id && e.staff_id === 'st2'))
  const pay = atCounter[1].payload.payment
  assert.equal(pay.tender, 'cash')
  assert.equal(pay.amount, 2300)
  assert.ok(pay.tendered >= 2300)
  assert.deepEqual(atCounter[0].payload.line_ids, atKiosk.slice(1).map(e => e.payload.line.id))
  const row = ledger.kiosk[1]
  assert.equal(row.state, 'placed')
  assert.equal(row.closed, true)
  const check = ledger.checks[row.check_id]
  assert.equal(check.closed, true)
  assert.equal(check.server_id, f.kiosk.id)
  assert.deepEqual(check.payments.map(p => [p.tender, p.amount, p.by]), [['cash', 2300, 'st2']])
  assert.equal(kioskCounts(ledger).kiosk_paid_at_counter, 1)
})

test('a refused kiosk order is a failure of the kiosk step, and the queue goes on', async () => {
  const f = fakeWorld({ ms: 2 })
  await Promise.all([kioskGuest(f.world, order(1, { lines: [{ dish: 'Not on the menu', qty: 1 }] })), kioskGuest(f.world, order(2))])
  const { ledger } = f.world
  assert.equal(ledger.failures.length, 1)
  assert.match(ledger.failures[0].error, /no dish named Not on the menu/)
  assert.equal(ledger.kiosk[1].state, 'started')
  assert.equal(ledger.kiosk[2].state, 'placed')
  assert.equal(kioskCounts(ledger).kiosk_not_placed, 1)
})

// ── The small helpers ──

test('card results, the basket and the order type', () => {
  assert.deepEqual(cardResults({ method: 'card', decline: false }), ['approve'])
  assert.deepEqual(cardResults({ method: 'card', decline: true, retry: true }), ['decline', 'approve'])
  assert.deepEqual(cardResults({ method: 'card', decline: true, retry: false }), ['decline'])
  assert.deepEqual(cardResults({ method: 'counter' }), [])
  const cfg = config()
  const basket = kioskBasket(cfg, [{ dish: 'Spring rolls', qty: 2 }, { dish: 'Pad thai', qty: 1 }])
  assert.deepEqual(basket, [
    { key: 'k1', item_id: ITEMS[1].id, selection: { choices: {} }, qty: 2 },
    { key: 'k2', item_id: ITEMS[0].id, selection: { choices: {} }, qty: 1 },
  ])
  assert.throws(() => kioskBasket(cfg, [{ dish: 'Nothing', qty: 1 }]), /no dish named Nothing/)
  assert.equal(kioskOrderType(cfg, TAKE_OUT), TAKE_OUT)
  assert.equal(kioskOrderType(cfg, uuid()), EAT_IN, 'the default when its stream does not offer Take out')
  assert.equal(kioskOrderType({ order_types: [] }, TAKE_OUT), TAKE_OUT)
  assert.ok(ulid())
})
