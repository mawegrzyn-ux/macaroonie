#!/usr/bin/env bash
# Check fake-clock-run.sh itself, against a stub checkout (a migration that does nothing and one
# test that reads the clock), so it takes seconds rather than a migration of the whole schema:
#   1. a run passes, with node's clock and its cluster's at the moment given, and so does a
#      shard (--shard, which fake-clock-sweep.sh asks for);
#   2. a run stops a cluster its own name left running, and no other: not one whose name starts
#      with this run's (ck1 beside ck12);
#   3. a run works with TMPDIR a folder only root can open (a session scratchpad), from there;
#   4. a missing prerequisite is said, with exit 2 (libfaketime, then Postgres' binaries, hidden
#      behind an empty folder in a mount namespace of the check's own);
#   5. with FAKE_CLOCK_JSONL, the Testing page's reporter writes each test's line with its file
#      beside the usual output, which still reads as it did (a run and a shard, as
#      .github/workflows/fake-clock.yml asks);
#   6. the cluster's own timers run at the moved clock (a statement_timeout ends its query), and
#      a file that never ends fails by name at FAKE_CLOCK_LIMIT, the files after it still run.
#
#   .claude/skills/macaroonie-ci-lessons/scripts/fake-clock-selftest.sh [<name>]
#
# <name>   the start of every cluster name the check uses (a-z and 0-9, up to 18; default ckself).
# Environment (optional):
#   FAKE_CLOCK_SCRIPT         another copy of fake-clock-run.sh to check (one from an older commit,
#                             to see a check fail before a fix)
#   FAKE_CLOCK_SELFTEST_PORT  the first port tried for the clusters the check starts itself
#                             (default 5800, above the runs' own 5500 to 5799)
# Needs what fake-clock-run.sh needs, and unshare and mount (util-linux) for 4. Exits 1 when a
# check failed.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
script="${FAKE_CLOCK_SCRIPT:-$here/fake-clock-run.sh}"
name="${1:-ckself}"
[[ "$name" =~ ^[a-z0-9]{1,18}$ ]] || { echo "bad name (a-z, 0-9, up to 18): $name" >&2; exit 2; }
[ "$(id -u)" = 0 ] || { echo "run as root, as fake-clock-run.sh is" >&2; exit 2; }
[ -f "$script" ] || { echo "no such script: $script" >&2; exit 2; }
PGBIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
[ -n "$PGBIN" ] || { echo "no Postgres binaries under /usr/lib/postgresql" >&2; exit 2; }
at='2026-11-30 03:30:00'

work=$(mktemp -d /tmp/fakeclock-selftest.XXXXXX)
chmod 755 "$work"
stub="$work/repo"
mkdir -p "$stub/api/node_modules" "$stub/api/scripts" "$stub/api/test/support"
: > "$stub/api/scripts/migrate.js"
: > "$stub/api/test/support/register.mjs"
cat > "$stub/api/test/clock.test.mjs" <<'EOF'
import test from 'node:test'
import assert from 'node:assert/strict'
test('node reads the moment given', () => {
  const ran = Date.now() / 1000 - Number(process.env.SELFTEST_AT)
  assert.ok(ran >= 0 && ran < 300, new Date().toISOString())
})
EOF
export FAKE_CLOCK_REPO="$stub" SELFTEST_AT="$(date -u -d "$at" +%s)"

started=()   # the data folders of the clusters this check started itself
cleanup() {
  local d
  for d in "${started[@]}"; do
    su postgres -c "$PGBIN/pg_ctl -D $d -m immediate stop >/dev/null 2>&1"
    rm -rf "$d"
  done
  rm -f /tmp/fakeclock-"$name"c.log /tmp/fakeclock-"$name"p.log
  rm -rf "$work"
}
trap cleanup EXIT

next_port="${FAKE_CLOCK_SELFTEST_PORT:-5800}"
start_cluster() {  # <folder>: a plain cluster on a free port, as a run that was stopped leaves one
  local d="$1"
  while (exec 3<>"/dev/tcp/127.0.0.1/$next_port") 2>/dev/null; do next_port=$(( next_port + 1 )); done
  port=$next_port; next_port=$(( next_port + 1 ))
  rm -rf "$d"; mkdir -p "$d"; chown postgres "$d"; started+=("$d")
  su postgres -c "$PGBIN/initdb -D $d -A trust -U postgres >/dev/null" &&
    su postgres -c "$PGBIN/pg_ctl -D $d -o '-p $port -k $d -c listen_addresses=localhost' -w -l $d/log start >/dev/null"
}
pid_of() { head -1 "$1/postmaster.pid" 2>/dev/null; }
running() { [ -n "$1" ] && [ -n "$(tr -d '\0' 2>/dev/null < "/proc/$1/cmdline")" ]; }  # a zombie has no command line

checks=0; failed=0
report() {  # <passed: 0 or 1> <what> [<detail>]
  checks=$(( checks + 1 ))
  if [ "$1" = 1 ]; then echo "ok $checks - $2"
  else failed=$(( failed + 1 )); echo "not ok $checks - $2"; [ -n "${3:-}" ] && printf '%s\n' "$3" | sed 's/^/  # /'
  fi
  return 0
}

# 1. A run, its clocks at the moment.
out=$(cd "$work" && TMPDIR=/tmp "$script" "${name}c" "$at" test/clock.test.mjs 2>&1); rc=$?
ok=0; [ "$rc" = 0 ] && grep -q '^# pass 1$' <<<"$out" && grep -q 'db clock: Mon 2026-11-30 03:3' <<<"$out" \
  && grep -q 'node clock: 2026-11-30T03:3' <<<"$out" && ok=1
report "$ok" "a run passes, node and the cluster at the moment given" "exit $rc: $out"
out=$(cd "$work" && TMPDIR=/tmp "$script" "${name}c" "$at" --shard 1/1 2>&1); rc=$?
ok=0; [ "$rc" = 0 ] && LC_ALL=C.UTF-8 grep -qP '^\x{2139} pass 1$' <<<"$out" && ok=1
report "$ok" "a shard runs (--shard, as fake-clock-sweep.sh asks), the spec reporter's totals shown" "exit $rc: $out"

# 2. A leftover of this run's own name is stopped; a cluster whose name starts with it is not.
mine="/tmp/fakeclock-pg-${name}p"; other="/tmp/fakeclock-pg-${name}px"
if start_cluster "$mine" && start_cluster "$other"; then
  other_port=$port; mine_pid=$(pid_of "$mine"); other_pid=$(pid_of "$other")
  out=$(cd "$work" && TMPDIR=/tmp "$script" "${name}p" "$at" test/clock.test.mjs 2>&1); rc=$?
  ok=0; [ "$rc" = 0 ] && ! running "$mine_pid" && ok=1
  report "$ok" "a cluster this name left running is stopped, and the run passes" "exit $rc: $out"
  ok=0; running "$other_pid" && psql -h localhost -p "$other_port" -U postgres -qAt -c 'SELECT 1' >/dev/null 2>&1 && ok=1
  report "$ok" "a cluster named ${name}px is left running by a run named ${name}p" \
    "$(grep -h 'shutdown request\|shut down' "$other/log" 2>/dev/null)"
else
  report 0 "the clusters for check 2 started" "$(tail -3 "$mine/log" "$other/log" 2>/dev/null)"
fi

# 3. TMPDIR a folder only root can open, the run started from inside it.
closed="$work/closed"; mkdir -m 700 "$closed"
out=$(cd "$closed" && TMPDIR="$closed" "$script" "${name}t" "$at" test/clock.test.mjs 2>&1); rc=$?
ok=0; [ "$rc" = 0 ] && grep -q '^# pass 1$' "$closed/fakeclock-${name}t.log" 2>/dev/null && ok=1
report "$ok" "a run works with TMPDIR only root can open, its log there" "exit $rc: $out"

# 4. A missing prerequisite is said, exit 2.
if command -v unshare >/dev/null && unshare -m true 2>/dev/null; then
  empty="$work/empty"; mkdir "$empty"
  hidden() {  # <folder> <args...>: the script run with <folder> hidden behind an empty one
    local folder="$1"; shift
    unshare -m bash -c 'mount --bind "$1" "$2" && shift 2 && exec "$@"' _ "$empty" "$folder" "$script" "$@"
  }
  ft=$(ls -d /usr/lib/*/faketime 2>/dev/null | head -1 || true)
  if [ -n "$ft" ]; then
    out=$(hidden "$ft" "${name}m" "$at" test/clock.test.mjs 2>&1); rc=$?
    ok=0; [ "$rc" = 2 ] && grep -q 'libfaketime is missing' <<<"$out" && ok=1
    report "$ok" "no libfaketime: said, exit 2" "exit $rc: $out"
  fi
  out=$(hidden /usr/lib/postgresql "${name}m" "$at" test/clock.test.mjs 2>&1); rc=$?
  ok=0; [ "$rc" = 2 ] && grep -q 'no Postgres binaries' <<<"$out" && ok=1
  report "$ok" "no Postgres binaries: said, exit 2" "exit $rc: $out"
else
  echo "# skipped 4: unshare -m is not available here"
fi

# 5. The Testing page's reporter beside the usual output (FAKE_CLOCK_JSONL).
if [ -f "$here/../../../../scripts/testing/jsonl-reporter.mjs" ]; then
  jsonl="$work/clock.jsonl"
  out=$(cd "$work" && TMPDIR=/tmp FAKE_CLOCK_JSONL="$jsonl" "$script" "${name}c" "$at" test/clock.test.mjs 2>&1); rc=$?
  ok=0; [ "$rc" = 0 ] && grep -q '^# pass 1$' <<<"$out" && grep -q '"t":"pass","file":"api/test/clock.test.mjs"' "$jsonl" 2>/dev/null && ok=1
  report "$ok" "a run writes the reporter's lines with each test's file, its own output as before" "exit $rc: $out
$(cat "$jsonl" 2>/dev/null)"
  rm -f "$jsonl"
  out=$(cd "$work" && TMPDIR=/tmp FAKE_CLOCK_JSONL="$jsonl" "$script" "${name}c" "$at" --shard 1/1 2>&1); rc=$?
  ok=0; [ "$rc" = 0 ] && LC_ALL=C.UTF-8 grep -qP '^\x{2139} pass 1$' <<<"$out" && grep -q '"file":"api/test/clock.test.mjs"' "$jsonl" 2>/dev/null && ok=1
  report "$ok" "a shard writes them too, the spec reporter's totals shown" "exit $rc: $out
$(cat "$jsonl" 2>/dev/null)"
else
  echo "# skipped 5: no scripts/testing/jsonl-reporter.mjs beside this script's checkout"
fi

# 6. Postgres's own timers, and a file that never ends.
cat > "$stub/api/test/timer.test.mjs" <<'EOF'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
test('a statement_timeout ends its query', () => {
  const r = spawnSync('psql', [process.env.DATABASE_URL, '-c', "SET statement_timeout = '500ms'", '-c', 'SELECT pg_sleep(8)'], { encoding: 'utf8' })
  assert.match(r.stderr, /statement timeout/)
})
EOF
cat > "$stub/api/test/aa-hangs.test.mjs" <<'EOF'
import test from 'node:test'
test('never ends', () => new Promise(() => { setInterval(() => {}, 1000) }))
EOF
for moment in "$at" '2020-01-01 00:02:00'; do
  out=$(cd "$work" && TMPDIR=/tmp "$script" "${name}c" "$moment" test/timer.test.mjs 2>&1); rc=$?
  ok=0; [ "$rc" = 0 ] && grep -q '^# pass 1$' <<<"$out" && ok=1
  report "$ok" "Postgres's own timers run at $moment" "exit $rc: $out"
done
out=$(cd "$work" && TMPDIR=/tmp FAKE_CLOCK_LIMIT=4 timeout 60 "$script" "${name}c" "$at" test/aa-hangs.test.mjs test/clock.test.mjs 2>&1); rc=$?
ok=0; [ "$rc" = 1 ] && grep -q '^# pass 1$' <<<"$out" && grep -q '^not ok .*aa-hangs' <<<"$out" && ok=1
report "$ok" "a file that never ends fails by name, the next one still runs" "exit $rc: $out"
out=$(cd "$work" && TMPDIR=/tmp FAKE_CLOCK_LIMIT=4 timeout 60 "$script" "${name}c" "$at" --shard 1/1 2>&1); rc=$?
ok=0; [ "$rc" = 1 ] && grep -q 'aa-hangs' /tmp/fakeclock-"$name"c.log && ok=1
report "$ok" "a shard with such a file fails too" "exit $rc: $out"

echo "# $checks checks, $failed failed"
[ "$failed" = 0 ]
