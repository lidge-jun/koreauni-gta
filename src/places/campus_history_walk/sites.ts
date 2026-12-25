/**
 * Placements and rules of the independent GameModule 'campus_history_walk': six outdoor panels on 120 years of 고려대학교.
 *
 * Every place was searched on public/data/world.json and nav.bin together with the drawn geometry, the models of the landmarks and the
 * E spots of the other modules, then frozen here. tests/places/campus_history_walk.test.ts repeats the checks. Panels have no collider, so
 * nobody can get stuck on one.
 */
export const MODULE_NAME = 'campus_history_walk';

/** A panel offers its card within this horizontal distance from its middle, metres. */
export const READ_RADIUS_M = 2.8;
/** An open card closes beyond this distance, metres. */
export const LEAVE_RADIUS_M = 4;
/** Panels on another level, such as the basement below 중앙광장, are out of reach. */
export const MAX_HEIGHT_GAP_M = 2;

/** Panels are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 120;
export const MAX_DRAW_CALLS = 3;

/** Clearances of the whole footprint, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
export const MIN_ROAD_CLEARANCE_M = 1.5;
/** Free passage beside every line of nav.bin on which people walk. */
export const MIN_WALK_LINE_CLEARANCE_M = 1.8;
/** The city lays a low stone border 1.2 m beside its footpaths, where the lawn begins. It must not run below a plinth. */
export const MIN_PATH_CLEARANCE_M = 1.3;
/** From everything that another module draws, and from every spot that answers E. */
export const MIN_NEIGHBOUR_CLEARANCE_M = 3.5;
/** From 4.18 기념탑, the booths of campus_club_fair and the boards of campus_boards. */
export const MIN_MEMORIAL_CLEARANCE_M = 6;
export const MIN_MISSION_CLEARANCE_M = 3;
export const MIN_PROP_CLEARANCE_M = 1.6;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 2;
export const MIN_STAIR_CLEARANCE_M = 1;
/** Largest gap between the lowest course of the plinth and the ground below it. */
export const MAX_FOOT_GAP_M = 0.02;

/** Half width and half depth of a panel on the ground plane, its plinth included, metres. */
export const HALF_W_M = 1.1;
export const HALF_D_M = 0.55;

/** SaveV1.progress key. Bit n is set once the panel with index n has been read. */
export const READ_KEY = 'history.read';
export const COMPLETE_REWARD_WON = 3000;
/** Reason in 'money.changed'. */
export const REWARD_REASON = 'campus_history_walk';
export const COMPLETE_TITLE = '고려대 120년 역사 산책 완주';

export type HistoryId = 'boseong_1905' | 'main_hall_1934' | 'university_1946' | 'april18_1960' | 'goyeonjeon_1965' | 'science_med_campus';

export interface HistorySite {
  readonly id: HistoryId;
  /** Bit in the save and cell in the atlas. Never reorder. */
  readonly index: number;
  /** Year on the badge of the card and on the plinth. */
  readonly year: string;
  readonly place: string;
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The panel looks towards (sin yaw, cos yaw), where its reader stands. */
  readonly yaw: number;
}

export const HISTORY_SITES: readonly HistorySite[] = [
  // On the lawn beside the walk that leads from 정문 along 중앙광장.
  { id: 'boseong_1905', index: 0, year: '1905', place: '정문 안쪽 산책로', x: 18, z: -40.5, yaw: -1.8 },
  // On the lawn in front of 본관: whoever reads it sees the hall behind the panel.
  { id: 'main_hall_1934', index: 1, year: '1934', place: '본관 앞 잔디밭', x: -126, z: -99.25, yaw: 0.85 },
  { id: 'university_1946', index: 2, year: '1946', place: '중앙도서관 앞', x: 23, z: -266, yaw: 0.85 },
  { id: 'april18_1960', index: 3, year: '1960', place: '민주광장 서쪽', x: -141.5, z: 108, yaw: 3 },
  { id: 'goyeonjeon_1965', index: 4, year: '1965', place: '중앙광장 남쪽 산책로', x: -27.5, z: 57, yaw: -1.8 },
  { id: 'science_med_campus', index: 5, year: '2006~', place: '하나스퀘어 광장', x: -722, z: 397, yaw: 0.52 },
];

export const SITE_COUNT = HISTORY_SITES.length;
export const ALL_READ = (1 << SITE_COUNT) - 1;

export const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');

/** The set of panels in a stored value. Values that no game could have written count as nothing read. */
export function readMask(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= ALL_READ ? value : 0;
}

export function countRead(mask: number): number {
  let n = 0;
  for (let i = 0; i < SITE_COUNT; i++) if (mask & (1 << i)) n++;
  return n;
}

/** Closest panel within reach on the same level, or null. */
export function nearestPanel(
  p: { readonly x: number; readonly y: number; readonly z: number },
  footY: (site: HistorySite) => number,
  radius = READ_RADIUS_M,
): HistorySite | null {
  let best: HistorySite | null = null;
  // Squares, because Math.hypot makes an array in every call and this runs in every tick.
  let gap = radius * radius;
  for (let i = 0; i < SITE_COUNT; i++) {
    const s = HISTORY_SITES[i]!;
    const d = (p.x - s.x) ** 2 + (p.z - s.z) ** 2;
    // Written so that a position that is not a number is out of reach.
    if (!(d <= gap) || !(Math.abs(p.y - footY(s)) <= MAX_HEIGHT_GAP_M)) continue;
    best = s;
    gap = d;
  }
  return best;
}

/** From this value of environment.night on the panels are lit, and from the second one on at full strength. */
export const LIGHTS_ON_AT = 0.35;
export const LIGHTS_FULL_AT = 0.65;

/** 0 by day, a first dim light from LIGHTS_ON_AT on, 1 from LIGHTS_FULL_AT on. */
export function lightStrength(night: number): number {
  if (!(night >= LIGHTS_ON_AT)) return 0;
  const t = Math.min(1, (night - LIGHTS_ON_AT) / (LIGHTS_FULL_AT - LIGHTS_ON_AT));
  return 0.3 + 0.7 * t * t * (3 - 2 * t);
}

/** A point of a panel's frame on the map: u to the right of its reader, v towards the reader. */
export function pointOf(s: Pick<HistorySite, 'x' | 'z' | 'yaw'>, u: number, v: number): [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
}
