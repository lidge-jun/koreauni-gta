/** The picture and the sound of blows and steps, without a screen: what is spawned, where it goes, and that the lens comes to rest. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { onCue } from '../../src/audio/cues.ts';
import { createEventBus } from '../../src/app/events.ts';
import { CombatFx, VOICES } from '../../src/gameplay/combat_fx.ts';
import type { Bits } from '../../src/gameplay/combat_fx.ts';
import type { Kit } from '../../src/gameplay/kit.ts';
import { settings } from '../../src/ui/settings.ts';

function set(o: { wetness?: number; trees?: { x: number; z: number }[] } = {}) {
  const events = createEventBus((_w, e) => { throw e; }), camera = new PerspectiveCamera(60, 1.6, 0.1, 100), scene = new Scene(), me = { id: 1, vehicle: null, yaw: 0, position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: -7 } }; camera.position.set(0, 1.6, 4); camera.updateMatrixWorld();
  const kit = { s: { events, camera, scene, entities: { playerId: 1, get: (id: number) => (id === 1 ? me : null) }, physics: { character: () => ({ profile: 'foot' }) }, quality: { current: { tier: 'high' } }, environment: { wetness: o.wetness ?? 0, night: 0 }, world: { points: (o.trees ?? []).map((p) => ({ kind: 'tree', position: { ...p, y: 0 } })) } } } as unknown as Kit;
  const fx = new CombatFx(kit), step = (surface: string, speed = 7): void => { events.emit('footstep', { id: 1 as never, surface, speed }); events.flush(); }, run = (n: number, fast = 0, each?: () => void): void => { for (let i = 0; i < n; i++) { fx.tick(1 / 60, fast); each?.(); } }; return { fx, camera, scene, me, step, run, kit };
}
const alive = (fx: CombatFx, b: Bits): number => b.alive(fx.now + 1e-4);

test('a heavier blow makes more of everything, and the ring stands across its way', () => {
  const hit = (power: number) => { const { fx } = set(), cues: string[] = [], off = onCue((c, step) => { cues.push(c + step); }); fx.impact({ at: { x: 0, y: 1.3, z: -1 }, dir: { x: 0, z: -3 }, power, step: 2, sound: 'finish' }, true); off(); return { fx, cues }; };
  const soft = hit(0.34).fx, { fx, cues } = hit(1); assert.ok(alive(fx, fx.sparks) > alive(soft, soft.sparks) * 1.5); assert.ok(alive(fx, fx.stars) >= 5 && alive(soft, soft.stars) <= 3); assert.equal(alive(fx, fx.rings), 1, 'the second follows a moment later'); assert.equal(fx.rings.alive(fx.now + 0.05), 2); assert.deepEqual(cues, ['punch2']); assert.equal(fx.heard.finish, 1);
  const [, axis] = fx.rings.data; assert.ok(Math.abs(axis[2]!) > 0.95 && Math.abs(axis[0]!) < 0.01, 'the axis is the way of the blow'); const [, v] = fx.sparks.data; let ahead = 0, n = 0; for (let i = 0; i < fx.sparks.max; i++) if (v[i * 4 + 3]! > 0) { n++; ahead += v[i * 4 + 2]!; } assert.ok(ahead / n < -2, 'sparks leave with it');
  for (let i = 0; i < 120; i++) fx.tick(1 / 60, 0); for (const b of [fx.sparks, fx.rings, fx.stars]) assert.equal(alive(fx, b), 0, 'gone after two seconds'); for (const q of Object.values(VOICES)) assert.ok(q.level + q.crack < 1.7 && q.s < 0.25);
});
test('the lens goes the way of the blow, tightens, and is back within half a second; the setting for shaking counts', () => {
  const kick = (x: number, z: number): { shift: number; zoom: number; rest: [number, number] } => { const { fx, camera, run } = set(); fx.kick({ x, z }, 1); let shift = 0, zoom = 1; run(6, 0, () => { if (Math.abs(camera.filmOffset) > Math.abs(shift)) shift = camera.filmOffset; zoom = Math.max(zoom, camera.zoom); }); run(40); return { shift, zoom, rest: [camera.filmOffset, camera.zoom] }; };
  const right = kick(1, 0), left = kick(-1, 0), into = kick(0, -1); assert.ok(right.shift > 0.25 && left.shift < -0.25, right.shift + ' and ' + left.shift); assert.ok(Math.abs(into.shift) < 0.2); assert.ok(into.zoom > right.zoom && right.zoom > 1.01 && into.zoom < 1.09, 'a short push: ' + into.zoom); for (const k of [right, left, into]) assert.ok(Math.abs(k.rest[0]) < 0.02 && Math.abs(k.rest[1] - 1) < 0.002, String(k.rest));
  const was = settings.now.shake; settings.set('shake', 0); try { const none = kick(1, 0); assert.equal(none.shift, 0); assert.equal(none.zoom, 1); } finally { settings.set('shake', was); }
  const { camera, run, fx } = set(); run(180, 1); assert.ok(camera.zoom < 0.975 && camera.zoom > 0.96, 'a sprint opens the view a little: ' + camera.zoom); fx.reset(); assert.equal(camera.zoom, 1); assert.equal(camera.filmOffset, 0);
});
test('shoes throw up what they tread on', () => {
  const on = (surface: string, o: Parameters<typeof set>[0] = {}, speed = 7) => { const s = set(o); for (let i = 0; i < 6; i++) { s.step(surface, speed); s.run(1); } const { fx } = s; return { drops: alive(fx, fx.drops), leaves: alive(fx, fx.leaves), puffs: alive(fx, fx.puffs), rings: alive(fx, fx.rings), colour: [...fx.drops.data[2].slice(0, 3)] }; };
  const dry = on('asphalt'), wet = on('asphalt', { wetness: 0.8 }), dirt = on('dirt'), grass = on('grass'), shade = on('sidewalk', { trees: [{ x: 3, z: 1 }] }), room = on('indoor'); assert.ok(dry.puffs > 0 && dry.drops === 0 && dry.leaves === 0); assert.ok(wet.drops > 40 && wet.rings > 0 && wet.puffs === 0, 'splashes'); assert.ok(dirt.drops > 10 && dirt.colour[0]! > dirt.colour[2]!, 'brown clods'); assert.ok(grass.leaves > 0); assert.ok(shade.leaves > 5, 'leaves under a tree'); assert.deepEqual([room.drops, room.leaves, room.puffs], [0, 0, 0]); const walk = on('asphalt', { wetness: 1 }, 1.5); assert.equal(walk.drops, 0, 'only at a run');
});
test('the shaders can be put together, are drawn in one piece each and leave nothing behind', () => {
  const { fx, scene, run } = set(); fx.build(); const root = scene.getObjectByName('combat effects')!; assert.equal(root.children.length, 6); run(700); assert.ok(root.children.every((m) => !m.visible), 'nothing is drawn while nothing flies'); fx.impact({ at: { x: 0, y: 1, z: -1 }, dir: { x: 1, z: 0 }, power: 1, step: 0, sound: 'cross' }, false); run(1); assert.equal(root.children.filter((m) => m.visible).length, 3, 'sparks, rings and stars'); fx.dispose(); assert.equal(scene.children.length, 0);
});
