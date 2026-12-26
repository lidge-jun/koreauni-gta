import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Euler, Float32BufferAttribute, IcosahedronGeometry, LatheGeometry, Matrix4, Quaternion, TorusGeometry,
  TubeGeometry, Vector2, Vector3,
} from 'three/webgpu';
import { ITEM_TOTAL, RING_RADIUS_M } from './catalog.ts';

/**
 * The ten lost things, built from formulas. All of them share one geometry, and the first number of 'lostTrait' says to which thing a vertex belongs.
 * They are two to three times as large as in life, because an earphone case of 6 cm could not be seen in the grass.
 * Every thing lies on y = 0 with its front towards +z, metres.
 */

const CRIMSON = 0x8b0029, DEEP = 0x4d0519, IVORY = 0xf1e8d4, PAPER = 0xfbf8f0, INK = 0x1b1a1f, SLATE = 0x3a3e48, STEEL = 0xc3c8cf, GOLD = 0xe0a52c, TIGER = 0xf08a24, WOOD = 0x6b3f1f;
const YELLOW = 0xf6e52b, PINK = 0xff5c9e, GREEN = 0x54d96a, SKIN = 0xe9b48f;

type P3 = readonly [x: number, y: number, z: number];
/** Metalness and roughness. */
type Finish = readonly [metal: number, rough: number];
const CLOTH: Finish = [0, 0.92], SHEET: Finish = [0, 0.82], PLASTIC: Finish = [0, 0.42], METAL: Finish = [0.85, 0.3];

const pose = ([x, y, z]: P3, [a, b, c]: P3 = [0, 0, 0], [sx, sy, sz]: P3 = [1, 1, 1]): Matrix4 =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(a, b, c)), new Vector3(sx, sy, sz));

/** Collects closed parts into one geometry without an index. */
class Bench {
  readonly #position: number[] = [];
  readonly #colour: number[] = [];
  readonly #trait: number[] = [];
  /** Where the part of a thing that is being built lies. */
  frame = new Matrix4();
  item = 0;

  add(part: BufferGeometry, hex: number, [metal, rough]: Finish, at?: Matrix4): void {
    part.applyMatrix4(at ? this.frame.clone().multiply(at) : this.frame);
    const flat = part.index ? part.toNonIndexed() : part, p = flat.getAttribute('position').array, c = new Color(hex);
    // Lathed parts may be wound the wrong way round. Every part is closed, so its volume tells.
    let volume = 0;
    for (let i = 0; i < p.length; i += 9) {
      volume += p[i]! * (p[i + 4]! * p[i + 8]! - p[i + 5]! * p[i + 7]!) - p[i + 1]! * (p[i + 3]! * p[i + 8]! - p[i + 5]! * p[i + 6]!) + p[i + 2]! * (p[i + 3]! * p[i + 7]! - p[i + 4]! * p[i + 6]!);
    }
    const order = volume < 0 ? [0, 2, 1] : [0, 1, 2], a = new Vector3(), b = new Vector3(), q = new Vector3();
    for (let i = 0; i < p.length; i += 9) {
      a.fromArray(p, i); b.fromArray(p, i + 3).sub(a); q.fromArray(p, i + 6).sub(a);
      // The poles of a lathe leave triangles without a surface.
      if (b.cross(q).lengthSq() < 1e-16) continue;
      for (const k of order) {
        this.#position.push(p[i + k * 3]!, p[i + k * 3 + 1]!, p[i + k * 3 + 2]!);
        this.#colour.push(c.r, c.g, c.b);
        this.#trait.push(this.item, metal, rough);
      }
    }
    if (flat !== part) flat.dispose();
    part.dispose();
  }
  box(size: P3, hex: number, finish: Finish, at: P3, turn?: P3): void { this.add(new BoxGeometry(...size), hex, finish, pose(at, turn)); }
  ball(size: P3, hex: number, finish: Finish, at: P3, turn?: P3, detail = 1): void { this.add(new IcosahedronGeometry(1, detail), hex, finish, pose(at, turn, size)); }
  /** Stands upright unless it is turned. */
  rod(top: number, bottom: number, height: number, hex: number, finish: Finish, at: P3, turn?: P3, sides = 12): void { this.add(new CylinderGeometry(top, bottom, height, sides), hex, finish, pose(at, turn)); }
  hoop(radius: number, tube: number, hex: number, finish: Finish, at: P3, turn: P3 = [Math.PI / 2, 0, 0], sides = 20): void { this.add(new TorusGeometry(radius, tube, 5, sides), hex, finish, pose(at, turn)); }
  cord(points: readonly P3[], radius: number, hex: number, finish: Finish, steps = 20): void { this.add(new TubeGeometry(new CatmullRomCurve3(points.map((q) => new Vector3(...q))), steps, radius, 5, false), hex, finish); }
  /** A closed outline of radius and height, turned about y. */
  turned(outline: readonly (readonly [number, number])[], hex: number, finish: Finish, at: Matrix4, sides = 18): void { this.add(new LatheGeometry(outline.map(([r, y]) => new Vector2(r, y)), sides), hex, finish, at); }

  finish(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.#position, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.#colour, 3));
    g.setAttribute('lostTrait', new Float32BufferAttribute(this.#trait, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

const LYING = -Math.PI / 2;

/** Leans on its own coiled lanyard, with photo, name lines and a gold chip. */
function studentCard(b: Bench): void {
  b.hoop(0.15, 0.02, CRIMSON, CLOTH, [0.02, 0.02, -0.12]);
  b.hoop(0.125, 0.02, CRIMSON, CLOTH, [-0.03, 0.056, -0.13], [Math.PI / 2 + 0.06, 0, 0]);
  b.cord([[0.13, 0.03, -0.08], [0.24, 0.018, 0.02], [0.3, 0.016, 0.14], [0.22, 0.016, 0.24]], 0.014, CRIMSON, CLOTH);
  b.frame = pose([-0.05, 0.014, 0.21], [LYING + 0.24, 0.16, 0]);
  b.box([0.29, 0.42, 0.014], PAPER, PLASTIC, [0, 0.21, 0]);
  b.box([0.292, 0.12, 0.016], CRIMSON, PLASTIC, [0, 0.361, 0.001]);
  b.box([0.13, 0.026, 0.004], IVORY, PLASTIC, [-0.05, 0.362, 0.01]);
  b.box([0.09, 0.012, 0.03], STEEL, METAL, [0, 0.424, 0]);
  b.box([0.11, 0.14, 0.004], 0xb9cfe0, SHEET, [-0.065, 0.21, 0.008]);
  b.box([0.07, 0.05, 0.004], INK, SHEET, [-0.065, 0.165, 0.0095]);
  b.ball([0.027, 0.033, 0.004], SKIN, SHEET, [-0.065, 0.222, 0.0105]);
  b.box([0.058, 0.02, 0.004], INK, SHEET, [-0.065, 0.252, 0.012]);
  for (let i = 0; i < 3; i++) b.box([0.1 - i * 0.018, 0.013, 0.004], SLATE, SHEET, [0.068 - i * 0.009, 0.262 - i * 0.034, 0.008]);
  b.box([0.055, 0.042, 0.004], GOLD, METAL, [0.06, 0.13, 0.008]);
  b.box([0.25, 0.022, 0.004], CRIMSON, PLASTIC, [0, 0.048, 0.008]);
}

/** Open, with both buds in their places. */
function earbudsCase(b: Bench): void {
  const oval: P3 = [1.35, 1, 0.8];
  b.turned([[0, 0], [0.095, 0], [0.124, 0.03], [0.13, 0.08], [0.122, 0.13], [0, 0.13]], IVORY, PLASTIC, pose([0, 0, 0], [0, 0, 0], oval), 22);
  b.turned([[0, 0.128], [0.106, 0.128], [0.106, 0.134], [0, 0.134]], SLATE, PLASTIC, pose([0, 0, 0], [0, 0, 0], oval), 22);
  const lid = pose([0, 0.135, -0.104], [-1.95, 0, 0]);
  b.frame = lid;
  b.turned([[0, 0.075], [0.09, 0.07], [0.118, 0.04], [0.126, 0], [0, 0]], IVORY, PLASTIC, pose([0, 0, 0.1], [0, 0, 0], oval), 22);
  b.turned([[0, -0.004], [0.108, -0.004], [0.108, 0.002], [0, 0.002]], SLATE, PLASTIC, pose([0, 0, 0.1], [0, 0, 0], oval), 22);
  b.frame = new Matrix4();
  b.box([0.1, 0.022, 0.022], STEEL, METAL, [0, 0.132, -0.106]);
  for (const e of [-1, 1]) {
    b.ball([0.036, 0.034, 0.036], PAPER, PLASTIC, [e * 0.068, 0.152, 0.004]);
    b.ball([0.019, 0.014, 0.019], INK, PLASTIC, [e * 0.05, 0.172, 0.022]);
    b.rod(0.013, 0.013, 0.06, PAPER, PLASTIC, [e * 0.088, 0.156, 0.02], [0.5, 0, e * 0.2], 8);
  }
  b.ball([0.009, 0.009, 0.006], GREEN, PLASTIC, [0, 0.092, 0.104], undefined, 0);
  b.box([0.1, 0.03, 0.008], CRIMSON, PLASTIC, [0, 0.05, 0.1]);
}

/** Crimson cover with a curve of supply and one of demand, and notes between the pages. */
function economicsBook(b: Bench): void {
  b.frame = pose([0, 0, 0], [0, 0.22, 0]);
  b.box([0.4, 0.012, 0.52], CRIMSON, SHEET, [0, 0.008, 0]);
  b.box([0.38, 0.084, 0.5], IVORY, SHEET, [0.004, 0.056, 0]);
  for (let i = 0; i < 3; i++) b.box([0.382, 0.002, 0.502], 0xcfc4ab, SHEET, [0.004, 0.034 + i * 0.021, 0]);
  b.box([0.4, 0.012, 0.52], CRIMSON, SHEET, [0, 0.104, 0]);
  b.box([0.014, 0.106, 0.52], DEEP, SHEET, [-0.2, 0.056, 0]);
  const top = 0.1115;
  b.box([0.29, 0.004, 0.045], IVORY, SHEET, [0.01, top, -0.19]);
  b.box([0.2, 0.004, 0.02], GOLD, SHEET, [0.01, top, -0.135]);
  b.box([0.28, 0.003, 0.26], IVORY, SHEET, [0.01, top, 0.045]);
  b.box([0.008, 0.005, 0.22], INK, SHEET, [-0.105, top + 0.001, 0.045]);
  b.box([0.23, 0.005, 0.008], INK, SHEET, [0.01, top + 0.001, 0.152]);
  b.box([0.25, 0.006, 0.012], CRIMSON, SHEET, [0.015, top + 0.001, 0.045], [0, 0.72, 0]);
  b.box([0.25, 0.006, 0.012], 0x2867b2, SHEET, [0.015, top + 0.001, 0.045], [0, -0.72, 0]);
  b.box([0.12, 0.004, 0.018], GOLD, SHEET, [0.01, top, 0.222]);
  for (const [i, hex] of [YELLOW, PINK, GREEN].entries()) b.box([0.06, 0.003, 0.045], hex, SHEET, [0.205, 0.04 + i * 0.022, -0.14 + i * 0.12]);
}

/** Rolled up and lying on its side. */
function crimsonUmbrella(b: Bench): void {
  b.frame = pose([0, 0.052, 0], [0, 0.3, 0]);
  const along: P3 = [0, 0, Math.PI / 2];
  b.rod(0.05, 0.016, 0.52, CRIMSON, CLOTH, [-0.13, 0, 0], along, 9);
  // Folds of the cloth.
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; b.box([0.46, 0.014, 0.02], i % 2 ? DEEP : CRIMSON, CLOTH, [-0.115, Math.cos(a) * 0.036, Math.sin(a) * 0.036], [a, 0, 0.06 * Math.cos(a)]); }
  b.rod(0.047, 0.047, 0.026, IVORY, CLOTH, [-0.05, 0, 0], along, 12);
  b.ball([0.013, 0.013, 0.008], GOLD, METAL, [-0.05, 0.032, 0.036], undefined, 0);
  b.rod(0.05, 0.05, 0.012, INK, PLASTIC, [0.135, 0, 0], along, 10);
  b.rod(0.012, 0.012, 0.12, STEEL, METAL, [0.19, 0, 0], along, 8);
  b.rod(0.012, 0.007, 0.085, STEEL, METAL, [-0.43, 0, 0], along, 8);
  b.rod(0.022, 0.022, 0.022, GOLD, METAL, [0.248, 0, 0], along, 10);
  b.cord([[0.25, 0, 0], [0.35, 0, 0], [0.43, 0, 0.01], [0.478, -0.004, 0.06], [0.45, -0.01, 0.115], [0.39, -0.014, 0.122]], 0.021, WOOD, PLASTIC, 18);
  b.ball([0.023, 0.023, 0.023], WOOD, PLASTIC, [0.39, -0.014, 0.122]);
}

/** A small tiger with a ring, a chain and the keys of a rented room. */
function tigerKeyring(b: Bench): void {
  // The head looks up at an angle and rests on its cheek.
  b.frame = pose([0.1, 0.112, 0.08], [-0.75, 0.2, 0]);
  b.ball([0.13, 0.115, 0.1], TIGER, PLASTIC, [0, 0, 0], undefined, 2);
  b.ball([0.06, 0.042, 0.035], IVORY, PLASTIC, [0, -0.036, 0.083]);
  b.ball([0.02, 0.014, 0.014], INK, PLASTIC, [0, -0.014, 0.115], undefined, 0);
  for (const e of [-1, 1]) {
    b.ball([0.04, 0.042, 0.024], TIGER, PLASTIC, [e * 0.092, 0.092, -0.005]);
    b.ball([0.022, 0.024, 0.014], IVORY, PLASTIC, [e * 0.092, 0.092, 0.014]);
    b.ball([0.016, 0.019, 0.01], INK, PLASTIC, [e * 0.048, 0.022, 0.09]);
    for (let i = 0; i < 2; i++) b.box([0.05, 0.013, 0.012], INK, PLASTIC, [e * 0.107, -0.01 - i * 0.034, 0.05], [0, e * 1.0, e * (0.25 - i * 0.35)]);
  }
  for (let i = 0; i < 3; i++) b.box([0.06 - i * 0.012, 0.011, 0.014], INK, PLASTIC, [0, 0.055 + i * 0.022, 0.083 - i * 0.012], [-0.5 - i * 0.2, 0, 0]);
  b.box([0.012, 0.055, 0.014], INK, PLASTIC, [0, 0.075, 0.078], [-0.6, 0, 0]);
  b.frame = new Matrix4();
  b.box([0.15, 0.022, 0.06], CRIMSON, CLOTH, [0.1, 0.02, 0.2], [0.1, 0.2, 0]);
  for (let i = 0; i < 4; i++) b.hoop(0.022, 0.0065, STEEL, METAL, [0.02 - i * 0.034, 0.03 - i * 0.004, -0.04 - i * 0.026], [i % 2 ? 0.35 : Math.PI / 2, 0, 0.6], 9);
  b.hoop(0.105, 0.0095, GOLD, METAL, [-0.2, 0.014, -0.15], undefined, 24);
  for (const [i, turn] of [0.5, -0.35].entries()) {
    b.frame = pose([-0.24 + i * 0.07, 0.016 + i * 0.012, -0.05], [0, turn, 0]);
    b.rod(0.045, 0.045, 0.012, i ? STEEL : GOLD, METAL, [0, 0, 0.02], undefined, 14);
    b.box([0.024, 0.01, 0.19], i ? STEEL : GOLD, METAL, [0, 0, 0.15]);
    for (let k = 0; k < 3; k++) b.box([0.02, 0.01, 0.017], i ? STEEL : GOLD, METAL, [0.018, 0, 0.165 + k * 0.03]);
  }
}

/** Dark cloth with a crimson zip, and the charger beside it. */
function laptopPouch(b: Bench): void {
  b.frame = pose([-0.03, 0, -0.03], [0, -0.16, 0]);
  b.box([0.6, 0.06, 0.38], SLATE, CLOTH, [0, 0.036, 0]);
  for (const e of [-1, 1]) {
    b.rod(0.03, 0.03, 0.38, SLATE, CLOTH, [e * 0.3, 0.036, 0], [Math.PI / 2, 0, 0], 8);
    b.rod(0.03, 0.03, 0.6, SLATE, CLOTH, [0, 0.036, e * 0.19], [0, 0, Math.PI / 2], 8);
    for (const f of [-1, 1]) b.ball([0.03, 0.03, 0.03], SLATE, CLOTH, [e * 0.3, 0.036, f * 0.19]);
  }
  b.box([0.61, 0.013, 0.012], CRIMSON, CLOTH, [0, 0.042, 0.217]);
  b.box([0.03, 0.02, 0.02], GOLD, METAL, [0.24, 0.044, 0.225]);
  b.box([0.014, 0.008, 0.06], GOLD, METAL, [0.24, 0.036, 0.255], [0.3, 0, 0]);
  b.box([0.07, 0.006, 0.37], CRIMSON, CLOTH, [-0.19, 0.066, 0]);
  b.box([0.17, 0.006, 0.1], IVORY, CLOTH, [0.13, 0.066, 0.03]);
  b.box([0.12, 0.004, 0.018], CRIMSON, CLOTH, [0.13, 0.07, 0.01]);
  b.box([0.08, 0.004, 0.012], SLATE, CLOTH, [0.13, 0.07, 0.05]);
  b.frame = new Matrix4();
  b.box([0.11, 0.055, 0.11], PAPER, PLASTIC, [0.24, 0.028, 0.34], [0, 0.4, 0]);
  b.cord([[0.19, 0.024, 0.35], [0.08, 0.01, 0.4], [-0.05, 0.01, 0.35], [-0.12, 0.01, 0.42], [-0.02, 0.01, 0.47], [0.06, 0.012, 0.43]], 0.009, PAPER, PLASTIC, 28);
}

/** Folded, with collar, buttons and a pen in the pocket. */
function labCoat(b: Bench): void {
  b.frame = pose([0, 0, 0], [0, 0.14, 0]);
  for (const [i, [w, d, x]] of ([[0.5, 0.56, 0.006], [0.48, 0.55, -0.006], [0.47, 0.54, 0.002]] as const).entries()) {
    b.box([w, 0.034, d], i === 1 ? 0xe4e2dc : 0xf7f6f2, CLOTH, [x, 0.02 + i * 0.036, 0]);
    b.rod(0.017, 0.017, w, 0xf7f6f2, CLOTH, [x, 0.02 + i * 0.036, d / 2], [0, 0, Math.PI / 2], 6);
  }
  const top = 0.11;
  // A sleeve that is folded back over the chest.
  b.box([0.12, 0.024, 0.42], 0xeeece6, CLOTH, [-0.16, top + 0.012, 0.04], [0, 0.12, 0]);
  b.box([0.124, 0.027, 0.03], 0xd8d5cc, CLOTH, [-0.135, top + 0.012, 0.235], [0, 0.12, 0]);
  for (const e of [-1, 1]) {
    b.box([0.17, 0.02, 0.075], 0xfffef9, CLOTH, [0.03 + e * 0.07, top + 0.02, -0.2], [0, e * -0.75, 0]);
    b.box([0.035, 0.012, 0.17], 0xdfdcd3, CLOTH, [0.03 + e * 0.045, top + 0.006, -0.09], [0, e * 0.36, 0]);
  }
  b.box([0.13, 0.008, 0.055], CRIMSON, CLOTH, [0.03, top + 0.005, -0.235]);
  b.box([0.006, 0.006, 0.36], 0xc9c5ba, CLOTH, [0.03, top, 0.09]);
  for (let i = 0; i < 3; i++) b.rod(0.013, 0.013, 0.01, SLATE, PLASTIC, [0.05, top + 0.004, 0.02 + i * 0.09], undefined, 8);
  b.box([0.12, 0.008, 0.12], 0xe9e6de, CLOTH, [0.155, top + 0.003, 0.05]);
  b.box([0.06, 0.004, 0.022], CRIMSON, CLOTH, [0.15, top + 0.009, 0.075]);
  for (const [i, hex] of [CRIMSON, 0x2867b2].entries()) b.rod(0.009, 0.009, 0.1, hex, PLASTIC, [0.13 + i * 0.035, top + 0.014, -0.02], [Math.PI / 2, 0, 0], 6);
}

/** Crimson and ivory stripes, thrown down in a loop. */
function cheerMuffler(b: Bench): void {
  const line = new CatmullRomCurve3(([[-0.4, 0.016, 0.2], [-0.22, 0.02, 0.26], [0.02, 0.026, 0.2], [0.24, 0.03, 0.06], [0.24, 0.036, -0.16], [0.02, 0.046, -0.26], [-0.18, 0.056, -0.13], [-0.1, 0.075, 0.08], [0.1, 0.07, 0.24], [0.3, 0.03, 0.32]] as const).map((q) => new Vector3(...q)));
  const STEPS = 44, WIDTH = 0.15, a = new Vector3(), b2 = new Vector3();
  let from: Vector3 | null = null;
  for (let i = 0; i < STEPS; i++) {
    line.getPointAt(i / STEPS, a);
    line.getPointAt((i + 1) / STEPS, b2);
    const long = a.distanceTo(b2), yaw = Math.atan2(b2.x - a.x, b2.z - a.z), stripe = Math.floor(i / 4) % 2 === 0;
    b.box([WIDTH, 0.024, long + 0.022], stripe ? CRIMSON : IVORY, CLOTH, [(a.x + b2.x) / 2, (a.y + b2.y) / 2, (a.z + b2.z) / 2], [-Math.asin((b2.y - a.y) / long), yaw, 0]);
    from ??= a.clone();
  }
  // Fringes at both ends.
  for (const t of [0, 1]) {
    const end = line.getPointAt(t), way = line.getTangentAt(t).multiplyScalar(t ? 1 : -1), yaw = Math.atan2(way.x, way.z);
    b.frame = pose([end.x, 0, end.z], [0, yaw, 0]);
    for (let i = 0; i < 6; i++) b.box([0.013, 0.012, 0.075], i % 2 ? IVORY : CRIMSON, CLOTH, [(i - 2.5) * 0.026, 0.012, 0.04], [0, (i % 3 - 1) * 0.14, 0]);
    b.frame = new Matrix4();
  }
}

/** A round case, and markers that rolled out of it. */
function pencilCase(b: Bench): void {
  b.frame = pose([0, 0.092, -0.13], [0, 0.12, 0]);
  const along: P3 = [0, 0, Math.PI / 2];
  b.rod(0.09, 0.09, 0.46, CRIMSON, CLOTH, [0, 0, 0], along, 14);
  for (const e of [-1, 1]) { b.rod(0.093, 0.093, 0.022, DEEP, CLOTH, [e * 0.226, 0, 0], along, 14); b.rod(0.094, 0.094, 0.02, IVORY, CLOTH, [e * 0.15, 0, 0], along, 14); }
  b.box([0.42, 0.012, 0.018], GOLD, METAL, [0, 0.074, 0.05], [0.6, 0, 0]);
  b.box([0.024, 0.016, 0.028], STEEL, METAL, [0.1, 0.078, 0.056], [0.6, 0, 0]);
  b.box([0.016, 0.006, 0.055], STEEL, METAL, [0.1, 0.058, 0.082], [1.1, 0, 0]);
  const pens: readonly (readonly [hex: number, x: number, z: number, turn: number])[] = [[YELLOW, -0.24, 0.13, 0.35], [PINK, 0.0, 0.2, -0.12], [GREEN, 0.24, 0.11, 0.75]];
  for (const [hex, x, z, turn] of pens) {
    b.frame = pose([x, 0.028, z], [0, turn, 0]);
    b.rod(0.027, 0.027, 0.17, hex, PLASTIC, [-0.035, 0, 0], along, 10);
    b.rod(0.028, 0.028, 0.085, INK, PLASTIC, [0.09, 0, 0], along, 10);
    b.rod(0.021, 0.021, 0.014, INK, PLASTIC, [-0.126, 0, 0], along, 10);
    b.box([0.1, 0.008, 0.012], hex, PLASTIC, [0.08, 0.03, 0]);
    b.box([0.07, 0.003, 0.03], PAPER, SHEET, [-0.04, 0.026, 0]);
  }
  b.frame = pose([0.02, 0.012, 0.35], [0, 0.18, 0]);
  b.rod(0.011, 0.011, 0.26, GOLD, SHEET, [0, 0, 0], along, 6);
  b.rod(0.011, 0.002, 0.036, IVORY, SHEET, [-0.148, 0, 0], along, 6);
  b.rod(0.0115, 0.0115, 0.03, PINK, SHEET, [0.143, 0, 0], along, 6);
}

/** Steel with a crimson sleeve. It still stands where it was put down. */
function tumbler(b: Bench): void {
  b.turned([[0, 0], [0.082, 0], [0.09, 0.012], [0.112, 0.36], [0, 0.36]], STEEL, METAL, pose([0, 0, 0]), 22);
  b.turned([[0.06, 0.1], [0.1, 0.1], [0.1085, 0.24], [0.06, 0.24], [0.06, 0.1]], CRIMSON, PLASTIC, pose([0, 0, 0]), 22);
  b.turned([[0.06, 0.156], [0.1045, 0.156], [0.106, 0.184], [0.06, 0.184], [0.06, 0.156]], IVORY, PLASTIC, pose([0, 0, 0]), 22);
  b.turned([[0, 0.355], [0.118, 0.355], [0.12, 0.39], [0.1, 0.41], [0, 0.41]], INK, PLASTIC, pose([0, 0, 0]), 22);
  b.box([0.06, 0.016, 0.04], CRIMSON, PLASTIC, [0, 0.416, 0.055]);
  b.rod(0.011, 0.011, 0.17, IVORY, PLASTIC, [0.035, 0.475, -0.03], [-0.12, 0, -0.14], 8);
  // The paper bag of a bakery.
  b.frame = pose([0.24, 0.055, 0.1], [0, -0.5, 0]);
  b.box([0.2, 0.11, 0.13], 0xc79a62, SHEET, [0, 0, 0]);
  b.box([0.203, 0.03, 0.133], 0xa87c48, SHEET, [0, 0.045, 0]);
  b.box([0.09, 0.05, 0.004], IVORY, SHEET, [0, -0.012, 0.066]);
}

const MAKERS = [studentCard, earbudsCase, economicsBook, crimsonUmbrella, tigerKeyring, laptopPouch, labCoat, cheerMuffler, pencilCase, tumbler] as const;

/** All ten things in one geometry, in the order of the catalogue. Attributes: position, normal, color, and lostTrait with thing, metalness and roughness. */
export function itemsGeometry(): BufferGeometry {
  if (MAKERS.length !== ITEM_TOTAL) throw new Error('every lost item needs a model');
  const b = new Bench();
  MAKERS.forEach((make, i) => {
    b.item = i;
    b.frame = new Matrix4();
    make(b);
  });
  return b.finish();
}

/** Height of the ring above the ground, metres. */
export const RING_LIFT_M = 0.018;
/** Glints around an item, and how high the highest of them reaches, metres. */
export const GLINT_COUNT = 5;
export const GLINT_TOP_M = 0.52;

/**
 * A thin ring on the ground with soft edges, and a few small glints above it. Attribute lostGlow: strength, phase of the twinkling from 0 to 1, and
 * 0 for the ring or 1 for a glint.
 */
export function ringGeometry(): BufferGeometry {
  const position: number[] = [], glow: number[] = [], index: number[] = [];
  const put = (x: number, y: number, z: number, strength: number, phase: number, glint: number): number => { position.push(x, y, z); glow.push(strength, phase, glint); return position.length / 3 - 1; };
  const SIDES = 48, bands = [[0.535, 0], [0.562, 0.55], [0.572, 1], [0.582, 0.55], [RING_RADIUS_M, 0]] as const;
  for (let i = 0; i <= SIDES; i++) { const a = (i / SIDES) * 2 * Math.PI; for (const [r, s] of bands) put(Math.cos(a) * r, RING_LIFT_M, Math.sin(a) * r, s, 0, 0); }
  for (let i = 0; i < SIDES; i++) for (let k = 0; k + 1 < bands.length; k++) { const n = i * bands.length + k, m = n + bands.length; index.push(n, m, n + 1, n + 1, m, m + 1); }
  for (let i = 0; i < GLINT_COUNT; i++) {
    const a = i * 2.4 + 0.5, r = 0.3 + 0.045 * (i % 3), x = Math.cos(a) * r, z = Math.sin(a) * r, y = 0.24 + 0.055 * ((i * 2) % 5), size = 0.05 + 0.01 * (i % 2), phase = (i * 0.618) % 1;
    // Two upright stars across each other, so that one of them faces every side.
    for (const turn of [0, Math.PI / 2]) {
      const c = Math.cos(turn), s = Math.sin(turn), middle = put(x, y, z, 1, phase, 1);
      const rim = Array.from({ length: 8 }, (_, k) => { const reach = k % 2 ? size * 0.16 : size, u = Math.cos((k * Math.PI) / 4) * reach; return put(x + u * c, y + Math.sin((k * Math.PI) / 4) * reach, z + u * s, k % 2 ? 0.35 : 0, phase, 1); });
      for (let k = 0; k < 8; k++) index.push(middle, rim[k]!, rim[(k + 1) % 8]!);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('lostGlow', new Float32BufferAttribute(glow, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}
