#!/usr/bin/env bash
# A fresh database in each GitHub hosted Ubuntu 24.04 runner; never use a
# pre-existing cluster, a production URL, or pull an external Docker image.
set -euo pipefail

[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux && -n "${RUNNER_TEMP:-}" && -d "$RUNNER_TEMP" ]] ||
  { echo 'Only the GitHub-hosted CI runner may provision this PostgreSQL fixture.' >&2; exit 1; }
[[ "$(id -u)" != 0 ]] || { echo 'Refusing to provision PostgreSQL as root.' >&2; exit 1; }
database="${1:-postgres}"
[[ "$database" =~ ^[a-z][a-z0-9_]{0,62}$ && "$#" -le 1 ]] || { echo 'Invalid fixture database name.' >&2; exit 1; }
bin=/usr/lib/postgresql/16/bin
for tool in initdb pg_ctl pg_isready psql createdb; do
  [[ -x "$bin/$tool" ]] || { echo "Expected PostgreSQL 16 executable is missing: $tool" >&2; exit 1; }
done
unset PGHOST PGHOSTADDR PGPORT PGUSER PGDATABASE PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSFILE PGSSLMODE
if "$bin/pg_isready" -h 127.0.0.1 -p 5432 -t 1 >/dev/null 2>&1; then
  echo 'Port 5432 already has a PostgreSQL listener. Refusing to reuse a database.' >&2
  exit 1
fi
root="$(mktemp -d "$RUNNER_TEMP/traksos-postgres16.XXXXXXXX")"
data="$root/data"
log="$root/postgresql.log"
cleanup(){
  local status=$?
  if (( status != 0 )); then
    [[ ! -f "$log" ]] || tail -n 40 "$log" >&2
    "$bin/pg_ctl" -D "$data" -w -t 10 -m fast stop >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
args=(-D "$data" -U postgres --encoding=UTF8 --locale=C.UTF-8 --auth-local=trust)
export PGPASSWORD="${TRAKSOS_CI_PG_PASSWORD:-}"
if [[ -n "$PGPASSWORD" ]]; then
  (umask 077; printf '%s\n' "$PGPASSWORD" > "$root/password")
  args+=(--auth-host=scram-sha-256 --pwfile="$root/password")
else
  args+=(--auth-host=trust)
fi
"$bin/initdb" "${args[@]}" >/dev/null
rm -f -- "$root/password"
"$bin/pg_ctl" -D "$data" -l "$log" -w -t 30 \
  -o "-h 127.0.0.1 -p 5432 -c unix_socket_directories='' -c timezone=UTC -c listen_addresses=127.0.0.1" start
connection=(-h 127.0.0.1 -p 5432 -U postgres)
if [[ "$database" != postgres ]]; then "$bin/createdb" "${connection[@]}" "$database"; fi
version="$("$bin/psql" "${connection[@]}" -d "$database" -XAt -v ON_ERROR_STOP=1 -c 'show server_version_num')"
[[ "$version" =~ ^16[0-9]{4}$ ]] || { echo 'Fixture did not start PostgreSQL 16.' >&2; exit 1; }
echo "Isolated loopback fixture ready: PostgreSQL $version, database $database."
