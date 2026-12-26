/**
 * Placements and rules of the independent GameModule 'ku_college_monoliths': granite name stones before twelve colleges and halls of
 * Korea University.
 *
 * Every place was searched on world.json and nav.bin together with the deployed models of the landmarks and with everything that the other
 * modules draw and answer, then frozen here. tests/places/ku_college_monoliths.test.ts repeats the checks. The stones have no collider, no prompt
 * and no light source.
 *
 * Frame of a stone: u to the right of the reader, v towards the reader, y up from the height of the site.
 */
export const MODULE_NAME = 'ku_college_monoliths';

/** Stones are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 120;
export const MAX_DRAW_CALLS = 3;

/** Half width and half depth of the granite base on the ground plane, metres. */
export const HALF_W_M = 0.825;
export const HALF_D_M = 0.29;

/** Clearances of the whole footprint, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
export const MIN_DOOR_CLEARANCE_M = 3.5;
export const MIN_ROAD_CLEARANCE_M = 1.5;
/** From every line of nav.bin on which people walk. */
export const MIN_WALK_LINE_CLEARANCE_M = 1.5;
/** From the edge of every drawn footpath. */
export const MIN_PATH_CLEARANCE_M = 0.3;
export const MIN_CROSSING_CLEARANCE_M = 3;
export const MIN_STAIR_CLEARANCE_M = 1.5;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
/** From the ground that the model of a landmark covers. */
export const MIN_MODEL_CLEARANCE_M = 0.5;
/** From every spot that answers E. */
export const MIN_ANSWER_CLEARANCE_M = 3.5;
/** From everything that another module draws near the ground. */
export const MIN_NEIGHBOUR_CLEARANCE_M = 2;
/** From trees, lamps, benches, shrubs and beds of the city. */
export const MIN_PROP_CLEARANCE_M = 1;
/** A stone belongs to its building: the farthest that it stands from the outline, metres. */
export const MAX_BUILDING_DISTANCE_M = 17;

/** Largest difference in height of the ground below one base, metres. */
export const MAX_RELIEF_M = 0.12;
/** Largest gap between the lowest step and the ground at its corners, metres. */
export const MAX_FOOT_GAP_M = 0.02;

export type MonolithId =
  | 'central_library' | 'political_science' | 'liberal_arts' | 'business_school' | 'school_of_law' | 'sk_future_hall'
  | 'samsung_hall' | 'hana_science_hall' | 'engineering' | 'life_sciences' | 'science_library' | 'tiger_dome';

export interface MonolithSite {
  readonly id: MonolithId;
  /** Row in the atlas. */
  readonly index: number;
  readonly name: string;
  readonly english: string;
  /** The building in world.json that the stone names, by its number and by its name there. */
  readonly building: string;
  readonly mapName: string;
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The reader stands towards (sin yaw, cos yaw). */
  readonly yaw: number;
}

export const MONOLITH_SITES: readonly MonolithSite[] = [
  { id: 'central_library', index: 0, name: '중앙도서관', english: 'Central Library', building: '469055517', mapName: '중앙도서관', x: 18.5, z: -260, yaw: 0.862 },
  { id: 'political_science', index: 1, name: '정경관', english: 'College of Political Science & Economics', building: '172669887', mapName: '고려대학교 정경관', x: -345, z: 160.75, yaw: -0.714 },
  { id: 'liberal_arts', index: 2, name: '문과대학', english: 'College of Liberal Arts', building: '469055520', mapName: '문과대학서관', x: -207.5, z: -23, yaw: 0.843 },
  { id: 'business_school', index: 3, name: '경영본관', english: 'Korea University Business School', building: '448208838', mapName: '경영본관', x: 60.25, z: -234.75, yaw: -0.727 },
  { id: 'school_of_law', index: 4, name: 'CJ법학관', english: 'School of Law', building: '337127949', mapName: 'CJ법학관', x: -60, z: -303, yaw: 0.829 },
  { id: 'sk_future_hall', index: 5, name: 'SK미래관', english: 'SK Future Hall', building: '744727180', mapName: 'SK미래관', x: -173, z: -7, yaw: -2.289 },
  { id: 'samsung_hall', index: 6, name: '백주년기념삼성관', english: 'Centennial Memorial Samsung Hall', building: '435326229', mapName: '백주년기념삼성관', x: 62.75, z: -146.75, yaw: 2.423 },
  { id: 'hana_science_hall', index: 7, name: '하나과학관', english: 'Hana Science Hall', building: '26628713', mapName: '하나과학관 A동', x: -801.5, z: 270.25, yaw: -2.656 },
  { id: 'engineering', index: 8, name: '공학관', english: 'College of Engineering', building: '26628705', mapName: '공학관', x: -771.25, z: 534.5, yaw: 0.52 },
  { id: 'life_sciences', index: 9, name: '생명과학관', english: 'College of Life Sciences', building: '26628712', mapName: '생명과학관 동관', x: -566.25, z: 281.25, yaw: -2.742 },
  { id: 'science_library', index: 10, name: '과학도서관', english: 'Science Library', building: '26628700', mapName: '과학도서관', x: -684.75, z: 382.5, yaw: -2.626 },
  { id: 'tiger_dome', index: 11, name: '화정체육관', english: 'Hwajeong Tiger Dome', building: '172672467', mapName: '화정체육관', x: -808, z: -426.75, yaw: 0.286 },
];

export const MONOLITH_COUNT = MONOLITH_SITES.length;

/** Above this value of environment.night the stones are lit, and from the second one on at full strength. */
export const LIGHTS_ON_AT = 0.35;
export const LIGHTS_FULL_AT = 0.65;

/** 0 by day, a first dim light just above LIGHTS_ON_AT, 1 from LIGHTS_FULL_AT on. */
export function lightStrength(night: number): number {
  if (!(night > LIGHTS_ON_AT)) return 0;
  const t = Math.min(1, (night - LIGHTS_ON_AT) / (LIGHTS_FULL_AT - LIGHTS_ON_AT));
  return 0.3 + 0.7 * t * t * (3 - 2 * t);
}

/** A point of a stone's frame on the map. */
export function pointOf(s: Pick<MonolithSite, 'x' | 'z' | 'yaw'>, u: number, v: number): [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
}
