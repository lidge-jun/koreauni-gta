/**
 * Finite-safe Web Audio primitives and strict minimal interfaces for `campus_ambience`.
 * Reuses `src/audio/polish/safe_param.ts` so NaN, Infinity, -Infinity, or negative
 * timestamps can never reach any AudioParam or AudioScheduledSourceNode method.
 */

import {
  cancelScheduledValues,
  EXP_MIN,
  exponentialRampToValueAtTime,
  FREQ_MAX,
  FREQ_MIN,
  GAIN_MAX,
  GAIN_MIN,
  linearRampToValueAtTime,
  safeClamp,
  safeFinite,
  safeFreq,
  safeGain,
  safeQ,
  safeTime,
  safeTimeConstant,
  setParamValue,
  setTargetAtTime,
  setValueAtTime,
  TIME_CONSTANT_MAX,
  TIME_CONSTANT_MIN,
  type SafeAudioParamLike,
} from '../polish/safe_param.ts';

export {
  cancelScheduledValues,
  EXP_MIN,
  exponentialRampToValueAtTime,
  FREQ_MAX,
  FREQ_MIN,
  GAIN_MAX,
  GAIN_MIN,
  linearRampToValueAtTime,
  safeClamp,
  safeFinite,
  safeFreq,
  safeGain,
  safeQ,
  safeTime,
  safeTimeConstant,
  setParamValue,
  setTargetAtTime,
  setValueAtTime,
  TIME_CONSTANT_MAX,
  TIME_CONSTANT_MIN,
  type SafeAudioParamLike,
};

export interface CampusAudioNodeLike {
  connect(dest: CampusAudioNodeLike | SafeAudioParamLike): CampusAudioNodeLike | void;
  disconnect(): void;
}

export interface CampusGainNodeLike extends CampusAudioNodeLike {
  readonly gain: SafeAudioParamLike;
}

export interface CampusBiquadFilterNodeLike extends CampusAudioNodeLike {
  type: BiquadFilterType;
  readonly frequency: SafeAudioParamLike;
  readonly Q: SafeAudioParamLike;
}

export interface CampusOscillatorNodeLike extends CampusAudioNodeLike {
  type: OscillatorType;
  readonly frequency: SafeAudioParamLike;
  onended: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface CampusAudioBufferLike {
  readonly length: number;
  readonly sampleRate?: number;
  getChannelData?(channel: number): Float32Array;
  copyToChannel?(source: Float32Array<ArrayBuffer>, channelNumber: number): void;
}

export interface CampusBufferSourceNodeLike extends CampusAudioNodeLike {
  buffer: CampusAudioBufferLike | null;
  loop: boolean;
  onended: (() => void) | null;
  start(when?: number, offset?: number, duration?: number): void;
  stop(when?: number): void;
}

export interface CampusAudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state?: AudioContextState;
  readonly destination: CampusAudioNodeLike;
  createGain(): CampusGainNodeLike;
  createBiquadFilter(): CampusBiquadFilterNodeLike;
  createOscillator(): CampusOscillatorNodeLike;
  createBuffer(channels: number, length: number, sampleRate: number): CampusAudioBufferLike;
  createBufferSource(): CampusBufferSourceNodeLike;
  resume?(): Promise<void> | void;
  suspend?(): Promise<void> | void;
  close?(): Promise<void> | void;
}

/** Safely schedules `osc.start(when)` with a finite non-negative timestamp. */
export function safeStartOsc(osc: CampusOscillatorNodeLike, when: number, fallback = 0): number {
  const t = safeTime(when, fallback);
  osc.start(t);
  return t;
}

/** Safely schedules `osc.stop(when)` guaranteed finite and `>= minTime >= 0`. */
export function safeStopOsc(osc: CampusOscillatorNodeLike, when: number, minTime = 0): number {
  const floor = safeTime(minTime, 0);
  const t = Math.max(floor, safeTime(when, floor));
  osc.stop(t);
  return t;
}

/** Safely schedules `src.start(when, offset, duration)` with finite non-negative timings. */
export function safeStartBuffer(
  src: CampusBufferSourceNodeLike,
  when: number,
  offset = 0,
  duration?: number,
): number {
  const t = safeTime(when, 0);
  const off = safeTime(offset, 0);
  if (duration === undefined) {
    src.start(t, off);
  } else {
    const dur = Math.max(0.005, safeFinite(duration, 0.1));
    src.start(t, off, dur);
  }
  return t;
}

/** Safely schedules `src.stop(when)` guaranteed finite and `>= minTime >= 0`. */
export function safeStopBuffer(src: CampusBufferSourceNodeLike, when: number, minTime = 0): number {
  const floor = safeTime(minTime, 0);
  const t = Math.max(floor, safeTime(when, floor));
  src.stop(t);
  return t;
}
