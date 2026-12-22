#!/usr/bin/env bash
# Wait for every CI check on a commit (local use, with an authenticated gh).
#   .claude/skills/macaroonie-pr-merge/scripts/wait-ci.sh <sha> [expected checks, default 10] [owner/repo]
# 10 is ci.yml's own; a PR that touches hub/, android-app/ or office-app/ runs more
# (macaroonie-pr-merge, step 3): pass that total.
# Exits 0 when all are green, 1 on the first failure, 2 after about 45 minutes,
# 3 when gh itself fails (not signed in, wrong repo).
sha="${1:?usage: wait-ci.sh <sha> [checks] [owner/repo]}"
want="${2:-10}"
repo="${3:-$(git remote get-url origin | sed -E 's#.*github.com[:/]##; s#\.git$##')}"
for i in $(seq 1 90); do
  out=$(gh api "repos/$repo/commits/$sha/check-runs" --jq '.check_runs[] | "\(.name)\t\(.status)\t\(.conclusion)"') \
    || { echo "gh api failed for repos/$repo (signed in? the right repo?)" >&2; exit 3; }
  n=$(printf '%s\n' "$out" | grep -c .)
  pending=$(printf '%s\n' "$out" | grep -c -v $'\tcompleted\t')
  if printf '%s\n' "$out" | grep -qE $'\t(failure|cancelled|timed_out|action_required)$'; then
    echo FAILED; printf '%s\n' "$out"; exit 1
  fi
  if [ "$n" -ge "$want" ] && [ "$pending" -eq 0 ]; then echo GREEN; printf '%s\n' "$out"; exit 0; fi
  sleep 30
done
echo TIMEOUT; printf '%s\n' "$out"; exit 2
