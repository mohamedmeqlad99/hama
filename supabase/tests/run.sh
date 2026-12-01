#!/usr/bin/env bash
# Applies schema.sql, the optional patch and every migration (twice, to prove
# they are re-runnable) to a throwaway Postgres container, then runs the
# access-control tests. Needs Docker. Never points at a real project.
set -euo pipefail
cd "$(dirname "$0")/.."

name=hama-rls-test
docker rm -f "$name" >/dev/null 2>&1 || true
docker run -d --name "$name" -e POSTGRES_PASSWORD=test -e POSTGRES_DB=hama postgres:16-alpine >/dev/null
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
until docker exec "$name" psql -U postgres -d hama -c 'select 1' >/dev/null 2>&1; do sleep 1; done

run() { echo "== $1"; out=$(docker exec -i "$name" psql -U postgres -d hama -v ON_ERROR_STOP=1 -q < "$1" 2>&1) || { echo "$out"; exit 1; }; }

run tests/supabase_stub.sql
run schema.sql
run public_profiles_patch.sql
# setup_all.sql must match the migrations it is generated from.
tmp=$(mktemp); cp setup_all.sql "$tmp"; bash build_setup_all.sh >/dev/null
if ! cmp -s "$tmp" setup_all.sql; then echo "setup_all.sql is stale: run supabase/build_setup_all.sh"; exit 1; fi
rm -f "$tmp"
# A project that already ran the first migration, then the combined script twice.
run migrations/20261130120000_harden_social_and_progress.sql
run setup_all.sql
run setup_all.sql
run tests/fixtures.sql
echo "== tests/access_control.sql"
out=$(docker exec -i "$name" psql -U postgres -d hama < tests/access_control.sql 2>&1) || true
echo "$out" | grep -E 'pass:|FAIL|ERROR|PASSED' | sed 's/^.*NOTICE:  //'
echo "$out" | grep -q 'ALL ACCESS-CONTROL TESTS PASSED'
