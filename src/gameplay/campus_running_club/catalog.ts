/**
 * The three courses of the running club, their target times and rewards.
 *
 * The coordinates were chosen on public/data/world.json and nav.bin: paved ground outside buildings, carriageways, terrain holes, water and
 * stairs, with the starts at least 3.5 m away from everything else that E does. The checkpoints stand where a course bends, so that cutting
 * corners gains little. tests/gameplay/campus_running_club.test.ts repeats all of these checks and runs every course with the real physics.
 */
export type Spot = readonly [x: number, z: number];
export type CourseId = 'plaza_loop' | 'squirrel_trail' | 'anam_street_run';
export type Stars = 0 | 1 | 2 | 3;

export interface Checkpoint { readonly name: string; readonly at: Spot }

export interface Course {
  readonly id: CourseId;
  readonly name: string;
  /** Where the start is, for the label on the map. */
  readonly place: string;
  readonly start: Spot;
  /** To be passed in this order. The last one is the finish. */
  readonly checkpoints: readonly Checkpoint[];
  /** Length of the walking routes from the start through all checkpoints, metres. */
  readonly lengthM: number;
  /** Slowest times for three, two and one star, seconds. */
  readonly goldS: number;
  readonly silverS: number;
  readonly bronzeS: number;
}

/**
 * Sprinting without a break is possible for eight seconds. Over a whole course the legs give about 6.3 m/s, walking gives 4.6 m/s.
 * Gold needs the sprint on every course, and a walk along the paths is still good for bronze.
 */
export const COURSES: readonly Course[] = [
  {
    id: 'plaza_loop', name: '중앙광장·본관 크림슨 루프', place: '본관 앞뜰', start: [-143.6, -94.2], lengthM: 400, goldS: 68, silverS: 80, bronzeS: 98,
    checkpoints: [
      { name: '본관 동쪽 뜰', at: [-113, -128.9] },
      { name: '중앙광장 북서쪽', at: [-101.2, -74.8] },
      { name: '중앙광장 서쪽', at: [-115.1, -59.5] },
      { name: 'SK미래관 북쪽', at: [-141.3, -27.6] },
      { name: 'SK미래관 서쪽', at: [-196.9, 17.2] },
      { name: '문과대학 언덕길', at: [-176.6, -25.5] },
      { name: '본관 남쪽 길', at: [-163.4, -61] },
    ],
  },
  {
    id: 'squirrel_trail', name: '인촌기념관·다람쥐길 트레일', place: '본관 뒤', start: [-156.6, -201.4], lengthM: 426, goldS: 76, silverS: 88, bronzeS: 106,
    checkpoints: [
      { name: '다람쥐길 입구', at: [-163.2, -184.6] },
      { name: '다람쥐길 중턱', at: [-193.9, -147.6] },
      { name: '다람쥐길 끝', at: [-211.8, -125.6] },
      { name: '인촌기념관 동쪽', at: [-256.4, -165] },
      { name: '숲길 반환점', at: [-247.5, -228.9] },
      { name: '인촌기념관 로터리', at: [-249.1, -122.9] },
      { name: '인촌기념관 앞', at: [-284.8, -142] },
    ],
  },
  {
    id: 'anam_street_run', name: '정문·참살이길 스트리트 런', place: '정문 앞 산책로', start: [-27.5, 50.5], lengthM: 550, goldS: 98, silverS: 114, bronzeS: 138,
    checkpoints: [
      { name: '안암로 산책로', at: [-62.5, 112.8] },
      { name: '안암로 모퉁이', at: [-131.3, 187.6] },
      { name: '고려대로 동쪽', at: [-186.7, 192.1] },
      { name: '미디어관 앞', at: [-240.2, 194.8] },
      { name: '고려대로 서쪽', at: [-324.7, 198.6] },
      { name: '안암역 2번 출구', at: [-387.6, 201.7] },
      { name: '참살이길 입구', at: [-414.6, 229.6] },
      { name: '참살이길', at: [-414.6, 286.2] },
    ],
  },
];

/** Metres around a start within which E offers the run. */
export const START_RADIUS_M = 3;
/** Metres around a checkpoint within which it counts as passed. */
export const CHECKPOINT_RADIUS_M = 2.6;
/** Distance that a start keeps from every other place that answers E, metres. */
export const MIN_SPOT_GAP_M = 3.5;
/** Height difference above which the player is on another floor, metres. */
export const FLOOR_M = 2.4;
export const COUNTDOWN_S = 3;
/** Seconds the result stays on screen. */
export const RESULT_S = 7;
/** A run ends by itself after this many times the bronze time. */
export const LIMIT_SHARE = 1.5;
/** Nobody runs this far in one tick, metres: the player was carried to another place. */
export const JUMP_M = 5;

export const PROMPT = '러닝 크루 타임어택 시작';
export const ACE_TITLE = '안암 러닝 크루 에이스';
/** Won for zero to three stars. Only the difference to the best run so far is paid. */
export const STAR_WON: readonly [number, number, number, number] = [0, 1500, 3000, 5000];
export const COMPLETE_WON = 10_000;

/** Keys of SaveV1.progress: best times in tenths of a second, and 1 after the bonus for nine stars. */
export const recordKey = (id: CourseId): string => 'runclub.' + id;
export const COMPLETE_KEY = 'runclub.complete';

/** Tenths of a second, as they are shown, stored and judged. */
export const tenthsOf = (seconds: number): number => Math.max(1, Math.round(seconds * 10));
/** Best time in a save, or null. Anything that is no time counts as none. */
export const recordOf = (value: number | undefined): number | null => (value !== undefined && Number.isFinite(value) && value >= 1 ? Math.round(value) : null);

export function starsOf(course: Course, tenths: number | null): Stars {
  if (tenths === null) return 0;
  if (tenths <= course.goldS * 10) return 3;
  if (tenths <= course.silverS * 10) return 2;
  return tenths <= course.bronzeS * 10 ? 1 : 0;
}

/** 754 becomes 1:15.4. */
export function clockText(tenths: number): string {
  const s = Math.floor(tenths / 10);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + '.' + (tenths % 10);
}
