/** Turns the files of the kit into plain lists, and joins everything that stands in one square into a few meshes. */
import { BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, Vector3 } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import { surfaceIndex } from '../../city/core/surface.ts';
import { BLADES, FASCIAS, MENUS, ROOMS, VILLAS } from './generated/art.ts';
import type { Uv } from './generated/art.ts';
import { BASE } from './ground.ts';
import type { Placed } from './ground.ts';
import { boxOf, modelOf } from './sites.ts';
import type { Stand } from './sites.ts';

/** Corners of one prototype that share a draw. */
export interface Piece { slot: string; position: Float32Array; normal: Float32Array; surface: Uint8Array; uv: Float32Array; tint: Uint8Array; wear: Uint8Array; index: Uint32Array }
export type Kit = ReadonlyMap<string, readonly Piece[]>;
/** Marks in the third number of the wear, written by core.ts: the place decides about paint or picture. */
const PAINT_A = 1, PAINT_B = 2, ART = 3;
const list = (g: BufferGeometry, name: string, n: number, scale: number): Float32Array => { const a = g.getAttribute(name), out = new Float32Array(a.count * n); for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a.getComponent(i, k) * scale; return out; };
const bytes = (g: BufferGeometry, name: string, scale: number): Uint8Array => Uint8Array.from(list(g, name, 4, scale), (v) => Math.round(v));
/** Prototypes of a file by the names of its nodes. */
export function readKit(scene: Object3D): Kit {
  const out = new Map<string, Piece[]>(), at = new Vector3(), turn = new Vector3(); scene.updateMatrixWorld(true);
  for (const node of scene.children) node.traverse((o) => {
    if (!(o instanceof Mesh)) return; const g = o.geometry as BufferGeometry, position = list(g, 'position', 3, 1), normal = list(g, 'normal', 3, 1);
    for (let i = 0; i < position.length; i += 3) { at.fromArray(position, i).applyMatrix4(o.matrixWorld).toArray(position, i); turn.fromArray(normal, i).transformDirection(o.matrixWorld).toArray(normal, i); }
    const surface = new Uint8Array(position.length / 3), mark = g.getAttribute('_surface'); for (let i = 0; i < surface.length; i++) surface[i] = mark.getX(i);
    const piece: Piece = { slot: (o.material as { name: string }).name, position, normal, surface, uv: list(g, 'uv', 2, 1), tint: bytes(g, 'color', 255), wear: bytes(g, '_wear', 255), index: Uint32Array.from(g.index!.array) }, e = out.get(node.name); if (e) e.push(piece); else out.set(node.name, [piece]);
  });
  return out;
}
const pictures: Readonly<Record<string, Readonly<Record<string, Uv>>>> = { fascia: FASCIAS, blade: BLADES, menu: MENUS, villa: VILLAS };
const linear = new Color(), paintOf = (hex: number): readonly [number, number, number] => { linear.setHex(hex); return [linear.r, linear.g, linear.b]; };

export interface Joined { slot: string; position: Float32Array; normal: Int8Array; uv: Float32Array; tint: Uint8Array; wear: Uint8Array; index: Uint32Array }
/** Everything of the list in as few pieces as there are slots, in metres from the origin. skirts: with the concrete under upright things. skip: model names drawn by dedicated Tripo meshes instead of the kit. */
export function join(kit: Kit, placed: readonly Placed[], origin: readonly [number, number, number], skirts: boolean, skip?: ReadonlySet<string>): Joined[] {
  const parts = new Map<string, { p: Piece; at: Placed }[]>(); for (const at of placed) { if (skip?.has(at.q.model)) continue; for (const p of kit.get(at.q.model as string) ?? []) { const e = parts.get(p.slot); if (e) e.push({ p, at }); else parts.set(p.slot, [{ p, at }]); } }
  if (skirts) for (const at of placed) if (at.seat.base > 0) { const e = parts.get('solid'), p = skirt(at); if (e) e.push({ p, at }); else parts.set('solid', [{ p, at }]); }
  const v = new Vector3(), move = new Matrix4();
  return [...parts].map(([slot, pieces]) => {
    const n = pieces.reduce((k, { p }) => k + p.position.length / 3, 0), m = pieces.reduce((k, { p }) => k + p.index.length, 0), out: Joined = { slot, position: new Float32Array(n * 3), normal: new Int8Array(n * 4), uv: new Float32Array(n * 2), tint: new Uint8Array(n * 4), wear: new Uint8Array(n * 4), index: new Uint32Array(m) }; let c = 0, i0 = 0;
    for (const { p, at } of pieces) {
      const { q } = at, kind = modelOf(q).art, art = kind && q.art ? pictures[kind]![q.art] : undefined, room = q.art ? ROOMS[q.art] ?? 0 : 0, paints = [null, paintOf(q.a), paintOf(q.b)] as const, k = p.position.length / 3; move.makeTranslation(-origin[0], -origin[1], -origin[2]).multiply(at.matrix);
      for (let i = 0; i < k; i++) {
        const t = c + i, mark = p.wear[i * 4 + 2]!; v.fromArray(p.position, i * 3).applyMatrix4(move).toArray(out.position, t * 3); v.fromArray(p.normal, i * 3).transformDirection(at.matrix); out.normal[t * 4] = Math.round(v.x * 127); out.normal[t * 4 + 1] = Math.round(v.y * 127); out.normal[t * 4 + 2] = Math.round(v.z * 127); out.normal[t * 4 + 3] = p.surface[i]!;
        out.uv[t * 2] = p.uv[i * 2]!; out.uv[t * 2 + 1] = p.uv[i * 2 + 1]!; for (let e = 0; e < 4; e++) { out.tint[t * 4 + e] = p.tint[i * 4 + e]!; out.wear[t * 4 + e] = p.wear[i * 4 + e]!; } out.wear[t * 4 + 2] = 0;
        if (mark === PAINT_A || mark === PAINT_B) { const w = paints[mark]!; for (let e = 0; e < 3; e++) out.tint[t * 4 + e] = Math.round(out.tint[t * 4 + e]! * w[e]!); }
        else if (mark === ART) { if (slot === 'room') out.tint[t * 4 + 3] = room; else { if (!art) throw new Error(q.id + ' shows no picture'); out.uv[t * 2] = art[0] + (art[2] - art[0]) * p.uv[i * 2]!; out.uv[t * 2 + 1] = art[1] + (art[3] - art[1]) * p.uv[i * 2 + 1]!; } }
      }
      for (let i = 0; i < p.index.length; i++) out.index[i0++] = c + p.index[i]!; c += k;
    }
    return out;
  });
}
/** Concrete that fills the slope below an upright thing, in the frame of that thing. */
function skirt({ q, seat }: Placed): Piece {
  const [a, b, c, d] = boxOf(q), k = q.stretch ?? 1, onWall = modelOf(q).on === 'wall', x0 = a / k - BASE.rim, x1 = b / k + BASE.rim, z0 = onWall ? c : c - BASE.rim, z1 = (onWall ? Math.min(d, 0.34) : d) + BASE.rim, y0 = -seat.base, y1 = 0.003, position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  const face = (p: readonly (readonly [number, number, number])[], n: readonly [number, number, number], w: number, h: number): void => { const f = position.length / 3; p.forEach((e, i) => { position.push(...e); normal.push(...n); uv.push(i === 1 || i === 2 ? w : 0, i > 1 ? h : 0); }); index.push(f, f + 1, f + 2, f, f + 2, f + 3); };
  const h = y1 - y0, w = x1 - x0, l = z1 - z0; face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], w, h); face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], w, h); face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], l, h); face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], l, h); face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], w, l);
  const n = position.length / 3, tint = new Uint8Array(n * 4), wear = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { tint.set([172, 168, 158, 0], i * 4); wear.set([150, 60, 0, 255], i * 4); }
  return { slot: 'solid', position: new Float32Array(position), normal: new Float32Array(normal), surface: new Uint8Array(n).fill(surfaceIndex('concrete')!), uv: new Float32Array(uv), tint, wear, index: new Uint32Array(index) };
}
/** Corners as the materials of the city read them. */
export function geometryOf(j: Joined): BufferGeometry {
  const g = new BufferGeometry(), n = j.position.length / 3; g.setAttribute('position', new BufferAttribute(j.position, 3)); g.setAttribute('normal', new BufferAttribute(j.normal, 4, true)); g.setAttribute('uv', new BufferAttribute(j.uv, 2)); g.setAttribute('aTint', new BufferAttribute(j.tint, 4, true)); g.setAttribute('aWear', new BufferAttribute(j.wear, 4, true));
  g.setIndex(new BufferAttribute(n < 65536 ? Uint16Array.from(j.index) : j.index, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}
export type { Stand };
