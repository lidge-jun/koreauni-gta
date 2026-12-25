/**
 * Procedural Web Audio synthesizer for world_interactions:
 * - Vending machine metallic can drop + fizzy hiss
 * - Campus printer beep + paper feed sweep
 * - ATM keypad chirp + cash dispense clicks
 * - Library seat kiosk confirmation chime
 * - Monument discovery harmonic bell / completion fanfare
 * - Bus BIT terminal chirp, bicycle bell, camera shutter, snack sizzle, bench rest chime
 *
 * Every AudioParam write is strictly sanitized through finite/positive guards so
 * NaN / Infinity / non-positive exponential ramp errors can never occur.
 */

export const MIN_EXP_VALUE = 1e-4;

/** Guarantees a finite AudioParam number clamped to [min, max]. */
export function safeFinite(value: number, fallback: number, min = -1e6, max = 1e6): number {
  const base = Number.isFinite(value) ? value : fallback;
  const lo = Number.isFinite(min) ? min : -1e6;
  const hi = Number.isFinite(max) ? max : 1e6;
  return Math.max(lo, Math.min(hi, base));
}

/** Guarantees a strictly positive finite number suitable for exponentialRampToValueAtTime. */
export function safePositive(value: number, fallback: number, min = MIN_EXP_VALUE, max = 24000): number {
  const lo = Math.max(MIN_EXP_VALUE, Number.isFinite(min) ? min : MIN_EXP_VALUE);
  const fb = Number.isFinite(fallback) && fallback >= lo ? fallback : lo;
  return safeFinite(value, fb, lo, max);
}

/** Guarantees a non-negative finite AudioContext schedule time >= ctxTime. */
export function safeTime(ctxTime: number, offsetS = 0): number {
  const base = Number.isFinite(ctxTime) && ctxTime >= 0 ? ctxTime : 0;
  const off = Number.isFinite(offsetS) && offsetS > 0 ? offsetS : 0;
  return base + off;
}

function setParam(param: AudioParam, value: number, time: number, fallback: number, min = -1e6, max = 1e6): void {
  param.setValueAtTime(safeFinite(value, fallback, min, max), safeTime(time));
}

function expRamp(param: AudioParam, value: number, time: number, fallback: number, min = MIN_EXP_VALUE, max = 24000): void {
  param.exponentialRampToValueAtTime(safePositive(value, fallback, min, max), safeTime(time));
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

export class WorldInteractionSynth {
  private ctx: SynthAudioContext | null;
  private noiseBuf: AudioBuffer | null = null;
  private readonly ownCtx: boolean;

  constructor(injected?: SynthAudioContext | null) {
    this.ctx = injected ?? null;
    this.ownCtx = injected === undefined;
  }

  private ensure(): SynthAudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void Promise.resolve(this.ctx.resume()).catch(() => {});
      return this.ctx;
    }
    if (!this.ownCtx || typeof AudioContext === 'undefined') return null;
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      return this.ctx;
    } catch {
      return null;
    }
  }

  private noise(ctx: SynthAudioContext): AudioBuffer {
    if (this.noiseBuf && this.noiseBuf.sampleRate === ctx.sampleRate) return this.noiseBuf;
    const sr = Math.max(8000, Math.round(safePositive(ctx.sampleRate, 44100, 8000, 192000)));
    const len = Math.max(1024, Math.floor(sr * 0.45));
    const buf = ctx.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);
    let seed = 0x73b9d2a1;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      ch[i] = (seed / 0xffffffff) * 2 - 1;
    }
    this.noiseBuf = buf;
    return buf;
  }

  private tone(ctx: SynthAudioContext, type: OscillatorType, f0: number, f1: number, startS: number, durS: number, gain: number): void {
    const t0 = safeTime(ctx.currentTime, startS);
    const t1 = safeTime(t0, safePositive(durS, 0.1, 0.015, 2));
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    setParam(osc.frequency, safePositive(f0, 440, 40, 12000), t0, 440, 40, 12000);
    expRamp(osc.frequency, safePositive(f1, 440, 40, 12000), t1, 440, 40, 12000);
    setParam(g.gain, safePositive(gain, 0.16, 0.005, 0.7), t0, 0.16, MIN_EXP_VALUE, 1);
    expRamp(g.gain, MIN_EXP_VALUE, t1, MIN_EXP_VALUE, MIN_EXP_VALUE, 1);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(safeTime(t1, 0.01));
  }

  private burst(ctx: SynthAudioContext, filterType: BiquadFilterType, cutoff: number, startS: number, durS: number, gain: number): void {
    const t0 = safeTime(ctx.currentTime, startS);
    const t1 = safeTime(t0, safePositive(durS, 0.12, 0.015, 1.5));
    const src = ctx.createBufferSource();
    src.buffer = this.noise(ctx);
    const flt = ctx.createBiquadFilter();
    flt.type = filterType;
    setParam(flt.frequency, safePositive(cutoff, 1400, 120, 12000), t0, 1400, 120, 12000);
    const g = ctx.createGain();
    setParam(g.gain, safePositive(gain, 0.12, 0.005, 0.6), t0, 0.12, MIN_EXP_VALUE, 1);
    expRamp(g.gain, MIN_EXP_VALUE, t1, MIN_EXP_VALUE, MIN_EXP_VALUE, 1);
    src.connect(flt);
    flt.connect(g);
    g.connect(ctx.destination);
    src.start(t0);
    src.stop(safeTime(t1, 0.015));
  }

  /** Vending machine can drop: mechanical clunk, second bounce, and cold can tab fizz. */
  canDrop(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.tone(ctx, 'triangle', 310, 115, 0.004, 0.11, 0.28);
    this.tone(ctx, 'sine', 520, 220, 0.11, 0.08, 0.2);
    this.tone(ctx, 'triangle', 420, 180, 0.18, 0.06, 0.14);
    this.burst(ctx, 'highpass', 3200, 0.25, 0.16, 0.11);
  }

  /** Campus printer / copier confirmation beep + soft paper feed whir. */
  printer(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.tone(ctx, 'sine', 920, 920, 0.004, 0.07, 0.16);
    this.burst(ctx, 'bandpass', 1200, 0.08, 0.22, 0.1);
    this.tone(ctx, 'sine', 1180, 1180, 0.3, 0.08, 0.15);
  }

  /** Campus ATM keypad chime; adds crisp bill-dispense clicks when withdrawing allowance. */
  atm(dispense: boolean): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.tone(ctx, 'sine', 784, 784, 0.004, 0.07, 0.16);
    this.tone(ctx, 'sine', 1046.5, 1046.5, 0.085, 0.1, 0.18);
    if (dispense) {
      this.burst(ctx, 'bandpass', 2200, 0.2, 0.05, 0.12);
      this.burst(ctx, 'bandpass', 2400, 0.27, 0.05, 0.12);
      this.tone(ctx, 'triangle', 1318.5, 1318.5, 0.34, 0.14, 0.18);
    }
  }

  /** Library seat reservation kiosk soft barcode chime. */
  libraryBeep(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.tone(ctx, 'sine', 659.25, 659.25, 0.004, 0.09, 0.15);
    this.tone(ctx, 'sine', 987.77, 987.77, 0.095, 0.14, 0.18);
  }

  /** Warm monument discovery chime; plays a full 3-note chord when all monuments are found. */
  monumentChime(completedAll = false): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.tone(ctx, 'triangle', 523.25, 523.25, 0.004, 0.18, 0.2);
    this.tone(ctx, 'triangle', 659.25, 659.25, 0.1, 0.2, 0.2);
    if (completedAll) {
      this.tone(ctx, 'triangle', 783.99, 783.99, 0.2, 0.24, 0.22);
      this.tone(ctx, 'sine', 1046.5, 1046.5, 0.31, 0.34, 0.24);
    }
  }

  /** Bus stop BIT information terminal confirmation chirp. */
  busBitBeep(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.tone(ctx, 'sine', 880, 1100, 0.004, 0.09, 0.15);
  }

  /** Bright bicycle bell ring on Ddareungi rent / return. */
  bikeBell(rented: boolean): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const base = rented ? 1568 : 1318.5;
    this.tone(ctx, 'sine', base, base * 0.99, 0.004, 0.16, 0.2);
    this.tone(ctx, 'sine', base * 1.25, base * 1.24, 0.07, 0.18, 0.18);
  }

  /** Mechanical shutter click for 4-cut photo booth. */
  cameraShutter(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.burst(ctx, 'highpass', 2600, 0.004, 0.045, 0.18);
    this.tone(ctx, 'triangle', 1400, 620, 0.045, 0.04, 0.14);
    this.burst(ctx, 'highpass', 2900, 0.11, 0.04, 0.14);
  }

  /** Cozy griddle sizzle + bell for street bungeoppang / hotteok stall. */
  snackSizzle(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.burst(ctx, 'highpass', 2400, 0.004, 0.18, 0.12);
    this.tone(ctx, 'sine', 784, 987.77, 0.14, 0.16, 0.17);
  }

  /** Gentle wooden bench settle chime. */
  sitChime(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.tone(ctx, 'sine', 392, 493.88, 0.004, 0.16, 0.13);
  }

  dispose(): void {
    if (this.ownCtx && this.ctx) {
      void Promise.resolve(this.ctx.close()).catch(() => {});
    }
    this.ctx = null;
    this.noiseBuf = null;
  }
}
