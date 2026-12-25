/** Offline signal processing for the sound build. Nothing here is shipped to the browser. */
export const SR = 48000;
export type Mono = Float32Array;
export interface Stereo { l: Mono; r: Mono }
export type Rand = () => number;

export const seconds = (s: number): number => Math.round(s * SR);
export const mono = (s: number): Mono => new Float32Array(seconds(s));
export const stereo = (n: number): Stereo => ({ l: new Float32Array(n), r: new Float32Array(n) });
export const db = (d: number): number => 10 ** (d / 20);
export const toDb = (a: number): number => 20 * Math.log10(Math.max(1e-9, a));
export const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const TAU = Math.PI * 2;

export function rand(seed: number): Rand {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const noise = (n: number, r: Rand): Mono => { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = r() * 2 - 1; return x; };
/** Noise whose level falls 3 dB per octave. */
export function pink(n: number, r: Rand): Mono {
  const x = new Float32Array(n); let a = 0, b = 0, c = 0;
  for (let i = -4000; i < n; i++) { const w = r() * 2 - 1; a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913; if (i >= 0) x[i] = (a + b + c + w * 0.1848) * 0.2; }
  return x;
}
/** Noise that joins its own start: the end is cross-faded with the part before the start. */
export function loopNoise(n: number, r: Rand, make: (n: number, r: Rand) => Mono = noise): Mono {
  const f = Math.min(seconds(0.5), n >> 1), x = make(n + f, r), out = x.slice(f);
  for (let i = 0; i < f; i++) { const t = i / f; out[n - f + i] = out[n - f + i] * Math.cos(t * Math.PI / 2) + x[i] * Math.sin(t * Math.PI / 2); }
  return out;
}

export interface Coef { b0: number; b1: number; b2: number; a1: number; a2: number }
const rbj = (f: number, q: number, make: (c: number, al: number) => [number, number, number, number, number, number]): Coef => {
  const w = TAU * clamp(f, 5, SR * 0.49) / SR, [b0, b1, b2, a0, a1, a2] = make(Math.cos(w), Math.sin(w) / (2 * q));
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
};
export const lowpass = (f: number, q = 0.7071): Coef => rbj(f, q, (c, a) => [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a]);
export const highpass = (f: number, q = 0.7071): Coef => rbj(f, q, (c, a) => [(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + a, -2 * c, 1 - a]);
export const bandpass = (f: number, q = 1): Coef => rbj(f, q, (c, a) => [a, 0, -a, 1 + a, -2 * c, 1 - a]);
export const peak = (f: number, q: number, gainDb: number): Coef => { const A = 10 ** (gainDb / 40); return rbj(f, q, (c, a) => [1 + a * A, -2 * c, 1 - a * A, 1 + a / A, -2 * c, 1 - a / A]); };
export const shelf = (kind: 'low' | 'high', f: number, gainDb: number): Coef => {
  const A = 10 ** (gainDb / 40), s = kind === 'low' ? 1 : -1;
  return rbj(f, 0.7071, (c, a) => {
    const k = 2 * Math.sqrt(A) * a;
    return [A * (A + 1 - s * (A - 1) * c + k), s * 2 * A * (A - 1 - s * (A + 1) * c), A * (A + 1 - s * (A - 1) * c - k), A + 1 + s * (A - 1) * c + k, -s * 2 * (A - 1 + s * (A + 1) * c), A + 1 + s * (A - 1) * c - k];
  });
};
/** Filters in place. With loop, a silent first pass settles the filter so that the end runs into the start. */
export function filter(x: Mono, c: Coef, loop = false): Mono {
  let z1 = 0, z2 = 0; const { b0, b1, b2, a1, a2 } = c, n = x.length;
  if (loop) for (let i = Math.max(0, n - SR * 2); i < n; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; }
  for (let i = 0; i < n; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; }
  return x;
}
export const filter2 = (x: Stereo, c: Coef, loop = false): Stereo => { filter(x.l, c, loop); filter(x.r, c, loop); return x; };
/** State-variable filter with a moving cutoff. */
export function sweep(x: Mono, mode: 'low' | 'band' | 'high', hz: (i: number) => number, q = 0.8): Mono {
  let a = 0, b = 0, g = 0, d = 0; const k = 1 / q;
  for (let i = 0; i < x.length; i++) {
    if ((i & 15) === 0) { g = Math.tan(Math.PI * clamp(hz(i), 10, SR * 0.45) / SR); d = 1 / (1 + g * (g + k)); }
    const v = x[i], h = (v - (g + k) * a - b) * d, bp = g * h + a, lp = g * bp + b;
    a = g * h + bp; b = g * bp + lp;
    x[i] = mode === 'low' ? lp : mode === 'band' ? bp * k : h;
  }
  return x;
}

export const gain = (x: Mono, g: number): Mono => { for (let i = 0; i < x.length; i++) x[i] *= g; return x; };
export const shape = (x: Mono, f: (i: number, t: number) => number): Mono => { for (let i = 0; i < x.length; i++) x[i] *= f(i, i / SR); return x; };
export const drive = (x: Mono, amount: number): Mono => { const k = Math.tanh(amount); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * amount) / k; return x; };
export const add = (to: Mono, from: Mono, at = 0, g = 1): Mono => { for (let i = Math.max(0, -at); i < from.length && at + i < to.length; i++) to[at + i] += from[i] * g; return to; };
/** Adds with wrap-around, so tails of a loop land on its start. */
export const addLoop = (to: Mono, from: Mono, at: number, g = 1): Mono => { const n = to.length; let k = ((at % n) + n) % n; for (let i = 0; i < from.length; i++) { to[k] += from[i] * g; if (++k === n) k = 0; } return to; };
export const mix = (...parts: readonly (readonly [Mono, number])[]): Mono => { const out = new Float32Array(Math.max(...parts.map((p) => p[0].length))); for (const [x, g] of parts) add(out, x, 0, g); return out; };
export const fadeEnds = (x: Mono, inS = 0.002, outS = 0.01): Mono => { const a = seconds(inS), b = seconds(outS), n = x.length; for (let i = 0; i < a && i < n; i++) x[i] *= i / a; for (let i = 0; i < b && i < n; i++) x[n - 1 - i] *= i / b; return x; };
export const decay = (t: number, t60: number): number => Math.exp(-6.9078 * t / t60);
export const attack = (t: number, a: number): number => (t < a ? t / a : 1);
export const points = (list: readonly (readonly [number, number])[]) => (t: number): number => {
  if (t <= list[0][0]) return list[0][1];
  for (let i = 1; i < list.length; i++) if (t < list[i][0]) return lerp(list[i - 1][1], list[i][1], (t - list[i - 1][0]) / (list[i][0] - list[i - 1][0]));
  return list[list.length - 1][1];
};

/** Band-limited saw (duty 0) or pulse wave. */
export function saw(n: number, hz: (i: number) => number, phase = 0): Mono {
  const x = new Float32Array(n); let p = phase % 1;
  for (let i = 0; i < n; i++) {
    const d = hz(i) / SR; let v = 2 * p - 1;
    if (p < d) { const t = p / d; v -= t + t - t * t - 1; } else if (p > 1 - d) { const t = (p - 1) / d; v -= t * t + t + t + 1; }
    x[i] = v; p += d; if (p >= 1) p -= 1;
  }
  return x;
}
export const pulse = (n: number, hz: (i: number) => number, duty = 0.5, phase = 0): Mono => { const a = saw(n, hz, phase), b = saw(n, hz, phase + duty); for (let i = 0; i < n; i++) a[i] = (a[i] - b[i]) * 0.5; return a; };
export const sine = (n: number, hz: (i: number) => number, phase = 0): Mono => { const x = new Float32Array(n); let p = phase * TAU; for (let i = 0; i < n; i++) { x[i] = Math.sin(p); p += TAU * hz(i) / SR; } return x; };

export interface Room { /** seconds to fall 60 dB */ time: number; /** 0..1, high-frequency loss */ damp: number; pre?: number; size?: number; low?: number }
/** Eight-line feedback network. Returns the wet signal only. */
export function reverb(input: Stereo, o: Room, loop = false): Stereo {
  const base = [1031, 1327, 1523, 1801, 2053, 2311, 2621, 2903].map((v) => Math.round(v * (o.size ?? 1))), lines = base.map((v) => new Float32Array(v));
  const g = base.map((v) => 10 ** (-3 * v / SR / o.time)), lp = new Float64Array(8), at = new Int32Array(8), v = new Float64Array(8);
  const n = input.l.length, tail = loop ? 0 : seconds(o.time), out = stereo(n + tail), pre = seconds(o.pre ?? 0.012);
  const step = (i: number, write: boolean): void => {
    const s = loop ? ((i - pre) % n + n) % n : i - pre, inL = s >= 0 && s < n ? input.l[s] : 0, inR = s >= 0 && s < n ? input.r[s] : 0;
    let sum = 0;
    for (let k = 0; k < 8; k++) { const y = lines[k][at[k]]; lp[k] = y * (1 - o.damp) + lp[k] * o.damp; v[k] = lp[k] * g[k]; sum += v[k]; }
    sum *= 0.25;
    for (let k = 0; k < 8; k++) { lines[k][at[k]] = v[k] - sum + (k & 1 ? inR : inL) * 0.35; if (++at[k] === base[k]) at[k] = 0; }
    if (write) { out.l[i] = v[0] - v[3] + v[4] - v[7] * 0.8; out.r[i] = v[1] - v[2] + v[5] - v[6] * 0.8; }
  };
  if (loop) for (let i = Math.max(0, n - seconds(o.time * 1.5)); i < n; i++) step(i, false);
  for (let i = 0; i < n + tail; i++) step(i, true);
  return filter2(out, highpass(o.low ?? 160), loop);
}
export const pan = (x: Mono, p: number): Stereo => { const a = (clamp(p, -1, 1) + 1) * Math.PI / 4, l = x.slice(), r = x.slice(); return { l: gain(l, Math.cos(a) * 1.2), r: gain(r, Math.sin(a) * 1.2) }; };

// ---- measuring

/** Integrated loudness, ITU-R BS.1770 with gating. */
export function lufs(x: Stereo | Mono): number {
  const ch = x instanceof Float32Array ? [x] : [x.l, x.r];
  const pre: Coef = { b0: 1.53512485958697, b1: -2.69169618940638, b2: 1.19839281085285, a1: -1.69065929318241, a2: 0.73248077421585 };
  const rlb: Coef = { b0: 1, b1: -2, b2: 1, a1: -1.99004745483398, a2: 0.99007225036621 };
  const k = ch.map((c) => filter(filter(c.slice(), pre), rlb)), n = k[0].length, block = Math.min(n, seconds(0.4)), hop = Math.max(1, block >> 2), power: number[] = [];
  for (let i = 0; i + block <= n; i += hop) { let s = 0; for (const c of k) { let e = 0; for (let j = i; j < i + block; j++) e += c[j] * c[j]; s += e / block; } power.push(s * (x instanceof Float32Array ? 2 : 1)); }
  const level = (p: number): number => -0.691 + 10 * Math.log10(Math.max(1e-12, p)), mean = (a: number[]): number => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  const loud = power.filter((p) => level(p) > -70); if (!loud.length) return -70;
  const gate = level(mean(loud)) - 10;
  return level(mean(loud.filter((p) => level(p) > gate)));
}
/** Highest value between samples, by four-times oversampling. */
export function truePeak(x: Mono): number {
  let m = 0; for (const v of x) m = Math.max(m, Math.abs(v));
  const floor = m * 0.7, taps = 12;
  for (let i = taps; i < x.length - taps; i++) {
    if (Math.abs(x[i]) < floor) continue;
    for (const f of [0.25, 0.5, 0.75]) { let s = 0; for (let k = -taps + 1; k <= taps; k++) { const t = f - k, w = 0.5 + 0.5 * Math.cos(Math.PI * t / (taps + 1)); s += x[i + k] * (Math.sin(Math.PI * t) / (Math.PI * t)) * w; } m = Math.max(m, Math.abs(s)); }
  }
  return m;
}
/** Holds peaks under the ceiling with a 4 ms look-ahead. */
export function limit(ch: readonly Mono[], ceiling: number, loop = false): void {
  const n = ch[0].length, look = 192, need = new Float32Array(n).fill(1);
  for (let i = 0; i < n; i++) { let p = 0; for (const c of ch) p = Math.max(p, Math.abs(c[i])); if (p > ceiling) { const g = ceiling / p; for (let k = 0; k <= look; k++) { const j = i - k; if (j >= 0) need[j] = Math.min(need[j], g); else if (loop) need[j + n] = Math.min(need[j + n], g); } } }
  let g = 1; const release = Math.exp(-1 / (SR * 0.09)), fall = Math.exp(-1 / (look * 0.22));
  const run = (from: number, apply: boolean): void => { for (let i = from; i < n; i++) { g = need[i] < g ? need[i] + (g - need[i]) * fall : 1 + (Math.min(1, g) - 1) * release; g = Math.min(g, need[i] < 1 ? Math.max(need[i], g) : g); if (apply) for (const c of ch) c[i] = clamp(c[i] * g, -ceiling, ceiling); } };
  if (loop) run(Math.max(0, n - SR), false);
  run(0, true);
}
/** Real-input spectrum, magnitudes of size/2 bins with a Hann window. */
export function spectrum(x: Mono, at: number, size: number): Float32Array {
  const re = new Float64Array(size), im = new Float64Array(size);
  for (let i = 0; i < size; i++) re[i] = (x[at + i] ?? 0) * (0.5 - 0.5 * Math.cos(TAU * i / size));
  for (let i = 1, j = 0; i < size; i++) { let bit = size >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
  for (let len = 2; len <= size; len <<= 1) {
    const wr = Math.cos(TAU / len), wi = -Math.sin(TAU / len);
    for (let i = 0; i < size; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } }
  }
  const out = new Float32Array(size / 2); for (let i = 0; i < size / 2; i++) out[i] = Math.hypot(re[i], im[i]) * 4 / size; return out;
}
export function wav(ch: readonly Mono[]): Uint8Array {
  const n = ch[0].length, c = ch.length, out = new Uint8Array(44 + n * c * 3), v = new DataView(out.buffer), tag = (o: number, s: string): void => { for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); v.setUint32(4, out.length - 8, true); tag(8, 'WAVE'); tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * c * 3, true); v.setUint16(32, c * 3, true); v.setUint16(34, 24, true); tag(36, 'data'); v.setUint32(40, n * c * 3, true);
  let o = 44; for (let i = 0; i < n; i++) for (const x of ch) { const s = Math.round(clamp(x[i], -1, 1) * 8388607); out[o++] = s & 255; out[o++] = (s >> 8) & 255; out[o++] = (s >> 16) & 255; }
  return out;
}
