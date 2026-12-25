/** Shapes of 'campus_skies'. A bird looks along +z and has its wings spread flat; the shader in materials.ts moves them. Metres. */
import { BufferAttribute, BufferGeometry, PlaneGeometry } from 'three/webgpu';

/** Shoulder from the middle of the body, length of one wing, and share of it up to the wrist. */
export const SHOULDER_M = 0.036, WING_M = 0.31, WRIST = 0.45;
/** Values of aPart.w */
export const BODY = 0, WING = 1, TAIL = 2;

/** z and radius of the body from the tip of the beak to the root of the tail */
const HULL: readonly (readonly [number, number])[] = [
  [0.205, 0.001], [0.168, 0.013], [0.142, 0.032], [0.105, 0.036], [0.07, 0.037], [0.015, 0.051], [-0.05, 0.047], [-0.115, 0.028], [-0.165, 0.008],
];
const SIDES = 8;
const SPAN = [0, 0.22, WRIST, 0.72, 1];
/** Front edge and depth of the wing over SPAN: the wrist lies in front, the tip points backwards. */
const EDGE = [0.052, 0.085, 0.102, 0.06, -0.035], DEPTH = [0.135, 0.14, 0.135, 0.112, 0.05];

/**
 * One bird, 184 triangles. aPart: side of the wing (-1, 0, 1), place along the wing or the tail (0..1), place from front to back edge or
 * from left to right (0..1), and BODY, WING or TAIL.
 */
export function createBird(): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], part: number[] = [], index: number[] = [];
  const add = (p: readonly number[], n: readonly number[], a: readonly number[]): number => { pos.push(...p); nor.push(...n); part.push(...a); return pos.length / 3 - 1; };
  const quad = (a: number, b: number, c: number, d: number): void => { index.push(a, b, c, a, c, d); };

  HULL.forEach(([z, r], i) => {
    const [z0, r0] = HULL[Math.max(0, i - 1)], [z1, r1] = HULL[Math.min(HULL.length - 1, i + 1)], slope = (r1 - r0) / (z0 - z1);
    for (let k = 0; k < SIDES; k++) {
      const t = (k / SIDES) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), l = Math.hypot(1, slope);
      add([c * r, s * r * 0.92 + (z > 0.09 ? 0.012 : 0), z], [c / l, s / l, slope / l], [0, 0, 0, BODY]);
      if (i > 0) { const a = i * SIDES + k, b = i * SIDES + ((k + 1) % SIDES); quad(a - SIDES, a, b, b - SIDES); }
    }
  });
  for (const side of [-1, 1]) {
    const first = pos.length / 3;
    SPAN.forEach((s, i) => {
      for (const c of [0, 0.5, 1]) add([side * (SHOULDER_M + s * WING_M), 0.02 + 0.012 * Math.sin(Math.PI * c) * (1 - s), EDGE[i] - DEPTH[i] * c], [0, 1, 0], [side, s, c, WING]);
      if (i > 0) for (let c = 0; c < 2; c++) { const a = first + i * 3 + c; quad(a - 3, a, a + 1, a - 2); }
    });
  }
  const first = pos.length / 3;
  [0, 0.5, 1].forEach((t, i) => {
    // The feathers in the middle are the longest.
    for (const c of [-1, 0, 1]) add([c * (0.018 + 0.03 * t), 0.008, -0.135 - 0.115 * t + 0.02 * t * c * c], [0, 1, 0], [0, t, (c + 1) / 2, TAIL]);
    if (i > 0) for (let c = 0; c < 2; c++) { const a = first + i * 3 + c; quad(a - 3, a, a + 1, a - 2); }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('aPart', new BufferAttribute(new Float32Array(part), 4));
  g.setIndex(index);
  return g;
}

/** Upright card of one by one metre. */
export const createCard = (): BufferGeometry => new PlaneGeometry(1, 1);

/** The same card, curled along the stalk and across it, so that a leaf catches light while it turns. */
export function createLeafCard(): BufferGeometry {
  const g = new PlaneGeometry(1, 1, 2, 2), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.42 * p.getX(i) ** 2 - 0.22 * p.getY(i) ** 2);
  g.computeVertexNormals();
  return g;
}
