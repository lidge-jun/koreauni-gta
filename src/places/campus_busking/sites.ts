/**
 * Placements and pure rules of the independent GameModule 'campus_busking': three small acoustic stages with live music and a tip case.
 *
 * The stages carry no collider. Their coordinates were searched on public/data/world.json and nav.bin (outlines, doors, roadways,
 * crossings, walking lines, stairs, openings, water, slope), the ground that the city generator really draws, its furniture and trees,
 * the models of the landmarks, what the other modules put near the ground, every spot that answers E and all spots of the 33 street
 * events, then frozen here. tests/places/campus_busking.test.ts repeats the checks.
 *
 * audio/campus_ambience plays a guitar of its own around two places from 18:30 to 23:30. No stage can be heard where that guitar can.
 *
 * Frame of a stage: u runs to the right of somebody in the audience looking back from the stage, v points at the audience.
 */
import { BUSKING_RADIUS_M, BUSKING_SPOTS } from '../../audio/campus_ambience/zones.ts';

export const MODULE_NAME = 'campus_busking';

/** Horizontal distance from the camera beyond which a stage is left out, metres. */
export const CULL_DISTANCE_M = 120;
/** Props, prints, and the pool of light with the rain covers. */
export const MAX_DRAW_CALLS = 3;
/** Half width and half depth of a stage with everything on it, metres. */
export const HALF_W_M = 1.3;
export const HALF_D_M = 0.9;

/** Clearances that every stage keeps from the edge of its footprint, metres. */
export const MIN_WALL_CLEARANCE_M = 1.8;
export const MIN_ROAD_CLEARANCE_M = 1;
export const MIN_CROSSING_CLEARANCE_M = 1.5;
/** From every line on which people walk. */
export const MIN_PASSAGE_M = 1.8;
export const MIN_STAIR_CLEARANCE_M = 1.8;
export const MIN_HOLE_CLEARANCE_M = 2;
export const MIN_WATER_CLEARANCE_M = 2;
export const MIN_PROP_CLEARANCE_M = 0.8;
/** From every other spot that answers E, and from every spot of the street events. */
export const MIN_SPOT_CLEARANCE_M = 3.5;
/** From the start of the three street events that make music themselves. */
export const MIN_MUSIC_EVENT_M = 15;
/** Steepest ground below a stage, and largest gap between its plane and the ground, metres. */
export const MAX_SLOPE = 0.06;
export const MAX_BED_ERROR_M = 0.02;

export type BuskingSiteId = 'minju_square' | 'chamsari_corner' | 'hana_square';

export interface BuskingSite {
  readonly id: BuskingSiteId;
  /** Bit in the saved mask and column in the atlas. */
  readonly index: number;
  readonly label: string;
  readonly song: string;
  /** Second line of the board. */
  readonly style: string;
  /** What the busker says after the first tip, and after later ones. */
  readonly thanks: readonly [first: string, again: string];
  readonly x: number;
  readonly z: number;
  /** Radians about y. The stage looks towards (sin yaw, cos yaw). */
  readonly yaw: number;
}

export const BUSKING_SITES: readonly BuskingSite[] = [
  {
    id: 'minju_square', index: 0, label: '민주광장 어쿠스틱 무대', song: '민주광장 노을 어쿠스틱', style: '포크 기타 · 노을빛 신청곡',
    thanks: ['고맙습니다! 노을 지는 민주광장에 앵콜 한 곡 더 갈게요.', '또 와 주셨네요. 이번엔 조금 더 신나게 칠게요!'],
    x: -71, z: 85.25, yaw: 3.403,
  },
  {
    id: 'chamsari_corner', index: 1, label: '참살이길 인디 버스킹 코너', song: '안암 밤거리 인디 발라드', style: '일렉피아노 · 기타 아르페지오',
    thanks: ['감사합니다. 막차 전까지 한 곡 더 들려드릴게요.', '덕분에 오늘 저녁은 따뜻하게 먹겠어요. 앵콜 갑니다!'],
    x: -380.25, z: 491.5, yaw: 1.571,
  },
  {
    id: 'hana_square', index: 2, label: '하나스퀘어 석양 버스킹', song: '하나스퀘어 저녁 재즈', style: '재즈 기타 · 카혼 그루브',
    thanks: ['실험 끝나고 들러 주셔서 고마워요. 앵콜은 스윙으로!', '단골손님 오셨네요. 한 바퀴 더 돌겠습니다!'],
    x: -743, z: 362.5, yaw: 3.927,
  },
];
export const SITE_COUNT = BUSKING_SITES.length;

/** A point of a stage on the map. */
export const pointOf = (s: Pick<BuskingSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];

// ---- when

/** 15:00 to 23:30, both included, in minutes since midnight. */
export const BUSK_FROM_MIN = 15 * 60;
export const BUSK_TO_MIN = 23 * 60 + 30;
/** From this much rain on the buskers cover their things and rest. */
export const RAIN_REST = 0.25;

/** False for broken numbers. */
export function isBuskingHour(clockMinutes: number): boolean {
  const m = ((clockMinutes % 1440) + 1440) % 1440;
  return m >= BUSK_FROM_MIN && m <= BUSK_TO_MIN;
}
export interface Sky { readonly weather?: string; readonly rain?: number }
/** A broken number counts as rain, so that nothing plays on by mistake. */
export const isDry = (sky: Sky | undefined): boolean => sky?.weather !== 'rain' && (sky?.rain ?? 0) < RAIN_REST;
export const isPerforming = (env: (Sky & { readonly clockMinutes?: number }) | undefined): boolean =>
  isDry(env) && isBuskingHour(env?.clockMinutes ?? Number.NaN);

// ---- where

/** Nothing is heard from here on, metres. */
export const AUDIBLE_M = 24;
/** Full level up to here, so that the music does not swell while the player walks around the stage. */
const FULL_M = 3;
/** 1 beside the stage, falling smoothly to exactly 0 at AUDIBLE_M. 0 for broken numbers. */
export function falloff(distance: number): number {
  if (!(distance >= 0) || distance >= AUDIBLE_M) return 0;
  const t = Math.min(1, (AUDIBLE_M - distance) / (AUDIBLE_M - FULL_M));
  return t * t * (3 - 2 * t);
}
/** Metres that every stage keeps from the places where campus_ambience plays its guitar. */
export const MIN_AMBIENCE_GUITAR_M = BUSKING_RADIUS_M + AUDIBLE_M;
export const ambienceGuitars = BUSKING_SPOTS;

/** Metres around the middle of the stage in which E counts, and the difference in height that is still the same floor. */
export const TIP_RADIUS_M = 2.6;
export const FLOOR_M = 2;

/** The closest stage within a radius on the ground plane, or null. Works with squares, because Math.hypot makes an array in every call. */
export function nearestSite(p: { readonly x: number; readonly z: number }, radius: number): BuskingSite | null {
  let best: BuskingSite | null = null;
  let gap = radius * radius;
  for (let i = 0; i < BUSKING_SITES.length; i++) {
    const s = BUSKING_SITES[i];
    const d = (s.x - p.x) ** 2 + (s.z - p.z) ** 2;
    if (d <= gap) {
      best = s;
      gap = d;
    }
  }
  return best;
}

// ---- tips

export const TIP_WON = 1000;
/** Reason in 'money.changed'. */
export const TIP_REASON = 'busking:tip';
export const FAME_KEY = 'fame';
export const FAME_FIRST_TIP = 2;
export const COOLDOWN_S = 18;
export const ENCORE_S = 10;
export const TIP_PROMPT = '버스킹 팁 주기 (₩1,000 · 앵콜)';
export const CHEER_PROMPT = '박수로 버스킹 응원하기';
export const promptFor = (money: number): string => (money >= TIP_WON ? TIP_PROMPT : CHEER_PROMPT);

/** Keys of SaveV1.progress: set of stages that have been tipped, and number of all tips. */
export const TIPPED_KEY = 'busking.tipped';
export const COUNT_KEY = 'busking.count';
export const ALL_TIPPED = (1 << SITE_COUNT) - 1;
/** Damaged values count as nothing. */
export const tippedMask = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= ALL_TIPPED ? v : 0);
export const tipCount = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0);
export const countTipped = (mask: number): number => (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);
