#!/usr/bin/env bash
# Stop the harness's API and Vite server:
#   HARNESS_DIR=<scratchpad>/h1 .claude/skills/macaroonie-browser-check/scripts/stop.sh
# The ports come from the ports.env start.sh wrote (else API_PORT / ADMIN_PORT,
# else 3049 / 5219). Only this harness's servers are stopped: the pids it saved,
# and on its ports a process whose command line names HARNESS_DIR (Vite's config)
# or an API started with this harness's TEST_RUN.
: "${HARNESS_DIR:?set HARNESS_DIR}"
[ -f "$HARNESS_DIR/ports.env" ] && . "$HARNESS_DIR/ports.env"
API_PORT="${API_PORT:-3049}"
ADMIN_PORT="${ADMIN_PORT:-5219}"
run=$(sed -n 's/^export TEST_RUN=//p' "$HARNESS_DIR/env.sh" 2>/dev/null)
pids=""
for f in api vite; do
  [ -f "$HARNESS_DIR/$f.pid" ] && pids="$pids $(cat "$HARNESS_DIR/$f.pid")"
  rm -f "$HARNESS_DIR/$f.pid"
done
for port in "$API_PORT" "$ADMIN_PORT"; do
  for pid in $(lsof -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null); do
    case "$(ps -o args= -p "$pid")" in
      *"$HARNESS_DIR/"*) pids="$pids $pid" ;;
      *src/server.js*)
        [ -n "$run" ] && tr '\0' '\n' < "/proc/$pid/environ" 2>/dev/null | grep -qx "TEST_RUN=$run" && pids="$pids $pid" ;;
    esac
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
