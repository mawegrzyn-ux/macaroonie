// Clear test bookings on the Test data page (migration 370,
// api/src/routes/testData.js). The generator marks what it makes
// (bookings.is_generated) and Clear removes only those: a booking made any
// other way is left, and so is a generated one with a payments row (each is
// a Stripe PaymentIntent; money is never removed by a test tool). The dry
// run counts the same way.
//
// One day ahead at the fixture venue (openDay, so it holds at any hour):
//   a deposit booking paid through the widget against a stand-in Stripe
//   an office booking (admin-override, unallocated)
//   a booking made before 370 by the old generator: unmarked
//   the generator's bookings, one of them given a payments row
// then test bookings given a guest's details (kept), and a confirmed delete
// whose count moved since the dry run (409, nothing deleted).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { openDay } from './support/fixtures/bookings.mjs'
import { startFakeStripe, PLATFORM_KEY } from './support/fake-stripe-connect.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { env } from '../src/config/env.js'

const WEBHOOK = 'whsec_test_clear_bookings_1'
let ids, owner, fake, V, VB, day
const made = {}

/** The widget's request (no sign-in). */
async function pub(method, url, body) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body ? { 'content-type': 'application/json' } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}

const clear = (body, who = owner, venue = V) => who.post(`/api/venues/${venue}/test-data/clear`, body)
const range = () => ({ mode: 'range', date_from: day, date_to: day })
const atVenue = async () => (await sql`
  SELECT id, is_generated FROM bookings WHERE venue_id = ${V}
`)

before(async () => {
  fake = await startFakeStripe()
  env.STRIPE_API_URL = fake.base
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  const fb = await fillTenant(B.owner, ids.b, { mark: 'Yyc', slug: 'yyc' })
  assert.deepEqual(fb.failed, [], 'fixtures B')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  VB = fb.ids.venue
  day = openDay(3)
  await ok(as(PLATFORM, null).put('/api/platform/stripe', { secret: PLATFORM_KEY, publishable: 'pk_test_pub_5678', webhook: WEBHOOK }))
})
after(async () => { await closeApp(); await fake?.close() })

test('a deposit paid through the widget makes a booking with a Stripe payment', async () => {
  await ok(owner.post(`/api/venues/${V}/deposit-rules`, { requires_deposit: true, deposit_type: 'fixed', deposit_amount: 10, currency: 'GBP', refund_hours_before: 24 }))
  const link = await ok(owner.post('/api/stripe/connect', { return_url: 'https://office.macaroonie.com/orders/settings' }))
  fake.enable(link.url.split('/').at(-1))
  await ok(owner.post('/api/stripe/refresh', {}))

  const slots = await pub('GET', `/widget-api/venues/${V}/slots?date=${day}&covers=2`)
  assert.equal(slots.status, 200, slots.body)
  const slot = slots.json.find(s => s.available && s.table_id)
  assert.ok(slot, 'a free slot on ' + day)
  const h = await pub('POST', `/widget-api/venues/${V}/holds`, {
    starts_at: day + 'T' + slot.slot_time + ':00', covers: 2, table_id: slot.table_id,
    guest_name: 'Penny Paid', guest_email: 'penny@zqx.test',
  })
  assert.equal(h.status, 201, h.body)
  const d = await pub('POST', `/widget-api/venues/${V}/holds/${h.json.id}/deposit`, {})
  assert.equal(d.status, 200, d.body)
  fake.succeed(d.json.payment_intent)
  const booked = await pub('POST', `/widget-api/venues/${V}/holds/${h.json.id}/deposit/confirm`, { payment_intent: d.json.payment_intent })
  assert.equal(booked.status, 201, booked.body)
  made.paid = booked.json.id
  const [p] = await sql`SELECT stripe_pi_id, status FROM payments WHERE booking_id = ${made.paid}`
  assert.equal(p.stripe_pi_id, d.json.payment_intent)
  assert.equal(p.status, 'succeeded')
  const [b] = await sql`SELECT is_generated FROM bookings WHERE id = ${made.paid}`
  assert.equal(b.is_generated, false, 'a guest\'s booking is not test data')
  // Back to no deposit, so the office booking below is an ordinary one.
  await ok(owner.post(`/api/venues/${V}/deposit-rules`, { requires_deposit: false, currency: 'GBP' }))
})

test('an office booking and one the generator made before migration 370 are not marked', async () => {
  const office = await ok(owner.post('/api/bookings/admin-override', {
    venue_id: V, date: day, time: '13:00', covers: 2, guest_name: 'Rita Real', guest_email: 'rita@zqx.test',
  }))
  made.office = office.id
  const [b] = await sql`SELECT is_generated FROM bookings WHERE id = ${made.office}`
  assert.equal(b.is_generated, false)

  // The old generator's row: its words, but no mark (no backfill).
  const [old] = await sql`
    INSERT INTO bookings (venue_id, table_id, tenant_id, starts_at, ends_at, covers, guest_name, guest_email, guest_notes, status)
    VALUES (${V}, ${office.table_id}, ${ids.a}, ${day + 'T14:00:00Z'}, ${day + 'T15:30:00Z'}, 2, 'Test Guest 999',
            'seed+test999@macaroonie.test', 'Seeded test booking', 'confirmed')
    RETURNING id, is_generated
  `
  assert.equal(old.is_generated, false)
  made.old = old.id
})

test('the generator marks every booking it makes', async () => {
  const before = (await atVenue()).length
  const r = await ok(owner.post(`/api/venues/${V}/test-data/seed`, { date_from: day, date_to: day, occupancy_pct: 100 }))
  assert.ok(r.created >= 2, 'made some: ' + r.created)
  const rows = await atVenue()
  assert.equal(rows.length, before + r.created)
  const seeded = await sql`
    SELECT id FROM bookings
     WHERE venue_id = ${V} AND is_generated
       AND starts_at >= ${day}::date AND starts_at < ${day}::date + 1
  `
  assert.equal(seeded.length, r.created, 'all marked, all on the day')
  made.seeded = seeded.map(x => x.id)
  // A generated booking that has a payments row (as the Stripe webhook writes one).
  made.seededPaid = made.seeded[0]
  await sql`
    INSERT INTO payments (booking_id, tenant_id, stripe_pi_id, amount, currency, status)
    VALUES (${made.seededPaid}, ${ids.a}, 'pi_test_clear_seeded_1', 10, 'GBP', 'succeeded')
  `
})

test('the dry run counts what Clear removes, what it skips for a payment and what it leaves', async () => {
  const inDay = (await sql`
    SELECT count(*)::int AS n FROM bookings
     WHERE venue_id = ${V} AND starts_at >= ${day}::date AND starts_at < ${day}::date + 1
  `)[0].n
  const dry = await ok(clear({ ...range(), dry_run: true }))
  assert.equal(dry.count, made.seeded.length - 1, 'the generated ones without a payment')
  assert.equal(dry.deleted, 0)
  assert.equal(dry.skipped, 1, 'the generated one with a payment')
  assert.equal(dry.others, inDay - made.seeded.length, 'the paid, office and old bookings, and any of the fixture\'s')
  assert.ok(dry.others >= 3)
  assert.equal((await atVenue()).length >= inDay, true, 'nothing removed')

  const unconfirmed = await clear(range())
  assert.equal(unconfirmed.status, 422, 'confirm is needed to delete')
})

test('Clear removes only the generator\'s unpaid bookings; payments and real bookings stay', async () => {
  const paymentsBefore = (await sql`SELECT count(*)::int AS n FROM payments WHERE tenant_id = ${ids.a}`)[0].n
  const r = await ok(clear({ ...range(), confirm: true }))
  assert.equal(r.deleted, made.seeded.length - 1)
  assert.equal(r.count, r.deleted)
  assert.equal(r.skipped, 1)

  const left = new Set((await atVenue()).map(b => b.id))
  for (const id of made.seeded) {
    assert.equal(left.has(id), id === made.seededPaid, id === made.seededPaid ? 'the paid test booking stays' : 'a test booking goes')
  }
  for (const k of ['paid', 'office', 'old']) assert.ok(left.has(made[k]), k + ' booking stays')
  assert.equal((await sql`SELECT count(*)::int AS n FROM payments WHERE tenant_id = ${ids.a}`)[0].n, paymentsBefore, 'no payment removed')

  const again = await ok(clear({ ...range(), dry_run: true }))
  assert.deepEqual({ count: again.count, skipped: again.skipped }, { count: 0, skipped: 1 })
})

test('Every test booking of the venue: the whole venue, the same rule', async () => {
  // The fixture's own seeded bookings (October) are the generator's too.
  const marked = (await sql`SELECT count(*)::int AS n FROM bookings WHERE venue_id = ${V} AND is_generated`)[0].n
  const dry = await ok(clear({ mode: 'all', dry_run: true }))
  assert.equal(dry.count, marked - 1)
  assert.equal(dry.skipped, 1)
  const r = await ok(clear({ mode: 'all', confirm: true }))
  assert.equal(r.deleted, marked - 1)
  const rows = await atVenue()
  assert.deepEqual(rows.filter(b => b.is_generated).map(b => b.id), [made.seededPaid])
  for (const k of ['paid', 'office', 'old']) assert.ok(rows.some(b => b.id === made[k]), k + ' booking stays')
})

// The venue's unpaid test bookings.
const seedCount = async () => (await sql`
  SELECT count(*)::int AS n FROM bookings
   WHERE venue_id = ${V} AND is_generated AND id <> ${made.seededPaid}
`)[0].n
const markOf = async id => (await sql`SELECT is_generated, customer_id FROM bookings WHERE id = ${id}`)[0]

/** Generates test bookings on the day again (times over); the day's unpaid
 *  test bookings after it, in time order. */
async function seedDay(times = 1) {
  const before = await seedCount()
  let created = 0
  for (let i = 0; i < times; i++) {
    created += (await ok(owner.post(`/api/venues/${V}/test-data/seed`, { date_from: day, date_to: day, occupancy_pct: 100 }))).created
  }
  const rows = await sql`
    SELECT id FROM bookings
     WHERE venue_id = ${V} AND is_generated AND id <> ${made.seededPaid}
       AND starts_at >= ${day}::date AND starts_at < ${day}::date + 1
     ORDER BY starts_at, id
  `
  assert.ok(created > 0, 'made some')
  assert.equal(rows.length, before + created, 'all on the day, all unpaid')
  return rows.map(x => x.id)
}

test('a test booking staff give a guest\'s name, email or phone is the guest\'s: Clear keeps it', async () => {
  assert.equal(await seedCount(), 0)
  const seeded = await seedDay(2)
  assert.ok(seeded.length >= 4, 'enough to edit: ' + seeded.length)
  const [given, phoned, covers, same] = seeded

  // A real guest's name and email (the drawer, or Pepper's update_guest_details through this route).
  await ok(owner.patch(`/api/bookings/${given}/guest`, { guest_name: 'Rosa Real', guest_email: 'rosa@zqx.test', guest_notes: 'Anniversary' }))
  const g = await markOf(given)
  assert.equal(g.is_generated, false, 'the guest\'s booking now')
  assert.ok(g.customer_id, 'linked to the guest')
  // A phone number alone makes it a guest's too.
  await ok(owner.patch(`/api/bookings/${phoned}/guest`, { guest_phone: '07700 900123' }))
  assert.equal((await markOf(phoned)).is_generated, false)
  // Covers and notes alone leave a test booking a test one, and so does its own name sent again.
  await ok(owner.patch(`/api/bookings/${covers}/guest`, { covers: 2, guest_notes: 'Window please' }))
  assert.equal((await markOf(covers)).is_generated, true)
  const [own] = await sql`SELECT guest_name FROM bookings WHERE id = ${same}`
  await ok(owner.patch(`/api/bookings/${same}/guest`, { guest_name: own.guest_name }))
  assert.equal((await markOf(same)).is_generated, true)

  const dry = await ok(clear({ ...range(), dry_run: true }))
  assert.equal(dry.count, seeded.length - 2, 'the two given a guest are not counted as test bookings')
  const r = await ok(clear({ ...range(), confirm: true, expected_count: dry.count }))
  assert.equal(r.deleted, seeded.length - 2)
  const left = new Set((await atVenue()).map(b => b.id))
  assert.ok(left.has(given), 'the guest\'s booking stays')
  assert.ok(left.has(phoned), 'the booking with a guest\'s phone stays')
  assert.ok(!left.has(covers) && !left.has(same), 'the test bookings go')
})

test('a confirmed delete whose count has moved since the dry run deletes nothing', async () => {
  assert.equal(await seedCount(), 0)
  const first = await seedDay()
  const dry = await ok(clear({ ...range(), dry_run: true }))
  assert.equal(dry.count, first.length)
  // Someone generates more while the confirmation is open.
  const both = await seedDay()
  assert.ok(both.length > first.length)
  const stale = await clear({ ...range(), confirm: true, expected_count: dry.count })
  assert.equal(stale.status, 409, stale.body)
  assert.equal(stale.json.code, 'count_changed')
  assert.equal(await seedCount(), both.length, 'nothing deleted')

  const again = await ok(clear({ ...range(), dry_run: true }))
  assert.equal(again.count, both.length)
  const r = await ok(clear({ ...range(), confirm: true, expected_count: again.count }))
  assert.equal(r.deleted, both.length)
  assert.equal(await seedCount(), 0)
})

test('another group\'s venue and a viewer are refused', async () => {
  assert.equal((await clear({ mode: 'all', dry_run: true }, owner, VB)).status, 404, 'B\'s venue from A')
  assert.equal((await clear({ mode: 'all', dry_run: true }, as(A.viewer, ids.a))).status, 403, 'a viewer')
  assert.equal((await sql`SELECT count(*)::int AS n FROM bookings WHERE venue_id = ${VB} AND is_generated`)[0].n > 0, true,
    'B\'s fixture test bookings untouched')
})
