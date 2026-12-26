/**
 * Shapes of one strip at its nominal length. x runs along the kerb, y up from the paving, and z away from the road. The aluminium frame has an
 * open channel, which the lens of the second shape fills, so no two faces share a place.
 */
import { BufferAttribute, BufferGeometry, Color, Vector3 } from 'three/webgpu';
import { CAP_M, MODULE_NAME, NOMINAL_LENGTH_M, SKIRT_M, STRIP_WIDTH_M, TOP_M } from './sites.ts';

const HALF = NOMINAL_LENGTH_M / 2, WIDE = STRIP_WIDTH_M / 2;
/** Broken edge of the rails, half the width of the channel, and height of its floor below the reflectors. */
const EDGE = 0.003, CHANNEL = 0.05, FLOOR = 0.009;
export const LENS_Y_M = 0.011;
/** Light on the wet paving behind the lens: height and depth, metres. */
export const SPILL_Y_M = 0.01;
export const SPILL_M = 0.35;

type P3 = readonly [x: number, y: number, z: number];
/** roughness, metalness */
type Finish = readonly [number, number];
const ALUMINIUM = new Color(0xb4b9bd), AMBER = new Color(0xf2a51e);
const METAL: Finish = [0.4, 0.75], REFLECTOR: Finish = [0.18, 0];

class Shape {
  readonly position: number[] = []; readonly normal: number[] = []; readonly color: number[] = []; readonly finish: number[] = []; readonly index: number[] = [];
  /** A flat convex face that looks towards out. */
  face(points: readonly P3[], out: P3, tint: Color, finish: Finish): void {
    const [a, b, c] = points.map((p) => new Vector3(...p)) as [Vector3, Vector3, Vector3], n = b.sub(a).cross(c.sub(a)).normalize(), turned = n.dot(new Vector3(...out)) < 0, first = this.position.length / 3;
    if (turned) n.negate();
    for (const p of turned ? [...points].reverse() : points) { this.position.push(...p); this.normal.push(n.x, n.y, n.z); this.color.push(tint.r, tint.g, tint.b); this.finish.push(...finish); }
    for (let i = 2; i < points.length; i++) this.index.push(first, first + i - 1, first + i);
  }
}

export function buildFrame(): BufferGeometry {
  const s = new Shape(), rail = (from: readonly [y: number, z: number], to: readonly [y: number, z: number], out: P3): void => s.face([[-HALF, ...from], [HALF, ...from], [HALF, ...to], [-HALF, ...to]], out, ALUMINIUM, METAL);
  for (const e of [1, -1]) {
    rail([-SKIRT_M, e * WIDE], [TOP_M - EDGE, e * WIDE], [0, 0, e]);
    rail([TOP_M - EDGE, e * WIDE], [TOP_M, e * (WIDE - EDGE)], [0, 1, e]);
    rail([TOP_M, e * (WIDE - EDGE)], [TOP_M, e * CHANNEL], [0, 1, 0]);
    rail([TOP_M, e * CHANNEL], [FLOOR, e * CHANNEL], [0, 0, -e]);
    // End piece: outer wall, floor of the channel, and a reflector like a low roof across it.
    const x = e * HALF, inner = e * (HALF - CAP_M), low = FLOOR + 0.0005, a = e * (HALF - 0.012), b = e * (HALF - CAP_M + 0.012), ridge = (a + b) / 2, z = CHANNEL - 0.006;
    s.face([[x, -SKIRT_M, -WIDE], [x, -SKIRT_M, WIDE], [x, TOP_M - EDGE, WIDE], [x, TOP_M - EDGE, -WIDE]], [e, 0, 0], ALUMINIUM, METAL);
    for (const side of [1, -1]) s.face([[x, TOP_M - EDGE, side * WIDE], [x, TOP_M, side * (WIDE - EDGE)], [x, TOP_M, side * CHANNEL], [x, TOP_M - EDGE, side * CHANNEL]], [e, 0, 0], ALUMINIUM, METAL);
    s.face([[inner, FLOOR, -CHANNEL], [x, FLOOR, -CHANNEL], [x, FLOOR, CHANNEL], [inner, FLOOR, CHANNEL]], [0, 1, 0], ALUMINIUM, METAL);
    s.face([[a, low, -z], [a, low, z], [ridge, TOP_M, z], [ridge, TOP_M, -z]], [e, 1, 0], AMBER, REFLECTOR);
    s.face([[b, low, -z], [b, low, z], [ridge, TOP_M, z], [ridge, TOP_M, -z]], [-e, 1, 0], AMBER, REFLECTOR);
    for (const side of [1, -1]) s.face([[a, low, side * z], [b, low, side * z], [ridge, TOP_M, side * z]], [0, 0, side], AMBER, REFLECTOR);
  }
  const g = new BufferGeometry();
  g.name = MODULE_NAME + '.frame';
  g.setAttribute('position', new BufferAttribute(new Float32Array(s.position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(s.normal), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(s.color), 3));
  g.setAttribute('aFinish', new BufferAttribute(new Float32Array(s.finish), 2));
  g.setIndex(s.index);
  return g;
}

/** Lens, v from 0 at the road to 1, and behind the strip the sheet that carries its light on the paving, v from 1 to 2. */
export function buildLight(): BufferGeometry {
  const end = HALF - CAP_M, position: number[] = [], uv: number[] = [];
  for (const [y, z0, z1, v] of [[LENS_Y_M, -CHANNEL, CHANNEL, 0], [SPILL_Y_M, WIDE, WIDE + SPILL_M, 1]] as const)
    for (const [u, w] of [[0, 0], [0, 1], [1, 1], [1, 0]] as const) { position.push((u * 2 - 1) * end, y, w ? z1 : z0); uv.push(u, v + w * (v ? 1 : 0.999)); }
  const g = new BufferGeometry();
  g.name = MODULE_NAME + '.light';
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(position.map((_, i) => (i % 3 === 1 ? 1 : 0))), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return g;
}
