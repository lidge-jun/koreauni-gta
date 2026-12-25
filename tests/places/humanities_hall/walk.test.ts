/** Walks through the building with the game's own character, on the real map, against the shipped collision file. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ROOMS } from '../../../assets-src/landmarks/humanities_hall/sites.mjs';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';
import { collision, finishedWorld, game, local, lowered, site, up } from './support.ts';

type P3 = [number, number, number];
const world = finishedWorld(), F2 = 4.4; let r: Rig, me: ReturnType<Rig['physics']['createCharacter']>;
before(async () => { r = await rig(world); r.physics.addStatic(site.id, { shape: 'trimesh', ...collision }, { x: site.origin[0]!, y: up, z: site.origin[2]! }, site.yaw, 'stone'); me = r.physics.createCharacter(r.entities.playerId, { x: site.origin[0]!, y: 60, z: site.origin[2]! }, 0); });
after(() => { r.dispose(); });
const here = (): P3 => { const p = r.entities.get(r.entities.playerId)!.position, [x, z] = local(p.x, p.z); return [x, p.y - up, z]; };
const street = (x: number, z: number): number => { const [gx, gz] = game(x, z); return world.terrainHeight(gx, gz) - up; };
/** Walks from a point (x, height, z) of the building through the points (x, z). Stops at a point it cannot reach. */
function walk(from: P3 | null, ...to: [number, number][]): P3 {
  if (from) { const [x, z] = game(from[0], from[2]); me.teleport({ x, y: up + from[1] + 0.05, z }, 0); } me.setInput(STILL); r.step(12);
  for (const [x, z] of to) { const [gx, gz] = game(x, z); for (let i = 0; i < 900; i++) { const p = r.entities.get(r.entities.playerId)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.hypot(dx, dz); if (l < 0.1) break; const v = Math.min(1, l / 0.5) / l; me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step(); } const at = here(); if (Math.hypot(at[0] - x, at[2] - z) > 0.4) return at; }
  me.setInput(STILL); r.step(15); return here();
}
const near = (p: P3, q: P3, what: string, tall = 0.12): void => { assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.35 && Math.abs(p[1] - q[1]) < tall, what + ' ended at ' + p.map((v) => v.toFixed(2)).join(', ') + ' instead of ' + q.map((v) => v.toFixed(2)).join(', ')); };
const ray = (from: P3, d: P3, max: number): number | null => { const [x, z] = game(from[0], from[2]), [a, b] = game(from[0] + d[0], from[2] + d[2]), o = { x, y: from[1] + up, z }, h = r.physics.raycast(o, { x: a - x, y: d[1], z: b - z }, max); return h ? Math.hypot(h.point.x - o.x, h.point.y - o.y, h.point.z - o.z) : null; };
/** Puts the player far off, so that a ray does not hit him. */
const away = (): void => { const [x, z] = game(0, 60); me.teleport({ x, y: up + 40, z }, 0); r.step(1); };
const anchor = (id: string) => site.anchors.find((a) => a.id === 'humanities_hall.' + id)!;

test('the frame encloses the outline of the map', () => {
  const ring = world.building(site.building as never)!.ring.map(([x, z]) => local(x, z)), xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]); for (const [a, b] of [[Math.min(...xs), site.footprint[0]!], [Math.max(...xs), site.footprint[1]!], [Math.min(...zs), site.footprint[2]!], [Math.max(...zs), site.footprint[3]!]] as const) assert.ok(Math.abs(a - b) < 0.35, a.toFixed(2) + ' is not ' + b);
});
test('from the road over the steps into the lobby, up to the gallery, all the way round, and back out', () => {
  const [x, , z] = anchor('front').position as P3; near(walk([x, street(x, z), z], [0, 2], [0, -4.4]), [0, 0, -4.4], 'lobby'); near(walk(null, [-1.35, -9.8], [-1.35, -19.6]), [-1.35, F2, -19.6], 'top of the stairs');
  near(walk(null, [6.5, -19.6], [6.5, -7], [-6.5, -7], [-6.5, -19.6], [-1.35, -19.6]), [-1.35, F2, -19.6], 'once round the gallery'); near(walk(null, [-1.35, -9.8], [0, -4.4], [0, 2], [x, z]), [x, street(x, z), z], 'back on the road');
});
test('up and down the oak seats beside the stairs', () => { near(walk([1.35, 0, -9.6], [1.35, -19.6]), [1.35, F2, -19.6], 'top of the seats', 0.2); near(walk(null, [1.35, -9.6]), [1.35, 0, -9.6], 'foot of the seats'); });
test('round the stairs to the lifts', () => { near(walk([-3.8, 0, -9.2], [-3.8, -16], [-4.4, -20.4], [2, -20.4], [4.6, -20.4], [4.2, -9.6]), [4.2, 0, -9.6], 'round the stairs'); });
test('lounge, cafe and lecture hall are open from the atrium', () => {
  near(walk([4.4, 0, -6.2], [6.6, -4.4], [9.6, -4.4], [15.2, -4.6], [15.2, -8.4], [11.4, -8.4]), [11.4, 0, -8.4], 'cafe'); near(walk(null, [20.4, -8.6], [20.4, -3.0], [26.9, -3.0]), [26.9, 0, -3.0], 'end of the lounge');
  near(walk([6.6, 0, -14.2], [10.2, -14.2], [10.2, -18], [21.6, -18]), [21.6, -0.96, -18], 'front of the hall'); near(walk(null, [24.4, -18]), [24.4, -0.66, -18], 'stage'); near(walk(null, [21.6, -18], [10.2, -18], [10.2, -14.2], [6.6, -14.2]), [6.6, 0, -14.2], 'back in the atrium');
});
test('reading room, corridor, classroom and seminar room are open from the gallery', () => {
  near(walk([-6.6, F2, -7], [-6.6, -4], [-10.4, -4], [-10.4, -10.6], [-22.4, -10.6]), [-22.4, F2, -10.6], 'reading room'); near(walk([6.6, F2, -11.3], [9.7, -11.3], [9.7, -9], [16.2, -9]), [16.2, F2, -9], 'classroom'); near(walk(null, [9.7, -9], [9.7, -11.3], [20.7, -11.3], [20.7, -9], [26.6, -8.4]), [26.6, F2, -8.4], 'seminar room');
});
test('every anchor stands on a floor with room for a person, and the first one on open level ground beside the road', () => {
  for (const a of site.anchors) { const [x, y, z] = a.position as P3, g = a.id.endsWith('.front') ? street(x, z) : y; near(walk([x, g, z]), [x, g, z], a.id); away(); const h = ray([x, g + 0.3, z], [0, 1, 0], 30); assert.ok(h === null || h > 1.9, a.id + ' has ' + h + ' m above it'); }
  const [x, , z] = anchor('front').position as P3; away(); assert.equal(ray([x, street(x, z) + 0.3, z], [0, 1, 0], 40), null); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -0.6]] as const) assert.ok(Math.abs(street(x + dx, z + dz) - street(x, z)) < 0.12);
  const [gx, gz] = game(x, z), way = world.route({ x: 0, y: 0, z: 0 }, { x: gx, y: 0, z: gz }, 'walk'); assert.ok(way && way.length > 1); assert.ok(Math.hypot(way.at(-1)!.x - gx, way.at(-1)!.z - gz) < 1);
});
test('doors are at least 2.2 m wide and 2.4 m high, steps at most 0.18 m', () => {
  for (const [p, d] of [[[0, 1.2, -0.3], [1, 0, 0]], [[7.87, 1.2, -4.4], [0, 0, 1]], [[7.87, 1.2, -14.2], [0, 0, 1]], [[-7.87, F2 + 1.2, -4.1], [0, 0, 1]]] as [P3, P3][]) { const a = ray(p, d, 9)!, b = ray(p, d.map((v) => -v) as P3, 9)!, h = ray([p[0], p[1] - 1, p[2]], [0, 1, 0], 9)! + 0.2; assert.ok(a + b >= 2.2, p + ' is ' + (a + b).toFixed(2) + ' m wide'); assert.ok(h >= 2.4, p + ' is ' + h.toFixed(2) + ' m high'); }
  for (const id of ['stair', 'porch_step', 'hall_tier']) { const ys = site.floors.filter((f) => new RegExp('^' + id + '_\\d+$').test(f.id)).map((f) => f.y); assert.ok(ys.length > 5); ys.forEach((y, i) => { if (i) assert.ok(Math.abs(y - ys[i - 1]!) <= 0.1801, id + ' ' + i); }); }
});
test('walls, rails, counters and closed panes stop a player', () => {
  const stopped = (from: P3, to: [number, number], axis: 0 | 2, limit: number, dir: 1 | -1, what: string): void => { const p = walk(from, to); assert.ok((p[axis] - limit) * dir > 0, what + ' let a player through to ' + p.map((v) => v.toFixed(2)).join()); };
  stopped([-12, street(-12, 1), 1], [-12, -4], 2, -0.2, 1, 'front wall'); stopped([2.2, 0, 1.6], [2.2, -3], 2, -0.6, 1, 'fixed pane'); stopped([12.5, 0, -2.6], [12.5, 2], 2, -0.4, -1, 'window of the lounge'); stopped([-6.4, F2, -12], [-2, -12], 0, -5, -1, 'gallery rail'); stopped([0, F2, -6.9], [0, -11], 2, -7.8, 1, 'front rail');
  stopped([-3.8, 0, -14], [0, -14], 0, -2.7, -1, 'side of the stairs'); stopped([11.4, 0, -8.6], [11.4, -11], 2, -9.4, 1, 'counter'); stopped([-10.4, F2, -4], [-10.4, 2], 2, -0.5, -1, 'window upstairs'); stopped([24.4, -0.66, -18], [28, -18], 0, 25.5, -1, 'stage wall'); stopped([-6.8, 0, -3], [-10, -3], 0, -7.8, 1, 'wall of the lobby');
});
test('no ground comes up through a floor, an apron covers all ground that was lowered outside, and no road moves', () => {
  let seen = 0; for (const room of ROOMS) { const [x0, x1, z0, z1] = room.box as [number, number, number, number]; for (let x = x0; x <= x1; x += 0.25) for (let z = z0; z <= z1; z += 0.25) { seen++; assert.ok(street(x, z) < room.y - 0.02, room.id + ' at ' + x + ', ' + z + ': ground at ' + street(x, z).toFixed(2)); } } assert.ok(seen > 10000);
  away(); let laid = 0; for (let x = -45; x <= 45; x += 0.35) for (let z = -50; z <= 20; z += 0.35) { const [gx, gz] = game(x, z), d = lowered(gx, gz); if (d < 0.03 || (Math.abs(x) < 28.1 && z > -33.75 && z < 0.05) || (Math.abs(x) < 5.1 && z < 4.7 && z > 0)) continue; laid++; const y = street(x, z) + d, hit = ray([x, y + 0.25, z], [0, -1, 0], 1); assert.ok(hit !== null && hit < 0.27, 'a ditch at ' + x.toFixed(1) + ', ' + z.toFixed(1) + ', ' + d.toFixed(2) + ' m deep'); } assert.ok(laid > 100, String(laid));
  for (const road of world.roads) for (let i = 0; i + 1 < road.points.length; i++) { const a = road.points[i]!, b = road.points[i + 1]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1; if (Math.hypot(a.x - site.origin[0]!, a.z - site.origin[2]!) > 90) continue; for (let q = 0; q <= l; q += 0.5) for (let s = -road.width / 2; s <= road.width / 2; s += 0.5) { const x = a.x + ((b.x - a.x) * q - (b.z - a.z) * s) / l, z = a.z + ((b.z - a.z) * q + (b.x - a.x) * s) / l; assert.ok(lowered(x, z) < 1e-3, road.id + ' sinks'); } }
});
test('walls reach into the ground on all sides', () => { for (let u = 0; u < 90; u++) { const x = -28.4 + (56.8 * (u % 30)) / 29, z = u < 30 ? 0.5 : u < 60 ? -34.2 : (-33.7 * (u % 30)) / 29, X = u < 60 ? x : u % 2 ? 28.5 : -28.5; assert.ok(street(X, z) > -3.9, 'the wall hangs in the air at ' + X + ', ' + z); } });
test('registered floors agree with the collision, and the opening of the atrium is not a floor', () => {
  const off = site.floors.map((f) => world.registerFloor(site.id, { id: site.id + '.' + f.id, y: f.y + up, surface: f.surface as never, ceilingY: f.ceilingY + up, ring: f.ring.map((p) => game(p[0]!, p[1]!)) }));
  try {
    for (const f of site.floors) {
      const x = f.ring.reduce((a, p) => a + p[0]!, 0) / f.ring.length, z = f.ring.reduce((a, p) => a + p[1]!, 0) / f.ring.length, [gx, gz] = game(x, z), top = world.ground(gx, gz, f.y + up + 0.05); assert.ok(top !== null && top.y >= f.y + up - 1e-3, f.id + ' is not found from above'); if (f.id.startsWith('garden')) continue;
      let hit = false; for (const [dx, dz] of [[0, 0], [0.4, 0.09], [-0.9, 0.1], [1.7, -0.1], [-2.6, 0.1], [3, 0], [0, 1], [0, -1.4], [-6, 2]] as const) { const d = ray([x + dx, f.y + 0.1, z + dz], [0, -1, 0], 1); if (d !== null && Math.abs(d - 0.1) < 0.02) { hit = true; break; } } assert.ok(hit, f.id + ' at ' + f.y + ' has no collision surface');
    }
    const [gx, gz] = game(4.2, -13), g = world.ground(gx, gz, up + 5)!; assert.ok(Math.abs(g.y - up) < 0.01, 'the opening answers ' + (g.y - up));
  } finally { off.forEach((f) => { f(); }); }
});
