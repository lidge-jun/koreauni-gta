import type {
  BarkAudioContextLike,
  BarkAudioNodeLike,
  BarkBufferLike,
} from './types.ts';

export const MIN_EXP_VALUE = 1e-4;

export function safeFinite(value: number, fallback: number, min = -Infinity, max = Infinity): number {
  if (!Number.isFinite(value)) return fallback;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function safePositive(value: number, fallback: number, min = MIN_EXP_VALUE, max = 20000): number {
  const lo = Math.max(MIN_EXP_VALUE, min);
  const v = safeFinite(value, fallback, lo, max);
  return v > 0 ? v : Math.max(lo, fallback);
}

export function safeTime(now: number, offsetS = 0): number {
  const base = Number.isFinite(now) && now >= 0 ? now : 0;
  const off = Number.isFinite(offsetS) && offsetS >= 0 ? offsetS : 0;
  return base + off;
}

/**
 * Pure Web Audio synthesized neighborhood dog bark ("멍멍!").
 * Zero external audio assets; every AudioParam call is strictly finite and > 0 for exponential ramps.
 */
export class DogBarkSynth {
  private ctx: BarkAudioContextLike | null;
  private readonly ownCtx: boolean;
  private readonly activeNodes = new Set<BarkAudioNodeLike>();
  private readonly activeSources = new Set<{ stop(when?: number): void; disconnect?(): void }>();
  private noiseBuffer: BarkBufferLike | null = null;
  private barkCount = 0;
  private disposed = false;

  constructor(injected?: BarkAudioContextLike | null) {
    this.ctx = injected ?? null;
    this.ownCtx = injected === undefined;
  }

  get totalBarks(): number {
    return this.barkCount;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  private ensureContext(): BarkAudioContextLike | null {
    if (this.disposed) return null;
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        void Promise.resolve(this.ctx.resume()).catch(() => {});
      }
      return this.ctx;
    }
    if (!this.ownCtx || typeof AudioContext === 'undefined') return null;
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' }) as unknown as BarkAudioContextLike;
      return this.ctx;
    } catch {
      return null;
    }
  }

  private ensureNoise(ctx: BarkAudioContextLike): BarkBufferLike {
    if (this.noiseBuffer) return this.noiseBuffer;
    const sr = Math.round(safeFinite(ctx.sampleRate, 44100, 8000, 96000));
    const len = Math.max(512, Math.floor(sr * 0.16));
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    // Deterministic LCG noise (never calls Math.random)
    let state = 0x517cc1b7;
    for (let i = 0; i < len; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      data[i] = (state / 4294967296) * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private trackSource(
    src: { stop(when?: number): void; disconnect?(): void; onended: (() => void) | null },
    nodes: BarkAudioNodeLike[],
  ): void {
    this.activeSources.add(src);
    for (const n of nodes) this.activeNodes.add(n);
    src.onended = () => {
      this.activeSources.delete(src);
      try { src.disconnect?.(); } catch { /* already disconnected */ }
      for (const n of nodes) {
        this.activeNodes.delete(n);
        try { n.disconnect?.(); } catch { /* already disconnected */ }
      }
    };
  }

  /**
   * Plays a warm double-bark ("멍! 멍!") with canine formant filter sweep and breathy onset.
   * Returns true if synthesized on an available AudioContext.
   */
  playBark(pitchScale = 1.0, gainScale = 1.0): boolean {
    if (this.disposed) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    const pitch = safePositive(pitchScale, 1.0, 0.55, 1.8);
    const vol = safePositive(0.24 * safeFinite(gainScale, 1.0, 0.1, 1.5), 0.24, 0.01, 0.5);
    const now = safeTime(ctx.currentTime, 0.005);
    const noiseBuf = this.ensureNoise(ctx);

    // Two playful syllables ("멍! 멍!"): second syllable slightly higher & shorter
    const syllables: readonly { offsetS: number; durS: number; pitchMul: number; volMul: number }[] = [
      { offsetS: 0.0, durS: 0.135, pitchMul: 1.0, volMul: 1.0 },
      { offsetS: 0.185, durS: 0.12, pitchMul: 1.12, volMul: 0.88 },
    ];

    for (const syl of syllables) {
      const t0 = safeTime(now, syl.offsetS);
      const tPeak = safeTime(t0, 0.026);
      const tEnd = safeTime(t0, syl.durS);
      const p = pitch * syl.pitchMul;

      // 1) Vocal cord sawtooth through canine formant bandpass
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(safePositive(290 * p, 290, 90, 1800), t0);
      osc.frequency.exponentialRampToValueAtTime(safePositive(440 * p, 440, 120, 2400), tPeak);
      osc.frequency.exponentialRampToValueAtTime(safePositive(175 * p, 175, 70, 1200), tEnd);

      const formant = ctx.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.setValueAtTime(safePositive(660 * p, 660, 200, 4000), t0);
      formant.frequency.exponentialRampToValueAtTime(safePositive(980 * p, 980, 300, 5000), tPeak);
      formant.frequency.exponentialRampToValueAtTime(safePositive(480 * p, 480, 180, 3000), tEnd);
      formant.Q.setValueAtTime(safePositive(2.4, 2.4, 0.5, 10), t0);

      const env = ctx.createGain();
      const peakGain = safePositive(vol * syl.volMul, 0.2, 0.005, 0.5);
      env.gain.setValueAtTime(MIN_EXP_VALUE, t0);
      env.gain.exponentialRampToValueAtTime(peakGain, tPeak);
      env.gain.exponentialRampToValueAtTime(MIN_EXP_VALUE, tEnd);

      osc.connect(formant);
      formant.connect(env);
      env.connect(ctx.destination);
      this.trackSource(osc, [formant, env]);
      osc.start(t0);
      osc.stop(safeTime(tEnd, 0.015));

      // 2) Short breathy onset puff
      const puff = ctx.createBufferSource();
      puff.buffer = noiseBuf;
      const puffFilter = ctx.createBiquadFilter();
      puffFilter.type = 'bandpass';
      puffFilter.frequency.setValueAtTime(safePositive(1350 * p, 1350, 400, 6000), t0);
      puffFilter.Q.setValueAtTime(safePositive(1.4, 1.4, 0.4, 8), t0);

      const puffEnv = ctx.createGain();
      const puffEnd = safeTime(t0, 0.055);
      puffEnv.gain.setValueAtTime(MIN_EXP_VALUE, t0);
      puffEnv.gain.exponentialRampToValueAtTime(safePositive(peakGain * 0.35, 0.05, 0.002, 0.25), safeTime(t0, 0.012));
      puffEnv.gain.exponentialRampToValueAtTime(MIN_EXP_VALUE, puffEnd);

      puff.connect(puffFilter);
      puffFilter.connect(puffEnv);
      puffEnv.connect(ctx.destination);
      this.trackSource(puff, [puffFilter, puffEnv]);
      puff.start(t0, 0, 0.07);
      puff.stop(safeTime(puffEnd, 0.01));
    }

    this.barkCount++;
    return true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.activeSources) {
      try { s.stop(); } catch { /* already stopped */ }
      try { s.disconnect?.(); } catch { /* already disconnected */ }
    }
    this.activeSources.clear();
    for (const n of this.activeNodes) {
      try { n.disconnect?.(); } catch { /* already disconnected */ }
    }
    this.activeNodes.clear();
    this.noiseBuffer = null;
    if (this.ownCtx && this.ctx && typeof this.ctx.close === 'function') {
      void Promise.resolve(this.ctx.close()).catch(() => {});
    }
    this.ctx = null;
  }
}
