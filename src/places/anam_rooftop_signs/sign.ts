/**
 * Shape of a rooftop sign: square steel tube, foot plates and the painted case, every one of them a box of its own, and the lit sheet in front.
 * Boxes keep the thickness of the tubes the same on signs of any size, and one instanced box draws all of them.
 */
import { BoxGeometry, Color, Matrix4, PlaneGeometry, Quaternion, Vector3 } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { LIFT_M, MODULE_NAME } from './sites.ts';
import type { Look, RoofSign } from './sites.ts';

/** Depths behind the wall, metres. The sheet lies inside a rim, a little in front of the case. */
export const DEPTH = { rim: 0.32, face: 0.34, caseFront: 0.375, caseBack: 0.56, post: 0.62, brace: 1.7 } as const;
/** Width of the rim around the sheet. */
export const RIM_M = 0.05;
const TUBE = 0.07;
const THIN = 0.045;
const PLATE = { half: 0.14, high: 0.025 } as const;

const STEEL = 0x767d80;
const PLATE_STEEL = 0x5d6366;
const BOX_GREY = 0xb4b7b3;
/** Paint of the case and its rim. */
export const CASES: Readonly<Record<Look, number>> = { crimson: 0x4a1620, amber: 0x3a2f27, teal: 0x1d3436, coral: 0x4b2c27, ivory: 0x4d4a45 };

type P3 = readonly [u: number, y: number, z: number];
/** A box in the frame of its sign. */
export interface Member { readonly part: 'plate' | 'tube' | 'case' | 'rim' | 'control'; readonly matrix: Matrix4; readonly color: number }

const X = new Vector3(1, 0, 0);

/** Upright box between two corners. */
function box(part: Member['part'], color: number, u0: number, u1: number, y0: number, y1: number, z0: number, z1: number): Member {
  const matrix = new Matrix4().makeScale(u1 - u0, y1 - y0, z1 - z0).setPosition((u0 + u1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return { part, matrix, color };
}
/** Square tube between two points on its axis. */
function tube(a: P3, b: P3, thick: number): Member {
  const from = new Vector3(...a);
  const way = new Vector3(...b).sub(from);
  const length = way.length();
  const turn = new Quaternion().setFromUnitVectors(X, way.clone().divideScalar(length));
  return { part: 'tube', matrix: new Matrix4().compose(from.addScaledVector(way, 0.5), turn, new Vector3(length, thick, thick)), color: STEEL };
}

/** Places of the posts along the wall. */
export function postsOf(s: Pick<RoofSign, 'width' | 'upright'>): number[] {
  const n = s.upright ? 2 : s.width > 5 ? 4 : 3;
  const reach = s.width / 2 - (s.upright ? 0.2 : 0.35);
  return Array.from({ length: n }, (_, i) => -reach + (2 * reach * i) / (n - 1));
}

/** Everything of a sign but its lit sheet. The feet stand at y = 0. */
export function membersOf(s: RoofSign): Member[] {
  const out: Member[] = [];
  const half = s.width / 2;
  const top = LIFT_M + s.height;
  const paint = CASES[s.look];
  const posts = postsOf(s);
  const post = -DEPTH.post;
  const foot = -DEPTH.brace;
  /** Middle of a tube that lies on the slab. */ const low = 0.3;

  // Case with a rim that stands out around the sheet.
  out.push(box('case', paint, -half, half, LIFT_M, top, -DEPTH.caseBack, -DEPTH.caseFront));
  for (const [y0, y1] of [[LIFT_M, LIFT_M + RIM_M], [top - RIM_M, top]] as const) out.push(box('rim', paint, -half, half, y0, y1, -DEPTH.caseFront, -DEPTH.rim));
  for (const [u0, u1] of [[-half, -half + RIM_M], [half - RIM_M, half]] as const) out.push(box('rim', paint, u0, u1, LIFT_M + RIM_M, top - RIM_M, -DEPTH.caseFront, -DEPTH.rim));

  for (const u of posts) {
    // Post behind the case, and a brace from its upper part back to the slab.
    const high = top - Math.min(0.25, s.height * 0.15);
    out.push(box('tube', STEEL, u - TUBE / 2, u + TUBE / 2, 0, top - 0.08, post - TUBE / 2, post + TUBE / 2));
    out.push(tube([u, high, post], [u, 0.05, foot], THIN + 0.01));
    // A strut stiffens post and brace where the case begins.
    const share = (high - LIFT_M) / (high - 0.05);
    out.push(tube([u, LIFT_M, post], [u, LIFT_M, post + (foot - post) * share], THIN));
    out.push(tube([u, low, post], [u, 0.05, foot], THIN));
    for (const z of [post, foot]) out.push(box('plate', PLATE_STEEL, u - PLATE.half, u + PLATE.half, 0, PLATE.high, z - PLATE.half, z + PLATE.half));
  }

  // Rails that carry the case, a chord above the slab and a rail that joins the braces.
  const end = posts[posts.length - 1]!;
  const rails = s.upright ? [0.12, 0.38, 0.64, 0.9] : [0.16, 0.84];
  for (const t of rails) out.push(box('tube', STEEL, -half + 0.08, half - 0.08, LIFT_M + s.height * t - THIN / 2, LIFT_M + s.height * t + THIN / 2, -DEPTH.caseBack - THIN, -DEPTH.caseBack));
  out.push(box('tube', STEEL, -end, end, low - THIN / 2, low + THIN / 2, post - THIN / 2, post + THIN / 2));
  out.push(box('tube', STEEL, -end, end, LIFT_M - 0.1 - THIN / 2, LIFT_M - 0.1 + THIN / 2, post - THIN / 2, post + THIN / 2));
  out.push(box('tube', STEEL, -end, end, 0.07, 0.07 + THIN, foot - THIN / 2, foot + THIN / 2));

  // Zigzag of the truss between the posts, below the case, and up the back of an upright sign.
  const lace = (u0: number, u1: number, y0: number, y1: number, turned: boolean): void => {
    out.push(turned ? tube([u0, y1, post], [u1, y0, post], THIN) : tube([u0, y0, post], [u1, y1, post], THIN));
  };
  for (let i = 1; i < posts.length; i++) lace(posts[i - 1]!, posts[i]!, low, LIFT_M - 0.1, i % 2 === 0);
  if (s.upright) for (let i = 1; i < rails.length; i++) lace(posts[0]!, posts[1]!, LIFT_M + s.height * rails[i - 1]!, LIFT_M + s.height * rails[i]!, i % 2 === 1);

  // Grey cabinet with the power supply on the first post.
  const u = posts[0]!;
  out.push(box('control', BOX_GREY, u - 0.17, u + 0.17, 0.7, 1.18, post - TUBE / 2 - 0.17, post - TUBE / 2));
  return out;
}

/** The lit sheet in the frame of its sign. */
export function faceOf(s: Pick<RoofSign, 'width' | 'height'>): Matrix4 {
  return new Matrix4().makeScale(s.width - 2 * RIM_M, s.height - 2 * RIM_M, 1).setPosition(0, LIFT_M + s.height / 2, -DEPTH.face);
}
/** From the frame of a sign to the map. */
export function signMatrix(s: Pick<RoofSign, 'x' | 'z' | 'yaw' | 'roofY'>): Matrix4 {
  return new Matrix4().makeRotationY(s.yaw).setPosition(s.x, s.roofY, s.z);
}

/** Box of one metre. Without uv, because the steel has no picture. */
export function memberGeometry(): BufferGeometry {
  const g = new BoxGeometry(1, 1, 1);
  g.deleteAttribute('uv');
  g.name = MODULE_NAME + '.frames';
  return g;
}
/** Sheet of one metre that looks along +z. */
export function sheetGeometry(): BufferGeometry {
  const g = new PlaneGeometry(1, 1);
  g.name = MODULE_NAME + '.faces';
  return g;
}
const tone = new Color();
/** Colour for the instance list, linear. */
export function putColor(hex: number, to: Float32Array, at: number): void {
  tone.setHex(hex).toArray(to, at);
}
