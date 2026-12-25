/**
 * Placements of the independent GameModule 'anam_street_banners': crimson and ivory banners on 20 lamp posts before the main gate (정문),
 * along 안암로 and 고려대로 up to 안암역, and around 중앙광장.
 *
 * Every post stands in the city already. On the two avenues they are the steel posts of src/city/props/street.ts, on the campus the lanterns
 * of campusLamps(). polesOf() has only the concrete poles of side streets, which carry cables, so none of them is used. The posts were chosen
 * on world.json and nav.bin by the free space around the cloth and by how well the crowns of the street trees leave it in sight, then
 * frozen here. tests/places/anam_street_banners.test.ts repeats the checks.
 *
 * Frame of a banner: u from the post along the arm, away from the carriageway, y up, n along the street, which is where the front looks.
 */
export const MODULE_NAME = 'anam_street_banners';

/** Banners are left out beyond this horizontal distance from the camera, metres. */
export const CULL_DISTANCE_M = 140;
/** A banner whose post was knocked over comes back once the camera has been this far away. The post itself is back by then. */
export const RETURN_DISTANCE_M = 150;
export const MAX_DRAW_CALLS = 2;

/** Everything that hangs stays at least this far above the ground below it. */
export const MIN_FOOT_M = 3.1;
export const MIN_WALL_CLEARANCE_M = 1;
export const MIN_SIGNAL_CLEARANCE_M = 5;
/** From crowns of trees, signs, wires, other lamps and everything that other modules draw. */
export const MIN_AIR_CLEARANCE_M = 0.5;
/** Share of the views from the carriageway, 8 to 32 m away on either side, in which no tree hides the cloth. */
export const MIN_ROAD_SIGHT = 0.7;

/** Cloth, metres. gap: from the middle of the post to the near edge. */
export const CLOTH = { width: 0.58, height: 1.45, gap: 0.14 } as const;
/** Farthest point of an arm from the middle of the post. */
export const ARM_REACH_M = 0.765;

export type PostKind = 'lampPost' | 'campusLamp';
type Profile = readonly (readonly [radius: number, height: number])[];
/**
 * low: height of the lower arm above the foot of the post. The upper one sits CLOTH.height above it.
 * kerb: how far the foot stands above the terrain. shaft: outline of the post where the clamps go, as src/city/props draws it.
 */
export const POSTS: Readonly<Record<PostKind, { readonly low: number; readonly kerb: number; readonly shaft: Profile }>> = {
  lampPost: { low: 3.2, kerb: 0.13, shaft: [[0.075, 0.95], [0.06, 7.7]] },
  campusLamp: { low: 3.155, kerb: 0, shaft: [[0.075, 1.14], [0.062, 3.95], [0.085, 3.98], [0.085, 4.42], [0.045, 4.5], [0.03, 4.62], [0, 4.66]] },
};

/** Radius of a post at a height above its foot. */
export function shaftRadius(kind: PostKind, y: number): number {
  const { shaft } = POSTS[kind];
  for (let i = 1; i < shaft.length; i++) {
    const [r0, y0] = shaft[i - 1]!;
    const [r1, y1] = shaft[i]!;
    if (y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
}

export type BannerZone = 'main_gate' | 'anam_ro' | 'goryeodae_ro' | 'central_plaza';
/** 0 고려대학교 · 1905, 1 자유 · 정의 · 진리, 2 민족고대 · 안암캠퍼스, 3 고연전 필승 · 입실렌티. Even ones are crimson, odd ones ivory. */
export type DesignIndex = 0 | 1 | 2 | 3;

export interface BannerSite {
  readonly id: string;
  readonly zone: BannerZone;
  readonly label: string;
  readonly post: PostKind;
  /** Middle of the post. */
  readonly x: number;
  readonly z: number;
  /** Radians about y. The arm points towards (cos turn, -sin turn), the front of the cloth looks towards (sin turn, cos turn). */
  readonly turn: number;
  readonly design: DesignIndex;
}

type Row = readonly [id: string, label: string, x: number, z: number, turn: number, design: DesignIndex];
const rows = (zone: BannerZone, post: PostKind, list: readonly Row[]): readonly BannerSite[] =>
  list.map(([id, label, x, z, turn, design]) => ({ id, zone, label, post, x, z, turn, design }));

export const BANNER_SITES: readonly BannerSite[] = [
  ...rows('main_gate', 'lampPost', [
    ['gate_minju', '안암로 캠퍼스 쪽, 민주광장 아래', -32.991, 80.828, 2.4595, 0],
    ['gate_west', '정문 서쪽 캠퍼스 담장 앞', -12.892, 55.972, 2.4627, 1],
    ['gate_left', '정문 앞 서쪽', 7.219, 30.932, 2.4517, 2],
    ['gate_right', '정문 앞 동쪽', 27.412, 6.225, 2.4602, 3],
    ['gate_east', '정문 동쪽 캠퍼스 담장 앞', 67.906, -43.412, 2.4546, 0],
  ]),
  ...rows('anam_ro', 'lampPost', [
    ['anam_ro_1', '안암로 캠퍼스 쪽, 제기로 위', -93.419, 155.443, 2.461, 1],
    ['anam_ro_2', '안암로 상가 쪽, 제기로 아래', -112.278, 214.478, -0.5895, 2],
    ['anam_ro_3', '안암로 캠퍼스 쪽, 고려대로 교차로 아래', -175.069, 268.528, 2.5371, 3],
    ['anam_ro_4', '안암로 상가 쪽 중간', -202.416, 346.85, -0.6033, 0],
    ['anam_ro_5', '안암로 참살이길 방향', -248.083, 373.698, 2.5408, 1],
  ]),
  ...rows('goryeodae_ro', 'lampPost', [
    ['goryeodae_ro_1', '고려대로 남쪽 보도, 안암로 교차로 쪽', -229.117, 216.398, -1.5149, 2],
    ['goryeodae_ro_2', '고려대로 남쪽 보도 중간', -293.24, 219.529, -1.5335, 3],
    ['station_east', '안암역 3번 출구 동쪽', -356.227, 222.458, -1.4492, 0],
    ['station_west', '안암역 4번 출구 서쪽', -494.167, 226.888, -1.525, 1],
    ['goryeodae_ro_3', '고려대로 남쪽 보도, 안암역 서쪽', -558.06, 229.997, -1.5222, 2],
  ]),
  ...rows('central_plaza', 'campusLamp', [
    ['plaza_west_far', '중앙광장 서쪽 길 위', -138.942, -44.122, 2.4289, 3],
    ['plaza_west', '중앙광장 서쪽 길', -122.777, -63.317, 2.4464, 0],
    ['plaza_hall', '본관 앞 동쪽 길', -88.753, -112.666, 0.6012, 1],
    ['plaza_south_west', '중앙광장 남서쪽 바깥 길', -73.443, 43.59, 2.4243, 2],
    ['plaza_east', '중앙광장 동쪽 바깥 길', 79.204, -102.674, 0.3585, 3],
  ]),
];

/** Height of the foot of a post, or null where the map has no ground. */
export function footOf(world: { terrainHeight(x: number, z: number): number }, s: Pick<BannerSite, 'x' | 'z' | 'post'>): number | null {
  const y = world.terrainHeight(s.x, s.z) + POSTS[s.post].kerb;
  return Number.isFinite(s.x + s.z + y) ? y : null;
}
/** A point of a banner's frame on the map. */
export function pointOf(s: Pick<BannerSite, 'x' | 'z' | 'turn'>, u: number, n: number): readonly [x: number, z: number] {
  const sin = Math.sin(s.turn);
  const cos = Math.cos(s.turn);
  return [s.x + u * cos + n * sin, s.z - u * sin + n * cos];
}
