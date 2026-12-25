/** Walks through the house with the game's own character on the real map, against the shipped collision file. Points are in the frame of the house: x, height, z. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { FOOTBRIDGE } from '../../../assets-src/landmarks/piville/site.mjs';
import { site } from '../../../src/places/piville/generated/piville.ts';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';
import { collision, floorsOf, game, local, merged, UP } from './support.ts';

type P3 = [number, number, number]; type P2 = [number, number];
const world = merged(); let r: Rig, me: ReturnType<Rig['physics']['createCharacter']>;
before(async () => {
  r = await rig(world); r.physics.addStatic('piville', { shape: 'trimesh', ...collision() }, { x: site.origin[0]!, y: UP, z: site.origin[2]! }, site.yaw, 'stone'); for (const f of floorsOf()) world.registerFloor(site.id, f);
  me = r.physics.createCharacter(r.entities.playerId, { x: site.origin[0]!, y: 60, z: site.origin[2]! }, 0);
});
after(() => { const n = r.physics.stats.rescued; r.dispose(); assert.equal(n, 0, 'nobody fell out of the world'); });
const at = (): P3 => { const p = r.entities.get(r.entities.playerId)!.position, [x, z] = local(p.x, p.z); return [x, p.y - UP, z]; };
/** Height of whatever carries a walker outdoors. */
const ground = (x: number, z: number): number => world.ground(...game(x, z), UP + 0.6)!.y - UP;
function walk(from: P3 | null, ...to: P2[]): P3 {
  if (from) { const [x, z] = game(from[0], from[2]); me.teleport({ x, y: UP + from[1] + 0.05, z }, 0); }
  me.setInput(STILL); r.step(12);
  for (const [x, z] of to) {
    const [gx, gz] = game(x, z);
    for (let i = 0; i < 1500; i++) { const p = r.entities.get(r.entities.playerId)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.hypot(dx, dz); if (l < 0.1) break; const v = Math.min(1, l / 0.5) / l; me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step(); }
    const q = at(); if (Math.hypot(q[0] - x, q[2] - z) > 0.4) return q;
  }
  me.setInput(STILL); r.step(15); return at();
}
const near = (p: P3, q: P3, what: string, tall = 0.14): void => { assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.35 && Math.abs(p[1] - q[1]) < tall, what + ' ended at ' + p.map((v) => v.toFixed(2)).join(', ') + ' instead of ' + q.map((v) => v.toFixed(2)).join(', ')); };
const ray = (from: P3, d: P3, max: number): number | null => { const [x, z] = game(from[0], from[2]), [a, b] = game(from[0] + d[0], from[2] + d[2]), o = { x, y: from[1] + UP, z }, h = r.physics.raycast(o, { x: a - x, y: d[1], z: b - z }, max); return h ? Math.hypot(h.point.x - o.x, h.point.y - o.y, h.point.z - o.z) : null; };
/** One storey up: along the south lane to the half landing, back along the north lane. */
const FLIGHT: P2[] = [[1.0, 4.15], [4.5, 4.15], [4.5, 3.05], [1.0, 3.05]], DOWN: P2[] = [[1.0, 3.05], [4.5, 3.05], [4.5, 4.15], [1.0, 4.15]];

test('from the sidewalk of the alley to the anchor before the house, and on into the cafe', () => {
  // The walkway of the map that passes the yard: road 803623211, on the bare terrain.
  const [sx, sz] = local(-331.53, 186.32); near(walk([sx, world.terrainHeight(-331.53, 186.32) - UP, sz], [-10.2, 7.4], [-9.4, 3.2]), [-9.4, site.anchors.find((a) => a.id === 'piville.front')!.position[1]!, 3.2], 'way from the alley', 0.2);
  near(walk(null, [-7, 1.6], [-1.6, 1.25], [1.6, 1.25], [2.2, -1.6], [10, -1.2]), [10, 0, -1.2], 'cafe'); near(walk(null, [13.6, -1.2], [13.6, -7], [1, -7]), [1, 0, -7], 'yard behind the house'); near(walk(null, [-0.85, -6.4], [-0.9, -3.4], [-1.6, 1.25], [-7, 1.6], [-9.4, 3.2]), [-9.4, ground(-9.4, 3.2), 3.2], 'round block A', 0.2);
});
test('the stair of block A leads to every floor and to the roof, and down again', () => {
  near(walk([1.6, 0, 1.25], [1.0, 1.8], [1.0, 3.6], ...FLIGHT), [1, 2.9, 3.05], 'second floor'); near(walk(null, [1.0, 1.8], [-1.9, 1.0]), [-1.9, 2.9, 1.0], 'hall'); near(walk(null, [1.0, 1.8], [1.0, 3.6], ...FLIGHT), [1, 5.65, 3.05], 'third floor');
  near(walk(null, [-0.6, 3.0], [-1.2, 2.95]), [-1.2, 5.65, 2.95], 'mezzanine'); near(walk(null, [1.0, 3.2], ...FLIGHT), [1, 8.4, 3.05], 'fourth floor'); near(walk(null, [-1.5, 3.6], [-3, 0]), [-3, 8.4, 0], 'timber roof of the third floor'); near(walk(null, [-1.5, 3.6], [1, 3.6], [1, 1.6], [6, 1.6]), [6, 8.4, 1.6], 'open studio');
  near(walk(null, [1, 1.6], [1, 3.6], ...FLIGHT), [1, 11.15, 3.05], 'red container'); near(walk(null, [1, 1.2], [8, -3]), [8, 11.15, -3], 'roof'); near(walk(null, [1, 1.2], ...DOWN, ...DOWN, ...DOWN, ...DOWN, [1, 1.6]), [1, 0, 1.6], 'down to the cafe');
});
test('second floor: out on the deck, down the ramp to block S, back over the footbridge and by the outdoor steps', () => {
  near(walk([4, 2.9, 1.2], [7.4, 1.2], [12.4, 3.9]), [12.4, 2.9, 3.9], 'deck'); near(walk(null, [16.5, 3.9], [16.6, -1.5], [20, -1.5], [23.4, -1.5]), [23.4, 2.5, -1.5], 'covered court'); near(walk(null, [23.4, 2.25], [20.9, 2.25]), [20.9, 2.51, 2.25], 'studio of block S'); near(walk(null, [23.4, 2.25], [23.4, 7], [18.4, 6.4], [11.6, 6.4], [6, 6.4]), [6, ground(6, 6.4), 6.4], 'steps to the lane');
  const mid = (FOOTBRIDGE.x0 + FOOTBRIDGE.x1) / 2, out = walk([7.4, 2.9, -3.4], [mid, -3.6], [mid, -11.4]); near(out, [mid, world.terrainHeight(...game(mid, -11.4)) - UP, -11.4], 'footbridge to the campus path', 0.2); near(walk(null, [mid, -3.6], [7.4, -3.4]), [7.4, 2.9, -3.4], 'back on the deck');
  near(walk([-2.6, 0, -3.8], [-2.6, -9.3], [-2.6, -11.6]), [-2.6, world.terrainHeight(...game(-2.6, -11.6)) - UP, -11.6], 'steps to the campus path', 0.25); near(walk(null, [-2.6, -9.3], [-2.6, -3.8]), [-2.6, ground(-2.6, -3.8), -3.8], 'down the steps');
});
test('the bridge joins both fourth floors, and block S can be climbed from the terrace to its roofs', () => {
  near(walk([8, 8.4, 1.22], [12.6, 1.22], [21, 1.22]), [21, 8.26, 1.22], 'bridge'); near(walk(null, [12.6, 1.22], [8, 1.22]), [8, 8.4, 1.22], 'back over the bridge'); near(walk([24.4, 2.5, -4.25], [30.4, -4.25]), [30.4, 5.38, -4.25], 'third floor of block S'); near(walk(null, [30.6, -2.65], [24.6, -2.65]), [24.6, 8.26, -2.65], 'fourth floor of block S');
  near(walk(null, [24.2, -0.9], [34, -0.9], [34.1, -2.65], [28.6, -2.65]), [28.6, 11.14, -2.65], 'roof of block S'); near(walk(null, [34.1, -2.65], [34, -0.9], [24.2, -0.9], [21, -0.9], [21, 1.22], [12.6, 1.22]), [12.6, 8.4, 1.22], 'down and over to block A');
  near(walk([18.5, 5.38, 3], [18.5, -1.5], [23.5, -1.2]), [23.5, 5.38, -1.2], 'walk along the west side'); near(walk([21, 2.5, -10], [21, -14.4]), [21, world.terrainHeight(...game(21, -14.4)) - UP, -14.4], 'terrace to the campus path', 0.25);
});
test('doors are at least 2.09 m wide and 2.4 m high', () => {
  for (const [name, x, y, z] of [['cafe', 0, 0, 1.22], ['yard', 12.18, 0, -1.22], ['deck', 5.96, 2.9, 1.22], ['bridge', 12.18, 8.4, 1.22]] as const) { const a = ray([x, y + 1.2, z], [0, 0, -1], 5)!, b = ray([x, y + 1.2, z], [0, 0, 1], 5)!, h = ray([x, y + 0.1, z], [0, 1, 0], 6)! + 0.1; assert.ok(a + b >= 2.09, name + ' door is ' + (a + b).toFixed(2) + ' m wide'); assert.ok(h >= 2.4, name + ' door is ' + h.toFixed(2) + ' m high'); }
});
test('walls, glass and rails hold', () => {
  const held = (from: P3, to: P2, ok: (p: P3) => boolean, what: string): void => { const p = walk(from, to); assert.ok(ok(p), what + ' let a player through to ' + p.map((v) => v.toFixed(2)).join(', ')); };
  held([2, 0, -2], [-3, -2], (p) => p[0] > 0, 'glass of the cafe'); held([6, 0, -6.6], [6, -2], (p) => p[2] < -4.8, 'north wall'); held([6, 0, -1.6], [6, -4.6], (p) => p[2] > -2.8, 'counter'); held([-5.6, 2.9, -3.2], [-9, -3.2], (p) => p[0] > -6.3 && p[1] > 2.8, 'glass of the hall'); held([-4, 8.4, 0], [-9, 0], (p) => p[0] > -6.4 && p[1] > 8.3, 'rail of the timber roof'); held([9, 11.15, -3], [9, -8], (p) => p[2] > -5.1 && p[1] > 11, 'rail of the roof');
  held([10, 2.9, 0], [14.6, 0], (p) => p[0] < 13.3 && p[1] > 2.8, 'rail of the deck'); held([16, 8.33, 1.22], [16, 5], (p) => p[2] < 2.2 && p[1] > 8, 'rail of the bridge'); held([30, 2.5, 7], [30, 12], (p) => p[2] < 8.8 && p[1] > 2.4, 'rail of the terrace'); held([6, 0, -7.6], [6, -12], (p) => p[2] > -8.9, 'retaining wall'); held([18.5, 5.38, 0], [14, 0], (p) => p[0] > 17.3 && p[1] > 5.3, 'rail of block S'); held([28.6, 11.14, -6], [33, -6], (p) => p[0] < 29.6 && p[1] > 11, 'rail on the roof of block S'); held([1.0, 11.15, 4.2], [4, 4.2], (p) => p[0] < 1.8 && p[1] > 11, 'guard at the head of the stair');
});
test('every registered floor has a surface to stand on, and answers the map', () => {
  for (const f of site.floors) {
    const x = f.ring.reduce((a, p) => a + p[0]!, 0) / f.ring.length, z = f.ring.reduce((a, p) => a + p[1]!, 0) / f.ring.length, sloping = /^(yard|deck_ramp|footbridge|bridge|court_\d)/.test(f.id), [gx, gz] = game(x, z), g = world.ground(gx, gz, f.y + UP + 0.05);
    assert.ok(g && g.y >= f.y + UP - 0.011, f.id + ' is not found from above'); let best = 9; for (const [dx, dz] of [[0, 0], [0.13, 0.09], [-0.4, 0.12], [0.4, -0.1], [-0.05, 0.3]] as const) { const d = ray([x + dx, f.y + 0.4, z + dz], [0, -1, 0], 2); if (d !== null) best = Math.min(best, Math.abs(d - 0.4)); } assert.ok(best < (sloping ? 0.35 : 0.03), f.id + ' lies ' + best.toFixed(3) + ' m off its surface');
  }
});
test('steps rise at most 18 cm', () => { const g = new Map<string, number[]>(); for (const f of site.floors) { const k = /^(.*(?:stair|steps).*)_\d+$/.exec(f.id); if (k) g.set(k[1]!, [...(g.get(k[1]!) ?? []), f.y]); } assert.equal(g.size, 13); for (const [n, ys] of g) ys.forEach((y, i) => { if (i) assert.ok(y - ys[i - 1]! <= 0.1801 && y > ys[i - 1]!, n + ' rises ' + (y - ys[i - 1]!)); }); });
