// src/pages/docs/team-platform.jsx
// The Docs page's "Team & Platform Admin" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'team-platform'
export const label = 'Logins & Platform Admin'
export const order = 80

// ── TEAM & PLATFORM ADMIN ─────────────────────
export function Section() {
  return (
    <section id="team-platform" data-doc="">
      <H2>Logins & Platform Admin</H2>
      <P>
        Tenant operators manage their team entirely from the admin portal — no Auth0
        dashboard required. Platform admins (Macaroonie staff) sit above all tenants
        and manage the global tenant list.
      </P>

      <H3>RBAC matrix</H3>
      <DataTable
        head={['Capability', 'platform_admin', 'owner', 'admin', 'operator', 'viewer']}
        rows={[
          ['Manage tenants',          '✓', '',  '',  '',  ''],
          ['Switch tenant context',   '✓', '✓', '✓', '✓', '✓'],
          ['Invite/remove users',     '✓', '✓', '',  '',  ''],
          ['Change user roles',       '✓', '✓', '',  '',  ''],
          ['Reset user passwords',    '✓', '✓', '',  '',  ''],
          ['View team list',          '✓', '✓', '✓', '',  ''],
          ['Edit brand/rules/site',   '✓', '✓', '✓', '',  ''],
          ['Manage bookings',         '✓', '✓', '✓', '✓', ''],
          ['View timeline',           '✓', '✓', '✓', '✓', '✓'],
        ]}
      />

      <H3>Platform admin (<Mono>platform_admins</Mono>)</H3>
      <P>
        Global table, no RLS — access is gated in <Mono>auth.js</Mono> via
        <Mono>requirePlatformAdmin</Mono>. Add a row with the user's Auth0 sub
        (<Mono>auth0_user_id</Mono>) to grant access. Platform admins bypass every
        <Mono>requireRole()</Mono> check by design — to restrict an action to
        tenant-level owners only, write a custom guard checking
        <Mono>req.user.role === 'owner' && !req.isPlatformAdmin</Mono>.
      </P>

      <H3>Team API</H3>
      <DataTable
        head={['Method', 'Path', 'Role', 'Purpose']}
        rows={[
          ['GET',    '/api/team',                          'admin',  'List members. Owners and admins by built-in role, whatever a role of the group\'s own has on Logins: the page asks only for them, and tells the others so.'],
          ['GET',    '/api/team/roles',                    'any',    'Role catalogue: value (a built-in key or a custom role\'s id), label and is_active (a role switched off isn\'t offered to anyone new). Its fixed description is not shown anywhere: see below.'],
          ['GET',    '/api/team/auth0-status',             'any',    'Whether an invitation can go: mgmt_configured, invitations_ready (one can be emailed) and group_ready (the group has its own sign-in; without one /invite answers 400). Logins says each before anybody types.'],
          ['POST',   '/api/team/invite',                   'owner',  'Create local row + send Auth0 invitation email'],
          ['PATCH',  '/api/team/:userId',                  'owner',  'Change role/name/active. A custom role (its id) replaces the built-in one. The built-in role syncs to Auth0 app_metadata.'],
          ['DELETE', '/api/team/:userId',                  'owner',  'Soft-deactivate locally + remove from Auth0 org membership'],
          ['POST',   '/api/team/:userId/reset-password',   'owner',  'Trigger Auth0 password change email'],
        ]}
      />
      <P>
        What a role can do, in words, comes from its real permissions:{' '}
        <Mono>roleSummary(role, modules)</Mono> and <Mono>roleChange(from, to, modules)</Mono> in{' '}
        <Mono>admin/src/lib/roleSummary.js</Mono> (pure) read <Mono>GET /api/access/roles</Mono> (the level that
        applies on every module) and <Mono>GET /api/access/modules</Mono>, rank a level by its place in the
        module&apos;s own <Mono>levels</Mono>, and leave out modules switched off. The Logins page uses them for
        the invite form&apos;s hint, the Role permissions table and the question before a role change.
        Picking another role and Stop them signing in ask first (<Mono>roleAsk()</Mono>, <Mono>deactivateAsk()</Mono> in{' '}
        <Mono>lib/accessAsks.js</Mono>); the page&apos;s Stop them signing in and Let them back in are the PATCH with{' '}
        <Mono>is_active</Mono>, which leaves the Auth0 organisation alone, not the DELETE.
      </P>
      <P>
        A custom role stores <Mono>operator</Mono> in <Mono>users.role</Mono> beside{' '}
        <Mono>custom_role_id</Mono>, on an invite and on the PATCH, so its person never passes{' '}
        <Mono>requireRole(&apos;owner&apos;)</Mono> or <Mono>requireRole(&apos;admin&apos;, &apos;owner&apos;)</Mono>.
        Migration 402 did the same for the people given one before, except the owner there longest where every signed-in owner of the group had one.
        A built-in role is given by its key: its id is refused (404).
      </P>

      <H3>Platform API</H3>
      <DataTable
        head={['Method', 'Path', 'Purpose']}
        rows={[
          ['GET',   '/api/me',                                'Current user + list of available tenants (drives org switcher)'],
          ['GET',   '/api/platform/tenants',                  'List all tenants (active + inactive)'],
          ['GET',   '/api/platform/tenants/stats',            'Aggregate counts (tenants, venues, users, plans)'],
          ['POST',  '/api/platform/tenants',                  'Create a tenant. is_practice: true makes it a practice group (below).'],
          ['PATCH', '/api/platform/tenants/:id',              'Update name/slug/plan/auth0_org_id/is_active/ordering_fee_percent/is_practice'],
          ['GET',   '/api/platform/practice-sources',         'The real groups and their venues, to copy one from: { groups: [{ id, name, venues }] }'],
          ['POST',  '/api/platform/tenants/:id/copy-venue',   '{ copy: venue id }: that venue copied into the practice group :id (below). 422 for any other group, or a venue of a practice group. Answers what was copied and, the first time, staff: { name, pin }.'],
          ['PUT',   '/api/platform/tenants/:id/stripe-mode',  '{ mode: connect | own } (migration 332): how the group takes card payments, Stripe Connect or its own Stripe account (setStripeMode() in services/stripeConnect.js; back to connect clears its own keys and removes their webhook endpoint). Answers stripeView(), hints only.'],
        ]}
      />
      <P>
        Tenant rows from these routes go through <Mono>safeTenant()</Mono> in <Mono>routes/platform.js</Mono>, which
        leaves out the sealed own-account Stripe key and webhook signing secret and the webhook token&apos;s hash
        (migration 332); the list also sends <Mono>stripe_mode</Mono>, the own account&apos;s name and{' '}
        <Mono>stripe_own_ready</Mono> for the Platform page&apos;s Own Stripe mark and the edit card&apos;s Card payments
        section (<Mono>CardPayments</Mono> in <Mono>pages/Platform.jsx</Mono>, beside <Mono>GroupDetails</Mono> in{' '}
        <Mono>GroupDrawer</Mono>, each with its own Save). The drawer is keyed by the group: its fields are read once, as
        it opens. Switching a group off asks first (Counter step 8). Web Ordering &gt; A group&apos;s own
        Stripe account has the rest.
      </P>

      <H3>Auth0 Management API integration</H3>
      <P>
        Wrapped by <Mono>src/services/auth0MgmtSvc.js</Mono>. Uses the client-credentials
        grant against the Auth0 Management API; tokens are cached in-memory with a 5-minute
        refresh buffer. Required env vars (all optional in dev):
        <Mono>AUTH0_MGMT_CLIENT_ID</Mono>, <Mono>AUTH0_MGMT_CLIENT_SECRET</Mono>,
        <Mono>AUTH0_INVITE_CLIENT_ID</Mono>. When unset,
        <Mono>auth0MgmtSvc.isConfigured()</Mono> returns false and the team routes
        degrade to local-only operations with a warning banner in the UI.
      </P>

      <H3>Auth0 dashboard setup (one-time, current Auth0 UI)</H3>
      <P>
        The Auth0 dashboard layout has shifted over time. These are the exact paths and
        labels that work as of May 2026 — official Auth0 docs sometimes describe older
        flows. Each step blocks the next; if invitations 404 / loop / "user not in org",
        the cause is always one of these.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Create the M2M application.</strong> Applications → Applications →
          <strong> Create Application</strong> → "Machine to Machine Applications" →
          pick <strong>Auth0 Management API</strong> as the API.
          Tick scopes for team management: <Mono>read:users</Mono>, <Mono>update:users</Mono>,
          <Mono>read:organization_invitations</Mono>, <Mono>create:organization_invitations</Mono>,
          <Mono>read:organization_members</Mono>, <Mono>delete:organization_members</Mono>.
          Plus, for tenant auto-provisioning: <Mono>create:organizations</Mono>,
          <Mono>read:organizations</Mono>, <Mono>update:organizations</Mono>,
          <Mono>read:connections</Mono>, <Mono>create:organization_connections</Mono>,
          <Mono>update:organization_connections</Mono>.
          Copy the Client ID + Secret → <Mono>AUTH0_MGMT_CLIENT_ID</Mono> /
          <Mono>AUTH0_MGMT_CLIENT_SECRET</Mono> on the API.
        </li>
        <li>
          <strong>Set the SPA Client ID.</strong> The same value as
          <Mono>VITE_AUTH0_CLIENT_ID</Mono> on the admin portal goes into
          <Mono>AUTH0_INVITE_CLIENT_ID</Mono> on the API. Invitations issued by the M2M
          client land users at this SPA.
        </li>
        <li>
          <strong>Application Login URI on the SPA app.</strong>
          Applications → Macaroonie Admin → Settings → Application URIs →
          <strong> Application Login URI</strong> = <Mono>https://office.macaroonie.com</Mono>{' '}
          (the admin's address since migration 138; it was <Mono>https://macaroonie.com</Mono>).
          Without this, every <Mono>POST /api/v2/organizations/.../invitations</Mono> returns 400
          "A default login route is required to generate the invitation url".
        </li>
        <li>
          <strong>Allowed Callback / Logout / Web Origins on the SPA app.</strong>
          Same Settings page → all three must include <Mono>https://office.macaroonie.com</Mono>{' '}
          and <Mono>https://ops.macaroonie.com</Mono> (the phone app signs in on its own origin;
          the SDK's <Mono>redirect_uri</Mono> is <Mono>window.location.origin</Mono>). Keep{' '}
          <Mono>https://macaroonie.com</Mono> until the apex has been switched to the platform page.
        </li>
        <li>
          <strong>Connections enabled at the application level.</strong>
          Applications → Macaroonie Admin → <strong>Connections</strong> tab → toggle
          <Mono>google-oauth2</Mono> and <Mono>Username-Password-Authentication</Mono> ON.
        </li>
        <li>
          <strong>Connections added at the organization level.</strong>
          Organizations → your org → <strong>Connections</strong> tab → Add Connections →
          tick <Mono>google-oauth2</Mono> and <Mono>Username-Password-Authentication</Mono>.
        </li>
        <li>
          <strong>Auto-Membership enabled per connection.</strong>
          Click into each connection (still in Org → Connections) → scroll to
          <strong> Authentication → Membership On Authentication</strong> → switch from
          "Disable Auto-Membership" to <strong>"Enable Auto-Membership"</strong> → Save.
          If left disabled, invited users authenticate but never become org members,
          producing a Google-picker loop with no error visible to the operator.
        </li>
        <li>
          <strong>Login Action for role claim.</strong> Auth0 → Actions → Library →
          add a Login Action that reads <Mono>event.user.app_metadata.role</Mono> and
          writes it as <Mono>accessToken['https://macaroonie.com/claims/role']</Mono>.
          Required for role-sync writes via <Mono>updateUserAppMetadata</Mono> to surface
          in JWTs (the API still works without it because local <Mono>users.role</Mono>
          is authoritative — but the in-token role would lag).
        </li>
      </ol>

      <H3>First-login reconciliation</H3>
      <P>
        <Mono>requireAuth</Mono> in <Mono>auth.js</Mono> reconciles the Auth0 sub
        with the local <Mono>users</Mono> row on every request. Three cases:
        (1) already linked → bump <Mono>last_login_at</Mono> and use
        <Mono>users.role</Mono> as authoritative; (2) <Mono>auth0_user_id IS NULL</Mono>
        but email matches an invited row → link sub, bump login; (3) local
        <Mono>is_active=false</Mono> → reject with 403 even if Auth0 still trusts
        the user. The local DB is the source of truth for <Mono>req.user.role</Mono>,
        so role changes take effect immediately without waiting for an Auth0 token refresh.
        The link and the reads are per group: a sub is unique per group (migration 348), so a
        person invited to a second group is linked there too, with that group&apos;s role. When the
        database doesn&apos;t answer (a timeout, a lost connection) or the link fails, the request is
        a 503 (try again), never 401 and never a role taken from the token (Authentication, The
        token check).
      </P>
      <H3>Practice groups (migration 414)</H3>
      <P>
        <Mono>tenants.is_practice</Mono> marks a group for trying things out. <Mono>isPractice(tenantId)</Mono> in{' '}
        <Mono>services/practice.js</Mono> is asked at every way out: <Mono>sendEmail()</Mono> drops the email and answers
        provider <Mono>practice</Mono> (it refuses a call that doesn&apos;t say whose email it is), a report isn&apos;t posted
        to its web address, <Mono>stripeFor()</Mono> is ready with test keys only, and <Mono>startSale()</Mono> takes the
        test card machine only. Devices can be switched on in the live restaurant&apos;s picture there (Docs, Live restaurant).
      </P>
      <P>
        <Mono>copyToPractice()</Mono> in <Mono>services/practiceCopy.js</Mono> copies a real venue into one. <Mono>TABLES</Mono> names
        each table and which rows. A row&apos;s new id is worked out from its old one and the practice group&apos;s, so copying
        again updates the same rows, and every id inside a row (jsonb too) goes the same way: no id of the real group is
        written. Rows every new group starts with (order types, tax rates, tags) are matched by name. The live release of each menu is copied as it
        is, so guests there see what guests see now. Devices and menu screens come without a secret, at their places on the plan;
        the group&apos;s boards and playlists and the venue&apos;s walls come with them.
      </P>
    </section>
  )
}
