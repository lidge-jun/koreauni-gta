/**
 * Fixed, deployment-data-measured spans for the independent `anam_alley_string_lights` module.
 * The anchors were generated from the checked-out deployment world.json and nav.bin, with a 0.08 m
 * bracket setback from the two named building walls. The eight sections deliberately follow the
 * food alleys and cafe lanes named in the brief, with four parallel spans in each section.
 */
import type { WorldQuery } from '../../contracts/world.ts';

export const MODULE_NAME = 'anam_alley_string_lights';
export const CULL_DISTANCE_M = 130;
export const MAX_DRAW_CALLS = 3;
export const MAX_TRIANGLES = 18_000;
export const MIN_CLEARANCE_M = 4.5;
export const MAX_CLEARANCE_M = 7.2;
export const ANCHOR_GAP_M = 0.08;
export const GLOW_FROM = 0.35;
export const GLOW_FULL = 0.65;
export const BULB_DROP_M = 0.22;
export const BULB_COUNT = 5;
export const CABLE_RADIUS_M = 0.012;
export const CABLE_PIECES = 14;
export const WARM_AMBER = 0xffb86b;
export const SOCKET_BRASS = 0xa66b2d;
export const CABLE_DARK = 0x1a1919;
export const BRACKET_STEEL = 0x585b5e;
export const SWAY = { amplitude: 0.028, turns: 1.7, gust: 0.25, loopS: 36 } as const;

export type P2 = readonly [x: number, z: number];
export type AlleySection =
  | 'chamsari_north'
  | 'chamsari_central'
  | 'chamsari_south'
  | 'beophu_eat'
  | 'beophu_room'
  | 'godae_jeigiro5'
  | 'anam_station_eat'
  | 'gaeunsa_cafe';
export type Rhythm = 0 | 1;

export interface SpanSite {
  readonly id: string;
  readonly section: AlleySection;
  readonly label: string;
  readonly street: string;
  /** Wall-bracket anchor points on the ground plane, 0.08 m in front of each named wall. */
  readonly a: P2;
  readonly b: P2;
  /** The deployment-data building at each bracket. */
  readonly houses: readonly [string, string];
  /** Wall normals as (sin yaw, cos yaw), pointing from each wall into the alley. */
  readonly yaws: readonly [number, number];
  /** End cable height above the highest drawn ground sampled below this span. */
  readonly up: number;
  /** Parabolic cable dip at the middle, metres. */
  readonly sag: number;
  readonly rhythm: Rhythm;
}

export const ALLEY_SECTIONS: readonly { readonly id: AlleySection; readonly label: string; readonly street: string; readonly spans: number }[] = [
  { id: 'chamsari_north', label: '참살이길 북쪽 먹자골목', street: '고려대로24길', spans: 4 },
  { id: 'chamsari_central', label: '참살이길 중앙 먹자골목', street: '고려대로24길', spans: 4 },
  { id: 'chamsari_south', label: '참살이길 남쪽 먹자골목', street: '고려대로24길', spans: 4 },
  { id: 'beophu_eat', label: '법후 먹자골목', street: '북악산로29길', spans: 4 },
  { id: 'beophu_room', label: '법후 원룸촌 골목', street: '북악산로31길', spans: 4 },
  { id: 'godae_jeigiro5', label: '고대앞 상가 제기로5길', street: '제기로5길', spans: 4 },
  { id: 'anam_station_eat', label: '안암역 먹자골목', street: '고려대로26길', spans: 4 },
  { id: 'gaeunsa_cafe', label: '개운사길 카페 골목', street: '개운사길', spans: 4 },
];

export const SPAN_SITES: readonly SpanSite[] = [
  { id: 'chamsari_north_1', section: 'chamsari_north', label: '참살이길 북쪽 먹자골목', street: '고려대로24길', a: [-425.894294, 272.639561], b: [-408.622744, 272.057672], houses: ['vw15650-22705', '5bfd034f-9a1c-483d-8f94-d07344876ed7'], yaws: [1.604474, -1.537118], up: 5.95, sag: 0.52, rhythm: 0 },
  { id: 'chamsari_north_2', section: 'chamsari_north', label: '참살이길 북쪽 먹자골목', street: '고려대로24길', a: [-426.037012, 270.643235], b: [-412.934071, 270.201788], houses: ['vw15650-22705', '5bfd034f-9a1c-483d-8f94-d07344876ed7'], yaws: [1.604474, -1.537118], up: 5.95, sag: 0.459, rhythm: 0 },
  { id: 'chamsari_north_3', section: 'chamsari_north', label: '참살이길 북쪽 먹자골목', street: '고려대로24길', a: [-426.179729, 268.646908], b: [-413.062711, 268.204987], houses: ['vw15650-22705', '5bfd034f-9a1c-483d-8f94-d07344876ed7'], yaws: [1.604474, -1.537118], up: 5.95, sag: 0.459, rhythm: 0 },
  { id: 'chamsari_north_4', section: 'chamsari_north', label: '참살이길 북쪽 먹자골목', street: '고려대로24길', a: [-426.322348, 266.651957], b: [-413.191438, 266.206841], houses: ['vw15650-22705', '5bfd034f-9a1c-483d-8f94-d07344876ed7'], yaws: [1.604682, -1.536911], up: 5.95, sag: 0.46, rhythm: 0 },
  { id: 'chamsari_central_1', section: 'chamsari_central', label: '참살이길 중앙 먹자골목', street: '고려대로24길', a: [-421.320044, 385.544657], b: [-407.379956, 385.08333], houses: ['24c5a9ab-d7b9-4188-bc0e-df7e5dba9cb0', '2dd8b60c-40f8-4599-b5a0-4c5b9e98cefb'], yaws: [1.603878, -1.537715], up: 5.95, sag: 0.488, rhythm: 1 },
  { id: 'chamsari_central_2', section: 'chamsari_central', label: '참살이길 중앙 먹자골목', street: '고려대로24길', a: [-421.320044, 383.543562], b: [-407.379956, 383.082236], houses: ['24c5a9ab-d7b9-4188-bc0e-df7e5dba9cb0', '2dd8b60c-40f8-4599-b5a0-4c5b9e98cefb'], yaws: [1.603878, -1.537715], up: 5.95, sag: 0.488, rhythm: 1 },
  { id: 'chamsari_central_3', section: 'chamsari_central', label: '참살이길 중앙 먹자골목', street: '고려대로24길', a: [-421.320044, 381.542727], b: [-407.379956, 381.080735], houses: ['24c5a9ab-d7b9-4188-bc0e-df7e5dba9cb0', '2dd8b60c-40f8-4599-b5a0-4c5b9e98cefb'], yaws: [1.603925, -1.537667], up: 5.95, sag: 0.488, rhythm: 1 },
  { id: 'chamsari_central_4', section: 'chamsari_central', label: '참살이길 중앙 먹자골목', street: '고려대로24길', a: [-421.320044, 379.541629], b: [-407.379956, 379.079637], houses: ['24c5a9ab-d7b9-4188-bc0e-df7e5dba9cb0', '2dd8b60c-40f8-4599-b5a0-4c5b9e98cefb'], yaws: [1.603925, -1.537667], up: 5.95, sag: 0.488, rhythm: 1 },
  { id: 'chamsari_south_1', section: 'chamsari_south', label: '참살이길 남쪽 먹자골목', street: '고려대로24길', a: [-416.520061, 566.52648], b: [-402.079939, 565.962413], houses: ['x-og-youth', 'x-og-77'], yaws: [1.609839, -1.531754], up: 5.95, sag: 0.506, rhythm: 0 },
  { id: 'chamsari_south_2', section: 'chamsari_south', label: '참살이길 남쪽 먹자골목', street: '고려대로24길', a: [-416.520061, 564.524955], b: [-402.079939, 563.960888], houses: ['x-og-youth', 'x-og-77'], yaws: [1.609839, -1.531754], up: 5.95, sag: 0.506, rhythm: 0 },
  { id: 'chamsari_south_3', section: 'chamsari_south', label: '참살이길 남쪽 먹자골목', street: '고려대로24길', a: [-416.520061, 562.523856], b: [-402.079939, 561.958906], houses: ['x-og-youth', 'x-og-77'], yaws: [1.6099, -1.531693], up: 5.95, sag: 0.506, rhythm: 0 },
  { id: 'chamsari_south_4', section: 'chamsari_south', label: '참살이길 남쪽 먹자골목', street: '고려대로24길', a: [-416.520061, 560.522326], b: [-402.079939, 559.957376], houses: ['x-og-youth', 'x-og-77'], yaws: [1.6099, -1.531693], up: 5.95, sag: 0.506, rhythm: 0 },
  { id: 'beophu_eat_1', section: 'beophu_eat', label: '법후 먹자골목', street: '북악산로29길', a: [77.903324, -483.695337], b: [85.194235, -485.955293], houses: ['2f47444f-f6d2-48ba-becf-e72b3d030ad7', '01ab6db2-aabb-4da0-9d2b-2fe62bd306af'], yaws: [1.871374, -1.270219], up: 5.95, sag: 0.28, rhythm: 1 },
  { id: 'beophu_eat_2', section: 'beophu_eat', label: '법후 먹자골목', street: '북악산로29길', a: [77.604357, -484.651529], b: [84.915051, -486.914092], houses: ['2f47444f-f6d2-48ba-becf-e72b3d030ad7', '01ab6db2-aabb-4da0-9d2b-2fe62bd306af'], yaws: [1.870934, -1.270659], up: 5.95, sag: 0.28, rhythm: 1 },
  { id: 'beophu_eat_3', section: 'beophu_eat', label: '법후 먹자골목', street: '북악산로29길', a: [77.305937, -485.605968], b: [84.635443, -487.874353], houses: ['2f47444f-f6d2-48ba-becf-e72b3d030ad7', '01ab6db2-aabb-4da0-9d2b-2fe62bd306af'], yaws: [1.870934, -1.270659], up: 5.95, sag: 0.28, rhythm: 1 },
  { id: 'beophu_eat_4', section: 'beophu_eat', label: '법후 먹자골목', street: '북악산로29길', a: [77.007517, -486.560407], b: [84.355835, -488.834614], houses: ['2f47444f-f6d2-48ba-becf-e72b3d030ad7', '01ab6db2-aabb-4da0-9d2b-2fe62bd306af'], yaws: [1.870934, -1.270659], up: 5.95, sag: 0.28, rhythm: 1 },
  { id: 'beophu_room_1', section: 'beophu_room', label: '법후 원룸촌 골목', street: '북악산로31길', a: [118.986641, -519.90761], b: [108.820492, -516.90724], houses: ['vw21258-14761', 'f3948189-40a5-469c-a90c-57125788ca12'], yaws: [-1.28381, 1.857782], up: 5.95, sag: 0.371, rhythm: 0 },
  { id: 'beophu_room_2', section: 'beophu_room', label: '법후 원룸촌 골목', street: '북악산로31길', a: [119.66655, -518.022988], b: [109.367991, -514.983539], houses: ['vw21258-14761', 'f3948189-40a5-469c-a90c-57125788ca12'], yaws: [-1.28381, 1.857782], up: 5.95, sag: 0.376, rhythm: 0 },
  { id: 'beophu_room_3', section: 'beophu_room', label: '법후 원룸촌 골목', street: '북악산로31길', a: [120.233772, -514.008822], b: [110.460668, -511.144292], houses: ['05a64405-5900-418d-8656-e0b21f794f6e', 'f3948189-40a5-469c-a90c-57125788ca12'], yaws: [-1.285679, 1.855914], up: 5.95, sag: 0.356, rhythm: 0 },
  { id: 'beophu_room_4', section: 'beophu_room', label: '법후 원룸촌 골목', street: '북악산로31길', a: [120.806935, -512.092678], b: [111.008158, -509.220623], houses: ['05a64405-5900-418d-8656-e0b21f794f6e', 'f3948189-40a5-469c-a90c-57125788ca12'], yaws: [-1.285679, 1.855914], up: 5.95, sag: 0.357, rhythm: 0 },
  { id: 'godae_jeigiro5_1', section: 'godae_jeigiro5', label: '고대앞 상가 제기로5길', street: '제기로5길', a: [121.182415, 5.339621], b: [113.68448, 0.684446], houses: ['vw21231-20079', '5fbfd3e6-400b-4bb1-a521-52a7d3e7be47'], yaws: [-2.126414, 1.015179], up: 5.95, sag: 0.309, rhythm: 1 },
  { id: 'godae_jeigiro5_2', section: 'godae_jeigiro5', label: '고대앞 상가 제기로5길', street: '제기로5길', a: [120.206625, 7.08791], b: [112.544007, 2.330489], houses: ['vw21231-20079', '5fbfd3e6-400b-4bb1-a521-52a7d3e7be47'], yaws: [-2.126414, 1.015179], up: 5.95, sag: 0.316, rhythm: 1 },
  { id: 'godae_jeigiro5_3', section: 'godae_jeigiro5', label: '고대앞 상가 제기로5길', street: '제기로5길', a: [119.230836, 8.836199], b: [111.403534, 3.976532], houses: ['vw21231-20079', '5fbfd3e6-400b-4bb1-a521-52a7d3e7be47'], yaws: [-2.126414, 1.015179], up: 5.95, sag: 0.322, rhythm: 1 },
  { id: 'godae_jeigiro5_4', section: 'godae_jeigiro5', label: '고대앞 상가 제기로5길', street: '제기로5길', a: [118.256993, 10.580994], b: [110.260456, 5.626329], houses: ['vw21231-20079', '5fbfd3e6-400b-4bb1-a521-52a7d3e7be47'], yaws: [-2.125504, 1.016089], up: 5.95, sag: 0.329, rhythm: 1 },
  { id: 'anam_station_eat_1', section: 'anam_station_eat', label: '안암역 먹자골목', street: '고려대로26길', a: [-363.990635, 293.570355], b: [-378.116859, 294.092582], houses: ['vw16399-22955', '7d151f6b-2e59-4d15-8d6b-2de2cc4fc85c'], yaws: [-1.533845, 1.607748], up: 5.95, sag: 0.495, rhythm: 0 },
  { id: 'anam_station_eat_2', section: 'anam_station_eat', label: '안암역 먹자골목', street: '고려대로26길', a: [-363.961294, 294.569954], b: [-378.032498, 295.090146], houses: ['vw16399-22955', '7d151f6b-2e59-4d15-8d6b-2de2cc4fc85c'], yaws: [-1.533845, 1.607748], up: 5.95, sag: 0.493, rhythm: 0 },
  { id: 'anam_station_eat_3', section: 'anam_station_eat', label: '안암역 먹자골목', street: '고려대로26길', a: [-363.931953, 295.569552], b: [-377.948138, 296.08771], houses: ['vw16399-22955', '7d151f6b-2e59-4d15-8d6b-2de2cc4fc85c'], yaws: [-1.533845, 1.607748], up: 5.95, sag: 0.491, rhythm: 0 },
  { id: 'anam_station_eat_4', section: 'anam_station_eat', label: '안암역 먹자골목', street: '고려대로26길', a: [-363.902612, 296.56915], b: [-377.863777, 297.085275], houses: ['vw16399-22955', '7d151f6b-2e59-4d15-8d6b-2de2cc4fc85c'], yaws: [-1.533845, 1.607748], up: 5.95, sag: 0.489, rhythm: 0 },
  { id: 'gaeunsa_cafe_1', section: 'gaeunsa_cafe', label: '개운사길 카페 골목', street: '개운사길', a: [-422.974416, 22.012378], b: [-436.421813, 22.459747], houses: ['1fde2f1c-1a3e-4a8c-8c70-39d1ca99d840', '1473200073'], yaws: [-1.53754, 1.604052], up: 5.95, sag: 0.471, rhythm: 1 },
  { id: 'gaeunsa_cafe_2', section: 'gaeunsa_cafe', label: '개운사길 카페 골목', street: '개운사길', a: [-422.921209, 24.011714], b: [-436.380011, 24.459463], houses: ['1fde2f1c-1a3e-4a8c-8c70-39d1ca99d840', '1473200073'], yaws: [-1.53754, 1.604052], up: 5.95, sag: 0.471, rhythm: 1 },
  { id: 'gaeunsa_cafe_3', section: 'gaeunsa_cafe', label: '개운사길 카페 골목', street: '개운사길', a: [-422.870232, 25.926935], b: [-436.337259, 26.505273], houses: ['1fde2f1c-1a3e-4a8c-8c70-39d1ca99d840', '1473200073'], yaws: [-1.527878, 1.613715], up: 5.95, sag: 0.472, rhythm: 1 },
  { id: 'gaeunsa_cafe_4', section: 'gaeunsa_cafe', label: '개운사길 카페 골목', street: '개운사길', a: [-422.81702, 27.926493], b: [-436.29545, 28.505321], houses: ['1fde2f1c-1a3e-4a8c-8c70-39d1ca99d840', '1473200073'], yaws: [-1.527878, 1.613715], up: 5.95, sag: 0.472, rhythm: 1 },
];

export interface BulbPoint { readonly u: number; readonly x: number; readonly y: number; readonly z: number; readonly phase: number }
export interface PlacedSpan { readonly site: SpanSite; readonly length: number; readonly y: number; readonly dir: P2; readonly phase: number; readonly bulbs: readonly BulbPoint[] }

export const dip = (u: number): number => 4 * u * (1 - u);
export const swayWeight = (u: number): number => u <= 0 || u >= 1 ? 0 : dip(u);

export function groundY(world: WorldQuery, x: number, z: number): number {
  const y = world.ground(x, z)?.y ?? world.terrainHeight(x, z);
  return Number.isFinite(y) ? y : Number.NaN;
}

export function glowOf(night: number | undefined): number {
  if (night === undefined || !Number.isFinite(night)) return 0;
  const t = Math.max(0, Math.min(1, (night - GLOW_FROM) / (GLOW_FULL - GLOW_FROM)));
  return t * t * (3 - 2 * t);
}

export function bulbUs(): readonly number[] {
  const out: number[] = [];
  for (let i = 0; i < BULB_COUNT; i++) out.push(0.14 + i * 0.18);
  return out;
}

export function placeSpan(world: WorldQuery, site: SpanSite): PlacedSpan | null {
  const [[ax, az], [bx, bz]] = [site.a, site.b];
  const length = Math.hypot(bx - ax, bz - az);
  if (![ax, az, bx, bz, site.up, site.sag].every(Number.isFinite) || length < 2) return null;
  const steps = Math.max(1, Math.ceil(length / 0.25));
  let top = -Infinity;
  for (let i = 0; i <= steps; i++) {
    const y = groundY(world, ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps);
    if (Number.isNaN(y)) return null;
    top = Math.max(top, y);
  }
  const y = top + site.up;
  const dir: P2 = [(bx - ax) / length, (bz - az) / length];
  const phase = (((ax * 1.37 + az * 0.71) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const us = bulbUs();
  const bulbs: BulbPoint[] = [];
  for (const u of us) bulbs.push({ u, x: ax + (bx - ax) * u, y: y - site.sag * dip(u), z: az + (bz - az) * u, phase });
  return { site, length, y, dir, phase, bulbs };
}

export function placeSpans(world: WorldQuery, spans: readonly SpanSite[] = SPAN_SITES): PlacedSpan[] {
  const out: PlacedSpan[] = [];
  for (const span of spans) {
    const placed = placeSpan(world, span);
    if (placed) out.push(placed);
  }
  return out;
}
