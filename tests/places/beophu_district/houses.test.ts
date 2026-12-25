/** The cafe and the diner with the game's own physics on the real map, and the loading of their models. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { BoxGeometry, BufferAttribute, Group, Mesh, MeshStandardMaterial, Texture } from 'three/webgpu';
import type { Services } from '../../../src/contracts/loop.ts';
import type { BuildingInfo, WorldQuery } from '../../../src/contracts/world.ts';
import { settle, solidOf } from '../../../src/places/beophu_district/ground.ts';
import { createHouse, HOUSES } from '../../../src/places/beophu_district/houses.ts';
import type { House } from '../../../src/places/beophu_district/houses.ts';
import type { Materials } from '../../../src/places/beophu_district/materials.ts';
import { STANDS } from '../../../src/places/beophu_district/sites.ts';
import { loadWorld } from '../../city/helpers.ts';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';

const real = loadWorld(), ours = new Set<string>(HOUSES.map((h) => h.building)), buildings = real.buildings.map((b): BuildingInfo => (ours.has(b.id) ? { ...b, owner: 'place' } : b)), world: WorldQuery = { ...real, buildings, building: (id) => buildings.find((b) => b.id === id) ?? null };
const cafe = HOUSES.find((h) => h.key === 'cafe')!, diner = HOUSES.find((h) => h.key === 'diner')!, noLight = {} as Materials;
/** Point of the front wall's frame: u along the wall from its left end, w out into the lane. Read from the floor of the hall. */
const at = (h: House, u: number, w: number): [number, number] => { const r = h.floors.find((f) => f.id === 'hall')!.ring as [number, number][], [a, b] = r as [[number, number], [number, number]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), rx = (b[0] - a[0]) / l, rz = (b[1] - a[1]) / l, back = h.key === 'cafe' ? a : r.at(-1)!, front = h.key === 'cafe' ? r.at(-1)! : a, d = Math.hypot(front[0] - back[0], front[1] - back[1]), nx = (front[0] - back[0]) / d, nz = (front[1] - back[1]) / d, u0 = h.key === 'cafe' ? 0.2 : 4.4; return [front[0] + rx * (u - u0) + nx * (w + 0.05), front[1] + rz * (u - u0) + nz * (w + 0.05)]; };
let r: Rig, me: ReturnType<Rig['physics']['createCharacter']>;
before(async () => {
  r = await rig(world); const s = { ...r.services, physics: r.physics, assets: { load: async (id: string) => { const b = readFileSync(new URL('../../../public/assets/landmarks/beophu_district/' + id.split('.')[1] + '.bin', import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } } } as unknown as Services;
  for (const h of HOUSES) { const live = createHouse(s, noLight, h); await live.addCollision(); for (const f of live.place.floors!) world.registerFloor(live.place.id, f); }
  for (const q of STANDS) { const p = settle((x, z) => world.terrainHeight(x, z), q), b = solidOf(p); if (b) r.physics.addStatic('stands', { shape: 'box', half: b.half }, b.at, q.turn, 'stone'); } me = r.physics.createCharacter(r.entities.playerId, { x: 0, y: 60, z: 0 }, 0);
});
after(() => { r.dispose(); });
const here = (): { x: number; y: number; z: number } => r.entities.get(r.entities.playerId)!.position;
function walk(h: House, points: readonly (readonly [number, number])[], y?: number): { left: number; jump: number; y: number; reached: number } {
  const [x0, z0] = at(h, ...points[0]!); me.teleport({ x: x0, y: (y ?? world.terrainHeight(x0, z0)) + 0.08, z: z0 }, 0); me.setInput(STILL); r.step(20); let last = here().y, jump = 0, reached = 0;
  for (const q of points.slice(1)) { const [x, z] = at(h, ...q); let ok = false; for (let i = 0; i < 700; i++) { const p = here(), dx = x - p.x, dz = z - p.z, l = Math.hypot(dx, dz); if (l < 0.15) { ok = true; break; } const v = Math.min(1, l / 0.6) / l; me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step(); jump = Math.max(jump, Math.abs(here().y - last)); last = here().y; } if (!ok) break; reached++; }
  me.setInput(STILL); r.step(20); const p = here(), [x, z] = at(h, ...points.at(-1)!); return { left: Math.hypot(p.x - x, p.z - z), jump, y: p.y, reached };
}
const IN: Record<string, readonly (readonly [number, number])[]> = { cafe: [[6.4, 5.4], [6.4, 3.2], [6.4, 1.2], [6.4, -1.2], [6.6, -4.4], [8.6, -5.5]], diner: [[14.6, 0.6], [13.0, -1.05], [11.6, -2.4], [10.4, -4.8], [10.4, -6.8]] };
const ray = (h: House, a: readonly [number, number, number], b: readonly [number, number, number]): number | null => { const y0 = h.origin[1]!, [ax, az] = at(h, a[0], a[2]), [bx, bz] = at(h, b[0], b[2]), l = Math.hypot(bx - ax, b[1] - a[1], bz - az); return r.physics.raycast({ x: ax, y: y0 + a[1], z: az }, { x: (bx - ax) / l, y: (b[1] - a[1]) / l, z: (bz - az) / l }, l)?.distance ?? null; };

for (const h of [cafe, diner]) test(h.label + ': straight in from the lane to the counter and out again, without a jump', () => {
  const path = IN[h.key]!, a = walk(h, path); assert.ok(a.left < 0.3, 'got ' + a.reached + ' of ' + (path.length - 1) + ' points far, ' + a.left.toFixed(2) + ' m left'); assert.ok(a.jump < 0.3, 'a step of ' + a.jump.toFixed(2)); assert.ok(Math.abs(a.y - h.origin[1]!) < 0.06, 'stands ' + (a.y - h.origin[1]!).toFixed(3) + ' m off the floor');
  const b = walk(h, [...path].reverse(), h.origin[1]!); assert.ok(b.left < 0.3, 'back out: ' + b.reached + ' points, ' + b.left.toFixed(2) + ' m left'); assert.ok(b.jump < 0.3);
});
test('the door openings are at least 1.8 m wide, and the glass beside them holds', () => {
  for (const u of [5.55, 6.4, 7.25]) assert.equal(ray(cafe, [u, 1, 1], [u, 1, -1]), null, 'cafe door at ' + u); for (const u of [3, 9.6]) assert.ok(ray(cafe, [u, 1, 0.9], [u, 1, -1]) !== null, 'cafe glass at ' + u);
  // Across the cut corner, at right angles to it.
  const across = (t: number): number | null => { const m = [12.475 + t * 0.714, -1.595 - t * 0.7] as const, n = [0.7, 0.714] as const; return ray(diner, [m[0] + n[0], 1, m[1] + n[1]], [m[0] - n[0], 1, m[1] - n[1]]); }; for (const t of [-0.92, 0, 0.92]) assert.equal(across(t), null, 'diner door at ' + t); for (const t of [-1.6, 1.6]) assert.ok(across(t) !== null, 'diner glass at ' + t);
});
test('walls, counters and tables hold, and the ceiling lies above the head', () => {
  assert.ok(ray(cafe, [1, 1, -8], [-1, 1, -8]) !== null, 'side wall of the cafe'); assert.ok(ray(diner, [9, 1, -10], [9, 1, -12.5]) !== null, 'back wall of the diner'); assert.ok(ray(diner, [8, 0.6, -7], [8, 0.6, -9]) !== null, 'counter of the diner'); for (const [h, u, w] of [[cafe, 6.4, -4], [diner, 10.4, -4.8]] as const) { const d = ray(h, [u, 1, w], [u, 6, w]); assert.ok(d !== null && d > 1.4 && d < 3, h.key + ' ceiling ' + d); }
});
test('floors are registered inside the houses with an indoor surface and the height people stand on', () => { for (const h of HOUSES) { const [x, z] = at(h, IN[h.key]!.at(-1)![0], IN[h.key]!.at(-1)![1]), g = world.ground(x, z, h.origin[1]! + 0.1)!; assert.equal(g.placeId, h.id); assert.equal(g.surface, 'indoor'); assert.ok(Math.abs(g.y - h.origin[1]!) < 0.01); for (const f of h.floors) assert.ok(f.ceilingY > f.y + 2.4, h.id + ' ' + f.id); } });
test('doors and counters are marked where people can stand', () => { for (const h of HOUSES) { for (const k of ['door', 'counter']) assert.ok(h.anchors.some((a) => a.id === k), h.id + ' ' + k); for (const a of h.anchors) { const [x, y, z] = a.position as [number, number, number]; assert.ok(Math.abs((world.ground(x, z, y + 0.2)?.y ?? -99) - y) < 0.12, h.id + '.' + a.id); } } });

/** Models with stand-ins, because Node cannot unpack the real ones. */
function stage(h: House, broken = '') {
  const loads: string[] = [], released: string[] = [], scene = new Group(), model = (): Group => { const g = new Group(); for (const n of ['base', 'detail', 'rooms', 'leaf_left', 'leaf_right']) { const b = new BoxGeometry(), c = b.getAttribute('position').count, node = new Group(); node.name = n; b.setAttribute('color', new BufferAttribute(new Float32Array(c * 4).fill(1), 4)); b.setAttribute('_wear', new BufferAttribute(new Float32Array(c * 4), 4)); b.setAttribute('_surface', new BufferAttribute(new Float32Array(c), 1)); node.add(new Mesh(b, new MeshStandardMaterial({ name: 'solid' }))); g.add(node); } return g; };
  const s = { scene, assets: { load: async (id: string) => { loads.push(id); if (id.endsWith(broken) && broken) throw new Error('no such file'); return { scene: model() }; }, release: (id: string) => released.push(id) }, physics: { addStatic() {}, removeOwner() {} } } as unknown as Services;
  const live = createHouse(s, { light: async () => new Texture(), dropLight() {}, street: () => new MeshStandardMaterial(), room: () => new MeshStandardMaterial() } as unknown as Materials, h), wait = async (): Promise<void> => { for (let i = 0; i < 8; i++) await new Promise((e) => setTimeout(e, 1)); }; return { live, loads, released, scene, wait };
}
test('the plain house stands in the distance, the full one nearby, and the files go again', async () => {
  const g = stage(diner), [x, z] = diner.ring[0] as [number, number]; g.live.update(x + 500, z); await g.wait(); g.live.update(x + 500, z); assert.deepEqual(g.live.state().shown, ['far']); g.live.update(x, z); assert.deepEqual(g.live.state().shown, ['far'], 'gone before the full house is there'); await g.wait(); g.live.update(x, z); assert.deepEqual(g.live.state().shown.sort(), ['rooms', 'shell']);
  g.live.update(x + 500, z); assert.deepEqual(g.live.state().loaded, ['far']); assert.equal(g.released.length, 2); g.live.dispose(); assert.equal(g.scene.children.length, 0); assert.equal(g.released.length, g.loads.length);
});
test('the sliding door opens for somebody before it and closes behind them', async () => { const g = stage(diner), [x, z] = diner.door!.at as [number, number]; g.live.update(x, z); await g.wait(); for (let i = 0; i < 90; i++) g.live.animate([{ x: x + 1, z }], 1 / 60); assert.equal(g.live.state().slide, 1); for (let i = 0; i < 90; i++) g.live.animate([], 1 / 60); assert.equal(g.live.state().slide, 0); g.live.dispose(); });
test('a missing file is reported while the plain house stays', async () => { const g = stage(cafe, 'cafe_rooms'), [x, z] = cafe.ring[0] as [number, number]; g.live.update(x, z); await g.wait(); assert.throws(() => g.live.update(x, z), /cafe_rooms did not load/); assert.deepEqual(g.live.state().shown, ['far']); g.live.dispose(); });
