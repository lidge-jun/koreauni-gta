/** Where things stand: on the ground, off the roads, clear of the hospital model, with room to walk. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drape } from '../../../src/places/hospital_district/drape.ts';
import { GROUND } from '../../../src/places/hospital_district/generated/district.ts';
import { contacts, groundAt, seat, turned } from '../../../src/places/hospital_district/seat.ts';
import { game, hospitalRing, inside, KINDS, placed, PROPS, ramp, site, SITES, toSegment, world } from './support.ts';
import type { P2 } from './support.ts';

const outline = (q: (typeof PROPS)[number]): P2[] => { const [w, d] = KINDS[q.kind]!.foot as [number, number]; return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => turned(q, x!, z!)); };
test('every thing stands exactly on the ground of the running game', () => {
  for (const q of PROPS) {
    const k = KINDS[q.kind]!, y = seat(world, q, k, ramp), under = contacts(q, k).map(([x, z]) => groundAt(world, x, z, ramp)), here = world.ground(q.x, q.z, world.terrainHeight(q.x, q.z) + 3.4)!.y;
    if (k.seat === 'centre') { if (ramp(q.x, q.z) === null) assert.equal(y, here, q.kind); else assert.ok(Math.abs(y - here) < 0.25, q.kind + ' on the ramp ' + (y - here)); }
    // Nothing sinks: the foot point is the highest ground below. Nothing floats: slabs and posts reach 0.8 m further down.
    else { assert.equal(y, Math.max(...under), q.kind); assert.ok(y - Math.min(...under) < 0.75, q.kind + ' at ' + q.x + ', ' + q.z + ' would show ' + (y - Math.min(...under)).toFixed(2) + ' m of its slab'); }
  }
});
test('nothing loose stands on a carriageway, and walkways keep 1.8 metres', () => {
  for (const q of PROPS) {
    if (q.kind === 'er_arch') { // It spans the drive: its two feet stand beside the lane.
      for (const x of [-5, 5]) { const p = turned(q, x, 0); for (const r of world.roads) if (r.kind === 'service') for (let i = 1; i < r.points.length; i++) assert.ok(toSegment(p, [r.points[i - 1]!.x, r.points[i - 1]!.z], [r.points[i]!.x, r.points[i]!.z]) > r.width / 2 + 0.36, 'foot of the arch on ' + r.id); } continue;
    }
    const [w, d] = KINDS[q.kind]!.foot as [number, number], points: P2[] = []; for (let i = -4; i <= 4; i++) for (let j = -2; j <= 2; j++) points.push(turned(q, (i / 4) * w, (j / 2) * d));
    for (const r of world.roads) {
      if (r.tunnel || !r.points.some((p) => Math.hypot(p.x - q.x, p.z - q.z) < 40)) continue; const walk = ['footway', 'sidewalk', 'crossing', 'steps', 'pedestrian'].includes(r.kind), need = walk ? 0.9 : r.width / 2;
      for (let i = 1; i < r.points.length; i++) { const a = r.points[i - 1]!, b = r.points[i]!; for (const p of points) assert.ok(toSegment(p, [a.x, a.z], [b.x, b.z]) >= need, q.kind + ' at ' + q.x + ', ' + q.z + ' stands on ' + r.kind + ' ' + r.id); }
    }
  }
});
test('things do not stand in each other', () => { for (let i = 0; i < PROPS.length; i++) for (let j = 0; j < i; j++) { const a = PROPS[i]!, b = PROPS[j]!; if (Math.hypot(a.x - b.x, a.z - b.z) > 9) continue; const ra = outline(a), rb = outline(b); if (a.kind === 'er_arch' || b.kind === 'er_arch') continue; for (const [r, s] of [[ra, rb], [rb, ra]] as const) for (const p of r) assert.ok(!inside(p[0], p[1], s), a.kind + ' and ' + b.kind + ' at ' + a.x + ', ' + a.z); } });
test('the existing hospital keeps its ground: walls, forecourt, lobby and anchors', () => {
  const kept = placed.floors.filter((f) => ['forecourt', 'lobby'].includes(f.id)).map((f) => f.ring);
  for (const s of SITES) {
    const [x0, x1, z0, z1] = s.footprint as [number, number, number, number], body = s.id === 'atrium' ? [-17.7, 18.6, -20, 5.2] as const : [x0, x1, z0, z1] as const;
    for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) { const [x, z] = game(s, body[0] + ((body[1] - body[0]) * i) / 20, body[2] + ((body[3] - body[2]) * j) / 20); if (s.id === 'walks') continue; assert.ok(!inside(x, z, hospitalRing), s.id + ' stands in the hospital at ' + x.toFixed(1) + ', ' + z.toFixed(1)); for (const r of kept) assert.ok(!inside(x, z, r), s.id); }
    for (const f of s.floors) for (const [x, z] of f.ring) assert.ok(!inside(...game(s, x!, z!), hospitalRing), s.id + ' ' + f.id);
  }
  for (const q of PROPS) for (const p of outline(q)) { assert.ok(!inside(p[0], p[1], hospitalRing), q.kind); for (const r of kept) assert.ok(!inside(p[0], p[1], r), q.kind + ' blocks the forecourt'); }
  for (const a of placed.anchors) for (const q of PROPS) assert.ok(Math.hypot(q.x - a.position.x, q.z - a.position.z) > 3, q.kind + ' stands at ' + a.id);
});
test('houses do not stand in other houses or on roads', () => {
  const own = new Set(SITES.flatMap((s) => s.buildings));
  const hall = site('atrium'); for (let i = 0; i <= 34; i++) for (let j = 0; j <= 20; j++) { const [x, z] = game(hall, i - 17, -j); assert.equal(world.buildingAt(x, z), null, 'the hall meets a building'); const r = world.nearestRoad(x, z, { drivable: true, maxDistance: 20 }); assert.ok(!r || r.distance > r.width / 2, 'the hall stands on a road'); }
  for (const s of SITES) for (const id of s.buildings) assert.ok(own.has(id) && world.building(id as never));
});
test('ground floors lie above the terrain below them, so no lawn comes up through a room', () => {
  for (const s of SITES.filter((q) => q.light)) for (const f of s.floors) { if (f.y !== 0 || f.ceilingY > 100) continue; const xs = f.ring.map((p) => p[0]!), zs = f.ring.map((p) => p[1]!); for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.5) for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.5) assert.ok(world.terrainHeight(...game(s, x, z)) < s.origin[1]! + f.y + 1e-3, s.id + ' ' + f.id); }
});
test('paving follows the terrain to the millimetre and faces up', () => {
  const o = [-600, 0, 100], d = drape(world, GROUND.filter((g) => g.slot === 'paver'), o); assert.ok(d.index.length / 3 > 100);
  for (let i = 0; i < d.position.length; i += 3) { const lift = d.position[i + 1]! - world.terrainHeight(d.position[i]! + o[0]!, d.position[i + 2]! + o[2]!); assert.ok(lift > 0.019 && lift < 0.0225, 'lift ' + lift); }
  for (let i = 0; i < d.index.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => d.index[i + k]! * 3) as [number, number, number], P = d.position; assert.ok((P[b + 2]! - P[a + 2]!) * (P[c]! - P[a]!) - (P[b]! - P[a]!) * (P[c + 2]! - P[a + 2]!) > -1e-9); }
});
test('lettering on the drive lies on the ramp of the hospital', () => { const g = GROUND.find((q) => q.sign === 'g_er')!, d = drape(world, [g], [0, 0, 0], (x, z) => ramp(x, z) ?? -Infinity); let on = 0; for (let i = 0; i < d.position.length; i += 3) { const y = ramp(d.position[i]!, d.position[i + 2]!); if (y !== null) { on++; assert.ok(d.position[i + 1]! >= y + 0.03); } } assert.ok(on > 8); });
