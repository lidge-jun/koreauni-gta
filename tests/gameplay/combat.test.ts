/** Blows on foot in the real game: the chain of three, tackles, flights, what people make of it, and what the picture and the sound are told. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heroAction } from '../../src/actors/hero_moves.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { EntityKind, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId, EntityState } from '../../src/contracts/entity.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import type { SimPort } from '../../src/contracts/sim.ts';
import { CHAIN, SWEEP, TACKLE } from '../../src/gameplay/combat.ts';
import { Game } from '../../src/gameplay/game.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { harness } from './harness.ts';
import type { Harness } from './harness.ts';
import { content, freeSave } from './support.ts';

const all = content(), quietly = Object.fromEntries(all.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done', step: 0, best: 1 }]));
/** An open and level piece of road, and the way the player looks along it. */
const AT = [-60, -45] as const, YAW = 0.83, F = { x: -Math.sin(YAW), z: -Math.cos(YAW) };
interface Stage { h: Harness; g: Game; me(): Readonly<EntityState>; get(id: EntityId): Readonly<EntityState>; person(ahead: number, side?: number): EntityId; press(...a: string[]): Promise<void>; run(ticks: number, each?: () => void, held?: string[]): Promise<void>; startles: { radius: number }[] }
let slot = 0;
/** luck: what every throw of the dice in the rules comes out as, or null for the real ones. */
async function stage(luck: number | null = null): Promise<Stage> {
  let g!: Game; const startles: Stage['startles'] = [], sim: SimPort = { ...createEmptySim(), currU32: new Uint32Array(4096 * 16), startle(_at, radius) { startles.push({ radius }); }, release(id) { h.s.entities.setAuthority(id, 'sim'); } };
  const h: Harness = await harness({ sim, save: freeSave({ clockMinutes: 780, missions: { opening: { state: 'done', step: 10, best: 1 }, ...quietly }, player: { position: { x: AT[0], y: 0, z: AT[1] }, money: 50000 } }) as SaveV1, module: (s) => ({ name: 'gameplay', async init() { g = new Game(s, content()); if (luck !== null) Object.assign(g, { rng: () => luck }); }, tick: { script: (c) => { g.script(c); }, control: (c) => { g.control(c); }, resolve: (c) => { g.resolve(c); } }, frame: { stream: (c) => { g.camera(c); } }, reset(seed) { g.reset(seed); }, dispose() { g.dispose(); } }) });
  const me = (): Readonly<EntityState> => h.s.entities.get(h.s.entities.playerId)!; await h.api.step(5); await h.api.teleport({ x: AT[0], z: AT[1] }); h.api.look(YAW, -0.1); h.s.input.inject('moveForward', 1, 4); await h.api.step(16);
  return { h, g, me, startles, get: (id) => h.s.entities.get(id)!,
    person(ahead, side = 0) { const p = me().position, x = p.x + F.x * ahead - F.z * side, z = p.z + F.z * ahead + F.x * side, id = makeEntityId(EntityKind.Ped, 1, ++slot); h.s.entities.adopt(id, { archetype: 'studentA', position: { x, y: h.s.world.ground(x, z, p.y + 1)!.y, z }, yaw: YAW }); h.s.physics.addProxy(id, { shape: 'capsule', halfHeight: 0.6, radius: 0.26 }); return id; },
    async press(...a) { for (const k of a) h.s.input.inject(k as never, 1, 1); await h.api.step(1); },
    async run(ticks, each, held = []) { for (let i = 0; i < ticks; i++) { for (const k of held) h.s.input.inject(k as never, 1, 1); await h.api.step(1); each?.(); } } };
}
const gap = (a: Readonly<EntityState>, b: Readonly<EntityState>): number => Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
/** Knocks somebody down with the whole chain. */
async function chain(s: Stage): Promise<void> { for (let k = 0; k < 3; k++) { await s.press('shove'); await s.run(k < 2 ? 14 : 18); } }

test('three presses are three blows: two that stagger and a kick that sends the body flying, turning and down', async (t) => {
  const s = await stage(0.99), id = s.person(1.6), y = s.get(id).position.y, seen: string[] = []; let top = 0, turned = 0, last = 0, from: Readonly<EntityState>['position'] | null = null; const look = (): void => { if (heroAction.move !== 'none' && seen.at(-1) !== heroAction.move) seen.push(heroAction.move); const e = s.get(id); if (e.downedS > 0) { from ??= { ...e.position }; turned += Math.abs(e.yaw - last); top = Math.max(top, e.position.y - y); } last = e.yaw; };
  await s.press('shove'); await s.run(14, look); assert.equal(s.get(id).downedS, 0, 'the first only staggers'); assert.equal(s.get(id).authority, 'script'); await s.press('shove'); await s.run(14, look); assert.equal(s.get(id).downedS, 0); await s.press('shove'); await s.run(90, look);
  assert.deepEqual(seen, ['jab', 'cross', 'kick']); const e = s.get(id), far = Math.hypot(e.position.x - from!.x, e.position.z - from!.z); t.diagnostic('flew ' + far.toFixed(1) + ' m, ' + top.toFixed(2) + ' m high, turned ' + ((turned * 180) / Math.PI).toFixed(0) + ' degrees');
  assert.ok(e.downedS > 0); assert.ok(top > 0.4 && top < 1.6, 'height ' + top); assert.ok(far > 2.5 && far < 9, 'metres ' + far); assert.ok(turned > 2.5, 'radians ' + turned); assert.equal(e.health, 100, 'nobody is hurt'); await s.run(90); assert.equal(s.get(id).downedS, 0, 'and up again'); assert.ok(Math.abs(s.get(id).position.y - s.h.s.world.ground(s.get(id).position.x, s.get(id).position.z, y + 1)!.y) < 0.05, 'on the ground'); assert.equal(s.h.seen('entity.damaged'), 3); assert.deepEqual(s.h.errors, []);
});
test('every blow stands still for 45 to 75 ms, for both of them, and a miss does not', async () => {
  for (const x of [...CHAIN, TACKLE, SWEEP]) assert.ok((x.stop * 1000) / 60 >= 45 && (x.stop * 1000) / 60 <= 75, x.move + ' ' + x.stop);
  const s = await stage(0.99), id = s.person(1.5); await s.press('shove'); let still = 0, both = 0, a = { ...s.me().position }, b = { ...s.get(id).position }; await s.run(24, () => { const p = s.me().position, q = s.get(id).position; if (heroAction.rate === 0) { still++; if (p.x === a.x && p.z === a.z && q.x === b.x && q.z === b.z) both++; } a = { ...p }; b = { ...q }; });
  assert.equal(both, CHAIN[0]!.stop, 'ticks in which neither moved'); assert.equal(still, both + 1, 'the pose stands from the tick of the blow on'); const alone = await stage(0.99); await alone.press('shove'); let held = 0; await alone.run(30, () => { if (heroAction.rate === 0) held++; }); assert.equal(held, 0); assert.equal(alone.h.seen('entity.damaged'), 0); assert.deepEqual([...s.h.errors, ...alone.h.errors], []);
});
test('hammering the key still gives whole blows in order, and a pause starts the chain again', async () => {
  const s = await stage(0.99), seen: string[] = [], look = (): void => { const m = s.g.combat.strike?.move; if (m && (seen.length === 0 || seen.at(-1) !== m)) seen.push(m); }; for (let i = 0; i < 27; i++) { await s.press('shove'); await s.run(2, look); } assert.deepEqual(seen.slice(0, 4), ['jab', 'cross', 'kick', 'jab']);
  await s.run(120); const now = (): string | undefined => s.g.combat.strike?.move; assert.equal(now(), undefined); assert.equal(heroAction.guard, 0, 'hands down'); await s.press('shove'); await s.run(20); await s.run(60); await s.press('shove'); await s.run(1); assert.equal(now(), 'jab');
});
test('a blow turns the body to whoever is meant and steps up to them', async () => {
  const s = await stage(0.99), id = s.person(2.2, 1.1); await s.press('shove'); await s.run(16); assert.equal(s.get(id).authority, 'script', 'reached'); const e = s.get(id).position, p = s.me().position, to = Math.atan2(-(e.x - p.x), -(e.z - p.z)); assert.ok(Math.abs(Math.atan2(Math.sin(to - s.me().yaw), Math.cos(to - s.me().yaw))) < 0.35, 'faces them'); assert.deepEqual(s.h.errors, []);
});
test('whoever is looked at is meant, even behind the back of the body', async () => {
  const s = await stage(0.99), behind = s.person(-1.9), front = s.person(2.6); s.h.api.look(YAW + Math.PI, -0.1); s.h.loop.runFrame(1 / 60, 1); await s.press('shove'); await s.run(20); assert.equal(s.get(behind).authority, 'script'); assert.equal(s.get(front).authority, 'sim'); assert.equal(s.h.seen('entity.damaged'), 1); assert.deepEqual(s.h.errors, []);
});
test('at a sprint the same key puts the shoulder through a group and the run goes on', async () => {
  const s = await stage(0.99), a = s.person(8), b = s.person(8.6, 0.45), aside = s.person(8.3, 2.2), held = ['moveForward', 'sprint']; await s.run(200, undefined, []); let i = 0; while (gap(s.me(), s.get(a)) > 2.6 && i++ < 150) await s.run(1, undefined, held); s.h.s.input.inject('shove', 1, 1); let shown = false; await s.run(34, () => { if (heroAction.move === 'tackle') shown = true; }, held);
  assert.ok(shown); assert.ok(s.get(a).downedS > 0.8 && s.get(b).downedS > 0.8, 'both are down'); assert.equal(s.get(aside).downedS, 0, 'whoever stands aside is left alone'); assert.ok(s.g.body.speed() > 4, 'still running: ' + s.g.body.speed().toFixed(1)); assert.equal(s.h.seen('entity.damaged'), 2, 'each is met once'); assert.deepEqual(s.h.errors, []);
});
test('sliding into somebody takes the legs away without another key', async () => {
  const s = await stage(0.99), id = s.person(9), held = ['moveForward', 'sprint']; let i = 0; while (gap(s.me(), s.get(id)) > 3 && i++ < 200) await s.run(1, undefined, held); let shown = false, top = 0; const y = s.get(id).position.y; await s.run(40, () => { if (heroAction.move === 'sweep') shown = true; top = Math.max(top, s.get(id).position.y - y); }, [...held, 'crouch']); assert.ok(shown); assert.ok(s.get(id).downedS > 0.6); assert.ok(top > 0.15, 'lifted ' + top); assert.equal(s.h.seen('entity.damaged'), 1); assert.deepEqual(s.h.errors, []);
});
test('a wall ends a flight: the body stays on this side of it and lies longer', async () => {
  const s = await stage(0.99), id = s.person(1.5), p = { ...s.me().position }, d = 4.2, w = { x: p.x + F.x * d, y: p.y + 1.5, z: p.z + F.z * d }; s.h.s.physics.addStatic('test wall', { shape: 'box', half: { x: 4, y: 2.5, z: 0.15 } }, w, YAW, 'stone'); await chain(s); const thuds = s.g.combat.fx.heard.slam ?? 0; let far = 0; await s.run(60, () => { const e = s.get(id).position; far = Math.max(far, (e.x - p.x) * F.x + (e.z - p.z) * F.z); });
  assert.ok(far < d, 'got ' + far.toFixed(2) + ' m far'); assert.ok(far > 2.4, 'and nearly to it: ' + far); assert.ok(thuds + (s.g.combat.fx.heard.slam ?? 0) > 0, 'heard'); await s.run(200); assert.equal(s.get(id).downedS, 0); assert.deepEqual(s.h.errors, []);
});
test('back on their feet people run, argue, hit back once or call the guards, and the simulation gets them back', async () => {
  const after = async (luck: number): Promise<Stage & { id: EntityId; mood: string | undefined }> => { const s = await stage(luck), id = s.person(1.6); await chain(s); let i = 0; while (s.get(id).downedS > 0 && i++ < 240) await s.run(1); await s.run(2); return Object.assign(s, { id, mood: s.g.sandbox.reactions.knocked.moods.get(id) }); };
  const flee = await after(0.1); assert.equal(flee.mood, 'flee'); const near = gap(flee.me(), flee.get(flee.id)); await flee.run(90); assert.ok(gap(flee.me(), flee.get(flee.id)) > near + 2, 'ran'); await flee.run(120); assert.equal(flee.get(flee.id).authority, 'sim'); assert.ok(flee.startles.some((q) => q.radius > 5), 'and the simulation knows why');
  const argue = await after(0.5); assert.equal(argue.mood, 'protest'); await argue.run(50); const e = argue.get(argue.id), p = argue.me().position; assert.ok(Math.abs(Math.atan2(Math.sin(Math.atan2(-(p.x - e.position.x), -(p.z - e.position.z)) - e.yaw), Math.cos(Math.atan2(-(p.x - e.position.x), -(p.z - e.position.z)) - e.yaw))) < 0.3, 'looks at the player');
  const brave = await stage(0.5).then(async (s) => { const id = s.person(1.5); await s.press('shove'); let i = 0; while (!s.g.sandbox.reactions.knocked.moods.get(id) && i++ < 120) await s.run(1); return Object.assign(s, { id, mood: s.g.sandbox.reactions.knocked.moods.get(id) }); }), health = brave.me().health; assert.equal(brave.mood, 'brave'); let away = 0; const at = { ...brave.me().position }; await brave.run(110, () => { away = Math.max(away, Math.hypot(brave.me().position.x - at.x, brave.me().position.z - at.z)); }); assert.ok(brave.me().health < health && brave.me().health > health - 6, 'a small bruise: ' + brave.me().health); assert.ok(away > 0.15, 'pushed back ' + away); assert.equal(brave.me().downedS, 0);
  const caller = await after(0.95); assert.equal(caller.mood, 'report'); assert.equal(caller.g.sandbox.reactions.knocked.calls.length, 1); for (const s of [flee, argue, brave, caller]) { await s.run(260); assert.equal(s.get(s.id).authority, 'sim', s.mood); assert.deepEqual(s.h.errors, []); }
});
test('a call brings the guards after a while, unless the caller is stopped in time', async () => {
  const start = async (): Promise<Stage & { id: EntityId }> => { const s = await stage(0.95), id = s.person(1.6); await chain(s); let i = 0; while (s.g.sandbox.reactions.knocked.calls.length === 0 && i++ < 300) await s.run(1); return Object.assign(s, { id }); };
  const s = await start(); assert.equal(s.g.warning.level, 0); await s.run(700); assert.equal(s.g.warning.level, 1, 'points: ' + s.g.warning.points); assert.equal(s.g.sandbox.reactions.knocked.calls.length, 0);
  const q = await start(); q.g.cast.hit(q.id, F, 5, 2, q.h.s.entities.playerId); await q.run(3); assert.equal(q.g.sandbox.reactions.knocked.calls.length, 0, 'hung up'); await q.run(700); assert.equal(q.g.warning.level, 0); assert.deepEqual([...s.h.errors, ...q.h.errors], []);
});
test('bystanders stop and look, the rest is frightened, and people of a mission are left as they were', async () => {
  const s = await stage(0.5), id = s.person(1.6), eyes = [s.person(5, 4), s.person(6, -4), s.person(9, 6)]; await chain(s); assert.equal(eyes.filter((q) => s.get(q).authority === 'script').length, 2, 'two of them'); assert.ok(s.startles.some((q) => q.radius === 8)); assert.ok(s.h.events.some((x) => x.k === 'crowd.startled')); await s.run(400); assert.ok([id, ...eyes].every((q) => s.get(q).authority === 'sim')); assert.deepEqual(s.h.errors, []);
  const m = await stage(0.1), p = m.me().position, a = m.g.cast.add('some mission', 'studentB', p.x + F.x * 1.5, p.z + F.z * 1.5, { yaw: 2, y: p.y + 0.5, lift: 0.1 }), brain = a.brain; await chain(m); assert.ok(m.get(a.id).downedS > 0); await m.run(200); assert.equal(m.g.cast.get(a.id), a); assert.equal(a.brain, brain); assert.deepEqual([a.lift, a.face, a.gaze, a.leadS], [0.1, 2, false, 0]); assert.equal(m.g.sandbox.reactions.knocked.moods.size, 0); assert.ok(!m.h.events.some((x) => x.k === 'crowd.startled')); assert.deepEqual(m.h.errors, []);
});
test('on skates the key is still one push at once', async () => {
  const s = await stage(0.99), id = s.person(1.2); s.h.s.physics.character(s.h.s.entities.playerId)!.setProfile('skate'); await s.press('shove'); await s.run(1); assert.equal(s.get(id).authority, 'script'); assert.equal(s.g.combat.strike, null); assert.equal(heroAction.driven, false); assert.equal(s.get(id).downedS, 0); await s.run(4); await s.press('shove'); await s.run(2); assert.equal(s.h.seen('entity.damaged'), 1, 'one in half a second'); assert.deepEqual(s.h.errors, []);
});
test('a running jump at a low wall and a sprint into a high one are shown and heard', async () => {
  const s = await stage(0.1), p = { ...s.me().position }, put = (name: string, height: number, d: number): void => { s.h.s.physics.addStatic(name, { shape: 'box', half: { x: 3, y: height / 2 + 0.5, z: 0.15 } }, { x: p.x + F.x * d, y: s.h.s.world.ground(p.x + F.x * d, p.z + F.z * d, p.y + 1)!.y + height / 2 - 0.5, z: p.z + F.z * d }, YAW, 'stone'); }, held = ['moveForward', 'sprint'], along = (): number => (s.me().position.x - p.x) * F.x + (s.me().position.z - p.z) * F.z;
  put('low', 0.9, 6); put('high', 3, 15); let i = 0; while (along() < 4.7 && i++ < 200) await s.run(1, undefined, held); s.h.s.input.inject('jump', 1, 1); let hand = 9, u = 0; await s.run(30, () => { if (heroAction.move === 'vault') { u = Math.max(u, heroAction.u); hand = Math.min(hand, Math.abs(heroAction.handY)); } }, held); assert.ok(u > 0.7, 'went over: ' + u); assert.ok(hand < 0.25, 'the hand is on the top'); assert.equal(s.g.combat.fx.heard.hand, 1); assert.ok(along() > 6.4);
  let bumped = false, shift = 0; await s.run(110, () => { if (heroAction.move === 'bump') bumped = true; shift = Math.max(shift, s.h.s.camera.zoom - 1); }, held); assert.ok(bumped); assert.ok((s.g.combat.fx.heard.slam ?? 0) >= 1); assert.ok(shift > 0.02, 'the view jumps: ' + shift); assert.ok(along() < 15); assert.equal(s.me().health, 100); assert.deepEqual(s.h.errors, []);
});
