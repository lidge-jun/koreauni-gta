import { ARCHETYPES, type ArchetypeKey } from '../contracts/archetypes.ts';
import type { EntityId, EntityState } from '../contracts/entity.ts';
import type { Services } from '../contracts/loop.ts';
import type { RideFeel } from '../contracts/physics.ts';

export type RideKind = 'foot' | 'car' | 'scooter' | 'tiger' | 'skate' | 'chair';
export type RideGear = 'R' | 'N' | '1' | '2' | '3' | '4' | '5' | '6';
export type DamageLevel = 'none' | 'light' | 'medium' | 'heavy';

export interface VehicleDamageSnapshot {
  readonly engine?: number;
  readonly worst?: number;
  readonly stage?: number;
}

interface VehicleTelemetryLike {
  readonly speed: number;
  readonly rpm: number;
  readonly feel: Readonly<RideFeel>;
  readonly gearShown?: number;
  readonly damage?: VehicleDamageSnapshot;
}

export interface Ride {
  kind: RideKind;
  /** The thing under the player, or null on foot. */
  id: EntityId | null;
  /** Name for the player. */
  label: string;
  /** m/s */
  speed: number;
  /** m/s */
  top: number;
  feel: Readonly<RideFeel> | null;
  /** It has an engine and a radio. */
  engine: boolean;
  /** Signed forward speed in m/s (negative when reversing). */
  forwardSpeed?: number;
  /** 0..1 normalized engine RPM or acceleration load. */
  rpm?: number;
  /** 6-speed gear badge (R / N / 1..6). */
  gear?: RideGear;
  /** 0..1 normalized body damage ratio. */
  damage?: number;
  /** Understated body damage warning tier. */
  damageLevel?: DamageLevel;
  /** True while actively drifting at speed. */
  drifting?: boolean;
}

const TWO_WHEELS = new Set(['scooter', 'kickboard']);
const GEAR_THRESHOLDS = [0.17, 0.30, 0.45, 0.62, 0.81] as const;
const GEAR_BANDS: readonly (readonly [number, number])[] = [
  [0, 0.17],
  [0.11, 0.30],
  [0.24, 0.45],
  [0.38, 0.62],
  [0.55, 0.81],
  [0.74, 1.04],
];

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Pure part of rideOf: what an archetype and a way of moving mean for keys and dials. */
export function kindOfRide(archetype: string | null, profile: string | null, engine: boolean): RideKind {
  if (engine) return TWO_WHEELS.has(archetype ?? '') ? 'scooter' : 'car';
  if (archetype === null) return profile === 'skate' ? 'skate' : 'foot';
  return archetype === 'tiger' || profile === 'tiger' ? 'tiger' : profile === 'skate' ? 'skate' : 'chair';
}

/** Computes the 6-speed gear badge (R / N / 1..6) from speed, top speed, reverse motion, and ride feel. */
export function gearOfRide(
  speed: number,
  top: number,
  feel: Readonly<RideFeel> | null,
  forwardSpeed?: number,
  gearShown?: number,
): RideGear {
  if (gearShown !== undefined && Number.isFinite(gearShown)) {
    if (gearShown < 0) return 'R';
    if (gearShown === 0) return 'N';
    return String(clamp(Math.round(gearShown), 1, 6)) as RideGear;
  }
  const absSpeed = Math.max(0, Number.isFinite(speed) ? speed : 0);
  const signed = forwardSpeed !== undefined && Number.isFinite(forwardSpeed) ? forwardSpeed : undefined;
  if (signed !== undefined && (signed < -0.35 || (signed < -0.15 && (feel?.accelAhead ?? 0) < -0.4))) return 'R';
  if (absSpeed < 0.35 && Math.abs(feel?.accelAhead ?? 0) < 0.6) return 'N';
  const share = absSpeed / Math.max(1, Number.isFinite(top) ? top : 1);
  for (let i = 0; i < GEAR_THRESHOLDS.length; i++) {
    if (share < GEAR_THRESHOLDS[i]!) return String(i + 1) as RideGear;
  }
  return '6';
}

/** Computes a 0..1 RPM / acceleration gauge value for engine and non-engine rides alike. */
export function rpmOfRide(
  speed: number,
  top: number,
  feel: Readonly<RideFeel> | null,
  gear: RideGear,
  engineRpm?: number,
): number {
  const surgeBoost = clamp(feel?.surge ?? 0, 0, 1) * 0.08;
  if (engineRpm !== undefined && Number.isFinite(engineRpm)) {
    return clamp(engineRpm + surgeBoost, 0, 1);
  }
  const absSpeed = Math.max(0, Number.isFinite(speed) ? speed : 0);
  const safeTop = Math.max(1, Number.isFinite(top) ? top : 1);
  const accel = feel?.accelAhead ?? 0;
  if (gear === 'N') return clamp(0.1 + Math.max(0, accel) * 0.05, 0, 0.45);
  if (gear === 'R') return clamp(0.22 + (absSpeed / Math.max(4, safeTop * 0.35)) * 0.64, 0.2, 0.94);
  const idx = clamp(Number(gear) - 1, 0, GEAR_BANDS.length - 1);
  const [lo, hi] = GEAR_BANDS[idx]!;
  const share = absSpeed / safeTop;
  const bandT = clamp((share - lo) / Math.max(0.05, hi - lo), 0, 1);
  const accelKick = clamp(accel * 0.025, -0.08, 0.12) + surgeBoost;
  return clamp(0.24 + bandT * 0.72 + accelKick, 0.14, 1);
}

/** True when the current ride is actively sliding/drifting at speed. */
export function isDriftingRide(r: Pick<Ride, 'kind' | 'engine' | 'speed' | 'feel'>): boolean {
  if (r.kind === 'foot' || !r.feel) return false;
  return r.speed > 4.2 && (r.feel.state === 'slide' || r.feel.slide > 0.38);
}

/** Summarizes vehicle body/engine damage and recent crash shock into a normalized ratio and understated warning tier. */
export function damageOfRide(
  health: number | null,
  maxHealth: number | null,
  vehicleDamage?: VehicleDamageSnapshot | null,
  feel?: Readonly<RideFeel> | null,
): { ratio: number; level: DamageLevel } {
  const engineLoss = vehicleDamage?.engine !== undefined && Number.isFinite(vehicleDamage.engine)
    ? 1 - clamp(vehicleDamage.engine, 0, 1)
    : 0;
  const bodyWorst = vehicleDamage?.worst !== undefined && Number.isFinite(vehicleDamage.worst)
    ? clamp(vehicleDamage.worst, 0, 1)
    : 0;
  const hpLoss = health !== null && maxHealth !== null && maxHealth > 0 && Number.isFinite(health) && Number.isFinite(maxHealth)
    ? 1 - clamp(health / maxHealth, 0, 1)
    : 0;
  const shockLoss = feel && Number.isFinite(feel.shock) && feel.shock >= 3.2
    ? clamp((feel.shock - 2.4) / 10, 0, 0.48)
    : 0;
  const ratio = clamp(Math.max(engineLoss, bodyWorst, hpLoss, shockLoss), 0, 1);
  const stage = vehicleDamage?.stage ?? 0;
  const level: DamageLevel = stage >= 3 || ratio >= 0.65
    ? 'heavy'
    : stage === 2 || ratio >= 0.35
      ? 'medium'
      : stage === 1 || ratio >= 0.14
        ? 'light'
        : 'none';
  return { ratio, level };
}

/** What the player is moving with right now. */
export function rideOf(s: Services, me: Readonly<EntityState>): Ride {
  const v = me.vehicle === null ? null : s.entities.get(me.vehicle);
  const car = (v ? s.physics.vehicle(v.id) : null) as VehicleTelemetryLike | null;
  const body = car ? null : s.physics.character(v?.id ?? me.id);
  const a = v ? ARCHETYPES[v.archetype as ArchetypeKey] : null;
  const q = (v ?? me).velocity;
  const kind = kindOfRide(v?.archetype ?? null, body?.profile ?? null, car !== null);
  const speed = Math.hypot(q.x, q.z);
  const top = a?.maxSpeed ?? (kind === 'skate' ? 11 : 7.2);
  const feel = car?.feel ?? body?.feel ?? null;
  const engine = car !== null;
  const forwardSpeed = car !== null ? car.speed : speed;
  const gear = gearOfRide(speed, top, feel, forwardSpeed, car?.gearShown);
  const rpm = rpmOfRide(speed, top, feel, gear, car?.rpm);
  const dmg = v ? damageOfRide(v.health, v.maxHealth, car?.damage ?? null, feel) : { ratio: 0, level: 'none' as DamageLevel };
  const drifting = isDriftingRide({ kind, engine, speed, feel });
  return {
    kind,
    id: v?.id ?? null,
    label: a?.label ?? (kind === 'skate' ? '스케이트' : '도보'),
    speed,
    top,
    feel,
    engine,
    forwardSpeed,
    rpm,
    gear,
    damage: dmg.ratio,
    damageLevel: dmg.level,
    drifting,
  };
}
