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

/** A dish that has just been called: high bell, low bell. */
const DING_DONG: readonly Tone[] = [
  { type: 'sine', from: 987.77, to: 985, level: 0.24, lengthS: 0.55 },
  { type: 'triangle', from: 1975.5, to: 1970, level: 0.06, lengthS: 0.3 },
  { type: 'sine', from: 783.99, to: 781, level: 0.24, lengthS: 0.75, delayS: 0.24 },
  { type: 'triangle', from: 1567.98, to: 1562, level: 0.06, lengthS: 0.4, delayS: 0.24 },
];
/** The till: a quick run upwards that ends in a ringing drawer. */
const SETTLED: readonly Tone[] = [
  { type: 'triangle', from: 659.25, to: 659.25, level: 0.17, lengthS: 0.2 },
  { type: 'triangle', from: 830.61, to: 830.61, level: 0.17, lengthS: 0.2, delayS: 0.08 },
  { type: 'triangle', from: 987.77, to: 987.77, level: 0.17, lengthS: 0.24, delayS: 0.16 },
  { type: 'sine', from: 1318.51, to: 1318.51, level: 0.2, lengthS: 0.7, delayS: 0.26 },
  { type: 'sine', from: 2637.02, to: 2630, level: 0.07, lengthS: 0.55, delayS: 0.26 },
];
const FAILED: readonly Tone[] = [
  { type: 'triangle', from: 392, to: 370, level: 0.16, lengthS: 0.24 },
  { type: 'triangle', from: 293.66, to: 246.94, level: 0.16, lengthS: 0.5, delayS: 0.2 },
];
const KNOCKED: readonly Tone[] = [
  { type: 'sine', from: 190, to: 84, level: 0.24, lengthS: 0.16 },
  { type: 'triangle', from: 520, to: 340, level: 0.06, lengthS: 0.09, delayS: 0.03 },
];
const HURRY: readonly Tone[] = [{ type: 'square', from: 1046.5, to: 1046.5, level: 0.035, lengthS: 0.06 }];

/**
 * Sounds of the delivery job, all of them made here. Every value and time that reaches an AudioParam passes through finite(). Without Web Audio,
 * or with a context of null, everything stays silent.
 */
export class DeliverySynth {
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
    const end = start + finite(q.lengthS, 0.1, 0.03, 4);
    const top = finite(q.level * volume, MIN_LEVEL, MIN_LEVEL, 0.8);
    const gain = context.createGain(), source = context.createOscillator();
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

  /** An order is in the bag. */
  accepted(): void { this.#play(DING_DONG); }
  /** Paid. Every delivery in a row sounds a little higher, up to the fourth. */
  settled(streak = 1): void { this.#play(SETTLED, 2 ** ((finite(streak, 1, 1, 4) - 1) / 12)); }
  failed(): void { this.#play(FAILED); }
  /** The bag took a knock. */
  knocked(): void { this.#play(KNOCKED); }
  /** One of the last ten seconds. */
  hurry(): void { this.#play(HURRY); }

  dispose(): void {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#own && this.#context) void Promise.resolve(this.#context.close()).catch(() => { /* already closed */ });
    this.#context = null;
  }
}
