// Bookings wave 4, part 2 (migration 391), against a stand-in Stripe:
//   [bookings.deposit-link]      staff ask for a deposit after booking (a
//                                staff booking too) with a pay link; the
//                                guest pays on the link's page; the page's
//                                confirm and the webhook settle it once; a
//                                pay-by time expires it, flagged, the
//                                booking kept; Send again and Cancel.
//   [bookings.card-hold-no-show] a card hold venue saves the guest's card
//                                (widget and link), nothing charged, the
//                                policy agreed first; staff charge the
//                                no-show or a late cancel's fee
//                                off-session; requires_action and a decline
//                                are said in words.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { openDay } from './support/fixtures/bookings.mjs'
import { startFakeStripe, PLATFORM_KEY } from './support/fake-stripe-connect.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { signPayload } from '../src/services/stripeConnect.js'
import { sweepRequests } from '../src/services/depositRequestSvc.js'
import { env } from '../src/config/env.js'

let ids, owner, fake, W, account, tables
const WEBHOOK = 'whsec_link_1'

async function call(method, url, { body, headers = {}, raw } = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body !== undefined || raw !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    payload: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}
const hook = (type, obj) => {
  const raw = JSON.stringify({ id: 'evt_' + obj.id, type, account, data: { object: obj } })
  return call('POST', '/webhooks/payments/stripe', { raw, headers: { 'stripe-signature': signPayload(raw, WEBHOOK) } })
}
const tokenOf = link => link.split('/manage/pay/')[1]
const waitFor = async (fn, what) => {
  for (let i = 0; i < 40; i++) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 50)) }
  assert.fail('waited for ' + what)
}

// A staff booking ahead (n days, a time on the venue's clock), on its own table.
let at = 0
async function staffBooking(name, { n = 3, covers = 2, email = 'guest@zqx.test' } = {}) {
  const times = ['13:00', '13:45', '14:30', '15:15', '16:00', '16:45', '17:30', '18:15', '19:00', '19:45']
  const time = times[at % times.length]
  const day = openDay(n + Math.floor(at / times.length))
  at++
  const b = await owner.post('/api/bookings/admin-override', { venue_id: W, date: day, time, covers, table_ids: [tables[0]], guest_name: name, guest_email: email })
  assert.equal(b.status, 201, b.body)
  return b.json
}
const ask = (bookingId, body = {}) => owner.post('/api/deposit-requests', { booking_id: bookingId, ...body })

// A widget hold for a free slot.
const usedSlots = new Set()
async function widgetHold(guest = {}, covers = 2, n = 4) {
  const date = openDay(n)
  const s = await call('GET', `/widget-api/venues/${W}/slots?date=${date}&covers=${covers}`)
  const slot = s.json.find(x => x.available && x.table_id && !usedSlots.has(date + x.slot_time + x.table_id))
  assert.ok(slot, 'a free slot')
  usedSlots.add(date + slot.slot_time + slot.table_id)
  const r = await call('POST', `/widget-api/venues/${W}/holds`, { body: {
    starts_at: date + 'T' + slot.slot_time + ':00', covers, table_id: slot.table_id,
    guest_name: 'Card Holder', guest_email: 'card@zqx.test', ...guest,
  } })
  assert.equal(r.status, 201, r.body)
  return r.json
}

before(async () => {
  fake = await startFakeStripe()
  fake.st.n = 600_000_000 + Math.floor(Math.random() * 1000) * 1000
  env.STRIPE_API_URL = fake.base
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  await fillTenant(B.owner, ids.b, { mark: 'Yyc', slug: 'yyc' })
  owner = as(A.owner, ids.a)
  W = filled.ids.venue
  tables = (await ok(owner.get(`/api/venues/${W}/tables`))).filter(t => !t.is_unallocated).map(t => t.id)
  await ok(as(PLATFORM, null).put('/api/platform/stripe', { secret: PLATFORM_KEY, publishable: 'pk_test_pub_5678', webhook: WEBHOOK }))
  const link = await ok(owner.post('/api/stripe/connect', { return_url: 'https://office.macaroonie.com/orders/settings' }))
  account = link.url.split('/').at(-1)
  fake.enable(account)
  await ok(owner.post('/api/stripe/refresh', {}))
  await ok(owner.post(`/api/venues/${W}/deposit-rules`, { requires_deposit: true, deposit_type: 'fixed', deposit_amount: 15, currency: 'GBP', refund_hours_before: 24 }))
})
after(async () => { await closeApp(); await fake?.close() })

test('staff ask for a deposit on a staff booking; the guest pays on the link; booked as paid once', async () => {
  const b = await staffBooking('Link Payer')
  const before = await ok(owner.get(`/api/deposit-requests?booking_id=${b.id}`))
  assert.equal(before.request, null)
  assert.deepEqual(before.quote, { kind: 'deposit', amount_pence: 1500, currency: 'GBP', refund_hours_before: 24, cancel_charge_hours: null })
  assert.equal(before.online, true)
  assert.equal(before.why, null)

  assert.equal((await as(A.viewer, ids.a).post('/api/deposit-requests', { booking_id: b.id })).status, 403, 'a viewer')
  assert.equal((await as(B.owner, ids.b).post('/api/deposit-requests', { booking_id: b.id })).status, 404, 'another group')
  assert.equal((await as(B.owner, ids.b).get(`/api/deposit-requests?booking_id=${b.id}`)).status, 404)
  assert.equal((await ask(b.id, { pay_by: new Date(Date.now() - 60_000).toISOString() })).status, 422, 'pay by in the past')

  const payBy = new Date(Date.now() + 86400_000).toISOString()
  const made = await ask(b.id, { pay_by: payBy })
  assert.equal(made.status, 201, made.body)
  assert.equal(made.json.request.kind, 'deposit')
  assert.equal(made.json.request.amount_pence, 1500, 'the rule\'s amount')
  assert.equal(made.json.request.status, 'open')
  assert.equal(made.json.emailing, true)
  assert.match(made.json.link, /\/manage\/pay\/[A-Za-z0-9_-]{32}$/)
  assert.equal((await ask(b.id)).status, 409, 'one at a time')
  const [row] = await sql`SELECT token_hash FROM deposit_requests WHERE id = ${made.json.request.id}`
  assert.ok(row.token_hash && !row.token_hash.includes(tokenOf(made.json.link)), 'only a fingerprint is kept')
  // The email went to the guest's address (sent or failed: the test has no mail provider), logged.
  const log = await waitFor(async () => (await sql`SELECT template_type, recipient FROM email_log WHERE booking_id = ${b.id} AND template_type = 'deposit_request'`)[0], 'the email log')
  assert.equal(log.recipient, 'guest@zqx.test')

  // The guest's page.
  const token = tokenOf(made.json.link)
  const page = await call('GET', '/manage/pay/' + token)
  assert.equal(page.status, 200)
  assert.match(page.body, /data-testid="pay-amount">£15\.00/)
  assert.match(page.body, /Link Payer/)
  assert.match(page.body, /Refunded if you cancel before/)
  assert.equal((await call('GET', '/manage/pay/' + 'x'.repeat(32))).status, 404)
  // It looks like the group's website as it is published: logo, colours and fonts, with words that read on them.
  await ok(owner.patch('/api/website/tenant-site', { theme: { colors: { primary: '#ff6a13' }, typography: { heading_font: 'Montserrat', body_font: 'Lora' } }, logo_url: 'https://zqx.test/logo.png' }))
  assert.doesNotMatch((await call('GET', '/manage/pay/' + token)).body, /ff6a13/, 'not before it is published')
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  const branded = (await call('GET', '/manage/pay/' + token)).body
  assert.match(branded, /--primary:#ff6a13;--on-primary:#111111;/)
  assert.match(branded, /--f-heading:'Montserrat'/)
  assert.match(branded, /<img src="https:\/\/zqx\.test\/logo\.png"/)
  assert.doesNotMatch(branded, /#630812/, 'none of our plum')

  const start = await call('POST', `/manage/pay/${token}/start`, { body: {} })
  assert.equal(start.status, 200, start.body)
  assert.equal(start.json.mode, 'payment')
  assert.equal(start.json.account, account)
  const pi = fake.st.pis[start.json.intent]
  assert.equal(pi.amount, 1500)
  assert.equal(pi.account, account)
  assert.equal(pi.metadata.request_id, made.json.request.id)
  assert.equal(pi.metadata.kind, 'deposit')
  assert.equal((await call('POST', `/manage/pay/${token}/start`, { body: {} })).json.intent, pi.id, 'the same payment again')

  const confirm = () => call('POST', `/manage/pay/${token}/confirm`, { body: { intent: pi.id } })
  assert.equal((await confirm()).status, 202, 'not paid yet')
  assert.equal((await call('POST', `/manage/pay/${token}/confirm`, { body: { intent: 'pi_other' } })).status, 404)
  fake.succeed(pi.id)
  const paid = await confirm()
  assert.equal(paid.status, 200, paid.body)
  assert.equal(paid.json.status, 'paid')
  assert.equal((await hook('payment_intent.succeeded', pi)).status, 200)
  const pays = await sql`SELECT * FROM payments WHERE booking_id = ${b.id}`
  assert.equal(pays.length, 1, 'one payment')
  assert.equal(pays[0].kind, 'deposit')
  assert.equal(Number(pays[0].amount), 15)
  assert.equal(pays[0].refund_hours_before, 24)
  assert.equal(pays[0].stripe_account, account)
  assert.equal(pays[0].stripe_livemode, false)

  // The booking shows Deposit paid; the request is paid; the link now says so.
  const list = await ok(owner.get(`/api/bookings?venue_id=${W}&date=${b.starts_at.slice(0, 10)}`))
  const mine = list.find(x => x.id === b.id)
  assert.equal(mine.payment_status, 'succeeded')
  assert.equal(mine.payment_kind, 'deposit')
  assert.equal(mine.deposit_request.status, 'paid')
  assert.match((await call('GET', '/manage/pay/' + token)).body, /data-testid="pay-closed"[^>]*>Your deposit is paid/)
  // Refunds work as for widget deposits.
  const refund = await ok(owner.post(`/api/payments/${pays[0].id}/refund`, { amount_pence: 500 }))
  assert.equal(refund.status, 'partially_refunded')
  assert.equal(fake.st.refunds.at(-1).amount, 500)
  // A paid booking can't be asked again.
  const again = await ok(owner.get(`/api/deposit-requests?booking_id=${b.id}`))
  assert.equal(again.request.status, 'paid')
})

test('the guest closed the tab: the webhook settles a link\'s payment', async () => {
  const b = await staffBooking('Tab Closer')
  const made = await ok(ask(b.id, { amount_pence: 2500, send_email: false }))
  const start = await call('POST', `/manage/pay/${tokenOf(made.link)}/start`, { body: {} })
  const pi = fake.st.pis[start.json.intent]
  assert.equal(pi.amount, 2500, 'staff changed the amount')
  fake.succeed(pi.id)
  assert.equal((await hook('payment_intent.succeeded', pi)).status, 200)
  const [p] = await sql`SELECT amount FROM payments WHERE booking_id = ${b.id}`
  assert.equal(Number(p.amount), 25)
  const [r] = await sql`SELECT status, payment_id FROM deposit_requests WHERE id = ${made.request.id}`
  assert.equal(r.status, 'paid')
  assert.ok(r.payment_id)
})

test('send again makes a new link; cancel stops it; a booking with no email gets the link to copy', async () => {
  const b = await staffBooking('Resend Guest')
  const made = await ok(ask(b.id, { send_email: false }))
  const again = await ok(owner.post(`/api/deposit-requests/${made.request.id}/resend`, { send_email: false }))
  assert.notEqual(again.link, made.link)
  assert.equal((await call('GET', '/manage/pay/' + tokenOf(made.link))).status, 404, 'the old link stops')
  assert.equal((await call('GET', '/manage/pay/' + tokenOf(again.link))).status, 200)
  const start = await call('POST', `/manage/pay/${tokenOf(again.link)}/start`, { body: {} })
  const cancelled = await ok(owner.post(`/api/deposit-requests/${made.request.id}/cancel`, {}))
  assert.equal(cancelled.request.status, 'cancelled')
  assert.match((await call('GET', '/manage/pay/' + tokenOf(again.link))).body, /The restaurant cancelled this request/)
  assert.equal((await call('POST', `/manage/pay/${tokenOf(again.link)}/start`, { body: {} })).json.status, 'cancelled')
  await waitFor(() => fake.st.pis[start.json.intent].status === 'canceled', 'its payment cancelled')
  assert.equal((await owner.post(`/api/deposit-requests/${made.request.id}/cancel`, {})).status, 422)
  assert.equal((await as(B.owner, ids.b).post(`/api/deposit-requests/${made.request.id}/cancel`, {})).status, 404, 'another group')

  const noEmail = await staffBooking('No Email', { email: null })
  const m2 = await ok(ask(noEmail.id))
  assert.equal(m2.emailing, false, 'nothing to email: staff copy the link')
  assert.ok(m2.link)
})

test('pay by: the sweep marks it expired and flags the booking, which stays; a new request can follow', async () => {
  const b = await staffBooking('Slow Payer')
  const made = await ok(ask(b.id, { pay_by: new Date(Date.now() + 3600_000).toISOString(), send_email: false }))
  await sql`UPDATE deposit_requests SET pay_by = now() - interval '1 minute' WHERE id = ${made.request.id}`
  assert.ok(await sweepRequests() >= 1)
  const [r] = await sql`SELECT status, expired_at, token_hash FROM deposit_requests WHERE id = ${made.request.id}`
  assert.equal(r.status, 'expired')
  assert.ok(r.expired_at)
  const [bk] = await sql`SELECT status FROM bookings WHERE id = ${b.id}`
  assert.equal(bk.status, 'confirmed', 'not cancelled')
  const view = await ok(owner.get(`/api/deposit-requests?booking_id=${b.id}`))
  assert.equal(view.request.status, 'expired')
  assert.equal(view.why, null, 'can ask again')
  const list = await ok(owner.get(`/api/bookings?venue_id=${W}&date=${b.starts_at.slice(0, 10)}`))
  assert.equal(list.find(x => x.id === b.id).deposit_request.status, 'expired')
  assert.equal((await ask(b.id, { send_email: false })).status, 201)

  // A link opened after its time (before the sweep) says so and marks it.
  const b2 = await staffBooking('Late Opener')
  const m2 = await ok(ask(b2.id, { pay_by: new Date(Date.now() + 3600_000).toISOString(), send_email: false }))
  await sql`UPDATE deposit_requests SET pay_by = now() - interval '1 minute' WHERE id = ${m2.request.id}`
  const page = await call('GET', '/manage/pay/' + tokenOf(m2.link))
  assert.match(page.body, /This link has expired/)
  const s = await call('POST', `/manage/pay/${tokenOf(m2.link)}/start`, { body: {} })
  assert.equal(s.json.status, 'expired')
})

test('a card hold venue: the widget saves the card after the guest agrees, nothing charged', async () => {
  await ok(owner.post(`/api/venues/${W}/deposit-rules`, { requires_deposit: true, deposit_type: 'fixed', deposit_amount: 20, currency: 'GBP', refund_hours_before: null }))
  await ok(owner.patch(`/api/venues/${W}/deposit-rules`, { collect: 'card_hold', cancel_charge_hours: 24 }))
  const v = await call('GET', `/widget-api/venues/${W}`)
  assert.equal(v.json.deposit.collect, 'card_hold')
  const q = await call('GET', `/widget-api/venues/${W}/deposit?time=19:00&covers=2`)
  assert.equal(q.json.collect, 'card_hold')
  assert.match(q.json.policy, /If you don't come, £20\.00 is charged/)
  assert.match(q.json.policy, /less than 24 hours before/)

  const h = await widgetHold({ guest_name: 'Widget Holder' })
  const piCount = Object.keys(fake.st.pis).length
  const first = await call('POST', `/widget-api/venues/${W}/holds/${h.id}/deposit`, { body: {} })
  assert.equal(first.status, 200, first.body)
  assert.equal(first.json.needs_agreement, true)
  assert.equal(first.json.client_secret, undefined, 'no card form before agreeing')
  const d = await call('POST', `/widget-api/venues/${W}/holds/${h.id}/deposit`, { body: { agreed: true } })
  assert.equal(d.json.mode, 'setup')
  const si = fake.st.sis[d.json.setup_intent]
  assert.equal(si.account, account)
  assert.equal(si.usage, 'off_session')
  assert.ok(si.customer)
  assert.equal(Object.keys(fake.st.pis).length, piCount, 'nothing charged')
  assert.equal((await call('POST', `/widget-api/venues/${W}/holds/${h.id}/confirm`, { body: {} })).status, 422, 'no free booking')
  const conf = () => call('POST', `/widget-api/venues/${W}/holds/${h.id}/deposit/confirm`, { body: { setup_intent: si.id } })
  assert.equal((await conf()).status, 202)
  fake.succeedSetup(si.id)
  const booked = await conf()
  assert.equal(booked.status, 201, booked.body)
  assert.equal(booked.json.card_held, true)
  assert.equal(booked.json.fee_pence, 2000)
  const [r] = await sql`SELECT * FROM deposit_requests WHERE booking_id = ${booked.json.id}`
  assert.equal(r.kind, 'card_hold')
  assert.equal(r.source, 'widget')
  assert.equal(r.status, 'card_held')
  assert.match(r.policy, /£20\.00/)
  assert.ok(r.agreed_at, 'the guest agreed, recorded')
  assert.equal(r.stripe_payment_method, si.payment_method)
  assert.equal(r.cancel_charge_hours, 24)
  assert.equal((await sql`SELECT 1 FROM payments WHERE booking_id = ${booked.json.id}`).length, 0)
  assert.equal((await hook('setup_intent.succeeded', si)).status, 200)
  assert.equal((await sql`SELECT count(*)::int AS n FROM deposit_requests WHERE stripe_si_id = ${si.id}`)[0].n, 1, 'booked once')
})

test('the closed tab: a widget card hold is booked from the webhook', async () => {
  const h = await widgetHold({ guest_name: 'Hook Holder' })
  const d = await call('POST', `/widget-api/venues/${W}/holds/${h.id}/deposit`, { body: { agreed: true } })
  fake.succeedSetup(d.json.setup_intent)
  assert.equal((await hook('setup_intent.succeeded', fake.st.sis[d.json.setup_intent])).status, 200)
  const [r] = await sql`SELECT b.guest_name, dr.status FROM deposit_requests dr JOIN bookings b ON b.id = dr.booking_id WHERE dr.stripe_si_id = ${d.json.setup_intent}`
  assert.equal(r.guest_name, 'Hook Holder')
  assert.equal(r.status, 'card_held')
})

test('no-show: staff charge the fee off-session; the bank wanting the guest, or a decline, is said in words', async () => {
  const [r] = await sql`SELECT dr.id, dr.booking_id FROM deposit_requests dr JOIN bookings b ON b.id = dr.booking_id WHERE b.guest_name = 'Widget Holder'`
  const charge = (body = {}, who = owner) => who.post(`/api/deposit-requests/${r.id}/charge`, body)
  const early = await charge()
  assert.equal(early.status, 422)
  assert.match(early.json.error, /Mark the booking No-show first/)
  await ok(owner.patch(`/api/bookings/${r.booking_id}/status`, { status: 'no_show' }))
  assert.equal((await charge({}, as(A.operator, ids.a))).status, 403, 'owner or admin')
  assert.equal((await charge({}, as(B.owner, ids.b))).status, 404, 'another group')
  const over = await charge({ amount_pence: 2100 })
  assert.equal(over.status, 422)
  assert.match(over.json.error, /up to £20\.00/)

  fake.st.offSessionNext = 'requires_action'
  const needs = await charge()
  assert.equal(needs.status, 422)
  assert.match(needs.json.error, /bank wants them to approve/)
  assert.equal((await sql`SELECT charge_error FROM deposit_requests WHERE id = ${r.id}`)[0].charge_error, needs.json.error)
  fake.st.offSessionNext = 'decline'
  const declined = await charge()
  assert.match(declined.json.error, /declined/)
  assert.equal((await sql`SELECT 1 FROM payments WHERE booking_id = ${r.booking_id}`).length, 0, 'nothing recorded')

  const done = await charge({ amount_pence: 1500 })
  assert.equal(done.status, 200, done.body)
  assert.equal(done.json.request.status, 'charged')
  assert.equal(done.json.request.charge_error, null)
  const [p] = await sql`SELECT * FROM payments WHERE booking_id = ${r.booking_id}`
  assert.equal(p.kind, 'no_show')
  assert.equal(Number(p.amount), 15)
  const pi = fake.st.pis[p.stripe_pi_id]
  assert.equal(pi.off_session, true)
  assert.equal(pi.account, account)
  assert.equal((await charge()).status, 409, 'once')
  // Refunded as any deposit.
  assert.equal((await ok(owner.post(`/api/payments/${p.id}/refund`, {}))).status, 'refunded')
})

test('a card hold by link on a staff booking; a late cancel can be charged, an early one can\'t', async () => {
  const b = await staffBooking('Link Holder', { n: 3 })
  const made = await ok(ask(b.id, { send_email: false }))
  assert.equal(made.request.kind, 'card_hold')
  assert.equal(made.request.amount_pence, 2000)
  const token = tokenOf(made.link)
  const page = await call('GET', '/manage/pay/' + token)
  assert.match(page.body, /data-testid="pay-policy">Nothing is charged now/)
  const noAgree = await call('POST', `/manage/pay/${token}/start`, { body: {} })
  assert.equal(noAgree.status, 422)
  const s = await call('POST', `/manage/pay/${token}/start`, { body: { agreed: true } })
  assert.equal(s.json.mode, 'setup')
  fake.succeedSetup(s.json.intent)
  const c = await call('POST', `/manage/pay/${token}/confirm`, { body: { intent: s.json.intent } })
  assert.equal(c.json.status, 'card_held')
  const [r] = await sql`SELECT * FROM deposit_requests WHERE id = ${made.request.id}`
  assert.ok(r.agreed_at)
  assert.ok(r.stripe_payment_method)

  // Cancelled days ahead: outside the 24 hours, nothing can be charged.
  await ok(owner.patch(`/api/bookings/${b.id}/status`, { status: 'cancelled' }))
  const early = await owner.post(`/api/deposit-requests/${r.id}/charge`, {})
  assert.equal(early.status, 422)
  assert.match(early.json.error, /at least 24 hours before/)
  // Cancelled an hour before: a late cancel.
  await sql`UPDATE bookings SET cancelled_at = starts_at - interval '1 hour' WHERE id = ${b.id}`
  const late = await owner.post(`/api/deposit-requests/${r.id}/charge`, {})
  assert.equal(late.status, 200, late.body)
  const [p] = await sql`SELECT kind, amount FROM payments WHERE booking_id = ${b.id}`
  assert.equal(p.kind, 'late_cancel')
  assert.equal(Number(p.amount), 20)
})

test('bookings.cancelled_at follows the status', async () => {
  const b = await staffBooking('Cancel Clock')
  await ok(owner.patch(`/api/bookings/${b.id}/status`, { status: 'cancelled' }))
  assert.ok((await sql`SELECT cancelled_at FROM bookings WHERE id = ${b.id}`)[0].cancelled_at)
  await ok(owner.patch(`/api/bookings/${b.id}/status`, { status: 'confirmed' }))
  assert.equal((await sql`SELECT cancelled_at FROM bookings WHERE id = ${b.id}`)[0].cancelled_at, null)
})

// ── Review fixes (one fix round, 23 Dec 2026) ──────────────────────

// A card held by link on a staff booking ahead, marked No-show.
async function heldNoShow(name, n) {
  const b = await staffBooking(name, { n })
  const made = await ok(ask(b.id, { send_email: false }))
  const token = tokenOf(made.link)
  const s = await call('POST', `/manage/pay/${token}/start`, { body: { agreed: true } })
  fake.succeedSetup(s.json.intent)
  const c = await call('POST', `/manage/pay/${token}/confirm`, { body: { intent: s.json.intent } })
  assert.equal(c.json.status, 'card_held')
  await ok(owner.patch(`/api/bookings/${b.id}/status`, { status: 'no_show' }))
  return { b, id: made.request.id }
}
const feeCharges = bookingId => Object.values(fake.st.pis).filter(p => p.off_session && p.metadata.booking_id === bookingId)

test('review 1: three charges at once for one no-show charge once; the others are told it is on its way', async () => {
  await ok(owner.patch(`/api/venues/${W}/deposit-rules`, { collect: 'card_hold', cancel_charge_hours: 24 }))
  const { b, id } = await heldNoShow('Race Holder', 5)
  const res = await Promise.all([1, 2, 3].map(() => owner.post(`/api/deposit-requests/${id}/charge`, {})))
  assert.deepEqual(res.map(r => r.status).sort(), [200, 409, 409], JSON.stringify(res.map(r => r.json)))
  assert.ok(res.filter(r => r.status === 409).every(r => r.json.code === 'charging'))
  assert.equal(feeCharges(b.id).filter(p => p.status === 'succeeded').length, 1, 'one charge at Stripe')
  assert.equal((await sql`SELECT count(*)::int AS n FROM payments WHERE booking_id = ${b.id}`)[0].n, 1)
  assert.equal((await owner.post(`/api/deposit-requests/${id}/charge`, {})).status, 409, 'charged already')
})

test('review 1: Stripe not answering, then Charge again, charges once; a processing charge is settled by the webhook', async () => {
  const lost = await heldNoShow('Lost Answer', 6)
  fake.st.offSessionNext = 'timeout'
  const first = await owner.post(`/api/deposit-requests/${lost.id}/charge`, {})
  assert.equal(first.status, 502)
  assert.match(first.json.error, /won't charge twice/)
  assert.equal((await sql`SELECT status FROM deposit_requests WHERE id = ${lost.id}`)[0].status, 'charging')
  const again = await owner.post(`/api/deposit-requests/${lost.id}/charge`, {})
  assert.equal(again.status, 200, again.body)
  assert.equal(again.json.request.status, 'charged')
  assert.equal(feeCharges(lost.b.id).length, 1, 'the same key: one charge')
  assert.equal((await sql`SELECT count(*)::int AS n FROM payments WHERE booking_id = ${lost.b.id}`)[0].n, 1)

  const slow = await heldNoShow('Slow Bank', 7)
  fake.st.offSessionNext = 'processing'
  const p = await owner.post(`/api/deposit-requests/${slow.id}/charge`, {})
  assert.equal(p.status, 202, p.body)
  assert.match(p.json.message, /being processed/)
  assert.equal((await sql`SELECT 1 FROM payments WHERE booking_id = ${slow.b.id}`).length, 0, 'not recorded yet')
  const [pi] = feeCharges(slow.b.id)
  pi.status = 'succeeded'
  assert.equal((await hook('payment_intent.succeeded', pi)).status, 200)
  const [row] = await sql`SELECT dr.status, p.kind, p.amount FROM deposit_requests dr JOIN payments p ON p.id = dr.payment_id WHERE dr.id = ${slow.id}`
  assert.equal(row.status, 'charged')
  assert.equal(row.kind, 'no_show')
  assert.equal((await hook('payment_intent.succeeded', pi)).status, 200)
  assert.equal((await sql`SELECT count(*)::int AS n FROM payments WHERE booking_id = ${slow.b.id}`)[0].n, 1, 'once')
})

test('review 2: an expired link paid after a newer request is open is refunded in words, never lost', async () => {
  await ok(owner.patch(`/api/venues/${W}/deposit-rules`, { collect: 'charge' }))
  const b = await staffBooking('Two Links', { n: 8 })
  const made = await ok(ask(b.id, { send_email: false }))
  const token = tokenOf(made.link)
  const start = await call('POST', `/manage/pay/${token}/start`, { body: {} })
  await sql`UPDATE deposit_requests SET status = 'expired', expired_at = now() WHERE id = ${made.request.id}`
  assert.equal((await ask(b.id, { send_email: false })).status, 201)
  fake.succeed(start.json.intent)
  assert.equal((await hook('payment_intent.succeeded', fake.st.pis[start.json.intent])).status, 200)
  assert.equal((await sql`SELECT count(*)::int AS n FROM payments WHERE booking_id = ${b.id}`)[0].n, 0)
  assert.equal(fake.st.refunds.filter(r => r.payment_intent === start.json.intent).length, 1, 'refunded')
  const c = await call('POST', `/manage/pay/${token}/confirm`, { body: { intent: start.json.intent } })
  assert.equal(c.status, 409)
  assert.match(c.json.error, /expired, or was cancelled or replaced/)
  assert.equal(fake.st.refunds.filter(r => r.payment_intent === start.json.intent).length, 1, 'once')

  // A link opened past its time is expired and its payment let go.
  const b2 = await staffBooking('Past Time', { n: 8 })
  const m2 = await ok(ask(b2.id, { pay_by: new Date(Date.now() + 3600_000).toISOString(), send_email: false }))
  const s2 = await call('POST', `/manage/pay/${tokenOf(m2.link)}/start`, { body: {} })
  await sql`UPDATE deposit_requests SET pay_by = now() - interval '1 minute' WHERE id = ${m2.request.id}`
  await call('GET', '/manage/pay/' + tokenOf(m2.link))
  await waitFor(() => fake.st.pis[s2.json.intent].status === 'canceled', 'its payment let go')
})

test('review 3: a deposit paid after the booking was cancelled is refunded; cancelling closes its open links', async () => {
  const b = await staffBooking('Late Payer', { n: 9 })
  const made = await ok(ask(b.id, { send_email: false }))
  const token = tokenOf(made.link)
  const start = await call('POST', `/manage/pay/${token}/start`, { body: {} })
  await ok(owner.patch(`/api/bookings/${b.id}/status`, { status: 'cancelled' }))
  await waitFor(async () => (await sql`SELECT status FROM deposit_requests WHERE id = ${made.request.id}`)[0].status === 'cancelled', 'the link closed')
  await waitFor(() => fake.st.pis[start.json.intent].status === 'canceled', 'its payment let go')
  // Paid anyway (it got through first at Stripe): refunded, not kept.
  fake.st.pis[start.json.intent].status = 'succeeded'
  const c = await call('POST', `/manage/pay/${token}/confirm`, { body: { intent: start.json.intent } })
  assert.equal(c.status, 409, c.body)
  assert.equal(c.json.refunded, true)
  assert.equal((await sql`SELECT 1 FROM payments WHERE booking_id = ${b.id}`).length, 0)
  assert.equal(fake.st.refunds.filter(r => r.payment_intent === start.json.intent).length, 1)
})

test('review 4: a widget card hold keeps the terms the guest agreed to, whatever the rule says by the time it is saved', async () => {
  await ok(owner.patch(`/api/venues/${W}/deposit-rules`, { collect: 'card_hold', cancel_charge_hours: 24 }))
  const h = await widgetHold({ guest_name: 'Terms Keeper' })
  const d = await call('POST', `/widget-api/venues/${W}/holds/${h.id}/deposit`, { body: { agreed: true } })
  await ok(owner.patch(`/api/venues/${W}/deposit-rules`, { cancel_charge_hours: 2, currency: 'EUR' }))
  fake.succeedSetup(d.json.setup_intent)
  const booked = await call('POST', `/widget-api/venues/${W}/holds/${h.id}/deposit/confirm`, { body: { setup_intent: d.json.setup_intent } })
  assert.equal(booked.status, 201, booked.body)
  const [r] = await sql`SELECT cancel_charge_hours, currency, policy FROM deposit_requests WHERE booking_id = ${booked.json.id}`
  assert.equal(r.cancel_charge_hours, 24)
  assert.equal(r.currency, 'GBP')
  assert.match(r.policy, /less than 24 hours/)
  await ok(owner.patch(`/api/venues/${W}/deposit-rules`, { cancel_charge_hours: 24, currency: 'GBP' }))
})

test('review 5: an event from another connected account is ignored', async () => {
  await ok(owner.patch(`/api/venues/${W}/deposit-rules`, { collect: 'charge' }))
  const b = await staffBooking('Forged', { n: 9 })
  const made = await ok(ask(b.id, { send_email: false }))
  // Never started (no account on the request): a success claimed from another account.
  const forged = { id: 'pi_forged_1', object: 'payment_intent', status: 'succeeded', amount: 1500, currency: 'gbp', livemode: false,
    metadata: { kind: 'deposit', request_id: made.request.id, booking_id: b.id, tenant_id: ids.a, venue_id: W } }
  const raw = JSON.stringify({ id: 'evt_forged', type: 'payment_intent.succeeded', account: 'acct_someone_else', data: { object: forged } })
  assert.equal((await call('POST', '/webhooks/payments/stripe', { raw, headers: { 'stripe-signature': signPayload(raw, WEBHOOK) } })).status, 200)
  assert.equal((await sql`SELECT 1 FROM payments WHERE booking_id = ${b.id}`).length, 0)
  assert.equal((await sql`SELECT status FROM deposit_requests WHERE id = ${made.request.id}`)[0].status, 'open')
})
