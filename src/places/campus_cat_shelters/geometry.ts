/**
 * Geometry of a shelter: a gabled wooden house with a cushion on a small deck, two bowls before it and a notice board beside it.
 * Everything that is wood, cloth, steel or china is one geometry, the two printed faces are a second one and the shade on the ground a third.
 */
import {
  BoxGeometry, BufferGeometry, CircleGeometry, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, IcosahedronGeometry, LatheGeometry, Path, PlaneGeometry, Shape,
  TorusGeometry, Vector2,
} from 'three/webgpu';
import { ATLAS_H, ATLAS_W, BOARD_PART, PLATE_PART } from './atlas.ts';
import { HALF_D_M, HALF_W_M, SHELTER_COUNT } from './sites.ts';

/** Top of the deck above the highest ground below the shelter, about as tall as the tufts of the lawn. */
export const DECK_M = 0.1;
/** Plinth and post reach this far down, so that no air shows on a slope. */
export const SKIRT_M = 0.36;
/** The house with its roof, metres. */
export const HOUSE = { width: 0.85, depth: 0.6, height: 0.72, u: 0.14, v: -0.12 } as const;
/** Top of the notice board. */
export const HEIGHT_M = 0.97;
/** Food and water of a shelter nobody has cared for yet lie this much lower, below the bottom of the bowls. */
export const EMPTY_DROP_M = 0.055;
export const DECK_RECT = { u0: -0.3, u1: 0.58, v0: -0.44, v1: 0.54 } as const;
export const POST_U_M = -0.51;
export const POST_V_M = 0.1;
/** The shade on the ground reaches this far beyond the shelter. */
export const SHADE_REACH_M = 0.3;

/** Half width of the walls, height of the roof boards above the wall at the ridge, and their slope. */
const WALL_U = 0.37;
const WALL_BACK = -0.26;
const WALL_FRONT = 0.26;
const RIDGE = 0.688;
const SLOPE = 0.676;
const TILT = Math.atan(SLOPE);
const DOOR = { half: 0.17, foot: 0.03, spring: 0.19 } as const;

/** wood: 1 where rain darkens the grain, less under the roof. filling: 1 for what lies in a full bowl. */
interface Paint { readonly color: number; readonly rough: number; readonly metal?: number; readonly wood?: number; readonly filling?: number }
const CEDAR = 0xb4713c;
const PINE = 0xcf9a5e;
const CRIMSON = 0x8b0029;
const wood = (color: number, wet = 1): Paint => ({ color, rough: 0.74, wood: wet });

class Parts {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly finish: number[] = [];

  /** Takes a geometry over and frees it. u, y and v move it into the frame of the shelter. */
  add(part: BufferGeometry, u: number, y: number, v: number, paint: Paint, light = 1): void {
    part.translate(u, y, v);
    const flat = part.index ? part.toNonIndexed() : part;
    const at = flat.getAttribute('position');
    const n = flat.getAttribute('normal');
    const c = new Color(paint.color);
    for (let i = 0; i < at.count; i++) {
      const [x, h, z] = [at.getX(i), at.getY(i), at.getZ(i)];
      const [nx, ny, nz] = [n.getX(i), n.getY(i), n.getZ(i)];
      const k = light * shade(x, h, z, nx, ny, nz);
      this.position.push(x, h, z);
      this.normal.push(nx, ny, nz);
      this.color.push(c.r * k, c.g * k, c.b * k);
      this.finish.push(paint.rough, paint.metal ?? 0, paint.wood ?? 0, paint.filling ?? 0);
    }
    if (flat !== part) flat.dispose();
    part.dispose();
  }

  /** A box between two corners. */
  box(u0: number, u1: number, y0: number, y1: number, v0: number, v1: number, paint: Paint, light = 1): void {
    this.add(new BoxGeometry(u1 - u0, y1 - y0, v1 - v0), (u0 + u1) / 2, (y0 + y1) / 2, (v0 + v1) / 2, paint, light);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.color, 3));
    g.setAttribute('aFinish', new Float32BufferAttribute(this.finish, 4));
    return g;
  }
}

/** Light that reaches a corner: less inside the house, below the eaves and near the ground. */
function shade(u: number, y: number, v: number, nu: number, ny: number, nv: number): number {
  const x = u - HOUSE.u;
  const z = v - HOUSE.v;
  const h = y - DECK_M;
  let k = 1;
  // Inner faces of the walls count as well, although their corners lie on the outline of the house.
  const inner = (nv > 0.5 && z < WALL_BACK + 0.03) || (nv < -0.5 && z > WALL_FRONT - 0.03 && z < WALL_FRONT - 0.01) || (nu * x < 0 && Math.abs(nu) > 0.5 && Math.abs(x) < WALL_U && Math.abs(z) < WALL_FRONT);
  const inside = Math.abs(x) < WALL_U - 0.005 && z > WALL_BACK + 0.005 && z < WALL_FRONT - 0.005 && h < RIDGE - SLOPE * Math.abs(x) + 0.004;
  const within = h > -0.001 && (inner || inside);
  if (within) k *= 0.4 + 0.35 * Math.max(0, Math.min(1, (z - WALL_BACK) / (WALL_FRONT - WALL_BACK))) * (1 - 0.5 * Math.max(0, h) / RIDGE);
  else if (ny < 0.2 && h > 0.3 && h < 0.45 && Math.abs(nu) > 0.5) k *= 0.8;
  if (y < DECK_M - 0.03) k *= 0.55 + 0.45 * Math.max(0, Math.min(1, (y + 0.05) / DECK_M));
  if (ny < -0.5) k *= 0.6;
  return k * (nv < -0.5 ? 0.94 : 1);
}

/** Small steady differences between boards. */
const vary = (i: number): number => 0.92 + 0.16 * (((i * 37) % 11) / 10);

/** Front or back wall in one piece, seen from the front. */
function gable(open: boolean): ExtrudeGeometry {
  const eave = RIDGE - SLOPE * WALL_U;
  const wall = new Shape([new Vector2(-WALL_U, 0), new Vector2(WALL_U, 0), new Vector2(WALL_U, eave), new Vector2(0, RIDGE), new Vector2(-WALL_U, eave)]);
  if (open) {
    const door = new Path();
    door.moveTo(-DOOR.half, DOOR.foot);
    door.lineTo(-DOOR.half, DOOR.spring);
    door.absarc(0, DOOR.spring, DOOR.half, Math.PI, 0, true);
    door.lineTo(DOOR.half, DOOR.foot);
    door.lineTo(-DOOR.half, DOOR.foot);
    wall.holes.push(door);
  }
  return new ExtrudeGeometry(wall, { depth: 0.022, bevelEnabled: false, curveSegments: 14 });
}

/** The crimson frame around the entrance. */
function frame(): ExtrudeGeometry {
  const wide = 0.026;
  const outer = new Shape();
  outer.moveTo(-DOOR.half - wide, DOOR.foot);
  outer.lineTo(-DOOR.half, DOOR.foot);
  outer.lineTo(-DOOR.half, DOOR.spring);
  outer.absarc(0, DOOR.spring, DOOR.half, Math.PI, 0, true);
  outer.lineTo(DOOR.half, DOOR.foot);
  outer.lineTo(DOOR.half + wide, DOOR.foot);
  outer.lineTo(DOOR.half + wide, DOOR.spring);
  outer.absarc(0, DOOR.spring, DOOR.half + wide, 0, Math.PI, false);
  outer.lineTo(-DOOR.half - wide, DOOR.foot);
  return new ExtrudeGeometry(outer, { depth: 0.014, bevelEnabled: false, curveSegments: 14 });
}

function deck(p: Parts): void {
  const { u0, u1, v0, v1 } = DECK_RECT;
  p.box(u0 + 0.02, u1 - 0.02, -SKIRT_M, DECK_M - 0.024, v0 + 0.02, v1 - 0.02, wood(0x8a5a33));
  const boards = 7;
  const wide = (v1 - v0) / boards;
  for (let i = 0; i < boards; i++) p.box(u0, u1, DECK_M - 0.026, DECK_M, v0 + i * wide + 0.003, v0 + (i + 1) * wide - 0.003, wood(PINE), vary(i + 3) * 0.94);
}

function house(p: Parts): void {
  const { u, v } = HOUSE;
  const eave = RIDGE - SLOPE * WALL_U;
  p.add(gable(false), u, DECK_M, v + WALL_BACK, wood(CEDAR));
  p.add(gable(true), u, DECK_M, v + WALL_FRONT - 0.022, wood(CEDAR));
  p.add(frame(), u, DECK_M, v + WALL_FRONT, { color: CRIMSON, rough: 0.55, wood: 0.5 });
  // Side walls of four boards, each a little over the one below it.
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
    const high = eave / 4;
    const board = new BoxGeometry(0.018, high + 0.012, WALL_FRONT - WALL_BACK - 0.002);
    board.rotateZ(side * 0.05);
    p.add(board, u + side * (WALL_U - 0.006), DECK_M + (i + 0.5) * high, v, wood(CEDAR), vary(i + (side > 0 ? 5 : 0)));
  }
  // Corner posts.
  for (const side of [-1, 1]) for (const z of [WALL_BACK, WALL_FRONT]) {
    const [a, b] = [u + side * (WALL_U - 0.012), v + z];
    p.box(a - 0.018, a + 0.018, DECK_M, DECK_M + eave - 0.012, b - 0.012, b + 0.012, wood(PINE), 0.95);
  }
  // Roof: five overlapping boards on each side, a fascia below their ends and the ridge.
  const long = HOUSE.width / 2 / Math.cos(TILT);
  const rows = 5;
  for (const side of [-1, 1]) {
    for (let i = 0; i < rows; i++) {
      const s = ((i + 0.5) * long) / rows;
      const lift = 0.014 + 0.004;
      const board = new BoxGeometry(long / rows + 0.016, 0.014, HOUSE.depth);
      board.rotateZ(-side * (TILT - 0.055));
      const x = Math.min(s, long - long / rows / 2 - 0.006) * Math.cos(TILT);
      p.add(board, u + side * x, DECK_M + RIDGE - SLOPE * x + lift, v, wood(0x9c5a2c), vary(i * 2 + (side > 0 ? 1 : 0)));
    }
    for (const z of [-HOUSE.depth / 2 + 0.008, HOUSE.depth / 2 - 0.008]) {
      const fascia = new BoxGeometry(long - 0.02, 0.034, 0.014);
      fascia.rotateZ(-side * TILT);
      const x = ((long - 0.02) / 2) * Math.cos(TILT);
      p.add(fascia, u + side * x, DECK_M + RIDGE - SLOPE * x - 0.01, v + z, wood(PINE), 0.98);
    }
  }
  const ridge = new CylinderGeometry(0.02, 0.02, HOUSE.depth, 8);
  ridge.rotateX(Math.PI / 2);
  p.add(ridge, u, DECK_M + HOUSE.height - 0.02, v, { color: CRIMSON, rough: 0.55, wood: 0.6 });

  p.box(u - WALL_U + 0.02, u + WALL_U - 0.02, DECK_M, DECK_M + 0.006, v + WALL_BACK + 0.022, v + WALL_FRONT - 0.022, wood(PINE, 0));

  // Cushion with a thick rim.
  const rim = new TorusGeometry(0.17, 0.052, 10, 28);
  rim.rotateX(Math.PI / 2);
  rim.scale(1.32, 1.05, 0.94);
  p.add(rim, u, DECK_M + 0.056, v, { color: 0xe9d9bd, rough: 0.96 }, 1.35);
  const pad = new CylinderGeometry(0.155, 0.17, 0.05, 28);
  pad.scale(1.32, 1, 0.94);
  p.add(pad, u, DECK_M + 0.03, v, { color: 0xa3183c, rough: 0.98 }, 1.35);
}

/** Outline of a bowl from its foot up over the rim and down to its bottom inside, radius and height. */
const BOWL: readonly Vector2[] = [[0, 0], [0.09, 0], [0.094, 0.006], [0.082, 0.05], [0.079, 0.054], [0.075, 0.051], [0.066, 0.014], [0, 0.012]].map(([r, y]) => new Vector2(r, y));
/** Middle of both bowls: dry food on the visitor's left, water on the right. */
export const BOWLS = { food: [HOUSE.u - 0.17, 0.37], water: [HOUSE.u + 0.17, 0.37] } as const;

function bowls(p: Parts): void {
  const steel: Paint = { color: 0xc9ccce, rough: 0.3, metal: 0.65 };
  const china: Paint = { color: 0xf6f3ea, rough: 0.22 };
  const [fu, fv] = BOWLS.food;
  const [wu, wv] = BOWLS.water;
  p.add(new LatheGeometry([...BOWL], 28), fu, DECK_M, fv, steel);
  p.add(new LatheGeometry([...BOWL], 28), wu, DECK_M, wv, china);
  const band = new CylinderGeometry(0.0888, 0.0921, 0.012, 28, 1, true);
  p.add(band, wu, DECK_M + 0.024, wv, { color: CRIMSON, rough: 0.3 });

  const kibble: Paint = { color: 0x8a5630, rough: 0.9, filling: 1 };
  const heap = new LatheGeometry([new Vector2(0.07, 0), new Vector2(0.045, 0.012), new Vector2(0, 0.018)], 18);
  p.add(heap, fu, DECK_M + 0.034, fv, kibble, 0.7);
  // Pieces of dry food in a spiral over the heap.
  for (let i = 0; i < 46; i++) {
    const r = 0.066 * Math.sqrt((i + 0.5) / 46);
    const a = i * 2.39996;
    const piece = new IcosahedronGeometry(0.0085, 0);
    piece.scale(1, 0.62, 1);
    piece.rotateY(i);
    p.add(piece, fu + r * Math.cos(a), DECK_M + 0.053 - 0.2 * r + (i % 3) * 0.001, fv + r * Math.sin(a), kibble, vary(i) * 1.05);
  }
  const water = new CircleGeometry(0.0725, 28);
  water.rotateX(-Math.PI / 2);
  p.add(water, wu, DECK_M + 0.043, wv, { color: 0x7fa3ad, rough: 0.05, filling: 1 });
}

const BOARD_M = { w: 0.38, h: 0.4, y: 0.75 } as const;
const PLATE_M = { w: 0.34, h: 0.085, y: DECK_M + 0.462 } as const;

function board(p: Parts): void {
  p.box(POST_U_M - 0.02, POST_U_M + 0.02, -SKIRT_M, BOARD_M.y + BOARD_M.h / 2, POST_V_M - 0.02, POST_V_M + 0.02, wood(0x8a5a33));
  p.box(POST_U_M - BOARD_M.w / 2 - 0.012, POST_U_M + BOARD_M.w / 2 + 0.012, BOARD_M.y - BOARD_M.h / 2 - 0.012, BOARD_M.y + BOARD_M.h / 2 + 0.006, POST_V_M + 0.02, POST_V_M + 0.038, wood(PINE));
  p.box(POST_U_M - 0.21, POST_U_M + 0.21, BOARD_M.y + BOARD_M.h / 2 + 0.004, HEIGHT_M, POST_V_M - 0.012, POST_V_M + 0.062, { color: CRIMSON, rough: 0.55, wood: 0.6 });
  const front = HOUSE.v + WALL_FRONT;
  p.box(HOUSE.u - PLATE_M.w / 2 - 0.008, HOUSE.u + PLATE_M.w / 2 + 0.008, PLATE_M.y - PLATE_M.h / 2 - 0.008, PLATE_M.y + PLATE_M.h / 2 + 0.008, front - 0.002, front + 0.012, wood(PINE));
}

export function buildBody(): BufferGeometry {
  const p = new Parts();
  deck(p);
  house(p);
  bowls(p);
  board(p);
  return p.build();
}

/** The two printed faces, with the texture coordinates of the first column of the atlas. */
export function buildPrints(): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const face = (w: number, h: number, u: number, y: number, v: number, [px, py, pw, ph]: readonly [number, number, number, number]): void => {
    const plane = new PlaneGeometry(w, h).translate(u, y, v);
    const flat = plane.toNonIndexed();
    position.push(...flat.getAttribute('position').array);
    normal.push(...flat.getAttribute('normal').array);
    const at = flat.getAttribute('uv');
    for (let i = 0; i < at.count; i++) uv.push((px + at.getX(i) * pw) / ATLAS_W, 1 - (py + (1 - at.getY(i)) * ph) / ATLAS_H);
    flat.dispose();
    plane.dispose();
  };
  face(BOARD_M.w, BOARD_M.h, POST_U_M, BOARD_M.y, POST_V_M + 0.04, BOARD_PART);
  face(PLATE_M.w, PLATE_M.h, HOUSE.u, PLATE_M.y, HOUSE.v + WALL_FRONT + 0.014, PLATE_PART);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return g;
}

/** Distance from a rectangle on the ground, 0 inside. */
const outside = (u: number, v: number, u0: number, u1: number, v0: number, v1: number): number => Math.hypot(Math.max(u0 - u, 0, u - u1), Math.max(v0 - v, 0, v - v1));

/**
 * Soft shade around the plinth and the post. The ground is a little different at every shelter, so there is one sheet for each of them:
 * aShade holds the number of the shelter and the darkness. heightAt gives the ground in the frame of a shelter.
 */
export function buildShade(heightAt: (index: number, u: number, v: number) => number): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const part: number[] = [];
  const [nu, nv] = [16, 14];
  const { u0, u1, v0, v1 } = DECK_RECT;
  const dark = (u: number, v: number): number => {
    const soft = (d: number, reach: number): number => Math.max(0, 1 - d / reach) ** 2;
    return Math.max(0.62 * soft(outside(u, v, u0, u1, v0, v1), 0.26), 0.4 * soft(Math.hypot(u - POST_U_M, v - POST_V_M), 0.16));
  };
  for (let index = 0; index < SHELTER_COUNT; index++) {
    const corner = (i: number, k: number): void => {
      const u = ((i / nu) * 2 - 1) * (HALF_W_M + SHADE_REACH_M);
      const v = ((k / nv) * 2 - 1) * (HALF_D_M + SHADE_REACH_M);
      position.push(u, heightAt(index, u, v) + 0.006, v);
      normal.push(0, 1, 0);
      part.push(index, dark(u, v));
    };
    for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) {
      corner(i, k); corner(i, k + 1); corner(i + 1, k);
      corner(i + 1, k); corner(i, k + 1); corner(i + 1, k + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('aShade', new Float32BufferAttribute(part, 2));
  return g;
}
