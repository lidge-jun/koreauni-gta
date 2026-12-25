/**
 * One shelter as four geometries, one for each draw call:
 *   frame  dark aluminium: posts, cantilever arms, roof frame, cases of the panels, light strip (vertex colours, baked lamp light)
 *   glass  roof, back wall and end pane, and on the ground the contact shade and the pool of light after dark
 *   bench  wooden slats on brackets that are bolted to the posts (vertex colours, baked lamp light)
 *   signs  header, route panels, line map, crimson band and LED board (atlas)
 *
 * Metres. x runs along the kerb, +z looks to the road, feet at y = 0. Buses come from the side of +x.
 */
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF_D_M, HALF_W_M, ROOF_BACK_M, ROOF_FRONT_M, SHELTER_COUNT } from './sites.ts';
import { BAND, MAP, POSTER, headPart, ledPart, panelPart, partUv } from './textures.ts';
import type { Part } from './textures.ts';

export const SHELTER_HEIGHT_M = 2.7;
/** Lowest edge of the roof and of all that hangs from it, above the pavement. */
export const HEADROOM_M = 2.2;
/** Foot plates reach this far below and above the plane of the feet, so no gap shows on ground that is not quite flat. */
export const PLATE_BELOW_M = 0.012;
export const PLATE_ABOVE_M = 0.014;
/** The pool of light ends here on the ground, metres from the middle. */
export const POOL_HALF_W_M = 2.6;
export const POOL_BACK_M = -0.6;
export const POOL_FRONT_M = 2.05;
/** The sheet of shade and light lies this far above the ground. */
export const SHEET_LIFT_M = 0.018;

type P2 = readonly [x: number, z: number];
const POST_X = [-1.8, 0, 1.8] as const;
const POST_Z = -0.34;
const PANEL_X = -1.8;
/** Where the shelter touches the ground. */
export const FEET: readonly P2[] = [
  ...POST_X.map((x): P2 => [x, POST_Z]),
  [PANEL_X, 0.36],
];

const CHARCOAL = 0x2b2f33;
const GRAPHITE = 0x1b1e21;
const STEEL = 0x9aa1a6;
const WOOD = [0xa9743f, 0xb07b45, 0x9f6b38, 0xac7741] as const;
/** The light strip under the roof. */
const STRIP = { y: 2.465, z: 0.34, half: 1.6 } as const;

/** Light of the strip at a point with a normal, 0..1. */
function stripLight(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  let sum = 0;
  for (let i = -3; i <= 3; i++) {
    const dx = (i / 3) * STRIP.half - x, dy = STRIP.y - y, dz = STRIP.z - z, q = dx * dx + dy * dy + dz * dz;
    sum += (0.1 + 0.9 * Math.max(0, (dx * nx + dy * ny + dz * nz) / Math.sqrt(q + 1e-6))) / (0.6 + q);
  }
  return Math.min(1, sum * 0.32);
}

class Parts {
  readonly list: BufferGeometry[] = [];
  /** A box by its limits. lit overrides the light that reaches it. */
  box(hex: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, lit = -1): void {
    const g = new BoxGeometry(x1 - x0, y1 - y0, z1 - z0, Math.max(1, Math.round((x1 - x0) / 0.4)), Math.max(1, Math.round((y1 - y0) / 0.4)), 1).toNonIndexed().translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const at = g.getAttribute('position'), n = g.getAttribute('normal'), c = new Color(hex), colours = new Float32Array(at.count * 3), light = new Float32Array(at.count);
    for (let i = 0; i < at.count; i++) {
      c.toArray(colours, i * 3);
      light[i] = lit >= 0 ? lit : stripLight(at.getX(i), at.getY(i), at.getZ(i), n.getX(i), n.getY(i), n.getZ(i));
    }
    g.deleteAttribute('uv');
    g.setAttribute('color', new Float32BufferAttribute(colours, 3));
    g.setAttribute('aLit', new Float32BufferAttribute(light, 1));
    this.list.push(g);
  }
  finish(name: string): BufferGeometry {
    const g = mergeGeometries(this.list);
    for (const p of this.list) p.dispose();
    g.name = name;
    return g;
  }
}

const HEAD = { w: 2.2, y: 2.58 } as const;
const LED = { w: 1.1, y: 2.31, z: 0.12 } as const;
const PANEL = { z: 0.05, w: 0.72, y: 1.36 } as const;
const BOARD = { x: 0.9, y: 1.46, w: 1.15 } as const;
const BAND_AT = { w: 3.5, y: 2.17 } as const;
const tall = (w: number, [, , pw, ph]: Part): number => (w * ph) / pw;

export function buildFrame(): BufferGeometry {
  const b = new Parts();
  for (const x of POST_X) {
    b.box(CHARCOAL, x - 0.045, x + 0.045, 0, 2.6, POST_Z - 0.045, POST_Z + 0.045);
    b.box(GRAPHITE, x - 0.1, x + 0.1, -PLATE_BELOW_M, PLATE_ABOVE_M, POST_Z - 0.1, POST_Z + 0.1);
    // Arm of the roof, and the short strut below it.
    b.box(CHARCOAL, x - 0.035, x + 0.035, 2.5, 2.59, POST_Z, ROOF_FRONT_M - 0.06);
    b.box(CHARCOAL, x - 0.025, x + 0.025, 2.4, 2.5, POST_Z, POST_Z + 0.22);
  }
  // Roof frame. The front edge carries the header.
  b.box(CHARCOAL, -HALF_W_M, HALF_W_M, 2.47, SHELTER_HEIGHT_M, ROOF_FRONT_M - 0.07, ROOF_FRONT_M - 0.006);
  b.box(CHARCOAL, -HALF_W_M, HALF_W_M, 2.47, SHELTER_HEIGHT_M, ROOF_BACK_M + 0.006, ROOF_BACK_M + 0.07);
  for (const x of [-HALF_W_M, HALF_W_M - 0.06]) b.box(CHARCOAL, x, x + 0.06, 2.52, 2.66, ROOF_BACK_M + 0.07, ROOF_FRONT_M - 0.07);
  // Rails that hold the back wall.
  for (const [a, c] of [[-1.755, -0.045], [0.045, 1.755]] as const) for (const y of [0.28, 2.05]) b.box(CHARCOAL, a, c, y, y + 0.035, POST_Z - 0.022, POST_Z + 0.022);
  for (const [a, c] of [[-1.755, -0.045], [0.045, 1.755]] as const) b.box(CHARCOAL, a, c, 2.275, 2.31, POST_Z - 0.022, POST_Z + 0.022);
  // Clamps of the end pane on the side the buses come from.
  for (const y of [0.55, 1.95]) b.box(STEEL, 1.785, 1.815, y, y + 0.06, POST_Z + 0.045, POST_Z + 0.1);
  // Light strip.
  b.box(GRAPHITE, -STRIP.half - 0.03, STRIP.half + 0.03, STRIP.y + 0.012, 2.5, STRIP.z - 0.05, STRIP.z + 0.05);
  b.box(0xfff6e6, -STRIP.half, STRIP.half, STRIP.y, STRIP.y + 0.012, STRIP.z - 0.035, STRIP.z + 0.035, 1.6);
  // Case of the route panel with its second foot.
  const ph = tall(PANEL.w, panelPart(0)) / 2 + 0.035, pw = PANEL.w / 2 + 0.03;
  b.box(CHARCOAL, PANEL_X - 0.036, PANEL_X + 0.036, PANEL.y - ph, PANEL.y + ph, PANEL.z - pw + 0.02, PANEL.z + pw);
  b.box(CHARCOAL, PANEL_X - 0.03, PANEL_X + 0.03, 0, PANEL.y - ph, 0.33, 0.39);
  b.box(GRAPHITE, PANEL_X - 0.08, PANEL_X + 0.08, -PLATE_BELOW_M, PLATE_ABOVE_M, 0.28, 0.44);
  // Case of the line map.
  const mh = tall(BOARD.w, MAP) / 2 + 0.025, mw = BOARD.w / 2 + 0.025;
  b.box(CHARCOAL, BOARD.x - mw, BOARD.x + mw, BOARD.y - mh, BOARD.y + mh, POST_Z - 0.03, POST_Z + 0.03);
  // LED board on two rods.
  const lh = tall(LED.w, ledPart(0)) / 2 + 0.02;
  b.box(GRAPHITE, -LED.w / 2 - 0.03, LED.w / 2 + 0.03, LED.y - lh, LED.y + lh, LED.z - 0.035, LED.z + 0.035);
  for (const x of [-0.4, 0.4]) b.box(CHARCOAL, x - 0.012, x + 0.012, LED.y + lh, 2.6, LED.z - 0.012, LED.z + 0.012);
  return b.finish('anam_bus_shelters.frame');
}

export function buildBench(): BufferGeometry {
  const b = new Parts();
  WOOD.forEach((hex, i) => { const z = -0.215 + i * 0.105; b.box(hex, -1.75, 1.75, 0.43, 0.468, z, z + 0.09); });
  for (const post of POST_X) {
    // The outer brackets are bolted to the inner sides of their posts, the middle one to the front.
    const x = post - Math.sign(post) * 0.07;
    b.box(STEEL, x - 0.025, x + 0.025, 0.375, 0.43, POST_Z + 0.02, 0.18);
    b.box(STEEL, x - 0.02, x + 0.02, 0.24, 0.375, POST_Z + 0.02, POST_Z + 0.16);
  }
  // Arm rests between the seats.
  for (const x of [-0.62, 0.62]) {
    for (const z of [-0.15, 0.13]) b.box(STEEL, x - 0.015, x + 0.015, 0.468, 0.65, z - 0.015, z + 0.015);
    b.box(STEEL, x - 0.02, x + 0.02, 0.65, 0.675, -0.18, 0.16);
  }
  return b.finish('anam_bus_shelters.bench');
}

/** Height of the pavement at a point of a shelter, in the frame of that shelter. */
export type LocalGround = (index: number, x: number, z: number) => number;
/**
 * aGround: 1 on the ground, the contact shade, and the light after dark. The ground below every shelter bends in its own way, so there is one
 * sheet for each. aOwner says whose it is, -1 for the glass that all of them have, and the material folds up the sheets of the others.
 */
export function buildGlass(ground: LocalGround = () => 0): BufferGeometry {
  const list: BufferGeometry[] = [];
  const add = (g: BufferGeometry, owner: number, at: (x: number, z: number) => readonly [shade: number, pool: number]): void => {
    const q = g.index ? g.toNonIndexed() : g, p = q.getAttribute('position'), marks = new Float32Array(p.count * 3);
    if (q !== g) g.dispose();
    for (let i = 0; i < p.count; i++) { const [s, l] = at(p.getX(i), p.getZ(i)); marks.set([owner < 0 ? 0 : 1, s, l], i * 3); }
    q.deleteAttribute('uv');
    q.setAttribute('aGround', new Float32BufferAttribute(marks, 3));
    q.setAttribute('aOwner', new Float32BufferAttribute(new Float32Array(p.count).fill(owner), 1));
    list.push(q);
  };
  const pane = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void => add(new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), -1, () => [0, 0]);
  pane(-1.84, 1.84, 2.6, 2.612, ROOF_BACK_M + 0.07, ROOF_FRONT_M - 0.07);
  for (const [a, c] of [[-1.755, -0.045], [0.045, 1.755]] as const) pane(a, c, 0.315, 2.05, POST_Z - 0.006, POST_Z + 0.006);
  pane(1.794, 1.806, 0.5, 2.1, POST_Z + 0.05, 0.2);

  // The sheets lie a little above the pavement, on a grid fine enough for soft edges.
  const w = 20, d = 10, smooth = (v: number): number => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
  for (let owner = 0; owner < SHELTER_COUNT; owner++) {
    const sheet = new BufferGeometry(), at: number[] = [], up: number[] = [], index: number[] = [];
    for (let k = 0; k <= d; k++) for (let i = 0; i <= w; i++) {
      const x = -POOL_HALF_W_M + (2 * POOL_HALF_W_M * i) / w, z = POOL_BACK_M + ((POOL_FRONT_M - POOL_BACK_M) * k) / d;
      at.push(x, ground(owner, x, z) + SHEET_LIFT_M, z);
      up.push(0, 1, 0);
      if (i < w && k < d) { const a = k * (w + 1) + i; index.push(a, a + w + 1, a + 1, a + 1, a + w + 1, a + w + 2); }
    }
    sheet.setAttribute('position', new Float32BufferAttribute(at, 3));
    sheet.setAttribute('normal', new Float32BufferAttribute(up, 3));
    sheet.setIndex(index);
    add(sheet, owner, (x, z) => {
      const under = smooth((HALF_W_M + 0.35 - Math.abs(x)) / 0.7) * smooth((z - POOL_BACK_M) / 0.25) * smooth((HALF_D_M + 0.4 - z) / 0.7);
      const pool = smooth((POOL_HALF_W_M - Math.abs(x)) / 1.1) * smooth((z - POOL_BACK_M) / 0.5) * smooth((POOL_FRONT_M - z) / 1.2);
      return [0.34 * under, pool];
    });
  }
  const g = mergeGeometries(list);
  for (const p of list) p.dispose();
  g.name = 'anam_bus_shelters.glass';
  return g;
}

/** aPick says which part changes from shelter to shelter: x the header, y the route panel, z the LED board. All 0 is the same everywhere. */
export function buildSigns(): BufferGeometry {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], pick: number[] = [];
  /** An upright picture with its middle here that looks along (nx, nz). */
  const face = (part: Part, w: number, x: number, y: number, z: number, nx: number, nz: number, which: readonly [number, number, number] = [0, 0, 0]): void => {
    const h = tall(w, part) / 2, { u0, u1, v0, v1 } = partUv(part);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
      position.push(x + (nz * a * w) / 2, y + b * h, z - (nx * a * w) / 2);
      normal.push(nx, 0, nz);
      uv.push(a < 0 ? u0 : u1, b < 0 ? v0 : v1);
      pick.push(...which);
    }
  };
  for (const e of [1, -1]) {
    face(headPart(0), HEAD.w, 0, HEAD.y, e > 0 ? ROOF_FRONT_M - 0.002 : ROOF_BACK_M + 0.002, 0, e, [1, 0, 0]);
    face(panelPart(0), PANEL.w, PANEL_X + e * 0.039, PANEL.y, PANEL.z + 0.01, e, 0, [0, 1, 0]);
    face(ledPart(0), LED.w, 0, LED.y, LED.z + e * 0.038, 0, e, [0, 0, 1]);
    face(e > 0 ? MAP : POSTER, BOARD.w, BOARD.x, BOARD.y, POST_Z + e * 0.033, 0, e);
    // The crimson band runs in front of the posts on both sides.
    face(BAND, BAND_AT.w, 0, BAND_AT.y, POST_Z + e * 0.048, 0, e);
  }
  const g = new BufferGeometry();
  for (const [name, list, n] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['aPick', pick, 3]] as const) g.setAttribute(name, new Float32BufferAttribute(list, n));
  g.name = 'anam_bus_shelters.signs';
  return g;
}
