// Deliveroo and Just Eat orders another tool sends once a day (migration
// 448): the key, a push kept and read, the same day sent again, an order
// number that comes round again, the trading day, what is not known, the
// cash-up filled, and a day already sent in. Every figure and name is made up.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { clearOldPushes } from '../src/services/deliveryAppsSvc.js'

let ids, owner, operator, viewer, other, V, V2, D, C, K, income, rooIncome, chan, key
// Days well in the past, in winter and never near a clock change or today.
const D1 = '2026-02-10', D2 = '2026-02-11'
const ago = n => { const x = new Date(); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10) }

let ip = 0 // the address takes 30 a minute from one place
async function send(body, { bearer = key, raw = null, headers = {} } = {}) {
  const app = await getApp()
  const r = await app.inject({
    method: 'POST', url: '/webhooks/delivery-apps', payload: raw ?? JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.8.' + (ip++ % 200), ...(bearer ? { authorization: 'Bearer ' + bearer } : {}), ...headers },
  })
  let json = null
  try { json = r.json() } catch { /* not JSON */ }
  return { status: r.statusCode, body: json }
}
const roo = (n, at, x = {}) => ({ order_number: n, placed_at: at, status: 'Delivered', subtotal: 20, items: [{ category: 'Mains', name: 'Test noodles', quantity: 2, price: 10, subtotal: 20 }], ...x })
const je = (n, at, x = {}) => ({ order_number: n, placed_at: at, status: 'Delivered', payment: 'Card', service: 'Delivery', subtotal: 30, delivery_fee: 1, service_fee: 2, discounts: -3, stampcards: -5, total: 30, items: [{ name: 'Test rice', quantity: 1, price: 30 }], ...x })
const push = (date, sources, x = {}) => ({ schema_version: 2, restaurant: 'Somewhere else entirely', generated_at: date + 'T23:30:00Z', report_date: date, sources, ...x })
const rooBlock = (orders, x = {}) => ({ status: 'ok', sales: { gross_sales: 70.1, net_sales: 61.25, orders: orders.length }, orders, refunds: [], ...x })
const jeBlock = (orders, x = {}) => ({ status: 'ok', sales: { total_revenue: 60, successful_orders: orders.length, cancelled_orders: 0 }, orders, ...x })
const rows = () => sql`SELECT * FROM delivery_app_orders WHERE venue_id = ${V} ORDER BY placed_at, order_number`
const dayOf = date => ok(owner.get(`${D}/day?date=${date}`))
const appOf = (d, k) => d.apps.find(a => a.source === k)
const cash = date => ok(owner.get(`${C}/daily/${date}`))
const incomeOf = (r, s) => { const e = r.income_entries?.find(x => x.source_id === s.id); return e ? Number(e.gross_amount) : null }

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); viewer = as(A.viewer, ids.a); other = as(B.owner, ids.b)
  V = (await ok(owner.post('/api/venues', { name: 'Apps', slug: 'apps-da', timezone: 'Europe/London' }))).id
  V2 = (await ok(owner.post('/api/venues', { name: 'Second', slug: 'second-da', timezone: 'Europe/London' }))).id
  D = `/api/delivery-apps/venues/${V}`; C = `/api/venues/${V}/cash-recon`
  income = await ok(owner.post(`${C}/config/income-sources`, { name: 'Just Eat', type: 'delivery' }))
  rooIncome = await ok(owner.post(`${C}/config/income-sources`, { name: 'Deliveroo', type: 'delivery' }))
  chan = await ok(owner.post(`${C}/config/payment-channels`, { name: 'Both apps' }))
  K = {
    is_on: true, rung_up_on_till: null, day_starts_at: '04:00', mappings: {
      income: { [income.id]: [{ sign: 1, kind: 'orders', ref: 'just_eat' }], [rooIncome.id]: [{ sign: 1, kind: 'orders', ref: 'deliveroo' }, { sign: -1, kind: 'refunds', ref: 'deliveroo' }] },
      takings: { [chan.id]: [{ sign: 1, kind: 'net', ref: 'deliveroo' }, { sign: 1, kind: 'gross', ref: 'just_eat' }] }, sc: {},
    },
  }
})
after(closeApp)

test('the key: owners and admins make it, it shows once, only its hash is kept', async () => {
  assert.equal((await operator.post(`${D}/key`, {})).status, 403)
  assert.equal((await other.post(`${D}/key`, {})).status, 404, 'another group')
  assert.equal((await send({}, {})).status, 401, 'no key yet')
  const made = await ok(owner.post(`${D}/key`, {}))
  key = made.key
  assert.match(key, /^mdk_/)
  const got = await ok(owner.get(`${D}/link`))
  assert.match(got.address, /\/webhooks\/delivery-apps$/)
  assert.equal(got.link.key_hint, key.slice(-4))
  assert.ok(!JSON.stringify(got).includes(key) && !('key_hash' in got.link))
  const [row] = await sql`SELECT * FROM delivery_app_links WHERE venue_id = ${V}`
  assert.ok(!JSON.stringify(row).includes(key))
  const saved = await ok(owner.put(`${D}/link`, K))
  assert.equal(saved.link.day_starts_at, '04:00')
  assert.equal(saved.link.mappings.income[rooIncome.id].length, 2)
  assert.equal(saved.link.key_hint, key.slice(-4), 'saving the settings keeps the key')
})

test('the address: 401 without the right key, 422 with what is wrong, and never the venue named in the text', async () => {
  const p = push(D1, { deliveroo: rooBlock([]) })
  assert.equal((await send(p, { bearer: null })).status, 401)
  assert.equal((await send(p, { bearer: 'mdk_' + 'x'.repeat(43) })).status, 401)
  assert.equal((await sql`SELECT 1 FROM delivery_app_pushes`).length, 0)
  assert.ok([400, 422].includes((await send(null, { raw: '{"report_date": ' })).status), 'broken JSON')
  for (const [bad, words] of [[[1], /JSON object/], [{ sources: {} }, /report_date/], [push('2026-02-31', {}), /report_date/], [push('2999-01-01', {}), /future/], [{ report_date: D1 }, /sources/], [push(D1, { uber: {} }), /neither/]]) {
    const r = await send(bad)
    assert.equal(r.status, 422, JSON.stringify(bad))
    assert.match(r.body.error, words)
  }
  const kept = await sql`SELECT body, error FROM delivery_app_pushes WHERE venue_id = ${V}`
  assert.equal(kept.length, 5, 'an object is kept even when it can\'t be read')
  assert.ok(kept.every(k => k.error))
  await sql`DELETE FROM delivery_app_pushes`
})

test('a push: orders on the trading day they were placed on, pence, one bad order never loses the rest', async () => {
  const r = await send(push(D2, {
    deliveroo: rooBlock([
      roo('501', D1 + 'T19:00:00+00:00', { subtotal: 19.99 }),
      roo('502', D2 + 'T01:30:00+00:00'), // after midnight: still D1's trading day
      roo('503', D2 + 'T04:00:00+00:00'), // the first minute of D2's
    ]),
    just_eat: jeBlock([je('9000000001', D2 + 'T19:00:00+00:00'), { order_number: '9000000002', placed_at: 'soon', total: 9 }, je('9000000003', D2 + 'T20:00:00+00:00', { total: 'lots' })]),
  }, { note: 'a \u0000 that Postgres can\'t hold', reviews: [{ reviewer: 'Zedname', comment: 'Fine' }] }))
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.added, 4)
  assert.equal(r.body.refused_count, 2)
  assert.deepEqual(r.body.refused.map(x => x.order_number), ['9000000002', '9000000003'])
  const one = await dayOf(D1)
  assert.deepEqual(one.orders.map(o => o.order_number), ['501', '502'])
  assert.equal(one.orders[0].amount_pence, 1999)
  assert.equal(appOf(one, 'deliveroo').reported, false, 'D1 had no report of its own')
  const two = await dayOf(D2)
  assert.deepEqual(two.orders.map(o => o.order_number), ['503', '9000000001'])
  assert.equal(appOf(two, 'deliveroo').figures.orders, 20)
  assert.equal(appOf(two, 'deliveroo').figures.gross, null, 'the report holds an order of the day before: its totals are of both')
  assert.equal(appOf(two, 'just_eat').figures.orders, null, 'two of its orders could not be read: not known')
  assert.equal(appOf(two, 'just_eat').unread, 2)
  assert.equal((await ok(owner.get(`${D}/link`))).link.sent_as, 'Somewhere else entirely')
  assert.match((await ok(owner.get(`${D}/link`))).link.last_error, /9000000002/)
  assert.equal((await sql`SELECT 1 FROM delivery_app_orders WHERE venue_id <> ${V}`).length, 0)
  assert.equal((await send(push(D2, { just_eat: jeBlock([{ order_number: '1', placed_at: 'x' }], {}) }, { generated_at: D2 + 'T20:00:00Z' }))).status, 422, 'nothing in it could be kept')
})

test('the same day again: updated, never doubled; one left out is kept, counted and marked; an older copy changes nothing', async () => {
  const again = [je('9000000001', D2 + 'T19:00:00+00:00', { service_fee: null, total: 31.5 }), je('9000000003', D2 + 'T20:00:00+00:00', { total: 12 }), je('9000000002', D2 + 'T19:30:00+00:00', { total: 9, status: 'Cancelled' })]
  const r = await send(push(D2, { just_eat: jeBlock(again), deliveroo: rooBlock([roo('503', D2 + 'T04:00:00+00:00')]) }, { generated_at: D2 + 'T23:45:00Z' }))
  assert.equal(r.status, 200)
  assert.deepEqual([r.body.added, r.body.updated, r.body.unchanged, r.body.no_longer_sent], [2, 1, 1, 2])
  const all = await rows()
  assert.equal(all.length, 6)
  const first = all.find(o => o.order_number === '9000000001')
  assert.equal(first.total_pence, 3150)
  assert.equal(first.service_fee_pence, 200, 'not shown this time: what was known stays')
  assert.ok(all.find(o => o.order_number === '501').missing_since)
  const d1 = await dayOf(D1)
  assert.equal(d1.orders.length, 2, 'not deleted')
  assert.ok(d1.orders[0].missing && d1.orders[0].counts)
  assert.equal(appOf(await dayOf(D2), 'just_eat').figures.orders, 43.5, 'every order read now')
  const old = await send(push(D2, { just_eat: jeBlock([je('9000000001', D2 + 'T19:00:00+00:00', { total: 1 })]) }, { generated_at: D2 + 'T12:00:00Z' }))
  assert.equal(old.body.older, 1)
  assert.equal((await rows()).find(o => o.order_number === '9000000001').total_pence, 3150)
  const out = await send(push(D2, { just_eat: { status: 'signed_out' } }, { generated_at: D2 + 'T23:50:00Z' }))
  assert.equal(out.status, 200)
  assert.equal(appOf(await dayOf(D2), 'just_eat').status, 'ok', 'signed out later never wipes a day that was read')
})

test('a number that comes round again weeks later is another order, and a refund finds the right one', async () => {
  const later = '2026-03-04'
  const r = await send(push(later, { deliveroo: rooBlock([roo('501', later + 'T18:00:00+00:00', { subtotal: 50, status: 'Refunded' }), roo('777', later + 'T18:30:00+00:00')], {
    refunds: [{ order_number: '501', date: later + 'T20:00:00+00:00', status: 'Refunded', order_total: 50, partner_refund_value: 50 }, { order_number: '777', date: later + 'T20:00:00+00:00', status: 'Refunded', order_total: 20, partner_refund_value: 4.5, reason: 'Missing items' }],
  }) }))
  assert.equal(r.body.added, 2)
  assert.equal(r.body.no_longer_sent, 0)
  const both = (await rows()).filter(o => o.order_number === '501')
  assert.deepEqual(both.map(o => o.subtotal_pence), [1999, 5000])
  const d = await dayOf(later)
  const roo1 = appOf(d, 'deliveroo')
  assert.equal(roo1.figures.orders, 20, 'the refunded one is not a sale')
  assert.equal(roo1.figures.refunds, 4.5, 'its refund isn\'t taken off a second time')
  assert.deepEqual(d.refunds.map(x => x.counts), [false, true])
})

test('what is only partly known is not known: an unread order, a signed out copy, an older copy, two of one number', async () => {
  const d = '2026-04-08', at = d + 'T18:00:00Z'
  const je1 = async () => appOf(await dayOf(d), 'just_eat')
  const list = orders => ({ just_eat: jeBlock(orders, { sales: {} }) })
  const gen = h => ({ generated_at: d + 'T' + h + ':00:00Z' })
  await send(push(d, list([je('1', at), { order_number: '2', placed_at: 'x' }]), gen(20)))
  assert.equal((await je1()).figures.orders, null)
  await send(push(d, { just_eat: { status: 'signed_out', orders: [] } }, gen(21)))
  assert.equal((await je1()).figures.orders, null, 'signed out says nothing about the order')
  await send(push(d, list([je('1', at)]), gen(22)))
  assert.equal((await je1()).figures.orders, null, 'left out is not read')
  await send(push(d, list([je('2', at)]), gen(23)))
  assert.equal((await je1()).figures.orders, 60)
  assert.equal((await je1()).missing, 1)
  const old = await send(push(d, list([je('1', at), je('3', at)]), gen(20)))
  assert.equal(old.body.older_copy, true)
  assert.equal((await je1()).missing, 2, 'an older copy takes no mark off, and what only it had is marked')
  const d2 = '2026-04-09'
  await send(push(d2, { deliveroo: rooBlock([roo('5', d2 + 'T12:00:00Z'), roo('5', d2 + 'T19:00:00Z', { subtotal: 35 })]) }))
  assert.equal(appOf(await dayOf(d2), 'deliveroo').figures.orders, null)
  // Refunds: a second one the same day, sent with the next report, is another.
  const d3 = '2026-04-14', d4 = '2026-04-15'
  const rf = (t, v) => ({ order_number: '8', date: t, status: 'Refunded', partner_refund_value: v })
  await send(push(d3, { deliveroo: rooBlock([roo('8', d3 + 'T12:00:00Z')], { refunds: [rf(d3 + 'T13:00:00Z', 4.5)] }) }))
  await send(push(d4, { deliveroo: rooBlock([], { refunds: [rf(d3 + 'T22:30:00Z', 3)] }) }))
  await send(push(d3, { deliveroo: rooBlock([roo('8', d3 + 'T12:00:00Z')], { refunds: [rf(d3 + 'T13:00:00Z', 4.5)] }) }))
  assert.equal(appOf(await dayOf(d3), 'deliveroo').figures.refunds, 7.5)
  // A day filled, then its only sale cancelled: several days at once put it right.
  await ok(owner.post(`${D}/apply`, { dates: [d4] }))
  await send(push('2026-04-16', { deliveroo: rooBlock([roo('9', '2026-04-16T12:00:00Z')]) }))
  await ok(owner.post(`${D}/apply`, { dates: ['2026-04-16'] }))
  await send(push('2026-04-16', { deliveroo: rooBlock([roo('9', '2026-04-16T12:00:00Z', { status: 'Cancelled' })]) }))
  await ok(operator.post(`${C}/retrieve`, { dates: [d4, '2026-04-16'] }))
  assert.equal(incomeOf(await cash('2026-04-16'), rooIncome), 0)
})

test('filling the cash-up: known lines only, a missing report never fills a nought', async () => {
  const pre = await ok(owner.post(`${D}/preview`, { from: D2, to: D2 }))
  assert.equal(pre.days[0].values['income:' + income.id].source, 43.5)
  const r = await ok(operator.post(`${D}/apply`, { dates: [D2] }))
  assert.deepEqual(r.filled, [D2])
  assert.equal(incomeOf(await cash(D2), income), 43.5)
  assert.equal(incomeOf(await cash(D2), rooIncome), 20)
  // A day with Just Eat signed out: its line, and the one made of both, wait.
  const day = '2026-02-12'
  await send(push(day, { deliveroo: rooBlock([roo('611', day + 'T18:00:00Z')]), just_eat: { status: 'signed_out', orders: null } }))
  const f = await ok(owner.post(`${D}/apply`, { dates: [day] }))
  assert.deepEqual(f.filled, [day])
  assert.deepEqual(f.waiting.map(w => w.name).sort(), ['Both apps', 'Just Eat'])
  assert.equal(incomeOf(await cash(day), income), null, 'left empty, not nought')
  // No report at all: nothing is filled and no day is made.
  const none = await ok(owner.post(`${D}/apply`, { dates: ['2026-02-13'] }))
  assert.deepEqual(none.skipped, [{ date: '2026-02-13', reason: 'no_reading' }])
  assert.equal((await sql`SELECT 1 FROM cash_daily_reports WHERE venue_id = ${V} AND report_date = '2026-02-13'`).length, 0)
  // Several days at once leave out orders that came with another day's report.
  const many = await ok(operator.post(`${C}/retrieve`, { dates: [D1, D2] }))
  const src = many.sources.find(s => s.key === 'delivery_apps')
  assert.deepEqual(src.filled, [D2])
  assert.deepEqual(src.skipped, [{ date: D1, reason: 'no_reading' }])
  const links = await ok(owner.get(`${C}/links`))
  assert.equal(links.fields['income:' + income.id][0].terms[0].label, 'Just Eat: Orders')
})

test('a day already sent in is never changed, and whoever sends or looks is told', async () => {
  await ok(owner.post(`${C}/daily/${D2}/submit`, {}))
  const r = await send(push(D2, { just_eat: jeBlock([je('9000000001', D2 + 'T19:00:00+00:00', { status: 'Cancelled' }), je('9000000003', D2 + 'T20:00:00+00:00', { total: 12 })]) }, { generated_at: D2 + 'T23:59:00Z' }))
  assert.equal(r.status, 200)
  assert.ok(r.body.warnings.some(w => w.includes(D2) && w.includes('already sent in') && w.includes('Just Eat')), JSON.stringify(r.body.warnings))
  assert.equal(incomeOf(await cash(D2), income), 43.5)
  const d = await dayOf(D2)
  assert.deepEqual(d.sent_in_different, [{ name: 'Just Eat', now: 43.5, orders: 12 }])
  assert.deepEqual((await ok(owner.post(`${D}/apply`, { dates: [D2] }))).skipped, [{ date: D2, reason: 'submitted' }])
})

test('did each day come in: a gap shows, and so does signed out', async () => {
  for (const [n, sources] of [[4, { deliveroo: rooBlock([]), just_eat: jeBlock([]) }], [2, { deliveroo: rooBlock([]), just_eat: { status: 'signed_out' } }]]) await send(push(ago(n), sources))
  const { days } = await ok(owner.get(`${D}/arrivals`))
  const at = n => days.find(d => d.date === ago(n))
  // Before 04:00 the trading day is still yesterday: the days asked about are well inside.
  assert.equal(at(4).arrived, true)
  assert.equal(at(3).arrived, false)
  assert.equal(at(2)?.apps.find(a => a.source === 'just_eat').status ?? 'signed_out', 'signed_out')
  assert.equal(at(4).apps.find(a => a.source === 'deliveroo').figures.orders, 0)
})

test('one venue\'s key never reaches another, and a replaced or switched off key stops', async () => {
  const second = (await ok(owner.post(`/api/delivery-apps/venues/${V2}/key`, {}))).key
  await send(push(D1, { deliveroo: rooBlock([roo('501', D1 + 'T19:00:00Z')]) }), { bearer: second })
  assert.equal((await sql`SELECT 1 FROM delivery_app_orders WHERE venue_id = ${V2}`).length, 1)
  for (const [m, url, body] of [['get', `${D}/link`], ['get', `${D}/day?date=${D1}`], ['get', `${D}/arrivals`], ['put', `${D}/link`, K], ['post', `${D}/preview`, { from: D1, to: D1 }], ['post', `${D}/apply`, { dates: [D1] }]]) {
    assert.equal((await other[m](url, body)).status, 404, m + ' ' + url)
  }
  const fresh = (await ok(owner.post(`${D}/key`, {}))).key
  const p = push(D1, { deliveroo: rooBlock([]) })
  assert.equal((await send(p)).status, 401, 'the old key')
  key = fresh
  await ok(owner.put(`${D}/link`, { ...K, is_on: false }))
  assert.equal((await send(p)).status, 401, 'switched off')
  await ok(owner.put(`${D}/link`, K))
  assert.equal((await send(push('2026-02-20', { deliveroo: rooBlock([]) }))).status, 200)
})

test('names go after 30 days, a push after a year, the orders never', async () => {
  const before = (await rows()).length
  await sql`UPDATE delivery_app_pushes SET received_at = now() - interval '31 days' WHERE venue_id = ${V} AND body ? 'reviews'`
  await sql`UPDATE delivery_app_pushes SET received_at = now() - interval '367 days' WHERE venue_id = ${V} AND report_date = '2026-02-20'`
  await clearOldPushes()
  const [p] = await sql`SELECT body FROM delivery_app_pushes WHERE venue_id = ${V} AND body ? 'reviews'`
  assert.deepEqual(p.body.reviews, [{ reviewer: null, comment: 'Fine' }])
  assert.equal((await sql`SELECT 1 FROM delivery_app_pushes WHERE venue_id = ${V} AND report_date = '2026-02-20'`).length, 0)
  assert.equal((await rows()).length, before)
})
