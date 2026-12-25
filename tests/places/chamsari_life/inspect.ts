// node tests/places/chamsari_life/inspect.ts <file>: a list for shots.mjs --list with one picture of every thing, from a side where no house is in the way.
import { writeFileSync } from 'node:fs';
import { sizeOf, STANDS, toGame } from '../../../src/places/chamsari_life/sites.ts';
import { loadIndex } from '../../city/helpers.ts';
const ix = loadIndex(), out: object[] = [];
for (const q of STANDS) {
  const [hx, hz, tall] = sizeOf(q.model), far = Math.max(2.6, tall * 1.5, hx * 2.6); let eye: [number, number] | null = null;
  for (const a of [0.6, -0.6, 0.2, -0.2, 1.1, -1.1, 1.6, -1.6, 2.4, -2.4, 3.1]) for (const k of [1, 0.8]) { const p = toGame(q, Math.sin(a) * (hx + far * k), Math.cos(a) * (hz + far * k)); if (!eye && [0.25, 0.5, 0.75, 1, 1.12].every((t) => ix.buildingAt(q.x + (p[0] - q.x) * t, q.z + (p[1] - q.z) * t) === null)) eye = p; }
  const [x, z] = eye ?? toGame(q, 0, hz + 2); out.push({ name: q.id, /* behind the camera, out of the picture */ me: [+(x + (x - q.x) * 0.7).toFixed(2), +(z + (z - q.z) * 0.7).toFixed(2)], eye: [+x.toFixed(2), 1.6, +z.toFixed(2)], look: [q.x, +(tall * 0.42).toFixed(2), q.z], fov: 55 });
}
writeFileSync(process.argv[2]!, JSON.stringify(out));
