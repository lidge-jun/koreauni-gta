/**
 * Pure Web Audio synthesized soundscape, surface/weather footstep detail,
 * KU clock tower bell chime, distant ER 2-tone siren, and impact sub-bass punch + auto ducking.
 * Zero external audio asset files (0 MB). Every AudioParam call goes through safe_param.ts.
 */

import {
  cancelScheduledValues,
  exponentialRampToValueAtTime,
  linearRampToValueAtTime,
  safeClamp,
  safeFinite,
  safeFreq,
  safeGain,
  safeQ,
  safeTime,
  setParamValue,
  setTargetAtTime,
  setValueAtTime,
  type SafeAudioParamLike,
} from './safe_param.ts';
import { indoorMuffleProfile, type SoundscapeMix } from './zones.ts';

export interface PolishAudioNodeLike {
  connect(dest: PolishAudioNodeLike): PolishAudioNodeLike;
  disconnect(): void;
}

export interface PolishGainNodeLike extends PolishAudioNodeLike {
  readonly gain: SafeAudioParamLike;
}

export interface PolishBiquadFilterNodeLike extends PolishAudioNodeLike {
  type: BiquadFilterType;
  readonly frequency: SafeAudioParamLike;
  readonly Q: SafeAudioParamLike;
}

export interface PolishDelayNodeLike extends PolishAudioNodeLike {
  readonly delayTime: SafeAudioParamLike;
}

export interface PolishOscillatorNodeLike extends PolishAudioNodeLike {
  type: OscillatorType;
  readonly frequency: SafeAudioParamLike;
  onended: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface PolishAudioBufferLike {
  readonly length: number;
  readonly sampleRate?: number;
  getChannelData?(channel: number): Float32Array;
  copyToChannel?(source: Float32Array<ArrayBuffer>, channelNumber: number): void;
}

export interface PolishBufferSourceNodeLike extends PolishAudioNodeLike {
  buffer: PolishAudioBufferLike | null;
  loop: boolean;
  readonly playbackRate?: SafeAudioParamLike;
  onended: (() => void) | null;
  start(when?: number, offset?: number, duration?: number): void;
  stop(when?: number): void;
}

export interface PolishAudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state?: AudioContextState;
  readonly destination: PolishAudioNodeLike;
  createGain(): PolishGainNodeLike;
  createBiquadFilter(): PolishBiquadFilterNodeLike;
  createOscillator(): PolishOscillatorNodeLike;
  createBuffer(channels: number, length: number, sampleRate: number): PolishAudioBufferLike;
  createBufferSource(): PolishBufferSourceNodeLike;
  createDelay?(maxDelayTime?: number): PolishDelayNodeLike;
  resume?(): Promise<void> | void;
  suspend?(): Promise<void> | void;
  close?(): Promise<void> | void;
}

export type FootstepDetailKind = 'leaves' | 'rain_splash' | 'indoor_marble' | 'indoor_wood' | 'indoor_soft';

export interface FootstepSpec {
  readonly surface: string;
  readonly speed: number;
  readonly wetness: number;
  readonly rain: number;
  readonly indoorFloor: 'marble' | 'wood' | 'indoor' | null;
  readonly campusLeafProximity: number;
  readonly isPlayer: boolean;
}

export interface ImpactSpec {
  readonly kind: 'melee' | 'vehicle' | 'fall' | 'boss';
  /** Collision impulse (kg*m/s) for vehicle crashes, or damage amount for combat/fall. */
  readonly magnitude: number;
  readonly isPlayer: boolean;
}

export interface ImpactResult {
  readonly punched: boolean;
  readonly duckDepth: number;
}

export interface PolishEngineTelemetry {
  readonly disposed: boolean;
  readonly activeSources: number;
  readonly chimeCount: number;
  readonly sirenCount: number;
  readonly punchCount: number;
  readonly lastFootstep: FootstepDetailKind | null;
  readonly lastDuckDepth: number;
  readonly indoorCutoffHz: number;
  readonly indoorGain: number;
}

/** Deterministic PRNG so audio polish never mutates or depends on Math.random(). */
function createRng(seed: number): () => number {
  let state = (seed >>> 0) || 20261225;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function fillBuffer(ctx: PolishAudioContextLike, samples: Float32Array<ArrayBuffer>): PolishAudioBufferLike {
  const sr = Math.max(8000, Math.min(96000, safeFinite(ctx.sampleRate, 44100)));
  const buf = ctx.createBuffer(1, samples.length, sr);
  if (typeof buf.copyToChannel === 'function') {
    buf.copyToChannel(samples, 0);
  } else if (typeof buf.getChannelData === 'function') {
    buf.getChannelData(0).set(samples);
  }
  return buf;
}

function makeNoiseBuffers(ctx: PolishAudioContextLike, rng: () => number): {
  white: PolishAudioBufferLike;
  pink: PolishAudioBufferLike;
  brown: PolishAudioBufferLike;
} {
  const sr = Math.max(8000, Math.min(48000, safeFinite(ctx.sampleRate, 24000)));
  const len = Math.max(2048, Math.floor(sr * 1.5));
  const white = new Float32Array(new ArrayBuffer(len * 4));
  const pink = new Float32Array(new ArrayBuffer(len * 4));
  const brown = new Float32Array(new ArrayBuffer(len * 4));

  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let br = 0;
  for (let i = 0; i < len; i++) {
    const w = rng() * 2 - 1;
    white[i] = w * 0.65;

    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    const p = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09;
    b6 = w * 0.115926;
    pink[i] = Math.max(-0.95, Math.min(0.95, p));

    br = (br + 0.024 * w) / 1.024;
    brown[i] = Math.max(-0.95, Math.min(0.95, br * 2.8));
  }

  return {
    white: fillBuffer(ctx, white),
    pink: fillBuffer(ctx, pink),
    brown: fillBuffer(ctx, brown),
  };
}

/** Classifies which procedural surface/weather footstep detail should layer onto a step. */
export function classifyFootstepDetail(spec: FootstepSpec): FootstepDetailKind | null {
  const speed = safeFinite(spec.speed, 0);
  if (speed < 0.35) return null;

  if (spec.indoorFloor === 'marble') return 'indoor_marble';
  if (spec.indoorFloor === 'wood') return 'indoor_wood';
  if (spec.indoorFloor === 'indoor' || spec.surface === 'indoor') return 'indoor_soft';

  const wetness = safeClamp(spec.wetness, 0, 1, 0);
  const rain = safeClamp(spec.rain, 0, 1, 0);
  const hardOutdoor =
    spec.surface === 'asphalt' ||
    spec.surface === 'sidewalk' ||
    spec.surface === 'stone' ||
    spec.surface === 'stairs';

  if (spec.surface === 'water' || (hardOutdoor && (wetness >= 0.25 || rain >= 0.25))) {
    return 'rain_splash';
  }

  const leafProx = safeClamp(spec.campusLeafProximity, 0, 1, 0);
  if (spec.surface === 'grass' || spec.surface === 'dirt' || (spec.surface === 'sidewalk' && leafProx > 0.35)) {
    return 'leaves';
  }

  return null;
}

const MAX_ACTIVE_ONESHOTS = 28;
/** Westminster 4-note KU clock tower motif: E4, G#4, F#4, B3. */
const KU_CHIME_NOTES_HZ = [329.63, 415.30, 369.99, 246.94] as const;
const BELL_PARTIALS: readonly (readonly [ratio: number, amp: number, decayMul: number])[] = [
  [1.0, 0.52, 1.0],
  [2.0, 0.24, 0.72],
  [2.756, 0.14, 0.52],
  [4.07, 0.08, 0.35],
];

/**
 * Complete synthesized audio polish engine built on Web Audio primitives.
 */
export class AudioPolishEngine {
  readonly #ctx: PolishAudioContextLike;
  readonly #rng: () => number;
  readonly #noise: { white: PolishAudioBufferLike; pink: PolishAudioBufferLike; brown: PolishAudioBufferLike };

  readonly #masterGain: PolishGainNodeLike;
  readonly #ambienceGain: PolishGainNodeLike;
  readonly #ambienceDuck: PolishGainNodeLike;
  readonly #fxGain: PolishGainNodeLike;
  readonly #outdoorBus: PolishGainNodeLike;
  readonly #indoorFilter: PolishBiquadFilterNodeLike;
  readonly #indoorGain: PolishGainNodeLike;

  // Continuous soundscape nodes
  readonly #subwayOscSub: PolishOscillatorNodeLike;
  readonly #subwayOscHarm: PolishOscillatorNodeLike;
  readonly #subwayAirSrc: PolishBufferSourceNodeLike;
  readonly #subwayFilter: PolishBiquadFilterNodeLike;
  readonly #subwayGain: PolishGainNodeLike;

  readonly #pochaSrc: PolishBufferSourceNodeLike;
  readonly #pochaBand: PolishBiquadFilterNodeLike;
  readonly #pochaGain: PolishGainNodeLike;

  readonly #murmurSrc: PolishBufferSourceNodeLike;
  readonly #murmurFormantA: PolishBiquadFilterNodeLike;
  readonly #murmurFormantB: PolishBiquadFilterNodeLike;
  readonly #murmurGain: PolishGainNodeLike;

  readonly #permanentNodes: PolishAudioNodeLike[] = [];
  readonly #permanentSources: Array<{ stop(when?: number): void }> = [];
  readonly #activeSources = new Set<{ stop(when?: number): void; disconnect(): void }>();
  readonly #activeNodes = new Set<PolishAudioNodeLike>();

  #disposed = false;
  #modPhaseS = 0;
  #sirenCooldownS = 14;
  #chimeCount = 0;
  #sirenCount = 0;
  #punchCount = 0;
  #lastFootstep: FootstepDetailKind | null = null;
  #lastDuckDepth = 0;
  #indoorCutoffHz = 18000;
  #indoorGainVal = 1;
  #lastImpactTimeS = -10;

  constructor(ctx: PolishAudioContextLike, seed = 20261225) {
    this.#ctx = ctx;
    this.#rng = createRng(seed);
    this.#noise = makeNoiseBuffers(ctx, this.#rng);

    const t = safeTime(ctx.currentTime, 0);

    // Master & bus graph
    this.#masterGain = this.#keep(ctx.createGain());
    this.#ambienceGain = this.#keep(ctx.createGain());
    this.#ambienceDuck = this.#keep(ctx.createGain());
    this.#fxGain = this.#keep(ctx.createGain());
    this.#outdoorBus = this.#keep(ctx.createGain());
    this.#indoorFilter = this.#keep(ctx.createBiquadFilter());
    this.#indoorGain = this.#keep(ctx.createGain());

    setParamValue(this.#masterGain.gain, 0.64, 0.64, 0, 1.5);
    setParamValue(this.#ambienceGain.gain, 0.64, 0.64, 0, 1.5);
    setParamValue(this.#ambienceDuck.gain, 1, 1, 0.05, 1);
    setParamValue(this.#fxGain.gain, 0.81, 0.81, 0, 1.5);
    setParamValue(this.#outdoorBus.gain, 1, 1, 0, 1.5);

    this.#indoorFilter.type = 'lowpass';
    setParamValue(this.#indoorFilter.frequency, 18000, 18000, 20, 22000);
    setParamValue(this.#indoorFilter.Q, 0.55, 0.55, 0.1, 10);
    setParamValue(this.#indoorGain.gain, 1, 1, 0, 1.5);

    this.#outdoorBus
      .connect(this.#indoorFilter)
      .connect(this.#indoorGain)
      .connect(this.#ambienceDuck)
      .connect(this.#ambienceGain)
      .connect(this.#masterGain);

    this.#fxGain.connect(this.#masterGain);
    this.#masterGain.connect(ctx.destination);

    // 1) Line 6 underground subway rumble bed
    this.#subwayOscSub = this.#keep(ctx.createOscillator());
    this.#subwayOscSub.type = 'sine';
    setParamValue(this.#subwayOscSub.frequency, 44, 44, 24, 90);

    this.#subwayOscHarm = this.#keep(ctx.createOscillator());
    this.#subwayOscHarm.type = 'triangle';
    setParamValue(this.#subwayOscHarm.frequency, 88, 88, 48, 180);

    const subHarmGain = this.#keep(ctx.createGain());
    setParamValue(subHarmGain.gain, 0.35, 0.35, 0, 1);

    this.#subwayAirSrc = this.#keep(ctx.createBufferSource());
    this.#subwayAirSrc.buffer = this.#noise.brown;
    this.#subwayAirSrc.loop = true;

    this.#subwayFilter = this.#keep(ctx.createBiquadFilter());
    this.#subwayFilter.type = 'lowpass';
    setParamValue(this.#subwayFilter.frequency, 130, 130, 40, 400);
    setParamValue(this.#subwayFilter.Q, 1.1, 1.1, 0.2, 8);

    this.#subwayGain = this.#keep(ctx.createGain());
    setParamValue(this.#subwayGain.gain, 0, 0, 0, 1);

    this.#subwayOscSub.connect(this.#subwayFilter);
    this.#subwayOscHarm.connect(subHarmGain).connect(this.#subwayFilter);
    this.#subwayAirSrc.connect(this.#subwayFilter);
    this.#subwayFilter.connect(this.#subwayGain).connect(this.#outdoorBus);

    this.#subwayOscSub.start(t);
    this.#subwayOscHarm.start(t);
    this.#subwayAirSrc.start(t);
    this.#permanentSources.push(this.#subwayOscSub, this.#subwayOscHarm, this.#subwayAirSrc);

    // 2) Chamsari-gil / Anam Ogeori night pocha sizzle bed
    this.#pochaSrc = this.#keep(ctx.createBufferSource());
    this.#pochaSrc.buffer = this.#noise.white;
    this.#pochaSrc.loop = true;

    this.#pochaBand = this.#keep(ctx.createBiquadFilter());
    this.#pochaBand.type = 'bandpass';
    setParamValue(this.#pochaBand.frequency, 4200, 4200, 1200, 9000);
    setParamValue(this.#pochaBand.Q, 0.9, 0.9, 0.2, 8);

    const pochaHighpass = this.#keep(ctx.createBiquadFilter());
    pochaHighpass.type = 'highpass';
    setParamValue(pochaHighpass.frequency, 2200, 2200, 800, 6000);

    this.#pochaGain = this.#keep(ctx.createGain());
    setParamValue(this.#pochaGain.gain, 0, 0, 0, 1);

    this.#pochaSrc.connect(pochaHighpass).connect(this.#pochaBand).connect(this.#pochaGain).connect(this.#outdoorBus);
    this.#pochaSrc.start(t);
    this.#permanentSources.push(this.#pochaSrc);

    // 3) Night alley warm murmur bed (dual vocal formants)
    this.#murmurSrc = this.#keep(ctx.createBufferSource());
    this.#murmurSrc.buffer = this.#noise.pink;
    this.#murmurSrc.loop = true;

    this.#murmurFormantA = this.#keep(ctx.createBiquadFilter());
    this.#murmurFormantA.type = 'bandpass';
    setParamValue(this.#murmurFormantA.frequency, 430, 430, 200, 900);
    setParamValue(this.#murmurFormantA.Q, 2.2, 2.2, 0.5, 10);

    this.#murmurFormantB = this.#keep(ctx.createBiquadFilter());
    this.#murmurFormantB.type = 'bandpass';
    setParamValue(this.#murmurFormantB.frequency, 1120, 1120, 600, 2400);
    setParamValue(this.#murmurFormantB.Q, 2.4, 2.4, 0.5, 10);

    this.#murmurGain = this.#keep(ctx.createGain());
    setParamValue(this.#murmurGain.gain, 0, 0, 0, 1);

    this.#murmurSrc.connect(this.#murmurFormantA).connect(this.#murmurGain);
    this.#murmurSrc.connect(this.#murmurFormantB).connect(this.#murmurGain);
    this.#murmurGain.connect(this.#outdoorBus);

    this.#murmurSrc.start(t);
    this.#permanentSources.push(this.#murmurSrc);
  }

  #keep<T extends PolishAudioNodeLike>(node: T): T {
    this.#permanentNodes.push(node);
    return node;
  }

  #trackOneShot(
    source: { stop(when?: number): void; disconnect(): void; onended: (() => void) | null },
    extraNodes: PolishAudioNodeLike[],
    onDone?: () => void,
  ): void {
    // Evict oldest one-shot if over budget so Web Audio never saturates
    if (this.#activeSources.size >= MAX_ACTIVE_ONESHOTS) {
      const oldest = this.#activeSources.values().next().value;
      if (oldest) {
        try { oldest.stop(); } catch { /* already stopped */ }
        try { oldest.disconnect(); } catch { /* already disconnected */ }
        this.#activeSources.delete(oldest);
      }
    }
    this.#activeSources.add(source);
    for (const n of extraNodes) this.#activeNodes.add(n);
    source.onended = () => {
      this.#activeSources.delete(source);
      try { source.disconnect(); } catch { /* noop */ }
      for (const n of extraNodes) {
        this.#activeNodes.delete(n);
        try { n.disconnect(); } catch { /* noop */ }
      }
      onDone?.();
    };
  }

  get telemetry(): PolishEngineTelemetry {
    return {
      disposed: this.#disposed,
      activeSources: this.#activeSources.size + (this.#disposed ? 0 : this.#permanentSources.length),
      chimeCount: this.#chimeCount,
      sirenCount: this.#sirenCount,
      punchCount: this.#punchCount,
      lastFootstep: this.#lastFootstep,
      lastDuckDepth: this.#lastDuckDepth,
      indoorCutoffHz: this.#indoorCutoffHz,
      indoorGain: this.#indoorGainVal,
    };
  }

  /** Applies user volume sliders (0..1) using perceptual squared curve and finite sanitization. */
  setVolumes(master: number, ambience: number, effects: number): void {
    if (this.#disposed) return;
    const t = safeTime(this.#ctx.currentTime, 0);
    const m = safeGain(master, 0.8, 1);
    const a = safeGain(ambience, 0.8, 1);
    const e = safeGain(effects, 0.9, 1);
    setTargetAtTime(this.#masterGain.gain, m * m, t, 0.04, 0.64, 0, 1);
    setTargetAtTime(this.#ambienceGain.gain, a * a, t, 0.04, 0.64, 0, 1);
    setTargetAtTime(this.#fxGain.gain, e * e, t, 0.04, 0.81, 0, 1);
  }

  /**
   * Smoothly crossfades continuous Anam soundscape beds, indoor lowpass muffling/attenuation,
   * and schedules intermittent distant hospital ER sirens.
   */
  update(mix: SoundscapeMix, dt: number, hudScale = 1): void {
    if (this.#disposed) return;
    const t = safeTime(this.#ctx.currentTime, 0);
    const safeDt = safeClamp(dt, 0, 0.5, 0);
    const scale = safeClamp(hudScale, 0, 1, 1);
    this.#modPhaseS += safeDt;

    // Indoor low-pass muffling + volume attenuation on outdoor soundscape bus
    this.#indoorCutoffHz = safeFreq(mix.indoor.cutoffHz, 18000, 420, 18000);
    this.#indoorGainVal = safeGain(mix.indoor.gain, 1, 1);
    setTargetAtTime(this.#indoorFilter.frequency, this.#indoorCutoffHz, t, 0.16, 18000, 420, 18000);
    setTargetAtTime(this.#indoorGain.gain, this.#indoorGainVal * scale, t, 0.18, 1, 0, 1);

    // 1) Subway Line 6 underground rumble
    const subLevel = safeGain(mix.subwayRumble * 0.28, 0, 0.5);
    const subPitch = safeFreq(mix.subwayPitchHz, 44, 30, 80);
    const subFilterHz = safeFreq(90 + safeClamp(mix.subwayRush, 0, 1, 0) * 140, 120, 60, 320);
    setTargetAtTime(this.#subwayGain.gain, subLevel, t, 0.22, 0, 0, 0.5);
    setTargetAtTime(this.#subwayOscSub.frequency, subPitch, t, 0.2, 44, 24, 90);
    setTargetAtTime(this.#subwayOscHarm.frequency, subPitch * 2, t, 0.2, 88, 48, 180);
    setTargetAtTime(this.#subwayFilter.frequency, subFilterHz, t, 0.22, 120, 60, 340);

    // 2) Chamsari-gil / Ogeori night pocha sizzle + alley murmur (with organic finite-safe flutter)
    const sizzleFlutter = 0.88 + 0.12 * Math.sin(this.#modPhaseS * 7.3) * Math.cos(this.#modPhaseS * 13.1);
    const sizzleLevel = safeGain(mix.pochaSizzle * 0.12 * sizzleFlutter, 0, 0.3);
    const sizzleHz = safeFreq(4200 + 480 * Math.sin(this.#modPhaseS * 5.7), 4200, 1600, 8200);
    const murmurSwell = 0.88 + 0.12 * Math.sin(this.#modPhaseS * 0.55);
    const murmurLevel = safeGain(mix.alleyMurmur * 0.16 * murmurSwell, 0, 0.35);
    const formantAHz = safeFreq(430 + 55 * Math.sin(this.#modPhaseS * 0.71), 430, 240, 800);
    const formantBHz = safeFreq(1120 + 95 * Math.cos(this.#modPhaseS * 0.43), 1120, 680, 2100);
    setTargetAtTime(this.#pochaGain.gain, sizzleLevel, t, 0.25, 0, 0, 0.3);
    setTargetAtTime(this.#pochaBand.frequency, sizzleHz, t, 0.18, 4200, 1600, 8200);
    setTargetAtTime(this.#murmurGain.gain, murmurLevel, t, 0.45, 0, 0, 0.35);
    setTargetAtTime(this.#murmurFormantA.frequency, formantAHz, t, 0.35, 430, 240, 800);
    setTargetAtTime(this.#murmurFormantB.frequency, formantBHz, t, 0.35, 1120, 680, 2100);

    // 3) Anam Hospital ER distant intermittent 2-tone siren
    const erProx = safeClamp(mix.hospitalErProximity, 0, 1, 0);
    if (erProx > 0.08 && scale > 0.1) {
      this.#sirenCooldownS -= safeDt;
      if (this.#sirenCooldownS <= 0) {
        this.#sirenCooldownS = 22 + this.#rng() * 24;
        this.triggerAmbulanceSiren(erProx, mix.indoor.shut);
      }
    } else {
      // Gently reset cooldown so entering ER zone doesn't spam immediately on frame 1
      this.#sirenCooldownS = Math.max(this.#sirenCooldownS, 6);
    }
  }

  /**
   * Synthesizes the Korea University Main Hall clock tower chime (Westminster motif + bronze bell tolls).
   * Returns true if audible and scheduled.
   */
  triggerClockChime(hour: number, audibility: number, indoorShut = 0): boolean {
    if (this.#disposed) return false;
    const aud = safeClamp(audibility, 0, 1, 0);
    if (aud <= 0.02) return false;

    const now = safeTime(this.#ctx.currentTime, 0);
    const muffle = indoorMuffleProfile(indoorShut);
    const baseGain = safeGain(aud * 0.22 * muffle.gain, 0, 0.35);
    if (baseGain <= 0.001) return false;

    const chimeFilter = this.#ctx.createBiquadFilter();
    chimeFilter.type = 'lowpass';
    setParamValue(chimeFilter.frequency, safeFreq(Math.min(5400, muffle.cutoffHz), 4200, 420, 6000), 4200, 420, 6000);
    setParamValue(chimeFilter.Q, 0.65, 0.65, 0.1, 6);
    chimeFilter.connect(this.#fxGain);
    this.#activeNodes.add(chimeFilter);

    let pendingPartials = 0;
    const releaseFilter = (): void => {
      pendingPartials--;
      if (pendingPartials <= 0) {
        this.#activeNodes.delete(chimeFilter);
        try { chimeFilter.disconnect(); } catch { /* noop */ }
      }
    };

    const scheduleBell = (freqHz: number, startOffsetS: number, durationS: number, levelScale: number): void => {
      const start = safeTime(now + startOffsetS, now);
      const dur = safeClamp(durationS, 0.3, 4.5, 1.4);
      for (const [ratio, amp, decayMul] of BELL_PARTIALS) {
        const osc = this.#ctx.createOscillator();
        const env = this.#ctx.createGain();
        osc.type = 'sine';
        setValueAtTime(osc.frequency, safeFreq(freqHz * ratio, 440, 60, 12000), start, 440, 60, 12000);

        const peak = safeGain(baseGain * amp * levelScale, 0.001, 0.4);
        const partialDur = safeClamp(dur * decayMul, 0.2, 4.5, 0.9);
        setValueAtTime(env.gain, 0.0001, start, 0.0001, 0.0001, 1);
        linearRampToValueAtTime(env.gain, Math.max(0.0002, peak), start + 0.014, 0.001, 0.0001, 1);
        exponentialRampToValueAtTime(env.gain, 0.0001, start + partialDur, 0.0001, 0.0001, 1);

        osc.connect(env).connect(chimeFilter);
        pendingPartials++;
        this.#trackOneShot(osc, [env], releaseFilter);
        osc.start(start);
        osc.stop(safeTime(start + partialDur + 0.03, start + 0.3));
      }
    };

    // 4-note Westminster motif
    KU_CHIME_NOTES_HZ.forEach((hz, i) => {
      scheduleBell(hz, i * 0.62, 1.85, 0.85);
    });

    // Tasteful hour tolls (1..3 low resonant E3 strikes so chime feels iconic without dragging)
    const hr12 = ((Math.floor(safeFinite(hour, 12)) % 12) + 12) % 12 || 12;
    const strikes = Math.min(3, Math.max(1, Math.ceil(hr12 / 4)));
    for (let s = 0; s < strikes; s++) {
      scheduleBell(164.81, 2.85 + s * 1.05, 2.3, 1.0);
    }

    this.#chimeCount++;
    return true;
  }

  /**
   * Synthesizes a subtle distant 2-tone ambulance siren around Anam Hospital ER.
   * Returns true if scheduled.
   */
  triggerAmbulanceSiren(proximity: number, indoorShut = 0): boolean {
    if (this.#disposed) return false;
    const prox = safeClamp(proximity, 0, 1, 0);
    if (prox <= 0.02) return false;

    const now = safeTime(this.#ctx.currentTime, 0);
    const muffle = indoorMuffleProfile(indoorShut);
    const peakGain = safeGain(prox * 0.075 * muffle.gain, 0, 0.14);
    if (peakGain <= 0.0005) return false;

    const osc = this.#ctx.createOscillator();
    osc.type = 'triangle';
    const band = this.#ctx.createBiquadFilter();
    band.type = 'bandpass';
    setParamValue(band.frequency, safeFreq(Math.min(1050, muffle.cutoffHz), 920, 420, 1400), 920, 420, 1400);
    setParamValue(band.Q, safeQ(1.3, 1.3, 0.5, 4), 1.3, 0.5, 4);

    const env = this.#ctx.createGain();
    const totalDur = 3.3;
    const halfStep = 0.55;
    setValueAtTime(env.gain, 0.0001, now, 0.0001, 0.0001, 1);
    linearRampToValueAtTime(env.gain, Math.max(0.0005, peakGain), now + 0.65, 0.01, 0.0001, 0.2);
    setValueAtTime(env.gain, Math.max(0.0005, peakGain), now + totalDur - 0.8, 0.01, 0.0001, 0.2);
    linearRampToValueAtTime(env.gain, 0.0001, now + totalDur, 0.0001, 0.0001, 0.2);

    // Classic gentle 2-tone alternation (660 Hz <-> 880 Hz)
    const tones = [660, 880, 660, 880, 660, 880];
    tones.forEach((hz, i) => {
      setValueAtTime(osc.frequency, hz, now + i * halfStep, 660, 300, 1800);
    });

    osc.connect(band).connect(env).connect(this.#outdoorBus);
    this.#trackOneShot(osc, [band, env]);
    osc.start(now);
    osc.stop(safeTime(now + totalDur + 0.04, now + 3.4));
    this.#sirenCount++;
    return true;
  }

  /**
   * Triggers procedural surface & weather footstep polish:
   * - Autumn leaves rustle on campus grass/dirt/walkways
   * - Rainy street splash on wet pavement/water
   * - Distinct indoor marble (bright multi-tap echo) vs wood (warm resonant body + short dark reflection)
   */
  triggerFootstep(spec: FootstepSpec): FootstepDetailKind | null {
    if (this.#disposed) return null;
    const kind = classifyFootstepDetail(spec);
    if (!kind) return null;

    const now = safeTime(this.#ctx.currentTime, 0);
    const speed = safeClamp(spec.speed, 0.35, 12, 1.5);
    const wetness = safeClamp(spec.wetness, 0, 1, 0);
    const rain = safeClamp(spec.rain, 0, 1, 0);
    const whoScale = spec.isPlayer ? 1.0 : 0.45;
    const base = safeGain((0.06 + Math.min(0.12, speed * 0.018)) * whoScale, 0.04, 0.28);
    const pitchJitter = 0.92 + this.#rng() * 0.16;

    if (kind === 'leaves') {
      // Dry autumn leaves crunch/rustle; softens slightly if ground is damp
      const dryBoost = 1 - wetness * 0.45;
      const lvl = safeGain(base * 1.15 * dryBoost, 0.02, 0.25);
      for (let burst = 0; burst < 2; burst++) {
        const start = safeTime(now + burst * 0.032, now);
        const dur = burst === 0 ? 0.085 : 0.065;
        const src = this.#ctx.createBufferSource();
        src.buffer = this.#noise.white;
        src.loop = false;
        const bp = this.#ctx.createBiquadFilter();
        bp.type = 'bandpass';
        setValueAtTime(bp.frequency, safeFreq((burst === 0 ? 3100 : 4500) * pitchJitter, 3400, 1200, 8000), start, 3400, 1200, 8000);
        setValueAtTime(bp.Q, 1.8, start, 1.8, 0.4, 8);
        const env = this.#ctx.createGain();
        setValueAtTime(env.gain, 0.0001, start, 0.0001, 0.0001, 1);
        linearRampToValueAtTime(env.gain, Math.max(0.0005, lvl * (burst === 0 ? 1 : 0.65)), start + 0.012, 0.02, 0.0001, 0.5);
        exponentialRampToValueAtTime(env.gain, 0.0001, start + dur, 0.0001, 0.0001, 0.5);
        src.connect(bp).connect(env).connect(this.#fxGain);
        this.#trackOneShot(src, [bp, env]);
        src.start(start, safeClamp(this.#rng() * 0.8, 0, 0.8, 0), dur + 0.02);
        src.stop(safeTime(start + dur + 0.025, start + 0.12));
      }
    } else if (kind === 'rain_splash') {
      const wetFactor = Math.max(0.45, Math.max(wetness, rain));
      const lvl = safeGain(base * 1.25 * wetFactor, 0.03, 0.3);
      const dur = 0.14;
      const src = this.#ctx.createBufferSource();
      src.buffer = this.#noise.pink;
      src.loop = false;
      const bp = this.#ctx.createBiquadFilter();
      bp.type = 'bandpass';
      setValueAtTime(bp.frequency, safeFreq(1050 * pitchJitter, 1050, 400, 6000), now, 1050, 400, 6000);
      linearRampToValueAtTime(bp.frequency, safeFreq(3200 * pitchJitter, 3200, 800, 8000), now + 0.035, 3200, 800, 8000);
      linearRampToValueAtTime(bp.frequency, safeFreq(1400 * pitchJitter, 1400, 400, 6000), now + dur, 1400, 400, 6000);
      setValueAtTime(bp.Q, 1.2, now, 1.2, 0.3, 8);
      const env = this.#ctx.createGain();
      setValueAtTime(env.gain, 0.0001, now, 0.0001, 0.0001, 1);
      linearRampToValueAtTime(env.gain, Math.max(0.0005, lvl), now + 0.015, 0.03, 0.0001, 0.5);
      exponentialRampToValueAtTime(env.gain, 0.0001, now + dur, 0.0001, 0.0001, 0.5);
      src.connect(bp).connect(env).connect(this.#fxGain);
      this.#trackOneShot(src, [bp, env]);
      src.start(now, safeClamp(this.#rng() * 0.8, 0, 0.8, 0), dur + 0.02);
      src.stop(safeTime(now + dur + 0.025, now + 0.18));
    } else if (kind === 'indoor_marble') {
      // Bright hard sole click + multi-tap bright granite/marble early reflections
      const taps = [
        { delayS: 0, gainMul: 1.0, freqHz: 3400 * pitchJitter, dur: 0.045 },
        { delayS: 0.028, gainMul: 0.42, freqHz: 3000 * pitchJitter, dur: 0.075 },
        { delayS: 0.068, gainMul: 0.24, freqHz: 2400 * pitchJitter, dur: 0.11 },
      ];
      for (const tap of taps) {
        const start = safeTime(now + tap.delayS, now);
        const src = this.#ctx.createBufferSource();
        src.buffer = this.#noise.white;
        src.loop = false;
        const bp = this.#ctx.createBiquadFilter();
        bp.type = 'bandpass';
        setValueAtTime(bp.frequency, safeFreq(tap.freqHz, 3000, 800, 8000), start, 3000, 800, 8000);
        setValueAtTime(bp.Q, 2.6, start, 2.6, 0.5, 10);
        const env = this.#ctx.createGain();
        const peak = safeGain(base * tap.gainMul, 0.005, 0.25);
        setValueAtTime(env.gain, 0.0001, start, 0.0001, 0.0001, 1);
        linearRampToValueAtTime(env.gain, Math.max(0.0005, peak), start + 0.004, 0.02, 0.0001, 0.4);
        exponentialRampToValueAtTime(env.gain, 0.0001, start + tap.dur, 0.0001, 0.0001, 0.4);
        src.connect(bp).connect(env).connect(this.#fxGain);
        this.#trackOneShot(src, [bp, env]);
        src.start(start, safeClamp(this.#rng() * 0.8, 0, 0.8, 0), tap.dur + 0.02);
        src.stop(safeTime(start + tap.dur + 0.025, start + 0.15));
      }
    } else if (kind === 'indoor_wood') {
      // Warm hollow wood-plank resonance + tight dark short reflection
      const osc = this.#ctx.createOscillator();
      osc.type = 'sine';
      setValueAtTime(osc.frequency, safeFreq(185 * pitchJitter, 185, 80, 400), now, 185, 80, 400);
      exponentialRampToValueAtTime(osc.frequency, safeFreq(112 * pitchJitter, 112, 60, 300), now + 0.065, 112, 60, 300);
      const bodyEnv = this.#ctx.createGain();
      const peak = safeGain(base * 1.1, 0.02, 0.28);
      setValueAtTime(bodyEnv.gain, 0.0001, now, 0.0001, 0.0001, 1);
      linearRampToValueAtTime(bodyEnv.gain, Math.max(0.0005, peak), now + 0.006, 0.02, 0.0001, 0.4);
      exponentialRampToValueAtTime(bodyEnv.gain, 0.0001, now + 0.075, 0.0001, 0.0001, 0.4);
      osc.connect(bodyEnv).connect(this.#fxGain);
      this.#trackOneShot(osc, [bodyEnv]);
      osc.start(now);
      osc.stop(safeTime(now + 0.085, now + 0.1));

      // Tight damped wood reflection (single dark tap at 18ms)
      const start = safeTime(now + 0.018, now);
      const src = this.#ctx.createBufferSource();
      src.buffer = this.#noise.pink;
      src.loop = false;
      const lp = this.#ctx.createBiquadFilter();
      lp.type = 'lowpass';
      setValueAtTime(lp.frequency, safeFreq(880 * pitchJitter, 880, 300, 2200), start, 880, 300, 2200);
      const refEnv = this.#ctx.createGain();
      setValueAtTime(refEnv.gain, 0.0001, start, 0.0001, 0.0001, 1);
      linearRampToValueAtTime(refEnv.gain, Math.max(0.0005, peak * 0.45), start + 0.005, 0.01, 0.0001, 0.3);
      exponentialRampToValueAtTime(refEnv.gain, 0.0001, start + 0.055, 0.0001, 0.0001, 0.3);
      src.connect(lp).connect(refEnv).connect(this.#fxGain);
      this.#trackOneShot(src, [lp, refEnv]);
      src.start(start, safeClamp(this.#rng() * 0.8, 0, 0.8, 0), 0.075);
      src.stop(safeTime(start + 0.08, start + 0.1));
    } else {
      // Soft damped generic indoor floor
      const src = this.#ctx.createBufferSource();
      src.buffer = this.#noise.pink;
      src.loop = false;
      const lp = this.#ctx.createBiquadFilter();
      lp.type = 'lowpass';
      setValueAtTime(lp.frequency, safeFreq(1150 * pitchJitter, 1150, 300, 3000), now, 1150, 300, 3000);
      const env = this.#ctx.createGain();
      setValueAtTime(env.gain, 0.0001, now, 0.0001, 0.0001, 1);
      linearRampToValueAtTime(env.gain, Math.max(0.0005, base * 0.7), now + 0.006, 0.01, 0.0001, 0.3);
      exponentialRampToValueAtTime(env.gain, 0.0001, now + 0.05, 0.0001, 0.0001, 0.3);
      src.connect(lp).connect(env).connect(this.#fxGain);
      this.#trackOneShot(src, [lp, env]);
      src.start(now, safeClamp(this.#rng() * 0.8, 0, 0.8, 0), 0.07);
      src.stop(safeTime(now + 0.075, now + 0.09));
    }

    this.#lastFootstep = kind;
    return kind;
  }

  /**
   * Triggers a tight sub-bass punch and automatic ambience audio ducking
   * on combat hits (`melee`, `boss`, heavy `fall`) or big vehicle collisions.
   */
  triggerImpact(spec: ImpactSpec): ImpactResult {
    if (this.#disposed) return { punched: false, duckDepth: 0 };

    const now = safeTime(this.#ctx.currentTime, 0);
    if (now - this.#lastImpactTimeS < 0.07) {
      return { punched: false, duckDepth: 0 };
    }

    const mag = Math.max(0, safeFinite(spec.magnitude, 0));
    let intensity = 0;

    if (spec.kind === 'vehicle') {
      if (mag < 1600) return { punched: false, duckDepth: 0 };
      intensity = safeClamp((mag - 1600) / 8400, 0.25, 1, 0.4);
    } else if (spec.kind === 'melee') {
      // Note: combat.ts emits melee hits with amount 0 or > 0
      intensity = safeClamp(0.45 + mag / 80, 0.45, 0.9, 0.5);
    } else if (spec.kind === 'boss') {
      intensity = safeClamp(0.75 + mag / 120, 0.75, 1, 0.85);
    } else {
      // fall damage
      if (mag < 12) return { punched: false, duckDepth: 0 };
      intensity = safeClamp(mag / 50, 0.3, 0.85, 0.4);
    }

    if (!spec.isPlayer) intensity *= 0.55;
    intensity = safeClamp(intensity, 0.15, 1, 0.4);
    this.#lastImpactTimeS = now;

    // 1) Synthesized sub-bass punch (96Hz -> 34Hz sine drop)
    const osc = this.#ctx.createOscillator();
    osc.type = 'sine';
    const startHz = spec.kind === 'vehicle' ? 88 : 104;
    const endHz = spec.kind === 'vehicle' ? 32 : 38;
    const durS = spec.kind === 'vehicle' ? 0.24 : 0.16;

    setValueAtTime(osc.frequency, startHz, now, 92, 30, 200);
    exponentialRampToValueAtTime(osc.frequency, endHz, now + durS * 0.72, 36, 25, 120);

    const punchEnv = this.#ctx.createGain();
    const peakGain = safeGain(0.18 + intensity * 0.28, 0.2, 0.52);
    setValueAtTime(punchEnv.gain, 0.0001, now, 0.0001, 0.0001, 1);
    linearRampToValueAtTime(punchEnv.gain, peakGain, now + 0.005, 0.2, 0.0001, 0.6);
    exponentialRampToValueAtTime(punchEnv.gain, 0.0001, now + durS, 0.0001, 0.0001, 0.6);

    osc.connect(punchEnv).connect(this.#fxGain);
    this.#trackOneShot(osc, [punchEnv]);
    osc.start(now);
    osc.stop(safeTime(now + durS + 0.03, now + 0.28));

    // 2) Automatic ambience audio ducking
    const duckDepth = safeClamp(0.28 + intensity * 0.44, 0.2, 0.75, 0.4);
    const holdS = spec.kind === 'vehicle' ? 0.14 + intensity * 0.16 : 0.08 + intensity * 0.08;
    const releaseS = 0.22;
    this.duckAmbience(duckDepth, holdS, releaseS);

    this.#punchCount++;
    return { punched: true, duckDepth };
  }

  /** Ducks the ambience bus cleanly and recovers smoothly without clicks or NaNs. */
  duckAmbience(depth: number, holdS = 0.12, releaseS = 0.22): void {
    if (this.#disposed) return;
    const now = safeTime(this.#ctx.currentTime, 0);
    const d = safeClamp(depth, 0, 0.85, 0.35);
    const hold = safeClamp(holdS, 0.02, 2.0, 0.12);
    const rel = safeClamp(releaseS, 0.04, 2.0, 0.22);
    const floor = safeClamp(1 - d, 0.15, 1, 0.65);

    cancelScheduledValues(this.#ambienceDuck.gain, now);
    setTargetAtTime(this.#ambienceDuck.gain, floor, now, 0.014, floor, 0.15, 1);
    setTargetAtTime(this.#ambienceDuck.gain, 1, now + hold, rel / 2.5, 1, 0.15, 1);
    this.#lastDuckDepth = d;
  }

  /** Stops all continuous and one-shot sources and disconnects all AudioNodes cleanly. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;

    for (const src of this.#permanentSources) {
      try { src.stop(); } catch { /* already stopped */ }
    }
    this.#permanentSources.length = 0;

    for (const src of this.#activeSources) {
      try { src.stop(); } catch { /* already stopped */ }
      try { src.disconnect(); } catch { /* already disconnected */ }
    }
    this.#activeSources.clear();

    for (const node of this.#activeNodes) {
      try { node.disconnect(); } catch { /* already disconnected */ }
    }
    this.#activeNodes.clear();

    for (const node of this.#permanentNodes) {
      try { node.disconnect(); } catch { /* already disconnected */ }
    }
    this.#permanentNodes.length = 0;
  }
}
