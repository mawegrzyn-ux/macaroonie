# Macaroonie — Claude Code Context

> ⚠️ DEVELOPER ONLY — contains infra details, env var names, auth config.

**Multitenant restaurant platform for the F&B / QSR franchise sector.**

Each master-franchisee registers as a tenant (Auth0 org) and runs its venues from one admin
portal: table bookings and a website per tenant, online ordering, a till (POS) with kitchen
screens, self-order kiosks and menu screens, loyalty, cash reconciliation, staff rota, health
and safety, purchasing, reports, and Pepper (the staff AI assistant). Guests book through an
embeddable widget and browse the tenant's site at `{slug}.macaroonie.com`.

Owner: Obscure Kitty. Stack chosen for familiarity with existing plugin work (Node.js, PostgreSQL, React).

---

## ⚠️ Project status — pre-production

**Macaroonie is in active pre-prod development and testing.** No real customers, no real
booking traffic depend on it yet. Treat the codebase accordingly:

- **Backwards compatibility is NOT a concern.** Don't add fallback paths for legacy
  data shapes, deprecated field names, or schema-version-N rendering. Drop columns,
  rename without migrations, replace whole subsystems if cleaner. Simpler code beats
  defensive code at this stage.
- **Don't preserve "legacy fallback" rendering for old layouts** when shipping new
  ones — pick the new path and let it be the only path.
- **No need for feature flags or staged rollouts** for new features. Ship them on,
  iterate on the live deploy.
- **Migrations don't need data-preservation routines** beyond what naturally falls
  out of the SQL. Drop tables, drop columns, drop legacy enums when they stop being
  the source of truth.

This stops applying once we onboard the first real franchise. At that point flip
this note and revisit any places it's been quoted as justification.

---

## How these notes are organised

This file is the index and the rules that apply everywhere. It is loaded in full at the start
of every session and sent again with every step, so it stays small. Everything about one area
lives in that area's file, which is read only when a task touches the area.

| Read | For |
|---|---|
| `docs/claude/areas/<area>.md` | The area's key files and its mistakes to avoid. **Read the file for every area a task touches before changing code there.** |
| `docs/claude/history/<area>.md` | What shipped in the area and when (the old Completed items). Reference only. |
| `docs/claude/outstanding/<area>.md` | What isn't built, known limits and follow-ups, one file per area (`OUTSTANDING.md` is only the index). |
| `docs/claude/estimates/` | One small file for each piece of work: its estimate, made before it, against what the build took (`README.md` there). Add one for every piece you build. `docs/claude/estimates.md` is the record before 28 Dec 2026 and takes no more rows. |
| `areas.json` | Which files belong to which area; checked by `scripts/check-areas.mjs` (see Working in parallel). |
| `docs/*.md` | Design documents: `POS.md`, `REPORTS.md`, `CHAT_FIRST.md`, `PEPPER_FIRST.md`, `ORDERING_APP.md`, `ANDROID_HUB.md`, `SALES_IMPORT.md`, `CATALOGUE.md`, `PARALLEL_WORK.md`, `INVENTORY.md`, `VOUCHERS.md`, `WEBSITE_BUILDER.md`, `FORECAST.md`, `SIMULATOR.md`, `RESTAURANT_SCENE.md`, `TESTING.md`, `VENUE_ACCESS.md`, `PRACTICE_LOCATION.md`, `HOT_PATCH.md`, `FOOD_SAFETY_MANUALS.md` (a plan, with its research in `docs/manuals-research/`), `CUSTOMER_DISPLAY.md`, `WHATSAPP.md` (a plan, with its research in `docs/whatsapp-research/`), `PROCESS_FLOWS.md` (step 1 built, the rest a plan, with its research in `docs/process-flows-research/`), `SIGNAGE.md`, `TEXT_MESSAGES.md`, `OFFICE_UI.md` (how the office looks and reads: read it before drawing any office screen). |
| `docs/claude/backup/` | The whole CLAUDE.md as it was on 21 Nov 2026, before it was split. Never loaded; searches skip it (the root `.ignore`). |
| `.claude/skills/<name>/SKILL.md` | How-tos Claude Code loads when a task matches: `macaroonie-feature-step` (building a step end to end), `macaroonie-test-db`, `macaroonie-browser-check` (with the harness scripts), `macaroonie-ci-lessons` (before every push), `macaroonie-pr-merge`, `macaroonie-guest-design` (anything a guest sees: read it before drawing, reviewing or briefing it), `frontend-design` (the craft of a guest-facing design, and the words on any screen). They point to the notes, never copy them. |

The areas:

| Area file | Covers |
|---|---|
| `docs/claude/areas/core.md` | Multitenancy and RLS, Auth0 login and tenant selection, roles and module permissions (Access), team, platform admin, migrations, sealed secrets, environment variables, the dev tools (backlog, issue log, feature requests, changelog), the full repo structure |
| `docs/claude/areas/bookings.md` | Bookings, the timeline, schedule and slots, tables and combinations, booking rules, customers, the reservations widget, deposits, booking emails |
| `docs/claude/areas/emails.md` | Guest emails: the designer, the block model, rich text and its sanitiser, the MJML renderer, the look, the kinds registry (`shared/emails/`), sending (`sendEmail()`, providers, credentials), the email log and email monitoring |
| `docs/claude/areas/texts.md` | Text messages to guests: the group's texting account, sending, limits and the log, the booking texts and the guest's Confirm; next, phone orders paid by a texted link (`docs/TEXT_MESSAGES.md`) |
| `docs/claude/areas/website.md` | The website builder and page builder blocks, Eta templates, publish and staging, custom domains, brand and theme, the theme maker, the media library, reviews, SEO |
| `docs/claude/areas/menus.md` | Menus and publishing (releases), option groups, allergens and dietary tags, the print designer, tax rates, combos (meal deals), menu times, translations, the Deliveroo file |
| `docs/claude/areas/ordering.md` | Online ordering (collection), promotions, payment gateways, Stripe Connect |
| `docs/claude/areas/till.md` | Checks, events and the sequencer, PINs, till layouts, charges, discounts, order flows, the order prompt, order types and revenue streams, card machines, device addresses, the installer app, Store tech, test till sales |
| `docs/claude/areas/kitchen.md` | Kitchen screens (KDS), kitchen flows and their boxes (Splitter, Sleeper, Setter, printers), ticket colours, the packing check, the live view, the test bench |
| `docs/claude/areas/kiosk.md` | The kiosk app, kiosk designs and the designer, shared previews, kiosk analytics and journeys, the order done screen and receipts |
| `docs/claude/areas/display.md` | Customer displays: the device that faces the guest, alone or linked to a till or kiosk, its designs and designer, the live order, email addresses, signatures and answers guests enter, the till's Ask the customer (`docs/CUSTOMER_DISPLAY.md`) |
| `docs/claude/areas/screens.md` | Digital signage (menu screens before 30 Dec 2026): the screens, messages on them, the board designer, playlists, walls, the player, order ready boards (`docs/SIGNAGE.md`) |
| `docs/claude/areas/hub.md` | The venue hub and hub first, printers and print jobs, receipt and ticket designs, the Android app |
| `docs/claude/areas/loyalty.md` | The loyalty programme, rewards, stamp cards, members, the loyalty web app and card block, wallet cards |
| `docs/claude/areas/vouchers.md` | Gift vouchers, money and item, digital and printed: designs and the card designer, the voucher record and its history, print files and card batches, voucher emails and pages, holds for the till, kiosk and online checkout, website sales and blocks, the vouchers settings (`docs/VOUCHERS.md`) |
| `docs/claude/areas/cash.md` | Cash Recon days and weeks, wages, expenses, the cash dashboard widgets, Loyverse and GloriaFood |
| `docs/claude/areas/rota.md` | Staff, roles, the rota, pay, tip pots and tips |
| `docs/claude/areas/hs.md` | Food safety logs, checklists, the H&S action log, H&S settings, H&S test data |
| `docs/claude/areas/dashboards.md` | The dashboards engine and its widgets, the Overview tiles |
| `docs/claude/areas/purchasing.md` | Inventory, suppliers and prices, order lists, restaurant and purchase orders, receiving, invoices |
| `docs/claude/areas/recipes.md` | Recipes and prep recipes, the cost engine (`shared/costing.js`), item units and yield as costs read them, the Recipes page, the recipes and costing modules (`docs/INVENTORY.md`) |
| `docs/claude/areas/stock.md` | Stock on hand and the ledger (`shared/stock.js`, `loadStockMoves()`), storage areas, stocktakes (full and key-item counts, drafts, approval, blind counts), adjustments, the Stock page and the phone's count page, the stock module; waste and transfers next (`docs/INVENTORY.md` phases 4 to 6) |
| `docs/claude/areas/pepper.md` | The staff AI assistant, its tools and chat loop, the MCP connectors, the AI readers (menus, invoices, receipts), new locations with Pepper and the venue wizard |
| `docs/claude/areas/reports.md` | The report definition, catalogue, engine, builder, drill-downs, charts, print, files, schedules, data links, the smart builder and Pepper report tools |
| `docs/claude/areas/forecast.md` | The sales forecast: sales by channel (the one reader `salesByChannel()`, `shared/channelSales.js`, `GET /api/forecast/sales`, the calendar's parts); from wave 2 the Forecast page, Pepper's proposal and accuracy (`docs/FORECAST.md`) |
| `docs/claude/areas/local-info.md` | Weather, traffic, events and incidents around each venue: captures, flags and learning, merging, bulk delete |
| `docs/claude/areas/shell.md` | AppShell (the rail, the bar, the office's one venue), the navigation designer and menu search, the launcher, Settings, the phone app (/mobile, ops.), Today, platform hosts, shared UI parts, the in-app Help and Docs pages |
| `docs/claude/areas/infra.md` | Deployment and CI, nginx and certificates, WebSockets and Redis, uploads and storage, the API tests and browser checks |
| `docs/claude/areas/sim.md` | The restaurant simulator in `sim/`: a black box that runs a venue against a local API through the doors real guests, devices and staff use, then reconciles what Macaroonie reports with its own record (`docs/SIMULATOR.md`) |
| `docs/claude/areas/scene.md` | The live restaurant (`/live-restaurant`, it watches; in a practice group its devices can be switched on and used): a venue in 3D seen from above (`shared/scene/`, `admin/src/components/scene/`) with its real menu boards and kitchen screens in it and a guest per counter order, the floor plan saved for the venue and each device's place on it (`docs/RESTAURANT_SCENE.md`) |
| `docs/claude/areas/work.md` | How we work (`/how-we-work`): the group's stations and the steps of each recipe or of a process of its own, on the page and by Pepper, the rules in `shared/work/`; charts, publishing, prep lists and the kitchen's cards to come (`docs/PROCESS_FLOWS.md`) |
| `docs/claude/areas/testing.md` | The test platform: the Testing page for platform admins, every test run and deploy recorded from GitHub, results, trends and the weekly email, and the Tests list of every test and check with its registry and lister (`docs/TESTING.md`) |
| `docs/claude/areas/general.md` | React, JSX, CSS, Tailwind and SQL mistakes that are not about one area |

To find the notes on a function, table, route or page, search `docs/claude/areas` for its name.
The entries were sorted into areas by keyword on 21 Nov 2026, so one may sit in a neighbouring
area's file: search before deciding there is no note, and move a misfiled entry when you find one.

---

## SOS Checklist

When a new session begins:

**1. Orient:**
- This file is loaded automatically.
- Read docs/claude/handoff.md: the owner's standing instructions, what is held and what waits on them, left by the last session (committed to `main` after each merged wave, pr-merge skill step 7).
- If the conversation has a compacted summary, verify its claims against the actual codebase before referencing past items as "pending".

**2. Verify codebase state:**
- `git log --oneline -5` — what changed since last session?
- `git status` — pick up uncommitted WIP.
- `git branch -a` — confirm you're on the right branch.
- If the user mentions earlier work, grep to confirm it exists before assuming it's still pending.

**3. Read the notes for the task:**
- The area file for every area the task touches (table above).
- `docs/claude/outstanding/<area>.md` when the task is a follow-up or something listed as not built.

**4. Establish session context:**
- Ask the user what they want to work on; don't assume.
- For a multi-step task, create a TodoWrite immediately.
- Note today's date for changelog entries.

**Critical rule:** Never reference backlog items, bugs, or features from a session summary as "pending" without verifying. Session summaries go stale. Always grep / check live code.

---

## EOS Protocol

When the user signals end of session ("wrap up", "eos", "that's all", or naturally winds down):

**1. Update all docs** affected by this session:
- The area file (`docs/claude/areas/<area>.md`) — new key files, new mistakes to avoid (append-only).
- The history file (`docs/claude/history/<area>.md`) — one short entry per shipped feature: what shipped, the migration number, the date, where the code is. A few lines, no test tallies.
- `docs/claude/outstanding/<area>.md` — limits, follow-ups, anything left unfinished (a new item takes the next number after the highest in any file there).
- This file — only when a rule that applies everywhere changes, or an area is added.
- In-app Help — **always** add/update the operator-facing section (`admin/src/pages/help/<id>.jsx`, one file per section; a new section is a new file whose `order` slots it in) for any new or changed feature. This is the most user-visible doc and must never lag behind shipped code.
- In-app Docs — **always** add/update the technical section (`admin/src/pages/docs/<id>.jsx`) for any new API routes, DB tables, services, or architectural changes.
- `docs/claude/estimates/YYYY-MM-DD-<area>-<slug>.md` — a file for each piece built: the estimate made before it, when it started and was built, model and effort, and what was slower or quicker than thought. Never the merge time or the size: GitHub has them.
- The changelog — add a file `changes/YYYY-MM-DD-<area>-<slug>.md` for shipped features (`changes/README.md`; `CHANGE.md` is the history before 22 Nov 2026).

**2. Impact analysis:**
- Files modified / created this session.
- Existing features that may be affected by changes.
- Cross-cutting concerns flagged (e.g. RLS implications, template include paths, CSS variable additions).

**3. Risk + gap assessment:**
- Untested edge cases.
- Incomplete bits left behind (mark them clearly in `docs/claude/outstanding/<area>.md`).
- Recommended next actions for the user.

**4. Hand off for commit.** The **user commits and pushes via GitHub Desktop**. Claude must NOT print `git add` / `git commit` / `git push` command blocks for the user to run — they don't use the CLI for this. The GitHub Actions workflow on the server auto-deploys on push. After making code changes, just say "ready to commit" with a short list of files changed and a suggested commit-message subject line — let the user drive the rest in GitHub Desktop. Same goes for any time you'd otherwise tell them to "push from your laptop" — drop that phrase, the user knows their own workflow.

---

## Standard Design Rules

App-wide defaults — assume these on every new screen unless documented otherwise.

1. **Touch-first.** Admin portal targets tablet-sized touch screens at host stands. Minimum 48×48 px touch targets. `touch-manipulation` on every interactive element.
2. **No hover-only affordances.** Every interactive element must be discoverable and usable by tap alone.
3. **Drag-drop is the default for any orderable list.** If it has a `sort_order` column, the UI must support drag-reorder. Always-visible grip handles; `@dnd-kit` with both PointerSensor and TouchSensor.
4. **No native browser popups** (`window.confirm` / `prompt` / `alert`). Use inline confirmation patterns (double-confirm, typed-confirmation for destructive ops).
5. **Every save is explicit.** Each section has its own Save button — no auto-save, no global form state. Changes are only persisted when the user clicks Save.
6. **Destructive operations require double confirmation.** Delete, anonymise, and data-clearing actions show an inline "Are you sure?" before executing.
7. **No emojis in committed code or files** unless explicitly requested by the user.
8. **Mobile-responsive from 1015 px wide.** The menu rail and the page must remain usable at that width without horizontal scroll.
9. **All modals scrollable.** Use `max-h-[85vh] overflow-y-auto` on modal content areas so content does not clip on smaller tablet screens.
10. **Date as a styled button with invisible `<input type="date">` overlay.** Tapping opens the OS date picker on mobile. No custom calendar components.
11. **`type="tel"` / `inputMode="tel"` on phone inputs.** Triggers numeric keypad on tablets without custom code.
12. **The office looks as `docs/OFFICE_UI.md` says (Counter).** Its look is on under `:root[data-office]` (`admin/src/index.css`), so write the plain classes and let it draw them: `bg-page` for the page, a bordered `bg-background` block whose first row is `section-head` for a group of things (it becomes a tile with a bold heading, no coloured band), never `border-b bg-muted/40`. Draw controls with the kit (`@/components/kit`: `Btn`, `Field`, `Segmented`, `Modal`, `SaveRow`...); CI's `scripts/check-kit.mjs` refuses new hand-drawn ones. One filled (`bg-primary`) button a screen; a selected tab or link is not drawn like it. Late, due and done are the red, amber and green families, always with the word. No type under 13 px. The phone app keeps the old look (grey page, white cards, accent card headers).

---

## Repo structure

`api/` (Fastify API), `admin/` (React admin portal, the phone app, the installer app), `migrations/`,
`shared/` (the one implementation of each shared rule), `pos/` (till, kitchen screen, kiosk),
`screen/` (menu screen player), `hub/` (venue hub), `android-app/`, `office-app/`, `remote/`,
`sim/` (the simulator), `docs/`, `scripts/`. The full listing, and the tech stack, are in
`docs/claude/areas/core.md`.

---

## Where the core lives

- `api/src/config/db.js`: `withTenant()`, `tenantSql()`, system mode (`systemSql`, `withSystem()`), the report builder's pool. Touch this carefully.
- `api/src/config/env.js`: Zod-validated env. The API won't start with a missing var.
- `api/src/app.js`: plugins, the error handler (set before the routes), the host sites, and loading every area's routes from `api/src/areas/<area>.js`. Background jobs: one file each in `api/src/jobs/`, started from `loadJobs()`.
- `api/src/middleware/auth.js`: JWT validation, tenant resolution per request, `requirePermission()` and the other guards.
- `api/src/middleware/error.js`: the global error handler (PG error codes mapped to HTTP codes).
- `api/src/middleware/venue.js`: `requireOwnVenue()`, `refuseOtherTenantsVenues`.
- `api/src/config/modules.js`: the module registry and permission levels, the single source of truth for both.
- `api/scripts/migrate.js`: the migration runner (`schema_migrations`).
- `admin/src/main.jsx`: the providers, the sign-in gate and the shells; each area's routes are in `admin/src/routes/<area>.jsx`, the menu records in `shared/nav/<area>.js`. `admin/src/components/layout/AppShell.jsx`: the office shell. `admin/src/components/mobile/MobileShell.jsx`: the phone app's shell.
- `admin/src/lib/api.js`: `useApi()`, which every API call goes through (it adds the Auth0 token and `X-Tenant-Id`). `admin/src/hooks/usePermission.js`: `usePermission(module)`.
- `admin/src/pages/Help.jsx` and `admin/src/pages/Docs.jsx`: the in-app operator guide and technical documentation, gathered from one file per section in `pages/help/` and `pages/docs/`.

---

## Multitenancy: the most important thing to understand

Every tenant table has a `tenant_id uuid` column, row-level security enabled **and forced**
(migration 176: the app's role owns the tables, and an owner isn't held to RLS unless it is forced),
and one policy:
`USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on')`

Tenant data is read and written inside `withTenant(req.tenantId, tx => ...)`, which sets
`app.tenant_id` for its transaction. A query on the bare `sql` pool sees no tenant rows, silently.
System mode (`systemSql`, `withSystem()`, connections that start with `app.bypass_rls = 'on'`) is
only for work that crosses tenants on purpose. Every query still filters `tenant_id` itself (RLS is
the backstop; system mode has none). Superusers skip RLS even when forced: production's
`macaroonie_user` isn't one, and tests must not run as one. The code example and pooling notes are
in `docs/claude/areas/core.md` (Background).

---

## Sign-in

Login is identity-only. The tenant is resolved per request from the `X-Tenant-Id` header (sent by
`useApi()`), and `req.tenantId` and `req.user.role` are set on every request. Roles:
`owner` > `admin` > `operator` > `viewer`. The flow, and the Auth0 "Types of Users = Business
Users" setting it depends on, are in `docs/claude/areas/core.md` (Background, Sign-in flow).

---

## Rules that apply everywhere

The detail and the reasons are in the area files. These are the ones that bite in every area.

**Tenant data and permissions**

1. Every query on tenant data goes through `withTenant(req.tenantId, tx => ...)` and still filters `tenant_id` itself. RLS is forced: on the bare `sql` pool a tenant table returns no rows, silently.
2. System mode (`systemSql`, `withSystem()`) is only for work that finds its tenant itself: a lookup by slug, token, device or webhook, background jobs, the platform pages. Filter by what was found. Anything outside the API that reads tenant tables (server scripts with psql, one-off node scripts) must use system mode too.
3. A new table with a `tenant_id` enables and forces RLS in its own migration, with the policy shown under Multitenancy, and says what someone limited to certain venues gets of it: `SELECT venue_policy('<table>', '<class>')` and its line in `api/src/config/venueTables.js` (`docs/VENUE_ACCESS.md`). One that holds a venue's rows calls `practice_policy('<table>')` too, or a practice location's rows are in real figures (`docs/PRACTICE_LOCATION.md`).
4. Check that every id arriving in a URL, query or body is the caller's tenant's, not only the row being changed. Venue ids are covered by `requireOwnVenue()` and `refuseOtherTenantsVenues`; every other kind needs the route's own check.
5. Routes use module permissions: reads `requirePermission(module, 'view')`, changes `'manage'`, everyday work `'use'` on the modules that offer it. `requireRole()` only as an extra on top of that. Rank levels with `permissionAtLeast()`, never list them (`level === 'view' || level === 'manage'` hides things from Use). Every signed-in route also has an answer for someone limited to certain venues, in `api/src/venueAccess/<area>.js`: without one it refuses them, and the venue sweep fails.
6. An admin screen that changes data checks `usePermission(module)` (`canView`, `canUse`, `canManage`) and shows `ReadOnlyNotice` for View. The API's gate is the real check.
7. Fastify preHandler guards are `async function`s. A sync guard in a preHandler array hangs the request with no error.

**Database**

8. One numbered file per change in `migrations/` (check the highest number first). No `BEGIN` / `COMMIT` in the file: the runner wraps it. Seeds are idempotent. It must build on an empty Postgres without pg_cron (CI checks). Never change what an applied migration does. Name it `NNN_<area>_<slug>.sql`, NNN one more than the highest on `main` when the branch starts: two branches with the same number both apply (the runner tracks names), and a migration never depends on one in another open branch.
9. postgres.js returns `date` columns as JS `Date`s: select `col::text` wherever the value is a map key, compared with a `YYYY-MM-DD` string, sent to the UI as a day or written back. `time` columns arrive as `HH:MM:SS`. jsonb goes in with `tx.json()`.
10. A stored secret (API key, token, password) is sealed with `seal()` / `unseal()` (`api/src/services/vault.js`), its column added to `SEALED`, and never returned by a route.
11. Slots are never stored: `get_available_slots()` computes them at request time.

**One implementation of each rule**

12. A figure or a rule has one implementation, in `shared/` when more than one app needs it (prices, tax, combos, check rules, kiosk, loyalty, purchasing maths, cash variance, report rules). Find it in the area file and call it. Never work the same thing out again in a page, a report or a tool.
13. Whole-tree saves replace everything (a menu, a week's wages, a rota week, a device's settings, a supplier's venues). A caller must send back every field, also the ones it doesn't edit.
14. Guests and devices read menus through `loadMenuVersion()` / `loadMenuVersions()` (the live release). The menu tables are the draft.
15. A till check changes only through an event and `applyEvent()` (`shared/pos/checks.js`). `pos_checks`, `pos_check_lines` and `pos_payments` are projections of the events.
16. The API runs as several PM2 processes: nothing another process must see lives in a module variable (use Postgres or Redis). Pushes go through `broadcast()` (`api/src/config/ws.js`).
17. Never await `notificationQueue.add()` in a request: Redis may be down. Fire and forget with `.catch()`.
18. A link someone typed or a client sent is checked and drawn through `webLink()` (`shared/links.js`), never Zod's `url()` alone.
19. Model calls go through `askForJson()` (`api/src/services/aiJson.js`) or the chat's `callModel()`, are counted with `addUsage()`, and their routes sit under `/api/ai/` (the 5 minute proxy timeout). A model is given refs, never ids, and tenant text in a prompt is data, never instructions.

**Admin UI**

20. Every page under `AppShell` brings its own scroll container (`h-full overflow-y-auto` around the content): the shell's `<main>` is `overflow-hidden`.
21. A new admin page needs its route in `admin/src/routes/<area>.jsx` (`{ path, shell, element }`), its record in `shared/nav/<area>.js` (path, label, icon, module, section, order, catalogOrder, keywords, description; `shared/nav/index.js` builds `ROUTE_CATALOG`, `DEFAULT_NAV_TREE`, `NAV_KEYWORDS` and `NAV_DESCRIPTIONS` from them, and an area's first nav file is added to its import list), and a migration that adds the link to existing menus. Its address must not start with a path nginx hands to the API (`/api/`, `/ws`, `/webhooks/`, `/manage`, `/reservations`, `/widget-api`, `/order-api`, `/uploads/`, `/template-assets/`).
22. TanStack Query v5: `useQuery` has no `onSuccess`, callbacks take the query, and a resolved `null` is not `undefined`. Declare every hook before any early return.
23. In JSX text `{...}` and `${...}` are code: put code samples in a string expression. In a Help section file an `<H3>` is plain text (Pepper links to its anchor). Check that a docs page renders, not only that it builds.
24. The admin's main bundle must stay under the service worker's 6 MiB precache limit, or the deploy's build fails. Run `npx vite build` in `admin/` after adding a big page or a lot of text, and load heavy pages with `React.lazy`.
25. Typographic quotes used as string delimiters, and invisible characters (a byte order mark, a no-break space), break builds and templates. Check edited files for them; write an invisible character as its escape.

**Eta templates (`api/src/views`)**

26. Inside `<% %>`: block comments only, no regex literals that hold quote characters, no template literals, no variable named `layout` or `include`, and a `.filter().join()` chain goes in a `const` first. A value that already holds CSS quotes is written with `<%~ %>`.

**Tests**

27. `npm test` in `api/` empties the database it runs against: `DATABASE_URL` must name a database whose name starts with `macaroonie_test`, used by a role that is not a superuser (`resetAndSeed()` refuses anything else), and migrated first (`node scripts/migrate.js`). On a computer other runs share, use one of your own: `eval "$(scripts/test-env.sh <name>)"` makes and migrates `macaroonie_test_<name>` and sets its own Redis database, queue prefix and folders. It, the browser harness and the fake-clock runner refuse a deployed checkout (`docs/claude/areas/infra.md`).
28. A new table, or a route that takes ids, gets a row made through the API in its area's `api/test/support/fixtures/<area>.mjs` (`fill(ctx)`, run by `order`; rows a later area needs go in `ctx.made`), so the cross-tenant sweep covers it. A named id parameter whose ids come from one table goes in that file's `kinds`. A new page, Pepper tool, form or route that changes something gets its line in `shared/pepperGaps/<area>.js` (what Pepper can and can't do with it), or `pepper-gaps-cover.test.mjs` fails.

---

**Working in parallel** (`docs/PARALLEL_WORK.md`)

29. One area per task: read its notes, change files in its paths (`areas.json`), and add its Help, Docs, changelog, notes and outstanding entries in the area's own files. Lists that every area used to edit are gathered from per-area files (Help and Docs sections, routes, menu records, route registration, jobs, Pepper's tools, report subjects and decisions, test fixtures, the object registry `shared/registry/<area>.js`, plain forms `api/src/forms/<area>.js`): add to your area's file, never to a central list.
30. A branch per task from the latest `main`; merge `main` in before opening the pull request. A change to a shared file (`shared/` rules another area owns, `api/src/config/`, `api/src/app.js`, `admin/src/main.jsx`, `CLAUDE.md`, `areas.json`) is named in the pull request's title, and a change another area needs goes first as its own small pull request.
31. An import into another area's private files fails CI (`node scripts/check-areas.mjs imports`): call a file the area lists as `public` in `areas.json`, or move the code to `shared/`. A new file in a folder no area claims is listed by `node scripts/check-areas.mjs`: add it to its area. A gathered list (`tools/index.js`, `catalogue/index.js`, `starters/index.js`, `jobs/queues.js`, `app.js`) is never imported back from the files it gathers; a new area file is added to the folder's `files.js` where there is one. Never gather a folder with a top-level await in a module others import: two of them deadlock silently.

**Fix rounds**

32. One fix round is the aim and two the limit for one piece of work, counting review rounds and CI rounds together. If a check or a finding still fails after the second, stop: no third round. Record what is left in `docs/claude/outstanding/<area>.md` and tell the owner what failed, what the two rounds tried, and the options. A third round only on the owner's say-so.

**What guests see**

33. **Anything a guest sees starts from the group's Brand & theme**: its colours, fonts and logo are on a new design before anyone touches it, and a colour or font of ours only stands in for what the group hasn't set. A new kind of guest screen counts from its first day, a screen on a till or kiosk included. Read the skill `macaroonie-guest-design` first, and name it in the brief when another session builds it. CI checks it: `scripts/check-brand.mjs` (fixed colours in a file may fall, never rise) and `shared/test/guest-brand.test.mjs` (a new design must differ for two brands).

## Environment variables

Both `.env.example` files document every var. The API refuses to start when a required one is missing (Zod validation in `api/src/config/env.js`). The list with notes is in `docs/claude/areas/core.md`. Docs hold names and where a value lives, never the value.

---

## Deployment

**Deployment is automatic on push to `main`** (`.github/workflows/deploy.yml`), migrations included; a failed migration aborts the deploy before the API restarts. **Never suggest running `deploy.sh` manually**: it is a server fallback only. When something live is broken now: `docs/HOT_PATCH.md`. Pull requests are checked by `.github/workflows/ci.yml` and deploy nothing. The server is one Lightsail Ubuntu machine (nginx, PM2 cluster, Postgres, Redis); detail in `docs/claude/areas/infra.md`.

---

## Running locally and tests

Prerequisites: Postgres 16, Redis 7, Node 22. The commands to run the API and the admin locally are in `docs/claude/areas/infra.md` (Running locally).

- `npm test` in `api/` (rule 27; CI runs it as the `api-tests` job).
- `node --test shared/test/*.test.mjs shared/pos/test/*.test.mjs` from the repo root.
- `node --test hub/test/*.test.mjs` for the venue hub, `npm test` in `android-app/` and `office-app/` for the two phone apps' rules.
- `npx vite build` in `admin/` (and in `pos/` for the device apps) before shipping UI changes.

---

## Doc maintenance

- **Keep this file under about 40 KB.** It is loaded in full every session and sent again with every step. Anything about one area goes in that area's file.
- **Area files** hold key files, then mistakes to avoid. Mistakes are append-only: never delete an entry, only correct one that turns out to be wrong.
- **History entries stay short**: what shipped, the migration number, the date, where the code is. No test tallies and no account of how a bug was found.
- **A new area** gets `docs/claude/areas/<slug>.md`, `docs/claude/history/<slug>.md` and a row in the table above.
- **Split an area file that passes about 120 KB** (`till.md` and `reports.md` are the nearest).
- Don't duplicate what the code already says (table schemas, route lists). Reference it.
- No credentials, tokens or secret values: only their names and where they live.
- No time-sensitive status in this file: that is what `docs/claude/outstanding/` is for.
- Never write an at-sign path import in this file: Claude Code would load the named file into every session.
- Companion files: `changes/` (the changelog, one file per change; `CHANGE.md` before 22 Nov 2026) and `docs/<MODULE>.md` (design deep dives).
