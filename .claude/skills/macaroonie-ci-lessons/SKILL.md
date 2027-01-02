---
name: macaroonie-ci-lessons
description: The checks to run before pushing a Macaroonie branch, built from the CI failures that cost a round trip before (reply sent inside withTenant, fixtures leaving shared rows changed, trading-day windows, clock-dependent tests and the fake-clock scripts that rerun a test at any hour, report starters and Pepper's lists, migrations, the area map, the bundle size). Use before every push or pull request, and when CI fails on something that passed locally.
---

# Before you push: what CI has failed on before

Each failure below passed locally, then failed in CI and cost a round trip. Each points to its
note in `docs/claude/areas/`. When CI finds a new one, add the mistake to the right area file,
then add a line here.

## The list

**Routes and transactions**
- [ ] **No `reply.send()` inside `withTenant()`.** Return the row from the callback, then send
  it: `const row = await withTenant(...); return reply.code(201).send(row)`. Sent inside, the
  client can ask for the row before the commit and get a 404, under CI's load only.
  `general.md`, "Send a reply after the transaction".
- [ ] **Preflight:** list the replies in the routes the branch changed or added,
  `{ git diff --name-only --diff-filter=d "$(git merge-base origin/main HEAD)" -- api/src/routes; git ls-files --others --exclude-standard -- api/src/routes; } | sort -u | xargs -r -d '\n' grep -n '\.send('`.
  Check that none sits inside a `withTenant(` callback.
- [ ] **A list that is hashed or compared between calls has an ORDER BY ending on a unique
  column** (`ORDER BY name, id`). Unordered rows come back in another order once an UPDATE
  moves them, under CI's load only: the till config's version changed between two calls
  because `pos_devices` is written on every device call. `general.md`, "A list that goes into
  a hash".
- [ ] **A client that works out a list's order again compares what the list orders by, at
  the list's precision.** A `timestamptz` reaches JS as a `Date`, to the millisecond, while
  `ORDER BY created_at` uses microseconds: rows a fast run makes within one millisecond tie in
  JS and not in Postgres, so the client's place is wrong now and then, under CI's speed only
  (Pepper's backlog Undo of a move among tied items). Send the microseconds as text
  (`created_us` on `GET /api/backlog`), end the ORDER BY on a unique column, and pin the test's
  rows to one millisecond so the failure shows on every run. `core.md`, "A timestamp sent as
  JSON is to the millisecond".
- [ ] **A test that finds a row again by a value that isn't unique (an order number) uses a
  value no other test in the file sends, and asserts one row.** `const [row]` from an unordered
  query takes whichever row the plan meets first, and the plan changes once autovacuum
  analyses the table during the run: the Always link test read another test's order 801 in
  `kitchen-flows.test.mjs`. Check it with `ANALYZE <table>` just before the read.
  `general.md`, "A test that finds a row again".

- [ ] **A service that was replaced is tested through the routes that use it too**: search `api/src` for who imports
  it, then `api/test` for who imports or calls those. `recipe-editing.test.mjs` reached the Word reader through
  `recipeRead.js` and failed on PR #864, when only the tests naming the reader had run. `pepper.md`.

- [ ] **A test that reads a row a fire-and-forget write makes waits for it.** The remote access
  relay records a session's accept and end without awaiting the write (`acceptSession(...).catch()`)
  and tells the viewer at once, so a test that read `remote_sessions` the moment the viewer heard
  "connected" failed now and then in CI ("when it was allowed is recorded", 19 Dec 2026). Read the
  row again until it shows (`rowWhen()` in `remote-access.test.mjs`), or await the write in the app
  when the reply must mean it is saved.

**Fixtures and the cross-tenant sweep**
- [ ] **A fixture that changes a shared row puts it back.** Shared rows are the fixtures' menu
  draft, a venue's settings and the tenant's settings. After pushing prices to a menu, restore
  the live release:
  `POST /api/menus/:id/releases/:releaseId/restore`. `recipes.md`, "A fixture that writes a
  menu's draft puts it back".
- [ ] **A fixture leaves nothing waiting or switched off that a later test counts.** On #749 a food label left in the
  print queue was collected by `kitchen-printers`' hub, and a prep recipe no longer kept left an inactive stock item
  that `pepper-eval-catalogue` counted. After a fixture change run both, and every `pepper-eval-*`.
- [ ] **A fixture that prints or stores words made from the clock reads the same at both venues.** On #848 two food
  labels printed in the same minute said the same date and time, and `venue-sweep` took it for one venue's data at the
  other, only when the minute matched. Such words belong in that test's `everyones` pattern.
- [ ] **New id parameters are in the fixture file's `kinds`**, and a row is made for each new
  table. Run `test/tenant-sweep.test.mjs`. `infra.md`.

**Dates and the clock**
- [ ] **Trading-day windows run from `day_starts_at` to `day_starts_at`**, never midnight to
  midnight: `(date + day_starts_at::time)::timestamp AT TIME ZONE tz`. Before 04:00 it is
  still yesterday's trading day. `stock.md`, "A window over trading days".
- [ ] **A test that reads the clock pins it.** Pin a weekday (the `lastWednesday()` helper in
  `home-suggestions.test.mjs`) and a time (`&time=06:00`). Take "today" from the API's answer,
  not from `new Date()` in the test.
- [ ] **A report test gives its period as explicit dates around the trading today**
  (`{ from: addDays(today, -60), to: addDays(today, 14) }`), never a named period: `last_n_days`
  ends yesterday, and `this_year` is the calendar's year, already the new one before the 04:00
  day start on 1 January (`stock-usage.test.mjs`, 16 Dec 2026). `stock.md`.
- [ ] **A day limit is tested by a span from today, never against a fixed far date**
  (`addDays(today, -SOLD_MAX_DAYS)`, the route's constant): the span to a fixed day shrinks under
  the limit as the calendar nears it (2027-12-31 against 93 days held only until 30 Sep 2027).
  `stock.md`.
- [ ] **A report with no period that spans "from the first record to today" grows a day a day.**
  H&S days run from the first check logged (a fixed October day in the hs fixture) to today, so
  `reports-build`'s day-across-the-top check passed its 60-column limit on 11 Dec 2026 and failed
  on every branch. A day across the top, or any day-by-day output of such a subject, gets a period
  filter so its size doesn't depend on the date.
- [ ] **A test that books a day ahead at a fixture venue takes an open day**: `openDay(n)` from
  `api/test/support/fixtures/bookings.mjs` (n days ahead, moved past its `CLOSED` days), never
  `Date.now()` plus n days alone. The fixtures close 25 and 26 Dec 2026 (and until migration 368
  1 Jan 2027's slots answered 500: get_available_slots() on an exception day with its own day
  template, outstanding 437), so from 19 Dec 2026 the widget and staff slots, holds and deposits
  a few days ahead found no slot (`stripe-own-account`, `booking-deposits`), and on 29 Dec the
  fixtures' own hold day was 1 Jan: every `fillTenant()` failed. Online ordering keeps its own
  hours and is open those days.
  A test that needs today and the days around it open (a closed day has no cash-up and no test
  till sales: `ops-today` failed from 24 Dec to 2 Jan, `cash-recon-weekly` on 25 and 26 Dec,
  `till-test-data` from 28 Dec to 4 Jan) calls `reopenClosedDays(owner, V)` from the same file
  in its before().
- [ ] **Check a clock-dependent test against the awkward hours.** Read it for these cases:
  - "now minus a bit" landing on yesterday;
  - "yesterday" landing in last week, on a Monday;
  - the trading day before its 04:00 start;
  - weekend assumptions.

  For an API test, pin the moment through the route's own parameters (`&date=`, `&time=`, as
  `home-suggestions.test.mjs` does), or through a service's own `now` / `at` argument
  (`venueWeek(sql, tenantId, venueId, new Date('2026-11-30T03:30:00Z'))` in
  `stock-food-cost.test.mjs`). `infra.md`, "must hold at midnight UTC and on a Monday".
- [ ] **A test that reads the clock fails in a window, not on every run**, so it passes locally
  and on most CI runs. The windows that cost a round trip:
  - a Monday before the trading day starts (00:00 to 04:00 London): the trading day is still
    Sunday, so a "this week" taken from the calendar date is a new, empty week while that
    night's sales and waste are last week's (the food cost week route with no `start` and the
    Overview's stock tile, CI at 03:52 on 30 Nov 2026; `stock.md`, "This week is the trading
    day's week");
  - midnight to the trading day's start (00:00 to 04:00 London), for a test that sets a row's day from
    `venueToday()` (the trading day) and reads it back where the calendar's day counts, as Home's cards
    and delivery days do: `stock-kitchen.test.mjs`, CI on PR #772 at 00:50 on 27 Dec 2026 (`stock.md`);
  - the other weekdays, never the pinned one, for a test that reads today's answer from rows
    another test in the file made for a pinned weekday: `home-suggestions.test.mjs` opens
    `/rota` on the last Wednesday (`lastWednesday()`), and the pin and dismiss tests asked for
    today's feed and still expected `/rota`, so they failed on Monday, Tuesday and Thursday
    runs (CI on PR #555 at 04:05 on Monday 30 Nov 2026) and passed on the Wednesday (and on a
    Saturday, when the rota task falls due and suggests `/rota` anyway). Every read of rows
    made for a pinned day asks for that same day (`onWed`). `infra.md`, "Tests that share rows
    made for a pinned weekday".
  - the venue's midnight, for a file that puts rows on today in its before() and asks for
    today later: `sellTwoDays()` read the day just after midnight and a schedule run due a
    minute earlier was still on the day before (CI on PR #625 at 00:00 UTC on 17 Dec 2026).
    The helper now waits out the venue's last 10 minutes and first 2 before it sells; pin a
    test's day where it can (`t.date`). `infra.md`, "A test file that puts rows on today".
  - 00:00 to 04:00, for a file that takes its `today` from Stock (the trading day, still
    yesterday) and expects a supplier's next delivery from it, which goes by the calendar
    (`nowAt(tz).date`): `purchasing-suggest-placed.test.mjs` on main at 00:21 UTC on 24 Dec 2026.
  - British Summer Time (late March to late October, all day) and the days after a holiday:
    a venue time built as a UTC hour (`new Date(day + 'T06:00:00Z')`: `zonedInstant()`), the
    venue's day taken from the UTC date (London's day before from 23:00 UTC: `todayIn(tz)`), a
    report's moment, the venue's wall time with no offset, read with `new Date()` (compare it as
    text), and a count or a picked day of ordinary days that holidays shrink (5 to 15 January:
    `holidaysOn()`). `cash.md`, `kitchen.md`, `kiosk.md`, `loyalty.md`, `forecast.md`.
- [ ] **A fixture that reads a feed at a pinned moment acts at that same moment.** Every call that
  finds the item again sends the feed's own `date` (and time, where the route takes one), the item
  is one its own fixtures made (never "the first on the list": what else is on it depends on every
  other area's rows), and rows for it go on the feed's day, never `current_date` (the database's
  UTC day). `shell.mjs` `fillLate()`.
- [ ] **A failure that comes "at certain hours" on the shared machine may be load, not the clock.**
  `fillTenant()` failed with "task people" or "task owner" 404 "That task isn't on the list for
  this day" on 18 Dec 23:05 to 23:21 and 19 Dec 06:12 to 06:55 UTC, and passed at those moments
  under the fake clock: the shared Postgres had no connection slots left while many runs went at
  once ("remaining connection slots are reserved" in its log), the Today feed's areas that got
  none dropped off that read (`errors`), and the task routes' own read didn't have the task.
  Before sweeping the clock, rerun the file on a cluster of its own at the real moment
  (`fake-clock-run.sh` with today's date and time does that) and look for refused connections in
  the Postgres log and other steps failing with plain 500s in the same window. `shell.md`, "A task
  store route answers 503".
- [ ] **Reproduce any hour with the fake-clock scripts** (`scripts/` beside this file; root, Postgres
  16, Redis and gcc; `apt-get install -y faketime` if libfaketime is missing):
  - `.claude/skills/macaroonie-ci-lessons/scripts/fake-clock-run.sh <name> '2026-11-30 03:30:00' test/<file>.test.mjs`
    runs API test files with node (under libfaketime) and a Postgres cluster of the run's own
    (under `moved-clock.c`, or its deadlock check and timeouts never fire), both starting at that
    UTC moment and running on (`now()` and `current_date` too). A test or file over 15 minutes
    (`FAKE_CLOCK_LIMIT`, seconds) fails by name. A plain
    `faketime` around node alone fakes only node: Postgres keeps the real clock, a mix CI
    never sees. It refuses a deployed checkout and exits 2 (`scripts/refuse-deployed.sh`).
  - `fake-clock-sweep.sh <name> '<moment>' <part>/<parts>` runs a CI shard the same way.
  - Try a clock-dependent change at Mon 03:30, Mon 04:30, Wed 12:00 and Sun 23:30 (and 00:02
    UTC), and show the failure on the branch before the fix.
  - Run one at a time, each with its own `<name>`: on a loaded machine the report tests time
    out, which is load, not the clock. A run stops only a cluster its own name left behind
    (`/tmp/fakeclock-pg-<name>`, through its `postmaster.pid`), never one of another run, so
    names that start alike (`ck1`, `ck12`) are safe side by side. TMPDIR (the log) may be a
    folder only root can open, such as the session scratchpad.
  - After changing the scripts, run `fake-clock-selftest.sh` (seconds: a stub checkout, no
    migrations): a run at the moment given, a shard, another run's cluster left alone, a
    root-only TMPDIR, a missing prerequisite said with exit 2, Postgres's own timers, and a file
    that never ends. Point `FAKE_CLOCK_SCRIPT`
    at an older copy to see a check fail before a fix.

**Reports and Pepper's lists**
- [ ] **Every starter runs for a role with only its subject's module.** Never group, break down
  or drill by a field behind another module (supplier money, wages). `reports.md`, "Starter
  reports are offered by their subject's module alone" and "drill-down levels".
- [ ] **A starter's key starts with its file's area word** (`till_*` in `starters/till.js`).
  `reports.md`.
- [ ] **A new table needs a report decision**: a subject that reads it, or a line in the
  `decisions` export of the catalogue file that covers its area.
  - The files are in `api/src/reports/catalogue/` and `files.js` lists them. They are not all
    named for their area: `safety.js` covers hs, `staff.js` rota, `online.js` ordering,
    `kiosks.js` kiosk and `local.js` local-info.
  - Never add it to `decisions.js`, which only gathers them.
  - A new derived subject goes in the `cover.derived` list in `reports-catalogue.test.mjs`.
  - Run `reports-catalogue.test.mjs`. `reports.md`, "A report builder table or column needs a
    decision".
- [ ] **A new report subject belongs to an object in `shared/registry/<area>.js`** (its
  `subjects`), or sits in that file's `notObjects` with a reason. Run
  `pepper-registry.test.mjs`; the subject `kitchen.dish_times` failed it in CI on PR #549, and
  `stock.ready` on PR #848.
- [ ] **A new subject changes Pepper's near-subject ranking:** run `reports-pepper.test.mjs`
  and `reports-smart.test.mjs`. `nearSubjects()` matches whole words. `reports.md`, "Near
  subjects match whole words".
- [ ] **A new page, Pepper tool, form or route that changes something has a place in `shared/pepperGaps/<area>.js`**,
  and one that is gone has left it: run `pepper-gaps-cover.test.mjs`, which says what to add and where. Run it again
  after taking `main` in. `pepper.md`, "A new tool, page or changing route".
- [ ] **A new Pepper tool that changes something (`confirm`) has words in `ACTION_LABELS`**
  (`shared/pepperActions.js`, the reports area's): run `reports-group.test.mjs`. `make_picture`
  failed it in CI on mawegrzyn-ux/macaroonie#571. `pepper.md`, "Every staff AI tool needs a `section`".
- [ ] **A yes / no field reads yes or no on every row**, or is in `MAY_BE_EMPTY` in
  `reports-build.test.mjs` with why it can't be known yet: run that file after changing one
  (`stock.suggestions.as_suggested`, empty until the order is placed, failed it on PR #716).
- [ ] **Run for any reports change:** `reports-areas`, `reports-catalogue`, `reports-pepper`,
  `reports-plan` and `reports-smart`.

**Migrations**
- [ ] **The number was one more than the highest on `main` when the branch started** (rule 8;
  `docs/PARALLEL_WORK.md`).
  - A file with the same number merged since is fine: the runner tracks names, and both
    apply. Don't renumber at push time; a renamed file applies a second time on a database
    that has the old name.
  - Check instead that the migration doesn't depend on one in another open branch.
- [ ] **It applies to an empty database, twice, without pg_cron** (rule 8):
  1. `scripts/test-env.sh <name> --fresh > /dev/null`
  2. `scripts/test-env.sh <name> 2>&1 >/dev/null | grep 'up to date'`. The second run migrates
     again and must find nothing to do, as CI's "Migrate again" step checks.

  There is no `BEGIN`/`COMMIT`, and a tenant table has RLS forced.
- [ ] **A migration that drops or renames a column:** run `grep -rn '<column>' api/test` first,
  and run every test that names it. `tech-board`, `nav-default` and `home-pins` replay old
  migrations, which can name a column that is gone. `infra.md`, "A step that drops a column
  searches the tests for it first".

- [ ] **A new table with a `*_sub text` column (a person's Auth0 sub) is on the delete-account
  page, in the emailed-request steps and in the test's `COVERED`:** run
  `test/platform-site.test.mjs`. `ai_images` (pictures by Pepper) failed it before the pull
  request. `shell.md`, "Every table that keeps a person's sub".

**The area map, the bundle and the build**
- [ ] `node scripts/check-areas.mjs`: no new unclaimed files. Run this and `imports` again after
  the last `git add`: a new file git doesn't track yet is left out of both, so a file two areas claim
  and a new crossing pass before the commit and fail in CI (PR #743, 25 Dec 2026). An area's first
  `shared/nav/<area>.js` goes in its `public` list, and `api/src/reports/**` is already the reports area's.
- [ ] `node scripts/check-kit.mjs`: no more hand-drawn controls in an office file than before.
- [ ] `node scripts/check-brand.mjs`: no more fixed colours in a guest screen's file than before. A new file with a
  colour in `shared/`, `api/src/services` or `pos/src` counts as a guest's until it is named as staff's.
- [ ] `node scripts/check-names.mjs` (about 20 s, needs `npm install` in `admin/`): every name is declared or imported.
  A build takes a call nobody imports, and the page stops when it gets there (2 Jan 2027, booking in a delivery).
  Run it after moving a function to another file.
- [ ] `node scripts/testing/catalogue.mjs check`: a check listed in `scripts/testing/suites.json` is
  found by words in its file, so a renamed button fails here (23 Dec 2026, Send test).
- [ ] **Words changed on a guest page are not in another area's test.** Search `api/test` for the old words, not only
  your own area's tests: `block-preview.test.mjs` (website) read the order page's location question (29 Dec 2026, #794).
- [ ] `node scripts/check-areas.mjs imports`: no crossing that isn't listed in
  `areas-baseline.json`. When one is gone, delete its line by hand and name
  `areas-baseline.json` in the PR title. Never use `--write-baseline`, which would add your new
  crossings.
- [ ] `cd admin && env -u NODE_ENV npm run build`: the main bundle stays under 6 MiB
  (`ls -l dist/assets/index-*.js`). Then `rm -rf dist dist-demo`.
  - `npm run build` is what the deploy runs: the office's build and then the kiosk designer
    demo's (`vite.demo.config.js`), which puts `src/demo/kiosk/demoApi.js` in place of
    `src/lib/api.js`. `npx vite build` alone skips the demo, and CI builds neither: a new export
    of `lib/api.js` missing from `demoApi.js` failed every deploy from 14 to 16 Dec 2026 while
    CI stayed green (`kiosk.md`).
  - Never build with the test env sourced: `NODE_ENV=test` makes an 8 MB development bundle
    (`infra.md`).
  - Load a big page lazily.
  - Also build `pos/` when a device app changed.
- [ ] **Open every Help and Docs section you changed in the browser check**: a part that is imported can
  still draw wrongly or crash (`shell.md`). A tag nothing imports is found by `check-names.mjs`.
- [ ] **No typographic quotes as delimiters and no invisible characters** in the changed files
  (rule 25).
- [ ] `node scripts/check-rules.mjs origin/main`: CI's Rules check, the guard hook's rules on the
  whole branch (a new migration's name and number, an applied one changed or removed, BEGIN or
  COMMIT in one, an added byte order mark or no-break space, a model id in a commit message).
  It reads committed work only, so run it after the last commit (`core.md`).
- [ ] **A change to `deploy.yml`'s script: one command per line.** The ssh step's
  `script_stop` puts an exit check after every line that doesn't end with a backslash, so a
  quoted string, `$( )`, heredoc or pipe that runs on to the next line breaks only on the
  server, after the API has been reloaded (19 Dec 2026). Put anything longer in `scripts/` and
  run `test/infra-deploy-script.test.mjs` (`infra.md`).
- [ ] **No ORDER BY on a `::text AS <same name>` column.** It sorts the text by the database's
  collation: CI's en_US puts '-infinity' after the dates, a local C database before them
  (`general.md`, 9 Dec 2026). Sort by the table column.

**Tests to run before pushing, at the least**
- The shared tests: `node --test shared/test/*.test.mjs shared/pos/test/*.test.mjs`, then
  `node --test hub/test/*.test.mjs`. They are the same CI check; the hub imports `shared/pos/`.
- Every API test file in the area, plus `tenant-sweep`.
- For a change to `shared/` or `api/src/config/`, also the other areas' files that import it:
  `grep -l '<module name>' api/test/*.test.mjs`.

## When CI fails anyway

1. Read the failing job's log. The spec reporter lists every failure at the end.
2. Run that file locally on a fresh database. If it passes, suspect the clock, a race, or data
   another test file left behind (CI runs files in parts, `node scripts/testing/parts.mjs <part>/4` lists one). For the clock,
   rerun it at the moment the job ran (its log's timestamps, UTC) with `fake-clock-run.sh`, or
   the job's shard with `fake-clock-sweep.sh`.
3. Fix the cause, never the test's expectation alone. Never skip or quarantine a test to get
   green.
4. Add the lesson: the mistake to the area file, the line to this list.
