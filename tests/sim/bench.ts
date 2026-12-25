/** Cost of one tick in WebAssembly with a level 5 pursuit: node --experimental-strip-types tests/sim/bench.ts nav.bin [ticks] [x] [z] */
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import init, { Sim } from '../../src/sim/pkg/anam_sim.js';

const [file = 'tests/sim/data/town.bin', ticks = '36000', px = '0', pz = '0'] = process.argv.slice(2);
const raw = await init({ module_or_path: readFileSync(new URL('../../src/sim/pkg/anam_sim_bg.wasm', import.meta.url)) });
const sim = new Sim(1, 512, 256, 256);
const t0 = performance.now();
if (!sim.load_nav(readFileSync(file))) throw new Error(sim.last_error());
console.log(`load ${(performance.now() - t0).toFixed(0)} ms, memory ${(raw.memory.buffer.byteLength / 1048576).toFixed(1)} MiB`);
const times: number[] = [];
let most = 0, chased = 0;
for (let t = 1; t <= +ticks; t++) {
  const f = new Float32Array(raw.memory.buffer), u = new Uint32Array(raw.memory.buffer);
  const a = t * 0.004, o = sim.obstacles_ptr() >>> 2, c = sim.commands_ptr() >>> 2;
  const x = +px + Math.sin(a) * 18, z = +pz + Math.cos(a) * 18;
  u[o] = 0x10101000; f[o + 1] = x; f[o + 2] = 30; f[o + 3] = z; f[o + 4] = 0; f[o + 5] = Math.cos(a) * 4.3; f[o + 6] = -Math.sin(a) * 4.3; u[o + 7] = 25 | (20 << 16);
  let n = 0;
  if (t === 1) { u[c] = 7; u[c + 1] = 0; f[c + 2] = 80; f[c + 3] = 200; n = 1; }
  // A new level 5 warning as soon as the last one is over.
  else if (sim.warning() === 0 && t > 120) { u[c] = 3; u[c + 1] = 5; f[c + 2] = x; f[c + 3] = 30; f[c + 4] = z; n = 1; }
  const s = performance.now();
  if (sim.step(t, 1 / 60, 1, n) >>> 0 === 0xffffffff) throw new Error(sim.last_error());
  times.push(performance.now() - s);
  most = Math.max(most, sim.pursuers());
  if (sim.warning() === 5) chased++;
}
times.sort((a, b) => a - b);
const p = (q: number): string => times[Math.min(times.length - 1, Math.floor(times.length * q))]!.toFixed(3);
console.log(`${ticks} ticks, ${((chased / +ticks) * 100).toFixed(0)} % at level 5, up to ${most} pursuers: p50 ${p(0.5)} p95 ${p(0.95)} p99 ${p(0.99)} p99.9 ${p(0.999)} most ${p(1)} ms`);
