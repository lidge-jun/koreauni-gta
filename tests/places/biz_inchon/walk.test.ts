import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { applyPads, storedPads, terrainOf } from '../../../assets-src/landmarks/biz_inchon/ground.mjs';
import { ROOMS } from '../../../assets-src/landmarks/biz_inchon/sites.mjs';
import type { BuildingInfo, WorldQuery } from '../../../src/contracts/world.ts';
import { site as main } from '../../../src/places/biz_inchon/generated/business_main.ts';
import { site as hyundai } from '../../../src/places/biz_inchon/generated/hyundai_motor.ts';
import { site as inchon } from '../../../src/places/biz_inchon/generated/inchon_hall.ts';
import type { LandmarkSite } from '../../../src/places/biz_inchon/landmark.ts';
import { BUILDING_IDS, LINK_BUILDING_IDS } from '../../../src/places/biz_inchon/module.ts';
import { readCollision, toGame } from '../../../src/places/campus/landmark.ts';
import { createWorld } from '../../../src/world/world.ts';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';
import { file, navBuffer } from '../../world/load.ts';

/** Walks through the three buildings with the game's own character and Rapier, on the real map, against the shipped collision files. */
type P3 = [number, number, number];
type P2 = [number, number];
const sites = [main, hyundai, inchon], ours = [...BUILDING_IDS, ...LINK_BUILDING_IDS];
const collision = new Map(sites.map((s) => { const b = readFileSync(new URL('../../../public/assets/landmarks/biz_inchon/' + s.id + '/collision.bin', import.meta.url)); return [s.id, readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)]; }));
/** The map as it is once the parent has taken over the buildings and lowered the ground. */
function finishedWorld(): WorldQuery {
  const nav = navBuffer(); applyPads(terrainOf(Buffer.from(nav)).h, storedPads());
  const world = createWorld(file, nav), buildings = world.buildings.map((b): BuildingInfo => (ours.includes(b.id) ? { ...b, owner: 'place' } : b));
  return { ...world, buildings };
}
const world = finishedWorld(), local = (s: LandmarkSite, x: number, z: number): P2 => { const dx = x - s.origin[0]!, dz = z - s.origin[2]!, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw); return [dx * cos - dz * sin, dx * sin + dz * cos]; };
let r: Rig, me: ReturnType<Rig['physics']['createCharacter']>;
before(async () => {
  r = await rig(world);
  for (const s of sites) r.physics.addStatic(s.id, { shape: 'trimesh', ...collision.get(s.id)! }, { x: s.origin[0]!, y: s.origin[1]!, z: s.origin[2]! }, s.yaw, 'stone');
  me = r.physics.createCharacter(r.entities.playerId, { x: main.origin[0]!, y: 60, z: main.origin[2]! }, 0);
});
after(() => { r.dispose(); });

const here = (s: LandmarkSite): P3 => { const p = r.entities.get(r.entities.playerId)!.position, [x, z] = local(s, p.x, p.z); return [x, p.y - s.origin[1]!, z]; };
/** Walks from a point (x, height, z) of the building frame through the points (x, z). Stops at a point it cannot reach. */
function walk(s: LandmarkSite, from: P3 | null, ...to: P2[]): P3 {
  if (from) { const [x, z] = toGame(s, from[0], from[2]); me.teleport({ x, y: s.origin[1]! + from[1] + 0.05, z }, 0); }
  me.setInput(STILL); r.step(12);
  for (const [x, z] of to) {
    const [gx, gz] = toGame(s, x, z);
    for (let i = 0; i < 900; i++) { const p = r.entities.get(r.entities.playerId)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.hypot(dx, dz); if (l < 0.1) break; const v = Math.min(1, l / 0.5) / l; me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step(); }
    const at = here(s); if (Math.hypot(at[0] - x, at[2] - z) > 0.4) return at;
  }
  me.setInput(STILL); r.step(15); return here(s);
}
const near = (p: P3, q: P3, what: string, tall = 0.12): void => { assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.4 && Math.abs(p[1] - q[1]) < tall, what + ' ended at ' + p.map((v) => v.toFixed(2)).join(', ') + ' instead of ' + q.map((v) => v.toFixed(2)).join(', ')); };
const ray = (s: LandmarkSite, from: P3, d: P3, max: number): number | null => { const [x, z] = toGame(s, from[0], from[2]), [a, b] = toGame(s, from[0] + d[0], from[2] + d[2]), o = { x, y: from[1] + s.origin[1]!, z }, h = r.physics.raycast(o, { x: a - x, y: d[1], z: b - z }, max); return h ? Math.hypot(h.point.x - o.x, h.point.y - o.y, h.point.z - o.z) : null; };
const street = (s: LandmarkSite, x: number, z: number): number => { const [gx, gz] = toGame(s, x, z); return world.terrainHeight(gx, gz) - s.origin[1]!; };
/** Point of the auditorium: rows are arcs round (0, -75). */
const arc = (radius: number, deg: number): P2 => [Math.sin((deg * Math.PI) / 180) * radius, -75 + Math.cos((deg * Math.PI) / 180) * radius];
const F2 = 3.55, B1 = -4.4, G2 = 4.4, HALL = -0.141 * 17, STAGE = HALL + 1;

test('frames lie on the outlines of the map', () => {
  for (const s of sites) { const ring = world.building(s.building as never)!.ring.map(([x, z]) => local(s, x, z)), [x0, x1, z0, z1] = s.footprint as [number, number, number, number], xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]); for (const [a, b] of [[Math.min(...xs), x0], [Math.max(...xs), x1], [Math.min(...zs), z0], [Math.max(...zs), z1]] as const) assert.ok(Math.abs(a - b) < 0.45, s.id + ' ' + a.toFixed(2) + ' is not ' + b); }
});
test('경영본관: lawn, porch, lobby, corridor, stairs, lounge with its stage, and back out', () => {
  near(walk(main, [0, street(main, 0, 8), 8], [0, 1], [0, -2.2], [0, -7]), [0, 0, -7], 'lobby'); near(walk(main, null, [0, -12.9], [-21, -12.9]), [-21, 0, -12.9], 'left end of the corridor'); near(walk(main, null, [21, -12.9]), [21, 0, -12.9], 'right end of the corridor');
  near(walk(main, null, [1.7, -12.9], [1.7, -19.7]), [1.7, F2 / 2, -19.7], 'landing'); near(walk(main, null, [-1.7, -19.7], [-1.7, -12.9]), [-1.7, F2, -12.9], 'second floor'); near(walk(main, null, [-20, -12.9], [-0.8, -12.9], [-0.8, -10.6]), [-0.8, F2, -10.6], 'lounge');
  near(walk(main, null, [-3, -10.8], [-18.9, -10.9], [-20.6, -10.9]), [-20.6, F2 + 0.16, -10.9], 'stage 201'); near(walk(main, null, [-18.9, -10.9], [-0.8, -10.8], [-0.8, -12.9], [-1.7, -13.2], [-1.7, -19.7], [1.7, -19.7], [1.7, -13], [0, -12.6], [0, -7]), [0, 0, -7], 'lobby again'); near(walk(main, null, [0, -2.2], [0, 1], [0, 8]), [0, street(main, 0, 8), 8], 'lawn');
});
test('현대자동차경영관: road, outer steps, deck, hall, down the seat steps to the trading zone, cafe and lounge, and up again', () => {
  near(walk(hyundai, [-16, street(hyundai, -16, 10), 10], [-16, 0]), [-16, 0, 0], 'top of the outer steps', 0.2); near(walk(hyundai, null, [-2.3, -3], [-2.3, -9.4]), [-2.3, 0, -9.4], 'entrance hall'); near(walk(hyundai, null, [-4, -20.5], [-9.6, -30], [-4.6, -20.5], [0.6, -15.6]), [0.6, 0, -15.6], 'ground floor'); near(walk(hyundai, null, [5.9, -15.7], [5.9, -26]), [5.9, B1, -26], 'foot of the steps');
  near(walk(hyundai, null, [3, -24.2], [-3.8, -23.4]), [-3.8, B1, -23.4], 'beside the elephant'); near(walk(hyundai, null, [-4.4, -22.6], [-6.3, -22.6]), [-6.3, B1, -22.6], 'cafe'); near(walk(hyundai, null, [-4.4, -22.6], [-4.4, -27], [-11.6, -29]), [-11.6, B1, -29], 'lifts'); near(walk(hyundai, null, [-3.4, -30.2], [-3.4, -31.6]), [-3.4, B1, -31.6], 'boards');
  near(walk(hyundai, null, [-1, -29.4], [5.2, -29], [5.6, -45]), [5.6, B1, -45], 'lounge'); near(walk(hyundai, null, [5.2, -29], [12.4, -26], [12.4, -15.8]), [12.4, 0, -15.8], 'up the other side'); near(walk(hyundai, null, [0.6, -15.6], [-2.3, -9.4], [-2.3, -3], [-16, 0], [-16, 10]), [-16, street(hyundai, -16, 10), 10], 'road', 0.2);
});
test('현대자동차경영관: the passage towards 경영본관 keeps its old height', () => {
  const end = walk(hyundai, [-16.4, 0, -2], [-16.4, -20], [-16.4, -45]); assert.ok(Math.abs(end[2] + 45) < 0.4 && end[1] > 0.8 && end[1] < 3, 'ended at ' + end.map((v) => v.toFixed(2)).join());
});
test('인촌기념관: steps, portal, lobby round the statue, hall, stage, and back out', () => {
  near(walk(inchon, [0, street(inchon, 0, 15), 15], [0, 6], [0, -1.6], [0, -7]), [0, 0, -7], 'lobby'); near(walk(inchon, null, [6.6, -9.4], [11, -13.4], [11, -19.4], [11, -22]), [11, 0, -22], 'back of the hall');
  near(walk(inchon, null, arc(52.6, 9.4), arc(45, 9.4), arc(33, 9.4)), [arc(33, 9.4)[0], HALL, arc(33, 9.4)[1]], 'front of the hall'); near(walk(inchon, null, [5.3, -43], [5.3, -45.9], [0, -48]), [0, STAGE, -48], 'stage'); near(walk(inchon, null, [-5.3, -46], [-5.3, -42.6], arc(33, -9.4), arc(52.6, -9.4), [-11, -22], [-11, -13.4], [-6.6, -9.4], [0, -7]), [0, 0, -7], 'round by the other aisle'); near(walk(inchon, null, [0, -1.6], [0, 6], [0, 15]), [0, street(inchon, 0, 15), 15], 'forecourt', 0.2);
});
test('인촌기념관: both stairs to the gallery and into the balcony', () => {
  for (const s of [1, -1]) { near(walk(inchon, [0, 0, -7], [s * 9, -4.2], [s * 15.4, -3.9], [s * 15.4, -13.3]), [s * 15.4, G2, -13.3], 'landing'); near(walk(inchon, null, [s * 11, -13.3], [s * 11, -20], [s * 11, -22]), [s * 11, G2, -22], 'balcony door'); const front = walk(inchon, null, arc(52.6, s * 9.4), arc(46.2, s * 9.4)); near(front, [arc(46.2, s * 9.4)[0], G2 - 0.17 * 6, arc(46.2, s * 9.4)[1]], 'front of the balcony'); }
  near(walk(inchon, [11, G2, -13], [11, -9], [7, -5.2], [-7, -5.2], [-11, -9], [-11, -13]), [-11, G2, -13], 'round the gallery');
});
test('walls, glass, rails, seats and works of art stop a player', () => {
  assert.ok(walk(main, [-14, street(main, -14, 2), 2], [-14, -6])[2] > -3.2, 'front of 경영본관'); assert.ok(walk(main, [4, 0, 1], [4, -4])[2] > -1.5, 'fixed pane of the porch'); assert.ok(walk(main, [-4, 0, -7], [-9, -7])[0] > -8, 'wall of honour'); assert.ok(walk(main, [-10, F2, -13], [-10, -10])[2] < -11.4, 'glass of the lounge'); assert.ok(walk(main, [2, F2, -13], [2, -17])[2] > -14.4, 'rail above the stairs');
  assert.ok(walk(hyundai, [-9, 0, -4], [-9, -9])[2] > -7, 'glass of the entrance'); assert.ok(walk(hyundai, [-5.5, 0, -3], [-5.5, -9])[2] > -6.95, 'turning door'); assert.ok(walk(hyundai, [1, 0, -20], [7, -20])[0] < 4, 'rail of the atrium'); assert.ok(walk(hyundai, [0.4, B1, -24], [0.4, -18])[2] < -21.1, 'elephant'); assert.ok((ray(hyundai, [2.6, B1 + 0.6, -28.8], [0, 0, -1], 9) ?? 9) < 3, 'piano'); assert.ok(walk(hyundai, [2, 0, 2], [2, 7])[2] < 4.4, 'rail of the deck');
  assert.ok(walk(inchon, [-14, street(inchon, -14, 16), 16], [-14, 5])[2] > 7.8, 'terrace wall'); assert.ok(walk(inchon, [0, 0, -8], [0, -17])[2] > -14, 'rope and statue'); assert.ok(walk(inchon, [0, G2, -5], [0, -10])[2] > -7.1, 'parapet of the gallery'); assert.ok(walk(inchon, [0, 0, -21.6], [0, -30])[2] > -24.6, 'rows of seats'); assert.ok(walk(inchon, [0, STAGE, -48], [0, -56])[2] > -53.3, 'back wall of the stage');
});
test('doors are at least 2.2 m wide and 2.3 m high, steps at most 0.18 m', () => {
  for (const [s, x, y, z] of [[main, 0, 0, -1.6], [hyundai, -2.3, 0, -7], [hyundai, -5.2, B1, -22.6], [inchon, 0, 0, -3.2], [inchon, 11, 0, -20.75], [inchon, 11, G2, -20.75]] as const) { const along: P3 = s === hyundai && y < 0 ? [0, 0, 1] : [1, 0, 0], a = ray(s, [x, y + 1.2, z], along, 9)!, b = ray(s, [x, y + 1.2, z], along.map((v) => -v) as P3, 9)!, h = ray(s, [x, y + 0.1, z], [0, 1, 0], 9)! + 0.1; assert.ok(a + b >= (y < 0 ? 1.95 : 2.2), s.id + ' door is ' + (a + b).toFixed(2) + ' m wide at ' + z); assert.ok(h >= 2.3, s.id + ' door is ' + h.toFixed(2) + ' m high at ' + z); }
  for (const s of sites) { const names = new Map<string, number[]>(); for (const f of s.floors.filter((q) => q.surface === 'stairs')) { const g = /^(.*)_\d+$/.exec(f.id)![1]!; names.set(g, [...(names.get(g) ?? []), f.y]); } assert.ok(names.size >= 2, s.id); for (const [n, ys] of names) for (let i = 1; i < ys.length; i++) assert.ok(Math.abs(ys[i]! - ys[i - 1]!) <= 0.1801, s.id + ' ' + n + ' rises ' + Math.abs(ys[i]! - ys[i - 1]!)); }
});
test('the lowered ground stays below every room, deck and step', () => {
  let checked = 0;
  for (const s of sites) for (const room of ROOMS[s.id]!) { const [x0, x1, z0, z1] = room.box as [number, number, number, number]; for (let x = x0; x <= x1; x += 0.5) for (let z = z0; z <= z1; z += 0.5) { const [gx, gz] = toGame(s, x, z), h = world.terrainHeight(gx, gz) - s.origin[1]!; assert.ok(h < room.y - 0.2, s.id + ' ' + room.id + ' at ' + x + ', ' + z + ' stands ' + h.toFixed(2)); checked++; } }
  assert.ok(checked > 10000, 'checked samples: ' + checked);
});
test('registered floors agree with the collision, and open shafts are not floors', () => {
  const off = sites.flatMap((s) => s.floors.map((f) => world.registerFloor(s.id, { id: s.id + '.' + f.id, y: f.y + s.origin[1]!, surface: f.surface as never, ceilingY: f.ceilingY + s.origin[1]!, ring: f.ring.map((p) => toGame(s, p[0]!, p[1]!)) })));
  try {
    for (const s of sites) for (const f of s.floors) {
      const x = f.ring.reduce((a, p) => a + p[0]!, 0) / f.ring.length, z = f.ring.reduce((a, p) => a + p[1]!, 0) / f.ring.length, tall = f.id.startsWith('passage') ? 0.15 : 0.03; let hit = false;
      for (const [dx, dz] of [[0, 0], [0.13, 0.09], [-0.8, 0.12], [1.1, -0.1], [-2.3, 0.1], [2.6, 0], [0, 4.5], [5, 2], [-7.5, 0], [7.5, 0], [8.4, 0.3]] as const) { const d = ray(s, [x + dx, f.y + 0.3, z + dz], [0, -1, 0], 1); if (d !== null && Math.abs(d - 0.3) < tall) { hit = true; break; } } assert.ok(hit, s.id + ' ' + f.id + ' at ' + f.y + ' has no collision surface');
    }
    for (const [s, x, y, z, floor] of [[hyundai, 9, 0.6, -36, B1], [inchon, 0, G2 + 0.6, -10.6, 0]] as const) { const [gx, gz] = toGame(s, x, z), g = world.ground(gx, gz, s.origin[1]! + y)!; assert.ok(Math.abs(g.y - s.origin[1]! - floor) < 0.02, s.id + ' answers ' + (g.y - s.origin[1]!) + ' in the open shaft'); }
  } finally { off.forEach((f) => { f(); }); }
});
