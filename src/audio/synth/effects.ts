import {
  add, addLoop, attack, bandpass, clamp, decay, drive, fadeEnds, filter, filter2, gain, highpass, lerp, loopNoise, lowpass, mix, mono, noise, pan, peak, pink, points, pulse, rand,
  reverb, saw, seconds, shape, shelf, sine, SR, stereo, sweep, TAU, type Mono, type Rand, type Stereo,
} from './dsp.ts';
import { bell, blend, gong, tick, voice, VOWELS } from './instruments.ts';

// ---- helpers for seamless loops
/** Slow random curve in -1..1 that ends where it starts. */
function drift(n: number, perSecond: number, r: Rand): Float32Array {
  const k = Math.max(3, Math.round(n / SR * perSecond)), v = Array.from({ length: k }, () => r() * 2 - 1), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = i / n * k, a = Math.floor(p), t = p - a, u = t * t * (3 - 2 * t); out[i] = lerp(v[a % k], v[(a + 1) % k], u); }
  return out;
}
/** Phase in cycles for a moving pitch, stretched so that the loop holds a whole number of cycles. */
function loopPhase(n: number, f: (i: number) => number): Float64Array {
  const p = new Float64Array(n); let s = 0; for (let i = 0; i < n; i++) { p[i] = s; s += f(i) / SR; }
  const k = Math.round(s) / s; for (let i = 0; i < n; i++) p[i] *= k; return p;
}
/** Feedback comb, used for pipes. A negative feedback models an open end. */
function pipe(x: Mono, delayS: number, feedback: number, damp: number, loop: boolean): Mono {
  const d = Math.max(1, Math.round(delayS * SR)), line = new Float32Array(d); let w = 0, lp = 0;
  const run = (write: boolean): void => { for (let i = 0; i < x.length; i++) { lp = line[w] * (1 - damp) + lp * damp; const y = x[i] + lp * feedback; line[w] = y; if (++w === d) w = 0; if (write) x[i] = y; } };
  if (loop) { const keep = x.slice(); run(false); x.set(keep); }
  run(true); return x;
}
/** Struck object: a set of decaying partials. */
function modes(dur: number, list: readonly (readonly [number, number, number])[]): Mono {
  const n = seconds(dur), x = new Float32Array(n);
  for (const [f, a, t60] of list) { const w = TAU * f / SR, end = Math.min(n, seconds(t60 * 1.2)); for (let i = 0; i < end; i++) x[i] += Math.sin(w * i) * a * decay(i / SR, t60); }
  return x;
}
const burst = (dur: number, r: Rand, f: number, q: number, t60: number, rise = 0.0008): Mono => shape(filter(noise(seconds(dur), r), bandpass(f, q)), (_, t) => attack(t, rise) * decay(t, t60) * 5.5);
const thump = (f: number, drop: number, t60: number, dur = t60 * 1.2): Mono => { const n = seconds(dur), x = new Float32Array(n); let p = 0; for (let i = 0; i < n; i++) { const t = i / SR; p += TAU * f * (1 + drop * Math.exp(-t / 0.014)) / SR; x[i] = Math.sin(p) * attack(t, 0.0015) * decay(t, t60); } return x; };
/** Many tiny random hits: gravel, crumpled paper, breaking parts. */
function grains(dur: number, r: Rand, count: number, f: readonly [number, number], level: (t: number) => number, len = 0.012): Mono {
  const x = mono(dur);
  for (let k = 0; k < count; k++) { const at = r() * (dur - len), g = level(at) * (0.25 + 0.75 * r() ** 2); add(x, burst(len, r, f[0] * (f[1] / f[0]) ** r(), 2 + r() * 3, len * 0.7, 0.0003), seconds(at), g); }
  return x;
}
const room = (x: Mono, time: number, wet: number, size = 0.6): Mono => { const w = reverb({ l: x, r: x }, { time, damp: 0.45, size, pre: 0.004 }), out = new Float32Array(w.l.length); add(out, x); add(out, w.l, 0, wet); return fadeEnds(out, 0, 0.04); };

// ---- engines
export interface EngineSpec {
  cylinders: number; /** loudness of each cylinder */ balance: readonly number[];
  /** one-way travel time in the exhaust, seconds */ pipeS: number; echo: number;
  /** Hz */ muffler: readonly [number, number]; intake: number; mechanical: number; knock: number; grit: number; twoStroke?: boolean;
}
export const ENGINES: Record<'car' | 'scooter' | 'diesel', EngineSpec> = {
  car: { cylinders: 4, balance: [1, 0.9, 1.05, 0.86], pipeS: 0.0058, echo: 0.5, muffler: [1100, 3200], intake: 0.5, mechanical: 0.05, knock: 0, grit: 1.5 },
  scooter: { cylinders: 1, balance: [1, 0.94], pipeS: 0.0021, echo: 0.42, muffler: [1900, 4600], intake: 0.35, mechanical: 0.12, knock: 0.05, grit: 1.9 },
  diesel: { cylinders: 6, balance: [1, 0.92, 1.06, 0.95, 1.02, 0.88], pipeS: 0.0098, echo: 0.45, muffler: [900, 2300], intake: 0.4, mechanical: 0.08, knock: 0.6, grit: 1.4 },
};
/** Exhaust pulses through a pipe and a muffler, plus intake breath and valve noise. rpm and load may move over time. */
function engineBody(n: number, spec: EngineSpec, rpm: (t: number) => number, load: (t: number) => number, seed: number, loop: boolean): Mono {
  const r = rand(seed), ex = new Float32Array(n), knock = new Float32Array(n), breath = new Float32Array(n), air = loop ? loopNoise(n, r) : noise(n, r);
  let phase = 0, k = 0;
  const put = loop ? addLoop : add;
  for (let i = 0; i < n; i++) {
    const t = i / SR, f = rpm(t) / 120 * spec.cylinders; phase += f / SR;
    if (phase < 1 && i > 0) continue;
    if (i > 0) phase -= 1;
    // The last pulse of a loop is the first one again.
    if (loop && i > n - SR / f / 2) break;
    const l = load(t), tau = 0.0011 + 0.13 / f * 0.32, len = Math.min(seconds(0.03), Math.round(SR / f * 1.6) + 40), g = spec.balance[k++ % spec.balance.length] * (1 + (r() - 0.5) * (0.1 + 0.16 * (1 - l))), p = new Float32Array(len);
    for (let j = 0; j < len; j++) { const u = j / SR, e = (u / tau) * Math.exp(1 - u / tau), back = (u / tau / 2.6) * Math.exp(1 - u / tau / 2.6); p[j] = (e - 0.62 * back) * (0.42 + 0.58 * l) + (r() - 0.5) * e * (0.25 + 0.55 * l); }
    put(ex, p, i + Math.round((r() - 0.5) * 0.015 * SR / f), g);
    if (spec.knock > 0) put(knock, burst(0.012, r, 1500 + r() * 900, 2.2, 0.009, 0.0002), i, g * spec.knock);
  }
  // The loop must close on the firing order, so its length holds whole engine cycles (see engineLoop).
  pipe(ex, spec.pipeS * 2, -spec.echo, 0.35, loop);
  const l0 = load(0), top = lerp(spec.muffler[0], spec.muffler[1], l0);
  // Clipping before the muffler gives the harmonics that small speakers need to suggest the low end.
  drive(gain(ex, 0.5 + 0.5 * l0), 2.2); filter(ex, highpass(75, 0.6), loop); filter(ex, shelf('low', 170, -9), loop); filter(ex, peak(330, 0.8, 5), loop); filter(ex, lowpass(top, 0.8), loop); gain(ex, 1.6);
  let ph = 0; for (let i = 0; i < n; i++) { const t = i / SR; ph += rpm(t) / 120 * spec.cylinders / SR; breath[i] = air[i] * (0.5 + 0.5 * Math.cos(TAU * ph)) ** 2 * load(t); }
  filter(breath, bandpass(420, 0.7), loop); filter(breath, lowpass(1900), loop);
  const valves = air.slice(); ph = 0; for (let i = 0; i < n; i++) { ph += rpm(i / SR) / 60 * spec.cylinders / SR; valves[i] *= Math.max(0, Math.cos(TAU * ph)) ** 9; } filter(valves, bandpass(4300, 0.8), loop);
  const out = mix([ex, 0.9], [breath, spec.intake * 1.3], [valves, spec.mechanical], [knock, 0.25]);
  return drive(out, spec.grit * (0.7 + 0.5 * l0));
}
export function engineLoop(kind: keyof typeof ENGINES, rpm: number, load: number, seed: number): Mono {
  const spec = ENGINES[kind], cycle = 120 / rpm * (spec.balance.length / spec.cylinders), n = Math.round(Math.max(1, Math.round(2.2 / cycle)) * cycle * SR);
  // Fit the speed to the sample count so that the last pulse lands exactly one period before the first.
  const exact = Math.round(n / SR * rpm / 120 * spec.cylinders) * 120 / spec.cylinders * SR / n;
  return engineBody(n, spec, () => exact, () => load, seed, true);
}
export function engineStart(kind: 'car' | 'scooter' | 'diesel', seed: number): Mono {
  const r = rand(seed), crank = 0.62, n = seconds(crank), motor = sine(n, (i) => 210 + 26 * Math.sin(TAU * 9.5 * i / SR)), whine = saw(n, (i) => 540 + 60 * Math.sin(TAU * 9.5 * i / SR)), out = mono(2.1);
  add(out, shape(filter(mix([motor, 0.4], [whine, 0.25], [noise(n, r), 0.12]), bandpass(900, 0.5)), (_, t) => attack(t, 0.02) * (0.6 + 0.4 * Math.sin(TAU * 9.5 * t)) * (t > crank - 0.05 ? (crank - t) / 0.05 : 1)), 0, 0.7);
  const idle = kind === 'scooter' ? 1700 : kind === 'car' ? 820 : 620, rev = points([[0, idle * 0.6], [0.16, idle * 2.5], [0.5, idle * 1.5], [1.1, idle], [2, idle]]);
  add(out, shape(engineBody(seconds(1.5), ENGINES[kind], rev, points([[0, 0.9], [0.3, 0.5], [1, 0.12]]), seed + 5, false), (_, t) => attack(t, 0.03) * (t > 1 ? Math.max(0, 1 - (t - 1) / 0.5) : 1)), seconds(crank - 0.05));
  return fadeEnds(out, 0.002, 0.05);
}
export function engineStop(kind: 'car' | 'scooter' | 'diesel', seed: number): Mono {
  const idle = kind === 'scooter' ? 1700 : 820, x = engineBody(seconds(0.8), ENGINES[kind], points([[0, idle], [0.25, idle * 0.7], [0.7, 130]]), points([[0, 0.12], [0.8, 0.02]]), seed, false);
  return fadeEnds(shape(x, (_, t) => (t < 0.35 ? 1 : Math.max(0, 1 - (t - 0.35) / 0.4))), 0.01, 0.05);
}
export function electric(seed: number): Mono {
  const n = seconds(2), r = rand(seed), x = mix([sine(n, () => 410), 0.35], [saw(n, () => 820), 0.12], [sine(n, () => 1233), 0.16], [sine(n, () => 2466), 0.05]);
  return add(x, filter(loopNoise(n, r), bandpass(1500, 0.6), true), 0, 0.12);
}
export function drone(seed: number): Mono {
  const n = seconds(4), r = rand(seed), x = new Float32Array(n);
  for (const f of [187, 191.5, 196.25, 201]) { const wob = drift(n, 1.5, r), p = loopPhase(n, (i) => f * (1 + 0.012 * wob[i])); for (let i = 0; i < n; i++) { const c = p[i] * TAU; x[i] += 0.3 * Math.sin(c) + 0.26 * Math.sin(2 * c) + 0.17 * Math.sin(3 * c) + 0.12 * Math.sin(5 * c) + 0.09 * Math.sin(8 * c) + 0.05 * Math.sin(13 * c); } }
  const wash = filter(loopNoise(n, r), bandpass(2700, 0.5), true); for (let i = 0; i < n; i++) x[i] += wash[i] * 0.7;
  return drive(filter(x, highpass(140), true), 0.8);
}

// ---- tyres, wind, rain
export function skid(seed: number): Mono {
  const n = seconds(3), r = rand(seed), wob = drift(n, 7, r), fast = drift(n, 70, r), level = drift(n, 12, r), x = new Float32Array(n);
  for (const [f, a] of [[873, 1], [1121, 0.75], [1377, 0.4]] as const) { const p = loopPhase(n, (i) => f * (1 + 0.05 * wob[i] + 0.022 * fast[i])); for (let i = 0; i < n; i++) { const c = p[i] * TAU; x[i] += a * (Math.sin(c) + 0.55 * Math.sin(2 * c + 0.4) + 0.3 * Math.sin(3 * c) + 0.12 * Math.sin(5 * c)) * (0.75 + 0.25 * level[i]); } }
  const hiss = filter(loopNoise(n, r), bandpass(2100, 0.7), true), low = filter(loopNoise(n, r), bandpass(240, 0.8), true);
  for (let i = 0; i < n; i++) x[i] = x[i] * 0.2 * (0.6 + 0.4 * fast[i]) + hiss[i] * 0.8 + low[i] * 0.6;
  return drive(x, 1.3);
}
export function roll(kind: 'smooth' | 'rough' | 'wet', seed: number): Mono {
  const n = seconds(3), r = rand(seed), x = loopNoise(n, r, pink), out = kind === 'smooth' ? filter(filter(x, lowpass(950), true), peak(310, 1, 5), true) : kind === 'wet' ? filter(filter(x, highpass(900), true), shelf('high', 3500, 5), true) : filter(filter(x, lowpass(1700), true), peak(170, 0.9, 6), true);
  if (kind === 'rough') { const g = grains(3, r, 420, [700, 3200], () => 1, 0.014); addLoop(out, g, seconds(0.4), 0.55); }
  return out;
}
export function wind(seed: number): Mono {
  const n = seconds(6), r = rand(seed), a = drift(n, 0.8, r), b = drift(n, 2.2, r), x = loopNoise(n, r, pink);
  const whistle = filter(loopNoise(n, r), bandpass(640, 6), true);
  filter(x, lowpass(900, 0.6), true); filter(x, highpass(60), true);
  for (let i = 0; i < n; i++) x[i] = x[i] * (0.75 + 0.25 * a[i]) + whistle[i] * 0.14 * Math.max(0, b[i]);
  return x;
}
export function rain(kind: 'open' | 'roof', seed: number): Stereo {
  const n = seconds(8), side = (s: number): Mono => {
    const r = rand(s), x = filter(filter(loopNoise(n, r), kind === 'open' ? highpass(1100) : bandpass(700, 0.45), true), lowpass(kind === 'open' ? 9500 : 2600), true); gain(x, kind === 'open' ? 0.16 : 0.12);
    for (let k = 0; k < (kind === 'open' ? 1900 : 1500); k++) {
      const at = Math.floor(r() * n), g = r() ** 3;
      if (kind === 'open') addLoop(x, burst(0.012, r, 1800 + r() * 5200, 3, 0.008, 0.0003), at, g * 0.5);
      else addLoop(x, mix([modes(0.05, [[260 + r() * 420, 0.6, 0.04], [900 + r() * 900, 0.25, 0.02]]), 1], [burst(0.01, r, 2400, 1.5, 0.005, 0.0002), 0.25]), at, g * 0.55);
    }
    return x;
  };
  return { l: side(seed), r: side(seed + 1) };
}
export function thunder(seed: number): Mono {
  const r = rand(seed), dur = 5.5, x = pink(seconds(dur), r), level = drift(seconds(dur), 3.2, r);
  sweep(x, 'low', (i) => 90 + 900 * Math.exp(-i / SR / 0.7), 0.6);
  return fadeEnds(shape(x, (i, t) => 3 * attack(t, 0.09) * decay(t, 6) * (0.65 + 0.35 * level[i])), 0.01, 1);
}

// ---- horns and signals
export function horn(kind: 'car' | 'scooter' | 'bus'): Mono {
  const n = seconds(1), f = { car: [410, 512], scooter: [590], bus: [310, 370, 466] }[kind], x = new Float32Array(n);
  for (const v of f) add(x, pulse(n, () => v, 0.22), 0, 0.5 / Math.sqrt(f.length));
  filter(x, peak(2300, 1.2, 8), true); filter(x, highpass(kind === 'scooter' ? 500 : 280), true); return drive(filter(x, lowpass(5200), true), 1.6);
}
export function cuckoo(): Mono {
  const out = mono(0.85), note = (f: number, dur: number): Mono => { const n = seconds(dur); return shape(mix([sine(n, (i) => f * (1 - 0.02 * i / n)), 1], [sine(n, () => f * 2), 0.16], [sine(n, () => f * 3), 0.07]), (_, t) => attack(t, 0.025) * Math.min(1, (dur - t) / 0.06)); };
  add(out, note(784, 0.2), 0, 0.8); add(out, note(622, 0.34), seconds(0.29), 0.8); return fadeEnds(out);
}
export function chirp(): Mono {
  const out = mono(0.6); for (let k = 0; k < 3; k++) { const n = seconds(0.085); add(out, shape(mix([sine(n, (i) => 2350 - 750 * i / n), 1], [sine(n, (i) => 4700 - 1500 * i / n), 0.2]), (_, t) => Math.sin(Math.PI * t / 0.085)), seconds(k * 0.13), 0.7); } return fadeEnds(out);
}

// ---- steps
export type StepSurface = 'asphalt' | 'stone' | 'grass' | 'dirt' | 'stairs' | 'water' | 'indoor' | 'ice';
export function step(surface: StepSurface, seed: number): Mono {
  const r = rand(seed), v = (a: number): number => a * (0.88 + r() * 0.24), out = mono(0.42), toe = seconds(v(0.07));
  const hard = (click: number, body: number, grit: number): void => {
    add(out, thump(v(body), 0.5, 0.055), 0, 0.75); add(out, burst(0.05, r, v(click), 1.1, 0.026), 0, 0.42);
    add(out, thump(v(body * 1.4), 0.3, 0.03), toe, 0.28); add(out, burst(0.05, r, v(click * 1.5), 0.9, 0.034, 0.003), toe, 0.26); if (grit > 0) add(out, grains(0.12, r, 14, [2400, 7200], (t) => decay(t, 0.12)), seconds(0.02), grit);
  };
  if (surface === 'asphalt') hard(1500, 105, 0.6);
  else if (surface === 'stone') { hard(2300, 122, 0.25); add(out, modes(0.08, [[v(840), 0.09, 0.05], [v(1910), 0.06, 0.03]])); }
  else if (surface === 'stairs') { hard(1900, 138, 0.35); add(out, modes(0.16, [[v(214), 0.22, 0.13], [v(560), 0.08, 0.06]])); }
  else if (surface === 'indoor') { hard(2700, 128, 0); add(out, modes(0.12, [[v(310), 0.14, 0.1], [v(1240), 0.05, 0.05]])); return room(out, 0.55, 0.35); }
  else if (surface === 'grass') { add(out, thump(v(82), 0.3, 0.05), 0, 0.4); add(out, shape(filter(filter(noise(seconds(0.2), r), bandpass(v(3600), 0.55)), highpass(1200)), (_, t) => Math.sin(Math.PI * Math.min(1, t / 0.2)) ** 1.4), 0, 0.42); add(out, grains(0.2, r, 34, [2600, 8200], (t) => Math.sin(Math.PI * t / 0.2), 0.008), 0, 0.5); }
  else if (surface === 'dirt') { add(out, thump(v(92), 0.4, 0.06), 0, 0.6); add(out, grains(0.2, r, 52, [900, 4200], (t) => decay(t, 0.22), 0.012), 0, 0.8); add(out, burst(0.12, r, v(800), 0.7, 0.07, 0.004), 0, 0.3); }
  else if (surface === 'ice') { add(out, burst(0.05, r, v(4200), 1.4, 0.022), 0, 0.5); add(out, modes(0.16, [[v(2650), 0.12, 0.1], [v(4180), 0.09, 0.07], [v(180), 0.4, 0.05]])); add(out, shape(filter(noise(seconds(0.16), r), highpass(5200)), (_, t) => Math.sin(Math.PI * t / 0.16) ** 2), toe, 0.16); }
  else {
    add(out, burst(0.22, r, v(1500), 0.5, 0.16, 0.006), 0, 0.42);
    for (let k = 0; k < 9; k++) { const f = 420 + r() * 1100, d = 0.02 + r() * 0.04, n = seconds(d); add(out, shape(sine(n, (i) => f * (1 + 0.9 * i / n)), (_, t) => attack(t, 0.002) * decay(t, d)), seconds(0.03 + r() * 0.24), 0.16 + 0.14 * r()); }
    add(out, grains(0.36, r, 40, [2500, 8000], (t) => decay(t, 0.4), 0.007), 0, 0.4);
  }
  return fadeEnds(out, 0.0004, 0.05);
}
/** Extra layer over any hard surface when the ground is wet. */
export function splash(seed: number): Mono { const r = rand(seed), out = mono(0.3); add(out, burst(0.2, r, 2600, 0.5, 0.11, 0.004), 0, 0.4); add(out, grains(0.28, r, 26, [2200, 8500], (t) => decay(t, 0.3), 0.006), 0, 0.7); return fadeEnds(out); }
export function paw(seed: number): Mono { const r = rand(seed), out = mono(0.3); add(out, thump(58 + r() * 14, 0.7, 0.13), 0, 1); add(out, burst(0.07, r, 480, 0.8, 0.05, 0.003), 0, 0.5); add(out, grains(0.12, r, 10, [1800, 5200], (t) => decay(t, 0.12)), seconds(0.015), 0.35); return fadeEnds(out); }

// ---- crashes
export function crash(size: 'light' | 'mid' | 'heavy', seed: number): Mono {
  const r = rand(seed), k = { light: 0, mid: 1, heavy: 2 }[size], dur = [0.5, 0.95, 1.9][k], out = mono(dur), list: [number, number, number][] = [];
  for (let i = 0; i < 14 + k * 12; i++) { const f = 140 * (22 ** r()); list.push([f, 0.26 / (1 + f / 900) * (0.4 + r()), (0.1 + 0.34 * r()) * (1 + k * 0.7) / (1 + f / 2600)]); }
  add(out, thump([110, 78, 52][k], 0.9, [0.11, 0.22, 0.42][k]), 0, [0.6, 1, 1.3][k]);
  add(out, modes(dur, list), 0, [0.5, 0.75, 0.85][k]);
  add(out, burst(0.2, r, [1500, 1100, 800][k], 0.45, [0.05, 0.1, 0.18][k]), 0, [0.45, 0.7, 0.9][k]);
  if (k > 0) add(out, grains(dur * 0.8, r, 60 + k * 90, [500, 5200], (t) => decay(t, dur * 0.7), 0.016), seconds(0.015), 0.7);
  if (k === 2) { add(out, thump(40, 0.4, 0.55), seconds(0.03), 0.7); add(out, modes(0.9, [[93, 0.3, 0.7], [147, 0.22, 0.5]]), seconds(0.05)); }
  return room(drive(out, 1 + k * 0.45), 0.5 + k * 0.25, 0.14);
}
export function glass(seed: number): Mono {
  const r = rand(seed), out = mono(1.3); add(out, burst(0.06, r, 5200, 0.6, 0.04), 0, 0.8);
  for (let k = 0; k < 90; k++) { const at = 0.6 * r() ** 2.2 + (k > 60 ? 0.12 : 0), f = 2600 + 7400 * r(), t = 0.02 + r() * 0.13; add(out, modes(t * 1.2, [[f, 0.15, t], [f * 1.51, 0.07, t * 0.6]]), seconds(at), 0.35 + r() * 0.65); }
  return fadeEnds(out, 0.0003, 0.1);
}
export function bodyHit(seed: number): Mono { const r = rand(seed), out = mono(0.36); add(out, thump(84 + r() * 18, 0.8, 0.13), 0, 1); add(out, burst(0.1, r, 620, 0.7, 0.06, 0.002), 0, 0.7); add(out, burst(0.18, r, 2600, 0.5, 0.11, 0.02), seconds(0.02), 0.13); return fadeEnds(drive(out, 1.4)); }
export function swing(seed: number): Mono { const r = rand(seed), n = seconds(0.26), x = noise(n, r); sweep(x, 'band', (i) => 500 + 1500 * Math.sin(Math.PI * i / n), 1.3); return fadeEnds(shape(x, (_, t) => Math.sin(Math.PI * t / 0.26) ** 2)); }
export function door(which: 'open' | 'close', seed: number): Mono {
  const r = rand(seed), out = mono(which === 'open' ? 0.55 : 0.7);
  const latch = (at: number, g: number): void => { add(out, modes(0.05, [[1850, 0.3, 0.03], [3240, 0.22, 0.02], [610, 0.25, 0.035]]), seconds(at), g); add(out, burst(0.012, r, 3800, 1.2, 0.006, 0.0002), seconds(at), g * 0.6); };
  if (which === 'open') { latch(0, 0.8); latch(0.055, 0.5); add(out, thump(130, 0.4, 0.08), seconds(0.05), 0.4); const n = seconds(0.34), x = filter(noise(n, r), bandpass(420, 1.4)); add(out, shape(x, (_, t) => Math.sin(Math.PI * t / 0.34) * 0.8), seconds(0.1), 0.3); }
  else { add(out, thump(68, 0.7, 0.19), 0, 1.2); add(out, thump(141, 0.5, 0.1), 0, 0.5); add(out, burst(0.07, r, 900, 0.6, 0.045), 0, 0.6); latch(0.012, 0.6); add(out, modes(0.3, [[236, 0.1, 0.22], [387, 0.07, 0.16]]), seconds(0.01)); }
  return room(out, 0.35, 0.08);
}

// ---- tiger
const purr = (n: number, r: Rand, rate: (t: number) => number): Mono => { const x = new Float32Array(n); let p = 0, j = 1; for (let i = 0; i < n; i++) { p += rate(i / SR) * j / SR; if (p >= 1) { p -= 1; j = 0.75 + r() * 0.5; } x[i] = Math.exp(-p * 5); } return x; };
export function growl(seed: number): Mono {
  const r = rand(seed), dur = 1.7, n = seconds(dur), flap = purr(n, r, points([[0, 26], [0.6, 34], [1.7, 21]])), level = points([[0, 0], [0.18, 0.8], [0.8, 1], [1.7, 0]]);
  const v = voice(dur, r, { pitch: points([[0, 62], [0.7, 78], [1.7, 52]]), vowel: blend([[0, [330, 720, 1900]], [0.9, [460, 980, 2200]], [1.7, [300, 640, 1800]]]), level, rough: 0.34, breath: 0.5 });
  const low = filter(noise(n, r), lowpass(260)); for (let i = 0; i < n; i++) v[i] = v[i] * (0.35 + flap[i]) + low[i] * flap[i] * level(i / SR) * 0.6;
  return fadeEnds(drive(filter(v, shelf('low', 180, 7)), 2.6), 0.01, 0.1);
}
export function roar(seed: number): Mono {
  const r = rand(seed), dur = 2.3, n = seconds(dur), level = points([[0, 0], [0.09, 0.7], [0.4, 1], [1.2, 0.85], [2.3, 0]]), pitch = points([[0, 78], [0.35, 158], [1, 128], [2.3, 58]]);
  const open = blend([[0, [380, 800, 2000]], [0.4, [860, 1500, 2700]], [1.2, [700, 1200, 2500]], [2.3, [360, 760, 2000]]]);
  const a = voice(dur, r, { pitch, vowel: open, level, rough: 0.3, breath: 0.7, size: 0.86 }), b = voice(dur, r, { pitch: (t) => pitch(t) * 0.502, vowel: open, level, rough: 0.42, breath: 0.4, size: 0.7 }), flap = purr(n, r, (t) => 38 + 14 * Math.sin(t * 3));
  const air = sweep(noise(n, r), 'band', (i) => open(i / SR)[0] * 1.4, 0.8), x = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / SR; x[i] = (a[i] * 0.9 + b[i] * 1.1) * (0.5 + 0.7 * flap[i]) + air[i] * level(t) * (0.1 + 0.22 * flap[i]); }
  return room(drive(filter(filter(x, shelf('low', 150, 6)), highpass(38)), 3.4), 1.6, 0.22, 1.1);
}
export function chuff(seed: number): Mono { const r = rand(seed), out = mono(0.62); for (let k = 0; k < 9; k++) add(out, shape(filter(noise(seconds(0.05), r), bandpass(520 + r() * 160, 1)), (_, t) => Math.sin(Math.PI * t / 0.05) ** 2), seconds(k * 0.052 + r() * 0.006), Math.sin(Math.PI * (k + 1) / 10)); return fadeEnds(filter(out, shelf('low', 260, 6))); }
/** The eagle robot: a servo whine that turns into a steel screech. */
export function screech(seed: number): Mono {
  const r = rand(seed), n = seconds(1.5), f = points([[0, 700], [0.14, 2350], [0.8, 2050], [1.5, 900]]), rough = noise(n, r); filter(rough, lowpass(160)); gain(rough, 9);
  const x = saw(n, (i) => f(i / SR) * (1 + 0.05 * clamp(rough[i], -1, 1))); add(x, saw(n, (i) => f(i / SR) * 1.507), 0, 0.5); add(x, filter(noise(n, r), bandpass(4300, 1)), 0, 0.5);
  filter(x, peak(2900, 1.4, 7)); return room(shape(drive(filter(x, highpass(600)), 2), (_, t) => attack(t, 0.04) * (t > 0.7 ? Math.max(0, 1 - (t - 0.7) / 0.8) : 1)), 1.8, 0.3, 1.2);
}

// ---- people. The syllables are random, so no words can be heard.
const NAMES = Object.values(VOWELS);
function babble(dur: number, r: Rand, base: number, size: number): Mono {
  const times: number[] = [], vowels = [NAMES[Math.floor(r() * NAMES.length)]]; let t = 0;
  while (t < dur - 0.15) { times.push(t); vowels.push(NAMES[Math.floor(r() * NAMES.length)]); t += 0.13 + r() * 0.12; }
  const stress = times.map(() => 0.55 + r() * 0.45), at = (x: number): number => { let k = 0; while (k + 1 < times.length && times[k + 1] <= x) k++; return k; };
  const x = voice(dur, r, {
    pitch: (u) => base * (1.12 - 0.22 * u / dur + 0.09 * (stress[at(u)] - 0.7)), vowel: blend(times.map((v, k) => [v + 0.05, vowels[k]] as const)), size, breath: 0.09,
    level: (u) => { const k = at(u), a = times[k], b = times[k + 1] ?? dur, p = (u - a) / (b - a); return stress[k] * Math.sin(Math.PI * clamp(p, 0, 1)) ** 0.6; },
  });
  for (const v of times) if (r() < 0.6) add(x, burst(0.05, r, 2600 + r() * 3600, 0.8, 0.035, 0.008), seconds(v), 0.03 + r() * 0.045);
  return fadeEnds(x, 0.01, 0.03);
}
export function murmur(seed: number): Stereo {
  const r = rand(seed), n = seconds(16), out = stereo(n);
  for (let k = 0; k < 26; k++) {
    const female = r() < 0.5, base = female ? 185 + r() * 55 : 100 + r() * 45, size = female ? 1.13 : 0.97, far = r(), p = r() * 2 - 1; let t = r() * 3;
    while (t < 16) { const dur = 0.8 + r() * 2, x = filter(babble(dur, r, base, size), lowpass(lerp(4200, 1300, far))), s = pan(x, p), g = lerp(0.6, 0.22, far); addLoop(out.l, s.l, seconds(t), g); addLoop(out.r, s.r, seconds(t), g); t += dur + 0.4 + r() * 3.2; }
  }
  const wet = reverb(out, { time: 0.9, damp: 0.5, size: 0.9 }, true); add(out.l, wet.l, 0, 0.5); add(out.r, wet.r, 0, 0.5); return out;
}
export function gasp(seed: number): Mono {
  const r = rand(seed), out = mono(1.1);
  for (let k = 0; k < 13; k++) { const base = (r() < 0.5 ? 220 : 125) * (0.9 + r() * 0.25), dur = 0.35 + r() * 0.35; add(out, voice(dur, r, { pitch: points([[0, base], [dur * 0.4, base * 1.45], [dur, base * 1.1]]), vowel: blend([[0, VOWELS.eo], [dur, r() < 0.5 ? VOWELS.eo : VOWELS.a]]), level: (t) => attack(t, 0.03) * Math.max(0, 1 - t / dur), breath: 0.35, size: 0.95 + r() * 0.2 }), seconds(r() * 0.22), 0.35); }
  return room(out, 0.8, 0.25);
}
export function cheer(seed: number): Stereo {
  const r = rand(seed), n = seconds(10), out = stereo(n);
  for (let k = 0; k < 70; k++) { const base = (r() < 0.5 ? 260 : 165) * (0.85 + r() * 0.4), dur = 1 + r() * 1.8, bright = 0.9 + r() * 0.3, x = voice(dur, r, { pitch: points([[0, base * 0.85], [0.25, base * 1.15], [dur, base * 0.95]]), vowel: blend([[0, VOWELS.u], [0.16, VOWELS.a], [dur, VOWELS.a]]), level: (t) => attack(t, 0.09) * Math.min(1, (dur - t) / 0.4), breath: 0.3, rough: 0.05, size: bright }), s = pan(x, r() * 2 - 1), at = seconds(r() * 10); addLoop(out.l, s.l, at, 0.3); addLoop(out.r, s.r, at, 0.3); }
  for (let k = 0; k < 420; k++) { const s = pan(burst(0.05, r, 1100 + r() * 900, 0.9, 0.035, 0.0005), r() * 2 - 1), at = seconds(r() * 10); const g = 0.24 * r(); addLoop(out.l, s.l, at, g); addLoop(out.r, s.r, at, g); }
  const wet = reverb(out, { time: 1.6, damp: 0.4, size: 1.2 }, true); add(out.l, wet.l, 0, 0.6); add(out.r, wet.r, 0, 0.6); return out;
}
export function megaphone(seed: number): Mono {
  const r = rand(seed), out = mono(1.5), whistle = seconds(0.22);
  add(out, shape(sine(whistle, (i) => 1900 + 500 * i / whistle), (_, t) => Math.sin(Math.PI * t / 0.22) ** 2), 0, 0.16);
  const v = voice(1.1, r, { pitch: points([[0, 165], [0.2, 238], [0.8, 214], [1.1, 170]]), vowel: blend([[0, VOWELS.i], [0.18, VOWELS.eo], [0.42, VOWELS.a], [1.1, VOWELS.a]]), level: points([[0, 0], [0.05, 1], [0.16, 0.45], [0.24, 1], [0.85, 0.9], [1.1, 0]]), rough: 0.03, breath: 0.12 });
  add(out, drive(filter(filter(filter(v, highpass(650)), lowpass(3300)), peak(1700, 1.6, 9)), 4), seconds(0.16), 0.8);
  return room(out, 1.1, 0.18, 1);
}

// ---- interface: paper, pens, stamps and small machines
export const UI: Record<string, (r: Rand) => Mono> = {
  move: (r) => fadeEnds(mix([burst(0.03, r, 3400, 1.2, 0.014, 0.0004), 0.35], [thump(420, 0.2, 0.02), 0.2])),
  select: (r) => { const x = mono(0.14); add(x, thump(190, 0.4, 0.045), 0, 0.6); add(x, burst(0.05, r, 2200, 0.9, 0.025), 0, 0.4); add(x, grains(0.1, r, 9, [2800, 7000], (t) => decay(t, 0.1), 0.006), seconds(0.012), 0.35); return fadeEnds(x); },
  back: (r) => { const n = seconds(0.16), x = filter(noise(n, r), highpass(1500)); sweep(x, 'low', (i) => 6500 - 4500 * i / n, 0.7); return fadeEnds(shape(x, (_, t) => 0.4 * Math.sin(Math.PI * t / 0.16) ** 1.5)); },
  open: (r) => { const x = mono(0.42); for (const [at, g] of [[0, 1], [0.13, 0.7], [0.23, 0.8]]) { const n = seconds(0.15), y = filter(filter(noise(n, r), highpass(900)), bandpass(3200, 0.5)); add(x, shape(y, (_, t) => Math.sin(Math.PI * t / 0.15) ** 1.6), seconds(at), g * 0.6); add(x, grains(0.13, r, 26, [1800, 7600], () => 1, 0.005), seconds(at), g * 0.55); } return fadeEnds(x); },
  toggle: (r) => { const x = mono(0.13), n = seconds(0.045); for (const at of [0, 0.06]) add(x, shape(filter(noise(n, r), bandpass(at ? 4400 : 3500, 1.3)), (_, t) => Math.sin(Math.PI * t / 0.045)), seconds(at), 0.6); return fadeEnds(x); },
  stamp: (r) => { const x = mono(0.5); add(x, thump(96, 0.9, 0.16), 0, 1.2); add(x, modes(0.3, [[236, 0.35, 0.13], [512, 0.18, 0.07], [1180, 0.08, 0.03]])); add(x, burst(0.03, r, 1700, 0.8, 0.018), 0, 0.7); add(x, grains(0.12, r, 14, [2200, 6400], (t) => decay(t, 0.14), 0.006), seconds(0.17), 0.3); return room(drive(x, 1.5), 0.3, 0.1); },
  receipt: (r) => {
    const x = mono(0.78); for (let line = 0; line < 3; line++) { const n = seconds(0.13), y = pulse(n, () => 176 + line * 6, 0.18); add(y, noise(n, r), 0, 0.35); filter(y, bandpass(2100, 0.7)); add(x, shape(y, (_, t) => attack(t, 0.008) * Math.min(1, (0.13 - t) / 0.012) * (0.7 + 0.3 * Math.sin(TAU * 44 * t))), seconds(line * 0.165), 0.55); }
    const n = seconds(0.17), tear = filter(noise(n, r), highpass(2300)); add(x, shape(tear, (_, t) => Math.sin(Math.PI * t / 0.17) * (0.5 + 0.5 * Math.abs(Math.sin(TAU * 60 * t)))), seconds(0.56), 0.5); return fadeEnds(x);
  },
  buzz: (r) => { const x = mono(0.72); for (const at of [0, 0.36]) { const n = seconds(0.24), y = saw(n, () => 168); add(y, noise(n, r), 0, 0.1); filter(y, lowpass(900)); filter(y, peak(336, 2, 6)); add(x, shape(y, (_, t) => attack(t, 0.025) * Math.min(1, (0.24 - t) / 0.04)), seconds(at), 0.5); } return fadeEnds(x); },
  error: (r) => { const x = mono(0.3); add(x, thump(150, 0.1, 0.09), 0, 0.8); add(x, thump(112, 0.1, 0.14), seconds(0.11), 0.9); add(x, burst(0.03, r, 900, 0.8, 0.02), 0, 0.4); return fadeEnds(x); },
  shutter: (r) => { const x = mono(0.24); add(x, burst(0.03, r, 3100, 0.8, 0.012, 0.0002), 0, 0.9); add(x, modes(0.05, [[880, 0.3, 0.03], [2140, 0.2, 0.02]])); add(x, burst(0.04, r, 2300, 0.8, 0.018, 0.0002), seconds(0.085), 0.8); add(x, thump(170, 0.5, 0.05), seconds(0.085), 0.5); return fadeEnds(x); },
  tick: () => mix([tick(0.8, 1900), 1], [thump(310, 0.2, 0.025), 0.4]),
  money: () => { const x = mono(0.9); add(x, bell(1568, 0.7, 0.4)); add(x, bell(2093, 0.8, 0.45), seconds(0.075)); return fadeEnds(x); },
  credit: (r) => { const x = mono(1.2); const n = seconds(0.11); add(x, shape(filter(noise(n, r), bandpass(3900, 1.2)), (_, t) => Math.sin(Math.PI * t / 0.11)), 0, 0.7); add(x, bell(1175, 0.8, 0.35), seconds(0.13)); add(x, bell(1760, 1, 0.4), seconds(0.21)); return fadeEnds(x); },
  offer: () => { const x = mono(1.3); [880, 1109, 1319].forEach((f, k) => add(x, bell(f, 1, 0.38), seconds(k * 0.09))); return fadeEnds(x); },
  gong: (r) => mix([gong(0.8, false, r), 1]),
};

// ---- places
const chirpBird = (r: Rand): Mono => { const out = mono(1.1), base = 3300 + r() * 1500; let t = 0; for (let k = 0; k < 3 + r() * 5; k++) { const d = 0.035 + r() * 0.05, n = seconds(d), a = base * (0.9 + r() * 0.3), b = a * (0.72 + r() * 0.6); add(out, shape(sine(n, (i) => lerp(a, b, i / n)), (_, u) => Math.sin(Math.PI * u / d) ** 1.3), seconds(t), 0.4 + r() * 0.4); t += d + 0.03 + r() * 0.09; } return out; };
const magpie = (r: Rand): Mono => { const out = mono(1.1), rate = 9 + r() * 2; for (let k = 0; k < 5 + r() * 4; k++) { const n = seconds(0.065), y = mix([noise(n, r), 0.6], [saw(n, () => 1450 + r() * 60), 0.5]); filter(y, bandpass(2600, 1)); add(out, shape(y, (_, t) => Math.sin(Math.PI * t / 0.065)), seconds(k / rate), 0.8); } return out; };
const bulbul = (r: Rand): Mono => { const out = mono(1.3), f = 2300 + r() * 500; [[0, 1, 1.25], [0.2, 1.25, 1.05], [0.38, 0.95, 1.4]].forEach(([at, a, b]) => { const n = seconds(0.15); add(out, shape(mix([sine(n, (i) => f * lerp(a, b, i / n)), 1], [sine(n, (i) => 2 * f * lerp(a, b, i / n)), 0.2]), (_, t) => Math.sin(Math.PI * t / 0.15)), seconds(at), 0.6); }); return out; };
export type Bed = 'campus' | 'street' | 'night' | 'stream' | 'rink' | 'indoor';
export function bed(kind: Bed, seed: number): Stereo {
  const r = rand(seed), dur = 24, n = seconds(dur), out = stereo(n), wetIn = stereo(n);
  const wash = (make: (x: Mono) => Mono, level: (m: Float32Array, i: number) => number, rate: number): void => { for (const c of [out.l, out.r]) { const x = make(loopNoise(n, r, pink)), m = drift(n, rate, r); for (let i = 0; i < n; i++) c[i] += x[i] * level(m, i); } };
  const place = (x: Mono, at: number, p: number, g: number, wet = 0.5): void => { const s = pan(x, p), k = seconds(at); addLoop(out.l, s.l, k, g * (1 - wet)); addLoop(out.r, s.r, k, g * (1 - wet)); addLoop(wetIn.l, s.l, k, g * wet); addLoop(wetIn.r, s.r, k, g * wet); };
  const passing = (count: number, g: number, top: number): void => { for (let k = 0; k < count; k++) { const d = 4 + r() * 4, m = seconds(d), a = filter(filter(pink(m, r), lowpass(top)), highpass(90)), dir = r() < 0.5 ? 1 : -1, peakAt = d * (0.4 + r() * 0.2), env = (t: number): number => 1 / (1 + ((t - peakAt) / (d * 0.13)) ** 2) * Math.sin(Math.PI * t / d); const l = a.slice(), q = a.slice(); shape(l, (_, t) => env(t) * (0.75 - 0.5 * dir * clamp((t - peakAt) / d * 2, -1, 1))); shape(q, (_, t) => env(t) * (0.75 + 0.5 * dir * clamp((t - peakAt) / d * 2, -1, 1))); const at = seconds(dur * (k + r() * 0.6) / count); addLoop(out.l, l, at, g); addLoop(out.r, q, at, g); } };
  const hum = (list: readonly (readonly [number, number])[]): void => { for (const c of [out.l, out.r]) for (const [f, a] of list) add(c, sine(n, () => Math.round(f * dur) / dur, r()), 0, a); };
  if (kind === 'campus') {
    wash((x) => filter(filter(x, bandpass(3400, 0.5), true), highpass(1200), true), (m, i) => 0.24 * (0.45 + 0.55 * m[i]) ** 2, 0.45); wash((x) => filter(x, lowpass(230), true), () => 0.34, 0.5);
    for (let k = 0; k < 17; k++) place(chirpBird(r), r() * dur, r() * 1.8 - 0.9, 0.03 + r() * 0.05, 0.6); for (let k = 0; k < 3; k++) place(magpie(r), 2 + k * 8 + r() * 3, r() * 1.6 - 0.8, 0.06, 0.7); for (let k = 0; k < 4; k++) place(bulbul(r), k * 6 + r() * 4, r() * 1.8 - 0.9, 0.05, 0.6);
  } else if (kind === 'street') {
    wash((x) => filter(filter(x, lowpass(420), true), highpass(45), true), (m, i) => 0.5 + 0.12 * m[i], 0.4); wash((x) => filter(x, bandpass(1300, 0.4), true), () => 0.05, 0.3); passing(6, 0.75, 1500); hum([[120, 0.012], [240, 0.005]]);
    const talk = murmur(seed + 9); for (const [c, t] of [[out.l, talk.l], [out.r, talk.r]] as const) { filter(t, lowpass(1500), true); addLoop(c, t.slice(0, seconds(16)), 0, 0.09); addLoop(c, shape(t.slice(0, seconds(8)), (_, u) => Math.sin(Math.PI * u / 8)), seconds(16), 0.09); }
  } else if (kind === 'night') {
    wash((x) => filter(filter(x, lowpass(190), true), highpass(35), true), (m, i) => 0.5 + 0.1 * m[i], 0.3); wash((x) => filter(x, bandpass(2600, 0.4), true), (m, i) => 0.035 * (0.6 + 0.4 * m[i]), 0.3); passing(3, 0.4, 900); hum([[60, 0.02], [120, 0.022], [180, 0.007], [240, 0.005]]);
    for (let k = 0; k < 9; k++) { const x = mono(1.6), f = 2850 + r() * 420, p = r() * 1.8 - 0.9; for (let t = 0; t < 1.45; t += 0.058) add(x, shape(sine(seconds(0.032), () => f), (_, u) => Math.sin(Math.PI * u / 0.032)), seconds(t), Math.sin(Math.PI * t / 1.5)); place(x, r() * dur, p, 0.02 + r() * 0.02, 0.35); }
  } else if (kind === 'stream') {
    wash((x) => filter(x, bandpass(900, 0.35), true), (m, i) => 0.32 + 0.07 * m[i], 1.4); wash((x) => filter(x, highpass(3200), true), (m, i) => 0.12 + 0.05 * m[i], 2);
    for (let k = 0; k < 2100; k++) { const f = 280 * 6 ** r(), d = 0.012 + 0.05 * r() * 500 / f, m = seconds(d), x = shape(sine(m, (i) => f * (1 + 0.35 * i / m)), (_, t) => attack(t, 0.002) * decay(t, d)); place(x, r() * dur, r() * 1.8 - 0.9, 0.05 + 0.09 * r() ** 2, 0.15); }
  } else if (kind === 'rink') {
    hum([[58, 0.07], [116, 0.06], [174, 0.03], [232, 0.018], [348, 0.008]]); wash((x) => filter(x, bandpass(520, 0.4), true), () => 0.14, 0.3); for (let k = 0; k < 5; k++) place(modes(0.5, [[140 + r() * 60, 0.5, 0.3], [410 + r() * 200, 0.3, 0.2], [930, 0.1, 0.1]]), k * 5 + r() * 3, r() * 1.6 - 0.8, 0.12, 0.95);
  } else { hum([[120, 0.01], [360, 0.003]]); wash((x) => filter(filter(x, lowpass(640), true), highpass(70), true), () => 0.22, 0.2); }
  const wet = reverb(wetIn, kind === 'rink' ? { time: 3.6, damp: 0.35, size: 1.5, pre: 0.03 } : { time: 1.5, damp: 0.5, size: 1.2, pre: 0.03 }, true);
  add(out.l, wet.l); add(out.r, wet.r); return filter2(out, highpass(28), true);
}
