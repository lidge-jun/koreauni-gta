import type { Spot } from '../content.ts';

/** 고려대 분실물 찾기: what was lost, where it lies, what a find pays and how SaveV1 remembers it. */
export const MODULE_NAME = 'campus_lost_and_found';

/** SaveV1.progress key. Bit n is set once the item with index n has been picked up, so the value runs from 0 to 1023. */
export const FOUND_KEY = 'lost_found.mask';

export const FIND_WON = 1500;
export const COMPLETE_WON = 5000;
/** Reasons of 'money.changed'. */
export const FIND_REASON = 'lost_found:find';
export const COMPLETE_REASON = 'lost_found:complete';
/** Title for whoever has found all ten. */
export const LOST_FOUND_TITLE = '안암의 수호천사';

/** Reach of E on foot, metres on the ground plane. */
export const PICK_RADIUS_M = 2.5;
/** Within this distance the post about an item appears as a notice, once in a session, metres. */
export const POST_RADIUS_M = 24;
/** Whoever is on another floor can neither reach nor notice an item, metres. */
export const FLOOR_M = 2.4;
/** Items are left out beyond this distance from the camera on the ground plane, metres. */
export const CULL_DISTANCE_M = 80;
/** Outer edge of the ring on the ground. Every item lies inside it, metres. */
export const RING_RADIUS_M = 0.6;

export type LostItemId =
  | 'student_card' | 'earbuds_case' | 'economics_book' | 'crimson_umbrella' | 'tiger_keyring' | 'laptop_pouch' | 'lab_coat' | 'cheer_muffler' | 'pencil_case' | 'tumbler';

export interface LostItem {
  readonly id: LostItemId;
  /** Bit in the save. Never reorder. */
  readonly index: number;
  readonly name: string;
  readonly zone: string;
  /** One line in the manner of a post on 에브리타임. */
  readonly hint: string;
  /** What the owner says when the item comes back. */
  readonly ownerReply: string;
  readonly x: number;
  readonly z: number;
  /** Rotation about y in radians. The front looks towards (sin yaw, cos yaw), where people walk past. */
  readonly yaw: number;
  /** Won. */
  readonly reward: number;
}

type Row = readonly [id: LostItemId, name: string, zone: string, x: number, z: number, yaw: number, hint: string, ownerReply: string];
const ROWS: readonly Row[] = [
  ['student_card', '고대 학생증', '중앙광장 산책로', -25.5, 15.5, 3.12, '중광 산책로 잔디에 학생증 떨어져 있어요 주인 찾아요ㅠ', '헐 재발급 신청하려던 참이었어요. 진짜 감사합니다!'],
  ['earbuds_case', '무선 이어폰 케이스', '민주광장', -149.5, 159.5, 0.87, '민광 벽 쪽 잔디에 이어폰 케이스 있음 뚜껑 열려 있어요', '한쪽만 끼고 하루를 버텼어요. 은인이세요!'],
  ['economics_book', '경제학원론 전공책', '정경관', -323.5, 94, 0.86, '정경관 앞 풀밭에 경원 책 두고 가신 분? 형광펜 가득이던데', '내일이 시험인데 살았다... 학점 나오면 밥 살게요!'],
  ['crimson_umbrella', '크림슨 장우산', 'SK미래관', -101, 84, 0.84, '미래관 옆 잔디에 크림슨 장우산 누워 있어요 비 오기 전에 ㄱㄱ', '비 예보 보고 울 뻔했어요. 덕분에 안 젖겠네요!'],
  ['tiger_keyring', '호랑이 키링', '4.18기념관', -121, 175, 0.79, '418기념관 뒤쪽에 호랑이 키링 떨어짐 열쇠도 같이 달려 있어요', '자취방 열쇠까지 달려 있었는데! 우리 호랑이 고마워요.'],
  ['laptop_pouch', '노트북 파우치', 'LG-POSCO경영관', 93.5, -148.5, -1.11, '엘포관 벽 옆에 노트북 파우치 있어요 충전기도 같이 있음', '팀플 발표 자료가 거기 다 있었어요. 조원 모두가 감사드려요!'],
  ['lab_coat', '실험실 가운', '과학도서관', -671.5, 442, -2.42, '과도 뒤 산책로에 실험 가운 개어져 있어요 이공계 분 찾아가세요', '가운 없으면 실험실 못 들어가는데, 덕분에 출석 살렸어요!'],
  ['cheer_muffler', '응원 머플러', '녹지운동장', -795.5, -413.5, -2.58, '녹지 옆 잔디에 응원 머플러 떨어져 있음 고연전 가실 분 거 아닌가요', '이거 없으면 응원 못 해요! 다음 고연전 때 같이 뛰어요!'],
  ['pencil_case', '필통과 형광펜', '법학관', -97, -289.5, -1.95, '법학관 하늘정원 쪽에 필통이랑 형광펜 흩어져 있어요', '형광펜 색깔별로 다 있네요. 오늘도 법전 칠하러 갑니다!'],
  ['tumbler', '텀블러', '참살이길 카페거리', -461, 526, -1.81, '참살이길 카페 앞에 텀블러 세워져 있어요 아직 따뜻함', '텀블러 할인 못 받을 뻔했어요. 다음에 커피 한잔 살게요!'],
];

/**
 * All ten lie on open and even ground of public/data/world.json, within a few steps of a footpath. They were searched together with the furniture
 * of the city, everything the other modules draw and everything that answers E. tests/gameplay/campus_lost_and_found.test.ts repeats the measurements.
 */
export const LOST_ITEMS: readonly LostItem[] = Object.freeze(
  ROWS.map(([id, name, zone, x, z, yaw, hint, ownerReply], index) => Object.freeze({ id, index, name, zone, hint, ownerReply, x, z, yaw, reward: FIND_WON })),
);
export const ITEM_TOTAL = LOST_ITEMS.length;
export const ALL_FOUND = (1 << ITEM_TOTAL) - 1;

export const spotOf = (q: Pick<LostItem, 'x' | 'z'>): Spot => [q.x, q.z];
/** The words beside the key. */
export const promptOf = (q: Pick<LostItem, 'name'>): string => q.name + ' 줍기';

/** The set of items in a stored value. Values that no game could have written count as nothing found. */
export const maskOf = (value: unknown): number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= ALL_FOUND ? value : 0;

export function countOf(mask: number): number {
  let n = 0;
  for (let i = 0; i < ITEM_TOTAL; i++) n += (mask >> i) & 1;
  return n;
}

/** Index of the closest item that is not in the set and lies within the radius, or -1. */
export function nearestLost(x: number, z: number, mask: number, radius: number): number {
  let best = -1;
  let least = radius * radius;
  for (let i = 0; i < ITEM_TOTAL; i++) {
    if ((mask >> i) & 1) continue;
    const q = LOST_ITEMS[i]!;
    const d = (q.x - x) ** 2 + (q.z - z) ** 2;
    if (d <= least) { least = d; best = i; }
  }
  return best;
}

export const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');
