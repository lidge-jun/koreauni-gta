/**
 * What the buskers play and the instruments they play it on: three loops of four bars, and one note of each instrument worked out sample by
 * sample. Strings are Karplus-Strong. The same numbers come out in every game.
 */
import type { BuskingSiteId } from './sites.ts';

// ---- what is played

export interface Chord { readonly name: string; readonly bass: number; /** From low to high, MIDI. */ readonly tones: readonly [number, number, number, number] }
export interface Tune {
  readonly bpm: number;
  /** Share of an eighth by which every second one comes late. */
  readonly swing: number;
  /** One chord per bar; the four bars are a loop. */
  readonly chords: readonly [Chord, Chord, Chord, Chord];
  /** Per eighth: tone of the chord that the guitar plucks, -1 for none. */
  readonly pluck: readonly number[];
  /** Per eighth: strength of the cajon's low beat and of its edge. */
  readonly thump: readonly number[];
  readonly snap: readonly number[];
  /** Per eighth: strength of the electric piano, which plays the whole chord. */
  readonly keys: readonly number[];
  readonly pad: number;
}
const chord = (name: string, bass: number, ...tones: [number, number, number, number]): Chord => ({ name, bass, tones });

export const TUNES: Readonly<Record<BuskingSiteId, Tune>> = {
  minju_square: {
    bpm: 84, swing: 0.06, pad: 0.05,
    chords: [chord('C', 48, 55, 60, 64, 67), chord('G/B', 47, 55, 59, 62, 67), chord('Am7', 45, 55, 60, 64, 67), chord('Fadd9', 41, 57, 60, 65, 67)],
    pluck: [-1, 1, 2, 3, 2, 1, 3, 1], thump: [0.8, 0, 0, 0, 0.6, 0, 0, 0], snap: [0, 0, 0.25, 0, 0, 0, 0.25, 0], keys: [0, 0, 0, 0, 0, 0, 0, 0],
  },
  chamsari_corner: {
    bpm: 68, swing: 0, pad: 0.08,
    chords: [chord('Fmaj7', 41, 57, 60, 64, 69), chord('Em7', 40, 55, 59, 62, 67), chord('Dm9', 38, 57, 60, 64, 65), chord('Cmaj7', 48, 55, 59, 64, 71)],
    pluck: [-1, 0, 1, 2, 3, 2, 1, 2], thump: [0.5, 0, 0, 0, 0, 0.3, 0, 0], snap: [0, 0, 0, 0, 0.2, 0, 0, 0], keys: [0.8, 0, 0, 0, 0, 0.45, 0, 0],
  },
  hana_square: {
    bpm: 96, swing: 0.3, pad: 0.045,
    chords: [chord('Dm7', 38, 53, 57, 60, 64), chord('G13', 43, 53, 57, 59, 64), chord('Cmaj7', 48, 52, 55, 59, 62), chord('A7', 45, 55, 61, 64, 65)],
    pluck: [0, 2, -1, 3, 1, -1, 2, 1], thump: [0.85, 0, 0, 0.45, 0.7, 0, 0, 0.35], snap: [0, 0, 0.5, 0, 0, 0.2, 0.5, 0], keys: [0, 0, 0, 0, 0, 0, 0, 0],
  },
};
/** Eighths in which the guitar strums the whole chord during an encore, and how hard. */
export const ENCORE_STRUM: readonly number[] = [1, 0, 0.6, 0.45, 0, 0.55, 0.8, 0.45];
export const ENCORE_TEMPO = 1.16;
export const eighthOf = (t: Tune, encore: boolean): number => 30 / (t.bpm * (encore ? ENCORE_TEMPO : 1));
export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

// ---- instruments

export const RATE = 24000;
export type Voice = 'string' | 'keys' | 'thump' | 'snap' | 'clap';
/** Notes that are worked out; the others are taken from the closest one. */
export const STRING_NOTES: readonly number[] = [41, 48, 55, 61, 67];
export const KEY_NOTES: readonly number[] = [57, 66];

/** Numbers in 0..1 that are the same in every game. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One note of an instrument between -1 and 1, starting and ending at 0. */
export function render(voice: Voice, midi = 60): Float32Array<ArrayBuffer> {
  const f = hz(midi);
  const rng = seeded(midi * 7919 + voice.length * 104729);
  const seconds = { string: 2.2, keys: 2, thump: 0.42, snap: 0.13, clap: 0.12 }[voice];
  const out = new Float32Array(Math.round(seconds * RATE));
  if (voice === 'string') {
    // The loop filter adds half a sample; the rest of the period is reached between two samples.
    const period = RATE / f - 0.5;
    const n = Math.floor(period);
    const part = period - n;
    const line = new Float32Array(n + 1);
    let soft = 0;
    for (let i = 0; i <= n; i++) {
      soft += 0.42 * (rng() * 2 - 1 - soft);
      line[i] = soft;
    }
    // Plucked near the sound hole: that takes the harmonics out that would sound like wire.
    const pick = Math.max(1, Math.round(n * 0.22));
    const start = line.slice();
    for (let i = 0; i <= n; i++) line[i] = start[i] - 0.85 * start[(i + n + 1 - pick) % (n + 1)];
    const keep = Math.min(0.9985, 0.001 ** (1 / (f * 2.6)));
    let last = 0;
    for (let i = 0, p = 0; i < out.length; i++) {
      const next = (p + 1) % (n + 1);
      const v = line[p] * part + line[next] * (1 - part);
      line[p] = keep * 0.5 * (v + last);
      last = v;
      out[i] = v;
      p = next;
    }
  } else for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const w = 2 * Math.PI * f * t;
    if (voice === 'keys') out[i] = Math.sin(w + 0.9 * Math.exp(-t * 5) * Math.sin(w)) * Math.exp(-t * 1.9) + 0.16 * Math.sin(w * 7.01) * Math.exp(-t * 16);
    else if (voice === 'thump') out[i] = Math.sin(2 * Math.PI * (62 * t + (48 / 22) * (1 - Math.exp(-22 * t)))) * Math.exp(-t * 11) + 0.12 * (rng() * 2 - 1) * Math.exp(-t * 160);
    else out[i] = (rng() * 2 - 1) * Math.exp(-t * (voice === 'snap' ? 38 : 46)) + (voice === 'snap' ? 0.4 * Math.sin(2 * Math.PI * 205 * t) * Math.exp(-t * 30) : 0);
  }
  if (voice === 'clap') for (let i = out.length - 1; i > 0; i--) out[i] -= 0.82 * out[i - 1];
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  const fade = Math.round(RATE * 0.05);
  for (let i = 0; i < out.length; i++) out[i] *= (Math.min(1, i / 36) * Math.min(1, (out.length - 1 - i) / fade)) / (peak || 1);
  return out;
}
