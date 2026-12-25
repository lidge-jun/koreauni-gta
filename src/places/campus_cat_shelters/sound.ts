/**
 * The sound of a visit, made from formulas: dry food runs into the bowl, water follows, and the cat purrs.
 * The samples are pure numbers, so tests can look at every one. Values on their way to an AudioParam pass through safe_audio.ts.
 */
import {
  linearRampToValueAtTime, safeClamp, safeStartBuffer, safeStopBuffer, safeTime, setParamValue, setValueAtTime,
} from '../../audio/campus_ambience/safe_audio.ts';
import type { CampusAudioBufferLike, CampusAudioContextLike, CampusBufferSourceNodeLike, CampusGainNodeLike } from '../../audio/campus_ambience/safe_audio.ts';
import { settings } from '../../ui/settings.ts';

export const SAMPLE_RATE = 24000;
export const POUR_S = 1.9;
export const PURR_S = 3.4;
/** The purr begins while the last drops fall. Seconds after the start. */
export const PURR_AFTER_POUR_S = 1.55;
const POUR_LEVEL = 0.5;
const PURR_LEVEL = 0.6;
/** The context rests after this long without a sound, seconds. */
const IDLE_S = 1;

const TAU = Math.PI * 2;
/** Steady noise from -1 to 1. Game code never asks Math.random. */
const noise = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 2147483648 - 1;
  };
};
/** Resonance at hz that rings for about s seconds after a push. */
function ring(hz: number, s: number): (push: number) => number {
  const r = Math.exp(-1 / (s * SAMPLE_RATE));
  const k = 2 * r * Math.cos((TAU * hz) / SAMPLE_RATE);
  let y1 = 0;
  let y2 = 0;
  return (push) => {
    const y = push * (1 - r) + k * y1 - r * r * y2;
    y2 = y1;
    y1 = y;
    return y;
  };
}
/** Fades both ends and brings the loudest sample to the given peak. */
function finish(out: Float32Array<ArrayBuffer>, peak: number): Float32Array<ArrayBuffer> {
  const edge = Math.floor(0.02 * SAMPLE_RATE);
  let most = 0;
  for (let i = 0; i < out.length; i++) {
    out[i]! *= Math.min(1, i / edge, (out.length - 1 - i) / edge);
    most = Math.max(most, Math.abs(out[i]!));
  }
  if (most > 0) for (let i = 0; i < out.length; i++) out[i]! *= peak / most;
  return out;
}

/** Dry food on steel for 0.9 s, then water with a few rising bubbles. */
export function pourSamples(): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.floor(POUR_S * SAMPLE_RATE));
  const random = noise(0x4b55);
  for (let i = 0; i < 85; i++) {
    const at = 0.02 + 0.84 * ((i + 0.5 * (random() + 1)) / 85);
    const from = Math.floor(at * SAMPLE_RATE);
    // The first pieces hit bare steel, the later ones fall on other pieces.
    const bare = Math.max(0, 1 - at / 0.45);
    const body = ring(1500 + 900 * (random() + 1), 0.0035);
    const bowl = ring(2650 + 160 * random(), 0.03);
    const level = 0.45 + 0.275 * (random() + 1);
    for (let k = 0; k < 0.09 * SAMPLE_RATE && from + k < out.length; k++) {
      const hit = k < 40 ? random() * (1 - k / 40) : 0;
      out[from + k]! += level * (body(hit) * 5 + bowl(hit) * 9 * bare);
    }
  }
  const low = ring(620, 0.0011);
  const high = ring(1750, 0.0009);
  for (let i = Math.floor(0.95 * SAMPLE_RATE); i < out.length; i++) {
    const t = i / SAMPLE_RATE - 0.95;
    const flow = Math.min(1, t / 0.08) * Math.min(1, Math.max(0, (0.78 - t) / 0.2));
    const x = random();
    out[i]! += flow * (low(x) * 1.7 + high(x) * 1.1) * (0.8 + 0.2 * Math.sin(TAU * 11 * t));
  }
  for (let i = 0; i < 13; i++) {
    const from = Math.floor((1 + 0.062 * i + 0.012 * random()) * SAMPLE_RATE);
    const hz = 520 + 34 * i + 90 * random();
    let phase = 0;
    for (let k = 0; k < 0.05 * SAMPLE_RATE && from + k < out.length; k++) {
      const t = k / SAMPLE_RATE;
      phase += (TAU * hz * (1 + 7 * t)) / SAMPLE_RATE;
      out[from + k]! += 0.24 * Math.sin(phase) * Math.min(1, t / 0.003) * Math.exp(-t / 0.013);
    }
  }
  return finish(out, 0.8);
}

/** 25 soft pushes a second through the chest of a cat, louder while it breathes out. */
export function purrSamples(): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.floor(PURR_S * SAMPLE_RATE));
  const random = noise(0x9e37);
  const chest = ring(95, 0.011);
  const throat = ring(230, 0.006);
  const nose = ring(520, 0.0025);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    const breath = (t % 1.7) / 1.7;
    const outward = breath < 0.56;
    const part = outward ? breath / 0.56 : (breath - 0.56) / 0.44;
    const swell = Math.sin(Math.PI * part) ** 0.7 * (outward ? 1 : 0.6);
    phase += (outward ? 25.5 : 23) / SAMPLE_RATE;
    if (phase >= 1) phase -= 1;
    const push = Math.exp(-phase / 0.09) * (1 + 0.8 * random());
    out[i] = swell * (chest(push) * 1.2 + throat(push) * 1.1 + nose(push) * 0.35);
  }
  // Takes away what does not move the air.
  let mean = 0;
  for (let i = 0; i < out.length; i++) {
    mean += (out[i]! - mean) * 0.006;
    out[i]! -= mean;
  }
  return finish(out, 0.8);
}

export interface CareSoundOptions {
  /** Makes the AudioContext; null plays without sound. */
  readonly createContext?: () => CampusAudioContextLike | null;
}
interface Voice { readonly source: CampusBufferSourceNodeLike; readonly gain: CampusGainNodeLike }

const defaultContext = (): CampusAudioContextLike | null => {
  const Ctor = (globalThis as { AudioContext?: new (o?: AudioContextOptions) => AudioContext }).AudioContext;
  return typeof Ctor === 'function' ? new Ctor({ latencyHint: 'interactive' }) as unknown as CampusAudioContextLike : null;
};
const quietly = (f: () => void): void => { try { f(); } catch { /* the node had already stopped */ } };
const settle = (p: Promise<void> | void): void => { void Promise.resolve(p).catch(() => { /* the browser decides when sound may start */ }); };

/** Makes its context on the first visit, which is always a key press. */
export class CareSound {
  readonly #create: () => CampusAudioContextLike | null;
  #ctx: CampusAudioContextLike | null = null;
  #volume: CampusGainNodeLike | null = null;
  #pour: CampusAudioBufferLike | null = null;
  #purr: CampusAudioBufferLike | null = null;
  #voices: Voice[] = [];
  #endsAt = 0;
  #noSound = false;
  #disposed = false;
  #off: (() => void) | null = null;

  constructor(options: CareSoundOptions = {}) {
    this.#create = options.createContext ?? defaultContext;
  }

  get sounding(): boolean { return this.#voices.length > 0; }
  get voices(): number { return this.#voices.length; }

  #start(): CampusAudioContextLike | null {
    if (this.#ctx || this.#noSound || this.#disposed) return this.#ctx;
    try { this.#ctx = this.#create(); } catch { /* no sound device or no free context */ }
    if (!this.#ctx) {
      this.#noSound = true;
      return null;
    }
    this.#volume = this.#ctx.createGain();
    this.#volume.connect(this.#ctx.destination);
    this.#level();
    this.#off = settings.on(() => { this.#level(); });
    return this.#ctx;
  }

  /** Sliders 0..1, squared like in audio/mixer.ts. */
  #level(): void {
    if (!this.#volume) return;
    const v = safeClamp(settings.now.master, 0, 1, 0) * safeClamp(settings.now.effects, 0, 1, 0);
    setParamValue(this.#volume.gain, v * v, 0, 0, 1);
  }

  #buffer(ctx: CampusAudioContextLike, samples: Float32Array<ArrayBuffer>): CampusAudioBufferLike {
    const b = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
    if (b.copyToChannel) b.copyToChannel(samples, 0);
    else b.getChannelData?.(0).set(samples);
    return b;
  }

  #voice(ctx: CampusAudioContextLike, buffer: CampusAudioBufferLike, at: number, seconds: number, level: number): void {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    setParamValue(gain.gain, 0, 0, 0, 1);
    setValueAtTime(gain.gain, 0, at, 0, 0, 1);
    linearRampToValueAtTime(gain.gain, level, at + 0.02, 0, 0, 1);
    source.connect(gain);
    gain.connect(this.#volume!);
    safeStartBuffer(source, at);
    safeStopBuffer(source, at + seconds, at);
    this.#voices.push({ source, gain });
    this.#endsAt = Math.max(this.#endsAt, at + seconds);
  }

  /** pour: food, water and purr. Without it the cat only purrs. False when there is no sound. */
  play(pour: boolean): boolean {
    const ctx = this.#start();
    if (!ctx || this.#disposed) return false;
    this.stop();
    if (ctx.state === 'suspended') settle(ctx.resume?.());
    const at = safeTime(ctx.currentTime, 0) + 0.03;
    this.#endsAt = at;
    if (pour) this.#voice(ctx, (this.#pour ??= this.#buffer(ctx, pourSamples())), at, POUR_S, POUR_LEVEL);
    this.#voice(ctx, (this.#purr ??= this.#buffer(ctx, purrSamples())), at + (pour ? PURR_AFTER_POUR_S : 0), PURR_S, PURR_LEVEL);
    return true;
  }

  /** Once per frame: takes the nodes away after the last sound and lets the context rest. */
  update(): void {
    const ctx = this.#ctx;
    if (!ctx || ctx.state === 'suspended') return;
    const now = safeTime(ctx.currentTime, 0);
    if (this.sounding && now >= this.#endsAt) this.stop();
    if (!this.sounding && ctx.state === 'running' && now >= this.#endsAt + IDLE_S) settle(ctx.suspend?.());
  }

  stop(): void {
    for (const { source, gain } of this.#voices) {
      quietly(() => { source.stop(); });
      quietly(() => { source.disconnect(); });
      quietly(() => { gain.disconnect(); });
    }
    this.#voices.length = 0;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.stop();
    this.#off?.();
    this.#off = null;
    if (this.#volume) quietly(() => { this.#volume!.disconnect(); });
    if (this.#ctx) settle(this.#ctx.close?.());
    this.#ctx = this.#volume = this.#pour = this.#purr = null;
  }
}
