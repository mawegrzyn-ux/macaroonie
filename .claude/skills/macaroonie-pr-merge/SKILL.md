---
name: macaroonie-pr-merge
description: Open a Macaroonie pull request, see CI through to green, merge it and reset the branch afterwards - title rules for shared files, the body layout, waiting on CI without polling, merging on the head it was checked on, and what to record. Use only when the user has asked for a pull request or a merge ("PR and merge", "merge when green"); otherwise hand off with "ready to commit" as CLAUDE.md's EOS protocol says.
---

# Pull request and merge

The user normally commits and pushes themselves, in GitHub Desktop (CLAUDE.md, EOS step 4).
Use this skill only when they asked for a pull request or a merge, and only on the branch the
session was given.

## 1. Before opening

1. If the branch changes another area's files, or a shared rule another area owns and needs,
   open that change first as its own small pull request and merge it before this one (rule 30).
2. Do every check in macaroonie-ci-lessons.
3. Bring the branch up to date: `git fetch origin main`, then `git merge origin/main` (rule 30).
   Run the checks again if the merge brought anything in.
4. Push: `git push -u origin <branch>`, retrying a network error up to 4 times with a wait.
   Never force-push someone else's history.

## 2. Open it

**Title:** `<Feature>: <what> (<area>; <shared files>)`. Name every shared file changed (rule
30): files in `shared/` that another area owns, anything in `api/src/config/`,
`api/src/app.js`, `admin/src/main.jsx`, `CLAUDE.md` and `areas.json`. CI's Areas job lists them
in a comment too.

**Body:** use the headings of a PR template if the repo has one. Otherwise:
- **What this changes:** what an operator sees, then the code: routes, tables, shared rules
  and the migration number, or "No migration".
- **Review:** the reviewers' confirmed findings and what was fixed, if a review ran.
- **Tests:** the files run and their counts, the check-areas imports count, the bundle size,
  and the browser check's widths.
- **Notes:** the outstanding items added (`docs/claude/outstanding/<area>.md` and their
  numbers), and anything left for a task of its own.
- End with the attribution lines the session gives for pull requests.

Write only what the commits contain. Read every commit on the branch,
`git log --no-merges origin/main..HEAD --format='%h %s%n%n%b'`, and the changelog file, rather
than writing from memory. Check each claim about a review or a test against its output.

## 3. Wait for CI

CI is `.github/workflows/ci.yml`. It has 11 checks:
- what the change touches, code or only notes (`scripts/testing/what-changed.mjs`; 20 seconds,
  and the slow ones wait for it);
- migrate an empty database and start the API;
- the shared unit tests;
- the area map;
- the repo's rules (`scripts/check-rules.mjs`: migrations, added characters, model ids);
- the API tests in 4 parts, plus the cross-tenant sweep;
- the deploy's builds (the office, the kiosk designer demo, the till apps).

**A change to notes only** (`docs/`, `changes/`, Markdown at the top or in `.claude/`) ends in about
2 minutes: the migrations and the builds show as skipped, and one API job runs the tests that read
the notes. Skipped is green here. Any other file, one line of it, runs everything.

Path-filtered workflows add checks when the PR touches their paths:
- `office-app.yml` for `office-app/**`;
- `android-app.yml` for `android-app/**`;
- `hub-windows.yml`, 2 checks, for `hub/**` or `api/src/services/hubRelease.js`.

Count them in. A merge that touches only `office-app/` or `android-app/` deploys nothing
(`deploy.yml` ignores those paths).

A run takes about 12 to 16 minutes, and 60 to 80 minutes of GitHub's machines: push when a round
is ready, not commit by commit. A push while CI runs stops that run and starts again on the new
head (the old head's checks say cancelled). CI does not run again after the merge (weekly on `main` since 25
Dec 2026), so this run is the change's only one. When `main` has moved in the same area since it
ran, merge `main` in and let CI run again before merging.

- **In a cloud session:** subscribe to the pull request's activity. CI results arrive as
  events, so end the turn and let them wake you. Never sleep-poll. For a one-off look, use the
  GitHub tool's check runs for the pull request.
- **Locally, with `gh`:** `.claude/skills/macaroonie-pr-merge/scripts/wait-ci.sh <sha>`
  waits until every workflow run on that commit has ended, however many checks they have. It exits 0 when all are green, 1 on the first failure, and 3 when `gh` itself
  fails. Run it in the background.

**When a check fails:**
1. Read its job log.
2. Reproduce the failure locally (macaroonie-test-db).
3. Fix the cause and push. The new head gets a new CI run.
4. Never skip or quarantine a test, push an empty commit, or close and reopen the PR to start
   CI again.
5. Add the lesson to macaroonie-ci-lessons and the area file.
6. Stop after the second fix round (CLAUDE.md rule 32; review rounds before the pull request
   count). If CI still fails, push nothing more and do not merge: record what is left in the
   area's outstanding file and tell the owner what failed, what was tried and the options.

## 4. Merge

Merge only when every check on the **current head** is green, and only when the user said to
("merge it", "merge when green"). Pass the head the checks ran on (`expectedHeadSha`), so a
push that landed in between is not merged unchecked. Use the merge method, not squash or
rebase: the repo's history keeps the step commits.

The one exception is a hot patch, when something live is broken now: `docs/HOT_PATCH.md`, with the
owner's yes for that patch.

## 5. After the merge

1. Move the branch onto the merged `main`: `git fetch origin main`, then
   `git merge --ff-only origin/main` (or `git reset --hard origin/main` when the branch holds
   only merged work). Then push.
2. The deploy runs on push to `main` (`.github/workflows/deploy.yml`) and runs the migrations.
   Never suggest `deploy.sh`.
3. Write nothing about the merge in the notes: when the pull request opened and merged, its rounds
   of checks and its size are on GitHub (`docs/claude/estimates/README.md`).
4. Unsubscribe from the pull request's activity.
5. Remove worktrees and branches that are done: `git worktree remove <path>` and
   `git branch -D <name>`. Check each holds nothing unmerged first:
   `git log origin/main..<name>`.
6. Tell the user: the PR number, merged, what deploys, and anything left for them (a setting,
   a key, a store upload).
7. When the wave the owner asked for is merged (every pull request of it, not each one):
   - Update `docs/claude/handoff.md` under its four headings: the owner's standing
     instructions, what is held and why, the questions waiting on them, and what is in flight
     (nothing, once the wave is merged).
   - Commit it on a small branch of its own from the merged `main`, then open, wait on and merge its
     pull request as above; its title names `docs/claude/handoff.md`, a shared file. A session in a new cloud container
     starts from a fresh clone, so it sees the handoff only once it is on `main`. Left
     uncommitted in this checkout, it survives `/clear` here but not a new session.
   - Set the finished tasks to `deleted` with TaskUpdate, so the task list holds only open
     work. Every reminder repeats the whole list.
   - Once the handoff is merged, tell the owner the session can be restarted from it. A fresh
     session per wave keeps the context small and cheaper to re-read: the best-practices
     guide's `/clear` between tasks.
