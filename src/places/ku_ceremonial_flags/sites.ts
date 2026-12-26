/**
 * Placements and rules of the independent GameModule 'ku_ceremonial_flags': five rows of three flagpoles on the squares of the campus.
 *
 * Every place was searched on public/data/world.json and nav.bin together with the collision meshes of the landmarks and with what the other
 * modules draw and answer, then frozen here. tests/places/ku_ceremonial_flags.test.ts repeats the checks.
 *
 * Frame of a row: u to the right of somebody who looks at its front, v towards that person, y up. The flags fly towards +u. The rows are turned
 * so that this is an easterly direction everywhere, because the wind of a clear day in Seoul comes from the west.
 */
export const MODULE_NAME = 'ku_ceremonial_flags';

/** Rows are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 150;
export const MAX_DRAW_CALLS = 3;

/** Distance between two poles, metres. */
export const POLE_SPACING_M = 2.2;
/** Circumradius of the octagonal granite base, metres. */
export const BASE_RADIUS_M = 0.34;
/** The base reaches this far into the ground, so that no gap shows on a slope. */
export const SKIRT_M = 0.15;
/** Cloth, metres. The proportions are those of the national flag, 3 to 2. */
export const CLOTH = { width: 1.65, height: 1.1, columns: 18, rows: 10, /** from the axis of the pole to the hoist */ hoist: 0.1, /** from the top of the pole to the upper edge */ below: 0.34 } as const;

/** Clearances of the whole row together with the ground below its flags, metres. */
export const MIN_WALL_CLEARANCE_M = 3.5;
export const MIN_ROAD_CLEARANCE_M = 2.5;
/** From every line of nav.bin on which people walk. */
export const MIN_WALK_LINE_CLEARANCE_M = 2;
export const MIN_CROSSING_CLEARANCE_M = 3;
export const MIN_STAIR_CLEARANCE_M = 2;
export const MIN_HOLE_CLEARANCE_M = 2;
export const MIN_WATER_CLEARANCE_M = 2;
/** From trunks and lamps. The crown of a tree must not reach the cloth either. */
export const MIN_TREE_CLEARANCE_M = 3;
export const MIN_CROWN_CLEARANCE_M = 0.3;
/** From benches and other furniture, and from shrubs. */
export const MIN_FURNITURE_CLEARANCE_M = 1.5;
export const MIN_SHRUB_CLEARANCE_M = 1;
/** From everything that another module draws, from the ground models of the landmarks, and from every spot that answers E. */
export const MIN_NEIGHBOUR_CLEARANCE_M = 4;
/** From places of missions and activities in public/content. */
export const MIN_MISSION_CLEARANCE_M = 2;
/** Largest difference between the foot of a pole and the ground anywhere below its base, metres. */
export const MAX_FOOT_GAP_M = 0.02;

/** Number of the design, which is also its row in the atlas. */
export const DESIGN = { taegeukgi: 0, crimson: 1, stoneTower: 2 } as const;
export interface PoleSpec {
  readonly id: 'left' | 'centre' | 'right';
  /** Place in the row, metres to the right of the middle. */
  readonly u: number;
  /** From the ground to the tip of the finial, metres. */
  readonly height: number;
  readonly design: number;
}
/** Height of the poles at the sides. The one in the middle is taller. */
export const SIDE_HEIGHT_M = 6.8;
export const CENTRE_HEIGHT_M = 7.4;
export const POLES: readonly PoleSpec[] = [
  { id: 'left', u: -POLE_SPACING_M, height: SIDE_HEIGHT_M, design: DESIGN.crimson },
  { id: 'centre', u: 0, height: CENTRE_HEIGHT_M, design: DESIGN.taegeukgi },
  { id: 'right', u: POLE_SPACING_M, height: SIDE_HEIGHT_M, design: DESIGN.stoneTower },
];

export type FlagSiteId = 'main_gate' | 'main_hall' | 'minju_square' | 'business' | 'hana_square';
export interface FlagSite {
  readonly id: FlagSiteId;
  readonly index: number;
  readonly label: string;
  /** Foot of the pole in the middle. */
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The front looks towards (sin yaw, cos yaw). */
  readonly yaw: number;
}

export const FLAG_SITES: readonly FlagSite[] = [
  { id: 'main_gate', index: 0, label: '정문·중앙광장 진입부 남서쪽 잔디', x: -19.25, z: 50, yaw: 0.877 },
  { id: 'main_hall', index: 1, label: '본관 앞 동쪽, 중앙광장 상단 잔디 외곽', x: -124.5, z: -143.75, yaw: 0.762 },
  { id: 'minju_square', index: 2, label: '민주광장과 4.18기념관 사이 잔디', x: -89, z: 131.5, yaw: 0.609 },
  { id: 'business', index: 3, label: '경영대학 광장, 경영본관과 LG-POSCO경영관 앞', x: 50, z: -239.75, yaw: -0.346 },
  { id: 'hana_square', index: 4, label: '하나스퀘어 광장, 과학도서관 방향', x: -712.5, z: 375.25, yaw: 0.694 },
];
export const SITE_COUNT = FLAG_SITES.length;
export const POLE_COUNT = SITE_COUNT * POLES.length;

/** Above this value of environment.night the flags are lit, and from the second one on at full strength. */
export const LIGHTS_ON_AT = 0.35;
export const LIGHTS_FULL_AT = 0.65;

/** 0 by day, a first dim light just above LIGHTS_ON_AT, 1 from LIGHTS_FULL_AT on. */
export function lightStrength(night: number): number {
  if (!(night > LIGHTS_ON_AT)) return 0;
  const t = Math.min(1, (night - LIGHTS_ON_AT) / (LIGHTS_FULL_AT - LIGHTS_ON_AT));
  return 0.3 + 0.7 * t * t * (3 - 2 * t);
}

/** A point of a row's frame on the map. */
export function pointOf(s: Pick<FlagSite, 'x' | 'z' | 'yaw'>, u: number, v: number): [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
}
