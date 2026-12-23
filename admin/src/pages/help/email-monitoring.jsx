// src/pages/help/email-monitoring.jsx
// The Help page's "Email Monitoring" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'email-monitoring'
export const label = 'Email Monitoring'
export const order = 470

// ── EMAIL MONITORING ─────────────────────────────
export function Section() {
  return (
    <section id="email-monitoring" data-help="">
      <H2>Email Monitoring</H2>
      <P>
        The <strong>Email monitor</strong> page (in the menu, under the Emails section)
        shows what a venue is sending and what&apos;s being blocked at the SendGrid
        gateway. Pick the venue at the top; the page opens on your first venue. It&apos;s
        split into two sections.
      </P>

      <H3>One venue or every venue</H3>
      <P>
        With a venue picked, the sent and failed figures and the send log are that
        venue&apos;s own emails: those for its bookings and for its online orders. Pick{' '}
        <strong>Every venue</strong> for the whole group. The send log then has a Venue
        column, and it also lists the emails that belong to no venue, such as the test
        emails sent from the email designer or the Widget test page (shown as{' '}
        <em>No venue</em>). Those are counted and listed only under Every venue, never at
        a venue.
      </P>
      <P>
        SendGrid&apos;s figures and the suppression lists are read with the venue&apos;s own
        SendGrid key (Email Templates, Settings), and they are that key&apos;s whole SendGrid
        account, not only this venue&apos;s emails. If several venues share one key, each shows
        the same figures and lists, and they include test emails sent with that key, which the
        send log lists only under Every venue. A venue with no key of its own shows no SendGrid
        figures: its emails go out through Macaroonie&apos;s own account, which this page
        doesn&apos;t show. Every venue shows only the send log and its sent and failed figures.
        Pick a venue to see the rest.
      </P>

      <H3>What went out</H3>
      <P>
        Aggregate stats from the venue key&apos;s SendGrid account for the selected window
        (last 7 / 30 / 90 days): requested, delivered, opens, clicks, bounces, spam reports,
        plus delivery / open / bounce rates. The Sent and Failed cards beside them count this
        venue&apos;s own emails in Macaroonie&apos;s log, so with a shared key the two sets of
        cards measure different things: don&apos;t expect them to match.
      </P>
      <P>
        Below the cards is a daily breakdown table (one row per day) and the local send
        log — every email Macaroonie tried to send, newest first, with status, recipient,
        subject, and provider. It shows the newest 100: tap <strong>Show more</strong> under
        it for the 100 before those, as many times as you need. Refresh reads the figures and
        the log again. Cross-reference the two: if a row in the local log shows
        &ldquo;sent&rdquo; but the recipient claims they didn&apos;t receive it, look
        for their address in the Bounces and Blocks lists below, then at the SendGrid
        bounces column for that day (the whole account&apos;s count).
      </P>

      <H3>What&apos;s in (suppressions)</H3>
      <P>
        Four lists showing addresses the venue key&apos;s SendGrid account is currently
        blocking. Each list is the whole account&apos;s, so removing an entry lets mail through
        to that address from every venue that uses the key:
      </P>
      <DataTable
        head={['List', 'Meaning', 'When to remove']}
        rows={[
          ['Bounces',        'Recipient mailbox rejected the message (usually invalid address or full mailbox).', 'Once the recipient confirms the issue is fixed.'],
          ['Blocks',         'ISP blocked our IP or content (looks like spam to them).', 'After contacting the ISP or modifying email content.'],
          ['Spam reports',   'Recipient marked one of our emails as spam.', 'Only with the recipient\'s explicit re-opt-in.'],
          ['Invalid emails', 'Address malformed at SendGrid validation (typo, missing @, etc.).', 'Never — fix the source data.'],
        ]}
      />
      <P>
        Hover an entry → trash icon appears (owner only) → click to remove and let
        future emails to that address through. Useful when a guest&apos;s mailbox was
        temporarily full and they&apos;re asking why they&apos;re not getting reminders.
      </P>

      <InfoBox type="info">
        Monitoring currently shows SendGrid data only. If your venue uses Postmark,
        Mailgun, or SES, this page shows a banner explaining that monitoring isn&apos;t
        wired up for that provider yet — but the local send log still works.
      </InfoBox>
    </section>
  )
}
