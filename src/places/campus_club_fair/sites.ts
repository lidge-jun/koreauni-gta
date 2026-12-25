/**
 * Placements and rules of the independent GameModule 'campus_club_fair': six tents of the 동아리 박람회.
 *
 * Every place was searched on public/data/world.json and nav.bin together with the drawn geometry and the E spots of the other modules,
 * then frozen here. tests/places/campus_club_fair.test.ts repeats the checks. Tents have no collider, so nobody can get stuck on one.
 */
export const MODULE_NAME = 'campus_club_fair';

/** A tent offers its card within this horizontal distance from its middle, metres. */
export const VISIT_RADIUS_M = 3;
/** An open card closes beyond this distance, metres. */
export const LEAVE_RADIUS_M = 4;
/** Tents on another level, such as the basement below 중앙광장, are out of reach. */
export const MAX_HEIGHT_GAP_M = 2;

/** Tents are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 120;
export const MAX_DRAW_CALLS = 4;

export const MIN_WALL_CLEARANCE_M = 2.2;
export const MIN_ROAD_CLEARANCE_M = 2;
export const MIN_PROP_CLEARANCE_M = 2;
export const MIN_SPOT_CLEARANCE_M = 3;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 2;
export const MIN_STAIR_CLEARANCE_M = 1;
/** The city lays a low stone border 1.2 m beside its footpaths, where the lawn begins. It must not run below a deck. */
export const MIN_PATH_CLEARANCE_M = 1.3;
/** Free half of a passage beside every line of nav.bin on which people walk. */
export const MIN_WALK_LINE_CLEARANCE_M = 0.9;
/** Largest gap between the foot of a tent and the ground below it. */
export const MAX_FOOT_GAP_M = 0.03;

/** Half width and half depth of a tent on the ground plane, everything that belongs to it included, metres. */
export const HALF_W_M = 1.9;
export const HALF_D_M = 1.5;

/** SaveV1.progress key. Bit n is set once the tent with index n has been visited. */
export const VISITED_KEY = 'clubfair.visited';
export const COMPLETE_REWARD_WON = 4000;
/** Reason in 'money.changed'. */
export const REWARD_REASON = 'campus_club_fair';
export const COMPLETE_TITLE = '동아리 박람회 투어 완료';

export type BoothKind = 'cheer' | 'band' | 'photo' | 'robotics' | 'volunteer' | 'goods';
export type FairZone = 'minju_plaza' | 'main_hall' | 'central_plaza';

export interface BoothSite {
  readonly id: BoothKind;
  /** Bit in the save and cell in the atlas. Never reorder. */
  readonly index: number;
  readonly zone: FairZone;
  readonly place: string;
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The counter looks towards (sin yaw, cos yaw), where the path is. */
  readonly yaw: number;
  /** Colours of the canopy, sRGB hex: the main one, and the one of its corners and back wall. */
  readonly main: number;
  readonly second: number;
}

export const BOOTH_SITES: readonly BoothSite[] = [
  { id: 'cheer', index: 0, zone: 'minju_plaza', place: '민주광장', x: -74.5, z: 121, yaw: 0.88, main: 0x9c0a2f, second: 0xf3ead8 },
  { id: 'band', index: 1, zone: 'minju_plaza', place: '민주광장', x: -103.5, z: 98, yaw: -2.3, main: 0x2b2730, second: 0xc93a4a },
  { id: 'photo', index: 2, zone: 'main_hall', place: '본관 앞 잔디밭', x: -134.5, z: -93.5, yaw: -2.29, main: 0x2e6a70, second: 0xefe6d2 },
  { id: 'robotics', index: 3, zone: 'central_plaza', place: '중앙광장 동쪽 산책로', x: 30.5, z: -42.5, yaw: 1.57, main: 0x2453a6, second: 0xe8edf2 },
  { id: 'volunteer', index: 4, zone: 'main_hall', place: '본관 앞 잔디밭', x: -110.5, z: -120, yaw: -2.29, main: 0x3b8a55, second: 0xf6e7b4 },
  { id: 'goods', index: 5, zone: 'central_plaza', place: '중앙광장 남쪽 산책로', x: -18.5, z: 36.5, yaw: 0.86, main: 0xd9a22e, second: 0xf6ecd4 },
];

export const BOOTH_COUNT = BOOTH_SITES.length;
export const ALL_VISITED = (1 << BOOTH_COUNT) - 1;

export const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');

/** The set of tents in a stored value. Values that no game could have written count as nothing visited. */
export function visitedMask(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= ALL_VISITED ? value : 0;
}

export function countVisited(mask: number): number {
  let n = 0;
  for (let i = 0; i < BOOTH_COUNT; i++) if (mask & (1 << i)) n++;
  return n;
}

/** Closest tent within reach on the same level, or null. */
export function nearestBooth(
  p: { readonly x: number; readonly y: number; readonly z: number },
  footY: (site: BoothSite) => number,
  radius = VISIT_RADIUS_M,
): BoothSite | null {
  let best: BoothSite | null = null;
  // Squares, because Math.hypot makes an array in every call and this runs in every tick.
  let gap = radius * radius;
  for (let i = 0; i < BOOTH_COUNT; i++) {
    const s = BOOTH_SITES[i]!;
    const d = (p.x - s.x) ** 2 + (p.z - s.z) ** 2;
    // Written so that a position that is not a number is out of reach.
    if (!(d <= gap) || !(Math.abs(p.y - footY(s)) <= MAX_HEIGHT_GAP_M)) continue;
    best = s;
    gap = d;
  }
  return best;
}

/** From this value of environment.night on the lamps are lit, and from the second one on at full strength. */
export const LAMPS_ON_AT = 0.4;
export const LAMPS_FULL_AT = 0.7;

/** 0 by day, a first dim light from LAMPS_ON_AT on, 1 from LAMPS_FULL_AT on. */
export function lampStrength(night: number): number {
  if (!(night >= LAMPS_ON_AT)) return 0;
  const t = Math.min(1, (night - LAMPS_ON_AT) / (LAMPS_FULL_AT - LAMPS_ON_AT));
  return 0.35 + 0.65 * t * t * (3 - 2 * t);
}

/** A point of a tent's frame on the map: u to its left-hand side seen from the front, v towards the visitors. */
export function pointOf(s: Pick<BoothSite, 'x' | 'z' | 'yaw'>, u: number, v: number): [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
}
