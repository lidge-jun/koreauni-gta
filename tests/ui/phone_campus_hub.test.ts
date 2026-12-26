import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createLoop } from '../../src/app/loop.ts';
import type { Loop } from '../../src/app/loop.ts';
import { createRandom } from '../../src/app/random.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { HudState } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { BEST_STREAK_KEY, DONE_KEY } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { COMPLETE_KEY as DRIFT_COMPLETE, COMPLETE_TITLE as DRIFT_TITLE, DRIFT_ZONES, recordKey as driftKey, TOTAL_STARS as DRIFT_STARS } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { COMPLETE_KEY, recordKey, SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { BEST_STREAK_KEY as TAXI_STREAK_KEY, DONE_KEY as TAXI_KEY, TITLE as TAXI_TITLE, TITLE_RIDES } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { ALL_FOUND, COMPLETE_TITLE as TIGER_TITLE, FOUND_KEY, TIGER_SITES, TIGER_TOTAL } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { ALL_FOUND as ALL_ITEMS, FOUND_KEY as ITEMS_KEY, ITEM_TOTAL, LOST_FOUND_TITLE, LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { ALL_SOLVED, QUESTION_COUNT, SOLVED_KEY } from '../../src/gameplay/campus_quiz/catalog.ts';
import { COURSES, recordKey as runKey } from '../../src/gameplay/campus_running_club/catalog.ts';
import { RIDES_KEY } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../../src/gameplay/photo_challenge/catalog.ts';
import { createPhotoChallenge } from '../../src/gameplay/photo_challenge/module.ts';
import { ALL_READ, BOARD_COUNT, READ_KEY } from '../../src/places/campus_boards/sites.ts';
import { TIPPED_KEY } from '../../src/places/campus_busking/sites.ts';
import { FED_KEY } from '../../src/places/campus_cat_shelters/sites.ts';
import { ALL_VISITED, BOOTH_COUNT, BOOTH_SITES, VISITED_KEY } from '../../src/places/campus_club_fair/sites.ts';
import { READ_KEY as HISTORY_KEY } from '../../src/places/campus_history_walk/sites.ts';
import { ALL_SEEN, SEEN_KEY, VIEW_COUNT } from '../../src/places/campus_viewpoints/sites.ts';
import { campusActivities, campusCulture, campusFair, campusOutings, campusRunClub, campusServices, campusTrophies, RUNCLUB_STAR_TOTAL, STALLS_KEY } from '../../src/ui/phone_apps/campus_hub.ts';
import { CAMPUS_LOCK_NOTICE, CAMPUS_TIMES, CAMPUS_WEATHERS, CampusHub, createModule } from '../../src/ui/phone_apps/index.ts';
import type { PhoneAppsRuntime } from '../../src/ui/phone_apps/index.ts';
import { PHONE_APPS_CSS } from '../../src/ui/phone_apps/styles.ts';

// ---- A small page

type Fn = (...args: unknown[]) => void;

class El {
  readonly tagName: string;
  className = '';
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  hidden = false;
  disabled = false;
  type = '';
  value = '';
  offsetWidth = 0;
  parentNode: El | null = null;
  children: El[] = [];
  readonly attrs = new Map<string, string>();
  readonly listeners = new Map<string, Set<Fn>>();
  #own = '';
  readonly classList = {
    contains: (n: string): boolean => this.className.split(' ').includes(n),
    add: (n: string): void => { this.classList.toggle(n, true); },
    remove: (n: string): void => { this.classList.toggle(n, false); },
    toggle: (n: string, on = !this.classList.contains(n)): boolean => {
      const rest = this.className.split(' ').filter((c) => c !== '' && c !== n);
      this.className = (on ? [...rest, n] : rest).join(' ');
      return on;
    },
  };
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  get textContent(): string { return this.#own + this.children.map((c) => c.textContent).join(''); }
  set textContent(v: string) { this.children = []; this.#own = v; }
  setAttribute(k: string, v: string): void { if (k === 'class') this.className = v; else this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  append(...nodes: (El | string)[]): void {
    for (const n of nodes) {
      const node = typeof n === 'string' ? new El('#text') : n;
      if (typeof n === 'string') node.textContent = n;
      node.parentNode = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes: El[]): void { for (const c of this.children) c.parentNode = null; this.children = []; this.append(...nodes); }
  remove(): void { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this); this.parentNode = null; }
  addEventListener(t: string, f: Fn): void { this.listeners.set(t, (this.listeners.get(t) ?? new Set()).add(f)); }
  removeEventListener(t: string, f: Fn): void { this.listeners.get(t)?.delete(f); }
  /** Like a browser, a disabled button does not answer. */
  click(): void { if (!this.disabled) for (const f of this.listeners.get('click') ?? []) f({}); }
  all(): El[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelector(q: string): El | null { const want = q.split('.').filter(Boolean); return this.all().find((e) => want.every((c) => e.classList.contains(c))) ?? null; }
}

const g = globalThis as unknown as Record<string, unknown>;
const real = { window: g.window, document: g.document, location: g.location };
let page = { ui: new El('div'), head: new El('head'), win: {} as Record<string, unknown> };

beforeEach(() => {
  page = { ui: new El('div'), head: new El('head'), win: { addEventListener() {}, removeEventListener() {} } };
  const view = new El('canvas');
  g.window = page.win;
  g.document = {
    head: page.head, body: new El('body'), pointerLockElement: null,
    getElementById: (id: string) => (id === 'ui' ? page.ui : id === 'view' ? view : null),
    createElement: (t: string) => new El(t), createElementNS: (_: string, t: string) => new El(t),
  };
  g.location = { search: '?test=1' };
});
afterEach(() => {
  for (const k of ['window', 'document', 'location'] as const) { if (real[k] === undefined) delete g[k]; else g[k] = real[k]; }
});

// ---- A small game

interface World { s: Services; calls: unknown[][]; reads: () => number; store: (progress: Record<string, number>) => void }

function world(): World {
  const hud = emptyHud(); hud.screen = 'playing';
  const entities = createEntityStore(), environment = createEnvironment().port, calls: unknown[][] = [];
  const { setClock, setWeather } = environment;
  environment.setClock = (...a) => { calls.push(['clock', ...a]); setClock(...a); };
  environment.setWeather = (...a) => { calls.push(['weather', ...a]); setWeather(...a); };
  let saved: SaveV1 | null = null, reads = 0, context = 'foot';
  const s = {
    entities, hud, environment,
    events: createEventBus((where, e) => { throw new Error(where, { cause: e }); }),
    camera: new PerspectiveCamera(60, 16 / 9, 0.1, 1000), scene: new Scene(), random: createRandom(7).stream,
    save: { read: () => { reads++; return saved ? { status: 'ok', save: structuredClone(saved) } : { status: 'empty' }; }, write: (v: SaveV1) => { saved = v; }, clear() { saved = null; } },
    input: { get context() { return context; }, setContext(c: string) { context = c; }, value: () => 0, pressed: () => false, released: () => false },
    world: { terrainHeight: () => 0, ground: () => null, nearestRoad: () => null, buildingAt: () => null },
    places: { all: () => [], get: () => null }, physics: { vehicle: () => null, character: () => null },
  } as unknown as Services;
  entities.spawn(EntityKind.Player, { authority: 'physics', position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100 });
  return {
    s, calls, reads: () => reads,
    store(progress) {
      saved = {
        version: 1, seed: 1, savedAt: '', clockMinutes: 600, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 0, credits: 0, warningPoints: 0 },
        missions: {}, collectibles: [], unlockedRespawns: [], progress,
      };
    },
  };
}

interface Phone extends World {
  mod: GameModule; loop: Loop; phone: PhoneAppsRuntime; view: NonNullable<PhoneAppsRuntime['view']>;
  one: (cls: string) => El; named: (label: string) => El; frame: (dt?: number) => void;
}

async function phone(w = world()): Promise<Phone> {
  const mod = createModule(w.s);
  await mod.init();
  const loop = createLoop([mod], { beforeTick() {}, afterTick() {}, onError: (m, phase, e) => { throw new Error(m + ' ' + phase, { cause: e }); } });
  const runtime = (page.win as { __phoneApps: PhoneAppsRuntime }).__phoneApps;
  return {
    ...w, mod, loop, phone: runtime, view: runtime.view!,
    one: (cls) => { const e = page.ui.querySelector(cls); assert.ok(e, cls + ' is missing'); return e; },
    named: (label) => { const e = page.ui.all().find((b) => b.tagName === 'BUTTON' && b.textContent.startsWith(label) && b.classList.contains('pa-tab') === (label === '캠퍼스')); assert.ok(e, label + ' is missing'); return e; },
    frame: (dt = 1 / 60) => { loop.runTicks(1); loop.runFrame(dt, 1); },
  };
}

const LOCKS: readonly [string, Partial<HudState>][] = [
  ['a timer', { timer: { label: '제한 시간', remainingS: 30, warnBelowS: 10 } }],
  ['a pursuit', { warning: 1 }],
  ['a task', { objective: '정문으로 가기' }],
];

// ---- Time and weather

test('time: the four presets set the clock', () => {
  const { s, calls } = world(), hub = new CampusHub(s);
  assert.deepEqual(CAMPUS_TIMES.map((t) => [t.label, t.minutes]), [['아침', 510], ['정오', 750], ['노을', 1065], ['야경', 1290]]);
  for (const { minutes } of CAMPUS_TIMES) { assert.equal(hub.setTime(minutes), true); assert.equal(s.environment.clockMinutes, minutes); }
  assert.deepEqual(calls, CAMPUS_TIMES.map((t) => ['clock', t.minutes]));
});

test('weather: the three presets change the sky within 1.5 seconds', () => {
  const { s, calls } = world(), hub = new CampusHub(s);
  for (const { id } of CAMPUS_WEATHERS) assert.equal(hub.setWeather(id), true);
  assert.deepEqual(calls, [['weather', 'clear', 1.5], ['weather', 'cloudy', 1.5], ['weather', 'rain', 1.5]]);
});

for (const [name, hud] of LOCKS) {
  test('lock: ' + name + ' keeps time, weather and the hold as they are', () => {
    const { s, calls } = world(), hub = new CampusHub(s);
    Object.assign(s.hud, hud);
    assert.equal(hub.locked, true);
    assert.equal(hub.setTime(510), false);
    assert.equal(hub.setWeather('rain'), false);
    assert.equal(hub.setFrozen(true), false);
    assert.deepEqual(calls, []);
    assert.equal(s.environment.timeScale, 1);
  });
}

test('hold: stops time and gives back the speed it had', () => {
  const { s } = world(), hub = new CampusHub(s);
  s.environment.timeScale = 2.5;
  assert.equal(hub.setFrozen(true), true);
  assert.equal(s.environment.timeScale, 0);
  hub.setFrozen(true);
  assert.equal(hub.setFrozen(false), false);
  assert.equal(s.environment.timeScale, 2.5, 'a second press on must not remember the 0');
});

for (const end of ['reset', 'dispose'] as const) {
  test('hold: ' + end + ' gives the speed back, also during a mission and from inside photo mode', async () => {
    for (const photo of [false, true]) {
      const t = await phone();
      t.s.environment.timeScale = 2;
      t.phone.campus.setFrozen(true);
      if (photo) assert.equal(t.phone.photo.enter(), true);
      t.s.hud.objective = '정문으로 가기';
      if (end === 'reset') t.mod.reset!(1); else t.mod.dispose();
      assert.equal(t.s.environment.timeScale, 2, photo ? 'from photo mode' : 'from play');
      if (end === 'reset') t.mod.dispose();
    }
  });
}

test('hold: survives a visit to photo mode', async () => {
  const t = await phone();
  t.phone.campus.setFrozen(true);
  t.phone.photo.enter(); t.frame(); t.phone.photo.exit(); t.frame();
  assert.equal(t.phone.campus.frozen, true);
  t.phone.campus.setFrozen(false);
  assert.equal(t.s.environment.timeScale, 1);
  t.mod.dispose();
});

test('hold: an activity that sets the speed of time takes over', async () => {
  const t = await phone();
  t.phone.campus.setFrozen(true);
  t.s.environment.timeScale = 0.4;
  t.frame();
  assert.equal(t.phone.campus.frozen, false);
  t.mod.dispose();
  assert.equal(t.s.environment.timeScale, 0.4, 'the value of the activity is left alone');
});

test('hold: does not claim a clock that something else has stopped', () => {
  const { s } = world(), hub = new CampusHub(s);
  s.environment.timeScale = 0;
  assert.equal(hub.setFrozen(true), false);
});

// ---- Progress

const ZERO = {
  codex: { connected: false, count: 0, total: 76, title: null }, photos: { count: 0, total: 12 },
  badges: { count: 0, total: 15, nearestZone: null }, records: { barista: 0, study: 0, press: 0, cheer: 0 },
};

test('progress: everything is 0 when nothing is connected, saved or readable', () => {
  const { s } = world(), hub = new CampusHub(s);
  assert.deepEqual(hub.progress(), ZERO);
  const broken = (): never => { throw new Error('storage is blocked'); };
  Object.assign(s.save, { read: broken });
  Object.assign(page.win, { __campusCodex: { snapshot: broken }, __tigerBadges: { count: 3, total: 15, nearest: broken } });
  assert.deepEqual(hub.progress(), ZERO);
  Object.assign(s.save, { read: () => ({ status: 'corrupt' }) });
  delete g.window;
  assert.deepEqual(hub.progress(), ZERO, 'without a page');
});

test('progress: records and landmarks come from the saved game', () => {
  const { s, store } = world();
  store({ 'jobs.barista': 4, 'jobs.study': 2, 'jobs.press': 1, 'festival.cheer': 3, [photoStampKey(ANAM_12_LANDMARKS[0]!.id)]: 1, [photoStampKey(ANAM_12_LANDMARKS[5]!.id)]: 1, 'photo12.count': 9 });
  const p = new CampusHub(s).progress();
  assert.deepEqual(p.records, { barista: 4, study: 2, press: 1, cheer: 3 });
  assert.deepEqual(p.photos, { count: 2, total: 12 }, 'counted from the stamps');
});

test('progress: a running photo challenge answers before the saved game', async () => {
  const { s, store } = world();
  store({ [photoStampKey(ANAM_12_LANDMARKS[0]!.id)]: 1 });
  const challenge = createPhotoChallenge(s, { headless: true });
  await challenge.init();
  store({});
  assert.deepEqual(new CampusHub(s).progress().photos, { count: 1, total: 12 });
  challenge.dispose();
});

// ---- Boards, food stalls and speed cameras

const NOT_NUMBERS = [-1, -255, NaN, Infinity, -Infinity, 1.5, null, undefined, '7', {}] as unknown as number[];
const speed = (...stars: number[]): Record<string, number> =>
  Object.fromEntries(stars.slice(0, SPEED_TRAPS.length).map((n, i) => {
    const t = SPEED_TRAPS[i]!;
    const tenths = typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 3 ? t.starsKmh[n - 1]! * 10 : n;
    return [recordKey(t.id), tenths];
  }));

test('activities: boards and food stalls count the bits of the saved sets', () => {
  assert.deepEqual([READ_KEY, BOARD_COUNT, ALL_READ, STALLS_KEY], ['boards.read', 8, 255, 'stalls.tasted']);
  assert.deepEqual(campusActivities({}), { boards: { count: 0, total: 8 }, stalls: { count: 0, total: 5 }, speed: { stars: 0, total: 18 } });
  for (const [mask, count] of [[0, 0], [0b1, 1], [0b1000_0000, 1], [0b1010_0101, 4], [0b0111_1111, 7], [ALL_READ, 8]] as const) assert.equal(campusActivities({ 'boards.read': mask }).boards.count, count, 'boards ' + mask);
  for (const [mask, count] of [[0, 0], [0b1, 1], [0b1_0000, 1], [0b1_0110, 3], [0b0_1111, 4], [0b1_1111, 5]] as const) assert.equal(campusActivities({ 'stalls.tasted': mask }).stalls.count, count, 'stalls ' + mask);
});

test('activities: speed cameras convert saved tenth-km/h records into stars and ignore non-trap keys', () => {
  const stars = (saved: Record<string, number>): number => campusActivities(saved).speed.stars;
  assert.equal(stars(speed(0, 0, 0)), 0);
  assert.equal(stars(speed(3, 1, 0, 2)), 6);
  assert.equal(stars(speed(3, 3, 3, 3, 3, 3)), 18);
  assert.equal(stars({ ...speed(2), [COMPLETE_KEY]: 1, 'myspeedtrap.a': 900, speedtrap: 900, 'jobs.speedtrap.a': 900 }), 2, 'other keys and speedtrap.complete are not trap records');
});

test('activities: values that no game could have written count as nothing and spoil nothing else', () => {
  for (const bad of NOT_NUMBERS) {
    const p = campusActivities({ 'boards.read': bad, 'stalls.tasted': bad, ...speed(2, bad, 1) });
    assert.deepEqual([p.boards.count, p.stalls.count, p.speed.stars], [0, 0, 3], String(bad));
  }
  const over = campusActivities({ 'boards.read': ALL_READ + 1, 'stalls.tasted': 32, [recordKey(SPEED_TRAPS[0]!.id)]: 9e8 });
  assert.deepEqual([over.boards.count, over.stalls.count, over.speed.stars], [0, 0, 3], 'clamped speed caps at 3 stars per trap');
  assert.equal(campusActivities({ 'stalls.tasted': 2 ** 40 + 1 }).stalls.count, 0);
  assert.equal(campusActivities(speed(3, 3, 3, 3, 3, 3)).speed.stars, 18, 'never more than the total');
});

test('activities: come from the saved game, also when it is empty or cannot be read', () => {
  const { s, store } = world(), hub = new CampusHub(s), counts = (): number[] => { const p = campusActivities(hub.saved()); return [p.boards.count, p.stalls.count, p.speed.stars]; };
  assert.deepEqual(counts(), [0, 0, 0]);
  store({ 'boards.read': 0b111, 'stalls.tasted': 0b11, ...speed(3, 2) });
  assert.deepEqual(counts(), [3, 2, 5]);
  Object.assign(s.save, { read: () => ({ status: 'corrupt' }) });
  assert.deepEqual(counts(), [0, 0, 0]);
  Object.assign(s.save, { read: () => { throw new Error('storage is blocked'); } });
  assert.deepEqual(counts(), [0, 0, 0]);
});

// ---- Shuttle, viewpoints and quiz

const outings = (saved: Record<string, number>): number[] => { const p = campusOutings(saved); return [p.shuttle.rides, p.views.count, p.quiz.count]; };

test('outings: rides are a number, views and solved questions are the bits of the saved sets', () => {
  assert.deepEqual([RIDES_KEY, SEEN_KEY, VIEW_COUNT, SOLVED_KEY, QUESTION_COUNT], ['shuttle.rides', 'views.seen', 5, 'quiz.solved', 30]);
  assert.deepEqual(campusOutings({}), { shuttle: { rides: 0 }, views: { count: 0, total: 5 }, quiz: { count: 0, total: 30 } });
  for (const [saved, want] of [[0, 0], [1, 1], [37, 37], [2.9, 2]] as const) assert.equal(campusOutings({ 'shuttle.rides': saved }).shuttle.rides, want, 'rides ' + saved);
  for (const [mask, count] of [[0b1, 1], [0b1_0000, 1], [0b1_0110, 3], [ALL_SEEN, 5]] as const) assert.equal(campusOutings({ 'views.seen': mask }).views.count, count, 'views ' + mask);
  for (const [mask, count] of [[0b1, 1], [1 << 19, 1], [0b1011_0001, 4], [ALL_SOLVED, 30]] as const) assert.equal(campusOutings({ 'quiz.solved': mask }).quiz.count, count, 'quiz ' + mask);
});

test('outings: values that no game could have written count as nothing and spoil nothing else', () => {
  for (const bad of NOT_NUMBERS.filter((v) => v !== 1.5)) {
    assert.deepEqual(outings({ 'shuttle.rides': bad, 'views.seen': 3, 'quiz.solved': 7 }), [0, 2, 3], String(bad));
    assert.deepEqual(outings({ 'shuttle.rides': 4, 'views.seen': bad, 'quiz.solved': bad }), [4, 0, 0], String(bad));
  }
  assert.deepEqual(outings({ 'views.seen': 1.5, 'quiz.solved': 1.5 }), [0, 0, 0]);
  assert.deepEqual(outings({ 'views.seen': ALL_SEEN + 1, 'quiz.solved': ALL_SOLVED + 1 }), [0, 0, 0]);
  assert.deepEqual(outings({ 'views.seen': 2 ** 40 + 1, 'quiz.solved': 2 ** 40 + 1 }), [0, 0, 0]);
});

// ---- Club fair

const booths = (saved: Record<string, number>): number => campusFair(saved).booths.count;

test('fair: counts the bits of the saved set, from none to all six tents', () => {
  assert.deepEqual([VISITED_KEY, BOOTH_COUNT, ALL_VISITED], ['clubfair.visited', 6, 63]);
  assert.deepEqual(campusFair({}), { booths: { count: 0, total: 6 } });
  for (let n = 0; n <= 6; n++) assert.deepEqual(campusFair({ [VISITED_KEY]: (1 << n) - 1 }), { booths: { count: n, total: 6 } }, n + ' tents');
  for (const s of BOOTH_SITES) assert.equal(booths({ [VISITED_KEY]: 1 << s.index }), 1, s.id);
  assert.equal(booths({ [VISITED_KEY]: 0b10_1001 }), 3);
});

test('fair: values that no game could have written, and a save that cannot be read, count as nothing', () => {
  for (const bad of [...NOT_NUMBERS, ALL_VISITED + 1, 2 ** 40 + 1, true as unknown as number]) assert.deepEqual(campusFair({ [VISITED_KEY]: bad }), { booths: { count: 0, total: 6 } }, String(bad));
  const { s, store } = world(), hub = new CampusHub(s);
  assert.equal(booths(hub.saved()), 0);
  store({ [VISITED_KEY]: 0b111 });
  assert.equal(booths(hub.saved()), 3);
  Object.assign(s.save, { read: () => ({ status: 'corrupt' }) });
  assert.equal(booths(hub.saved()), 0);
  Object.assign(s.save, { read: () => { throw new Error('storage is blocked'); } });
  assert.equal(booths(hub.saved()), 0);
});

test('fair: the other summaries keep their form and do not look at the tents', () => {
  const saved = { [VISITED_KEY]: ALL_VISITED };
  assert.deepEqual(campusActivities(saved), campusActivities({}));
  assert.deepEqual(campusOutings(saved), campusOutings({}));
  assert.deepEqual([Object.keys(campusActivities({})), Object.keys(campusOutings({}))], [['boards', 'stalls', 'speed'], ['shuttle', 'views', 'quiz']]);
});

// ---- Running club

const COURSE_IDS = ['plaza_loop', 'squirrel_trail', 'anam_street_run'] as const;
const runStars = (saved: Record<string, number>): number => campusRunClub(saved).runs.stars;
/** Records that give each course that many stars. */
const runs = (...stars: number[]): Record<string, number> => Object.fromEntries(stars.map((n, i) => {
  const c = COURSES[i]!;
  return [runKey(c.id), [c.bronzeS * 10 + 1, c.bronzeS * 10, c.silverS * 10, c.goldS * 10][n]!];
}));

test('running club: adds up the stars of the best times, from none to nine', () => {
  assert.deepEqual([COURSES.map((c) => c.id), RUNCLUB_STAR_TOTAL], [[...COURSE_IDS], 9]);
  assert.deepEqual(COURSES.map((c) => runKey(c.id)), COURSE_IDS.map((id) => 'runclub.' + id));
  assert.deepEqual(campusRunClub({}), { runs: { stars: 0, total: 9 } });
  for (const a of [0, 1, 2, 3]) for (const b of [0, 1, 2, 3]) for (const c of [0, 1, 2, 3]) assert.deepEqual(campusRunClub(runs(a, b, c)), { runs: { stars: a + b + c, total: 9 } }, [a, b, c].join());
});

test('running club: a tenth of a second too slow costs the star, on every course', () => {
  for (const c of COURSES) {
    for (const [seconds, stars] of [[c.goldS, 3], [c.silverS, 2], [c.bronzeS, 1]] as const) {
      assert.equal(runStars({ [runKey(c.id)]: seconds * 10 }), stars, c.id);
      assert.equal(runStars({ [runKey(c.id)]: seconds * 10 + 1 }), stars - 1, c.id);
    }
  }
});

test('running club: values that no game could have written, and a save that cannot be read, count as nothing', () => {
  for (const bad of [...NOT_NUMBERS.filter((v) => v !== 1.5), 0, 0.4, 1e12, true as unknown as number]) {
    assert.equal(runStars({ [runKey('plaza_loop')]: bad }), 0, String(bad));
    assert.equal(runStars({ ...runs(3, 2, 1), [runKey('squirrel_trail')]: bad }), 4, 'the other courses keep their stars: ' + String(bad));
  }
  assert.equal(runStars({ 'runclub.complete': 1, runclub: 500, 'runclub.other': 500, 'myrunclub.plaza_loop': 500 }), 0, 'other keys are no records');
  const { s, store } = world(), hub = new CampusHub(s);
  assert.equal(runStars(hub.saved()), 0);
  store(runs(3, 0, 2));
  assert.equal(runStars(hub.saved()), 5);
  Object.assign(s.save, { read: () => ({ status: 'corrupt' }) });
  assert.equal(runStars(hub.saved()), 0);
  Object.assign(s.save, { read: () => { throw new Error('storage is blocked'); } });
  assert.equal(runStars(hub.saved()), 0);
});

test('running club: the other summaries keep their form and do not look at the runs', () => {
  const saved = runs(3, 3, 3);
  assert.deepEqual([campusActivities(saved), campusOutings(saved), campusFair(saved)], [campusActivities({}), campusOutings({}), campusFair({})]);
  assert.deepEqual([campusActivities({}), campusOutings({}), campusFair({})].map((v) => Object.keys(v)), [['boards', 'stalls', 'speed'], ['shuttle', 'views', 'quiz'], ['booths']]);
});

// ---- The tab

test('tab: comes fifth and leaves the four others as they were', async () => {
  const t = await phone();
  assert.deepEqual(page.ui.all().filter((e) => e.classList.contains('pa-tab')).map((e) => e.children[1]!.textContent), ['에타', '안암카', '포토', '라디오', '캠퍼스']);
  t.view.openStandalone();
  assert.equal(t.view.activeTab, 'everytime');
  assert.equal(page.ui.querySelector('.pa-campus'), null, 'the page is built when it is needed');
  t.named('캠퍼스').click();
  assert.equal(t.view.activeTab, 'campus');
  assert.equal(t.named('캠퍼스').getAttribute('aria-selected'), 'true');
  assert.equal(t.one('.pa-drawer').dataset.tab, 'campus');
  for (const tab of ['everytime', 'anamcar', 'photo', 'radio'] as const) {
    t.view.selectTab(tab);
    assert.equal(page.ui.querySelector('.pa-campus'), null);
    assert.equal(t.one('.pa-drawer').dataset.tab, tab);
  }
  t.mod.dispose();
});

test('tab: buttons work, answer at once, and are never rebuilt', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  const sunset = t.named('노을'), rain = t.named('비'), hold = t.named('시간 고정');
  sunset.click();
  assert.equal(t.one('.pa-campus-clock').textContent, '17:45');
  assert.equal(sunset.getAttribute('aria-pressed'), 'true');
  rain.click();
  assert.equal(t.one('.pa-campus-sky').textContent, '비');
  assert.equal(t.named('맑음').getAttribute('aria-pressed'), 'false');
  hold.click();
  assert.deepEqual([hold.getAttribute('role'), hold.getAttribute('aria-checked'), t.s.environment.timeScale], ['switch', 'true', 0]);
  t.frame(1);
  assert.equal(t.named('노을'), sunset, 'the focused button stays in the page');
  hold.click();
  assert.deepEqual([hold.getAttribute('aria-checked'), t.s.environment.timeScale], ['false', 1]);
  t.mod.dispose();
});

test('tab: the clock and the sky follow the game', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  t.s.environment.setClock(9 * 60 + 5); t.s.environment.setWeather('cloudy');
  t.frame();
  assert.equal(t.one('.pa-campus-clock').textContent, '09:05');
  assert.equal(t.one('.pa-campus-sky').textContent, '흐림');
  t.mod.dispose();
});

test('tab: a lock disables time and weather, says why, and goes away again', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  const controls = (): El[] => page.ui.all().filter((e) => e.classList.contains('pa-campus-pick') || e.classList.contains('pa-campus-switch'));
  assert.equal(controls().length, 8);
  for (const [name, hud] of LOCKS) {
    Object.assign(t.s.hud, hud); t.frame();
    assert.ok(controls().every((b) => b.disabled), name);
    assert.equal(t.one('.pa-campus-notice').textContent, CAMPUS_LOCK_NOTICE);
    Object.assign(t.s.hud, { timer: null, warning: 0, objective: null }); t.frame();
    assert.ok(controls().every((b) => !b.disabled), name);
    assert.equal(t.one('.pa-campus-notice').textContent, '');
  }
  assert.equal(CAMPUS_LOCK_NOTICE, '진행 중인 미션·추격이 끝나면 바꿀 수 있습니다.');
  t.mod.dispose();
});

test('tab: shows the progress and names only the area of the nearest badge', async () => {
  const t = await phone();
  t.store({ 'jobs.barista': 4, 'jobs.study': 2, 'jobs.press': 1, 'festival.cheer': 3 });
  const badges = { count: 6, total: 15, nearest: (): unknown => ({ id: 'central_plaza', zone: '중앙광장', name: '호랑이길 호랑이', x: -7531, z: 8642, distanceM: 9753 }) };
  Object.assign(page.win, { __tigerBadges: badges, __campusCodex: { snapshot: () => ({ count: 9, total: 36, title: '안암 통학러' }), open: () => true } });
  t.view.openStandalone('campus');
  const text = t.one('.pa-campus').textContent;
  for (const part of ['9 / 36', '칭호 안암 통학러', '0 / 12', '6 / 15', '가까운 배지: 중앙광장 방면', '바리스타 4회 · 공부 2회 · 학보사 1회 · 응원 3회']) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /7531|8642|9753|호랑이길 호랑이/);
  Object.assign(badges, { count: 15, nearest: () => null });
  t.frame(1);
  assert.match(t.one('.pa-campus').textContent, /15 \/ 15.*배지를 모두 찾았습니다/);
  t.mod.dispose();
});

test('tab: shows boards, food stalls and speed cameras on one line each and keeps up with the saved game', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  const lines = (): string[] => page.ui.all().filter((e) => e.classList.contains('pa-campus-line')).map((e) => e.children.map((c) => c.textContent).join(' ')).filter((l) => /^(고대 게시판|안암 야식|스피드)/.test(l));
  assert.deepEqual(lines(), ['고대 게시판 열람 0 / 8', '안암 야식 포차 0 / 5', '스피드 단속 0 / 18★']);
  t.store({ 'boards.read': 0b1010_0101, 'stalls.tasted': 0b1_0010, ...speed(3, 0, 2, 2), 'jobs.barista': 4 });
  t.frame(1);
  assert.deepEqual(lines(), ['고대 게시판 열람 4 / 8', '안암 야식 포차 2 / 5', '스피드 단속 7 / 18★']);
  assert.ok(t.one('.pa-campus').textContent.includes('바리스타 4회 · 공부 0회'), 'the records stay');
  t.store({ 'boards.read': ALL_READ, 'stalls.tasted': 31, ...speed(3, 3, 3, 3, 3, 3) });
  t.frame(1);
  assert.deepEqual(lines(), ['고대 게시판 열람 8 / 8', '안암 야식 포차 5 / 5', '스피드 단속 18 / 18★']);
  t.store({ 'boards.read': NaN, 'stalls.tasted': -3, ...speed(NaN, -1) });
  t.frame(1);
  assert.deepEqual(lines(), ['고대 게시판 열람 0 / 8', '안암 야식 포차 0 / 5', '스피드 단속 0 / 18★']);
  assert.doesNotMatch(t.one('.pa-campus').textContent, /NaN|undefined|-\d/);
  t.mod.dispose();
});

test('tab: shows shuttle, viewpoints and quiz on one line each, below the others, and keeps up with the saved game', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  const all = (): string[] => page.ui.all().filter((e) => e.classList.contains('pa-campus-line')).map((e) => e.children.map((c) => c.textContent).join(' ')), lines = (): string[] => all().slice(-3);
  assert.deepEqual(all().slice(-6).map((l) => l.replace(/ \d.*$/, '')), ['고대 게시판 열람', '안암 야식 포차', '스피드 단속', '고대 순환 셔틀', '캠퍼스 전망대', '고대 상식 퀴즈']);
  assert.deepEqual(lines(), ['고대 순환 셔틀 0회', '캠퍼스 전망대 0 / 5', '고대 상식 퀴즈 0 / 30']);
  t.store({ 'shuttle.rides': 12, 'views.seen': 0b1_0010, 'quiz.solved': 0b1010_0101_0001, 'boards.read': 1 });
  t.frame(1);
  assert.deepEqual(lines(), ['고대 순환 셔틀 12회', '캠퍼스 전망대 2 / 5', '고대 상식 퀴즈 5 / 30']);
  assert.ok(all().includes('고대 게시판 열람 1 / 8'));
  t.store({ 'shuttle.rides': 13, 'views.seen': ALL_SEEN, 'quiz.solved': ALL_SOLVED });
  t.frame(1);
  assert.deepEqual(lines(), ['고대 순환 셔틀 13회', '캠퍼스 전망대 5 / 5', '고대 상식 퀴즈 30 / 30']);
  t.store({ 'shuttle.rides': NaN, 'views.seen': -3, 'quiz.solved': 1e12 });
  t.frame(1);
  assert.deepEqual(lines(), ['고대 순환 셔틀 0회', '캠퍼스 전망대 0 / 5', '고대 상식 퀴즈 0 / 30']);
  assert.doesNotMatch(t.one('.pa-campus').textContent, /NaN|undefined|-\d/);
  t.mod.dispose();
});

test('tab: shows the club fair on one line above the boards and keeps up with the saved game', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  const lines = (): string[] => page.ui.all().filter((e) => e.classList.contains('pa-campus-line')).map((e) => e.children.map((c) => c.textContent).join(' ')), fair = (): string[] => lines().filter((l) => l.startsWith('동아리'));
  assert.deepEqual(lines().slice(-7, -5), ['동아리 박람회 0 / 6', '고대 게시판 열람 0 / 8']);
  for (const [saved, want] of [[0b1, 1], [0b10_0100, 2], [ALL_VISITED, 6], [NaN, 0], [-1, 0], [64, 0], [0b1_1111, 5]] as const) {
    t.store({ [VISITED_KEY]: saved });
    t.frame(1);
    assert.deepEqual(fair(), ['동아리 박람회 ' + want + ' / 6'], String(saved));
  }
  t.store({});
  t.frame(1);
  assert.deepEqual(fair(), ['동아리 박람회 0 / 6']);
  assert.doesNotMatch(t.one('.pa-campus').textContent, /NaN|undefined|-\d/);
  t.mod.dispose();
});

test('tab: shows the running club on one line above the club fair and keeps up with the saved game', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  const lines = (): string[] => page.ui.all().filter((e) => e.classList.contains('pa-campus-line')).map((e) => e.children.map((c) => c.textContent).join(' ')), club = (): string[] => lines().filter((l) => l.startsWith('러닝'));
  assert.deepEqual(lines().slice(-8).map((l) => l.replace(/ \d.*$/, '')), ['러닝 크루 타임어택', '동아리 박람회', '고대 게시판 열람', '안암 야식 포차', '스피드 단속', '고대 순환 셔틀', '캠퍼스 전망대', '고대 상식 퀴즈']);
  assert.deepEqual(club(), ['러닝 크루 타임어택 0 / 9★']);
  for (const [saved, want] of [[runs(1), 1], [runs(3, 0, 2), 5], [runs(3, 3, 3), 9], [{ ...runs(3, 3, 3), [runKey('plaza_loop')]: NaN }, 6], [{ [runKey('plaza_loop')]: -1 }, 0], [runs(0, 0, 0), 0]] as const) {
    t.store({ ...saved, [VISITED_KEY]: 0b11 });
    t.frame(1);
    assert.deepEqual(club(), ['러닝 크루 타임어택 ' + want + ' / 9★']);
    assert.ok(lines().includes('동아리 박람회 2 / 6'));
  }
  assert.doesNotMatch(t.one('.pa-campus').textContent, /NaN|undefined|-\d/);
  t.mod.dispose();
});

test('tab: reads the saved game twice a second at most, and only while it is shown', async () => {
  const t = await phone();
  t.view.openStandalone('radio');
  const before = t.reads();
  for (let i = 0; i < 120; i++) t.frame();
  assert.equal(t.reads(), before);
  t.view.selectTab('campus');
  for (let i = 0; i < 120; i++) t.frame();
  assert.ok(t.reads() - before >= 3 && t.reads() - before <= 5, String(t.reads() - before));
  t.mod.dispose();
});

test('codex button: closes the drawer first, from play and from the phone screen', async () => {
  for (const screen of ['playing', 'phone'] as const) {
    const t = await phone();
    const seen: unknown[] = [];
    Object.assign(page.win, { __campusCodex: { snapshot: () => ({ count: 0, total: 36, title: '새내기' }), open: () => { seen.push([t.s.hud.screen, t.view.drawerOpen]); return true; } } });
    t.view.openStandalone('campus');
    t.s.hud.screen = screen; t.frame();
    t.named('도감 열기').click();
    assert.deepEqual(seen, [['playing', false]]);
    t.mod.dispose();
  }
});

test('codex button: is disabled while there is no codex', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  assert.equal(t.named('도감 열기').disabled, true);
  t.mod.dispose();
});

test('dispose: removes the page and the style sheet', async () => {
  const t = await phone(); t.view.openStandalone('campus'); t.mod.dispose();
  assert.equal(page.ui.children.length, 0);
  assert.equal(page.head.children.length, 0);
});

test('style: five equal tabs, the three colours of the campus, and no forced rules', () => {
  assert.match(PHONE_APPS_CSS, /\.pa-tabs \{[^}]*repeat\(5, minmax\(0, 1fr\)\)/);
  const block = PHONE_APPS_CSS.slice(PHONE_APPS_CSS.indexOf('/* ---- Campus Tab'), PHONE_APPS_CSS.indexOf('/* ---- Photo Mode Studio Overlay'));
  for (const color of ['#8b0029', '#f6f1e7', '#1a1715']) assert.ok(block.includes(color), color);
  assert.doesNotMatch(block, /!important|backdrop-filter/);
  for (const [, selector] of block.matchAll(/^([^\s/}][^{]*) \{$/gm)) assert.match(selector!, /^\.pa-/);
});

// ---- V6: history walk, buskers, cat shelters and deliveries

const CULTURE_ROWS = ['고대 120년 역사 산책', '어쿠스틱 버스킹 응원', '고양이 급식소 돌봄', '안암 배달 알바'];
const NO_CULTURE = { history: { count: 0, total: 6 }, busking: { count: 0, total: 3 }, cats: { count: 0, total: 5 }, delivery: { done: 0, bestStreak: 0 } };

test('culture: counts the bits of the three saved sets and takes the two counters of the deliveries as they are', () => {
  assert.deepEqual([HISTORY_KEY, TIPPED_KEY, FED_KEY, DONE_KEY, BEST_STREAK_KEY], ['history.read', 'busking.tipped', 'catshelters.fed', 'delivery.done', 'delivery.bestStreak']);
  assert.deepEqual(campusCulture({}), NO_CULTURE);
  for (let n = 0; n <= 6; n++) assert.deepEqual(campusCulture({ [HISTORY_KEY]: (1 << n) - 1 }), { ...NO_CULTURE, history: { count: n, total: 6 } });
  for (let n = 0; n <= 3; n++) assert.deepEqual(campusCulture({ [TIPPED_KEY]: (1 << n) - 1 }), { ...NO_CULTURE, busking: { count: n, total: 3 } });
  for (let n = 0; n <= 5; n++) assert.deepEqual(campusCulture({ [FED_KEY]: (1 << n) - 1 }), { ...NO_CULTURE, cats: { count: n, total: 5 } });
  assert.deepEqual(campusCulture({ [HISTORY_KEY]: 0b10_1001, [TIPPED_KEY]: 0b101, [FED_KEY]: 0b1_0010, [DONE_KEY]: 12, [BEST_STREAK_KEY]: 4 }),
    { history: { count: 3, total: 6 }, busking: { count: 2, total: 3 }, cats: { count: 2, total: 5 }, delivery: { done: 12, bestStreak: 4 } });
});

test('culture: values that no game could have written, and a save that cannot be read, count as nothing and spoil nothing else', () => {
  const good = { [HISTORY_KEY]: 0b111, [TIPPED_KEY]: 0b11, [FED_KEY]: 0b1111, [DONE_KEY]: 9, [BEST_STREAK_KEY]: 3 }, want = campusCulture(good);
  const parts = [[HISTORY_KEY, 64, { history: NO_CULTURE.history }], [TIPPED_KEY, 8, { busking: NO_CULTURE.busking }], [FED_KEY, 32, { cats: NO_CULTURE.cats }],
    [DONE_KEY, 1e300, { delivery: { done: 0, bestStreak: 3 } }], [BEST_STREAK_KEY, 2 ** 53, { delivery: { done: 9, bestStreak: 0 } }]] as const;
  for (const [key, beyond, lost] of parts) {
    for (const bad of [...NOT_NUMBERS.filter((v) => v !== 1.5), beyond, true as unknown as number]) assert.deepEqual(campusCulture({ ...good, [key]: bad }), { ...want, ...lost }, key + ' ' + String(bad));
  }
  const { s, store } = world(), hub = new CampusHub(s);
  assert.deepEqual(campusCulture(hub.saved()), NO_CULTURE);
  store(good);
  assert.deepEqual(campusCulture(hub.saved()), want);
  for (const read of [() => ({ status: 'corrupt' }), () => { throw new Error('storage is blocked'); }]) {
    Object.assign(s.save, { read });
    assert.deepEqual(campusCulture(hub.saved()), NO_CULTURE);
  }
});

test('culture: the other summaries keep their form and do not look at it', () => {
  const saved = { [HISTORY_KEY]: 63, [TIPPED_KEY]: 7, [FED_KEY]: 31, [DONE_KEY]: 50, [BEST_STREAK_KEY]: 20 };
  const others = (v: Record<string, number>): object[] => [campusActivities(v), campusOutings(v), campusFair(v), campusRunClub(v)];
  assert.deepEqual(others(saved), others({}));
  assert.deepEqual(others({}).map((v) => Object.keys(v)), [['boards', 'stalls', 'speed'], ['shuttle', 'views', 'quiz'], ['booths'], ['runs']]);
});

test('tab: shows the four new lines above the running club and keeps up with the saved game', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  const lines = (): string[] => page.ui.all().filter((e) => e.classList.contains('pa-campus-line')).map((e) => e.children.map((c) => c.textContent).join(' ')), mine = (): string[] => lines().slice(-12, -8);
  const show = (history: number, busking: number, cats: number, done: number, best: number): string[] => [history + ' / 6', busking + ' / 3', cats + ' / 5', done + '건 · 최고 ' + best + '연속'].map((v, i) => CULTURE_ROWS[i] + ' ' + v);
  assert.deepEqual(mine(), show(0, 0, 0, 0, 0));
  assert.match(lines().at(-8)!, /^러닝 크루 타임어택/);
  const nodes = page.ui.all().filter((e) => e.classList.contains('pa-campus-line'));
  t.store({ [HISTORY_KEY]: 0b1011, [TIPPED_KEY]: 0b100, [FED_KEY]: 0b1_1000, [DONE_KEY]: 7, [BEST_STREAK_KEY]: 3, 'boards.read': 1 });
  t.frame(1);
  assert.deepEqual(mine(), show(3, 1, 2, 7, 3));
  assert.ok(lines().includes('고대 게시판 열람 1 / 8'));
  t.store({ [HISTORY_KEY]: 63, [TIPPED_KEY]: 7, [FED_KEY]: 31, [DONE_KEY]: 128, [BEST_STREAK_KEY]: 41 });
  t.frame(1);
  assert.deepEqual(mine(), show(6, 3, 5, 128, 41));
  t.store({ [HISTORY_KEY]: NaN, [TIPPED_KEY]: -1, [FED_KEY]: 32, [DONE_KEY]: '7' as unknown as number, [BEST_STREAK_KEY]: Infinity });
  t.frame(1);
  assert.deepEqual(mine(), show(0, 0, 0, 0, 0));
  assert.doesNotMatch(t.one('.pa-campus').textContent, /NaN|undefined|Infinity|-\d/);
  assert.deepEqual(page.ui.all().filter((e) => e.classList.contains('pa-campus-line')), nodes, 'the lines are written again and never rebuilt');
  t.mod.dispose();
});

test('tab: one look at the progress still reads the saved game once', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  const before = t.reads();
  t.frame(1);
  assert.equal(t.reads() - before, 1);
  t.mod.dispose();
});

// ---- V7: golden tigers and drift zones

const NO_TROPHIES = { tigers: { count: 0, total: 10, title: null }, drift: { stars: 0, total: 12, title: null } };
/** Records that give each zone that many stars. */
const drifts = (...stars: number[]): Record<string, number> => Object.fromEntries(stars.map((n, i) => { const z = DRIFT_ZONES[i]!; return [driftKey(z.id), n === 0 ? z.goals[0] - 1 : z.goals[n - 1]!]; }));

test('trophies: counts the golden tigers that were found, and only all ten give the title', () => {
  assert.deepEqual([FOUND_KEY, TIGER_TOTAL, TIGER_TITLE], ['tigers.found', 10, '고대 황금호랑이 수호자']);
  assert.deepEqual(campusTrophies({}), NO_TROPHIES);
  for (let n = 0; n <= 10; n++) assert.deepEqual(campusTrophies({ [FOUND_KEY]: (1 << n) - 1 }), { ...NO_TROPHIES, tigers: { count: n, total: 10, title: n === 10 ? TIGER_TITLE : null } });
  for (let i = 0; i < 10; i++) assert.deepEqual(campusTrophies({ [FOUND_KEY]: ALL_FOUND & ~(1 << i) }).tigers, { count: 9, total: 10, title: null });
});

test('trophies: adds up the stars of the best drifts, and only all twelve give the title', () => {
  assert.deepEqual([DRIFT_ZONES.length, DRIFT_STARS, DRIFT_TITLE], [4, 12, '안암 드리프트 킹']);
  for (const [i, z] of DRIFT_ZONES.entries()) for (const [n, goal] of z.goals.entries()) {
    assert.equal(campusTrophies({ [driftKey(z.id)]: goal }).drift.stars, n + 1, z.id);
    assert.equal(campusTrophies({ [driftKey(z.id)]: goal - 1 }).drift.stars, n, z.id);
    assert.deepEqual(campusTrophies({ ...drifts(3, 3, 3, 3), [driftKey(DRIFT_ZONES[i]!.id)]: goal }).drift, { stars: 10 + n, total: 12, title: n === 2 ? DRIFT_TITLE : null });
  }
  assert.deepEqual(campusTrophies({ [DRIFT_COMPLETE]: 1 }), NO_TROPHIES, 'the bonus is no record of a zone');
});

test('trophies: values that no game could have written, and a save that cannot be read, count as nothing and spoil nothing else', () => {
  const good = { [FOUND_KEY]: 0b111, ...drifts(3, 2, 1, 0) }, want = campusTrophies(good);
  assert.deepEqual([want.tigers.count, want.drift.stars], [3, 6]);
  for (const bad of [...NOT_NUMBERS.filter((v) => v !== 1.5), true as unknown as number]) {
    assert.deepEqual(campusTrophies({ ...good, [FOUND_KEY]: bad }), { ...want, tigers: NO_TROPHIES.tigers }, String(bad));
    assert.deepEqual(campusTrophies({ ...good, [driftKey('gaeunsa_hairpin')]: bad }), { ...want, drift: { ...want.drift, stars: 3 } }, String(bad));
  }
  for (const mask of [ALL_FOUND + 1, 1.5]) assert.equal(campusTrophies({ [FOUND_KEY]: mask }).tigers.count, 0, String(mask));
  const { s, store } = world(), hub = new CampusHub(s);
  assert.deepEqual(campusTrophies(hub.saved()), NO_TROPHIES);
  store(good);
  assert.deepEqual(campusTrophies(hub.saved()), want);
  Object.assign(s.save, { read: () => { throw new Error('storage is blocked'); } });
  assert.deepEqual(campusTrophies(hub.saved()), NO_TROPHIES);
});

test('trophies: the other summaries keep their form and do not look at them', () => {
  const saved = { [FOUND_KEY]: ALL_FOUND, ...drifts(3, 3, 3, 3) }, others = (v: Record<string, number>): object[] => [campusActivities(v), campusOutings(v), campusFair(v), campusRunClub(v), campusCulture(v)];
  assert.deepEqual(others(saved), others({}));
  assert.deepEqual(others({}).map((v) => Object.keys(v)), [['boards', 'stalls', 'speed'], ['shuttle', 'views', 'quiz'], ['booths'], ['runs'], ['history', 'busking', 'cats', 'delivery']]);
});

test('tab: shows golden tigers and drift zones on one line each, their titles only when all is won, and never where a tiger hides', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  const nodes = (): El[] => page.ui.all().filter((e) => e.classList.contains('pa-campus-line')), lines = (): string[] => nodes().map((e) => e.children.map((c) => c.textContent).join(' ')), mine = (): string[] => lines().slice(-14, -12);
  const titles = (): string[] => page.ui.all().filter((e) => e.classList.contains('pa-campus-note') && e.textContent.startsWith('칭호 ')).map((e) => e.textContent);
  const before = nodes(), at = t.reads();
  assert.deepEqual(mine(), ['황금 호랑이 상 0 / 10', '안암 드리프트 존 0 / 12★']);
  assert.match(lines().at(-12)!, /^고대 120년 역사 산책/);
  assert.deepEqual(titles(), []);
  t.store({ [FOUND_KEY]: 0b10_1001_0111, ...drifts(3, 0, 2, 1), 'boards.read': 1 });
  t.frame(1);
  assert.equal(t.reads() - at, 1);
  assert.deepEqual(mine(), ['황금 호랑이 상 6 / 10', '안암 드리프트 존 6 / 12★']);
  assert.ok(lines().includes('고대 게시판 열람 1 / 8'));
  assert.deepEqual(titles(), []);
  for (const site of TIGER_SITES) assert.ok(!t.one('.pa-campus').textContent.includes(site.name), site.name);
  t.store({ [FOUND_KEY]: ALL_FOUND, ...drifts(3, 3, 3, 2) });
  t.frame(1);
  assert.deepEqual([mine(), titles()], [['황금 호랑이 상 10 / 10', '안암 드리프트 존 11 / 12★'], ['칭호 고대 황금호랑이 수호자']]);
  t.store({ [FOUND_KEY]: ALL_FOUND, ...drifts(3, 3, 3, 3) });
  t.frame(1);
  assert.deepEqual([mine(), titles()], [['황금 호랑이 상 10 / 10', '안암 드리프트 존 12 / 12★'], ['칭호 고대 황금호랑이 수호자', '칭호 안암 드리프트 킹']]);
  t.store({ [FOUND_KEY]: NaN, [driftKey('beophu_s_curve')]: -1 });
  t.frame(1);
  assert.deepEqual([mine(), titles()], [['황금 호랑이 상 0 / 10', '안암 드리프트 존 0 / 12★'], []]);
  assert.doesNotMatch(t.one('.pa-campus').textContent, /NaN|undefined|null|-\d/);
  assert.deepEqual(nodes(), before, 'the lines are written again and never rebuilt');
  t.mod.dispose();
});

// ---- V8: lost things and the call taxi

const NO_SERVICES = { lostFound: { count: 0, total: 10, title: null }, taxi: { done: 0, bestStreak: 0, title: null } };

test('services: counts the lost things that were brought back, and only all ten give the title', () => {
  assert.deepEqual([ITEMS_KEY, ITEM_TOTAL, LOST_FOUND_TITLE], ['lost_found.mask', 10, '안암의 수호천사']);
  assert.deepEqual(campusServices({}), NO_SERVICES);
  for (let n = 0; n <= 10; n++) assert.deepEqual(campusServices({ [ITEMS_KEY]: (1 << n) - 1 }), { ...NO_SERVICES, lostFound: { count: n, total: 10, title: n === 10 ? LOST_FOUND_TITLE : null } });
  for (let i = 0; i < 10; i++) {
    assert.equal(campusServices({ [ITEMS_KEY]: 1 << i }).lostFound.count, 1);
    assert.deepEqual(campusServices({ [ITEMS_KEY]: ALL_ITEMS & ~(1 << i) }).lostFound, { count: 9, total: 10, title: null });
  }
});

test('services: takes the two counters of the call taxi as they are, and ten rides give the title', () => {
  assert.deepEqual([TAXI_KEY, TAXI_STREAK_KEY, TITLE_RIDES, TAXI_TITLE], ['taxi.done', 'taxi.bestStreak', 10, '안암 베스트 드라이버']);
  for (const [done, best, title] of [[1, 1, null], [9, 9, null], [10, 2, TAXI_TITLE], [11, 0, TAXI_TITLE], [128, 41, TAXI_TITLE], [0, 12, null], [999_999_999, 999_999_999, TAXI_TITLE]] as const) {
    assert.deepEqual(campusServices({ [TAXI_KEY]: done, [TAXI_STREAK_KEY]: best }), { ...NO_SERVICES, taxi: { done, bestStreak: best, title } });
  }
  assert.deepEqual(campusServices({ [DONE_KEY]: 50, [BEST_STREAK_KEY]: 20, 'taxi.earned': 90_000 }), NO_SERVICES, 'deliveries and fares are no rides');
});

test('services: values that no game could have written, and a save that cannot be read, count as nothing and spoil nothing else', () => {
  const good = { [ITEMS_KEY]: 0b111, [TAXI_KEY]: 12, [TAXI_STREAK_KEY]: 5 }, want = campusServices(good);
  assert.deepEqual(want, { lostFound: { count: 3, total: 10, title: null }, taxi: { done: 12, bestStreak: 5, title: TAXI_TITLE } });
  for (const bad of [...NOT_NUMBERS, 0.5, 10.5, 1e300, 2 ** 53, 2 ** 40 + 1, true as unknown as number]) {
    assert.deepEqual(campusServices({ ...good, [ITEMS_KEY]: bad }), { ...want, lostFound: NO_SERVICES.lostFound }, String(bad));
    assert.deepEqual(campusServices({ ...good, [TAXI_KEY]: bad }), { ...want, taxi: { done: 0, bestStreak: 5, title: null } }, String(bad));
    assert.deepEqual(campusServices({ ...good, [TAXI_STREAK_KEY]: bad }), { ...want, taxi: { ...want.taxi, bestStreak: 0 } }, String(bad));
  }
  assert.deepEqual(campusServices({ ...good, [ITEMS_KEY]: ALL_ITEMS + 1 }).lostFound, NO_SERVICES.lostFound);
  assert.equal(campusServices({ [TAXI_KEY]: 1_000_000_000 }).taxi.done, 0, 'beyond the limit of the counter');
  const { s, store } = world(), hub = new CampusHub(s);
  assert.deepEqual(campusServices(hub.saved()), NO_SERVICES);
  store(good);
  assert.deepEqual(campusServices(hub.saved()), want);
  for (const read of [() => ({ status: 'corrupt' }), () => { throw new Error('storage is blocked'); }]) {
    Object.assign(s.save, { read });
    assert.deepEqual(campusServices(hub.saved()), NO_SERVICES);
  }
});

test('services: the other summaries keep their form and do not look at them', () => {
  const saved = { [ITEMS_KEY]: ALL_ITEMS, [TAXI_KEY]: 50, [TAXI_STREAK_KEY]: 20 }, hub = new CampusHub(world().s);
  const others = (v: Record<string, number>): object[] => [hub.progress(v), campusActivities(v), campusOutings(v), campusFair(v), campusRunClub(v), campusCulture(v), campusTrophies(v)];
  assert.deepEqual(others(saved), others({}));
  assert.deepEqual(others({}).map((v) => Object.keys(v)), [['codex', 'photos', 'badges', 'records'], ['boards', 'stalls', 'speed'], ['shuttle', 'views', 'quiz'], ['booths'], ['runs'], ['history', 'busking', 'cats', 'delivery'], ['tigers', 'drift']]);
  assert.deepEqual(hub.progress({}), ZERO);
  assert.deepEqual(campusTrophies({}), NO_TROPHIES);
});

test('tab: shows lost things and the call taxi on one line each above the golden tigers, with their titles right below once they are earned', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  const nodes = (): El[] => page.ui.all().filter((e) => e.classList.contains('pa-campus-line')), lines = (): string[] => nodes().map((e) => e.children.map((c) => c.textContent).join(' ')), before = nodes();
  /** What the card shows from top to bottom. An empty title takes no room. */
  const card = (): string[] => nodes().find((e) => e.textContent.startsWith('분실물'))!.parentNode!.children.map((e) => (e.classList.contains('pa-campus-line') ? e.children.map((c) => c.textContent).join(' ') : e.textContent)).filter((v) => v !== '');
  const show = (progress: Record<string, number>): string[] => { t.store(progress); const at = t.reads(); t.frame(1); assert.equal(t.reads() - at, 1, 'one look reads the saved game once'); return card(); };
  assert.deepEqual(card(), ['분실물 찾기 0 / 10', '안암 콜택시 0건 · 최고 0연속']);
  assert.deepEqual(lines().slice(-16, -13), ['분실물 찾기 0 / 10', '안암 콜택시 0건 · 최고 0연속', '황금 호랑이 상 0 / 10']);
  const row = nodes().find((e) => e.textContent.startsWith('분실물'))!.parentNode!;
  assert.deepEqual([row.className, ...row.children.map((e) => e.className)], ['pa-campus-row', 'pa-campus-line', 'pa-campus-note', 'pa-campus-line', 'pa-campus-note'], 'the same parts as the card of the tigers');
  assert.deepEqual(row.children.filter((e) => e.children.length > 0).map((e) => e.children.map((c) => [c.tagName, c.className])), [[['H4', ''], ['SPAN', 'pa-campus-count']], [['H4', ''], ['SPAN', 'pa-campus-count']]]);
  assert.deepEqual(show({ [ITEMS_KEY]: 0b10_1001_0111, [TAXI_KEY]: 9, [TAXI_STREAK_KEY]: 4 }), ['분실물 찾기 6 / 10', '안암 콜택시 9건 · 최고 4연속']);
  assert.deepEqual(show({ [ITEMS_KEY]: ALL_ITEMS, [TAXI_KEY]: 9, [TAXI_STREAK_KEY]: 4 }), ['분실물 찾기 10 / 10', '칭호 안암의 수호천사', '안암 콜택시 9건 · 최고 4연속']);
  assert.deepEqual(show({ [ITEMS_KEY]: ALL_ITEMS - 1, [TAXI_KEY]: 10, [TAXI_STREAK_KEY]: 4 }), ['분실물 찾기 9 / 10', '안암 콜택시 10건 · 최고 4연속', '칭호 안암 베스트 드라이버']);
  assert.deepEqual(show({ [ITEMS_KEY]: ALL_ITEMS, [TAXI_KEY]: 128, [TAXI_STREAK_KEY]: 41 }), ['분실물 찾기 10 / 10', '칭호 안암의 수호천사', '안암 콜택시 128건 · 최고 41연속', '칭호 안암 베스트 드라이버']);
  assert.deepEqual(show({ [ITEMS_KEY]: NaN, [TAXI_KEY]: Infinity, [TAXI_STREAK_KEY]: -3, 'boards.read': 1 }), ['분실물 찾기 0 / 10', '안암 콜택시 0건 · 최고 0연속']);
  assert.ok(lines().includes('고대 게시판 열람 1 / 8'));
  assert.doesNotMatch(t.one('.pa-campus').textContent, /NaN|undefined|null|Infinity|-\d/);
  assert.deepEqual(nodes(), before, 'the lines are written again and never rebuilt');
  t.mod.dispose();
});

test('tab: never says what is still lost, where it lies or what the posts hint at', async () => {
  const t = await phone(); t.view.openStandalone('campus');
  assert.equal(LOST_ITEMS.length, 10);
  for (const mask of [0, 0b1, 0b10_1010_1010, ALL_ITEMS - 1, ALL_ITEMS]) {
    t.store({ [ITEMS_KEY]: mask }); t.frame(1);
    const page_ = t.one('.pa-campus'), text = [page_.textContent, ...page_.all().flatMap((e) => [...e.attrs.values(), ...Object.values(e.dataset)])].join('\n');
    for (const q of LOST_ITEMS) for (const secret of [q.name, q.zone, q.hint, q.ownerReply, String(q.x), String(q.z)]) assert.ok(!text.includes(secret), q.id + ': ' + secret);
  }
  t.mod.dispose();
});
