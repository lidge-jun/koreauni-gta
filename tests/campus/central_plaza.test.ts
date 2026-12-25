import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { site } from '../../src/places/campus/generated/central_plaza.ts';
import { readCollision } from '../../src/places/campus/landmark.ts';

const file = new URL('../../public/assets/campus/central_plaza/collision.bin', import.meta.url);
const dims = JSON.parse(readFileSync(new URL('../../assets-src/campus/dims/central_plaza.json', import.meta.url), 'utf8')).values as Record<string, { v: unknown }>;
const skip = existsSync(file) ? false : 'collision.bin has not been built';

/** Heights of all faces that look up at a plan point, in the frame of the plaza. */
function tops(c: { vertices: Float32Array; indices: Uint32Array }, x: number, z: number): number[] {
  const out: number[] = [], v = c.vertices;
  for (let i = 0; i < c.indices.length; i += 3) {
    const [a, b, e] = [c.indices[i]! * 3, c.indices[i + 1]! * 3, c.indices[i + 2]! * 3] as [number, number, number];
    const ax = v[a]!, az = v[a + 2]!, ux = v[b]! - ax, uz = v[b + 2]! - az, wx = v[e]! - ax, wz = v[e + 2]! - az, area = uz * wx - ux * wz;
    if (area < 1e-7) continue;
    const s = ((z - az) * wx - (x - ax) * wz) / area, t = (uz * (x - ax) - ux * (z - az)) / area;
    if (s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6) out.push(v[a + 1]! + s * (v[b + 1]! - v[a + 1]!) + t * (v[e + 1]! - v[a + 1]!));
  }
  return out;
}
const inside = (x: number, z: number, r: readonly (readonly number[])[]): boolean => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i]![1]! > z) !== (r[j]![1]! > z) && x < ((r[j]![0]! - r[i]![0]!) * (z - r[i]![1]!)) / (r[j]![1]! - r[i]![1]!) + r[i]![0]!) c = !c;
  return c;
};

test('nothing falls through the plaza: solid ground lies under every point of it', { skip }, () => {
  const b = readFileSync(file), c = readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  const outline = (dims['ground.outline']!.v as number[][]).map(([x, d]) => [x!, -d!]), missing: string[] = [];
  // 0.37 off the grid of the model, so that no point lies exactly on an edge
  for (let x = -79.63; x < 80; x += 1.3) for (let z = -84.63; z < 46; z += 1.3) if (inside(x, z, outline) && tops(c, x, z).length === 0) missing.push(x.toFixed(1) + ' ' + z.toFixed(1));
  for (const r of [0.2, 1, 2, 3.05, 4, 6, 7.3]) if (tops(c, r * 0.8, r * 0.6).length === 0) missing.push('fountain ' + r);
  assert.deepEqual(missing, []);
});

test('floors of the plaza lie on its collision mesh', { skip }, () => {
  const b = readFileSync(file), c = readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), wrong: string[] = [];
  for (const f of site.floors) {
    const [p, q, r] = f.ring as [number[], number[], number[]], x = (p[0]! + q[0]! + r[0]!) / 3, z = (p[1]! + q[1]! + r[1]!) / 3;
    if (!inside(x, z, f.ring)) continue;
    if (!tops(c, x, z).some((y) => Math.abs(y - f.y) < 0.12)) wrong.push(f.id + ' ' + f.y);
  }
  assert.deepEqual(wrong, []);
});
