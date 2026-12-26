/**
 * The pavilion, built from formulas, and the three geometries that show all six:
 *   structure  plinth, posts, beams, rafters, louvres, eaves band, benches, table and the housings of the lights (vertex colours)
 *   plaques    the faces of the name boards (atlas)
 *   glow       the lines of light below the rafters and benches, and the sheet on the ground with a soft shade by day and a warm wash after dark
 *
 * Each geometry holds every site once in its final place on the map. Its index lists the sites in DRAW_ORDER, so that one range shows those in view.
 * A pavilion is built in metres with its foot at y = 0 and its front towards +z. The foot of the plinth takes the height of the ground at every
 * point, see groundShift().
 */
import { BufferGeometry, Color, Euler, Float32BufferAttribute, Uint32BufferAttribute, Vector3 } from 'three/webgpu';
import { CELL_H, CELL_W, INSET_PX, plaqueUv } from './plaques.ts';
import { DRAW_ORDER, HALF_D_M, HALF_W_M, HEIGHT_M, MODULE_NAME, pointOf } from './sites.ts';
import type { PavilionSite } from './sites.ts';

/** The plinth reaches this far into the ground, so that no gap shows on a slope. */
export const SKIRT_M = 0.2;
/** Top of the lower step, and of the floor on which the visitor stands. */
export const STEP_M = 0.17;
export const FLOOR_M = 0.32;
/** Up to the first height the plinth follows the ground, and from the second one on everything is level. */
const FOLLOW_M = 0.001;
const LEVEL_M = 0.14;
/** Parts into which the sides of the foot are divided to follow uneven ground. */
export const FOOT_CELLS = { w: 24, d: 18 } as const;

/** Middle of the posts, and half of their thickness. */
export const POST = { x: 1.62, z: 1.08, half: 0.08 } as const;
/** Underside and top of the beams. */
export const BEAM = { y0: 2.38, y1: 2.58 } as const;
const RAFTER = { y0: 2.57, y1: 2.71, half: 0.032, count: 14, reach: 1.95, z: 1.43 } as const;
const LOUVRE = { count: 18, z: 1.36, x: 2.0, wide: 0.13, thick: 0.024, tilt: 0.62 } as const;
/** The face of the name board on the front beam: width, height, middle and distance from the middle of the pavilion. */
export const PLAQUE = { w: 1.72, h: (1.72 * (CELL_H - 2 * INSET_PX)) / (CELL_W - 2 * INSET_PX), y: 2.4, z: 1.236 } as const;
/** Benches: middle, half width, half length, and the height of the seat above the floor. */
export const BENCH = { x: 1.24, halfW: 0.2, halfL: 0.82, seat: 0.44 } as const;
export const TABLE = { halfW: 0.19, halfL: 0.62, top: 0.72 } as const;
/** The lines of light below the rafters run along x. */
export const LINES = { z: 0.52, y: 2.535, halfL: 1.5, halfW: 0.016 } as const;
/** The shade and the light on the ground reach this far beyond the plinth. */
export const POOL_REACH_M = 1.5;
/** The sheet with shade and light lies this far above the ground. */
export const SHEET_M = 0.01;

/** Height of the ground at a point of a pavilion's frame, seen from the height of its site. */
export type LocalGround = (u: number, v: number) => number;

type P3 = readonly [x: number, y: number, z: number];
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** How far a point of the plinth moves up or down, metres: all the way with the ground at its foot, not at all from LEVEL_M on. */
export const groundShift = (ground: LocalGround, x: number, y: number, z: number): number => (y >= LEVEL_M ? 0 : ground(x, z) * (1 - clamp01((y - FOLLOW_M) / (LEVEL_M - FOLLOW_M))));

// ---- finishes

/** speck: speckles of stone. wood: strength of the grain. */
interface Finish { readonly hex: number; readonly metal: number; readonly rough: number; readonly speck?: number; readonly wood?: number }
const GRANITE: Finish = { hex: 0xc3beb4, metal: 0, rough: 0.84, speck: 1 };
const PALE_GRANITE: Finish = { hex: 0xd8d3c8, metal: 0, rough: 0.76, speck: 0.8 };
const WARM_GRANITE: Finish = { hex: 0xcdc6b9, metal: 0, rough: 0.78, speck: 0.9 };
const JOINT: Finish = { hex: 0x6f6b64, metal: 0, rough: 0.95, speck: 0.4 };
const DARK_TIMBER: Finish = { hex: 0x4a3222, metal: 0.08, rough: 0.56, wood: 0.8 };
const CEDAR: Finish = { hex: 0xa9693c, metal: 0, rough: 0.6, wood: 1 };
const PALE_CEDAR: Finish = { hex: 0xbb7d4a, metal: 0, rough: 0.58, wood: 1 };
const BRONZE: Finish = { hex: 0x6a4a2c, metal: 0.65, rough: 0.42 };
const CRIMSON: Finish = { hex: 0x8b0029, metal: 0.08, rough: 0.38 };

// ---- parts

/** Collects closed convex parts with flat faces, each with a finish. */
export class Workshop {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  /** Metalness, roughness, speckles and strength of the wood grain. */
  readonly surface: number[] = [];
  /** Where the noise of the surface is read: the place, squeezed along the part for timber and moved on for each part. */
  readonly grain: number[] = [];
  readonly index: number[] = [];
  #parts = 0;

  /** A flat face with its corners against the clock as seen from outside. */
  face(corners: readonly P3[], f: Finish, grainOf: (p: P3) => P3, paint: Color): void {
    const [a, b, c] = [corners[0]!, corners[1]!, corners[2]!];
    const n = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    const first = this.position.length / 3;
    for (const p of corners) {
      const dim = daylight(p[0], p[1], p[2], n.x, n.y, n.z);
      this.position.push(...p);
      this.normal.push(n.x, n.y, n.z);
      this.color.push(paint.r * dim, paint.g * dim, paint.b * dim);
      this.surface.push(f.metal, f.rough, f.speck ?? 0, f.wood ?? 0);
      this.grain.push(...grainOf(p));
    }
    for (let i = 1; i + 1 < corners.length; i++) this.index.push(first, first + i, first + i + 1);
  }

  /** Paint and grain of the next part. No two planks look the same. */
  #look(f: Finish, along: 0 | 1 | 2): { paint: Color; grainOf: (p: P3) => P3 } {
    const k = this.#parts++;
    const shade = 1 + (((k * 37) % 11) / 10 - 0.5) * (f.wood ? 0.16 : 0.05);
    const shift = (k * 0.618) % 1;
    const paint = new Color(f.hex).multiplyScalar(shade);
    if (!f.wood) return { paint, grainOf: (p) => p };
    return { paint, grainOf: (p) => [0, 1, 2].map((i) => p[i]! * (i === along ? 0.07 : 1) + shift * (i + 3)) as unknown as P3 };
  }

  /** A box with chamfered edges, turned about its middle. The grain runs along its longest side. */
  box(at: P3, half: P3, f: Finish, chamfer = 0, turn: P3 = [0, 0, 0]): void {
    const long = half.indexOf(Math.max(...half)) as 0 | 1 | 2;
    const { paint, grainOf } = this.#look(f, long);
    const spin = new Euler(...turn);
    const v = new Vector3();
    const put = (x: number, y: number, z: number): P3 => { v.set(x, y, z).applyEuler(spin); return [at[0] + v.x, at[1] + v.y, at[2] + v.z]; };
    /** A corner of the face across one axis. */
    const corner = (axis: number, s: P3): P3 => put(...([0, 1, 2].map((i) => s[i]! * (half[i]! - (i === axis ? 0 : chamfer))) as unknown as P3));
    const add = (corners: P3[], out: P3): void => {
      const [a, b, c] = [corners[0]!, corners[1]!, corners[2]!];
      const n = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]));
      this.face(n.dot(v.set(...out).applyEuler(spin)) < 0 ? corners.reverse() : corners, f, grainOf, paint);
    };
    for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
      const [j, k] = [(axis + 1) % 3, (axis + 2) % 3];
      const sign = (a: number, b: number): P3 => { const q = [0, 0, 0]; q[axis] = s; q[j] = a; q[k] = b; return q as unknown as P3; };
      add([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => corner(axis, sign(a!, b!))), sign(0, 0));
      if (chamfer <= 0) continue;
      // The edge between this side and the next one.
      for (const t of [-1, 1]) {
        const edge = (e: number): P3 => { const q = [0, 0, 0]; q[axis] = s; q[j] = t; q[k] = e; return q as unknown as P3; };
        add([corner(axis, edge(-1)), corner(axis, edge(1)), corner(j, edge(1)), corner(j, edge(-1))], edge(0));
      }
    }
    if (chamfer > 0) for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) { const s: P3 = [x, y, z]; add([corner(0, s), corner(1, s), corner(2, s)], s); }
  }

  /** The lower step: a closed skin with its skirt, a row of points at the height of the ground and a chamfered upper edge. */
  foot(f: Finish): void {
    const { paint, grainOf } = this.#look(f, 1);
    const bevel = 0.02;
    const ring = (y: number, inset: number): P3[] => {
      const [w, d] = [HALF_W_M - inset, HALF_D_M - inset];
      const out: P3[] = [];
      for (const [ax, az, bx, bz, cells] of [[-1, 1, 1, 1, FOOT_CELLS.w], [1, 1, 1, -1, FOOT_CELLS.d], [1, -1, -1, -1, FOOT_CELLS.w], [-1, -1, -1, 1, FOOT_CELLS.d]] as const) {
        for (let i = 0; i < cells; i++) out.push([mix(ax, bx, i / cells) * w, y, mix(az, bz, i / cells) * d]);
      }
      return out;
    };
    const rings = [ring(-SKIRT_M, 0), ring(0, 0), ring(LEVEL_M, 0), ring(STEP_M - bevel, 0), ring(STEP_M, bevel)];
    const n = rings[0]!.length;
    for (let r = 0; r + 1 < rings.length; r++) for (let k = 0; k < n; k++) {
      const m = (k + 1) % n;
      this.face([rings[r]![k]!, rings[r]![m]!, rings[r + 1]![m]!, rings[r + 1]![k]!], f, grainOf, paint);
    }
    for (const [row, up] of [[rings[0]!, false], [rings.at(-1)!, true]] as const) {
      const middle: P3 = [0, row[0]![1], 0];
      for (let k = 0; k < n; k++) { const m = (k + 1) % n; this.face(up ? [middle, row[k]!, row[m]!] : [middle, row[m]!, row[k]!], f, grainOf, paint); }
    }
  }
}

/** The pavilion casts no shadow, so its colours carry the shade of its own roof: 1 in the open, less below roof, benches and table. */
export function daylight(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  if (y > BEAM.y1 + 0.16) return 1;
  const inside = clamp01((1.95 - Math.abs(x)) / 0.35) * clamp01((1.42 - Math.abs(z)) / 0.35);
  // Outer faces see the sky, inner ones and the floor see the louvres.
  const outward = clamp01(nx * Math.sign(x) + nz * Math.sign(z));
  let dim = 1 - 0.26 * inside * (1 - 0.7 * outward);
  if (ny < -0.5) dim *= 0.72;
  if (ny > 0.5 && y < FLOOR_M + 0.02 && y > STEP_M + 0.05 && Math.abs(z) < BENCH.halfL + 0.05 && Math.abs(Math.abs(x) - BENCH.x) < BENCH.halfW + 0.05) dim *= 0.7;
  return dim;
}

/** Light of the two lines below the rafters and of those below the benches that reaches a point. */
export function lineLight(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  let sum = 0;
  for (const side of [-1, 1]) for (let i = 0; i < 7; i++) {
    const dx = mix(-LINES.halfL, LINES.halfL, i / 6) - x;
    const dy = LINES.y - y;
    const dz = side * LINES.z - z;
    const q = dx * dx + dy * dy + dz * dz;
    // The extra part stands for what floor and timber throw back.
    sum += Math.max(0, (nx * dx + ny * dy + nz * dz) / Math.sqrt(q + 0.01) + 0.1) / (q + 0.5);
  }
  // Nothing of it reaches the outside of the plinth or the upper side of the roof.
  const outside = Math.max(Math.abs(x) - 1.95, Math.abs(z) - 1.4, 0);
  const above = clamp01((y - 2.7) / 0.1);
  return Math.min(1, sum * 0.15 * clamp01(1 - outside / 0.3) * (1 - 0.75 * above) * (y > 2.3 ? 1.6 : 1));
}

/** One pavilion in its own frame, on level ground. */
export function buildPavilion(): Workshop {
  const b = new Workshop();
  // ---- plinth: a lower step, and the floor of granite slabs with open joints
  b.foot(GRANITE);
  const [fw, fd] = [HALF_W_M - 0.19, HALF_D_M - 0.19];
  b.box([0, (STEP_M + FLOOR_M) / 2 - 0.012, 0], [fw - 0.012, (FLOOR_M - STEP_M) / 2 + 0.002, fd - 0.012], JOINT);
  const [columns, rows] = [5, 3];
  for (let i = 0; i < columns; i++) for (let k = 0; k < rows; k++) {
    const [w, d] = [fw / columns, fd / rows];
    b.box([(2 * i + 1 - columns) * w, (STEP_M + FLOOR_M) / 2 - 0.005, (2 * k + 1 - rows) * d], [w - 0.003, (FLOOR_M - STEP_M) / 2 + 0.005, d - 0.003], (i + k) % 2 ? PALE_GRANITE : WARM_GRANITE, 0.007);
  }

  // ---- four posts on granite footings, with bronze shoes and collars
  for (const x of [-POST.x, POST.x]) for (const z of [-POST.z, POST.z]) {
    b.box([x, FLOOR_M + 0.07, z], [0.16, 0.08, 0.16], GRANITE, 0.02);
    b.box([x, FLOOR_M + 0.175, z], [0.125, 0.035, 0.125], PALE_GRANITE, 0.012);
    b.box([x, FLOOR_M + 0.24, z], [0.096, 0.04, 0.096], BRONZE, 0.008);
    b.box([x, (FLOOR_M + 0.21 + BEAM.y0 + 0.01) / 2, z], [POST.half, (BEAM.y0 + 0.01 - FLOOR_M - 0.21) / 2, POST.half], DARK_TIMBER, 0.024);
    b.box([x, BEAM.y0 - 0.055, z], [0.092, 0.022, 0.092], BRONZE, 0.007);
    // Braces rise from the post to the beams, along the front and along the side.
    b.box([x - Math.sign(x) * 0.17, BEAM.y0 - 0.155, z], [0.035, 0.24, 0.028], DARK_TIMBER, 0.006, [0, 0, Math.sign(x) * (Math.PI / 4)]);
    b.box([x, BEAM.y0 - 0.155, z - Math.sign(z) * 0.17], [0.028, 0.24, 0.035], DARK_TIMBER, 0.006, [-Math.sign(z) * (Math.PI / 4), 0, 0]);
  }

  // ---- beams, rafters, louvres and the crimson band along the eaves
  const by = (BEAM.y0 + BEAM.y1) / 2;
  const bh = (BEAM.y1 - BEAM.y0) / 2;
  for (const z of [-POST.z, POST.z]) b.box([0, by, z], [1.96, bh, 0.06], DARK_TIMBER, 0.012);
  for (const x of [-POST.x, POST.x]) b.box([x, by - 0.004, 0], [0.055, bh - 0.006, POST.z - 0.04], DARK_TIMBER, 0.01);
  for (let i = 0; i < RAFTER.count; i++) b.box([mix(-RAFTER.reach, RAFTER.reach, i / (RAFTER.count - 1)), (RAFTER.y0 + RAFTER.y1) / 2, 0], [RAFTER.half, (RAFTER.y1 - RAFTER.y0) / 2, RAFTER.z], CEDAR, 0.007);
  const lift = (LOUVRE.wide / 2) * Math.sin(LOUVRE.tilt) + (LOUVRE.thick / 2) * Math.cos(LOUVRE.tilt);
  for (let i = 0; i < LOUVRE.count; i++) b.box([0, HEIGHT_M - lift, mix(-LOUVRE.z, LOUVRE.z, i / (LOUVRE.count - 1))], [LOUVRE.x, LOUVRE.thick / 2, LOUVRE.wide / 2], PALE_CEDAR, 0, [LOUVRE.tilt, 0, 0]);
  // The louvres rest on three bronze rails.
  for (const x of [-1.62, 0, 1.62]) b.box([x, (RAFTER.y1 + HEIGHT_M - 2 * lift) / 2 + 0.012, 0], [0.018, (HEIGHT_M - 2 * lift - RAFTER.y1) / 2 + 0.018, 1.4], BRONZE);
  for (const z of [-1, 1]) {
    b.box([0, 2.66, z * 1.452], [2.06, 0.075, 0.022], CRIMSON, 0.006);
    b.box([0, 2.578, z * 1.452], [2.06, 0.009, 0.026], BRONZE);
  }
  for (const x of [-1, 1]) {
    b.box([x * 2.038, 2.66, 0], [0.022, 0.075, 1.43], CRIMSON, 0.006);
    b.box([x * 2.038, 2.578, 0], [0.026, 0.009, 1.43], BRONZE);
  }

  // ---- the name board in front of the beam, held by two bronze straps
  b.box([0, PLAQUE.y, PLAQUE.z - 0.033], [PLAQUE.w / 2 + 0.022, PLAQUE.h / 2 + 0.022, 0.03], BRONZE, 0.007);
  for (const x of [-0.6, 0.6]) b.box([x, PLAQUE.y + 0.04, (POST.z + PLAQUE.z) / 2 - 0.01], [0.03, 0.05, 0.05], BRONZE);

  // ---- benches of cedar on granite, with a low back, and a slim table
  for (const side of [-1, 1]) {
    const x = side * BENCH.x;
    for (const z of [-0.56, 0.56]) b.box([x, FLOOR_M + (BENCH.seat - 0.045) / 2 - 0.005, z], [BENCH.halfW - 0.025, (BENCH.seat - 0.045) / 2 + 0.005, 0.11], GRANITE, 0.014);
    b.box([x, FLOOR_M + 0.27, 0], [0.045, 0.05, 0.47], GRANITE, 0.01);
    for (let i = 0; i < 4; i++) b.box([x + (i - 1.5) * 0.102, FLOOR_M + BENCH.seat - 0.023, 0], [0.047, 0.023, BENCH.halfL], i % 2 ? CEDAR : PALE_CEDAR, 0.007);
    for (const y of [0.68, 0.82]) b.box([side * (POST.x - 0.005), FLOOR_M + y, 0], [0.018, 0.045, POST.z - POST.half + 0.012], CEDAR, 0.006);
    // Housing of the line of light below the seat.
    b.box([side * (BENCH.x - 0.12), FLOOR_M + BENCH.seat - 0.057, 0], [0.018, 0.012, 0.42], BRONZE);
  }
  for (const z of [-0.36, 0.36]) b.box([0, FLOOR_M + (TABLE.top - 0.05) / 2 - 0.005, z], [0.085, (TABLE.top - 0.05) / 2 + 0.005, 0.085], GRANITE, 0.014);
  b.box([0, FLOOR_M + TABLE.top - 0.062, 0], [0.05, 0.014, 0.5], BRONZE);
  for (const x of [-1, 0, 1]) b.box([x * 0.128, FLOOR_M + TABLE.top - 0.025, 0], [0.061, 0.025, TABLE.halfL], x ? CEDAR : PALE_CEDAR, 0.008);

  // ---- housings of the lines of light, right below the rafters
  for (const z of [-1, 1]) b.box([0, LINES.y + 0.021, z * LINES.z], [LINES.halfL + 0.03, 0.018, 0.028], BRONZE);
  return b;
}

// ---- the three geometries

/** The indices of one place of DRAW_ORDER in a geometry. */
export interface Span { readonly start: number; readonly count: number }
/** spans follow DRAW_ORDER. */
export interface Batch { readonly geometry: BufferGeometry; readonly spans: readonly Span[] }
/** Where a site is seated: its height and the ground around it. */
export interface Seat { readonly site: PavilionSite; readonly y: number; readonly ground: LocalGround }

/** Triangles of one site, counted from its own first vertex. */
interface Piece { readonly first: number; readonly index: readonly number[] }

function finish(name: string, attributes: Readonly<Record<string, readonly [values: number[], size: number]>>, pieces: readonly Piece[]): Batch {
  const geometry = new BufferGeometry();
  geometry.name = MODULE_NAME + '.' + name;
  for (const [key, [values, size]] of Object.entries(attributes)) geometry.setAttribute(key, new Float32BufferAttribute(values, size));
  const index: number[] = [];
  const spans = DRAW_ORDER.map((site) => {
    const { first, index: own } = pieces[site]!;
    const start = index.length;
    for (const i of own) index.push(first + i);
    return { start, count: own.length };
  });
  geometry.setIndex(new Uint32BufferAttribute(index, 1));
  return { geometry, spans };
}

/**
 * All pavilions. Attributes: position and normal on the map, pavTint with colour and the light of the lines, pavSurface with metalness, roughness,
 * speckles and wood, and pavGrain where the noise is read.
 */
export function buildStructure(seats: readonly Seat[]): Batch {
  const b = buildPavilion();
  const [position, normal, tint, surface, grain]: number[][] = [[], [], [], [], []];
  const pieces: Piece[] = [];
  const count = b.position.length / 3;
  for (const seat of seats) {
    pieces.push({ first: position!.length / 3, index: b.index });
    const [sin, cos] = [Math.sin(seat.site.yaw), Math.cos(seat.site.yaw)];
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [b.position[i * 3]!, b.position[i * 3 + 1]!, b.position[i * 3 + 2]!];
      const [nx, ny, nz] = [b.normal[i * 3]!, b.normal[i * 3 + 1]!, b.normal[i * 3 + 2]!];
      const [mx, mz] = pointOf(seat.site, x, z);
      position!.push(mx, seat.y + y + groundShift(seat.ground, x, y, z), mz);
      normal!.push(nx * cos + nz * sin, ny, nz * cos - nx * sin);
      tint!.push(b.color[i * 3]!, b.color[i * 3 + 1]!, b.color[i * 3 + 2]!, lineLight(x, y, z, nx, ny, nz));
    }
    for (const v of b.surface) surface!.push(v);
    for (const v of b.grain) grain!.push(v);
  }
  return finish('structure', { position: [position!, 3], normal: [normal!, 3], pavTint: [tint!, 4], pavSurface: [surface!, 4], pavGrain: [grain!, 3] }, pieces);
}

/** The faces of the name boards, two triangles each. */
export function buildPlaques(seats: readonly Seat[]): Batch {
  const [position, normal, uv]: number[][] = [[], [], []];
  const pieces: Piece[] = [];
  for (const { site, y } of seats) {
    const { u0, u1, v0, v1 } = plaqueUv(site.index);
    pieces.push({ first: position!.length / 3, index: [0, 1, 2, 0, 2, 3] });
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const [x, z] = pointOf(site, (a * PLAQUE.w) / 2, PLAQUE.z);
      position!.push(x, y + PLAQUE.y + (b * PLAQUE.h) / 2, z);
      normal!.push(Math.sin(site.yaw), 0, Math.cos(site.yaw));
      uv!.push(a < 0 ? u0 : u1, b < 0 ? v0 : v1);
    }
  }
  return finish('plaques', { position: [position!, 3], normal: [normal!, 3], uv: [uv!, 2] }, pieces);
}

/** Rows of the sheet from the plinth outwards, as parts of its reach, and points along its sides and around its corners. */
const POOL_ROWS = [0, 0.06, 0.16, 0.3, 0.48, 0.72, 1] as const;
const POOL_SIDE = { w: 14, d: 10, corner: 6 } as const;

/**
 * The lines of light, and around each plinth a sheet that lies on the ground. Attribute pavPool: shade by day, light after dark, and 1 for the lines
 * themselves, 0 for the sheet.
 */
export function buildGlow(seats: readonly Seat[]): Batch {
  const [position, normal, pool]: number[][] = [[], [], []];
  const pieces: Piece[] = [];
  // The outline of the plinth. Around a corner the points stay where they are and only the direction turns.
  const outline: { u: number; v: number; ou: number; ov: number }[] = [];
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const;
  corners.forEach(([ax, az], side) => {
    const [bx, bz] = corners[(side + 1) % 4]!;
    const [ou, ov] = [(ax + bx) / 2, (az + bz) / 2];
    const cells = side % 2 ? POOL_SIDE.d : POOL_SIDE.w;
    for (let i = 0; i <= cells; i++) outline.push({ u: mix(ax, bx, i / cells) * HALF_W_M, v: mix(az, bz, i / cells) * HALF_D_M, ou, ov });
    const from = Math.atan2(ov, ou);
    for (let i = 1; i < POOL_SIDE.corner; i++) { const a = from - (i / POOL_SIDE.corner) * (Math.PI / 2); outline.push({ u: bx * HALF_W_M, v: bz * HALF_D_M, ou: Math.cos(a), ov: Math.sin(a) }); }
  });
  for (const seat of seats) {
    const first = position!.length / 3;
    const index: number[] = [];
    for (const row of POOL_ROWS) for (const { u, v, ou, ov } of outline) {
      const out = row * POOL_REACH_M;
      const [pu, pv] = [u + ou * out, v + ov * out];
      const [x, z] = pointOf(seat.site, pu, pv);
      position!.push(x, seat.y + seat.ground(pu, pv) + SHEET_M, z);
      normal!.push(0, 1, 0);
      pool!.push(0.42 * (1 - row) ** 2.6, 0.85 * (1 - row) ** 1.8, 0);
    }
    const n = outline.length;
    for (let r = 0; r + 1 < POOL_ROWS.length; r++) for (let k = 0; k < n; k++) {
      const m = (k + 1) % n;
      index.push(r * n + k, (r + 1) * n + k, (r + 1) * n + m, r * n + k, (r + 1) * n + m, r * n + m);
    }
    // The lines look down: two below the rafters along x, and one below each bench along z.
    const line = (u: number, v: number, y: number, hu: number, hv: number): void => {
      const at = position!.length / 3 - first;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const [x, z] = pointOf(seat.site, u + a * hu, v + b * hv);
        position!.push(x, seat.y + y, z);
        normal!.push(0, -1, 0);
        pool!.push(0, 0, 1);
      }
      index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    };
    for (const z of [-1, 1]) line(0, z * LINES.z, LINES.y, LINES.halfL, LINES.halfW);
    for (const x of [-1, 1]) line(x * (BENCH.x - 0.12), 0, FLOOR_M + BENCH.seat - 0.072, 0.011, 0.4);
    pieces.push({ first, index });
  }
  return finish('glow', { position: [position!, 3], normal: [normal!, 3], pavPool: [pool!, 3] }, pieces);
}
