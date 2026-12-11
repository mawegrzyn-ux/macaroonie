// src/pages/help/bookings.jsx
// The Help page's "Managing Bookings" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'bookings'
export const label = 'Managing Bookings'
export const order = 140

// ── BOOKINGS ────────────────────────────────────
export function Section() {
  return (
    <section id="bookings" data-help="">
      <H2>Managing Bookings</H2>
      <P>
        Tap or click any booking tile on the Timeline to open the <strong>Booking Drawer</strong> —
        a panel on the right side of the screen with full details and editing options.
      </P>

      <H3>Editing guest details</H3>
      <P>
        Click <strong>Edit</strong> next to the Guest details section header to change the guest's
        name, email, phone number, or the number of covers. The covers field supports both the ±
        buttons and direct typing — tap the number to type a new value directly. Changes save
        when you click the save button in the drawer header. Empty the email box to take the
        email off (see Bookings with no email).
      </P>

      <H3>Bookings with no email</H3>
      <P>
        A booking made by staff (the office, the phone or Pepper) doesn&apos;t need an email: leave
        the email box empty. A booking with no email gets no emails at all (no confirmation,
        reminder, change or cancellation email), and the booking shows <strong>No email</strong> on
        the phone and in the booking drawer. A walk-in has none.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>An email added later is kept, but no confirmation is sent for it. A reminder still to come goes to it.</li>
        <li>An email taken off later stops every email still to come for that booking.</li>
        <li>Walk-ins and bookings made earlier with a made-up address in place of an email now show <strong>No email</strong> too.</li>
        <li>Guests booking on your website still give their email, as before.</li>
      </ul>

      <H3>Rescheduling or changing the end time</H3>
      <P>
        In the Date &amp; time section of the booking drawer, you will see two pill buttons — one
        showing the start date and time, and one showing the end time. Click either pill to open
        the inline date and time editor:
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li><strong>Date</strong> — click the field to open the OS date picker.</li>
        <li><strong>Start time</strong> — change the booking start time.</li>
        <li><strong>End time</strong> — extend or shorten the booking without affecting the start time.</li>
      </ul>
      <P>
        Once you have made your changes, click the contextual save button that appears in the drawer
        header (e.g. <em>"Move booking"</em> or <em>"Save end time"</em>). The booking is updated
        immediately. Click the start pill again to close the editor without saving.
      </P>
      <InfoBox type="tip">
        Use the end time field when a table is running over — update it so the Timeline reflects
        actual occupancy and staff know the table is still in use.
      </InfoBox>

      <H3>Reassigning a table or combination</H3>
      <P>
        Click <strong>Override</strong> in the Table assignment section. You will see a list of
        all active tables with checkboxes — you can select one table or multiple tables. The
        checkboxes are pre-ticked with the booking's current table assignment so you can see
        exactly what is already assigned and make targeted changes.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>Select a <strong>single table</strong> — the booking moves to that table alone.</li>
        <li>Select <strong>multiple tables</strong> — Macaroonie finds a matching pre-configured combination or creates one automatically. The new combination will also appear in the Tables page for future use.</li>
        <li>Select <strong>Unallocated</strong> at the top of the list to move the booking out of any table assignment. It will appear in the orange Unallocated row on the Timeline and can be dragged to a real table later.</li>
        <li>A warning appears if the selected table(s) cannot seat the booking's party size.</li>
      </ul>
      <P>
        The <strong>Save</strong> button for the override appears at the top of the drawer panel,
        next to the × close button — so it is always visible without scrolling.
      </P>
      <InfoBox type="warn">
        If the booking's cover count exceeds the capacity of the currently assigned table or
        combination, an amber warning is shown in the table section of the drawer — even when
        you are not in table-edit mode. This is a reminder to reassign to a larger table.
      </InfoBox>
      <InfoBox type="tip">
        All save actions (table override, guest details, notes, reschedule) appear in the drawer
        header next to the × button when you are in an edit mode. Click × to close the drawer —
        this does <em>not</em> save. Use the contextual save button (e.g. "Assign T1 + T2",
        "Save notes") to save changes.
      </InfoBox>

      <H3>Booking statuses</H3>
      <DataTable
        head={['Status', 'Tile colour', 'When to use']}
        rows={[
          ['Unconfirmed', 'Orange', 'Guest booked online; you need to call to confirm. Only shown when the "Call to confirm" flow is enabled in Rules.'],
          ['Confirmed', 'Blue', 'Booking is confirmed and expected.'],
          ['Re-confirmed', 'Indigo', 'You have called the guest to reconfirm their attendance. Optional — enable in Rules.'],
          ['Arrived', 'Cyan', 'Guest has arrived at the venue. Set this when the party walks in the door.'],
          ['Seated', 'Green', 'Guest has been shown to their table and is seated.'],
          ['Checked out', 'Grey', 'Guest has finished and left. Table is free. This status is excluded from capacity counts.'],
          ['Cancelled', 'Red (faded)', 'Booking has been cancelled. The slot is released back to availability.'],
          ['No show', 'Grey (faded)', 'Guest did not arrive. The slot is released.'],
        ]}
      />
      <InfoBox type="tip">
        Change status quickly by clicking the status badge in the Bookings list — a dropdown appears inline.
        On the Timeline, click a booking card to open the detail panel and change status there.
      </InfoBox>

      <H3>Operator notes</H3>
      <P>
        Click the notes area at the bottom of the drawer to add or edit internal notes. Notes are
        visible only to staff — they are never shown to guests. Useful for allergy information,
        special occasion details, or follow-up actions.
      </P>

      <H3>Issuing a refund</H3>
      <P>
        If a deposit was taken, a <strong>Deposit</strong> part appears in the drawer with what was paid and
        refunded. Owners and admins press <strong>Refund…</strong>, leave the amount empty for all of it or type
        part, then <strong>Yes, refund</strong>. See Deposits &amp; Payments.
      </P>

      <H3>Bookings on the phone</H3>
      <P>
        The phone app (<strong>ops.</strong> or the Macaroonie Office app) has two booking tiles for
        anyone with the Bookings module. Both open today at the restaurant this phone is on (the one
        it is shared for, or the one picked on Today); the arrows and the day button move the day,
        and Back to today comes back. Changes go through the same bookings as the office Timeline,
        so they show on every screen straight away.
      </P>
      <DataTable
        head={['Tile', 'What it does']}
        rows={[
          ['Timeline', 'A row per table with its bookings as blocks along the day: swipe the times sideways, the table names stay put. It opens at the current time with a red line at now. A booking on several tables is one box across their rows, with the tables it covers (T4 + T5), when those tables are next to each other in the list (the order on the Tables page). When they are apart it is a box per group of neighbouring tables, each with a dashed edge, a link mark and the other tables (also T8): tap any of them for the same booking. Cancelled and no-show bookings are hidden until you tap Show cancelled.'],
          ['Guest list', 'The day\'s bookings by time: covers, table, status and notes, with a red warning sign when the notes mention an allergy or intolerance. A booking on several tables is listed once, with all its tables. Search by name or phone; the chips filter by status (Still to come leaves out cancelled, no-show and checked out). Arrived and Seated sit on each row. The tile shows how many bookings are still on today.'],
        ]}
      />
      <P>
        Tap a booking on either page for its details: time, covers, table, phone (tap to call),
        email (or <strong>No email</strong>), notes and the allergy warning, and the status buttons
        the restaurant uses (see Booking statuses). <strong>Cancelled</strong> and{' '}
        <strong>No show</strong> ask for a second tap. People with Bookings View can look but not
        change.
      </P>
      <InfoBox type="info">
        Every time on the phone is the restaurant&apos;s own clock, wherever the phone is and
        whatever time zone it is set to. A host abroad still sees and types the restaurant&apos;s
        times. The day runs from midnight to midnight at the restaurant, so a booking at 00:30
        is on the next day, and the red line on the timeline is now at the restaurant.
      </InfoBox>

      <H3>Changing a booking from the phone</H3>
      <P>
        With Bookings Manage, the booking&apos;s details end with an <strong>Edit</strong> row of four
        buttons. Each opens in the same panel with its own <strong>Save</strong> and{' '}
        <strong>Cancel</strong>; Save changes the booking as the office booking drawer does, and
        every screen shows the change. If a save is refused, the reason shows under Save and what
        you typed stays. While one is open, tapping the dark area above the panel only puts the
        keyboard away: use Save or Cancel to leave it.
      </P>
      <DataTable
        head={['Button', 'What you can change']}
        rows={[
          ['Guest', 'The name, phone and email. Leave the email empty for no email. The name can\'t be empty.'],
          ['Time', 'The day, the time and the covers. The booking keeps its table and its length, and any time can be picked, as in the office. If the table is taken at the new time it says That table is taken then and nothing changes. A warning shows when the covers are more than the table seats. When the booking moves to another day, the list goes to that day.'],
          ['Table', 'The restaurant\'s tables by section, the booking\'s own ticked. A table someone else has then shows who and when (Ann 19:00). Pick one table and anyone in the way is moved to another table, as when you drag a booking on the Timeline; the panel then lists who moved (Moved: Bob to T5). Tick two or more and Join tables puts the booking on them together, if they are all free then. Unallocated takes it off any table. A locked booking in the way stops the change, with the reason.'],
          ['Notes', 'The staff notes. The guest\'s own notes show above them and can\'t be changed here.'],
        ]}
      />
      <P>
        As in the office, a change from the phone sends the guest no email, and the reminder stays
        at the time it was first set for. A cancelled booking can&apos;t be changed. People with
        Bookings View see the details without the Edit row.
      </P>

      <H3>Making a booking from the phone</H3>
      <P>
        The <strong>+</strong> beside the day opens New booking, with three ways to book at the top:
        <strong> Free times</strong>, <strong>Choose a table</strong> and <strong>Walk-in</strong>.
      </P>
      <DataTable
        head={['Way', 'How it works']}
        rows={[
          ['Free times', 'Pick the restaurant, the day and the covers, then one of the times still free for that many (the same times the office and your website offer). The time and its table are held for a few minutes while you add the guest\'s name, phone, email (optional) and notes; Book confirms it and the list moves to its day. Cancel lets the time go.'],
          ['Choose a table', 'Pick the day, the time (today it starts at the next quarter hour) and the covers, then the table. A table that is busy then shows who has it; tapping it asks again (T4 is busy at 19:00: Ann (2). Tap again to book it anyway). Tick two or more tables to join them. Then the guest\'s name, phone, email (optional) and notes, and Book. It is booked as Manual allocation: opening times, party sizes and the booking cutoff are not checked.'],
          ['Walk-in', 'For today, now (the restaurant\'s time, shown at the top and kept up to date while you pick; Seat now books the time you tap it). Pick the covers and the table: free tables come first, and a busy one asks again. A name and phone are optional (the name is Walk In when left empty), and there is no email. Seat now makes the booking already Seated.'],
        ]}
      />

      <H3>Free if others move</H3>
      <P>
        Under Free times, a second group of times in amber, <strong>Free if others move</strong>, shows
        times that have room but no free table that fits, where moving other bookings to other tables
        would free a set of joined tables for the party. Your website&apos;s booking widget moves
        bookings the same way, within the same limits.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>The first tap on an amber time says other bookings will move; tap <strong>Tap again to move them and hold it</strong> to go ahead.</li>
        <li>The other bookings are moved at once and the time is held. The phone doesn&apos;t list who moved; they show on their new tables in the lists.</li>
        <li>They stay moved even if you then cancel the new booking: the guest form says so.</li>
        <li>If the time has come free since the list was shown (someone cancelled), nobody is moved and the time is simply held.</li>
        <li>If the time has gone since the list was shown, it says No longer free, pick another time, and the times reload.</li>
        <li>A time is offered only when everyone in the way can move to another table at the same time. So never when someone there has arrived or is seated, a booking there is locked, or a time on those tables is being held for someone. You see fewer amber times than before.</li>
        <li>If the bookings in the way change as you tap (one is seated, moved or changed), or a table they would move to is being booked at that moment, nobody moves and it says The other bookings can no longer be moved: pick the time again, and the times reload. On your website the guest is told no tables are available for that time.</li>
      </ul>

      <H3>Viewing all bookings</H3>
      <P>
        The <strong>Bookings</strong> page in the sidebar shows a searchable, filterable list of
        all bookings across all dates — useful for looking up a specific guest or reference number.
      </P>
    </section>
  )
}
