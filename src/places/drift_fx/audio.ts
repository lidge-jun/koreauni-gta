/** Sound of skidding tyres, made of noise and two oscillators. No recordings. Every number passes the guards of safe_param.ts. */
import { cancelScheduledValues, safeFreq, safeGain, safeQ, safeTime, setTargetAtTime, setValueAtTime } from '../../audio/polish/safe_param.ts';
import type { SafeAudioParamLike } from '../../audio/polish/safe_param.ts';
import { clamp01, createNoise, finite, lerp } from './config.ts';

export interface AudioNodeLike { connect(to: AudioNodeLike): unknown; disconnect(): void }
export interface GainLike extends AudioNodeLike { readonly gain: SafeAudioParamLike }
export interface FilterLike extends AudioNodeLike { type: BiquadFilterType; readonly frequency: SafeAudioParamLike; readonly Q: SafeAudioParamLike }
export interface OscillatorLike extends AudioNodeLike { type: OscillatorType; readonly frequency: SafeAudioParamLike; start(when?: number): void; stop(when?: number): void }
export interface BufferLike { getChannelData(channel: number): Float32Array }
export interface SourceLike extends AudioNodeLike { buffer: BufferLike | null; loop: boolean; start(when?: number): void; stop(when?: number): void }
/** The part of AudioContext that the skid uses. */
export interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state?: string;
  readonly destination: AudioNodeLike;
  createGain(): GainLike;
  createBiquadFilter(): FilterLike;
  createOscillator(): OscillatorLike;
  createBuffer(channels: number, length: number, sampleRate: number): BufferLike;
  createBufferSource(): SourceLike;
  resume?(): Promise<void>;
  suspend?(): Promise<void>;
  close?(): Promise<void>;
}

/** Loudest level that leaves the module, with both volume settings at 1. */
export const LOUDEST = 0.42;
/** Seconds to rise, to fall when the tyres grip again, and to follow the skid. */
const RISE_S = 0.035, FALL_S = 0.09, FOLLOW_S = 0.05;

export interface SkidTone { /** Hz */ hiss: number; hissQ: number; hissGain: number; /** Hz */ squeal: number; squealGain: number }
/** power, wet: 0..1. speed: m/s. wobble: -1..1. A dry road squeals, a wet one only hisses, higher and wider. */
export function skidTone(power: number, speed: number, wet: number, wobble: number): SkidTone {
  const p = clamp01(finite(power, 0)), v = Math.min(40, Math.max(0, finite(speed, 0))), w = clamp01(finite(wet, 0)), k = Math.min(1, Math.max(-1, finite(wobble, 0)));
  return {
    hiss: safeFreq(lerp(880 + 620 * p + v * 14, 3300 + 700 * p + v * 45, w), 1200),
    hissQ: safeQ(lerp(1.25, 0.55, w)),
    hissGain: safeGain(lerp(0.75, 0.5, w)),
    squeal: safeFreq((690 + 230 * p + v * 7) * (1 + 0.035 * k), 800),
    squealGain: safeGain(0.34 * p * (1 - w) ** 2),
  };
}

export class SkidVoice {
  /** The level it is going to, 0..LOUDEST. */ level = 0;
  private readonly ctx: AudioContextLike;
  private readonly out: GainLike;
  private readonly band: FilterLike;
  private readonly hiss: GainLike;
  private readonly ring: FilterLike;
  private readonly squeal: GainLike;
  private readonly tones: readonly OscillatorLike[];
  private readonly noise: SourceLike;
  private readonly nodes: readonly AudioNodeLike[];
  private clock = 0;
  /** The last skid may still be dying away. */ private fading = false;
  private disposed = false;

  constructor(ctx: AudioContextLike) {
    this.ctx = ctx;
    const t = safeTime(ctx.currentTime), rate = finite(ctx.sampleRate, 48000), first = skidTone(0, 0, 0, 0);
    this.out = ctx.createGain(); this.band = ctx.createBiquadFilter(); this.hiss = ctx.createGain(); this.ring = ctx.createBiquadFilter(); this.squeal = ctx.createGain();
    setValueAtTime(this.out.gain, 0, t);
    this.band.type = this.ring.type = 'bandpass';
    setValueAtTime(this.band.frequency, first.hiss, t, 1200, 20, 22000);
    setValueAtTime(this.band.Q, first.hissQ, t, 1, 0.001, 30);
    setValueAtTime(this.hiss.gain, first.hissGain, t, 0, 0, 1);
    setValueAtTime(this.ring.frequency, first.squeal * 1.5, t, 1200, 20, 22000);
    setValueAtTime(this.ring.Q, 3.2, t, 1, 0.001, 30);
    setValueAtTime(this.squeal.gain, 0, t);

    const length = Math.max(1, Math.round(rate * 1.7)), buffer = ctx.createBuffer(1, length, rate), data = buffer.getChannelData(0), r = createNoise(20261225);
    for (let i = 0; i < data.length; i++) data[i] = r() * 2 - 1;
    this.noise = ctx.createBufferSource();
    this.noise.buffer = buffer;
    this.noise.loop = true;
    this.noise.connect(this.band); this.band.connect(this.hiss); this.hiss.connect(this.out);
    // Two tones that rub against each other give the roughness of rubber.
    this.tones = (['sawtooth', 'triangle'] as const).map((type, i) => {
      const o = ctx.createOscillator();
      o.type = type;
      setValueAtTime(o.frequency, first.squeal * (i ? 1.31 : 1), t, 800, 20, 22000);
      o.connect(this.ring);
      return o;
    });
    this.ring.connect(this.squeal); this.squeal.connect(this.out); this.out.connect(ctx.destination);
    this.nodes = [this.noise, ...this.tones, this.band, this.hiss, this.ring, this.squeal, this.out];
    this.noise.start(t);
    for (const o of this.tones) o.start(t);
  }

  /** volume: master times effects, 0..1. */
  play(power: number, speed: number, wet: number, volume: number, dt: number): void {
    if (this.disposed) return;
    const t = safeTime(this.ctx.currentTime), p = clamp01(finite(power, 0)), level = safeGain(LOUDEST * p ** 0.8 * clamp01(finite(volume, 0)), 0, LOUDEST);
    if (level <= 0) { this.release(); return; }
    this.clock = (this.clock + Math.min(0.25, Math.max(0, finite(dt, 0)))) % 1000;
    const c = this.clock, tone = skidTone(p, speed, wet, 0.6 * Math.sin(c * 43) + 0.4 * Math.sin(c * 71.3));
    setTargetAtTime(this.band.frequency, tone.hiss, t, FOLLOW_S, 1200, 20, 22000);
    setTargetAtTime(this.band.Q, tone.hissQ, t, FOLLOW_S, 1, 0.001, 30);
    setTargetAtTime(this.hiss.gain, tone.hissGain, t, FOLLOW_S, 0, 0, 1);
    setTargetAtTime(this.ring.frequency, tone.squeal * 1.5, t, FOLLOW_S, 1200, 20, 22000);
    setTargetAtTime(this.squeal.gain, tone.squealGain, t, FOLLOW_S, 0, 0, 1);
    this.tones.forEach((o, i) => setTargetAtTime(o.frequency, tone.squeal * (i ? 1.31 : 1), t, 0.012, 800, 20, 22000));
    setTargetAtTime(this.out.gain, level, t, level > this.level ? RISE_S : FALL_S, 0, 0, LOUDEST);
    this.level = level;
  }

  /** The tyres grip again. */
  release(): void {
    if (this.disposed || this.level === 0) return;
    this.level = 0;
    setTargetAtTime(this.out.gain, 0, safeTime(this.ctx.currentTime), FALL_S, 0, 0, LOUDEST);
    this.fading = true;
  }

  /** Silence at once: a menu, on foot, a hidden window. */
  mute(): void {
    if (this.disposed || (this.level === 0 && !this.fading)) return;
    this.level = 0;
    this.fading = false;
    const t = safeTime(this.ctx.currentTime);
    cancelScheduledValues(this.out.gain, t);
    setValueAtTime(this.out.gain, 0, t);
  }

  dispose(): void {
    if (this.disposed) return;
    this.mute();
    this.disposed = true;
    const t = safeTime(this.ctx.currentTime);
    this.noise.stop(t);
    for (const o of this.tones) o.stop(t);
    for (const n of this.nodes) n.disconnect();
  }
}

export type SkidAudioState = 'waiting' | 'headless' | 'failed' | 'on' | 'disposed';
export interface SkidAudioOptions { /** Another AudioContext, for tests. Null where there is no sound. */ readonly createContext?: () => AudioContextLike | null }

function browserContext(): AudioContextLike | null {
  const Ctor = (globalThis as { AudioContext?: new (o?: AudioContextOptions) => AudioContext }).AudioContext;
  return typeof Ctor === 'function' ? new Ctor({ latencyHint: 'interactive' }) as unknown as AudioContextLike : null;
}
const quietly = (p: Promise<void> | undefined): void => { p?.catch(() => { /* the browser still waits for a click or a key, which calls wake() again */ }); };

/** Owns the audio context. It is made with the first skid, or with the first key or click behind the wheel, so walking costs nothing. */
export class SkidAudio {
  state: SkidAudioState = 'waiting';
  private ctx: AudioContextLike | null = null;
  private voice: SkidVoice | null = null;
  private readonly options: SkidAudioOptions;
  private readonly off: (() => void)[] = [];

  constructor(options: SkidAudioOptions, behindTheWheel: () => boolean) {
    this.options = options;
    if (typeof globalThis.addEventListener === 'function') {
      const wake = (): void => { if (this.ctx || behindTheWheel()) this.wake(); };
      for (const e of ['pointerdown', 'keydown'] as const) {
        globalThis.addEventListener(e, wake, true);
        this.off.push(() => { globalThis.removeEventListener(e, wake, true); });
      }
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      // A hidden window gets no more frames, so nobody would end a sound that is playing.
      const seen = (): void => { if (document.hidden) { this.mute(); quietly(this.ctx?.suspend?.()); } else quietly(this.ctx?.resume?.()); };
      document.addEventListener('visibilitychange', seen);
      this.off.push(() => { document.removeEventListener('visibilitychange', seen); });
    }
  }

  get level(): number { return this.voice?.level ?? 0; }

  /** Makes the context once, and starts it again when the browser has stopped it. */
  wake(): void {
    if (this.state === 'waiting') {
      try {
        this.ctx = (this.options.createContext ?? browserContext)();
        this.voice = this.ctx ? new SkidVoice(this.ctx) : null;
        this.state = this.voice ? 'on' : 'headless';
      } catch (e) {
        this.state = 'failed';
        this.voice = null;
        quietly(this.ctx?.close?.());
        this.ctx = null;
        console.warn('drift_fx: no tyre sound', e);
      }
    }
    if (this.ctx?.state === 'suspended' && !(typeof document !== 'undefined' && document.hidden)) quietly(this.ctx.resume?.());
  }

  play(power: number, speed: number, wet: number, volume: number, dt: number): void {
    if (this.state === 'waiting') this.wake();
    this.voice?.play(power, speed, wet, volume, dt);
  }
  release(): void { this.voice?.release(); }
  mute(): void { this.voice?.mute(); }

  dispose(): void {
    if (this.state === 'disposed') return;
    this.state = 'disposed';
    for (const f of this.off.splice(0)) f();
    this.voice?.dispose();
    this.voice = null;
    quietly(this.ctx?.close?.());
    this.ctx = null;
  }
}
