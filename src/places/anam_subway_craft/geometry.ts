/** Shapes in metres. Every post stands on its origin and reaches a little below it, so that no gap shows on a slope. */
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, LatheGeometry, PlaneGeometry, TorusGeometry, Vector2 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BACK_SHIFT, FACE_RECT, NOTICE_RECT, WHITE_RECT } from './atlas.ts';
import type { Rect } from './atlas.ts';
import { BOLLARD, LINE6, NOTICE, POLE, SIGN, TILE, TILE_LIFT_M } from './config.ts';

/** Depth of the posts below the ground. */
export const FOOT_DEPTH = 0.2;
const CHARCOAL = 0x23272c, DARK = 0x16191c, STEEL = 0xc6cbd0, SATIN = 0xaeb4ba, REFLECTOR = 0xf4f1e2;
/** How shiny a part is: roughness and metalness. */
type Finish = readonly [roughness: number, metalness: number];
const PAINT: Finish = [0.46, 0.45], BRUSHED: Finish = [0.27, 0.85], FOIL: Finish = [0.42, 0.05];

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): BufferGeometry =>
  new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
const tube = (r: number, y0: number, y1: number, sides = 16): BufferGeometry => new CylinderGeometry(r, r, y1 - y0, sides).translate(0, (y0 + y1) / 2, 0);
type Part = readonly [shape: BufferGeometry, colour: number, finish: Finish];
/** Merges parts and paints each in its own colour and finish. */
function join(parts: readonly Part[]): BufferGeometry {
  const ready = parts.map(([g, hex, [rough, metal]]) => {
    const s = g.index ? g.toNonIndexed() : g, n = s.getAttribute('position').count, c = new Color(hex), colour: number[] = [], finish: number[] = [];
    if (s !== g) g.dispose();
    for (let i = 0; i < n; i++) { colour.push(c.r, c.g, c.b); finish.push(rough, metal); }
    s.deleteAttribute('uv'); s.setAttribute('color', new Float32BufferAttribute(colour, 3)); s.setAttribute('aFinish', new Float32BufferAttribute(finish, 2));
    return s;
  });
  const out = mergeGeometries(ready);
  for (const g of ready) g.dispose();
  return out;
}

/** Round pole with its flange, four bolts, a collar in the colour of the line and a cap. */
export function buildPole(): BufferGeometry {
  const { height, radius: r, baseHalf: b } = POLE, parts: Part[] = [
    [box(-b, b, -FOOT_DEPTH, 0.024, -b, b), DARK, PAINT], [tube(r + 0.022, 0.024, 0.13), CHARCOAL, PAINT],
    [tube(r, 0.13, height - 0.03), CHARCOAL, PAINT], [tube(r + 0.012, height - 0.03, height), DARK, PAINT],
    [tube(r + 0.007, SIGN.y0 - 0.2, SIGN.y0 - 0.08), LINE6, PAINT],
  ];
  for (const x of [-1, 1]) for (const z of [-1, 1]) parts.push([tube(0.014, 0.024, 0.052, 6).translate(x * (b - 0.036), 0, z * (b - 0.036)), STEEL, BRUSHED]);
  return join(parts);
}

/** Front or back of a sign: a sheet that looks towards +z or -z and shows a part of the picture. */
function sheet(x0: number, x1: number, y0: number, y1: number, z: number, [u0, v0, u1, v1]: Rect, shift = 0): BufferGeometry {
  const g = new PlaneGeometry(x1 - x0, y1 - y0), uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i) + shift, v0 + (v1 - v0) * uv.getY(i));
  if (z < 0) g.rotateY(Math.PI);
  return g.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
}
/**
 * Light box with its two faces, and the notice at eye level. aFace is 1 on the faces, whose part of the picture depends on the exit, and 0 on everything
 * that is the same for all of them. aLit is 1 where the glow picture counts.
 */
export function buildSignBox(): BufferGeometry {
  const { x0, x1, y0, y1, thick } = SIGN, t = thick / 2, rim = 0.026, n = NOTICE, nz = POLE.radius + 0.012;
  const list: { g: BufferGeometry; hex: number; face: 0 | 1 }[] = [
    // The rim stands 6 mm in front of the faces.
    { g: box(x0 - rim, x1 + rim, y1, y1 + rim, -t, t), hex: CHARCOAL, face: 0 }, { g: box(x0 - rim, x1 + rim, y0 - rim, y0, -t, t), hex: CHARCOAL, face: 0 },
    { g: box(x0 - rim, x0, y0, y1, -t, t), hex: CHARCOAL, face: 0 }, { g: box(x1, x1 + rim, y0, y1, -t, t), hex: CHARCOAL, face: 0 },
    { g: sheet(x0, x1, y0, y1, t - 0.006, FACE_RECT), hex: 0xffffff, face: 1 }, { g: sheet(x0, x1, y0, y1, -t + 0.006, FACE_RECT, BACK_SHIFT), hex: 0xffffff, face: 1 },
    { g: box(-n.width / 2 - 0.008, n.width / 2 + 0.008, n.y - n.height / 2 - 0.008, n.y + n.height / 2 + 0.008, -nz, nz), hex: DARK, face: 0 },
    { g: sheet(-n.width / 2, n.width / 2, n.y - n.height / 2, n.y + n.height / 2, nz + 0.003, NOTICE_RECT), hex: 0xffffff, face: 0 },
    { g: sheet(-n.width / 2, n.width / 2, n.y - n.height / 2, n.y + n.height / 2, -nz - 0.003, NOTICE_RECT), hex: 0xffffff, face: 0 },
  ];
  const plain = [(WHITE_RECT[0] + WHITE_RECT[2]) / 2, (WHITE_RECT[1] + WHITE_RECT[3]) / 2] as const;
  const ready = list.map(({ g, hex, face }) => {
    const s = g.toNonIndexed(), count = s.getAttribute('position').count, c = new Color(hex), uv = s.getAttribute('uv');
    g.dispose();
    if (hex !== 0xffffff) for (let i = 0; i < count; i++) uv.setXY(i, plain[0], plain[1]);
    s.setAttribute('color', new Float32BufferAttribute(Array.from({ length: count }, () => [c.r, c.g, c.b]).flat(), 3));
    s.setAttribute('aFace', new Float32BufferAttribute(new Array<number>(count).fill(face), 1));
    return s;
  });
  const out = mergeGeometries(ready);
  for (const g of ready) g.dispose();
  return out;
}

/** Paving tile. Its top lies TILE_LIFT_M above the origin and its sides reach below the ground. The ridges run along z. uv: 0..1 on the top. */
export function buildTile(): BufferGeometry {
  // A joint of 3 mm stays open between two tiles.
  const h = TILE / 2 - 0.0015, y = TILE_LIFT_M, low = -0.03, at: number[] = [], normal: number[] = [], uv: number[] = [];
  const quad = (p: readonly (readonly number[])[], n: readonly number[], t: readonly (readonly number[])[]): void => { for (const i of [0, 1, 2, 0, 2, 3]) { at.push(...p[i]!); normal.push(...n); uv.push(...t[i]!); } };
  quad([[-h, y, h], [h, y, h], [h, y, -h], [-h, y, -h]], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  // The sides show the plain rim of the picture.
  const side = [[0.004, 0.004], [0.006, 0.004], [0.006, 0.006], [0.004, 0.006]] as const;
  quad([[-h, low, h], [h, low, h], [h, y, h], [-h, y, h]], [0, 0, 1], side); quad([[h, low, -h], [-h, low, -h], [-h, y, -h], [h, y, -h]], [0, 0, -1], side);
  quad([[h, low, h], [h, low, -h], [h, y, -h], [h, y, h]], [1, 0, 0], side); quad([[-h, low, -h], [-h, low, h], [-h, y, h], [-h, y, -h]], [-1, 0, 0], side);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(at, 3)); g.setAttribute('normal', new Float32BufferAttribute(normal, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return g;
}

/** Stainless post with a domed top, a groove, a ring in the colour of the line between two reflecting ones, and a base cover. */
export function buildBollard(): BufferGeometry {
  const { height, radius: r, baseRadius } = BOLLARD, dome: Vector2[] = [];
  for (let i = 0; i <= 5; i++) { const a = (i / 5) * (Math.PI / 2); dome.push(new Vector2(Math.max(1e-4, r * Math.cos(a)), height - 0.03 + 0.03 * Math.sin(a))); }
  return join([
    [tube(baseRadius, -FOOT_DEPTH, 0.018, 18), SATIN, BRUSHED], [tube(r, 0.018, height - 0.03, 18), STEEL, BRUSHED], [new LatheGeometry(dome, 18), STEEL, BRUSHED],
    [new TorusGeometry(r, 0.005, 6, 18).rotateX(Math.PI / 2).translate(0, height - 0.06, 0), SATIN, BRUSHED],
    [tube(r + 0.0025, 0.63, 0.675, 18), REFLECTOR, FOIL], [tube(r + 0.0025, 0.69, 0.765, 18), LINE6, FOIL], [tube(r + 0.0025, 0.78, 0.825, 18), REFLECTOR, FOIL],
  ]);
}
