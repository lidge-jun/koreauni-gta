/**
 * The six sculptures, built from formulas, and the three geometries that show them:
 *   sculptures  granite bases, sculptures, plaque stands and uplights (vertex colours)
 *   plaques     the faces of the plaques (atlas)
 *   ground      shade around each base, and the warm light on the ground after dark
 *
 * Each geometry holds all sites one after the other in their final places on the map, so that a range of vertices shows the ones in view.
 * A sculpture is built in metres with its foot at y = 0 and its front towards +z. The foot of the base takes the height of the ground at every corner,
 * see groundShift().
 */
import {
  BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Euler, ExtrudeGeometry, Float32BufferAttribute, IcosahedronGeometry, LatheGeometry, Matrix4, OctahedronGeometry, Quaternion, Ray, Shape,
  SphereGeometry, TubeGeometry, Vector2, Vector3,
} from 'three/webgpu';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { plaqueUv } from './plaques.ts';
import { HALF_M, MODULE_NAME, pointOf } from './sites.ts';
import type { SculptureId, SculptureSite } from './sites.ts';

/** The base reaches this far into the ground, so that no gap shows on a slope. */
export const SKIRT_M = 0.15;
/** Top of the lower and of the upper step. */
export const STEP_M = 0.17;
export const TOP_M = 0.44;
/** Up to the first height the base follows the ground, and from the second one on everything is level. */
const FOLLOW_M = 0.001;
const LEVEL_M = 0.12;
/** Parts into which a side of the foot is divided to follow uneven ground. */
export const FOOT_CELLS = 12;
/** The face of the plaque: width, length along its slope, height of its middle, distance from the middle of the base, and the angle by which it leans back. */
export const PLAQUE = { w: 0.72, h: 0.36, y: 0.338, z: 0.738, lean: Math.PI / 4 } as const;
/** The four uplights stand on the lower step, metres from the middle. */
export const UPLIGHT = { at: 0.77, y: 0.215 } as const;
/** The shade and the light on the ground reach this far beyond the base. */
export const POOL_REACH_M = 1.5;
/** The sheet with shade and light lies this far above the ground. */
export const SHEET_M = 0.01;

type P2 = readonly [x: number, y: number];
type P3 = readonly [x: number, y: number, z: number];
/** Height of the ground at a point of a sculpture's frame, seen from the height of its site. */
export type LocalGround = (u: number, v: number) => number;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const TAU = Math.PI * 2;

/** How far a point of the base moves up or down, metres: all the way with the ground at its foot, not at all from LEVEL_M on. */
export const groundShift = (ground: LocalGround, x: number, y: number, z: number): number => (y >= LEVEL_M ? 0 : ground(x, z) * (1 - clamp01((y - FOLLOW_M) / (LEVEL_M - FOLLOW_M))));

// ---- finishes

/** grain: speckles of stone. brush: fine lines of brushed metal. glow: how strongly the thing shines by itself after dark. */
interface Finish { readonly hex: number; readonly metal: number; readonly rough: number; readonly grain?: number; readonly brush?: number; readonly glow?: number }
const GRANITE: Finish = { hex: 0xb9b4ab, metal: 0, rough: 0.82, grain: 1 };
const PALE_GRANITE: Finish = { hex: 0xcfcac0, metal: 0, rough: 0.74, grain: 0.8 };
const BLACK_GRANITE: Finish = { hex: 0x25262b, metal: 0.1, rough: 0.24, grain: 0.9 };
const CRIMSON: Finish = { hex: 0x8b0029, metal: 0.1, rough: 0.24 };
const DEEP_CRIMSON: Finish = { hex: 0x6a0220, metal: 0.1, rough: 0.3 };
const IVORY: Finish = { hex: 0xf6f1e7, metal: 0, rough: 0.34 };
const STEEL: Finish = { hex: 0xc6cace, metal: 0.82, rough: 0.32, brush: 1 };
const TITANIUM: Finish = { hex: 0xaba8a6, metal: 0.8, rough: 0.36, brush: 0.8 };
const BRASS: Finish = { hex: 0xc79a4e, metal: 0.78, rough: 0.28, brush: 0.25 };
const BRONZE: Finish = { hex: 0x8a5c35, metal: 0.7, rough: 0.4, brush: 0.35 };
const DARK_BRONZE: Finish = { hex: 0x55391f, metal: 0.6, rough: 0.46, brush: 0.3 };
const LENS: Finish = { hex: 0xfff0d2, metal: 0, rough: 0.3, glow: 2.4 };

// ---- closed skins

const v3 = (p: P3): Vector3 => new Vector3(p[0], p[1], p[2]);
const pose = (at: P3, turn: P3 = [0, 0, 0], size: P3 = [1, 1, 1]): Matrix4 => new Matrix4().compose(v3(at), new Quaternion().setFromEuler(new Euler(...turn)), v3(size));

/**
 * A closed skin through rings with the same number of points. An open row of rings ends in two flat caps. A closed one joins the last ring to the first,
 * moved on by shift points, which is what a band with half a turn needs.
 */
function skin(rings: readonly (readonly Vector3[])[], closed = false, shift = 0): BufferGeometry {
  const n = rings[0]!.length;
  const out: number[] = [];
  const face = (a: Vector3, b: Vector3, c: Vector3): void => { out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); };
  for (let i = 0; i + (closed ? 0 : 1) < rings.length; i++) {
    const a = rings[i]!;
    const last = i + 1 === rings.length;
    const b = rings[last ? 0 : i + 1]!;
    for (let k = 0; k < n; k++) {
      const m = (k + 1) % n;
      const [p, q] = last ? [b[(k + shift) % n]!, b[(m + shift) % n]!] : [b[k]!, b[m]!];
      face(a[k]!, a[m]!, q);
      face(a[k]!, q, p);
    }
  }
  if (!closed) for (const [ring, back] of [[rings[0]!, true], [rings.at(-1)!, false]] as const) {
    const middle = ring.reduce((s, p) => s.add(p), new Vector3()).divideScalar(n);
    for (let k = 0; k < n; k++) { const m = (k + 1) % n; if (back) face(middle, ring[m]!, ring[k]!); else face(middle, ring[k]!, ring[m]!); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(out, 3));
  return g;
}

/** A rod of changing thickness along points, with rounded ends when it runs out to nothing. */
function rod(path: readonly Vector3[], radius: (t: number) => number, sides: number): BufferGeometry {
  const side = new Vector3();
  const up = new Vector3();
  const way = new Vector3();
  return skin(path.map((p, i) => {
    way.subVectors(path[Math.min(path.length - 1, i + 1)]!, path[Math.max(0, i - 1)]!).normalize();
    // The side is carried along the rod, so that it does not turn about itself.
    if (i === 0) side.set(way.y, way.z, way.x);
    side.addScaledVector(way, -side.dot(way)).normalize();
    up.crossVectors(way, side);
    const r = radius(i / (path.length - 1));
    return Array.from({ length: sides }, (_, k) => { const a = (k / sides) * TAU; return p.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r); });
  }));
}

/** Collects closed parts, each with a finish. Faces are turned outwards, and edges sharper than the crease stay sharp. */
class Studio {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly surface: number[] = [];
  readonly glow: number[] = [];

  add(part: BufferGeometry, f: Finish, at?: Matrix4, crease = 0.6): void {
    if (at) part.applyMatrix4(at);
    const flat = part.index ? part.toNonIndexed() : part;
    const p = flat.getAttribute('position').array;
    let volume = 0;
    for (let i = 0; i < p.length; i += 9) {
      volume += p[i]! * (p[i + 4]! * p[i + 8]! - p[i + 5]! * p[i + 7]!) - p[i + 1]! * (p[i + 3]! * p[i + 8]! - p[i + 5]! * p[i + 6]!) + p[i + 2]! * (p[i + 3]! * p[i + 7]! - p[i + 4]! * p[i + 6]!);
    }
    const order = volume < 0 ? [0, 2, 1] : [0, 1, 2];
    const kept: number[] = [];
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    for (let i = 0; i < p.length; i += 9) {
      a.fromArray(p, i);
      b.fromArray(p, i + 3).sub(a);
      c.fromArray(p, i + 6).sub(a);
      // The poles of a lathe leave triangles without a surface.
      if (b.cross(c).lengthSq() < 1e-14) continue;
      for (const k of order) kept.push(p[i + k * 3]!, p[i + k * 3 + 1]!, p[i + k * 3 + 2]!);
    }
    if (flat !== part) flat.dispose();
    part.dispose();
    const clean = new BufferGeometry();
    clean.setAttribute('position', new Float32BufferAttribute(kept, 3));
    const done = toCreasedNormals(clean, crease);
    const [q, n, paint] = [done.getAttribute('position').array, done.getAttribute('normal').array, new Color(f.hex)];
    for (let i = 0; i < q.length; i += 3) {
      this.position.push(q[i]!, q[i + 1]!, q[i + 2]!);
      this.normal.push(n[i]!, n[i + 1]!, n[i + 2]!);
      this.color.push(paint.r, paint.g, paint.b);
      this.surface.push(f.metal, f.rough, f.grain ?? 0, f.brush ?? 0);
      this.glow.push(f.glow ?? 0);
    }
    clean.dispose();
    if (done !== clean) done.dispose();
  }
  ball(at: P3, r: number, f: Finish, size: P3 = [1, 1, 1]): void { this.add(new SphereGeometry(r, 24, 14), f, pose(at, [0, 0, 0], size)); }
  gem(at: P3, size: P3, f: Finish, turn: P3 = [0, 0, 0]): void { this.add(new OctahedronGeometry(1, 0), f, pose(at, turn, size), 0.01); }
  /** An outline of radius and height, turned about y. It has to begin and end on the axis. */
  turned(outline: readonly P2[], f: Finish, at: P3 = [0, 0, 0], sides = 32): void { this.add(new LatheGeometry(outline.map(([r, y]) => new Vector2(r, y)), sides), f, pose(at)); }
}

// ---- base, plaque stand and uplights

/** A square step between two heights with a chamfered upper edge. The lower one also has its skirt and a line of points at the height of the ground. */
function step(half: number, y0: number, y1: number, cells: number, foot: boolean): BufferGeometry {
  const ring = (h: number, y: number): Vector3[] => {
    const out: Vector3[] = [];
    for (const [ax, az, bx, bz] of [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]] as const) for (let i = 0; i < cells; i++) out.push(new Vector3(mix(ax, bx, i / cells) * h, y, mix(az, bz, i / cells) * h));
    return out;
  };
  const bevel = 0.018;
  return skin([...(foot ? [ring(half, y0), ring(half, 0), ring(half, LEVEL_M)] : [ring(half, y0)]), ring(half, y1 - bevel), ring(half - bevel, y1)]);
}

function base(b: Studio, lower: Finish, upper: Finish, plate: Finish): void {
  b.add(step(HALF_M, -SKIRT_M, STEP_M, FOOT_CELLS, true), lower);
  b.add(step(0.62, STEP_M - 0.02, TOP_M - 0.02, 1, false), upper);
  b.add(step(0.55, TOP_M - 0.03, TOP_M, 1, false), plate);
  // The stand of the plaque is a wedge in front of the upper step.
  const c = Math.cos(PLAQUE.lean);
  const s = Math.sin(PLAQUE.lean);
  const [h, edge, deep] = [PLAQUE.h / 2 + 0.018, PLAQUE.w / 2 + 0.018, 0.012];
  const [y, z] = [PLAQUE.y - c * deep, PLAQUE.z - s * deep];
  const wedge = new Shape([new Vector2(-(z + h * s), y - h * c), new Vector2(-(z - h * s), y + h * c), new Vector2(-(z - h * s) + 0.05, y + h * c), new Vector2(-(z - h * s) + 0.05, STEP_M - 0.01), new Vector2(-(z + h * s), STEP_M - 0.01)]);
  b.add(new ExtrudeGeometry(wedge, { depth: edge * 2, bevelEnabled: false }).translate(0, 0, -edge).rotateY(Math.PI / 2), DARK_BRONZE, undefined, 0.01);
  for (const x of [-1, 1]) for (const k of [-1, 1]) {
    const at: P3 = [x * UPLIGHT.at, STEP_M - 0.01, k * UPLIGHT.at];
    b.turned([[0, 0], [0.062, 0], [0.062, 0.04], [0.052, 0.055], [0.04, 0.055], [0.04, 0.045], [0, 0.045]], DARK_BRONZE, at, 14);
    b.turned([[0, 0.03], [0.039, 0.03], [0.039, 0.049], [0, 0.056]], LENS, at, 12);
  }
}

// ---- 1. Wings of Liberty: ten hyperbolic blades of brushed steel that open like two wings

function wings(b: Studio): void {
  base(b, GRANITE, PALE_GRANITE, STEEL);
  const STEPS = 26;
  // Height, reach to the side, and the place of the root, from the innermost blade to the outermost.
  const blades = [[3.24, 0.4, 0.05], [2.86, 0.6, 0.1], [2.38, 0.74, 0.155], [1.86, 0.82, 0.21], [1.32, 0.85, 0.265]] as const;
  for (const side of [-1, 1]) blades.forEach(([high, reach, root], i) => {
    const z0 = 0.17 - i * 0.085 + (side > 0 ? 0.03 : -0.03);
    // A hyperbola: it leaves the ground upright and nears a slanting line.
    const bend = 0.32 + i * 0.05;
    const spread = (reach - root) / (Math.sqrt(1 + bend ** -2) - 1);
    const at = (t: number): Vector3 => new Vector3(side * (root + spread * (Math.sqrt(1 + (t / bend) ** 2) - 1)), TOP_M - 0.02 + high * t - 0.1 * high * t ** 4, z0 - 0.34 * t * t + 0.1 * Math.sin(t * Math.PI));
    const rings = Array.from({ length: STEPS + 1 }, (_, k) => {
      const t = k / STEPS;
      const p = at(t);
      const way = at(Math.min(1, t + 0.01)).sub(at(Math.max(0, t - 0.01))).normalize();
      const flat = new Vector3(0, 0, 1).cross(way).normalize();
      const turn = mix(1.15, 0.5, t) * side;
      const wide = flat.multiplyScalar(Math.cos(turn)).addScaledVector(new Vector3(0, 0, 1), Math.sin(turn));
      const thick = new Vector3().crossVectors(way, wide).normalize();
      const w = 0.012 + 0.15 * Math.sin(Math.PI * Math.min(1, 0.2 + 0.8 * t)) ** 0.8;
      const d = 0.006 + 0.02 * (1 - t);
      // A lens with two sharp edges.
      return ([[-1, 0], [-0.5, 0.75], [0, 1], [0.5, 0.75], [1, 0], [0.5, -0.75], [0, -1], [-0.5, -0.75]] as const).map(([u, v]) => p.clone().addScaledVector(wide, u * w).addScaledVector(thick, v * d));
    });
    b.add(skin(rings), STEEL);
  });
  // A crimson sun between the wings.
  b.turned([[0, 0], [0.3, 0], [0.3, 0.03], [0.24, 0.06], [0, 0.06]], BRASS, [0, TOP_M - 0.01, 0]);
  b.add(new CylinderGeometry(0.016, 0.024, 1.1, 10), BRASS, pose([0, TOP_M + 0.55, 0.46]));
  b.ball([0, TOP_M + 1.2, 0.46], 0.17, CRIMSON);
}

// ---- 2. Crimson Möbius 1905: two bands with half a turn each, linked like a chain

function mobius(b: Studio): void {
  base(b, GRANITE, BLACK_GRANITE, BRASS);
  const band = (cy: number, rx: number, ry: number, width: number, thick: number, yaw: number, start: number, f: Finish): void => {
    const STEPS = 84;
    const place = pose([0, cy, 0], [0, yaw, 0]);
    const frame = (a: number): { p: Vector3; wide: Vector3; deep: Vector3 } => {
      const out = new Vector3(Math.sin(a) / rx, Math.cos(a) / ry, 0).normalize();
      const turn = a / 2 + start;
      const across = new Vector3(0, 0, 1);
      return { p: new Vector3(Math.sin(a) * rx, Math.cos(a) * ry, 0), wide: across.clone().multiplyScalar(Math.cos(turn)).addScaledVector(out, Math.sin(turn)), deep: out.multiplyScalar(Math.cos(turn)).addScaledVector(across, -Math.sin(turn)) };
    };
    const outline = [-1, -0.5, 0, 0.5, 1].map((u): P2 => [u, 1]).concat([1, 0.5, 0, -0.5, -1].map((u): P2 => [u, -1]));
    b.add(skin(Array.from({ length: STEPS }, (_, i) => { const { p, wide, deep } = frame((i / STEPS) * TAU); return outline.map(([u, v]) => p.clone().addScaledVector(wide, (u * width) / 2).addScaledVector(deep, (v * thick) / 2)); }), true, outline.length / 2), f, place);
    // The band has a single edge. A brass bead follows it twice around.
    const edge = Array.from({ length: 96 }, (_, i) => { const { p, wide } = frame((i / 96) * 2 * TAU); return p.addScaledVector(wide, width / 2); });
    b.add(new TubeGeometry(new CatmullRomCurve3(edge, true), 150, thick * 0.42, 7, true), BRASS, place);
  };
  const low = TOP_M + 1.22;
  band(low, 0.64, 0.92, 0.4, 0.05, 0, 0, CRIMSON);
  band(low + 0.98, 0.5, 0.56, 0.3, 0.045, Math.PI / 2, 0.35, DEEP_CRIMSON);
  // The band stands in a brass cradle, and a ball joins the two.
  b.turned([[0, 0], [0.34, 0], [0.34, 0.03], [0.2, 0.07], [0.11, 0.17], [0.09, 0.27], [0, 0.27]], BRASS, [0, TOP_M - 0.01, 0]);
}

// ---- 3. Spirit of the Tiger: a bust of facets in crimson lacquer and bronze

function tiger(b: Studio): void {
  base(b, GRANITE, BLACK_GRANITE, BRONZE);
  const S = 1.22;
  const [HY, HZ] = [2.14, 0.0];
  const place = (p: P3): P3 => [p[0] * S, HY + p[1] * S, HZ + p[2] * S];
  /** Right half of each slice through the head from the crown to the throat, and how far to the front the slice lies. */
  const slices: readonly (readonly [z: number, half: readonly P2[]])[] = [
    [-0.46, [[0, 0.3], [0.18, 0.28], [0.32, 0.16], [0.36, -0.04], [0.3, -0.24], [0.16, -0.36], [0, -0.4]]],
    [-0.14, [[0, 0.56], [0.24, 0.53], [0.47, 0.35], [0.56, 0.04], [0.5, -0.28], [0.27, -0.48], [0, -0.53]]],
    [0.14, [[0, 0.53], [0.21, 0.5], [0.43, 0.3], [0.55, -0.02], [0.47, -0.33], [0.25, -0.52], [0, -0.57]]],
    [0.32, [[0, 0.38], [0.15, 0.37], [0.34, 0.2], [0.42, -0.08], [0.37, -0.34], [0.21, -0.52], [0, -0.56]]],
    [0.42, [[0, 0.09], [0.1, 0.08], [0.21, -0.02], [0.275, -0.16], [0.265, -0.34], [0.17, -0.48], [0, -0.51]]],
    [0.63, [[0, -0.06], [0.09, -0.07], [0.16, -0.12], [0.2, -0.21], [0.19, -0.34], [0.12, -0.43], [0, -0.455]]],
  ];
  const ring = ([z, half]: (typeof slices)[number]): Vector3[] => [...half, ...half.slice(1, -1).reverse().map(([x, y]): P2 => [-x, y])].map(([x, y]) => v3(place([x, y, z])));
  const rings = slices.map(ring);
  // The colours change from slice to slice, so the head is made of closed drums.
  const paints = [DEEP_CRIMSON, CRIMSON, CRIMSON, BRONZE, IVORY];
  for (let i = 0; i + 1 < rings.length; i++) b.add(skin([rings[i]!, rings[i + 1]!]), paints[i]!, undefined, 0.01);

  // Whatever lies on the head finds its place with a ray.
  const head = skin(rings).getAttribute('position').array;
  const hit = (from: Vector3, way: Vector3): { p: Vector3; n: Vector3 } => {
    const ray = new Ray(from, way);
    const [p, q, r, at] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    let best: { p: Vector3; n: Vector3 } | null = null;
    for (let i = 0; i < head.length; i += 9) {
      p.fromArray(head, i); q.fromArray(head, i + 3); r.fromArray(head, i + 6);
      if (!ray.intersectTriangle(p, q, r, false, at) || (best && from.distanceToSquared(at) >= from.distanceToSquared(best.p))) continue;
      const n = q.clone().sub(p).cross(r.clone().sub(p)).normalize();
      best = { p: at.clone(), n: n.dot(way) > 0 ? n.negate() : n };
    }
    if (!best) throw new Error('a stripe misses the head');
    return best;
  };
  const onFace = (x: number, y: number): { p: Vector3; n: Vector3 } => hit(v3(place([x, y, 3])), new Vector3(0, 0, -1));
  const onSide = (side: number) => (z: number, y: number): { p: Vector3; n: Vector3 } => hit(v3(place([side * 3, y, z])), new Vector3(-side, 0, 0));
  /** A flat bar that runs over the facets and is pointed at one end or at both. */
  const stripe = (points: readonly P2[], wide: number, f: Finish, find: (u: number, v: number) => { p: Vector3; n: Vector3 }, both = false): void => {
    const line = new CatmullRomCurve3(points.map(([u, v]) => new Vector3(u, v, 0)));
    const N = 9;
    const spots = Array.from({ length: N }, (_, i) => { const q = line.getPoint(i / (N - 1)); return find(q.x, q.y); });
    b.add(skin(spots.map(({ p, n }, i) => {
      const way = spots[Math.min(N - 1, i + 1)]!.p.clone().sub(spots[Math.max(0, i - 1)]!.p).normalize();
      const across = new Vector3().crossVectors(n, way).normalize();
      const t = i / (N - 1);
      const w = Math.max(0.004, wide * S * (both ? Math.sin(Math.PI * t) ** 0.7 : (1 - t) ** 0.8));
      const [out, back] = [n.clone().multiplyScalar(0.022), n.clone().multiplyScalar(-0.035)];
      return [p.clone().addScaledVector(across, w).add(back), p.clone().addScaledVector(across, w * 0.8).add(out), p.clone().addScaledVector(across, -w * 0.8).add(out), p.clone().addScaledVector(across, -w).add(back)];
    })), f, undefined, 0.3);
  };
  // 王 on the forehead, the sign of the king that tigers wear.
  for (const [y, half] of [[0.47, 0.15], [0.37, 0.12], [0.27, 0.14]] as const) stripe([[-half, y + 0.025], [0, y], [half, y + 0.025]], 0.024, BLACK_GRANITE, onFace, true);
  stripe([[0, 0.5], [0, 0.36], [0, 0.2]], 0.02, BLACK_GRANITE, onFace, true);
  for (const e of [-1, 1]) {
    stripe([[e * 0.5, 0.1], [e * 0.42, 0.06], [e * 0.36, 0.0]], 0.034, BLACK_GRANITE, onFace);
    stripe([[e * 0.52, -0.08], [e * 0.44, -0.1], [e * 0.35, -0.13]], 0.034, BLACK_GRANITE, onFace);
    stripe([[e * 0.46, -0.27], [e * 0.4, -0.26], [e * 0.32, -0.25]], 0.032, BLACK_GRANITE, onFace);
    stripe([[e * 0.36, 0.34], [e * 0.31, 0.3], [e * 0.25, 0.24]], 0.03, BLACK_GRANITE, onFace);
    for (const [z, y] of [[-0.12, 0.3], [-0.22, 0.12], [-0.3, -0.08]] as const) stripe([[z - 0.08, y + 0.05], [z + 0.06, y], [z + 0.2, y - 0.03]], 0.036, BLACK_GRANITE, onSide(e));

    // Eyes of brass below heavy brows.
    const eye = onFace(e * 0.205, 0.095).p;
    b.gem([eye.x, eye.y, eye.z + 0.005], [0.118, 0.056, 0.05], BLACK_GRANITE, [-0.35, e * 0.4, e * 0.3]);
    b.gem([eye.x - e * 0.006, eye.y, eye.z + 0.028], [0.07, 0.044, 0.044], { ...BRASS, glow: 0.35 }, [-0.35, e * 0.4, e * 0.3]);
    const brow = (x: number, y: number, lift: number): Vector3 => { const { p, n } = onFace(x, y); return p.addScaledVector(n, lift); };
    const bar = [[0.05, 0.15, 0.05], [0.14, 0.2, 0.06], [0.25, 0.255, 0.05], [0.37, 0.29, 0.012]] as const;
    b.add(skin(bar.map(([x, y, lift], i) => {
      const h = [0.03, 0.045, 0.04, 0.012][i]!;
      return [brow(e * x, y - h, -0.03), brow(e * x, y - h * 0.4, lift), brow(e * x, y + h, lift * 0.6), brow(e * x, y + h * 1.3, -0.03)];
    })), BRONZE, undefined, 0.01);
    // Ears: a crimson shell and a bronze inside.
    const ear = (points: readonly P3[], f: Finish): void => {
      const [p, q, r, back, top] = points.map((k) => v3(place([k[0] * e, k[1], k[2]]))) as [Vector3, Vector3, Vector3, Vector3, Vector3];
      const out: number[] = [];
      for (const face of [[p, q, top], [q, r, top], [r, back, top], [back, p, top], [p, r, q], [p, back, r]]) for (const k of face) out.push(k.x, k.y, k.z);
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(out, 3));
      b.add(g, f, undefined, 0.01);
    };
    ear([[0.17, 0.46, 0.03], [0.34, 0.4, 0.09], [0.52, 0.22, -0.02], [0.36, 0.36, -0.24], [0.45, 0.8, -0.08]], CRIMSON);
    ear([[0.24, 0.47, 0.06], [0.35, 0.42, 0.108], [0.47, 0.31, 0.03], [0.36, 0.4, -0.02], [0.435, 0.71, -0.028]], BRONZE);
    // The ruff: three blades on each cheek.
    for (const [i, [y, tipX, tipY]] of ([[0.0, 0.66, -0.03], [-0.19, 0.64, -0.29], [-0.36, 0.52, -0.56]] as const).entries()) {
      ear([[0.36, y + 0.13, 0.15], [0.385, y - 0.02, 0.29], [0.32, y - 0.2, 0.16], [0.36, y - 0.02, -0.2], [tipX, tipY, -0.3]], i === 1 ? CRIMSON : BRONZE);
    }
    // Whisker pads.
    b.gem(place([e * 0.105, -0.24, 0.6]), [0.15, 0.125, 0.12], IVORY, [0, e * 0.3, e * 0.2]);
  }
  // Bridge of the nose, nose, mouth and chin.
  const wedge = (rows: readonly (readonly [y: number, z: number, half: number, deep: number])[], f: Finish): void => { b.add(skin(rows.map(([y, z, half, deep]) => [[-half, y, z - deep], [-half * 0.55, y, z], [half * 0.55, y, z], [half, y, z - deep]].map((p) => v3(place(p as unknown as P3))))), f, undefined, 0.01); };
  wedge([[0.22, 0.42, 0.05, 0.08], [0.08, 0.505, 0.075, 0.1], [-0.06, 0.675, 0.1, 0.12]], CRIMSON);
  wedge([[-0.045, 0.69, 0.1, 0.12], [-0.1, 0.725, 0.115, 0.14], [-0.17, 0.68, 0.03, 0.1]], BLACK_GRANITE);
  wedge([[-0.17, 0.695, 0.012, 0.1], [-0.3, 0.665, 0.012, 0.1]], BLACK_GRANITE);
  wedge([[-0.33, 0.645, 0.15, 0.12], [-0.355, 0.65, 0.13, 0.12]], BLACK_GRANITE);
  wedge([[-0.36, 0.66, 0.13, 0.14], [-0.47, 0.6, 0.09, 0.14], [-0.52, 0.5, 0.05, 0.1]], IVORY);

  // Neck and chest: an eight-sided block that leans forward and narrows to a pedestal.
  const chest = (y: number, half: number, front: number, back: number): Vector3[] => ([[0, front], [0.6, front * 0.8], [1, front * 0.1], [0.85, back * 0.65], [0, back], [-0.85, back * 0.65], [-1, front * 0.1], [-0.6, front * 0.8]] as const).map(([x, z]) => new Vector3(x * half, y, z));
  const body = [chest(TOP_M - 0.02, 0.3, 0.3, -0.3), chest(0.66, 0.24, 0.24, -0.24), chest(0.74, 0.62, 0.4, -0.36), chest(1.12, 0.79, 0.56, -0.5), chest(1.5, 0.62, 0.44, -0.5), chest(2.0, 0.46, 0.2, -0.44)];
  b.add(skin(body.slice(0, 3)), BRONZE, undefined, 0.01);
  b.add(skin(body.slice(2, 4)), DEEP_CRIMSON, undefined, 0.01);
  b.add(skin(body.slice(3, 6)), CRIMSON, undefined, 0.01);
  // The light coat of the chest and dark bars on the shoulders.
  const coat = (rows: readonly (readonly [y: number, half: number, z: number])[], f: Finish): void => { b.add(skin(rows.map(([y, half, z]) => [new Vector3(-half, y, z - 0.14), new Vector3(0, y, z), new Vector3(half, y, z - 0.14), new Vector3(0, y, z - 0.3)])), f, undefined, 0.01); };
  coat([[1.6, 0.3, 0.44], [1.16, 0.26, 0.6], [0.8, 0.04, 0.46]], IVORY);
  for (const e of [-1, 1]) for (const [y, long] of [[1.42, 0.34], [1.24, 0.38], [1.02, 0.3]] as const) {
    const half = y > 1.12 ? mix(0.79, 0.62, (y - 1.12) / 0.38) : mix(0.62, 0.79, (y - 0.74) / 0.38);
    b.add(skin([[0.1 + long * 0.5, 0.004], [0.08, 0.05], [-0.1, 0.045], [-0.1 - long * 0.5, 0.004]].map(([z, h]) => {
      // Along the side facet from its front edge to its back edge.
      const x = half * (z! > 0.05 ? 1 - (z! - 0.05) * 1.02 : 1 - (0.05 - z!) * 0.32);
      return [new Vector3(e * (x + 0.016), y + h!, z!), new Vector3(e * (x + 0.016), y - h!, z!), new Vector3(e * (x - 0.06), y - h!, z!), new Vector3(e * (x - 0.06), y + h!, z!)];
    })), BLACK_GRANITE, undefined, 0.01);
  }
}

// ---- 4. Prism of Truth: crystals of black granite and bronze in three steps, cut off at a slant, with small ones at their feet

function prism(b: Studio): void {
  base(b, BLACK_GRANITE, GRANITE, BRONZE);
  /** A six-sided column that narrows a little, with a slanting chamfered top. cut: direction in which the top falls, and by how much on each metre. */
  const crystal = (x: number, z: number, r: number, top: number, turn: number, [towards, fall]: P2, f: Finish, lean: P2 = [0, 0]): void => {
    const foot = TOP_M - 0.05;
    const ring = (y: number, k: number, slant: number): Vector3[] => Array.from({ length: 6 }, (_, i) => {
      // Every second side is narrower, as in a grown crystal.
      const a = (Math.floor(i / 2) / 3) * TAU + (i % 2 ? 1.32 : 0.72) + turn;
      const [px, pz] = [Math.sin(a) * r * k, Math.cos(a) * r * k];
      return new Vector3(x + px + lean[0] * (y - foot), y - slant * fall * (Math.sin(towards) * px + Math.cos(towards) * pz + r), z + pz + lean[1] * (y - foot));
    });
    b.add(skin([ring(foot, 1, 0), ring(top - 0.07, 0.86, 1), ring(top, 0.68, 1)]), f, undefined, 0.01);
    // A thin line of brass around the column, a little below the cut.
    const line = top - 0.07 - 2 * r * fall - 0.16;
    const k = mix(1, 0.86, (line - foot) / (top - foot)) + 0.035;
    if (top - foot > 1) b.add(skin([ring(line - 0.016, k, 0), ring(line + 0.016, k, 0)]), { ...BRASS, glow: 0.8 }, undefined, 0.01);
  };
  crystal(0.02, -0.14, 0.33, 3.78, 0.2, [0.7, 1.25], BLACK_GRANITE);
  crystal(0.33, 0.15, 0.245, 2.74, 0.75, [1.3, 1.1], BRONZE);
  crystal(-0.29, 0.17, 0.225, 1.96, 0.05, [-0.9, 1.2], BLACK_GRANITE);
  crystal(0.03, 0.4, 0.13, 1.16, 0.4, [0.2, 1.1], BRONZE, [0, 0.07]);
  crystal(-0.4, -0.27, 0.13, 1.34, 0.9, [-1.6, 1.1], BRONZE, [-0.1, -0.02]);
  crystal(0.4, -0.3, 0.11, 0.98, 0.3, [2.2, 1.1], BLACK_GRANITE, [0.1, -0.06]);
}

// ---- 5. Wave of Youth: three ribbons that rise like a wave and roll in at the crest

function wave(b: Studio): void {
  base(b, PALE_GRANITE, PALE_GRANITE, CRIMSON);
  const STEPS = 96;
  const ribbon = (size: P2, z0: number, wide: number, sway: number, f: Finish): void => {
    // A stem that swings outwards and runs into a spiral over the crest.
    const spiral = Array.from({ length: 19 }, (_, i): P2 => {
      const a = Math.PI * 1.08 - (i / 18) * Math.PI * 2.55;
      const r = mix(0.86, 0.13, (i / 18) ** 0.82);
      return [0.06 + Math.cos(a) * r, 1.42 + Math.sin(a) * r];
    });
    const path = new CatmullRomCurve3([[-0.3, -0.02], [-0.55, 0.32], [-0.73, 0.75], ...spiral].map(([x, y]) => new Vector3((x! + 0.3) * size[0] - 0.3, y! * size[1], 0)), false, 'centripetal');
    const at = (t: number): Vector3 => { const p = path.getPointAt(clamp01(t)); return p.setZ(z0 + sway * Math.sin(t * TAU * 0.9)); };
    b.add(skin(Array.from({ length: STEPS + 1 }, (_, i) => {
      const t = i / STEPS;
      const p = at(t).add(new Vector3(0, TOP_M, 0));
      const way = at(t + 0.004).sub(at(t - 0.004)).normalize();
      // The ribbon leans out of the wave and back again.
      const tilt = 0.25 + 0.55 * Math.sin(t * TAU * 1.15 + 0.4);
      const out = new Vector3(way.y, -way.x, 0).normalize();
      const across = new Vector3(0, 0, Math.cos(tilt)).addScaledVector(out, Math.sin(tilt));
      const thick = new Vector3().crossVectors(way, across).normalize();
      // The end is round.
      const w = (wide / 2) * mix(1, 0.34, t ** 1.8) * Math.sqrt(Math.max(0.02, 1 - clamp01((t - 0.975) / 0.025) ** 2));
      const d = mix(0.034, 0.018, t);
      return ([[-1, 0], [-0.92, 0.8], [-0.4, 1], [0.4, 1], [0.92, 0.8], [1, 0], [0.92, -0.8], [0.4, -1], [-0.4, -1], [-0.92, -0.8]] as const).map(([u, v]) => p.clone().addScaledVector(across, u * w).addScaledVector(thick, v * d));
    })), f, undefined, 0.7);
  };
  ribbon([1, 1.12], -0.36, 0.42, 0.05, IVORY);
  ribbon([0.9, 0.9], 0.03, 0.34, 0.05, CRIMSON);
  ribbon([0.72, 0.66], 0.38, 0.28, 0.05, IVORY);
}

// ---- 6. Helix of Life: two strands of titanium, rungs of brass and pairs of balls

function helix(b: Studio): void {
  base(b, PALE_GRANITE, GRANITE, TITANIUM);
  const [LOW, HIGH, TURNS] = [TOP_M + 0.1, 3.68, 1.75];
  const radius = (t: number): number => 0.36 + 0.17 * Math.cos(t * TAU) ** 2 * (0.75 + 0.25 * t);
  const at = (t: number, side: number, r = radius(t)): Vector3 => { const a = t * TURNS * TAU + (side > 0 ? 0 : Math.PI); return new Vector3(Math.cos(a) * r, mix(LOW, HIGH, t), Math.sin(a) * r); };
  for (const side of [-1, 1]) {
    b.add(rod(Array.from({ length: 73 }, (_, i) => at(i / 72, side)), (t) => 0.062 - 0.022 * t, 12), TITANIUM);
    const [p, q] = [at(0, side), at(1, side)];
    b.ball([p.x, p.y - 0.02, p.z], 0.098, BRASS);
    b.ball([q.x, q.y, q.z], 0.072, BRASS);
  }
  const RUNGS = 13;
  for (let i = 0; i < RUNGS; i++) {
    const t = 0.05 + (i / (RUNGS - 1)) * 0.9;
    const [p, q] = [at(t, 1), at(t, -1)];
    b.add(rod([p, q], () => 0.02, 8), BRASS);
    // The two halves of a pair meet beside the middle, once on this side and once on the other.
    const meet = i % 2 ? 0.4 : 0.6;
    for (const [k, r, f] of [[meet - 0.13, 0.058, i % 2 ? CRIMSON : IVORY], [meet + 0.13, 0.058, i % 2 ? IVORY : CRIMSON]] as const) { const c = p.clone().lerp(q, k); b.add(new IcosahedronGeometry(r, 2), f, pose([c.x, c.y, c.z])); }
  }
  b.turned([[0, 0], [0.5, 0], [0.5, 0.025], [0.44, 0.045], [0, 0.045]], BRASS, [0, TOP_M - 0.005, 0], 40);
}

const MAKERS: Readonly<Record<SculptureId, (b: Studio) => void>> = { wings_of_liberty: wings, crimson_mobius: mobius, tiger_spirit: tiger, prism_of_truth: prism, wave_of_youth: wave, helix_of_life: helix };

// ---- the three geometries

/** The vertices of one site in a geometry. */
export interface Span { readonly start: number; readonly count: number }
export interface Batch { readonly geometry: BufferGeometry; readonly spans: readonly Span[] }
/** Where a site is seated: its height and the ground around it. */
export interface Seat { readonly site: SculptureSite; readonly y: number; readonly ground: LocalGround }

/** Light of the four uplights that reaches a point of a sculpture: strongest low down and on faces that look at a lamp. */
export function uplight(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  // The lower step lies below the lamps and has only what the ground and the sculpture throw back.
  if (y < STEP_M + 0.005) return ny > 0.5 ? 0.34 : 0.13;
  let sum = 0;
  for (const u of [-1, 1]) for (const v of [-1, 1]) {
    const [dx, dy, dz] = [u * UPLIGHT.at - x, UPLIGHT.y - y, v * UPLIGHT.at - z];
    const q = dx * dx + dy * dy + dz * dz;
    // The lamps shine upwards and inwards.
    const aim = clamp01((y - UPLIGHT.y) / 0.25);
    sum += (Math.max(0, (nx * dx + ny * dy + nz * dz) / Math.sqrt(q + 1e-4) + 0.12) * aim) / (q + 0.55);
  }
  return Math.min(1, sum * 0.62);
}

const inFrame = ({ site }: Seat, u: number, v: number): [number, number] => pointOf(site, u, v);
const named = (g: BufferGeometry, name: string): BufferGeometry => { g.name = MODULE_NAME + '.' + name; return g; };

/** One sculpture with its base in its own frame, on level ground. */
export function buildSculpture(id: SculptureId): Studio {
  const b = new Studio();
  MAKERS[id](b);
  return b;
}

/**
 * All sculptures with their bases. Attributes: position and normal on the map, color, artSurface with metalness, roughness, speckles and brushing, and
 * artLocal with the place in the frame of the sculpture and the light of the uplights. Lamps have a light above 1.
 */
export function buildSculptures(seats: readonly Seat[]): Batch {
  const [position, normal, color, surface, local]: number[][] = [[], [], [], [], []];
  const spans: Span[] = [];
  for (const seat of seats) {
    const b = buildSculpture(seat.site.id);
    const start = position!.length / 3;
    const [sin, cos] = [Math.sin(seat.site.yaw), Math.cos(seat.site.yaw)];
    for (let i = 0; i < b.glow.length; i++) {
      const [x, y, z] = [b.position[i * 3]!, b.position[i * 3 + 1]!, b.position[i * 3 + 2]!];
      const [nx, ny, nz] = [b.normal[i * 3]!, b.normal[i * 3 + 1]!, b.normal[i * 3 + 2]!];
      const [mx, mz] = inFrame(seat, x, z);
      position!.push(mx, seat.y + y + groundShift(seat.ground, x, y, z), mz);
      normal!.push(nx * cos + nz * sin, ny, nz * cos - nx * sin);
      local!.push(x, y, z, b.glow[i]! + (b.glow[i]! >= 1 ? 0 : uplight(x, y, z, nx, ny, nz)));
    }
    for (const v of b.color) color!.push(v);
    for (const v of b.surface) surface!.push(v);
    spans.push({ start, count: b.glow.length });
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position!, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal!, 3));
  g.setAttribute('color', new Float32BufferAttribute(color!, 3));
  g.setAttribute('artSurface', new Float32BufferAttribute(surface!, 4));
  g.setAttribute('artLocal', new Float32BufferAttribute(local!, 4));
  return { geometry: named(g, 'sculptures'), spans };
}

/** The faces of the plaques, two triangles each. */
export function buildPlaques(seats: readonly Seat[]): Batch {
  const [position, normal, uv]: number[][] = [[], [], []];
  const spans: Span[] = [];
  const [c, s] = [Math.cos(PLAQUE.lean), Math.sin(PLAQUE.lean)];
  for (const seat of seats) {
    const { u0, u1, v0, v1 } = plaqueUv(seat.site.index);
    const [nx, nz] = [Math.sin(seat.site.yaw) * c, Math.cos(seat.site.yaw) * c];
    spans.push({ start: position!.length / 3, count: 6 });
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
      const [x, z] = inFrame(seat, (a * PLAQUE.w) / 2, PLAQUE.z - (b * PLAQUE.h * s) / 2);
      position!.push(x, seat.y + PLAQUE.y + (b * PLAQUE.h * c) / 2, z);
      normal!.push(nx, s, nz);
      uv!.push(a < 0 ? u0 : u1, b < 0 ? v0 : v1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position!, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal!, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv!, 2));
  return { geometry: named(g, 'plaques'), spans };
}

/** Rows of the sheet from the base outwards, as parts of its reach, and points on each side. */
const POOL_ROWS = [-0.03, 0.06, 0.16, 0.3, 0.48, 0.72, 1] as const;
const POOL_SIDE = 8;

/** A sheet around each base that lies on the ground. Attribute artPool: shade by day, and light after dark. */
export function buildGround(seats: readonly Seat[]): Batch {
  const [position, normal, pool]: number[][] = [[], [], []];
  const spans: Span[] = [];
  const around = POOL_SIDE * 4;
  for (const seat of seats) {
    const start = position!.length / 3;
    const points = POOL_ROWS.map((row) => Array.from({ length: around }, (_, k) => {
      const [side, part] = [Math.floor(k / POOL_SIDE), (k % POOL_SIDE) / POOL_SIDE];
      const [ax, az] = ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const)[side]!;
      const [bx, bz] = ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const)[side]!;
      const [sx, sz] = [mix(ax, bx, part), mix(az, bz, part)];
      // The square of the base becomes round towards the outside.
      const long = Math.hypot(sx, sz);
      const round = clamp01(row);
      const reach = HALF_M + row * POOL_REACH_M;
      const [u, v] = [sx * mix(1, 1 / long, round) * reach, sz * mix(1, 1 / long, round) * reach];
      const [x, z] = inFrame(seat, u, v);
      const off = Math.max(0, row);
      return { p: [x, seat.y + seat.ground(u, v) + SHEET_M, z] as const, shade: 0.5 * (1 - off) ** 3.2, light: clamp01(1 - (Math.hypot(u, v) - HALF_M) / POOL_REACH_M) ** 1.7 };
    }));
    for (let r = 0; r + 1 < points.length; r++) for (let k = 0; k < around; k++) {
      const m = (k + 1) % around;
      const [a, b, c, d] = [points[r]![k]!, points[r]![m]!, points[r + 1]![m]!, points[r + 1]![k]!];
      for (const q of [a, d, c, a, c, b]) {
        position!.push(...q.p);
        normal!.push(0, 1, 0);
        pool!.push(q.shade, q.light);
      }
    }
    spans.push({ start, count: position!.length / 3 - start });
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position!, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal!, 3));
  g.setAttribute('artPool', new Float32BufferAttribute(pool!, 2));
  return { geometry: named(g, 'ground'), spans };
}

/** Where the drawn sculptures end, metres above the height of a site. */
export const HIGHEST_M = 3.8;
