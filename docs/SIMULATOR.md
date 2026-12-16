# Restaurant simulator (design)

**Status: design v3, 16 Dec 2026. S1 is built, reviewed, fixed (section 8) and merged (PR #618). v3
(section 9) answers the owner's next ask, a chain of 50 venues on a busy Friday: S2 (a chain, a Friday
clock, several API processes), S3a (online and kiosk orders, the 50-venue Friday), S4 (load, local) and a
CI job, after P0. None of them is started.** v1 and v2 were written from two read-only maps of the code
(the device and till side; guests, bookings and set-up), v3 from three more (the simulator for a chain;
the clock, with experiments; the online and kiosk doors). What each wave did goes in
`docs/claude/history/sim.md`, what is left in `docs/claude/outstanding/sim.md` (S1's items start at 220,
v3's at 260), key files and mistakes in `docs/claude/areas/sim.md`. Where a wave finds this document wrong
about the code, the text is corrected and says so. Section 7 lists what v2 changed and why.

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

**How it is enforced.** `sim/test/boundary.test.mjs` is the only gate in S1. It reads every
`sim/**/*.mjs`, finds each static `import`/`export ... from`, each `import(` and each `require(`, and
fails on: a bare npm name; a built-in not allowed in that file; a relative path that climbs out of
`sim/` other than into an allowed `shared/` file; a `shared/` file that `areas.json` (read as data) claims
for an area without marking it public; any string literal path that climbs out of `sim/` (`'../../api'`)
even outside an import. `node scripts/check-areas.mjs` does not read `sim/` at all today (corrected in
the review round): its map covers only files under `api`, `admin`, `pos`, `hub`, `screen`, `shared`,
`android-app`, `office-app`, `docs/claude` and `scripts` (its `CODE` pattern), and its imports scan only
the apps' source. So a sim file claimed twice or by no area, and `docs/SIMULATOR.md`, go unseen; of the
sim area's paths it checks only `admin/src/pages/docs/simulator.jsx` and the notes files.

P0 (outstanding 220, its own small pull request; `scripts/check-areas.mjs` is a shared file): add `sim`
to the map's `CODE` pattern (and `docs/SIMULATOR.md` with it), and add `sim/` to the imports scan with
the same rule as `boundary.test.mjs` (public or unclaimed `shared/` files only, no core files), so CI
enforces both. S1 leaves the `imports` key out of `areas.json` until then.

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

Rewritten for v3 (16 Dec 2026, section 9). P0 goes first, on its own. The v3 waves follow in order, one
pull request each: S2, S3a, S4, then the CI job. Each wave lists what other areas merge first (rule 30);
none of the v3 waves needs one, apart from the CI job's own small PR. Estimates are made before the build,
as `docs/claude/estimates.md` records them; section 9.8 has the breakdown.

| Wave | What | Needs first (area) | Estimate |
|---|---|---|---|
| P0 | `check-areas.mjs` maps `sim/` and scans its imports with `boundary.test.mjs`'s rule | Its own small PR (shared file, named in the title) | S, about 0.5 h |
| S1 | One venue from nothing, one sped-up service, reconciled, local only | Nothing | Built (PR #618) |
| S2 | A chain: one tenant, N venues at once; Friday on a local stack under a faked clock; one to three API processes | Nothing | L, about 4.5 h |
| S3a | Online collection orders and the kiosk; the 50-venue Friday scenario | Nothing | L, about 4 h |
| S4 | Load mode, local: a ramp, an arrival multiplier, latency per route group, 429 and 5xx counts, events per second, the runner's own lag, thresholds | Nothing | M, about 3.5 h |
| CI | The sim unit tests in CI; a job that runs the small scenarios on pull requests touching the simulator or the doors it uses | Its own small PR (`.github/workflows/`, infra; shared, named in the title) | S, about 1 h |
| S3b | Till extras, the second oracle, more actors, a scenario library | Small device or guest routes only where a step has no door today | Not yet |
| S5 | Ground truth: forecast, stock, cash | S3a; `--real-time` Friday runs; those areas' read routes | Not yet |
| Deployed | Runs, and load, on a deployed non-production environment | Server clock per tenant (core, then till and bookings); simulated-tenant flag (core); headless tokens (core); a second environment (infra) | Not yet |

**S2, S3a, S4 and the CI job** are section 9.

**S3b** (S3 in v2, less online orders and the kiosk, which moved to S3a). Integrated card on the till with
the test provider and declines (till), loyalty (loyalty), vouchers (vouchers), deliveries against supplier
orders (purchasing), rota shifts (rota), the hub trading offline (hub). Till work beyond S1: modifiers,
combos, discounts, charges, voids, refunds, transfers, split bills, priced with `checkTotals()` and
`priceItem()` from `shared/pos/pricing.js`. A second oracle: replay the events with `applyEvent()` and
`dayFigures()` and compare with the server's stored state (its two imports take `sim/` to nine `shared/`
files: the same PR raises the boundary test's cap of eight). Scenarios: quiet Monday, a big party on a
combination, no-shows, declines, a till offline, a busy room that still seats walk-ins (227). Outstanding
260 (section 9.9).

**S5.** The simulator knows the truth the app estimates. Forecast: its demand model against the forecast
and what sold (forecast, wave 3 accuracy); it needs `--real-time` Friday runs, as a compressed run puts the
whole evening in a few minutes of the server's clock. Stock: dishes sold times recipes plus injected
waste, against usage and variance (recipes, stock). Cash: declared cash, expenses and wages against Cash
Recon (cash).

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
- A9 Boundary: `boundary.test.mjs` passes (the only gate). `node scripts/check-areas.mjs` shows no file
  claimed twice and none unclaimed among the files it reads, which today leaves out `sim/` and
  `docs/SIMULATOR.md` (section 2, P0).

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
  whose clock is that day (D-a), books the same day, and K1 checks the two dates are one.
- Kitchen times and table turns are real seconds: reports on them mean nothing in a compressed run.
  v3's `--real-time` (on the Friday clock only) makes them real, at 4.5 hours a service.
- Each run adds a tenant; background jobs run over all of them, and the platform alert key in Redis has no
  prefix. Use the simulator's own database; `--fresh` clears it. v3's stack has its own cluster and Redis
  and is thrown away at stop.
- One address per actor works only on loopback. Elsewhere, rate limits need the deployed wave's answer.
- Widget holds can move unlocked bookings, so the host re-reads before seating and A2 reads tables after.
- Until P0 merges the boundary holds only where `sim/` tests run; CI runs them only from v3's CI wave.
- Order numbers are not unique on the server; checks are matched by id only.
- A run repeats its plan, not its outcome (D6): a failure is reported with its seed and ids and may take
  a few runs to show again.

**Risks added by v3** (detail in section 9.9).

- The faked clock: only a fixed offset is safe across processes (measured: a start moment or a speed puts
  processes apart). Redis is on the real clock. `LD_PRELOAD` passes to every child process, the PDF
  service's Chromium included. Linux only.
- Several API processes: rate limits, the look-up, report and screen caches and the `pos.config` debounce
  are per process; each holds up to 29 database connections.
- A chain: a menu write signals every venue with devices (`posNotify.js`), so pairing waits for the last
  office write; the read-back caps (500 checks a venue, 800 kitchen orders per sync call); 50 kitchen
  screens poll 50 times a second.
- Online orders: one advisory lock per venue and day places them one at a time (`orderSvc.js:745`); a
  timed order waits in the kitchen until its time less the lead, so compressed runs order `asap`; only a
  `slot_unavailable` refusal is a turn-away.
- Load on four cores: the runner can be the bottleneck, and a 429 can come from how the simulator assigns
  addresses rather than from the server.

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
  **Answered for local runs in v3 (16 Dec 2026): per process**, by libfaketime with one fixed offset on a
  stack of the simulator's own, with no change to the app (D-a). Per tenant stays open for deployed runs
  (outstanding 222).
- Q3 Is a simulated tenant hidden from platform pages or shown with a label, and is the flag only ever
  set by a platform admin? (Deferred with the flag, D-g.)
- Q4 Where do deployed runs and load run: the planned second environment, or one made per run? **Answered
  in part in v3:** S4 runs locally, on this 4-core, 15 GB container, against a stack of one to three API
  processes; deployed runs and load there wait for a second environment.
- Q5 CI job on every pull request or nightly? Depends on S1's real run time. **Answered in v3:** on pull
  requests that touch `sim/`, the device, widget or order APIs (a workflow of its own with a `paths`
  filter), on the real clock, the small scenarios at `--minutes 2`; a nightly Friday job later
  (outstanding 262).
- Q6 Is the server accepting any `unit_price` from a device intended (offline tills need it) or a gap the
  simulator should report once S3 prices with `shared/pos/pricing.js`? (Still open; S3b.)
- Q7 (v3) Should a chain's venues share one kitchen flow, as an owner of 50 might? Making a shared flow
  pins every venue's current one, and a shared flow matches boxes by station name (`posSetup.js`, the
  flow routes). S2 gives each venue its own flow, S1's proven step; a shared-flow scenario is outstanding
  261.
- Q8 (v3) Should the API's rate limit count across processes (a Redis store)? Today each process counts
  its own in memory (`app.js:87-94`), as under PM2 on the server, so an address's allowance grows with
  the number of processes it reaches. S4 reports what it sees; a decision for core if it matters
  (outstanding 264).
- Q9 (v3) Is one advisory lock per venue and day on online orders (`orderSvc.js:745`) fast enough for a
  Friday peak? S4 measures `/order-api` latency at a venue under the arrival multiplier; a finding for
  ordering if not (outstanding 265).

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
`sim/` and the sim area's own notes, Docs section and changelog, except the CI wave. Where a wave finds
this section wrong about the code, the text is corrected and says so.

### 9.1 The owner's words

- 16 Dec 2026: "Can you run multiple restaurants in parallel, for example 50 restaurant chain on busy
  Friday evening?"
- The answer: each run today is one restaurant as its own tenant. Missing: (1) a chain, one tenant with N
  venues, each checked, plus the group totals; (2) Friday, as the server uses the real clock; (3) busy and
  load: online orders and the kiosk, and a load mode (a ramp, latency, error rates, events per second).
- "Lets build those extra features for the tool please".

### 9.2 Decisions

Seven were proposed (D-a to D-g). Five are adopted: D-a, D-b, D-c and D-e with rules added from the
evidence, D-g as proposed. Two are changed: D-d (what goes in S3a) and D-f (where the scenario job lives).
Nothing in the code blocks any of them.

**D-a. Friday by a faked clock per process, local only, no app change. Adopted, with five rules.** The
launcher starts a Postgres cluster of its own and the API processes under libfaketime, so "now" is the
chosen moment (by default the coming Friday at 16:30 venue time) and time runs at real speed. The pattern
is the CI lessons skill's `fake-clock-run.sh`; the simulator gets its own copy in `sim/scripts/`, never a
dependency on the skill folder.

1. **One fixed relative offset for every process.** `FAKETIME=+<n>s`, where n is the target moment (venue
   time, as UTC, British Summer Time included) less the real time, worked out once by the launcher and
   given to Postgres, each API process and the runner. Measured: two node processes started 3 s apart read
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
5. **Linux only, with no keys.** libfaketime needs `LD_PRELOAD`; on a Mac `DYLD_INSERT_LIBRARIES` is
   stripped from system binaries, there is no `/proc` and BSD `date` has no `-d`. The launcher refuses there
   with words; `local-api.sh` (real clock) still works on a Mac. The stack's environment has no model key
   (`ANTHROPIC_API_KEY` unset: the local-info job would call a model) and no mail key, and the simulator
   calls no PDF route (`LD_PRELOAD` passes to the Chromium the PDF service starts).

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
  matches boxes by station name: another path, a scenario of its own later (Q7, outstanding 261).
- One world per venue: its own ledger and `maxSeq` (the sequence is per venue, `posApi.js:855`), plan,
  service clock, kitchen, host, auditor and dates; one HTTP client for all. `reconcile()` runs per venue
  unchanged.
- The chain's own checks are C1 to C3 (A8 and A9 are S1's wave checks).

**D-c. Several API processes. Adopted, with each actor pinned to one.** Measured: two faked processes on
consecutive ports shared one database and one Redis, and a staff socket on one heard a broadcast made by a
request on the other. The launcher starts N processes on consecutive ports, as PM2 cluster does on the
server. The rate limit counts in memory per process (`app.js:87-94`), as on the server, so each actor is
pinned to one process for the run (as a kept-alive connection stays with one PM2 process) and its 200
calls a minute mean what they mean on one process. A venue's till and kitchen screen are always on
different processes when there are two or more, so each venue's A5 crosses the Redis relay (rule 16); its
till and counter post to different processes at once, so the sequencer's advisory locks
(`posSvc.js:700, 799`) are tried across processes. Per-process state to know: the 30 s look-up cache, the
60 s report cache (read with `fresh: true`), the 15 s screen cache and the `pos.config` debounce per tenant
(`posNotify.js:13-22`). Every process starts every job worker, as under PM2. At most three processes on
this 4-core container, beside Postgres and the runner. `sim/*.mjs` may not start processes (`child_process`
and `cluster` are forbidden by the boundary test), so the launcher stays bash.

**D-d. Busy Friday actors. Changed: online orders and the kiosk now (S3a); till extras and the second oracle
later (S3b).**

- Online collection orders through `/order-api`, paid at the venue or through the demo gateway (it trusts
  the browser; no money moves). Changed: in a compressed run every online order is `asap`. A timed order is
  held in the kitchen until its time less the lead (`fire_at`, `kitchenSvc.js:1142-1146`), which on the
  server's real-speed clock falls after the run has ended. `--real-time` runs pick slots.
- Kiosk orders through the kiosk device's doors, built with `kioskOrder()` from `shared/kiosk.js` (kiosk,
  public) as the kiosk app does, paid with a test card machine (approved or declined) or at the counter.
- The `friday-chain` scenario: 50 venues, the Friday rush.
- Till extras (modifiers, combos, discounts, charges, voids, refunds, transfers, split bills) are not small:
  each needs set-up of its own and pricing with `shared/pos/pricing.js`. The second oracle is small in code
  but proves little now: `/pos-api/sync?since=0` starts again with states and no events
  (`posApi.js:859-865`), so no door returns a venue's events from its first one, and a replay of the
  simulator's own events runs the same `applyEvent()` the server runs. It earns its place beside the till
  extras, where the projection has most to get wrong. Both go to S3b (outstanding 260). The kiosk alone
  takes `sim/` to seven `shared/` files, under the boundary test's cap of eight (`boundary.test.mjs:216`);
  the oracle's two would make nine.

**D-e. Load mode, local. Adopted, with the runner measured as well as the server.** It runs on this
container (4 cores, 15 GB). Every call's time is recorded by route group in every run (it costs little);
thresholds apply only when a scenario sets them. On four cores the runner can be the bottleneck, so the
report gives its event-loop lag and its late starts beside the server's figures (L3), and the launcher
samples each process's CPU and memory. A 429 can come from how the simulator assigns addresses, so a busy
venue gets several tills. Defaults come from S4's calibration runs, not from this document.

**D-f. CI. Changed: the scenario job in a workflow file of its own.** The sim unit tests join the
shared tests job in `ci.yml`. The scenario job goes in `.github/workflows/sim.yml`, whose `paths` filter
runs it only on pull requests touching the simulator or the doors it uses: `ci.yml` has no filter and runs
every job on every pull request, and a filter inside a job needs an extra diff step. The job runs on the
real clock: the CI Postgres service container cannot be started under libfaketime. A Friday job (faketime
and Postgres binaries on the runner itself, nightly) is later (outstanding 262). Its own small PR (infra;
shared, named in the title), after S4.

**D-g. Deferred: the simulated-tenant flag (223), headless tokens (224), the app-level clock (222).
Adopted.** They matter only on a deployed environment, and none exists for the simulator. One rule of 221
applies from S3a all the same: an online order needs a guest email (`orderApi.js:108-112`), so every
address is at `sim.invalid` and the stack carries no mail key.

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
6. The clock: the probe's checks, the same-day service date, `--real-time`; K1 and P1.
7. The report: `venues[]`, `chain`, `clock`, `processes`.

**The stack.**

```
bash sim/scripts/stack.sh start <name> [--at '<when>'] [--tz <zone>] [--processes 1..3] [--port <first>]
bash sim/scripts/stack.sh run <name> -- <command ...>
bash sim/scripts/stack.sh status <name>
bash sim/scripts/stack.sh stop <name>
```

- `start` refuses (exit 2, with what is missing) unless it runs on Linux with `/proc`, Postgres binaries
  (`pg_config --bindir`, else the newest `/usr/lib/postgresql/*/bin`) and `redis-server`, and, with `--at`,
  libfaketime (`/usr/lib/*/faketime/libfaketime.so.1`) and GNU `date`.
- `--at` is read by `date -d` in the venue's zone (`--tz`, default `Europe/London`): `'friday 16:30'` is
  the coming Friday at 16:30 at the venue. Without `--at` the stack runs on the real clock: several
  processes and a private Redis on any day.
- Postgres: `initdb` into `/tmp/sim-stack-<name>` (a short socket path; as the `postgres` user when run as
  root, which `initdb` refuses; as the user otherwise), started under libfaketime with
  `-c max_connections=200 -c timezone=UTC`; the role `maca_app` (not a superuser, rule 27) and the database
  `macaroonie_test_stack_<name>`. Redis: `redis-server --port <p> --save '' --appendonly no --daemonize
  yes`. Their ports come from a hash of the name, the next free one when taken.
- Migrate once (about 5 s for 355 migrations under the faked clock, measured), then the platform admin row
  (D3), once.
- N API processes on `--port` (default 3191) and the ports after it: `PORT`, `NODE_APP_INSTANCE`, `TZ=UTC`,
  `NODE_ENV=test`, `LOG_LEVEL=warn`, one `DATABASE_URL`, `REDIS_URL` and `QUEUE_PREFIX`, the faked clock
  (`LD_PRELOAD`, `FAKETIME`, `FAKETIME_DONT_FAKE_MONOTONIC=1`) with `--at`; `.invalid` Auth0 values, a
  placeholder Stripe test key, no model or mail key. It waits on `/api/health` per port (exit 1 when one
  never answers 200). Two processes were up in under 20 s, about 290 MB each when idle (measured).
- `sim/.runs/stack-<name>/` holds `env` (the clock, `SIM_BASES`, `SIM_CLOCK_AT`), the pid files and the
  logs. `run` runs one command under that env: the runner on the stack's clock, with its bases.
- `stop` stops the API processes, Redis and the cluster by their own pid files (a leftover cluster is
  found through `postmaster.pid` and `/proc`, never a pattern over command lines) and removes the cluster;
  the logs stay. Each `start` is a fresh database. A Friday stack's clock runs on at real speed, so each
  Friday run starts a fresh stack.
- `local-api.sh` stays as it is: one process on the real clock on the shared cluster, the quickest path and
  the one that works on a Mac.

**The runner.**

- `--base` takes a comma list; its default is `SIM_BASES` (set by `stack.sh run`), else S1's address. Each
  base passes `baseProblem()`, or the run exits 2 before any request.
- The probe runs on each base: `GET /api/me` (a platform admin) and its `Date` header against the runner's
  clock (at most 5 s apart, else exit 2: run the runner with `stack.sh run`).
- A scenario with a `clock`, for example `{"weekday": 5, "before": "17:15"}`, needs the server's
  venue-local now on that weekday and before that time, else exit 2 (start the stack with `--at`). Its
  service date is today (`serviceDate()` gains a same-day option), so bookings and sales share one date.
  Guests see only slots after now (migration 346), so the booking phase must end before the first slot:
  the default moment is 16:30 for a 17:30 opening, and the runner warns when the phase ends later.
- `--real-time` (with a `clock` only): speed 1; the service clock opens at the venue's opening on the
  server's clock, and the runner waits for it. A whole service takes 4.5 hours. Without it the service is
  compressed into `--minutes` as in D4: the server sees the evening within those minutes of Friday's
  trading day, so its half-hour slots read 16:40 to 17:00, not the evening (S5 needs `--real-time`).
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
4. Addresses: venue n's actors are `actor('v07/<name>', 1000 * n + k)` (the `10.77.x.y` range holds
   64,000), so no two venues share one, and each venue's office has its own (the link route allows 20 a
   minute per address, `posSetup.js:1295`). Tenant-level calls are tagged `chain/`.
5. Pinning, with N processes: venue n's till and host on base n mod N, its kitchen screen on (n + 1) mod
   N, its counter on (n + 2) mod N, each guest by its number. The report lists each venue's devices and
   their base (`assign`).

**The run.** Every venue's booking phase runs at once (at most 32 requests in flight across the chain),
then every venue's service at once (`Promise.all`), then each venue's close. Each kitchen screen polls once
a second (50 a second for 50 venues); a template may set `kitchen_poll_ms`.

**Read-back.** Per venue, S1's read-back with an auditor at that venue's address, six venues at a time;
check states eight at a time, not one by one; sync reads from the venue's own `maxSeq`. Per venue
`reconcile()`, unchanged, on its ledger, read-back and HTTP errors (split by the venue tag). Then, once
every day is closed, the chain's read-back:

- `GET /api/venues`, for C1;
- `GET /api/forecast/sales?from=D&to=D` with no venue, so every venue per channel (`salesForecast.js:163`;
  its figure is sales after discounts with VAT in, which adds up to the Z's net: the header of
  `channelSalesSvc.js`);
- `POST /api/reports/preview` with `fresh: true` (`reports.js:498`), past the 60 s per-process cache:
  `till.checks` by `venue.name` (closed checks: sales, check count, covers) and `till.days` by venue (closed,
  cash expected).

**The plan.** `buildChainPlan(scenario, seed)`: `makeRandom(seed)`; a `fork('venue:' + n)` per venue picks
its template from the mix by weight (from S4 also its wave), then `buildPlan(template, seed + ':v' + n)`.
Adding a venue moves no other venue's plan. The hash is over `{version: 2, venues}`. `buildPlan()` is
unchanged, so S1's scenarios keep their hash (`4a3f0097be87d860` for seed 42) and run as a chain of one.

**Scenarios.** A chain scenario names venue templates in `sim/scenarios/venues/`; a template is S1's body
without `name`, `menu` and `real_minutes` (the chain's own). S1's two files stay as they are.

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
  "real_minutes": 5,
  "expect_chain": { "venues_ok": 3 }
}
```

`friday-small.json` is the same with `"clock": {"weekday": 5, "before": "17:15"}`. `scenarioProblems()`
refuses a chain of more than 100 venues, a missing template or one that holds a `menu`, a mix with no
weight, and a venue whose plan passes the read-back caps: 500 checks (the checks route's `limit`,
`posSetup.js:2557`) or 800 kitchen orders (one sync call, `kitchenSvc.js:1056`).

**Report additions.**

- `venues: [{n, name, template, plan_hash, ids, dates, counts, checks, mismatches}]`: each venue as S1's
  report is today.
- `chain: {tenant, venues, totals: {ledger, forecast, reports}, checks}`.
- `clock: {mode: 'real' | 'faked', at, zone, venue_date, weekday, skew_ms}` (skew per base, at the start
  and the end).
- `processes: [{base, actors, calls, errors, health_at_end}]` and `assign`.
- The top-level `checks` roll up: A1 is ok when every venue's A1 is, and so on; then C1 to C3, K1, P1.
  Mismatches carry `venue`; the top level keeps the first 200 and counts the rest (each venue keeps all of
  its own).

**Done when.**

- `chain-small.json`, seed 42, exits 0 twice on `local-api.sh` (real clock, one process).
- `friday-small.json`, seed 42, exits 0 twice, each on a fresh `stack.sh start fri --at 'friday 16:30'
  --processes 3`; K1 and P1 pass, and the report has one date for bookings and sales.
- `chain-small.json --venues 10` exits 0 on the real clock.
- `s1-small.json` still exits 0, with its plan hash for seed 42 unchanged.
- Refusals, each exit 2: a base list with one non-local address, before any request; a runner not on the
  stack's clock (more than 5 s off) and `friday-small.json` on a stack whose day is not a Friday, after
  the probe and before any set-up; `stack.sh start --at` with libfaketime missing, before anything starts.
- Unit tests: the chain plan (a venue added moves no other), scenario problems, the clock (same day,
  weekday, skew), C1 to C3, K1 and P1 with faults put in (a venue's forecast row 100p off, a venue
  missing, one venue failing A3), the guard with several bases. The boundary test passes, still six
  `shared/` files.
- `stack.sh stop` leaves no process and no cluster (checked with `status`).

**Files** (all in `sim/`, plus the area's notes):

| File | What changes |
|---|---|
| `sim/scripts/stack.sh` | New: the stack (D-a, D-c) |
| `sim/run.mjs` | Arguments (`--base` list, `--venues`, `--at-once`, `--real-time`), the probe and clock checks per base, then the chain run; the one-venue phases move out |
| `sim/lib/chain.mjs` | New: the tenant, the venue pools and two passes, a world per venue, every service at once, the chain's read-back |
| `sim/lib/venue.mjs` | New: one venue's phases (bookings, service, close, read-back), moved from `run.mjs` |
| `sim/lib/setup.mjs` | `setupTenant()` and `setupVenue(n)`; the shared menu; a slug per venue; devices per template |
| `sim/lib/http.mjs` | Several bases, each actor pinned to one; the `Date` header in each answer; the venue tag on each error |
| `sim/lib/plan.mjs`, `scenario.mjs`, `clock.mjs` | `buildChainPlan()`; chain scenarios, templates, `clock` and the caps; the same-day service date, the clock checks, `--real-time` |
| `sim/lib/reconcileChain.mjs` | New, pure: C1 to C3, K1, P1 |
| `sim/lib/report.mjs` | `venues[]`, `chain`, `clock`, `processes`, the roll-up |
| `sim/lib/actors/*.mjs` | Addresses and bases from the venue's world; servers spread over the tills; the kitchen's poll interval |
| `sim/scenarios/` | `venues/small.json`, `venues/busy.json`, `chain-small.json`, `friday-small.json` |
| `sim/test/` | `chain`, `clock`, `scenario` and `reconcileChain` tests; `guard` with several bases |
| Notes | `sim/README.md`, this document, `docs/claude/areas|history|outstanding/sim.md` (260 to 266 filed), `admin/src/pages/docs/simulator.jsx`, a changelog file; `docs/claude/estimates.md` and `docs/claude/OUTSTANDING.md` (shared, named in the title) |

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

**Estimate.** L, about 4.5 h: the stack 45 min; the set-up split and two passes 35; the chain plan,
scenarios and templates 20; worlds, addresses, pinning and several bases 30; the read-back per venue and
the chain's, with C1 to C3, K1 and P1, 45; the report 15; tests 25; runs 40 (chain-small twice,
friday-small twice, ten venues, S1 again); notes 20.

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
   only with `--real-time`), the guest's email at `sim.invalid`, `consent_words` the fingerprint; for
   `demo`, `POST /order-api/orders/:token/payments/:id/confirm` with `succeed`, or `fail` for the planned
   share (that guest leaves). A 422 `slot_unavailable` is a turn-away; any other 422 is unexpected (A7).
3. The office side of an online order: the kitchen bump moves it to `ready` (asynchronous, after the reply:
   poll `GET /api/orders/:id` up to 30 s); at collection a pay-at-venue order is marked paid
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
   `payment.added {tender: 'cash'}` and `check.closed`. Then `POST /pos-api/events`.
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
room with 20 widget guests, 6 walk-ins, 14 counter, 16 online and 20 kiosk orders, one till.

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
  "real_minutes": 20,
  "expect_chain": { "venues_ok": 50 }
}
```

A first sum from S1's run (714 calls for 34 parties at one venue): about 5,000 parties and orders across
the chain, about 105,000 calls plus 60,000 kitchen polls in a 20-minute service, so about 130 requests a
second, and about 40,000 till events. S4 measures it.

**Report additions.** Per venue, `counts` gains online placed, turned away and failed at payment, and kiosk
orders, declined and paid at the counter; `ids` the kiosk and its card machine. `chain.totals` per channel.

**Done when.**

- `friday-small.json` (three venues with online and kiosk), seed 42, exits 0 twice on a fresh Friday stack
  with three processes.
- `friday-chain.json` exits 0 once at `--minutes 20` on a fresh Friday stack with three processes; its
  timings, calls and peak figures go in the history and estimates notes.
- `chain-small.json` and `s1-small.json` still exit 0, S1's plan hash unchanged.
- Unit tests with faults put in: an online order missing, its total off, a failed demo payment placed, a
  kiosk decline that made a check, a kiosk check in the wrong channel; each gives exit 1.
- The boundary test passes with seven `shared/` files.

**Files.** `sim/lib/actors/online.mjs` and `kiosk.mjs` (new); `kitchen.mjs` (online orders), `counter.mjs`
(kiosk orders paid at the counter); `sim/lib/setup.mjs` (ordering settings, menu times, card machines,
kiosk pairing); `plan.mjs` (online and kiosk orders on forks of their own, so a scenario without them keeps
its hash); `ledger.mjs`, `reconcile.mjs`, `reconcileChain.mjs`; `sim/scenarios/venues/friday-*.json`,
`friday-chain.json`, `friday-small.json`; tests; notes as in S2.

**Commands.**

```
bash sim/scripts/stack.sh start fri --at 'friday 16:30' --processes 3
bash sim/scripts/stack.sh run fri -- node sim/run.mjs --scenario sim/scenarios/friday-chain.json --seed 42 --minutes 20
bash sim/scripts/stack.sh stop fri
```

**Estimate.** L, about 4 h: online set-up and the guest 45 min; the kiosk, its card machine and the
counter's part 50; the kitchen's online orders 15; the ledger, A10, A11 and the kiosk in A6 30; C2's
channels 10; templates and scenarios 15; tests 20; runs 50 (friday-small twice, the 50-venue Friday about
30, the others again); notes 15.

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
   for orders scale with it; booking floors do not (the room caps them).
3. The ramp (`load.waves`): venues start their service in waves, each wave `after_mins` real minutes after
   the first.
4. Rates and faults: accepted events per second per venue (mean, peak over 10 s) and for the chain; 429
   and 5xx per group and per minute; refused events by code; conflicts per venue; duplicate answers
   (network retries).
5. The runner measured: event-loop lag (`monitorEventLoopDelay` from `node:perf_hooks`, allowed for
   `sim/lib/load.mjs` only) and late starts (a party or order that began more than 2 s of real time after
   its moment).
6. The sampler: `stack.sh run` samples each process's CPU and memory every 5 s with `ps` into
   `sim/.runs/stack-<name>/usage.csv`; `report.mjs` sums it up (peak and mean per process).
7. Thresholds and L1 to L3; calibration runs set `friday-chain-load.json`'s thresholds.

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

The numbers are placeholders until the calibration. A7 stays strict: a run meant to find where the stack
bends is expected to exit 1 and is read for its figures (the report is written whatever the exit).

**Report additions.** `load: {groups: {name: {count, p50, p95, p99, max, s429, s5xx}}, per_minute,
events_per_sec: {chain, venues}, refused_by_code, conflicts, duplicates, runner: {lag_p99, lag_max,
late_starts}, usage: {process: {cpu_peak, rss_peak}}, thresholds}`.

**Fit.** Three API processes, Postgres, Redis and the runner on 4 cores; memory is not the limit (an idle
API process about 290 MB, measured). CPU is: the calibration finds the arrival rate the box takes, and a
busy template uses two tills so one till's address does not hit 200 a minute.

**Done when.**

- `friday-chain` on a three-process Friday stack at `--minutes 20`, 10 and 5, and at `--arrivals-x` 2 and 3:
  each report holds L1's figures; where the stack bends (p95 of `pos-events` past 500 ms, a 5xx, or L3
  failing) is recorded in the history and estimates notes.
- `friday-chain-load.json` with thresholds from the calibration exits 0; a copy with one threshold made
  too tight exits 1 on L2 alone; a run starved on purpose shows L3 failing and marks L2 as not the server's.
- Peak memory of every process together stays under 8 GB, and none is killed.
- Unit tests: percentiles from the histograms, thresholds, events per second; the boundary test with
  `node:perf_hooks` for one file.

**Files.** `sim/lib/load.mjs` (new); `sim/lib/http.mjs` (the histograms), `plan.mjs` (multiplier, waves),
`chain.mjs` (the waves start), `report.mjs` (`load`, the usage summary), `sim/scripts/stack.sh` (the
sampler); `sim/scenarios/friday-chain-load.json`; `sim/test/load.test.mjs`, `boundary.test.mjs`; notes.

**Commands.**

```
bash sim/scripts/stack.sh start load --at 'friday 16:30' --processes 3
bash sim/scripts/stack.sh run load -- node sim/run.mjs --scenario sim/scenarios/friday-chain-load.json --seed 42 --minutes 10 --arrivals-x 2
bash sim/scripts/stack.sh stop load
```

**Estimate.** M, about 3.5 h: route groups and histograms 20 min; multiplier and ramp 25; rates, faults
and the runner's lag 25; the sampler 15; thresholds and L1 to L3 15; tests 15; calibration runs 75;
notes 20.

### 9.6 The CI job

**Goal.** CI runs the simulator's unit tests on every pull request and its small scenarios on the ones
that touch it or the doors it uses.

**Stories.**

1. `ci.yml`, the shared tests job: `node --test sim/test/*.test.mjs` (no services: the unit tests make no
   requests). With it the boundary test's cap is a CI failure, so S3b raises it in its own PR.
2. `.github/workflows/sim.yml` (new): on `pull_request` with `paths` (`sim/**`,
   `api/src/routes/posApi.js`, `posSetup.js`, `widgetApi.js`, `orderApi.js`, `orders.js`,
   `api/src/services/posSvc.js`, `kitchenSvc.js`, `orderSvc.js`, `shared/pos/**`, `shared/kiosk.js`) and on
   `workflow_dispatch`. Postgres 16 and Redis 7 service containers as in the API tests job; `local-api.sh
   start` with `PG_ADMIN_URL` set to the service's admin address (`scripts/test-env.sh` reads it); the real
   clock; `s1-small.json` and `chain-small.json` at `--minutes 2`; both reports kept as the job's
   artifacts; any non-zero exit fails the job. About 8 to 10 minutes.
3. Notes: infra's area notes (the job), sim's (how to read a failed run).

**Done when.** A pull request touching `sim/` runs both scenarios to exit 0; one touching none of the
paths skips the job; the shared tests job runs the sim unit tests.

**Files.** `.github/workflows/ci.yml` (one step), `.github/workflows/sim.yml` (new); `docs/claude/areas/infra.md`
and `sim.md`; a changelog file. Its own small PR (infra; shared, named in the title).

**Estimate.** S, about 1 h: the workflow 25 min; a CI round trip 20; fixes and notes 15.

### 9.7 The named checks

A1 to A7 run per venue from S2 (section 5). A8 and A9 stay S1's wave checks; each v3 wave's own acceptance
is its "Done when" list.

| Check | Level | From | Passes when |
|---|---|---|---|
| A1 to A7 | each venue | S1, per venue from S2 | As in section 5, on the venue's ledger, read-back and calls; A1 against the chain's shared menu |
| A10 Online | each venue | S3a | Every order placed is in `GET /api/orders?venue_id&date&include_unpaid=1` with the ledger's lines, total and VAT (quantity times the scenario's price; VAT by `vatIncluded()`), `completed`, paid by the planned method; a failed demo payment left no placed order, no kitchen order and no sale; each placed order reached the kitchen once as `web-<id>` and was finished once; no order is in a check or the Z; every email is at `sim.invalid`; the floor (`min_online_orders`, `max_online_turned_away`), where only `slot_unavailable` is a turn-away |
| A11 Kiosk | each venue | S3a | Every kiosk order is a closed counter check from the kiosk with the ledger's lines and total; a card order has one `card_integrated` payment naming an approved attempt for its amount (each attempt read by id as the kiosk: a kiosk may call only its listed routes, `posApi.js:178`); a decline not retried left no check; a counter-paid order was closed by the counter's cash payment; the floor (`min_kiosk_orders`) |
| C1 Chain set-up | chain | S2 | One tenant; `GET /api/venues` holds exactly the N venues made, with their names and slugs; one tenant-wide menu, published, named by every venue's stream; every tenant-level call answered as expected |
| C2 Group figures | chain | S2 (kiosk and online channels from S3a) | Per venue, the ledger equals the forecast reader's channels (till: table and counter checks; kiosk: kiosk checks; online: orders placed) and the reports engine's sales, checks and covers (`till.checks`) and cash expected (`till.days`); each reader's group total equals the sum of the ledgers; till and kiosk `final` at every venue (online stays "so far" until the day is over) |
| C3 Every venue | chain | S2 | Every venue passed A1 to A7 (and A10, A11 from S3a); the report names each venue that did not |
| K1 Clock | run | S2 | Each base's clock within 5 s of the runner's at the start and the end; per venue, the service date of the bookings equals the business date of the day closed; with a `clock`, that date is on the weekday asked |
| P1 Processes | run | S2 | Every base answered the probe and `/api/health` with 200 at the end and served calls; with two or more, each venue's till and kitchen screen were on different bases and that venue's A5 passed (from S3a also A10: an online order placed on one base reached a kitchen screen on another) |
| L1 Load figures | run | S4 | Every figure in `load` was gathered (always ok otherwise) |
| L2 Thresholds | run | S4 | Each threshold the scenario sets is met; with none set, skipped |
| L3 The runner kept up | run | S4 | The runner's event-loop lag p99 is under 100 ms and under 1% of parties and orders started late; when it fails, the report says the run measured the runner, and L2's failures are marked so |

### 9.8 Estimates

Made before the build, as `docs/claude/estimates.md` records them. S1 was estimated at M, about 3 h, and
took about 44 min to build and 18 to fix, so these may well come in under; run time sets a floor that does
not shrink (about 40 min of runs in S2, 50 in S3a, 75 in S4, 10 in the CI job).

| Wave | Size | Estimate | Of which runs |
|---|---|---|---|
| P0 | S | about 0.5 h | none |
| S2 | L | about 4.5 h | about 40 min |
| S3a | L | about 4 h | about 50 min |
| S4 | M | about 3.5 h | about 75 min |
| CI | S | about 1 h | about 10 min (one CI round) |
| All | | about 13.5 h | about 3 h |

### 9.9 Risks, and what v3 leaves for later

**Risks.**

- The faked clock. Only a fixed offset is safe (D-a). Redis is on the real clock (nothing reads its time
  today: a new Lua script calling `TIME` would split the clocks). `LD_PRELOAD` passes to every child, the
  PDF service's Chromium included. Linux only. A Friday stack's clock runs on at real speed, so a run that
  starts late finds guests' early slots gone (the runner warns).
- A compressed Friday is Friday's trading day, not Friday's hours: the server sees the evening in a few
  minutes. Only `--real-time` (4.5 hours) puts sales in their half hours.
- Several processes: rate limits and caches per process (D-c); 29 connections each; every process runs
  every job worker; the `pos.config` debounce per process, so 50 venues hear N signals for one write.
- A chain: pairing must come after every office write (D-b, set-up step 3); the set-up route reads every
  venue's stations each time (`sharedPlaces`, `posSetup.js:588-617`), small but growing with N squared;
  the read-back caps (500 checks, 800 kitchen orders per call) bound a venue's plan.
- Online orders: one advisory lock per venue and day (`orderSvc.js:745`) places them one at a time, the
  live menu loaded inside it, so a busy venue's `/order-api` latency is the lock's (Q9); only
  `slot_unavailable` is a turn-away, or a run passes with every guest refused (the S1 lesson); online status
  moves and kitchen hand-offs happen after the reply, so reads poll; an unpaid demo order holds its slot for
  30 minutes until the sweep.
- The kiosk: a test card machine takes one payment at a time (409 `busy`), so each kiosk has its own; card
  attempts are limited to 60 a minute per device (`posApi.js:773`), which a sped-up kiosk at x3 stays
  under; the server does not check kiosk prices (Q6).
- Load on four cores: the runner may bend before the API (L3); a 429 may come from the simulator's address
  plan; 50 venues mean about 250 sockets.

**Later** (outstanding numbers, filed by S2):

- 260 S3b: till extras, the second oracle, integrated card on the till, loyalty, vouchers, deliveries, rota,
  the hub offline, the scenario library (227's list less online and the kiosk).
- 261 A chain on one shared kitchen flow (Q7).
- 262 A Friday job in CI, nightly: faketime and Postgres binaries on the runner itself; a `--real-time`
  Friday now and then.
- 263 Days back to back on one stack: a jump to Saturday through a shared faketime file (processes disagree
  for up to the file cache, about 10 s; never a jump backwards).
- 264 Rate limits across processes (Q8): a finding for core if S4 shows it matters.
- 265 The online order lock (Q9): a finding for ordering if S4 shows it.
- 266 Friday runs on a Mac: through a Linux container; the real-clock path works there today.
