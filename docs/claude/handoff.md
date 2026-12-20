# Handoff

What the last session left for the next one. Every session reads it first (CLAUDE.md, SOS
checklist), and it is rewritten after each merged wave (`.claude/skills/macaroonie-pr-merge/SKILL.md`,
After the merge, step 7). It is committed and reaches `main` in a small pull request of its own:
a session in a new cloud container starts from a fresh clone and sees only what is on `main`.
Each section is replaced, not added to; git keeps the earlier ones. Check a claim here against the
code before acting on it, as with a compacted summary. Names and where things live only, never a
credential or secret value.

Last written: 20 Dec 2026, after the test platform's C3 (#655), the six areas' clock tests (#656)
and this Claude Code setup were merged.

## Standing instructions

The owner's instructions that hold beyond one task: how work is merged, what comes next and in
what order, what is not to be touched.

- **Merging.** When the owner says "merge when green" for a piece of work, Claude opens the pull
  request from the session's branch, waits on CI without polling, and merges on the checked head
  (`macaroonie-pr-merge`). One pull request at a time. Without that go-ahead, hand off as the EOS
  protocol says: the owner commits in GitHub Desktop.
- **Keep testing consolidated**: a group of related steps is built back to back and tested once as
  a group (`macaroonie-feature-step`).
- **No fix spirals, no scope growth.** One review round and one fix round for a step; do what was
  asked and record the rest in `docs/claude/outstanding/`, not in the build. Ask before widening.
- **Never** try the live server, macaroonie.com or onethai.com from a session, call the real
  model from a test or check, or let an agent call GitHub's API (the lead uses `gh api` REST).
- **The test platform's decisions** are under Decisions at the top of `docs/TESTING.md`: D1 the test suites, D2
  no copy of live (a separate test box later; wave 3 is out), D3 none, D4 a read-only GitHub key
  only (no route on the Testing page starts a run).
- **How the owner runs sessions**: max effort, ultracode on for substantive work, and now a fresh
  session per merged wave from this file. The owner turns effort and ultracode on; a session does
  not assume them.

## Held and why

Work built or planned but held back, and what releases it.

- **The sequencer queue** (`docs/claude/outstanding/sim.md` item 281, device events waiting past
  500 ms at 50 venues): held until the owner says start.
- **Vouchers P1 and P2** (`docs/VOUCHERS.md`; `docs/claude/outstanding/vouchers.md`): held until
  the owner says start.
- **The Cognito switch** (`docs/claude/outstanding/core.md` item 195 and the plan): the owner holds
  the decision while the Auth0 sign-in fixes run.
- **The rest of the Claude Code best-practice review** (20 Dec 2026), not approved yet: a guard hook
  and a CI rules job (migration naming and edits, a BOM or no-break space in added text, model ids
  in commits, `rm` with a variable; Windows-safe), a CLAUDE.md trim with `/doctor prompt-audit`, a
  stop rule after a second fix round, splitting the area files over 120 KB, and browser checks on
  production-like origins (uploads cross-origin). Also found there: `admin/src/pages/Schedule.jsx`
  calls `confirm()` (design rule 4).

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
- **Vouchers**: the owner questions in `docs/claude/outstanding/vouchers.md`, and the Connect
  webhook's dispute events to switch on at Stripe.
- **Server and settings the owner holds**: rotating the Redis password (`setup.sh`, see
  `docs/claude/outstanding/shell.md`, the server), `SUMUP_AFFILIATE_APP_ID` and `SUMUP_AFFILIATE_KEY`
  (`till.md`), and bookings item 438 (the widget's one-shot `/book` and the schedule).
- **`.claude/settings.local.json` is untracked** (this setup): pulling it removes the owner's local
  copy, so copy it aside first if it holds anything wanted.

## In flight

Branches, worktrees, pull requests and background runs still open when the session ended.
"Nothing in flight" once the wave is merged.

- `fake-clock.yml` run 50596346304, started by hand on `main` (0734fe8) after #656, to confirm all
  20 jobs pass with the clock tests fixed: read its run on the Testing page (Runs) or in Actions.
- The Claude Code setup row in `docs/claude/estimates.md` has no Merge and Total yet: fill them in
  the next pull request (its pull request is the one that brought this file).
- Otherwise nothing in flight: no open worktree, branch or pull request.
