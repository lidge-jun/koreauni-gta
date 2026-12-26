import { finite, MIN_LEVEL } from '../campus_sports/synth.ts';
import type { SynthAudioContext, SynthOptions } from '../campus_sports/synth.ts';

export type { SynthAudioContext, SynthOptions };

interface Tone {
  readonly type: OscillatorType;
  readonly from: number;
  readonly to: number;
  readonly level: number;
  readonly lengthS: number;
  readonly delayS?: number;
}

/** The meter is switched on: two short beeps of a small speaker. */
const METER: readonly Tone[] = [
  { type: 'square', from: 1760, to: 1760, level: 0.05, lengthS: 0.07 },
  { type: 'square', from: 2217.46, to: 2217.46, level: 0.05, lengthS: 0.11, delayS: 0.1 },
];
/** Arrived: a run upwards that ends in a chord. */
const FARE: readonly Tone[] = [
  { type: 'triangle', from: 523.25, to: 523.25, level: 0.16, lengthS: 0.18 },
  { type: 'triangle', from: 659.25, to: 659.25, level: 0.16, lengthS: 0.18, delayS: 0.1 },
  { type: 'triangle', from: 783.99, to: 783.99, level: 0.17, lengthS: 0.6, delayS: 0.2 },
  { type: 'sine', from: 1046.5, to: 1046.5, level: 0.17, lengthS: 0.7, delayS: 0.2 },
];
/** On top of it after a ride without a knock. */
const SMOOTH: readonly Tone[] = [
  { type: 'triangle', from: 1046.5, to: 1046.5, level: 0.13, lengthS: 0.16, delayS: 0.42 },
  { type: 'triangle', from: 1318.51, to: 1318.51, level: 0.13, lengthS: 0.16, delayS: 0.52 },
  { type: 'sine', from: 1567.98, to: 1567.98, level: 0.16, lengthS: 0.9, delayS: 0.62 },
];
const FAILED: readonly Tone[] = [
  { type: 'triangle', from: 370, to: 349.23, level: 0.16, lengthS: 0.24 },
  { type: 'triangle', from: 277.18, to: 233.08, level: 0.16, lengthS: 0.5, delayS: 0.2 },
];
const WARNING: readonly Tone[] = [
  { type: 'sine', from: 160, to: 70, level: 0.22, lengthS: 0.18 },
  { type: 'square', from: 622.25, to: 587.33, level: 0.05, lengthS: 0.12, delayS: 0.06 },
  { type: 'square', from: 622.25, to: 587.33, level: 0.05, lengthS: 0.12, delayS: 0.22 },
];
const HURRY: readonly Tone[] = [{ type: 'square', from: 1174.66, to: 1174.66, level: 0.035, lengthS: 0.06 }];

/**
 * Sounds of the taxi, all of them made here. Every value and time that reaches an AudioParam passes through finite(). Without Web Audio,
 * or with a context of null, everything stays silent.
 */
export class TaxiSynth {
  #context: SynthAudioContext | null;
  readonly #own: boolean;
  readonly #volume: () => number;
  #closed = false;

  constructor(options: SynthOptions = {}) {
    this.#context = options.context ?? null;
    this.#own = options.context === undefined;
    this.#volume = options.volume ?? ((): number => 1);
  }

  #open(): SynthAudioContext | null {
    if (this.#closed) return null;
    if (this.#context === null) {
      if (!this.#own || typeof AudioContext === 'undefined') return null;
      try { this.#context = new AudioContext({ latencyHint: 'interactive' }); } catch { return null; }
    }
    const context = this.#context;
    if (context.state === 'closed') return null;
    if (context.state === 'suspended') void Promise.resolve(context.resume()).catch(() => { /* the browser waits for a key or a click */ });
    return context;
  }

  #play(tones: readonly Tone[], pitch = 1): void {
    const volume = finite(this.#volume(), 0, 0, 1);
    if (volume <= 0) return;
    const context = this.#open();
    if (!context) return;
    const now = finite(context.currentTime, 0, 0, 1e9) + 0.004, bend = finite(pitch, 1, 0.5, 2);
    for (const q of tones) this.#tone(context, q, now + finite(q.delayS ?? 0, 0, 0, 5), volume, bend);
  }

  /** A tone that rises quickly and dies away. */
  #tone(context: SynthAudioContext, q: Tone, start: number, volume: number, bend: number): void {
    const end = start + finite(q.lengthS, 0.1, 0.03, 4), top = finite(q.level * volume, MIN_LEVEL, MIN_LEVEL, 0.8), gain = context.createGain(), source = context.createOscillator();
    gain.gain.setValueAtTime(MIN_LEVEL, start);
    gain.gain.linearRampToValueAtTime(top, start + Math.min(0.006, (end - start) / 2));
    gain.gain.exponentialRampToValueAtTime(MIN_LEVEL, end);
    source.type = q.type;
    source.frequency.setValueAtTime(finite(q.from * bend, 440, 30, 8000), start);
    source.frequency.exponentialRampToValueAtTime(finite(q.to * bend, 440, 30, 8000), end);
    source.connect(gain);
    gain.connect(context.destination);
    source.start(start);
    source.stop(end + 0.02);
    source.onended = (): void => {
      source.disconnect();
      gain.disconnect();
    };
  }

  /** Somebody got in. */
  boarded(): void { this.#play(METER); }
  /** Paid. Every ride in a row sounds a little higher, up to the fourth. */
  arrived(streak: number, smooth: boolean): void {
    const pitch = 2 ** ((finite(streak, 1, 1, 4) - 1) / 12);
    this.#play(FARE, pitch);
    if (smooth) this.#play(SMOOTH, pitch);
  }
  failed(): void { this.#play(FAILED); }
  /** The passenger was thrown about. */
  knocked(): void { this.#play(WARNING); }
  /** One of the last ten seconds. */
  hurry(): void { this.#play(HURRY); }

  dispose(): void {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#own && this.#context) void Promise.resolve(this.#context.close()).catch(() => { /* already closed */ });
    this.#context = null;
  }
}
