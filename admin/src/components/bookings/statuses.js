// src/components/bookings/statuses.js
//
// Which booking statuses staff can set by hand, and which of them a venue's
// booking rules offer: the one rule the booking drawer, the Bookings list and
// the phone pages share. pending_payment is set by a deposit, never by hand.
// The API (PATCH /bookings/:id/status) takes any of them. statusAsk() says
// which change asks first in the office. No imports (api/test reads it).

export const SELECTABLE_STATUSES = [
  'unconfirmed', 'confirmed', 'reconfirmed', 'arrived',
  'seated', 'checked_out', 'no_show', 'cancelled',
]

/**
 * The statuses to offer for a booking now at `current`, by the venue's
 * rules (GET /venues/:id/rules): Not confirmed, Re-confirmed and Arrived
 * only when the venue uses them, or when the booking already has it.
 */
export function statusChoices(rules, current) {
  return SELECTABLE_STATUSES.filter(s => {
    if (s === 'unconfirmed') return (rules?.enable_unconfirmed_flow ?? false) || current === 'unconfirmed'
    if (s === 'reconfirmed') return (rules?.enable_reconfirmed_status ?? false) || current === 'reconfirmed'
    if (s === 'arrived')     return (rules?.enable_arrived_status ?? true) || current === 'arrived'
    return true
  })
}

const NEXT = { unconfirmed: 'confirmed', confirmed: 'arrived', reconfirmed: 'arrived', arrived: 'seated', seated: 'checked_out' }

/** What a button that sets a status says it does. */
export const STATUS_ACTIONS = { confirmed: 'Confirm', arrived: 'Mark arrived', seated: 'Seat them', checked_out: 'They\'ve left' }

/**
 * The status that usually comes next as an evening goes, or null when there is
 * none: arrived is left out at a venue that doesn't use it, and before the day
 * itself (`today` false) only confirming comes next. Never one that asks first
 * or emails the guest.
 */
export function nextStatus(rules, current, today = true) {
  let next = NEXT[current] ?? null
  if (next && !statusChoices(rules, current).includes(next)) next = NEXT[next] ?? null
  return today || next === 'confirmed' ? next : null
}

/** Gone from the day's service: hidden from the lists unless asked for. */
export const INACTIVE_STATUSES = new Set(['cancelled', 'no_show', 'checked_out'])

const money = (amount, currency) => {
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency || 'GBP' }).format(amount) } catch { return amount.toFixed(2) }
}

/**
 * The question a status change must answer first in the office, { title, text,
 * yes, no }, or null when it goes at one tap (outstanding 743). Only Cancelled
 * asks: the server emails the guest that it is cancelled, frees the table,
 * stops an open deposit link and refunds nothing. No show and Checked out
 * email nobody and go back at one tap. The text is who is told, then the one
 * thing that matters most: the deposit, the deposit link, else the table.
 *
 *   booking   a staff booking row (GET /bookings, GET /bookings/:id)
 *   next      the status tapped
 */
export function statusAsk(booking, next) {
  if (next !== 'cancelled' || !booking || booking.status === 'cancelled') return null
  const name = String(booking.guest_name ?? '').trim()
  const deposit = booking.payment_id && (booking.payment_kind || 'deposit') === 'deposit'
    ? Math.round((Number(booking.payment_amount) || 0) * 100) - Math.round((Number(booking.payment_refunded) || 0) * 100) : 0
  const told = booking.guest_email
    ? 'We email ' + booking.guest_email + ' to say it is cancelled.'
    : 'The guest is not told: the booking has no email address.'
  const then = deposit > 0 ? ' The ' + money(deposit / 100, booking.payment_currency) + ' deposit is not refunded by this.'
    : booking.deposit_request?.status === 'open' ? ' Their deposit link stops working.'
    : booking.table_is_unallocated ? '' : ' The table is free for other bookings.'
  return {
    title: booking.source === 'walk_in' ? 'Cancel this walk-in?' : name ? 'Cancel ' + name + "'s booking?" : 'Cancel this booking?',
    text: told + then,
    yes: 'Yes, cancel the booking',
    no: 'Keep it',
  }
}
