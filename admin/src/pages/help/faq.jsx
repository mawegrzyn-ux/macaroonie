// src/pages/help/faq.jsx
// The Help page's "FAQ & Troubleshooting" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2 } from './parts.jsx'

export const id = 'faq'
export const label = 'FAQ & Troubleshooting'
export const order = 540

export function Section() {
  return (
    <section id="faq" data-help="">
      <H2>FAQ &amp; Troubleshooting</H2>
      <div className="space-y-4">
        {[
          {
            q: 'A page shows "This page stopped working".',
            a: 'Something on that page failed while it was being shown. Nothing you saved before is lost. Press Reload page; moving to another page from the menu also clears it. If it happens again, send support the message in the grey box and say what you pressed just before.',
          },
          {
            q: 'My venue is not showing any slots in the widget.',
            a: 'Check that (1) the venue is active — it is easy to accidentally deactivate it in settings. (2) The venue has a schedule with sittings for the day you are testing. (3) The date is not blocked by a date override marked as Closed. (4) The booking cutoff has not passed for those slots.',
          },
          {
            q: 'A guest says the slot was available but they got a conflict error at checkout.',
            a: 'This is expected behaviour. The slot was available when the guest started, but another guest completed their booking first. The double-booking protection (database UNIQUE constraint + FOR UPDATE lock) prevents two bookings for the same slot. The guest should select another time.',
          },
          {
            q: 'Bookings are not appearing on the Timeline after they are confirmed.',
            a: 'Press View at the top of the Timeline, then Refresh. If they still don\'t show, check the venue in the bar at the top and the day, then sign out and in again. The bookings themselves are safe.',
          },
          {
            q: 'How do I block off a specific date (bank holiday, private event)?',
            a: 'On Booking hours press Close a day, give it a name and its dates, and save. For shorter hours on a date, choose special hours in the same form and add its times. If guests are already booked on it, the card says how many and takes you to them.',
          },
          {
            q: 'Can the same table be booked twice in one day?',
            a: 'Yes — multiple bookings at different times on the same table is normal and correct. The system only prevents overlapping bookings on the same table. The slot generator subtracts confirmed bookings and active holds when calculating what is available.',
          },
          {
            q: 'What happens if a guest does not complete their booking within the hold time?',
            a: 'The hold expires automatically. The slot becomes available again within the next minute (pg_cron sweep runs every minute). The guest sees an "expired" message if they try to continue. There is no charge taken for expired holds.',
          },
          {
            q: 'How do I change the party size limit for my venue?',
            a: 'Go to Rules for your venue and update Min Covers and Max Covers. These limits apply to all bookings for that venue. The widget will only show slots for party sizes within this range.',
          },
          {
            q: 'A combination booking is only showing one tile in the Timeline, not spanning all the tables.',
            a: 'The Timeline merges tiles for adjacent tables. If the combination includes non-adjacent tables (with other tables between them in the list), you will see separate tiles. This is correct — each contiguous group of tables in the combination shows as one merged tile, and non-adjacent groups show as separate tiles.',
          },
          {
            q: 'I dragged a booking to a new time but the duration changed.',
            a: 'This is fixed in the current version. Dragging now preserves the booking\'s actual duration (including any manual resize). If you see the duration reset to the default slot duration, ensure your API is up to date.',
          },
          {
            q: 'The venue selector is empty on the Timeline.',
            a: 'This usually means your Auth0 session has expired. Log out and log back in. If the issue persists, check that at least one venue is active for your account on the Venues page.',
          },
          {
            q: 'I dragged a booking to a different table but it ended up on unexpected tables.',
            a: 'Macaroonie uses the table you dropped on. When it is too small for the party it takes one of your Tables that join with it in, and then the tables next to it in the list. So add the joins you use on the Tables page, and drag the tables there into the order they stand in.',
          },
          {
            q: 'A booking appeared in the Unallocated row after a drag.',
            a: 'A booking was moved to make room for the one you dragged, and no other free table or joined tables suited its party for its whole time (plus the gap after a booking set in Booking rules). It is still confirmed, it just has no table. Drag it to a table, or open it and pick one.',
          },
          {
            q: 'How do I control which tables the system combines when I drag a large-party booking?',
            a: 'On the Tables page. Tables that join are used first. After those, tables that follow each other in the list count as next to each other, so drag them into the order they stand in. Never join keeps two tables apart.',
          },
          {
            q: 'I set the table order but the Timeline still shows the old order.',
            a: 'The Timeline fetches the table list when it loads. Press View, then Refresh, or go to another page and back, to pick up the new sort order.',
          },
          {
            q: 'I dragged a big party to a small table and a red line says no tables that join are big enough.',
            a: 'The table is too small for them on its own, and it isn\'t in any of your Tables that join with enough seats. On the Tables page, under Tables that join, add the tables you would push together, then drag it again.',
          },
          {
            q: 'Two tables must never be joined.',
            a: 'On the Tables page, under Never join, press Add and tap the two tables. Macaroonie never joins them for a booking by itself. Staff can still put one booking on both.',
          },
          {
            q: 'Guests can\'t see late slots in the widget but they appear in the admin timeline.',
            a: 'Check the Doors close time on that day in the Booking hours page. If it\'s set, the widget hides slots at or after that time. Take the Doors close time off, move it later, or tick Guests can book online after doors close in Booking rules.',
          },
          {
            q: 'I closed a day but guests can still book it.',
            a: 'Check the dates on its card, on the right of Booking hours. If two cover the same date, the one with the higher priority number wins, then the one with fewer days.',
          },
          {
            q: 'The Timeline is grey where I expect the venue to be open.',
            a: 'No booking times cover that part of the day. On the Booking hours page, check that the day is switched on and has times then.',
          },
          {
            q: 'Guests see fewer times than I expect.',
            a: 'Check the day on Booking hours: the last booking time of each sitting, how far apart the times are, and Guests by time, where 0 takes a time off. In Booking rules, look at how long before a time online booking closes. A time with no table free for that party isn\'t shown either.',
          },
          {
            q: 'New booking says it ends after the last booking time, or after the doors close.',
            a: 'It is only a note, so you can plan for it. The booking can still be made.',
          },
          {
            q: 'A guest\'s booking is running longer than expected — how do I update the end time?',
            a: 'Tap the booking, tap the row with its time, change the end and press Save. On the Timeline you can also drag the right edge of its tile.',
          },
          {
            q: 'I want to change the brand colour / make the portal look different.',
            a: 'Go to Settings, Your group\'s look. Pick a colour, or type its code, choose whether the menu down the left takes it or is dark, and tap Save the look. Everyone in your group\'s office sees it. You need Manage on Settings.',
          },
          {
            q: 'Where are the venue list, Refresh and Full screen on the Timeline?',
            a: 'The venue is in the bar at the top of every page. Refresh and Full screen are under View, at the top of the Timeline.',
          },
          {
            q: 'How do I hide cancelled and no-show bookings from the Timeline?',
            a: 'On the Timeline, tap View at the top right and switch on Hide finished and cancelled. Cancelled, no-show and checked-out bookings go from the grid; switch it off to show them. It stays as you left it on this device.',
          },
          {
            q: 'How do I change when a booking starts or ends?',
            a: 'Tap the booking, then the row with its day and time. Change what you need and press Save. The end moves with the start until you type another one. Cancel leaves it as it was.',
          },
          {
            q: 'How do I change how many guests are coming?',
            a: 'Tap the booking, then the row with its day and time: the minus and plus are under the times. In New booking, tap 1 to 8, or type a bigger number in the box beside them.',
          },
          {
            q: 'How do I change the colour of a specific booking status on the Timeline?',
            a: 'Go to Settings → Booking status colours. Tap the status tile you want to change (e.g. Confirmed). Choose one of the 12 preset swatches or use the colour picker for a custom shade. Tap Done. To restore all statuses to their defaults at once, tap Reset all.',
          },
          {
            q: 'The Timeline background colour swatch I clicked did not seem to change anything.',
            a: 'The colour did apply — the swatch selected applies immediately to the Timeline canvas. If the change is hard to see, try a more distinct colour (e.g. a warm cream or pale blue from the swatches). The colour picker circle in Settings also updates to reflect the newly selected swatch.',
          },
          {
            q: 'How do I make the Timeline tiles show the phone number and table allocation?',
            a: 'On the Timeline, tap View at the top right and switch on More on each booking (Detailed tile mode). Each tile will expand to show three lines: name + covers, phone number, and table allocation. You can set Detailed as the default in Settings → Timeline defaults → Default tile mode.',
          },
          {
            q: 'The booking tiles are too small to read on my large monitor.',
            a: 'Two options: (1) In Settings → Timeline defaults, increase the Compact tile size from S to M or L for larger text and row height while staying in compact mode. (2) Switch on More on each booking under View on the Timeline for the fullest information display. You can also enable Wide time columns in Settings to spread the Timeline out horizontally.',
          },
          {
            q: 'Can I make the hour columns wider so I can see booking times more clearly?',
            a: 'Yes. Go to Settings → Timeline defaults → Wide time columns and toggle it on. This increases each hour column from 80 px to 120 px. The change applies instantly on the Timeline and persists across sessions.',
          },
        ].map(({ q, a }) => (
          <div key={q} className="border rounded-lg p-4">
            <p className="text-sm font-semibold mb-2">Q: {q}</p>
            <p className="text-sm text-muted-foreground">A: {a}</p>
          </div>
        ))}
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">What is the thick coloured line on the Timeline?</p>
          <p className="text-sm text-muted-foreground">
            That is the <strong>opening hour line</strong> — a visual marker at the start of the
            first sitting for the day. You can change its colour or turn it off entirely in{' '}
            <strong>Settings → Appearance → Opening hour line</strong>.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Why is a booking showing a ⛔ stop sign?</p>
          <p className="text-sm text-muted-foreground">
            Two or more active bookings are assigned to the same table at the same time. Both tiles
            are flagged with a red border and the stop sign. Open one of the bookings and either
            change its table assignment or adjust its time to resolve the conflict.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">The stats bar doesn't show Lunch and Dinner separately — it shows a time range instead.</p>
          <p className="text-sm text-muted-foreground">
            Session names haven't been set yet. Go to <strong>Booking hours</strong>, click the pencil
            icon on each sitting, and enter a name (e.g. "Lunch", "Dinner"). The stats bar will
            use these names automatically.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">How do I hide the early-morning columns on the Timeline?</p>
          <p className="text-sm text-muted-foreground">
            Go to <strong>Settings → Timeline defaults → Timeline hours</strong> and change the
            start hour to match when your day actually begins (e.g. 11:00). The timeline canvas
            will only show hours from that point onwards.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Can I assign a booking to no table (Unallocated)?</p>
          <p className="text-sm text-muted-foreground">
            Yes. Open the booking, tap the row with its table and pick <strong>Unallocated</strong> under the
            tables. It goes to the row at the top of the Timeline, <strong>No table yet</strong>, to drag to a
            table later. In New booking it is under <strong>Choose the table</strong>.
          </p>
        </div>
      </div>
    </section>
  )
}
