import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import { EntityKind } from '../contracts/entity.ts';
import type { MoveProfile } from '../contracts/physics.ts';
import type { Vec3 } from '../contracts/math.ts';

const DEG = Math.PI / 180;

export interface CharacterProfile {
  /** metres */ radius: number; height: number; crouchHeight: number;
  /** m/s */ walk: number; sprint: number; crouch: number;
  /** m/s^2 on asphalt */ accel: number; brake: number; airAccel: number;
  /** rad/s when slow and at sprint speed */ turnSlow: number; turnFast: number;
  massKg: number; /** newtons against loose objects */ push: number;
  /** radians it can walk up */ slope: number; /** metres */ step: number;
  /** Runs people over instead of being stopped by them. */ barges: boolean;
  /** metres */ jumpHeight: number;
  /** seconds of sprint, seconds to refill */ sprintS: number; recoverS: number;
}
export const CHARACTER_PROFILES: Record<MoveProfile, CharacterProfile> = {
  foot: { radius: 0.28, height: 1.74, crouchHeight: 1.15, walk: 4.6, sprint: 7.2, crouch: 2.0, accel: 28, brake: 35, airAccel: 10, turnSlow: 720 * DEG, turnFast: 470 * DEG, massKg: 70, push: 480, slope: 45 * DEG, step: 0.35, barges: false, jumpHeight: 1.25, sprintS: 8, recoverS: 4 },
  tiger: { radius: 0.45, height: 1.6, crouchHeight: 1.6, walk: 9, sprint: 19, crouch: 5, accel: 16, brake: 20, airAccel: 5, turnSlow: 220 * DEG, turnFast: 110 * DEG, massKg: 260, push: 4000, slope: 51 * DEG, step: 0.5, barges: true, jumpHeight: 3.2, sprintS: 6, recoverS: 4 },
  skate: { radius: 0.28, height: 1.8, crouchHeight: 1.25, walk: 7, sprint: 11, crouch: 5, accel: 7, brake: 9, airAccel: 3, turnSlow: 420 * DEG, turnFast: 200 * DEG, massKg: 70, push: 700, slope: 45 * DEG, step: 0.2, barges: true, jumpHeight: 0.6, sprintS: 8, recoverS: 4 },
  chair: { radius: 0.34, height: 1.35, crouchHeight: 1.35, walk: 6, sprint: 16, crouch: 3, accel: 6, brake: 5, airAccel: 1, turnSlow: 260 * DEG, turnFast: 90 * DEG, massKg: 85, push: 400, slope: 40 * DEG, step: 0.16, barges: true, jumpHeight: 0.35, sprintS: 8, recoverS: 4 },
};
/** How a runner's weight shows on foot. Speeds in m/s, times in seconds, rates in m/s^2. */
export const RUNNER = {
  /** share of the push that is left above walking speed: the last metres per second take longer */ topPush: 0.55,
  /** turning back faster than this plants the feet */ plantFrom: 5, /** braking with planted feet */ plantBrake: 27, /** push out of the turn */ plantPush: 1.25, plantPushS: 0.3,
  /** crouching at a run drops into a slide */ slideFrom: 5.6, slideS: 0.85, slideMinS: 0.3, slideKick: 0.9, slideMost: 8.2, slideBrake: 6.5, slideEnd: 2.4, slideRestS: 0.45,
  /** a fall from higher than a jump costs the legs a moment */ heavyFrom: 9, heavyS: 0.28, heavyKeep: 0.55,
} as const;
export const COYOTE_S = 0.10;
export const JUMP_BUFFER_S = 0.12;
/** Movement that an archetype starts with. */
export const profileOf = (archetype: string): MoveProfile => (archetype === 'tiger' ? 'tiger' : archetype === 'officeChair' ? 'chair' : 'foot');

export interface WheelSpec { /** Wheel centre at rest, metres in the vehicle frame: x right, y up, z back. */ at: Vec3; front: boolean }
export interface TwoWheelSpec {
  /** seconds to follow the steering */ leanS: number; /** metres */ hopM: number; /** degrees on a full-throttle start */ wheelieDeg: number;
  /** rad/s of turning in the air */ airTurn: number; /** m/s of speed lost in one blow that throws the rider */ throwAt: number;
}
/** Holding a slide with the handbrake stores a surge, letting go spends it. The reward for driving these two well. */
export interface SurgeSpec {
  /** slowest slide that counts, m/s */ from: number; /** seconds of sliding for a full charge */ chargeS: number; /** above 0 the charge fills quickly at first and slowly at the end, so that a flick through a bend pays a little */ eager: number; /** smallest charge that gives anything */ least: number;
  /** m/s above the normal top speed */ speed: number; /** m/s^2 */ accel: number; /** seconds until it is spent */ lastS: number; /** radians the nose points into the bend at full steering */ angle: number; /** m/s^2 that bends the path meanwhile */ side: number;
}
export interface VehicleSpec {
  surge: SurgeSpec | null;
  two: TwoWheelSpec | null;
  /** Grip on ice as a share of dry asphalt, for studded tyres; null uses the surface. */ iceGrip: number | null;
  /** Rear grip compared with the front, 0..1.1. */ rearBias: number;
  /** True when passengers judge the driving. */ passengers: boolean;
  /** Height of the lowest solid part. The kick scooter would hang on every stair with its real one. */ colliderClearance: number;
  archetype: ArchetypeKey; twoWheeler: boolean;
  /** metres */ length: number; width: number; height: number; clearance: number; wheelRadius: number;
  massKg: number; /** metres above the ground */ comHeight: number;
  /** Front left, front right, rear left, rear right. Two-wheelers: front, rear. */ wheels: readonly WheelSpec[];
  /** m/s */ maxSpeed: number; reverseSpeed: number;
  /** m/s^2 */ accel: number; brake: number;
  /** Share of the engine force on the front axle, 0..1. */ driveFront: number;
  /** Tyre grip on dry asphalt as a multiple of the wheel load. */ grip: number;
  /** radians */ steerSlow: number; steerFast: number; maxLean: number;
  /** Suspension frequency in Hz and damping ratio. */ rideHz: number; damping: number;
  /** Share of cornering force that rolls the body, 0..1. */ rollInfluence: number;
}
interface Tuning {
  wheelRadius: number; clearance: number; wheelbase: number; track: number; accel: number; brake: number; reverse: number;
  driveFront: number; grip: number; steerSlow: number; steerFast: number; rideHz: number; damping: number; rollInfluence: number; com: number; lean?: number; two?: TwoWheelSpec; ice?: number; rear?: number; passengers?: boolean; solidFrom?: number; surge?: SurgeSpec;
}
const car: Tuning = { wheelRadius: 0.33, clearance: 0.2, wheelbase: 2.8, track: 1.58, accel: 5.2, brake: 9.6, reverse: 8, driveFront: 0.4, grip: 1.08, steerSlow: 34, steerFast: 8, rideHz: 1.3, damping: 0.65, rollInfluence: 0.7, com: 0.5 };
const TUNING: Partial<Record<ArchetypeKey, Tuning>> = {
  sedan: car,
  hatchback: { ...car, wheelRadius: 0.31, wheelbase: 2.5, track: 1.5, driveFront: 0.7, rideHz: 1.4 },
  taxi: { ...car, wheelbase: 2.85 },
  suv: { ...car, wheelRadius: 0.37, clearance: 0.25, wheelbase: 2.8, track: 1.62, accel: 4.9, driveFront: 0.5, rideHz: 1.25, com: 0.62, rollInfluence: 0.6 },
  van: { ...car, wheelRadius: 0.35, clearance: 0.24, wheelbase: 3.1, track: 1.68, accel: 4.2, brake: 9.4, com: 0.72, rollInfluence: 0.55 },
  ambulance: { ...car, wheelRadius: 0.37, clearance: 0.26, wheelbase: 3.4, track: 1.68, accel: 4.6, brake: 9.4, com: 0.8, rollInfluence: 0.5 },
  bus: { ...car, wheelRadius: 0.48, clearance: 0.34, wheelbase: 5.6, track: 2.1, accel: 2.4, brake: 7.5, reverse: 4, driveFront: 0, grip: 0.9, steerSlow: 42, steerFast: 10, rideHz: 1.15, com: 1.05, rollInfluence: 0.9, passengers: true },
  shuttle: { ...car, wheelRadius: 0.42, clearance: 0.3, wheelbase: 4.4, track: 1.95, accel: 2.8, brake: 8, reverse: 5, driveFront: 0, grip: 0.92, steerSlow: 40, steerFast: 10, rideHz: 1.15, com: 0.95, rollInfluence: 0.85, passengers: true },
  patrolCart: { ...car, wheelRadius: 0.24, clearance: 0.16, wheelbase: 1.7, track: 1.08, accel: 4, brake: 9, reverse: 5, driveFront: 0, grip: 0.95, steerSlow: 36, steerFast: 14, rideHz: 2, com: 0.42 },
  resurfacer: { ...car, wheelRadius: 0.4, clearance: 0.22, wheelbase: 2.1, track: 1.7, accel: 1.6, brake: 4, reverse: 2.5, driveFront: 0.5, grip: 1, steerSlow: 40, steerFast: 34, rideHz: 1.8, com: 0.7, rollInfluence: 0.6, ice: 0.2, rear: 0.94, surge: { from: 1.6, chargeS: 1.6, eager: 0, least: 0.3, speed: 3.4, accel: 3.3, lastS: 2.6, angle: 32 * DEG, side: 3 } },
  scooter: { ...car, wheelRadius: 0.24, clearance: 0.16, wheelbase: 1.3, track: 0, accel: 5.5, brake: 9, reverse: 1.5, driveFront: 0, grip: 1.05, steerSlow: 38, steerFast: 11, rideHz: 1.7, damping: 0.8, rollInfluence: 0, com: 0.45, lean: 32, solidFrom: 0.36, two: { leanS: 0.11, hopM: 0.56, wheelieDeg: 16, airTurn: 1.6, throwAt: 7 } },
  kickboard: { ...car, wheelRadius: 0.11, clearance: 0.08, wheelbase: 0.9, track: 0, accel: 3.2, brake: 6, reverse: 1, driveFront: 1, grip: 0.95, steerSlow: 36, steerFast: 14, rideHz: 2.4, damping: 1, rollInfluence: 0, com: 0.35, lean: 25, solidFrom: 0.38, two: { leanS: 0.085, hopM: 0.56, wheelieDeg: 0, airTurn: 4.2, throwAt: 5.5 }, surge: { from: 3.2, chargeS: 0.55, eager: 1.6, least: 0.1, speed: 3.5, accel: 9, lastS: 3.6, angle: 28 * DEG, side: 7.5 } },
};
const specs = new Map<string, VehicleSpec>();
/** Dimensions and handling of a drivable archetype. The vehicle models use the same wheel positions. */
export function vehicleSpec(archetype: string): VehicleSpec {
  const cached = specs.get(archetype);
  if (cached) return cached;
  const key = archetype as ArchetypeKey, base = Object.hasOwn(ARCHETYPES, archetype) ? ARCHETYPES[key] : undefined, t = TUNING[key];
  if (!base || !t || base.kind !== EntityKind.Vehicle) throw new Error(`'${archetype}' is not a drivable vehicle`);
  const [length, width, height] = base.size, z = t.wheelbase / 2, x = t.track / 2, y = t.wheelRadius;
  const wheels: WheelSpec[] = t.lean !== undefined
    ? [{ at: { x: 0, y, z: -z }, front: true }, { at: { x: 0, y, z }, front: false }]
    : [{ at: { x: -x, y, z: -z }, front: true }, { at: { x, y, z: -z }, front: true }, { at: { x: -x, y, z }, front: false }, { at: { x, y, z }, front: false }];
  const spec: VehicleSpec = {
    surge: t.surge ?? null, two: t.two ?? null, iceGrip: t.ice ?? null, rearBias: t.rear ?? 1.04, passengers: t.passengers ?? false, colliderClearance: t.solidFrom ?? t.clearance,
    archetype: key, twoWheeler: t.lean !== undefined, length, width, height, clearance: t.clearance, wheelRadius: t.wheelRadius,
    massKg: base.massKg, comHeight: t.com, wheels, maxSpeed: base.maxSpeed, reverseSpeed: t.reverse, accel: t.accel, brake: t.brake,
    driveFront: t.driveFront, grip: t.grip, steerSlow: t.steerSlow * DEG, steerFast: t.steerFast * DEG, maxLean: (t.lean ?? 0) * DEG,
    rideHz: t.rideHz, damping: t.damping, rollInfluence: t.rollInfluence,
  };
  specs.set(archetype, spec);
  return spec;
}
