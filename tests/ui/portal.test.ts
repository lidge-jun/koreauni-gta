import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HudState } from '../../src/contracts/hud.ts';
import type { GroundHit, WorldQuery } from '../../src/contracts/world.ts';
import { doorstep, drape, floorUnder, LIFT, metres, MOST, PortalPlan, PortalView, SEEN_M, settle, TINTS, topOf, write, type Mark } from '../../src/ui/portal.ts';
import type { Guide, Waypoint } from '../../src/ui/waypoint.ts';

type Markers = HudState['markers'];
const hit = (y: number, placeId: string | null = null): GroundHit => ({ y, normal: { x: 0, y: 1, z: 0 }, surface: placeId ? 'indoor' : 'stone', placeId });
/** Ground that rises 1 in 10 to the east. Around x = 100 a building of 20 m stands with a room at 9.5 and a basement at 5. */
const inside = (x: number, z: number): boolean => Math.abs(x - 100) < 10 && Math.abs(z) < 10;
const world = (over: Partial<WorldQuery> = {}): WorldQuery & { asked: number } => {
  const w = { asked: 0, terrainHeight: (x: number) => x / 10, buildingAt: () => null, nearestRoad: () => null, ground(x: number, z: number, from?: number) { w.asked++; if (!inside(x, z)) return from !== undefined && x / 10 > from + 0.5 ? null : hit(x / 10); if (from === undefined) return null; return from + 0.5 >= 9.5 ? hit(9.5, 'hall') : from + 0.5 >= 5 ? hit(5, 'hall') : null; }, ...over };
  return w as unknown as WorldQuery & { asked: number };
};
const mark = (id: string, kind: Markers[number]['kind'], x: number, z = 0): Markers[number] => ({ id, kind, label: id, position: { x, y: 0, z } });
const guide = (target: Waypoint | null = null, route: Guide['route'] = null, version = 1): Pick<Guide, 'target' | 'route' | 'version'> => ({ target, route, version });
const me = { x: 0, y: 0, z: 0 };
const shown = (p: PortalPlan): string[] => p.slots.filter((s) => s.used).map((s) => s.kind + ':' + s.id).sort();

test('tasks, the marked destination and near activities have a portal, the rest has none', () => {
  const p = new PortalPlan(world()), list = [mark('job', 'objective', 200), mark('near', 'activity', SEEN_M - 5), mark('far', 'activity', SEEN_M + 1), mark('store', 'shop', 5), mark('paw', 'tiger', 5), mark('desk', 'kiosk', 5), mark('ward', 'hospital', 5)];
  p.update(0.1, list, guide({ x: 0, z: 90, label: '본관' }), me); assert.deepEqual(shown(p), ['activity:near', 'guide:guide', 'objective:job']); assert.equal(p.goal?.id, 'job');
  p.update(0.1, [], guide({ x: 0, z: 90, label: '본관' }), me); assert.equal(p.goal?.kind, 'guide'); assert.equal(p.goal?.label, '본관');
});
test('a portal is gone in the frame in which its destination is', () => { const p = new PortalPlan(world()); p.update(1, [mark('job', 'objective', 20)], guide({ x: 0, z: 40, label: 'a' }), me); assert.equal(shown(p).length, 2); p.update(0.016, [], guide(), me); assert.deepEqual(shown(p), []); assert.equal(p.goal, null); assert.equal(p.door, null); });
test('two marks on one spot share a portal and the task wins', () => { const p = new PortalPlan(world()); p.update(0.1, [mark('start', 'activity', 21), mark('job', 'objective', 20)], guide({ x: 20, z: 1, label: 'a' }), me); assert.deepEqual(shown(p), ['objective:job']); });
test('nobody is invited into the shadow of the eagle', () => { const p = new PortalPlan(world()); p.update(0.1, [mark('shadow', 'objective', 3)], guide(), me); assert.deepEqual(shown(p), []); });
test('what walks away loses the portal and keeps the arrow', () => {
  const p = new PortalPlan(world()); for (let i = 0; i < 120; i++) p.update(1 / 60, [mark('rival', 'objective', 30 + i * 0.05), mark('job', 'objective', 80)], guide(), me);
  const s = p.slots.find((q) => q.id === 'rival')!; assert.equal(s.place, 0); assert.equal(s.beacon, 0); assert.equal(p.goal?.id, 'job', 'a place comes before something that moves'); assert.equal(p.slots.find((q) => q.id === 'job')!.beacon, 1);
});
test('of many tasks only the nearest has a pillar', () => { const p = new PortalPlan(world()), list = [10, 20, 30, 40, 50].map((x) => mark('duck' + x, 'objective', x)); for (let i = 0; i < 60; i++) p.update(1 / 30, list, guide(), me); assert.deepEqual(p.slots.filter((s) => s.beacon > 0).map((s) => s.id), ['duck10']); });
test('with more marks than portals the task stays and the nearest activities fill the rest', () => {
  const p = new PortalPlan(world()), list = Array.from({ length: 24 }, (_, i) => mark('a' + (23 - i), 'activity', 0, 4 + (23 - i) * 2)); p.update(0.1, [...list, mark('job', 'objective', 300)], guide(), me); const s = shown(p); assert.equal(s.length, MOST); assert.ok(s.includes('objective:job')); for (let i = 0; i < MOST - 1; i++) assert.ok(s.includes('activity:a' + i), 'a' + i);
  p.update(0.1, [...list, mark('job', 'objective', 300)], guide(), me); assert.deepEqual(shown(p), s, 'the same ones a frame later');
});
test('a portal lies on the slope under it, not through it', () => {
  const w = world(), p = new PortalPlan(w); p.update(0.1, [mark('job', 'objective', 20)], guide(), me); const s = p.goal!; assert.equal(s.y, 2); assert.ok(Math.abs(s.rim[0] - 0.16) < 1e-6); assert.ok(Math.abs(s.rim[8] + 0.16) < 1e-6);
  const out = new Float32Array(28); write(s, out, 0); assert.ok(Math.abs(out[1] - 2 - LIFT) < 1e-6); assert.ok(LIFT >= 0.03 && LIFT <= 0.08);
  const edge = new Float32Array(16); drape({ ground: (x) => hit(x > 0 ? -3 : 0) }, 0, 0, 0, 1.6, edge); assert.ok(edge.every((v) => v === 0), 'over a drop the ring stays level');
});
test('on a raised pavement the ring lies on the slabs, and neither a car nor a bench lifts it', () => {
  type Ray = Parameters<typeof topOf>[0]['raycast']; const ray = (y: number, entity: number | null, distance: number): ReturnType<Ray> => ({ point: { x: 0, y, z: 0 }, normal: { x: 0, y: 1, z: 0 }, distance, entity, surface: 'sidewalk' }) as ReturnType<Ray>;
  const slabs = topOf({ raycast: (o) => (o.x > 0 ? ray(0.13, null, 0.21) : ray(0, null, 0.34)) }); assert.equal(slabs(1, 0, 0), 0.13); assert.equal(slabs(-1, 0, 0), 0);
  assert.equal(topOf({ raycast: (_o, _d, _m, ignore) => (ignore === undefined ? ray(0.3, 7, 0.04) : ray(0.13, null, 0.21)) })(0, 0, 0), 0.13, 'looks past the car'); assert.equal(topOf({ raycast: () => ray(0.34, null, 0) })(0, 0, 0), 0, 'starts inside a box'); assert.equal(topOf({ raycast: () => null })(0, 2, 0), 2, 'not streamed in yet');
  const p = new PortalPlan(world({ terrainHeight: () => 0, ground: () => hit(0) }), slabs); p.update(0.1, [mark('job', 'objective', 0.5)], guide(), me); assert.equal(p.goal!.y, 0.13); assert.ok(Math.abs(p.goal!.rim[0]) < 1e-6); assert.ok(Math.abs(p.goal!.rim[8] + 0.13) < 1e-6, 'and steps down to the road');
});
test('inside a building the floor of the player counts, outside the street does', () => {
  const w = world(); assert.deepEqual(floorUnder(w, 100, 0, { x: 95, y: 9.5, z: 0 }, true), { y: 9.5, room: true }); assert.deepEqual(floorUnder(w, 100, 0, { x: 95, y: 5, z: 0 }, true), { y: 5, room: true });
  assert.deepEqual(floorUnder(w, 300, 0, me, false), { y: 30, room: false }, 'far up the hill'); assert.equal(floorUnder(w, 100, 0, me, false).y, 10, 'nothing known: the terrain');
  const p = new PortalPlan(w), list = [mark('job', 'objective', 100)]; p.update(0.3, list, guide(), { x: 95, y: 9.5, z: 0 }); p.update(0.3, list, guide(), { x: 95, y: 9.5, z: 0 }); assert.equal(p.goal!.y, 9.5); p.update(0.3, list, guide(), { x: 95, y: 5, z: 0 }); assert.equal(p.goal!.y, 5, 'the player took the stairs down');
});
test('the middle of a closed building leads to its street', () => {
  const b = {} as ReturnType<WorldQuery['buildingAt']>, end = [{ x: 0, y: 0, z: 0 }, { x: 40, y: 4, z: 2 }], closed = world({ buildingAt: (x: number) => (x > 45 ? b : null) }); assert.deepEqual(doorstep(closed, { x: 60, z: 0, label: '' }, end), { x: 40, z: 2 }); assert.deepEqual(doorstep(closed, { x: 60, z: 0, label: '' }, null), { x: 60, z: 0 }); const road = { point: { x: 44, y: 4.4, z: 1 } } as ReturnType<WorldQuery['nearestRoad']>; assert.deepEqual(doorstep({ ...closed, nearestRoad: () => road }, { x: 60, z: 0, label: '' }, null), { x: 44, z: 1 }, 'no way: the nearest road'); assert.deepEqual(doorstep(closed, { x: 30, z: 0, label: '' }, end), { x: 30, z: 0 });
  assert.deepEqual(doorstep(world({ buildingAt: () => b }), { x: 100, z: 0, label: '' }, [{ x: 92, y: 9.2, z: 0 }]), { x: 100, z: 0 }, 'a room can be entered');
});
test('while nothing changes the ground is asked only now and then', () => { const w = world(), p = new PortalPlan(w), list = [mark('job', 'objective', 20), mark('a', 'activity', 30)]; p.update(0.016, list, guide(), me); w.asked = 0; for (let i = 0; i < 600; i++) p.update(1 / 60, list, guide(), me); assert.ok(w.asked < 250, String(w.asked)); });
test('the sign keeps clear of the corners and waits at the side of a goal out of sight', () => {
  const m: Mark = { x: 0, y: 0, side: 0 }, at = (nx: number, ny: number, behind = false) => ({ ...settle(m, nx, ny, behind, 1920, 1080, 18, 80) }); assert.deepEqual(at(0, 0), { x: 960, y: 540, side: 0 }); assert.equal(at(0, 3).y, 180); assert.equal(at(0.8, 3).y, 288); assert.equal(at(0, -3).y, 810);
  assert.deepEqual([at(1.4, 0).side, at(-1.4, 0).side, at(-0.2, 0, true).side, at(5, 0, true).side], [1, -1, -1, 1]); assert.ok(at(1.4, 0).x + 80 < 1920 && at(-1.4, 0).x - 80 > 0);
});
test('metres are exact on the way and short in the distance', () => { assert.equal(metres(127.6), '128m'); assert.equal(metres(1240), '1.2km'); });
test('four meshes draw every portal, without shadows and without hiding what is behind', () => {
  const v = new PortalView(), p = new PortalPlan(world()); assert.equal(v.group.name, 'portals'); assert.equal(v.group.children.length, 4); assert.equal(new Set(Object.values(TINTS)).size, 3);
  type M = { castShadow: boolean; receiveShadow: boolean; material: { transparent: boolean; depthWrite: boolean; depthTest: boolean; fog: boolean }; geometry: { instanceCount: number } }; const meshes = v.group.children as unknown as M[]; for (const m of meshes) { assert.ok(!m.castShadow && !m.receiveShadow && m.material.transparent && !m.material.depthWrite && m.material.depthTest && !m.material.fog); }
  p.update(0.1, [mark('job', 'objective', 20), mark('a', 'activity', 30)], guide(), me); v.draw(0.016, p.slots, 0, true); assert.ok(v.group.visible); assert.ok(meshes.every((m) => m.geometry.instanceCount === 2));
  for (let i = 0; i < 20; i++) v.draw(0.016, p.slots, 0, false); assert.equal(v.group.visible, false); assert.ok(meshes.every((m) => m.geometry.instanceCount === 0)); v.dispose();
});
