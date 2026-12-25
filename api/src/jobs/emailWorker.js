// src/jobs/emailWorker.js
//
// BullMQ worker for sending booking emails.
//
// Job data shape:
//   { bookingId, tenantId, venueId, type, manageBaseUrl, startsAt }
//   (startsAt: a reminder's start, ISO; scheduleReminder() sets it)
//
// where type is 'confirmation' | 'reminder' | 'modification' | 'cancellation'.
//
// The worker:
//   1. Loads the booking, venue, customer, the venue's email settings and the
//      site inside one tenant transaction, and decides whether to skip it (a
//      booking with no email, or a closed one for any type but
//      'cancellation', is skipped with no email_log row; a confirmation or
//      modification for a booking that has started, or is arrived or seated,
//      is skipped with a 'skipped' row, reason booking_started)
//   2. Builds the email there: the kind 'booking.' + type, its fields from
//      fieldsFor() and details from detailsFor() (shared/emails/bookings.js),
//      the design the venue uses (its own, the group's, else the built-in),
//      the look and the brand (buildGuestEmail(), services/guestEmails.js)
//   3. After the transaction: draws and compiles it (renderGuestEmail(),
//      soft: a markup slip is logged, the email still goes), sends the HTML
//      with its plain-text part through the venue's provider (venue settings,
//      else the platform's) and logs to email_log (template_type = type)
//   4. Marks reminder_sent_at (for type='reminder'), only while the booking
//      still starts when the reminder was made for
//
// A reminder made for another start (the booking moved since; a job without
// startsAt counts as another start) is skipped as 'moved' (BK2 R6/R7).

import { sql, withTenant } from '../config/db.js'
import { sendEmail } from '../services/emailSvc.js'
import { guestManageOrigin, buildGuestEmail, renderGuestEmail, mailFrom } from '../services/guestEmails.js'
import { CLOSED }          from '../services/guestBookingSvc.js'
import { canEmailGuest }   from '../../../shared/bookingEmail.js'
import { fieldsFor, detailsFor } from '../../../shared/emails/bookings.js'

// Moved to services/guestEmails.js (the email designer's PR 1); kept here
// for the callers that import it from the booking sender (Pepper's
// tools/guest.js, the order sender).
export { guestManageOrigin }

// Why a job sends nothing, judged by the booking as it is when the job runs,
// or null. Emails go only to the booking's own email, as it is now: a booking
// with none (or one staff cleared after booking) gets no email of any kind
// and no email_log row; the job's guestEmail and the customer's email are
// never used. A closed booking (cancelled, no-show, checked out) gets no
// email but its cancellation notice: a reminder queued when it was made, or
// any other job still waiting, is dropped, and a booking set back to
// confirmed before then is still reminded. A reminder made for another start
// is skipped: the booking moved since (its new start has a job of its own,
// rescheduleReminder()). A confirmation or a change email for a booking that
// has started, or whose guest has arrived or is seated, is skipped too (items
// 182 and 185): the guest is there, or the time has gone. That is
// canEmailGuest() (shared/bookingEmail.js), the rule the staff ticks and
// Pepper's cards use, judged here when the job runs, so it holds for every
// path that queues one. Its cancellation still goes.
function skipFor(booking, type, startsAt, now = Date.now()) {
  if (!booking.guest_email) return { reason: 'no_email', words: 'No email' }
  if (type !== 'cancellation' && CLOSED.includes(booking.status)) return { reason: 'booking_closed', words: 'Booking is ' + booking.status }
  if ((type === 'confirmation' || type === 'modification') && !canEmailGuest(booking, { now })) {
    return { reason: 'booking_started', words: ['arrived', 'seated'].includes(booking.status) ? 'Guest is ' + booking.status : 'Booking has started', log: true }
  }
  if (type === 'reminder' && booking.reminder_sent_at) return { reason: 'already_sent', words: 'Reminder already sent' }
  if (type === 'reminder' && !(startsAt && new Date(startsAt).getTime() === new Date(booking.starts_at).getTime())) {
    return { reason: 'moved', words: 'Booking moved since its reminder was made' }
  }
  return null
}

export async function processEmailJob(job) {
  const { bookingId, tenantId, venueId, type, manageBaseUrl, startsAt } = job.data
  if (!bookingId || !tenantId || !type) {
    throw new Error('Email job missing required fields: bookingId, tenantId, type')
  }
  const kindId = 'booking.' + type

  // 1 and 2. Read and build inside the tenant's transaction.
  const data = await withTenant(tenantId, async tx => {
    const [booking] = await tx`
      SELECT b.*, t.label AS table_label
        FROM bookings b
        LEFT JOIN tables t ON t.id = b.table_id
       WHERE b.id = ${bookingId} AND b.tenant_id = ${tenantId}
    `
    if (!booking) return null
    const skip = skipFor(booking, type, startsAt)
    if (skip) return { booking, skip }

    const at = venueId || booking.venue_id
    const [venue] = await tx`
      SELECT v.id, v.name, v.timezone, wc.phone AS site_phone, wc.email AS site_email,
             wc.address_line1, wc.city, wc.postcode
        FROM venues v
        LEFT JOIN website_config wc ON wc.venue_id = v.id
       WHERE v.id = ${at} AND v.tenant_id = ${tenantId}
    `
    const [customer] = booking.customer_id
      ? await tx`SELECT * FROM customers WHERE id = ${booking.customer_id} AND tenant_id = ${tenantId}`
      : [null]
    const [settings] = await tx`
      SELECT * FROM venue_email_settings
       WHERE venue_id = ${at}
         AND tenant_id = ${tenantId}
    `
    const [site] = await tx`
      SELECT subdomain_slug, custom_domain, custom_domain_verified
        FROM tenant_site
       WHERE tenant_id = ${tenantId}
       LIMIT 1
    `

    // The venue's own details only: never the sender's settings in their place.
    const fields = fieldsFor({
      booking,
      venue: {
        name: venue?.name, address_line1: venue?.address_line1, city: venue?.city, postcode: venue?.postcode,
        phone: venue?.site_phone, email: venue?.site_email, timezone: venue?.timezone,
      },
      customer,
      manageBaseUrl: manageBaseUrl || guestManageOrigin(site),
    })
    const email = await buildGuestEmail(tx, { tenantId, venueId: at, kindId, fields, details: detailsFor(fields) })
    return { booking, venue, settings, email }
  })

  if (!data?.booking) {
    job.log(`Booking ${bookingId} not found — skipping`)
    return { status: 'skipped', reason: 'booking_not_found' }
  }
  if (data.skip) {
    job.log(`${data.skip.words} for booking ${bookingId} — skipping ${type}`)
    // A booking that has started is logged as skipped (migration 395), so
    // the Sent emails list says why no email went: status 'skipped', the
    // subject in words ('Not sent: guest is seated'), error the reason code.
    if (data.skip.log) {
      await logEmail(tenantId, bookingId, type, data.booking.guest_email, 'Not sent: ' + data.skip.words.toLowerCase(), null, null, 'skipped', data.skip.reason)
    }
    return { status: 'skipped', reason: data.skip.reason }
  }

  const { booking, venue, settings, email } = data
  const recipientEmail = booking.guest_email

  // 3. Draw and compile (MJML loads on the first one in a process), then send.
  const { subject, html, text } = await renderGuestEmail(email)
  const { provider, credentials, from, replyTo } = mailFrom(settings, venue?.name)

  let result
  try {
    result = await sendEmail({ tenantId, provider, credentials, from, to: recipientEmail, replyTo, subject, html, text })
  } catch (err) {
    // Log failure + rethrow so BullMQ retries
    await logEmail(tenantId, bookingId, type, recipientEmail, subject, provider, null, 'failed', err.message)
    throw err
  }

  // Log success
  await logEmail(tenantId, bookingId, type, recipientEmail, subject, result.provider, result.providerId, 'sent', null)

  // 4. Mark reminder
  if (type === 'reminder') {
    await withTenant(tenantId, tx => tx`
      UPDATE bookings SET reminder_sent_at = now()
       WHERE id = ${bookingId} AND tenant_id = ${tenantId} AND starts_at = ${startsAt}
    `)
  }

  return result
}

async function logEmail(tenantId, bookingId, templateType, recipient, subject, provider, providerId, status, error) {
  try {
    await withTenant(tenantId, tx => tx`
      INSERT INTO email_log
        (tenant_id, booking_id, template_type, recipient, subject,
         provider, provider_id, status, error, sent_at)
      VALUES
        (${tenantId}, ${bookingId}, ${templateType}, ${recipient}, ${subject},
         ${provider}, ${providerId}, ${status}, ${error},
         ${status === 'sent' ? sql`now()` : null})
    `)
  } catch (e) {
    // Best-effort logging — never crash the worker over a log INSERT
    console.error('Failed to write email_log:', e.message)
  }
}
