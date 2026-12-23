# scripts/refuse-deployed.sh: sourced (not run) by the developer scripts that
# make, empty or serve a test database: scripts/test-env.sh, the browser
# harness's start.sh and the fake-clock runner (.claude/skills/). On the live
# server they would make roles and databases in the production cluster and
# start a second API beside the real one.
#
#   . "$root/scripts/refuse-deployed.sh"
#   refuse_deployed "$root" "scripts/test-env.sh"
#
# refuse_deployed <checkout> <what> exits 2, saying why, when the checkout
# looks like the live server's. The signs:
#   - the checkout is /home/ubuntu/app or /home/ubuntu/app-next (the live app
#     and the folder the deploy builds in, docs/claude/areas/infra.md) or
#     inside one, as given or with its links resolved;
#   - its api/.env sets NODE_ENV=production;
#   - pm2 knows an app named macaroonie-api (its saved list, or a daemon that
#     is already running: the check never starts one).
# They are the simulator's own signs (sim_refuse_deployed in
# sim/scripts/common.sh, kept there because sim/ is a closed folder): change
# both together.

refuse_deployed() {
  local root="$1" what="${2:-this script}" real why=""
  real="$(cd "$root" 2>/dev/null && pwd -P)" || real="$root"
  if [[ "$root/" == /home/ubuntu/app/* || "$real/" == /home/ubuntu/app/* || "$root/" == /home/ubuntu/app-next/* || "$real/" == /home/ubuntu/app-next/* ]]; then
    why="this checkout is in /home/ubuntu/app or app-next, the live server's"
  elif [[ -f "$root/api/.env" ]] && grep -Eq '^[[:space:]]*(export[[:space:]]+)?NODE_ENV[[:space:]]*=[[:space:]]*["'"'"']?production' "$root/api/.env"; then
    why="api/.env sets NODE_ENV=production"
  elif refuse_deployed_pm2_runs_api; then
    why="pm2 knows an app named macaroonie-api"
  fi
  if [[ -n "$why" ]]; then
    echo "Refused: $why. $what makes and empties test databases and never runs on the server; run it on a computer of your own (docs/claude/areas/infra.md)." >&2
    exit 2
  fi
}

# True when pm2 is on the path and knows an app named macaroonie-api. Reads
# pm2's saved list first, and asks pm2 itself only when its daemon is already
# running.
refuse_deployed_pm2_runs_api() {
  command -v pm2 >/dev/null 2>&1 || return 1
  local home="${PM2_HOME:-${HOME:-/root}/.pm2}" f pid
  local named='"name"[[:space:]]*:[[:space:]]*"macaroonie-api"'
  for f in "$home/dump.pm2" /home/ubuntu/.pm2/dump.pm2; do
    [[ -r "$f" ]] && grep -Eq "$named" "$f" && return 0
  done
  pid="$(cat "$home/pm2.pid" 2>/dev/null)" || return 1
  [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null || return 1
  pm2 jlist 2>/dev/null | grep -Eq "$named"
}
