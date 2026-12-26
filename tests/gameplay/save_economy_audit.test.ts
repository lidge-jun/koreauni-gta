/**
 * Audit of the saved game and of everything that pays: damaged and refused storage, balances, double claims, and the places of the delivery job,
 * the taxi and the tiger badges on the real map.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import * as port from '../../src/app/save.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { SavePort, SaveV1 } from '../../src/contracts/save.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import * as delivery from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { DeliveryController } from '../../src/gameplay/anam_delivery_express/controller.ts';
import type { DeliverySynth } from '../../src/gameplay/anam_delivery_express/synth.ts';
import * as taxi from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { TaxiController } from '../../src/gameplay/anam_taxi_dispatch/controller.ts';
import type { TaxiSynth } from '../../src/gameplay/anam_taxi_dispatch/synth.ts';
import { CODEX_EARNED_KEY, codexKey } from '../../src/gameplay/campus_codex/catalog.ts';
import { CampusCodexTracker } from '../../src/gameplay/campus_codex/tracker.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import * as economy from '../../src/gameplay/economy.ts';
import { Game } from '../../src/gameplay/game.ts';
import { contentSpecs } from '../../src/gameplay/module.ts';
import { load, newState, toSave } from '../../src/gameplay/save.ts';
import type { GameState } from '../../src/gameplay/save.ts';
import { BADGE_COUNT_KEY, BADGE_REWARD_WON, badgeKey, TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { BadgeTracker } from '../../src/gameplay/tiger_badges/tracker.ts';
import { createInput } from '../../src/input/keyboard.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { SURFACE_PARAMS } from '../../src/world/surface.ts';
import { createWorld } from '../../src/world/world.ts';

const ROOT = new URL('../../', import.meta.url);
const KEY = 'anam.save.v1', BACKUP = KEY + '.bak', DAMAGED = KEY + '.damaged', MOST = 1e9;
type P2 = readonly [number, number];

// ---- a browser storage that can be full, forbidden or written by somebody else

interface Disk { readonly data: Map<string, string>; /** Characters that fit, keys not counted. */ room: number; denied: boolean; sets: number; getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
function disk(): Disk {
  const data = new Map<string, string>();
  const d: Disk = {
    data, room: Infinity, denied: false, sets: 0,
    getItem(k) { if (d.denied) throw new DOMException('The operation is insecure.', 'SecurityError'); return data.get(k) ?? null; },
    setItem(k, v) {
      if (d.denied) throw new DOMException('The operation is insecure.', 'SecurityError');
      d.sets++;
      if ([...data].reduce((n, [q, t]) => n + (q === k ? 0 : t.length), v.length) > d.room) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      data.set(k, v);
    },
    removeItem(k) { if (d.denied) throw new DOMException('The operation is insecure.', 'SecurityError'); data.delete(k); },
  };
  return d;
}
/** For each port a minute passes between two looks at the clock, unless a test holds it. */
const open = (d: Disk, told: string[] = [], clock = (() => { let t = 0; return () => (t += 60_000); })()): SavePort => port.createSave(d, (message: string) => { told.push(message); }, clock);

const WHERE = { position: { x: -12.25, y: 3.5, z: 88.125 }, yaw: -1.25, clockMinutes: 1033.7, seed: 20261223 };
/** A game with something in every corner of the save. */
function rich(money = 54_321): GameState {
  const g = newState();
  Object.assign(g, { money, credits: 47, warningPoints: 12.5, health: 63 });
  g.missions = { opening: { state: 'done', step: 10, best: 300 }, race: { state: 'done', step: 0, best: 88.53 }, clock: { state: 'open', step: 0, best: null }, 'story.act1': { state: 'locked', step: 0, best: null } };
  g.collectibles = new Set(['tiger:aegi', 'tiger:hall']);
  g.respawns = new Set(['rooftop']);
  g.progress = {
    day: 9, shopDay: 8, treatments: 4, coupon: 1, 'own.hatchback': 1, 'flag.home-hill': 1, wake: 1, jeonDay: 10, 'streak.race': 2,
    [delivery.DONE_KEY]: 14, [delivery.BEST_STREAK_KEY]: 6, [delivery.EARNED_KEY]: 91_300, [taxi.DONE_KEY]: 11, [taxi.BEST_STREAK_KEY]: 4, [taxi.EARNED_KEY]: 77_100,
    [codexKey('visit_main_gate')]: 1, [codexKey('rank')]: 2, [CODEX_EARNED_KEY]: 180_000, [badgeKey('main_gate')]: 1, [badgeKey('aegineung')]: 1, [BADGE_COUNT_KEY]: 2,
  };
  return g;
}
const saveOf = (g = rich(), where = WHERE): SaveV1 => toSave(g, where, '2026-12-26T00:00:00.000Z');
const loaded = (p: SavePort): { state: GameState; where: typeof WHERE } => { const l = load(p); assert.equal(l.status, 'loaded'); return l as never; };
/** Changes the text on the disk behind the back of the port. */
const tamper = (d: Disk, change: (save: Record<string, never> & SaveV1) => void, key = KEY): void => { const v = JSON.parse(d.data.get(key)!); change(v); d.data.set(key, JSON.stringify(v)); };

// ---- what is written comes back

test('save: money, credits, perks, delivery, taxi, codex and badges come back without any loss', () => {
  const d = disk(), g = rich(), told: string[] = [];
  open(d, told).write(saveOf(g));
  const l = loaded(open(d));
  assert.deepEqual(l.state, g);
  assert.deepEqual(l.where, WHERE);
  // A hundred times through the storage changes nothing either.
  const p = open(d, told);
  let s = saveOf(g);
  for (let i = 0; i < 100; i++) { p.write(s); const r = p.read(); assert.equal(r.status, 'ok'); s = (r as { save: SaveV1 }).save; }
  assert.deepEqual(s, saveOf(g));
  assert.deepEqual(told, []);
});

test('save: one number that is none costs that entry, never the whole game', () => {
  for (const broken of [NaN, Infinity, -Infinity, -1]) {
    const d = disk(), g = rich(), told: string[] = [];
    g.progress['npc.mood'] = broken;
    open(d, told).write(saveOf(g));
    const { state } = loaded(open(d));
    delete g.progress['npc.mood'];
    assert.deepEqual(state, g, String(broken));
    assert.equal(told.length, 1, 'and it is reported');
    assert.match(told[0]!, /progress\.npc\.mood/);
  }
});

test('save: a balance, a place or a clock that is no number is taken from the save before', () => {
  const d = disk(), p = open(d);
  p.write(saveOf(rich(40_000)));
  const g = rich(NaN);
  g.credits = NaN;
  g.progress[taxi.DONE_KEY] = 12;
  p.write(saveOf(g, { position: { x: NaN, y: NaN, z: NaN }, yaw: NaN, clockMinutes: NaN, seed: 5 }));
  const { state, where } = loaded(open(d));
  assert.equal(state.money, 40_000);
  assert.equal(state.credits, 47);
  assert.equal(state.progress[taxi.DONE_KEY], 12, 'the rest is the new state');
  assert.deepEqual(where, { ...WHERE, seed: 5 });

  const first = disk();
  open(first).write(saveOf(rich(NaN), { ...WHERE, position: { x: NaN, y: 0, z: 0 } }));
  assert.equal(loaded(open(first)).state.money, 0, 'without one before it is nothing');
});

test('save: numbers outside of their range are brought back into it, so that load() takes the save', () => {
  const cases: [string, (g: GameState) => void, (g: GameState) => unknown, unknown][] = [
    ['too much money', (g) => { g.money = MOST + 5; }, (g) => g.money, MOST],
    ['debts', (g) => { g.money = -5; }, (g) => g.money, 0],
    ['half a won', (g) => { g.money = 100.5; }, (g) => g.money, 101],
    ['too many credits', (g) => { g.credits = 401; }, (g) => g.credits, 400],
    ['no health', (g) => { g.health = 0; }, (g) => g.health, 1],
    ['a warning below zero', (g) => { g.warningPoints = -3; }, (g) => g.warningPoints, 0],
    ['a step that is none', (g) => { g.missions.race!.step = NaN; }, (g) => g.missions.race!.step, 0],
  ];
  for (const [name, change, look, expected] of cases) {
    const d = disk(), g = rich();
    change(g);
    open(d).write(saveOf(g));
    const { state } = loaded(open(d));
    assert.equal(look(state), expected, name);
    assert.equal(state.progress[delivery.DONE_KEY], 14, name);
  }
  for (const clockMinutes of [1440, 1441.5, -1]) {
    const d = disk();
    open(d).write(saveOf(rich(), { ...WHERE, clockMinutes }));
    assert.equal(loaded(open(d)).where.clockMinutes, (clockMinutes + 1440) % 1440);
  }
});

test('save: what is no save at all is refused and leaves the last one alone', () => {
  const d = disk(), told: string[] = [], p = open(d, told);
  p.write(saveOf());
  const before = d.data.get(KEY);
  p.write({ ...saveOf(), missions: { race: { state: 'won', step: 0, best: null } } } as unknown as SaveV1);
  assert.equal(d.data.get(KEY), before);
  assert.equal(told.length, 1);
});

// ---- damaged storage

test('storage: cut off at any length, the save before takes over', () => {
  const d = disk(), p = open(d);
  p.write(saveOf(rich(1000)));
  p.write(saveOf(rich(2000)));
  const whole = d.data.get(KEY)!;
  for (let n = 0; n < whole.length; n += 7) {
    d.data.set(KEY, whole.slice(0, n));
    assert.equal(loaded(open(d)).state.money, 1000, 'cut at ' + n);
  }
  d.data.set(KEY, whole);
  assert.equal(loaded(open(d)).state.money, 2000);
});

test('storage: a balance that no game can reach gives way to the save before, and is refused without one', () => {
  // The whole save before is worth more than a newer one that has lost a section.
  const half = disk(), q = open(half);
  q.write(saveOf(rich(1000)));
  q.write(saveOf(rich(2000)));
  tamper(half, (s) => { delete (s as { progress?: unknown }).progress; });
  assert.deepEqual(loaded(open(half)).state, rich(1000));

  for (const money of [-5, 1.5, MOST + 1, null, 'viel'] as never[]) {
    const d = disk(), p = open(d);
    p.write(saveOf(rich(1000)));
    tamper(d, (s) => { s.player.money = money; });
    assert.equal(load(open(d)).status, 'damaged', String(money));
    tamper(d, (s) => { s.player.money = 1000 as never; });
    p.write(saveOf(rich(2000)));
    tamper(d, (s) => { s.player.money = money; });
    assert.equal(loaded(open(d)).state.money, 1000, String(money));
  }
});

test('storage: a damaged save never becomes the backup, and is kept aside when the game goes on', () => {
  const d = disk();
  open(d).write(saveOf(rich(1000)));
  open(d).write(saveOf(rich(2000)));
  const cut = d.data.get(KEY)!.slice(0, 300);
  d.data.set(KEY, cut);
  const p = open(d), { state } = loaded(p);
  state.money = 1500;
  p.write(saveOf(state));
  assert.equal(d.data.get(DAMAGED), cut);
  assert.equal(JSON.parse(d.data.get(BACKUP)!).player.money, 1000);
  assert.equal(loaded(open(d)).state.money, 1500);
});

test('storage: a row of saves within a minute writes one entry each and does not push out the save that the session began with', () => {
  const d = disk();
  open(d).write(saveOf(rich(1000)));
  let t = 5000;
  const p = open(d, [], () => t), backup = (): number => JSON.parse(d.data.get(BACKUP)!).player.money;
  p.write(saveOf(rich(1100)));
  assert.equal(backup(), 1000);
  const { sets } = d;
  for (let i = 1; i <= 5; i++) { t += 10_000; p.write(saveOf(rich(1100 + i))); }
  assert.deepEqual([d.sets - sets, backup()], [5, 1000]);
  t += 10_000;
  p.write(saveOf(rich(2000)));
  assert.equal(backup(), 1105, 'a minute later the next one');
  // A computer whose clock was set back must not wait for hours.
  t -= 3_600_000;
  p.write(saveOf(rich(3000)));
  assert.equal(backup(), 2000);
});

test('storage: a save of a newer game is not lost when an older one starts', () => {
  const d = disk(), newer = JSON.stringify({ version: 2, everything: 'new' });
  d.data.set(KEY, newer);
  const p = open(d);
  assert.equal(load(p).status, 'damaged');
  p.write(saveOf(newState()));
  assert.equal(d.data.get(DAMAGED), newer);
});

test('storage: older saves with holes from broken numbers, or without a later section, still load', () => {
  const holes = disk();
  open(holes).write(saveOf());
  // This is how JSON wrote NaN until now.
  tamper(holes, (s) => { Object.assign(s.progress, { 'npc.mood': null }); Object.assign(s.player, { position: { x: null, y: null, z: null }, yaw: null }); });
  const l = loaded(open(holes));
  assert.deepEqual(l.state, rich());
  assert.deepEqual([l.where.position, l.where.yaw], [{ x: 0, y: 0, z: 0 }, 0], 'which the Game answers with the main gate');

  const early = disk();
  open(early).write(saveOf());
  tamper(early, (s) => { for (const k of ['collectibles', 'unlockedRespawns', 'missions']) delete (s as unknown as Record<string, unknown>)[k]; });
  const { state } = loaded(open(early));
  assert.deepEqual([state.money, state.progress, state.collectibles.size, state.respawns.size, state.missions], [54_321, rich().progress, 0, 0, {}]);

  // Wrong is not the same as missing.
  const wrong = disk();
  open(wrong).write(saveOf());
  tamper(wrong, (s) => { Object.assign(s, { collectibles: { 0: 'tiger:aegi' } }); });
  assert.equal(load(open(wrong)).status, 'damaged');
});

test('storage: names that reach into prototypes are dropped at every depth, and the rest stays', () => {
  const d = disk(), evil = '"__proto__":{"state":"active","step":0,"best":null,"polluted":1},"constructor":{"state":"active","step":0,"best":null},"prototype":{"state":"done","step":0,"best":1},';
  open(d).write(saveOf());
  d.data.set(KEY, d.data.get(KEY)!.replace('"missions":{', '"missions":{' + evil).replace('"progress":{', '"progress":{"__proto__":{"polluted":1},"constructor":7,').replace('"player":{', '"player":{"__proto__":{"polluted":1},'));
  const p = open(d), { state } = loaded(p);
  assert.deepEqual(state, rich());
  for (const o of [state.missions, state.progress]) { assert.equal(Object.getPrototypeOf(o), Object.prototype); assert.deepEqual(['__proto__', 'constructor', 'prototype'].filter((k) => Object.hasOwn(o, k)), []); }
  assert.equal(({} as { polluted?: number }).polluted, undefined);
  p.write(saveOf(state));
  assert.doesNotMatch(d.data.get(KEY)!, /__proto__|constructor|prototype/);
});

// ---- storage that refuses

test('storage: when it is full nothing is thrown, the old save stays whole, and the game goes on with the new one', () => {
  const d = disk(), told: string[] = [], p = open(d, told);
  p.write(saveOf(rich(1000)));
  d.room = 10;
  for (let i = 1; i <= 5; i++) p.write(saveOf(rich(1000 + i)));
  assert.equal(loaded(p).state.money, 1005, 'in this session');
  assert.equal(loaded(open(d)).state.money, 1000, 'on the disk');
  assert.equal(told.length, 1, 'said once, and not at every autosave');
  d.room = Infinity;
  p.write(saveOf(rich(2000)));
  assert.equal(loaded(open(d)).state.money, 2000);
  d.room = 10;
  p.write(saveOf(rich(3000)));
  assert.equal(told.length, 2, 'a new failure is said again');
});

test('storage: with room for a single save the backup gives way', () => {
  const d = disk(), told: string[] = [], p = open(d, told);
  p.write(saveOf(rich(1000)));
  p.write(saveOf(rich(2000)));
  d.room = Math.round(d.data.get(KEY)!.length * 1.5);
  p.write(saveOf(rich(3000)));
  assert.equal(loaded(open(d)).state.money, 3000);
  assert.deepEqual(told, []);
});

test('storage: a save that does not fit even alone leaves all three entries as they were', () => {
  const d = disk(), p = open(d);
  p.write(saveOf(rich(1000)));
  d.data.set(KEY, d.data.get(KEY)!.slice(0, 50));
  p.write(saveOf(rich(2000)));
  p.write(saveOf(rich(3000)));
  const before = new Map(d.data), huge = rich(4000);
  assert.deepEqual([...before.keys()].sort(), [KEY, BACKUP, DAMAGED].sort());
  d.room = [...before.values()].reduce((n, t) => n + t.length, 0);
  for (let i = 0; i < 400; i++) huge.progress['visit.somewhere.' + i] = 1;
  p.write(saveOf(huge));
  assert.equal(d.data.get(KEY), before.get(KEY));
  assert.equal(d.data.get(DAMAGED), before.get(DAMAGED));
  assert.ok(load({ ...open(d), read: () => ({ status: 'ok', save: JSON.parse(d.data.get(BACKUP)!) }) }).status === 'loaded');
  assert.equal(loaded(p).state.money, 4000);
});

test('storage: forbidden storage neither throws nor keeps anybody from playing and saving in this session', () => {
  const d = disk(), told: string[] = [], p = open(d, told);
  d.denied = true;
  assert.equal(p.read().status, 'empty');
  assert.equal(load(p).status, 'new');
  p.write(saveOf(rich(7000)));
  assert.equal(loaded(p).state.money, 7000);
  p.clear();
  assert.equal(p.read().status, 'empty');
  assert.ok(told.length >= 1);
});

test('storage: a page that may not touch localStorage at all still gets a storage', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const as = (o: PropertyDescriptor): SavePort => { Object.defineProperty(globalThis, 'localStorage', { configurable: true, ...o }); return port.createSave(port.browserStorage(), () => {}); };
  try {
    for (const o of [{ get(): Storage { throw new DOMException('denied', 'SecurityError'); } }, { value: null }, { value: undefined }]) {
      const p = as(o);
      assert.equal(p.read().status, 'empty');
      p.write(saveOf());
      assert.equal(loaded(p).state.money, 54_321);
    }
    const d = disk();
    as({ value: d }).write(saveOf());
    assert.ok(d.data.has(KEY), 'and the real one when it is there');
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test('storage: a new term leaves nothing behind that could come back', () => {
  const d = disk(), p = open(d);
  p.write(saveOf(rich(1000)));
  p.write(saveOf(rich(2000)));
  p.clear();
  assert.equal(d.data.size, 0);
  assert.equal(p.read().status, 'empty');

  // The same when a tool removes only the main entry.
  p.write(saveOf(rich(1000)));
  p.write(saveOf(rich(2000)));
  d.data.delete(KEY);
  assert.equal(p.read().status, 'empty');
  p.write(saveOf(newState()));
  d.data.set(KEY, '{');
  assert.equal(load(open(d)).status, 'damaged', 'the backup of the old term is gone');
});

// ---- rules of money

test('economy: damaged counters and amounts never turn into a sum that is no number', () => {
  assert.equal(economy.payout(8000, 0.5), 8000);
  assert.equal(economy.payout(8000, 1.9), 6800);
  assert.equal(economy.payout(8000, NaN), 8000);
  assert.equal(economy.payout(8000, 0, NaN), 8000);
  assert.equal(economy.payout(NaN, 0, 300), 300);
  assert.equal(economy.hospitalFee(NaN, 5, false), 0);
  assert.equal(economy.captureFee(NaN), 0);
  assert.equal(economy.shopIncome(4, NaN), 0);
  assert.equal(economy.shopIncome(NaN, 1), 0);
});

test('economy: a balance stays a whole number between nothing and the most that load() takes', () => {
  const table: [balance: number, amount: number, after: number][] = [
    [1000, 500, 1500], [1000, -400, 600], [1000, -1000, 0], [1000, -1001, 0], [1000, 0.4, 1000], [1000, 99.5, 1100],
    [1000, NaN, 1000], [1000, Infinity, 1000], [1000, -Infinity, 1000], [NaN, 500, 500], [-20, 500, 480], [-20, 0, 0], [MOST - 100, 500, MOST], [MOST + 7, 0, MOST],
  ];
  for (const [balance, amount, after] of table) assert.equal(economy.balanceAfter(balance, amount), after, balance + ' and ' + amount);
});

// ---- the running game

const content = (() => {
  const read = (n: string): unknown => JSON.parse(readFileSync(new URL('public/content/' + n + '.json', ROOT), 'utf8'));
  return checkContent({
    activities: read('activities'), map: read('map'), opening: read('opening'),
    missions: (['story', 'side'] as const).flatMap((d) => (read(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: read(d + '/' + n) }))),
  }, contentSpecs);
})();
const DONE: SaveV1['missions'] = { opening: { state: 'done', step: 10, best: 300 }, ...Object.fromEntries([...content.activities, ...content.missions].map((m) => [m.id, { state: 'done' as const, step: 0, best: 1 }])) };
const mute = <T>(): T => new Proxy({}, { get: () => () => {} }) as T;

/** The real Game, events and saves on endless flat ground. Only physics and the map are stand-ins. */
function bench(o: { money?: number; progress?: Record<string, number>; disk?: Disk } = {}) {
  const d = o.disk ?? disk(), told: string[] = [], save = open(d, told), entities = createEntityStore(), events = createEventBus((where, e) => { throw new Error(where, { cause: e }); }), paid: { delta: number; reason: string }[] = [];
  if (!d.data.has(KEY)) save.write({ version: 1, seed: 7, savedAt: '', clockMinutes: 750, player: { position: { x: 250, y: 0, z: 900 }, yaw: 0, health: 100, money: o.money ?? 3000, credits: 0, warningPoints: 0 }, missions: structuredClone(DONE), collectibles: [], unlockedRespawns: [], progress: { ...o.progress } });
  events.on('money.changed', (e) => { paid.push({ delta: e.delta, reason: e.reason }); });
  const world = {
    bounds: { minX: -1200, minZ: -800, maxX: 400, maxZ: 1000 }, buildings: [], roads: [], pois: [], areas: [], points: [], holes: [], attribution: [],
    terrainHeight: () => 0, ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }), surfaceParams: (q: keyof typeof SURFACE_PARAMS) => SURFACE_PARAMS[q],
    nearestRoad: () => null, route: () => null, building: () => null, buildingAt: () => null, buildingsIn: () => 0, findByName: () => [], registerFloor: () => () => {},
  } as unknown as WorldQuery;
  const move = (id: EntityId, x: number, z: number): void => { entities.mutate(id, 'physics', (e) => { e.position = { x, y: 0, z }; }); }, characters = new Map<number, unknown>();
  const physics = {
    createCharacter(id: EntityId) { const c = { id, setInput() {}, setProfile() {}, profile: 'foot', grounded: true, surface: 'stone', velocity: { x: 0, y: 0, z: 0 }, stamina: 1, thrown: null, landingSpeed: 0, feel: { shock: 0 }, teleport(p: { x: number; z: number }) { move(id, p.x, p.z); } }; characters.set(id, c); return c; },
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
  const id = entities.spawn(EntityKind.Player, { authority: 'physics', position: { x: 250, y: 0, z: 900 }, yaw: 0, health: 100 });
  physics.createCharacter(id);
  const game = new Game(s, content);
  let tick = 0, busy: string | null = null;
  s.hud.screen = 'playing';
  const step = (n = 1): void => { for (let i = 0; i < n; i++) { const c = { tick: ++tick, dt: 1 / 60, timeS: tick / 60 }; game.script(c); game.resolve(c); events.flush(); } };
  step();
  return {
    s, d, told, game, paid, step,
    go: (x: number, z: number): void => { move(id, x, z); },
    /** Rules see a mission without its script running. */
    mission(on: string | null): void { busy = on; Object.defineProperty(game.missions, 'running', { get: () => busy, configurable: true }); },
    drive(): EntityId { const v = entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'taxi', position: { ...entities.get(id)!.position } }); entities.mutate(id, 'physics', (e) => { e.vehicle = v; }); return v; },
    park(v: EntityId, x: number, z: number): void { move(v, x, z); move(id, x, z); },
    onDisk: () => loaded(open(d)).state,
    of: (reason: string): number[] => paid.filter((p) => p.reason === reason).map((p) => p.delta),
    end(): void { game.dispose(); },
  };
}

test('running Game: a broken place or counter does not cost the player the game', () => {
  const b = bench({ money: 25_000, progress: { [delivery.DONE_KEY]: 3 } });
  b.game.g.progress['npc.mood'] = NaN;
  b.s.entities.mutate(b.s.entities.playerId, 'physics', (e) => { e.position = { x: NaN, y: NaN, z: NaN }; });
  b.game.save();
  const again = bench({ disk: b.d });
  assert.equal(again.game.g.money, 25_000);
  assert.equal(again.game.g.progress[delivery.DONE_KEY], 3);
  b.end();
  again.end();
});

test('delivery: the same order is paid once, also when the storage is full', () => {
  for (const full of [false, true]) {
    const b = bench(), job = new DeliveryController(b.s, mute<DeliverySynth>()), hub = delivery.PICKUP_HUBS[0]!;
    job.attach(b.game);
    b.go(...hub.at);
    assert.equal(job.start(hub), true);
    assert.equal(job.start(hub), false, 'no second order meanwhile');
    b.go(...job.active!.drop.at);
    if (full) b.d.room = 10;
    const { order } = job.active!;
    assert.equal(job.deliver(), true);
    assert.equal(job.deliver(), false);
    assert.equal(job.cancel('quit'), false, 'nothing is left to give back');
    b.step(3);
    const paid = b.of(delivery.PAY_REASON);
    assert.equal(paid.length, 1);
    assert.ok(paid[0]! >= order.basePay);
    assert.equal(b.game.g.money, 3000 + paid[0]!);
    assert.deepEqual([job.doneCount, job.earned, job.receipt?.paid], [1, paid[0], paid[0]]);
    assert.equal(b.onDisk().money, full ? 3000 : 3000 + paid[0]!);
    assert.equal(b.onDisk().progress[delivery.DONE_KEY], full ? undefined : 1, 'pay and mark are saved together or not at all');
    job.dispose();
    b.end();
  }
});

test('delivery: an order that is given back or late pays nothing afterwards', () => {
  const b = bench(), job = new DeliveryController(b.s, mute<DeliverySynth>()), hub = delivery.PICKUP_HUBS[0]!;
  job.attach(b.game);
  b.go(...hub.at);
  job.start(hub);
  const { at } = job.active!.drop;
  assert.equal(job.cancel('quit'), true);
  b.go(...at);
  assert.equal(job.deliver(), false);
  b.go(...hub.at);
  job.start(hub);
  b.go(...job.active!.drop.at);
  job.tick(1000);
  assert.equal(job.receipt?.failure, 'late');
  assert.equal(job.deliver(), false);
  b.step();
  assert.deepEqual(b.paid, []);
  job.dispose();
  b.end();
});

test('delivery and taxi: counters out of all measure stay counters', () => {
  // The map and the phone show such a number as no delivery at all.
  assert.equal(delivery.countOf(1e300), 0);
  for (const countOf of [delivery.countOf, taxi.countOf]) {
    assert.deepEqual([NaN, Infinity, -4, '7', null, undefined, 7.9].map(countOf), [0, 0, 0, 0, 0, 0, 7]);
    assert.ok(Number.isSafeInteger(countOf(1e300) + 1));
  }
});

test('taxi: a ride and its title are paid once, also after loading', () => {
  const b = bench({ progress: { [taxi.DONE_KEY]: taxi.TITLE_RIDES - 1 } }), cab = new TaxiController(b.s, mute<TaxiSynth>()), stand = taxi.STANDS[0]!, v = b.drive();
  cab.attach(b.game);
  b.park(v, ...stand.at);
  assert.equal(cab.start(stand.id), true);
  assert.equal(cab.start(stand.id), false);
  b.park(v, ...cab.active!.to.at);
  assert.equal(cab.arrive(), true);
  assert.equal(cab.arrive(), false);
  assert.equal(cab.cancel('quit'), false);
  b.step(3);
  assert.equal(b.of(taxi.PAY_REASON).length, 1);
  assert.deepEqual(b.of(taxi.TITLE_REASON), [taxi.TITLE_WON]);
  assert.equal(b.onDisk().money, b.game.g.money);

  const c = bench({ disk: b.d }), next = new TaxiController(c.s, mute<TaxiSynth>()), w = c.drive();
  next.attach(c.game);
  c.park(w, ...stand.at);
  assert.equal(next.start(stand.id), true);
  c.park(w, ...next.active!.to.at);
  assert.equal(next.arrive(), true);
  c.step();
  assert.deepEqual(c.of(taxi.TITLE_REASON), []);
  assert.equal(next.doneCount, taxi.TITLE_RIDES + 1);
  for (const q of [cab, next]) q.dispose();
  b.end();
  c.end();
});

test('badges: found once, paid once, and the find is reported although the storage is full', () => {
  const b = bench(), badges = new BadgeTracker(b.s);
  badges.reset();
  badges.attach(b.game);
  b.d.room = 10;
  assert.equal(badges.collect(0)?.rewardWon, BADGE_REWARD_WON);
  assert.equal(badges.collect(0), null);
  b.d.room = Infinity;
  b.game.save();
  const c = bench({ disk: b.d }), again = new BadgeTracker(c.s);
  again.reset();
  again.attach(c.game);
  assert.equal(again.collect(0), null);
  assert.deepEqual([again.count, c.game.g.money], [1, 3000 + BADGE_REWARD_WON]);
  b.end();
  c.end();
});

test('badges: one found during a mission reaches the last save with its money, even for the richest player', () => {
  for (const [money, after] of [[3000, 3000 + BADGE_REWARD_WON], [MOST - 500, MOST]] as const) {
    const b = bench({ money }), badges = new BadgeTracker(b.s);
    badges.attach(b.game);
    b.mission('race');
    assert.ok(badges.collect(3));
    const { state } = loaded(open(b.d));
    assert.equal(state.money, after);
    assert.equal(state.progress[badgeKey(TIGER_BADGES[3]!.id)], 1);
    assert.deepEqual(b.told, [], 'in its range from the start, without any repair');
    b.end();
  }
});

test('codex: an entry is paid once and announced although the storage is full', () => {
  const b = bench(), codex = new CampusCodexTracker(b.s), seen: string[][] = [];
  codex.reset();
  codex.attachGame(b.game);
  codex.scan();
  codex.onUpdate((u) => { seen.push(u.unlocked.map((m) => m.id)); });
  b.d.room = 10;
  b.go(0, 0);
  const u = codex.scan();
  assert.ok(u && u.unlocked.some((m) => m.id === 'visit_main_gate') && u.rewardWon > 0);
  assert.equal(seen.length, 1);
  const { money } = b.game.g;
  assert.equal(codex.scan(), null);
  assert.equal(b.game.g.money, money);
  b.end();
});

test('codex: looking at it before the Game has read its save leaves the saved balance alone', () => {
  const d = disk();
  open(d).write(saveOf(rich(50_000)));
  const b = bench({ disk: d });
  // Behind the title nobody has written the balance into the HUD yet.
  b.s.hud.screen = 'title';
  b.s.hud.money = 0;
  const codex = new CampusCodexTracker(b.s);
  codex.reset();
  const u = codex.scan();
  assert.ok(u && u.unlocked.length > 0);
  assert.equal(b.onDisk().money, 50_000 + u.rewardWon + u.bonusWon);
  assert.equal(b.onDisk().progress[taxi.DONE_KEY], 11);
  b.end();
});

test('codex: what was earned stays a number', () => {
  const b = bench(), codex = new CampusCodexTracker(b.s);
  codex.attachGame(b.game);
  for (const delta of [700, NaN, -300, Infinity]) codex.onMoney({ delta, balance: 0, reason: 'race' });
  assert.equal(b.game.g.progress[CODEX_EARNED_KEY], 700);
  b.end();
});

// ---- the real map

const DATA = ['world.json', 'nav.bin'].map((f) => new URL('public/data/' + f, ROOT));
const real = { skip: DATA.every((f) => existsSync(f)) ? false : 'public/data is not here' };
const realMap = () => { const raw = JSON.parse(readFileSync(DATA[0]!, 'utf8')) as WorldFile, nav = readFileSync(DATA[1]!); return { raw, world: createWorld(raw, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer) }; };
const PLACES: readonly { id: string; at: P2; mode: 'walk' | 'drive' }[] = [
  ...[...delivery.PICKUP_HUBS, ...delivery.DROP_SPOTS].map((q) => ({ id: 'delivery ' + q.id, at: q.at, mode: 'walk' as const })),
  ...taxi.TAXI_STOPS.map((q) => ({ id: 'taxi ' + q.id, at: q.at, mode: 'drive' as const })),
  ...TIGER_BADGES.map((q) => ({ id: 'badge ' + q.id, at: q.at, mode: 'walk' as const })),
];
function inRing([x, z]: P2, ring: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[i]!, [bx, bz] = ring[j]!; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside; }
  return inside;
}

test('map: all 34 places lie on the map, on level ground, outside of buildings, openings and water', real, () => {
  const { raw, world } = realMap(), { minX, minZ, maxX, maxZ } = world.bounds, bad: string[] = [];
  assert.equal(PLACES.length, 34);
  for (const { id, at, mode } of PLACES) {
    const g = world.ground(...at);
    if (!(at[0] > minX && at[0] < maxX && at[1] > minZ && at[1] < maxZ)) bad.push(id + ' is off the map');
    if (!g || g.normal.y < 0.95 || ['water', 'ice', 'indoor'].includes(g.surface)) bad.push(id + ' stands on ' + (g?.surface ?? 'nothing'));
    if (g && (g.surface === 'asphalt') !== (mode === 'drive')) bad.push(id + ' is on the wrong side of the kerb');
    for (const q of raw.buildings) if (inRing(at, q.ring)) bad.push(id + ' is inside ' + (q.name ?? q.id));
    for (const h of raw.holes) if (inRing(at, h.ring)) bad.push(id + ' is in the opening ' + h.id);
  }
  assert.deepEqual(bad, []);
});

test('map: the way of every order and every ride ends at its destination', real, () => {
  const { world } = realMap(), bad: string[] = [];
  const way = (id: string, a: P2, b: P2, mode: 'walk' | 'drive'): void => {
    const p = world.route({ x: a[0], y: 0, z: a[1] }, { x: b[0], y: 0, z: b[1] }, mode), end = p?.at(-1);
    if (!end) bad.push(id + ': no way'); else if (Math.hypot(end.x - b[0], end.z - b[1]) > taxi.STOP_RADIUS_M) bad.push(id + ': ends too far away');
  };
  for (const q of delivery.DELIVERY_ORDERS) way(q.id, delivery.hubOf(q.hubId).at, delivery.dropOf(q.dropId).at, 'walk');
  for (const q of taxi.TAXI_RIDES) way(q.id, taxi.stopOf(q.from).at, taxi.stopOf(q.to).at, 'drive');
  for (const q of TIGER_BADGES) way(q.id, [0, 0], q.at, 'walk');
  assert.deepEqual(bad, []);
});
