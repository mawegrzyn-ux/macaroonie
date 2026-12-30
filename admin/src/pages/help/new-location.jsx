// src/pages/help/new-location.jsx
// The Help page's "Setting Up a New Venue" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'new-location'
export const label = 'Setting Up a New Venue'
export const order = 60

// ── NEW VENUE ───────────────────────────────────
export function Section() {
  return (
    <section id="new-location" data-help="">
      <H2>Setting Up a New Venue</H2>
      <P>
        <strong>New venue</strong> (Venues &gt; New venue in the menu, or the button on the Venues page) sets up a
        venue step by step: the venue itself, the brand, the menu, opening hours, tables and bookings, everything
        else, then a check. Nothing is made until you press <strong>Create</strong> on the last step, and you can
        stop at any point and come back: the New venue page lists it under <strong>Carry on</strong>, and it opens
        at the first step with nothing in it yet. It needs Manage on Venues.
        Pepper is optional: it can fill the steps in from a description, and it reads the menu from your files.
      </P>

      <H3>Starting a new venue</H3>
      <P>
        Pick <strong>From scratch</strong> (each area set up with sensible defaults) or{' '}
        <strong>Like a venue you have</strong> (each area copied from that venue, then you change what&apos;s
        different), and tap <strong>Start</strong>. With one already being set up, tap{' '}
        <strong>Start another venue</strong> first. Your first venue always starts from scratch. Each step has its
        own <strong>Save and continue</strong>. The list of steps says how each one stands: a tick for done, a clock
        for one left for later, its number while there is nothing in it, and it jumps to any step. Moving to another
        step with changes not saved asks first: <strong>Save and go</strong>, <strong>Don&apos;t save</strong> or{' '}
        <strong>Stay here</strong>. So does leaving the page. When a step can&apos;t be saved, the reason is beside
        its button.
      </P>
      <DataTable
        head={['Step', 'What you set']}
        rows={[
          ['The venue', 'Its name is all that is needed. When it opens: now, or on a date (guests can\'t book before it; you can move it later in Booking hours). Its address and contact details can wait. Change these, under Already filled in, holds the end of its web address (it follows the name), the venue it starts from, the time zone and the currency. Describe it to Pepper (optional) fills in the later steps from a few sentences; anything you set yourself stays as you set it.'],
          ['Brand & theme', 'Your group\'s brand (logo, colours, fonts), shared by every venue. On your first venue you set it up here; later venues show it and can change it for everyone. A later venue\'s web page can also have a look of its own: Make its look builds one from a picture or a few words.'],
          ['Menu', 'Read a menu from photos or a PDF (see Menus, A menu from a photo or PDF), or tick menus the group already has for this venue\'s online ordering. Menus made here can be kept for this venue only.'],
          ['Opening hours', 'Each day open or closed with its first and last booking, the guests at each time (no limit unless you set one) and a name if you use one. Open every day starts them all; Same every day copies one day to the rest, and asks first when that replaces times you set. Or copy them from the venue you started from, or choose Later and set them in Booking hours. A last booking has to be on the same day as the first.'],
          ['Tables and bookings', 'Rooms and their tables with seats (Add 6 tables of 4 seats adds several at once; each table needs a name of its own), and the booking rules as sentences: how long a booking lasts, the smallest and biggest party, how far ahead, when online booking closes. Counter service only? Choose Later for the tables.'],
          ['Everything else', 'It is all filled in: change only what you want to. How many tills, kitchen screens, kiosks and signage screens to get ready (leave them at 0 if you don\'t know), and for each area Copy, Set up or Later. From scratch, the areas that can only wait are named in one line. Take online orders straight away is off until you tick it.'],
          ['Check and create', 'What will be set up, what is left for later, and anything to fix first. Create asks once more, then makes it all.'],
        ]}
      />

      <H3>What each area gets</H3>
      <P>
        Each area is <strong>Copy</strong> (brought across from the venue you started from: its line says what it
        has), <strong>Set up</strong> (from what you entered, or the usual settings) or <strong>Later</strong>{' '}
        (left for someone to set up on its page). Your choice always wins.
      </P>
      <DataTable
        head={['Area', 'Copy brings', 'Set up makes']}
        rows={[
          ['Opening hours', 'Each day\'s booking times, sittings and covers, and dated changes still to come (Christmas, a private hire)', 'The days and sittings from the Opening hours step'],
          ['Tables', 'Rooms, tables, combinations, pairs kept apart, floor plan places', 'The rooms and tables from the Tables step'],
          ['Booking rules', 'Booking length, party sizes, how far ahead, deposits', 'Those you gave, the rest standard'],
          ['Location page', 'The page layout, pictures, PDF menus, its own pages, with this venue\'s address (and its own look if you made one)', 'A page with the address and contact details (and its own look if you made one)'],
          ['Guest emails', 'How they\'re sent, the sender, reminders, the venue\'s own emails', ''],
          ['Online ordering', 'Menus, hours, slots, tips, payment, plus the menus you ticked', 'Set up with the menus you ticked'],
          ['Deliveroo menu file', 'Price uplift, allergen codes, dish matches', ''],
          ['Tax rates', 'Rates of its own that differ from the company\'s', ''],
          ['Store tech', 'Settings, receipts (with the new name and address), revenue streams, floor areas, printers and where tickets print', 'Settings, receipts, revenue streams'],
          ['Kitchen screens', 'Stations and kitchen flows, the flow in use', ''],
          ['Devices to link', 'The same tills, kitchen screens, kiosks and signage screens, with their settings, waiting to be linked', 'As many as you said'],
          ['Cash-up', 'Income sources, payment channels, tips sources, expense categories', 'A standard set'],
          ['Food safety', 'Fridges and freezers, hold stations, check times, cooking sessions and dishes', 'The equipment and check times Pepper wrote down, or a starting set: Fridge 1, Freezer 1, checks at 09:00 and 16:00'],
          ['Checklists', 'Every checklist with its tasks', 'The lists Pepper wrote down, or a starting set: Opening (5 tasks) and Closing (6 tasks), daily'],
          ['Dashboards', 'H&S, cash, rota and other dashboards with their widgets', ''],
          ['Suppliers and order lists', 'Suppliers\' delivery days and times to order by, order lists, usual amounts (scaled if trade will differ), its own prices', ''],
          ['Team', '', 'The people you named, with their role and pay'],
        ]}
      />
      <P>
        A starting set is only a start: change it on Food safety or Checklists once the venue is open. Set up can&apos;t
        be picked for Team until someone is named (describe the team to Pepper), or for Devices to link until you
        set how many of each: its line says so.
      </P>
      <P>
        Some things are never copied because they belong to one place: supplier account numbers, the team,
        links to Loyverse or GloriaFood, card machines, and paired devices (the new ones wait to be linked). An area your role
        can&apos;t set up is left for someone who can, and goes on the list of things still to do. On a shared tablet it
        is the role of the person who gave their PIN, not of the account signed in: Cash-up needs an owner
        or admin either way.
      </P>

      <H3>Letting Pepper fill it in</H3>
      <P>
        On The venue step, <strong>Describe it to Pepper</strong> takes a few sentences ("a new store in Leeds like
        Ware, about 80 seats, two kiosks, opening 1 December"). Pepper fills in what you haven&apos;t set yourself:
        what to copy, the hours, the tables, the devices. It names a new venue after your Brand name (Brand &amp; theme)
        and the place, for example &quot;One Thai Leeds&quot;, or your account name while the Brand name is empty.
        If it needs to know more it asks a few questions, grouped
        by area; tick <strong>Leave it to Pepper</strong> on any of them, or <strong>Leave them all to
        Pepper</strong>. If sending your answers fails they stay as you gave them. On
        Everything else, <strong>Ask Pepper about this</strong> under an area gets a few questions about just that
        area. Pepper&apos;s short summary shows on the last step, and <strong>Print</strong> gives the plan as a page
        for whoever needs it.
      </P>

      <H3>Creating it</H3>
      <P>
        <strong>Create</strong> asks first, then makes the venue and every area at once: if anything fails,
        nothing is made and the message says which area. Before the opening date the venue stays{' '}
        <strong>closed for bookings</strong> (a "Not open yet" closure on the Booking hours page) and online ordering
        stays off. Afterwards the page opens with a <strong>Still to do</strong> list and shows what each area got (link the
        devices with the installer app, check the printers&apos; addresses, check and publish the menu made from
        your files and the location page, switch online ordering on, add supplier account numbers, add the team and
        their PINs): tick each off as it&apos;s done, and <strong>Open</strong> goes to its page.
      </P>
      <InfoBox type="tip">
        You can do this in a chat too: ask Pepper "plan a new store in Leeds like Ware". It passes on the
        questions, shows the plan, and creates it from a card you confirm. Venues started in the chat are on
        the New venue page as well, and the steps can finish them. <strong>Delete this setup</strong>, under the
        steps, removes one that was never created.
      </InfoBox>
    </section>
  )
}
