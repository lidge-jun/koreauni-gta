/**
 * Placements and pure rules of the independent GameModule 'campus_living_fx':
 *   1. steam over 3 snack stalls and in front of 5 restaurants (참살이길 · 안암오거리 · 고대앞)
 *   2. ginkgo and maple leaves that whirl up behind a running player or the vehicle the player drives
 *   3. water of the fountain in 중앙광장 and two fine lawn sprinklers in front of 본관
 *
 * Every coordinate was checked against public/data/world.json; tests/places/campus_living_fx.test.ts repeats the checks.
 */
import type { EnvironmentPort } from '../../contracts/environment.ts';

export const MODULE_NAME = 'campus_living_fx';

/** Ceiling for the whole module. It owns three instanced meshes: steam, leaf_wake, plaza_mist. */
export const MAX_DRAW_CALLS = 4;
/** Nothing is drawn beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 110;
/** Steam and water fade out over the last metres before CULL_DISTANCE_M. */
export const CULL_FADE_M = 20;

// ---- numbers

/** The value itself when it is a finite number, otherwise the fallback. */
export const finite = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
export const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);
export const smooth01 = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Deterministic [0, 1) from an integer. */
export function hashUnit(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
/** 1 up close, 0 from CULL_DISTANCE_M on. */
export const nearness = (x: number, z: number, cameraX: number, cameraZ: number): number =>
  clamp01((CULL_DISTANCE_M - Math.hypot(x - cameraX, z - cameraZ)) / CULL_FADE_M);

// ---- sky

export interface Sky { /** 0..1 */ night: number; /** 0..1 */ rain: number }

/** Night and rain as safe numbers. 'storm' is not part of the Weather contract yet; it counts as full rain, because nothing ramps a value up for it. */
export function readSky(env: Pick<EnvironmentPort, 'night' | 'rain' | 'weather'>, out: Sky): Sky {
  out.night = clamp01(finite(env.night, 0));
  out.rain = (env.weather as string) === 'storm' ? 1 : clamp01(finite(env.rain, 0));
  return out;
}

// ---- 1. steam

/** Where steam leaves a stall or a shop front. */
export interface SteamSite {
  readonly id: string;
  readonly label: string;
  readonly kind: 'stall' | 'restaurant';
  /** Stall: id of its spot in gameplay/world_interactions/catalog.ts. Restaurant: id of its place in world.json. */
  readonly ref: string;
  readonly x: number;
  readonly z: number;
  /** Direction the steam leans to, away from cart or wall: (sin yaw, cos yaw). */
  readonly yaw: number;
  /** Raised pavement above the terrain, metres. The world query does not know it. */
  readonly lift: number;
  /** Outlet above the pavement, metres: hot plate of a cart, or vent over a shop door. */
  readonly height: number;
}

/**
 * The spots in the catalogue are where a customer stands. Steam comes from the hot plate of the cart itself, half a metre in front of
 * its middle, so that it rises past the edge of the canopy.
 */
export const STEAM_SITES: readonly SteamSite[] = [
  { id: 'steam_bungeo_ogeori', label: '안암오거리 붕어빵', kind: 'stall', ref: 'stall.bungeo_ogeori', x: -415.24, z: 538.79, yaw: 1.569, lift: 0.13, height: 1.02 },
  { id: 'steam_bungeo_godaeap', label: '고대앞 붕어빵', kind: 'stall', ref: 'stall.bungeo_godaeap', x: 83.46, z: 36.08, yaw: 1.244, lift: 0, height: 1.02 },
  { id: 'steam_hotteok_chamsari', label: '참살이길 씨앗호떡', kind: 'stall', ref: 'stall.hotteok_chamsari', x: -417.12, z: 478.47, yaw: 1.604, lift: 0.13, height: 1.02 },
  { id: 'steam_udon_chamsari', label: '마루가메제면', kind: 'restaurant', ref: '385183a5-8d3f-4ebd-8a2c-980e0f15422d', x: -423.85, z: 305.3, yaw: 1.575, lift: 0.13, height: 2.15 },
  { id: 'steam_budae_chamsari', label: '놀부부대찌개철판구이', kind: 'restaurant', ref: '1934148899', x: -420.55, z: 401.95, yaw: 1.571, lift: 0.13, height: 2.15 },
  { id: 'steam_tteokbokki_chamsari', label: '유자유 김치떡볶이', kind: 'restaurant', ref: '13946920717', x: -417.95, z: 464.88, yaw: 1.571, lift: 0.13, height: 2.15 },
  { id: 'steam_jjigae_godaeap', label: '고대로찌개집', kind: 'restaurant', ref: '13854682487', x: 77.02, z: 4.15, yaw: -2.09, lift: 0, height: 2.15 },
  { id: 'steam_gukbap_godaeap', label: '국밥대학', kind: 'restaurant', ref: '13854682509', x: 114.2, z: -59.68, yaw: -2.24, lift: 0.13, height: 2.15 },
];
export const PUFFS_PER_SITE = 11;
export const MAX_STEAM = STEAM_SITES.length * PUFFS_PER_SITE;

/** 0..1 how warm the light of the shops colours the steam. */
export const steamWarmth = (sky: Sky): number => smooth01(0.2, 0.8, sky.night);
/** Opacity of a fresh puff: faint by day and in rain, clearly visible in the evening. */
export const steamOpacity = (sky: Sky): number => (0.15 + 0.17 * steamWarmth(sky)) * (1 - 0.45 * sky.rain);

// ---- 2. leaves

export const MAX_WAKE_LEAVES = 96;
/** From this horizontal speed on leaves are stirred up, m/s. */
export const WAKE_MIN_SPEED = 3.2;
/** One leaf is back on the ground after this time, seconds. */
export const WAKE_LIFE_S = 2.2;
/** Soaked leaves stick to the road from this strength of rain on. */
export const WAKE_RAIN_LIMIT = 0.5;

/** Leaves per second behind a runner or a vehicle. The pool holds MAX_WAKE_LEAVES / WAKE_LIFE_S = 43.6 a second. */
export function wakeRate(speed: number, vehicle: boolean, rain: number): number {
  if (!(speed >= WAKE_MIN_SPEED) || !(rain < WAKE_RAIN_LIMIT)) return 0;
  const over = speed - WAKE_MIN_SPEED;
  return Math.min(43, vehicle ? 24 + over * 1.6 : 10 + over * 4.5) * (1 - 0.7 * (rain / WAKE_RAIN_LIMIT));
}

// ---- 3. water

export interface MistSite {
  readonly id: string;
  readonly label: string;
  readonly kind: 'fountain' | 'sprinkler';
  readonly x: number;
  readonly z: number;
  /** Ground where the world query has none: 중앙광장 is a hole in the terrain that only the floors of 'campus' fill, metres. */
  readonly y: number;
}
/** The fountain stands on the origin of the plaza model. Its jets rise from the ring drain at JET_RING_M. */
export const MIST_SITES: readonly MistSite[] = [
  { id: 'mist_plaza_fountain', label: '중앙광장 분수', kind: 'fountain', x: -29.499, z: -28.495, y: 1.4 },
  { id: 'mist_lawn_east', label: '본관 앞 동쪽 잔디', kind: 'sprinkler', x: -96, z: -108, y: 8.77 },
  { id: 'mist_lawn_west', label: '본관 앞 서쪽 잔디', kind: 'sprinkler', x: -144.5, z: -119.5, y: 10.68 },
];
/** Radius of the ring drain in the paving of the fountain, metres. */
export const JET_RING_M = 3.05;
/** Water never comes down farther than this from the middle of its site, metres. */
export const MIST_REACH_M = 4.4;
export const MIST_NIGHT_LIMIT = 0.7;
export const MIST_RAIN_LIMIT = 0.3;

/** 0..1 pressure of the water. Zero from MIST_NIGHT_LIMIT and from MIST_RAIN_LIMIT on. */
export const mistStrength = (sky: Sky): number =>
  (1 - smooth01(0.45, MIST_NIGHT_LIMIT, sky.night)) * (1 - smooth01(0.08, MIST_RAIN_LIMIT, sky.rain));
