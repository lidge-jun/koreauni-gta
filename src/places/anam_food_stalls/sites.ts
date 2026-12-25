/**
 * Placements, menus and rules of the independent GameModule 'anam_food_stalls': five street food stalls around the campus.
 *
 * Every place was searched on public/data/world.json together with the lists of trees, lamps, benches, props and E spots of the other
 * modules. tests/places/anam_food_stalls.test.ts repeats the checks. Stalls have no collider, so nobody can get stuck on one.
 */
export const MODULE_NAME = 'anam_food_stalls';

/** A stall offers its food within this horizontal distance from its middle, metres. */
export const EAT_RADIUS_M = 2.6;
/** Stalls on another level are out of reach, metres. */
export const MAX_HEIGHT_GAP_M = 2;
/** After a bite the stall offers nothing for this long, so that a second press does not pay twice, seconds. */
export const CHEW_S = 1;

/** Stalls are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 120;
export const MAX_DRAW_CALLS = 4;

export const MIN_ROAD_CLEARANCE_M = 1.8;
export const MIN_SPOT_CLEARANCE_M = 3;

/** From this value of environment.night on the lamps are lit. Below it they are off. */
export const LAMPS_ON_AT = 0.45;
export const LAMPS_FULL_AT = 0.72;

export const MAX_HEALTH = 100;
/** SaveV1.progress key. Bit n is set once the food of the stall with index n has been eaten. */
export const TASTED_KEY = 'stalls.tasted';
export const COMPLETE_REWARD_WON = 5000;
/** Reason in 'money.changed', for the price and for the reward. */
export const PAY_REASON = 'anam_food_stalls';
export const COMPLETE_TITLE = '안암 야식 미식가';

export type StallKind = 'toast' | 'bungeo' | 'tent' | 'bunsik' | 'cupbap';

export interface StallSite {
  readonly id: string;
  /** Bit in the save and cell in the atlas. Never reorder. */
  readonly index: number;
  readonly kind: StallKind;
  readonly place: string;
  readonly label: string;
  readonly menu: string;
  readonly priceWon: number;
  readonly heal: number;
  /** Said after the first visit, and after every later one. */
  readonly lines: readonly [first: string, again: string];
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. Guests stand on the side of (sin yaw, cos yaw). */
  readonly yaw: number;
  /** Half width and half depth on the ground plane, awning, stools and handles included, metres. */
  readonly halfW: number;
  readonly halfD: number;
  /** follow: a cart on wheels leans with the slope. level: a tent stands upright and its poles reach down to the ground. */
  readonly footing: 'follow' | 'level';
}

export const STALL_SITES: readonly StallSite[] = [
  {
    id: 'toast_main_gate', index: 0, kind: 'toast', place: '고대 정문 앞', label: '고대토스트 카트', menu: '고대토스트', priceWon: 3500, heal: 25,
    lines: ['양배추 달걀에 설탕 솔솔. 1교시 지각도 용서되는 맛입니다.', '철판에서 바로 접어 준 토스트. 정문을 지나기 전에 사라졌습니다.'],
    x: 3.5, z: 11, yaw: -2.62, halfW: 1.15, halfD: 0.8, footing: 'follow',
  },
  {
    id: 'bungeo_chamsari', index: 1, kind: 'bungeo', place: '참살이길', label: '붕어빵·호떡 리어카', menu: '붕어빵 3개', priceWon: 2000, heal: 18,
    lines: ['머리부터 먹느냐 꼬리부터 먹느냐, 과방 토론이 다시 시작됩니다.', '팥이 꼬리까지 꽉 찼습니다. 참살이길 겨울은 이 맛에 버팁니다.'],
    x: -403.5, z: 465.75, yaw: -1.22, halfW: 1.2, halfD: 0.85, footing: 'follow',
  },
  {
    id: 'tent_anam_station', index: 2, kind: 'tent', place: '안암역 앞', label: '주황 포장마차', menu: '어묵·가락우동', priceWon: 4500, heal: 35,
    lines: ['막차를 보내고 마시는 어묵 국물. 내일 9시 수업은 내일 생각합니다.', '김 서린 비닐 너머로 안암역 불빛이 번집니다. 국물은 무한 리필입니다.'],
    x: -456, z: 199, yaw: 0, halfW: 1.6, halfD: 1.25, footing: 'level',
  },
  {
    id: 'bunsik_beophu', index: 3, kind: 'bunsik', place: '법후 초입', label: '고시촌 분식 매대', menu: '떡볶이·어묵', priceWon: 3000, heal: 22,
    lines: ['법전보다 두꺼운 떡, 판례보다 매운 국물입니다.', '이쑤시개 하나로 나눠 먹던 고시촌 저녁. 합격하면 순대도 추가합니다.'],
    x: -101, z: -394, yaw: 2.09, halfW: 1.35, halfD: 0.95, footing: 'follow',
  },
  {
    id: 'cupbap_aegineung', index: 4, kind: 'cupbap', place: '애기능 학생회관 옆', label: '야간 컵밥 카트', menu: '스팸마요 컵밥', priceWon: 4000, heal: 30,
    lines: ['실험 결과는 안 나와도 컵밥은 2분이면 나옵니다.', '스팸 여섯 조각에 마요 두 바퀴. 애기능 밤샘의 표준 연료입니다.'],
    x: -616.75, z: 447, yaw: 2.62, halfW: 1.2, halfD: 0.85, footing: 'follow',
  },
];

export const STALL_COUNT = STALL_SITES.length;
export const ALL_TASTED = (1 << STALL_COUNT) - 1;

export const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');
/** The HUD draws the key E in front of it. */
export const promptOf = (s: StallSite): string => s.menu + ' 사먹기 (' + won(s.priceWon) + ')';

/** The set of stalls in a stored value. Values that no game could have written count as nothing eaten. */
export function tastedMask(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= ALL_TASTED ? value : 0;
}

export function countTasted(mask: number): number {
  let n = 0;
  for (const s of STALL_SITES) if (mask & (1 << s.index)) n++;
  return n;
}

/** Closest stall within reach on the same level, or null. */
export function nearestStall(
  p: { readonly x: number; readonly y: number; readonly z: number },
  footY: (site: StallSite) => number,
  radius = EAT_RADIUS_M,
): StallSite | null {
  let best: StallSite | null = null;
  let gap = radius;
  for (const s of STALL_SITES) {
    const d = Math.hypot(p.x - s.x, p.z - s.z);
    // Written so that a position that is not a number is out of reach.
    if (!(d <= gap) || !(Math.abs(p.y - footY(s)) <= MAX_HEIGHT_GAP_M)) continue;
    best = s;
    gap = d;
  }
  return best;
}

/** 0 by day, a first dim light from LAMPS_ON_AT on, 1 from LAMPS_FULL_AT on. */
export function lampStrength(night: number): number {
  if (!(night >= LAMPS_ON_AT)) return 0;
  const t = Math.min(1, (night - LAMPS_ON_AT) / (LAMPS_FULL_AT - LAMPS_ON_AT));
  return 0.4 + 0.6 * t * t * (3 - 2 * t);
}
