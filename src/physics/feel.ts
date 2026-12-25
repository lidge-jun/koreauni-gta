import { clamp } from './vec.ts';

import type { RideFeel } from '../contracts/physics.ts';

export type { RideFeel, RideState, Thrown } from '../contracts/physics.ts';
export type FeelState = { -readonly [K in keyof RideFeel]: RideFeel[K] };
export const calmFeel = (): FeelState => ({ state: 'ground', lean: 0, wheelie: 0, airS: 0, shock: 0, slide: 0, accelAhead: 0, accelSide: 0, stride: 0, strideHz: 0, tip: 0, charge: 0, surge: 0, comfort: 1 });

const ACCEL_S = 0.12, SHOCK_S = 0.18;
export function feelAccel(f: FeelState, ahead: number, side: number, dt: number): void {
  const k = 1 - Math.exp(-dt / ACCEL_S);
  f.accelAhead += (clamp(ahead, -60, 60) - f.accelAhead) * k; f.accelSide += (clamp(side, -60, 60) - f.accelSide) * k;
}
export const feelFade = (f: FeelState, dt: number): void => { f.shock *= Math.exp(-dt / SHOCK_S); if (f.shock < 0.05) f.shock = 0; };
export const feelShock = (f: FeelState, speed: number): void => { f.shock = Math.max(f.shock, speed); };
