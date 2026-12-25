/**
 * Places, rules and rewards of the three campus sports challenges.
 *
 * The coordinates were chosen on public/data/world.json: solid ground outside buildings, terrain holes and
 * carriageways, and at least 5 m away from everything else that E does. tests/gameplay/campus_sports.test.ts checks them.
 */
export type Spot = readonly [x: number, z: number];
export type SportKind = 'hoops' | 'sprint' | 'stairs';

export interface SportSpot {
  readonly kind: SportKind;
  readonly title: string;
  readonly place: string;
  /** What E offers. */
  readonly offer: string;
  readonly at: Spot;
  readonly radius: number;
  /** Key of SaveV1.progress. hoops: goals, sprint: seconds (lower is better), stairs: steps. */
  readonly progressKey: string;
}

export const SPORT_SPOTS: readonly SportSpot[] = [
  {
    kind: 'hoops',
    title: '농구 자유투',
    place: '화정체육관 앞',
    offer: '농구 자유투 도전',
    at: [-770, -448],
    radius: 1.9,
    progressKey: 'sports.hoops',
  },
  {
    kind: 'sprint',
    title: '200m 스프린트',
    place: '녹지운동장',
    offer: '녹지운동장 200m 스프린트',
    at: [-802, -314],
    radius: 1.9,
    progressKey: 'sports.sprint',
  },
  {
    kind: 'stairs',
    title: '고대 체력 훈련',
    place: '애기능 계단 앞',
    offer: '고대 체력 훈련 (12초 A/D 페이스)',
    at: [-600, 510.5],
    radius: 1.9,
    progressKey: 'sports.stairs',
  },
];
export const spotOf = (kind: SportKind): SportSpot => SPORT_SPOTS.find((q) => q.kind === kind)!;

/** 1 after the bonus for clearing all three was paid. */
export const ALL3_KEY = 'sports.all3';
export const ALL3_BONUS_WON = 3000;
export const ALL3_TITLE = '안암 철인';
export const SPORTS_REASON = 'sports:';

export interface ShotRule {
  /** Seconds for the needle to cross the bar and come back. */ readonly periodS: number;
  /** Width of the sweet spot as a share of the bar. */ readonly width: number;
}
export const HOOPS = {
  shots: [
    { periodS: 2.0, width: 0.24 },
    { periodS: 1.85, width: 0.22 },
    { periodS: 1.7, width: 0.2 },
    { periodS: 1.55, width: 0.18 },
    { periodS: 1.4, width: 0.16 },
  ] as readonly ShotRule[],
  /** The middle of the sweet spot lies between these shares of the bar. */ centre: [0.3, 0.7] as const,
  flightS: 0.55,
  restS: 0.55,
  perGoalWon: 1000,
  perfectWon: 3000,
} as const;

/** One lap of 60 m by 40 m on the field. The last ring stands on the start. */
export const SPRINT = {
  rings: [
    [-769.4, -364.4],
    [-803, -386.1],
    [-835.6, -335.7],
    [-802, -314],
  ] as readonly Spot[],
  ringRadius: 2.4,
  ringHeight: 3,
  goldS: 32,
  limitS: 45,
  goldWon: 5500,
  clearWon: 3500,
  /** The clock starts with the first step, at the latest after graceS. */ stepM: 0.6,
  graceS: 3,
} as const;

export const STAIRS = {
  durationS: 12,
  /** Steps for the smallest and for the largest reward. */ goal: 48,
  top: 72,
  minWon: 3000,
  maxWon: 4500,
  /** The clock starts with the first step, at the latest after graceS. */ graceS: 3,
  /** Steps lost when the same foot comes twice. */ slip: 1,
  /** Seconds over which the pace is measured. */ paceS: 1.2,
} as const;

/** Rewards are paid in steps of 100 won. */
export const hoopsWon = (goals: number): number =>
  goals * HOOPS.perGoalWon + (goals === HOOPS.shots.length ? HOOPS.perfectWon : 0);
export const sprintWon = (seconds: number): number =>
  seconds <= SPRINT.goldS ? SPRINT.goldWon : seconds <= SPRINT.limitS ? SPRINT.clearWon : 0;
export function stairsWon(steps: number): number {
  if (steps < STAIRS.goal) return 0;
  const share = Math.min(1, (steps - STAIRS.goal) / (STAIRS.top - STAIRS.goal));
  return Math.round((STAIRS.minWon + share * (STAIRS.maxWon - STAIRS.minWon)) / 100) * 100;
}

/** The better of two records. Zero and anything that is no number count as no record. */
export function betterOf(kind: SportKind, before: number | undefined, now: number): number {
  const old = before !== undefined && Number.isFinite(before) && before > 0 ? before : null;
  if (old === null) return now;
  return kind === 'sprint' ? Math.min(old, now) : Math.max(old, now);
}
