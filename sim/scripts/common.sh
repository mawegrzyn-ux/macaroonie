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
  if [[ "$root/" == /home/ubuntu/app/* || "$real/" == /home/ubuntu/app/* || "$root/" == /home/ubuntu/app-next/* || "$real/" == /home/ubuntu/app-next/* ]]; then
    why="this checkout is in /home/ubuntu/app or app-next, the live server's"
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
# HOST=127.0.0.1: the API answers on this computer only. It takes the test
# sign-in, so anyone who could reach it could act as the platform admin
# (outstanding 268). The launchers check their APIs on 127.0.0.1, and a run's
# base names it too (http://127.0.0.1:<port>).
sim_api_env() {
  SIM_API_ENV=(
    "PATH=$PATH"
    "HOME=${HOME:-/tmp}"
    HOST=127.0.0.1
    TZ=UTC
    NODE_ENV=test
    LOG_LEVEL=warn
    AUTH0_DOMAIN=sim.invalid
    AUTH0_AUDIENCE=https://api.sim.invalid
    STRIPE_SECRET_KEY=sk_test_ci
    EMAIL_FROM=noreply@sim.invalid
  )
}

# Is the pid this launcher's own API? Its command line runs src/server.js,
# its environment holds TEST_RUN=<run> (each launcher gives its API its own:
# local-api.sh the name, stack.sh stack_<name>) and, where /proc is, it runs
# from <api dir> (this checkout's api/). A text shared by every API (src/
# server.js alone) is not enough: sim/.runs survives a restart, pids start low
# again, and a stale pid file must never stop a process that later took the
# number, another checkout's API or anything else. $1 pid, $2 run, $3 api dir.
sim_api_pid_is() {
  local pid="$1" run="$2" dir="$3" real
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  if [[ -d /proc/self ]]; then
    [[ -r "/proc/$pid/cmdline" && -r "/proc/$pid/environ" ]] || return 1
    tr '\0' '\n' < "/proc/$pid/cmdline" | grep -qx 'src/server.js' || return 1
    tr '\0' '\n' < "/proc/$pid/environ" | grep -qxF "TEST_RUN=$run" || return 1
    real="$(cd "$dir" 2>/dev/null && pwd -P)" || return 1
    [[ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" == "$real" ]]
  else
    # A Mac has no /proc: ps -E prints a process's environment after its
    # command line (for your own processes), so the run's TEST_RUN is checked
    # there; the folder is not.
    ps -wwE -p "$pid" -o command= 2>/dev/null | grep -F -- 'src/server.js' | grep -qE -- "(^| )TEST_RUN=$run( |\$)"
  fi
}

# Is the pid this stack's own Redis? A redis-server whose folder is the
# stack's state folder (stack.sh starts it with --dir there, and Redis moves
# into it), so another Redis (the shared one on 6379, another stack's) never
# passes. Linux only, as stack.sh is. $1 pid, $2 the stack's state folder.
sim_redis_pid_is() {
  local pid="$1" dir="$2" real
  [[ "$pid" =~ ^[0-9]+$ && -r "/proc/$pid/cmdline" ]] || return 1
  tr '\0' ' ' < "/proc/$pid/cmdline" | grep -qF -- 'redis-server' || return 1
  real="$(cd "$dir" 2>/dev/null && pwd -P)" || return 1
  [[ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" == "$real" ]]
}
