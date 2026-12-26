/**
 * Placements of the independent GameModule 'anam_smart_crosswalks': LED strips in the pavement at both ends of sixteen crossings.
 *
 * Every crossing is one that world.json has. A strip lies between the kerb stone, which the city draws 0.16 m wide, and the bollards 0.45 m
 * behind the edge of the road. The coordinates were searched against the drawn ground, trees, furniture and the other modules, then frozen
 * here. tests/places/anam_smart_crosswalks.test.ts repeats the checks.
 *
 * The mouth of 개운사길 has no strips: road_craft hangs its own lights there, on another clock than the signal of the simulation.
 */
export const MODULE_NAME = 'anam_smart_crosswalks';
export const MAX_DRAW_CALLS = 2;
/** Strips farther than this from the camera on the ground plane are not drawn, metres. */
export const CULL_DISTANCE_M = 135;

/** Width of a strip, top above the paving, and depth of the skirt below it, metres. */
export const STRIP_WIDTH_M = 0.14;
export const TOP_M = 0.014;
export const SKIRT_M = 0.06;
/** Length of the shape in geometry.ts. Instances are stretched from it. */
export const NOMINAL_LENGTH_M = 3;
/** End piece with its reflector, at the nominal length. */
export const CAP_M = 0.08;
/** One LED bar with its gap. */
export const CELL_M = 0.42;
export const lengthOf = (cells: number): number => cells * CELL_M + 2 * CAP_M;

/** From the edge of the carriageway to the middle of a strip, metres. */
export const KERB_OFFSET_M = 0.25;
/** Free ground between a strip and anything that stands on the pavement, metres. */
export const MIN_PROP_CLEARANCE_M = 0.05;
/** Largest distance between the underside of the frame's plane and the drawn paving, metres. */
export const MAX_GROUND_GAP_M = 0.02;

export type P2 = readonly [x: number, z: number];
export interface CrosswalkSite {
  readonly id: string;
  readonly label: string;
  /** Name of the road that is crossed, and the crossing of world.json, moved onto its middle line. */
  readonly road: string;
  readonly at: P2;
  /** Radians about y. (sin yaw, cos yaw) looks from the road to the pavement of the first strip. The second one looks the other way. */
  readonly yaw: number;
  /** LED bars per strip, 6 to 8. */
  readonly cells: number;
  readonly strips: readonly [P2, P2];
}

const site = (id: string, label: string, road: string, at: P2, yaw: number, cells: number, first: P2, second: P2): CrosswalkSite => ({ id, label, road, at, yaw, cells, strips: [first, second] });

export const CROSSWALK_SITES: readonly CrosswalkSite[] = [
  site('main_gate', '고려대 정문 앞', '안암로', [50.45, -5.15], 0.8903, 7, [58.288, 1.453], [42.486, -11.597]),
  site('anam_station_west', '안암역 교차로 서측 (개운사입구)', '고려대로', [-436.3, 214.09], 0.024, 7, [-436.052, 224.44], [-436.548, 203.74]),
  site('anam_station_east', '안암역 교차로 동측 (개운사입구)', '고려대로', [-408.75, 213.53], 0.015, 7, [-408.595, 223.88], [-408.905, 203.18]),
  site('jeonggyeong_gate', '정경대 후문', '고려대로', [-313.64, 209.56], 0.044, 7, [-313.185, 219.9], [-314.095, 199.22]),
  site('anam_ogeori_north', '안암오거리 북측', '안암로', [-372.22, 568.87], 0.9623, 7, [-363.723, 574.79], [-380.717, 562.95]),
  site('anam_ogeori_south', '안암오거리 남측', '무학로', [-402.79, 647.66], 1.7254, 8, [-394.145, 646.313], [-411.435, 649.007]),
  site('anam_ogeori_west', '안암오거리 서측', '안암로', [-452.5, 655.8], 0.6585, 7, [-446.227, 663.908], [-458.773, 647.692]),
  site('jegi_junction', '고려대로·안암로 교차로', '안암로', [-145.68, 244.58], 0.9767, 7, [-137.1, 250.376], [-154.26, 238.784]),
  site('anam_hospital_gate', '안암병원 정문', '고려대로', [-570.49, 219.74], 0.048, 7, [-569.993, 230.08], [-570.987, 209.4]),
  site('anam_hospital_west', '안암병원 서측', '고려대로', [-669.52, 221.91], 0.007, 7, [-669.448, 232.26], [-669.592, 211.56]),
  site('ku_station_north', '고려대역 사거리', '종암로', [197.4, -315.51], -1.5708, 6, [187.15, -315.51], [207.65, -315.26]),
  site('ku_station_exit3', '고려대역 3번 출구', '종암로', [197.14, -278.65], -1.5778, 7, [186.89, -278.722], [207.39, -278.578]),
  site('ku_station_exit4', '고려대역 4번 출구', '고산자로', [205.27, -169.96], -1.3552, 7, [195.158, -167.745], [215.382, -172.175]),
  site('ku_station_south', '고대앞 삼거리', '안암로', [184.45, -149.31], 0.3056, 6, [186.884, -144.256], [182.779, -154.605]),
  site('science_campus', '이공대 앞', '고려대로17길', [-772.86, 137.42], 1.404, 6, [-768.965, 138.076], [-776.755, 136.764]),
  site('beophu_alley', '법후 먹자골목 입구', '북악산로', [132.08, -472.22], 3.1296, 6, [132.127, -476.17], [132.033, -468.27]),
];
export const STRIP_COUNT = CROSSWALK_SITES.length * 2;
