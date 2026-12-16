// Online collection orders (docs/SIMULATOR.md 9.4, S3a): the plan's online
// orders, the scenario's keys, the ordering settings body, the guest's order
// body, the kitchen finding an online order's owner, and the report's counts.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPlan, planHash, planRun } from '../lib/plan.mjs'
import { loadScenario, outcomeFloor, scenarioProblems, venueScenario } from '../lib/scenario.mjs'
import { orderingBody, hasOnline, ONLINE_METHODS } from '../lib/setup.mjs'
import { isTurnAway, kitchenNotFinished, makeOrdersDesk, onlineEmail, orderBody, pageItems } from '../lib/actors/online.mjs'
import { isOnlineOrder, ownerOf } from '../lib/actors/kitchen.mjs'
import { addCheck, addOnline, expectedOnline, makeLedger, onlinePlaced } from '../lib/ledger.mjs'
import { onlineCounts } from '../lib/report.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const scen = name => path.join(here, '..', 'scenarios', name)
const small = loadScenario(scen('s1-small.json'))
const chainSmall = loadScenario(scen('chain-small.json'))
const withOnline = (s, online = 6, cfg = { pay_at_venue: 0.5, demo_fail: 0.25, basket: [1, 3] }) => ({ ...s, guests: { ...s.guests, online }, online: cfg })

// ── The plan ──

test('a scenario without online keys keeps its plan and hash', () => {
  assert.equal(planHash(buildPlan(small, '42')), '4a3f0097be87d860')
  assert.equal(planRun(chainSmall, '42').hash, '5325ad4512978b5f')
  assert.equal('online' in buildPlan(small, '42'), false, 'no online key on a plan that has none')
  assert.equal('online' in buildPlan({ ...small, guests: { ...small.guests, online: 0 } }, '42'), false)
})

test('online orders: same seed, same orders; on forks of their own, so the rest of the plan does not move', () => {
  const s = withOnline(small)
  const a = buildPlan(s, '42'), b = buildPlan(s, '42')
  assert.deepEqual(a, b)
  assert.notEqual(planHash(buildPlan(s, '43')), planHash(a))
  const plain = buildPlan(small, '42')
  for (const k of ['guests', 'walkIns', 'counter']) assert.deepEqual(a[k], plain[k], k + ' are as without online')
  assert.equal(a.online.length, 6)
})

test('each online order is in the service, its basket the scenario\'s size, its method and how it is finished planned', () => {
  const s = withOnline(small, 40)
  const names = new Set(small.menu.sections.flatMap(x => x.items.map(d => d.name)))
  const [opens, closes] = [small.service.opens, small.service.closes].map(t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)))
  const p = buildPlan(s, 'online')
  assert.deepEqual(p.online.map(o => o.n).sort((x, y) => x - y), Array.from({ length: 40 }, (_, i) => i + 1))
  for (let i = 1; i < p.online.length; i++) assert.ok(p.online[i - 1].at <= p.online[i].at, 'sorted by time')
  for (const o of p.online) {
    assert.ok(o.at >= opens && o.at <= closes - 30)
    const dishes = o.lines.reduce((t, l) => t + l.qty, 0)
    assert.ok(dishes >= 1 && dishes <= 3, 'basket of 1 to 3')
    assert.ok(o.lines.every(l => names.has(l.dish)))
    assert.ok(['pay_at_venue', 'demo'].includes(o.method))
    if (o.method === 'demo') { assert.equal(typeof o.demo_fail, 'boolean'); assert.equal('collect' in o, false) } else { assert.ok(['cash', 'card_terminal'].includes(o.collect)); assert.equal('demo_fail' in o, false) }
    assert.ok(['items', 'bump'].includes(o.kitchen[0]))
    assert.equal(o.cook.length, 1)
  }
  assert.ok(p.online.some(o => o.method === 'demo') && p.online.some(o => o.method === 'pay_at_venue'), 'both methods drawn')
  assert.ok(buildPlan(withOnline(small, 20, { pay_at_venue: 0, demo_fail: 1, basket: [1, 1] }), 'x').online.every(o => o.method === 'demo' && o.demo_fail))
})

// ── The scenario ──

test('the scenario\'s online keys: valid, and each problem named', () => {
  assert.deepEqual(scenarioProblems(withOnline(small)), [])
  const problems = s => scenarioProblems(s).join(' | ')
  assert.match(problems({ ...small, guests: { ...small.guests, online: 2 } }), /online is an object/)
  assert.match(problems(withOnline(small, 2, { pay_at_venue: 2, demo_fail: 0, basket: [1, 2] })), /online.pay_at_venue/)
  assert.match(problems(withOnline(small, 2, { pay_at_venue: 0.5, demo_fail: -1, basket: [1, 2] })), /online.demo_fail/)
  assert.match(problems(withOnline(small, 2, { pay_at_venue: 0.5, demo_fail: 0, basket: [3, 2] })), /online.basket/)
  assert.match(problems({ ...small, guests: { ...small.guests, online: 1.5 } }), /guests.online is 0 to/)
  assert.match(problems({ ...withOnline(small), ordering: { hours: [['17:00', '16:00']] } }), /ordering.hours/)
  assert.match(problems({ ...withOnline(small), ordering: { slot_interval_mins: 7 } }), /slot_interval_mins/)
  assert.match(problems({ ...withOnline(small), ordering: { lead_time_mins: 500 } }), /lead_time_mins/)
  assert.match(problems({ ...withOnline(small, 2), expect: { min_online_orders: 3 } }), /min_online_orders is at most/)
  assert.deepEqual(scenarioProblems({ ...withOnline(small), ordering: { hours: [['16:00', '22:30']], lead_time_mins: 15, slot_interval_mins: 15 } }), [])
})

test('the online floor: at least one order placed when any guest orders online', () => {
  assert.equal(outcomeFloor(small).min_online_orders, 0)
  assert.equal(outcomeFloor(withOnline(small)).min_online_orders, 1)
  assert.equal(outcomeFloor({ ...withOnline(small), expect: { min_online_orders: 4, max_online_turned_away: 1 } }).max_online_turned_away, 1)
})

test('a chain passes its ordering to each venue', () => {
  const ordering = { hours: [['16:00', '22:30']] }
  const key = chainSmall.chain.mix[0].template
  const template = chainSmall.templates[key]
  assert.equal('ordering' in template, false)
  assert.deepEqual(venueScenario(template, { ...chainSmall, ordering }, key).ordering, ordering)
  assert.equal('ordering' in venueScenario(template, chainSmall, key), false)
})

// ── The ordering settings and the order ──

test('the ordering settings: every key, both methods, Collection and the stream; hours on the Friday clock or all day', () => {
  const s = { ...withOnline(small), ordering: { hours: [['16:00', '22:30']], lead_time_mins: 10, slot_interval_mins: 15 } }
  const friday = orderingBody(s, { clock: { weekday: 5 }, streamId: 's1', collectionId: 'ot1' })
  assert.deepEqual(friday.hours, [{ day: 5, windows: [{ open: '16:00', close: '22:30' }] }])
  assert.deepEqual(friday.payment_methods, ONLINE_METHODS)
  assert.deepEqual(ONLINE_METHODS, ['pay_at_venue', 'demo'])
  assert.equal(friday.auto_accept, true)
  assert.equal(friday.lead_time_mins, 10)
  assert.deepEqual(friday.order_type_ids, { collection: 'ot1', delivery: null, eat_in: null })
  assert.equal(friday.revenue_stream_id, 's1')
  assert.equal(friday.max_orders_per_slot, null)
  assert.deepEqual(Object.keys(friday).sort(), ['allow_asap', 'auto_accept', 'collection_instructions', 'confirmation_note', 'hours', 'is_enabled', 'is_paused', 'lead_time_mins', 'max_days_ahead', 'max_orders_per_slot', 'min_order_pence', 'order_type_ids', 'pause_message', 'payment_methods', 'revenue_stream_id', 'slot_interval_mins', 'tip_percents', 'tips_enabled'])
  // A Sunday clock (ISO 7) is day 0.
  assert.equal(orderingBody(s, { clock: { weekday: 7 }, streamId: 's1', collectionId: 'ot1' }).hours[0].day, 0)
  const real = orderingBody(s, { clock: null, streamId: 's1', collectionId: 'ot1' })
  assert.deepEqual(real.hours.map(h => h.day), [0, 1, 2, 3, 4, 5, 6])
  assert.ok(real.hours.every(h => h.windows[0].open === '00:00' && h.windows[0].close === '23:59'))
  assert.equal(hasOnline(small), false)
  assert.equal(hasOnline(s), true)
})

test('the guest\'s order: asap, an email at sim.invalid, the privacy words; a turn-away is only a 422 slot_unavailable', () => {
  const world = { tag: 'v02' }
  const body = orderBody(world, { n: 7, method: 'demo' }, [{ item_id: 'i1', qty: 2 }], 'fp1')
  assert.equal(body.when, 'asap')
  assert.equal(body.customer.email, 'online-v02-7@sim.invalid')
  assert.equal(onlineEmail(world, 7), body.customer.email)
  assert.equal(body.consent_words, 'fp1')
  assert.deepEqual(body.lines, [{ item_id: 'i1', qty: 2 }])
  assert.equal(body.payment_method, 'demo')
  assert.equal('consent_words' in orderBody(world, { n: 1, method: 'pay_at_venue' }, [], null), false)
  assert.equal(isTurnAway(422, { code: 'slot_unavailable' }), true)
  assert.equal(isTurnAway(422, { code: 'items_unavailable' }), false)
  assert.equal(isTurnAway(400, { code: 'slot_unavailable' }), false)
  assert.deepEqual(pageItems({ menus: [{ sections: [{ items: [{ id: 'a' }] }, { items: [{ id: 'b' }] }] }] }).map(i => i.id), ['a', 'b'])
})

// ── The ledger, the kitchen and the report ──

test('the kitchen finds an online order\'s owner by its number once the guest has the answer, and keeps it', () => {
  const ledger = makeLedger()
  addCheck(ledger, { id: 'c1', mode: 'counter', device: 'counter' })
  const row = addOnline(ledger, { n: 1, method: 'demo', lines: [{ dish: 'Soup', qty: 1, unit_price: 650 }], cook: [9], kitchen: ['items'] })
  assert.equal(isOnlineOrder('web-x'), true)
  assert.equal(isOnlineOrder('c1'), false)
  assert.equal(ownerOf(ledger, { id: 'c1' }), ledger.checks.c1)
  assert.equal(ownerOf(ledger, { id: 'web-o1', number: '101' }), null, 'no answer yet')
  row.order_number = 101
  assert.equal(ownerOf(ledger, { id: 'web-o1', number: '101' }), row)
  assert.equal(row.kitchen_id, 'web-o1')
  assert.equal(ownerOf(ledger, { id: 'web-o1' }), row, 'by its kitchen id from then on')
  assert.equal(row.plan.kitchen[0], 'items')
  assert.equal(ownerOf(ledger, { id: 'web-o2', number: '102' }), null)
})

test('the orders desk that stops waiting for the kitchen says it was its own wait, with how long (S4\'s review round)', async () => {
  assert.equal(kitchenNotFinished(43, 74_000), 'The kitchen screen had not finished order 43 after 74 s (its cook time on the run\'s clock and a minute), so the orders desk stopped waiting')
  const calls = []
  const world = {
    v: { venueId: 'V1' },
    ordersOffice: { call: async (method, url) => { calls.push(method + ' ' + url); return { orders: [{ public_token: 'tok', id: 'o1' }] } } },
  }
  const desk = makeOrdersDesk(world)
  const row = { token: 'tok', order_number: 43, kitchen: [], statuses: [] }
  await assert.rejects(desk.collect(row, { kitchenWaitMs: 300 }), err => {
    assert.match(err.message, /^The kitchen screen had not finished order 43 after 0 s \(its cook time on the run's clock and a minute\), so the orders desk stopped waiting$/)
    return true
  })
  assert.deepEqual(calls, ['GET /api/orders?venue_id=V1&include_unpaid=1'], 'it read the list for the id, then only waited')
})

test('the ledger\'s online figures and the report\'s counts', () => {
  const ledger = makeLedger()
  assert.deepEqual(onlineCounts(ledger), {}, 'no online keys for a venue without online orders')
  const a = addOnline(ledger, { n: 1, method: 'pay_at_venue', collect: 'cash', lines: [{ dish: 'Soup', qty: 2, unit_price: 650 }] })
  const b = addOnline(ledger, { n: 2, method: 'demo', lines: [{ dish: 'Steak', qty: 1, unit_price: 2450 }] })
  const c = addOnline(ledger, { n: 3, method: 'demo', demo_fail: true, lines: [{ dish: 'Brownie', qty: 1, unit_price: 750 }] })
  Object.assign(a, { state: 'placed', service_date: '2026-12-18', completed: true, kitchen: [{ path: 'bump' }] })
  Object.assign(b, { state: 'placed', service_date: '2026-12-18' })
  c.state = 'declined'
  ledger.onlineTurnedAway.push({ who: 'Online 4', n: 4 })
  assert.equal(a.total, 1300)
  assert.equal(a.vat, 217)
  assert.deepEqual(onlinePlaced(ledger).map(r => r.n), [1, 2])
  assert.deepEqual(expectedOnline(ledger), { orders: 2, total: 3750, vat: 217 + 408 })
  assert.deepEqual(expectedOnline(ledger, '2026-12-19'), { orders: 0, total: 0, vat: 0 })
  assert.deepEqual(onlineCounts(ledger), {
    online_placed: 2, online_turned_away: 1, online_failed_payment: 1, online_not_placed: 0, online_completed: 1,
    online_kitchen_finished: 1, online_pay_at_venue: 1, online_demo: 1, online_total: 3750,
  })
})
