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
        The <strong>Roles and access</strong> page (in the menu, owner-only) controls two layers of
        access for your tenant: which features are turned on at all, and who can do
        what within them.
      </P>

      <H3>Modules tab — turn product areas on or off</H3>
      <P>
        Each switch turns a whole area on or off for everyone, owners included. While an area is
        off, its pages leave the menu and nobody can change anything in it. Nothing is deleted:
        switch it back on and it is all there.
      </P>
      <P>
        Switching an area <strong>off</strong> asks first, under its name: <strong>Yes, switch it
        off</strong> does it, <strong>Keep it on</strong> leaves everything as it was. Switching one
        back <strong>on</strong> is one tap. Only an owner can use the switches; everyone else sees
        them greyed out, with a View only bar at the top.
      </P>
      <P>
        The switches are about your team&apos;s pages, not your guests: with Bookings or Online
        ordering off, guests can still book and order online, and with Website CMS off the website
        stays up. Two reach further: <strong>Till (POS)</strong> cuts off the tills, kiosks and kitchen
        screens as well, and <strong>Menu screens</strong> the screens on the wall. The question says so.
      </P>
      <DataTable
        head={['Group', 'Includes', 'When to disable']}
        rows={[
          ['Bookings', 'Timeline, Bookings, Customers, Venues, Tables, Booking hours, Booking rules, Try the booking widget', 'Never (this is the core product). Available so non-restaurant deployments can repurpose the platform.'],
          ['Guest emails', 'Every email guests get: designs, the look, the sender and what was sent', 'If you want to handle confirmation emails entirely outside Macaroonie.'],
          ['Website CMS', 'Per-venue marketing sites, brand defaults', 'If your tenants don\'t need branded subsites.'],
          ['Cash-up', 'Daily close-out, weekly grid, SC sources', 'If you don\'t track end-of-day cash through Macaroonie.'],
          ['Pepper (AI assistant)', 'Ask Pepper, the Pepper page, the phone app\'s Pepper, the staff connector for AI apps', 'If staff shouldn\'t use AI at all. The website chat and guests\' AI apps have their own switches on the Pepper page.'],
        ]}
      />
      <P>
        Always-on (no toggle): Overview, Logins, Settings, Developer notes. These are core
        to running the platform itself.
      </P>

      <H3>Roles tab — fine-grained per-user permissions</H3>
      <P>
        Four built-in roles ship per tenant: Owner, Admin, Operator, Viewer. Each has
        a permissions matrix showing every module set to <strong>none</strong>,
        <strong> view</strong>, or <strong>manage</strong> (Checklists, Food safety logs and
        the H&amp;S Action Log also offer <strong>use</strong>, see below). Built-in roles can be
        edited (e.g. take Email Templates away from Admin) but not deleted.
      </P>
      <P>
        Click <strong>+ New role</strong> to define custom roles like &ldquo;Manager&rdquo;
        or &ldquo;Host&rdquo; with their own matrix. Custom roles can be deleted as long
        as no users are assigned: tap the bin on its row, then <strong>Delete</strong> (or
        <strong> Keep</strong>); a role someone still has says how many people to move to another
        role first. Assign custom roles in the Logins page once they exist: a custom role replaces
        the role the person had, so an owner given one is no longer an owner.
      </P>
      <H3>Role description: what the role does day to day</H3>
      <P>
        Each role, built-in roles too, has a <strong>Role description</strong> under its short
        description: write it like a job description, what people in the role do day to day (bold,
        italic, underline, headings and lists are there in the editor&apos;s bar). Only the Owner can
        change it; everyone else sees it read only. Roles with one show a small <strong>role
        description</strong> tag in the list.
      </P>
      <P>
        Two buttons under it hand over to Pepper: <strong>Ask Pepper to help write it</strong> sends the
        role&apos;s name and what you have typed so far, and Pepper helps you word it. <strong>Ask Pepper to
        suggest pages</strong>, on a role whose description is saved, asks Pepper to pick pages from the
        description for the people in that role: they show on their Home as team suggestions, which each
        person pins or dismisses (Help, Home, Suggest a page to a role). Pepper reads the saved
        description, so after a change, Save first; the button waits until you do. Only the Owner sees the
        two buttons, and only when Pepper is on for them.
      </P>
      <H3>Saving a role: two Saves, one for each card</H3>
      <P>
        A role&apos;s page has two cards, and each saves on its own. The first card (Label, Description,
        Role description and Active) has <strong>Save details</strong> at its foot, above the
        Permissions list, so you never scroll past every module to save a description. Each Save sits at
        the left of its card, so it stays in view with Pepper open beside the page. The
        <strong> Permissions</strong> card has <strong>Save permissions</strong> at its foot, which saves the
        permissions only: words you are still writing in the first card stay in the box, not saved and not
        lost. Next to each Save, a few words say where the card is: <strong>Unsaved changes</strong>,
        <strong> Saved</strong>, or <strong>No changes to save</strong> (the button is greyed out then).
        Saving keeps the role open.
      </P>
      <P>
        For a new role, the first card&apos;s button is <strong>Create role</strong>: it needs a label and a
        key, and it saves the role with the permissions you have set so far. The role then stays open, so
        you can carry on with its permissions and Save permissions.
      </P>
      <P>
        <strong>Back</strong> (at the top) or <strong>Back to roles</strong> (at the foot) with anything not
        saved asks first: <strong>Leave without saving?</strong> with <strong>Leave</strong>, which drops
        your changes, and <strong>Keep editing</strong>.
      </P>
      <P>
        <strong>When Pepper saves the description.</strong> The Owner can have Pepper save the description
        itself, on a card to confirm with Undo for 10 minutes. After you press Ask Pepper to help write it,
        the role you have open checks for a newer saved description every few seconds: if you haven&apos;t
        changed the box, Pepper&apos;s description shows in it within a few seconds, already saved. If you
        have typed in the box, your words stay and a note says a newer description was saved, for example
        by Pepper; <strong>Show the saved description</strong> puts the saved one in the box in place of
        your unsaved words. Save details saves the description only when you changed it in the box, so
        saving the role&apos;s other details never puts back an older description (Help, Pepper, Role
        descriptions and pages suggested to a role).
      </P>
      <InfoBox type="info">
        Disabling a module at the tenant level wins over role permissions — even an
        Owner can&apos;t access a disabled module. To grant access, turn the module on
        first, then check the role permission.
      </InfoBox>

      <H3>What View and Manage mean</H3>
      <P>
        The same rule applies on every page: <strong>View</strong> lets someone open the
        page and use it to look things up, <strong>Manage</strong> lets them change things
        there, and <strong>None</strong> hides it. With View, the buttons that change things
        are hidden or greyed out and a blue &ldquo;View only&rdquo; bar says so at the top;
        the app also refuses the change if it&apos;s tried another way. For example: View on
        Cash-up shows the week and each day with every figure, but nothing can be
        typed, sent in or set up; View on Menus opens each menu without Save; View on a
        dashboard shows its cards but no Change the layout.
      </P>
      <P>
        A few changes also need an Owner or Admin login on top of Manage, because they undo
        finished work or touch money: Cash-up settings and opening a day or
        week again once it is sent in, deleting a booking, refunding a deposit. Removing an email suppression needs the
        Owner. Logins and Roles and access themselves stay Owner only.
      </P>
      <P>
        The built-in roles start from sensible defaults: an Operator manages bookings, the
        cash-up, the rota, online orders and H&amp;S checks, and can view customers, venues,
        tables, the schedule and menus; a Viewer can view bookings, customers, menus and the
        H&amp;S pages. Change any of these in the role&apos;s matrix.
      </P>

      <H3>Use: the checks without the setup</H3>
      <P>
        Checklists, Food safety logs, the H&amp;S Action Log, Cash-up, Purchasing, Stock and
        Reports have a fourth level between View and Manage: <strong>Use</strong>. It is for people who do
        the everyday work but shouldn&apos;t change how it is set up, such as a supervisor who completes the
        checklists, logs the temperature checks and fills in the supplier order for a manager to place, or a
        manager who does the cash-up. In Roles and access → Roles those modules show{' '}
        <strong>Use</strong> between View and Manage, with a line saying what it allows; the
        other modules stay None, View or Manage.
      </P>
      <DataTable
        head={['Area', 'Use can', 'Still needs Manage']}
        rows={[
          ['Checklists', 'Tick checklists (Tick all too) and write their notes, wherever they show: the Checklists page, dashboards, Today and the phone', 'Making and changing the checklists and their tasks'],
          ['Food safety logs', 'Log and correct temperature, hold, cooking and delivery checks, and write corrective actions', 'Everything in H&S settings (the units, check times, hold stations, cooking sessions and dishes), and deleting a cooking reading'],
          ['H&S Action Log', 'Log actions, change them and tick them off', 'Deleting an action and changing the categories'],
          ['Cash-up', 'Fill in and submit days, add, change and delete expenses and receipts, fill a day from the till, Loyverse or GloriaFood, and change the week\'s wage list and what was paid, wherever they show: Cash-up, the Cash dashboard, Today and the phone', 'Cash-up settings (sources, channels, categories, staff), Set as default on a wage list, unsubmitting a day (also owner or admin) and linking Loyverse or GloriaFood'],
          ['Purchasing', 'Start an order, fill it in and send it for approval, and take your own request back to change it (the Order tab, the phone, or Pepper); return goods to the supplier from a delivery that was booked in, and cancel a return not sent yet', 'Sending purchase orders and booking deliveries in. Placing an order, sending a return and recording its credit note need Purchasing approval'],
        ]}
      />
      <P>
        For a supervisor, make a role (for example Supervisor) with Use on the modules they work in
        (Checklists, Food safety logs and the H&amp;S Action Log; Purchasing too if they order from
        suppliers, with Purchasing approval left at None so their orders go to a manager) and View on
        the H&amp;S Dashboard: they open the dashboards and fill in their cards but can&apos;t
        change the layout. On <strong>Today</strong> they get each check&apos;s own button instead
        of View, and Pepper logs readings, ticks checklists and logs actions for them too. The
        built-in roles keep their levels (Operator Manage, Viewer View) unless you change them.
      </P>
    </section>
  )
}
