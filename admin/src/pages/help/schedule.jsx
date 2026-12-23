// src/pages/help/schedule.jsx
// The Help page's "Booking hours" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'schedule'
export const label = 'Booking hours'
export const order = 80

// ── SCHEDULE ────────────────────────────────────
export function Section() {
  return (
    <section id="schedule" data-help="">
      <H2>Booking hours</H2>
      <P>
        <strong>Booking hours</strong> says when guests can book at a venue: the usual week on the left, and
        the closed days and special hours that take its place on their dates on the right. The line under the
        page&apos;s name sums it up, for example <strong>No bookings on Mondays. Next closed: Christmas, Fri 25
        Dec to Sat 26 Dec.</strong>
      </P>

      <H3>Closing or changing one date</H3>
      <P>
        Press <strong>Close a day</strong>, give it a name (Christmas, a private party) and its first and last
        day. For a day that opens at other times, take the tick off <strong>Closed to bookings</strong> in the same form, then add its times.
        See Closed days and special hours.
      </P>

      <H3>Opening or closing a day of the week</H3>
      <P>
        The switch beside a day opens or closes it <strong>every week</strong>. Switching a day off asks
        first: guests can&apos;t book that day until you switch it back on, except on special days with their
        own times for it. Bookings already made stay, and the day&apos;s times are kept for when you switch it
        back on. Switching on saves at one tap.
      </P>
      <InfoBox type="warn">
        To close one date, leave the switch on and press <strong>Close a day</strong>.
      </InfoBox>

      <H3>Sittings</H3>
      <P>
        A day&apos;s times are its sittings, such as Lunch from 12:00 to 15:00 and Dinner from 18:00 to 21:30.
        Press <strong>Add times</strong>, or the pencil on one to change it:
      </P>
      <DataTable
        head={['Box', 'What it is']}
        rows={[
          ['First booking, Last booking', 'The first and the last time a guest can book. A booking at the last time still gets its full length.'],
          ['Guests at each time', 'How many guests may book each time, across all tables. Empty: no limit.'],
          ['Doors close', 'If earlier than the last booking would end. Guests aren\'t offered times from then on online, unless Booking rules let them.'],
          ['Name', 'Shown to staff, as the heading on the Bookings page.'],
        ]}
      />
      <P>
        <strong>A time every …</strong> on the day&apos;s row is how far apart the times are: with 30 minutes,
        18:00, 18:30, 19:00. How long each booking lasts is in Booking rules.
      </P>

      <H3>Fewer guests at one time</H3>
      <P>
        To take fewer guests at one time, press <strong>Guests by time</strong> on a sitting and type a number
        beside that time. 0 takes the time off. Empty means the sitting&apos;s own number.
      </P>

      <H3>Copying a day or a venue</H3>
      <P>
        The copy button on a day&apos;s row fills it from another day. <strong>Copy a venue</strong> at the top
        takes another venue&apos;s whole week: the hours here are replaced, and closed days and special hours
        stay.
      </P>

      <H3>Who sees a change</H3>
      <P>
        Guests see new hours straight away. Timeline and Bookings pages that are open show them by themselves,
        and say why a day is closed.
      </P>
    </section>
  )
}
