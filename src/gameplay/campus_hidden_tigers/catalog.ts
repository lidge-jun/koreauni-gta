import type { Spot } from '../content.ts';

/** 황금 호랑이 상 10종: where the hidden statues stand, what they pay and how SaveV1 remembers them. */
export const MODULE_NAME = 'campus_hidden_tigers';

/** SaveV1.progress key. Bit n is set once the statue with index n has been found, so the value runs from 0 to 1023. */
export const FOUND_KEY = 'tigers.found';

export const FIND_WON = 1000;
export const COMPLETE_WON = 10000;
/** Reasons of 'money.changed'. */
export const FIND_REASON = 'hidden_tigers:find';
export const COMPLETE_REASON = 'hidden_tigers:complete';
export const COMPLETE_TITLE = '고대 황금호랑이 수호자';
export const PROMPT = '황금 호랑이 상 수집';

/** Reach of E on foot, metres on the ground plane. */
export const COLLECT_RADIUS_M = 2.2;
/** A statue that is still hidden can be heard within this distance, metres. */
export const HINT_RADIUS_M = 12;
/** Seconds between two chimes, at the edge of hearing and right beside the statue. */
export const HINT_EVERY_S = [4, 3] as const;
/** Whoever stands on another floor neither reaches nor hears a statue, metres. */
export const FLOOR_M = 2.4;
/** Statues are left out beyond this distance from the camera on the ground plane, metres. */
export const CULL_DISTANCE_M = 100;

export type TigerId =
  | 'humanities' | 'main_gate' | 'central_plaza' | 'main_hall' | 'minju_plaza' | 'inchon_hall' | 'hana_square' | 'aegineung' | 'chamsari' | 'beophu';

export interface TigerSite {
  readonly id: TigerId;
  /** Bit in the save. Never reorder. */
  readonly index: number;
  readonly zone: string;
  readonly name: string;
  readonly at: Spot;
  /** Line of the excavation diary, shown when the statue is found. */
  readonly log: string;
}

type Row = readonly [id: TigerId, zone: string, name: string, x: number, z: number, log: string];
const ROWS: readonly Row[] = [
  ['humanities', '인문', '서관 뒤뜰 호랑이', -228, -41, '문과대학 서관 뒤뜰, 화단 옆에서 시집을 베고 자던 호랑이'],
  ['main_gate', '정문', '정문 돌담 뒤 호랑이', 32, -33, '정문 돌담 뒤, 새내기보다 먼저 등교해 있던 호랑이'],
  ['central_plaza', '중앙광장', '중앙광장 나무 그늘 수호상', -53, 47, '중앙광장 남쪽 나무 그늘에서 낮잠 자리를 지키던 작은 수호상'],
  ['main_hall', '본관', '본관 뒤편 호랑이', -153, -181, '본관 석조 외벽 뒤, 아무도 돌아보지 않던 모퉁이의 호랑이'],
  ['minju_plaza', '민주광장', '학생회관 벽 옆 호랑이', -163, 172, '민주광장 학생회관 벽 옆에서 응원 구호를 외우던 호랑이'],
  ['inchon_hall', '인촌기념관', '인촌 산책로 숲 호랑이', -333, -123, '인촌기념관 산책로 옆 숲에서 공연이 끝나길 기다리던 호랑이'],
  ['hana_square', '하나스퀘어·이공캠', '유리건물 뒤 호랑이', -767, 418, '하나스퀘어 유리건물 뒤, 밤샘 실험을 응원하던 호랑이'],
  ['aegineung', '애기능', '애기능 숲속 호랑이', -663, 453, '애기능 동산 나무 사이에서 도토리를 세던 호랑이'],
  ['chamsari', '참살이길', '참살이길 뒷골목 호랑이', -447, 394, '참살이길 뒷골목 끝, 단골집 냄새를 따라온 호랑이'],
  ['beophu', '법후', '법후 골목 안쪽 호랑이', -61, -424, '법후 골목 안쪽에서 고시생의 새벽길을 지키던 호랑이'],
];

/**
 * All ten stand on open ground of public/data/world.json, off every carriageway, crossing, walking line, staircase, water and terrain opening.
 * They were searched together with the furniture of the city, the geometry of the other modules and everything that answers E.
 * tests/gameplay/campus_hidden_tigers.test.ts repeats the measurements.
 */
export const TIGER_SITES: readonly TigerSite[] = Object.freeze(
  ROWS.map(([id, zone, name, x, z, log], index) => Object.freeze({ id, index, zone, name, at: Object.freeze([x, z] as const), log })),
);
export const TIGER_TOTAL = TIGER_SITES.length;
export const ALL_FOUND = (1 << TIGER_TOTAL) - 1;

/** The set of statues in a stored value. Values that no game could have written count as nothing found. */
export const maskOf = (value: unknown): number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= ALL_FOUND ? value : 0;

export function countOf(mask: number): number {
  let n = 0;
  for (let i = 0; i < TIGER_TOTAL; i++) n += (mask >> i) & 1;
  return n;
}

/** Index of the closest statue that is not in the set and lies within the radius, or -1. */
export function nearestHidden(x: number, z: number, mask: number, radius: number): number {
  let best = -1;
  let least = radius * radius;
  for (let i = 0; i < TIGER_TOTAL; i++) {
    if ((mask >> i) & 1) continue;
    const { at } = TIGER_SITES[i]!;
    const d = (at[0] - x) ** 2 + (at[1] - z) ** 2;
    if (d <= least) { least = d; best = i; }
  }
  return best;
}

export const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');
