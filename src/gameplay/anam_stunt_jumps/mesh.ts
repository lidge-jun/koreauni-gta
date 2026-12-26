import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { attribute, uniform } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { MODULE_NAME, RAIL_WIDTH_M, RAMP_LENGTH_M, RAMP_WIDTH_M } from './catalog.ts';
import { colliderOf, RAIL_FROM_M, railHeight } from './ramp.ts';
import type { Ramp } from './ramp.ts';

export const CRIMSON = 0x8b0029;
export const AMBER = 0xf0a01e;
const STEEL = 0x4a4f55, INK = 0x1c1917, WOOD = 0xa9794a, LAMP_AMBER = 0xffc46b, LAMP_CRIMSON = 0xff4a63;
/** Light of the lamps in the full night. Amber on both sides, crimson along the edge where the wheels leave the deck. */
const GLOW_AMBER: Rgb = [1, 0.36, 0.05], GLOW_CRIMSON: Rgb = [1, 0.03, 0.08], DARK: Rgb = [0, 0, 0];
export const GLOW_FULL = 1.8;
/** Metres on the ground plane from the camera. */
export const CULL_DISTANCE_M = 150;
export const MAX_DRAW_CALLS = 3;

type Rgb = readonly [number, number, number];
type Point = readonly [s: number, r: number];
const linear = (hex: number): Rgb => { const c = new Color(hex); return [c.r, c.g, c.b]; };
const shaded = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

const PLANKS = 24;
const GAP_M = 0.018;
/** The arrows of the deck point the way of the jump. */
const ARROW_SLANT = 0.9;
const ARROW_PERIOD_M = 1.6;
const EDGE_M = 0.34;
const POSTS: readonly number[] = [2.4, 3.65, 4.9, 6.15, RAMP_LENGTH_M - 0.06];

/** The part of a convex polygon with from <= s + ARROW_SLANT * |r| < to. */
function band(polygon: readonly Point[], from: number, to: number): Point[] {
  const at = (p: Point): number => p[0] + ARROW_SLANT * Math.abs(p[1]);
  const cut = (list: readonly Point[], inside: (u: number) => boolean, edge: number): Point[] => {
    const out: Point[] = [];
    list.forEach((p, i) => {
      const q = list[(i + 1) % list.length]!, a = at(p), b = at(q);
      if (inside(a)) out.push(p);
      if (inside(a) !== inside(b)) { const k = (edge - a) / (b - a); out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); }
    });
    return out;
  };
  return cut(cut(polygon, (u) => u >= from, from), (u) => u <= to, to);
}

class Paint {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly glow: number[] = [];
  readonly ramp: Ramp;
  constructor(ramp: Ramp) { this.ramp = ramp; }

  /** From the front edge, to the right and above the sea to the model. */
  at(s: number, r: number, y: number): Rgb { const { dx, dz, baseY } = this.ramp; return [dx * s - dz * r, y - baseY, dz * s + dx * r]; }
  tri(a: Rgb, b: Rgb, c: Rgb, color: Rgb, glow: Rgb = DARK): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    for (const p of [a, b, c]) { this.position.push(...p); this.normal.push(nx / l, ny / l, nz / l); this.color.push(...color); this.glow.push(...glow); }
  }
  quad(a: Rgb, b: Rgb, c: Rgb, d: Rgb, color: Rgb, glow: Rgb = DARK): void { this.tri(a, b, c, color, glow); this.tri(a, c, d, color, glow); }
  /** A square bar between two points. side is the direction of its width, horizontal and across the bar. */
  bar(p: Rgb, q: Rgb, side: Rgb, width: number, height: number, color: Rgb, glow: Rgb = DARK): void {
    const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], l = Math.hypot(ax, ay, az);
    const ux = side[1] * az - side[2] * ay, uy = side[2] * ax - side[0] * az, uz = side[0] * ay - side[1] * ax, k = height / 2 / l, w = width / 2;
    const corner = (o: Rgb, i: number, j: number): Rgb => [o[0] + side[0] * w * i + ux * k * j, o[1] + side[1] * w * i + uy * k * j, o[2] + side[2] * w * i + uz * k * j];
    const ring = (o: Rgb): Rgb[] => [corner(o, -1, -1), corner(o, 1, -1), corner(o, 1, 1), corner(o, -1, 1)], a = ring(p), b = ring(q);
    for (let i = 0; i < 4; i++) { const n = (i + 1) % 4; this.quad(a[i]!, a[n]!, b[n]!, b[i]!, color, glow); }
    this.quad(a[3]!, a[2]!, a[1]!, a[0]!, color, glow);
    this.quad(b[0]!, b[1]!, b[2]!, b[3]!, color, glow);
  }
}

/** One ramp of steel and wood with everything on it, as a single geometry about (entryX, baseY, entryZ). */
export function buildRamp(ramp: Ramp): BufferGeometry {
  const o = new Paint(ramp), { dx, dz, deck, ground } = ramp, half = RAMP_WIDTH_M / 2, L = RAMP_LENGTH_M;
  const crimson = linear(CRIMSON), amber = linear(AMBER), steel = linear(STEEL), ink = linear(INK), wood = linear(WOOD), lampA = linear(LAMP_AMBER), lampC = linear(LAMP_CRIMSON);
  const right: Rgb = [-dz, 0, dx], ahead: Rgb = [dx, 0, dz], on = ([s, r]: Point): Rgb => o.at(s, r, deck(s, r));
  const flat = (p: readonly Point[], color: Rgb): void => { for (let i = 2; i < p.length; i++) o.tri(on(p[0]!), on(p[i - 1]!), on(p[i]!), color); };

  // Deck: planks across, with arrows painted on them and a crimson border.
  for (let i = 0; i < PLANKS; i++) {
    const s0 = (L * i) / PLANKS, s1 = (L * (i + 1)) / PLANKS, end = i === PLANKS - 1 ? s1 : s1 - GAP_M, tone = 0.86 + 0.28 * ((i * 0.618) % 1);
    for (const [r0, r1, border] of [[-half, EDGE_M - half, true], [EDGE_M - half, 0, false], [0, half - EDGE_M, false], [half - EDGE_M, half, true]] as const) {
      const cell: Point[] = [[s0, r0], [s0, r1], [end, r1], [end, r0]];
      if (end < s1) flat([[end, r0], [end, r1], [s1, r1], [s1, r0]], ink);
      if (border) { flat(cell, shaded(crimson, tone)); continue; }
      for (let n = -1; n * ARROW_PERIOD_M < L + ARROW_SLANT * half; n++) {
        const u = n * ARROW_PERIOD_M;
        for (const [from, to, color] of [[0, 0.42, crimson], [0.42, 0.62, wood], [0.62, 1.04, amber], [1.04, ARROW_PERIOD_M, wood]] as const) flat(band(cell, u + from, u + to), shaded(color, tone));
      }
    }
  }

  for (const side of [-1, 1]) {
    const edge = side * half, mid = side * (half + RAIL_WIDTH_M / 2), out = side * (half + RAIL_WIDTH_M), line = (s: number, up: number): Rgb => o.at(s, mid, deck(s, edge) + up);
    // Boards with slanted warning stripes hide the edge of the planks. They follow the deck down to the ground.
    const board = (s: number): number => Math.min(0.3, deck(s, edge) - ground(s, out) + 0.12), stripes = 18;
    for (let i = 0; i < stripes; i++) {
      const s0 = (L * i) / stripes, s1 = (L * (i + 1)) / stripes, lean = Math.min(0.16, L - s1), y = (s: number, up: number): Rgb => o.at(s, out, deck(s, edge) - up);
      const p: Rgb[] = [y(s0, board(s0)), y(s1, board(s1)), y(s1 + lean, 0), y(s0 === 0 ? 0 : s0 + 0.16, 0)], color = i % 2 === 0 ? crimson : amber;
      if (side > 0) o.quad(p[0]!, p[1]!, p[2]!, p[3]!, color); else o.quad(p[3]!, p[2]!, p[1]!, p[0]!, color);
      if (i === 0 || s1 === L) { const q: Rgb[] = s1 === L ? [y(s1, board(s1)), y(s1, 0), y(s1, 0)] : [y(0, board(0)), y(0.16, 0), y(0, 0)]; if (side > 0) o.tri(q[0]!, q[1]!, q[2]!, color); else o.tri(q[2]!, q[1]!, q[0]!, color); }
      // Closes the top between the planks and the boards.
      const t: Rgb[] = [on([s0, edge]), y(s0, 0), y(s1, 0), on([s1, edge])];
      if (side > 0) o.quad(t[0]!, t[1]!, t[2]!, t[3]!, steel); else o.quad(t[3]!, t[2]!, t[1]!, t[0]!, steel);
    }
    // Steel trestle below.
    POSTS.forEach((s, i) => {
      const top = deck(s, edge) - 0.1, low = ground(s, mid) - 0.2;
      o.bar(o.at(s, mid, low), o.at(s, mid, top), ahead, 0.09, 0.09, steel);
      const next = POSTS[i + 1];
      if (next !== undefined) o.bar(o.at(s, mid, ground(s, mid) + 0.06), o.at(next, mid, deck(next, edge) - 0.2), right, 0.05, 0.05, steel);
    });
    o.bar(o.at(1.2, mid, ground(1.2, mid) + 0.03), o.at(L, mid, ground(L, mid) + 0.03), right, 0.1, 0.08, steel);
    // Guard rail with a line of lamps on it.
    const stops = [RAIL_FROM_M, 1.6, 3, 4.4, 5.8, L];
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1]!, b = stops[i]!, ha = railHeight(a), hb = railHeight(b);
      o.bar(line(a, ha - 0.05), line(b, hb - 0.05), right, 0.08, 0.1, crimson);
      o.bar(line(a, ha + 0.018), line(b, hb + 0.018), right, 0.045, 0.036, lampA, GLOW_AMBER);
      if (i > 1) o.bar(line(a, 0.24), line(b, 0.24), right, 0.05, 0.06, steel);
      o.bar(line(b - 0.04, -0.12), line(b - 0.04, hb - 0.02), ahead, 0.07, 0.07, steel);
    }
  }

  // The high end: a crimson board with an arrow head, braces, and the crimson lamps along the edge.
  const back = (r: number, y: number): Rgb => o.at(L + 0.01, r, y), lip = deck(L, 0);
  o.quad(back(half, lip - 0.42), back(-half, lip - 0.42), back(-half, lip), back(half, lip), crimson);
  for (let i = -3; i <= 3; i++) { const r = i * 0.56, k = (n: number, y: number): Rgb => o.at(L + 0.016, n, y); o.quad(k(r + 0.2, lip - 0.34), k(r, lip - 0.34), k(r - 0.14, lip - 0.12), k(r + 0.06, lip - 0.12), amber); }
  const foot = Math.min(ground(L, -half), ground(L, half));
  o.bar(o.at(L - 0.06, -half, foot + 0.05), o.at(L - 0.06, half, lip - 0.45), ahead, 0.06, 0.06, steel);
  o.bar(o.at(L - 0.06, half, foot + 0.05), o.at(L - 0.06, -half, lip - 0.45), ahead, 0.06, 0.06, steel);
  o.bar(o.at(L + 0.025, -half, lip - 0.03), o.at(L + 0.025, half, lip - 0.03), ahead, 0.04, 0.045, lampC, GLOW_CRIMSON);

  const g = new BufferGeometry();
  for (const [name, list] of [['position', o.position], ['normal', o.normal], ['color', o.color], ['aGlow', o.glow]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(list), 3));
  g.computeBoundingSphere();
  return g;
}

/** 0 by day, GLOW_FULL at night. */
export const glowAt = (night: number): number => { const t = Math.min(1, Math.max(0, (night - 0.08) / 0.5)); return Number.isFinite(t) ? GLOW_FULL * t * t * (3 - 2 * t) : 0; };

/**
 * The ramps: one mesh each with one material for all, so a ramp in sight costs one draw call. No lights and no shadows of their own. They also put the
 * colliders into the physics. A frame makes nothing new.
 */
export class RampSet {
  readonly root = new Group();
  readonly ramps: readonly Ramp[];
  readonly meshes: readonly Mesh[];
  readonly material: MeshStandardNodeMaterial;
  readonly #glow = uniform(0);
  readonly #s: Pick<Services, 'physics' | 'environment'>;
  #shown = 0;
  #gone = false;

  constructor(s: Pick<Services, 'scene' | 'physics' | 'environment'>, ramps: readonly Ramp[]) {
    this.#s = s;
    this.ramps = ramps;
    this.root.name = MODULE_NAME;
    this.material = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.ramp', vertexColors: true, roughness: 0.68, metalness: 0.08 });
    this.material.emissiveNode = attribute<'vec3'>('aGlow', 'vec3').mul(this.#glow) as unknown as Node<'vec3'>;
    this.meshes = ramps.map((ramp) => {
      const mesh = new Mesh(buildRamp(ramp), this.material);
      mesh.name = MODULE_NAME + '.' + ramp.jump.id;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.position.set(ramp.entryX, ramp.baseY, ramp.entryZ);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.visible = false;
      this.root.add(mesh);
      s.physics.addStatic(MODULE_NAME, { shape: 'trimesh', ...colliderOf(ramp) }, { x: ramp.entryX, y: ramp.baseY, z: ramp.entryZ }, 0, 'stone');
      return mesh;
    });
    s.scene.add(this.root);
  }

  /** Draw calls that this module adds to a frame at most: what lies outside the picture costs nothing. */
  get drawCalls(): number { return this.#shown; }
  /** Strength of the lamps now. */
  get glow(): number { return this.#glow.value; }

  update(camera: Readonly<{ x: number; z: number }>): void {
    if (this.#gone) return;
    this.#glow.value = glowAt(this.#s.environment.night);
    let shown = 0;
    for (let i = 0; i < this.ramps.length; i++) {
      const { x, z } = this.ramps[i]!.jump, dx = x - camera.x, dz = z - camera.z, near = dx * dx + dz * dz <= CULL_DISTANCE_M * CULL_DISTANCE_M;
      this.meshes[i]!.visible = near;
      if (near) shown++;
    }
    this.#shown = shown;
  }

  dispose(): void {
    if (this.#gone) return;
    this.#gone = true;
    this.#shown = 0;
    this.#s.physics.removeOwner(MODULE_NAME);
    this.root.removeFromParent();
    for (const mesh of this.meshes) { mesh.visible = false; mesh.geometry.dispose(); }
    this.material.dispose();
    this.root.clear();
  }
}
