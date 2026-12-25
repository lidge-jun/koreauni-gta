/**
 * Where the water, the birds and the crickets of the campus are heard, and when. Pure functions without Web Audio.
 *
 * No coordinate is written down here. Everything comes from the modules that draw it:
 *   water     water_craft/sites.ts (seven outlines) and the plaza fountain of campus_living_fx/sites.ts
 *   birds     the flocks of campus_skies/sites.ts over 본관 · 중앙광장, 민주광장 and 인촌기념관
 *   crickets  육생비오톱, and the lights of campus_skies/sites.ts along 다람쥐길 and at the stone lanterns
 */

import type { EnvironmentPort } from '../../contracts/environment.ts';
import { MIST_SITES, mistStrength } from '../../places/campus_living_fx/sites.ts';
import { birdPresence, FLY_SITES, ORBITS, readSky, smooth01, TAU, type Orbit, type Sky } from '../../places/campus_skies/sites.ts';
import { SITES, type WaterSite } from '../../places/water_craft/sites.ts';
import { safeClamp } from '../campus_ambience/safe_audio.ts';

export type { Orbit, Sky, Species } from '../../places/campus_skies/sites.ts';

// ---- space

/** 1 at the source, falling smoothly to exactly 0 at the radius. 0 for broken numbers. */
export function falloff(distance: number, radius: number): number {
  if (!Number.isFinite(distance) || !(radius > 0) || distance >= radius) return 0;
  const q = (Math.max(0, distance) / radius) ** 2;
  return (1 - q) ** 2 / (1 + 3 * q);
}

/** Horizontal unit vector to the right of the listener. Zero puts everything in the middle. */
export interface Right { readonly x: number; readonly z: number }

/** First column of the camera matrix, laid flat. */
export function rightOf(elements: ArrayLike<number> | null | undefined): Right {
  const x = elements?.[0] ?? 0;
  const z = elements?.[2] ?? 0;
  const n = Math.hypot(x, z);
  return Number.isFinite(n) && n > 1e-6 ? { x: x / n, z: z / n } : { x: 0, z: 0 };
}

/** No source is ever heard in one ear only. */
export const PAN_MAX = 0.85;
/** Water is metres wide: closer than this it spreads to the middle instead of jumping from ear to ear. */
const PAN_WIDTH_M = 7;

/** -PAN_MAX (left) to PAN_MAX (right). dx, dz: from the listener to the source. */
export function panOf(dx: number, dz: number, right: Right): number {
  const side = (dx * right.x + dz * right.z) / Math.max(PAN_WIDTH_M, Math.hypot(dx, dz));
  return safeClamp(side * PAN_MAX, -PAN_MAX, PAN_MAX, 0);
}

// ---- sky

/** Night and rain as campus_living_fx and campus_skies read them, or null when a number is broken: then nothing is heard. */
export function readConditions(env: Pick<EnvironmentPort, 'night' | 'rain' | 'weather'> | null | undefined): Sky | null {
  if (!env || !Number.isFinite(env.night) || !Number.isFinite(env.rain)) return null;
  return readSky(env, { night: 0, rain: 0 });
}

// ---- water

export type WaterKind = 'cascade' | 'fountain' | 'stream';
/** Nothing is heard from this distance on, metres. */
export const WATER_RADIUS_M: Readonly<Record<WaterKind, number>> = { cascade: 45, fountain: 28, stream: 22 };

export interface WaterSource {
  readonly id: string;
  readonly label: string;
  readonly kind: WaterKind;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** 0..1 size of the water compared with the largest of its kind */
  readonly size: number;
  /** Runs only while campus_living_fx shows its jets. */
  readonly plaza: boolean;
}

/** A fountain that rises this high is a large one, metres. */
const TALL_M = 1.75;
const kindOf = (s: WaterSite): WaterKind => (s.wall ? 'cascade' : s.fountain ? 'fountain' : 'stream');
const sizeOf = (s: WaterSite): number => {
  if (s.wall) return 1;
  return s.fountain ? 0.5 + 0.5 * Math.min(1, s.fountain.height / TALL_M) : 0.4 + 0.6 * safeClamp(s.waves, 0, 1, 0);
};

export const WATER_SOURCES: readonly WaterSource[] = [
  ...SITES.map((s): WaterSource => {
    const kind = kindOf(s);
    return { id: s.id, label: s.label, kind, x: s.x, z: s.z, radius: WATER_RADIUS_M[kind], size: sizeOf(s), plaza: false };
  }),
  ...MIST_SITES.filter((s) => s.kind === 'fountain').map((s): WaterSource =>
    ({ id: s.id, label: s.label, kind: 'fountain', x: s.x, z: s.z, radius: WATER_RADIUS_M.fountain, size: 1, plaza: true })),
];

/** 0..1 how loud a source is at a distance. The plaza fountain follows the pressure of the jets that are drawn. */
export const waterLevel = (source: WaterSource, distance: number, sky: Sky): number =>
  falloff(distance, source.radius) * source.size * (source.plaza ? mistStrength(sky) : 1);

// ---- birds

export const BIRD_NIGHT_END = 0.65;
export const BIRD_RAIN_END = 0.5;
/** Shortest and longest pause between two calls, seconds. */
export const BIRD_PAUSE_S = [5, 14] as const;
/** A flock is heard while the listener is this close to the edge of its course, metres. */
const FLOCK_REACH_M = 45;
/** A single bird is not heard from here on, metres. Every flock in reach has a bird closer than this, see birdAt(). */
export const BIRD_RADIUS_M = 130;

const FLOCKS = ['main_hall_plaza', 'minju_plaza', 'inchon_hall'];
export const BIRD_ORBITS: readonly Orbit[] = ORBITS.filter((o) => FLOCKS.includes(o.id));

/** 0..1, thinning out like the flocks that are drawn. */
export const birdStrength = (sky: Sky): number =>
  sky.night < BIRD_NIGHT_END && sky.rain < BIRD_RAIN_END ? birdPresence(sky) : 0;

/** The closest flock in reach, or null. */
export function flockNear(x: number, z: number): Orbit | null {
  let best: Orbit | null = null;
  let left = 0;
  for (const o of BIRD_ORBITS) {
    const reach = o.a + FLOCK_REACH_M - Math.hypot(x - o.x, z - o.z);
    if (reach > left) {
      left = reach;
      best = o;
    }
  }
  return best;
}

/**
 * The bird that calls: a place on the course of the flock, turn 0..1. When that place lies far away, the bird on the opposite side
 * calls instead. The courses are symmetric, so one of the two is always within hypot(a, a + FLOCK_REACH_M) < BIRD_RADIUS_M.
 */
export function birdAt(o: Orbit, turn: number, x: number, z: number): { x: number; z: number } {
  const t = turn * TAU;
  const p = o.a * Math.cos(t);
  const q = o.b * Math.sin(o.shape === 'eight' ? 2 * t : t);
  const dx = o.ux * p - o.uz * q;
  const dz = o.uz * p + o.ux * q;
  const here = { x: o.x + dx, z: o.z + dz };
  const there = { x: o.x - dx, z: o.z - dz };
  const far = Math.hypot(here.x - x, here.z - z) >= BIRD_RADIUS_M;
  return far ? there : here;
}

// ---- crickets

export const CRICKET_NIGHT_START = 0.45;
export const CRICKET_RAIN_END = 0.15;
export const CRICKET_RADIUS_M = 45;
const BIOTOPE_ID = '802936071';

export interface CricketSite { readonly id: string; readonly x: number; readonly z: number }
export const CRICKET_SITES: readonly CricketSite[] = [
  ...SITES.filter((s) => s.id === BIOTOPE_ID),
  ...FLY_SITES.filter((s) => s.kind === 'lantern' || s.id.startsWith('squirrel_')),
].map(({ id, x, z }) => ({ id, x, z }));

/** 0..1: the first ones start at dusk, and drizzle quiets them. */
export const cricketStrength = (sky: Sky): number =>
  sky.night >= CRICKET_NIGHT_START && sky.rain < CRICKET_RAIN_END
    ? (0.3 + 0.7 * smooth01(CRICKET_NIGHT_START, 0.8, sky.night)) * (1 - smooth01(0.04, CRICKET_RAIN_END, sky.rain))
    : 0;

/** All sites together sound as one ensemble: as loud as the closest, from the side where most of them sit. */
export function chorusAt(x: number, z: number, right: Right): { level: number; pan: number } {
  let level = 0;
  let sum = 0;
  let pan = 0;
  for (const s of CRICKET_SITES) {
    const dx = s.x - x;
    const dz = s.z - z;
    const w = falloff(Math.hypot(dx, dz), CRICKET_RADIUS_M);
    if (w <= 0) continue;
    level = Math.max(level, w);
    sum += w;
    pan += w * panOf(dx, dz, right);
  }
  return { level, pan: sum > 0 ? pan / sum : 0 };
}
