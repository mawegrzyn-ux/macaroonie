#!/usr/bin/env bash
# Wait for every CI check on a commit (local use, with an authenticated gh).
#   .claude/skills/macaroonie-pr-merge/scripts/wait-ci.sh <sha> [owner/repo]
# Green when the commit's CI run (ci.yml) and every other workflow run on it have
# ended and no check failed. It counts no checks: how many there are depends on
# what changed (a change to notes only skips the slow ones, and hub/, android-app/
# and office-app/ add their own).
# Exits 0 when all are green, 1 on the first failure, 2 after about 45 minutes,
# 3 when gh itself fails (not signed in, wrong repo).
sha="${1:?usage: wait-ci.sh <sha> [owner/repo]}"
repo="${2:-$(git remote get-url origin | sed -E 's#.*github.com[:/]##; s#\.git$##')}"
for i in $(seq 1 90); do
  runs=$(gh api "repos/$repo/actions/runs?head_sha=$sha&per_page=100" --jq '.workflow_runs[] | "\(.path)\t\(.status)"') \
    && out=$(gh api "repos/$repo/commits/$sha/check-runs?per_page=100" --jq '.check_runs[] | "\(.name)\t\(.status)\t\(.conclusion)"') \
    || { echo "gh api failed for repos/$repo (signed in? the right repo?)" >&2; exit 3; }
  if printf '%s\n' "$out" | grep -qE $'\t(failure|cancelled|timed_out|action_required)$'; then
    echo FAILED; printf '%s\n' "$out"; exit 1
  fi
  if printf '%s\n' "$runs" | grep -q '/ci\.yml' && ! printf '%s\n' "$runs" | grep -qv $'\tcompleted$'; then
    echo GREEN; printf '%s\n' "$out"; exit 0
  fi
  sleep 30
done
echo TIMEOUT; printf '%s\n' "$out"; exit 2
