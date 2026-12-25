/** Shapes in metres. A hanging sign has its origin on the wall below the middle of the box and grows out along +z. A board stands on the origin. */
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, PlaneGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BLADE, BOARD } from './config.ts';

/** Merges parts and paints each in its own colour. The colour of the instance multiplies it. */
function join(parts: readonly (readonly [BufferGeometry, number])[]): BufferGeometry {
  for (const [g, hex] of parts) {
    const c = new Color(hex);
    g.deleteAttribute('uv');
    g.setAttribute('color', new Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count }, () => [c.r, c.g, c.b]).flat(), 3));
  }
  const out = mergeGeometries(parts.map(([g]) => g));
  for (const [g] of parts) g.dispose();
  return out;
}
/** Box from corner to corner. */
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): BufferGeometry =>
  new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

const PAINT = 0xffffff, STEEL = 0x9a9ea0, BOLT = 0xc9cccc, CABLE = 0x3a3c3e;

/** Rim of the light box, two arms with wall plates, bolts and the power cable. */
export function buildBladeFrame(): BufferGeometry {
  const { width, height: h, thick, gap: z0 } = BLADE, z1 = z0 + width, t = thick / 2, rim = 0.028, out = t + 0.006;
  const parts: [BufferGeometry, number][] = [
    [box(-out, out, 0, rim, z0, z1), PAINT], [box(-out, out, h - rim, h, z0, z1), PAINT],
    [box(-out, out, rim, h - rim, z0, z0 + rim), PAINT], [box(-out, out, rim, h - rim, z1 - rim, z1), PAINT],
  ];
  for (const y of [0.28, h - 0.28]) {
    // The arms reach into the wall, so no gap shows where the cladding is set back a little.
    parts.push([box(-0.024, 0.024, y - 0.024, y + 0.024, -0.06, z0), STEEL], [box(-0.075, 0.075, y - 0.1, y + 0.1, -0.06, 0.014), STEEL]);
    for (const x of [-0.05, 0.05]) for (const v of [-0.07, 0.07]) parts.push([new CylinderGeometry(0.011, 0.011, 0.014, 6).rotateX(Math.PI / 2).translate(x, y + v, 0.02), BOLT]);
  }
  parts.push([new CylinderGeometry(0.009, 0.009, z0 + 0.06, 6).rotateX(Math.PI / 2).translate(0.045, 0.46, z0 / 2 - 0.03), CABLE]);
  return join(parts);
}
/** The two printed sides. Both can be read. */
export function buildBladeFaces(): BufferGeometry {
  const { width, height, thick, gap } = BLADE, inset = 0.024, side = (turn: 1 | -1): BufferGeometry =>
    new PlaneGeometry(width - inset * 2, height - inset * 2).rotateY((turn * Math.PI) / 2).translate((turn * thick) / 2, height / 2, gap + width / 2);
  const both = [side(1), side(-1)], out = mergeGeometries(both);
  for (const g of both) g.dispose();
  return out;
}

const LEAN = 0.222;
/** Puts a shape of the front half, drawn upright with its foot at y = 0, on the leaning leaf. The second half is the first one turned round. */
const leaf = (g: BufferGeometry, half: 0 | 1): BufferGeometry => g.rotateX(-LEAN).translate(0, 0, BOARD.halfDepth - 0.026).rotateY(half * Math.PI);

/** Two wooden leaves that lean on each other, with a hinge on top and a stay on both sides. */
export function buildBoardBody(): BufferGeometry {
  const w = BOARD.halfWidth, tall = 0.99, post = 0.042, d = 0.026, parts: [BufferGeometry, number][] = [];
  for (const half of [0, 1] as const) {
    const add = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: number): void => { parts.push([leaf(box(x0, x1, y0, y1, z0, z1), half), c]); };
    add(-w, -w + post, 0, tall, 0, d, PAINT); add(w - post, w, 0, tall, 0, d, PAINT);
    add(-w + post, w - post, tall - 0.05, tall, 0, d, PAINT); add(-w + post, w - post, 0.17, 0.215, 0, d, PAINT);
    add(-w + post, w - post, 0.215, tall - 0.05, 0.003, 0.013, 0x55504a);
  }
  for (const e of [-1, 1]) {
    parts.push([box(e * (w - 0.012) - 0.004, e * (w - 0.012) + 0.004, 0.33, 0.348, -0.15, 0.15), STEEL]);
    parts.push([new CylinderGeometry(0.011, 0.011, 0.07, 8).rotateZ(Math.PI / 2).translate(e * 0.17, 0.968, 0), STEEL]);
  }
  return join(parts);
}
/** Printed sheets on both leaves. */
export function buildBoardPosters(): BufferGeometry {
  const w = (BOARD.halfWidth - 0.042) * 2, y0 = 0.215, y1 = 0.94;
  const both = ([0, 1] as const).map((half) => leaf(new PlaneGeometry(w, y1 - y0).translate(0, (y0 + y1) / 2, 0.0145), half)), out = mergeGeometries(both);
  for (const g of both) g.dispose();
  return out;
}
