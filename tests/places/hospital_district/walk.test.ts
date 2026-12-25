/** Walks through the district with the game's own character, on the real map, against the shipped collision files. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';
import { seat, turned } from '../../../src/places/hospital_district/seat.ts';
import type { DistrictSite } from '../../../src/places/hospital_district/types.ts';
import type { BuildingInfo } from '../../../src/contracts/world.ts';
import { collision, game, KINDS, local, PROPS, ramp, site, SITES, world } from './support.ts';

type P3 = [number, number, number];
let r: Rig, me: ReturnType<Rig['physics']['createCharacter']>; const mine = new Set(SITES.flatMap((s) => s.buildings)), hall = site('atrium'), shop = site('pharmacies'), walks = site('walks');
before(async () => {
  r = await rig({ ...world, buildings: world.buildings.map((b): BuildingInfo => (mine.has(b.id) ? { ...b, owner: 'place' } : b)) });
  for (const s of SITES) r.physics.addStatic(s.id, { shape: 'trimesh', ...collision(s.id) }, { x: s.origin[0]!, y: s.origin[1]!, z: s.origin[2]! }, s.yaw, 'stone');
  for (const q of PROPS) { const k = KINDS[q.kind]!, y = seat(world, q, k, ramp); for (const b of k.boxes) { const [x0, x1, y0, y1, z0, z1] = b as [number, number, number, number, number, number], [x, z] = turned(q, (x0 + x1) / 2, (z0 + z1) / 2); r.physics.addStatic('props', { shape: 'box', half: { x: (x1 - x0) / 2, y: (y1 - y0) / 2, z: (z1 - z0) / 2 } }, { x, y: y + (y0 + y1) / 2, z }, q.yaw, 'stone'); } }
  me = r.physics.createCharacter(r.entities.playerId, { x: hall.origin[0]!, y: 90, z: hall.origin[2]! }, 0);
});
after(() => { r.dispose(); });
const pos = (): { x: number; y: number; z: number } => r.entities.get(r.entities.playerId)!.position, here = (s: DistrictSite): P3 => { const p = pos(), [x, z] = local(s, p.x, p.z); return [x, p.y - s.origin[1]!, z]; };
/** Walks from a point (x, height, z) of a site through the points (x, z). Stops at a point it cannot reach. */
function walk(s: DistrictSite, from: P3 | null, ...to: [number, number][]): P3 {
  if (from) { const [x, z] = game(s, from[0], from[2]); me.teleport({ x, y: s.origin[1]! + from[1] + 0.05, z }, 0); } me.setInput(STILL); r.step(12);
  for (const [x, z] of to) { const [gx, gz] = game(s, x, z); for (let i = 0; i < 1200; i++) { const p = pos(), dx = gx - p.x, dz = gz - p.z, l = Math.hypot(dx, dz); if (l < 0.1) break; const v = Math.min(1, l / 0.5) / l; me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step(); } const at = here(s); if (Math.hypot(at[0] - x, at[2] - z) > 0.4) return at; }
  me.setInput(STILL); r.step(15); return here(s);
}
const near = (p: P3, q: P3, what: string, tall = 0.15): void => { assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.45 && Math.abs(p[1] - q[1]) < tall, what + ': stands at ' + p.map((v) => v.toFixed(2)).join() + ' instead of ' + q.join()); };
const outdoors = (s: DistrictSite, x: number, z: number): number => { const [gx, gz] = game(s, x, z); return world.terrainHeight(gx, gz) - s.origin[1]!; };

test('from the court through both doors to the information desk and the counters', () => {
  near(walk(hall, [9, outdoors(hall, 9, 9), 9], [9, 3], [9, -1.5], [9, -5]), [9, 0, -5], 'desk'); near(walk(hall, null, [6.6, -8.6], [6.6, -14.6]), [6.6, 0, -14.6], 'counters');
});
test('up the escalator to the gallery and along it', () => {
  near(walk(hall, [2.4, 0, -10.85], [-0.4, -10.85], [-10.2, -10.85], [-12.5, -10.85]), [-12.5, 5, -10.85], 'head of the escalator'); near(walk(hall, null, [-12.5, -16.2], [9, -16.2]), [9, 5, -16.2], 'gallery');
});
test('to the lifts, the cafe and the washrooms', () => { near(walk(hall, [2.4, 0, -14], [-1.1, -17.6], [-1.1, -19]), [-1.1, 0, -19], 'lifts'); near(walk(hall, [-3, 0, -8.3], [-11.2, -7.6]), [-11.2, 0, -7.6], 'cafe', 0.2); });
test('walls, glass and railings hold', () => {
  for (const [what, from, to, stays] of [['front glass', [-5, 0, -2], [-5, 3], (p: P3) => p[2] < 0.1], ['right wall', [14, 0, -8.2], [20, -8.2], (p: P3) => p[0] < 17.1], ['back wall', [3.7, 0, -18.4], [3.7, -24], (p: P3) => p[2] > -20.1], ['railing of the gallery', [0, 5, -16], [0, -10], (p: P3) => p[2] < -13.8 && p[1] > 4.5], ['desk', [9, 0, -6.4], [4.4, -6.4], (p: P3) => p[0] > 6.2]] as [string, P3, [number, number], (p: P3) => boolean][]) { const p = walk(hall, from, to); assert.ok(stays(p), what + ' lets a walker through to ' + p.map((v) => v.toFixed(2)).join()); }
});
test('up the broad steps to the terrace', () => { near(walk(hall, [-6, outdoors(hall, -6, 11), 11], [-6, 6], [-6, 2.6]), [-6, 0, 2.6], 'terrace'); });
test('into the pharmacy, to the counter, and out again', () => {
  const z = shop.doors[0]!.at[2]!; near(walk(shop, [16.1, outdoors(shop, 16.1, 1.6) + 0.1, 1.6], [16.1, z], [16.1, -3], [13.4, -4.1]), [13.4, 0, -4.1], 'counter'); const p = walk(shop, null, [16.1, -3], [16.1, 0.8]); assert.ok(p[2] > 0.3, 'the way out ' + p.join());
  const q = walk(shop, [13.4, 0, -4.1], [13.4, -8]); assert.ok(q[2] > -5.1, 'the counter lets a walker through to ' + q.join());
});
test('up the hillside stair from the lower road to the hall', () => { const first = walks.floors.find((f) => f.id === 'hill_1')!, line = [[-563.4, 101.4], [-576.5, 100.2], [-589.2, 84.6]].map(([x, z]) => local(walks, x!, z!)); walk(walks, [line[0]![0], first.y, line[0]![1]], line[1]!, line[2]!, local(walks, ...game(hall, -14.6, 6.9))); near(walk(hall, null, [-11, 4]), [-11, 0, 4], 'terrace of the hall'); });
test('down the steps to the doors of the College of Medicine', () => { const s = site('college'), p = walk(s, [-2, outdoors(s, -2, 15.4), 15.4], [-2, 8], [-2, 2]); near(p, [-2, 0.02, 2], 'porch'); });
test('up the steps to the doors of the College of Nursing', () => { const s = site('nursing'); near(walk(s, [0, outdoors(s, 0, 9), 9], [0, 1.2]), [0, 0, 1.2], 'terrace'); });
test('through the arch to the emergency room', () => { const q = PROPS.find((p) => p.kind === 'er_arch')!, [ax, az] = turned(q, 1.2, 5), [bx, bz] = turned(q, 1.2, -4), y = ramp(ax, az) ?? world.terrainHeight(ax, az); me.teleport({ x: ax, y: Math.max(y, world.terrainHeight(ax, az)) + 0.1, z: az }, 0); me.setInput(STILL); r.step(10); for (let i = 0; i < 900; i++) { const p = pos(), l = Math.hypot(bx - p.x, bz - p.z); if (l < 0.2) break; me.setInput({ ...STILL, moveX: (bx - p.x) / l, moveZ: (bz - p.z) / l }); r.step(); } assert.ok(Math.hypot(pos().x - bx, pos().z - bz) < 0.4, 'the arch is blocked'); });
test('doors are wide and high enough for a wheelchair', () => { for (const s of SITES) for (const d of s.doors) { assert.ok(d.half * 2 >= 1.5, s.id + ' ' + d.half * 2); assert.ok(d.height >= 2.1 && d.height < 3, s.id); assert.ok(d.reach >= 2); } assert.equal(hall.doors.length, 2); assert.equal(shop.doors.length, 1); });
test('escalators rise in steps of 20 centimetres at 30 degrees, stairs outside in 16 at most', () => {
  const e = hall.floors.filter((f) => /^escalator_\d+$/.test(f.id)); assert.equal(e.length, 50); for (let i = 1; i < 25; i++) assert.ok(Math.abs(e[i]!.y - e[i - 1]!.y - 0.2) < 1e-3);
  for (const n of ['college_', 'hill_']) { const s = walks.floors.filter((f) => f.id.startsWith(n)); for (let i = 1; i < s.length; i++) assert.ok(s[i]!.y - s[i - 1]!.y < 0.161, n + i); }
});
test('every floor can be found from above, and has a surface to stand on', () => {
  const off = SITES.flatMap((s) => s.floors.map((f) => world.registerFloor('hospital_district.' + s.id, { id: s.id + '.' + f.id, y: f.y + s.origin[1]!, surface: f.surface as never, ceilingY: f.ceilingY + s.origin[1]!, ring: f.ring.map((p) => game(s, p[0]!, p[1]!)) })));
  try { for (const s of SITES) for (const f of s.floors) { const x = f.ring.reduce((a, p) => a + p[0]!, 0) / f.ring.length, z = f.ring.reduce((a, p) => a + p[1]!, 0) / f.ring.length, g = world.ground(...game(s, x, z), f.y + s.origin[1]! + 0.05); assert.ok(g && g.y >= f.y + s.origin[1]! - 1e-3, s.id + ' ' + f.id); } } finally { off.forEach((f) => { f(); }); }
});
test('every door that a route may end at can be reached on foot', () => { for (const [id, a] of [['atrium', 'front'], ['college', 'door'], ['moonsook', 'door'], ['nursing', 'door'], ['pharmacies', 'front']] as const) { const s = site(id), q = s.anchors.find((v) => v.id === a)!, [x, z] = game(s, q.position[0]!, q.position[2]!), way = world.route({ x: 0, y: 0, z: 0 }, { x, y: 0, z }, 'walk'); assert.ok(way && Math.hypot(way.at(-1)!.x - x, way.at(-1)!.z - z) < 1, id); } });
