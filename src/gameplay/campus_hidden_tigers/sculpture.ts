import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Euler, Float32BufferAttribute, IcosahedronGeometry, LatheGeometry, Matrix4, Quaternion,
  TubeGeometry, Vector2, Vector3,
} from 'three/webgpu';

/** The models of a hidden tiger, built from formulas. Every face keeps its own normal, so the shapes look carved. */

export const PEDESTAL_HEIGHT_M = 0.35;
/** The pedestal goes on below the ground, so that no gap opens on a slope. */
export const SKIRT_M = 0.12;
export const RING_RADIUS_M = 0.52;
/** Height of the sitting tiger, metres. */
export const STATUE_HEIGHT_M = 0.52;

const GOLD = new Color(0xf5a81f);
const BRONZE = new Color(0x4a2a0c);
const GRANITE = new Color(0x7a0c2a);
const GRANITE_DARK = new Color(0x4d0519);

/** Collects parts into one geometry without an index. */
class Carving {
  readonly #position: number[] = [];
  readonly #colour: number[] = [];
  readonly #gild: number[] = [];

  /** gild: 0 stone, 1 gold that shines by itself. */
  add(part: BufferGeometry, colour: Color, gild: number, m?: Matrix4): void {
    if (m) part.applyMatrix4(m);
    const flat = part.index ? part.toNonIndexed() : part;
    const p = flat.getAttribute('position').array;
    // Mirrored and lathed parts may be wound the wrong way round. Every part is closed, so its volume tells.
    let volume = 0;
    for (let i = 0; i < p.length; i += 9) {
      volume += p[i]! * (p[i + 4]! * p[i + 8]! - p[i + 5]! * p[i + 7]!) - p[i + 1]! * (p[i + 3]! * p[i + 8]! - p[i + 5]! * p[i + 6]!) + p[i + 2]! * (p[i + 3]! * p[i + 7]! - p[i + 4]! * p[i + 6]!);
    }
    const order = volume < 0 ? [0, 2, 1] : [0, 1, 2];
    for (let i = 0; i < p.length; i += 9) {
      for (const k of order) {
        this.#position.push(p[i + k * 3]!, p[i + k * 3 + 1]!, p[i + k * 3 + 2]!);
        this.#colour.push(colour.r, colour.g, colour.b);
        this.#gild.push(gild);
      }
    }
    if (flat !== part) flat.dispose();
    part.dispose();
  }

  finish(scale = 1): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.#position, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.#colour, 3));
    g.setAttribute('gild', new Float32BufferAttribute(this.#gild, 1));
    if (scale !== 1) g.scale(scale, scale, scale);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

type P3 = readonly [x: number, y: number, z: number];
const at = ([x, y, z]: P3, [a, b, c]: P3 = [1, 1, 1], turn: P3 = [0, 0, 0]): Matrix4 =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(a, b, c));

/** A sitting tiger that looks towards +z, with its paws on y = 0. */
export function tigerGeometry(): BufferGeometry {
  const c = new Carving();
  const lump = (p: P3, size: P3, colour = GOLD, turn: P3 = [0, 0, 0]): void => { c.add(new IcosahedronGeometry(1, 1), colour, 1, at(p, size, turn)); };
  const bead = (p: P3, size: P3): void => { c.add(new IcosahedronGeometry(1, 0), BRONZE, 0, at(p, size)); };
  // Back, chest and neck.
  lump([0, 0.15, -0.035], [0.088, 0.155, 0.1], GOLD, [0.3, 0, 0]);
  lump([0, 0.225, 0.03], [0.078, 0.105, 0.07]);
  lump([0, 0.3, 0.045], [0.06, 0.06, 0.055]);
  // Head, muzzle and ruff.
  lump([0, 0.368, 0.06], [0.088, 0.078, 0.076]);
  lump([0, 0.343, 0.125], [0.048, 0.034, 0.036]);
  for (const e of [-1, 1]) {
    lump([e * 0.066, 0.345, 0.058], [0.036, 0.048, 0.034]);
    lump([e * 0.062, 0.432, 0.048], [0.03, 0.034, 0.016], GOLD, [0, 0, e * -0.4]);
    bead([e * 0.062, 0.434, 0.06], [0.016, 0.019, 0.008]);
    bead([e * 0.036, 0.385, 0.127], [0.013, 0.011, 0.01]);
    // Hind legs, then forelegs with their paws.
    lump([e * 0.074, 0.08, -0.035], [0.05, 0.08, 0.088]);
    lump([e * 0.09, 0.018, 0.045], [0.03, 0.02, 0.055]);
    c.add(new CylinderGeometry(0.034, 0.027, 0.2, 7), GOLD, 1, at([e * 0.043, 0.105, 0.078], [1, 1, 1], [-0.08, 0, 0]));
    lump([e * 0.045, 0.019, 0.1], [0.033, 0.021, 0.043]);
    // Stripes across the flanks and whisker lines on the cheeks.
    for (let i = 0; i < 4; i++) {
      const y = 0.1 + i * 0.045;
      const out = 0.088 * Math.sqrt(Math.max(0.2, 1 - ((y - 0.15) / 0.165) ** 2));
      c.add(new BoxGeometry(0.012, 0.01, 0.075), BRONZE, 0, at([e * (out - 0.007), y + 0.012, -0.06 + i * 0.01], [1, 1, 1], [0.35, e * 0.32, 0]));
    }
    for (let i = 0; i < 2; i++) c.add(new BoxGeometry(0.03, 0.007, 0.01), BRONZE, 0, at([e * 0.088, 0.352 + i * 0.022, 0.08], [1, 1, 1], [0, e * 0.9, e * 0.25]));
  }
  bead([0, 0.36, 0.159], [0.016, 0.011, 0.01]);
  // 王 on the forehead, as on the tigers of old Korean paintings.
  const brow = (y: number, w: number): void => { c.add(new BoxGeometry(w, 0.007, 0.012), BRONZE, 0, at([0, y, 0.06 + 0.076 * Math.sqrt(1 - ((y - 0.368) / 0.078) ** 2) - 0.001])); };
  brow(0.403, 0.044);
  brow(0.417, 0.036);
  brow(0.43, 0.044);
  c.add(new BoxGeometry(0.007, 0.03, 0.012), BRONZE, 0, at([0, 0.4165, 0.117], [1, 1, 1], [-0.75, 0, 0]));
  const tail = new CatmullRomCurve3([[0, 0.05, -0.1], [0.055, 0.03, -0.15], [0.125, 0.03, -0.1], [0.145, 0.045, -0.02], [0.13, 0.095, 0.005]].map(([x, y, z]) => new Vector3(x, y, z)));
  c.add(new TubeGeometry(tail, 12, 0.015, 6, false), GOLD, 1);
  lump([0.13, 0.1, 0.006], [0.02, 0.024, 0.02], BRONZE);
  return c.finish(STATUE_HEIGHT_M / 0.468);
}

/** An eight-sided pedestal of crimson granite with a gold band, and two gold rings on the ground around it. */
export function pedestalGeometry(): BufferGeometry {
  const c = new Carving();
  const drum = (top: number, bottom: number, y0: number, y1: number, colour: Color, gild = 0): void => {
    c.add(new CylinderGeometry(top, bottom, y1 - y0, 8), colour, gild, at([0, (y0 + y1) / 2, 0], [1, 1, 1], [0, Math.PI / 8, 0]));
  };
  drum(0.25, 0.26, -SKIRT_M, 0.06, GRANITE_DARK);
  drum(0.172, 0.2, 0.06, 0.28, GRANITE);
  drum(0.188, 0.188, 0.28, 0.297, GOLD, 0.35);
  drum(0.205, 0.215, 0.297, PEDESTAL_HEIGHT_M, GRANITE);
  const ring = (inner: number, outer: number, y: number): void => {
    c.add(new LatheGeometry([[inner, -SKIRT_M / 2], [outer, -SKIRT_M / 2], [outer, y], [inner, y], [inner, -SKIRT_M / 2]].map(([a, b]) => new Vector2(a, b)), 48), GOLD, 1);
  };
  ring(0.4, 0.438, 0.022);
  ring(0.506, RING_RADIUS_M, 0.018);
  return c.finish();
}
