/** Numbers of 'drift_fx' and the small helpers that keep broken input out of them. */
import { vehicleSpec } from '../../physics/profiles.ts';

export const MODULE_NAME = 'drift_fx';
export const MAX_DRAW_CALLS = 2;
/** Nothing is drawn farther from the camera than this in plan, metres. */
export const CULL_DISTANCE_M = 110;

// ---- when tyres skid

/** m/s across the vehicle, and forwards, from which on a slide counts as a drift. */
export const DRIFT_SIDE_MPS = 2.2, DRIFT_AHEAD_MPS = 5;
/** m/s^2 of slowing down, and m/s forwards, from which on braking counts as hard. */
export const BRAKE_DECEL = 8, BRAKE_AHEAD_MPS = 6;
/** Pedal travel that counts as braking, 0..1. */
export const BRAKE_PEDAL = 0.35;
/** A wheel farther than this from the ground, up or down, does not touch it, metres. */
export const CONTACT_M = 0.6;

// ---- smoke

export const MAX_SMOKE = 72;
/** Shortest and longest life of a puff, seconds. */
export const SMOKE_LIFE_S = [1.05, 1.65] as const;
/** Puffs per second from one wheel at the faintest and at the hardest skid. */
export const SMOKE_RATE = [10, 25] as const;
/** Share of the opacity that is left of a puff on a soaked road. */
export const WET_SMOKE = 0.42;

// ---- marks

export const MAX_MARKS = 96;
/** Seconds until a mark has faded. */
export const MARK_FADE_S = 14;
/** Height of a mark above the ground, metres. */
export const MARK_LIFT_M = 0.025;
/** Opacity of the darkest rubber, and the share of it that a soaked road takes on. */
export const MARK_OPACITY = 0.72, WET_MARK = 0.35;

export const finite = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
export const clamp01 = (v: number): number => (v > 0 ? Math.min(1, v) : 0);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth01 = (a: number, b: number, v: number): number => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Numbers for the picture and the sound only. The seeded streams of the game stay untouched, so a skid cannot change what happens in it. */
export function createNoise(seed: number): () => number {
  let x = seed | 0 || 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
}

/** Where the rear tyres of a vehicle sit, metres from the middle of the vehicle on the ground. */
export interface RearAxle {
  readonly wheelBase: number;
  /** Zero for two-wheelers, which have one rear wheel. */ readonly halfWidth: number;
  /** Behind the middle. */ readonly back: number;
  readonly tyreWidth: number;
  /** Places of the rear left and rear right wheel in VehicleController.wheels. */ readonly wheels: readonly [number, number];
  /** Size of the smoke, 1 for a car. */ readonly scale: number;
}
const axles = new Map<string, RearAxle | null>();
/** Null for anything that is not a drivable vehicle. */
export function rearAxle(archetype: string): RearAxle | null {
  let axle = axles.get(archetype);
  if (axle !== undefined) return axle;
  try {
    const spec = vehicleSpec(archetype), n = spec.wheels.length, front = spec.wheels[0].at, rear = spec.wheels[n - 1].at;
    axle = {
      wheelBase: rear.z - front.z, halfWidth: Math.abs(rear.x), back: rear.z, wheels: spec.twoWheeler ? [1, 1] : [2, 3],
      tyreWidth: Math.min(0.3, Math.max(0.05, spec.width * 0.11)), scale: Math.min(1.3, Math.max(0.4, spec.wheelRadius / 0.33)),
    };
  } catch { axle = null; }
  axles.set(archetype, axle);
  return axle;
}
