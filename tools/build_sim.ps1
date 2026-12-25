# Builds crates/sim for the browser into src/sim/pkg. Uses only the project-local tools in ../opt.
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$opt = if ($env:KOREAUNI_OPT) { $env:KOREAUNI_OPT } else { Join-Path (Split-Path -Parent $repo) 'opt' }
$env:CARGO_HOME = Join-Path $opt 'cargo'
$env:RUSTUP_HOME = Join-Path $opt 'rustup'
$env:RUSTC_WRAPPER = ''
if (-not $env:CARGO_BUILD_JOBS) { $env:CARGO_BUILD_JOBS = '4' }
$env:PATH = (Join-Path $env:CARGO_HOME 'bin') + ';' + $env:PATH
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'
$bindgen = Join-Path $opt 'wasm-bindgen\bin\wasm-bindgen.exe'
$want = '0.2.130'
if (-not (Test-Path -LiteralPath $bindgen)) {
  throw "wasm-bindgen $want is missing. Run: cargo install wasm-bindgen-cli --version $want --locked --root $opt\wasm-bindgen"
}
$have = (& $bindgen --version).Split(' ')[1]
if ($have -ne $want) { throw "wasm-bindgen is $have, but crates/sim/Cargo.toml pins $want" }

Push-Location $repo
try {
  $ErrorActionPreference = 'Continue'
  cargo build -p anam-sim --release --target wasm32-unknown-unknown --locked
  if ($LASTEXITCODE -ne 0) { throw "cargo build failed with exit code $LASTEXITCODE" }
  & $bindgen --target web --out-dir src/sim/pkg --out-name anam_sim target/wasm32-unknown-unknown/release/anam_sim.wasm
  if ($LASTEXITCODE -ne 0) { throw "wasm-bindgen failed with exit code $LASTEXITCODE" }
  Get-ChildItem src/sim/pkg | ForEach-Object { '{0,10:N0}  {1}' -f $_.Length, $_.Name }
} finally { Pop-Location }
