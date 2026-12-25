/**
 * 안암동·고려대 드리프트 존 4곳: where the courses run, what the stars need and pay, and how SaveV1 remembers them.
 *
 * The centrelines are pieces of the drivable roads of public/data/world.json, cut where both kerbs have room for a pylon.
 * tests/gameplay/anam_drift_zones.test.ts checks every point, gate and pylon against the map, the trees, the lamps and the other modules.
 */
export const MODULE_NAME = 'anam_drift_zones';

/** Metres: x, z and the width of the road between its kerbs. */
export type CoursePoint = readonly [x: number, z: number, width: number];
export type ZoneId = 'gaeunsa_hairpin' | 'inchon_hill_bend' | 'anam_ogeori_corner' | 'beophu_s_curve';
export type Stars = 0 | 1 | 2 | 3;

export interface DriftZone {
  /** The record is SaveV1.progress['driftzone.<id>']. */
  readonly id: ZoneId;
  readonly name: string;
  readonly place: string;
  /** Roads of world.json that the centreline follows, in this order. */
  readonly roadIds: readonly string[];
  /** Raised pavement under the pylons, metres above the terrain. */
  readonly lift: number;
  /** Metres beyond the kerb that still count as the course. More on a crossroads, where the lanes of several streets lie side by side. */
  readonly roomM: number;
  /** Points for one, two and three stars. */
  readonly goals: readonly [number, number, number];
  /** Centreline from one gate to the other. Both ends are a start, and the other end is then the finish. */
  readonly points: readonly CoursePoint[];
}

/** Height of the drawn pavement beside main roads, KERB_HEIGHT of src/city/core/data.ts. */
const KERB = 0.13;

export const DRIFT_ZONES: readonly DriftZone[] = [
  {
    id: 'gaeunsa_hairpin', name: '개운사길 헤어핀', place: '개운사길', roadIds: ['337111069', '332080699'], lift: 0, roomM: 2, goals: [200, 400, 600],
    points: [
      [-491.455, -207.46, 6], [-488.54, -204.38, 6], [-484.42, -199.7, 6], [-480.58, -194.75, 6], [-478.15, -191.99, 6], [-476.51, -190.12, 6], [-472.38, -185.55, 6], [-468.24, -180.96, 6],
      [-466.34, -175.34, 6], [-464.44, -169.71, 6], [-461.82, -167.52, 6], [-455.45, -166.18, 6], [-449.08, -164.85, 6], [-447.7, -164.88, 6], [-446.27, -164.91, 6], [-442.81, -165.55, 6],
      [-444.34, -161.23, 6], [-445.89, -156.92, 6], [-447.72, -151.87, 6], [-446.71, -146.26, 6], [-445.7, -140.65, 6], [-444.7, -135.04, 6], [-443.69, -129.42, 6], [-442.43, -123.26, 6],
      [-441.17, -117.09, 6], [-440.729, -114.944, 6],
    ],
  },
  {
    id: 'inchon_hill_bend', name: '인촌로 이공계 언덕 벤드', place: '고려대로17길', roadIds: ['26269734'], lift: KERB, roomM: 2, goals: [500, 1100, 1800],
    points: [
      [-775.554, -70.89, 7.4], [-779.77, -72.44, 7.4], [-782.84, -73.66, 7.4], [-785.23, -75.36, 7.4], [-786.85, -77.08, 7.4], [-788.28, -79.28, 7.4], [-790.33, -84.65, 7.4], [-791.72, -90, 7.4],
      [-793.12, -95.36, 7.4], [-794.56, -100.87, 7.4], [-796, -106.39, 7.4], [-797.85, -112.84, 7.4], [-800.54, -117.82, 7.4], [-804.15, -122.15, 7.4], [-807.75, -126.49, 7.4], [-811.36, -130.82, 7.4],
      [-815.47, -135.76, 7.4], [-819.58, -140.7, 7.4], [-823.69, -145.63, 7.4], [-827.8, -150.57, 7.4], [-831.91, -155.51, 7.4], [-836.02, -160.45, 7.4], [-839.89, -165.1, 7.4], [-843.77, -169.76, 7.4],
      [-847.64, -174.41, 7.4], [-849.61, -177.79, 7.4], [-851.57, -181.17, 7.4], [-853.7, -186.37, 7.4], [-854.7, -191.01, 7.4], [-855, -193.79, 7.4], [-855.31, -197.1, 7.4], [-854.51, -202.74, 7.4],
      [-853.48, -205.34, 7.4], [-851.34, -210.76, 7.4], [-849.2, -216.19, 7.4], [-848.4, -220.05, 7.4], [-847.6, -223.9, 7.4], [-848.18, -229.13, 7.4], [-849.93, -234.02, 7.4], [-852.89, -238.75, 7.4],
      [-855.51, -241.09, 7.4], [-858.14, -243.44, 7.4], [-862.8, -245.43, 7.4], [-867.45, -247.41, 7.4], [-873.25, -250.28, 7.4], [-879.05, -253.15, 7.4], [-882.275, -254.746, 7.4],
    ],
  },
  {
    id: 'anam_ogeori_corner', name: '안암오거리 빅 코너', place: '안암오거리', roadIds: ['183521126', '183895333', '393310531'], lift: KERB, roomM: 6, goals: [600, 1300, 2100],
    points: [
      [-491.657, 686.923, 20], [-487.47, 683.35, 20], [-486.97, 682.92, 20], [-482.21, 678.87, 20], [-476.98, 674.79, 20], [-471.75, 670.72, 20], [-466.51, 666.65, 20], [-461.27, 662.59, 20],
      [-456.03, 658.53, 20], [-452.5, 655.8, 20], [-450.78, 654.47, 20], [-445.54, 650.41, 20], [-441.2, 646.89, 10.6], [-436.87, 643.37, 10.6], [-431.96, 639.16, 10.6], [-427.06, 634.94, 10.6],
      [-424.92, 633.1, 10.6], [-422.15, 630.73, 10.6], [-417.24, 626.51, 10.6], [-412.34, 622.3, 10.6], [-407.43, 618.08, 10.6], [-406.4, 624.63, 17], [-405.38, 631.18, 17], [-404.35, 637.73, 17],
      [-403.32, 644.27, 17], [-402.3, 650.82, 17], [-401.27, 657.37, 17], [-400.27, 664.16, 17], [-399.27, 670.96, 17], [-398.27, 677.76, 17], [-397.27, 684.56, 17], [-396.988, 686.475, 17],
    ],
  },
  {
    id: 'beophu_s_curve', name: '법후 북악산로 S커브', place: '북악산로', roadIds: ['26628718'], lift: KERB, roomM: 2, goals: [250, 500, 800],
    points: [
      [-179.484, -315.061, 7.4], [-182.92, -313.78, 7.4], [-187.06, -312.37, 7.4], [-191.21, -310.96, 7.4], [-195.61, -310.09, 7.4], [-200, -309.22, 7.4], [-206.06, -308.48, 7.4], [-212.94, -308.56, 7.4],
      [-219.07, -309.02, 7.4], [-225.7, -310.29, 7.4], [-228.94, -311.63, 7.4], [-232.18, -312.98, 7.4], [-237.67, -316, 7.4], [-243.16, -319.03, 7.4], [-248.65, -322.05, 7.4], [-254.15, -325.08, 7.4],
      [-259.64, -328.1, 7.4], [-265.13, -331.13, 7.4], [-270.62, -334.15, 7.4], [-274.12, -335.35, 7.4], [-277.61, -336.55, 7.4], [-281.25, -337.24, 7.4], [-284.7, -337.53, 7.4], [-289.44, -337.16, 7.4],
      [-293.95, -336.55, 7.4], [-298.45, -335.95, 7.4], [-303.3, -334.62, 7.4], [-308.15, -333.3, 7.4], [-313.33, -331.72, 7.4], [-318.51, -330.15, 7.4], [-324.86, -329.03, 7.4], [-330.96, -328.96, 7.4],
      [-335.53, -329.5, 7.4], [-340.09, -330.04, 7.4], [-343.84, -331.07, 7.4], [-344.74, -331.31, 7.4], [-349.38, -332.59, 7.4], [-353.94, -335.14, 7.4], [-358.51, -337.68, 7.4], [-362.627, -339.982, 7.4],
    ],
  },
];
export const ZONE_COUNT = DRIFT_ZONES.length;
export const MAX_STARS = 3;
export const TOTAL_STARS = ZONE_COUNT * MAX_STARS;

/** Between the edge of the road and the axis of a pylon, metres. It stands right behind the kerb stone, in the row of the trees and lamps, and leaves the way of the walkers free. */
export const PYLON_OFFSET_M = 0.35;
/** Added to each side of the road for the line of a gate, metres. */
export const GATE_EXTRA_M = 1;

/** m/s below which nothing counts as a drift. */
export const MIN_SPEED = 6;
/** Degrees between the nose of the car and its way. */
export const MIN_ANGLE = 10;
export const MAX_ANGLE = 68;
/** Seconds of sliding from a multiplier of 1 to the highest. */
export const COMBO_FULL_S = 4;
export const MAX_MULTIPLIER = 3;
/** Seconds without a slide that a chain survives, enough to swing the tail to the other side. */
export const COMBO_GAP_S = 0.8;
/** m/s lost in one blow that breaks the chain. */
export const CRASH_SHOCK = 3;

/** Won for zero to three stars. Only the difference to the best run so far is paid. */
export const STAR_WON: readonly [number, number, number, number] = [0, 2000, 4000, 6000];
export const COMPLETE_WON = 12_000;
export const COMPLETE_TITLE = '안암 드리프트 킹';
/** Seconds the result stays on screen. */
export const RESULT_S = 6;

export const recordKey = (id: ZoneId): string => 'driftzone.' + id;
/** 1 after the bonus for all four was paid. */
export const COMPLETE_KEY = 'driftzone.complete';
/** No run comes near this. A higher record is an edited save. */
export const MAX_SCORE = 99_999;

/** Best score in a save as a whole number, or 0. Anything that is no score counts as none. */
export const recordOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.min(MAX_SCORE, Math.floor(value)) : 0);

/** Stars are read from the stored whole number, so the card, the save and the pay can never disagree. */
export function starsOf(zone: Pick<DriftZone, 'goals'>, score: number): Stars {
  const [one, two, three] = zone.goals;
  return score >= three ? 3 : score >= two ? 2 : score >= one ? 1 : 0;
}
