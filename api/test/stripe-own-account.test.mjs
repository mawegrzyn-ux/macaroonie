// A group's own Stripe account (migration 332, services/stripeConnect.js own
// mode): a platform admin sets the group's mode on the Platform page (the
// group can't); the group's owner saves its own keys, which are checked with
// Stripe, given a webhook endpoint on that account, sealed and never sent
// back; voucher sales, online orders, deposits and card machines then use
// the group's key with no Stripe-Account header and no platform fee, and are
// settled by the group's own webhook (signed with its own secret, found by its
// token) while the Connect webhook leaves them alone; switching back to
// Connect clears the keys and removes the endpoint, and each payment is
// refunded only on the account it was paid to. Against the stand-in Stripe
// (support/fake-stripe-connect.mjs).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { openDay } from './support/fixtures/bookings.mjs'
import { startFakeStripe, PLATFORM_KEY, PLATFORM_LIVE_KEY } from './support/fake-stripe-connect.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { signPayload, OWN_EVENTS, ELSEWHERE_WORDS, OWN_KEY_REFUSED_WORDS } from '../src/services/stripeConnect.js'
import { env } from '../src/config/env.js'
import { expireSales } from '../src/services/voucherSales.js'
import { ulid } from '../../shared/pos/ids.js'

let ids, filled, owner, pa, fake, W, design, connectAcct, ownA, epA, connectSale, ownSale, order, deposit
const WEBHOOK = 'whsec_test_own_connect_1'
const SHOP = '/voucher-api/t/zqx-site'
// An online order's day (ordering keeps its own hours, open every day). A
// booking's day is openDay(n): the fixtures' schedule closes some days.
const day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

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
const device = (d, method, url, body) => call(method, url, { body, headers: { authorization: `Device ${d.device_id}.${d.secret}` } })
const signed = (url, event, secret) => {
  const raw = JSON.stringify(event)
  return call('POST', url, { raw, headers: { 'stripe-signature': signPayload(raw, secret) } })
}
/** The Connect endpoint, signed with the platform's secret. */
const connectHook = event => signed('/webhooks/payments/stripe', event, WEBHOOK)
/** A group's own endpoint (as made at the stand-in), signed with its secret (or `secret`). */
const ownHook = (ep, event, secret = ep.secret) => signed(new URL(ep.url).pathname, event, secret)
const succeeded = (pi, extra = {}) => ({ id: 'evt_' + pi.id + Math.random().toString(36).slice(2, 6), type: 'payment_intent.succeeded', ...extra, data: { object: { ...pi, status: 'succeeded' } } })
const endpointOf = tenantId => Object.values(fake.st.endpoints).find(e => e.metadata.tenant_id === tenantId)
const lastCall = (path, method = 'POST') => fake.calls.filter(c => c.path === path && c.method === method).at(-1)

/** A gift bought on the shop (public), its PaymentIntent made; { status, json }. */
let nextIp = 0
const buy = email => call('POST', SHOP + '/purchases', { headers: { 'x-forwarded-for': '10.9.' + Math.floor(++nextIp / 200) + '.' + (nextIp % 200) }, body: {
  design_id: design, amount_pence: 2500, for_me: false,
  recipient: { name: 'Zqx Own Recipient', email: 'own.recipient@zqx.test' }, from_name: 'Zqx Own Buyer', message: 'Zqx own',
  buyer: { name: 'Zqx Own Buyer', email }, consent: { terms: true, marketing: false },
} })
const saleRow = id => sql`SELECT * FROM voucher_sales WHERE id = ${id}`.then(r => r[0])

async function placeStripeOrder() {
  const date = day(1)
  const slots = await call('GET', `/order-api/venues/${W}/slots?date=${date}`)
  const at = (slots.json?.slots || []).find(s => s.available)?.at
  assert.ok(at, 'a slot tomorrow')
  const menu = await call('GET', `/order-api/venues/${W}`)
  const plain = menu.json.menus.flatMap(m => m.sections.flatMap(s => s.items)).find(it => !it.sold_out && it.kind !== 'combo')
  const choices = Object.fromEntries((plain.choices || []).filter(c => c.min > 0).map(c => [c.key, c.options.slice(0, c.min).map(o => o.id)]))
  const placed = await call('POST', `/order-api/venues/${W}/orders`, { body: {
    lines: [{ item_id: plain.id, qty: 2, choices }], when: at, data_consent: true, payment_method: 'stripe',
    customer: { name: 'Pat Own', email: 'pat.own@zqx.test', phone: '07700900222' },
  } })
  assert.equal(placed.status, 201, placed.body)
  const [o] = await sql`SELECT * FROM orders WHERE public_token = ${placed.json.token}`
  return { placed: placed.json, order: o }
}

before(async () => {
  fake = await startFakeStripe()
  env.STRIPE_API_URL = fake.base
  ids = await resetAndSeed()
  filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  await fillTenant(B.owner, ids.b, { mark: 'Yyc', slug: 'yyc' })
  owner = as(A.owner, ids.a)
  pa = as(PLATFORM, null)
  W = filled.ids.venue
  design = filled.ids.voucherDesign
  assert.ok(design, 'a gift voucher design on sale')
  await ok(owner.patch('/api/website/tenant-site', { is_published: true }))
  await ok(pa.put('/api/platform/stripe', { secret: PLATFORM_KEY, publishable: 'pk_test_pub_5678', webhook: WEBHOOK }))
  // A platform fee, which own mode must not take.
  await ok(pa.patch(`/api/platform/tenants/${ids.a}`, { ordering_fee_percent: 5 }))
})
after(async () => { await closeApp(); await fake?.close() })

test('only a platform admin sets the mode; the group sees it; Connect stays the default', async () => {
  const first = await ok(owner.get('/api/stripe'))
  assert.equal(first.stripe_mode, 'connect')
  assert.equal(first.own, null)
  assert.equal((await owner.put(`/api/platform/tenants/${ids.a}/stripe-mode`, { mode: 'own' })).status, 403, 'the group\'s owner')
  assert.equal((await as(B.owner, ids.b).put(`/api/platform/tenants/${ids.a}/stripe-mode`, { mode: 'own' })).status, 403, 'another group')
  assert.equal((await pa.put(`/api/platform/tenants/${ids.a}/stripe-mode`, { mode: 'nope' })).status, 400)
  const refused = await owner.put('/api/stripe/own', { secret: 'sk_test_abcdefgh123', publishable: 'pk_test_abcdefgh123' })
  assert.equal(refused.status, 409, 'no own keys while on Connect')
  assert.equal(refused.json.code, 'not_own')

  // Before own mode: connected through Connect, a voucher sold there (with the fee).
  const link = await ok(owner.post('/api/stripe/connect', { return_url: 'https://office.macaroonie.com/orders/settings' }))
  connectAcct = link.url.split('/').at(-1)
  fake.enable(connectAcct)
  await ok(owner.post('/api/stripe/refresh', {}))
  const settings = (await ok(owner.get(`/api/orders/settings/${W}`))).settings
  await ok(owner.put(`/api/orders/settings/${W}`, { ...settings, payment_methods: ['stripe', 'pay_at_venue'] }))
  const bought = await buy('connect.buyer@zqx.test')
  assert.equal(bought.status, 201, bought.body)
  assert.equal(bought.json.payment.account, connectAcct)
  fake.succeed(bought.json.payment.payment_intent)
  const paid = await call('POST', `${SHOP}/purchases/${bought.json.sale_id}/confirm`, { body: { k: bought.json.k } })
  assert.equal(paid.json.status, 'paid', paid.body)
  connectSale = bought.json.sale_id
  const row = await saleRow(connectSale)
  assert.equal(row.stripe_account, connectAcct)
  assert.equal(row.platform_fee_pence, 125, '5% through Connect')

  const set = await ok(pa.put(`/api/platform/tenants/${ids.a}/stripe-mode`, { mode: 'own' }))
  assert.equal(set.stripe_mode, 'own')
  assert.equal(set.ready, false, 'no keys yet')
  const view = await ok(owner.get('/api/stripe'))
  assert.equal(view.stripe_mode, 'own')
  assert.equal(view.own.saved, false)
  assert.equal(view.fee_percent, 0, 'no platform fee on an own account')
  assert.equal(view.connected, true, 'the Connect link is kept, unused')
  const list = await ok(pa.get('/api/platform/tenants'))
  assert.equal(list.find(t => t.id === ids.a).stripe_mode, 'own')
  // Not ready: nothing is offered and nothing can be bought.
  assert.equal((await call('GET', SHOP)).json.payment.ready, false)
  const none = await buy('none.buyer@zqx.test')
  assert.equal(none.status, 409)
  assert.equal(none.json.code, 'payments')
  assert.equal((await call('GET', `/order-api/venues/${W}`)).json.ordering.payment_methods.some(m => m.key === 'stripe'), false)
  assert.equal((await owner.post('/api/stripe/connect', { return_url: 'https://office.macaroonie.com/orders/settings' })).status, 409, 'no Connect sign-up in own mode')
})

test('saving the keys: checked with Stripe, an endpoint made on the account, sealed, never sent back', async () => {
  assert.equal((await as(A.operator, ids.a).put('/api/stripe/own', { secret: 'sk_test_x1234567890', publishable: 'pk_test_x1234567890' })).status, 403, 'an operator')
  const bad = await owner.put('/api/stripe/own', { secret: 'hello there', publishable: 'pk_test_abcdefgh123' })
  assert.equal(bad.status, 422)
  assert.match(bad.json.error, /isn't a Stripe secret key/)
  const mixed = await owner.put('/api/stripe/own', { secret: 'sk_test_abcdefgh123', publishable: 'pk_live_abcdefgh123' })
  assert.equal(mixed.status, 422)
  assert.match(mixed.json.error, /test key and the publishable key a live key/)
  const unknown = await owner.put('/api/stripe/own', { secret: 'sk_test_unknownkey123', publishable: 'pk_test_unknownkey123' })
  assert.equal(unknown.status, 422)
  assert.match(unknown.json.error, /didn't accept that secret key/)
  const platform = await owner.put('/api/stripe/own', { secret: PLATFORM_KEY, publishable: 'pk_test_pub_5678' })
  assert.equal(platform.status, 422)
  assert.match(platform.json.error, /platform's own Stripe key/)
  const rk = fake.addOwnAccount({ secret: 'rk_test_restricted1234', webhooks: false })
  const restricted = await owner.put('/api/stripe/own', { secret: rk.secret, publishable: rk.publishable })
  assert.equal(restricted.status, 422)
  assert.match(restricted.json.error, /restricted key needs/)
  assert.equal((await ok(owner.get('/api/stripe'))).own.saved, false, 'nothing saved on a refusal')
  assert.equal(Object.keys(fake.st.endpoints).length, 0, 'no endpoint left behind')

  ownA = fake.addOwnAccount({ name: 'Zqx Own Ltd' })
  const saved = await ok(owner.put('/api/stripe/own', { secret: ownA.secret, publishable: ownA.publishable }))
  assert.equal(saved.ready, true)
  assert.equal(saved.mode, 'test')
  assert.equal(saved.own.account_id, ownA.id)
  assert.equal(saved.own.account_name, 'Zqx Own Ltd')
  assert.equal(saved.own.secret_hint, ownA.secret.slice(-4))
  assert.equal(saved.own.publishable_hint, ownA.publishable.slice(-4))
  assert.equal(saved.own.webhook_ready, true)
  const text = JSON.stringify(saved)
  assert.ok(!text.includes(ownA.secret) && !text.includes(ownA.publishable) && !text.includes('whsec_'), 'no key or secret in the reply')
  assert.equal(lastCall('/v1/account', 'GET').auth, 'Bearer ' + ownA.secret, 'checked with the group\'s key')

  epA = endpointOf(ids.a)
  assert.ok(epA, 'an endpoint on the own account')
  assert.equal(epA.account, ownA.id)
  assert.match(epA.url, /^https:\/\/office\.macaroonie\.com\/webhooks\/payments\/stripe-own\/[A-Za-z0-9_-]{32}$/)
  assert.deepEqual(epA.enabled_events, OWN_EVENTS)
  assert.equal(epA.api_version, '2024-06-20')
  const token = epA.url.split('/').at(-1)
  const [row] = await sql`SELECT stripe_own_secret, stripe_own_webhook_secret, stripe_own_webhook_hash, stripe_own_publishable FROM tenants WHERE id = ${ids.a}`
  assert.match(row.stripe_own_secret, /^v1:/, 'the key sealed')
  assert.match(row.stripe_own_webhook_secret, /^v1:/, 'the signing secret sealed')
  assert.match(row.stripe_own_webhook_hash, /^[0-9a-f]{64}$/)
  assert.ok(!row.stripe_own_webhook_hash.includes(token), 'only the token\'s hash is kept')
  // Apple Pay / Google Pay: the site's address registered with the group's key.
  assert.ok(fake.st.domains.some(d => d.account === ownA.id), 'domains on the own account')

  // The Platform page's tenant routes never send a stored secret.
  for (const res of [await ok(pa.get('/api/platform/tenants')), await ok(pa.patch(`/api/platform/tenants/${ids.a}`, { ordering_fee_percent: 5 })), await ok(pa.get(`/api/platform/tenants/${ids.a}/stats`))]) {
    const s = JSON.stringify(res)
    assert.ok(!s.includes('"stripe_own_secret"') && !s.includes('"stripe_own_webhook_secret"') && !s.includes('"stripe_own_webhook_hash"'), 'no secret column from a platform route')
    assert.ok(!s.includes(ownA.secret) && !s.includes('whsec_'), 'no secret value from a platform route')
  }

  // Saved again (as after rolling a key): a new endpoint, the old one removed.
  await ok(owner.put('/api/stripe/own', { secret: ownA.secret, publishable: ownA.publishable }))
  assert.equal(fake.st.endpoints[epA.id], undefined, 'the old endpoint removed')
  assert.equal(lastCall('/v1/webhook_endpoints/' + epA.id, 'DELETE').auth, 'Bearer ' + ownA.secret)
  epA = endpointOf(ids.a)
  assert.ok(epA)
  assert.equal((await call('POST', '/webhooks/payments/stripe-own/' + token, { raw: '{}' })).status, 404, 'the old token finds nothing')
})

test('an own-mode voucher purchase: the group\'s key, no Stripe-Account, no fee; settled by its own webhook only', async () => {
  const shop = await call('GET', SHOP)
  assert.equal(shop.json.payment.ready, true)
  assert.equal(shop.json.payment.publishable_key, ownA.publishable)
  assert.equal(shop.json.payment.account, null, 'no stripeAccount for Stripe.js')
  const bought = await buy('own.buyer@zqx.test')
  assert.equal(bought.status, 201, bought.body)
  assert.equal(bought.json.payment.account, null)
  assert.equal(bought.json.payment.publishable_key, ownA.publishable)
  const sent = lastCall('/v1/payment_intents')
  assert.equal(sent.auth, 'Bearer ' + ownA.secret)
  assert.equal(sent.account, null, 'no Stripe-Account header')
  assert.doesNotMatch(sent.body, /application_fee_amount/, 'no platform fee')
  ownSale = bought.json.sale_id
  const row = await saleRow(ownSale)
  assert.equal(row.platform_fee_pence, 0)
  assert.equal(row.stripe_account, ownA.id)
  const pi = fake.st.pis[bought.json.payment.payment_intent]
  assert.equal(pi.account, ownA.id)
  fake.succeed(pi.id)

  // The Connect endpoint leaves an own-mode group's payment alone.
  assert.equal((await connectHook(succeeded(pi, { account: ownA.id }))).status, 200)
  assert.equal((await saleRow(ownSale)).status, 'pending', 'not settled through Connect')
  // Another group's own endpoint: its token, its secret, not this group's sale.
  await ok(pa.put(`/api/platform/tenants/${ids.b}/stripe-mode`, { mode: 'own' }))
  const ownB = fake.addOwnAccount({ name: 'Yyc Own Ltd' })
  await ok(as(B.owner, ids.b).put('/api/stripe/own', { secret: ownB.secret, publishable: ownB.publishable }))
  const epB = endpointOf(ids.b)
  assert.equal((await ownHook(epB, succeeded(pi))).status, 200)
  assert.equal((await saleRow(ownSale)).status, 'pending', 'another group\'s token settles nothing')
  // A bad signature, and a token nobody has.
  assert.equal((await ownHook(epA, succeeded(pi), 'whsec_wrong_secret')).status, 400)
  assert.equal((await ownHook(epB, succeeded(pi), epA.secret)).status, 400, 'A\'s secret on B\'s token')
  assert.equal((await signed('/webhooks/payments/stripe-own/' + 'x'.repeat(32), succeeded(pi), epA.secret)).status, 404)
  assert.equal((await saleRow(ownSale)).status, 'pending')
  // Its own endpoint, signed with its own secret: paid.
  assert.equal((await ownHook(epA, succeeded(pi))).status, 200)
  assert.equal((await saleRow(ownSale)).status, 'paid')
  // B's keys removed again: not ready, its endpoint gone.
  const removed = await ok(as(B.owner, ids.b).delete('/api/stripe/own'))
  assert.equal(removed.ready, false)
  assert.equal(removed.own.saved, false)
  assert.equal(fake.st.endpoints[epB.id], undefined)

  // The Connect sale from before can't be refunded here while on the own account.
  const page = await ok(owner.get(`/api/vouchers/sales/${connectSale}`))
  assert.equal(page.refund_problem, ELSEWHERE_WORDS)
  const r = await owner.post(`/api/vouchers/sales/${connectSale}/refund`, { reason: 'Changed their mind' })
  assert.equal(r.status, 409)
  assert.match(r.json.error, /refund it in that account's Stripe dashboard/)
})

test('an own-mode online order: the group\'s key and no fee; its own webhook settles it; refunded with its key', async () => {
  const menu = await call('GET', `/order-api/venues/${W}`)
  assert.ok(menu.json.ordering.payment_methods.some(m => m.key === 'stripe'), 'Card offered')
  const placed = await placeStripeOrder()
  order = placed.order
  assert.equal(order.platform_fee_pence, 0, 'recorded as 0 on an own account')
  assert.equal(Number(order.platform_fee_percent), 0)
  assert.equal(placed.placed.payment.account, null)
  assert.equal(placed.placed.payment.publishable_key, ownA.publishable)
  const sent = lastCall('/v1/payment_intents')
  assert.equal(sent.auth, 'Bearer ' + ownA.secret)
  assert.equal(sent.account, null)
  assert.doesNotMatch(sent.body, /application_fee_amount/)
  const [payment] = await sql`SELECT * FROM order_payments WHERE order_id = ${order.id}`
  assert.equal(payment.raw.account, ownA.id)
  const pi = fake.st.pis[payment.gateway_ref]
  fake.succeed(pi.id)
  await connectHook(succeeded(pi, { account: ownA.id }))
  assert.equal((await sql`SELECT payment_status FROM orders WHERE id = ${order.id}`)[0].payment_status, 'pending', 'Connect leaves it')
  assert.equal((await ownHook(epA, succeeded(pi))).status, 200)
  const [after] = await sql`SELECT payment_status, status FROM orders WHERE id = ${order.id}`
  assert.equal(after.payment_status, 'paid')
  const [paidRow] = await sql`SELECT raw FROM order_payments WHERE id = ${payment.id}`
  assert.equal(paidRow.raw.account, ownA.id, 'the account kept through the webhook')
  await ok(owner.post(`/api/orders/${order.id}/refund`, { amount_pence: 100, reason: 'Missing dip' }))
  const refund = fake.st.refunds.at(-1)
  assert.equal(refund.account, ownA.id)
  assert.equal(refund.refund_application_fee, false, 'no fee to give back')
  assert.equal(lastCall('/v1/refunds').auth, 'Bearer ' + ownA.secret)
})

test('an own-mode deposit and a card machine use the group\'s key', async () => {
  await ok(owner.post(`/api/venues/${W}/deposit-rules`, { requires_deposit: true, deposit_type: 'fixed', deposit_amount: 10, currency: 'GBP', refund_hours_before: 24 }))
  const date = openDay(4)
  const s = await call('GET', `/widget-api/venues/${W}/slots?date=${date}&covers=2`)
  const slot = s.json.find(x => x.available && x.table_id)
  assert.ok(slot, 'a free slot')
  const h = await call('POST', `/widget-api/venues/${W}/holds`, { body: {
    starts_at: date + 'T' + slot.slot_time + ':00', covers: 2, table_id: slot.table_id,
    guest_name: 'Dee Own', guest_email: 'dee.own@zqx.test',
  } })
  assert.equal(h.status, 201, h.body)
  const d = await call('POST', `/widget-api/venues/${W}/holds/${h.json.id}/deposit`, { body: {} })
  assert.equal(d.status, 200, d.body)
  assert.equal(d.json.account, null)
  assert.equal(d.json.publishable_key, ownA.publishable)
  const sent = lastCall('/v1/payment_intents')
  assert.equal(sent.auth, 'Bearer ' + ownA.secret)
  assert.equal(sent.account, null)
  const pi = fake.st.pis[d.json.payment_intent]
  fake.succeed(pi.id)
  await connectHook(succeeded(pi, { account: ownA.id }))
  assert.equal((await sql`SELECT count(*)::int AS n FROM payments WHERE stripe_pi_id = ${pi.id}`)[0].n, 0, 'Connect leaves it')
  assert.equal((await ownHook(epA, succeeded(pi))).status, 200)
  const [paid] = await sql`SELECT * FROM payments WHERE stripe_pi_id = ${pi.id}`
  assert.ok(paid, 'booked by its own webhook')
  assert.equal(paid.stripe_account, ownA.id)
  deposit = paid

  const added = await owner.post('/api/pos/card-accounts', { provider: 'stripe', name: 'Zqx Own readers', connect: true })
  assert.equal(added.status, 201, JSON.stringify(added.json))
  const loc = lastCall('/v1/terminal/locations', 'GET')
  assert.equal(loc.auth, 'Bearer ' + ownA.secret, 'Terminal on the group\'s own key')
  assert.equal(loc.account, null)
})

test('back to Connect: the keys cleared and the endpoint removed; each payment refunded only on its own account', async () => {
  const back = await ok(pa.put(`/api/platform/tenants/${ids.a}/stripe-mode`, { mode: 'connect' }))
  assert.equal(back.stripe_mode, 'connect')
  assert.equal(back.own, null)
  assert.equal(back.ready, true, 'the Connect link was kept')
  const [row] = await sql`SELECT stripe_own_secret, stripe_own_webhook_secret, stripe_own_webhook_hash, stripe_own_account_id FROM tenants WHERE id = ${ids.a}`
  assert.deepEqual(row, { stripe_own_secret: null, stripe_own_webhook_secret: null, stripe_own_webhook_hash: null, stripe_own_account_id: null })
  assert.equal(fake.st.endpoints[epA.id], undefined, 'the endpoint removed from the own account')
  assert.equal((await ownHook(epA, { id: 'evt_x', type: 'payment_intent.succeeded', data: { object: {} } })).status, 404)

  // Paid on the own account: refused, in words that send them to that dashboard.
  const page = await ok(owner.get(`/api/vouchers/sales/${ownSale}`))
  assert.equal(page.refund_problem, ELSEWHERE_WORDS)
  const sale = await owner.post(`/api/vouchers/sales/${ownSale}/refund`, { reason: 'Changed their mind' })
  assert.equal(sale.status, 409)
  const ord = await owner.post(`/api/orders/${order.id}/refund`, { amount_pence: 100, reason: 'Cold' })
  assert.equal(ord.status, 409)
  assert.match(ord.json.error, /refund it in that account's Stripe dashboard/)
  const dep = await owner.post(`/api/payments/${deposit.id}/refund`, {})
  assert.equal(dep.status, 409)
  assert.match(dep.json.error, /Stripe dashboard/)

  // Paid through Connect before: its account is in use again, so it refunds there, with the fee.
  assert.equal((await ok(owner.get(`/api/vouchers/sales/${connectSale}`))).refund_problem, null)
  await ok(owner.post(`/api/vouchers/sales/${connectSale}/refund`, { reason: 'Changed their mind' }))
  const refund = fake.st.refunds.at(-1)
  assert.equal(refund.account, connectAcct)
  assert.equal(refund.refund_application_fee, true)
  assert.equal((await saleRow(connectSale)).status, 'refunded')
})

// ── Review fixes (1 Dec 2026) ────────────────────────────────────────────────

/** A deposit hold at W on the open day `days` ahead, its PaymentIntent made: { hold, pi }. */
async function depositHold(days, name) {
  const date = openDay(days)
  const s = await call('GET', `/widget-api/venues/${W}/slots?date=${date}&covers=2`)
  const slot = s.json.find(x => x.available && x.table_id)
  assert.ok(slot, 'a free slot')
  const h = await call('POST', `/widget-api/venues/${W}/holds`, { body: {
    starts_at: date + 'T' + slot.slot_time + ':00', covers: 2, table_id: slot.table_id,
    guest_name: name, guest_email: name.toLowerCase().replace(/ /g, '.') + '@zqx.test',
  } })
  assert.equal(h.status, 201, h.body)
  const d = await call('POST', `/widget-api/venues/${W}/holds/${h.json.id}/deposit`, { body: {} })
  assert.equal(d.status, 200, d.body)
  return { hold: h.json, pi: fake.st.pis[d.json.payment_intent] }
}

/** A voucher bought and paid on the shop (its own confirm): the sale id. */
async function paidSale(email) {
  const bought = await buy(email)
  assert.equal(bought.status, 201, bought.body)
  fake.succeed(bought.json.payment.payment_intent)
  const paid = await call('POST', `${SHOP}/purchases/${bought.json.sale_id}/confirm`, { body: { k: bought.json.k } })
  assert.equal(paid.json.status, 'paid', paid.body)
  return bought.json.sale_id
}

test('Connect: after Unlink and connecting again, payments on the earlier account are still refunded, cancelled and settled there', async () => {
  // Still on Connect, on connectAcct: a voucher, an order and a deposit paid there, and a purchase left unpaid.
  assert.equal((await ok(owner.get('/api/stripe'))).account_id, connectAcct)
  const sale = await paidSale('relink.paid@zqx.test')
  const left = await buy('relink.left@zqx.test')
  assert.equal(left.status, 201, left.body)
  const leftPi = fake.st.pis[left.json.payment.payment_intent]
  const { order: o } = await placeStripeOrder()
  const [op] = await sql`SELECT * FROM order_payments WHERE order_id = ${o.id}`
  fake.succeed(op.gateway_ref)
  assert.equal((await connectHook(succeeded(fake.st.pis[op.gateway_ref], { account: connectAcct }))).status, 200)
  const dep = await depositHold(6, 'Rae Relink')
  fake.succeed(dep.pi.id)
  const booked = await call('POST', `/widget-api/venues/${W}/holds/${dep.hold.id}/deposit/confirm`, { body: { payment_intent: dep.pi.id } })
  assert.equal(booked.status, 201, booked.body)
  const [payment] = await sql`SELECT * FROM payments WHERE stripe_pi_id = ${dep.pi.id}`

  // Unlink: the account stays connected to the platform at Stripe, so its payments are still reachable.
  await ok(owner.delete('/api/stripe'))
  assert.equal((await ok(owner.get(`/api/vouchers/sales/${sale}`))).refund_problem, null, 'refundable after Unlink')
  await ok(owner.post(`/api/vouchers/sales/${sale}/refund`, { reason: 'Changed their mind' }))
  assert.equal(fake.st.refunds.at(-1).account, connectAcct)
  assert.equal(fake.st.refunds.at(-1).refund_application_fee, true, 'the fee back through Connect')

  // Connect again on a later day (the account's idempotency key is per minute, so Stripe forgets
  // the first answer): a new account; the earlier one's payments still go to the earlier one.
  for (const k of Object.keys(fake.st.idem)) if (k.startsWith('mcrn-account-')) delete fake.st.idem[k]
  const link = await ok(owner.post('/api/stripe/connect', { return_url: 'https://office.macaroonie.com/orders/settings' }))
  const again = link.url.split('/').at(-1)
  assert.notEqual(again, connectAcct, 'a new account')
  fake.enable(again)
  await ok(owner.post('/api/stripe/refresh', {}))
  await ok(owner.post(`/api/orders/${o.id}/refund`, { amount_pence: 100, reason: 'Missing dip' }))
  assert.equal(fake.st.refunds.at(-1).account, connectAcct, 'the order refunded on the account it was paid to')
  await ok(owner.post(`/api/payments/${payment.id}/refund`, {}))
  assert.equal(fake.st.refunds.at(-1).account, connectAcct, 'the deposit refunded there too')

  // The minute job cancels the earlier account's unpaid PaymentIntent, so it can't be paid afterwards.
  await expireSales({ tenantId: ids.a, at: new Date(Date.now() + 31 * 60_000) })
  assert.equal((await saleRow(left.json.sale_id)).status, 'expired')
  assert.equal(leftPi.status, 'canceled', 'cancelled at Stripe on the earlier account')
  // Had it been paid anyway (a tab left open), the Connect webhook refunds it there, once, and answers 200.
  fake.succeed(leftPi.id)
  const late = await connectHook(succeeded(leftPi, { account: connectAcct }))
  assert.equal(late.status, 200, late.body)
  assert.equal(fake.st.refunds.filter(r => r.payment_intent === leftPi.id && r.account === connectAcct).length, 1, 'refunded once on the earlier account')
  connectAcct = again
})

test('own keys: the publishable key must open the same account as the secret key', async () => {
  await ok(pa.put(`/api/platform/tenants/${ids.a}/stripe-mode`, { mode: 'own' }))
  const x = fake.addOwnAccount({ name: 'Zqx Brand X' })
  const y = fake.addOwnAccount({ name: 'Zqx Brand Y' })
  const before = Object.keys(fake.st.endpoints).length
  const mixed = await owner.put('/api/stripe/own', { secret: x.secret, publishable: y.publishable })
  assert.equal(mixed.status, 422, JSON.stringify(mixed.json))
  assert.match(mixed.json.error, /publishable key is from another Stripe account/)
  assert.equal((await ok(owner.get('/api/stripe'))).own.saved, false, 'nothing saved')
  assert.equal(Object.keys(fake.st.endpoints).length, before, 'no endpoint made')
  const probe = Object.values(fake.st.pis).filter(pi => pi.account === x.id)
  assert.equal(probe.length, 1, 'one check PaymentIntent')
  assert.equal(probe[0].status, 'canceled', 'cancelled at once')
  const saved = await ok(owner.put('/api/stripe/own', { secret: x.secret, publishable: x.publishable }))
  assert.equal(saved.ready, true)
})

test('own keys: live keys on an account Stripe has not activated are not ready; test keys are', async () => {
  const off = fake.addOwnAccount({ secret: 'sk_live_zqxnotactive1234', publishable: 'pk_live_zqxnotactive1234', charges_enabled: false, name: 'Zqx Not Active' })
  const saved = await ok(owner.put('/api/stripe/own', { secret: off.secret, publishable: off.publishable }))
  assert.equal(saved.own.saved, true)
  assert.equal(saved.own.charges_enabled, false)
  assert.equal(saved.ready, false, 'not ready: Stripe says it can\'t take live payments')
  assert.equal(saved.own.charges_off, true)
  assert.equal((await call('GET', SHOP)).json.payment.ready, false, 'the shop doesn\'t offer card payment')
  assert.equal((await call('GET', `/order-api/venues/${W}`)).json.ordering.payment_methods.some(m => m.key === 'stripe'), false, 'no Card at checkout')
  // Stripe activates it; Check again finds it ready.
  fake.st.ownAccounts[off.id].charges_enabled = true
  const later = await ok(owner.post('/api/stripe/refresh', {}))
  assert.equal(later.ready, true)
  assert.equal(later.own.charges_off, false)
  // Test keys take test payments whatever Stripe says about live ones.
  const testOnly = fake.addOwnAccount({ charges_enabled: false, name: 'Zqx Test Only' })
  const t = await ok(owner.put('/api/stripe/own', { secret: testOnly.secret, publishable: testOnly.publishable }))
  assert.equal(t.ready, true, 'test keys are ready')
  assert.equal(t.own.charges_off, true, 'and the card says Stripe hasn\'t activated it for live payments')
})

test('own keys: test keys then live keys of one account; a test payment is refused here in words', async () => {
  const z = fake.addOwnAccount({ name: 'Zqx Going Live' })
  await ok(owner.put('/api/stripe/own', { secret: z.secret, publishable: z.publishable }))
  const sale = await paidSale('golive.buyer@zqx.test')
  assert.equal((await saleRow(sale)).stripe_livemode, false, 'stored as a test payment')
  const zl = fake.addOwnAccount({ account: z.id, secret: 'sk_live_zqxgolive12345', publishable: 'pk_live_zqxgolive12345' })
  const live = await ok(owner.put('/api/stripe/own', { secret: zl.secret, publishable: zl.publishable }))
  assert.equal(live.mode, 'live')
  assert.equal(live.own.account_id, z.id, 'the same account')
  assert.equal(fake.endpointsOn(z.id, false).length, 0, 'the test keys\' endpoint removed (with the test key)')
  assert.equal(fake.endpointsOn(z.id, true).length, 1)
  const page = await ok(owner.get(`/api/vouchers/sales/${sale}`))
  assert.match(page.refund_problem || '', /test payment/, 'the Sales tab says why')
  assert.equal(page.refund_elsewhere, true)
  const refused = await owner.post(`/api/vouchers/sales/${sale}/refund`, { reason: 'Test sale' })
  assert.equal(refused.status, 409, JSON.stringify(refused.json))
  assert.equal(refused.json.code, 'stripe_elsewhere')
  assert.match(refused.json.error, /test payment/)
})

let rolledAcct, rolledKey, rolledSale, rolledFirst
test('own keys: a key rolled at Stripe is refused in the group\'s words, never as the platform\'s', async () => {
  rolledAcct = fake.addOwnAccount({ name: 'Zqx Rolls' })
  await ok(owner.put('/api/stripe/own', { secret: rolledAcct.secret, publishable: rolledAcct.publishable }))
  ;[rolledFirst] = fake.endpointsOn(rolledAcct.id)
  assert.ok(rolledFirst, 'an endpoint on the account')
  rolledSale = await paidSale('rolled.buyer@zqx.test')
  rolledKey = fake.rollOwnKey(rolledAcct.secret)
  // Not re-entered yet: the refund names the group's own key, never the platform's.
  const refused = await owner.post(`/api/vouchers/sales/${rolledSale}/refund`, { reason: 'Changed their mind' })
  assert.equal(refused.status, 422)
  assert.doesNotMatch(refused.json.error, /platform/)
  assert.match(refused.json.error, /add your keys again in Your Stripe account/)
  assert.equal(refused.json.code, 'key_refused')
})

test('own keys: Change keys after a roll removes the old endpoint with the new key', async () => {
  assert.ok(rolledKey, 'the test before rolled a key')
  await ok(owner.put('/api/stripe/own', { secret: rolledKey, publishable: rolledAcct.publishable }))
  const now = fake.endpointsOn(rolledAcct.id)
  assert.equal(now.length, 1, 'one endpoint on the account, the old one removed')
  assert.notEqual(now[0].id, rolledFirst.id)
  assert.equal(lastCall('/v1/webhook_endpoints/' + rolledFirst.id, 'DELETE').auth, 'Bearer ' + rolledKey)
  // The sale is on the same account and mode, so it refunds with the new key.
  await ok(owner.post(`/api/vouchers/sales/${rolledSale}/refund`, { reason: 'Changed their mind' }))
  assert.equal(fake.st.refunds.at(-1).account, rolledAcct.id)
})

// ── Follow-ups from checking the fixes (1 Dec 2026) ──────────────────────────

let till, liveKeys, cardAcct, cardSale, cardCheck, boss
/** A refund to the card of the till's sale (status and message say how it went). */
const cardRefund = amount => device(till, 'POST', '/pos-api/card/refunds', { sale_id: cardSale, check_id: cardCheck, refund_id: ulid(), amount, staff_id: boss })

test('own mode: a till takes a card payment on the group\'s own account (test keys, the stand-in\'s test card)', async () => {
  cardAcct = (await ok(owner.get('/api/pos/card-accounts'))).accounts.find(a => a.connect)
  assert.ok(cardAcct, 'the card account through the group\'s Stripe account')
  await ok(owner.patch(`/api/website/config?venue_id=${W}`, { address_line1: '1 High St', city: 'Ware', postcode: 'SG12 9AA' }))
  const loc = await ok(owner.post(`/api/pos/card-accounts/${cardAcct.id}/locations`, { venue_id: W }))
  assert.equal(fake.st.locations[loc.location.id].account, rolledAcct.id)
  const reader = await ok(owner.post(`/api/pos/venues/${W}/card-readers`, { account_id: cardAcct.id, code: 'simulated-wpe', name: 'Zqx Own Counter', location: loc.location.id }))
  till = await linkDevice(owner, W, { kind: 'terminal', name: 'Zqx Own Till' })
  await ok(owner.patch('/api/pos/devices/' + till.id, { settings: { mode: 'counter', card_reader: reader.id } }))
  boss = filled.ids.staff
  const role = await ok(owner.post('/api/pos/roles', { name: 'Zqx Own Manager', permissions: { refund: true, void: true, manager: true } }))
  await ok(owner.put(`/api/pos/venues/${W}/staff/${boss}/pos`, { pos_role_id: role.id, pin: '6153' }))
  const menu = await ok(owner.get('/api/menus/' + filled.ids.menu))
  const dish = { ...menu.sections[0].items[0], section_id: menu.sections[0].id }
  const [eatIn] = await sql`SELECT id FROM order_types WHERE tenant_id = ${ids.a} AND name = 'Eat in' LIMIT 1`
  cardCheck = ulid()
  const ev = (type, payload) => ({ id: ulid(), type, payload, client_at: new Date().toISOString(), staff_id: boss, check_id: cardCheck })
  const line = { id: ulid(), item_id: dish.id, section_id: dish.section_id, name: dish.name, qty: 1, unit_price: 1200, modifiers: [], vat_rate: 20 }
  const opened = await device(till, 'POST', '/pos-api/events', { events: [ev('check.opened', { mode: 'counter', order_type_id: eatIn.id }), ev('line.added', { line })] })
  assert.ok(opened.json.results.every(x => x.ok), JSON.stringify(opened.json))
  const pay = ulid()
  const start = await device(till, 'POST', '/pos-api/card/payments', { check_id: cardCheck, payment_id: pay, amount: 1200, staff_id: boss })
  assert.equal(start.status, 200, start.body)
  const pi = fake.lastPi()
  assert.equal(pi.account, rolledAcct.id, 'on the group\'s own account')
  assert.equal(lastCall('/v1/payment_intents').auth, 'Bearer ' + rolledKey)
  const sim = await device(till, 'POST', `/pos-api/card/payments/${start.json.id}/test`, { result: 'approve' })
  assert.equal(sim.json.status, 'approved', JSON.stringify(sim.json))
  const paid = await device(till, 'POST', '/pos-api/events', { events: [ev('payment.added', { payment: { id: pay, tender: 'card_integrated', amount: 1200, card_payment_id: start.json.id } })] })
  assert.ok(paid.json.results.every(x => x.ok), JSON.stringify(paid.json))
  cardSale = start.json.id
  const part = await cardRefund(100)
  assert.equal(part.json.status, 'approved', JSON.stringify(part.json))
  assert.equal(fake.st.refunds.at(-1).account, rolledAcct.id)
})

test('own keys: a key Stripe refuses on Check again reads as a refused key, in the card and for card machines, never as activation', async () => {
  assert.ok(cardSale, 'the test before took a card payment')
  // Live keys of the same account, then the live key rolled at Stripe.
  liveKeys = fake.addOwnAccount({ account: rolledAcct.id, secret: 'sk_live_zqxtillkey12345', publishable: 'pk_live_zqxtillkey12345' })
  const live = await ok(owner.put('/api/stripe/own', { secret: liveKeys.secret, publishable: liveKeys.publishable }))
  assert.equal(live.ready, true)
  assert.equal(live.mode, 'live')
  const newKey = fake.rollOwnKey(liveKeys.secret)
  const checked = await owner.post('/api/stripe/refresh', {})
  assert.equal(checked.status, 422)
  assert.equal(checked.json.code, 'key_refused')
  assert.equal(checked.json.error, OWN_KEY_REFUSED_WORDS)
  const view = await ok(owner.get('/api/stripe'))
  assert.equal(view.ready, false, 'a refused key takes no payments')
  assert.equal(view.own.key_refused, true)
  assert.equal(view.own.charges_off, false, 'Stripe never said the account can\'t take charges')
  assert.equal(view.own.charges_enabled, true, 'what Stripe last said of the account is kept')
  const [row] = await sql`SELECT stripe_own_charges_enabled, stripe_own_key_refused_at FROM tenants WHERE id = ${ids.a}`
  assert.equal(row.stripe_own_charges_enabled, true, 'stored apart')
  assert.ok(row.stripe_own_key_refused_at)
  // Card machines say the same: the office's check, adding the account again, and a refund on the till.
  const again = await owner.post(`/api/pos/card-accounts/${cardAcct.id}/check`, {})
  assert.equal(again.status, 422)
  assert.equal(again.json.code, 'key_refused')
  assert.equal(again.json.error, OWN_KEY_REFUSED_WORDS)
  const add = await owner.post('/api/pos/card-accounts', { provider: 'stripe', name: 'Zqx Own again', connect: true })
  assert.equal(add.status, 422)
  assert.equal(add.json.code, 'key_refused')
  const refund = await cardRefund(100)
  assert.equal(refund.status, 200, refund.body)
  assert.equal(refund.json.status, 'failed')
  assert.equal(refund.json.message, OWN_KEY_REFUSED_WORDS, 'the till says why, in the group\'s words')
  // The new key added: ready again, card machines too.
  liveKeys = { ...liveKeys, secret: newKey }
  const saved = await ok(owner.put('/api/stripe/own', { secret: newKey, publishable: liveKeys.publishable }))
  assert.equal(saved.ready, true)
  assert.equal(saved.own.key_refused, false)
  await ok(owner.post(`/api/pos/card-accounts/${cardAcct.id}/check`, {}))
  assert.equal(lastCall('/v1/terminal/locations', 'GET').auth, 'Bearer ' + newKey)
})

test('own keys: live keys on an account Stripe stops taking charges: card machines say to finish activating, not to add keys', async () => {
  // Live keys that work, on the account the till's card payment is on.
  const keys = fake.addOwnAccount({ account: rolledAcct.id, secret: 'sk_live_zqxchargesoff123', publishable: 'pk_live_zqxchargesoff123' })
  assert.equal((await ok(owner.put('/api/stripe/own', { secret: keys.secret, publishable: keys.publishable }))).ready, true)
  fake.st.ownAccounts[rolledAcct.id].charges_enabled = false
  const view = await ok(owner.post('/api/stripe/refresh', {}))
  assert.equal(view.ready, false)
  assert.equal(view.own.charges_off, true)
  const check = await owner.post(`/api/pos/card-accounts/${cardAcct.id}/check`, {})
  assert.equal(check.status, 422)
  assert.doesNotMatch(check.json.error, /Add your Stripe account's keys/)
  assert.match(check.json.error, /can't take payments on your Stripe account yet: finish activating it/)
  assert.equal(check.json.code, 'charges_off')
  const add = await owner.post('/api/pos/card-accounts', { provider: 'stripe', name: 'Zqx Own again', connect: true })
  assert.equal(add.status, 422)
  assert.equal(add.json.error, check.json.error, 'the same words as adding one')
  const refund = await cardRefund(100)
  assert.equal(refund.json.status, 'failed')
  assert.equal(refund.json.message, check.json.error)
  assert.equal(view.own.key_refused, false, 'the key is fine')
  // Stripe takes charges again: Check again finds it ready.
  fake.st.ownAccounts[rolledAcct.id].charges_enabled = true
  assert.equal((await ok(owner.post('/api/stripe/refresh', {}))).ready, true)
})

test('Connect: a test payment after the platform changed to live keys is refused in words about the platform\'s keys', async () => {
  const back = await ok(pa.put(`/api/platform/tenants/${ids.a}/stripe-mode`, { mode: 'connect' }))
  assert.equal(back.ready, true, 'the Connect link was kept')
  const sale = await paidSale('platform.live@zqx.test')
  assert.equal((await saleRow(sale)).stripe_livemode, false, 'a test payment')
  const { order: o } = await placeStripeOrder()
  const [op] = await sql`SELECT * FROM order_payments WHERE order_id = ${o.id}`
  fake.succeed(op.gateway_ref)
  assert.equal((await connectHook(succeeded(fake.st.pis[op.gateway_ref], { account: connectAcct }))).status, 200)
  // The platform swaps its test keys for live ones: the group's keys didn't change, the platform's did.
  await ok(pa.put('/api/platform/stripe', { secret: PLATFORM_LIVE_KEY, publishable: 'pk_live_pub_5678' }))
  try {
    const page = await ok(owner.get(`/api/vouchers/sales/${sale}`))
    assert.match(page.refund_problem || '', /test payment, and the platform's Stripe keys are live keys now/)
    assert.doesNotMatch(page.refund_problem, /your group's/)
    const refused = await owner.post(`/api/vouchers/sales/${sale}/refund`, { reason: 'Test sale' })
    assert.equal(refused.status, 409)
    assert.equal(refused.json.error, page.refund_problem)
    const ord = await owner.post(`/api/orders/${o.id}/refund`, { amount_pence: 100, reason: 'Test order' })
    assert.equal(ord.status, 409)
    assert.equal(ord.json.error, page.refund_problem)
  } finally {
    await ok(pa.put('/api/platform/stripe', { secret: PLATFORM_KEY, publishable: 'pk_test_pub_5678' }))
  }
})
