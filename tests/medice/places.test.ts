import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { apron, footing, highestGround, makeFrame, toLocal, toWorld } from '../../src/places/medice/ground.ts';
import type { P2 } from '../../src/places/medice/ground.ts';
import { IceSheet } from '../../src/places/medice/ice.ts';
import { placeSite } from '../../src/places/medice/layout.ts';
import type { SiteMeta } from '../../src/places/medice/layout.ts';
import { world } from '../world/load.ts';

const DIR = new URL('../../public/assets/medice/', import.meta.url), metas = readdirSync(DIR).filter((f) => f.endsWith('.site.json')).map((f) => JSON.parse(readFileSync(new URL(f, DIR), 'utf8')) as SiteMeta);
const rink = metas.find((m) => m.id === 'medice-rink')!, hospital = metas.find((m) => m.id === 'medice-hospital')!;
const inside = (x: number, z: number, r: readonly P2[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > z !== r[j][1] > z && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };

test('the shipped places refer to files that exist', () => {
  assert.ok(metas.length > 0); for (const m of metas) for (const f of [m.files.near, m.files.mid, m.files.far, m.files.interior]) if (f) assert.ok(existsSync(new URL('../' + f + '.glb', DIR)), f);
});
test('building outlines of the map all exist', () => { for (const m of metas) for (const id of m.buildings) assert.ok(world.building(id as never), m.id + ' names ' + id); });

test('heights follow the terrain: raising the ground by 13 m raises everything by 13 m', () => {
  const raised = { terrainHeight: (x: number, z: number) => world.terrainHeight(x, z) + 13 };
  for (const m of metas) {
    const a = placeSite(world, m), b = placeSite(raised, m), near = (p: number, q: number, what: string): void => { assert.ok(Math.abs(q - p - 13) < 1e-6, m.id + ' ' + what); };
    near(a.frame.y, b.frame.y, 'frame'); assert.equal(a.floors.length, b.floors.length);
    a.floors.forEach((f, i) => { near(f.y, b.floors[i].y, 'floor ' + f.id); if (f.ceilingY < 900) near(f.ceilingY, b.floors[i].ceilingY, 'ceiling ' + f.id); }); a.anchors.forEach((p, i) => { near(p.position.y, b.anchors[i].position.y, 'anchor ' + p.id); });
  }
});
test('description files hold no height above sea level', () => { for (const m of metas) for (const f of m.floors) assert.ok(f.y > -10 && f.y < 45, m.id + ' ' + f.id + ' ' + f.y); });
test('no ground comes up through the floors of the rink and the emergency lobby', () => {
  for (const m of [rink, hospital]) { const { frame, floors } = placeSite(world, m), f = floors.filter((q) => q.surface !== 'asphalt' && q.surface !== 'stairs' && !q.id.startsWith('apron')); assert.ok(f.length > 0); for (const q of f) for (const [x, z] of q.ring) assert.ok(world.terrainHeight(x, z) <= q.y + 1e-6, m.id + ' ' + q.id + ' at ' + toLocal(frame, x, z).map((v) => v.toFixed(1))); }
});

test('the world finds ice, lobby and landing at their own heights only', () => {
  const { frame, floors } = placeSite(world, rink), off = floors.map((f) => world.registerFloor(rink.id, f)), ice = rink.ice!, at = (x: number, y: number, z: number) => { const [a, b] = toWorld(frame, x, z); return world.ground(a, b, frame.y + y); };
  try {
    const hit = at(ice.cx, ice.y + 1, ice.cz); assert.equal(hit?.surface, 'ice'); assert.equal(hit?.placeId, 'medice-rink'); assert.ok(Math.abs(hit!.y - frame.y - ice.y) < 1e-6);
    assert.equal(at(ice.cx - ice.hx - 1, ice.y + 1, 2.5)?.surface, 'indoor'); assert.notEqual(at(ice.cx, 0.2, ice.cz)?.surface, 'ice');
  } finally { off.forEach((f) => { f(); }); }
});
test('the ice is 61 by 30 metres', () => { const r = rink.floors.find((f) => f.surface === 'ice')!.ring, xs = r.map((p) => p[0]), zs = r.map((p) => p[1]); assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 61) < 0.01); assert.ok(Math.abs(Math.max(...zs) - Math.min(...zs) - 30) < 0.01); });

test('the respawn point stands inside a floor and at least 2 m from any lane', () => {
  const { anchors, floors } = placeSite(world, hospital), a = anchors.find((q) => q.kind === 'respawn')!; assert.ok(floors.some((f) => inside(a.position.x, a.position.z, f.ring) && Math.abs(f.y - a.position.y) < 0.2));
  const road = world.nearestRoad(a.position.x, a.position.z, { drivable: true })!; assert.ok(road.distance - road.width / 2 >= 2, 'road at ' + road.distance);
});
test('two ambulances fit beside each other with 5 m of free ground behind them', () => { const { anchors } = placeSite(world, hospital), [a, b] = anchors.filter((q) => q.id.startsWith('bay')); assert.ok(Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) > 5); });

test('local and world coordinates are inverse', () => { const f = makeFrame([-700, 100], 0.9, 5), [x, z] = toWorld(f, 12, -7), [a, b] = toLocal(f, x, z); assert.ok(Math.hypot(a - 12, b + 7) < 1e-9); });
test('footings reach below the ground on every side of a slope', () => {
  const slope = { terrainHeight: (x: number, z: number) => x * 0.2 + z * 0.1 }, ring: P2[] = [[-10, -5], [10, -5], [10, 5], [-10, 5]], y = highestGround(slope, [0, 0], 0, ring), f = makeFrame([0, 0], 0, y), s = footing(slope, f, ring);
  for (let i = 0; i < s.pos.length; i += 3) assert.ok(s.pos[i + 1] <= 0.021); let low = 0; for (let i = 0; i < s.pos.length; i += 3) if (s.pos[i + 1] < -0.1) { low++; assert.ok(s.pos[i + 1] + y < slope.terrainHeight(s.pos[i], s.pos[i + 2])); } assert.ok(low > 20);
  assert.ok(footing({ terrainHeight: () => 9 }, makeFrame([0, 0], 0, 5), ring).empty, 'no wall where the ground is above the building zero');
});
test('aprons stay under ten percent when there is room and never sink below the ground', () => {
  const world2 = { terrainHeight: (_x: number, z: number) => -Math.min(1, Math.max(0, z / 4)) * 0.8 }, a = apron(world2, makeFrame([0, 0], 0, 0), { a: [-3, 0], b: [3, 0], y: 0, max: 14, surface: 'asphalt' }, [[-5, -10], [5, -10], [5, 0], [-5, 0]], 'a');
  assert.ok(a.slope <= 0.1001, String(a.slope)); assert.ok(a.floors.length > 0); for (let i = 0; i < a.strip.pos.length; i += 3) assert.ok(a.strip.pos[i + 2] >= -1e-6);
});

test('resurfacing and scratching change the share of fresh ice', () => {
  const s = new IceSheet({ cx: 4, cz: -1.6, hx: 30.5, hz: 15, r: 8.5, y: 4.6 }); assert.ok(s.fresh() < 0.01); assert.equal(s.contains(4, -1.6), true); assert.equal(s.contains(34.4, 13.2), false);
  for (let x = -26; x <= 34; x += 0.5) for (let z = -15; z <= 12; z += 3) s.resurface(x, z, Math.PI / 2, 4, 1);
  assert.ok(s.fresh() > 0.97, String(s.fresh())); assert.ok(s.wearAt(4, 0) < 0.1); for (let i = 0; i < 8; i++) s.scratch(4, 0, 0, 2, 2, 0.3); assert.ok(s.wearAt(4, 0) > 0.9); const before = s.fresh(); s.reset(); assert.ok(s.fresh() < before);
});
