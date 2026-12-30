// src/pages/help/access.jsx
// The Help page's "Roles and access" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'access'
export const label = 'Roles and access'
export const order = 460

// ── ACCESS (modules + roles) ─────────────────────
export function Section() {
  return (
    <section id="access" data-help="">
      <H2>Roles and access</H2>
      <P>
        What each role can see and change, and which areas of the app your group uses at all. Only an owner can change it.
      </P>

      <H3>Areas on or off</H3>
      <P>
        Each switch turns a whole area on or off for everyone, owners included. While an area is
        off, its pages leave the menu and nobody can change anything in it. Nothing is deleted:
        switch it back on and it is all there. Switching one <strong>off</strong> asks first.
      </P>
      <P>
        The switches are about your team&apos;s pages, not your guests: with Bookings or Online
        ordering off, guests can still book and order online, and with the Website off your site
        stays up. Two reach further: the tills&apos; switch cuts off the tills, kiosks and kitchen
        screens as well, and the signage screens&apos; the screens on the wall. The question says so.
      </P>
      <DataTable
        head={['Area', 'What leaves the menu', 'Switch it off if']}
        rows={[
          ['Guest emails', 'Emails and Emails sent', 'Your emails to guests come from somewhere else. The ones Macaroonie sends keep going out.'],
          ['Website', 'Website, Brand & theme, Page builder, Media and Reviews', 'You have a website elsewhere.'],
          ['Cash-up', 'Cash-up, Sales imports and the Cash dashboard', 'You don\'t count the day\'s takings here.'],
          ['Pepper', 'Ask Pepper, the Pepper pages, and Pepper in the phone app and other AI apps', 'Your team shouldn\'t use AI. The website chat has its own switch, on the Pepper page.'],
        ]}
      />
      <P>
        Home, Logins, Settings, Side menu, Overview, Dashboards, Help and What&apos;s new are always on. Someone who
        opens a page of an area that is off reads that it is switched off for everyone.
      </P>

      <H3>Roles and what they can do</H3>
      <P>
        Every group has four roles: Owner, Admin, Operator and Viewer. You can change what they can do, but not delete them. Owners always manage Logins, so there is always someone who can change a role.
        Tap <strong>New role</strong> for one of your own, such as Host. Tap a role to open it: its name and description are first,
        then every page under its area, each set to <strong>None</strong>, <strong>View</strong>, <strong>Use</strong> (on some) or{' '}
        <strong>Manage</strong>. <strong>Find a page</strong> finds one by its name or by what it lets someone
        do: &quot;pay&quot; brings up Cash-up too.
      </P>
      <P>
        Give someone the role on <strong>Logins</strong>. A role of your own replaces the one the person had, so an owner given one is no
        longer an owner. To delete a role of your own, tap its bin; a role someone still has says how many people to move first.
        Untick <strong>In use</strong> to keep a role but stop offering it.
      </P>
      <H3>What they do day to day: the role&apos;s description</H3>
      <P>
        Each role has a box for <strong>What they do day to day</strong>: write it like a job description. Only an owner
        can change it; whoever can open Roles and access can read it.
      </P>
      <P>
        <strong>Ask Pepper to help write it</strong> sends Pepper the role&apos;s name and what you have typed so far.{' '}
        <strong>Ask Pepper to suggest pages</strong>, once the description is saved, asks Pepper to pick pages for the people in
        that role: they show on their Home as team suggestions, which each person pins or dismisses (Help, Home, Suggest a page
        to a role). Only an owner sees the two buttons, and only when Pepper is on for them.
      </P>
      <H3>Saving a role: two Saves</H3>
      <P>
        <strong>Save the details</strong> saves the name and descriptions, <strong>Save what it can do</strong> the levels of its pages.
        Each saves only its own part, and what you typed in the other stays. A new role has one button, <strong>Add the
        role</strong>, which saves both; it then stays open. Leaving with anything not saved asks first.
      </P>
      <P>
        <strong>When Pepper saves the description.</strong> Pepper can save it itself, on a card you confirm. If you haven&apos;t
        changed the box, the saved one shows in it within a few seconds. If you have, your words stay and a note says a newer
        one was saved; <strong>Use the saved one in place of mine</strong> swaps it in.
      </P>
      <InfoBox type="info">
        An area that is switched off wins over every role: nobody can open it, not even an owner. Switch it on first, then look at
        the role.
      </InfoBox>

      <H3>What View and Manage mean</H3>
      <P>
        The same rule applies on every page: <strong>View</strong> lets someone open the
        page and use it to look things up, <strong>Manage</strong> lets them change things
        there, and <strong>None</strong> hides it. With View, the buttons that change things
        are greyed out or not there, and the page says <strong>View only</strong> at the top. For example: View on
        Cash-up shows the week and each day with every figure, but nothing can be
        typed, sent in or set up; View on Menus opens each menu without Save; View on a
        dashboard shows its cards but no Change the layout.
      </P>
      <P>
        A few changes also need an Owner or Admin login on top of Manage, because they undo
        finished work or touch money: Cash-up settings and opening a day or
        week again once it is sent in, deleting a booking, refunding a deposit. Unblocking an email address needs the
        Owner. Only owners and admins see the logins, and only an owner changes them or a role, whatever a role
        is set to.
      </P>
      <P>
        The built-in roles start from sensible defaults: an Operator manages bookings, the
        cash-up, the rota, online orders and H&amp;S checks, and can view customers, venues,
        tables, the schedule and menus; a Viewer can view bookings, customers, menus and the
        H&amp;S pages. To change any of these, open the role.
      </P>

      <H3>Use: the checks without the setup</H3>
      <P>
        Checklists, Food safety, the Action log, Cash-up, the Sales forecast, Reports, Supplier orders, Stock,
        Gift vouchers, Digital signage and Remote access have a fourth level between View and Manage: <strong>Use</strong>. It is for people who do
        the everyday work but shouldn&apos;t change how it is set up, such as a supervisor who completes the
        checklists, logs the temperature checks and fills in the supplier order for a manager to place, or a
        manager who does the cash-up. Those pages show{' '}
        <strong>Use</strong> between View and Manage, with a line saying what it allows.
      </P>
      <DataTable
        head={['Area', 'Use can', 'Still needs Manage']}
        rows={[
          ['Checklists', 'Tick checklists (Tick all too) and write their notes, wherever they show: the Checklists page, dashboards, Home and the phone', 'Making and changing the checklists and their tasks'],
          ['Food safety', 'Log and correct temperature, hold, cooking and delivery checks, and write corrective actions', 'Everything in H&S settings (the units, check times, hold stations, cooking sessions and dishes), and deleting a cooking reading'],
          ['Action log', 'Log actions, change them and tick them off', 'Deleting an action and changing the categories'],
          ['Cash-up', 'Fill in days and send them in, add, change and delete expenses and receipts, fill a day from the till, Loyverse or GloriaFood, and change the week\'s wage list and what was paid, wherever they show: Cash-up, the Cash dashboard, Home and the phone. This is what each person was paid: someone who shouldn\'t see that needs None', 'Cash-up settings (sources, channels, categories, staff), Set as default on a wage list, opening a day again once it is sent in (also owner or admin) and linking Loyverse or GloriaFood'],
          ['Digital signage', 'Show a message on the screens, take it off, and change which board, picture or playlist a screen shows', 'Adding and setting up screens, and changing boards, playlists and walls'],
          ['Supplier orders', 'Start an order, fill it in and send it for approval, and take your own request back to change it (the Order tab, the phone, or Pepper); return goods to the supplier from a delivery that was booked in, and cancel a return not sent yet', 'Sending orders to suppliers and booking deliveries in. Placing an order, sending a return and recording its credit note need Order approval'],
        ]}
      />
      <P>
        For a supervisor, make a role (for example Supervisor) with Use on the pages they work in
        (Checklists, Food safety and the Action log; Supplier orders too if they order from
        suppliers, with Order approval left at None so their orders go to a manager) and View on
        the H&amp;S dashboard: they open the dashboards and fill in their cards but can&apos;t
        change the layout. On <strong>Home</strong> they get each check&apos;s own button instead
        of View, and Pepper logs readings, ticks checklists and logs actions for them too. The
        built-in roles keep their levels (Operator Manage, Viewer View) unless you change them.
      </P>
    </section>
  )
}
