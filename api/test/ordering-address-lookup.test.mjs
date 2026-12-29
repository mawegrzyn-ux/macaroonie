// Guests pick their delivery address from a list (services/addressLookup.js,
// migration 436), against a stand-in for Ideal Postcodes: the key kept sealed
// and never sent back, what a lookup costs, the visitor's and the day's limits
// (guests at the same moment too), and typing left when the service refuses, is
// slow or has nothing.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import IORedis from 'ioredis'
import { startFakeIdealPostcodes, GOOD_KEY } from './support/fake-ideal-postcodes.mjs'

const fake = await startFakeIdealPostcodes()
const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { fillTenant } = await import('./support/fixtures.mjs')
const { toBoxes } = await import('../src/services/addressLookup.js')

const guest = as(null, null)
const PATH = '/api/orders/address-lookup'
const redis = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379')
const newVisitor = async () => { const k = await redis.keys('mac:asks:address:*'); if (k.length) await redis.del(k) }
let ids, owner, V, base
const save = over => ok(owner.put(`/api/orders/settings/${V}`, { ...base, ...over }))
const find = async (postcode = 'SG12 9DP') => ok(guest.post(`/order-api/venues/${V}/addresses`, { postcode }))
const offered = async () => (await ok(guest.get(`/order-api/venues/${V}`))).ordering.delivery.find_address
const view = () => ok(owner.get(PATH))
const today = async () => (await view()).used.today

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  base = {
    ...(await ok(owner.get(`/api/orders/settings/${V}`))).settings, is_enabled: true, payment_methods: ['pay_at_venue'],
    delivery_enabled: true, delivery_pay_on_arrival: true, delivery_areas: [{ id: 'near', name: 'Near', postcodes: ['SG12'], fee_pence: 250, min_order_pence: null }],
  }
  for (const k of ['venue_id', 'exists', 'tenant_id', 'created_at', 'updated_at', 'hours_extension', 'id']) delete base[k]
  await save({})
  await ok(owner.delete(PATH))
  await sql`DELETE FROM address_lookup_days WHERE tenant_id = ${ids.a}`
})
beforeEach(newVisitor)
after(async () => { await newVisitor(); redis.disconnect(); await fake.close(); await closeApp() })

test('with no key the page is as it was, and nothing is asked', async () => {
  assert.equal(await offered(), false)
  assert.deepEqual(await find(), { off: 'unavailable' })
  assert.deepEqual(fake.asked, [])
  assert.equal((await view()).saved, false)
})

test('the key: checked, sealed, never sent back, and only for Manage', async () => {
  const refused = async (api_key, re) => { const r = await owner.put(PATH, { api_key }); assert.equal(r.status, 422, r.body); assert.match(r.json.error, re) }
  await refused('uk_secret', /management key/)
  await refused('hello there', /starts with ak_/)
  await refused('ak_wrong', /doesn't know that key/)
  assert.equal((await owner.put(PATH, { daily_limit: 9 })).status, 409, 'no limit without a key')
  assert.equal((await as(A.viewer, ids.a).put(PATH, { api_key: GOOD_KEY })).status, 403)
  assert.equal((await view()).saved, false)

  const r = await owner.put(PATH, { api_key: ' ' + GOOD_KEY + ' ' })
  assert.equal(r.status, 200, r.body)
  assert.equal(r.json.checked, true)
  assert.ok(!r.body.includes(GOOD_KEY) && !(await owner.get(PATH)).body.includes(GOOD_KEY), 'never sent back')
  assert.deepEqual([r.json.key_hint, r.json.daily_limit, r.json.problem], ['4321', 50, null])
  const [row] = await sql`SELECT api_key FROM address_lookup_settings WHERE tenant_id = ${ids.a}`
  assert.match(row.api_key, /^v1:/, 'sealed')
  assert.equal(await offered(), true)
  assert.equal((await ok(as(B.owner, ids.b).get(PATH))).saved, false, 'another group has none')
})

test('the list: each address in the boxes it belongs in, one credit, only the postcode sent', async () => {
  const { addresses } = await find('sg129dp')
  assert.deepEqual(addresses, [
    { line1: '1 High Street', line2: 'Zqd Books Ltd', town: 'Ware' },
    { line1: '2 High Street', line2: 'Flat 2', town: 'Ware' },
    { line1: '2 High Street', line2: 'Flat 10', town: 'Ware' },
    { line1: '12 High Street', line2: '', town: 'Ware' },
    { line1: 'Rose Cottage', line2: '', town: 'Ware' },
  ])
  assert.deepEqual(fake.asked.splice(0), ['SG12 9DP'])
  assert.equal(await today(), 1)
  for (const h of ['referer', 'x-forwarded-for', 'idpc-source-ip']) assert.equal(fake.headers[0][h], undefined, h)
  assert.deepEqual(toBoxes({ line_1: '3 Mill Mews', line_2: 'High Street', thoroughfare: 'High Street', dependant_thoroughfare: 'Mill Mews', post_town: 'Ware' }), { line1: '3 Mill Mews', line2: 'High Street', town: 'Ware' })
})

test('free: a postcode with none. Never asked: outside the areas, or while paused', async () => {
  const was = await today()
  assert.deepEqual(await find('SG12 9ZZ'), { addresses: [] })
  assert.equal(await today(), was)
  fake.asked.length = 0
  assert.deepEqual(await find('N1 9GU'), { off: 'unavailable' })
  await save({ is_paused: true })
  assert.deepEqual(await find(), { off: 'unavailable' })
  await save({ is_paused: false })
  assert.deepEqual(fake.asked, [])
})

test('limits: a visitor\'s five an hour, and the group\'s day, which guests at once can\'t pass together', async () => {
  const from = fake.charged
  for (let i = 0; i < 5; i++) assert.ok((await find()).addresses)
  assert.deepEqual(await find(), { off: 'visitor' })
  assert.equal(fake.charged, from + 5)

  await newVisitor()
  const used = await today()
  await ok(owner.put(PATH, { daily_limit: used + 2 }))
  const all = await Promise.all([1, 2, 3, 4].map(() => find()))
  assert.equal(all.filter(r => r.addresses).length, 2)
  assert.equal(all.filter(r => r.off === 'limit').length, 2)
  assert.equal(fake.charged, from + 7)
  assert.equal(await today(), used + 2)
  await ok(owner.put(PATH, { daily_limit: 100 }))
})

test('refused by the service: said in the office, not offered for a while, then tried again', async () => {
  const was = await today()
  for (const [refuse, problem] of [[{ status: 402, code: 4020 }, 'credit'], [{ status: 402, code: 4021 }, 'limit'], [{ status: 401, code: 4011 }, 'key']]) {
    fake.refuse = refuse
    assert.deepEqual(await find(), { off: 'unavailable' })
    assert.equal((await view()).problem, problem)
    assert.equal(await offered(), false)
    fake.refuse = null
    fake.asked.length = 0
    assert.deepEqual(await find(), { off: 'unavailable' }, 'a page left open')
    assert.deepEqual(fake.asked, [], 'left alone for now')
    await sql`UPDATE address_lookup_settings SET problem_at = now() - interval '16 minutes' WHERE tenant_id = ${ids.a}`
    assert.equal(await offered(), true)
    await newVisitor()
  }
  assert.equal(await today(), was, 'a refusal costs nothing')
  assert.ok((await find()).addresses)
  assert.equal((await view()).problem, null, 'it works again')
})

test('slow or broken: the guest types, and only what may have been charged is counted', async () => {
  const was = await today()
  fake.refuse = { status: 500, code: 5000 }
  assert.deepEqual(await find(), { off: 'unavailable' })
  assert.equal(await today(), was)
  assert.equal((await view()).problem, null, 'not the key\'s fault')
  fake.refuse = null
  fake.slow = 6000
  const from = Date.now()
  assert.deepEqual(await find(), { off: 'unavailable' })
  assert.ok(Date.now() - from < 5500)
  fake.slow = 0
  assert.equal(await today(), was + 1)
})

test('a key with no credit yet is saved and says so; removed, guests type again', async () => {
  fake.available = false
  assert.equal((await ok(owner.put(PATH, { api_key: GOOD_KEY }))).problem, 'credit')
  assert.equal((await view()).daily_limit, 100, 'the limit stays')
  fake.available = true
  assert.equal((await ok(owner.delete(PATH))).saved, false)
  assert.equal(await offered(), false)
})
