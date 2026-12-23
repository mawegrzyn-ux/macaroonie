// src/pages/help/manual-booking.jsx
// The Help page's "Manual Booking" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'manual-booking'
export const label = 'Manual Booking'
export const order = 130

// ── MANUAL BOOKING ──────────────────────────────
export function Section() {
  return (
    <section id="manual-booking" data-help="">
      <H2>Manual Booking</H2>
      <P>
        The standard <strong>+ New booking</strong> flow finds a free table for the chosen date, time
        and covers. Sometimes you need a particular table, or a day the schedule has closed — for
        example, a VIP seated at a reserved table, or a booking made during a closed period. Use{' '}
        <strong>Manual allocation</strong> for these cases.
      </P>

      <H3>Times in New booking</H3>
      <P>
        Pick the covers (the 1 to 8 buttons, or any party up to 99 with the minus and plus buttons or
        by tapping the number), then a time. Every time of the day with a free table for that many is
        listed, today from now on, in three groups:
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li><strong>The times</strong>: inside every usual limit, each with the table it would get.</li>
        <li><strong>Past the usual limits</strong>: amber, with a !. Pick one and the amber box says what it goes past (a blocked time, inside the cutoff, a party over the usual size).</li>
        <li><strong>Free if others move</strong>: no table is free, but moving other bookings would free joined tables. Each names who would move and where (see Free if others move in Managing Bookings).</li>
      </ul>
      <P>
        <strong>Continue</strong> holds the time and its table while you add the guest. If a save is
        refused, the reason shows in red under the buttons; when the time was taken since the list was
        shown, the times load again too. Picking another time clears it. On a closed day, or when every
        time has passed, it says so: use Manual allocation.
      </P>

      <H3>How to create a manual booking</H3>
      <ol className="space-y-2 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li>Tap the <strong>round + button</strong> at the bottom-right of the Timeline — <em>or</em> click any empty cell on the canvas (which opens the manual allocation screen directly with that time pre-filled).</li>
        <li>Select the number of covers on the slot-selection screen.</li>
        <li>Instead of picking a time slot, click the <strong>Manual allocation</strong> button (amber, next to Continue).</li>
        <li>In the Manual allocation panel, set the <strong>date</strong> and <strong>time</strong> freely — any date or time (to the minute) is valid regardless of your schedule. The time is the restaurant&apos;s clock, whatever time zone this device is set to.</li>
        <li>Select the <strong>table(s)</strong> for this booking. Tables that already have a booking at the chosen time are shown with a <strong>Booked</strong> badge — but you can still select them if needed (you are overriding the system).</li>
        <li>If no specific table is needed, tick <strong>Unallocated</strong> instead. The booking will appear in the Unallocated row on the Timeline and can be dragged to a table later.</li>
        <li>Click <strong>Continue to guest details</strong>, fill in the guest's name (the email is optional: leave it empty for no email), then confirm.</li>
      </ol>
      <P>
        On the phone, New booking&apos;s <strong>Choose a table</strong> and <strong>Walk-in</strong> are
        Manual allocation too (see Bookings on the phone under Managing Bookings).
      </P>

      <InfoBox type="warn">
        Manual allocation goes past the schedule, party size, covers limit, cutoff and booking-window
        rules: the amber box above Book lists the ones this booking goes past before you save. It will
        not prevent double-booking a table — the system trusts the operator's judgement. Use with care.
      </InfoBox>

      <H3>The amber box in New booking</H3>
      <P>
        Every step of the office&apos;s <strong>+ New booking</strong> names the usual limits the
        booking goes past, in an amber box above its buttons (the list is under Booking past the usual
        limits in Managing Bookings):
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li><strong>The slot step</strong>: for the time picked and the covers, for example 8 people at a restaurant whose guests book 1 to 6 (the amber times are the ones with lines).</li>
        <li><strong>The guest step</strong>: again when you change the covers there.</li>
        <li><strong>Manual allocation</strong>: for its date, time and covers, with the table lines (the party outside what the tables seat, tables that aren&apos;t one of your combinations).</li>
      </ul>
      <P>
        While there are lines, the confirm button reads <strong>Book past the limits</strong> and{' '}
        <strong>Walk In</strong> reads <strong>Walk In past the limits</strong>. They wait a moment while
        the box is worked out.
      </P>

      <H3>Multiple tables in a manual booking</H3>
      <P>
        You can select more than one table in the manual allocation panel. If a combination already exists
        for those exact tables, it will be used. If not, a new combination is automatically created and
        named after the selected tables (e.g. "T1 + T2"). The combination appears in the Timeline as a
        single spanning tile across all member table rows.
      </P>

      <H3>Walk In bookings</H3>
      <P>
        For guests who arrive without a booking, click <strong>+ New booking</strong>, pick the covers
        and a time, and click <strong>Walk In</strong> instead of Continue; or click{' '}
        <strong>Manual allocation</strong>, pick the tables and click <strong>Walk In</strong> there.
        The booking is made at once, already Seated, named Walk In, with no guest details needed.
        On a Free if others move time, Walk In moves the bookings in the way too, and the window then
        says who was moved before you tap <strong>Done</strong>.
        A walk-in is someone at the door now, so a time more than 30 minutes from now, either way, asks
        first: <strong>Yes, seat them</strong> makes the booking, <strong>Back</strong> makes nothing.
        To book a guest for later, use <strong>Continue</strong>.
      </P>
      <P>
        It is marked as a walk-in: a green <strong>Walk-in</strong> label shows by it on the Timeline,
        the Bookings list, the drawer and the phone, and it stays a walk-in if you then add the
        guest&apos;s name. Its status can be updated as normal. A walk-in has no email, so it gets
        no emails and shows <strong>No email</strong>.
      </P>
    </section>
  )
}
