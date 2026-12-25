/** The four layers and the small set of shapes that all props are made of. Metres, in the frame of a prop. */
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, PlaneGeometry, Quaternion, Vector3 } from 'three/webgpu';
import { partUv } from './atlas.ts';
import type { Part } from './atlas.ts';

/** One draw call each. */
export type LayerName = 'body' | 'net' | 'flags' | 'signs';
export const LAYERS: readonly LayerName[] = ['body', 'net', 'flags', 'signs'];
/** What the corners of a layer carry besides position and normal, with the number of values. */
export const LAYER_ATTRIBUTES: Readonly<Record<LayerName, Readonly<Record<string, number>>>> = {
  body: { color: 3, aFinish: 2 },
  net: { uv: 2, aNet: 2, color: 3 },
  flags: { uv: 2, aMirror: 1, aWind: 2 },
  signs: { uv: 2 },
};

export interface Piece {
  readonly layer: LayerName;
  readonly geometry: BufferGeometry;
  /** Stands on the ground at this point as one rigid thing. */
  readonly on?: readonly [u: number, v: number];
}

export interface Finish { readonly hex: number; readonly rough: number; readonly metal: number }
export const WHITE: Finish = { hex: 0xf3f2ec, rough: 0.38, metal: 0.1 };
export const CRIMSON: Finish = { hex: 0x8b0029, rough: 0.45, metal: 0.15 };
export const STEEL: Finish = { hex: 0x9a9fa3, rough: 0.34, metal: 0.75 };
export const DARK: Finish = { hex: 0x2b2c2f, rough: 0.6, metal: 0.3 };
export const WOOD: Finish = { hex: 0xb07a45, rough: 0.72, metal: 0 };
export const IVORY: Finish = { hex: 0xefe6d2, rough: 0.55, metal: 0.05 };
export const RUBBER: Finish = { hex: 0x6b2a2c, rough: 0.95, metal: 0 };
export const BALL: Finish = { hex: 0xc9601f, rough: 0.7, metal: 0 };
export const BOTTLE: Finish = { hex: 0xd5e6ee, rough: 0.25, metal: 0 };
export const YELLOW: Finish = { hex: 0xe0b020, rough: 0.5, metal: 0 };

export type V3 = readonly [u: number, y: number, v: number];
const fill = (g: BufferGeometry, name: string, values: readonly number[]): void => {
  const n = g.getAttribute('position').count;
  const all = new Float32Array(n * values.length);
  for (let i = 0; i < n; i++) all.set(values, i * values.length);
  g.setAttribute(name, new Float32BufferAttribute(all, values.length));
};

/** Paints a shape for the body layer. */
export function solid(g: BufferGeometry, f: Finish, on?: Piece['on']): Piece {
  g.deleteAttribute('uv');
  fill(g, 'color', new Color(f.hex).toArray());
  fill(g, 'aFinish', [f.rough, f.metal]);
  return { layer: 'body', geometry: g, on };
}
/** A box from its middle. turn: radians about u. */
export function box(f: Finish, size: V3, at: V3, turn = 0, on?: Piece['on']): Piece {
  const g = new BoxGeometry(...size);
  if (turn) g.rotateX(turn);
  return solid(g.translate(...at), f, on);
}
const UP = new Vector3(0, 1, 0);
/** A round bar from one point to another. */
export function bar(f: Finish, from: V3, to: V3, radius: number, sides = 10, on?: Piece['on']): Piece {
  const a = new Vector3(...from);
  const way = new Vector3(...to).sub(a);
  const g = new CylinderGeometry(radius, radius, way.length(), sides, 1);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, way.clone().normalize()));
  return solid(g.translate(a.x + way.x / 2, a.y + way.y / 2, a.z + way.z / 2), f, on);
}

export interface Mesh2 { /** Size of a mesh cell, metres. */ readonly cell: number; /** Thickness of a thread, metres. */ readonly thread: number; readonly hex: number }
export const GOAL_NET: Mesh2 = { cell: 0.12, thread: 0.009, hex: 0xf7f7f2 };
export const CAGE_WIRE: Mesh2 = { cell: 0.06, thread: 0.005, hex: 0xb9bdc0 };

/**
 * A sheet of net between four corners, in the order bottom left, bottom right, top right, top left. bag: how far its middle hangs out along
 * the normal. The texture coordinates count metres.
 */
export function net(look: Mesh2, [a, b, c, d]: readonly [V3, V3, V3, V3], nu: number, nv: number, bag = 0): Piece {
  const p = [a, b, c, d].map((q) => new Vector3(...q)) as [Vector3, Vector3, Vector3, Vector3];
  const out = new Vector3().crossVectors(p[1].clone().sub(p[0]), p[3].clone().sub(p[0])).normalize();
  const width = (p[0].distanceTo(p[1]) + p[3].distanceTo(p[2])) / 2;
  const height = (p[0].distanceTo(p[3]) + p[1].distanceTo(p[2])) / 2;
  const g = new PlaneGeometry(1, 1, nu, nv);
  const at = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  const [low, high] = [new Vector3(), new Vector3()];
  for (let i = 0; i < at.count; i++) {
    const [s, t] = [uv.getX(i), uv.getY(i)];
    low.lerpVectors(p[0], p[1], s);
    high.lerpVectors(p[3], p[2], s);
    low.lerp(high, t).addScaledVector(out, bag * Math.sin(Math.PI * s) * Math.sin(Math.PI * t));
    at.setXYZ(i, low.x, low.y, low.z);
    uv.setXY(i, s * width, t * height);
  }
  g.computeVertexNormals();
  fill(g, 'aNet', [look.cell, look.thread / look.cell]);
  fill(g, 'color', new Color(look.hex).toArray());
  return { layer: 'net', geometry: g };
}

/** A flat print that looks towards v, or away from it. */
export function print(part: Part, w: number, h: number, at: V3, back = false): Piece {
  const g = new PlaneGeometry(w, h);
  mapTo(g, part);
  if (back) g.rotateY(Math.PI);
  return { layer: 'signs', geometry: g.translate(...at) };
}
function mapTo(g: BufferGeometry, part: Part): { readonly u0: number; readonly u1: number } {
  const { u0, u1, v0, v1 } = partUv(part);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
  return { u0, u1 };
}

/**
 * Cloth that is held along its edge at u0 and, with tied, at the top as well. aWind holds how far a corner may swing in metres and where it is
 * in the wave. aMirror is u0 + u1 of its picture, so that the other side of the cloth can be read as well.
 */
export function cloth(part: Part, w: number, h: number, u0: number, y0: number, swing: number, phase: number, tied: boolean): Piece {
  const g = new PlaneGeometry(w, h, 10, tied ? 12 : 5);
  const uv = g.getAttribute('uv');
  const wind = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) {
    const [s, t] = [uv.getX(i), uv.getY(i)];
    wind[i * 2] = swing * s ** 1.3 * (tied ? Math.sin(Math.PI * t) * 0.75 + 0.25 * (1 - t) * t : 1);
    wind[i * 2 + 1] = phase + s * (tied ? 2.2 : 5) + t * (tied ? 3 : 0.8);
  }
  g.setAttribute('aWind', new Float32BufferAttribute(wind, 2));
  const { u0: a, u1: b } = mapTo(g, part);
  fill(g, 'aMirror', [a + b]);
  return { layer: 'flags', geometry: g.translate(u0 + w / 2, y0 + h / 2, 0) };
}
