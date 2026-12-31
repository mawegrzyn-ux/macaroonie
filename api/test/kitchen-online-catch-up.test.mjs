// The online orders catch-up (outstanding 283; jobs/online-catch-up.js,
// services/orderSvc.js catchUpOnlineOrders()): the steps after an online
// order's commit that a killed worker leaves undone, done again within a
// minute, each once. A kill is played by committing without the steps after
// it: commitPaymentResult() (applyPaymentResult()'s transaction alone) for a
// paid order, and a kitchen screen's bump put through the sequencer directly
// (what takeEvents commits before afterKitchen()). Checked: the webhook's
// repeat and the bump sent again do nothing more (a payment that succeeded is
// left alone; a repeated event is a duplicate); the sweep leaves a step the
// live one has only just had its chance at, then sends the order to the
// kitchen once with one confirmation email, and moves the bumped order to
// ready once with one ready email (by the sweep, in the order's history);
// run again it does nothing more, and an email job run again sends nothing.
// The guest's emails go through SendGrid as a stand-in: nothing leaves this
// process. And what the sweep decides for one order (catchUpSteps(), pure).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import {
  applyPaymentResult, commitPaymentResult, catchUpOnlineOrders, catchUpSteps, orderEmailJobId, CATCH_UP_ACTOR,
} from '../src/services/orderSvc.js'
import { sequencer } from '../src/services/posSvc.js'
import { kitchenOnOnlineOrder } from '../src/services/kitchenSvc.js'
import { notificationQueue } from '../src/jobs/queues.js'
import { processOrderEmailJob } from '../src/jobs/orderEmailWorker.js'
import { ulid } from '../../shared/pos/ids.js'

const realFetch = globalThis.fetch
const sent = []
const warned = []
const log = { warn: (o, msg) => warned.push(msg + ': ' + (o?.err?.message || '')), info: () => {} }
let ids, owner, V, wok, screen, n = 0

async function call(method, url, body, headers = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}
const asScreen = (method, url, body) => call(method, url, body, { authorization: `Device ${screen.device_id}.${screen.secret}` })
const pause = ms => new Promise(r => setTimeout(r, ms))
const tickets = async orderId => (await sql`SELECT status FROM kds_orders WHERE tenant_id = ${ids.a} AND order_id = ${orderId}`)
const statusOf = async orderId => (await sql`SELECT status FROM orders WHERE id = ${orderId}`)[0].status
const emailJobs = async (orderId, type) => (await notificationQueue.getJobs(['waiting', 'delayed', 'active', 'completed', 'failed', 'paused']))
  .filter(j => j?.name === 'order_email' && j.data.orderId === orderId && j.data.type === type)
// The order's email jobs as the worker runs them; how many were sent.
async function runEmails(orderId, type) {
  const before = sent.length
  const results = []
  for (const j of await emailJobs(orderId, type)) results.push(await processOrderEmailJob({ data: j.data, log: () => {} }))
  return { sent: sent.length - before, results }
}
async function waitFor(check, what) {
  for (let i = 0; i < 50; i++) {
    if (await check()) return
    await pause(100)
  }
  assert.fail('waited for ' + what)
}

/**
 * A guest's order paid by card (the test payment), at a venue that accepts
 * orders as they come: { order, paymentId }, its payment still pending.
 */
async function cardOrder() {
  n += 1
  const guest = as(null, null)
  const page = await ok(guest.get(`/order-api/venues/${V}`))
  const item = page.menus.flatMap(m => m.sections.flatMap(x => x.items)).find(i => i.price_pence > 0 && !i.sold_out && i.kind !== 'combo')
  assert.ok(item, 'a dish to order')
  const picks = Object.fromEntries((item.choices || []).filter(c => c.min > 0).map(c => [c.key, c.options.slice(0, c.min).map(o => o.id)]))
  const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10)
  const at = (await ok(guest.get(`/order-api/venues/${V}/slots?date=${tomorrow}`))).slots.find(x => x.available)?.at
  assert.ok(at, 'a collection time tomorrow')
  const placed = await guest.post(`/order-api/venues/${V}/orders`, {
    lines: [{ item_id: item.id, qty: 1, choices: picks }], when: at, data_consent: true, payment_method: 'demo',
    customer: { name: 'Zqk Guest ' + n, email: `guest${n}@zqk.test`, phone: '07700900' + String(600 + n) },
  })
  assert.equal(placed.status, 201, placed.body)
  const [order] = await sql`SELECT id, status FROM orders WHERE public_token = ${placed.json.token}`
  assert.equal(order.status, 'pending_payment')
  const [pay] = await sql`SELECT id FROM order_payments WHERE order_id = ${order.id} AND status = 'pending'`
  assert.ok(pay, 'a pending payment')
  return { order, paymentId: pay.id }
}

// A step older than the sweep's grace, as a minute later. The collection time
// moves to now so the kitchen starts it at once (no time to wait for).
async function minuteLater(orderId) {
  await sql`UPDATE orders SET placed_at = placed_at - interval '2 minutes', accepted_at = accepted_at - interval '2 minutes',
                              ready_at = ready_at - interval '2 minutes', promised_at = now()
             WHERE id = ${orderId}`
  await sql`UPDATE kds_orders SET ready_at = ready_at - interval '2 minutes', collected_at = collected_at - interval '2 minutes'
             WHERE tenant_id = ${ids.a} AND order_id = ${orderId}`
}

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  // Orders are accepted as they come and paid by card (the test payment).
  const settings = await ok(owner.get(`/api/orders/settings/${V}`))
  const s = { ...settings.settings, auto_accept: true, payment_methods: ['demo', 'pay_at_venue'] }
  for (const k of ['venue_id', 'exists', 'tenant_id', 'created_at', 'updated_at', 'hours_extension', 'id']) delete s[k]
  await ok(owner.put(`/api/orders/settings/${V}`, s), 'ordering settings')
  // Every dish goes to the wok alone, so one bump there makes an order ready.
  const setup = await ok(owner.get(`/api/pos/venues/${V}/setup`))
  wok = setup.kds_stations.find(x => x.kind === 'prep')
  await ok(owner.put(`/api/pos/kds-flows/${setup.kds_active_flow_id}`, { links: [{ from: null, to: wok.id, targets: [] }], layout: {} }))
  screen = await linkDevice(owner, V, { kind: 'kds', name: 'Zqk Wok screen', settings: { station_ids: [wok.id] } })
  // The venue's emails go through SendGrid, a stand-in.
  await ok(owner.post(`/api/email-templates/settings/${V}`, { email_provider: 'sendgrid', provider_api_key: 'SG.zqk-test', from_name: 'Zqk Orders', from_email: 'orders@zqk.example' }))
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      const body = JSON.parse(opts.body)
      sent.push({ to: body.personalizations[0].to[0].email, subject: body.subject })
      return new Response('', { status: 202, headers: { 'x-message-id': 'sg' + sent.length } })
    }
    return realFetch(url, opts)
  }
})
after(async () => {
  globalThis.fetch = realFetch
  await closeApp()
})

test('a paid order a killed worker left out of the kitchen: the webhook again does nothing, the catch-up sends it once with one confirmation email', async () => {
  const { order, paymentId } = await cardOrder()
  // The payment commits; the worker dies before the steps after it.
  const { placed } = await commitPaymentResult(ids.a, paymentId, { status: 'succeeded', raw: {} })
  assert.equal(placed.status, 'accepted', 'accepted as it came')
  // The payment provider sends its webhook again: the payment has succeeded,
  // so it is left alone and nothing after it runs.
  const res = await applyPaymentResult(ids.a, paymentId, { status: 'succeeded', raw: {} })
  assert.equal(res.order.status, 'accepted')
  await pause(300)
  assert.equal((await tickets(order.id)).length, 0, 'not in the kitchen')
  assert.equal((await emailJobs(order.id, 'order_confirmation')).length, 0, 'no confirmation email queued')

  // Just committed: the live step still has its chance, the sweep waits.
  await catchUpOnlineOrders({ log })
  assert.equal((await tickets(order.id)).length, 0, 'within the grace')
  assert.equal((await emailJobs(order.id, 'order_confirmation')).length, 0)

  // A minute later the sweep does both.
  await minuteLater(order.id)
  await catchUpOnlineOrders({ log })
  assert.deepEqual((await tickets(order.id)).map(t => t.status), ['active'], 'in the kitchen')
  const jobs = await emailJobs(order.id, 'order_confirmation')
  assert.equal(jobs.length, 1, 'one confirmation email queued')
  assert.equal(jobs[0].id, orderEmailJobId(order.id, 'order_confirmation'))

  // Run again, before the email has gone: nothing more.
  await catchUpOnlineOrders({ log })
  assert.equal((await tickets(order.id)).length, 1, 'one kitchen ticket')
  assert.equal((await emailJobs(order.id, 'order_confirmation')).length, 1, 'still one job')

  // The email goes once, also when its job runs again (a worker killed mid-job).
  const first = await runEmails(order.id, 'order_confirmation')
  assert.equal(first.sent, 1)
  const again = await runEmails(order.id, 'order_confirmation')
  assert.equal(again.sent, 0, 'not sent twice')
  assert.deepEqual(again.results, [{ status: 'already_sent' }])
  const [{ c }] = await sql`SELECT count(*)::int AS c FROM email_log WHERE order_id = ${order.id} AND template_type = 'order_confirmation'`
  assert.equal(c, 1, 'one confirmation email logged')
  // And once it has gone, the sweep doesn't queue it again.
  await catchUpOnlineOrders({ log })
  assert.equal((await emailJobs(order.id, 'order_confirmation')).length, 1)
  assert.deepEqual(warned, [])
})

test('a kitchen bump a killed worker never moved on: sent again it is a duplicate, the catch-up makes the order ready once with one ready email', async () => {
  // A paid order that reached the kitchen the live way, to collect now (the
  // kitchen starts it at once).
  const { order: paid, paymentId } = await cardOrder()
  await sql`UPDATE orders SET promised_at = now() WHERE id = ${paid.id}`
  await applyPaymentResult(ids.a, paymentId, { status: 'succeeded', raw: {} })
  await waitFor(async () => (await tickets(paid.id)).length > 0, 'the kitchen ticket')
  const kid = 'web-' + paid.id
  // The kitchen screen's bump commits; the worker dies before afterKitchen.
  const bump = { id: ulid(), type: 'kitchen.bumped', payload: { order_id: kid, station_id: wok.id }, client_at: new Date().toISOString(), staff_id: null }
  const r = await sequencer(ids.a, V, { deviceId: screen.device_id }).submit({ ...bump, venue_id: V, device_id: screen.device_id })
  assert.ok(r.ok, r.error)
  assert.deepEqual((await tickets(paid.id)).map(t => t.status), ['ready'], 'ready in the kitchen')

  // The screen sends it again (its answer was lost): a duplicate, nothing moves.
  const again = await asScreen('POST', '/pos-api/events', { events: [bump] })
  assert.equal(again.status, 200, again.body)
  assert.equal(again.json.results[0].ok, true)
  assert.equal(again.json.results[0].duplicate, true)
  await pause(300)
  assert.equal(await statusOf(paid.id), 'accepted', 'not moved on')
  assert.equal((await emailJobs(paid.id, 'order_ready')).length, 0, 'no ready email')

  // Just bumped: the sweep waits.
  await catchUpOnlineOrders({ log })
  assert.equal(await statusOf(paid.id), 'accepted', 'within the grace')

  // A minute later it moves the order on, as the kitchen screen would have.
  await minuteLater(paid.id)
  await catchUpOnlineOrders({ log })
  assert.equal(await statusOf(paid.id), 'ready')
  const events = await sql`SELECT to_status, actor FROM order_events WHERE order_id = ${paid.id} AND type = 'status' AND to_status = 'ready'`
  assert.deepEqual(events.map(e => e.actor), [CATCH_UP_ACTOR], 'moved once, by the sweep')
  await waitFor(async () => (await emailJobs(paid.id, 'order_ready')).length > 0, 'the ready email job')

  // Run again, with the ready email's own step due too: nothing more.
  await minuteLater(paid.id)
  await catchUpOnlineOrders({ log })
  assert.equal(await statusOf(paid.id), 'ready')
  assert.equal((await sql`SELECT count(*)::int AS c FROM order_events WHERE order_id = ${paid.id} AND to_status = 'ready'`)[0].c, 1)
  assert.equal((await emailJobs(paid.id, 'order_ready')).length, 1, 'one ready email queued')
  assert.equal((await tickets(paid.id)).length, 1, 'still one kitchen ticket')

  const first = await runEmails(paid.id, 'order_ready')
  assert.equal(first.sent, 1)
  assert.equal((await runEmails(paid.id, 'order_ready')).sent, 0, 'not sent twice')
  const [{ c }] = await sql`SELECT count(*)::int AS c FROM email_log WHERE order_id = ${paid.id} AND template_type = 'order_ready'`
  assert.equal(c, 1, 'one ready email logged')
  assert.deepEqual(warned, [])
})

// Review of outstanding 283: the sweep reads its orders once and sends each
// to the kitchen from that copy, so an order cancelled in between went to the
// kitchen all the same; and a cancel that commits while the ticket is on its
// way in finds no ticket to copy itself to. A cancel is played as
// changeStatus() commits it, then its own kitchen call (afterStatus).
test('an order cancelled while the catch-up sends it to the kitchen never stays on the kitchen screens', async () => {
  const cancel = async row => {
    await sql`UPDATE orders SET status = 'cancelled', cancelled_at = now() WHERE id = ${row.id}`
    return kitchenOnOnlineOrder({ ...row, status: 'cancelled' })
  }
  // Due soon, so the kitchen would take it: an order for tomorrow is held back (KITCHEN_AHEAD_HOURS).
  const dueSoon = async () => {
    const made = await cardOrder()
    await sql`UPDATE orders SET promised_at = now() + interval '2 hours' WHERE id = ${made.order.id}`
    return made
  }
  // Cancelled after the sweep read it: its copy still says accepted.
  const { order: a, paymentId: pa } = await dueSoon()
  assert.equal((await commitPaymentResult(ids.a, pa, { status: 'succeeded', raw: {} })).placed.status, 'accepted')
  const [readA] = await sql`SELECT * FROM orders WHERE id = ${a.id}`
  assert.equal(await cancel(readA), false, 'no ticket to cancel')
  assert.equal(await kitchenOnOnlineOrder(readA), false, 'the sweep\'s copy sends nothing')
  assert.equal((await tickets(a.id)).length, 0, 'never in the kitchen')

  // Cancelled while its ticket waits for the venue's sequencer (held here),
  // after the order was read as accepted.
  const { order: b, paymentId: pb } = await dueSoon()
  await commitPaymentResult(ids.a, pb, { status: 'succeeded', raw: {} })
  const [readB] = await sql`SELECT * FROM orders WHERE id = ${b.id}`
  let release, locked
  const held = new Promise(r => { release = r })
  const gotLock = new Promise(r => { locked = r })
  const holder = sql.begin(async t => {
    await t`SELECT pg_advisory_xact_lock(hashtext(${'pos:' + V}))`
    locked()
    await held
  })
  await gotLock
  const sending = kitchenOnOnlineOrder(readB)
  await waitFor(async () => (await sql`SELECT count(*)::int AS c FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`)[0].c > 0,
    'the ticket waiting for the sequencer')
  assert.equal(await cancel(readB), false, 'no ticket to cancel yet')
  release()
  await holder
  assert.equal(await sending, true, 'the ticket went in')
  assert.deepEqual((await tickets(b.id)).map(t => t.status), ['cancelled'], 'and the cancel followed it')
  assert.deepEqual(warned, [])
})

test('what the sweep does for one order', () => {
  const base = {
    id: 'o1', status: 'accepted', guest_email: 'g@zqk.test', has_kitchen: true, kitchen_takes: true, kitchen_moves: true,
    kitchen_status: null, placed_due: false, accepted_due: false, ready_due: false, kitchen_ready_due: false, kitchen_collected_due: false,
    confirmation_logged: true, ready_logged: false,
  }
  const steps = over => catchUpSteps({ ...base, ...over })
  const none = { kitchen: false, moves: [], emails: [] }
  assert.deepEqual(steps({}), none, 'nothing due')
  // To the kitchen: accepted or preparing, none there yet, the venue's kitchen takes online orders.
  assert.equal(steps({ accepted_due: true }).kitchen, true)
  assert.equal(steps({ accepted_due: true, status: 'preparing' }).kitchen, true)
  assert.equal(steps({ accepted_due: true, status: 'placed' }).kitchen, false, 'not accepted yet')
  assert.equal(steps({ accepted_due: true, kitchen_status: 'active' }).kitchen, false, 'already there')
  assert.equal(steps({ accepted_due: true, has_kitchen: false }).kitchen, false, 'no kitchen screens or printers')
  assert.equal(steps({ accepted_due: true, kitchen_takes: false }).kitchen, false, 'online orders kept off the kitchen')
  // Moved on as the kitchen finished it, when the venue wants it.
  const ready = { source: 'online', order_id: 'o1', status: 'ready' }
  const done = { source: 'online', order_id: 'o1', status: 'completed' }
  assert.deepEqual(steps({ kitchen_status: 'ready', kitchen_ready_due: true }).moves, [ready])
  assert.deepEqual(steps({ kitchen_status: 'ready', kitchen_ready_due: true, kitchen_moves: false }).moves, [], 'kitchen ready moves nothing here')
  assert.deepEqual(steps({ kitchen_status: 'ready', kitchen_ready_due: true, status: 'ready' }).moves, [], 'already ready')
  assert.deepEqual(steps({ kitchen_status: 'collected', kitchen_collected_due: true }).moves, [ready, done], 'handed over before it was ready')
  assert.deepEqual(steps({ kitchen_status: 'collected', kitchen_collected_due: true, status: 'ready' }).moves, [done])
  assert.deepEqual(steps({ kitchen_status: 'active', kitchen_ready_due: true }).moves, [], 'brought back on the kitchen screen')
  // Emails that email_log doesn't have (a failed one counts as not sent).
  assert.deepEqual(steps({ placed_due: true, confirmation_logged: false }).emails, ['order_confirmation'])
  assert.deepEqual(steps({ placed_due: true }).emails, [], 'sent already')
  assert.deepEqual(steps({ placed_due: true, confirmation_logged: false, guest_email: null }).emails, [], 'no email to send to')
  assert.deepEqual(steps({ status: 'ready', ready_due: true }).emails, ['order_ready'])
  assert.deepEqual(steps({ status: 'ready', ready_due: true, ready_logged: true }).emails, [])
})

test('an order paid twice at the same moment keeps one payment and gives the other back', async () => {
  const { order, paymentId } = await cardOrder()
  // A second try of the guest's, open on another tab.
  const [second] = await sql`
    INSERT INTO order_payments (tenant_id, order_id, gateway, amount_pence, status)
    SELECT tenant_id, order_id, gateway, amount_pence, 'pending' FROM order_payments WHERE id = ${paymentId} RETURNING id`
  await Promise.all([paymentId, second.id].map(id => applyPaymentResult(ids.a, id, { status: 'succeeded', raw: {} })))
  const pays = async () => (await sql`SELECT status FROM order_payments WHERE order_id = ${order.id}`).map(p => p.status).sort().join()
  await waitFor(async () => await pays() === 'refunded,succeeded', 'the second payment given back')
  const [o] = await sql`SELECT paid_pence, total_pence FROM orders WHERE id = ${order.id}`
  assert.equal(o.paid_pence, o.total_pence, 'paid once')
})
