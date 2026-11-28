#!/usr/bin/env bash
# Stop the harness's API and Vite server (HARNESS_DIR and ports as for start.sh).
: "${HARNESS_DIR:?set HARNESS_DIR}"
API_PORT="${API_PORT:-3049}"
ADMIN_PORT="${ADMIN_PORT:-5219}"
pids=""
for f in api vite; do
  [ -f "$HARNESS_DIR/$f.pid" ] && pids="$pids $(cat "$HARNESS_DIR/$f.pid")"
  rm -f "$HARNESS_DIR/$f.pid"
done
# Anything else on the harness's ports that this harness started: its command
# line names HARNESS_DIR (Vite's config) or it is the API from a checkout.
for port in "$API_PORT" "$ADMIN_PORT"; do
  for pid in $(lsof -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null); do
    case "$(ps -o args= -p "$pid")" in *"$HARNESS_DIR"*|*"src/server.js"*) pids="$pids $pid" ;; esac
  done
done
for pid in $pids; do kill "$pid" 2>/dev/null; done
# Vite can close its port and linger after SIGTERM: give it 5 s, then kill it.
alive=""
for i in 1 2 3 4 5; do
  alive=""; for pid in $pids; do kill -0 "$pid" 2>/dev/null && alive="$alive $pid"; done
  [ -z "$alive" ] && break
  sleep 1
done
for pid in $alive; do kill -9 "$pid" 2>/dev/null; done
for port in "$API_PORT" "$ADMIN_PORT"; do
  curl -s -o /dev/null -m 2 "localhost:$port/" && echo "port $port still answers" || echo "port $port free"
done
