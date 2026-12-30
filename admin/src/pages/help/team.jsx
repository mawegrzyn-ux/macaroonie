// src/pages/help/team.jsx
// The Help page's "Team Management" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'team'
export const label = 'Logins'
export const order = 450

// ── TEAM MANAGEMENT ──────────────────────────────
export function Section() {
  return (
    <section id="team" data-help="">
      <H2>Logins</H2>
      <P>
        The people who can sign in to the office, and what each may do. Tap a person to change their role, email them a new
        password or stop them signing in. Only owners and admins see this page&apos;s list, whatever a role of your own
        is set to, and only an owner can change anything here.
      </P>

      <H3>Roles</H3>
      <DataTable
        head={['Role', 'What they can do']}
        rows={[
          ['Owner',    'Everything, and only an owner can invite people, change roles and switch areas on or off.'],
          ['Admin',    'Changes everything except logins, roles and the Side menu (how the menu is laid out).'],
          ['Operator', 'Runs the day: changes bookings, Cash-up, the rota, online orders, supplier orders and the health and safety checks, and can see customers, venues, tables, the schedule and menus.'],
          ['Viewer',   'Can see bookings, customers, menus, the rota and the health and safety pages. Can\'t change anything.'],
        ]}
      />
      <P>
        That is how the four roles start. An owner changes what each one can do on <strong>Roles and access</strong>, and can
        add roles of your own. <strong>What each role can do</strong>, at the foot of this page, always says how it is today,
        and so does the line under the role when you invite someone.
      </P>

      <H3>Inviting someone</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Go to <strong>Logins</strong> and tap <strong>Invite someone</strong>.</li>
        <li>Type their email and name, and pick a role.</li>
        <li>Tap <strong>Send the invitation</strong>. They get an email with a link to choose a password.</li>
        <li>Until they first sign in, their row says <strong>Invited, hasn&apos;t signed in yet</strong>. Tap it to send the
          invitation again.</li>
      </ol>
      <InfoBox type="info">
        If the button says <strong>Add them</strong>, invitations can&apos;t be emailed yet: the person is added to the list,
        and their row says <strong>Added, with no invitation sent</strong>. Ask Macaroonie support, or let the person
        know yourself. When Invite someone is greyed out, your group&apos;s sign-in isn&apos;t set up yet: the page says so.
      </InfoBox>

      <H3>Changing a role</H3>
      <P>
        Tap the person, then pick another role. It asks first, and says in how many areas they will be able to do more or
        less. It applies straight away. You can&apos;t change your own role. A Timeline or Online orders page they already
        have open may keep its live updates for up to an hour.
      </P>
      <P>
        A role your group made replaces the one the person had. An owner who is given one can no
        longer invite people, change roles or switch areas on or off, and an admin loses what only
        owners and admins can do, such as seeing this page, refunding a deposit and setting up card
        payments. The question says so before you change it. To give it back, pick{' '}
        <strong>Owner</strong> or <strong>Admin</strong> again.
      </P>

      <H3>Which venues someone has</H3>
      <P>
        Everyone starts with every venue. To change that, tap the person, pick <strong>Only some</strong> under{' '}
        <strong>Venues</strong>, tick theirs and tap <strong>Save venues</strong>. Inviting someone asks the same question.
        It holds from the next thing they do, on every device, in Pepper and in reports.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>At their venues</strong> they do what their role allows. Every other venue is gone from their lists,
          totals, reports, notices and Pepper&apos;s answers.</li>
        <li><strong>What every venue shares</strong> (menus and their times, items and suppliers, recipes, promotions, the website, settings)
          they can look at but not change, whatever their role says.</li>
        <li><strong>Guests belong to the whole group</strong>: someone who can open Customers still sees every guest&apos;s name
          and contact details, with only their own venues&apos; bookings, and can put them right if their role lets them.</li>
        <li><strong>Not open to them yet</strong>: gift vouchers, loyalty, allergen checks, setting up the links to other
          tills and delivery apps, card machine accounts, order flows, remote access, email settings and monitoring,
          Pepper&apos;s rules, exporting or erasing a guest, and Report a problem. It is missing from their menu, or the page says so.</li>
        <li><strong>Stock, venue by venue</strong>: beside each ticked venue, say how much they may do with stock there:
          look only, count and log, or everything. It is never more than their role gives, and it holds on the Stock
          pages, on the phone and in Pepper. Booking a delivery in follows Supplier orders, not this.</li>
        <li><strong>Moving stock</strong>: they can send to any venue, and book in only what comes to theirs.</li>
        <li><strong>A new venue</strong> isn&apos;t theirs until you tick it.</li>
        <li><strong>Owners and admins</strong> always have every venue.</li>
        <li><strong>Shared devices</strong>: once anyone is limited, a shared device with nobody switched in shows its own venue only.</li>
        <li><strong>Reports by email</strong>: a report covering more venues than someone has isn&apos;t sent to them, and the
          page says so. Old report files and chats made with more venues no longer open for them. A live kitchen view they
          already have open can run for up to 12 hours.</li>
      </ul>

      <H3>Resetting a password</H3>
      <P>
        Tap the person, then <strong>Email them a new password link</strong>. The link works once, and you never see the
        password.
      </P>

      <H3>Stopping someone signing in</H3>
      <P>
        Tap the person, then <strong>Stop them signing in</strong>. It asks first. They are shut out at once, even if they are
        signed in now, and nothing they did is deleted. They move to <strong>Can&apos;t sign in</strong>, under the others:{' '}
        <strong>Let them back in</strong> gives them the role they had, with no new invitation.
      </P>
      <H3>Deleting a login</H3>
      <P>
        <strong>Delete this login</strong>, in the same window, takes the person off the list for good. What they did is kept.
        To have them back you invite them again, so stop them signing in instead if they may return.
      </P>

      <H3>Switching between restaurant groups</H3>
      <P>
        If you have access to more than one restaurant group, <strong>Switch restaurant</strong> is under
        your own key at the foot of the menu (your initials). Pick a group and the office opens in it.
      </P>

      <H3>Platform admins</H3>
      <P>
        Platform admins are Macaroonie staff who look after every restaurant group. They see a
        <strong> Platform</strong> section in the menu (under More, shield icon) and
        can add a group, change it and switch it off there. No role holds
        a platform admin back in any group.
      </P>
      <P>
        The platform dashboard's <strong>Registered interest</strong> tab lists everyone who filled in
        the form on macaroonie.com (newest first, with a count of new ones on the tab). Tap the email or
        phone to get in touch, set each one to <strong>New</strong>, <strong>Contacted</strong> or{' '}
        <strong>Closed</strong>, keep a note (with its own Save), or delete it (it asks first).{' '}
        <strong>Open</strong> hides closed ones; <strong>All</strong> shows everything.
      </P>
      <P>
        <strong>How the platform is running</strong>, on the <strong>Services</strong> tab, shows whether Macaroonie is up, running slow or
        down, and why. Platform admins are emailed when it has been <strong>down</strong> for two minutes or
        <strong> slow</strong> for half an hour, and again when it is <strong>back up</strong>; each once a spell.
        The card says when the last one was sent. The emails go from the platform&apos;s own email account, so
        they need its email key set on the server.
      </P>

      <H3>A group&apos;s card payments: Stripe Connect or its own Stripe account</H3>
      <P>
        Tap a group on the <strong>Groups</strong> tab: it opens with a <strong>Card payments</strong>{' '}
        part with its own <strong>Save card payments</strong> button. Only platform admins can change it; the group sees
        which it is on its Your Stripe account card.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Through Macaroonie (Stripe Connect)</strong>, the default: the group connects a Stripe account to the
          platform, payments use the platform&apos;s keys (Payments tab) and the online ordering fee is taken from each
          card payment.</li>
        <li><strong>On the group&apos;s own Stripe account</strong>: not linked to the platform&apos;s Stripe. The group&apos;s
          owner or admin then adds their account&apos;s keys in Your Stripe account (Online ordering setup, Card machines or Gift
          vouchers, Settings); online orders, deposits, gift voucher sales and Stripe card machines use them. No platform
          fee is taken: Stripe allows one only through Connect, so orders and voucher sales record a fee of 0. The
          list marks such a group <strong>Own Stripe</strong>.</li>
        <li>Moving a group back to Connect asks first: its own keys are removed and the payment notices taken off its
          Stripe account. Payments already taken stay where they were paid; one taken on an account the group no longer
          uses can only be refunded in that account&apos;s Stripe dashboard. Switch when nobody is paying (out of hours):
          a guest paying at that moment may need refunding by hand.</li>
      </ul>

      <H3>Adding a new restaurant group</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Open <strong>Platform</strong> from the menu (platform admins only) and stay on its <strong>Groups</strong> tab.</li>
        <li>Press <strong>New group</strong>.</li>
        <li>
          Type the <strong>Account name</strong> (e.g. "Wingstop UK") and a <strong>Short name</strong>
          (small letters, digits and hyphens, e.g. <code>wingstop-uk</code>), and pick a plan. The account name is used
          wherever the group has no Brand name of its own (Brand &amp; theme).
        </li>
        <li>
          Leave <strong>Set up its sign-in for me</strong> ticked. It makes the group&apos;s Auth0
          organisation, with passwords and Google sign-in, so there is nothing to do in Auth0 itself.
        </li>
        <li>Press <strong>Add the group</strong>. It is in the list at once.</li>
        <li>
          Tap your own key at the foot of the menu, then <strong>Switch restaurant</strong>, to enter
          the new group. Then go
          to <strong>Logins</strong> and invite the franchise owner.
        </li>
      </ol>
      <InfoBox type="info">
        If the Auth0 organisation couldn&apos;t be made, the group is still added and the window says why.
        Nobody can sign in to it until it has one: make the organisation in Auth0, then open the group
        and paste its id. To shut a group out, open it, set Switched on to Off and save: it asks first, and
        nothing is deleted.
      </InfoBox>
      <H3>Practice groups</H3>
      <P>
        Tick <strong>For practice only</strong> when you add a restaurant group, or on the group itself, to make it a place
        to try things out. It sends no emails and takes no real card payments, and its tills, kiosks and kitchen screens can be switched
        on in its <strong>Live restaurant</strong>. Never tick it for a restaurant that is open: its guests would get no emails.
      </P>
      <P>
        A new practice group is empty. Open it on the Platform page and use <strong>Copy a restaurant into it</strong>: pick the
        restaurant group and the venue, then <strong>Copy it</strong>. Its menus, till and kiosk screens, kitchen, signage screens
        with their boards and playlists, floor plan and its devices&apos; settings come across. The real restaurant is only read.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>The first time, it shows a <strong>PIN</strong> to sign in to the practice tills with. Note it: it isn&apos;t shown again. You can change it under Till staff and PINs.</li>
        <li>Staff, guests, sales, stock, printers and payment keys are never copied. A device with a card machine gets the test one.</li>
        <li>Copy again when the real menus change. What was copied is put back to what the real restaurant has now, so changes you made to it in the practice group go. Sales, linked devices and menus you added there stay.</li>
        <li>A menu taken away in the real restaurant stays in the practice group until you delete it there.</li>
      </ul>

    </section>
  )
}
