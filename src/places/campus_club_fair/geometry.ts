/**
 * The six tents as three geometries, one for each draw call:
 *   body    deck, posts, canopy, back wall, tables, chairs and everything on show (vertex colours, and how much lamp light reaches a corner)
 *   sheets  banners, posters, cloths, prints, screen, badges, notes, drum skins and bulbs (atlas)
 *   ground  shade below a tent, and the pool of light around it after dark
 *
 * The attribute aPart starts with the tent a corner belongs to, EVERYONE stands for all of them. The material folds up the corners of the
 * other tents, so each instance shows its own. What follows depends on the mesh:
 *   body    light of the lamps 0..1, colour (0 the colour of the corner, 1 the main and 2 the second colour of the tent)
 *   sheets  how strongly the print shines after dark
 *   ground  shade, pool of light
 *
 * Metres, feet at y = 0, visitors on the side of +z. Up to the top of the deck everything follows the slope of the ground, see groundShift().
 */
import { BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOOTH_SITES, HALF_D_M, HALF_W_M } from './sites.ts';
import type { BoothKind } from './sites.ts';
import { BADGE_PART, BULB_PART, DRUM_PART, KICK_PART, NOTES_PART, SCREEN_PART, TRACK_PART, bannerPart, clothPart, partUv, photoPart, posterPart } from './textures.ts';
import type { Part } from './textures.ts';

export const TENT_HEIGHT_M = 3.06;
/** Top of the wooden deck on which everything stands. The tufts of the lawn, which are 8 to 13 cm tall, stay below it. */
export const DECK_M = 0.11;
/** The deck reaches this far into the ground, so that no gap shows at its edge. */
export const SKIRT_M = 0.12;
/** Half width and half depth of the deck, just inside the footprint. */
export const DECK_HALF = [HALF_W_M - 0.08, HALF_D_M - 0.05] as const;
/** What stands on the deck follows the ground as well. Upwards that fades out, and from this height on everything is level. */
export const HUG_M = 0.75;
/** Tables, props, canopy and prints are described for a floor at FLOOR_M and lifted onto the deck. */
const FLOOR_M = 0.03;
const LIFT_M = DECK_M - FLOOR_M;
/** Number of the tent for parts that all of them have. */
export const EVERYONE = -1;
export const POST = { x: 1.5, back: -1.14, front: 1.04 } as const;

type P3 = readonly [x: number, y: number, z: number];
export type Corners = readonly [backLeft: number, backRight: number, frontLeft: number, frontRight: number];
const indexOf = (kind: BoothKind): number => BOOTH_SITES.find((s) => s.id === kind)!.index;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * How far a corner of the geometry moves up or down, metres. corners: height of the ground below the four corners of the footprint, seen
 * from the height of the tent. The vertex shader in system.ts does the same.
 */
export function groundShift(corners: Corners, x: number, y: number, z: number): number {
  const s = x / HALF_W_M / 2 + 0.5;
  const t = z / HALF_D_M / 2 + 0.5;
  const weight = 1 - Math.min(1, Math.max(0, (y - DECK_M) / (HUG_M - DECK_M)));
  return mix(mix(corners[0], corners[1], s), mix(corners[2], corners[3], s), t) * weight;
}

const STEEL = 0xc3c7ca;
const DARK = 0x26262a;
const IVORY = 0xf3ead8;
const CRIMSON = 0x8b0029;
const GOLD = 0xd9a22e;
const WOOD = 0xa87642;
const OAK = 0x7a5230;
const PLANKS = [0x9a7a55, 0x8f7050, 0xa18260] as const;

/** Bulbs: a string below the front edge of the canopy, and two lamps over the counter. */
export const BULBS: readonly P3[] = [
  ...Array.from({ length: 11 }, (_, i): P3 => { const t = (i / 10) * 2 - 1; return [t * 1.42, 1.99 - 0.07 * (1 - t * t), 1.12]; }),
  [-0.65, 1.93, -0.15],
  [0.65, 1.93, -0.15],
];

/** Lamp light at a point with a normal, 0..1. */
function lampLight(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  let sum = 0;
  for (const [lx, ly, lz] of BULBS) {
    const dx = lx - x;
    const dy = ly - y;
    const dz = lz - z;
    const q = dx * dx + dy * dy + dz * dz;
    sum += (0.12 + 0.88 * Math.max(0, (dx * nx + dy * ny + dz * nz) / Math.sqrt(q + 1e-6))) / (0.5 + q);
  }
  return Math.min(1, sum * 0.17);
}

// ---- body

type Tint = 0 | 1 | 2;
interface Look { readonly tint?: Tint; /** Stays where it is instead of being lifted onto the deck. */ readonly ground?: boolean; /** Light of the lamps, instead of the one worked out from their places. */ readonly lit?: number }

class Body {
  readonly parts: BufferGeometry[] = [];
  #kind: number = EVERYONE;

  start(kind: BoothKind | null): void {
    this.#kind = kind === null ? EVERYONE : indexOf(kind);
  }

  add(source: BufferGeometry, hex: number, look: Look = {}): void {
    const g = source.index ? source.toNonIndexed() : source;
    if (g !== source) source.dispose();
    g.deleteAttribute('uv');
    const at = g.getAttribute('position');
    const normal = g.getAttribute('normal');
    const c = new Color(look.tint ? 0xffffff : hex);
    const colors = new Float32Array(at.count * 3);
    const part = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++) {
      c.toArray(colors, i * 3);
      part[i * 3] = this.#kind;
      part[i * 3 + 1] = look.lit ?? lampLight(at.getX(i), at.getY(i), at.getZ(i), normal.getX(i), normal.getY(i), normal.getZ(i));
      part[i * 3 + 2] = look.tint ?? 0;
    }
    if (!look.ground) g.translate(0, LIFT_M, 0);
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    g.setAttribute('aPart', new Float32BufferAttribute(part, 3));
    this.parts.push(g);
  }

  /** A box by its middle. Wide boxes are cut into pieces, so that the light of the lamps falls off along them. */
  box(hex: number, w: number, h: number, d: number, x: number, y: number, z: number, turn = 0, look: Look = {}): void {
    this.add(new BoxGeometry(w, h, d, Math.max(1, Math.round(w / 0.4)), Math.max(1, Math.round(h / 0.4)), 1).rotateY(turn).translate(x, y, z), hex, look);
  }
  tub(hex: number, top: number, bottom: number, low: number, high: number, x: number, z: number, sides = 12, look: Look = {}): void {
    this.add(new CylinderGeometry(top, bottom, high - low, sides).translate(x, (low + high) / 2, z), hex, look);
  }
  rod(hex: number, r: number, a: P3, b: P3, sides = 6, look: Look = {}): void {
    const from = new Vector3(...a);
    const way = new Vector3(...b).sub(from);
    const g = new CylinderGeometry(r, r, way.length(), sides);
    g.applyMatrix4(new Matrix4().compose(from.addScaledVector(way, 0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.clone().normalize()), new Vector3(1, 1, 1)));
    this.add(g, hex, look);
  }
  ball(hex: number, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): void {
    // Small balls get by with fewer faces.
    this.add(new SphereGeometry(r, r < 0.04 ? 6 : 10, r < 0.04 ? 4 : 7).scale(sx, sy, sz).translate(x, y, z), hex);
  }
  /** A drum: shell between two hoops. axis turns it from upright. */
  drum(shell: number, r: number, h: number, x: number, y: number, z: number, tip = 0, sides = 20): void {
    const place = (g: BufferGeometry): BufferGeometry => g.rotateX(tip).translate(x, y, z);
    this.add(place(new CylinderGeometry(r, r, h, sides, 1, true)), shell);
    for (const side of [-1, 1]) {
      this.add(place(new CylinderGeometry(r * 1.05, r * 1.05, h * 0.09, sides, 1, true).translate(0, (side * h * 0.93) / 2, 0)), STEEL);
      this.add(place(new CylinderGeometry(r * 0.96, r * 0.96, 0.01, sides).translate(0, side * (h / 2 + 0.002), 0)), 0xefe9da);
    }
  }
  tripod(hex: number, r: number, spread: number, high: number, x: number, z: number, turn = 0): void {
    for (let i = 0; i < 3; i++) {
      const a = turn + (i * Math.PI * 2) / 3;
      this.rod(hex, r, [x, high, z], [x + Math.sin(a) * spread, FLOOR_M, z + Math.cos(a) * spread], 5);
    }
  }
  chair(x: number, z: number, turn: number): void {
    const g = (w: number, h: number, d: number, u: number, y: number, v: number): void => {
      const s = Math.sin(turn);
      const c = Math.cos(turn);
      this.box(y > 0.42 ? 0x3d4a5c : STEEL, w, h, d, x + u * c + v * s, y, z - u * s + v * c, turn);
    };
    g(0.4, 0.03, 0.38, 0, 0.45, 0);
    g(0.4, 0.22, 0.025, 0, 0.78, -0.2);
    for (const u of [-0.18, 0.18]) {
      g(0.022, 0.86, 0.022, u, 0.415 + FLOOR_M / 2, -0.2);
      g(0.022, 0.4, 0.022, u, 0.2 + FLOOR_M, 0.17);
    }
  }
  /** Table with a cloth in the colours of the tent. The printed front hangs in buildSheets(). */
  table({ x, z, w, d }: Counter): void {
    this.box(0, w, 0.03, d, x, TABLE_M - 0.015, z, 0, { tint: 2 });
    this.box(0, w + 0.01, 0.62, 0.014, x, TABLE_M - 0.325, z + d / 2, 0, { tint: 1 });
    for (const side of [-1, 1]) {
      this.box(0, 0.014, 0.5, d, x + side * (w / 2), TABLE_M - 0.265, z, 0, { tint: 1 });
      this.rod(STEEL, 0.014, [x + side * (w / 2 - 0.06), FLOOR_M, z - d / 2 + 0.06], [x + side * (w / 2 - 0.06), TABLE_M - 0.03, z - d / 2 + 0.06]);
      this.rod(STEEL, 0.014, [x + side * (w / 2 - 0.06), FLOOR_M, z + d / 2 - 0.05], [x + side * (w / 2 - 0.06), TABLE_M - 0.03, z + d / 2 - 0.05]);
    }
  }
  /** Sheet of names, pen and a pile of flyers. */
  signUp(x: number, z: number): void {
    this.box(WOOD, 0.22, 0.012, 0.31, x, TABLE_M + 0.006, z, 0.14);
    this.box(0xffffff, 0.19, 0.004, 0.27, x, TABLE_M + 0.014, z + 0.01, 0.14);
    this.box(STEEL, 0.08, 0.016, 0.03, x - 0.02, TABLE_M + 0.018, z - 0.13, 0.14);
    this.rod(0x2453a6, 0.005, [x + 0.06, TABLE_M + 0.022, z + 0.09], [x + 0.13, TABLE_M + 0.022, z - 0.03], 5);
  }
  megaphone(x: number, y: number, z: number, turn: number, hex: number): void {
    const place = (g: BufferGeometry): BufferGeometry => g.rotateY(turn).translate(x, y, z);
    this.add(place(new CylinderGeometry(0.035, 0.115, 0.26, 14, 1).rotateX(-Math.PI / 2)), hex);
    this.add(place(new TorusGeometry(0.115, 0.012, 5, 18).translate(0, 0, 0.13)), IVORY);
    this.add(place(new CylinderGeometry(0.106, 0.106, 0.004, 14).rotateX(-Math.PI / 2).translate(0, 0, 0.131)), DARK);
    this.add(place(new CylinderGeometry(0.03, 0.045, 0.012, 12).rotateX(-Math.PI / 2).translate(0, 0, 0.138)), IVORY);
    this.add(place(new TorusGeometry(0.045, 0.01, 5, 10, Math.PI).translate(0, 0.05, -0.03)), DARK);
  }
  pompom(hex: number, x: number, y: number, z: number, r = 0.11): void {
    const g = new IcosahedronGeometry(r, 2);
    const at = g.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      // Every other corner is drawn in, which gives strands of paper. Equal corners of neighbouring faces get equal numbers.
      const q = Math.abs(Math.sin(at.getX(i) * 91 + at.getY(i) * 47 + at.getZ(i) * 73));
      const k = 0.72 + 0.42 * q;
      at.setXYZ(i, at.getX(i) * k, at.getY(i) * k, at.getZ(i) * k);
    }
    g.computeVertexNormals();
    this.add(g.translate(x, y, z), hex);
  }
  camera(x: number, y: number, z: number, turn: number): void {
    const place = (g: BufferGeometry): BufferGeometry => g.rotateY(turn).translate(x, y, z);
    this.add(place(new BoxGeometry(0.15, 0.09, 0.055)), DARK);
    this.add(place(new BoxGeometry(0.15, 0.025, 0.057).translate(0, 0.045, 0)), STEEL);
    this.add(place(new BoxGeometry(0.05, 0.03, 0.05).translate(0, 0.068, 0)), STEEL);
    this.add(place(new CylinderGeometry(0.034, 0.036, 0.055, 12).rotateX(Math.PI / 2).translate(0, -0.004, 0.05)), 0x3a3a3f);
    this.add(place(new CylinderGeometry(0.026, 0.026, 0.004, 12).rotateX(Math.PI / 2).translate(0, -0.004, 0.079)), 0x6fb2c4);
  }
  /** Stuffed tiger that sits and looks to the front. */
  tiger(x: number, y: number, z: number, k: number): void {
    const o = 0xf0983a;
    this.ball(o, 0.075 * k, x, y + 0.075 * k, z, 1, 1.05, 0.9);
    this.ball(0xfff3dd, 0.05 * k, x, y + 0.07 * k, z + 0.033 * k, 1, 1.1, 0.8);
    this.ball(o, 0.066 * k, x, y + 0.19 * k, z + 0.012 * k, 1.1, 0.95, 0.95);
    this.ball(0xfff3dd, 0.03 * k, x, y + 0.172 * k, z + 0.065 * k, 1.2, 0.8, 0.8);
    this.ball(DARK, 0.009 * k, x, y + 0.183 * k, z + 0.09 * k);
    for (const side of [-1, 1]) {
      this.ball(o, 0.022 * k, x + side * 0.05 * k, y + 0.246 * k, z + 0.01 * k);
      this.ball(DARK, 0.008 * k, x + side * 0.024 * k, y + 0.203 * k, z + 0.071 * k);
      this.ball(o, 0.03 * k, x + side * 0.05 * k, y + 0.03 * k, z + 0.07 * k, 0.9, 0.9, 1.2);
      this.ball(o, 0.024 * k, x + side * 0.07 * k, y + 0.105 * k, z + 0.045 * k, 0.8, 1.4, 1);
    }
    for (const e of [-1, 0, 1]) this.box(DARK, 0.008 * k, 0.03 * k, 0.006 * k, x + e * 0.019 * k, y + 0.243 * k, z + 0.05 * k);
  }
  mug(hex: number, x: number, z: number): void {
    this.tub(hex, 0.04, 0.038, TABLE_M, TABLE_M + 0.095, x, z, 12);
    this.add(new TorusGeometry(0.026, 0.007, 5, 10).translate(x + 0.045, TABLE_M + 0.05, z), hex);
  }
  books(x: number, y: number, z: number, n: number, turn: number): void {
    const covers = [0x2f6db5, 0xc94f3d, 0x3b8a55, 0xe3b23c, 0x6b4a8a, 0xf1efe8];
    for (let i = 0; i < n; i++) {
      const h = 0.028 + (i % 3) * 0.008;
      const at = y + i * 0.036 + h / 2;
      this.box(covers[(i + n) % covers.length]!, 0.19 + (i % 2) * 0.02, h, 0.26, x, at, z, turn + ((i * 7) % 5) * 0.05 - 0.1);
    }
  }
}

/** Height of the tables. */
export const TABLE_M = 0.76;
interface Counter { readonly x: number; readonly z: number; readonly w: number; readonly d: number }
export const COUNTERS: Readonly<Record<BoothKind, Counter>> = {
  cheer: { x: 0.36, z: 0.55, w: 1.75, d: 0.56 },
  band: { x: 0.92, z: 0.6, w: 0.95, d: 0.5 },
  photo: { x: 0.3, z: 0.55, w: 1.85, d: 0.56 },
  robotics: { x: 0.1, z: 0.05, w: 2.25, d: 0.6 },
  volunteer: { x: 0.36, z: 0.55, w: 1.75, d: 0.56 },
  goods: { x: 0.25, z: 0.55, w: 1.95, d: 0.6 },
};

const EAVE = { x: 1.7, back: -1.33, front: 1.22, y: 2.2 } as const;
const PEAK = { x: 0.42, z: -0.05, y: 2.96 } as const;
const BANNER_W = 3.3;
const BANNER_ASPECT = 1024 / 170;
const BANNER_AT = { x: 0, y: 2.34, z: 1.29 } as const;
const BACK_BANNER_W = 2.6;
const EASEL = { x: 1.55, y: 0.98, z: 1.2, turn: -0.16, w: 0.48 } as const;

/** Four slopes that meet in a short ridge, and the same from below. */
function canopy(b: Body): void {
  const eave = (k: number): P3 => ([[-EAVE.x, EAVE.y, EAVE.front], [EAVE.x, EAVE.y, EAVE.front], [EAVE.x, EAVE.y, EAVE.back], [-EAVE.x, EAVE.y, EAVE.back]] as const)[k % 4]!;
  const top = (k: number): P3 => [k % 4 === 0 || k % 4 === 3 ? -PEAK.x : PEAK.x, PEAK.y, PEAK.z];
  const N = 8;
  const M = 4;
  for (let side = 0; side < 4; side++) {
    const [a, c, d, e] = [eave(side), eave(side + 1), top(side + 1), top(side)];
    const at = (s: number, t: number, below: number): P3 => {
      const p = [0, 1, 2].map((i) => mix(mix(a[i]!, c[i]!, s), mix(e[i]!, d[i]!, s), t)) as unknown as [number, number, number];
      // The cloth hangs a little between its poles.
      p[1] -= 0.05 * Math.sin(Math.PI * t) * (0.4 + 0.6 * Math.sin(Math.PI * s)) + below;
      return p;
    };
    for (const under of [false, true]) {
      const position: number[] = [];
      for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) {
        const q = [at(i / N, k / M, under ? 0.012 : 0), at((i + 1) / N, k / M, under ? 0.012 : 0), at((i + 1) / N, (k + 1) / M, under ? 0.012 : 0), at(i / N, (k + 1) / M, under ? 0.012 : 0)] as const;
        for (const n of under ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) position.push(...q[n]!);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(position, 3));
      g.computeVertexNormals();
      // Lamps below shine through the cloth.
      b.add(g, 0, { tint: 1, lit: under ? 0.62 : 0.3 });
    }
  }
  // Hem with tongues in both colours. The banner covers the front.
  const tongue = (x: number, z: number, w: number, turn: number, tint: Tint): void => {
    b.box(0, w - 0.006, 0.17, 0.012, x, EAVE.y - 0.075, z, turn, { tint, lit: 0.34 });
  };
  const n = 12;
  for (let i = 0; i < n; i++) {
    const w = (2 * EAVE.x) / n;
    tongue(-EAVE.x + w * (i + 0.5), EAVE.back, w, 0, i % 2 ? 2 : 1);
  }
  const deep = EAVE.front - EAVE.back;
  for (let i = 0; i < 10; i++) for (const side of [-1, 1]) tongue(side * EAVE.x, EAVE.back + (deep / 10) * (i + 0.5), deep / 10, Math.PI / 2, i % 2 ? 2 : 1);
  b.rod(0, 0.022, [-PEAK.x, PEAK.y, PEAK.z], [PEAK.x, PEAK.y, PEAK.z], 6, { tint: 2, lit: 0.2 });
}

/** What all six tents share. */
function frame(b: Body): void {
  b.start(null);
  // The deck is cut into pieces, so that it can follow the ground: a dark frame, and planks from side to side.
  const [w, d] = DECK_HALF;
  const n = 9;
  b.add(new BoxGeometry(2 * w - 0.03, DECK_M - 0.02 + SKIRT_M, 2 * d - 0.03, 10, 1, 8).translate(0, (DECK_M - 0.02 - SKIRT_M) / 2, 0), 0x4a3a2a, { ground: true });
  for (let i = 0; i < n; i++) {
    const deep = (2 * d) / n;
    b.add(new BoxGeometry(2 * w, 0.022, deep - 0.012, 10, 1, 1).translate(0, DECK_M - 0.011, -d + deep * (i + 0.5)), PLANKS[(i * 2) % 3]!, { ground: true });
  }
  for (const x of [-POST.x, POST.x]) {
    for (const z of [POST.back, POST.front]) {
      b.box(STEEL, 0.045, EAVE.y - 0.02, 0.045, x, (EAVE.y - 0.02) / 2, z);
      b.box(DARK, 0.17, 0.022, 0.17, x, FLOOR_M + 0.011, z);
      // Bag of sand on every foot.
      b.ball(0xb9a77c, 0.1, x * 0.985, FLOOR_M + 0.05, z * 0.97, 1.15, 0.6, 0.8);
      b.rod(STEEL, 0.014, [x, 1.75, z], [x * 0.78, EAVE.y - 0.03, z], 5);
    }
    b.rod(STEEL, 0.017, [x, EAVE.y - 0.03, POST.back], [x, EAVE.y - 0.03, POST.front]);
  }
  for (const z of [POST.back, POST.front]) b.rod(STEEL, 0.017, [-POST.x, EAVE.y - 0.03, z], [POST.x, EAVE.y - 0.03, z]);
  canopy(b);
  // Back wall, with the seams of its three widths.
  b.box(0, 2 * POST.x - 0.04, 2.02, 0.014, 0, 1.13, POST.back - 0.035, 0, { tint: 2 });
  for (const x of [-0.5, 0.5]) b.box(0, 0.02, 2.02, 0.017, x, 1.13, POST.back - 0.035, 0, { tint: 1 });
  // Boards behind both banners.
  b.box(0, BANNER_W + 0.04, BANNER_W / BANNER_ASPECT + 0.04, 0.03, 0, BANNER_AT.y, BANNER_AT.z - 0.018, 0, { tint: 1 });
  for (const x of [-POST.x, POST.x]) b.rod(STEEL, 0.016, [x, EAVE.y - 0.03, POST.front], [x, BANNER_AT.y + 0.1, BANNER_AT.z - 0.03], 5);
  // Wire and sockets of the bulbs.
  for (let i = 1; i < 11; i++) {
    const [ax, ay, az] = BULBS[i - 1]!;
    const [bx, by, bz] = BULBS[i]!;
    b.rod(DARK, 0.005, [ax, ay + 0.05, az], [bx, by + 0.05, bz], 4);
  }
  for (const [x, y, z] of BULBS) b.tub(DARK, 0.014, 0.018, y + 0.022, y + 0.06, x, z, 6);
  for (const [x, y, z] of BULBS.slice(11)) b.rod(DARK, 0.004, [x, y + 0.05, z], [x, 2.72, z], 4);
  // Stand of the poster.
  b.box(DARK, EASEL.w + 0.03, EASEL.w * 1.5 + 0.03, 0.016, EASEL.x - 0.011 * Math.sin(EASEL.turn), EASEL.y, EASEL.z - 0.011 * Math.cos(EASEL.turn), EASEL.turn);
  // All three legs stay behind the poster, which is turned.
  for (const u of [-0.2, 0.2]) b.rod(WOOD, 0.012, [EASEL.x + u * 0.5, 1.42, EASEL.z - 0.06 - u * 0.5 * Math.sin(EASEL.turn)], [EASEL.x + u, FLOOR_M, EASEL.z - 0.045 - u * Math.sin(EASEL.turn)], 5);
  b.rod(WOOD, 0.012, [EASEL.x, 1.42, EASEL.z - 0.05], [EASEL.x + 0.05, FLOOR_M, EASEL.z - 0.34], 5);
}

function cheer(b: Body): void {
  b.start('cheer');
  b.table(COUNTERS.cheer);
  b.chair(0.15, -0.35, 0.2);
  b.chair(0.8, -0.4, -0.15);
  // The big drum on its cradle, turned to the visitors, with two sticks.
  b.drum(0xa3122f, 0.4, 0.5, -1.02, 0.86, 0.55, Math.PI / 2 - 0.22, 26);
  for (const x of [-1.34, -0.7]) {
    b.rod(OAK, 0.025, [x, FLOOR_M, 0.3], [x, 0.9, 0.62]);
    b.rod(OAK, 0.025, [x, FLOOR_M, 0.86], [x, 0.78, 0.44]);
  }
  for (const z of [0.36, 0.78]) b.rod(OAK, 0.02, [-1.34, 0.24, z], [-0.7, 0.24, z]);
  for (const x of [-1.12, -0.95]) { b.rod(WOOD, 0.014, [x, 1.28, 0.42], [x + 0.1, 1.3, 0.76]); b.ball(IVORY, 0.03, x + 0.1, 1.3, 0.77); }
  b.megaphone(-0.32, TABLE_M + 0.12, 0.6, 0.35, CRIMSON);
  b.megaphone(-0.02, TABLE_M + 0.12, 0.52, -0.15, GOLD);
  b.megaphone(0.25, TABLE_M + 0.12, 0.62, -0.4, CRIMSON);
  for (const [x, z, hex] of [[0.5, 0.62, 0xd81f45], [0.68, 0.5, IVORY], [0.72, 0.7, 0xd81f45], [0.5, 0.42, IVORY]] as const) b.pompom(hex, x, TABLE_M + 0.1, z);
  b.signUp(1.02, 0.58);
  // Two flags in the corners, and folded shirts on a case behind the table.
  for (const side of [-1, 1]) {
    b.rod(WOOD, 0.014, [side * 1.3, FLOOR_M, -0.96], [side * 1.12, 2.02, -0.94]);
    b.add(flagOf(side), side < 0 ? CRIMSON : IVORY);
  }
  b.box(0x8c6a44, 0.62, 0.4, 0.4, -0.55, FLOOR_M + 0.2, -0.75, 0.1);
  for (let i = 0; i < 4; i++) b.box(i % 2 ? IVORY : CRIMSON, 0.3, 0.045, 0.26, -0.68, 0.455 + i * 0.046, -0.75, 0.1 + i * 0.03);
  for (let i = 0; i < 3; i++) b.box(i % 2 ? CRIMSON : IVORY, 0.24, 0.045, 0.26, -0.37, 0.455 + i * 0.046, -0.77, 0.1);
}
/** A cloth that hangs from a leaning pole, thin as a box and bent in waves. */
function flagOf(side: number): BufferGeometry {
  const g = new BoxGeometry(0.72, 0.5, 0.008, 8, 1, 1);
  const at = g.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const s = at.getX(i) / 0.72 + 0.5;
    at.setZ(i, at.getZ(i) + 0.035 * Math.sin(s * 9) * s);
    at.setY(i, at.getY(i) - 0.06 * s);
  }
  g.computeVertexNormals();
  return g.scale(-side, 1, side < 0 ? 1 : -1).rotateY(side < 0 ? 0 : Math.PI).translate(side * 1.14 - side * 0.36, 1.72, -0.94);
}

function band(b: Body): void {
  b.start('band');
  b.table(COUNTERS.band);
  b.signUp(0.72, 0.62);
  b.box(CRIMSON, 0.13, 0.012, 0.18, 1.02, TABLE_M + 0.006, 0.6, -0.2);
  b.box(IVORY, 0.13, 0.012, 0.18, 1.06, TABLE_M + 0.018, 0.62, 0.1);
  for (let i = 0; i < 4; i++) b.rod(i % 2 ? WOOD : OAK, 0.007, [1.2 + i * 0.03, TABLE_M + 0.01, 0.42], [1.24 + i * 0.03, TABLE_M + 0.01, 0.78], 5);
  // Drum kit on a carpet.
  b.box(0x6e1f2c, 1.9, 0.012, 1.45, -0.62, FLOOR_M + 0.006, -0.12);
  b.drum(0xb3203a, 0.29, 0.36, -0.62, 0.35, 0.18, Math.PI / 2, 24);
  for (const side of [-1, 1]) b.rod(STEEL, 0.01, [-0.62 + side * 0.27, 0.3, 0.3], [-0.62 + side * 0.36, FLOOR_M + 0.01, 0.42], 5);
  b.drum(0xb3203a, 0.15, 0.2, -0.8, 0.79, 0.12, -0.28);
  b.drum(0xb3203a, 0.16, 0.22, -0.44, 0.79, 0.12, -0.28);
  b.drum(0xb3203a, 0.21, 0.36, -0.1, 0.44, -0.28, 0);
  b.drum(STEEL, 0.18, 0.13, -1.05, 0.64, -0.28, 0);
  for (const [x, z] of [[-0.1, -0.28], [-1.05, -0.28]] as const) b.tripod(STEEL, 0.008, 0.2, 0.55, x, z, 0.5);
  b.rod(STEEL, 0.012, [-0.62, 0.62, 0.14], [-0.62, 0.8, 0.12]);
  const cymbal = (x: number, y: number, z: number, r: number, tip: number): void => {
    b.add(new ConeGeometry(r, 0.035, 22, 1).rotateX(tip).translate(x, y, z), 0xd8b04a);
    b.rod(STEEL, 0.009, [x, y, z], [x, 0.3, z], 5);
    b.tripod(STEEL, 0.008, 0.2, 0.36, x, z, 0.2);
  };
  cymbal(-1.22, 1.16, 0.12, 0.21, 0.22);
  cymbal(-0.06, 1.2, 0.14, 0.23, 0.22);
  cymbal(-1.3, 0.86, -0.42, 0.16, 0);
  b.add(new ConeGeometry(0.16, 0.03, 22, 1).rotateX(Math.PI).translate(-1.3, 0.83, -0.42), 0xd8b04a);
  b.tub(DARK, 0.16, 0.16, 0.48, 0.55, -0.62, -0.62, 16);
  b.rod(STEEL, 0.02, [-0.62, 0.14, -0.62], [-0.62, 0.48, -0.62]);
  b.tripod(STEEL, 0.01, 0.22, 0.24, -0.62, -0.62);
  // Two amplifiers at the wall.
  for (const [x, y, w, h] of [[0.62, 0.3, 0.66, 0.54], [0.62, 0.7, 0.62, 0.24]] as const) {
    b.box(DARK, w, h, 0.3, x, y, -0.82);
    b.box(0x5c5a58, w - 0.07, h - 0.1, 0.012, x, y - (h < 0.3 ? 0.02 : 0), -0.665);
  }
  for (let i = 0; i < 6; i++) b.tub(GOLD, 0.013, 0.013, 0.79, 0.806, 0.42 + i * 0.08, -0.68, 8);
  // Guitar on its stand, and a microphone.
  guitar(b, 1.2, -0.62, -0.25);
  b.tub(DARK, 0.13, 0.14, FLOOR_M, FLOOR_M + 0.025, 0.2, 0.98, 16);
  b.rod(DARK, 0.011, [0.2, FLOOR_M, 0.98], [0.2, 1.36, 0.98]);
  b.rod(DARK, 0.009, [0.2, 1.36, 0.98], [0.16, 1.5, 1.1]);
  b.rod(DARK, 0.017, [0.165, 1.48, 1.085], [0.14, 1.54, 1.15], 8);
  b.ball(STEEL, 0.03, 0.137, 1.55, 1.16);
}
function guitar(b: Body, x: number, z: number, turn: number): void {
  const put = (g: BufferGeometry, hex: number): void => { b.add(g.rotateX(-0.16).rotateY(turn).translate(x, FLOOR_M + 0.12, z), hex); };
  put(new CylinderGeometry(0.17, 0.17, 0.045, 16).rotateX(Math.PI / 2).scale(1, 0.9, 1).translate(0, 0.16, 0), 0xd83a4c);
  put(new CylinderGeometry(0.13, 0.13, 0.045, 16).rotateX(Math.PI / 2).translate(0.01, 0.37, 0), 0xd83a4c);
  put(new BoxGeometry(0.13, 0.3, 0.008).translate(0.02, 0.24, 0.026), IVORY);
  put(new BoxGeometry(0.046, 0.62, 0.025).translate(0, 0.74, 0.012), 0x5b3a22);
  put(new BoxGeometry(0.07, 0.15, 0.02).translate(-0.01, 1.11, 0.004), 0xd83a4c);
  for (const y of [0.16, 0.27]) put(new BoxGeometry(0.09, 0.025, 0.012).translate(0, y, 0.032), DARK);
  for (let i = 0; i < 4; i++) put(new BoxGeometry(0.002, 0.92, 0.002).translate(-0.013 + i * 0.009, 0.64, 0.032), STEEL);
  b.tripod(DARK, 0.01, 0.22, 0.6, x, z - 0.06, 0.6);
}

function photo(b: Body): void {
  b.start('photo');
  b.table(COUNTERS.photo);
  b.chair(0.05, -0.3, 0.1);
  b.chair(0.75, -0.34, -0.2);
  b.camera(-0.38, TABLE_M + 0.05, 0.62, 0.3);
  b.camera(-0.12, TABLE_M + 0.05, 0.5, -0.1);
  b.camera(0.12, TABLE_M + 0.05, 0.64, -0.35);
  // Rolls of film, an open album and a loupe.
  for (let i = 0; i < 6; i++) b.tub(i % 2 ? 0xf0b429 : 0x2f7d46, 0.016, 0.016, TABLE_M, TABLE_M + 0.05, 0.3 + (i % 3) * 0.045, 0.44 + Math.floor(i / 3) * 0.05, 10);
  for (const side of [-1, 1]) {
    b.box(0x20262b, 0.2, 0.014, 0.26, 0.62 + side * 0.103, TABLE_M + 0.012, 0.58, 0);
    for (const z of [-0.06, 0.06]) b.box(z < 0 === side < 0 ? 0xd9d4c6 : 0x8d8a80, 0.14, 0.003, 0.09, 0.62 + side * 0.103, TABLE_M + 0.021, 0.58 + z);
  }
  b.tub(DARK, 0.032, 0.026, TABLE_M, TABLE_M + 0.05, 0.86, 0.7, 14);
  b.signUp(1.04, 0.54);
  // Camera on its legs, pointed at the visitors.
  b.tripod(DARK, 0.013, 0.32, 1.2, -1.2, 0.82, 0.3);
  b.rod(DARK, 0.016, [-1.2, 1.18, 0.82], [-1.2, 1.32, 0.82]);
  b.camera(-1.2, 1.38, 0.82, 0.25);
  // Lines on the wall from which the prints hang, and small clips.
  for (const y of [1.86, 1.28]) {
    b.rod(OAK, 0.005, [-1.44, y, PRINT_Z - 0.008], [1.44, y, PRINT_Z - 0.008], 4);
    for (let i = 0; i < 5; i++) b.box(WOOD, 0.018, 0.05, 0.014, -1.12 + i * 0.56, y - 0.005, PRINT_Z + 0.006);
  }
  // Red lamp of the darkroom and trays.
  b.box(0x2b2a2c, 0.62, 0.44, 0.4, -0.95, FLOOR_M + 0.22, -0.72);
  for (const [x, hex] of [[-1.1, 0xe9e4d6], [-0.8, 0xc8452f]] as const) { b.box(hex, 0.26, 0.05, 0.32, x, 0.5, -0.72); b.box(0x3a4a4c, 0.23, 0.006, 0.29, x, 0.525, -0.72); }
}
const PRINT_Z = POST.back + 0.0;

function robotics(b: Body): void {
  b.start('robotics');
  const desk = COUNTERS.robotics;
  b.table(desk);
  b.chair(-0.35, -0.68, 0.1);
  b.chair(0.55, -0.7, -0.1);
  // Track with a kerb, and the car that drives itself.
  b.box(DARK, TRACK.w + 0.05, 0.02, TRACK.w / 2 + 0.05, TRACK.x, FLOOR_M + 0.01, TRACK.z);
  const [cx, cz, turn] = [TRACK.x - 0.5, TRACK.z + 0.18, -0.5];
  const car = (g: BufferGeometry, hex: number): void => { b.add(g.rotateY(turn).translate(cx, FLOOR_M + 0.022, cz), hex); };
  car(new BoxGeometry(0.3, 0.035, 0.16).translate(0, 0.055, 0), 0x2453a6);
  car(new BoxGeometry(0.17, 0.045, 0.12).translate(-0.03, 0.095, 0), IVORY);
  car(new CylinderGeometry(0.03, 0.034, 0.045, 12).translate(0.02, 0.14, 0), DARK);
  car(new CylinderGeometry(0.031, 0.031, 0.012, 12).translate(0.02, 0.145, 0), 0x57d8ff);
  car(new BoxGeometry(0.02, 0.03, 0.06).translate(0.145, 0.085, 0), DARK);
  for (const u of [-0.1, 0.1]) for (const v of [-0.085, 0.085]) car(new CylinderGeometry(0.036, 0.036, 0.03, 12).rotateX(Math.PI / 2).translate(u, 0.036, v), DARK);
  for (const [x, z] of [[0.74, 0.02], [-0.78, -0.28], [0.3, 0.3]] as const) {
    b.add(new ConeGeometry(0.035, 0.1, 10).translate(TRACK.x + x, FLOOR_M + 0.072, TRACK.z + z), 0xf07a28);
  }
  // Screen on the table.
  b.box(DARK, SCREEN.w + 0.05, SCREEN.w / 2 + 0.05, 0.035, SCREEN.x, SCREEN.y, SCREEN.z - 0.02);
  b.box(DARK, 0.05, 0.12, 0.04, SCREEN.x, TABLE_M + 0.06, SCREEN.z - 0.04);
  b.box(DARK, 0.26, 0.014, 0.16, SCREEN.x, TABLE_M + 0.007, SCREEN.z - 0.03);
  // Arm that shakes hands: base, two links, joints and an open gripper towards the visitors.
  const p: readonly P3[] = [[0.72, TABLE_M + 0.12, 0.02], [0.66, TABLE_M + 0.46, -0.04], [0.74, TABLE_M + 0.5, 0.28], [0.76, TABLE_M + 0.42, 0.38]];
  b.tub(DARK, 0.1, 0.12, TABLE_M, TABLE_M + 0.05, 0.72, 0.02, 18);
  b.tub(0x2453a6, 0.07, 0.08, TABLE_M + 0.05, TABLE_M + 0.12, 0.72, 0.02, 16);
  b.rod(IVORY, 0.034, p[0]!, p[1]!, 10);
  b.rod(IVORY, 0.028, p[1]!, p[2]!, 10);
  b.rod(0x9aa3ab, 0.022, p[2]!, p[3]!, 8);
  for (const q of p) b.ball(0xf07a28, 0.043, ...q);
  for (const side of [-1, 1]) {
    b.rod(DARK, 0.011, [0.76, TABLE_M + 0.41, 0.4], [0.76 + side * 0.05, TABLE_M + 0.39, 0.45], 6);
    b.rod(DARK, 0.011, [0.76 + side * 0.05, TABLE_M + 0.39, 0.45], [0.76 + side * 0.022, TABLE_M + 0.36, 0.51], 6);
  }
  // Tool box, controller and circuit boards.
  b.box(0xc23a2c, 0.28, 0.13, 0.17, 1.06, TABLE_M + 0.065, -0.06, 0.12);
  b.rod(DARK, 0.01, [0.96, TABLE_M + 0.16, -0.05], [1.16, TABLE_M + 0.16, -0.07], 6);
  for (const [x, z, t] of [[0.32, 0.12, 0.3], [0.44, 0.2, -0.2]] as const) { b.box(0x1f7a4a, 0.13, 0.008, 0.09, x, TABLE_M + 0.006, z, t); b.box(DARK, 0.04, 0.012, 0.04, x, TABLE_M + 0.015, z, t); b.box(GOLD, 0.1, 0.01, 0.01, x, TABLE_M + 0.014, z + 0.035, t); }
  b.signUp(-0.83, 0.1);
  // Four-legged robot beside the table.
  const dog = (g: BufferGeometry, hex: number): void => { b.add(g.rotateY(0.35).translate(-1.36, FLOOR_M, 0.24), hex); };
  dog(new BoxGeometry(0.17, 0.13, 0.46).translate(0, 0.4, 0), 0xf0b429);
  dog(new BoxGeometry(0.12, 0.1, 0.12).translate(0, 0.42, 0.28), DARK);
  dog(new BoxGeometry(0.09, 0.025, 0.012).translate(0, 0.43, 0.344), 0x57d8ff);
  for (const u of [-0.12, 0.12]) for (const v of [-0.16, 0.17]) {
    dog(new CylinderGeometry(0.03, 0.022, 0.21, 8).rotateX(0.5).translate(u, 0.31, v - 0.04), DARK);
    dog(new CylinderGeometry(0.018, 0.015, 0.23, 8).rotateX(-0.45).translate(u, 0.13, v - 0.04), 0x9aa3ab);
    dog(new SphereGeometry(0.024, 8, 6).translate(u, 0.024, v + 0.01), DARK);
  }
}
const TRACK = { x: -0.05, z: 0.93, w: 1.75 } as const;
const SCREEN = { x: -0.3, y: TABLE_M + 0.3, z: 0.04, w: 0.68 } as const;

/** Where thank-you notes hang on the small tree, and which of the six. */
const TREE = { x: -1.08, z: 0.62 } as const;
const TREE_NOTES: readonly (readonly [u: number, y: number, v: number, note: number])[] = [
  [-0.26, 1.22, 0.1, 0], [0.02, 1.4, 0.2, 1], [0.26, 1.26, 0.12, 2], [-0.12, 1.04, 0.24, 3], [0.16, 1.02, 0.22, 4], [-0.3, 1.5, 0.02, 5], [0.28, 1.54, 0.02, 0], [0.0, 1.66, 0.12, 2], [-0.36, 0.98, 0.06, 4], [0.36, 1.0, 0.04, 3],
];
function volunteer(b: Body): void {
  b.start('volunteer');
  b.table(COUNTERS.volunteer);
  b.chair(0.05, -0.32, 0.1);
  b.chair(0.7, -0.36, -0.15);
  b.books(-0.32, TABLE_M, 0.56, 5, 0.1);
  b.books(-0.06, TABLE_M, 0.6, 3, -0.2);
  // Box for gifts with a heart on the front.
  b.box(0xf6f1e7, 0.26, 0.24, 0.2, 0.26, TABLE_M + 0.12, 0.56);
  b.box(DARK, 0.12, 0.004, 0.018, 0.26, TABLE_M + 0.242, 0.56);
  for (const side of [-1, 1]) b.add(new CylinderGeometry(0.036, 0.036, 0.012, 14).rotateX(Math.PI / 2).translate(0.26 + side * 0.026, TABLE_M + 0.145, 0.664), 0xd9573f);
  b.add(new BoxGeometry(0.072, 0.072, 0.012).rotateZ(Math.PI / 4).translate(0.26, TABLE_M + 0.12, 0.664), 0xd9573f);
  // Globe, pencils in a cup, flower pot.
  b.tub(OAK, 0.06, 0.07, TABLE_M, TABLE_M + 0.02, 0.56, 0.5, 14);
  b.rod(GOLD, 0.006, [0.56, TABLE_M + 0.02, 0.5], [0.56, TABLE_M + 0.09, 0.5], 6);
  b.ball(0x3f86b8, 0.095, 0.56, TABLE_M + 0.18, 0.5);
  b.ball(0x5da05a, 0.05, 0.6, TABLE_M + 0.21, 0.558, 1, 1.1, 0.45);
  b.ball(0x5da05a, 0.045, 0.515, TABLE_M + 0.15, 0.562, 1, 0.8, 0.5);
  b.tub(0x2f6db5, 0.035, 0.03, TABLE_M, TABLE_M + 0.1, 0.78, 0.66, 10);
  for (let i = 0; i < 5; i++) b.rod([0xe3b23c, 0xc94f3d, 0x3b8a55, 0x6b4a8a, 0xe3b23c][i]!, 0.005, [0.78, TABLE_M + 0.03, 0.66], [0.78 + Math.sin(i * 1.3) * 0.04, TABLE_M + 0.19, 0.66 + Math.cos(i * 1.3) * 0.03], 5);
  b.signUp(1.02, 0.56);
  // The tree of notes in its pot.
  b.tub(0xb5613a, 0.19, 0.14, FLOOR_M, FLOOR_M + 0.3, TREE.x, TREE.z, 16);
  b.tub(0x3a2a1c, 0.17, 0.17, FLOOR_M + 0.27, FLOOR_M + 0.29, TREE.x, TREE.z, 16);
  b.rod(OAK, 0.024, [TREE.x, 0.3, TREE.z], [TREE.x, 1.2, TREE.z], 7);
  for (const [u, y, v] of [[-0.34, 1.62, 0], [0.32, 1.66, 0], [0.02, 1.8, 0.08], [-0.42, 1.14, 0.04], [0.42, 1.16, 0.02], [-0.12, 1.22, 0.24], [0.2, 1.2, 0.22], [0.05, 1.5, -0.25]] as const) {
    b.rod(OAK, 0.011, [TREE.x, y - 0.42, TREE.z], [TREE.x + u, y, TREE.z + v], 5);
    b.ball(0x4f9a4c, 0.085, TREE.x + u, y + 0.02, TREE.z + v, 1.25, 0.7, 1);
    b.ball(0x68b05e, 0.06, TREE.x + u * 0.62 + 0.03, y - 0.13, TREE.z + v * 0.7, 1.2, 0.7, 1);
  }
  // Boxes of old textbooks.
  for (const [x, y, z, t] of [[-0.62, 0, -0.62, 0.1], [-1.08, 0, -0.66, -0.08], [-0.86, 0.32, -0.66, 0.04]] as const) {
    b.box(0xb98a55, 0.42, 0.3, 0.34, x, FLOOR_M + 0.15 + y, z, t);
    b.box(0xe2cfa6, 0.05, 0.302, 0.342, x, FLOOR_M + 0.15 + y, z, t);
  }
  b.books(-0.86, FLOOR_M + 0.62, -0.66, 3, 0.2);
}

function goods(b: Body): void {
  b.start('goods');
  b.table(COUNTERS.goods);
  b.chair(0.5, -0.36, -0.1);
  // Badges on their cork board, mugs, tigers, folded mufflers.
  b.box(OAK, BADGES.w + 0.04, BADGES.w / 2 + 0.04, 0.018, BADGES.x, BADGES.y, BADGES.z - 0.012);
  b.box(OAK, 0.03, 0.2, 0.16, BADGES.x, TABLE_M + 0.1, BADGES.z - 0.09);
  b.mug(CRIMSON, 0.36, 0.66);
  b.mug(IVORY, 0.48, 0.56);
  b.mug(CRIMSON, 0.36, 0.46);
  b.tiger(0.66, TABLE_M, 0.52, 1.15);
  b.tiger(0.86, TABLE_M, 0.62, 0.95);
  b.tiger(1.03, TABLE_M, 0.48, 1.05);
  for (let i = 0; i < 4; i++) { b.box(i % 2 ? IVORY : CRIMSON, 0.2, 0.04, 0.2, -0.52, TABLE_M + 0.02 + i * 0.041, 0.62, i * 0.04); b.box(i % 2 ? CRIMSON : IVORY, 0.202, 0.042, 0.03, -0.52, TABLE_M + 0.02 + i * 0.041, 0.62, i * 0.04); }
  // Rail with mufflers for trying on.
  const [rx, rz] = [-1.16, 0.62];
  for (const z of [-0.42, 0.42]) {
    b.rod(DARK, 0.015, [rx, FLOOR_M, rz + z], [rx, 1.52, rz + z]);
    b.rod(DARK, 0.015, [rx - 0.2, FLOOR_M + 0.015, rz + z], [rx + 0.2, FLOOR_M + 0.015, rz + z]);
  }
  b.rod(DARK, 0.015, [rx, 1.52, rz - 0.42], [rx, 1.52, rz + 0.42]);
  for (let i = 0; i < 5; i++) muffler(b, rx, 1.535, rz - 0.32 + i * 0.16, i % 2 ? IVORY : CRIMSON, i % 2 ? CRIMSON : IVORY, 0.68 + (i % 3) * 0.07, Math.PI / 2);
  // More of them across the wall, a shelf with caps, and the mirror.
  b.rod(DARK, 0.012, [-1.3, 1.9, -0.98], [0.62, 1.9, -0.98]);
  for (const x of [-1.3, 0.62]) b.rod(DARK, 0.01, [x, 1.9, -0.98], [x, 1.9, POST.back - 0.03], 5);
  for (let i = 0; i < 7; i++) muffler(b, -1.15 + i * 0.27, 1.912, -0.98, i % 2 ? CRIMSON : IVORY, i % 2 ? IVORY : CRIMSON, 0.62 + (i % 2) * 0.12, 0);
  b.box(OAK, 1.25, 0.03, 0.34, -0.62, 0.62, -0.86);
  for (const x of [-1.2, -0.04]) b.box(OAK, 0.03, 0.59, 0.34, x, FLOOR_M + 0.295, -0.86);
  for (let i = 0; i < 4; i++) {
    const x = -1.05 + i * 0.29;
    b.ball(i % 2 ? IVORY : CRIMSON, 0.095, x, 0.645, -0.88, 1, 0.95, 1.1);
    b.box(i % 2 ? CRIMSON : 0x5e001c, 0.13, 0.012, 0.1, x, 0.655, -0.75);
  }
  for (let i = 0; i < 3; i++) b.box(0xc49a63, 0.34, 0.26, 0.28, -1.0 + i * 0.38, FLOOR_M + 0.13, -0.86, (i - 1) * 0.06);
  b.box(OAK, 0.4, 1.36, 0.03, 1.12, 0.8, -0.78, -0.22);
  b.box(0xbfd3d8, 0.34, 1.28, 0.012, 1.12 + 0.017 * Math.sin(-0.22), 0.8, -0.78 + 0.017 * Math.cos(-0.22), -0.22);
  b.rod(OAK, 0.012, [1.16, 1.3, -0.8], [1.2, FLOOR_M, -1.02], 5);
}
const BADGES = { x: -0.06, y: TABLE_M + 0.25, z: 0.5, w: 0.7 } as const;
/** A scarf laid over a rail: two hanging ends with cross stripes and fringes. */
function muffler(b: Body, x: number, y: number, z: number, hex: number, stripe: number, long: number, turn: number): void {
  const put = (color: number, w: number, h: number, d: number, at: number, side: number): void => {
    b.add(new BoxGeometry(w, h, d).translate(0, at, side * 0.022).rotateY(turn).translate(x, y, z), color);
  };
  put(hex, 0.15, 0.022, 0.06, 0.008, 0);
  for (const side of [-1, 1]) {
    const h = side > 0 ? long : long * 0.82;
    put(hex, 0.15, h, 0.014, -h / 2, side);
    for (const up of [0.08, 0.15]) put(stripe, 0.152, 0.035, 0.017, -h + up, side);
    for (let i = 0; i < 4; i++) put(hex, 0.012, 0.05, 0.006, -h - 0.025, side * (1 + 0.02 * i));
  }
}

function merged(parts: BufferGeometry[], name: string): BufferGeometry {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error('campus_club_fair: the parts of ' + name + ' do not fit together');
  g.name = 'campus_club_fair.' + name;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function buildBody(): BufferGeometry {
  const b = new Body();
  frame(b);
  cheer(b);
  band(b);
  photo(b);
  robotics(b);
  volunteer(b);
  goods(b);
  return merged(b.parts, 'body');
}

// ---- sheets

interface Place { readonly x: number; readonly y: number; readonly z: number; readonly turn?: number; /** Leans back by this angle. */ readonly lean?: number }

class Sheets {
  readonly #position: number[] = [];
  readonly #normal: number[] = [];
  readonly #uv: number[] = [];
  readonly #part: number[] = [];

  geometry(source: BufferGeometry, kind: number, part: Part, glow: number): void {
    const g = source.index ? source.toNonIndexed() : source;
    const at = g.getAttribute('position');
    const normal = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const { u0, u1, v0, v1 } = partUv(part);
    for (let i = 0; i < at.count; i++) {
      this.#position.push(at.getX(i), at.getY(i) + LIFT_M, at.getZ(i));
      this.#normal.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      this.#uv.push(mix(u0, u1, uv.getX(i)), mix(v0, v1, uv.getY(i)));
      this.#part.push(kind, glow);
    }
    g.dispose();
    if (g !== source) source.dispose();
  }

  /** A flat print, seen from +z before it is turned. */
  print(kind: number, part: Part, w: number, h: number, at: Place, glow: number): void {
    this.geometry(flat(w, h, at), kind, part, glow);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.name = 'campus_club_fair.sheets';
    g.setAttribute('position', new Float32BufferAttribute(this.#position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.#normal, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.#uv, 2));
    g.setAttribute('aPart', new Float32BufferAttribute(this.#part, 2));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}
function flat(w: number, h: number, { x, y, z, turn = 0, lean = 0 }: Place): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-w / 2, -h / 2, 0, w / 2, -h / 2, 0, w / 2, h / 2, 0, -w / 2, -h / 2, 0, w / 2, h / 2, 0, -w / 2, h / 2, 0], 3));
  g.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  return g.rotateX(-lean).rotateY(turn).translate(x, y, z);
}
/** The skin of a drum: a disc that shows the round picture. */
function skin(r: number, tip: number, reach: number, x: number, y: number, z: number): BufferGeometry {
  // A cap of a cylinder carries the whole round picture. Turned so that it reads upright from the front.
  const g = new CylinderGeometry(r, r, 0.001, 26).toNonIndexed();
  const at = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const position: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < at.count; i += 3) {
    if (normal.getY(i) < 0.9) continue;
    for (let k = i; k < i + 3; k++) { position.push(at.getX(k), 0, at.getZ(k)); uv.push(at.getX(k) / r / 2 + 0.5, -at.getZ(k) / r / 2 + 0.5); }
  }
  g.dispose();
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(position, 3));
  out.setAttribute('normal', new Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  out.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return out.translate(0, reach, 0).rotateX(tip).translate(x, y, z);
}
const inside = ([x, y, w, h]: Part, i: number, cols: number, rows: number): Part => [x + (w / cols) * (i % cols), y + (h / rows) * Math.floor(i / cols), w / cols, h / rows];

/** How strongly the lamps and lights shine through the prints after dark. */
const GLOW = { banner: 0.95, print: 0.75, cloth: 0.42, screen: 1.5, bulb: 3.2, note: 0.6 } as const;

export function buildSheets(): BufferGeometry {
  const o = new Sheets();
  const top = BANNER_W / BANNER_ASPECT;
  for (const { id, index } of BOOTH_SITES) {
    o.print(index, bannerPart(index), BANNER_W, top, BANNER_AT, GLOW.banner);
    o.print(index, bannerPart(index), BACK_BANNER_W, BACK_BANNER_W / BANNER_ASPECT, { x: 0, y: 1.62, z: POST.back - 0.05, turn: Math.PI }, 0.25);
    o.print(index, posterPart(index), EASEL.w, EASEL.w * 1.5, EASEL, GLOW.print);
    const { x, z, w, d } = COUNTERS[id];
    const print = Math.min(1.16, w - 0.06);
    o.print(index, clothPart(index), print, print / 2, { x, y: TABLE_M - 0.33, z: z + d / 2 + 0.012 }, GLOW.cloth);
  }

  const drumTip = Math.PI / 2 - 0.22;
  o.geometry(skin(0.37, drumTip, 0.262, -1.02, 0.86, 0.55), indexOf('cheer'), DRUM_PART, GLOW.print);
  o.geometry(skin(0.27, Math.PI / 2, 0.192, -0.62, 0.35, 0.18), indexOf('band'), KICK_PART, GLOW.cloth);
  // The band shows its poster on the wall as well.
  o.print(indexOf('band'), posterPart(1), 0.6, 0.9, { x: 0.05, y: 1.45, z: POST.back - 0.018 }, 0.5);
  o.print(indexOf('cheer'), posterPart(0), 0.6, 0.9, { x: 0.05, y: 1.45, z: POST.back - 0.018 }, 0.5);
  for (const [k, y] of [[0, 1.86], [1, 1.28]] as const) {
    for (let i = 0; i < 5; i++) o.print(indexOf('photo'), photoPart((i * 2 + k * 3 + (i > 2 ? 1 : 0)) % 6), 0.42, 0.42, { x: -1.12 + i * 0.56, y: y - 0.23, z: PRINT_Z + 0.002 + (i % 2) * 0.004 }, 0.62);
  }
  o.print(indexOf('robotics'), SCREEN_PART, SCREEN.w, SCREEN.w / 2, SCREEN, GLOW.screen);
  o.print(indexOf('robotics'), posterPart(3), 0.6, 0.9, { x: 0.95, y: 1.45, z: POST.back - 0.018 }, 0.5);
  // The track lies on the ground, so it is cut into strips that follow the slope.
  const strips = 8;
  for (let i = 0; i < strips; i++) {
    const w = TRACK.w / strips;
    o.print(indexOf('robotics'), inside(TRACK_PART, i, strips, 1), w, TRACK.w / 2, { x: TRACK.x - TRACK.w / 2 + w * (i + 0.5), y: FLOOR_M + 0.0215, z: TRACK.z, lean: Math.PI / 2 }, GLOW.cloth);
  }
  for (const [u, y, v, note] of TREE_NOTES) o.print(indexOf('volunteer'), inside(NOTES_PART, note, 3, 2), 0.12, 0.12, { x: TREE.x + u, y, z: TREE.z + v + 0.05, turn: u * 0.8 }, GLOW.note);
  o.print(indexOf('volunteer'), NOTES_PART, 0.9, 0.6, { x: 0.86, y: 1.5, z: POST.back - 0.018 }, 0.5);
  o.print(indexOf('volunteer'), posterPart(4), 0.6, 0.9, { x: 0, y: 1.45, z: POST.back - 0.018 }, 0.5);
  o.print(indexOf('goods'), BADGE_PART, BADGES.w, BADGES.w / 2, { ...BADGES, lean: 0 }, GLOW.print);

  for (const [x, y, z] of BULBS) o.geometry(new SphereGeometry(0.03, 8, 6).scale(1, 1.2, 1).translate(x, y, z), EVERYONE, BULB_PART, GLOW.bulb);
  return o.build();
}

// ---- ground

/** How far the light reaches beyond the footprint of a tent, metres. */
export const POOL_REACH_M = 2.2;
/** Height above the ground, so that the lawn does not flicker through, metres. */
export const GROUND_LIFT_M = 0.02;

/**
 * One sheet for each tent, laid on the ground of its place around the deck, which has light and shade of its own.
 * localY tells the height of the ground at a point (u, v) of a tent, seen from the height of that tent.
 */
export function buildGround(localY: (index: number, u: number, v: number) => number): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const part: number[] = [];
  const outside = (u: number, v: number, halfW: number, halfD: number): number => Math.hypot(Math.max(0, Math.abs(u) - halfW), Math.max(0, Math.abs(v) - halfD));
  const smooth = (t: number): number => { const q = Math.max(0, Math.min(1, t)); return q * q * (3 - 2 * q); };
  // Lines across the sheet: closer together below the edge of the deck, and one of them exactly there.
  const lines = (inner: number, outer: number): number[] => {
    const right = [0, 0.12, 0.27, 0.45, 0.65, 0.83, 1].map((t) => mix(inner, outer, t));
    return [...right.map((q) => -q).reverse(), -inner / 3, inner / 3, ...right];
  };
  const us = lines(DECK_HALF[0], HALF_W_M + POOL_REACH_M);
  const vs = lines(DECK_HALF[1], HALF_D_M + POOL_REACH_M);
  const n = us.length - 1;
  for (const site of BOOTH_SITES) {
    const corner = (i: number, k: number): void => {
      const u = us[i]!;
      const v = vs[k]!;
      position.push(u, localY(site.index, u, v) + GROUND_LIFT_M, v);
      normal.push(0, 1, 0);
      const rim = Math.min(i, k, n - i, n - k);
      const shade = rim === 0 ? 0 : 0.42 * smooth(1 - outside(u, v, HALF_W_M - 0.2, HALF_D_M - 0.2) / 0.8);
      // More light to the front, where the bulbs hang.
      const pool = rim === 0 ? 0 : 0.3 * smooth(1 - outside(u, v - 0.5, HALF_W_M * 0.6, HALF_D_M * 0.6) / 2.2);
      part.push(site.index, shade, pool);
    };
    const below = (q: number): boolean => q >= 6 && q < n - 6;
    for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
      if (below(i) && below(k)) continue;
      corner(i, k); corner(i, k + 1); corner(i + 1, k + 1);
      corner(i, k); corner(i + 1, k + 1); corner(i + 1, k);
    }
  }
  const g = new BufferGeometry();
  g.name = 'campus_club_fair.ground';
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('aPart', new Float32BufferAttribute(part, 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
