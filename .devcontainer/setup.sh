#!/usr/bin/env bash
# Shared by creation and restart. Reuse the install, database and build when possible.
set -euo pipefail
cd "$(dirname "$0")/.."
source .devcontainer/demo.sh
echo "== SystOHm Connect: setting up the demo =="
ensure_front_door

if [ ! -f .env ]; then
  (umask 077
  cat > .env <<ENV
$MARK
DATABASE_URL=postgres://systohm_owner:systohm-demo-db@localhost:5432/systohm
SESSION_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
APP_URL=$APP_URL
NEXT_PUBLIC_REALTIME_URL=$RT_URL
REALTIME_PORT=1234
DEMO_MODE=true
STORAGE_DRIVER=local
STORAGE_LOCAL_DIR=./storage
ENV
  )
  echo "Wrote .env for $APP_URL"
elif grep -Fxq "$MARK" .env && { ! grep -Fxq "APP_URL=$APP_URL" .env || ! grep -Fxq "NEXT_PUBLIC_REALTIME_URL=$RT_URL" .env; }; then
  # A prebuild can be created before the final Codespace name is known.
  sed -i -e "s|^APP_URL=.*|APP_URL=$APP_URL|" -e "s|^NEXT_PUBLIC_REALTIME_URL=.*|NEXT_PUBLIC_REALTIME_URL=$RT_URL|" .env
fi

load_demo_env
if ! dependencies_current; then
  npm ci --no-audit --no-fund
  sha256sum package-lock.json > node_modules/.demo-lock-hash
fi
bash .devcontainer/db.sh
node .devcontainer/db.cjs wait
npm run db:migrate
users=$(node .devcontainer/db.cjs users)
if [ "$users" = "0" ]; then npm run db:seed; fi
if ! build_current; then
  npm run build 2>&1 | tee .devcontainer/logs/build.log
  echo "$build_key" > .next/.demo-build-key
fi
echo "== Setup complete. The app starts automatically. =="
