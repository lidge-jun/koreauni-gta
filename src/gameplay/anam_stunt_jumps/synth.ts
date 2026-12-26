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
const FANFARE: readonly number[] = [523.25, 659.25, 783.99];
/** The first time that a ramp is cleared the fanfare climbs higher. */
const FIRST_FANFARE: readonly number[] = [523.25, 659.25, 783.99, 1046.5, 1318.5];

/**
 * Rising sweep of the take-off, fanfare of a good landing and the dull thud of a bad one, made on the spot without files. Give null for silence, or a
 * context for tests; otherwise one is opened at the first sound, long after the first key press. Without Web Audio every sound is silence.
 */
export class StuntSynth {
  readonly #own: boolean;
  #ctx: SynthAudioContext | null;
  #closed = false;

  constructor(injected?: SynthAudioContext | null) {
    this.#own = injected === undefined;
    this.#ctx = injected ?? null;
  }

  takeoff(): void {
    this.#tone({ type: 'sawtooth', from: 160, to: 900, lasts: 0.5, gain: 0.05 });
    this.#tone({ type: 'triangle', from: 320, to: 1280, at: 0.05, lasts: 0.55, gain: 0.12 });
  }
  success(first: boolean): void {
    const chord = first ? FIRST_FANFARE : FANFARE;
    chord.forEach((f, i) => { this.#tone({ type: 'triangle', from: f, at: i * 0.09, lasts: 0.24, gain: 0.17 }); });
    for (const f of FANFARE) this.#tone({ type: 'triangle', from: f, at: chord.length * 0.09 + 0.04, lasts: 0.8, gain: 0.08 });
  }
  fail(): void {
    this.#tone({ type: 'sine', from: 130, to: 42, lasts: 0.34, gain: 0.3 });
    this.#tone({ type: 'triangle', from: 82, to: 36, at: 0.03, lasts: 0.4, gain: 0.16 });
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
