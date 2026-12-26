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
/** The engine of a scooter, the call of a cat and its purr. */
export const LOOPS_V3 = ['idle', 'meow', 'purr'] as const;
/** Balls on a court, whistle and cheers beside it, paper lanterns, wind bells, the steam wand of a kiosk and its cups. */
export const LOOPS_V4 = ['bounce', 'sideline', 'paper', 'windbell', 'espresso', 'cups'] as const;
/** Cloth in the wind, the ropes and rings of flagpoles, leaves that skitter and crunch, a taxi that idles and its dispatch radio. */
export const LOOPS_V5 = ['flap', 'halyard', 'leaves', 'crunch', 'engine', 'dispatch'] as const;
/** 'string' is one plucked guitar string. */
export type LoopName = (typeof LOOPS)[number] | (typeof LOOPS_V3)[number] | (typeof LOOPS_V4)[number] | (typeof LOOPS_V5)[number] | 'string';
/** These are played once from the beginning and never repeated. */
export const ONCE: readonly LoopName[] = ['string', 'meow', 'purr'];
/** The place in this list goes into the seed. */
const SEEDED: readonly LoopName[] = [...LOOPS, ...LOOPS_V3, ...LOOPS_V4, ...LOOPS_V5];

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

// ---- a scooter and a cat

/** Strokes per second of a small engine that idles, Hz. */
export const IDLE_HZ = 13;
/** Low thuds of the exhaust, never quite even. Those at the end run on at the beginning, so that the loop has no seam. */
function* idle(n: number, rng: Rng): Baking {
  const x = samples(n);
  const strokes = Math.round((n / LOOP_RATE) * IDLE_HZ);
  const length = Math.floor(0.16 * LOOP_RATE);
  for (let k = 0; k < strokes; k++) {
    const start = Math.floor(((k + 0.12 * rng()) / strokes) * n);
    const loud = (k % 2 ? 0.72 : 1) * (0.85 + 0.15 * rng());
    for (let i = 0; i < length; i++) {
      const t = i / LOOP_RATE;
      const thud = Math.sin(TAU * 78 * t) + 0.6 * Math.sin(TAU * 131 * t) + 0.3 * Math.sin(TAU * 214 * t);
      const at = (start + i) % n;
      x[at] = x[at]! + thud * loud * Math.min(1, t / 0.004) * Math.exp(-t / 0.024);
    }
    if (k % 4 === 3) yield;
  }
  return toPeak(x, 0.9);
}

/** Length of the call and of the purr at their own speed, seconds. */
export const MEOW_S = 0.9;
export const PURR_S = 2.8;
/** The mouth of a cat that calls 야옹 softly: time 0..1, pitch of the voice, and the three resonances, Hz. */
const MEOW = [
  [0, 440, 420, 2150, 3300],
  [0.2, 590, 700, 1950, 3200],
  [0.45, 640, 1050, 1650, 3100],
  [0.75, 560, 720, 1150, 2900],
  [1, 430, 430, 850, 2800],
] as const;
/** Width in Hz and strength of the three resonances. */
const MOUTH = [[190, 1], [260, 0.5], [420, 0.16]] as const;
/** Column of MEOW at a time 0..1. */
function mouth(t: number, column: 1 | 2 | 3 | 4): number {
  let i = 1;
  while (i < MEOW.length - 1 && t > MEOW[i]![0]) i++;
  const from = MEOW[i - 1]!;
  const to = MEOW[i]!;
  const u = (t - from[0]) / (to[0] - from[0]);
  return from[column] + (to[column] - from[column]) * u * u * (3 - 2 * u);
}
/** The harmonics of the voice, each as loud as the resonances let it through. Added up one by one, nothing folds back at the upper end. */
function* meow(n: number, rng: Rng): Baking {
  const x = samples(n);
  const harmonics = 10;
  const block = 64;
  const from = samples(harmonics);
  const to = samples(harmonics);
  const open = (at: number, out: Samples): void => {
    const t = Math.min(1, at / n);
    const hz = mouth(t, 1);
    for (let h = 1; h <= harmonics; h++) {
      let g = 0;
      for (let k = 0; k < MOUTH.length; k++) g += MOUTH[k]![1] / (1 + ((h * hz - mouth(t, (k + 2) as 2 | 3 | 4)) / MOUTH[k]![0]) ** 2);
      out[h - 1] = g / h ** 0.8;
    }
  };
  open(0, to);
  let phase = 0;
  let air = 0;
  for (let i = 0; i < n; i++) {
    if (i % block === 0) {
      from.set(to);
      open(i + block, to);
    }
    const t = i / n;
    phase += (mouth(t, 1) * (1 + 0.012 * Math.sin(TAU * 5.5 * (i / LOOP_RATE)))) / LOOP_RATE;
    phase -= Math.floor(phase);
    const u = (i % block) / block;
    let y = 0;
    for (let h = 0; h < harmonics; h++) y += (from[h]! + (to[h]! - from[h]!) * u) * Math.sin(TAU * (h + 1) * phase);
    air += (rng() * 2 - 1 - air) * 0.35;
    x[i] = (y + 0.05 * air) * Math.sin(Math.PI * t ** 0.75) ** 1.4;
    if (i % 3000 === 2999) yield;
  }
  return toPeak(x, 0.9);
}

/** Soft pushes, about 25 per second, through three resonances of the chest and the throat, while the cat breathes out, in and out again. */
function* purr(n: number, rng: Rng): Baking {
  const x = samples(n);
  const body = ([[135, 0.012, 1], [270, 0.007, 1.1], [560, 0.003, 0.8]] as const).map(([hz, s, level]) => {
    const r = Math.exp(-1 / (s * LOOP_RATE));
    return { a: 2 * r * Math.cos((TAU * hz) / LOOP_RATE), b: r * r, level: level * (1 - r), y1: 0, y2: 0 };
  });
  let phase = 0;
  let still = 0;
  for (let i = 0; i < n; i++) {
    const breath = (i / n) * 3;
    const out = breath < 1 || breath >= 2;
    phase += (out ? 25.5 : 23) / LOOP_RATE;
    phase -= Math.floor(phase);
    const push = Math.exp(-phase / 0.1) * (0.6 + 0.8 * (rng() * 2 - 1));
    let y = 0;
    for (const q of body) {
      const now = push + q.a * q.y1 - q.b * q.y2;
      q.y2 = q.y1;
      q.y1 = now;
      y += now * q.level;
    }
    // Every push goes the same way. This takes out the part that does not move the air.
    still += (y - still) * 0.006;
    x[i] = (y - still) * Math.sin(Math.PI * (breath % 1)) ** 0.8 * (out ? 1 : 0.6);
    if (i % GRAIN_SLICE === GRAIN_SLICE - 1) yield;
  }
  return toPeak(x, 0.9);
}

// ---- sports grounds, lantern strings and coffee kiosks. The pauses between their sounds are part of the loop, so that nothing has to be
// made while somebody listens. Whatever is still ringing at the end runs on at the beginning.

interface Strike {
  readonly hz: number;
  /** The pitch starts this many times higher and drops quickly. */ readonly bend: number;
  /** Seconds until it has faded to 37 % */ readonly fade: number;
  readonly attack: number;
  readonly loud: number;
}
/** One struck tone, added to a loop. at: seconds. */
function strike(x: Samples, at: number, s: Strike): void {
  const start = Math.floor(at * LOOP_RATE);
  const length = Math.min(x.length, Math.ceil(s.fade * 8 * LOOP_RATE));
  let phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / LOOP_RATE;
    phase += (TAU * s.hz * (1 + (s.bend - 1) * Math.exp(-t / 0.014))) / LOOP_RATE;
    const k = (start + i) % x.length;
    x[k] = x[k]! + Math.sin(phase) * s.loud * Math.min(1, t / s.attack) * Math.exp(-t / s.fade);
  }
}
/** One soft puff of noise between two low-pass filters, added to a loop. dull, thin: 0..1 per sample, the upper and the lower end. */
function puff(x: Samples, at: number, seconds: number, dull: number, thin: number, loud: number, rng: Rng): void {
  const start = Math.floor(at * LOOP_RATE);
  const length = Math.floor(seconds * LOOP_RATE);
  let upper = 0;
  let lower = 0;
  for (let i = 0; i < length; i++) {
    upper += (rng() * 2 - 1 - upper) * dull;
    lower += (upper - lower) * thin;
    const k = (start + i) % x.length;
    x[k] = x[k]! + (upper - lower) * loud * Math.sin((Math.PI * i) / length) ** 2;
  }
}

/** A ball on a hard court: dribbles, and now and then a ball that is left to bounce out. */
function* bounce(n: number, rng: Rng): Baking {
  const x = samples(n);
  const end = n / LOOP_RATE - 0.5;
  const thud = (at: number, loud: number): void => {
    strike(x, at, { hz: 122 + 20 * rng(), bend: 1.7, fade: 0.042, attack: 0.003, loud });
    puff(x, at, 0.034, 0.2, 0.02, loud * 2, rng);
  };
  let at = 0.1 + 0.3 * rng();
  let phrase = 0;
  while (at < end) {
    const dropped = phrase++ % 3 === 1;
    let gap = 0.42 + 0.12 * rng();
    let loud = 0.75 + 0.25 * rng();
    for (let left = dropped ? 7 : 3 + Math.floor(rng() * 3); left > 0 && at < end; left--) {
      thud(at, loud * (dropped ? 1 : 0.8 + 0.2 * rng()));
      at += gap * (dropped ? 1 : 0.94 + 0.12 * rng());
      if (dropped) {
        gap *= 0.78;
        loud *= 0.74;
      }
      yield;
    }
    at += 0.5 + 0.9 * rng();
  }
  return toPeak(x, 0.9);
}

/** Echoes from the stand: seconds, and share. They make whistle and cheers sound far away. */
const ECHOES = [[0, 1], [0.13, 0.34], [0.29, 0.16]] as const;
/** The whistle of the referee: seconds after the start of the loop, length, Hz. Two short calls, and one longer one. */
const WHISTLES = [[1.2, 0.16, 2080], [1.48, 0.3, 2080], [9.1, 0.55, 1980]] as const;
/** When the cheers begin in the loop, and how long one of them lasts, seconds. */
const CHEERS_AT = [4.3, 11.2] as const;
const CHEER_S = 1.9;
const CHEER_VOICES = 7;
function* sideline(n: number, rng: Rng): Baking {
  const x = samples(n);
  const add = (from: Samples, at: number, loud: number): void => {
    for (const [late, share] of ECHOES) {
      const start = Math.floor((at + late) * LOOP_RATE);
      for (let i = 0; i < from.length; i++) x[(start + i) % n] = x[(start + i) % n]! + from[i]! * loud * share;
    }
  };
  for (const [at, seconds, hz] of WHISTLES) {
    const tone = samples(Math.floor(seconds * LOOP_RATE));
    let phase = 0;
    for (let i = 0; i < tone.length; i++) {
      const t = i / LOOP_RATE;
      // The pea in the whistle makes it warble.
      const pea = Math.sin(TAU * 27 * t);
      phase += (TAU * (hz + 38 * pea)) / LOOP_RATE;
      tone[i] = Math.sin(phase) * (0.82 + 0.18 * pea) * Math.min(1, t / 0.035, (seconds - t) / 0.07);
    }
    add(tone, at, 0.42);
    yield;
  }
  for (const at of CHEERS_AT) {
    const crowd = samples(Math.floor(CHEER_S * LOOP_RATE));
    for (let k = 0; k < CHEER_VOICES; k++) {
      const length = Math.floor((0.62 + 0.2 * rng()) * crowd.length);
      syllable(crowd, Math.floor(rng() * (crowd.length - length)), length, (k % 2 ? 240 : 150) * (0.88 + 0.3 * rng()), VOWELS[k % 3 ? 0 : 3], 0.6 + 0.4 * rng());
      yield;
    }
    add(toPeak(crowd, 0.9), at, 1);
    yield;
  }
  return toPeak(x, 0.9);
}

/** Paper lanterns that brush against their cable when the wind takes them: groups of short, dull rustles. */
function* paper(n: number, rng: Rng): Baking {
  const x = samples(n);
  const end = n / LOOP_RATE;
  for (let at = 0.2 * rng(); at < end; at += 0.45 + 0.8 * rng()) {
    const near = 0.45 + 0.55 * rng();
    for (let left = 4 + Math.floor(rng() * 5); left > 0; left--) {
      puff(x, at, 0.07 + 0.11 * rng(), 0.3, 0.06, near * (0.4 + 0.6 * rng()), rng);
      at += 0.05 + 0.08 * rng();
    }
    yield;
  }
  return toPeak(x, 0.9);
}

/** Small bells below the eaves, in the key of the campus bells. One to three touches, and long pauses. */
function* windbell(n: number, rng: Rng): Baking {
  const x = samples(n);
  const end = n / LOOP_RATE;
  for (let at = 0.4 + 0.6 * rng(); at < end - 0.6; at += 1.5 + 1.6 * rng()) {
    let loud = 0.6 + 0.4 * rng();
    for (let left = 1 + Math.floor(rng() * 3); left > 0; left--) {
      const hz = 2 * PENTATONIC_HZ[Math.floor(rng() * 3)]!;
      strike(x, at, { hz, bend: 1, fade: 0.34, attack: 0.006, loud });
      strike(x, at, { hz: hz * 2.32, bend: 1, fade: 0.09, attack: 0.004, loud: loud * 0.1 });
      loud *= 0.7;
      at += 0.16 + 0.22 * rng();
      yield;
    }
  }
  return toPeak(x, 0.9);
}

/** Steam that swells while milk is foamed: seconds after the start of the loop, length, strength. */
const FOAMING = [[0.7, 2.1, 1], [7.4, 1.5, 0.8]] as const;
function* espresso(n: number, rng: Rng): Baking {
  const x = samples(n);
  for (const [at, seconds, loud] of FOAMING) {
    const start = Math.floor(at * LOOP_RATE);
    const length = Math.floor(seconds * LOOP_RATE);
    let flutter = 0;
    for (let i = 0; i < length; i++) {
      const t = i / LOOP_RATE;
      flutter += (rng() * 2 - 1 - flutter) * 0.002;
      const swell = Math.min(1, t / 0.4, (seconds - t) / 0.45);
      const k = (start + i) % n;
      x[k] = x[k]! + (rng() * 2 - 1) * loud * swell * swell * (3 - 2 * swell) * safeClamp(0.8 + 6 * flutter, 0.4, 1, 0.8);
      if (i % GRAIN_SLICE === GRAIN_SLICE - 1) yield;
    }
    yield;
  }
  return toPeak(x, 0.9);
}

/** Cups that are put down on their saucers. Glazed clay rings high, not in whole multiples, and very briefly. */
function* cups(n: number, rng: Rng): Baking {
  const x = samples(n);
  const end = n / LOOP_RATE;
  for (let at = 0.3 + 0.4 * rng(); at < end - 0.4; at += 0.9 + 1.3 * rng()) {
    const hz = 1750 + 900 * rng();
    let loud = 0.6 + 0.4 * rng();
    for (let left = 1 + Math.floor(rng() * 3); left > 0; left--) {
      for (const [ratio, share, fade] of [[1, 0.6, 0.032], [1.52, 0.28, 0.02], [2.41, 0.12, 0.011]] as const) strike(x, at, { hz: hz * ratio, bend: 1, fade, attack: 0.002, loud: loud * share });
      loud *= 0.55;
      at += 0.07 + 0.08 * rng();
    }
    yield;
  }
  return toPeak(x, 0.9);
}

// ---- flags, fallen leaves and taxi stands. As above, the pauses are part of the loops.

/** Cloth that beats in gusts: soft, low pushes that follow each other quickly, and a short snap at the fly now and then. */
function* flap(n: number, rng: Rng): Baking {
  const x = samples(n);
  const end = n / LOOP_RATE;
  for (let at = 0.2 * rng(); at < end; at += 0.25 + 0.7 * rng()) {
    const gust = 0.5 + 0.5 * rng();
    const beats = 5 + Math.floor(rng() * 6);
    for (let k = 0; k < beats; k++) {
      const swell = Math.sin((Math.PI * (k + 0.7)) / (beats + 0.4));
      puff(x, at, 0.13 + 0.09 * rng(), 0.045, 0.012, gust * swell * (0.7 + 0.3 * rng()), rng);
      if (rng() < 0.25) puff(x, at + 0.05, 0.035, 0.16, 0.04, gust * swell * 0.2, rng);
      at += 0.13 + 0.09 * rng();
    }
    yield;
  }
  return toPeak(x, 0.9);
}

/** Ropes and rings that touch a steel pole: one to three light pings, and long pauses. A free bar rings at these multiples of its pitch. */
const BAR = [[1, 0.68, 0.17], [2.756, 0.24, 0.07], [3.9, 0.08, 0.03]] as const;
function* halyard(n: number, rng: Rng): Baking {
  const x = samples(n);
  const end = n / LOOP_RATE;
  for (let at = 0.5 + 0.7 * rng(); at < end - 0.8; at += 1.7 + 1.9 * rng()) {
    const hz = 2300 + 500 * rng();
    let loud = 0.55 + 0.45 * rng();
    for (let left = 1 + Math.floor(rng() * 3); left > 0; left--) {
      for (const [ratio, share, fade] of BAR) strike(x, at, { hz: hz * ratio, bend: 1, fade, attack: 0.002, loud: loud * share });
      loud *= 0.6;
      at += 0.11 + 0.17 * rng();
      yield;
    }
  }
  return toPeak(x, 0.9);
}

/** Dry leaves that a breeze pushes over the paving: groups of thin, bright brushes that swell and sink. */
function* leaves(n: number, rng: Rng): Baking {
  const x = samples(n);
  const end = n / LOOP_RATE;
  for (let at = 0.3 * rng(); at < end; at += 0.3 + 0.9 * rng()) {
    const near = 0.45 + 0.55 * rng();
    const brushes = 7 + Math.floor(rng() * 8);
    for (let k = 0; k < brushes; k++) {
      puff(x, at, 0.05 + 0.1 * rng(), 0.8, 0.45, near * Math.sin((Math.PI * (k + 0.7)) / (brushes + 0.4)) * (0.5 + 0.5 * rng()), rng);
      at += 0.03 + 0.06 * rng();
    }
    yield;
  }
  return toPeak(x, 0.9);
}

/** Brittle leaves that break: bursts of tiny, crisp cracks. */
function* crunch(n: number, rng: Rng): Baking {
  const x = samples(n);
  const end = n / LOOP_RATE;
  for (let at = 0.3 + 0.5 * rng(); at < end - 0.3; at += 0.8 + 1.5 * rng()) {
    const near = 0.5 + 0.5 * rng();
    for (let left = 9 + Math.floor(rng() * 12); left > 0; left--) {
      const start = Math.floor(at * LOOP_RATE);
      const fade = 0.0008 + 0.0026 * rng();
      const loud = near * (0.15 + 0.85 * rng() ** 2);
      let before = 0;
      for (let i = 0, length = Math.ceil(fade * 7 * LOOP_RATE); i < length; i++) {
        const air = rng() * 2 - 1;
        const k = (start + i) % n;
        // The difference of two samples has no low end.
        x[k] = x[k]! + (air - 0.75 * before) * loud * Math.min(1, i / 4) * Math.exp(-i / (fade * LOOP_RATE));
        before = air;
      }
      at += 0.006 + 0.026 * rng();
    }
    yield;
  }
  return toPeak(x, 0.9);
}

/** Ignitions per second of a car with four cylinders that idles, Hz. */
export const TAXI_IDLE_HZ = 24;
/** The hum of the engine: multiple of the ignitions, and share. The half one comes from cylinders that are not quite alike. */
const HUM = [[0.5, 0.14], [1, 0.4], [2, 1], [3, 0.55], [4, 0.6], [5, 0.22], [6, 0.26], [8, 0.12]] as const;
/** Every part turns a whole number of times in the loop, so that it has no seam. */
function* engine(n: number, rng: Rng): Baking {
  const x = samples(n);
  const turns = HUM.map(([multiple]) => Math.round((multiple * TAXI_IDLE_HZ * n) / LOOP_RATE));
  const phases = HUM.map(() => rng() * TAU);
  const lope = rng() * TAU;
  for (let i = 0; i < n; i++) {
    const t = (TAU * i) / n;
    let y = 0;
    for (let k = 0; k < HUM.length; k++) y += HUM[k]![1] * Math.sin(turns[k]! * t + phases[k]!);
    x[i] = y * (1 + 0.1 * Math.sin(3 * t + lope) + 0.06 * Math.sin(11 * t));
    if (i % GRAIN_SLICE === GRAIN_SLICE - 1) yield;
  }
  return toPeak(x, 0.9);
}

/** When the radio of the taxi speaks up in the loop, and for how long it crackles, seconds. */
const RADIO_CALLS = [[1.6, 0.5], [8.3, 0.34], [13.1, 0.62]] as const;
/** The two beeps before a call and the one after it, Hz. */
const RADIO_BEEPS_HZ = [1480, 1175, 1480] as const;
const BEEP_S = 0.085;
/** A dispatcher on the radio: the noise gate opens, two beeps, a crackle in place of the words, and a last short beep. */
function* dispatch(n: number, rng: Rng): Baking {
  const x = samples(n);
  const beep = (at: number, hz: number, seconds: number): void => {
    const start = Math.floor(at * LOOP_RATE);
    for (let i = 0, length = Math.floor(seconds * LOOP_RATE); i < length; i++) {
      const t = i / LOOP_RATE;
      const k = (start + i) % n;
      x[k] = x[k]! + (Math.sin(TAU * hz * t) + 0.18 * Math.sin(TAU * 3 * hz * t)) * 0.5 * Math.min(1, t / 0.006, (seconds - t) / 0.012);
    }
  };
  for (const [from, crackle] of RADIO_CALLS) {
    let at = from + 0.3 * rng();
    puff(x, at, 0.05, 0.6, 0.12, 0.7, rng);
    at += 0.06;
    beep(at, RADIO_BEEPS_HZ[0], BEEP_S);
    beep(at + BEEP_S + 0.03, RADIO_BEEPS_HZ[1], BEEP_S);
    yield;
    at += 2 * BEEP_S + 0.09;
    for (const end = at + crackle; at < end; at += 0.03 + 0.035 * rng()) puff(x, at, 0.025 + 0.05 * rng(), 0.6, 0.12, 0.35 + 0.65 * rng(), rng);
    beep(at + 0.05, RADIO_BEEPS_HZ[2], BEEP_S * 0.6);
    yield;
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
  idle: { seconds: 4, make: idle },
  meow: { seconds: MEOW_S, make: meow },
  purr: { seconds: PURR_S, make: purr },
  bounce: { seconds: 8, make: bounce },
  sideline: { seconds: 14, make: sideline },
  paper: { seconds: 5, make: paper },
  windbell: { seconds: 9, make: windbell },
  espresso: { seconds: 13, make: espresso },
  cups: { seconds: 7, make: cups },
  flap: { seconds: 7, make: flap },
  halyard: { seconds: 11, make: halyard },
  leaves: { seconds: 6, make: leaves },
  crunch: { seconds: 9, make: crunch },
  engine: { seconds: 4, make: engine },
  dispatch: { seconds: 17, make: dispatch },
  string: { seconds: 2, make: function* (n, rng) { return toPeak(string(220, n / LOOP_RATE, 0.3, LOOP_RATE, 1 + Math.floor(rng() * 1e6)), 0.9); } },
};

/** Computes the samples of one loop at LOOP_RATE, piece by piece. The same seed gives the same samples. */
export function* bakeLoop(name: LoopName, seed: number): Baking {
  if (name === 'pink') return waterLoop('pink', seed);
  const m = MAKERS[name];
  return yield* m.make(Math.floor(m.seconds * LOOP_RATE), numbers(seed + SEEDED.indexOf(name) * 7919));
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
  /** Plays in the middle and has no left and right of its own. Distance still takes away level and treble. */
  readonly wide?: true;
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

/** The beds of the third version. Their recipes stand apart, so that the lists above stay as they are. */
export const BEDS_V3 = ['cat_shelter', 'food_truck', 'delivery_hub'] as const;
export type BedNameV3 = (typeof BEDS_V3)[number];
export type LifeBedName = BedName | BedNameV3;
export const ALL_BEDS: readonly LifeBedName[] = [...BEDS, ...BEDS_V3];

export const RECIPES_V3: Readonly<Record<BedNameV3, Recipe>> = {
  // A light breeze, and the blades of grass that rub against each other in it.
  cat_shelter: { level: 0.2, far: 800, near: 5200, layers: [
    { loop: 'pink', gain: 0.5, filter: { type: 'bandpass', hz: 560, q: 0.6 }, sway: [0.083, 0.35], sweep: [[0.051, 150], [0.119, 60]] },
    { loop: 'pink', gain: 0.55, rate: 1.21, filter: { type: 'bandpass', hz: 2900, q: 0.6 }, sway: [0.17, 0.45] },
  ] },
  // An even griddle below the hatch, and a few guests who wait in line: low voices whose vowels wander. Truck and line surround the guest.
  food_truck: { level: 0.46, far: 1300, near: 7500, wide: true, layers: [
    { loop: 'hiss', gain: 0.24, rate: 0.9, filter: { type: 'bandpass', hz: 3600, q: 0.6 }, sway: [0.16, 0.25] },
    { loop: 'crackle', gain: 0.14, rate: 0.85, filter: { type: 'bandpass', hz: 2600, q: 0.5 } },
    { loop: 'murmur', gain: 0.5, rate: 0.88, filter: { type: 'bandpass', hz: 430, q: 0.8 }, sway: [0.093, 0.3], sweep: [[0.21, 90], [0.077, 60]] },
  ] },
  // Kitchen fans, talk behind the doors, and a scooter down the street that idles, now closer, now farther away.
  delivery_hub: { level: 0.4, far: 240, near: 2400, layers: [
    { loop: 'brown', gain: 0.26, rate: 1.4, filter: { type: 'bandpass', hz: 170, q: 0.5 }, sway: [0.071, 0.2] },
    { loop: 'murmur', gain: 0.46, rate: 0.93, filter: { type: 'lowpass', hz: 560, q: 0.5 }, sway: [0.11, 0.3] },
    { loop: 'idle', gain: 0.26, filter: { type: 'lowpass', hz: 260, q: 0.5 }, sway: [0.043, 0.6] },
  ] },
};
export const ALL_RECIPES: Readonly<Record<LifeBedName, Recipe>> = { ...RECIPES, ...RECIPES_V3 };

/** The beds of the fourth version, again apart from the lists above. */
export const BEDS_V4 = ['sports_courts', 'night_lanterns', 'coffee_kiosks'] as const;
export type BedNameV4 = (typeof BEDS_V4)[number];
export type AnyBedName = LifeBedName | BedNameV4;
export const EVERY_BED: readonly AnyBedName[] = [...ALL_BEDS, ...BEDS_V4];

/** The loops of one bed have different lengths and speeds, so that together they hardly ever repeat. */
export const RECIPES_V4: Readonly<Record<BedNameV4, Recipe>> = {
  // A ball close by, another one on the far side, and now and then the whistle and the cheers of the stand.
  sports_courts: { level: 0.5, far: 700, near: 4200, layers: [
    { loop: 'bounce', gain: 0.5, filter: { type: 'lowpass', hz: 900, q: 0.5 }, sway: [0.037, 0.25] },
    { loop: 'bounce', gain: 0.2, rate: 0.83, filter: { type: 'lowpass', hz: 420, q: 0.5 }, sway: [0.029, 0.5] },
    { loop: 'sideline', gain: 0.15, filter: { type: 'lowpass', hz: 2400, q: 0.5 }, sway: [0.021, 0.4] },
  ] },
  // The air of a lane at night, paper lanterns that sway in it, and a small bell somewhere.
  night_lanterns: { level: 0.4, far: 600, near: 3600, layers: [
    { loop: 'brown', gain: 0.24, rate: 1.19, filter: { type: 'bandpass', hz: 210, q: 0.5 }, sway: [0.053, 0.3] },
    { loop: 'pink', gain: 0.2, rate: 0.9, filter: { type: 'bandpass', hz: 560, q: 0.6 }, sway: [0.081, 0.35], sweep: [[0.047, 130], [0.113, 50]] },
    { loop: 'paper', gain: 0.4, filter: { type: 'bandpass', hz: 950, q: 0.5 }, sway: [0.067, 0.35] },
    { loop: 'windbell', gain: 0.1, filter: { type: 'lowpass', hz: 3000, q: 0.5 }, sway: [0.043, 0.3] },
  ] },
  // The steam wand, and cups behind the counter.
  coffee_kiosks: { level: 0.4, far: 1400, near: 7500, layers: [
    { loop: 'espresso', gain: 0.3, filter: { type: 'bandpass', hz: 2700, q: 0.7 }, sway: [0.031, 0.25] },
    { loop: 'cups', gain: 0.2, filter: { type: 'lowpass', hz: 5200, q: 0.5 }, sway: [0.059, 0.35] },
  ] },
};
export const EVERY_RECIPE: Readonly<Record<AnyBedName, Recipe>> = { ...ALL_RECIPES, ...RECIPES_V4 };

/** The beds of the fifth version, again apart from the lists above. */
export const BEDS_V5 = ['ceremonial_flags', 'autumn_carpet', 'taxi_stands'] as const;
export type BedNameV5 = (typeof BEDS_V5)[number];
export type EngineBedName = AnyBedName | BedNameV5;
/** Everything that the engine can play. New names follow at the end, because the place in this list sets where the loops of a bed begin. */
export const ENGINE_BEDS: readonly EngineBedName[] = [...EVERY_BED, ...BEDS_V5];

export const RECIPES_V5: Readonly<Record<BedNameV5, Recipe>> = {
  // The swell of the wind in three large cloths, their beating, and now and then a ring that touches its pole.
  ceremonial_flags: { level: 0.5, far: 500, near: 6500, layers: [
    { loop: 'brown', gain: 0.34, rate: 1.07, filter: { type: 'bandpass', hz: 210, q: 0.6 }, sway: [0.087, 0.45], sweep: [[0.053, 60], [0.131, 25]] },
    { loop: 'flap', gain: 0.5, filter: { type: 'bandpass', hz: 260, q: 0.4 }, sway: [0.061, 0.3] },
    { loop: 'halyard', gain: 0.07, filter: { type: 'highpass', hz: 1800, q: 0.5 }, sway: [0.037, 0.35] },
  ] },
  // A breeze in dry leaves, brushes over the paving, and small bursts of brittle cracks.
  autumn_carpet: { level: 0.4, far: 1800, near: 10000, layers: [
    { loop: 'pink', gain: 0.24, rate: 1.11, filter: { type: 'bandpass', hz: 3300, q: 0.7 }, sway: [0.097, 0.5], sweep: [[0.059, 500], [0.139, 250]] },
    { loop: 'leaves', gain: 0.36, filter: { type: 'bandpass', hz: 4200, q: 0.5 }, sway: [0.071, 0.3] },
    { loop: 'crunch', gain: 0.3, filter: { type: 'highpass', hz: 2000, q: 0.5 }, sway: [0.043, 0.3] },
  ] },
  // The hum of a car that waits, and its radio behind a window that is open a little.
  taxi_stands: { level: 0.42, far: 420, near: 4200, layers: [
    { loop: 'engine', gain: 0.4, filter: { type: 'lowpass', hz: 240, q: 0.5 }, sway: [0.049, 0.15] },
    { loop: 'dispatch', gain: 0.17, filter: { type: 'bandpass', hz: 1600, q: 0.7 }, sway: [0.031, 0.2] },
  ] },
};
export const ENGINE_RECIPES: Readonly<Record<EngineBedName, Recipe>> = { ...EVERY_RECIPE, ...RECIPES_V5 };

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
  /** Seconds at the peak between the rise and the fall. For a part with a single hit. */ readonly hold?: number;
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

// ---- single sounds of the third version

export const SHOT_NAMES_V3 = ['meow', 'purr', 'order'] as const;
export type ShotNameV3 = (typeof SHOT_NAMES_V3)[number];
export type LifeShotName = ShotName | ShotNameV3;
export const ALL_SHOT_NAMES: readonly LifeShotName[] = [...SHOT_NAMES, ...SHOT_NAMES_V3];

/** A sample that brings its own rise and fall. It is held at its level, and only its very ends are rounded. */
const whole = (loop: 'meow' | 'purr', seconds: number, rate: number, level: number, tone: number): Shot => ({
  level,
  tone,
  parts: [{ loop, rate, level: 1, attack: 0.02, hold: seconds / rate - 0.09, hits: [{ at: 0, level: 1, ring: 0.05 }] }],
});

/** A bell on the counter: each note is a sine with a little triangle one octave above. Notes: Hz, seconds after the start, level, ring. */
const order = (notes: readonly (readonly [hz: number, at: number, level: number, ring: number])[]): Shot => ({
  level: 0.08,
  tone: 9000,
  parts: notes.flatMap(([hz, at, level, ring]): Part[] => [
    { wave: 'sine', hz, level: 0.62 * level, attack: 0.004, hits: [{ at, level: 1, ring }] },
    { wave: 'triangle', hz: hz * 2, level: 0.16 * level, attack: 0.004, hits: [{ at, level: 1, ring: ring * 0.55 }] },
  ]),
});

export const SHOTS_V3: Readonly<Record<ShotNameV3, readonly Shot[]>> = {
  // Three cats: a grown one, a small one and a heavy one.
  meow: [whole('meow', MEOW_S, 1, 0.075, 3400), whole('meow', MEOW_S, 1.16, 0.06, 3600), whole('meow', MEOW_S, 0.87, 0.075, 3000)],
  purr: [whole('purr', PURR_S, 1, 0.085, 1500), whole('purr', PURR_S, 0.9, 0.085, 1300)],
  // B and G#, one long E, and B twice, in the key of the campus bells.
  order: [
    order([[1975.53, 0, 1, 0.8], [1661.22, 0.21, 0.9, 1.1]]),
    order([[1319, 0, 1, 1.4]]),
    order([[1975.53, 0, 0.8, 0.4], [1975.53, 0.16, 1, 0.9]]),
  ],
};
export const ALL_SHOTS: Readonly<Record<LifeShotName, readonly Shot[]>> = { ...SHOTS, ...SHOTS_V3 };

/** One entry is drawn for every call: which sound, and which of its variants. */
export interface Call { readonly name: ShotNameV3; readonly variant: number }
export const CAT_CALLS: readonly Call[] = [
  { name: 'meow', variant: 0 }, { name: 'purr', variant: 0 }, { name: 'meow', variant: 1 }, { name: 'purr', variant: 1 }, { name: 'meow', variant: 2 },
];
export const ORDER_CALLS: readonly Call[] = [{ name: 'order', variant: 0 }, { name: 'order', variant: 1 }, { name: 'order', variant: 2 }];
/** Shortest and longest time between the starts of two calls, seconds. Neither rain nor the hour changes it. */
export const CAT_GAP_S = [12, 18] as const;
export const ORDER_GAP_S = [9, 22] as const;
