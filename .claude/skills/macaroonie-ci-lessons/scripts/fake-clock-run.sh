#!/usr/bin/env bash
# Run API test files with the clock moved to a given moment, for both the test
# process (node) and a Postgres cluster of the run's own (now(), current_date),
# so a test that reads the clock can be seen failing at the hour it fails, at
# any real hour: a Monday before the trading day starts, Sunday night, midnight UTC.
#
#   .claude/skills/macaroonie-ci-lessons/scripts/fake-clock-run.sh <name> '<YYYY-MM-DD HH:MM:SS>' test/<file>.test.mjs [...]
#   .claude/skills/macaroonie-ci-lessons/scripts/fake-clock-run.sh <name> '<moment>' --shard <part>/<parts>
#
# <name>      a-z and 0-9 (up to 20): the run's cluster, database, Redis queue
#             prefix and log. One per run that goes at the same time as another.
# <moment>    UTC. The clock starts there and runs on: node's by libfaketime's +Ns offset,
#             the cluster's by moved-clock.c beside this script (its timers need it).
# files       relative to api/ (api/test/... is accepted too).
# --shard     every API test file but tenant-sweep, split as CI splits them
#             (scripts/testing/parts.mjs), with the spec reporter (fake-clock-sweep.sh).
#
# Environment (optional):
#   FAKE_CLOCK_REPO   the checkout to test (default: the repo this script is in; a
#                     worktree needs api/node_modules linked from the main checkout)
#   FAKE_CLOCK_JSONL  a file for the Testing page's reporter
#                     (scripts/testing/jsonl-reporter.mjs, one JSON line per test with
#                     its file), stacked beside the usual output, which reads as it
#                     did; scripts/testing/tests-result.mjs turns it into the run's
#                     TESTPLAT-RESULT line (.github/workflows/fake-clock.yml)
#   FAKE_CLOCK_LIMIT  the seconds a test, or a whole file, may take before it fails by name
#                     (default 900: the slowest file takes about 3 minutes on GitHub), so one
#                     that hangs doesn't hold the rest up
#
# Needs: root (the cluster runs as the postgres user), Postgres 16's binaries, Redis
# running, libfaketime (apt-get install -y faketime) and a C compiler (gcc). The cluster is in
# /tmp/fakeclock-pg-<name> whatever TMPDIR is (the postgres user must reach it, and a
# session scratchpad is root's alone). A cluster an earlier run of the same name left
# running is stopped first, through its own postmaster.pid; no other run's is touched.
# The port is 5500 + a hash of the name, the next free one when that is taken. The
# cluster and the upload folders are removed when the run ends; the log stays at
# ${TMPDIR:-/tmp}/fakeclock-<name>.log. Exits 1 when a test (or a migration) failed, 2
# when the run could not be set up (a prerequisite missing, the cluster not starting).
# It refuses (exit 2) to run in a deployed checkout (scripts/refuse-deployed.sh).
# After changing this script, run fake-clock-selftest.sh beside it.
#
# The machine's load matters more than the clock for the report tests: run one at a
# time (a report test that times out under load is not a clock failure).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
REPO="${FAKE_CLOCK_REPO:-$here/../../../..}"
REPO="$(cd "$REPO" 2>/dev/null && pwd)" || { echo "no such checkout: ${FAKE_CLOCK_REPO:-}" >&2; exit 2; }
# Never in a deployed checkout, this script's own or the one tested
# (scripts/refuse-deployed.sh, exit 2). A stub checkout (fake-clock-selftest.sh's)
# has no scripts/: the copy in this script's own checkout is used then.
own="$(cd "$here/../../../.." 2>/dev/null && pwd)" || own="$REPO"
for r in "$REPO" "$own"; do
  if [ -f "$r/scripts/refuse-deployed.sh" ]; then . "$r/scripts/refuse-deployed.sh"; break; fi
done
if declare -F refuse_deployed >/dev/null; then
  refuse_deployed "$REPO" "fake-clock-run.sh"
  refuse_deployed "$own" "fake-clock-run.sh"
fi
[ $# -ge 3 ] || { sed -n '7,8p' "$0" >&2; exit 2; }
name="$1"; at="$2"; shift 2
[[ "$name" =~ ^[a-z0-9]{1,20}$ ]] || { echo "bad name (a-z, 0-9, up to 20): $name" >&2; exit 2; }
shard=""
if [ "$1" = "--shard" ]; then
  shard="${2:?--shard needs <part>/<parts>}"
  [[ "$shard" =~ ^[0-9]+/[0-9]+$ ]] || { echo "bad shard: $shard" >&2; exit 2; }
  share=$(node "$own/scripts/testing/parts.mjs" "$shard" "$REPO/api") || exit 2
  mapfile -t files <<<"$share"
else
  files=("${@#api/}")
fi
[ "$(id -u)" = 0 ] || { echo "run as root: the cluster is started as the postgres user" >&2; exit 2; }
[ -d "$REPO/api/node_modules" ] || { echo "no $REPO/api/node_modules: link it from the main checkout" >&2; exit 2; }
# `|| true` in each: under pipefail a glob that matches nothing fails the assignment, and
# set -e would end the script before the message under it.
PGBIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
[ -n "$PGBIN" ] || { echo "no Postgres binaries under /usr/lib/postgresql" >&2; exit 2; }
LIB=$(ls /usr/lib/*/faketime/libfaketime.so.1 2>/dev/null | head -1 || true)
[ -n "$LIB" ] || { echo "libfaketime is missing: apt-get install -y faketime" >&2; exit 2; }
command -v cc >/dev/null || { echo "no C compiler (cc): apt-get install -y gcc" >&2; exit 2; }
limit="${FAKE_CLOCK_LIMIT:-900}"
[[ "$limit" =~ ^[1-9][0-9]*$ ]] || { echo "bad FAKE_CLOCK_LIMIT (seconds): $limit" >&2; exit 2; }
redis-cli ping >/dev/null 2>&1 || { echo "Redis is not running: redis-server --daemonize yes" >&2; exit 2; }
# The Testing page's reporter beside the usual one (FAKE_CLOCK_JSONL): this script's own
# checkout's (a stub checkout has none), naming files from the checkout tested.
stack=()
if [ -n "${FAKE_CLOCK_JSONL:-}" ]; then
  reporter=""
  for r in "$own" "$REPO"; do
    if [ -f "$r/scripts/testing/jsonl-reporter.mjs" ]; then reporter="$r/scripts/testing/jsonl-reporter.mjs"; break; fi
  done
  [ -n "$reporter" ] || { echo "no scripts/testing/jsonl-reporter.mjs for FAKE_CLOCK_JSONL" >&2; exit 2; }
  case "$FAKE_CLOCK_JSONL" in /*) ;; *) FAKE_CLOCK_JSONL="$PWD/$FAKE_CLOCK_JSONL" ;; esac
  : > "$FAKE_CLOCK_JSONL" || { echo "cannot write $FAKE_CLOCK_JSONL" >&2; exit 2; }
  stack=(--test-reporter-destination=stdout --test-reporter="$reporter" --test-reporter-destination="$FAKE_CLOCK_JSONL")
  export TESTPLAT_ROOT="$REPO"
fi
start=$(date -u -d "$at" +%s) || { echo "bad moment: $at" >&2; exit 2; }
offset=$(( start - $(date -u +%s) ))
fake="${offset}s"; [ "$offset" -ge 0 ] && fake="+${offset}s"

tmp="${TMPDIR:-/tmp}"
# The cluster under /tmp, never TMPDIR: initdb and the server run as postgres, who can't get
# into a folder only root can open, and the socket's path (-k) must stay short.
dir="/tmp/fakeclock-pg-$name"
log="$tmp/fakeclock-$name.log"
port=$(( 5500 + $(printf '%s' "$name" | cksum | cut -d' ' -f1) % 300 ))
# True when $dir/postmaster.pid names a live server of exactly this folder: one an earlier run
# of this name left running (stopped before its clean-up). Never a pattern over command lines:
# /tmp/fakeclock-pg-ck1 is the start of ck12's folder, and stopping that ends another run.
leftover() {
  local pid arg prev=""
  [ -f "$dir/postmaster.pid" ] || return 1
  read -r pid < "$dir/postmaster.pid" || return 1
  [[ "$pid" =~ ^[0-9]+$ ]] && [ -r "/proc/$pid/cmdline" ] || return 1
  while IFS= read -r -d '' arg; do
    [ "$prev" = "-D" ] && [ "$arg" = "$dir" ] && return 0
    prev="$arg"
  done < "/proc/$pid/cmdline"
  return 1
}
# The postgres user's commands run from /tmp: the caller's folder may be one they can't open.
cd /tmp
if leftover; then su postgres -c "$PGBIN/pg_ctl -D $dir -m immediate stop >/dev/null 2>&1" || true; fi
# Another run's cluster may hold this name's port: take the next free one.
while (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; do port=$(( port + 1 )); done
rm -rf "$dir"; mkdir -p "$dir"; chown postgres "$dir"
uploads="$tmp/macaroonie-uploads-fc$name"; private="$tmp/macaroonie-private-fc$name"
cleanup() {
  cd /tmp
  su postgres -c "$PGBIN/pg_ctl -D $dir -m immediate stop >/dev/null 2>&1" || true
  rm -rf "$dir" "$uploads" "$private"
}
trap cleanup EXIT
su postgres -c "$PGBIN/initdb -D $dir -A trust -U postgres >/dev/null" || { echo "initdb failed in $dir" >&2; exit 2; }
cc -shared -fPIC -O1 -o "$dir/moved-clock.so" "$here/moved-clock.c" || { echo "moved-clock.c did not compile" >&2; exit 2; }
su postgres -c "CLOCK_SHIFT=$offset LD_PRELOAD=$dir/moved-clock.so $PGBIN/pg_ctl -D $dir -o '-p $port -k $dir -c listen_addresses=localhost -c timezone=UTC' -w -l $dir/log start >/dev/null" \
  || { tail -5 "$dir/log" >&2; echo "the cluster did not start (port $port)" >&2; exit 2; }
# A role that isn't a superuser (superusers skip RLS: CLAUDE.md rule 27).
{ psql -h localhost -p "$port" -U postgres -qAt -c "CREATE ROLE maca_app LOGIN PASSWORD 'maca_app'" >/dev/null &&
  psql -h localhost -p "$port" -U postgres -qAt -c "CREATE DATABASE macaroonie_test_fc$name OWNER maca_app" >/dev/null; } \
  || { echo "could not make the run's role and database" >&2; exit 2; }

redis_db=$(( $(printf '%s' "fc$name" | cksum | cut -d' ' -f1) % 15 + 1 ))
export TEST_RUN="fc$name"
export DATABASE_URL="postgres://maca_app:maca_app@localhost:$port/macaroonie_test_fc$name"
export REDIS_URL="redis://localhost:6379/$redis_db"
export QUEUE_PREFIX="bull_fc$name"
export AUTH0_DOMAIN=ci.invalid AUTH0_AUDIENCE=https://api.ci.invalid STRIPE_SECRET_KEY=sk_test_ci NODE_ENV=test
export UPLOAD_DIR="$uploads" PRIVATE_DIR="$private"
cd "$REPO/api"
node scripts/migrate.js >"$log" 2>&1 || { echo "migrate failed: $log" >&2; exit 1; }
echo "db clock: $(psql "$DATABASE_URL" -qAt -c "SELECT to_char(now() AT TIME ZONE 'UTC', 'Dy YYYY-MM-DD HH24:MI:SS')")  node clock: $(FAKETIME="$fake" LD_PRELOAD=$LIB node -e 'console.log(new Date().toISOString())')"

if [ -n "$shard" ]; then
  FAKETIME="$fake" LD_PRELOAD=$LIB FAKETIME_DONT_FAKE_MONOTONIC=1 node --import ./test/support/register.mjs --test --test-force-exit \
    --test-concurrency=1 --test-timeout=$(( limit * 1000 )) --test-reporter=spec "${stack[@]}" "${files[@]}" >"$log" 2>&1 || true
  # The spec reporter's totals start with U+2139 (information source), written as its escape.
  LC_ALL=C.UTF-8 grep -P '^\x{2139} (pass|fail|cancelled) \d+$' "$log" || tail -5 "$log"
  echo "log: $log"
  # A test or file that ran out of time is "cancelled" to Node, not a failure: neither may be left.
  LC_ALL=C.UTF-8 grep -qP '^\x{2139} fail 0$' "$log" && LC_ALL=C.UTF-8 grep -qP '^\x{2139} cancelled 0$' "$log"
else
  # TAP, Node's own choice when its output is a file; named when another reporter is stacked.
  tap=(); [ ${#stack[@]} -gt 0 ] && tap=(--test-reporter=tap)
  FAKETIME="$fake" LD_PRELOAD=$LIB FAKETIME_DONT_FAKE_MONOTONIC=1 node --import ./test/support/register.mjs --test --test-force-exit \
    --test-concurrency=1 --test-timeout=$(( limit * 1000 )) "${tap[@]}" "${stack[@]}" "${files[@]}" >"$log" 2>&1 || true
  grep -E '^# (pass|fail|cancelled)|^not ok' "$log" || tail -5 "$log"
  echo "log: $log"
  grep -q '^# fail 0$' "$log" && grep -q '^# cancelled 0$' "$log"
fi
