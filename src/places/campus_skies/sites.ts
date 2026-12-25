/**
 * Placements and pure rules of the independent GameModule 'campus_skies':
 *   1. soaring_birds: magpies and pigeons that circle 18..36 m over 본관, 중앙광장, 민주광장, 인촌기념관 and the science campus
 *   2. lantern_fireflies: warm fireflies and moths at the stone lanterns, at some street lamps, and at the edge of the woods
 *   3. high_leaves: maple and ginkgo leaves that drift down slowly between 14 and 3 m
 *
 * Every coordinate was checked against public/data/world.json; tests/places/campus_skies.test.ts repeats the checks.
 */
import { clamp01, smooth01 } from '../campus_living_fx/sites.ts';
import type { Sky } from '../campus_living_fx/sites.ts';
import { STONE_LANTERN_SITES } from '../campus_monuments/sites.ts';
import { STREETLAMP_HALO_SITES } from '../night_campus/sites.ts';

export { clamp01, finite, hashUnit, readSky, smooth01 } from '../campus_living_fx/sites.ts';
export type { Sky } from '../campus_living_fx/sites.ts';

export const MODULE_NAME = 'campus_skies';
/** Ceiling for the whole module: one instanced mesh each for birds, lights and leaves. */
export const MAX_DRAW_CALLS = 3;
/** Nothing is drawn beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 160;
/** Everything shrinks or fades over the last metres before CULL_DISTANCE_M. */
export const CULL_FADE_M = 20;
export const TAU = Math.PI * 2;

/** 1 up close, 0 from CULL_DISTANCE_M on, and 0 when a number is broken. */
export const nearness = (x: number, z: number, cameraX: number, cameraZ: number): number => {
  const v = (CULL_DISTANCE_M - Math.hypot(x - cameraX, z - cameraZ)) / CULL_FADE_M;
  return v > 0 ? clamp01(v) : 0;
};

// ---- 1. birds

export type Species = 'pigeon' | 'magpie';
export interface Orbit {
  readonly id: string;
  readonly label: string;
  readonly shape: 'ring' | 'eight';
  readonly species: Species;
  /** middle */ readonly x: number; readonly z: number;
  /** unit vector of the long axis */ readonly ux: number; readonly uz: number;
  /** half length along the axis and half width across it; an eight is widest halfway to its ends, metres */ readonly a: number; readonly b: number;
  /** of the middle of the flock above the smoothed ground, metres */ readonly height: number;
  /** m/s */ readonly speed: number;
  /** which way round */ readonly turn: 1 | -1;
  readonly count: number;
}
/** Every bird stays within these heights above the ground below it, metres. */
export const BIRD_MIN_M = 18, BIRD_MAX_M = 36;
export const ORBITS: readonly Orbit[] = [
  { id: 'main_hall_plaza', label: '본관 · 중앙광장', shape: 'eight', species: 'pigeon', x: -95, z: -82, ux: 0.695, uz: 0.719, a: 66, b: 26, height: 27, speed: 10.5, turn: 1, count: 10 },
  { id: 'minju_plaza', label: '민주광장', shape: 'ring', species: 'magpie', x: -110, z: 100, ux: 1, uz: 0, a: 32, b: 28, height: 27.5, speed: 8.2, turn: -1, count: 8 },
  { id: 'inchon_hall', label: '인촌기념관', shape: 'ring', species: 'magpie', x: -272, z: -132, ux: 0.834, uz: 0.552, a: 40, b: 30, height: 27, speed: 8.6, turn: 1, count: 8 },
  { id: 'science_campus', label: '자연계 캠퍼스 · 애기능', shape: 'eight', species: 'pigeon', x: -618, z: 508, ux: 0.559, uz: 0.829, a: 58, b: 25, height: 27, speed: 10.2, turn: -1, count: 10 },
];
export const MAX_BIRDS = ORBITS.reduce((n, o) => n + o.count, 0);
export const BIRD_RAIN_LIMIT = 0.5;
export const BIRD_NIGHT_LIMIT = 0.75;

/** 0..1 share of the birds that are in the air. They leave for their nests one after the other; from both limits on all are gone. */
export const birdPresence = (sky: Sky): number =>
  sky.rain >= BIRD_RAIN_LIMIT || sky.night >= BIRD_NIGHT_LIMIT ? 0 : (1 - smooth01(0.55, BIRD_NIGHT_LIMIT, sky.night)) * (1 - smooth01(0.25, BIRD_RAIN_LIMIT, sky.rain));

// ---- 2. fireflies and moths

export interface FlySite {
  readonly id: string;
  readonly kind: 'lantern' | 'lamp' | 'forest';
  readonly x: number;
  readonly z: number;
  readonly fireflies: number;
  readonly moths: number;
  /** Fireflies stay this far from the middle, metres. */ readonly inner: number; readonly reach: number;
  /** and between these heights above the ground, metres */ readonly low: number; readonly high: number;
  /** Moths circle at this height above the ground, metres. */ readonly light: number;
}
/** Middle of the glass in the fire box of a stone lantern above its foot, metres (campus_monuments/geometry.ts). */
const LANTERN_LIGHT_M = 1.51;
/** Lamps of 'night_campus' that do not stand on a stone lantern. */
const LAMP_IDS = ['halo_gate_01', 'halo_cp_03', 'halo_cp_04', 'halo_mh_06', 'halo_ic_02', 'halo_ic_06'];
/** Edge of the woods along 다람쥐길 and on 애기능동산, beside the paths. */
const FOREST: readonly (readonly [id: string, x: number, z: number, fireflies: number])[] = [
  ['squirrel_1', -212, -122, 5], ['squirrel_2', -213.5, -131, 5], ['squirrel_3', -195.5, -153.5, 5], ['squirrel_4', -179, -161, 5],
  ['aegi_west', -649, 470, 6], ['aegi_south', -640, 497, 6], ['aegi_east', -613, 485, 6],
];
export const FLY_SITES: readonly FlySite[] = [
  ...STONE_LANTERN_SITES.map((s): FlySite => ({ id: s.id, kind: 'lantern', x: s.x, z: s.z, fireflies: 3, moths: 1, inner: 0.7, reach: 2.3, low: 0.5, high: 2.9, light: LANTERN_LIGHT_M })),
  ...STREETLAMP_HALO_SITES.filter((s) => LAMP_IDS.includes(s.id)).map((s): FlySite => ({ id: s.id, kind: 'lamp', x: s.x, z: s.z, fireflies: 1, moths: 2, inner: 0.6, reach: 2.2, low: 1.6, high: 3.6, light: s.height })),
  ...FOREST.map(([id, x, z, fireflies]): FlySite => ({ id, kind: 'forest', x, z, fireflies, moths: 0, inner: 0.3, reach: 3.4, low: 0.5, high: 2.5, light: 0 })),
];
export const MAX_FLIES = FLY_SITES.reduce((n, s) => n + s.fireflies + s.moths, 0);
export const FLY_NIGHT_START = 0.45;
/** From this strength of rain on every light is out; below it they already get fewer. */
export const FLY_RAIN_LIMIT = 0.1;

/** 0..1 brightness of the lights: 0 before FLY_NIGHT_START, faint at first, and 0 in rain. */
export const flyStrength = (sky: Sky): number =>
  sky.night >= FLY_NIGHT_START ? (0.25 + 0.75 * smooth01(FLY_NIGHT_START, 0.7, sky.night)) * clamp01(1 - sky.rain / FLY_RAIN_LIMIT) : 0;

// ---- 3. leaves

export interface LeafZone {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** metres */ readonly radius: number;
  readonly count: number;
  /** 0..1, the others are maple */ readonly ginkgo: number;
}
/** A leaf appears and disappears within these heights above the ground, metres. */
export const LEAF_MIN_M = 3, LEAF_MAX_M = 14;
export const LEAF_ZONES: readonly LeafZone[] = [
  { id: 'central_plaza', label: '중앙광장', x: -60, z: -45, radius: 34, count: 20, ginkgo: 0.6 },
  { id: 'main_hall', label: '본관', x: -124, z: -112, radius: 24, count: 18, ginkgo: 0.45 },
  { id: 'minju_plaza', label: '민주광장', x: -108, z: 102, radius: 22, count: 16, ginkgo: 0.55 },
  { id: 'squirrel_path', label: '다람쥐길', x: -218, z: -124, radius: 24, count: 18, ginkgo: 0.4 },
];
export const MAX_HIGH_LEAVES = LEAF_ZONES.reduce((n, q) => n + q.count, 0);
export const LEAF_RAIN_LIMIT = 0.5;
/** Main direction of the wind, the same as in 'campus_festival'. */
export const WIND_X = 0.62, WIND_Z = 0.78;

/** 0..1 opacity of the leaves; soaked leaves do not fly. */
export const leafStrength = (sky: Sky): number => (sky.rain >= LEAF_RAIN_LIMIT ? 0 : 1 - smooth01(0.15, LEAF_RAIN_LIMIT, sky.rain));
