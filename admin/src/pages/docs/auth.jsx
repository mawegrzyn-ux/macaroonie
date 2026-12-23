// src/pages/docs/auth.jsx
// The Docs page's "Authentication" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable, InfoBox } from './parts.jsx'

export const id = 'auth'
export const label = 'Authentication'
export const order = 70

// ── AUTH ────────────────────────────────────────
export function Section() {
  return (
    <section id="auth" data-doc="">
      <H2>Authentication</H2>
      <ol className="space-y-3 text-sm mb-6">
        {[
          'User logs in via Auth0 — identity only, no organisation param on the everyday login path. RequireAuth (main.jsx) calls loginWithRedirect() with no organization, except when the URL carries invitation + organization query params (an Auth0 invite-acceptance link), which are forwarded as-is.',
          "The JWT carries the user's identity (sub, email via a Login Action custom claim) but does not by itself select a restaurant — org_id on the token (when present, e.g. from an invite login) is only used as a same-browser hint, never as the source of truth.",
          'API middleware (src/middleware/auth.js) validates the JWT via the Auth0 JWKS endpoint (signature RS256, expiry, audience AUTH0_AUDIENCE, issuer https://AUTH0_DOMAIN/ or, when set, https://AUTH0_CUSTOM_DOMAIN/; see The token check below) and checks platform_admins.',
          "Middleware resolves the active tenant per REQUEST from the X-Tenant-Id header (sent by every admin-portal API call, see TenantGate below) — falling back to the JWT's org_id claim only when no header is sent. A header naming a tenant the caller isn't a member of is ignored (logged, not 401'd) rather than failing the request, so a stale localStorage pick can never cause a login loop.",
          'req.tenantId and req.user.role are attached to every request.',
          'Every route handler passes req.tenantId to withTenant().',
        ].map((text, i) => (
          <li key={i} className="flex gap-3">
            <span className="shrink-0 w-5 h-5 rounded-full bg-primary text-primary-foreground text-xs flex items-center justify-center font-medium mt-0.5">
              {i + 1}
            </span>
            <span className="text-muted-foreground">{text}</span>
          </li>
        ))}
      </ol>
      <H3>Where sign-in comes back to (18 Dec 2026)</H3>
      <P>
        <Mono>RequireAuth</Mono> signs a person in with{' '}
        <Mono>{"loginWithRedirect({ appState: { returnTo: pathname + search } })"}</Mono> (<Mono>renewSignIn()</Mono> in{' '}
        <Mono>lib/api.js</Mono> does the same), Auth0 comes back to the origin, and <Mono>main.jsx</Mono>&apos;s{' '}
        <Mono>onRedirectCallback</Mono> goes on to <Mono>returnTo</Mono>. That is the address the person opened while
        signed out, so anyone can choose it with a link. A leading slash is not enough: the browser reads{' '}
        <Mono>{'//host'}</Mono> and <Mono>{'/\\host'}</Mono> as another site, so{' '}
        <Mono>{'https://office.<domain>//evil.example'}</Mono> signed the person in and then sent them to evil.example.
        The callback now goes to <Mono>{'sameOriginPath(returnTo, window.location.origin)'}</Mono> and Home when that is
        null.
      </P>
      <P>
        <Mono>{'sameOriginPath(to, origin)'}</Mono> (<Mono>shared/links.js</Mono>) reads <Mono>to</Mono> with{' '}
        <Mono>{'new URL(to, origin)'}</Mono>, the way the browser does, and returns pathname, search and hash only for an
        http or https address on that origin. <Mono>{'//host'}</Mono> and <Mono>{'/\\host'}</Mono> (also with a tab or
        new line hidden in them, which the browser drops),{' '}
        <Mono>{'user@host'}</Mono>, javascript:, data: and blob: give null, and leading slashes come back as one
        (<Mono>{'/.//host'}</Mono> collapses to <Mono>{'//host'}</Mono>, another site again). Use it for any address the app
        opens by itself that came from a query, storage, app state or a reply: Pepper&apos;s chat links and nav cards
        (<Mono>appPath()</Mono> in <Mono>ChatView</Mono>) and menu routes (<Mono>routes/nav.js</Mono> refuses a route that
        isn&apos;t a path of the app) use it too. A whole address someone typed is <Mono>webLink()</Mono>&apos;s job.
      </P>
      <H3>The token check (13 Dec 2026)</H3>
      <P>
        <Mono>verifyAccessToken(token)</Mono> in <Mono>middleware/auth.js</Mono> is the one check of a staff
        sign-in token, used by <Mono>requireAuth</Mono> and by the staff live-updates socket. It is fast-jwt&apos;s{' '}
        <Mono>createVerifier()</Mono> with <Mono>algorithms: [&apos;RS256&apos;]</Mono>,{' '}
        <Mono>allowedAud: [AUTH0_AUDIENCE]</Mono>, <Mono>{'allowedIss: allowedIssuers()'}</Mono>{' '}
        and <Mono>requiredClaims: iss, aud, sub, exp</Mono>, the key from Auth0&apos;s key set (jwks-rsa, cached and rate
        limited); it returns the payload, or throws, also for a token with no <Mono>sub</Mono>. fast-jwt&apos;s option names
        are <Mono>allowedAud</Mono> and <Mono>allowedIss</Mono>: until 13 Dec 2026 the code passed <Mono>audience</Mono>{' '}
        and <Mono>issuer</Mono>, which fast-jwt doesn&apos;t read, so neither was checked and a token Auth0 signed for
        another API passed. An Auth0 access token&apos;s <Mono>aud</Mono> can be an array (the API and the userinfo
        address): one match is enough. The values are arrays so an empty <Mono>AUTH0_AUDIENCE</Mono> refuses every
        token (fast-jwt skips the check for a plain empty string), and the four claims are required because fast-jwt
        skips a claim&apos;s check when the claim is missing. <Mono>@fastify/jwt</Mono> is gone from the API
        (fast-jwt is a direct dependency).
      </P>
      <P>
        The issuers (13 Dec 2026, issuers round): <Mono>allowedIssuers()</Mono> gives{' '}
        <Mono>{"'https://' + AUTH0_DOMAIN + '/'"}</Mono>, the Auth0 tenant&apos;s own domain, and, when{' '}
        <Mono>AUTH0_CUSTOM_DOMAIN</Mono> is set (an Auth0 custom domain such as auth.macaroonie.com),{' '}
        <Mono>{"'https://' + AUTH0_CUSTOM_DOMAIN + '/'"}</Mono> too, each once. A token&apos;s <Mono>iss</Mono> must be
        one of them exactly; any other is 401. Both are one Auth0 tenant with one key set, so a token issued on the
        tenant domain keeps working through a switch to the custom domain: an access token already held, or one from
        an app still built for the tenant domain (an Office app not yet updated). <Mono>AUTH0_DOMAIN</Mono> stays the tenant domain: the key set is read
        there and the Management API (<Mono>services/auth0MgmtSvc.js</Mono>) is called there, its token&apos;s audience
        being the tenant domain&apos;s <Mono>/api/v2/</Mono>; a custom domain never goes in it. Both values are made
        plain once in <Mono>config/env.js</Mono> (<Mono>authHost()</Mono>: no leading <Mono>{'https://'}</Mono> or{' '}
        <Mono>{'http://'}</Mono>, no trailing slash, lower case; an empty <Mono>AUTH0_CUSTOM_DOMAIN</Mono> is unset),
        so a value written with a scheme or a closing slash no longer refuses every sign-in. When a token has
        no email claim, userinfo is asked on the token&apos;s own issuer (<Mono>{"iss + 'userinfo'"}</Mono>, one of the
        allowed two, else the tenant domain), with the same 2 s limit and 5 minute cache per sub. The admin&apos;s{' '}
        <Mono>VITE_AUTH0_DOMAIN</Mono> and the Office app&apos;s <Mono>MACAROONIE_AUTH0_DOMAIN</Mono> are the domain
        people sign in through: the custom domain once it exists.
      </P>
      <DataTable
        head={['What failed', 'Answer', 'Why']}
        rows={[
          ['No Bearer header', '401 Missing authorization header', 'Nobody signed in.'],
          ['The token: bad signature, expired, another audience or issuer, no sub', '401 Invalid or expired token', 'The token itself is wrong: the admin gets a new one or signs in again.'],
          ['The database or the reconcile after a good token: a timeout (3 s platform admins and tenants, 2 s the user lookup and the invite link), a lost connection, a failed link, an access token (mcp_) or internal act-as lookup that throws', '503 "We couldn\'t check your sign-in just now. Try again in a moment."', 'The token may be fine, so not 401 (which reads as signed out), and the role is never guessed: before 13 Dec 2026 a failed user lookup let the request through on the token\'s role claim or operator.'],
          ['No users row in the group after a clean reconcile', '403 not set up for this organisation', 'Never invited (platform admins pass without a row).'],
          ['users.is_active false', '403 deactivated', 'Turned off in Team.'],
        ]}
      />
      <P>
        The admin signs nobody out on a 401 or a 503: <Mono>ApiError</Mono> carries the message, and{' '}
        <Mono>TenantGate</Mono> shows Couldn&apos;t load your restaurants with Retry and Sign out when <Mono>{'GET /me'}</Mono>{' '}
        fails.
      </P>
      <H3>Access tokens and the platform-admin gate (15 Dec 2026)</H3>
      <P>
        An access token (<Mono>mcp_</Mono>, the staff connector&apos;s) is checked by{' '}
        <Mono>authenticateAccessToken()</Mono> and is its person in the token&apos;s group, with their own role and
        module levels: <Mono>req.isPlatformAdmin</Mono> and <Mono>req.user.isPlatformAdmin</Mono> are always false for
        it. When the person is an active platform admin (<Mono>platform_admins</Mono>, looked up on every request, never
        kept on the token row), the token sets <Mono>req.platformAdminToken</Mono>, which{' '}
        <Mono>requirePlatformAdmin()</Mono> honours and nothing else reads. So a platform admin&apos;s AI app can read
        a platform route such as <Mono>GET /api/backlog</Mono> through Pepper&apos;s in-process calls, but a token never
        gets what <Mono>req.isPlatformAdmin</Mono> gives a sign-in: Manage on every module, every{' '}
        <Mono>requireRole()</Mono>, and the branches across groups (the issue log&apos;s All restaurant groups, status
        changes to any group&apos;s issues and feature requests, the changelog&apos;s unpublished entries). Sign-ins and
        internal act-as calls never set it.
      </P>
      <H3>One person in several groups (migration 348)</H3>
      <P>
        A sign-in&apos;s sub (<Mono>users.auth0_user_id</Mono>) is unique per group: migration 348 dropped{' '}
        <Mono>users_auth0_user_id_idx</Mono> (unique across every group, migration 036) for{' '}
        <Mono>users_tenant_auth0_user_id_idx</Mono> on <Mono>(tenant_id, auth0_user_id)</Mono> where the sub is set.
        Before it, a person invited to a second group could never be linked there (the link hit the index, the error was
        swallowed) and ran on a guessed role. Now each group has its own row and role for the person. A query that finds
        a person&apos;s row by sub must filter <Mono>tenant_id</Mono> too, or expect a row per group{' '}
        (<Mono>membershipSvc.memberships()</Mono> lists the groups on purpose).
      </P>
      <H3>The test seam</H3>
      <P>
        The API tests swap <Mono>auth.js</Mono> for <Mono>test/support/auth-stub.mjs</Mono> (the loader in{' '}
        <Mono>register.mjs</Mono>), which takes <Mono>Bearer test:&lt;sub&gt;</Mono>; its{' '}
        <Mono>verifyAccessToken</Mono> takes <Mono>test:&lt;sub&gt;</Mono> too (valid for an hour) and hands any other
        token to the real one. <Mono>test/core-signin.test.mjs</Mono> tests the real <Mono>requireAuth</Mono> and the
        socket (it imports <Mono>../src/middleware/auth.js?real</Mono>) with tokens signed by a local RSA key:{' '}
        <Mono>useKeySetForTests(fetcher)</Mono> gives jwks-rsa its own <Mono>fetcher</Mono> option (a function returning{' '}
        <Mono>{'{ keys: [jwk] }'}</Mono>) with a fresh cache, and throws unless <Mono>NODE_ENV=test</Mono>; production
        never calls it. Each test token&apos;s expiry is set from the clock when it is signed (an hour on, an hour
        back, three seconds on), so the tests don&apos;t depend on the day or the hour. It runs with no custom domain
        (<Mono>AUTH0_CUSTOM_DOMAIN</Mono> empty); <Mono>test/core-signin-domains.test.mjs</Mono> sets both Auth0
        domains, written untidily, before the API&apos;s settings are read (its own process) and checks both issuers,
        the 401 for any other, and that userinfo goes to the token&apos;s issuer (a stand-in for the global{' '}
        <Mono>fetch</Mono> inside that one test; no new seam in the API).
      </P>
      <H3>Tenant selection (client-side, not Auth0)</H3>
      <P>
        Which restaurant a session is working in is resolved entirely in the admin portal,
        not via a second Auth0 login. <Mono>TenantGate</Mono> (src/components/TenantGate.jsx)
        sits inside <Mono>RequireAuth</Mono> and, once identity is established, decides
        which tenant (if any) to send as <Mono>X-Tenant-Id</Mono>:
      </P>
      <ul className="list-disc pl-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>The pick is a plain id string in <Mono>localStorage</Mono> (key <Mono>maca_selected_tenant</Mono>), read by <Mono>getSelectedTenant()</Mono> / written by <Mono>setSelectedTenant()</Mono> in <Mono>src/lib/api.js</Mono>. <Mono>useApi()</Mono> attaches it as <Mono>X-Tenant-Id</Mono> on every call.</li>
        <li><strong>A user with exactly one tenant</strong> (and not a platform admin) is auto-signed into it — no picker is ever shown, not even for a single frame (the loading state is held until the auto-select effect has run).</li>
        <li><strong>A returning multi-tenant user</strong> whose stored pick is still valid for their account (<Mono>{'GET /me'}</Mono>'s <Mono>current_tenant.id</Mono> matches the stored id) is signed straight back into that tenant — this is the "last one" behaviour, and it's just localStorage persistence plus the existing membership check, no separate "last used" column.</li>
        <li><strong>A login with an organisation</strong> (the person picked a restaurant on Auth0's organisation screen, or came through an invitation): the ID token's <Mono>org_id</Mono> wins over the stored pick once per login. <Mono>getIdTokenClaims()</Mono> gives <Mono>org_id</Mono> and the session <Mono>sid</Mono>; when <Mono>{"'<org_id>|<sid>'"}</Mono> differs from <Mono>localStorage.maca_login_org</Mono>, the tenant with that <Mono>auth0_org_id</Mono> becomes the stored pick and the key is saved, so a refreshed token doesn't count as a new login and switching in the sidebar afterwards sticks. Before this, a person with two restaurants who picked one at login kept working in the one this browser used last.</li>
        <li><strong>The phone app (<Mono>/mobile</Mono>)</strong> has no sidebar: <Mono>MobileShell</Mono>&apos;s header shows <Mono>me.current_tenant.name</Mono> next to the page&apos;s title on every page, and, with more than one tenant, a switch button next to sign out that opens <Mono>TenantSwitcherModal</Mono>. A pick stores the tenant (<Mono>setSelectedTenant()</Mono>) and opens the module&apos;s own path with <Mono>window.location.assign()</Mono>, dropping the query (an order or PO id there would be the other tenant&apos;s).</li>
        <li><strong>A multi-tenant user with no valid stored pick</strong> (first login on this browser, or their stored tenant was revoked) sees a mandatory <Mono>TenantSwitcherModal</Mono> — no close button, no backdrop dismiss, just the tenant list plus a Sign out link.</li>
        <li>Once inside the app, <Mono>AppShell</Mono>'s expanded-sidebar header shows the
        current tenant's name in place of a static "Macaroonie" wordmark, with a small
        chevron next to it whenever <Mono>{'GET /me'}</Mono>'s <Mono>available_tenants</Mono>{' '}
        has more than one entry; tapping the name or the chevron opens the same{' '}
        <Mono>TenantSwitcherModal</Mono> (dismissible this time) — picking a tenant calls{' '}
        <Mono>setSelectedTenant()</Mono> then reloads the page so every query re-fetches under
        the new <Mono>X-Tenant-Id</Mono>. A single-tenant user sees their tenant's name as
        plain (non-interactive) text; the collapsed icon-rail sidebar keeps its own separate
        chevron button below the logo for the same modal.</li>
      </ul>
      <InfoBox type="info">
        An Auth0 org switch (re-authenticating with a different Auth0 organisation) is a
        separate, older mechanism still used only for invitation-link acceptance — everyday
        tenant switching never triggers a second Auth0 login or loses TanStack Query cache.
      </InfoBox>
      <H3>Roles</H3>
      <DataTable
        head={['Role', 'Privilege', 'Capabilities']}
        rows={[
          ['owner', 'Highest', 'Full access including tenant configuration and billing'],
          ['admin', 'High', 'All booking and venue configuration operations'],
          ['operator', 'Medium', 'Booking creation, management, and status changes'],
          ['viewer', 'Lowest', 'Read-only access to bookings and schedules'],
        ]}
      />
      <P>
        Use <Mono>requireRole('admin', 'owner')</Mono> as a route <Mono>preHandler</Mono> for
        destructive or configuration operations.
      </P>
      <H3>Internal act-as (migration 262) and the Office app</H3>
      <P>
        <Mono>Bearer internal-as:&lt;users.id&gt;</Mono> with <Mono>X-Tenant-Id</Mono> signs a request in as that
        person, only when it carries <Mono>INTERNAL_CALL_SECRET</Mono> (random per process, sent only by{' '}
        <Mono>app.inject</Mono>): background work that reads routes as someone (the task notices) uses it through{' '}
        <Mono>callApi()</Mono>. Without the header it is a 401.
      </P>
      <P>
        Inside the Macaroonie Office app (see Android app) the pages sign in through the app:{' '}
        <Mono>lib/officeApp.jsx</Mono>&apos;s <Mono>OfficeAuthProvider</Mono> replaces <Mono>Auth0Provider</Mono>{' '}
        when <Mono>window.MacaroonieOffice</Mono> is there and fills Auth0&apos;s own context from the bridge
        (token, person, sign out), so <Mono>useAuth0()</Mono> everywhere works unchanged. The app&apos;s access token
        is for the same audience and issuer, so the API checks it like any other.
      </P>
      <H3>Refresh tokens and signing in again (13 Dec 2026)</H3>
      <P>
        The admin (auth0-spa-js 2.30, <Mono>useRefreshTokens</Mono>, <Mono>cacheLocation: localstorage</Mono>) and
        the Office app (<Mono>offline_access</Mono>) both renew their access token with a refresh token. Auth0
        issues one only when the API (Applications, APIs, the Macaroonie API, Access Settings) has{' '}
        <strong>Allow Offline Access</strong> on: it is on since 13 Dec 2026 (with Allow Skipping User Consent, which
        was already on), and Rotation Overlap Period is 60 s on both applications. Before that no refresh token
        existed, so every expiry was a dead end. People signed in before that day have none until they sign in once
        more. Token lifetimes are unchanged.
      </P>
      <P>
        <Mono>shared/signIn.js</Mono> is the rule: <Mono>needsSignIn(err)</Mono> is true when{' '}
        <Mono>err.error</Mono> is one of <Mono>SIGN_IN_AGAIN</Mono>, and <Mono>mayRenew(stamp)</Mono> is the guard.
        auth0-react rethrows auth0-spa-js&apos;s errors unchanged, so the code survives to the page.
      </P>
      <DataTable
        head={['err.error', 'Where from', 'What the admin does']}
        rows={[
          ['missing_refresh_token', 'auth0-spa-js: the access token ran out and there is no refresh token (no iframe fallback: useRefreshTokensFallback is off, its default). isAuthenticated stays true.', 'Sign in again'],
          ['invalid_grant', 'auth0-spa-js: Auth0 refused the refresh token (revoked, past its lifetime, reused after the overlap, the person blocked).', 'Sign in again'],
          ['login_required', 'The Office app\'s bridge: the app\'s own sign-in was dropped (authCore.js SIGNED_OUT).', 'Sign in again (the app\'s sign-in)'],
          ['network_error', 'The Office app\'s bridge: no signal or the 15 s timeout (NO_SIGNAL).', 'The call fails; the page offers Retry'],
          ['anything else', 'A TypeError from fetch, auth0-spa-js\'s fetch timeout, request_error, too_many_requests.', 'The call fails; the page offers Retry'],
        ]}
      />
      <P>
        Every <Mono>useApi()</Mono> call takes its token through <Mono>freshToken()</Mono> in{' '}
        <Mono>lib/api.js</Mono>. A sign-in error (or an empty token: auth0-spa-js answers with none once its
        session ceiling is reached) becomes an <Mono>Error</Mono> with the plain words <Mono>SIGN_IN_WORDS</Mono>, the
        same <Mono>error</Mono> code and the SDK&apos;s error as <Mono>cause</Mono>, after{' '}
        <Mono>renewSignIn(loginWithRedirect)</Mono> has started the trip:{' '}
        <Mono>{"loginWithRedirect({ appState: { returnTo: pathname + search } })"}</Mono>, which{' '}
        <Mono>main.jsx</Mono>&apos;s <Mono>onRedirectCallback</Mono> brings back to the same page (a page of this
        origin only: Where sign-in comes back to, above). The guard is a time
        in <Mono>sessionStorage</Mono> under <Mono>maca_signin_renewal</Mono>: one automatic trip per tab every two
        minutes (<Mono>RENEWAL_GUARD_MS</Mono>). Within that time, or when <Mono>sessionStorage</Mono> can&apos;t be
        written, nothing goes by itself. Nor does it from a browser page with changes not saved:{' '}
        <Mono>leaveGuarded(window)</Mono> (<Mono>shared/signIn.js</Mono>) dispatches a synthetic, cancelable{' '}
        <Mono>beforeunload</Mono> and reports whether a listener cancelled it (the designers&apos; leave guards:{' '}
        <Mono>ReportBuilder</Mono>, <Mono>ReportPageEditor</Mono>, <Mono>PageBuilder</Mono>, <Mono>VoucherDesigner</Mono>,{' '}
        <Mono>Vouchers</Mono>, <Mono>KitchenDesigner</Mono>; and <Mono>useUnsavedWork()</Mono> in the menu editor, the
        rota and the role editor. The sidebar and the search read the same signal: Navigation, The leave guard), and then the error carries <Mono>held: true</Mono> and nothing goes, since the trip
        would leave the page. The browser never shows its own question for an event the page dispatched, so a{' '}
        <Mono>beforeunload</Mono> listener in the admin only cancels, with no other work. <Mono>onSignInNeeded(fn)</Mono>{' '}
        tells <Mono>TenantGate</Mono>, which shows Your sign-in needs renewing as a box over whatever it renders
        (<Mono>role=&quot;dialog&quot;</Mono>, <Mono>z-[200]</Mono>), never in its place, so the page stays mounted
        with what it holds: <strong>Sign in again</strong> (<Mono>{"renewSignIn(..., { force: true })"}</Mono>: the person
        asked, so the guard doesn&apos;t hold it, and a page with changes not saved meets its own leave warning) and
        Sign out, 48 px. With <Mono>held</Mono> the box says the page has changes not saved. Only when{' '}
        <Mono>{'GET /me'}</Mono> fails with a sign-in error and has no answer yet is there no page: the same box then
        stands alone; every other error of <Mono>{'GET /me'}</Mono> keeps Couldn&apos;t load your restaurants with
        Retry. The live-updates hooks (<Mono>useRealtimeBookings</Mono>, <Mono>useRealtimeOrders</Mono>) stop
        retrying their socket on a sign-in error instead of asking Auth0 every 5 s, and connect again on{' '}
        <Mono>onSignedInAgain</Mono>.
      </P>
      <P>
        Inside the Office app <Mono>loginWithRedirect</Mono> is the app&apos;s own sign-in (<Mono>auth.signIn()</Mono>,
        in the phone&apos;s browser), which never leaves the page, so the automatic trip goes whatever the page holds.
        When it resolves with the person, <Mono>renewSignIn</Mono> calls the <Mono>onSignedInAgain(fn)</Mono>{' '}
        watchers and reloads nothing (unless a different person signed in: <Mono>officeApp.jsx</Mono>{' '}
        <Mono>signInHere()</Mono> then reloads, so nothing of the first person&apos;s stays): <Mono>TenantGate</Mono> closes the box and refetches the active queries that
        failed (<Mono>{"refetchQueries({ type: 'active', predicate: q => q.state.status === 'error' })"}</Mono>), and
        the two socket hooks reconnect. A Save that met the sign-in failed with <Mono>SIGN_IN_WORDS</Mono> and is
        pressed again. The bridge carries an error&apos;s code: the app&apos;s <Mono>makeHandler()</Mono> answers{' '}
        <Mono>{"{ message, error }"}</Mono> for an error with a string <Mono>error</Mono>, and the page&apos;s side sets{' '}
        <Mono>error</Mono> on the <Mono>Error</Mono> it rejects with. <Mono>auth.token()</Mono> throws{' '}
        <Mono>login_required</Mono> only when the app&apos;s sign-in was dropped and <Mono>network_error</Mono> for no
        signal, so a network failure never starts a sign-in. Builds of the app before 13 Dec 2026 send the message
        only: their errors never sign in. The app&apos;s side is in Mobile app, Office app staying signed in.
      </P>
      <P>
        What ends a sign-in is Auth0&apos;s: the refresh token&apos;s inactivity or absolute lifetime, a revocation or a
        block in Auth0 (<Mono>invalid_grant</Mono>), or no refresh token at all (signed in before Allow Offline Access,{' '}
        <Mono>missing_refresh_token</Mono>). Taking someone off Team (<Mono>DELETE /team/:userId</Mono>) only sets{' '}
        <Mono>users.is_active</Mono> false and removes their Auth0 organisation membership (<Mono>removeUserFromOrg()</Mono>):
        sign-in is identity-only, so their refresh token keeps working, and the API stops letting them into that group
        (an <Mono>X-Tenant-Id</Mono> naming it is ignored, and <Mono>/me</Mono> no longer lists it). Signing out in one browser ends
        that browser&apos;s Auth0 session and cache, not another device&apos;s refresh token.
      </P>
    </section>
  )
}
