#!/bin/bash
# Bakes the light of finished streets. Run it again whenever src/city changes their geometry. A region is a name and its streets;
# streets that lie together share one box of light probes. Each step can run on its own, so two regions can use two machines:
#   run.sh bake 256 chamsari -4_1 -4_2 -4_3 -4_4 -4_5      writes out/bake/chamsari, needs a graphics card and Blender
#   run.sh bake 256 godaeap -1_0 0_-1 0_0 0_1
#   run.sh pack chamsari godaeap                            writes public/assets/env/baked from out/bake, on linux
# Streets that have not changed since the last bake keep their maps; FORCE=1 bakes all of them again. After an interruption, RESUME=1
# goes on with the same export.
# The GPU lock is held only while the GPU works.
set -euo pipefail
step=$1; shift; base=$HOME/koreauni-gta; lock=$base/tmp/gpu.lock; polite="nice -n 19 ionice -c3"
export PLAYWRIGHT_BROWSERS_PATH=$base/opt/pw UV_THREADPOOL_SIZE=6 OMP_NUM_THREADS=8
case $step in
  bake)
    samples=$1 region=$2; shift 2; out=out/bake/$region; python3 src/render/bake/look.py
    if [ -z "${RESUME:-}" ]; then
      [ -z "${FORCE:-}" ] || rm -rf "$out"; [ ! -f "$out/scene.json" ] || mv "$out/scene.json" "$out/before.json"
      flock -w 7200 "$lock" $polite xvfb-run -a -s "-screen 0 1280x720x24" node src/render/bake/export.mjs "$out" "$@" 2>&1 | grep -av 'vite\]'; python3 src/render/bake/keep.py "$out"
    fi
    rm -f "$out/probes.json"; flock -w 7200 "$lock" $polite "$base/opt/blender/blender" -b --factory-startup -t 8 -P src/render/bake/bake.py -- "$out" "$samples" 2>&1 | grep -a --line-buffered -E 'BAKE|KEPT|TOTAL|scene ready|Error|Traceback|File |line |broken' || true
    [ -f "$out/probes.json" ] || { echo 'the bake did not finish' >&2; exit 1; };;
  pack)
    dirs=(); for r in "$@"; do [ -f "out/bake/$r/probes.json" ] || { echo "$r has not been baked" >&2; exit 1; }; dirs+=("out/bake/$r"); done
    $polite taskset -c 0-7 "$base/tmp/render-lab/alley/.venv/bin/python" src/render/bake/pack.py "${dirs[@]}"; python3 src/render/bake/manifest.py;;
  *) echo 'first argument: bake or pack' >&2; exit 2;;
esac
