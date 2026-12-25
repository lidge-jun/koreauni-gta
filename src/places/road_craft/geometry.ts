/** Shapes in metres. Upright things have their foot at the origin and look to +z. */
import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, PlaneGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PLATE_FROM, PLATE_TO } from './layout.ts';

type Grey = readonly [number, number, number];
const STEEL: Grey = [0.36, 0.38, 0.39], DARK: Grey = [0.022, 0.024, 0.026], YELLOW: Grey = [0.78, 0.45, 0.03], POLE: Grey = [0.5, 0.52, 0.53];
/** Posts reach below the ground, so that no foot hangs free on a slope. */
const ROOT = 0.35;

function join(parts: readonly (readonly [BufferGeometry, Grey])[]): BufferGeometry {
  for (const [g, c] of parts) { g.deleteAttribute('uv'); g.setAttribute('color', new Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count }, () => c).flat(), 3)); }
  const out = mergeGeometries(parts.map(([g]) => g)); for (const [g] of parts) g.dispose();
  out.computeBoundingSphere(); return out;
}
const tube = (r: number, y0: number, y1: number, n = 12): BufferGeometry => new CylinderGeometry(r, r, y1 - y0, n).translate(0, (y0 + y1) / 2, 0);
const box = (w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry => new BoxGeometry(w, h, d).translate(x, y, z);

/** One face of a signal: middle and size, seen from the front. */
export const FACES = { stop: { y: 2.98, size: 0.25 }, walk: { y: 2.69, size: 0.25 }, left: { y: 2.43, size: 0.19 } } as const;
/** Distance of the lamps from the middle of the post. */
export const FACE_Z = 0.226;

/** Thin steel post with a black housing, hoods over the lamps and the yellow button box for blind people. */
export const buildSignalPost = (): BufferGeometry => join([
  [tube(0.05, -ROOT, 3.3), STEEL], [tube(0.1, -ROOT, 0.03), STEEL], [tube(0.056, 3.3, 3.34), DARK],
  [box(0.34, 0.9, 0.15, 0, 2.72, 0.145), DARK], [box(0.08, 0.05, 0.1, 0, 2.4, 0.05), STEEL], [box(0.08, 0.05, 0.1, 0, 3.05, 0.05), STEEL],
  ...[FACES.stop, FACES.walk].flatMap(({ y, size }): [BufferGeometry, Grey][] => [[box(size + 0.05, 0.014, 0.075, 0, y + size / 2 + 0.012, 0.257), DARK], ...[-1, 1].map((e): [BufferGeometry, Grey] => [box(0.012, size * 0.7, 0.06, e * (size / 2 + 0.02), y + size * 0.15, 0.25), DARK])]),
  [box(0.13, 0.24, 0.09, 0, 1.12, 0.09), YELLOW], [new CylinderGeometry(0.028, 0.028, 0.02, 12).rotateX(Math.PI / 2).translate(0, 1.08, 0.142), DARK],
]);
export const buildSignPost = (): BufferGeometry => join([[tube(0.038, -ROOT, 3.12), POLE], [tube(0.075, -ROOT, 0.03), POLE], [tube(0.044, 3.12, 3.15), DARK], [tube(0.046, 2.71, 2.75), STEEL], [tube(0.046, 2.98, 3.02), STEEL]]);
/** Lamp or number: a square of one metre that looks to +z. */
export const buildFace = (): BufferGeometry => new PlaneGeometry(1, 1);
/** Flat square of one metre on the ground. The picture stands upright for whoever looks to -z. */
export const buildPaint = (): BufferGeometry => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

export const PLATE = { height: 0.3, y: 2.865, thick: 0.024 } as const;
/** Street sign that starts at the post and runs along +x. Both sides can be read; the rim shows the blue of the border. */
export function buildPlate(): BufferGeometry {
  const w = PLATE_TO - PLATE_FROM, g = new BoxGeometry(w, PLATE.height, PLATE.thick).translate(PLATE_FROM + w / 2, PLATE.y, 0), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) if (Math.abs(n.getZ(i)) < 0.5) uv.setXY(i, 0.006, 0.5);
  return g;
}
