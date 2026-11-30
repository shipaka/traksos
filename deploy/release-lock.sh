#!/usr/bin/env bash
# Shared advisory host lock. Keep FD 9 open for the whole release; never unlink the lock file.
acquire_release_lock() {
  command -v flock >/dev/null 2>&1 || return 1
  exec 9>>"$1" || return 1
  if ! flock -n 9; then
    exec 9>&-
    return 1
  fi
}
