import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { applyPads, terrainOf } from '../../../assets-src/landmarks/sk_samsung/ground.mjs';
import { ROOMS } from '../../../assets-src/landmarks/sk_samsung/sites.mjs';
import type { BuildingInfo, WorldQuery } from '../../../src/contracts/world.ts';
import { readCollision, toGame } from '../../../src/places/campus/landmark.ts';
import { site as samsung } from '../../../src/places/sk_samsung/generated/samsung_centennial.ts';
import { site as future } from '../../../src/places/sk_samsung/generated/sk_future.ts';
import type { LandmarkSite } from '../../../src/places/sk_samsung/landmark.ts';
import { BUILDING_IDS } from '../../../src/places/sk_samsung/module.ts';
import { createWorld } from '../../../src/world/world.ts';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';
import { file, navBuffer } from '../../world/load.ts';

/** Walks through both buildings with the game's own character, on the real map, against the shipped collision files. */
type P3 = [number, number, number];
const sites = [future, samsung], collision = new Map(sites.map((s) => { const b = readFileSync(new URL('../../../public/assets/landmarks/sk_samsung/' + s.id + '/collision.bin', import.meta.url)); return [s.id, readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)]; }));
const pads = (JSON.parse(readFileSync(new URL('../../../assets-src/landmarks/sk_samsung/ground_pads.json', import.meta.url), 'utf8')) as { pads: { place: string; samples: [number, number][] }[] }).pads;
/** The map as it is once the parent has taken over both buildings and the lowered ground. */
function finishedWorld(lowered: boolean): WorldQuery {
  const nav = navBuffer(); if (lowered) applyPads(terrainOf(Buffer.from(nav)).h, pads);
  const world = createWorld(file, nav), buildings = world.buildings.map((b): BuildingInfo => (BUILDING_IDS.includes(b.id) ? { ...b, owner: 'place' } : b));
  return { ...world, buildings };
}
const world = finishedWorld(true), local = (s: LandmarkSite, x: number, z: number): [number, number] => { const dx = x - s.origin[0]!, dz = z - s.origin[2]!, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw); return [dx * cos - dz * sin, dx * sin + dz * cos]; };
let r: Rig, me: ReturnType<Rig['physics']['createCharacter']>;
before(async () => {
  r = await rig(world);
  for (const s of sites) r.physics.addStatic(s.id, { shape: 'trimesh', ...collision.get(s.id)! }, { x: s.origin[0]!, y: s.origin[1]!, z: s.origin[2]! }, s.yaw, 'stone');
  me = r.physics.createCharacter(r.entities.playerId, { x: future.origin[0]!, y: 60, z: future.origin[2]! }, 0);
});
after(() => { r.dispose(); });

const here = (s: LandmarkSite): P3 => { const p = r.entities.get(r.entities.playerId)!.position, [x, z] = local(s, p.x, p.z); return [x, p.y - s.origin[1]!, z]; };
/** Walks from a point (x, height, z) of the building frame through the points (x, z). Stops at a point it cannot reach. */
function walk(s: LandmarkSite, from: P3 | null, ...to: [number, number][]): P3 {
  if (from) { const [x, z] = toGame(s, from[0], from[2]); me.teleport({ x, y: s.origin[1]! + from[1] + 0.05, z }, 0); }
  me.setInput(STILL); r.step(12);
  for (const [x, z] of to) {
    const [gx, gz] = toGame(s, x, z);
    for (let i = 0; i < 900; i++) { const p = r.entities.get(r.entities.playerId)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.hypot(dx, dz); if (l < 0.1) break; const v = Math.min(1, l / 0.5) / l; me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step(); }
    const at = here(s); if (Math.hypot(at[0] - x, at[2] - z) > 0.4) return at;
  }
  me.setInput(STILL); r.step(15); return here(s);
}
const near = (p: P3, q: P3, what: string, tall = 0.12): void => { assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.35 && Math.abs(p[1] - q[1]) < tall, what + ' ended at ' + p.map((v) => v.toFixed(2)).join(', ') + ' instead of ' + q.join(', ')); };
const ray = (s: LandmarkSite, from: P3, d: P3, max: number): number | null => { const [x, z] = toGame(s, from[0], from[2]), [a, b] = toGame(s, from[0] + d[0], from[2] + d[2]), o = { x, y: from[1] + s.origin[1]!, z }, h = r.physics.raycast(o, { x: a - x, y: d[1], z: b - z }, max); return h ? Math.hypot(h.point.x - o.x, h.point.y - o.y, h.point.z - o.z) : null; };
const street = (s: LandmarkSite, x: number, z: number): number => { const [gx, gz] = toGame(s, x, z); return world.terrainHeight(gx, gz) - s.origin[1]!; };

test('both frames lie on the outlines of the map', () => {
  for (const s of sites) { const ring = world.building(s.building as never)!.ring.map(([x, z]) => local(s, x, z)), [x0, x1, z0, z1] = s.footprint as [number, number, number, number], xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]); for (const [a, b] of [[Math.min(...xs), x0], [Math.max(...xs), x1], [Math.min(...zs), z0], [Math.max(...zs), z1]] as const) assert.ok(Math.abs(a - b) < 0.35, s.id + ' ' + a.toFixed(2) + ' is not ' + b); }
});
test('SK: from the street through the door, lobby and atrium up the timber steps to the lifts, and back out', () => {
  near(walk(future, [0, street(future, 0, 9), 9], [0, 2], [0, -3], [0, -8]), [0, 0, -8], 'lobby'); near(walk(future, null, [0, -20], [3, -22.5]), [3, 0, -22.5], 'atrium');
  near(walk(future, null, [3, -36], [0, -41]), [0, 5.5, -41], 'second floor'); near(walk(future, null, [-9.9, -38.2], [-9.9, -22], [0, -18.4]), [0, 5.5, -18.4], 'gallery round the opening'); near(walk(future, null, [9.9, -22], [9.9, -38], [3, -36], [3, -22.5]), [3, 0, -22.5], 'down again');
  const out = walk(future, null, [0, -20], [0, -8], [0, -3], [0, 2], [0, 9]); near(out, [0, street(future, 0, 9), 9], 'street');
});
test('SK: lounge with its stepped seats, study rooms and window side of the lobby', () => {
  near(walk(future, [0, 0, -8], [2, -14.4], [10.5, -14.4], [13.6, -19.4], [35, -19.4]), [35, 0, -19.4], 'lounge'); near(walk(future, null, [35.9, -16.2], [44, -16.2]), [44, 2.88, -16.2], 'top of the seats'); near(walk(future, null, [35.9, -16.2], [35, -19.4], [13.6, -19.4], [10.5, -14.4], [2, -14.4]), [2, 0, -14.4], 'back in the lobby');
  near(walk(future, null, [0, -19], [-9.9, -20.5], [-9.9, -43], [0, -40], [8, -43], [9.4, -40.2], [9.4, -32.6], [9.4, -20.5], [0, -19]), [0, 0, -19], 'round the timber steps'); near(walk(future, null, [0, -11.6], [-12, -11.6], [-26.5, -11.6]), [-26.5, 0, -11.6], 'end of the lobby');
});
test('Samsung: from the street through the open leaves into the round hall, every room, and back out', () => {
  near(walk(samsung, [-2.4, street(samsung, -2.4, 8), 8], [-2.4, 2], [-2.4, -4.4], [0, -8], [0, -17]), [0, 0, -17], 'round hall'); near(walk(samsung, null, [-6, -24], [-12.2, -24], [-16.4, -23.4]), [-16.4, 0, -23.4], 'cafe'); near(walk(samsung, null, [-12.2, -24], [0, -24], [9, -24], [13, -24], [15.4, -21], [22, -20.4]), [22, 0, -20.4], 'museum');
  near(walk(samsung, null, [15.4, -21], [13, -24], [9, -24], [0, -30], [0, -37.6], [4, -38.6]), [4, 0, -38.6], 'lounge'); near(walk(samsung, null, [0, -37.6], [0, -30], [0, -17], [0, -8], [-2.4, -4.4], [-2.4, 2], [-2.4, 8]), [-2.4, street(samsung, -2.4, 8), 8], 'street');
});
test('Samsung: up the stairs, once round the gallery and down', () => {
  // Stair hall: "out" metres from the middle of the round hall towards its corner, "side" metres across.
  const k = Math.SQRT1_2, at = (out: number, side: number): [number, number] => [-out * k - side * k, -24 - out * k + side * k], ring = (deg: number): [number, number] => [Math.sin((deg * Math.PI) / 180) * 12, -24 + Math.cos((deg * Math.PI) / 180) * 12];
  const up = walk(samsung, [0, 0, -20], at(8, 0), at(11, 0), at(21.4, 0)); assert.ok(Math.abs(up[1] - 5) < 0.12, 'landing at ' + up.join()); const back = walk(samsung, null, at(21.4, 2.6), at(14, 2.6), ring(-118)); assert.ok(Math.abs(back[1] - 5) < 0.12, 'gallery at ' + back.join());
  const round = walk(samsung, null, ...Array.from({ length: 11 }, (_, i) => ring(-118 + 30 * (i + 1)))); near(round, [ring(212)[0], 5, ring(212)[1]], 'round the gallery'); const down = walk(samsung, null, ...Array.from({ length: 11 }, (_, i) => ring(212 - 30 * (i + 1))), at(14, 2.6), at(21.4, 2.6), at(21.4, 0), at(11, 0), at(8, 0)); near(down, [at(8, 0)[0], 0, at(8, 0)[1]], 'down again');
});
test('doors are at least 2.2 m wide and 2.4 m high, steps at most 0.18 m', () => {
  for (const [s, x, zs] of [[future, 0, [-0.5, -1.2, -5]], [samsung, -2.4, [-2.2]]] as const) for (const z of zs) { const a = ray(s, [x, 1.2, z], [-1, 0, 0], 9)!, b = ray(s, [x, 1.2, z], [1, 0, 0], 9)!, h = ray(s, [x, 0.1, z], [0, 1, 0], 9)! + 0.1; assert.ok(a + b >= 2.2, s.id + ' door is ' + (a + b).toFixed(2) + ' m wide at ' + z); assert.ok(h >= 2.4, s.id + ' door is ' + h.toFixed(2) + ' m high at ' + z); }
  for (const s of sites) { const stairs = s.floors.filter((f) => f.surface === 'stairs'), names = new Map<string, number[]>(); for (const f of stairs) { const [, g] = /^(.*)_\d+$/.exec(f.id)!; names.set(g!, [...(names.get(g!) ?? []), f.y]); } assert.ok(names.size >= 2); for (const [n, ys] of names) for (let i = 1; i < ys.length; i++) assert.ok(Math.abs(ys[i]! - ys[i - 1]!) <= 0.1801, s.id + ' ' + n + ' rises ' + Math.abs(ys[i]! - ys[i - 1]!)); }
});
test('walls, rails, counters and closed panes stop a player', () => {
  assert.ok(walk(future, [-13.2, street(future, -13.2, 4), 4], [-13.2, -4])[2] > 0, 'SK front wall'); assert.ok(walk(future, [2.3, 0, 2], [2.3, -4])[2] > -1.1, 'SK fixed pane'); assert.ok(walk(future, [0, 5.5, -18.4], [0, -23])[2] > -20.4, 'SK gallery rail'); assert.ok(walk(future, [-26, 0, -11.6], [-26, -20])[2] > -17.1, 'SK lobby rear wall'); assert.ok(walk(future, [40, 0, -19.4], [40, -24])[2] > -22, 'SK lounge wall');
  assert.ok(walk(samsung, [15, street(samsung, 15, 4), 4], [15, -4])[2] > 0, 'Samsung front wall'); for (const x of [0.2, 1.4, 1.5, 2.8]) { const p = walk(samsung, [x, 0, 2], [x, -5]); assert.ok(p[2] > -2.1 && Math.hypot(p[0] - 1.45, p[2] + 2.2) > 1.6, 'turning door lets a player in to ' + p.join()); } assert.ok(walk(samsung, [-18, 0, -26], [-18, -28.4])[2] > -27.5, 'cafe counter'); assert.ok(walk(samsung, [0, 5, -12], [0, -16])[2] < -10 && walk(samsung, [0, 5, -12], [0, -16])[2] > -13.9, 'gallery rail'); assert.ok(walk(samsung, [14, 0, -30], [14, -33])[2] > -31.7, 'show case');
});
test('the hill does not come through the rooms once the ground is lowered', () => {
  const bare = finishedWorld(false); let checked = 0;
  for (const s of sites) for (const room of (ROOMS as Record<string, { id: string; box: number[] }[]>)[s.id]!) { const [x0, x1, z0, z1] = room.box as [number, number, number, number]; for (let x = x0; x <= x1; x += 0.5) for (let z = z0; z <= z1; z += 0.5) { const [gx, gz] = toGame(s, x, z); assert.ok(world.terrainHeight(gx, gz) < s.origin[1]! - 0.2, s.id + ' ' + room.id + ' at ' + x + ', ' + z + ' stands ' + (world.terrainHeight(gx, gz) - s.origin[1]!).toFixed(2)); assert.ok(bare.terrainHeight(gx, gz) < s.origin[1]! - 0.2, 'applied disk world.json still pokes through ' + s.id + ' ' + room.id); checked++; } }
  assert.ok(checked > 1000, 'checked samples: ' + checked);
});
test('registered floors agree with the collision, and the open middle of the halls is not a floor', () => {
  const off = sites.flatMap((s) => s.floors.map((f) => world.registerFloor(s.id, { id: s.id + '.' + f.id, y: f.y + s.origin[1]!, surface: f.surface as never, ceilingY: f.ceilingY + s.origin[1]!, ring: f.ring.map((p) => toGame(s, p[0]!, p[1]!)) })));
  try {
    for (const s of sites) for (const f of s.floors) { const x = f.ring.reduce((a, p) => a + p[0]!, 0) / f.ring.length, z = f.ring.reduce((a, p) => a + p[1]!, 0) / f.ring.length, [gx, gz] = toGame(s, x, z), top = world.ground(gx, gz, f.y + s.origin[1]! + 0.05); assert.ok(top !== null && (top.placeId === s.id || world.terrainHeight(gx, gz) > f.y + s.origin[1]!) && top.y >= f.y + s.origin[1]! - 1e-3, s.id + ' ' + f.id + ' is not found from above'); let hit = false; for (const [dx, dz] of [[0, 0], [0.13, 0.09], [-0.8, 0.12], [1.1, -0.1], [-2.3, 0.1], [2.6, 0]] as const) { const d = ray(s, [x + dx, f.y + 0.1, z + dz], [0, -1, 0], 1); if (d !== null && Math.abs(d - 0.1) < 0.02) { hit = true; break; } } assert.ok(hit, s.id + ' ' + f.id + ' at ' + f.y + ' has no collision surface'); }
    for (const [s, x, z] of [[future, -5.8, -22], [samsung, 0, -24]] as const) { const [gx, gz] = toGame(s, x, z), g = world.ground(gx, gz, s.origin[1]! + 5.6)!; assert.ok(Math.abs(g.y - s.origin[1]!) < 0.01, s.id + ' answers ' + (g.y - s.origin[1]!) + ' in the open middle'); }
  } finally { off.forEach((f) => { f(); }); }
});
