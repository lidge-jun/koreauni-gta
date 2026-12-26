/**
 * Placements of the independent GameModule 'campus_autumn_carpet': fallen leaves below 16 ginkgos and maples that the city generator plants
 * beside the paths of the campus and the pavements of 안암동.
 *
 * Every patch was searched on world.json, nav.bin and the ground mesh of the city, and compared with all meshes of the running game, then
 * frozen here. A patch lies in one plane of the ground, clear of kerbs, stone borders, steps, walls, doors, water and terrain openings.
 * tests/places/campus_autumn_carpet.test.ts repeats the checks on the map.
 */
import type { WorldQuery } from '../../contracts/world.ts';

export const MODULE_NAME = 'campus_autumn_carpet';

/** Carpets whose middle is farther than this from the camera on the ground plane are not drawn, metres. */
export const CULL_DISTANCE_M = 120;
export const MAX_DRAW_CALLS = 2;
/** Both layers together, all carpets counted. */
export const MAX_TRIANGLES = 18_000;
/** The city draws raised pavements this much above the terrain. */
export const KERB_HEIGHT_M = 0.13;
/** Every corner of a lying leaf is between these heights above the ground that is drawn, metres. */
export const LIE_LOW_M = 0.015;
export const LIE_HIGH_M = 0.025;
/** Nothing of a patch reaches farther than this from its middle, metres. */
export const PATCH_RADIUS_M = 0.42;
/** All leaves lie within this distance of their tree, metres. */
export const TREE_REACH_M = 4;
/** Steepest ground that carries leaves, degrees. */
export const MAX_SLOPE_DEG = 10;

/** Leaves of one carpet that the wind plays with, and how many of them turn round the same point. */
export const WIND_LEAVES_PER_SITE = 15;
export const LEAVES_PER_SWIRL = 4;

export const GINKGO_GOLD = 0xe8b931;
export const MAPLE_CRIMSON = 0xa81d2c;
export const AUTUMN_ORANGE = 0xd96b27;
export const DRY_BROWN = 0x8c5a2b;

export type P2 = readonly [x: number, z: number];
export type Vec = readonly [x: number, y: number, z: number];
export type District = 'central_plaza' | 'main_gate' | 'main_hall' | 'minju_plaza' | 'squirrel_trail' | 'inchon_hill' | 'aegi_woods' | 'hana_square' | 'anam_ro' | 'chamsari';
export const DISTRICT_LABELS: Readonly<Record<District, string>> = {
  central_plaza: '중앙광장 은행나무길',
  main_gate: '정문',
  main_hall: '본관 앞 돌길',
  minju_plaza: '민주광장',
  squirrel_trail: '다람쥐길',
  inchon_hill: '인촌기념관 언덕',
  aegi_woods: '애기능 숲길',
  hana_square: '하나스퀘어',
  anam_ro: '안암로',
  chamsari: '참살이길 들머리',
};

export interface CarpetSite {
  readonly id: string;
  readonly district: District;
  readonly label: string;
  /** Share of maple leaves, 0..1. The others are ginkgo leaves. */ readonly maple: number;
  /** Height of the paving above the terrain, metres. */ readonly lift: number;
  /** The tree of the city that has shed the leaves. */ readonly tree: { readonly kind: 'ginkgo' | 'maple'; readonly x: number; readonly z: number };
  /** Middles of the patches, from the thick middle of the carpet to its thin rim. */ readonly patches: readonly P2[];
}

export const CARPET_SITES: readonly CarpetSite[] = [
  {
    id: 'plaza_ginkgo_west', district: 'central_plaza', label: '중앙광장 은행나무길 서쪽', maple: 0.08, lift: 0,
    tree: { kind: 'ginkgo', x: -133.648, z: -54.936 },
    patches: [
      [-132.7, -54.49], [-132.88, -53.52], [-131.79, -54.76], [-133.43, -53.65], [-133.29, -53.11], [-131.58, -54.24], [-132.69, -52.97],
      [-133.08, -54.05], [-133.64, -52.71], [-131.43, -55.18], [-133.1, -52.55], [-133.79, -53.24], [-131.45, -53.75], [-131.22, -54.68],
      [-131.03, -54.14], [-131.79, -53.32], [-130.84, -55.09], [-134.19, -52.79], [-134.03, -52.3], [-130.34, -55.01], [-134.55, -52.4], [-130.67, -54.59],
    ],
  },
  {
    id: 'plaza_ginkgo_east', district: 'central_plaza', label: '중앙광장 은행나무길 동쪽', maple: 0.1, lift: 0,
    tree: { kind: 'ginkgo', x: 16.996, z: -15.094 },
    patches: [
      [18.51, -17.16], [18.83, -16.77], [19.03, -17.31], [18.12, -17.6], [18.68, -17.71], [17.97, -17.1], [18.29, -16.64], [19.25, -16.31],
      [18.67, -16.23], [17.73, -16.52], [17.4, -18.44], [19.21, -17.81], [17.22, -17.9], [16.85, -18.33], [16.65, -17.84], [16.26, -18.25], [16.49, -17.3],
      [17.22, -16.43], [18.29, -15.17],
    ],
  },
  {
    id: 'main_gate', district: 'main_gate', label: '정문 안 은행나무', maple: 0.14, lift: 0,
    tree: { kind: 'ginkgo', x: 12.284, z: 0.389 },
    patches: [
      [10.76, -0.93], [10.42, -0.49], [10.23, -1], [10.55, -1.43], [11.32, -0.78], [11.1, -1.31], [10.92, -1.85], [10.93, -0.39], [9.86, -0.57],
      [9.68, -1.13], [10.76, 0.55], [9.31, -0.71], [10.04, -1.53], [11.29, -2.3], [12.39, -2.1], [9.84, 0.88], [12.56, -1.55], [12.22, -1.14],
      [8.95, -0.24], [9.48, 1.35], [9.29, 0.8], [8.76, 0.7],
    ],
  },
  {
    id: 'tiger_road', district: 'main_gate', label: '정문 호랑이길 단풍나무', maple: 0.88, lift: 0,
    tree: { kind: 'maple', x: -15.289, z: 29.33 },
    patches: [
      [-13.66, 27.33], [-14.04, 26.91], [-13.33, 27.74], [-13.46, 26.81], [-13.81, 26.35], [-14.59, 26.96], [-13.16, 27.25], [-12.81, 27.68],
      [-14.72, 26.02], [-12.92, 26.73], [-12.11, 28.56], [-12.54, 29.64], [-12.33, 29.08], [-15.26, 26.1], [-15.51, 26.61], [-15.84, 26.18],
      [-11.76, 28.99], [-11.97, 29.51], [-12.17, 30.08], [-14.3, 28.86], [-13.95, 29.32],
    ],
  },
  {
    id: 'main_hall_west', district: 'main_hall', label: '본관 앞 돌길 서쪽', maple: 0.12, lift: 0,
    tree: { kind: 'ginkgo', x: -144.039, z: -97.802 },
    patches: [
      [-142.57, -96.49], [-142.19, -96.88], [-141.98, -96.36], [-141.83, -97.3], [-143.1, -95.09], [-141.6, -96.79], [-141.23, -97.21], [-141.06, -96.69],
      [-141.42, -97.76], [-143.63, -95.2], [-140.89, -97.6], [-142.55, -95.02], [-141.46, -96.25], [-141.05, -98.16], [-142.94, -94.6], [-140.72, -97.07],
      [-143.49, -94.71], [-143.87, -94.26], [-143.44, -97.64], [-144.92, -95.97],
    ],
  },
  {
    id: 'main_hall_east', district: 'main_hall', label: '본관 앞 돌길 동쪽', maple: 0.86, lift: 0,
    tree: { kind: 'maple', x: -114.278, z: -124.209 },
    patches: [
      [-115.8, -125.52], [-115.42, -125.96], [-115.03, -126.37], [-116.7, -125.25], [-115.56, -126.48], [-117.04, -124.81], [-115.24, -126.89],
      [-114.68, -126.81], [-116.89, -124.26], [-114.29, -127.2], [-114.87, -127.34], [-117.46, -124.41], [-117.65, -123.44], [-113.4, -126.07],
    ],
  },
  {
    id: 'minju_north', district: 'minju_plaza', label: '민주광장 단풍나무 아래', maple: 0.9, lift: 0,
    tree: { kind: 'maple', x: -133.697, z: 107.687 },
    patches: [
      [-134.04, 105.73], [-134.57, 105.83], [-134.42, 105.27], [-133.48, 105.61], [-133.13, 106.07], [-135.13, 105.89], [-133.28, 105.08],
      [-133.85, 105.19], [-134.26, 106.24], [-134.95, 105.39], [-133.7, 106.18], [-132.92, 105.53], [-134.81, 106.35], [-133.67, 104.67],
      [-132.76, 105.01], [-134.24, 104.79], [-133.32, 106.58], [-135.53, 105.46], [-134.45, 106.79], [-135.35, 104.98], [-135.68, 106.03],
      [-135.33, 106.41], [-133.86, 106.67],
    ],
  },
  {
    id: 'minju_west', district: 'minju_plaza', label: '민주광장 서쪽 은행나무 아래', maple: 0.1, lift: 0,
    tree: { kind: 'ginkgo', x: -170.457, z: 104.659 },
    patches: [
      [-169.54, 102.78], [-169.15, 103.14], [-169.01, 102.58], [-168.75, 103.55], [-169.67, 103.33], [-169.43, 102.25], [-170.11, 102.97],
      [-169.29, 103.73], [-170.84, 101.64], [-170.24, 103.51], [-170.28, 101.45], [-170.92, 102.22], [-168.93, 102.03], [-170.61, 103.14],
      [-171.33, 101.84], [-171.45, 102.36], [-171.23, 101.26], [-167.66, 103.15], [-171.77, 101.46], [-167.6, 105.17], [-167.49, 104.63],
    ],
  },
  {
    id: 'squirrel_trail', district: 'squirrel_trail', label: '다람쥐길 북쪽 끝', maple: 0.85, lift: 0,
    tree: { kind: 'maple', x: -159.028, z: -199.928 },
    patches: [
      [-158.04, -202.98], [-156.72, -201.88], [-159.15, -202.02], [-157.17, -202.24], [-157.85, -200.96], [-159.58, -202.39], [-158.41, -203.33],
      [-159.25, -201.44], [-155.86, -201.15], [-157.97, -200.36], [-157.47, -200.55], [-158.42, -200.76], [-159.66, -201.82], [-156.99, -200.23],
      [-159.8, -201.26], [-158.91, -200.54],
    ],
  },
  {
    id: 'inchon_hill', district: 'inchon_hill', label: '인촌기념관 언덕 산책로', maple: 0.9, lift: 0,
    tree: { kind: 'maple', x: -275.161, z: -111.236 },
    patches: [
      [-277.15, -112.73], [-277.5, -112.28], [-276.82, -113.2], [-276.95, -112.23], [-277.37, -113.3], [-277.73, -112.83], [-277.05, -113.72],
      [-277.94, -113.35], [-278.05, -112.37], [-277.6, -113.76], [-277.6, -111.37], [-275.67, -113.07], [-278.15, -111.44], [-275.57, -114],
      [-278.27, -112.87], [-277.95, -110.92], [-275.81, -114.54], [-278.53, -110.94], [-275.37, -113.53], [-275.24, -114.44], [-278.31, -110.48],
      [-275, -113.92],
    ],
  },
  {
    id: 'aegi_ginkgo', district: 'aegi_woods', label: '애기능 숲길 은행나무', maple: 0.14, lift: 0,
    tree: { kind: 'ginkgo', x: -645.948, z: 474.803 },
    patches: [
      [-646.95, 476.8], [-646.48, 477.08], [-646.02, 476.85], [-646.47, 475.42], [-646.48, 477.67], [-645.97, 475.72], [-646.98, 477.38], [-646.95, 475.7],
      [-646.03, 477.42], [-647.49, 477.63], [-647.47, 477.1], [-647.92, 477.35], [-645.5, 475.42], [-645.04, 477.44], [-647.95, 476.8], [-646.45, 473.77],
      [-645.48, 474.35], [-646.9, 474.04], [-647.43, 473.75], [-647.39, 474.27], [-646.89, 473.47], [-646.45, 473.19],
    ],
  },
  {
    id: 'aegi_maple', district: 'aegi_woods', label: '애기능 숲길 단풍나무', maple: 0.84, lift: 0,
    tree: { kind: 'maple', x: -621.868, z: 441.218 },
    patches: [
      [-619.24, 441.01], [-619.05, 441.52], [-618.94, 440.59], [-618.83, 442.06], [-618.68, 441.12], [-620.56, 437.95], [-618.78, 439.59],
      [-618.49, 441.6], [-619.8, 438.54], [-618.38, 440.65], [-621.04, 441.78], [-620.82, 442.33], [-621.79, 438.74],
    ],
  },
  {
    id: 'hana_square', district: 'hana_square', label: '하나스퀘어 진입로', maple: 0.12, lift: 0,
    tree: { kind: 'ginkgo', x: -703.741, z: 349.882 },
    patches: [
      [-702.02, 348.89], [-702.25, 349.38], [-700.86, 349.87], [-702.56, 348.92], [-702.31, 348.41], [-701.16, 350.31], [-701.72, 348.43],
      [-701.41, 350.8], [-702.84, 348.41], [-701.73, 350.32], [-700.84, 350.8], [-702.02, 347.94], [-702.58, 349.88], [-702, 350.83], [-701.42, 347.94],
      [-703.1, 348.91], [-702.58, 347.91], [-700.62, 349.38], [-702.84, 349.37], [-702.3, 347.44], [-701.66, 351.31], [-703.14, 347.96], [-701.11, 351.29],
      [-703.41, 348.42],
    ],
  },
  {
    id: 'anam_ro', district: 'anam_ro', label: '안암로 은행나무 가로수', maple: 0.06, lift: KERB_HEIGHT_M,
    tree: { kind: 'ginkgo', x: -48.1, z: 99.475 },
    patches: [
      [-48.13, 97.93], [-48.49, 98.37], [-47.73, 97.48], [-47.55, 98.03], [-47.2, 97.61], [-47.92, 98.47], [-48.29, 97.42], [-48.64, 97.86],
      [-48.28, 98.85], [-47.4, 97.07], [-47.98, 96.93], [-46.83, 97.15], [-48.8, 98.77], [-48.99, 98.29], [-47.35, 98.53], [-48.84, 97.29], [-47.7, 98.95],
      [-49.25, 97.72], [-47.08, 96.64], [-49.37, 98.71], [-47.6, 96.51], [-48.49, 96.84], [-49.76, 99.14],
    ],
  },
  {
    id: 'chamsari_north', district: 'chamsari', label: '참살이길 북쪽 들머리 단풍 가로수', maple: 0.9, lift: KERB_HEIGHT_M,
    tree: { kind: 'maple', x: -446.453, z: 225.18 },
    patches: [
      [-447.67, 225.73], [-448.22, 225.76], [-447.97, 225.24], [-447.42, 226.2], [-447.95, 226.2], [-447.14, 225.7], [-447.44, 225.26], [-448.8, 225.76],
      [-446.83, 226.19], [-448.53, 225.29], [-448.51, 226.22], [-449.35, 225.77], [-446.29, 226.17], [-449.06, 226.22], [-445.7, 226.17],
      [-449.11, 225.26], [-445.45, 225.65], [-446.03, 225.71], [-449.68, 225.3], [-449.92, 225.79], [-445.72, 225.18], [-449.64, 226.25],
    ],
  },
  {
    id: 'chamsari_south', district: 'chamsari', label: '참살이길 남쪽 들머리 은행 가로수', maple: 0.08, lift: KERB_HEIGHT_M,
    tree: { kind: 'ginkgo', x: -397.099, z: 624.239 },
    patches: [
      [-395.91, 625.23], [-395.5, 624.85], [-395.84, 625.77], [-395.4, 625.44], [-395.75, 626.33], [-395.34, 625.96], [-395.61, 624.3], [-396.88, 625.37],
      [-396.78, 625.94], [-396.7, 626.49], [-395.64, 626.88], [-394.86, 625.63], [-395.05, 624.53], [-395.25, 626.55], [-394.81, 626.18],
      [-394.96, 625.08], [-395.16, 624], [-395.78, 623.21], [-396.72, 623.38], [-397.21, 623.15], [-396.8, 622.8], [-395.83, 622.64],
    ],
  },
];

/** A piece of ground with its own directions. x and z lie in the slope, up stands on it. All have length 1. */
export interface Plane {
  readonly at: Vec;
  readonly x: Vec;
  readonly up: Vec;
  readonly z: Vec;
}
export interface PlacedPatch extends Plane {
  /** 0 in the middle of the carpet, 1 at its rim. */ readonly rim: number;
}
export interface PlacedCarpet {
  readonly site: CarpetSite;
  /** Middle of the carpet on the ground plane. */ readonly x: number;
  readonly z: number;
  /** Lowest and highest patch. */ readonly low: number;
  readonly high: number;
  /** From the middle to the outermost leaf on the ground plane, metres. */ readonly radius: number;
  readonly patches: readonly PlacedPatch[];
}

/** Always the same number in [0, 1) for the same pair. */
export function chance(a: number, b: number): number {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** The ground at a point, its x direction turned by yaw. Null where there is none, or where a room or a broken number answers. */
export function planeAt(world: WorldQuery, x: number, z: number, lift: number, yaw: number): Plane | null {
  const hit = Number.isFinite(x) && Number.isFinite(z) ? world.ground(x, z) : null;
  if (hit === null || hit.surface === 'indoor' || hit.surface === 'water') return null;
  const { x: nx, y: ny, z: nz } = hit.normal;
  if (![hit.y, lift, yaw, nx, ny, nz].every(Number.isFinite) || ny < 0.5) return null;
  // The level direction of yaw, laid down into the slope.
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const drop = -(nx * c - nz * s) / ny;
  const l = Math.hypot(1, drop);
  const [ax, ay, az] = [c / l, drop / l, -s / l];
  return { at: [x, hit.y + lift, z], x: [ax, ay, az], up: [nx, ny, nz], z: [ay * nz - az * ny, az * nx - ax * nz, ax * ny - ay * nx] };
}

/** Lays a carpet on the ground. Patches without ground are left out, and a carpet without patches is null. */
export function placeCarpet(world: WorldQuery, site: CarpetSite, number = 0): PlacedCarpet | null {
  const last = Math.max(1, site.patches.length - 1);
  const patches = site.patches.flatMap(([x, z], i): PlacedPatch[] => {
    const plane = planeAt(world, x, z, site.lift, chance(number, i) * Math.PI * 2);
    return plane === null ? [] : [{ ...plane, rim: i / last }];
  });
  if (patches.length === 0) return null;
  const x = patches.reduce((n, p) => n + p.at[0], 0) / patches.length;
  const z = patches.reduce((n, p) => n + p.at[2], 0) / patches.length;
  const heights = patches.map((p) => p.at[1]);
  const radius = Math.max(...patches.map((p) => Math.hypot(p.at[0] - x, p.at[2] - z))) + PATCH_RADIUS_M;
  return { site, x, z, low: Math.min(...heights), high: Math.max(...heights), radius, patches };
}

export function placeCarpets(world: WorldQuery, sites: readonly CarpetSite[] = CARPET_SITES): PlacedCarpet[] {
  return sites.flatMap((site, i) => placeCarpet(world, site, i) ?? []);
}
