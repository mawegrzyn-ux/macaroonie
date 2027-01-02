// Phone orders (docs/TEXT_MESSAGES.md 5, migration 445): an online order taken at
// the till with the website switched off, a link texted, paid through the page
// behind it and only then in the kitchen; once, also when paid twice or too late;
// changed, cancelled, run out, sold out meanwhile; and who may.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { startFakeTwilio, SID, TOKEN } from './support/fake-twilio.mjs'

const fake = await startFakeTwilio()
const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { fillTenant } = await import('./support/fixtures.mjs')
const { linkDevice } = await import('./support/devices.mjs')
const { device } = await import('./support/tillDays.mjs')
const { sweepTexts } = await import('../src/services/textSvc.js')
const { localParts, expireStaleOrders, applyPaymentResult, startPayment, loadSettings } = await import('../src/services/orderSvc.js')
const { resolveVenue } = await import('../src/routes/orderApi.js')
const { withTenant } = await import('../src/config/db.js')
const { getGateway } = await import('../src/services/paymentGateways/index.js')

const TZ = 'Europe/London'
const quiet = { info() {}, warn() {}, error() {} }
const guest = as(null, null)
const TODAY = localParts(new Date(), TZ).date
const TOMORROW = new Date(Date.parse(TODAY + 'T12:00:00Z') + 86400_000).toISOString().slice(0, 10)
const AREAS = [{ id: 'near', name: 'Ware', postcodes: ['SG12'], fee_pence: 250, min_order_pence: 1500 }]
let ids, owner, V, base, till, taker, novice, dish
const save = over => ok(owner.put(`/api/orders/settings/${V}`, { ...base, ...over }))
const on = (method, url, body) => device(till, method, '/pos-api/phone-orders' + url, body)
const row = async id => (await sql`SELECT * FROM orders WHERE id = ${id}`)[0]
const picks = () => Object.fromEntries((dish.choices || []).filter(c => c.min > 0).map(c => [c.key, c.options.slice(0, c.min).map(o => o.id)]))
let n = 0
const body = over => ({
  staff_id: taker, key: randomUUID(), lines: [{ item_id: dish.id, qty: 3, choices: picks() }], fulfilment: 'delivery', when: SLOT,
  name: 'Zqp Guest', phone: '07700 900' + (200 + n++), delivery: { line1: '1 High Street', line2: 'Flat 9', town: 'Ware', postcode: 'sg129dp', instructions: null },
  notes: null, allergies_asked: true, allergy_note: 'peanuts', replaces: null, ...over,
})
let SLOT
/** An order placed and its text sent: { id, token }. */
async function placed(over) {
  const r = await on('POST', '', body(over))
  assert.equal(r.status, 200, r.body)
  await sweepTexts(quiet)
  return { id: r.json.id, token: fake.sent.at(-1).Body.match(/\/manage\/([A-Za-z0-9]{12})$/)[1] }
}
const start = token => guest.post(`/manage/order/${token}/start`, {})
const pay = async (token, outcome) => {
  const s = await start(token)
  assert.equal(s.json?.status, 'pay', s.body)
  return { payment: s.json.payment.payment_id, r: (await guest.post(`/manage/order/${token}/confirm`, { payment_id: s.json.payment.payment_id, outcome })).json }
}
async function until(check, what) { for (let i = 0; i < 60; i++) { const v = await check(); if (v) return v; await new Promise(r => setTimeout(r, 100)) } assert.fail('waited for ' + what) }
const tickets = id => sql`SELECT id FROM kds_orders WHERE tenant_id = ${ids.a} AND order_id = ${id}`

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  base = { ...(await ok(owner.get(`/api/orders/settings/${V}`))).settings, is_enabled: false, lead_time_mins: 30, slot_interval_mins: 15, max_days_ahead: 2, max_orders_per_slot: null, min_order_pence: 1000,
    payment_methods: ['demo', 'pay_at_venue'], delivery_enabled: true, delivery_areas: AREAS, delivery_travel_mins: 20, phone_orders: true, phone_pay_mins: 30,
    hours: [0, 1, 2, 3, 4, 5, 6].map(day => ({ day, windows: [{ open: '00:00', close: '23:59' }] })) }
  for (const k of ['venue_id', 'exists', 'tenant_id', 'created_at', 'updated_at', 'hours_extension', 'id']) delete base[k]
  await save({ phone_orders: false })
  await sql`UPDATE text_venue_settings SET order_words = NULL WHERE venue_id = ${V}`   // the fixture's own words
  till = await linkDevice(owner, V, { kind: 'terminal', name: 'Zqp Till' })
  const person = async (name, permissions, pin) => {
    const role = await ok(owner.post('/api/pos/roles', { name: name + ' role', permissions }))
    const [p] = await sql`INSERT INTO cash_staff (tenant_id, venue_id, name) VALUES (${ids.a}, ${V}, ${name}) RETURNING id`
    await ok(owner.put(`/api/pos/venues/${V}/staff/${p.id}/pos`, { pos_role_id: role.id, pin }))
    return p.id
  }
  taker = await person('Zqp Taker', { phone_orders: true }, '7391')
  novice = await person('Zqp Novice', { transfer: true }, '7392')
})
beforeEach(() => { fake.sent.length = 0; fake.answer = null })
after(async () => { await fake.close(); await closeApp() })

test('what stops it is said on the till, and the switch reaches its settings', async () => {
  assert.equal((await device(till, 'GET', '/pos-api/config')).json.phone_orders, false)
  assert.match((await on('GET', '/menu')).json.problem, /switched off here/)
  await save({})
  await ok(owner.delete('/api/texts/account'))
  assert.match((await on('GET', '/menu')).json.problem, /No texting account/)
  await ok(owner.put('/api/texts/account', { account_id: SID, auth_token: TOKEN, sender: 'Thai Cafe' }))
  await ok(owner.patch('/api/texts/account', { daily_limit: 1000 }))
  await save({ payment_methods: ['pay_at_venue'] })
  assert.match((await on('GET', '/menu')).json.problem, /No card payments/)
  await save({})
  assert.equal((await device(till, 'GET', '/pos-api/config')).json.phone_orders, true)
  const m = (await on('GET', '/menu')).json
  assert.equal(m.problem, undefined)
  dish = m.menus.flatMap(x => x.sections.flatMap(s => s.items)).find(i => i.price_pence > 0 && !i.sold_out && i.kind !== 'combo')
  assert.ok(dish && m.delivery && m.collection)
  const slots = (await on('GET', `/slots?date=${TOMORROW}&how=delivery&items=${dish.id}`)).json.slots
  SLOT = slots.find(s => s.time === '18:00').at
})

test('the website stays shut, and only a till may', async () => {
  assert.equal((await guest.get(`/order-api/venues/${V}`)).status, 404)
  const kiosk = await linkDevice(owner, V, { kind: 'kiosk', name: 'Zqp Kiosk' })
  assert.equal((await device(kiosk, 'GET', '/pos-api/phone-orders')).status, 403)
  assert.equal((await guest.get('/pos-api/phone-orders')).status, 401)
})

test('refused before anything is stored: who, the number, allergies not asked, the area, the minimum', async () => {
  const no = async (over, status, re) => { const r = await on('POST', '', body(over)); assert.equal(r.status, status, r.body); assert.match(r.body, re) }
  await no({ staff_id: novice }, 403, /Needs a manager/)
  await no({ phone: '01920 123456' }, 422, /UK mobile/)
  await no({ allergies_asked: undefined }, 400, /./)
  await no({ delivery: { line1: '1 High Street', postcode: 'E1 6AN' } }, 422, /don't deliver to E1 6AN/)
  await no({ lines: [{ item_id: randomUUID(), qty: 1, choices: {} }] }, 422, /no longer on the menu/)
  assert.equal((await sql`SELECT count(*)::int AS n FROM orders WHERE channel = 'phone'`)[0].n, 0)
})

test('taken, texted, looked at, paid, in the kitchen', async () => {
  const q = (await on('POST', '/quote', { lines: body().lines, fulfilment: 'delivery', postcode: 'SG12 9DP' })).json
  const { id, token } = await placed()
  let o = await row(id)
  assert.deepEqual([o.channel, o.status, o.payment_status, o.taken_by, o.guest_email], ['phone', 'pending_payment', 'unpaid', 'Zqp Taker', null])
  assert.equal(o.total_pence, q.total_pence, 'the till showed what it costs')
  assert.ok(o.customer_id, 'the guest is known by the number')
  assert.match(fake.sent[0].Body, new RegExp('your order is \u00a3' + (o.total_pence / 100).toFixed(2)))
  assert.equal((await on('GET', '')).json.orders.find(x => x.id === id).state, 'waiting')

  const to = await guest.get('/manage/' + token)
  assert.deepEqual([to.status, to.headers.location], [302, '/manage/order/' + token])
  const page = await guest.get('/manage/order/' + token)
  assert.equal(page.status, 200)
  for (const re of [/Delivery on /, /1 High Street, SG12 9DP/, /Allergies: peanuts/, /To pay/]) assert.match(page.body, re)
  for (const secret of ['Flat 9', '07700', 'Zqp Guest']) assert.ok(!page.body.includes(secret), secret)
  assert.equal(page.headers['cache-control'], 'no-store')
  assert.equal((await row(id)).status, 'pending_payment', 'looking pays nothing')

  assert.equal((await pay(token, 'fail')).r.status, 'failed')
  assert.equal((await tickets(id)).length, 0)
  assert.equal((await pay(token)).r.status, 'paid')
  o = await row(id)
  assert.deepEqual([o.status, o.payment_status], ['accepted', 'paid'], 'nobody has to accept it again')
  assert.match((await guest.get('/manage/order/' + token)).body, /Paid, thank you/)
  assert.equal((await start(token)).json.status, 'paid')
  assert.equal((await on('GET', '')).json.orders.find(x => x.id === id).state, 'paid')
})

test('as soon as possible: the kitchen has it once it is paid, and the time moves on with the wait', async () => {
  const asap = (await on('GET', `/slots?date=${TODAY}&how=collection`)).json.asap
  if (!asap.available) return   // the last half hour of the day
  const { id, token } = await placed({ fulfilment: 'collection', delivery: null, when: 'asap' })
  await sql`UPDATE orders SET promised_at = now() + interval '5 minutes' WHERE id = ${id}`
  assert.equal((await tickets(id)).length, 0)
  assert.equal((await pay(token)).r.status, 'paid')
  const o = await row(id)
  assert.ok(new Date(o.promised_at) - Date.now() >= 29 * 60_000, 'the lead time from now')
  await until(async () => (await tickets(id)).length === 1, 'the kitchen ticket')
})

test('paid twice at the same moment: once in the kitchen, the second goes back', async () => {
  const { id, token } = await placed()
  const [one, two] = [(await start(token)).json.payment.payment_id, (await start(token)).json.payment.payment_id]
  await Promise.all([one, two].map(p => applyPaymentResult(ids.a, p, { status: 'succeeded' })))
  await applyPaymentResult(ids.a, one, { status: 'succeeded' })
  const o = await row(id)
  assert.deepEqual([o.status, o.paid_pence], ['accepted', o.total_pence])
  await until(async () => (await sql`SELECT status FROM order_payments WHERE order_id = ${id}`).map(p => p.status).sort().join() === 'refunded,succeeded', 'the second one refunded')
})

test('not paid in time: it runs out, and money that comes too late goes back by itself', async () => {
  const { id, token } = await placed()
  const p = (await start(token)).json.payment.payment_id
  assert.equal((await expireStaleOrders(quiet)) >= 0 && (await row(id)).status, 'pending_payment')
  await sql`UPDATE orders SET pay_by = now() - interval '1 minute' WHERE id = ${id}`
  assert.equal((await start(token)).json.status, 'over', 'before the sweep too')
  assert.equal((await on('POST', `/${id}/send`, { staff_id: taker })).status, 409)
  await expireStaleOrders(quiet)
  assert.equal((await row(id)).status, 'expired')
  await sql`UPDATE order_payments SET status = 'pending' WHERE id = ${p}`   // the gateway couldn't cancel it
  await applyPaymentResult(ids.a, p, { status: 'succeeded' })
  const o = await row(id)
  assert.deepEqual([o.status, o.refunded_pence], ['expired', o.total_pence])
  assert.match((await guest.get('/manage/order/' + token)).body, /your money is on its way back/)
  assert.equal((await tickets(id)).length, 0)
  assert.equal((await on('GET', '')).json.orders.find(x => x.id === id).state, 'over')
})

test('half an hour on the website is not the phone\'s, nor the other way round', async () => {
  const { id } = await placed()
  await sql`UPDATE orders SET created_at = now() - interval '45 minutes', pay_by = now() + interval '10 minutes' WHERE id = ${id}`
  await expireStaleOrders(quiet)
  assert.equal((await row(id)).status, 'pending_payment')
})

test('the text in the venue\'s own words; the standard ones when those come out too long', async () => {
  const before = await ok(owner.get(`/api/texts/venues/${V}`))
  const put = over => owner.put(`/api/texts/venues/${V}`, { ...before, ...over })
  assert.equal((await put({ order_words: 'Pay {total}: {link}' })).status, 422)
  await ok(put({ order_words: 'Hi {name}, {venue} here. {total} by {time} please: {link}' }))
  const { order_words: _, ...old } = before
  await ok(owner.put(`/api/texts/venues/${V}`, old))   // a page from before this box leaves it alone
  const { id } = await placed()
  const o = await row(id)
  assert.match(fake.sent.at(-1).Body, new RegExp('^Hi Zqp, .* here\\. \u00a3' + (o.total_pence / 100).toFixed(2) + ' by \\d\\d:\\d\\d please: http'))
  await sql`UPDATE text_venue_settings SET order_words = ${'{venue} ' + 'x'.repeat(480) + ' {link}'} WHERE venue_id = ${V}`
  await placed()
  assert.match(fake.sent.at(-1).Body, /to confirm it: http/)
  await ok(put({ order_words: null }))
})

test('sold out since: nothing is charged', async () => {
  const { token } = await placed()
  await ok(owner.put(`/api/orders/availability/${V}/${dish.id}`, { sold_out: 'today' }))
  const r = await start(token)
  await ok(owner.put(`/api/orders/availability/${V}/${dish.id}`, { sold_out: false }))
  assert.equal(r.status, 409)
  assert.match(r.json.error, /has sold out since you ordered, so we haven't taken any money/)
})

test('changed at the till: a new order in its place, the old link over; not once it is paid', async () => {
  const old = await placed()
  const p = (await start(old.token)).json.payment.payment_id
  const next = await placed({ replaces: old.id, lines: [{ item_id: dish.id, qty: 4, choices: picks() }] })
  assert.equal((await row(old.id)).status, 'cancelled')
  assert.equal((await sql`SELECT status FROM order_payments WHERE id = ${p}`)[0].status, 'cancelled', 'its card form is over')
  assert.equal((await start(old.token)).json.status, 'changed')
  const list = (await on('GET', '')).json.orders.map(x => x.id)
  assert.ok(list.includes(next.id) && !list.includes(old.id))
  await pay(next.token)
  const r = await on('POST', '', body({ replaces: next.id }))
  assert.deepEqual([r.status, r.json.code], [409, 'paid'])
  assert.equal((await on('POST', `/${next.id}/cancel`, { staff_id: taker })).status, 409, 'paid ones are refunded on Online orders')
})

test('sent again by a till that got no answer: one order; the link again: another text', async () => {
  const b = body()
  const [one, two] = [await on('POST', '', b), await on('POST', '', b)]
  assert.equal(one.json.id, two.json.id)
  assert.equal((await sql`SELECT count(*)::int AS n FROM text_messages WHERE order_id = ${one.json.id}`)[0].n, 1)
  assert.equal((await on('POST', `/${one.json.id}/send`, { staff_id: taker })).status, 200)
  await sweepTexts(quiet)
  assert.equal(fake.sent.length, 2)
  assert.notEqual(fake.sent[0].Body, fake.sent[1].Body, 'a link of its own')
})

test('cancelled before the text went: it doesn\'t go; another venue\'s till sees nothing of it', async () => {
  const r = await on('POST', '', body())
  assert.equal((await on('POST', `/${r.json.id}/cancel`, { staff_id: novice })).status, 403)
  await ok(on('POST', `/${r.json.id}/cancel`, { staff_id: taker }))
  await sweepTexts(quiet)
  assert.equal(fake.sent.length, 0)
  const theirs = await fillTenant(B.owner, ids.b)
  const other = await linkDevice(as(B.owner, ids.b), theirs.ids.venue, { kind: 'terminal', name: 'Yyp Till' })
  assert.ok(!(await device(other, 'GET', '/pos-api/phone-orders')).body.includes(r.json.id))
  assert.equal((await device(other, 'POST', `/pos-api/phone-orders/${r.json.id}/cancel`, { staff_id: taker })).status, 403)
})

// ── Found in review ──────────────────────────────────────────

const LIVE = ['pending_payment', 'accepted']
const newer = id => sql`SELECT id, status FROM orders WHERE replaces_id = ${id}`

test('changed on two tills at once, or while it is being paid: one order is left, and the till lists it', async () => {
  const old = await placed()
  const both = await Promise.all([on('POST', '', body({ replaces: old.id })), on('POST', '', body({ replaces: old.id }))])
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409])
  assert.equal((await newer(old.id)).filter(o => LIVE.includes(o.status)).length, 1)

  const paid = await placed()
  const p = (await start(paid.token)).json.payment.payment_id
  const [change] = await Promise.all([on('POST', '', body({ replaces: paid.id })), applyPaymentResult(ids.a, p, { status: 'succeeded' })])
  const was = await row(paid.id)
  const list = (await on('GET', '')).json.orders
  if (change.status === 200) {
    assert.deepEqual([was.status, was.refunded_pence], ['cancelled', was.paid_pence], 'its money goes back')
    assert.ok(list.some(o => o.id === change.json.id && o.state === 'waiting'))
  } else {
    assert.deepEqual([change.status, was.status], [409, 'accepted'])
    assert.ok(list.some(o => o.id === paid.id && o.state === 'paid'), 'the paid one is on the list')
  }
})

test('a full time is free for the order that takes the place of the one in it', async () => {
  await save({ max_orders_per_slot: 1 })
  const at = (await on('GET', `/slots?date=${TOMORROW}&how=delivery`)).json.slots.at(-1).at
  const old = await placed({ when: at })
  const times = q => on('GET', `/slots?date=${TOMORROW}&how=delivery${q}`).then(r => r.json.slots.some(s => s.at === at))
  assert.deepEqual([await times(''), await times('&replaces=' + old.id)], [false, true])
  assert.equal((await on('POST', '', body({ when: at }))).status, 422)
  assert.equal((await on('POST', '', body({ when: at, replaces: old.id }))).status, 200)
  await save({})
})

test('the same tap sent twice at once is one order with one text', async () => {
  const b = body()
  const rs = await Promise.all([on('POST', '', b), on('POST', '', b)])
  assert.deepEqual(rs.map(r => r.status), [200, 200], rs.map(r => r.body).join())
  assert.equal(rs[0].json.id, rs[1].json.id)
  assert.equal((await sql`SELECT count(*)::int AS n FROM text_messages WHERE order_id = ${rs[0].json.id}`)[0].n, 1)
  // The first try stopped before its text: sent again, the text goes.
  await sql`DELETE FROM text_messages WHERE order_id = ${rs[0].json.id}`
  await ok(on('POST', '', b))
  assert.equal((await sql`SELECT count(*)::int AS n FROM text_messages WHERE order_id = ${rs[0].json.id}`)[0].n, 1)
})

test('paid in time and cancelled since: the page says so, with why', async () => {
  const { id, token } = await placed()
  await pay(token)
  assert.match((await guest.get('/manage/order/' + token)).body, /We have your order/, 'for tomorrow: nobody has started')
  await ok(owner.post(`/api/orders/${id}/status`, { to: 'cancelled', reason: 'the oven broke' }))
  await until(async () => (await row(id)).refunded_pence > 0, 'the refund')
  const page = (await guest.get('/manage/order/' + token)).body
  assert.match(page, /we had to cancel this order \(the oven broke\)/)
  assert.ok(!page.includes('when your payment came in'))
})

test('a card form that opens after another tab has paid: called off, and the order stays paid', async () => {
  const { id, token } = await placed()
  const stale = await row(id)
  await pay(token)
  const off = []
  const slow = { key: 'demo', start: async () => ({ status: 'pending', ref: 'late', client: {} }), cancel: async ({ payment }) => off.push(payment.gateway_ref) }
  const venue = await resolveVenue(V)
  const r = await startPayment(venue, stale, await withTenant(ids.a, tx => loadSettings(tx, V)), slow)
  assert.deepEqual([r.client, off], [null, ['late']])
  assert.equal((await row(id)).payment_status, 'paid')
})

// ── The guest changes it (migration 446) ─────────────────────

const ALL = ['dishes', 'time', 'address', 'notes']
const change = (token, b) => guest.post(`/manage/order/${token}/change`, b)
const nowOf = async token => (await sql`SELECT o.* FROM text_links l JOIN orders o ON o.id = l.order_id WHERE l.token_hash = ${createHash('sha256').update('text-link:' + token).digest('hex')}`)[0]

test('not allowed by the venue: no button, no page, no menu, and a change is refused', async () => {
  const { id, token } = await placed()
  assert.ok(!(await guest.get('/manage/order/' + token)).body.includes('Change my order'))
  assert.equal((await guest.get(`/manage/order/${token}/change`)).status, 302)
  assert.equal((await guest.get(`/manage/order/${token}/menu`)).status, 409)
  assert.equal((await change(token, { order: id, notes: 'x' })).status, 409)
  await save({ phone_guest_may: ['notes'] })
  const r = await change(token, { order: id, lines: [{ item_id: dish.id, qty: 9, choices: picks() }] })
  assert.equal(r.status, 422, r.body)
  assert.equal((await row(id)).status, 'pending_payment', 'nothing has changed')
  await save({})
})

test('the guest changes the dishes, the time, the address and the note: a new order on the same link, paid once', async () => {
  await save({ phone_guest_may: ALL })
  const { id, token } = await placed()
  const was = await row(id)
  const page = await guest.get(`/manage/order/${token}/change`)
  assert.equal(page.status, 200)
  for (const secret of ['Flat 9', '07700', 'Zqp Guest']) assert.ok(!page.body.includes(secret), secret)
  const menu = (await guest.get(`/manage/order/${token}/menu`)).json
  assert.ok(menu.menus.length && !menu.loyalty && !menu.has_promo_codes, 'the website is off and the menu is there')
  const open = (await start(token)).json.payment.payment_id
  const at = (await guest.get(`/manage/order/${token}/slots?date=${TOMORROW}&items=${dish.id}`)).json.slots.at(-1).at
  const r = await change(token, { order: id, lines: [{ item_id: dish.id, qty: 5, choices: picks() }], when: at, notes: 'ring the bell', allergy_add: 'sesame',
    delivery: { line1: '7 New Road', line2: null, town: 'Ware', postcode: 'SG12 7AA', instructions: null } })
  assert.deepEqual([r.status, r.json?.changed], [200, true], r.body)
  const o = await nowOf(token)
  assert.notEqual(o.id, id)
  assert.deepEqual([o.status, new Date(o.promised_at).toISOString(), o.delivery.line1, o.notes, o.allergy_note, o.taken_by],
    ['pending_payment', at, '7 New Road', 'ring the bell', 'peanuts. Added online: sesame', 'Zqp Taker'])
  assert.deepEqual([o.guest_change.n, o.guest_change.what, o.guest_change.from_pence], [1, ['dishes', 'time', 'address', 'notes', 'allergies'], was.total_pence])
  assert.ok(o.total_pence > was.total_pence && new Date(o.pay_by) <= new Date(was.pay_by), 'no more time to pay')
  assert.equal((await row(id)).status, 'cancelled')
  assert.equal((await sql`SELECT status FROM order_payments WHERE id = ${open}`)[0].status, 'cancelled', 'the card form for the old total is over')
  const listed = (await on('GET', '')).json.orders
  assert.ok(!listed.some(x => x.id === id))
  assert.deepEqual([listed.find(x => x.id === o.id).state, listed.find(x => x.id === o.id).text_status], ['waiting', 'sent'])
  assert.match((await guest.get('/manage/order/' + token)).body, /Your changes are saved/)
  assert.equal((await pay(token)).r.status, 'paid')
  assert.deepEqual([(await row(o.id)).status, (await row(o.id)).paid_pence], ['accepted', o.total_pence])
  assert.equal((await change(token, { order: o.id, notes: 'late' })).status, 409, 'not once it is paid')
})

test('nothing changed makes no new order; what stays is not priced against the guest; the rules are the same', async () => {
  const { id, token } = await placed()
  const same = await change(token, { order: id, lines: body().lines, when: SLOT, notes: '' })
  assert.deepEqual([same.status, same.json?.changed], [200, false], same.body)
  assert.equal((await nowOf(token)).id, id)
  assert.match((await change(token, { order: id, lines: [{ item_id: randomUUID(), qty: 1, choices: {} }] })).json.error, /no longer on the menu/)
  assert.match((await change(token, { order: id, delivery: { line1: '1 Elsewhere', line2: null, town: null, postcode: 'E1 6AN', instructions: null } })).json.error, /don't deliver to E1 6AN/)
  assert.equal((await row(id)).status, 'pending_payment', 'refused changes leave it')
})

test('staff and the guest at once: staff\'s change ends the link in words; an old page is sent back to look again', async () => {
  const a = await placed()
  await placed({ replaces: a.id })
  const r = await change(a.token, { order: a.id, notes: 'x' })
  assert.deepEqual([r.status, r.json.code], [409, 'closed'])
  assert.match((await guest.get('/manage/order/' + a.token)).body, /Open the newest text from us/)
  const b = await placed()
  await ok(change(b.token, { order: b.id, notes: 'one' }))
  const late = await change(b.token, { order: b.id, notes: 'two' })
  assert.deepEqual([late.status, late.json.code], [409, 'closed'])
  const c = await placed()
  const rs = await Promise.all([on('POST', '', body({ replaces: c.id })), change(c.token, { order: c.id, notes: 'three' })])
  assert.deepEqual(rs.map(x => x.status).sort(), [200, 409], rs.map(x => x.body).join())
  assert.equal((await newer(c.id)).filter(o => LIVE.includes(o.status)).length, 1)
})

test('a page left open never charges another total, and money paid on it goes back', async () => {
  const { id, token } = await placed()
  const old = (await start(token)).json.payment.payment_id
  await ok(change(token, { order: id, lines: [{ item_id: dish.id, qty: 6, choices: picks() }] }))
  assert.equal((await guest.post(`/manage/order/${token}/start`, { order: id })).json.status, 'changed', 'the page draws itself again')
  const r = (await guest.post(`/manage/order/${token}/confirm`, { payment_id: old, outcome: 'succeed' })).json
  assert.match(r.message, /changed while you paid, so that money is on its way back/)
  const was = await row(id)
  assert.deepEqual([was.status, was.paid_pence, was.refunded_pence], ['cancelled', was.total_pence, was.total_pence])
  assert.equal((await nowOf(token)).status, 'pending_payment')
  const other = await placed()
  const theirs = (await start(other.token)).json.payment.payment_id
  assert.equal((await guest.post(`/manage/order/${token}/confirm`, { payment_id: theirs, outcome: 'succeed' })).status, 404, 'never somebody else\'s')
})

test('the bank has the money and we don\'t know yet: no change by the guest or staff, and no cancel', async () => {
  const gateway = getGateway('demo')
  after(() => { delete gateway.read })
  const doors = { guest: o => change(o.token, { order: o.id, notes: 'x' }), staff: o => on('POST', '', body({ replaces: o.id })), cancel: o => on('POST', `/${o.id}/cancel`, { staff_id: taker }) }
  for (const [who, go] of Object.entries(doors)) {
    const o = await placed()
    await start(o.token)
    gateway.read = async () => ({ status: 'pending', raw: { pi_status: 'processing' } })
    const wait = await go(o)
    assert.deepEqual([wait.status, wait.json.code, (await row(o.id)).status], [409, 'paying', 'pending_payment'], who)
    gateway.read = async () => ({ status: 'succeeded', raw: {} })
    const paid = await go(o)
    assert.deepEqual([paid.status, paid.json.code, (await row(o.id)).status], [409, 'paid', 'accepted'], who)
    delete gateway.read
  }
})

test('the time it has is kept when something else changes, also once that time is not offered any more', async () => {
  await save({ phone_guest_may: ['notes'] })
  const { id, token } = await placed()
  const at = new Date(Date.now() + 20 * 60_000)
  await sql`UPDATE orders SET promised_at = ${at}, requested_for = ${at} WHERE id = ${id}`
  const r = await change(token, { order: id, allergy_add: 'sesame' })
  assert.equal(r.status, 200, r.body)
  const o = await nowOf(token)
  assert.deepEqual([o.allergy_note, +new Date(o.promised_at), +new Date(o.requested_for)], ['peanuts. Added online: sesame', +at, +at])
  await save({ phone_guest_may: ALL })
})

test('ten changes, then they ring', async () => {
  const { token } = await placed()
  const o = await nowOf(token)
  await sql`UPDATE orders SET guest_change = ${sql.json({ n: 10, what: ['notes'], from_pence: 1 })} WHERE id = ${o.id}`
  assert.match((await change(token, { order: o.id, notes: 'again' })).json.error, /Please ring us/)
  assert.ok(!(await guest.get('/manage/order/' + token)).body.includes('Change my order'))
  await save({})
})

test('late money that could not go back is on the board and the till, not hidden with the unpaid', async () => {
  const { id } = await placed()
  await sql`UPDATE orders SET status = 'expired', paid_pence = total_pence WHERE id = ${id}`
  const day = (await sql`SELECT service_date::text AS d FROM orders WHERE id = ${id}`)[0].d
  assert.ok((await ok(owner.get(`/api/orders?venue_id=${V}&date=${day}`))).orders.some(o => o.id === id))
  const o = (await on('GET', '')).json.orders.find(x => x.id === id)
  assert.ok(o.paid_pence > o.refunded_pence)
})
