---
name: macaroonie-pr-merge
description: Open a Macaroonie pull request, see CI through to green, merge it and reset the branch afterwards - title rules for shared files, the body layout, waiting on CI without polling, merging on the head it was checked on, and what to record. Use only when the user has asked for a pull request or a merge ("PR and merge", "merge when green"); otherwise hand off with "ready to commit" as CLAUDE.md's EOS protocol says.
---

# Pull request and merge

The user normally commits and pushes themselves, in GitHub Desktop (CLAUDE.md, EOS step 4).
Use this skill only when they asked for a pull request or a merge, and only on the branch the
session was given.

## 1. Before opening

1. Do every check in macaroonie-ci-lessons.
2. Bring the branch up to date: `git fetch origin main`, then `git merge origin/main` (rule 30).
   Run the checks again if the merge brought anything in.
3. Push: `git push -u origin <branch>`, retrying a network error up to 4 times with a wait.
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

Write only what the commits contain. Read `git log -1 --format=%B` and the changelog file
rather than writing from memory.

## 3. Wait for CI

CI is `.github/workflows/ci.yml`. It has 8 checks:
- migrate an empty database and start the API;
- the shared unit tests;
- the area map;
- the API tests in 4 parts, plus the cross-tenant sweep.

A run takes about 12 to 16 minutes.

- **In a cloud session:** subscribe to the pull request's activity. CI results arrive as
  events, so end the turn and let them wake you. Never sleep-poll. For a one-off look, use the
  GitHub tool's check runs for the pull request.
- **Locally, with `gh`:** `scripts/wait-ci.sh <sha>` beside this file waits for every check
  on that commit and exits 0 when all are green, or 1 on the first failure. Run it in the
  background.

**When a check fails:**
1. Read its job log.
2. Reproduce the failure locally (macaroonie-test-db).
3. Fix the cause and push. The new head gets a new CI run.
4. Never skip or quarantine a test, push an empty commit, or close and reopen the PR to start
   CI again.
5. Add the lesson to macaroonie-ci-lessons and the area file.

## 4. Merge

Merge only when every check on the **current head** is green, and only when the user said to
("merge it", "merge when green"). Pass the head the checks ran on (`expectedHeadSha`), so a
push that landed in between is not merged unchecked. Use the merge method, not squash or
rebase: the repo's history keeps the step commits.

## 5. After the merge

1. Move the branch onto the merged `main`: `git fetch origin main`, then
   `git merge --ff-only origin/main` (or `git reset --hard origin/main` when the branch holds
   only merged work). Then push.
2. The deploy runs on push to `main` (`.github/workflows/deploy.yml`) and runs the migrations.
   Never suggest `deploy.sh`.
3. Fill in the step's row in `docs/claude/estimates.md`: the merge time from opening to
   merging, the CI rounds, and the total. It goes in the next pull request.
4. Unsubscribe from the pull request's activity.
5. Remove worktrees and branches that are done: `git worktree remove <path>` and
   `git branch -D <name>`. Check each holds nothing unmerged first:
   `git log origin/main..<name>`.
6. Tell the user: the PR number, merged, what deploys, and anything left for them (a setting,
   a key, a store upload).
