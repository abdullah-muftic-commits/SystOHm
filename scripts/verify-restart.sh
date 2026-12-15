#!/usr/bin/env bash
# Acceptance test 14: data remains intact after a server restart.
#   bash scripts/verify-restart.sh snapshot   # before restarting (e.g. docker compose restart, or a reboot)
#   bash scripts/verify-restart.sh compare    # afterwards: every table checksum must be identical
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; [ -f .env ] && . ./.env; set +a
FILE="${SNAPSHOT_FILE:-/tmp/systohm-restart-snapshot.txt}"
take() {
  for t in users profiles groups group_memberships resources documents document_versions file_versions messages tasks meetings decisions databases db_records pages audit_log; do
    printf '%s %s\n' "$t" "$(psql "$DATABASE_URL" -Atc "select count(*) || ':' || coalesce(md5(string_agg(md5(x::text), '' order by md5(x::text))), '-') from $t x")"
  done
}
case "${1:-}" in
  snapshot) take > "$FILE"; echo "Snapshot of $(wc -l < "$FILE") tables saved to $FILE. Restart the services, then run: $0 compare";;
  compare) take | diff -u "$FILE" - && echo "PASS: all tables identical after restart" || { echo "FAIL: data changed"; exit 1; };;
  *) echo "Usage: $0 snapshot|compare"; exit 2;;
esac
