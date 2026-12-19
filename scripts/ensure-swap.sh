#!/usr/bin/env bash
# Makes sure the server has swap (outstanding 283, the memory study of 18 Dec
# 2026): the live box has 3,832 MB and had none, so the two API workers,
# Postgres, a reload's extra worker, a report PDF's browser and the deploy's
# own Vite builds could meet the out-of-memory killer together.
#
# Run by every deploy, as root, before the builds; setup.sh runs it on a new
# server. Does nothing when any swap is already on. Otherwise makes a swap
# file (SWAP_SIZE_MB, default 2048), turns it on, keeps it across reboots
# (/etc/fstab) and asks the kernel to use it only under pressure
# (vm.swappiness 10, /etc/sysctl.d). Never fails the deploy: without swap the
# server runs as it did before.
#
# Env for tests: SWAPFILE (the file's path), SWAP_SIZE_MB, FSTAB, SYSCTL_FILE,
# NO_INSTALL=1 (say what would happen, change nothing).

set -u

SWAPFILE=${SWAPFILE:-/swapfile}
SIZE_MB=${SWAP_SIZE_MB:-2048}
FSTAB=${FSTAB:-/etc/fstab}
SYSCTL_FILE=${SYSCTL_FILE:-/etc/sysctl.d/99-macaroonie-swap.conf}

# Any swap already on (a swap file, a partition, one made by hand): leave it.
if [ -n "$(swapon --show --noheadings 2>/dev/null)" ]; then
  echo "Swap: on ($(swapon --show --noheadings | awk '{print $1 " " $3}' | paste -sd ','))"
  exit 0
fi

if [ "${NO_INSTALL:-}" = "1" ]; then
  echo "Would make a ${SIZE_MB} MB swap file at $SWAPFILE"
  exit 0
fi

# A swap file left by an earlier try that is the right size: turn it on as it is.
if [ -f "$SWAPFILE" ] && [ "$(stat -c %s "$SWAPFILE" 2>/dev/null || echo 0)" -eq $((SIZE_MB * 1024 * 1024)) ] \
   && chmod 600 "$SWAPFILE" && swapon "$SWAPFILE" 2>/dev/null; then
  echo "Swap: turned on the existing $SWAPFILE"
else
  # Room for the file and 2 GB to spare on its disk, or no swap.
  DIR=$(dirname "$SWAPFILE")
  FREE_MB=$(df -Pm "$DIR" 2>/dev/null | awk 'NR == 2 {print $4}')
  if [ -z "$FREE_MB" ] || [ "$FREE_MB" -lt $((SIZE_MB + 2048)) ]; then
    echo "WARN: not enough free disk for a ${SIZE_MB} MB swap file (${FREE_MB:-unknown} MB free in $DIR); no swap"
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
