// src/pages/help/email-monitoring.jsx
// The Help page's "Emails sent" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'email-monitoring'
export const label = 'Emails sent'
export const order = 470

// ── EMAIL MONITORING ─────────────────────────────
export function Section() {
  return (
    <section id="email-monitoring" data-help="">
      <H2>Emails sent</H2>
      <P>
        <strong>Emails sent</strong> (Brand &amp; web, under Emails) answers one question: did they arrive? It says how
        many went and how many failed, and names each one that didn&apos;t, with why. Pick 7, 30 or 90 days at the top.
        The page is about the venue in the bar; <strong>Every venue</strong>, beside it, is the whole group.
      </P>

      <H3>Didn&apos;t arrive</H3>
      <P>
        Each email that failed or bounced, once, however many times it was tried: what it was, who to, and why in plain
        words, with what the email service said under it. <strong>Sent on a later try</strong> means it got there in the
        end, and you needn&apos;t do anything. If there are more than the page has read so far,{' '}
        <strong>Look further back</strong> reads on.
      </P>
      <DataTable
        head={['It says', 'What to do']}
        rows={[
          ['That isn\'t an address that gets email', 'The guest\'s address is misspelt. Put it right on their booking and send it again.'],
          ['The email service didn\'t accept the key or password', 'Put the key right in Emails, Settings. Every email from that venue fails until you do.'],
          ['The email service hasn\'t approved the address your emails come from', 'Approve the address with the service, or change it in Emails, Settings.'],
          ['The email service has no key', 'Add it in Emails, Settings. Nothing goes out until you do.'],
          ['The email service\'s limit was reached', 'It takes more later, or on a bigger plan.'],
          ['This address is blocked', 'An earlier email to it bounced or was marked as spam. See Addresses that get nothing.'],
          ['The email service couldn\'t be reached', 'Nothing: it is tried again by itself.'],
        ]}
      />

      <H3>Every email</H3>
      <P>
        Everything Macaroonie sent or tried to, newest first, 100 at a time: <strong>Show more</strong> gets the 100
        before those. At a venue it is the emails for its bookings and its online orders. Under{' '}
        <strong>Every venue</strong> each says which venue it was for, and the ones that belong to none are there too
        (<em>No venue</em>): the tests sent from Emails or from Try the booking widget. <strong>Not sent</strong> is an
        email that was no longer needed, as the booking had started: a confirmation for a guest already seated, say.
      </P>

      <H3>What SendGrid says</H3>
      <P>
        With a SendGrid key of its own (Emails, Settings), a venue also shows how many emails arrived, were opened and
        were tapped, and how many bounced or were marked as spam. <strong>Day by day</strong> has the same for each day.
        These are everything sent with that key, not only this venue&apos;s emails: venues that share a key show the same
        figures, tests included, so don&apos;t expect them to match the ones at the top.
      </P>

      <H3>Addresses that get nothing</H3>
      <P>
        SendGrid stops sending to an address once an email to it goes wrong. If a guest says they get nothing, look for
        them here. An owner can tap <strong>Unblock</strong>, then <strong>Yes, send to it again</strong>, once the guest
        has put it right. That lets emails through from every venue that uses the key.
      </P>
      <DataTable
        head={['List', 'Meaning', 'When to unblock']}
        rows={[
          ['Bounced',        'The mailbox sent an email back: a wrong address, or a full mailbox.', 'Once the guest says it works again.'],
          ['Refused',        'The guest\'s mail company turned an email away.', 'After asking them, or changing what the email says.'],
          ['Marked as spam', 'The guest said an email was spam.', 'Only when they ask for your emails again.'],
          ['Not an address', 'There is no such address.', 'Never: put the address right on the booking.'],
        ]}
      />

      <InfoBox type="info">
        A venue that sends through Macaroonie&apos;s account, or through Postmark, Mailgun, Amazon SES or its own mail
        server, has no SendGrid figures or blocked addresses here. What went, what failed and why still show.
      </InfoBox>
    </section>
  )
}
