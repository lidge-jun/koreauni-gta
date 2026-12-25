/**
 * Placements and pure rules of the independent GameModule 'weather_life':
 *   1. 22 rain puddles on open paving (중앙광장 · 본관 앞 · 민주광장 · 참살이길 · 안암로)
 *   2. 10 umbrella stands with a small rain hood beside real entrances
 *      (정문 · 중앙도서관 · LG-POSCO경영관 · 안암병원 · 하나스퀘어)
 *   3. five zones along the campus axis where petals and ginkgo leaves drift more densely
 *
 * Every coordinate was checked against public/data/world.json; tests/places/weather_life.test.ts repeats the checks.
 */
import type { EnvironmentPort } from '../../contracts/environment.ts';

export const MODULE_NAME = 'weather_life';

/** Draw calls of the whole module: puddles, drifting particles, stands, umbrellas. */
export const MAX_DRAW_CALLS = 4;
/** Puddles, stands and umbrellas are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 120;
/** Over the last metres before CULL_DISTANCE_M puddles fade out. */
export const CULL_FADE_M = 20;
/** Gap between the drawn paving and the water film, metres. */
export const PUDDLE_OFFSET_M = 0.035;
/** Petals, leaves and mist live inside this horizontal distance from the player, metres. */
export const DRIFT_RADIUS_M = 45;
export const MAX_DRIFT = 240;

/** Steady rain fills a puddle in this time, seconds. */
export const PUDDLE_FILL_S = 14;
/** Afterwards it dries in this time while the streets are still wet, seconds. */
export const PUDDLE_DRY_S = 45;
/** Once the environment reports dry ground the rest goes in this time, seconds. */
export const PUDDLE_LAST_DRY_S = 8;

/** Shortest time between two weather notices, seconds. */
export const TOAST_COOLDOWN_S = 120;
/** The weather has to hold this long before it is announced, so a photo preset does not trigger a notice. */
export const TOAST_SETTLE_S = 2.5;

export type PuddleZone = 'central_plaza' | 'main_hall' | 'minju' | 'chamsari' | 'anam_ro';

export interface PuddleSite {
  readonly id: string;
  readonly zone: PuddleZone;
  readonly x: number;
  readonly z: number;
  /** radians about y */
  readonly yaw: number;
  /** half length and half width, metres */
  readonly halfL: number;
  readonly halfW: number;
  /** Drawn paving above the terrain, metres: raised sidewalks are 0.13, less at crossings. The world query only knows the terrain. */
  readonly lift: number;
}

export const PUDDLE_SITES: readonly PuddleSite[] = [
  { id: 'puddle_cp_gate', zone: 'central_plaza', x: 6.0, z: -19.0, yaw: 0.8, halfL: 1.6, halfW: 1.0, lift: 0 },
  { id: 'puddle_cp_south', zone: 'central_plaza', x: -30.0, z: 31.0, yaw: 0, halfL: 1.7, halfW: 1.05, lift: 0 },
  { id: 'puddle_cp_west', zone: 'central_plaza', x: -38.0, z: 1.0, yaw: 0, halfL: 1.4, halfW: 0.9, lift: 0 },
  { id: 'puddle_cp_samsung', zone: 'central_plaza', x: 4.0, z: -101.0, yaw: 0.8, halfL: 1.7, halfW: 1.0, lift: 0 },
  { id: 'puddle_cp_north', zone: 'central_plaza', x: -84.0, z: -90.0, yaw: 0.8, halfL: 1.5, halfW: 1.05, lift: 0 },

  { id: 'puddle_mh_axis', zone: 'main_hall', x: -127.4, z: -111.5, yaw: 0.8, halfL: 1.4, halfW: 0.9, lift: 0 },
  { id: 'puddle_mh_south', zone: 'main_hall', x: -140.7, z: -98.2, yaw: 0.8, halfL: 1.5, halfW: 0.95, lift: 0 },
  { id: 'puddle_mh_east', zone: 'main_hall', x: -116.2, z: -126.9, yaw: 0.8, halfL: 1.45, halfW: 0.9, lift: 0 },
  { id: 'puddle_mh_road', zone: 'main_hall', x: -110.0, z: -131.0, yaw: 1.6, halfL: 1.3, halfW: 0.85, lift: 0 },

  { id: 'puddle_mj_hall', zone: 'minju', x: -107.6, z: 122.0, yaw: 0, halfL: 1.7, halfW: 1.1, lift: 0 },
  { id: 'puddle_mj_north', zone: 'minju', x: -95.6, z: 81.2, yaw: 0, halfL: 1.5, halfW: 1.0, lift: 0 },
  { id: 'puddle_mj_east', zone: 'minju', x: -70.4, z: 120.8, yaw: 0.8, halfL: 1.6, halfW: 1.0, lift: 0 },
  { id: 'puddle_mj_west', zone: 'minju', x: -132.8, z: 116.0, yaw: 0.8, halfL: 1.55, halfW: 1.05, lift: 0 },

  { id: 'puddle_cs_station', zone: 'chamsari', x: -422.0, z: 299.9, yaw: 1.61, halfL: 1.1, halfW: 0.6, lift: 0.13 },
  { id: 'puddle_cs_north', zone: 'chamsari', x: -412.5, z: 340.2, yaw: 1.6, halfL: 1.15, halfW: 0.6, lift: 0.13 },
  { id: 'puddle_cs_food', zone: 'chamsari', x: -420.0, z: 376.3, yaw: 1.6, halfL: 1.05, halfW: 0.55, lift: 0.13 },
  { id: 'puddle_cs_middle', zone: 'chamsari', x: -409.6, z: 411.8, yaw: 1.61, halfL: 1.15, halfW: 0.6, lift: 0.13 },
  { id: 'puddle_cs_south', zone: 'chamsari', x: -415.7, z: 489.4, yaw: 1.6, halfL: 1.1, halfW: 0.6, lift: 0.13 },

  { id: 'puddle_ar_gate', zone: 'anam_ro', x: -2.0, z: 40.8, yaw: 0.91, halfL: 1.3, halfW: 0.75, lift: 0.13 },
  { id: 'puddle_ar_east', zone: 'anam_ro', x: 132.1, z: -90.5, yaw: 0.93, halfL: 1.35, halfW: 0.7, lift: 0.13 },
  { id: 'puddle_ar_middle', zone: 'anam_ro', x: -188.6, z: 328.3, yaw: 0.97, halfL: 1.3, halfW: 0.7, lift: 0.13 },
  { id: 'puddle_ar_west', zone: 'anam_ro', x: -292.0, z: 476.0, yaw: 0.95, halfL: 1.35, halfW: 0.75, lift: 0.13 },
];

export type StandZone = 'main_gate' | 'central_library' | 'lg_posco' | 'anam_hospital' | 'hana_square';

/** An umbrella stand with its rain hood. Its back is to the wall; the front looks towards (sin yaw, cos yaw). */
export interface UmbrellaStandSite {
  readonly id: string;
  readonly zone: StandZone;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  /** umbrellas in dry weather and in rain */
  readonly dry: number;
  readonly wet: number;
}

/** Half width and half depth of a stand on the ground, hood included, metres. */
export const STAND_HALF_W = 0.6;
export const STAND_HALF_D = 0.34;
/** Places for umbrellas in one stand. */
export const STAND_SLOTS = 8;

export const UMBRELLA_STAND_SITES: readonly UmbrellaStandSite[] = [
  { id: 'stand_gate_left', zone: 'main_gate', x: -0.22, z: 5.71, yaw: 0.8725, dry: 1, wet: 7 },
  { id: 'stand_gate_right', zone: 'main_gate', x: 10.06, z: -6.55, yaw: 0.8725, dry: 2, wet: 8 },
  { id: 'stand_library_left', zone: 'central_library', x: 4.5, z: -268.51, yaw: 0.8557, dry: 2, wet: 8 },
  { id: 'stand_library_right', zone: 'central_library', x: 11.78, z: -276.89, yaw: 0.8557, dry: 2, wet: 8 },
  { id: 'stand_posco_left', zone: 'lg_posco', x: 86.74, z: -211.24, yaw: -2.3451, dry: 1, wet: 7 },
  { id: 'stand_posco_right', zone: 'lg_posco', x: 78.84, z: -203.45, yaw: -2.3451, dry: 2, wet: 7 },
  { id: 'stand_hospital_left', zone: 'anam_hospital', x: -608.85, z: 60.77, yaw: 2.422, dry: 2, wet: 8 },
  { id: 'stand_hospital_right', zone: 'anam_hospital', x: -614.56, z: 55.76, yaw: 2.422, dry: 1, wet: 8 },
  { id: 'stand_hana_gate', zone: 'hana_square', x: -793.22, z: 414.84, yaw: -1.03, dry: 2, wet: 7 },
  { id: 'stand_hana_pavilion', zone: 'hana_square', x: -688.78, z: 345.88, yaw: -1.03, dry: 1, wet: 7 },
];

export interface DriftZone {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** share of cherry petals; the rest are ginkgo leaves */
  readonly blossom: number;
}

export const DRIFT_ZONES: readonly DriftZone[] = [
  { id: 'main_gate', label: '정문', x: 0, z: 0, radius: 42, blossom: 0.35 },
  { id: 'central_plaza', label: '중앙광장', x: -60, z: -45, radius: 68, blossom: 0.45 },
  { id: 'main_hall_lawn', label: '본관 잔디', x: -128, z: -114, radius: 40, blossom: 0.6 },
  { id: 'squirrel_path', label: '다람쥐길', x: -216, z: -124, radius: 38, blossom: 0.7 },
  { id: 'inchon_hall', label: '인촌기념관', x: -275, z: -120, radius: 42, blossom: 0.4 },
];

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

/** 0..1, how strongly a point lies in one of the zones, and which share of petals belongs there. */
export function driftAt(x: number, z: number, out: { weight: number; blossom: number }): void {
  out.weight = 0;
  out.blossom = 0.4;
  for (const q of DRIFT_ZONES) {
    const w = 1 - smooth01(q.radius * 0.6, q.radius * 1.3, Math.hypot(x - q.x, z - q.z));
    if (w > out.weight) {
      out.weight = w;
      out.blossom = q.blossom;
    }
  }
}

export type WeatherReading = Pick<EnvironmentPort, 'rain' | 'wetness'> & { readonly weather: string };

/** The Weather contract has no 'storm' yet. It is read as text, so the module follows as soon as something sets it. */
export const isStorm = (weather: string): boolean => weather === 'storm';
export const isWet = (weather: string): boolean => weather === 'rain' || weather === 'storm';

/** 0..1 strength of the falling rain. A storm counts in full, because the environment only ramps its rain value up for 'rain'. */
export const rainStrength = (e: WeatherReading): number => (isStorm(e.weather) ? 1 : clamp01(e.rain));

/** Water in the puddles after dt seconds, 0..1. */
export function stepPuddle(level: number, e: WeatherReading, dt: number): number {
  if (isWet(e.weather)) {
    // Rain that is switched on at once, as photo presets do, has wet the ground at once too.
    const already = e.weather === 'rain' && e.rain >= 1 && e.wetness >= 1 ? 1 : 0;
    return Math.max(already, Math.min(1, level + (dt / PUDDLE_FILL_S) * Math.max(0.25, rainStrength(e))));
  }
  return Math.max(0, level - dt / (e.wetness > 0 ? PUDDLE_DRY_S : PUDDLE_LAST_DRY_S));
}

/** A point of a frame at (x, z) turned by yaw, on the map. */
export const toWorld = (q: { readonly x: number; readonly z: number; readonly yaw: number }, u: number, v: number): [number, number] => {
  const s = Math.sin(q.yaw), c = Math.cos(q.yaw);
  return [q.x + u * c + v * s, q.z - u * s + v * c];
};

/** Middle and eight points on the rim of a puddle, in its own frame. */
export const PUDDLE_SAMPLES: readonly (readonly [number, number])[] = [
  [0, 0],
  ...Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)] as const),
];

export interface GroundPlane {
  /** height of the plane at the middle */ y: number;
  /** unit normal */ nx: number; ny: number; nz: number;
  /** largest distance between a sample and the plane */ off: number;
}

/** Least-squares plane through heights measured at offsets (dx, dz) from the middle. */
export function fitPlane(dx: ArrayLike<number>, dz: ArrayLike<number>, h: ArrayLike<number>): GroundPlane {
  const n = h.length;
  let mx = 0, mz = 0, mh = 0;
  for (let i = 0; i < n; i++) { mx += dx[i]! / n; mz += dz[i]! / n; mh += h[i]! / n; }
  let xx = 0, zz = 0, xz = 0, xh = 0, zh = 0;
  for (let i = 0; i < n; i++) {
    const u = dx[i]! - mx, w = dz[i]! - mz, d = h[i]! - mh;
    xx += u * u; zz += w * w; xz += u * w; xh += u * d; zh += w * d;
  }
  const det = xx * zz - xz * xz;
  const gx = det > 1e-9 ? (xh * zz - zh * xz) / det : 0;
  const gz = det > 1e-9 ? (zh * xx - xh * xz) / det : 0;
  const y = mh - gx * mx - gz * mz, l = Math.hypot(gx, 1, gz);
  let off = 0;
  for (let i = 0; i < n; i++) off = Math.max(off, Math.abs(h[i]! - y - gx * dx[i]! - gz * dz[i]!));
  return { y, nx: -gx / l, ny: 1 / l, nz: -gz / l, off };
}
