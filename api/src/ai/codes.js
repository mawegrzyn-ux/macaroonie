// src/ai/codes.js
//
// How a guest proves a booking is theirs before an AI changes or cancels
// it (migration 148). The AI never sees the booking's manage link:
//
//   1. request_booking_code(reference, email): if a booking matches, a
//      6-digit code goes to that email. The reply is the same whether or
//      not anything matched, so nobody can probe for bookings.
//   2. verify_booking_code(reference, email, code): returns an access key
//      for that one booking, valid ACCESS_MINUTES.
//   3. get_booking / change_booking / cancel_booking take the access key.
//
// Codes and keys are stored only as hashes. A code is good for CODE_MINUTES
// and MAX_ATTEMPTS wrong guesses; at most MAX_CODES_PER_HOUR are sent per
// booking.
//
// The code email is the guest email designer's kind pepper.booking_code
// (shared/emails/pepper.js), designed per venue on the Guest emails page:
// its fields (the guest's name, the minutes, the location's) from
// fieldsFor(), the code in its details from detailsFor() (never a field, so
// no subject carries it). sendCodeEmail() builds it inside the tenant's
// transaction (buildGuestEmail(), services/guestEmails.js), then draws and
// compiles it after (renderGuestEmail(), soft) and sends the HTML with its
// plain-text part through the booking venue's provider (mailFrom(): its
// settings, else the platform's). email_log keeps template_type
// 'ai_access_code'.

import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { systemSql, withTenant } from '../config/db.js'
import { sendEmail } from '../services/emailSvc.js'
import { buildGuestEmail, renderGuestEmail, mailFrom } from '../services/guestEmails.js'
import { CODE_KIND, fieldsFor, detailsFor } from '../../../shared/emails/pepper.js'
import { ToolError } from './context.js'

const CODE_MINUTES       = 15
const ACCESS_MINUTES     = 30
const MAX_ATTEMPTS       = 5
const MAX_CODES_PER_HOUR = 3

export const GENERIC_CODE_REPLY =
  'If a booking with that reference and email exists, a 6-digit code has been emailed to that address. ' +
  'Ask the guest for the code, then call verify_booking_code. The code expires in ' + CODE_MINUTES + ' minutes.'

const hash = s => createHash('sha256').update(s).digest('hex')
const codeHash = (bookingId, code) => hash(bookingId + ':' + code)

export function normaliseReference(ref) {
  return String(ref || '').trim().replace(/^#/, '').toUpperCase()
}

/**
 * The booking a reference + email points to, or null. `tenantId` limits the
 * search to one tenant (the website chat); `guestMcp` limits it to tenants
 * with AI booking switched on.
 */
async function findBooking({ reference, email, tenantId = null, guestMcp = false }) {
  const ref = normaliseReference(reference)
  const mail = String(email || '').trim().toLowerCase()
  if (!/^[0-9A-F]{8}$/.test(ref) || !mail.includes('@')) return null
  // System mode: the reference and email find the tenant.
  const [row] = await systemSql`
    SELECT b.id, b.tenant_id, b.venue_id, b.guest_name, b.guest_email, b.starts_at
      FROM bookings b
      JOIN tenants t ON t.id = b.tenant_id AND t.is_active = true
      LEFT JOIN ai_settings s ON s.tenant_id = b.tenant_id
     WHERE lower(b.guest_email) = ${mail}
       AND upper(left(b.id::text, 8)) = ${ref}
       AND (${tenantId}::uuid IS NULL OR b.tenant_id = ${tenantId}::uuid)
       AND (${!guestMcp} OR COALESCE(s.guest_mcp_enabled, true))
     ORDER BY b.created_at DESC
     LIMIT 1
  `
  return row ?? null
}

/** Step 1. Always resolves to GENERIC_CODE_REPLY's meaning; returns the
 *  booking it emailed (for the audit log) or null. */
export async function requestCode({ reference, email, tenantId, guestMcp, log }) {
  const booking = await findBooking({ reference, email, tenantId, guestMcp })
  if (!booking) return null

  const [{ n }] = await withTenant(booking.tenant_id, tx => tx`
    SELECT count(*)::int AS n FROM ai_booking_codes
     WHERE booking_id = ${booking.id} AND created_at > now() - interval '1 hour'
  `)
  if (n >= MAX_CODES_PER_HOUR) return booking

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  await withTenant(booking.tenant_id, tx => tx`
    INSERT INTO ai_booking_codes (tenant_id, booking_id, code_hash, expires_at)
    VALUES (${booking.tenant_id}, ${booking.id}, ${codeHash(booking.id, code)},
            now() + ${CODE_MINUTES + ' minutes'}::interval)
  `)
  sendCodeEmail(booking, code).catch(err => log?.warn({ err: err?.message }, 'AI booking code email failed'))
  return booking
}

/**
 * Builds the code email inside the tenant's transaction (the booking venue's
 * design of pepper.booking_code, else the group's, else the built-in, with
 * the look and the brand), then draws it (soft: a markup slip is logged, the
 * email still goes), sends it with its plain-text part and logs it. Never
 * inside a transaction. Throws the provider's error, after the log row.
 */
async function sendCodeEmail(booking, code) {
  const tenantId = booking.tenant_id
  const { email, settings, venue } = await withTenant(tenantId, async tx => {
    const [[venue], [settings]] = await Promise.all([
      tx`
        SELECT v.id, v.name, wc.phone, wc.email, wc.address_line1, wc.city, wc.postcode
          FROM venues v
          LEFT JOIN website_config wc ON wc.venue_id = v.id AND wc.tenant_id = v.tenant_id
         WHERE v.id = ${booking.venue_id} AND v.tenant_id = ${tenantId}`,
      tx`SELECT * FROM venue_email_settings WHERE venue_id = ${booking.venue_id} AND tenant_id = ${tenantId}`,
    ])
    const email = await buildGuestEmail(tx, {
      tenantId, venueId: booking.venue_id, kindId: CODE_KIND,
      fields: fieldsFor({ booking, venue, minutes: CODE_MINUTES }),
      details: detailsFor({ code }),
    })
    return { email, settings: settings || null, venue: venue || null }
  })

  // Draw and compile (MJML loads on the first one in a process), then send and log.
  const { subject, html, text } = await renderGuestEmail(email)
  const { provider, credentials, from, replyTo } = mailFrom(settings, venue?.name || 'the restaurant')
  let result = null
  let error = null
  try {
    result = await sendEmail({ tenantId, provider, credentials, from, to: booking.guest_email, replyTo, subject, html, text })
  } catch (err) {
    error = err
  }
  await withTenant(tenantId, tx => tx`
    INSERT INTO email_log (tenant_id, booking_id, template_type, recipient, subject, provider, provider_id, status, error, sent_at)
    VALUES (${tenantId}, ${booking.id}, 'ai_access_code', ${booking.guest_email}, ${subject},
            ${result?.provider ?? provider}, ${result?.providerId ?? null}, ${error ? 'failed' : 'sent'},
            ${error?.message ?? null}, ${error ? null : new Date()})
  `).catch(() => {})
  if (error) throw error
}

/** Step 2. Returns { accessKey, bookingId, tenantId } or throws ToolError. */
export async function verifyCode({ reference, email, code, tenantId, guestMcp }) {
  const clean = String(code || '').replace(/\s+/g, '')
  const fail = () => new ToolError('That code is wrong or has expired. Ask for a new code with request_booking_code.', 422)
  if (!/^\d{6}$/.test(clean)) throw fail()
  const booking = await findBooking({ reference, email, tenantId, guestMcp })
  if (!booking) throw fail()

  return withTenant(booking.tenant_id, async tx => {
    const [row] = await tx`
      SELECT id, code_hash, attempts FROM ai_booking_codes
       WHERE booking_id = ${booking.id} AND used_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE
    `
    if (!row || row.attempts >= MAX_ATTEMPTS) throw fail()
    const expected = Buffer.from(row.code_hash, 'hex')
    const given    = Buffer.from(codeHash(booking.id, clean), 'hex')
    if (!timingSafeEqual(expected, given)) {
      await tx`UPDATE ai_booking_codes SET attempts = attempts + 1 WHERE id = ${row.id}`
      throw fail()
    }
    await tx`UPDATE ai_booking_codes SET used_at = now() WHERE id = ${row.id}`
    const accessKey = 'bk_' + randomBytes(24).toString('hex')
    await tx`
      INSERT INTO ai_booking_grants (token_hash, tenant_id, booking_id, expires_at)
      VALUES (${hash(accessKey)}, ${booking.tenant_id}, ${booking.id},
              now() + ${ACCESS_MINUTES + ' minutes'}::interval)
    `
    return { accessKey, bookingId: booking.id, tenantId: booking.tenant_id }
  })
}

/** Step 3. The booking id an access key opens, or throws ToolError. */
export async function bookingIdForKey(accessKey, { tenantId = null } = {}) {
  const key = String(accessKey || '').trim()
  const expired = new ToolError('That access key is invalid or has expired. Start again with request_booking_code.', 401)
  if (!key.startsWith('bk_')) throw expired
  const [row] = await systemSql`
    SELECT booking_id, tenant_id FROM ai_booking_grants
     WHERE token_hash = ${hash(key)} AND expires_at > now()
     LIMIT 1
  `
  if (!row) throw expired
  if (tenantId && row.tenant_id !== tenantId) throw expired
  return row.booking_id
}

export const ACCESS_KEY_MINUTES = ACCESS_MINUTES
