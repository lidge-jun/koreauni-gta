/** The ground under streets, pavements and footpaths after tools/terrain/apply.py. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NAV_EDGE_WORDS as EW, NAV_NODE_WORDS as NW, NAV_NONE, NavEdgeFlag } from '../../src/contracts/nav.ts';
import { insideRing } from '../../src/world/geometry.ts';
import { file, world } from './load.ts';

const plan = JSON.parse(readFileSync(new URL('../../tools/terrain/slopes.json', import.meta.url), 'utf8')) as { nx: number; nz: number; runs: [number, number[], number[]][]; steps: { road: string; id: string; steps: [number, number][] }[] };
type Road = (typeof file.roads)[number];
const STEP = 0.5, ARM = 8;
/** Height every half metre along a road. */
const heights = (r: Road): { y: number; tilt: number }[] => {
  const out: { y: number; tilt: number }[] = [];
  for (let i = 0; i + 1 < r.pts.length; i++) {
    const [p, q] = [r.pts[i], r.pts[i + 1]], L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(L / STEP)), w = Math.max(0.6, r.width * 0.45), sx = -(q[1] - p[1]) / (L || 1) * w, sz = (q[0] - p[0]) / (L || 1) * w;
    for (let k = 0; k < n; k++) { const x = p[0] + ((q[0] - p[0]) * k) / n, z = p[1] + ((q[1] - p[1]) * k) / n; if (world.holes.some((h) => insideRing(x, z, h.ring))) return []; out.push({ y: world.terrainHeight(x, z), tilt: Math.abs(world.terrainHeight(x + sx, z + sz) - world.terrainHeight(x - sx, z - sz)) / (2 * w) }); }
  }
  return out;
};
/** Shares of a kind of way where the grade breaks by more than 6 % within 4 m, and where it leans sideways by more than 10 %. */
function shares(kinds: readonly string[]): { broken: number; leaning: number; metres: number } {
  let broken = 0, leaning = 0, all = 0;
  for (const r of file.roads) {
    if (!kinds.includes(r.kind) || r.tunnel || r.bridge || r.layer >= 2) continue; const h = heights(r);
    for (let k = ARM; k + ARM < h.length; k++) { all++; if (Math.abs(h[k - ARM].y - 2 * h[k].y + h[k + ARM].y) / (ARM * STEP) > 0.06) broken++; if (h[k].tilt > 0.1) leaning++; }
  }
  return { broken: broken / all, leaning: leaning / all, metres: all * STEP };
}

test('the map holds the plan of the slopes, in world.json and in nav.bin', () => {
  const t = file as unknown as { terrain: { nx: number; nz: number; h: number[] } }; assert.equal(plan.nx, t.terrain.nx); assert.equal(plan.nz, t.terrain.nz); let samples = 0;
  const off: number[] = []; for (const [first, , after] of plan.runs) after.forEach((mm, i) => { samples++; if (Math.abs(t.terrain.h[first + i] - mm / 1000) > 0.0006 || Math.abs(world.terrain.h[first + i] - mm / 1000) > 0.0006) off.push(first + i); });
  assert.ok(samples > 50000); assert.ok(off.length < samples * 0.01, off.length + ' samples have another height: run tools/terrain/apply.py, or make a new plan as it says there');
});

test('pavements and footpaths neither break nor lean, streets even less', (t) => {
  // Before the plan: pavements 9.5 % broken and 20.0 % leaning, footpaths 17.2 % and 50.2 %.
  const walk = shares(['sidewalk']), foot = shares(['footway', 'path', 'pedestrian']), drive = shares(['primary', 'secondary', 'tertiary', 'residential', 'living_street', 'service', 'unclassified']);
  t.diagnostic(JSON.stringify({ walk, foot, drive }));
  assert.ok(walk.broken < 0.02 && walk.leaning < 0.08, 'pavements ' + JSON.stringify(walk)); assert.ok(foot.broken < 0.1 && foot.leaning < 0.2, 'footpaths ' + JSON.stringify(foot)); assert.ok(drive.broken < 0.004, 'streets ' + JSON.stringify(drive));
});

test('footpaths that became steps are stairs on the map and in the graph', () => {
  const byId = new Map(file.roads.map((r) => [r.id, r])), nav = world.nav; assert.ok(plan.steps.length > 0);
  for (const q of plan.steps) {
    const r = [byId.get(q.id), byId.get(q.road)].find((s) => s?.kind === 'steps' && Math.hypot(s.pts[0][0] - q.steps[0][0], s.pts[0][1] - q.steps[0][1]) < 0.1); assert.ok(r, q.id + ' is no flight of steps');
    const a = q.steps[0], b = q.steps[q.steps.length - 1], rise = Math.abs(world.terrainHeight(...a) - world.terrainHeight(...b)); assert.ok(rise > 0.3, q.id + ' climbs only ' + rise.toFixed(2) + ' m');
  }
  let stairs = 0; for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * EW + 5] & NavEdgeFlag.Stairs) { stairs++; const k = nav.edgesU[e * EW + 7], n = nav.edgesU[e * EW] * NW; assert.ok(Number.isFinite(nav.nodesF[n + 1])); assert.ok(k === NAV_NONE || k < file.roads.length); }
  const lines = new Set(plan.steps.map((q) => file.roads.findIndex((r) => r.id === q.id))), used = new Set(Array.from({ length: nav.edgeCount }, (_, e) => nav.edgesU[e * EW + 7])); assert.ok([...lines].filter((k) => used.has(k)).length >= lines.size * 0.7, 'the graph does not know the steps'); assert.ok(stairs > 100);
});
