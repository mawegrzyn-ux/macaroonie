// src/pages/help/overview.jsx
// The Help page's "The Overview Page" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, DataTable } from './parts.jsx'

export const id = 'overview'
export const label = 'The Overview Page'
export const order = 40

export function Section() {
  return (
    <section id="overview" data-help="">
      <H2>The Overview Page</H2>
      <P>
        <strong>Overview</strong> (under Home in the menu) is a page of cards everyone in your group shares: the day&apos;s
        bookings, who arrives next, your venues and how the checks stand. An owner or admin taps{' '}
        <strong>Change the layout</strong> to add cards, move them, set their size and name, and say which roles see each one.
        Each change is kept as it is made, for everyone.
      </P>

      <H3>The cards</H3>
      <DataTable
        head={['Card', 'Shows']}
        rows={[
          ['Your pins', 'Your own pins, the same as on Home.'],
          ['Bookings today', 'Today\'s confirmed bookings: how many, how many guests, how many are still to come and what was paid in deposits. For people who can open Bookings.'],
          ['Next to arrive', 'The next eight bookings today, soonest first. For people who can open Bookings.'],
          ['Venues', 'Your venues, how many tables each has, and which are hidden from guests.'],
          ['H&S checks today', 'How today\'s checklists and temperature, holding, cooking and delivery checks stand, venue by venue. A delivery that failed a check with nothing written about it counts as late.'],
          ['H&S checks this week', 'The same for each day of this week, Monday to Sunday, with how many checks were done.'],
          ['Allergy check', 'Pick a menu and search a dish, or tap Allergens & diet and then what the guest can\'t have: dishes with it, or that may contain it, are left out. Contains, May contain and Can be left out look different, and Nothing recorded means nobody has filled that dish in: check first. For a guest who is waiting, the Allergy check page is quicker (see Menus).'],
          ['Stock', 'Each venue in a line: counts to approve, transfers to receive, flagged items to review, the last full count and, with Costing view and Till reports view, this week\'s food cost by the recipes and the latest counted one. Needs Stock view; tap a venue for its Stock page.'],
        ]}
      />
      <H3>What the H&amp;S words mean</H3>
      <DataTable
        head={['It says', 'Meaning']}
        rows={[
          ['All done, green', 'Everything due is done and no reading is waiting for an action.'],
          ['Some to do, amber', 'Some checks are done, some aren\'t yet.'],
          ['Late or out of range, red', 'Nothing is done yet, or a reading is out of range and nobody has written what they did about it.'],
          ['Nothing set up, grey', 'Nothing is due that day.'],
        ]}
      />
      <H3>Which roles see a card</H3>
      <P>
        While you change the layout, <strong>Seen by</strong> on a card says who does. Tap it and untick the roles that don&apos;t
        need it: the card isn&apos;t there for them.
      </P>
      <P>
        What is inside <strong>Your pins</strong> is each person&apos;s own, whatever the layout: see Home, Your pins.
      </P>
    </section>
  )
}
