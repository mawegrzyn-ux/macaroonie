// src/services/textLinks.js: the short link in a text (docs/TEXT_MESSAGES.md 4).
// 12 letters and digits (about 71 bits), as a text is short; only the hash is
// kept. It opens /manage/<token>, the page the emails open by the booking's own
// token. Imports little: services/guestBookingSvc.js reads it.

import { createHash, createHmac, randomInt } from 'node:crypto'
import { systemSql } from '../config/db.js'
import { deriveKey } from './vault.js'
import { phoneKey, ukMobile } from '../../../shared/phone.js'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const SHORT = /^[A-Za-z0-9]{12}$/
/** A link works for this long after the booking. */
const DAYS_AFTER = 2

const hash = token => createHash('sha256').update('text-link:' + token).digest('hex')
export const isTextLink = token => SHORT.test(String(token ?? ''))

/** A number as it is kept where the number itself isn't: { phone_hash, ends }, or null when it is no UK mobile. */
export function keptNumber(phone) {
  const to = ukMobile(phone)
  return to && { phone_hash: createHmac('sha256', deriveKey('text-stops')).update(phoneKey(to)).digest('base64url'), ends: to.slice(-3) }
}

async function newLink(tx, { tenant_id, venue_id }, phone, { bookingId = null, orderId = null }) {
  const to = keptNumber(phone)
  const token = Array.from({ length: 12 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
  await tx`INSERT INTO text_links (token_hash, tenant_id, venue_id, booking_id, order_id, phone_hash, ends)
           VALUES (${hash(token)}, ${tenant_id}, ${venue_id}, ${bookingId}, ${orderId}, ${to.phone_hash}, ${to.ends})`
  return token
}

/** A new link's token for a booking or an order, to its number as it is now, in the caller's transaction. */
export const newBookingLink = (tx, booking) => newLink(tx, booking, booking.guest_phone, { bookingId: booking.id })
export const newOrderLink = (tx, order) => newLink(tx, order, order.guest_phone, { orderId: order.id })

/** The order a short link opens: { id, tenant_id }, or null. */
export async function orderOfLink(token) {
  if (!isTextLink(token)) return null
  const [row] = await systemSql`
    SELECT o.id, o.tenant_id FROM text_links l JOIN orders o ON o.id = l.order_id AND o.tenant_id = l.tenant_id
     WHERE l.token_hash = ${hash(token)} AND o.promised_at > now() - make_interval(days => ${DAYS_AFTER})`
  return row ?? null
}

/** The id of the booking a short link opens, or null. */
export async function bookingOfLink(token) {
  if (!isTextLink(token)) return null
  const [row] = await systemSql`
    SELECT b.id FROM text_links l JOIN bookings b ON b.id = l.booking_id AND b.tenant_id = l.tenant_id
     WHERE l.token_hash = ${hash(token)} AND b.starts_at > now() - make_interval(days => ${DAYS_AFTER})`
  return row?.id ?? null
}

/** Don't text me again, from a text: the number it was sent to, whatever the booking's is now. False when the link is over. */
export async function stopByLink(token) {
  if (!(await bookingOfLink(token)) && !(await orderOfLink(token))) return false
  await systemSql`
    INSERT INTO text_stops (tenant_id, phone_hash, ends, by_guest)
    SELECT tenant_id, phone_hash, ends, true FROM text_links WHERE token_hash = ${hash(token)} ON CONFLICT DO NOTHING`
  return true
}
