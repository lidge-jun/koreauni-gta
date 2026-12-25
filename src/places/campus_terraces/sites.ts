/**
 * Placements of the independent GameModule 'campus_terraces':
 *   1. study tables for four with a crimson and ivory parasol
 *   2. bicycle racks at the edge of the walkways, with the bicycles that are parked there
 *   3. recycling stations with three bins below a small roof
 *   4. pergolas of timber and steel
 *
 * The coordinates were searched against public/data/world.json (outlines, roadways, footpaths, stairs, openings, water), the collision
 * meshes of the landmarks, the furniture, trees, beds and lanterns of the city generator, every place that answers E and the placements
 * of the other modules, then frozen here. tests/places/campus_terraces.test.ts repeats the checks.
 */
export const MODULE_NAME = 'campus_terraces';

/** Horizontal distance from the camera beyond which an instance is left out, metres. */
export const CULL_DISTANCE_M = 130;
/** Tables, racks, bicycles, stations and pergolas are five draw calls; six is the budget. */
export const MAX_DRAW_CALLS = 6;

/** Clearances that every plan keeps, metres. Roads are measured from the kerb, footpaths from their edge. */
export const MIN_ROAD_CLEARANCE_M = 1.5;
export const MIN_PATH_CLEARANCE_M = 0.3;
export const MIN_STAIR_CLEARANCE_M = 1;
export const MIN_BUILDING_CLEARANCE_M = 1.2;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_MODULE_CLEARANCE_M = 0.6;
export const MIN_CITY_PROP_CLEARANCE_M = 1;
export const MIN_SPOT_CLEARANCE_M = 2.2;
/** Steepest ground below a prop, and largest gap between its bed and the ground, metres. */
export const MAX_SLOPE = 0.09;
export const MAX_BED_ERROR_M = 0.03;

export type TerraceKind = 'study_table' | 'bicycle_rack' | 'recycling' | 'pergola';
export type TerraceZone =
  | 'central_library' | 'sk_future' | 'centennial' | 'minju' | 'business' | 'hana_square' | 'main_gate' | 'dormitory' | 'aegineung'
  | 'science' | 'beophu' | 'central_plaza' | 'humanities';

export const ZONE_LABELS: Readonly<Record<TerraceZone, string>> = {
  central_library: '중앙도서관',
  sk_future: 'SK미래관',
  centennial: '백주년기념관',
  minju: '민주광장',
  business: '경영관',
  hana_square: '하나스퀘어',
  main_gate: '정문',
  dormitory: '기숙사',
  aegineung: '애기능',
  science: '이공계',
  beophu: '법후',
  central_plaza: '중앙광장',
  humanities: '문과대학',
};

/** Half width, half depth and height of the free space each prop takes, metres. */
export const EXTENTS: Readonly<Record<TerraceKind, { readonly halfW: number; readonly halfD: number; readonly height: number }>> = {
  study_table: { halfW: 1.6, halfD: 1.6, height: 2.75 },
  bicycle_rack: { halfW: 1.45, halfD: 1, height: 1.7 },
  recycling: { halfW: 1.1, halfD: 0.55, height: 2.2 },
  pergola: { halfW: 2.3, halfD: 1.8, height: 2.8 },
};

export interface TerraceSite {
  readonly id: string;
  readonly kind: TerraceKind;
  readonly zone: TerraceZone;
  readonly x: number;
  readonly z: number;
  /** The front looks towards (sin yaw, cos yaw), which is the nearest way. */
  readonly yaw: number;
  /** Place in the list of its kind; picks colours and parked bicycles. */
  readonly index: number;
}

type Row = readonly [zone: TerraceZone, x: number, z: number, yaw: number];

const TABLE_ROWS: readonly Row[] = [
  ['sk_future', -56.0, 48.8, 3.095],
  ['sk_future', -48.8, 44.8, -2.287],
  ['centennial', 78.4, -110.4, -2.680],
  ['centennial', 83.2, -117.6, -2.263],
  ['central_library', -42.4, -288.8, -0.742],
  ['central_library', -20.0, -244.8, 2.414],
  ['central_library', 10.4, -235.2, -0.785],
  ['minju', -59.2, 100.8, -2.301],
  ['minju', -133.6, 121.6, -0.685],
  ['business', 56.0, -245.6, 2.112],
  ['business', 92.8, -128.0, 2.549],
  ['hana_square', -678.4, 371.2, -2.623],
  ['hana_square', -736.0, 407.2, 1.783],
  ['hana_square', -672.8, 368.0, -2.624],
];
const RACK_ROWS: readonly Row[] = [
  ['main_gate', -12.8, 40.8, -2.278],
  ['main_gate', -24.0, 30.4, -2.625],
  ['main_gate', 21.6, -20.8, -2.804],
  ['central_library', -26.4, -250.4, 2.414],
  ['central_library', 31.2, -274.4, 0.855],
  ['central_library', 4.8, -244.0, 0.966],
  ['aegineung', -586.4, 495.2, -2.300],
  ['aegineung', -713.6, 471.2, -1.206],
  ['science', -716.8, 527.2, -1.049],
  ['science', -771.2, 483.2, 2.087],
  ['science', -662.4, 632.8, -1.041],
  ['science', -652.0, 661.6, 2.102],
  ['beophu', -106.4, -287.2, -2.249],
  ['beophu', -93.6, -296.8, -1.947],
  ['dormitory', -496.0, -363.2, -0.722],
  ['dormitory', -504.8, -360.8, 2.535],
];
const RECYCLING_ROWS: readonly Row[] = [
  ['central_plaza', -36.0, 21.6, 0.455],
  ['central_plaza', 34.4, -47.2, 1.457],
  ['minju', -95.2, 148.8, 0.881],
  ['minju', -61.6, 107.2, -0.987],
  ['central_library', 38.4, -281.6, 0.855],
  ['central_library', 3.2, -235.2, 1.834],
  ['sk_future', -179.2, 0.8, -2.908],
  ['business', 59.2, -250.4, 0.806],
  ['centennial', 72.0, -140.0, 2.424],
  ['hana_square', -764.0, 415.2, -2.627],
  ['hana_square', -756.0, 373.6, 0.521],
  ['science', -687.2, 579.2, -1.049],
  ['science', -712.8, 535.2, -1.049],
  ['humanities', -226.4, -8.8, 0.842],
];
const PERGOLA_ROWS: readonly Row[] = [
  ['minju', -68.0, 112.0, 2.155],
  ['central_library', -79.0, -300.2, 2.398],
  ['science', -544.0, 536.8, 1.538],
];

const sites = (kind: TerraceKind, rows: readonly Row[]): readonly TerraceSite[] =>
  rows.map(([zone, x, z, yaw], index) => ({ id: kind + '_' + String(index + 1).padStart(2, '0'), kind, zone, x, z, yaw, index }));

export const TABLE_SITES = sites('study_table', TABLE_ROWS);
export const RACK_SITES = sites('bicycle_rack', RACK_ROWS);
export const RECYCLING_SITES = sites('recycling', RECYCLING_ROWS);
export const PERGOLA_SITES = sites('pergola', PERGOLA_ROWS);
/** Every placement of the module in one flat list. */
export const TERRACE_SITES: readonly TerraceSite[] = [...TABLE_SITES, ...RACK_SITES, ...RECYCLING_SITES, ...PERGOLA_SITES];

export const CRIMSON = 0x8b0029;
export const IVORY = 0xf3ead8;
const CHARCOAL = 0x3b4046;
const TIMBER: readonly number[] = [0xb27b4a, 0xa56e41, 0xbd8957];

/** Both tints of a prop. Neighbouring parasols swap crimson and ivory; station roofs alternate between crimson and charcoal. */
export function tintsOf(s: TerraceSite): readonly [a: number, b: number] {
  if (s.kind === 'study_table') return s.index % 2 ? [IVORY, CRIMSON] : [CRIMSON, IVORY];
  if (s.kind === 'recycling') return [s.index % 2 ? CHARCOAL : CRIMSON, IVORY];
  if (s.kind === 'pergola') return [TIMBER[s.index % TIMBER.length]!, IVORY];
  return [0xffffff, 0xffffff];
}

export interface ParkedBicycle {
  /** Index into RACK_SLOTS. */
  readonly slot: number;
  /** Rear wheel first. Neighbours alternate, so that their handlebars pass each other. */
  readonly reversed: boolean;
  /** How far it was pushed in, metres. */
  readonly shift: number;
  /** Colour of the frame, sRGB hex. */
  readonly tint: number;
}
/** Slots that are taken at one rack after the other. */
const PARKED: readonly (readonly number[])[] = [[0, 1, 3], [0, 2, 3, 4], [1, 2, 4], [0, 1, 2, 4], [1, 3, 4], [0, 1, 3, 4], [0, 2, 4]];
const FRAMES: readonly number[] = [0x8b0029, 0x24476b, 0xe9e4d6, 0x2c5a45, 0x24272b, 0xc98a1b, 0x6d8ea6, 0xb4452f];

/** Bicycles at a rack; none for any other prop. */
export function bicyclesOf(s: TerraceSite): readonly ParkedBicycle[] {
  if (s.kind !== 'bicycle_rack') return [];
  return PARKED[s.index % PARKED.length]!.map((slot, i) => ({
    slot,
    reversed: slot % 2 === 1,
    shift: (((s.index * 7 + slot * 5) % 9) - 4) * 0.012,
    tint: FRAMES[(s.index * 3 + i) % FRAMES.length]!,
  }));
}
