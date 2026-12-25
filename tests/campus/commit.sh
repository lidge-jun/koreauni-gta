#!/bin/bash
# Every check of the lane, then a signed-off commit. Any failure stops before the commit.
# tests/campus/commit.sh "<message>"
set -euo pipefail
cd "$(dirname "$0")/../.."
py="$HOME/koreauni-gta/opt/campus-venv/bin/python"
# the walking tests need the game physics, which this branch does not hold yet
export CAMPUS_HOST="${CAMPUS_HOST:-$HOME/koreauni-gta/lanes/core}"
npm run --silent typecheck
node --test "tests/campus/**/*.test.ts" > $HOME/koreauni-gta/tmp/campus/tests.$ 2>&1 || { grep -E '^✖|Error|\+|\-' $HOME/koreauni-gta/tmp/campus/tests.$ | head -40; rm -f $HOME/koreauni-gta/tmp/campus/tests.$; exit 1; }
rm -f $HOME/koreauni-gta/tmp/campus/tests.$
"$py" tests/campus/check_geometry.py | tail -1
# every place has to build from its sources
for f in assets-src/campus/places/[a-z]*.py; do
  OMP_NUM_THREADS=6 nice -n 19 "$py" assets-src/campus/build.py "$(basename "$f" .py)" > /dev/null
done
"$py" assets-src/campus/manifest.py
git add assets-src/campus src/places/campus tests/campus
git commit -q -s -m "$1"
git log --oneline -1
