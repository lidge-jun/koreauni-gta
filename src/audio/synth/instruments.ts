import {
  add, attack, bandpass, clamp, decay, drive, fadeEnds, filter, gain, highpass, lerp, lowpass, mix, noise, peak, pulse, rand, saw, seconds, shape, sine, SR, sweep, TAU,
  type Mono, type Rand,
} from './dsp.ts';

const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 'F#4', 'Bb2' -> MIDI number. */
export function midi(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`not a note: ${name}`);
  return LETTER[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
}
export const hz = (note: number): number => 440 * 2 ** ((note - 69) / 12);

/** Plucked string: a delay line that loses its high frequencies on every round trip. */
export function pluck(f: number, dur: number, o: { seed: number; ring?: number; bright?: number; pick?: number; body?: 'guitar' | 'zither' | 'none'; bend?: (t: number) => number }): Mono {
  const n = seconds(dur), r = rand(o.seed), out = new Float32Array(n), bright = o.bright ?? 0.5, period = SR / f, size = Math.ceil(period * 1.2) + 4, line = new Float32Array(size);
  const burst = Math.max(8, Math.round(period)), ex = filter(noise(burst, r), lowpass(700 + bright * 9000)), pick = Math.max(1, Math.round(period * (o.pick ?? 0.18)));
  const loss = lerp(0.42, 0.08, bright), g = 10 ** (-3 / f / (o.ring ?? 2.5));
  let w = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const length = period / (o.bend ? o.bend(i / SR) : 1) - loss, at = w - length + size * 4, k = Math.floor(at), t = at - k;
    const v = line[k % size] * (1 - t) + line[(k + 1) % size] * t, y = (v * (1 - loss) + last * loss) * g; last = v;
    const x = (i < burst ? ex[i] : 0) - (i >= pick && i < burst + pick ? ex[i - pick] * 0.85 : 0);
    line[w] = y + x; out[i] = y + x; if (++w === size) w = 0;
  }
  filter(out, highpass(f * 0.6));
  if (o.body === 'guitar') { filter(out, peak(108, 2.2, 5)); filter(out, peak(212, 2.6, 4)); filter(out, peak(430, 1.8, 2)); filter(out, lowpass(6500)); }
  if (o.body === 'zither') { filter(out, peak(260, 2, 4)); filter(out, peak(740, 1.6, 4)); filter(out, peak(1900, 1.4, 3)); }
  return fadeEnds(out, 0.0005, 0.05);
}

/** Tine piano by frequency modulation. */
export function epiano(f: number, dur: number, vel: number, detune = 0): Mono {
  const n = seconds(dur + 0.25), out = new Float32Array(n); f *= 2 ** (detune / 1200);
  const ring = clamp(5.5 - Math.log2(f / 110) * 1.1, 1.2, 6);
  for (let i = 0; i < n; i++) {
    const t = i / SR, body = Math.sin(TAU * f * t + Math.sin(TAU * f * t) * (0.35 + 1.5 * vel) * decay(t, 1.3)), bell = Math.sin(TAU * f * t + Math.sin(TAU * f * 14.02 * t) * vel * 0.55 * decay(t, 0.28));
    const off = t > dur ? Math.exp(-(t - dur) * 26) : 1;
    out[i] = (body * 0.72 + bell * 0.3) * decay(t, ring) * attack(t, 0.0022) * off * vel;
  }
  return fadeEnds(drive(out, 1.1), 0, 0.01);
}

export function bell(f: number, dur: number, vel: number): Mono {
  const n = seconds(dur), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / SR; out[i] = vel * attack(t, 0.001) * (Math.sin(TAU * f * t) * decay(t, dur) + 0.45 * Math.sin(TAU * f * 2.756 * t) * decay(t, dur * 0.4) + 0.25 * Math.sin(TAU * f * 5.404 * t) * decay(t, dur * 0.18)); }
  return fadeEnds(out, 0, 0.02);
}
/** Struck wooden bar with a short tube resonance. */
export function marimba(f: number, vel: number, seed: number): Mono {
  const n = seconds(0.55), out = new Float32Array(n), r = rand(seed);
  for (let i = 0; i < n; i++) { const t = i / SR; out[i] = vel * (Math.sin(TAU * f * t) * decay(t, 0.5) + 0.32 * Math.sin(TAU * f * 3.93 * t) * decay(t, 0.12) + 0.14 * Math.sin(TAU * f * 9.2 * t) * decay(t, 0.05) + (r() - 0.5) * 0.35 * decay(t, 0.012)); }
  return fadeEnds(out, 0.0006, 0.05);
}

/** Several detuned saws through a low-pass filter. Returns one channel; call it twice with other seeds for width. */
export function pad(f: number, dur: number, o: { seed: number; cutoff?: number; rise?: number; fall?: number; voices?: number; spread?: number }): Mono {
  const rise = o.rise ?? 0.7, fall = o.fall ?? 1.2, n = seconds(dur + fall), r = rand(o.seed), out = new Float32Array(n), voices = o.voices ?? 3, spread = o.spread ?? 9;
  for (let v = 0; v < voices; v++) { const d = 2 ** (((v / Math.max(1, voices - 1)) * 2 - 1) * spread / 1200), slow = 0.1 + r() * 0.3, ph = r(); add(out, saw(n, (i) => f * d * (1 + 0.0012 * Math.sin(TAU * (slow * i / SR + ph))), r())); }
  const top = o.cutoff ?? 1400;
  sweep(out, 'low', (i) => top * (0.55 + 0.45 * Math.min(1, i / SR / Math.max(0.05, rise * 1.4))), 0.75);
  return shape(gain(out, 1 / voices), (_, t) => Math.min(1, t / rise) * (t > dur ? Math.max(0, 1 - (t - dur) / fall) ** 1.6 : 1));
}
export function brass(f: number, dur: number, vel: number, seed: number): Mono {
  const n = seconds(dur + 0.16), r = rand(seed), out = new Float32Array(n);
  for (const d of [-7, 0, 6]) add(out, saw(n, (i) => f * 2 ** ((d - 34 * Math.exp(-i / SR / 0.018)) / 1200) * (1 + 0.003 * Math.sin(TAU * 5.4 * i / SR) * Math.min(1, i / SR)), r()), 0, 0.33);
  sweep(out, 'low', (i) => { const t = i / SR; return f * 1.4 + (900 + 5200 * vel) * attack(t, 0.035) * (0.45 + 0.55 * decay(t, 0.9)); }, 0.9);
  filter(out, peak(1150, 1.1, 4));
  return shape(out, (_, t) => vel * attack(t, 0.022) * (t > dur ? Math.exp(-(t - dur) * 30) : 1));
}
/** Reed lead used by the trot tracks: strong vibrato that starts late in each note. */
export function reed(f: number, dur: number, vel: number, from = f): Mono {
  const n = seconds(dur + 0.09), glide = (t: number): number => (from === f ? f : from * (f / from) ** Math.min(1, t / 0.055));
  const pitch = (i: number): number => { const t = i / SR; return glide(t) * (1 + 0.011 * Math.sin(TAU * 6.1 * t) * clamp((t - 0.12) * 6, 0, 1)); };
  const out = mix([pulse(n, pitch, 0.28), 0.6], [pulse(n, (i) => pitch(i) * 1.004, 0.42, 0.3), 0.5]);
  filter(out, peak(1700, 1.2, 6)); filter(out, lowpass(5200)); filter(out, highpass(220));
  return shape(out, (_, t) => vel * attack(t, 0.014) * (t > dur ? Math.exp(-(t - dur) * 55) : 1) * (0.82 + 0.18 * decay(t, 0.5)));
}
/** Soft synthesiser lead with a slide from the previous note. */
export function lead(f: number, dur: number, vel: number, from = f): Mono {
  const n = seconds(dur + 0.2), pitch = (i: number): number => { const t = i / SR; return from * (f / from) ** Math.min(1, t / 0.045) * (1 + 0.006 * Math.sin(TAU * 5.3 * t) * clamp((t - 0.18) * 4, 0, 1)); };
  const out = mix([saw(n, pitch), 0.5], [pulse(n, (i) => pitch(i) * 0.9985, 0.5, 0.2), 0.45]);
  sweep(out, 'low', (i) => 900 + f * 2 + 2600 * vel * decay(i / SR, 1.1), 0.9);
  return shape(out, (_, t) => vel * attack(t, 0.012) * (t > dur ? Math.exp(-(t - dur) * 20) : 1));
}
/** Bamboo flute: tone, breath and a little buzz. */
export function flute(f: number, dur: number, vel: number, seed: number): Mono {
  const n = seconds(dur + 0.22), r = rand(seed), breath = filter(filter(noise(n, r), bandpass(f * 2, 3)), highpass(f * 0.9)), out = new Float32Array(n); let p = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, vib = clamp((t - 0.25) * 2.2, 0, 1), pitch = f * (1 - 0.028 * Math.exp(-t / 0.035)) * (1 + 0.008 * vib * Math.sin(TAU * 4.8 * t));
    p += TAU * pitch / SR;
    out[i] = (Math.sin(p) + 0.34 * Math.sin(2 * p + 0.3) + 0.13 * Math.sin(3 * p) + 0.05 * Math.sin(5 * p) + breath[i] * (0.5 + 1.6 * Math.exp(-t / 0.05))) * attack(t, 0.055) * (t > dur ? Math.exp(-(t - dur) * 18) : 1) * (1 + 0.12 * vib * Math.sin(TAU * 4.8 * t + 1));
  }
  return gain(out, vel * 0.7);
}
export function bass(f: number, dur: number, vel: number, tone: 'round' | 'pick' | 'dirty' = 'round'): Mono {
  const n = seconds(dur + 0.08), x = mix([saw(n, () => f), 0.6], [sine(n, () => f), 0.8], [sine(n, () => f * 2), tone === 'round' ? 0.12 : 0.25]);
  const top = tone === 'round' ? 700 : tone === 'pick' ? 2300 : 1500;
  sweep(x, 'low', (i) => 90 + f + top * vel * decay(i / SR, tone === 'round' ? 0.5 : 0.32), 1);
  if (tone === 'dirty') { drive(x, 3.2); filter(x, lowpass(2600)); }
  return shape(x, (_, t) => vel * attack(t, 0.004) * (t > dur ? Math.exp(-(t - dur) * 60) : 1) * (0.75 + 0.25 * decay(t, 0.6)));
}
/** Short bowed notes for driving patterns. */
export function bow(f: number, dur: number, vel: number, seed: number): Mono {
  const n = seconds(dur + 0.12), r = rand(seed), x = new Float32Array(n);
  for (const d of [-9, -3, 4, 10]) add(x, saw(n, () => f * 2 ** (d / 1200), r()), 0, 0.25);
  add(x, filter(noise(n, r), bandpass(3200, 0.8)), 0, 0.12);
  sweep(x, 'low', (i) => 700 + f + 3400 * vel * attack(i / SR, 0.02) * decay(i / SR, 0.7), 0.8); filter(x, highpass(150));
  return shape(x, (_, t) => vel * attack(t, 0.012) * (t > dur ? Math.exp(-(t - dur) * 32) : 1));
}

// ---- drum kit
const tonal = (n: number, f: (t: number) => number, env: (t: number) => number): Mono => { const x = new Float32Array(n); let p = 0; for (let i = 0; i < n; i++) { const t = i / SR; p += TAU * f(t) / SR; x[i] = Math.sin(p) * env(t); } return x; };
export function kick(vel = 1, low = 47, r: Rand = rand(1)): Mono {
  const n = seconds(0.42), x = tonal(n, (t) => low + 130 * Math.exp(-t / 0.022) + 30 * Math.exp(-t / 0.09), (t) => attack(t, 0.0012) * decay(t, 0.4));
  add(x, shape(filter(noise(seconds(0.012), r), lowpass(5200)), (_, t) => decay(t, 0.012)), 0, 0.35);
  return gain(drive(x, 1.7), vel);
}
export function snare(vel: number, r: Rand, tight = 1): Mono {
  const n = seconds(0.3), x = tonal(n, (t) => 186 + 70 * Math.exp(-t / 0.012), (t) => decay(t, 0.13)), s = filter(filter(noise(n, r), highpass(1300)), peak(3400, 0.9, 4));
  add(x, shape(s, (_, t) => attack(t, 0.0008) * (0.75 * decay(t, 0.2 / tight) + 0.25 * decay(t, 0.04))), 0, 0.62);
  return fadeEnds(gain(drive(x, 1.3), vel), 0, 0.01);
}
export function hat(vel: number, r: Rand, open = false): Mono {
  const n = seconds(open ? 0.36 : 0.075), x = new Float32Array(n);
  for (const f of [3170, 4210, 5430, 6290, 7610, 8840]) add(x, pulse(n, () => f, 0.5, r()), 0, 0.12);
  add(x, noise(n, r), 0, 0.4); filter(filter(x, highpass(7200)), highpass(6000));
  return fadeEnds(shape(x, (_, t) => vel * decay(t, open ? 0.34 : 0.055)), 0, 0.005);
}
export function clap(vel: number, r: Rand): Mono {
  const n = seconds(0.24), x = filter(filter(noise(n, r), bandpass(1500, 0.8)), highpass(600));
  return fadeEnds(shape(x, (_, t) => vel * 2.2 * (t < 0.033 ? Math.exp(-(t % 0.011) / 0.0035) : decay(t - 0.033, 0.2) * 0.8)), 0, 0.01);
}
export const rim = (vel: number): Mono => fadeEnds(mix([tonal(seconds(0.06), () => 1720, (t) => decay(t, 0.035)), 0.6 * vel], [tonal(seconds(0.06), () => 480, (t) => decay(t, 0.05)), 0.5 * vel]), 0, 0.004);
export const shaker = (vel: number, r: Rand, len = 0.07): Mono => shape(filter(noise(seconds(len), r), bandpass(6800, 0.9)), (_, t) => vel * Math.sin(Math.PI * Math.min(1, t / len)) ** 1.5);
export const tick = (vel: number, f = 2400): Mono => fadeEnds(tonal(seconds(0.03), () => f, (t) => vel * decay(t, 0.022)), 0, 0.003);
export function crash(vel: number, r: Rand, dur = 1.8): Mono {
  const n = seconds(dur), x = noise(n, r); for (const f of [2890, 3710, 4630, 5870, 7930]) add(x, pulse(n, () => f, 0.5, r()), 0, 0.25);
  filter(x, highpass(2600)); return fadeEnds(shape(x, (_, t) => vel * 0.5 * decay(t, dur)), 0.001, 0.05);
}

// ---- Korean percussion, modelled from drum heads and gongs
/** Hourglass drum. 'low' is the soft left head hit by a mallet, 'high' the tight right head hit by a bamboo stick. */
export function janggu(side: 'low' | 'high', vel: number, r: Rand): Mono {
  if (side === 'low') {
    const n = seconds(0.45), x = new Float32Array(n);
    [1, 1.59, 2.14, 2.65].forEach((m, k) => { add(x, tonal(n, (t) => 88 * m * (1 + 0.18 * Math.exp(-t / 0.03)), (t) => attack(t, 0.002) * decay(t, 0.42 / (1 + k * 0.8))), 0, 0.8 / (1 + k)); });
    add(x, shape(filter(noise(n, r), lowpass(900)), (_, t) => decay(t, 0.03)), 0, 0.5);
    return gain(drive(x, 1.4), vel);
  }
  const n = seconds(0.2), x = new Float32Array(n), f = 318 * (1 + (r() - 0.5) * 0.02);
  [1, 1.59, 2.14, 2.3, 2.92].forEach((m, k) => { add(x, tonal(n, (t) => f * m * (1 + 0.05 * Math.exp(-t / 0.01)), (t) => decay(t, 0.15 / (1 + k * 0.35))), 0, 0.5 / (1 + k * 0.6)); });
  add(x, shape(filter(noise(n, r), bandpass(4300, 0.9)), (_, t) => decay(t, 0.022)), 0, 1.3);
  return fadeEnds(gain(drive(x, 1.6), vel), 0, 0.01);
}
export function buk(vel: number, r: Rand): Mono {
  const n = seconds(0.75), x = new Float32Array(n);
  [1, 1.51, 1.98, 2.44].forEach((m, k) => { add(x, tonal(n, (t) => 66 * m * (1 + 0.25 * Math.exp(-t / 0.028)), (t) => attack(t, 0.002) * decay(t, 0.7 / (1 + k * 0.9))), 0, 0.9 / (1 + k * 0.9)); });
  add(x, shape(filter(noise(n, r), lowpass(1700)), (_, t) => decay(t, 0.035)), 0, 0.7);
  return fadeEnds(gain(drive(x, 1.9), vel), 0, 0.03);
}
/** Small hand gong. damped is the stopped stroke. */
export function gong(vel: number, damped: boolean, r: Rand): Mono {
  const long = damped ? 0.1 : 0.62, n = seconds(long + 0.04), x = new Float32Array(n), f = 618 * (1 + (r() - 0.5) * 0.012);
  [[1, 0.5], [1.51, 0.55], [2.04, 0.9], [2.51, 0.7], [3.12, 1], [3.93, 0.7], [4.81, 0.55], [6.23, 0.3]].forEach(([m, a], k) => { const w = 0.9 + r() * 0.2; add(x, tonal(n, (t) => f * m * (1 + 0.018 * Math.exp(-t / 0.05)), (t) => decay(t, long * w / (1 + k * 0.12))), 0, a * 0.22); });
  add(x, shape(filter(noise(n, r), highpass(3500)), (_, t) => decay(t, 0.018)), 0, 0.35);
  return fadeEnds(gain(drive(x, 1.5), vel), 0.0005, 0.02);
}
/** Large gong whose pitch rises after the stroke. */
export function jing(vel: number, r: Rand, dur = 3.4): Mono {
  const n = seconds(dur), x = new Float32Array(n);
  [[1, 1], [1.007, 0.8], [2.02, 0.55], [2.71, 0.4], [3.44, 0.28], [4.6, 0.16]].forEach(([m, a]) => { const ph = r() * 0.4; add(x, tonal(n, (t) => 129 * m * (1 - 0.05 * Math.exp(-t / 0.35)), (t) => attack(t, 0.012 + ph * 0.02) * decay(t, dur / Math.sqrt(m))), 0, a * 0.35); });
  add(x, shape(filter(noise(n, r), lowpass(2200)), (_, t) => decay(t, 0.09)), 0, 0.3);
  return fadeEnds(gain(x, vel), 0.001, 0.2);
}

// ---- voices
type Vowel = readonly [number, number, number];
export const VOWELS: Record<'a' | 'eo' | 'o' | 'u' | 'eu' | 'i' | 'e', Vowel> = { a: [830, 1350, 2700], eo: [610, 1050, 2650], o: [430, 830, 2600], u: [360, 830, 2500], eu: [390, 1420, 2500], i: [290, 2250, 3000], e: [540, 1900, 2650] };
/** One voice. pitch, vowel and level are functions of time; the vowels blend between neighbours. */
export function voice(dur: number, r: Rand, o: { pitch: (t: number) => number; vowel: (t: number) => Vowel; level: (t: number) => number; rough?: number; breath?: number; size?: number }): Mono {
  const n = seconds(dur), rough = o.rough ?? 0.012, size = o.size ?? 1; let p = 0, jitter = 0;
  const src = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR; if ((i & 63) === 0) jitter = jitter * 0.7 + (r() - 0.5) * rough;
    const f = o.pitch(t) * (1 + jitter); p += f / SR; if (p >= 1) p -= 1;
    // Opening and closing of the vocal folds.
    const open = 0.62, g = p < open ? Math.sin(Math.PI * p / open) ** 2 * (p / open) : 0;
    src[i] = (g - 0.22) * o.level(t) + (r() - 0.5) * (o.breath ?? 0.05) * o.level(t);
  }
  for (let i = n - 1; i > 0; i--) src[i] -= src[i - 1] * 0.94;
  const out = new Float32Array(n);
  [1, 0.62, 0.26].forEach((g, k) => { const b = sweep(src.slice(), 'band', (i) => o.vowel(i / SR)[k] * size, 7 + k * 2); add(out, b, 0, g); });
  // Full level whatever the pitch, so that other layers can be balanced against it.
  let top = 1e-6; for (const v of out) top = Math.max(top, Math.abs(v)); return gain(out, 1 / top);
}
export const blend = (list: readonly (readonly [number, Vowel])[]) => (t: number): Vowel => {
  if (t <= list[0][0]) return list[0][1];
  for (let i = 1; i < list.length; i++) if (t < list[i][0]) { const u = (t - list[i - 1][0]) / (list[i][0] - list[i - 1][0]), a = list[i - 1][1], b = list[i][1]; return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)]; }
  return list[list.length - 1][1];
};
