#!/usr/bin/env bash
# Builds crates/sim for the browser into src/sim/pkg. Uses only the project-local tools in ../opt.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
opt="${KOREAUNI_OPT:-$(dirname "$repo")/opt}"
export CARGO_HOME="$opt/cargo" RUSTUP_HOME="$opt/rustup" RUSTC_WRAPPER="" CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}"
export PATH="$CARGO_HOME/bin:$PATH"
bindgen="$opt/wasm-bindgen/bin/wasm-bindgen"
want=0.2.130
if [ ! -x "$bindgen" ]; then
  echo "wasm-bindgen $want is missing. Run: cargo install wasm-bindgen-cli --version $want --locked --root $opt/wasm-bindgen" >&2
  exit 1
fi
have="$("$bindgen" --version | cut -d' ' -f2)"
if [ "$have" != "$want" ]; then
  echo "wasm-bindgen is $have, but crates/sim/Cargo.toml pins $want" >&2
  exit 1
fi
cd "$repo"
nice -n 10 cargo build -p anam-sim --release --target wasm32-unknown-unknown --locked
"$bindgen" --target web --out-dir src/sim/pkg --out-name anam_sim target/wasm32-unknown-unknown/release/anam_sim.wasm
ls -l src/sim/pkg
