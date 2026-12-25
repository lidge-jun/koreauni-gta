import { settings } from '../../ui/settings.ts';
import { MIN_EXP_VALUE, safeFinite, safePositive, safeTime } from '../world_interactions/synth.ts';
import type { SynthAudioContext } from '../world_interactions/synth.ts';

export type { SynthAudioContext };

interface Tone {
  readonly type?: OscillatorType;
  readonly from: number;
  readonly to?: number;
  readonly at?: number;
  readonly lasts: number;
  readonly gain: number;
}

/** Seconds for a sound to reach its level, so that it does not click. */
const ATTACK_S = 0.008;
/** Steps of a major pentatonic scale, in semitones: every checkpoint sounds higher than the one before. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19] as const;
/** The last chord of the fanfare grows with the stars. */
const FANFARE: readonly (readonly number[])[] = [[392, 440], [523.25, 659.25], [523.25, 659.25, 783.99], [523.25, 659.25, 783.99, 1046.5]];

/**
 * Beeps, chimes and the fanfare of the running club, made on the spot without files. Give null for silence, or a context for tests;
 * otherwise one is opened at the first sound, which always follows a key press. Without Web Audio every sound is silence.
 */
export class RunSynth {
  readonly #own: boolean;
  #ctx: SynthAudioContext | null;
  #closed = false;

  constructor(injected?: SynthAudioContext | null) {
    this.#own = injected === undefined;
    this.#ctx = injected ?? null;
  }

  /** Three, two, one. */
  count(): void { this.#tone({ type: 'square', from: 880, lasts: 0.13, gain: 0.07 }); }
  go(): void {
    this.#tone({ type: 'square', from: 1760, lasts: 0.42, gain: 0.08 });
    this.#tone({ from: 880, lasts: 0.42, gain: 0.12 });
  }
  /** n: checkpoints passed so far. */
  pass(n: number, of: number): void {
    const step = Math.round(safeFinite(n, 1, 1, SCALE.length) - 1), base = 523.25 * 2 ** (SCALE[step]! / 12), last = of - n === 1;
    this.#tone({ type: 'triangle', from: base, lasts: 0.26, gain: 0.2 });
    this.#tone({ from: base * 1.5, at: 0.09, lasts: 0.36, gain: 0.14 });
    // One more checkpoint to go.
    if (last) this.#tone({ from: base * 2, at: 0.18, lasts: 0.42, gain: 0.11 });
  }
  finish(stars: number): void {
    const chord = FANFARE[Math.round(safeFinite(stars, 0, 0, 3))]!;
    chord.forEach((f, i) => { this.#tone({ type: 'triangle', from: f, at: i * 0.12, lasts: 0.24, gain: 0.18 }); });
    if (chord.length < 3) return;
    for (const f of chord) this.#tone({ type: 'triangle', from: f, at: chord.length * 0.12 + 0.04, lasts: 0.9, gain: 0.09 });
  }

  dispose(): void {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#own && this.#ctx) void Promise.resolve(this.#ctx.close()).catch(() => { /* already closed */ });
    this.#ctx = null;
  }

  /** 0..1, or 0 when nothing should be heard. */
  #volume(): number {
    const { master, effects } = settings.now;
    return safeFinite(master, 0, 0, 1) * safeFinite(effects, 0, 0, 1);
  }

  #open(): SynthAudioContext | null {
    if (this.#closed || this.#volume() <= 0) return null;
    if (!this.#ctx && this.#own && typeof AudioContext !== 'undefined') {
      try { this.#ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { return null; }
    }
    if (this.#ctx?.state === 'suspended') void Promise.resolve(this.#ctx.resume()).catch(() => { /* the browser wants a key press first */ });
    return this.#ctx;
  }

  #tone({ type = 'sine', from, to = from, at = 0, lasts, gain }: Tone): void {
    const ctx = this.#open();
    if (!ctx) return;
    const t0 = safeTime(ctx.currentTime, 0.004 + at), t1 = safeTime(t0, lasts), osc = ctx.createOscillator(), g = ctx.createGain();
    g.gain.setValueAtTime(MIN_EXP_VALUE, t0);
    g.gain.exponentialRampToValueAtTime(safePositive(gain * this.#volume(), MIN_EXP_VALUE, MIN_EXP_VALUE, 0.4), safeTime(t0, ATTACK_S));
    g.gain.exponentialRampToValueAtTime(MIN_EXP_VALUE, t1);
    g.connect(ctx.destination);
    osc.type = type;
    osc.frequency.setValueAtTime(safePositive(from, 440, 30, 8000), t0);
    osc.frequency.exponentialRampToValueAtTime(safePositive(to, 440, 30, 8000), t1);
    osc.connect(g);
    osc.start(t0);
    osc.stop(safeTime(t1, 0.02));
  }
}
