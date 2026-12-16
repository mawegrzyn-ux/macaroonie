# Restaurant simulator

Runs a restaurant against a local Macaroonie API the way real guests, devices and staff would, then
checks that what Macaroonie reports matches what happened. The design, its decisions and the later
waves are in `docs/SIMULATOR.md`; the notes in `docs/claude/areas/sim.md`; Docs, Restaurant simulator.

Plain Node 22.4 or later, no packages. Only an API on this computer: any other address is refused
before a request is made.

```
# from the repo root
bash sim/scripts/local-api.sh start sim1 3093        # database macaroonie_test_sim1, TZ=UTC; --fresh remakes it
node sim/run.mjs --base http://127.0.0.1:3093 --seed 42 --minutes 5
node sim/run.mjs --scenario sim/scenarios/s1-busy.json --minutes 2 --out /some/where/report.json
node --test sim/test/*.test.mjs                      # or: cd sim && npm test
bash sim/scripts/local-api.sh stop sim1              # stops that API's pid only
```

A stack of its own runs the API on a chosen clock and as several processes (S2, `docs/SIMULATOR.md`
section 9): its own Postgres cluster and Redis, one to three APIs, every process on one faked clock
(libfaketime, Linux only). The runner goes under `stack.sh run`, so it reads the same clock and
gets the bases. A scenario with a `clock` (`{"weekday": 5, "before": "17:15"}`) books and sells
on the same day, and exits 2 when the server's clock is not that day.

```
bash sim/scripts/stack.sh start fri --at 'friday 16:30' --processes 3 --port 3111
bash sim/scripts/stack.sh status fri                 # each process's clock against the target
bash sim/scripts/stack.sh run fri -- node sim/run.mjs --seed 42 --minutes 3
bash sim/scripts/stack.sh stop fri                   # stops what it started; logs stay in sim/.runs
```

`--base` also takes a comma list (each base one API process); each actor keeps to one base. Both
launchers refuse a deployed checkout (exit 2), and start each API under `env -i` with a fixed list
of variables, so no mail or model key in your shell reaches it.

Exit 0 when everything matched, 1 on any mismatch, refused event, failed step or unexpected answer,
2 when the run could not start. The report (JSON) goes to stdout and to `--out`, or
`sim/.runs/<run id>/report.json`; progress goes to stderr.

| Path | What it is |
|---|---|
| `run.mjs` | The run: guard, plan, set-up, bookings, service, close, read-back, reconcile, report |
| `lib/http.mjs` | The local-only guard, one address per actor, expected answers, the record of calls |
| `lib/random.mjs`, `lib/plan.mjs` | The seeded generator and the plan (same seed, same plan) |
| `lib/clock.mjs` | The sped-up service clock, the service date, the trading-day warning, the FAKETIME offset and the clock checks |
| `lib/scenario.mjs`, `scenarios/` | Scenario files, their checks and each one's outcome floor (`expect`) |
| `lib/setup.mjs`, `lib/devices.mjs` | The venue from nothing; paired devices and their sockets |
| `lib/events.mjs`, `lib/actors/` | Device events; guests, host, servers, counter, kitchen, manager |
| `lib/ledger.mjs`, `lib/reconcile.mjs`, `lib/report.mjs` | The simulator's record, checks A1 to A7, the report |
| `lib/reconcileChain.mjs` | The run's own checks: K1 the clock, P1 the processes |
| `scripts/local-api.sh` | Starts and stops a local test-mode API of its own, on the real clock |
| `scripts/stack.sh`, `scripts/common.sh` | A stack of its own on a faked clock with one to three APIs; the refusal and the API's variables both launchers share |
| `test/` | Unit tests, with `boundary.test.mjs`: imports only its own files, allowed built-ins and public or unclaimed `shared/` files (also checked by `node scripts/check-areas.mjs imports` from the sim area's `imports` key in `areas.json`) |
