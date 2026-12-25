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

interface Hiss {
  readonly from: number;
  readonly to: number;
  readonly at?: number;
  readonly lasts: number;
  readonly gain: number;
}

/** Seconds for a sound to reach its level, so that it does not click. */
const ATTACK_S = 0.008;

/**
 * Doors and chimes of the shuttle, made on the spot without files. Give null for silence, or a context for tests; otherwise one is opened
 * at the first sound, which always follows a key press or a click. Without Web Audio every sound is silence.
 */
export class ShuttleSynth {
  readonly #own: boolean;
  #ctx: SynthAudioContext | null;
  #noise: AudioBuffer | null = null;
  #closed = false;

  constructor(injected?: SynthAudioContext | null) {
    this.#own = injected === undefined;
    this.#ctx = injected ?? null;
  }

  /** The compressed-air doors slide open and the bell of the stop rings. */
  depart(): void {
    this.#hiss({ from: 5200, to: 1500, lasts: 0.34, gain: 0.13 });
    this.#tone({ type: 'triangle', from: 118, to: 62, at: 0.27, lasts: 0.13, gain: 0.2 });
    this.#tone({ from: 783.99, at: 0.1, lasts: 0.42, gain: 0.15 });
    this.#tone({ from: 1046.5, at: 0.24, lasts: 0.5, gain: 0.13 });
  }

  /** Two falling notes at the next stop, and the doors once more. */
  arrive(): void {
    this.#tone({ from: 1046.5, lasts: 0.4, gain: 0.14 });
    this.#tone({ from: 783.99, at: 0.17, lasts: 0.62, gain: 0.14 });
    this.#hiss({ from: 1800, to: 4600, at: 0.12, lasts: 0.3, gain: 0.08 });
  }

  dispose(): void {
    this.#closed = true;
    if (this.#own && this.#ctx) void Promise.resolve(this.#ctx.close()).catch(() => { /* already closed */ });
    this.#ctx = null;
    this.#noise = null;
  }

  // ---- parts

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

  #fade(ctx: SynthAudioContext, gain: number, t0: number, t1: number): GainNode {
    const g = ctx.createGain(), top = safePositive(gain * this.#volume(), MIN_EXP_VALUE, MIN_EXP_VALUE, 0.4);
    g.gain.setValueAtTime(MIN_EXP_VALUE, t0);
    g.gain.exponentialRampToValueAtTime(top, safeTime(t0, ATTACK_S));
    g.gain.exponentialRampToValueAtTime(MIN_EXP_VALUE, t1);
    g.connect(ctx.destination);
    return g;
  }

  #tone({ type = 'sine', from, to = from, at = 0, lasts, gain }: Tone): void {
    const ctx = this.#open();
    if (!ctx) return;
    const t0 = safeTime(ctx.currentTime, 0.004 + at), t1 = safeTime(t0, lasts), osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(safePositive(from, 440, 30, 8000), t0);
    osc.frequency.exponentialRampToValueAtTime(safePositive(to, 440, 30, 8000), t1);
    osc.connect(this.#fade(ctx, gain, t0, t1));
    osc.start(t0);
    osc.stop(safeTime(t1, 0.02));
  }

  #hiss({ from, to, at = 0, lasts, gain }: Hiss): void {
    const ctx = this.#open();
    if (!ctx) return;
    const t0 = safeTime(ctx.currentTime, 0.004 + at), t1 = safeTime(t0, lasts), src = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    src.buffer = this.#noiseOf(ctx);
    f.type = 'bandpass';
    f.frequency.setValueAtTime(safePositive(from, 1000, 40, 12000), t0);
    f.frequency.exponentialRampToValueAtTime(safePositive(to, 1000, 40, 12000), t1);
    f.Q.setValueAtTime(0.8, t0);
    src.connect(f);
    f.connect(this.#fade(ctx, gain, t0, t1));
    src.start(t0);
    src.stop(safeTime(t1, 0.02));
  }

  #noiseOf(ctx: SynthAudioContext): AudioBuffer {
    if (this.#noise) return this.#noise;
    const rate = Math.round(safePositive(ctx.sampleRate, 44100, 8000, 192000)), buffer = ctx.createBuffer(1, Math.ceil(rate * 0.5), rate), out = buffer.getChannelData(0);
    let seed = 0x5a17c3d;
    for (let i = 0; i < out.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; out[i] = (seed / 0xffffffff) * 2 - 1; }
    this.#noise = buffer;
    return buffer;
  }
}
