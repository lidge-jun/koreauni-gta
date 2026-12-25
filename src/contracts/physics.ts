import type { EntityId } from './entity.ts';
import type { Vec3 } from './math.ts';
import type { Surface } from './world.ts';

/** World gravity for bodies and vehicles. Characters integrate CHARACTER_GRAVITY themselves. m/s^2 */
export const WORLD_GRAVITY = 9.81;
export const CHARACTER_GRAVITY = 22;

export interface VehicleInput { /** 0..1 */ throttle: number; /** 0..1, reverses when stopped */ brake: number; /** -1 left .. 1 right */ steer: number; handbrake: boolean; /** Bunny hop, two-wheelers only. */ hop?: boolean }
export interface WheelState { contact: boolean; surface: Surface; /** radians, grows when rolling forward */ spin: number; /** radians */ steer: number; /** wheel height relative to rest, metres */ suspension: number; /** 0..1 */ slip: number }
export type RideState = 'ground' | 'air' | 'slide' | 'wheelie' | 'down';
/** What animation, camera and sound need to know about anything that moves. Read only outside src/physics. */
export interface RideFeel {
  readonly state: RideState;
  /** radians, positive to the left */ readonly lean: number;
  /** radians above the ground slope, positive nose up */ readonly wheelie: number;
  /** seconds since the last contact, 0 on the ground */ readonly airS: number;
  /** m/s of speed lost to the last landing or crash; fades within about half a second */ readonly shock: number;
  /** 0..1 skidding tyres, claws or blades */ readonly slide: number;
  /** m/s^2 along the body, smoothed; positive when speeding up */ readonly accelAhead: number;
  /** m/s^2, smoothed; positive to the right */ readonly accelSide: number;
  /** 0..1 position in the current stride, push or skating stroke */ readonly stride: number;
  /** strides per second, 0 while gliding or in the air */ readonly strideHz: number;
  /** 0..1 how close it is to tipping over */ readonly tip: number;
  /** 0..1 surge stored by holding a slide; released with the handbrake */ readonly charge: number;
  /** 0..1 surge being spent, for sparks, field of view and sound */ readonly surge: number;
  /** 0..1 how the passengers feel about the driving; only buses use it, 1 elsewhere */ readonly comfort: number;
}
/** Set when a ride throws its rider. The owner of the player ends the ride and gives the player this velocity. */
export interface Thrown { readonly tick: number; readonly impact: number; readonly velocity: Readonly<{ x: number; y: number; z: number }> }
export interface VehicleController {
  readonly id: EntityId;
  setInput(i: Readonly<VehicleInput>): void;
  /** Signed forward speed, m/s. */ readonly speed: number;
  /** 0..1 of the usable engine range, for sound. */ readonly rpm: number;
  readonly wheels: readonly Readonly<WheelState>[];
  readonly feel: Readonly<RideFeel>;
  readonly thrown: Readonly<Thrown> | null;
  teleport(p: Vec3, yaw: number): void;
}
export type MoveProfile = 'foot' | 'tiger' | 'skate' | 'chair';
export interface CharacterInput { /** World axes, length <= 1. */ moveX: number; moveZ: number; sprint: boolean; jump: boolean; crouch: boolean }
export interface CharacterController {
  readonly id: EntityId;
  setInput(i: Readonly<CharacterInput>): void;
  setProfile(p: MoveProfile): void;
  readonly profile: MoveProfile;
  readonly grounded: boolean; readonly surface: Surface; readonly velocity: Readonly<Vec3>;
  /** 0..1 */ readonly stamina: number;
  readonly feel: Readonly<RideFeel>;
  readonly thrown: Readonly<Thrown> | null;
  /** Downward speed at the last landing, m/s. */ readonly landingSpeed: number;
  teleport(p: Vec3, yaw: number): void;
}
export type ColliderSpec =
  | { shape: 'box'; half: Vec3 }
  | { shape: 'capsule'; halfHeight: number; radius: number }
  | { shape: 'trimesh'; vertices: Float32Array; indices: Uint32Array };
export interface RayHit { point: Vec3; normal: Vec3; distance: number; entity: EntityId | null; surface: Surface }

/** Entity positions of characters, vehicles and proxies are at ground level; addStatic and addDynamic place the centre of the shape. */
export interface PhysicsPort {
  createVehicle(id: EntityId, archetype: string, p: Vec3, yaw: number): VehicleController;
  createCharacter(id: EntityId, p: Vec3, yaw: number): CharacterController;
  vehicle(id: EntityId): VehicleController | null;
  character(id: EntityId): CharacterController | null;
  remove(id: EntityId): void;
  addStatic(owner: string, c: ColliderSpec, p: Vec3, yaw: number, s: Surface): number;
  addDynamic(id: EntityId, c: ColliderSpec, p: Vec3, massKg: number, s: Surface): void;
  /** Kinematic body that follows an entity owned by the simulation. */
  addProxy(id: EntityId, c: ColliderSpec): void;
  removeOwner(owner: string): void;
  raycast(o: Vec3, d: Vec3, max: number, ignore?: EntityId): RayHit | null;
  /** Distance a sphere can travel before touching something, up to max. Used by the camera. */
  sphereCast(o: Vec3, d: Vec3, radius: number, max: number, ignore?: EntityId): number;
  /** kg m/s */ impulse(id: EntityId, j: Vec3, at?: Vec3): void;
}
