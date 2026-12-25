/**
 * What the module plays: short loops that are computed once from a seed, the recipes that filter and mix them, and the notes of the chime.
 * Pink and white noise come from campus_water_sfx. No sound file is loaded.
 */

import { LOOP_RATE, makeLoop as waterLoop, numbers } from '../campus_water_sfx/buffers.ts';
import { safeClamp } from '../campus_ambience/safe_audio.ts';

export { LOOP_RATE, numbers };

type Samples = Float32Array<ArrayBuffer>;
type Rng = () => number;
/** Work on a loop, with a pause after every millisecond or so. The caller decides when to go on. */
export type Baking = Generator<undefined, Samples>;
const TAU = Math.PI * 2;
/** Samples between two pauses of noise, and of the slower grains. */
const SLICE = 48000;
const GRAIN_SLICE = 12000;
const samples = (n: number): Samples => new Float32Array(new ArrayBuffer(n * 4));

export const LOOPS = ['pink', 'brown', 'hiss', 'crackle', 'broth', 'glass', 'canvas'] as const;
export type LoopName = (typeof LOOPS)[number];

function toPeak(x: Samples, peak: number): Samples {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i]!;
  const mean = sum / x.length;
  let top = 0;
  for (let i = 0; i < x.length; i++) top = Math.max(top, Math.abs(x[i]! - mean));
  const k = top > 0 ? peak / top : 0;
  for (let i = 0; i < x.length; i++) x[i] = safeClamp((x[i]! - mean) * k, -1, 1, 0);
  return x;
}

/** Noise that loses 6 dB per octave. The end is blended into the beginning, so that the loop has no seam. */
function* brown(n: number, rng: Rng): Baking {
  const blend = Math.floor(LOOP_RATE * 0.4);
  const raw = samples(n + blend);
  let y = 0;
  for (let i = -LOOP_RATE; i < raw.length; i++) {
    y = 0.992 * y + (rng() * 2 - 1);
    if (i >= 0) raw[i] = y;
    if (i % SLICE === SLICE - 1) yield;
  }
  const x = samples(n);
  for (let i = 0; i < n; i++) {
    const t = i < blend ? (i / blend) * (Math.PI / 2) : Math.PI / 2;
    x[i] = i < blend ? raw[i]! * Math.sin(t) + raw[n + i]! * Math.cos(t) : raw[i]!;
  }
  yield;
  return toPeak(x, 0.95);
}

/** Fat on hot iron: white noise that flutters unevenly, about 14 times per second. */
function* hiss(n: number, rng: Rng): Baking {
  const x = samples(n);
  const steps = Math.round((n / LOOP_RATE) * 14);
  const level = samples(steps);
  for (let k = 0; k < steps; k++) level[k] = 0.35 + 0.65 * rng() ** 1.6;
  for (let i = 0; i < n; i++) {
    const at = (i / n) * steps;
    const k = Math.floor(at);
    const t = at - k;
    const g = level[k % steps]! + (level[(k + 1) % steps]! - level[k % steps]!) * t * t * (3 - 2 * t);
    x[i] = (rng() * 2 - 1) * g;
    if (i % SLICE === SLICE - 1) yield;
  }
  return toPeak(x, 0.9);
}

interface Grains {
  readonly perSecond: number;
  /** Pitch, Hz */ readonly from: number;
  readonly to: number;
  /** Seconds until a grain has faded to 37 % */ readonly short: number;
  readonly long: number;
  /** Share of noise in a grain, 0..1. The rest rings at its pitch. */ readonly noise: number;
  /** How far the pitch climbs while it fades: bubbles do, drops on a roof do not. */ readonly rise: number;
  /** Large values make most grains soft and a few loud. */ readonly spread: number;
}

/** Many small sounds at random places. Those at the end run on at the beginning, so that the loop has no seam. */
function* grains(n: number, rng: Rng, g: Grains): Baking {
  const x = samples(n);
  const count = Math.round((n / LOOP_RATE) * g.perSecond);
  let work = 0;
  for (let k = 0; k < count; k++) {
    const start = Math.floor(rng() * n);
    const hz = g.from * (g.to / g.from) ** rng();
    const fade = g.short + (g.long - g.short) * rng();
    const loud = 0.12 + 0.88 * rng() ** g.spread;
    const length = Math.min(n, Math.ceil(fade * 7 * LOOP_RATE));
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / LOOP_RATE;
      phase += (TAU * hz * (1 + g.rise * Math.min(2, t / fade))) / LOOP_RATE;
      const at = (start + i) % n;
      const tone = Math.sin(phase) * (1 - g.noise) + (g.noise > 0 ? (rng() * 2 - 1) * g.noise : 0);
      x[at] = x[at]! + tone * loud * Math.min(1, t / 0.0004) * Math.exp(-t / fade);
    }
    work += length;
    if (work >= GRAIN_SLICE) {
      work = 0;
      yield;
    }
  }
  return toPeak(x, 0.9);
}

const MAKERS: Readonly<Record<Exclude<LoopName, 'pink'>, { readonly seconds: number; readonly make: (n: number, rng: Rng) => Baking }>> = {
  brown: { seconds: 6, make: brown },
  hiss: { seconds: 4, make: hiss },
  crackle: { seconds: 5, make: (n, rng) => grains(n, rng, { perSecond: 26, from: 2600, to: 7000, short: 0.0004, long: 0.0022, noise: 0.85, rise: 0, spread: 5 }) },
  broth: { seconds: 5, make: (n, rng) => grains(n, rng, { perSecond: 10, from: 170, to: 620, short: 0.014, long: 0.045, noise: 0, rise: 0.45, spread: 1.6 }) },
  glass: { seconds: 5, make: (n, rng) => grains(n, rng, { perSecond: 34, from: 1500, to: 4600, short: 0.0016, long: 0.007, noise: 0.45, rise: 0, spread: 2.4 }) },
  canvas: { seconds: 5, make: (n, rng) => grains(n, rng, { perSecond: 30, from: 260, to: 1100, short: 0.004, long: 0.014, noise: 0.4, rise: 0, spread: 2.2 }) },
};

/** Computes the samples of one loop at LOOP_RATE, piece by piece. The same seed gives the same samples. */
export function* bakeLoop(name: LoopName, seed: number): Baking {
  if (name === 'pink') return waterLoop('pink', seed);
  const m = MAKERS[name];
  return yield* m.make(Math.floor(m.seconds * LOOP_RATE), numbers(seed + LOOPS.indexOf(name) * 7919));
}
/** One loop in a single go. */
export function makeLoop(name: LoopName, seed: number): Samples {
  const work = bakeLoop(name, seed);
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

// ---- recipes

export interface Layer {
  readonly loop: LoopName;
  readonly gain: number;
  readonly rate?: number;
  readonly filter: { readonly type: BiquadFilterType; readonly hz: number; readonly q: number };
  /** Slow swell of the gain: Hz, and depth as a share of the gain. */
  readonly sway?: readonly [hz: number, depth: number];
  /** Slow moves of the filter: Hz, and depth in Hz. */
  readonly sweep?: readonly (readonly [hz: number, depthHz: number])[];
  /** Heard only as far as the bed is told to be dense. */
  readonly dense?: true;
}
export interface Recipe {
  readonly level: number;
  /** Treble that is left at the edge of the radius and right at the source, Hz. */
  readonly far: number;
  readonly near: number;
  readonly layers: readonly Layer[];
}

/** The wind sweeps through this band, Hz. */
export const WIND_BAND_HZ = [250, 900] as const;
const WIND_HZ = (WIND_BAND_HZ[0] + WIND_BAND_HZ[1]) / 2;
const WIND_SWEEP = (WIND_BAND_HZ[1] - WIND_BAND_HZ[0]) / 2;

export const BEDS = ['stall', 'wind', 'glass', 'canvas'] as const;
export type BedName = (typeof BEDS)[number];

export const RECIPES: Readonly<Record<BedName, Recipe>> = {
  // The griddle, single splashes of fat, and the fish cake broth beside it.
  stall: { level: 0.7, far: 2200, near: 11000, layers: [
    { loop: 'hiss', gain: 0.2, filter: { type: 'bandpass', hz: 5200, q: 0.7 }, sway: [0.19, 0.3] },
    { loop: 'crackle', gain: 0.4, filter: { type: 'highpass', hz: 1800, q: 0.5 } },
    { loop: 'broth', gain: 0.42, filter: { type: 'lowpass', hz: 1100, q: 0.5 }, sway: [0.13, 0.2] },
  ] },
  // Two bands of air that wander apart and together, with gusts.
  wind: { level: 0.62, far: 700, near: 4200, layers: [
    { loop: 'pink', gain: 0.62, filter: { type: 'bandpass', hz: WIND_HZ, q: 0.8 }, sway: [0.09, 0.32], sweep: [[0.043, WIND_SWEEP * 0.65], [0.107, WIND_SWEEP * 0.35]] },
    { loop: 'brown', gain: 0.5, rate: 1.13, filter: { type: 'bandpass', hz: WIND_HZ, q: 0.6 }, sway: [0.061, 0.38], sweep: [[0.071, WIND_SWEEP * 0.7], [0.029, WIND_SWEEP * 0.3]] },
  ] },
  // Drops on the glass roof of a shelter.
  glass: { level: 0.7, far: 2400, near: 10000, layers: [
    { loop: 'glass', gain: 0.55, filter: { type: 'bandpass', hz: 2900, q: 0.4 } },
    { loop: 'glass', gain: 0.45, rate: 1.31, filter: { type: 'highpass', hz: 1400, q: 0.5 }, dense: true },
  ] },
  // Duller drops on the cloth of a stall.
  canvas: { level: 0.75, far: 1300, near: 6000, layers: [
    { loop: 'canvas', gain: 0.6, filter: { type: 'lowpass', hz: 1900, q: 0.5 } },
    { loop: 'canvas', gain: 0.45, rate: 1.27, filter: { type: 'bandpass', hz: 1000, q: 0.4 }, dense: true },
  ] },
};

// ---- the chime of a shelter

export interface Note { /** Hz */ readonly hz: number; /** seconds after the start */ readonly at: number; readonly level: number; /** seconds until it has faded away */ readonly ring: number }
/** Two notes fall or three notes rise, in the key of the campus bells (E major). */
export const CHIMES: readonly (readonly Note[])[] = [
  [{ hz: 659.26, at: 0, level: 1, ring: 1.5 }, { hz: 554.37, at: 0.46, level: 0.9, ring: 2 }],
  [{ hz: 554.37, at: 0, level: 0.85, ring: 1.2 }, { hz: 659.26, at: 0.3, level: 0.9, ring: 1.3 }, { hz: 880, at: 0.6, level: 0.8, ring: 2 }],
];
/** A clear sine with a little triangle on top: wave, multiple of the pitch, share. */
export const CHIME_WAVES: readonly (readonly [type: OscillatorType, ratio: number, share: number])[] = [['sine', 1, 0.76], ['triangle', 2, 0.24]];
/** Peak of one note at the shelter, before volume and ducking. */
export const CHIME_LEVEL = 0.1;
export const CHIME_ATTACK_S = 0.014;
