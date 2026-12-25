/**
 * The six shapes of skyline_craft in metres. The origin lies on the roof slab in the middle of the item, +y is up.
 * Colours are stored per vertex, so concrete and steel each need one material.
 */
import { BufferGeometry, Color, Float32BufferAttribute } from 'three/webgpu';
import { EDGE_IN, EDGE_OUT } from './layout.ts';
import type { RoofKind } from './layout.ts';

type V = readonly [number, number, number];
const CONCRETE = 0xc3beb3, CONCRETE_LIGHT = 0xd6d1c6, STAIN = 0x9a958a, MEMBRANE = 0x5f9a78, DOOR = 0x5f7a74, DARK = 0x33383b, STEEL = 0xc3c9cc, GALVANISED = 0xaab1b4, CASING = 0xd8d9d4, FILL = 0x7f8a8c, STAINLESS = 0xd3dade, SEAM = 0x9fa8ad, BRASS = 0x4d6f8f, LENS = 0xc4170f;

class Mould {
  private readonly p: number[] = []; private readonly n: number[] = []; private readonly c: number[] = []; private readonly t: number[] = []; private readonly index: number[] = [];
  private readonly tone = new Color();
  /** 1 for faces that shine at night. */ glow = 0;

  private vertex(v: V, n: V, hex: number): number {
    this.tone.setHex(hex); this.p.push(...v); this.n.push(...n); this.c.push(this.tone.r, this.tone.g, this.tone.b); this.t.push(this.glow ? 0.75 : 0.25, 0.5);
    return this.p.length / 3 - 1;
  }
  /** Corners run counter-clockwise as seen from the front. */
  quad(a: V, b: V, c: V, d: V, hex: number): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2]), m: V = [n[0] / l, n[1] / l, n[2] / l];
    const i = [a, b, c, d].map((q) => this.vertex(q, m, hex)); this.index.push(i[0], i[1], i[2], i[0], i[2], i[3]);
  }
  /** skip: x X z Z y Y leave out the faces at the low and high end of an axis. The underside is left out unless it is asked for. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, hex: number, skip = 'y'): void {
    if (!skip.includes('Z')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], hex);
    if (!skip.includes('z')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], hex);
    if (!skip.includes('X')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], hex);
    if (!skip.includes('x')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], hex);
    if (!skip.includes('Y')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], hex);
    if (!skip.includes('y')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], hex);
  }
  /** Upright round body; profile is [radius, height] from bottom to top. */
  lathe(x: number, z: number, profile: readonly (readonly [number, number])[], sides: number, hex: number): void {
    for (let i = 1; i < profile.length; i++) {
      const [r0, y0] = profile[i - 1], [r1, y1] = profile[i], l = Math.hypot(r1 - r0, y1 - y0), ny = (r0 - r1) / l, nr = (y1 - y0) / l, first = this.p.length / 3;
      for (let k = 0; k <= sides; k++) { const a = (k / sides) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a); this.vertex([x + s * r0, y0, z + c * r0], [s * nr, ny, c * nr], hex); this.vertex([x + s * r1, y1, z + c * r1], [s * nr, ny, c * nr], hex); }
      for (let k = 0; k < sides; k++) { const a = first + k * 2; if (r0 > 0) this.index.push(a, a + 2, a + 1); if (r1 > 0) this.index.push(a + 1, a + 2, a + 3); }
    }
  }
  finish(): BufferGeometry {
    const g = new BufferGeometry();
    for (const [name, list, size] of [['position', this.p, 3], ['normal', this.n, 3], ['color', this.c, 3], ['uv', this.t, 2]] as const) g.setAttribute(name, new Float32BufferAttribute(list, size));
    g.setIndex(this.index); g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}

/** Stair house of 3.3 by 3.6 m with the lift machine room on top. It is just large enough to enclose the stair head of the city. */
function penthouse(): BufferGeometry {
  const m = new Mould(), W = 1.65, D = 1.8, H = 2.85;
  m.box(-W, W, 0, H, -D, D, CONCRETE, 'yY'); m.box(-W - 0.035, W + 0.035, 0, 0.32, -D - 0.035, D + 0.035, MEMBRANE); // the waterproofing climbs the foot of the walls
  m.box(-W - 0.12, W + 0.12, H, H + 0.16, -D - 0.12, D + 0.12, CONCRETE_LIGHT, '');
  // Steel door below a small canopy, wall lamp, window of the stairs.
  m.box(-0.62, 0.42, 0.12, 2.2, D, D + 0.03, STAIN, 'yz'); m.box(-0.54, 0.34, 0.14, 2.12, D, D + 0.055, DOOR, 'yz'); m.box(0.2, 0.26, 1.02, 1.2, D + 0.055, D + 0.1, STEEL, 'z'); m.box(-0.8, 0.6, 2.36, 2.46, D, D + 0.12, CONCRETE_LIGHT, 'z');
  m.box(0.8, 1.35, 1.35, 2.1, D, D + 0.03, STEEL, 'z'); m.box(0.86, 1.29, 1.41, 2.04, D, D + 0.036, DARK, 'z');
  // Rain has drawn lines below the roof slab.
  for (const [z, l] of [[-1.2, 0.9], [-0.35, 0.55], [0.8, 1.15]] as const) for (const s of [-1, 1]) m.box(s * W - (s < 0 ? 0.006 : 0), s * W + (s > 0 ? 0.006 : 0), H - l, H, z, z + 0.16, STAIN, s < 0 ? 'yYXzZ' : 'yYxzZ');
  // Machine room with louvres on two sides, reached by a ladder.
  const y = H + 0.16, x0 = -1.2, x1 = 0.75, z0 = -1.35, z1 = 0.75, top = 4.2;
  m.box(x0, x1, y, top, z0, z1, CONCRETE, 'yY'); m.box(x0 - 0.1, x1 + 0.1, top, top + 0.13, z0 - 0.1, z1 + 0.1, CONCRETE_LIGHT, '');
  m.box(-0.85, 0.4, y + 0.3, y + 0.95, z1, z1 + 0.02, DARK, 'z'); for (let i = 0; i < 4; i++) m.box(-0.85, 0.4, y + 0.34 + i * 0.16, y + 0.42 + i * 0.16, z1 + 0.02, z1 + 0.07, GALVANISED, 'z');
  m.box(x1, x1 + 0.02, y + 0.3, y + 0.95, -0.95, 0.35, DARK, 'x'); for (let i = 0; i < 4; i++) m.box(x1 + 0.02, x1 + 0.07, y + 0.34 + i * 0.16, y + 0.42 + i * 0.16, -0.95, 0.35, GALVANISED, 'x');
  for (const z of [-1.35, -0.98]) m.box(W + 0.03, W + 0.07, 0.4, H + 0.75, z, z + 0.04, STEEL); for (let v = 0.7; v < H + 0.7; v += 0.42) m.box(W + 0.035, W + 0.065, v, v + 0.03, -1.31, -0.98, STEEL, 'yzZ');
  return m.finish();
}

/** Air handling unit on rails with two fans, and a metal duct that runs along the roof and bends down into it. */
function hvac(): BufferGeometry {
  const m = new Mould(), x0 = -2.35, x1 = 0.55, D = 0.95, y0 = 0.3, y1 = 1.95;
  for (const z of [-0.7, 0.55]) m.box(x0 + 0.1, x1 - 0.1, 0, y0, z, z + 0.15, DARK);
  m.box(x0, x1, y0, y1, -D, D, CASING, ''); m.box(x0 - 0.03, x1 + 0.03, y1, y1 + 0.06, -D - 0.03, D + 0.03, GALVANISED);
  for (const s of [-1, 1]) {
    const a = s < 0 ? -D - 0.02 : D, b = a + 0.02, skip = s < 0 ? 'yZ' : 'yz';
    m.box(x0 + 0.15, x0 + 1.5, 0.55, 1.7, a, b, DARK, skip); for (let i = 0; i < 6; i++) m.box(x0 + 0.15, x0 + 1.5, 0.6 + i * 0.19, 0.69 + i * 0.19, s < 0 ? a - 0.05 : b, s < 0 ? a : b + 0.05, STEEL, skip);
    m.box(x0 + 1.68, x0 + 1.7, y0, y1, a, b, SEAM, skip); m.box(x0 + 1.85, x0 + 2.65, 0.5, 1.75, a, b, STEEL, skip);
  }
  for (const x of [x0 + 0.8, x0 + 2.05]) { m.lathe(x, 0, [[0.62, y1 + 0.06], [0.62, y1 + 0.34], [0.54, y1 + 0.34], [0.54, y1 + 0.2]], 14, GALVANISED); m.lathe(x, 0, [[0.55, y1 + 0.2], [0.16, y1 + 0.24], [0, y1 + 0.27]], 14, DARK); }
  // Duct: out of the end wall, flanges at the joints, elbow, down through a kerb.
  const Z = 0.38; m.box(x1, 1.75, 0.95, 1.6, -Z, Z, GALVANISED, 'xX'); m.box(1.75, 2.25, 0.2, 1.6, -Z, Z, GALVANISED, 'y'); m.box(1.66, 2.34, 0, 0.22, -Z - 0.09, Z + 0.09, CONCRETE);
  for (const x of [0.6, 1.2]) m.box(x, x + 0.05, 0.9, 1.65, -Z - 0.05, Z + 0.05, STEEL, ''); m.box(1.7, 2.3, 0.75, 0.8, -Z - 0.05, Z + 0.05, STEEL, ''); m.box(1.2, 1.27, 0, 0.95, -0.05, 0.05, DARK);
  return m.finish();
}

/** Square cooling tower: basin on legs, air inlets on all sides, fan stack on top and two pipes. */
function coolingTower(): BufferGeometry {
  const m = new Mould(), W = 1.08;
  for (const x of [-0.95, 0.83]) for (const z of [-0.95, 0.83]) m.box(x, x + 0.12, 0, 0.45, z, z + 0.12, DARK);
  m.box(-W - 0.08, W + 0.08, 0.45, 0.8, -W - 0.08, W + 0.08, CASING, ''); m.box(-W + 0.08, W - 0.08, 0.8, 1.6, -W + 0.08, W - 0.08, FILL, 'yY'); m.box(-W, W, 1.6, 2.5, -W, W, CASING, '');
  for (const x of [-W, W - 0.1]) for (const z of [-W, W - 0.1]) m.box(x, x + 0.1, 0.8, 1.6, z, z + 0.1, CASING, 'yY');
  for (let i = 0; i < 4; i++) { const y = 0.9 + i * 0.19; for (const s of [-1, 1]) { const a = s < 0 ? -W : W - 0.08, b = a + 0.08; m.box(-W + 0.1, W - 0.1, y, y + 0.05, a, b, STEEL, 'xX'); m.box(a, b, y, y + 0.05, -W + 0.1, W - 0.1, STEEL, 'zZ'); } }
  m.box(-W - 0.02, W + 0.02, 2.02, 2.07, -W - 0.02, W + 0.02, SEAM, '');
  m.lathe(0, 0, [[0.98, 2.5], [0.84, 2.75], [0.84, 3.15], [0.9, 3.25], [0.76, 3.25], [0.76, 2.95]], 18, CASING); m.lathe(0, 0, [[0.77, 2.95], [0.2, 3], [0.2, 3.1], [0, 3.12]], 18, DARK);
  for (const z of [-0.4, 0.25]) { m.lathe(W + 0.13, z, [[0.075, 0], [0.075, z < 0 ? 0.62 : 2.2], [0, z < 0 ? 0.62 : 2.2]], 8, BRASS); m.box(W - 0.02, W + 0.13, z < 0 ? 0.5 : 2.08, z < 0 ? 0.62 : 2.2, z - 0.06, z + 0.06, BRASS, 'xX'); }
  return m.finish();
}

/** Round stainless steel tank with ribs and a low cone, wide enough to enclose the painted tank of the city. */
function waterTank(): BufferGeometry {
  const m = new Mould(), R = 1.08, n = 20;
  m.lathe(0, 0, [[1.16, 0], [1.16, 0.14], [R, 0.14]], n, CONCRETE);
  m.lathe(0, 0, [[R, 0.14], [R, 2.3], [0.34, 2.56], [0.34, 2.66], [0, 2.7]], n, STAINLESS);
  for (const y of [0.55, 1.1, 1.65, 2.2]) m.lathe(0, 0, [[R, y - 0.04], [R + 0.03, y], [R, y + 0.04]], n, SEAM);
  for (const x of [-0.18, 0.14]) m.box(x, x + 0.04, 0.14, 2.45, R + 0.06, R + 0.1, STEEL); for (let y = 0.4; y < 2.4; y += 0.36) m.box(-0.14, 0.14, y, y + 0.03, R + 0.065, R + 0.095, STEEL, 'yxX');
  m.lathe(-0.86, -0.78, [[0.045, 0], [0.045, 2.2], [0, 2.2]], 6, BRASS);
  return m.finish();
}

/** One metre of roof edge, stretched along x to the length of its piece: waterproof upstand and guard rail. +z looks over the wall. */
function roofEdge(): BufferGeometry {
  const m = new Mould(), mid = (EDGE_IN + EDGE_OUT) / 2, back = mid - EDGE_IN, line = mid - 0.1;
  m.box(-0.5, 0.5, 0, 0.93, back, back + 0.1, MEMBRANE, 'yxXZ');
  for (const y of [1.28, 1.56]) m.box(-0.5, 0.5, y, y + 0.04, line - 0.02, line + 0.02, STEEL, 'xX');
  // Posts are narrow here because a piece is stretched up to six times.
  for (let i = 0; i < 4; i++) { const x = -0.375 + i * 0.25; m.box(x - 0.004, x + 0.004, 0.98, 1.57, line - 0.02, line + 0.02, STEEL, 'yY'); }
  return m.finish();
}

/** Obstacle light: mast that lifts a red lens above the parapet. Only the lens glows. */
function beacon(): BufferGeometry {
  const m = new Mould();
  m.box(-0.2, 0.2, 0, 0.1, -0.2, 0.2, CONCRETE); m.lathe(0, 0, [[0.05, 0.1], [0.05, 1.95]], 8, GALVANISED); m.box(0.05, 0.17, 1.05, 1.4, -0.08, 0.08, DARK, 'x');
  m.lathe(0, 0, [[0.05, 1.95], [0.21, 1.97], [0.21, 2.05], [0.17, 2.05]], 12, DARK);
  m.glow = 1; m.lathe(0, 0, [[0.18, 2.05], [0.19, 2.3], [0.13, 2.44], [0, 2.49]], 12, LENS); m.glow = 0;
  return m.finish();
}

export const SHAPES: Readonly<Record<RoofKind, () => BufferGeometry>> = { penthouse, hvac, cooling_tower: coolingTower, water_tank: waterTank, roof_edge: roofEdge, beacon };
