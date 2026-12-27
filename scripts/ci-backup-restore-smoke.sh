#!/usr/bin/env bash
# Synthetic archive restore only, never production backup or deployment.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == Linux && $(id -u) != 0 && -n ${RUNNER_TEMP:-} && -d $RUNNER_TEMP ]] || { echo 'Hosted disposable runner only' >&2; exit 1; }
unset PGHOST PGHOSTADDR PGPORT PGUSER PGDATABASE PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSFILE PGSSLMODE PGPASSWORD
export PGPASSFILE=/dev/null
bin=/usr/lib/postgresql/16/bin
for tool in psql createdb dropdb pg_dump pg_restore; do [[ -x "$bin/$tool" ]] || { echo "Missing PostgreSQL 16 executable: $tool" >&2; exit 1; }; done
conn=(-h 127.0.0.1 -p 5432 -U postgres -w)
psqlq(){ "$bin/psql" "${conn[@]}" -XAtq -v ON_ERROR_STOP=1 "$@"; }
root=$(realpath -e -- "$RUNNER_TEMP")
data=$(psqlq -d postgres -c 'show data_directory')
data=$(realpath -e -- "$data"); cluster=$(dirname -- "$data")
[[ $(basename -- "$data") == data && $(dirname -- "$cluster") == "$root" && $(basename -- "$cluster") == traksos-postgres16.* ]] || { echo 'Not the isolated CI cluster' >&2; exit 1; }
[[ $(psqlq -d postgres -c 'show server_version_num') =~ ^16[0-9]{4}$ ]] || exit 1
[[ ${GITHUB_RUN_ID:-} =~ ^[0-9]+$ && ${GITHUB_RUN_ATTEMPT:-} =~ ^[0-9]+$ ]] || exit 1
src="ci_restore_src_${GITHUB_RUN_ID}_${GITHUB_RUN_ATTEMPT}_$$"
dst="ci_restore_dst_${GITHUB_RUN_ID}_${GITHUB_RUN_ATTEMPT}_$$"
[[ ${#src} -le 63 && ${#dst} -le 63 ]] || exit 1
tmp=$(mktemp -d "$root/traksos-ci-restore.XXXXXXXX")
src_created=0; dst_created=0
cleanup(){ local rc=$?; trap - EXIT; if (( dst_created )); then "$bin/dropdb" "${conn[@]}" "$dst" || rc=1; fi; if (( src_created )); then "$bin/dropdb" "${conn[@]}" "$src" || rc=1; fi; rm -f -- "$tmp/archive.dump" "$tmp/source.txt" "$tmp/recovered.txt" || rc=1; rmdir -- "$tmp" || rc=1; exit "$rc"; }
trap cleanup EXIT
"$bin/createdb" "${conn[@]}" "$src"; src_created=1
"$bin/createdb" "${conn[@]}" "$dst"; dst_created=1
migrate(){ env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test APP_SECRET=ci-restore-fixture-only SMS_PROVIDER=log PAYMENT_PROVIDER=mock DATABASE_URL="postgres://postgres@127.0.0.1:5432/$1" node --import tsx server/src/db/migrate.ts; }
migrate "$src" >/dev/null
psqlq -d "$src" -c "insert into settings(key,value) values ('ci.backup.restore.fixture','{\"marker\":\"synthetic-only\"}'::jsonb)"
psqlq -d "$src" -c 'select name from schema_migrations order by name collate "C"' > "$tmp/source.txt"
[[ -s "$tmp/source.txt" ]]
"$bin/pg_dump" "${conn[@]}" -Fc -f "$tmp/archive.dump" "$src"
"$bin/pg_restore" --list "$tmp/archive.dump" >/dev/null
"$bin/pg_restore" "${conn[@]}" --exit-on-error -d "$dst" "$tmp/archive.dump"
psqlq -d "$dst" -c 'select name from schema_migrations order by name collate "C"' > "$tmp/recovered.txt"
cmp --silent "$tmp/source.txt" "$tmp/recovered.txt"
[[ $(psqlq -d "$dst" -c "select value->>'marker' from settings where key='ci.backup.restore.fixture'") == synthetic-only ]]
[[ $(migrate "$dst") == 'Миграции уже применены' ]]
echo 'PASS synthetic PostgreSQL archive restored with exact migration journal and sentinel'
