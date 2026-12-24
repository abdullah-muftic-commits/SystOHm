#!/usr/bin/env bash
# Starts the demo database inside this container, creating it the first time. Runs as the normal user.
# The data lives in .devcontainer/data (ignored by git), so it survives a container rebuild.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v postgres >/dev/null; then
  exit 0 # a codespace from before the single container: its database runs in a second container
fi
if pg_isready -q -h localhost -p 5432; then exit 0; fi

DATA="$PWD/.devcontainer/data/pg"
mkdir -p .devcontainer/data .devcontainer/logs
chmod 700 .devcontainer/data
if [ ! -s "$DATA/PG_VERSION" ]; then
  rm -rf "$DATA.new"
  initdb -D "$DATA.new" -U postgres --auth-local=trust --auth-host=scram-sha-256 -E UTF8 --locale=C.UTF-8 >/dev/null
  cat >> "$DATA.new/postgresql.conf" <<CONF
listen_addresses = 'localhost'
unix_socket_directories = '/tmp'
jit = off
CONF
  mv "$DATA.new" "$DATA"
fi
# After a codespace sleeps, an unrelated process can own the old process number.
if ! pgrep -x postgres >/dev/null; then rm -f "$DATA/postmaster.pid"; fi
# 9 is the lock held by start.sh; the database must not inherit it.
setsid pg_ctl -D "$DATA" -l .devcontainer/logs/db.log -w -t 60 start >/dev/null 9>&-

export PGHOST=/tmp POSTGRES_USER=postgres SYSTOHM_DB_PASSWORD=systohm-demo-db # demo only; not reachable from outside
if [ "$(psql -U postgres -d postgres -Atc "select count(*) from pg_database where datname = 'systohm'")" = 0 ]; then
  bash docker/postgres-init.sh
fi
