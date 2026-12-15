#!/usr/bin/env bash
# Starts (or restarts) the demo: web app on 3000, realtime server on 1234, background worker.
# Runs every time the codespace starts; run it yourself with `npm run demo` (for example after `git pull`).
set -uo pipefail
cd "$(dirname "$0")/.."
LOGS=.devcontainer/logs; mkdir -p "$LOGS"

pkill -f "next start" 2>/dev/null; pkill -f "next-server" 2>/dev/null; pkill -f "next dev" 2>/dev/null
pkill -f "server/realtime.ts" 2>/dev/null; pkill -f "server/worker.ts" 2>/dev/null
sleep 1

node .devcontainer/db.cjs wait || exit 1
# Bring the installation up to date with the code (after a git pull): dependencies, schema, build.
if ! sha256sum -c --status node_modules/.demo-lock-hash 2>/dev/null; then
  npm ci --no-audit --no-fund && sha256sum package-lock.json > node_modules/.demo-lock-hash
fi
npm run db:migrate >/dev/null
if [ "$(node .devcontainer/db.cjs users)" = "0" ]; then npm run db:seed; fi
if [ ! -f .next/BUILD_ID ] || [ "$(cat .next/.demo-built-commit 2>/dev/null)" != "$(git rev-parse HEAD)" ]; then
  echo "Building the app (a few minutes)…"
  npm run build > "$LOGS/build.log" 2>&1 || { echo "Build failed — see $LOGS/build.log"; exit 1; }
  git rev-parse HEAD > .next/.demo-built-commit
fi

setsid nohup npm start          > "$LOGS/web.log"      2>&1 < /dev/null &
setsid nohup npm run realtime   > "$LOGS/realtime.log" 2>&1 < /dev/null &
setsid nohup npm run worker     > "$LOGS/worker.log"   2>&1 < /dev/null &

for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:3000/login && break; sleep 1; done

URL="http://localhost:3000"
if [ -n "${CODESPACE_NAME:-}" ]; then
  URL="https://${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
  # Make both ports public so colleagues can open the link (needs permission; otherwise do it in the Ports tab).
  gh codespace ports visibility 3000:public 1234:public -c "$CODESPACE_NAME" >/dev/null 2>&1 \
    && echo "Ports 3000 and 1234 are public." \
    || echo "To share the demo: Ports tab → right-click 3000 and 1234 → Port Visibility → Public."
fi
cat <<MSG

  SystOHm Connect is running:  $URL
  Demo accounts (fictional), password systohm-demo-2026 — e.g. wg1.leader@demo.systohm.example
  Logs: $LOGS/   ·   Restart after changes: npm run demo   ·   Stop: npm run demo:stop

MSG
