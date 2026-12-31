// src/services/textLinks.js: the short link in a text (docs/TEXT_MESSAGES.md 4).
// 12 letters and digits (about 71 bits), as a text is short; only the hash is
// kept. It opens /manage/<token>, the page the emails open by the booking's own
// token. Imports little: services/guestBookingSvc.js reads it.

import { createHash, randomInt } from 'node:crypto'
import { systemSql } from '../config/db.js'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const SHORT = /^[A-Za-z0-9]{12}$/
/** A link works for this long after the booking. */
const DAYS_AFTER = 2

const hash = token => createHash('sha256').update('text-link:' + token).digest('hex')
export const isTextLink = token => SHORT.test(String(token ?? ''))

/** A new link's token for a booking, in the caller's transaction. */
export async function newBookingLink(tx, booking) {
  const token = Array.from({ length: 12 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
  await tx`INSERT INTO text_links (token_hash, tenant_id, venue_id, booking_id) VALUES (${hash(token)}, ${booking.tenant_id}, ${booking.venue_id}, ${booking.id})`
  return token
}

/** The id of the booking a short link opens, or null. */
export async function bookingOfLink(token) {
  if (!isTextLink(token)) return null
  const [row] = await systemSql`
    SELECT b.id FROM text_links l JOIN bookings b ON b.id = l.booking_id AND b.tenant_id = l.tenant_id
     WHERE l.token_hash = ${hash(token)} AND b.starts_at > now() - make_interval(days => ${DAYS_AFTER})`
  return row?.id ?? null
}
