import type { EnvironmentPort } from '../../contracts/environment.ts';
import type { PlaceRegistry } from '../../contracts/place.ts';
import type { BuildingInfo, FloorSpec, WorldQuery } from '../../contracts/world.ts';
import { LANDMARKS } from '../../world/landmarks.ts';

/** Strict 60 FPS budgets shared across all atmospheric effects. */
export const CAMERA_RADIUS = 50;
export const RIPPLE_RADIUS = 35;
export const MAX_LEAVES = 320;
export const MAX_GINKGO_LEAVES = 192;
export const MAX_MAPLE_LEAVES = MAX_LEAVES - MAX_GINKGO_LEAVES;
export const MAX_RIPPLES = 96;
export const MAX_UMBRELLAS = 96;
export const MAX_FOG_CARDS = 48;
export const MAX_SNOWFLAKES = 260;
/** Total draw call ceiling: ginkgo (1) + maple (1) + ripples (1) + umbrellas (1) + dawn fog (1) + snow (1). */
export const MAX_DRAW_CALLS = 6;

/** Rain level above which ground ripples and pedestrian umbrellas activate. */
export const RAIN_EFFECT_THRESHOLD = 0.15;

/** Dawn low-ground fog time window: 05:00 (300m) through 07:30 (450m). */
export const DAWN_START_MIN = 5 * 60;
export const DAWN_END_MIN = 7 * 60 + 30;

/** Open-air floor ceiling sentinel from src/world/world.ts. */
const OPEN_AIR_CEILING = 500;
/** Main gate outline surrounds open archway space; only its pillars are solid. */
const OPEN_GATE_BUILDING_ID = '944932586';

export type AtmosphereSeason = 'autumn' | 'winter' | 'spring' | 'summer';

export interface LeafZone {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** 0..1 share of ginkgo leaves; remainder are maple leaves. */
  readonly ginkgoShare: number;
}

export interface FogZone {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly density: number;
}

/** Curated Anam campus & Chamsari-gil autumn foliage corridors. */
export const ANAM_LEAF_ZONES: readonly LeafZone[] = [
  { id: 'mainGate', x: LANDMARKS.mainGate.x, z: LANDMARKS.mainGate.z, radius: 34, ginkgoShare: 0.72 },
  { id: 'centralPlaza', x: LANDMARKS.centralPlaza.x, z: LANDMARKS.centralPlaza.z, radius: 46, ginkgoShare: 0.58 },
  { id: 'mainHall', x: LANDMARKS.mainHall.x, z: LANDMARKS.mainHall.z, radius: 40, ginkgoShare: 0.45 },
  { id: 'chamsari', x: LANDMARKS.chamsari.x, z: LANDMARKS.chamsari.z, radius: 44, ginkgoShare: 0.78 },
  { id: 'sciencePlaza', x: LANDMARKS.sciencePlaza.x, z: LANDMARKS.sciencePlaza.z, radius: 40, ginkgoShare: 0.62 },
  { id: 'hanaSquare', x: LANDMARKS.hanaSquare.x, z: LANDMARKS.hanaSquare.z, radius: 36, ginkgoShare: 0.5 },
];

/** Curated campus lawns and Anam Hospital hill pockets for 05:00-07:30 low ground fog. */
export const ANAM_FOG_ZONES: readonly FogZone[] = [
  { id: 'centralPlazaLawn', x: LANDMARKS.centralPlaza.x, z: LANDMARKS.centralPlaza.z, radius: 40, density: 1.0 },
  { id: 'mainHallLawn', x: LANDMARKS.mainHall.x, z: LANDMARKS.mainHall.z, radius: 36, density: 0.9 },
  { id: 'hospitalHillMain', x: LANDMARKS.hospitalRespawn.x, z: LANDMARKS.hospitalRespawn.z, radius: 52, density: 1.0 },
  { id: 'hospitalHillUpper', x: LANDMARKS.hospitalRespawn.x - 28, z: LANDMARKS.hospitalRespawn.z - 34, radius: 46, density: 0.95 },
  { id: 'hospitalHillLower', x: LANDMARKS.ambulanceBay.x + 18, z: LANDMARKS.ambulanceBay.z + 32, radius: 42, density: 0.85 },
  { id: 'sciencePlazaLawn', x: LANDMARKS.sciencePlaza.x, z: LANDMARKS.sciencePlaza.z, radius: 36, density: 0.85 },
  { id: 'hanaSquareLawn', x: LANDMARKS.hanaSquare.x, z: LANDMARKS.hanaSquare.z, radius: 34, density: 0.8 },
];

export const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);

export const smoothstep01 = (edge0: number, edge1: number, x: number): number => {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

/** Deterministic integer hash -> [0, 1). */
export const hashUnit = (n: number): number => {
  let h = Math.imul((n | 0) ^ ((n | 0) >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/**
 * 0..1 intensity of dawn low-altitude ground fog.
 * Strictly active only between 05:00 (300m) and 07:30 (450m), with smooth 25-minute ramps at each end.
 */
export function dawnFogFactor(clockMinutes: number): number {
  const m = ((clockMinutes % 1440) + 1440) % 1440;
  if (m < DAWN_START_MIN || m > DAWN_END_MIN) return 0;
  const fadeIn = smoothstep01(DAWN_START_MIN, DAWN_START_MIN + 25, m);
  const fadeOut = 1 - smoothstep01(DAWN_END_MIN - 25, DAWN_END_MIN, m);
  return clamp01(fadeIn * fadeOut);
}

export interface SnowConditions {
  readonly season: AtmosphereSeason;
  /** Optional explicit snow intensity override (0..1); null = automatic. */
  readonly snowOverride: number | null;
  /** Optional temperature override in Celsius; null = inferred from clock and season. */
  readonly temperatureC: number | null;
}

/**
 * Computes snowflake intensity (0..1) without conflicting with the existing rain shader.
 * Activates on:
 *  - explicit snow override / `env.snow` / `env.weather === 'snow'`
 *  - winter season when not raining (`rain <= 0.15`)
 *  - cold night / cold temperature (`temperatureC <= 1` or late cloudy night 22:00-05:30 with `night > 0.6` and `rain <= 0.15`)
 */
export function computeSnowIntensity(
  env: Pick<EnvironmentPort, 'clockMinutes' | 'night' | 'weather' | 'rain'> & { readonly snow?: number },
  cond: SnowConditions,
): number {
  if (cond.snowOverride !== null) return clamp01(cond.snowOverride);
  if (typeof env.snow === 'number' && Number.isFinite(env.snow) && env.snow > 0) return clamp01(env.snow);
  if ((env.weather as string) === 'snow') return 1;
  // Never overlap ambient snowfall with active rain so the existing Rain shader runs cleanly without clash.
  if (env.rain > RAIN_EFFECT_THRESHOLD) return 0;

  const m = ((env.clockMinutes % 1440) + 1440) % 1440;
  const isLateColdHour = m < 5 * 60 + 30 || m >= 22 * 60;

  if (cond.temperatureC !== null) {
    if (cond.temperatureC > 1) return 0;
    const coldness = clamp01((1.5 - cond.temperatureC) / 5);
    const skyBoost = env.weather === 'cloudy' ? 1.0 : env.night > 0.5 ? 0.65 : 0.45;
    return clamp01(coldness * skyBoost);
  }

  if (cond.season === 'winter') {
    if (env.weather === 'cloudy') return 0.85;
    if (env.night > 0.5 || isLateColdHour) return 0.55;
    return 0.35;
  }

  // Default autumn/general world: cold cloudy late night (22:00-05:30) produces light first-snow flurries.
  if (env.weather === 'cloudy' && env.night >= 0.6 && isLateColdHour) {
    return clamp01(0.55 * smoothstep01(0.55, 0.9, env.night));
  }

  return 0;
}

/** Point-in-polygon check for floor rings (2D XZ). */
export function pointInRing(x: number, z: number, ring: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0], zi = ring[i]![1];
    const xj = ring[j]![0], zj = ring[j]![1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** True when (x, y, z) lies under a registered indoor floor ceiling or inside a building footprint. */
export function isIndoorPosition(
  world: WorldQuery,
  places: PlaceRegistry | null | undefined,
  x: number,
  y: number,
  z: number,
  tags?: ReadonlySet<string>,
): boolean {
  if (tags?.has('indoor')) return true;

  const hit = world.ground(x, z, y + 0.5);
  if (hit && (hit.surface === 'indoor' || hit.surface === 'ice')) return true;

  // Check registered place floors that have a real roof/ceiling below OPEN_AIR_CEILING.
  if (places) {
    for (const place of places.all()) {
      const dx = x - place.center.x, dz = z - place.center.z;
      const maxR = Math.max(place.activeRadius, 80);
      if (dx * dx + dz * dz > maxR * maxR) continue;
      for (const floor of place.floors as readonly FloorSpec[]) {
        if (floor.ceilingY >= OPEN_AIR_CEILING) continue;
        if (y >= floor.y - 0.5 && y < floor.ceilingY && pointInRing(x, z, floor.ring)) return true;
      }
    }
  }

  // Check city/place building footprint when standing below its roof height.
  const bldg: BuildingInfo | null = world.buildingAt(x, z);
  if (bldg && (bldg.id as string) !== OPEN_GATE_BUILDING_ID && y < bldg.roofY - 0.5) return true;

  return false;
}
