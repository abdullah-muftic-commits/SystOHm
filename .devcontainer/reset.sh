#!/usr/bin/env bash
# Deletes all demo data and loads fresh demo data, then restarts the demo.
set -euo pipefail
cd "$(dirname "$0")/.."
bash .devcontainer/stop.sh
rm -rf storage/*
npx tsx scripts/reset.ts
npx tsx scripts/seed.ts
bash .devcontainer/start.sh
