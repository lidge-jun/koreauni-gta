/**
 * Procedural Web Audio synthesizer for KU signature activities:
 * rhythm metronome clicks, Korean cheer bass drum (북소리), combo chimes, crowd cheer burst,
 * bungeoppang sizzle/bell, coffee sip, and shuttle/delivery chimes.
 *
 * Every AudioParam write passes through strict finite/positive sanitizers so NaN / Infinity /
 * non-positive exponential ramp values can never occur.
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

/** Safe wrapper for AudioParam scheduling. */
function setParam(param: AudioParam, value: number, time: number, fallback: number, min = -1e6, max = 1e6): void {
  param.setValueAtTime(safeFinite(value, fallback, min, max), safeTime(time));
}

function expRamp(param: AudioParam, value: number, time: number, fallback: number, min = MIN_EXP_VALUE, max = 24000): void {
  param.exponentialRampToValueAtTime(safePositive(value, fallback, min, max), safeTime(time));
}

function linRamp(param: AudioParam, value: number, time: number, fallback: number, min = -1e6, max = 1e6): void {
  param.linearRampToValueAtTime(safeFinite(value, fallback, min, max), safeTime(time));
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

export class KuSynth {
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
    const len = Math.max(1024, Math.floor(sr * 0.6));
    const buf = ctx.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);
    let seed = 0x51a3c9e1;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      ch[i] = (seed / 0xffffffff) * 2 - 1;
    }
    this.noiseBuf = buf;
    return buf;
  }

  /** Crisp metronome click for rhythm timing. */
  beatClick(accent = false, gain = 0.24): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = safeTime(ctx.currentTime, 0.002);
    const t1 = safeTime(t0, 0.055);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    setParam(osc.frequency, accent ? 1180 : 840, t0, 880, 80, 8000);
    expRamp(osc.frequency, accent ? 540 : 420, t1, 440, 80, 8000);
    setParam(g.gain, safePositive(gain, 0.2, 0.01, 0.8), t0, 0.2, MIN_EXP_VALUE, 1);
    expRamp(g.gain, MIN_EXP_VALUE, t1, MIN_EXP_VALUE, MIN_EXP_VALUE, 1);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(safeTime(t1, 0.01));
  }

  /** Korean cheer bass drum (북소리): low sine pitch drop + low-passed punch. */
  drum(heavy = true, gain = 0.42): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = safeTime(ctx.currentTime, 0.002);
    const dur = heavy ? 0.24 : 0.16;
    const t1 = safeTime(t0, dur);
    const vol = safePositive(gain, 0.38, 0.01, 0.9);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    setParam(osc.frequency, heavy ? 148 : 182, t0, 150, 40, 2000);
    expRamp(osc.frequency, heavy ? 46 : 64, t1, 52, 30, 1000);
    setParam(g.gain, vol, t0, 0.35, MIN_EXP_VALUE, 1);
    expRamp(g.gain, MIN_EXP_VALUE, t1, MIN_EXP_VALUE, MIN_EXP_VALUE, 1);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(safeTime(t1, 0.015));

    // Skin attack burst
    const src = ctx.createBufferSource();
    src.buffer = this.noise(ctx);
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    setParam(flt.frequency, heavy ? 520 : 780, t0, 600, 100, 6000);
    const ng = ctx.createGain();
    setParam(ng.gain, vol * 0.45, t0, 0.15, MIN_EXP_VALUE, 0.8);
    expRamp(ng.gain, MIN_EXP_VALUE, safeTime(t0, 0.07), MIN_EXP_VALUE, MIN_EXP_VALUE, 0.8);
    src.connect(flt);
    flt.connect(ng);
    ng.connect(ctx.destination);
    src.start(t0);
    src.stop(safeTime(t0, 0.085));
  }

  /** Combo-scaled bright hit feedback. */
  hit(combo: number, perfect: boolean): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = safeTime(ctx.currentTime, 0.002);
    const t1 = safeTime(t0, perfect ? 0.16 : 0.11);
    const step = safeFinite(combo, 0, 0, 16);
    const baseHz = (perfect ? 523.25 : 440) * Math.pow(1.045, Math.min(12, step));
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = perfect ? 'triangle' : 'sine';
    setParam(osc.frequency, baseHz, t0, 523.25, 110, 4000);
    expRamp(osc.frequency, baseHz * (perfect ? 1.25 : 1.08), t1, 659.25, 110, 5000);
    setParam(g.gain, perfect ? 0.28 : 0.2, t0, 0.22, MIN_EXP_VALUE, 0.8);
    expRamp(g.gain, MIN_EXP_VALUE, t1, MIN_EXP_VALUE, MIN_EXP_VALUE, 0.8);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(safeTime(t1, 0.01));
  }

  /** Dull offbeat / mistake thud. */
  miss(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = safeTime(ctx.currentTime, 0.002);
    const t1 = safeTime(t0, 0.14);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    setParam(osc.frequency, 155, t0, 155, 60, 1000);
    expRamp(osc.frequency, 92, t1, 92, 50, 1000);
    setParam(g.gain, 0.18, t0, 0.18, MIN_EXP_VALUE, 0.6);
    expRamp(g.gain, MIN_EXP_VALUE, t1, MIN_EXP_VALUE, MIN_EXP_VALUE, 0.6);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(safeTime(t1, 0.01));
  }

  /** Filtered noise swell for crowd roar on high combos or climax beats. */
  crowdCheer(intensity = 0.7): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = safeTime(ctx.currentTime, 0.004);
    const peakT = safeTime(t0, 0.12);
    const endT = safeTime(t0, 0.48);
    const level = safePositive(intensity * 0.22, 0.14, 0.02, 0.45);
    const src = ctx.createBufferSource();
    src.buffer = this.noise(ctx);
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    setParam(flt.frequency, 950, t0, 950, 200, 4000);
    linRamp(flt.frequency, 1450, peakT, 1450, 200, 4000);
    setParam(flt.Q, 1.4, t0, 1.4, 0.3, 8);
    const g = ctx.createGain();
    setParam(g.gain, MIN_EXP_VALUE, t0, MIN_EXP_VALUE, MIN_EXP_VALUE, 0.6);
    linRamp(g.gain, level, peakT, level, MIN_EXP_VALUE, 0.6);
    expRamp(g.gain, MIN_EXP_VALUE, endT, MIN_EXP_VALUE, MIN_EXP_VALUE, 0.6);
    src.connect(flt);
    flt.connect(g);
    g.connect(ctx.destination);
    src.start(t0);
    src.stop(safeTime(endT, 0.02));
  }

  /** Grill flip / warm serving chime for bungeoppang stall. */
  sizzle(served = false): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = safeTime(ctx.currentTime, 0.002);
    const endT = safeTime(t0, served ? 0.22 : 0.14);
    const src = ctx.createBufferSource();
    src.buffer = this.noise(ctx);
    const flt = ctx.createBiquadFilter();
    flt.type = 'highpass';
    setParam(flt.frequency, 2400, t0, 2400, 500, 9000);
    const g = ctx.createGain();
    setParam(g.gain, 0.12, t0, 0.12, MIN_EXP_VALUE, 0.5);
    expRamp(g.gain, MIN_EXP_VALUE, endT, MIN_EXP_VALUE, MIN_EXP_VALUE, 0.5);
    src.connect(flt);
    flt.connect(g);
    g.connect(ctx.destination);
    src.start(t0);
    src.stop(safeTime(endT, 0.015));
    if (served) this.bell(784);
  }

  /** Bright two-tone bell for stops, deliveries, and servings. */
  bell(hz = 659.25): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const f0 = safePositive(hz, 659.25, 160, 4000);
    const t0 = safeTime(ctx.currentTime, 0.002);
    const t1 = safeTime(t0, 0.22);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    setParam(osc.frequency, f0, t0, 659.25, 160, 4000);
    setParam(osc.frequency, f0 * 1.25, safeTime(t0, 0.08), 824, 160, 5000);
    setParam(g.gain, 0.22, t0, 0.22, MIN_EXP_VALUE, 0.7);
    expRamp(g.gain, MIN_EXP_VALUE, t1, MIN_EXP_VALUE, MIN_EXP_VALUE, 0.7);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(safeTime(t1, 0.015));
  }

  dispose(): void {
    if (this.ownCtx && this.ctx) {
      void Promise.resolve(this.ctx.close()).catch(() => {});
    }
    this.ctx = null;
    this.noiseBuf = null;
  }
}
