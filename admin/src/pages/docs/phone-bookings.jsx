// src/pages/docs/phone-bookings.jsx
// The Docs page's "Bookings on the phone" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'phone-bookings'
export const label = 'Bookings on the phone'
export const order = 211

export function Section() {
  return (
    <section id="phone-bookings" data-doc="">
      <H2>Bookings on the phone</H2>
      <P>
        Two phone pages (routes in <Mono>routes/bookings.jsx</Mono>, shell <Mono>mobile</Mono>; hub
        tiles <Mono>timeline</Mono> and <Mono>guest-list</Mono> in <Mono>mobile/registry.js</Mono>{' '}
        with <Mono>module: 'bookings'</Mono>) and the parts they share in{' '}
        <Mono>components/bookings/phone.jsx</Mono>. They call the office&apos;s routes, plus two of their
        own: the staff grid, <Mono>GET /api/bookings/slots</Mono> (BK1, 10 Dec 2026; every time of the day
        since BK2), and the limit lines, <Mono>GET /api/bookings/limits</Mono> (BK2, 11 Dec 2026), which the
        office&apos;s drawer and New booking and Pepper use too. Staff can book past every guest limit
        (BK2): each screen names the limits passed in an amber box (<Mono>LimitsBox.jsx</Mono>) above its
        save button, which then reads Save, Book or Walk In past the limits.
      </P>
      <DataTable
        head={['File', 'What it is']}
        rows={[
          ['pages/mobile/MobileTimeline.jsx', '/mobile/timeline: a row per table (sort order; the unallocated row only when used), bookings as blocks along an hour axis (HOUR_W 120 px) that scrolls sideways with a sticky table column. The rows hold the table names and hour lines only; the bookings are buttons in one layer over them, placed by first row and rows covered, so a combination (member_table_ids) is one box over neighbouring rows and one linked box per run where its tables are apart (data-rows, data-pieces, the same data-id; a dashed edge, a link mark and "also T8"). The axis runs from the first sitting or booking to the last sitting\'s close plus 90 minutes or the last booking\'s end (GET /venues/:id/schedule/sittings-for-date), in venue hours (venueHours()). Today opens at now minus an hour with a red line at now, both on the venue\'s clock. Cancelled and no-show hidden unless asked.'],
          ['pages/mobile/MobileGuestList.jsx', '/mobile/guest-list: the day by time (venueTime()), search (name, or 3+ digits of the phone), status chips (Still to come = not INACTIVE_STATUSES), Arrived / Seated on the row when statusChoices() offers them and the booking is before them. A time saved onto another day (the sheet\'s onDay) takes the list there with Still to come and the search cleared, as a new booking does.'],
          ['components/bookings/phone.jsx', 'usePhoneVenue() (picked: maca_phone_bookings_venue, else the shared device\'s venue, else maca_today_venue, else the first), venueToday (re-exported from venueTime.js, so PhoneBadge.jsx and the two pages keep importing it from here), useDayBookings() (query key [\'bookings\', venue, date], the office Timeline\'s and Bookings page\'s, plus useRealtimeBookings()), useSetStatus() (PATCH /bookings/:id/status), allergyIn() (the 14 allergens and allergy words in guest or staff notes), VenueDayBar (the day as a button over an invisible date input), BookingSheet with its five editors, NewBookingSheet with its three ways.'],
          ['components/bookings/TablePicker.jsx', 'The one table picker (BK2 B, R15): the phone\'s Table editor, Choose a table and Walk-in, and the drawer\'s table edit. Default export TablePicker({ tables, picked, onTap, busy, tz, ask, unallocatedId, freeFirst }): the active tables by section as 56 px chips, the picked ringed, a busy one marked with who has it then (Ann 19:00), a busy one tapped once amber (ask), Join tables: T1 + T2 for two or more, and an Unallocated chip where the caller offers one. Also useNearbyBookings(venueId, day) (the [\'bookings\', venue, d] queries of the day before, the day and the day after, merged by id, so a booking past midnight marks both days), busyTables(bookings, start, end, leaveOut) (the first booking on each table overlapping start to end, INACTIVE_STATUSES and leaveOut left out), busyText(), tableGroups() and togglePicked(prev, id, unallocatedId) (Unallocated alone, a real table on or off). R5\'s lines stay in pickerLines.js.'],
          ['components/bookings/staffGrid.js', 'The staff grid\'s rows as the phone\'s and the office\'s New booking offer them (R12, R14): hasPlace(row), staffTimes(rows, { date, today }) (today from 15 minutes before now; withPlace, free, past and movable), movesText(moves) (Smith (4) T4 to T6, Lee (2) T5 to T7) and movedText(moved) (Moved for this time: ... They stay moved if you cancel., or empty).'],
          ['components/bookings/walkIn.jsx', 'isWalkIn(booking) (source === walk_in) and WalkInChip, the green Walk-in chip on the timeline tiles, the Bookings list, the phone list and sheet and the drawer header (R13). Screens read the source, never the name.'],
          ['components/bookings/venueTime.js', 'Booking times on the venue\'s clock (venues.timezone), built on localDateTime() and zonedInstant() from shared/localInfo.js. See Venue time below.'],
          ['components/bookings/tableRuns.js', 'tableRuns(tableIds, rowIndex): a booking\'s tables as runs of rows next to each other in the list as drawn (sort order, hidden rows left out), [{ start, ids }] top to bottom; tableIdsOf(booking). The one rule for a spanning card: the office Timeline\'s comboSpanMap and the phone timeline\'s boxes. phone.jsx adds useVenueTables() (query key [\'tables\', venue]) and tableText(booking, tables), which names a combination by its tables\' labels (its own name is free text), for the guest list and the sheet.'],
          ['components/bookings/statuses.js', 'SELECTABLE_STATUSES, statusChoices(rules, current) and INACTIVE_STATUSES: the one rule for which statuses a venue offers (enable_unconfirmed_flow, enable_reconfirmed_status, enable_arrived_status), used by BookingDrawer, the Bookings page and the phone. statusAsk(booking, next): the question the office asks before a status change, or null; see Asking first.'],
          ['components/bookings/PhoneBadge.jsx', 'TodayBookingsBadge: the Guest list tile\'s count of today\'s bookings still on (public in areas.json; the registry\'s Badge, drawn by MobileHub when the Today feed gives the tile no badge).'],
        ]}
      />

      <H3>Venue time</H3>
      <P>
        Every booking time shown on the phone pages, the office Timeline, <Mono>BookingDrawer</Mono>{' '}
        and <Mono>NewBookingModal</Mono> is the venue&apos;s wall clock, and every day and time typed or
        picked there is sent as an instant on it, whatever the device&apos;s zone is (a host abroad, the
        Office app on a phone set to UTC). <Mono>components/bookings/venueTime.js</Mono> holds it. Never
        use <Mono>getHours()</Mono> or date-fns <Mono>format()</Mono> on a booking time: both read the
        device&apos;s zone.
      </P>
      <DataTable
        head={['Function', 'What it gives']}
        rows={[
          ['safeZone(tz)', 'The zone if Intl knows it, else UTC (a missing or unknown venues.timezone is shown as UTC).'],
          ['venueClock(at, tz)', '{ date: YYYY-MM-DD, time: HH:MM, weekday: 1 to 7 } at the venue (localDateTime()).'],
          ['venueTime(at, tz), venueDay(at, tz)', 'HH:MM and YYYY-MM-DD at the venue.'],
          ['venueToday(tz)', 'Today at the venue (moved here from phone.jsx, which re-exports it).'],
          ['venueHours(at, tz)', 'The venue\'s hour as a number (19.5 for 19:30), for the timeline axes and the now line.'],
          ['venueInstantIso(date, time, tz)', 'zonedInstant(date, time, zone) as an ISO string: what the drawer\'s time editor, Manual allocation, Walk In and the phone send as starts_at. A time in a clock change\'s gap or repeated hour resolves to one instant (the later of a repeated hour), so the drawer and the phone\'s time editor decide whether the day, time or End changed on the wall-clock text against the booking\'s own, and make an instant only for what changed: an untouched Save sends nothing, also for a booking in the first of the two 01:00 to 02:00 hours in autumn.'],
        ]}
      />
      <P>
        The day itself is the venue&apos;s too: <Mono>GET /api/bookings?date=D</Mono> returns the bookings
        that start from 00:00 to 24:00 on D at the venue (
        <Mono>{'b.starts_at >= D::timestamp AT TIME ZONE v.timezone AND b.starts_at < (D + 1)::timestamp AT TIME ZONE v.timezone'}</Mono>
        ), so a 00:30 London booking is on the next London day. Every caller that passes a date (the phone
        pages, Timeline, the Bookings page, dashboards, the form sheet, PhoneBadge, Pepper&apos;s forms) gets
        the venue&apos;s day. Drags and resizes on the Timeline move by a difference and are unchanged. The
        Bookings list page reads the selected venue&apos;s clock too (BK2 B, R16): its Today heading and
        button (<Mono>venueToday(tz)</Mono>), the time column and its groups, the sittings summary and the
        CSV (<Mono>venueTime(b.starts_at, tz)</Mono>).
      </P>

      <H3>Booking times a client sends: bookingInstant()</H3>
      <P>
        <Mono>bookingInstant(tx, text, tz)</Mono> in <Mono>services/guestBookingSvc.js</Mono> (outstanding 226)
        is the one reader for a booking time a guest, a device or staff sends: the widget&apos;s hold (
        <Mono>starts_at</Mono>), the widget&apos;s one-step <Mono>/book</Mono> and{' '}
        <Mono>POST /bookings/admin-override</Mono> (date and time), and <Mono>rescheduleBooking()</Mono> (the
        manage page, Pepper&apos;s change_booking). It takes YYYY-MM-DD, T or a space, HH:MM, seconds and a
        fraction if given, then Z, an offset (+01:00, +0100 or +01) or nothing. With a zone it is that
        instant, kept as sent (Pepper, the simulator and the staff screens send Z). Without one it is the
        venue&apos;s clock, read by Postgres the way the slot grid reads it (
        <Mono>make_timestamp(...) AT TIME ZONE tz</Mono>: the hour a clock change repeats is the later one,
        a skipped hour is read on the offset before the change), whatever zone the API process runs in. It
        is null for a date or time that doesn&apos;t exist (30 February, 24:00, a date alone, any other
        text): the widget answers 400, <Mono>rescheduleBooking()</Mono> 422 That date or time doesn&apos;t
        exist. The staff routes that take an instant (<Mono>/holds</Mono>, <Mono>/move</Mono>,{' '}
        <Mono>/duration</Mono>, <Mono>/relocate</Mono>) keep Zod&apos;s <Mono>datetime()</Mono>, which takes Z
        only and refuses a naive time with 400.
      </P>
      <P>
        Pepper&apos;s own venue-clock times read through it too: <Mono>zonedInstant(date, time, tz)</Mono> in{' '}
        <Mono>api/src/ai/tools/util.js</Mono> (the guest&apos;s hold_table, a retimed online order, a menu&apos;s
        go-live time, closed dates, when a supplier order went) calls <Mono>bookingInstant()</Mono> and throws a
        422 ToolError for a date or time that doesn&apos;t exist. So the Z instant Pepper sends to the
        widget&apos;s hold is the venue&apos;s time whatever zone the API process runs in.
      </P>
      <P>
        Never pass a naive date-and-time string as a parameter cast <Mono>::timestamp</Mono>: the statement
        is prepared, Postgres names the parameter&apos;s type, and postgres.js serializes a timestamp through{' '}
        <Mono>new Date(x).toISOString()</Mono>, which reads the string in the API process&apos;s zone before
        Postgres sees it. The widget&apos;s <Mono>/book</Mono>, admin-override,{' '}
        <Mono>rescheduleBooking()</Mono> and Pepper&apos;s <Mono>zonedInstant()</Mono> did, and were right
        only while the process ran in UTC.
      </P>

      <H3>Changing a booking from the sheet</H3>
      <P>
        <Mono>BookingSheet</Mono> shows an Edit row (Guest, Time, Ends, Table, Notes) with bookings Manage, none
        for a cancelled booking, and <Mono>ReadOnlyNotice</Mono> with View. Each editor is seeded when it
        opens and sends only what changed (nothing changed sends nothing), through the endpoints the drawer
        uses and with the drawer&apos;s results. The Time editor names the guest limits the change goes past
        (<Mono>GET /bookings/limits</Mono> with <Mono>booking_id</Mono>; Save waits while they load), the Table
        editor the picker&apos;s lines (<Mono>pickerLines.js</Mono>), and Save then reads Save past the limits.
        Each editor but Notes has the email tick (<Mono>EmailTick</Mono>, shown only for a booking with an
        email that is still ahead), sent as <Mono>notify: true</Mono> on the editor&apos;s last call. A refusal
        shows under Save in the API&apos;s words and the fields stay. While an editor is open, a tap on the
        dark area above the sheet only blurs the focused field (puts the keyboard away) instead of closing
        the sheet, so typed changes go only by Save or Cancel (or the sheet&apos;s X). After a save the sheet invalidates{' '}
        <Mono>[&apos;bookings&apos;, venue]</Mono> and, when the booking&apos;s venue day changed, calls{' '}
        <Mono>onDay(venueDay(starts_at, tz))</Mono>. Each editor keeps the booking&apos;s{' '}
        <Mono>updated_at</Mono> from when it opened (and from its own saves); when the live booking&apos;s
        differs (a change saved on another device, seen through the booking socket), the sheet shows
        Changed on another device with Load the latest, which seeds the editor again from the booking as it
        is now (a new <Mono>key</Mono>). The editors still send only what changed from their seed. The
        sheet&apos;s booking is the day&apos;s list row, or what this phone&apos;s editors saved when its{' '}
        <Mono>updated_at</Mono> is later (the gap before the list refetches, so an editor opened then keeps this
        phone&apos;s own save); a booking missing from the day&apos;s loaded list (moved to another day elsewhere)
        is read by its id (<Mono>GET /bookings/:id</Mono>, which answers the same row as the list through{' '}
        <Mono>staffRows()</Mono>; key <Mono>[&apos;bookings&apos;, venue, &apos;one&apos;, id]</Mono>), so the
        banner still shows (BK2 B review).
      </P>
      <DataTable
        head={['Editor', 'Calls', 'Notes']}
        rows={[
          ['Guest', 'PATCH /bookings/:id/guest with the changed keys of guest_name, guest_phone, guest_email, guest_notes (up to 1000 characters; blank is null, BK2 B), plus send_confirmation: true (a new email, the tick on by default) or notify: true (offered when the name, phone or email changed, the tick off by default)', 'The notes are not one of the fields whose change sends the modification (WATCHED in routes/bookings.js), so the notes alone send nothing and the editor offers no tick for them. A template using the guest_notes merge field shows the notes in whatever email goes next. A blank email is sent blank and stored as NULL. A new email links the customer with that email (linkCustomer with relink, below); a phone on a booking with no customer and no email links by phone.'],
          ['Time and covers', 'PATCH /bookings/:id/move { table_id: booking.table_id, starts_at: venueInstantIso(day, time, tz), covers (when changed) } when the day or time changed, so a new time and new covers are saved together or not at all (22 Dec 2026, outstanding 189; it used to send /move then /guest, and a refused /guest left the move); PATCH /bookings/:id/guest { covers } when only covers changed; notify on that one call (the tick on by default)', 'A 409 on the move shows That table is taken then and changes nothing. The move checks every table of a joined booking (assertAllocationFree, BK2 171). The capacity warning uses table_max_covers / combination_max_covers.'],
          ['Ends', 'PATCH /bookings/:id/duration { ends_at: venueInstantIso(day, time, tz), notify } (BK2 B)', 'The end time on the venue\'s clock; at or before the start\'s time it is the next day (a booking past midnight). The end is no guest limit, so no box. The tick is on by default. A 409 shows The table is taken before then. Changed is the typed time against the time the editor opened with (its seed), never the live row: an untouched Save sends nothing, even after another device changed the end.'],
          ['Table', 'One table: PATCH /bookings/:id/relocate { target_table_id, starts_at: booking.starts_at }. Two or more: PATCH /bookings/:id/tables { table_ids }. Unallocated: PATCH /bookings/:id/tables with its id. notify on the call (the tick off by default)', 'TablePicker.jsx. Each pick of one table other than the booking\'s runs the relocate first with dry_run: true (a query, retry off): the box says who would move (Saving moves: Bob (2) T2 to T1) or No one else moves, and, when moved.table is not the picked table (a table too small for the party grows into a combination with it that fits), Goes to T1 + T2, with the picker\'s seats line dropped; Save is one tap. The relocate cascade moves conflicting unlocked bookings; the sheet lists the response\'s displaced (Moved: Bob to T5). A 409 on /tables shows Those tables aren\'t all free then; a locked booking\'s 422 shows in its own words. Tables that aren\'t one of the venue\'s combinations are joined as one (comboForTables, below). Busy marks: busyTables() over useNearbyBookings() (the day before, the day and the day after), overlapping this booking, itself and INACTIVE_STATUSES left out (holds are not marked).'],
          ['Notes', 'PATCH /bookings/:id/notes { operator_notes }', 'The guest\'s notes are shown, and changed under Guest. The route answers the whole row and broadcasts it (booking.updated, BK2 171), so the other screens see the note. Notes never email.'],
        ]}
      />

      <H3>A new booking</H3>
      <P>
        <Mono>NewBookingSheet</Mono> (bookings Manage) has three ways. After any booking it invalidates
        the day&apos;s list and calls <Mono>onCreated(booking, venueDay(starts_at, tz), venue_id)</Mono>;
        both pages then go to that venue and day and open the new booking&apos;s sheet (BK2 B).
      </P>
      <DataTable
        head={['Way', 'Calls']}
        rows={[
          ['Free times', 'GET /api/bookings/slots?venue_id&date&covers (covers 1 to 99, any day: the staff grid). Times with a free place and no limits are plain chips; with a free place and limits, amber chips with a ! (data-limits) whose row\'s limits fill the box; today\'s list starts 15 minutes before now. A tap on a time holds it: POST /bookings/holds with the slot\'s table_id or combination_id, starts_at = slot_time, covers and guest_name TBC, no email. Book (Book past the limits with lines) confirms: POST /bookings { hold_id, guest_name, guest_email only when typed, guest_phone, covers, guest_notes, status: confirmed }. A new time, day, covers, way or venue, Cancel and leaving delete the hold (DELETE /bookings/holds/:id). An empty list says why, from the rows: no rows is a closed day; rows all begun (today, late) is The booking times today have passed; else no table free. Each points to Choose a table where it helps. staffTimes() (staffGrid.js) splits the rows.'],
          ['Free if others move', 'Rows still ahead with no free place (any reason: no_table, full) whose moves can free a combination (moves set) are listed apart in amber, full width, each with who moves where (movesText(moves): Free if others move: Smith (4) T4 to T6). The first tap asks, naming them again; the second holds with { combination_id: moves.combination_id, move_others: true }. When the hold\'s moved list is not empty, the sheet invalidates the day\'s list and the guest card shows movedText(moved) (Moved for this time: Smith (4) to T6. They stay moved if you cancel.); an empty list (the time had come free since the list) shows only the usual held line.'],
          ['Choose a table', 'POST /bookings/admin-override { venue_id, date, time (the venue\'s wall clock), covers (1 to 99), table_ids, guest_name, guest_email or null, guest_phone, guest_notes }: Manual allocation. The box holds GET /bookings/limits for the day, time and covers and the picker\'s lines (pickerLines.js); Book waits while they load. TablePicker.jsx: busy tables (busyTables() over useNearbyBookings() for slot_duration_mins) ask a second tap; two or more are joined (comboForTables). The Unallocated chip (the UNALLOCATED sentinel, picked alone) posts table_ids: [], and admin-override makes or uses the venue\'s Unallocated table (BK2 B).'],
          ['Walk-in', 'POST /bookings/admin-override { ..., date and time: now on the venue\'s clock rounded down to 5 minutes, table_ids, walk_in: true, guest_name only when typed (the server names it Walk In), guest_email: null, guest_phone, status: seated }. The box holds GET /bookings/limits with walk_in=true (closed, blocked, party_size and covers only) and the picker\'s lines. The day and time are read together from one moment (walkInNow()): the Now line and the day\'s busy marks follow the clock every 30 seconds and when the phone wakes, and Seat now reads the moment again at the tap and sends that. Free tables first; busy ones ask a second tap.'],
        ]}
      />

      <H3>The staff grid: GET /api/bookings/slots</H3>
      <P>
        <Mono>routes/bookings.js</Mono>, bookings View. Query <Mono>venue_id</Mono>, <Mono>date</Mono>{' '}
        (YYYY-MM-DD), <Mono>covers</Mono> (default 1) and <Mono>moves</Mono> (<Mono>true</Mono> or{' '}
        <Mono>false</Mono>, default true). The venue is read inside <Mono>withTenant()</Mono> (404 when it is
        not the caller&apos;s or not active). The list is{' '}
        <Mono>{'venueSlots(tx, venue, date, covers, { staff: true })'}</Mono> from{' '}
        <Mono>routes/slots.js</Mono>: <Mono>get_available_slots(venue, date, covers, p_staff,
        p_exclude_booking_id)</Mono> (migration 346, <Mono>346_bookings_staff_slots.sql</Mono>; the current
        definition is <Mono>368_bookings_slots_exception_days.sql</Mono>, 346&apos;s body with the override&apos;s id
        read from the uuid <Mono>v_override_id</Mono>, so an alternative schedule&apos;s open day no longer fails) with{' '}
        <Mono>p_staff</Mono> true gives every time of an open day: started times, times outside the
        booking window and blocked (cap 0) times too, a blocked time always as an <Mono>unavailable</Mono>{' '}
        row whatever <Mono>zero_cap_display</Mono> says (so the Timeline&apos;s grey strips show on every
        day). <Mono>p_exclude_booking_id</Mono> leaves an edit&apos;s own booking out of the covers count.
        The three-argument call (the widget, the public <Mono>GET /venues/:id/slots</Mono>) is the guest grid,
        as before. Each row adds <Mono>limits</Mono>, the lines a booking at that time goes past (
        <Mono>bookingLimits()</Mono>, worked from the same rows, no query per row), and{' '}
        <Mono>moves</Mono>: for a time still ahead with no free place, the widget&apos;s dry run{' '}
        <Mono>canWidgetDisplace(tx, venueId, covers, slot_time, slot_time + slotWindowMins())</Mono>, as{' '}
        <Mono>{'null | { combination_id, bookings: [{ guest_name, covers, from, to }] }'}</Mono> (BK2 B, R14):
        the bookings are <Mono>planDisplaceCombo()</Mono>&apos;s displacements for the combination chosen,
        each place named by <Mono>placeNames()</Mono> (a table by its label, a combination by its members&apos;
        labels joined with &apos; + &apos; in floor order). <Mono>moves=false</Mono> skips it (the Timeline and
        Pepper). Response: <Mono>{'{ venue_id, date, covers, timezone, slots }'}</Mono>. Nothing is written;
        the only guest names are those in <Mono>moves.bookings</Mono> (bookings View).
      </P>

      <H3>The limit lines: GET /api/bookings/limits and bookingLimits()</H3>
      <P>
        <Mono>bookingLimits(tx, {'{ venue, rules, date, time, covers, booking, walkIn, holdId, rows }'})</Mono> in{' '}
        <Mono>services/guestBookingSvc.js</Mono> is the one place a guest limit is worded. It answers{' '}
        <Mono>[{'{ code, text }'}]</Mono> in a fixed order; staff pass every one of them, and no staff route
        checks them (the screens and Pepper show them before saving). A table in use is not a limit: the
        route that books refuses it.
      </P>
      <DataTable
        head={['Code', 'Text', 'When']}
        rows={[
          ['closed', 'Closed on Mon 14 Dec in the schedule', 'The staff grid has no row that day.'],
          ['book_ahead', 'Mon 14 Dec is outside the booking window (guests book F to U days ahead)', 'A start still ahead before book_from_days or after book_until_days.'],
          ['off_grid', '12:10 isn\'t one of the booking times / 15:00 is outside the booking times (12:00 to 14:00)', 'No row at the time: inside a sitting\'s span, or outside every span.'],
          ['blocked', '12:30 is blocked in the schedule', 'The row at or before the time (within its sitting) is unavailable.'],
          ['doors_close', 'After the 13:00 doors close for online bookings', 'At or after the sitting\'s doors close, unless allow_widget_bookings_after_doors_close.'],
          ['cutoff', 'Inside the 60-minute booking cutoff / 12:00 has already passed', 'Inside cutoff_before_mins, or the start has begun.'],
          ['party_size', '8 people is over the usual 1 to 6 per booking', 'Outside min_covers to max_covers.'],
          ['covers', 'Over the 12:00 covers limit (full) / (3 covers left)', 'The time\'s covers left are fewer than the party.'],
        ]}
      />
      <P>
        An edit (<Mono>booking</Mono>) gets the time lines only when the start changes on the wall-clock
        text, <Mono>party_size</Mono> only when covers change, <Mono>covers</Mono> when either does, and none
        when neither does; its own covers are left out of the count. <Mono>holdId</Mono> leaves the staff
        member&apos;s own hold out the same way (<Mono>get_available_slots()</Mono>&apos;s{' '}
        <Mono>p_exclude_hold_id</Mono>, migration 346): the office New booking&apos;s guest step asks for the
        time it holds, and its hold&apos;s covers are the booking&apos;s, not another party&apos;s. A walk-in
        gets closed, blocked, party_size and covers only. <Mono>GET /api/bookings/limits</Mono> (bookings
        View) takes <Mono>venue_id</Mono>, <Mono>date</Mono> (a real day) and <Mono>time</Mono> (HH:MM,
        00:00 to 23:59; anything else is 400, as on <Mono>/slots</Mono> and admin-override),{' '}
        <Mono>covers</Mono> (1 to 999), optional <Mono>booking_id</Mono> and <Mono>hold_id</Mono> (each 404
        when not the tenant&apos;s at that venue) and <Mono>walk_in</Mono>, and answers{' '}
        <Mono>{'{ limits }'}</Mono>. Callers: <Mono>useLimits()</Mono> in <Mono>LimitsBox.jsx</Mono> (the
        phone, the drawer, the office&apos;s New booking) and Pepper&apos;s booking tools. When the request
        fails, <Mono>useLimits()</Mono> answers <Mono>failed</Mono> and one line, Couldn&apos;t check the
        usual limits (the error), so the box shows it with a Check again button and the save reads past
        the limits: never an empty box that reads as none. Lines about the tables picked (seats, joined
        tables) come from <Mono>pickerLines.js</Mono> on the screen and are not guest limits: one table
        outside its min_covers to max_covers, several tables over their seats only.
      </P>

      <H3>Emails on staff changes: notify and send_confirmation</H3>
      <P>
        <Mono>PATCH /bookings/:id/move</Mono>, <Mono>/guest</Mono>, <Mono>/duration</Mono>,{' '}
        <Mono>/relocate</Mono> and <Mono>/tables</Mono> take an optional <Mono>notify</Mono> boolean: the
        modification email goes after the commit when it is true and the start, end, covers, place or the
        guest&apos;s name, email or phone changed (<Mono>changedFrom()</Mono>). Drags on the Timeline send
        none. <Mono>/move</Mono> also takes an optional <Mono>ends_at</Mono> (after{' '}
        <Mono>starts_at</Mono>, else 422 ends_at must be after starts_at): the drawer&apos;s date and time
        save sends the new start and end in that one request, so one email carries both and a refusal
        changes nothing; without it the booking keeps its length. <Mono>/guest</Mono> also takes{' '}
        <Mono>send_confirmation</Mono>: with a new email on a booking that can be emailed, the
        confirmation goes to it instead of the modification. Whether an address is new and whether the
        guest can be emailed (an address, not closed, arrived or seated, still ahead) is{' '}
        <Mono>isNewEmail()</Mono> and <Mono>canEmailGuest()</Mono> in <Mono>shared/bookingEmail.js</Mono>:
        the route, Pepper&apos;s update_guest_details card and the screens&apos; ticks read that one rule,
        and since bookings wave 5 (23 Dec 2026) the email worker too, when the job runs: a confirmation
        or modification for a booking that has started or is arrived or seated is skipped and logged{' '}
        <Mono>skipped / booking_started</Mono> (Email System), so a tick hidden on the screen and a job
        queued some other way agree.
        Any change of <Mono>starts_at</Mono> clears <Mono>reminder_sent_at</Mono> in the same
        UPDATE and calls <Mono>rescheduleReminder(tenantId, before, after)</Mono> after the commit
        (Email System). Every queue call is fire and forget.
      </P>

      <H3>No manage link in staff answers: withoutToken()</H3>
      <P>
        The bookings plugin has a <Mono>preSerialization</Mono> hook that passes every answer through{' '}
        <Mono>withoutToken()</Mono> (<Mono>services/broadcastSvc.js</Mono>): <Mono>manage_token</Mono> is
        taken off an object, each element of an array and each object or array one level down (
        <Mono>{'{ moved, displaced }'}</Mono>), as <Mono>broadcastBooking()</Mono> already did for the
        socket. The guest routes (widget, manage page) keep it.
      </P>

      <H3>Joined tables: comboForTables()</H3>
      <P>
        <Mono>comboForTables(tx, tenantId, venueId, tableIds)</Mono> (<Mono>guestBookingSvc.js</Mono>; every
        query filters the tenant too, so it is safe in system mode) gives one of the
        venue&apos;s combinations for exactly those tables: an active one with exactly those members first,
        then any; else it makes one named the labels joined with &apos; + &apos; in floor order, seating
        the tables&apos; seats added up (one fewer as its minimum), switched on. Every table must be an
        active, allocatable table at the venue, else 422 That table is not at this venue. It answers{' '}
        <Mono>{'{ combinationId, tableId, added }'}</Mono>. Used by <Mono>POST /admin-override</Mono>,{' '}
        <Mono>PATCH /:id/tables</Mono> and Pepper. The stored minimum keeps the guest allocator off the
        join for smaller parties; it is no limit for staff, so <Mono>pickerLines.js</Mono> names a
        combination only for a party over its seats (9 people at T4 + T6, which seats 8), never under its
        minimum (outstanding 183, 22 Dec 2026). A single table&apos;s minimum is still named.
      </P>

      <H3>The customer link: linkCustomer()</H3>
      <P>
        <Mono>{'linkCustomer(tx, tenantId, { name, email, phone }, { relink })'}</Mono> in{' '}
        <Mono>routes/customers.js</Mono> answers a customer id or null. With an email: found or made by
        email (<Mono>upsertCustomer()</Mono>, a missing phone kept as it is); with <Mono>relink</Mono>{' '}
        (<Mono>PATCH /:id/guest</Mono>) the customer with that email is linked unchanged, or made from the
        booking when there is none. Without an email: a phone of at least 7 digits links the one
        non-anonymised customer with the same phone key (the last 10 digits, in SQL on both sides), else
        null; no customer is made from a phone. Callers: <Mono>POST /</Mono> and{' '}
        <Mono>POST /admin-override</Mono> after the commit (fire and forget), and{' '}
        <Mono>PATCH /:id/guest</Mono> in its transaction (a new email relinks; a cleared email keeps the
        link; a phone on a booking with no customer and no email links by phone). Guest bookings stay on{' '}
        <Mono>upsertCustomer()</Mono>.
      </P>

      <H3>move_others on POST /bookings/holds</H3>
      <P>
        <Mono>HoldBody.move_others</Mono> (optional boolean) counts only with a{' '}
        <Mono>combination_id</Mono>. When the combination isn&apos;t free (
        <Mono>{'combinationIsFree(..., { lock: true })'}</Mono>), the bookings in the way are moved with{' '}
        <Mono>tryDisplaceCombo(tx, venue_id, combination_id, startsAt, windowEnd)</Mono>, as the
        widget&apos;s hold does; null answers 409 No longer free, pick another time. Then the hold carries on
        as before (first member table, <Mono>assertAllocationFree()</Mono>, insert); a 409 there rolls the
        moves back with it. After the commit each moved row is broadcast (
        <Mono>broadcastBooking(&apos;booking.updated&apos;, b)</Mono>). The answer is the hold plus{' '}
        <Mono>moved</Mono>, who was moved and where (BK2 B, R14):{' '}
        <Mono>{'[{ booking_id, guest_name, covers, to }]'}</Mono> from <Mono>tryDisplaceCombo()</Mono>&apos;s
        displaced rows, <Mono>to</Mono> named as in the grid&apos;s moves; <Mono>[]</Mono> when the combination
        had come free since the time was listed. A hold without <Mono>move_others</Mono> answers the hold
        alone (no <Mono>moved</Mono> key), as before. Nothing checks the moves against the ones listed
        (176). The moves happen at hold time and stay if
        the hold is then let go, as the widget&apos;s do. Without <Mono>move_others</Mono> a busy combination is
        a 409 as before. The engine refuses a combination with a party that is in, a locked booking, a
        booking of another venue or a live hold, and re-checks after the moves (409{' '}
        <Mono>moves_changed</Mono>): Services &amp; Jobs, <Mono>occupancySvc.js</Mono>.
      </P>

      <H3>The walk-in marker: walk_in and source</H3>
      <P>
        A walk-in is <Mono>bookings.source = &apos;walk_in&apos;</Mono> (BK2 B, R13; the column says how a
        booking came in, NULL for a staff or website booking, which reports read as direct). <Mono>POST
        /bookings/admin-override</Mono> and <Mono>POST /bookings</Mono> (the confirm of a hold) take{' '}
        <Mono>walk_in: true</Mono>, which stores the source and, when no <Mono>guest_name</Mono> is sent, the
        name Walk In (<Mono>WALK_IN_NAME</Mono>). admin-override needs a <Mono>guest_name</Mono> or{' '}
        <Mono>walk_in</Mono> (else 400 guest_name Required). Every walk-in button sends it: the phone&apos;s
        Walk-in, the office New booking&apos;s Walk In and Manual allocation&apos;s Walk In. Screens show the
        Walk-in chip from the source (<Mono>walkIn.jsx</Mono>), never from the name: a guest may be called
        Walk In, and a walk-in may be renamed and stays one. Reports: the Booked through field&apos;s choice{' '}
        <Mono>walk_in</Mono> reads Walked in. No migration: walk-ins made before are not marked.
      </P>

      <H3>Dry run: PATCH /bookings/:id/relocate with dry_run</H3>
      <P>
        <Mono>dry_run: true</Mono> runs the relocate as it would run inside its transaction (the place, the
        moves engine&apos;s plan, the checks, the refusals) but takes no table lock and moves nobody (wave 2:
        it answers <Mono>planMoves()</Mono>&apos;s plan), then throws a <Mono>DryRun</Mono> error carrying{' '}
        <Mono>{'{ moved: { table }, displaced: [{ id, guest_name, covers, from, to }] }'}</Mono> (places named
        by <Mono>placeNames()</Mono>). A <Mono>.catch()</Mono> on <Mono>withTenant()</Mono> keeps a{' '}
        <Mono>DryRun</Mono> and throws anything else, and the route answers its answer: everything is rolled
        back, and nothing is broadcast, queued (no email, no reminder) or written. A refusal answers as the
        real call would. The phone&apos;s Table editor runs it on each pick of one table; the drawer does
        not yet. Its Save sends the listed ids as <Mono>expect_displaced</Mono>: a real run whose plan moves
        any other set of bookings answers 409 <Mono>moves_changed</Mono> (&quot;Who is in the way has
        changed: check who moves and save again&quot;), and the editor runs the dry run again.
      </P>

      <H3>The office New booking (NewBookingModal.jsx)</H3>
      <P>
        The slot step reads the staff grid (<Mono>[&apos;staff-slots&apos;, venue, date, covers]</Mono>, BK2 B,
        R12) and offers, through <Mono>staffTimes()</Mono>, free times (grid tiles), Past the usual limits
        (amber tiles with a !) and Free if others move (full-width rows naming who moves). The slot
        step&apos;s box is the chosen row&apos;s own <Mono>limits</Mono> (no request); the guest step keeps{' '}
        <Mono>GET /bookings/limits</Mono> with <Mono>hold_id</Mono>. Party size is 1 to 99: the 1 to 8
        buttons and <Mono>CoversInput</Mono> (its keypad below, <Mono>keypadBelow</Mono>). Continue holds
        the row&apos;s table or combination, or for a moves row its combination with{' '}
        <Mono>move_others: true</Mono>; the guest step then shows <Mono>movedText(moved)</Mono> (each step opens scrolled to its top, <Mono>bodyRef</Mono>). A refused
        hold, confirm or admin-override shows its message in red under the buttons (
        <Mono>nbm-error</Mono>), and a 409 on the hold or the confirm reloads the times; picking a time or
        holding again clears the last refusal (<Mono>clearRefusals()</Mono>). Walk In holds and confirms at
        once with <Mono>walk_in: true</Mono>. On a moves row the walk-in&apos;s hold moves the others too: on
        success the modal stays open on a done step (<Mono>nbm-done</Mono>: the covers and{' '}
        <Mono>movedText()</Mono>, Done or closing calls <Mono>onCreated</Mono>), and the form sheet&apos;s saved
        line adds who moved; when the confirm is refused, the walk-in&apos;s hold is deleted and who it moved
        stays listed under the buttons (BK2 B review). The old client displace path (<Mono>displaceAlloc</Mono>,{' '}
        <Mono>confirmDisplaceMutation</Mono>, the public <Mono>/venues/:id/slots</Mono> read) is gone.
        Manual allocation is unchanged (its own table list with Booked marks).
      </P>

      <H3>Asking first (AskFirst.jsx)</H3>
      <P>
        Three office controls do damage at one tap and ask first, in the page. When to ask and in what
        words is a pure rule that answers <Mono>{'{ title, text, yes, no }'}</Mono> or null (go at one tap);
        <Mono>components/bookings/AskFirst.jsx</Mono> draws it and ignores taps in its first 400 ms, since it
        can open under the finger that asked. The API is unchanged and takes each at once.
      </P>
      <DataTable
        head={['Rule', 'Asks', 'Where']}
        rows={[
          ['walkInAsk({ date, time, startMs, today, nowMs }) in walkInAsk.js', 'Walk In for a time more than 30 minutes (WALK_IN_NOW_MINS) from now, either way', 'NewBookingModal: the slot step and Manual allocation'],
          ['statusAsk(booking, next) in statuses.js', 'Cancelled only. PATCH /bookings/:id/status then queues the cancellation email (none with no guest_email), frees the table, cancels an open deposit request and refunds nothing', 'BookingDrawer (the Bookings page, the Timeline, Pepper\'s booking form) and the Bookings list\'s row menu. The phone has its own second tap for Cancelled and No show'],
          ['dayOffAsk({ day, dow, isOpen, exceptions, today }) in scheduleAsk.js', 'Switching a weekday off (PUT /venues/:id/schedule/template/:dow). Names an exception that keeps the day open', 'Schedule: DayCard'],
          ['exceptionDayAsk({ day, template, name }) in scheduleAsk.js', 'Switching an exception\'s open day off (a closed exception day does not fall back to the weekly template), and giving a day that has no template its own (with no sitting yet it has no times). Off with no sitting, or on with sittings, is one tap', 'Schedule: ExceptionDayCard'],
        ]}
      />
      <P>Test: <Mono>api/test/bookings-one-tap.test.mjs</Mono> (the rules, and that their words are what the server does).</P>

      <H3>Bookings with no email (migration 344)</H3>
      <P>
        <Mono>bookings.guest_email</Mono> and <Mono>booking_holds.guest_email</Mono> are nullable (migration
        344, <Mono>344_bookings_no_email.sql</Mono>), and the stand-in addresses the staff path used to store
        were set to NULL in existing rows. The four staff bodies share one local Zod piece,{' '}
        <Mono>GuestEmail</Mono> (trimmed; empty or spaces become null; else an email of up to 254 characters;
        nullable and optional, with no default, so <Mono>PATCH /:id/guest</Mono> leaves a missing key alone):{' '}
        <Mono>POST /bookings/holds</Mono>, <Mono>POST /bookings</Mono>, <Mono>POST /bookings/admin-override</Mono>{' '}
        and <Mono>PATCH /bookings/:id/guest</Mono>. The hold and admin-override inserts write{' '}
        <Mono>{'${body.guest_email ?? null}'}</Mono> (postgres.js throws on an undefined parameter); the confirm
        takes the body&apos;s email when the key is sent (blank clears the hold&apos;s) and the hold&apos;s otherwise.{' '}
        <Mono>upsertCustomer()</Mono> returns null without an email, so a no-email booking makes no customer
        (since BK2 a staff booking with a phone can link an existing customer: <Mono>linkCustomer()</Mono>).
        The phone sheet and the drawer show No email. Pepper&apos;s <Mono>create_booking</Mono> sends{' '}
        <Mono>{'input.guest_email ?? null'}</Mono>; <Mono>PLACEHOLDER_EMAILS</Mono> and <Mono>realEmail()</Mono> are
        gone. Who gets emails: see Email System.
      </P>
      <P>
        Tests: <Mono>api/test/bookings-staff-anywhere.test.mjs</Mono> (no email, the venue&apos;s day, the
        sheet&apos;s calls as sent, the staff free times and <Mono>move_others</Mono>, View and another tenant);{' '}
        <Mono>api/test/bookings-staff-limits.test.mjs</Mono> (BK2 A: the staff grid, the limit lines and
        their order, staff past each limit on every path, the guest paths still held, Pepper, the emails and
        reminder, the customer link, no manage link, zones, admin-override on the venue&apos;s clock; BK2 B
        tests 22 to 24: walk_in and source, who moves and the hold&apos;s moved list, guest_notes and the
        relocate dry run writing, queuing and broadcasting nothing).
      </P>
    </section>
  )
}
