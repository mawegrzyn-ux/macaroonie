// The office's Online orders and Promotions pages, redrawn (Counter step 7).
//   1  the board: how far off an order is, the hours, the day (orderWords.js)
//   2  money: what is still due, a refund as it is typed
//   3  promotions: a schedule, an offer, whether it is on (promotionWords.js)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as orders from '../../admin/src/components/orders/orderWords.js'
import * as promos from '../../admin/src/components/orders/promotionWords.js'

const now = Date.parse('2026-12-21T18:00:00Z')
const due = (mins, status = 'accepted') => ({ status, promised_at: new Date(now + mins * 60000).toISOString() })

test('1: an order is late only while it is still to be made', () => {
  assert.deepEqual(orders.dueWords(due(12), now), { text: 'in 12 minutes', late: false })
  assert.deepEqual(orders.dueWords(due(0.4), now), { text: 'in 1 minute', late: false })
  assert.deepEqual(orders.dueWords(due(150), now), { text: 'in 2 hours 30 minutes', late: false })
  assert.deepEqual(orders.dueWords(due(-0.5), now), { text: 'now', late: false })
  assert.deepEqual(orders.dueWords(due(-4), now), { text: '4 minutes late', late: true })
  assert.deepEqual(orders.dueWords(due(-4, 'ready'), now), { text: '4 minutes ago', late: false })
  assert.equal(orders.dueWords(due(-4, 'completed'), now), null)
})

test('1: the hours say when guests can collect, never that ordering is shut before then', () => {
  const windows = [{ open: '11:00', close: '15:00' }, { open: '17:00', close: '22:00' }]
  const at = t => orders.hoursWords({ now: t, windows })
  assert.equal(at('09:00'), 'Collections start at 11:00.')
  assert.equal(at('12:00'), 'Ordering is open until 15:00.')
  assert.equal(at('16:00'), 'Collections start again at 17:00.')
  assert.equal(at('23:00'), 'Collections have finished for today.')
  assert.equal(orders.hoursWords({ now: '12:00', windows: [] }), 'No online ordering today.')
})

test('1: the board says new ones first, and what is late', () => {
  const board = (list, o = {}) => ({ date: '2026-12-21', orders: list, ordering: { is_enabled: true, is_paused: false, hours_today: { now: '18:00', windows: [{ open: '17:00', close: '22:00' }] } }, ...o })
  const say = (b, fresh) => orders.boardSentence(b, '2026-12-21', now, fresh)
  assert.equal(say(board([{ ...due(20, 'placed') }, { ...due(-4) }, { ...due(5, 'preparing') }, { ...due(-1, 'ready') }])), '1 new order to accept. 2 being made, 1 late. 1 ready to collect.')
  assert.equal(say(board([])), 'No orders waiting. Ordering is open until 22:00.')
  assert.equal(say(board([], { ordering: { is_enabled: true, is_paused: true } })), 'Ordering is paused. No orders waiting.')
  assert.equal(say(board([{ status: 'completed', total_pence: 3240 }, { status: 'rejected', total_pence: 900 }], { date: '2026-12-20' }), 2), '2 new orders to accept today. Sunday 20 December: 1 order, £32.40.')
})

test('1: a delivery is sent out, not collected, and orders for later days are said', () => {
  const home = { fulfilment: 'delivery' }
  assert.equal(orders.statusOf({ ...home, status: 'completed' }).label, 'Sent out')
  assert.equal(orders.statusOf({ order_type: 'delivery', status: 'completed' }).label, 'Sent out', "GloriaFood's")
  assert.equal(orders.statusOf({ fulfilment: 'collection', status: 'completed' }).label, 'Collected')
  assert.equal(orders.methodWords('pay_at_venue', true), 'Pay the driver')
  assert.equal(orders.laterWords({ date: '2026-12-31', orders: 4, fresh: 2 }), '4 orders for Thursday 31 December, 2 to accept')
  const board = {
    date: '2026-12-21', ordering: { is_enabled: true, is_paused: false }, later: [{ date: '2026-12-31', orders: 4, fresh: 2 }],
    orders: [{ ...due(10, 'ready'), ...home }, { ...due(10, 'ready') }, { ...due(-20, 'completed'), ...home, total_pence: 1200, paid_pence: 0 }],
  }
  assert.equal(orders.boardSentence(board, '2026-12-21', now), '1 ready to collect. 1 ready to send out. 2 new orders to accept for a later day. 1 delivery sent out and not marked paid.')
})

test('2: a refund is never more than is left, and is asked again when it is not a number', () => {
  assert.deepEqual(orders.refundAmount('£1,250.00', 200000), { pence: 125000, problem: null })
  assert.equal(orders.refundAmount('12,50', 200000).pence, null)
  assert.equal(orders.refundAmount('0', 500).problem, 'Type how much to give back.')
  assert.equal(orders.refundAmount('6', 500).problem, 'At most £5.00 is left to give back.')
  assert.equal(orders.stillDue({ status: 'ready', paid_pence: 500, total_pence: 1200 }), 700)
  assert.equal(orders.stillDue({ status: 'completed', paid_pence: 1200, total_pence: 1200 }), 0)
  // Collected without paying still owes it, so it can still be marked paid; one cancelled owes nothing.
  assert.equal(orders.stillDue({ status: 'completed', paid_pence: 0, total_pence: 1200 }), 1200)
  assert.equal(orders.stillDue({ status: 'cancelled', paid_pence: 0, total_pence: 1200 }), 0)
})

test('3: a schedule in words', () => {
  const today = '2026-12-21'
  const t = (days, start = '11:00', end = '15:00') => ({ days, start, end })
  assert.equal(promos.scheduleWords({}, today), 'Any time')
  assert.equal(promos.scheduleWords({ times: [t([1, 2, 3, 4, 5]), t([6], '12:00', '16:00')], until: '2027-01-31' }, today), 'Mon to Fri 11:00 to 15:00, and Sat 12:00 to 16:00, until 31 Jan')
  assert.equal(promos.scheduleWords({ from: '2026-12-01', until: '2026-12-31' }, today), 'Every day, until 31 Dec')
  assert.equal(promos.datesWords({ until: '2026-12-03' }, today), 'ended 3 Dec')
  assert.equal(promos.datesWords({ from: '2027-09-01' }, today), 'from 1 Sep 2027')
})

test('3: an offer says what it gives, and whether it is on', () => {
  assert.equal(promos.offerWords({ kind: 'basket', discount_type: 'percent', discount_value: 20, min_subtotal_pence: 3000 }), '20% off orders of £30 or more')
  assert.equal(promos.offerWords({ kind: 'bogo', buy_qty: 1, get_qty: 1, get_percent: 100, item_ids: ['x'] }), 'Buy 1 get 1 free on chosen dishes')
  assert.equal(promos.offerWords({ kind: 'bundle', bundle: [{ qty: 1, label: 'Main' }, { qty: 2, label: 'Drink' }], bundle_price_pence: 1500 }), 'Main and 2 x Drink for £15')
  const at = { date: '2026-12-21', dow: 1, minutes: 9 * 60 }   // Monday, 09:00
  const lunch = { is_active: true, schedule: { times: [{ days: [1, 2], start: '11:00', end: '15:00' }] } }
  assert.equal(promos.promoStatus(lunch, at).label, 'Next on at 11:00')
  assert.equal(promos.promoStatus(lunch, { ...at, minutes: 12 * 60 }).label, 'On now')
  assert.equal(promos.promoStatus(lunch, { ...at, minutes: 16 * 60 }).label, 'Next on tomorrow 11:00')
  assert.equal(promos.promoStatus({ ...lunch, is_active: false }, at).label, 'Switched off')
  assert.equal(promos.promoStatus({ ...lunch, max_uses: 5, uses: 5 }, at).label, 'Used up')
  assert.equal(promos.promoStatus({ is_active: true, schedule: { from: '2027-01-01' } }, at).label, 'Starts 1 Jan')
})
