/**
 * Placements and rules of the independent GameModule 'ku_campus_pavilions': six open pavilions of granite and timber on the lawns of the campus.
 *
 * Every place was searched on public/data/world.json and nav.bin together with what the city and the other modules draw and answer, then frozen
 * here. tests/places/ku_campus_pavilions.test.ts repeats the checks. The pavilions have no collider, no prompt and no light source.
 *
 * Frame of a pavilion: u to the right of the visitor, v towards the visitor, y up from the height of the site. The name board is on the side of +v.
 */
export const MODULE_NAME = 'ku_campus_pavilions';

/** Pavilions are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 150;
export const MAX_DRAW_CALLS = 3;

/** Half width and half depth of the granite plinth, metres. Nothing of a pavilion reaches beyond it. */
export const HALF_W_M = 2.1;
export const HALF_D_M = 1.5;
/** Top of the roof above the height of the site, metres. */
export const HEIGHT_M = 2.85;

/** Clearances of the whole plinth, metres. */
export const MIN_WALL_CLEARANCE_M = 2.5;
export const MIN_DOOR_CLEARANCE_M = 4.5;
export const MIN_ROAD_CLEARANCE_M = 2;
/** From every line of nav.bin on which people walk. */
export const MIN_WALK_LINE_CLEARANCE_M = 1.8;
/** The city lays a low stone border 1.2 m beside its footpaths and roads. It must not run below the plinth. */
export const MIN_PATH_CLEARANCE_M = 1.3;
/** From every kerb and border that the city really draws. */
export const MIN_KERB_CLEARANCE_M = 0.25;
export const MIN_CROSSING_CLEARANCE_M = 3;
export const MIN_STAIR_CLEARANCE_M = 1.5;
export const MIN_HOLE_CLEARANCE_M = 2;
export const MIN_WATER_CLEARANCE_M = 2;
/** From trunks, lamps, benches, shrubs and beds of the city, and from whatever else the other modules draw near the ground. */
export const MIN_PROP_CLEARANCE_M = 1.8;
/** From the places of the other modules and from every spot that answers E. */
export const MIN_NEIGHBOUR_CLEARANCE_M = 4;

/** Largest difference in height of the ground below one plinth, metres. */
export const MAX_RELIEF_M = 0.2;
/** Largest gap between the foot of the plinth and the ground, metres. */
export const MAX_FOOT_GAP_M = 0.02;

export type PavilionId = 'central_east' | 'contemplation_hill' | 'minju_lawn' | 'business_inchon' | 'aegineung_hill' | 'nokji_garden';

export interface PavilionSite {
  readonly id: PavilionId;
  /** Place in this list and row in the atlas. */
  readonly index: number;
  readonly title: string;
  readonly english: string;
  readonly zone: string;
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The front looks towards (sin yaw, cos yaw), where the nearest way is. */
  readonly yaw: number;
}

export const PAVILION_SITES: readonly PavilionSite[] = Object.freeze(([
  { id: 'central_east', index: 0, title: '석탑뜰 쉼터', english: 'Seoktap Garden Pavilion', zone: '중앙광장·정문 동편 잔디', x: 68.75, z: -90.5, yaw: 0.39 },
  { id: 'contemplation_hill', index: 1, title: '사색의 쉼터', english: 'Pavilion of Contemplation', zone: '사색의 동산', x: -13.8, z: -234.6, yaw: 0.83 },
  { id: 'minju_lawn', index: 2, title: '민주뜰 쉼터', english: 'Minju Lawn Pavilion', zone: '민주광장·학생회관 옆 잔디', x: -181.5, z: 114, yaw: 0.86 },
  { id: 'business_inchon', index: 3, title: '인촌길 쉼터', english: 'Inchon Path Pavilion', zone: '경영대학과 인촌기념관 사이, 본관 뒤편 잔디', x: -130, z: -186.5, yaw: -0.09 },
  { id: 'aegineung_hill', index: 4, title: '애기능 쉼터', english: 'Aegineung Hill Pavilion', zone: '애기능동산', x: -662.5, z: 460.5, yaw: -0.05 },
  { id: 'nokji_garden', index: 5, title: '녹지 쉼터', english: 'Nokji Garden Pavilion', zone: '녹지캠퍼스·의과대학 정원', x: -618.1, z: 35.4, yaw: 1.49 },
] satisfies PavilionSite[]).map((s) => Object.freeze(s)));

export const PAVILION_COUNT = PAVILION_SITES.length;

/**
 * Order of the sites in the index buffers, by their numbers above. One range of it has to show any set of pavilions in view. The first two and the
 * one behind the main hall can be seen in every combination, which no plain row allows, so the first site is listed again behind the third.
 */
export const DRAW_ORDER: readonly number[] = Object.freeze([0, 1, 3, 0, 2, 4, 5]);

/** Above this value of environment.night the lines of light are on, and from the second one on at full strength. */
export const LIGHTS_ON_AT = 0.35;
export const LIGHTS_FULL_AT = 0.65;

/** 0 by day, rising smoothly from LIGHTS_ON_AT, 1 from LIGHTS_FULL_AT on. */
export function lightStrength(night: number): number {
  if (!(night > LIGHTS_ON_AT)) return 0;
  const t = Math.min(1, (night - LIGHTS_ON_AT) / (LIGHTS_FULL_AT - LIGHTS_ON_AT));
  return t * t * (3 - 2 * t);
}

/** A point of a pavilion's frame on the map. */
export function pointOf(s: Pick<PavilionSite, 'x' | 'z' | 'yaw'>, u: number, v: number): [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
}
