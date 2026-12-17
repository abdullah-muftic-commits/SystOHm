#!/usr/bin/env bash
# Keep the database and the user's choice to work in development mode on reattach.
set -euo pipefail
cd "$(dirname "$0")/.."
source .devcontainer/demo.sh
exec 9>"$LOGS/start.lock"
flock 9
touch "$LOGS/paused"
stop_demo
echo "Stopped. Start again with: npm run demo"
