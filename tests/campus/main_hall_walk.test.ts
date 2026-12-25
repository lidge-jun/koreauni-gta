import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { site } from '../../src/places/campus/generated/main_hall.ts';
import { distanceTo, pickLevel, readCollision, toGame } from '../../src/places/campus/landmark.ts';

/**
 * The walks use the game's own physics module and its test rig. This branch does not hold them yet, so CAMPUS_HOST names a
 * checkout that does. Without either the walks are reported as skipped.
 */
const host = [new URL('../../', import.meta.url).pathname, process.env['CAMPUS_HOST'] ?? ''].find((p) => p && existsSync(p + '/tests/physics/fixture.ts') && existsSync(p + '/src/physics/module.ts'));
const skip = host ? false : 'no physics module: set CAMPUS_HOST to a checkout that has src/physics';

interface Body { setInput(i: { moveX: number; moveZ: number; sprint: boolean; jump: boolean; crouch: boolean }): void; teleport(p: { x: number; y: number; z: number }, yaw: number): void }
interface Rig {
  physics: { addStatic(o: string, c: object, p: object, yaw: number, s: string): number; createCharacter(id: number, p: object, yaw: number): Body; raycast(o: object, d: object, max: number): { point: { y: number } } | null };
  entities: { playerId: number; get(id: number): { position: { x: number; y: number; z: number } } | null }; step(n?: number): void; dispose(): void;
}
type P3 = [number, number, number];
const raw = readFileSync(new URL('../../public/assets/campus/main_hall/collision.bin', import.meta.url));
const mesh = readCollision(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
const [ox, oy, oz] = site.origin as P3;
/** Game position to the building frame (x, d). */
const toBuilding = (gx: number, gz: number): [number, number] => {
  const dx = gx - ox, dz = gz - oz, sin = Math.sin(site.yaw), cos = Math.cos(site.yaw);
  return [dx * cos - dz * sin, -(dx * sin + dz * cos)];
};
let rig: Rig, me: Body;
before(async () => {
  if (!host) return;
  const f = await import(pathToFileURL(host + '/tests/physics/fixture.ts').href) as { rig(w: unknown): Promise<Rig>; testWorld(o: object): unknown };
  // Ground of the survey: the building's zero in front, one metre higher behind and beside it.
  rig = await f.rig(f.testWorld({ size: 400, height: (x: number, z: number) => oy + (toBuilding(x, z)[1] > 8 ? 1 : 0) }));
  rig.physics.addStatic('campus.main_hall', { shape: 'trimesh', ...mesh }, { x: ox, y: oy, z: oz }, site.yaw, 'stone');
  me = rig.physics.createCharacter(rig.entities.playerId, { x: ox, y: oy + 40, z: oz }, 0);
});
after(() => { if (host) rig.dispose(); });

/** Walks the player through points (x, d) of the building frame. from: x, height, d. Returns where it ends in the same form. */
function walk(from: P3, ...to: [number, number][]): P3 {
  const at = (): P3 => { const p = rig.entities.get(rig.entities.playerId)!.position, [x, d] = toBuilding(p.x, p.z); return [x, p.y - oy, d]; };
  const [sx, sz] = toGame(site, from[0], -from[2]);
  me.teleport({ x: sx, y: from[1] + oy + 0.03, z: sz }, 0);
  const still = { moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false };
  me.setInput(still); rig.step(15);
  for (const [x, d] of to) {
    const [gx, gz] = toGame(site, x, -d);
    for (let i = 0; i < 1200; i++) {
      const p = rig.entities.get(rig.entities.playerId)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.hypot(dx, dz);
      if (l < 0.08) break;
      const v = Math.min(1, l / 0.6) / l;
      me.setInput({ ...still, moveX: dx * v, moveZ: dz * v }); rig.step();
    }
  }
  me.setInput(still); rig.step(20);
  return at();
}
const near = (p: P3, q: P3, what: string): void => {
  assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.2 && Math.abs(p[1] - q[1]) < 0.08, what + ' ended at x ' + p[0].toFixed(2) + ', height ' + p[1].toFixed(2) + ', d ' + p[2].toFixed(2));
};

test('a player gets from the forecourt through the hall, out at the rear and back', { skip }, () => {
  near(walk([0, 0, -8], [0, 9.5]), [0, 1.66, 9.5], 'front door');
  near(walk([0, 1.66, 9.5], [0, 14], [0, 22]), [0, 1, 22], 'rear door');
  near(walk([0, 1, 22], [0, 14], [0, 9.5], [0, -8]), [0, 0, -8], 'way back');
});
test('both corridors lead to the side doors', { skip }, () => {
  for (const s of [-1, 1]) {
    near(walk([0, 1.66, 14], [s * 20, 13.9], [s * 32, 13.9], [s * 33.8, 14.5], [s * 38, 14.5]), [s * 38, 1, 14.5], 'side door ' + s);
    near(walk([s * 38, 1, 14.5], [s * 33.8, 14.5], [s * 32, 13.9]), [s * 32, 1.66, 13.9], 'side door inwards ' + s);
  }
});
test('stairs lead to the landing and end there', { skip }, () => {
  for (const s of [-1, 1]) {
    const up = walk([s * 26, 1.66, 15.5], [s * 32.3, 15.5]);
    near(up, [s * 32.3, 1.66 + 4 / 22 * 14, 15.5], 'landing ' + s);
    assert.ok(Math.abs(walk(up, [s * 32.3, 13.5], [s * 29, 13.5])[0]) > 31.5, 'the second flight is open');
    near(walk(up, [s * 26, 15.5]), [s * 26, 1.66, 15.5], 'down the stairs ' + s);
  }
});
test('walls stop a player', { skip }, () => {
  assert.ok(walk([15, 0.8, 2], [15, 9])[2] < 4.25, 'wing wall');
  assert.ok(walk([10, 1.66, 14], [10, 19])[2] < 15.1, 'corridor wall');
  assert.ok(Math.abs(walk([0, 1.66, 9], [6, 9])[0]) < 2.45, 'hall wall');
});
test('every floor lies on the collision mesh', { skip }, () => {
  let seen = 0;
  const buried: string[] = [];
  for (const f of site.floors) {
    // Steps lie on top of each other, so look for one point of each floor where nothing covers it.
    const xs = f.ring.map((p) => p[0]!), zs = f.ring.map((p) => p[1]!), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    let ok = false, under = true;
    for (let i = 1; i < 60 && !ok; i++) for (let j = 1; j < 60 && !ok; j++) {
      const [x, z] = toGame(site, x0 + (x1 - x0) * i / 60, z0 + (z1 - z0) * j / 60), hit = rig.physics.raycast({ x, y: f.y + oy + 0.12, z }, { x: 0, y: -1, z: 0 }, 1);
      under &&= hit !== null && hit.point.y - oy > f.y + 0.005;
      ok = hit !== null && Math.abs(hit.point.y - oy - f.y) < 0.005;
    }
    if (under) { buried.push(f.id); continue; }
    assert.ok(ok, f.id + ' at ' + f.y + ' has no collision surface');
    seen++;
  }
  // The lowest side steps lie below the paving.
  assert.deepEqual(buried, ['side_step_l_0', 'side_step_r_0']);
  assert.ok(seen > 60);
});
test('placement and choice of model', () => {
  const [x, z] = toGame(site, 0, 50);
  assert.ok(Math.abs(distanceTo(site, x, z) - (50 - site.footprint[3]!)) < 1e-6);
  assert.equal(pickLevel(2, 59), 0); assert.equal(pickLevel(0, 70), 0); assert.equal(pickLevel(0, 73), 1); assert.equal(pickLevel(1, 181), 1); assert.equal(pickLevel(1, 183), 2); assert.equal(pickLevel(2, 175), 2);
});
test('the collision mesh stays within its budget', () => { assert.ok(mesh.indices.length / 3 <= 3000, String(mesh.indices.length / 3)); });
