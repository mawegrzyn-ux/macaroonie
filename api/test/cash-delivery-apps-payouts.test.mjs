// Deliveroo and Just Eat's reviews and weekly invoices out of the daily report
// (migration 452): reviews wait under To check and come once, whichever way in;
// a payout is noted against the bank; a report from before is read by the job.
// Every figure, name and word is made up.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { readWaitingExtras } from '../src/services/deliveryAppsSvc.js'

let ids, owner, operator, viewer, other, V, V2, D, key
const D1 = '2026-02-09', D7 = '2026-02-15'
const words = 'Zqx noodles came hot and quickly, thank you.'
const review = (x = {}) => ({ id: 'just_eat-1', source: 'just_eat', date: D1, rating: 4, reviewer: 'Zed', comment: words, tags: ['Zqx tag'], order_number: '990001', link: 'https://example.com/r', ...x })
const invoice = (x = {}) => ({ invoice_id: 'ZQ-1', period_start: D1, period_end: D1, orders: 1, total_sales: 100.1, commission: 20, toprank: null, vat: 4, invoice_total: 24, payout: 76.1, payout_date: D7, ...x })
async function send(x = {}, { at = '10:00', inv = invoice(), status = 200 } = {}) {
  const r = await (await getApp()).inject({
    method: 'POST', url: '/webhooks/delivery-apps', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
    payload: JSON.stringify({ report_date: D1, generated_at: `2026-02-10T${at}:00Z`, sources: { just_eat: {
      status: 'ok', orders: [{ order_number: '990001', placed_at: D1 + 'T18:00:00Z', status: 'Delivered', subtotal: 100, total: 100.1, items: [] }], latest_invoice: inv,
    } }, ...x }),
  })
  assert.equal(r.statusCode, status, r.body)
  return r.json()
}
const held = () => sql`SELECT * FROM reviews WHERE venue_id = ${V} ORDER BY created_at, id`
const list = async () => (await ok(owner.get(D + '/payouts'))).payouts

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); viewer = as(A.viewer, ids.a); other = as(B.owner, ids.b)
  V = (await ok(owner.post('/api/venues', { name: 'Apps', slug: 'apps-dp', timezone: 'Europe/London' }))).id
  V2 = (await ok(owner.post('/api/venues', { name: 'Second', slug: 'second-dp', timezone: 'Europe/London' }))).id
  D = `/api/delivery-apps/venues/${V}`
  key = (await ok(owner.post(D + '/key', {}))).key
})
after(closeApp)

test('reviews wait to be checked, and come once', async () => {
  const r = await send({ reviews: [review(), { ...review(), id: 'x', order_number: '990002', comment: null, rating: 5, link: 'javascript:alert(1)' }, { source: 'elsewhere', rating: 1 }] })
  assert.deepEqual([r.reviews, r.invoices], [2, 1])
  assert.ok(r.warnings.some(w => /1 of the reviews/.test(w)))
  const [a, b] = (await held()).sort((x, y) => (x.review_text ? -1 : 1))
  assert.deepEqual([a.platform, a.source, a.rating, a.is_approved, a.checked_at, a.review_text, a.raw_data.tags[0]], ['justeat', 'push', 4, false, null, words, 'Zqx tag'])
  assert.ok(b.checked_at, 'no words: nothing to check')
  assert.equal(b.raw_data.page_url, null, 'only a web address is a link')
  await send({ reviews: [review({ id: 'just_eat-2' })] }, { at: '11:00' })
  assert.equal((await held()).length, 2, 'another id of the tool\'s, the same order')
  // Words somebody put on the website never change under them.
  await ok(owner.patch('/api/reviews/' + a.id, { is_approved: true }))
  await send({ reviews: [review({ comment: 'Something else entirely, and rude.' })] }, { at: '11:05' })
  assert.equal((await held()).find(x => x.id === a.id).review_text, words)
  // Words that come later do come in, to be checked.
  await send({ reviews: [review({ order_number: '990002', comment: 'Zqx: now with some words in it.' })] }, { at: '11:10' })
  assert.deepEqual((await held()).filter(x => x.id === b.id).map(x => [x.review_text, x.checked_at]), [['Zqx: now with some words in it.', null]])
})

test('a review read off the site\'s page and one in the report are the same one, both ways round', async () => {
  const record = reviews => ok(owner.post('/api/reviews/record', { venue_id: V, platform: 'justeat', reviews }))
  const a = await record([{ author: 'Zed', rating: 4, text: '  ' + words.toUpperCase() }, { author: 'Yan', rating: 2, text: 'Zqx rice was cold when it came.' }])
  assert.deepEqual([a.added, a.already], [1, 1])
  assert.equal((await send({ reviews: [review({ order_number: '990003', comment: 'Zqx rice was  cold when it came.' })] }, { at: '11:20' })).reviews, 0)
})

test('the payout: seen, noted, short, put back, and never lost by a later report', async () => {
  const [p] = await list()
  assert.deepEqual([p.number, p.payout_pence, p.sales_pence, p.ads_pence, p.state], ['ZQ-1', 7610, 10010, null, 'check'])
  assert.deepEqual(p.held, { orders: 1, amount_pence: 10010 })
  const url = D + '/payouts/' + p.id
  assert.equal((await viewer.put(url, { in_bank: null })).status, 403)
  assert.equal((await other.put(url, { in_bank: null })).status, 404)
  assert.equal((await owner.put(`/api/delivery-apps/venues/${V2}/payouts/${p.id}`, { in_bank: null })).status, 404, 'another venue\'s')
  assert.equal((await owner.put(url, { in_bank: { amount: -1, date: D7 } })).status, 400)
  const short = (await ok(operator.put(url, { in_bank: { amount: 70.1, date: D7 } }))).payouts[0]
  assert.deepEqual([short.state, short.diff_pence, short.in_bank_on], ['short', 600, D7])
  await ok(operator.put(url, { in_bank: { amount: 76.1, date: D7 } }))
  // The same invoice comes every day until the next one; an older copy and a part not shown change nothing.
  await send({}, { at: '12:00', inv: invoice({ commission: null }) })
  await send({}, { at: '09:00', inv: invoice({ payout: 1 }) })
  const [now] = await list()
  assert.deepEqual([now.state, now.payout_pence, now.commission_pence], ['in', 7610, 2000])
  assert.equal((await ok(operator.put(url, { in_bank: null }))).payouts[0].state, 'check')
  assert.equal((await list()).length, 1)
  assert.ok((await send({}, { at: '12:10', inv: { payout: 3 } })).warnings.some(w => /no invoice number/.test(w)))
})

test('a report from before is read by the job, once, and a report whose orders can\'t be read keeps its reviews', async () => {
  await sql`DELETE FROM reviews WHERE venue_id = ${V}`; await sql`DELETE FROM delivery_app_invoices WHERE venue_id = ${V}`
  await sql`DELETE FROM delivery_app_pushes WHERE venue_id = ${V}`
  await send({ report_date: 'nonsense', reviews: [review()] }, { status: 422 })
  assert.equal((await held()).length, 1)
  await sql`DELETE FROM reviews WHERE venue_id = ${V}`; await sql`DELETE FROM delivery_app_invoices WHERE venue_id = ${V}`
  await sql`UPDATE delivery_app_pushes SET extras_read_at = NULL, received_at = now() - interval '1 hour' WHERE venue_id = ${V}`
  assert.equal((await readWaitingExtras()).reviews, 1)
  assert.equal((await readWaitingExtras()).read, 0)
  assert.deepEqual([(await held()).length, (await list()).length], [1, 1])
})

test('a number used again is another review; one deleted here stays away; stars alone come once', async () => {
  await sql`DELETE FROM reviews WHERE venue_id = ${V}`
  const day = '2026-02-08'
  const stars = id => ({ id, source: 'just_eat', date: day, rating: 5, comment: null })
  assert.equal((await send({ reviews: [review(), review({ date: day, comment: 'Zqx: a hair in the soup.', rating: 1 }), stars('a'), stars('b')] }, { at: '13:00' })).reviews, 4)
  assert.equal((await send({ reviews: [stars('c'), stars('d')] }, { at: '13:10' })).reviews, 0, 'the tool\'s ids moved')
  const bad = (await held()).find(r => r.rating === 1)
  await ok(owner.delete('/api/reviews/' + bad.id))
  assert.equal((await send({ reviews: [review({ date: day, comment: 'Zqx: a hair in the soup.', rating: 1 })] }, { at: '13:20' })).reviews, 0)
  // An answer read off the site's page later lands on the one that was sent.
  await ok(owner.post('/api/reviews/record', { venue_id: V, platform: 'justeat', reviews: [{ author: 'Zed', rating: 4, text: words, reply: 'Zqx thanks.' }] }))
  assert.equal((await held()).find(r => r.review_text === words).reply_text, 'Zqx thanks.')
})

test('the orders beside an invoice show only when the day really came in', async () => {
  assert.ok((await list())[0].held)
  await sql`DELETE FROM delivery_app_orders WHERE venue_id = ${V}`
  await sql`UPDATE delivery_app_days SET app_orders = 1 WHERE venue_id = ${V}`
  assert.equal((await list())[0].held, null)
})
