#!/usr/bin/env bash
# Runs the shipped SQL against a real Postgres, in the order the user runs it.
#   ./tools/sql_harness/run.sh          (needs a local postgres; see README)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DB="${DB:-pf_harness}"
PSQL=(psql -q -v ON_ERROR_STOP=1 -X -d "$DB")

sudo -u postgres dropdb --if-exists "$DB" >/dev/null 2>&1
sudo -u postgres createdb "$DB" || exit 1
sudo -u postgres psql -q -d "$DB" -c "grant all on schema public to postgres" >/dev/null

fail=0
run () { # run <label> <file>
  local label="$1" file="$2"
  # stdin, not -f: the postgres OS user cannot traverse a 0700 home directory
  if out=$(sudo -u postgres "${PSQL[@]}" -f - < "$file" 2>&1); then
    printf "  ok    %s\n" "$label"
  else
    printf "  FAIL  %s\n" "$label"
    printf "%s\n" "$out" | grep -vE "NOTICE|does not exist, skipping|already exists, skipping" | grep -E "ERROR|LINE [0-9]|HINT|DETAIL|psql:" | head -10 | sed 's/^/        /'
    fail=1
  fi
}

echo "postgres: $(sudo -u postgres psql -tAX -d "$DB" -c 'select version()' | cut -d, -f1)"
run "harness stub"      "$ROOT/tools/sql_harness/00-supabase-stub.sql"

# twice: the second pass is the idempotency test. Every file claims to be
# re-runnable, and the only way to know is to run it again on a full database.
for pass in 1 2; do
  echo "  -- pass $pass"
  run "schema.sql"      "$ROOT/supabase/schema.sql"
  run "seed.sql"        "$ROOT/supabase/seed.sql"
  for m in "$ROOT"/supabase/migrations/*.sql; do
    run "migrations/$(basename "$m")" "$m"
  done
  run "verify.sql"      "$ROOT/supabase/verify.sql"
  if [ -f "$ROOT/supabase/extras/20261119090600_platform_settings.sql" ]; then
    run "extras/platform_settings.sql" "$ROOT/supabase/extras/20261119090600_platform_settings.sql"
  fi
done

# verify.sql reports rather than fails, so ask it the question the user asks:
# "is anything missing?" Every row should say ok.
miss=$(sudo -u postgres "${PSQL[@]}" -t -f - < "$ROOT/supabase/verify.sql" 2>&1 | grep -c "MISSING" || true)
if [ "${miss:-1}" = "0" ]; then
  printf "  ok    verify.sql reports nothing missing\n"
else
  printf "  FAIL  verify.sql reports %s missing thing(s)\n" "${miss:-?}"
  sudo -u postgres "${PSQL[@]}" -t -f - < "$ROOT/supabase/verify.sql" 2>&1 | grep "MISSING" | head -10 | sed 's/^/        /'
  fail=1
fi

echo "  -- behaviour"
if out=$(sudo -u postgres "${PSQL[@]}" -f - < "$ROOT/tools/sql_harness/10-behaviour.sql" 2>&1); then
  printf "  ok    behaviour · %s\n" "$(printf '%s' "$out" | grep -oE 'all [0-9]+ behaviour checks passed' | tail -1)"
else
  printf "  FAIL  behaviour\n"
  printf "%s\n" "$out" | grep -E "FAIL|ERROR|passed" | head -10 | sed 's/^/        /'
  fail=1
fi

echo
if [ "$fail" = 0 ]; then echo "ALL  FILES  APPLY  CLEANLY"; else echo "SOMETHING FAILED (see above)"; fi
exit "$fail"
