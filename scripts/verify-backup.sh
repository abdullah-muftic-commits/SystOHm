#!/usr/bin/env bash
# Acceptance test 15: proves that a fresh backup can be restored. Restores into a scratch database
# (never the live one), compares row counts of the main tables and verifies the audit hash chain.
# Needs a PostgreSQL role allowed to create databases: set ADMIN_DATABASE_URL (e.g. the postgres superuser).
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; [ -f .env ] && . ./.env; set +a
: "${ADMIN_DATABASE_URL:?Set ADMIN_DATABASE_URL to a role that can create databases}"
SCRATCH="systohm_restore_check_$$"
export BACKUP_DIR; BACKUP_DIR=$(mktemp -d)
bash scripts/backup.sh >/dev/null
SRC=$(ls -1d "$BACKUP_DIR"/*/ | tail -1)
psql "$ADMIN_DATABASE_URL" -qc "create database $SCRATCH"
trap 'psql "$ADMIN_DATABASE_URL" -qc "drop database if exists $SCRATCH" >/dev/null; rm -rf "$BACKUP_DIR"' EXIT
TARGET="${ADMIN_DATABASE_URL%/*}/$SCRATCH"
pg_restore --no-owner --exit-on-error --dbname="$TARGET" "$SRC/database.dump" 2>/dev/null || pg_restore --exit-on-error --dbname="$TARGET" "$SRC/database.dump"
fail=0
for t in users profiles groups group_memberships resources documents document_versions file_versions messages tasks meetings decisions audit_log; do
  a=$(psql "$DATABASE_URL" -Atc "select count(*) from $t"); b=$(psql "$TARGET" -Atc "select count(*) from $t")
  printf '%-20s live %-8s restored %-8s %s\n' "$t" "$a" "$b" "$([ "$a" = "$b" ] && echo ok || echo MISMATCH)"
  [ "$a" = "$b" ] || fail=1
done
chain=$(psql "$TARGET" -Atc "select ok from app.verify_audit_chain()")
echo "audit chain intact in restored copy: $chain"
[ "$chain" = "t" ] || fail=1
[ $fail = 0 ] && echo "PASS: backup restored completely" || { echo "FAIL"; exit 1; }
