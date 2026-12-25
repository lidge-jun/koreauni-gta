/**
 * What `science_beophu_craft` places, and the rules every placement keeps.
 *   1. Science campus: guide totems, rooftop photovoltaics, facade fins and sunshades, glass panels on the plaza kerbs
 *   2. Lanes behind the law school (법후): shop boards, projecting signs, outdoor units and entrance awnings on house walls
 */
import {
  AC_ROWS,
  AWNING_ROWS,
  BALUSTRADE_RUNS,
  BLADE_ROWS,
  FASCIA_ROWS,
  LOUVER_WALLS,
  SHADE_WALLS,
  SOLAR_ROOFS,
  TOTEM_ROWS,
} from './placements.ts';
import type { WallRow } from './placements.ts';

export const MODULE_NAME = 'science_beophu_craft';
/** Horizontal distance beyond which an instance is left out, metres. */
export const CULL_DISTANCE_M = 140;
/** Hard ceiling of InstancedMesh draw calls. */
export const MAX_DRAW_CALLS = 10;
/** Metres. Distance to the edge of every way with drive = true, free width for people, and height below things over a lane. */
export const MIN_ROAD_CLEARANCE_M = 1.5;
export const MIN_PASSAGE_M = 1.8;
export const MIN_HEAD_CLEARANCE_M = 2.6;
/** Furthest reach from the wall of a house, metres. */
export const MAX_PROTRUSION_M = 0.65;

export type CraftKind = 'totem' | 'solar' | 'louver' | 'shade' | 'balustrade' | 'fascia' | 'blade' | 'ac_unit' | 'awning';
export type CraftDistrict = 'science' | 'beophu';

/** Names on the totems, in the order of the atlas cells. */
export const TOTEM_NAMES = [
  { ko: '공과대학', en: 'College of Engineering' },
  { ko: '정보대학', en: 'College of Informatics' },
  { ko: '이과대학', en: 'College of Science' },
  { ko: '하나스퀘어', en: 'Hana Square' },
  { ko: '과학도서관', en: 'Science Library' },
  { ko: '애기능 동산', en: 'Aegineung Hill' },
  { ko: '창의관', en: 'Changui Hall' },
  { ko: '신공학관', en: 'New Engineering Hall' },
] as const;

/** Shops of the lanes, in the order of the atlas cells. `tall` holds the lines of the narrow projecting sign. */
export interface ShopSign {
  readonly text: string;
  readonly tall: readonly string[];
  readonly back: string;
  readonly ink: string;
  readonly accent: string;
}
export const SHOP_SIGNS: readonly ShopSign[] = [
  { text: '법후 24시 스터디카페', tall: ['24시', '스터디', '카페'], back: '#123a5e', ink: '#ffffff', accent: '#ffd23c' },
  { text: '복사·제본 30원', tall: ['복사', '제본', '30원'], back: '#ffd92e', ink: '#17181a', accent: '#c81e28' },
  { text: '고시식당 백반', tall: ['고시', '식당', '백반'], back: '#b3202a', ink: '#ffffff', accent: '#ffe27a' },
  { text: '안암 원룸·오피스텔', tall: ['안암', '원룸', '오피스텔'], back: '#f4f2ea', ink: '#1c4f8c', accent: '#d9472b' },
  { text: '코인빨래방', tall: ['코인', '빨래방'], back: '#0f8fc4', ink: '#ffffff', accent: '#bff0ff' },
  { text: '독서실', tall: ['독', '서', '실'], back: '#1f5b3a', ink: '#ffffff', accent: '#f4e39a' },
  { text: '김밥·라면', tall: ['김밥', '라면'], back: '#f26a1b', ink: '#ffffff', accent: '#fff0b8' },
  { text: '카페 법후', tall: ['카페', '법후'], back: '#3b2a20', ink: '#f6e8cf', accent: '#d9a45b' },
];

/** Fabric of the awnings: wine, bottle green, navy, sand. */
export const AWNING_TINTS: readonly number[] = [0x8f2a34, 0x2c5a45, 0x2b4468, 0xc9a877];
const AC_TINTS: readonly number[] = [0xffffff, 0xf1eee4, 0xe2e4e2];

/** Half width, height and reach towards the front of each kind at scale 1, metres. */
export const EXTENTS: Readonly<Record<CraftKind, { readonly halfW: number; readonly height: number; readonly back: number; readonly front: number }>> = {
  totem: { halfW: 0.46, height: 2.66, back: 0.22, front: 0.22 },
  solar: { halfW: 2.1, height: 1.15, back: 1.05, front: 1.05 },
  louver: { halfW: 0.035, height: 1, back: 0, front: 0.365 },
  shade: { halfW: 0.5, height: 0.2, back: 0, front: 0.53 },
  balustrade: { halfW: 0.75, height: 0.66, back: 0.03, front: 0.03 },
  fascia: { halfW: 1.5, height: 0.625, back: 0, front: 0.17 },
  blade: { halfW: 0.08, height: 1.04, back: 0, front: 0.61 },
  ac_unit: { halfW: 0.46, height: 0.74, back: 0, front: 0.44 },
  awning: { halfW: 0.85, height: 0.42, back: 0, front: 0.64 },
};

export interface CraftSite {
  readonly id: string;
  readonly kind: CraftKind;
  readonly district: CraftDistrict;
  /** Building in world.json it is fixed to, or the opening whose kerb carries it. Totems have none. */
  readonly host: string | null;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  /** Height of its lower edge above sea level. Without it the ground (totem) or the roof of the host (solar) decides. */
  readonly y?: number;
  readonly scaleX: number;
  readonly scaleY: number;
  /** Atlas cell of its lettering. */
  readonly cell: number;
  readonly tint: number;
}

const WHITE = 0xffffff;
const number = (i: number): string => String(i + 1).padStart(3, '0');
/** A point `u` metres to the right along a wall, as seen from outside. */
const along = (x: number, z: number, yaw: number, u: number): readonly [number, number] => [x + Math.cos(yaw) * u, z - Math.sin(yaw) * u];

function wallSites(kind: 'fascia' | 'blade' | 'ac_unit' | 'awning', rows: readonly WallRow[]): CraftSite[] {
  const lettered = kind === 'fascia' || kind === 'blade';
  return rows.map(([host, x, y, z, yaw, pick], i) => ({
    id: `${kind}_${number(i)}`,
    kind,
    district: 'beophu',
    host,
    x,
    y,
    z,
    yaw,
    scaleX: 1,
    scaleY: 1,
    cell: lettered ? pick : 0,
    tint: kind === 'awning' ? AWNING_TINTS[pick % AWNING_TINTS.length]! : kind === 'ac_unit' ? AC_TINTS[pick % AC_TINTS.length]! : WHITE,
  }));
}

function science(kind: CraftKind, i: number, host: string | null, x: number, z: number, yaw: number, more: Partial<CraftSite> = {}): CraftSite {
  return { id: `${kind}_${number(i)}`, kind, district: 'science', host, x, z, yaw, scaleX: 1, scaleY: 1, cell: 0, tint: WHITE, ...more };
}

/**
 * Totems that stand elsewhere than in TOTEM_ROWS, by id.
 * totem_003 (이과대학) stood 3 m in front of the entrance steps of 아산이학관 (26628702), within their width. It moved 3.86 m along
 * the facade, past the steps and the name stone beside them, and keeps its distance to the wall and to the road.
 * totem_002 (정보대학), totem_009 (창의관) and totem_010 (신공학관) stood in the ground that beforeDoor() keeps free in front of
 * the entrances of 394374373, 26628706 and 448707045. They moved 4.77 m, 4.14 m and 4.24 m along their facades, half a metre past
 * the edge of that ground. All three went to the right as seen from outside. On the left are the slope beside 우정정보관, the
 * footway of 창의관 and the bicycle racks of campus_terraces at 신공학관.
 */
const TOTEM_MOVES: Readonly<Record<string, readonly [x: number, z: number]>> = {
  totem_002: [-480.477, 328.924],
  totem_003: [-757.455, 354.372],
  totem_009: [-703.265, 551.782],
  totem_010: [-670.426, 620.103],
};

export const TOTEM_SITES: readonly CraftSite[] = TOTEM_ROWS.map(([cell, x, z, yaw], i) => {
  const site = science('totem', i, null, x, z, yaw, { cell });
  const to = TOTEM_MOVES[site.id];
  return to ? { ...site, x: to[0], z: to[1] } : site;
});

export const SOLAR_SITES: readonly CraftSite[] = SOLAR_ROOFS.flatMap((r) => r.at.map(([x, z]) => ({ r, x, z }))).map(({ r, x, z }, i) =>
  science('solar', i, r.building, x, z, r.yaw),
);

export const LOUVER_SITES: readonly CraftSite[] = LOUVER_WALLS.flatMap((w) => w.us.map((u) => ({ w, at: along(w.x, w.z, w.yaw, u) }))).map(({ w, at }, i) =>
  science('louver', i, w.building, at[0], at[1], w.yaw, { y: w.low, scaleY: w.high - w.low, tint: w.tint }),
);

export const SHADE_SITES: readonly CraftSite[] = SHADE_WALLS.flatMap((w) =>
  w.ys.flatMap((y) => w.us.map((u) => ({ w, y, at: along(w.x, w.z, w.yaw, u) }))),
).map(({ w, y, at }, i) => science('shade', i, w.building, at[0], at[1], w.yaw, { y: y - EXTENTS.shade.height / 2, scaleX: w.width, tint: w.tint }));

/** Length and height of a glass panel as it is modelled, metres. */
export const PANEL = { length: 1.5, height: 0.62 } as const;
export const BALUSTRADE_SITES: readonly CraftSite[] = BALUSTRADE_RUNS.flatMap((r) => r.panels.map((p) => ({ r, p }))).map(({ r, p: [x, y, z, yaw, length] }, i) =>
  science('balustrade', i, r.hole, x, z, yaw, { y, scaleX: length / PANEL.length, scaleY: r.height / PANEL.height }),
);

export const FASCIA_SITES: readonly CraftSite[] = wallSites('fascia', FASCIA_ROWS);
export const BLADE_SITES: readonly CraftSite[] = wallSites('blade', BLADE_ROWS);
export const AC_SITES: readonly CraftSite[] = wallSites('ac_unit', AC_ROWS);
export const AWNING_SITES: readonly CraftSite[] = wallSites('awning', AWNING_ROWS);

export const SCIENCE_SITES: readonly CraftSite[] = [...TOTEM_SITES, ...SOLAR_SITES, ...LOUVER_SITES, ...SHADE_SITES, ...BALUSTRADE_SITES];
export const BEOPHU_SITES: readonly CraftSite[] = [...FASCIA_SITES, ...BLADE_SITES, ...AC_SITES, ...AWNING_SITES];
/** Every placement of the module in one flat list. */
export const CRAFT_SITES: readonly CraftSite[] = [...SCIENCE_SITES, ...BEOPHU_SITES];
