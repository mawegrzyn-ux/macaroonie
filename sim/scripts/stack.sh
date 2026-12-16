#!/usr/bin/env bash
# The simulator's stack (docs/SIMULATOR.md 9.3, D-a, D-c): a Postgres cluster,
# a Redis and one to three API processes of its own, on a faked clock when
# asked, thrown away at stop. Linux only; never on the server.
#
#   bash sim/scripts/stack.sh start <name> [--at '<when>'] [--tz <zone>] [--processes 1..3] [--port <first>]
#   bash sim/scripts/stack.sh run <name> -- <command ...>
#   bash sim/scripts/stack.sh status <name>
#   bash sim/scripts/stack.sh stop <name>
#
# start: refuses (exit 2) on a deployed checkout (D-a rule 7), then (exit 2,
# naming what is missing) unless it runs on Linux with /proc, Postgres's
# binaries (pg_config --bindir, else the newest /usr/lib/postgresql/*/bin),
# psql, redis-server, node and curl, and with --at libfaketime
# (/usr/lib/*/faketime/libfaketime.so.1, or SIM_FAKETIME_LIB=<path>) and GNU
# date. On Debian or Ubuntu: sudo apt-get install postgresql redis-server faketime.
#   --at '<when>'   read by date -d in the venue's zone: 'friday 16:30' is the
#                   coming Friday (today, if it is Friday) at 16:30 at the
#                   venue. Every process runs with one fixed relative offset
#                   to it (FAKETIME=+<n>s, or -<n>s when the moment is earlier
#                   than now: never +-<n>s, which libfaketime ignores), so the
#                   clock reads that moment and runs on at real speed (D-a
#                   rule 1). Without --at, the real clock.
#   --tz <zone>     the venue's zone for --at (default Europe/London).
#   --processes N   API processes, 1 to 3 (default 1), on --port (default
#                   3191) and the ports after it.
# The cluster: initdb into /tmp/sim-stack-<name>-<hash> (the hash is of this
# checkout's path, so another checkout's stack of the same name is never
# touched; as the postgres user when run as root), started under the clock
# with max_connections=200 and timezone=UTC;
# the role maca_app (not a superuser) and the database
# macaroonie_test_stack_<name>, migrated once, with the platform admin row (D3).
# Redis: redis-server of its own, no saving, on the real clock (nothing in the
# API reads Redis time). Their ports come from a hash of the name, the next
# free one when taken. Each API process starts from api/ as local-api.sh's
# does (node --import ./test/support/register.mjs src/server.js, never
# src/preload.js), under env -i with the list of D-a rule 6 and nothing else
# from this shell. Then each must answer /api/health with 200 (else exit 1),
# and a faked date, Postgres now() and each API's Date header must read the
# target within 5 s (else exit 1 with the readings). A start that fails stops
# what it started. sim/.runs/stack-<name>/ holds env (the clock, SIM_BASES,
# SIM_CLOCK_AT), the state, the pid files and the logs.
# run: runs one command under that env: the runner on the stack's clock, with
# its bases (bash sim/scripts/stack.sh run fri -- node sim/run.mjs ...). While
# it runs, a sampler of its own (S4, docs/SIMULATOR.md 9.5 story 6) writes
# each process's CPU and memory every 5 s to sim/.runs/stack-<name>/usage.csv
# (each API, Redis, Postgres with its backends, the command and the machine);
# the command finds the file in SIM_USAGE, and the runner's report sums it up.
# The command replaces this script (exec), so it keeps this pid: Ctrl-C, or
# kill <pid> of stack.sh run, stops the runner itself, and the exit code is
# the command's. The sampler stops itself within 5 s of the command's end.
# status: each part, its pid and port, each API's health and the clocks; exit
# 0 when everything runs, 1 when part of it does, 3 when nothing does.
# stop: the API processes, Redis and the cluster, each by its own pid file and
# only when the process is this stack's own (an API with TEST_RUN=stack_<name>
# running from this checkout's api/, a Redis in the state folder; a cluster
# left over is found through its postmaster.pid and /proc, never a pattern
# over command lines); removes the cluster and the upload folders it named for
# itself, never a path from the caller's environment; the logs stay. Each start is a fresh database; a Friday stack's clock runs on, so
# each Friday run starts a fresh stack.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
# shellcheck source=common.sh
. "$here/common.sh"
sim_refuse_deployed "$root"

usage() {
  sed -n '6,9p' "$0" | sed 's/^# *//' >&2
  exit 2
}
cmd="${1:-}"; [[ $# -gt 0 ]] && shift
name="${1:-}"; [[ $# -gt 0 ]] && shift
[[ -n "$cmd" && -n "$name" ]] || usage
[[ "$name" =~ ^[a-z0-9]{1,20}$ ]] || { echo "bad name (a-z and 0-9, up to 20): $name" >&2; exit 2; }

state="$root/sim/.runs/stack-$name"
# A short hash of this checkout's real path: the cluster and the folders the
# stack keeps outside the checkout carry it, so a stack of the same name
# started from another checkout is never seen, stopped or removed from here.
rh="$(cd "$root" && pwd -P | cksum | cut -d' ' -f1)"; rh="$(printf '%06x' $(( rh % 16777216 )))"
pgdir="/tmp/sim-stack-$name-$rh"
tmp="${TMPDIR:-/tmp}"
# The state's variables come only from this script or its own state file,
# never from the caller's environment (stop removes $uploads and $private).
pgbin=""; pgport=""; redisport=""; db=""; ports=""; lib=""; fake=""; offset=""
target=""; target_iso=""; tz=""; at=""; uploads=""; private=""; bases=""; started_at=""
is_root() { [[ "$(id -u)" == 0 ]]; }
tcp_open() { (exec 3<>"/dev/tcp/$1/$2") 2>/dev/null; }
# The postgres user's commands run from /tmp: the caller's folder may be one it cannot open.
as_pg() {
  if is_root; then (cd /tmp && su postgres -s /bin/bash -c "$1"); else (cd /tmp && bash -c "$1"); fi
}
# The cluster's postmaster when it is a live server of exactly this folder.
pg_pid() {
  local pid arg prev=""
  [[ -f "$pgdir/postmaster.pid" ]] || return 1
  read -r pid < "$pgdir/postmaster.pid" || return 1
  [[ "$pid" =~ ^[0-9]+$ && -r "/proc/$pid/cmdline" ]] || return 1
  while IFS= read -r -d '' arg; do
    if [[ "$prev" == "-D" && "$arg" == "$pgdir" ]]; then echo "$pid"; return 0; fi
    prev="$arg"
  done < "/proc/$pid/cmdline"
  return 1
}
load_state() { [[ -f "$state/stack" ]] && . "$state/stack"; return 0; }

# The sampler (S4 story 6). One row per process every 5 s in $1 (a CSV):
# at_ms (on the stack's clock, as the runner's own: date runs under the
# faked clock), the process (api-<port>, redis, postgres, runner, machine),
# its pid, how many pids it counts, its CPU time in clock ticks, the ticks a
# second, and its memory (RSS, kB). ps lists Postgres's backends; the CPU
# ticks and RSS are read from /proc/<pid>/stat, as ps's own
# %CPU is the average over a process's life and its CPU time is in whole
# seconds. Postgres is the postmaster with its backends (its finished
# backends' time too, through the postmaster's cutime and cstime), its RSS
# summed (each backend's counts the shared buffers it touched: an upper
# bound). runner is the command run under the stack: $2, the pid of
# stack.sh run, which the command takes over by exec. machine is the whole
# computer: the busy ticks of /proc/stat, the CPUs as its pids, and the
# memory in use (MemTotal less MemAvailable). Stops on TERM, or when $2 is
# gone (its pid no longer the process it started as, so a pid taken again
# never keeps it going).
sample_usage() {
  local csv="$1" parent="$2" hz page cores sl="" now p pid name line rest st
  local -a f
  local -A spid=() sstart=()
  # A background subshell: a missing process is skipped, never the end of the sampler.
  set +eu +o pipefail
  hz="$(getconf CLK_TCK)"; page="$(getconf PAGESIZE)"; cores="$(getconf _NPROCESSORS_ONLN)"
  trap '[[ -n "$sl" ]] && kill "$sl" 2>/dev/null; exit 0' TERM
  # pid -> "ticks child_ticks rss_kb starttime" from /proc/<pid>/stat (fields 14 to 17, 22, 24).
  stat_of() {
    line=""
    [[ "$1" =~ ^[0-9]+$ && -r "/proc/$1/stat" ]] || return 1
    read -r line < "/proc/$1/stat" || return 1
    rest="${line##*) }"
    read -ra f <<< "$rest"
    echo "$(( f[11] + f[12] )) $(( f[13] + f[14] )) $(( f[21] * page / 1024 )) ${f[19]}"
  }
  # A process kept by its pid and the moment it started, so a pid taken again is never sampled.
  keep() { # name pid
    local st
    st="$(stat_of "$2")" || return 0
    spid[$1]="$2"; sstart[$1]="${st##* }"
  }
  for p in $ports; do keep "api-$p" "$(cat "$state/api-$p.pid" 2>/dev/null)"; done
  keep redis "$(cat "$state/redis.pid" 2>/dev/null)"
  # The runner is the parent itself (stack.sh run execs the command): the
  # same pid and start time before and after the exec. It is alive while its
  # pid is still the process it started as and has not exited (a zombie).
  keep runner "$parent"
  runner_alive() {
    local l
    local -a g
    [[ -r "/proc/$parent/stat" ]] || return 1
    read -r l < "/proc/$parent/stat" || return 1
    read -ra g <<< "${l##*) }"
    [[ "${g[0]}" != Z && -n "${sstart[runner]:-}" && "${g[19]}" == "${sstart[runner]}" ]]
  }
  echo "at_ms,process,pid,pids,cpu_ticks,hz,rss_kb" > "$csv"
  while runner_alive; do
    now="$(date +%s%3N)"
    for name in "${!spid[@]}"; do
      local st t c r s0
      st="$(stat_of "${spid[$name]}")" || continue
      read -r t c r s0 <<< "$st"
      [[ "$s0" == "${sstart[$name]}" ]] || continue
      echo "$now,$name,${spid[$name]},1,$t,$hz,$r" >> "$csv"
    done
    if pid="$(pg_pid)"; then
      local st t c r s0 pids=1 ticks=0 rss=0
      if st="$(stat_of "$pid")"; then
        read -r t c r s0 <<< "$st"; ticks=$(( t + c )); rss=$r
        for p in $(ps -o pid= --ppid "$pid"); do
          st="$(stat_of "$p")" || continue
          read -r t c r s0 <<< "$st"; ticks=$(( ticks + t )); rss=$(( rss + r )); pids=$(( pids + 1 ))
        done
        echo "$now,postgres,$pid,$pids,$ticks,$hz,$rss" >> "$csv"
      fi
    fi
    read -ra f < /proc/stat
    local total avail
    total="$(sed -n 's/^MemTotal: *\([0-9]*\).*/\1/p' /proc/meminfo)"; avail="$(sed -n 's/^MemAvailable: *\([0-9]*\).*/\1/p' /proc/meminfo)"
    echo "$now,machine,0,$cores,$(( f[1] + f[2] + f[3] + f[6] + f[7] + f[8] )),$hz,$(( total - avail ))" >> "$csv"
    sleep 5 & sl=$!
    wait "$sl"; sl=""
  done
}

# The readings of the clocks against the target: prints one line each and
# returns 1 when one is more than 5 s off (D-a rule 1).
check_clocks() {
  local off="${offset:-0}" bad=0 want got p hdr
  local fakeenv=()
  [[ -n "${fake:-}" ]] && fakeenv=("FAKETIME=$fake" "LD_PRELOAD=$lib")
  reading() { # what, seconds read
    want=$(( $(date -u +%s) + off ))
    local d=$(( $2 - want ))
    printf '  %-12s %s (%+ds)\n' "$1" "$(date -u -d "@$2" '+%a %Y-%m-%d %H:%M:%S UTC')" "$d"
    (( d >= -5 && d <= 5 )) || bad=1
  }
  got=$(env ${fakeenv[@]+"${fakeenv[@]}"} date -u +%s) && reading "date" "$got"
  if got=$(psql "postgres://maca_app:maca_app@localhost:$pgport/$db" -qAt -c "SELECT floor(extract(epoch FROM now()))::bigint" 2>/dev/null); then
    reading "postgres" "$got"
  else
    echo "  postgres     not answering"; bad=1
  fi
  for p in $ports; do
    hdr=$(curl -s -m 5 -o /dev/null -D - "http://127.0.0.1:$p/api/health" | tr -d '\r' | sed -n 's/^[Dd]ate: //p')
    if [[ -n "$hdr" ]]; then reading "api $p" "$(date -u -d "$hdr" +%s)"; else echo "  api $p     no answer"; bad=1; fi
  done
  return "$bad"
}

do_stop() {
  local quiet="${1:-}" f pid p
  load_state
  for f in "$state"/api-*.pid; do
    [[ -f "$f" ]] || continue
    pid="$(cat "$f")"
    if sim_api_pid_is "$pid" "stack_$name" "$root/api"; then
      kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
      kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null || true
      [[ -n "$quiet" ]] || echo "stopped api $(basename "$f" .pid | sed 's/^api-//') (pid $pid)"
    fi
    rm -f "$f"
  done
  if [[ -f "$state/redis.pid" ]]; then
    pid="$(cat "$state/redis.pid")"
    if sim_redis_pid_is "$pid" "$state"; then
      kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
      kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null || true
      [[ -n "$quiet" ]] || echo "stopped redis (pid $pid)"
    fi
    rm -f "$state/redis.pid"
  fi
  if pid="$(pg_pid)"; then
    as_pg "${pgbin:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}/pg_ctl -D $pgdir -m fast -w -t 30 stop >/dev/null 2>&1" \
      || as_pg "${pgbin:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}/pg_ctl -D $pgdir -m immediate stop >/dev/null 2>&1" || true
    [[ -n "$quiet" ]] || echo "stopped postgres (pid $pid)"
  fi
  [[ -f "$pgdir/postgres.log" ]] && mkdir -p "$state" && cp "$pgdir/postgres.log" "$state/postgres.log" 2>/dev/null || true
  rm -rf "$pgdir"
  # Only the folders this stack names for itself, whatever the state file says.
  [[ "$uploads" == */macaroonie-uploads-stack-$name-$rh ]] && rm -rf "$uploads"
  [[ "$private" == */macaroonie-private-stack-$name-$rh ]] && rm -rf "$private"
  rm -f "$state/env"
  return 0
}

case "$cmd" in
  start)
    at=""; tz="Europe/London"; procs=1; port=3191
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --at) at="${2:?--at needs a moment}"; shift 2 ;;
        --tz) tz="${2:?--tz needs a zone}"; shift 2 ;;
        --processes) procs="${2:?--processes needs 1 to 3}"; shift 2 ;;
        --port) port="${2:?--port needs a number}"; shift 2 ;;
        *) echo "unknown option: $1" >&2; usage ;;
      esac
    done
    [[ "$procs" =~ ^[1-3]$ ]] || { echo "--processes is 1 to 3 (this computer has four cores, shared with Postgres and the runner)" >&2; exit 2; }
    [[ "$port" =~ ^[0-9]+$ ]] || { echo "bad --port: $port" >&2; exit 2; }

    # What it needs, all named at once.
    missing=()
    if [[ "$(uname -s)" != Linux || ! -d /proc/self ]]; then
      echo "stack.sh needs Linux with /proc (libfaketime goes in by LD_PRELOAD). On a Mac use local-api.sh: one API on the real clock." >&2
      exit 2
    fi
    pgbin=""
    if command -v pg_config >/dev/null 2>&1; then pgbin="$(pg_config --bindir 2>/dev/null || true)"; fi
    [[ -n "$pgbin" && -x "$pgbin/initdb" ]] || pgbin="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
    for b in initdb pg_ctl postgres; do [[ -n "$pgbin" && -x "$pgbin/$b" ]] || missing+=("Postgres's $b (pg_config --bindir, or /usr/lib/postgresql/*/bin)"); done
    for b in psql redis-server node curl; do command -v "$b" >/dev/null 2>&1 || missing+=("$b"); done
    # The sampler beside run (S4): ps lists Postgres's backends, getconf gives the clock ticks, page size and cores.
    command -v ps >/dev/null 2>&1 || missing+=("ps (procps: the sampler lists Postgres's backends with it)")
    command -v getconf >/dev/null 2>&1 || missing+=("getconf (the sampler reads the clock ticks, page size and cores with it)")
    is_root && ! id postgres >/dev/null 2>&1 && missing+=("the postgres user (initdb will not run as root)")
    lib=""
    if [[ -n "$at" ]]; then
      lib="${SIM_FAKETIME_LIB:-$(ls /usr/lib/*/faketime/libfaketime.so.1 2>/dev/null | head -1 || true)}"
      if [[ -n "${SIM_FAKETIME_LIB:-}" ]]; then
        [[ -r "$lib" ]] || missing+=("libfaketime at SIM_FAKETIME_LIB=$SIM_FAKETIME_LIB (not a readable file)")
      elif [[ -z "$lib" || ! -r "$lib" ]]; then
        missing+=("libfaketime: looked for /usr/lib/*/faketime/libfaketime.so.1 (Debian or Ubuntu: sudo apt-get install faketime); where it is elsewhere, set SIM_FAKETIME_LIB=<path to libfaketime.so.1>")
      fi
      date --version 2>/dev/null | grep -q GNU || missing+=("GNU date (date -d)")
    fi
    if [[ ${#missing[@]} -gt 0 ]]; then
      echo "stack.sh cannot start $name, missing:" >&2
      printf '  - %s\n' "${missing[@]}" >&2
      exit 2
    fi

    # Not over a stack of the same name that still runs; what a dead one left is cleared.
    alive=0
    pg_pid >/dev/null && alive=1
    for f in "$state"/api-*.pid; do [[ -f "$f" ]] && sim_api_pid_is "$(cat "$f")" "stack_$name" "$root/api" && alive=1; done
    [[ -f "$state/redis.pid" ]] && sim_redis_pid_is "$(cat "$state/redis.pid")" "$state" && alive=1
    if [[ $alive == 1 ]]; then
      echo "a stack named $name is running: bash sim/scripts/stack.sh stop $name" >&2
      exit 2
    fi
    # In a subshell: the dead stack's state must not overwrite this start's settings.
    ( do_stop quiet )
    ports=""
    for i in $(seq 0 $(( procs - 1 ))); do
      p=$(( port + i ))
      if tcp_open 127.0.0.1 "$p"; then echo "port $p is taken (--port gives the first)" >&2; exit 2; fi
      ports="$ports${ports:+ }$p"
    done

    # The clock: one fixed relative offset, worked out once (D-a rule 1).
    fake=""; offset=0; target=""; target_iso=""
    if [[ -n "$at" ]]; then
      target="$(TZ="$tz" date -d "$at" +%s 2>/dev/null)" || { echo "--at is not a moment date -d reads in $tz: $at" >&2; exit 2; }
      now="$(date -u +%s)"
      fake="$(node --input-type=module -e '
        const { pathToFileURL } = await import("node:url")
        const { fakeTimeOffset } = await import(pathToFileURL(process.argv[1]).href)
        process.stdout.write(fakeTimeOffset(Number(process.argv[2]) * 1000, Number(process.argv[3]) * 1000))
      ' "$root/sim/lib/clock.mjs" "$target" "$now")"
      [[ "$fake" =~ ^[+-][0-9]+s$ ]] || { echo "could not work out the offset ($fake)" >&2; exit 2; }
      offset="${fake%s}"; offset="${offset#+}"
      target_iso="$(date -u -d "@$target" +%Y-%m-%dT%H:%M:%SZ)"
    fi
    h="$(printf '%s' "$name" | cksum | cut -d' ' -f1)"
    pgport=$(( 5800 + h % 200 )); while tcp_open 127.0.0.1 "$pgport"; do pgport=$(( pgport + 1 )); done
    redisport=$(( 6400 + h % 200 )); while tcp_open 127.0.0.1 "$redisport" || (( redisport == pgport )); do redisport=$(( redisport + 1 )); done
    db="macaroonie_test_stack_$name"
    uploads="$tmp/macaroonie-uploads-stack-$name-$rh"; private="$tmp/macaroonie-private-stack-$name-$rh"
    bases=""; for p in $ports; do bases="$bases${bases:+,}http://127.0.0.1:$p"; done

    mkdir -p "$state"
    rm -f "$state"/api-*.log "$state/migrate.log" "$state/redis.log" "$state/postgres.log"
    {
      echo "# stack $name, written by stack.sh start (sourced by status and stop)"
      for v in name pgbin pgport redisport db ports lib fake offset target target_iso tz at uploads private bases; do
        printf '%s=%q\n' "$v" "${!v}"
      done
      printf 'started_at=%q\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    } > "$state/stack"
    # From here a failure stops whatever was started.
    started=0
    trap 'if [[ $started == 0 ]]; then echo "start failed: stopping what it started (logs in $state)" >&2; do_stop quiet; fi' EXIT

    # Postgres, under the clock (without FAKETIME_DONT_FAKE_MONOTONIC: D-a rule 4).
    rm -rf "$pgdir"; mkdir -p "$pgdir"; is_root && chown postgres "$pgdir"
    as_pg "$pgbin/initdb -D $pgdir -A trust -U postgres >/dev/null" || { echo "initdb failed in $pgdir" >&2; exit 1; }
    pgclock=""; [[ -n "$fake" ]] && pgclock="FAKETIME='$fake' LD_PRELOAD='$lib' "
    as_pg "${pgclock}$pgbin/pg_ctl -D $pgdir -o '-p $pgport -k $pgdir -c listen_addresses=localhost -c max_connections=200 -c timezone=UTC' -w -t 60 -l $pgdir/postgres.log start >/dev/null" \
      || { tail -5 "$pgdir/postgres.log" >&2 || true; echo "the cluster did not start (port $pgport)" >&2; exit 1; }
    # A role that is not a superuser (superusers skip RLS: CLAUDE.md rule 27).
    psql -h localhost -p "$pgport" -U postgres -v ON_ERROR_STOP=1 -qAt -c "CREATE ROLE maca_app LOGIN PASSWORD 'maca_app'" >/dev/null
    psql -h localhost -p "$pgport" -U postgres -v ON_ERROR_STOP=1 -qAt -c "CREATE DATABASE $db OWNER maca_app" >/dev/null
    dburl="postgres://maca_app:maca_app@localhost:$pgport/$db"

    # Redis of its own (the socket relay and the status keys ignore the database number), real clock.
    redis-server --port "$redisport" --bind 127.0.0.1 --save '' --appendonly no --daemonize yes \
      --pidfile "$state/redis.pid" --logfile "$state/redis.log" --dir "$state" >/dev/null
    for _ in $(seq 1 40); do tcp_open 127.0.0.1 "$redisport" && break; sleep 0.25; done
    tcp_open 127.0.0.1 "$redisport" || { echo "redis did not start (port $redisport)" >&2; exit 1; }

    # The API's variables (D-a rule 6), the clock with them.
    sim_api_env
    api_env=("${SIM_API_ENV[@]}" "DATABASE_URL=$dburl" "REDIS_URL=redis://127.0.0.1:$redisport/0"
      "QUEUE_PREFIX=bull_stack_$name" "TEST_RUN=stack_$name" "UPLOAD_DIR=$uploads" "PRIVATE_DIR=$private")
    [[ -n "$fake" ]] && api_env+=("LD_PRELOAD=$lib" "FAKETIME=$fake" FAKETIME_DONT_FAKE_MONOTONIC=1)
    cd "$root/api"
    t0=$(date +%s)
    env -i "${api_env[@]}" node scripts/migrate.js > "$state/migrate.log" 2>&1 || { tail -5 "$state/migrate.log" >&2; echo "migrate failed: $state/migrate.log" >&2; exit 1; }
    echo "migrated $db in $(( $(date +%s) - t0 )) s"
    psql "$dburl" -v ON_ERROR_STOP=1 -qAt -c \
      "INSERT INTO platform_admins (auth0_user_id, email, is_active) VALUES ('sim-platform', 'sim@sim.invalid', true) ON CONFLICT DO NOTHING" >/dev/null

    i=0
    for p in $ports; do
      env -i "${api_env[@]}" "PORT=$p" "NODE_APP_INSTANCE=$i" nohup node --import ./test/support/register.mjs src/server.js > "$state/api-$p.log" 2>&1 &
      echo $! > "$state/api-$p.pid"
      i=$(( i + 1 ))
    done
    cd "$root"
    for p in $ports; do
      code=""
      for _ in $(seq 1 90); do
        code="$(curl -s -m 2 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$p/api/health" || true)"
        [[ "$code" == 200 ]] && break
        sim_api_pid_is "$(cat "$state/api-$p.pid")" "stack_$name" "$root/api" || { echo "api $p exited on start:" >&2; tail -20 "$state/api-$p.log" >&2; exit 1; }
        sleep 0.5
      done
      [[ "$code" == 200 ]] || { echo "api $p did not answer /api/health with 200 (log $state/api-$p.log)" >&2; exit 1; }
      echo "api $p: 200 (pid $(cat "$state/api-$p.pid"))"
    done

    if [[ -n "$fake" ]]; then
      echo "clock: faked, FAKETIME=$fake; target $(TZ="$tz" date -d "@$target" '+%a %Y-%m-%d %H:%M %Z') ($target_iso)"
    else
      echo "clock: real"
    fi
    if ! check_clocks; then
      echo "a clock does not read the target within 5 s (above): the stack is stopped" >&2
      exit 1
    fi
    {
      echo "# stack $name: sourced by stack.sh run (the runner on the stack's clock, with its bases)"
      printf 'export SIM_STACK=%q\n' "$name"
      printf 'export SIM_BASES=%q\n' "$bases"
      printf 'export SIM_CLOCK_AT=%q\n' "$target_iso"
      printf 'export SIM_CLOCK_TZ=%q\n' "$tz"
      if [[ -n "$fake" ]]; then
        printf 'export FAKETIME=%q\n' "$fake"
        printf 'export LD_PRELOAD=%q\n' "$lib"
        echo 'export FAKETIME_DONT_FAKE_MONOTONIC=1'
      fi
    } > "$state/env"
    started=1
    echo "stack $name is up: postgres $pgport, redis $redisport, bases $bases"
    # The next step: on a Friday stack, the Friday scenario (it books and sells
    # today, and must start before 17:15 at the venue); else S1's default.
    if [[ -n "$fake" && "$(TZ="$tz" date -d "@$target" +%u)" == 5 ]]; then
      echo "  bash sim/scripts/stack.sh run $name -- node sim/run.mjs --scenario sim/scenarios/friday-small.json --seed 42 --minutes 5"
      echo "  (start it before 17:15 at the venue: the stack's clock runs on from $(TZ="$tz" date -d "@$target" +%H:%M))"
    else
      echo "  bash sim/scripts/stack.sh run $name -- node sim/run.mjs --seed 42 --minutes 5"
    fi
    ;;

  run)
    [[ "${1:-}" == "--" ]] && shift
    [[ $# -gt 0 ]] || usage
    [[ -f "$state/env" ]] || { echo "no stack named $name is up: bash sim/scripts/stack.sh start $name ..." >&2; exit 2; }
    load_state
    for p in $ports; do
      sim_api_pid_is "$(cat "$state/api-$p.pid" 2>/dev/null)" "stack_$name" "$root/api" || { echo "api $p of stack $name is not running (bash sim/scripts/stack.sh status $name)" >&2; exit 2; }
    done
    . "$state/env"
    # The sampler beside the command (S4 story 6), then the command in this
    # script's place (exec): it keeps this pid, so a signal sent to it (Ctrl-C,
    # or kill <pid> of stack.sh run) reaches the runner itself, and the exit
    # code is the runner's. The sampler watches this pid, the runner's after
    # exec, and stops itself within 5 s of the runner's end (S4's review
    # round: a child in the foreground was left running when only this
    # script's pid was signalled).
    export SIM_USAGE="$state/usage.csv"
    sample_usage "$SIM_USAGE" "$$" > /dev/null 2> "$state/sampler.log" &
    exec "$@"
    ;;

  status)
    if [[ ! -f "$state/stack" ]]; then
      if pg_pid >/dev/null; then echo "no state for stack $name, but its cluster runs in $pgdir: bash sim/scripts/stack.sh stop $name"; exit 1; fi
      echo "stack $name: stopped (no state, no cluster)"; exit 3
    fi
    load_state
    up=0; down=0
    if pid="$(pg_pid)"; then echo "postgres  pid $pid, port $pgport, $pgdir"; up=$(( up + 1 ))
    else echo "postgres  not running$([[ -d "$pgdir" ]] && echo ", but $pgdir is there" || echo ", no cluster")"; down=$(( down + 1 )); fi
    pid="$(cat "$state/redis.pid" 2>/dev/null || true)"
    if sim_redis_pid_is "$pid" "$state"; then echo "redis     pid $pid, port $redisport"; up=$(( up + 1 ))
    else echo "redis     not running"; down=$(( down + 1 )); fi
    for p in $ports; do
      pid="$(cat "$state/api-$p.pid" 2>/dev/null || true)"
      if sim_api_pid_is "$pid" "stack_$name" "$root/api"; then
        echo "api $p  pid $pid, /api/health $(curl -s -m 3 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$p/api/health" || true)"; up=$(( up + 1 ))
      else
        echo "api $p  not running$(tcp_open 127.0.0.1 "$p" && echo " (something else answers on $p)" || true)"; down=$(( down + 1 ))
      fi
    done
    if [[ $down == 0 ]]; then
      if [[ -n "$fake" ]]; then echo "clock     faked, FAKETIME=$fake, target at start $(TZ="$tz" date -d "@$target" '+%a %Y-%m-%d %H:%M %Z') ($target_iso)"; else echo "clock     real"; fi
      check_clocks || echo "  a clock is more than 5 s from the target"
      echo "stack $name: running, bases $bases"; exit 0
    fi
    if [[ $up == 0 && ! -d "$pgdir" ]]; then echo "stack $name: stopped (no process, no cluster; logs in $state)"; exit 3; fi
    echo "stack $name: partly running ($up up, $down down): bash sim/scripts/stack.sh stop $name"; exit 1
    ;;

  stop)
    do_stop
    echo "stack $name: stopped (logs in $state)"
    ;;

  *)
    usage
    ;;
esac
