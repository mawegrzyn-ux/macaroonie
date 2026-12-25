---
name: macaroonie-test-db
description: Get Macaroonie's API tests running - start Postgres and Redis, make and migrate a test database of the run's own, run one test file or the whole suite, the shared and device app tests, and reseed for a browser check. Use before running any test in api/, shared/, hub/, android-app/ or office-app/, when tests fail with connection errors, or when a test database needs to be made or reset.
---

# Run the tests

The rules behind these steps are rule 27 in CLAUDE.md and the test entries in
`docs/claude/areas/infra.md`.

## 1. Services

A cloud container or a restarted worker comes up with Postgres and Redis stopped. Start them:

```bash
pg_isready -q || service postgresql start
redis-cli ping >/dev/null 2>&1 || redis-server --daemonize yes
```

## 2. A database of the run's own

```bash
cd /path/to/checkout                      # a worktree has its own scripts/ and migrations/
eval "$(scripts/test-env.sh <name>)"      # e.g. ci7a; a-z, 0-9, _ only
```

A new git worktree has no `node_modules`, so `test-env.sh` (which runs the migrations), the
tests and the browser harness fail there. Link the main checkout's packages first; never copy
them (`infra.md`, "Measure the admin bundle"):

```bash
ln -s <main checkout>/api/node_modules <worktree>/api/node_modules
ln -s <main checkout>/admin/node_modules <worktree>/admin/node_modules   # admin builds, the harness
ln -s <main checkout>/pos/node_modules <worktree>/pos/node_modules       # a device app build
```

What `test-env.sh` does:
- It refuses a deployed checkout first and exits 2 (`scripts/refuse-deployed.sh`): a folder at
  or under `/home/ubuntu/app` or `/home/ubuntu/app-next`, where the deploy builds (links
  resolved too), an `api/.env` that sets `NODE_ENV` to
  `production`, or PM2 running or having saved `macaroonie-api`. The browser harness and the
  fake-clock runner refuse the same way. Never run any of them on the server, and never work
  around the refusal (`infra.md`, `scripts/refuse-deployed.sh`).
- It makes `macaroonie_test_<name>`, owned by `maca_app`, a role that isn't a superuser
  (superusers skip RLS).
- It migrates the database.
- It exports `DATABASE_URL`, a Redis database and queue prefix of the run's own, the stand-in
  Auth0 and Stripe values, and upload folders named after the run.
- Run it again after a new migration: it brings the database up to date.
- Add `--fresh` to drop the database and start again, for example after changing a migration
  that never shipped.

The exports live only in that shell. Each Bash call is a new shell, so put the `eval` in the
same command as the test run, or source a saved copy:
`scripts/test-env.sh <name> > <scratchpad>/env.sh` once, then `. <scratchpad>/env.sh` each time.
Never source it in a shell that then builds the admin: its `NODE_ENV=test` makes a development
bundle of about 8 MB, a false over-limit (`infra.md`).

Use a different `<name>` for each parallel run, and for a browser harness, whose seed empties
the database: for example `inv9b` for the tests and `inv9bui` for the harness.

## 3. Running tests

From `api/`, one file at a time is the quickest way to see a failure:

```bash
node --import ./test/support/register.mjs --test --test-force-exit --test-concurrency=1 \
  test/<file>.test.mjs
```

- Not `npm test -- test/<file>.test.mjs`: the script already names `test/*.test.mjs`, so that
  runs the whole suite, and the named file again at the end. Not a bare `node --test`: without
  `register.mjs` every request gets 401 and the run hangs. Take only the `export` lines of
  `scripts/test-env.sh <name>` into `eval` (`| grep '^export '`). Before a run, check that no
  earlier run is still going on the same database (`ps -eo pid,args | grep 'test/'`): two runs
  deadlock each other's resets.
- The whole suite: `npm test` (every file in turn; slow). CI splits it into four parts of about the
  same time (`node ../scripts/testing/parts.mjs N/4` from `api/` prints a part's files) and runs `test/tenant-sweep.test.mjs` on its own. Run the shards one after
  another, never side by side, and keep other runs on the same Postgres few (a reviewer
  reproducing a finding, a browser harness): each test process opens its own app (20), system (5)
  and report (4) pools, Postgres allows 100 connections by default, and once they run out fixture
  steps fail with
  404s and 500s that are not the code's ("too many clients" in the Postgres log; seen 6 Dec 2026).
- The cross-tenant sweep, `test/tenant-sweep.test.mjs`, uses every area's fixtures. Run it
  after adding a fixture, a table or a route that takes ids.
- Pick a test with `--test-name-pattern '<words>'`.
- Shared rules and the till's rules, from the repo root:
  `node --test shared/test/*.test.mjs shared/pos/test/*.test.mjs`.
- The venue hub: `node --test hub/test/*.test.mjs`. The phone apps: `npm test` in
  `android-app/` and `office-app/`.

## 4. What the test support gives you (`api/test/support/`)

- `app.mjs`:
  - `as(sub, tenantId)`: a client that signs in as `sub` through the test auth stub
    (`test:<sub>`);
  - `ok(promise)`: fails on a non-2xx answer;
  - `sql`: system mode;
  - `closeApp()`.
- `seed.mjs`:
  - `resetAndSeed()` empties the database and makes tenants A and B, returning `{ a, b }`;
  - the users `A.owner`, `A.admin`, `A.operator`, `A.viewer` and `B.owner`.
- `fixtures.mjs`: `fillTenant(sub, tenantId)` runs every area's `fixtures/<area>.mjs`.
- Stand-ins: `fake-claude.mjs` (Pepper's model, `streamEvents()`), `fake-stripe-connect.mjs`,
  `fake-loyverse.mjs`, `fake-square.mjs` and `fake-card-providers.mjs`.

## 5. Traps

- **`npm test` empties the database** named in `DATABASE_URL`. `resetAndSeed()` refuses one
  whose name doesn't start with `macaroonie_test`, and a role that is a superuser
  (`assertTestDatabase()` in `api/test/support/seed.mjs`): use the database and role
  `test-env.sh` makes. Stop a browser harness's API before running tests on its database: its background jobs
  write rows while the sweep compares checksums.
- **A test that passes locally and fails in CI** is usually the clock or a race. See
  macaroonie-ci-lessons.
- **"relation does not exist" or a missing column:** run `test-env.sh <name>` again to migrate.
- **Connection refused:** the services are down (step 1).
- **Hangs with no output:** look for a sync preHandler guard (rule 7), or a forgotten
  `--test-force-exit`.
