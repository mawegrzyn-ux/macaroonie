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
        <Mono>components/bookings/phone.jsx</Mono>. They call the office&apos;s routes, plus one of their
        own: the staff free times, <Mono>GET /api/bookings/slots</Mono> (BK1, 10 Dec 2026).
      </P>
      <DataTable
        head={['File', 'What it is']}
        rows={[
          ['pages/mobile/MobileTimeline.jsx', '/mobile/timeline: a row per table (sort order; the unallocated row only when used), bookings as blocks along an hour axis (HOUR_W 120 px) that scrolls sideways with a sticky table column. The rows hold the table names and hour lines only; the bookings are buttons in one layer over them, placed by first row and rows covered, so a combination (member_table_ids) is one box over neighbouring rows and one linked box per run where its tables are apart (data-rows, data-pieces, the same data-id; a dashed edge, a link mark and "also T8"). The axis runs from the first sitting or booking to the last sitting\'s close plus 90 minutes or the last booking\'s end (GET /venues/:id/schedule/sittings-for-date), in venue hours (venueHours()). Today opens at now minus an hour with a red line at now, both on the venue\'s clock. Cancelled and no-show hidden unless asked.'],
          ['pages/mobile/MobileGuestList.jsx', '/mobile/guest-list: the day by time (venueTime()), search (name, or 3+ digits of the phone), status chips (Still to come = not INACTIVE_STATUSES), Arrived / Seated on the row when statusChoices() offers them and the booking is before them. A time saved onto another day (the sheet\'s onDay) takes the list there with Still to come and the search cleared, as a new booking does.'],
          ['components/bookings/phone.jsx', 'usePhoneVenue() (picked: maca_phone_bookings_venue, else the shared device\'s venue, else maca_today_venue, else the first), venueToday (re-exported from venueTime.js, so PhoneBadge.jsx and the two pages keep importing it from here), useDayBookings() (query key [\'bookings\', venue, date], the office Timeline\'s and Bookings page\'s, plus useRealtimeBookings()), useSetStatus() (PATCH /bookings/:id/status), allergyIn() (the 14 allergens and allergy words in guest or staff notes), VenueDayBar (the day as a button over an invisible date input), BookingSheet with its four editors, NewBookingSheet with its three ways, busyTables() and the table chips.'],
          ['components/bookings/venueTime.js', 'Booking times on the venue\'s clock (venues.timezone), built on localDateTime() and zonedInstant() from shared/localInfo.js. See Venue time below.'],
          ['components/bookings/tableRuns.js', 'tableRuns(tableIds, rowIndex): a booking\'s tables as runs of rows next to each other in the list as drawn (sort order, hidden rows left out), [{ start, ids }] top to bottom; tableIdsOf(booking). The one rule for a spanning card: the office Timeline\'s comboSpanMap and the phone timeline\'s boxes. phone.jsx adds useVenueTables() (query key [\'tables\', venue]) and tableText(booking, tables), which names a combination by its tables\' labels (its own name is free text), for the guest list and the sheet.'],
          ['components/bookings/statuses.js', 'SELECTABLE_STATUSES, statusChoices(rules, current) and INACTIVE_STATUSES: the one rule for which statuses a venue offers (enable_unconfirmed_flow, enable_reconfirmed_status, enable_arrived_status), used by BookingDrawer, the Bookings page and the phone.'],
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
        Bookings list page&apos;s time column and Today still read the device&apos;s clock (outstanding 173).
      </P>

      <H3>Changing a booking from the sheet</H3>
      <P>
        <Mono>BookingSheet</Mono> shows an Edit row (Guest, Time, Table, Notes) with bookings Manage, none
        for a cancelled booking, and <Mono>ReadOnlyNotice</Mono> with View. Each editor is seeded when it
        opens and sends only what changed (nothing changed sends nothing), through the endpoints the drawer
        uses and with the drawer&apos;s results: no email, no reminder change, no limits check. A refusal
        shows under Save in the API&apos;s words and the fields stay. While an editor is open, a tap on the
        dark area above the sheet only blurs the focused field (puts the keyboard away) instead of closing
        the sheet, so typed changes go only by Save or Cancel (or the sheet&apos;s X). After a save the sheet invalidates{' '}
        <Mono>[&apos;bookings&apos;, venue]</Mono> and, when the booking&apos;s venue day changed, calls{' '}
        <Mono>onDay(venueDay(starts_at, tz))</Mono>.
      </P>
      <DataTable
        head={['Editor', 'Calls', 'Notes']}
        rows={[
          ['Guest', 'PATCH /bookings/:id/guest with the changed keys of guest_name, guest_phone, guest_email', 'A blank email is sent blank and stored as NULL. No customer relink, no email (outstanding 166).'],
          ['Time and covers', 'PATCH /bookings/:id/move { table_id: booking.table_id, starts_at: venueInstantIso(day, time, tz) } when the day or time changed, then PATCH /bookings/:id/guest { covers } when covers changed', 'A 409 on the move shows That table is taken then and sends nothing else. Only the table sent is checked, as in the drawer: a joined booking\'s other tables are not (outstanding 171). The capacity warning uses table_max_covers / combination_max_covers.'],
          ['Table', 'One table: PATCH /bookings/:id/relocate { target_table_id, starts_at: booking.starts_at }. Two or more: PATCH /bookings/:id/tables { table_ids }. Unallocated: PATCH /bookings/:id/tables with its id', 'The relocate cascade moves conflicting unlocked bookings; the sheet lists the response\'s displaced (Moved: Bob to T5). A 409 on /tables shows Those tables aren\'t all free then; a locked booking\'s 422 shows in its own words. Busy marks come from busyTables(): the day\'s list, member_table_ids ?? [table_id], overlapping this booking, itself and INACTIVE_STATUSES left out (holds and the day before\'s bookings are not marked).'],
          ['Notes', 'PATCH /bookings/:id/notes { operator_notes }', 'The guest\'s notes are shown, not changed. No broadcast, as in the drawer (outstanding 171).'],
        ]}
      />

      <H3>A new booking</H3>
      <P>
        <Mono>NewBookingSheet</Mono> (bookings Manage) has three ways. After any booking it invalidates
        the day&apos;s list and calls <Mono>onCreated(booking, venueDay(starts_at, tz), venue_id)</Mono>.
      </P>
      <DataTable
        head={['Way', 'Calls']}
        rows={[
          ['Free times', 'GET /api/bookings/slots?venue_id&date&covers (covers within the venue\'s min_covers / max_covers). A tap on a free time holds it: POST /bookings/holds with the slot\'s table_id or combination_id, starts_at = slot_time, covers and guest_name TBC, no email. Book confirms: POST /bookings { hold_id, guest_name, guest_email only when typed, guest_phone, covers, guest_notes, status: confirmed }. A new time, day, covers, way or venue, Cancel and leaving delete the hold (DELETE /bookings/holds/:id).'],
          ['Free if others move', 'Slots with moves (not available, reason no_table) are listed apart in amber. The first tap asks; the second holds with { combination_id: moves.combination_id, move_others: true }. When the hold answers moved above 0, the sheet invalidates the day\'s list and the guest form says the moved bookings stay moved if the hold is let go; moved 0 (the time had come free since the list) shows only the usual held line.'],
          ['Choose a table', 'POST /bookings/admin-override { venue_id, starts_at: venueInstantIso(day, time, tz), covers (1 to 99), table_ids, guest_name, guest_email or null, guest_phone, guest_notes }: Manual allocation, no limits. Busy tables (busyTables() over the day\'s list for slot_duration_mins) ask a second tap; two or more are joined. No Unallocated choice (outstanding 172).'],
          ['Walk-in', 'POST /bookings/admin-override { ..., starts_at: now on the venue\'s clock rounded down to 5 minutes, table_ids, guest_name: typed or Walk In, guest_email: null, guest_phone, status: seated }. The day and time are read together from one moment (walkInNow()): the Now line and the day\'s busy marks follow the clock every 30 seconds and when the phone wakes, and Seat now reads the moment again at the tap and sends that. Free tables first; busy ones ask a second tap.'],
        ]}
      />

      <H3>Staff free times: GET /api/bookings/slots</H3>
      <P>
        <Mono>routes/bookings.js</Mono>, bookings View. Query <Mono>venue_id</Mono>, <Mono>date</Mono>{' '}
        (YYYY-MM-DD), <Mono>covers</Mono> (default 1). The venue is read inside{' '}
        <Mono>withTenant()</Mono> (404 when it is not the caller&apos;s or not active). The list is{' '}
        <Mono>venueSlots(tx, venue, date, covers)</Mono> from <Mono>routes/slots.js</Mono>, the same work as
        the public <Mono>GET /venues/:id/slots</Mono> (split out of it with no change of output; the public
        route&apos;s dead <Mono>isAdminCall</Mono> / <Mono>displace_candidate</Mono> branch is gone: it has no
        sign-in, so it never ran), so the times and their filters are the public route&apos;s. For each slot
        with <Mono>reason</Mono> <Mono>no_table</Mono> (the sitting has room, no table free) it asks the
        widget&apos;s dry run,{' '}
        <Mono>canWidgetDisplace(tx, venueId, covers, slot_time, slot_time + slotWindowMins())</Mono>{' '}
        (<Mono>slot_duration_mins + buffer_after_mins</Mono>). Response:{' '}
        <Mono>{'{ venue_id, date, covers, timezone, slots }'}</Mono>, each slot as the public route&apos;s plus{' '}
        <Mono>{'moves: null | { combination_id }'}</Mono>. Nothing is written and no guest names are returned.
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
        <Mono>moved</Mono>, how many bookings were moved (0 when the combination had come free since the
        time was listed; who moved is not listed, outstanding 174); a hold without{' '}
        <Mono>move_others</Mono> answers the hold alone, as before. The moves happen at hold time and stay if
        the hold is then let go, as the widget&apos;s do. Without <Mono>move_others</Mono> a busy combination is
        a 409 as before. The engine refuses a combination with a party that is in, a locked booking, a
        booking of another venue or a live hold, and re-checks after the moves (409{' '}
        <Mono>moves_changed</Mono>): Services &amp; Jobs, <Mono>occupancySvc.js</Mono>.
      </P>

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
        <Mono>upsertCustomer()</Mono> returns null without an email, so a no-email booking makes no customer.
        The phone sheet and the drawer show No email. Pepper&apos;s <Mono>create_booking</Mono> sends{' '}
        <Mono>{'input.guest_email ?? null'}</Mono>; <Mono>PLACEHOLDER_EMAILS</Mono> and <Mono>realEmail()</Mono> are
        gone. Who gets emails: see Email System.
      </P>
      <P>
        Tests: <Mono>api/test/bookings-staff-anywhere.test.mjs</Mono> (no email, the venue&apos;s day, the
        sheet&apos;s calls as sent, the staff free times and <Mono>move_others</Mono>, View and another tenant).
      </P>
    </section>
  )
}
