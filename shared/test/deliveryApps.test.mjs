// Deliveroo and Just Eat orders from another tool (shared/deliveryApps.js):
// what counts, what isn't known, pence, moments, and a day's figures. Every
// number and name here is made up.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  moneyPence, momentOf, statusKind, refundCounts, orderFromPush, refundFromPush, dayFromPush, summariseDay,
  isValidTerm, termLabel, sumTerms, withoutPeople, invoiceFromPush, payoutState, reviewFromPush,
} from '../deliveryApps.js'

const now = new Date('2027-03-10T09:00:00Z')

test('money: whole pence by rounding, null when not shown, refused when it is no amount', () => {
  assert.equal(moneyPence(19.99), 1999)
  assert.equal(moneyPence(0.29 * 100 / 100), 29)
  assert.equal(moneyPence(1.15), 115)
  assert.equal(moneyPence(-3.5), -350)
  assert.equal(moneyPence('£1,204.50'), 120450)
  assert.equal(moneyPence(0), 0)
  assert.equal(moneyPence(null), null)
  for (const bad of ['abc', NaN, Infinity, {}, true, 5e9]) assert.equal(moneyPence(bad), undefined, String(bad))
})

test('a moment: the offset sent, or the venue\'s clock when there is none', () => {
  assert.equal(momentOf('2027-01-05T19:10:00+00:00').toISOString(), '2027-01-05T19:10:00.000Z')
  assert.equal(momentOf('2027-07-05T19:10:00+01:00').toISOString(), '2027-07-05T18:10:00.000Z')
  assert.equal(momentOf('2027-07-05T19:10:00').toISOString(), '2027-07-05T18:10:00.000Z', 'summer time in London')
  for (const bad of ['2027-01-05', '', null, '2027-02-31T10:00:00Z', '2027-01-05T27:00:00', 'yesterday']) assert.equal(momentOf(bad), null, String(bad))
})

test('a status: sales, what is left out, and one we don\'t know', () => {
  for (const s of ['Delivered', 'COMPLETED', 'Collected', 'In progress', 'Partially refunded']) assert.equal(statusKind(s), 'sale', s)
  assert.equal(statusKind('Cancelled by restaurant'), 'cancelled')
  assert.equal(statusKind('canceled'), 'cancelled')
  assert.equal(statusKind('Rejected'), 'rejected')
  assert.equal(statusKind('Not delivered'), 'rejected')
  assert.equal(statusKind('Refunded'), 'refunded')
  for (const s of ['On hold', 'Not collected', '', null]) assert.equal(statusKind(s), 'unknown', String(s))
  assert.equal(refundCounts({ status: 'Refunded' }), true)
  assert.equal(refundCounts({ status: 'Declined' }), false)
})

test('an order: parts kept as sent, and what is wrong with a bad one', () => {
  const { order } = orderFromPush({ order_number: 7001, placed_at: '2027-03-09T23:40:00Z', status: 'Delivered', subtotal: 20, delivery_fee: 1.5, discounts: -2, stampcards: -5, total: 19.5, items: [{ name: 'Soup', quantity: 2, price: 4.25 }, null] }, { now })
  assert.equal(order.order_number, '7001')
  assert.equal(order.placed_on, '2027-03-09')
  assert.deepEqual([order.subtotal_pence, order.delivery_fee_pence, order.service_fee_pence, order.discount_pence, order.stampcard_pence, order.total_pence], [2000, 150, null, -200, -500, 1950])
  assert.deepEqual(order.items, [{ name: 'Soup', qty: 2, category: null, price_pence: 425, total_pence: 850 }])
  assert.match(orderFromPush({ placed_at: '2027-03-09T12:00:00Z' }, { now }).problem, /order_number/)
  assert.match(orderFromPush({ order_number: '1', placed_at: 'noon' }, { now }).problem, /placed_at/)
  assert.match(orderFromPush({ order_number: '1', placed_at: '2027-04-09T12:00:00Z' }, { now }).problem, /future/)
  assert.match(orderFromPush({ order_number: '1', placed_at: '2027-03-09T12:00:00Z', total: 'free' }, { now }).problem, /total/)
  assert.equal(refundFromPush({ order_number: '1', date: '2027-03-09', partner_refund_value: 3 }, { now }).refund.refunded_on, '2027-03-09')
})

const ok = { status: 'ok', orders_given: true, refunds_given: true, gross_pence: 5000, net_pence: null }
const o = (status, x = {}) => ({ status, subtotal_pence: 1000, delivery_fee_pence: 200, total_pence: 1200, ...x })

test('a day: no report is not known, an empty report is nought', () => {
  const none = summariseDay('deliveroo')
  assert.equal(none.known, false)
  assert.ok(Object.values(none.figures).every(v => v === null))
  const signedOut = summariseDay('deliveroo', { reading: { status: 'signed_out', orders_given: false } })
  assert.equal(signedOut.figures.orders, null)
  const empty = summariseDay('deliveroo', { reading: { ...ok, gross_pence: 0 } })
  assert.equal(empty.figures.orders, 0)
  assert.equal(empty.figures.net, null, 'net was not shown')
  assert.equal(empty.figures.refunds, 0)
  assert.equal(summariseDay('just_eat', { reading: dayFromPush('just_eat', { status: 'ok', sales: { total_revenue: 12.3 } }) }).figures.orders, null, 'ok, but with no list of orders')
})

test('a day: only sales count, an unknown status shows, one without its amount leaves the figure unknown', () => {
  const d = summariseDay('just_eat', { reading: ok, orders: [o('Delivered', { discount_pence: -150, total_pence: 1050, stampcard_pence: -500 }), o('Delivered', { stampcard_pence: 0 }), o('Cancelled'), o('Refunded'), o('On hold')] })
  assert.deepEqual([d.orders, d.cancelled, d.refunded, d.unknown, d.listed], [2, 1, 1, 1, 5])
  assert.equal(d.figures.orders, 2250)
  assert.equal(d.figures.subtotal, 2000)
  assert.equal(d.figures.discounts, 150, 'an amount to subtract')
  assert.equal(d.figures.stampcards, 500)
  assert.equal(d.figures.service_fees, 0, 'a fee not shown, where the rest adds up to the total, is none')
  assert.equal(summariseDay('just_eat', { reading: ok, orders: [o('Delivered', { total_pence: 1300 })] }).figures.service_fees, null, 'the rest does not add up')
  assert.equal(summariseDay('just_eat', { reading: ok, orders: [o('Delivered')] }).figures.stampcards, null)
  assert.equal(summariseDay('just_eat', { orders: [o('Delivered')] }).figures.orders, null, 'with another day\'s report: only part of the day')
  assert.equal(summariseDay('just_eat', { reading: { ...ok, app_orders: 4 } }).figures.orders, null, 'an empty list beside a count of four')
  const gap = summariseDay('just_eat', { reading: ok, orders: [o('Delivered'), o('Delivered', { total_pence: null })] })
  assert.equal(gap.figures.orders, null)
  assert.equal(gap.no_amount, 1)
  assert.equal(summariseDay('just_eat', { reading: { ...ok, unread_orders: ['5'] }, orders: [o('Delivered')] }).figures.orders, null, 'one of its orders could not be read')
})

test('refunds: their own day, never one whose order is already left out', () => {
  const r = (x = {}) => ({ status: 'Refunded', refund_pence: 300, ...x })
  assert.equal(summariseDay('deliveroo', { reading: ok, refunds: [r(), r({ order_counts: false }), r({ status: 'Declined' })] }).figures.refunds, 300)
  assert.equal(summariseDay('deliveroo', { reading: ok, refunds: [r(), r({ refund_pence: null })] }).figures.refunds, null)
  assert.equal(summariseDay('deliveroo', { reading: { ...ok, refunds_given: false } }).figures.refunds, null, 'no list of refunds')
  assert.equal(summariseDay('deliveroo', { reading: { ...ok, unread_refunds: 1 }, refunds: [r()] }).figures.refunds, null)
})

test('terms: an app\'s own figures, and a sum that is not known when a part isn\'t', () => {
  assert.equal(isValidTerm({ sign: 1, kind: 'net', ref: 'deliveroo' }), true)
  assert.equal(isValidTerm({ sign: 1, kind: 'net', ref: 'just_eat' }), false)
  assert.equal(isValidTerm({ sign: 1, kind: 'constructor', ref: 'deliveroo' }), false)
  assert.equal(isValidTerm({ sign: 1, kind: 'orders', ref: 'toString' }), false)
  assert.equal(termLabel({ sign: 1, kind: 'gross', ref: 'just_eat' }), 'Just Eat: Total revenue')
  const day = { deliveroo: { figures: { orders: 1000, refunds: 200 } }, just_eat: { figures: { orders: null } } }
  assert.equal(sumTerms(day, [{ sign: 1, kind: 'orders', ref: 'deliveroo' }, { sign: -1, kind: 'refunds', ref: 'deliveroo' }]), 800)
  assert.equal(sumTerms(day, [{ sign: 1, kind: 'orders', ref: 'deliveroo' }, { sign: 1, kind: 'orders', ref: 'just_eat' }]), null)
})

test('people: names go, everything else stays, the block called customers too', () => {
  const clean = withoutPeople({ reviews: [{ reviewer: 'Zed', comment: 'Nice', rating: 4 }], sources: { just_eat: { customers: { new_pct: 5 }, orders: [{ customer_name: 'Zed', total: 3 }] } } })
  assert.deepEqual(clean, { reviews: [{ reviewer: null, comment: 'Nice', rating: 4 }], sources: { just_eat: { customers: { new_pct: 5 }, orders: [{ customer_name: null, total: 3 }] } } })
})

test('sales are the food after discounts, and a week sent at once is not a day', async () => {
  const { salesPence, otherDays, appTakes, asNamedOrder, serviceType } = await import('../deliveryApps.js')
  assert.equal(salesPence('deliveroo', { subtotal_pence: 1000 }), 1000)
  assert.equal(salesPence('just_eat', { subtotal_pence: 1000, discount_pence: -150, stampcard_pence: -500, delivery_fee_pence: 200, total_pence: 1050 }), 850, 'no fees, no StampCard')
  assert.equal(salesPence('just_eat', { total_pence: 900 }), null, 'a total with its fees in is not the food')
  const at = t => ({ placed_at: t })
  assert.equal(otherDays([at('2027-03-09T12:00:00Z'), at('2027-03-10T01:30:00Z')], '2027-03-09'), false, 'its own night')
  assert.equal(otherDays([at('2027-03-09T12:00:00Z'), at('2027-03-08T12:00:00Z')], '2027-03-09'), true)
  assert.deepEqual([appTakes({ rung_up_on_till: null }), appTakes(undefined), appTakes({ rung_up_on_till: false }), appTakes({ rung_up_on_till: true })], ['ask', 'ask', 'yes', 'no'])
  assert.equal(asNamedOrder('deliveroo', { subtotal_pence: null, items: [{ name: 'A', qty: 1, total_pence: 300 }, { name: 'B', qty: 1, total_pence: null }] }).subtotal_pence, 300)
  assert.deepEqual([serviceType('Collection'), serviceType('Delivery'), serviceType(null)], ['pickup', 'delivery', 'delivery'])
})

test('a payout against the bank, and when to look for it', () => {
  const i = { payout_pence: 5000, payout_on: '2026-03-05', in_bank_pence: null }
  assert.equal(payoutState(i, '2026-03-08').state, 'coming')
  assert.equal(payoutState(i, '2026-03-09').state, 'check')
  assert.equal(payoutState({ ...i, payout_on: null, period_end: '2026-03-01' }, '2026-03-11').state, 'coming')
  assert.deepEqual(payoutState({ ...i, in_bank_pence: 4900 }, '2026-03-09'), { state: 'short', diff_pence: 100 })
  assert.equal(payoutState({ ...i, in_bank_pence: 5100 }, '2026-03-09').state, 'over')
  assert.equal(payoutState({ ...i, payout_pence: 0 }, '2026-03-09').state, 'none')
  assert.equal(payoutState({ ...i, payout_pence: null }, '2026-03-09').state, 'unknown', 'not shown is never nought')
})

test('an invoice and a review as sent: what isn\'t shown is null', () => {
  const r = invoiceFromPush('deliveroo', { invoice_number: 'zq-1', period_start: '2026-02-30', payout: 12.345 })
  assert.deepEqual([r.invoice.period_start, r.invoice.payout_pence, r.invoice.sales_pence], [null, 1235, null])
  assert.equal(invoiceFromPush('deliveroo', undefined), null)
  assert.deepEqual([0, 6, null, '4', 4.6].map(rating => reviewFromPush({ source: 'deliveroo', rating, comment: 'zqx' }).review.rating), [null, null, null, 4, 5])
})
