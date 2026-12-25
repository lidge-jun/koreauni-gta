#!/bin/bash
# Runs a command and notes twice a second which programs use the GPU and how fast it is clocked: src/city/dev/gpuwatch.sh <command...>
mkdir -p out; log=out/gpuwatch.csv; : > "$log"
( while :; do echo "$(date +%s.%N | cut -c1-14),$(nvidia-smi --query-gpu=clocks.gr,utilization.gpu,power.draw,pstate --format=csv,noheader,nounits | tr -d ' '),$(nvidia-smi pmon -c 1 -s u 2>/dev/null | awk '!/^#/ && $4 != "-" && $4 > 3 {printf "%s:%s ", $NF, $4}')" >> "$log"; sleep 0.5; done ) & watch=$!
"$@"; code=$?; kill $watch; awk -F, '{n++; s+=$2; if ($2 < 1500) low++; split($6, a, " "); k=0; for (i in a) if (a[i] !~ /chrom|headless|--type=/) k=1; other+=k} END {printf "gpuwatch: %d samples, mean clock %d MHz, below 1500 MHz %d%%, another program on the GPU %d%%\n", n, s/n, 100*low/n, 100*other/n}' "$log"; cut -d, -f6 "$log" | tr ' ' '\n' | cut -d: -f1 | sort | uniq -c | sort -rn | head -6; exit $code
