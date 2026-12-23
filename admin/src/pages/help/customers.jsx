// src/pages/help/customers.jsx
// The Help page's "Customers & GDPR" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'customers'
export const label = 'Customers & GDPR'
export const order = 150

// ── CUSTOMERS & GDPR ────────────────────────────────
export function Section() {
  return (
    <section id="customers" data-help="">
      <H2>Customers &amp; GDPR</H2>
      <P>
        <strong>Customers</strong> holds the people who have booked, ordered online or been added by hand,
        for the whole group. The line under the page&apos;s name says how many there are, or how many match
        what you typed.
      </P>

      <H3>Searching for a customer</H3>
      <P>
        Type part of a name, a phone number or an email. A phone number is found however it is typed:
        0770 090 0111, 07700900111 and +44 7700 900111 are the same number, and the last few digits are
        enough. <strong>Newsletter</strong> shows only the people who get it, and the list on the right puts
        the latest, the most visits, the newest or the names first. Tap a person to open them: beside the
        list on a wide screen, over it on a tablet.
      </P>

      <H3>Customer profile</H3>
      <P>
        Under the name you see how often they have been, for example <strong>12 visits, 1 no show. Next: Fri
        8 Jan, 19:00.</strong> A visit is a booking whose time has passed and that wasn&apos;t cancelled or a
        no show, plus the visits you counted before Macaroonie. Then their phone, email and the note for
        staff (<strong>Change</strong> edits them), their bookings (tap one to open it), any fields of your
        own, the newsletter and their data.
      </P>

      <H3>Adding people</H3>
      <P>
        People are added by themselves when they book or order. <strong>Add a customer</strong> adds one by
        hand. <strong>Bring in a list</strong> takes a CSV file from your last system, or lines you paste:
        name, email, phone, notes, visits (phone before email works too). It says how many people it found
        before you press the button. Someone with the same email is brought up to date, not added twice.
      </P>

      <H3>How bookings are linked to a customer</H3>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>A booking with an email is linked to the customer with that email, who is made if there
          is none yet. A booking taken without a phone number keeps the phone the customer already
          has.</li>
        <li>A booking staff take with a phone and no email is linked to the customer with that number (the
          last 10 digits are compared). With no such customer one is made, under the name on the booking, so
          a regular who books by phone can have a note too. When two customers share the number nobody is
          linked: add the email instead.</li>
        <li>A walk-in with no name makes no customer, and neither does a booking a guest makes online with
          no email.</li>
        <li>When staff give a booking a new email, it is linked to the customer with that email, who is left
          as they are. With no such customer, one is made from the booking.</li>
        <li>Taking the email off a booking keeps its link, so the customer&apos;s data still covers it.
          Changing the phone on a linked booking keeps the link too.</li>
        <li>Linking sends the guest nothing.</li>
      </ul>

      <H3>Customer search while taking a booking</H3>
      <P>
        As you type a name, phone or email in New booking, or when you change a booking&apos;s guest,{' '}
        <strong>Been here before?</strong> lists the people it could be. Tap one to fill in their name, phone
        and email.
      </P>

      <H3>GDPR — Exporting a customer's data</H3>
      <P>
        If a customer requests a copy of all personal data held about them (a Subject Access Request
        under GDPR), open them on the Customers page and press{' '}
        <strong>Everything we hold</strong>. This downloads a file containing their
        contact details and the full history of their bookings with your venue.
      </P>

      <H3>GDPR — Anonymising a customer</H3>
      <P>
        If a customer requests that their personal data be deleted (a Right to Erasure request under
        GDPR), open them and press <strong>Forget them</strong>. It says what will go and asks before
        anything changes.
      </P>
      <P>
        Anonymisation <strong>replaces</strong> all identifying information — name, email, phone, and
        notes — with placeholder values. All their linked bookings are also anonymised. The records
        themselves are retained for audit and financial purposes, but no personal information remains.
        This process cannot be undone.
      </P>
      <InfoBox type="warn">
        Anonymisation is permanent and irreversible. Once confirmed, the customer's personal details
        cannot be recovered. Only proceed when you have received a valid erasure request.
      </InfoBox>
      <H3>Deleting a test customer</H3>
      <P>
        Owners also see <strong>Delete</strong> beside it, for clearing out test and demo records. It asks
        first. The customer record goes for good, but
        their bookings, online orders and loyalty membership stay, no longer linked to it, and still show
        the name and contact details written on them. For a real guest asking to be forgotten, use{' '}
        <strong>Forget them</strong> instead: that removes their details everywhere.
      </P>
      <P>
        Anonymising also covers the customer&apos;s online orders: name, email, phone, notes and
        allergy information are removed, and they come off the newsletter. The export includes
        their online orders and what they agreed to at checkout.
      </P>
      <P>
        It covers Pepper too: their name, email and phone are taken out of Pepper&apos;s chats,
        the website chat and Pepper&apos;s Activity, and a chat they were in is closed (see
        Pepper → Guests&apos; details in Pepper&apos;s chats).
      </P>

      <H3>Newsletter</H3>
      <P>
        Guests join your newsletter by ticking the optional newsletter box when they order online.
        A newsletter icon shows next to them in the list, and <strong>Newsletter</strong> above it
        shows only them. A customer&apos;s page shows when and how they asked for it.
      </P>
      <P>
        If someone asks to stop receiving it, open them and tap{' '}
        <strong>Take them off</strong>, then <strong>Yes, take them off</strong>. Staff can&apos;t
        subscribe anyone: only the guest can, so you always have their own agreement. Ordering
        again without ticking the box does not unsubscribe them.
      </P>
    </section>
  )
}
