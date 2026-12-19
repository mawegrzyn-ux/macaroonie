#!/usr/bin/env bash
# Makes sure the server has swap (outstanding 283, the memory study of 18 Dec
# 2026): the live box has 3,832 MB and had none, so the two API workers,
# Postgres, a reload's extra worker, a report PDF's browser and the deploy's
# own Vite builds could meet the out-of-memory killer together.
#
# Run by every deploy, as root, before the builds; setup.sh runs it on a new
# server. Leaves any other swap alone (a partition, one made by hand).
# Otherwise makes a swap file (SWAP_SIZE_MB, default 2048) and turns it on,
# then, also when that file is already on, keeps it across reboots
# (/etc/fstab) and asks the kernel to use it only under pressure
# (vm.swappiness 10, /etc/sysctl.d). Never fails the deploy: without swap the
# server runs as it did before.
#
# Env for tests: SWAPFILE (the file's path), SWAP_SIZE_MB, FSTAB, SYSCTL_FILE,
# SWAP_LOCK (the lock file), NO_INSTALL=1 (say what would happen, change
# nothing).

set -u

SWAPFILE=${SWAPFILE:-/swapfile}
SIZE_MB=${SWAP_SIZE_MB:-2048}
FSTAB=${FSTAB:-/etc/fstab}
SYSCTL_FILE=${SYSCTL_FILE:-/etc/sysctl.d/99-macaroonie-swap.conf}
LOCK=${SWAP_LOCK:-/run/ensure-swap.lock}

# Two deploys at once (two pushes a minute apart): only one may make the file,
# or one's clean-up can switch off and delete the other's.
if command -v flock >/dev/null 2>&1 && { exec 9>"$LOCK"; } 2>/dev/null; then
  if ! flock -n 9; then
    echo "Swap: another deploy is checking it; skipped"
    exit 0
  fi
fi

# Swap that isn't our file (a partition, one made by hand): leave it all.
ACTIVE=$(swapon --show --noheadings 2>/dev/null | awk '{print $1}')
if [ -n "$ACTIVE" ] && ! printf '%s\n' "$ACTIVE" | grep -qxF "$SWAPFILE"; then
  echo "Swap: on ($(swapon --show --noheadings | awk '{print $1 " " $3}' | paste -sd ','))"
  exit 0
fi

if [ "${NO_INSTALL:-}" = "1" ]; then
  if [ -n "$ACTIVE" ]; then
    echo "Swap: on ($SWAPFILE); would check $FSTAB and vm.swappiness"
  else
    echo "Would make a ${SIZE_MB} MB swap file at $SWAPFILE"
  fi
  exit 0
fi

if [ -n "$ACTIVE" ]; then
  # Ours is on already: only the fstab line and swappiness below, which an
  # earlier run may not have reached (its session cut off after swapon).
  echo "Swap: on ($SWAPFILE)"
# A swap file left by an earlier try that is the right size: turn it on as it is.
elif [ -f "$SWAPFILE" ] && [ "$(stat -c %s "$SWAPFILE" 2>/dev/null || echo 0)" -eq $((SIZE_MB * 1024 * 1024)) ] \
   && chmod 600 "$SWAPFILE" && swapon "$SWAPFILE" 2>/dev/null; then
  echo "Swap: turned on the existing $SWAPFILE"
else
  # Room for the file and 2 GB to spare on its disk, or no swap. A file left
  # by an earlier try is about to go, so its space counts as free (not when
  # it is a link: removing that frees nothing).
  DIR=$(dirname "$SWAPFILE")
  FREE_MB=$(df -Pm "$DIR" 2>/dev/null | awk 'NR == 2 {print $4}')
  case $FREE_MB in
    ''|*[!0-9]*)
      echo "WARN: couldn't read the free disk in $DIR; no swap"
      exit 0
      ;;
  esac
  if [ -f "$SWAPFILE" ] && [ ! -L "$SWAPFILE" ]; then
    OLD_BYTES=$(stat -c %s "$SWAPFILE" 2>/dev/null || echo 0)
    case $OLD_BYTES in ''|*[!0-9]*) OLD_BYTES=0 ;; esac
    FREE_MB=$((FREE_MB + OLD_BYTES / 1048576))
  fi
  if [ "$FREE_MB" -lt $((SIZE_MB + 2048)) ]; then
    echo "WARN: not enough free disk for a ${SIZE_MB} MB swap file (${FREE_MB} MB free in $DIR); no swap"
    exit 0
  fi
  rm -f "$SWAPFILE"
  # fallocate is quick; a filesystem that can't take it gets a file written out.
  if ! fallocate -l "${SIZE_MB}M" "$SWAPFILE" 2>/dev/null; then
    rm -f "$SWAPFILE"
    if ! dd if=/dev/zero of="$SWAPFILE" bs=1M count="$SIZE_MB" status=none; then
      rm -f "$SWAPFILE"
      echo "WARN: couldn't write a swap file at $SWAPFILE; no swap"
      exit 0
    fi
  fi
  chmod 600 "$SWAPFILE"
  if ! mkswap "$SWAPFILE" >/dev/null || ! swapon "$SWAPFILE"; then
    swapoff "$SWAPFILE" 2>/dev/null
    rm -f "$SWAPFILE"
    echo "WARN: couldn't turn on swap at $SWAPFILE; no swap"
    exit 0
  fi
  echo "Swap: made and turned on a ${SIZE_MB} MB swap file at $SWAPFILE"
fi

# On again after a reboot (once in fstab, whatever ran before).
if ! awk -v f="$SWAPFILE" '$1 == f && $3 == "swap" {found = 1} END {exit !found}' "$FSTAB" 2>/dev/null; then
  # A last line with no newline would run into ours, and a broken fstab can stop a boot.
  if [ -s "$FSTAB" ] && [ -n "$(tail -c 1 "$FSTAB")" ]; then echo >> "$FSTAB"; fi
  echo "$SWAPFILE none swap sw 0 0" >> "$FSTAB" && echo "Swap: added to $FSTAB" \
    || echo "WARN: couldn't add $SWAPFILE to $FSTAB (swap is off again after a reboot)"
fi

# Swap only under pressure: the kernel keeps the API and Postgres in memory
# while there is room, and swaps out only what has been idle.
if [ "$(cat "$SYSCTL_FILE" 2>/dev/null)" != "vm.swappiness = 10" ]; then
  echo "vm.swappiness = 10" > "$SYSCTL_FILE" 2>/dev/null || echo "WARN: couldn't write $SYSCTL_FILE"
fi
sysctl -q -w vm.swappiness=10 2>/dev/null || echo "WARN: couldn't set vm.swappiness"
exit 0
