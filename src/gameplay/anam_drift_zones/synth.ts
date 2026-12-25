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
/** The last chord of the fanfare grows with the stars. */
const FANFARE: readonly (readonly number[])[] = [[330, 392], [440, 554.37], [440, 554.37, 659.25], [440, 554.37, 659.25, 880]];

/**
 * Entry sweep, rising chain notes and the fanfare of the drift zones, made on the spot without files. Give null for silence, or a context for
 * tests; otherwise one is opened at the first sound, long after the first key press. Without Web Audio every sound is silence.
 */
export class DriftSynth {
  readonly #own: boolean;
  #ctx: SynthAudioContext | null;
  #closed = false;

  constructor(injected?: SynthAudioContext | null) {
    this.#own = injected === undefined;
    this.#ctx = injected ?? null;
  }

  /** The car drives in. */
  enter(): void {
    this.#tone({ type: 'sawtooth', from: 220, to: 660, lasts: 0.22, gain: 0.06 });
    this.#tone({ type: 'triangle', from: 880, at: 0.16, lasts: 0.3, gain: 0.16 });
  }
  /** level: 1 to 4, one for every half step of the multiplier. */
  combo(level: number): void {
    const base = 523.25 * 2 ** ((Math.round(safeFinite(level, 1, 1, 4)) * 3) / 12);
    this.#tone({ type: 'square', from: base, to: base * 1.5, lasts: 0.12, gain: 0.05 });
    this.#tone({ type: 'triangle', from: base * 1.5, at: 0.07, lasts: 0.2, gain: 0.13 });
  }
  finish(stars: number): void {
    const chord = FANFARE[Math.round(safeFinite(stars, 0, 0, 3))]!;
    chord.forEach((f, i) => { this.#tone({ type: 'triangle', from: f, at: i * 0.1, lasts: 0.24, gain: 0.18 }); });
    if (chord.length < 3) return;
    for (const f of chord) this.#tone({ type: 'triangle', from: f, at: chord.length * 0.1 + 0.04, lasts: 0.9, gain: 0.09 });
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
