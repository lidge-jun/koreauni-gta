/**
 * Shapes of 'anam_cafe_patios': round table, square table, bistro chair, and what stands on and beside a table.
 * The ground is y = 0 and +z is the side where people walk. Beside position, normal, texture coordinate and colour each corner carries
 *   aSurface  roughness, metalness, and how much rain changes it (1 for table tops, 0 below a roof of its own)
 */
import { BufferAttribute, BufferGeometry, Color } from 'three/webgpu';
import { ATLAS_SIZE, CELLS } from './atlas.ts';
import type { Rect } from './atlas.ts';
import { FOOT_M, LAMP_V_M, POT_R_M, POT_U_M, POT_V_M, TABLE_TOP_M, TOP_R_M } from './sites.ts';

type V3 = readonly [number, number, number];
interface Paint { readonly colour: number; readonly rough: number; readonly metal: number; readonly wet: number; readonly cell?: Rect }

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
type Move = (p: V3) => V3;
const SAME: Move = (p) => p;

class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly colour: number[] = [];
  private readonly surface: number[] = [];
  private readonly index: number[] = [];
  private readonly paint = new Color();
  /** Moves everything that is drawn while it is set. It must keep lengths and handedness. */
  move: Move = SAME;

  private vertex(p: V3, n: V3, u: number, v: number, paint: Paint, light = 1): number {
    const q = this.move(p);
    const o = this.move([0, 0, 0]);
    const m = this.move(n);
    const r = paint.cell ?? CELLS.white;
    // A rim of every cell stays unused, so that its neighbour does not shine through. Plain colours use the middle of the white cell.
    const pad = paint.cell ? 4 : 48;
    this.position.push(q[0], q[1], q[2]);
    this.normal.push(m[0] - o[0], m[1] - o[1], m[2] - o[2]);
    this.uv.push((r.x + pad + (r.w - 2 * pad) * u) / ATLAS_SIZE, (r.y + pad + (r.h - 2 * pad) * v) / ATLAS_SIZE);
    this.paint.setHex(paint.colour);
    this.colour.push(this.paint.r * light, this.paint.g * light, this.paint.b * light);
    this.surface.push(paint.rough, paint.metal, paint.wet);
    return this.position.length / 3 - 1;
  }

  /** Corners run counter-clockwise from the lower left, seen from the front. */
  quad(a: V3, b: V3, c: V3, d: V3, p: Paint, low = 1): this {
    const n = unit(cross(sub(b, a), sub(d, a)));
    const i = this.vertex(a, n, 0, 1, p, low);
    this.vertex(b, n, 1, 1, p, low);
    this.vertex(c, n, 1, 0, p);
    this.vertex(d, n, 0, 0, p);
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    return this;
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, p: Paint): this {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], p);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], p);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], p);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], p);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], p);
    return this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], p, 0.6);
  }

  /** Turned body about an upright axis. The profile runs from bottom to top as [radius, height]. smooth rounds its steps. */
  lathe(x: number, z: number, profile: readonly (readonly [number, number])[], p: Paint, sides: number, smooth = false): this {
    const slopes = profile.slice(1).map(([r1, y1], k) => {
      const [r0, y0] = profile[k]!;
      return unit([y1 - y0, r0 - r1, 0]);
    });
    const [y0, y1] = [profile[0]![1], profile[profile.length - 1]![1]];
    const ring = (k: number, s: V3): number[] => {
      const [r, y] = profile[k]!;
      return Array.from({ length: sides + 1 }, (_, i) => {
        const a = (-i / sides) * Math.PI * 2;
        return this.vertex([x + Math.cos(a) * r, y, z + Math.sin(a) * r], [Math.cos(a) * s[0], s[1], Math.sin(a) * s[0]], i / sides, y1 > y0 ? (y1 - y) / (y1 - y0) : 0.5, p);
      });
    };
    for (let k = 0; k + 1 < profile.length; k++) {
      const s = slopes[k]!;
      const mean = (o: V3 | undefined): V3 => (smooth && o ? unit([s[0] + o[0], s[1] + o[1], 0]) : s);
      const low = ring(k, mean(slopes[k - 1]));
      const high = ring(k + 1, mean(slopes[k + 1]));
      for (let i = 0; i < sides; i++) {
        if (profile[k]![0] > 0) this.index.push(low[i]!, low[i + 1]!, high[i + 1]!);
        if (profile[k + 1]![0] > 0) this.index.push(low[i]!, high[i + 1]!, high[i]!);
      }
    }
    return this;
  }

  /** Flat slab from an outline that runs clockwise seen from above. Its top shows the cell from edge to edge. */
  slab(outline: readonly (readonly [number, number])[], y0: number, y1: number, half: number, top: Paint, rim: Paint): this {
    const flat = (y: number, n: V3, p: Paint): number[] => {
      const at = (x: number, z: number): number => this.vertex([x, y, z], n, 0.5 + x / (2 * half), 0.5 + z / (2 * half), p);
      return [at(0, 0), ...outline.map(([x, z]) => at(x, z))];
    };
    const [up, down] = [flat(y1, [0, 1, 0], top), flat(y0, [0, -1, 0], rim)];
    const n = outline.length;
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      this.index.push(up[0]!, up[k + 1]!, up[i + 1]!, down[0]!, down[i + 1]!, down[k + 1]!);
      const [a, b] = [outline[i]!, outline[k]!];
      this.quad([b[0], y0, b[1]], [a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]], rim);
    }
    return this;
  }

  /** Round bar through all points, closed at both ends. */
  rod(points: readonly V3[], radius: number, p: Paint, sides = 6): this {
    let side: V3 | null = null;
    let last: number[] | null = null;
    points.forEach((q, k) => {
      const dir = unit(sub(points[Math.min(points.length - 1, k + 1)]!, points[Math.max(0, k - 1)]!));
      const w: V3 = unit(cross(dir, side ?? (Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])));
      const u: V3 = unit(cross(w, dir));
      side = u;
      const out = (a: number): V3 => [u[0] * Math.cos(a) + w[0] * Math.sin(a), u[1] * Math.cos(a) + w[1] * Math.sin(a), u[2] * Math.cos(a) + w[2] * Math.sin(a)];
      const on = (n: V3, normal: V3): number => this.vertex([q[0] + n[0] * radius, q[1] + n[1] * radius, q[2] + n[2] * radius], normal, 0.5, 0.5, p);
      const ring = Array.from({ length: sides + 1 }, (_, i) => { const n = out((i / sides) * Math.PI * 2); return on(n, n); });
      if (last) for (let i = 0; i < sides; i++) this.index.push(last[i]!, last[i + 1]!, ring[i + 1]!, last[i]!, ring[i + 1]!, ring[i]!);
      last = ring;
      if (k > 0 && k < points.length - 1) return;
      const e = k === 0 ? -1 : 1;
      const cap = Array.from({ length: sides }, (_, i) => on(out((i / sides) * Math.PI * 2 * e), [dir[0] * e, dir[1] * e, dir[2] * e]));
      for (let i = 1; i + 1 < sides; i++) this.index.push(cap[0]!, cap[i]!, cap[i + 1]!);
    });
    return this;
  }

  /** A leaf that can be seen from both sides: from its stalk to its tip, w across. */
  leaf(from: V3, to: V3, w: V3, p: Paint): this {
    const mid = (k: number, e: number): V3 => [from[0] + (to[0] - from[0]) * k + w[0] * e, from[1] + (to[1] - from[1]) * k + w[1] * e, from[2] + (to[2] - from[2]) * k + w[2] * e];
    const [l, r] = [mid(0.55, -1), mid(0.55, 1)];
    for (const [a, b] of [[l, r], [r, l]] as const) {
      const n = unit(cross(sub(b, from), sub(to, from)));
      const i = this.vertex(from, n, 0.5, 1, p, 0.72);
      this.vertex(b, n, 1, 0.45, p);
      this.vertex(to, n, 0.5, 0, p);
      this.vertex(a, n, 0, 0.45, p);
      this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    return this;
  }

  finish(name: string): BufferGeometry {
    const g = new BufferGeometry();
    g.name = 'anam_cafe_patios.' + name;
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.colour), 3));
    g.setAttribute('aSurface', new BufferAttribute(new Float32Array(this.surface), 3));
    g.setIndex(this.index);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const STEEL: Paint = { colour: 0x24272b, rough: 0.46, metal: 0.55, wet: 0.5 };
const RUBBER: Paint = { colour: 0x141516, rough: 0.9, metal: 0, wet: 0.2 };
const BRASS: Paint = { colour: 0xb98d45, rough: 0.32, metal: 0.8, wet: 0.4 };
const CHINA: Paint = { colour: 0xf4efe6, rough: 0.24, metal: 0, wet: 0.3 };
const painted = (cell: Rect, rough: number, wet: number, colour = 0xffffff): Paint => ({ colour, rough, metal: 0, wet, cell });
const EDGE_WOOD = painted(CELLS.slat, 0.55, 0.8, 0xd8d0c6);
const EDGE_STONE: Paint = { colour: 0xe4dccd, rough: 0.4, metal: 0, wet: 0.8 };

/** Clockwise seen from above. */
const circle = (r: number, n: number): [number, number][] => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r]; });
function roundedSquare(half: number, r: number, steps: number): [number, number][] {
  const out: [number, number][] = [];
  for (let c = 0; c < 4; c++) for (let i = 0; i <= steps; i++) {
    const a = ((c + i / steps) * Math.PI) / 2;
    const [sx, sz] = [c === 0 || c === 3 ? 1 : -1, c < 2 ? 1 : -1];
    out.push([sx * (half - r) + Math.cos(a) * r, sz * (half - r) + Math.sin(a) * r]);
  }
  return out;
}

/** Oak top on a dark steel pedestal with four curved feet. */
export function buildRoundTable(): BufferGeometry {
  const s = new Shape();
  const top = TABLE_TOP_M;
  s.slab(circle(TOP_R_M, 32), top - 0.028, top, TOP_R_M, painted(CELLS.wood, 0.5, 1), EDGE_WOOD);
  s.lathe(0, 0, [[TOP_R_M - 0.016, top - 0.04], [TOP_R_M - 0.016, top - 0.028]], STEEL, 32);
  s.lathe(0, 0, [[0.03, 0.09], [0.034, 0.13], [0.022, 0.17], [0.022, 0.6], [0.034, 0.64], [0.034, 0.67], [0.13, top - 0.03]], STEEL, 14);
  for (let i = 0; i < 4; i++) {
    const a = ((i + 0.5) * Math.PI) / 2;
    const at = (r: number, y: number): V3 => [Math.cos(a) * r, y, Math.sin(a) * r];
    s.rod([at(0.015, 0.15), at(0.08, 0.128), at(0.16, 0.06), at(0.225, 0.026)], 0.014, STEEL, 8);
    s.lathe(Math.cos(a) * 0.225, Math.sin(a) * 0.225, [[0.022, -FOOT_M], [0.022, 0.014], [0.012, 0.022]], RUBBER, 10);
  }
  return s.finish('table_round');
}

/** Terrazzo top with rounded corners on four slim legs and a crossed stay. */
export function buildSquareTable(): BufferGeometry {
  const s = new Shape();
  const top = TABLE_TOP_M;
  const half = TOP_R_M - 0.01;
  s.slab(roundedSquare(half, 0.045, 5), top - 0.03, top, half, painted(CELLS.terrazzo, 0.34, 1), EDGE_STONE);
  // Legs stand far enough inside that the pot has room behind a corner of the top.
  const foot = half - 0.09;
  const f = half - 0.095;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    s.rod([[a * foot, 0.004, b * foot], [a * f, top - 0.034, b * f]], 0.0125, STEEL, 8);
    s.lathe(a * foot, b * foot, [[0.017, -FOOT_M], [0.017, 0.016], [0.0125, 0.02]], RUBBER, 8);
  }
  for (const e of [-1, 1]) {
    s.box(-f - 0.01, f + 0.01, top - 0.052, top - 0.03, e * f - 0.01, e * f + 0.01, STEEL);
    s.box(e * f - 0.01, e * f + 0.01, top - 0.052, top - 0.03, -f + 0.01, f - 0.01, STEEL);
  }
  const low = foot - 0.002;
  s.rod([[-low, 0.2, -low], [low, 0.2, low]], 0.008, STEEL, 6);
  s.rod([[low, 0.212, -low], [-low, 0.212, low]], 0.008, STEEL, 6);
  return s.finish('table_square');
}

/** Folding bistro chair of steel tube with wooden slats. It looks towards +z. The slats take the tint of the instance. */
export function buildChair(): BufferGeometry {
  const s = new Shape();
  const wood = painted(CELLS.slat, 0.56, 0.9);
  const seat = 0.45;
  for (const e of [-1, 1]) {
    // Front leg, and the back leg that goes on as the post of the back.
    s.rod([[e * 0.19, 0.004, 0.18], [e * 0.175, seat - 0.02, 0.15]], 0.0105, STEEL, 7);
    s.rod([[e * 0.19, 0.004, -0.2], [e * 0.178, seat - 0.02, -0.165], [e * 0.174, 0.62, -0.19], [e * 0.168, 0.85, -0.235]], 0.0105, STEEL, 7);
    s.rod([[e * 0.176, seat - 0.022, -0.17], [e * 0.176, seat - 0.022, 0.16]], 0.009, STEEL, 6);
    s.rod([[e * 0.1845, 0.17, -0.183], [e * 0.1845, 0.17, 0.168]], 0.007, STEEL, 6);
    for (const z of [0.18, -0.2]) s.lathe(e * 0.19, z, [[0.014, -FOOT_M], [0.014, 0.016], [0.0105, 0.02]], RUBBER, 8);
  }
  for (const z of [-0.17, 0.155]) s.rod([[-0.176, seat - 0.022, z], [0.176, seat - 0.022, z]], 0.009, STEEL, 6);
  s.rod([[-0.1845, 0.17, -0.02], [0.1845, 0.17, -0.02]], 0.007, STEEL, 6);
  for (let i = 0; i < 5; i++) {
    const z = -0.166 + i * 0.083;
    s.box(-0.195, 0.195, seat - 0.013, seat + 0.003, z - 0.036, z + 0.036, wood);
  }
  // Three slats that follow the lean of the posts.
  for (const y of [0.585, 0.69, 0.795]) {
    const z = y < 0.62 ? -0.165 - ((y - 0.43) / 0.19) * 0.025 : -0.19 - ((y - 0.62) / 0.23) * 0.045;
    const lean = Math.atan2(0.045, 0.23);
    const [sin, cos] = [Math.sin(lean), Math.cos(lean)];
    s.move = ([a, b, c]) => [a, y + b * cos + c * sin, z - b * sin + c * cos];
    s.box(-0.185, 0.185, -0.035, 0.035, 0.011, 0.025, wood);
  }
  s.move = SAME;
  return s.finish('chair');
}

/** Cordless lamp, latte, iced americano and strawberry cake on the table, and a terracotta pot with a small olive beside the right chair. */
export function buildSetting(): BufferGeometry {
  const s = new Shape();
  const y = TABLE_TOP_M;
  const lift = (dx: number, dz: number, turn = 0): Move => {
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    return ([a, b, c]) => [dx + a * cos + c * sin, y + b, dz - a * sin + c * cos];
  };

  // Lamp: weighted foot, stem, and a shade like a mushroom cap that is open below.
  s.move = lift(0, LAMP_V_M);
  s.lathe(0, 0, [[0.05, 0], [0.05, 0.01], [0.044, 0.016], [0.01, 0.02]], BRASS, 20);
  s.lathe(0, 0, [[0.0065, 0.018], [0.0065, 0.205]], BRASS, 8);
  const glass = painted(CELLS.shade, 0.6, 0);
  s.lathe(0, 0, [[0.078, 0.158], [0.077, 0.172], [0.068, 0.196], [0.05, 0.215], [0.026, 0.227], [0, 0.23]], glass, 24, true);
  s.lathe(0, 0, [[0, 0.166], [0.078, 0.158]].map(([r, h]) => [r!, h!] as const), glass, 24);
  s.lathe(0, 0, [[0.009, 0.227], [0.009, 0.238], [0, 0.241]], BRASS, 8);

  // Latte with a saucer and a handle.
  s.move = lift(-0.158, 0.052, 0.5);
  s.lathe(0, 0, [[0.042, 0], [0.066, 0.009], [0.07, 0.012], [0.05, 0.009], [0, 0.008]], CHINA, 22);
  s.lathe(0, 0, [[0.021, 0.009], [0.031, 0.02], [0.038, 0.042], [0.04, 0.06], [0.036, 0.06], [0.035, 0.052]], CHINA, 20);
  s.slab(circle(0.0355, 20), 0.045, 0.053, 0.0355, painted(CELLS.latte, 0.3, 0.2), CHINA);
  s.rod([[0.036, 0.052, 0], [0.056, 0.05, 0], [0.058, 0.032, 0], [0.034, 0.024, 0]], 0.0042, CHINA, 6);
  s.rod([[-0.012, 0.014, 0.056], [0.048, 0.015, 0.045]], 0.0026, BRASS, 5);

  // Iced americano in a clear cup with a straw.
  s.move = lift(0.172, -0.055);
  s.lathe(0, 0, [[0.029, 0], [0.037, 0.115]], painted(CELLS.iced, 0.14, 0.3), 20);
  s.lathe(0, 0, [[0.037, 0.115], [0.04, 0.117], [0.04, 0.121], [0.034, 0.128], [0, 0.128]], { colour: 0xe9e6df, rough: 0.2, metal: 0, wet: 0.3 }, 20);
  s.rod([[0.004, 0.12, 0], [0.013, 0.185, 0.004]], 0.0036, { colour: 0x8f1230, rough: 0.4, metal: 0, wet: 0.2 }, 6);

  // Strawberry cake on a plate, with a fork.
  s.move = lift(0.085, 0.142, -0.5);
  s.lathe(0, 0, [[0.045, 0], [0.078, 0.008], [0.082, 0.012], [0.056, 0.0085], [0, 0.0075]], CHINA, 24);
  const [a, b, c]: readonly (readonly [number, number])[] = [[-0.052, 0], [0.036, 0.034], [0.036, -0.034]];
  const [low, high] = [0.0085, 0.06];
  const side = painted(CELLS.cakeSide, 0.75, 0);
  const wall = (p: readonly [number, number], q: readonly [number, number]): void => { s.quad([p[0], low, p[1]], [q[0], low, q[1]], [q[0], high, q[1]], [p[0], high, p[1]], side); };
  wall(a!, b!);
  wall(b!, c!);
  wall(c!, a!);
  const icing = painted(CELLS.cakeTop, 0.5, 0.2);
  s.quad([a![0], high, a![1]], [b![0], high, b![1]], [c![0], high, c![1]], [a![0] + 0.001, high, a![1] - 0.0005], icing);
  s.lathe(0.016, 0, [[0.006, high], [0.0145, high + 0.008], [0.0125, high + 0.017], [0.005, high + 0.026], [0, high + 0.028]], { colour: 0xc81f33, rough: 0.3, metal: 0, wet: 0.3 }, 10, true);
  s.lathe(0.016, 0, [[0.009, high + 0.0225], [0, high + 0.031]], { colour: 0x4f7f34, rough: 0.6, metal: 0, wet: 0 }, 5);
  s.rod([[-0.02, 0.0145, 0.056], [0.05, 0.0165, 0.05]], 0.0024, BRASS, 5);

  // Terracotta pot on its dish, with an olive shoot.
  s.move = ([px, py, pz]) => [px + POT_U_M, py, pz + POT_V_M];
  const clay = painted(CELLS.clay, 0.86, 0.7);
  const r = POT_R_M;
  s.lathe(0, 0, [[r * 0.86, -FOOT_M], [r * 0.95, 0.018], [r * 0.88, 0.02], [r * 0.7, 0.012]], clay, 18);
  s.lathe(0, 0, [[r * 0.66, 0.012], [r * 0.9, 0.17]], clay, 18);
  s.lathe(0, 0, [[r * 0.9, 0.165], [r, 0.167], [r, 0.205], [r * 0.88, 0.207], [r * 0.86, 0.19]], clay, 18);
  s.slab(circle(r * 0.865, 18), 0.186, 0.192, r * 0.865, painted(CELLS.soil, 0.95, 0.3), RUBBER);
  const bark: Paint = { colour: 0x6b5a44, rough: 0.9, metal: 0, wet: 0.2 };
  const green = painted(CELLS.leaf, 0.62, 0.3);
  const stems: readonly (readonly V3[])[] = [
    [[0, 0.185, 0], [0.006, 0.32, -0.004], [-0.006, 0.47, 0.006]],
    [[0.012, 0.185, 0.012], [0.04, 0.3, 0.02], [0.056, 0.41, 0.026]],
    [[-0.014, 0.185, -0.006], [-0.042, 0.29, -0.022], [-0.058, 0.39, -0.026]],
    [[0, 0.185, -0.014], [0.014, 0.28, -0.046], [0.012, 0.37, -0.062]],
  ];
  stems.forEach((stem, n) => {
    s.rod(stem, 0.0032, bark, 5);
    const leaves = n === 0 ? 17 : 12;
    for (let i = 0; i < leaves; i++) {
      const t = 0.24 + (0.76 * i) / (leaves - 1);
      const k = t < 0.5 ? 0 : 1;
      const f = t < 0.5 ? t * 2 : t * 2 - 1;
      const [p, q] = [stem[k]!, stem[k + 1]!];
      const from: V3 = [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
      const turn = i * 2.39996 + n * 1.3;
      const long = 0.052 - 0.016 * t;
      // Leaves of the outer shoots stay above the rim, those at the tip point up.
      const rise = 0.35 + 0.75 * t;
      const out: V3 = unit([Math.cos(turn), rise, Math.sin(turn)]);
      s.leaf(from, [from[0] + out[0] * long, from[1] + out[1] * long, from[2] + out[2] * long], [-Math.sin(turn) * 0.0095, 0, Math.cos(turn) * 0.0095], green);
    }
  });
  s.move = SAME;
  return s.finish('setting');
}
