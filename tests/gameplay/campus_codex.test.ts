/** GameModule 'campus_codex': catalog, automatic unlocking, rewards, titles, saving, keys and the wiring patch. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { createCampusAnimals, campusAnimalsOf } from '../../src/actors/campus_animals/index.ts';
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
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import type { Surface, WorldQuery } from '../../src/contracts/world.ts';
import {
  ALLOWANCE_TARGET_WON,
  CAMPUS_CODEX_CSS,
  campusCodexOf,
  CODEX_CATEGORIES,
  CODEX_COUNT,
  CODEX_EARNED_KEY,
  CODEX_MILESTONES,
  CODEX_MISSIONS_KEY,
  CODEX_RANK_KEY,
  CODEX_RANK_REASON,
  CODEX_RANKS,
  CODEX_REWARD_REASON,
  codexKey,
  createCampusCodex,
  milestoneById,
  rankIndexFor,
  ZONES,
} from '../../src/gameplay/campus_codex/index.ts';
import type { CampusCodexAPI } from '../../src/gameplay/campus_codex/index.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { Game } from '../../src/gameplay/game.ts';
import { contentSpecs } from '../../src/gameplay/module.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../../src/gameplay/photo_challenge/index.ts';
import { load } from '../../src/gameplay/save.ts';
import { SEATS } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions, worldInteractionsOf } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { SURFACE_PARAMS } from '../../src/world/surface.ts';

const FAR = { x: 250, z: 900 };
const NOON = 12 * 60 + 30, NIGHT = 21 * 60 + 30;

function saveWith(progress: Record<string, number> = {}, over: Partial<SaveV1> = {}): SaveV1 {
  return {
    version: 1, seed: 7, savedAt: '2026-12-23T00:00:00.000Z', clockMinutes: NOON,
    player: { position: { x: FAR.x, y: 0, z: FAR.z }, yaw: 0, health: 100, money: 3000, credits: 0, warningPoints: 0 },
    missions: { opening: { state: 'done', step: 10, best: 300 } }, collectibles: [], unlockedRespawns: [], progress, ...over,
  };
}

interface Bench {
  s: Services;
  storage: Map<string, string>;
  paid: { delta: number; reason: string }[];
  flush(): void;
  moveTo(x: number, z: number): void;
  stored(): SaveV1;
  setSurface(v: Surface): void;
}

/** Real save, events, entities and environment on flat ground; the player stands far from every zone at half past twelve. */
function bench(save: SaveV1 | null = null, storage = new Map<string, string>()): Bench {
  const port = createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  if (save) port.write(save);
  const entities = createEntityStore();
  const events = createEventBus((where, e) => { throw new Error(where, { cause: e }); });
  const paid: Bench['paid'] = [];
  events.on('money.changed', (e) => { paid.push({ delta: e.delta, reason: e.reason }); });
  const hud = emptyHud();
  hud.screen = 'playing';
  hud.money = save?.player.money ?? 3000;
  let surface: Surface = 'stone';
  const world = {
    bounds: { minX: -1200, minZ: -800, maxX: 400, maxZ: 1000 }, buildings: [], roads: [], pois: [], areas: [], points: [], holes: [], attribution: [],
    terrainHeight: () => 0, ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface, placeId: null }), surfaceParams: (q: Surface) => SURFACE_PARAMS[q],
    nearestRoad: () => null, route: () => null, building: () => null, buildingAt: () => null, buildingsIn: () => 0, findByName: () => [], registerFloor: () => () => {},
  } as unknown as WorldQuery;
  const move = (id: EntityId, p: { x: number; y: number; z: number }, yaw: number): void => { entities.mutate(id, 'physics', (e) => { e.position = { ...p }; e.yaw = yaw; }); };
  const characters = new Map<number, unknown>();
  const physics = {
    createCharacter(id: EntityId) {
      const c = { id, setInput() {}, setProfile() {}, profile: 'foot', grounded: true, surface: 'stone', velocity: { x: 0, y: 0, z: 0 }, stamina: 1, thrown: null, landingSpeed: 0, feel: {}, teleport(p: { x: number; y: number; z: number }, yaw: number) { move(id, p, yaw); } };
      characters.set(id, c);
      return c;
    },
    createVehicle: (id: EntityId, _a: string, p: { x: number; y: number; z: number }, yaw: number) => { move(id, p, yaw); return { id, setInput() {}, teleport() {} }; },
    vehicle: () => null, character: (id: number) => characters.get(id) ?? null, remove() {}, addStatic: () => 0, addDynamic() {}, addProxy() {}, removeOwner() {},
    raycast: () => null, sphereCast: (_o: unknown, _d: unknown, _r: number, max: number) => max, impulse() {},
  } as unknown as Services['physics'];
  const environment = createEnvironment().port;
  environment.setClock(NOON);
  const s = {
    world, physics, sim: createEmptySim(), materials: {}, environment, entities, events, input: createInput().port, assets: { all: () => [], has: () => false },
    places: null, quality: createQuality('medium'), save: port, hud, scene: new Scene(), camera: new PerspectiveCamera(), random: createRandom(42).stream,
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, (w, e) => { throw new Error(w, { cause: e }); }).registry;
  const id = entities.spawn(EntityKind.Player, { authority: 'physics', position: { x: FAR.x, y: 0, z: FAR.z }, yaw: 0, health: 100 });
  physics.createCharacter(id, { x: FAR.x, y: 0, z: FAR.z }, 0);
  return {
    s, storage, paid, flush: () => { events.flush(); }, moveTo: (x, z) => { move(id, { x, y: 0, z }, 0); },
    stored: () => { const r = port.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; }, setSurface: (v) => { surface = v; },
  };
}

async function start(b: Bench): Promise<{ mod: GameModule; api: CampusCodexAPI }> {
  const mod = createCampusCodex(b.s, { headless: true });
  await mod.init();
  return { mod, api: campusCodexOf(b.s)!.api };
}
const step = (mod: GameModule, dt = 0.5, tick = 1): void => { mod.tick?.script?.({ tick, dt, timeS: tick * dt }); };
const ids = (u: { unlocked: readonly { id: string }[] } | null): string[] => (u?.unlocked ?? []).map((m) => m.id);
/** Marks for the first n milestones. */
const marks = (n: number): Record<string, number> => Object.fromEntries(CODEX_MILESTONES.slice(0, n).map((m) => [codexKey(m.id), 1]));

function fakeWindow(): { win: EventTarget & { __campusCodex?: CampusCodexAPI }; press(code: string, over?: object): Event; restore(): void } {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'window'), win = new EventTarget() as EventTarget & { __campusCodex?: CampusCodexAPI };
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  return {
    win,
    press(code, over = {}) {
      const { target, ...rest } = over as { target?: object }, e = Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...rest });
      if (target) Object.defineProperty(e, 'target', { value: target });
      win.dispatchEvent(e);
      return e;
    },
    restore() { if (had) Object.defineProperty(globalThis, 'window', had); else delete (globalThis as { window?: unknown }).window; },
  };
}

// ---- catalog

test('catalog: 25 milestones, 6/4/6/5/4 per category', () => {
  assert.equal(CODEX_MILESTONES.length, 25);
  assert.equal(CODEX_COUNT, 25);
  assert.deepEqual(CODEX_CATEGORIES.map((c) => CODEX_MILESTONES.filter((m) => m.category === c.id).length), [6, 4, 6, 5, 4]);
});

test('catalog: ids and titles are unique and no id is taken by the bookkeeping keys', () => {
  assert.equal(new Set(CODEX_MILESTONES.map((m) => m.id)).size, 25);
  assert.equal(new Set(CODEX_MILESTONES.map((m) => m.title)).size, 25);
  const kept = [CODEX_RANK_KEY, CODEX_EARNED_KEY, CODEX_MISSIONS_KEY];
  for (const m of CODEX_MILESTONES) {
    assert.match(m.id, /^[a-z_]+$/);
    assert.ok(!kept.includes(codexKey(m.id)), m.id);
    assert.ok(m.hint.length >= 10, m.id);
    assert.equal(milestoneById(m.id), m);
  }
});

test('catalog: every reward is between 500 and 2,000 won', () => {
  for (const m of CODEX_MILESTONES) assert.ok(m.rewardWon >= 500 && m.rewardWon <= 2000, m.id);
});

const worldUrl = new URL('../../public/data/world.json', import.meta.url);
test('catalog: every zone lies on the real map and is mostly outside buildings', { skip: existsSync(worldUrl) ? false : 'public/data/world.json is not here' }, () => {
  const w = JSON.parse(readFileSync(worldUrl, 'utf8')) as { bounds: number[]; buildings: { id: string; name?: string; ring: [number, number][] }[] };
  const inRing = (x: number, z: number, ring: [number, number][]): boolean => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i]!, [c, d] = ring[j]!; if ((b > z) !== (d > z) && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit; }
    return hit;
  };
  for (const [name, zones] of Object.entries(ZONES)) for (const q of zones) {
    assert.ok(q.x - q.r > w.bounds[0]! && q.z - q.r > w.bounds[1]! && q.x + q.r < w.bounds[2]! && q.z + q.r < w.bounds[3]!, name + ' leaves the map');
    let open = 0, all = 0;
    for (let i = -5; i <= 5; i++) for (let k = -5; k <= 5; k++) {
      const x = q.x + (i / 5) * q.r, z = q.z + (k / 5) * q.r;
      if (Math.hypot(x - q.x, z - q.z) > q.r) continue;
      all++;
      if (!w.buildings.some((b) => inRing(x, z, b.ring))) open++;
    }
    assert.ok(open / all >= 0.5, name + ' is open to ' + (open / all).toFixed(2));
  }
});

// ---- unlocking

test('places: walking through the campus unlocks the six exploration entries one by one', async () => {
  const b = bench(), { mod, api } = await start(b);
  assert.equal(api.scan(), null);
  const walk: [string, number, number][] = [
    ['visit_main_gate', 0, 0], ['visit_central_plaza', -29.5, -50], ['visit_main_hall', -165, -150],
    ['visit_democracy_plaza', -165, 160], ['visit_squirrel_path', -225, -108], ['visit_anam_quarter', -415, 380],
  ];
  for (const [id, x, z] of walk) { b.moveTo(x, z); assert.deepEqual(ids(api.scan()), [id]); }
  assert.equal(api.snapshot().categories.explore.count, 6);
  mod.dispose();
});

test('places: each of 법후, 참살이길 and 안암병원 opens the district entry, the start point opens only the gate', async () => {
  for (const [x, z] of [[35, -535], [-410, 425], [-620, 115]] as const) {
    const b = bench(), { mod, api } = await start(b);
    b.moveTo(x, z);
    assert.deepEqual(ids(api.scan()), ['visit_anam_quarter']);
    mod.dispose();
  }
  const b = bench(), { mod, api } = await start(b);
  b.moveTo(0, 0);
  assert.deepEqual(ids(api.scan()), ['visit_main_gate']);
  mod.dispose();
});

test('animals: squirrels and pigeons are met on foot, not from a vehicle', async () => {
  const b = bench(), { mod, api } = await start(b), me = b.s.entities.playerId;
  const seat = (v: EntityId | null): void => { b.s.entities.mutate(me, 'physics', (e) => { e.vehicle = v; }); };
  seat(99 as EntityId);
  b.moveTo(-213, -128);
  assert.deepEqual(ids(api.scan()), ['visit_squirrel_path']);
  seat(null);
  assert.deepEqual(ids(api.scan()), ['meet_squirrel']);
  b.moveTo(-42, 5);
  assert.deepEqual(ids(api.scan()), ['meet_pigeons']);
  mod.dispose();
});

test('animals: petting a dog of the running campus_animals module counts', async () => {
  const b = bench(), animals = createCampusAnimals(b.s, { headless: true });
  await animals.init();
  const { mod, api } = await start(b);
  assert.equal(api.scan(), null);
  const pets = campusAnimalsOf(b.s)!;
  assert.equal(pets.petDog(pets.dogs()[0]!.spec.id).performed, true);
  assert.deepEqual(ids(api.scan()), ['pet_dog']);
  mod.dispose();
  animals.dispose();
});

test('time: the night entries stay shut by day', async () => {
  const b = bench(), { mod, api } = await start(b), { environment } = b.s;
  b.moveTo(-410, 425);
  assert.deepEqual(ids(api.scan()), ['visit_anam_quarter']);
  b.moveTo(-160, 148);
  assert.deepEqual(ids(api.scan()), ['visit_democracy_plaza']);
  environment.setClock(NIGHT);
  assert.deepEqual(ids(api.scan()), ['night_democracy']);
  b.moveTo(-410, 425);
  assert.deepEqual(ids(api.scan()), ['night_chamsari']);
  mod.dispose();
});

test('time: the bell counts on the hour near the main hall only', async () => {
  const b = bench(saveWith({ ...marks(3) })), { mod, api } = await start(b), { environment } = b.s;
  const hour = (h: number): string[] => { environment.setClock(h * 60 - 0.3); api.scan(); environment.setClock(h * 60 + 0.2); return ids(api.scan()); };
  assert.deepEqual(hour(14), []);
  b.moveTo(-145, -60);
  assert.deepEqual(ids(api.scan()), [], 'arriving after the hour is too late');
  assert.deepEqual(hour(15), ['main_hall_bell']);
  mod.dispose();
});

test('weather: rain counts on campus, outdoors, while it falls', async () => {
  const b = bench(), { mod, api } = await start(b), { environment } = b.s;
  b.moveTo(-60, -200);
  assert.equal(api.scan(), null);
  environment.setWeather('rain', 0);
  b.setSurface('indoor');
  assert.equal(api.scan(), null);
  b.setSurface('stone');
  b.moveTo(FAR.x, FAR.z);
  assert.equal(api.scan(), null);
  b.moveTo(-60, -200);
  assert.deepEqual(ids(api.scan()), ['rain_campus']);
  mod.dispose();
});

test('saves: marks that other modules already keep unlock their entries at the first scan', async () => {
  const cases: [Record<string, number>, string[]][] = [
    [{ 'cat.beojji': 2 }, ['friend_beojji']],
    [{ 'cat.beojji': 1 }, []],
    [{ printed_report: 1 }, ['print_report']],
    [{ 'vending.drinks': 3 }, ['vending_drink']],
    [{ 'atm.withdrawals': 1 }, ['atm_cash']],
    [{ 'monuments.found': 1, 'monument.tiger_statue': 1 }, ['monument_seen']],
    [{ 'shop.stamps': 4, 'shop.stamps.shop_cu': 2, 'shop.stamps.shop_waffle': 2 }, []],
    [{ 'shop.stamps': 3, 'shop.stamps.shop_cu': 3 }, ['shop_regular']],
    [{ 'regular.shop_cu': 1 }, ['shop_regular']],
    [{ 'npc.affinity.shopkeeper': 3 }, ['shop_regular']],
    [{ 'npc.affinity.professor': 5 }, []],
    [{ 'photo12.count': 1 }, ['photo_first']],
  ];
  for (const [progress, want] of cases) {
    const b = bench(saveWith(progress)), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), want, JSON.stringify(progress));
    mod.dispose();
  }
});

test('photos: 1, 6 and 12 stamps, counted from the single marks as well', async () => {
  const stamps = (n: number): Record<string, number> => Object.fromEntries(ANAM_12_LANDMARKS.slice(0, n).map((l) => [photoStampKey(l.id), 1]));
  for (const [n, want] of [[0, []], [5, ['photo_first']], [6, ['photo_first', 'photo_six']], [12, ['photo_first', 'photo_six', 'photo_all']]] as const) {
    const b = bench(saveWith(stamps(n))), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), want);
    mod.dispose();
  }
});

test('events: a finished mission counts, the opening and failures do not', async () => {
  const b = bench(), { mod, api } = await start(b);
  b.s.events.emit('mission.changed', { id: 'opening', state: 'completed', step: 10 });
  b.s.events.emit('mission.changed', { id: 'race', state: 'failed', step: 0 });
  b.flush();
  assert.equal(api.scan(), null);
  b.s.events.emit('mission.changed', { id: 'race', state: 'completed', step: 0 });
  b.flush();
  assert.deepEqual(ids(api.scan()), ['mission_clear']);
  mod.dispose();
});

test('events: earned money adds up, spending and the own rewards are left out', async () => {
  const b = bench(), { mod, api } = await start(b);
  const money = (delta: number, reason: string): void => { b.s.events.emit('money.changed', { delta, balance: 0, reason }); b.flush(); };
  const value = (): number => api.snapshot().items.find((i) => i.milestone.id === 'allowance_saved')!.value;
  money(ALLOWANCE_TARGET_WON - 1000, 'delivery');
  money(-20_000, 'eat');
  money(9000, CODEX_REWARD_REASON);
  money(9000, CODEX_RANK_REASON);
  assert.equal(value(), ALLOWANCE_TARGET_WON - 1000);
  assert.equal(api.scan(), null);
  money(1000, 'delivery');
  assert.deepEqual(ids(api.scan()), ['allowance_saved']);
  mod.dispose();
});

// ---- rewards and titles

test('rewards: an entry pays once, also after a reload', async () => {
  const b = bench(), first = await start(b);
  b.moveTo(0, 0);
  assert.equal(first.api.scan()?.rewardWon, 500);
  assert.equal(first.api.scan(), null);
  b.moveTo(FAR.x, FAR.z); first.api.scan(); b.moveTo(0, 0);
  assert.equal(first.api.scan(), null);
  b.flush();
  assert.deepEqual(b.paid, [{ delta: 500, reason: CODEX_REWARD_REASON }]);
  assert.equal(b.s.hud.money, 3500);
  first.mod.dispose();

  const again = bench(null, b.storage), second = await start(again);
  again.moveTo(0, 0);
  assert.equal(second.api.isUnlocked('visit_main_gate'), true);
  assert.equal(second.api.scan(), null);
  again.flush();
  assert.deepEqual(again.paid, []);
  second.mod.dispose();
});

test('titles: five titles at 0, 5, 11, 18 and 23 entries', () => {
  assert.deepEqual(CODEX_RANKS.map((r) => [r.title, r.at]), [['새내기 아기호랑이', 0], ['안암 통학러', 5], ['참살이 터줏대감', 11], ['민주광장 핵인싸', 18], ['안암 전설 호랑이', 23]]);
  for (const [n, want] of [[0, 0], [4, 0], [5, 1], [10, 1], [11, 2], [17, 2], [18, 3], [22, 3], [23, 4], [25, 4]] as const) assert.equal(rankIndexFor(n), want, String(n));
});

test('titles: the entry that completes a step promotes and pays the bonus once', async () => {
  for (const [i, rank] of CODEX_RANKS.entries()) {
    if (i === 0) continue;
    // The gate is the entry that is still missing.
    const progress = { ...marks(rank.at), [CODEX_RANK_KEY]: i - 1 };
    delete progress[codexKey('visit_main_gate')];
    const b = bench(saveWith(progress)), { mod, api } = await start(b);
    assert.equal(api.scan(), null);
    assert.equal(api.snapshot().title, CODEX_RANKS[i - 1]!.title);
    assert.equal(api.snapshot().toNext, 1);
    b.moveTo(0, 0);
    const u = api.scan();
    assert.equal(u?.promotedTo, rank.title);
    assert.equal(u.bonusWon, rank.bonusWon);
    assert.equal(api.scan(), null);
    b.flush();
    assert.deepEqual(b.paid, [{ delta: 500, reason: CODEX_REWARD_REASON }, { delta: rank.bonusWon, reason: CODEX_RANK_REASON }]);
    assert.deepEqual(campusCodexOf(b.s)!.drawer.cards.map((c) => c.kind), ['milestone', 'rank']);
    mod.dispose();
  }
});

test('titles: an old save that skips titles gets every bonus on the way and one card for all entries', async () => {
  const stamps = Object.fromEntries(ANAM_12_LANDMARKS.map((l) => [photoStampKey(l.id), 1]));
  const old = { ...stamps, 'cat.beojji': 5, printed_report: 2, 'vending.drinks': 1, 'atm.withdrawals': 1, 'monuments.found': 3, 'shop.stamps.shop_cu': 3 };
  const save = saveWith(old);
  save.player.money = 40_000;
  save.player.position = { x: 0, y: 0, z: 0 };
  const b = bench(save), { mod, api } = await start(b);
  b.moveTo(0, 0);
  b.s.events.emit('mission.changed', { id: 'race', state: 'completed', step: 0 });
  b.flush();
  const u = api.scan();
  assert.equal(u?.count, 12);
  assert.equal(u.promotedTo, '참살이 터줏대감');
  assert.equal(u.bonusWon, CODEX_RANKS[1]!.bonusWon + CODEX_RANKS[2]!.bonusWon);
  const { cards } = campusCodexOf(b.s)!.drawer;
  assert.equal(cards.length, 2);
  assert.match(cards[0]!.title, /12건/);
  mod.dispose();
});

// ---- saving

test('saving: the written save passes load() and carries marks, title and money', async () => {
  const b = bench(saveWith({ printed_report: 1, 'cat.beojji': 3, treatments: 2 })), { mod, api } = await start(b);
  for (const [x, z] of [[0, 0], [-29.5, -50], [-145, -130]] as const) { b.moveTo(x, z); api.scan(); }
  assert.equal(api.snapshot().count, 6, 'the pigeons on the main hall lawn are met on the way');
  const l = load(b.s.save);
  assert.equal(l.status, 'loaded');
  if (l.status !== 'loaded') return;
  assert.equal(l.state.progress[codexKey('visit_main_hall')], 1);
  assert.equal(l.state.progress[CODEX_RANK_KEY], 1);
  assert.equal(l.state.progress.treatments, 2, 'marks of others stay');
  assert.equal(l.state.money, b.s.hud.money);
  mod.dispose();
});

const content = () => {
  const read = (n: string): unknown => JSON.parse(readFileSync(new URL('../../public/content/' + n + '.json', import.meta.url), 'utf8'));
  return checkContent({
    activities: read('activities'), map: read('map'), opening: read('opening'),
    missions: (['story', 'side'] as const).flatMap((d) => (read(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: read(d + '/' + n) }))),
  }, contentSpecs);
};

test('running Game: money, marks and save go through the Game, benches count, and Beojji is read from the stored save', async () => {
  const b = bench(saveWith()), game = new Game(b.s, content()), things = createWorldInteractions(b.s, { headless: true, audioContext: null });
  await things.init();
  const { mod, api } = await start(b);
  const run = (tick: number): void => { const c = { tick, dt: 1 / 60, timeS: tick / 60 }; game.script(c); things.tick?.script?.(c); step(mod, 0.5, tick); game.resolve(c); b.flush(); };
  run(1);
  const money = game.g.money, before = api.snapshot().count;

  assert.equal(worldInteractionsOf(b.s)!.seats.sit(SEATS[16]!), true);
  run(2);
  assert.equal(api.isUnlocked('bench_rest'), true);
  assert.equal(game.g.progress[codexKey('bench_rest')], 1);
  assert.ok(game.g.money > money);
  assert.equal(b.s.hud.money, game.g.money);
  assert.equal(b.stored().progress[codexKey('bench_rest')], 1);
  assert.equal(b.stored().player.money, game.g.money);
  assert.ok(api.snapshot().count > before);

  // street_life writes the affinity into the stored save, past the Game.
  const save = b.stored();
  b.s.save.write({ ...save, progress: { ...save.progress, 'cat.beojji': 2 } });
  for (let t = 3; t < 13; t++) run(t);
  assert.equal(api.isUnlocked('friend_beojji'), true);
  mod.dispose();
  things.dispose();
  game.dispose();
});

test('running Game: nothing unlocks during the opening, and a mission delays only the save', async () => {
  const fresh = bench(), opening = new Game(fresh.s, content()), a = await start(fresh);
  fresh.moveTo(0, 0);
  opening.script({ tick: 1, dt: 1 / 60, timeS: 0 });
  assert.equal(opening.opening.running, true);
  step(a.mod);
  assert.equal(a.api.snapshot().count, 0);
  a.mod.dispose();
  opening.dispose();

  const b = bench(saveWith()), game = new Game(b.s, content()), { mod, api } = await start(b);
  game.script({ tick: 1, dt: 1 / 60, timeS: 0 });
  step(mod);
  let busy: string | null = 'race';
  Object.defineProperty(game.missions, 'running', { get: () => busy, configurable: true });
  b.moveTo(0, 0);
  step(mod);
  assert.equal(api.isUnlocked('visit_main_gate'), true);
  assert.equal(b.stored().progress[codexKey('visit_main_gate')], undefined);
  busy = null;
  step(mod);
  assert.equal(b.stored().progress[codexKey('visit_main_gate')], 1);
  mod.dispose();
  game.dispose();
});

test('tick: scans twice a second, and never behind the title or a menu', async () => {
  const b = bench(), { mod, api } = await start(b);
  b.moveTo(0, 0);
  for (const screen of ['title', 'paused', 'map', 'phone'] as const) { b.s.hud.screen = screen; step(mod, 5); assert.equal(api.snapshot().count, 0, screen); }
  b.s.hud.screen = 'playing';
  step(mod, 0.3);
  assert.equal(api.snapshot().count, 0);
  step(mod, 0.3);
  assert.equal(api.snapshot().count, 1);
  mod.dispose();
});

test('reset: a cleared save starts an empty codex', async () => {
  const b = bench(), { mod, api } = await start(b);
  b.moveTo(0, 0);
  api.scan();
  mod.reset?.(1);
  assert.equal(api.snapshot().count, 1, 'the save still has it');
  b.s.save.clear();
  mod.reset?.(1);
  assert.equal(api.snapshot().count, 0);
  assert.equal(campusCodexOf(b.s)!.drawer.cards.length, 0);
  mod.dispose();
});

// ---- keys, API, page

test('keys: J opens and closes, Escape closes, and the game does not see either', async () => {
  const w = fakeWindow();
  try {
    const b = bench(), { mod, api } = await start(b);
    let seen = 0;
    w.win.addEventListener('keydown', () => { seen++; });
    assert.equal(w.press('Escape').defaultPrevented, false, 'a closed drawer leaves Escape to the pause menu');
    assert.equal(seen, 1);
    w.press('KeyJ'); assert.equal(api.isOpen, true);
    w.press('KeyJ', { repeat: true }); assert.equal(api.isOpen, true);
    w.press('KeyW'); w.press('ArrowRight'); assert.equal(api.isOpen, true);
    w.press('KeyJ'); assert.equal(api.isOpen, false);
    w.press('KeyJ'); w.press('Escape'); assert.equal(api.isOpen, false);
    assert.equal(seen, 1);
    mod.dispose();
  } finally { w.restore(); }
});

test('keys: J is ignored while typing, with modifiers, in menus and in photo mode', async () => {
  const w = fakeWindow(), page = globalThis as { document?: unknown };
  try {
    const b = bench(), { mod, api } = await start(b);
    for (const target of [{ tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { tagName: 'DIV', isContentEditable: true }]) { w.press('KeyJ', { target }); assert.equal(api.isOpen, false); }
    w.press('KeyJ', { ctrlKey: true }); assert.equal(api.isOpen, false);
    for (const screen of ['title', 'paused', 'map', 'phone', 'credits'] as const) { b.s.hud.screen = screen; w.press('KeyJ'); assert.equal(api.isOpen, false, screen); assert.equal(api.open(), false); }
    b.s.hud.screen = 'playing';
    page.document = { querySelector: (q: string) => (q.includes('.pa-photo-active') ? {} : null) };
    w.press('KeyJ'); assert.equal(api.isOpen, false);
    delete page.document;
    w.press('KeyJ'); assert.equal(api.isOpen, true);
    // A menu that opens by itself, for example with a gamepad, closes the drawer.
    b.s.hud.screen = 'map';
    mod.frame?.ui?.({ frameDt: 0.016, alpha: 1, tick: 1 });
    assert.equal(api.isOpen, false);
    mod.dispose();
  } finally { delete page.document; w.restore(); }
});

test('API: window.__campusCodex works and dispose() can run twice', async () => {
  const w = fakeWindow();
  try {
    const b = bench(), { mod, api } = await start(b);
    assert.equal(w.win.__campusCodex, api);
    assert.equal(api.moduleName, 'campus_codex');
    assert.equal(api.milestones.length, 25);
    assert.equal(api.toggle(), true);
    api.select('night');
    assert.equal(api.tab, 'night');
    assert.equal(api.toggle(), false);
    const heard: string[] = [], quiet = api.onUpdate((u) => { heard.push(...ids(u)); });
    b.moveTo(0, 0); api.scan(); quiet(); b.moveTo(-29.5, -60); api.scan();
    assert.deepEqual(heard, ['visit_main_gate']);
    mod.dispose();
    mod.dispose();
    assert.equal(w.win.__campusCodex, undefined);
    assert.equal(campusCodexOf(b.s), null);
    w.press('KeyJ');
    assert.equal(api.isOpen, false);
    assert.equal(api.open(), false);
    b.moveTo(-145, -130);
    step(mod);
    assert.equal(api.scan(), null);
    b.flush();
    assert.equal(b.paid.length, 2);
    await mod.init();
    assert.equal(w.win.__campusCodex, api, 'the module can start again');
    assert.equal(api.isUnlocked('visit_main_gate'), true);
    mod.dispose();
  } finally { w.restore(); }
});

test('cards: they wait behind an open drawer or menu and leave after a few seconds', async () => {
  const b = bench(), { mod, api } = await start(b), { drawer } = campusCodexOf(b.s)!;
  const frames = (s: number): void => { for (let i = 0; i < s * 10; i++) mod.frame?.ui?.({ frameDt: 0.1, alpha: 1, tick: i }); };
  b.moveTo(0, 0); api.scan();
  assert.equal(drawer.cards[0]?.title, '정문 첫 발도장');
  assert.match(drawer.cards[0].note, /₩500/);
  api.open(); frames(10);
  assert.equal(drawer.cards.length, 1);
  api.close(); frames(2);
  assert.equal(drawer.cards.length, 1);
  frames(3);
  assert.equal(drawer.cards.length, 0);
  mod.dispose();
});

test('style: every rule starts at :where(.ccx-root), with the KU colours', () => {
  const css = CAMPUS_CODEX_CSS.replace(/@keyframes ccx-in \{.*\}\s*\}\n/, '').replace(/@media [^{]+\{(.*)\}\n/, '$1');
  const selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(',')).map((q) => q.trim());
  assert.ok(selectors.length > 40);
  for (const q of selectors) assert.ok(q.startsWith(':where(.ccx-root)'), q);
  for (const colour of ['#8b0029', '#f6f1e7', '#1a1715']) assert.ok(CAMPUS_CODEX_CSS.includes(colour), colour);
});

test('wiring: src/app/modules.ts registers campusCodex right after photoChallenge', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const modules = readFileSync(root + 'src/app/modules.ts', 'utf8');
  assert.match(modules, /^import \{ createModule as campusCodex \} from '\.\.\/gameplay\/campus_codex\/module\.ts';$/m);
  assert.match(modules, /^export const MODULES.*photoChallenge, campusCodex, /m);
});
