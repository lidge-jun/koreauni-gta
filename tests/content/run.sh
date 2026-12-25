#!/bin/bash
# Plays missions on linux in four processes and prints one line each: tests/content/run.sh [mission,mission...]  (STYLE=0,1,2; default 0)
cd "$(dirname "$0")/../.." || exit 1
tools/remote.sh w11 --light env RUN=$$ bash -c 'for i in 0 1 2 3; do env SHARD=$i/4 STYLE="$1" MEASURE="$2" LOG="$3" ${4:+MISSION="$4"} node --test tests/content/missions.test.ts > out/w11-$RUN-$i.log 2>&1 & done; wait; cat out/w11-$RUN-*.log; rm -f out/w11-$RUN-*.log' _ "${STYLE:-0}" "${MEASURE:-}" "${LOG:-}" "${1:-}" 2>&1 |
  grep -aE "^(✖|✔|ℹ [0-9]+ s)|^ℹ (pass|fail)|stuck|problem|^  (story|side)|starts on|AssertionError|Error:" | awk '!seen[$0]++' | cut -c1-"${WIDTH:-300}"
