// src/pages/docs/deployment.jsx
// The Docs page's "Deployment" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'deployment'
export const label = 'Deployment'
export const order = 480

export function Section() {
  return (
    <section id="deployment" data-doc="">
      <H2>Deployment</H2>
      <H3>Hosts</H3>
      <DataTable
        head={['Host', 'Serves', 'Where']}
        rows={[
          ['office.macaroonie.com', 'The admin portal (admin/dist) plus the API paths', 'nginx: scripts/nginx-office-ops.sh'],
          ['ops.macaroonie.com', 'The same admin build; / goes to /mobile/, the SPA sends any non-/mobile route to /mobile (IS_OPS_HOST in lib/hosts.js), and the page links /ops.webmanifest (scope /) so Android installs it as its own app', 'nginx: scripts/nginx-office-ops.sh'],
          ['macaroonie.com (and www.)', 'The platform site: home with the register-interest form, the feature tour, the architecture, screenshots and the sandboxes (routes/platformSite.js, services/platformSite/, views/platform/; see Platform site). Its files at /site/ (nginx: scripts/ensure-nginx-site-assets.sh, run by the deploy). Other GETs 301 to the same path on office.; API paths (/api, /manage, /reservations, /widget-api, /ws, /webhooks, /uploads, /order-api) pass through; /sw.js is a service worker that removes itself so an admin installed on the apex stops showing', 'nginx: scripts/nginx-apex-landing.sh'],
          ['screens.macaroonie.com', 'The menu screens\' player (screen/, routes/screenSite.js), /screen-api and /ws', 'wildcard server block (nothing to set up)'],
          ['{slug}.macaroonie.com', 'Tenant sites (routes/siteRenderer.js). office, ops, pos and screens are in RESERVED_SUBDOMAINS', 'wildcard server block'],
          ['Custom domains (www.yourrestaurant.com)', 'Tenant sites, matched by tenant_site.custom_domain', 'nginx: the domain sync (scripts/custom-domains-sync.sh, systemd timer installed by the deploy) runs scripts/nginx-custom-domain.sh per verified domain (Website CMS → Custom domain lifecycle)'],
        ]}
      />
      <P>
        <Mono>services/platformHost.js</Mono> (<Mono>platformHostKind(host)</Mono>,{' '}
        <Mono>officeOrigin()</Mono>, <Mono>opsOrigin()</Mono>) is the API's one host check; the
        admin's is <Mono>lib/hosts.js</Mono> (<Mono>IS_OPS_HOST</Mono>, <Mono>IS_OFFICE_HOST</Mono>,{' '}
        <Mono>mobileHref()</Mono>, <Mono>standardHref()</Mono>), used by{' '}
        <Mono>MobileViewToggle</Mono> and <Mono>MobileSuggestModal</Mono> to switch host instead of
        route on office./ops. On any other host (localhost) both views stay in one origin.
        The platform page hook is global (<Mono>fastify-plugin</Mono>) and registered before every
        route plugin in <Mono>app.js</Mono>.
      </P>
      <H3>Moving to office / ops (one-off, in order)</H3>
      <ol className="list-decimal pl-5 space-y-1.5 text-sm mb-4">
        <li>DNS: the wildcard <Mono>*</Mono> record covers office and ops; without one, add A records for both.</li>
        <li><Mono>sudo DOMAIN=macaroonie.com bash scripts/nginx-office-ops.sh</Mono>: writes <Mono>sites-available/macaroonie-office</Mono> with HTTPS for both names (port 80 only answers ACME challenges and redirects). Certificate: <Mono>CERT_NAME</Mono> if given, else any certificate in <Mono>/etc/letsencrypt/live</Mono> covering both names (the <Mono>*.macaroonie.com</Mono> wildcard does), else <Mono>certbot certonly --webroot</Mono> on the existing certbot account (<Mono>CERTBOT_EMAIL</Mono> only if there is none). Certbot never edits the file. <Mono>DRY_RUN=1</Mono> prints the config.</li>
        <li>Auth0 (Applications → Macaroonie Admin → Settings): add office and ops to Allowed Callback URLs, Allowed Logout URLs and Allowed Web Origins; set Application Login URI to office.</li>
        <li>Check sign-in on office. and ops.</li>
        <li><Mono>sudo bash scripts/nginx-apex-landing.sh</Mono>: the apex <Mono>location /</Mono> and sw.js locations proxy to the API (backup kept; restored if <Mono>nginx -t</Mono> fails).</li>
      </ol>
      <P>
        Browser storage is per origin, so each person signs in once on the new address and their
        saved view settings (theme colour, timeline, last restaurant, shortcuts, launcher order) start
        from defaults once.
      </P>
      <P>
        If office returns the API's JSON 404 (<Mono>Route GET:/ not found</Mono>), the office block has no{' '}
        <Mono>listen 443</Mono> and the <Mono>*.macaroonie.com</Mono> tenant block is answering:{' '}
        <Mono>sudo nginx -T | grep -n "server_name\|listen"</Mono> shows it. If office redirects to itself,
        certbot's <Mono>if ($host = office…) {'{'} return 301 https://… {'}'}</Mono> sits in a block that now
        also serves 443. Both happened on the first run (Oct 2026, with <Mono>certbot --nginx</Mono>); running
        the current script again rewrites the file cleanly.
      </P>
      <H3>Register interest</H3>
      <P>
        <Mono>platform_interest</Mono> (migration 138): global, no RLS, like <Mono>backlog_items</Mono>.
        Written by <Mono>POST /api/platform-interest</Mono> (public, 5 per 10 minutes per IP,{' '}
        <Mono>consent: true</Mono> required, a filled <Mono>website</Mono> honeypot gets 204 and is not
        stored); read and changed by platform admins through <Mono>GET/PATCH/DELETE
        /api/platform/interest[/:id]</Mono> (status new | contacted | closed, notes). Admin UI:
        Platform page → Registered interest (<Mono>components/platform/InterestPanel.jsx</Mono>).
        With <Mono>INTEREST_NOTIFY_EMAIL</Mono> and <Mono>SENDGRID_API_KEY</Mono> set, each form is
        also emailed there (reply-to the sender).
      </P>
      <H3>Environment variables</H3>
      <DataTable
        head={['Variable', 'App', 'Description']}
        rows={[
          ['DATABASE_URL', 'API', 'postgres.js connection string (set by setup.sh)'],
          ['REDIS_URL', 'API', 'BullMQ + hold sweep. Update password to match Redis config.'],
          ['HOST', 'API', "Optional. The address the API listens on, beside PORT (default 3000). Unset or empty: 0.0.0.0, every interface, as on the server, where nginx reaches the API on 127.0.0.1:3000 and the firewall keeps 3000 closed, so the server's .env needs nothing. 127.0.0.1 (or localhost) answers this computer only: the simulator's launchers, the browser check harness (.claude/skills/macaroonie-browser-check/scripts/start.sh) and the Play Store pictures script (office-app/store-assets/android/make-assets.mjs) start their APIs, which take the test sign-in, that way. Only an IP address or localhost: anything else stops the API at start with HOST named."],
          ['AUTH0_DOMAIN', 'API', "The Auth0 tenant's own domain (obscurekitty.uk.auth0.com), also once a custom domain exists: the key set and the Management API are read there, and tokens issued on it are accepted. A leading https://, a closing slash or capitals are dropped when the API starts."],
          ['AUTH0_CUSTOM_DOMAIN', 'API', 'Optional. An Auth0 custom domain on the same tenant (e.g. auth.macaroonie.com): tokens issued on it are accepted too. Empty is unset. Never put a custom domain in AUTH0_DOMAIN.'],
          ['AUTH0_AUDIENCE', 'API', 'JWT audience identifier (the API Identifier in Auth0, https://api.macaroonie.com)'],
          ['STRIPE_SECRET_KEY', 'API', "Optional fallback for the platform's Stripe secret key (the Platform page's Payments tab wins). STRIPE_WEBHOOK_SECRET is gone (migration 220): the Connect webhook's secret is STRIPE_CONNECT_WEBHOOK_SECRET or the Payments tab."],
          ['VITE_AUTH0_DOMAIN', 'Admin', 'The Auth0 domain people sign in through (the tenant domain today; the custom domain once it exists). Read when the admin is built.'],
          ['VITE_AUTH0_CLIENT_ID', 'Admin', 'Auth0 SPA client ID'],
          ['VITE_AUTH0_AUDIENCE', 'Admin', 'JWT audience (same as API)'],
          ['INTEREST_NOTIFY_EMAIL', 'API', 'Optional. Receives an email for each register-interest form on the platform page.'],
        ]}
      />
      <H3>Running locally</H3>
      <Code>{`# Prerequisites: Postgres 16, Redis 7, Node 22

# Apply migrations in order (001 → 023)
psql $DATABASE_URL -f migrations/001_tenants_users.sql
psql $DATABASE_URL -f migrations/002_venues.sql
psql $DATABASE_URL -f migrations/003_schedules.sql
psql $DATABASE_URL -f migrations/004_booking_rules.sql
psql $DATABASE_URL -f migrations/005_bookings.sql
psql $DATABASE_URL -f migrations/006_functions.sql
psql $DATABASE_URL -f migrations/007_seed_example.sql
psql $DATABASE_URL -f migrations/008_table_combinations.sql
psql $DATABASE_URL -f migrations/009_unallocated.sql
psql $DATABASE_URL -f migrations/010_allocation_rules.sql
psql $DATABASE_URL -f migrations/011_doors_close_time.sql
psql $DATABASE_URL -f migrations/012_reconfirmed_status.sql
psql $DATABASE_URL -f migrations/013_doors_close_per_sitting.sql
psql $DATABASE_URL -f migrations/014_schedule_exceptions.sql
psql $DATABASE_URL -f migrations/015_fix_get_available_slots.sql
psql $DATABASE_URL -f migrations/016_noslot_noshow_cancelled.sql
psql $DATABASE_URL -f migrations/017_seated_checked_out.sql
psql $DATABASE_URL -f migrations/018_customers.sql
psql $DATABASE_URL -f migrations/019_customer_visit_count.sql
psql $DATABASE_URL -f migrations/020_slot_start_filter.sql
psql $DATABASE_URL -f migrations/021_enable_arrived_status.sql
psql $DATABASE_URL -f migrations/022_slot_inclusive_last_order.sql
psql $DATABASE_URL -f migrations/023_sitting_names.sql

# API
cd api && cp .env.example .env   # fill in values
npm install && npm run dev        # :3000 with --watch

# Admin portal (separate terminal)
cd admin && cp .env.example .env  # fill in VITE_ values
npm install && npm run dev        # :5173, proxies /api → :3000`}</Code>
      <H3>Production deploy</H3>
      <P>
        Deployment is automated via <strong>GitHub Actions</strong> on every push. To deploy: run{' '}
        <Mono>git push</Mono> from the local laptop — the Actions workflow builds the admin portal
        and the device apps and reloads the API automatically, one worker at a time, so the API keeps
        answering through a deploy (Restarts and memory, below). One deploy runs at a time: a second
        push waits for the first one&apos;s to end (the workflow&apos;s <Mono>concurrency</Mono> group).
        GitHub keeps only the newest one waiting and shows an older one as cancelled; every deploy takes
        the latest <Mono>main</Mono>, so nothing is left out.
      </P>
      <P>
        The server has no GitHub login of its own. For its one <Mono>git fetch</Mono> the workflow
        hands it the token GitHub makes for the job (<Mono>DEPLOY_READ_TOKEN</Mono>, from{' '}
        <Mono>github.token</Mono> with <Mono>permissions: contents: read</Mono>, passed by the SSH
        action&apos;s <Mono>envs</Mono>), as a header for github.com in git&apos;s environment
        (<Mono>GIT_CONFIG_COUNT</Mono>). It is unset straight after, so no install script sees it;
        it is in no file, address or git command line, and it stops working when the job ends. So
        the deploy works the same with a public and a private repository (since 25 Dec 2026). A new
        server is cloned by hand first: <Mono>setup.sh</Mono> clones without a login, which a
        private repository refuses.
      </P>
      <InfoBox type="tip">
        Migrations are <strong>applied automatically</strong> by the deploy workflow
        via <Mono>api/scripts/migrate.js</Mono>. The runner tracks applied files in a
        <Mono>schema_migrations</Mono> table and only applies new ones — each in its
        own transaction. A failing migration aborts the deploy before the API reloads, with the
        old office and till apps still in place.
      </InfoBox>
      <H3>Migration runner</H3>
      <P>
        <Mono>api/scripts/migrate.js</Mono> is idempotent. Flags:
      </P>
      <DataTable
        head={['Flag / env', 'Effect']}
        rows={[
          ['--list',                  'Print applied/pending status for every file. No writes.'],
          ['--baseline',              'Mark ALL existing migration files as applied without running any SQL. Use once on a server whose schema was built manually.'],
          ['--baseline-up-to NNN',    'Same, but only mark files up to and including NNN.'],
          ['AUTO_BASELINE_UP_TO=NNN', 'Env var. On first run only (schema_migrations empty) AND with a pre-existing "tenants" table, auto-baseline up to NNN. No-op on every subsequent run. The deploy workflow sets this to 024 as a safety net for existing Lightsail deployments.'],
        ]}
      />
      <H3>Building from empty (CI)</H3>
      <P>
        The live server&apos;s schema was built up one deploy at a time, so nothing showed that
        the migrations no longer ran on an empty database: 062 and 063 truncated the order sheet
        tables one statement at a time, and 090 truncated <Mono>fs_hold_checks</Mono> on its own.
        Postgres refuses to truncate a table that another table references (even an empty one)
        unless both are in the same statement or <Mono>CASCADE</Mono> is given; all three now use
        one <Mono>TRUNCATE ... CASCADE</Mono>. 001 made{' '}
        <Mono>pg_cron</Mono> a hard requirement, which most hosted and CI Postgres don&apos;t have:
        001 now creates the extension only if it can (a notice otherwise), and 006 schedules the
        hold sweep with <Mono>cron.schedule()</Mono> only when the extension is there. The app&apos;s
        own BullMQ hold sweep (<Mono>holdSweepQueue</Mono>) is the primary sweep either way.
      </P>
      <P>
        <Mono>.github/workflows/ci.yml</Mono> runs on every pull request, every Sunday at 06:41 UTC on main, and by hand (Run workflow on
        GitHub), not again after each merge (since 25 Dec 2026: a run is over an hour of
        GitHub&apos;s machines, and a pull request&apos;s run already tests the change merged with
        main). A newer push to a pull request stops the run on the one before it
        (<Mono>concurrency</Mono>, by the pull request&apos;s number). Job <Mono>scope</Mono> runs
        first (<Mono>scripts/testing/what-changed.mjs</Mono>): when only notes changed
        (<Mono>docs/</Mono>, <Mono>changes/</Mono>, Markdown at the top of the repo or in{' '}
        <Mono>.claude/</Mono>), <Mono>database</Mono> and <Mono>builds</Mono> are skipped and{' '}
        <Mono>api-tests</Mono> is one short job, the tests that read the notes. Otherwise:
        job <Mono>database</Mono> migrates an empty Postgres 16 (no pg_cron) from 001, runs the
        migrations a second time expecting "up to date", then starts the API against it with
        Redis and waits for <Mono>/api/health</Mono>; job <Mono>shared-tests</Mono> runs{' '}
        <Mono>node --test shared/test/*.test.mjs shared/pos/test/*.test.mjs</Mono>; job{' '}
        <Mono>api-tests</Mono> runs the API tests (below) as five parallel jobs (22 Nov 2026), each
        with its own Postgres, Redis and empty <Mono>macaroonie_test</Mono> database: parts 1 to 4
        of the test files, dealt out by the time they take
        (<Mono>scripts/testing/parts.mjs</Mono>, 25 Dec 2026) so the four end close together, and the cross-tenant
        sweep on its own; job <Mono>areas</Mono> runs <Mono>scripts/check-areas.mjs</Mono> (files
        no area in <Mono>areas.json</Mono> claims, imports from one area into another&apos;s private
        files that aren&apos;t in <Mono>areas-baseline.json</Mono>) and comments on the pull request
        which areas and shared files it changes; job <Mono>rules</Mono> (22 Dec 2026) runs{' '}
        <Mono>scripts/check-rules.mjs</Mono> on the change from where it left main, with the
        patterns of the Claude Code guard hook (<Mono>.claude/hooks/guard.mjs</Mono>): a new
        migration named <Mono>{'NNN_<area>_<slug>.sql'}</Mono> with a real area, numbered above the
        highest on main when it was added and holding no <Mono>BEGIN;</Mono> or{' '}
        <Mono>COMMIT;</Mono>; no change to or removal of an applied migration; no byte order mark
        or no-break space added to a file; no model id in a commit message or the pull
        request&apos;s title or text. The hook stops these in a Claude Code session; this check
        catches a commit made anywhere else; it runs on pull requests only. Separate from the deploy
        workflow; a failing check doesn&apos;t block a push to main on its own (set up a branch
        rule in GitHub for that), and a commit pushed straight to main is only checked by the
        weekly run or one started by hand.
      </P>
      <H3>Testing: the API tests (api/test)</H3>
      <P>
        <Mono>npm test</Mono> in <Mono>api/</Mono> runs <Mono>api/test/*.test.mjs</Mono> with
        Node&apos;s test runner, one file at a time, against the real app (<Mono>buildApp()</Mono>,{' '}
        <Mono>app.inject()</Mono>, no network port). They empty the database first, so they
        refuse a database whose name in <Mono>DATABASE_URL</Mono> does not start with{' '}
        <Mono>macaroonie_test</Mono>, and a role that is a superuser (one skips row-level
        security, so the tenant tests would prove nothing): <Mono>assertTestDatabase()</Mono> in{' '}
        <Mono>test/support/seed.mjs</Mono>, called by <Mono>resetAndSeed()</Mono> before it
        changes anything. Migrate it first (<Mono>node scripts/migrate.js</Mono>).{' '}
        <Mono>scripts/test-env.sh</Mono>, the browser check harness and the fake-clock runner
        also refuse a checkout deployed on the server (<Mono>scripts/refuse-deployed.sh</Mono>:
        the checkout is <Mono>/home/ubuntu/app</Mono> or the deploy&apos;s build folder <Mono>/home/ubuntu/app-next</Mono>, its <Mono>api/.env</Mono> sets{' '}
        <Mono>NODE_ENV=production</Mono>, or pm2 knows <Mono>macaroonie-api</Mono>). They need
        Redis like the API. <Mono>LOG_LEVEL=info npm test</Mono> shows the API&apos;s log (silent
        otherwise). A run takes about four minutes. Two runs on one computer (or a run beside a dev
        server) each need their own database, Redis and folders:{' '}
        <Mono>{'eval "$(scripts/test-env.sh <name>)"'}</Mono> makes and migrates{' '}
        <Mono>{'macaroonie_test_<name>'}</Mono> (owned by the non-superuser <Mono>maca_app</Mono>),
        and sets a Redis database, <Mono>QUEUE_PREFIX</Mono> and upload and private folders of the
        run&apos;s own. It uses the spec reporter, which ends with
        every failing test and its error, so the end of the CI job&apos;s log says what failed:
        the job also turns the Postgres service&apos;s log down to FATAL, because GitHub prints
        that log after the tests and the sweep makes thousands of expected errors.
      </P>
      <DataTable
        head={['File', 'What it is']}
        rows={[
          ['test/support/register.mjs + loader.mjs', 'Loaded with --import: every import of src/middleware/auth.js gets auth-stub.mjs instead.'],
          ['test/support/auth-stub.mjs', 'The real auth module with one change: requireAuth takes "Authorization: Bearer test:<auth0 sub>" plus X-Tenant-Id (no Auth0) and checks the person against users / platform_admins like the real one. Permissions, roles and modules are the real code.'],
          ['test/support/app.mjs', 'getApp(), as(sub, tenantId) (a client per person: get / post / put / patch / delete / request, with the internal-call header so tests aren\'t rate limited), ok() (throws with the API\'s message), closeApp().'],
          ['test/support/seed.mjs', 'resetAndSeed(): empties the tenants and the platform tables, makes the platform admin, then two tenants through POST /api/platform/tenants (Thai House = A, Other Co = B) with one person per role in A and an owner in B.'],
          ['test/support/fixtures.mjs', 'fillTenant(sub, tenantId, { mark, slug }): a tenant\'s data in every area, made through the API as its owner (venues, tables, schedule incl. overrides, exceptions and caps, bookings, holds, customers, menus with options, allergens and a release, rota and tips, cash-up days and wages, food safety, checklists, dashboards, purchasing, website, promotions, till, kitchen, screens, Pepper). Returns { ids, failed, writes }: writes is every write that worked (the sweep sends them again as the other tenant). The mark (MARK) goes in names and notes. It gathers the area files below and runs them by order; KINDS, the sweep\'s id kinds, is gathered from their kinds.'],
          ['test/support/fixtures/<area>.mjs', 'One file per area: order and fill(ctx), the area\'s steps; three also lateOrder and fillLate(ctx) for steps that must come after another area\'s (booking emails after purchasing, till test sales after printers, kitchen, kiosks and screens, the shell\'s push notices last); kinds, each named route parameter and the tables its ids come from. fixtures/parts.mjs: MONDAY and newContext(); ctx has V (the first venue), ids, made (rows a later area needs), step / post / put / patch / get.'],
          ['test/support/fake-claude.mjs', 'A stand-in Claude API: answers POST /v1/messages from a script, as a stream of server-sent events when asked; sets ANTHROPIC_BASE_URL.'],
          ['test/tenant-sweep.test.mjs', 'The cross-tenant sweep (below).'],
          ['test/ai-chat.test.mjs', 'Pepper\'s chat loop against the stand-in Claude: streamed turns, the JSON reply, busy chats, errors after the stream opened, withdrawn and refused messages, model routing.'],
          ['test/menu-order.test.mjs', 'A menu saved without positions keeps the order it was sent in (sections, dishes, options, groups, notes, the published copy too); dishes with equal positions come back by name.'],
        ]}
      />
      <H3>The API tests on a PC of our own</H3>
      <P>
        In <Mono>ci.yml</Mono> the job <Mono>api-tests</Mono>, about nine tenths of a
        check&apos;s machine time, runs on the self-hosted runner whose label is in the repository
        variable <Mono>CHECKS_RUNNER</Mono> (<Mono>checks-pc</Mono>). With no such variable, or
        while the repository is public, it runs on GitHub&apos;s machines. It has no secret and a
        read-only token; the deploy, which has the server&apos;s key, always runs on GitHub&apos;s.
        Several of these jobs share the PC, so Postgres and Redis take free ports and every file
        goes in the job&apos;s own <Mono>RUNNER_TEMP</Mono>.{' '}
        <Mono>scripts/checks-pc/setup.sh</Mono> prepares an Ubuntu 24.04 PC (<Mono>--check</Mono>{' '}
        only looks, <Mono>--remove</Mono> takes it off) and refuses while the repository is
        public. The steps, and what to do when the PC is off, are in{' '}
        <Mono>docs/CHECKS_PC.md</Mono>.
      </P>

      <H3>The cross-tenant sweep</H3>
      <P>
        Both tenants are filled with <Mono>fillTenant()</Mono> (B with its own mark, so A&apos;s
        mark <Mono>Zqx</Mono> appears only in A&apos;s data). Then, as B&apos;s owner:
      </P>
      <DataTable
        head={['Test', 'Fails when']}
        rows={[
          ['Every route that takes a parameter', 'Called with A\'s ids, and with B\'s own ids mixed in (B\'s venue with A\'s sitting): about 53,000 calls. A reply holds A\'s mark or an id of A\'s it wasn\'t sent; any of A\'s rows changes (an md5 per table over A\'s rows after each route); a 500. Ids come from every table with a tenant_id, one per table per tenant; named parameters (KINDS: venueId, sid, ..., from each fixture file\'s kinds) get ids from their tables, :id gets all of them.'],
          ['Every write A made, sent again', 'Each write in fixtures\' writes, as A sent it and with each of A\'s ids in the address swapped for B\'s id from the same table (valid bodies, so the route gets past its validation): A\'s rows change, a record of A\'s named in the address is accepted, a reply holds an id of A\'s it wasn\'t sent, or a 500. Accepted with A\'s ids in the body only is listed, and left to the last test.'],
          ['None of B\'s rows point at A\'s', 'Any row of B\'s, as text (jsonb included), holds an id of A\'s; or a link table without a tenant_id (table_combination_members) joins two tenants\' rows.'],
        ]}
      />
      <P>
        Public routes (widget, ordering, website, devices, webhooks, MCP) are left out: they are
        reached by an id or token by design. A deliberate exception is listed with its reason:{' '}
        <Mono>ALLOWED_CHANGES</Mono> (B upvoting A&apos;s feature request: one shared board) and{' '}
        <Mono>ALLOWED_REFERENCES</Mono> (that upvote&apos;s row). A new table is swept as soon as
        the fixtures make a row in it; a new route as soon as it is registered. When you add a
        table or a route that takes ids, add a step to its area&apos;s fixture file that makes a row
        (through the API) so its ids are tried, and a named id parameter to that file&apos;s{' '}
        <Mono>kinds</Mono>. Statuses 503 (no Auth0 or AI key on the test server) aren&apos;t
        failures.
      </P>
      <H3>Typical deployment flow</H3>
      <Code>{`# From the developer's laptop:
git push origin main
# The GitHub Actions workflow then:
#   1. SSH to Lightsail, git fetch, signed in with the job's own token
#   2. in /home/ubuntu/app-next, a second working copy (git worktree) that
#      nothing is served from: the new commit, admin/.env copied from
#      /home/ubuntu/app, npm install + build (admin, then the till app in
#      pos/). The live app stays as it is; a build that fails ends here
#   3. in /home/ubuntu/app ($APP): hard reset to the same commit,
#      npm install (api)
#   4. node scripts/migrate.js   (auto-baselines then applies pending)
#   5. the new dist and dist-demo folders swapped in by a rename (the old
#      ones wait in app-next as dist.old until the next deploy)
#   6. cd $APP && pm2 reload ecosystem.config.cjs, seconds after step 4
#      (a cluster reload by file name: one worker at a time, the old one
#      stopped once the new one is ready; the file's settings apply)
#   7. nginx patches (sudo): /manage and /site/ on the apex, SPA cache headers,
#      http2 on every https listen (ensure-nginx-http2.sh), big media
#      uploads (ensure-nginx-media-upload.sh), 5 minutes for Pepper's
#      chat (ensure-nginx-ai-timeout.sh), domain sync
#   8. health check on /api/health: tries every 2 s for up to 30 s,
#      then every API worker online (pm2 jlist read by
#      scripts/pm2-all-online.mjs), and only then pm2 save
#      (so a setting that stops the API is never saved for a reboot);
#      a failure ends the deploy with the last 30 lines of the API's log
#      and the end of ~/.pm2/pm2.log`}</Code>
      <InfoBox type="warn">
        The deploy's script runs over SSH with <Mono>script_stop</Mono> (appleboy/ssh-action): every
        line is trimmed and gets an exit-code check after it, unless it ends with a backslash. So no
        quoted string, <Mono>$( )</Mono>, heredoc or pipe may run on to the next line: the check
        would land inside it. What follows a failed command (an <Mono>else</Mono>, a function called after{' '}
        <Mono>||</Mono>) starts on the line that opens it, or the check reads the failure and ends the
        deploy there. A script longer than one line goes in a file under{' '}
        <Mono>scripts/</Mono> (as <Mono>pm2-all-online.mjs</Mono> does).{' '}
        <Mono>api/test/infra-deploy-script.test.mjs</Mono> reads every workflow that uses the action
        and fails on such a line, and runs <Mono>bash -n</Mono> on the script as the action sends it.
        The first deploy of 19 Dec 2026 failed this way after the reload, so <Mono>pm2 save</Mono>{' '}
        did not run.
      </InfoBox>
      <H3>Restarts and memory</H3>
      <P>
        The server is one Lightsail machine with 2 vCPU and 3,832 MB of memory, with a 2 GB swap file the deploy
        makes once (<Mono>scripts/ensure-swap.sh</Mono>, run with sudo before the builds, one run at a time: other swap is left alone,
        else <Mono>/swapfile</Mono> made or turned on, kept in <Mono>/etc/fstab</Mono> and{' '}
        <Mono>vm.swappiness = 10</Mono>, so it is used only under pressure; never fails the deploy;{' '}
        <Mono>setup.sh</Mono> runs it on a new server). PM2&apos;s{' '}
        <Mono>instances: &apos;max&apos;</Mono> runs the API as 2 workers. Every deploy log ends with{' '}
        <Mono>nproc</Mono>, <Mono>free -m</Mono>, <Mono>df -h /</Mono>, <Mono>uptime</Mono> and{' '}
        <Mono>pm2 ls</Mono>, read only, so the log says what the machine is. The settings are in{' '}
        <Mono>ecosystem.config.cjs</Mono> at the repo root (19 Dec 2026):
      </P>
      <DataTable
        head={['Setting', 'Value', 'Why']}
        rows={[
          ['interpreter_args', '--max-old-space-size=768 --import /home/ubuntu/app/api/src/preload.js', 'V8 heap limit 816 MB per worker instead of about 2 GB. Without it a busy worker let old space grow to about 330 MB before its first full collection and passed 512 MB on garbage alone; after a collection its heap is about 137 MB. Not lower: a request that needs more heap than the limit leaves is not reloaded but aborted by V8 (see below), and the largest spreadsheets the imports read need about 300 MB (GloriaFood, 16 MB) and 420 MB (the legacy H&S workbook, 25 MB) over that 137 MB; 320 failed both and 512 left 3 MB. PM2 hands the flag to the cluster worker as its execArgv (NODE_OPTIONS in env would not reach V8 in time).'],
          ['max_memory_restart', '1000M', 'A backstop above what the cap allows (the heap plus about 170 MB outside it): PM2 checks each worker every 30 s and replaces one over it the same way as a deploy (a reload, no gap). A worker uses about 230 to 250 MB at rest.'],
          ['script, cwd, env_file, logs, the --import', 'absolute', 'Built from the file\'s own folder (__dirname). PM2 forks a cluster worker from its daemon, whose folder is wherever the pm2 command that started it ran (/ at boot, from systemd\'s pm2 resurrect), and Node reads a relative --import against that: a relative one crash-looped every worker.'],
          ['wait_ready', 'true', 'A new worker counts as started only when it calls process.send(\'ready\') (server.js, once it listens and the socket server is attached).'],
          ['listen_timeout', '20000', 'How long PM2 waits for that. After it, the old worker is stopped whether or not the new one is ready, so a new worker that fails to start is caught by the health check, not by the reload.'],
          ['kill_timeout', '12000', 'The old worker gets SIGINT, then SIGKILL 12 s later. Its shutdown() ends inside 8 s.'],
        ]}
      />
      <P>
        A worker stops (<Mono>shutdown()</Mono> in <Mono>api/src/server.js</Mono>) in this order: for one second
        (<Mono>drainHttp()</Mono> in <Mono>app.js</Mono>, 23 Dec 2026) it only answers, every answer with{' '}
        <Mono>Connection: close</Mono>, so nginx lets go of the connections it keeps to it; closed at once, one could
        be picked for a request in the same instant, and a POST that met that came back as a 502 (11 of 11,130 in 6
        reloads behind nginx, none of 16,046 with it). Then every WebSocket is closed with code 1012 (Service restart; <Mono>closeWss()</Mono> in{' '}
        <Mono>src/config/ws.js</Mono>, which cuts one that doesn&apos;t answer after 1 s and refuses
        new ones), then the HTTP server finishes the requests it has, the background jobs finish theirs,
        and the database pools end. While it stops, the HTTP server still answers a request that comes
        on a connection it has open, with <Mono>Connection: close</Mono> (<Mono>return503OnClosing: false</Mono>
        in <Mono>app.js</Mono>; Fastify&apos;s default answered 503), and <Mono>closeHttp()</Mono> cuts the
        keep-alive wait to 250 ms, so an idle connection nginx holds is closed about a second after its
        last answer instead of holding the stop for the 72 s keep-alive. The whole stop is bounded at 8 s (exit code 1 if anything still hangs
        then). The till, kitchen screen, kiosk, menu screen player and the office&apos;s live pages
        reconnect 1 to 3 s after any close, to the other worker; the venue hub has no socket to the cloud.
        Before 19 Dec 2026 the deploy ran <Mono>pm2 restart</Mono>: each worker was killed 1.6 s after
        SIGINT, still waiting on its sockets, and the API refused connections for about 4 s.
      </P>
      <InfoBox type="warn">
        Reload by file name, never by app name. <Mono>pm2 reload ecosystem.config.cjs</Mono> merges the
        file&apos;s settings into the app before replacing its workers, so a change to the file reaches
        the server with the deploy that carries it; <Mono>pm2 save</Mono>, which keeps it for a reboot,
        runs only once the health check has passed and every worker is online. Every path in the file is
        absolute, since PM2 starts workers from its daemon&apos;s folder, not the app&apos;s.{' '}
        <Mono>pm2 reload macaroonie-api</Mono> (with or without <Mono>--update-env</Mono>) and{' '}
        <Mono>pm2 restart</Mono> keep the old values. The first deploy with these settings takes them on
        its reload; its old workers still run the old stop, so each is killed at 12 s (devices see one
        drop and reconnect) while the new workers answer, and that reload takes about 40 s.
      </InfoBox>
      <H3>When a worker runs out of memory</H3>
      <P>
        A request that needs more heap than the cap leaves is not a reload: V8 stops the worker at once
        and <Mono>shutdown()</Mono> never runs, so that worker&apos;s requests and sockets end with it and
        PM2 starts a new one. The signs: <Mono>logs/api-error.log</Mono> has{' '}
        <Mono>FATAL ERROR: ... Allocation failed - JavaScript heap out of memory</Mono> (after{' '}
        <Mono>Reached heap limit</Mono> or <Mono>Ineffective mark-compacts near heap limit</Mono>),{' '}
        <Mono>~/.pm2/pm2.log</Mono> says the worker exited by <Mono>SIGABRT</Mono>, and the restart count
        in <Mono>pm2 ls</Mono> goes up. Find the request in <Mono>logs/api-out.log</Mono> just before
        it (the same pid) and bound what that path holds at once (rows, a whole file read into memory);
        raise the cap only with a measured reason, keeping two workers and a report PDF (about 300 MB)
        inside the machine&apos;s memory. Kept report results are bounded by rows for the same
        reason (<Mono>src/reports/resultCache.js</Mono>).
      </P>
      <P>
        <Mono>scripts/ensure-nginx-http2.sh</Mono>: nginx 1.24 warns{' '}
        <Mono>protocol options redefined for 0.0.0.0:443</Mono> when server blocks on one address disagree about{' '}
        <Mono>http2</Mono> (certbot writes <Mono>listen 443 ssl;</Mono>, the custom domain script{' '}
        <Mono>listen 443 ssl http2;</Mono>). http2 belongs to the listening socket, so once one block on an
        address has it every name there is served over HTTP/2 already; the script adds <Mono>http2</Mono> to the
        other <Mono>listen ... ssl</Mono> lines on that address (in the files <Mono>sites-enabled</Mono> points at),
        runs <Mono>nginx -t</Mono> (restores every file and fails if it doesn&apos;t pass) and reloads. It never
        removes http2 and leaves addresses where no block has it alone.
      </P>
      <P>
        <Mono>scripts/ensure-nginx-ai-timeout.sh</Mono>: every admin server block proxies{' '}
        <Mono>/api/</Mono> with <Mono>proxy_read_timeout 60s</Mono>, and a Pepper turn (several
        model calls, a photo to read, a menu to build) replies only at the end, so a turn over a
        minute showed a 504 while the API carried on and saved the reply. Rather than raise the
        timeout for every route, the script puts{' '}
        <Mono>{'location ^~ /api/ai/ { ... }'}</Mono> in front of each{' '}
        <Mono>location /api/</Mono> block, with that block&apos;s proxy_pass and limit_req,{' '}
        <Mono>proxy_read_timeout</Mono> / <Mono>proxy_send_timeout 300s</Mono> and buffering off.{' '}
        <Mono>^~</Mono> makes the prefix final, so no regex location can take those paths. The
        chat loop stops starting new steps after 240 s to answer inside that. Same safety as the
        other scripts (idempotent, <Mono>nginx -t</Mono> or restore). It and{' '}
        <Mono>ensure-nginx-media-upload.sh</Mono> both insert before the same{' '}
        <Mono>location /api/</Mono> line, so each looks for its own block in the text since the
        previous <Mono>/api/</Mono> block (that server block&apos;s locations), not in a fixed
        number of characters, or the other&apos;s insert would hide it and it would add itself
        again on every deploy.
      </P>
      <H3>First-time baselining</H3>
      <P>
        On a server whose schema was built with hand-run <Mono>psql</Mono> before the
        runner existed, the auto-baseline env var handles this transparently — the first
        deploy populates <Mono>schema_migrations</Mono> with 001–024 and then applies 025
        onwards. You can also trigger this explicitly from the Actions UI:
      </P>
      <Code>{`# Option 1 — auto on next deploy (already wired in deploy.yml)
#   AUTO_BASELINE_UP_TO=024 is set by the workflow; nothing to do.

# Option 2 — manual (GitHub Actions UI)
#   Actions → "DB — baseline migration tracker" → Run workflow
#   up_to = 024 (default)

# Option 3 — via SSH
cd /home/ubuntu/app/api && set -a; source .env; set +a
node scripts/migrate.js --baseline-up-to 024`}</Code>
    </section>
  )
}
