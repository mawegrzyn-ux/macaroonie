#!/usr/bin/env bash
# Run a share of the API test files (scripts/testing/parts.mjs, as CI splits them;
# tenant-sweep left out, as CI runs it on its own) with the clock moved to a
# given moment for node and for a Postgres cluster of the run's own.
#
#   .claude/skills/macaroonie-ci-lessons/scripts/fake-clock-sweep.sh <name> '<YYYY-MM-DD HH:MM:SS>' <part>/<parts>
#
# The spec reporter's output is kept in ${TMPDIR:-/tmp}/fakeclock-<name>.log. Everything
# else (the cluster, the names, FAKE_CLOCK_REPO, what it needs) is fake-clock-run.sh's.
# A whole shard takes tens of minutes on a loaded machine: run one at a time.
set -euo pipefail
[ $# -eq 3 ] || { sed -n '6p' "$0" >&2; exit 2; }
exec "$(cd "$(dirname "$0")" && pwd)/fake-clock-run.sh" "$1" "$2" --shard "$3"
