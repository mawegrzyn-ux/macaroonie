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

      <H3>Booking past the usual limits</H3>
      <P>
        Staff can book, and change a booking, past the limits your guests are held to online: any
        day, any time, any party size. Before you save, an amber box,{' '}
        <strong>Past the usual limits</strong>, lists each limit the booking goes past, and the button
        reads <strong>Book past the limits</strong> or <strong>Save past the limits</strong>. Nothing is
        refused for a limit: the box is there so you know before you save. This is the same in the
        office, on the phone and with Pepper (which asks you first). A table someone else has at that
        time still can&apos;t be taken twice.
      </P>
      <DataTable
        head={['The box says', 'Why']}
        rows={[
          ['Closed on Fri 25 Dec in the schedule', 'The day is closed in the schedule (a closed day or a closure).'],
          ['Mon 21 Dec is outside the booking window (guests book 0 to 60 days ahead)', 'Guests can\'t book that far ahead, or that soon (Rules).'],
          ['19:10 isn\'t one of the booking times, or 23:00 is outside the booking times (12:00 to 14:00, 18:00 to 21:30)', 'Not one of the times your website offers.'],
          ['12:30 is blocked in the schedule', 'The time is set to 0 covers in the schedule.'],
          ['After the 21:00 doors close for online bookings', 'At or after the sitting\'s doors close, when your website stops taking bookings (Rules).'],
          ['Inside the 60-minute booking cutoff, or 19:00 has already passed', 'Too close to the time for guests to book, or the time has begun.'],
          ['8 people is over the usual 1 to 6 per booking', 'The party is outside the sizes guests can book (Rules).'],
          ['Over the 19:00 covers limit (2 covers left)', 'The time\'s covers limit would be passed.'],
        ]}
      />
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>Picking tables adds two more lines: <strong>6 people at T4, which seats 2 to 4</strong> when the party is outside what the table seats (for joined tables, only a party over what they seat together: <strong>9 people at T4 + T6, which seats 8</strong>), and <strong>T4 + T6 isn&apos;t one of the venue&apos;s combinations: it is added to them</strong> when the tables picked aren&apos;t one of your combinations (they are joined, and the new combination shows on the Tables page).</li>
        <li>A walk-in only names a closed day, a blocked time, the party size and the covers limit: the other limits are about booking ahead.</li>
        <li>Changing a booking names only what the change goes past: a new time its time limits, new covers the party size and the covers limit. Its own covers are left out of the covers limit.</li>
        <li>Save waits a moment while the box is being worked out, so you never save before you have seen it.</li>
        <li>If the limits can&apos;t be checked (no connection, or the venue is switched off), the box says <strong>Couldn&apos;t check the usual limits</strong> with a <strong>Check again</strong> button, and the button reads <strong>Save past the limits</strong>: you can still save, knowing the limits weren&apos;t checked.</li>
        <li>On New booking, the time you are holding counts as yours: its covers are not counted against the covers limit, so a party that fits is never named over it.</li>
      </ul>

      <H3>Editing guest details</H3>
      <P>
        Click <strong>Edit</strong> next to the Guest details section header to change the guest's
        name, email, phone number, or the number of covers. The covers field supports both the ±
        buttons and direct typing — tap the number to type a new value directly. Changes save
        when you click the save button in the drawer header. Empty the email box to take the
        email off (see Bookings with no email). Covers past the usual party sizes, or past the
        time&apos;s covers limit, show the amber box and Save reads <strong>Save past the limits</strong>.
      </P>

      <H3>Bookings with no email</H3>
      <P>
        A booking made by staff (the office, the phone or Pepper) doesn&apos;t need an email: leave
        the email box empty. A booking with no email gets no emails at all (no confirmation,
        reminder, change or cancellation email), and the booking shows <strong>No email</strong> on
        the phone and in the booking drawer. A walk-in has none.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>An email added later is kept. On a booking still to come, a tick shows, <strong>Send the booking confirmation to the new address</strong>, on unless you take it off: the confirmation then goes to the new address. A reminder still to come goes to it too.</li>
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
      <P>
        A new date or start time past a limit shows the amber box (see Booking past the usual
        limits) and the save reads <strong>Save past the limits</strong>. The new date, start and end
        are saved together, in one go: the end is on the new start&apos;s day (an end at or before the
        start is the next day, for a booking past midnight), the guest gets one email with the whole
        change when the tick is on, and a refused change leaves the booking as it was and says why.
      </P>

      <H3>Reassigning a table or combination</H3>
      <P>
        Tap the table button under the time. The restaurant&apos;s tables show as tiles by section,
        the booking&apos;s own picked, the same picker as on the phone. A table someone else has while
        this booking is on shows who and from when (Ann 19:00), including a booking from the day
        before that runs past midnight. Tap a tile to pick it or take it off.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>Select a <strong>single table</strong> — the booking moves to that table alone.</li>
        <li>Select <strong>multiple tables</strong> — the line under the tiles reads <strong>Join tables: T1 + T2</strong>. Macaroonie finds a matching pre-configured combination or creates one automatically. The new combination will also appear in the Tables page for future use.</li>
        <li>Select <strong>Unallocated</strong> under the tiles to move the booking out of any table assignment. It will appear in the orange Unallocated row on the Timeline and can be dragged to a real table later.</li>
        <li>The amber box names a party outside what one table seats (6 people at T4, which seats 2 to 4) or over what joined tables seat together (9 people at T4 + T6, which seats 8), and several tables that aren&apos;t one of the venue&apos;s combinations: they are added as one when you save, or the venue&apos;s own combination is used when it has those exact tables.</li>
      </ul>
      <P>
        A single table (and dragging a booking to another table on the Timeline) moves whoever is in
        the way to make room, the same way a time freed by moving others does: each goes to the
        smallest free table that suits their party, free for their whole time plus the gap after a
        booking you set in Booking Rules, else to joined tables that suit them, else to the orange
        Unallocated row for you to seat. Nobody is moved off a table where a guest has arrived or is
        seated, where a booking is locked, or where someone is booking online at that moment: the
        change is refused with the reason and nothing moves. If the bookings in the way change while
        you save, nothing is moved and it asks you to try again.
      </P>
      <P>
        The <strong>Save</strong> button for the override appears at the top of the drawer panel,
        next to the × close button — so it is always visible without scrolling.
      </P>

      <H3>Telling the guest about a change</H3>
      <P>
        A change sends the guest an email only when you tick it. Each edit of a booking that is
        still to come and has an email shows a tick, <strong>Email the guest the new details</strong>,
        with the address it goes to: on for a new date or time, on for new covers, off for a new
        name, phone or table. Ticked, the guest gets the change email when you save; unticked,
        nothing is sent. A new email address has its own tick instead (see Bookings with no email).
        No tick shows for a booking that has passed, arrived, is seated or is closed.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>When the start changes, the reminder moves with it: a reminder already sent goes again before the new time, and one for the old time is never sent.</li>
        <li>A booking made for a time that has already begun gets no reminder.</li>
        <li>A booking made, or moved, inside the reminder time (for example 24 hours before) gets no reminder: the confirmation or the change email has just told the guest. Moved later, past that time, it gets its reminder as usual.</li>
        <li>Once a booking has started, or the guest has arrived or is seated, no confirmation or change email goes, however the change is made (here, on the phone or by Pepper). Sent emails lists it as skipped, Not sent: guest is seated. A cancellation email still goes.</li>
        <li>Dragging a booking on the Timeline sends nothing.</li>
        <li>Each edit starts from these defaults, also when you edit the same booking again without closing it.</li>
      </ul>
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

      <H3>Booking emails</H3>
      <P>
        Guests get four emails about a booking. Each is designed on the <strong>Emails</strong> page,
        under Table bookings in the Email picker (Guest emails explains the designer), for the whole
        group or for one location. Until you save a design of your own, each uses its built-in one.
      </P>
      <DataTable
        head={['Email', 'When it goes', 'The built-in design']}
        rows={[
          ['Booking confirmed', 'When a booking is confirmed (free or paid), and to a new email address when staff leave Send the booking confirmation to the new address ticked. Not once the booking has started or the guest is in.', 'You\'re booked, the booking\'s details and a View or manage your booking button.'],
          ['Booking reminder', 'Hours before the booking (Emails > Settings > Reminders; 24 by default). None for a booking made or moved inside that time.', 'See you soon, the details, a View your booking button and a note asking the guest to say if they can\'t make it.'],
          ['Booking changed', 'When the guest changes the booking on the manage page, or staff save a change with Email the guest the new details ticked. Not once the booking has started or the guest is in.', 'Booking updated, the new details and the manage button.'],
          ['Booking cancelled', 'When the booking is cancelled, by the guest or by staff.', 'Booking cancelled, the details and a line inviting the guest to book again. No manage button: a cancelled booking can\'t be changed.'],
        ]}
      />
      <P>
        Besides the fields every guest email has (Guest emails, Text and fields), a booking email has
        the booking&apos;s own:
      </P>
      <DataTable
        head={['Field', 'Example', 'Notes']}
        rows={[
          ['{guest_name}', 'John Smith', 'The name on the booking, else the customer\'s.'],
          ['{guest_email}', 'john@example.com', ''],
          ['{guest_phone}', '+44 7700 900000', 'Often empty: a line holding it is left out when it is.'],
          ['{booking_date}', 'Friday 15 May 2026', 'On the restaurant\'s clock, in its time zone.'],
          ['{booking_time}', '19:30', 'The start, on the restaurant\'s clock.'],
          ['{booking_end_time}', '21:00', 'Often empty.'],
          ['{covers}', '4', 'The number of guests.'],
          ['{table_label}', 'T5', 'Often empty (no table yet).'],
          ['{status}', 'confirmed', ''],
          ['{guest_notes}', 'Window seat please', 'The guest\'s own notes, on their lines. Often empty.'],
          ['{booking_reference}', 'CO-A3F2', 'The location\'s first two letters and the booking\'s first four characters.'],
          ['{manage_link}', 'A link to the guest\'s manage page', 'A link field: for a button or a link, never for words.'],
        ]}
      />
      <P>
        The <strong>Details</strong> block shows the date, the time (with the end time), the number
        of guests and the reference; switch on <strong>Show the table</strong> and{' '}
        <strong>Show the guest&apos;s notes</strong> to add those.
      </P>
      <InfoBox type="tip">
        The manage link is how guests change or cancel without calling you. The designer warns you
        when a confirmation, reminder or change email leaves it out.
      </InfoBox>
      <InfoBox type="info">
        Each email goes to the email on the booking, and nowhere else. A booking with no email (staff
        left the box empty, or a walk-in) gets none of them, and shows <strong>No email</strong>.
      </InfoBox>

      <H3>Guest manage page</H3>
      <P>
        The confirmation, reminder and change emails carry a link to the guest&apos;s own page (on
        your website&apos;s address, /manage/ and the booking&apos;s own key), where the guest can,
        without signing in:
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li><strong>View</strong> their booking details (date, time, guests, table, status).</li>
        <li><strong>Modify</strong> the date, time, or number of guests (if allowed).</li>
        <li><strong>Cancel</strong> the booking with a double-confirmation (if allowed and before the cutoff).</li>
      </ul>
      <P>
        What guests may do is set per location in Emails &gt; Settings (Guest permissions). The page
        has the logo and main colour your website shows for the booking&apos;s location: its own
        look where it has one (Website, Brand &amp; theme), else the group&apos;s. Like the website, it
        shows them once you publish: a change you haven&apos;t published yet doesn&apos;t show there, and
        before your first publish the page has no logo and the standard colour.
      </P>
      <P>
        Its heading is your brand name (<strong>Brand &amp; theme</strong> &gt; Brand identity &gt;{' '}
        <strong>Brand name</strong>; left empty, your account name), with the venue&apos;s name
        under it, and the browser tab reads, for example, &quot;Your booking at Soho &ndash; One
        Thai&quot;. A location with its own look and its own Site name is headed with that name
        instead, for example &quot;One Thai Soho&quot;. A name change shows at once: it
        doesn&apos;t wait for Publish.
      </P>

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
      <P>
        <strong>Cancelled</strong> asks first, in the panel and in the list&apos;s dropdown: it says whether
        the guest is emailed and what happens to a deposit. Cancelling never refunds a deposit by itself.
        Tap <strong>Yes, cancel the booking</strong>, or <strong>Keep it</strong>. The other statuses
        change at one tap.
      </P>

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
        With Bookings Manage, the booking&apos;s details end with an <strong>Edit</strong> row of five
        buttons. Each opens in the same panel with its own <strong>Save</strong> and{' '}
        <strong>Cancel</strong>; Save changes the booking as the office booking drawer does, and
        every screen shows the change. If a save is refused, the reason shows under Save and what
        you typed stays. While one is open, tapping the dark area above the panel only puts the
        keyboard away: use Save or Cancel to leave it.
      </P>
      <DataTable
        head={['Button', 'What you can change']}
        rows={[
          ['Guest', 'The name, phone, email and the guest\'s own notes (allergies, occasion; up to 1000 characters). Leave the email empty for no email. The name can\'t be empty. A new email on a booking still to come ticks Send the booking confirmation to the new address; otherwise, after a new name, phone or email, Email the guest the new details (off) sends the change. A change to the notes alone sends no email and offers no tick; your emails show the notes only where their design uses them.'],
          ['Time', 'The day, the time (to the minute) and the covers. The booking keeps its table and its length, and any time can be picked, as in the office. If the table is taken at the new time it says That table is taken then and nothing changes, the covers included: a new time and new covers are saved together or not at all. The amber box names the limits the new time or covers go past, and Save reads Save past the limits. Email the guest the new details is ticked: untick it to send nothing. When the booking moves to another day, the list goes to that day.'],
          ['Ends', 'The end time, on the restaurant\'s clock. An end at or before the start time is the next day (a booking past midnight), and the panel says so with the booking\'s length. If the table is taken before then it says The table is taken before then. Email the guest the new details is ticked: untick it to send nothing.'],
          ['Table', 'The restaurant\'s tables by section, the booking\'s own picked. A table someone else has then shows who and when (Ann 19:00), also a booking from the day before that runs past midnight. Pick one table and a box says before you save who would be moved to another table to make room (Saving moves: Bob (2) T2 to T1), or No one else moves. When the table is too small for the party on its own, the booking goes to a set of joined tables with it that fits, and the box says so first (Goes to T1 + T2); Save then moves them, as when you drag a booking on the Timeline, and the panel lists who moved (Moved: Bob to T5). Save moves only the people the box listed: if that has changed meanwhile (someone sat down or was moved), nothing changes, it says Who is in the way has changed: check who moves and save again, and the box is checked again. Tick two or more and Join tables puts the booking on them together, if they are all free then. Unallocated takes it off any table. A guest who has arrived or is seated there, a locked booking, or someone booking that table online at that moment stops the change, with the reason: nobody is moved. The amber box says when the party is outside what you picked seats, or when the tables aren\'t one of the restaurant\'s combinations (they are added as one). Email the guest the new details is off unless you tick it.'],
          ['Notes', 'The staff notes. The guest\'s own notes show above them: change those under Guest.'],
        ]}
      />
      <P>
        As in the office, a change sends the guest an email only when its tick is on (see Telling
        the guest about a change), and the reminder moves with a new time. A cancelled booking
        can&apos;t be changed. People with Bookings View see the details without the Edit row.
      </P>
      <P>
        If someone changes the booking on another phone or in the office while you have an editor
        open, an amber line says <strong>Changed on another device</strong>. Tap{' '}
        <strong>Load the latest</strong> to start the editor again from the booking as it is now;
        Save without it changes only what you changed (a Save with nothing changed sends nothing). This
        also shows when the booking was moved to another day.
      </P>

      <H3>Making a booking from the phone</H3>
      <P>
        The <strong>+</strong> beside the day opens New booking, with three ways to book at the top:
        <strong> Free times</strong>, <strong>Choose a table</strong> and <strong>Walk-in</strong>.
      </P>
      <DataTable
        head={['Way', 'How it works']}
        rows={[
          ['Free times', 'Pick the restaurant, the day and the covers (any party size, any day), then a time. Every time of the day with a free table for that many is listed: the times your website offers in white, times past a limit in amber with a ! (a blocked time, inside the cutoff, past the booking window, a party over the usual size). Tap an amber time and the box under the times says what it goes past; the button reads Book past the limits. Today, times that began more than 15 minutes ago are left out. On a day closed in the schedule it says so: use Choose a table. The time and its table are held for a few minutes while you add the guest\'s name, phone, email (optional) and notes; Book confirms it and the list moves to its day. Cancel lets the time go.'],
          ['Choose a table', 'Pick the day, the time (today it starts at the next quarter hour; any minute can be typed) and the covers, then the table. A table that is busy then shows who has it; tapping it asks again (T4 is busy at 19:00: Ann (2). Tap again to book it anyway). Tick two or more tables to join them, or pick Unallocated for no table yet (it goes in the Unallocated row on the Timeline). Then the guest\'s name, phone, email (optional) and notes, and Book. The box above Book lists the limits the day, time and covers go past, with the table lines, and Book reads Book past the limits.'],
          ['Walk-in', 'For today, now (the restaurant\'s time, shown at the top and kept up to date while you pick; Seat now books the time you tap it). Pick the covers and the table: free tables come first, and a busy one asks again. A name and phone are optional (the name is Walk In when left empty), and there is no email. The booking is marked as a walk-in (see Walk-ins below). Seat now makes the booking already Seated. The box names a closed day, a blocked time, the party size or the covers limit, and Seat now then reads Book past the limits.'],
        ]}
      />
      <P>
        After Book or Seat now, the page goes to the booking&apos;s restaurant and day and opens the new
        booking, so you can check it or change it straight away.
      </P>

      <H3>Free if others move</H3>
      <P>
        Under Free times on the phone, and under the times in the office&apos;s New booking, a group of
        times in amber, <strong>Free if others move</strong>, shows times that have room but no free
        table that fits, where moving other bookings to other tables would free a set of joined
        tables for the party. Each says who would move and where, for example{' '}
        <strong>Free if others move: Smith (4) T4 to T6, Lee (2) T5 to T7</strong>. Your
        website&apos;s booking widget moves bookings the same way, within the same limits.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>On the phone the first tap on an amber time names who will move; tap <strong>Tap again to move them and hold it</strong> to go ahead. In the office, pick the time (it names them again) and press Continue, or Walk In for a walk-in.</li>
        <li>The other bookings are moved at once and the time is held. The guest form then says who moved: <strong>Moved for this time: Smith (4) to T6, Lee (2) to T7. They stay moved if you cancel.</strong></li>
        <li>They stay moved even if you then cancel the new booking.</li>
        <li>A Walk In on an amber time in the office books the walk-in (it asks first when the time is more than half an hour away) and then shows who moved, with <strong>Done</strong> to close. If the walk-in is refused, the reason shows in red with who was moved (they stay moved), and the time is let go.</li>
        <li>If the time has come free since the list was shown (someone cancelled), nobody is moved and the time is simply held.</li>
        <li>If the time has gone since the list was shown, it says No longer free, pick another time, and the times reload.</li>
        <li>A time is offered only when everyone in the way can move to another table at the same time. So never when someone there has arrived or is seated, a booking there is locked, or a time on those tables is being held for someone. You see fewer amber times than before.</li>
        <li>If the bookings in the way change as you tap (one is seated, moved or changed), or a table they would move to is being booked at that moment, nobody moves and it says The other bookings can no longer be moved: pick the time again, and the times reload. On your website the guest is told no tables are available for that time.</li>
        <li>A moved booking keeps the gap after a booking you set in Booking Rules: it only goes to a table that is free for its whole time plus that gap, as a new booking does.</li>
        <li>Moves only ever free joined tables that seat the party. A set of joined tables that is switched off, belongs to another restaurant or is the wrong size for the party is refused before anyone moves, with words that say which.</li>
        <li>If two people change the same bookings at the same moment, one of them may see Someone else changed this at the same moment. Please try again. Nothing was saved: do it again.</li>
      </ul>

      <H3>Walk-ins</H3>
      <P>
        A booking made with a Walk-in or Walk In button is marked as a walk-in: a green{' '}
        <strong>Walk-in</strong> label shows by its name on the Timeline, the Bookings list, the
        phone&apos;s timeline, guest list and booking panel, and next to its reference in the booking
        drawer. The mark stays if you give the walk-in a name, and typing Walk In as a guest&apos;s
        name does not make a booking a walk-in. Reports count walk-ins under Booked through as{' '}
        <strong>Walked in</strong>. Walk-ins made before this mark came in are not marked.
      </P>

      <H3>Viewing all bookings</H3>
      <P>
        The <strong>Bookings</strong> page in the sidebar shows a searchable, filterable list of
        all bookings across all dates — useful for looking up a specific guest or reference number.
        Its times, its Today and the sittings summary are the selected restaurant&apos;s own clock,
        whatever time zone this computer is set to, and so is the CSV download.
      </P>
    </section>
  )
}
