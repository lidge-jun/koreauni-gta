/** Short loops that are computed once: two noises, two kinds of drops and two kinds of crickets. The same seed gives the same samples. */

import { safeClamp } from '../campus_ambience/safe_audio.ts';

/** Deterministic [0, 1). It only colours the scene, so game randomness stays the same with and without sound. */
export const numbers = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
};

/** Samples per second of every loop. Nothing here needs more than 12 kHz, and it halves the memory. */
export const LOOP_RATE = 24000;
export const LOOPS = ['pink', 'white', 'splash', 'gurgle', 'field', 'tree'] as const;
export type LoopName = (typeof LOOPS)[number];
export const LOOP_SECONDS: Readonly<Record<LoopName, number>> = { pink: 5, white: 3, splash: 4, gurgle: 5, field: 6, tree: 5 };

type Samples = Float32Array<ArrayBuffer>;
type Rng = () => number;
const TAU = Math.PI * 2;
const samples = (n: number): Samples => new Float32Array(new ArrayBuffer(n * 4));

function toPeak(x: Samples, peak: number): Samples {
  let top = 0;
  for (const v of x) top = Math.max(top, Math.abs(v));
  const k = top > 0 ? peak / top : 0;
  for (let i = 0; i < x.length; i++) x[i] = safeClamp(x[i]! * k, -1, 1, 0);
  return x;
}

const white = (n: number, rng: Rng): Samples => {
  const x = samples(n);
  for (let i = 0; i < n; i++) x[i] = (rng() * 2 - 1) * 0.8;
  return x;
};

/** Paul Kellet's filter. The end is blended into the beginning, so that the loop has no seam. */
function pink(n: number, rng: Rng): Samples {
  const blend = Math.floor(LOOP_RATE * 0.25);
  const raw = samples(n + blend);
  let a = 0, b = 0, c = 0;
  for (let i = -LOOP_RATE; i < raw.length; i++) {
    const w = rng() * 2 - 1;
    a = 0.99765 * a + 0.0990460 * w;
    b = 0.963 * b + 0.2965164 * w;
    c = 0.57 * c + 1.0526913 * w;
    if (i >= 0) raw[i] = a + b + c + 0.1848 * w;
  }
  const x = samples(n);
  for (let i = 0; i < n; i++) {
    const t = i < blend ? (i / blend) * (Math.PI / 2) : Math.PI / 2;
    x[i] = i < blend ? raw[i]! * Math.sin(t) + raw[n + i]! * Math.cos(t) : raw[i]!;
  }
  return toPeak(x, 0.95);
}

interface Drops { readonly perSecond: number; /** Hz */ readonly from: number; readonly to: number; /** seconds until a drop has faded to 37 % */ readonly short: number; readonly long: number }

/** Bubbles that ring: short sines whose pitch rises while they fade. */
function drops(n: number, rng: Rng, d: Drops): Samples {
  const x = samples(n);
  const count = Math.round((n / LOOP_RATE) * d.perSecond);
  for (let k = 0; k < count; k++) {
    const start = Math.floor(rng() * n);
    const hz = d.from * (d.to / d.from) ** rng();
    const fade = d.short + (d.long - d.short) * rng();
    const loud = 0.15 + 0.85 * rng() ** 2;
    const rise = 0.1 + 0.35 * rng();
    const length = Math.min(n, Math.floor(fade * 6 * LOOP_RATE));
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / LOOP_RATE;
      phase += (TAU * hz * (1 + rise * Math.min(2, t / fade))) / LOOP_RATE;
      const at = (start + i) % n;
      x[at] = x[at]! + Math.sin(phase) * loud * Math.min(1, t / 0.002) * Math.exp(-t / fade);
    }
  }
  return toPeak(x, 0.85);
}

interface Song { /** Hz */ readonly hz: number; /** pulses of one chirp */ readonly pulses: number; /** seconds from pulse to pulse, and from chirp to chirp */ readonly pulse: number; readonly chirp: number; readonly singers: number }

/** Several crickets of one kind. Each keeps its own pitch, pace and distance. */
function crickets(n: number, rng: Rng, s: Song): Samples {
  const x = samples(n);
  const seconds = n / LOOP_RATE;
  for (let k = 0; k < s.singers; k++) {
    const hz = s.hz * (0.94 + 0.12 * rng());
    const loud = 1 / (1 + k * 0.7);
    // A whole number of chirps fits into the loop.
    const chirps = Math.max(1, Math.round(seconds / (s.chirp * (0.88 + 0.24 * rng()))));
    const shift = rng() * seconds;
    for (let c = 0; c < chirps; c++) {
      const begin = shift + ((c + (rng() - 0.5) * 0.12) * seconds) / chirps;
      const strength = loud * (0.7 + 0.3 * rng());
      for (let p = 0; p < s.pulses; p++) {
        const length = Math.floor(s.pulse * 0.62 * LOOP_RATE);
        const start = Math.floor((begin + p * s.pulse) * LOOP_RATE);
        // Swells within the chirp.
        const g = strength * Math.sin((Math.PI * (p + 1)) / (s.pulses + 1)) ** 0.5;
        for (let i = 0; i < length; i++) {
          const at = (((start + i) % n) + n) % n;
          x[at] = x[at]! + Math.sin((TAU * hz * i) / LOOP_RATE) * g * Math.sin((Math.PI * i) / length) ** 2;
        }
      }
    }
  }
  return toPeak(x, 0.8);
}

const MAKERS: Readonly<Record<LoopName, (n: number, rng: Rng) => Samples>> = {
  pink,
  white,
  splash: (n, rng) => drops(n, rng, { perSecond: 42, from: 950, to: 3600, short: 0.004, long: 0.014 }),
  gurgle: (n, rng) => drops(n, rng, { perSecond: 11, from: 320, to: 1150, short: 0.012, long: 0.04 }),
  // 귀뚜라미: four quick pulses, again and again. 긴꼬리: a long, lower trill.
  field: (n, rng) => crickets(n, rng, { hz: 4300, pulses: 4, pulse: 0.03, chirp: 0.62, singers: 4 }),
  tree: (n, rng) => crickets(n, rng, { hz: 2750, pulses: 30, pulse: 0.026, chirp: 1.25, singers: 2 }),
};

/** The samples of one loop at LOOP_RATE. */
export const makeLoop = (name: LoopName, seed: number): Samples =>
  MAKERS[name](Math.floor(LOOP_SECONDS[name] * LOOP_RATE), numbers(seed + LOOPS.indexOf(name) * 7919));
