#!/usr/bin/env bash
# SystOHm Connect — backup.
# Creates backups/<UTC timestamp>/ with:
#   database.dump   PostgreSQL custom-format dump (pg_dump -Fc), including row-level security policies and grants
#   storage.tar.gz  uploaded files (local storage driver only; for S3 use the provider's versioning/replication)
#   manifest.txt    sizes and SHA-256 checksums, checked by restore.sh
# Usage: npm run backup            (reads DATABASE_URL and STORAGE_LOCAL_DIR from .env)
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; [ -f .env ] && . ./.env; [ -f .env.local ] && . ./.env.local; set +a
: "${DATABASE_URL:?DATABASE_URL is not set}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DEST="${BACKUP_DIR:-backups}/$STAMP"
mkdir -p "$DEST"
echo "Backing up database…"
pg_dump --format=custom --compress=6 --no-password --file="$DEST/database.dump" "$DATABASE_URL"
if [ "${STORAGE_DRIVER:-local}" = "local" ] && [ -d "${STORAGE_LOCAL_DIR:-./storage}" ]; then
  echo "Backing up uploaded files…"
  tar -czf "$DEST/storage.tar.gz" -C "$(dirname "${STORAGE_LOCAL_DIR:-./storage}")" "$(basename "${STORAGE_LOCAL_DIR:-./storage}")"
fi
( cd "$DEST" && { echo "created $STAMP"; ls -l; sha256sum ./*.dump ./*.tar.gz 2>/dev/null; } > manifest.txt )
echo "Backup written to $DEST"
# Keep the most recent N backups (default 14).
KEEP="${BACKUP_KEEP:-14}"
ls -1d "${BACKUP_DIR:-backups}"/*/ 2>/dev/null | sort | head -n -"$KEEP" | xargs -r rm -rf
