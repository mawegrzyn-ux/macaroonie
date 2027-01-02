# Hot patch: putting a small fix live in minutes

For when something live is broken now and waiting for every check does more harm than the fix could. Agreed
with the owner on 28 Dec 2026, who asked for it to be written up ("yes, write up the emergency procedure"),
with leave to use a branch of its own for one.

| | Checks before it goes live | Release | In all |
|---|---|---|---|
| Normal | every one, 25 to 35 min | 3 min | 30 to 40 min, plus the queue |
| Hot patch | the six quick ones, 2 min, and one test of the fault | 3 min | about 5 min once the fix is ready |

## When

**Yes:** a real venue can't sell, take a payment, print or cook; guests can't book or order; people can't sign
in; records are being lost, doubled or shown to the wrong person.

**No, the normal way:** a practice copy, an office page with another way round it, how something looks, a report
that is late, anything only we have noticed. When unsure, tell the owner what is broken and for whom, and ask.

## Undo or patch

1. **Tell the owner first**, within minutes: what is broken, for whom, and what to do meanwhile.
2. **Can the release be undone?** `git revert -m 1 <the merge>` goes the same way as a patch and is safer than new
   code, but only when the code before it can read what the release's migrations left. On 28 Dec it couldn't:
   migration 430 had already turned every real venue's floor plan into the new format. Never undo a migration in
   a hurry; patch forward.
3. **Otherwise patch**: the smallest change that stops the harm. The proper repair follows the normal way.

## What a hot patch may hold

- Only the broken thing. No tidying, no new package, nothing else that was waiting.
- One test that fails without it and passes with it, run here first, with the tests of the files it touches.
- **Not** payments, sign-in, permissions, tenant separation or deleting data, unless that is what is broken.
- **Not** what every later release depends on (`api/scripts/migrate.js`, `deploy.yml`, `deploy.sh`), unless that is what is
  broken. The practice copy fix of 28 Dec would have been two: the floor plans at once, the runner the normal way.
- A migration only when the fault is in the data. It changes only the broken rows, does no harm run twice, and
  the pull request says how to put them back. The owner takes a snapshot of the server first (Lightsail,
  Snapshots) if records could be lost.

## The steps

1. A branch of its own from what is live, in a worktree, so nothing half done comes along:
   `git fetch origin main`, then `git worktree add <scratchpad>/hot -b hotfix/<slug> origin/main`.
2. The fix and its test. The changelog and notes can follow.
3. Push `hotfix/<slug>` and open a pull request titled `Hot patch: <what>`. Wait for the six quick checks: Scope,
   Rules, Areas, Shared unit tests, Migrate an empty database, The deploy's builds. A red one stops it.
4. **Ask the owner**, in one message: what is broken, the change in a sentence, what hasn't been tested, how it is
   undone. A yes is for that patch alone. No answer: keep it ready, and don't ship it.
5. Merge on the checked head: `gh api -X PUT repos/<owner>/<repo>/pulls/<n>/merge -f merge_method=merge -f sha=<head>`.
   If another release is running, this one follows it by itself. No other merge until step 7 is done.
6. Read the release's log to the end (migrations applied, API healthy), then ask the owner to look at the thing
   that was broken. Tell them it is live.
7. **The full tests go on running on the merged pull request.** Being told of its events stops at the merge, so set
   a check-in for 40 minutes later and keep the branch until then. A red one is fixed or the patch undone at once.
8. The same day, the normal way: the proper repair, the notes, and why the tests let the fault through.

A session whose permission check refuses the push or the merge stops and tells the owner; it doesn't look for
another way round. Running `deploy.sh`, a forced push and changing the live server by hand stay forbidden here too.

## Before real customers

Outstanding infra 797: daily snapshots on. The route was timed on 2 Jan 2027 (#856): about six minutes from the owner's photo
to six green quick checks, and three from the yes to live.
