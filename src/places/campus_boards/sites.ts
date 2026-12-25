/**
 * Placements and rules of the independent GameModule 'campus_boards': eight bulletin boards on pedestrian ground.
 *
 * Every place was searched on public/data/world.json together with the lists of trees, lamps, benches and props of the other
 * modules. tests/places/campus_boards.test.ts repeats the checks. Boards have no collider, so nobody can get stuck on one.
 */
export const MODULE_NAME = 'campus_boards';

/** The board offers its prompt within this horizontal distance, metres. */
export const READ_RADIUS_M = 2.6;
/** An open notice closes beyond this distance, metres. */
export const LEAVE_RADIUS_M = 3.5;
/** Boards on another level, such as the basement below 중앙광장, are out of reach. */
export const MAX_HEIGHT_GAP_M = 2;

/** Boards are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 110;
export const MAX_DRAW_CALLS = 4;

export const MIN_ROAD_CLEARANCE_M = 1.8;
export const MIN_SPOT_CLEARANCE_M = 3;

/** Half width and half depth of a board on the ground plane, its glass roof included. */
export const HALF_W_M = 1.6;
export const HALF_D_M = 0.5;

/** SaveV1.progress key. Bit n is set once the board with index n has been read. */
export const READ_KEY = 'boards.read';
export const COMPLETE_REWARD_WON = 3000;
/** Reason in 'money.changed'. */
export const REWARD_REASON = 'campus_boards';
export const COLLECTION_TITLE = '안암 소식통';

export interface BoardSite {
  readonly id: string;
  /** Bit in the save, cell in the poster atlas and number on the card. Never reorder. */
  readonly index: number;
  /** Sign above the board and head of the card. */
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The front looks towards (sin yaw, cos yaw), where the path is. */
  readonly yaw: number;
}

export const BOARD_SITES: readonly BoardSite[] = [
  { id: 'minju_plaza', index: 0, label: '민주광장', x: -101, z: 91, yaw: -2.094 },
  // Beside the stairs down to the basement on the side of 백주년기념삼성관.
  { id: 'central_underground', index: 1, label: '중앙광장 지하', x: 21, z: -86, yaw: 2.356 },
  // On 다람쥐길, where it passes the north side of 본관.
  { id: 'main_hall_walk', index: 2, label: '본관 산책로', x: -164, z: -186, yaw: 0.896 },
  // The path from 정경관 past 인문사회관 to 문과대학.
  { id: 'jeonggyeong_mungwa', index: 3, label: '정경·문과대', x: -311, z: 50.5, yaw: 2.356 },
  { id: 'aegineung_union', index: 4, label: '애기능 학생회관', x: -611, z: 444.5, yaw: -0.524 },
  { id: 'anam_hospital_garden', index: 5, label: '안암병원 정원', x: -615.5, z: 207, yaw: 3.142 },
  { id: 'beophu_entry', index: 6, label: '법후 초입', x: -98, z: -388, yaw: 1.833 },
  { id: 'chamsari_plaza', index: 7, label: '참살이길', x: -405.5, z: 482.5, yaw: -1.571 },
];

export const BOARD_COUNT = BOARD_SITES.length;
export const ALL_READ = (1 << BOARD_COUNT) - 1;

/** The set of boards in a stored value. Values that no game could have written count as nothing read. */
export function readMask(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= ALL_READ ? value : 0;
}

export function countRead(mask: number): number {
  let n = 0;
  for (const s of BOARD_SITES) if (mask & (1 << s.index)) n++;
  return n;
}

/** Closest board within reach on the same level, or null. */
export function nearestBoard(
  p: { readonly x: number; readonly y: number; readonly z: number },
  footY: (site: BoardSite) => number,
  radius = READ_RADIUS_M,
): BoardSite | null {
  let best: BoardSite | null = null;
  let gap = radius;
  for (const s of BOARD_SITES) {
    const d = Math.hypot(p.x - s.x, p.z - s.z);
    if (d > gap || Math.abs(p.y - footY(s)) > MAX_HEIGHT_GAP_M) continue;
    best = s;
    gap = d;
  }
  return best;
}
