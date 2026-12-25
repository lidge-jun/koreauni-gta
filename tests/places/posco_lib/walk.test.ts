import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import type { Services } from '../../../src/contracts/loop.ts';
import type { CharacterController } from '../../../src/contracts/physics.ts';
import type { FloorSpec, WorldQuery } from '../../../src/contracts/world.ts';
import { createLandmark, insideRooms, OPEN_AIR, readCollision, splitSurfaces, toGame, toLocal } from '../../../src/places/posco_lib/landmark.ts';
import { site as library } from '../../../src/places/posco_lib/generated/central_library.ts';
import { site as posco } from '../../../src/places/posco_lib/generated/lg_posco.ts';
import type { Library } from '../../../src/places/posco_lib/materials.ts';
import type { Site } from '../../../src/places/posco_lib/site.ts';
import { createWorld } from '../../../src/world/world.ts';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';

/**
 * Walks through both buildings with the physics of the game, on the real terrain and among the real buildings of the map.
 * The two outlines are marked as owned by a place in memory, as the coordinator does in PLACE_BUILDING_IDS.
 */
type P3 = [number, number, number];
const file = (p: string): Buffer => readFileSync(new URL('../../../public/' + p, import.meta.url));
const bytes = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const floorsOf = (s: Site): readonly FloorSpec[] => createLandmark({} as Services, {} as Library, s).place.floors;
let game: Rig, me: CharacterController, world: WorldQuery;
before(async () => {
  const real = createWorld(JSON.parse(file('data/world.json').toString()), bytes(file('data/nav.bin')));
  const own = new Set([...posco.buildingIds, ...library.buildingIds]);
  assert.equal(real.buildings.filter((b) => own.has(b.id)).length, 2);
  world = Object.assign(Object.create(real) as WorldQuery, { buildings: real.buildings.map((b) => (own.has(b.id) ? { ...b, owner: 'place' as const } : b)) });
  // The floors that the place registry adds in the game.
  for (const s of [posco, library]) for (const f of floorsOf(s)) real.registerFloor(s.id, f);
  game = await rig(world);
  for (const s of [posco, library]) for (const { surface, vertices, indices } of splitSurfaces(s, readCollision(bytes(file('assets/landmarks/posco_lib/' + s.id + '/collision.bin'))))) game.physics.addStatic(s.id, { shape: 'trimesh', vertices, indices }, { x: s.origin[0]!, y: s.origin[1]!, z: s.origin[2]! }, s.yaw, surface);
  const [x, z] = toGame(posco, 0, 6);
  me = game.physics.createCharacter(game.entities.playerId, { x, y: world.terrainHeight(x, z) + 0.1, z }, 0);
  game.step(5);
});
after(() => { game.dispose(); });

const place = (s: Site): P3 => { const p = game.entities.get(game.entities.playerId)!.position, [x, z] = toLocal(s, p.x, p.z); return [x, p.y - s.origin[1]!, z]; };
function put(s: Site, x: number, y: number | null, z: number): void {
  const [gx, gz] = toGame(s, x, z);
  me.teleport({ x: gx, y: (y === null ? world.terrainHeight(gx, gz) : y + s.origin[1]!) + 0.05, z: gz }, 0); me.setInput(STILL); game.step(20);
}
/** Walks through points (x, z) of the building frame, never sprinting or jumping. Returns the place it ends at. */
function walk(s: Site, ...to: [number, number][]): P3 {
  for (const [x, z] of to) {
    const [gx, gz] = toGame(s, x, z);
    for (let i = 0; i < 1500; i++) {
      const p = game.entities.get(game.entities.playerId)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.hypot(dx, dz);
      if (l < 0.08) break;
      const v = Math.min(1, l / 0.6) / l;
      me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); game.step();
    }
  }
  me.setInput(STILL); game.step(20);
  return place(s);
}
const near = (p: P3, q: P3, what: string): void => { assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.2 && Math.abs(p[1] - q[1]) < 0.1, what + ' ended at x ' + p[0].toFixed(2) + ', height ' + p[1].toFixed(2) + ', z ' + p[2].toFixed(2)); };
const outdoors = (s: Site, x: number, z: number): P3 => { const [gx, gz] = toGame(s, x, z); return [x, Math.max(world.terrainHeight(gx, gz) - s.origin[1]!), z]; };

test('LG-POSCO hall: lane, arch, lobby, gallery, stair, lower hall, lounge and back out', () => {
  put(posco, 0, null, 6.5);
  near(walk(posco, [0, 1], [0, -8]), [0, 0, -8], 'lobby');
  assert.ok(insideRooms(posco, game.entities.get(game.entities.playerId)!.position));
  near(walk(posco, [0, -17.5], [-6, -22.5], [-18.4, -22.5]), [-18.4, 0, -22.5], 'gallery');
  near(walk(posco, [-18.4, -33.2]), [-18.4, 0, -33.2], 'head of the stair');
  near(walk(posco, [-13.6, -33.2]), [-13.6, -1.55, -33.2], 'landing');
  near(walk(posco, [-8.8, -33.2]), [-8.8, -3.1, -33.2], 'lower hall');
  near(walk(posco, [-3.4, -32.2], [2.6, -31.0], [3.0, -29.5], [6.4, -29.5]), [6.4, -3.1, -29.5], 'link');
  near(walk(posco, [12, -29.5], [12, -35.0], [18.6, -34.4]), [18.6, -3.1, -34.4], 'lounge');
  near(walk(posco, [12, -35.0], [12, -29.5], [3.0, -29.5], [2.6, -31.0], [-3.4, -32.2], [-8.8, -33.2], [-18.4, -33.2], [-18.4, -22.5], [-6, -22.5], [0, -17.5], [0, -8]), [0, 0, -8], 'lobby again');
  near(walk(posco, [0, 1], [0, 6.5]), outdoors(posco, 0, 6.5), 'lane again');
});
test('central library: road, steps, gates, court, lounge, reading room, study zone, gallery, stacks and back out', () => {
  put(library, 0, null, 12);
  near(walk(library, [0, 6], [0, 2.6]), [0, 0, 2.6], 'landing of the steps');
  near(walk(library, [0, -3], [0, -7.4]), [0, 0, -7.4], 'lobby');
  near(walk(library, [-4.8, -8], [-4.8, -18.4], [-6, -19.0]), [-6, 0, -19.0], 'desk');  // past the curved book case
  near(walk(library, [-6, -13.7], [-9.4, -14.3], [-9.6, -15.4], [-12.4, -15.4], [-13.0, -12.4]), [-13.0, 0, -12.4], 'study zone');
  near(walk(library, [-12.4, -15.4], [-9.6, -15.4], [-9.4, -14.3], [-6, -13.7], [-5, -7.4], [4.2, -7.4], [7.6, -5.8], [15, -3.4], [20.8, -3.5], [24, -3.5], [24, -6.2], [30, -9.8]), [30, 0, -9.8], 'reading room');
  near(walk(library, [24, -6.2], [24, -3.5], [20.8, -3.5], [15, -3.4], [10.4, -7], [10.4, -24.6], [8.2, -28.2]), [8.2, 0, -28.2], 'foot of the stair');
  near(walk(library, [1.6, -28.2]), [1.6, 14 * 4.6 / 29, -28.2], 'landing of the stair');
  near(walk(library, [-5, -28.2]), [-5, 4.6, -28.2], 'gallery');
  near(walk(library, [-9.6, -24.5], [-9.6, -6.8], [9.8, -6.8], [9.8, -14.6], [12.9, -14.6]), [12.9, 4.6, -14.6], 'stacks');
  near(walk(library, [9.8, -14.6], [9.8, -24.5], [-5, -24.5], [-5, -28.2], [8.2, -28.2]), [8.2, 0, -28.2], 'down again');
  near(walk(library, [10.4, -24.6], [10.4, -7], [7.6, -5.8], [2, -7.4], [0, -7.4], [0, 2.6], [0, 6], [0, 12]), outdoors(library, 0, 12), 'road again');
});
test('walls, desks and glass rails stop a player', () => {
  put(posco, 10, null, 4); assert.ok(walk(posco, [10, -3])[2] > 0.2, 'front of the business school');
  put(posco, -6, 0, -22.5); assert.ok(walk(posco, [-6, -27])[2] > -24.1, 'rail over the hall');
  put(posco, 0, 0, -8); assert.ok(walk(posco, [20, -8])[0] < 15.5, 'side wall of the lobby');
  put(library, -14, -0.2, 4); assert.ok(walk(library, [-14, -3])[2] > 0, 'front of the library');
  put(library, -9.6, 4.6, -15); assert.ok(walk(library, [-4, -15])[0] < -7.4, 'rail over the court');
  put(library, -4, 0, -19); assert.ok(walk(library, [-10, -19])[0] > -8.0, 'desk');
});
/** Height of the first collision surface below a point of the building frame, or null. */
const under = (s: Site, x: number, y: number, z: number, reach: number): { y: number; surface: string } | null => { const [gx, gz] = toGame(s, x, z), hit = game.physics.raycast({ x: gx, y: s.origin[1]! + y, z: gz }, { x: 0, y: -1, z: 0 }, reach); return hit && { y: hit.point.y - s.origin[1]!, surface: hit.surface }; };
test('door openings in the collision are at least 2.2 m wide and 2.4 m high', () => {
  for (const [s, z] of [[posco, -3.45], [library, 1.45], [library, -4.62]] as const) {
    const free = (x: number, y: number, dx: number, dy: number): number => {
      const [gx, gz] = toGame(s, x, z), [hx, hz] = toGame(s, x + 1, z), hit = game.physics.raycast({ x: gx, y: s.origin[1]! + y, z: gz }, { x: (hx - gx) * dx, y: dy, z: (hz - gz) * dx }, 20);
      assert.ok(hit, s.id + ' has no wall or lintel around its opening at z ' + z); return hit.distance;
    };
    for (const y of [0.3, 1.2, 2.3]) assert.ok(free(0, y, 1, 0) + free(0, y, -1, 0) >= 2.2, s.id + ' width at ' + y);
    for (const x of [-1.05, 0, 1.05]) assert.ok(free(x, 0.1, 0, 1) + 0.1 >= 2.4, s.id + ' height at ' + x);
  }
});
test('no riser of the collision on the way in or on the stairs is higher than 0.18 m', () => {
  const ways: [Site, [number, number], [number, number], number, number][] = [[posco, [0, 5], [0, -6], 0, 4], [library, [0, 9.5], [0, -6], 0, 4], [posco, [-18.4, -33.2], [-8.8, -33.2], -3.1, 20], [library, [8.2, -28.2], [-5, -28.2], 4.6, 28]];
  for (const [s, a, b, end, least] of ways) {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.02);
    let last: number | null = null, risers = 0;
    for (let i = 0; i <= n; i++) {
      const x = a[0] + (b[0] - a[0]) * i / n, z = a[1] + (b[1] - a[1]) * i / n, from: number = last === null ? 1.5 : last + 1, hit = under(s, x, from, z, 4);
      assert.ok(hit, s.id + ' has a hole at ' + x.toFixed(2) + ', ' + z.toFixed(2));
      if (last !== null) { assert.ok(Math.abs(hit.y - last) <= 0.18, s.id + ' riser of ' + (hit.y - last).toFixed(3) + ' at ' + x.toFixed(2) + ', ' + z.toFixed(2)); if (Math.abs(hit.y - last) > 0.1) risers++; }
      last = hit.y;
    }
    assert.ok(Math.abs(last! - end) < 0.02, s.id + ' ends at ' + last); assert.ok(risers >= least - 1, s.id + ' has only ' + risers + ' risers');
  }
});
test('floors of the rooms lie above the terrain and on the collision mesh, and sound like rooms', () => {
  for (const s of [posco, library]) for (const f of s.floors) {
    const xs = f.ring.map((p) => p[0]!), zs = f.ring.map((p) => p[1]!), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    let on = 0, all = 0, indoors = 0;
    for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) {
      const lx = x0 + (x1 - x0) * (0.02 + 0.96 * i / 24), lz = z0 + (z1 - z0) * (0.02 + 0.96 * j / 24), ground = world.terrainHeight(...toGame(s, lx, lz)) - s.origin[1]!;
      if (f.surface === 'indoor') assert.ok(ground < f.y - 0.05, s.id + '.' + f.id + ' is pierced by the ground');
      // Outside, the ground may cover the lowest steps. In rooms, furniture and stairs cover part of the floor.
      if (ground > f.y - 0.01) continue;
      const hit = under(s, lx, f.y + 0.1, lz, 0.4); all++;
      if (hit && Math.abs(hit.y - f.y) < 0.006) { on++; if (hit.surface === 'indoor') indoors++; }
    }
    if (all > 0) assert.ok(on / all > 0.6, s.id + '.' + f.id + ' has collision on only ' + on + ' of ' + all + ' points');
    // The tops of a few partitions end level with the floor above them.
    if (f.surface === 'indoor') assert.ok(indoors / on > 0.95, s.id + '.' + f.id + ' sounds like a room on only ' + indoors + ' of ' + on + ' points');
    else if (f.ceilingY >= OPEN_AIR && on > 0) assert.ok(indoors / on < 0.1, s.id + '.' + f.id + ' sounds like a room on ' + indoors + ' of ' + on + ' points');  // the threshold does
  }
});
test('steps and landings outside are found without a height, rooms are not', () => {
  for (const s of [posco, library]) {
    const floors = floorsOf(s), open = s.floors.filter((f) => f.ceilingY >= OPEN_AIR);
    assert.ok(open.length >= 5, s.id);
    for (const f of open) {
      const x = f.ring.reduce((n, p) => n + p[0]!, 0) / f.ring.length, z = f.ring.reduce((n, p) => n + p[1]!, 0) / f.ring.length, [gx, gz] = toGame(s, x, z), g = world.ground(gx, gz);
      assert.ok(g && Math.abs(g.y - Math.max(world.terrainHeight(gx, gz), s.origin[1]! + f.y)) < 1e-6, s.id + '.' + f.id + ' at ' + g?.y);
    }
    const [x, z] = toGame(s, 0, -8), room = floors.find((f) => f.id === s.id + '.lobby')!;
    assert.equal(world.ground(x, z)?.placeId ?? null, null); assert.equal(world.ground(x, z, room.y)?.placeId, s.id);
  }
});
