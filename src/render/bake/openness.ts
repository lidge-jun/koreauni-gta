/**
 * Works out how much sky every place in the city sees and stores it for src/render/volumes.ts.
 * node src/render/bake/openness.ts   writes public/assets/env/openness.bin
 * File: 8 words (magic 'SKY1', nx, nz, levels, f32 x0, z0, step, 0), then levels * nz * nx * 4 bytes:
 * sky share * 510, then the three first-order terms * 127 / 0.75 + 128.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createWorld } from '../../world/world.ts';
import type { WorldFile } from '../../world/data.ts';

export const LEVELS = [0.4, 3, 7, 13, 22, 36] as const;
const TURNS = 24, FINE = 2;
export interface Field { nx: number; nz: number; step: number; x0: number; z0: number; /** absolute metres */ top: Float32Array }
/** Terms of the visible sky at one point: [share of the sphere, x, y, z]. */
export function sky(f: Field, x: number, y: number, z: number, turns = TURNS, reach = 180): [number, number, number, number] {
  let s = 0, sx = 0, sy = 0, sz = 0;
  for (let k = 0; k < turns; k++) {
    const a = (k + 0.5) / turns * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a); let tan = 0;
    for (let d = f.step * 0.75; d < reach; d += Math.max(f.step * 0.75, d * 0.07)) {
      const ix = Math.round((x + dx * d - f.x0) / f.step), iz = Math.round((z + dz * d - f.z0) / f.step); if (ix < 0 || iz < 0 || ix >= f.nx || iz >= f.nz) break; tan = Math.max(tan, (f.top[iz * f.nx + ix] - y) / d);
    }
    const h = Math.atan(tan), sin = Math.sin(h), side = Math.PI / 4 - h / 2 - Math.sin(2 * h) / 4; s += (1 - sin) / 2; sy += (1 - sin * sin) * 0.75; sx += dx * side * 1.5; sz += dz * side * 1.5;
  }
  return [s / turns, sx / turns, sy / turns, sz / turns];
}
/** Marks building tops on a fine grid. Points inside an outline take the highest roof there. */
export function field(world: ReturnType<typeof createWorld>): Field {
  const t = world.terrain, nx = Math.floor((t.nx - 1) * t.step / FINE) + 1, nz = Math.floor((t.nz - 1) * t.step / FINE) + 1, top = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) top[j * nx + i] = world.terrainHeight(t.x0 + i * FINE, t.z0 + j * FINE);
  for (const b of world.buildings) {
    if (b.kind === 'roof') continue; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of b.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let j = Math.max(0, Math.ceil((z0 - t.z0) / FINE)); j <= Math.min(nz - 1, (z1 - t.z0) / FINE); j++) for (let i = Math.max(0, Math.ceil((x0 - t.x0) / FINE)); i <= Math.min(nx - 1, (x1 - t.x0) / FINE); i++) {
      const x = t.x0 + i * FINE, z = t.z0 + j * FINE; let inside = false; for (let k = 0, m = b.ring.length - 1; k < b.ring.length; m = k++) { const [ax, az] = b.ring[k], [bx, bz] = b.ring[m]; if (az > z !== bz > z && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside; }
      if (inside) top[j * nx + i] = Math.max(top[j * nx + i], b.roofY);
    }
  }
  return { nx, nz, step: FINE, x0: t.x0, z0: t.z0, top };
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = new URL('../../../', import.meta.url), nav = readFileSync(new URL('public/data/nav.bin', root)), world = createWorld(JSON.parse(readFileSync(new URL('public/data/world.json', root), 'utf8')) as WorldFile, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer);
  const t = world.terrain, f = field(world), t0 = performance.now(), head = new ArrayBuffer(32), out = new Uint8Array(32 + t.nx * t.nz * LEVELS.length * 4), v = new DataView(head);
  v.setUint32(0, 0x31594b53, true); [t.nx, t.nz, LEVELS.length].forEach((n, i) => { v.setUint32(4 + i * 4, n, true); }); [t.x0, t.z0, t.step, 0].forEach((n, i) => { v.setFloat32(16 + i * 4, n, true); }); out.set(new Uint8Array(head));
  const byte = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));
  LEVELS.forEach((h, l) => { for (let j = 0; j < t.nz; j++) for (let i = 0; i < t.nx; i++) {
    let x = t.x0 + i * t.step, z = t.z0 + j * t.step; const ground = t.h[j * t.nx + i], roof = (px: number, pz: number): number => f.top[Math.min(f.nz - 1, Math.max(0, Math.round((pz - f.z0) / FINE))) * f.nx + Math.min(f.nx - 1, Math.max(0, Math.round((px - f.x0) / FINE)))];
    // A point inside a building takes the nearest free place, so walls do not darken towards their middle.
    if (roof(x, z) > ground + h) { let best = Infinity, bx = x, bz = z; for (let dz = -12; dz <= 12; dz += 2) for (let dx = -12; dx <= 12; dx += 2) { const d = dx * dx + dz * dz; if (d < best && roof(x + dx, z + dz) <= ground + h) { best = d; bx = x + dx; bz = z + dz; } } x = bx; z = bz; }
    const [s, sx, sy, sz] = sky(f, x, ground + h, z), o = 32 + ((l * t.nz + j) * t.nx + i) * 4; out[o] = byte(s * 510); out[o + 1] = byte(sx / 0.75 * 127 + 128); out[o + 2] = byte(sy / 0.75 * 127 + 128); out[o + 3] = byte(sz / 0.75 * 127 + 128);
  } });
  mkdirSync(new URL('public/assets/env/', root), { recursive: true }); writeFileSync(new URL('public/assets/env/openness.bin', root), out); console.log('openness', t.nx, t.nz, LEVELS.length, out.length, 'bytes', Math.round(performance.now() - t0), 'ms');
}
