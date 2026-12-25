/**
 * Placements, words and rules of the independent GameModule 'campus_viewpoints': five places on the campus with a view.
 *
 * Every place was searched on public/data/world.json together with the collision meshes of the landmarks, everything the other campus
 * modules draw, and every spot that answers E. tests/places/campus_viewpoints.test.ts repeats the checks.
 */
export const MODULE_NAME = 'campus_viewpoints';

/** The view is offered within this horizontal distance from the middle of a viewpoint, metres. */
export const LOOK_RADIUS_M = 2.5;
/** Whoever is carried further away than this while looking has left, metres. */
export const LEAVE_RADIUS_M = 4;
/** Viewpoints on another level are out of reach, metres. */
export const MAX_HEIGHT_GAP_M = 2;

/** Viewpoints are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 120;
export const MAX_DRAW_CALLS = 3;

export const MIN_ROAD_CLEARANCE_M = 1.5;
export const MIN_SPOT_CLEARANCE_M = 3.5;
export const MIN_FIXTURE_CLEARANCE_M = 0.5;

/** Half width and half depth of the stone and the medallion on the ground plane, metres. */
export const HALF_W_M = 0.72;
export const HALF_D_M = 1.32;
/** Middle of the stone and of the medallion in front of it, metres towards the visitor. */
export const STONE_V_M = -0.95;
export const MEDALLION_V_M = 0.6;

export const HEAL = 20;
export const MAX_HEALTH = 100;
/** SaveV1.progress key. Bit n is set once the view with index n has been seen. */
export const SEEN_KEY = 'views.seen';
export const COMPLETE_REWARD_WON = 3000;
/** Reason in 'money.changed'. */
export const PAY_REASON = 'campus_viewpoints';
export const COMPLETE_TITLE = '안암 산책가';

/** The HUD draws the key E in front of it. */
export const LOOK_PROMPT = '캠퍼스 풍경 감상하기';
/** Holds the key E while the view lasts. The HUD is hidden then, and the caption names the keys. */
export const BACK_PROMPT = '돌아가기';

export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface ViewSite {
  readonly id: string;
  /** Bit in the save and cell in the atlas. Never reorder. */
  readonly index: number;
  readonly name: string;
  /** One line of the caption. */
  readonly line: string;
  readonly x: number;
  readonly z: number;
  /** Middle of the panorama. */
  readonly lookTarget: Point3;
  /** What the sign says lies there. */
  readonly towards: string;
  /** Rotation about y in radians. The view goes to (-sin yaw, -cos yaw), and the visitor stands on the other side of the stone. */
  readonly yaw: number;
  /** Height of the camera above the ground, metres. It rises like a crane until it looks over the trees around the place. */
  readonly rise: number;
  /** Vertical angle of view, degrees. */
  readonly fov: number;
}

const facing = (s: Omit<ViewSite, 'yaw'>): ViewSite => ({ ...s, yaw: Math.atan2(s.x - s.lookTarget.x, s.z - s.lookTarget.z) });

export const VIEW_SITES: readonly ViewSite[] = [
  facing({
    id: 'main_hall_plaza', index: 0, name: '본관·중앙광장 전망', line: '잔디 너머 돌집 하나, 백 년의 아침이 그 앞에 모입니다.',
    x: 23, z: -37, lookTarget: { x: -153, y: 17, z: -137 }, towards: '본관', rise: 10.5, fov: 44,
  }),
  facing({
    id: 'inchon_hill', index: 1, name: '인촌기념관 언덕 전망', line: '언덕 위 석조 지붕에 노을이 가장 먼저 닿습니다.',
    x: -253, z: -69.5, lookTarget: { x: -283, y: 27, z: -154 }, towards: '인촌기념관', rise: 10.5, fov: 50,
  }),
  facing({
    id: 'aegineung_trail', index: 2, name: '애기능 동산 숲길 전망', line: '실험실 불빛 사이로 숲길 한 줄기가 숨을 고릅니다.',
    x: -633.5, z: 432, lookTarget: { x: -598, y: 13, z: 565 }, towards: '애기능 동산', rise: 9.5, fov: 50,
  }),
  facing({
    id: 'hana_square', index: 3, name: '자연계·하나스퀘어 전망', line: '유리 지붕에 구름이 비치면 강의실도 잠시 하늘이 됩니다.',
    x: -706, z: 378.5, lookTarget: { x: -764, y: 11, z: 402 }, towards: '하나스퀘어', rise: 9.5, fov: 52,
  }),
  facing({
    id: 'gaeunsan_ridge', index: 4, name: '개운산·북악 방면 캠퍼스 전망', line: '능선에 서면 안암의 하루가 손바닥만큼 펼쳐집니다.',
    x: -717.5, z: -464, lookTarget: { x: -160, y: 20, z: -80 }, towards: '인문사회계 캠퍼스', rise: 13, fov: 46,
  }),
];

export const VIEW_COUNT = VIEW_SITES.length;
export const ALL_SEEN = (1 << VIEW_COUNT) - 1;

export const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');

/** The set of views in a stored value. Values that no game could have written count as nothing seen. */
export function seenMask(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= ALL_SEEN ? value : 0;
}

export function countSeen(mask: number): number {
  let n = 0;
  for (const s of VIEW_SITES) if (mask & (1 << s.index)) n++;
  return n;
}

/** Closest viewpoint within reach on the same level, or null. */
export function nearestView(p: Point3, footY: (site: ViewSite) => number, radius = LOOK_RADIUS_M): ViewSite | null {
  let best: ViewSite | null = null;
  let gap = radius;
  for (const s of VIEW_SITES) {
    const d = Math.hypot(p.x - s.x, p.z - s.z);
    // Written so that a position that is not a number is out of reach.
    if (!(d <= gap) || !(Math.abs(p.y - footY(s)) <= MAX_HEIGHT_GAP_M)) continue;
    best = s;
    gap = d;
  }
  return best;
}

/** A point of a viewpoint: u to the right of the visitor, v towards the visitor. */
export const pointOf = (s: Pick<ViewSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];

const WINDS = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'] as const;

/** Compass bearing of the view, whole degrees clockwise from north. North is -z. */
export const bearingOf = (s: Pick<ViewSite, 'yaw'>): number => ((Math.round((-s.yaw * 180) / Math.PI) % 360) + 360) % 360;
export const windOf = (bearing: number): string => WINDS[Math.round(bearing / 22.5) % 16]!;
