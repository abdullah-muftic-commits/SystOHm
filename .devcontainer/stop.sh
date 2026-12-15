#!/usr/bin/env bash
# Stops the demo's web app, realtime server and worker (the database keeps running).
for p in "next start" "next-server" "next dev" "server/realtime.ts" "server/worker.ts"; do pkill -f "$p" 2>/dev/null; done
echo "Stopped. Start again with: npm run demo"
