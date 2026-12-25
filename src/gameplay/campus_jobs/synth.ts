import { settings } from '../../ui/settings.ts';
import { MIN_EXP_VALUE, safeFinite, safePositive, safeTime } from '../world_interactions/synth.ts';
import type { SynthAudioContext } from '../world_interactions/synth.ts';

interface Tone {
  readonly type?: OscillatorType;
  readonly from: number;
  readonly to?: number;
  readonly at?: number;
  readonly lasts: number;
  readonly gain: number;
}

interface Hiss {
  readonly filter: BiquadFilterType;
  readonly hz: number;
  readonly q?: number;
  readonly at?: number;
  readonly lasts: number;
  readonly gain: number;
}

/**
 * Sounds of the three routines, made on the spot without files. Give null for silence, or a context for tests; otherwise one is opened at
 * the first sound, which always follows a key press.
 */
export class JobSynth {
  readonly #own: boolean;
  #ctx: SynthAudioContext | null;
  #noise: AudioBuffer | null = null;

  constructor(injected?: SynthAudioContext | null) {
    this.#own = injected === undefined;
    this.#ctx = injected ?? null;
  }

  /** Grinder, pump and steam wand. */
  machine(): void {
    this.#hiss({ filter: 'bandpass', hz: 1900, q: 0.9, lasts: 0.34, gain: 0.1 });
    this.#tone({ type: 'sawtooth', from: 92, to: 74, lasts: 0.42, gain: 0.05 });
    this.#hiss({ filter: 'highpass', hz: 4200, at: 0.36, lasts: 0.5, gain: 0.07 });
  }

  /** Bell on the counter: ding, dong. */
  dingDong(): void {
    this.#tone({ from: 1318.5, lasts: 0.32, gain: 0.17 });
    this.#tone({ from: 1046.5, at: 0.15, lasts: 0.5, gain: 0.17 });
  }

  wrong(): void {
    this.#tone({ type: 'triangle', from: 196, to: 130.8, lasts: 0.26, gain: 0.16 });
  }

  /** A page is turned. */
  page(): void {
    this.#hiss({ filter: 'bandpass', hz: 2600, q: 0.6, lasts: 0.2, gain: 0.07 });
  }

  /** A calm chord at the end of a session. */
  focus(): void {
    [392, 493.9, 587.3].forEach((hz, i) => { this.#tone({ from: hz, at: i * 0.09, lasts: 0.8, gain: 0.09 }); });
  }

  /** Typewriter and the bell at the end of its line. */
  typewriter(): void {
    for (let i = 0; i < 5; i++) this.#hiss({ filter: 'bandpass', hz: 3100 + (i % 2) * 500, q: 2.4, at: i * 0.075, lasts: 0.045, gain: 0.16 });
    this.#tone({ from: 2093, at: 0.42, lasts: 0.55, gain: 0.1 });
  }

  dispose(): void {
    if (this.#own && this.#ctx) void Promise.resolve(this.#ctx.close()).catch(() => { /* already closed */ });
    this.#ctx = null;
    this.#noise = null;
  }

  // ---- parts

  #open(): SynthAudioContext | null {
    if (!this.#ctx && this.#own && typeof AudioContext !== 'undefined') {
      try { this.#ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { return null; }
    }
    if (this.#ctx?.state === 'suspended') void Promise.resolve(this.#ctx.resume()).catch(() => { /* the browser wants a key press first */ });
    return this.#ctx;
  }

  /** Gain node that fades out by itself, at the volume the player has chosen. */
  #fade(ctx: SynthAudioContext, gain: number, t0: number, t1: number): GainNode {
    const g = ctx.createGain(), { master, effects } = settings.now;
    g.gain.setValueAtTime(safePositive(gain * safeFinite(master * effects, 0.7, 0, 1), MIN_EXP_VALUE, MIN_EXP_VALUE, 0.5), t0);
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

  #hiss({ filter, hz, q = 0.7, at = 0, lasts, gain }: Hiss): void {
    const ctx = this.#open();
    if (!ctx) return;
    const t0 = safeTime(ctx.currentTime, 0.004 + at), t1 = safeTime(t0, lasts), src = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    src.buffer = this.#noiseOf(ctx);
    f.type = filter;
    f.frequency.setValueAtTime(safePositive(hz, 1000, 40, 12000), t0);
    f.Q.setValueAtTime(safePositive(q, 0.7, 0.1, 12), t0);
    src.connect(f);
    f.connect(this.#fade(ctx, gain, t0, t1));
    src.start(t0);
    src.stop(safeTime(t1, 0.02));
  }

  #noiseOf(ctx: SynthAudioContext): AudioBuffer {
    if (this.#noise) return this.#noise;
    const rate = Math.round(safePositive(ctx.sampleRate, 44100, 8000, 192000)), buffer = ctx.createBuffer(1, Math.ceil(rate * 0.6), rate), out = buffer.getChannelData(0);
    let seed = 0x2f6e2b1;
    for (let i = 0; i < out.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; out[i] = (seed / 0xffffffff) * 2 - 1; }
    this.#noise = buffer;
    return buffer;
  }
}
