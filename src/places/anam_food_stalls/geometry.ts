/**
 * The five stalls as four geometries, one for each draw call:
 *   body    wheels, frames, counters, griddles, pots and food (vertex colours, and how much lamp light reaches each corner)
 *   sheets  cloths, drapes, name signs, menu boards and bulbs (atlas)
 *   vinyl   clear windows of the tent and the glass in front of the food
 *   ground  shade below a stall and the pool of light around it after dark
 *
 * Every geometry holds the parts of all five stalls. The attribute aKind says which stall a corner belongs to, and the material folds
 * up the corners of the others, so each instance shows its own stall.
 *
 * Metres, feet at y = 0, guests on the side of +z. Poles reach FOOT_DEPTH_M into the ground, for places with a slope.
 */
import { BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STALL_SITES } from './sites.ts';
import type { StallKind } from './sites.ts';
import { BULB_PART, BUNSIK_DRAPE, NOTE_PART, OPEN_PART, TENT_DRAPE, TENT_SKIRT, clothPart, menuPart, partUv, signPart } from './textures.ts';
import type { Part } from './textures.ts';

export const STALL_HEIGHT_M = 2.75;
export const FOOT_DEPTH_M = 0.4;

type P3 = readonly [x: number, y: number, z: number];
const indexOf = (kind: StallKind): number => STALL_SITES.find((s) => s.kind === kind)!.index;

const STEEL = 0xb9bec2;
const IRON = 0x2b2a2c;
const POLE = 0x8b9094;
const RUBBER = 0x1c1b1c;
const WOOD = 0xa87642;
const CRIMSON = 0x8b0029;
const CREAM = 0xf2e8d2;
const GOLDEN = 0xd08a3a;
const CRUST = 0xa55f22;
const RED_SAUCE = 0xc4281a;

/** Bulbs of each stall. They hang below the front edge of the roof and inside. */
function lampsOf(kind: StallKind): readonly P3[] {
  const row = (n: number, half: number, y: number, z: number): P3[] => Array.from({ length: n }, (_, i): P3 => {
    const t = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    return [t * half, y - 0.05 * (1 - t * t), z];
  });
  switch (kind) {
    case 'toast': return row(7, 0.92, 1.93, 0.66);
    case 'bungeo': return row(6, 0.86, 1.86, 0.66);
    case 'tent': return [...row(9, 1.34, 1.96, 1.0), [-0.6, 1.86, 0.05], [0.6, 1.86, 0.05]];
    case 'bunsik': return row(8, 1.1, 1.87, 0.78);
    case 'cupbap': return row(7, 0.95, 1.95, 0.7);
  }
}

// ---- body

/** Lamp light at a point with a normal, 0..1. */
function lampLight(lamps: readonly P3[], x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  let sum = 0;
  for (const [lx, ly, lz] of lamps) {
    const dx = lx - x;
    const dy = ly - y;
    const dz = lz - z;
    const q = dx * dx + dy * dy + dz * dz;
    const facing = Math.max(0, (dx * nx + dy * ny + dz * nz) / Math.sqrt(q + 1e-6));
    sum += (0.12 + 0.88 * facing) / (0.45 + q);
  }
  return Math.min(1, (sum / Math.sqrt(lamps.length)) * 0.62);
}

class Body {
  readonly parts: BufferGeometry[] = [];
  #kind = 0;
  #lamps: readonly P3[] = [];

  start(kind: StallKind): void {
    this.#kind = indexOf(kind);
    this.#lamps = lampsOf(kind);
  }

  add(source: BufferGeometry, hex: number): void {
    const g = source.index ? source.toNonIndexed() : source;
    if (g !== source) source.dispose();
    g.deleteAttribute('uv');
    const at = g.getAttribute('position');
    const normal = g.getAttribute('normal');
    const c = new Color(hex);
    const colors = new Float32Array(at.count * 3);
    const lit = new Float32Array(at.count);
    for (let i = 0; i < at.count; i++) {
      c.toArray(colors, i * 3);
      lit[i] = lampLight(this.#lamps, at.getX(i), at.getY(i), at.getZ(i), normal.getX(i), normal.getY(i), normal.getZ(i));
    }
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    g.setAttribute('aLit', new Float32BufferAttribute(lit, 1));
    g.setAttribute('aKind', new Float32BufferAttribute(new Float32Array(at.count).fill(this.#kind), 1));
    this.parts.push(g);
  }

  /** A box by its middle. Wide boxes are cut into pieces, so that the light of the lamps falls off along them. */
  box(hex: number, w: number, h: number, d: number, x: number, y: number, z: number, turn = 0): void {
    this.add(new BoxGeometry(w, h, d, Math.max(1, Math.round(w / 0.35)), Math.max(1, Math.round(h / 0.35)), 1).rotateY(turn).translate(x, y, z), hex);
  }
  tub(hex: number, top: number, bottom: number, low: number, high: number, x: number, z: number, sides = 12, open = false): void {
    this.add(new CylinderGeometry(top, bottom, high - low, sides, 1, open).translate(x, (low + high) / 2, z), hex);
  }
  rod(hex: number, r: number, a: P3, b: P3, sides = 7): void {
    const from = new Vector3(...a);
    const way = new Vector3(...b).sub(from);
    const g = new CylinderGeometry(r, r, way.length(), sides);
    g.applyMatrix4(new Matrix4().compose(from.addScaledVector(way, 0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.clone().normalize()), new Vector3(1, 1, 1)));
    this.add(g, hex);
  }
  ball(hex: number, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, turn = 0): void {
    this.add(new SphereGeometry(r, 9, 6).scale(sx, sy, sz).rotateY(turn).translate(x, y, z), hex);
  }
  /** A spoked wheel that rolls along x. */
  wheel(r: number, x: number, z: number, hub: number): void {
    this.add(new TorusGeometry(r - 0.025, 0.025, 6, 20).translate(x, r, z), RUBBER);
    this.add(new CylinderGeometry(0.04, 0.04, 0.09, 8).rotateX(Math.PI / 2).translate(x, r, z), hub);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 4;
      const u = Math.cos(a) * (r - 0.03);
      const v = Math.sin(a) * (r - 0.03);
      this.rod(STEEL, 0.006, [x - u, r - v, z], [x + u, r + v, z], 4);
    }
  }
  gasTank(x: number, z: number): void {
    this.tub(0x7d8488, 0.14, 0.14, 0.05, 0.5, x, z, 12);
    this.ball(0x7d8488, 0.14, x, 0.5, z, 1, 0.45, 1);
    this.tub(0x4b5054, 0.05, 0.05, 0.54, 0.62, x, z, 8);
  }
  bottle(hex: number, cap: number, x: number, z: number, low: number, h = 0.21, r = 0.032): void {
    this.tub(hex, r, r, low, low + h * 0.62, x, z, 8);
    this.tub(hex, r * 0.38, r, low + h * 0.62, low + h * 0.82, x, z, 8);
    this.tub(cap, r * 0.42, r * 0.42, low + h * 0.82, low + h, x, z, 6);
  }
  stool(x: number, z: number): void {
    this.tub(0x2f62ad, 0.15, 0.15, 0.4, 0.44, x, z, 12);
    this.tub(0x26518f, 0.11, 0.17, 0.02, 0.4, x, z, 8, true);
  }
  /** Four poles that reach into the ground. */
  poles(halfW: number, back: number, front: number, backTop: number, frontTop: number, hex = POLE, low = -FOOT_DEPTH_M): void {
    for (const side of [-1, 1]) {
      this.rod(hex, 0.021, [side * halfW, low, back], [side * halfW, backTop, back]);
      this.rod(hex, 0.021, [side * halfW, low, front], [side * halfW, frontTop, front]);
      this.rod(hex, 0.016, [side * halfW, backTop, back], [side * halfW, frontTop, front]);
    }
    this.rod(hex, 0.016, [-halfW, backTop, back], [halfW, backTop, back]);
    this.rod(hex, 0.016, [-halfW, frontTop, front], [halfW, frontTop, front]);
  }
  /** Case of a name sign, and the wire of the bulbs. */
  signCase(q: SignPlace, hex: number): void {
    this.box(hex, q.w + 0.05, q.w / SIGN_ASPECT + 0.05, 0.07, 0, q.y, q.z - 0.041);
  }
  wire(kind: StallKind): void {
    const lamps = lampsOf(kind).filter((p, _i, all) => p[2] === all[0]![2]);
    for (let i = 1; i < lamps.length; i++) {
      const [ax, ay, az] = lamps[i - 1]!;
      const [bx, by, bz] = lamps[i]!;
      this.rod(IRON, 0.005, [ax, ay + 0.07, az], [bx, by + 0.07, bz], 4);
    }
    for (const [x, y, z] of lampsOf(kind)) this.tub(IRON, 0.016, 0.02, y + 0.03, y + 0.075, x, z, 6);
  }
  menuBack(kind: StallKind): void {
    const { x, y, z, turn } = MENU_PLACES[kind];
    this.box(0x5b3a22, MENU_W + 0.04, MENU_H + 0.04, 0.02, x - 0.013 * Math.sin(turn), y, z - 0.013 * Math.cos(turn), turn);
  }
}

const SIGN_ASPECT = 1024 / 144;
const MENU_W = 0.42;
const MENU_H = (MENU_W * 304) / 204;
interface SignPlace { readonly w: number; readonly y: number; readonly z: number }
/** Middle of the front of every name sign. */
const SIGN_PLACES: Readonly<Record<StallKind, SignPlace>> = {
  toast: { w: 1.9, y: 2.3, z: 0.735 },
  bungeo: { w: 1.7, y: 2.16, z: 0.745 },
  tent: { w: 2.5, y: 2.33, z: 1.115 },
  bunsik: { w: 2.2, y: 2.2, z: 0.875 },
  cupbap: { w: 1.9, y: 2.31, z: 0.78 },
};
const MENU_PLACES: Readonly<Record<StallKind, { readonly x: number; readonly y: number; readonly z: number; readonly turn: number }>> = {
  toast: { x: 0.76, y: 1.44, z: 0.6, turn: -0.16 },
  bungeo: { x: 0.7, y: 1.36, z: 0.62, turn: -0.16 },
  tent: { x: 0.92, y: 1.46, z: 1.03, turn: -0.12 },
  bunsik: { x: 0.98, y: 1.42, z: 0.74, turn: -0.14 },
  cupbap: { x: 0.78, y: 1.46, z: 0.62, turn: -0.16 },
};

function toastBody(b: Body): void {
  b.start('toast');
  b.box(CRIMSON, 1.86, 0.52, 0.84, 0, 0.62, -0.06);
  b.box(CREAM, 1.88, 0.05, 0.86, 0, 0.42, -0.06);
  b.box(STEEL, 1.98, 0.045, 1.0, 0, 0.905, 0);
  for (const x of [-0.62, 0.62]) for (const z of [-0.5, 0.39]) b.wheel(0.3, x, z, CRIMSON);
  b.poles(0.93, -0.42, 0.5, 2.1, 2.1, STEEL, 0.9);
  // Griddle with bread, eggs and cabbage.
  b.box(IRON, 0.98, 0.05, 0.6, -0.3, 0.95, 0.06);
  for (const [x, z, t] of [[-0.66, 0.18, 0.1], [-0.49, 0.19, -0.05], [-0.65, -0.03, 0.04], [-0.48, -0.04, 0.16]] as const) {
    b.box(GOLDEN, 0.13, 0.03, 0.14, x, 0.99, z, t);
    b.box(0xf3cf8a, 0.105, 0.032, 0.115, x, 0.9905, z, t);
  }
  for (const [x, z] of [[-0.24, 0.18], [-0.05, 0.16], [-0.22, -0.04]] as const) {
    b.box(0xf4c63a, 0.15, 0.022, 0.14, x, 0.987, z, x * 2);
    b.box(0x7fae45, 0.05, 0.026, 0.04, x + 0.02, 0.989, z + 0.02, 0.5);
  }
  b.box(STEEL, 0.1, 0.008, 0.09, 0.06, 0.985, -0.08, 0.3);
  b.rod(WOOD, 0.011, [0.09, 0.99, -0.1], [0.24, 1.08, -0.24], 6);
  // A finished toast in its paper cup, twice.
  for (const x of [0.36, 0.52]) {
    b.tub(0xffffff, 0.055, 0.042, 0.93, 1.03, x, 0.3, 10);
    b.box(GOLDEN, 0.1, 0.12, 0.022, x, 1.07, 0.3, 0.35);
    b.box(0xf4c63a, 0.09, 0.115, 0.016, x + 0.005, 1.072, 0.32, 0.35);
  }
  b.bottle(0xc8261b, 0xffffff, 0.3, 0.02, 0.93);
  b.bottle(0xf0b429, 0xffffff, 0.39, 0.02, 0.93);
  b.bottle(0xf5efe0, 0xc8261b, 0.48, 0.02, 0.93);
  b.tub(STEEL, 0.15, 0.11, 0.93, 1.03, 0.74, 0.02, 14);
  b.ball(0xbfd98a, 0.13, 0.74, 1.02, 0.02, 1, 0.55, 1);
  for (const [x, y] of [[-0.78, 0.99], [-0.66, 0.99], [-0.72, 1.105]] as const) b.box(0xf6ead0, 0.11, 0.11, 0.24, x, y, -0.36);
  for (const [x, z] of [[0.36, -0.34], [0.46, -0.36], [0.56, -0.33]] as const) b.box(0x8fc3e8, 0.075, 0.16, 0.075, x, 1.01, z);
  b.gasTank(0, -0.62);
  b.signCase(SIGN_PLACES.toast, 0x5e001c);
  b.menuBack('toast');
  b.wire('toast');
}

/** A fish bread lying on its side, head towards the angle turn. */
function fish(b: Body, x: number, y: number, z: number, turn: number, hex = GOLDEN): void {
  b.ball(hex, 0.062, x, y, z, 1.25, 0.42, 0.72, turn);
  const tail = new ConeGeometry(0.045, 0.06, 4).rotateZ(-Math.PI / 2).scale(1, 0.45, 1).translate(-0.085, 0, 0).rotateY(turn).translate(x, y, z);
  b.add(tail, CRUST);
}
function bungeoBody(b: Body): void {
  b.start('bungeo');
  // Two-wheeled handcart: bed of planks, blue frame, handles to the left, a prop below them.
  b.box(WOOD, 1.72, 0.05, 0.98, 0.06, 0.6, 0);
  for (const z of [-0.47, 0.47]) {
    b.box(0x2f62ad, 1.78, 0.09, 0.04, 0.06, 0.55, z);
    b.rod(0x2f62ad, 0.022, [-0.8, 0.56, z * 0.85], [-1.16, 0.66, z * 0.85]);
    b.wheel(0.34, 0.22, z * 1.2, 0x2f62ad);
    b.rod(0x2f62ad, 0.02, [-0.74, 0.02, z * 0.8], [-0.74, 0.54, z * 0.8]);
  }
  b.rod(0x2f62ad, 0.022, [-1.16, 0.66, -0.4], [-1.16, 0.66, 0.4]);
  b.rod(IRON, 0.02, [0.22, 0.34, -0.56], [0.22, 0.34, 0.56]);
  b.box(0xc23a1c, 1.62, 0.24, 0.9, 0.06, 0.745, 0);
  b.box(STEEL, 1.7, 0.03, 0.98, 0.06, 0.88, 0);
  b.poles(0.88, -0.44, 0.52, 1.98, 1.98, 0x2f62ad, 0.55);
  // Cast iron moulds in two rows, three of them open.
  b.box(IRON, 0.8, 0.06, 0.52, -0.38, 0.925, -0.02);
  for (let i = 0; i < 5; i++) {
    for (const z of [-0.14, 0.1]) {
      const x = -0.7 + i * 0.16;
      b.box(0x3a3638, 0.14, 0.035, 0.2, x, 0.97, z);
      const open = (i * 2 + (z > 0 ? 1 : 0)) % 4 === 1;
      if (open) {
        b.box(0x3a3638, 0.14, 0.2, 0.028, x, 1.08, z - 0.11);
        fish(b, x, 0.995, z, Math.PI / 2);
      }
    }
  }
  // Rack with what is done.
  b.box(STEEL, 0.5, 0.012, 0.3, 0.34, 0.99, 0.28);
  for (const x of [0.11, 0.57]) for (const z of [0.16, 0.4]) b.rod(STEEL, 0.006, [x, 0.89, z], [x, 0.99, z], 4);
  for (let i = 0; i < 7; i++) fish(b, 0.17 + (i % 4) * 0.115, 1.022 + (i > 3 ? 0.045 : 0), 0.24 + (i > 3 ? 0.06 : 0) + (i % 2) * 0.03, 1.45 + (i % 3) * 0.12, i % 3 ? GOLDEN : 0xc27a2c);
  // Hot plate for hotteok.
  b.tub(IRON, 0.22, 0.22, 0.895, 0.94, 0.42, -0.2, 18);
  for (const [x, z] of [[0.33, -0.13], [0.5, -0.12], [0.36, -0.29], [0.51, -0.28]] as const) b.tub(x < 0.4 ? 0xe0a14e : 0xc47e30, 0.062, 0.062, 0.94, 0.962, x, z, 12);
  // Brass kettle with batter, bowl of red beans, paper bags.
  b.ball(0xe2b53c, 0.1, -0.68, 0.99, -0.36, 1, 0.9, 1);
  b.rod(0xe2b53c, 0.014, [-0.6, 1.0, -0.36], [-0.49, 1.07, -0.36], 6);
  b.add(new TorusGeometry(0.075, 0.008, 5, 12, Math.PI).translate(-0.68, 1.06, -0.36), 0xb98f28);
  b.tub(STEEL, 0.1, 0.075, 0.895, 0.97, -0.4, -0.37, 12);
  b.ball(0x4a1712, 0.085, -0.4, 0.965, -0.37, 1, 0.4, 1);
  for (let i = 0; i < 3; i++) b.box(0xd9b98a, 0.13, 0.16, 0.02, 0.78, 0.98, -0.02 + i * 0.03, 0.1 * i);
  b.gasTank(-0.42, -0.2);
  b.signCase(SIGN_PLACES.bungeo, 0x7a2f0a);
  b.menuBack('bungeo');
  b.wire('bungeo');
}

const TENT = { x: 1.5, back: -1.12, front: 1.06, eave: 2.08, ridge: 2.62 } as const;
function tentBody(b: Body): void {
  b.start('tent');
  b.poles(TENT.x, TENT.back, TENT.front, TENT.eave, TENT.eave);
  const mid = (TENT.back + TENT.front) / 2;
  for (const x of [-TENT.x, 0, TENT.x]) {
    b.rod(POLE, 0.016, [x, TENT.eave, TENT.back], [x, TENT.ridge, mid]);
    b.rod(POLE, 0.016, [x, TENT.eave, TENT.front], [x, TENT.ridge, mid]);
  }
  b.rod(POLE, 0.018, [-TENT.x, TENT.ridge, mid], [TENT.x, TENT.ridge, mid]);
  // Counter where the guests sit, and the kitchen behind it.
  b.box(0xc9ced1, 2.56, 0.04, 0.52, 0, 0.8, 0.28);
  b.box(0x9c4a1a, 2.44, 0.12, 0.44, 0, 0.72, 0.28);
  for (const x of [-1.18, 0, 1.18]) b.box(POLE, 0.04, 0.7 + FOOT_DEPTH_M, 0.36, x, (0.7 - FOOT_DEPTH_M) / 2, 0.28);
  b.box(0x8d9498, 2.3, 0.86 + FOOT_DEPTH_M, 0.44, 0, (0.86 - FOOT_DEPTH_M) / 2, -0.76);
  b.box(STEEL, 2.36, 0.03, 0.5, 0, 0.875, -0.76);
  // Fish cake pot: skewers that lean on the edge of the broth.
  b.box(STEEL, 0.78, 0.17, 0.42, -0.72, 0.9, 0.28);
  b.box(0xb98a4a, 0.72, 0.012, 0.36, -0.72, 0.986, 0.28);
  for (let i = 0; i < 9; i++) {
    const x = -1.02 + i * 0.075;
    const back = i % 2 ? 0.03 : -0.02;
    b.rod(WOOD, 0.005, [x, 0.97, 0.26 + back], [x + 0.02, 1.2, 0.4 + back], 4);
    b.box(i % 3 ? 0xe6c48a : 0xf0dcb4, 0.045, 0.1, 0.022, x + 0.006, 1.02, 0.3 + back, 0.1);
  }
  for (const x of [-0.95, -0.55]) b.ball(0xf4f1e6, 0.05, x, 0.985, 0.16, 1.2, 0.5, 1);
  // Udon for two, side dishes, green bottles and glasses.
  for (const x of [-0.02, 0.4]) {
    b.tub(0xf2efe6, 0.105, 0.06, 0.82, 0.9, x, 0.32, 14);
    b.tub(0xc98a34, 0.092, 0.092, 0.885, 0.893, x, 0.32, 14);
    for (let i = 0; i < 3; i++) b.add(new TorusGeometry(0.03 + i * 0.017, 0.008, 4, 14).rotateX(Math.PI / 2).translate(x + (i - 1) * 0.01, 0.897, 0.32), 0xf7e9c2);
    b.box(0x5f8f3a, 0.05, 0.006, 0.02, x + 0.03, 0.91, 0.34, 0.6);
    b.rod(0xb23a2a, 0.005, [x + 0.12, 0.83, 0.2], [x + 0.14, 0.83, 0.42], 4);
  }
  b.tub(0xffffff, 0.09, 0.07, 0.82, 0.835, 0.72, 0.2, 14);
  for (let i = 0; i < 5; i++) b.box(0xf2c94a, 0.028, 0.03, 0.09, 0.665 + i * 0.03, 0.85, 0.2, 0.1);
  for (const [x, z] of [[0.62, 0.4], [0.86, 0.34], [1.04, 0.22]] as const) b.bottle(0x2f7d46, 0x2f7d46, x, z, 0.82, 0.25, 0.036);
  for (const [x, z] of [[0.7, 0.45], [0.94, 0.42], [0.22, 0.46]] as const) b.tub(0xdfeaea, 0.022, 0.018, 0.82, 0.87, x, z, 8);
  // Behind the counter: a burner with a big pot, crates and plates.
  b.tub(STEEL, 0.23, 0.23, 0.92, 1.18, -0.68, -0.76, 18);
  b.tub(0xd6dadc, 0.24, 0.24, 1.18, 1.2, -0.68, -0.76, 18);
  b.ball(IRON, 0.03, -0.68, 1.22, -0.76);
  b.tub(IRON, 0.18, 0.18, 0.89, 0.92, -0.05, -0.76, 14);
  b.tub(0x3b3a3c, 0.19, 0.14, 0.92, 0.98, -0.05, -0.76, 16);
  b.box(0xf2c94a, 0.2, 0.03, 0.12, -0.05, 0.985, -0.76, 0.4);
  for (let i = 0; i < 6; i++) b.tub(0xf6f3ea, 0.09, 0.075, 0.89 + i * 0.022, 0.908 + i * 0.022, 0.42, -0.78, 14);
  b.box(0x2f7d46, 0.4, 0.24, 0.3, 0.86, 1.01, -0.78);
  for (let i = 0; i < 6; i++) b.tub(0x7fbf8f, 0.02, 0.03, 1.12, 1.2, 0.72 + (i % 3) * 0.14, i < 3 ? -0.85 : -0.71, 6);
  for (const x of [-0.95, -0.34, 0.27, 0.88]) b.stool(x, 0.83);
  b.gasTank(-1.3, -0.72);
  // The menu board hangs from the front edge of the roof.
  const board = MENU_PLACES.tent;
  for (const x of [-0.17, 0.17]) b.rod(IRON, 0.004, [board.x + x, board.y + MENU_H / 2, board.z], [board.x + x, TENT.eave, TENT.front], 4);
  b.signCase(SIGN_PLACES.tent, 0x7a2404);
  b.menuBack('tent');
  b.wire('tent');
}

function bunsikBody(b: Body): void {
  b.start('bunsik');
  b.box(0xe9e4d6, 2.28, 0.74, 0.84, 0, 0.47, -0.02);
  b.box(0x55504a, 2.24, 0.12, 0.8, 0, 0.08, -0.02);
  b.box(STEEL, 2.4, 0.05, 1.0, 0, 0.865, 0.02);
  for (const x of [-1.0, 1.0]) for (const z of [-0.3, 0.26]) b.wheel(0.12, x, z > 0 ? 0.44 : -0.48, IRON);
  b.poles(1.12, -0.5, 0.66, 2.3, 2.02, POLE, -0.02);
  // Rice cakes in red sauce, a wide shallow pan.
  b.box(STEEL, 0.86, 0.09, 0.56, -0.62, 0.92, 0.12);
  b.box(RED_SAUCE, 0.8, 0.012, 0.5, -0.62, 0.962, 0.12);
  for (let i = 0; i < 24; i++) {
    const a = Math.sin(i * 12.9898) * 43758.5453;
    const r = a - Math.floor(a);
    const x = -0.95 + (i % 6) * 0.132 + r * 0.03;
    const z = -0.06 + Math.floor(i / 6) * 0.12 + r * 0.03;
    const turn = r * 3.1;
    b.rod(i % 5 === 4 ? 0xe9b45e : 0xe85a34, 0.017, [x - 0.05 * Math.cos(turn), 0.976, z - 0.05 * Math.sin(turn)], [x + 0.05 * Math.cos(turn), 0.98, z + 0.05 * Math.sin(turn)], 6);
  }
  for (const [x, z] of [[-0.8, 0.03], [-0.42, 0.21]] as const) b.ball(0xfbf6ea, 0.034, x, 0.985, z, 1, 0.8, 1.25);
  b.rod(STEEL, 0.008, [-0.34, 0.98, 0.1], [-0.18, 1.12, -0.06], 5);
  // Fish cakes in broth.
  b.box(STEEL, 0.48, 0.16, 0.5, 0.12, 0.95, 0.12);
  b.box(0xb98a4a, 0.43, 0.012, 0.45, 0.12, 1.03, 0.12);
  for (let i = 0; i < 6; i++) {
    const x = -0.05 + i * 0.066;
    b.rod(WOOD, 0.005, [x, 1.0, 0.12], [x + 0.015, 1.24, 0.27], 4);
    b.box(0xe6c48a, 0.042, 0.1, 0.022, x + 0.004, 1.06, 0.16, 0.1);
  }
  // Fried things on a tray behind glass.
  b.box(STEEL, 0.62, 0.04, 0.5, 0.78, 0.91, 0.12);
  for (let i = 0; i < 15; i++) {
    const x = 0.55 + (i % 5) * 0.112;
    const z = -0.02 + Math.floor(i / 5) * 0.14;
    if (i % 3 === 0) b.ball(0xd99a3c, 0.05, x, 0.96, z, 1.1, 0.7, 0.9);
    else b.box(i % 3 === 1 ? GOLDEN : 0xe3ab52, 0.045, 0.045, 0.12, x, 0.955, z, 0.2 * (i % 4));
  }
  // At the back: soup pot, a stack of green dishes, sauce.
  b.tub(STEEL, 0.17, 0.17, 0.89, 1.1, -0.86, -0.3, 16);
  for (let i = 0; i < 7; i++) b.tub(i % 2 ? 0x8fbf6a : 0xa9cf86, 0.1, 0.085, 0.89 + i * 0.02, 0.907 + i * 0.02, 0.3, -0.32, 12);
  b.bottle(0xc8261b, 0xffffff, 0.56, -0.32, 0.89, 0.24, 0.036);
  b.bottle(0x3a2416, 0xc8261b, 0.66, -0.32, 0.89, 0.24, 0.036);
  b.tub(0xf2efe6, 0.045, 0.04, 0.89, 0.99, 0.82, -0.3, 10);
  for (let i = 0; i < 5; i++) b.rod(WOOD, 0.004, [0.82, 0.95, -0.3], [0.79 + i * 0.015, 1.07, -0.31 + (i % 2) * 0.03], 4);
  b.gasTank(0.5, -0.66);
  b.signCase(SIGN_PLACES.bunsik, 0x7d130c);
  b.menuBack('bunsik');
  b.wire('bunsik');
}

function cupbapBody(b: Body): void {
  b.start('cupbap');
  const navy = 0x1d2f5c;
  b.box(navy, 1.94, 0.6, 0.9, 0, 0.6, -0.04);
  b.box(0xd9912e, 1.96, 0.04, 0.92, 0, 0.8, -0.04);
  b.box(0x3b2a1c, 2.06, 0.045, 1.02, 0, 0.92, 0);
  for (const x of [-0.6, 0.6]) for (const z of [-0.52, 0.44]) b.wheel(0.22, x, z, 0xd9912e);
  b.poles(0.96, -0.46, 0.54, 2.12, 2.12, 0x2a2d33, 0.9);
  b.box(navy, 2.1, 0.05, 1.3, 0, 2.15, 0.05);
  // Row of cups: rice, three slices of ham, sauce and yolk.
  for (let i = 0; i < 5; i++) {
    const x = -0.82 + i * 0.17;
    const z = 0.32;
    b.tub(0xf6f1e7, 0.066, 0.048, 0.943, 1.06, x, z, 12);
    b.tub(CRIMSON, 0.0635, 0.058, 0.985, 1.02, x, z, 12, true);
    b.ball(0xfffaf0, 0.06, x, 1.058, z, 1, 0.45, 1);
    for (let k = 0; k < 3; k++) b.box(0xdc8478, 0.05, 0.014, 0.036, x - 0.022 + k * 0.02, 1.088 + k * 0.004, z - 0.02 + k * 0.012, 0.5 * k);
    b.ball(0xffb92e, 0.018, x + 0.018, 1.094, z + 0.028, 1, 0.7, 1);
  }
  // Griddle with ham, rice cooker, tins, sauces.
  b.box(IRON, 0.62, 0.05, 0.4, -0.55, 0.965, -0.12);
  for (let i = 0; i < 8; i++) b.box(i % 3 ? 0xdc8478 : 0xc46a5a, 0.1, 0.016, 0.075, -0.77 + (i % 4) * 0.14, 0.998, -0.2 + Math.floor(i / 4) * 0.15, 0.08 * (i % 3));
  b.tub(0xf4f4f2, 0.17, 0.155, 0.943, 1.15, 0.02, -0.16, 18);
  b.ball(0xe4e6e8, 0.17, 0.02, 1.15, -0.16, 1, 0.4, 1);
  b.tub(0x3a3d42, 0.03, 0.03, 1.21, 1.235, 0.02, -0.16, 8);
  for (const [x, y] of [[0.34, 0.985], [0.46, 0.985], [0.58, 0.985], [0.4, 1.07], [0.52, 1.07], [0.46, 1.155]] as const) {
    b.box(0x1f4f9c, 0.1, 0.075, 0.07, x, y, -0.2);
    b.box(0xf2c33a, 0.102, 0.022, 0.072, x, y, -0.2);
  }
  b.bottle(0xfdf6dc, 0xc8261b, 0.12, 0.22, 0.943, 0.23, 0.036);
  b.bottle(0x2a1710, 0xf2c33a, 0.22, 0.24, 0.943, 0.23, 0.034);
  b.bottle(0xc8261b, 0x2f7d46, 0.32, 0.22, 0.943, 0.23, 0.034);
  b.tub(STEEL, 0.05, 0.045, 0.943, 1.05, 0.44, 0.24, 10);
  for (let i = 0; i < 5; i++) b.rod(0xe9e4d6, 0.005, [0.44, 0.99, 0.24], [0.4 + i * 0.02, 1.13, 0.23 + (i % 2) * 0.025], 4);
  b.gasTank(-0.1, -0.68);
  b.signCase(SIGN_PLACES.cupbap, 0x0c1530);
  b.menuBack('cupbap');
  b.wire('cupbap');
}

function merged(parts: BufferGeometry[], name: string): BufferGeometry {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error('anam_food_stalls: the parts of ' + name + ' do not fit together');
  g.name = 'anam_food_stalls.' + name;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function buildBody(): BufferGeometry {
  const b = new Body();
  toastBody(b);
  bungeoBody(b);
  tentBody(b);
  bunsikBody(b);
  cupbapBody(b);
  return merged(b.parts, 'body');
}

// ---- surfaces

/** A bent surface: s runs to the right and t upwards for somebody who looks at its front, both 0..1. */
type Bent = (s: number, t: number) => P3;

class Surfaces {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly glow: number[] = [];
  readonly kind: number[] = [];

  add(kind: StallKind, at: Bent, nu: number, nv: number, part: Part = BULB_PART, glow = 1): void {
    const { u0, u1, v0, v1 } = partUv(part);
    const k = indexOf(kind);
    const e = 0.002;
    const corner = (s: number, t: number): void => {
      const [x, y, z] = at(s, t);
      const [ax, ay, az] = at(s - e, t);
      const [bx, by, bz] = at(s + e, t);
      const [cx, cy, cz] = at(s, t - e);
      const [dx, dy, dz] = at(s, t + e);
      const n = new Vector3(bx - ax, by - ay, bz - az).cross(new Vector3(dx - cx, dy - cy, dz - cz)).normalize();
      this.position.push(x, y, z);
      this.normal.push(n.x, n.y, n.z);
      this.uv.push(u0 + (u1 - u0) * s, v0 + (v1 - v0) * t);
      this.glow.push(glow);
      this.kind.push(k);
    };
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const [s0, s1, t0, t1] = [i / nu, (i + 1) / nu, j / nv, (j + 1) / nv];
        corner(s0, t0); corner(s1, t0); corner(s1, t1);
        corner(s0, t0); corner(s1, t1); corner(s0, t1);
      }
    }
  }
  /** Flat piece by its middle, turned about y. */
  flat(kind: StallKind, w: number, h: number, x: number, y: number, z: number, turn: number, part: Part, glow: number): void {
    this.add(kind, (s, t) => [x + (s - 0.5) * w * Math.cos(turn), y + (t - 0.5) * h, z - (s - 0.5) * w * Math.sin(turn)], 1, 1, part, glow);
  }
  bulbs(kind: StallKind): void {
    for (const [x, y, z] of lampsOf(kind)) {
      this.add(kind, (s, t) => {
        const a = s * Math.PI * 2;
        const v = (t - 0.5) * Math.PI;
        return [x + 0.036 * Math.cos(v) * Math.sin(a), y + 0.044 * Math.sin(v), z + 0.036 * Math.cos(v) * Math.cos(a)];
      }, 7, 5, BULB_PART, 3.2);
    }
  }
  /** Name sign, menu board and bulbs, which every stall has. */
  front(kind: StallKind): void {
    const sign = SIGN_PLACES[kind];
    const menu = MENU_PLACES[kind];
    const i = indexOf(kind);
    this.flat(kind, sign.w, sign.w / SIGN_ASPECT, 0, sign.y, sign.z, 0, signPart(i), 1.25);
    this.flat(kind, MENU_W, MENU_H, menu.x, menu.y, menu.z, menu.turn, menuPart(i), 1);
    this.bulbs(kind);
  }

  build(name: string): BufferGeometry {
    const g = new BufferGeometry();
    g.name = 'anam_food_stalls.' + name;
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aGlow', new Float32BufferAttribute(this.glow, 1));
    g.setAttribute('aKind', new Float32BufferAttribute(this.kind, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** The lower part of a cloth, for hems. */
const hemOf = ([x, y, w, h]: Part, share: number): Part => [x, y + h * (1 - share), w, h * share];
/** A hem that hangs in waves from the edge of a roof. */
const hem = (halfW: number, top: number, drop: number, z: number, waves: number): Bent => (s, t) => {
  const wave = Math.abs(Math.sin(s * waves * Math.PI));
  return [(s * 2 - 1) * halfW, top - (1 - t) * drop * (0.72 + 0.28 * wave), z + 0.012 * wave * (1 - t)];
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export function buildSheets(): BufferGeometry {
  const o = new Surfaces();

  // Toast: striped awning on a flat gable, hem to the front and to the sides.
  const c0 = clothPart(0);
  o.add('toast', (s, t) => [(s * 2 - 1) * 1.08, 2.12 + 0.2 * Math.min(1, t * 1.02) - 0.02 * Math.sin(Math.PI * s), mix(0.7, 0, t)], 8, 3, c0, 0.8);
  o.add('toast', (s, t) => [(1 - s * 2) * 1.08, 2.12 + 0.2 * Math.min(1, t * 1.02) - 0.02 * Math.sin(Math.PI * s), mix(-0.62, 0, t)], 8, 3, c0, 0.8);
  o.add('toast', hem(1.08, 2.14, 0.17, 0.7, 14), 56, 1, hemOf(c0, 0.35), 0.9);
  o.flat('toast', 0.5, 0.17, -0.55, 0.64, 0.366, 0, OPEN_PART, 0.9);
  o.flat('toast', 0.54, 0.18, 0.45, 0.64, 0.366, 0, NOTE_PART, 0.8);

  // Fish bread: a tarpaulin over bows, open to the front.
  const c1 = clothPart(1);
  const vault = (y: number, rise: number, half: number, front: number, back: number): Bent => (s, t) => {
    const a = (t - 0.5) * Math.PI;
    return [(s * 2 - 1) * half, y + rise * Math.cos(a), mix(front, back, (Math.sin(a) + 1) / 2)];
  };
  o.add('bungeo', vault(1.98, 0.42, 1.0, 0.7, -0.62), 6, 12, c1, 0.85);
  o.add('bungeo', hem(1.0, 1.99, 0.15, 0.7, 10), 40, 1, hemOf(c1, 0.3), 0.9);
  for (const side of [-1, 1]) {
    o.add('bungeo', (s, t) => {
      const z = mix(0.7, -0.62, side < 0 ? 1 - s : s);
      const up = Math.sqrt(Math.max(0, 1 - ((z - 0.04) / 0.66) ** 2));
      return [side * 1.0, 1.98 + 0.42 * up * t, z];
    }, 12, 1, hemOf(c1, 0.6), 0.6);
  }
  o.flat('bungeo', 0.48, 0.16, 0.42, 0.745, 0.456, 0, OPEN_PART, 0.9);

  // Tent: roof, back wall, gables, half walls and curtains of orange vinyl.
  const c2 = clothPart(2);
  const { x: tx, back, front, eave, ridge } = TENT;
  const mid = (back + front) / 2;
  const rx = tx + 0.06;
  const slack = (s: number, t: number): number => 0.035 * Math.sin(Math.PI * t) * (0.6 + 0.4 * Math.abs(Math.cos(s * Math.PI * 2)));
  o.add('tent', (s, t) => [(s * 2 - 1) * rx, mix(eave + 0.03, ridge + 0.03, t) - slack(s, t), mix(front + 0.08, mid, t)], 8, 4, c2, 1);
  o.add('tent', (s, t) => [(1 - s * 2) * rx, mix(eave + 0.03, ridge + 0.03, t) - slack(s, t), mix(back - 0.08, mid, t)], 8, 4, c2, 1);
  o.add('tent', (s, t) => [(1 - s * 2) * tx, mix(-0.12, eave, t), back - 0.03 - 0.02 * Math.sin(s * 22) * (1 - t)], 16, 3, c2, 0.85);
  o.add('tent', hem(rx, eave + 0.05, 0.2, front + 0.085, 9), 45, 1, hemOf(c2, 0.4), 1);
  for (const side of [-1, 1]) {
    // Seen from outside, s runs towards the back on the right-hand side and towards the front on the left.
    const depth = (s: number): number => (side > 0 ? mix(front, back, s) : mix(back, front, s));
    o.add('tent', (s, t) => [side * (tx + 0.02 + 0.012 * Math.sin(s * 19) * (1 - t)), mix(-0.12, 0.98, t), depth(s)], 12, 2, TENT_DRAPE, 0.9);
    o.add('tent', (s, t) => {
      const z = depth(s);
      return [side * (tx + 0.02), mix(1.72, eave + (ridge - eave) * (1 - Math.abs(z - mid) / (front - mid)), t), z];
    }, 8, 2, c2, 0.95);
    // Curtain gathered at the front pole.
    o.add('tent', (s, t) => [side * (tx - (side > 0 ? 1 - s : s) * (0.13 + 0.2 * t * t)), mix(0.02, eave, t), front + 0.025 + 0.022 * Math.sin(s * 16)], 10, 6, hemOf(c2, 1), 0.95);
  }
  o.add('tent', (s, t) => [(s * 2 - 1) * 1.24, mix(0.1, 0.7, t), 0.545 + 0.008 * Math.sin(s * 30)], 20, 1, TENT_SKIRT, 0.8);

  // Snack stand: three-coloured tarpaulin that slopes towards the guests, with a printed skirt.
  const c3 = clothPart(3);
  o.add('bunsik', (s, t) => [(s * 2 - 1) * 1.28, mix(2.03, 2.36, t) - 0.03 * Math.sin(Math.PI * t) * Math.abs(Math.sin(s * Math.PI * 2)), mix(0.84, -0.66, t)], 12, 4, c3, 0.75);
  o.add('bunsik', hem(1.28, 2.05, 0.16, 0.845, 12), 48, 1, hemOf(c3, 0.3), 0.9);
  o.add('bunsik', (s, t) => [(1 - s * 2) * 1.12, mix(0.86, 2.3, t), -0.53 - 0.015 * Math.sin(s * 24)], 14, 2, c3, 0.6);
  o.add('bunsik', (s, t) => [(s * 2 - 1) * 0.72 - 0.4, mix(0.16, 0.82, t), 0.41], 6, 1, BUNSIK_DRAPE, 0.9);
  o.flat('bunsik', 0.6, 0.2, 0.76, 0.5, 0.41, 0, NOTE_PART, 0.8);

  // Cup rice: night-blue awning in front of a flat roof.
  const c4 = clothPart(4);
  o.add('cupbap', (s, t) => [(s * 2 - 1) * 1.08, mix(2.08, 2.2, t), mix(0.76, 0.3, t)], 4, 2, hemOf(c4, 0.5), 0.8);
  o.add('cupbap', hem(1.08, 2.1, 0.14, 0.765, 11), 44, 1, hemOf(c4, 0.3), 0.9);
  o.add('cupbap', (s, t) => [(1 - s * 2) * 0.96, mix(1.3, 2.12, t), -0.475], 4, 1, c4, 0.8);
  o.flat('cupbap', 0.6, 0.2, -0.56, 0.6, 0.416, 0, OPEN_PART, 1);
  o.flat('cupbap', 0.6, 0.2, 0.5, 0.6, 0.416, 0, NOTE_PART, 0.8);

  for (const { kind } of STALL_SITES) o.front(kind);
  return o.build('sheets');
}

export function buildVinyl(): BufferGeometry {
  const o = new Surfaces();
  const { x, back, front } = TENT;
  for (const side of [-1, 1]) {
    o.add('tent', (s, t) => [side * (x + 0.02 + 0.01 * Math.sin(s * 14)), mix(0.98, 1.72, t), side > 0 ? mix(front, back, s) : mix(back, front, s)], 10, 1);
  }
  // Glass in front of the food.
  const pane = (kind: StallKind, half: number, at: number, y0: number, y1: number, z: number): void => {
    o.add(kind, (s, t) => [at + (s * 2 - 1) * half, mix(y0, y1, t), z - 0.05 * t], 1, 1);
  };
  pane('toast', 0.48, -0.3, 0.93, 1.13, 0.46);
  pane('bunsik', 0.32, 0.78, 0.89, 1.14, 0.44);
  o.add('bunsik', (s, t) => [0.78 + (s * 2 - 1) * 0.32, 1.14 + 0.03 * t, mix(0.39, -0.1, t)], 1, 1);
  pane('cupbap', 0.45, -0.5, 0.945, 1.16, 0.46);
  return o.build('vinyl');
}

// ---- ground

/** How far the light reaches beyond the footprint of a stall, metres. */
export const POOL_REACH_M = 2.1;
/** Height above the ground, so that the paving does not flicker through, metres. */
const GROUND_LIFT_M = 0.035;

/** Distance from the footprint of a stall, 0 inside. */
const outside = (u: number, v: number, halfW: number, halfD: number): number => Math.hypot(Math.max(0, Math.abs(u) - halfW), Math.max(0, Math.abs(v) - halfD));

/**
 * One mat for each stall, laid on the ground of its place.
 * localY tells the height of the ground at a point (u, v) of a stall, in the frame of that stall.
 */
export function buildGround(localY: (index: number, u: number, v: number) => number): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const shade: number[] = [];
  const pool: number[] = [];
  const kind: number[] = [];
  const N = 16;
  const smooth = (t: number): number => { const q = Math.max(0, Math.min(1, t)); return q * q * (3 - 2 * q); };
  for (const site of STALL_SITES) {
    const w = site.halfW + POOL_REACH_M;
    const d = site.halfD + POOL_REACH_M;
    const corner = (i: number, k: number): void => {
      const u = ((i / N) * 2 - 1) * w;
      const v = ((k / N) * 2 - 1) * d;
      position.push(u, localY(site.index, u, v) + GROUND_LIFT_M, v);
      normal.push(0, 1, 0);
      const gap = outside(u, v, site.halfW - 0.1, site.halfD - 0.1);
      const rim = Math.min(1 - Math.abs((i / N) * 2 - 1), 1 - Math.abs((k / N) * 2 - 1)) * N * 0.5;
      shade.push(0.5 * smooth(1 - gap / 0.55));
      // More light to the front, where the bulbs hang.
      pool.push(0.27 * smooth(1 - outside(u, v - 0.35, site.halfW * 0.55, site.halfD * 0.55) / 2) * Math.min(1, rim));
      kind.push(site.index);
    };
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < N; k++) {
        corner(i, k); corner(i, k + 1); corner(i + 1, k + 1);
        corner(i, k); corner(i + 1, k + 1); corner(i + 1, k);
      }
    }
  }
  const g = new BufferGeometry();
  g.name = 'anam_food_stalls.ground';
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('aShade', new Float32BufferAttribute(shade, 1));
  g.setAttribute('aPool', new Float32BufferAttribute(pool, 1));
  g.setAttribute('aKind', new Float32BufferAttribute(kind, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
