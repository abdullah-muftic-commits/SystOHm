#!/usr/bin/env bash
# SystOHm Connect — restore a backup made by backup.sh.
# Usage: npm run restore -- backups/<timestamp> [--database-url URL] [--skip-files] [--yes]
# Restoring REPLACES the contents of the target database (and of the storage directory unless --skip-files).
# Stop the web app, realtime server and worker first. Run migrations afterwards if the backup is older than the code.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; [ -f .env ] && . ./.env; [ -f .env.local ] && . ./.env.local; set +a
SRC="${1:?Give the backup directory, e.g. backups/20261214T220000Z}"; shift || true
TARGET="${DATABASE_URL:-}"; SKIP_FILES=0; YES=0
while [ $# -gt 0 ]; do case "$1" in
  --database-url) TARGET="$2"; shift 2;; --skip-files) SKIP_FILES=1; shift;; --yes) YES=1; shift;; *) echo "Unknown option $1"; exit 2;; esac; done
: "${TARGET:?No target database (DATABASE_URL or --database-url)}"
[ -f "$SRC/database.dump" ] || { echo "No database.dump in $SRC"; exit 1; }
echo "Checking checksums…"
( cd "$SRC" && grep -E '^[0-9a-f]{64} ' manifest.txt | sha256sum --check --quiet )
if [ "$YES" != 1 ]; then
  read -r -p "This replaces all data in the target database. Type RESTORE to continue: " ok
  [ "$ok" = "RESTORE" ] || { echo "Cancelled."; exit 1; }
fi
echo "Restoring database…"
pg_restore --clean --if-exists --no-password --single-transaction --exit-on-error --dbname="$TARGET" "$SRC/database.dump"
if [ "$SKIP_FILES" = 0 ] && [ -f "$SRC/storage.tar.gz" ]; then
  DIR="${STORAGE_LOCAL_DIR:-./storage}"
  echo "Restoring uploaded files into $DIR…"
  rm -rf "$DIR.restore-old" && { [ -d "$DIR" ] && mv "$DIR" "$DIR.restore-old" || true; }
  mkdir -p "$(dirname "$DIR")" && tar -xzf "$SRC/storage.tar.gz" -C "$(dirname "$DIR")"
  rm -rf "$DIR.restore-old"
fi
echo "Restore complete. Verify the audit chain in Administration → Audit log (Verify integrity)."
