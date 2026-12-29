// Online ordering delivers (migration 433; shared/delivery.js,
// services/orderSvc.js, routes/orders.js and orderApi.js): what a save
// refuses, collection only, delivery only or both (migration 435), the areas and days a guest is shown, delivery times (the road on
// top of the ready time, a cap of their own), a day with its own times that is
// ordered for early (New Year's Eve) and one that is closed, the charge and
// the minimum of the postcode's area worked out by the server, an order kept
// out of the kitchen until its day is near, "on its way" in place of "ready",
// the orders for later days on today's board and Today, and the address wiped
// with the guest's other details.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { localParts, catchUpOnlineOrders, dayWindows, orderingDates, DELIVERY_CONSENT } from '../src/services/orderSvc.js'
import { notificationQueue } from '../src/jobs/queues.js'

const TZ = 'Europe/London'
const guest = as(null, null)
const day = n => new Date(Date.parse(localParts(new Date(), TZ).date + 'T12:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
const TODAY = day(0)
const EVE = day(20)       // a day with its own times, well past max_days_ahead
const SHUT = day(2)       // a day with none
let ids, owner, V, base, dish, menuId

const AREAS = [
  { id: 'near', name: 'Ware', postcodes: ['SG12'], fee_pence: 250, min_order_pence: 1500 },
  { id: 'far', name: '', postcodes: ['SG13', 'SG12 7'], fee_pence: 400, min_order_pence: null },
]
const save = over => owner.put(`/api/orders/settings/${V}`, { ...base, ...over })
const page = async () => ok(guest.get(`/order-api/venues/${V}`), 'the ordering page')
const slots = async (date, how) => ok(guest.get(`/order-api/venues/${V}/slots?date=${date}${how ? '&how=' + how : ''}`), 'times')
const picks = () => Object.fromEntries((dish.choices || []).filter(c => c.min > 0).map(c => [c.key, c.options.slice(0, c.min).map(o => o.id)]))
const lines = qty => [{ item_id: dish.id, qty, choices: picks() }]
const order = (when, over = {}) => guest.post(`/order-api/venues/${V}/orders`, {
  lines: lines(3), when, data_consent: true, payment_method: 'pay_at_venue', fulfilment: 'delivery',
  customer: { name: 'Zqd Guest', email: 'zqd@example.test', phone: '07700900412' },
  delivery: { line1: '1 High Street', line2: '', town: 'Ware', postcode: 'sg129dp', instructions: 'Blue door' },
  ...over,
})
const rowOf = async token => (await sql`SELECT *, service_date::text AS service_date FROM orders WHERE public_token = ${token}`)[0]
const jobs = async (id, type) => (await notificationQueue.getJobs(['waiting', 'delayed', 'active', 'completed', 'failed', 'paused']))
  .filter(j => j?.name === 'order_email' && j.data.orderId === id && j.data.type === type).length
const tickets = id => sql`SELECT status, state FROM kds_orders WHERE tenant_id = ${ids.a} AND order_id = ${id}`
async function until(check, what) {
  for (let i = 0; i < 50; i++) { if (await check()) return; await new Promise(r => setTimeout(r, 100)) }
  assert.fail('waited for ' + what)
}

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  menuId = filled.ids.menu
  const now = (await ok(owner.get(`/api/orders/settings/${V}`))).settings
  base = { ...now, is_enabled: true, lead_time_mins: 30, slot_interval_mins: 15, max_days_ahead: 2, max_orders_per_slot: null, min_order_pence: 1000, payment_methods: ['pay_at_venue'] }
  for (const k of ['venue_id', 'exists', 'tenant_id', 'created_at', 'updated_at', 'hours_extension', 'id']) delete base[k]
  dish = (await page()).menus.flatMap(m => m.sections.flatMap(s => s.items)).find(i => i.price_pence > 0 && !i.sold_out && i.kind !== 'combo')
  assert.ok(dish, 'a dish to order')
})
after(closeApp)

test('a save: what is refused, who may, and what comes back', async () => {
  const refused = async (over, re) => {
    const r = await save(over)
    assert.equal(r.status, 400, r.body)
    assert.match(r.json.error, re)
  }
  await refused({ delivery_enabled: true, delivery_areas: [] }, /Add the postcodes you deliver to/)
  await refused({ delivery_areas: [AREAS[0], { ...AREAS[1], postcodes: ['SG12'] }] }, /SG12 is in two areas/)
  await refused({ delivery_areas: [{ ...AREAS[0], postcodes: ['sg12'] }] }, /written SG12/)
  await refused({ delivery_areas: [{ ...AREAS[0], postcodes: ['LONDON'] }] }, /isn't a postcode/)
  await refused({ delivery_areas: [AREAS[0], { ...AREAS[1], id: 'near' }] }, /same id/)
  await refused({ special_days: [{ date: EVE, windows: [] }, { date: EVE, windows: [] }] }, /there twice/)
  await refused({ special_days: [{ date: EVE, windows: [{ open: '20:00', close: '18:00' }] }] }, /closes before it opens/)
  assert.equal((await as(A.viewer, ids.a).put(`/api/orders/settings/${V}`, base)).status, 403, 'View only')
  assert.equal((await as(B.owner, ids.b).put(`/api/orders/settings/${V}`, base)).status, 404, 'another group')

  await ok(save({
    delivery_enabled: true, delivery_areas: AREAS, delivery_travel_mins: 45, delivery_pay_on_arrival: true, delivery_instructions: 'We ring the bell.',
    special_days: [
      { date: EVE, name: 'Big Night', windows: [{ open: '17:00', close: '20:00' }], early: true },
      { date: SHUT, name: 'Shut', windows: [], early: false },
      { date: day(-3), name: 'Gone', windows: [], early: false },
    ],
  }), 'saved')
  const s = (await ok(owner.get(`/api/orders/settings/${V}`))).settings
  assert.deepEqual(s.delivery_areas, AREAS)
  assert.deepEqual(s.special_days.map(d => d.date), [SHUT, EVE], 'in date order, without the day gone by')
})

test('the guest page: areas with their charge and minimum, the days, and how to pay', async () => {
  const o = (await page()).ordering
  assert.deepEqual(o.delivery.areas.map(a => [a.id, a.fee_pence, a.min_order_pence]), [['near', 250, 1500], ['far', 400, 1000]], "an area without a minimum takes the venue's")
  assert.equal(o.delivery.note, 'We ring the bell.')
  assert.deepEqual(o.delivery.payment_methods.map(m => m.label), ['Pay the driver'])
  assert.ok(o.dates.includes(EVE) && !o.dates.includes(day(3)), 'New Year\'s Eve is open early, the days before it are not')
  assert.deepEqual(o.special_days, [{ date: SHUT, name: 'Shut', open: false }, { date: EVE, name: 'Big Night', open: true }])

  // Nobody can pay for a delivery: it isn't offered, and an order for one is refused.
  await ok(save({ delivery_enabled: true, delivery_areas: AREAS, delivery_pay_on_arrival: false }))
  assert.equal((await page()).ordering.delivery, null)
  const at = (await slots(day(1), 'delivery')).slots.find(s => s.available).at
  assert.match((await order(at)).json.error, /payment method is not available/)
  await ok(save({ delivery_enabled: false, delivery_areas: AREAS, delivery_pay_on_arrival: true }))
  const off = await order(at)
  assert.equal(off.status, 422)
  assert.equal(off.json.code, 'delivery_off')
})

test('collection only, delivery only, or both', async () => {
  const neither = await save({ collection_enabled: false, delivery_enabled: false, delivery_areas: AREAS })
  assert.equal(neither.status, 400, neither.body)
  assert.match(neither.json.error, /collection, delivery or both/)
  await assert.rejects(sql`UPDATE ordering_settings SET collection_enabled = false, delivery_enabled = false WHERE venue_id = ${V}`, /offers_something/, 'the database refuses it too')

  const at = async how => (await slots(day(1), how)).slots.find(s => s.available).at
  const collect = async () => order(await at(), { fulfilment: 'collection', delivery: null })
  const offered = o => [o.collection, !!o.delivery, o.is_paused]

  // Delivery only: a collection is refused, whatever a page left open still offers.
  await ok(save({ collection_enabled: false, delivery_enabled: true, delivery_areas: AREAS, delivery_pay_on_arrival: true }))
  assert.equal((await ok(owner.get(`/api/orders/settings/${V}`))).settings.collection_enabled, false)
  assert.deepEqual(offered((await page()).ordering), [false, true, false])
  const no = await collect()
  assert.deepEqual([no.status, no.json.code], [422, 'collection_off'])
  assert.equal((await order(await at('delivery'))).status, 201)

  // Nobody can pay for a delivery, and it is all there is: the page says orders are paused.
  await ok(save({ collection_enabled: false, delivery_enabled: true, delivery_areas: AREAS, delivery_pay_on_arrival: false }))
  assert.deepEqual(offered((await page()).ordering), [false, false, true])

  // Both, then collection only: the areas stay for next time.
  await ok(save({ collection_enabled: true, delivery_enabled: true, delivery_areas: AREAS, delivery_pay_on_arrival: true }))
  assert.deepEqual(offered((await page()).ordering), [true, true, false])
  assert.equal((await collect()).status, 201)
  await ok(save({ collection_enabled: true, delivery_enabled: false, delivery_areas: AREAS, delivery_pay_on_arrival: true }))
  assert.deepEqual(offered((await page()).ordering), [true, false, false])
  assert.equal((await order(await at('delivery'))).json.code, 'delivery_off')
  assert.deepEqual((await ok(owner.get(`/api/orders/settings/${V}`))).settings.delivery_areas, AREAS)
})

test('times: the road on top, a cap for deliveries alone, and days with their own times', async () => {
  const week = [0, 1, 2, 3, 4, 5, 6].map(d => ({ day: d, windows: [{ open: '11:00', close: '22:00' }] }))
  const special = [
    { date: EVE, name: 'Big Night', windows: [{ open: '17:00', close: '20:00' }], early: true },
    { date: SHUT, name: 'Shut', windows: [], early: false },
  ]
  base = { ...base, hours: week, special_days: special, delivery_enabled: true, delivery_areas: AREAS, delivery_travel_mins: 45, delivery_pay_on_arrival: true, delivery_instructions: null }
  await ok(save({ max_deliveries_per_slot: 1 }))
  assert.equal((await slots(EVE)).slots[0].time, '17:00', 'collected from opening')
  const out = (await slots(EVE, 'delivery')).slots
  assert.equal(out[0].time, '17:45', 'delivered from opening and the road')
  assert.equal(out.at(-1).time, '20:00', 'the last arrives by closing')
  assert.deepEqual((await slots(SHUT)).slots, [], 'a closed day has no times')
  assert.deepEqual((await slots(day(3))).slots, [], 'past the days guests can order for')

  const placed = await order(out[0].at)
  assert.equal(placed.status, 201, placed.body)
  assert.equal((await slots(EVE, 'delivery')).slots[0].full, true, 'one delivery at a time')
  assert.equal((await slots(EVE)).slots.find(s => s.time === '17:45').available, true, 'collections go on')
  const again = await order(out[0].at)
  assert.equal(again.status, 422)
  assert.match(again.json.error, /delivery time is no longer available/)
  await ok(save({ max_deliveries_per_slot: null }))

  // The one rule for a day, on its own.
  const s = { hours: week, special_days: special, max_days_ahead: 1 }
  assert.deepEqual(dayWindows(s, EVE), [{ open: '17:00', close: '20:00' }])
  assert.deepEqual(dayWindows(s, SHUT), [])
  assert.deepEqual(orderingDates({ timezone: TZ }, s), [TODAY, day(1), EVE])
})

test('the charge and minimum come from the postcode, never from the page', async () => {
  const at = (await slots(EVE, 'delivery')).slots.find(s => s.available).at
  const quote = async (postcode, qty = 3) => ok(guest.post(`/order-api/venues/${V}/quote`, { lines: lines(qty), fulfilment: 'delivery', postcode }), 'quote')
  const near = await quote('SG12 9DP')
  assert.equal(near.min_order_pence, 1500)
  // The fixtures' 10% off comes off the dishes, never off the delivery charge.
  const dishes = near.subtotal_pence - near.discount_pence
  assert.equal(near.total_pence, dishes + 250)
  assert.equal((await quote('sg12 7ab')).total_pence, dishes + 400, 'the closer postcode wins')
  const none = await quote('')
  assert.equal(none.total_pence, dishes, 'no postcode yet, no charge')
  assert.equal(none.delivery.code, 'empty')
  assert.equal((await quote('N1 1AA')).delivery.code, 'outside')

  const refused = async (over, code) => {
    const r = await order(at, over)
    assert.equal(r.status, 422, r.body)
    assert.equal(r.json.code, code)
    return r.json.error
  }
  const to = d => ({ delivery: { line1: '1 High Street', postcode: 'SG12 9DP', ...d } })
  assert.match(await refused(to({ postcode: 'N1 1AA' }), 'delivery_area'), /don't deliver to N1 1AA/)
  await refused(to({ postcode: 'SG12' }), 'delivery_area')
  await refused(to({ line1: '   ' }), 'delivery_address')
  const least = Math.ceil(1500 / dish.price_pence)
  if (least > 1) assert.match(await refused({ lines: lines(1) }, 'min_order'), /for delivery to SG12 9DP is £15\.00/)

  const placed = await order(at, { delivery_fee_pence: 0, fee_pence: 0 })
  assert.equal(placed.status, 201, placed.body)
  const o = await rowOf(placed.json.token)
  assert.equal(o.fulfilment, 'delivery')
  assert.equal(o.service_date, EVE)
  assert.equal(o.delivery_fee_pence, 250)
  assert.equal(o.charges_pence, 250)
  assert.equal(o.total_pence, o.subtotal_pence - o.discount_pence + 250)
  assert.deepEqual(o.charges.map(c => [c.name || c.label, c.amount_pence]), [['Delivery', 250]])
  assert.deepEqual(o.delivery, { line1: '1 High Street', line2: null, town: 'Ware', postcode: 'SG12 9DP', instructions: 'Blue door', area_id: 'near', area_name: 'Ware', travel_mins: 45 })
  assert.equal(o.consent.data.text.replace(/that .+? uses/, 'that {legal_name} uses'), DELIVERY_CONSENT)
  const seen = await ok(guest.get(`/order-api/orders/${placed.json.token}`))
  assert.equal(seen.delivery.postcode, 'SG12 9DP')

  // The charge is the area's when the order was placed: a dearer area later changes nothing.
  await ok(save({ delivery_areas: [{ ...AREAS[0], fee_pence: 900 }, AREAS[1]] }))
  assert.equal((await rowOf(placed.json.token)).delivery_fee_pence, 250)
  await ok(save({}))
})

test('the kitchen gets it on its day, ready before the road; the guest hears it is on its way', async () => {
  // A kitchen to send to: a screen, and a box every dish goes to.
  await linkDevice(owner, V, { kind: 'kds', name: 'Zqd Screen' })
  const setup = await ok(owner.get(`/api/pos/venues/${V}/setup`))
  const wok = setup.kds_stations.find(s => s.kind === 'prep')
  await ok(owner.put(`/api/pos/kds-flows/${setup.kds_active_flow_id}`, { links: [{ from: null, to: wok.id, targets: [] }], layout: {} }))

  const at = (await slots(EVE, 'delivery')).slots.find(s => s.available).at
  const placed = await order(at)
  assert.equal(placed.status, 201, placed.body)
  let o = await rowOf(placed.json.token)
  if (o.status === 'placed') await ok(owner.post(`/api/orders/${o.id}/status`, { to: 'accepted' }))
  await sql`UPDATE orders SET placed_at = placed_at - interval '5 minutes', accepted_at = accepted_at - interval '5 minutes' WHERE id = ${o.id}`
  await catchUpOnlineOrders()
  assert.equal((await tickets(o.id)).length, 0, 'weeks ahead: not on the kitchen screens yet')

  // Its day: near enough now.
  await sql`UPDATE orders SET promised_at = now() + interval '3 hours' WHERE id = ${o.id}`
  await catchUpOnlineOrders()
  const [t] = await tickets(o.id)
  assert.ok(t, 'the sweep sends it')
  o = await rowOf(placed.json.token)
  assert.equal(new Date(o.promised_at) - new Date(t.state.promised_at), 45 * 60000, 'the kitchen has it ready 45 minutes before it is due')
  await catchUpOnlineOrders()
  assert.equal((await tickets(o.id)).length, 1, 'once')

  await ok(owner.post(`/api/orders/${o.id}/status`, { to: 'ready' }))
  await ok(owner.post(`/api/orders/${o.id}/status`, { to: 'completed' }))
  await until(async () => (await jobs(o.id, 'order_sent')) > 0, 'the on its way email')
  assert.equal(await jobs(o.id, 'order_ready'), 0, 'nobody is told to collect it')
})

test("orders for later days are said on today's board and on Today", async () => {
  const at = (await slots(EVE, 'delivery')).slots.find(s => s.available).at
  const placed = await order(at)
  const o = await rowOf(placed.json.token)
  await sql`UPDATE orders SET status = 'placed', accepted_at = NULL WHERE id = ${o.id}`
  const board = await ok(owner.get(`/api/orders?venue_id=${V}`))
  const row = board.later.find(d => d.date === EVE)
  const [{ fresh }] = await sql`SELECT count(*)::int AS fresh FROM orders WHERE venue_id = ${V} AND service_date = ${EVE} AND status = 'placed'`
  assert.ok(row.orders >= row.fresh && row.fresh === fresh && row.newest, JSON.stringify(board.later))
  assert.ok(!board.later.some(d => d.date <= TODAY), 'only days to come')
  assert.ok(!board.orders.some(x => x.id === o.id), 'not among today\'s')
  const eve = await ok(owner.get(`/api/orders?venue_id=${V}&date=${EVE}`))
  const card = eve.orders.find(x => x.id === o.id)
  assert.equal(card.delivery.line1, '1 High Street')
  assert.equal(card.delivery_fee_pence, 250)
  const today = await ok(owner.get(`/api/ops/today?venue_id=${V}`))
  const all = JSON.stringify(today)
  assert.ok(new RegExp(fresh + ' online orders? for ').test(all) && all.includes('&date=' + EVE), 'a task on Today')
})

test('the address goes with the guest: exported, then erased', async () => {
  const [c] = await sql`SELECT id FROM customers WHERE tenant_id = ${ids.a} AND email = 'zqd@example.test'`
  const file = await owner.get(`/api/customers/${c.id}/export`)
  assert.equal(file.status, 200, file.body)
  assert.ok(file.body.includes('1 High Street'), 'in the export')
  await ok(owner.post(`/api/customers/${c.id}/anonymise`, {}), 'erased')
  const left = await sql`SELECT count(*)::int AS n FROM orders WHERE customer_id = ${c.id} AND delivery IS NOT NULL`
  assert.equal(left[0].n, 0)
  const board = await ok(owner.get(`/api/orders?venue_id=${V}&date=${EVE}`))
  assert.ok(board.orders.every(x => x.fulfilment !== 'delivery' || x.delivery.line1 === ''), 'the board still draws them')
})
