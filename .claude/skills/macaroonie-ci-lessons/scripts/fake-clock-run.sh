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
# <moment>    UTC. The clock starts there and runs on (libfaketime's +Ns offset).
# files       relative to api/ (api/test/... is accepted too).
# --shard     every API test file but tenant-sweep, split as CI splits them
#             (node's --test-shard), with the spec reporter (fake-clock-sweep.sh).
#
# Environment (optional):
#   FAKE_CLOCK_REPO   the checkout to test (default: the repo this script is in; a
#                     worktree needs api/node_modules linked from the main checkout)
#
# Needs: root (the cluster runs as the postgres user), Postgres 16's binaries, Redis
# running, and libfaketime (apt-get install -y faketime). The cluster's port is
# 5500 + a hash of the name, the next free one when that is taken. The cluster and
# its upload folders are removed when the run ends; the log stays at
# ${TMPDIR:-/tmp}/fakeclock-<name>.log. Exits 1 when a test failed.
#
# The machine's load matters more than the clock for the report tests: run one at a
# time (a report test that times out under load is not a clock failure).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
REPO="${FAKE_CLOCK_REPO:-$here/../../../..}"
REPO="$(cd "$REPO" 2>/dev/null && pwd)" || { echo "no such checkout: ${FAKE_CLOCK_REPO:-}" >&2; exit 2; }
[ $# -ge 3 ] || { sed -n '7,8p' "$0" >&2; exit 2; }
name="$1"; at="$2"; shift 2
[[ "$name" =~ ^[a-z0-9]{1,20}$ ]] || { echo "bad name (a-z, 0-9, up to 20): $name" >&2; exit 2; }
shard=""
if [ "$1" = "--shard" ]; then
  shard="${2:?--shard needs <part>/<parts>}"
  [[ "$shard" =~ ^[0-9]+/[0-9]+$ ]] || { echo "bad shard: $shard" >&2; exit 2; }
  files=()
else
  files=("${@#api/}")
fi
[ "$(id -u)" = 0 ] || { echo "run as root: the cluster is started as the postgres user" >&2; exit 2; }
[ -d "$REPO/api/node_modules" ] || { echo "no $REPO/api/node_modules: link it from the main checkout" >&2; exit 2; }
PGBIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)
[ -n "$PGBIN" ] || { echo "no Postgres binaries under /usr/lib/postgresql" >&2; exit 2; }
LIB=$(ls /usr/lib/*/faketime/libfaketime.so.1 2>/dev/null | head -1)
[ -n "$LIB" ] || { echo "libfaketime is missing: apt-get install -y faketime" >&2; exit 2; }
redis-cli ping >/dev/null 2>&1 || { echo "Redis is not running: redis-server --daemonize yes" >&2; exit 2; }
start=$(date -u -d "$at" +%s) || { echo "bad moment: $at" >&2; exit 2; }
offset=$(( start - $(date -u +%s) ))
fake="${offset}s"; [ "$offset" -ge 0 ] && fake="+${offset}s"

tmp="${TMPDIR:-/tmp}"
dir="$tmp/fakeclock-pg-$name"
log="$tmp/fakeclock-$name.log"
port=$(( 5500 + $(printf '%s' "$name" | cksum | cut -d' ' -f1) % 300 ))
pkill -f "postgres -D $dir" 2>/dev/null || true
# Another run's cluster may hold this name's port: take the next free one.
while (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; do port=$(( port + 1 )); done
rm -rf "$dir"; mkdir -p "$dir"; chown postgres "$dir"
uploads="$tmp/macaroonie-uploads-fc$name"; private="$tmp/macaroonie-private-fc$name"
cleanup() {
  su postgres -c "$PGBIN/pg_ctl -D $dir -m immediate stop >/dev/null 2>&1" || true
  rm -rf "$dir" "$uploads" "$private"
}
trap cleanup EXIT
su postgres -c "$PGBIN/initdb -D $dir -A trust -U postgres >/dev/null"
su postgres -c "FAKETIME='$fake' LD_PRELOAD=$LIB $PGBIN/pg_ctl -D $dir -o '-p $port -k $dir -c listen_addresses=localhost -c timezone=UTC' -w -l $dir/log start >/dev/null"
# A role that isn't a superuser (superusers skip RLS: CLAUDE.md rule 27).
psql -h localhost -p "$port" -U postgres -qAt -c "CREATE ROLE maca_app LOGIN PASSWORD 'maca_app'" >/dev/null
psql -h localhost -p "$port" -U postgres -qAt -c "CREATE DATABASE macaroonie_test_fc$name OWNER maca_app" >/dev/null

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
  mapfile -t files < <(ls test/*.test.mjs | grep -v '^test/tenant-sweep.test.mjs$')
  FAKETIME="$fake" LD_PRELOAD=$LIB FAKETIME_DONT_FAKE_MONOTONIC=1 node --import ./test/support/register.mjs --test --test-force-exit \
    --test-concurrency=1 --test-reporter=spec --test-shard="$shard" "${files[@]}" >"$log" 2>&1 || true
  # The spec reporter's totals start with U+2139 (information source), written as its escape.
  LC_ALL=C.UTF-8 grep -P '^\x{2139} (pass|fail) \d+$' "$log" || tail -5 "$log"
  echo "log: $log"
  LC_ALL=C.UTF-8 grep -qP '^\x{2139} fail 0$' "$log"
else
  FAKETIME="$fake" LD_PRELOAD=$LIB FAKETIME_DONT_FAKE_MONOTONIC=1 node --import ./test/support/register.mjs --test --test-force-exit \
    --test-concurrency=1 "${files[@]}" >"$log" 2>&1 || true
  grep -E '^# (pass|fail)|^not ok' "$log" || tail -5 "$log"
  echo "log: $log"
  grep -q '^# fail 0$' "$log"
fi
