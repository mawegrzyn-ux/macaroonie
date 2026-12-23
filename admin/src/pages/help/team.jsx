// src/pages/help/team.jsx
// The Help page's "Team Management" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'team'
export const label = 'Team Management'
export const order = 450

// ── TEAM MANAGEMENT ──────────────────────────────
export function Section() {
  return (
    <section id="team" data-help="">
      <H2>Team Management</H2>
      <P>
        Manage who has access to your restaurant's admin portal. Invite team members,
        assign roles, and control what each person can see and do.
      </P>

      <H3>Roles</H3>
      <DataTable
        head={['Role', 'What they can do']}
        rows={[
          ['Owner',    'Everything, and only an owner can invite people, change roles and switch areas on or off.'],
          ['Admin',    'Changes everything except the team, roles and Navigation (how the menu is laid out).'],
          ['Operator', 'Runs the day: changes bookings, Cash Recon, the rota, online orders, purchasing and the health and safety checks, and can see customers, venues, tables, the schedule and menus.'],
          ['Viewer',   'Can see bookings, customers, menus, the rota and the health and safety pages. Can\'t change anything.'],
        ]}
      />
      <P>
        That is how the four roles start; an owner can change what each one can do on{' '}
        <strong>Access</strong>, under Roles, and make roles of your own. The Team page always says what a
        role can do today, in <strong>Role permissions</strong> at the foot of the page and under the role
        list when you invite someone: how many areas it can change, use and see, and the first few by name.
      </P>

      <H3>Inviting a team member</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Go to <strong>Team</strong> in the sidebar.</li>
        <li>Click <strong>Invite</strong> (top right). Only owners see this button.</li>
        <li>
          Enter the team member's email, optional full name, and choose a role. The line under the
          role says what it can do; <strong>The full list is on Access, under Roles</strong> opens it.
        </li>
        <li>Click <strong>Send invite</strong>.</li>
        <li>
          The team member receives an email with a link to set their password and
          join your restaurant. Once they accept, they can log in straight away with the
          role you chose. Their row shows an "Invite pending" badge until they first log in.
        </li>
      </ol>
      <InfoBox type="info">
        You no longer need to touch the Auth0 dashboard — invitations, role changes,
        deactivation, and password resets are all handled here. (If you see an amber
        banner saying "Auth0 invitations not configured", ask your platform admin to
        fill in the Auth0 management credentials on the API.)
      </InfoBox>

      <H3>Changing a role</H3>
      <P>
        Owners can change any team member's role using the list next to their name. Picking
        another role asks first, under the person: it names both roles and says in how many areas they
        will be able to do more or less. <strong>Yes, change the role</strong> does it; keeping the old
        role leaves everything as it was. The change takes effect immediately for in-app permissions. A Timeline or Online orders
        board they already have open keeps its live updates for up to an hour, then follows the new
        role. The next time the user signs in, their session also reflects the new role at the Auth0
        level. You cannot change your own role.
      </P>
      <P>
        A role your group made replaces the one the person had. An owner who is given one can no
        longer invite people, change roles or switch areas on or off, and an admin loses what only
        owners and admins can do, such as seeing this page, refunding a deposit and setting up card
        payments. The question says so before you change it. To give it back, pick{' '}
        <strong>Owner</strong> or <strong>Admin</strong> in the list again.
      </P>

      <H3>Resetting a password</H3>
      <P>
        Click the <strong>key icon</strong> next to a member to send them a password reset
        email. They get a one-time link to set a new password — you never see or handle
        the password yourself. The icon turns green for a moment to confirm the email was
        sent.
      </P>

      <H3>Deactivating a member</H3>
      <P>
        Tap the <strong>X</strong> next to a member to deactivate them. It asks first:{' '}
        <strong>Yes, deactivate</strong>, or <strong>Keep them active</strong>. They can&apos;t get into
        your restaurant any more, even if they are signed in now. The one thing that can last a little
        longer: live updates on a Timeline or Online orders board they already have open stop within
        the hour. Nothing they did is deleted. To let them back in, tap <strong>Reactivate</strong> in
        the "Deactivated" section at the bottom: they have the role they had before, with no new invite.
      </P>

      <H3>Switching between tenants</H3>
      <P>
        If you have access to multiple restaurant brands (tenants), a <strong>tenant
        switcher</strong> dropdown appears at the top of the sidebar. Selecting a different
        tenant logs you out and back in under that tenant's context.
      </P>

      <H3>Platform admins</H3>
      <P>
        Platform admins are Macaroonie staff who can manage all tenants. They see a
        <strong> Platform</strong> link at the bottom of the sidebar (shield icon) and
        can create, edit, and deactivate tenants from the platform dashboard. Platform
        admins bypass all role restrictions within any tenant.
      </P>
      <P>
        The platform dashboard's <strong>Registered interest</strong> tab lists everyone who filled in
        the form on macaroonie.com (newest first, with a count of new ones on the tab). Tap the email or
        phone to get in touch, set each one to <strong>New</strong>, <strong>Contacted</strong> or{' '}
        <strong>Closed</strong>, keep a note (with its own Save), or delete it (it asks first).{' '}
        <strong>Open</strong> hides closed ones; <strong>All</strong> shows everything.
      </P>
      <P>
        The <strong>Services</strong> tab&apos;s Platform status shows whether Macaroonie is up, running slow or
        down, and why. Platform admins are emailed when it has been <strong>down</strong> for two minutes or
        <strong> slow</strong> for half an hour, and again when it is <strong>back up</strong>; each once a spell.
        The card says when the last one was sent. The emails go from the platform&apos;s own email account, so
        they need its email key set on the server.
      </P>

      <H3>A tenant&apos;s card payments: Stripe Connect or its own Stripe account</H3>
      <P>
        Tap a tenant on the <strong>Tenants</strong> tab: its edit card has a <strong>Card payments (Stripe)</strong>{' '}
        part with its own <strong>Save card payments</strong> button. Only platform admins can change it; the group sees
        which it is on its Your Stripe account card.
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li><strong>Through Macaroonie (Stripe Connect)</strong>, the default: the group connects a Stripe account to the
          platform, payments use the platform&apos;s keys (Payments tab) and the online ordering fee is taken from each
          card payment.</li>
        <li><strong>The group&apos;s own Stripe account</strong>: not linked to the platform&apos;s Stripe. The group&apos;s
          owner or admin then adds their account&apos;s keys in Your Stripe account (Ordering setup, Card machines or Gift
          vouchers, Settings); online orders, deposits, gift voucher sales and Stripe card machines use them. No platform
          fee is taken: Stripe allows one only through Connect, so orders and voucher sales record a fee of 0. The
          tenants list marks such a tenant <strong>Own Stripe</strong>.</li>
        <li>Moving a group back to Connect asks first: its own keys are removed and the payment notices taken off its
          Stripe account. Payments already taken stay where they were paid; one taken on an account the group no longer
          uses can only be refunded in that account&apos;s Stripe dashboard. Switch when nobody is paying (out of hours):
          a guest paying at that moment may need refunding by hand.</li>
      </ul>

      <H3>Creating a new tenant (master franchisee)</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Open <strong>Platform</strong> from the sidebar (platform admins only) and stay on its <strong>Tenants</strong> tab.</li>
        <li>Click <strong>+ New tenant</strong>.</li>
        <li>
          Enter the <strong>Account name</strong> (e.g. "Wingstop UK"), a slug
          (lowercase, hyphenated — e.g. <code>wingstop-uk</code>), and pick a plan. The account name is used
          wherever the group has no Brand name of its own (Brand &amp; theme).
        </li>
        <li>
          Leave <strong>Auto-provision Auth0 organisation</strong> ticked (recommended).
          The API will create the Auth0 org, enable Username/Password + Google login,
          and turn on auto-membership — all the Auth0 dashboard work happens
          automatically.
        </li>
        <li>Click <strong>Create tenant</strong>. The tenant appears in the list immediately.</li>
        <li>
          Use the <strong>tenant switcher</strong> button in the top-left of the
          sidebar (opens a "Switch restaurant" picker) to enter the new tenant. Then go
          to <strong>Team</strong> and invite the franchise owner.
        </li>
      </ol>
      <InfoBox type="info">
        If auto-provisioning isn't available (the platform's Auth0 management
        credentials don't include the org-creation scopes) the form shows a warning
        and the Auth0 Org ID field becomes required — paste an org id you've
        created manually in the Auth0 dashboard.
      </InfoBox>
    </section>
  )
}
