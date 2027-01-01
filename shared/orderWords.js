// The Online orders board in words: how the day stands, how far off an order
// is, how it was paid, what happened to it. The office's and the phone's orders
// board and Pepper's online_order read it. Nothing here decides how an order moves.

import { formatPence } from './orderPricing.js'

const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

/** Each status: its word and the kit Chip's tone. */
export const STATUS = {
  pending_payment: { label: 'Awaiting payment', tone: 'plain' },
  placed:          { label: 'New',              tone: 'due' },
  accepted:        { label: 'Accepted',         tone: 'info' },
  preparing:       { label: 'Preparing',        tone: 'info' },
  ready:           { label: 'Ready',            tone: 'done' },
  completed:       { label: 'Collected',        tone: 'plain' },
  rejected:        { label: 'Rejected',         tone: 'late' },
  cancelled:       { label: 'Cancelled',        tone: 'late' },
  expired:         { label: 'Never paid for',   tone: 'plain' },
}

/** Whether an order goes to the guest (our own, or GloriaFood's), not collected. */
export const delivers = o => o.fulfilment === 'delivery' || o.order_type === 'delivery'
/** An order's status, { label, tone }: a delivery is sent out, not collected. */
export const statusOf = o => (o.status === 'completed' && delivers(o) ? { ...STATUS.completed, label: 'Sent out' } : STATUS[o.status])

const OPEN = new Set(['placed', 'accepted', 'preparing', 'ready'])
export const isOpen = o => OPEN.has(o.status)
/** Still to be made: past its time, it is late. A ready one waits for its guest. */
const TO_MAKE = new Set(['placed', 'accepted', 'preparing'])

// ── Time ─────────────────────────────────────────────────────

/** "12 minutes", "1 hour", "2 hours 30 minutes". */
export function spanWords(mins) {
  if (mins < 60) return count(mins, 'minute')
  const h = Math.floor(mins / 60), m = mins % 60
  return count(h, 'hour') + (m ? ' ' + count(m, 'minute') : '')
}

/** Whole minutes to a time, rounded so "in 1 minute" is never already past: 3, 0, -4. */
export function minutesTo(iso, nowMs) {
  const diff = (new Date(iso).getTime() - nowMs) / 60000
  return diff > 0 ? Math.ceil(diff) : -Math.floor(-diff)
}

/**
 * How far off an order's time is: { text, late }, or null for one that is
 * finished. "in 12 minutes", "now", "4 minutes late"; a ready order that
 * nobody has fetched is "4 minutes ago", because the kitchen isn't late. A
 * delivery still here past its time is late, ready or not.
 */
export function dueWords(o, nowMs) {
  if (!isOpen(o) || !o.promised_at) return null
  const m = minutesTo(o.promised_at, nowMs)
  if (m > 0) return { text: 'in ' + spanWords(m), late: false }
  if (!m) return { text: 'now', late: false }
  return TO_MAKE.has(o.status) || delivers(o) ? { text: spanWords(-m) + ' late', late: true } : { text: spanWords(-m) + ' ago', late: false }
}

/** "Tuesday 22 December" from YYYY-MM-DD. */
export const longDay = date => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'))
/** "Tue 22 Dec" from YYYY-MM-DD. */
export const shortDay = date => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'))

/**
 * Today's online ordering hours from now on. hours: the board's
 * ordering.hours_today ({ now, windows }, today's later close counted in).
 * The hours are the times guests can collect at, so before they start guests
 * may be ordering already: it says when collections start, not that it's shut.
 */
export function hoursWords(hours) {
  const ws = hours?.windows || []
  if (!ws.length) return 'No online ordering today.'
  const on = ws.find(w => hours.now >= w.open && hours.now <= w.close)
  if (on) return 'Ordering is open until ' + on.close + '.'
  const next = ws.find(w => w.open > hours.now)
  if (!next) return 'Collections have finished for today.'
  return (ws.some(w => w.close < hours.now) ? 'Collections start again at ' : 'Collections start at ') + next.open + '.'
}

/** "11:00 to 15:00 and 17:00 to 22:00", or "closed". */
export const windowsWords = ws => (ws?.length ? ws.map(w => w.open + ' to ' + w.close).join(' and ') : 'closed')

// ── The day ──────────────────────────────────────────────────

/** The day's sales: not the ones turned down, cancelled or never paid, nor GloriaFood's own test orders,
 * nor a Deliveroo or Just Eat one that isn't a sale. */
export function daySales(orders) {
  const sales = orders.filter(o => !['rejected', 'cancelled', 'expired', 'pending_payment'].includes(o.status) && !o.is_test && o.counted !== false)
  return { orders: sales.length, pence: sales.reduce((s, o) => s + o.total_pence, 0) }
}

/** "14 orders, £312.40"; with `when`, "14 orders today, £312.40". */
export function salesWords(orders, when = '') {
  const s = daySales(orders)
  return count(s.orders, 'order') + when + ', ' + formatPence(s.pence)
}

/** How many orders wait for each step: new, being made (and how many of those are late), ready. */
export function waiting(orders, nowMs) {
  const making = orders.filter(o => o.status === 'accepted' || o.status === 'preparing')
  return {
    fresh: orders.filter(o => o.status === 'placed').length,
    making: making.length,
    late: making.filter(o => dueWords(o, nowMs)?.late).length,
    ready: orders.filter(o => o.status === 'ready' && !delivers(o)).length,
    toSend: orders.filter(o => o.status === 'ready' && delivers(o)).length,
    // Sent out for the driver to be paid, and not marked paid since.
    owed: orders.filter(o => o.status === 'completed' && o.fulfilment === 'delivery' && stillDue(o) > 0).length,
  }
}

/** The orders for days to come: "4 orders for Thursday 31 December, 2 to accept". later: a row of the board's `later`. */
export const laterWords = d => count(d.orders, 'order') + ' for ' + longDay(d.date) + (d.fresh ? ', ' + d.fresh + ' to accept' : '')
/** New orders for days to come, still to accept. */
export const laterFresh = later => (later || []).reduce((n, d) => n + d.fresh, 0)

/**
 * The sentence under the page's name, for the day on the board.
 * board: GET /orders's answer; today: YYYY-MM-DD where the venue is;
 * freshToday: new orders waiting today, when another day is on the board.
 */
export function boardSentence(board, today, nowMs, freshToday = 0) {
  const { orders, ordering, date } = board
  if (date !== today) {
    const s = daySales(orders)
    const day = longDay(date)
    const head = date < today
      ? (s.orders ? day + ': ' + salesWords(orders) + '.' : 'No online orders on ' + day + '.')
      : (s.orders ? count(s.orders, 'order') + ' so far for ' + day + '.' : 'No orders yet for ' + day + '.')
    return freshToday ? count(freshToday, 'new order') + ' to accept today. ' + head : head
  }
  const w = waiting(orders, nowMs)
  const ahead = laterFresh(board.later)
  const parts = [
    ordering?.is_enabled && ordering.is_paused && 'Ordering is paused.',
    w.fresh && count(w.fresh, 'new order') + ' to accept.',
    w.making && w.making + ' being made' + (w.late ? ', ' + w.late + ' late' : '') + '.',
    w.ready && w.ready + ' ready to collect.',
    w.toSend && w.toSend + ' ready to send out.',
    ahead && count(ahead, 'new order') + ' to accept for a later day.',
    w.owed && count(w.owed, 'delivery', 'deliveries') + ' sent out and not marked paid.',
  ].filter(Boolean)
  if (w.fresh || w.making || w.ready || w.toSend) return parts.join(' ')
  if (ordering && !ordering.is_enabled && !board.gloriafood?.show_on_board) return 'Online ordering is switched off here.'
  parts.push('No orders waiting.')
  if (ordering?.is_enabled && !ordering.is_paused) parts.push(hoursWords(ordering.hours_today))
  return parts.join(' ')
}

// ── Money ────────────────────────────────────────────────────

const PAYMENT = {
  unpaid: 'Not paid', pending: 'Payment pending', paid: 'Paid', failed: 'Payment failed',
  partially_refunded: 'Partly refunded', refunded: 'Refunded',
}
/** An unpaid order with a gift voucher part paid (O1, migration 358) is Part paid. */
export const paymentWords = o => (o.payment_status === 'unpaid' && Number(o.paid_pence) > 0 ? 'Part paid' : PAYMENT[o.payment_status] || '')

const METHODS = {
  pay_at_venue: 'Pay at the counter', cash: 'Cash at the counter', card_terminal: 'Card at the counter',
  stripe: 'Card, paid online', gift_voucher: 'Gift voucher', demo: 'Test payment',
}
const AT_THE_DOOR = { pay_at_venue: 'Pay the driver', cash: 'Cash to the driver', card_terminal: 'Card to the driver' }
/** How an order is paid, from a payment method's key. delivery: it is paid at the guest's door, not the counter. */
export const methodWords = (key, delivery = false) => (delivery && AT_THE_DOOR[key]) || METHODS[key] || key || ''

/**
 * What is still to take at the counter: all of it, or what the card and gift
 * vouchers didn't pay. One collected without paying still owes it.
 */
export const stillDue = o => ((isOpen(o) || o.status === 'completed') && o.paid_pence < o.total_pence ? o.total_pence - o.paid_pence : 0)

/** A refund typed in a box: { pence, problem }, pence null while it can't be given. */
export function refundAmount(text, refundablePence, cur = 'GBP') {
  const plain = String(text).replace(/[£\s]/g, '')
  // 1,250.00 is a thousand; 12,50 isn't a number here, so it is asked for again.
  const n = Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(plain) ? plain.replace(/,/g, '') : plain)
  const pence = Number.isFinite(n) ? Math.round(n * 100) : 0
  if (!(pence > 0)) return { pence: null, problem: 'Type how much to give back.' }
  if (pence > refundablePence) return { pence: null, problem: 'At most ' + formatPence(refundablePence, cur) + ' is left to give back.' }
  return { pence, problem: null }
}

// ── What happened to it ──────────────────────────────────────

/** One line of an order's history. */
export function eventWords(e, cur, o = {}) {
  const d = e.detail || {}
  if (e.type === 'status') return (statusOf({ ...o, status: e.to_status })?.label ?? e.to_status) + (d.reason ? ' (' + d.reason + ')' : '') + (d.auto ? ' automatically' : '')
  if (e.type === 'payment') return d.method ? 'Paid ' + (d.method === 'cash' ? 'cash' : 'by card') + ' ' + formatPence(d.amount_pence, cur) : 'Payment ' + (d.status ?? '')
  if (e.type === 'refund') return 'Refunded ' + formatPence(d.amount_pence || 0, cur) + (d.reason ? ' (' + d.reason + ')' : '') + (d.error ? ', failed: ' + d.error : '')
  if (e.type === 'time') return 'Ready time changed'
  return d.message || e.type
}
