#!/bin/bash
# Run a command for one lane on a remote box: tools/remote.sh <lane> [--gpu|--gpu=linux|--gpu=lidge|--light] <command...>
# Syncs this checkout to ~/koreauni-gta/lanes/<lane> on that box, then runs there at the lowest priority.
#   (none)   heavy CPU work on linux; two slots for the whole project.
#   --gpu    one job per GPU, no CPU slot. Automated play takes whichever RTX 5090 is free; other commands stay on linux
#            unless --gpu=lidge is given. While both are busy it waits here and holds nothing.
#   --light  linux, no waiting.
# Whatever a run on lidge writes to out/ is copied to the same lane folder on linux and to ~/.cache/koreauni-gta/out/<lane>.
set -euo pipefail
lane=${1:?lane}; shift
mode=heavy; hosts=linux
case "${1:-}" in
  --gpu) mode=gpu; shift; case " $* " in *" tools/qa/play.mjs "*) hosts="lidge linux";; esac;;
  --gpu=linux|--gpu=lidge) mode=gpu; hosts=${1#--gpu=}; shift;;
  --light) mode=light; shift;;
esac
[[ "$lane" =~ ^[a-z0-9-]+$ ]] || { echo "bad lane name: $lane" >&2; exit 2; }
[ $# -gt 0 ] || { echo "no command given" >&2; exit 2; }
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
dest=koreauni-gta/lanes/$lane
printf -v command '%q ' "$@"
RACE=74 # another job took the GPU between the check and the start

# Highest load, least available memory in GB, least free disk in GB, threads per job.
# linux hosts the lidge-goat-* CI runners (121GB RAM, RTX 5090): keep >=40GB free for CI and use linux GPU for true heavy GPU work.
# lidge has no CI runners (30GB RAM, RTX 5090): prefer lidge first for play.mjs/asset captures when >=8GB RAM is free.
limits() { case "$mode $1" in "gpu linux") echo "48 24 40 8";; "gpu lidge") echo "16 8 60 6";; *) echo "24 24 40 6";; esac; }

gpu_free() {
  local load mem disk threads; read -r load mem disk threads <<<"$(limits "$1")"
  ssh -o BatchMode=yes -o ConnectTimeout=15 "$1" "LOAD=$load MEM=$mem DISK=$disk bash -s" <<'PROBE'
base=$HOME/koreauni-gta; mkdir -p "$base/tmp"
awk -v l="$LOAD" '{exit !($1 <= l)}' /proc/loadavg || exit 1
awk -v m="$MEM" '/MemAvailable/{exit !($2 >= m * 1048576)}' /proc/meminfo || exit 1
[ "$(df -BG --output=avail "$base" | tail -1 | tr -dc 0-9)" -ge "$DISK" ] || exit 1
flock -n "$base/tmp/gpu.lock" true
PROBE
}

run_on() {
  local host=$1 load mem disk threads; read -r load mem disk threads <<<"$(limits "$host")"
  ssh -o BatchMode=yes "$host" "mkdir -p $dest" || return
  rsync -a --delete --exclude .git --exclude node_modules --exclude target --exclude dist --exclude out --exclude .codexclaw --exclude devlog "$root/" "$host:$dest/" || return
  ssh -o BatchMode=yes "$host" "LANE=$lane MODE=$mode RACE=$RACE LOAD=$load MEM=$mem THREADS=$threads bash -s" <<REMOTE
set -euo pipefail
base=\$HOME/koreauni-gta
export PLAYWRIGHT_BROWSERS_PATH=\$base/opt/pw CARGO_HOME=\$base/opt/cargo RUSTUP_HOME=\$base/opt/rustup npm_config_cache=\$base/opt/npm-cache
export CARGO_BUILD_JOBS=\$THREADS RAYON_NUM_THREADS=\$THREADS UV_THREADPOOL_SIZE=\$THREADS PATH=\$base/opt/cargo/bin:\$base/opt/blender:\$PATH
export NODE_OPTIONS="--max-old-space-size=4096 \${NODE_OPTIONS:-}"
unset RUSTC_WRAPPER
awk -v m="\$MEM" '/MemAvailable/{exit !(\$2 >= m * 1048576)}' /proc/meminfo || { echo "less than \${MEM}GB RAM available on host; aborting to protect CI" >&2; exit 75; }
cd "\$base/lanes/\$LANE"
mkdir -p "\$base/tmp"
if [ "\$MODE" = heavy ]; then
  for i in \$(seq 80); do
    awk -v l="\$LOAD" '{exit !(\$1 <= l)}' /proc/loadavg && break
    [ "\$i" = 80 ] && { echo "the machine stayed above load \$LOAD for 40 minutes; not running" >&2; exit 75; }
    sleep 30
  done
  slot=
  for i in \$(seq 360); do
    for n in 1 2; do exec 9>"\$base/tmp/slot\$n.lock"; if flock -n 9; then slot=\$n; break 2; fi; done
    sleep 10 9>&-
  done
  [ -n "\$slot" ] || { echo "no free build slot for an hour; not running" >&2; exit 75; }
fi
if [ -f package-lock.json ] && ! cmp -s package-lock.json node_modules/.lock-copy; then
  nice -n 19 npm ci --no-audit --no-fund >/dev/null 9>&- && cp package-lock.json node_modules/.lock-copy
fi
if [ "\$MODE" = gpu ]; then exec 8>"\$base/tmp/gpu.lock"; flock -n 8 || exit "\$RACE"; fi
# The locks stay with this shell, so a process left behind by the command cannot keep them.
nice -n 19 ionice -c3 $command </dev/null 8>&- 9>&-
REMOTE
}

if [ "$mode" != gpu ]; then run_on linux; exit; fi
deadline=$((SECONDS + 7200))
while :; do
  for host in $hosts; do
    gpu_free "$host" || continue
    code=0; run_on "$host" || code=$?
    [ "$code" = "$RACE" ] && continue
    if [ "$host" = lidge ] && ssh -o BatchMode=yes lidge "test -d $dest/out"; then
      copy=$HOME/.cache/koreauni-gta/out/$lane; mkdir -p "$copy"
      rsync -a "lidge:$dest/out/" "$copy/"
      ssh -o BatchMode=yes linux "mkdir -p $dest/out"; rsync -au "$copy/" "linux:$dest/out/"
    fi
    echo "[remote] ran on $host, exit $code" >&2
    exit "$code"
  done
  [ $SECONDS -lt $deadline ] || { echo "no GPU became free for two hours on: $hosts" >&2; exit 75; }
  sleep $((15 + RANDOM % 10))
done
