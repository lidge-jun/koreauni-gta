import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InstancedMesh } from 'three/webgpu';
import { POOL } from '../../../src/places/world_impacts/breakables.ts';
import { BULB, GUSH_M, GUSH_S } from '../../../src/places/world_impacts/fx.ts';
import type { PropKind } from '../../../src/places/world_impacts/kinds.ts';
import { prop, ride, street } from './support.ts';
import type { Street } from './support.ts';

const piece = (g: Street) => g.parts.broken.pieces.find((p) => p.thing)!;
/** Drives at a thing 12 m ahead and returns the highest and farthest place it reached. */
async function crash(kind: PropKind, vehicle: string, speed: number, seconds = 3, x = 0.2) {
  const g = await street({ props: [prop(kind, x, -20)] }), id = g.car(vehicle, 0, -20 + 12, speed); let top = 0, far = 0, low = 9; g.run(seconds, () => { ride(g, id)(); const p = piece(g), e = p?.id ? g.s.entities.get(p.id) : null; if (e) { top = Math.max(top, e.position.y); low = Math.min(low, e.position.y); far = Math.max(far, Math.hypot(e.position.x - x, e.position.z + 20)); } });
  return { g, id, top, far, low, speed: Math.hypot(g.s.entities.get(id)!.velocity.x, g.s.entities.get(id)!.velocity.z) };
}

test('a hard blow snaps a street lamp at its foot and it falls flat on the road', async () => {
  const { g, speed } = await crash('lampPost', 'sedan', 14, 5), p = piece(g); assert.equal(p.way, 'topple'); assert.ok(p.landed); assert.ok(Math.abs(p.angle - Math.PI / 2) < 0.05, 'lies at ' + p.angle.toFixed(2)); assert.ok(Math.hypot(p.sx, p.sz) > 0.8, 'the foot tore off and slid ' + Math.hypot(p.sx, p.sz).toFixed(1) + ' m'); assert.ok(speed > 3 && speed < 10, 'the car goes on, slower: ' + speed.toFixed(1)); assert.ok(g.parts.fx.sounds.asked.clang >= 2, 'one sound for the blow, one for the fall'); g.dispose();
});
test('the lamp throws 25 sparks, goes dark, and leaves a stump', async () => {
  const g = await street({ props: [prop('lampPost', 0.2, -20), prop('lampPost', 0.2, -60)] }), id = g.car('sedan', 0, -12, 14); let sparks = 0; g.run(0.75, () => { ride(g, id)(); sparks = Math.max(sparks, g.parts.fx.sparks.motes.alive); }); assert.equal(BULB, 25); assert.equal(sparks, 25); assert.equal(g.city.records[0]!.intensity, 0); assert.equal(g.city.records[1]!.intensity, 130, 'the next lamp burns on');
  assert.equal(g.city.size('lampPost 0 city solid', 0), 0, 'the standing post is not drawn any more'); assert.equal(g.city.size('lampPost 1 shadow city solid', 0), 0); assert.equal(g.city.size('lampPost 0 city solid', 1), 1); g.run(0.5, ride(g, id)); assert.equal(g.parts.stock.meshes.lampPost.count, 1); assert.equal(g.parts.stock.meshes.stump.count, 1); assert.equal(g.parts.fx.sounds.asked.zap, 1); g.dispose();
});
test('a slow car and a scooter do not fell a lamp', async () => {
  for (const [vehicle, speed] of [['sedan', 4], ['scooter', 14]] as const) { const { g, id } = await crash('lampPost', vehicle, speed, 5); assert.equal(g.parts.broken.active, 0); assert.ok(g.s.entities.get(id)!.position.z > -19.5, vehicle + ' is stopped'); assert.equal(g.city.records[0]!.intensity, 130, 'after a flicker it burns as before'); g.dispose(); }
});
test('a pole falls along a wall, never through it, and leans against one where there is no room', async () => {
  const { testWorld } = await import('../../physics/fixture.ts'), fell = async (buildings: { x: number; z: number; w: number; d: number; h: number }[]) => { const g = await street({ props: [prop('lampPost', 0, -20)], world: { ...testWorld({ buildings }), buildingAt: () => null } }); g.parts.broken.break(g.thing('lampPost'), 0, -1, 12, 1500, null); g.run(5); const p = piece(g), reach = Math.sin(p.angle) * 7.9, r = { landed: p.landed, holds: p.holds, ahead: -p.dz * reach, side: Math.abs(p.dx) * reach }; g.dispose(); return r; };
  const wall = await fell([{ x: 0, z: -30, w: 80, d: 14, h: 15 }]); assert.ok(wall.landed && !wall.holds, 'one wall ahead leaves room at its side'); assert.ok(wall.ahead < 3.2, 'its top ends ' + wall.ahead.toFixed(1) + ' m ahead, the wall is 3 m away'); assert.ok(wall.side > 6);
  const nook = await fell([{ x: 0, z: -30, w: 80, d: 14, h: 15 }, { x: -8, z: -18, w: 10, d: 30, h: 15 }, { x: 8, z: -18, w: 10, d: 30, h: 15 }]); assert.ok(nook.landed && nook.holds, 'it leans'); assert.ok(nook.ahead < 3.4 && nook.side < 3.4, 'inside the nook: ' + nook.ahead.toFixed(1) + ', ' + nook.side.toFixed(1));
});
test('signs and bollards bend after a light blow and fly after a hard one', async () => {
  for (const [kind, soft, hard] of [['roadSign', 3, 12], ['bollard', 4.5, 14]] as const) {
    const a = await crash(kind, 'sedan', soft, 6), p = piece(a.g); assert.equal(p.way, 'topple'); assert.ok(p.holds && p.angle > 0.4 && p.angle < 1.3, kind + ' bent to ' + p.angle.toFixed(2)); assert.equal(p.sx, 0, 'its foot holds'); a.g.dispose();
    const b = await crash(kind, 'sedan', hard); assert.equal(piece(b.g).way, 'fly'); assert.ok(b.top > 1.5, kind + ' rises to ' + b.top.toFixed(1)); assert.ok(b.far > 8, kind + ' lands ' + b.far.toFixed(1) + ' m away'); assert.equal(b.g.physics.stats.rescued, 0); b.g.dispose();
  }
});
test('cones, boards, chairs and tables are swept away and stay above the road', async () => {
  for (const [kind, vehicle, speed] of [['cone', 'sedan', 12], ['aBoard', 'scooter', 9], ['chair', 'sedan', 20], ['table', 'bus', 9], ['trashBin', 'sedan', 12], ['litterBin', 'sedan', 12]] as const) { const r = await crash(kind, vehicle, speed); assert.ok(r.far > 5, kind + ' went ' + r.far.toFixed(1) + ' m'); assert.ok(r.low > 0.03, kind + ' sank to ' + r.low.toFixed(2)); assert.ok(r.speed > speed * 0.55, vehicle + ' keeps ' + r.speed.toFixed(1)); assert.equal(r.g.physics.stats.rescued, 0); r.g.dispose(); }
});
test('a bin scatters cans, cups and bags', async () => {
  const { g } = await crash('trashBin', 'sedan', 12, 1.4); const n = g.parts.fx.litterBits.map((b) => b.motes.alive); assert.equal(n.reduce((a, b) => a + b, 0), 12); assert.ok(n.every((k) => k > 0), n.join()); assert.equal(g.parts.fx.sounds.asked.cans, 1); const m = g.parts.fx.litterBits[0]!.motes; assert.ok(Math.hypot(m.p[0]! - m.p[3]!, m.p[2]! - m.p[5]!) > 0.3, 'they spread'); g.dispose();
});
test('a hydrant breaks off and a jet stands five metres high for twelve seconds', async () => {
  const g = await street({ props: [prop('hydrant', 0.2, -20)] }), id = g.car('sedan', 0, -8, 12); let since = -1, highest = 0, most = 0, end = 0; g.run(15.5, () => { ride(g, id)(); const { motes } = g.parts.fx.drops, on = g.parts.fx.gushes.some((q) => q.on); if (on && since < 0) since = g.ticks; if (on) end = g.ticks; most = Math.max(most, motes.alive); for (let i = 0; i < motes.max; i++) if (motes.age[i]! < motes.life[i]!) highest = Math.max(highest, motes.p[i * 3 + 1]!); });
  assert.equal(GUSH_S, 12); assert.equal(GUSH_M, 5); assert.ok(since > 0); assert.ok(Math.abs((end - since) / 60 - 12) < 0.1, 'ran ' + ((end - since) / 60).toFixed(2) + ' s'); assert.ok(highest > 4.4 && highest < 5.6, 'highest drop ' + highest.toFixed(2)); assert.ok(most > 300, most + ' drops'); assert.equal(g.parts.fx.drops.motes.alive, 0, 'dry at the end'); assert.equal(g.parts.fx.sounds.asked.jet, 1); assert.equal(g.parts.stock.meshes.flange.count, 1);
  const e = g.s.entities.get(piece(g).id!)!; assert.ok(Math.abs(e.position.x) > 1.5 || e.position.z > g.s.entities.get(id)!.position.z, 'it does not ride on the bonnet'); g.dispose();
});
test('a runner knocks a chair and a menu board over', async () => {
  const g = await street({ props: [prop('chair', 0, -6), prop('aBoard', 0.1, -9)] }); g.walk(0, 0, 0, -1); g.run(2.4); assert.equal(g.parts.broken.active, 2); for (const p of g.parts.broken.pieces) if (p.thing) { const e = g.s.entities.get(p.id!)!; assert.ok(Math.abs(e.pitch) + Math.abs(e.roll) > 0.6 || Math.abs(e.position.z - p.thing.z) > 1.5, p.thing.kind + ' stands where it was'); } assert.ok(g.s.entities.get(g.me())!.position.z < -10, 'and runs on'); g.dispose();
});
test('a shove sends the thing in front of the player off, nothing behind him', async () => {
  const g = await street({ props: [prop('chair', 0, -1.2), prop('cone', 0, 1.2)] }); g.run(0.2); g.shove.now = true; g.run(1 / 60); g.shove.now = false; assert.equal(g.thing('chair').state, 'broken'); assert.equal(g.thing('cone').state, 'up'); g.dispose();
});
test('utility poles and signal masts never give way', async () => { for (const kind of ['pole', 'mast'] as const) { const { g, id } = await crash(kind, 'sedan', 20); assert.equal(g.parts.broken.active, 0); assert.ok(g.s.entities.get(id)!.position.z > -19); g.dispose(); } });
test('without the hook in the city, things inside chunk meshes stay firm and visible', async () => {
  const run = async (hook: boolean) => { const g = await street({ hook, props: [prop('bollard', 0.2, -20), prop('campusLamp', 0.2, -40)] }), id = g.car('sedan', 0, -8, 14); g.run(3, ride(g, id)); return { g, z: g.s.entities.get(id)!.position.z }; };
  const a = await run(false); assert.equal(a.g.parts.broken.active, 0); assert.ok(a.z > -19.5); a.g.dispose(); const b = await run(true), c = b.g.s.scene.userData.cityCleared as { places: { x: number; y: number; z: number; w: number }[]; count: { value: number } }; assert.ok(b.g.parts.broken.active >= 1); assert.equal(c.count.value, b.g.parts.broken.active); assert.ok(c.places.slice(0, c.count.value).some((p) => p.x === 0.2 && p.y === -20 && p.z === 0.12)); b.g.dispose();
});
test('no more than 24 pieces exist, and the places of older ones stay empty', async () => {
  const g = await street({ props: Array.from({ length: 40 }, (_, i) => prop('cone', (i % 8) * 1.5 - 5, -10 - Math.floor(i / 8) * 1.5)) }); assert.equal(POOL, 24); let most = 0; for (const t of g.parts.things) { g.parts.broken.break(t, 0, -1, 4, 1500, null); g.run(1 / 60); most = Math.max(most, g.parts.broken.active); }
  assert.equal(most, 24); assert.equal(g.parts.broken.active, 24); assert.equal(g.parts.things.filter((t) => t.state === 'gone').length, 16); assert.equal(g.physics.stats.bodies <= 24 + 2, true, g.physics.stats.bodies + ' bodies'); assert.equal(g.parts.stock.meshes.cone.count, 24); g.dispose();
});
test('things come back after sixty seconds, but only out of sight', async () => {
  const g = await street({ props: [prop('lampPost', 0, -30), prop('cone', 2, -30)] }), look = (z: number): void => { g.s.camera.position.set(0, 3, 12); g.s.camera.lookAt(0, 1, z); g.s.camera.updateMatrixWorld(); }; for (const t of g.parts.things) g.parts.broken.break(t, 0, -1, 10, 1500, null);
  look(-30); g.run(62); assert.deepEqual(g.parts.things.map((t) => t.state), ['broken', 'broken'], 'nothing jumps back while somebody looks'); assert.equal(g.city.records[0]!.intensity, 0); look(60); g.run(0.5); assert.deepEqual(g.parts.things.map((t) => t.state), ['up', 'up']); assert.equal(g.parts.broken.active, 0); assert.equal(g.city.records[0]!.intensity, 130); assert.equal(g.city.size('lampPost 0 city solid', 0), 1); assert.ok(g.thing('lampPost').held, 'and it is solid again'); g.dispose();
  const h = await street({ props: [prop('cone', 2, -30)] }); h.s.camera.lookAt(0, 1, 60); h.s.camera.updateMatrixWorld(); h.parts.broken.break(h.thing('cone'), 0, -1, 10, 1500, null); h.run(55); assert.equal(h.thing('cone').state, 'broken', 'not before'); h.dispose();
});
test('leaving the area puts everything back at once', async () => {
  const g = await street({ props: [prop('cone', 2, -10)] }); g.parts.broken.break(g.thing('cone'), 0, -1, 10, 1500, null); g.run(2); assert.equal(g.thing('cone').state, 'broken'); g.walk(0, 190, 0, 0); g.run(0.6); assert.equal(g.thing('cone').state, 'up'); g.dispose();
});
test('a blow is reported once, with the speed the vehicle lost', async () => {
  const { g, id } = await crash('lampPost', 'sedan', 14, 1.5), hits = g.hits(); assert.equal(hits.length, 1); assert.equal(hits[0]!.vehicle, id); assert.equal(hits[0]!.other, null); assert.ok(hits[0]!.impulse > 4000 && hits[0]!.impulse < 9000); assert.ok(g.log.some((l) => l.k === 'crowd.startled')); g.dispose();
});
test('colliders follow the player and none are left behind', async () => {
  const props = Array.from({ length: 30 }, (_, i) => prop('lampPost', 3, -i * 12 + 180)), g = await street({ props }); g.run(0.2); const near = g.parts.solids.count; assert.ok(near > 5 && near < 20, near + ' of 30'); g.walk(3.8, -150, 0, 0); g.run(0.2); assert.ok(g.parts.solids.count < 20 && g.physics.stats.statics === g.parts.solids.count); g.s.physics.character(g.me())!.teleport({ x: 180, y: 0.05, z: 180 }, 0); g.run(0.2); assert.equal(g.physics.stats.statics, 0); g.dispose();
});
test('after hundreds of crashes nothing has grown, and dispose leaves nothing', async () => {
  const kinds: PropKind[] = ['cone', 'roadSign', 'trashBin', 'chair', 'lampPost', 'hydrant', 'bollard', 'aBoard'], g = await street({ props: kinds.map((k, i) => prop(k, i * 3 - 10, -12)) }), meshes = (): string => { const l: string[] = []; g.s.scene.traverse((o) => { l.push(o.name + ':' + ((o as InstancedMesh).instanceMatrix?.array.length ?? 0)); }); return l.join(); }, entities = (): number => { const out: never[] = []; return g.s.entities.query(0, 0, 500, [1, 2, 3, 4, 5, 6, 7, 8], out); };
  const round = (): void => { for (const t of g.parts.things) g.parts.broken.break(t, 0, -1, 9, 1500, null); g.run(0.25); g.reset(); g.run(2 / 60); }; round(); const scene = meshes(), bodies = g.physics.stats.bodies, statics = g.physics.stats.statics, alive = entities(); for (let i = 0; i < 40; i++) round();
  assert.equal(meshes(), scene); assert.equal(g.physics.stats.bodies, bodies); assert.equal(g.physics.stats.statics, statics); assert.equal(entities(), alive); assert.equal(alive, 1); assert.equal(g.parts.broken.away.length, 0); const before = g.s.scene.children.map((c) => c.name); g.dispose(); assert.ok(before.includes('world_impacts')); assert.deepEqual(g.s.scene.children.map((c) => c.name), ['city']);
});
