# Sourced by local-api.sh and stack.sh (docs/SIMULATOR.md D-a rules 6 and 7):
# the refusal on a deployed checkout, and the one list of variables an API
# the simulator starts is given. Not run on its own.

# Exit 2, before anything else, on the live server: the deploy checks the
# whole repo out there (/home/ubuntu/app), so sim/ is there too, and
# scripts/test-env.sh would make roles and databases in the production
# cluster and use the production Redis (D-a rule 7). $1 is the repo root.
sim_refuse_deployed() {
  local root="$1" real why=""
  real="$(cd "$root" 2>/dev/null && pwd -P)" || real="$root"
  if [[ "$root" == /home/ubuntu/app || "$root" == /home/ubuntu/app/* || "$real" == /home/ubuntu/app || "$real" == /home/ubuntu/app/* ]]; then
    why="this checkout is /home/ubuntu/app, the live server's"
  elif [[ -f "$root/api/.env" ]] && grep -Eq '^[[:space:]]*(export[[:space:]]+)?NODE_ENV[[:space:]]*=[[:space:]]*["'"'"']?production' "$root/api/.env"; then
    why="api/.env sets NODE_ENV=production"
  elif sim_pm2_runs_api; then
    why="pm2 knows an app named macaroonie-api"
  fi
  if [[ -n "$why" ]]; then
    echo "Refused: $why. The simulator never runs on the server; run it on a computer of your own (docs/SIMULATOR.md D-a rule 7)." >&2
    exit 2
  fi
}

# True when pm2 is on the path and knows an app named macaroonie-api. Reads
# pm2's saved list first, and asks pm2 itself only when its daemon is already
# running, so the check never starts a pm2 daemon on a developer's computer.
sim_pm2_runs_api() {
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

# The variables every API the simulator starts gets, and nothing else from
# the caller's shell (D-a rule 6): no mail key (SENDGRID_API_KEY), no model key
# (ANTHROPIC_API_KEY), no Apify, Square or Auth0 management key, whatever the
# shell holds. Each launcher adds the port, the instance, its database, Redis,
# queue prefix and folders, and with --at the faked clock, then starts the API
# as: env -i "${SIM_API_ENV[@]}" ... node --import ./test/support/register.mjs src/server.js
sim_api_env() {
  SIM_API_ENV=(
    "PATH=$PATH"
    "HOME=${HOME:-/tmp}"
    TZ=UTC
    NODE_ENV=test
    LOG_LEVEL=warn
    AUTH0_DOMAIN=sim.invalid
    AUTH0_AUDIENCE=https://api.sim.invalid
    STRIPE_SECRET_KEY=sk_test_ci
    EMAIL_FROM=noreply@sim.invalid
  )
}

# The pid's command line holds the text: so a pid file left from an earlier
# run never stops a process that later took its number.
sim_pid_is() {
  local pid="$1" text="$2"
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  if [[ -d /proc/self ]]; then
    [[ -r "/proc/$pid/cmdline" ]] || return 1
    tr '\0' ' ' < "/proc/$pid/cmdline" | grep -qF -- "$text"
  else
    ps -p "$pid" -o command= 2>/dev/null | grep -qF -- "$text"
  fi
}
