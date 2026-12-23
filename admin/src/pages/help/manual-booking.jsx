// src/pages/help/manual-booking.jsx
// The Help page's "New booking" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, DataTable } from './parts.jsx'

export const id = 'manual-booking'
export const label = 'New booking'
export const order = 130

// ── MANUAL BOOKING ──────────────────────────────
export function Section() {
  return (
    <section id="manual-booking" data-help="">
      <H2>New booking</H2>
      <P>
        <strong>New booking</strong>, at the top right of Bookings and of the Timeline, is one window: when and
        where on the left, the guest on the right, and the booking read back beside the button, for example{' '}
        <strong>Thursday 24 December, 19:00 to 20:30, 4 guests, table 7</strong>. Read that to the caller, then
        press <strong>Book</strong>. Under it, what is still missing: a time, a table or a name.
      </P>

      <H3>The three ways to book</H3>
      <DataTable
        head={['At the top', 'Use it for', 'How it works']}
        rows={[
          ['Free times', 'Most bookings', 'Pick the day and how many guests (1 to 8, or type a bigger number), then one of the times. Macaroonie picks the table. The time is kept for a few minutes while you add the guest, and let go if you close the window.'],
          ['Choose the table', 'A certain table, or a day or time guests can\'t book', 'Type any time and tap the table, or several to join them. Each says how many it seats and whether it is free, or who has it. A table someone has asks for a second tap. No table yet books them with no table yet.'],
          ['Walk-in now', 'Someone at the door', 'Tap how many and where they sit: free tables come first. They are marked as seated straight away. A name and phone are optional.'],
        ]}
      />
      <P>
        Tapping an empty place on the Timeline opens the window on <strong>Choose the table</strong> with that
        table and time in.
      </P>

      <H3>Times in New booking</H3>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li><strong>Free times</strong>: a table is free and no rule is broken.</li>
        <li><strong>Free, but breaks a booking rule</strong>: yellow. Pick one and the box above the button says which rule.</li>
        <li><strong>Free if others move</strong>: moving other bookings would free joined tables. Each says who would move and where, and asks first (see Free if others move, under Managing Bookings).</li>
      </ul>
      <P>
        Today&apos;s list starts at the time running now. When a time was taken while you were choosing it says
        so and the times load again. A line says when the booking would end after the last booking time or after
        the doors close.
      </P>

      <H3>When a booking breaks a rule</H3>
      <P>
        Staff can book past every rule guests are held to. <strong>This breaks a booking rule</strong>, above
        the button, names each one, and the button reads <strong>Book anyway</strong> (or{' '}
        <strong>Seat them anyway</strong>). The list of lines is under Booking past the usual limits, in
        Managing Bookings.
      </P>

      <H3>The guest</H3>
      <P>
        Only a name is needed. As you type a name, phone or email, <strong>Been here before?</strong> lists the
        people it could be: tap one to fill the rest in. With an email the guest is sent the confirmation. With
        only a phone number they are kept in Customers, so you can find them again.
      </P>
      <P>
        At a venue that rings each guest (Booking rules, Confirming bookings), tick{' '}
        <strong>Not confirmed yet</strong> for a booking someone still has to say yes to.
      </P>

      <H3>After you book</H3>
      <P>
        A green line at the top of the page says what was booked: who, the day and time, how many and which
        table. <strong>Show it</strong> opens it, going to its day when that is another one.
      </P>

      <H3>Multiple tables in a manual booking</H3>
      <P>
        Tap several tables under <strong>Choose the table</strong> to join them. When they aren&apos;t one of
        your joins yet they are added to Tables that join, named after the tables (T1 + T2). The Timeline shows
        the booking as one tile across them.
      </P>

      <H3>Walk In bookings</H3>
      <P>
        A walk-in is someone at the door now: it is booked at the time you press the button and marked as
        seated. It has a green <strong>Walk-in</strong> label, and stays a walk-in if you add a name later. To
        put in someone who sat down earlier, use <strong>Choose the table</strong> with that time, then mark the
        booking as seated.
      </P>
    </section>
  )
}
