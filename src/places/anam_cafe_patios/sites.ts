/**
 * Placements of the independent GameModule 'anam_cafe_patios': ten small café terraces, each a table with two chairs, coffee and cake, a cordless
 * lamp and a terracotta pot. Four stand in 참살이길, three in 고대앞, two in 법후 and one at 안암오거리.
 *
 * The coordinates were searched against public/data/world.json and nav.bin, everything the city generator draws near the ground with and without
 * the shop survey, and everything the other modules put there, then frozen here. tests/places/anam_cafe_patios.test.ts repeats the checks.
 *
 * Frame of every site: +z looks away from the shop wall to the space where people walk. The chairs stand to the left and right of the table.
 */
export const MODULE_NAME = 'anam_cafe_patios';
/** Horizontal distance from the camera beyond which a set is left out, metres. */
export const CULL_DISTANCE_M = 115;
/** Two kinds of table, the chairs, and what stands on and beside a table. */
export const MAX_DRAW_CALLS = 4;

/** Clearances that every set keeps, metres. Roads are measured from the edge of the carriageway. */
export const MIN_PASSAGE_M = 1.8;
export const WALL_GAP_M = [0.35, 0.8] as const;
export const MIN_ROAD_CLEARANCE_M = 1.8;
export const MIN_HOLE_CLEARANCE_M = 1;
export const MIN_STAIR_CLEARANCE_M = 0.5;
export const MIN_WATER_CLEARANCE_M = 1;
export const MIN_CROSSING_CLEARANCE_M = 0.3;
/** From places that answer E and from the people and items of the missions, as for parked cars. */
export const MIN_SPOT_CLEARANCE_M = 1.3;
/** From the lines on which people walk. */
export const MIN_WALK_LINE_M = 0.4;
/** Beside the doors, stairs and garages of shops. */
export const MIN_DOOR_SIDE_M = 0.3;
/** Largest distance between a foot and the drawn pavement, metres. */
export const MAX_FOOT_GAP_M = 0.02;

/** The drawn pavement of 참살이길 lies this much above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;

/** The night factor of the environment from which the table lamps come on, and where they reach full strength. */
export const GLOW_FROM = 0.2;
export const GLOW_FULL = 0.6;

/** Half width, half depth and height of a whole set, metres. */
export const HALF_W_M = 0.9;
export const HALF_D_M = 0.345;
export const HEIGHT_M = 0.99;

/** Height of a table top, and half its width, metres. */
export const TABLE_TOP_M = 0.74;
export const TOP_R_M = 0.3;
/** Middle of a chair beside the middle of the table, metres, and how far it is turned towards the street, radians. */
export const CHAIR_U_M = 0.61;
export const CHAIR_TURN = 0.12;
/** Middle of the lamp and of the pot, metres to the right of the table and towards the street. */
export const LAMP_V_M = -0.125;
export const POT_U_M = 0.325;
export const POT_V_M = -0.25;
export const POT_R_M = 0.09;
/** Feet reach this far into the ground, so that the grain of the paving shows no gap. */
export const FOOT_M = 0.006;

export type PatioDistrict = 'chamsari' | 'godae_ap' | 'beophu' | 'ogeori';
export const DISTRICT_LABELS: Readonly<Record<PatioDistrict, string>> = {
  chamsari: '참살이길',
  godae_ap: '고대앞',
  beophu: '법후',
  ogeori: '안암오거리',
};

export interface PatioSite {
  readonly id: string;
  readonly district: PatioDistrict;
  /** The street it looks at, as the map names it. */ readonly street: string;
  /** World id of the house behind it. */ readonly building: string;
  readonly x: number;
  readonly z: number;
  /** The set looks towards (sin yaw, cos yaw). */ readonly yaw: number;
  /** Drawn pavement above the terrain, metres. */ readonly lift: number;
  /** Oak top on a pedestal, or terrazzo top on four legs. */ readonly table: 'round' | 'square';
  /** Table, lamp and pot are turned by half a circle. */ readonly turned: boolean;
  /** Index into CHAIR_TINTS. */ readonly tint: number;
}

/** Stain of the chair slats: natural oak, sage, brick red, cream and deep green. sRGB, multiplied with the grain. */
export const CHAIR_TINTS = [0xffffff, 0xb6c9b0, 0xd98a74, 0xfff2d8, 0x7fa38f] as const;

type Row = readonly [district: PatioDistrict, street: string, building: string, x: number, z: number, yaw: number, lift: number];
const ROWS: readonly Row[] = [
  ['chamsari', '고려대로24길', '461321db-ea1b-4103-86c0-495a027b2bb6', -426.332, 250.928, 1.5938, PAVEMENT_LIFT_M],
  ['chamsari', '고려대로24길', 'vw15650-22705', -425.55, 268.685, 1.64217, PAVEMENT_LIFT_M],
  ['chamsari', '고려대로24길', 'b1f30667-7882-4f21-b188-de737ee82c3a', -405.063, 445.567, -1.57361, 0],
  ['chamsari', '고려대로24길', '909d9955-c726-4813-a232-d9b2ffc1809c', -403.147, 538.3, -1.58272, 0],
  ['godae_ap', '고려대로26길', 'vw16399-22955', -364.475, 299.053, -1.54145, 0],
  ['godae_ap', '제기로5길', '48f3f224-d93d-4616-bceb-dd8385b1854f', 82.016, 38.261, 1.27141, 0],
  ['godae_ap', '제기로5길', 'd6a53211-9ea9-4313-ba2b-aede8165e08b', 30.352, 107.664, 1.19328, 0],
  ['beophu', '북악산로', 'a18a86d0-d67b-46da-9b98-06c28f6657e4', 113.858, -479.583, 0.32796, 0],
  ['beophu', '북악산로', '780ac65b-9473-4c8e-9f7e-43caf66b67c1', 133.26, -483.045, 0, 0],
  ['ogeori', '안암로', 'vw15375-26861', -458.526, 677.035, -2.45343, PAVEMENT_LIFT_M],
];

export const PATIO_SITES: readonly PatioSite[] = ROWS.map(([district, street, building, x, z, yaw, lift], i) => ({
  id: 'patio.' + district + '.' + String(ROWS.slice(0, i + 1).filter((r) => r[0] === district).length).padStart(2, '0'),
  district,
  street,
  building,
  x,
  z,
  yaw,
  lift,
  table: i % 2 === 0 ? 'round' : 'square',
  turned: i % 4 === 1 || i % 4 === 2,
  tint: i % CHAIR_TINTS.length,
}));

export const chairTintOf = (q: Pick<PatioSite, 'tint'>): number => CHAIR_TINTS[q.tint % CHAIR_TINTS.length]!;
