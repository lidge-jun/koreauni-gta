import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, PlaneGeometry, SRGBColorSpace } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * One enforcement pole. The foot is the origin, +z looks at the traffic that comes towards the camera, metres.
 * Nothing reaches further than POLE_REACH_M from the axis, so no part of it hangs over the carriageway.
 */
export const POLE_REACH_M = 0.48;
export const POLE_HEIGHT_M = 4.8;
/** The pole goes a little into the ground, so that no gap shows on a slope. */
export const FOOT_DEPTH_M = 0.12;

const STEEL = 0xa9b0b3;
const STEEL_DARK = 0x7f878a;
const SHELL = 0xe4e6e4;
const GLASS = 0x14181c;
const YELLOW = 0xf6c414;
const BLACK = 0x17181a;

const SIGN = { width: 0.72, y0: 2.78, y1: 3.72, band: 0.3, z: 0.1, thick: 0.03 } as const;
const HOUSING = { width: 0.44, height: 0.36, y: 4.34, z0: -0.24, z1: 0.3 } as const;

/** The picture holds the lettering and, below it, a white strip for every part without a picture. */
const PICTURE = { width: 512, height: 256, strip: 48 } as const;
const PLAIN_UV = [0.5, PICTURE.strip / 2 / PICTURE.height] as const;

type Pt = readonly [x: number, y: number];

function finish(g: BufferGeometry, colour: number, keepUv = false): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  const n = flat.getAttribute('position').count;
  const c = new Color(colour);
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3);
  flat.setAttribute('color', new BufferAttribute(colours, 3));
  if (!keepUv) {
    const uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) uv.set(PLAIN_UV, i * 2);
    flat.setAttribute('uv', new BufferAttribute(uv, 2));
  }
  return flat;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour: number): BufferGeometry => finish(new BoxGeometry(w, h, d).translate(x, y, z), colour);
const tube = (top: number, bottom: number, y0: number, y1: number, colour: number, sides = 14): BufferGeometry =>
  finish(new CylinderGeometry(top, bottom, y1 - y0, sides).translate(0, (y0 + y1) / 2, 0), colour);

/** Keeps the part of a convex outline where axis * sign <= limit * sign. */
function clip(points: readonly Pt[], axis: 0 | 1, limit: number, sign: 1 | -1): Pt[] {
  const out: Pt[] = [];
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]!;
    const da = (a[axis] - limit) * sign;
    const db = (b[axis] - limit) * sign;
    if (da <= 0) out.push(a);
    if (da * db < 0) {
      const k = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
    }
  });
  return out;
}

/** Black diagonal stripes on a yellow band, cut off at its edges. */
function hatch(x0: number, x1: number, y0: number, y1: number, z: number): BufferGeometry[] {
  const height = y1 - y0;
  const step = 0.2;
  const parts = [finish(new PlaneGeometry(x1 - x0, height).translate((x0 + x1) / 2, (y0 + y1) / 2, z), YELLOW)];
  for (let x = x0 - height; x < x1; x += step) {
    let shape: Pt[] = [[x, y0], [x + step / 2, y0], [x + step / 2 + height, y1], [x + height, y1]];
    shape = clip(clip(shape, 0, x0, -1), 0, x1, 1);
    if (shape.length < 3) continue;
    const at: number[] = [];
    for (let i = 2; i < shape.length; i++) for (const [px, py] of [shape[0]!, shape[i - 1]!, shape[i]!]) at.push(px, py, z + 0.003);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
    g.computeVertexNormals();
    parts.push(finish(g, BLACK));
  }
  return parts;
}

/** The sheet seen from the front: hatching above and below, the lettering in between. */
function signFace(): BufferGeometry[] {
  const { width, y0, y1, band } = SIGN;
  const z = SIGN.z + SIGN.thick / 2 + 0.002;
  const half = width / 2 - 0.02;
  const letters = new PlaneGeometry(half * 2, y1 - y0 - band * 2).translate(0, (y0 + y1) / 2, z);
  const uv = letters.getAttribute('uv');
  const foot = PICTURE.strip / PICTURE.height;
  for (let i = 0; i < uv.count; i++) uv.setY(i, foot + uv.getY(i) * (1 - foot));
  return [...hatch(-half, half, y0 + 0.02, y0 + band, z), ...hatch(-half, half, y1 - band, y1 - 0.02, z), finish(letters, YELLOW, true)];
}

/** Galvanised pole, cabinet, hatched sign on both sides and the camera housing. */
export function buildPole(): BufferGeometry {
  const { width, y0, y1, z, thick } = SIGN;
  const h = HOUSING;
  const front = signFace();
  const back = signFace().map((g) => g.rotateY(Math.PI));
  const middle = (h.z0 + h.z1) / 2;
  const parts = [
    tube(0.2, 0.21, -FOOT_DEPTH_M, 0.05, STEEL_DARK),
    tube(0.105, 0.105, 0.05, 0.22, STEEL),
    tube(0.062, 0.082, 0.22, h.y - h.height / 2, STEEL),
    tube(0.09, 0.09, 2.7, 2.75, STEEL_DARK),
    box(0.3, 0.52, 0.2, 0, 1.45, -0.17, SHELL),
    box(0.24, 0.02, 0.012, 0, 1.6, -0.275, STEEL_DARK),
    box(width, y1 - y0, thick, 0, (y0 + y1) / 2, z, STEEL),
    box(width, y1 - y0, thick, 0, (y0 + y1) / 2, -z, STEEL),
    ...front,
    ...back,
    box(0.2, 0.06, 0.2, 0, h.y - h.height / 2 - 0.03, 0, STEEL_DARK),
    box(h.width, h.height, h.z1 - h.z0, 0, h.y, middle, SHELL),
    box(h.width + 0.08, 0.03, h.z1 - h.z0 + 0.1, 0, h.y + h.height / 2 + 0.02, middle + 0.02, SHELL),
    box(h.width - 0.05, h.height - 0.05, 0.012, 0, h.y, h.z1 + 0.004, GLASS),
    box(h.width - 0.05, h.height - 0.05, 0.012, 0, h.y, h.z0 - 0.004, GLASS),
    tube(0.012, 0.016, h.y + h.height / 2 + 0.03, POLE_HEIGHT_M, STEEL_DARK, 6),
  ];
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/** Red lamps and flash windows on both ends of the housing. aFlashPart is 0 on a lamp and 1 on a flash window. */
export function buildLenses(): BufferGeometry {
  const { y, z0, z1 } = HOUSING;
  const parts: BufferGeometry[] = [];
  const add = (g: BufferGeometry, part: 0 | 1): void => {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    flat.deleteAttribute('uv');
    flat.setAttribute('aFlashPart', new BufferAttribute(new Float32Array(flat.getAttribute('position').count).fill(part), 1));
    parts.push(flat);
  };
  for (const end of [1, -1] as const) {
    const z = end === 1 ? z1 + 0.014 : -(z0 - 0.014);
    const place = (g: BufferGeometry): BufferGeometry => (end === 1 ? g : g.rotateY(Math.PI));
    add(place(new PlaneGeometry(0.36, 0.17).translate(0, y + 0.06, z)), 1);
    for (const x of [-0.12, 0, 0.12]) add(place(new CircleGeometry(0.036, 16).translate(x, y - 0.09, z)), 0);
  }
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

const FONT = '"Plex KR", "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

type Pen = Pick<CanvasRenderingContext2D, 'fillStyle' | 'font' | 'textAlign' | 'textBaseline' | 'fillRect' | 'fillText'>;
/** Black letters on white. The yellow of the sheet comes from the vertex colours. */
export function drawLettering(g: Pen): void {
  const { width, height, strip } = PICTURE;
  const h = height - strip;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, width, height);
  g.fillStyle = '#17181a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 112px ' + FONT;
  g.fillText('과속단속', width / 2, h * 0.4, width - 28);
  g.font = '700 42px ' + FONT;
  g.fillText('무인 카메라 작동 중', width / 2, h * 0.82, width - 40);
}

/** Null without a page. The sheet is then plain yellow between its stripes. */
export function createLettering(): CanvasTexture | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE.width;
  canvas.height = PICTURE.height;
  const g = canvas.getContext?.('2d');
  if (!g) return null;
  drawLettering(g);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  t.name = 'anam_speed_traps.lettering';
  return t;
}
