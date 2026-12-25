/**
 * Placements of the independent GameModule 'anam_night_lanterns': strings of bulbs and paper lanterns that cross the lanes behind the
 * university from wall to wall, high above everybody who walks or drives below.
 *
 * The coordinates were searched against public/data/world.json, the houses, poles and wires the city generator draws, and everything the other
 * modules hang up there, then frozen here. tests/places/anam_night_lanterns.test.ts repeats the checks.
 */
import type { WorldQuery } from '../../contracts/world.ts';

export const MODULE_NAME = 'anam_night_lanterns';

/** Strings farther than this from the camera on the ground plane are not drawn, metres. */
export const CULL_DISTANCE_M = 130;
export const MAX_DRAW_CALLS = 2;
/** The lowest part of a string stays at least this far above the ground, the pavement and the road, metres. */
export const MIN_CLEARANCE_M = 4.6;
/** The city draws raised pavements this much above the terrain. */
export const KERB_HEIGHT_M = 0.13;
/** A house must rise at least this far above the ground to carry a string. */
export const MIN_BUILDING_HEIGHT_M = 5.8;
/** Distance of the cable ends from the wall, and the most that is allowed. */
export const ANCHOR_GAP_M = 0.045;
export const MAX_ANCHOR_GAP_M = 0.05;

/** The night factor of the environment up to which the strings are dark, and from which they shine at full strength. */
export const GLOW_FROM = 0.3;
export const GLOW_FULL = 0.65;

export const AMBER = 0xffb866;
export const CREAM = 0xfff1d6;
export const CRIMSON = 0xb81d3a;

export type P2 = readonly [x: number, z: number];
export type LanternDistrict = 'chamsari' | 'beophu' | 'godae_ap';
export const DISTRICT_LABELS: Readonly<Record<LanternDistrict, string>> = {
  chamsari: '참살이길 (고려대로24길)',
  beophu: '법후 골목 (종암로5길 · 북악산로)',
  godae_ap: '고대앞 · 안암역 먹자골목 초입',
};

export interface LanternSpan {
  readonly id: string;
  readonly district: LanternDistrict;
  readonly label: string;
  /** Name of the street below, as in world.json. */ readonly street: string;
  /** Ends of the cable, just in front of the walls. */ readonly a: P2;
  readonly b: P2;
  /** World ids of the houses at a and b. */ readonly houses: readonly [string, string];
  /** The walls at a and b look towards (sin yaw, cos yaw). */ readonly yaws: readonly [number, number];
  /** Height of both ends above the highest ground below the string, metres. */ readonly up: number;
  /** How far the middle hangs below the ends, metres. */ readonly sag: number;
  /** Which of the RHYTHMS colours the lanterns. */ readonly rhythm: 0 | 1;
}

export const LANTERN_SPANS: readonly LanternSpan[] = [
  { id: 'chamsari_1', district: 'chamsari', label: '참살이길 북쪽 들머리', street: '고려대로24길', a: [-427.001, 234.85], b: [-414.802, 236.49], houses: ['vw15665-22305', '2ecc8ec9-b2d0-4275-8089-291aee583df5'], yaws: [1.5828, -1.59163], up: 5.8, sag: 0.55, rhythm: 1 },
  { id: 'chamsari_2', district: 'chamsari', label: '참살이길 북쪽 카페 앞', street: '고려대로24길', a: [-425.278, 283.257], b: [-412.621, 282.839], houses: ['06733299-344a-4536-b7fe-a977d29c5fa6', 'ae75ac9d-eb48-46fc-b75d-a96da3f89bbe'], yaws: [1.63376, -1.45894], up: 6.2, sag: 0.57, rhythm: 0 },
  { id: 'chamsari_3', district: 'chamsari', label: '참살이길 먹자 상가', street: '고려대로24길', a: [-426.155, 325.164], b: [-410.947, 321.837], houses: ['vw15698-23178', 'vw15943-23201'], yaws: [1.59352, -1.58205], up: 6, sag: 0.7, rhythm: 1 },
  { id: 'chamsari_4', district: 'chamsari', label: '참살이길 가운데', street: '고려대로24길', a: [-427.355, 370.12], b: [-408.723, 370.997], houses: ['x-ch-pcgate', '0ceacb1f-d44f-4014-8f2e-77dbbeb95683'], yaws: [1.5708, -1.57396], up: 6.3, sag: 0.7, rhythm: 0 },
  { id: 'chamsari_5', district: 'chamsari', label: '참살이길 중앙 상가', street: '고려대로24길', a: [-420.955, 407.33], b: [-405.579, 405.555], houses: ['86206ebe-7c56-4a51-a4a1-845ebfa2587b', 'dce5e7f6-8da9-43c2-bd7c-35055116e121'], yaws: [1.5708, -1.53082], up: 6.95, sag: 0.7, rhythm: 1 },
  { id: 'chamsari_6', district: 'chamsari', label: '참살이길 남쪽', street: '고려대로24길', a: [-416.399, 540.966], b: [-402.386, 541.544], houses: ['vw15746-25530', '909d9955-c726-4813-a232-d9b2ffc1809c'], yaws: [1.63279, -1.58272], up: 7.1, sag: 0.63, rhythm: 0 },
  { id: 'beophu_1', district: 'beophu', label: '종암로5길 카페 골목', street: '종암로5길', a: [94.803, -665.866], b: [105.379, -668.103], houses: ['155d1e9c-63a0-4fd8-b3a9-5e459db62a4b', '2ce6f8da-11be-4566-9507-c9b0736b841f'], yaws: [1.82792, -1.19099], up: 5.9, sag: 0.49, rhythm: 0 },
  { id: 'beophu_2', district: 'beophu', label: '법후 식당 골목', street: '북악산로29길', a: [75.536, -491.839], b: [83.033, -493.503], houses: ['19b4a941-58f1-48c2-9b61-e0767d7d82c7', '01ab6db2-aabb-4da0-9d2b-2fe62bd306af'], yaws: [1.8619, -1.28745], up: 5.95, sag: 0.35, rhythm: 1 },
  { id: 'beophu_3', district: 'beophu', label: '법후 먹자골목 입구', street: '북악산로31길', a: [124.7, -491.641], b: [118.135, -489.142], houses: ['780ac65b-9473-4c8e-9f7e-43caf66b67c1', 'a18a86d0-d67b-46da-9b98-06c28f6657e4'], yaws: [-1.37007, 2.16496], up: 5.9, sag: 0.32, rhythm: 0 },
  { id: 'beophu_4', district: 'beophu', label: '법후 먹자골목 안쪽', street: '북악산로31길', a: [117.939, -522.913], b: [107.409, -521.678], houses: ['vw21258-14761', 'e8bc8fe7-8ff2-4148-ad88-c9c2cce0c72a'], yaws: [-1.22456, 1.8584], up: 6.05, sag: 0.48, rhythm: 1 },
  { id: 'godae_ap_1', district: 'godae_ap', label: '고대앞 골목 초입', street: '고려대로26길', a: [-368.845, 234.969], b: [-376.848, 233.748], houses: ['vw16331-22366', '71e29b44-4547-47b9-836e-e6b08429473e'], yaws: [-1.5708, 1.6258], up: 5.95, sag: 0.36, rhythm: 0 },
  { id: 'godae_ap_2', district: 'godae_ap', label: '안암역 먹자골목 초입', street: '고려대로28길', a: [-332.808, 226.913], b: [-339.071, 231.589], houses: ['vw16726-22253', 'vw16550-22367'], yaws: [-1.04819, 2.15829], up: 6.6, sag: 0.35, rhythm: 1 },
];

/** hanji: a tall paper lantern with a tassel. glass: a round shade. bulb: a bare bulb in its socket. */
export type HangKind = 'hanji' | 'glass' | 'bulb';
/** From the cable to the lowest point, and the largest radius, metres. */
export const HANG_SIZE: Readonly<Record<HangKind, { readonly drop: number; readonly radius: number }>> = {
  hanji: { drop: 0.77, radius: 0.21 },
  glass: { drop: 0.42, radius: 0.155 },
  bulb: { drop: 0.16, radius: 0.04 },
};
/** Lanterns from the middle of a string outwards, repeated. */
export const RHYTHMS: readonly (readonly { readonly kind: 'hanji' | 'glass'; readonly colour: number }[])[] = [
  [{ kind: 'hanji', colour: CRIMSON }, { kind: 'glass', colour: AMBER }, { kind: 'hanji', colour: CREAM }, { kind: 'glass', colour: AMBER }, { kind: 'hanji', colour: AMBER }],
  [{ kind: 'hanji', colour: AMBER }, { kind: 'glass', colour: CREAM }, { kind: 'hanji', colour: CRIMSON }, { kind: 'glass', colour: AMBER }, { kind: 'hanji', colour: CREAM }],
];
/** Distance between two things on a cable. Every third one is a lantern, the others are bulbs. */
export const HANG_SPACING_M = 0.52;
/** Nothing hangs closer than this to a wall, metres. */
export const BARE_END_M = 0.8;

/** Everything moves in a loop of this length, so that the clock never grows large. */
export const SWAY_LOOP_S = 40;
/** Cable: two waves. Lanterns swing below it as well, per metre of drop. Amplitudes in metres, at the middle of a string. */
export const SWAY = { slow: 0.035, quick: 0.013, swing: 0.1, slowTurns: 11, quickTurns: 27, swingTurns: 19, rainGust: 0.3 } as const;
/** Nothing moves farther than this from its place, metres. */
export const MAX_SWAY_M = (SWAY.slow + SWAY.quick + SWAY.swing * HANG_SIZE.hanji.drop) * (1 + SWAY.rainGust);

export interface Hang {
  readonly kind: HangKind;
  readonly colour: number;
  /** Place on the cable, 0 at a and 1 at b. */ readonly u: number;
  /** Point of the cable that it hangs from. */ readonly x: number;
  readonly y: number;
  readonly z: number;
}
export interface PlacedSpan {
  readonly span: LanternSpan;
  readonly length: number;
  /** Height of the two ends. */ readonly y: number;
  /** From a to b on the ground plane, length 1. */ readonly dir: P2;
  /** Phase of the wind, radians. */ readonly phase: number;
  readonly hangs: readonly Hang[];
}

/** Drop of the cable below the line between its ends, as a share of the sag. */
export const dip = (u: number): number => 4 * u * (1 - u);
/** Share of the wind that a point of the cable follows. The ends are fixed. */
export const swayWeight = (u: number): number => (u <= 0 || u >= 1 ? 0 : 4 * u * (1 - u));

/** Height of the ground outdoors. */
export function groundY(world: WorldQuery, x: number, z: number): number {
  const y = world.ground(x, z)?.y ?? world.terrainHeight(x, z);
  return Number.isFinite(y) ? y : Number.NaN;
}

/** 0 up to night = GLOW_FROM, 1 from GLOW_FULL on, without a jump in between. */
export function glowOf(night: number | undefined): number {
  if (night === undefined || !Number.isFinite(night)) return 0;
  const t = Math.max(0, Math.min(1, (night - GLOW_FROM) / (GLOW_FULL - GLOW_FROM)));
  return t * t * (3 - 2 * t);
}

/** Lanterns and bulbs of a cable of this length: an odd number of lanterns with one in the middle and two bulbs between neighbours. */
export function hangsOf(length: number, rhythm: 0 | 1): { readonly kind: HangKind; readonly colour: number; readonly u: number }[] {
  const reach = Math.floor((length / 2 - BARE_END_M) / HANG_SPACING_M);
  const out: { kind: HangKind; colour: number; u: number }[] = [];
  for (let i = -reach; i <= reach; i++) {
    const u = 0.5 + (i * HANG_SPACING_M) / length;
    const lantern = RHYTHMS[rhythm][Math.abs(i / 3) % RHYTHMS[rhythm].length];
    out.push(i % 3 === 0 ? { ...lantern, u } : { kind: 'bulb', colour: AMBER, u });
  }
  return out;
}

/** Puts a string on the map, or returns null where there is no ground below or a number is broken. */
export function placeSpan(world: WorldQuery, span: LanternSpan): PlacedSpan | null {
  const [[ax, az], [bx, bz]] = [span.a, span.b];
  const length = Math.hypot(bx - ax, bz - az);
  if (![ax, az, bx, bz, span.up, span.sag].every(Number.isFinite) || length < 2) return null;
  let top = -Infinity;
  const steps = Math.ceil(length / 0.25);
  for (let i = 0; i <= steps; i++) {
    const ground = groundY(world, ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps);
    if (Number.isNaN(ground)) return null;
    top = Math.max(top, ground);
  }
  const y = top + span.up;
  const hangs = hangsOf(length, span.rhythm).map((h): Hang => ({ ...h, x: ax + (bx - ax) * h.u, y: y - span.sag * dip(h.u), z: az + (bz - az) * h.u }));
  // The place itself picks the phase, so neighbours do not swing in step.
  const phase = (((ax * 1.31 + az * 0.77) % 6.283) + 6.283) % 6.283;
  return { span, length, y, dir: [(bx - ax) / length, (bz - az) / length], phase, hangs };
}

export function placeSpans(world: WorldQuery, spans: readonly LanternSpan[] = LANTERN_SPANS): PlacedSpan[] {
  return spans.flatMap((span) => placeSpan(world, span) ?? []);
}
