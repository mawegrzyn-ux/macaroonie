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
        <strong>Bookings</strong> is a venue&apos;s day as a list, and the <strong>Timeline</strong> is the same
        day table by table. Tap a booking on either to open it.
      </P>

      <H3>The day's list</H3>
      <P>
        The line under the page&apos;s name says how the day stands: how many bookings and guests, how many are
        here, and how many are late. The bookings are under their sitting, in the order they start. Each row has
        the time, the guest, how many, any note (an allergy is red), the table and the status.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>The arrows and the date go to another day, and <strong>Today</strong> comes back.</li>
        <li>The button at the end of a row is the step that usually comes next, today only: <strong>Mark arrived</strong>, then <strong>Seat them</strong>, then <strong>They&apos;ve left</strong>. Someone who left stays in the list for a few seconds with <strong>Undo</strong>.</li>
        <li>A booking ten minutes past its time that nobody has marked shows how late it is.</li>
        <li><strong>Expected and here</strong> is what the page opens with. The others, with how many each holds: Not confirmed, Left, Cancelled or no show, All.</li>
        <li>Typing in the box looks through the whole day by name, phone, email or reference, and lists people in Customers with that name too.</li>
        <li><strong>Save as a file</strong> downloads the rows you see as a spreadsheet.</li>
        <li>On a closed day a line says so, with its name. Bookings already taken for it are still listed.</li>
      </ul>
      <P>
        The page updates by itself when someone else makes or changes a booking. Every time is the
        restaurant&apos;s own clock, whatever time zone this computer is set to.
      </P>

      <H3>A booking's panel</H3>
      <P>
        On a wide screen it opens beside the list, on a tablet over it. At the top is the status, with the next
        step beside it and every other status under it. Below are the time and guests, the table, the guest&apos;s
        details and the notes: tap a row to change it, then <strong>Save</strong> under what you changed. Closing
        it, or tapping another booking, with something not saved asks first.
      </P>

      <H3>Booking past the usual limits</H3>
      <P>
        Staff can book, and change a booking, past the limits your guests are held to online: any
        day, any time, any party size. Before you save, a yellow box,{' '}
        <strong>This breaks a booking rule</strong>, lists each one, and the button reads{' '}
        <strong>Book anyway</strong> or <strong>Save anyway</strong> (on the phone the box is called Past the
        usual limits, and the buttons Book or Save past the limits). Nothing is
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
        <li>If the limits can&apos;t be checked (no connection, or the venue is switched off), the box says <strong>Couldn&apos;t check the usual limits</strong> with a <strong>Check again</strong> button, and you can still save, knowing the limits weren&apos;t checked.</li>
        <li>On New booking, the time you are holding counts as yours: its covers are not counted against the covers limit, so a party that fits is never named over it.</li>
      </ul>

      <H3>Editing guest details</H3>
      <P>
        Tap the row with the guest&apos;s phone or email. Name, phone, email and the guest&apos;s own notes are
        there. As you type, <strong>Been here before?</strong> lists the people it could be. Empty the email box
        to take the email off (see Bookings with no email).
      </P>

      <H3>Bookings with no email</H3>
      <P>
        A booking made by staff (the office, the phone or Pepper) doesn&apos;t need an email: leave
        the email box empty. A booking with no email gets no emails at all (no confirmation,
        reminder, change or cancellation email), and the booking shows <strong>No email</strong> on
        the phone and in its panel. A walk-in has none.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>An email added later is kept. On a booking still to come, a tick shows, <strong>Send the booking confirmation to the new address</strong>, on unless you take it off: the confirmation then goes to the new address. A reminder still to come goes to it too.</li>
        <li>An email taken off later stops every email still to come for that booking.</li>
        <li>Walk-ins and bookings made earlier with a made-up address in place of an email now show <strong>No email</strong> too.</li>
        <li>Guests booking on your website still give their email, as before.</li>
      </ul>

      <H3>Changing the time or how many</H3>
      <P>
        Tap the row with the day and time. The day, the start, the end and the number of guests change together,
        in one save. The end moves with the start, keeping the booking as long as it was, until you type another
        one. An end at or before the start is the next day.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>A table that is taken then refuses the change and nothing is saved.</li>
        <li>A change that breaks a booking rule says which, and the button reads <strong>Save anyway</strong>.</li>
        <li>With the tick on, the guest gets one email with the whole change.</li>
      </ul>
      <InfoBox type="tip">
        When a table runs over, move the end: the Timeline then shows that the table is still in use.
      </InfoBox>

      <H3>Changing the table</H3>
      <P>
        Tap the row with the table, then the table to move to. Each one says how many it seats and whether it is
        free at that time, or who has it. Before you save, a line says who else would move to make room, or that
        no one does. The button says where the booking goes: <strong>Move to 7</strong>.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li><strong>Join tables</strong> above the tables lets you pick several. When they aren&apos;t one of your joins yet, they are added to Tables that join.</li>
        <li><strong>No table yet</strong> takes the booking off its table, for someone to seat later.</li>
        <li>A party bigger or smaller than the table seats is said before you save.</li>
        <li><strong>Keep it on this table</strong> stops Macaroonie moving it to make room for another booking.</li>
      </ul>

      <P>
        A single table (and dragging a booking to another table on the Timeline) moves whoever is in
        the way to make room, the same way a time freed by moving others does: each goes to the
        smallest free table that suits their party, free for their whole time plus the gap after a
        booking you set in Booking Rules, else to joined tables that suit them, else to the orange
        No table yet row for you to seat. Nobody is moved off a table where a guest has arrived or is
        seated, where a booking is locked, or where someone is booking online at that moment: the
        change is refused with the reason and nothing moves. If the bookings in the way change while
        you save, nothing is moved and it asks you to try again.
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
        <li>Once a booking has started, or the guest has arrived or is seated, no confirmation or change email goes, however the change is made (here, on the phone or by Pepper). Emails sent lists it as Not sent: guest is seated. A cancellation email still goes.</li>
        <li>Dragging a booking on the Timeline sends nothing.</li>
        <li>Each edit starts from these defaults, also when you edit the same booking again without closing it.</li>
      </ul>

      <H3>Booking emails</H3>
      <P>
        Guests get four emails about a booking. Each is designed on the <strong>Emails</strong> page,
        under Table bookings (Guest emails explains how), for the whole
        group or for one venue. Until you save words of your own, guests get the standard ones.
      </P>
      <DataTable
        head={['Email', 'When it goes', 'The standard words']}
        rows={[
          ['Booking confirmed', 'When a booking is confirmed (free or paid), and to a new email address when staff leave Send the booking confirmation to the new address ticked. Not once the booking has started or the guest is in.', 'You\'re booked, the booking\'s details and a View or manage your booking button.'],
          ['Booking reminder', 'Hours before the booking (Emails, Settings; 24 to begin with). None for a booking made or moved inside that time.', 'See you soon, the details, a View your booking button and a note asking the guest to say if they can\'t make it.'],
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
        look where it has one (Website, Look and layout), else the group&apos;s. Like the website, it
        shows them once you publish: a change you haven&apos;t published yet doesn&apos;t show there, and
        before your first publish the page has no logo and the standard colour.
      </P>
      <P>
        Its heading is your brand name (<strong>Brand &amp; theme</strong>, Name and logo,{' '}
        <strong>Brand name</strong>; left empty, your account name), with the venue&apos;s name
        under it, and the browser tab reads, for example, &quot;Your booking at Soho &ndash; One
        Thai&quot;. A venue with its own look and a name of its own there is headed with that name
        instead, for example &quot;One Thai Soho&quot;. A name change shows at once: it
        doesn&apos;t wait for Publish.
      </P>

      <H3>Booking statuses</H3>
      <DataTable
        head={['Status', 'Tile colour', 'When to use']}
        rows={[
          ['Not confirmed', 'Orange', 'Someone still has to ring the guest. Only where Booking rules, Confirming bookings, has Ring each guest to confirm on.'],
          ['Confirmed', 'Blue', 'Booking is confirmed and expected.'],
          ['Re-confirmed', 'Indigo', 'You have called the guest to reconfirm their attendance. Only where Booking rules, Confirming bookings, has it on.'],
          ['Arrived', 'Cyan', 'Guest has arrived at the venue. Set this when the party walks in the door.'],
          ['Seated', 'Green', 'Guest has been shown to their table and is seated.'],
          ['Left', 'Grey', 'Guest has finished and left. Table is free. This status is excluded from capacity counts.'],
          ['Cancelled', 'Red (faded)', 'Booking has been cancelled. The slot is released back to availability.'],
          ['No show', 'Grey (faded)', 'Guest did not arrive. The slot is released.'],
        ]}
      />
      <P>
        The next step is one tap: the button at the end of a row in Bookings, or beside the status in the
        booking&apos;s panel. Every other status is in the panel.
      </P>

      <P>
        <strong>Cancelled</strong> asks first: it says whether
        the guest is emailed and what happens to a deposit. Cancelling never refunds a deposit by itself.
        Tap <strong>Yes, cancel the booking</strong>, or <strong>Keep it</strong>. The other statuses
        change at one tap.
      </P>

      <H3>How long guests really stay</H3>
      <P>
        Tap <strong>Arrived</strong>, <strong>Seated</strong> and <strong>Left</strong> as it happens, as you do today: Macaroonie keeps the time of each. The report{' '}
        <strong>How long guests really stay</strong> (Reports, under bookings) then shows real table time beside the time you planned, by party size, and how long guests
        waited for their table. Use it to set how long a table is booked for.
      </P>
      <P>
        Times are kept from 2 January 2027. Nothing is made up: a booking marked the next morning, or one where a step was missed, has no time for it.
        A wrong tap put right within ten minutes keeps the first time.
      </P>

      <H3>Staff notes</H3>
      <P>
        Tap <strong>Add a note for staff</strong> in a booking&apos;s panel. Only staff see it, in the panel and on
        the booking&apos;s row in Bookings. What the guest wrote is above it, in red when it mentions an allergy.
      </P>

      <H3>Issuing a refund</H3>
      <P>
        If a deposit was taken, its panel says what was paid and given back. Owners and admins press{' '}
        <strong>Refund</strong>, leave the amount empty for all of it or type part, then{' '}
        <strong>Yes, refund it</strong>. See Deposits &amp; Payments.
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
          ['Guest list', 'The day\'s bookings by time: covers, table, status and notes, with a red warning sign when the notes mention an allergy or intolerance. A booking on several tables is listed once, with all its tables. Search by name or phone; the chips filter by status (Still to come leaves out cancelled, no show and left). Arrived and Seated sit on each row. The tile shows how many bookings are still on today.'],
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
        <strong>Cancel</strong>; Save changes the booking as the office does, and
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
          ['Table', 'The restaurant\'s tables by section, the booking\'s own picked. A table someone else has then shows who and when (Ann 19:00), also a booking from the day before that runs past midnight. Pick one table and a box says before you save who would be moved to another table to make room (Saving moves: Bob (2) T2 to T1), or No one else moves. When the table is too small for the party on its own, the booking goes to a set of joined tables with it that fits, and the box says so first (Goes to T1 + T2); Save then moves them, as when you drag a booking on the Timeline, and the panel lists who moved (Moved: Bob to T5). Save moves only the people the box listed: if that has changed meanwhile (someone sat down or was moved), nothing changes, it says Who is in the way has changed: check who moves and save again, and the box is checked again. Tick two or more and Join tables puts the booking on them together, if they are all free then. No table yet takes it off any table. A guest who has arrived or is seated there, a locked booking, or someone booking that table online at that moment stops the change, with the reason: nobody is moved. The amber box says when the party is outside what you picked seats, or when the tables aren\'t one of the restaurant\'s combinations (they are added as one). Email the guest the new details is off unless you tick it.'],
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
          ['Choose a table', 'Pick the day, the time (today it starts at the next quarter hour; any minute can be typed) and the covers, then the table. A table that is busy then shows who has it; tapping it asks again (T4 is busy at 19:00: Ann (2). Tap again to book it anyway). Tick two or more tables to join them, or pick No table yet for no table yet (it goes in the No table yet row on the Timeline). Then the guest\'s name, phone, email (optional) and notes, and Book. The box above Book lists the limits the day, time and covers go past, with the table lines, and Book reads Book past the limits.'],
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
        <li>On the phone the first tap on an amber time names who will move; tap <strong>Tap again to move them and hold it</strong> to go ahead. In the office, tap the time, then <strong>Yes, move them</strong>.</li>
        <li>The other bookings are moved at once and the time is held. The guest form then says who moved: <strong>Moved for this time: Smith (4) to T6, Lee (2) to T7. They stay moved if you cancel.</strong></li>
        <li>They stay moved even if you then cancel the new booking.</li>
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
        A booking made with Walk-in now (Walk-in on the phone) is marked as a walk-in: a green{' '}
        <strong>Walk-in</strong> label shows by its name on the Timeline, the Bookings list, the
        phone&apos;s timeline, guest list and booking panel, and in the booking&apos;s
        panel. The mark stays if you give the walk-in a name, and typing Walk In as a guest&apos;s
        name does not make a booking a walk-in. Reports count walk-ins under Booked through as{' '}
        <strong>Walked in</strong>. Walk-ins made before this mark came in are not marked.
      </P>
    </section>
  )
}
