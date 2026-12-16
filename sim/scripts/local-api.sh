#!/usr/bin/env bash
# A local API for the simulator (docs/SIMULATOR.md D2), never a deployed one.
#
#   bash sim/scripts/local-api.sh start [name] [port] [--fresh]   (defaults sim1, 3093)
#   bash sim/scripts/local-api.sh stop  [name]
#
# start: a database of its own (scripts/test-env.sh <name>: macaroonie_test_<name>,
# owned by maca_app, migrated, with its own Redis database and queue prefix), the
# simulator's platform admin row (the one SQL row: D3), then the API in test mode
# (the test sign-in) in the background, its pid in sim/.runs/api-<name>.pid, and a
# wait on /api/health (exit 1 when it never answers 200). --fresh drops the
# database first. It never empties tenants: each run makes its own. TZ=UTC, as
# on the server.
# stop: kills that pid only.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
runs="$root/sim/.runs"
cmd="${1:-}"
name="${2:-sim1}"
port="${3:-3093}"
fresh="${4:-}"
pidfile="$runs/api-$name.pid"
mkdir -p "$runs"

case "$cmd" in
  start)
    if [[ -f "$pidfile" ]] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
      echo "the simulator's API ($name) is already running, pid $(cat "$pidfile")"; exit 0
    fi
    export TZ=UTC
    pg_isready -q || { echo "Postgres is not running"; exit 1; }
    redis-cli ping >/dev/null 2>&1 || { echo "Redis is not running"; exit 1; }
    cd "$root"
    env_text="$(scripts/test-env.sh "$name" $fresh)"
    eval "$env_text"
    printf '%s\n' "$env_text" > "$runs/api-$name.env"
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -qAt -c \
      "INSERT INTO platform_admins (auth0_user_id, email, is_active) VALUES ('sim-platform', 'sim@sim.invalid', true) ON CONFLICT DO NOTHING" >/dev/null
    cd "$root/api"
    PORT="$port" LOG_LEVEL=warn nohup node --import ./test/support/register.mjs src/server.js > "$runs/api-$name.log" 2>&1 &
    echo $! > "$pidfile"
    for _ in $(seq 1 60); do
      curl -s -o /dev/null "http://127.0.0.1:$port/api/health" && break
      kill -0 "$(cat "$pidfile")" 2>/dev/null || { echo "the API exited on start:"; tail -20 "$runs/api-$name.log"; exit 1; }
      sleep 0.5
    done
    code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/api/health" || true)"
    echo "api $name on $port: $code"
    if [[ "$code" != "200" ]]; then
      echo "the API (pid $(cat "$pidfile")) did not answer /api/health with 200; its log is $runs/api-$name.log"
      exit 1
    fi
    ;;
  stop)
    if [[ -f "$pidfile" ]]; then
      kill "$(cat "$pidfile")" 2>/dev/null || true
      rm -f "$pidfile"
      echo "stopped the simulator's API ($name)"
    else
      echo "no API started for $name"
    fi
    ;;
  *)
    echo "usage: bash sim/scripts/local-api.sh start [name] [port] [--fresh] | stop [name]" >&2
    exit 2
    ;;
esac
