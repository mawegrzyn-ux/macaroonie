// src/pages/help/timeline.jsx
// The Help page's "Using the Timeline" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'timeline'
export const label = 'Using the Timeline'
export const order = 120

// ── TIMELINE ────────────────────────────────────
export function Section() {
  return (
    <section id="timeline" data-help="">
      <H2>Using the Timeline</H2>
      <P>
        The <strong>Timeline</strong> is a day at one venue: a row for each table, the hours across the top, and
        a coloured tile for each booking. The line under its name says how the day stands: how many bookings and
        guests, how many are here, and how many are late.
      </P>

      <H3>Moving around</H3>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>The arrows at the top go a day back or on, the date picks any day, and <strong>Today</strong> comes back.</li>
        <li>It opens on the restaurant&apos;s today, an hour before now. Another day opens just before its first sitting. Swipe or scroll sideways for the rest.</li>
        <li>A day you pick is kept while you move around the app, until the next reload.</li>
        <li>Table names and section names stay at the left as you scroll.</li>
        <li>Change the venue in the bar at the top (see Side menu, The venue you are working at).</li>
      </ul>

      <H3>Times are the restaurant's clock</H3>
      <P>
        The Timeline, a booking&apos;s panel and New booking show and take every time on the
        restaurant&apos;s own clock (its time zone on the Venues page), whatever time zone this
        computer or tablet is set to. A day runs from midnight to midnight at the restaurant, so a
        booking at 00:30 is on the next day. <strong>Today</strong> and the red line at now are the
        restaurant&apos;s too. The same goes for the phone&apos;s booking pages.
      </P>
      <H3>Reading the Timeline</H3>
      <P>
        Time columns on the Timeline are colour-coded to help you see availability at a glance:
      </P>
      <DataTable
        head={['Column colour', 'Meaning']}
        rows={[
          ['White / clear', 'The venue is open at this time and there is available capacity.'],
          ['Grey', 'The venue is closed at this time (before/after sittings, between sittings) OR a slot cap has been explicitly set to 0. A time set to 0 is grey on every day, past days and times that have begun too, whether or not your website lists blocked times.'],
          ['Blue card', 'A confirmed booking occupies this table at this time.'],
          ['Light blue card', 'A combination booking spanning multiple table rows.'],
        ]}
      />
      <InfoBox type="info">
        A grey column means the venue is closed at that time or the slot cap is set to 0. A fully-booked
        slot stays white — it is still structurally open. If a table shows white but has no booking
        card, there is room. Staff can still book a grey time: tap it, and the window says which rule it breaks.
      </InfoBox>

      <H3>Booking tile colours</H3>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-6">
        {[
          ['Not confirmed', '#fed7aa', '#f97316'],
          ['Confirmed', '#bfdbfe', '#3b82f6'],
          ['Re-confirmed', '#c7d2fe', '#6366f1'],
          ['Pending payment', '#fde68a', '#d97706'],
          ['Arrived', '#a5f3fc', '#0891b2'],
          ['Seated', '#86efac', '#16a34a'],
          ['Checked out', '#e5e7eb', '#9ca3af'],
          ['Cancelled', '#fca5a5', '#ef4444'],
          ['No show', '#d1d5db', '#9ca3af'],
        ].map(([label, bg, border]) => (
          <div
            key={label}
            className="flex items-center gap-2 px-2.5 py-2 rounded-lg border-l-4 text-sm"
            style={{ background: bg, borderLeftColor: border }}
          >
            {label}
          </div>
        ))}
      </div>

      <H3>A closed day</H3>
      <P>
        On a day with no booking hours the whole grid is grey and a line above it says why: the closure&apos;s
        name, or that there are no booking hours on that day of the week. Bookings already taken for it stay on
        the grid.
      </P>

      <H3>Opening a booking</H3>
      <P>
        Tap a tile. The booking opens beside the grid on a wide screen, and over it on a tablet. The grid has the
        whole width until then. See A booking&apos;s panel, under Managing Bookings.
      </P>

      <H3>View</H3>
      <P>
        <strong>View</strong>, at the top, has the switches for how the Timeline is drawn. They are kept in this
        browser.
      </P>
      <DataTable
        head={['Switch', 'What it does']}
        rows={[
          ['Hide finished and cancelled', 'Leaves out cancelled, no-show and checked-out bookings.'],
          ['Tables by section', 'Shows the section names between groups of tables.'],
          ['Booking beside the grid', 'On: a booking opens beside the grid when there is room. Off: it always opens over it.'],
          ['More on each booking', 'Taller tiles, with the phone number and the table under the name. Off: one line, how many and the name. Its size (S, M, L) is in Settings.'],
          ['Manual', 'A drag moves no other booking. See Manual Mode below.'],
          ['Refresh, Full screen', 'Loads the day again; fills the screen, for a host stand. Escape or Small screen leaves it.'],
        ]}
      />

      <H3>Making a new booking</H3>
      <P>
        Tap an empty place on the grid: New booking opens with that table and time in. Or press{' '}
        <strong>New booking</strong> at the top for the free times. See New booking.
      </P>

      <H3>Drag to reschedule (desktop)</H3>
      <P>
        Click and drag any booking tile to move it. While you drag, the black label above the tile says
        what letting go will save: the time and the table, for example
        <strong> 19:00 to 20:30 · T3</strong>. Release to save it. Everyone else sees the change straight
        away. No email goes to the guest.
      </P>
      <div className="space-y-2 mb-4">
        {[
          ['Same row, new time', 'Drag left or right — the booking moves to the new time in steps of 15 minutes, keeping its current table and duration.'],
          ['Different table row, same or new time', 'Drag up or down (with or without a horizontal shift) — the system automatically finds the best table arrangement for the booking\'s party size anchored to the table you drop onto. See Dropping on another table below.'],
        ].map(([label, desc]) => (
          <div key={label} className="flex gap-3 items-start border rounded-lg px-3 py-2.5 text-sm">
            <span className="font-semibold w-52 shrink-0">{label}</span>
            <span className="text-muted-foreground">{desc}</span>
          </div>
        ))}
      </div>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li><strong>Only changing the table?</strong> A small wobble sideways keeps the time, wherever the tile is on the screen.</li>
        <li><strong>Need a time that is off the screen?</strong> Drag the tile sideways to the left or right edge of the grid and hold it there: the grid scrolls until you move back from the edge.</li>
        <li><strong>T3 + more</strong> on the label means the party is too big for T3 alone, so T3 will be joined to other tables (see Dropping on another table below).</li>
      </ul>

      <H3>Undo a move</H3>
      <P>
        After a move, a line at the bottom of the Timeline says what was saved, for example
        <strong> Moved Alex Smith to T3, 19:00 to 20:30.</strong> It also names anyone who was moved to
        make room. Tap <strong>Undo</strong> to put the booking back on its old table and time, and
        everyone who made room back on theirs. The line stays for 30 seconds, or until you close it,
        move another booking or change the day. If the booking has been changed since, Undo leaves it as it is. If someone else has the old table by then, Undo never moves
        them: a red line says why it could not put everything back. A move that can&apos;t be saved says why in a red line too, and the
        booking stays where it was.
      </P>

      <H3>Dropping on another table</H3>
      <P>
        When you drop a booking on a <em>different</em> table row, Macaroonie automatically works
        out the best table arrangement for the booking's party size, anchored to the table you
        dropped on:
      </P>
      <ol className="space-y-2 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li><strong>The table alone first</strong>, when it seats the whole party.</li>
        <li><strong>Then a join</strong>: if one of your Tables that join has the table and enough seats, the smallest that fits is used.</li>
        <li><strong>Adjacent tables third</strong> — if no combination fits, the system expands outward from the target table (using your table sort order) until there is enough combined capacity.</li>
      </ol>
      <P>
        If any of the tables in the chosen arrangement are already occupied at that time, the
        system tries to move the conflicting booking to another free table. If no free table
        exists, that booking is moved to the <strong>No table yet</strong> row at the top.
      </P>

      <H3>Bookings with no table yet</H3>
      <P>
        A row at the very top of the Timeline, <strong>No table yet</strong> in orange, appears when
        the system has been unable to find a free table for a displaced booking during a
        smart-allocation cascade.
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li>Bookings there <strong>still exist and are confirmed</strong>: they just have no table yet.</li>
        <li>You can&apos;t drop a booking into the row. To take one off its table, open it, tap its table and pick <strong>Unallocated</strong>.</li>
        <li>Drag one to a table to give it one, or open it and pick a table.</li>
        <li>The row goes once every booking in it has a table.</li>
      </ul>
      <InfoBox type="warn">
        Resolve unallocated bookings before the service starts. Guests with unallocated bookings
        have no table and will need to be seated manually.
      </InfoBox>

      <H3>Manual Mode</H3>
      <P>
        <strong>Manual</strong>, under <strong>View</strong>, switches off smart cascade displacement. While it is on an
        amber <strong>Manual</strong> shows at the top of the Timeline. In Manual Mode, dragging a booking
        to a new table places it there directly — even if another booking is already in that
        slot. No conflicts are moved, and none loses its table.
      </P>
      <P>
        Use Manual Mode when you want to rearrange tables yourself, create a deliberate
        temporary overlap, or resolve a complex seating puzzle step by step. Overlapping
        tiles still show the red stop-sign badge so you can see exactly what needs fixing.
        Turn Manual Mode off when you're done to restore the smart cascade behaviour.
      </P>
      <InfoBox type="warn">
        Manual Mode can create double-bookings on the same table. Always check for red
        stop-sign badges before the service starts and resolve any overlaps.
      </InfoBox>

      <H3>Accessing a booking stacked beneath another</H3>
      <P>
        When two bookings overlap on the same table row, the top tile receives taps normally.
        To open the one <em>beneath</em> it, press and hold the top
        tile for <strong>5 seconds</strong> without moving your finger: the booking underneath
        opens instead. Moving more than a few pixels during the hold
        cancels it and starts a normal drag.
      </P>

      <H3>Hold to drag (mobile / touch screen)</H3>
      <P>
        On a touch device, tap a booking tile to open it. To drag it, press and hold
        for <strong>0.25 seconds</strong> until the tile activates, then drag to the new position. The
        label above the tile and Undo work the same as with a mouse.
        A short tap opens the booking, a longer press starts the drag.
      </P>

      <H3>Resize booking duration</H3>
      <P>
        On desktop, grab the <strong>right edge</strong> of any booking tile and drag left or right
        to shorten or extend the booking. Duration snaps to 15-minute increments. The new end time
        is saved automatically when you release. This override is remembered — dragging the booking
        later will preserve the custom duration.
      </P>

      <H3>Live updates</H3>
      <P>
        The Timeline updates on its own when someone else makes, changes or cancels a booking at
        the venue you are looking at, on another tablet, a phone or the booking widget: you do not
        need to reload the page. This works for everyone whose role has Bookings at View or above
        (Roles and access). If the connection drops (the internet, or a long shift past your sign-in),
        it connects again by itself within a few seconds, and the Timeline also checks for changes
        every minute. Someone taken off the team, or moved to a role without Bookings, stops getting
        live updates on a Timeline they already have open within the hour. If your own role is given
        Bookings while the Timeline is open, open the page again to get them. A day that is closed or given
        other times on Booking hours shows by itself too.
      </P>

      <H3>Current time indicator</H3>
      <P>
        When you are viewing <strong>today's date</strong>, a red vertical line runs across all table
        rows showing the current time. A dot and the time label appear in the header bar at the top of
        the line. The line updates every 30 seconds. It is not shown when viewing past or future dates.
      </P>

      <H3>Opening hour line</H3>
      <P>
        A configurable thick vertical line marks the start time of the first sitting for the day.
        It spans the full height of the Timeline — through the header row and all table rows — so you
        can see at a glance when service begins. Colour and visibility are controlled in{' '}
        <strong>Settings → Appearance → Opening hour line</strong>.
      </P>

      <H3>Overlapping bookings</H3>
      <P>
        If two active bookings are assigned to the same table at the same time, both tiles are
        highlighted with a <strong>red border</strong> and a stop sign
        in the top-right corner. This is a warning — the system will not prevent you from creating
        the overlap (some do it on purpose for walk-ins). Drag one of them to another table, or change its
        table in its panel.
      </P>
    </section>
  )
}
