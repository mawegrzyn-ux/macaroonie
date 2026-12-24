# Outstanding: testing

What is not built, known limits and follow-ups in this area (`docs/claude/areas/testing.md`). A new item takes the next number after the highest in any file of this folder. Check the live code before calling anything pending. The waves themselves (the Tests list C1 to C4, wave 1 monitor and report, wave 2 reduced) are `docs/TESTING.md`, not repeated here.

**440. A separate test box** *(the owner's D2, 19 Dec 2026: no copy of live for now; future work)*
- `docs/TESTING.md` section 2.5, D2 (c): a machine of its own where a rehearsal on a copy of live could run. Wave 3 (the rehearsal, section 2) is not being built, and would wait for this and for 441. The box would be designed in full first, under the safety review's conditions listed in section 2.5: the API on its own user without sudo (P0) and `JOBS=off` first; a scrub rule for every text-like column, and a line for every future migration that adds one; sealed values, tokens and hashes replaced; the export streamed over SSH with no file on live; a real sandbox, an encrypted volume per run, outgoing traffic only to GitHub, npm and live; its address never in the public repository. Needs the owner's choice of machine and its cost.

**441. No nightly backup of live, and no copy off the machine** *(the owner's D3, 19 Dec 2026, which followed D2; infra when built)*
- There is no backup in the repository (`docs/claude/outstanding/shell.md`, the Backups line); Lightsail snapshots may be on in the AWS console. `docs/TESTING.md` section 2.4: `pg_dump` as `postgres` at about 01:30 London with `--lock-wait-timeout`, ended by a deploy before it migrates (`application_name = 'macaroonie-backup'`); the newest dump kept on live, root-only; a copy off the machine encrypted with `age` to a key whose private half is not on live, kept 7 days in a private bucket, never beside `api/.env`; a restore tried regularly, so a failed restore is seen. The Terms promise deletion from backups within 90 days (shell's Backups line).

**442. The write key's prerequisites** *(dropped from wave 0 by the owner's D4 (b), 19 Dec 2026: the page gets a read-only GitHub key only)*
- Needed only if a key that can start runs is ever wanted (`docs/TESTING.md` section 6): delete `.github/workflows/db-baseline.yml` (it can be started by hand, its free-text input reaches a shell on live, and it marks migrations applied without running them); move the deploy's SSH secrets into a GitHub Environment `production` limited to `main` (D5's default), since today a workflow on any branch can read them; and give `ci.yml` and every new workflow `permissions: contents: read`. Each is a shared file named in the pull request title.

**443. `api/scripts/migrate.js` has no `lock_timeout`** *(dropped from wave 0, 19 Dec 2026; wanted whatever happens to wave 3; core's file)*
- A migration's `ALTER TABLE` queues behind a long read's locks, and every query on that table then queues behind it, so one slow request during a deploy can stall the whole API (`docs/TESTING.md` section 2.3, "Deploys win"). `migrate.js` gets a `lock_timeout` with retries, so the migration gives way and tries again rather than block every request. `migrate.js` is core's (`docs/claude/areas/core.md`), named in the pull request title.

**456. The Tests tab shows By suite only** *(C1, 19 Dec 2026; the rest of `docs/TESTING.md` Part 2, section 2 and C9)*
- Not built: the By area view (areas down the side, suites across), By pipeline (each workflow's jobs and steps with their trigger and Run workflow link), ~~and Manual checks (C3)~~ (done 20 Dec 2026: the Manual checks tab, C3), and the last result filter chip and Add to backlog (outstanding 470). Results per test are built (C2). The page's filters are area, runs, needs and wipes.

**457. A test file with no tests would not show on the page** *(C1, 19 Dec 2026)*
- `test_cases` holds rows, not files, so a file in a suite whose tests cannot be read (none today: every listed file has at least one) passes `catalogue.mjs check` and is counted in no suite's files. If one appears, list it as a file row of its own, or make `check` name it.

**458. Rows found by text break when the text is renamed** *(C1, 19 Dec 2026)*
- Workflow steps, the office's test tool actions and the device trials are found by a `match` text in their file (`scripts/testing/suites.json`). Renaming one fails CI's `areas` job, quoting the text it looked for, until the registry follows (wanted: the check names the line). Listing an older commit reads that commit's own registry; a commit from before the registry is listed with today's through `--registry scripts/testing/suites.json`, and then a step renamed since (the deploy's "restart api" at e8e2b82) shows as not listed there. Marking the office's actions with their own `data-testid` would make the matches steadier.

**459. Tests made in a loop have no names of their own yet** *(C1, 19 Dec 2026; C2)*
- 7 calls in loops make 93 tests at the C1 commit. The lister reads each array's length (a literal, a `const` declared in the file, a spread, a numeric range, and a `.map()` over one of those) for `for`, `for await`, `.forEach()` and `.map()` loops, nested loops multiplying, and shows the call as one line with its template name; the names themselves come from a run's results (C2's reporter): since C2 a loop's failed and skipped tests show by their own names on the file's page, its passed ones only as the file's count (outstanding 468). A loop over an array the lister cannot read counts 1 and says "how many is read from a run" (none today).

**460. CI, the deploy and the two phone app builds have no Run workflow button** *(wave 1, 19 Dec 2026)*
- The Testing page starts nothing (D4 (b)); its links open each workflow's page on GitHub, where Run workflow shows only for a workflow with `workflow_dispatch`. Today that is the simulator, the hub and Remote on Windows (and `db-baseline.yml`, outstanding 442). `ci.yml`, `android-app.yml` and `office-app.yml` run on their pushes and pull requests only, so a run by hand is a re-run of an old one. Adding `workflow_dispatch` to them is a shared file each, named in the pull request title; never to `deploy.yml` without D5.

**461. A deploy shows which step failed, not which part** *(wave 1, 19 Dec 2026)*
- The deploy's work on the server is one SSH step, so its run shows "Failed at <the SSH step>" and the log's tail; the parts inside it (migrations, builds, the reload) are not read out. A `TESTPLAT-RESULT` line from the deploy, or the part headers its script prints, read by a `deploy` kind in `api/src/testing/resultLine.js`, would name the part.

**462. Mail goes to every platform admin, with no choice** *(wave 1, 19 Dec 2026)*
- Each notice (a tool failing or passing again, a deploy, a stuck run, the key's expiry, a switched-off workflow) is mailed to every active row of `platform_admins` with an email. There is no per-person setting and no quiet hours; the Settings tab lists who gets it. Mail with no SMTP set up is logged and dropped, never retried.

**463. Wave 1 has been tried only against the stand-in, never the real GitHub** *(wave 1, 19 Dec 2026)*
- The client, the key check, paging, ETags, the rate limit and the log redirect were tested against `scripts/testing/github-standin.mjs`, built from GitHub's documentation; no request went to api.github.com. The first real key may show differences (the expiry header's format on a fine-grained key, a secondary rate limit's words, the log storage host). After saving the first key, watch the Settings tab's last-read line and the server log for "test runs poll failed".

**464. A job's log is read from GitHub each time it is opened** *(wave 1, 19 Dec 2026)*
- `runLog()` asks GitHub for the last 5 MB and shows the last 256 KB; nothing is stored or cached, so opening the same log twice reads it twice (one request against the 5,000 an hour). Only the result line is kept. GitHub keeps logs 90 days by default, so an older run's log answers "gone" while its row stays 13 months.

**465. The two phone app builds' tests report no results per test** *(C2, 19 Dec 2026)*
- `office-app.yml` and `android-app.yml` run `npm test`, which puts any flag after the file list, where Node ignores reporter flags silently (`docs/TESTING.md` appendix B). Their steps would call `node --test` directly with the reporter stacked and `tests-result.mjs` after, as CI's steps do, and the tools `office-app` and `android-app` would get `result: 'tests'` in `api/src/testing/tools.js`. Each workflow is a shared file named in the pull request title.

**466. The reporter's full lines are not kept** *(C2, 19 Dec 2026)*
- The design keeps each step's JSON lines 14 days as a GitHub artifact (`actions/upload-artifact@v4`, `docs/TESTING.md` C4); C2 does not upload them, so only the result line (100 failures, 50 skips, under 64 KB) is read. Passing tests' names and times are therefore not kept, and a step with more than 100 failures shows the first 100 with "and N more". Adding the upload is one step per test step, `if: always()`, with no new permission.

**467. A file that reports nothing is not named** *(C2, 19 Dec 2026)*
- `tests-result.mjs` knows a file from its reporter lines. `--test-force-exit` can drop a file's events (appendix B), and a file whose every event is lost is in no step's line: its tests keep the result of the last run on main that reported them, or show No result, and the run's page does not list it under Results incomplete. Comparing the step's files with the shard's list (Node's own order) would name it. The follow-up the design names, closing each API file's handles in `after()` so the flag can go, removes the cause.

**468. Tests made in a loop share one row** *(C2, 19 Dec 2026)*
- A loop is one listed row; its failed or skipped tests match no listed name and show by their own names under "Tests made in a loop, from the last run on main". The loop row's own result is Failed when any unlisted failure is in the file, so a file with two loops shows both failed when one did, and a loop's passing tests are never named (only failures and skips are rows, T3). Joining a result to its loop by the call's line would tell loops apart: since the review round each failure and skip row carries it (`test_failures.decl_line`), so this is a matter of reading it.

**469. Not yet proven on real runs** *(C2, 19 Dec 2026)*
- Every step's command was run here exactly as written (with a deliberately failing scratch test), and the job read stand-in logs built from the real files, but no CI run has printed the lines on GitHub yet, and the PowerShell lines in both `install-test.ps1` files could not be run (no PowerShell here). The design's 20 to 30 minutes of proving on real runs, one with a failing test, remain: after the merge, check the first CI run on main and a Windows run on the Runs tab, and a pull request with a failing test.

**470. The Tests tab's results stop at the last run** *(C2, 19 Dec 2026; C9 of the design)*
- Not built: a filter chip by last result, and Add to backlog on a failing test. C4 (20 Dec 2026) built the 30-result strip, the passes and fails in 30 days per test, the last pass, and the flaky tests in the weekly mail. Each test's result is worked out when the page asks (`lastTestResults()`), not stored on `test_cases` as the design's C7 had it, so it is never stale but is read per file; a list of every failing test across files would want the stored columns or an index on `test_failures (status, created_at)`.

**471. A fine-grained key given more than it needs is accepted** *(wave 1, 20 Dec 2026)*
- `checkGithubKey()` refuses a classic key with a scope that can write (`x-oauth-scopes`), but a fine-grained key sends no scopes and GitHub has no call that lists a fine-grained key's own permissions, so a key given Contents or Actions write as well as Actions: Read-only is saved. The client only ever reads, and Help's steps say to leave every other permission at No access. A check would have to try a write and see it refused, which the read-only design rules out.

**472. The fake clock has run here only as its steps, never on GitHub** *(wave 2, 20 Dec 2026; done 20 Dec 2026, its first run on GitHub)*
- `fake-clock.yml` could not be run here: its YAML parses, the self-test passed (9 of 9), and one moment (03:30) ran on three API test files with the step's own commands, its line read back as kind `clock`. The matrix of 20 jobs (five moments since the review), libfaketime from apt on GitHub's runner, a whole API suite in four parts under each moment within 45 minutes, and the first nightly run are unproven. After the merge, start it once with Run workflow on main and read its run on the Runs tab; a moment that fails every night is a real clock fault for its area, not the tool's.
- Done: started by hand on main (10d586e) after #654 merged, all 20 jobs ran under libfaketime on GitHub's runner within the time and each printed its result line. 13 jobs passed; 7 failed on 16 tests, all of them the tests' own clock faults, none in the product: the stand-in GitHub key's fixed expiry (30 Jun 2027, so the key-expiry mail fired in testing-runs at the June moment; the stand-in's key now expires 90 days from the clock, in C3's pull request), and forecast, cash, loyalty, kiosk, kitchen and stock tests that read the UTC day, an inexact holiday count or a UTC hour for a venue time (their own pull request, after C3).

**473. The October clock change is not a moment** *(wave 2, 20 Dec 2026)*
- The five moments are just after midnight UTC on 1 January, 03:30 before the trading day, Monday 00:05, just after the UK clocks go forward in March, and 23:30 UTC on a summer Sunday (00:30 on Monday in London, so the UTC day and London's differ; added in the review, `bst-evening`). When the clocks go back in October the UK hour from 01:00 happens twice (00:00 to 01:00 UTC in summer time, then 01:00 to 02:00 UTC); a moment in the second pass (such as `2027-10-31 01:05:00` UTC) would need a sixth row in `fake-clock.yml`'s matrix, the stand-in's `CLOCK_MOMENTS` and the registry's `fake-clock-nightly` suite (the tools test checks the three agree), and 4 more jobs a night.

**474. A Monday mail that is missed is not sent later** *(wave 2, 20 Dec 2026)*
- The weekly mail is due from 07:00 to the end of Monday, UK time. If the API or its jobs are down all that time, or the process that claimed the week stops before mailing, the week's mail is never sent: the claim is taken before the mail so it is never sent twice (`test_github.weekly_error` keeps a failure's words). There is no resend, and no setting for who gets it or when (outstanding 462 applies).

**475. CI's part times are GitHub's job times, unproven against a busy queue** *(wave 2, 20 Dec 2026)*
- A part's median is from each CI job's `started_at` to its `completed_at`. GitHub gives a queued job a `started_at` (the area notes), so if that time is not moved on when a runner takes the job, a part's figure includes its wait for a runner. The stand-in's jobs have no wait. After the merge, compare a real CI run's job times on GitHub with the Trends tab's; if they include the wait, read the first step's `started_at` instead.

**476. Tests last night shows the night before last when last night's did not start** *(wave 2, 20 Dec 2026)*
- The card shows each nightly tool's latest scheduled run in the last 30 hours (`LAST_NIGHT_HOURS`), because GitHub starts scheduled runs late on busy nights. Before about 08:00, a night with no run can therefore show the night before's run (its date and how long ago are on the line). Separately, the Trends tab counts the pull request runs of `fake-clock.yml` (only its self-test, with no result line) in the Fake clock tool's runs and pass rate, though never in its On main figures.

**477. A flip on main reads no diff** *(C4, 20 Dec 2026)*
- `flakyTests()`'s second rule calls a test flaky when it failed in a run on main and passed in the next run on main that reported its file, at another commit whose file holds as many tests (`test_file_results.listed`). Nothing reads what the commits changed (GitHub is never asked), so a fix to the test's own body, or to the code it tests, that adds or takes out no test in the file looks the same. Trends names both runs of the latest pair so a person can tell. Telling them apart needs the files the commits changed: the server's checkout has the history (`git diff --name-only <a> <b>` on the deployed repository, as the lister reads commits), so the rule could require the test's file and the area's code unchanged; until then a fix shows as one flip.

**478. "Same commit" for a pull request means the same head** *(C4, 20 Dec 2026)*
- The first rule matches runs by `test_runs.sha`, GitHub's head sha. A pull request's run tests the head merged with the base as it was then, so two runs of one head can test different code when main moved between them, and a test that failed on the first because of main and passed on the second counts as flaky. Re-runs (attempts) of one run test the same merge and are exact. Telling them apart would need the merge commit's sha, which the run's API record does not give.

**479. A test's history stops at 30 days** *(C4, 20 Dec 2026)*
- The strip, the last pass and failure, the flaky tests and the counts all read the results per test, kept `KEEP_DAYS` (30). A test that has passed for longer shows "Not in the last 30 days" for its last failure; Trends' Last 90 days counts flaky tests over the last 30 only (the card says so). Longer would mean keeping `test_file_results` longer (small: a row per run and file) and `test_failures` (larger, with errors), or a daily roll-up per test.

**480. A fake-clock moment names only its first 20 failing tests** *(C4, 20 Dec 2026)*
- The clock result keeps up to 20 failures per moment (`failures_total` counts the rest). A test past the 20 is shown "Not known" at that moment on its view (`momentKnown()`), never passed, and is missing from Trends' Tests that fail at a risky hour (the card says a moment names its first 20). A night when a moment breaks widely therefore under-counts that list; the run's page has the totals. Raising the cap means a longer result line (each moment's line is kept under 64 KB).

**481. "Not in the file yet" goes by when the list first saw a test** *(C4, 20 Dec 2026)*
- A run is `not_listed` for a test when it was made before `test_cases.first_seen` at another commit than `first_commit`. The list is made when the server deploys, so a test added in a push that the server never listed on its own (two quick merges, only the later deployed) shows the earlier run as not in the file yet though it ran there, and runs made before the list existed at all are not told apart. On the server the list (C1) came before the results (C2), so no run is older than every `first_seen`. Reading the lister's count at each run (`listed`) against the test's first commit would be exact.

**482. The strip and flaky tests are worked out on each read** *(C4, 20 Dec 2026)*
- `lastTestResults()` reads every run of the file on main in 30 days with its rows each time the file's page opens, and `flakyTests()` every run in the window of each file with a failing test each time Trends opens (and once for the weekly mail). With CI on every push that is a few hundred runs per file, fast with the indexes on `(file, created_at)`; a page of every flaky or failing test across files, or a much longer history, would want the results stored per test (the design's C7 columns on `test_cases`) or a daily roll-up.

**483. A test's own view has no page of its own** *(C4, 20 Dec 2026)*
- The view opens in the test's row on its file's page (`?test=` with its name, `?line=` for a check), so a link from Trends, the weekly mail or a search lands on the file with the test open. A test whose name is not listed at the deployed commit (gone, or made in a loop) has no row to open: a gone test shows in the file's gone list for 30 days without a strip, and see 484.

**484. Tests made in a loop have no strip of their own** *(C4, 20 Dec 2026; with 468)*
- A loop is one listed row with the loop's strip (failed when any of its tests failed). Trends' flaky list names a loop-made test by its run name and links its file with `?test=<name>`, which marks it only while it is in the last run's loop results (a failed or skipped one); once it passes, the link opens the file with nothing marked. Joining a loop's rows by `decl_line` (468) would give each loop-made test its own strip.

**485. The address of a test's view is built in two places** *(C4, 20 Dec 2026)*
- ~~`testLink()` in `admin/src/components/testing/words.js` (the pages) and `testLink()` in `api/src/services/testingWeekly.js` (the weekly mail's links) both write `/testing/tests/<suite>/<file>?test=` (or `?line=` for a check). They must change together. One copy in `shared/` (claimed by the testing area, public to both) would end it.~~ — done 20 Dec 2026 (review): `shared/testing/links.js` is the one copy; the pages' `words.js` re-exports it (its `testLink()` adds the filters to keep) and the weekly mail imports it.

**486. A repeated name's flaky link opens the first of them** *(C4, 20 Dec 2026)*
- A file with two tests of one name lists the second as "X (2)"; a run's row for either is named "X" and matched by its line. Trends' flaky list keys a test by its row's name, so both are one "X" there (their counts added), and the link (`?test=X`) opens the first. Keying the flaky tests by name and `decl_line`, and linking with `?line=`, would split them.

**487. Trends' risky-hour list leaves out a moment's file failures** *(C4 review, 20 Dec 2026)*
- `clockTests()` counts the named failing tests of each moment on main (kind `test`) and skips the failures of kind `file` (a file that failed on loading, or failed outside its tests, at that moment). Such a file is named on its own file page (`ClockFile`, "On the fake clock") and in the run's moment line ("had N files failing outside their tests"), but not in Trends' Tests that fail at a risky hour. A line per file there, or a separate card, would show them.

**488. A clock result read before the review shows every pass as not known** *(C4 review, 20 Dec 2026)*
- Since the review a moment keeps its skipped tests and the files that did not simply pass (`skips`, `files`, at most 50 each), and `momentKnown()` requires `files`. A fake-clock run read before that (none on the server yet: the tool has not run on GitHub, 472) has no `files`, so a test's view shows its passes at those moments as Not known until the next night's run is read. A moment with more than 50 files that did not simply pass is not known for the same reason.

**489. Agent sessions cannot record a manual run yet** *(the owner's T6 (a), 19 Dec 2026: later; C3, 20 Dec 2026)*
- T6 (a) has platform admins record runs on the page, and agent sessions later "through a marked block in a pull request's text, once browser checks are recorded often". Not built: a block in a pull request's body (the check's id, the result, what was tested, the screenshots' links) read when the test-runs job sees the pull request merged, written as a run by the session's person. It would need the merged pull request's body, which the read-only key can read, and a rule for whose name the run carries. Until then an agent's browser check is recorded by a platform admin, with its screenshots.

**490. One save carries at most 30 MB through nginx** *(C3, 20 Dec 2026; infra's files)*
- nginx takes `client_max_body_size 30M` on `/api/` (`setup.sh`, `scripts/nginx-office-ops.sh`, `scripts/nginx-custom-domain.sh`), so a run's ten files of 10 MB cannot go in one save. The panel keeps a save's files under 29 MB (`SEND_LIMIT` in `manualWords.js`), words nginx's own 413, and the rest are added with Correct. A location of its own for `/api/platform/testing/manual/` with a larger limit, as `scripts/ensure-nginx-media-upload.sh` gives the media library (160M, request buffering off), would let one save carry them all. Infra's files, named in that pull request's title.

**491. A phone's HEIC photo is refused** *(C3, 20 Dec 2026)*
- Evidence is PNG, JPG, GIF, WebP, PDF, JSON or plain text, each read by its content. An iPhone's camera saves HEIC by default; the panel says to save it as a JPG first, and Take a photo on most browsers hands over a JPG already. Accepting HEIC would mean reading its `ftyp` box and showing it (no browser but Safari draws it), or turning it into a JPG on the server (`sharp` with a HEIF build), never serving it as it came.

**492. The Office and Player app checks have no steps yet** *(C3, 20 Dec 2026; the design's "steps still to be written")*
- `office-app-phone` and `player-app-phone` in `scripts/testing/suites.json` are `to-write`: what each proves and the evidence it needs are written, and they are counted on `office-app/**` and `android-app/**`. Their steps (install the build from the Android app's workflow artifact, sign in, the pages to open, what to look for) are to be written by someone who has run them on a real phone, and the status set to `ready`.

**493. The two till and hub trials stay parked though hub first is built** *(C3, 20 Dec 2026; a question for the owner)*
- `hub-offline-trial` (POS.md Trial 2) and `terminal-sync-trial` (Trial 3) are `parked`, as `docs/POS.md` has them, but hub first trading (migration 218) has shipped since. Whether either should be `ready` now, and whether their steps still describe the system as built, is the owner's call; the registry entry changes by pull request.

**494. "Ordering on 8 real devices" reads as ORDERING_APP.md section 8** *(C3, 20 Dec 2026; a question for the owner)*
- `docs/TESTING.md` C6 lists "ordering on 8 real devices before launch". `docs/ORDERING_APP.md` section 8 names two phones (an iPhone and an Android phone), so the check `ordering-devices` has those two, `not-built` until the ordering app is. If eight devices were meant, its steps grow.

**495. Changes since a run are "at least" on a shallow checkout** *(C3, 20 Dec 2026)*
- The count reads the server checkout's own history. When the checkout is shallow (`git rev-parse --is-shallow-repository`), commits before its cut are not there: a run whose commit is past the cut is counted from its date, and a count whose walk reaches the cut says "At least N" (or "No changes found ... (the history is cut short)"); the commits the clone is cut at are left out, since git shows each as the whole tree. A run on a commit the clone has is exact (C3 review). If the deploy keeps the server's checkout shallow, a deeper fetch (or `--unshallow` once) gives exact counts for older runs too; the server's state was not looked at from here.

**774. The nightly fake clock run has failed on main since 23 Dec** *(noted 24 Dec 2026, from the runs' logs; not reproduced here)*
- **One part in four reaches its 45 minute limit at every moment** (part 1 on 23 Dec, part 2 on 24 Dec: the parts move as test files are added), where it took about 10 to 13 minutes on 22 Dec. The likely cause is one test file, merged between 32f9ed27 and 5d5e745c, that never ends under a faked clock. The log is printed only after the run, so a cancelled job names no file: printing it as it goes, or a limit per file in `fake-clock-sweep.sh`, would.
- **"the report: Recipe costs on past days, at each end of the period"** (`api/test/recipe-history.test.mjs`) fails at summer 23:30 (today: 0.3 against 0.48). It looks like the test, not the report: its `day()` is UTC's day, and at 23:30 UTC in June London is already on the next one. On 23 Dec part 4 failed at the same moment; its log wasn't read.
