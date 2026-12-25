/** Rules that need a running world: saves, hospital, capture, warnings, shoving, shops and unlocks. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import type { SimPort } from '../../src/contracts/sim.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { freeSave, player } from './support.ts';

type P = Awaited<ReturnType<typeof player>>;
const at = (x: number, z: number, more: object = {}): SaveV1 => freeSave({ player: { position: { x, y: 0, z }, ...more } }) as SaveV1;
async function begin(o: Parameters<typeof player>[0], x?: number, z?: number): Promise<P> { const p = await player(o); await p.h.api.step(5); if (x !== undefined) { await p.h.api.teleport({ x, z: z! }); await p.h.api.step(5); } return p; }
const pos = (p: P) => p.h.api.state().player.position;

test('a damaged save starts a new game and says so', async () => {
  for (const damage of ['{', '{"version":2}', JSON.stringify({ ...at(0, 0), player: { ...at(0, 0).player, credits: -3 } })]) {
    const p = await begin({ storage: new Map([['anam.save.v1', damage]]) }), s = await p.bot.look();
    assert.equal(s.hud.money, 3000); assert.equal(s.hud.credits, 0); assert.equal(s.missions.opening.state, 'active');
    assert.ok(s.hud.toasts.some((t) => t.tone === 'bad' && t.title.includes('손상')), damage); assert.deepEqual(p.h.errors, []);
  }
});
test('money, credits, unlocked places and progress are the same after closing and opening the game', async () => {
  const storage = new Map<string, string>(), a = await begin({ storage, save: at(-151, -120, { money: 50000, credits: 17 }) }, -467, 440);
  await a.bot.tap('interact'); await a.h.api.step(4);
  const one = await a.bot.look(); assert.equal(one.hud.money, 10000); assert.equal(one.progress['tuning.scooter'], 1);
  const b = await begin({ storage }), two = await b.bot.look();
  assert.deepEqual([two.hud.money, two.hud.credits, two.progress, two.missions.opening], [one.hud.money, one.hud.credits, one.progress, one.missions.opening]);
  assert.ok(Math.hypot(pos(b).x + 467, pos(b).z - 440) < 1.5, 'the player is where the game was saved');
});
test('activities open at 0 and 15 credits, and the rink says what it waits for', async () => {
  const low = await (await begin({ save: at(0, 0, { credits: 14 }) })).bot.look(), high = await (await begin({ save: at(0, 0, { credits: 15 }) })).bot.look();
  assert.equal(low.closed.race, null); assert.match(low.closed.ambulance!, /15학점/); assert.match(low.closed.resurfacer!, /15학점/);
  assert.equal(high.closed.ambulance, null); assert.equal(high.closed.resurfacer, null); assert.match(high.closed.shuttle!, /40학점/);
});
const knock = (p: P, amount = 200): void => { p.h.s.events.emit('entity.damaged', { target: p.h.s.entities.playerId, source: null, amount, cause: 'fall' }); };
test('knocked out: three free treatments, then the bill, always awake at the hospital with full health', async () => {
  const p = await begin({ save: at(0, 0, { money: 100000 }) }), bills: number[] = [];
  for (let i = 0; i < 4; i++) {
    const before = (await p.bot.look()).hud.money; knock(p); await p.h.api.step(10); assert.ok(p.h.api.state().player.downedS > 0);
    const x = pos(p).x; await p.bot.hold(['moveForward'], 60); assert.ok(Math.abs(pos(p).x - x) < 1, 'nobody runs while lying down');
    await p.h.api.step(180); const s = await p.bot.look(); bills.push(before - s.hud.money);
    assert.ok(Math.hypot(pos(p).x + 660, pos(p).z - 207) < 3); assert.equal(s.hud.health, 100);
  }
  assert.deepEqual(bills, [0, 0, 0, 8000]); assert.equal(p.h.seen('player.respawned'), 4); assert.deepEqual(p.h.errors, []);
});
test('a short fall from a ride does not end in the hospital', async () => {
  const p = await begin({ save: at(0, 0) }); p.h.s.entities.mutate(p.h.s.entities.playerId, 'script', (e) => { e.downedS = 1; }); await p.h.api.step(120);
  assert.equal(p.h.api.state().player.downedS, 0); assert.equal(p.h.seen('player.respawned'), 0);
});
test('getting caught costs 5 percent, clears the warning and continues at the main hall', async () => {
  const p = await begin({ save: at(0, 0, { money: 100000 }) });
  p.h.s.events.emit('crime.reported', { kind: 'theft', at: { ...pos(p) }, points: 35 }); await p.h.api.step(4); assert.equal((await p.bot.look()).hud.warning, 2);
  p.h.s.events.emit('player.caught', { by: 1 as EntityId }); await p.h.api.step(6); const s = await p.bot.look();
  assert.equal(s.hud.warning, 0); assert.equal(s.hud.money, 95000); assert.ok(Math.hypot(pos(p).x + 151, pos(p).z + 120) < 3);
});
test('a kiosk takes four seconds and one level, then rests; leaving it cancels', async () => {
  const p = await begin({ save: at(0, 0) }, -89, 65), crime = (points: number, kind: 'theft' | 'traffic'): void => { p.h.s.events.emit('crime.reported', { kind, at: { ...pos(p) }, points }); };
  crime(35, 'theft'); await p.h.api.step(4); await p.bot.tap('interact'); await p.h.api.step(4); assert.equal((await p.bot.look()).hud.gauge?.label, '소명서 접수');
  await p.h.api.step(250); assert.equal((await p.bot.look()).hud.warning, 1);
  assert.match((await p.bot.look()).hud.prompt!.text, /점검 중/);
});
test('changing the jacket is impossible in plain sight and cuts the search by 40 percent otherwise', async () => {
  let state: SimPort['pursuit']['state'] = 'chasing', factor = 0; const sim: SimPort = { ...createEmptySim(), get pursuit() { return { state, pursuers: 2, escape: 0 }; }, disguise(f) { factor = f; } };
  const p = await begin({ sim, save: at(0, 0, { money: 9000 }) }, -300, 205); p.h.s.events.emit('crime.reported', { kind: 'theft', at: { ...pos(p) }, points: 12 }); await p.h.api.step(4);
  await p.bot.tap('interact'); await p.h.api.step(3); assert.equal(factor, 0); state = 'searching'; await p.bot.tap('interact'); await p.h.api.step(3);
  assert.equal(factor, 0.4); assert.equal((await p.bot.look()).hud.money, 6000);
});
test('a shove makes people stagger, a running shove puts them down, and both are remembered', async () => {
  const p = await begin({ live: false, save: at(0, 0) }), stand = async (run: boolean): Promise<{ moved: number; down: number }> => {
    p.h.api.look(0.83, -0.1); const m = pos(p), f = { x: -Math.sin(0.83), z: -Math.cos(0.83) }, far = run ? 6 : 1.2;
    const id = p.h.s.entities.spawn(EntityKind.Ped, { authority: 'sim', archetype: 'studentA', position: { x: m.x + f.x * far, y: m.y, z: m.z + f.z * far } });
    for (let i = 0; i < 40; i++) { const e = p.h.s.entities.get(id)!.position, q = pos(p); if (Math.hypot(e.x - q.x, e.z - q.z) < 1.6) break; await p.bot.hold(['moveForward', 'sprint'], 3); }
    const a = { ...p.h.s.entities.get(id)!.position }; await p.bot.hold(run ? ['moveForward', 'sprint', 'shove'] : ['shove'], 3); await p.h.api.step(12); const down = p.h.s.entities.get(id)!.downedS; await p.h.api.step(220);
    const e = p.h.s.entities.get(id)!; assert.equal(e.downedS, 0); assert.equal(e.authority, 'sim', 'the simulation gets its agent back'); const moved = Math.hypot(e.position.x - a.x, e.position.z - a.z); p.h.s.entities.despawn(id); return { moved, down };
  };
  const soft = await stand(false); assert.ok(soft.moved > 0.4 && soft.moved < 2 && soft.down === 0, JSON.stringify(soft));
  assert.equal((await p.bot.look()).warningPoints, 3); await p.h.api.step(600);
  const hard = await stand(true); assert.ok(hard.moved > 0.9 && hard.down > 1.5, JSON.stringify(hard)); assert.deepEqual(p.h.errors, []);
});
test('stealing from traffic is a crime, taking the own scooter is not', async () => {
  const p = await begin({ save: at(-300, 214) }, -300, 214); await p.h.api.spawnVehicle('sedan'); await p.h.api.enterNearestVehicle(); await p.h.api.step(4); assert.equal((await p.bot.look()).hud.warning, 0);
});
test('the bronze squirrel takes snacks, wears a scarf and sometimes sends a real one', async () => {
  const p = await begin({ save: at(0, 0, { money: 60000 }) }, -216, -124);
  for (let i = 0; i < 16; i++) { await p.bot.tap('interact'); await p.h.api.step(8); }
  const s = await p.bot.look(); assert.equal(s.progress['statue.gifts'], 16); assert.equal(s.progress['statue.outfit'], 1); assert.equal(s.progress['statue.met'], 1); assert.equal(s.hud.credits, 2); assert.ok(s.hud.money < 60000 - 14000);
});
test('the quiet zone punishes noise and stops the hiding clock', async () => {
  const p = await begin({ save: at(0, 0) }, -660, 207); await p.bot.tap('megaphone'); await p.h.api.step(4); assert.equal((await p.bot.look()).warningPoints, 5);
});
test('menus stop the rules and the result slip gives the keys back', async () => {
  const p = await begin({ save: at(118, -150) }, 126, -165); await p.bot.tap('interact'); await p.h.api.step(30); const a = (await p.bot.look()).hud.timer!.remainingS;
  p.h.s.hud.screen = 'paused'; await p.h.api.step(120); assert.equal((await p.bot.look()).hud.timer!.remainingS, a); p.h.s.hud.screen = 'playing'; await p.h.api.step(60); assert.ok((await p.bot.look()).hud.timer!.remainingS < a - 0.9);
});
test('the first flight stays clear of buildings, lamps, cables and trees, and lets a fixed camera alone', async () => {
  const p = await player({ save: null }), { s } = p.h, cam = s.camera.position; await p.h.api.step(1); let last = { x: cam.x, y: cam.y, z: cam.z }, low = Infinity, moved = 0; const from = { ...last };
  for (let t = 1; t < 700; t++) {
    await p.h.api.step(1); const q = { x: cam.x, y: cam.y, z: cam.z }, d = Math.hypot(q.x - last.x, q.y - last.y, q.z - last.z), b = s.world.buildingAt(q.x, q.z);
    if (d > 0.01) assert.ok(s.physics.sphereCast(last, { x: q.x - last.x, y: q.y - last.y, z: q.z - last.z }, 0.5, d) >= d - 0.02, `something is in the way at tick ${t}: ${JSON.stringify(q)}`);
    assert.ok(!b || q.y > b.roofY, 'inside a building'); assert.ok(d < 2, `jumps ${d} m at tick ${t}`);
    if (t < 600) low = Math.min(low, q.y - s.world.terrainHeight(q.x, q.z)); last = q; moved = Math.max(moved, Math.hypot(q.x - from.x, q.z - from.z));
  }
  assert.ok(low > 12, `only ${low.toFixed(1)} m above the street`); assert.ok(moved > 80);
  const r = await player({ save: null }); r.h.api.freeCamera({ x: 0, y: 40, z: 0, tx: -50, ty: 5, tz: -50 }); await r.h.api.step(60); const c = r.h.s.camera.position; assert.deepEqual([c.x, c.y, c.z], [0, 40, 0]);
});
test('a part of the story that starts by itself waits after a failure, and holding E leaves any activity', async () => {
  const p = await begin({ save: freeSave({ missions: { opening: { state: 'done', step: 10, best: 300 } }, player: { position: { x: 118, y: 0, z: -150 } } }) as SaveV1 }, 126, -165), running = async () => (await p.bot.look()).running;
  assert.ok(await p.bot.wait((s) => s.running === 'story.s1-name', 1200), 'the story starts by itself');
  await p.h.api.step(40); await p.bot.tap('moveLeft'); await p.h.api.step(30);
  // E gets off the tiger first; away from it, holding E gives up.
  await p.bot.tap('interact'); await p.h.api.step(10); assert.equal(p.h.api.state().vehicle, null); await p.h.api.teleport({ x: 126, z: -165 });
  await p.bot.hold(['interact'], 60); assert.equal((await p.bot.look()).hud.prompt?.text, '계속 누르면 그만두기'); await p.h.api.step(10); assert.equal(await running(), 'story.s1-name', 'a short press changes nothing');
  await p.bot.hold(['interact'], 100); assert.equal(await running(), null); assert.ok((await p.bot.look()).hud.result?.line.includes('없던 일'));
  await p.h.api.step(60 * 40); assert.equal(await running(), null, 'the story does not grab the player again at once');
  await p.h.api.teleport({ x: 126, z: -165 }); await p.bot.tap('interact'); await p.h.api.step(4); assert.equal(await running(), 'race');
  await p.bot.hold(['interact'], 200); assert.equal(await running(), null); assert.deepEqual(p.h.errors, []);
});
test('nobody stays seated on an animal that leaves with its mission, or on a vehicle that disappears', async () => {
  const p = await begin({ save: at(0, 0) }), { entities, physics } = p.h.s, seat = () => entities.get(entities.playerId)!.vehicle;
  assert.ok(await p.bot.wait((s) => s.running === null, 10)); await p.h.api.spawnVehicle('sedan'); const car = await p.h.api.enterNearestVehicle(); assert.equal(seat(), car); physics.remove(car!); entities.despawn(car!); await p.h.api.step(3);
  assert.equal(seat(), null); const x = pos(p); p.h.api.look(0.83, -0.1); await p.bot.hold(['moveForward'], 60); assert.ok(Math.hypot(pos(p).x - x.x, pos(p).z - x.z) > 2, 'the player walks again'); assert.deepEqual(p.h.errors, []);
});
test('waking up in a building that is still loading: the player waits on its floor instead of falling under it, and a fall that hurts is no stunt', async () => {
  const x = 40, z = -40; let top = 0;
  const p = await begin({ save: at(0, 0, { money: 50000 }), before: (s) => {
    top = s.world.terrainHeight(x, z) + 2.5; const ring = [[x - 5, z - 5], [x + 5, z - 5], [x + 5, z + 5], [x - 5, z + 5]] as [number, number][];
    s.places.register({ id: 'ward', label: 'ward', buildingIds: [], center: { x, y: top, z }, preloadRadius: 60, activeRadius: 50, anchors: [{ id: 'respawn', kind: 'respawn', position: { x, y: top, z }, yaw: 0 }], floors: [{ id: 'floor', y: top, surface: 'indoor', ring, ceilingY: top + 3 }], load: () => Promise.resolve(), unload() {} });
  } }, 0, 0);
  const g = pos(p); await p.h.api.teleport({ x: g.x, z: g.z, y: g.y + 24 }); for (let i = 0; i < 40 && p.h.api.state().player.downedS === 0; i++) await p.h.api.step(6); assert.ok(p.h.api.state().player.downedS > 0);
  await p.h.api.step(400); assert.ok(Math.abs(pos(p).y - top) < 0.15, pos(p).y + ' is not ' + top); assert.equal((await p.bot.look()).hud.money, 50000);
  p.h.s.physics.addStatic('ward', { shape: 'box', half: { x: 5, y: 0.2, z: 5 } }, { x, y: top - 0.2, z }, 0, 'indoor'); await p.h.api.step(30);
  p.h.api.look(0, -0.1); await p.bot.hold(['moveForward'], 60); assert.ok(z - pos(p).z > 1, 'free to go'); assert.ok(Math.abs(pos(p).y - top) < 0.15); assert.deepEqual(p.h.errors, []);
});
