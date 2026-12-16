# Restaurant simulator

Covers: the simulator in `sim/`, which runs a venue against a local Macaroonie API through the doors real guests, devices and staff use (`/widget-api`, `/pos-api` with a paired device, `/api` as an owner, the websocket), then reconciles what Macaroonie reports with its own record. The design is `docs/SIMULATOR.md`.

Key files and mistakes to avoid for this area: read it before changing code here. What shipped and when is in `docs/claude/history/sim.md`, what is left in `docs/claude/outstanding/sim.md`; the index of all areas is in `CLAUDE.md`.

## The boundary

`sim/` is a black box. It imports its own files, a short list of `node:` built-ins, and `shared/` files that `areas.json` marks public for their area or that no area claims; never `api/`, `admin/`, `pos/` or core files. No npm packages (Node 22.4 or later: global `fetch` and `WebSocket`). `sim/test/boundary.test.mjs` is the only gate until P0 (outstanding 220): `scripts/check-areas.mjs` reads none of `sim/` or `docs/SIMULATOR.md` today, neither for the map (claimed once, claimed at all) nor for imports. The area's `public` list is empty: nothing in the app imports the simulator.

## Key files

Paths are from the repo root.

- `sim/run.mjs`: the run. `--base` (default `http://127.0.0.1:3093`), `--scenario`, `--seed`, `--minutes`, `--out`. Guards the address and probes `GET /api/me` (exit 2 on failure), builds the plan, sets the venue up, books, runs the service (parties, walk-ins and counter orders at once), closes the day, reads everything back (`readBackAll()`, in its own step whenever the venue exists, each part on its own; the day report only when the day closed), reconciles, writes the report. Exit 0 all matched, 1 any mismatch, refused event, failed step or unexpected answer, 2 could not start.
- `sim/lib/http.mjs`: `baseProblem()` (only `http://` to localhost, 127.0.0.1 or [::1], no path, no credentials), `makeClient()` (every call: one `X-Forwarded-For` per actor from `actor(name, n)`, expected statuses per call, 429 and 5xx never expected, redirects never followed (`redirect: 'manual'`), network retries only for reads and device events, a record of every call).
- `sim/lib/random.mjs`: `makeRandom(seed)` (sfc32 seeded through splitmix32; `fork(label)` per guest so adding one shifts no other). `sim/lib/plan.mjs`: `buildPlan(scenario, seed)` (plain data, no requests), `planHash()`, `tipOn()`, `cashTendered()`.
- `sim/lib/clock.mjs`: the service clock (`makeServiceClock()`: a service of N minutes in `--minutes` real minutes), `serviceDate()` (the venue's next open day: bookings use it), `tradingDayWarning()`. The server's clock is real (S2 brings one the simulator controls).
- `sim/lib/scenario.mjs`: `loadScenario()`, `scenarioProblems()` (refuses a scenario whose longest stay overruns a booking, or whose `expect` asks for more than it plans), `outcomeFloor()` (A2's floor from `expect`: `min_widget_bookings`, `min_walk_ins`, `max_turned_away`; one widget booking and one walk-in by default), `dishesOf()`. Scenarios: `sim/scenarios/s1-small.json`, `s1-busy.json` (walk-ins waived: outstanding 227).
- `sim/lib/setup.mjs`: `setupVenue()`, the venue from nothing in twelve steps (D9): tenant, venue, schedule and rules, tables and the combination, menu (`menuSaveBody()`, whole tree), revenue stream with the menu, staff with till roles, the kitchen station and flow, the devices paired (no till layout: S1 makes none). `sim/lib/devices.mjs`: `pairDevice()`, `makeDevice()` (config, posts, the socket with each `pos.seq` it heard).
- `sim/lib/events.mjs`: `event()`, `lineFor()` (`posTax()` gives `vat_rate` and `tax_rate_id` as the till's `addItem` does), `send()` (one POST, the answer recorded; a refused event is never resent, D12).
- `sim/lib/actors/`: `guest.mjs` (widget slots, hold, confirm or leave; one retry on a 409), `host.mjs` (bookings read back, statuses, walk-ins through the staff hold, the overlap check at each seat), `server.mjs` (table checks: open, rounds, pay, close), `counter.mjs`, `kitchen.mjs` (the kitchen screen's sync, one way to finish each round, D14), `manager.mjs` (closes the day with the cash expected).
- `sim/lib/ledger.mjs`: the simulator's own record and `expectedDay()` (the Z from the ledger, VAT per rate with `vatIncluded()` from `shared/orderPricing.js`); `findOverlaps()`. `sim/lib/reconcile.mjs`: checks A1 to A7, pure; an input the read-back did not reach (undefined) is one `read back: ...` mismatch in its check. `sim/lib/report.mjs`: `buildReport()`, `exitCode()`, `writeReport()`.
- `sim/scripts/local-api.sh`: `start [name] [port] [--fresh]` (TZ=UTC, `scripts/test-env.sh <name>`, the platform admin row, the API in test mode, pid in `sim/.runs/`; exit 1 unless `/api/health` answers 200), `stop [name]` (that pid only).
- Tests: `sim/test/*.test.mjs` (random, plan, guard, ledger, reconcile with faults put in, boundary). Run `node --test sim/test/*.test.mjs` from the repo root, or `npm test` in `sim/`.
- `admin/src/pages/docs/simulator.jsx`: Docs → Restaurant simulator (order 475). No Help section: no operator sees the simulator.

## Mistakes to avoid

- **Never point the simulator at anything but a local API.** `baseProblem()` refuses every other address before a request is made, and the test sign-in it uses exists only in test mode. Do not loosen the guard for a deployed environment: S2 brings a simulated-tenant flag and headless tokens first.
- **Never import from `api/`, `admin/`, `pos/` or a core file, and add no npm package.** Run `node --test sim/test/boundary.test.mjs`. A `shared/` file another area claims must be in that area's `public` list before the simulator imports it.
- **A kitchen round is finished one way only.** `kitchen.item_done` on the last dish already records the bump (`by_items: true`); a `kitchen.bumped` after it is refused. The plan picks the way per round and the ledger records it (D14).
- **A line needs its `vat_rate`.** Take it, and `tax_rate_id`, from `posTax()` (`shared/pos/pricing.js`) as the till does; `line.added` without one is refused.
- **The server frees a table at `checked_out`, `no_show` and `cancelled`** (`booking_is_occupying()`, migration 070), so a walk-in may rightly sit at a table whose booked time has not ended. An overlap check at the end of a run compares the ledger's own times (made until freed), never the booked times alone.
- **Count socket messages by the highest `pos.seq` each socket heard, not by number or order.** One POST of several events broadcasts once, and broadcasts can arrive out of order.
- **Send `starts_at` as a full instant with `Z`** (`zonedInstant()` from `shared/localInfo.js`). The website widget sends a naive time that the API reads in its own zone (outstanding 226); the simulator must not copy it.
- **Bookings and sales sit on two dates in S1.** Bookings are for the venue's next open day (the booking cutoff and slot rules follow the real clock), sales on today's trading day. Do not compare booked covers with till covers by date until S2's server clock.
- **Start the API with `TZ=UTC`** (`local-api.sh` does). Several reads take the process's zone, and the checks were written against UTC.
- **Use the simulator's own database.** Every run adds a tenant; background jobs run over all of them. `local-api.sh start <name> <port> --fresh` remakes it.
- **A 422 on a widget hold is not a turn-away.** Only a 409 (the time was taken) is. A 422 means covers out of range, a deposit or the cutoff, none of which S1's set-up allows, so it must stay an unexpected answer (A7). Counting it as a turn-away let a run pass with every guest refused (review round, 16 Dec 2026).
- **A run needs an outcome floor.** No booking means no double booking and no check means matching totals: invariants alone pass on a server that serves nobody. Each scenario's `expect` (A2) sets the fewest widget bookings and walk-ins and the most turn-aways; when a scenario cannot seat a kind of guest on purpose, waive it there with a note and an outstanding item, never by removing the check.
- **Read back whatever the run reached, and say once what could not be read.** A step that fails before the close must not skip the read-back, or every check compares against nothing and buries the one real fault under a mismatch per booking and check. Leave an unread input undefined (an empty list means read and empty) and report it once per check.
- **Never follow a redirect.** `fetch()` follows by default and the origin check runs only before the request; `redirect: 'manual'` keeps every request on the base address (D1).
