import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import type { MoveProfile } from '../../../src/contracts/physics.ts';
import type { BuildingInfo } from '../../../src/contracts/world.ts';
import { ROOMS } from '../../../src/places/anam_front_district/rooms.ts';
import { anchorsOf, floorsOf, readCollision, toMap, toSite } from '../../../src/places/anam_front_district/site.ts';
import type { RoomSite } from '../../../src/places/anam_front_district/site.ts';
import type { World } from '../../../src/world/world.ts';
import { loadWorld } from '../../city/helpers.ts';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';

/** Walks through the two rooms on the real map, with the game's own Rapier world and character. Points are in the frame of a house: x, z. */
type P2 = readonly [number, number];
let r: Rig, world: World; const bytes = (p: string): ArrayBuffer => { const b = readFileSync(new URL('../../../public/assets/landmarks/anam_front_district/' + p, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
before(async () => {
  const real = loadWorld() as World, ours = new Set(ROOMS.map((q) => q.buildingId)); world = { ...real, buildings: real.buildings.map((b): BuildingInfo => (ours.has(b.id) ? { ...b, owner: 'place' } : b)) }; r = await rig(world);
  for (const q of ROOMS) { r.physics.addStatic('room.' + q.id, { shape: 'trimesh', ...readCollision(bytes(q.id + '.collision.bin')) }, { x: q.origin[0]!, y: 0, z: q.origin[2]! }, q.yaw, 'stone'); for (const f of floorsOf(q)) world.registerFloor(q.id, f); } r.physics.createCharacter(r.entities.playerId, { x: 0, y: 60, z: 0 }, 0);
});
after(() => { const n = r.physics.stats.rescued; r.dispose(); assert.equal(n, 0, 'nobody fell out of the world'); });
const street = (q: RoomSite, x: number, z: number): number => world.terrainHeight(...toMap(q, x, z)), here = (q: RoomSite): [number, number, number] => { const p = r.entities.get(r.entities.playerId)!.position, [x, z] = toSite(q, p.x, p.z); return [x, p.y, z]; };
function walk(q: RoomSite, from: P2, y: number, ...to: P2[]): [number, number, number] {
  const me = r.physics.character(r.entities.playerId)!, [sx, sz] = toMap(q, ...from); /* looking into the house: a tiger turns in a wide arc */ me.teleport({ x: sx, y: y + 0.05, z: sz }, q.yaw + Math.PI); me.setInput(STILL); r.step(15);
  for (const [x, z] of to) { const [gx, gz] = toMap(q, x, z); for (let i = 0; i < 900; i++) { const p = r.entities.get(r.entities.playerId)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.hypot(dx, dz); if (l < 0.1) break; const v = Math.min(1, l / 0.6) / l; me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step(); } } me.setInput(STILL); r.step(15); return here(q);
}
const reached = (p: readonly [number, number, number], x: number, y: number, z: number, what: string): void => { assert.ok(Math.hypot(p[0] - x, p[2] - z) < 0.3 && Math.abs(p[1] - y) < 0.12, what + ' ended at ' + p.map((v) => v.toFixed(2)).join(', ') + ' instead of ' + [x, y, z].map((v) => v.toFixed(2)).join(', ')); };

for (const q of ROOMS) describe(q.id, () => {
  const F = q.centre[1]!, [dx, dz] = q.walk.door as unknown as P2, stops = q.walk.stops as unknown as P2[], last = stops.at(-1)!;
  test('from the street through the open door to the end of the room and back out', () => { const y = street(q, dx, -1.6) + 0.13; reached(walk(q, [dx, -1.6], y, [dx, dz], ...stops), last[0], F, last[1], 'the way in'); const out = walk(q, last, F, ...stops.toReversed().slice(1), [dx, dz], [dx, -1.6]); assert.ok(out[2] < -1.3 && Math.abs(out[1] - y) < 0.25, 'the way out ended at ' + out.map((v) => v.toFixed(2)).join(', ')); });
  test('the far corner can be reached', () => { const [x, z] = q.walk.far as unknown as P2; reached(walk(q, stops[1]!, F, [x, stops[1]![1]], [x, z]), x, F, z, 'the far corner'); });
  test('walls, glass and furniture hold', () => {
    const [x0, x1, , z1] = q.footprint as [number, number, number, number], start = stops[1]!; for (const [x, z] of [[start[0], z1 + 3], [x1 + 3, start[1]], [x0 - 3, start[1]]] as P2[]) { const p = walk(q, start, F, [x, z]); assert.ok(p[0] > x0 + 0.2 && p[0] < x1 - 0.2 && p[2] < z1 - 0.2, 'went through a wall to ' + p.map((v) => v.toFixed(2)).join(', ')); assert.ok(Math.abs(p[1] - F) < 0.15, 'climbed to ' + p[1]); }
    const side = q.id === 'anam_bakery' ? 6.6 : 2.55, p = walk(q, [side, -1.5], street(q, side, -1.5) + 0.13, [side, 2]); assert.ok(p[2] < 1.1, 'went through the window to ' + p[2]);
  });
  test('floors are above the ground they cover and high enough to stand in', () => {
    for (const f of floorsOf(q)) { assert.equal(f.surface, 'indoor'); assert.ok(f.ceilingY > f.y + 2.3, f.id); const xs = f.ring.map((p) => p[0]), zs = f.ring.map((p) => p[1]); for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.25) for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.25) { let c = false; for (let i = 0, j = f.ring.length - 1; i < f.ring.length; j = i++) if (f.ring[i]![1] > z !== f.ring[j]![1] > z && x < (f.ring[j]![0] - f.ring[i]![0]) * (z - f.ring[i]![1]) / (f.ring[j]![1] - f.ring[i]![1]) + f.ring[i]![0]) c = !c; if (!c || f.id.endsWith('.step')) continue; assert.ok(world.terrainHeight(x, z) < f.y, 'the ground comes through the floor'); assert.equal(world.ground(x, z, f.y + 0.2)?.surface, 'indoor'); assert.equal(world.ground(x, z, f.y + 0.2)?.placeId, q.id); } }
  });
  test('the door mark stands on open ground, the others in the room', () => { for (const a of anchorsOf(q)) { const [x, z] = toSite(q, a.position.x, a.position.z), at = world.buildingAt(a.position.x, a.position.z); if (a.kind === 'door') { assert.ok(z < -0.6, a.id); assert.equal(at, null, a.id); assert.ok(Math.abs(a.position.y - world.terrainHeight(a.position.x, a.position.z)) < 0.2, a.id); } else { assert.equal(at?.id, q.buildingId, a.id); assert.equal(a.position.y, F); void x; } } });
});
test('skates and the tiger get through both doors', () => { const me = r.physics.character(r.entities.playerId)!; try { for (const p of ['skate', 'tiger'] as MoveProfile[]) for (const q of ROOMS) { me.setProfile(p); const [dx, dz] = q.walk.door as unknown as P2, e = walk(q, [dx, -2.2], street(q, dx, -2.2) + 0.13, [dx, dz + 1.2]); assert.ok(e[2] > dz + 0.5, p + ' at ' + q.id + ' stops at ' + e.map((v) => v.toFixed(2)).join(', ')); } } finally { me.setProfile('foot'); } });
test('both houses are on the map once', () => { for (const q of ROOMS) assert.equal(world.buildings.filter((b) => b.id === q.buildingId).length, q.buildingId.startsWith('x-') ? 0 : 1, q.id); });
