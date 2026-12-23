// Bookings wave 4, part 1 (migration 390), against a stand-in Stripe:
//   [bookings.deposit-bands]   a deposit by party size bands and by sitting,
//                              saved whole with the rule, quoted to the
//                              widget, taken by the widget's hold.
//   [bookings.holds-test-live] a hold keeps its deposit's test or live
//                              mode; after the platform's keys move between
//                              test and live its PaymentIntent is neither
//                              cancelled nor read at Stripe, and the guest
//                              is told in words.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, PLATFORM } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { openDay } from './support/fixtures/bookings.mjs'
import { startFakeStripe, PLATFORM_KEY, PLATFORM_LIVE_KEY } from './support/fake-stripe-connect.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { cancelDepositIntent } from '../src/services/depositSvc.js'
import { env } from '../src/config/env.js'

let ids, owner, fake, W, account

async function call(method, url, { body } = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}

// Free slots on an open day n ahead for `covers`, one at a time.
const used = new Set()
async function freeSlot(covers, n = 3) {
  const date = openDay(n)
  const s = await call('GET', `/widget-api/venues/${W}/slots?date=${date}&covers=${covers}`)
  assert.equal(s.status, 200, s.body)
  const free = s.json.find(x => x.available && x.table_id && !used.has(date + x.slot_time + x.table_id))
  assert.ok(free, 'a free slot on ' + date + ' for ' + covers)
  used.add(date + free.slot_time + free.table_id)
  return { date, ...free }
}
async function hold(covers, guest = {}, n = 3) {
  const slot = await freeSlot(covers, n)
  const r = await call('POST', `/widget-api/venues/${W}/holds`, { body: {
    starts_at: slot.date + 'T' + slot.slot_time + ':00', covers, table_id: slot.table_id,
    guest_name: 'Band Guest', guest_email: 'band@zqx.test', ...guest,
  } })
  return { ...r, slot }
}
const BANDS = [
  { min_covers: 1, max_covers: 2, type: 'none' },
  { min_covers: 3, max_covers: 4, type: 'per_cover', amount: 10 },
  { min_covers: 5, max_covers: null, type: 'fixed', amount: 50 },
]
const saveRule = body => owner.post(`/api/venues/${W}/deposit-rules`, { requires_deposit: true, currency: 'GBP', refund_hours_before: 24, ...body })

before(async () => {
  fake = await startFakeStripe()
  fake.st.n = 700_000_000 + Math.floor(Math.random() * 1000) * 1000
  env.STRIPE_API_URL = fake.base
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  W = filled.ids.venue
  await ok(as(PLATFORM, null).put('/api/platform/stripe', { secret: PLATFORM_KEY, publishable: 'pk_test_pub_5678', webhook: 'whsec_bands_1' }))
  const link = await ok(owner.post('/api/stripe/connect', { return_url: 'https://office.macaroonie.com/orders/settings' }))
  account = link.url.split('/').at(-1)
  fake.enable(account)
  await ok(owner.post('/api/stripe/refresh', {}))
})
after(async () => { await closeApp(); await fake?.close() })

test('bands are saved whole with the rule, checked, and given back in order', async () => {
  const bad = await saveRule({ deposit_type: null, deposit_amount: null, bands: [{ min_covers: 4, max_covers: 2, type: 'fixed', amount: 5 }] })
  assert.equal(bad.status, 422)
  assert.match(bad.json.error, /^Band 1: To can't be below From/)
  const none = await saveRule({ deposit_type: null, deposit_amount: null, bands: [] })
  assert.equal(none.status, 422, 'an amount or a band')
  assert.match(none.json.error, /add a band/)

  // Bands alone (no amount of the rule's own): parties no band fits pay nothing.
  const saved = await ok(saveRule({ deposit_type: null, deposit_amount: null, bands: BANDS }))
  assert.deepEqual(saved.bands.map(b => [b.min_covers, b.max_covers, b.type, b.amount]), [[1, 2, 'none', null], [3, 4, 'per_cover', 10], [5, null, 'fixed', 50]])
  const got = await ok(owner.get(`/api/venues/${W}/deposit-rules`))
  assert.equal(got.bands.length, 3)

  // PATCH can replace the bands alone, keeping the rest.
  const patched = await ok(owner.patch(`/api/venues/${W}/deposit-rules`, { bands: [...BANDS].reverse() }))
  assert.equal(patched.bands[0].min_covers, 5)
  assert.equal(patched.refund_hours_before, 24)
  await ok(owner.patch(`/api/venues/${W}/deposit-rules`, { bands: BANDS }))

  // The widget is told deposits depend on the party (no single amount).
  const v = await call('GET', `/widget-api/venues/${W}`)
  assert.equal(v.json.deposit.required, true)
  assert.equal(v.json.deposit.banded, true)
  assert.equal(v.json.deposit.amount_pence, null)
  assert.equal(v.json.deposit.online, true)

  // A viewer can't change it.
  assert.equal((await as(A.viewer, ids.a).post(`/api/venues/${W}/deposit-rules`, { requires_deposit: false })).status, 403)
})

test('the widget is quoted by party size and the hold asks exactly that', async () => {
  const q = (covers, time = '19:00') => call('GET', `/widget-api/venues/${W}/deposit?time=${time}&covers=${covers}`)
  assert.deepEqual((await q(2)).json, { pence: 0, each_pence: 0, type: null, currency: 'GBP', refund_hours_before: null, collect: 'charge', policy: null })
  assert.deepEqual((await q(4)).json, { pence: 4000, each_pence: 1000, type: 'per_cover', currency: 'GBP', refund_hours_before: 24, collect: 'charge', policy: null })
  assert.equal((await q(8)).json.pence, 5000)
  assert.equal((await q(2, '7pm')).status, 400, 'HH:MM only')

  // 2 guests: band 1 asks nothing, so a free booking.
  const small = await hold(2, { guest_name: 'Small Party' })
  assert.equal(small.status, 201, small.body)
  assert.equal((await call('POST', `/widget-api/venues/${W}/holds/${small.json.id}/deposit`, { body: {} })).status, 422, 'no deposit to pay')
  const free = await call('POST', `/widget-api/venues/${W}/holds/${small.json.id}/confirm`, { body: {} })
  assert.equal(free.status, 201, free.body)

  // 4 guests: 4 x £10, and no free booking.
  const four = await hold(4, { guest_name: 'Four Guests' })
  assert.equal(four.status, 201, four.body)
  assert.equal((await call('POST', `/widget-api/venues/${W}/holds/${four.json.id}/confirm`, { body: {} })).status, 422)
  const d = await call('POST', `/widget-api/venues/${W}/holds/${four.json.id}/deposit`, { body: {} })
  assert.equal(d.status, 200, d.body)
  assert.equal(d.json.amount_pence, 4000)
  assert.equal(fake.st.pis[d.json.payment_intent].amount, 4000)
  // A large party with no email is refused before the hold (the receipt).
  const noEmail = await hold(3, { guest_email: null })
  assert.equal(noEmail.status, 422)
  assert.match(noEmail.json.error, /email/)
})

test('bands by sitting: the band with the booking\'s time wins over the rest', async () => {
  const slot = await freeSlot(2, 4)
  const [h, m] = slot.slot_time.split(':').map(Number)
  const until = String((h + 1) % 24).padStart(2, '0') + ':' + String(m).padStart(2, '0')
  // Dinner (the picked time to an hour later): £7 a booking for any party; else the size bands.
  await ok(saveRule({ deposit_type: null, deposit_amount: null, bands: [
    { min_covers: 1, max_covers: null, from_time: slot.slot_time, until_time: until, type: 'fixed', amount: 7 },
    ...BANDS,
  ] }))
  assert.equal((await call('GET', `/widget-api/venues/${W}/deposit?time=${slot.slot_time}&covers=2`)).json.pence, 700)
  assert.equal((await call('GET', `/widget-api/venues/${W}/deposit?time=${until}&covers=2`)).json.pence, 0, 'until is not in it')
  const r = await call('POST', `/widget-api/venues/${W}/holds`, { body: {
    starts_at: slot.date + 'T' + slot.slot_time + ':00', covers: 2, table_id: slot.table_id,
    guest_name: 'Dinner Pair', guest_email: 'dinner@zqx.test',
  } })
  assert.equal(r.status, 201, r.body)
  const d = await call('POST', `/widget-api/venues/${W}/holds/${r.json.id}/deposit`, { body: {} })
  assert.equal(d.json.amount_pence, 700, 'the sitting band, on the venue\'s clock')
  await ok(saveRule({ deposit_type: null, deposit_amount: null, bands: BANDS }))
})

test('a hold keeps its test or live mode; after the keys move it is said in words, Stripe isn\'t asked', async () => {
  const h = await hold(4, { guest_name: 'Mode Mover' })
  const d = await call('POST', `/widget-api/venues/${W}/holds/${h.json.id}/deposit`, { body: {} })
  assert.equal(d.status, 200, d.body)
  const [row] = await sql`SELECT stripe_livemode, stripe_account FROM booking_holds WHERE id = ${h.json.id}`
  assert.equal(row.stripe_livemode, false, 'made with test keys')
  assert.equal(row.stripe_account, account)

  const pa = as(PLATFORM, null)
  await ok(pa.put('/api/platform/stripe', { secret: PLATFORM_LIVE_KEY, publishable: 'pk_live_pub_5678' }))
  try {
    // The guest's confirm: the test payment can't be read with live keys.
    const before = fake.calls.length
    const c = await call('POST', `/widget-api/venues/${W}/holds/${h.json.id}/deposit/confirm`, { body: { payment_intent: d.json.payment_intent } })
    assert.equal(c.status, 409, c.body)
    assert.match(c.json.error, /call the restaurant/)
    assert.equal(fake.calls.slice(before).filter(x => x.path.includes(d.json.payment_intent)).length, 0, 'Stripe not asked')

    // Cancelling it: words, no call.
    const words = await cancelDepositIntent(ids.a, { stripe_pi_id: d.json.payment_intent, stripe_account: account, stripe_livemode: false })
    assert.match(words.words, /test payment, and the platform's Stripe keys are live keys now/)

    // Asked for the form again: a new live PaymentIntent, the old test one left alone.
    const again = await call('POST', `/widget-api/venues/${W}/holds/${h.json.id}/deposit`, { body: {} })
    assert.equal(again.status, 200, again.body)
    assert.notEqual(again.json.payment_intent, d.json.payment_intent)
    assert.equal(fake.st.pis[again.json.payment_intent].livemode, true)
    assert.equal(fake.st.pis[d.json.payment_intent].status, 'requires_payment_method', 'the test one is not touched')
    const [now] = await sql`SELECT stripe_livemode FROM booking_holds WHERE id = ${h.json.id}`
    assert.equal(now.stripe_livemode, true)

    // The staff let the hold go: its live payment is cancelled in live mode.
    assert.equal((await owner.delete(`/api/bookings/holds/${h.json.id}`)).status, 200)
    for (let i = 0; i < 20 && fake.st.pis[again.json.payment_intent].status !== 'canceled'; i++) await new Promise(r => setTimeout(r, 25))
    assert.equal(fake.st.pis[again.json.payment_intent].status, 'canceled')
  } finally {
    await ok(pa.put('/api/platform/stripe', { secret: PLATFORM_KEY, publishable: 'pk_test_pub_5678' }))
  }
  // Back on test keys, a test hold's payment is cancelled as before.
  const h2 = await hold(4, { guest_name: 'Mode Stayer' })
  const d2 = await call('POST', `/widget-api/venues/${W}/holds/${h2.json.id}/deposit`, { body: {} })
  assert.deepEqual(await cancelDepositIntent(ids.a, { stripe_pi_id: d2.json.payment_intent, stripe_account: account, stripe_livemode: false }), { cancelled: true })
  assert.equal(fake.st.pis[d2.json.payment_intent].status, 'canceled')
})
