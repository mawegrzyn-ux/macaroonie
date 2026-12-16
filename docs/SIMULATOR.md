# Restaurant simulator (design)

**Status: design v2, 16 Dec 2026, after one attack round. S1 is built on branch `sim-s1` from `main` at
c48d5ef, then reviewed and fixed the same day (section 8); P0 built the same day (section 2). S2 to S5 are not started.** Written from two read-only maps of the code (the device and
till side; guests, bookings and set-up). What each wave did goes in `docs/claude/history/sim.md`, what is
left in `docs/claude/outstanding/sim.md` (S1's items start at 220), key files and mistakes in
`docs/claude/areas/sim.md`. Where a wave finds this document wrong about the code, the text is corrected
and says so. Section 7 lists what v2 changed and why.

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
core files either. S1 imports six, each pulling only other `shared/` files and no npm package:

| File | Area | For |
|---|---|---|
| `shared/pos/ids.js` | till (public) | `ulid()`, the ids devices make for checks, lines, payments and events |
| `shared/pos/pricing.js` | till (public) | `posTax()`, each line's `vat_rate` and `tax_rate_id`, as the till sets them |
| `shared/pos/numbers.js` | till (public) | `nextNumbers()`, a device's check number and counter order number |
| `shared/menuSave.js` | menus (public) | `menuSaveBody()`, the whole-tree menu save (rule 13) |
| `shared/localInfo.js` | local-info (public) | `zonedInstant()`, `localDateTime()`, `addDays()`: venue-local time |
| `shared/orderPricing.js` | unclaimed (shared) | `vatIncluded()`, the VAT inside a line's price, for the expected VAT |

Node built-ins: `node:test`, `node:assert`, `node:crypto`, `node:path`, `node:url`, `node:util` and
`node:timers/promises` anywhere; `node:fs` and `node:fs/promises` only in `sim/lib/report.mjs`,
`sim/lib/scenario.mjs` (the scenario loader) and the tests. Never `child_process`, `net`, `http`, `https`,
`worker_threads`, `vm` or `createRequire`.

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

**A repo of its own later** needs the six `shared/` files (and the files they import) vendored into it or
published as a package: the move is not a plain copy.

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
  which an owner's is not (Q1). S2's headless tokens replace this.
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
offset is proven, and a sped-up one is untested against hundreds of clock reads.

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
each guest) sends its own `10.77.x.y`, as real devices arrive one address each. Till actors batch a
step's events in one `POST /pos-api/events`, as the till's outbox does.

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

P0 goes with or after S1. Each later wave lists what other areas merge first (rule 30).

| Wave | What | Needs first (area) |
|---|---|---|
| P0 | `check-areas.mjs` maps `sim/` and scans its imports with `boundary.test.mjs`'s rule | Its own small PR (shared file, named in the title) |
| S1 | One venue from nothing, one sped-up service, reconciled, local only | Nothing |
| S2 | A clock it controls, safe outside a laptop, a CI job | Server clock; simulated-tenant flag; headless tokens; CI job |
| S3 | More actors, a scenario library | Small device or guest routes only where a step has no door today |
| S4 | Load mode | S2; a load environment (infra); a rate-limit rule for simulated tenants (core) |
| S5 | Ground truth: forecast, stock, cash | S2's clock; S3's actors; those areas' read routes |

**S2.** Server clock (core, then till and bookings): one `now()`, settable for a simulated tenant (offset
and speed), honoured by the trading day, the kitchen's `received_at` and card give-up (till), and the
booking cutoff, hold expiry and `get_available_slots()` (bookings). Then the service date is today and
days run back to back. Simulated-tenant flag (core first): `tenants.is_simulated`, set only by a platform
admin; each area that sends or counts checks it (emails, notices and pushes, platform alerts and figures,
report schedules, Pepper usage). Headless tokens (core): a machine sign-in for deployed non-production
environments, limited to simulated tenants, replacing the test sign-in and the SQL row. CI job (infra):
`node --test sim/test/` in the shared tests job, and a job that runs the small scenario against a test-mode
API on pull requests touching `sim/`, the device API or the widget (or nightly).

**S3.** Online orders (`/order-api` with pay at venue and the demo gateway; ordering), the kiosk
(`kioskOrder()` from `shared/kiosk.js`, public), integrated card on till and kiosk with the test provider
and declines (till), loyalty (loyalty), deliveries against supplier orders (purchasing), rota shifts
(rota), the hub trading offline (hub). Till work beyond S1: modifiers, combos, discounts, charges, voids,
refunds, transfers, split bills, priced with `shared/pos/pricing.js`. A second oracle: replay the server's
events with `applyEvent()` and `dayFigures()` and compare with its stored state. Scenarios: quiet Monday,
Friday rush, big party on a combination, no-shows, declines, a till offline.

**S4.** Many tenants, venues and devices, a ramp, latency percentiles, 429 and 5xx rates, events per
second per venue (the sequencer locks per venue).

**S5.** The simulator knows the truth the app estimates. Forecast: its demand model against the forecast
and what sold (forecast, wave 3 accuracy). Stock: dishes sold times recipes plus injected waste, against
usage and variance (recipes, stock). Cash: declared cash, expenses and wages against Cash Recon (cash).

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
  that is not quite an owner. S2's tokens end all three.
- Device prices are trusted, so S1 checks that figures agree with the scenario, not the server's pricing.
- Two dates: bookings on the service date, sales on today's trading day. Comparing booked covers with
  till covers by date will not line up until the server clock.
- Kitchen times and table turns are real seconds: reports on them mean nothing in S1.
- Each run adds a tenant; background jobs run over all of them, and the platform alert key in Redis has no
  prefix. Use the simulator's own database; `--fresh` clears it.
- One address per actor works only on loopback. Elsewhere, rate limits need S2 or S4's answer.
- Widget holds can move unlocked bookings, so the host re-reads before seating and A2 reads tables after.
- Until P0 merges the boundary holds only where `sim/` tests run; CI runs them only from S2. From P0
  CI's `areas` job checks the import rule; the test's never-list and cap still wait for S2.
- Order numbers are not unique on the server; checks are matched by id only.
- A run repeats its plan, not its outcome (D6): a failure is reported with its seed and ids and may take
  a few runs to show again.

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
  admin would still pass. S2's headless tokens (outstanding 224) end the difference.
- Q2 Server clock per tenant (offset and speed on a simulated tenant) or per process (a dedicated
  simulator API)? Per tenant fits a shared environment; per process is smaller. Settle with core before S2.
- Q3 Is a simulated tenant hidden from platform pages or shown with a label, and is the flag only ever
  set by a platform admin?
- Q4 Where do deployed runs (S2) and load (S4) run: the planned second environment, or one made per run?
- Q5 CI job on every pull request or nightly? Depends on S1's real run time.
- Q6 Is the server accepting any `unit_price` from a device intended (offline tills need it) or a gap the
  simulator should report once S3 prices with `shared/pos/pricing.js`?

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
