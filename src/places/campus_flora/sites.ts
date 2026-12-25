/**
 * Curated placements for the independent GameModule `campus_flora`:
 *   1. Granite curbed formal planters (boxwood hedge + crimson rose / azalea) around 중앙광장, 본관 and 인촌기념관
 *   2. Mossy granite boulders, ferns and wildflowers on both sides of 다람쥐길 (본관 -> 인촌기념관)
 *   3. Stone pots and ivy trellises beside the entrances of the stone buildings
 *
 * Coordinates were searched offline against public/data/world.json, the landmark collision meshes and the
 * placements of the other campus modules, then frozen here. tests/places/campus_flora.test.ts checks them again.
 * Local +Z of every planter, pot and trellis points at the viewer: (sin yaw, cos yaw).
 */

export const MODULE_NAME = 'campus_flora';

/** Horizontal XZ distance beyond which an instance is dropped, metres. */
export const CULL_DISTANCE_M = 130;
/** Hard ceiling of InstancedMesh draw calls. */
export const MAX_DRAW_CALLS = 8;
/** Clearances every placement keeps, metres. */
export const MIN_ROAD_CLEARANCE_M = 1.2;
export const MIN_PASSAGE_M = 1.8;
export const MIN_SPOT_CLEARANCE_M = 2.2;

export type FloraKind = 'planter' | 'rock' | 'fern' | 'wildflower' | 'stone_pot' | 'ivy_trellis';
export type PlanterZone = 'central_plaza' | 'main_hall' | 'inchon_hall';

export interface PlanterSite {
  readonly id: string;
  readonly zone: PlanterZone;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export interface EntranceSite {
  readonly id: string;
  readonly building: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  /**
   * Height of the paved deck, metres above sea level. The decks in front of 본관, 중앙도서관 and 인촌기념관 belong to
   * their models and stand up to 1.3 m above the terrain, which is all that WorldQuery.ground() knows there.
   */
  readonly deckY?: number;
}

/** x, z, yaw, scale */
type TrailRow = readonly [number, number, number, number];

/** Half extents of each kind at scale 1, metres. */
export const FOOTPRINTS: Readonly<Record<FloraKind, readonly [halfW: number, halfD: number]>> = {
  planter: [1.2, 0.55],
  rock: [0.52, 0.42],
  fern: [0.36, 0.36],
  wildflower: [0.26, 0.26],
  stone_pot: [0.42, 0.42],
  ivy_trellis: [0.8, 0.12],
};

export const PLANTER_SITES: readonly PlanterSite[] = [
  { id: 'planter_01', zone: 'main_hall', x: -139.94, z: -95.57, yaw: -2.29 },
  { id: 'planter_02', zone: 'main_hall', x: -138.36, z: -97.37, yaw: -2.29 },
  { id: 'planter_03', zone: 'main_hall', x: -136.77, z: -99.17, yaw: -2.29 },
  { id: 'planter_04', zone: 'main_hall', x: -91.14, z: -88.87, yaw: 0.84 },
  { id: 'planter_05', zone: 'main_hall', x: -92.75, z: -87.09, yaw: 0.84 },
  { id: 'planter_06', zone: 'main_hall', x: -139.89, z: -80.36, yaw: 2.68 },
  { id: 'planter_07', zone: 'main_hall', x: -137.75, z: -79.28, yaw: 2.68 },
  { id: 'planter_08', zone: 'main_hall', x: -135.6, z: -78.2, yaw: 2.68 },
  { id: 'planter_09', zone: 'main_hall', x: -136.39, z: -87.33, yaw: -0.47 },
  { id: 'planter_10', zone: 'main_hall', x: -134.24, z: -86.25, yaw: -0.47 },
  { id: 'planter_11', zone: 'main_hall', x: -132.1, z: -85.17, yaw: -0.47 },
  { id: 'planter_12', zone: 'main_hall', x: -147.51, z: -84.18, yaw: 2.68 },
  { id: 'planter_13', zone: 'main_hall', x: -145.36, z: -83.1, yaw: 2.68 },
  { id: 'planter_14', zone: 'inchon_hall', x: -282.24, z: -103.33, yaw: -2.22 },
  { id: 'planter_15', zone: 'inchon_hall', x: -283.69, z: -101.42, yaw: -2.22 },
  { id: 'planter_16', zone: 'inchon_hall', x: -285.14, z: -99.51, yaw: -2.22 },
  { id: 'planter_17', zone: 'inchon_hall', x: -288.26, z: -95.39, yaw: -2.22 },
  { id: 'planter_18', zone: 'inchon_hall', x: -289.71, z: -93.48, yaw: -2.22 },
  { id: 'planter_19', zone: 'inchon_hall', x: -263.11, z: -101.89, yaw: 1.62 },
  { id: 'planter_20', zone: 'inchon_hall', x: -262.98, z: -99.49, yaw: 1.62 },
  { id: 'planter_21', zone: 'inchon_hall', x: -262.86, z: -97.09, yaw: 1.62 },
  { id: 'planter_22', zone: 'inchon_hall', x: -262.56, z: -91.11, yaw: 1.62 },
  { id: 'planter_23', zone: 'inchon_hall', x: -262.44, z: -88.72, yaw: 1.62 },
  { id: 'planter_24', zone: 'inchon_hall', x: -262.2, z: -83.93, yaw: 1.62 },
  { id: 'planter_25', zone: 'inchon_hall', x: -262.08, z: -81.53, yaw: 1.62 },
  { id: 'planter_26', zone: 'inchon_hall', x: -254.2, z: -156.96, yaw: -1.62 },
  { id: 'planter_27', zone: 'inchon_hall', x: -254.08, z: -159.35, yaw: -1.62 },
  { id: 'planter_28', zone: 'central_plaza', x: -120.26, z: -56.67, yaw: 0.84 },
  { id: 'planter_29', zone: 'central_plaza', x: -121.86, z: -54.88, yaw: 0.84 },
  { id: 'planter_30', zone: 'central_plaza', x: -55.06, z: -122.98, yaw: -2.3 },
  { id: 'planter_31', zone: 'central_plaza', x: -56.66, z: -121.2, yaw: -2.3 },
  { id: 'planter_32', zone: 'central_plaza', x: -62.13, z: -115.16, yaw: -2.31 },
  { id: 'planter_33', zone: 'central_plaza', x: -63.74, z: -113.38, yaw: -2.31 },
  { id: 'planter_34', zone: 'central_plaza', x: -122.02, z: -48.9, yaw: -2.31 },
  { id: 'planter_35', zone: 'central_plaza', x: -123.63, z: -47.12, yaw: -2.31 },
  { id: 'planter_36', zone: 'central_plaza', x: -128.73, z: -59.22, yaw: 0.85 },
  { id: 'planter_37', zone: 'central_plaza', x: -127.14, z: -61.01, yaw: 0.85 },
  { id: 'planter_38', zone: 'central_plaza', x: -125.55, z: -62.81, yaw: 0.85 },
  { id: 'planter_39', zone: 'central_plaza', x: 13.66, z: -27.5, yaw: 1.84 },
  { id: 'planter_40', zone: 'central_plaza', x: 14.3, z: -25.19, yaw: 1.84 },
  { id: 'planter_41', zone: 'central_plaza', x: 29.06, z: -90.04, yaw: 2.46 },
  { id: 'planter_42', zone: 'central_plaza', x: 27.2, z: -91.55, yaw: 2.46 },
  { id: 'planter_43', zone: 'central_plaza', x: 7.62, z: -98.52, yaw: 2.43 },
  { id: 'planter_44', zone: 'central_plaza', x: 9.44, z: -96.96, yaw: 2.43 },
  { id: 'planter_45', zone: 'central_plaza', x: 13.16, z: -93.78, yaw: 2.43 },
  { id: 'planter_46', zone: 'central_plaza', x: 14.98, z: -92.22, yaw: 2.43 },
];

export const STONE_POT_SITES: readonly EntranceSite[] = [
  { id: 'pot_01', building: '본관', x: -156.9, z: -135.22, yaw: 0.86, deckY: 12.222 },
  { id: 'pot_02', building: '본관', x: -152.24, z: -140.44, yaw: 0.86, deckY: 12.214 },
  { id: 'pot_03', building: '중앙도서관', x: 4.12, z: -265.79, yaw: 0.86, deckY: 16.734 },
  { id: 'pot_04', building: '중앙도서관', x: 14.61, z: -277.87, yaw: 0.86, deckY: 16.507 },
  { id: 'pot_05', building: '인촌기념관', x: -277.17, z: -155.37, yaw: 0.83, deckY: 24.021 },
  { id: 'pot_06', building: '법학관 구관', x: -47.5, z: -266.46, yaw: 2.44 },
  { id: 'pot_07', building: '법학관 구관', x: -54.36, z: -272.28, yaw: 2.44 },
  { id: 'pot_08', building: '일반대학원', x: -64.2, z: -212.2, yaw: -2.28 },
  { id: 'pot_09', building: '일반대학원', x: -70.93, z: -204.28, yaw: -2.28 },
  { id: 'pot_10', building: '문과대학 서관', x: -199.68, z: -31.6, yaw: 0.84 },
  { id: 'pot_11', building: '문과대학 서관', x: -193.03, z: -39.07, yaw: 0.84 },
  { id: 'pot_12', building: '동원글로벌리더십홀', x: -146.13, z: -205.53, yaw: 0.86 },
  { id: 'pot_13', building: '동원글로벌리더십홀', x: -139.84, z: -214.63, yaw: 0.86 },
];

export const IVY_TRELLIS_SITES: readonly EntranceSite[] = [
  { id: 'ivy_01', building: '본관', x: -158.11, z: -134.28, yaw: 0.86, deckY: 12.243 },
  { id: 'ivy_02', building: '본관', x: -160.27, z: -131.79, yaw: 0.86, deckY: 12.233 },
  { id: 'ivy_03', building: '본관', x: -151.48, z: -141.77, yaw: 0.86, deckY: 12.214 },
  { id: 'ivy_04', building: '본관', x: -149.24, z: -144.2, yaw: 0.86, deckY: 12.211 },
  { id: 'ivy_05', building: '중앙도서관', x: 2.48, z: -266.03, yaw: 0.86, deckY: 16.995 },
  { id: 'ivy_06', building: '중앙도서관', x: 0.24, z: -263.6, yaw: 0.86, deckY: 16.994 },
  { id: 'ivy_07', building: '중앙도서관', x: 13.75, z: -279.01, yaw: 0.86, deckY: 16.97 },
  { id: 'ivy_08', building: '중앙도서관', x: 15.84, z: -281.57, yaw: 0.86, deckY: 16.991 },
  { id: 'ivy_09', building: '인촌기념관', x: -292.78, z: -141.45, yaw: 0.83 },
  { id: 'ivy_10', building: '인촌기념관', x: -295.08, z: -139.08, yaw: 0.83 },
  { id: 'ivy_11', building: '인촌기념관', x: -271.89, z: -164.62, yaw: 0.83 },
  { id: 'ivy_12', building: '인촌기념관', x: -269.67, z: -167.06, yaw: 0.83 },
  { id: 'ivy_13', building: '법학관 구관', x: -47.72, z: -265.2, yaw: 2.44 },
  { id: 'ivy_14', building: '법학관 구관', x: -55.57, z: -271.86, yaw: 2.44 },
  { id: 'ivy_15', building: '동원글로벌리더십홀', x: -136.21, z: -218.96, yaw: 0.86 },
];

const ROCK_ROWS: readonly TrailRow[] = [
  [-210.19, -139.06, 3.97, 0.77], [-212.14, -139.49, 5.51, 0.97], [-213.92, -139.4, 0.38, 0.62], [-215.85, -139.65, 1.47, 0.94],
  [-218.6, -139.85, 0.14, 1.03], [-211.83, -134.85, 2.4, 0.77], [-214.28, -134.78, 0.16, 1.08], [-215.84, -135.22, 0.01, 1.05],
  [-217.71, -134.97, 4.17, 1.05], [-221.86, -140.22, 6.22, 1.17], [-224.7, -140.14, 3.56, 1.11], [-219.96, -135.32, 5.6, 0.76],
  [-221.95, -135.34, 2.16, 0.69], [-224.16, -135.6, 2.89, 0.71], [-226.67, -135.65, 0.02, 0.96], [-227.45, -140.58, 4.86, 0.95],
  [-231.54, -140.56, 0.28, 1.14], [-230.44, -136.29, 0.21, 0.69], [-232.26, -136.19, 5.42, 0.82], [-238.14, -141.19, 2.72, 0.97],
  [-240.03, -141.06, 3.91, 0.96], [-235.76, -136.22, 5.85, 1.02], [-237.81, -136.33, 3.09, 1.17], [-239.65, -136.41, 3.35, 0.78],
  [-245.61, -141.55, 1.71, 0.79], [-243.34, -137, 1.78, 0.73], [-209.83, -125.46, 0.49, 1.44], [-207.43, -129.05, 3.59, 0.93],
  [-197.54, -140.21, 0.5, 1.05], [-199.94, -143.79, 5.92, 0.65], [-197.91, -145.76, 4.49, 0.71], [-196.35, -147.59, 6.09, 0.66],
  [-194.93, -149.68, 3.67, 0.7], [-192.23, -152.88, 4.46, 1.05], [-192.06, -135.2, 3.7, 0.64], [-193.29, -136.31, 0.79, 0.96],
  [-195.41, -137.84, 3.16, 0.68], [-195.51, -132.62, 5.13, 0.66], [-196.98, -133.38, 3.77, 0.68], [-198.1, -134.34, 5.98, 0.72],
  [-199.67, -133.58, 5.33, 0.93], [-201.36, -132.99, 0.83, 0.71], [-187.37, -158.11, 5.08, 0.79], [-182.63, -157.29, 4.58, 0.71],
  [-177.86, -162.93, 4.54, 0.64], [-185.55, -160.06, 0.67, 0.62], [-184.7, -161.66, 3.76, 1.11], [-183.72, -163.02, 4.72, 1.24],
  [-181.92, -164.36, 1.41, 0.88],
];

const FERN_ROWS: readonly TrailRow[] = [
  [-211.17, -134.05, 3.02, 0.9], [-214.72, -140.45, 5.21, 0.99], [-215.49, -140.59, 6.03, 0.99], [-216.48, -140.63, 3.04, 1.01],
  [-211.76, -134.23, 0.29, 0.86], [-212.68, -133.82, 4.96, 0.92], [-219.79, -140.23, 4.12, 0.86], [-223.16, -139.96, 1.25, 0.91],
  [-226.25, -140.94, 5.95, 1.16], [-219.2, -135.18, 0.83, 0.78], [-225.29, -134.55, 2, 0.8], [-228.81, -141.48, 1.62, 0.89],
  [-229.69, -140.69, 2.89, 0.82], [-231.41, -141.56, 4.99, 0.79], [-232.99, -140.69, 2.88, 0.76], [-233.97, -141.05, 0.35, 1],
  [-229.94, -135.52, 0.03, 0.95], [-234.18, -136.01, 3.39, 1.21], [-236.64, -140.8, 2.52, 0.91], [-237.34, -140.98, 3.98, 1.13],
  [-238.93, -142.19, 1.84, 1.22], [-237.16, -135.44, 4.05, 1.15], [-240.45, -136.38, 2.91, 0.81], [-241.48, -135.64, 0.02, 0.79],
  [-244.94, -141.91, 0.68, 1.18], [-246.25, -142.48, 4.17, 0.77], [-244.38, -135.63, 2.5, 1.1], [-245.43, -136.25, 2.29, 1.12],
  [-203.05, -139.96, 4.43, 0.89], [-200.92, -143.98, 2.64, 1.12], [-199.12, -146.07, 0.84, 0.79], [-198.52, -146.61, 2.45, 1.04],
  [-198.09, -147.1, 0.15, 0.85], [-197.68, -148.12, 6.25, 1.08], [-197, -148.72, 3.47, 0.81], [-194.6, -150.52, 0.48, 0.95],
  [-192.93, -152.48, 4.46, 0.99], [-191.64, -153.72, 6.13, 0.97], [-188.46, -157.15, 3, 1.07], [-194.89, -131.8, 2.04, 1.08],
  [-190.61, -135.12, 6.02, 1.03], [-194.93, -138.7, 3.1, 0.96], [-196.15, -132.46, 3.72, 1.16], [-198.46, -133.07, 1.01, 0.96],
  [-200.97, -132.38, 4.45, 0.84], [-201.97, -131.33, 5.85, 0.92], [-203.06, -131.53, 3.57, 1.14], [-182.65, -155.72, 2.66, 1.23],
  [-179.05, -159.95, 2.35, 0.81], [-178.27, -161.64, 0.64, 0.8], [-177.56, -162.18, 3.97, 1.15], [-177.26, -163.78, 3.1, 0.83],
  [-186.58, -160.88, 2, 0.93], [-183.03, -164.43, 3.01, 0.9], [-181.61, -165.37, 1.23, 0.92],
];

const WILDFLOWER_ROWS: readonly TrailRow[] = [
  [-209.28, -139.03, 2.92, 1.14], [-217.45, -139.36, 5.63, 0.89], [-220.71, -139.68, 0.13, 0.77], [-221.38, -135.49, 1.71, 0.9],
  [-226.6, -140.14, 3.48, 1.18], [-228.25, -140.21, 5.13, 1.19], [-227.99, -136.09, 4.74, 1.02], [-228.96, -136.1, 1.64, 0.98],
  [-235.57, -140.43, 1.35, 0.98], [-234.59, -136.4, 3.14, 0.82], [-238.65, -136.9, 5.56, 0.78], [-242.5, -137.15, 0.07, 0.75],
  [-214.47, -126.63, 0.1, 0.76], [-198.97, -138.77, 3.68, 1.1], [-203.25, -139.29, 3, 0.78], [-199.46, -144.13, 2.64, 1.2],
  [-198.93, -144.85, 4.5, 1.13], [-195.36, -148.59, 0.4, 0.78], [-193.61, -151.13, 2.19, 1.07], [-192.97, -151.48, 5.37, 1.21],
  [-190.21, -132.55, 0.49, 1.12], [-194.46, -131.14, 2.68, 1.12], [-192.6, -135.25, 5.07, 0.77], [-194.11, -136.88, 5.91, 1.11],
  [-196.46, -138.08, 5.73, 0.93], [-194.3, -131.66, 4.67, 1.16], [-200.41, -133.16, 3.14, 0.99], [-184.11, -155.85, 0.79, 0.86],
  [-187.77, -157.68, 0.38, 1], [-182.25, -157.87, 0.85, 0.94], [-181.11, -159.36, 1.06, 0.8], [-180.4, -160.06, 3.01, 0.8],
  [-179.28, -161.37, 6.1, 0.79], [-184.97, -160.93, 0.95, 0.84], [-179.83, -166.58, 3.91, 1.18],
];

export interface FloraSite {
  readonly id: string;
  readonly kind: FloraKind;
  /** Campus zone or the building the item belongs to. */
  readonly group: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly deckY?: number;
}

const TRAIL_GROUP = '다람쥐길';

function trailSites(kind: 'rock' | 'fern' | 'wildflower', rows: readonly TrailRow[]): FloraSite[] {
  const [halfW, halfD] = FOOTPRINTS[kind];
  return rows.map(([x, z, yaw, scale], i) => ({
    id: `${kind}_${String(i + 1).padStart(2, '0')}`,
    kind,
    group: TRAIL_GROUP,
    x,
    z,
    yaw,
    scale,
    halfW: halfW * scale,
    halfD: halfD * scale,
  }));
}

function entranceSites(kind: 'stone_pot' | 'ivy_trellis', sites: readonly EntranceSite[]): FloraSite[] {
  const [halfW, halfD] = FOOTPRINTS[kind];
  return sites.map((s) => ({
    id: s.id,
    kind,
    group: s.building,
    x: s.x,
    z: s.z,
    yaw: s.yaw,
    scale: 1,
    halfW,
    halfD,
    ...(s.deckY === undefined ? {} : { deckY: s.deckY }),
  }));
}

export const ROCK_SITES: readonly FloraSite[] = trailSites('rock', ROCK_ROWS);
export const FERN_SITES: readonly FloraSite[] = trailSites('fern', FERN_ROWS);
export const WILDFLOWER_SITES: readonly FloraSite[] = trailSites('wildflower', WILDFLOWER_ROWS);

/** Every placement of the module in one flat list. */
export const FLORA_SITES: readonly FloraSite[] = [
  ...PLANTER_SITES.map((s): FloraSite => ({
    id: s.id,
    kind: 'planter',
    group: s.zone,
    x: s.x,
    z: s.z,
    yaw: s.yaw,
    scale: 1,
    halfW: FOOTPRINTS.planter[0],
    halfD: FOOTPRINTS.planter[1],
  })),
  ...ROCK_SITES,
  ...FERN_SITES,
  ...WILDFLOWER_SITES,
  ...entranceSites('stone_pot', STONE_POT_SITES),
  ...entranceSites('ivy_trellis', IVY_TRELLIS_SITES),
];
