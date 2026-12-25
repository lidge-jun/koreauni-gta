// node tests/places/anam_front_district/inspect.ts <file> [clock]: a list for shots.mjs --list with one picture of every kind, from a side where no house is in the way.
import { writeFileSync } from 'node:fs';
import { KINDS, STANDS, toGame } from '../../../src/places/anam_front_district/sites.ts';
import type { ThingName } from '../../../src/places/anam_front_district/sites.ts';
import { loadIndex } from '../../city/helpers.ts';
const ix = loadIndex(), out: object[] = [], clock = Number(process.argv[3] ?? 800);
for (const m of Object.keys(KINDS) as ThingName[]) {
  const k = KINDS[m], up = k.mount === 'ground' ? 0 : 1, wide = Math.max(k.max[0] - k.min[0], (k.max[1] - k.min[1]) * 1.2), far = Math.max(1.7, wide * 0.95) + (up ? 1.4 : 0); let best: { q: (typeof STANDS)[number]; p: [number, number] } | null = null;
  for (const q of STANDS) { if (q.model !== m || best) continue; for (const a of [0.55, -0.55, 0.2, 1, -1]) { const p = toGame(q, Math.sin(a) * far, k.max[2] + Math.cos(a) * far); if (!best && [0.35, 0.6, 0.8, 1, 1.15].every((t) => ix.buildingAt(q.x + (p[0] - q.x) * t, q.z + (p[1] - q.z) * t) === null)) best = { q, p }; } }
  if (!best) continue; const { q, p } = best, dy = up ? q.lift : 0, [cx, cz] = toGame(q, (k.min[0] + k.max[0]) / 2, (k.min[2] + k.max[2]) / 2); out.push({ name: 'x_' + m, me: [+(p[0] + (p[0] - q.x) * 0.9).toFixed(2), +(p[1] + (p[1] - q.z) * 0.9).toFixed(2)], eye: [+p[0].toFixed(2), 1.6, +p[1].toFixed(2)], look: [+cx.toFixed(2), +(dy + (k.min[1] + k.max[1]) / 2).toFixed(2), +cz.toFixed(2)], fov: 52, clock, steps: 240 });
}
writeFileSync(process.argv[2]!, JSON.stringify(out));
