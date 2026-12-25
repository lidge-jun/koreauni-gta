/** Things to do inside the buildings of the campus, on the real map with the shipped walls: piano, coffee, chairs, exhibitions and boards. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { GameModule } from '../../src/contracts/loop.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { onCue } from '../../src/audio/cues.ts';
import { furnitureOf } from '../../src/city/props/furniture.ts';
import { chunkRange } from '../../src/city/chunk.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { frameOf, HEAL_MOST, inFrame, SIT_S, wayTo } from '../../src/gameplay/sandbox/interiors.ts';
import type { Frame } from '../../src/gameplay/sandbox/interiors.ts';
import { BOARDS, PLACES } from '../../src/gameplay/sandbox/rooms_plan.ts';
import type { RoomSpot } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { Sitters } from '../../src/gameplay/sandbox/sitters.ts';
import { buildings } from '../audio/buildings.ts';
import { loadIndex } from '../city/helpers.ts';
import { content, freeSave, gameplay, player } from './support.ts';

type P = Awaited<ReturnType<typeof player>>;
const quietly = Object.fromEntries(content().missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done', step: 0, best: 1 }]));
let p: P, places: PlaceDefinition[], game: GameModule; const cues: string[] = []; let off = (): void => {};
before(async () => {
  let ready: Promise<unknown> = Promise.resolve();
  p = await player({ module: (s) => (game = gameplay(s)), before: (s) => { ({ places, ready } = buildings(s)); }, save: freeSave({ clockMinutes: 780, missions: { opening: { state: 'done', step: 10, best: 1 }, ...quietly }, player: { position: { x: 0, y: 0, z: 0 }, money: 50000 } }) as SaveV1 });
  await ready; await p.h.api.step(5); off = onCue((c, n) => { cues.push(c + ':' + n); });
});
after(() => { off(); });
const frame = (id: string): Frame => frameOf(places.find((q) => q.id === id)!, PLACES[id].ref)!, find = (id: string): { place: string; spot: RoomSpot } => { for (const [place, q] of Object.entries(PLACES)) for (const spot of q.spots) if (spot.id === id) return { place, spot }; throw new Error(id); };
const me = () => p.h.s.entities.get(p.h.s.entities.playerId)!, look = () => p.bot.look(), e = async (): Promise<void> => { await p.bot.tap('interact'); await p.h.api.step(4); };
const people = () => [...p.h.s.entities.all(EntityKind.Ped)].filter((q) => q.tags.has('inside')), chairs = () => [...Object.values(EntityKind)].flatMap((k) => [...p.h.s.entities.all(k)]).filter((q) => q.archetype === 'officeChair' && q.tags.has('inside'));
/** A fall also stops the slow healing of the game itself for eight seconds, so that only the chair is measured. */
const hurt = async (amount: number): Promise<void> => { p.h.s.events.emit('entity.damaged', { target: p.h.s.entities.playerId, source: null, amount, cause: 'fall' }); await p.h.api.step(3); };
async function go(id: string): Promise<RoomSpot> { const { place, spot } = find(id), f = frame(place), [x, z] = inFrame(f, spot.at[0], spot.at[2]); await p.h.api.teleport({ x, y: f.y + spot.at[1], z }); await p.h.api.step(45); return spot; }

test('every spot, person and way inside is on its floor, clear of walls and furniture, and leaves doors free', () => {
  const { s } = p.h, bad: string[] = [], ids = new Set<string>(); assert.deepEqual(Object.keys(PLACES).sort(), places.map((q) => q.id).sort());
  for (const [id, plan] of Object.entries(PLACES)) {
    const f = frame(id), place = places.find((q) => q.id === id)!, doors = place.anchors.filter((a) => a.kind === 'door');
    const clear = (name: string, x: number, y: number, z: number): void => {
      const [gx, gz] = inFrame(f, x, z), g = s.world.ground(gx, gz, f.y + y + 0.2), ray = (h: number, d: { x: number; y: number; z: number }, far: number): number => s.physics.raycast({ x: gx, y: f.y + y + h, z: gz }, d, far, s.entities.playerId)?.distance ?? 99;
      if (g?.placeId !== id || Math.abs(g.y - f.y - y) > 0.12) bad.push(id + ' ' + name + ' is not on a floor'); if (Math.abs(ray(0.6, { x: 0, y: -1, z: 0 }, 2) - 0.6) > 0.12) bad.push(id + ' ' + name + ' stands in something');
      for (let a = 0; a < 12; a++) for (const h of [0.45, 1, 1.5]) if (ray(h, { x: Math.sin(a * Math.PI / 6), y: 0, z: Math.cos(a * Math.PI / 6) }, 1) < 0.24) { bad.push(id + ' ' + name + ' touches a wall'); return; }
    };
    for (const q of plan.spots) { assert.ok(!ids.has(q.id), q.id); ids.add(q.id); clear(q.id, ...q.at); assert.ok(q.lines.length >= 2 && (q.does !== 'sit' || q.yaw !== undefined) && (q.does !== 'coffee' || q.price! > 0), q.id); for (const o of plan.spots) if (o !== q && Math.hypot(o.at[0] - q.at[0], o.at[2] - q.at[2]) < 4) bad.push(q.id + ' is too close to ' + o.id); }
    plan.people.forEach((q, i) => {
      const n = q.to ? 30 : 0; for (let k = 0; k <= n; k++) clear('person ' + i, q.at[0] + (n ? (q.to![0] - q.at[0]) * k / n : 0), q.at[1], q.at[2] + (n ? (q.to![1] - q.at[2]) * k / n : 0));
      const [x, z] = inFrame(f, q.at[0], q.at[2]); for (const a of doors) if (Math.abs(a.position.y - f.y - q.at[1]) < 1.5 && Math.hypot(a.position.x - x, a.position.z - z) < 1.6) bad.push(id + ' person ' + i + ' stands in the door ' + a.id);
    });
    plan.sitters.forEach(([x, y, z], i) => { const [gx, gz] = inFrame(f, x, z), g = s.world.ground(gx, gz, f.y + y + 0.2); if (!g || Math.abs(g.y - f.y - y) > 0.12) bad.push(id + ' sitter ' + i + ' floats'); for (const q of plan.spots) if (Math.hypot(q.at[0] - x, q.at[2] - z) < 0.6) bad.push(id + ' sitter ' + i + ' has the chair of ' + q.id); });
  }
  assert.deepEqual(bad, []);
});
test('the piano plays a piece, the next one follows, and only the first of a day is paid', async () => {
  await go('hana.piano'); let s = await look(); assert.equal(s.hud.prompt?.text, '피아노 치기'); const money = s.hud.money; cues.length = 0; await e(); s = await look();
  assert.deepEqual(cues.filter((c) => c.startsWith('piano')), ['piano:0']); assert.equal(s.hud.money, money + 1500); assert.ok(s.hud.toasts.some((t) => t.title.startsWith('피아노 · '))); assert.equal(s.hud.gauge?.label, '연주 중');
  await p.h.api.step(110); assert.equal((await look()).hud.prompt?.text, '다음 곡 치기'); await e(); assert.deepEqual(cues.filter((c) => c.startsWith('piano')), ['piano:0', 'piano:1']); assert.equal((await look()).hud.money, money + 1500);
  assert.equal((await look()).hud.gauge?.label, '연주 중'); await go('hana.exhibition'); assert.notEqual((await look()).hud.gauge?.label, '연주 중', 'nobody plays from another room');
});
test('both cafes sell coffee to run on', async () => {
  await p.h.api.step(120);
  for (const id of ['samsung.cafe', 'hana.cafe']) {
    const q = await go(id), money = (await look()).hud.money; assert.match((await look()).hud.prompt!.text, /^아이스 아메리카노 사기 [\d,]+원$/); cues.length = 0; await e(); await p.h.api.step(4); const s = await look();
    assert.equal(s.hud.money, money - q.price!); assert.ok(cues.includes('coffee:0')); assert.ok(s.hud.toasts.some((t) => t.title === '아이스 아메리카노')); await p.h.api.step(120);
  }
  await p.h.api.teleport({ x: -60, z: -45 }); await p.h.api.step(10); assert.match((await look()).hud.gauge!.label, /카페인/); let top = 0;
  for (let i = 0; i < 16; i++) { p.h.api.look(i * 0.4, -0.1); await p.bot.hold(['moveForward', 'sprint'], 60); top = Math.max(top, Math.hypot(me().velocity.x, me().velocity.z)); assert.equal((await look()).hud.stamina, 1); } assert.ok(top > 8.6, top.toFixed(1) + ' m/s');
});
test('a chair in the reading room heals up to its limit, gives a credit once, and E gets up again', async () => {
  const { s } = p.h; await go('central.reading'); assert.equal((await look()).hud.prompt?.text, '열람하기'); const credits = (await look()).hud.credits; await hurt(60); assert.ok(me().health <= 41);
  await e(); assert.equal(s.entities.get(me().vehicle!)?.archetype, 'officeChair'); await p.h.api.step(SIT_S * 60 + 10); let q = await look(); assert.equal(q.hud.credits, credits + 1); assert.ok(q.hud.toasts.some((t) => t.title === '중앙도서관 제1열람실'));
  await p.h.api.step(90); assert.ok(Math.abs(me().health - 40 - HEAL_MOST) < 0.6, 'health ' + me().health.toFixed(1)); await e(); await p.h.api.step(50); assert.equal(me().vehicle, null); assert.equal(chairs().length, 0, 'the chair is gone');
  // The same chair on the same day: no second credit, no more health.
  await go('central.reading'); await hurt(20); const health = me().health; await e(); assert.notEqual(me().vehicle, null); await p.h.api.step(SIT_S * 60 + 10); q = await look(); assert.equal(q.hud.credits, credits + 1); assert.ok(me().health - health < 1.2, (me().health - health).toFixed(2)); await e(); await p.h.api.step(50); assert.equal(me().vehicle, null);
});
test('a chair remembers what it gave, also for a game that is saved while the player sits', async () => {
  await p.h.api.step(80); await go('sci.alpha'); await hurt(50); await e(); await p.h.api.step(3 * 60); const v = (await look()).progress['insideRest.sci.alpha']; assert.ok(v % 1 > 0.4 && v % 1 < 0.75, String(v)); await e(); await p.h.api.step(50); assert.equal(me().vehicle, null);
});
test('every other spot answers E with a line of its own', async () => {
  for (const [id, plan] of Object.entries(PLACES)) for (const spot of plan.spots) {
    if (spot.does === 'coffee' || spot.does === 'piano') continue; await p.h.api.step(70); await go(spot.id); const text = (await look()).hud.prompt?.text; assert.equal(text, spot.verb, spot.id + ' in ' + id); await e();
    if (spot.does === 'sit') { assert.notEqual(me().vehicle, null, spot.id); await p.h.api.step(SIT_S * 60 + 5); } assert.ok((await look()).hud.toasts.some((t) => t.title === spot.title && spot.lines.some((l) => t.body.endsWith(l))), spot.id); if (spot.does === 'sit') { await e(); await p.h.api.step(50); assert.equal(me().vehicle, null, spot.id); }
  }
});
test('the boards of the campus say where the player is going, and all of them together give a credit', async () => {
  assert.equal(wayTo({ x: 0, z: 0 }, { x: 0, z: -118 }), '북쪽 120m'); assert.equal(wayTo({ x: 0, z: 0 }, { x: 60, z: 60 }), '남동쪽 80m'); assert.equal(wayTo({ x: 0, z: 0 }, { x: -50, z: 0 }), '서쪽 50m');
  const ix = loadIndex(), range = chunkRange(ix), built: number[][] = []; for (let x = range.x0; x <= range.x1; x++) for (let z = range.z0; z <= range.z1; z++) for (const f of furnitureOf(ix, x + '_' + z)) if (f.kind === 'board') built.push([f.x, f.z, f.yaw]);
  assert.equal(built.length, BOARDS.length); for (const [x, z, yaw] of BOARDS) assert.ok(built.some((b) => Math.hypot(b[0] - x, b[1] - z) < 0.05 && Math.abs(Math.sin((b[2] - yaw) / 2)) < 0.01), 'no board at ' + x + ', ' + z);
  const credits = (await look()).hud.credits; for (const [i, [x, z, yaw]] of BOARDS.entries()) {
    await p.h.api.teleport({ x: x - Math.sin(yaw) * 1.1, z: z - Math.cos(yaw) * 1.1 }); await p.h.api.step(80); assert.equal((await look()).hud.prompt?.text, '안내도 보기', 'board ' + i); await e(); const t = (await look()).hud.toasts.find((q) => q.title === '캠퍼스 종합안내도 ' + (i + 1) + '/' + BOARDS.length); assert.ok(t, 'board ' + i); if (i === 0) assert.match(t.body, /\d+m/);
  }
  assert.equal((await look()).hud.credits, credits + 1);
});
test('people are there while the player is near and gone when he is not, in few draw calls', async () => {
  await go('hana.exhibition'); await p.h.api.step(40); const here = people(); assert.ok(here.length >= PLACES.hana_square.people.length, here.length + ' people'); const start = here.map((q) => ({ ...q.position })), ids = here.map((q) => q.id); await p.h.api.step(240);
  assert.ok(ids.some((id, i) => Math.hypot(p.h.s.entities.get(id)!.position.x - start[i].x, p.h.s.entities.get(id)!.position.z - start[i].z) > 2), 'somebody walks');
  const meshes = p.h.s.scene.children.filter((o) => o.name === 'sitters'); assert.equal(meshes.length, 2); const live = Object.keys(PLACES).map((id) => ({ id, frame: frame(id), people: id === 'central_library' ? [] : null })), alone = new Sitters({ scene: { add() {}, remove() {} } } as never); alone.frame({ alpha: 0 }, live); assert.equal(alone.count, PLACES.central_library.sitters.length); assert.ok(alone.meshes[0].visible); alone.dispose();
  await p.h.api.teleport({ x: 0, z: 0 }); await p.h.api.step(60); assert.equal(people().length, 0); assert.deepEqual(p.h.errors, []);
});

test('a cafe gives nothing to people without money, and a new game starts with empty chairs', async () => {
  await go('central.reading'); await e(); assert.equal(chairs().length, 1); p.h.s.save.write(freeSave({ clockMinutes: 780, missions: { opening: { state: 'done', step: 10, best: 1 }, ...quietly }, player: { position: { x: 0, y: 0, z: 0 }, money: 700 } }) as SaveV1); game.reset!(1234); await p.h.api.step(10); assert.equal(chairs().length, 0); assert.equal(me().vehicle, null);
  await go('hana.cafe'); assert.match((await look()).hud.prompt!.text, /^아이스 아메리카노 사기/); cues.length = 0; await e(); const s = await look(); assert.equal(s.hud.money, 700); assert.ok(!cues.includes('coffee:0')); assert.equal(s.hud.gauge, null); assert.deepEqual(p.h.errors, []);
});
