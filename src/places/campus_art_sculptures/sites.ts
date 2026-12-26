/**
 * Placements and rules of the independent GameModule 'campus_art_sculptures': six modern sculptures on the lawns and squares of the campus.
 *
 * Every place was searched on public/data/world.json and nav.bin together with what the other modules draw and answer, then frozen here.
 * tests/places/campus_art_sculptures.test.ts repeats the checks. The sculptures have no collider, no prompt and no light source.
 *
 * Frame of a sculpture: u to the right of the visitor, v towards the visitor, y up from the height of the site. The plaque is on the side of +v.
 */
export const MODULE_NAME = 'campus_art_sculptures';

/** Sculptures are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 130;
export const MAX_DRAW_CALLS = 3;

/** Half width of the square granite base, metres. */
export const HALF_M = 0.9;

/** Clearances of the whole base, metres. */
export const MIN_WALL_CLEARANCE_M = 2.5;
export const MIN_DOOR_CLEARANCE_M = 4.5;
export const MIN_ROAD_CLEARANCE_M = 2;
/** From every line of nav.bin on which people walk. */
export const MIN_WALK_LINE_CLEARANCE_M = 1.8;
/** The city lays a low stone border 1.2 m beside its footpaths. It must not run below the base. */
export const MIN_PATH_CLEARANCE_M = 1.3;
export const MIN_CROSSING_CLEARANCE_M = 3;
export const MIN_STAIR_CLEARANCE_M = 1.5;
export const MIN_HOLE_CLEARANCE_M = 2;
export const MIN_WATER_CLEARANCE_M = 2;
/** From trees, lamps, benches, shrubs and beds of the city, and from whatever else the other modules draw near the ground. */
export const MIN_PROP_CLEARANCE_M = 1.8;
/** From the places of the other modules and from every spot that answers E. */
export const MIN_NEIGHBOUR_CLEARANCE_M = 4;

/** Largest difference in height of the ground below one base, metres. */
export const MAX_RELIEF_M = 0.16;
/** Largest gap between the foot of the base and the ground, metres. */
export const MAX_FOOT_GAP_M = 0.02;

export type SculptureId = 'wings_of_liberty' | 'crimson_mobius' | 'tiger_spirit' | 'prism_of_truth' | 'wave_of_youth' | 'helix_of_life';

export interface SculptureSite {
  readonly id: SculptureId;
  /** Order in the geometry and in the atlas. Sites that can be seen at the same time follow each other. */
  readonly index: number;
  readonly title: string;
  readonly english: string;
  /** What the sculpture is made of, for the last line of the plaque. */
  readonly material: string;
  readonly zone: string;
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The plaque looks towards (sin yaw, cos yaw), where the nearest path is. */
  readonly yaw: number;
}

export const SCULPTURE_SITES: readonly SculptureSite[] = Object.freeze(([
  { id: 'wings_of_liberty', index: 0, title: '자유의 비상', english: 'Wings of Liberty', material: '스테인리스 스틸', zone: '사색의 동산', x: -27.5, z: -243, yaw: 2.41 },
  { id: 'crimson_mobius', index: 1, title: '1905의 고리', english: 'Crimson Möbius 1905', material: '크림슨 래커 · 황동', zone: '경영대학 광장', x: 34.5, z: -268, yaw: -2.29 },
  { id: 'tiger_spirit', index: 2, title: '호랑이의 기상', english: 'Spirit of the Tiger', material: '크림슨 래커 · 청동', zone: '민주광장 옆 학생회관 잔디', x: -176, z: 109, yaw: 2.41 },
  { id: 'prism_of_truth', index: 3, title: '지성의 프리즘', english: 'Prism of Truth', material: '청동 · 흑화강암', zone: '과학도서관', x: -654.5, z: 360.5, yaw: -2.62 },
  { id: 'wave_of_youth', index: 4, title: '청춘의 물결', english: 'Wave of Youth', material: '아이보리 · 크림슨 래커', zone: '애기능동산', x: -640.5, z: 442, yaw: 1.65 },
  { id: 'helix_of_life', index: 5, title: '생명의 나선', english: 'Helix of Life', material: '티타늄 · 황동', zone: '의과대학', x: -623.5, z: 33, yaw: -2.21 },
] satisfies SculptureSite[]).map((s) => Object.freeze(s)));

export const SCULPTURE_COUNT = SCULPTURE_SITES.length;

/** Above this value of environment.night the uplights are on, and from the second one on at full strength. */
export const LIGHTS_ON_AT = 0.35;
export const LIGHTS_FULL_AT = 0.65;

/** 0 by day, a first dim light just above LIGHTS_ON_AT, 1 from LIGHTS_FULL_AT on. */
export function lightStrength(night: number): number {
  if (!(night > LIGHTS_ON_AT)) return 0;
  const t = Math.min(1, (night - LIGHTS_ON_AT) / (LIGHTS_FULL_AT - LIGHTS_ON_AT));
  return 0.3 + 0.7 * t * t * (3 - 2 * t);
}

/** A point of a sculpture's frame on the map. */
export function pointOf(s: Pick<SculptureSite, 'x' | 'z' | 'yaw'>, u: number, v: number): [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
}
