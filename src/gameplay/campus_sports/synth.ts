/** Lowest value that an exponential ramp may touch. */
export const MIN_LEVEL = 1e-4;

/** A finite number between min and max. Anything else becomes the fallback. */
export function finite(value: number, fallback: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : fallback));
}

export interface SynthAudioContext {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: AudioContextState;
  readonly destination: AudioDestinationNode;
  resume(): Promise<void>;
  close(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
  createBiquadFilter(): BiquadFilterNode;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
  createBufferSource(): AudioBufferSourceNode;
}

export interface SynthOptions {
  /** Injected for tests. null keeps the synth silent. */ readonly context?: SynthAudioContext | null;
  /** 0..1 volume from the player's settings, read for every sound. */ readonly volume?: () => number;
}

interface Tone {
  readonly type: OscillatorType;
  readonly from: number;
  readonly to: number;
  readonly level: number;
  readonly lengthS: number;
  readonly delayS?: number;
}

/** Sounds of the sports challenges. Every AudioParam value and time passes through finite(). */
export class SportsSynth {
  private context: SynthAudioContext | null;
  private readonly own: boolean;
  private readonly volume: () => number;
  private noise: AudioBuffer | null = null;
  private closed = false;

  constructor(options: SynthOptions = {}) {
    this.context = options.context ?? null;
    this.own = options.context === undefined;
    this.volume = options.volume ?? ((): number => 1);
  }

  private open(): SynthAudioContext | null {
    if (this.closed) return null;
    if (this.context === null) {
      if (!this.own || typeof AudioContext === 'undefined') return null;
      try { this.context = new AudioContext({ latencyHint: 'interactive' }); } catch { return null; }
    }
    if (this.context.state === 'suspended') void Promise.resolve(this.context.resume()).catch(() => { /* the browser waits for a key or a click */ });
    return this.context;
  }

  private at(context: SynthAudioContext, delayS: number): number {
    return finite(context.currentTime, 0, 0, 1e9) + 0.004 + finite(delayS, 0, 0, 5);
  }

  /** A gain that rises quickly and dies away, already connected to the output. */
  private envelope(context: SynthAudioContext, level: number, t0: number, lengthS: number, attackS = 0.006): { gain: GainNode; end: number } {
    const gain = context.createGain();
    const end = t0 + finite(lengthS, 0.1, 0.03, 4);
    const top = finite(level * finite(this.volume(), 0, 0, 1), MIN_LEVEL, MIN_LEVEL, 0.8);
    gain.gain.setValueAtTime(MIN_LEVEL, t0);
    gain.gain.linearRampToValueAtTime(top, t0 + Math.min(attackS, (end - t0) / 2));
    gain.gain.exponentialRampToValueAtTime(MIN_LEVEL, end);
    gain.connect(context.destination);
    return { gain, end };
  }

  private tone(tone: Tone): void {
    const context = this.open();
    if (!context) return;
    const t0 = this.at(context, tone.delayS ?? 0);
    const { gain, end } = this.envelope(context, tone.level, t0, tone.lengthS);
    const source = context.createOscillator();
    source.type = tone.type;
    source.frequency.setValueAtTime(finite(tone.from, 440, 30, 8000), t0);
    source.frequency.exponentialRampToValueAtTime(finite(tone.to, 440, 30, 8000), end);
    source.connect(gain);
    source.start(t0);
    source.stop(end + 0.02);
  }

  private hiss(level: number, from: number, to: number, q: number, lengthS: number, delayS = 0, attackS = 0.02): void {
    const context = this.open();
    if (!context) return;
    if (this.noise === null) {
      const rate = finite(context.sampleRate, 44100, 8000, 192000);
      const length = Math.floor(rate * 0.8);
      this.noise = context.createBuffer(1, length, rate);
      const data = this.noise.getChannelData(0);
      let seed = 0x2f6e2b1;
      for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = (seed / 0xffffffff) * 2 - 1;
      }
    }
    const t0 = this.at(context, delayS);
    const { gain, end } = this.envelope(context, level, t0, lengthS, attackS);
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    source.buffer = this.noise;
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(finite(from, 1000, 60, 12000), t0);
    filter.frequency.exponentialRampToValueAtTime(finite(to, 1000, 60, 12000), end);
    filter.Q.setValueAtTime(finite(q, 1, 0.1, 20), t0);
    source.connect(filter);
    filter.connect(gain);
    source.start(t0);
    source.stop(end + 0.02);
  }

  /** The ball leaves the hand. */
  release(): void { this.hiss(0.09, 500, 1300, 0.9, 0.16); }
  /** Only the net: a falling rush and the cords that snap back. */
  swish(): void {
    this.hiss(0.34, 5200, 1500, 0.8, 0.3);
    this.hiss(0.16, 2600, 900, 1.6, 0.2, 0.12);
  }
  /** The iron rings and the ball bounces off. */
  rim(): void {
    this.tone({ type: 'triangle', from: 466, to: 452, level: 0.24, lengthS: 0.42 });
    this.tone({ type: 'sine', from: 1127, to: 1098, level: 0.12, lengthS: 0.3 });
    this.tone({ type: 'sine', from: 170, to: 92, level: 0.26, lengthS: 0.14 });
    this.tone({ type: 'sine', from: 150, to: 84, level: 0.16, lengthS: 0.13, delayS: 0.3 });
  }
  whistle(): void {
    this.tone({ type: 'square', from: 2350, to: 2420, level: 0.05, lengthS: 0.28 });
    this.tone({ type: 'sine', from: 2790, to: 2860, level: 0.09, lengthS: 0.28 });
  }
  /** The n-th ring of the lap sounds higher than the one before. */
  ring(n: number): void {
    const base = 523.25 * 2 ** (finite(n, 1, 0, 12) / 6);
    this.tone({ type: 'triangle', from: base, to: base, level: 0.2, lengthS: 0.22 });
    this.tone({ type: 'sine', from: base * 1.5, to: base * 1.5, level: 0.12, lengthS: 0.3, delayS: 0.06 });
  }
  step(left: boolean, n: number): void {
    const lift = finite(n, 0, 0, 100) * 0.6;
    this.tone({ type: 'sine', from: (left ? 172 : 206) + lift, to: 88, level: 0.2, lengthS: 0.08 });
  }
  slip(): void { this.tone({ type: 'sawtooth', from: 150, to: 74, level: 0.1, lengthS: 0.16 }); }
  cleared(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { this.tone({ type: 'triangle', from: f, to: f, level: 0.17, lengthS: 0.3, delayS: i * 0.09 }); });
  }
  failed(): void {
    this.tone({ type: 'triangle', from: 330, to: 311, level: 0.15, lengthS: 0.2 });
    this.tone({ type: 'triangle', from: 247, to: 220, level: 0.15, lengthS: 0.34, delayS: 0.16 });
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.own && this.context) void Promise.resolve(this.context.close()).catch(() => { /* already closed */ });
    this.context = null;
    this.noise = null;
  }
}
