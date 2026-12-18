# Restaurant simulator

Runs a restaurant against a local Macaroonie API the way real guests, devices and staff would, then
checks that what Macaroonie reports matches what happened. The design, its decisions and the later
waves are in `docs/SIMULATOR.md`; the notes in `docs/claude/areas/sim.md`; Docs, Restaurant simulator.

Plain Node 22.4 or later, no packages. Only an API on this computer: any other address is refused
before a request is made. **Never on the server**: both launchers refuse a deployed checkout (exit 2),
and the simulator signs in with the test-mode sign-in, which a production API does not accept.
Every API the launchers start accepts the test sign-in, so it answers on this computer only: both
launchers start it with `HOST=127.0.0.1` (`sim_api_env` in `sim/scripts/common.sh`), and nothing on
the same Wi-Fi or container network reaches it (outstanding 268, done 18 Dec 2026). A stack's Redis
and Postgres listen on localhost only too. Give a run the base `http://127.0.0.1:<port>`. An API
started any other way (a dev server, the browser-check harness) listens on every interface unless its
`HOST` says otherwise.

```
# from the repo root
bash sim/scripts/local-api.sh start sim1 3093        # database macaroonie_test_sim1, TZ=UTC; --fresh remakes it
node sim/run.mjs --base http://127.0.0.1:3093 --seed 42 --minutes 5
node sim/run.mjs --scenario sim/scenarios/s1-busy.json --minutes 2 --out /some/where/report.json
node --test sim/test/*.test.mjs                      # or: cd sim && npm test
bash sim/scripts/local-api.sh stop sim1              # stops that API's pid only
```

A chain is one tenant with several venues, each running S1's day at the same time (S2,
`docs/SIMULATOR.md` section 9). `chain-small.json` has three venues from two templates in
`scenarios/venues/`; `--venues N` (1 to 100) changes the count, `--at-once N` (1 to 32) how many
venues are set up at a time. A single-venue scenario is a chain of one, and its report keeps S1's
fields.

```
node sim/run.mjs --base http://127.0.0.1:3093 --scenario sim/scenarios/chain-small.json --seed 42 --minutes 5
node sim/run.mjs --base http://127.0.0.1:3093 --scenario sim/scenarios/chain-small.json --venues 10 --minutes 5
```

A stack of its own runs the API on a chosen clock and as several processes: its own Postgres cluster
and Redis, one to three APIs, every process on one faked clock. `stack.sh` is **Linux only** in every
mode, with or without `--at` (it reads `/proc`, uses GNU `date` and puts libfaketime in with
`LD_PRELOAD`); on a Mac only `local-api.sh` works (one process, the real clock). The runner goes under
`stack.sh run`, so it reads the same clock and gets the bases. `friday-small.json` has a `clock`
(`{"weekday": 5, "before": "17:15"}`): it books and sells on the same day, and exits 2 when the
server's clock is not that day, is before the trading day turns (04:00 at the venue) or is 17:15 or
later, or when the runner's clock is more than 5 s off. So start the run before 17:15 at the venue:
about 45 minutes after a stack started at 16:30.

```
bash sim/scripts/stack.sh start fri --at 'friday 16:30' --processes 3 --port 3111
bash sim/scripts/stack.sh status fri                 # each process's clock against the target
bash sim/scripts/stack.sh run fri -- node sim/run.mjs --scenario sim/scenarios/friday-small.json --seed 42 --minutes 5
bash sim/scripts/stack.sh stop fri                   # stops what it started; logs stay in sim/.runs
```

What `stack.sh` needs on the computer: the Postgres server binaries (`initdb`, `pg_ctl`, `postgres`;
a Postgres in Docker will not do), `psql`, `redis-server`, `node` and `curl`, `ps` (procps) and
`getconf` for the sampler beside `run`, a `postgres` user when run as root, and for `--at` libfaketime
and GNU `date`. On Debian or Ubuntu:
`sudo apt-get install postgresql redis-server faketime`. Where libfaketime is not at
`/usr/lib/<arch>/faketime/libfaketime.so.1`, set `SIM_FAKETIME_LIB=<path to libfaketime.so.1>`.
`start` names everything missing at once (exit 2).

A Friday stack's clock runs on at real speed, so start a fresh stack for each Friday run. A stack's
cluster (`/tmp/sim-stack-<name>-<hash>`) and folders carry a hash of the checkout's path, so a stack
of the same name started from another checkout is never seen, stopped or removed from this one.

A venue template may have online guests (S3a part 1): `guests.online` with an `online` block
(`{"pay_at_venue": 0.5, "demo_fail": 0.2, "basket": [1, 3]}`) and floors in `expect`
(`min_online_orders`, `max_online_turned_away`); a chain's own `ordering`
(`{"hours": [["16:00", "22:30"]], "lead_time_mins": 15, "slot_interval_mins": 15}`) sets the hours
on a Friday stack, and on the real clock they are all day. The venue's online ordering is set up in
pass 1; each guest orders through `/order-api` for as soon as possible with an email at
`sim.invalid`, paying at the venue or by the demo gateway; the venue's `orders` actor waits for
ready, takes the payment at collection and completes the order. A10 checks it all, and that no email
was sent. On the real clock an order placed in the last quarter hour before midnight is turned away
(outstanding 271).

A venue template may also have kiosk guests (S3a part 2): `guests.kiosk` with a `kiosk` block
(`{"card": 0.85, "decline": 0.05, "retry": 0.5, "basket": [1, 3]}`), `devices.kiosks` (1 to 4, one
by default) and `expect.min_kiosk_orders`. Each kiosk gets a test card machine in pass 1 and is paired
in pass 2 with settings naming the stream and its machine. A guest builds the order with
`kioskOrder()` from `shared/kiosk.js`, as the kiosk app does: by card, a payment on the machine and
the test card tapped (declined, one more try when the plan says so, else the guest leaves and
nothing is sent); or at the counter, where the counter till sends it, takes the cash and closes it.
One guest at a time per kiosk: a guest whose moment comes while it is busy waits, and the report
gives each kiosk's mean and longest wait (`kiosk_waits`). Those waits are the real milliseconds the
server took for the guest ahead, not how long a guest would queue at a real kiosk (outstanding 275). A
tap the plan asked to decline must be answered declined: a decline answered approved fails the step
and A11, and is never taken as a payment. A11 checks it all.

The Friday scenarios carry both channels: `friday-small.json` (three venues) and `friday-chain.json`
(50 venues, 8 set up at a time, 20 real minutes) mix `venues/friday-neighbourhood.json` (12 tables,
one till) and `venues/friday-high-street.json` (14 tables, two tills). Each venue has a till or two,
a counter, a kiosk, a kitchen screen and online collection. The high street is full at its peak, so
its walk-in floor is 0, as `s1-busy.json`'s is (outstanding 277).

```
bash sim/scripts/stack.sh start fri --at 'friday 16:30' --processes 3 --port 3111
bash sim/scripts/stack.sh run fri -- node sim/run.mjs --scenario sim/scenarios/friday-chain.json --seed 42 --minutes 20
bash sim/scripts/stack.sh stop fri
```

The 50-venue Friday takes about 25 minutes from start to report: set-up about 8 seconds, the bookings
about 30, the service about 23 minutes (it runs until the last guest leaves, about 15% past `--minutes`),
the read-back about a minute. Measured on 4 cores and 16 GB (S4 part 3's calibration, below): three API
processes of up to about 410 MB each, about 81,000 calls, the whole computer at most about 3.5 GB in use;
the bookings keep all four cores busy for half a minute, the service about one core. Not tried on a
smaller computer. In the service the runner prints a progress line every two minutes (`service: 19:42
on the service clock, 31 of 50 venue(s) serving, 1204 check(s) closed, 41000 call(s), no failed step
so far`); each venue logs again only when it closes.

Load mode (S4, `docs/SIMULATOR.md` 9.5): every report holds `load`, the figures that show where a
stack bends. Each call's time goes into a histogram per route group (`widget`, `office`, `pos-events`,
`pos-sync`, `kitchen-sync`, `card`, `pairing`, `order-api`, `reports`; buckets from 1 ms to 30 s, 20 to a
decade), so `load.groups` gives each group's count, p50, p95, p99, max, 429s and 5xx; `per_minute` the
calls, 429s and 5xx of each real minute; `events_per_sec` the accepted events per second of each venue
and of the chain (mean over the service, peak over any 10 s; the events after it, the kitchen's last
rounds and the close that waits for every venue's service, counted apart as `after_service`); `refused_by_code`, `conflicts` (per venue,
from its read-back) and `duplicates`; and `runner`, the runner itself measured: its event-loop lag over
the service (`lag_p99`, `lag_max`, in ms) and its late starts (a party or order that began more than
2 s of real time after its moment). The last stderr lines sum it up, as in `chain-small.json` at
`--minutes 3` on a local API (`load: kitchen-sync p95 12.6 ms, office p95 50.1 ms, widget p95 125.9 ms,
pos-events p95 141.3 ms; 0 429, 0 5xx; events 4.86/s mean, 10.8/s peak over 10 s; runner lag p99 2.1
ms, max 33.2 ms, 0 of 144 late`).

`--arrivals-x X` (1 to 10, or `load.arrivals_x` in the scenario) puts every venue's arrivals times X:
widget guests, walk-ins, counter, online and kiosk orders, seeded as before. The plan hash changes; the
log and the report give it beside the x1 hash (`load.plan_hash_x1`). Order floors scale with X; the widget
booking floor does not (the room caps it), the walk-in floor is waived above x1 (the widget guests fill the
room first; outstanding 278, done in S4 part 3), and the turned-away limits grow by the guests added. A venue that
no longer fits (250 widget guests, 500 checks) is exit 2 before any request. A chain scenario's
`load.waves` starts the venues' services in waves (`[{"venues": 10, "after_mins": 0}, {"venues": 20,
"after_mins": 2}]`, in venue order; venues past the last wave's share join it). A scenario may start from
one other file with `"extends": "friday-chain.json"` (inside `sim/scenarios/`, one level, its own keys
in the other's place and `load` its own). A scenario without `load` and without `--arrivals-x` keeps its
plan hash. The command below exits 0 since part 3 (before, the small venue's full room failed A2's walk-in
floor).

```
node sim/run.mjs --base http://127.0.0.1:3093 --scenario sim/scenarios/chain-small.json --seed 42 --minutes 3 --arrivals-x 2
```

Under `stack.sh run` a sampler runs beside the command (S4 part 2): every 5 s it writes each API
process, Redis, Postgres (with its backends, summed), the runner and the machine to
`sim/.runs/stack-<name>/usage.csv` (CPU ticks from `/proc/<pid>/stat`, memory as RSS), on the stack's
clock, and stops with the run. The report's `load.usage` sums up the run's own window: each process's
CPU peak and mean (% of one core) and memory peak and mean (MB), the machine's, and `over_512mb`, the
API processes past 512 MB by name (PM2 restarts a worker there on the server). A run off a stack has
`usage: {sampled: false, why}`. `run` hands its process to the command (`exec`), so the pid of
`stack.sh run` is the runner's: Ctrl-C, or `kill <pid>`, stops the runner itself, its exit code is the
run's, and the sampler stops by itself within 5 s. Then `stack.sh stop <name>` as ever.

A scenario may set `load.thresholds`: `p95_ms` and `p99_ms` per route group (or `all`), `max_5xx`,
`max_429`, `max_refused`, `max_runner_lag_p99_ms` and `max_rss_mb` (the busiest API process). Three
run checks join the report when it has `load` (`docs/SIMULATOR.md` 9.7): L1, every figure gathered
(usage too under a stack); L2, each threshold met, `skipped` when none is set; L3, the runner kept up
(its lag p99 under 100 ms and under 1% of starts late). When L3 fails, L2's failures are marked
`not_server`: the run measured the runner. A run meant to bend exits 1 and still writes its report;
`recheckReport()` in `lib/report.mjs` re-judges a saved report against other thresholds.

**The calibration and the load scenario** (S4 part 3, `docs/SIMULATOR.md` 9.17). Five runs of
`friday-chain.json`, seed 42, each on a fresh three-process Friday stack, one at a time on 4 cores and
16 GB. Real time is from the command to the report. The p95 figures are in ms; RSS is each API process's
peak; "in use" is the whole computer's memory at its peak.

| Run | Real time | Exit | p95 pos-events, widget, office, order-api | 429, 5xx | Events a second (mean, peak) | Runner lag p99, late | API RSS (MB) | In use | Where it bent |
|---|---|---|---|---|---|---|---|---|---|
| `--minutes 20` | 25 min 20 s | 0 | 562, 398, 224, 224 | 0, 0 | 21.3, 52 | 3.5 ms, 0 of 4,618 | 385, 406, 376 | 3.5 GB | pos-events p95 past 500 ms |
| `--minutes 10` | 13 min 9 s | 0 | 562, 447, 224, 224 | 0, 0 | 44.3, 81.2 | 5.2 ms, 0 of 4,611 | 413, 445, 361 | 3.7 GB | pos-events p95 past 500 ms |
| `--minutes 10 --venue-address` | 13 min 41 s | 0 | 631, 501, 224, 251 | 0, 0 | 42.9, 81 | 5.9 ms, 0 of 4,615 | 397, 505, 432 | 3.7 GB | pos-events and widget p95 past 500 ms; busiest address 122 a minute (61%) |
| `--minutes 10 --arrivals-x 2` | 16 min 49 s | 0 | 794, 891, 562, 398 | 0, 0 | 69.7, 124.4 | 7.3 ms, 0 of 8,855 | 644, 699, 659 | 4.6 GB | all three API processes past 512 MB two minutes into the service |
| `--minutes 5 --arrivals-x 3` | 12 min 39 s | 1 | 17,783, 1,122, 7,943, 8,913 | 12, 0 | 178.4, 359.7 | 22.8 ms, 0 of 12,517 | 808, 794, 811 | 5.4 GB | everything: four cores busy, 184 online orders not finished in time, 24 venues failed |

How to read it. pos-events is past 500 ms at its p95 in every run, with the computer mostly idle in the
service (about one core of four at x1, under two at x2): the events queue on each venue's sequencer lock and on the API's
database connections, not on CPU (outstanding 281). At x2 the API processes pass 512 MB, where PM2 would
restart them on the server (283). At x3 the computer itself is the limit: Postgres takes two to three
cores on average, and the server answers events in seconds. The runner kept up in every run (L3), so every figure
above is the server's. No process was killed, and the whole computer stayed under 5.4 GB in use. The
sampler's Postgres row sums its backends' RSS (9 to 12 GB) and its computer CPU can read past 400% when
busy: both are the sampler's, not the run's (280, 284).

`friday-chain-load.json` extends `friday-chain.json` with three waves (10 venues, then 20 after 2 minutes,
then 20 after 4) and thresholds from the `--minutes 10` run with about twice its figures as headroom
(its `about` says each one). It passed at `--minutes 10` on a fresh stack in 17 min 10 s, every threshold
met with room: p95 pos-events 501 ms (threshold 1,000), widget 398, office 159, order-api 200; no 429 or
5xx; 32.7 events a second, 78 at the busiest; runner lag p99 4 ms; API processes at most 413 MB (640);
3.6 GB in use. Run it after a change to the till, kitchen or ordering routes to see whether the server got
slower. Its thresholds were set on this computer (4 cores, 16 GB). On another computer, run it once on
unchanged `main` first: if it fails there, the computer is slower, not the server. Then judge the saved
report again against looser thresholds with `recheckReport()` (`lib/report.mjs`), or keep a copy of the
scenario with your own, and compare a change against that run, not against the figures above:

```
bash sim/scripts/stack.sh start load --at 'friday 16:30' --processes 3 --port 3161
bash sim/scripts/stack.sh run load -- node sim/run.mjs --scenario sim/scenarios/friday-chain-load.json --seed 42 --minutes 10
bash sim/scripts/stack.sh stop load
```

What a computer needs for a 50-venue run: Linux and 4 cores; 8 GB should do (at most 5.4 GB was in use,
at x3), but nothing smaller than 16 GB was tried. A run at x1 takes about 13 minutes at `--minutes 10` and
25 at `--minutes 20`, the load scenario about 17 (its last wave starts 4 minutes in), at x2 about 17, at
x3 `--minutes 5` about 13 (its bookings and read-back are longer). Start a fresh stack for each run (about 15 s) and run nothing else heavy beside it: the figures
are the whole computer's.

`--venue-address` puts every device of a venue (tills, counters, kitchen screen, kiosks) on the
venue's one address (place 9 of its block), as behind a venue's router, with no address pool; each
device keeps its process. `load.venue_address` gives each venue's busiest minute on one process from
that address against the API's 200 a minute (`of_limit`, %), by process with the devices on it. On a
three-process Friday stack, `friday-small.json --minutes 3` bent there: the kitchen screen alone made
242 calls in a minute on its process (121% of 200), and 48 of its calls were answered 429, so A4, A7
and C3 failed at two venues (outstanding 279).

```
bash sim/scripts/stack.sh start s4 --at 'friday 16:30' --processes 3 --port 3155
bash sim/scripts/stack.sh run s4 -- node sim/run.mjs --scenario sim/scenarios/friday-small.json --seed 42 --minutes 3 --venue-address
bash sim/scripts/stack.sh stop s4
```

`--base` also takes a comma list (each base one API process); each actor keeps to one base: a venue's
till, host and office on one, its kitchen screen on the next, its counter on the one before; guests
spread over the bases by number, online guest 1 always off the kitchen screen's, so an online order
crosses processes (P1). A venue whose online orders placed all sit on the kitchen screen's base (the
others failed at payment or were turned away) is named on P1's row as `online_not_tried`, not failed. Both
launchers start each API under `env -i` with a fixed list of variables, so no mail or model key in your
shell reaches it.

Exit 0 when everything matched (every venue's A1 to A7, A10 and A11, and C1 to C3, K1, P1 and L1 to L3), 1 on any mismatch,
refused event, failed step or unexpected answer, 2 when the run could not start (a bad or unknown
option too, with the usage; `--help` prints it and exits 0). The report (JSON) goes to stdout and to
`--out`, or `sim/.runs/<run id>/report.json`; progress goes to stderr.

- **Exit 2**: the reason is in `error`, on stdout, in `--out` (so an earlier report there is never
  left looking current) and on stderr. It often says what to do (start a stack with `--at`, run under
  `stack.sh run`).
- **The group's totals** (`chain.totals`, pence): `ledger.total` is the checks only (till and kiosk,
  the Z's figure), with `ledger.online` beside it; `forecast.total` is every channel, till, kiosk and
  online. So `forecast.total` is `ledger.total` plus `ledger.online`, not equal to `ledger.total`.
- **Exit 1**: the last stderr line names the failing checks and their venues (`failed: A2 at v03; C3
  at v03`, also `failed` in the report). Read `mismatches` (`check`, `what`, `expected`, `actual`,
  `venue`) in the report, then the API's log: `sim/.runs/api-<name>.log` for `local-api.sh`, or
  `sim/.runs/stack-<name>/api-<port>.log` for a stack.
- **Exit 1 under load** (above x1, in waves, with `--venue-address` or thresholds, or with any 429 or
  5xx): the failed line says so, and the line before it says whether the runner kept up (L3). Read
  `load` first. With L3 passed, the failures are where the server bent, not a wrong figure: 429s, slow
  route groups (`load.groups`, `load.per_minute`) and online orders the kitchen screen had not finished
  in time (the orders desk waits each order's cook time and a minute, then stops: `The kitchen screen
  had not finished order 43 after 74 s ...`). With L3 failed, the run measured the runner: run fewer
  venues or a lower `--arrivals-x`. A mismatch with no 429, 5xx or wait behind it is still worth the
  API's log.

| Path | What it is |
|---|---|
| `run.mjs` | The run: guard, plan, probes, set-up, bookings, service, close, read-back, reconcile, report |
| `lib/chain.mjs` | The chain: the tenant, the venues in two passes, every phase at once, the chain's read-back |
| `lib/venue.mjs` | One venue's world (addresses, actors, ledger) and its phases, read-back and reconcile |
| `lib/http.mjs` | The local-only guard, the bases and pins, addresses per actor, expected answers, the record of calls, by route group with latency histograms (S4) |
| `lib/load.mjs` | The report's `load`: latency per group, per minute, events per second, refusals, conflicts, duplicates, the runner's lag and late starts, the venue address figures; thresholds and the checks L1 to L3 (S4; the only file allowed `node:perf_hooks`) |
| `lib/addresses.mjs` | Each venue's block of addresses and the pools for busy actors; with `--venue-address`, its devices on one (S4) |
| `lib/random.mjs`, `lib/plan.mjs` | The seeded generator and the plan, per venue for a chain (same seed, same plan), the arrival multiplier and the waves (S4) |
| `lib/clock.mjs` | The sped-up service clock, the service date, the trading-day warning, the FAKETIME offset and the clock checks |
| `lib/scenario.mjs`, `scenarios/` | Scenario files, chain scenarios and venue templates (`scenarios/venues/`), their checks and outcome floors, `load` and `extends` (S4) |
| `lib/setup.mjs`, `lib/devices.mjs` | The tenant once, each venue's office writes, then its devices paired; their sockets |
| `lib/events.mjs`, `lib/actors/` | Device events; guests, host, servers, counter, kitchen, manager, online guests with the venue's orders actor (`actors/online.mjs`), and kiosk guests with each kiosk's queue (`actors/kiosk.mjs`) |
| `lib/ledger.mjs`, `lib/reconcile.mjs`, `lib/report.mjs` | The simulator's record per venue, checks A1 to A7, A10 (online orders and the email log) and A11 (kiosk orders and their card machine) per venue, the report, the sampler's usage summed up and a saved report re-checked (S4) |
| `lib/reconcileChain.mjs` | The run's own checks: C1 the chain's set-up, C2 the group figures by channel (till, kiosk, online), C3 every venue, K1 the clock, P1 the processes |
| `scripts/local-api.sh` | Starts and stops a local test-mode API of its own, on the real clock |
| `scripts/stack.sh`, `scripts/common.sh` | A stack of its own on a faked clock with one to three APIs, and the sampler beside `run` (S4); the refusal and the API's variables both launchers share |
| `test/` | Unit tests, with `boundary.test.mjs`: imports only its own files, allowed built-ins and public or unclaimed `shared/` files (also checked by `node scripts/check-areas.mjs imports` from the sim area's `imports` key in `areas.json`) |
