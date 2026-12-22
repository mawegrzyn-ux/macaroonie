# Handoff

What the last session left for the next one. Every session reads it first (CLAUDE.md, SOS
checklist), and it is rewritten after each merged wave (`.claude/skills/macaroonie-pr-merge/SKILL.md`,
After the merge, step 7). It is committed and reaches `main` in a small pull request of its own:
a session in a new cloud container starts from a fresh clone and sees only what is on `main`.
Each section is replaced, not added to; git keeps the earlier ones. Check a claim here against the
code before acting on it, as with a compacted summary. Names and where things live only, never a
credential or secret value.

Last written: 22 Dec 2026 at about 20:50Z, after the CI rules check and the schedule exception
delete (#663, 575948a, no migration) were merged. That followed #664 (Pepper in the page builder
and brand fonts, migration 377) and its handoff #665. #663 had one review round with skeptics and
one fix round. Its first CI run had one failure by chance in a voucher test (see In flight); the
rerun was green. Main was then merged in, and all 10 checks were green. The next session starts
from this file: ask the owner what to work on (SOS step 4); nothing below is to be started without them.

## Standing instructions

The owner's instructions that hold beyond one task: how work is merged, what comes next and in
what order, what is not to be touched.

- **Merging.** When the owner says "merge when green" for a piece of work, Claude opens the pull
  request from the session's branch, waits on CI without polling, and merges on the checked head
  (`macaroonie-pr-merge`). One pull request at a time. Without that go-ahead, hand off as the EOS
  protocol says: the owner commits in GitHub Desktop.
- **Keep testing consolidated**: a group of related steps is built back to back and tested once as
  a group (`macaroonie-feature-step`).
- **No fix spirals, no scope growth.** CLAUDE.md rule 32: one fix round the aim, two the limit,
  then stop and ask the owner. One review round for a step; do what was
  asked and record the rest in `docs/claude/outstanding/`, not in the build. Ask before widening.
- **Never** try the live server, macaroonie.com or onethai.com from a session, call the real
  model from a test or check, or let an agent call GitHub's API (the lead uses `gh api` REST).
- **The test platform's decisions** are under Decisions at the top of `docs/TESTING.md`: D1 the test suites, D2
  no copy of live (a separate test box later; wave 3 is out), D3 none, D4 a read-only GitHub key
  only (no route on the Testing page starts a run).
- **How the owner runs sessions**: a high effort level (max, lately xhigh), ultracode on for
  substantive work, and a fresh session per merged wave from this file. The owner sets the effort
  level and turns ultracode on; a session does not assume them.
- **Deny rules** (`.claude/settings.json`, since #657) block git stash, a forced or mirror push, an
  amending commit, running `deploy.sh` and reading the real `.env` files, in every permission mode.
  A denied call is the rule working: do the rest and tell the owner, never route around it.
- **The guard hook** (`.claude/hooks/guard.mjs`, since #659) refuses bad migration names, numbers
  and edits, added BOM or no-break spaces, model ids in commit or PR text, and `rm` with a
  variable. A refusal is the rule working; a false positive is fixed in the hook and its test
  (`scripts/testing/test/guard-hook.test.mjs`), never routed around. Three were found and fixed
  while building it; more may turn up.
- **The Rules check** (CI, since #663; `scripts/check-rules.mjs`) runs the guard hook's rules on
  every pull request and every push to main, so commits made outside a session are checked too.
  CI now has 10 checks (`wait-ci.sh` defaults to 10). Run `node scripts/check-rules.mjs origin/main`
  after the last commit, before a push. On main its advice is to leave what the deploy ran.
- **The admin's main bundle** is 6,190,964 bytes after #663 (most of the growth came from #664),
  about 100 KB under the 6 MiB precache limit. Load the next big page lazily (rule 24).
- **The owner works in cloud sessions.** They cannot commit from this container in GitHub
  Desktop: when work is done, ask whether to push a branch or open a pull request.
- **One piece of work may span areas when the owner asks for it whole** (#664: the fonts in every
  designer, 11 areas by the area map). The pull request's title names the areas and the shared
  files (rule 30); otherwise a change another area needs still goes first on its own.

## Held and why

Work built or planned but held back, and what releases it.

- **Pepper changing pages from the chat**: the owner's answer was "later"; the chat only points to
  the page builder with a link (`docs/claude/outstanding/website.md` item 497).
- **A review of #664's fix round 2**: not run, as two fix rounds is the limit (rule 32); round 2 was
  checked by the tests and the browser. A review, and any fix it calls for, on the owner's say-so.
- **The sequencer queue** (`docs/claude/outstanding/sim.md` item 281, device events waiting past
  500 ms at 50 venues): held until the owner says start.
- **The Cognito switch** (`docs/claude/outstanding/core.md` item 195 and the plan): the owner holds
  the decision while the Auth0 sign-in fixes run.
- **The rest of the Claude Code best-practice review** (20 Dec 2026), not approved yet: splitting
  the area files over 120 KB, and browser checks on production-like origins (uploads
  cross-origin). Done so far: the guard hook, the CLAUDE.md trim and the stop rule (#659); the CI
  rules job and the schedule's `confirm()` (#663).

## Questions waiting

Questions put to the owner with no answer yet, and the work that stops until they answer.

- **Connectors in coding sessions**: Atomic, Render, Microsoft 365, Gmail, Calendar and the staff
  connector had no calls in 9 days, and each sends about 260 tool names to every session and agent.
  Turn them off for coding sessions? The owner's call.
- **The read-only GitHub key for the Testing page** (D4): the owner makes it and saves it on the
  Testing page; until then no run is recorded from GitHub.
- **The test platform** (`docs/claude/outstanding/testing.md`): the items marked as questions for the
  owner, among them 473 (an October clock-change moment), 474 (a missed Monday mail), 493 (the parked
  till and hub trials) and 494 ("ordering on 8 real devices").
- **Vouchers**: the owner questions in `docs/claude/outstanding/vouchers.md` (item 455, one rule
  for spending vouchers while they are switched off), and the Connect webhook's dispute events to
  switch on at Stripe (until then Today's dispute card shows only vouchers already put on hold for
  one). P1 and P2 left item 496: the issue and extend forms aren't built (plain forms can't carry
  them); say whether to build a form type that can.
- **Merging from a session**: the session's permission check held the merge call on #661 until the
  owner granted that one command (about 38 minutes); #664's merge call went through at once (auto
  mode). If merges should always go through, the owner's call is how (an allow rule for the merge
  call).
- **Brand fonts** (`docs/claude/outstanding/website.md` item 498): fonts on S3 storage would need
  the bucket's CORS (local storage today serves them on every host); say if a "used by" list beside
  each font, or a check of the whole font file, is wanted.
- **Found by #663, not built** (say whether to fix):
  - bookings item 499: a schedule exception's card shows its dates as "01T00:00:00.000Z/03/2027",
    and has since March 2026, because the routes return the date columns as timestamps (rule 9);
  - bookings item 501: `Schedule.jsx` uses TanStack v4's `invalidateQueries([...])`, which
    refreshes every query after a save;
  - core item 500: what the Rules check doesn't do.
- **Server and settings the owner holds**: rotating the Redis password (`setup.sh`, see
  `docs/claude/outstanding/shell.md`, the server), `SUMUP_AFFILIATE_APP_ID` and `SUMUP_AFFILIATE_KEY`
  (`till.md`), and bookings item 438 (the widget's one-shot `/book` and the schedule).

## In flight

Branches, worktrees, pull requests and background runs still open when the session ended.
"Nothing in flight" once the wave is merged.

- **The voucher code check fix**, in its own session (session_01N2DW319TLTwMoMyTR2Rk9S, "Voucher
  code check fix").
  - Where it is: pull request #666 from branch `claude/voucher-code-check`, opened by that session
    and open when this file was written. It and this file's pull request both add to
    `docs/claude/estimates.md`, so whichever merges second merges main in first.
  - The fault: `looksLikeCode()` (`shared/vouchers.js`) tests a whole reason as one code. So Pepper
    refuses ordinary reasons with a number in them ("Extended by 30 days"), and lets through a code
    with no digit, about 1 code in 400.
  - Why it matters now: that made `api/test/vouchers-reports.test.mjs:290` fail by chance on #663's
    first run. Until the fix merges, a failure there is that chance, not the pull request: read the
    log, then rerun once.
  - The fix: `codeInText()`, with its outstanding item 502.

Nothing else is in flight once this file's pull request is merged: no other pull request or
background run. The estimate rows are complete to the CI rules check and the schedule exception
delete (#663); this file's own pull request has no row. The session branch `ccr-8a02ce1e-6lipav`
holds only merged work.
