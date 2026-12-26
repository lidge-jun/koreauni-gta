/**
 * 안암 스트리트 서킷: four time trials for cars on the real streets, what the stars need and pay, and how SaveV1 remembers them.
 *
 * The centrelines were traced along the drivable edges of public/data/nav.bin in the direction in which one may drive them. The starts keep 12 m
 * away from everything that answers E, and 40 m from the speed cameras and the gates of the drift zones. The times were measured with cars on the
 * real physics. tests/gameplay/anam_street_circuits.test.ts repeats all of it.
 */
export const MODULE_NAME = 'anam_street_circuits';

export type Spot = readonly [x: number, z: number];
/** Metres: x, z and the width of the road between its kerbs, on the way to this point. */
export type WayPoint = readonly [x: number, z: number, width: number];
export type CircuitId = 'anam_outer_loop' | 'chamsari_hospital_sprint' | 'beophu_winding_run' | 'ku_campus_grand_prix';
export type Stars = 0 | 1 | 2 | 3;

/** A line across the road. */
export interface Gate {
  /** Middle of the road. */
  readonly at: Spot;
  /** Radians, as the yaw of a car that drives through it: 0 looks towards -z. */
  readonly yaw: number;
  /** Between the kerbs, metres. */
  readonly width: number;
}
export interface Checkpoint extends Gate {
  readonly name: string;
  /** A car whose middle comes this near has passed, metres. */
  readonly radius: number;
}

export interface Circuit {
  /** Records are SaveV1.progress['circuit.best.<id>'] and ['circuit.stars.<id>']. */
  readonly id: CircuitId;
  readonly name: string;
  /** Where the start is, for the map. */
  readonly place: string;
  /** From the start along the road to the finish, metres. */
  readonly lengthM: number;
  /** Slowest times for one, two and three stars, seconds. */
  readonly starsS: readonly [one: number, two: number, three: number];
  readonly start: Gate;
  /** To be passed in this order. The last one is the finish. */
  readonly checkpoints: readonly Checkpoint[];
  /** Centreline of the roads from the start to the finish. */
  readonly points: readonly WayPoint[];
}

export const CIRCUITS: readonly Circuit[] = [
  {
    id: 'anam_outer_loop', name: '안암 외곽 순환 서킷', place: '정문 아래 안암로', lengthM: 1049, starsS: [65, 60, 55],
    start: { at: [-67.21, 140.15], yaw: 2.4625, width: 20 },
    checkpoints: [
      { name: '고려대로 교차로 남쪽', at: [-140.22, 236.5], yaw: 2.5475, width: 20.2, radius: 11.6 },
      { name: '안암로 언덕길', at: [-221.93, 355.67], yaw: 2.5097, width: 20.2, radius: 11.6 },
      { name: '안암로 남쪽', at: [-304.39, 473.1], yaw: 2.5258, width: 20.2, radius: 11.6 },
      { name: '안암오거리 앞 유턴', at: [-362.6, 555.03], yaw: 2.5338, width: 20.2, radius: 11.6 },
      { name: '안암로 북행', at: [-288.37, 450.53], yaw: -0.6191, width: 20.2, radius: 11.6 },
      { name: '안암로 언덕길 북행', at: [-195.66, 317.7], yaw: -0.5978, width: 20.2, radius: 11.6 },
      { name: '고려대로 결승선', at: [-170.26, 202.69], yaw: 1.6186, width: 20.2, radius: 11.6 },
    ],
    points: [
      [-67.21, 140.15, 20], [-115.31, 199.48, 20], [-160.73, 266.85, 20.2], [-217.51, 349.63, 20.2], [-232.09, 369.54, 20.2], [-265.15, 418.16, 20.2], [-320.68, 496.16, 20.2],
      [-348.78, 535.18, 20.2], [-377.25, 576.09, 20.2], [-348.78, 535.18, 20.2], [-320.68, 496.16, 20.2], [-265.15, 418.16, 20.2], [-232.09, 369.54, 20.2], [-217.51, 349.63, 20.2],
      [-160.73, 266.85, 20.2], [-115.31, 199.48, 20.2], [-129.61, 200.75, 20.2], [-170.26, 202.69, 20.2],
    ],
  },
  {
    id: 'chamsari_hospital_sprint', name: '안암역·병원 고속 스프린트', place: '제기로 서쪽 끝', lengthM: 976, starsS: [60, 54, 47],
    start: { at: [-25.22, 198.27], yaw: 1.5768, width: 15 },
    checkpoints: [
      { name: '고려대로 교차로', at: [-160.12, 202.21], yaw: 1.6186, width: 20.2, radius: 11.6 },
      { name: '고려대로 직선', at: [-283.96, 208.31], yaw: 1.6103, width: 20.2, radius: 11.6 },
      { name: '안암역', at: [-428.8, 213.92], yaw: 1.595, width: 20.2, radius: 11.6 },
      { name: '인촌로 오르막', at: [-556.19, 219.04], yaw: 1.6197, width: 20.2, radius: 11.6 },
      { name: '고대안암병원 앞', at: [-692.63, 222.1], yaw: 1.5787, width: 20.2, radius: 11.6 },
      { name: '고려대로17길 진입', at: [-778.64, 190.06], yaw: -0.1214, width: 7.4, radius: 5.2 },
      { name: '이공계 진입로', at: [-744.76, 59.19], yaw: -0.4667, width: 7.4, radius: 5.2 },
      { name: '이공계 언덕 결승선', at: [-724.22, 11.78], yaw: -0.0581, width: 7.4, radius: 5.2 },
    ],
    points: [
      [-25.22, 198.27, 15], [-63.72, 198.38, 15], [-115.31, 199.48, 15], [-129.61, 200.75, 20.2], [-224.1, 205.25, 20.2], [-261.4, 207.41, 20.2], [-325.82, 210.07, 20.2],
      [-349.81, 210.71, 20.2], [-358.05, 211.75, 20.2], [-372.68, 212.85, 20.2], [-421.49, 213.74, 20.2], [-468.89, 214.92, 20.2], [-607, 221.42, 20.2], [-758.59, 222.62, 20.2],
      [-781.71, 219.62, 20.2], [-780.35, 204.23, 7.4], [-777.97, 184.65, 7.4], [-777.43, 166.57, 7.4], [-771.76, 131.01, 7.4], [-760.84, 94.45, 7.4], [-755.59, 80.69, 7.4],
      [-727.3, 24.54, 7.4], [-725.65, 19.95, 7.4], [-724.73, 16.49, 7.4], [-724.22, 11.78, 7.4],
    ],
  },
  {
    id: 'beophu_winding_run', name: '법후 북악산로 와인딩', place: '북악산로 언덕', lengthM: 712, starsS: [48, 42, 38],
    start: { at: [-519.69, -515.69], yaw: -2.4626, width: 7.4 },
    checkpoints: [
      { name: '북악산로 첫 굽이', at: [-500.56, -469.52], yaw: -2.654, width: 7.4, radius: 5.2 },
      { name: '북악산로 내리막', at: [-432.59, -404.63], yaw: -2.679, width: 7.4, radius: 5.2 },
      { name: '법후 고갯길', at: [-362.15, -339.72], yaw: -2.1065, width: 7.4, radius: 5.2 },
      { name: '법후 S커브', at: [-261.67, -329.22], yaw: -2.0742, width: 7.4, radius: 5.2 },
      { name: '법후 큰 굽이', at: [-181.78, -314.2], yaw: -1.2226, width: 7.4, radius: 5.2 },
      { name: '북악산로 직선', at: [-100.63, -344.1], yaw: -1.1693, width: 7.4, radius: 5.2 },
      { name: '종암로 방면 결승선', at: [59.55, -432.92], yaw: -0.9528, width: 7.4, radius: 5.2 },
    ],
    points: [
      [-519.69, -515.69, 7.4], [-516.03, -511.16, 7.4], [-512.1, -504.48, 7.4], [-509.69, -497.61, 7.4], [-506.14, -483.9, 7.4], [-503.22, -474.65, 7.4], [-499.27, -467.04, 7.4],
      [-493.77, -460.97, 7.4], [-487.89, -456.17, 7.4], [-479.35, -452.01, 7.4], [-471.27, -450.72, 7.4], [-461.39, -450, 7.4], [-455.5, -447.87, 7.4], [-450.19, -444.59, 7.4],
      [-445.23, -439.32, 7.4], [-441.8, -433.09, 7.4], [-435.75, -411.53, 7.4], [-432.06, -403.47, 7.4], [-427.81, -396.46, 7.4], [-388.67, -358.67, 7.4], [-376.44, -349.21, 7.4],
      [-363.07, -340.23, 7.4], [-349.38, -332.59, 7.4], [-340.09, -330.04, 7.4], [-330.96, -328.96, 7.4], [-324.86, -329.03, 7.4], [-318.51, -330.15, 7.4], [-298.45, -335.95, 7.4],
      [-289.44, -337.16, 7.4], [-284.7, -337.53, 7.4], [-281.25, -337.24, 7.4], [-277.61, -336.55, 7.4], [-270.62, -334.15, 7.4], [-232.18, -312.98, 7.4], [-225.7, -310.29, 7.4],
      [-219.07, -309.02, 7.4], [-212.94, -308.56, 7.4], [-206.06, -308.48, 7.4], [-200, -309.22, 7.4], [-191.21, -310.96, 7.4], [-182.92, -313.78, 7.4], [-111.89, -340.19, 7.4],
      [-104.16, -342.6, 7.4], [-27.1, -375.32, 7.4], [-15.19, -381.85, 7.4], [-2.33, -390.61, 7.4], [11.26, -399.16, 7.4], [59.55, -432.92, 7.4],
    ],
  },
  {
    id: 'ku_campus_grand_prix', name: '고려대 캠퍼스 그랑프리', place: '종암로 고려대역 북쪽', lengthM: 863, starsS: [52, 46, 40.5],
    start: { at: [197.35, -309.01], yaw: 3.1348, width: 20 },
    checkpoints: [
      { name: '고려대역', at: [180.13, -216.7], yaw: 2.9221, width: 10.6, radius: 6.8 },
      { name: '안암로 진입', at: [155.65, -150.36], yaw: 2.6312, width: 10.6, radius: 6.8 },
      { name: '안암로 북쪽', at: [77.51, -38.16], yaw: 2.4541, width: 20, radius: 11.5 },
      { name: '고려대 정문 앞', at: [-5.76, 64.26], yaw: 2.463, width: 20, radius: 11.5 },
      { name: '안암로 산책로', at: [-73.4, 147.81], yaw: 2.4618, width: 20, radius: 11.5 },
      { name: '고려대로 진입', at: [-170.18, 202.69], yaw: 1.6186, width: 20.2, radius: 11.6 },
      { name: '고려대로 직선', at: [-276.05, 208], yaw: 1.611, width: 20.2, radius: 11.6 },
      { name: '안암역 앞 결승선', at: [-367.9, 212.51], yaw: 1.6432, width: 20.2, radius: 11.6 },
    ],
    points: [
      [197.35, -309.01, 20], [197.05, -265.05, 20], [191.36, -254.43, 10.6], [188.19, -247.55, 10.6], [183.97, -233.93, 10.6], [178.51, -209.45, 10.6], [172.64, -188.88, 10.6],
      [165.18, -168.94, 10.6], [159.93, -158.04, 10.6], [150.2, -140.72, 10.6], [140.85, -126.1, 10.6], [139.83, -119.94, 10.6], [84.79, -47.03, 20], [10, 44.43, 20], [-12.65, 72.79, 20],
      [-115.31, 199.48, 20], [-129.61, 200.75, 20.2], [-224.1, 205.25, 20.2], [-261.4, 207.41, 20.2], [-325.82, 210.07, 20.2], [-349.81, 210.71, 20.2], [-358.05, 211.75, 20.2],
      [-367.9, 212.51, 20.2],
    ],
  },
];
export const MAX_STARS = 3;
export const TOTAL_STARS = CIRCUITS.length * MAX_STARS;
export const circuitById = (id: CircuitId): Circuit => CIRCUITS.find((c) => c.id === id)!;

/** Metres before and behind the line of a start within which a car can begin. To the sides the whole road counts. */
export const START_REACH_M = 6;
/** Fastest speed at which E begins a race instead of leaving the car, m/s. */
export const START_SPEED = 3;
/** Metres around a start within which somebody on foot is told to bring a car. */
export const HINT_REACH_M = 14;
export const COUNTDOWN_S = 3;
/** Height difference above which a car is on a bridge or in a tunnel, metres. */
export const LEVEL_M = 4;
/** Metres beyond the kerb that still count as the course. */
export const ROOM_M = 8;
/** Seconds beside the course that end a race, and metres past its edge that end it at once. */
export const OFF_S = 4;
export const OFF_FAR_M = 40;
/** No vehicle moves this far in one tick, metres. Something that does was put down elsewhere. */
export const JUMP_M = 4;
/** A race ends by itself after this many times the slowest time for a star. */
export const LIMIT_SHARE = 1.5;
/** Seconds the result stays on screen. */
export const RESULT_S = 7;

export const START_TEXT = '서킷 타임어택 시작';
export const ON_FOOT_TEXT = '차량을 타고 오면 서킷 타임어택에 도전할 수 있습니다';
export const TURN_TEXT = '바닥 화살표 방향으로 차를 돌리면 출발할 수 있습니다';

/** Won for zero to three stars. Only the difference to the stars so far is paid. */
export const STAR_WON: readonly [number, number, number, number] = [0, 2500, 5000, 8000];
export const COMPLETE_WON = 15_000;
export const COMPLETE_TITLE = '안암 스트리트 레이서';
/** Reasons of 'money.changed' start with this. */
export const REASON = 'circuit:';

/** Best time in tenths of a second. */
export const bestKey = (id: CircuitId): string => 'circuit.best.' + id;
export const starsKey = (id: CircuitId): string => 'circuit.stars.' + id;
/** Won that all circuits together have paid, the bonus included. */
export const EARNED_KEY = 'circuit.earned';
/** 1 after the bonus for twelve stars was paid. */
export const COMPLETE_KEY = 'circuit.complete';

/** Nothing on wheels keeps up a higher average, m/s. A faster record is an edited save. */
export const FASTEST = 30;
const LONGEST_TENTHS = 36_000;

/** Tenths of a second, as they are shown, stored and judged. */
export const tenthsOf = (seconds: number): number => Math.max(1, Math.round(seconds * 10));
/** Best time in a save, or null. Anything that is no possible time counts as none. */
export const bestOf = (circuit: Pick<Circuit, 'lengthM'>, value: unknown): number | null =>
  (typeof value === 'number' && Number.isFinite(value) && value >= (circuit.lengthM / FASTEST) * 10 && value <= LONGEST_TENTHS ? Math.round(value) : null);
/** Stars in a save. Anything that is no number of stars counts as none. */
export const savedStarsOf = (value: unknown): Stars => (value === 1 || value === 2 || value === 3 ? value : 0);
/** A sum in a save, or 0. */
export const earnedOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(999_999_999, Math.floor(value)) : 0);

export function starsOf(circuit: Pick<Circuit, 'starsS'>, tenths: number | null): Stars {
  if (tenths === null) return 0;
  const [one, two, three] = circuit.starsS;
  return tenths <= three * 10 ? 3 : tenths <= two * 10 ? 2 : tenths <= one * 10 ? 1 : 0;
}

/** 754 becomes 1:15.4. */
export function clockText(tenths: number): string {
  const s = Math.floor(tenths / 10);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + '.' + (tenths % 10);
}
export const wonText = (n: number): string => '+₩' + n.toLocaleString('ko-KR');
