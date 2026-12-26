/** The wiring of the save and economy audit in src/gameplay/game.ts: sums that are no numbers, the largest balance, and what the phone charges. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { MONEY_MAX } from '../../src/gameplay/economy.ts';
import { Game } from '../../src/gameplay/game.ts';
import { contentSpecs } from '../../src/gameplay/module.ts';
import { load } from '../../src/gameplay/save.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { ANAMCAR_FLEET, AnamCarService } from '../../src/ui/phone_apps/anamcar.ts';

const content = (() => {
  const read = (n: string): unknown => JSON.parse(readFileSync(new URL('../../public/content/' + n + '.json', import.meta.url), 'utf8'));
  return checkContent({
    activities: read('activities'), map: read('map'), opening: read('opening'),
    missions: (['story', 'side'] as const).flatMap((d) => (read(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: read(d + '/' + n) }))),
  }, contentSpecs);
})();
const DONE: SaveV1['missions'] = { opening: { state: 'done', step: 10, best: 300 }, ...Object.fromEntries([...content.activities, ...content.missions].map((m) => [m.id, { state: 'done' as const, step: 0, best: 1 }])) };

/** The real Game and the real car service on flat ground with one road, in the order of src/app/modules.ts. */
function bench(money: number) {
  const data = new Map<string, string>(), save = createSave({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: (k) => { data.delete(k); } });
  save.write({ version: 1, seed: 7, savedAt: '', clockMinutes: 750, player: { position: { x: 250, y: 0, z: 900 }, yaw: 0, health: 100, money, credits: 0, warningPoints: 0 }, missions: structuredClone(DONE), collectibles: [], unlockedRespawns: [], progress: {} });
  const entities = createEntityStore(), events = createEventBus((where, e) => { throw new Error(where, { cause: e }); }), sums: number[] = [], characters = new Map<number, unknown>();
  events.on('money.changed', (e) => { sums.push(e.delta); });
  const flat = { y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'asphalt', placeId: null };
  const world = {
    bounds: { minX: -1200, minZ: -800, maxX: 400, maxZ: 1000 }, buildings: [], roads: [], pois: [], areas: [], points: [], holes: [], attribution: [], terrainHeight: () => 0, ground: () => flat,
    nearestRoad: (x: number, z: number) => ({ id: 'r', name: '안암로', width: 8, point: { x, y: 0, z: z + 6 }, tangent: { x: 1, y: 0, z: 0 }, distance: 6 }), route: () => null, building: () => null, buildingAt: () => null, buildingsIn: () => 0, findByName: () => [], registerFloor: () => () => {},
  };
  const physics = {
    createCharacter(id: EntityId) { characters.set(id, { id, setInput() {}, setProfile() {}, profile: 'foot', grounded: true, surface: 'stone', velocity: { x: 0, y: 0, z: 0 }, stamina: 1, thrown: null, landingSpeed: 0, feel: {}, teleport() {} }); },
    createVehicle: (id: EntityId) => ({ id, setInput() {}, teleport() {} }), vehicle: () => null, character: (id: number) => characters.get(id) ?? null, remove() {}, addStatic: () => 0, addDynamic() {}, addProxy() {}, removeOwner() {},
    raycast: () => null, sphereCast: (_o: unknown, _d: unknown, _r: number, max: number) => max, impulse() {},
  };
  const environment = createEnvironment().port;
  environment.setClock(750);
  const s = {
    world, physics, sim: createEmptySim(), materials: {}, environment, entities, events, input: createInput().port, assets: { all: () => [], has: () => false }, places: null, quality: createQuality('medium'), save, hud: emptyHud(),
    scene: new Scene(), camera: new PerspectiveCamera(), random: createRandom(42).stream,
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, (w, e) => { throw new Error(w, { cause: e }); }).registry;
  physics.createCharacter(entities.spawn(EntityKind.Player, { authority: 'physics', position: { x: 250, y: 0, z: 900 }, yaw: 0, health: 100 }));
  const game = new Game(s, content), car = new AnamCarService(s);
  let tick = 0;
  s.hud.screen = 'playing';
  car.start();
  const step = (n = 1): void => { for (let i = 0; i < n; i++) { const c = { tick: ++tick, dt: 1 / 60, timeS: tick / 60 }; game.script(c); game.resolve(c); car.tick(c.dt); events.flush(); } };
  step();
  return { s, game, car, sums, step, saved: (): number => { game.save(); const l = load(s.save); assert.equal(l.status, 'loaded'); return l.status === 'loaded' ? l.state.money : NaN; } };
}

test('Game.pay: a sum that is no number changes nothing, and the balance stops at both ends', () => {
  const b = bench(5000);
  for (const amount of [NaN, Infinity, -Infinity, 0, 0.3]) b.game.pay(amount, 'test');
  b.step();
  assert.deepEqual([b.game.g.money, b.sums], [5000, []]);
  b.game.pay(MONEY_MAX, 'test');
  b.game.pay(-3 * MONEY_MAX, 'test');
  b.step();
  assert.deepEqual([b.game.g.money, b.sums], [0, [MONEY_MAX - 5000, -MONEY_MAX]]);
  b.game.dispose();
});

test('phone: a car is paid from the balance of the Game, once, and stays paid after saving', () => {
  const { archetype, cost } = ANAMCAR_FLEET.find((q) => q.cost > 0)!, b = bench(cost + 100);
  assert.equal(b.car.callVehicle(archetype).ok, true);
  b.step(30);
  assert.deepEqual([b.game.g.money, b.s.hud.money, b.car.balance()], [100, 100, 100]);
  assert.equal(b.saved(), 100);
  // What is gone cannot be spent again in a shop, which looks at the balance of the Game.
  b.game.pay(2000, 'test');
  b.step(3);
  assert.deepEqual([b.game.g.money, b.s.hud.money, b.car.balance()], [2100, 2100, 2100]);
  b.game.dispose();
});

test('phone: a charge and a reward in the same tick both count', () => {
  const { archetype, cost } = ANAMCAR_FLEET.find((q) => q.cost > 0)!, b = bench(cost + 100);
  b.game.pay(700, 'test');
  b.s.hud.money = b.game.g.money;
  b.step(2);
  assert.equal(b.game.g.money, cost + 800, 'a module that only shows the new balance spends nothing');
  b.car.callVehicle(archetype);
  b.game.pay(500, 'test');
  b.step(2);
  assert.equal(b.game.g.money, 1300);
  b.game.dispose();
});
