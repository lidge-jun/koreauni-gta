/** Walks and drives through every gate with the game's own physics, on the real map with the changes this lane hands over. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import type { BuildingInfo } from '../../../src/contracts/world.ts';
import { distanceTo, readCollision, toGame } from '../../../src/places/campus/landmark.ts';
import { floorsOf, placeId } from '../../../src/places/campus_gates/site.ts';
import type { GateSite } from '../../../src/places/campus_gates/site.ts';
import { SITES } from '../../../src/places/campus_gates/sites.ts';
import { stripMesh } from '../../../src/places/campus_gates/strips.ts';
import type { WorldFile } from '../../../src/world/data.ts';
import { createWorld } from '../../../src/world/world.ts';
import type { World } from '../../../src/world/world.ts';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';
import { data, hallPatch } from './wiring.mjs';

const root = new URL('../../../', import.meta.url), bytes = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, map = data(), ours = new Set(SITES.flatMap((s) => s.buildings));
const file = JSON.parse(map['world.json'].toString()) as WorldFile, nav = map['nav.bin'], real = createWorld(file, bytes(nav)), before0 = JSON.parse(readFileSync(new URL('public/data/world.json', root), 'utf8')) as WorldFile;
const world: World = { ...real, buildings: real.buildings.map((b): BuildingInfo => (ours.has(b.id) ? { ...b, owner: 'place' } : b)) };
const site = (id: string): GateSite => SITES.find((s) => s.id === id)!, at = (s: GateSite, x: number, z: number): [number, number] => toGame(s as never, x, z);
let r: Rig, me: ReturnType<Rig['physics']['createCharacter']>;
before(async () => { r = await rig(world); for (const s of SITES) { const c = readCollision(bytes(readFileSync(new URL('public/assets/landmarks/campus_gates/' + s.id + '/collision.bin', root)))), [x, y, z] = s.origin as [number, number, number]; r.physics.addStatic('campus_gates.' + s.id, { shape: 'trimesh', ...c }, { x, y, z }, s.yaw, 'stone'); for (const f of floorsOf(s)) world.registerFloor(placeId(s), f); } me = r.physics.createCharacter(r.entities.playerId, { x: 0, y: 60, z: 0 }, 0); });
after(() => { assert.equal(r.physics.stats.rescued, 0, 'nobody fell out of the world'); r.dispose(); });
const here = (): { x: number; y: number; z: number } => r.entities.get(r.entities.playerId)!.position;
/** Walks along game positions. Returns how far from the last one it ended and the greatest jump in height between two ticks. */
function walk(points: readonly (readonly [number, number])[], y: number | null = null): { left: number; jump: number; end: { x: number; y: number; z: number }; reached: number } {
  const [sx, sz] = points[0]!; me.teleport({ x: sx, y: (y ?? world.ground(sx, sz)!.y) + 0.05, z: sz }, 0); me.setInput(STILL); r.step(20); let last = here().y, jump = 0, reached = 0;
  for (const [x, z] of points.slice(1)) { let ok = false; for (let i = 0; i < 1500; i++) { const p = here(), dx = x - p.x, dz = z - p.z, l = Math.hypot(dx, dz); if (l < 0.12) { ok = true; break; } const v = Math.min(1, l / 0.6) / l; me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step(); const n = here().y; jump = Math.max(jump, Math.abs(n - last)); last = n; } if (!ok) break; reached++; }
  me.setInput(STILL); r.step(20); const p = here(), q = points[points.length - 1]!; return { left: Math.hypot(p.x - q[0], p.z - q[1]), jump, end: p, reached };
}
const passes = (s: GateSite, line: readonly (readonly [number, number])[], what: string, y: number | null = null): { x: number; y: number; z: number } => { const w = walk(line.map(([x, z]) => at(s, x, z)), y === null ? null : y + s.origin[1]!); assert.ok(w.left < 0.3, what + ' got ' + w.reached + ' of ' + (line.length - 1) + ' points far, ' + w.left.toFixed(2) + ' m left'); assert.ok(w.jump < 0.3, what + ' has a step of ' + w.jump.toFixed(2)); return w.end; };
const clear = (s: GateSite, a: readonly [number, number, number], b: readonly [number, number, number]): number | null => { const [ax, az] = at(s, a[0], a[2]), [bx, bz] = at(s, b[0], b[2]), l = Math.hypot(bx - ax, b[1] - a[1], bz - az); return r.physics.raycast({ x: ax, y: a[1] + s.origin[1]!, z: az }, { x: (bx - ax) / l, y: (b[1] - a[1]) / l, z: (bz - az) / l }, l)?.distance ?? null; };

test('back gate of Jeonggyeong hall: up the four steps, between the steel tubes, up the road, and down again', () => {
  const s = site('jeonghu'); for (const x of [-1.4, -0.4, 0.4]) { const end = passes(s, [[x - 0.6, 3.4], [x, 1.4], [x, -2.6], [-0.4, -5]], 'steps at x ' + x); assert.ok(end.y > 12.8, 'only up to ' + end.y); passes(s, [[-0.4, -5], [x, -2.6], [x, 1.6], [x - 0.4, 3.4]], 'steps downwards at x ' + x); }
});
test('back gate of Jeonggyeong hall: the ramp on the right carries feet and wheels', () => {
  const s = site('jeonghu'); passes(s, [[3.4, 4.6], [3.05, 3.4], [1.35, 0.1], [0.6, -1.9], [-0.4, -5]], 'ramp'); passes(s, [[-0.4, -5], [0.6, -1.9], [1.35, 0.1], [3.05, 3.4], [3.4, 4.6]], 'ramp downwards');
  // An office chair is too weak for a slope of one in six, skates feel every lip.
  me.setProfile('skate'); try { passes(s, [[3.4, 4.6], [3.05, 3.4], [1.35, 0.1]], 'ramp on skates'); } finally { me.setInput(STILL); me.setProfile('foot'); }
});
test('back gate of Jeonggyeong hall: the road climbs steadily, and wall, piers and fence hold', () => {
  const s = site('jeonghu'), y = (z: number): number => world.terrainHeight(...at(s, -1.5, z)); if (hallPatch()) for (let z = 1.5; z > -80; z -= 0.5) assert.ok(y(z - 1) - y(z) < 0.45 && (z > -1 || y(z - 1) - y(z) > -0.12), 'a jump of ' + (y(z - 1) - y(z)).toFixed(2) + ' at ' + z);
  assert.ok(clear(s, [4.4, 0.3, 2.6], [4.4, 0.3, -1]) !== null, 'wall'); assert.ok(clear(s, [-2.84, 1, 3], [-2.84, 1, -3]) !== null, 'pier'); assert.ok(clear(s, [-3, 2.2, -12], [-7, 2.2, -12]) !== null, 'fence');
});
test('law school gate: road and both sidewalks are open, a car fits between the piers', () => {
  const s = site('beophu'); for (const x of [0, 1.6, -1.8, -5.3, 4.2]) passes(s, [[x, 6], [x, -6], [x, -14]], 'gate at x ' + x); passes(s, [[-5.3, -18.6], [0, -18.9], [4.2, -19]], 'crossing'); passes(s, [[0, -14], [0, -26], [0, -38]], 'road beside the barrier'); passes(s, [[4.4, -21], [4.4, -30], [4.4, -38]], 'sidewalk beside the barrier');
  for (const x of [-2.1, 0, 2.1]) for (const y of [0.5, 1.4, 2.6]) assert.equal(clear(s, [x, y + 0.4, 12], [x, y + 1.0, -40]), null, 'something hangs over the road at x ' + x + ', height ' + y); assert.ok(clear(s, [-8.9, 1.5, 4], [-8.9, 1.5, -4]) !== null); assert.ok(clear(s, [5.34, 2.6, 4], [5.34, 2.6, -4]) !== null);
});
test('law library: from the lawn through the hall, between the shelves, out at the back and down the outdoor stair', () => {
  const s = site('haesong'), end = passes(s, [[1.8, 6.2], [1.8, 3], [1.6, 0.6], [1.7, -2.6], [1.7, -6], [0, -9.8]], 'way in'); assert.ok(Math.abs(end.y - s.origin[1]!) < 0.06, 'floor at ' + end.y);
  passes(s, [[0, -9.8], [-2.1, -10], [-2.1, -19.6], [0, -20.2], [0, -22.6], [-1.6, -23.1], [-6.2, -23.1], [-7, -25.4]], 'way out at the back', 0); passes(s, [[-7, -25.4], [-6.2, -23.1], [-1.6, -23.1], [0, -22.6], [0, -20.2], [0, -14.6]], 'outdoor stair upwards');
});
test('law library: up the stair to the reading room and back', () => { const s = site('haesong'), up = passes(s, [[1.7, -6], [5.9, -8], [5.95, -12.1], [0, -12.1], [-2.6, -12.1], [-2.9, -4], [3, -4.6], [6.4, -4.9]], 'stair', 0); assert.ok(Math.abs(up.y - s.origin[1]! - 4) < 0.06, 'upper floor at ' + (up.y - s.origin[1]!)); passes(s, [[6.4, -4.9], [3, -4.6], [-2.9, -4], [-2.6, -12.1], [0, -12.1], [5.95, -12.1], [5.9, -8]], 'stair downwards', 4); });
test('law library: glass, rails and walls hold, the ground stays below the floor, the box hangs clear over the road side', () => {
  const s = site('haesong'); for (const [from, to, y, what] of [[[-6, -3.6], [-12, -3.6], 0, 'glass towards the road'], [[9.6, -1.6], [9.6, 3], 0, 'glass towards the lawn'], [[2, -5], [2, -9], 4, 'rail of the opening'], [[6.4, -1.6], [6.4, 2], 4, 'big window']] as const) { const w = walk([at(s, from[0], from[1]), at(s, to[0], to[1])], y + s.origin[1]!); assert.ok(w.left > 1.5, what + ' let somebody through'); assert.ok(Math.abs(w.end.y - s.origin[1]! - y) < 0.1, what); }
  for (let x = -8.4; x <= 13.4; x += 0.7) for (let z = -21; z <= -0.6; z += 0.7) assert.ok(world.terrainHeight(...at(s, x, z)) < s.origin[1]! - 0.03, 'ground comes through at ' + x + ', ' + z); assert.equal(clear(s, [-11.4, 0.4, 3], [-11.4, 0.4, -24]), null, 'below the overhang'); assert.ok(clear(s, [-11.4, 0.4, -10], [-11.4, 6, -10]) !== null, 'underside of the box');
});
test('science gates: road and sidewalks are open, the raised arms leave room for a bus', () => {
  const s = site('science_south'); for (const x of [0, -1.6, 1.9]) passes(s, [[x, 9], [x, 0], [x, -18]], 'south gate at x ' + x); const n = site('science_north'); for (const x of [0, 1.8, 6.85, -7.2]) passes(n, [[x, 12], [x, 0], [x, -12]], 'north gate at x ' + x);
  for (const q of [s, n]) for (const x of [-1.9, 0, 1.9]) assert.equal(clear(q, [x, 2.8, 12], [x, 3.4, -18]), null, q.id + ' at x ' + x);
});
test('iron gate: one leaf stands open for the path behind it, the fence holds', () => { const s = site('bugaksan_gate'); passes(s, [[0, 4], [-0.6, 1.4], [-0.6, -3], [0.6, -7]], 'open leaf'); assert.ok(clear(s, [1.6, 1, 1.5], [1.6, 1, -1.5]) !== null, 'shut leaf'); });

/** Ways of the crowd and the cars, straight from nav.bin. */
interface Way { a: [number, number]; b: [number, number]; ya: number; yb: number; flags: number }
const ways = (b: Buffer): Way[] => { const nodes = b.readUInt32LE(8), edges = b.readUInt32LE(12), P = (k: number): [number, number] => [b.readFloatLE(96 + k * 32), b.readFloatLE(104 + k * 32)], Y = (k: number): number => b.readFloatLE(100 + k * 32); return Array.from({ length: edges }, (_, e) => { const o = 96 + nodes * 32 + e * 32, i = b.readUInt32LE(o), j = b.readUInt32LE(o + 4); return { a: P(i), b: P(j), ya: Y(i), yb: Y(j), flags: b.readUInt32LE(o + 20) }; }); };
test('no wall, pier, post or fence stands in a mapped way', () => {
  let checked = 0; for (const w of ways(nav)) { if (!(w.flags & 3) || !SITES.some((s) => Math.min(distanceTo(s as never, ...w.a), distanceTo(s as never, ...w.b)) < 1)) continue; const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), n = Math.ceil(L / 0.4), side = [-(w.b[1] - w.a[1]) / (L || 1), (w.b[0] - w.a[0]) / (L || 1)] as const;
    for (const lift of [0.55, 1.2]) for (const d of w.flags & 1 ? [-1, 0, 1] : [-0.3, 0, 0.3]) { let from: { x: number; y: number; z: number } | null = null; for (let k = 0; k <= n; k++) { const x = w.a[0] + ((w.b[0] - w.a[0]) * k) / n + side[0] * d, z = w.a[1] + ((w.b[1] - w.a[1]) * k) / n + side[1] * d, y = Math.max(world.terrainHeight(x, z), 0 + (world.ground(x, z)?.y ?? 0)) + lift; if (from) { const l = Math.hypot(x - from.x, y - from.y, z - from.z); if (l > 1e-3) { const hit = r.physics.raycast(from, { x: (x - from.x) / l, y: (y - from.y) / l, z: (z - from.z) / l }, l); const own = hit !== null && SITES.some((s) => distanceTo(s as never, x, z) < 0.5); assert.ok(!own || steps(x, z), 'something stands on the way at ' + x.toFixed(1) + ', ' + z.toFixed(1)); checked++; } } from = { x, y, z }; } } }
  assert.ok(checked > 3000, 'only ' + checked + ' pieces looked at');
});
/** The way up the steps of the back gate meets their risers, which the walks above climb; the path of the library ends at its door. */
const steps = (x: number, z: number): boolean => Math.hypot(x + 369.4, z - 157.5) < 2.4 || distanceTo(site('haesong') as never, x, z) < 0.5 && Math.hypot(x + 109.6, z + 265.4) < 5;

test('the map patch: only ten samples change, none of them beside a street with baked light', () => {
  const own = JSON.parse(readFileSync(new URL('assets-src/landmarks/campus_gates/ground/ground.json', root), 'utf8')) as { samples: [number, number, number][] }, t = before0 && (before0 as unknown as { terrain: { x0: number; z0: number; step: number; nx: number } }).terrain; assert.equal(own.samples.length, 10);
  const baked = new Set(['-4_1', '-4_2', '-4_3', '-4_4', '-4_5', '-1_0', '0_-1', '0_0', '0_1']); for (const [x, z, y] of own.samples) { assert.ok(Math.abs(world.terrainHeight(x, z) - y) < 1e-3, x + ', ' + z); for (const a of [-t.step, t.step]) for (const b of [-t.step, t.step]) assert.ok(!baked.has(Math.floor((x + a) / 128) + '_' + Math.floor((z + b) / 128))); }
});
test('law school gate: the western sidewalk climbs as evenly as the road beside it', () => {
  const s = site('beophu'); for (let z = 2; z > -14; z -= 0.5) { const h = world.terrainHeight(...at(s, 4.4, z)), next = world.terrainHeight(...at(s, 4.4, z - 0.5)); assert.ok(Math.abs(next - h) < 0.14, 'step of ' + (next - h).toFixed(2) + ' at ' + z); assert.ok(Math.abs(h - world.terrainHeight(...at(s, 1, z))) < 0.3, 'sidewalk ' + (h - world.terrainHeight(...at(s, 1, z))).toFixed(2) + ' above the road at ' + z); }
});
test('the map patch: nodes lie on the ground, the way through the gate is no stair and misses the piers, the cafe is in CJ law hall', () => {
  const s = site('jeonghu'), near = ways(nav).filter((w) => distanceTo(s as never, ...w.a) < 1); assert.ok(near.length > 6); for (const w of near) assert.ok(Math.abs(w.ya - world.terrainHeight(...w.a)) < 0.15, 'node at ' + w.a.join() + ' is ' + (w.ya - world.terrainHeight(...w.a)).toFixed(2) + ' off');
  assert.equal(world.roads.find((q) => q.id === '332080701#2')!.kind, hallPatch() ? 'footway' : 'steps', 'a slope only when the hall has its ground'); const way = world.route({ x: -374, y: 12, z: 160 }, { x: -340, y: 20, z: 120 }, 'walk')!; assert.ok(way.length > 4 && way.some((p) => Math.hypot(p.x + 368.67, p.z - 155.97) < 0.1), 'the route takes another way');
  const cafes = world.pois.filter((p) => /투썸플레이스 고려대법학관점|^A TWOSOME PLACE$/.test(p.name)); assert.equal(cafes.length, 1); assert.equal(cafes[0]!.building, '337127949');
});
test('bands on the ground lie on it and look up', () => { for (const s of SITES) for (const slot of new Set(s.strips.map((q) => q.slot))) { const m = stripMesh(world, s, slot); assert.ok(m.index.length > 0); for (let i = 0; i < m.position.length; i += 3) { const y = world.terrainHeight(m.position[i]! + s.origin[0]!, m.position[i + 2]! + s.origin[2]!); assert.ok(m.position[i + 1]! + s.origin[1]! - y > 0.02 && m.position[i + 1]! + s.origin[1]! - y < 0.07); } for (let i = 0; i < m.normal.length; i += 3) assert.ok(m.normal[i + 1]! > (hallPatch() ? 0.8 : 0.5)); } });
