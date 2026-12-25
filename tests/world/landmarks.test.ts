import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Vec3 } from '../../src/contracts/math.ts';
import { forward } from '../../src/contracts/math.ts';
import { NAV_EDGE_WORDS as EW, NAV_NODE_WORDS as NW, NavEdgeFlag } from '../../src/contracts/nav.ts';
import { project } from '../../src/world/geometry.ts';
import { LANDMARKS, type LandmarkKey } from '../../src/world/landmarks.ts';
import { wallsClear } from '../../src/world/route.ts';
import { world } from './load.ts';

const keys = Object.keys(LANDMARKS) as LandmarkKey[];
const at = (k: LandmarkKey): Vec3 => ({ x: LANDMARKS[k].x, y: 0, z: LANDMARKS[k].z });
const length = (p: readonly Vec3[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - p[i].x, q.z - p[i].z), 0);

test('every landmark stands outside buildings', () => {
  for (const k of keys) {
    const inside = world.buildingAt(LANDMARKS[k].x, LANDMARKS[k].z);
    if (k === 'mainGate') assert.equal(inside?.owner, 'place', 'the gate belongs to its place module, which leaves the passage open');
    else assert.equal(inside, null, k);
    if (k === 'centralPlaza') assert.ok(world.holes.some((h) => h.id === 'central_plaza'), 'the plaza belongs to its place module, which carries its own ground over the opening');
    else assert.ok(world.ground(LANDMARKS[k].x, LANDMARKS[k].z), k);
  }
});

test('the main gate can be left in four directions for 10 m', () => {
  for (const [x, z] of [[10, 0], [-10, 0], [0, 10], [0, -10]]) assert.ok(wallsClear(world.nav, 0, 0, x, z), `${x}, ${z}`);
});

test('every landmark can be walked to from the main gate', (t) => {
  for (const k of keys) {
    const path = world.route(at('mainGate'), at(k), 'walk');
    assert.ok(path, k);
    const end = path[path.length - 1]; assert.ok(Math.hypot(end.x - LANDMARKS[k].x, end.z - LANDMARKS[k].z) < 0.1, k);
    for (let i = 1; i < path.length; i++) {
      assert.ok(wallsClear(world.nav, path[i - 1].x, path[i - 1].z, path[i].x, path[i].z), `${k}: wall at ${path[i].x}, ${path[i].z}`);
      const d = Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z), steps = Math.ceil(d);
      let y: number = path[i - 1].y;
      for (let s = 1; s <= steps; s++) { const h: number = world.terrainHeight(path[i - 1].x + ((path[i].x - path[i - 1].x) * s) / steps, path[i - 1].z + ((path[i].z - path[i - 1].z) * s) / steps); assert.ok(Math.abs(h - y) / (d / steps) < 1, `${k}: steeper than 45 degrees`); y = h; }
    }
    t.diagnostic(`walk to ${k}: ${length(path).toFixed(0)} m`);
  }
});

/** Distance from a point to the nearest driving edge, and whether that edge runs along the given direction. */
function alongLane(p: Vec3, dx: number, dz: number): { gap: number; along: boolean } {
  const n = world.nav; let gap = Infinity, along = false;
  for (let e = 0; e < n.edgeCount; e++) {
    if (!(n.edgesU[e * EW + 5] & NavEdgeFlag.Drive)) continue;
    const a = n.edgesU[e * EW] * NW, b = n.edgesU[e * EW + 1] * NW, ax = n.nodesF[a], az = n.nodesF[a + 2], bx = n.nodesF[b], bz = n.nodesF[b + 2];
    if (Math.min(ax, bx) > p.x + 15 || Math.max(ax, bx) < p.x - 15 || Math.min(az, bz) > p.z + 15 || Math.max(az, bz) < p.z - 15) continue;
    const s = project(p.x, p.z, ax, az, bx, bz), over = Math.hypot(ax + (bx - ax) * s - p.x, az + (bz - az) * s - p.z) - n.edgesF[e * EW + 3];
    gap = Math.min(gap, over);
    if (over <= 0 && (dx * (bx - ax) + dz * (bz - az)) / Math.hypot(bx - ax, bz - az) > 0.5) along = true;
  }
  return { gap, along };
}

test('driving routes reach every landmark beside a road and follow one-way streets', (t) => {
  for (const k of keys) {
    const to = at(k), road = world.nearestRoad(to.x, to.z, { drivable: true, mainComponentOnly: true })!;
    if (LANDMARKS[k].mode === 'walk' && road.distance > 60) { t.diagnostic(`${k}: no road within 60 m`); continue; }
    const path = world.route(at('mainGate'), to, 'drive');
    assert.ok(path && path.length > 0, k);
    const end = path[path.length - 1];
    assert.ok(Math.hypot(end.x - to.x, end.z - to.z) < Math.max(0.1, road.distance + road.width / 2 + 0.1), k);
    for (let i = 1; i < path.length; i++) {
      const p: Vec3 = path[i - 1], q: Vec3 = path[i], L = Math.hypot(q.x - p.x, q.z - p.z);
      assert.ok(wallsClear(world.nav, p.x, p.z, q.x, q.z), `${k}: wall at ${q.x}, ${q.z}`);
      if (L < 4) continue;
      const m = { x: (p.x + q.x) / 2, y: 0, z: (p.z + q.z) / 2 }, lane = alongLane(m, (q.x - p.x) / L, (q.z - p.z) / L);
      assert.ok(lane.gap <= 0.3 && lane.along, `${k}: off the lane or against traffic at ${m.x.toFixed(1)}, ${m.z.toFixed(1)}`);
    }
    t.diagnostic(`drive to ${k}: ${length(path).toFixed(0)} m`);
  }
});

test('drive landmarks lie on a lane and face along it; the respawn point is clear of lanes', () => {
  for (const k of keys) if (LANDMARKS[k].mode === 'drive') { const f = forward(LANDMARKS[k].yaw), lane = alongLane(at(k), f.x, f.z); assert.ok(lane.gap < -1 && lane.along, k); }
  const target = world.nearestRoad(LANDMARKS.ogeoriDrive.x, LANDMARKS.ogeoriDrive.z, { drivable: true })!;
  assert.equal(target.name, '무학로');
  const f = forward(LANDMARKS.ogeoriDrive.yaw), right = { x: -f.z, z: f.x };
  assert.ok((LANDMARKS.ogeoriDrive.x - target.point.x) * right.x + (LANDMARKS.ogeoriDrive.z - target.point.z) * right.z > 2, 'right-hand traffic');
  assert.ok(alongLane(at('hospitalRespawn'), 0, 1).gap >= 2);
});

test('unreachable targets return null', () => {
  assert.equal(world.route(at('mainGate'), { x: 5000, y: 0, z: 0 }, 'walk'), null);
  assert.equal(world.route(at('mainGate'), { x: 5000, y: 0, z: 0 }, 'drive'), null);
});

test('query timings', (t) => {
  const time = (n: number, f: () => unknown): number => { for (let i = 0; i < n / 5; i++) f(); const s = performance.now(); for (let i = 0; i < n; i++) f(); return ((performance.now() - s) / n) * 1000; };
  let k = 0; const b = world.bounds;
  const ground = time(200000, () => { k = (k + 7919) % 1000003; return world.ground(b.minX + ((k * 37) % 1400), b.minZ + ((k * 101) % 1700), 200); });
  const road = time(20000, () => { k = (k + 7919) % 1000003; return world.nearestRoad(b.minX + ((k * 37) % 1400), b.minZ + ((k * 101) % 1700), { drivable: true }); });
  const walk = time(100, () => world.route(at('mainGate'), at('rinkDoor'), 'walk')), drive = time(100, () => world.route(at('mainGate'), at('ogeoriDrive'), 'drive'));
  t.diagnostic(`ground ${ground.toFixed(2)} us, nearestRoad ${road.toFixed(2)} us, walk route ${walk.toFixed(0)} us, drive route ${drive.toFixed(0)} us`);
  assert.ok(ground < 50 && walk < 50000 && drive < 50000);
});
