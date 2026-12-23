// src/pages/help/schedule-exceptions.jsx
// The Help page's "Closed days and special hours" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, DataTable } from './parts.jsx'

export const id = 'schedule-exceptions'
export const label = 'Closed days and special hours'
export const order = 90

// ── SCHEDULE EXCEPTIONS ─────────────────────────
export function Section() {
  return (
    <section id="schedule-exceptions" data-help="">
      <H2>Closed days and special hours</H2>
      <P>
        On the right of <strong>Booking hours</strong>: dates that don&apos;t follow the usual week. Bank
        holidays, a private party, shorter hours in January.
      </P>
      <DataTable
        head={['Kind', 'What happens on its dates']}
        rows={[
          ['Closed', 'Guests can\'t book. The Timeline and Bookings say so, with its name.'],
          ['Special hours', 'The days you give their own times use those. The other days keep the usual week\'s.'],
        ]}
      />

      <H3>Adding one</H3>
      <ol className="list-decimal list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1.5">
        <li>Press <strong>Close a day</strong> at the top of Booking hours.</li>
        <li>Give it a name, its first and its last day, and say whether it is closed or has special hours.</li>
        <li>Priority only matters when two cover the same date: the higher number wins, then the one with fewer days.</li>
        <li>Save. It shows on the right, the soonest first. The ones that are over fold away under the list.</li>
      </ol>

      <H3>Guests already booked on a closed day</H3>
      <P>
        Closing a day doesn&apos;t cancel the bookings already on it. The card says how many there are and for
        how many guests, with a button to see them in Bookings: ring the guests, then cancel each booking.
      </P>

      <H3>Special hours</H3>
      <P>
        On a card with special hours press <strong>Set its hours</strong>. Switch on each day that has its own
        times and add them, as for the usual week. Switching a day on asks first, because from then on it has
        only its own times: guests can&apos;t book it on these dates until you add some. Switching one off
        closes that day on these dates; it doesn&apos;t go back to the usual week.
      </P>

      <H3>Taking one away</H3>
      <P>
        The bin on its card asks once more. Its dates then go back to the usual week, or to another special day
        that covers them. Bookings already taken stay.
      </P>
    </section>
  )
}
