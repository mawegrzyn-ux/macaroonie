// Whether a delivery postcode exists (services/postcodeCheck.js, POST
// /order-api/venues/:id/postcode), against a stand-in for postcodes.io: what is
// asked and what is never asked, answers kept, one visitor's limit, a service
// that is slow, down or has moved, and that no answer stops an order.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import IORedis from 'ioredis'
import { startFakePostcodes } from './support/fake-postcodes.mjs'

const fake = await startFakePostcodes()
const { as, ok, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const { fillTenant } = await import('./support/fixtures.mjs')

const guest = as(null, null)
const redis = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379')
const forget = async () => { for (const k of ['mac:postcode:*', 'mac:asks:*']) { const keys = await redis.keys(k); if (keys.length) await redis.del(keys) } }
let owner, V, base
const save = over => ok(owner.put(`/api/orders/settings/${V}`, { ...base, ...over }))
const check = async postcode => (await ok(guest.post(`/order-api/venues/${V}/postcode`, { postcode }))).state

before(async () => {
  const ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  const now = (await ok(owner.get(`/api/orders/settings/${V}`))).settings
  base = {
    ...now, is_enabled: true, lead_time_mins: 0, slot_interval_mins: 15, max_days_ahead: 2, max_orders_per_slot: null, min_order_pence: 0, payment_methods: ['pay_at_venue'],
    hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ day: d, windows: [{ open: '11:00', close: '22:00' }] })),
    delivery_enabled: true, delivery_pay_on_arrival: true, delivery_areas: [{ id: 'near', name: 'Near', postcodes: ['SG12', 'BT1'], fee_pence: 250, min_order_pence: null }],
  }
  for (const k of ['venue_id', 'exists', 'tenant_id', 'created_at', 'updated_at', 'hours_extension', 'id']) delete base[k]
  await save({})
  await forget()
})
after(async () => { await forget(); redis.disconnect(); await fake.close(); await closeApp() })

test('what the list says of a postcode, asked once and kept', async () => {
  Object.assign(fake.states, { 'SG12 9ZZ': 'unknown', 'SG12 9RR': 'retired' })
  assert.equal(await check('sg129dp'), 'found')
  assert.equal(await check('SG12 9ZZ'), 'unknown')
  assert.equal(await check('SG12 9RR'), 'retired')
  assert.equal(await check('SG12 9DP'), 'found')
  assert.deepEqual(fake.asked, ['SG12 9DP', 'SG12 9ZZ', 'SG12 9RR'], 'each asked once')
  assert.deepEqual(fake.extra, [], 'only the postcode is sent')
  assert.ok(await redis.ttl('mac:postcode:SG12 9DP') > await redis.ttl('mac:postcode:SG12 9ZZ'), 'a missing one is asked about again sooner')
})

test('never asked: not whole, outside the areas, Northern Ireland, delivery off', async () => {
  fake.asked.length = 0
  for (const p of ['SG12', '', 'N1 9GU', 'BT1 5GS']) assert.equal(await check(p), null, p)
  await save({ delivery_enabled: false })
  assert.equal(await check('SG12 8AA'), null)
  await save({})
  assert.deepEqual(fake.asked, [])
})

test('slow, down or moved: nothing is said, and nothing is kept', async () => {
  for (const state of ['slow', 'broken', 'moved']) {
    fake.states['SG12 8BB'] = state
    const from = Date.now()
    assert.equal(await check('SG12 8BB'), null, state)
    assert.ok(Date.now() - from < 3500, state + ' is given up on')
  }
  delete fake.states['SG12 8BB']
  assert.equal(await check('SG12 8BB'), 'found', 'asked again once it is back')
})

test('one visitor can only make us ask so often; kept answers go on', async () => {
  await forget()
  fake.asked.length = 0
  const states = []
  for (let i = 0; i < 23; i++) states.push(await check('SG12 7A' + String.fromCharCode(65 + i)))
  assert.equal(fake.asked.length, 20)
  assert.deepEqual(states.slice(20), [null, null, null])
  assert.equal(await check('SG12 7AA'), 'found')
  const [key] = await redis.keys('mac:asks:postcode:*')
  assert.ok(await redis.ttl(key) > 0, 'the count ends')
  assert.ok(!key.includes('127.0.0.1'), 'no address is kept')
})

test('a postcode that is not on the list still orders', async () => {
  const page = await ok(guest.get(`/order-api/venues/${V}`))
  const dish = page.menus.flatMap(m => m.sections.flatMap(s => s.items)).find(i => i.price_pence > 0 && !i.sold_out && i.kind !== 'combo')
  const choices = Object.fromEntries((dish.choices || []).filter(c => c.min > 0).map(c => [c.key, c.options.slice(0, c.min).map(o => o.id)]))
  const day = page.ordering.dates.at(-1)
  const at = (await ok(guest.get(`/order-api/venues/${V}/slots?date=${day}&how=delivery`))).slots.find(s => s.available).at
  const r = await guest.post(`/order-api/venues/${V}/orders`, {
    lines: [{ item_id: dish.id, qty: 1, choices }], when: at, data_consent: true, payment_method: 'pay_at_venue', fulfilment: 'delivery',
    customer: { name: 'Zqd Guest', email: 'zqd@example.test', phone: '07700900412' }, delivery: { line1: '1 New Street', postcode: 'SG12 9ZZ' },
  })
  assert.equal(r.status, 201, r.body)
})
