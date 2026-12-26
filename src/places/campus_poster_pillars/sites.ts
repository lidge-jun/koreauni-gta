/**
 * Placements and rules of the independent GameModule 'campus_poster_pillars': eight round poster pillars for the culture and the stage of the campus.
 *
 * Every place was searched on public/data/world.json and nav.bin together with the ground and furniture that the city draws, the collision
 * meshes of the landmarks, and everything that the other modules draw and answer, then frozen here.
 * tests/places/campus_poster_pillars.test.ts repeats the checks. The pillars have no collider, no prompt and no light source.
 *
 * Frame of a pillar: its axis at the origin, y up from the ground below the axis, the first poster towards +z.
 */
export const MODULE_NAME = 'campus_poster_pillars';

/** Pillars are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 120;
export const MAX_DRAW_CALLS = 3;

/** Radius of the granite base. Nothing of a pillar reaches beyond it, metres. */
export const BASE_R_M = 0.58;

/** Clearances from the edge of the base, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
export const MIN_DOOR_CLEARANCE_M = 3.5;
export const MIN_ROAD_CLEARANCE_M = 1.5;
/** From every line of nav.bin on which people walk. */
export const MIN_WALK_LINE_CLEARANCE_M = 1.5;
export const MIN_CROSSING_CLEARANCE_M = 3;
export const MIN_STAIR_CLEARANCE_M = 1.5;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 2;
/** From trees, lamps, benches, shrubs and beds of the city, and from the models and collision meshes of the landmarks. */
export const MIN_PROP_CLEARANCE_M = 1.5;
/** From everything that another module sets up near the ground. */
export const MIN_NEIGHBOUR_CLEARANCE_M = 2.5;
/** From every spot that answers E. */
export const MIN_SPOT_CLEARANCE_M = 3.5;
/** From the bulletin boards of campus_boards, so that two places with posters never stand side by side. */
export const MIN_BOARD_CLEARANCE_M = 12;
/** From places of missions and activities in public/content. */
export const MIN_MISSION_CLEARANCE_M = 1.8;

/** Largest difference in height of the drawn ground below one base, metres. */
export const MAX_RELIEF_M = 0.08;
/** Largest gap between the lowest course of the base and the ground along its edge, metres. */
export const MAX_FOOT_GAP_M = 0.02;

export type PosterPillarId =
  | 'central_plaza' | 'minju_plaza' | 'student_union' | 'centennial_hall' | 'business_plaza' | 'liberal_arts' | 'hana_square' | 'aegineung';
/** Four numbers of posters.ts, counter-clockwise seen from above, beginning with the one that looks towards the path. */
export type PosterSet = readonly [number, number, number, number];

export interface PosterPillarSite {
  readonly id: PosterPillarId;
  /** Place in the lists of the system. */
  readonly index: number;
  /** Where it stands, in words. */
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The first poster looks towards (sin yaw, cos yaw), where people pass. */
  readonly yaw: number;
  readonly posters: PosterSet;
}

export const PILLAR_SITES: readonly PosterPillarSite[] = [
  { id: 'central_plaza', index: 0, label: '정문 앞마당 동쪽, 중앙광장으로 들어가는 길목', x: 11.25, z: 4.5, yaw: -2.275, posters: [3, 1, 6, 9] },
  { id: 'minju_plaza', index: 1, label: '민주광장 동쪽 산책로 가장자리', x: -64, z: 96, yaw: 0.841, posters: [4, 0, 2, 10] },
  { id: 'student_union', index: 2, label: '한투스퀘어 학생회관 동쪽 보행로', x: -153.5, z: 164, yaw: 0.868, posters: [2, 5, 3, 11] },
  { id: 'centennial_hall', index: 3, label: '백주년기념삼성관 남동쪽 산책로', x: 68, z: -100.5, yaw: -2.298, posters: [1, 7, 8, 4] },
  { id: 'business_plaza', index: 4, label: '경영대학 광장 서쪽, 중앙도서관으로 가는 길', x: 6.5, z: -230, yaw: 2.357, posters: [9, 6, 0, 3] },
  { id: 'liberal_arts', index: 5, label: '정경관 앞, 문과대학과 정경대 후문을 잇는 산책로', x: -318, z: 87.75, yaw: 0.86, posters: [8, 11, 5, 0] },
  { id: 'hana_square', index: 6, label: '하나스퀘어 광장 북쪽 산책로', x: -728, z: 356.75, yaw: 0.514, posters: [10, 7, 4, 6] },
  { id: 'aegineung', index: 7, label: '애기능동산과 자연계 중앙광장 사이 산책로', x: -576, z: 492, yaw: -1.787, posters: [6, 2, 9, 8] },
];
export const PILLAR_COUNT = PILLAR_SITES.length;

/** Above this value of environment.night the pillars are lit, and from the second one on at full strength. */
export const LIGHTS_ON_AT = 0.35;
export const LIGHTS_FULL_AT = 0.65;

/** 0 by day, a first dim light just above LIGHTS_ON_AT, 1 from LIGHTS_FULL_AT on. */
export function lightStrength(night: number): number {
  if (!(night > LIGHTS_ON_AT)) return 0;
  const t = Math.min(1, (night - LIGHTS_ON_AT) / (LIGHTS_FULL_AT - LIGHTS_ON_AT));
  return 0.25 + 0.75 * t * t * (3 - 2 * t);
}

/** A point of a pillar's frame on the map. */
export function pointOf(s: Pick<PosterPillarSite, 'x' | 'z' | 'yaw'>, u: number, v: number): [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
}
