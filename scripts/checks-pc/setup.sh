#!/usr/bin/env bash
# Makes this computer run Macaroonie's automatic checks in place of GitHub's
# machines (docs/CHECKS_PC.md). For a spare PC with Ubuntu 24.04 and nothing
# personal on it: whoever can change the repository can run programs here.
#
#   bash setup.sh --check     look only: is this computer fit, is the repository private
#   sudo bash setup.sh        set it up (asks for the token from GitHub)
#   sudo bash setup.sh        again: puts right what is missing, adds runners after an upgrade
#   sudo bash setup.sh --remove   take the runners off (asks for a removal token)
#
# What it does: installs Docker and the Postgres client, makes a user `checks`
# that can't use sudo, puts one GitHub runner in /home/checks for each test job
# this computer can run at once, starts them with the computer, keeps it from
# going to sleep and clears old test databases every hour.
#
# It refuses while the repository is public, because then a stranger's pull
# request could run here, and it refuses on Macaroonie's own server: the
# checks empty databases and would slow the tills down.
#
# RUNNERS=3 sudo -E bash setup.sh sets the number by hand.
set -euo pipefail

repo="${CHECKS_REPO:-mawegrzyn-ux/macaroonie}"
label="checks-pc"
user="checks"
home="/home/$user"
os_release="${OS_RELEASE_FILE:-/etc/os-release}"

say()  { printf '%s\n' "$*"; }
stop() { printf 'Stopped: %s\n' "$*" >&2; exit 1; }

# How many jobs at once: each is a test run, a Postgres and a Redis, about one
# processor thread and a half and 1.5 GB. A check has five of them.
runners_for() {
  local threads="$1" mem_gb="$2" by_cpu by_mem n
  by_cpu=$(( threads * 2 / 3 ))
  by_mem=$(( (mem_gb - 1) * 2 / 3 ))
  n=$(( by_cpu < by_mem ? by_cpu : by_mem ))
  (( n > 5 )) && n=5
  (( n < 1 )) && n=1
  echo "$n"
}

look() {
  local id="" version="" pages page_size disk code
  if [[ -r "$os_release" ]]; then
    id="$(. "$os_release"; echo "${ID:-}")"
    version="$(. "$os_release"; echo "${VERSION_ID:-}")"
  fi
  [[ "$id" == ubuntu ]] || stop "this needs Ubuntu 24.04, and this computer has ${id:-something else}."
  [[ "$version" == 24.04 ]] || say "Note: this was written for Ubuntu 24.04, and this is $version."
  [[ "$(uname -m)" == x86_64 ]] || stop "this needs an Intel or AMD processor (x86_64), and this is $(uname -m)."
  if [[ -d /home/ubuntu/app ]] || { command -v pm2 >/dev/null && pm2 jlist 2>/dev/null | grep -q macaroonie-api; }; then
    stop "this looks like Macaroonie's own server. Use a computer that does nothing else."
  fi
  threads="$(nproc)"
  pages="$(getconf _PHYS_PAGES)"; page_size="$(getconf PAGE_SIZE)"
  mem_gb=$(( (pages * page_size + 536870912) / 1073741824 ))
  disk="$(df -BG --output=avail / | tail -1 | tr -dc 0-9)"
  (( mem_gb >= 4 )) || stop "it has $mem_gb GB of memory, and the checks need at least 4."
  (( disk >= 30 )) || stop "it has $disk GB of disk free, and the checks need at least 30."
  count="${RUNNERS:-$(runners_for "$threads" "$mem_gb")}"
  [[ "$count" =~ ^[1-9][0-9]?$ ]] || stop "RUNNERS must be a number from 1, not \"$count\"."

  # GitHub answers 200 to anyone for a public repository and 404 for a private one.
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 "https://api.github.com/repos/$repo" || true)"
  say "Processor threads: $threads. Memory: $mem_gb GB. Disk free: $disk GB."
  say "Test jobs at once: $count (a check has five)."
  case "$code" in
    404) say "The repository is private: good." ;;
    200) stop "the repository is still public, so a stranger's pull request could run programs here. Make it private first." ;;
    *)   stop "GitHub didn't say whether the repository is private (answer: ${code:-none}). Check the internet connection and try again." ;;
  esac
}

ask_token() {
  local what="$1"
  token=""
  read -rsp "$what token (it won't show as you paste it): " token </dev/tty; echo
  [[ "$token" =~ ^[A-Za-z0-9]{20,}$ ]] || stop "that doesn't look like a token. It is the long code after --token on GitHub's page."
}

install_packages() {
  say "Installing Docker, the Postgres client and git..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q >/dev/null
  apt-get install -y -q docker.io postgresql-client git curl jq unzip zip python3 build-essential >/dev/null

  # Test databases answer this computer only, not the network it is on. The
  # images come from Google's copy of Docker Hub, which has no hourly limit,
  # and from Docker Hub when that has none.
  if [[ ! -e /etc/docker/daemon.json ]]; then
    mkdir -p /etc/docker
    cat > /etc/docker/daemon.json <<'JSON'
{
  "ip": "127.0.0.1",
  "default-network-opts": { "bridge": { "com.docker.network.bridge.host_binding_ipv4": "127.0.0.1" } },
  "registry-mirrors": ["https://mirror.gcr.io"],
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "2" }
}
JSON
    systemctl restart docker
  fi
  systemctl enable --now docker >/dev/null 2>&1
}

make_user() {
  id "$user" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$user"
  usermod -aG docker "$user"
}

stay_awake() {
  systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null 2>&1
}

# Test containers leave unnamed volumes behind, a database each: some hundred MB
# a check, so a busy day would fill the disk. Every hour, what nothing uses; once
# a night, images not used for a week.
tidy_up() {
  cat > /etc/cron.d/checks-pc <<'CRON'
SHELL=/bin/sh
PATH=/usr/sbin:/usr/bin:/sbin:/bin
17 * * * * root docker container prune -f --filter until=2h >/dev/null 2>&1; docker volume prune -f >/dev/null 2>&1
47 4 * * * root docker image prune -af --filter until=168h >/dev/null 2>&1
CRON
}

fetch_runner() {
  local answer name url digest
  answer="$(curl -fsSL --max-time 30 https://api.github.com/repos/actions/runner/releases/latest)" \
    || stop "couldn't ask GitHub for its runner program. Try again in a few minutes."
  read -r name url digest < <(jq -r '.assets[] | select(.name | test("^actions-runner-linux-x64-[0-9.]+\\.tar\\.gz$")) | [.name, .browser_download_url, (.digest // "none")] | @tsv' <<<"$answer") || true
  [[ -n "${name:-}" ]] || stop "GitHub's list has no runner program for this kind of computer."
  [[ "$digest" == sha256:* ]] || stop "GitHub gave no checksum for $name, so it can't be checked. Tell Claude."
  package="$home/$name"
  if [[ ! -s "$package" ]]; then
    say "Downloading GitHub's runner program ($name)..."
    curl -fsSL "$url" -o "$package.part" && mv "$package.part" "$package"
  fi
  echo "${digest#sha256:}  $package" | sha256sum -c --quiet - \
    || stop "the runner program that arrived is not the one GitHub published. Delete $package and try again."
  chown "$user:$user" "$package"
}

add_runner() {
  local n="$1" dir="$home/runner-$1"
  if [[ -f "$dir/.runner" ]]; then
    say "Runner $n is already connected."
  else
    say "Connecting runner $n..."
    sudo -u "$user" mkdir -p "$dir"
    sudo -u "$user" tar xzf "$package" -C "$dir"
    # Its own label and not GitHub's usual ones: only the jobs sent to
    # checks-pc come here.
    (cd "$dir" && ./bin/installdependencies.sh >/dev/null \
      && sudo -u "$user" ./config.sh --unattended --url "https://github.com/$repo" --token "$token" \
           --name "$(hostname)-$n" --no-default-labels --labels "$label" --work _work --replace >/dev/null) \
      || stop "runner $n could not connect. The token lasts an hour: get a new one and run this again."
  fi
  if ! ls /etc/systemd/system/actions.runner.*-"$n".service >/dev/null 2>&1; then
    (cd "$dir" && ./svc.sh install "$user" >/dev/null)
  fi
  (cd "$dir" && ./svc.sh start >/dev/null) || stop "runner $n is connected but would not start. Tell Claude what this prints: systemctl status 'actions.runner.*'"
}

set_up() {
  look
  local missing=0 n
  for n in $(seq 1 "$count"); do [[ -f "$home/runner-$n/.runner" ]] || missing=1; done
  if (( missing )); then
    say "On GitHub open the repository's Settings, Actions, Runners, New self-hosted runner,"
    say "choose Linux, and copy the code after --token. Ignore the page's other steps."
    ask_token "Registration"
  fi
  install_packages
  make_user
  stay_awake
  tidy_up
  if (( missing )); then fetch_runner; fi
  for n in $(seq 1 "$count"); do add_runner "$n"; done
  say ""
  say "Done. $count runner(s) are connected and start with this computer."
  say "GitHub's Runners page should show them as Idle. Nothing runs here until the"
  say "repository variable CHECKS_RUNNER is set to $label (docs/CHECKS_PC.md)."
}

take_off() {
  local dir
  ls -d "$home"/runner-* >/dev/null 2>&1 || stop "there are no runners here."
  say "On GitHub set CHECKS_RUNNER back first (docs/CHECKS_PC.md), or checks wait for this computer."
  say "Then open Settings, Actions, Runners, pick a runner, Remove, and copy the code after --token."
  ask_token "Removal"
  for dir in "$home"/runner-*; do
    (cd "$dir" && { ./svc.sh stop; ./svc.sh uninstall; } >/dev/null 2>&1 || true)
    (cd "$dir" && sudo -u "$user" ./config.sh remove --token "$token" >/dev/null) \
      && say "$(basename "$dir") is off." || say "$(basename "$dir") could not be taken off: remove it on GitHub's page."
  done
}

case "${1:-}" in
  --check)  look; say "This computer is fit. Nothing was changed." ;;
  "")       [[ "$(id -u)" == 0 ]] || stop "run it with sudo: sudo bash setup.sh"; set_up ;;
  --remove) [[ "$(id -u)" == 0 ]] || stop "run it with sudo: sudo bash setup.sh --remove"; take_off ;;
  *)        stop "I only know --check and --remove." ;;
esac
