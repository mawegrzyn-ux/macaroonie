#!/usr/bin/env bash
# A local API for the simulator (docs/SIMULATOR.md D2), never a deployed one.
#
#   bash sim/scripts/local-api.sh start [name] [port] [--fresh]   (defaults sim1, 3093)
#   bash sim/scripts/local-api.sh stop  [name]
#
# Never on the server: it refuses (exit 2) before anything else on a deployed
# checkout (/home/ubuntu/app, an api/.env with NODE_ENV=production, or a pm2
# app named macaroonie-api: D-a rule 7).
#
# start: checks Postgres and Redis over TCP (pg_isready -d "$PG_ADMIN_URL" when
# that is set, else -h localhost, then the local socket; Redis by bash's
# /dev/tcp on the host and port of REDIS_BASE_URL, default localhost:6379), so
# it also works where they are service containers, as on a CI runner. Then a
# database of its own (scripts/test-env.sh <name>: macaroonie_test_<name>,
# owned by maca_app, migrated, with its own Redis database and queue prefix),
# the simulator's platform admin row (the one SQL row: D3), then the API in
# test mode (the test sign-in) in the background, its pid in
# sim/.runs/api-<name>.pid, and a wait on /api/health (exit 1 when it never
# answers 200). The API gets a list of variables of its own under env -i and
# nothing else from this shell: no mail or model key reaches it (D-a rule 6).
# --fresh drops the database first. It never empties tenants: each run makes
# its own. TZ=UTC, as on the server. The real clock; for a Friday, several
# API processes or a Redis of its own, use stack.sh (Linux).
# stop: stops that pid only, once it is this launcher's API for that name
# (src/server.js, TEST_RUN=<name>, from this checkout's api/: a stale pid
# file never stops another process); SIGKILL when it has not stopped in 10 s.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
# shellcheck source=common.sh
. "$here/common.sh"
sim_refuse_deployed "$root"

runs="$root/sim/.runs"
cmd="${1:-}"
name="${2:-sim1}"
port="${3:-3093}"
fresh="${4:-}"
pidfile="$runs/api-$name.pid"
mkdir -p "$runs"

# Is something answering on host:port? bash's /dev/tcp: no redis-cli needed.
tcp_open() { (exec 3<>"/dev/tcp/$1/$2") 2>/dev/null; }

case "$cmd" in
  start)
    if [[ -f "$pidfile" ]] && sim_api_pid_is "$(cat "$pidfile")" "$name" "$root/api"; then
      echo "the simulator's API ($name) is already running, pid $(cat "$pidfile")"; exit 0
    fi
    [[ "$name" =~ ^[a-z0-9_]{1,30}$ ]] || { echo "bad name (a-z, 0-9, _): $name" >&2; exit 2; }
    [[ "$port" =~ ^[0-9]+$ ]] || { echo "bad port: $port" >&2; exit 2; }
    if [[ -n "${PG_ADMIN_URL:-}" ]]; then
      pg_isready -q -d "$PG_ADMIN_URL" || { echo "Postgres is not answering at PG_ADMIN_URL" >&2; exit 1; }
    else
      pg_isready -q -h localhost || pg_isready -q || { echo "Postgres is not running (localhost:5432 or the local socket)" >&2; exit 1; }
    fi
    redis="${REDIS_BASE_URL:-redis://localhost:6379}"
    hostport="${redis#*://}"; hostport="${hostport##*@}"; hostport="${hostport%%/*}"
    rhost="${hostport%%:*}"; rport="${hostport##*:}"; [[ "$rport" == "$hostport" ]] && rport=6379
    tcp_open "$rhost" "$rport" || { echo "Redis is not answering at $rhost:$rport" >&2; exit 1; }
    if tcp_open 127.0.0.1 "$port"; then echo "port $port is taken" >&2; exit 2; fi

    # test-env.sh makes and migrates the database: under env -i too, with
    # only what it reads (it never needs a key).
    keep=("PATH=$PATH" "HOME=${HOME:-/tmp}")
    for v in PG_ADMIN_URL REDIS_BASE_URL TMPDIR; do [[ -n "${!v:-}" ]] && keep+=("$v=${!v}"); done
    cd "$root"
    env_text="$(env -i "${keep[@]}" scripts/test-env.sh "$name" $fresh)"
    printf '%s\n' "$env_text" > "$runs/api-$name.env"
    # From its lines, only the run's own database, Redis, queue and folders.
    sim_api_env
    api_env=("${SIM_API_ENV[@]}" "PORT=$port" NODE_APP_INSTANCE=0)
    db_url=""
    while read -r word pair; do
      [[ "$word" == export ]] || continue
      case "${pair%%=*}" in
        TEST_RUN|DATABASE_URL|REDIS_URL|QUEUE_PREFIX|UPLOAD_DIR|PRIVATE_DIR) api_env+=("$pair") ;;
      esac
      [[ "${pair%%=*}" == DATABASE_URL ]] && db_url="${pair#*=}"
    done <<< "$env_text"
    [[ -n "$db_url" ]] || { echo "scripts/test-env.sh gave no DATABASE_URL" >&2; exit 1; }
    psql "$db_url" -v ON_ERROR_STOP=1 -qAt -c \
      "INSERT INTO platform_admins (auth0_user_id, email, is_active) VALUES ('sim-platform', 'sim@sim.invalid', true) ON CONFLICT DO NOTHING" >/dev/null
    cd "$root/api"
    # Never through src/preload.js (it loads api/.env): the test loader swaps in
    # the test sign-in the runner's probe needs.
    env -i "${api_env[@]}" nohup node --import ./test/support/register.mjs src/server.js > "$runs/api-$name.log" 2>&1 &
    echo $! > "$pidfile"
    for _ in $(seq 1 60); do
      curl -s -o /dev/null "http://127.0.0.1:$port/api/health" && break
      kill -0 "$(cat "$pidfile")" 2>/dev/null || { echo "the API exited on start:"; tail -20 "$runs/api-$name.log"; exit 1; }
      sleep 0.5
    done
    code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/api/health" || true)"
    echo "api $name on $port: $code (pid $(cat "$pidfile"), log $runs/api-$name.log)"
    if [[ "$code" != "200" ]]; then
      echo "the API (pid $(cat "$pidfile")) did not answer /api/health with 200; its log is $runs/api-$name.log"
      exit 1
    fi
    ;;
  stop)
    if [[ -f "$pidfile" ]]; then
      pid="$(cat "$pidfile")"
      if sim_api_pid_is "$pid" "$name" "$root/api"; then
        # As stack.sh does: SIGTERM, up to 10 s for its own shutdown (workers
        # finish their job), then SIGKILL. The pid file goes only once it is gone.
        kill "$pid" 2>/dev/null || true
        for _ in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
        if kill -0 "$pid" 2>/dev/null; then
          kill -9 "$pid" 2>/dev/null || true
          for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
        fi
        if kill -0 "$pid" 2>/dev/null; then
          echo "the simulator's API ($name, pid $pid) has not stopped yet; its pid file stays: run stop again" >&2
          exit 1
        fi
        echo "stopped the simulator's API ($name, pid $pid)"
      else
        echo "the simulator's API ($name) was not running"
      fi
      rm -f "$pidfile"
    else
      echo "no API started for $name"
    fi
    ;;
  *)
    echo "usage: bash sim/scripts/local-api.sh start [name] [port] [--fresh] | stop [name]" >&2
    exit 2
    ;;
esac
