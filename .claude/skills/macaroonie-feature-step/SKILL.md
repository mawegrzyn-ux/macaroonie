---
name: macaroonie-feature-step
description: Build one Macaroonie feature step end to end, from the area notes to a branch ready to commit or open a pull request (code, migration, tests, fixtures, Help, Docs, notes, changelog, estimate file, checks), or a group of related steps built back to back and tested once as a group (consolidated testing). Use when asked to build, add or change a feature, a backlog item, a phase of a design document in docs/, or a follow-up from docs/claude/outstanding/.
---

# Build one feature step

CLAUDE.md holds the rules; this is the order to do them in, so none is missed. Each step
names the note that has the detail. Don't copy rules here: link to them.

## 1. Before any code

1. Orient (CLAUDE.md, SOS checklist): `git log --oneline -5`, `git status`, `git branch -a`.
   Branch from the latest `main` (`git fetch origin main`) unless the session names a branch.
2. Find the area or areas. Use the table in CLAUDE.md, or look up where files belong with
   `node scripts/check-areas.mjs which <file>...` (it follows the `{area}` templates and the
   globs that a grep of `areas.json` misses). One area per task (rule 29). A change another
   area needs goes first, as its own small pull request (rule 30).
3. Read `docs/claude/areas/<area>.md` in full for every area you will change. Read
   `docs/claude/outstanding/<area>.md` when the task is a follow-up, and the design document in
   `docs/` when there is one (`INVENTORY.md`, `REPORTS.md`, `POS.md`...).
4. Write the estimate before starting, in a file of its own:
   `docs/claude/estimates/YYYY-MM-DD-<area>-<slug>.md`, with `started` from `date -u +%FT%RZ` (the
   lines and the scale are in the README there). The estimate includes writing the step's rule down
   and attacking it (the spec rounds), not only the build. Never add to `docs/claude/estimates.md`.
5. Search before writing a rule. Each figure has one implementation (rule 12): grep `shared/`
   and `docs/claude/areas` for the function, the table and the route.

## 2. While building: what each kind of change needs

| Change | Needs | Notes |
|---|---|---|
| Migration | The next number (the command is below the table), named `NNN_<area>_<slug>.sql`. No `BEGIN`/`COMMIT`. A tenant table enables and forces RLS with the policy. Seeds are idempotent. No pg_cron. | rules 3, 8; `core.md` |
| Route | An `async` guard, `requirePermission(module, level)`. Every id in the URL, query or body checked as the tenant's. `withTenant()`, with the reply sent **after** it returns. A Zod body. Stored secrets sealed. | rules 1-7, 10; `general.md` (reply after the transaction) |
| Admin page | A route in `admin/src/routes/<area>.jsx`, a record in `shared/nav/<area>.js`, a migration that adds the menu link. Its own scroll container. `usePermission()` plus `ReadOnlyNotice`. | rules 20-24; CLAUDE.md Standard Design Rules |
| Shared rule | `shared/<name>.js` with tests in `shared/test/<name>.test.mjs`, claimed in `areas.json`. | rules 12, 31 |
| Pepper tool, report subject or starter, registry, form, job | The area's own file, never a central list. | rule 29; `pepper.md`, `reports.md` |
| Page, Pepper tool, form, or route that changes something | Its line in `shared/pepperGaps/<area>.js`: what a person does there and how far Pepper gets, or a `skipped` entry with why. Then run `test/pepper-gaps-cover.test.mjs`. | rule 28; `pepper.md`; the line's shape is the first comment of `shared/pepperGaps/index.js` |
| New table or id route | A row made through the API in `api/test/support/fixtures/<area>.mjs`, with its id kind in `kinds`. Put back any shared row the fixture changes (the menu draft). A new table also gets its report decision: a subject that reads it, or a line in the `decisions` export of the area's file in `api/src/reports/catalogue/` (`files.js` lists them; `safety.js` covers hs, `staff.js` rota, `online.js` ordering, `kiosks.js` kiosk, `local.js` local-info). Never put it in `decisions.js`. Then run `test/reports-catalogue.test.mjs`. A new report subject also goes in an object's `subjects` in `shared/registry/<area>.js` (or its `notObjects`): run `test/pepper-registry.test.mjs`. | rule 28; `recipes.md` (restore the menu draft); `reports.md` (a table needs a decision); `infra.md` |
| Tests | `api/test/<area>-<thing>.test.mjs`. Anything that reads the clock pins its date or time. | macaroonie-ci-lessons |

The next migration number is one more than the highest on `main` when the branch starts
(rule 8): `git fetch origin main && git ls-tree --name-only origin/main migrations/ | sort | tail -2`.
Keep it even if another branch merges the same number later: the runner tracks names.

Device apps (`pos/`), the player (`screen/`), the hub (`hub/`) and the phone apps have their own
notes in `till.md`, `kitchen.md`, `kiosk.md`, `screens.md`, `hub.md` and `shell.md`.

## 3. Docs, in the same commit (CLAUDE.md, EOS protocol)

- **Help, always:** `admin/src/pages/help/<id>.jsx`, in the operator's words. An `<H3>` is plain
  text.
- **Docs, always:** `admin/src/pages/docs/<id>.jsx`: routes, tables, services and jobs.
- `docs/claude/areas/<area>.md`: key files, and new mistakes to avoid (append only).
- `docs/claude/history/<area>.md`: a few lines on what shipped, the migration and the date.
- `docs/claude/outstanding/<area>.md`: limits and follow-ups. A new item takes the next number
  across every file:
  `grep -ho '^\*\*[0-9]\+\.' docs/claude/outstanding/*.md | tr -dc '0-9\n' | sort -n | tail -1`.
- `changes/YYYY-MM-DD-<area>-<slug>.md` (`changes/README.md`).
- Fill in the rest of the estimate file: `built`, and the model and effort from `get_session`
  (`session_context.model`, `effort_level`). The detail comes from `node scripts/session-timings.mjs
  --log <session.jsonl> --from <ISO> --to <ISO> --commits <a>..<b>`, with `--with-agents` when a
  workflow's agents did the work (it totals the lead, the agents and both).
- Fill in its `spec rounds`, `review rounds` and `findings` when the step closes. Write **Spec
  revised after build** in its notes when a fix round changed the rule itself. Leave the merge time,
  the rounds of checks and the size out: GitHub has them.

## 4. Checks before the commit

Run every check (the test database and the commands are in macaroonie-test-db). For a group of
steps, section 7 says which checks run while building each step and which once for the group:

1. `node scripts/check-areas.mjs` (no unclaimed files) and `node scripts/check-areas.mjs imports`
   (no crossing missing from `areas-baseline.json`).
2. `node --test shared/test/*.test.mjs shared/pos/test/*.test.mjs` and
   `node --test hub/test/*.test.mjs` from the repo root (CI's Shared unit tests check runs both;
   the hub imports `shared/pos/`).
3. The API test files the change touches, one at a time, then `test/tenant-sweep.test.mjs`.
4. `npm run build` in `admin/` (the office's build and the kiosk demo's, as the deploy runs
   them), and check the main bundle is under 6 MiB: `ls -l dist/assets/index-*.js`. Then
   `rm -rf dist dist-demo`.
   - Build in a Bash call that has not sourced the test env, or use
     `env -u NODE_ENV npm run build`. With `NODE_ENV=test`, Vite makes a development bundle of
     about 8 MB, a false over-limit (`infra.md`, "Build the admin ... without the API test env").
   - In a worktree, link `admin/node_modules`; never copy it.
   - Also build `pos/` when a device app changed.
5. A browser check of every screen changed, at 1280 and 1015 px (390 for the phone pages):
   macaroonie-browser-check.
6. The edited files hold no typographic quotes used as delimiters and no invisible characters
   (rule 25):
   `{ git diff --name-only --diff-filter=d "$(git merge-base origin/main HEAD)"; git ls-files --others --exclude-standard; } | sort -u | xargs -r -d '\n' env LC_ALL=C.UTF-8 grep -nP '[\x{2018}\x{2019}\x{201C}\x{201D}\x{FEFF}\x{00A0}]' --`
   It covers the files changed since the branch left `main`, and new files not yet added. It
   needs a UTF-8 locale, or grep refuses the code points.
   A match inside prose is fine; one used as a string delimiter is not.
7. The pre-push list in macaroonie-ci-lessons.

## 5. Review, for a step over about an hour

Have three independent reviewers read the diff:
- **correctness:** logic, edge cases, dates and the trading day;
- **rules:** tenant scope, permissions, one implementation, whole-tree saves;
- **people:** design rules, words, touch (`macaroonie-guest-design` for anything a guest sees: is it the group's brand from the start, and
  readable on two?).

Then put each finding to a skeptic who tries to refute it. Fix the findings that survive, and put
the confirmed and fixed counts in the pull request. For a group of steps, review the group once
(section 7).

## 6. Commit and hand off

- Write the subject as `<Feature>: <what> (<area>; <shared files touched>)`, for example
  `Stock: returns to suppliers (purchasing; shared/stock.js, areas.json)`. End the message with
  the session's attribution lines. Keep the model id out of commit messages, PR text and code.
  The estimate file's `model` line is the one place it goes.
- If the user did not ask for a pull request, hand off as in the EOS protocol: say "ready to
  commit", list the files and suggest a subject line. Print no git commands for them to run.
- If they asked for a PR or a merge, follow macaroonie-pr-merge.

## 7. Several steps as one group (consolidated testing)

The owner asked (6 Dec 2026) for testing to be consolidated across large logical groups where
possible: build related steps back to back, then test and review them once, not a full round
per step. Website S3 parts 2 and 3 were the first group (`docs/claude/estimates.md`, S3.2).

- **What groups.** Steps in one area (rule 29) that build on each other or share screens and
  services: the parts of one plan or design-document phase, or one wave of a feature. Keep out
  a change another area needs first (its own small pull request, rule 30) and anything unrelated.
- **One branch and one estimate file for the group,** standing for each step's file that CLAUDE.md
  asks for, written before the first build: each part's estimate and their sum, as S3.2's row
  gives them.
- **While building each step,** run only the tests of what it adds or changes: its new test
  file and the existing files it edits or that cover the functions it changes, one at a time;
  the admin build when the admin changed; `check-areas`. No whole suite and no browser check yet.
  Each step is committed with its own docs (section 3), except the estimate file's actuals, filled
  in once after the last fix round.
- **Then one pass over the whole group** (its diff from `git merge-base origin/main HEAD`):
  section 4's checks 1 to 7 once, with the whole API suite in place of the touched files, on a
  test database of the run's own (macaroonie-test-db: one shard at a time), and the browser check
  covering every screen the group changed at check 5's widths. A failure that happens the same
  way at the base is not the group's: note it, and if it would fail CI too, fix it first in its
  own small pull request.
- **One review of the group,** beside the pass: section 5 over the whole diff, skeptics included.
  A large group may split it into other lenses (S3.2 used two: data safety and the preview;
  rules, words and people) as long as correctness, rules and people are each covered. Each
  reviewer reproduces what it reports.
- **Fix rounds.** One commit per round, fixing at its cause every test failure and finding that
  holds, with a test where behaviour changes. Then rerun what the fix touches, at the least
  macaroonie-ci-lessons' pre-push list over the fix's files (every API test file in the area, the
  sweep, migrations from empty again if a migration changed), and a browser check of the screens
  it changed. Review the fix commits, not the whole group again; the whole suite runs again in CI
  on the pull request.
- **Stop when only nits are left.** When a round finds no test failure and nothing important,
  fix the nits that are quick and record the rest as outstanding items, rather than start
  another round.
- **Stop after the second fix round** (CLAUDE.md rule 32). Review rounds and CI rounds count
  together. If a test or an important finding still fails after two, do not start a third: record
  what is left in `docs/claude/outstanding/<area>.md`, and tell the owner what failed, what the two
  rounds tried and the options (ship with the item recorded, change the rule, or a third round).
  Only the owner starts a third round.
- **One pull request for the group** (macaroonie-pr-merge). Its body lists what the pass ran and
  the findings fixed in each round.
