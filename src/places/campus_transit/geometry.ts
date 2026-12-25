/**
 * Shapes of the buses in metres. The front looks to -z, the origin lies on the ground in the middle of the body.
 * Body, trim and destination boards are one geometry with one atlas, so a whole bus is a single draw call.
 */
import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, PlaneGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { TransitLineId } from './routes.ts';

export interface BusShape {
  readonly length: number; readonly width: number; readonly height: number;
  /** Position of the axles along the body, metres ahead of the middle. */ readonly frontAxle: number; readonly rearAxle: number;
  readonly wheelRadius: number;
  /** Doors on the right side as [from, to], metres behind the front. */ readonly doors: readonly (readonly [number, number])[];
}
const CITY_BUS: BusShape = { length: 11, width: 2.5, height: 3.2, frontAxle: 2.9, rearAxle: -2.7, wheelRadius: 0.48, doors: [[0.55, 1.8], [5.1, 6.5]] };
const SHUTTLE: BusShape = { length: 8.6, width: 2.35, height: 3, frontAxle: 2.35, rearAxle: -2.05, wheelRadius: 0.44, doors: [[0.4, 1.35]] };
export const SHAPES: Readonly<Record<TransitLineId, BusShape>> = { ku_shuttle: SHUTTLE, seoul_273: CITY_BUS, seoul_144: CITY_BUS };
export const LIVERY_ROW: Readonly<Record<TransitLineId, number>> = { ku_shuttle: 0, seoul_273: 1, seoul_144: 2 };

/** Lower edge of the bodywork above the road. */
export const SKIRT_Y = 0.3;
export const ATLAS_SIZE = 2048;
/** Height of the strip each livery takes in the atlas. */
export const LIVERY_HEIGHT = 680;

/** Atlas pixels, y down. */
export interface Rect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export const PANELS = {
  right: { x: 4, y: 4, w: 1236, h: 328 }, left: { x: 4, y: 340, w: 1236, h: 328 },
  front: { x: 1248, y: 4, w: 290, h: 328 }, rear: { x: 1546, y: 4, w: 290, h: 328 }, roof: { x: 1844, y: 4, w: 200, h: 328 },
  led: { x: 1248, y: 340, w: 792, h: 120 },
} as const satisfies Record<string, Rect>;
export const SWATCHES = ['black', 'trim', 'paint', 'mirror', 'cooler', 'under'] as const;
export type Swatch = (typeof SWATCHES)[number];
export const swatchRect = (s: Swatch): Rect => ({ x: 1248 + SWATCHES.indexOf(s) * 100, y: 480, w: 92, h: 92 });

const uvAt = (row: number, r: Rect, u: number, v: number): readonly [number, number] =>
  [(r.x + r.w * u) / ATLAS_SIZE, 1 - (row * LIVERY_HEIGHT + r.y + r.h * (1 - v)) / ATLAS_SIZE];

class Mould {
  readonly p: number[] = []; readonly n: number[] = []; readonly t: number[] = []; readonly index: number[] = [];
  readonly row: number;
  constructor(row: number) { this.row = row; }
  add(x: number, y: number, z: number, nx: number, ny: number, nz: number, uv: readonly [number, number]): number {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.p.push(x, y, z); this.n.push(nx / l, ny / l, nz / l); this.t.push(uv[0], uv[1]);
    return this.p.length / 3 - 1;
  }
  /** Upright picture facing (nx, nz). u runs to the right for whoever looks at it. */
  panel(x: number, y: number, z: number, nx: number, nz: number, w: number, h: number, r: Rect): void {
    const [tx, tz] = [nz, -nx], c = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
    const i = c.map(([a, b]) => this.add(x + (tx * a * w) / 2, y + (b * h) / 2, z + (tz * a * w) / 2, nx, 0, nz, uvAt(this.row, r, (a + 1) / 2, (b + 1) / 2)));
    this.index.push(i[0]!, i[1]!, i[2]!, i[0]!, i[2]!, i[3]!);
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, s: Swatch): void {
    const g = new BoxGeometry(w, h, d), p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = uvAt(this.row, swatchRect(s), 0.5, 0.5), base = this.p.length / 3;
    for (let i = 0; i < p.count; i++) this.add(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z, n.getX(i), n.getY(i), n.getZ(i), uv);
    for (const i of g.index!.array) this.index.push(base + i);
    g.dispose();
  }
  finish(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new Float32BufferAttribute(this.t, 2));
    g.setIndex(this.index); g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

const CORNER = 0.3;
const TURNS = [-45, -22.5, 0].map((d) => (d * Math.PI) / 180);

/** Shell with rounded corners, a leaning windscreen and a crowned roof, plus mirrors, bumpers, cooler and destination boards. */
export function buildBusBody(line: TransitLineId): BufferGeometry {
  const shape = SHAPES[line], m = new Mould(LIVERY_ROW[line]), { length: L, width: W, height: H } = shape;
  // height, inset of the outline, lean of the windscreen, upward part of the normal
  const rings = [[SKIRT_Y, 0.05, 0, -0.2], [0.48, 0, 0, 0], [1.1, 0, 0, 0], [H - 0.62, 0.03, 0.2, 0.05], [H - 0.2, 0.06, 0.28, 0.25], [H - 0.06, 0.15, 0.36, 0.9], [H, 0.34, 0.5, 2]] as const;
  const faces = [[1, 0, 'right'], [0, -1, 'front'], [-1, 0, 'left'], [0, 1, 'rear']] as const, rim: [number, number][] = [];
  for (const [nx, nz, panel] of faces) {
    const tx = nz, tz = -nx, A = nx ? L / 2 : W / 2, D = nx ? W / 2 : L / 2, columns = [...TURNS.map((a) => [-1, a] as const), ...TURNS.map((a) => [1, -a] as const).reverse()], base = m.p.length / 3;
    rings.forEach(([y, inset, lean, up], r) => {
      for (const [side, a] of columns) {
        const along = side * (A - CORNER) + Math.sin(a) * CORNER - side * inset, out = D - CORNER + Math.cos(a) * CORNER - inset;
        const x = tx * along + nx * out, z0 = tz * along + nz * out, z = z0 + lean * Math.max(0, Math.min(1, -z0 - (L / 2 - 1)));
        const u = ((nx ? tz * z : tx * x) + A) / (2 * A);
        m.add(x, y, z, nx * Math.cos(a) + tx * Math.sin(a), up, nz * Math.cos(a) + tz * Math.sin(a), uvAt(m.row, PANELS[panel], u, (y - SKIRT_Y) / (H - SKIRT_Y)));
        if (r === rings.length - 1) rim.push([x, z]);
      }
    });
    const n = columns.length;
    for (let r = 0; r + 1 < rings.length; r++) for (let c = 0; c + 1 < n; c++) {
      const i = base + r * n + c;
      m.index.push(i, i + 1, i + n + 1, i, i + n + 1, i + n);
    }
  }
  const roofUv = (x: number, z: number): readonly [number, number] => uvAt(m.row, PANELS.roof, x / W + 0.5, 0.5 - z / L);
  const top = m.add(0, H + 0.02, 0, 0, 1, 0, roofUv(0, 0)), edge = rim.map(([x, z]) => m.add(x, H, z, 0, 1, 0, roofUv(x, z)));
  edge.forEach((a, i) => { m.index.push(top, a, edge[(i + 1) % edge.length]!); });

  m.box(0, 0.36, 0, W - 0.5, 0.16, L - 0.7, 'under');
  m.box(0, 0.46, -L / 2 - 0.02, W - 0.46, 0.2, 0.12, 'trim');
  m.box(0, 0.46, L / 2 + 0.02, W - 0.46, 0.2, 0.12, 'trim');
  m.box(0, H + 0.11, L * 0.16, W * 0.66, 0.24, L * 0.26, 'cooler');
  m.box(0, H + 0.07, -L * 0.2, W * 0.4, 0.14, 0.9, 'cooler');
  for (const side of [-1, 1]) {
    m.box(side * (W / 2 + 0.05), H - 0.62, -L / 2 + 0.06, 0.3, 0.05, 0.05, 'trim');
    m.box(side * (W / 2 + 0.2), H - 0.92, -L / 2 + 0.02, 0.2, 0.52, 0.1, 'trim');
    m.box(side * (W / 2 + 0.2), H - 0.92, -L / 2 + 0.075, 0.16, 0.46, 0.012, 'mirror');
    m.box(side * 0.42, 1.2, -L / 2 - 0.005, 0.62, 0.025, 0.03, 'black');
  }
  // Destination boards: front, back, and beside the front door.
  const board = Math.min(1.9, W - 0.55), tall = 0.3;
  m.box(0, H - 0.4, -L / 2 + 0.16, board + 0.08, tall + 0.08, 0.2, 'black');
  m.panel(0, H - 0.4, -L / 2 + 0.05, 0, -1, board, tall, PANELS.led);
  m.box(0, H - 0.44, L / 2 - 0.05, 1.56, 0.32, 0.16, 'black');
  m.panel(0, H - 0.44, L / 2 + 0.04, 0, 1, 1.48, 0.24, PANELS.led);
  const beside = -L / 2 + shape.doors[0]![1] + 1.05;
  for (const side of [-1, 1]) {
    m.box(side * (W / 2 - 0.045), H - 0.46, beside, 0.12, 0.3, 1.58, 'black');
    m.panel(side * (W / 2 + 0.02), H - 0.46, beside, side, 0, 1.5, 0.24, PANELS.led);
  }
  return m.finish();
}

/** Wheel with a bright rim and eight nuts, axle along x, radius 1 so every bus can scale it. */
export function buildWheel(): BufferGeometry {
  const parts: BufferGeometry[] = [], add = (g: BufferGeometry, grey: number): void => {
    g.deleteAttribute('uv');
    g.setAttribute('color', new Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(grey), 3));
    parts.push(g);
  };
  add(new CylinderGeometry(1, 1, 0.62, 24).rotateZ(Math.PI / 2), 0.018);
  add(new CylinderGeometry(0.6, 0.6, 0.66, 20).rotateZ(Math.PI / 2), 0.34);
  add(new CylinderGeometry(0.42, 0.42, 0.67, 16).rotateZ(Math.PI / 2), 0.07);
  add(new CylinderGeometry(0.17, 0.2, 0.72, 10).rotateZ(Math.PI / 2), 0.45);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    add(new BoxGeometry(0.7, 0.08, 0.08).translate(0, Math.cos(a) * 0.32, Math.sin(a) * 0.32), 0.55);
  }
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  g.computeBoundingSphere();
  return g;
}
/** Where the wheels stand: x to the right, ahead of the middle. */
export const wheelSpots = (s: BusShape): readonly { readonly x: number; readonly ahead: number; readonly front: boolean }[] =>
  [true, false].flatMap((front) => [-1, 1].map((side) => ({ x: side * (s.width / 2 - s.wheelRadius * 0.31), ahead: front ? s.frontAxle : s.rearAxle, front })));

export type LampKind = 'head' | 'brake' | 'left' | 'right';
export interface LampSpot { readonly kind: LampKind; readonly x: number; readonly y: number; readonly z: number; readonly w: number; readonly h: number }
/** Lamps lie on the painted housings and are drawn only while they are lit. */
export function lampSpots(s: BusShape): readonly LampSpot[] {
  const front = -s.length / 2 - 0.012, back = s.length / 2 + 0.012, x = s.width / 2 - 0.5;
  return [-1, 1].flatMap((side): LampSpot[] => {
    const turn: LampKind = side < 0 ? 'left' : 'right';
    return [
      { kind: 'head', x: side * x, y: 0.86, z: front, w: 0.34, h: 0.17 }, { kind: turn, x: side * x, y: 0.7, z: front, w: 0.34, h: 0.07 },
      { kind: 'brake', x: side * x, y: 1.06, z: back, w: 0.2, h: 0.24 }, { kind: turn, x: side * x, y: 0.84, z: back, w: 0.2, h: 0.13 },
    ];
  });
}
export const buildLamp = (): BufferGeometry => new BoxGeometry(1, 1, 0.02);
/** Flat square on the ground for the soft contact shade. */
export const buildShade = (): BufferGeometry => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
