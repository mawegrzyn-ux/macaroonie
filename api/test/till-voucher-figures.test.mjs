// Gift vouchers in the till's day figures, the Z and Cash Recon (gift vouchers
// step R1; docs/VOUCHERS.md 7): section 7's three examples through the till's
// own events (POST /pos-api/events), each a trading day closed with its Z and
// filled into Cash Recon (POST /api/pos/venues/:id/days/:id/fill-recon), the
// day then read through the week route the Cash Recon page reads:
//   a voucher sold for 50.00 cash: 50.00 of other money in (a counted, not
//     sales source mapped to money_vouchers_sold), 50.00 cash taken, balanced;
//   a meal paid by gift voucher: income from the food, takings on a channel
//     that isn't cash (mapped to gift_voucher), balanced;
//   an item voucher on its dish: the dish at nothing, no takings, balanced,
//     with Item vouchers redeemed and what the voucher was sold for.
// Then a dish voucher sold at the till (item_vouchers_sold: income on the
// food source, as the dish it covers is sold at nothing), a voucher sale
// refunded on a later day (money_vouchers_sold nets it out and -refunds
// leaves it to it), a voucher sold on a check opened again after its day's Z
// (on the day it was sold), the Cash Recon links naming the new terms, and
// CHECK_BREAKDOWNS_V raised: a check stored before is written again by the
// start-up backfill.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { backfillCheckProjections } from '../src/services/posSvc.js'
import { CHECK_BREAKDOWNS_V } from '../../shared/pos/reports.js'
import { ulid } from '../../shared/pos/ids.js'

let ids, mine, owner, V, C, money, item, eatIn, dish, staffId, till
let food, vouchersSold, cashCh, cardCh, giftCh
let soldVoucherId, soldCheckId, itemCheckId

async function call(d, method, url, body) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: {
      authorization: `Device ${d.device_id}.${d.secret}`, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json }
}
/** Events from the till, as it sends them ([type, payload, check_id or null]): the results, all ok. */
async function tillDoes(events) {
  const res = await call(till, 'POST', '/pos-api/events', { events: events.map(([type, payload, checkId]) => ({
    id: ulid(), type, payload, ...(checkId ? { check_id: checkId } : {}), staff_id: staffId, client_at: new Date().toISOString(),
  })) })
  assert.equal(res.status, 200, JSON.stringify(res.json))
  assert.ok(res.json.results.every(x => x.ok), JSON.stringify(res.json.results))
  return res.json.results
}
const checkRow = id => sql`SELECT * FROM pos_checks WHERE id = ${id}`.then(r => r[0])
/** The settle the events route starts after a batch (fire and forget) has run. */
async function routeSettled(checkId) {
  for (let i = 0; i < 200; i++) {
    const r = await checkRow(checkId)
    if (r && r.voucher_settled_key === r.status + ':' + r.last_seq) return r
    await new Promise(res => setTimeout(res, 50))
  }
  assert.fail('the settle after the events never ran for ' + checkId)
}
const line = (price, qty = 1) => ({ id: ulid(), item_id: dish.id, section_id: dish.section_id, name: 'Dish', qty, unit_price: price, modifiers: [], vat_rate: 20 })
const mondayOf = date => {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}
/**
 * Close the trading day a check is on with its Z, fill it into Cash Recon,
 * and read it back: { figures (the Z's), fill (pounds by field), recon (the week's day) }.
 */
async function closeAndFill(checkId) {
  const [{ day_id: dayId }] = await sql`SELECT day_id FROM pos_checks WHERE id = ${checkId}`
  return closeDayAndFill(dayId)
}
async function closeDayAndFill(dayId) {
  await tillDoes([['day.closed', { declared_cash: 0 }, null]])
  const [day] = await sql`SELECT business_date::text AS date, figures, closed_at FROM pos_days WHERE id = ${dayId}`
  assert.ok(day.closed_at, 'the day is closed')
  const filled = await ok(owner.post(`/api/pos/venues/${V}/days/${dayId}/fill-recon`, {}))
  assert.equal(filled.filled, true, JSON.stringify(filled))
  const fill = Object.fromEntries(filled.fields.map(f => [f.id, f.amount]))
  const week = await ok(owner.get(`${C}/week/${mondayOf(day.date)}`))
  return { figures: day.figures, fill, recon: week.days.find(d => d.date === day.date) }
}

before(async () => {
  ids = await resetAndSeed()
  mine = await fillTenant(A.owner, ids.a)
  assert.deepEqual(mine.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = mine.ids.venue
  C = `/api/venues/${V}/cash-recon`
  const designs = await ok(owner.get('/api/vouchers/designs'))
  money = designs.find(d => d.kind === 'money' && d.status === 'on_sale')
  item = designs.find(d => d.kind === 'item' && d.status === 'on_sale')
  eatIn = (await ok(owner.get('/api/tax-rates'))).order_types.find(t => t.name === 'Eat in')
  ;[dish] = await sql`SELECT id, section_id FROM menu_items WHERE id = ${item.product.item.item_ids[0]}`
  staffId = mine.ids.staff
  const role = await ok(owner.post('/api/pos/roles', { name: 'Voucher closer', permissions: { refund: true, void: true, comp: true, reopen: true, close_day: true } }))
  await ok(owner.put(`/api/pos/venues/${V}/staff/${staffId}/pos`, { pos_role_id: role.id, pin: '6148' }))
  till = await linkDevice(owner, V, { kind: 'terminal', name: 'Figures till' })

  // Cash Recon as Help sets it up: food (and dish vouchers sold) as sales;
  // money vouchers sold counted but not sales (C1); gift vouchers taken on a
  // channel that isn't cash.
  food = await ok(owner.post(`${C}/config/income-sources`, { name: 'R1 Food', type: 'pos' }))
  vouchersSold = await ok(owner.post(`${C}/config/income-sources`, { name: 'R1 Vouchers sold', counts_as_sales: false }))
  cashCh = await ok(owner.post(`${C}/config/payment-channels`, { name: 'R1 Cash', type: 'cash' }))
  cardCh = await ok(owner.post(`${C}/config/payment-channels`, { name: 'R1 Card', type: 'card', counts_as_cash: false }))
  giftCh = await ok(owner.post(`${C}/config/payment-channels`, { name: 'R1 Gift vouchers', type: 'voucher', counts_as_cash: false }))
  await ok(owner.patch(`/api/pos/venues/${V}/settings`, {
    recon_map: {
      income: { [food.id]: ['all', '-refunds', 'item_vouchers_sold'], [vouchersSold.id]: ['money_vouchers_sold'] },
      takings: { [cashCh.id]: ['cash'], [cardCh.id]: ['card_external'], [giftCh.id]: ['gift_voucher'] },
      sc: {},
    },
    recon_auto_fill: false,
  }), 'recon map')
})
after(async () => { await closeApp() })

test('a voucher sold for 50.00 cash: 50.00 of other money in, 50.00 cash taken, the day balances', async () => {
  const checkId = ulid()
  const s = await ok(call(till, 'POST', '/pos-api/vouchers/issues', {
    form: 'digital', design_id: money.id, amount: 5000, check_id: checkId, staff_id: staffId, buyer: { email: 'pat@example.test' },
  }))
  await tillDoes([
    ['check.opened', { mode: 'counter' }, checkId],
    ['voucher.added', { voucher: {
      id: s.issue_id, voucher_id: s.voucher_id, design_id: s.design_id, kind: s.kind, form: s.form, amount: s.amount,
      vat_rate: s.vat_rate, name: s.name, for: s.for, hint: s.hint, voucher_no: s.voucher_no,
    } }, checkId],
    ['payment.added', { payment: { id: ulid(), tender: 'cash', amount: 5000 } }, checkId],
    ['check.closed', {}, checkId],
  ])
  await routeSettled(checkId)
  soldVoucherId = s.voucher_id
  soldCheckId = checkId

  const { figures: f, fill, recon } = await closeAndFill(checkId)
  assert.deepEqual(f.vouchers.sold, { count: 1, amount: 5000, by_kind: { money: { count: 1, amount: 5000 }, item: { count: 0, gross: 0, net: 0, vat: 0 } } })
  assert.deepEqual([f.sales.total, f.takings, f.takings_money, f.cash_expected], [0, 5000, 5000, 5000])
  assert.deepEqual(f.vat, [], 'a money voucher carries no VAT')
  assert.deepEqual(fill, { [food.id]: 0, [vouchersSold.id]: 50, [cashCh.id]: 50, [cardCh.id]: 0, [giftCh.id]: 0 })
  assert.deepEqual([recon.total_income, recon.total_other_in, recon.total_takings, recon.variance], [0, 50, 50, 0])
})

test('a meal paid by gift voucher: income from the food, takings on the voucher channel, the day balances', async () => {
  // Sold in the office: never in a till day.
  const out = await ok(owner.post('/api/vouchers/issue', { design_id: money.id, amount_pence: 5000, count: 1, paid_by: 'cash' }))
  const code = out.vouchers[0].code
  const checkId = ulid()
  await tillDoes([['check.opened', { mode: 'counter' }, checkId], ['line.added', { line: line(3000) }, checkId]])
  const h = await call(till, 'POST', '/pos-api/vouchers/holds', { code, check_id: checkId, payment_id: ulid(), amount: 3000 })
  assert.equal(h.status, 201, JSON.stringify(h.json))
  await tillDoes([
    ['payment.added', { payment: { id: h.json.hold.payment_id, tender: 'gift_voucher', amount: 3000, voucher_hold_id: h.json.hold.id } }, checkId],
    ['check.closed', {}, checkId],
  ])
  await routeSettled(checkId)

  const { figures: f, fill, recon } = await closeAndFill(checkId)
  assert.equal(f.sales.total, 3000)
  assert.deepEqual(f.vouchers.redeemed, { count: 1, amount: 3000, refunds: 0 })
  assert.equal(f.vouchers.sold.count, 0, 'the office sale is not the till\'s')
  assert.equal(f.tenders.find(t => t.tender === 'gift_voucher').amount, 3000)
  assert.deepEqual([f.takings, f.takings_money, f.cash_expected], [3000, 0, 0])
  assert.deepEqual(fill, { [food.id]: 30, [vouchersSold.id]: 0, [cashCh.id]: 0, [cardCh.id]: 0, [giftCh.id]: 30 })
  assert.deepEqual([recon.total_income, recon.total_other_in, recon.total_takings, recon.variance], [30, 0, 30, 0])
})

test('an item voucher on its dish: the dish at nothing, no takings, the day balances; what it was sold for on the Z', async () => {
  const out = await ok(owner.post('/api/vouchers/issue', { design_id: item.id, count: 1, paid_by: 'cash' }))
  const [voucher] = await sql`SELECT face_value_pence FROM vouchers WHERE id = ${out.vouchers[0].id}`
  const checkId = ulid()
  const l1 = line(1250)
  await tillDoes([['check.opened', { mode: 'counter', order_type_id: eatIn.id }, checkId], ['line.added', { line: l1 }, checkId]])
  const h = await call(till, 'POST', '/pos-api/vouchers/holds', {
    code: out.vouchers[0].code, check_id: checkId, line_ids: [l1.id], amount: 1250,
    check: { order_type_id: eatIn.id, lines: [{ id: l1.id, item_id: dish.id, section_id: dish.section_id, qty: 1, unit_price: 1250 }] },
  })
  assert.equal(h.status, 201, JSON.stringify(h.json))
  await tillDoes([
    ['discount.applied', { discount: { id: ulid(), scope: 'line', type: 'amount', value: 1250, line_ids: [l1.id], name: 'Gift voucher', voucher_hold_id: h.json.hold.id } }, checkId],
    ['check.closed', {}, checkId],
  ])
  await routeSettled(checkId)
  itemCheckId = checkId
  const row = await checkRow(checkId)
  assert.equal(row.state.discounts[0].face, voucher.face_value_pence, 'the server stamps what it was sold for')

  const { figures: f, fill, recon } = await closeAndFill(checkId)
  assert.deepEqual(f.vouchers.items_redeemed, { count: 1, cover: 1250, face: voucher.face_value_pence })
  assert.deepEqual([f.sales.gross, f.sales.discounts, f.sales.total], [0, 0, 0])
  assert.deepEqual(f.discounts, [], 'not a discount')
  assert.deepEqual(f.items.map(i => [i.qty, i.net]), [[1, 0]], 'the dish counts, at nothing')
  assert.equal(f.vat.reduce((s, v) => s + v.vat, 0), 0, 'no VAT when spent')
  assert.deepEqual([f.takings, f.counts.closed], [0, 1])
  assert.deepEqual(fill, { [food.id]: 0, [vouchersSold.id]: 0, [cashCh.id]: 0, [cardCh.id]: 0, [giftCh.id]: 0 })
  assert.deepEqual([recon.total_income, recon.total_other_in, recon.total_takings, recon.variance], [0, 0, 0, 0])
})

test('a dish voucher sold at the till for cash: its money is income on the day it is sold (its VAT is on that Z), never other money in', async () => {
  const checkId = ulid()
  const s = await ok(call(till, 'POST', '/pos-api/vouchers/issues', {
    form: 'digital', design_id: item.id, check_id: checkId, staff_id: staffId, buyer: { email: 'kim@example.test' },
  }))
  assert.equal(s.kind, 'item')
  await tillDoes([
    ['check.opened', { mode: 'counter' }, checkId],
    ['voucher.added', { voucher: {
      id: s.issue_id, voucher_id: s.voucher_id, design_id: s.design_id, kind: s.kind, form: s.form, amount: s.amount,
      vat_rate: s.vat_rate, name: s.name, for: s.for, hint: s.hint, voucher_no: s.voucher_no,
    } }, checkId],
    ['payment.added', { payment: { id: ulid(), tender: 'cash', amount: s.amount } }, checkId],
    ['check.closed', {}, checkId],
  ])
  await routeSettled(checkId)

  const { figures: f, fill, recon } = await closeAndFill(checkId)
  assert.deepEqual([f.vouchers.sold.by_kind.item.count, f.vouchers.sold.by_kind.item.gross], [1, s.amount])
  assert.ok(f.vat.some(v => v.item_vouchers && v.gross === s.amount), 'its VAT on the Z of the day it is sold')
  assert.equal(f.sales.total, 0, 'not a sale on the Z')
  assert.deepEqual([f.counts.closed, f.vouchers.checks], [0, 1], 'a counter sale of a voucher alone is not one of the day\'s checks')
  const pounds = s.amount / 100
  assert.deepEqual(fill, { [food.id]: pounds, [vouchersSold.id]: 0, [cashCh.id]: pounds, [cardCh.id]: 0, [giftCh.id]: 0 })
  assert.deepEqual([recon.total_income, recon.total_other_in, recon.total_takings, recon.variance], [pounds, 0, pounds, 0])
})

test('a voucher sale refunded on a later day: vouchers sold less refunded, not taken off the food', async () => {
  const before = (await sql`SELECT id FROM pos_days WHERE venue_id = ${V}`).map(r => r.id)
  await tillDoes([['refund.added', { refund: { id: ulid(), tender: 'cash', amount: 5000, voucher_ids: [soldVoucherId], reason: 'Not wanted' } }, soldCheckId]])
  await routeSettled(soldCheckId)
  const [day] = await sql`SELECT id FROM pos_days WHERE venue_id = ${V} AND closed_at IS NULL AND NOT (id = ANY(${before}::uuid[]))`
  assert.ok(day, 'the refund opened a new day')
  const { figures: f, fill, recon } = await closeDayAndFill(day.id)
  assert.deepEqual([f.vouchers.refunded.count, f.vouchers.refunded.amount, f.vouchers.sold.count], [1, 5000, 0])
  assert.deepEqual([f.refunds.amount, f.takings, f.cash_expected], [5000, -5000, -5000])
  assert.deepEqual(fill, { [food.id]: 0, [vouchersSold.id]: -50, [cashCh.id]: -50, [cardCh.id]: 0, [giftCh.id]: 0 })
  assert.deepEqual([recon.total_income, recon.total_other_in, recon.total_takings, recon.variance], [0, -50, -50, 0])
})

test('a voucher sold on a check opened again after its day\'s Z, with nothing paid that day: on that day\'s Z and in its Cash Recon', async () => {
  // Day one: a meal paid in cash, closed, and the day's Z taken.
  const checkId = ulid()
  const kept = line(3000)
  const comped = line(2000)
  await tillDoes([
    ['check.opened', { mode: 'counter' }, checkId],
    ['line.added', { line: kept }, checkId], ['line.added', { line: comped }, checkId],
    ['payment.added', { payment: { id: ulid(), tender: 'cash', amount: 5000 } }, checkId],
    ['check.closed', {}, checkId],
  ])
  const [{ day_id: dayOne }] = await sql`SELECT day_id FROM pos_checks WHERE id = ${checkId}`
  const first = await closeAndFill(checkId)
  assert.equal(first.figures.vouchers.sold.count, 0)

  // The next day: opened again, a dish comped, and a 20.00 voucher sold for
  // what that left paid, so it closes with nothing new to pay that day.
  const before = (await sql`SELECT id FROM pos_days WHERE venue_id = ${V}`).map(r => r.id)
  await tillDoes([
    ['check.reopened', { reason: 'Voucher for the guest' }, checkId],
    ['discount.applied', { discount: { id: ulid(), scope: 'line', comp: true, line_ids: [comped.id], name: 'Comp', reason: 'Cold' } }, checkId],
  ])
  const s = await ok(call(till, 'POST', '/pos-api/vouchers/issues', {
    form: 'digital', design_id: money.id, amount: 2000, check_id: checkId, staff_id: staffId, buyer: { email: 'sam@example.test' },
  }))
  await tillDoes([
    ['voucher.added', { voucher: {
      id: s.issue_id, voucher_id: s.voucher_id, design_id: s.design_id, kind: s.kind, form: s.form, amount: s.amount,
      vat_rate: s.vat_rate, name: s.name, for: s.for, hint: s.hint, voucher_no: s.voucher_no,
    } }, checkId],
    ['check.closed', {}, checkId],
  ])
  await routeSettled(checkId)
  const [day] = await sql`SELECT id FROM pos_days WHERE venue_id = ${V} AND closed_at IS NULL AND NOT (id = ANY(${before}::uuid[]))`
  assert.ok(day, 'opening it again started a new day')
  const row = await checkRow(checkId)
  assert.equal(row.day_id, dayOne, 'the check stays on the day it was opened')
  assert.deepEqual([row.state.vouchers[0].day_id, row.state.vouchers[0].locked], [day.id, true])
  assert.equal((await sql`SELECT count(*)::int AS n FROM pos_payments WHERE check_id = ${checkId} AND day_id = ${day.id}`)[0].n, 0, 'nothing paid that day')

  const { figures: f, fill } = await closeDayAndFill(day.id)
  assert.deepEqual([f.vouchers.sold.count, f.vouchers.sold.amount], [1, 2000], 'the voucher is sold on the day it was added')
  assert.equal(fill[vouchersSold.id], 20)
})

test('Cash Recon links name the new terms: Vouchers sold, Gift voucher', async () => {
  const links = await ok(owner.get(`${C}/links`))
  const pos = key => links.fields[key].find(e => e.source === 'pos').terms
  assert.deepEqual(pos('income:' + vouchersSold.id), [{ label: 'Money vouchers sold', sign: 1 }])
  assert.deepEqual(pos('income:' + food.id).map(t => t.label), ['All sales', 'Refunds', 'Item vouchers sold'])
  assert.deepEqual(pos('takings:' + giftCh.id), [{ label: 'Gift voucher', sign: 1 }])
})

test('CHECK_BREAKDOWNS_V raised: a check stored before is written again at start-up, its voucher kept apart', async () => {
  assert.equal(CHECK_BREAKDOWNS_V, 2)
  const [ix] = await sql`SELECT indexdef FROM pg_indexes WHERE indexname = 'pos_checks_unprojected'`
  assert.match(ix.indexdef, /proj_v < 2/, 'the backfill\'s index follows the version (migration 365)')
  // As stored before R1: version 1, and the voucher a plain discount.
  await sql`UPDATE pos_checks SET proj_v = 1 WHERE id = ${itemCheckId}`
  await sql`UPDATE pos_check_discounts SET kind = 'discount' WHERE check_id = ${itemCheckId}`
  assert.ok(await backfillCheckProjections({ info() {}, warn() {} }) >= 1)
  const [d] = await sql`SELECT kind, amount FROM pos_check_discounts WHERE check_id = ${itemCheckId}`
  assert.deepEqual([d.kind, d.amount], ['voucher', 1250])
  assert.equal((await checkRow(itemCheckId)).proj_v, 2)
  assert.equal(await backfillCheckProjections({ info() {}, warn() {} }), 0, 'nothing left')
})
