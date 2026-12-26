/** GameModule 'campus_codex': catalog, automatic unlocking, rewards, titles, saving, keys, the drawer and the wiring patch. */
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
  CLOCK_RADIUS_M,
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
  DEEP_NIGHT_LEVEL,
  milestoneById,
  NIGHT_LEVEL,
  rankIndexFor,
  WATER_RADIUS_M,
  ZONES,
} from '../../src/gameplay/campus_codex/index.ts';
import type { CampusCodexAPI } from '../../src/gameplay/campus_codex/index.ts';
import { BEST_STREAK_KEY, DONE_KEY as DELIVERIES_KEY, EARNED_KEY as DELIVERY_EARNED_KEY, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { DeliveryController } from '../../src/gameplay/anam_delivery_express/controller.ts';
import type { DeliverySynth } from '../../src/gameplay/anam_delivery_express/synth.ts';
import { COMPLETE_KEY as DRIFT_BONUS_KEY, COMPLETE_TITLE as DRIFT_TITLE, DRIFT_ZONES, recordKey as driftKey, TOTAL_STARS as DRIFT_STARS } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { DriftLedger } from '../../src/gameplay/anam_drift_zones/ledger.ts';
import { COMPLETE_TITLE as SPEED_TITLE, MAX_KMH, recordKey, SPEED_TRAPS, TOTAL_STARS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { TrapLedger } from '../../src/gameplay/anam_speed_traps/ledger.ts';
import { ALL_FOUND, FOUND_KEY, TIGER_SITES, TIGER_TOTAL } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { TigerController } from '../../src/gameplay/campus_hidden_tigers/controller.ts';
import { tigerBlockOf } from '../../src/gameplay/campus_hidden_tigers/guards.ts';
import { BEST_STREAK_KEY as TAXI_STREAK_KEY, DONE_KEY as TAXI_KEY, EARNED_KEY as TAXI_EARNED_KEY, STANDS, TITLE as TAXI_TITLE, TITLE_RIDES } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { TaxiController } from '../../src/gameplay/anam_taxi_dispatch/controller.ts';
import type { TaxiSynth } from '../../src/gameplay/anam_taxi_dispatch/synth.ts';
import { ALL_FOUND as ALL_RETURNED, FOUND_KEY as LOST_FOUND_KEY, ITEM_TOTAL, LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { LostFoundController } from '../../src/gameplay/campus_lost_and_found/module.ts';
import { BARISTA_KEY, PRESS_KEY, STUDY_KEY } from '../../src/gameplay/campus_jobs/catalog.ts';
import { ALL_SOLVED, QUESTION_COUNT, QUIZ_SPOTS, SOLVED_KEY } from '../../src/gameplay/campus_quiz/catalog.ts';
import { QuizController } from '../../src/gameplay/campus_quiz/controller.ts';
import { ACE_TITLE, COMPLETE_KEY as RUN_BONUS_KEY, COURSES, recordKey as runKey } from '../../src/gameplay/campus_running_club/catalog.ts';
import { RunController } from '../../src/gameplay/campus_running_club/controller.ts';
import type { RunSynth } from '../../src/gameplay/campus_running_club/synth.ts';
import { CARD_S, REVEAL_MAX_S, RIDES_KEY, STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { ShuttleController } from '../../src/gameplay/campus_shuttle_travel/controller.ts';
import type { ShuttleSynth } from '../../src/gameplay/campus_shuttle_travel/synth.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { Game } from '../../src/gameplay/game.ts';
import type { Kit } from '../../src/gameplay/kit.ts';
import { contentSpecs } from '../../src/gameplay/module.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../../src/gameplay/photo_challenge/index.ts';
import { load } from '../../src/gameplay/save.ts';
import { SEATS } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions, worldInteractionsOf } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { ALL_TASTED, COMPLETE_TITLE as STALL_TITLE, STALL_SITES, TASTED_KEY } from '../../src/places/anam_food_stalls/sites.ts';
import { taste } from '../../src/places/anam_food_stalls/tasting.ts';
import { pointOf as signPoint, ROOF_SIGNS } from '../../src/places/anam_rooftop_signs/sites.ts';
import { CROSSWALK_SITES } from '../../src/places/anam_smart_crosswalks/sites.ts';
import { BoardCollection } from '../../src/places/campus_boards/collection.ts';
import { ALL_READ, BOARD_SITES, COLLECTION_TITLE, READ_KEY } from '../../src/places/campus_boards/sites.ts';
import { createCampusBusking } from '../../src/places/campus_busking/module.ts';
import { ALL_TIPPED, BUSKING_SITES, COOLDOWN_S, COUNT_KEY as TIP_COUNT_KEY, SITE_COUNT as STAGE_COUNT, TIPPED_KEY } from '../../src/places/campus_busking/sites.ts';
import { care } from '../../src/places/campus_cat_shelters/care.ts';
import { ALL_FED, FED_KEY, SHELTER_COUNT, SHELTER_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { ALL_VISITED, BOOTH_COUNT, BOOTH_SITES, VISITED_KEY } from '../../src/places/campus_club_fair/sites.ts';
import { visit } from '../../src/places/campus_club_fair/visits.ts';
import { ALL_READ as ALL_PANELS, HISTORY_SITES, READ_KEY as HISTORY_KEY, SITE_COUNT as PANEL_COUNT } from '../../src/places/campus_history_walk/sites.ts';
import { read as readPanel } from '../../src/places/campus_history_walk/visits.ts';
import { MIST_SITES } from '../../src/places/campus_living_fx/sites.ts';
import { MONUMENT_418_SITE } from '../../src/places/campus_monuments/sites.ts';
import { CHEER_KEY, CheerSpot } from '../../src/places/campus_festival/cheer.ts';
import { PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { createCampusViewpoints } from '../../src/places/campus_viewpoints/module.ts';
import { ALL_SEEN, SEEN_KEY, VIEW_COUNT, VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { SITES as WATER_SITES } from '../../src/places/water_craft/sites.ts';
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

test('catalog: 76 milestones, 19/6/18/21/12 per category', () => {
  assert.equal(CODEX_MILESTONES.length, 76);
  assert.equal(CODEX_COUNT, 76);
  assert.deepEqual(CODEX_CATEGORIES.map((c) => CODEX_MILESTONES.filter((m) => m.category === c.id).length), [19, 6, 18, 21, 12]);
});

test('catalog: ids and titles are unique and no id is taken by the bookkeeping keys', () => {
  assert.equal(new Set(CODEX_MILESTONES.map((m) => m.id)).size, 76);
  assert.equal(new Set(CODEX_MILESTONES.map((m) => m.title)).size, 76);
  const kept = [CODEX_RANK_KEY, CODEX_EARNED_KEY, CODEX_MISSIONS_KEY];
  for (const m of CODEX_MILESTONES) {
    assert.match(m.id, /^[a-z0-9_]+$/);
    assert.ok(!kept.includes(codexKey(m.id)), m.id);
    assert.ok(m.hint.length >= 10, m.id);
    assert.equal(milestoneById(m.id), m);
  }
});

test('catalog: every reward is between 500 and 4,000 won', () => {
  for (const m of CODEX_MILESTONES) assert.ok(m.rewardWon >= 500 && m.rewardWon <= 4000, m.id);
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
  assert.deepEqual(ids(api.scan()), ['night_democracy', 'anam_night_owl']);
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

test('titles: eleven titles at 0, 5, 11, 18, 23, 32, 40, 48, 56, 64 and 72 entries', () => {
  assert.deepEqual(CODEX_RANKS.map((r) => [r.title, r.at, r.bonusWon]), [
    ['새내기 아기호랑이', 0, 0], ['안암 통학러', 5, 1000], ['참살이 터줏대감', 11, 2000], ['민주광장 핵인싸', 18, 3000],
    ['안암 전설 호랑이', 23, 5000], ['안암의 전설', 32, 8000], ['크림슨 마스터', 40, 12_000],
    ['안암 레전드', 48, 15_000], ['고대 백년 수호자', 56, 20_000], ['고려대 불멸의 호랑이', 64, 25_000],
    ['크림슨 안암의 영원한 전설', 72, 30_000],
  ]);
  for (const [n, want] of [[0, 0], [4, 0], [5, 1], [10, 1], [11, 2], [17, 2], [18, 3], [22, 3], [23, 4], [25, 4], [31, 4], [32, 5], [36, 5], [39, 5], [40, 6], [44, 6], [47, 6], [48, 7], [52, 7], [55, 7], [56, 8], [60, 8], [63, 8], [64, 9], [68, 9], [71, 9], [72, 10], [76, 10]] as const) assert.equal(rankIndexFor(n), want, String(n));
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
    assert.equal(api.milestones.length, 76);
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

// ---- the eleven entries of waves 9 and 10

/** Id, title and reward of the first 25 entries as released. Saves and players know them. */
const RELEASED: readonly (readonly [string, string, number])[] = [
  ['visit_main_gate', '정문 첫 발도장', 500], ['visit_central_plaza', '중앙광장 한복판', 500], ['visit_main_hall', '본관 돌계단 아래', 500],
  ['visit_democracy_plaza', '민주광장 입성', 500], ['visit_squirrel_path', '다람쥐길 산책', 500], ['visit_anam_quarter', '안암 생활권 진출', 1000],
  ['friend_beojji', '버찌의 간택', 1500], ['pet_dog', '동네 강아지 쓰다듬기', 1000], ['meet_squirrel', '다람쥐와 눈 맞추기', 500],
  ['meet_pigeons', '비둘기 광장 탐방', 500], ['vending_drink', '자판기 한 캔', 500], ['print_report', '마감 3분 전 출력', 700],
  ['atm_cash', 'ATM 비상금', 500], ['bench_rest', '벤치에서 한숨', 500], ['shop_regular', '참살이 단골', 2000],
  ['monument_seen', '기념비 앞에서', 700], ['photo_first', '안암 12경 첫 스탬프', 500], ['photo_six', '안암 6경 수집', 1500],
  ['photo_all', '안암 12경 완주', 2000], ['mission_clear', '첫 미션 클리어', 1000], ['allowance_saved', '용돈 3만 원', 1500],
  ['night_chamsari', '밤의 참살이길', 1000], ['main_hall_bell', '본관 정각 종소리', 1000], ['rain_campus', '빗속 캠퍼스 산책', 1000],
  ['night_democracy', '민주광장의 밤', 1000],
];
const ADDED: readonly (readonly [string, string, string, number])[] = [
  ['festival_cheer', '입실렌티의 함성', 'photo', 1000], ['barista_first', '안암 카페 알바생', 'life', 700], ['barista_pro', '참살이 바리스타 달인', 'life', 1500],
  ['study_focus', '시험기간 초집중', 'life', 700], ['press_cub', '고대신문 1면 기자', 'photo', 1000], ['press_veteran', '안암 특종 제조기', 'photo', 2000],
  ['science_campus', '자연계 캠퍼스 순례', 'explore', 1000], ['plaza_fountain', '중앙광장 분수 산책', 'explore', 500], ['beophu_alley', '법후 골목 산책가', 'explore', 700],
  ['monument_418', '4.18 기념탑 참배', 'explore', 700], ['anam_night_owl', '안암의 밤을 걷다', 'night', 1000],
];
/** Categories of the first 25, in the order of RELEASED. */
const RELEASED_CATEGORIES: readonly (readonly [string, number])[] = [['explore', 6], ['animal', 4], ['life', 6], ['photo', 5], ['night', 4]];
const V3: readonly (readonly [string, string, string, number])[] = [
  ['campus_waterfall', '캠퍼스 인공폭포 발견', 'explore', 1000], ['eco_pond', '육생비오톱 산책', 'explore', 1000],
  ['board_first', '고대 대자보 첫 열람', 'life', 1000], ['board_all', '안암 소식통', 'life', 2000],
  ['speed_first', '스피드 단속 첫 별점', 'photo', 1000], ['speed_legend', '안암의 전설 드라이버', 'photo', 3000],
  ['stall_first', '밤샘 야식 첫 한 입', 'night', 1000], ['stall_all', '안암 야식 미식가', 'night', 2500],
];
const V4: readonly (readonly [string, string, string, number])[] = [
  ['viewpoint_first', '캠퍼스 첫 조망', 'explore', 1000], ['viewpoint_all', '안암 5대 전망 완주', 'explore', 3000],
  ['shuttle_first', '고대 순환 셔틀 첫 탑승', 'life', 1000], ['shuttle_commuter', '셔틀 단골 통학러', 'life', 2000],
  ['quiz_first', '고대 상식 첫 정답', 'photo', 1000], ['quiz_half', '안암 상식 절반 돌파', 'photo', 2000],
  ['quiz_all', '고대 상식 30문항 완독', 'photo', 4000], ['campus_clock_night', '밤의 캠퍼스 시계탑', 'night', 1500],
];
const V5: readonly (readonly [string, string, string, number])[] = [
  ['history_first', '고대 120년 첫 발걸음', 'explore', 1000], ['history_all', '고려대 120년 역사 완주', 'explore', 3000],
  ['club_fair_first', '동아리 박람회 첫 구경', 'photo', 1000], ['club_fair_all', '동아리 박람회 올클리어', 'photo', 3000],
  ['runclub_first', '러닝 크루 첫 별점', 'photo', 1000], ['runclub_ace', '안암 러닝 크루 에이스', 'photo', 4000],
  ['busking_tip_first', '버스킹 첫 앵콜 응원', 'night', 1000], ['busking_tip_all', '안암 거리 음악 후원자', 'night', 3000],
];
const V6: readonly (readonly [string, string, string, number])[] = [
  ['hidden_tiger_first', '황금 호랑이 첫 발견', 'explore', 1000], ['hidden_tiger_all', '황금 호랑이 10종 정복', 'explore', 4000],
  ['cat_shelter_first', '길냥이 첫 사료 나눔', 'animal', 1000], ['cat_shelter_all', '안암 길냥이 수호천사', 'animal', 3000],
  ['delivery_first', '안암 퀵배달 첫 완료', 'life', 1000], ['delivery_pro', '참살이 번개 라이더', 'life', 3000],
  ['drift_first', '안암 드리프트 첫 별점', 'photo', 1000], ['drift_king', '안암 드리프트 킹', 'photo', 4000],
];
const V7: readonly (readonly [string, string, string, number])[] = [
  ['photo_frame_visit', '1905 크림슨 포토 아치', 'explore', 1000],
  ['lost_found_first', '캠퍼스 분실물 첫 전달', 'life', 1000], ['lost_found_all', '안암 분실물 수호천사', 'life', 4000],
  ['taxi_first', '안암 콜택시 첫 운행', 'life', 1000],
  ['taxi_streak', '안암 콜택시 3연속 베테랑', 'photo', 2000], ['taxi_master', '안암 베스트 드라이버', 'photo', 4000],
  ['smart_crosswalk_night', '밤길의 LED 바닥신호등', 'night', 1000], ['rooftop_signs_night', '안암 야경 옥상 네온', 'night', 1000],
];
/** Marks of a save that finished the 44 entries of the first three versions. */
const v3Marks = (): Record<string, number> => Object.fromEntries([...RELEASED, ...ADDED, ...V3].map(([id]) => [codexKey(id), 1]));
const releasedMarks = (): Record<string, number> => Object.fromEntries(RELEASED.map(([id]) => [codexKey(id), 1]));

test('compatibility: the 44 entries of the first three versions keep id, title, category and reward', () => {
  const categories = RELEASED_CATEGORIES.flatMap(([c, n]) => Array.from({ length: n }, () => c));
  const frozen = [...RELEASED.map(([id, title, won], i) => [id, title, categories[i]!, won] as const), ...ADDED, ...V3];
  assert.equal(frozen.length, 44);
  for (const [id, title, category, won] of frozen) {
    const m = milestoneById(id);
    assert.deepEqual([m?.title, m?.category, m?.rewardWon], [title, category, won], id);
  }
  assert.deepEqual(new Set(CODEX_MILESTONES.map((m) => m.id)), new Set([...frozen, ...V4, ...V5, ...V6, ...V7].map(([id]) => id)));
});

test('compatibility: every version adds its entries behind the older ones of their category', () => {
  const categories = RELEASED_CATEGORIES.flatMap(([c, n]) => Array.from({ length: n }, () => c));
  const released = [...RELEASED.map(([id], i) => [id, categories[i]!] as const), ...[...ADDED, ...V3, ...V4, ...V5, ...V6, ...V7].map(([id, , category]) => [id, category] as const)];
  assert.deepEqual(CODEX_MILESTONES.map((m) => m.id), CODEX_CATEGORIES.flatMap((c) => released.filter(([, category]) => category === c.id).map(([id]) => id)));
});

test('compatibility: a finished 25-entry save loads as 25 of 76, keeps its title and is not paid again', async () => {
  const b = bench(saveWith({ ...releasedMarks(), [CODEX_RANK_KEY]: 4 })), { mod, api } = await start(b);
  assert.equal(api.scan(), null);
  const snap = api.snapshot();
  assert.deepEqual([snap.count, snap.total, snap.title, snap.nextTitle, snap.toNext], [25, 76, '안암 전설 호랑이', '안암의 전설', 7]);
  b.flush();
  assert.deepEqual(b.paid, []);
  mod.dispose();
});

test('compatibility: what an old save already did in waves 9 and 10 is paid once at the first scan and never after a reload', async () => {
  const done = { [CHEER_KEY]: 2, [BARISTA_KEY]: 4, [STUDY_KEY]: 1, [PRESS_KEY]: 3 };
  const b = bench(saveWith({ ...releasedMarks(), [CODEX_RANK_KEY]: 4, ...done })), first = await start(b);
  const want = ['barista_first', 'barista_pro', 'study_focus', 'festival_cheer', 'press_cub', 'press_veteran'];
  const u = first.api.scan();
  assert.deepEqual(ids(u), want);
  assert.equal(u?.rewardWon, want.reduce((n, id) => n + milestoneById(id)!.rewardWon, 0));
  assert.equal(u.promotedTo, null);
  assert.equal(first.api.scan(), null);
  b.flush();
  assert.equal(b.paid.length, 1);
  first.mod.dispose();

  const again = bench(null, b.storage), second = await start(again);
  assert.equal(second.api.snapshot().count, 31);
  assert.equal(second.api.scan(), null);
  again.flush();
  assert.deepEqual(again.paid, []);
  second.mod.dispose();
});

test('titles: 안암의 전설 pays only its own bonus to a save that has the five older titles', async () => {
  const b = bench(saveWith({ ...marks(32), [CODEX_RANK_KEY]: 4 })), first = await start(b);
  const u = first.api.scan();
  assert.deepEqual([u?.promotedTo, u?.bonusWon, u?.rewardWon], ['안암의 전설', CODEX_RANKS[5]!.bonusWon, 0]);
  const snap = first.api.snapshot();
  assert.deepEqual([snap.rankIndex, snap.nextTitle, snap.toNext], [5, '크림슨 마스터', 8]);
  first.mod.dispose();
  const again = bench(null, b.storage), second = await start(again);
  assert.equal(second.api.scan(), null);
  again.flush();
  assert.deepEqual(again.paid, []);
  second.mod.dispose();
});

test('jobs and festival: every key opens its entries at 1 and 3, one below stays shut', async () => {
  assert.deepEqual([CHEER_KEY, BARISTA_KEY, STUDY_KEY, PRESS_KEY], ['festival.cheer', 'jobs.barista', 'jobs.study', 'jobs.press']);
  const cases: [string, number, string[]][] = [
    ['festival.cheer', 0, []], ['festival.cheer', 1, ['festival_cheer']],
    ['jobs.barista', 0, []], ['jobs.barista', 1, ['barista_first']], ['jobs.barista', 2, ['barista_first']], ['jobs.barista', 3, ['barista_first', 'barista_pro']],
    ['jobs.study', 0, []], ['jobs.study', 1, ['study_focus']],
    ['jobs.press', 0, []], ['jobs.press', 2, ['press_cub']], ['jobs.press', 3, ['press_cub', 'press_veteran']],
    ['jobs.pressSite', 3, []], ['jobs.studyDay', 4, []], ['festival.cheerDay', 4, []],
  ];
  for (const [key, n, want] of cases) {
    const b = bench(saveWith({ [key]: n })), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), want, key + ' ' + n);
    mod.dispose();
  }
});

test('jobs: the drawer shows how many of three shifts and articles are done', async () => {
  const b = bench(saveWith({ [BARISTA_KEY]: 2, [PRESS_KEY]: 1 })), { mod, api } = await start(b);
  const item = (id: string): [number, number] => { const i = api.snapshot().items.find((q) => q.milestone.id === id)!; return [i.value, i.target]; };
  assert.deepEqual(item('barista_pro'), [2, 3]);
  assert.deepEqual(item('press_veteran'), [1, 3]);
  mod.dispose();
});

test('running Game: a real cheer and a job count in the running game unlock at once and reach the save', async () => {
  const b = bench(saveWith()), game = new Game(b.s, content()), { mod, api } = await start(b);
  const run = (tick: number): void => { const c = { tick, dt: 1 / 60, timeS: tick / 60 }; game.script(c); step(mod, 0.5, tick); game.resolve(c); b.flush(); };
  run(1);
  assert.equal(api.isUnlocked('festival_cheer'), false);
  const kit = { g: game.g, pay: (n: number, why: string) => { game.pay(n, why); }, voice: { toast() {}, quip() {} }, save: () => { game.save(); } } as unknown as Kit;
  assert.equal(new CheerSpot(kit, () => {}).cheer().count, 1);
  game.g.progress[BARISTA_KEY] = 1;
  run(2);
  assert.equal(api.isUnlocked('festival_cheer'), true);
  assert.equal(api.isUnlocked('barista_first'), true);
  assert.equal(b.stored().progress[codexKey('festival_cheer')], 1);
  assert.equal(b.stored().progress[codexKey('barista_first')], 1);
  const { money } = game.g;
  run(3);
  assert.equal(game.g.money, money);
  mod.dispose();
  game.dispose();
});

test('places: each of 애기능, 하나스퀘어 and 창의관 opens the science campus', async () => {
  for (const [x, z] of [[-638, 466], [-710, 366], [-701, 555.5]] as const) {
    const b = bench(), { mod, api } = await start(b);
    b.moveTo(x, z);
    assert.deepEqual(ids(api.scan()), ['science_campus']);
    mod.dispose();
  }
});

test('places: fountain, 4.18 tower and 법후 alley open inside their circle and not a metre outside', async () => {
  for (const [id, zones, radius] of [['plaza_fountain', ZONES.plazaFountain, 15], ['monument_418', ZONES.monument418, 18], ['beophu_alley', ZONES.beophuAlley, 26]] as const) {
    const { x, z, r } = zones[0];
    assert.equal(r, radius, id);
    const b = bench(), { mod, api } = await start(b);
    b.moveTo(x, z - r - 1);
    api.scan();
    assert.equal(api.isUnlocked(id), false, id);
    b.moveTo(x, z - r + 1);
    api.scan();
    assert.equal(api.isUnlocked(id), true, id);
    mod.dispose();
  }
});

test('places: the 법후 alley does not touch the 안암 생활권 circles, and tower and fountain are where the game draws them', () => {
  const alley = ZONES.beophuAlley[0];
  for (const q of ZONES.anamQuarters) assert.ok(Math.hypot(q.x - alley.x, q.z - alley.z) > q.r + alley.r);
  assert.deepEqual([ZONES.monument418[0].x, ZONES.monument418[0].z], [MONUMENT_418_SITE.x, MONUMENT_418_SITE.z]);
  const fountain = MIST_SITES.find((q) => q.kind === 'fountain')!;
  assert.ok(Math.hypot(ZONES.plazaFountain[0].x - fountain.x, ZONES.plazaFountain[0].z - fountain.z) < 0.1);
});

test('world.json: the centre of every new place is open ground with a way through it', { skip: existsSync(worldUrl) ? false : 'public/data/world.json is not here' }, () => {
  type Ring = [number, number][];
  const w = JSON.parse(readFileSync(worldUrl, 'utf8')) as { buildings: { id: string; name?: string; ring: Ring }[]; areas: { name?: string | null; ring: Ring }[]; roads: { name?: string | null; pts: Ring }[] };
  const inRing = (x: number, z: number, ring: Ring): boolean => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i]!, [c, d] = ring[j]!; if ((b > z) !== (d > z) && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit; }
    return hit;
  };
  const gap = (x: number, z: number, pts: Ring): number => Math.min(...pts.slice(1).map(([c, d], i) => {
    const [a, b] = pts[i]!, t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (z - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2 || 1)));
    return Math.hypot(x - a - t * (c - a), z - b - t * (d - b));
  }));
  for (const [name, zones] of Object.entries({ science: ZONES.scienceCampus, fountain: ZONES.plazaFountain, alley: ZONES.beophuAlley, tower: ZONES.monument418, waterfalls: ZONES.waterfalls, pond: ZONES.ecoPond, clocks: ZONES.campusClocks })) for (const q of zones) {
    assert.equal(w.buildings.find((b) => inRing(q.x, q.z, b.ring))?.id, undefined, name);
    assert.ok(w.roads.some((r) => gap(q.x, q.z, r.pts) < q.r - 1), name + ' has no way through it');
  }
  const [aegineung, hana, changui] = ZONES.scienceCampus;
  assert.ok(w.areas.some((a) => a.name?.startsWith('애기능') && inRing(aegineung.x, aegineung.z, a.ring)));
  assert.ok(w.areas.some((a) => a.name?.startsWith('Hana Square') && inRing(hana.x, hana.z, a.ring)));
  const hall = w.buildings.find((b) => b.name === '창의관')!;
  assert.ok(gap(changui.x, changui.z, [...hall.ring, hall.ring[0]!]) < changui.r, '창의관 is out of reach');
  assert.ok(w.roads.some((r) => r.name === '종암로5길' && gap(ZONES.beophuAlley[0].x, ZONES.beophuAlley[0].z, r.pts) < 15));
});

test('time: 안암의 밤을 걷다 waits for deep night, on both streets', async () => {
  assert.equal(DEEP_NIGHT_LEVEL, 0.7);
  for (const [x, z, early] of [[-410, 425, 'night_chamsari'], [-160, 148, 'night_democracy']] as const) {
    const b = bench(), { mod, api } = await start(b), { environment } = b.s;
    b.moveTo(x, z);
    api.scan();
    let minute = NOON;
    while (environment.night < 0.5) environment.setClock(++minute);
    assert.ok(environment.night < 0.7, 'dusk has a step between the two levels');
    assert.deepEqual(ids(api.scan()), [early]);
    while (environment.night < 0.7) environment.setClock(++minute);
    assert.deepEqual(ids(api.scan()), ['anam_night_owl']);
    assert.equal(api.scan(), null);
    mod.dispose();
  }
});

// ---- version 3: boards, food stalls, speed cameras, water

/** Records that give every speed camera this many stars, 0 to 3. */
const speed = (...stars: number[]): Record<string, number> =>
  Object.fromEntries(stars.map((n, i) => [recordKey(SPEED_TRAPS[i]!.id), n === 0 ? SPEED_TRAPS[i]!.starsKmh[0] * 10 - 1 : SPEED_TRAPS[i]!.starsKmh[n - 1]! * 10]));
const item = (api: CampusCodexAPI, id: string): [number, number] => { const i = api.snapshot().items.find((q) => q.milestone.id === id)!; return [i.value, i.target]; };

test('version 3: the eight new entries have their title, category and reward, and the collection names of their modules', () => {
  for (const [id, title, category, won] of V3) {
    const m = milestoneById(id);
    assert.deepEqual([m?.title, m?.category, m?.rewardWon], [title, category, won], id);
  }
  assert.deepEqual(['board_all', 'stall_all', 'speed_legend'].map((id) => milestoneById(id)!.title), [COLLECTION_TITLE, STALL_TITLE, SPEED_TITLE]);
  assert.deepEqual([READ_KEY, ALL_READ, TASTED_KEY, ALL_TASTED, SPEED_TRAPS.length, TOTAL_STARS], ['boards.read', 255, 'stalls.tasted', 31, 6, 18]);
});

test('version 3: saved boards, stalls and records unlock at the first scan, one below stays shut', async () => {
  const cases: [Record<string, number>, string[]][] = [
    [{ [READ_KEY]: 0 }, []], [{ [READ_KEY]: 0b1 }, ['board_first']], [{ [READ_KEY]: 0b1000_0000 }, ['board_first']],
    [{ [READ_KEY]: 0b1111_1110 }, ['board_first']], [{ [READ_KEY]: ALL_READ }, ['board_first', 'board_all']],
    [{ [TASTED_KEY]: 0 }, []], [{ [TASTED_KEY]: 0b1_0000 }, ['stall_first']],
    [{ [TASTED_KEY]: 0b0_1111 }, ['stall_first']], [{ [TASTED_KEY]: ALL_TASTED }, ['stall_first', 'stall_all']],
    [speed(0, 0, 0, 0, 0, 0), []], [speed(0, 0, 0, 0, 0, 1), ['speed_first']],
    [speed(3, 3, 3, 3, 3, 2), ['speed_first']], [speed(3, 3, 3, 3, 3, 3), ['speed_first', 'speed_legend']],
    // The bonus mark of the cameras and the five older cameras of the sandbox are no stars.
    [{ 'speedtrap.complete': 1, 'speedtrap.nowhere': 900, 'trap.main_gate': 120 }, []],
  ];
  for (const [progress, want] of cases) {
    const b = bench(saveWith(progress)), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), want, JSON.stringify(progress));
    mod.dispose();
  }
});

test('version 3: the drawer counts boards, stalls and stars', async () => {
  const b = bench(saveWith({ [READ_KEY]: 0b1010_0101, [TASTED_KEY]: 0b1_0110, ...speed(3, 2, 0, 1) })), { mod, api } = await start(b);
  assert.deepEqual([item(api, 'board_all'), item(api, 'stall_all'), item(api, 'speed_legend')], [[4, 8], [3, 5], [6, 18]]);
  mod.dispose();
});

test('version 3: waterfalls and pond open 22 m around the sites of water_craft, on foot or not, and not a metre outside', async () => {
  const site = (label: string): { x: number; z: number } => { const q = WATER_SITES.find((w) => w.label === label)!; return { x: q.x, z: q.z }; };
  assert.equal(WATER_RADIUS_M, 22);
  for (const [id, label, zone] of [
    ['campus_waterfall', '경영대학 인공폭포', ZONES.waterfalls[0]], ['campus_waterfall', '검은벽 인공폭포', ZONES.waterfalls[1]],
    ['eco_pond', '고려대학교 육생비오톱', ZONES.ecoPond[0]],
  ] as const) {
    const { x, z } = site(label);
    assert.deepEqual(zone, { x, z, r: 22 }, label);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const b = bench(), { mod, api } = await start(b);
      b.moveTo(x + dx * 23, z + dz * 23);
      api.scan();
      assert.equal(api.isUnlocked(id), false, label);
      b.moveTo(x + dx * 21.5, z + dz * 21.5);
      assert.deepEqual(ids(api.scan()), [id], label);
      mod.dispose();
    }
  }
  // The other water of the campus opens neither.
  for (const w of WATER_SITES.filter((q) => !['경영대학 인공폭포', '검은벽 인공폭포', '고려대학교 육생비오톱'].includes(q.label))) {
    const b = bench(), { mod, api } = await start(b);
    b.moveTo(w.x, w.z);
    api.scan();
    assert.deepEqual([api.isUnlocked('campus_waterfall'), api.isUnlocked('eco_pond')], [false, false], w.label);
    mod.dispose();
  }
});

test('version 3: each new entry pays its reward once, also after a reload', async () => {
  const pond = ZONES.ecoPond[0], fall = ZONES.waterfalls[1];
  const cases: [string, Record<string, number>, { x: number; z: number }][] = [
    ['board_first', { [READ_KEY]: 1 }, FAR], ['board_all', { [READ_KEY]: ALL_READ, [codexKey('board_first')]: 1 }, FAR],
    ['stall_first', { [TASTED_KEY]: 1 }, FAR], ['stall_all', { [TASTED_KEY]: ALL_TASTED, [codexKey('stall_first')]: 1 }, FAR],
    ['speed_first', speed(1), FAR], ['speed_legend', { ...speed(3, 3, 3, 3, 3, 3), [codexKey('speed_first')]: 1 }, FAR],
    ['campus_waterfall', {}, fall], ['eco_pond', {}, pond],
  ];
  assert.deepEqual(new Set(cases.map(([id]) => id)), new Set(V3.map(([id]) => id)));
  for (const [id, progress, at] of cases) {
    const reward = V3.find((v) => v[0] === id)![3];
    const b = bench(saveWith(progress)), first = await start(b);
    b.moveTo(at.x, at.z);
    const u = first.api.scan();
    assert.deepEqual([ids(u), u?.rewardWon, u?.bonusWon], [[id], reward, 0], id);
    assert.equal(first.api.scan(), null, id);
    b.moveTo(FAR.x, FAR.z); first.api.scan(); b.moveTo(at.x, at.z);
    assert.equal(first.api.scan(), null, id);
    b.flush();
    assert.deepEqual(b.paid, [{ delta: reward, reason: CODEX_REWARD_REASON }], id);
    first.mod.dispose();

    const again = bench(null, b.storage), second = await start(again);
    again.moveTo(at.x, at.z);
    assert.equal(second.api.isUnlocked(id), true, id);
    assert.equal(second.api.scan(), null, id);
    again.flush();
    assert.deepEqual(again.paid, [], id);
    second.mod.dispose();
  }
});

test('version 3: values that no game could have written unlock nothing and leave the other entries alone', async () => {
  const records = (v: number): Record<string, number> => Object.fromEntries(SPEED_TRAPS.map((t) => [recordKey(t.id), v]));
  for (const bad of [-1, 0.5, 1.5, 256, 2 ** 40 + 1, -255]) {
    const b = bench(saveWith({ [READ_KEY]: bad, [TASTED_KEY]: bad, ...records(-Math.abs(bad)), printed_report: 1 })), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), ['print_report'], String(bad));
    assert.deepEqual([item(api, 'board_all'), item(api, 'stall_all'), item(api, 'speed_legend')], [[0, 8], [0, 5], [0, 18]], String(bad));
    mod.dispose();
  }
  // JSON cannot hold these, but the progress of a running Game can.
  const b = bench(saveWith()), game = new Game(b.s, content()), { mod, api } = await start(b);
  const run = (tick: number): void => { const c = { tick, dt: 1 / 60, timeS: tick / 60 }; game.script(c); step(mod, 0.5, tick); };
  run(1);
  for (const bad of [NaN, Infinity, -Infinity, '255', null, undefined, {}, true]) {
    Object.assign(game.g.progress, { [READ_KEY]: bad, [TASTED_KEY]: bad }, records(bad as number));
    api.scan();
    for (const [id] of V3) assert.equal(api.isUnlocked(id), false, id + ' ' + String(bad));
    assert.ok(api.snapshot().items.every((i) => Number.isFinite(i.value)), String(bad));
  }
  mod.dispose();
  game.dispose();
});

test('version 3: a record above any possible speed counts as the fastest one, as on the camera itself', async () => {
  const b = bench(saveWith({ [recordKey(SPEED_TRAPS[0]!.id)]: 9e8 })), { mod, api } = await start(b), ledger = new TrapLedger(b.s);
  ledger.reset();
  assert.equal(ledger.best(0), MAX_KMH * 10);
  assert.deepEqual(item(api, 'speed_legend'), [ledger.totalStars, 18]);
  assert.deepEqual(ids(api.scan()), ['speed_first']);
  mod.dispose();
});

test('running Game: reading a board, eating at a stall and passing a camera unlock at once and reach the save', async () => {
  const save = saveWith();
  save.player.money = 100_000;
  const b = bench(save), game = new Game(b.s, content()), { mod, api } = await start(b);
  const run = (tick: number): void => { const c = { tick, dt: 1 / 60, timeS: tick / 60 }; game.script(c); step(mod, 0.5, tick); game.resolve(c); b.flush(); };
  run(1);
  const boards = new BoardCollection(b.s), traps = new TrapLedger(b.s);
  boards.attach(game);
  traps.attach(game);
  const opened = (): string[] => V3.map(([id]) => id).filter((id) => api.isUnlocked(id));
  assert.deepEqual(opened(), []);
  boards.read(BOARD_SITES[3]!); run(2);
  assert.deepEqual(opened(), ['board_first']);
  assert.equal(taste(game, STALL_SITES[2]!).paid, true); run(3);
  assert.deepEqual(opened(), ['board_first', 'stall_first']);
  assert.equal(traps.record(0, SPEED_TRAPS[0]!.starsKmh[0] * 10)?.stars, 1); run(4);
  assert.deepEqual(opened(), ['board_first', 'speed_first', 'stall_first']);
  for (const q of BOARD_SITES) boards.read(q);
  for (const q of STALL_SITES) taste(game, q);
  SPEED_TRAPS.forEach((t, i) => traps.record(i, t.starsKmh[2] * 10));
  run(5);
  assert.deepEqual(opened(), ['board_first', 'board_all', 'speed_first', 'speed_legend', 'stall_first', 'stall_all']);
  for (const id of opened()) assert.equal(b.stored().progress[codexKey(id)], 1, id);
  const { money } = game.g;
  run(6);
  assert.equal(game.g.money, money);
  assert.equal(b.stored().player.money, money);
  mod.dispose();
  game.dispose();
});

test('compatibility: a finished 36-entry save loads as 36 of 76, keeps its title and is not paid again', async () => {
  const old = Object.fromEntries([...RELEASED, ...ADDED].map(([id]) => [codexKey(id), 1]));
  const b = bench(saveWith({ ...old, [CODEX_RANK_KEY]: 5 })), { mod, api } = await start(b);
  assert.equal(api.scan(), null);
  const snap = api.snapshot();
  assert.deepEqual([snap.count, snap.total, snap.title, snap.nextTitle, snap.toNext], [36, 76, '안암의 전설', '크림슨 마스터', 4]);
  b.flush();
  assert.deepEqual(b.paid, []);
  mod.dispose();
});

test('titles: 크림슨 마스터 comes with the 40th entry and pays 12,000 won once, also after a reload', async () => {
  const old = Object.fromEntries([...RELEASED, ...ADDED].map(([id]) => [codexKey(id), 1]));
  const b = bench(saveWith({ ...old, [CODEX_RANK_KEY]: 5, [READ_KEY]: ALL_READ, [TASTED_KEY]: 1 })), first = await start(b);
  const u = first.api.scan();
  assert.deepEqual([u?.count, u?.promotedTo, u?.bonusWon], [39, null, 0]);
  assert.deepEqual([first.api.snapshot().title, first.api.snapshot().toNext], ['안암의 전설', 1]);
  b.moveTo(ZONES.ecoPond[0].x, ZONES.ecoPond[0].z);
  const top = first.api.scan();
  assert.deepEqual([ids(top), top?.count, top?.promotedTo, top?.rewardWon, top?.bonusWon], [['eco_pond'], 40, '크림슨 마스터', 1000, 12_000]);
  const snap = first.api.snapshot();
  assert.deepEqual([snap.rankIndex, snap.title, snap.nextTitle, snap.toNext], [6, '크림슨 마스터', '안암 레전드', 8]);
  b.moveTo(ZONES.waterfalls[0].x, ZONES.waterfalls[0].z);
  const more = first.api.scan();
  assert.deepEqual([more?.count, more?.promotedTo, more?.bonusWon], [41, null, 0]);
  b.flush();
  assert.deepEqual(b.paid.filter((p) => p.reason === CODEX_RANK_REASON), [{ delta: 12_000, reason: CODEX_RANK_REASON }]);
  assert.equal(b.stored().progress[CODEX_RANK_KEY], 6);
  first.mod.dispose();

  const again = bench(null, b.storage), second = await start(again);
  assert.equal(second.api.snapshot().title, '크림슨 마스터');
  assert.equal(second.api.scan(), null);
  again.flush();
  assert.deepEqual(again.paid, []);
  second.mod.dispose();
});

// ---- version 4: shuttle, viewpoints, quiz, post clocks

const quizBits = (n: number): number => 2 ** n - 1;

test('version 4: the eight new entries have their title, category, reward and target', () => {
  for (const [id, title, category, won] of V4) {
    const m = milestoneById(id);
    assert.deepEqual([m?.title, m?.category, m?.rewardWon], [title, category, won], id);
  }
  const target = (id: string): number | null => { const r = milestoneById(id)!.rule; return r.kind === 'count' ? r.target : null; };
  assert.deepEqual(V4.map(([id]) => target(id)), [1, VIEW_COUNT, 1, 5, 1, 10, QUESTION_COUNT, null]);
  assert.deepEqual([RIDES_KEY, SEEN_KEY, VIEW_COUNT, SOLVED_KEY, QUESTION_COUNT], ['shuttle.rides', 'views.seen', 5, 'quiz.solved', 30]);
});

test('version 4: saved rides, views and answers unlock at the first scan, one below stays shut', async () => {
  const cases: [Record<string, number>, string[]][] = [
    [{ [RIDES_KEY]: 0 }, []], [{ [RIDES_KEY]: 1 }, ['shuttle_first']], [{ [RIDES_KEY]: 4 }, ['shuttle_first']],
    [{ [RIDES_KEY]: 5 }, ['shuttle_first', 'shuttle_commuter']], [{ [RIDES_KEY]: 400 }, ['shuttle_first', 'shuttle_commuter']],
    [{ [SEEN_KEY]: 0 }, []], [{ [SEEN_KEY]: 0b1_0000 }, ['viewpoint_first']], [{ [SEEN_KEY]: 0b0_1111 }, ['viewpoint_first']],
    [{ [SEEN_KEY]: ALL_SEEN }, ['viewpoint_first', 'viewpoint_all']],
    [{ [SOLVED_KEY]: 0 }, []], [{ [SOLVED_KEY]: 1 << 19 }, ['quiz_first']], [{ [SOLVED_KEY]: quizBits(9) }, ['quiz_first']],
    [{ [SOLVED_KEY]: quizBits(10) }, ['quiz_first', 'quiz_half']], [{ [SOLVED_KEY]: quizBits(10) << 10 }, ['quiz_first', 'quiz_half']],
    [{ [SOLVED_KEY]: ALL_SOLVED - 1 }, ['quiz_first', 'quiz_half']], [{ [SOLVED_KEY]: ALL_SOLVED }, ['quiz_first', 'quiz_half', 'quiz_all']],
    // The bonus marks of the quiz are no answers.
    [{ 'quiz.reward10': 1, 'quiz.reward20': 1 }, []],
  ];
  for (const [progress, want] of cases) {
    const b = bench(saveWith(progress)), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), want, JSON.stringify(progress));
    mod.dispose();
  }
});

test('version 4: the drawer counts rides, views and answers', async () => {
  const b = bench(saveWith({ [RIDES_KEY]: 3, [SEEN_KEY]: 0b1_0110, [SOLVED_KEY]: 0b1000_0000_0101_0101_0101 })), { mod, api } = await start(b);
  assert.deepEqual(['shuttle_commuter', 'viewpoint_all', 'quiz_half', 'quiz_all'].map((id) => item(api, id)), [[3, 5], [3, 5], [7, 10], [7, 30]]);
  mod.dispose();
});

test('version 4: values that no game could have written unlock nothing and leave the other entries alone', async () => {
  const mine = ['shuttle_commuter', 'viewpoint_all', 'quiz_half', 'quiz_all'];
  // A mask must be a whole number in range. A ride count below one is none.
  for (const bad of [-1, -31, 0.5, -(2 ** 40)]) {
    const b = bench(saveWith({ [RIDES_KEY]: bad, [SEEN_KEY]: bad, [SOLVED_KEY]: bad, printed_report: 1 })), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), ['print_report'], String(bad));
    assert.deepEqual(mine.map((id) => item(api, id)[0]), [0, 0, 0, 0], String(bad));
    mod.dispose();
  }
  for (const [key, bad] of [[SEEN_KEY, ALL_SEEN + 1], [SEEN_KEY, 1.5], [SOLVED_KEY, ALL_SOLVED + 1], [SOLVED_KEY, 2 ** 40 + 1], [SOLVED_KEY, 3.5]] as const) {
    const b = bench(saveWith({ [key]: bad })), { mod, api } = await start(b);
    assert.equal(api.scan(), null, key + ' ' + bad);
    mod.dispose();
  }
  // Parts of a ride do not count: 4.9 are four.
  const part = bench(saveWith({ [RIDES_KEY]: 4.9 })), p = await start(part);
  assert.deepEqual(ids(p.api.scan()), ['shuttle_first']);
  assert.deepEqual(item(p.api, 'shuttle_commuter'), [4, 5]);
  p.mod.dispose();
  // JSON cannot hold these, but the progress of a running Game can.
  const b = bench(saveWith()), game = new Game(b.s, content()), { mod, api } = await start(b);
  game.script({ tick: 1, dt: 1 / 60, timeS: 0 });
  step(mod);
  for (const bad of [NaN, Infinity, -Infinity, '31', null, undefined, {}, true]) {
    Object.assign(game.g.progress, { [RIDES_KEY]: bad, [SEEN_KEY]: bad, [SOLVED_KEY]: bad });
    api.scan();
    for (const [id] of V4) assert.equal(api.isUnlocked(id), false, id + ' ' + String(bad));
    assert.ok(api.snapshot().items.every((i) => Number.isFinite(i.value)), String(bad));
  }
  mod.dispose();
  game.dispose();
});

test('version 4: the clock entry opens 18 m around every clock of campus_clocks at night, on foot or not, and not by day or a metre outside', async () => {
  assert.equal(CLOCK_RADIUS_M, 18);
  assert.equal(CLOCK_SITES.length, 4);
  assert.deepEqual(ZONES.campusClocks, CLOCK_SITES.map(({ x, z }) => ({ x, z, r: 18 })));
  assert.deepEqual(milestoneById('campus_clock_night')!.rule, { kind: 'zone', zones: ZONES.campusClocks, night: NIGHT_LEVEL });
  for (const [i, { x, z, label }] of CLOCK_SITES.entries()) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const b = bench(), { mod, api } = await start(b), { environment, entities } = b.s;
    if (i % 2 === 1) entities.mutate(entities.playerId, 'physics', (e) => { e.vehicle = 99 as EntityId; });
    b.moveTo(x + dx * 17.5, z + dz * 17.5);
    api.scan();
    assert.equal(api.isUnlocked('campus_clock_night'), false, label + ' by day');
    b.moveTo(x + dx * 19, z + dz * 19);
    environment.setClock(NIGHT);
    api.scan();
    assert.equal(api.isUnlocked('campus_clock_night'), false, label + ' from outside');
    b.moveTo(x + dx * 17.5, z + dz * 17.5);
    assert.ok(ids(api.scan()).includes('campus_clock_night'), label);
    mod.dispose();
  }
});

test('version 4: the clock entry waits for the night level of the other evening entries', async () => {
  const b = bench(), { mod, api } = await start(b), { environment } = b.s, { x, z } = CLOCK_SITES[0]!;
  assert.equal(NIGHT_LEVEL, 0.5);
  b.moveTo(x, z);
  api.scan();
  let minute = NOON;
  while (environment.night < NIGHT_LEVEL) {
    assert.equal(api.scan(), null);
    environment.setClock(++minute);
  }
  assert.deepEqual(ids(api.scan()), ['campus_clock_night']);
  mod.dispose();
});

test('version 4: each new entry pays its reward once, also after a reload', async () => {
  const cases: [string, Record<string, number>, { x: number; z: number }][] = [
    ['viewpoint_first', { [SEEN_KEY]: 1 }, FAR], ['viewpoint_all', { [SEEN_KEY]: ALL_SEEN, [codexKey('viewpoint_first')]: 1 }, FAR],
    ['shuttle_first', { [RIDES_KEY]: 1 }, FAR], ['shuttle_commuter', { [RIDES_KEY]: 5, [codexKey('shuttle_first')]: 1 }, FAR],
    ['quiz_first', { [SOLVED_KEY]: 1 }, FAR], ['quiz_half', { [SOLVED_KEY]: quizBits(10), [codexKey('quiz_first')]: 1 }, FAR],
    ['quiz_all', { [SOLVED_KEY]: ALL_SOLVED, [codexKey('quiz_first')]: 1, [codexKey('quiz_half')]: 1 }, FAR],
    // The clock of 민주광장 stands clear of every other circle.
    ['campus_clock_night', {}, CLOCK_SITES[2]!],
  ];
  assert.deepEqual(cases.map(([id]) => id), V4.map(([id]) => id));
  for (const [id, progress, at] of cases) {
    const reward = V4.find((v) => v[0] === id)![3];
    const b = bench(saveWith(progress)), first = await start(b);
    b.s.environment.setClock(NIGHT);
    b.moveTo(at.x, at.z);
    const u = first.api.scan();
    assert.deepEqual([ids(u), u?.rewardWon, u?.bonusWon], [[id], reward, 0], id);
    b.moveTo(FAR.x, FAR.z); first.api.scan(); b.moveTo(at.x, at.z);
    assert.equal(first.api.scan(), null, id);
    b.flush();
    assert.deepEqual(b.paid, [{ delta: reward, reason: CODEX_REWARD_REASON }], id);
    first.mod.dispose();

    const again = bench(null, b.storage), second = await start(again);
    again.s.environment.setClock(NIGHT);
    again.moveTo(at.x, at.z);
    assert.equal(second.api.isUnlocked(id), true, id);
    assert.equal(second.api.scan(), null, id);
    again.flush();
    assert.deepEqual(again.paid, [], id);
    second.mod.dispose();
  }
});

test('running Game: a real shuttle ride, a view and a right answer unlock at once and reach the save', async () => {
  const b = bench(saveWith()), game = new Game(b.s, content()), views = createCampusViewpoints(b.s, { headless: true });
  await views.init();
  const { mod, api } = await start(b);
  let tick = 0, interact = false;
  const pressed = b.s.input.pressed.bind(b.s.input);
  Object.assign(b.s.input, { pressed: (a: Parameters<typeof pressed>[0]) => (a === 'interact' ? interact : pressed(a)) });
  const run = (): void => {
    const c = { tick: ++tick, dt: 1 / 60, timeS: tick / 60 };
    // Only the viewpoints hear E here, so nothing else on the campus answers it.
    const e = interact;
    interact = false;
    game.script(c);
    interact = e;
    views.tick?.script?.(c);
    interact = false;
    step(mod, 0.5, tick);
    game.resolve(c);
    views.tick?.resolve?.(c);
    b.flush();
  };
  const opened = (): string[] => V4.map(([id]) => id).filter((id) => api.isUnlocked(id));
  run();
  assert.deepEqual(opened(), []);

  const shuttle = new ShuttleController(b.s, game, { depart() {}, arrive() {} } as unknown as ShuttleSynth, () => false);
  const ride = (from: number, to: number): void => {
    b.moveTo(...STOPS[from]!.at);
    assert.equal(shuttle.open(STOPS[from]!), true, 'the shuttle is blocked: ' + shuttle.block());
    assert.equal(shuttle.choose(to + 1), true);
    for (let t = 0; t < CARD_S + REVEAL_MAX_S + 0.2; t += 0.1) shuttle.tick(0.1);
    assert.equal(shuttle.phase, null);
  };
  ride(0, 4); run();
  assert.equal(game.g.progress[RIDES_KEY], 1);
  assert.deepEqual(opened(), ['shuttle_first']);
  for (const [from, to] of [[4, 0], [0, 4], [4, 0], [0, 4]] as const) ride(from, to);
  run();
  assert.deepEqual(opened(), ['shuttle_first', 'shuttle_commuter']);
  shuttle.dispose();

  const site = VIEW_SITES[4]!;
  b.moveTo(site.x, site.z);
  b.s.hud.prompt = null;
  run(); run();
  interact = true;
  run();
  assert.equal(views.last?.fresh, true, 'the view did not open');
  run();
  assert.deepEqual(opened(), ['viewpoint_first', 'shuttle_first', 'shuttle_commuter']);
  views.reset?.(1);

  const quiz = new QuizController(b.s), spot = QUIZ_SPOTS[1]!;
  quiz.attach(game);
  b.moveTo(...spot.at);
  assert.equal(quiz.start(spot), true, 'the quiz is blocked: ' + quiz.block());
  const { order, question } = quiz.round!.items[0]!;
  assert.equal(quiz.choose(order.indexOf(question.answer) + 1), true);
  run();
  assert.deepEqual(opened(), ['viewpoint_first', 'shuttle_first', 'shuttle_commuter', 'quiz_first']);
  for (const id of opened()) assert.equal(b.stored().progress[codexKey(id)], 1, id);
  const { money } = game.g;
  run();
  assert.equal(game.g.money, money);
  assert.equal(b.stored().player.money, money);
  quiz.detach();
  mod.dispose();
  views.dispose?.();
  game.dispose();
});

test('compatibility: a finished 44-entry save loads as 44 of 76, keeps its title and is not paid again', async () => {
  const b = bench(saveWith({ ...v3Marks(), [CODEX_RANK_KEY]: 6 })), { mod, api } = await start(b);
  assert.equal(api.scan(), null);
  const snap = api.snapshot();
  assert.deepEqual([snap.count, snap.total, snap.title, snap.nextTitle, snap.toNext], [44, 76, '크림슨 마스터', '안암 레전드', 4]);
  b.flush();
  assert.deepEqual(b.paid, []);
  mod.dispose();
});

test('titles: 안암 레전드 comes with the 48th entry and pays 15,000 won once, also after a reload', async () => {
  const b = bench(saveWith({ ...v3Marks(), [CODEX_RANK_KEY]: 6, [RIDES_KEY]: 5, [SEEN_KEY]: 1 })), first = await start(b);
  const u = first.api.scan();
  assert.deepEqual([u?.count, u?.promotedTo, u?.bonusWon], [47, null, 0]);
  assert.deepEqual([first.api.snapshot().title, first.api.snapshot().toNext], ['크림슨 마스터', 1]);
  b.s.environment.setClock(NIGHT);
  b.moveTo(CLOCK_SITES[3]!.x, CLOCK_SITES[3]!.z);
  const top = first.api.scan();
  assert.deepEqual([ids(top), top?.count, top?.promotedTo, top?.rewardWon, top?.bonusWon], [['campus_clock_night'], 48, '안암 레전드', 1500, 15_000]);
  const snap = first.api.snapshot();
  assert.deepEqual([snap.rankIndex, snap.title, snap.nextTitle, snap.toNext], [7, '안암 레전드', '고대 백년 수호자', 8]);
  const card = campusCodexOf(b.s)!.drawer.cards.at(-1)!;
  assert.deepEqual([card.kind, card.title], ['rank', '안암 레전드']);
  assert.match(card.note, /₩15,000/);
  assert.equal(first.api.scan(), null);
  b.flush();
  assert.deepEqual(b.paid.filter((p) => p.reason === CODEX_RANK_REASON), [{ delta: 15_000, reason: CODEX_RANK_REASON }]);
  assert.equal(b.stored().progress[CODEX_RANK_KEY], 7);
  first.mod.dispose();

  // The rest of the entries bring their rewards, but no second bonus.
  const save = b.stored();
  const again = bench({ ...save, progress: { ...save.progress, [SEEN_KEY]: ALL_SEEN, [SOLVED_KEY]: ALL_SOLVED } }), second = await start(again);
  assert.equal(second.api.snapshot().title, '안암 레전드');
  const rest = second.api.scan();
  assert.deepEqual([rest?.count, rest?.promotedTo, rest?.bonusWon, rest?.rewardWon], [52, null, 0, 3000 + 1000 + 2000 + 4000]);
  assert.equal(second.api.scan(), null);
  again.flush();
  assert.deepEqual(again.paid.map((p) => p.reason), [CODEX_REWARD_REASON]);
  second.mod.dispose();
});

// ---- version 5: club fair, running club, history walk, busking

/** Best times that are just good enough for these stars, course by course. 0 is a tenth too slow for bronze. */
const runs = (...stars: number[]): Record<string, number> =>
  Object.fromEntries(stars.map((n, i) => { const c = COURSES[i]!; return [runKey(c.id), [c.bronzeS * 10 + 1, c.bronzeS * 10, c.silverS * 10, c.goldS * 10][n]!]; }));
const v4Marks = (): Record<string, number> => ({ ...v3Marks(), ...Object.fromEntries(V4.map(([id]) => [codexKey(id), 1])) });
/** Everything that the four activities can leave in a save. */
const allDone = (): Record<string, number> => ({ [VISITED_KEY]: ALL_VISITED, [HISTORY_KEY]: ALL_PANELS, [TIPPED_KEY]: ALL_TIPPED, ...runs(3, 3, 3) });
const V5_ALL = ['history_all', 'club_fair_all', 'runclub_ace', 'busking_tip_all'];

test('version 5: the eight new entries have their title, category, reward and target', () => {
  for (const [id, title, category, won] of V5) {
    const m = milestoneById(id);
    assert.deepEqual([m?.title, m?.category, m?.rewardWon], [title, category, won], id);
  }
  const target = (id: string): number | null => { const r = milestoneById(id)!.rule; return r.kind === 'count' ? r.target : null; };
  assert.deepEqual(V5.map(([id]) => target(id)), [1, PANEL_COUNT, 1, BOOTH_COUNT, 1, COURSES.length * 3, 1, STAGE_COUNT]);
  assert.deepEqual([PANEL_COUNT, BOOTH_COUNT, COURSES.length * 3, STAGE_COUNT], [6, 6, 9, 3]);
  assert.deepEqual([VISITED_KEY, HISTORY_KEY, TIPPED_KEY, ...COURSES.map((c) => runKey(c.id))], ['clubfair.visited', 'history.read', 'busking.tipped', 'runclub.plaza_loop', 'runclub.squirrel_trail', 'runclub.anam_street_run']);
  assert.equal(milestoneById('runclub_ace')!.title, ACE_TITLE);
});

test('version 5: saved visits, stars, panels and tips unlock at the first scan, one below stays shut', async () => {
  const cases: [Record<string, number>, string[]][] = [
    [{ [VISITED_KEY]: 0 }, []], [{ [VISITED_KEY]: 0b10_0000 }, ['club_fair_first']], [{ [VISITED_KEY]: 0b01_1111 }, ['club_fair_first']],
    [{ [VISITED_KEY]: ALL_VISITED - 1 }, ['club_fair_first']], [{ [VISITED_KEY]: ALL_VISITED }, ['club_fair_first', 'club_fair_all']],
    [{ [HISTORY_KEY]: 0 }, []], [{ [HISTORY_KEY]: 0b10_0000 }, ['history_first']], [{ [HISTORY_KEY]: 0b01_1111 }, ['history_first']],
    [{ [HISTORY_KEY]: ALL_PANELS - 1 }, ['history_first']], [{ [HISTORY_KEY]: ALL_PANELS }, ['history_first', 'history_all']],
    [{ [TIPPED_KEY]: 0 }, []], [{ [TIPPED_KEY]: 0b100 }, ['busking_tip_first']], [{ [TIPPED_KEY]: 0b011 }, ['busking_tip_first']],
    [{ [TIPPED_KEY]: ALL_TIPPED - 1 }, ['busking_tip_first']], [{ [TIPPED_KEY]: ALL_TIPPED }, ['busking_tip_first', 'busking_tip_all']],
    [runs(0, 0, 0), []], [runs(1), ['runclub_first']], [runs(0, 1, 0), ['runclub_first']], [runs(0, 0, 1), ['runclub_first']],
    [runs(3, 3), ['runclub_first']], [runs(2, 3, 3), ['runclub_first']], [runs(3, 2, 3), ['runclub_first']], [runs(3, 3, 2), ['runclub_first']],
    [runs(3, 3, 3), ['runclub_first', 'runclub_ace']],
    // The bonus mark of the club, a course that is not there and a pile of tips at no stage are nothing.
    [{ [RUN_BONUS_KEY]: 1, 'runclub.nowhere': 300, [TIP_COUNT_KEY]: 40 }, []],
    // The notice boards also keep a set of what was read. The two sets do not mix.
    [{ [READ_KEY]: ALL_PANELS }, ['board_first']],
  ];
  for (const [progress, want] of cases) {
    const b = bench(saveWith(progress)), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), want, JSON.stringify(progress));
    mod.dispose();
  }
});

test('version 5: the drawer counts booths, stars, panels and stages', async () => {
  const b = bench(saveWith({ [VISITED_KEY]: 0b10_1101, [HISTORY_KEY]: 0b10_0001, [TIPPED_KEY]: 0b101, ...runs(3, 1, 2) })), { mod, api } = await start(b);
  assert.deepEqual(V5_ALL.map((id) => item(api, id)), [[2, 6], [4, 6], [6, 9], [2, 3]]);
  mod.dispose();
});

test('version 5: damaged values of a stored save unlock nothing and leave the other entries alone', async () => {
  const records = (v: number): Record<string, number> => Object.fromEntries(COURSES.map((c) => [runKey(c.id), v]));
  // No whole number in range is no set, and nothing below a tenth of a second is a time.
  for (const bad of [-1, -3, -63, 0.5, -0.5, -(2 ** 40)]) {
    const b = bench(saveWith({ [VISITED_KEY]: bad, [HISTORY_KEY]: bad, [TIPPED_KEY]: bad, ...records(bad), printed_report: 1 })), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), ['print_report'], String(bad));
    assert.deepEqual(V5_ALL.map((id) => item(api, id)[0]), [0, 0, 0, 0], String(bad));
    mod.dispose();
  }
  for (const [key, all] of [[VISITED_KEY, ALL_VISITED], [HISTORY_KEY, ALL_PANELS], [TIPPED_KEY, ALL_TIPPED]] as const) for (const bad of [all + 1, 2 * all + 1, all + 0.5, 1.5, 2 ** 32 + all, 2 ** 40 + 1, Number.MAX_VALUE]) {
    const b = bench(saveWith({ [key]: bad })), { mod, api } = await start(b);
    assert.equal(api.scan(), null, key + ' ' + bad);
    assert.deepEqual(V5_ALL.map((id) => item(api, id)[0]), [0, 0, 0, 0], key + ' ' + bad);
    mod.dispose();
  }
  const slow = bench(saveWith(records(Number.MAX_VALUE))), t = await start(slow);
  assert.equal(t.api.scan(), null);
  t.mod.dispose();
  // One damaged record takes away the stars of its own course only.
  const b = bench(saveWith({ ...runs(3, 3, 3), [runKey(COURSES[1]!.id)]: -680 })), { mod, api } = await start(b);
  assert.deepEqual(item(api, 'runclub_ace'), [6, 9]);
  assert.deepEqual(ids(api.scan()), ['runclub_first']);
  mod.dispose();
});

test('version 5: NaN, Infinity and other things in a running Game unlock nothing, and a repaired value counts again', async () => {
  // JSON cannot hold these, but the progress of a running Game can.
  const b = bench(saveWith()), game = new Game(b.s, content()), { mod, api } = await start(b);
  game.script({ tick: 1, dt: 1 / 60, timeS: 0 });
  step(mod);
  const { money } = game.g, count = api.snapshot().count;
  for (const bad of [NaN, Infinity, -Infinity, '63', '7', null, undefined, {}, [1], true]) {
    Object.assign(game.g.progress, { [VISITED_KEY]: bad, [HISTORY_KEY]: bad, [TIPPED_KEY]: bad }, Object.fromEntries(COURSES.map((c) => [runKey(c.id), bad])));
    assert.equal(api.scan(), null, String(bad));
    for (const [id] of V5) assert.deepEqual([api.isUnlocked(id), item(api, id)[0]], [false, 0], id + ' ' + String(bad));
  }
  assert.deepEqual([game.g.money, api.snapshot().count], [money, count]);
  Object.assign(game.g.progress, allDone());
  assert.deepEqual(ids(api.scan()), V5.map(([id]) => id));
  mod.dispose();
  game.dispose();
});

test('version 5: each new entry pays its reward once, also after a reload', async () => {
  const cases: [string, Record<string, number>][] = [
    ['history_first', { [HISTORY_KEY]: 1 }], ['history_all', { [HISTORY_KEY]: ALL_PANELS, [codexKey('history_first')]: 1 }],
    ['club_fair_first', { [VISITED_KEY]: 1 }], ['club_fair_all', { [VISITED_KEY]: ALL_VISITED, [codexKey('club_fair_first')]: 1 }],
    ['runclub_first', runs(1)], ['runclub_ace', { ...runs(3, 3, 3), [codexKey('runclub_first')]: 1 }],
    ['busking_tip_first', { [TIPPED_KEY]: 1 }], ['busking_tip_all', { [TIPPED_KEY]: ALL_TIPPED, [codexKey('busking_tip_first')]: 1 }],
  ];
  assert.deepEqual(cases.map(([id]) => id), V5.map(([id]) => id));
  for (const [id, progress] of cases) {
    const reward = V5.find((v) => v[0] === id)![3];
    const b = bench(saveWith(progress)), first = await start(b), u = first.api.scan();
    assert.deepEqual([ids(u), u?.rewardWon, u?.bonusWon], [[id], reward, 0], id);
    assert.equal(first.api.scan(), null, id);
    b.flush();
    assert.deepEqual(b.paid, [{ delta: reward, reason: CODEX_REWARD_REASON }], id);
    first.mod.dispose();

    const again = bench(null, b.storage), second = await start(again);
    assert.equal(second.api.isUnlocked(id), true, id);
    assert.equal(second.api.scan(), null, id);
    again.flush();
    assert.deepEqual(again.paid, [], id);
    second.mod.dispose();
  }
});

test('running Game: a real booth, panel, run and tip unlock at once and reach the save', async () => {
  const save = saveWith();
  save.player.money = 100_000;
  const b = bench(save), game = new Game(b.s, content()), busking = createCampusBusking(b.s, { createContext: () => null });
  await busking.init();
  const { mod, api } = await start(b);
  let tick = 0, interact = false;
  const pressed = b.s.input.pressed.bind(b.s.input);
  Object.assign(b.s.input, { pressed: (a: Parameters<typeof pressed>[0]) => (a === 'interact' ? interact : pressed(a)) });
  const run = (dt = 1 / 60): void => {
    const c = { tick: ++tick, dt, timeS: tick / 60 };
    // Only the stages hear E here, so nothing else on the campus answers it.
    const e = interact;
    interact = false;
    game.script({ ...c, dt: 1 / 60 });
    interact = e;
    busking.tick?.script?.(c);
    interact = false;
    step(mod, 0.5, tick);
    game.resolve(c);
    busking.tick?.resolve?.(c);
    b.flush();
  };
  const opened = (): string[] => V5.map(([id]) => id).filter((id) => api.isUnlocked(id));
  run();
  assert.deepEqual(opened(), []);

  assert.equal(visit(game, BOOTH_SITES[4]!).fresh, true); run();
  assert.deepEqual(opened(), ['club_fair_first']);
  for (const q of BOOTH_SITES.slice(0, -1)) visit(game, q);
  run();
  assert.deepEqual(opened(), ['club_fair_first'], 'the last tent is missing');
  visit(game, BOOTH_SITES.at(-1)!); run();
  assert.deepEqual(opened(), ['club_fair_first', 'club_fair_all']);

  assert.equal(readPanel(game, HISTORY_SITES[5]!).fresh, true); run();
  assert.deepEqual(opened(), ['history_first', 'club_fair_first', 'club_fair_all']);
  for (const q of HISTORY_SITES) readPanel(game, q);
  run();
  assert.deepEqual(opened(), ['history_first', 'history_all', 'club_fair_first', 'club_fair_all']);

  // The clock of the club runs while the player stands at the start for a while, then goes from ring to ring.
  const silent = { count() {}, go() {}, pass() {}, finish() {} } as unknown as RunSynth, club = new RunController(b.s, game, silent, () => false);
  const race = (i: number, waitS: number): number | undefined => {
    const course = COURSES[i]!;
    let [x, z] = course.start;
    b.moveTo(x, z);
    assert.equal(club.start(course), true, 'the run is blocked: ' + club.block());
    for (let t = 0; t < 3.05; t += 0.1) club.tick(0.1);
    if (waitS > 0) club.tick(waitS);
    for (const { at } of course.checkpoints) {
      const n = Math.ceil(Math.hypot(at[0] - x, at[1] - z) / 4), from = [x, z] as const;
      for (let k = 1; k <= n; k++) { x = from[0] + ((at[0] - from[0]) * k) / n; z = from[1] + ((at[1] - from[1]) * k) / n; b.moveTo(x, z); club.tick(0.01); }
    }
    assert.equal(club.run, null, 'the run did not finish: ' + club.lastCancel);
    b.moveTo(FAR.x, FAR.z);
    return club.receipt?.stars;
  };
  assert.equal(race(0, COURSES[0]!.bronzeS + 1), 0); run();
  assert.equal(api.isUnlocked('runclub_first'), false, 'a run without a star');
  assert.equal(race(0, COURSES[0]!.silverS + 1), 1); run();
  assert.deepEqual([api.isUnlocked('runclub_first'), api.isUnlocked('runclub_ace')], [true, false]);
  for (const i of [0, 1]) assert.equal(race(i, 0), 3);
  run();
  assert.deepEqual([club.totalStars, item(api, 'runclub_ace')], [6, [6, 9]]);
  assert.equal(race(2, 0), 3); run();
  assert.equal(api.isUnlocked('runclub_ace'), true);
  club.dispose();

  b.s.environment.setClock(16 * 60);
  for (const [i, site] of BUSKING_SITES.entries()) {
    b.moveTo(site.x, site.z);
    b.s.hud.prompt = null;
    run(COOLDOWN_S + 1); run();
    assert.equal(busking.near?.id, site.id);
    interact = true;
    run();
    assert.deepEqual(busking.last, { site: site.id, paid: true, fresh: true });
    run();
    assert.deepEqual([api.isUnlocked('busking_tip_first'), api.isUnlocked('busking_tip_all')], [true, i === STAGE_COUNT - 1], site.id);
  }

  assert.deepEqual(opened(), V5.map(([id]) => id));
  for (const id of opened()) assert.equal(b.stored().progress[codexKey(id)], 1, id);
  const { money } = game.g;
  run();
  assert.equal(game.g.money, money);
  assert.equal(b.stored().player.money, money);
  mod.dispose();
  busking.dispose?.();
  game.dispose();
});

test('compatibility: a finished 52-entry save loads as 52 of 76, keeps its title and is not paid again', async () => {
  assert.equal(Object.keys(v4Marks()).length, 52);
  const b = bench(saveWith({ ...v4Marks(), [CODEX_RANK_KEY]: 7 })), { mod, api } = await start(b);
  assert.equal(api.scan(), null);
  const snap = api.snapshot();
  assert.deepEqual([snap.count, snap.total, snap.title, snap.nextTitle, snap.toNext], [52, 76, '안암 레전드', '고대 백년 수호자', 4]);
  b.flush();
  assert.deepEqual(b.paid, []);
  mod.dispose();
});

test('compatibility: a 52-entry save that already did the four activities gets the eight entries and the ninth title at once', async () => {
  const b = bench(saveWith({ ...v4Marks(), [CODEX_RANK_KEY]: 7, ...allDone() })), first = await start(b), u = first.api.scan();
  assert.deepEqual([ids(u), u?.count, u?.rewardWon, u?.promotedTo, u?.bonusWon], [V5.map(([id]) => id), 60, 17_000, '고대 백년 수호자', 20_000]);
  assert.equal(first.api.scan(), null);
  first.mod.dispose();
  const again = bench(null, b.storage), second = await start(again);
  assert.equal(second.api.snapshot().count, 60);
  assert.equal(second.api.scan(), null);
  again.flush();
  assert.deepEqual(again.paid, []);
  second.mod.dispose();
});

test('titles: 고대 백년 수호자 comes with the 56th entry and pays 20,000 won once, also after a reload', async () => {
  const b = bench(saveWith({ ...v4Marks(), [CODEX_RANK_KEY]: 7, [VISITED_KEY]: ALL_VISITED, [HISTORY_KEY]: 1 })), first = await start(b);
  const u = first.api.scan();
  assert.deepEqual([u?.count, u?.promotedTo, u?.bonusWon], [55, null, 0]);
  assert.deepEqual([first.api.snapshot().title, first.api.snapshot().toNext], ['안암 레전드', 1]);
  first.mod.dispose();

  const near = b.stored(), top = bench({ ...near, progress: { ...near.progress, [TIPPED_KEY]: 1 } }), second = await start(top);
  const last = second.api.scan();
  assert.deepEqual([ids(last), last?.count, last?.promotedTo, last?.rewardWon, last?.bonusWon], [['busking_tip_first'], 56, '고대 백년 수호자', 1000, 20_000]);
  const snap = second.api.snapshot();
  assert.deepEqual([snap.rankIndex, snap.title, snap.nextTitle, snap.toNext], [8, '고대 백년 수호자', '고려대 불멸의 호랑이', 8]);
  const card = campusCodexOf(top.s)!.drawer.cards.at(-1)!;
  assert.deepEqual([card.kind, card.title], ['rank', '고대 백년 수호자']);
  assert.match(card.note, /₩20,000/);
  assert.equal(second.api.scan(), null);
  top.flush();
  assert.deepEqual(top.paid.filter((p) => p.reason === CODEX_RANK_REASON), [{ delta: 20_000, reason: CODEX_RANK_REASON }]);
  assert.equal(top.stored().progress[CODEX_RANK_KEY], 8);
  second.mod.dispose();

  // The rest of the entries bring their rewards, but no second bonus.
  const save = top.stored(), again = bench({ ...save, progress: { ...save.progress, ...allDone() } }), third = await start(again);
  assert.equal(third.api.snapshot().title, '고대 백년 수호자');
  const rest = third.api.scan();
  assert.deepEqual([rest?.count, rest?.promotedTo, rest?.bonusWon, rest?.rewardWon], [60, null, 0, 3000 + 1000 + 4000 + 3000]);
  assert.equal(third.api.scan(), null);
  again.flush();
  assert.deepEqual(again.paid.map((p) => p.reason), [CODEX_REWARD_REASON]);
  third.mod.dispose();
});

// ---- version 6: hidden tigers, cat shelters, deliveries, drift zones

/** Best scores that are just good enough for these stars, zone by zone. 0 is one point below the first star. */
const drifts = (...stars: number[]): Record<string, number> =>
  Object.fromEntries(stars.map((n, i) => { const q = DRIFT_ZONES[i]!; return [driftKey(q.id), n === 0 ? q.goals[0] - 1 : q.goals[n - 1]!]; }));
const v5Marks = (): Record<string, number> => ({ ...v4Marks(), ...Object.fromEntries(V5.map(([id]) => [codexKey(id), 1])) });
/** Everything that the four activities of version 6 can leave in a save, with exactly five deliveries. */
const allDone6 = (): Record<string, number> => ({ [FOUND_KEY]: ALL_FOUND, [FED_KEY]: ALL_FED, [DELIVERIES_KEY]: 5, ...drifts(3, 3, 3, 3) });
const V6_ALL = ['hidden_tiger_all', 'cat_shelter_all', 'delivery_pro', 'drift_king'];

test('version 6: the eight new entries have their title, category, reward and target', () => {
  for (const [id, title, category, won] of V6) {
    const m = milestoneById(id);
    assert.deepEqual([m?.title, m?.category, m?.rewardWon], [title, category, won], id);
  }
  const target = (id: string): number | null => { const r = milestoneById(id)!.rule; return r.kind === 'count' ? r.target : null; };
  assert.deepEqual(V6.map(([id]) => target(id)), [1, TIGER_TOTAL, 1, SHELTER_COUNT, 1, 5, 1, DRIFT_STARS]);
  assert.deepEqual([TIGER_TOTAL, SHELTER_COUNT, DRIFT_ZONES.length, DRIFT_STARS], [10, 5, 4, 12]);
  assert.deepEqual([FOUND_KEY, FED_KEY, DELIVERIES_KEY, ...DRIFT_ZONES.map((q) => driftKey(q.id))], [
    'tigers.found', 'catshelters.fed', 'delivery.done', 'driftzone.gaeunsa_hairpin', 'driftzone.inchon_hill_bend', 'driftzone.anam_ogeori_corner', 'driftzone.beophu_s_curve',
  ]);
  assert.equal(milestoneById('drift_king')!.title, DRIFT_TITLE);
});

test('version 6: saved statues, shelters, deliveries and stars unlock at the first scan, one below stays shut', async () => {
  const cases: [Record<string, number>, string[]][] = [
    [{ [FOUND_KEY]: 0 }, []], [{ [FOUND_KEY]: 1 }, ['hidden_tiger_first']], [{ [FOUND_KEY]: 1 << 9 }, ['hidden_tiger_first']],
    [{ [FOUND_KEY]: ALL_FOUND >> 1 }, ['hidden_tiger_first']], [{ [FOUND_KEY]: ALL_FOUND - 1 }, ['hidden_tiger_first']],
    [{ [FOUND_KEY]: ALL_FOUND }, ['hidden_tiger_first', 'hidden_tiger_all']],
    [{ [FED_KEY]: 0 }, []], [{ [FED_KEY]: 1 }, ['cat_shelter_first']], [{ [FED_KEY]: 0b1_0000 }, ['cat_shelter_first']],
    [{ [FED_KEY]: 0b0_1111 }, ['cat_shelter_first']], [{ [FED_KEY]: ALL_FED - 1 }, ['cat_shelter_first']],
    [{ [FED_KEY]: ALL_FED }, ['cat_shelter_first', 'cat_shelter_all']],
    [{ [DELIVERIES_KEY]: 0 }, []], [{ [DELIVERIES_KEY]: 1 }, ['delivery_first']], [{ [DELIVERIES_KEY]: 4 }, ['delivery_first']],
    [{ [DELIVERIES_KEY]: 5 }, ['delivery_first', 'delivery_pro']], [{ [DELIVERIES_KEY]: 300 }, ['delivery_first', 'delivery_pro']],
    [drifts(0, 0, 0, 0), []], ...DRIFT_ZONES.map((_, i): [Record<string, number>, string[]] => [drifts(...DRIFT_ZONES.map((_q, k) => (k === i ? 1 : 0))), ['drift_first']]),
    ...DRIFT_ZONES.map((_, i): [Record<string, number>, string[]] => [drifts(...DRIFT_ZONES.map((_q, k) => (k === i ? 2 : 3))), ['drift_first']]),
    [drifts(3, 3, 3), ['drift_first']], [drifts(3, 3, 3, 3), ['drift_first', 'drift_king']],
    // One point below the third star of the last zone.
    [{ ...drifts(3, 3, 3), [driftKey(DRIFT_ZONES[3]!.id)]: DRIFT_ZONES[3]!.goals[2] - 1 }, ['drift_first']],
    // Bonus marks, a zone that is not there, a row of deliveries and what they paid are none of the four.
    [{ [DRIFT_BONUS_KEY]: 1, 'driftzone.nowhere': 9000, [BEST_STREAK_KEY]: 9, [DELIVERY_EARNED_KEY]: 90_000 }, []],
  ];
  for (const [progress, want] of cases) {
    const b = bench(saveWith(progress)), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), want, JSON.stringify(progress));
    mod.dispose();
  }
});

test('version 6: the drawer counts statues, shelters, deliveries and stars', async () => {
  const b = bench(saveWith({ [FOUND_KEY]: 0b10_0110_0101, [FED_KEY]: 0b1_0110, [DELIVERIES_KEY]: 3, ...drifts(3, 1, 0, 2) })), { mod, api } = await start(b);
  assert.deepEqual(V6_ALL.map((id) => item(api, id)), [[5, 10], [3, 5], [3, 5], [6, 12]]);
  mod.dispose();
});

test('version 6: damaged values of a stored save unlock nothing and leave the other entries alone', async () => {
  const records = (v: number): Record<string, number> => Object.fromEntries(DRIFT_ZONES.map((q) => [driftKey(q.id), v]));
  for (const bad of [-1, -5, -31, -1023, 0.5, -0.5, -(2 ** 40)]) {
    const b = bench(saveWith({ [FOUND_KEY]: bad, [FED_KEY]: bad, [DELIVERIES_KEY]: bad, ...records(bad), printed_report: 1 })), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), ['print_report'], String(bad));
    assert.deepEqual(V6_ALL.map((id) => item(api, id)[0]), [0, 0, 0, 0], String(bad));
    mod.dispose();
  }
  // Statues and shelters are sets of bits: a value out of range is no set at all.
  for (const [key, all] of [[FOUND_KEY, ALL_FOUND], [FED_KEY, ALL_FED]] as const) for (const bad of [all + 1, 2 * all + 1, all + 0.5, 1.5, 2 ** 32 + all, 2 ** 40 + 1, Number.MAX_VALUE]) {
    const b = bench(saveWith({ [key]: bad })), { mod, api } = await start(b);
    assert.equal(api.scan(), null, key + ' ' + bad);
    assert.deepEqual(V6_ALL.map((id) => item(api, id)[0]), [0, 0, 0, 0], key + ' ' + bad);
    mod.dispose();
  }
  // Parts of a delivery do not count: 4.9 are four.
  const part = bench(saveWith({ [DELIVERIES_KEY]: 4.9 })), p = await start(part);
  assert.deepEqual([ids(p.api.scan()), item(p.api, 'delivery_pro')], [['delivery_first'], [4, 5]]);
  p.mod.dispose();
  // One damaged record takes away the stars of its own zone only. A score beyond every goal is still three stars.
  const b = bench(saveWith({ ...drifts(3, 3, 3, 3), [driftKey(DRIFT_ZONES[1]!.id)]: -1100, [driftKey(DRIFT_ZONES[2]!.id)]: 9e8 })), { mod, api } = await start(b), ledger = new DriftLedger(b.s);
  ledger.reset();
  assert.deepEqual([ledger.totalStars, item(api, 'drift_king')], [9, [9, 12]]);
  assert.deepEqual(ids(api.scan()), ['drift_first']);
  mod.dispose();
});

test('version 6: NaN, Infinity and other things in a running Game unlock nothing, and a repaired value counts again', async () => {
  // JSON cannot hold these, but the progress of a running Game can.
  const b = bench(saveWith()), game = new Game(b.s, content()), { mod, api } = await start(b);
  game.script({ tick: 1, dt: 1 / 60, timeS: 0 });
  step(mod);
  const { money } = game.g, count = api.snapshot().count;
  for (const bad of [NaN, Infinity, -Infinity, '1023', '5', null, undefined, {}, [1], true]) {
    Object.assign(game.g.progress, { [FOUND_KEY]: bad, [FED_KEY]: bad, [DELIVERIES_KEY]: bad }, Object.fromEntries(DRIFT_ZONES.map((q) => [driftKey(q.id), bad])));
    assert.equal(api.scan(), null, String(bad));
    for (const [id] of V6) assert.deepEqual([api.isUnlocked(id), item(api, id)[0]], [false, 0], id + ' ' + String(bad));
  }
  assert.deepEqual([game.g.money, api.snapshot().count], [money, count]);
  Object.assign(game.g.progress, allDone6());
  assert.deepEqual(ids(api.scan()), V6.map(([id]) => id));
  mod.dispose();
  game.dispose();
});

test('version 6: each new entry pays its reward once, also after a reload', async () => {
  const cases: [string, Record<string, number>][] = [
    ['hidden_tiger_first', { [FOUND_KEY]: 1 }], ['hidden_tiger_all', { [FOUND_KEY]: ALL_FOUND, [codexKey('hidden_tiger_first')]: 1 }],
    ['cat_shelter_first', { [FED_KEY]: 1 }], ['cat_shelter_all', { [FED_KEY]: ALL_FED, [codexKey('cat_shelter_first')]: 1 }],
    ['delivery_first', { [DELIVERIES_KEY]: 1 }], ['delivery_pro', { [DELIVERIES_KEY]: 5, [codexKey('delivery_first')]: 1 }],
    ['drift_first', drifts(1)], ['drift_king', { ...drifts(3, 3, 3, 3), [codexKey('drift_first')]: 1 }],
  ];
  assert.deepEqual(cases.map(([id]) => id), V6.map(([id]) => id));
  for (const [id, progress] of cases) {
    const reward = V6.find((v) => v[0] === id)![3];
    const b = bench(saveWith(progress)), first = await start(b), u = first.api.scan();
    assert.deepEqual([ids(u), u?.rewardWon, u?.bonusWon], [[id], reward, 0], id);
    assert.equal(first.api.scan(), null, id);
    b.flush();
    assert.deepEqual(b.paid, [{ delta: reward, reason: CODEX_REWARD_REASON }], id);
    first.mod.dispose();

    const again = bench(null, b.storage), second = await start(again);
    assert.equal(second.api.isUnlocked(id), true, id);
    assert.equal(second.api.scan(), null, id);
    again.flush();
    assert.deepEqual(again.paid, [], id);
    second.mod.dispose();
  }
});

test('running Game: a real statue, shelter, delivery and drift unlock at once and reach the save', async () => {
  const b = bench(saveWith()), game = new Game(b.s, content()), { mod, api } = await start(b);
  let tick = 0;
  const run = (): void => { const c = { tick: ++tick, dt: 1 / 60, timeS: tick / 60 }; game.script(c); step(mod, 0.5, tick); game.resolve(c); b.flush(); };
  const opened = (): string[] => V6.map(([id]) => id).filter((id) => api.isUnlocked(id));
  run();
  assert.deepEqual(opened(), []);

  const tigers = new TigerController(b.s, { hint() {}, found() {} });
  tigers.attach(game);
  const find = (i: number): void => { b.moveTo(...TIGER_SITES[i]!.at); assert.equal(tigers.collect(i)?.site.index, i, 'the statue is blocked: ' + tigerBlockOf(b.s, game)); run(); };
  find(6);
  assert.deepEqual(opened(), ['hidden_tiger_first']);
  for (const { index } of TIGER_SITES) if (index !== 6 && index !== 9) find(index);
  assert.deepEqual([opened(), item(api, 'hidden_tiger_all')], [['hidden_tiger_first'], [9, 10]], 'the last statue is missing');
  find(9);
  assert.deepEqual(opened(), ['hidden_tiger_first', 'hidden_tiger_all']);
  tigers.dispose();

  assert.equal(care(game, SHELTER_SITES[3]!).fresh, true); run();
  assert.deepEqual(opened(), ['hidden_tiger_first', 'hidden_tiger_all', 'cat_shelter_first']);
  assert.equal(care(game, SHELTER_SITES[3]!).fresh, false);
  for (const q of SHELTER_SITES.slice(0, -1)) care(game, q);
  run();
  assert.deepEqual([api.isUnlocked('cat_shelter_all'), item(api, 'cat_shelter_all')], [false, [4, 5]], 'the last shelter is missing');
  care(game, SHELTER_SITES.at(-1)!); run();
  assert.equal(api.isUnlocked('cat_shelter_all'), true);

  const silent = { accepted() {}, settled() {}, failed() {}, knocked() {}, hurry() {} } as unknown as DeliverySynth, courier = new DeliveryController(b.s, silent);
  courier.attach(game);
  const pickUp = (n: number): void => {
    const hub = PICKUP_HUBS[n % PICKUP_HUBS.length]!;
    b.moveTo(...hub.at);
    assert.equal(courier.start(hub), true, 'the delivery is blocked: ' + courier.blocked());
  };
  pickUp(0); courier.cancel('quit'); run();
  assert.equal(api.isUnlocked('delivery_first'), false, 'an order that went back');
  for (let n = 1; n <= 5; n++) {
    pickUp(n);
    b.moveTo(...courier.active!.drop.at);
    assert.equal(courier.deliver(), true);
    run();
    assert.deepEqual([courier.doneCount, api.isUnlocked('delivery_first'), api.isUnlocked('delivery_pro')], [n, true, n === 5]);
  }
  courier.dispose();

  const drift = new DriftLedger(b.s), last = DRIFT_ZONES.at(-1)!;
  drift.attach(game);
  assert.equal(drift.record(last, last.goals[0] - 1)?.stars, 0); run();
  assert.equal(api.isUnlocked('drift_first'), false, 'a run without a star');
  assert.equal(drift.record(last, last.goals[0])?.stars, 1); run();
  assert.deepEqual([api.isUnlocked('drift_first'), api.isUnlocked('drift_king')], [true, false]);
  for (const q of DRIFT_ZONES.slice(0, -1)) drift.record(q, q.goals[2]);
  drift.record(last, last.goals[1]); run();
  assert.deepEqual([drift.totalStars, api.isUnlocked('drift_king'), item(api, 'drift_king')], [11, false, [11, 12]]);
  drift.record(last, last.goals[2]); run();

  assert.deepEqual(opened(), V6.map(([id]) => id));
  for (const id of opened()) assert.equal(b.stored().progress[codexKey(id)], 1, id);
  const { money } = game.g;
  run();
  assert.equal(game.g.money, money);
  assert.equal(b.stored().player.money, money);
  mod.dispose();
  game.dispose();
});

test('compatibility: a finished 60-entry save loads as 60 of 76, keeps its title and is not paid again', async () => {
  assert.equal(Object.keys(v5Marks()).length, 60);
  const b = bench(saveWith({ ...v5Marks(), [CODEX_RANK_KEY]: 8 })), { mod, api } = await start(b);
  assert.equal(api.scan(), null);
  const snap = api.snapshot();
  assert.deepEqual([snap.count, snap.total, snap.title, snap.nextTitle, snap.toNext], [60, 76, '고대 백년 수호자', '고려대 불멸의 호랑이', 4]);
  b.flush();
  assert.deepEqual(b.paid, []);
  mod.dispose();
});

test('compatibility: a 60-entry save that already did the four activities gets the eight entries and the tenth title at once', async () => {
  const b = bench(saveWith({ ...v5Marks(), [CODEX_RANK_KEY]: 8, ...allDone6() })), first = await start(b), u = first.api.scan();
  assert.deepEqual([ids(u), u?.count, u?.rewardWon, u?.promotedTo, u?.bonusWon], [V6.map(([id]) => id), 68, 18_000, '고려대 불멸의 호랑이', 25_000]);
  assert.equal(first.api.scan(), null);
  first.mod.dispose();
  const again = bench(null, b.storage), second = await start(again);
  assert.equal(second.api.snapshot().count, 68);
  assert.equal(second.api.scan(), null);
  again.flush();
  assert.deepEqual(again.paid, []);
  second.mod.dispose();
});

test('titles: 고려대 불멸의 호랑이 comes with the 64th entry and pays 25,000 won once, also after a reload', async () => {
  const b = bench(saveWith({ ...v5Marks(), [CODEX_RANK_KEY]: 8, [FOUND_KEY]: ALL_FOUND, [FED_KEY]: 1 })), first = await start(b);
  const u = first.api.scan();
  assert.deepEqual([u?.count, u?.promotedTo, u?.bonusWon], [63, null, 0]);
  assert.deepEqual([first.api.snapshot().title, first.api.snapshot().toNext], ['고대 백년 수호자', 1]);
  first.mod.dispose();

  const near = b.stored(), top = bench({ ...near, progress: { ...near.progress, [DELIVERIES_KEY]: 1 } }), second = await start(top);
  const last = second.api.scan();
  assert.deepEqual([ids(last), last?.count, last?.promotedTo, last?.rewardWon, last?.bonusWon], [['delivery_first'], 64, '고려대 불멸의 호랑이', 1000, 25_000]);
  const snap = second.api.snapshot();
  assert.deepEqual([snap.rankIndex, snap.title, snap.nextTitle, snap.toNext], [9, '고려대 불멸의 호랑이', '크림슨 안암의 영원한 전설', 8]);
  const card = campusCodexOf(top.s)!.drawer.cards.at(-1)!;
  assert.deepEqual([card.kind, card.title], ['rank', '고려대 불멸의 호랑이']);
  assert.match(card.note, /₩25,000/);
  assert.equal(second.api.scan(), null);
  top.flush();
  assert.deepEqual(top.paid.filter((p) => p.reason === CODEX_RANK_REASON), [{ delta: 25_000, reason: CODEX_RANK_REASON }]);
  assert.equal(top.stored().progress[CODEX_RANK_KEY], 9);
  second.mod.dispose();

  // The rest of the entries bring their rewards, but no second bonus.
  const save = top.stored(), again = bench({ ...save, progress: { ...save.progress, ...allDone6() } }), third = await start(again);
  assert.equal(third.api.snapshot().title, '고려대 불멸의 호랑이');
  const rest = third.api.scan();
  assert.deepEqual([rest?.count, rest?.promotedTo, rest?.bonusWon, rest?.rewardWon], [68, null, 0, 3000 + 3000 + 1000 + 4000]);
  assert.equal(third.api.scan(), null);
  again.flush();
  assert.deepEqual(again.paid.map((p) => p.reason), [CODEX_REWARD_REASON]);
  third.mod.dispose();
});

// ---- the drawer on a page

/** As much of a page as the drawer uses. */
class PageElement extends EventTarget {
  readonly children: (PageElement | string)[] = [];
  readonly style: Record<string, string> = {};
  readonly attributes: Record<string, string> = {};
  readonly tag: string;
  readonly page: { activeElement: PageElement | null };
  parent: PageElement | null = null;
  scrollTop = 0;
  tabIndex = 0;
  locks = 0;
  constructor(tag: string, page: { activeElement: PageElement | null }) { super(); this.tag = tag; this.page = page; }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  getAttribute(k: string): string | null { return this.attributes[k] ?? null; }
  append(...list: (PageElement | string)[]): void { for (const c of list) { if (c instanceof PageElement) { c.remove(); c.parent = this; } this.children.push(c); } }
  replaceChildren(...list: (PageElement | string)[]): void { this.children.length = 0; this.append(...list); }
  remove(): void { const list = this.parent?.children; if (list) list.splice(list.indexOf(this), 1); this.parent = null; }
  focus(): void { this.page.activeElement = this; }
  click(): void { this.dispatchEvent(new Event('click')); }
  requestPointerLock(): Promise<void> { this.locks++; return Promise.resolve(); }
  get lastElementChild(): PageElement | null { return this.children.filter((c) => c instanceof PageElement).at(-1) ?? null; }
  get textContent(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v: string) { this.replaceChildren(v); }
  all(cls: string): PageElement[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...((c.attributes.class ?? '').split(' ').includes(cls) ? [c] : []), ...c.all(cls)])); }
}

/** Runs the module with a page. Every listener on the document is counted. */
async function onPage(save: SaveV1 | null, body: (r: {
  b: Bench; mod: GameModule; api: CampusCodexAPI; ui: PageElement; head: PageElement; view: PageElement; w: ReturnType<typeof fakeWindow>;
  page: EventTarget & { activeElement: PageElement | null; pointerLockElement: object | null; listening: number };
}) => void | Promise<void>): Promise<void> {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document'), w = fakeWindow();
  const page = Object.assign(new EventTarget(), {
    activeElement: null as PageElement | null, pointerLockElement: null as object | null, listening: 0, createElement: (t: string) => new PageElement(t, page), querySelector: () => null,
    exitPointerLock() { page.pointerLockElement = null; page.dispatchEvent(new Event('pointerlockchange')); },
    getElementById: (id: string): PageElement | null => (id === 'ui' ? ui : id === 'view' ? view : null),
  });
  const add = page.addEventListener.bind(page), drop = page.removeEventListener.bind(page);
  page.addEventListener = (...a: Parameters<typeof add>) => { page.listening++; add(...a); };
  page.removeEventListener = (...a: Parameters<typeof drop>) => { page.listening--; drop(...a); };
  const head = new PageElement('head', page), ui = new PageElement('div', page), view = new PageElement('canvas', page);
  Object.assign(page, { head, body: ui });
  Object.defineProperty(globalThis, 'document', { value: page, configurable: true, writable: true });
  const b = bench(save), mod = createCampusCodex(b.s);
  try {
    await mod.init();
    await body({ b, mod, api: campusCodexOf(b.s)!.api, ui, head, view, w, page });
  } finally {
    mod.dispose();
    if (had) Object.defineProperty(globalThis, 'document', had); else delete (globalThis as { document?: unknown }).document;
    w.restore();
  }
}
const titles = (ui: PageElement): string[] => ui.all('ccx-title').map((e) => e.textContent);

test('drawer: the head shows n / 76, the title and a bar with a mark for every title', async () => {
  await onPage(saveWith({ ...marks(17), [CODEX_RANK_KEY]: 2 }), ({ api, ui }) => {
    assert.equal(api.open(), true);
    assert.equal(ui.all('ccx-count')[0]!.textContent, '17 / 76');
    assert.equal(ui.all('ccx-rank')[0]!.textContent, '참살이 터줏대감');
    assert.equal(ui.all('ccx-next')[0]!.textContent, '다음 칭호 민주광장 핵인싸까지 1개');
    const { attributes } = ui.all('ccx-track')[0]!;
    assert.deepEqual([attributes.role, attributes['aria-valuenow'], attributes['aria-valuemax']], ['progressbar', '17', '76']);
    assert.equal(ui.all('ccx-fill')[0]!.style.transform, 'scaleX(' + 17 / 76 + ')');
    assert.deepEqual(ui.all('ccx-mark').map((m) => m.attributes.style), CODEX_RANKS.slice(1).map((k) => 'left:' + (k.at / 76) * 100 + '%'));
    assert.equal(ui.all('ccx-mark').length, 10);
    assert.equal(ui.all('ccx-item').length, 76);
  });
});

test('drawer: a click on a chip shows its category only, with its own count', async () => {
  await onPage(saveWith(marks(3)), ({ api, ui }) => {
    api.open();
    const chips = ui.all('ccx-tab');
    assert.deepEqual(chips.map((c) => c.textContent), ['전체3/76', '캠퍼스 탐방3/19', '동물 친구0/6', '미식·생활0/18', '포토·활동0/21', '밤과 계절0/12']);
    CODEX_CATEGORIES.forEach((c, i) => {
      chips[i + 1]!.click();
      assert.equal(api.tab, c.id);
      assert.deepEqual(titles(ui), CODEX_MILESTONES.filter((m) => m.category === c.id).map((m) => m.title));
      assert.deepEqual(chips.map((q) => q.attributes['aria-selected'] === 'true'), chips.map((_, k) => k === i + 1));
    });
    chips[0]!.click();
    assert.equal(titles(ui).length, 76);
  });
});

test('drawer: 미달성만 보기 hides finished entries in every category and stays on when the drawer opens again', async () => {
  await onPage(saveWith(marks(19)), ({ b, api, ui }) => {
    api.open();
    const only = (): PageElement => ui.all('ccx-only')[0]!;
    assert.deepEqual([only().tag, only().attributes.role, only().attributes['aria-checked'], only().textContent], ['button', 'switch', 'false', '미달성만 보기']);
    only().click();
    assert.equal(api.pendingOnly, true);
    assert.equal(only().attributes['aria-checked'], 'true');
    assert.deepEqual(titles(ui), CODEX_MILESTONES.slice(19).map((m) => m.title));
    assert.equal(ui.all('ccx-count')[0]!.textContent, '19 / 76', 'the count is that of the whole codex');
    api.select('explore');
    assert.deepEqual(titles(ui), []);
    assert.equal(ui.all('ccx-none')[0]!.textContent, '이 분류는 모두 기록했습니다.');
    api.select('animal');
    api.close(); api.open();
    assert.equal(only().attributes['aria-checked'], 'true');
    assert.equal(titles(ui).length, 6);
    // An entry that is found while the drawer is open leaves the list.
    b.moveTo(-42, 5);
    api.scan();
    assert.equal(titles(ui).includes('비둘기 광장 탐방'), false);
    api.showPendingOnly(false);
    assert.equal(titles(ui).length, 6);
  });
});

test('drawer: with all 76 entries the list of missing ones says so', async () => {
  await onPage(saveWith({ ...marks(76), [CODEX_RANK_KEY]: 10 }), ({ api, ui }) => {
    api.open();
    api.showPendingOnly(true);
    assert.equal(ui.all('ccx-none')[0]!.textContent, '도감을 모두 채웠습니다.');
    assert.equal(ui.all('ccx-rank')[0]!.textContent, '크림슨 안암의 영원한 전설');
    assert.equal(ui.all('ccx-next')[0]!.textContent, '모든 칭호를 얻었습니다');
  });
});

test('drawer: arrow keys move through the chips, and leave Tab, Enter and Space on the switch to the browser', async () => {
  await onPage(null, ({ api, ui, w, page }) => {
    w.press('KeyJ');
    assert.equal(page.activeElement, ui.all('ccx-tab')[0]);
    for (const [code, want] of [['ArrowRight', 'explore'], ['ArrowDown', 'photo'], ['ArrowLeft', 'life'], ['ArrowUp', 'all'], ['ArrowLeft', 'night'], ['ArrowRight', 'all']] as const) {
      assert.equal(w.press(code).defaultPrevented, true);
      assert.equal(api.tab, want, code);
      assert.equal(page.activeElement?.attributes['aria-selected'], 'true');
    }
    assert.deepEqual(ui.all('ccx-tab').map((t) => t.tabIndex), [0, -1, -1, -1, -1, -1]);
    ui.all('ccx-only')[0]!.focus();
    for (const code of ['Tab', 'Enter', 'Space', 'ArrowRight']) assert.equal(w.press(code).defaultPrevented, false, code);
    assert.equal(api.tab, 'all');
  });
});

test('drawer: opening lets the mouse go without a pause, J and Escape give it back', async () => {
  await onPage(null, ({ api, view, w, page }) => {
    let pauses = 0;
    page.addEventListener('pointerlockchange', () => { if (page.pointerLockElement === null) pauses++; });
    for (const [i, key] of ['KeyJ', 'Escape'].entries()) {
      page.pointerLockElement = view;
      w.press('KeyJ');
      assert.deepEqual([api.isOpen, page.pointerLockElement, pauses], [true, null, 0]);
      w.press(key);
      assert.deepEqual([api.isOpen, view.locks, page.activeElement], [false, i + 1, view]);
    }
  });
});

test('drawer: dispose() twice leaves no element, style or listener', async () => {
  await onPage(null, ({ b, mod, api, ui, head, page }) => {
    b.moveTo(0, 0);
    api.scan();
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 1, tick: 1 });
    assert.equal(ui.all('ccx-card').length, 1);
    api.open();
    assert.equal(ui.all('ccx-panel').length, 1);
    assert.equal(head.children.length, 1);
    mod.dispose();
    mod.dispose();
    assert.deepEqual([ui.children.length, head.children.length], [0, 0]);
    assert.equal(page.listening, 0);
  });
});

test('wiring: src/app/modules.ts registers campusCodex right after photoChallenge', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const modules = readFileSync(root + 'src/app/modules.ts', 'utf8');
  assert.match(modules, /^import \{ createModule as campusCodex \} from '\.\.\/gameplay\/campus_codex\/module\.ts';$/m);
  assert.match(modules, /^export const MODULES.*photoChallenge, (?:tigerBadges, )?campusCodex, /m);
});

// ---- version 7: lost property, call taxi, photo arches, LED crossings, rooftop signs

const v6Marks = (): Record<string, number> => ({ ...v5Marks(), ...Object.fromEntries(V6.map(([id]) => [codexKey(id), 1])) });
/** Everything that lost property and call taxi can leave in a save, with exactly ten rides and three in a row. */
const allDone7 = (): Record<string, number> => ({ [LOST_FOUND_KEY]: ALL_RETURNED, [TAXI_KEY]: TITLE_RIDES, [TAXI_STREAK_KEY]: 3 });
const V7_COUNTED = ['lost_found_first', 'lost_found_all', 'taxi_first', 'taxi_streak', 'taxi_master'];
const V7_COUNTS = ['lost_found_all', 'taxi_streak', 'taxi_master'];
/** The three entries of places: where they open, how far, and whether they wait for the night. */
const V7_PLACES = [
  { id: 'photo_frame_visit', zones: ZONES.photoFrames, r: 12, night: false },
  { id: 'smart_crosswalk_night', zones: ZONES.smartCrosswalks, r: 14, night: true },
  { id: 'rooftop_signs_night', zones: ZONES.rooftopSigns, r: 30, night: true },
] as const;
const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

test('version 7: the eight new entries have their title, category, reward and target', () => {
  assert.equal(V7.length, 8);
  for (const [id, title, category, won] of V7) {
    const m = milestoneById(id);
    assert.deepEqual([m?.title, m?.category, m?.rewardWon], [title, category, won], id);
  }
  const target = (id: string): number | null => { const r = milestoneById(id)!.rule; return r.kind === 'count' ? r.target : null; };
  assert.deepEqual(V7.map(([id]) => target(id)), [null, 1, 10, 1, 3, 10, null, null]);
  assert.deepEqual([ITEM_TOTAL, ALL_RETURNED, TITLE_RIDES], [10, 1023, 10]);
  assert.deepEqual([LOST_FOUND_KEY, TAXI_KEY, TAXI_STREAK_KEY], ['lost_found.mask', 'taxi.done', 'taxi.bestStreak']);
  assert.equal(milestoneById('taxi_master')!.title, TAXI_TITLE);
});

test('version 7: the entries of versions 3 to 6 keep title, category, reward and order', () => {
  for (const [id, title, category, won] of [...V3, ...V4, ...V5, ...V6]) {
    const m = milestoneById(id);
    assert.deepEqual([m?.title, m?.category, m?.rewardWon], [title, category, won], id);
  }
  const fresh = new Set(V7.map(([id]) => id)), old = CODEX_MILESTONES.filter((m) => !fresh.has(m.id));
  assert.equal(old.length, 68);
  assert.deepEqual(CODEX_CATEGORIES.map((c) => old.filter((m) => m.category === c.id).length), [18, 6, 15, 19, 10]);
  assert.deepEqual(new Set(old.map((m) => codexKey(m.id))), new Set(Object.keys(v6Marks())));
});

test('version 7: saved items and rides unlock at the first scan, one below stays shut', async () => {
  const one = ['lost_found_first'], both = ['lost_found_first', 'lost_found_all'];
  const cases: [Record<string, number>, string[]][] = [
    [{ [LOST_FOUND_KEY]: 0 }, []], ...LOST_ITEMS.map((q): [Record<string, number>, string[]] => [{ [LOST_FOUND_KEY]: 1 << q.index }, one]),
    // The mask is a set: nine items stay nine, whichever is missing and however large the number is.
    ...LOST_ITEMS.map((q): [Record<string, number>, string[]] => [{ [LOST_FOUND_KEY]: ALL_RETURNED & ~(1 << q.index) }, one]),
    [{ [LOST_FOUND_KEY]: 10 }, one], [{ [LOST_FOUND_KEY]: ALL_RETURNED }, both],
    [{ [TAXI_KEY]: 0 }, []], [{ [TAXI_KEY]: 1 }, ['taxi_first']], [{ [TAXI_KEY]: 9 }, ['taxi_first']],
    [{ [TAXI_KEY]: 10 }, ['taxi_first', 'taxi_master']], [{ [TAXI_KEY]: 400 }, ['taxi_first', 'taxi_master']],
    [{ [TAXI_STREAK_KEY]: 0 }, []], [{ [TAXI_STREAK_KEY]: 2 }, []], [{ [TAXI_STREAK_KEY]: 3 }, ['taxi_streak']], [{ [TAXI_STREAK_KEY]: 12 }, ['taxi_streak']],
    [{ [TAXI_KEY]: 5, [TAXI_STREAK_KEY]: 2 }, ['taxi_first']],
    // The fares, the row of the delivery job and the golden tigers are none of them.
    [{ [TAXI_EARNED_KEY]: 90_000, [BEST_STREAK_KEY]: 9 }, []], [{ [FOUND_KEY]: 1 }, ['hidden_tiger_first']],
  ];
  for (const [progress, want] of cases) {
    const b = bench(saveWith(progress)), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), want, JSON.stringify(progress));
    mod.dispose();
  }
});

test('version 7: the drawer counts items, the best row and rides', async () => {
  const b = bench(saveWith({ [LOST_FOUND_KEY]: 0b10_0110_0101, [TAXI_KEY]: 7, [TAXI_STREAK_KEY]: 2 })), { mod, api } = await start(b);
  assert.deepEqual(V7_COUNTS.map((id) => item(api, id)), [[5, 10], [2, 3], [7, 10]]);
  assert.deepEqual(['photo_frame_visit', 'smart_crosswalk_night', 'rooftop_signs_night'].map((id) => item(api, id)), [[0, 1], [0, 1], [0, 1]]);
  mod.dispose();
});

test('version 7: damaged values of a stored save unlock nothing and leave the other entries alone', async () => {
  for (const bad of [-1, -5, -1023, 0.5, -0.5, -(2 ** 40)]) {
    const b = bench(saveWith({ [LOST_FOUND_KEY]: bad, [TAXI_KEY]: bad, [TAXI_STREAK_KEY]: bad, printed_report: 1 })), { mod, api } = await start(b);
    assert.deepEqual(ids(api.scan()), ['print_report'], String(bad));
    assert.deepEqual(V7_COUNTS.map((id) => item(api, id)[0]), [0, 0, 0], String(bad));
    mod.dispose();
  }
  // A mask out of range is no set at all.
  for (const bad of [ALL_RETURNED + 1, 2 * ALL_RETURNED + 1, ALL_RETURNED + 0.5, 1.5, 2 ** 32 + ALL_RETURNED, 2 ** 40 + 1, Number.MAX_VALUE]) {
    const b = bench(saveWith({ [LOST_FOUND_KEY]: bad })), { mod, api } = await start(b);
    assert.equal(api.scan(), null, String(bad));
    assert.deepEqual(item(api, 'lost_found_all'), [0, 10], String(bad));
    mod.dispose();
  }
  // Parts of a ride do not count.
  const b = bench(saveWith({ [TAXI_KEY]: 9.9, [TAXI_STREAK_KEY]: 2.9 })), { mod, api } = await start(b);
  assert.deepEqual(ids(api.scan()), ['taxi_first']);
  assert.deepEqual(V7_COUNTS.map((id) => item(api, id)[0]), [0, 2, 9]);
  mod.dispose();
});

test('version 7: NaN, Infinity and other things in a running Game unlock nothing, and a repaired value counts again', async () => {
  const b = bench(saveWith()), game = new Game(b.s, content()), { mod, api } = await start(b);
  game.script({ tick: 1, dt: 1 / 60, timeS: 0 });
  step(mod);
  const { money } = game.g, count = api.snapshot().count;
  for (const bad of [NaN, Infinity, -Infinity, '1023', '10', null, undefined, {}, [1], true]) {
    Object.assign(game.g.progress, { [LOST_FOUND_KEY]: bad, [TAXI_KEY]: bad, [TAXI_STREAK_KEY]: bad });
    assert.equal(api.scan(), null, String(bad));
    for (const id of V7_COUNTED) assert.deepEqual([api.isUnlocked(id), item(api, id)[0]], [false, 0], id + ' ' + String(bad));
  }
  assert.deepEqual([game.g.money, api.snapshot().count], [money, count]);
  Object.assign(game.g.progress, allDone7());
  assert.deepEqual(ids(api.scan()), V7_COUNTED);
  mod.dispose();
  game.dispose();
});

test('version 7: the zones are the sites of their modules', () => {
  assert.deepEqual(ZONES.photoFrames, PHOTO_FRAME_SITES.map(({ x, z }) => ({ x, z, r: 12 })));
  assert.deepEqual(ZONES.smartCrosswalks, CROSSWALK_SITES.map(({ at: [x, z] }) => ({ x, z, r: 14 })));
  assert.deepEqual([ZONES.photoFrames.length, ZONES.smartCrosswalks.length], [4, 16]);
  for (const [i, q] of CROSSWALK_SITES.entries()) for (const [x, z] of q.strips) assert.ok(apart({ x, z }, ZONES.smartCrosswalks[i]!) < 12, q.id + ' has a strip outside');
  // Two signs hang over the middle of 참살이길, where night_chamsari is the entry of the night.
  const [middle] = ZONES.chamsari, kept = ROOF_SIGNS.filter((q) => q.id !== 'karaoke' && q.id !== 'comics');
  assert.deepEqual(ZONES.rooftopSigns, kept.map((q) => { const [x, z] = signPoint(q, 0, 8); return { x, z, r: 30 }; }));
  assert.equal(ZONES.rooftopSigns.length, 14);
  assert.deepEqual(new Set(kept.map((q) => q.zone)), new Set(ROOF_SIGNS.map((q) => q.zone)), 'every street keeps a sign');
  for (const q of ZONES.rooftopSigns) assert.ok(apart(q, middle!) > q.r);
  for (const { id, zones, night } of V7_PLACES) assert.deepEqual(milestoneById(id)!.rule, night ? { kind: 'zone', zones, night: NIGHT_LEVEL } : { kind: 'zone', zones }, id);
});

test('version 7: every arch, crossing and sign opens its entry inside its circle, on foot or not, and not a metre outside', async () => {
  for (const { id, zones, r, night } of V7_PLACES) for (const [i, q] of zones.entries()) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const b = bench(), { mod, api } = await start(b), { environment, entities } = b.s, name = id + ' ' + i;
    if (i % 2 === 1) entities.mutate(entities.playerId, 'physics', (e) => { e.vehicle = 99 as EntityId; });
    if (night) {
      b.moveTo(q.x, q.z);
      api.scan();
      assert.equal(api.isUnlocked(id), false, name + ' by day');
      environment.setClock(NIGHT);
    }
    const out = { x: q.x + dx * (r + 1), z: q.z + dz * (r + 1) };
    if (zones.every((k) => apart(k, out) > k.r)) {
      b.moveTo(out.x, out.z);
      api.scan();
      assert.equal(api.isUnlocked(id), false, name + ' from outside');
    }
    b.moveTo(q.x + dx * (r - 0.5), q.z + dz * (r - 0.5));
    assert.ok(ids(api.scan()).includes(id), name);
    mod.dispose();
  }
});

test('version 7: the arches open by night too, the other two wait for the night level', async () => {
  const dark = bench(), { mod, api } = await start(dark);
  dark.s.environment.setClock(NIGHT);
  dark.moveTo(ZONES.photoFrames[3]!.x, ZONES.photoFrames[3]!.z);
  assert.ok(ids(api.scan()).includes('photo_frame_visit'));
  mod.dispose();
  for (const { id, zones } of V7_PLACES.slice(1)) {
    const b = bench(), run = await start(b), { environment } = b.s;
    b.moveTo(zones[0]!.x, zones[0]!.z);
    run.api.scan();
    let minute = NOON;
    while (environment.night < NIGHT_LEVEL) {
      assert.equal(run.api.scan(), null, id);
      environment.setClock(++minute);
    }
    assert.deepEqual(ids(run.api.scan()), [id]);
    run.mod.dispose();
  }
});

test('world.json: the places of version 7 are open ground, and a street passes the crossings and signs', { skip: existsSync(worldUrl) ? false : 'public/data/world.json is not here' }, () => {
  type Ring = [number, number][];
  const w = JSON.parse(readFileSync(worldUrl, 'utf8')) as { buildings: { id: string; ring: Ring }[]; roads: { pts: Ring }[] };
  const inRing = (x: number, z: number, ring: Ring): boolean => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i]!, [c, d] = ring[j]!; if ((b > z) !== (d > z) && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit; }
    return hit;
  };
  const gap = (x: number, z: number, pts: Ring): number => Math.min(...pts.slice(1).map(([c, d], i) => {
    const [a, b] = pts[i]!, t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (z - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2 || 1)));
    return Math.hypot(x - a - t * (c - a), z - b - t * (d - b));
  }));
  // Arches stand on lawns beside the footpaths, so only the way to them has to be short.
  for (const [name, zones, most] of [['arches', ZONES.photoFrames, 16], ['crossings', ZONES.smartCrosswalks, 1], ['signs', ZONES.rooftopSigns, 6]] as const) for (const q of zones) {
    assert.equal(w.buildings.find((b) => inRing(q.x, q.z, b.ring))?.id, undefined, name);
    assert.ok(w.roads.some((r) => gap(q.x, q.z, r.pts) < most), name + ' have no way to them');
  }
});

test('version 7: each new entry pays its reward once, also after a reload', async () => {
  const [arch, crossing, sign] = V7_PLACES.map((q) => q.zones[0]!), day = NOON;
  const cases: [string, Record<string, number>, { x: number; z: number }, number][] = [
    ['photo_frame_visit', {}, arch!, day],
    ['lost_found_first', { [LOST_FOUND_KEY]: 1 }, FAR, day], ['lost_found_all', { [LOST_FOUND_KEY]: ALL_RETURNED, [codexKey('lost_found_first')]: 1 }, FAR, day],
    ['taxi_first', { [TAXI_KEY]: 1 }, FAR, day], ['taxi_streak', { [TAXI_STREAK_KEY]: 3 }, FAR, day], ['taxi_master', { [TAXI_KEY]: 10, [codexKey('taxi_first')]: 1 }, FAR, day],
    ['smart_crosswalk_night', {}, crossing!, NIGHT], ['rooftop_signs_night', {}, sign!, NIGHT],
  ];
  assert.deepEqual(cases.map(([id]) => id), V7.map(([id]) => id));
  for (const [id, progress, at, clock] of cases) {
    const reward = V7.find((v) => v[0] === id)![3];
    const b = bench(saveWith(progress)), first = await start(b);
    b.s.environment.setClock(clock);
    b.moveTo(at.x, at.z);
    const u = first.api.scan();
    assert.deepEqual([ids(u), u?.rewardWon, u?.bonusWon], [[id], reward, 0], id);
    assert.equal(first.api.scan(), null, id);
    b.flush();
    assert.deepEqual(b.paid, [{ delta: reward, reason: CODEX_REWARD_REASON }], id);
    first.mod.dispose();

    const again = bench(null, b.storage), second = await start(again);
    again.s.environment.setClock(clock);
    again.moveTo(at.x, at.z);
    assert.equal(second.api.isUnlocked(id), true, id);
    assert.equal(second.api.scan(), null, id);
    again.flush();
    assert.deepEqual(again.paid, [], id);
    second.mod.dispose();
  }
});

test('running Game: real finds and taxi rides unlock at once and reach the save', async () => {
  const b = bench(saveWith()), game = new Game(b.s, content()), { mod, api } = await start(b), { entities } = b.s;
  let tick = 0;
  const run = (): void => { const c = { tick: ++tick, dt: 1 / 60, timeS: tick / 60 }; game.script(c); step(mod, 0.5, tick); game.resolve(c); b.flush(); };
  const opened = (): string[] => V7_COUNTED.filter((id) => api.isUnlocked(id));
  run();
  assert.deepEqual(opened(), []);

  const finds = new LostFoundController(b.s);
  finds.attach(game);
  const pick = (i: number): void => { b.moveTo(LOST_ITEMS[i]!.x, LOST_ITEMS[i]!.z); assert.equal(finds.collect(i)?.item.index, i, 'the item is blocked'); run(); };
  pick(4);
  assert.deepEqual(opened(), ['lost_found_first']);
  for (const { index } of LOST_ITEMS) if (index !== 4 && index !== 9) pick(index);
  assert.deepEqual([opened(), item(api, 'lost_found_all')], [['lost_found_first'], [9, 10]], 'the last item is missing');
  pick(9);
  assert.deepEqual(opened(), ['lost_found_first', 'lost_found_all']);
  finds.dispose();

  const silent = { boarded() {}, arrived() {}, failed() {}, hurry() {}, knocked() {} } as unknown as TaxiSynth, taxi = new TaxiController(b.s, silent);
  taxi.attach(game);
  const car = entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'taxi', position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100 });
  entities.mutate(entities.playerId, 'physics', (e) => { e.vehicle = car; });
  const park = ([x, z]: readonly [number, number]): void => { b.moveTo(x, z); entities.mutate(car, 'physics', (e) => { e.position = { x, y: 0, z }; }); };
  const board = (n: number): void => { const stand = STANDS[n % STANDS.length]!; park(stand.at); assert.equal(taxi.start(stand.id), true, 'the ride is blocked: ' + taxi.blocked()); };
  const arrive = (n: number): void => { board(n); park(taxi.active!.to.at); assert.equal(taxi.arrive(), true); run(); };
  board(0); taxi.cancel('quit'); run();
  assert.equal(api.isUnlocked('taxi_first'), false, 'a ride that was given up');
  arrive(1);
  assert.deepEqual([taxi.doneCount, api.isUnlocked('taxi_first'), api.isUnlocked('taxi_streak')], [1, true, false]);
  arrive(2);
  board(3); taxi.cancel('quit'); run();
  arrive(3);
  assert.deepEqual([taxi.doneCount, taxi.bestStreak, api.isUnlocked('taxi_streak')], [3, 2, false], 'three rides, but never three in a row');
  arrive(4); arrive(5);
  assert.deepEqual([taxi.doneCount, taxi.bestStreak, api.isUnlocked('taxi_streak'), api.isUnlocked('taxi_master')], [5, 3, true, false]);
  for (let n = 6; n <= 9; n++) arrive(n);
  assert.deepEqual([taxi.doneCount, api.isUnlocked('taxi_master'), item(api, 'taxi_master')], [9, false, [9, 10]]);
  arrive(10);
  taxi.dispose();

  assert.deepEqual(opened(), V7_COUNTED);
  for (const id of opened()) assert.equal(b.stored().progress[codexKey(id)], 1, id);
  const { money } = game.g;
  run();
  assert.equal(game.g.money, money);
  assert.equal(b.stored().player.money, money);
  mod.dispose();
  game.dispose();
});

test('compatibility: a finished 68-entry save loads as 68 of 76, keeps its title and is not paid again', async () => {
  assert.equal(Object.keys(v6Marks()).length, 68);
  const b = bench(saveWith({ ...v6Marks(), [CODEX_RANK_KEY]: 9 })), { mod, api } = await start(b);
  assert.equal(api.scan(), null);
  const snap = api.snapshot();
  assert.deepEqual([snap.count, snap.total, snap.title, snap.nextTitle, snap.toNext], [68, 76, '고려대 불멸의 호랑이', '크림슨 안암의 영원한 전설', 4]);
  b.flush();
  assert.deepEqual(b.paid, []);
  mod.dispose();
});

test('titles: 크림슨 안암의 영원한 전설 comes with the 72nd entry and pays 30,000 won once, also after a reload', async () => {
  const b = bench(saveWith({ ...v6Marks(), [CODEX_RANK_KEY]: 9, [LOST_FOUND_KEY]: ALL_RETURNED, [TAXI_KEY]: 1 })), first = await start(b);
  const u = first.api.scan();
  assert.deepEqual([u?.count, u?.promotedTo, u?.bonusWon, u?.rewardWon], [71, null, 0, 6000]);
  assert.deepEqual([first.api.snapshot().title, first.api.snapshot().toNext], ['고려대 불멸의 호랑이', 1]);
  first.mod.dispose();

  const near = b.stored(), top = bench({ ...near, progress: { ...near.progress, [TAXI_STREAK_KEY]: 3 } }), second = await start(top);
  const last = second.api.scan();
  assert.deepEqual([ids(last), last?.count, last?.promotedTo, last?.rewardWon, last?.bonusWon], [['taxi_streak'], 72, '크림슨 안암의 영원한 전설', 2000, 30_000]);
  const snap = second.api.snapshot();
  assert.deepEqual([snap.rankIndex, snap.title, snap.nextTitle, snap.toNext], [10, '크림슨 안암의 영원한 전설', null, 0]);
  const card = campusCodexOf(top.s)!.drawer.cards.at(-1)!;
  assert.deepEqual([card.kind, card.title], ['rank', '크림슨 안암의 영원한 전설']);
  assert.match(card.note, /₩30,000/);
  assert.equal(second.api.scan(), null);
  top.flush();
  assert.deepEqual(top.paid.filter((p) => p.reason === CODEX_RANK_REASON), [{ delta: 30_000, reason: CODEX_RANK_REASON }]);
  assert.equal(top.stored().progress[CODEX_RANK_KEY], 10);
  second.mod.dispose();

  // The last four entries bring their rewards, but no second bonus.
  const save = top.stored(), again = bench({ ...save, progress: { ...save.progress, ...allDone7() } }), third = await start(again), { environment } = again.s;
  assert.equal(third.api.snapshot().title, '크림슨 안암의 영원한 전설');
  assert.deepEqual(ids(third.api.scan()), ['taxi_master']);
  environment.setClock(NIGHT);
  for (const { id, zones } of V7_PLACES) { again.moveTo(zones[0]!.x, zones[0]!.z); assert.deepEqual(ids(third.api.scan()), [id]); }
  assert.deepEqual([third.api.snapshot().count, third.api.snapshot().total, third.api.scan()], [76, 76, null]);
  again.flush();
  assert.deepEqual(again.paid.map((p) => [p.delta, p.reason]), [4000, 1000, 1000, 1000].map((n) => [n, CODEX_REWARD_REASON]));
  third.mod.dispose();
});
