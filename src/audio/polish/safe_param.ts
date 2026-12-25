/**
 * Finite-safe AudioParam helpers.
 * Guarantees that NaN, Infinity, -Infinity, negative times, or invalid ranges
 * can never reach Web Audio AudioParam setters or scheduling methods.
 */

export interface SafeAudioParamLike {
  value: number;
  setValueAtTime?(value: number, startTime: number): unknown;
  setTargetAtTime?(target: number, startTime: number, timeConstant: number): unknown;
  linearRampToValueAtTime?(value: number, endTime: number): unknown;
  exponentialRampToValueAtTime?(value: number, endTime: number): unknown;
  cancelScheduledValues?(cancelTime: number): unknown;
}

export const FREQ_MIN = 20;
export const FREQ_MAX = 22000;
export const GAIN_MIN = 0;
export const GAIN_MAX = 2;
export const EXP_MIN = 0.0001;
export const TIME_CONSTANT_MIN = 0.001;
export const TIME_CONSTANT_MAX = 60;

/** Returns value when it is a finite number; otherwise returns a finite fallback (default 0). */
export function safeFinite(value: number, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return typeof fallback === 'number' && Number.isFinite(fallback) ? fallback : 0;
}

/** Sanitizes and clamps a number into [min, max]. */
export function safeClamp(value: number, min: number, max: number, fallback = min): number {
  const lo = safeFinite(min, 0);
  const hi = Math.max(lo, safeFinite(max, lo));
  const fb = Math.min(hi, Math.max(lo, safeFinite(fallback, lo)));
  const v = safeFinite(value, fb);
  return Math.min(hi, Math.max(lo, v));
}

/** Finite gain clamped to [0, max]. */
export function safeGain(value: number, fallback = 0, max = GAIN_MAX): number {
  return safeClamp(value, GAIN_MIN, Math.max(GAIN_MIN, safeFinite(max, GAIN_MAX)), fallback);
}

/** Finite filter/oscillator frequency clamped to [min, max] Hz. */
export function safeFreq(value: number, fallback = 1000, min = FREQ_MIN, max = FREQ_MAX): number {
  return safeClamp(value, Math.max(1, safeFinite(min, FREQ_MIN)), Math.min(24000, safeFinite(max, FREQ_MAX)), fallback);
}

/** Finite Q factor clamped to [min, max]. */
export function safeQ(value: number, fallback = 0.707, min = 0.001, max = 30): number {
  return safeClamp(value, min, max, fallback);
}

/** Finite non-negative AudioContext timestamp in seconds. */
export function safeTime(value: number, fallback = 0): number {
  const fb = Math.max(0, safeFinite(fallback, 0));
  return Math.max(0, safeFinite(value, fb));
}

/** Finite strictly-positive setTargetAtTime timeConstant in seconds. */
export function safeTimeConstant(value: number, fallback = 0.05): number {
  return safeClamp(value, TIME_CONSTANT_MIN, TIME_CONSTANT_MAX, fallback);
}

/** Safely assigns param.value after finite and range sanitization. */
export function setParamValue(
  param: SafeAudioParamLike | null | undefined,
  value: number,
  fallback = 0,
  min = -1e6,
  max = 1e6,
): number {
  const v = safeClamp(value, min, max, fallback);
  if (param) param.value = v;
  return v;
}

/** Safely calls param.setValueAtTime with finite value and non-negative startTime. */
export function setValueAtTime(
  param: SafeAudioParamLike | null | undefined,
  value: number,
  startTime: number,
  fallback = 0,
  min = -1e6,
  max = 1e6,
): number {
  const v = safeClamp(value, min, max, fallback);
  const t = safeTime(startTime, 0);
  if (param) {
    if (typeof param.setValueAtTime === 'function') param.setValueAtTime(v, t);
    else param.value = v;
  }
  return v;
}

/** Safely calls param.setTargetAtTime with finite target, startTime, and positive timeConstant. */
export function setTargetAtTime(
  param: SafeAudioParamLike | null | undefined,
  target: number,
  startTime: number,
  timeConstant: number,
  fallback = 0,
  min = -1e6,
  max = 1e6,
): number {
  const v = safeClamp(target, min, max, fallback);
  const t = safeTime(startTime, 0);
  const tc = safeTimeConstant(timeConstant, 0.05);
  if (param) {
    if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(v, t, tc);
    else param.value = v;
  }
  return v;
}

/** Safely calls param.linearRampToValueAtTime with finite value and non-negative endTime. */
export function linearRampToValueAtTime(
  param: SafeAudioParamLike | null | undefined,
  value: number,
  endTime: number,
  fallback = 0,
  min = -1e6,
  max = 1e6,
): number {
  const v = safeClamp(value, min, max, fallback);
  const t = safeTime(endTime, 0);
  if (param) {
    if (typeof param.linearRampToValueAtTime === 'function') param.linearRampToValueAtTime(v, t);
    else param.value = v;
  }
  return v;
}

/** Safely calls param.exponentialRampToValueAtTime with strictly positive finite value (> 0) and non-negative endTime. */
export function exponentialRampToValueAtTime(
  param: SafeAudioParamLike | null | undefined,
  value: number,
  endTime: number,
  fallback = EXP_MIN,
  min = EXP_MIN,
  max = 1e6,
): number {
  const safeMin = Math.max(EXP_MIN, safeFinite(min, EXP_MIN));
  const v = safeClamp(value, safeMin, Math.max(safeMin, safeFinite(max, 1e6)), Math.max(safeMin, safeFinite(fallback, safeMin)));
  const t = safeTime(endTime, 0);
  if (param) {
    if (typeof param.exponentialRampToValueAtTime === 'function') param.exponentialRampToValueAtTime(v, t);
    else param.value = v;
  }
  return v;
}

/** Safely cancels scheduled AudioParam automations at a finite non-negative time. */
export function cancelScheduledValues(param: SafeAudioParamLike | null | undefined, cancelTime: number): void {
  const t = safeTime(cancelTime, 0);
  if (param && typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(t);
}
