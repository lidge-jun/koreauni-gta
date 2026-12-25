/**
 * Geometry of an arch, one geometry for each draw call:
 *   body    granite base, crimson arch, ivory moulding with its light strip, cornice, flower pots with ribbons (vertex colours)
 *   signs   the header on both sides (atlas)
 *   ground  shade around the base, and the warm light on the ground after dark
 *
 * Metres, feet at y = 0, the photographer on the side of +z. The lowest course and the threshold follow the slope of the ground, see groundShift().
 */
import { BoxGeometry, BufferGeometry, Color, ExtrudeGeometry, Float32BufferAttribute, IcosahedronGeometry, LatheGeometry, PlaneGeometry, Shape, Vector2, Vector3 } from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ATLAS_H, ATLAS_W, HEADER_PART } from './sign.ts';
import { FRAME_COUNT, HALF_D_M, HALF_W_M, MODULE_NAME } from './sites.ts';

/** Outer width of the crimson arch and height of its cornice. */
export const FRAME_W_M = 2.8;
export const FRAME_H_M = 2.45;
/** The base reaches this far into the ground, so that no gap shows on a slope. */
export const SKIRT_M = 0.15;
/** Top of the lower step. Up to here everything follows the ground, and from HUG_M, the top of the upper step, everything is level. */
export const COURSE_M = 0.1;
export const HUG_M = 0.2;
/** The paving between the two halves of the base. Nobody stumbles over it, and feet do not sink in. */
export const THRESHOLD_M = 0.03;
/** The sheet with shade and light lies this far above the ground, below the paving. */
export const SHEET_M = 0.008;
/** Half width of the free ground between the two halves of the base. */
export const OPEN_HALF_M = 1.02;
/** The opening: half its width between the posts, where the curve begins, and its highest point. */
export const ARCH = { half: 1.2, spring: 1.56, crown: 1.96 } as const;
export const SIGN = { y: 2.175, w: 2.04, h: (2.04 * HEADER_PART[3]) / HEADER_PART[2], out: 0.139 } as const;
/** The shade and the light on the ground reach this far beyond the base. */
export const POOL_REACH_M = 1.2;

export type Corners = readonly [backLeft: number, backRight: number, frontLeft: number, frontRight: number];
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/**
 * How far a point of the geometry moves up or down, metres. corners: height of the ground below the four corners of the base, seen from the
 * height of the arch. The vertex shader in system.ts does the same.
 */
export function groundShift(corners: Corners, x: number, y: number, z: number): number {
  const s = x / HALF_W_M / 2 + 0.5;
  const t = z / HALF_D_M / 2 + 0.5;
  return mix(mix(corners[0], corners[1], s), mix(corners[2], corners[3], s), t) * (1 - clamp01((y - COURSE_M) / (HUG_M - COURSE_M)));
}

/** Lower edge of the crimson arch above a point of its width. */
export const archAt = (x: number, inset = 0): number =>
  ARCH.spring + (ARCH.crown - ARCH.spring - inset) * Math.sqrt(Math.max(0, 1 - (x / (ARCH.half - inset)) ** 2));

// ---- body

/** glow: how strongly the thing shines by itself after dark. */
interface Finish { readonly hex: number; readonly rough: number; readonly metal: number; readonly grain: number; readonly glow?: number }
const GRANITE: Finish = { hex: 0xb9b4ab, rough: 0.84, metal: 0, grain: 1 };
const PALE_GRANITE: Finish = { hex: 0xcbc6bc, rough: 0.78, metal: 0, grain: 0.8 };
/** Lit by the strip from both sides, as evenly as the ground around it. */
const PAVING: Finish = { ...GRANITE, glow: 0.3 };
const CRIMSON: Finish = { hex: 0x8b0029, rough: 0.42, metal: 0.12, grain: 0 };
const INLAY: Finish = { hex: 0x8b0029, rough: 0.6, metal: 0, grain: 0.5 };
const IVORY: Finish = { hex: 0xf6f1e7, rough: 0.5, metal: 0, grain: 0 };
const MOULDING: Finish = { ...IVORY, glow: 0.3 };
const STRIP: Finish = { hex: 0xfff4dc, rough: 0.35, metal: 0, grain: 0, glow: 2.6 };
const BRASS: Finish = { hex: 0xb98d45, rough: 0.34, metal: 0.7, grain: 0 };
const SOIL: Finish = { hex: 0x3a2a1e, rough: 1, metal: 0, grain: 0.6 };
const RIBBON: Finish = { hex: 0xa00630, rough: 0.46, metal: 0, grain: 0 };

/** Steady numbers from 0 to 1 that look random. */
const scatter = (i: number): number => { const n = Math.sin(i * 127.1 + 11.7) * 43758.5453; return n - Math.floor(n); };

/** Light of the strip that reaches a face after dark: it falls off with the distance from the moulding, and faces turned away stay dark. */
function spill(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  let sum = 0;
  // A few points of the strip stand for all of it.
  for (let i = 0; i < 9; i++) {
    const a = (i / 8) * 2 - 1;
    const px = i === 0 || i === 8 ? a * 1.15 : a * 0.95;
    const py = i === 0 || i === 8 ? 0.8 : archAt(px, 0.04);
    const dx = px - x, dy = py - y, dz = -z;
    const q = dx * dx + dy * dy + dz * dz;
    sum += Math.max(0, (nx * dx + ny * dy + nz * dz) / Math.sqrt(q + 1e-4)) / (q + 0.12);
  }
  return Math.min(1, sum * 0.11);
}

/** Daylight that reaches a corner: less near the ground, below the cornice and in the opening. */
function shade(y: number, ny: number, nz: number): number {
  let k = 1;
  if (ny < 0.5) k *= 0.72 + 0.28 * clamp01((y + 0.02) / 0.16);
  if (y > 2.2 && y < 2.36 && Math.abs(nz) > 0.5) k *= 1 - 0.22 * clamp01((y - 2.2) / 0.16);
  return ny < -0.5 ? k * 0.72 : k;
}

function finished(source: BufferGeometry, f: Finish, tint = 1): BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source;
  if (g !== source) source.dispose();
  g.deleteAttribute('uv');
  const at = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const c = new Color(f.hex);
  const color = new Float32Array(at.count * 3);
  const look = new Float32Array(at.count * 3);
  const light = new Float32Array(at.count * 2);
  for (let i = 0; i < at.count; i++) {
    const [x, y, z, nx, ny, nz] = [at.getX(i), at.getY(i), at.getZ(i), n.getX(i), n.getY(i), n.getZ(i)];
    const k = tint * shade(y, ny, nz);
    color.set([c.r * k, c.g * k, c.b * k], i * 3);
    look.set([f.rough, f.metal, f.grain], i * 3);
    light.set([f.glow ?? 0, f.glow ? 0 : spill(x, y, z, nx, ny, nz)], i * 2);
  }
  g.setAttribute('color', new Float32BufferAttribute(color, 3));
  g.setAttribute('aSurface', new Float32BufferAttribute(look, 3));
  g.setAttribute('aLight', new Float32BufferAttribute(light, 2));
  return g;
}

/** A block between two corners with a small chamfer. */
const block = (f: Finish, x0: number, x1: number, y0: number, y1: number, half: number, bevel: number, tint = 1): BufferGeometry =>
  finished(new RoundedBoxGeometry(x1 - x0, y1 - y0, 2 * half, 1, bevel).translate((x0 + x1) / 2, (y0 + y1) / 2, 0), f, tint);

/** The crimson panel over the opening, with the curve cut out of its lower edge. */
function spandrel(): BufferGeometry {
  const s = new Shape();
  const half = FRAME_W_M / 2 - 0.03;
  s.moveTo(half, ARCH.spring);
  s.lineTo(half, 2.37);
  s.lineTo(-half, 2.37);
  s.lineTo(-half, ARCH.spring);
  s.lineTo(-ARCH.half, ARCH.spring);
  for (let i = 1; i < CURVE; i++) { const x = curveX(i); s.lineTo(x, archAt(x)); }
  s.lineTo(ARCH.half, ARCH.spring);
  return new ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: false }).translate(0, 0, -0.08);
}
const CURVE = 28;
/** Even steps along the angle keep the steep ends round. */
const curveX = (i: number, half: number = ARCH.half): number => -half * Math.cos((i / CURVE) * Math.PI);

/** A bar of rectangular section around the opening, from the base up, over the curve and down again. in0 and in1: distances from the crimson frame. */
function lining(f: Finish, in0: number, in1: number, half: number): BufferGeometry {
  const line = (inset: number): Vector2[] => {
    const out = [new Vector2(-ARCH.half + inset, HUG_M)];
    for (let i = 0; i <= CURVE; i++) { const x = curveX(i, ARCH.half - inset); out.push(new Vector2(x, archAt(x, inset))); }
    out.push(new Vector2(ARCH.half - inset, HUG_M));
    return out;
  };
  const outer = line(in0);
  const inner = line(in1);
  const s = new Shape([...outer, ...inner.reverse()]);
  return finished(new ExtrudeGeometry(s, { depth: 2 * half, bevelEnabled: false }).translate(0, 0, -half), f);
}

/** A thin band along a line. across: direction of its width at every point, halves: half its width there. Both sides are drawn. */
function band(line: readonly Vector3[], across: Vector3, halves: readonly number[]): BufferGeometry {
  const position: number[] = [];
  const point = (i: number, side: number): Vector3 => line[i]!.clone().addScaledVector(across, side * halves[i]!);
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b, c, d] = [point(i, -1), point(i, 1), point(i + 1, -1), point(i + 1, 1)];
    for (const p of [a, c, b, b, c, d, a, b, c, b, d, c]) position.push(p.x, p.y, p.z);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.computeVertexNormals();
  return g;
}

/** Two loops, two tails and a knot, seen from +z, its middle at the origin. */
function bow(size: number): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const up = new Vector3(0, 1, 0);
  for (const side of [-1, 1]) {
    const loop: Vector3[] = [];
    const wide: number[] = [];
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const reach = (1 - Math.cos(a)) / 2;
      loop.push(new Vector3(side * reach * size, reach * size * 0.2, 0.012 + Math.sin(a) * size * 0.2 + reach * 0.006));
      wide.push(size * (0.12 + 0.24 * reach));
    }
    out.push(band(loop, up, wide));
    const tail: Vector3[] = [];
    for (let i = 0; i <= 5; i++) { const t = i / 5; tail.push(new Vector3(side * size * (0.08 + 0.42 * t), -size * 1.15 * t, 0.012 + 0.012 * Math.sin(t * 5))); }
    out.push(band(tail, new Vector3(1, 0.3 * side, 0).normalize(), tail.map((_, i) => size * (0.09 + 0.022 * i))));
  }
  out.push(new RoundedBoxGeometry(size * 0.26, size * 0.32, size * 0.24, 1, size * 0.06).translate(0, 0, 0.016));
  return out;
}

const POT = { x: 1.625, height: 0.33, rim: 0.165 } as const;

/** A stone pot with a ribbon, box leaves and crimson and ivory blossoms. */
function pot(side: number): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const [x, foot] = [side * POT.x * 0.985, HUG_M];
  const outline = [[0, 0], [0.105, 0], [0.112, 0.012], [0.108, 0.03], [0.125, 0.1], [0.146, 0.25], [0.15, 0.285], [POT.rim, 0.29], [POT.rim, 0.325], [0.158, POT.height], [0.138, POT.height], [0.134, 0.3]].map(([r, y]) => new Vector2(r, y));
  out.push(finished(new LatheGeometry(outline, 24).translate(x, foot, 0), IVORY, 0.97));
  out.push(finished(new LatheGeometry([new Vector2(0.136, 0), new Vector2(0, 0.012)], 16).translate(x, foot + 0.302, 0), SOIL));
  // The ribbon around the pot, wider at the top like the pot itself.
  out.push(finished(new LatheGeometry([new Vector2(0.1392, 0.17), new Vector2(0.1448, 0.212)], 24).translate(x, foot, 0), RIBBON));
  for (const face of [1, -1]) for (const g of bow(0.105)) {
    g.translate(0, 0.19, 0.14);
    if (face < 0) g.rotateY(Math.PI);
    out.push(finished(g.translate(x, foot, 0), RIBBON));
  }
  const middle = new Vector3(x, foot + 0.45, 0);
  const core = new IcosahedronGeometry(0.15, 2);
  out.push(finished(core.translate(middle.x, middle.y, middle.z), { hex: 0x1f3a1c, rough: 0.95, metal: 0, grain: 0.5 }));
  // Leaves in an even spiral over the ball, each turned a little out of it.
  const leaves = 210;
  for (let i = 0; i < leaves; i++) {
    const h = 1 - (1.72 * (i + 0.5)) / leaves;
    const a = i * 2.39996;
    const n = new Vector3(Math.cos(a) * Math.sqrt(1 - h * h), h, Math.sin(a) * Math.sqrt(1 - h * h));
    const leaf = new BufferGeometry();
    const [w, l] = [0.017 + 0.007 * scatter(i), 0.034 + 0.012 * scatter(i + 500)];
    leaf.setAttribute('position', new Float32BufferAttribute([0, -l, 0, w, 0, 0.007, 0, l, 0, 0, -l, 0, 0, l, 0, -w, 0, 0.007], 3));
    leaf.computeVertexNormals();
    leaf.rotateZ(scatter(i + 900) * 6.28).rotateX((scatter(i + 1300) - 0.5) * 0.9);
    leaf.lookAt(n);
    leaf.translate(middle.x + n.x * 0.163, middle.y + n.y * 0.163, middle.z + n.z * 0.163);
    out.push(finished(leaf, { hex: i % 3 === 0 ? 0x5c8a3c : i % 3 === 1 ? 0x3f6e2f : 0x4c7b35, rough: 0.7, metal: 0, grain: 0 }, 0.8 + 0.25 * h));
  }
  // Blossoms of two rings of petals.
  const blossoms = 17;
  for (let i = 0; i < blossoms; i++) {
    const h = 0.96 - (1.05 * (i + 0.3)) / blossoms;
    const a = i * 2.39996 + side;
    const n = new Vector3(Math.cos(a) * Math.sqrt(1 - h * h), h, Math.sin(a) * Math.sqrt(1 - h * h));
    const color: Finish = { hex: i % 3 === 2 ? 0xf6ecd9 : 0xb3123a, rough: 0.75, metal: 0, grain: 0 };
    for (const [r, off, turn, tint] of [[0.031, 0, 0, 0.86], [0.019, 0.011, 0.5, 1.12]] as const) {
      const petals: number[] = [];
      for (let k = 0; k < 6; k++) {
        const [p, q, m] = [k + turn, k + 1 + turn, k + 0.5 + turn].map((t) => (t / 6) * Math.PI * 2) as [number, number, number];
        petals.push(0, 0, 0, Math.cos(p) * r * 0.72, Math.sin(p) * r * 0.72, 0.008, Math.cos(m) * r, Math.sin(m) * r, 0.012);
        petals.push(0, 0, 0, Math.cos(m) * r, Math.sin(m) * r, 0.012, Math.cos(q) * r * 0.72, Math.sin(q) * r * 0.72, 0.008);
      }
      const flower = new BufferGeometry();
      flower.setAttribute('position', new Float32BufferAttribute(petals, 3));
      flower.computeVertexNormals();
      flower.lookAt(n);
      flower.translate(middle.x + n.x * (0.178 + off), middle.y + n.y * (0.178 + off), middle.z + n.z * (0.178 + off));
      out.push(finished(flower, color, tint));
    }
    const heart = new IcosahedronGeometry(0.0075, 0).translate(middle.x + n.x * 0.199, middle.y + n.y * 0.199, middle.z + n.z * 0.199);
    out.push(finished(heart, { hex: 0xe0b04a, rough: 0.8, metal: 0, grain: 0 }));
  }
  return out;
}

function joined(parts: BufferGeometry[], name: string): BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error(MODULE_NAME + ': the parts of ' + name + ' do not fit together');
  for (const p of parts) p.dispose();
  g.name = MODULE_NAME + '.' + name;
  return g;
}

export function buildBody(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const half = FRAME_W_M / 2;
  for (const side of [-1, 1]) {
    const pair = (f: Finish, x0: number, x1: number, y0: number, y1: number, d: number, bevel: number, tint = 1): void => {
      parts.push(block(f, Math.min(side * x0, side * x1), Math.max(side * x0, side * x1), y0, y1, d, bevel, tint));
    };
    // Two steps of granite carry a post and a pot on each side.
    pair(GRANITE, OPEN_HALF_M, HALF_W_M, -SKIRT_M, COURSE_M, HALF_D_M, 0.012);
    pair(PALE_GRANITE, OPEN_HALF_M + 0.08, HALF_W_M - 0.05, 0.06, HUG_M, HALF_D_M - 0.11, 0.012);
    // The post between an ivory shoe and an ivory capital, both with a line of brass.
    pair(CRIMSON, ARCH.half, half, HUG_M, 2.37, 0.12, 0.012);
    pair(IVORY, ARCH.half - 0.012, half + 0.035, HUG_M, 0.33, 0.155, 0.012);
    pair(BRASS, ARCH.half - 0.004, half + 0.018, 0.33, 0.35, 0.138, 0.006);
    pair(BRASS, ARCH.half - 0.004, half + 0.018, ARCH.spring - 0.06, ARCH.spring - 0.045, 0.138, 0.005);
    pair(IVORY, ARCH.half - 0.012, half + 0.035, ARCH.spring - 0.045, ARCH.spring + 0.015, 0.155, 0.01);
    // Raised fields on the front and the back of the post.
    pair(CRIMSON, ARCH.half + 0.045, half - 0.045, 0.43, ARCH.spring - 0.14, 0.13, 0.006, 1.12);
    parts.push(...pot(side));
  }
  // Paving under the feet of whoever has the picture taken, with a crimson line.
  parts.push(block(PAVING, -OPEN_HALF_M, OPEN_HALF_M, -SKIRT_M, THRESHOLD_M, HALF_D_M - 0.11, 0.008, 1.06));
  for (const z of [-0.29, 0.29]) parts.push(finished(new BoxGeometry(2 * OPEN_HALF_M - 0.12, 0.006, 0.035).translate(0, THRESHOLD_M, z), INLAY));

  parts.push(finished(spandrel(), CRIMSON));
  parts.push(lining(MOULDING, 0, 0.04, 0.105));
  parts.push(lining(STRIP, 0.04, 0.046, 0.016));
  // Cornice in two layers over a line of brass.
  parts.push(block(BRASS, -half - 0.01, half + 0.01, 2.352, 2.368, 0.128, 0.004));
  parts.push(block(IVORY, -half - 0.05, half + 0.05, 2.366, 2.418, 0.165, 0.014));
  parts.push(block(CRIMSON, -half + 0.02, half - 0.02, 2.414, FRAME_H_M, 0.125, 0.01));
  // The board of the header stands out on both sides.
  parts.push(block(IVORY, -SIGN.w / 2 - 0.028, SIGN.w / 2 + 0.028, SIGN.y - SIGN.h / 2 - 0.022, SIGN.y + SIGN.h / 2 + 0.022, 0.136, 0.012));
  return joined(parts, 'body');
}

// ---- signs

/** The header on the front and on the back, with the texture coordinates of the first row of the atlas. */
export function buildSigns(): BufferGeometry {
  const [px, py, pw, ph] = HEADER_PART;
  const faces = [0, Math.PI].map((turn) => {
    const g = new PlaneGeometry(SIGN.w, SIGN.h).translate(0, SIGN.y, SIGN.out);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (px + uv.getX(i) * pw) / ATLAS_W, 1 - (py + (1 - uv.getY(i)) * ph) / ATLAS_H);
    return g.rotateY(turn);
  });
  return joined(faces, 'signs');
}

// ---- ground

/**
 * One soft sheet for each site, because the ground is a little different everywhere. aPart holds the number of the site, the shade by day and the
 * light after dark. ground: height of the ground at a point of an arch's frame, seen from the height of that arch.
 */
export function buildGround(ground: (index: number, u: number, v: number) => number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const [w, d] = [HALF_W_M + POOL_REACH_M, HALF_D_M + POOL_REACH_M];
  for (let i = 0; i < FRAME_COUNT; i++) {
    const g = new PlaneGeometry(2 * w, 2 * d, 32, 18).rotateX(-Math.PI / 2);
    g.deleteAttribute('uv');
    const at = g.getAttribute('position');
    const part = new Float32Array(at.count * 3);
    for (let k = 0; k < at.count; k++) {
      const [x, z] = [at.getX(k), at.getZ(k)];
      at.setY(k, ground(i, x, z) + SHEET_M);
      const edge = Math.min(1, (1 - Math.max(Math.abs(x) / w, Math.abs(z) / d)) * 4);
      // The halves of the base are dark and heavy, the flat paving between them hardly throws any shade.
      const off = Math.hypot(Math.max(0, Math.abs(Math.abs(x) - 1.435) - 0.415), Math.max(0, Math.abs(z) - HALF_D_M));
      const paving = Math.hypot(Math.max(0, Math.abs(x) - OPEN_HALF_M), Math.max(0, Math.abs(z) - 0.35));
      const dark = Math.max(0.46 * Math.exp(-off * 6), 0.18 * Math.exp(-paving * 9)) * edge;
      // The strip lights the ground below the opening.
      const light = Math.exp(-((x / 1.25) ** 4)) * Math.exp(-((z / 0.95) ** 2)) * edge;
      part.set([i, dark, light], k * 3);
    }
    g.setAttribute('aPart', new Float32BufferAttribute(part, 3));
    g.computeVertexNormals();
    parts.push(g);
  }
  return joined(parts, 'ground');
}
