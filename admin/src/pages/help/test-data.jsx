// src/pages/help/test-data.jsx
// The Help page's "Test Data (pre-prod)" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, DataTable } from './parts.jsx'

export const id = 'test-data'
export const label = 'Test data'
export const order = 530

export function Section() {
  return (
    <section id="test-data" data-help="">
      <H2>Test data</H2>
      <P>
        The <strong>Test data</strong> page fills a venue with made-up records, to try things out before
        it opens. It is not for a venue that is trading: what you add sits among the real records, on the
        venue&apos;s pages and in its reports, until you delete it here. It works at the venue in the bar at
        the top, and has three tabs: <strong>Bookings</strong>, <strong>Till sales</strong> and{' '}
        <strong>Food safety and checklists</strong>. Each adds, and deletes again only what was made here.
        Nothing is added before the page has said what, and a delete counts first and asks you to type
        DELETE.
      </P>
      <H3>Add test bookings</H3>
      <P>
        Fills a date range with practice bookings named <strong>Test Guest 1</strong>,
        <strong> Test Guest 2</strong> and so on: about as many of the tables at each sitting as you say,
        with the booking status you pick. It asks before it adds them, as those tables are then taken for
        real guests too. Days the venue is closed are left empty. The times are the venue&apos;s own clock,
        as the Timeline shows them. Each one is marked as a test booking,
        so Delete test bookings can find it later. No deposit is taken.
      </P>
      <H3>Delete test bookings</H3>
      <P>
        Deletes the test bookings made here, between the two days you choose or every test
        booking of the venue. The dates are the venue&apos;s days, as the Timeline shows them:
        a test booking at 00:30 is on that day. Press <strong>Delete test bookings</strong>: it first says how
        many it will delete and what it keeps, then asks you to type DELETE. With nothing to delete it says so and
        asks for nothing. The two days start as the ones you just added. If test bookings
        were made or removed after it counted, it deletes nothing, counts again and asks you
        to type DELETE again.
      </P>
      <DataTable
        head={['Booking', 'What happens']}
        rows={[
          ['Made with Add test bookings', 'Deleted for good.'],
          ['Made here but paid by card', 'Kept and counted, for good: its card payment record is never deleted, so neither Delete test bookings nor Delete booking can remove it. Cancel it from the booking (and refund it if money was taken) so it no longer holds its table.'],
          ['A test booking staff gave a guest\'s name, email or phone', 'Kept: changing the guest\'s details (on the booking, or by asking Pepper) makes it that guest\'s booking, no longer a test one.'],
          ['Any other booking', 'Kept: guests\' bookings from the widget, bookings staff made, walk-ins and Pepper\'s bookings are never touched, even when they fall in the dates you chose. Test bookings made before December 2026 are not marked, so they stay too: delete those one at a time with Delete booking on the booking.'],
        ]}
      />
      <H3>Add past till sales</H3>
      <P>
        Fills past days with till sales, as if the venue's tills and kiosks had taken them,
        so Till reports and the report builder have something to show. Pick the
        <strong> First day</strong> and the <strong>Last day</strong> (days before today, about three years
        back at most; between midnight and the time the trading day starts, yesterday still
        counts as today) and how many <strong>orders a day</strong> on average. Press
        <strong> See what it would add</strong> to see roughly how many it will make, then
        <strong> Add them</strong>.
      </P>
      <DataTable
        head={['What', 'What it makes']}
        rows={[
          ['Orders', 'Tables with guests and counter orders through the day, busiest at lunch and dinner, more on Fridays and Saturdays and in December than in the summer. Each one with the venue\'s own menus, prices, order types, charges, discounts and promotions, numbered by its till, and taken by the venue\'s staff (nobody after their last working day). A table in an area with its own revenue stream sells in that stream. A party sits at a table big enough for it, and a table takes its next party a few minutes after the last one has paid. A venue with no till yet gets two stand-in tills: T1 at the counter and T2 at tables.'],
          ['Kiosks', 'When the venue has self-order kiosks, about a third of the orders come from them, some paid at the counter.'],
          ['Payments', 'Mostly card, some cash (with change), now and then a voucher, a split bill between guests or a tip.'],
          ['Now and then', 'A void, a comp, a discount, an optional charge taken off, a cancelled order or a refund. When the person on the till can\'t do it, a manager approves it, as on the till.'],
          ['The day', 'Opened and closed by the venue\'s staff, with the cash counted (usually what the till expected).'],
        ]}
      />
      <P>
        Days with real till sales are left alone, and days the venue is closed are left out
        unless you untick <strong>Leave out days the venue is closed</strong>. Making the same
        days again replaces the test days made before. A long range goes a few weeks at a
        time: <strong>Stop after these days</strong> stops it and keeps the days already
        made. Keep the page open, at that venue, until it is finished: leaving it stops it the same way.
      </P>
      <P>
        In <strong>Till reports</strong> test days are marked <strong>Test sales</strong>,
        have no Z number and never go into Cash-up. Their checks aren't on any till,
        kitchen screen or venue hub. The report builder reads them like real sales and
        can't tell them apart, so clear them when you are done.
      </P>
      <H3>Delete test till sales</H3>
      <P>
        Deletes only the days made here, with their checks, between the two days you
        choose or every test day of the venue, after you type DELETE. Real till sales are
        never removed.
      </P>
      <H3>Made-up food safety logs and checklists</H3>
      <P>
        On the page this is <strong>Add past food safety logs and checklists</strong>. Choose a past date range (up to today, a year at most) and what to make. Press
        <strong> See what it would add</strong> to see roughly how much it will make, then
        <strong> Add them</strong>.
      </P>
      <DataTable
        head={['What', 'What it makes']}
        rows={[
          ['Fridge and freezer temperatures', 'One reading per fridge or freezer per check time, inside its limits.'],
          ['Hot and cold hold checks', 'One reading per hold station per hold check time, inside its limits.'],
          ['Cooking checks', 'Each cooking session gets its required number of checks, with dishes picked at random from your published menus, all at 75°C or above.'],
          ['Past orders to suppliers', 'One per supplier per delivery day (the venue\'s own delivery days if set) for the items on the venue\'s order lists, most of them, around their usual amounts.'],
          ['Delivery checks', 'Fills in the check of every delivery booked in, in the range, that has none: the supplier, the items that arrived, and the chilled / frozen temperatures by each item\'s storage (chilled 1-5°C, frozen -22 to -18°C).'],
          ['Checklists and audits', 'Daily, weekly and monthly checklists (the monthly audit included) marked complete with every task ticked. Pick which checklists to include. One that someone had already started is completed and ticked off too.'],
        ]}
      />
      <P>
        <strong>Put about 3% of the readings out of range</strong>: roughly that share falls
        outside the limits, each with a corrective action written in, so reports and the
        Overview tiles show what a real log looks like. 0 keeps everything in range.
        <strong> Leave out days the venue is closed</strong> leaves closed days empty.
        Days that already have a reading are left alone, so running it twice does not
        double anything up. Readings are signed with your venue staff names.
      </P>
      <H3>Delete test food safety logs and checklists</H3>
      <P>
        Deletes only what was made here, for the days and kinds you choose, after
        you type DELETE. Readings and checklists people filled in are never deleted. A
        checklist someone had started before it was finished here stays finished.
      </P>
      <H3>Import old records</H3>
      <P>
        <strong>Import old records</strong> (Admin in the menu) is a page of its own, for a venue that kept its
        checklists and food safety logs in the old Excel workbook. It is done once for a venue, and there is no
        button that takes the records out again. Make the venue&apos;s checklists on <strong>Checklists</strong>{' '}
        first: the old ones are matched to them by their tasks.
      </P>
      <P>
        Choose the file, press <strong>Check the spreadsheet</strong> and read what it found, a sheet at a time:
        how many records it would add, what is left out and why, and any fridges and check times it would set up.
        Nothing is added yet. Then <strong>Add</strong> asks once more, with the venue&apos;s name. Records already
        there are never changed, so the same file twice does no harm. Another venue or another file needs
        checking again.
      </P>
    </section>
  )
}
