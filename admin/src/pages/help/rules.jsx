// src/pages/help/rules.jsx
// The Help page's "Booking Rules" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, DataTable } from './parts.jsx'

export const id = 'rules'
export const label = 'Booking rules'
export const order = 100

// ── RULES ───────────────────────────────────────
export function Section() {
  return (
    <section id="rules" data-help="">
      <H2>Booking rules</H2>
      <P>
        <strong>Booking rules</strong> (under Venues) are one venue&apos;s: pick it in the bar at the top. The
        page reads as sentences with the numbers in boxes, and the line under its name says what they come to.
        Each part has its own <strong>Save</strong>, which says <strong>Not saved yet</strong> until you press
        it and <strong>Saved</strong> after.
      </P>

      <H3>When guests can book</H3>
      <DataTable
        head={['The sentence', 'What it does']}
        rows={[
          ['Each booking lasts … minutes', 'How long a table is kept for a booking. One booking can be made longer or shorter from the Timeline or its panel.'],
          ['Then leave … minutes before the next booking on that table', 'Time to clear and lay the table.'],
          ['Guests can book online for … to … people', 'The party sizes offered online. A bigger party is asked to get in touch.'],
          ['from … to … days ahead', 'How soon and how far ahead guests can book. 0 is today.'],
          ['until … minutes before the time', 'When online booking closes for a time. With 30, nobody can book 19:00 online after 18:30.'],
          ['A guest has … minutes to finish booking', 'How long the table is held while a guest fills in the form or pays a deposit. After that it is offered to others. 5 suits most places.'],
          ['Guests can book online after doors close', 'Off: times from Doors close on (Booking hours) aren\'t offered online.'],
        ]}
      />
      <P>
        These are for guests. Staff can go past every one of them: see Booking past the usual limits, under
        Managing Bookings.
      </P>

      <H3>Joining tables</H3>
      <P>
        <strong>Joining tables</strong> says which tables Macaroonie may join by itself when a party needs
        more seats than one table has: tables from different sections, and tables that aren&apos;t next to
        each other. Both are off to start with. Tables you put under Tables that join, on the Tables page, are
        used for a booking dragged on the Timeline either way.
      </P>

      <H3>Confirming bookings</H3>
      <P>
        The steps staff can mark on a booking, each one on or off:
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li><strong>Ring each guest to confirm</strong>: new bookings start as Not confirmed until someone rings and marks them Confirmed.</li>
        <li><strong>Mark who you rang the day before</strong>: adds Re-confirmed, for a guest who said again that they are coming.</li>
        <li><strong>Mark guests as Arrived</strong>: adds Arrived, between Confirmed and Seated. Off if you seat guests as they come in.</li>
      </ul>

      <H3>Deposits</H3>
      <P>
        Asking guests for a card when they book online, by party size and time: see Deposits &amp; Payments.
      </P>
    </section>
  )
}
