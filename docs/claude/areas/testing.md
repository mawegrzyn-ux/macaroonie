# Test platform

Covers: the Testing page for platform admins (still to build): the tools, every run and deploy recorded from GitHub, results and trends, the weekly email, and the Tests list of every test and check (its registry, lister and reporter). The design is `docs/TESTING.md`.

Key files and mistakes to avoid for this area: read it before changing code here. What shipped and when is in `docs/claude/history/testing.md`, what is left in `docs/claude/outstanding/testing.md`; the index of all areas is in `CLAUDE.md`.

## What the area is and is not

The area was made by Test platform PR A (19 Dec 2026) with no code of its own yet: its notes, its `areas.json` entry and the design. Wave 0 of the design was built in other areas' files, because that is where the fixes belonged:

- Clear bookings keeps real bookings: bookings (`api/src/routes/testData.js`, `admin/src/pages/TestData.jsx`, migration 370). Notes in `docs/claude/areas/bookings.md`.
- The test database guard (`assertTestDatabase()` in `api/test/support/seed.mjs`), the refusal of a deployed checkout (`scripts/refuse-deployed.sh`) and the browser harness on `127.0.0.1`: infra. Notes in `docs/claude/areas/infra.md`.
- The Play Store pictures' API on `127.0.0.1` (`office-app/store-assets/android/make-assets.mjs`): shell.

The test tools themselves stay where they are and with the areas that own them: the API tests (`api/test/`, infra and each area's files), the shared unit tests, the simulator (sim), the fake-clock scripts and the browser harness (`.claude/skills/`), the workflows (`.github/workflows/`). The Testing page reads them; it never moves them.

## Key files

Paths are from the repo root.

- `docs/TESTING.md` — the design: Part 1 (schedule, run, monitor and report; waves 0 to 2, wave 3 not being built), Part 2 (the Tests list: the registry, the lister, results per test, manual checks), the owner's decisions of 19 Dec 2026 (D1 (a), D2 and D3 none for now, D4 (b) a read-only key only), and the counts on 19 Dec 2026 (4,135 automated tests in 428 files at `main` e8e2b82, 1,912 of them unit tests with no database; what "the 1,555" was is in Part 2, section 1).
- `areas.json`, the `testing` entry — what the area will own, claimed before it exists so the first wave needs no `areas.json` change: `admin/src/components/testing/**`, `admin/src/pages/Testing*.jsx`, `admin/src/pages/help/testing*.jsx`, `admin/src/pages/docs/testing*.jsx`, `api/src/routes/testing*.js`, `api/src/services/testing*.js`, `api/src/testing/**`, `api/src/jobs/test-runs.js`, `api/test/testing-*.test.mjs`, `scripts/testing/**` (the registry `suites.json` and the lister `catalogue.mjs`, Part 2 appendix C), `docs/TESTING.md`. Public: `shared/nav/testing.js` (the menu record, when the page is built). Migrations and changelog files are claimed by no area, as for every other area: name them `NNN_testing_<slug>.sql` and `changes/YYYY-MM-DD-testing-<slug>.md`.

## Mistakes to avoid

- **A test tool that empties a database must never be given one that matters** (19 Dec 2026, Test platform PR A) — the API tests, the fake-clock runs, the harness's seed and the simulator's local API all start from `resetAndSeed()`, which truncates `tenants` and every platform table. The owner's first idea was to run "the tools that wipe db" against a copy of live; the design's answer (D1 (a)) is that they already run on throwaway databases and would erase live data in their first second. Keep three guards: `assertTestDatabase()` (a name starting `macaroonie_test`, a role that is not a superuser), the scripts' refusal of a deployed checkout (`scripts/refuse-deployed.sh`, the same three signs as the simulator's own), and no route on the Testing page that starts a run (D4 (b): runs start from GitHub's own Run workflow button).
- **A test count is only true at a named commit, and counting `test(` lines under-counts** (19 Dec 2026, the Tests list's design) — "the 1,555" was the shared unit tests on an unmerged branch (`main` had 1,543, and 1,556 after that merge; `docs/TESTING.md` Part 2, section 1), and 7 `test(` calls in loops make 93 tests. Node has no list-only mode (a name filter still runs each file's top-level code and `before()` hooks, so never use one to list API tests, which empty their database), and its built-in reporters don't name a passing test's file. Part 2, appendix B lists these traps; the lister and the reporter must handle each.
