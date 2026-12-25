#!/bin/bash
# Capture on the shared GPU. Old pictures are removed first so that a failed run can never pass for a new one.
# tests/campus/capture.sh <shots.json> <out dir>
set -euo pipefail
base="$HOME/koreauni-gta"
export PLAYWRIGHT_BROWSERS_PATH="$base/opt/pw"
rm -rf "$2"; mkdir -p "$2"
exec 8>"$base/tmp/gpu.lock"
flock -w 3000 8 || { echo "GPU stayed busy" >&2; exit 75; }
timeout 600 nice -n 19 ionice -c3 node "$(dirname "$0")/capture.mjs" "$1" "$2" 2>&1 | grep -vE 'deprecated|has been removed|Instance reference'
