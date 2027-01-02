// src/pages/docs/office-bookings.jsx
// The Docs page's "Office bookings" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'office-bookings'
export const label = 'Office bookings'
export const order = 210

export function Section() {
  return (
    <section id="office-bookings" data-doc="">
      <H2>Office bookings</H2>
      <P>
        The office&apos;s Service pages since Counter steps 4 and 5 (23 Dec 2026, no migration): Timeline,
        Bookings, Customers, Booking hours, Tables and Booking rules, drawn with the kit
        (<Mono>docs/OFFICE_UI.md</Mono>). What a page works out is a plain module beside it that{' '}
        <Mono>api/test/bookings-office-pages.test.mjs</Mono> reads.
      </P>
      <DataTable
        head={['File (admin/src)', 'What it is']}
        rows={[
          ['pages/Bookings.jsx, components/bookings/dayList.js', 'A day as a list. dayList.js: choices() and SHOWS (Expected and here, Not confirmed, Left, Cancelled or no show, All), minutesLate() (10 minutes past its time, not marked, its time still running), matches() (name, email, phone by its digits, reference), daySentence() (the Timeline\'s sentence too) and bySitting() (each booking under the shortest sitting that holds its time). useRealtimeBookings() keeps it live.'],
          ['components/bookings/BookingDrawer.jsx', 'One booking: inlineMode beside the page, else the kit\'s Drawer over it. The status, nextStatus() (statuses.js) as the big button, then a row for each thing about it that opens its editor in its place. onUpdated(row) gets the API\'s row; Bookings and the Timeline follow it to another day.'],
          ['components/bookings/editors.jsx', 'The editors, shared with the phone\'s sheet: GuestEditor, TimeEditor, TableEditor, NotesEditor (EndsEditor is the phone\'s). useEditing() knows when the booking was changed elsewhere since one opened, useFreshBooking() shows what was just saved until the list has it. With office: the end beside the start and following it (one PATCH /move), a tap moves to one table and Join tables is a choice, the seats on every table, and KnownGuests.'],
          ['components/bookings/useNewBooking.js', 'The engine of a new booking, for NewBookingModal.jsx and the phone\'s NewBookingSheet: three ways (times, table, walkin), the hold, the limits, what is missing. Holds go one at a time (line) and carry a turn: one answered for a time no longer picked is let go, and one that ran out is taken again at Book. A time put in from outside (Pepper\'s form) is picked but not held: Book holds and books in one go. A walk-in is now (walkInNow()).'],
          ['components/bookings/NewBookingModal.jsx, BookedNote.jsx', 'The window: when and where, who, and the booking read back. onCreated(day, booking); the page then shows BookedNote.'],
          ['pages/Customers.jsx, components/bookings/CustomerPanel.jsx, customerCsv.js', 'The group\'s customers. visitsText() counts the bookings whose time has passed and that weren\'t cancelled or a no show, plus visit_count.'],
          ['pages/Schedule.jsx, components/bookings/scheduleWords.js', 'Booking hours: the usual week beside closed days and special hours. The words are scheduleWords.js\'s, closedDayText() is shown on the Timeline and Bookings too.'],
          ['pages/Tables.jsx', 'Tables in one list (drag saves the order), joins, never-joins and sections. joinWarnings() says why a join is never used by itself.'],
          ['pages/Rules.jsx', 'The rules as sentences with boxes in them; three sections and the deposits, each its own Save.'],
        ]}
      />

      <H3>What the API gives them</H3>
      <DataTable
        head={['Route', 'Since these pages']}
        rows={[
          ['GET /venues/:id/schedule/sittings-for-date?date=', '{ sittings, closed }: closed is null, or why the day has none: { by: exception, name }, { by: date } or { by: week }.'],
          ['GET /venues/:id/schedule/exceptions', 'taken on a closure that isn\'t over: { bookings, guests, first_day, days: [{ day, bookings }] } still on its dates, for a role that can see bookings, else null.'],
          ['Any change under /venues/:id/schedule', 'Broadcasts booking.hours { venue_id } to the venue\'s bookings room. The booking. prefix matters: staffRoom() (config/ws.js) sends any other type of a bare venue id nowhere.'],
          ['GET /customers?q=', 'A phone number is found by its digits, with or without spaces, 0 or +44 (phoneSearch() in shared/phone.js). With offset each row has visits, and sort=visits.'],
          ['GET /customers/:id', 'venue_timezone on each booking.'],
          ['linkCustomer() (POST /bookings, /admin-override, PATCH /:id/guest)', 'A staff booking with a phone and no email: the one customer with the number (phoneKey(), the last 10 digits), a new one when nobody has it, the one with the same name when several do, else none. An email nobody has goes to the customer the guest already is by phone. relinkByPhone(): a phone put right on a booking corrects the customer that booking made, or moves the booking to whoever has the new number. Taken one at a time for a number (pg_advisory_xact_lock). Never for Walk In or TBC, nor the widget\'s bookings.'],
          ['PATCH /bookings/:id/tables', 'table_ids: [] puts the booking on the No table yet row (the venue\'s Unallocated table, made if it has none).'],
          ['GET /bookings?venue_id=&date=', 'The whole day (up to 2,000); any wider query keeps its hundred a page.'],
          ['PATCH /bookings/:id/relocate', 'Tables with no section now find their join: whether a join crosses sections is worked out in SQL, as postgres.js reads a null inside an array as the text NULL.'],
        ]}
      />
      <P>
        Two sittings that overlap each list the times they share, so <Mono>GET /bookings/slots</Mono> has those
        times twice; <Mono>staffTimes()</Mono> offers each once, as the row that costs least (a free place, then
        one past a limit, then one that moves others).
      </P>

      <H3>When guests arrived, sat down and left (migration 454)</H3>
      <P>
        <Mono>arrived_at</Mono>, <Mono>seated_at</Mono>, <Mono>left_at</Mono> and <Mono>planned_mins</Mono> on <Mono>bookings</Mono> are written by the trigger{' '}
        <Mono>bookings_real_times()</Mono> when <Mono>status</Mono> changes, whoever changes it: no route sets them. A time is kept only from three hours before the
        booking to three hours after it. A step back clears what comes after it, set aside in <Mono>times_undone</Mono> and put back when the status returns within ten
        minutes. Test data has none. Reports read them through the bookings subject: real length is Seated to Left, five minutes or more.
      </P>
    </section>
  )
}
