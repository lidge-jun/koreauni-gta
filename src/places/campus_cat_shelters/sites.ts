/**
 * Placements and rules of the independent GameModule 'campus_cat_shelters': five feeding stations for the cats of the campus.
 *
 * Every place was searched on public/data/world.json and nav.bin together with the drawn geometry and the E spots of the other modules,
 * then frozen here. tests/places/campus_cat_shelters.test.ts repeats the checks. The shelters have no collider, so nobody can get stuck.
 *
 * Frame of a shelter: u to its left-hand side seen from the front, v towards the visitors, y up from the height of the site.
 */
export const MODULE_NAME = 'campus_cat_shelters';

/** A shelter answers E within this horizontal distance from its middle, metres. */
export const CARE_RADIUS_M = 2.6;
/** An open card closes beyond this distance, metres. */
export const LEAVE_RADIUS_M = 3.6;
/** Shelters on another level are out of reach. */
export const MAX_HEIGHT_GAP_M = 2;

/** Shelters are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 120;
export const MAX_DRAW_CALLS = 4;

/** Half width and half depth of a shelter on the ground plane, its notice board included, metres. */
export const HALF_W_M = 0.72;
export const HALF_D_M = 0.56;

export const MIN_WALL_CLEARANCE_M = 1.5;
export const MIN_ROAD_CLEARANCE_M = 1;
export const MIN_CROSSING_CLEARANCE_M = 3;
export const MIN_STAIR_CLEARANCE_M = 1;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_PROP_CLEARANCE_M = 0.6;
/** Free passage. Half of it stays open beside every line of nav.bin on which people walk. */
export const MIN_PASSAGE_M = 1.8;
/** From the paving of a footpath. The city lays a low stone border beside it. */
export const MIN_PATH_CLEARANCE_M = 0.3;

/** SaveV1.progress key. Bit n is set once the shelter with index n has been cared for. */
export const FED_KEY = 'catshelters.fed';
export const COMPLETE_REWARD_WON = 2500;
/** Reason in 'money.changed'. */
export const REWARD_REASON = 'campus_cat_shelters';
export const COMPLETE_TITLE = '고대 냥이 수호자';

export const CARE_PROMPT = '고양이 급식소 돌보기 — 사료·물 채우기';
export const CLOSE_PROMPT = '돌봄 카드 닫기';

export type ShelterId = 'aegineung_cheese' | 'sk_future_tuxedo' | 'squirrel_calico' | 'minju_black' | 'central_mackerel';

export interface ShelterSite {
  readonly id: ShelterId;
  /** Bit in the save and column in the atlas. Never reorder. */
  readonly index: number;
  /** As painted on the notice board. */
  readonly name: string;
  readonly place: string;
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The entrance looks towards (sin yaw, cos yaw), where the path is. */
  readonly yaw: number;
}

export const SHELTER_SITES: readonly ShelterSite[] = [
  { id: 'aegineung_cheese', index: 0, name: '애기능 치즈 쉼터', place: '애기능 동산 숲길 가장자리', x: -650, z: 454, yaw: 2.09 },
  { id: 'sk_future_tuxedo', index: 1, name: '미래관 턱시도 쉼터', place: 'SK미래관에서 육생비오톱 가는 길', x: -54, z: 40.5, yaw: 0.85 },
  { id: 'squirrel_calico', index: 2, name: '다람쥐길 삼색이 쉼터', place: '인촌기념관 진입 산책로 가장자리', x: -253.5, z: -151.5, yaw: -1.62 },
  { id: 'minju_black', index: 3, name: '민주광장 까망이 쉼터', place: '민주광장 외곽 나무 그늘', x: -72, z: 96, yaw: -0.75 },
  { id: 'central_mackerel', index: 4, name: '중광 고등어 쉼터', place: '중앙광장 동쪽 산책로 옆 잔디', x: 4, z: -46, yaw: -1.07 },
];

export const SHELTER_COUNT = SHELTER_SITES.length;
export const ALL_FED = (1 << SHELTER_COUNT) - 1;

export const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');

/** The set of shelters in a stored value. Values that no game could have written count as nothing done. */
export function fedMask(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= ALL_FED ? value : 0;
}

export function countFed(mask: number): number {
  let n = 0;
  for (let i = 0; i < SHELTER_COUNT; i++) if (mask & (1 << i)) n++;
  return n;
}

/** Closest shelter within reach on the same level, or null. */
export function nearestShelter(
  p: { readonly x: number; readonly y: number; readonly z: number },
  footY: (site: ShelterSite) => number,
  radius = CARE_RADIUS_M,
): ShelterSite | null {
  let best: ShelterSite | null = null;
  // Squares, because Math.hypot makes an array in every call and this runs in every tick.
  let gap = radius * radius;
  for (let i = 0; i < SHELTER_COUNT; i++) {
    const s = SHELTER_SITES[i]!;
    const d = (p.x - s.x) ** 2 + (p.z - s.z) ** 2;
    // Written so that a position that is not a number is out of reach.
    if (!(d <= gap) || !(Math.abs(p.y - footY(s)) <= MAX_HEIGHT_GAP_M)) continue;
    best = s;
    gap = d;
  }
  return best;
}

/** A point of a shelter's frame on the map. */
export function pointOf(s: Pick<ShelterSite, 'x' | 'z' | 'yaw'>, u: number, v: number): [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
}
