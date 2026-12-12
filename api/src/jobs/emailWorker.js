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
//   1. Loads the booking, venue, customer from the DB
//   2. Resolves the email template (venue-specific → tenant default → built-in)
//   3. Resolves the email provider + credentials (venue settings → env fallback)
//   4. Renders merge fields
//   5. Sends via the pluggable emailSvc
//   6. Logs to email_log (a booking with no email, or a closed one for any
//      type but 'cancellation', is skipped before this)
//   7. Marks reminder_sent_at (for type='reminder'), only while the booking
//      still starts when the reminder was made for
//
// A reminder made for another start (the booking moved since; a job without
// startsAt counts as another start) is skipped as 'moved' (BK2 R6/R7).

import { sql, withTenant } from '../config/db.js'
import { env }             from '../config/env.js'
import { sendEmail, renderTemplate, buildMergeFields, emailCredentials } from '../services/emailSvc.js'
import { DEFAULT_TEMPLATES } from '../services/emailTemplateDefaults.js'
import { CLOSED }          from '../services/guestBookingSvc.js'

export function guestManageOrigin(site) {
  const scheme = env.PUBLIC_SITE_SCHEME
  const root   = env.PUBLIC_ROOT_DOMAIN
  // Prefer the tenant's public site: *.macaroonie.com (and verified custom
  // domains) are fully proxied to Fastify, so /manage/:token works there
  // even if the apex nginx still serves the admin SPA at /.
  if (site?.custom_domain && site.custom_domain_verified) {
    return `${scheme}://${site.custom_domain}`
  }
  if (site?.subdomain_slug) {
    return `${scheme}://${site.subdomain_slug}.${root}`
  }
  return `${scheme}://${root}`
}

export async function processEmailJob(job) {
  const { bookingId, tenantId, venueId, type, manageBaseUrl, startsAt } = job.data
  if (!bookingId || !tenantId || !type) {
    throw new Error('Email job missing required fields: bookingId, tenantId, type')
  }

  // 1. Load data inside tenant context
  const data = await withTenant(tenantId, async tx => {
    const [booking] = await tx`
      SELECT b.*, t.label AS table_label
        FROM bookings b
        LEFT JOIN tables t ON t.id = b.table_id
       WHERE b.id = ${bookingId}
    `
    if (!booking) return null

    const [venue] = await tx`
      SELECT v.*, wc.phone AS site_phone, wc.email AS site_email,
             wc.address_line1, wc.city, wc.postcode
        FROM venues v
        LEFT JOIN website_config wc ON wc.venue_id = v.id
       WHERE v.id = ${venueId || booking.venue_id}
    `

    const [customer] = booking.customer_id
      ? await tx`SELECT * FROM customers WHERE id = ${booking.customer_id}`
      : [null]

    // 2. Resolve template: venue-specific → tenant default → built-in
    const [tpl] = await tx`
      SELECT * FROM email_templates
       WHERE tenant_id = ${tenantId}
         AND type = ${type}
         AND is_active = true
         AND (venue_id = ${venueId || booking.venue_id} OR venue_id IS NULL)
       ORDER BY venue_id NULLS LAST
       LIMIT 1
    `

    // 3. Resolve email settings
    const [settings] = await tx`
      SELECT * FROM venue_email_settings
       WHERE venue_id = ${venueId || booking.venue_id}
         AND tenant_id = ${tenantId}
    `

    const [site] = await tx`
      SELECT subdomain_slug, custom_domain, custom_domain_verified
        FROM tenant_site
       WHERE tenant_id = ${tenantId}
       LIMIT 1
    `

    return { booking, venue, customer, tpl, settings, site }
  })

  if (!data?.booking) {
    job.log(`Booking ${bookingId} not found — skipping`)
    return { status: 'skipped', reason: 'booking_not_found' }
  }

  const { booking, venue, customer, tpl, settings, site } = data
  const baseUrl = manageBaseUrl || guestManageOrigin(site)

  // Emails go only to the booking's own email, as it is now: a booking with
  // none (or one staff cleared after booking) gets no email of any kind and
  // no email_log row. The job's guestEmail and the customer's email are
  // never used.
  const recipientEmail = booking.guest_email
  if (!recipientEmail) {
    job.log(`No email for booking ${bookingId} — skipping`)
    return { status: 'skipped', reason: 'no_email' }
  }

  // A closed booking (cancelled, no-show, checked out) gets no email but its
  // cancellation notice. A reminder queued when it was made, or any other job
  // still waiting, is dropped here, judged by the booking as it is when the job
  // runs: a booking set back to confirmed before then is still reminded.
  if (type !== 'cancellation' && CLOSED.includes(booking.status)) {
    job.log(`Booking ${bookingId} is ${booking.status} — skipping ${type}`)
    return { status: 'skipped', reason: 'booking_closed' }
  }

  // Skip reminder if already sent
  if (type === 'reminder' && booking.reminder_sent_at) {
    job.log(`Reminder already sent for ${bookingId} — skipping`)
    return { status: 'skipped', reason: 'already_sent' }
  }

  // Skip a reminder made for another start: the booking moved since (its
  // new start has a job of its own, rescheduleReminder()).
  if (type === 'reminder' && !(startsAt && new Date(startsAt).getTime() === new Date(booking.starts_at).getTime())) {
    job.log(`Booking ${bookingId} moved since its reminder was made — skipping`)
    return { status: 'skipped', reason: 'moved' }
  }

  // 4. Render
  const template = tpl
    ? { subject: tpl.subject, body_html: tpl.body_html }
    : DEFAULT_TEMPLATES[type]
  if (!template) throw new Error(`No template for type '${type}'`)

  const venueForFields = {
    name:          venue?.name,
    address_line1: venue?.address_line1 || settings?.from_name,
    city:          venue?.city,
    postcode:      venue?.postcode,
    phone:         venue?.site_phone || settings?.from_email,
    email:         venue?.site_email || settings?.reply_to,
    timezone:      venue?.timezone,
  }

  const fields    = buildMergeFields({ booking, venue: venueForFields, customer, manageBaseUrl: baseUrl })
  const subject   = renderTemplate(template.subject, fields)
  const html      = renderTemplate(template.body_html, fields)
  // Provider + credentials from venue settings, or the env fallback
  const { provider, credentials } = emailCredentials(settings, env)

  const fromName  = settings?.from_name  || venue?.name || 'Macaroonie'
  const fromEmail = settings?.from_email || env.EMAIL_FROM
  const replyTo   = settings?.reply_to   || null

  // 5. Send
  let result
  try {
    result = await sendEmail({
      provider,
      credentials,
      from:    { name: fromName, email: fromEmail },
      to:      recipientEmail,
      replyTo,
      subject,
      html,
    })
  } catch (err) {
    // Log failure + rethrow so BullMQ retries
    await logEmail(tenantId, bookingId, type, recipientEmail, subject, provider, null, 'failed', err.message)
    throw err
  }

  // 6. Log success
  await logEmail(tenantId, bookingId, type, recipientEmail, subject, result.provider, result.providerId, 'sent', null)

  // 7. Mark reminder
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
