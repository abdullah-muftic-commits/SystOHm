#!/usr/bin/env bash
# Lifecycle hooks check for a healthy demo. "npm run demo" forces a restart.
set -euo pipefail
cd "$(dirname "$0")/.."
source .devcontainer/demo.sh

# A browser can attach while the initial launch is still running.
exec 9>"$LOGS/start.lock"
flock 9
if [ "${1:-}" = --attach ] && [ -f "$LOGS/paused" ]; then
  echo "Demo stopped manually. Run npm run demo to resume."
  exit 0
fi
rm -f "$LOGS/paused"

running() {
  demo_pid web >/dev/null && demo_pid realtime >/dev/null && demo_pid worker >/dev/null
}

# The app itself listens on 3100 and 1235; front-door.cjs holds the public ports 3000 and 1234.
front_door() {
  curl -fs --max-time 3 -o /dev/null http://127.0.0.1:3000/__front-door &&
    curl -fs --max-time 3 -o /dev/null http://127.0.0.1:1234/__front-door
}

ready() {
  curl -fs --max-time 3 -o /dev/null http://127.0.0.1:3100/login &&
    curl -fs --max-time 3 -o /dev/null http://127.0.0.1:1235/ && front_door
}

# Open the public address the way a browser does, to notice a broken port forward.
check_address() {
  [ -n "${CODESPACE_NAME:-}" ] && [ -n "${GITHUB_TOKEN:-}" ] || return 0
  local code
  code=$(curl -s --max-time 15 -o /dev/null -w '%{http_code}' -H "X-Github-Token: $GITHUB_TOKEN" "$APP_URL/login" || true)
  echo "$(date -u +%FT%TZ) $APP_URL/login -> $code" >> "$LOGS/address.log"
  if [ "$code" = 502 ]; then
    echo "  The app is running, but GitHub's port forward answers 502."
    echo "  In Ports: right-click 3000, Stop Forwarding Port, then Add Port 3000."
  fi
}

if [ -n "${1:-}" ] && dependencies_current && build_current && running && ready; then
  echo "SystOHm Connect is running at $APP_URL"
  exit 0
fi

stop_demo
# Normally the container runs the front door. Start it here for codespaces created before it existed.
if ! front_door; then
  setsid nohup node .devcontainer/front-door.cjs > "$LOGS/front-door.log" 2>&1 </dev/null 9>&- &
fi
bash .devcontainer/setup.sh
load_demo_env

launch() {
  local service="$1"
  shift
  # Do not let the detached processes inherit the startup lock.
  setsid nohup npm "$@" > "$LOGS/$service.log" 2>&1 </dev/null 9>&- &
  echo "$!" > "$LOGS/$service.pid"
}
launch web exec -- next start -p 3100
REALTIME_PORT=1235 launch realtime run realtime
launch worker run worker

for i in {1..60}; do
  sleep 1
  running || break
  if ready; then
    if [ -n "${CODESPACE_NAME:-}" ] && [ "${SYSTOHM_DEMO_PUBLIC:-false}" = true ]; then
      gh codespace ports visibility 3000:public 1234:public -c "$CODESPACE_NAME" ||
        echo "Use the Ports tab to share ports 3000 and 1234."
    fi
    cat <<MSG

  SystOHm Connect is running at $APP_URL
  Demo account: wg1.leader@demo.systohm.example   Password: systohm-demo-2026
  Logs: $LOGS/   Restart: npm run demo   Stop: npm run demo:stop

MSG
    check_address
    exit 0
  fi
done
echo "Demo failed to start. See $LOGS/{web,realtime,worker}.log" >&2
stop_demo
exit 1
