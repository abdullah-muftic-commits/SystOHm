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

ready() {
  curl -fs --max-time 3 -o /dev/null http://127.0.0.1:3000/login &&
    curl -fs --max-time 3 -o /dev/null http://127.0.0.1:1234/
}

if [ -n "${1:-}" ] && dependencies_current && build_current && running && ready; then
  echo "SystOHm Connect is running at $APP_URL"
  exit 0
fi

stop_demo
bash .devcontainer/setup.sh
load_demo_env

launch() {
  local service="$1"
  shift
  # Do not let the detached processes inherit the startup lock.
  setsid nohup npm "$@" > "$LOGS/$service.log" 2>&1 </dev/null 9>&- &
  echo "$!" > "$LOGS/$service.pid"
}
launch web start
launch realtime run realtime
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
    exit 0
  fi
done
echo "Demo failed to start. See $LOGS/{web,realtime,worker}.log" >&2
stop_demo
exit 1
