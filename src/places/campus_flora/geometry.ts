/**
 * Procedural geometry of `campus_flora`. All parts share one atlas and one material, so each kind is one draw call.
 * Every shape stands with its foot at y = 0; stone reaches below that, so a slope never shows a gap.
 */
import { BufferAttribute, BufferGeometry, Color, IcosahedronGeometry } from 'three/webgpu';
import { cellUv, seededRandom } from './textures.ts';
import type { CellName } from './textures.ts';

type V3 = readonly [number, number, number];

/** How far stone continues below the ground, metres. */
export const SKIRT_M = 0.45;
export const KERB_HEIGHT_M = 0.42;
export const TRELLIS_HEIGHT_M = 3.1;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

class FloraBuilder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly colour: number[] = [];
  private readonly index: number[] = [];
  private readonly tmp = new Color();

  vertex(p: V3, n: V3, u: number, v: number, tint: number, light: number): number {
    this.tmp.setHex(tint).multiplyScalar(light);
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.colour.push(this.tmp.r, this.tmp.g, this.tmp.b);
    return this.position.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  /** Corners run counter-clockwise as seen from outside; light holds one value per corner. */
  quad(corners: readonly [V3, V3, V3, V3], cell: CellName, tint: number, light: readonly number[], span: readonly [number, number] = [1, 1], normal?: V3): void {
    const [u0, v0, u1, v1] = cellUv(cell);
    const n = normal ?? unit(cross(sub(corners[1], corners[0]), sub(corners[3], corners[0])));
    const du = (u1 - u0) * Math.min(1, span[0]);
    const dv = (v1 - v0) * Math.min(1, span[1]);
    const at = [[u0, v0], [u0 + du, v0], [u0 + du, v0 + dv], [u0, v0 + dv]] as const;
    const i = corners.map((p, k) => this.vertex(p, n, at[k]![0], at[k]![1], tint, light[k]!));
    this.triangle(i[0]!, i[1]!, i[2]!);
    this.triangle(i[0]!, i[2]!, i[3]!);
  }

  /** Axis-aligned block. Sides darken towards low, which stands in for the shadow that decoration does not cast. */
  block(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, cell: CellName, tint: number, faces = 'xXzZY', low = 0.62): void {
    const w = x1 - x0;
    const h = y1 - y0;
    const d = z1 - z0;
    const side = [low, low, 1, 1];
    const M = 1.2;
    if (faces.includes('Z')) this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], cell, tint, side, [w / M, h / M]);
    if (faces.includes('z')) this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], cell, tint, side, [w / M, h / M]);
    if (faces.includes('X')) this.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], cell, tint, side, [d / M, h / M]);
    if (faces.includes('x')) this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], cell, tint, side, [d / M, h / M]);
    if (faces.includes('Y')) this.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], cell, tint, [1, 1, 1, 1], [w / M, d / M]);
  }

  /** Leaf card from its lower edge. Both faces share a normal that leans up, as leaves let light through. */
  card(foot: V3, side: V3, up: V3, width: number, height: number, cell: CellName, tint: number, light: number, both = true, normal?: V3): void {
    const s = unit(side);
    const u = unit(up);
    const flat = unit(cross(s, u));
    const n = normal ?? unit([flat[0] * 0.35, 1, flat[2] * 0.35]);
    const P = (a: number, b: number): V3 => [
      foot[0] + s[0] * a * width + u[0] * b * height,
      foot[1] + s[1] * a * width + u[1] * b * height,
      foot[2] + s[2] * a * width + u[2] * b * height,
    ];
    const [u0, v0, u1, v1] = cellUv(cell);
    const i = ([[-0.5, 0, u0, v0], [0.5, 0, u1, v0], [0.5, 1, u1, v1], [-0.5, 1, u0, v1]] as const).map(
      ([a, b, tu, tv]) => this.vertex(P(a, b), n, tu, tv, tint, light * (b === 0 ? 0.72 : 1)),
    );
    this.triangle(i[0]!, i[1]!, i[2]!);
    this.triangle(i[0]!, i[2]!, i[3]!);
    if (both) {
      this.triangle(i[0]!, i[2]!, i[1]!);
      this.triangle(i[0]!, i[3]!, i[2]!);
    }
  }

  finish(name: string): BufferGeometry {
    const g = new BufferGeometry();
    g.name = `campus_flora.${name}`;
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.colour), 3));
    g.setIndex(this.index);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const GRANITE = 0xffffff;
const GRANITE_DARK = 0xd8d4cc;

/** 2.4 x 1.1 m bed: granite kerb with a rounded-off coping course, filled with soil. */
export function buildPlanterKerb(): BufferGeometry {
  const b = new FloraBuilder();
  const W = 1.2;
  const D = 0.55;
  const T = 0.15;
  const H = KERB_HEIGHT_M;
  const lip = 0.025;
  // Body, set back a little below the coping.
  b.block(-W + lip, W - lip, -SKIRT_M, H - 0.1, -D + lip, D - lip, 'granite', GRANITE_DARK, 'xXzZ', 0.5);
  // Coping: outer and inner faces and the top of four stones.
  for (const e of [-1, 1] as const) {
    const z0 = e < 0 ? -D : D - T;
    b.block(-W, W, H - 0.1, H, z0, z0 + T, 'granite', GRANITE, 'xXzZY', 0.86);
    const x0 = e < 0 ? -W : W - T;
    b.block(x0, x0 + T, H - 0.1, H, -D + T, D - T, 'granite', GRANITE, 'xXY', 0.86);
  }
  const y = H - 0.06;
  b.quad([[-W + T, y, D - T], [W - T, y, D - T], [W - T, y, -D + T], [-W + T, y, -D + T]], 'soil', 0xffffff, [0.8, 0.8, 0.8, 0.8]);
  return b.finish('planter_kerb');
}

/** Clipped boxwood along the back of the bed, with sprigs that break its straight edges. */
export function buildBoxwoodHedge(): BufferGeometry {
  const b = new FloraBuilder();
  const r = seededRandom(0x0b0c);
  const W = 1.03;
  const z0 = -0.39;
  const z1 = -0.02;
  const y0 = KERB_HEIGHT_M - 0.07;
  const y1 = KERB_HEIGHT_M + 0.46;
  const nx = 10;
  // One closed strip over front, top and back, its rings slightly uneven like a hedge between two cuts.
  const profile: readonly (readonly [number, number, number])[] = [
    [y0, z1, 0.45],
    [y1 - 0.12, z1 + 0.015, 0.86],
    [y1, z1 - 0.07, 1.05],
    [y1, z0 + 0.07, 1.05],
    [y1 - 0.12, z0 - 0.015, 0.86],
    [y0, z0, 0.45],
  ];
  const normals: readonly V3[] = [[0, 0.1, 1], [0, 0.4, 1], [0, 1, 0.4], [0, 1, -0.4], [0, 0.4, -1], [0, 0.1, -1]];
  const [u0, v0, u1, v1] = cellUv('boxwood');
  const rows: number[][] = [];
  for (let i = 0; i <= nx; i++) {
    const x = -W + (2 * W * i) / nx;
    rows.push(profile.map(([y, z, light], k) => b.vertex(
      [x, y + (k > 0 && k < 5 ? (r() - 0.5) * 0.045 : 0), z + (r() - 0.5) * 0.03],
      unit(normals[k]!),
      i % 2 ? u1 : u0,
      v0 + ((v1 - v0) * (k % 3)) / 2,
      0xffffff,
      light * (0.92 + r() * 0.16),
    )));
  }
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < profile.length - 1; k++) {
      const [a, c, d, e] = [rows[i]![k]!, rows[i + 1]![k]!, rows[i + 1]![k + 1]!, rows[i]![k + 1]!];
      b.triangle(a, c, d);
      b.triangle(a, d, e);
    }
  }
  for (const x of [-W, W]) {
    const c: [V3, V3, V3, V3] = x < 0
      ? [[x, y0, z0], [x, y0, z1], [x, y1 - 0.03, z1 - 0.03], [x, y1 - 0.03, z0 + 0.03]]
      : [[x, y0, z1], [x, y0, z0], [x, y1 - 0.03, z0 + 0.03], [x, y1 - 0.03, z1 - 0.03]];
    b.quad(c, 'boxwood', 0xffffff, [0.6, 0.6, 1.05, 1.05], [0.6, 0.8]);
  }
  for (let i = 0; i < 44; i++) {
    const x = -W + 0.06 + r() * (2 * W - 0.12);
    const front = r() < 0.5;
    const top = r() < 0.6;
    const a = r() * 6.283;
    const s = 0.09 + r() * 0.05;
    if (top) b.card([x, y1 - 0.06, z0 + 0.05 + r() * (z1 - z0 - 0.1)], [Math.cos(a), 0, Math.sin(a)], [r() - 0.5, 1.4, r() - 0.5], s, s, 'boxwoodSprig', 0xffffff, 0.72);
    else b.card([x, y0 + 0.12 + r() * 0.24, front ? z1 : z0], [1, 0, 0], [r() - 0.5, 1, front ? 0.45 : -0.45], s, s, 'boxwoodSprig', 0xffffff, 0.6);
  }
  return b.finish('boxwood_hedge');
}

/** Crimson roses with a lower front row of azaleas in front of the hedge. */
export function buildBedFlowers(): BufferGeometry {
  const b = new FloraBuilder();
  const r = seededRandom(0x0862);
  const y = KERB_HEIGHT_M - 0.07;
  const row = (cell: 'rose' | 'azalea', n: number, z: number, size: number, lift: number): void => {
    for (let i = 0; i < n; i++) {
      const x = -0.92 + (1.84 * (i + 0.5)) / n + (r() - 0.5) * 0.07;
      const pz = z + (r() - 0.5) * 0.05;
      const turn = r() * 3.14;
      const s = size * (0.88 + r() * 0.24);
      for (const q of [0, 1.571]) {
        b.card([x, y, pz], [Math.cos(turn + q), 0, Math.sin(turn + q)], [0, 1, 0], s * 0.92, s * 0.8 + lift, 'leafSprig', 0xffffff, 0.86);
      }
      for (let k = 0; k < 3; k++) {
        const a = turn + (k / 3) * 6.283;
        b.card(
          [x + Math.cos(a) * 0.045, y + lift + s * 0.18, pz + Math.sin(a) * 0.045],
          [-Math.sin(a), 0, Math.cos(a)],
          [Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5],
          s, s, cell, 0xffffff, cell === 'rose' ? 0.8 : 0.85,
        );
      }
    }
  };
  row('rose', 7, 0.1, 0.34, 0.12);
  row('azalea', 8, 0.29, 0.25, 0.02);
  return b.finish('bed_flowers');
}

/** Lattice noise that gives equal points equal values, so faces of a boulder stay closed. */
function dent(p: V3): number {
  const f = (x: number, y: number, z: number): number => Math.sin(x * 2.7 + y * 1.3 + 0.7) * Math.cos(z * 2.3 - y * 1.9 + 1.1);
  return 0.62 * f(p[0], p[1], p[2]) + 0.3 * f(p[2] * 2.2 + 3, p[0] * 2.1, p[1] * 2.4) + 0.12 * f(p[1] * 5, p[2] * 5, p[0] * 5);
}

/** Boulder about 1 m wide and 0.55 m high, moss on everything that faces the sky. */
export function buildMossyRock(): BufferGeometry {
  const b = new FloraBuilder();
  const src = new IcosahedronGeometry(1, 2);
  const pos = src.getAttribute('position');
  const [u0, v0, u1, v1] = cellUv('boulder');
  const shape = (i: number): V3 => {
    const d = unit([pos.getX(i), pos.getY(i), pos.getZ(i)]);
    const k = 1 + 0.17 * dent(d);
    // Split granite has a few flat faces.
    return [Math.max(-0.46, Math.min(0.45, d[0] * k * 0.5)), Math.min(0.46, d[1] * k * 0.46) + 0.1, Math.max(-0.37, Math.min(0.36, d[2] * k * 0.41))];
  };
  const smooth = (p: V3): V3 => unit([p[0] / 0.25, (p[1] - 0.1) / 0.21, p[2] / 0.17]);
  for (let f = 0; f < pos.count; f += 3) {
    const q = [shape(f), shape(f + 1), shape(f + 2)] as const;
    const face = unit(cross(sub(q[1], q[0]), sub(q[2], q[0])));
    const id = q.map((p) => {
      const s = smooth(p);
      const n = unit([face[0] * 0.65 + s[0] * 0.35, face[1] * 0.65 + s[1] * 0.35, face[2] * 0.65 + s[2] * 0.35]);
      const moss = Math.max(0, Math.min(1, (s[1] - 0.22) * 1.9 + dent([p[0] * 5, p[1] * 5, p[2] * 5]) * 0.75));
      const light = (0.45 + 0.6 * Math.max(0, Math.min(1, p[1] / 0.3))) * (0.94 + 0.1 * dent([p[2] * 9, p[0] * 9, p[1] * 9]));
      const mix = (a: number, c: number): number => Math.round(a + (c - a) * moss);
      const tint = (mix(0xd2, 0x7c) << 16) | (mix(0xce, 0x93) << 8) | mix(0xc6, 0x4e);
      const u = Math.abs(n[0]) > 0.7 ? p[2] + 0.5 : p[0] + 0.5;
      const v = Math.abs(n[1]) > 0.7 ? p[2] + 0.5 : p[1] + 0.4;
      return b.vertex(p, n, u0 + (u1 - u0) * Math.max(0, Math.min(1, u)), v0 + (v1 - v0) * Math.max(0, Math.min(1, v)), tint, light);
    });
    b.triangle(id[0]!, id[1]!, id[2]!);
  }
  src.dispose();
  return b.finish('mossy_rock');
}

/** Rosette of arching fronds. */
export function buildFern(): BufferGeometry {
  const b = new FloraBuilder();
  const r = seededRandom(0xfe21);
  const [u0, v0, u1, v1] = cellUv('fern');
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + (r() - 0.5) * 0.4;
    const reach = 0.305 + r() * 0.035;
    const rise = 0.24 + r() * 0.12;
    const wide = 0.1 + r() * 0.025;
    const dir = [Math.cos(a), Math.sin(a)] as const;
    let last: number[] | null = null;
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const out = reach * (0.06 + 0.94 * Math.pow(t, 0.95));
      const y = rise * Math.sin(t * 2.5) * 1.02 - 0.02;
      const p = (e: number): V3 => [dir[0] * out - dir[1] * wide * e, y - Math.abs(e) * 0.02, dir[1] * out + dir[0] * wide * e];
      const nrm = unit([dir[0] * (0.1 + t * 0.5), 1, dir[1] * (0.1 + t * 0.5)]);
      const v = v0 + (v1 - v0) * t;
      const ids: number[] = [b.vertex(p(-1), nrm, u0, v, 0xffffff, 0.55 + 0.5 * t), b.vertex(p(1), nrm, u1, v, 0xffffff, 0.55 + 0.5 * t)];
      if (last) {
        const [l0, l1] = [last[0]!, last[1]!];
        b.triangle(l0, l1, ids[1]!); b.triangle(l0, ids[1]!, ids[0]!);
        b.triangle(l0, ids[1]!, l1); b.triangle(l0, ids[0]!, ids[1]!);
      }
      last = ids;
    }
  }
  return b.finish('fern');
}

/** Tuft of grass with white and gold autumn daisies. */
export function buildWildflowers(): BufferGeometry {
  const b = new FloraBuilder();
  const r = seededRandom(0x0f10);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 3.1416;
    const o = r() * 6.283;
    const s = 0.34 + r() * 0.05;
    b.card([Math.cos(o) * 0.06, -0.03, Math.sin(o) * 0.06], [Math.cos(a), 0, Math.sin(a)], [(r() - 0.5) * 0.3, 1, (r() - 0.5) * 0.3], s, s * 1.05, i % 3 === 2 ? 'goldFlower' : 'whiteFlower', 0xffffff, 1);
  }
  return b.finish('wildflowers');
}

/** Turned granite pot on a square plinth with a clipped boxwood ball. */
export function buildStonePot(): BufferGeometry {
  const b = new FloraBuilder();
  const r = seededRandom(0x90a7);
  b.block(-0.34, 0.34, -SKIRT_M, 0.12, -0.34, 0.34, 'granite', GRANITE_DARK, 'xXzZY', 0.5);
  const [u0, v0, u1, v1] = cellUv('granite');
  const profile: readonly (readonly [number, number, number])[] = [
    [0.2, 0.12, 0.6], [0.17, 0.19, 0.7], [0.25, 0.3, 0.8], [0.34, 0.5, 0.95], [0.35, 0.6, 0.9], [0.4, 0.62, 1.02], [0.4, 0.7, 1.05], [0.32, 0.7, 0.9], [0.31, 0.64, 0.6],
  ];
  const seg = 18;
  let last: number[] | null = null;
  profile.forEach(([rad, y, light], k) => {
    const p = profile[Math.max(0, k - 1)]!;
    const q = profile[Math.min(profile.length - 1, k + 1)]!;
    const slope = [q[1] - p[1], p[0] - q[0]] as const;
    const ring: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      // The wall is wrapped twice, mirrored, so that no seam shows.
      const u = Math.abs(((i / seg) * 4) % 2 - 1);
      ring.push(b.vertex([Math.cos(a) * rad, y, Math.sin(a) * rad], unit([Math.cos(a) * slope[0], slope[1], Math.sin(a) * slope[0]]), u0 + (u1 - u0) * u, v0 + (v1 - v0) * Math.min(1, y / 0.8), GRANITE, light));
    }
    if (last) {
      for (let i = 0; i < seg; i++) {
        b.triangle(last[i]!, ring[i]!, ring[i + 1]!);
        b.triangle(last[i]!, ring[i + 1]!, last[i + 1]!);
      }
    }
    last = ring;
  });
  b.quad([[-0.22, 0.65, 0.22], [0.22, 0.65, 0.22], [0.22, 0.65, -0.22], [-0.22, 0.65, -0.22]], 'soil', 0xffffff, [0.8, 0.8, 0.8, 0.8]);
  // Clipped ball: closed core plus sprigs.
  const src = new IcosahedronGeometry(1, 2);
  const pos = src.getAttribute('position');
  const [a0, b0, a1, b1] = cellUv('boxwood');
  const C = 0.98;
  for (let f = 0; f < pos.count; f += 3) {
    const id = [f, f + 1, f + 2].map((i, k) => {
      const d = unit([pos.getX(i), pos.getY(i), pos.getZ(i)]);
      const R = 0.34 * (1 + 0.05 * dent([d[0] * 3, d[1] * 3, d[2] * 3]));
      return b.vertex([d[0] * R, C + d[1] * R, d[2] * R], d, k === 1 ? a0 + (a1 - a0) * 0.45 : a0, k === 2 ? b0 + (b1 - b0) * 0.45 : b0, 0xffffff, 0.5 + 0.55 * (d[1] * 0.5 + 0.5));
    });
    b.triangle(id[0]!, id[1]!, id[2]!);
  }
  src.dispose();
  for (let i = 0; i < 40; i++) {
    const h = 1 - (1.75 * (i + 0.5)) / 40;
    const a = i * 2.39996;
    const q = Math.sqrt(Math.max(0, 1 - h * h));
    const d: V3 = [Math.cos(a) * q, h, Math.sin(a) * q];
    const s = 0.12 + r() * 0.04;
    b.card([d[0] * 0.285, C + d[1] * 0.31, d[2] * 0.285], [-Math.sin(a), 0, Math.cos(a)], [d[0] * 0.8, d[1] + 0.5, d[2] * 0.8], s, s, 'boxwoodSprig', 0xffffff, 0.62 + 0.42 * (h * 0.5 + 0.5), true, d);
  }
  return b.finish('stone_pot');
}

/** Iron lattice in a narrow granite trough, overgrown by ivy that thins out towards the top. */
export function buildIvyTrellis(): BufferGeometry {
  const b = new FloraBuilder();
  const r = seededRandom(0x1477);
  const H = TRELLIS_HEIGHT_M;
  b.block(-0.78, 0.78, -SKIRT_M, 0.3, -0.115, 0.115, 'granite', GRANITE_DARK, 'xXzZY', 0.55);
  for (let i = 0; i < 5; i++) {
    const x = -0.68 + i * 0.34;
    b.block(x - 0.011, x + 0.011, 0.3, H - (i % 2 ? 0 : 0.12), -0.085, -0.063, 'iron', 0xffffff, 'xXZY', 0.9);
  }
  for (let i = 0; i < 7; i++) {
    const y = 0.52 + i * 0.4;
    b.block(-0.74, 0.74, y - 0.009, y + 0.009, -0.063, -0.045, 'iron', 0xffffff, 'zZY', 0.9);
  }
  // Each runner climbs to a height of its own; leaves gather around it.
  const runners = Array.from({ length: 10 }, (_, i) => ({ x: -0.6 + i * 0.133, top: 1.9 + r() * 1.05, sway: 0.05 + r() * 0.08, phase: r() * 6.283 }));
  for (const v of runners) {
    const n = Math.round(v.top * 9);
    for (let i = 0; i < n; i++) {
      const t = (i + r() * 0.7) / n;
      const y = 0.26 + t * (v.top - 0.3);
      const s = (0.3 - 0.13 * t) * (0.85 + r() * 0.3);
      const z = -0.045 + r() * 0.075;
      const roll = (r() - 0.5) * 1.1;
      // No leaf reaches past the trough, whichever way its card is turned.
      const room = 0.79 - s * (0.5 * Math.cos(roll) + Math.abs(Math.sin(roll)));
      const x = Math.max(-room, Math.min(room, v.x + Math.sin(y * 2.6 + v.phase) * v.sway + (r() - 0.5) * 0.26 * (1 - t * 0.5)));
      const lean = 0.08 + r() * 0.16;
      const autumn = r() < 0.04 + 0.34 * t * t;
      // Seen from the front only: the wall is behind it.
      b.card([x, y, z], [Math.cos(roll), Math.sin(roll), 0], [-Math.sin(roll), Math.cos(roll), lean * 0.6], s, s, autumn ? 'ivyB' : 'ivyA', 0xffffff, (0.68 + 0.34 * t) * (0.86 + r() * 0.26), true, unit([(r() - 0.5) * 0.5, 0.55, 1]));
    }
  }
  return b.finish('ivy_trellis');
}
