/** The stone of the near model is closed for everybody who looks up at it, and the roof keeps the sun out of the walls. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { bytes } from './support.ts';

await MeshoptDecoder.ready;

type V = [number, number, number];
interface Doc { meshes: { primitives: { indices: number; material: number; attributes: { POSITION: number } }[] }[]; materials: { name: string }[]; accessors: { count: number; bufferView: number; byteOffset?: number }[]; bufferViews: { byteOffset?: number; byteLength: number; extensions?: { EXT_meshopt_compression?: Packed } }[] }
interface Packed { byteOffset?: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string }
/** Corners of all triangles of a file, nine numbers each. */
function corners(part: string, only: (name: string) => boolean): Float64Array {
  const b = bytes(part + '.glb'), n = b.readUInt32LE(12), d = JSON.parse(b.subarray(20, 20 + n).toString()) as Doc, start = 28 + n, list: number[] = [];
  /** The plain numbers behind an accessor, whether the file is packed or not. */
  const plain = (i: number): Buffer => {
    const a = d.accessors[i]!, v = d.bufferViews[a.bufferView]!, e = v.extensions?.EXT_meshopt_compression; if (!e) return b.subarray(start + (v.byteOffset ?? 0) + (a.byteOffset ?? 0));
    const out = new Uint8Array(e.count * e.byteStride), from = start + (e.byteOffset ?? 0); MeshoptDecoder.decodeGltfBuffer(out, e.count, e.byteStride, new Uint8Array(b.subarray(from, from + e.byteLength)), e.mode, e.filter ?? 'NONE'); return Buffer.from(out.buffer).subarray(a.byteOffset ?? 0);
  };
  for (const m of d.meshes) for (const p of m.primitives) if (only(d.materials[p.material]!.name)) { const v = plain(p.attributes.POSITION), f = plain(p.indices); for (let i = 0; i < d.accessors[p.indices]!.count; i++) { const k = f.readUInt16LE(i * 2); for (let c = 0; c < 3; c++) list.push(v.readFloatLE(k * 12 + c * 4)); } }
  return Float64Array.from(list);
}
/** The first surface on the way: how far, whether its front looks at the viewer, and how far the first front is, which is what the renderer draws. */
function first(t: Float64Array, o: V, d: V): { far: number; front: boolean; drawn: number } | null {
  let far = Infinity, drawn = Infinity, front = false;
  for (let i = 0; i < t.length; i += 9) {
    const ax = t[i]!, ay = t[i + 1]!, az = t[i + 2]!, ux = t[i + 3]! - ax, uy = t[i + 4]! - ay, uz = t[i + 5]! - az, wx = t[i + 6]! - ax, wy = t[i + 7]! - ay, wz = t[i + 8]! - az, px = d[1] * wz - d[2] * wy, py = d[2] * wx - d[0] * wz, pz = d[0] * wy - d[1] * wx, det = ux * px + uy * py + uz * pz; if (Math.abs(det) < 1e-9) continue;
    const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az, u = (sx * px + sy * py + sz * pz) / det; if (u < 0 || u > 1) continue; const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (v < 0 || u + v > 1) continue;
    const k = (wx * qx + wy * qy + wz * qz) / det; if (k <= 1e-4) continue; if (k < far) { far = k; front = det > 0; } if (det > 0 && k < drawn) drawn = k;
  }
  return far < Infinity ? { far, front, drawn } : null;
}
const stone = (n: string): boolean => ['ashlar', 'dressed', 'roof', 'panel', 'glass', 'glass@doors'].includes(n), W = 28.05, BACK = -33.7;

test('nobody looks through the heads of the walls from below', () => {
  for (const part of ['lod0', 'lod1']) {
    const t = corners(part, stone), open: string[] = [];
    // Viewers on all four sides, 7 to 9 m in front of the wall, look at the crown from its foot to its top.
    for (const [side, length, at] of [['front', W, (u: number, out: number): [number, number] => [u, out]], ['rear', W, (u: number, out: number): [number, number] => [u, BACK - out]], ['right', -BACK / 2, (u: number, out: number): [number, number] => [W + out, BACK / 2 + u]], ['left', -BACK / 2, (u: number, out: number): [number, number] => [-W - out, BACK / 2 + u]]] as const)
      for (let u = -length + 0.31; u < length; u += 0.83) for (let y = 12.4; y < 17.4; y += 0.047) { const [ex, ez] = at(u * 0.96 + 0.4, 8), [lx, lz] = at(u, 0.42), e: V = [ex, 2.2, ez], d: V = [lx - ex, y - 2.2, lz - ez], hit = first(t, e, d); if (hit && (hit.drawn - hit.far) * Math.hypot(...d) > 0.5) open.push(side + ' ' + u.toFixed(2) + ' ' + y.toFixed(2)); }
    assert.equal(open.length, 0, part + ' shows its inside ' + open.length + ' times: ' + open.slice(0, 8).join(', '));
  }
});
test('a surface under the roof throws the shadow of the house, above everything inside', () => {
  // The sun draws only surfaces that look away from it into its shadows: without this one the light creeps in at the foot of the walls.
  const rooms = corners('interior', () => true); let top = -Infinity; for (let i = 1; i < rooms.length; i += 3) top = Math.max(top, rooms[i]!);
  for (const part of ['lod0', 'lod1']) { const t = corners(part, stone); for (const [x, z] of [[-27, -32], [0.3, -13], [27, -1], [-14, -20], [20, -30]]) { const hit = first(t, [x!, top + 0.02, z!], [0, 1, 0]); assert.ok(hit && hit.front && top + 0.02 + hit.far < 13.7, part + ' ' + x + ' ' + z + ' ' + JSON.stringify(hit)); } }
});
