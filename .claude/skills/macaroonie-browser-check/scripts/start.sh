#!/usr/bin/env bash
# Browser check harness: seed a database of its own, then run the API with the
# test auth stub and the admin's Vite dev server signed in by a stand-in Auth0.
#
#   HARNESS_DIR=<scratchpad>/h1 .claude/skills/macaroonie-browser-check/scripts/start.sh [seed.mjs]
#
# Environment (all optional but HARNESS_DIR):
#   HARNESS_DIR    where the harness keeps its files, logs and pids (the scratchpad)
#   HARNESS_REPO   the checkout to serve (default: the repo this script is in); a
#                  worktree needs its api/ and admin/ node_modules linked first
#   HARNESS_DB     the test-env name of its database (default harness): never the
#                  API tests' own, since the seed empties it
#   API_PORT       default 3049     ADMIN_PORT   default 5219 (kept in ports.env for
#                  stop.sh and the check)
#   ANTHROPIC_BASE_URL, ANTHROPIC_API_KEY   pass both for Pepper with a stand-in model
# Running it again stops this harness's API and Vite first, so it reseeds and
# loads api/src edits. A port another process holds is refused, and a server
# that exits on start fails the script.
# The seed (default seed-basic.mjs beside this script) prints one JSON line of
# ids last; it is kept in $HARNESS_DIR/seed.json for the check to read.
# The API listens on 127.0.0.1 only (HOST, api/src/config/env.js), and the
# script refuses (exit 2) to run in a deployed checkout, this one or
# HARNESS_REPO (scripts/refuse-deployed.sh).
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
: "${HARNESS_DIR:?set HARNESS_DIR to a folder in the scratchpad}"
REPO="${HARNESS_REPO:-$here/../../../..}"
REPO="$(cd "$REPO" 2>/dev/null && pwd)" || { echo "no such checkout: ${HARNESS_REPO:-}"; exit 1; }
own="$(cd "$here/../../../.." && pwd)"
for r in "$REPO" "$own"; do
  if [ -f "$r/scripts/refuse-deployed.sh" ]; then . "$r/scripts/refuse-deployed.sh"; break; fi
done
declare -F refuse_deployed >/dev/null || { echo "no scripts/refuse-deployed.sh in $REPO or $own"; exit 1; }
refuse_deployed "$REPO" "The browser check harness"
refuse_deployed "$own" "The browser check harness"
DB="${HARNESS_DB:-harness}"
API_PORT="${API_PORT:-3049}"
ADMIN_PORT="${ADMIN_PORT:-5219}"
SEED="${1:-$here/seed-basic.mjs}"
[ -f "$SEED" ] || { echo "no such seed: $SEED"; exit 1; }
SEED="$(cd "$(dirname "$SEED")" && pwd)/$(basename "$SEED")"
mkdir -p "$HARNESS_DIR"
H="$(cd "$HARNESS_DIR" && pwd)"
for d in api admin; do
  [ -e "$REPO/$d/node_modules" ] || { echo "$REPO/$d/node_modules is missing: link the main checkout's (macaroonie-test-db)"; exit 1; }
done

# This harness's own servers from an earlier run go first; anything else on the
# ports is another check's, so refuse rather than test against it.
HARNESS_DIR="$H" "$here/stop.sh" >/dev/null 2>&1
for port in "$API_PORT" "$ADMIN_PORT"; do
  if lsof -t -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "port $port is in use by another process: stop that harness or set API_PORT / ADMIN_PORT"
    exit 1
  fi
done
printf 'API_PORT=%s\nADMIN_PORT=%s\n' "$API_PORT" "$ADMIN_PORT" > "$H/ports.env"

pg_isready -q || service postgresql start >/dev/null
redis-cli ping >/dev/null 2>&1 || redis-server --daemonize yes >/dev/null

# The database and its environment, saved so later commands can source it.
"$REPO/scripts/test-env.sh" "$DB" > "$H/env.sh" || { echo "test-env failed"; exit 1; }
. "$H/env.sh"
export HARNESS_REPO="$REPO"

# The stand-in and a Vite config that merges the admin's own. A config outside
# admin/ finds vite through a node_modules link to admin's. /ws goes to the API
# too: the staff socket checks its token with verifyAccessToken(), which the
# test stub answers for "test:<sub>" as the API's requests are (13 Dec 2026).
cp "$here/auth0-stand-in.jsx" "$H/auth0-stand-in.jsx"
ln -sfn "$REPO/admin/node_modules" "$H/node_modules"
cat > "$H/vite.harness.config.mjs" <<EOF
import { mergeConfig } from 'vite'
import base from '$REPO/admin/vite.config.js'
const API = 'http://127.0.0.1:$API_PORT'
const merged = mergeConfig(base, {
  resolve: { alias: { '@auth0/auth0-react': '$H/auth0-stand-in.jsx' } },
  server: { fs: { strict: false } },
})
// The API's own paths, as nginx sends them (CLAUDE.md rule 21).
merged.server.proxy = { '/api': API, '/webhooks': API, '/manage': API, '/reservations': API, '/widget-api': API, '/order-api': API, '/uploads': API, '/template-assets': API, '/ws': { target: 'ws://127.0.0.1:$API_PORT', ws: true } }
export default merged
EOF

cd "$REPO/api" || exit 1
node --import ./test/support/register.mjs "$SEED" > "$H/seed.log" 2>&1 || { echo "seed failed"; tail -20 "$H/seed.log"; exit 1; }
grep '^{' "$H/seed.log" | tail -1 > "$H/seed.json"

HOST=127.0.0.1 PORT=$API_PORT LOG_LEVEL=warn nohup node --import ./test/support/register.mjs src/server.js > "$H/api.log" 2>&1 &
echo $! > "$H/api.pid"
cd "$REPO/admin" || exit 1
# vite itself, not npx: the pid saved must be the server, for stop.sh.
nohup ./node_modules/.bin/vite --config "$H/vite.harness.config.mjs" --port "$ADMIN_PORT" --strictPort > "$H/vite.log" 2>&1 &
echo $! > "$H/vite.pid"

for i in $(seq 1 60); do curl -s -o /dev/null "127.0.0.1:$API_PORT/api/health" && break; sleep 0.5; done
for i in $(seq 1 60); do curl -s -o /dev/null "localhost:$ADMIN_PORT/" && break; sleep 0.5; done
# Both must be the processes started here, still running.
for f in api vite; do
  kill -0 "$(cat "$H/$f.pid")" 2>/dev/null || { echo "$f exited on start:"; tail -20 "$H/$f.log"; exit 1; }
done
curl -s -o /dev/null -w "api %{http_code}\n" "127.0.0.1:$API_PORT/api/health"
curl -s -o /dev/null -w "admin %{http_code}\n" "localhost:$ADMIN_PORT/"
echo "seed: $(cat "$H/seed.json")"
