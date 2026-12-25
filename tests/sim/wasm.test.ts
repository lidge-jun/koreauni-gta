import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import init, { Sim } from '../../src/sim/pkg/anam_sim.js';
import { archetypeHash } from '../../src/sim/abi.ts';

// Written by: cargo run -p anam-sim --release --features town --example make_town -- tests/sim/data/town.bin > tests/sim/data/hashes.txt
const town = readFileSync(new URL('./data/town.bin', import.meta.url));
const native = readFileSync(new URL('./data/hashes.txt', import.meta.url), 'utf8').trim().split(/\r?\n/).map((l) => l.split(' ').map(Number));
const raw = await init({ module_or_path: readFileSync(new URL('../../src/sim/pkg/anam_sim_bg.wasm', import.meta.url)) });

function script(sim: Sim, ticks: number, each: (t: number, ms: number) => void): void {
  for (let t = 1; t <= ticks; t++) {
    const f = new Float32Array(raw.memory.buffer), u = new Uint32Array(raw.memory.buffer);
    const x = Math.fround(((t % 1200) - 600) * Math.fround(0.05));
    const o = sim.obstacles_ptr() >>> 2;
    u[o] = 0x10101000; f[o + 1] = x; f[o + 2] = 30; f[o + 3] = 4; f[o + 4] = 0; f[o + 5] = 3; f[o + 6] = 0; u[o + 7] = 25 | (20 << 16);
    let n = 0;
    const cmd = (op: number, target: number, a: number[]): void => {
      const c = (sim.commands_ptr() >>> 2) + 8 * n++;
      u[c] = op; u[c + 1] = target;
      for (let k = 0; k < 6; k++) f[c + 2 + k] = a[k] ?? 0;
    };
    if (t === 1) cmd(7, 0, [80, 200]);
    if (t % 700 === 300) cmd(3, (Math.trunc(t / 700) % 5) + 1, [x, 30, 4]);
    if (t % 900 === 500) cmd(4, 0, [x, 30, 4, 25, 1]);
    const from = performance.now();
    assert.notEqual(sim.step(t, 1 / 60, 1, n) >>> 0, 0xffffffff, sim.last_error());
    each(t, performance.now() - from);
  }
}

test('Rust and TypeScript agree on the archetypes', () => {
  assert.equal(Sim.abi_version(), 1);
  assert.equal(Sim.archetype_hash() >>> 0, archetypeHash());
});

test('WebAssembly reaches the native hashes, and memory does not grow while stepping', () => {
  const sim = new Sim(7, 512, 256, 256);
  assert.ok(sim.load_nav(town), sim.last_error());
  const before = raw.memory.buffer.byteLength;
  const got: number[][] = [], times: number[] = [];
  script(sim, 3600, (t, ms) => { times.push(ms); if (t % 600 === 0) got.push([t, sim.state_hash() >>> 0]); });
  assert.deepEqual(got, native);
  assert.equal(raw.memory.buffer.byteLength, before);
  times.sort((a, b) => a - b);
  console.log(`wasm step p50 ${times[1800]!.toFixed(3)} p99 ${times[3564]!.toFixed(3)} most ${times[3599]!.toFixed(3)} ms`);
  assert.ok(times[3564]! < 2, `p99 ${times[3564]} ms`);
  sim.free();
});

test('reset equals a new simulation', () => {
  const a = new Sim(3, 512, 256, 256), b = new Sim(7, 512, 256, 256);
  assert.ok(a.load_nav(town) && b.load_nav(town));
  script(a, 500, () => {});
  a.reset(7);
  script(a, 600, () => {});
  script(b, 600, () => {});
  assert.equal(a.state_hash(), b.state_hash());
  assert.equal(a.state_hash() >>> 0, native[0]![1]);
});

test('damaged map files and wrong calls name the problem', () => {
  const sim = new Sim(1, 512, 256, 256);
  assert.equal(sim.step(1, 1 / 60, 0, 0) >>> 0, 0xffffffff);
  assert.match(sim.last_error(), /load_nav/);
  assert.equal(sim.load_nav(town.subarray(0, 5000)), false);
  assert.ok(sim.last_error().length > 10);
  assert.ok(sim.load_nav(town));
  assert.equal(sim.step(1, 1 / 30, 0, 0) >>> 0, 0xffffffff);
  assert.match(sim.last_error(), /1\/60/);
  assert.equal(sim.step(1, 1 / 60, 257, 0) >>> 0, 0xffffffff);
});
