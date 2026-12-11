// src/pages/docs/email-system.jsx
// The Docs page's "Email System" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'email-system'
export const label = 'Email System'
export const order = 100

// ── EMAIL SYSTEM ────────────────────────────
export function Section() {
  return (
    <section id="email-system" data-doc="">
      <H2>Email System</H2>
      <P>
        Pluggable email delivery with five providers, per-venue settings, monitoring,
        and a guest manage page. All bookings emails (confirmation, reminder,
        modification, cancellation) flow through one BullMQ queue.
      </P>

      <H3>Providers</H3>
      <DataTable
        head={['Provider', 'When to use', 'Config fields used']}
        rows={[
          ['sendgrid', 'Default. Free 100/day for trial. Provides Email Activity API for monitoring.', 'provider_api_key (or SENDGRID_API_KEY env)'],
          ['postmark', 'Recommended for transactional. Strong deliverability, $15/10k. Click tracking via shared click.pstmrk.it (no custom tracking domains supported by Postmark).', 'provider_api_key (Server Token), provider_domain (message stream, defaults to "outbound")'],
          ['mailgun',  'High-volume option. EU/US regions are different endpoints — use the dropdown.', 'provider_api_key, provider_domain (sending domain), provider_region (us|eu)'],
          ['ses',      'Cheapest at scale. AWS Lightsail account already in place. Production access required.', 'provider_api_key (access key id), provider_secret (secret access key; it was kept in provider_domain until migration 179), provider_region'],
          ['smtp',     'Fallback / self-hosted.', 'smtp_host, smtp_port, smtp_user, smtp_pass, smtp_secure'],
        ]}
      />
      <P>
        provider_api_key, provider_secret and smtp_pass are stored sealed (migration 179, see Stored keys)
        and never sent back: <Mono>GET .../settings/:venueId</Mono> returns them as null with{' '}
        <Mono>*_hint</Mono> (last four) for Manage, nothing for View (<Mono>secrets_hidden</Mono>). On
        save a string replaces the key, null removes it, empty or left out keeps it.{' '}
        <Mono>emailCredentials()</Mono> in <Mono>emailSvc.js</Mono> is the one place they are
        unsealed (booking, order and purchase order emails, the test send).
      </P>
      <P>
        The <Mono>provider_domain</Mono> column is overloaded across providers (Mailgun
        sending domain, Postmark message stream name, SES secret access key). The UI
        gates input fields by provider so users never see the overloading.
      </P>

      <H3>Routes</H3>
      <DataTable
        head={['Method', 'Path', 'Purpose']}
        rows={[
          ['GET',    '/api/email-templates/settings/:venueId',         'Read venue email settings'],
          ['POST',   '/api/email-templates/settings/:venueId',         'Upsert venue email settings (creates row if missing, updates all body fields)'],
          ['PATCH',  '/api/email-templates/settings/:venueId',         'Same as POST — both go through the same upsert helper'],
          ['POST',   '/api/email-templates/preview',                   'Render template with sample merge fields (no send)'],
          ['POST',   '/api/email-templates/send-test',                 'Send real test email through venue provider, no booking. Logged in email_log with template_type suffix _test.'],
          ['GET',    '/api/email-monitoring/summary?venue_id&days',    'One-shot: SendGrid stats + suppression lists + local log totals'],
          ['GET',    '/api/email-monitoring/suppressions/:type',       'Bounces / blocks / spam_reports / invalid_emails'],
          ['DELETE', '/api/email-monitoring/suppressions/:type/:email', 'Owner-only: clear a suppression so retries can flow'],
        ]}
      />

      <H3>Who gets a booking email</H3>
      <P>
        <Mono>processEmailJob()</Mono> (<Mono>jobs/emailWorker.js</Mono>) sends to{' '}
        <Mono>bookings.guest_email</Mono> only, read when the job runs: never the job&apos;s{' '}
        <Mono>guestEmail</Mono> (the enqueuers still send it, unused) and never the linked
        customer&apos;s email. NULL (a staff booking with no email, a walk-in, or an email staff took
        off later; nullable since migration 344) returns <Mono>skipped / no_email</Mono> with no send and
        no <Mono>email_log</Mono> row, for every type. So an email added later gets the reminder still
        queued, and one taken off stops it. A closed booking (status in <Mono>CLOSED</Mono> from{' '}
        <Mono>guestBookingSvc.js</Mono>: cancelled, no-show, checked out) gets no email but its
        cancellation: any other job (the reminder queued when it was made, a late confirmation)
        returns <Mono>skipped / booking_closed</Mono>, judged by the status when the job runs, so a
        booking set back to confirmed is still reminded. A reminder is also skipped when{' '}
        <Mono>reminder_sent_at</Mono> is set. Staff changes send the modification email only when
        the editor&apos;s tick is on (<Mono>notify</Mono>), and a new email can get the confirmation (
        <Mono>send_confirmation</Mono>): Bookings on the phone, Emails on staff changes.
      </P>

      <H3>Reminders follow the start (BK2, 11 Dec 2026)</H3>
      <P>
        <Mono>scheduleReminder(tenantId, booking)</Mono> (<Mono>services/holdBooking.js</Mono>) queues one
        delayed job per booking and start: its id is{' '}
        <Mono>reminderJobId(bookingId, startsAt)</Mono>,{' '}
        <Mono>{"'reminder-' + id + '-' + epoch seconds of the start"}</Mono>, and its data carries{' '}
        <Mono>startsAt</Mono> (ISO). A booking whose start has already begun gets none (staff can book a
        time that has started). Every change of <Mono>starts_at</Mono> (the staff routes, Pepper and the
        guest manage page through <Mono>rescheduleBooking()</Mono>) sets{' '}
        <Mono>reminder_sent_at = NULL</Mono> in its UPDATE and calls{' '}
        <Mono>rescheduleReminder(tenantId, before, after)</Mono> after the commit: the old start&apos;s
        job is removed (best effort, never awaited in the request) and a new one queued when the new
        reminder moment is still ahead; a moment already passed queues none. The worker skips a reminder
        whose <Mono>startsAt</Mono> is not the booking&apos;s start (or is missing) as{' '}
        <Mono>skipped / moved</Mono>, so a job left behind sends nothing, and it sets{' '}
        <Mono>reminder_sent_at</Mono> only{' '}
        <Mono>WHERE starts_at = startsAt</Mono>, so a reminder racing a move doesn&apos;t mark the new
        start as reminded.
      </P>
      <P>
        Merge fields come from the booking row first (<Mono>guest_name</Mono>, <Mono>guest_email</Mono>,{' '}
        <Mono>guest_phone</Mono>, then the customer&apos;s), and <Mono>buildMergeFields()</Mono>{' '}
        (<Mono>emailSvc.js</Mono>) writes <Mono>booking_date</Mono>, <Mono>booking_time</Mono> and{' '}
        <Mono>booking_end_time</Mono> in the venue&apos;s zone (<Mono>venue.timezone</Mono>, which the
        worker&apos;s <Mono>venueForFields</Mono> carries; UTC when missing or unknown), whatever zone the
        server runs in. The template preview and the test send use the sample words, not a booking.
      </P>

      <H3>Monitoring (SendGrid only)</H3>
      <P>
        <Mono>src/services/sendgridSvc.js</Mono> wraps the SendGrid Web API:
        <Mono> getStats</Mono> (daily breakdown), <Mono>getSuppressions</Mono>,
        <Mono> removeSuppression</Mono>, <Mono>pingApiKey</Mono>. <Mono>/email-monitoring</Mono>
        admin page combines the SendGrid data with the local <Mono>email_log</Mono> table
        for a complete &ldquo;what went out / what&apos;s in&rdquo; view. Other providers
        show a graceful banner; local log still works.
      </P>

      <H3>Guest manage page</H3>
      <P>
        SSR page at <Mono>/manage/{`{token}`}</Mono> via <Mono>src/routes/manageBooking.js</Mono>
        + Eta template. Guest authenticates via the <Mono>manage_token</Mono> UUID
        embedded in the email link. Allows modify date/time/covers OR cancel, gated by
        the venue&apos;s <Mono>allow_guest_modify</Mono> /
        <Mono> allow_guest_cancel</Mono> flags.
      </P>

      <H3>Names guests see</H3>
      <P>
        The booking pages name the group by the names rule (<Mono>shared/businessNames.js</Mono>; see
        Business names), read through <Mono>loadBusinessNames(tx, tenantId, {'{ venueId }'})</Mono>{' '}
        (<Mono>services/businessNamesSvc.js</Mono>) inside <Mono>withTenant()</Mono> for the tenant the token,
        slug or venue found. Read live: a change doesn&apos;t wait for Publish. There is no group Site name to read (business names
        pull request 12 dropped <Mono>tenant_site.site_name</Mono>, migration 338), and{' '}
        <Mono>loadBookingByToken()</Mono> / <Mono>loadBookingById()</Mono> carry no group name.
      </P>
      <DataTable
        head={['Where', 'Name']}
        rows={[
          ['Manage page (renderManage())', "siteName = website.name for the booking's venue: its own Site name while it uses its own look, else the Brand name, else the Account name. The h1 (the venue's name only if the group has no name at all), the venue under it, and the tab \"Your booking at <venue> – <siteName>\" (the name left out when it equals the venue's). Escaped by Eta."],
          ['GET /widget-api/venues/lookup?slug=', "site_name = website.name with no venue: the whole site's name (Brand name, else Account name); the slug only for a group with no name at all. Described in /widget-api/openapi.json."],
          ['GET /widget-api/venues/:id', "site_name = website.name for that venue, in the same transaction as its rules; the venue's name only for a group with no name at all."],
        ]}
      />
    </section>
  )
}
