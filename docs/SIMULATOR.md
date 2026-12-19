# Restaurant simulator (design)

**Status: design v3, 16 Dec 2026, after its attack round (section 9.10). S1 is built, reviewed, fixed
(section 8) and merged (PR #618). v3 (section 9) answers the owner's next ask, a chain of 50 venues on a
busy Friday: S2 (a chain, a Friday clock, several API processes), S3a (online and kiosk orders, the
50-venue Friday), S4 (load, local), after P0 (built the same day, section 2); a CI job only if the owner wants it (an addition, 9.6).
S2 is built (16 Dec 2026, in two parts; where it found this document wrong, the text below is corrected and
says so). S3a is built (16 Dec 2026, in two parts: online orders, section 9.12; the kiosk, the Friday
templates and the 50-venue Friday, section 9.13), reviewed and fixed in one round (section 9.14). S4 is
built (16 Dec 2026, in three parts: section 9.15, section 9.16, and the calibration with the load scenario,
section 9.17, which says where the stack bent). The CI job is built (18 Dec 2026, 9.6's As built): the unit tests on every pull request, the small scenarios nightly on main and by hand, never on pull requests.** v1 and v2 were written from two read-only maps of the code
(the device and till side; guests, bookings and set-up), v3 from three more (the simulator for a chain;
the clock, with experiments; the online and kiosk doors). What each wave did goes in
`docs/claude/history/sim.md`, what is left in `docs/claude/outstanding/sim.md` (S1's items are 220 to
230; v3's are filed by S2 at the next free numbers, section 9.9), key files and mistakes in
`docs/claude/areas/sim.md`. Where a wave finds this document wrong about the code, the text is corrected
and says so. Section 7 lists what v2 changed and why, section 9.10 what v3's attack round changed.

## The owner's words

- 16 Dec 2026: "Is there a way we could work on testing rigs for simulating restaurants separately?
  Different git repo? Suggest logical approach, dont need to agree"
- Accepted: a folder and area of its own in this repo, `sim/`, with a hard boundary; a repo of its own
  later, only if a reason appears.
- "Ok, if there is this level of separation, can you start building the simulator", "In parallel".

## 1. What it is for, and what it is not

The simulator runs a restaurant against Macaroonie the way real people and devices would, then checks
that what Macaroonie reports matches what happened. Guests book through the widget, a host seats them,
servers ring tables up on a till, a counter takes away orders, a kitchen screen bumps tickets, guests
pay, a manager closes the day. Then it reads the figures back and compares them with its own record.

It is for faults that cross areas, which unit and API tests miss (a booking that becomes a seated
table, a check, a kitchen ticket, a payment, a line in the Z); for a repeatable day to run before and
after a change; and later for load and for ground truth on figures that are hard to test (forecast
accuracy, stock variance, cash recon).

It is not:

- **Run against live tenants, ever.** In S1 it runs only against a local API and refuses any other
  address (D1).
- A white-box test. It never calls services, reads tables or imports from `api/`, `admin/` or `pos/`.
  It is a black box: it uses only the doors real devices, guests and staff use (`/pos-api`,
  `/widget-api`, `/api` as an owner would, the websocket; `/order-api` later).
- A demo data generator. The test data routes write rows that skip the rules; the simulator goes
  through the rules, so a refusal tells us something.
- A browser driver, or a replacement for the API tests, shared tests or browser checks.

## 2. The boundary

**The area.** A new area `sim` in `areas.json`: paths `sim/**`, `docs/SIMULATOR.md`,
`admin/src/pages/docs/simulator.jsx`, plus the template notes files. Its `public` list is empty: nothing
in the app imports the simulator.

**What it may import:** its own files, the `node:` built-ins listed below, and `shared/` files that
`areas.json` marks public for their area or that no area claims. Not `api/`, `admin/`, `pos/`, and not
core files either. S1 imports six; S3a's kiosk makes it seven (corrected in S3a's review round). Each
pulls only other `shared/` files and no npm package:

| File | Area | For |
|---|---|---|
| `shared/pos/ids.js` | till (public) | `ulid()`, the ids devices make for checks, lines, payments and events |
| `shared/pos/pricing.js` | till (public) | `posTax()`, each line's `vat_rate` and `tax_rate_id`, as the till sets them |
| `shared/pos/numbers.js` | till (public) | `nextNumbers()`, a device's check number and counter order number |
| `shared/menuSave.js` | menus (public) | `menuSaveBody()`, the whole-tree menu save (rule 13) |
| `shared/localInfo.js` | local-info (public) | `zonedInstant()`, `localDateTime()`, `addDays()`: venue-local time |
| `shared/orderPricing.js` | unclaimed (shared) | `vatIncluded()`, the VAT inside a line's price, for the expected VAT |
| `shared/kiosk.js` | kiosk (public) | `kioskOrder()`, the kiosk app's order and its events (from S3a) |

With what they import, the seven bring 27 `shared/` files; `kiosk.js` alone adds ten of them (`themeKit.js`,
`fonts.js`, `kioskText.js`, and `pos/offers.js`, `checks.js`, `tables.js`, `allergy.js`, `discounts.js`,
`permissions.js`) to S1 and S2's 17.

Node built-ins: `node:test`, `node:assert`, `node:crypto`, `node:path`, `node:url`, `node:util` and
`node:timers/promises` anywhere; `node:fs` and `node:fs/promises` only in `sim/lib/report.mjs`,
`sim/lib/scenario.mjs` (the scenario loader) and the tests; from S4 `node:perf_hooks` only in
`sim/lib/load.mjs` (the runner's event-loop lag), not even in the tests. Never `child_process`, `net`,
`http`, `https`, `worker_threads`, `vm` or `createRequire`.

**How it is enforced.** `sim/test/boundary.test.mjs` was the only gate in S1. It reads every
`sim/**/*.mjs`, finds each static `import`/`export ... from`, each `import(` and each `require(`, and
fails on: a bare npm name; a built-in not allowed in that file; a relative path that climbs out of
`sim/` other than into an allowed `shared/` file; a `shared/` file that `areas.json` (read as data) claims
for an area without marking it public; any string literal path that climbs out of `sim/` (`'../../api'`)
even outside an import. In S1 `node scripts/check-areas.mjs` did not read `sim/` at all (corrected in
the review round): its map covered only files under `api`, `admin`, `pos`, `hub`, `screen`, `shared`,
`android-app`, `office-app`, `docs/claude` and `scripts` (its `CODE` pattern), and its imports scan only
the apps' source. So a sim file claimed twice or by no area, and `docs/SIMULATOR.md`, went unseen.

P0 (outstanding 220, its own small pull request; `scripts/check-areas.mjs` is a shared file): add `sim`
to the map's `CODE` pattern (and `docs/SIMULATOR.md` with it), and add `sim/` to the imports scan with
the same rule as `boundary.test.mjs` (public or unclaimed `shared/` files only, no core files), so CI
enforces both. S1 leaves the `imports` key out of `areas.json` until then.

**Built in P0 (16 Dec 2026).** The map's `CODE` pattern takes in `sim/` and `docs/SIMULATOR.md`. The sim
area's `imports` key in `areas.json` gives the folder (`root`: `sim/`) and each allowed `node:` built-in
with the globs of the files that may use it; an area with the key has a closed folder, which `node
scripts/check-areas.mjs imports` (CI's `areas` job) reads the way the boundary test does and fails on
anything outside the rule, with no baseline. The test checks that its own lists and the key agree, and
keeps two checks of its own: the never-list and the cap on how many `shared/` files `sim/` imports.

**No npm dependencies.** Node 22's `fetch`, global `WebSocket` (22.4 or later) and `node:test`; no
`node_modules`, no lockfile. It runs wherever Node runs and does not drift with the API's packages. Its
own `package.json`: `"type": "module"`, `"private": true`, `"engines": {"node": ">=22.4"}`, scripts `start`
(`node run.mjs`), `test` (`node --test test/*.test.mjs`) and `api` (`bash scripts/local-api.sh`).

**A repo of its own later** needs the seven `shared/` files (and the 20 more they import) vendored into it
or published as a package: the move is not a plain copy.

**Outside HTTP** it does one thing a real client could not: one SQL row at bootstrap (D3), written by
the shell launcher with `psql`, never by the Node code.

## 3. Decisions

**D1. S1 runs only against a local API with the test sign-in.** `run.mjs` refuses (exit 2, no request
made) a base URL whose host is not `localhost`, `127.0.0.1` or `[::1]`, or whose scheme is not `http`,
with no override. Then it probes `GET /api/me` with `Authorization: Bearer test:sim-platform` and
expects 200 with `is_platform_admin: true`; a real deployment rejects `test:` tokens, so a tunnel to a
real API stops there. Reason: with no simulated-tenant flag, a deployed run would send real emails and
mix its sales into real figures.

**D2. `sim/scripts/local-api.sh` starts and stops the API.** `start [name] [port]` (defaults `sim1`,
3093): sets `TZ=UTC` (the API's clock is UTC, as on the server), from the repo root `eval "$(scripts/test-env.sh
<name>)"` (makes and migrates `macaroonie_test_<name>` owned by `maca_app`, with its own Redis database and
queue prefix), inserts the platform admin row (D3), starts `PORT=<port> LOG_LEVEL=warn node --import
./test/support/register.mjs src/server.js` from `api/` in the background, writes the pid to
`sim/.runs/api-<name>.pid` and waits on `GET /api/health`. `stop [name]` kills that pid only. It never
calls `resetAndSeed` (that empties tenants). Each run makes its own tenant, so runs sit side by side;
`--fresh` rebuilds the database. The pattern is the browser harness's `start.sh`.

**D3. How it signs in.**

- Set-up and staff work: `Authorization: Bearer test:sim-platform` with `X-Tenant-Id` of the tenant it
  made. The test sign-in treats a platform admin in a tenant as its owner and passes every permission
  check. The SQL row: `INSERT INTO platform_admins (auth0_user_id, email, is_active) VALUES
  ('sim-platform', 'sim@sim.invalid', true) ON CONFLICT DO NOTHING`. Reason: an owner `users` row needs
  SQL every run under forced RLS (no API path writes `auth0_user_id`). Cost: `isPlatformAdmin` is true,
  which an owner's is not (Q1). The Deployed wave's headless tokens (outstanding 224) replace this; v3
  keeps it, as it runs only on a local stack (D-g). (Corrected in v3's attack round: v2 said S2.)
- Devices: real pairing. `POST /pos-api/pairings {app}` gives `{id, code, secret}`; the office links it,
  `POST /api/pos/venues/:V/link {code, name, settings}`; the device polls `GET /pos-api/pairings/:id`
  with `Authorization: Pairing <secret>` until `paired`, then calls with `Authorization: Device
  <id>.<secret>`.
- Staff on the till: no PINs. A device event names its staff member by `staff_id`; the till's PIN is a
  screen lock the simulator has no screen for. Each staff member gets a till role only.
- Guests: no sign-in, `/widget-api` by venue id.

**D4. Time is real; only the simulator's side is compressed.** The server has no controllable clock. The
simulator keeps a service clock (17:30 to 22:00 venue time) running at a speed that fits the service
into `--minutes` real minutes (default 5, 54 times). Dwell times (sit to order, cook, eat, pay) are drawn
in service minutes and divided by the speed. What the server sees is real: `client_at` is the real
moment, so check, kitchen, card and day times agree.

Bookings cannot follow the fast clock: the cutoff and booking window use the real clock and holds expire
on it. So guests book **the next open day's service** (the service date) through the widget, ahead of the
run, and during the run the simulator plays that service now: when its clock reaches a slot, the party
arrives. The till trades on today's trading day. The report names both dates. The trading day is read
from the server (the `assigned.day_id` of accepted events, `GET /pos-api/sync`'s `day`, the day closed),
never worked out again; `run.mjs` warns from the venue clock (`localDateTime()`) when the run starts
before 04:00 venue time, when the trading day is yesterday's. libfaketime is not used: only a fixed
offset is proven, and a sped-up one is untested against hundreds of clock reads. (v3, section 9: a local
stack's Friday runs use libfaketime with one fixed offset for every process; a speed was measured unsafe
across processes, so the compressing stays on the simulator's side.)

**D5. Walk-ins use the staff hold path, not the override.** A walk-in books the service date at the
service clock's time rounded down to the slot interval: `GET
/api/bookings/slots?venue_id&date&covers&moves=false` (rows give `slot_time` as a full ISO instant, with
`table_id` or `combination_id`), the row at that instant with a table or combination, then `POST
/api/bookings/holds {venue_id, table_id | combination_id, starts_at, covers, guest_name: 'Walk-in <n>'}`
with no `move_others`, then `POST /api/bookings {hold_id, walk_in: true}`. A 409, or no free row, is a
walk-in turned away. The staff hold has no cutoff check. `POST /api/bookings/admin-override` skips every
rule and can double book on purpose, which would make the booking check meaningless.

**D6. Determinism: a seeded random generator of its own.** `sim/lib/random.mjs` (sfc32 seeded through
splitmix32) with helpers for ranges, picks, weighted picks and chances. The run first builds a **plan**
from the scenario and seed (who books for when, party sizes, dishes, tenders, tips, dwell times, each
kitchen round's path) as plain data, and puts its hash in the report. Same seed and scenario, same plan.
Not deterministic: ULIDs (time plus crypto random, as devices make them), server sequence numbers, the
order requests land in, and so the tables the widget allocates. The checks are invariants, not snapshots.

Rule 12: a random generator is not a business figure or rule. `shared/` has none; the only seeded one is
inside a test file (`shared/pos/test/kitchenBench.test.mjs`). If another area needs one in its code (the
kitchen bench, the till's test sales), it moves to `shared/random.js` first and both import it.

**D7. What S1 reconciles, with an independent truth.** The ledger (`sim/lib/ledger.mjs`) records
everything the simulator did: bookings (id, tables, start, end, status history with real times), checks
(id, mode, table, covers, booking), lines (item, quantity, unit price, VAT rate), payments (tender,
amount, tip), kitchen rounds and how each was finished, and every event with its result and `seq`.

The truth is the scenario, not the server: A1 checks that the till's config (`GET /pos-api/config`)
holds exactly the scenario's ten dishes at the scenario's prices, and that `posTax()` gives each the
Standard 20% rate. Lines carry the scenario's price and `posTax()`'s rate, as `pos/src/lib/checkOps.js`'s
`addItem` builds them. S1's menu has plain dishes only (no modifiers, combos, discounts, charges,
promotions or open prices), so a check's expected total is the sum of quantity times price, and the
expected VAT per rate is the sum over lines of `vatIncluded(qty * price, rate)`, the per-line VAT the
till's `checkTotals()` sums per rate. That VAT must also add up to the Z's VAT total, a second check.
When S3 adds modifiers, combos, discounts and charges, the simulator prices with `checkTotals()` and
`priceItem()` from `shared/pos/pricing.js`, never a copy. The server trusts device prices (Q6).

Read-back uses the same doors: `/api/bookings?venue_id&date` (200 a page), `GET
/api/pos/venues/:V/checks?limit=500`, `/api/pos/checks/:id`, `/api/pos/venues/:V/conflicts`,
`/pos-api/kitchen/sync?since=0`, `/pos-api/reports/day?day_id` with `/pos-api/days` (the business date),
and `/pos-api/sync?since`. The set-up snapshot (`GET /api/pos/venues/:V/setup`, D9 step 12) and the till's
config (`GET /pos-api/config`, step 11) are the ones read at set-up, not read again. (Corrected in the
review round: v2 listed `checks?day_id` and a second `/pos-api/config`.)

The read-back runs whatever the run reached, once the venue exists: a step that fails before the close
(a check that will not close, so no day to close) still has its bookings, checks, states, conflicts,
kitchen orders and sockets read and compared; the day report is read only when the day closed. Each part
is read on its own, and one that cannot be read is a failed step and one `read back: ...` mismatch in its
check, never a mismatch per booking or check it would have held.

**D8. A run prints one JSON report and exits non-zero on any fault.** To stdout and
`sim/.runs/<run id>/report.json` (or `--out <file>`); progress to stderr. It holds the run id, seed,
scenario, plan hash, base URL, times, both dates, tenant and venue ids, counts (bookings, turned away,
walk-ins, no-shows, checks, lines, payments, kitchen rounds, events sent and refused), the expected
totals (actual figures appear only inside mismatches), `checks` (each named check with `ok`), `mismatches`
(check name, what, expected, actual, ids), `refused` (event type, code, error), `http_errors` (method,
path, status) and timings.

Exit 0 when everything matched; 1 on any mismatch, any refused event (`ok: false` in a `/pos-api/events`
answer, which is always HTTP 200) or any unexpected HTTP status; 2 when the run could not start. Expected
answers are listed per call: a 409 on a hold is a guest turned away. A 422 on a widget hold (covers out of
range, a deposit, the cutoff) is never right for S1's set-up (no deposits, cutoff 0, the next day), so it
is an unexpected answer, not a turn-away (corrected in the review round). A 429 or any 5xx is always an
error. A redirect is never followed (`redirect: 'manual'`): its 3xx is an unexpected answer, so no request
leaves the base address (D1).

**D9. The venue is set up through the admin API only, as an owner would.** A new tenant every run
(shapes as in `api/test/support/fixtures/*.mjs` and `tillDays.mjs`):

1. `POST /api/platform/tenants {name, slug, auto_provision: false}` (no tenant header); slug
   `sim-<yyyymmdd>-<seed>-<4 random>`. Seeds till roles (Server, Supervisor, Manager), courses, tax rates
   (Standard 20, the default, and Zero), order types (Eat in, Take out, Delivery, Collection).
2. `POST /api/venues {name, slug, timezone, currency}`, time zone `Europe/London` so venue time differs
   from the API's UTC.
3. `POST /api/venues/:V/sections` (one section), `/tables` (each), one `/combinations` of two fours.
4. Each weekday: `PUT /api/venues/:V/schedule/template/:dow`, then `POST .../sittings` (template first).
5. `POST /api/venues/:V/rules` with all 14 fields (no deposits, no unconfirmed flow, no buffer).
6. `POST /api/menus`, `GET /api/menus/:id`, `PATCH /api/menus/:id` with `menuSaveBody(full)` holding
   three menu sections (Starters, Mains, Desserts), `POST /api/menus/:id/publish`.
7. `GET /api/pos/venues/:V/setup` (makes till settings, tax defaults; read the order types, the kitchen
   flow, the roles).
8. `POST /api/pos/venues/:V/revenue-streams` with `menu_ids: [menu]` (no venue has one by default).
9. `POST /api/rota/venues/:V/staff` for two servers and a manager; `PUT
   /api/pos/venues/:V/staff/:id/pos {pos_role_id}` (Server, Server, Manager; the Manager can close the day).
10. `POST /api/pos/venues/:V/kds-stations {name, kind: 'prep'}`; the flow in use is setup's
    `kds_active_flow_id` (else `kds_flows[0].id`): `PUT /api/pos/kds-flows/:id {links: [{from: null, to:
    station, targets: []}], layout: {start: {x: 28, y: 28}, [station]: {x: 378, y: 28}}}`. Without the link
    no ticket arrives.
11. Pair Till (terminal, `mode: 'table'`), Counter (terminal, `mode: 'counter'`) and Kitchen (kds,
    `station_ids`). Settings are given at link and never changed (look-ups are cached 30 seconds and
    settings are replaced whole). Each device reads `GET /pos-api/config`.
12. `GET /api/pos/venues/:V/setup` again, the snapshot for A1.

**D10. One address per actor.** The API allows 200 requests a minute per address (pairings 30, links 20)
and trusts `X-Forwarded-For` from loopback. Each actor (each device, the office, the host, the auditor,
each guest) sends its own `10.77.x.y`. Till actors batch a step's events in one `POST /pos-api/events`, as
the till's outbox does. (Corrected in v3's attack round: v2 gave the reason "as real devices arrive one
address each". On the server a venue's devices usually arrive through the venue's one router and public address, so
one address per actor is kinder than the server's world; S4's `--venue-address` runs the other way, Q8.)

**D11. No mail, no pushes.** Guests give no email and no phone. The confirmation and reminder jobs are
still queued (`afterNewBooking()` in `api/src/services/holdBooking.js` for the widget, the staff `POST
/api/bookings` for walk-ins) and skip themselves for want of an address; no customer rows are made.
Contacts (always `@sim.invalid`) are left out of S1 (outstanding). The tenant has no push subscriptions.

**D12. A refused event is never sent again.** A network failure retries with the same ids (the server
answers `duplicate: true`). A refusal is recorded and the step abandoned: the server remembers a refused
id forever, and a retry with a new id would hide the fault.

**D13. Polling first, the socket as a check.** The kitchen polls `GET /pos-api/kitchen/sync?since=` each
second. Each device also opens `/ws?pos_device=&secret=`, and the simulator records the highest
`pos.seq` each socket saw. Concurrent POSTs can broadcast out of order (the route reads `last_seq` after
its batch), so A5 checks highs, never order.

**D14. The kitchen finishes each round one way, never both.** For each kitchen round of an order the
plan picks, about half each, either `kitchen.item_done {order_id, station_id, item_id, done: true}` for
every dish (the last tap is the bump: `shared/pos/kitchen.js` records a bump `by_items`) or one
`kitchen.bumped {order_id, station_id}`. Both would be refused the second time ('closed' or 'nothing').
The kitchen order's id is the check's id and each dish's id is its line's id. The ledger records the path.

## 4. Waves

Rewritten for v3 (16 Dec 2026, section 9; revised by its attack round, 9.10). P0 goes first, on its own.
The v3 waves follow in order, one pull request each: S2, S3a, S4; then the CI job, only if the owner asks
for it (it is an addition to his three asks, 9.6). Each wave lists what other areas merge first (rule 30);
none of the v3 waves needs one, apart from the CI job's own small PR. Each wave's PR also names the two
shared notes files it edits (`docs/claude/estimates.md`, `docs/claude/OUTSTANDING.md`) in its title.
Estimates are made before the build, as `docs/claude/estimates.md` records them; section 9.8 has the
breakdown.

| Wave | What | Needs first (area) | Estimate |
|---|---|---|---|
| P0 | `check-areas.mjs` maps `sim/` and scans its imports with `boundary.test.mjs`'s rule | Its own small PR (shared file, named in the title) | S, about 0.5 h |
| S1 | One venue from nothing, one sped-up service, reconciled, local only | Nothing | Built (PR #618) |
| S2 | A chain: one tenant, N venues at once; Friday on a local stack under a faked clock; one to three API processes; both launchers made safe (no keys, never on the server) | Nothing | Built (16 Dec 2026; L, about 5.25 h estimated) |
| S3a | Online collection orders and the kiosk; the 50-venue Friday scenario | Nothing | L, about 4.25 h |
| S4 | Load mode, local: a ramp, an arrival multiplier, latency per route group, 429 and 5xx counts, events per second, the runner's own lag, thresholds | Nothing | L, about 5 h |
| CI | Only if the owner asks (an addition): the sim unit tests in CI; an advisory job, not a required check, that runs the small scenarios on pull requests touching the simulator or the code under its doors | Its own small PR (`.github/workflows/`, infra; shared, named in the title) | S, about 1 h |
| S3b | Till extras, the second oracle, more actors, a scenario library | Small device or guest routes only where a step has no door today | Not yet |
| S5 | Ground truth: forecast, stock, cash; `--real-time` (a whole evening at real speed, moved here from S2) | S3a; those areas' read routes | Not yet |
| Deployed | Runs, and load, on a deployed non-production environment | Server clock per tenant (core, then till and bookings); simulated-tenant flag (core); headless tokens (core); a second environment (infra) | Not yet |

**S2, S3a, S4 and the CI job** are section 9.

**S3b** (S3 in v2, less online orders and the kiosk, which moved to S3a). Integrated card on the till with
the test provider and declines (till), loyalty (loyalty), vouchers (vouchers), deliveries against supplier
orders (purchasing), rota shifts (rota), the hub trading offline (hub). Till work beyond S1: modifiers,
combos, discounts, charges, voids, refunds, transfers, split bills, priced with `checkTotals()` and
`priceItem()` from `shared/pos/pricing.js`. A second oracle: replay the events with `applyEvent()` and
`dayFigures()` and compare with the server's stored state (its two imports take `sim/` to nine `shared/`
files: the same PR raises the boundary test's cap of eight). Scenarios: quiet Monday, a big party on a
combination, no-shows, declines, a till offline, a busy room that still seats walk-ins (227). Filed by S2
(section 9.9).

**S5.** The simulator knows the truth the app estimates. Forecast: its demand model against the forecast
and what sold (forecast, wave 3 accuracy); it needs real-time Friday runs, as a compressed run puts the
whole evening in a few minutes of the server's clock. So S5 builds `--real-time` (moved from S2 in v3's
attack round, 9.10): on a Friday stack, speed 1, the service clock opening at the venue's opening on the
server's clock, about 4.5 hours a run, and online orders for a slot's time rather than `asap`. Stock:
dishes sold times recipes plus injected waste, against usage and variance (recipes, stock). Cash: declared
cash, expenses and wages against Cash Recon (cash).

**Deployed** (S2 in v2; deferred by v3, D-g). Server clock (core, then till and bookings): one `now()`,
settable for a simulated tenant (offset and speed), honoured by the trading day, the kitchen's
`received_at` and card give-up (till), and the booking cutoff, hold expiry and `get_available_slots()`
(bookings) (outstanding 222). Simulated-tenant flag (core first): `tenants.is_simulated`, set only by a
platform admin; each area that sends or counts checks it (emails, notices and pushes, platform alerts and
figures, report schedules, Pepper usage) (223). Headless tokens (core): a machine sign-in for deployed
non-production environments, limited to simulated tenants, replacing the test sign-in and the SQL row
(224). Load there needs a load environment (infra) and a rate-limit rule for simulated tenants (core).
None of it is needed while the simulator runs only on this computer.

**A repo of its own** (not a wave) only if the simulator needs packages the repo will not carry, its CI
time hurts, or another product uses it. The move takes `sim/` and the `shared/` files it imports, vendored
or published (section 2).

## 5. S1 in detail

**Goal.** The smallest useful vertical slice: from an empty tenant to a closed day through every door a
restaurant uses, with a report that is non-zero on any fault.

**The scenario** (`sim/scenarios/s1-small.json`, every value configurable): `Europe/London`; open daily,
one sitting 17:30 to 22:00, 15 minute slots, 90 minute tables, no buffer; 8 tables (2, 2, 2, 4, 4, 4, 6, 8)
in one venue section and one combination of two fours; a menu of three menu sections and ten plain
dishes at Standard 20%; 16 widget guests (2 leave their hold, 2 do not show), 6 walk-ins, 12 counter
orders; 40% cash, 60% hand-entered card, a tip on a quarter of card payments; a dessert round on a third
of tables; 5 real minutes. `s1-busy.json` doubles the guests in the same time.

**The run.**

0. Guard the address and probe the sign-in (D1); warn if the trading day is yesterday's (D4).
1. Build the plan (D6), no requests.
2. Set up the venue and pair the devices (D9).
3. Bookings, before service. Each widget guest: `GET /widget-api/venues/:V`, `.../schedule-summary`,
   `.../slots?date&covers`, picks the open slot nearest its wish, `POST .../holds` with `starts_at` a full
   ISO instant with `Z` from `zonedInstant()` (a 409 re-reads the slots once, then the guest is turned
   away), then `POST .../holds/:id/confirm`, or `DELETE` to leave. The
   confirm answer has no table, so the host reads the bookings back: `GET /api/bookings?venue_id&date`,
   whose tables the ledger takes, and A2's first overlap check runs on them (every booking still occupies).
4. The service, one scheduler on the service clock:
   - A booked party arrives at its slot. The host re-reads `GET /api/bookings?venue_id&date` (a widget hold
     may have moved it), checks its tables against the bookings occupying at that moment (A2), sets
     `arrived` then `seated`. The Till sends `check.opened {mode: 'table', table_id, covers,
     revenue_stream_id, order_type_id: Eat in, server_id, number, number_code}`. A no-show is marked
     `no_show` 15 service minutes after its slot. A walk-in: D5, the same overlap check, then `seated`.
   - Ordering: `line.added` per dish (`{id, item_id, section_id, name, kitchen_name, qty, unit_price,
     modifiers: [], combo, seat: null, course_id: null, note: null, allergies: [], vat_rate, tax_rate_id,
     revenue_stream_id}`) and `lines.sent`, one batch. A dessert round later on some tables.
   - Kitchen: the Kitchen device polls, waits each round's cook time and finishes it one way (D14).
   - Paying: `payment.added` (cash with `tendered` rounded up to a note; `card_external` with a `ref`,
     sometimes a `tip`), `check.closed`, and the host sets the booking `checked_out`. A party's whole stay
     fits inside its 90 minutes, or the next check on the table would be refused.
   - Counter orders: `check.opened {mode: 'counter', order_type_id: Take out, number, order_no}`, lines,
     `lines.sent`, payment and `check.closed`, one batch, paid up front.
5. Closing: wait for the kitchen to clear, confirm `GET /pos-api/checks?status=open` is empty, then the
   manager sends `day.closed {declared_cash}` from the Till: the ledger's cash payments plus cash tips
   (what `dayFigures()` counts as `cash_expected`); then wait 1.5 seconds for the sockets to hear the last
   `pos.seq`.
6. Read back (D7, whatever the run reached), reconcile and print the report (D8).

**Files.**

| File | What |
|---|---|
| `sim/package.json`, `.gitignore`, `README.md` | Scripts; `.runs/` ignored; the commands, pointing here |
| `sim/run.mjs` | Arguments (`--base`, `--scenario`, `--seed`, `--minutes`, `--out`), the phases, the exit code |
| `sim/lib/http.mjs` | `fetch` with the address guard, identities, `X-Forwarded-For` per actor, expected statuses, a record of calls |
| `sim/lib/random.mjs`, `clock.mjs`, `plan.mjs`, `scenario.mjs` | D6's generator; the service clock and dates; scenario and seed to plan (pure); the scenario loader |
| `sim/lib/setup.mjs`, `devices.mjs` | D9's calls; pairing, device headers, config, the socket |
| `sim/lib/events.mjs` | Event envelopes (`ulid()`, `client_at`, `staff_id`), lines, batches, results |
| `sim/lib/ledger.mjs`, `reconcile.mjs`, `report.mjs` | What it did; the checks; the report and exit code |
| `sim/lib/actors/guest.mjs`, `host.mjs`, `server.mjs`, `counter.mjs`, `kitchen.mjs`, `manager.mjs` | One file per role |
| `sim/scenarios/s1-small.json`, `s1-busy.json` | The scenarios |
| `sim/scripts/local-api.sh` | D2 |
| `sim/test/*.test.mjs` | `random`, `plan`, `guard`, `ledger`, `reconcile` (recorded answers with faults put in), `boundary` |

**Commands.**

```
cd sim
bash scripts/local-api.sh start sim1 3093
node run.mjs --base http://127.0.0.1:3093 --scenario scenarios/s1-small.json --seed 42 --minutes 5
node --test test/*.test.mjs
bash scripts/local-api.sh stop sim1
```

**Acceptance checks** (A1 to A7 are named checks in each report; A8 and A9 are the wave's).

- A1 Set-up: every call answered as expected; the snapshot shows the stream with the menu, three staff
  with till roles, two tills, a kitchen screen and the tables; the till's config holds exactly the
  scenario's ten dishes at its prices; `posTax()` gives each Standard 20%.
- A2 Bookings: every booking made is in `GET /api/bookings` for the service date with the status last
  set. No two bookings that occupied at the same moment overlap on one physical table (combination
  members counted, the Unallocated table left out), checked three ways: after the booking phase, at each
  seat or walk-in against the bookings then occupying, and at the end over the ledger's own times (a
  booking occupies from when it was made until the simulator set it `checked_out` or `no_show`). The
  outcome floor (added in the review round): at least the scenario's `expect.min_widget_bookings` widget
  bookings and `expect.min_walk_ins` walk-ins given a table, and at most `expect.max_turned_away` guests
  turned away. A key left out means at least one widget booking when any widget guest books, at least one
  walk-in when any is planned, and no limit on turn-aways. Without it a server that offers no slot, or
  refuses every hold, passed: no booking means no double booking. `s1-small.json` expects 10, 1 and 8;
  `s1-busy.json` 20, 0 and 24 (its room is full from the widget, so walk-ins are waived: outstanding 227).
- A3 Checks: every check opened exists and is closed with the ledger's covers, table, lines, total, paid
  and tips; no check the simulator did not open; none open at the end.
- A4 Events: every result `ok: true`; the venue's conflicts list is empty.
- A5 Kitchen: each check's sent lines are on its kitchen order and done at the station; each order has
  exactly one live bump record per round the kitchen finished, made the way the ledger says (`by_items`
  or not); each socket's highest `pos.seq` is at least the highest `seq` the simulator was given and
  equals `/pos-api/sync`'s final `seq`.
- A6 The Z: closed; check count, covers, sales total, each tender's count, amount and tips, and
  `cash_expected` equal the ledger; `open_checks` is 0; the VAT per rate equals the ledger's expected VAT;
  the VAT lines add up to the VAT total.
- A7 HTTP: no 5xx, no 429, no unexpected 4xx.
- A8 The run: the small scenario with seed 42 exits 0 three times in a row, and so does the busy one
  (about 30 real minutes in all; `--minutes 2` for repeat runs); `https://x.macaroonie.com` or
  `http://10.0.0.5:3000` exits 2 with no request; `reconcile.test.mjs` shows each kind of fault gives exit 1.
- A9 Boundary: `boundary.test.mjs` passes (the only gate in S1). `node scripts/check-areas.mjs` shows no
  file claimed twice and none unclaimed among the files it reads, which in S1 left out `sim/` and
  `docs/SIMULATOR.md`; since P0 it reads both, and `imports` checks `sim/` (section 2).

**Left out of S1:** integrated card, kiosk, online orders, modifiers, combos, discounts, charges, voids,
refunds, transfers, the hub, loyalty, vouchers, guest contacts, more than one venue, load, backdating, a
server clock.

**Changes outside `sim/`** (nothing in `api/`, `pos/`, `shared/`, `migrations/`; no migration):
`areas.json` (the `sim` area; shared, named in the title); `CLAUDE.md` (a row in the areas table and
`SIMULATOR.md` in the design documents); `docs/claude/areas/sim.md`, `history/sim.md`, `outstanding/sim.md`
and its row in `docs/claude/OUTSTANDING.md`; `admin/src/pages/docs/simulator.jsx` (one short Docs section
for developers, pointing here); `changes/2026-12-16-sim-s1.md`; a row in `docs/claude/estimates.md`; this
document. No Help section: no operator sees the simulator. A pull request names every shared file it
touches in its title.

## 6. Risks and open questions

**Risks.**

- Bootstrap is not black box: one SQL row, a sign-in that exists only in test mode, and a platform admin
  that is not quite an owner. The deployed wave's tokens (224) end all three; v3 keeps them, as it runs
  only on this computer (D-g).
- Device prices are trusted, so S1 checks that figures agree with the scenario, not the server's pricing.
  The kiosk (S3a) prices with the same shared function the server would, so it proves nothing on this
  either (Q6).
- Two dates: bookings on the service date, sales on today's trading day. Comparing booked covers with
  till covers by date will not line up on the real clock. v3: a scenario with a `clock` runs on a stack
  whose clock is that day (D-a), books the same day, and K1 checks the two dates are one; on the real
  clock the two dates stay apart, and K1 checks the bookings are on the next open day (9.7).
- Kitchen times and table turns are real seconds: reports on them mean nothing in a compressed run.
  S5's `--real-time` (on the Friday clock only) makes them real, at 4.5 hours a service.
- Each run adds a tenant; background jobs run over all of them, and the platform alert key in Redis has no
  prefix. Use the simulator's own database; `--fresh` clears it. v3's stack has its own cluster and Redis
  and is thrown away at stop.
- One address per actor works only on loopback. Elsewhere, rate limits need the deployed wave's answer.
- Widget holds can move unlocked bookings, so the host re-reads before seating and A2 reads tables after.
- Until P0 merges the boundary holds only where `sim/` tests run. From P0 CI's `areas` job checks the
  import rule; the test's never-list and cap wait for v3's CI wave, which runs `sim/` tests.
- Order numbers are not unique on the server; checks are matched by id only.
- A run repeats its plan, not its outcome (D6): a failure is reported with its seed and ids and may take
  a few runs to show again.

**Risks added by v3** (detail in section 9.9).

- The faked clock: only a fixed offset is safe across processes (measured: a start moment or a speed puts
  processes apart), and a negative one must be written `-Ns`, never `+-Ns`, which libfaketime ignores
  without a word (measured in the attack round). Redis is on the real clock. `LD_PRELOAD` passes to every
  child process, the PDF service's Chromium included. Linux only.
- Real mail and a real model: a launcher that passes its shell's environment on would hand the API any
  mail or model key the developer's shell holds. Both launchers start the API with a list of variables of
  their own and nothing else (D-a rule 6), and A10 checks no email was sent.
- The live server holds the repo (the deploy checks `main` out there): both launchers refuse to run on a
  deployed checkout (D-a rule 7).
- Several API processes: rate limits, the look-up, report and screen caches and the `pos.config` debounce
  are per process; each holds up to 29 database connections.
- A chain: a menu write signals every venue with devices (`posNotify.js`), so pairing waits for the last
  office write; the read-back caps (500 checks a venue, 800 kitchen orders per sync call); 50 kitchen
  screens pull on every kitchen signal their sockets hear.
- Online orders: one advisory lock per venue and day places them one at a time (`orderSvc.js:745`); a
  timed order waits in the kitchen until its time less the lead, so compressed runs order `asap`; only a
  `slot_unavailable` refusal is a turn-away.
- Load on four cores: the runner can be the bottleneck, and a 429 can come from how the simulator assigns
  addresses rather than from the server. Compressing a service multiplies every actor's calls a minute by
  the speed, against a limit (200 a minute per address) that is about real minutes (D-c, 9.3 step 4).
  (Corrected 19 Dec 2026, infra's follow-up to outstanding 283: only the planned calls, the guests' and staff's steps, are compressed. Calls made on a timer, a device's polls, pulls and heartbeats, run on real time, so a compressed run makes fewer calls in all, not the same calls in less time: 9.17's calibration of `friday-chain.json` made 81,094 calls at `--minutes 20` and 68,723 at `--minutes 10`. A peak per actor still rises with the speed.)
- What a local run proves: where this stack bends, not whether the live server copes (9.1).

**Open questions.**

- Q1 Does any route S1 calls behave differently for a platform admin than an owner? **Answered in the
  review round (16 Dec 2026): no, for S1's calls, apart from the tenant create.** The routes S1 calls live
  in `api/src/routes/venues.js` (venue, sections, tables, combinations, rules), `schedules.js`, `menus.js`,
  `posSetup.js` (setup, revenue streams, roles, staff till roles, KDS stations and flows, link, checks,
  conflicts), `rota.js` (staff), `bookings.js` (slots, holds, bookings, status), `widgetApi.js` and
  `posApi.js` (devices); none of them reads `isPlatformAdmin`. `platform.js` does: `POST
  /api/platform/tenants` needs a platform admin (an owner cannot make a tenant at all), and `GET /api/me`
  reports `is_platform_admin`, which the probe reads. The difference sits in `api/src/middleware/auth.js`:
  a platform admin enters any tenant without being a member, is given the role `owner`, passes
  `requireRole()`, and `requirePermission()` / `requireAnyPermission()` return before looking at the
  tenant's modules, where an owner's level comes from the owner role and the tenant's `tenant_modules`. A
  new tenant has no `tenant_modules` rows (every module on), and the owner role's default is `manage` on
  every module S1's calls need (`api/src/config/modules.js`; only the changelog is `view`), so the answers
  are the same. They would differ only if a module were turned off for the tenant: a platform
  admin would still pass. The Deployed wave's headless tokens (outstanding 224) end the difference.
  (Corrected in v3's attack round: v2 said S2's.)
- Q2 Server clock per tenant (offset and speed on a simulated tenant) or per process (a dedicated
  simulator API)? Per tenant fits a shared environment; per process is smaller. Settle with core before S2.
  **Answered for local runs in v3 (16 Dec 2026): per process**, by libfaketime with one fixed offset on a
  stack of the simulator's own, with no change to the app (D-a). Per tenant stays open for deployed runs
  (outstanding 222).
- Q3 Is a simulated tenant hidden from platform pages or shown with a label, and is the flag only ever
  set by a platform admin? (Deferred with the flag, D-g.)
- Q4 Where do deployed runs and load run: the planned second environment, or one made per run? **Answered
  in part in v3:** S4 runs locally, on this 4-core, 15 GB container, against a stack of one to three API
  processes; deployed runs and load there wait for a second environment.
- Q5 CI job on every pull request or nightly? Depends on S1's real run time. **Answered in v3, then
  changed by its attack round:** the job is an addition the owner has not asked for, so it waits for his
  word (9.6). If built: advisory (a workflow of its own, not a required check), on pull requests that touch
  `sim/`, `shared/`, `migrations/`, `api/src/` or `scripts/test-env.sh`, on the real clock, the small
  scenarios at `--minutes 2`; a nightly Friday job later, folded into outstanding 225 (9.9).
- Q6 Is the server accepting any `unit_price` from a device intended (offline tills need it) or a gap the
  simulator should report once S3 prices with `shared/pos/pricing.js`? (Still open; S3b.)
- Q7 (v3) Should a chain's venues share one kitchen flow, as an owner of 50 might? Making a shared flow
  pins every venue's current one, and a shared flow matches boxes by station name (`posSetup.js`, the
  flow routes). S2 gives each venue its own flow, S1's proven step; a shared-flow scenario is for later
  (9.9).
- Q8 (v3) Should the API's rate limit count across processes (a Redis store)? Today each process counts
  its own in memory (`app.js:87-94`), as under PM2 on the server, so an address's allowance grows with
  the number of processes it reaches. S4 reports what it sees; a decision for core if it matters (9.9).
  Found in the attack round: on the server a venue's devices usually reach the API through the venue's
  one router and public address (nginx passes it on, `trustProxy: 'loopback'`), so the 200 a minute is shared by a
  venue's tills, kitchen screens and kiosks on each process, not given to each device. S4's
  `--venue-address` measures that (9.5).
- Q9 (v3) Is one advisory lock per venue and day on online orders (`orderSvc.js:745`) fast enough for a
  Friday peak? S4 measures `/order-api` latency at a venue under the arrival multiplier; a finding for
  ordering if not (9.9).

## 7. What v2 changed (the attack round, 16 Dec 2026)

Every "must" was taken; one was corrected where it was wrong about the code. "Shoulds" and nits were
taken where cheap and in scope.

| Finding | Kind | Decision |
|---|---|---|
| The kitchen sent `kitchen.item_done` for every dish and then `kitchen.bumped`: the last tap already bumps, so the bump is refused | must | Taken: D14, one path per round, recorded; A5 counts one live bump record per round |
| Lines had no `vat_rate`, which `line.added` requires | must | Taken: `posTax()` from `shared/pos/pricing.js` gives `vat_rate` and `tax_rate_id` as `addItem` sends them; A1 checks Standard 20% |
| A2's overlap check ran at the end, when every booking is checked out or a no-show, so it checked nothing | must | Taken, corrected: the check runs after the booking phase and at each seat or walk-in on bookings re-read then. The attack's end-of-run version compared every booking whatever its status; that is wrong, because the server frees a table at `checked_out` and `no_show` (`booking_is_occupying()`, migration 070), so a walk-in on a table a party left early is right. The end-of-run version counts a pair only when both occupied at once by the ledger's own times |
| A5 counted `pos.seq` messages against events, but one POST broadcasts once and out of order | should | Taken: highs per socket, not counts or order |
| The truth came from the server (config prices, VAT added up) | should | Taken: A1 against the scenario; A6's VAT from the ledger with `vatIncluded()`; "adds up" kept as a second check |
| P0 and the `imports` key promised enforcement S1 does not have | should | Taken: P0 is outstanding 220 with `boundary.test.mjs`'s rule; no `imports` key; the test is the only gate |
| The boundary allowed any built-in and missed `import(` and `require(` | should | Taken: an allow-list per file, the forbidden list, dynamic imports and climbing string paths |
| Walk-ins: which date, which time, which route shape | should | Taken: D5 written out from the route |
| D11 said no jobs are queued | should | Taken: they are queued and skip themselves; contacts to outstanding |
| The flow switch call and PINs were not needed | nit | Taken: the active flow from setup; no PINs (D3) |
| `/api/platform/tenants` as the sign-in probe | nit | Taken: `GET /api/me` |
| Check numbers left out | nit | Taken: `nextNumbers()` from `shared/pos/numbers.js` |
| `shared/pos/reports.js` for the trading day | nit | Taken: dropped; the day is read from the server, the warning from `localDateTime()` |
| Wording (sections, `starts_at`, `TZ`, A8's time, the PR title) | nit | Taken |

## 8. The review round after S1 (16 Dec 2026)

One review of the built S1 (five findings, six nits), then one fix round. Two findings changed the rule
itself, not only the code: the outcome floor (A2) and the read-back after a failed close (D7, D8).

| Finding | Kind | Decision |
|---|---|---|
| A run passed when the widget turned every guest away: no floor on outcomes, and a 422 on a hold counted as a turn-away | real | Taken: 422 is no longer an expected answer on a widget hold (A7 reports it); A2's outcome floor from the scenario's `expect`, one of each by default; `s1-busy.json` waives walk-ins (outstanding 227) |
| A fault before the read-back (a check that would not close) skipped the read-back, and every check then ran on empty data: about 86 false mismatches around one real one | real | Taken: the read-back runs in its own step whenever the venue exists, each part on its own; the day report only when the day closed; an input not read is one `read back: ...` mismatch per check |
| Section 2 and A9 said `check-areas.mjs` confirms the sim paths; it reads none of `sim/` | real | Taken: section 2 and A9 corrected; P0 (outstanding 220) widened to the map's `CODE` pattern as well as the imports scan |
| The Docs section and the area notes listed a till layout set-up step and report keys the code does not have | real | Taken: no till layout (D9 has none), the report's real keys |
| Q1 was to be answered by the build and was not recorded | real | Taken: answered in section 6 |
| The HTTP client followed redirects off its base address | nit | Taken: `redirect: 'manual'`, a 3xx is unexpected; a guard test |
| A3 did not compare tips per check | nit | Taken: `check tips` with the check id |
| D7's read-back paths, step 5's order, D8's "actual totals", the `--minutes` message | nit | Taken |
| Outstanding 226 is a bookings defect filed only in the sim notes | nit | Left for the lead: rule 29 keeps S1 out of bookings' files; a bookings task copies it to `docs/claude/outstanding/bookings.md` |
| The branch is behind `main`, which changed `areas.json`, `OUTSTANDING.md` and `estimates.md` | nit | Left for the pull request step: merge `main` in first (rule 30) and rerun the area checks. No number clash (220 to 230 are free on `main`) |
| `local-api.sh start` exited 0 when the API never answered | nit | Taken: exit 1 unless `/api/health` answers 200 |

## 9. v3: a chain, Friday and load (16 Dec 2026)

Written from three read-only maps of 16 Dec 2026: the simulator's code read for a chain of venues; the
clock, with experiments on a throwaway Postgres cluster and API processes (all stopped and removed); and
the online and kiosk doors. No wave needs a migration or a change to the app. Every wave changes only
`sim/` and the sim area's own notes, Docs section and changelog, plus two shared notes files that its pull
request names in its title (rule 30): `docs/claude/estimates.md` (its estimate row) and
`docs/claude/OUTSTANDING.md` (the index row for the sim notes). The CI wave also changes
`.github/workflows/` (9.6). Where a wave finds this section wrong about the code, the text is corrected and
says so. Section 9.10 lists what the attack round on v3 changed, and 9.11 what the review round after S2
changed.

### 9.1 The owner's words

- 16 Dec 2026: "Can you run multiple restaurants in parallel, for example 50 restaurant chain on busy
  Friday evening?"
- The answer: each run today is one restaurant as its own tenant. Missing: (1) a chain, one tenant with N
  venues, each checked, plus the group totals; (2) Friday, as the server uses the real clock; (3) busy and
  load: online orders and the kiosk, and a load mode (a ramp, latency, error rates, events per second).
- "Lets build those extra features for the tool please".

**What you get, and what you don't** (added in the attack round).

- **Where it runs.** On a Linux computer of a developer's, or a Claude Code cloud session: a stack of its
  own (a database, a Redis and one to three API processes) started for the run and thrown away after it.
  Never on the live server: both launchers refuse a deployed checkout (D-a rule 7). The real-clock path
  (`local-api.sh`, any day, one API process) also works on a Mac; a Friday needs Linux (D-a rule 5).
- **What a pass proves.** Fifty venues of one group ran a busy evening's guests, bookings, tills,
  counters, kitchen screens, kiosks and online orders through the same doors real ones use, at the same
  time, and every venue's figures and the group's totals came out exactly as the guests spent. That is a
  correctness result for the whole chain at once.
- **What the load figures prove.** Where this stack bends on this computer (four cores), not whether the
  live server copes. The server runs every core it has (PM2 `instances: 'max'`), behind nginx, on a machine
  the infra notes do not size. A load test of the live set-up waits for the Deployed wave (section 4) and
  a second environment.
- **What "Friday" means.** On a Friday stack the server's clock reads Friday, so the day's sales, bookings
  and close sit on a Friday. A compressed run (`--minutes 20`) plays the evening's 4.5 hours of guests in 20
  real minutes, so on the server's clock they happen between about 16:40 and 17:00: Friday's trading day,
  not Friday's hours. A run at real speed, with sales in their real half hours, is S5's `--real-time` (4.5
  hours a run). (Corrected 19 Dec 2026, infra's follow-up to outstanding 283: `run.mjs` takes `--minutes`
  up to 60 and stops with exit 2 past it, so the slowest compressed run plays the 270-minute evening at 4.5
  times real speed, and a measure at the evening's own pace, the server's memory over a whole service
  included, waits for `--real-time`; outstanding 283 in `docs/claude/outstanding/sim.md`.)

### 9.2 Decisions

Seven were proposed (D-a to D-g). Five are adopted: D-a, D-b, D-c and D-e with rules added from the
evidence, D-g as proposed. Two are changed: D-d (what goes in S3a) and D-f (where the scenario job lives).
Nothing in the code blocks any of them. The attack round (9.10) added two rules to D-a, corrected D-c's
reasons, moved `--real-time` to S5 (D-d) and made D-f's job an addition that waits for the owner.

**D-a. Friday by a faked clock per process, local only, no app change. Adopted, with seven rules.** The
launcher starts a Postgres cluster of its own and the API processes under libfaketime, so "now" is the
chosen moment (by default the coming Friday at 16:30 venue time) and time runs at real speed. The pattern
is the CI lessons skill's `fake-clock-run.sh`; the simulator gets its own copy in `sim/scripts/`, never a
dependency on the skill folder.

1. **One fixed relative offset for every process.** `FAKETIME` is n seconds, where n is the target moment
   (venue time, as UTC, British Summer Time included) less the real time, worked out once by the launcher
   and given to Postgres, each API process and the runner. It is written `+<n>s` when n is 0 or more and
   `<n>s` (so `-3600s`) when n is negative, as `fake-clock-run.sh` does: libfaketime ignores `+-3600s`
   without a word and the run stays on the real clock (measured in the attack round). A target earlier than
   now (a Friday at 16:30 asked for on a Friday evening) gives a negative n. After start the launcher checks
   that a faked `date`, Postgres `now()` and each API's `Date` header read the target within 5 s, and exits
   1 with the three readings when one does not. Measured: two node processes started 3 s apart read
   the same moment to within 0.1 s, and Postgres `now()`, each API's `Date` header and the runner agreed.
   Never a start moment (`@<moment>`: each process starts there, so processes 3 s apart differed by 3.1 s)
   and never a speed (`x N` counts from each process's start: 3 s apart at x10 differed by 28 s, and grew;
   timers, Redis TTLs and Postgres timeouts stay real). So D4 stands: the server runs at real speed and only
   the runner compresses its service clock.
2. **The runner runs under the same offset.** `client_at` becomes the check times (`posSvc.js:865-868`),
   and the service date, the run id and the trading-day warning read the runner's clock. The probe compares
   each API's `Date` header with the runner's clock: more than 5 s apart is exit 2.
3. **A stack of its own.** The cluster gets `max_connections=200`: each API process holds up to 29
   connections (`sql` 20, `systemSql` 5, the report pool 4) and a fresh cluster allows 100. A Redis of its
   own, because the socket relay channel `macaroonie:ws` (`ws.js:78`) and the `mac:status:*` keys ignore
   the database number and other runs on a shared Redis hear them. The role and database are made inline:
   `scripts/test-env.sh` cannot target a private cluster (port 5432, its admin). Redis itself is not faked:
   nothing in the API reads Redis time (no BullMQ script calls `TIME`; delayed scores and repeats took the
   faked node clock, measured). The stack is thrown away at stop, so no future-dated job (the website's
   scheduled publish) is left in a database a real-clock API reuses.
4. **Monotonic time stays real for node** (`FAKETIME_DONT_FAKE_MONOTONIC=1`, as the skill's script; Postgres
   without it). Timers then fire on real time: 10 times 100 ms took 1.06 s, measured.
5. **Linux only.** libfaketime needs `LD_PRELOAD`; on a Mac `DYLD_INSERT_LIBRARIES` is
   stripped from system binaries, there is no `/proc` and BSD `date` has no `-d`. The launcher refuses there
   with words; `local-api.sh` (real clock) still works on a Mac. The simulator calls no PDF route
   (`LD_PRELOAD` passes to the Chromium the PDF service starts).
6. **No keys, in either launcher** (added in the attack round). `stack.sh` and `local-api.sh` both start
   the API with `env -i` and a list of their own: `PATH`, `HOME`, `HOST=127.0.0.1` (this computer only,
   since 18 Dec 2026: outstanding 268), `TZ=UTC`, `PORT`, `NODE_APP_INSTANCE`, `LOG_LEVEL`,
   `NODE_ENV=test`, the lines `scripts/test-env.sh` prints (or the stack's own database, Redis
   and queue prefix), `.invalid` Auth0 values, the placeholder Stripe test key `sk_test_ci`,
   `EMAIL_FROM=noreply@sim.invalid`, and with `--at` the faked clock. Nothing else from the caller's shell
   reaches the API, so no mail key (`SENDGRID_API_KEY`: `emailSvc.js` falls back to it), no model key
   (`ANTHROPIC_API_KEY`: the local-info job would call a model), no Apify, Square or Auth0 management key,
   even in a shell that has sourced `api/.env` as CLAUDE.md's local set-up does. The API is started with
   the test loader, never through `src/preload.js` (which loads `api/.env`, `ecosystem.config.cjs`). A
   developer's shell with those keys set is the case this rule is for: S2's done-when starts both launchers
   in one and reads the API's `/proc/<pid>/environ`. With no mail key every guest email fails at the
   provider step and is logged as failed, never sent; A10 checks that (9.7).
7. **Never on the server** (added in the attack round). The deploy checks the whole repo out on the live
   machine (`git reset --hard origin/main` in `/home/ubuntu/app`), so `sim/` is there too, and
   `scripts/test-env.sh` would make a login role and test databases in the production cluster and use the
   production Redis. Both launchers refuse, exit 2 with a plain message, before anything else when: the
   checkout is `/home/ubuntu/app`; `api/.env` sets `NODE_ENV=production`; or `pm2` is on the path and
   knows an app named `macaroonie-api`. The README and the Docs section say "never on the server".

Found in S2's review round: **the APIs answer on every interface.** `api/src/server.js` listens on
`0.0.0.0`, so an API either launcher starts answers on every interface of the machine, with the test
sign-in on: anyone who can reach the port can sign in as the platform admin. The stack binds Redis and
Postgres to localhost; the API's address is core's file. Done 18 Dec 2026 (outstanding 268): the API
listens on `HOST` from its settings (`api/src/config/env.js`, default `0.0.0.0`, so the server is
unchanged), and `sim_api_env` gives every API either launcher starts `HOST=127.0.0.1`, so it answers on
this computer only. `api/test/core-listen-host.test.mjs` starts the API both ways and tries this
computer's other address; the README and the Docs section say so.

The app-level clock per tenant (outstanding 222) stays for deployed runs.

**D-b. A chain: one tenant, N venues, every service at once in one runner process. Adopted.** Set up
through the admin API as an owner does it today:

- One menu, tenant-wide (`venue_id` null). The whole-tree save writes `venue_id` from the body
  (`menus.js:1523`), so `menuSaveBody(full)` carries null. A venue sees menus that are null or its own
  (`posSetup.js:901-902`).
- A revenue stream per venue, each naming the shared menu (streams are per venue, `posSetup.js:1074-1092`;
  a tenant-wide menu is accepted at `:1035-1038`).
- Till roles, order types, tax rates and courses are tenant-wide; staff (`cash_staff`) and each one's till
  role are per venue.
- Each venue's own kitchen flow, linked as S1's step 10. Setup makes a venue's own Main flow when the
  tenant has no shared flow (`kitchenSvc.js:127-134`). A shared flow pins every venue's current flow and
  matches boxes by station name: another path, a scenario of its own later (Q7, 9.9).
- One world per venue: its own ledger and `maxSeq` (the sequence is per venue, `posApi.js:855`), plan,
  service clock, kitchen, host, auditor and dates; one HTTP client for all. `reconcile()` runs per venue
  unchanged.
- The chain's own checks are C1 to C3 (A8 and A9 are S1's wave checks).

**D-c. Several API processes. Adopted, with each actor pinned to one.** Measured: two faked processes on
consecutive ports shared one database and one Redis, and a staff socket on one heard a broadcast made by a
request on the other. The launcher starts N processes on consecutive ports. (Corrected in the attack round:
v3 said "as PM2 cluster does on the server". It does not: PM2 cluster mode (`ecosystem.config.cjs`,
`instances: 'max'`) runs every worker on the one port 3000 and hands each new connection to the next
worker, and nginx keeps its own pool of up to 32 kept-alive connections to it (`setup.sh`, `upstream`),
shared by every client, so one client's calls spread over every worker.) The rate limit counts in memory
per process (`app.js:87-94`), as on the server. Each actor is pinned to one process for the run, a choice
made on purpose and stricter than the server, not a copy of it: its 200 calls a minute are all counted by
one process, where on the server they would be spread over every worker, so a 429 in a run means more than
it would there. A round-robin mode (each call to the next base) is for later (9.9). A venue's till and
kitchen screen are always on different processes when there are two or more, so each venue's A5 crosses
the Redis relay (rule 16). With three processes its till and counter also post to different processes at
once, so the sequencer's advisory locks (`posSvc.js:700, 799`) are tried across processes; with two, the
counter shares the kitchen screen's process, not the till's (9.3, set-up step 5). Per-process state to
know: the 30 s look-up cache, the 60 s report cache (read with `fresh: true`), the 15 s screen cache and
the `pos.config` debounce per tenant (`posNotify.js:13-22`). Every process starts every job worker, as
under PM2. At most three processes on this 4-core container, beside Postgres and the runner. `sim/*.mjs`
may not start processes (`child_process` and `cluster` are forbidden by the boundary test), so the
launcher stays bash.

**D-d. Busy Friday actors. Changed: online orders and the kiosk now (S3a); till extras and the second oracle
later (S3b).**

- Online collection orders through `/order-api`, paid at the venue or through the demo gateway (it trusts
  the browser; no money moves). Changed: in a compressed run every online order is `asap`. A timed order is
  held in the kitchen until its time less the lead (`fire_at`, `kitchenSvc.js:1142-1146`), which on the
  server's real-speed clock falls after the run has ended. S5's `--real-time` runs pick slots (moved
  from S2 in the attack round).
- Kiosk orders through the kiosk device's doors, built with `kioskOrder()` from `shared/kiosk.js` (kiosk,
  public) as the kiosk app does, paid with a test card machine (approved or declined) or at the counter.
- The `friday-chain` scenario: 50 venues, the Friday rush.
- Till extras (modifiers, combos, discounts, charges, voids, refunds, transfers, split bills) are not small:
  each needs set-up of its own and pricing with `shared/pos/pricing.js`. The second oracle is small in code
  but proves little now: `/pos-api/sync?since=0` starts again with states and no events
  (`posApi.js:859-865`), so no door returns a venue's events from its first one, and a replay of the
  simulator's own events runs the same `applyEvent()` the server runs. It earns its place beside the till
  extras, where the projection has most to get wrong. Both go to S3b (9.9). The kiosk alone
  takes `sim/` to seven `shared/` files, under the boundary test's cap of eight (`boundary.test.mjs:216`);
  the oracle's two would make nine.

**D-e. Load mode, local. Adopted, with the runner measured as well as the server.** It runs on this
container (4 cores, 15 GB). Every call's time is recorded by route group in every run (it costs little);
thresholds apply only when a scenario sets them. On four cores the runner can be the bottleneck, so the
report gives its event-loop lag and its late starts beside the server's figures (L3), and the launcher
samples each process's CPU and memory. A 429 can come from how the simulator assigns addresses, so a busy
venue gets several tills, and from S2 an actor whose planned calls a minute pass what one address may make
is given more addresses (9.3, set-up step 4). Each actor's peak calls a minute is in the report, so a 429
can be traced to its address. Defaults come from S4's calibration runs, not from this document.

**D-f. CI. Changed: the scenario job in a workflow file of its own; then, in the attack round, an
addition that waits for the owner's word.** The owner asked for a chain, Friday and load; a CI job is none
of those (it was S1's outstanding 225), and it would put other areas' pull requests in front of a job whose
outcome can vary from run to run (D6). So it is built only if he asks, and then as advisory: a workflow of
its own, not a required check, so a red run shows on the pull request and blocks no merge. The sim unit
tests join the shared tests job in `ci.yml` (no services; they never vary). The scenario job goes in
`.github/workflows/sim.yml`, on pull requests touching `sim/**`, `shared/**`, `migrations/**`, `api/src/**`
or `scripts/test-env.sh` (the doors, what lies under them and the database; a narrower list missed routes
the set-up calls and the `shared/` files the simulator imports): `ci.yml` has no filter and runs every job
on every pull request, and a filter inside a job needs an extra diff step. The job runs on the real clock:
the CI Postgres service container cannot be started under libfaketime. A Friday job (faketime and Postgres
binaries on the runner itself, nightly) is later, folded into outstanding 225 (9.9). Its own small PR
(infra; shared, named in the title), after S4. Whether it ever becomes a required check is the owner's call
once it has a record of passing.

**D-g. Deferred: the simulated-tenant flag (223), headless tokens (224), the app-level clock (222).
Adopted.** They matter only on a deployed environment, and none exists for the simulator. One rule of 221
applies from S3a all the same: an online order needs a guest email (`orderApi.js:108-112`), so guest emails
are made, and 221's condition, "the simulated-tenant flag of 223 first, so nothing is ever sent", is
replaced by three things (changed in the attack round): every address is at `sim.invalid` (never
deliverable); both launchers start the API with no mail key and `EMAIL_FROM` at `sim.invalid` (D-a rule 6);
and A10 reads the email log and fails the run if any email was sent rather than refused for want of a key
(9.7). This holds only on a local stack; a deployed run still needs the flag.

### 9.3 S2: a chain, the Friday clock, several API processes

**Goal.** N venues of one tenant, each running S1's day at the same time in one runner, on the real clock
or on a Friday, against one to three API processes; every venue checked (A1 to A7) and the group figures an
owner reads equal to the sum of the venues.

**Stories.**

1. The stack: `sim/scripts/stack.sh`, a Postgres cluster, a Redis and N API processes of its own, on a
   faked clock when asked.
2. Set-up split into the tenant (once) and each venue, in two passes.
3. The chain plan and chain scenarios with venue templates.
4. A world per venue, addresses per venue, each actor pinned to one process.
5. Read-back and checks per venue, then the chain's read-back and C1 to C3.
6. The clock: the probe's checks, the same-day service date; K1 and P1. (`--real-time` moved to S5 in the
   attack round: no S2 acceptance run could afford 4.5 hours, and S5 is the wave that needs it.)
7. The report: `venues[]`, `chain`, `clock`, `processes`.
8. Both launchers made safe (added in the attack round): no keys (D-a rule 6), never on the server (D-a
   rule 7); `local-api.sh`'s own checks made to work over TCP (below).

**The stack.**

```
bash sim/scripts/stack.sh start <name> [--at '<when>'] [--tz <zone>] [--processes 1..3] [--port <first>]
bash sim/scripts/stack.sh run <name> -- <command ...>
bash sim/scripts/stack.sh status <name>
bash sim/scripts/stack.sh stop <name>
```

- `start` refuses (exit 2) on a deployed checkout (D-a rule 7), then (exit 2, with what is missing)
  unless it runs on Linux with `/proc`, Postgres binaries (`pg_config --bindir`, else the newest
  `/usr/lib/postgresql/*/bin`) and `redis-server`, and, with `--at`, libfaketime
  (`/usr/lib/*/faketime/libfaketime.so.1`) and GNU `date`.
- `--at` is read by `date -d` in the venue's zone (`--tz`, default `Europe/London`): `'friday 16:30'` is
  the coming Friday at 16:30 at the venue. Without `--at` the stack runs on the real clock: several
  processes and a private Redis on any day.
- Postgres: `initdb` into `/tmp/sim-stack-<name>-<hash>` (a short socket path; as the `postgres` user when
  run as root, which `initdb` refuses; as the user otherwise; the hash is six hex digits of the checkout's
  real path, added in S2's review round, so the same name started from another checkout is never this
  stack's cluster, and the upload and private folders carry it too), started under libfaketime with
  `-c max_connections=200 -c timezone=UTC`; the role `maca_app` (not a superuser, rule 27) and the database
  `macaroonie_test_stack_<name>`. Redis: `redis-server --port <p> --save '' --appendonly no --daemonize
  yes`. Their ports come from a hash of the name, the next free one when taken.
- Migrate once (about 5 s for 355 migrations under the faked clock, measured), then the platform admin row
  (D3), once.
- N API processes on `--port` (default 3191) and the ports after it, each started exactly as
  `local-api.sh` starts its one, from `api/`: `node --import ./test/support/register.mjs src/server.js` (the
  test loader swaps in the test sign-in the probe needs; without it the probe gets no `test:` sign-in and
  exits 2), never through `src/preload.js` (it loads `api/.env`). In front of it `env -i` with D-a rule 6's
  list: `PATH`, `HOME`, `HOST=127.0.0.1`, `PORT`, `NODE_APP_INSTANCE`, `TZ=UTC`, `NODE_ENV=test`, `LOG_LEVEL=warn`, one
  `DATABASE_URL`, `REDIS_URL` and `QUEUE_PREFIX`, `TEST_RUN`, `UPLOAD_DIR` and `PRIVATE_DIR` named after the
  stack (as `scripts/test-env.sh` sets them for `local-api.sh`), `.invalid` Auth0 values, `sk_test_ci`,
  `EMAIL_FROM=noreply@sim.invalid`, and with `--at` the faked clock (`LD_PRELOAD`, `FAKETIME` signed as D-a
  rule 1, `FAKETIME_DONT_FAKE_MONOTONIC=1`). No model or mail key, whatever the caller's shell holds. It
  waits on `/api/health` per port (exit 1 when one never answers 200), then checks the clock (D-a rule 1).
  Two processes were up in under 20 s, about 290 MB each when idle (measured).
- `sim/.runs/stack-<name>/` holds `env` (the clock, `SIM_BASES`, `SIM_CLOCK_AT`), the pid files and the
  logs. `run` runs one command under that env: the runner on the stack's clock, with its bases.
- `stop` stops the API processes, Redis and the cluster by their own pid files (a leftover cluster is
  found through `postmaster.pid` and `/proc`, never a pattern over command lines) and removes the cluster;
  the logs stay. Added in S2's review round: a pid is stopped only when it is the stack's own, an API by
  `TEST_RUN=stack_<name>` in its environment and its working folder being this checkout's `api/`, Redis by
  its working folder being the stack's state folder (`sim_api_pid_is`, `sim_redis_pid_is` in `common.sh`),
  as `sim/.runs` outlives a restart and pids start low again. Every state variable is cleared before the
  state file is read, and the upload and private folders are removed only when their paths end in the
  stack's own names, so nothing in the caller's shell names what `stop` removes. Each `start` is a fresh database. A Friday stack's clock runs on at real speed, so each
  Friday run starts a fresh stack.
- `local-api.sh` stays the quickest path, and the one that works on a Mac: one process on the real clock on
  the shared cluster. Changed in the attack round, three ways: it refuses a deployed checkout (D-a rule 7);
  it starts the API under `env -i` with its list (D-a rule 6); and its own checks work over TCP, as a CI
  runner's Postgres and Redis are service containers on `localhost`, not local sockets. Postgres is checked
  with `pg_isready -d "$PG_ADMIN_URL"` when that is set (else `pg_isready -h localhost`, then the local
  socket), Redis by bash's `/dev/tcp` on the host and port of `REDIS_BASE_URL` (default `localhost:6379`),
  not `redis-cli`, which a runner may not have.

**The runner.**

- `--base` takes a comma list; its default is `SIM_BASES` (set by `stack.sh run`), else S1's address. Each
  base passes `baseProblem()`, or the run exits 2 before any request.
- The probe runs on each base: `GET /api/me` (a platform admin) and its `Date` header against the runner's
  clock (at most 5 s apart, else exit 2: run the runner with `stack.sh run`).
- A scenario with a `clock`, for example `{"weekday": 5, "before": "17:15"}`, needs the server's
  venue-local now on that weekday and before that time, else exit 2 (start the stack with `--at`). Its
  service date is today (`serviceDate()` gains a same-day option), so bookings and sales share one date.
  Guests see only slots after now (migration 346), so the booking phase must end before the first slot:
  the default moment is 16:30 for a 17:30 opening, and the runner warns when the phase ends later. A
  scenario without a `clock` keeps S1's next-open-day service date, on any stack.
- The service is compressed into `--minutes` as in D4: the server sees the evening within those minutes
  of Friday's trading day, so its half-hour slots read about 16:40 to 17:00, not the evening. A run at real
  speed is S5's `--real-time` (moved there in the attack round).
- `--venues N` overrides the chain's count, `--at-once N` its set-up pool.

**Set-up for a chain.**

1. The tenant, once: `POST /api/platform/tenants`; the menu, once, tenant-wide, saved whole and published;
   the till roles and order types read.
2. Pass 1, `at_once` venues at a time (default 6): S1's steps 2 to 10 for each venue. Venue `Sim Bistro 07`
   with slug `sim-venue-07` (slugs are unique per tenant, migration 002); section, tables and combination;
   schedule and rules; a revenue stream naming the shared menu; staff with till roles; the kitchen station
   and the venue's own flow.
3. Pass 2, the same pool: each venue's devices paired (the template's `devices`: tills, counters and
   kitchen screens, one each by default), then its snapshot (S1's step 12). Every office write is done
   before the first device pairs, so the `pos.config` signal a menu write sends to every venue with devices
   (`posNotify.js:29-33`) reaches none during set-up.
4. Addresses: venue n (1 to 100) has the block `600 * n` to `600 * n + 599`, so its actors are
   `actor('v07/<name>', 600 * n + k)` (built in S2 as office 0, host 1, auditors 2 to 7, tills from 10,
   counters from 20, the kitchen screen 30, spares for pools 40 to 99): k 0 to 99 for the office, host, auditors and devices, 100 to 349 for
   widget guests, 350 to 599 for online guests (S3a). The `10.77.x.y` range holds 64,000 (the third byte
   is `floor(i / 250)`), so 100 venues end at 60,599, under it (corrected in the attack round: v3 gave each
   venue 1,000, which passes 255 in the third byte from venue 64 on). Block 0 is the chain's own
   (tenant-level calls, tagged `chain/`). No two venues share an address, and each venue's office has its
   own (the link route allows 20 a minute per address, `posSetup.js:1295`). Address pools (added in the
   attack round): compressing a service multiplies each actor's calls a minute by the speed, while the
   limit (200 a minute per address, per process) is about real minutes. So before the run the plan works
   out each actor's peak calls a minute at the run's speed; an actor whose peak passes 150 is given more
   addresses from its venue's spare k (0 to 99), used in turn, and the report says so (`assign`). Under the
   pool, every address still stays under 150 a minute. (Corrected 19 Dec 2026, infra's follow-up to outstanding 283: only the planned calls, the guests' and staff's steps, are compressed. Calls made on a timer, a device's polls, pulls and heartbeats, run on real time, so a compressed run makes fewer calls in all, not the same calls in less time: 9.17's calibration of `friday-chain.json` made 81,094 calls at `--minutes 20` and 68,723 at `--minutes 10`. A peak per actor still rises with the speed.)
5. Pinning, with N processes: venue n's till and host on base n mod N, its kitchen screen on (n + 1) mod
   N, its counter on (n + N - 1) mod N, each guest by its number. With three processes the till, kitchen
   screen and counter are on three different processes; with two, the counter shares the kitchen screen's,
   never the till's (corrected in the attack round: v3 put the counter on (n + 2) mod N, the till's own
   process when N is 2). The report lists each venue's devices and their base (`assign`).

**The run.** Every venue's booking phase runs at once (at most 32 requests in flight across the chain),
then every venue's service at once (`Promise.all`), then each venue's close. Each kitchen screen pulls as
the kitchen app does (`pos/src/kitchen/store.js`): when its socket hears a `pos.seq` for the kitchen, one
pull at a time, and every 3 s besides (changed in the attack round from S1's pull every second, D13: 50
screens at once a second would be 3,000 calls a minute of polling the real app never makes). A template may
set `kitchen_poll_ms` for the timer. (Corrected in S2: the app's own timer is 20 s while its socket is open
and 3 s without, `store.js` about line 590, so "every 3 s" is the app with no socket. The simulator keeps
3 s while its socket is open: a signal missed on a sped-up service would otherwise cost minutes of service
time. The signal is a `pos.seq` from another device whose `kinds` include `kitchen`, or carry none.)

**Read-back.** Per venue, S1's read-back by that venue's auditors, six venues at a time; sync reads from
the venue's own `maxSeq`. The check states (one `GET /api/pos/checks/:id` each, as the list route carries
no lines) are read by up to six auditor addresses of the venue's block in turn, each paced to at most 150
calls a minute (corrected in the attack round: one auditor reading one by one, or eight at a time, hits
200 a minute from about 190 checks). So 500 checks take about 35 s. Per venue `reconcile()`, unchanged, on
its ledger, read-back and HTTP errors (split by the venue tag). Then, once every day is closed, the chain's
read-back:

- `GET /api/venues`, for C1;
- `GET /api/forecast/sales?from=D&to=D` with no venue, so every venue per channel (`salesForecast.js:163`;
  its figure is sales after discounts with VAT in, which adds up to the Z's net: the header of
  `channelSalesSvc.js`);
- `POST /api/reports/preview` with `fresh: true` (`reports.js:498`), past the 60 s per-process cache:
  `till.checks` by `venue.name` (closed checks: sales, check count, covers) and `till.days` by venue (closed,
  cash expected).

**The plan.** Two paths, so S1's hash cannot move (made plain in the attack round):

- A scenario without `chain` (S1's two) keeps S1's path exactly: `buildPlan(scenario, seed)` and
  `planHash(plan)` over the bare plan, as `sim/test/plan.test.mjs` pins it (`4a3f0097be87d860` for
  `s1-small.json` and seed 42). Only after hashing is the plan wrapped as a one-venue chain for the runner;
  the wrapper is never hashed.
- A chain scenario: `buildChainPlan(scenario, seed)`: `makeRandom(seed)`; a `fork('venue:' + n)` per venue
  picks its template from the mix by weight (from S4 also its wave), then `buildPlan(template, seed +
  ':v' + n)`. Adding a venue moves no other venue's plan. The chain's hash is over `{version: 2, venues}`;
  each venue's own `plan_hash` is `planHash()` of its plan. (Built in S2 over `{version: 2, scenario, seed,
  venues}`, each venue as `{n, template, plan}`, so two chains with the same venue plans but another name or
  seed have different hashes.)

`buildPlan()` itself is unchanged. S3a's new keys (online and kiosk orders) are drawn on forks of their
own and are left off the plan object when a scenario has none, since `JSON.stringify` would otherwise
change the hash of a plan that draws nothing new.

**Scenarios.** A chain scenario names venue templates in `sim/scenarios/venues/`; a template is S1's body
without `name`, `menu` and `real_minutes` (the chain's own). S1's two files stay as they are. (Built in S2:
a template also may not hold `chain` or `clock`, the chain's own too, nor `expect_chain` (9.11), and is read only from
the chain scenario's own folder; `devices` gives one to four tills and counters and exactly one kitchen
screen, outstanding 266; `venues/busy.json` has two tills; `venues/small.json` has three tables more than
S1's room, as the first runs found S1's eight tables short of a walk-in for venue 3 of seed 42 and, by a count
from the plans alone, for about a third of venue plans, outstanding 267.)

```json
{
  "name": "chain-small",
  "about": "Three venues of one tenant on the real clock: S1's day at each, then the group figures.",
  "chain": {
    "name": "Sim Group", "venues": 3, "venue_name": "Sim Bistro", "at_once": 3,
    "mix": [
      { "weight": 2, "template": "venues/small.json" },
      { "weight": 1, "template": "venues/busy.json" }
    ]
  },
  "menu": { "name": "Sim dinner", "sections": ["S1's three sections and ten dishes"] },
  "real_minutes": 5
}
```

`friday-small.json` is the same with `"clock": {"weekday": 5, "before": "17:15"}`. (Corrected in S2's
review round: the example's `"expect_chain": { "venues_ok": 3 }` is gone. No floor could change an outcome,
as each failing venue fails its own checks, so C3 asks every venue to pass and `scenarioProblems()` refuses
the key.) `scenarioProblems()`
refuses a chain of more than 100 venues, a missing template or one that holds a `menu`, a mix with no
weight, a venue whose guests do not fit its address block (250 widget guests, 250 online guests), and a
venue whose plan passes the read-back caps: 500 checks (the checks route's `limit`, `posSetup.js:2557`) or
800 kitchen orders (one sync call, `kitchenSvc.js:1056`).

**Report additions.**

- `venues: [{n, name, template, plan_hash, ids, dates, counts, checks, mismatches}]`: each venue as S1's
  report is today.
- `chain: {tenant, venues, totals: {ledger, forecast, reports}, checks}`.
- `clock: {mode: 'real' | 'faked', at, zone, venue_date, weekday, skew_ms}` (skew per base, at the start
  and the end).
- `processes: [{base, actors, calls, errors, health_at_end}]` and `assign` (each actor's base and
  addresses).
- `actors: [{name, venue, addresses, calls, peak_per_min, s429}]`: each actor's calls and its busiest
  minute, so a 429 names the actor and address that drew it (added in the attack round).
- The top-level `checks` roll up: A1 is ok when every venue's A1 is, and so on; then C1 to C3, K1, P1.
  Mismatches carry `venue`; the top level keeps the first 200 and counts the rest (each venue keeps all of
  its own).
- `failed` (added in S2's review round): on a failed run, each failing check with the venues it failed at
  (`A2 at v03`, `C3 at v03`, `K1`), or the counts when no check failed; the runner's last line repeats it
  with where to look next.

**Done when.**

- `chain-small.json`, seed 42, exits 0 twice on `local-api.sh` (real clock, one process); K1 passes with
  the bookings on the next open day and sales today.
- `friday-small.json`, seed 42, exits 0 twice, each on a fresh `stack.sh start fri --at 'friday 16:30'
  --processes 3`; K1 and P1 pass, and the report has one date for bookings and sales.
- `chain-small.json --venues 10` exits 0 on the real clock.
- `s1-small.json` still exits 0, with its plan hash for seed 42 unchanged (S1's path, above).
- Refusals, each exit 2: a base list with one non-local address, before any request; a runner not on the
  stack's clock (more than 5 s off) and `friday-small.json` on a stack whose day is not a Friday, after
  the probe and before any set-up; `stack.sh start --at` with libfaketime missing, before anything starts;
  `local-api.sh start` and `stack.sh start` on a scratch copy of the repo whose `api/.env` says
  `NODE_ENV=production`, before anything starts.
- No keys: with `SENDGRID_API_KEY` and `ANTHROPIC_API_KEY` set to dummy values in the calling shell, the
  environment of the API each launcher starts (`/proc/<pid>/environ`) holds neither, and its `EMAIL_FROM`
  is at `sim.invalid`.
- A Friday stack asked for a moment earlier than now (`--at` an hour ago) reads that moment, not the real
  one (the signed offset, D-a rule 1).
- Unit tests: the chain plan (a venue added moves no other), scenario problems (with the address block),
  the clock (same day, weekday, skew, K1 on both clocks), C1 to C3, K1 and P1 with faults put in (a
  venue's forecast row 100p off, a venue missing, one venue failing A3), address pools (an actor planned
  past 150 a minute gets more addresses, none over 150), the guard with several bases. The boundary test
  passes, still six `shared/` files.
- `stack.sh stop` leaves no process and no cluster (checked with `status`).

**Files** (all in `sim/`, plus the area's notes):

| File | What changes |
|---|---|
| `sim/scripts/stack.sh` | New: the stack (D-a, D-c), with D-a rules 6 and 7 |
| `sim/scripts/local-api.sh` | Changed in the attack round: the deployed-checkout refusal (D-a rule 7), `env -i` with its list (D-a rule 6), the Postgres and Redis checks over TCP |
| `sim/run.mjs` | Arguments (`--base` list, `--venues`, `--at-once`), the probe and clock checks per base, then the chain run; the one-venue phases move out |
| `sim/lib/chain.mjs` | New: the tenant, the venue pools and two passes, a world per venue, every service at once, the chain's read-back |
| `sim/lib/venue.mjs` | New: one venue's phases (bookings, service, close, read-back), moved from `run.mjs` |
| `sim/lib/setup.mjs` | `setupTenant()` and `setupVenue(n)`; the shared menu; a slug per venue; devices per template |
| `sim/lib/http.mjs` | Several bases, each actor pinned to one; address pools; calls a minute per actor; the `Date` header in each answer; the venue tag on each error |
| `sim/lib/plan.mjs`, `scenario.mjs`, `clock.mjs` | `buildChainPlan()` beside S1's untouched path; chain scenarios, templates, `clock`, the address block and the caps; the same-day service date, the clock checks |
| `sim/lib/reconcileChain.mjs` | New, pure: C1 to C3, K1, P1 |
| `sim/lib/report.mjs` | `venues[]`, `chain`, `clock`, `processes`, `actors`, the roll-up |
| `sim/lib/actors/*.mjs` | Addresses and bases from the venue's world; servers spread over the tills; the kitchen pulls as the app does (on its socket's signal, a timer besides) |
| `sim/scenarios/` | `venues/small.json`, `venues/busy.json`, `chain-small.json`, `friday-small.json` |
| `sim/test/` | `chain`, `clock`, `scenario` and `reconcileChain` tests; `guard` with several bases |
| Notes | `sim/README.md` (with "never on the server"), this document, `docs/claude/history/sim.md`, `admin/src/pages/docs/simulator.jsx` (with "never on the server", and line 135's "a clock the simulator controls is S2" corrected), a changelog file; `docs/claude/estimates.md` and `docs/claude/OUTSTANDING.md` (shared, named in the title; S2's commits did not change the `OUTSTANDING.md` row, which waits for S2's pull request, 9.11). Outstanding (`docs/claude/outstanding/sim.md`), set right in the attack round: 222, 223 and 224 relabelled from "S2" to the Deployed wave; 225 rewritten as the CI wave's item, with the nightly Friday job folded in; 227 split into what S3a builds and what S3b keeps; 221's "flag first" replaced as D-g says; section 9.9's later items filed at the next free numbers after the highest in the folder when S2 is built (231 today), not numbers reserved now. The area notes (`docs/claude/areas/sim.md`): the entries at lines 18 ("S2 brings one the simulator controls"), 30 ("S2 brings a simulated-tenant flag and headless tokens first") and 37 ("until S2's server clock") corrected to the Deployed wave and to K1 on a Friday stack (correcting an entry is allowed; mistakes stay append-only), and new mistakes added: the signed offset, the launchers' environment, never on the server |

**Commands.**

```
# a chain on the real clock, one API process (S1's launcher)
bash sim/scripts/local-api.sh start sim1 3093
node sim/run.mjs --base http://127.0.0.1:3093 --scenario sim/scenarios/chain-small.json --seed 42 --minutes 5
node sim/run.mjs --base http://127.0.0.1:3093 --scenario sim/scenarios/chain-small.json --venues 10 --minutes 5
bash sim/scripts/local-api.sh stop sim1

# Friday 16:30 at the venue, three API processes, a stack of its own
bash sim/scripts/stack.sh start fri --at 'friday 16:30' --tz Europe/London --processes 3 --port 3191
bash sim/scripts/stack.sh run fri -- node sim/run.mjs --scenario sim/scenarios/friday-small.json --seed 42 --minutes 5
bash sim/scripts/stack.sh status fri
bash sim/scripts/stack.sh stop fri

node --test sim/test/*.test.mjs
```

**Estimate.** L, about 5.25 h (4.5 h before the attack round): the stack 55 min (with the clock check
after start and rules 6 and 7); `local-api.sh`'s changes 10; the set-up split and two passes 35; the chain
plan, scenarios and templates 20; worlds, addresses, address pools, pinning and several bases 40 (with the
kitchen pulling as the app does); the read-back per venue and the chain's, with paced auditors, C1 to C3,
K1 and P1, 50; the report 15; tests 25; runs 40 (chain-small twice, friday-small twice, ten venues, S1
again, the launcher checks); notes 25 (with the corrections to the outstanding and area notes). `--real-time`
is out (S5).

### 9.4 S3a: online orders, the kiosk, the 50-venue Friday

**Goal.** A busy Friday at every venue: guests also order online for collection and at a self-order
kiosk, and the chain's figures include both channels. The `friday-chain` scenario runs 50 venues.

**Stories.**

1. Online set-up per venue (office): `PUT /api/orders/settings/:V` with every key (`orders.js:68-91`,
   `max_orders_per_slot` included), `payment_methods: ['pay_at_venue', 'demo']`, `auto_accept: true`,
   `order_type_ids.collection` set to the tenant's Collection type (seeded with the tenant:
   `DEFAULT_ORDER_TYPES` in `taxSvc.js`; `fillOrderTypes()` would find it by name, `orderSvc.js:146-165`,
   but the simulator names it as an owner's set-up does), the venue's stream; hours on the Friday clock
   from the scenario's `ordering` (Friday is day 5), on the real clock 00:00 to 23:59 every day so `asap`
   is open at any hour. The PUT drops a payment method it does not know without an error
   (`orders.js:159-160`), so the settings are read back and A1 checks both methods were kept. Then
   `PUT /api/menu-times/venues/:V` (the only route that puts the menu online; `from` on or before the
   day). All in pass 1.
2. The online guest (`sim/lib/actors/online.mjs`): `GET /order-api/venues/:V` (menus, payment methods,
   the privacy fingerprint), `GET .../slots?date`, `POST .../orders` with `when: 'asap'` (a slot's `at`
   only with S5's `--real-time`), the guest's email at `sim.invalid`, `consent_words` the fingerprint; for
   `demo`, `POST /order-api/orders/:token/payments/:id/confirm` with `succeed`, or `fail` for the planned
   share (that guest leaves). A 422 `slot_unavailable` is a turn-away; any other 422 is unexpected (A7).
3. The office side of an online order, by an actor of its own (`v07/orders`, its own address and, like
   any actor, a pool when its planned calls pass 150 a minute: 9.3 step 4): the kitchen bump moves it to
   `ready` (asynchronous, after the reply: poll `GET /api/orders/:id` every 2 s, up to 30 s); at collection
   a pay-at-venue order is marked paid
   (`POST /api/orders/:id/mark-paid {method: 'cash' | 'card_terminal'}`), then
   `POST /api/orders/:id/status {to: 'completed'}`.
4. The kitchen also finishes online orders: each arrives as `kitchen.order_in` with the id `web-<uuid>`
   after the commit (fire and forget, so the kitchen picks it up from its sync), finished one way only
   (D14).
5. The kiosk (`sim/lib/actors/kiosk.mjs`): a test card machine per kiosk, made in pass 1 (`POST
   /api/pos/venues/:V/card-readers {provider: 'test'}`; a machine takes one payment at a time, 409 `busy`);
   the kiosk paired in pass 2 with `app: 'kiosk'` and settings naming the stream and the machine. Per order:
   `GET /pos-api/config` (read once), `kioskOrder(config, lines, {...})` from `shared/kiosk.js` as the
   kiosk app does (`pos/src/kiosk/store.js:860-893`; `api/test/kiosk-receipts.test.mjs`). Card: the totals
   first, `POST /pos-api/card/payments {payment_id, amount}`, `POST .../:id/test {result}`; approved, the
   events go with a `card_integrated` payment naming the attempt; declined, one retry if the plan says so,
   else the guest leaves and nothing is sent. Pay at the counter: no payment, and the counter actor adds
   `payment.added {tender: 'cash'}` and `check.closed`. Then `POST /pos-api/events`. One guest at a time
   per kiosk (added in the attack round): a kiosk is one screen, and its card machine refuses a second
   payment while one is pending (409 `busy`, `cardSvc.js:157-162`), which the HTTP client would count as an
   unexpected answer (A7). So `kiosk.mjs` keeps a queue per kiosk: a guest whose moment comes while the
   kiosk is busy waits, from the plan's moment to the start of their order, and the wait is recorded per
   order (the report gives the kiosk's mean and longest wait). A unit test shows two overlapping kiosk
   orders on one kiosk served one after the other, with no second payment started before the first ended.
6. Ledger, reconciliation and the chain: online orders and card attempts in the ledger; kiosk checks in
   `expectedDay()` (the Z holds them; online orders are never in it: `dayFigures()` reads checks only);
   A10 and A11; C2's kiosk and online channels.
7. Scenarios: the two Friday venue templates, `friday-small.json` with online and kiosk added, and
   `friday-chain.json`.

**Scenario shapes.** A Friday template adds devices, online and kiosk guests and their floors to S1's body
(first values; S3a sets the floors from a run):

```json
{
  "devices": { "tills": 2, "counters": 1, "kiosks": 1, "kitchens": 1 },
  "guests": { "widget": 36, "leave": 3, "no_show": 3, "walk_ins": 10, "counter": 20,
              "online": 30, "kiosk": 35, "...": "party sizes and peaks as in S1" },
  "online": { "pay_at_venue": 0.4, "demo_fail": 0.05, "basket": [1, 4] },
  "kiosk": { "card": 0.85, "decline": 0.05, "retry": 0.5, "basket": [1, 3] },
  "expect": { "min_widget_bookings": 24, "min_walk_ins": 1, "max_turned_away": 20,
              "min_online_orders": 25, "max_online_turned_away": 5, "min_kiosk_orders": 30 }
}
```

`venues/friday-high-street.json` is that (14 tables, two tills); `venues/friday-neighbourhood.json` is S1's
room with 20 widget guests, 6 walk-ins, 14 counter, 16 online and 20 kiosk orders, one till. (Corrected
by S3a's runs, 9.13: the neighbourhood has twelve tables, and the high street's walk-in floor is 0.)

```json
{
  "name": "friday-chain",
  "about": "50 venues of one tenant on a Friday evening: bookings, walk-ins, tills, counters, kiosks and online collection; every venue and the group checked.",
  "clock": { "weekday": 5, "before": "17:15" },
  "chain": {
    "name": "Sim Group", "venues": 50, "venue_name": "Sim Bistro", "at_once": 8,
    "mix": [
      { "weight": 3, "template": "venues/friday-neighbourhood.json" },
      { "weight": 2, "template": "venues/friday-high-street.json" }
    ]
  },
  "menu": { "name": "Sim dinner", "sections": ["S1's three sections and ten dishes"] },
  "ordering": { "hours": [["16:00", "22:30"]], "lead_time_mins": 15, "slot_interval_mins": 15 },
  "real_minutes": 20
}
```

(Corrected in S2's review round: the example's `"expect_chain": { "venues_ok": 50 }` is gone, as in 9.3.
Every venue must pass; a run that is to tolerate a venue failing needs its own decision first.)

A first sum from S1's run (corrected in the attack round: v3 divided S1's 714 calls by its 34 parties,
about 21 a party, and then added the kitchen's polls a second time). Taking S1's kitchen polls (about 290)
and set-up (about 60) out leaves about 10 calls a party. The chain has about 4,900 parties and orders (30
neighbourhood venues at 76 and 20 high-street at 131, as the mix's weights give them): about 50,000 calls, plus about 3,500 for set-up, plus
the kitchen screens' pulls, about 27,000 at 50 screens pulling every 3 s and on each signal (S2's run,
9.3), so about 80,000 calls in a 20-minute service: about 65 requests a second on average and more at the
peaks; about 40,000 till events. (With S1's pull every second it would have been about 110,000 calls, 90 a
second.) S4 measures it. (Corrected by S3a's run, 9.13: 80,736 calls, so the sum held, but its parts
did not: 38,309 kitchen pulls and 29,965 till events, and about 53 calls a second over a 25-minute run,
whose service lasts until the last guest leaves.)

**Report additions.** Per venue, `counts` gains online placed, turned away and failed at payment, and kiosk
orders, declined and paid at the counter, with each kiosk's mean and longest queue wait; `ids` the kiosk and
its card machine. `chain.totals` per channel.

**Done when.**

- `friday-small.json` (three venues with online and kiosk), seed 42, exits 0 twice on a fresh Friday stack
  with three processes.
- `friday-chain.json` exits 0 once at `--minutes 20` on a fresh Friday stack with three processes; its
  timings, calls and peak figures go in the history and estimates notes.
- `chain-small.json` and `s1-small.json` still exit 0, S1's plan hash unchanged (the new keys are left off
  a plan that has none, 9.3).
- No email sent: A10 passes at every venue, every guest email in the log failed for want of a key.
- Unit tests with faults put in: an online order missing, its total off, a failed demo payment placed, a
  kiosk decline that made a check, a kiosk check in the wrong channel, an email logged as sent; each gives
  exit 1. The kiosk queue: two overlapping orders on one kiosk are served one after the other.
- The boundary test passes with seven `shared/` files.

**Files.** `sim/lib/actors/online.mjs` and `kiosk.mjs` (new, the kiosk with its queue); `kitchen.mjs`
(online orders), `counter.mjs` (kiosk orders paid at the counter); `sim/lib/setup.mjs` (ordering settings,
menu times, card machines, kiosk pairing); `plan.mjs` (online and kiosk orders on forks of their own, and
their keys left off a plan that has none, so a scenario without them keeps its hash); `ledger.mjs`,
`reconcile.mjs` (A10 with the email log), `reconcileChain.mjs`; `sim/scenarios/venues/friday-*.json`,
`friday-chain.json`, `friday-small.json`; tests; notes as in S2, with `docs/claude/estimates.md` and
`docs/claude/OUTSTANDING.md` named in the pull request's title (shared).

**Commands.**

```
bash sim/scripts/stack.sh start fri --at 'friday 16:30' --processes 3
bash sim/scripts/stack.sh run fri -- node sim/run.mjs --scenario sim/scenarios/friday-chain.json --seed 42 --minutes 20
bash sim/scripts/stack.sh stop fri
```

**Estimate.** L, about 4.25 h (4 h before the attack round): online set-up and the guest 45 min; the
kiosk, its card machine, its queue and the counter's part 60; the kitchen's online orders 15; the ledger,
A10 (with the email log), A11 and the kiosk in A6 35; C2's channels 10; templates and scenarios 15; tests
20; runs 50 (friday-small twice, the 50-venue Friday about 30, the others again); notes 15.

### 9.5 S4: load mode, local

**Goal.** Run the chain harder than a Friday and see where the stack bends: a ramp, an arrival
multiplier, latency per route group, 429 and 5xx counts, events per second, sequencer conflicts, the
runner's own lag, and thresholds a scenario may set that fail the run.

**Stories.**

1. Route groups and latency: `http.mjs` puts every call's time into a histogram per group (fixed
   logarithmic buckets from 1 ms to 30 s): `widget`, `office`, `pos-events`, `pos-sync` (sync, config,
   checks), `kitchen-sync`, `card`, `pairing`, `order-api`, `reports` (reports and the forecast). p50, p95,
   p99 and max per group, in every run.
2. The arrival multiplier (`load.arrivals_x`, `--arrivals-x`): widget guests, walk-ins, counter, online
   and kiosk orders per venue times x, seeded as before (the plan hash changes and is reported). Floors
   for orders scale with it; booking floors do not (the room caps them). (Corrected in S4 part 3: the
   widget booking floor stays, but the walk-in floor is waived above x1, since at x2 the widget guests fill
   a small room before the walk-ins come and A2 failed on the plan alone; outstanding 278.)
3. The ramp (`load.waves`): venues start their service in waves, each wave `after_mins` real minutes after
   the first.
4. Rates and faults: accepted events per second per venue (mean, peak over 10 s) and for the chain; 429
   and 5xx per group and per minute; refused events by code; conflicts per venue; duplicate answers
   (network retries).
5. The runner measured: event-loop lag (`monitorEventLoopDelay` from `node:perf_hooks`, allowed for
   `sim/lib/load.mjs` only) and late starts (a party or order that began more than 2 s of real time after
   its moment).
6. The sampler (corrected in S4 part 3: as built it reads CPU from `/proc`, not `ps`, 9.16): `stack.sh run` samples each process's CPU and memory every 5 s with `ps` into
   `sim/.runs/stack-<name>/usage.csv`; `report.mjs` sums it up (peak and mean per process). Any API process
   whose memory (RSS) passes 512 MB is flagged by name: on the server PM2 restarts a worker there
   (`max_memory_restart: '512M'`, `ecosystem.config.cjs`), so it would have been restarted mid-evening
   (added in the attack round).
7. Thresholds and L1 to L3; calibration runs set `friday-chain-load.json`'s thresholds.
8. `extends` in the scenario loader (added in the attack round: `sim/lib/scenario.mjs` has none today).
   A scenario may name one other scenario file to start from; its own keys replace the other's, `load` is
   its own, and `scenarioProblems()` checks the result as a whole (one level only, no loop, the file inside
   `sim/scenarios/`).
9. `--venue-address` (added in the attack round, Q8): every device of a venue (tills, counter, kitchen
   screen, kiosk) sends the venue's one address, as behind a venue's router on the server, so a busy
   venue's devices share one allowance of 200 a minute per process. Pools (9.3 step 4) do not apply to
   them in this mode; the report says how close each venue came.

**Scenario shape.**

```json
{
  "name": "friday-chain-load",
  "extends": "friday-chain.json",
  "load": {
    "arrivals_x": 2,
    "waves": [ { "venues": 10, "after_mins": 0 }, { "venues": 20, "after_mins": 2 }, { "venues": 20, "after_mins": 4 } ],
    "thresholds": {
      "p95_ms": { "pos-events": 400, "widget": 600, "order-api": 800, "kitchen-sync": 300 },
      "max_5xx": 0, "max_429": 0, "max_refused": 0, "max_runner_lag_p99_ms": 100
    }
  }
}
```

The numbers are placeholders until the calibration. (Corrected in S4 part 3, 9.17: the scenario as built has
no `arrivals_x`, since at x2 every API process passed 512 MB (outstanding 283), and its thresholds are about
twice the `--minutes 10` run's figures: `pos-events` p95 1,000 ms, not 400, as no x1 run came under 500 ms
(outstanding 281).) A7 stays strict: a run meant to find where the stack
bends is expected to exit 1 and is read for its figures (the report is written whatever the exit).

**Report additions.** `load: {groups: {name: {count, p50, p95, p99, max, s429, s5xx}}, per_minute,
events_per_sec: {chain, venues}, refused_by_code, conflicts, duplicates, runner: {lag_p99, lag_max,
late_starts}, usage: {process: {cpu_peak, rss_peak, over_512mb}}, venue_address: {venue: peak_per_min},
thresholds}`; S2's `actors` gives each actor's busiest minute.

**Fit.** Three API processes, Postgres, Redis and the runner on 4 cores; memory in total is not the limit
(an idle API process about 290 MB, measured), but one process past 512 MB is (story 6). CPU is: the
calibration finds the arrival rate the box takes. A busy template uses two tills, and S2's address pools
keep every simulated address under 150 a minute, so outside `--venue-address` a 429 means an actor's
calls were planned too low, and `actors` names it; each actor is pinned to one process, which is stricter
than the server (D-c). (Corrected in S4 part 3, 9.17: CPU was not the limit at x1 or x2, where the service
used one to two cores of four; device events waited on each venue's sequencer lock and the database
connections instead (outstanding 281), and memory was: at 50 venues an API process reached 361 to 505 MB at
x1 and 644 to 699 MB at x2 (283). Only at x3 was the computer itself the limit. And a 429 can come from a
route's own limit below the 200 a minute, which the pools do not plan for: a kiosk's card payments at x3,
outstanding 285.)

**Done when.**

- The calibration, cut in the attack round to what the estimate can hold, each on a fresh three-process
  Friday stack: `friday-chain` at `--minutes 20` (x1, S3a's run again as the baseline), at `--minutes 10`
  (x1), at `--minutes 10` with `--venue-address`, at `--minutes 10 --arrivals-x 2`, and at `--minutes 5
  --arrivals-x 3` (the run expected to bend). Each report holds L1's figures; where the stack bends (p95 of
  `pos-events` past 500 ms, a 5xx, a 429, a process past 512 MB, or L3 failing) is recorded in the history
  and estimates notes, with each run's real time from start to report.
- `friday-chain-load.json` with thresholds from the calibration exits 0 (one run at `--minutes 10`).
- L2 and L3 shown failing without more runs: a unit test re-checks the passing run's recorded report with
  one threshold made too tight and gets exit 1 on L2 alone; the x3 run shows L3 failing and L2 marked as
  not the server's, or, if the runner kept up there, a unit test over recorded lag figures shows it.
- Peak memory of every process together stays under 8 GB, none is killed, and any process past 512 MB is
  named in the report.
- Unit tests: percentiles from the histograms, thresholds, events per second, `extends` (and its
  refusals: a loop, a second level, a file outside `sim/scenarios/`); the boundary test with
  `node:perf_hooks` for one file.

**Files.** `sim/lib/load.mjs` (new); `sim/lib/http.mjs` (the histograms, `--venue-address`), `plan.mjs`
(multiplier, waves), `scenario.mjs` (`extends`, with its own `scenarioProblems()` checks), `chain.mjs` (the
waves start), `report.mjs` (`load`, the usage summary, the 512 MB flag), `sim/scripts/stack.sh` (the
sampler); `sim/scenarios/friday-chain-load.json`; `sim/test/load.test.mjs`, `scenario.test.mjs`,
`boundary.test.mjs`; notes, with `docs/claude/estimates.md` and `docs/claude/OUTSTANDING.md` named in the
pull request's title (shared).

**Commands.**

```
bash sim/scripts/stack.sh start load --at 'friday 16:30' --processes 3
bash sim/scripts/stack.sh run load -- node sim/run.mjs --scenario sim/scenarios/friday-chain-load.json --seed 42 --minutes 10
bash sim/scripts/stack.sh stop load
```

(Corrected in S4 part 3: this ran the load scenario with `--arrivals-x 2`; it runs at x1, since x2 takes
every API process past 512 MB, 9.17.)

**Estimate.** L, about 5 h (M, 3.5 h before the attack round, whose 75 minutes of calibration could not
hold the runs it listed): route groups and histograms 20 min; multiplier and ramp 25; rates, faults and
the runner's lag 25; the sampler with the 512 MB flag 20; thresholds and L1 to L3 15; `extends` 15;
`--venue-address` 10; tests 20; calibration runs 130 (six runs, about 65 minutes of service and about 8
minutes each of a fresh stack, the 50-venue set-up and the read-back, plus one rerun); notes 20. The
estimates row logs each run's real time. (As run in S4 part 3: six runs, the five of the calibration and the load
scenario's, took about 99 minutes from command to report, with no rerun; a 50-venue run's bookings and
read-back are 1.5 to 6 minutes of it, more at x2 and x3 than the 8 minutes each allowed, 9.17.)

### 9.6 The CI job (only if the owner asks)

**An addition, not one of the owner's asks** (changed in the attack round). The owner asked for a chain, a
Friday and load (9.1); this job is none of them. It was S1's outstanding 225, and it would change how other
areas' pull requests are seen, putting a job whose outcome can vary from run to run (D6) beside every till,
ordering, kiosk and bookings change. So it is built only if the owner says so, after S4, and then as
advisory: a workflow of its own that is not a required check, so a red run shows on the pull request and
blocks no merge. Whether it ever becomes required is his call once it has a record of passing; if it does,
that pull request adds a line on reading a failed simulator run to the till, ordering, kiosk and bookings
area notes (until then the job's own summary links to sim's notes, and no other area's notes change).

**Goal.** CI runs the simulator's unit tests on every pull request and its small scenarios on the ones
that touch it, the code under its doors or the database.

**Stories.**

1. `ci.yml`, the shared tests job: `node --test sim/test/*.test.mjs` (no services: the unit tests make no
   requests, and they do not vary). With it the boundary test's cap is a CI failure, so S3b raises it in
   its own PR.
2. `.github/workflows/sim.yml` (new): on `pull_request` with `paths` `sim/**`, `shared/**`, `migrations/**`,
   `api/src/**` and `scripts/test-env.sh`, and on `workflow_dispatch`. (Widened in the attack round: the
   first list named nine route and service files and missed the routes the set-up, host and reconcile steps
   call (`bookings.js`, `venues.js`, `schedules.js`, `menus.js`, `menuTimes.js`, `rota.js`, `cardSetup.js`,
   `salesForecast.js`, `reports.js` and more), the `shared/` files the simulator imports and every
   migration. Nearly every pull request touches one of these, so the job runs on most; at 8 to 10 minutes
   and advisory, that is the price of not missing a door.) Postgres 16 and Redis 7 service containers as
   in the API tests job. The job sets `PG_ADMIN_URL` to the service's admin address (`scripts/test-env.sh`
   reads it), `PGHOST=localhost` and `PGPORT=5432`; `local-api.sh` checks Postgres and Redis over TCP (9.3,
   S2's change), since the runner's own Postgres is not started, so a socket check fails, and `redis-cli`
   need not be there. Then `local-api.sh start`; the real clock; `s1-small.json` and `chain-small.json` at
   `--minutes 2`; both reports kept as the job's artifacts; a non-zero exit turns the job red. About 8 to
   10 minutes.
3. Notes: infra's area notes (the job), sim's (how to read a failed run: the seed, run id and ids in the
   report, D6's "a run repeats its plan, not its outcome").

**Done when.** A pull request touching `sim/` runs both scenarios to exit 0; one touching none of the
paths (only `admin/`, say) skips the job; the shared tests job runs the sim unit tests; the job is not in
the branch's required checks.

**Files.** `.github/workflows/ci.yml` (one step), `.github/workflows/sim.yml` (new); `docs/claude/areas/infra.md`
and `sim.md`; a changelog file. Its own small PR (infra; shared, named in the title).

**Estimate.** S, about 1 h: the workflow 25 min; a CI round trip 20; fixes and notes 15.

**As built (18 Dec 2026).** The owner asked for it, and chose the unit tests on every pull request and the
scenarios nightly on main and by hand (`workflow_dispatch`), not on pull requests: a run whose outcome can
vary stays off other areas' pull requests, and a nightly record shows whether it is steady. Story 2's
`pull_request` paths are not used, so the opening's "a red run shows on the pull request", the Goal's
scenarios on pull requests and the Done when's pull-request runs do not apply. Done means: a Run workflow on
main runs both scenarios to exit 0, the shared tests job runs the sim unit tests, and `sim.yml` has no
`pull_request` trigger. The job sets `PG_ADMIN_URL` and `REDIS_BASE_URL` only: `local-api.sh` starts
`test-env.sh` and the API under `env -i` and every `psql` it runs names a full address, so `PGHOST` and
`PGPORT` would reach nothing. The rest is as written, with the reports and the API's log kept as the
artifact `sim-reports` (14 days), a job summary with each scenario's seed and run id, and the schedule at
05:17 UTC, after the venue's trading day turns all year and far from its midnight.

### 9.7 The named checks

A1 to A7 run per venue from S2 (section 5). A8 and A9 stay S1's wave checks; each v3 wave's own acceptance
is its "Done when" list.

| Check | Level | From | Passes when |
|---|---|---|---|
| A1 to A7 | each venue | S1, per venue from S2 | As in section 5, on the venue's ledger, read-back and calls; A1 against the chain's shared menu |
| A10 Online | each venue | S3a | Every order placed is in `GET /api/orders?venue_id&date&include_unpaid=1` with the ledger's lines, total and VAT (quantity times the scenario's price; VAT by `vatIncluded()`), `completed`, paid by the planned method; a failed demo payment left no placed order, no kitchen order and no sale; each placed order reached the kitchen once as `web-<id>` and was finished once; no order is in a check or the Z; every email is at `sim.invalid`; and nothing was sent (changed in the attack round, D-g): the email log's totals by status (`GET /api/email-monitoring/summary?venue_id&days=1`, whose `local` counts the tenant's whole log) hold no `sent`, the `failed` count is reported (each guest email fails at the provider step for want of a key), and the latest rows (`GET /api/email-monitoring/log?limit=500`) are all to `sim.invalid` addresses; the floor (`min_online_orders`, `max_online_turned_away`), where only `slot_unavailable` is a turn-away |
| A11 Kiosk | each venue | S3a | Every kiosk order is a closed counter check from the kiosk with the ledger's lines and total; a card order has one `card_integrated` payment naming an approved attempt for its amount (each attempt read by id as the kiosk: a kiosk may call only its listed routes, `posApi.js:178`); a decline not retried left no check; a counter-paid order was closed by the counter's cash payment; the floor (`min_kiosk_orders`) |
| C1 Chain set-up | chain | S2 | One tenant; `GET /api/venues` holds exactly the N venues made, with their names and slugs; one tenant-wide menu, published, named by every venue's stream; every tenant-level call answered as expected |
| C2 Group figures | chain | S2 (kiosk and online channels from S3a) | Per venue, the ledger equals the forecast reader's channels (till: table and counter checks; kiosk: kiosk checks; online: orders placed) and the reports engine's sales, checks and covers (`till.checks`) and cash expected (`till.days`); each reader's group total equals the sum of the ledgers; till and kiosk `final` or `so far` at every venue, anything else fails (corrected in S2: v3 asked for `final`, but on the venue's trading day the reader marks every channel `so far`, even after the day is closed, `channelSalesSvc.js` about line 394, and every run reads the day it sells; `final` waits for days back to back, outstanding 261) |
| C3 Every venue | chain | S2 | Every venue passed A1 to A7 (and A10, A11 from S3a); the report names each venue that did not. No floor (S2's review round: `expect_chain` is refused) |
| K1 Clock | run | S2 | Each base's clock within 5 s of the runner's at the start and the end. With a `clock` (a Friday stack, the same-day service date): per venue, the service date of the bookings equals the business date of the day closed, and that date is on the weekday asked. Without one (the real clock, S1's next-open-day date): per venue, the bookings are on the venue's next open day after `booked_on`, the venue's calendar date when they were made, and the business date of the day closed is `booked_on`, or the day before when the run started before the trading day turned at 04:00 (`early_hours`, the trading-day warning); the report gives the dates (corrected in the attack round: v3 asked for the two dates to be equal on every run, which no real-clock run can meet; corrected again in S2's review round: K1 took the next open day after the business date, so every real-clock run started between midnight and 04:00 failed). With a `clock`, a server whose clock reads before 04:00 at the venue is refused at the start (exit 2): its sales would land on the day before |
| P1 Processes | run | S2 | Every base answered the probe and `/api/health` with 200 at the end and served calls; with two or more, each venue's till and kitchen screen were on different bases and that venue's A5 passed (from S3a also A10: an online order placed on one base reached a kitchen screen on another; a venue whose placed online orders were all on the kitchen screen's base is named on P1's row as `online_not_tried`, not failed, 9.14); with three or more, each venue's till and counter were on different bases too, so the sequencer's locks were tried across processes (with two, the counter shares the kitchen screen's base) |
| L1 Load figures | run | S4 | Every figure in `load` was gathered (always ok otherwise) |
| L2 Thresholds | run | S4 | Each threshold the scenario sets is met; with none set, skipped |
| L3 The runner kept up | run | S4 | The runner's event-loop lag p99 is under 100 ms and under 1% of parties and orders started late; when it fails, the report says the run measured the runner, and L2's failures are marked so |

### 9.8 Estimates

Made before the build, as `docs/claude/estimates.md` records them, and revised by the attack round (9.10).
S1 was estimated at M, about 3 h, and took about 44 min to build and 18 to fix, so these may well come in
under; run time sets a floor that does not shrink (about 40 min of runs in S2, 50 in S3a, 130 in S4, 10 in
the CI job). Each wave's estimates row logs every run's real time. (As run, S4's runs took about 2 h: 12
minutes in part 1, 7 in part 2 and about 103 in part 3, its six 50-venue runs and one check of
`chain-small.json` at x2, 9.17.)

| Wave | Size | Estimate | Of which runs |
|---|---|---|---|
| P0 | S | about 0.5 h | none |
| S2 | L | about 5.25 h (was 4.5) | about 40 min |
| S3a | L | about 4.25 h (was 4) | about 50 min |
| S4 | L | about 5 h (was M, 3.5) | about 130 min (was 75) |
| The owner's asks (P0 to S4) | | about 15 h (was 12.5) | about 3.7 h |
| CI, only if asked | S | about 1 h | about 10 min (one CI round) |

### 9.9 Risks, and what v3 leaves for later

**Risks.**

- The faked clock. Only a fixed offset is safe (D-a), written with its own sign (`-3600s`, never
  `+-3600s`, which libfaketime ignores without a word), and checked after start. Redis is on the real clock
  (nothing reads its time today: a new Lua script calling `TIME` would split the clocks). `LD_PRELOAD`
  passes to every child, the PDF service's Chromium included. Linux only. A Friday stack's clock runs on
  at real speed, so a run that starts late finds guests' early slots gone (the runner warns).
- A compressed Friday is Friday's trading day, not Friday's hours: the server sees the evening in a few
  minutes. Only S5's `--real-time` (4.5 hours) puts sales in their half hours (9.1).
- Keys and the server: a launcher that passed its shell on would hand the API a developer's mail or model
  key, and the live machine holds the repo; D-a rules 6 and 7 close both, and S2's done-when tries them.
- Several processes: rate limits and caches per process (D-c); 29 connections each; every process runs
  every job worker. The `pos.config` debounce is per tenant within the process that served the write: one
  write gives one `pos.config` per venue (broadcast once, carried to the other processes' sockets by the
  Redis relay), whatever N is; writes served by different processes within the same second each send
  their own (corrected in the attack round: v3 said 50 venues hear N signals for one write). Each actor is
  pinned to one process, stricter than PM2 and nginx on the server, which spread one client's calls over
  every worker (D-c).
- A chain: pairing must come after every office write (D-b, set-up step 3); the set-up route reads every
  venue's stations each time (`sharedPlaces`, `posSetup.js:588-617`), small but growing with N squared;
  the read-back caps (500 checks, 800 kitchen orders per call) bound a venue's plan; the address plan holds
  100 venues of 600 addresses (9.3 step 4).
- Compression and the rate limit: speeding a service up multiplies every actor's calls a minute; address
  pools (9.3 step 4) keep each simulated address under 150 a minute, and `actors` in the report shows each
  one's busiest minute. A pool is a simulator's device, not a server's: `--venue-address` (S4) shows the
  other side, a venue's devices sharing one address as behind its router.
- Online orders: one advisory lock per venue and day (`orderSvc.js:745`) places them one at a time, the
  live menu loaded inside it, so a busy venue's `/order-api` latency is the lock's (Q9); only
  `slot_unavailable` is a turn-away, or a run passes with every guest refused (the S1 lesson); online status
  moves and kitchen hand-offs happen after the reply, so reads poll; an unpaid demo order holds its slot for
  30 minutes until the sweep; guest emails are made and must fail for want of a key (A10).
- The kiosk: a test card machine takes one payment at a time (409 `busy`), so each kiosk has its own and
  serves one guest at a time (a queue, S3a story 5); card attempts are limited to 60 a minute per device
  (`posApi.js:773`), which a sped-up kiosk at x3 stays under; the server does not check kiosk prices (Q6).
- Load on four cores: the runner may bend before the API (L3); a 429 may come from the simulator's address
  plan; 50 venues mean about 250 sockets. One API process past 512 MB would be restarted on the server
  (S4 flags it).

**Later** (filed by S2 in `docs/claude/outstanding/sim.md` at the next free numbers after the highest in the
folder, 231 today; changed in the attack round from numbers 260 to 266 reserved in advance. Filed by S2 as
260 to 267, as another branch was taking 231 upward: S3b is 227 rewritten, the Friday job is folded into
225, and 266, more than one kitchen screen a venue, and 267, a template that can miss its walk-in floor, are
S2's own):

- **S3b**: till extras, the second oracle, integrated card on the till, loyalty, vouchers, deliveries, rota,
  the hub offline, the scenario library (227's list less online and the kiosk; 227 is rewritten to say so).
- **A shared kitchen flow**: a chain on one shared kitchen flow (Q7).
- **A Friday job in CI, nightly**: faketime and Postgres binaries on the runner itself; a `--real-time`
  Friday now and then. Not a new item: folded into 225, which S2 rewrites as the CI wave's item.
- **Days back to back** on one stack: a jump to Saturday through a shared faketime file (processes
  disagree for up to the file cache, about 10 s; never a jump backwards).
- **Rate limits across processes** (Q8): a finding for core if S4 shows it matters, with what
  `--venue-address` shows.
- **The online order lock** (Q9): a finding for ordering if S4 shows it.
- **Friday runs on a Mac**: through a Linux container. `stack.sh` is Linux only in every mode; on a Mac only
  the real-clock path (`local-api.sh`) works today (corrected in S2's review round, outstanding 264).
- **A round-robin mode** (added in the attack round): each call to the next base, as PM2 and nginx spread
  a client on the server, beside the pinned mode (D-c).

### 9.10 The attack round (16 Dec 2026)

One attack on v3 (section 9 as first written): 27 findings, 16 "should" and 11 nits, from two lenses
(feasibility F1 to F14; the rules R1 to R7 and N1 to N6). Each was checked against the code before it was
taken. None was refuted: every claim held where it pointed (the negative offset was measured here, the rest
read in the code; `redis-cli` on a CI runner was not checked, and the fix makes it moot). Most were taken
as proposed; F4 and R1 were widened, F8 and R6 took one of the two ways each finding offered, and R5 was
taken in part. Four pairs are one finding seen from both lenses (F2 and R4, F5 and N1, F6 and N2, F10 and
N5). Two more things were found while checking and are listed below the table.

| Finding | Kind | Decision |
|---|---|---|
| F1 A chain of one would fork the seed (`42:v0`) and hash a different shape, so S1's plan hash would move | should | Taken: two paths (9.3, the plan). A scenario without `chain` keeps `buildPlan(s, seed)` and `planHash()` over the bare plan, wrapped only after hashing; S3a's new keys are left off a plan that has none |
| F2 K1 asked the booking date to equal the business date on every run; on the real clock bookings are always for the next open day | should | Taken: the equality only with a `clock`; on the real clock K1 checks the bookings are on the next open day and reports both dates (9.7, section 6) |
| F3 Two kiosk guests overlapping on one kiosk get 409 `busy` from its card machine, an unexpected answer | should | Taken: one guest at a time per kiosk, a queue in `kiosk.mjs`, the wait recorded, a unit test (S3a story 5) |
| F4 One auditor address reading 190+ checks, and a kitchen screen polling every second, pass 200 a minute under compression | should | Taken, and widened: check states read by up to six auditor addresses paced at 150 a minute; the kitchen pulls as the real app does (on its socket's signal and every 3 s, not every second); the online office side has its own actor; address pools for any actor planned past 150 a minute; each actor's busiest minute in the report (9.3 steps 4 and the read-back, S3a story 3) |
| F5 `local-api.sh` checks Postgres on the local socket and needs `redis-cli`; on a CI runner both fail | should | Taken: checks over TCP (`pg_isready -d "$PG_ADMIN_URL"`, Redis by `/dev/tcp`), `PGHOST` and `PGPORT` set in the job; `local-api.sh` is in S2's files (9.3, 9.6) |
| F6 The CI paths filter missed routes the set-up calls, the `shared/` files the simulator imports and the migrations | should | Taken: `sim/**`, `shared/**`, `migrations/**`, `api/src/**`, `scripts/test-env.sh` (9.6) |
| F7 `FAKETIME=+<n>s` with a negative n is `+-Ns`, which libfaketime ignores | should | Taken: measured here (`+-3600s` left `date` on the real time, `-3600s` moved it back an hour); the sign written as `fake-clock-run.sh` does, and the launcher checks `date`, Postgres and each API read the target within 5 s (D-a rule 1) |
| F8 S4's 75 minutes of calibration could not hold the runs it listed | should | Taken another way: the matrix cut to six runs (20 and 10 minutes at x1, 10 with `--venue-address`, 10 at x2, 5 at x3, the load scenario), the too-tight threshold and L3's failure shown by unit tests over recorded reports, calibration re-estimated at 130 minutes; S4 is now L, about 5 h (9.5, 9.8) |
| F9 Keep-alive does not pin a client to one PM2 process; S4 checked only total memory | should | Taken: pinning stated as a choice stricter than the server; also corrected that PM2 cluster runs every worker on one port, not consecutive ports; a round-robin mode is for later; any process past 512 MB is flagged (D-c, S4 story 6) |
| F10 The stack's API command and environment were not written down | nit | Taken: the exact command from `api/` with the test loader, never `src/preload.js`, and the full variable list (9.3, the stack) |
| F11 1,000 addresses a venue run past the third byte from venue 64, but chains of 100 are allowed | nit | Taken: 600 a venue (100 venues end at 60,599), the block laid out, and `scenarioProblems()` refuses guests that do not fit (9.3 step 4) |
| F12 The traffic sum counted the kitchen's polls twice | nit | Taken: about 10 calls a party once polls and set-up are out of S1's 714; with the kitchen's new pull, about 80,000 calls in 20 minutes, about 65 a second (S3a) |
| F13 "50 venues hear N signals for one write" misdescribed `posNotify.js` | nit | Taken: one `pos.config` per venue per write, whatever N; writes on different processes within a second each send their own (9.9) |
| F14 With two processes the counter sat on the till's process | nit | Taken: the counter on (n + N - 1) mod N, so with two it shares the kitchen screen's; P1's cross-process sequencer check needs three (9.3 step 5, 9.7) |
| R1 Only "no mail key" in the stack stood between online orders and real mail; `local-api.sh` passes its shell on; A10 checked addresses only | should | Taken, and widened: both launchers start the API under `env -i` with a list of their own, so no mail, model, Apify, Square or Auth0 management key from the shell reaches it, `EMAIL_FROM` at `sim.invalid`, never `src/preload.js`; A10 requires no `sent` in the email log; D-g says plainly that 221's "flag first" is replaced (D-a rule 6, D-g, 9.7) |
| R2 Nothing stops the launchers on the live server, which holds the repo | should | Taken: both refuse, exit 2, on `/home/ubuntu/app`, an `api/.env` with `NODE_ENV=production`, or a PM2 app named `macaroonie-api`; README and Docs say "never on the server" (D-a rule 7) |
| R3 Several places still said S2 brings the server clock, the simulated-tenant flag and headless tokens | should | Taken: this document's two lines corrected now (D3, Q1); S2's notes step relabels outstanding 222 to 224 to the Deployed wave, rewrites 225 and 227, and corrects the area notes' entries at lines 18, 30 and 37 and the Docs page's line 135 (9.3, Files) |
| R4 The same as F2 | should | Taken with F2 |
| R5 The CI wave is outside the owner's three asks and would gate other areas' pull requests on a job that can vary | should | Taken in part: the job waits for the owner's word, and if built is advisory (not a required check), not `continue-on-error`, which would hide a red run. The lines in the till, ordering, kiosk and bookings notes wait until the owner makes it required: until then no other area's notes change (rule 29), and the job's summary links to sim's notes (9.6, D-f) |
| R6 `--real-time` was built in S2 with no acceptance run | should | Taken another way: moved to S5, which needs it; S3a's slot times with it (section 4, 9.3, D-d). An acceptance run of 4.5 hours did not fit S2 |
| R7 Nowhere said in plain words what the 50-venue Friday will and will not prove | should | Taken: "What you get, and what you don't" in 9.1 |
| N1 The same as F5 | nit | Taken with F5 |
| N2 The same as F6 | nit | Taken with F6 |
| N3 The intro said every wave changes only the sim area's files, but each edits two shared notes files | nit | Taken: the intro, section 4 and each wave's files name `docs/claude/estimates.md` and `docs/claude/OUTSTANDING.md` for the pull request's title (rule 30) |
| N4 Outstanding 260 to 266 were reserved ahead; 262 overlapped 225 | nit | Taken: the later items are named, filed by S2 at the next free numbers (231 today); the nightly Friday job folded into 225 (9.9) |
| N5 The same as F10 | nit | Taken with F10 |
| N6 `friday-chain-load.json` uses `extends`, which the loader lacks and S4's files left out | nit | Taken: `extends` in `scenario.mjs` with its own checks, in S4's stories, files, tests and estimate (9.5) |

**Found while checking** (not in the attack's list):

- PM2 cluster mode runs every API worker on one port, not on consecutive ports as D-c said; corrected with
  F9.
- On the server a venue's devices usually reach the API through the venue's one router, so the 200 a
  minute is shared by a venue's devices on each process; D10's reason ("real devices arrive one address
  each") was wrong. D10 is corrected, Q8 says so, and S4 adds `--venue-address` to measure a busy venue
  that way.

### 9.11 The review round after S2 (16 Dec 2026)

One review of S2 as built, three lenses (correctness, safety, the people who run it): 20 findings, all
confirmed, none without a verdict. Each was checked against the code again before it was fixed, and fixed
in one round. Two pairs are one finding seen from two lenses (`local-api-stop-no-kill` and R7, R4 and
P5). Two were not taken in this round, for the reason given: each changes a file outside the sim area's.

| Finding | Kind | Decision |
|---|---|---|
| K1-early-hours: K1 failed every real-clock run started between midnight and 04:00 at the venue (S1 only warned then); a stack started before 04:00 passed the probe with its sales on the day before | should | Taken: `ready()` records `booked_on` (the venue's calendar date when the bookings are made) and `early_hours` (the trading-day warning applied). K1 wants the bookings on the next open day after `booked_on`, and the business date `booked_on`, or the day before it in the early hours; the warning stays in the report. `scenarioClockProblem()` refuses a venue time before 04:00 (`DAY_STARTS_AT`) with the command to start later. Unit tests for both (9.7) |
| C3-floor-dead: `expect_chain.venues_ok` could change no outcome | nit | Taken the first way: the floor, its check and `venuesOkFloor()` are gone, and C3 gives one mismatch per failing venue. A scenario or template that holds `expect_chain` is refused with the reason. The examples in 9.3 and 9.4 corrected |
| local-api-stop-no-kill, and R7 (the same): `local-api.sh stop` said stopped after 5 s whether or not the API had exited | nit | Taken: it waits 10 s after SIGTERM, then sends SIGKILL and waits up to 5 s more. A process still alive keeps its pid file, and stop says so and exits 1. Tried with an API that ignores SIGTERM: stopped by SIGKILL in 12 s, exit 0, pid file gone |
| R1: a stack's cluster was found by its name alone, so `stop` from another checkout removed it | should | Taken the second way: `/tmp/sim-stack-<name>-<hash>`, the hash six hex digits of the checkout's real path (the socket path stays short); the upload and private folders carry it too (9.3). Tried from a copy of `sim/scripts` while stack s2f ran: its `status` said no stack (exit 3), its `stop` touched nothing, and s2f still answered |
| R2: `stop` removed the folders that `uploads` and `private` named in the caller's shell | should | Taken both ways: every state variable is cleared before the state file is read, and the two folders are removed only when their paths end in the stack's own names. Tried: with both set to scratch folders, `stack.sh stop s2rz` (no such stack) exited 0 and both folders stayed |
| R3: the APIs answer on every interface, with the test sign-in | should | Not taken in code: the listen address is in `api/src/server.js`, core's file. Reported as outstanding 268 (an optional `HOST`, default `0.0.0.0`, that `sim_api_env` would set to `127.0.0.1`). D-a, the README and the Docs section now say to run the simulator only on a trusted machine and network. Done 18 Dec 2026: `HOST` in core's settings, `HOST=127.0.0.1` in `sim_api_env` |
| R4, and P5 (the same): the `OUTSTANDING.md` row for sim lists only 220 to 230 | should | Not taken in this round: its commit names only `docs/claude/estimates.md` beside the sim area's own files, and the index is shared. The row waits for S2's pull request, which adds 260 to 268 and names `docs/claude/OUTSTANDING.md` in its title (9.3 Files says so) |
| R5: `sim_pid_is` matched any `src/server.js` or `redis-server`, so a stale pid file could stop another process | nit | Taken: `sim_api_pid_is` wants `TEST_RUN=<run>` in the process's environment (the name for `local-api.sh`, `stack_<name>` for a stack) and its working folder this checkout's `api/`; `sim_redis_pid_is` wants the stack's state folder as the working folder (Redis starts with `--dir` there). Without `/proc` (a Mac) it falls back to `ps -E`. Tried with a decoy named `node /elsewhere/other-app/src/server.js` under a pid file: stop said not running and left it alone |
| P1: the README and outstanding 264 said a stack without `--at` works on a Mac | should | Taken: `stack.sh` is Linux only in every mode; on a Mac only `local-api.sh` works (README, outstanding 264, 9.9) |
| P2: an unknown option or `--help` crashed with a stack trace and exit 1 | should | Taken: `--help` (`-h`) prints the usage and exits 0; an unknown option exits 2 with the reason and the usage |
| P3: on exit 2 the reason went only to stdout, and `--out` kept an earlier report | should | Taken: the reason also goes to stderr, and the exit-2 JSON is written to `--out`, so no earlier report is left looking current. The README says where the reason is |
| P4: the S2 estimates row had ten cells under nine columns | should | Taken: one Notes cell ("Part 2's runs:"), a closing pipe, "; Part 2:" between the parts; the consolidated pass and this round added |
| P6: the area notes and outstanding 220 said CI runs the sim tests from S2 | should | Taken: both now say the never-list and the cap run only where sim's tests run, locally until the owner asks for the CI wave (225) |
| P7: a Friday stack's closing hint ran S1's scenario, and nothing said a Friday run must start before 17:15 | nit | Taken: with `--at` on a Friday the hint runs `friday-small.json` and says to start before 17:15 at the venue; the README, the Docs step 3 ("with a scenario that has a clock, today") and `friday-small.json`'s about say so |
| P8: the README named none of the stack's prerequisites but libfaketime | nit | Taken: a prerequisites paragraph (Postgres server binaries, psql, redis-server, node, curl, the postgres user when run as root, libfaketime and GNU date, with the apt line); the missing-library message names `SIM_FAKETIME_LIB` |
| P9: the Docs report block showed S1's shape for every run | nit | Taken: the block lists `kitchen_pulls`, `kitchen_signals`, the mismatch's `venue`, `failed` and the venue dates, and a paragraph says what the top level holds for a chain; `runChecks` in the test list; D-a to D-g in the intro |
| P10: the Docs and `small.json` said two small and one busy, and walk-ins whatever the plan | nit | Taken: each template drawn by weight (seed 42 gives busy, busy, small), and walk-ins find a table on almost every plan (outstanding 267). The plan hashes are unchanged |
| P12: a failed run's last line gave only counts | nit | Taken: `failed` in the report (9.3), and a last stderr line such as `failed: A2 at v01, v03; C3 at v01, v03. Read mismatches (check, what, expected, actual, venue) in the report, then the API logs (<path>)`. The README says where the logs are |

**Found while fixing** (not in the review's list): once `expect_chain` left the keys a template may not
hold, a template holding it would have been read without a word; it is refused with the same reason.

### 9.12 S3a part 1 as built: online collection orders (16 Dec 2026)

S3a is built in two parts: this one is 9.4's stories 1 to 4 and the online half of 6; the kiosk
(stories 5 and its half of 6), story 7's committed Friday scenarios and the 50-venue run come in part
2. Where part 1 differs from 9.4 or 9.7, or settles something they left open:

| Where | As built | Why |
|---|---|---|
| Story 1 | Online ordering is set up only at a venue whose scenario has `guests.online` (`hasOnline()`); every earlier scenario makes the same calls as before. On a Friday stack only the clock's weekday gets the scenario's windows (`weekday % 7`, the settings' day 0 is Sunday); the other days have none | A venue with no online guests has nothing to check; the clock never leaves its one day |
| Story 1 | `max_orders_per_slot: null`, `max_days_ahead: 0`, `min_order_pence: 0`, tips off, lead time and slot length from `ordering` (15 and 15 by default) | Every key is sent (the body is replaced whole); none of these is tried yet (outstanding 269) |
| Story 2 | The guest always posts its order; the slots read records whether `asap` was offered but does not decide | The only turn-away is the server's 422 `slot_unavailable`, as 9.4 says; holding the slots answer against the outcome is outstanding 272 |
| Story 3 | The order-api answer has no order id, so the office finds it by token in `GET /api/orders?venue_id&include_unpaid=1`. It waits for the simulator's own record of the kitchen finishing the order (the cook time on the fast clock plus 60 s) before polling for `ready` every 2 s for 30 s. The office actor sits at place 8 of the venue's block | `ready` follows the bump, so polling before it would only spend the 30 s |
| Story 4 | The kitchen screen matches a `web-<uuid>` order to the guest's record by its number (unique per venue and service date); one it cannot match yet (the guest has no answer) waits for a later pull | The kitchen order carries the number, not the guest's token |
| Story 6 | Online orders sit in the ledger beside the checks (`addOnline()`, `expectedOnline()`), never in `expectedDay()` | The Z reads checks only |
| A1 | Also the ordering settings read back: on, both methods kept, auto accept, the Collection type, the venue's stream, the menu online | 9.4 story 1 asks for the read-back; A1 is the set-up check |
| A10 | As 9.7, with the list read per service date. Also: no order the simulator did not place, each order read whole with one succeeded payment by the planned gateway (cash or card terminal for pay at the venue, demo otherwise), and an online order's id or `web-` id never a check (an order made a check also fails A3). The email totals and the newest 500 log rows are the tenant's, so every venue reads and reports the same (`group_wide`; outstanding 270) | The summary route counts the whole tenant's log although it asks for a venue |
| C2 | The online channel per venue equals the orders placed, the venue's total is till plus online, the group's online channel is the sum, and every online order is on the venue's closed day | 9.7 names the channel; the date ties it to the day the till closed |
| C3 | "passed A1 to A7 and A10" | A10 joins the per-venue checks |
| P1 | With two or more bases, a venue with online orders placed had one placed on another base than its kitchen screen, and its A10 passed. (Changed in the review round, 9.14: online guest 1 is pinned off the kitchen screen's base, and a venue whose placed orders all sit on that base is named as not tried, not failed) | As 9.7 |
| Report | Per venue `counts.online_*` (placed, turned away, failed payment, not placed, completed, finished by the kitchen, by method, total) and `emails`; `plan_size.online`; `chain.totals` ledger `online_orders`, `online` and forecast `online`. Each only when online orders are planned, so an earlier report keeps its shape | 9.4's report additions |
| Plan | `plan.online`: per order on `fork('online:' + i)`, its moment, basket, method, how it is paid at collection or whether the demo payment fails, its cook time and how the kitchen finishes it; the key is left off a plan without online guests | S1's hash `4a3f0097be87d860` and chain-small's `5325ad4512978b5f` unchanged |
| Done when | Part 1's proof is a scratch copy of `friday-small.json` with 8 or 12 online guests a venue (not committed), once on a fresh Friday stack with three processes, and `s1-small` and `chain-small` again on the real clock. The two `friday-small.json` runs with online and kiosk, and `friday-chain.json`, are part 2's | The committed Friday scenarios carry both channels |

No new `shared/` file: online orders use `vatIncluded()` from `shared/orderPricing.js`, already
imported. The boundary test's count of seven comes with the kiosk's `shared/kiosk.js`.


### 9.13 S3a part 2 as built: the kiosk, the Friday templates and the 50-venue Friday (16 Dec 2026)

Part 2 is 9.4's story 5, the kiosk half of 6 and story 7, with the runs 9.4's "Done when" asks for.
Where it differs from 9.4 or 9.7, or settles something they left open:

| Where | As built | Why |
|---|---|---|
| Story 5 | Kiosks are set up only at a venue whose scenario has `guests.kiosk` (`hasKiosk()`); `devices.kiosks` (1 when left out) says how many, at places 35 to 38 of the venue's block. Pass 1 makes one test card machine per kiosk (`POST /api/pos/venues/:V/card-readers {provider: 'test', name}`); pass 2 pairs each kiosk with `app: 'kiosk'` and `settings: {revenue_stream_id, card_reader}` and reads its config once, at pairing | Every earlier scenario makes the same calls as before |
| Story 5 | The actor builds each order with `kioskOrder()` and a device of the kiosk's own (its id, venue, short code and name). The order type is the tenant's Take out when the kiosk's config offers it, else the config's default. The kiosk numbers its own orders with `nextNumbers()` from `shared/pos/numbers.js` (counter numbers, the device's range), as the app's store does before it builds the order | `numbers.js` was already imported, so the boundary's count of seven holds |
| Story 5 | A card order works out its totals with a first `kioskOrder()` call without a payment, then taps each attempt in turn (`cardResults()`: approve; decline then approve; or decline alone), each with a new `payment_id`. A declined order keeps the check id it would have had | A11 shows that no check and no kitchen order carry that id |
| Story 5 | An order paid at the counter goes with `send: false`: the kiosk sends the check's opening and lines only. After the guest's walk (`walk` in the plan, service minutes) the counter actor sends `lines.sent`, `payment.added {tender: 'cash'}` and `check.closed` from the counter till in one batch (`kioskCounterEvents()`, `payKioskAtCounter()` in `counter.mjs`) | The kiosk app's default design has `send_counter` off (`pos/src/kiosk/store.js:875`): the kitchen sees the order once it is paid. 9.4 said only that the counter adds the payment and the close |
| Story 5 | The queue is `makeKioskQueue()`, a promise chain per kiosk; a failed order does not hold up the next. The wait runs from the guest's moment on the fast clock to the start of their order, in real milliseconds; the report gives each kiosk's mean and longest wait | As 9.4. The wait is the server's time on the guest ahead, not a guest's time at a screen (outstanding 275) |
| Story 6 | A kiosk order placed is a counter check in the ledger with a `kiosk` tag (`addKioskOrder()`, `kioskPlaced()`, `kioskWaits()`), so it is in `expectedDay()` and A6. `expectedChannels()` splits the day's sales into till, kiosk and online for C2 | One ledger of checks; the channel is a split of it |
| A1 | Also each kiosk read back: its config names the venue's stream and a test card machine made at the venue | A1 is the set-up check |
| A11 | As 9.7: the floor; each order placed is a closed counter check whose server and opener are its kiosk, with the ledger's lines and total; a card order has one `card_integrated` payment naming the approved attempt, which reads `approved`, for the total and on the check; a counter order has one cash payment for the total, closed by the counter; every declined attempt reads declined and is on no check; a decline not tried again left no check and no kitchen order; no check from a kiosk the simulator did not place. Each attempt is read by its id as the kiosk (`GET /pos-api/card/payments/:id`), one call each | The office's list of a venue's attempts (`GET /api/pos/venues/:V/card-payments`) would make it one call a venue (outstanding 276) |
| C2 | Three channels per venue, till, kiosk and online, each equal in the ledger and the forecast reader's channel (the kiosk channel is checks whose server is a kiosk); the group's channels are the sums | 9.7 names the channels |
| C3 | "passed A1 to A7, A10 and A11" | A11 joins the per-venue checks |
| Report | Per venue `counts.kiosk_*` (orders, by card, paid at the counter, declined, retried, not placed, card attempts, total) and `kiosk_waits` per kiosk (orders, mean and longest wait; corrected in the review round, 9.14: this said served and most at once, which the report does not hold); `ids.card_readers` by kiosk (the kiosks are in `ids.devices`); `plan_size.kiosk`; `chain.totals` per channel. Each only when kiosk orders are planned | 9.4's report additions |
| Plan | `plan.kiosk`: per order on `fork('kiosk:' + i)`, its moment, kiosk, basket, how it is paid, whether a card is declined and tried again, the walk to the counter, its cook time and how the kitchen finishes it; the key is left off a plan without kiosk guests. `plannedPeaks()` counts a card order as 3 calls at its kiosk (5 with a retry, 2 when the guest leaves), a counter order as 1 at the kiosk and 1 at the counter | S1's hash `4a3f0097be87d860` and chain-small's `5325ad4512978b5f` unchanged; the pool rule (9.3 step 4) sees the kiosk |
| Story 7 | `friday-neighbourhood.json` has the eleven tables of `venues/small.json` (S1's eight and S2's three more) and one more, T12 for 2 to 4, so 12, where 9.4 says S1's room. `friday-high-street.json` is as 9.4: the same eleven tables and three more (14), two tills | A walk-in model over the chain's plans called three neighbourhood plans short of a table for any walk-in; the model proved too harsh (below), but the 50-venue runs seated two to six walk-ins at every neighbourhood venue with the extra table |
| Story 7 | The floors are 9.4's first values, checked against every venue of the runs below rather than lowered to the lowest seen: each count sat inside them with room to spare (the lowest seen in the final runs, high street then neighbourhood: widget bookings 29 and 15 against floors of 24 and 12, online orders 27 and 14 against 25 and 12, kiosk orders 33 and 19 against 30 and 16; turned away at most 14 and 6 against 20 and 10; no online guest turned away). The neighbourhood's floors are the high street's scaled to its guests. One floor changed: the high street's `min_walk_ins` is 0 | The first 50-venue run failed A2 at v08, a high-street venue whose ten walk-ins all came between 18:03 and 19:43 and found no table free for 90 minutes; five other high-street venues seated one. A trial of eight high-street venues with two more tables (not committed) lifted v08 to one only, and the second run seated none there again, so the plan drives it: the room is full at the peak by design and the floor, not the room, changed, as `s1-busy.json`'s did (outstanding 227 and 277). The neighbourhood keeps its floor of 1 |
| Boundary | The test lists the seven `shared/` files by name, not only their count | A file swapped for another would pass a count |

**The runs.** Seed 42 each time, on one machine of 4 cores and 16 GB, every stack fresh:

| Run | Where | Result |
|---|---|---|
| `friday-small` 1 and 2 | Stack `s3b`, Friday 16:30, three processes, 5 real minutes | Exit 0 both: 323 s and 4,242 calls, 323 s and 4,221 calls. The templates then had eleven neighbourhood tables and a high-street walk-in floor of 1 |
| `friday-chain` 1 | Stack `s3c`, three processes, 20 real minutes | Exit 1, 14:12 to 14:38: A2 and C3 at v08 only (walk-ins seated 0 against a floor of 1). 80,888 calls, no HTTP error, every other check passed |
| Trial | Stack `s3d`, a scratch chain of eight high-street venues with 16 tables (not committed), 5 minutes | Exit 0, 13,058 calls; v08's plan seated one walk-in |
| `friday-chain` 2 | Stack `s3c` again, the final templates | Exit 0, 14:49:36 to 15:14:54 (below) |
| `friday-small` 3 and 4 | Stack `s3b`, fresh for each, the final templates | Exit 0 both: 322 s and 4,222 calls, 324 s and 4,259 calls. Plan `c2e4796249013040`. Run 4: 222 checks closed, 73 online orders, 89 kiosk orders (73 by card, 16 at the counter, one declined and left, two tried again) |
| `chain-small`, `s1-small` | `local-api.sh` `sim3b` on port 3144, the real clock | Exit 0 both: 372 s and 2,176 calls, 170 s and 540 calls. Plans `5325ad4512978b5f` (venues `f4310b2737e2d56f`, `4d1434baa8ae1ac4`, `3002a1333c1fae7c`) and `4a3f0097be87d860`, unchanged |

The second 50-venue run (plan `884f7754a3862f23`) took 1,517 s: tenant 0.3 s, set-up 8.8 s, bookings
36 s, service 1,400 s, close 4.4 s, read-back 67 s, the group's read-back 0.2 s. The service runs until
the last guest leaves, at the same fake minute as in a run of fewer venues, so 20 real minutes became
23. It made 80,736 calls (75,068 answered 200, 5,333 answered 201 and 335 answered 409, a table taken),
26,768, 26,554 and 27,414 on the three processes, from 3,075 actors, with no HTTP error, no refusal and
no 429. The plan held 1,320 widget guests, 380 walk-ins, 820 counter guests, 1,080 online and 1,300 kiosk
orders. Outcomes: 1,139 widget bookings, 148 walk-ins seated, 297 turned away; 3,267 checks closed, 3,748
covers, 8,665 lines, 29,965 till events (none refused) and 38,309 kitchen pulls; 1,047 online orders
placed, 33 failed at the demo payment, none turned away; 1,276 kiosk orders (1,082 by card, 194 paid at
the counter), 24 declined and left, 36 tried again, 1,142 card attempts. The checks came to
£137,561.85 (till £107,367.70, kiosk £30,194.15) and online to £29,784.95, equal in the reports and in
the forecast reader's channels at every venue and for the group. The busiest minute of an address:
kitchen screen 81 calls (114 planned, so no pools), office 55, kiosk 34 (its read-back; 21 planned for
the service, outstanding 276), auditor 25, host 23, online office 18, till 11, all under 150. Kiosk
waits: means 0 to 97 ms, the longest 1.6 s. The machine: load average up to 6.88 in set-up and bookings,
at most 3.89 and 1.33 on average in the service; each API process up to 403 MB. The API logs held 2,094
failed notification jobs (no mail key, so no email sent, as A10 checks) and the 335 warnings of the 409s,
nothing else. Capacity was not the limit at 50 venues; S4 looks for it.

The runs took about 87 minutes in all (79 on the clock, as the last three ran side by side), against
9.8's 50 for S3a: the 50-venue run takes 25 minutes, and it ran twice.

### 9.14 The review round after S3a (16 Dec 2026)

One review of S3a as built (both parts), three lenses (correctness, safety, the people who run it): 11
findings, all confirmed, none without a verdict. Each was checked against the code again before it was
fixed, and all were fixed in one round. One pair is one finding seen from two lenses (correctness-E and
people-P6); safety-boundary-list-six and people-P7 are the same fault in two files. None needed another
area's file, so nothing was filed for another area.

| Finding | Kind | Decision |
|---|---|---|
| correctness-A: a test-card tap the plan asked to decline but the server answered `approved` was taken as the payment and the order placed; A11 picked the declined attempts by the answer, so it passed too | should | Taken both ways. `orderAtKiosk()` holds each answer to the result it asked for: a decline answered otherwise fails the kiosk step (exit 1), nothing is sent and the order is not placed. A11 picks the attempts by their planned `result`: a tap planned to decline was answered `declined`, reads `declined` and is on no check, and the card payment names an attempt planned to approve. Tests: a fake kiosk whose card machine approves everything (for a decline with and without a retry: one failure, no events, the order not placed), and two A11 faults where the live answer is approved (alone; and read back approved and on a check). All three failed on the code before the fix |
| correctness-B: P1's online part failed whenever every online order a venue placed came from a guest pinned to the kitchen screen's base, and online guest 1 always was | should | Taken both ways. Online guests are pinned on (n + 1 + g) mod N (`pinOf('online')`), so guest 1, and every guest but each Nth, is off the kitchen screen's base. A venue whose placed orders still all sit on that base (the guests off it failed at payment or were turned away) is not a fault: P1 passes, names it on its row as `online_not_tried` (`p1Untried()`) and the runner logs it. P1 still fails when an order crossed processes and A10 failed. Tests: one online guest on two bases at venues 1 to 50; guest 1 never on the kitchen's base on two or three bases at venues 1 to 100; a venue not tried named, not failed |
| correctness-E, and people-P6 (the same): 9.13 said `kiosk_waits` holds served, the mean and longest wait and most at once; the report holds orders and the mean and longest wait | nit, should | Taken the first way: 9.13's row corrected. No code: 9.4 asks only for the mean and longest wait, and a kiosk serving two guests at once would already show, as its card machine's 409 `busy`, an unexpected answer (A7); the unit test shows the queue serves one at a time |
| safety-boundary-list-six: section 2 and outstanding 229 still said six `shared/` files | should | Taken: section 2 has the `kiosk.js` row, says seven and counts what they import (27 files; `kiosk.js` adds ten to S2's 17, found by walking the relative imports of S3a part 1's tree and of this one); the "repo of its own" line says seven; outstanding 229 names the seven and the ten |
| people-P1: the README and the Docs page did not say what the 50-venue Friday needs or how long it takes | should | Taken: both say about 25 minutes from start to report (the service about 23) and what it used on 4 cores and 16 GB (three API processes of up to about 430 MB each, load about 7 in set-up and under 4 in the service, about 80,000 calls), not tried on a smaller computer. The changelog says what the run showed |
| people-P2: in the 50-venue service the runner printed nothing for 23 minutes | should | Taken both ways: the README and the Docs page say the service runs until the last guest leaves, about 15% past `--minutes`; `runChain()` prints a progress line every two minutes (`serviceProgress()`: the service clock, venues still serving, checks closed, calls so far, failed steps), with a unit test |
| people-P3: the README, the Docs page and the changelog presented the kiosk waits as a guest's queue | should | Taken: each says they are the real milliseconds the server took for the guest ahead, not how long a guest would queue at a real kiosk (outstanding 275); the Docs page in its Limits and in the report block |
| people-P4: in `chain.totals`, `ledger.total` (the checks) and `forecast.total` (every channel) share a name | should | Taken the first way: the README and the Docs report block say `ledger.total` is the checks (till and kiosk, the Z's figure) with online beside it, and `forecast.total` is till, kiosk and online. No new key, so the report keeps its shape |
| people-P5: the area notes called the neighbourhood template S1's room | should | Taken: 12 tables (`venues/small.json`'s eleven and T12), one till, walk-in floor 1 |
| people-P7: the Docs page's boundary paragraph said six, and its unit-test list left out online and kiosk | should | Taken: seven, with `kiosk.js` (`kioskOrder()`, from S3a), the test checking the seven by name, and online and kiosk in the list |

**The reruns.** All on this computer (4 cores, 16 GB), seed 42. Real clock, `local-api.sh start sim3f 3141 --fresh`: `s1-small.json` `--minutes 3` exit 0 in 171 s (plan 4a3f0097be87d860 unchanged; 544 calls) and `chain-small.json` `--minutes 5` exit 0 in 372 s (plan 5325ad4512978b5f and its three venue plans unchanged; 2,173 calls, 117 checks, no online or kiosk keys in the report). The 50-venue Friday was run again, because the online pinning changes which process serves the online guests' calls and P1's row, and to see the progress lines in a run of full length: stack `s3g` (`--at 'friday 16:30' --processes 3 --port 3136`), `friday-chain.json` `--minutes 20` exit 0 in 1,524 s (plan 884f7754a3862f23 unchanged; set-up 9.9 s, bookings 40 s, service 1,400 s, close 4.7 s, read-back 67 s; 81,030 calls, 26,928, 26,622 and 27,480 on the three bases, no HTTP error; 3,285 checks, 1,047 online and 1,276 kiosk orders, every check passed at all 50 venues and for the group, no venue named as not tried; eleven progress lines, the venues still serving falling from 50 to 2 in the last six minutes; each API up to 428 MB; load average at most 8.74 at the end of set-up and 3.65 in the service, with the real-clock pair running beside its first seven minutes). Then a fresh stack `s3f` (`--port 3142`): `friday-small.json` `--minutes 5` exit 0 in 323 s (plan c2e4796249013040 unchanged; 4,245 calls, 220 checks, 73 online and 89 kiosk orders). Every stack and `sim3f` stopped, ports 3131 to 3150 free.

### 9.15 S4 part 1 as built: route groups, the multiplier and ramp, rates and the runner measured (16 Dec 2026)

Part 1 is 9.5's stories 1 to 5 and 8, with their unit tests. Stories 6 (the sampler), 7 (thresholds, L1
to L3, `friday-chain-load.json` and the calibration) and 9 (`--venue-address`) are part 2. Where part 1
differs from 9.5, or settles something it left open:

| Where | As built | Why |
|---|---|---|
| Story 1 | `routeGroup(method, path)` in `http.mjs`: `/widget-api/` widget; `/order-api/` order-api; `POST /pos-api/events` pos-events; `/pos-api/kitchen/` kitchen-sync; `/pos-api/card/` card; `/pos-api/pairings` and the office's `POST /api/pos/venues/:V/link` pairing; every other `/pos-api/` call (sync, config, checks, a device's day) pos-sync; `/api/reports/` and `/api/forecast/` reports; every other `/api/` call office | 9.5 names the groups; the office's link is a pairing step, and a device's other reads are its sync |
| Story 1 | 20 buckets to a decade from 1 ms to 30 s (91 upper bounds) and one past 30 s. A percentile is the upper bound of the bucket it falls in, never above the slowest call: within about 12% of the true value. Each group also has its mean | Fixed buckets add up across venues and processes without keeping every time |
| Story 1 | Each answering attempt is timed (`performance.now()`, a global, so no import). A call retried after a network fault is timed once, on the attempt that was answered; a call never answered is counted as `no_answer` and not timed | The latency is the server's. A network fault's wait says nothing about it |
| Story 1 | The 429s and 5xx are per group, and per real minute (`per_minute`: each minute's calls, 429s, 5xx and calls per group, minutes without a call filled with zeros) | As 9.5 |
| Story 2 | x from 1 to 10 (`MAX_ARRIVALS_X`); `--arrivals-x` overrides `load.arrivals_x`. Each count is `round(count * x)`; leavers and no-shows stay within the widget guests. Order floors are `floor(floor * x)`; the booking floors stay (corrected in S4 part 3: the widget booking floor stays and the walk-in floor is 0 above x1, outstanding 278; the x2 run below exits 0 since). `max_turned_away` grows by the widget guests and walk-ins added, `max_online_turned_away` by the online guests added. Each venue or template is checked again as a whole, so a venue that no longer fits (the widget cap, 500 checks, its address block) is exit 2 before any request | 9.5 left the bound open; 10 keeps one venue inside its checks. A fixed turned-away limit would fail any multiplier on a full room |
| Story 2 | At x other than 1 the chain plan carries `arrivals_x`, and a single venue's hash is over `{arrivals_x, plan}`. The log and `load.plan_hash_x1` give the hash at x1 beside the new one. At x1 nothing is added, so the four plan hashes stay | The hash must say the plan changed; a plan with no `load` must not move |
| Story 3 | Waves are given in venue order (`assignWaves()`: the first `venues` of the list to wave 1, and so on; venues past the last wave's share join the last wave), and each venue's plan holds `wave` only when the scenario has `load.waves`. Each venue sleeps until its wave's start, then runs its whole service on its own clock from there. The report's `load.waves` gives each wave's start and venues | 9.3 says a chain draws on each venue's fork; venue order is the same every run and needs no draw, and it keeps the plan hashes without waves |
| Story 3 | Waves are only for a chain scenario: 1 to 20 waves, each `{venues, after_mins}`, `after_mins` 0 to 60, the first 0, in order | A single venue has nothing to ramp |
| Story 4 | Accepted events are the events route's answers `ok` and not `duplicate`, at the time the answer came. Each venue's mean runs from its own service's start (its wave's) to its last accepted event; the peak is the most in any 10 s window, divided by 10. The chain's runs from the first start over every venue's events (corrected in S4's review round, 9.18: the last event was the close's, which waits for every venue's service to end, so a venue's mean now ends at its service's end and the chain's at the last service's end; the events after it, the kitchen's last rounds and the close, are counted apart as `after_service`) | A venue in a later wave would otherwise show a lower mean for idle minutes it never served |
| Story 4 | `refused_by_code` counts the ledger's refused events by the server's code. `conflicts` is each venue's open conflicts list as its read-back read it (`GET /api/pos/venues/:V/conflicts`), null for a venue not read back. `duplicates` is `{events, retries}`: events answered `duplicate` and the client's network retries | The conflicts list is the sequencer's own record |
| Story 5 | `sim/lib/load.mjs` is the only file that imports `node:perf_hooks` (the tests too do not); `areas.json`'s sim `imports` key and the boundary test say so. The monitor's resolution is 10 ms; it records the gap between ticks, so lag is the value less 10 ms (an idle runner reads about 0). `runner` holds `lag_p50`, `lag_p99`, `lag_max` and `lag_mean` in ms over the service, `run` the same over the whole run, `starts`, `late_starts`, `late_share`, `worst_late_ms` and `late_ms` (2,000) | The raw figure would show 10 ms of lag on an idle runner |
| Story 5 | A late start is noted where an actor waits for its moment (`clock.until()` now returns how late it woke): a party's arrival, a walk-in, a counter order, an online guest and a kiosk guest. A no-show's mark is not a start | These are the moments a guest begins |
| Story 8 | `extends` names one `.json` file, read from the extending file's folder, that must be inside `sim/scenarios/` (the loader's `root`). The merge is shallow: the file's own keys replace the base's whole; the base's `load` is dropped; a chain's templates are read from the folder of the file that holds `chain`. Refused: a file outside `sim/scenarios/`, itself, a base that extends again (a second level, or back: a loop), a file that cannot be read, and `extends` in a template. The result is checked whole by `scenarioProblems()` or `chainProblems()`. The report says `scenario_extends` | As 9.5. A shallow merge is easy to read: a key named is a key replaced |
| Thresholds | `load.thresholds` is accepted as an object and not read | Part 2's story 7 |

**The runs.** All on this computer (4 cores, 16 GB), real clock, seed 42, on `local-api.sh start sim4a
3151 --fresh` (started in about 13 s, 356 migrations), one run at a time:

- `chain-small.json` `--minutes 3`: exit 0 in 226 s. Plan 5325ad4512978b5f, unchanged. 2,038 calls; p95
  widget 125.9 ms, office 50.1, pos-events 141.3 (max 681.6), pos-sync 79.4, kitchen-sync 12.6, pairing
  19.1; all calls p50 17.8, p95 100, p99 177.8. No 429 or 5xx, nothing refused, no conflict, no
  duplicate. 1,053 events accepted: the chain 4.86 a second on average and 10.8 at its busiest 10 s, the
  venues 1.82, 1.98 and 1.06 (peaks 5.2, 5.2 and 4.5). Runner lag p99 2.1 ms and max 33.2 ms over the
  service; 144 starts, none late (the latest 5 ms). 118 checks.
- The same `--arrivals-x 2`: exit 1 in 229 s. Plan ce8c9950ecced3ba, with 5325ad4512978b5f at x1 in the
  log and report. 2,884 calls; p95 widget 141.3 ms, office 44.7, pos-events 141.3 (p99 223.9),
  kitchen-sync 10. No 429 or 5xx, nothing refused, no unexpected answer. 1,639 events accepted: the chain
  7.57 a second and 14.5 at its busiest; runner lag p99 1.7 ms and max 82.9 ms; 250 starts, none late.
  A2 and so C3 failed at v03 (`venues/small.json`): 27 widget bookings filled its 11 tables and all 12
  walk-ins were turned away, so the walk-in floor of 1, a booking floor that does not scale, failed
  (outstanding 278). v01 and v02 passed.
- A scratch scenario, not committed, that extends `chain-small.json` with two waves (2 venues at 0 and 1
  at 1 minute), `--minutes 2`: exit 0 in 177 s. Plan 3c3b1a9405aa9924, the three venue plans as without
  waves; `scenario_extends` `chain-small.json`. The second wave started 60 s after the first; v03's
  events ran over 108 s against 165 s for the others. 2,000 calls, no 429 or 5xx; the chain 6.34 events a
  second and 14.5 at its busiest; runner lag p99 1.8 ms, max 47.7 ms; 145 starts, none late.

`sim4a` was stopped after the third run. Unit tests: 228 of 228 in `sim/test`, 24 more than before
(13 in the new `load.test.mjs`, 10 in the new `scenario.test.mjs`, one in the boundary test).

### 9.16 S4 part 2 as built: the sampler, thresholds and L1 to L3, and the venue address (16 Dec 2026)

Part 2 is 9.5's stories 6, 7 and 9, with their unit tests, without the calibration: the calibration runs
and `friday-chain-load.json` with thresholds taken from them are part 3. Where part 2 differs from 9.5,
or settles something it left open:

| Where | As built | Why |
|---|---|---|
| Story 6 | `stack.sh run` starts `sample_usage` in the background and runs the command in the foreground (no longer `exec`), so the command keeps its signals and its exit code (corrected in S4's review round, 9.18: a signal to the pid of `stack.sh run` stopped the shell and left the runner running, orphaned; `run` execs the command again after starting the sampler, which watches that pid). Every 5 s a row per process into `usage.csv`: `at_ms,process,pid,pids,cpu_ticks,hz,rss_kb`, for `api-<port>`, `redis`, `postgres`, `runner` (the command's pid) and `machine`. The times are on the stack's clock, as the runner's are. The sampler stops when the run ends (a trap kills its own pid) or when `stack.sh run` is gone, and keeps each pid's start time so a pid taken again by another process is never sampled | A sampler that outlived its run would write into the next one |
| Story 6 | CPU is read from `/proc/<pid>/stat` (`utime` plus `stime`, in ticks of `getconf CLK_TCK`), not from `ps`; `ps` lists Postgres's backends and finds the runner. Postgres's row is the postmaster (with its reaped children's ticks) plus every backend, ticks and RSS summed, `pids` their count. The machine's row is the busy ticks of `/proc/stat` and MemTotal less MemAvailable, `pids` the cores | `ps`'s %CPU is the average over the process's life and its CPU time is whole seconds: neither shows a busy 5 s |
| Story 6 | `usageSummary()` takes the rows inside the run's own window. Per process: CPU peak and mean in % of one core (from the tick difference of two samples of one pid; none across a restart), RSS peak and mean in MB, `restarted`, `gone` (not seen in the last two samples), and for an API process `over_512mb`; then `total_rss_peak` (every process but the machine, at the busiest sample), `machine` (cores, CPU of all cores in %, memory in use) and `over_512mb`, the API processes past 512 MB by name. Off a stack, `usage` is `{sampled: false, why}` | 9.5's peak and mean per process and the flag by name; a restarted worker is what PM2 would do at 512 MB |
| Story 7 | `load.thresholds` takes the design's keys and three more: `p99_ms` (per group, as `p95_ms`), `all` as a group in both (every call together), and `max_rss_mb` (the busiest API process's RSS peak, under a stack). The counts are whole numbers, 0 or more; the others above 0. A threshold whose figure the run does not have (a group with no calls, no lag measured, no usage) fails with the reason | The calibration may want a tail figure and memory as thresholds; a missing figure must not pass |
| Story 7 | L1, L2 and L3 are run checks after P1, in every report that has `load`. L1 asks for the calls timed, the minutes, the events per second, the conflicts of every venue made, the runner's lag over the service and over the run, under a stack each API process's usage (sampled at least twice) and with `--venue-address` its figures. L2 is skipped (`skipped: true` on its row) when no threshold is set. When L3 fails, each L2 failure says so in `what` and carries `not_server`, the row too, and `load.thresholds.measured` says the run measured the runner | As 9.7 |
| Story 7 | `recheckReport(report, {thresholds})` judges a saved report's L2 and L3 again from its own `load`, keeps its other rows as recorded, and gives the exit as `run.mjs` would (any failed row, refused event, failed step or unexpected answer) | 9.5's "a unit test re-checks the passing run's recorded report"; L1's inputs are not in the report |
| Story 7 | `friday-chain-load.json` is not made | Its thresholds come from the calibration, part 3 |
| Story 9 | Place 9 of each venue's block is the venue's address (`K.venue`). Every device role (`deviceRoles()`: tills, counters, the kitchen screen, kiosks) takes it, none gets a pool, and each keeps its process; the office, host, auditors and the online orders' office keep their own places | As 9.5; the office is not behind the venue's router in the simulator's model |
| Story 9 | `load.venue_address`: per venue, each process's busiest real minute of calls from the address (the devices pinned there summed), with the devices, their planned peaks and their 429s; the venue's figure is its busiest process, against 200 (`of_limit` in %); the block's top line is the busiest venue. It counts every call from the address, routes with a limit of their own too | The API counts per address per process (`@fastify/rate-limit` in memory); the routes with their own limits count apart, so the figure can read a little high (outstanding 279) |
| Report | `load.usage`, `load.venue_address` (null without the mode) and `load.thresholds` (`set`, `skipped`, `results`, `runner_kept_up`, `measured`). The log adds a usage line (peaks), the venue address line and the thresholds line | As 9.5's report additions |

**The runs.** On this computer (4 cores, 16 GB), seed 42, one at a time, on a Friday stack started with
`stack.sh start s4b --at 'friday 16:30' --processes 3 --port 3155` (up in 11 s, every clock within 1 s
of Fri 18 Dec 2026 16:30 GMT), both runs on the same stack, then `stack.sh stop s4b` (11 s):

- `friday-small.json --minutes 3`: exit 0 in 211 s from the command to the report. Plan c2e4796249013040,
  unchanged. 4,127 calls, no 429 or 5xx, nothing refused, no conflict or duplicate; p95 widget 125.9 ms,
  office 39.8, pos-events 141.3 (p99 251.2, max 368.1), kitchen-sync 11.2, order-api 70.8, card 28.2;
  all calls p50 15.8, p95 89.1, p99 158.5. 1,996 events accepted: the chain 10.21 a second, 19.5 at its
  busiest 10 s. Runner lag p99 2.1 ms, max 90.1; 317 starts, none late. 221 checks. L1 to L3 passed, L2
  skipped. The sampler wrote 41 samples in the run: each API process 288 to 290 MB at its peak (mean
  about 275) and 17 to 20% of a core at its peak (mean about 7%); Redis 11 MB; the runner 128 MB and 7%
  at its peak; Postgres with up to 42 processes 2,057 MB summed (an upper bound, outstanding 280) and 23%;
  the machine at most 94% of its 400% (mean 47%) and 2,146 MB in use; no API process past 512 MB. The
  sampler had stopped by itself when the command ended.
- `friday-small.json --minutes 3 --venue-address`: exit 1 in 198 s. Each venue's devices on one address
  (10.77.2.110, 10.77.4.210, 10.77.7.60). The stack bent at the kitchen screen: alone on its process it
  made 242 calls in a real minute at v02 (121% of 200), 231 at v01 (115.5%) and 144 at v03 (72%); the tills,
  counter and kiosk on the other processes stayed under 75. 48 calls were answered 429 (38 kitchen syncs,
  10 event posts from the kitchen), so A4 and A7 failed at v01 and v02 (48 mismatches in each check) and C3 with
  them; nothing was refused, no 5xx, no conflict, L1 to L3 passed. Other figures as the first run: 4,111
  calls, p95 pos-events 125.9 ms, the chain 10.79 events a second, runner lag p99 1.7 ms, 316 starts none
  late; the API processes at most 298 MB. The run is 90 times faster than the evening (270 minutes in 3),
  so the kitchen's busiest minute is the speed's, not a real venue's (outstanding 279).

Unit tests: 252 of 252 in `sim/test`, 24 more than part 1 (13 in the new `thresholds.test.mjs`, over the
first run's report kept in `sim/test/support/recorded-friday-small.json`; 6 in `usage.test.mjs`; 5 in
`venueAddress.test.mjs`). The four plan hashes are unchanged.

### 9.17 S4 part 3 as built: the calibration and the load scenario (16 Dec 2026)

Part 3 is 9.5's calibration and `friday-chain-load.json`, with the notes for the whole of S4. Where it
differs from 9.5, or settles something it left open:

| Where | As built | Why |
|---|---|---|
| Story 2 | Above x1 `scaleArrivals()` sets `min_walk_ins` to 0, also where the scenario leaves it out (default 1); the widget booking floor stays, the walk-ins seated are still checked (A2 to A5). Floors are not in the plan, so no hash moved. `chain-small.json --minutes 3 --arrivals-x 2` (plan ce8c9950ecced3ba) exits 0 since, in 232 s on a local API | At x2 the widget guests fill a small room before the walk-ins come, so a floor of 1 failed A2 on the plan alone (outstanding 278). Done before the x2 and x3 runs, so neither failed on it |
| The calibration | Five runs of `friday-chain.json`, seed 42, each on a fresh stack (`stack.sh start s4cN --at 'friday 16:30' --processes 3`, ports 3160 to 3168, stopped before the next started), one at a time on this computer (4 cores, 16 GB) with nothing else heavy beside them, each report under `sim/.runs/s4-cal/` | As 9.5's "Done when" |
| Memory | Besides the sampler, PSS from `/proc/<pid>/smaps_rollup` and the computer's memory in use were read every 10 s from outside the runs (runs 2 to 6) | The sampler sums Postgres's RSS (outstanding 280), which would have read the 8 GB check as failed every run |
| `friday-chain-load.json` | Extends `friday-chain.json`: the same 50 venues and plans, `real_minutes` 10, three waves (10 venues at 0, 20 at 2 and 20 at 4 real minutes), no `arrivals_x`. Thresholds from the `--minutes 10` run with about twice its figures: `p95_ms` pos-events 1,000, widget 1,000, office 500, order-api 500, card 400, kitchen-sync 100; `p99_ms.all` 1,200; `max_5xx`, `max_429`, `max_refused` 0; `max_runner_lag_p99_ms` 50; `max_rss_mb` 640 (a quarter over the 505 MB of the `--venue-address` run). Its `about` gives each figure | At x2 every API process passed 512 MB (283), so a load scenario at x2 would only ever say that. The waves ramp the chain as 9.5's shape did. No x1 run kept `pos-events` under 500 ms (281), so its threshold watches for the queue getting longer, not for 500 ms |
| L2 and L3 shown failing | `sim/test/calibration.test.mjs` over two calibration reports trimmed to what `recheckReport()` and `checkL3()` read (`test/support/recorded-friday-chain-load.json`, the load scenario's run; `recorded-friday-chain-x3.json`, the x3 run): each threshold the passing run can fail, made too tight in turn, gives exit 1 on L2 alone with one mismatch naming it (9 thresholds; the counts at 0 cannot be made tighter); the x3 run against the load thresholds fails L2 as the server's; the x3 run's recorded runner figures with the lag p99 at 150 ms, or 2% of its 12,517 starts late, fail L3 and mark every L2 failure not the server's | The runner kept up at x3 (lag p99 22.8 ms, none late), so, as 9.5 allows, L3 failing is shown by a unit test over its recorded figures |

**The runs.** Real time is from the command to the report (the stack's start, about 10 s, and stop, about
10 s, are outside it). The p95 figures are in ms, rounded; RSS is each API process's peak; "in use" is the
computer's memory at its peak (MemTotal less MemAvailable), PSS is every process of the stack together.

| Run | Real time | Exit | Calls | p95 pos-events, widget, office, order-api, card, kitchen-sync; all p95, p99 | 429, 5xx, refused, conflicts | Events a second (mean, peak) | Runner lag p99, max; late | API RSS (MB) | PSS, in use | Load average | Where it bent |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1. `--minutes 20` | 1,519.7 s (25 min 20 s) | 0 | 81,094 | 562, 398, 224, 224, 159, 28; 282, 501 | 0, 0, 0, 0 | 21.3, 52 | 3.5, 417 ms; 0 of 4,618 | 385, 406, 376 | not read, 3.5 GB | 7.4 | pos-events p95 past 500 ms |
| 2. `--minutes 10` | 788.8 s (13 min 9 s) | 0 | 68,723 | 562, 447, 224, 224, 141, 36; 282, 562 | 0, 0, 0, 0 | 44.3, 81.2 | 5.2, 172 ms; 0 of 4,611 | 413, 445, 361 | 2.8 GB, 3.7 GB | 9.1 | pos-events p95 past 500 ms |
| 3. `--minutes 10 --venue-address` | 821.1 s (13 min 41 s) | 0 | 69,313 | 631, 501, 224, 251, 178, 40; 316, 631 | 0, 0, 0, 0 | 42.9, 81 | 5.9, 134 ms; 0 of 4,615 | 397, 505, 432 | 2.8 GB, 3.7 GB | 10.0 | pos-events and widget p95 past 500 ms; the busiest venue address 122 calls a minute on one process (v41's kitchen screen, 61% of 200), no 429 |
| 4. `--minutes 10 --arrivals-x 2` | 1,008.6 s (16 min 49 s) | 0 | 114,253 | 794, 891, 562, 398, 282, 79; 562, 1,000 | 0, 0, 0, 0 | 69.7, 124.4 | 7.3, 109 ms; 0 of 8,855 | 644, 699, 659 | 3.6 GB, 4.6 GB | 15.2 | every API process past 512 MB, from two minutes into the service; pos-events, widget and office p95 past 500 ms |
| 5. `--minutes 5 --arrivals-x 3` | 758.8 s (12 min 39 s) | 1 | 120,643 | 17,783, 1,122, 7,943, 8,913, 7,080, 2,512; 8,913, 17,783 | 12, 0, 0, 0 | 178.4, 359.7 | 22.8, 317 ms; 0 of 12,517 | 808, 794, 811 | 4.3 GB, 5.4 GB | 19.1 | everything: four cores busy through the service, 184 online orders not finished within their cook time and a minute, 12 card payments 429 at v20's kiosk; A4, A5, A7, A10, C3 and P1 failed, 26 of 50 venues passed |
| The load scenario, `--minutes 10` | 1,030.0 s (17 min 10 s) | 0 | 70,424 | 501, 398, 159, 200, 126, 32; 251, 501 | 0, 0, 0, 0 | 32.7, 78 | 4.0, 110 ms; 0 of 4,618 | 379, 404, 413 | 2.7 GB, 3.6 GB | 7.7 | nowhere: all 12 thresholds met; pos-events p95 at 501 ms, on the line |

Plans: x1 884f7754a3862f23 (unchanged), x2 6cf899b3584cf9ea, x3 3fafd3a17f6d75c9, the load scenario
fc91b027e1522bff (its venue plans as friday-chain's). Phases at x1: set-up 7 to 9 s, bookings 31 to 40 s,
read-back about 66 s; at x2 bookings 92 s and read-back 138 s; at x3 160 s and 189 s.

**Where the stack bent, and why.**

- **Device events queue at every pace** (outstanding 281). `pos-events` p95 was past 500 ms in every run,
  while the computer used about one core of four in the service at x1 (mean 68 to 132% of 400%) and under
  two at x2 (176%), and each API process under a fifth of a core on average. `pg_stat_activity`, sampled
  beside runs 2 and 5, showed up to 11 and 33 backends waiting on an advisory lock and up to 21 and 37 idle
  in a transaction, one to three running: each venue's events go one at a time under its sequencer lock,
  each POST holding a connection of the process's 20 while it waits. A finding for the till area.
- **Memory at x2** (outstanding 283). An idle API process is about 290 MB; at 50 venues 361 to 505 MB at
  x1, 644 to 699 MB at x2, about 800 MB at x3. PM2 restarts a worker at 512 MB on the server; the stack
  runs without PM2, so nothing restarted, and `over_512mb` named all three processes at x2 and x3. A
  finding for infra.
- **The computer at x3.** Postgres took two to three cores on average and the computer's four were busy
  through the service (mean 374%), the load average reached 19, events took 17.8 s at p95, and the kitchen
  screens, each finishing rounds one after another, fell behind: 184 online orders were not finished within
  their cook time and a minute (the orders actor's wait), so A4 and A10 failed at 20 venues, A5 at 13 (live
  bumps), and C3 and P1 at 24, and A7 at v20, whose kiosk passed the card route's own 60 a minute at 54 times the
  evening's speed (outstanding 285). The runner kept up (L3 passed), so these are the server's.
- **The venue address** at `--minutes 10` (27 times the evening's speed) left room: the busiest venue's
  address reached 61% of the 200 a minute, from its kitchen screen, against 121% at `--minutes 3` (279).
- **Memory in total.** The computer had at most 5.4 GB in use (x3), every process of the stack together
  at most 4.3 GB PSS, Postgres 1.3 to 1.4 GB; nothing was killed, and no process restarted. The report's
  `total_rss_peak` (10.5 to 14.9 GB) sums Postgres's backends' RSS and is no guide (280). The sampler's
  machine CPU peaked at 552% of 400% at x2: the sampler's timing when the computer is busy (284).
- **Events a second** in the table are the reading before S4's review round (9.18), which ran each
  window to the last accepted event, the close's. The chain's figures move by under 1% at x1 and x2 and
  about 3% at x3 (the close took 3.6 to 4.8 s, and 14.7 s at x3); a venue's own figure read low in the
  load scenario, the first wave's most, as its window ran on through the later waves' services to the
  close.

**What changed in the code.** `scaleArrivals()` in `sim/lib/plan.mjs` (the walk-in floor), with its test
in `scenario.test.mjs`; nothing else in `sim/lib`. No run failed for a bug in part 1's or part 2's code.

Unit tests: 261 of 261 in `sim/test`, 9 more than part 2 (8 in the new `calibration.test.mjs`, 1 in
`scenario.test.mjs`). The four plan hashes are unchanged.

### 9.18 The review round after S4 (16 Dec 2026)

S4's three parts were reviewed together (correctness, safety and the owner's view) and 15 findings were
confirmed. All were taken, in one round, in `sim/` and the sim area's notes; nothing another area owns was
changed. The round was asked for as 9.16, but 9.16 and 9.17 already hold parts 2 and 3 as built, so it is
9.18.

| Finding | Kind | Decision |
|---|---|---|
| correctness-F1: a venue's events a second ran from its service's start to its last accepted event, the close's, which waits for every venue's service to end; in waves a first-wave venue read about a third of its rate | should | Taken. `eventRate()` takes the window's end (`to`): each venue's mean ends at its service's end, the chain's at the last service's end, and the events after it (the kitchen's last rounds and the close) are counted apart as `after_service`. Two tests: a close event after the service, and two waves (the old reading 0.63 a second against 1.39) |
| correctness-F2: in waves a venue's `timings.service_ms` held its wait for its wave | nit | Taken. `serviceInWave()` in `chain.mjs` sleeps before the service phase and keeps the wait as `timings.wave_wait_ms`; a test |
| correctness-F3: two of L1's lines could not fail on their own | nit | Taken. L1 asks that the minutes hold every call timed (their calls summed equal `all.count`) and, when the devices posted events, that at least one was accepted; each fails alone in a test. Every calibration report still passes |
| safety-stack-run-orphans-runner: a signal to the pid of `stack.sh run` stopped the shell and left the runner running, orphaned, and the sampler with it | should | Taken. `run` starts the sampler on its own pid and then execs the command, so the runner has that pid, a signal to it stops the run, and the exit code is the run's own. The sampler stops within 5 s of the runner's end (gone, a zombie, or the pid taken again with another start time). Tried by hand on a copy of the run block: exit 3 passed through, SIGTERM, SIGKILL and SIGHUP to the pid stopped the runner and the sampler within 6 s, Ctrl-C to the group too; a test reads the block. The header, 9.16 and the README say so |
| safety-o279-office-link: 279 named the office's link among the routes the venue-address figure counts | nit | Taken. The office keeps its own address in the mode, so 279 names pairing and card payments only |
| people-F1: a load run that bends ended with the same words as a wrong figure | should | Taken. The log always gives the L3 verdict, and when the run was a load run (above x1, waves, `--venue-address` or thresholds) or met a 429 or a 5xx, the failed line says whether the runner kept up and where to read (`loadFailedHint()`): with L3 passed, the server bent under the load asked; with L3 failed, the run measured the runner. README and the Docs page have "Exit 1 under load" |
| people-F2: "The kitchen did not finish order N" read as Macaroonie's kitchen failing | should | Taken. `kitchenNotFinished()`: the kitchen screen had not finished the order after its cook time on the run's clock and a minute, so the orders desk stopped waiting; a test |
| people-F3: two of S4's changelog files never reached `scripts/changelog.mjs`, whose name pattern drops a slug with a digit | should | Taken in sim: the three files renamed `2026-12-16-sim-load-measured.md`, `-load-sampler.md` and `-load-calibration.md`, all three now listed. The script is infra's and was not changed: outstanding 286, done 18 Dec 2026 (names with digits are read, and a file it still can't read is named on stderr) |
| people-F4: nothing said the load scenario's thresholds belong to this computer | should | Taken. README, the Docs page and the changelog: on another computer run it once on unchanged `main` first; if it fails there the computer is slower, and a saved report is judged again with `recheckReport()` against looser thresholds |
| people-F5: the Docs page's `--venue-address` example exits 1 with no word of warning | should | Taken. Its comment says it exits 1 at `--minutes 3` on the 90-times clock (279) and to read `load.venue_address`, not the API logs |
| people-F6: the S4 estimates row had no session-timings figures | should | Taken. Each part's figures, and this round's, in the row |
| people-F7: three slips in the estimates row | nit | Taken. Story 7's calibration, in part 3, part 2's commit at about 17:46Z (about 23 min) |
| people-F8: part 3's changelog said the computer ran out of room (it was processor time) and left out the 12 card-payment 429s; part 1's left the walk-in floor open | nit | Taken. Processor time (all four cores busy), the 429s in the changelog and the history entry, and part 1's line says the floor was fixed in part 3 |
| people-F10: the usage line gave Postgres's summed RSS and a CPU past the cores with no warning | nit | Taken. Postgres's figure is labelled an upper bound (280), and a CPU past the cores, the machine's or a process's, is marked as the sampler's timing (284) |
| people-F12: the sampler needs `ps` and `getconf`, in neither README's list nor `start`'s check | nit | Taken. Both in README's list and in `start`'s check of what is missing |

**What changed in the code.** `sim/lib/load.mjs` (`eventRate()`, `eventsPerSec()`, `checkL1()`,
`loadNotes()`, `loadFailedHint()`, `RUNNER_KEPT_UP`, `RUNNER_FELL_BEHIND`), `sim/lib/chain.mjs`
(`serviceInWave()`), `sim/lib/actors/online.mjs` (`kitchenNotFinished()`), `sim/run.mjs` (the failed line)
and `sim/scripts/stack.sh` (`run` execs the command, the sampler on that pid, `start` checks `ps` and
`getconf`). Unit tests: 267 of 267 in `sim/test`, 6 more than part 3. The four plan hashes are unchanged.

**The reruns.** On this computer (4 cores, 16 GB), seed 42. Real clock, `local-api.sh start sim4f 3161
--fresh` (up in 9 s, 356 migrations): `s1-small.json --minutes 3` exit 0 in 169 s (plan 4a3f0097be87d860
unchanged, 540 calls, every check passed, the L3 verdict in the log) and then `chain-small.json --minutes 5`
exit 0 in 370 s (plan 5325ad4512978b5f and its three venue plans unchanged, 2,164 calls). Each venue's
events a second are now over its own service: v01 1.09 over 360.8 s, v02 1.28 over 319.8 s, v03 0.87 over
260.1 s, with 1 to 3 events after each (the kitchen's last rounds and the close); before, all three ran to
the close. `sim4f` stopped. A fresh Friday stack, `stack.sh start s4f --at 'friday 16:30' --processes 3
--port 3162` (up in 12 s): `friday-small.json --minutes 5` through `stack.sh run` exit 0 in 322.7 s (plan
c2e4796249013040 unchanged, 4,240 calls, every check and L1 to L3 passed, no 429 or 5xx; the usage line with
Postgres labelled an upper bound and the machine at most 190% of 400%; the runner's row 63 samples; the
sampler stopped by itself at the run's end); `s4f` stopped in 11 s, ports 3151 to 3170 free.
`friday-chain-load.json` was not run again, as no fix can change its outcome: its thresholds read latency,
429s, 5xx, refused events, the runner's lag and memory, which the round did not touch; the new L1 lines
pass on all six calibration reports; the wave wait moves only `timings`; the rest are words. The
`stack.sh run` change is exercised by the `friday-small` run above.
