# Test platform: schedule, run, monitor and report on every test tool

The design of the `testing` area (`docs/claude/areas/testing.md`): a Testing page for platform
admins that lists every test and check, records every run and deploy, keeps results and trends,
and mails on a change. Written 19 Dec 2026 against `main` at 4a4d9bd (highest migration 368),
revised after a scope review, a safety review and the owner's answers the same day.

**Status.** Wave 0 (as the owner trimmed it) is built: Clear bookings keeps real bookings
(migration 370), the test database guard, the browser harness and the Play Store pictures' API on
127.0.0.1, and the developer scripts' refusal of a deployed checkout (Test platform PR A, 19 Dec
2026). The Tests list (C1, migration 373) and wave 1, monitor and report (the Tools, Runs and
Settings tabs, every run recorded from GitHub with a read-only key, the mail, CI's builds job and
the simulator's result line; migration 374), are built (19 Dec 2026), and with it C2, results per
test (CI's reporter and result lines, the Windows check lines, `test_file_results` and
`test_failures`, each test's last result on main and a run's failing tests; how it was built differs
from appendix C4 and C7 where the notes under them say so). Wave 2, reduced, is built (20 Dec
2026, migration 375): `fake-clock.yml` (every night, weekly since 25 Dec 2026) with its result per moment, the Trends tab and
`GET trends` from one reader (`testingTrends.js`), the Monday mail claimed once, and a Tests last
night card on Platform's Services tab. C4, per test over time, is built (20 Dec 2026, added to
migration 375): each test's last 30 results on main as a strip on its file's page and in its own
view (`?test=`), with its last pass and last failure, the fake clock's moments per test, and the
flaky tests and the tests that fail at a risky hour in Trends and the weekly mail (one reader,
`resultsIn()`; flaky by `flakyTests()`; the notes under section 4 say how it differs). C3, manual
checks, is built (20 Dec 2026, migration 376): 13 checks of kind `manual` in the registry (the five
trials folded in), the Manual checks tab with Record a run, up to 10 private evidence files a run
checked by their content, corrections and deletes, runs kept 13 months, and each check's changes
since its last run counted from the server's git history (the notes under C6 say how it differs).
The Estimates tab (28 Dec 2026, migration 431), beside these: each piece of work's estimate against
its build, by week and area, read from the code after each deploy (`services/testingEstimates.js`).
**Not being built**: the temporary copy of live and its rehearsal
(wave 3, section 2), and the key that can start runs with everything that hangs on it (section 4).

Part 1 is the main design. Part 2 is the Tests list, a tab of the same page.

The owner asked:

1. "For all the test tools, can you build platform feature to schedule / run / monitor / report ?"
2. "For the tools that wipe db, lets make them run into temp env with live data?"
3. "On the testing page, can you also do a page listing all shared tests and api tests, the 1555 u
   mentioned, and any other tests we built for manual tests or any tests that are part of CICD
   pipeline"

"Platform feature" means a page in the Platform part of the office, for platform admins only.

---

## Decisions (the owner's answers, 19 Dec 2026)

- **D1 (a), the test suites.** "The tools that wipe db" meant the test suites. Nothing new is built
  for them: they already run on throwaway databases, and given live data they would erase it in
  their first second. Wave 0 still fixes the office's Clear bookings (section 1), as the design said
  it would whatever the answer.
- **D2: no copy of live for now.** Wave 3 (the rehearsal on a copy of live, section 2) is out. A
  separate test box (section 2.5) is future work: outstanding 440.
- **D3: no nightly backup now** (it followed D2). The missing backup is outstanding 441.
- **D4 (b), a read-only GitHub key only.** Runs are started with GitHub's own Run workflow button,
  linked from each tool. No start, cancel, re-run or platform-clock schedules from the page;
  `test_schedules` is not built. A schedule is a workflow's own cron (the fake-clock sweep's
  nightly, the simulator's).
- So wave 0 drops the write key's prerequisites (deleting `db-baseline.yml`, a GitHub Environment
  `production` for the deploy's secrets, `permissions: contents: read` in `ci.yml`): outstanding 442,
  for if a key that can start runs is ever wanted. The `lock_timeout` for `api/scripts/migrate.js`
  is outstanding 443.
- **D5 and D6 take their defaults**: the `production` Environment, if it is ever made, limited to
  `main`; the report email weekly, Monday morning, with failures mailed as they happen.
- **T1 to T8 take theirs** ((a) for T1 and T2): Part 2, section 5.
- **Defaults**: CI can be followed from the page; tools that call the real model stay out; runs are
  kept 13 months, files 30 days.

**Revised order:** wave 0 trimmed (Clear bookings, the test database guard: built), then C1 the Tests
list, then wave 1 with C2 (monitor and report, results per test), then wave 2 reduced
(`fake-clock.yml` on its own cron, Trends, the weekly email, the Services line) with C4, then C3
manual checks.

---

# Part 1. The main design

## Summary

- **One new page, Testing**, for platform admins. It shows every test tool and every run, deploys
  included, keeps results and trends, mails on a change and sends a weekly report. Each tool links to
  GitHub's Run workflow button (D4 (b)).
- **Monitor and report first**, with a read-only GitHub key (wave 1). No key that can change
  anything is stored.
- **The second ask, plainly.** The tools that wipe a database (the API tests, fake-clock runs, the
  browser check, the Pepper evaluation) empty it in their first second and build two invented groups.
  Given live data, they would erase it before reading a row. They already run in a temporary
  environment: every GitHub job gets an empty database that is thrown away. Nothing needs building for
  them as worded.
- **A temporary copy of live is good for one thing:** rehearsing the next deploy's migrations on real
  rows, timed (section 2). Not being built (D2).
- **The wipe tool that was a real danger** was in the office: Clear bookings deleted a venue's real
  bookings and deposit records. Wave 0 fixed it.

---

## 1. What wipes a database, and what live data can do

**What wipes a database:**

- `resetAndSeed()` (`api/test/support/seed.mjs`) truncates `tenants` and the platform tables
  `CASCADE`. The API tests, fake-clock runs, both browser-check seeds, the Pepper evaluation, the kiosk
  demo data and the office app's store assets (`office-app/store-assets/android/make-assets.mjs`)
  call it. Its guard was a database name containing "test". Since wave 0, `assertTestDatabase()`
  wants a name that starts with `macaroonie_test` (CI's `macaroonie_test`, `scripts/test-env.sh`'s
  `macaroonie_test_<name>`) and a role that is not a superuser (a superuser skips row-level security,
  so the tenant tests would pass for the wrong reason).
- `scripts/test-env.sh`, the browser harness's `start.sh` and the fake-clock runner make, migrate and
  serve test databases. Since wave 0 they refuse a deployed checkout (`scripts/refuse-deployed.sh`:
  the folder `/home/ubuntu/app`, `NODE_ENV=production` in `api/.env`, or pm2 running
  `macaroonie-api`), as the simulator already did.
- In the office, on live: Test data, Clear bookings deleted all of a venue's bookings, or a date
  range's, with their `payments` rows (`api/src/routes/testData.js`). Any group's owner or admin could
  do it. Since wave 0 it removes only the bookings the generator marked (`bookings.is_generated`,
  migration 370) and never one with a `payments` row (a Stripe PaymentIntent); it says how many it
  kept and why.

**What each use of a copy of live finds that CI cannot:**

| Use | What it finds that CI cannot | Here |
|---|---|---|
| The wiping suites on the copy | Nothing: they erase it first | Out |
| The suites rewritten to run beside live groups | Little the cross-tenant sweep does not. They would have to stop truncating and stop assuming they own the database | Out (D2 d) |
| **Migration rehearsal** | A migration that passes on an empty database and fails on real rows (a new `NOT NULL`, `UNIQUE` or `CHECK`, a row rewrite), and each one's time. None is recorded in 368 migrations, and a failed migration already stops the deploy before the restart: this is insurance | Wave 3, not being built |
| **A restore of last night's backup** | Whether a usable backup exists. Nothing checks that today | Wave 3, not being built (outstanding 441) |
| API start-up and page checks on real rows | Some, but a scrubbed copy replaces or breaks the likeliest breakers (long names, odd characters, pictures) | Test box only (D2 c, outstanding 440) |
| The simulator beside real groups | Nothing: it builds its own group and reads only that | Out |
| Report timings on real volumes | Nothing useful: another machine measures itself, on one pre-production cafe | Out |
| The office's wipe tools on a copy | Only that a delete ran | Out |

---

## 2. The temporary copy of live (wave 3): not being built

Kept as designed, for when the owner wants it (D2: no copy now). Outstanding 440 (a test box) and
441 (the nightly backup) point here.

### 2.1 Where

| Option | Cost | Verdict |
|---|---|---|
| **A scratch database on the live server**, from last night's backup, migrations only, at night | No new money, minutes of load at night | Was recommended. No scrub, no transfer, no new server, no Privacy page change |
| An always-on test box with a scrubbed copy | $288 to $528 a year; the server is always on, only the copy is temporary. 10 to 16 h to build. A scrub line on every future migration | Only if start-up and page checks are wanted too (2.5). The owner's future choice |
| A server made for each run | Pennies a run, but an AWS key on live that can make servers | The box's work and more |
| A GitHub runner, the owner's computer, a cloud session | Free | **Ruled out**: the repository is public, and live data must stay where we control it |

### 2.2 How a rehearsal would run

1. A platform admin presses Run on the Rehearsal card with a branch, or a schedule fires. The API
   resolves it to a commit on `main` or at the head of an open pull request from this repository
   (never a fork), and writes a kick file holding only the run id and the commit, as
   `kickDomainSync()` kicks the custom-domain sync.
2. A systemd unit installed by the deploy picks it up, in the night window only. A separate user
   fetches that commit's `migrations/` folder from GitHub. The folder is data: no branch code runs.
3. It restores the newest backup (2.4) into `macaroonie_rehearsal`, owned by the role `rehearse`: not
   a superuser, with no `CONNECT` on `macaroonie_db`. `pg_cron` is left out, as in CI. The name does
   not start with `macaroonie_test`, so the suites refuse it.
4. It runs the deployed `migrate.js` (main's, as trusted as live) with `MIGRATIONS_DIR` set to the
   fetched folder, as the OS user `rehearse`, sandboxed: no network, no home folder (so `api/.env` is
   out of reach), no new privileges, no capabilities, only the Postgres socket. It first checks that
   it cannot reach the internet. No API, Redis or job starts, so no email, push, payment or delivery
   call can happen.
5. Per migration it records the time, the touched tables' rows before and after, and any error.
6. It writes the result, drops the database and its folder. The Testing page records the result.

Not rehearsed: a branch's own changes to `migrate.js`, and the API's start-up backfills
(`api/src/server.js`), which need the API.

### 2.3 Safety rules for the rehearsal

- **Errors are trimmed** to the SQLSTATE, the constraint, table and column names and the position.
  Postgres puts row values in error details ("Failing row contains", "Key (email)=(...)"); those are
  dropped with the database. Notice emails carry the tool, the status and a link, never error text.
  No Pepper or connector tool reads rehearsal results. Nothing goes to GitHub.
- **The unit sets the limits, not the API.** It refuses outside 02:00 to 05:00 London unless a
  root-owned override file exists, runs one at a time (`flock`, and a partial unique index on active
  rehearsals), at most four a night, each run id once, and checks free disk first. `Nice` and idle IO
  cover only its own processes; Postgres does the work in its own, so the night window is the real
  limit.
- **Deploys win.** A migration's `ALTER TABLE` queues behind a long read's locks, and every query on
  that table then queues behind it. `deploy.yml` would end the backup (`application_name =
  'macaroonie-backup'`) before migrating. `migrate.js` gets a `lock_timeout` with retries, which
  protects every deploy (outstanding 443, wanted whatever happens to wave 3).
- **It lives for the run.** `RuntimeMaxSec=2h` stops the unit whatever happens, and a timer drops any
  leftover. The scratch database sits on the same disk as the data it copies, so dropping it is enough.
- **The API's user can already become root.** One user, `ubuntu`, runs PM2 and the deploy's `sudo`
  (`setup.sh`). So a root-owned unit is no wall against a broken API. This path adds no reach: the API
  only names a commit and the data stays put. Moving the API to its own user without sudo (P0) is
  infra's, and is a must before any copy leaves the machine.

### 2.4 The nightly backup

There is no backup in the repository (`docs/claude/outstanding/shell.md`, the Backups line);
Lightsail snapshots may be on in the AWS console. `pg_dump` would run as `postgres` at about 01:30
London with `--lock-wait-timeout`, and a deploy would end it. The newest dump stays on live,
root-only, for the rehearsal. A copy off the machine is encrypted with `age` to a key whose private
half is not on live, kept 7 days in a private bucket, never beside `api/.env`. Each rehearsal
restores it, so a failed restore is a failed run and mails platform admins. Outstanding 441.

### 2.5 If the owner picks a test box (D2 c, outstanding 440)

It would be designed in full first. The safety review's conditions: P0 and `JOBS=off` first; a scrub
rule for every text-like column (about 1,600, with 143 who-did-what columns), and a line for every
future migration that adds one; sealed values, tokens and hashes replaced; an export at one moment
streamed into SSH with no file on live; a real sandbox on the box with a self-test each run,
dependencies installed once from `main` without scripts, outgoing traffic only to GitHub, npm and live;
an encrypted volume per run, no swap, no snapshots; its address and host key pinned on live and never
in the public repository; its runner routes open to its address only, its paths never matching the
simulator's live-server guard; no agent session on it while a copy exists.

---

## 3. The tools on the page

| Tool | Runs on | Wave | On the page |
|---|---|---|---|
| CI (`ci.yml`, about 20 min): API tests and the cross-tenant sweep, migrations on an empty database, area checks, unit tests | GitHub | 1 | Every run; the 8 jobs live; failing test names |
| **The deploy's builds** (office, kiosk designer demo, `pos/`, the 6 MiB check), a new `ci.yml` job | GitHub | 1 | As CI. Every deploy from 14 to 16 Dec failed here (outstanding 287) |
| **Deploys** (`deploy.yml`) | GitHub | 1 | Read only, never started from the page. Mail when one fails and when the next passes |
| Simulator (`sim.yml`, nightly, about 5.5 min) | GitHub | 1 | Checks, mismatches and timings per scenario |
| Fake-clock "risky hours" sweep (new `fake-clock.yml` on its own nightly cron: after midnight, 03:30, Monday 00:05, the clock change, and since the review a summer Sunday 23:30 UTC, Monday in London) | GitHub | 2 | Pass and fail per moment. Tests that name days break at these hours (outstanding 8) |
| Venue hub and Remote on Windows | GitHub | 1 | Result |
| Android and Office app builds | GitHub | 1 | Latest result |
| ~~Migration rehearsal~~ | The live server | 3, not being built | |

Each tool links to its workflow's page on GitHub, where its Run workflow button starts it (D4 (b)).

---

## 4. Schedule and run

**As built (D4 (b)):** a run is started with GitHub's own Run workflow button, linked from each tool.
A schedule is the workflow's own cron. The page follows every run however it started.

**Not being built** (a key that can start runs; its prerequisites are outstanding 442). Kept for if it
is ever wanted:

- **The platform's own clock**, so schedules are set on the page without a code change.
  `test_schedules` would be claimed by the `test-runs` job under `FOR UPDATE SKIP LOCKED` with a
  lease, the next time written before anything starts, as report schedules do. Timing would reuse
  `shared/reports/schedule.js`: every day, chosen weekdays or a day of the month, Europe/London by
  default.
- **Rules:** one run at a time per tool (one more queues, the rest are skipped); missed runs run
  once; a run held over 6 hours is skipped as late; failing schedules are not paused.
- **Run** would open an inline panel with the tool's inputs: the branch (`main`, or one with an open
  pull request from this repository), the simulator's scenario, minutes, seed and venues, fake clock's
  moment and files. **Re-run** in full or the failed jobs; **Cancel** with an inline double confirm.
- **Who:** platform admins in person: `requireAuth` and `requirePlatformAdmin` on every route,
  `platformAdminInPerson(req)` on every change, so no shared-device switch or connector token starts
  anything.
- **An allow-list in code** (`api/src/testing/tools.js`) names the only workflows the API starts,
  re-runs or cancels.
- **In the background, never twice:** the route answers 202; the run is written as `dispatching` first
  and passes its id into the workflow's `run-name`, so the job finds it, and after a restart looks for
  it before dispatching again.

---

## 5. Monitor and report (waves 1 and 2)

- **Statuses:** queued, waiting (with its reason), running, passed, failed, cancelled, timed out,
  skipped, could not start. **Progress:** jobs done and the running step. **Logs:** a job's tail on
  demand, with a link to GitHub. **Timeouts** per tool (CI 40 min, simulator 30, fake clock 60). All
  state is in Postgres with leases, so restarts lose nothing.
- **Results per run:** for CI, counts per job and up to 100 failing test names, from a last
  `TESTPLAT-RESULT <json>` line in the log (Part 2, G4); the simulator's checks and mismatches; fake
  clock's totals per moment.
- **Pages:** Runs (filters; how it started, branch, commit, status, duration, a one-line result such
  as "1,912 passed, 2 failed"); the run page (inputs, GitHub links, jobs and steps, log tail, results,
  artifacts); Trends in wave 2 (pass rate, duration, slowest CI part, flaky tests, simulator p95).
- **Mail to platform admins only on a change:** a tool fails after passing, and passes again; a deploy
  fails, and the next passes; a run is stuck; the key expires within 14 days; a workflow is switched
  off. Sent once, from one process.
- **A report that arrives (wave 2):** a weekly email on Monday morning (D6) with the week's scheduled
  runs, what is failing, the slowest CI part and the flaky tests; and a "Tests last night" line on
  Platform's Services tab ("Scheduled tests" since 25 Dec 2026, when CI's run after each merge and the
  nightly fake clock both became weekly runs on main).
- **Kept:** runs 13 months; result files 30 days, capped per run and per day and refused when the disk
  is low; no copy of live, ever.

---

## 6. GitHub: the key, workflows and the public repository

- **A read-only key** (wave 1). If it leaked, someone could read run logs, which are public anyway.
- **A key that can start runs is not being built** (D4 (b)). If one were stored and leaked, someone
  could start, cancel and re-run any run, including re-running an old deploy or cancelling one
  halfway, switch workflows off and delete logs; an allow-list in code limits only the page. So before
  one is ever stored (outstanding 442):
  - `db-baseline.yml` is deleted. It can be started by hand, its free-text input reaches a shell on
    live, and it marks migrations applied without running them. The key's save route would refuse
    while any workflow outside the allow-list can be started by hand and reaches the server.
  - The deploy's SSH secrets move into a GitHub Environment `production` limited to `main` (D5). Today
    a workflow on any branch can read them.
  - `ci.yml` and every new workflow get `permissions: contents: read`.
  - The job checks every workflow is still active. The risk left is written down: such a key can
    cancel and re-run deploys.
- **The key** is sealed in `platform_secrets` (rule 10), shown by its last 4 characters, never logged
  or mailed; the repository and, in production, the host `api.github.com` are fixed in code.
- **Inputs never reach a shell as text:** no `${{ inputs.* }}` inside `run:`, only through `env:`,
  quoted, and checked against a strict pattern by the workflow (and first by the API, if it ever
  starts runs).
- **Fork pull requests are written by strangers:** counted only, never read or mailed about. A result
  line is read only from this repository's runs: the last one, at most 64 KB, shape checked. Logs are
  read as the last 5 MB at most, without sending the key to the storage host; artifacts are capped;
  everything shows as plain text.
- **Result lines are trusted from this repository's branches**, not only from `main`: anyone who can
  push a branch here can already change `main`'s workflows, and otherwise wave 1 would show nothing
  for pull requests. Fork runs stay untrusted.

---

## 7. Data, routes, pages, job and area

- **Tables** (one migration, `NNN_testing_runs.sql`), platform tables like `backlog_items`: no
  `tenant_id`, read in system mode behind `requirePlatformAdmin`.
  - `test_runs` (wave 1): tool, trigger, ref and sha, inputs, status, progress, times, lease, the
    GitHub run, its attempt and head repository, result, files, error, `notified_at`.
  - `test_schedules`: not built (D4 (b)).
  - No audit, copies or runners table: there is no box.
  - Part 2's tables: `test_cases`, `test_file_results`, `test_failures`, `test_manual_runs` (G7).
- **Routes** under `/api/platform/testing`: tools, runs, a run, its log and files, trends, the GitHub
  key; Part 2's tests and manual routes.
- **Pages:** `/testing` (a "Testing" line in `PLATFORM_NAV`, `admin/src/components/layout/AppShell.jsx`)
  with Tools, Runs, Tests, Trends and Settings; `/testing/runs/:id`; `/testing/tests/...`. Standard
  design rules. Help and Docs sections (`help/testing*.jsx`, `docs/testing*.jsx`).
- **Job:** `api/src/jobs/test-runs.js` every minute (no job may repeat more often); it shows on Platform status by itself. The
  GitHub client is plain `fetch`, replaced in the tests by a stand-in server.
- **The area, `testing`** (made by Test platform PR A, 19 Dec 2026): its notes, `areas.json` entry and
  CLAUDE.md row. Shared files named in pull request titles: `.github/workflows/*`, `areas.json`,
  `CLAUDE.md`, `AppShell.jsx`, `api/scripts/migrate.js`, the skills' scripts.

---

## 8. Waves and estimates

From `docs/claude/estimates.md`: a first step in a new area 80 to 100 min plus review. Workflow
changes are proved only after they merge, so those waves count a run on `main`.

| Wave | What | Estimate |
|---|---|---|
| **0. Safety first, trimmed** (built 19 Dec 2026, PR A) | Clear bookings removes only the bookings its seed marked, never one with a Stripe payment. The developer scripts and the browser harness refuse a deployed checkout, and the harness and the Play Store pictures' API listen on `127.0.0.1` (outstanding 384); `assertTestDatabase()` wants a `macaroonie_test` name and a role that is not a superuser. The area and this document. Dropped to outstanding: the write key's prerequisites (442) and `migrate.js`'s `lock_timeout` (443) | **1 to 1.5 h** |
| **1. Monitor and report** | `test_runs`, the read-only key, the GitHub client, the registry. Every run of the listed workflows and of `deploy.yml` recorded, polled and read; fork runs guarded; mail on a change. Result lines in `ci.yml` and `sim.yml`; the deploy's builds job. Tools, Runs and run pages, each tool linking to GitHub's own Run workflow button. Help, Docs | **2.5 to 3 h**, with 20 to 30 min proving the result lines on real runs. Owner: the key, 5 min |
| **2. Reduced** (built 20 Dec 2026, migration 375) | `fake-clock.yml` on its own cron; Trends; the weekly email; the Services line (a Tests last night card, Scheduled tests since 25 Dec 2026) | **1 to 1.5 h** |
| ~~3. Rehearsal on a copy of live~~ | Not being built (D2) | |

Each wave stands alone: after 1 every run and deploy is in one place and failures are mailed; after
2 the risky hours run every night and the trends and weekly email arrive.

---

## 9. Out of scope

- The wiping suites on live or on any copy of live; the suites rewritten to run beside live groups.
- Load or simulator runs against live (the simulator refuses it), the simulator beside live data, and
  report timings on a copy.
- Starting, re-running or cancelling any run from the page (D4 (b)); `deploy.yml` in any case.
- Tools that call the real model (`--live` Pepper evaluation, `report-smart-check.js`,
  `forecast-notes-check.js`): paid, and they would send group data to the provider.
- Email test sends, test prints, connection and key checks: they reach real people, printers or paid
  services. The kitchen test bench: it runs in the browser, and its twins run in CI.
- Kiosk demo data and the office app's store assets: they make public files, never from live.
- `browser-check.yml`: one ready-made check exists today.
- Scheduling the office's Test data generators: on a real group they would add invented sales to its
  reports. Later, with test groups (outstanding 223).
- Uploads in any copy; a test box (outstanding 440).
- Found along the way, for other areas: six sealed columns missing from `SEALED` (the wallet settings'
  four Apple and Google keys, `loyalty_members.wallet_token`, `loyalty_wallet_devices.push_token`;
  core), and the API as its own user without sudo (P0; infra).

---

## 10. Review points not taken as written

- **P0 blocks only the test box**: on the rehearsal path the data stays on the machine and the API
  only names a commit.
- **The box's sandbox, scrub, egress limits, encrypted volume and pinned address** are conditions of
  D2 (c) (2.5), not built on the rehearsal path. On the live server, dropping the scratch database is
  enough: it sits on the same disk as the data it copies.
- **The export's lock rules** apply to the nightly backup instead: there is no export.
- **The unit's CPU and memory limits** do not reach Postgres's own processes, so the night window is
  the real limit.
- **The test-tenant flag and its guards** went with the in-app generators' wave, now out of scope.
- **One run per tool and the 6-hour late rule** were wave 2's, not only the rehearsal's: a scheduled
  tool can still meet a run started by hand. Moot while the page starts nothing.

---

# Part 2. The Tests list

A **Tests** tab on the Testing page lists every test and check. It uses Part 1's waves, tables and
rules. Every count below was redone independently, every CI claim was read against
`.github/workflows`, and the reporter plan was tried with probes on Node 22.

## Summary

- **The tab lists every test and check**: the unit tests, the API tests, the hub, simulator and phone
  app tests, the other checks in the pipeline, the tools people and agents run by hand, the test tools
  in the office, and the device trials in the design documents. Each suite opens to its files, and
  each file to its tests.
- **4,135 automated tests in 428 files** at `main` e8e2b82 (19 Dec 2026): 1,912 unit tests that need
  no database and 2,223 API tests. Beside them sit 126 other pipeline checks, 14 tools run by hand,
  7 office test tools (20 actions) and 14 written device trials (appendix A, where the lister
  corrected four figures).
- **The 1,555** was the shared unit test count on the Pepper slide decks branch (`pepper-pages`),
  quoted in its pull request; `main` had 1,543 (section 1). The page reads its counts from the code at
  a named commit, so a figure like this can no longer drift.
- **Each entry shows** where it runs (a CI job and its trigger, nightly, by hand, or in the office),
  what it needs, whether it wipes a database and which one, and its last result on `main` with a link
  to the run. Manual checks are recorded on the page, with notes and photos or screenshots.
- **The list builds itself.** A lister reads the code at the deployed commit, and a CI check fails
  when a test file sits outside every suite. Results per test come from a small reporter of our own
  on each CI test step, because Node's built-in reporters do not name a passing test's file.
- **C1, the list on its own, is the first step after wave 0**: no GitHub key and no runner; three
  steps added to CI's areas job, 2 to 2.5 h. Results per test follow with wave 1 (C2, 1 to 1.5 h
  more), manual records take 1.5 to 2 h (C3), and per-test trends join wave 2 (C4).
- **On the earlier ask:** the Wipes column names the database each tool empties. None is live; the
  office's Clear bookings, which deleted real bookings, was fixed in wave 0. Two paid checks wipe
  nothing, but they write to whatever database `api/.env` names.

---

## 1. The 1,555

- `main` had **1,543 shared unit tests**: `shared/test` 1,122 plus `shared/pos/test` 421, in 136
  files, the same at 7c64685, f990100 and e8e2b82.
- `pepper-pages` at cfe538f, not merged then, had **1,555**: it adds 13 tests (11 in
  `pepperDecks.test.mjs`, and 1 each in `chatExport` and `diagram`) to its base, 4a4d9bd, which had
  1,542. `main` gained 1 since (`links.test.mjs`, in the security batch), so after that merge `main`
  has **1,556**.
- The lesson: a count is only true at a named commit. The page always names its commit, and a pull
  request's job summary says how many tests it adds.

---

## 2. What the page shows

The Testing page (`/testing`, platform admins only) gains a **Tests** tab at `/testing/tests`. Its
header is one line of totals with its commit (the times and results are placeholders):

> At `main` e8e2b82, checked out <time>. Automated tests 4,135 in 428 files (unit 1,912,
> API 2,223). Other pipeline checks 126. Run by hand 14. Office test tools 7. Device trials 14.
> Last on `main`: <passed> passed, <failed> failed, <skipped> skipped, <time> ago.

| View | What it shows |
|---|---|
| **By suite** (the default) | Suites and tools in groups: unit, API, other pipeline checks, run by hand, office test tools, device trials |
| **By area** | Areas down the side, suites across, and the tests in each cell. Till, for example: 246 unit, 162 API. Tap a cell for its files |
| **By pipeline** | Each workflow with its jobs and steps: what each runs, its trigger, a link to its Run workflow button, and its last result |
| **Manual checks** | The checks a person does: their steps, the last recorded run and a Record button |

**Search** finds any test by name, so a failing test's name from an email or a pull request leads
straight to it. Filter chips narrow by area, where it runs, what it needs, whether it wipes and last
result. Each suite opens to its files, and each file to its tests. Each test shows its last result on
`main`, its last pass and fail, its error, and an **Add to backlog** button (G9).

### 2.1 The wipe column

| Tool | Its database | Live? |
|---|---|---|
| API tests in CI | A Postgres container made for the job and thrown away (`macaroonie_test`) | No |
| API tests by hand | `macaroonie_test_<name>`, made by `scripts/test-env.sh` | No |
| Fake-clock runs | A cluster of its own in `/tmp` (`macaroonie_test_fc<name>`), removed at the end | No |
| Simulator scenarios | `macaroonie_test_<name>` (`--fresh` drops and remakes it), or a `/tmp` cluster | No |
| Browser checks | `macaroonie_test_<HARNESS_DB>` | No |
| Pepper evaluation | A test-env database, emptied before each trial | No |
| Kiosk demo data, Play Store pictures | Their own test-env databases | No |
| Office: Test data, Delete test bookings | The group's own bookings, only those the generator marked, never one with a payment (wave 0) | Marked test bookings only |
| Smart report check, forecast notes check | Whatever `api/.env` names. Neither wipes. The forecast notes check writes a notes row and can remake Pepper's figures for the week | Only if run on the server |

### 2.2 Gaps the page shows

- Two API tests always skip in CI (`installer`, `device-addresses`), because CI builds neither the
  admin nor the till. The builds and the 6 MiB limit run only in the deploy. Wave 1 adds them to CI.
- The Linux hub installer is served, and its text is checked by `hub-appliance.test.mjs`, but no test
  runs it.
- The two phone apps have no written checks for real devices.
- Results per test from the API parts can come back short, because their step uses
  `--test-force-exit` (appendix B, the traps). The page marks such a file "results incomplete" and
  treats the job's own conclusion as the truth.

Other gaps found while counting: results exist only in job logs (nothing keeps a history of manual
checks, browser checks or evaluations); area hs has a fixture but no API test file of its own;
`ci.yml`, `office-app.yml` and `android-app.yml` have no `workflow_dispatch`, so they have no Run
workflow button; four byte order marks are written inside regexes (`sheetRead.js`, `deliveroo.js`,
`gloriafood.js`, `deliveroo.test.mjs`), against rule 25; and the checkout can be ahead of the running
API after a deploy that fails between its reset and its restart.

---

## 3. How it works

Four small parts (appendix C has the detail):

1. **A registry**, `scripts/testing/suites.json`, of about 40 entries. Each suite, tool or manual
   check has its file globs, command, needs, wipes, where it runs, and a link to its docs. It is
   written by hand only for a new kind of suite or a new manual check. A new test inside an existing
   glob needs no edit, and that is how almost every test is added.
2. **A lister**, `scripts/testing/catalogue.mjs`, in plain Node with no dependencies. It reads the
   code at a commit and finds each test's name and line, its area (through `check-areas.mjs which`,
   the map CI enforces), its CI part (`scripts/testing/parts.mjs`; Node's shard rule until 25 Dec 2026) and its tags. It runs nothing: Node 22 has
   no list-only mode, and loading an API test file runs its `before()`, which empties the database. On
   the live server, the platform's job runs it once per new commit in the checkout and writes the rows
   to `test_cases`, which routes under `/api/platform/testing/tests` serve. In CI it fails the `areas`
   job when a test file is left out, and adds a count line to the job summary.
3. **A reporter**, `scripts/testing/jsonl-reporter.mjs`, runs beside each CI test step's current
   reporter, so the log reads as it does today. It writes one JSON line per test. A short script then
   prints a `TESTPLAT-RESULT` summary line near the end of the job's log, where wave 1 reads. The full
   file is kept as an artifact for 14 days.
4. **Manual records.** A Record panel takes the result, what was tested, where, notes, and up to 10
   private evidence files. Each check names its areas, and the page counts the merges into those
   areas since the check's last recorded run, using the server's own git history.

---

## 4. Where it fits the waves

| Step | What | When | Estimate |
|---|---|---|---|
| **C1. The list** | The registry, the lister with its own tests, the CI coverage check and count line, `test_cases` and its refresh, the routes, the Tests tab, Help and Docs (the area itself was made in wave 0) | First after wave 0. No key, no runner | **2 to 2.5 h** |
| **C2. Results per test** | The reporter and result line on each CI test step, the Windows `TESTPLAT-CHECK` lines, `test_file_results` and `test_failures`, results on the page | With wave 1 | **1 to 1.5 h** on top of wave 1, plus 20 to 30 min proving it on real runs, one with a failing test |
| **C3. Manual checks** | The manual entries, `test_manual_runs`, the Record panel, private evidence, changes since the last run | After wave 2. No key: due-counting reads the server's git history | **1.5 to 2 h** (built 20 Dec 2026) |
| **C4. Per test over time** | The 30-result strip and flaky tests in Trends; the fake-clock moments from `fake-clock.yml`'s nightly run | With wave 2 | **45 min to 1 h** (built 20 Dec 2026) |

Each step is useful on its own: after C1 every test is listed at the deployed commit, after C2 each
has its last result on `main`, and after C3 the checks done by hand have a history.

As built (C4): the strip is worked out when a file's page asks, from the results kept 30 days, not
stored. A test's own view is its file's page with the test picked (`?test=`, `?line=` for a check),
opened in its row. Flaky has two rules, in `flakyTests()` (`api/src/services/testingTrends.js`):
failed and passed on one commit (a re-run's attempts, which now keep their own rows, or another run
of the same sha), or a flip on main: failed, then passed in the next run on main that reported the
file, at another commit whose file holds as many tests. No diff is read (GitHub is never asked), so
a fix that adds or removes no test looks like a flip; each row names both runs. Outstanding 477 to
486 hold the limits.

---

## 5. Decisions (defaults taken, 19 Dec 2026)

| | Question | Taken |
|---|---|---|
| **T1** | Where the list is built | **(a)** On the live server, by the platform's job, from the checkout, with CI failing when a test file is not listed. No key; works before wave 1. (Not (b) in CI as an artifact, which needs the key and a zip reader; not (c) by hand.) |
| **T2** | What CI hands back for each run | **(a)** The summary line in each job's log: counts and times per file, and failures and skips by name. The full per-test file is uploaded for people to download. ((b), the platform reading the full file for loop-made names and per-test times, later if wanted.) |
| **T3** | History per test | **(b)** Failures and skips as rows; passes folded into each test's last pass and its 30-result strip. (Every result as a row would be about 3.7 million rows in 90 days.) |
| **T4** | Which runs set a test's status | **(a)** `main`; a pull request's failures show on its own run page. Work in progress fails often and would hide the state of `main` |
| **T5** | How manual checks are defined | **(a)** In the registry, changed by pull request. The steps are reviewed and stay beside the code they check |
| **T6** | Who records manual runs, and with what | **(a)** Platform admins on the page, with notes and up to 10 private files kept 13 months. Agent sessions through a marked block in a pull request's text later, once browser checks are recorded often |
| **T7** | The office's test tools | **(a)** Listed, with what they touch and who can use them |
| **T8** | The headline count | **(a)** Node tests only, other checks beside it. A Windows check runs once per shell and a simulator check once per venue, so adding them would mislead |

---

## 6. Out of scope

- Listing the tests of open pull request branches. The page shows the deployed commit, and a pull
  request's count change is in its job summary.
- Running anything from the Tests tab (D4 (b)).
- Reading the results of runs from forks.
- Running the office's test tools, the paid checks or the device trials from the page. They are
  listed, and the paid checks and trials can be recorded by hand.
- Moving the 15 test files in area `shared` into the areas they test (five are about reports, one
  about the shell). That is an optional `areas.json` change for their owners.
- A copy of live (Part 1, D2).

---

## Appendix A. The totals on 19 Dec 2026

At `main` e8e2b82 (7c64685 had 255 API files and 2,200 API tests).

| Group | Suites or tools | Files | Tests or checks |
|---|---|---|---|
| Unit tests with no database (shared, till rules, hub, simulator, Office app, Player app) | 6 | 170 | 1,912 |
| API tests (5 CI parts) | 1 | 258 | 2,223 |
| **All automated tests** | **7** | **428** | **4,135** |
| Other checks in the pipeline | 9 | | 126 checks (corrected by the lister, below; written as 120): hub on Windows 48, Remote on Windows 37, simulator nightly 23, Player native build 3, deploy 5, migrations and API start 3, Office app bundle 3, areas 2, Player app bundle 2 |
| Run by hand by developers and agents | 14 | | Browser checks 59 assertions; simulator scenarios 6 (77 named checks: s1-small and s1-busy 9 each, chain-small, friday-small and friday-chain 14 each, friday-chain-load 17; corrected by the lister, written as 17 each); fake-clock self-test 4 checks; Pepper evaluation 42 tasks; smart report check 92 requests; forecast notes check 1; report catalogue status 1; character check 1; admin build 1; till build 1; Play Store pictures 7; printer trial 2 tickets; kiosk demo data and fake-clock runners make no count of their own |
| Test tools in the office | 7 | | 20 actions (written as 19, with no list): Test data 5, widget test 1, kitchen test bench 9, email test 1, print test 1, notice test 1, key checks 2 |
| Device trials written in design documents | 5 documents | | 14 (and none written for the two phone apps) |

The unit tests were run at 7c64685, f990100 and e8e2b82: 1,912 passed each time, in 20 to 30 s. The
API tests were counted from the code and not run, because running them empties their database. The
lister (C1) replaces these figures with its own at each commit.

**Checked by the lister (C1, 19 Dec 2026).** `node scripts/testing/catalogue.mjs summary --rev e8e2b82
--registry scripts/testing/suites.json` gives the automated figures above exactly: 4,135 tests in 428
files, unit 1,912 in 170 files (shared 1,122, till rules 421, hub 46, simulator 267, Office app 41,
Player app 15), API 2,223 in 258 files, and the 7 loop calls making 93 tests. It also gives 14 tools
run by hand and 14 device trials in 5 documents. Four figures were wrong, and are corrected in the
table:

- **Simulator nightly: 23, not 14.** The job runs two scenarios, and each reports its own named
  checks: `s1-small` 9 (A1 to A7, A10, A11) and `chain-small` 14 (those 9 and C1 to C3, K1, P1). 14 is
  the number of different check ids across the two; results come per scenario, so the list has 23.
- **Player native build: 3, not 6.** The job has three steps that check something (the prebuild, the
  debug build and the merged manifest's services and permissions), and each step gives one result.
- **Simulator scenarios: 77 named checks, not 17 each.** Only `friday-chain-load` has 17.
- **Office actions: 20, not 19.** The 19 had no list; the registry names each action, and the table
  gives them.

At e8e2b82 the lister itself reads 125 pipeline checks, one short of 126: the deploy's step was then
called "restart api", which the registry, written for today's "reload api", does not find. It says
so (`Not listed`). Older commits are listed with today's registry and can differ in this way.

At the C1 branch (19 Dec 2026, a09cf93 and after) the list has 4,238 automated tests in 440 files:
unit 1,950 (shared 1,135, till rules 431, hub 48, simulator 267, Office app 41, Player app 15, and the
lister's own 13 in `scripts/testing/test/`), API 2,288 in 267 files (52 tests in 7 files merged to
`main` since e8e2b82, and C1's own 13 in 2 files). Pipeline checks 127 (the areas job's new step,
"Every test file in a suite"), office actions 21 (wave 0's Clear test bookings).

---

## Appendix B. How the counts were checked, and the traps

- **The unit suites were run**, and gave 1,912 tests each time with no database and no outside
  network. Counts came from the TAP totals and from a JSON-lines reporter that writes one line per test
  with its file. All 1,912 (file, name) pairs were different. There are no `describe()` blocks and no
  nested tests.
- **The API suite was counted from the code**, twice and independently: each top-level `test(` line,
  the loop calls expanded per array entry, areas by `check-areas.mjs which`, parts by Node's rule. The
  counts agree file by file, area by area and part by part. Every top-level test name is a string
  literal.

**The traps the lister and reporter must handle:**

- **Counting `test(` lines under-counts.** 7 calls in loops make 93 tests: 3 make 79 unit tests
  (reconcile 75, calibration 2, kitchenFlowSwitch 2), and 4 in `core-moves` make 14 API tests.
- **Node has no list-only mode.** `--test-skip-pattern` and `--test-name-pattern` still load each file
  and run its top-level code and `before()` hooks. A file whose tests are all filtered out reports one
  passing pseudo-test named after the file. Never use these patterns to list API tests.
- **The built-in reporters lack the file.** junit writes `classname="test"`. TAP gives the file only
  for failures, and spec gives none. Without a terminal, as in GitHub Actions, the default is TAP.
- **Reporter flags must come before the file list.** `node --test files --test-reporter=x` ignores the
  flag silently, exits 0 and writes nothing. `npm test -- <flags>` puts the flags after the files, so
  the office-app and android-app steps must call node directly.
- **Failures have three shapes:** a failing test is one `test:fail` event; a failed top-level
  `before()` fails every test in the file, with failureType `hookFailed`; a file that fails on import
  reports one failure named after the file ("test failed"), the real error only on its stderr
  (`test:stderr` events).
- **`--test-force-exit` drops events.** The API step uses it. When fast tests finish in a burst, the
  process can exit before the reporter has written everything: in a probe of about 300 fast tests, 10
  to 12 runs reported between 239 and 301, and in 7 of 10 runs a failing test's own event was replaced
  by a file-level "test failed". The exit code stayed right every time. With 20 ms tests, no run lost
  anything. A follow-up would close each file's handles in `after()` so the flag can go.
- **Shard order is Node's, not `ls`'s.** Node sorts the files itself, and `ls` sorts hyphens
  differently.
- **The shared tests with no area are area `shared` by design.** `check-areas.mjs` returns `shared`
  for any `shared/` file no area claims.

---

## Appendix C. How it is built

### C1. The registry: `scripts/testing/suites.json`

One entry per suite, tool or manual check, about 40 today:

- `id`, `name` and `kind`. The kinds are node tests, PowerShell checks, simulator scenarios, browser
  check, build, script, office tool, manual check and document trial.
- `globs`: the files that make it up, such as `shared/test/*.test.mjs`.
- `command`, `needs` and `wipes`, with where its database lives.
- `runs`: the workflow, job and step names, the trigger in words, a schedule, or "by hand".
- `docs`: a link to the skill, Help section or design document that explains it.
- For a manual check: its steps, what it proves, and the areas whose changes make it due.

### C2. The lister: `scripts/testing/catalogue.mjs`

Plain Node with no dependencies, like `scripts/check-areas.mjs`. It reads the tracked files
(`git ls-files`, or `git show <rev>:<path>` for another commit, with no checkout) and writes one JSON
document:

```
{ "commit": "7c64685",
  "suites":  [ { "id": "shared", "files": 100, "tests": 1122, ... } ],
  "files":   [ { "suite": "api", "file": "api/test/core-moves.test.mjs", "area": "core",
                 "part": "4", "wipes": true, "tags": [],
                 "tests": [ { "name": "...", "line": 12 },
                            { "loop": true, "line": 40, "made": 7 } ] } ],
  "unlisted": [] }
```

- **Tests.** For each node test file, the lister finds the top-level `test(` calls, skipping comments
  and strings, and reads each name. A call inside a loop becomes one entry, with the number of array
  entries the loop runs over when that number can be read. Their exact names come from a run (C4).
- **Area.** It calls `node scripts/check-areas.mjs which <files>` once for all files.
- **CI part.** `partsOf()` in `scripts/testing/parts.mjs`, which CI and the fake clock ask too: the
  slow files first, the longest to the emptiest part, then the rest in name order (Node's shard rule
  until 25 Dec 2026, which left one part twice as long as the others).
- **Wipes and tags.** A file that calls `resetAndSeed(` wipes. The clock helpers named in the
  registry set the tags.
- **Other kinds.** It counts `Check` calls in the PowerShell scripts, the scenario files and check ids
  for the simulator, `ok(` calls per part for the browser checks, and the `id:` lines of Pepper's
  evaluation tasks.
- **Unlisted:** any `*.test.mjs` or `*.test.js` outside every suite's globs; any registry path that no
  longer exists; any workflow job named in the registry that is not in its file.

### C3. Where the lister runs

| Where | What for |
|---|---|
| **The platform's job**, on the live server, from the checkout | Builds the list the page shows. The `test-runs` job reads the checkout's commit each cycle from `.git/HEAD`, as `platformStatus.js` does. When the commit changes, it runs the lister once as a child process under its lease, and writes the rows to `test_cases` in system mode. The server's checkout is a full clone, so `git` is there; `hubRelease.js` already reads files from the checkout. No GitHub key is needed |
| **CI**, as a step in the `areas` job | Fails when `unlisted` is not empty, as "Files no area claims" does today. On a pull request it adds a line to the job summary, such as "Tests 4,148, +13 in this pull request (shared 1,556)" |
| **By hand** | `node scripts/testing/catalogue.mjs summary` prints the counts for a pull request's text, so nobody counts by hand again |

Two limits: a change only to `office-app/` or `android-app/` does not deploy (`deploy.yml` ignores
those folders), so the list shows its new tests at the next deploy (the CI check still covers them);
and the list follows the checkout, which can be ahead of the running code, so the page says "checked
out" rather than "running" (the API can note its own commit once at start-up to show both).

### C4. Results per test from CI

**The reporter**, `scripts/testing/jsonl-reporter.mjs`, is an async generator of about 15 lines. For
each `test:pass` and `test:fail` event it writes one JSON line with the file (relative to
`$GITHUB_WORKSPACE`), the line and name, the status (passed, failed, skipped, todo) and duration, and
for a failure the first 2 KB of the error and its failureType. It also keeps each file's
`test:stderr` text, up to 2 KB, so a file that fails on import shows its real error.

**In each CI test step**, the reporter is stacked beside the reporter in use, so the log looks the same
as today. The flags go before the file list:

```
--test-reporter=<tap for shared-tests, spec for api-tests> --test-reporter-destination=stdout
--test-reporter=$GITHUB_WORKSPACE/scripts/testing/jsonl-reporter.mjs
--test-reporter-destination=$RUNNER_TEMP/results-<suite>.jsonl
```

on the three steps of `shared-tests`, the five `api-tests` parts, and the test steps of
`office-app.yml` and `android-app.yml` (which call `node --test` directly instead of `npm test`). Two
steps follow, both `if: always()`:

> **As built (C2, 19 Dec 2026).** The reporter is on CI's test steps only: the five `api-tests`
> parts, the three steps of `shared-tests` and the Tests list's own tests in the `areas` job; the two
> phone app workflows are outstanding 465. The result line is printed in the same step, by
> `scripts/testing/tests-result.mjs` (one line per step, each step labelled), and the step ends with
> the tests' own exit code (`code=0; node --test ... || code=$?; node tests-result.mjs ...; exit
> $code`). No artifact is uploaded (outstanding 466). Each file in the line carries its registry suite
> and the lister's count at the commit.

1. **`node scripts/testing/result-line.mjs` prints `TESTPLAT-RESULT {json}`**: the commit and the
   suite; counts and time per file; every failure and skip by file and name, with the first line of
   its error; files whose reported count is short of the list. At most 100 failures and under 64 KB.
   The upload step and GitHub's post-job steps print after it, so the reader looks for the line in the
   log's tail, not on its last line.
2. **`actions/upload-artifact@v4` keeps the full JSON lines for 14 days**, named
   `test-results-shared`, `test-results-api-<part>` (1 to 4 and sweep), `test-results-office-app` and
   `test-results-android-app`.

**Joining results to the list.** A test's key is (suite, file path from the repository root, name);
line numbers are not used, because the loop-made tests share one line.

| What the run shows for the file | What the page shows |
|---|---|
| The reported count matches the list | A test not among the failures and skips has passed |
| A failed `before()`: every test fails with `hookFailed` | One "the file failed before its tests" note, with the hook's error |
| An import failure: one failure named after the file | "Not run, the file failed", with the stderr text |
| A count that differs from the list ("24 listed, 23 reported") | "Results incomplete". The job's own conclusion stays the truth for pass or fail |

**Which runs count:** runs on `main` set a test's status (T4); a pull request's failures show on its
own run page; runs from forks are counted only, never read.

**Reading back.** Wave 1's job lists each run's jobs (`actions/runs/{id}/jobs`, which gives each step
and its conclusion), fetches each job's log (the log URL redirects to a storage host, and the key is
not sent there), and reads the log's tail for the result line.

### C5. Checks that are not node tests

| Check | Result read from |
|---|---|
| Windows hub and Remote installers | Their `Check` function also prints a `TESTPLAT-CHECK {step, text, ok}` line, and the script ends with one result line. Each check is an entry of kind "check" |
| Simulator scenarios | The `sim-reports` artifact's JSON already holds each check id with `ok`. `sim.yml`'s result line (wave 1) carries it |
| Migrations, areas, app bundles, the native build | One entry per step that can fail, from the job's step conclusions |
| The deploy | One GitHub step. Its 5 parts are told apart only by the section headers in its log: the last header before a failure names the part that failed |
| Browser checks, fake-clock runs, Pepper evaluation and other tools run by hand | Recorded by a person as a manual run (C6), with the tool's own output as evidence |

### C6. Manual checks, recorded by a person

The Manual checks view lists each manual check from the registry with its steps. **Record a run** opens
an inline panel with the result (passed, failed, partly, could not run), what was tested (a commit, an
app version or a hub version), where (free text: a venue, a device, a printer model), notes, and
evidence (photos, screenshots, PDFs or a tool's JSON, up to 10 files of 10 MB each). Save is explicit.
A recorded run can be corrected by the person who made it, or by another platform admin after an
inline double confirm.

Evidence goes to private storage (`PRIVATE_DIR/testing/manual/<run id>/`) and is served only to
platform admins, because a printed receipt can show a real venue's details. Runs are kept 13 months.

**When a check is due.** A check names its areas; the printer trial, for example, names hub and till.
The job counts the merges on `main` since the commit recorded with the last run (or since its date)
that touched files in those areas, from the server's own git history (`git log --first-parent
--name-only`) and `check-areas.mjs which`, so it needs no key. A check with merges since its last run
shows, for example, "6 changes since last run". Nothing is mailed about manual checks unless the owner
asks.

**The manual checks to start with:** the hub printer trial (`hub/bin/test-print.js`, Trial 1 in
`POS.md`); the two parked till and hub trials; the Office app and the Player app on a real phone (the
steps are still to be written); ordering on 8 real devices before launch; report timings at a year of
trading; the simulator acceptance (seed 42, three times); a browser check of a change, with its
screenshots as evidence; a live Pepper evaluation, the smart report check and the forecast notes
check, with their JSON as evidence. The Android hub's 7 device trials are listed as "not built".

> **As built (C3, 20 Dec 2026, migration 376).** The registry's group `manual` replaced `trials`:
> 13 checks of kind `manual`, each with a status (ready, parked, to-write, not-built), what it
> proves, its steps, the areas or paths that make it due (or `notCounted`, for a browser check of
> any change), the evidence it needs and the tool it runs; the lister checks each
> (`manualProblems()`), so a wrong entry fails CI. The Android hub's 7 trials are one check with 7
> steps. "Ordering on 8 real devices" is read as `ORDERING_APP.md` section 8, which names two
> phones (outstanding 494). Evidence is PNG, JPG, GIF, WebP, PDF, JSON or plain text, each read by
> its content (a web page or an SVG is refused whatever its name), kept through
> `privateStore.js` under `PRIVATE_DIR/testing/manual/<run id>/<uuid>.<ext>`. The count lives in
> `test_manual_due`, counted by the test-runs job only (never by a save, which answers "Not
> counted yet") when the listed commit or the check's last run moves, or a failed count is 10
> minutes old, under the list's lease; a tick with nothing moved is three reads and no write. A
> run that tested an app or hub version, or a commit the history lacks, is counted from its date;
> a commit tested on a pull request's branch counts its own merge only for what the branch changed
> after it; a file moved out of an area, and a migration named for one, count for it; a shallow
> checkout says "At least" only when the walk reached its cut. A correction carries the version
> of the run it was made on and is refused (409 changed) when someone corrected it since.
> Recording, correcting, deleting and opening evidence need a platform admin in person. One save carries at most 29 MB
> of files because nginx takes 30 MB a request (outstanding 490). Agent sessions recording runs
> (T6's later part) is outstanding 489. Code: `api/src/services/testingManual.js`,
> `admin/src/components/testing/ManualTab.jsx`.

### C7. Storage and routes

Platform tables in Part 1's migration: no `tenant_id`, read in system mode behind
`requirePlatformAdmin`, like `backlog_items`. The job builds `test_cases` on the server from the
lister's output.

| Table | Holds | Kept |
|---|---|---|
| `test_cases` | One row per test, check, manual check or office tool at the checked-out commit: suite, file, name, area, kind, part, wipes, tags, `first_seen`, `gone_at`. Also its last status on `main` with the run and time, last pass, last fail, the 30-result strip, and fails in 30 days | While listed, and 30 days after it is gone |
| `test_file_results` | Per run and file: passed, failed, skipped, not run, short of the list, time | 30 days (as built) |
| `test_failures` | Per run: file, test (or the file itself), and error text up to 2 KB | 30 days (as built) |
| `test_manual_runs` | Check, result, what and where, notes, evidence files, who and when | 13 months |

A renamed test is a new test. The old name shows "gone since <commit>" for 30 days.

As built (C2): `test_file_results` and `test_failures` are in migration 374 and kept 30 days; a
test's last status on `main`, its last failure and the file's last result are worked out when the
page asks (`api/src/services/testingResults.js`), not stored on `test_cases`. As built (C4): the
30-result strip, the last pass and the passes and fails in 30 days are worked out the same way
(`lastTestResults()`); the filter by last result and Add to backlog are not built (outstanding 470).

The routes, under `/api/platform/testing`, all behind `requirePlatformAdmin`: `GET tests` (the header
totals and the suites), `GET tests/:suite` (its files), `GET tests/:suite/file?path=` (a file's tests),
`GET tests/search?q=`, and `GET manual`, `POST manual/:check/runs` and `PATCH manual/runs/:id`, with
the evidence files (as built, C3: also `DELETE manual/runs/:id` and
`GET manual/runs/:id/evidence/:file`, the four that write or serve evidence for a platform admin in
person).

### C8. What is reused

- `scripts/check-areas.mjs which`, for each file's area: the same map CI enforces.
- The shard rule Node uses.
- The `areas` job, its job summary and its pull request comment step, for the coverage check and the
  count line.
- Wave 1's GitHub client, read-only key, job and result-line reader.
- `platformStatus.js`'s read of the checkout's commit, and `hubRelease.js`'s precedent for reading the
  checkout; `git show <rev>:<path>` for counting at a commit.
- The fake-clock scripts, through `fake-clock.yml`'s nightly run (wave 2).
- The platform backlog, for Add to backlog, and the Platform page's layout and `PLATFORM_NAV`.

### C9. The pages in detail

Windows checks, simulator check ids, browser check assertions and build steps are counted as checks
beside the test total, never inside it (T8). The filter chips are: area; where it runs (every pull
request, pull requests on some paths, nightly, by hand, in the office); needs (nothing, Postgres and
Redis, Windows, real hardware, a paid model); wipes a database; and last result (failing, skipped,
never run, not seen for 30 days).

- **A suite** (`/testing/tests/:suite`) shows its command, needs, where it runs and where its database
  lives. Then come its files by area, each with its path, number of tests, CI part (for API files),
  last result and time.
- **A file** (`/testing/tests/:suite/<path>`) shows its area, CI part, whether it wipes, its tags, and
  every test in it, each with its name and line, its last result on `main` (passed, failed, skipped,
  or not run because the file failed first), a strip of its last 30 results (wave 2), its last pass and
  last fail linking to their runs, and for a failure the first 2 KB of the error. Tests made in a loop
  show as one line, such as "7 tests made in a loop; names come from a run".
- **A test** shows where it runs, what it needs and whether it wipes, taken from its suite and file,
  its history, links to its run (`/testing/runs/:id`) and to the GitHub job, and an **Add to backlog**
  button that makes a platform backlog item with the test's name and the run's link.

Tags come from the code: an API test file that calls `resetAndSeed()` wipes (every file of another
kind of suite wipes when its suite does, from the registry's `wipes`); `sellTwoDays()` tags a file
"near midnight", and `openDay()` and `reopenClosedDays()`, which step past or reopen the fixture
venue's closed days, tag it "closed days"; a conditional skip tags its test.

The standard design rules apply: 48 px rows, nothing hover-only, each status a word as well as a
colour, `section-head` cards, a scroll container per page and `max-h-[85vh]` panels. At 1015 px a row
shows its name, counts and last result, and the rest is one level down. Every level has its own
address.
