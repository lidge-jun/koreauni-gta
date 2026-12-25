/**
 * What the module plays: short loops that are computed once from a seed, the recipes that filter and mix them, the notes of the chime,
 * and the tables of all other single sounds. Pink and white noise come from campus_water_sfx. No sound file is loaded.
 */

import { LOOP_RATE, makeLoop as waterLoop, numbers } from '../campus_water_sfx/buffers.ts';
import { safeClamp } from '../campus_ambience/safe_audio.ts';
import { string } from '../synth.ts';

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

export const LOOPS = ['pink', 'brown', 'hiss', 'crackle', 'broth', 'glass', 'canvas', 'murmur'] as const;
/** 'string' is one plucked guitar string. It is played once and never repeated. */
export type LoopName = (typeof LOOPS)[number] | 'string';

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

/** People who talk at once, and samples of speech between two pauses. */
const TALKERS = 8;
const SPEECH_SLICE = 24000;
/** The two lowest resonances of the mouth for some vowels, Hz. */
const VOWELS = [[730, 1090], [530, 1750], [310, 880], [570, 850], [390, 1950], [470, 1250]] as const;

/** One syllable: pulses of the voice through two resonances. It begins and ends at 0. */
function syllable(x: Samples, start: number, length: number, hz: number, vowel: readonly [number, number], loud: number): void {
  const r = Math.exp((-Math.PI * 110) / LOOP_RATE);
  const a = 2 * r * Math.cos((TAU * vowel[0]) / LOOP_RATE);
  const b = 2 * r * Math.cos((TAU * vowel[1]) / LOOP_RATE);
  let a1 = 0, a2 = 0, b1 = 0, b2 = 0, phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / length;
    // The voice sinks a little within every syllable.
    phase += (hz * (1.04 - 0.1 * t)) / LOOP_RATE;
    phase -= Math.floor(phase);
    const pulse = (1 - 2 * phase) * (1 - r);
    const a0 = pulse + a * a1 - r * r * a2;
    const b0 = pulse + b * b1 - r * r * b2;
    a2 = a1; a1 = a0;
    b2 = b1; b1 = b0;
    const at = (start + i) % x.length;
    x[at] = x[at]! + (a0 + 0.55 * b0) * loud * Math.sin(Math.PI * t) ** 2;
  }
}

/** People who talk without words. Syllables at the end run on at the beginning, so that the loop has no seam. */
function* murmur(n: number, rng: Rng): Baking {
  const x = samples(n);
  let work = 0;
  for (let k = 0; k < TALKERS; k++) {
    const pitch = k % 2 ? 170 + 60 * rng() : 95 + 40 * rng();
    const near = 0.4 + 0.6 * rng();
    let at = rng() * 0.8 * LOOP_RATE;
    while (at < n) {
      for (let left = 3 + Math.floor(rng() * 6); left > 0; left--) {
        const length = Math.floor((0.09 + 0.14 * rng()) * LOOP_RATE);
        syllable(x, Math.floor(at), length, pitch * (0.9 + 0.25 * rng()), VOWELS[Math.floor(rng() * VOWELS.length)]!, near * (0.5 + 0.5 * rng()));
        at += length * 0.92;
        work += length;
        if (work >= SPEECH_SLICE) {
          work = 0;
          yield;
        }
      }
      at += (0.35 + 1.1 * rng()) * LOOP_RATE;
    }
  }
  return toPeak(x, 0.9);
}

/** Pitch of 'string' at its own speed, Hz. The string is a whole number of samples long, so it is not exactly the 220 Hz it is asked for. */
export const STRING_HZ = LOOP_RATE / 109.5;

const MAKERS: Readonly<Record<Exclude<LoopName, 'pink'>, { readonly seconds: number; readonly make: (n: number, rng: Rng) => Baking }>> = {
  brown: { seconds: 6, make: brown },
  hiss: { seconds: 4, make: hiss },
  crackle: { seconds: 5, make: (n, rng) => grains(n, rng, { perSecond: 26, from: 2600, to: 7000, short: 0.0004, long: 0.0022, noise: 0.85, rise: 0, spread: 5 }) },
  broth: { seconds: 5, make: (n, rng) => grains(n, rng, { perSecond: 10, from: 170, to: 620, short: 0.014, long: 0.045, noise: 0, rise: 0.45, spread: 1.6 }) },
  glass: { seconds: 5, make: (n, rng) => grains(n, rng, { perSecond: 34, from: 1500, to: 4600, short: 0.0016, long: 0.007, noise: 0.45, rise: 0, spread: 2.4 }) },
  canvas: { seconds: 5, make: (n, rng) => grains(n, rng, { perSecond: 30, from: 260, to: 1100, short: 0.004, long: 0.014, noise: 0.4, rise: 0, spread: 2.2 }) },
  murmur: { seconds: 6, make: murmur },
  string: { seconds: 2, make: function* (n, rng) { return toPeak(string(220, n / LOOP_RATE, 0.3, LOOP_RATE, 1 + Math.floor(rng() * 1e6)), 0.9); } },
};

/** Computes the samples of one loop at LOOP_RATE, piece by piece. The same seed gives the same samples. */
export function* bakeLoop(name: LoopName, seed: number): Baking {
  if (name === 'pink') return waterLoop('pink', seed);
  const m = MAKERS[name];
  return yield* m.make(Math.floor(m.seconds * LOOP_RATE), numbers(seed + (LOOPS as readonly LoopName[]).indexOf(name) * 7919));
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

/** A train below the ground is heard through this band, Hz. */
export const TRAIN_BAND_HZ = [45, 140] as const;
const TRAIN_HZ = Math.sqrt(TRAIN_BAND_HZ[0] * TRAIN_BAND_HZ[1]);
const TRAIN_Q = TRAIN_HZ / (TRAIN_BAND_HZ[1] - TRAIN_BAND_HZ[0]);

export const BEDS = ['stall', 'wind', 'glass', 'canvas', 'train', 'patio', 'fair'] as const;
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
  // The weight of a train, and its wheels on the joints of the rail. The ground lets more through while it is close.
  train: { level: 0.8, far: TRAIN_BAND_HZ[0], near: TRAIN_BAND_HZ[1], layers: [
    { loop: 'brown', gain: 0.7, filter: { type: 'bandpass', hz: TRAIN_HZ, q: TRAIN_Q }, sway: [0.23, 0.2] },
    { loop: 'brown', gain: 0.25, rate: 1.37, filter: { type: 'lowpass', hz: TRAIN_BAND_HZ[1], q: 0.7 }, sway: [2.7, 0.45] },
  ] },
  // Quiet talk at a few tables.
  patio: { level: 0.42, far: 900, near: 3200, layers: [
    { loop: 'murmur', gain: 0.55, rate: 0.84, filter: { type: 'lowpass', hz: 620, q: 0.5 }, sway: [0.07, 0.25] },
    { loop: 'murmur', gain: 0.28, rate: 1.07, filter: { type: 'bandpass', hz: 900, q: 0.5 }, sway: [0.11, 0.3] },
  ] },
  // A crowd that is awake: more voices, higher ones, and the air between them.
  fair: { level: 0.46, far: 1100, near: 5200, layers: [
    { loop: 'murmur', gain: 0.5, filter: { type: 'bandpass', hz: 750, q: 0.5 }, sway: [0.09, 0.25] },
    { loop: 'murmur', gain: 0.38, rate: 1.26, filter: { type: 'bandpass', hz: 1500, q: 0.5 }, sway: [0.13, 0.3] },
    { loop: 'pink', gain: 0.12, filter: { type: 'bandpass', hz: 600, q: 0.4 }, sway: [0.05, 0.3] },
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

// ---- single sounds

export interface Hit { /** seconds after the start */ readonly at: number; readonly level: number; /** seconds until it has faded away */ readonly ring: number }
/** One source that is struck once or several times. */
export interface Part {
  /** An oscillator with its pitch in Hz, */ readonly wave?: OscillatorType;
  readonly hz?: number;
  /** which starts every hit at this multiple of its pitch and drops quickly. */ readonly bend?: number;
  /** Or a loop, and how fast it runs. */ readonly loop?: LoopName;
  readonly rate?: number;
  readonly filter?: { readonly type: BiquadFilterType; readonly hz: number; readonly q: number };
  readonly level: number;
  readonly attack: number;
  readonly hits: readonly Hit[];
}
export interface Shot {
  readonly level: number;
  /** Low-pass over everything, Hz: ground, distance or wood between the sound and the ear. */
  readonly tone: number;
  readonly parts: readonly Part[];
}

export const SHOT_NAMES = ['arrival', 'steam', 'clink', 'drum', 'strum', 'bell', 'dock'] as const;
export type ShotName = (typeof SHOT_NAMES)[number];

/** Five notes of the pentatonic scale of E major, the key of the campus bells: E F# G# B C#. The tunes were made up for this game. */
export const PENTATONIC_HZ = [659.26, 739.99, 830.61, 987.77, 1108.73] as const;
const arrival = (tune: readonly number[]): Shot => ({
  level: 0.075,
  tone: 2600,
  parts: tune.flatMap((step, i): Part[] => {
    const last = i === tune.length - 1;
    const hits = [{ at: i * 0.27, level: last ? 1 : 0.85, ring: last ? 2.1 : 1.1 }];
    return [
      { wave: 'sine', hz: PENTATONIC_HZ[step]!, level: 0.6, attack: 0.012, hits },
      { wave: 'triangle', hz: PENTATONIC_HZ[step]! * 2, level: 0.1, attack: 0.012, hits },
    ];
  }),
});

/** Steam from the wand of an espresso machine. */
const steam = (hits: readonly Hit[], hz: number): Shot => ({
  level: 0.09,
  tone: 9000,
  parts: [
    { loop: 'hiss', level: 0.8, attack: 0.16, filter: { type: 'bandpass', hz, q: 0.7 }, hits },
    { loop: 'hiss', rate: 0.6, level: 0.4, attack: 0.22, filter: { type: 'bandpass', hz: hz * 0.45, q: 0.8 }, hits },
  ],
});

/** A cup that touches its saucer, and once more while it settles. Glazed clay rings high, not in whole multiples, and very briefly. */
const clink = (hz: number, second: number): Shot => ({
  level: 0.055,
  tone: 11000,
  parts: ([[1, 0.5, 0.17], [1.52, 0.3, 0.1], [2.41, 0.2, 0.06]] as const).map(([ratio, level, ring]): Part => (
    { wave: 'sine', hz: hz * ratio, level, attack: 0.0015, hits: [{ at: 0, level: 1, ring }, { at: second, level: 0.45, ring: ring * 0.8 }] })),
});

const EIGHTH_S = 0.25;
/** A large drum across the square, with clapping. Both lists count in eighths. */
const drum = (booms: readonly number[], claps: readonly number[]): Shot => ({
  level: 0.2,
  tone: 1700,
  parts: [
    { wave: 'sine', hz: 64, bend: 2, level: 0.62, attack: 0.004, hits: booms.map((n, i) => ({ at: n * EIGHTH_S, level: i % 3 ? 0.8 : 1, ring: 0.42 })) },
    { loop: 'hiss', rate: 0.5, level: 0.5, attack: 0.002, filter: { type: 'lowpass', hz: 480, q: 0.6 }, hits: booms.map((n) => ({ at: n * EIGHTH_S, level: 1, ring: 0.09 })) },
    { loop: 'hiss', level: 0.75, attack: 0.004, filter: { type: 'bandpass', hz: 1250, q: 0.8 }, hits: claps.map((n) => ({ at: n * EIGHTH_S + 0.008, level: 1, ring: 0.11 })) },
  ],
});

/** One chord, strummed down and lightly up again. Pitches from low to high, Hz. */
const strum = (chord: readonly number[]): Shot => {
  const pluck = (hz: number, at: number, level: number, ring: number): Part => ({ loop: 'string', rate: hz / STRING_HZ, level, attack: 0.003, hits: [{ at, level: 1, ring }] });
  return {
    level: 0.26,
    tone: 2000,
    parts: [
      ...chord.map((hz, i) => pluck(hz, i * 0.02, 0.3, 1.9)),
      ...chord.slice(-3).reverse().map((hz, i) => pluck(hz, 0.72 + i * 0.016, 0.15, 1.2)),
    ],
  };
};

/** The hammer of a bike bell strikes 18 times per second, and the shell rings on: 따르릉. */
const bell = (turns: readonly number[]): Shot => {
  const strikes = 7;
  const hits = (ring: number): Hit[] => turns.flatMap((from) => Array.from({ length: strikes }, (_, i) => ({ at: from + i * 0.055, level: 0.7 + 0.3 * (i / (strikes - 1)), ring: i === strikes - 1 ? ring : ring * 0.5 })));
  return {
    level: 0.075,
    tone: 10000,
    parts: ([[2093, 0.34, 1.2], [2108, 0.2, 1.1], [3490, 0.22, 0.7], [5260, 0.14, 0.45], [7050, 0.07, 0.28]] as const).map(([hz, level, ring]): Part => ({ wave: 'sine', hz, level, attack: 0.002, hits: hits(ring) })),
  };
};

/** The bolt of a dock: a dry click, a short ring of steel, and the post below it. */
const dock = (first: number, second: number, gap: number): Shot => {
  const hits = (ring: number): Hit[] => [{ at: 0, level: first, ring }, { at: gap, level: second, ring }];
  return {
    level: 0.12,
    tone: 8000,
    parts: [
      { loop: 'hiss', level: 0.5, attack: 0.001, filter: { type: 'bandpass', hz: 3600, q: 0.7 }, hits: hits(0.03) },
      { wave: 'triangle', hz: 1720, level: 0.2, attack: 0.001, hits: hits(0.05) },
      { wave: 'sine', hz: 290, bend: 1.5, level: 0.3, attack: 0.002, hits: hits(0.09) },
    ],
  };
};

/** Every single sound in all its variants. One of each name is heard at a time. */
export const SHOTS: Readonly<Record<ShotName, readonly Shot[]>> = {
  arrival: [arrival([0, 2, 3, 4, 3]), arrival([3, 4, 2, 1, 0])],
  steam: [
    steam([{ at: 0, level: 1, ring: 1.5 }], 5200),
    steam([{ at: 0, level: 0.7, ring: 0.6 }, { at: 0.55, level: 1, ring: 1.7 }], 4700),
    steam([{ at: 0, level: 0.8, ring: 0.9 }], 5700),
  ],
  clink: [clink(2870, 0.085), clink(3240, 0.06), clink(2610, 0.12), clink(3510, 0.075)],
  // 3 · 3 · 7, and a call with its answer.
  drum: [
    drum([0, 1, 2, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14], [0, 1, 2, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14]),
    drum([0, 2, 4, 5, 6, 8, 10, 12, 13, 14], [4, 5, 6, 12, 13, 14]),
  ],
  // E, A, C# minor and B.
  strum: [
    strum([123.47, 164.81, 207.65, 246.94, 329.63]),
    strum([110, 164.81, 220, 277.18, 329.63]),
    strum([138.59, 207.65, 246.94, 329.63, 415.3]),
    strum([123.47, 185, 246.94, 311.13, 369.99]),
  ],
  bell: [bell([0]), bell([0, 0.62]), bell([0, 0.5])],
  dock: [dock(0.55, 1, 0.11), dock(1, 0.6, 0.085)],
};
/** Shortest and longest pause between the starts of two sounds of one kind on a busy, dry day, seconds. Trains ring by timetable. */
export const SHOT_GAP_S: Readonly<Record<Exclude<ShotName, 'arrival'>, readonly [number, number]>> = {
  steam: [9, 21], clink: [2.4, 7], drum: [8, 16], strum: [3.4, 6.5], bell: [10, 24], dock: [7, 18],
};
