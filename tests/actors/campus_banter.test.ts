/**
 * 'campus_banter': which line fits where and when, how many bubbles there are and how often, the free parts of the screen, giving way to
 * everything else, broken numbers, cleaning up, and the wiring patch. Entities, clock and projection are the real ones; the page is a stand-in.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import {
  banterZoneAt, campusBanterOf, CAMPUS_BANTER_CSS, CHIME_MIN, clearance, createCampusBanter, createModule, DEEDS_EVERY_S, FAR_M, fits, GAP_S, hudZones, LANDMARK_RADIUS_M, LANDMARK_SITES,
  LANDMARKS, landmarksNear, LINES, LINES_V1, LINES_V2, LinePicker, MARGIN_PX, MAX_BUBBLES, MAX_LINE_LENGTH, MODULE_NAME, NEAR_M, nowhere, overlaps, PERSON_COOLDOWN_S, SHOW_S, sizeOf,
  ZONE_SHAPES,
} from '../../src/actors/campus_banter/index.ts';
import type { BanterLine, BanterMoment, BanterSystem, Box, CampusBanterOptions, Landmark, NearSites } from '../../src/actors/campus_banter/index.ts';
import { createStreetLife, streetLifeOf } from '../../src/actors/street_life/index.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createRandom } from '../../src/app/random.ts';
import { EntityKind, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId, EntityState } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { HudState } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { RayHit } from '../../src/contracts/physics.ts';
import { AGENT_WORDS, AgentFlag, AgentWord } from '../../src/contracts/sim.ts';
import { recordKey, SPEED_TRAPS, TOTAL_STARS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { CODEX_RANK_KEY, CODEX_RANKS } from '../../src/gameplay/campus_codex/catalog.ts';
import { ALL_SOLVED, QUESTION_COUNT, SOLVED_KEY } from '../../src/gameplay/campus_quiz/catalog.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../../src/gameplay/photo_challenge/catalog.ts';
import { LINE_SIGNS, linesAt, SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { EXIT_SITES } from '../../src/places/anam_subway_craft/sites.ts';
import { BIKE_STATIONS, BIKES_PER_STATION } from '../../src/places/campus_bike_stations/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_SITES } from '../../src/places/campus_club_fair/sites.ts';
import { TRUCK_SITES } from '../../src/places/ku_signature_props/sites.ts';

const ROOT = new URL('../../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');
const DT = 1 / 60;
const BAD = [NaN, Infinity, -Infinity, undefined as unknown as number];

// ---- a small page

class El {
  className = ''; id = ''; textContent = ''; hidden = false; parent: El | null = null;
  readonly children: El[] = []; readonly style: Record<string, string> = {}; readonly attributes: Record<string, string> = {};
  readonly tag: string;
  constructor(tag: string) { this.tag = tag; }
  setAttribute(name: string, value: string): void { this.attributes[name] = value; }
  append(...list: El[]): void { for (const e of list) { e.remove(); e.parent = this; this.children.push(e); } }
  prepend(...list: El[]): void { for (const e of list) { e.remove(); e.parent = this; } this.children.unshift(...list); }
  remove(): void { const at = this.parent?.children.indexOf(this) ?? -1; if (at >= 0) this.parent!.children.splice(at, 1); this.parent = null; }
  all(): El[] { return this.children.flatMap((c) => [c, ...c.all()]); }
}
interface Page { head: El; ui: El; overlay: boolean; asked: number; listeners: number; lines(): El[] }
const globals = globalThis as unknown as Record<string, unknown>;

function openPage(width = 1920, height = 1080): Page {
  const head = new El('head'), body = new El('body'), ui = new El('div');
  ui.id = 'ui';
  body.append(ui);
  ui.append(new El('div'));
  const page: Page = { head, ui, overlay: false, asked: 0, listeners: 0, lines: () => ui.all().filter((e) => e.className === 'cb-line') };
  globals.document = {
    head, body, createElement: (tag: string) => new El(tag), getElementById: (id: string) => (id === 'ui' ? ui : null),
    querySelector: () => { page.asked++; return page.overlay ? ui : null; }, addEventListener: () => { page.listeners++; }, removeEventListener: () => { page.listeners--; },
  };
  globals.innerWidth = width;
  globals.innerHeight = height;
  return page;
}
afterEach(() => { for (const key of ['document', 'innerWidth', 'innerHeight']) delete globals[key]; });

// ---- a street with people

interface Rig {
  s: Services; hud: HudState; system: BanterSystem; mod: ReturnType<typeof createCampusBanter>; me: EntityId; camera: PerspectiveCamera;
  env: ReturnType<typeof createEnvironment>['port']; random: ReturnType<typeof createRandom>; rays: { calls: number; hit: RayHit | null };
  person(ahead: number, side?: number, more?: Partial<EntityState>): EntityId;
  move(id: EntityId, x: number, z: number): void;
  set(id: EntityId, change: (e: EntityState) => void): void;
  run(seconds: number, each?: (t: number) => void, dt?: number): void;
  until(what: () => boolean, seconds?: number): number;
}
/** The player stands at the given place and looks north. The camera is behind, as in the game. */
async function street(options: CampusBanterOptions = {}, at: readonly [number, number] = [-60, -45]): Promise<Rig> {
  const entities = createEntityStore(), env = createEnvironment().port, hud = emptyHud(), random = createRandom(7), camera = new PerspectiveCamera(60, 16 / 9, 0.12, 5000);
  env.setClock(15 * 60);
  hud.screen = 'playing';
  const rays: Rig['rays'] = { calls: 0, hit: null };
  const s = {
    entities, environment: env, hud, camera, scene: new Scene(), sim: createEmptySim(), events: createEventBus(() => {}), random: (n: string) => random.stream(n),
    save: { read: () => ({ status: 'empty' }), write() {}, clear() {} }, input: { pressed: () => false },
    world: { ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }), buildingAt: () => null, nearestRoad: () => null },
    physics: new Proxy({}, { get: (_, key) => { assert.equal(key, 'raycast', 'the module may only look'); return () => { rays.calls++; return rays.hit; }; } }),
  } as unknown as Services;
  camera.position.set(at[0], 2.4, at[1] + 4);
  camera.lookAt(at[0], 1.7, at[1] - 20);
  camera.updateMatrixWorld();
  const me = entities.spawn(EntityKind.Player, { position: { x: at[0], y: 0, z: at[1] } });
  const mod = createCampusBanter(s, options);
  await mod.init();
  const system = campusBanterOf(s)!;
  const rig: Rig = {
    s, hud, system, mod, me, camera, env, random, rays,
    person: (ahead, side = 1.5, more = {}) => entities.spawn(EntityKind.Ped, { archetype: 'studentA', position: { x: at[0] + side, y: 0, z: at[1] - ahead }, ...more }),
    move(id, x, z) { rig.set(id, (e) => { e.position.x = x; e.position.z = z; }); entities.beginTick(); },
    set(id, change) { entities.mutate(id, entities.get(id)!.authority, change); },
    run(seconds, each, dt = DT) { for (let i = 1, n = Math.round(seconds / dt); i <= n; i++) { mod.frame!.ui!({ frameDt: dt, alpha: 1, tick: i }); each?.(i * dt); } },
    until(what, seconds = 40) { for (let t = 0; t < seconds; t += DT) { rig.run(DT); if (what()) return t + DT; } return assert.fail(`nothing happened within ${seconds} s`); },
  };
  return rig;
}
const moment = (more: Partial<BanterMoment> = {}): BanterMoment => ({ zone: 'anam', clockMinutes: 15 * 60, night: 0, rain: 0, student: true, umbrella: false, catAtHome: true, ...more });
const said = (text: string, more: Partial<BanterMoment>): boolean => { const line = LINES.find((l) => l.text === text); assert.ok(line, text); return fits(line, moment(more)); };

// ---- lines

test('1. at least 60 different short Korean lines, with those that were asked for', () => {
  assert.ok(LINES.length >= 60, `${LINES.length} lines`);
  assert.equal(new Set(LINES.map((l) => l.text)).size, LINES.length);
  assert.equal(new Set(LINES.map((l) => l.id)).size, LINES.length);
  for (const { text } of LINES) {
    assert.ok([...text].length <= MAX_LINE_LENGTH, `${text} has ${[...text].length} characters`);
    assert.match(text, /[가-힣]/);
    assert.equal(text, text.trim());
    assert.doesNotMatch(text, /\n/);
  }
  for (const text of [
    '중도 자리 벌써 다 찼어', '버찌 또 중앙광장 누워 있네', '호상 앞에서 사진 찍고 가자', '과제 마감 11시 59분인데', '오늘 학식 돈까스 나왔대', '입실렌티 응원 연습 몇 시지?',
    '민광 대자보 새로 붙었네', '참살이 국밥 한 그릇 가자', '공강인데 카페 갈 사람?', '법후 숨은 맛집 찾았다', '교대 시간 맞춰 가야 해', '외래 진료 대기 금방이네',
    '하나스퀘어 자리 있나?', '실험 레포트 오늘까지야', '우산 안 챙겼는데...', '참살이길 물웅덩이 조심해', '야작 끝내고 막차 타야 해', '밤 참살이길 알전구 예쁘다',
  ]) assert.ok(LINES.some((l) => l.text === text), text);
});

test('2. a line is said where it belongs', () => {
  assert.ok(said('중도 자리 벌써 다 찼어', { zone: 'central_plaza' }));
  assert.ok(!said('중도 자리 벌써 다 찼어', { zone: 'chamsari' }));
  assert.ok(said('입실렌티 응원 연습 몇 시지?', { zone: 'minju' }));
  assert.ok(!said('입실렌티 응원 연습 몇 시지?', { zone: 'hospital' }));
  assert.ok(said('법후 숨은 맛집 찾았다', { zone: 'beophu' }));
  assert.ok(said('교대 시간 맞춰 가야 해', { zone: 'hospital' }));
  assert.ok(!said('교대 시간 맞춰 가야 해', { zone: 'science' }));
  assert.ok(said('하나스퀘어 자리 있나?', { zone: 'science' }));
  // Every zone has something of its own by day and by night, dry and wet.
  for (const zone of [...new Set(ZONE_SHAPES.map((z) => z.zone)), 'campus', 'anam'] as const) for (const night of [0, 1]) for (const rain of [0, 1]) {
    const now = moment({ zone, night, rain, clockMinutes: night ? 21 * 60 : 13 * 60 });
    assert.ok(LINES.filter((l) => fits(l, now)).length >= 8, `${zone} ${night} ${rain}`);
  }
});

test('3. rain starts at 0.25, night at 0.55, and both stop what no longer fits', () => {
  assert.ok(!said('우산 안 챙겼는데...', { rain: 0.24 }));
  assert.ok(said('우산 안 챙겼는데...', { rain: 0.25 }));
  assert.ok(!said('우산 안 챙겼는데...', { rain: 1, umbrella: true }));
  assert.ok(said('참살이길 물웅덩이 조심해', { zone: 'chamsari', rain: 0.6 }));
  assert.ok(!said('밤 참살이길 알전구 예쁘다', { zone: 'chamsari', night: 0.54 }));
  assert.ok(said('밤 참살이길 알전구 예쁘다', { zone: 'chamsari', night: 0.55 }));
  assert.ok(!said('잔디밭에서 딱 10분만 눕자', { zone: 'main_gate', rain: 0.5 }));
  assert.ok(!said('잔디밭에서 딱 10분만 눕자', { zone: 'main_gate', night: 0.9 }));
  // The last train leaves shortly after midnight.
  for (const [clock, ok] of [[20 * 60, false], [23 * 60, true], [10, true], [3 * 60, false]] as const) assert.equal(said('야작 끝내고 막차 타야 해', { zone: 'science', night: 1, clockMinutes: clock }), ok, String(clock));
});

test('4. lunch at lunch time, students talk about studies, and 버찌 only lies there when at home', () => {
  assert.ok(said('오늘 학식 돈까스 나왔대', { zone: 'main_hall', clockMinutes: 12 * 60 }));
  assert.ok(!said('오늘 학식 돈까스 나왔대', { zone: 'main_hall', clockMinutes: 16 * 60 }));
  assert.ok(!said('과제 마감 11시 59분인데', { zone: 'main_hall', clockMinutes: 20 * 60, student: false }));
  assert.ok(said('버찌 또 중앙광장 누워 있네', { zone: 'central_plaza' }));
  assert.ok(!said('버찌 또 중앙광장 누워 있네', { zone: 'central_plaza', catAtHome: false }));
});

test('5. the picker prefers the weather, the night and the place, and does not repeat itself', () => {
  let a = 1;
  const rng = (): number => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  const share = (now: BanterMoment, wanted: (l: (typeof LINES)[number]) => boolean): number => {
    let n = 0;
    for (let i = 0; i < 600; i++) { const line = new LinePicker(rng).pick(now)!; assert.ok(fits(line, now)); if (wanted(line)) n++; }
    return n / 600;
  };
  assert.ok(share(moment({ zone: 'chamsari', rain: 0.8 }), (l) => l.sky === 'rain') > 0.45);
  assert.ok(share(moment({ zone: 'central_plaza', night: 1, clockMinutes: 21 * 60 }), (l) => l.light === 'night') > 0.35);
  assert.ok(share(moment({ zone: 'hospital' }), (l) => l.at !== undefined) > 0.8);
  const picker = new LinePicker(rng), now = moment({ zone: 'central_plaza' }), order: string[] = [];
  for (let i = 0; i < 60; i++) { const line = picker.pick(now)!; order.push(line.id); picker.remember(line); }
  for (let i = 12; i < order.length; i++) assert.ok(!order.slice(i - 12, i).includes(order[i]!), `${order[i]} came back too soon`);
});

test('6. the zones lie where the map has their buildings and streets', { skip: existsSync(new URL('public/data/world.json', ROOT)) ? false : 'public/data/world.json is not here' }, () => {
  interface MapFile { buildings: { name: string | null; ring: [number, number][] }[]; pois: { name: string }[] }
  const map = JSON.parse(read('public/data/world.json')) as MapFile;
  const middle = (name: string): [number, number] => {
    const ring = map.buildings.find((b) => b.name === name)?.ring;
    assert.ok(ring, name);
    return [ring.reduce((n, p) => n + p[0], 0) / ring.length, ring.reduce((n, p) => n + p[1], 0) / ring.length];
  };
  assert.equal(banterZoneAt(...middle('본관')), 'main_hall');
  assert.equal(banterZoneAt(...middle('고려대학교 안암병원')), 'hospital');
  assert.equal(banterZoneAt(...middle('고려대학교 의과대학')), 'hospital');
  for (const name of ['과학도서관', '공학관', '신공학관', '하나스퀘어 유리건물']) assert.equal(banterZoneAt(...middle(name)), 'science', name);
  for (const name of ['SK미래관', '경영본관', '대강당']) assert.equal(banterZoneAt(...middle(name)), 'campus', name);
  for (const [x, z, zone] of [
    [0, 0, 'main_gate'], [-60, -45, 'central_plaza'], [-140, -128, 'main_hall'], [-87, 112, 'minju'], [-108, 102, 'minju'], [-415, 410, 'chamsari'], [-412, 600, 'ogeori'],
    [83.5, 36, 'godaeap'], [140, -120, 'godaeap'], [2, -531, 'beophu'], [95, -557, 'beophu'], [-660, 207, 'hospital'], [-716, 372, 'science'], [-594, 542, 'science'], [600, 900, 'anam'],
  ] as const) assert.equal(banterZoneAt(x, z), zone, `${x}, ${z}`);
  for (const bad of BAD) assert.equal(banterZoneAt(bad, 0), 'anam');
});

// ---- bubbles

test('7. somebody 4 to 18 m ahead speaks for 3.6 s, and the bubble fades in and out over the head', async () => {
  const page = openPage(), r = await street();
  const id = r.person(8);
  r.until(() => r.system.bubbles().length === 1);
  const [first] = r.system.bubbles();
  assert.equal(first!.entityId, id);
  assert.equal(first!.zone, 'central_plaza');
  assert.equal(page.lines().length, 1);
  assert.equal(page.lines()[0]!.textContent, first!.text);
  const shades: number[] = [];
  const lasted = r.until(() => { const b = r.system.bubbles()[0]; if (b) shades.push(b.opacity); return !b; }, 5);
  assert.ok(Math.abs(lasted - SHOW_S) < 0.05, `${lasted} s`);
  assert.ok(shades[0]! < 0.05 && Math.max(...shades) === 1 && shades.at(-1)! < 0.05);
  for (let i = 1; i < shades.length; i++) assert.ok(Math.abs(shades[i]! - shades[i - 1]!) < 0.1, 'no jumps');
  assert.equal(page.lines().length, 0);
  // The foot of the bubble stands a little over the head.
  const box = first!.box, head = r.camera.position.clone().set(-58.5, 1.74, -53).project(r.camera), y = (0.5 - head.y * 0.5) * 1080, x = (head.x * 0.5 + 0.5) * 1920;
  assert.ok(Math.abs((box.left + box.right) / 2 - x) < 1 && y - box.bottom > 2 && y - box.bottom < 60, `${y} ${box.bottom}`);
});

test('8. nobody too close, too far, behind, on another level or indoors is spoken for', async () => {
  openPage();
  const quiet = async (what: string, add: (r: Rig) => void): Promise<void> => {
    const r = await street();
    add(r);
    r.run(12);
    assert.equal(r.system.stats().shown, 0, what);
  };
  await quiet('nobody there', () => {});
  await quiet('too close', (r) => { r.person(NEAR_M - 0.2); });
  await quiet('too far', (r) => { r.person(FAR_M + 0.2); });
  await quiet('behind the camera', (r) => { r.person(-9); });
  await quiet('at the side', (r) => { r.person(5, 10); });
  await quiet('on a roof', (r) => { r.person(9, 1.5, { position: { x: -58.5, y: 6, z: -54 } }); });
  await quiet('indoors', (r) => { r.person(9); (r.s.world as unknown as { ground: unknown }).ground = () => ({ y: 0, surface: 'indoor' }); });
  await quiet('behind a wall', (r) => { r.person(9); r.rays.hit = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, distance: 3, entity: null, surface: 'stone' }; });
  await quiet('lying down', (r) => { r.person(9, 1.5, { downedS: 5 }); });
  await quiet('running', (r) => { r.person(9, 1.5, { velocity: { x: 0, y: 0, z: 4 } }); });
  await quiet('covered by the player', (r) => { r.person(9, 0); r.person(14, 0.3); });
  await quiet('a car', (r) => { r.s.entities.spawn(EntityKind.Vehicle, { archetype: 'sedan', position: { x: -60, y: 0, z: -54 } }); });
  for (const tag of ['mission', 'event', 'cutscene', 'street_life']) await quiet(tag, (r) => { r.person(9, 1.5, { tags: new Set([tag]) }); });
});

test('9. a bubble is only seen from 4 to 18 m, and goes when its person leaves, falls or disappears', async () => {
  openPage();
  for (const [what, act] of [
    ['walks away', (r: Rig, id: EntityId) => r.move(id, -60, -45 - FAR_M - 0.01)],
    ['comes close', (r: Rig, id: EntityId) => r.move(id, -60, -45 - NEAR_M + 0.01)],
    ['falls', (r: Rig, id: EntityId) => r.set(id, (e) => { e.downedS = 4; })],
    ['disappears', (r: Rig, id: EntityId) => r.s.entities.despawn(id)],
  ] as const) {
    const r = await street(), id = r.person(9);
    r.until(() => r.system.bubbles().length === 1);
    r.run(1);
    act(r, id);
    r.run(DT);
    assert.equal(r.system.bubbles().length, 0, what);
  }
  // Somebody who walks behind the player fades out soon.
  const hidden = await street(), who = hidden.person(9);
  hidden.until(() => hidden.system.bubbles().length === 1);
  hidden.run(1);
  hidden.move(who, -60, -54);
  assert.ok(hidden.until(() => hidden.system.bubbles().length === 0) < 1.2);
  // Near the limit the bubble is nearly gone already.
  const r = await street(), id = r.person(16, 3);
  r.until(() => r.system.bubbles().length === 1);
  r.run(1);
  r.move(id, -60, -45 - FAR_M + 0.06);
  r.run(DT);
  assert.ok(r.system.bubbles()[0]!.opacity <= 0.11);
});

test('10. new bubbles are 4 to 7 s apart, and one person rests for 25 s', async () => {
  openPage();
  const r = await street();
  for (let i = 0; i < 12; i++) r.person(6 + i * 0.9, (i % 4) * 2.4 - 3.6);
  const starts: { t: number; id: EntityId }[] = [], ends = new Map<EntityId, number>();
  let before = new Set<EntityId>(), most = 0;
  r.run(240, (t) => {
    const now = new Set(r.system.bubbles().map((b) => b.entityId));
    for (const id of now) if (!before.has(id)) { starts.push({ t, id }); assert.ok(t - (ends.get(id) ?? -Infinity) >= PERSON_COOLDOWN_S - 0.05, `${id} spoke again after ${t - ends.get(id)!} s`); }
    for (const id of before) if (!now.has(id)) ends.set(id, t);
    most = Math.max(most, now.size);
    before = now;
  });
  assert.ok(starts.length >= 30, `${starts.length} bubbles in four minutes`);
  for (let i = 1; i < starts.length; i++) {
    const gap = starts[i]!.t - starts[i - 1]!.t;
    assert.ok(gap >= GAP_S[0] - 0.02 && gap <= GAP_S[1] + 0.6, `${gap} s`);
  }
  assert.ok(most <= MAX_BUBBLES);

  const alone = await street();
  alone.person(9);
  alone.run(2.6 + SHOW_S + PERSON_COOLDOWN_S - 1);
  assert.equal(alone.system.stats().shown, 1);
  alone.run(3);
  assert.equal(alone.system.stats().shown, 2);
});

test('11. never more than two bubbles, together with those of 버찌 and the daily schedule', async () => {
  const page = openPage(), r = await street({ gapS: [0.1, 0.2] });
  for (let i = 0; i < 14; i++) r.person(6 + i * 0.75, (i % 5) * 2.4 - 4.8);
  let most = 0;
  r.run(30, () => {
    const now = r.system.bubbles();
    most = Math.max(most, now.length);
    assert.equal(page.lines().length, now.length);
    assert.equal(new Set(now.map((b) => b.text)).size, now.length);
    if (now.length === 2) assert.ok(!overlaps(now[0]!.box, now[1]!.box));
  });
  assert.equal(most, MAX_BUBBLES);

  const life = createStreetLife(r.s, { headless: true });
  await life.init();
  const others = streetLifeOf(r.s)!.bubbles, cat = r.person(5, -3), other = r.person(5, 3);
  others.show('beojji', cat, '버찌', '그르렁...', 99, 'beojji', 0.6);
  r.run(20, () => assert.ok(r.system.bubbles().length <= 1));
  others.show('sched:1', other, '학생', '지각이다 지각!!', 99, 'schedule');
  r.run(20, () => assert.equal(r.system.bubbles().length, 0));
  life.dispose();
});

test('12. the interface keeps its places at 1920x1080 and 1280x720', () => {
  for (const [w, h, em] of [[1920, 1080, 18.024], [1280, 720, 15.016]] as const) {
    const zones = hudZones(w, h), at = (x: number, y: number): Box => ({ left: x - 60, right: x + 60, top: y - 20, bottom: y + 20 });
    const free = (b: Box): boolean => clearance(b, w, h, zones) > 0;
    assert.ok(!free(at(w - 11 * em, 2.5 * em)), 'clock, money and credits');
    assert.ok(!free(at(8 * em, h - 8 * em)), 'map');
    assert.ok(!free(at(w - 10 * em, h - 5 * em)), 'keys');
    assert.ok(!free(at(w / 2, h - 3 * em)), 'prompt and subtitles');
    assert.ok(!free(at(10 * em, 3 * em)), 'task');
    assert.ok(!free(at(w - 30, h * 0.28)), 'phone buttons');
    // Measured in the running game, in the order left, top, right, bottom.
    const measured = w === 1920
      ? [[1496, 27, 1893, 68], [1550, 63, 1894, 184], [1496, 67, 1893, 240], [1759, 257, 1898, 347], [27, 776, 253, 1059], [793, 913, 1127, 943], [1551, 919, 1893, 1053]]
      : [[910, 63, 1254, 184], [927, 55, 1257, 200], [1129, 157, 1260, 247]];
    for (const [left, top, right, bottom] of measured) assert.ok(zones.some((z) => z.left <= left! && z.top <= top! && z.right >= right! && z.bottom >= bottom!), `${left}, ${top} at ${w}x${h}`);
    assert.ok(!free(at(50, h / 2)) && !free(at(w - 50, h / 2)) && free(at(w / 2, h * 0.45)) && free(at(w * 0.3, h * 0.45)) && free(at(w * 0.7, h * 0.45)));
  }
  assert.ok(clearance({ left: 0, top: 0, right: NaN, bottom: 1 }, 1920, 1080, []) < 0);
  const slip: Box = { left: 1600, right: 1700, top: 600, bottom: 640 };
  assert.ok(clearance(slip, 1920, 1080, hudZones(1920, 1080)) > 0 && clearance(slip, 1920, 1080, hudZones(1920, 1080, { slips: true })) < 0);
});

test('13. a bubble that drifts towards the rim or the interface is gone before it touches it', async () => {
  for (const [w, h] of [[1920, 1080], [1280, 720]] as const) {
    openPage(w, h);
    for (const side of [-1, 1]) {
      const r = await street(), id = r.person(9, side * 1.5), zones = hudZones(w, h);
      r.until(() => r.system.bubbles().length === 1);
      let last = 1, gone = false;
      for (let x = 1.5; x < 14 && !gone; x += 0.1) {
        r.move(id, -60 + side * x, -54);
        r.run(DT / 4, undefined, DT / 4);
        const b = r.system.bubbles()[0];
        if (!b) { gone = true; break; }
        assert.ok(b.box.left >= MARGIN_PX && b.box.right <= w - MARGIN_PX && clearance(b.box, w, h, zones) > 0);
        last = b.opacity;
      }
      assert.ok(gone, 'it left the picture');
      assert.ok(last < 0.95);
    }
    // Turning the camera up moves everybody down to the prompt.
    const r = await street();
    r.person(9);
    r.until(() => r.system.bubbles().length === 1);
    r.camera.lookAt(-60, 9, -55);
    r.camera.updateMatrixWorld();
    r.run(DT);
    assert.equal(r.system.bubbles().length, 0);
  }
});

test('14. gives way at once to menus, subtitles, missions, pursuits, reactions, photo mode and drawers', async () => {
  const page = openPage();
  const cases: [string, (r: Rig) => void, (r: Rig) => void][] = [
    ...(['paused', 'map', 'phone', 'title', 'result', 'credits'] as const).map((screen): [string, (r: Rig) => void, (r: Rig) => void] => [screen, (r) => { r.hud.screen = screen; }, (r) => { r.hud.screen = 'playing'; }]),
    ['subtitle', (r) => { r.hud.subtitle = { speaker: '교수', text: '자네', untilTick: 9 }; }, (r) => { r.hud.subtitle = null; }],
    ['objective', (r) => { r.hud.objective = '배달하기'; }, (r) => { r.hud.objective = null; }],
    ['timer', (r) => { r.hud.timer = { label: '남은 시간', remainingS: 9, warnBelowS: 5 }; }, (r) => { r.hud.timer = null; }],
    ['gauge', (r) => { r.hud.gauge = { label: '함성', value: 0.5, goodWhenHigh: true }; }, (r) => { r.hud.gauge = null; }],
    ['pursuit', (r) => { r.hud.warning = 2; }, (r) => { r.hud.warning = 0; }],
    ['photo mode, drawers and conversations', () => { page.overlay = true; }, () => { page.overlay = false; }],
  ];
  for (const [what, open, close] of cases) {
    const r = await street();
    for (let i = 0; i < 6; i++) r.person(7 + i, i - 3);
    r.until(() => r.system.bubbles().length === 1);
    r.run(1);
    open(r);
    r.run(DT);
    assert.equal(r.system.bubbles().length, 0, what);
    assert.equal(page.lines().length, 0, what);
    assert.ok(r.system.stats().yielding, what);
    r.run(15);
    assert.equal(r.system.stats().shown, 1, what);
    close(r);
    assert.ok(r.until(() => r.system.bubbles().length === 1) > 1, `${what}: a pause first`);
    r.mod.dispose();
  }

  const r = await street(), life = createStreetLife(r.s, { headless: true });
  await life.init();
  r.person(9);
  r.until(() => r.system.bubbles().length === 1);
  streetLifeOf(r.s)!.bubbles.show('react:9', r.person(12, 4), '행인', '헐 사고 났다!', 2.7, 'reaction');
  r.run(DT);
  assert.equal(r.system.bubbles().length, 0);
  assert.equal(r.system.stats().yielding, 'reaction');
  life.dispose();
});

test('15. the classes it gives way to exist in the modules that own them', () => {
  const source = (dir: string): string => readdirSync(new URL(dir, ROOT), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(ts|css)$/.test(f)).map((f) => read(`${dir}/${f}`)).join('\n');
  const all = source('src/ui') + source('src/gameplay');
  for (const name of ['pa-photo-active', 'shooting', 'pa-drawer', 'ccx-panel', 'ni-root', 'ni-card', 'ni-bub', 'dyn', 'say', 'verdict', 'relock', 'ku-act', 'cj-root', 'cj-card', 'cs-root']) assert.ok(all.includes(name), name);
});

test('16. only a player who walks or rolls along slowly hears people', async () => {
  openPage();
  const r = await street();
  r.person(9);
  r.person(11, 5);
  r.person(12, -5);
  r.set(r.me, (e) => { e.velocity.x = 7; });
  r.run(12);
  assert.equal(r.system.stats().shown, 0);
  r.set(r.me, (e) => { e.velocity.x = 4.6; });
  r.until(() => r.system.bubbles().length === 1, 2);
  // Whoever starts to run leaves the line behind.
  r.run(1);
  r.set(r.me, (e) => { e.velocity.x = 7; });
  assert.ok(r.until(() => r.system.bubbles().length === 0) < 0.6);

  const car = r.s.entities.spawn(EntityKind.Vehicle, { archetype: 'sedan', position: { x: -60, y: 0, z: -45 }, velocity: { x: 0, y: 0, z: -14 } });
  r.set(r.me, (e) => { e.velocity.x = 0; e.vehicle = car; });
  const before = r.system.stats().shown;
  r.run(12);
  assert.equal(r.system.stats().shown, before);
  r.set(car, (e) => { e.velocity.z = -3; });
  r.until(() => r.system.stats().shown === before + 1);
});

test('17. people of the simulation: whoever carries an umbrella does not miss one, whoever flees says nothing', async () => {
  openPage();
  const withFlags = async (flags: number): Promise<Rig> => {
    const r = await street({ gapS: [0.2, 0.3] }), words = new Uint32Array(64 * AGENT_WORDS);
    (r.s.sim as { currU32: Uint32Array }).currU32 = words;
    for (let i = 0; i < 40; i++) {
      const id = makeEntityId(EntityKind.Ped, 1, i);
      words[i * AGENT_WORDS + AgentWord.id] = id;
      words[i * AGENT_WORDS + AgentWord.flags] = AgentFlag.Active | flags;
      r.s.entities.adopt(id, { archetype: 'studentA', position: { x: -60 + (i % 7) - 3, y: 0, z: -51 - (i % 11) } });
    }
    r.env.setWeather('rain', 0);
    return r;
  };
  const wet = await withFlags(AgentFlag.Umbrella), heard = new Set<string>();
  wet.run(60, () => { for (const b of wet.system.bubbles()) heard.add(b.lineId); });
  assert.ok(heard.size > 5 && [...heard].some((id) => LINES.find((l) => l.id === id)!.sky === 'rain'));
  for (const id of heard) assert.notEqual(LINES.find((l) => l.id === id)!.needs, 'no_umbrella');
  const fleeing = await withFlags(AgentFlag.Fleeing);
  fleeing.run(10);
  assert.equal(fleeing.system.stats().shown, 0);
});

test('18. broken numbers neither throw nor show anything broken', async () => {
  const page = openPage();
  for (const bad of BAD) {
    const r = await street();
    const id = r.person(9);
    r.person(10, 2);
    const sound = (): void => { for (const l of page.lines()) assert.doesNotMatch(`${l.style.transform}${l.style.opacity}${l.style.width}`, /NaN|Infinity|undefined/); };
    r.mod.frame!.ui!({ frameDt: bad, alpha: bad, tick: bad });
    r.until(() => r.system.bubbles().length === 1);
    r.mod.frame!.ui!({ frameDt: bad, alpha: bad, tick: 1 });
    r.set(id, (e) => { e.position.x = bad; e.velocity.x = bad; });
    r.run(8, sound);
    Object.defineProperties(r.s, { environment: { value: { clockMinutes: bad, night: bad, rain: bad } } });
    r.run(30, sound);
    const m = r.camera.matrixWorldInverse.elements[0]!;
    r.camera.matrixWorldInverse.elements[0] = bad;
    r.run(8, sound);
    r.camera.matrixWorldInverse.elements[0] = m;
    globals.innerWidth = bad;
    r.run(8, sound);
    globals.innerWidth = 1920;
    r.set(r.me, (e) => { e.position.z = bad; });
    r.run(8, sound);
    assert.equal(r.system.bubbles().length, 0);
    r.mod.reset!(bad);
    r.mod.dispose();
  }
});

test('19. the same seed tells the same story, and the random numbers of the game stay untouched', async () => {
  openPage();
  const story = async (seed: number): Promise<string> => {
    const r = await street(), before = r.random.digest(), out: string[] = [];
    r.mod.reset!(seed);
    for (let i = 0; i < 8; i++) r.person(6 + i, i - 4);
    r.run(60, () => { const b = r.system.bubbles()[0]; if (b && out.at(-1) !== b.text) out.push(b.text); });
    assert.equal(r.random.digest(), before);
    assert.ok(out.length >= 6);
    return out.join('|');
  };
  assert.equal(await story(5), await story(5));
  assert.notEqual(await story(5), await story(6));
  for (const f of readdirSync(new URL('src/actors/campus_banter/', ROOT))) assert.doesNotMatch(read(`src/actors/campus_banter/${f}`), /Math\.random|Date\.now|PointLight|addStatic|addDynamic|addProxy|scene\.add/, f);
});

test('20. reset and dispose leave nothing behind, however often they are called', async () => {
  const page = openPage(), untouched = page.ui.all().length;
  const r = await street();
  r.person(9);
  r.person(12, 2);
  for (let round = 0; round < 3; round++) {
    r.until(() => r.system.bubbles().length === 1);
    assert.deepEqual([page.head.children.length, page.ui.children[0]!.className, page.ui.children[0]!.attributes['aria-hidden']], [1, 'cb-root', 'true']);
    r.mod.reset!(round);
    r.mod.reset!(round);
    assert.deepEqual([page.lines().length, r.system.bubbles().length, r.system.stats().shown, r.system.stats().coolingDown], [0, 0, 0, 0]);
  }
  r.until(() => r.system.bubbles().length === 1);
  r.mod.dispose();
  r.mod.dispose();
  assert.deepEqual([page.head.children.length, page.ui.all().length, page.listeners], [0, untouched, 0]);
  assert.equal(campusBanterOf(r.s), null);
  r.run(10);
  r.mod.reset!(1);
  assert.equal(page.lines().length, 0);
  assert.equal(r.s.scene.children.length, 0);
  // It can start again, and starting twice does not leave the first one behind.
  await r.mod.init();
  await r.mod.init();
  r.until(() => campusBanterOf(r.s)!.bubbles().length === 1);
  assert.equal(page.head.children.length, 1);
  r.mod.dispose();
  assert.equal(page.head.children.length, 0);
});

test('21. runs without a page', async () => {
  const r = await street();
  r.person(9);
  r.until(() => r.system.bubbles().length === 1);
  r.mod.dispose();
  const other = createModule(r.s);
  assert.equal(other.name, MODULE_NAME);
  assert.equal(other.tick, undefined);
  assert.deepEqual(Object.keys(other.frame!), ['ui']);
});

test('22. ivory, ink and crimson, every rule inside .cb-root, and nothing that takes a click', () => {
  const rules = CAMPUS_BANTER_CSS.trim().split('\n');
  for (const rule of rules) assert.ok(rule.startsWith(':where(.cb-root)'), rule);
  for (const colour of ['#f6f1e7', '#1a1715', '#8b0029']) assert.ok(CAMPUS_BANTER_CSS.includes(colour), colour);
  assert.match(rules[0]!, /pointer-events: none/);
  assert.doesNotMatch(CAMPUS_BANTER_CSS, /pointer-events: auto/);
  for (const { text } of LINES) assert.ok(sizeOf(text, 16).width < 330, text);
});

test('23. a frame takes far less than 0.2 ms', async () => {
  openPage();
  const r = await street();
  for (let i = 0; i < 120; i++) r.person(3 + (i % 40) * 0.6, (i % 9) - 4);
  r.run(5);
  // The best of a few rounds, because other tests run on the same machine at the same time.
  const rounds = Array.from({ length: 4 }, () => {
    const times: number[] = [];
    r.run(40, () => { times.push(r.system.stats().lastFrameMs); });
    times.sort((x, y) => x - y);
    return { mean: times.reduce((n, t) => n + t, 0) / times.length, p99: times[Math.floor(times.length * 0.99)]! };
  });
  const mean = Math.min(...rounds.map((q) => q.mean)), p99 = Math.min(...rounds.map((q) => q.p99));
  assert.ok(mean < 0.05 && p99 < 0.2, `mean ${mean.toFixed(4)} ms, p99 ${p99.toFixed(4)} ms`);
});

test('24. the wiring patch adds one import and one entry, right after campusAnimals, and nothing else', () => {
  const patch = read('patches/w12_campus_banter_wiring.patch'), lines = patch.split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')), removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('---'));
  assert.equal(added.length, 2);
  assert.equal(removed.length, 1);
  assert.equal(added[0], "+import { createModule as campusBanter } from '../actors/campus_banter/module.ts';");
  assert.match(added[1]!, /actors, streetLife, campusAnimals, campusBanter, worldImpacts,/);
  assert.equal(added[1]!.slice(1).replace(' campusBanter,', ''), removed[0]!.slice(1));
  const modules = read('src/app/modules.ts'), wired = modules.includes('campusBanter');
  if (wired) assert.match(modules, /campusAnimals, campusBanter, worldImpacts,/);
  // Before the wiring is applied, the patch must fit src/app/modules.ts cleanly.
  else execFileSync('git', ['apply', '--check', 'patches/w12_campus_banter_wiring.patch'], { cwd: fileURLToPath(ROOT), stdio: 'pipe' });
});

test('25. without a bubble, the page is never searched while the player runs or drives, and people are heard again soon after', async () => {
  const page = openPage(), r = await street();
  // Far enough to the side not to be covered by the car.
  r.person(11, 5);
  const car = r.s.entities.spawn(EntityKind.Vehicle, { archetype: 'sedan', position: { x: -60, y: 0, z: -45 }, velocity: { x: 0, y: 0, z: -14 } });
  const fast: [string, (e: EntityState) => void, () => void][] = [
    ['on foot', (e) => { e.velocity.x = 7; }, () => { r.set(r.me, (e) => { e.velocity.x = 0; }); }],
    ['in a car', (e) => { e.vehicle = car; }, () => { r.set(car, (e) => { e.velocity.z = -3; }); }],
  ];
  for (const [how, start, slowDown] of fast) {
    r.set(r.me, start);
    // Long enough for the first line to be due, the bubble before to fade and its person to have rested.
    r.run(SHOW_S + PERSON_COOLDOWN_S + 1);
    assert.equal(r.system.bubbles().length, 0, how);
    const shown = r.system.stats().shown;
    assert.equal(r.system.stats().nextInS, 0, how + ': a line is due');
    page.asked = 0;
    for (let i = 0; i < 120; i++) r.run(DT);
    assert.equal(page.asked, 0, how);
    assert.equal(r.system.stats().shown, shown, how);
    slowDown();
    assert.ok(r.until(() => r.system.bubbles().length === 1, 1) <= 0.5, how);
    assert.ok(page.asked > 0, how + ': asked before a new bubble');
  }
  // A bubble that is still up keeps giving way to what opens, also while the player speeds up.
  r.set(car, (e) => { e.velocity.z = -14; });
  page.overlay = true;
  r.run(DT);
  assert.deepEqual([r.system.bubbles().length, r.system.stats().yielding], [0, 'overlay']);
  // Whoever slows down in front of an open drawer hears nobody until it is closed.
  r.run(SHOW_S + PERSON_COOLDOWN_S + 1);
  r.set(car, (e) => { e.velocity.z = 0; });
  r.run(3);
  assert.deepEqual([r.system.bubbles().length, r.system.stats().yielding], [0, 'overlay']);
  page.overlay = false;
  assert.ok(r.until(() => r.system.bubbles().length === 1) > 1, 'a pause first');
});

// ---- the second set: sights, a player people know, hour and weather

/** An hour of the day, dry and clear. */
const by = (hour: number, minute = 30): Partial<BanterMoment> => ({ clockMinutes: hour * 60 + minute, night: hour >= 18 || hour < 6 ? 1 : 0, clear: true });
const beside = (mark: Landmark, site: string): NearSites => ({ ...nowhere(), [mark]: site });
const sitesOf = (line: BanterLine): readonly string[] => line.near!.sites ?? LANDMARK_SITES[line.near!.mark].map((s) => s.id);
const v2 = (id: string): BanterLine => { const line = LINES_V2.find((l) => l.id === id); assert.ok(line, id); return line; };
/** Every hour of the day, full and half, clear and rainy. */
const DAY_ROUND: readonly Partial<BanterMoment>[] = Array.from({ length: 24 }, (_, hour) => [0, 30, 58].flatMap((minute) => [by(hour, minute), { ...by(hour, minute), clear: false, rain: 1 }])).flat();

const FULL: Readonly<Record<string, number>> = {
  [CODEX_RANK_KEY]: CODEX_RANKS.length - 1,
  [SOLVED_KEY]: ALL_SOLVED,
  ...Object.fromEntries(ANAM_12_LANDMARKS.map((l) => [photoStampKey(l.id), 1])),
  ...Object.fromEntries(SPEED_TRAPS.map((t) => [recordKey(t.id), t.starsKmh[2] * 10])),
};
/** Puts a save behind the module and counts how often it is read. */
function saved(r: Rig, answer: () => unknown): { reads: number; writes: number } {
  const count = { reads: 0, writes: 0 };
  (r.s as unknown as { save: unknown }).save = { read: () => { count.reads++; return answer(); }, write: () => { count.writes++; }, clear: () => { count.writes++; } };
  return count;
}
const progress = (p: unknown) => (): unknown => ({ status: 'ok', save: { version: 1, progress: p } });
/** Ids of the lines that are heard, in order. */
function listen(r: Rig, seconds: number): string[] {
  const out: string[] = [];
  let shown = r.system.stats().shown;
  r.run(seconds, () => { if (r.system.stats().shown !== shown) { shown = r.system.stats().shown; out.push(r.system.bubbles().at(-1)!.lineId); } });
  return out;
}

test('26. at least 180 lines: the first ninety untouched, 60 beside sights, 15 about the player and 15 for every day', () => {
  assert.equal(LINES_V1.length, 90);
  assert.equal(createHash('sha256').update(JSON.stringify(LINES_V1)).digest('hex'), '2e9765a12d5c6df5625122d64de79da676762481cc383f73287e9f988cdd7fab');
  assert.deepEqual(LINES.slice(0, 90), LINES_V1);
  assert.deepEqual(LINES.slice(90), LINES_V2);
  assert.ok(LINES.length >= 180 && LINES_V2.length >= 90, String(LINES.length));
  const near = LINES_V2.filter((l) => l.near), about = LINES_V2.filter((l) => l.deed), day = LINES_V2.filter((l) => !l.near && !l.deed);
  assert.ok(near.length >= 60 && about.length >= 15 && day.length >= 15, [near.length, about.length, day.length].join(' '));
  for (const mark of LANDMARKS) assert.ok(near.filter((l) => l.near!.mark === mark).length >= 5, mark);
  for (const text of ['응원단 소리 우렁차다!', '호영회 사진 멋지네', '푸드트럭 줄 길다', '와플 냄새 진짜 좋다', '어, 크림슨 안암의 영원한 전설!', '12경 다 찍은 분!']) assert.ok(LINES_V2.some((l) => l.text === text), text);
  // Everything can be heard at some hour: no line has conditions that exclude each other.
  const everything = new Set(LINES_V2.flatMap((l) => l.deed ?? []));
  for (const line of LINES_V2) {
    const near = line.near ? beside(line.near.mark, sitesOf(line)[0]!) : nowhere();
    assert.ok(DAY_ROUND.some((now) => fits(line, moment({ ...now, zone: line.at?.[0] ?? 'anam', near, deeds: everything }))), line.id);
  }
});

test('27. sights are where their own modules put them, and count up to 22 m', () => {
  const at = (list: readonly { id: string; x: number; z: number }[]): (string | number)[][] => list.map((s) => [s.id, s.x, s.z]);
  assert.equal(LANDMARKS.length, 9);
  assert.equal(LANDMARK_RADIUS_M, 22);
  for (const [mark, list] of [['club_fair', BOOTH_SITES], ['food_truck', TRUCK_SITES], ['night_stall', STALL_SITES], ['cafe_patio', PATIO_SITES], ['bike', BIKE_STATIONS], ['clock', CLOCK_SITES], ['bus_shelter', SHELTER_SITES]] as const) {
    assert.deepEqual(at(LANDMARK_SITES[mark]), at(list), mark);
  }
  assert.deepEqual(at(LANDMARK_SITES.subway), EXIT_SITES.map((e) => [e.id, e.stairs.x, e.stairs.z]));
  assert.deepEqual(at(LANDMARK_SITES.speed_trap), SPEED_TRAPS.map((t) => [t.id, t.at[0], t.at[1]]));
  // No coordinate is copied into the file.
  assert.doesNotMatch(read('src/actors/campus_banter/lines_v2.ts'), /-?\d+\.\d+/);
  for (const line of LINES_V2) for (const id of line.near?.sites ?? []) assert.ok(LANDMARK_SITES[line.near!.mark].some((s) => s.id === id), line.id + ' ' + id);

  // Against a plain search, on and around every sight.
  const out = nowhere();
  for (const s of LANDMARKS.flatMap((mark) => LANDMARK_SITES[mark])) for (const [dx, dz] of [[0, 0], [7, -5], [LANDMARK_RADIUS_M, 0], [0, LANDMARK_RADIUS_M + 0.01], [-14, 14]] as const) {
    const x = s.x + dx, z = s.z + dz;
    assert.equal(landmarksNear(x, z, out), out);
    for (const mark of LANDMARKS) {
      const gaps = LANDMARK_SITES[mark].map((q) => Math.hypot(q.x - x, q.z - z)), least = Math.min(...gaps), id = out[mark];
      if (least > LANDMARK_RADIUS_M + 1e-6) assert.equal(id, null, mark);
      else if (least < LANDMARK_RADIUS_M - 1e-6) assert.ok(id !== null && Math.abs(gaps[LANDMARK_SITES[mark].findIndex((q) => q.id === id)]! - least) < 1e-9, mark);
    }
  }
  landmarksNear(PATIO_SITES[0]!.x, PATIO_SITES[0]!.z, out);
  assert.equal(out.cafe_patio, PATIO_SITES[0]!.id);
  // What was near before is forgotten.
  assert.deepEqual(landmarksNear(9000, 9000, out), nowhere());
  for (const bad of BAD) assert.deepEqual(landmarksNear(bad, 0, out), nowhere());
});

test('28. prices, bus colours and numbers are those of the modules that own them', () => {
  const won = (kind: string): string => STALL_SITES.find((s) => s.kind === kind)!.priceWon.toLocaleString('ko-KR') + '원';
  for (const kind of ['toast', 'bungeo', 'tent', 'bunsik', 'cupbap']) {
    const line = v2('night_stall.' + kind + '_price');
    assert.ok(line.text.includes(won(kind)), line.text);
    assert.deepEqual(line.near!.sites, STALL_SITES.filter((s) => s.kind === kind).map((s) => s.id));
  }
  // The only amounts of money in the new lines are these five.
  assert.equal(LINES_V2.filter((l) => /\d원|천 ?원|만 ?원/.test(l.text)).length, 5);
  assert.ok(v2('night_stall.bungeo_price').text.startsWith(STALL_SITES.find((s) => s.kind === 'bungeo')!.menu));

  const channel = (colour: string): number[] => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  const [r2, g2, b2] = channel(LINE_SIGNS.seoul_273.colour), [r1, g1, b1] = channel(LINE_SIGNS.seoul_144.colour);
  assert.ok(g2! > r2! && g2! > b2! && b1! > r1! && b1! > g1!);
  assert.deepEqual([LINE_SIGNS.seoul_273.kind, LINE_SIGNS.seoul_144.kind], ['지선', '간선']);
  for (const { text, near } of LINES_V2) {
    if (/초록|지선/.test(text)) assert.ok(text.includes('273번') && !/파란|파랑|간선|144/.test(text), text);
    if (/파란|파랑|간선/.test(text)) assert.ok(text.includes('144번') && !/초록|지선|273/.test(text), text);
    // A bus is only waited for where it stops.
    for (const [number, id] of [['273', 'seoul_273'], ['144', 'seoul_144'], ['고대셔틀', 'ku_shuttle']] as const) {
      if (text.includes(number)) assert.deepEqual(near!.sites, SHELTER_SITES.filter((s) => linesAt(s).some((l) => l.id === id)).map((s) => s.id), text);
    }
  }
  assert.ok(LINES_V2.filter((l) => l.text.includes('273번')).length >= 3 && LINES_V2.filter((l) => l.text.includes('144번')).length >= 3);

  assert.ok(v2('bike.left').text.includes(BIKES_PER_STATION + '대'));
  assert.equal(v2('known.legend_there').text, '어, ' + CODEX_RANKS.at(-1)!.title + '!');
  assert.ok(v2('known.legend_codex').text.includes(CODEX_RANKS.at(-1)!.at + '종'));
  assert.ok(v2('known.photo_all').text.startsWith(ANAM_12_LANDMARKS.length + '경'));
  assert.ok(v2('known.speed_stars').text.includes(TOTAL_STARS + '개'));
  assert.ok(v2('known.quiz_all').text.includes(QUESTION_COUNT + '문제'));
});

test('29. every sight has its own lines, at its own hours', () => {
  for (const line of LINES_V2.filter((l) => l.near)) {
    const { mark } = line.near!, sites = sitesOf(line);
    const heard = (near: NearSites | undefined): boolean => DAY_ROUND.some((now) => fits(line, moment({ ...now, near })));
    for (const site of LANDMARK_SITES[mark]) assert.equal(heard(beside(mark, site.id)), sites.includes(site.id), line.id + ' at ' + site.id);
    for (const other of LANDMARKS) if (other !== mark) assert.ok(!heard(beside(other, LANDMARK_SITES[other][0]!.id)), line.id + ' at ' + other);
    assert.ok(!heard(nowhere()) && !heard(undefined), line.id);
  }
  const ok = (id: string, more: Partial<BanterMoment>): boolean => { const line = v2(id); return fits(line, moment({ near: beside(line.near!.mark, sitesOf(line)[0]!), ...more })); };
  // Stalls in the evening and at night, tents by day, terraces and bikes under a clear sky.
  for (const [id, fit, not] of [
    ['night_stall.bungeo_price', [by(19), by(23), by(1)], [by(9), by(15), by(4)]],
    ['club_fair.cheer_loud', [by(11), by(16)], [by(20), by(7)]],
    ['cafe_patio.latte', [by(14)], [by(20), { ...by(14), clear: false }, { ...by(14), rain: 1 }]],
    ['bike.which', [by(14), by(20)], [by(3), { ...by(14), clear: false }, { ...by(14), rain: 0.5 }]],
    ['bike.weather', [by(14)], [by(20)]],
    ['subway.work', [by(8)], [by(14), by(19)]],
    ['subway.last', [by(23), by(0, 10)], [by(1), by(12)]],
    ['bus_shelter.rain', [{ ...by(14), rain: 0.5 }], [by(14)]],
    ['bus_shelter.branch_when', [by(14), by(23)], [by(3)]],
  ] as const) {
    for (const now of fit) assert.ok(ok(id, now), id + ' ' + JSON.stringify(now));
    for (const now of not) assert.ok(!ok(id, now), id + ' ' + JSON.stringify(now));
  }
});

test('30. the clocks: three minutes before and after the full hour, and their light at night', () => {
  const near = beside('clock', CLOCK_SITES[0]!.id), clock = LINES_V2.filter((l) => l.near?.mark === 'clock');
  for (const l of clock) assert.ok(l.chime || l.light === 'night', l.id);
  const heard = (clockMinutes: number, night: number): string[] => clock.filter((l) => fits(l, moment({ near, clockMinutes, night }))).map((l) => l.chime ?? 'night');
  assert.equal(CHIME_MIN, 3);
  for (const hour of [9, 15]) {
    for (const minute of [57, 58.5, 59.9]) assert.deepEqual([...new Set(heard(hour * 60 + minute, 0))], ['before'], String(minute));
    for (const minute of [0, 2, 3]) assert.deepEqual([...new Set(heard(hour * 60 + minute, 0))], ['after'], String(minute));
    for (const minute of [3.1, 30, 56.9]) assert.deepEqual(heard(hour * 60 + minute, 0), [], String(minute));
  }
  assert.ok(heard(23 * 60 + 58, 1).includes('before') && heard(1, 1).includes('after'), 'also around midnight');
  assert.ok(heard(20 * 60 + 30, 1).length >= 3);
});

test('31. in the street, people talk about each of the nine sights when they pass it, more often than about anything else', async () => {
  openPage();
  const total = { near: 0, all: 0 };
  for (const mark of LANDMARKS) {
    const site = LANDMARK_SITES[mark][0]!, r = await street({ gapS: [0.5, 0.6] }, [site.x, site.z + 9]);
    r.env.setClock(mark === 'night_stall' ? 20 * 60 : mark === 'clock' ? 21 * 60 + 1 : 14 * 60);
    for (let i = 0; i < 10; i++) r.person(6 + i, (i % 5) * 2 - 4);
    const heard = listen(r, 40).map((id) => LINES.find((l) => l.id === id)!);
    assert.ok(heard.some((l) => l.near?.mark === mark), mark);
    total.near += heard.filter((l) => l.near).length;
    total.all += heard.length;
    for (const l of heard) if (l.near) assert.ok(sitesOf(l).some((id) => { const s = LANDMARK_SITES[l.near!.mark].find((q) => q.id === id)!; return Math.hypot(s.x - site.x, s.z - site.z) < LANDMARK_RADIUS_M + FAR_M + 9; }), l.id);
    r.mod.dispose();
  }
  assert.ok(total.near / total.all > 0.4, total.near + ' of ' + total.all);
  // Away from all sights nobody mentions one.
  const r = await street({ gapS: [0.5, 0.6] }, [600, 900]);
  for (let i = 0; i < 10; i++) r.person(6 + i, (i % 5) * 2 - 4);
  const heard = listen(r, 40);
  assert.ok(heard.length > 5);
  for (const id of heard) assert.equal(LINES.find((l) => l.id === id)!.near, undefined, id);
});

test('32. now and then somebody knows the player, for what the save says and for nothing else', async () => {
  openPage();
  const heard = async (p: Record<string, number>, seconds = 400): Promise<{ about: Set<string>; share: number }> => {
    const r = await street({ gapS: [0.3, 0.4] });
    saved(r, progress(p));
    for (let i = 0; i < 24; i++) r.person(6 + (i % 11), (i % 7) * 1.6 - 4.8);
    const lines = listen(r, seconds).map((id) => LINES.find((l) => l.id === id)!), about = lines.filter((l) => l.deed);
    r.mod.dispose();
    return { about: new Set(about.map((l) => l.deed!)), share: about.length / lines.length };
  };
  const all = await heard(FULL);
  assert.ok(all.share > 0.03 && all.share < 0.2, 'sometimes: ' + all.share);
  for (const [deed, p] of [
    ['legend', { [CODEX_RANK_KEY]: CODEX_RANKS.length - 1 }],
    ['titled', { [CODEX_RANK_KEY]: CODEX_RANKS.length - 2 }],
    ['photo_all', Object.fromEntries(ANAM_12_LANDMARKS.map((l) => [photoStampKey(l.id), 1]))],
    ['speed_all', Object.fromEntries(SPEED_TRAPS.map((t) => [recordKey(t.id), t.starsKmh[2] * 10]))],
    ['quiz_all', { [SOLVED_KEY]: ALL_SOLVED }],
  ] as const) {
    assert.deepEqual([...(await heard(p)).about], [deed]);
    assert.ok(LINES_V2.filter((l) => l.deed === deed).length >= 3, deed);
  }
  // Nearly is not enough: a low title, eleven photos, a trap without its third star, nineteen questions.
  const nearly = {
    [CODEX_RANK_KEY]: 1, [SOLVED_KEY]: ALL_SOLVED - 1, ...Object.fromEntries(ANAM_12_LANDMARKS.slice(1).map((l) => [photoStampKey(l.id), 1])),
    ...Object.fromEntries(SPEED_TRAPS.map((t, i) => [recordKey(t.id), t.starsKmh[2] * 10 - (i === 0 ? 1 : 0)])),
  };
  assert.equal((await heard(nearly)).about.size, 0);
  assert.equal((await heard({})).about.size, 0);
});

test('33. the save is read at most every ten seconds, only when somebody speaks, and never written', async () => {
  openPage();
  assert.ok(DEEDS_EVERY_S >= 5);
  const r = await street({ gapS: [0.1, 0.2] }), looks: number[] = [];
  let now = 0;
  const count = saved(r, () => { looks.push(now); return progress(FULL)(); });
  r.run(20, (t) => { now = t; });
  assert.equal(count.reads, 0, 'nobody there');
  for (let i = 0; i < 24; i++) r.person(6 + (i % 11), (i % 7) * 1.6 - 4.8);
  r.run(120, (t) => { now = 20 + t; });
  assert.ok(count.reads >= 5 && count.reads <= 120 / DEEDS_EVERY_S + 1, String(count.reads));
  for (let i = 1; i < looks.length; i++) assert.ok(looks[i]! - looks[i - 1]! >= DEEDS_EVERY_S - 0.05, String(looks[i]! - looks[i - 1]!));
  assert.ok(r.system.stats().shown > count.reads);
  assert.equal(count.writes, 0);
  // Another game starts with another save, so it is read again. After dispose() nobody reads anything.
  const before = count.reads;
  r.mod.reset!(1);
  r.until(() => r.system.stats().shown === 1);
  assert.equal(count.reads, before + 1);
  r.mod.dispose();
  r.run(30);
  assert.equal(count.reads, before + 1);
});

test('34. a save that is damaged, missing or out of reach stops nobody from talking and makes nobody famous', async () => {
  openPage();
  const trap = new Proxy({}, { get: () => { throw new Error('broken'); }, ownKeys: () => { throw new Error('broken'); } });
  const answers: [string, () => unknown][] = [
    ['throws', () => { throw new Error('storage is locked'); }], ['corrupt', () => ({ status: 'corrupt' })], ['empty', () => ({ status: 'empty' })],
    ['nothing', () => undefined], ['no save', () => ({ status: 'ok' })], ['broken progress', progress(trap)],
    ...[null, undefined, 7, 'x', []].map((p): [string, () => unknown] => ['progress ' + String(p), progress(p)]),
    ...[NaN, Infinity, -1, '7', null, {}, 1e99, 6.5e9].map((v): [string, () => unknown] => ['values ' + String(v), progress(Object.fromEntries(Object.keys(FULL).filter((k) => !k.startsWith('speedtrap.') && !k.startsWith('photo12.')).map((k) => [k, v])))]),
    ...[NaN, Infinity, -1, '7', null, {}].map((v): [string, () => unknown] => ['records ' + String(v), progress(Object.fromEntries(Object.keys(FULL).map((k) => [k, v])))]),
  ];
  for (const [what, answer] of answers) {
    const r = await street({ gapS: [0.3, 0.4] });
    const count = saved(r, answer);
    for (let i = 0; i < 24; i++) r.person(6 + (i % 11), (i % 7) * 1.6 - 4.8);
    const heard = listen(r, 60);
    assert.ok(heard.length > 10 && count.reads > 0, what);
    for (const id of heard) assert.equal(LINES.find((l) => l.id === id)!.deed, undefined, what + ' ' + id);
    r.mod.dispose();
  }
});

test('35. driving past the sights searches neither the page nor the save, and the search for sights leaves no garbage', async () => {
  const site = CLOCK_SITES.find((s) => s.id === 'minju_plaza')!, page = openPage(), r = await street({}, [site.x, site.z + 9]), count = saved(r, progress(FULL));
  for (let i = 0; i < 8; i++) r.person(6 + i, (i % 5) * 2 - 4);
  const car = r.s.entities.spawn(EntityKind.Vehicle, { archetype: 'sedan', position: { x: site.x, y: 0, z: site.z + 9 }, velocity: { x: 0, y: 0, z: -14 } });
  r.set(r.me, (e) => { e.vehicle = car; });
  page.asked = 0;
  r.run(60);
  assert.deepEqual([page.asked, count.reads, r.system.stats().shown, r.system.stats().nextInS], [0, 0, 0, 0]);
  r.set(car, (e) => { e.velocity.z = 0; });
  r.until(() => r.system.bubbles().length === 1, 2);
  assert.equal(count.reads, 1);

  const out = nowhere();
  const search = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) landmarksNear((i % 900) - 750, (i % 1300) - 600, out); return process.memoryUsage().heapUsed - from; };
  search(50_000);
  // A single small object per search would already be megabytes. The best of a few rounds, because the compiler works beside it.
  const left = Math.min(...Array.from({ length: 5 }, () => Math.abs(search(200_000))));
  assert.ok(left < 200_000, left + ' bytes after 200000 searches');
});

test('36. beside the sights and with a known player, the same seed still tells the same story', async () => {
  openPage();
  const site = BOOTH_SITES.find((b) => b.id === 'band')!;
  const story = async (seed: number): Promise<string> => {
    const r = await street({ gapS: [0.5, 1] }, [site.x, site.z + 9]), before = r.random.digest();
    saved(r, progress(FULL));
    r.mod.reset!(seed);
    for (let i = 0; i < 20; i++) r.person(6 + (i % 11), (i % 5) * 2 - 4);
    const heard = listen(r, 120);
    assert.equal(r.random.digest(), before);
    assert.ok(heard.some((id) => id.startsWith('club_fair.')) && heard.some((id) => id.startsWith('known.')), heard.join(' '));
    r.mod.dispose();
    return heard.join('|');
  };
  assert.equal(await story(3), await story(3));
  assert.notEqual(await story(3), await story(4));
});

test('37. rain, late nights and the morning have new lines of their own', () => {
  const day = LINES_V2.filter((l) => !l.near && !l.deed), some = (more: Partial<BanterMoment>, wanted: (l: BanterLine) => boolean): number => day.filter((l) => wanted(l) && fits(l, moment(more))).length;
  assert.ok(some({ rain: 1, clockMinutes: 14 * 60 }, (l) => l.sky === 'rain') >= 4);
  assert.ok(some({ zone: 'central_plaza', night: 1, clockMinutes: 2 * 60 }, (l) => l.light === 'night') >= 5);
  assert.ok(some({ clockMinutes: 8 * 60 }, (l) => l.hours !== undefined) >= 2);
  assert.ok(!fits(v2('rain_buy'), moment({ rain: 1, umbrella: true })));
  assert.ok(!fits(v2('late_break'), moment({ zone: 'central_plaza', night: 1, clockMinutes: 2 * 60, student: false })));
  assert.ok(!fits(v2('autumn_photo'), moment({ clear: false })) && fits(v2('autumn_photo'), moment({ clear: true })));
});

// ---- the third set: history panels, buskers, cat shelters, delivery riders, food trucks, and what the player has finished there

import {
  DELIVERIES_FROM, famesOf, LINES_ALL, LINES_V3, noSpots, OVERLAYS, readReputation, RUN_STARS, SPOT_RADIUS_M, SPOT_SITES, SPOTS, spotsNear, stageAt, STREAK_FROM,
} from '../../src/actors/campus_banter/index.ts';
import type { CampusSpot, FameId, NearSpots, Stage } from '../../src/actors/campus_banter/index.ts';
import { BEST_STREAK_KEY, DELIVERY_ORDERS, DONE_KEY, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { ACE_TITLE, COMPLETE_KEY, COURSES, recordKey as runKey } from '../../src/gameplay/campus_running_club/catalog.ts';
import { ALL_TIPPED, BUSK_FROM_MIN, BUSK_TO_MIN, BUSKING_SITES, isPerforming, TIP_WON, TIPPED_KEY } from '../../src/places/campus_busking/sites.ts';
import { CATS } from '../../src/places/campus_cat_shelters/cats.ts';
import { ALL_FED, COMPLETE_TITLE as CAT_TITLE, FED_KEY, SHELTER_SITES as CAT_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { ALL_VISITED, BOOTH_COUNT, VISITED_KEY } from '../../src/places/campus_club_fair/sites.ts';
import { ALL_READ, HISTORY_SITES, READ_KEY as HISTORY_KEY } from '../../src/places/campus_history_walk/sites.ts';

const at3 = (mark: CampusSpot, site: string): NearSpots => ({ ...noSpots(), [mark]: site });
const v3 = (id: string): BanterLine => { const line = LINES_V3.find((l) => l.id === id); assert.ok(line, id); return line; };
const placesOf = (line: BanterLine): readonly string[] => line.spot!.sites ?? SPOT_SITES[line.spot!.mark].map((s) => s.id);
const ofSpot = (mark: CampusSpot): BanterLine[] => LINES_V3.filter((l) => l.spot?.mark === mark);
/** Every half hour, dry and wet, with the buskers as they are then. */
const ROUND_V3: readonly Partial<BanterMoment>[] = DAY_ROUND.map((now) => ({ ...now, stage: stageAt(now.clockMinutes!, { weather: now.rain ? 'rain' : 'clear', rain: now.rain ?? 0 }) }));

const RUNS = Object.fromEntries(COURSES.map((c) => [runKey(c.id), c.goldS * 10]));
/** The smallest save for every fame, and the fames that it brings. */
const FAME_SAVES: readonly (readonly [string, Readonly<Record<string, number>>, readonly FameId[]])[] = [
  ['six panels', { [HISTORY_KEY]: ALL_READ }, ['history_all']],
  ['three stages', { [TIPPED_KEY]: ALL_TIPPED }, ['busking_all']],
  ['five shelters', { [FED_KEY]: ALL_FED }, ['cats_all']],
  ['three deliveries', { [DONE_KEY]: 3, [BEST_STREAK_KEY]: 1 }, ['courier']],
  ['three in a row', { [DONE_KEY]: 3, [BEST_STREAK_KEY]: 3 }, ['courier', 'courier_streak']],
  ['six booths', { [VISITED_KEY]: ALL_VISITED }, ['fair_all']],
  ['nine stars', RUNS, ['running_ace']],
];
const FAMOUS: Readonly<Record<string, number>> = Object.assign({}, ...FAME_SAVES.map(([, p]) => p));
const FAMES = [...new Set(FAME_SAVES.flatMap(([, , fames]) => fames))];
const crowd = (r: Rig, n = 24): void => { for (let i = 0; i < n; i++) r.person(6 + (i % 11), (i % 7) * 1.6 - 4.8); };
const lineOf = (id: string): BanterLine => { const line = LINES_ALL.find((l) => l.id === id); assert.ok(line, id); return line; };
/** What is heard beside a place, by somebody who knows all three sets. */
async function heardAt(mark: CampusSpot, site: string, sky: (r: Rig) => void, seconds = 60): Promise<BanterLine[]> {
  const s = SPOT_SITES[mark].find((q) => q.id === site)!, r = await street({ gapS: [0.3, 0.4], edition: 3 }, [s.x, s.z + 9]);
  sky(r);
  crowd(r);
  const heard = listen(r, seconds).map(lineOf);
  r.mod.dispose();
  return heard;
}

test('38. the third set comes on top: the 221 lines before it are the same to the letter', () => {
  assert.equal(LINES.length, 221);
  // Numbers and the highest title of the codex belong to other modules, which may change them. Everything else is as it was written.
  const written = LINES.map((l) => ({ ...l, text: l.text.replaceAll(CODEX_RANKS.at(-1)!.title, '*').replace(/\d+(?:,\d+)*/g, '#') }));
  assert.equal(createHash('sha256').update(JSON.stringify(written)).digest('hex'), '0b53cfc7905160c1b5bd79d3d7cb69e7747b94e83c6e864ec8971aafbee81889');
  assert.ok(LINES_V3.length >= 75, String(LINES_V3.length));
  assert.deepEqual(LINES_ALL, [...LINES, ...LINES_V3]);
  for (const l of LINES) assert.ok(l.spot === undefined && l.stage === undefined && l.fame === undefined, l.id);
});

test('39. every new line is one short Korean line, said by nobody before, with every name and number filled in', () => {
  const plain = (text: string): string => text.replace(/[^가-힣0-9]/g, '');
  assert.equal(new Set(LINES_ALL.map((l) => l.text)).size, LINES_ALL.length);
  assert.equal(new Set(LINES_ALL.map((l) => plain(l.text))).size, LINES_ALL.length, 'also without spaces and signs');
  assert.equal(new Set(LINES_ALL.map((l) => l.id)).size, LINES_ALL.length);
  for (const { id, text } of LINES_V3) {
    assert.ok([...text].length <= 18 && MAX_LINE_LENGTH === 18, text + ' has ' + [...text].length + ' characters');
    assert.match(text, /^[가-힣0-9 ,.!?·]+$/, text);
    assert.doesNotMatch(text, / {2}|^ | $/, text);
    assert.doesNotMatch(id + text, /[{}$]|undefined|NaN|null|Infinity|\[object/, text);
    assert.ok(sizeOf(text, 16).width < 330, text);
  }
});

test('40. enough lines for every place and for every fame, and each has exactly one reason to be said', () => {
  for (const [mark, least] of [['history_walk', 12], ['campus_busking', 12], ['cat_shelters', 12], ['delivery_hubs', 10], ['food_trucks', 9]] as const) assert.ok(ofSpot(mark).length >= least, mark + ' ' + ofSpot(mark).length);
  assert.equal(SPOTS.length, 5);
  assert.ok(LINES_V3.filter((l) => l.spot).length >= 55);
  assert.ok(LINES_V3.filter((l) => l.fame).length >= 20);
  for (const fame of FAMES) assert.ok(LINES_V3.filter((l) => l.fame === fame).length >= 3, fame);
  for (const l of LINES_V3) assert.ok((l.spot === undefined) !== (l.fame === undefined) && !l.near && !l.deed, l.id);
});

test('41. the nineteen places are where their own modules put them, and count up to 22 m', () => {
  const at = (list: readonly { id: string; x: number; z: number }[]): (string | number)[][] => list.map((s) => [s.id, s.x, s.z]);
  assert.equal(SPOT_RADIUS_M, 22);
  for (const [mark, list, n] of [['history_walk', HISTORY_SITES, 6], ['campus_busking', BUSKING_SITES, 3], ['cat_shelters', CAT_SITES, 5], ['food_trucks', TRUCK_SITES, 2]] as const) {
    assert.deepEqual(at(SPOT_SITES[mark]), at(list), mark);
    assert.equal(list.length, n, mark);
  }
  assert.deepEqual(at(SPOT_SITES.delivery_hubs), PICKUP_HUBS.map((q) => [q.id, q.at[0], q.at[1]]));
  assert.equal(PICKUP_HUBS.length, 3);
  // No coordinate is copied into the file, and no key of the save either.
  for (const f of ['lines_v3.ts', 'fame.ts']) assert.doesNotMatch(read('src/actors/campus_banter/' + f), /-?\d+\.\d+|history\.read|busking\.tipped|catshelters\.|delivery\.|clubfair\.|runclub\./, f);

  const out = noSpots();
  for (const s of SPOTS.flatMap((mark) => SPOT_SITES[mark])) for (const [dx, dz] of [[0, 0], [7, -5], [SPOT_RADIUS_M, 0], [0, SPOT_RADIUS_M + 0.01], [-14, 14]] as const) {
    const x = s.x + dx, z = s.z + dz;
    assert.equal(spotsNear(x, z, out), out);
    for (const mark of SPOTS) {
      const gaps = SPOT_SITES[mark].map((q) => Math.hypot(q.x - x, q.z - z)), least = Math.min(...gaps), id = out[mark];
      if (least > SPOT_RADIUS_M + 1e-6) assert.equal(id, null, mark);
      else if (least < SPOT_RADIUS_M - 1e-6) assert.ok(id !== null && Math.abs(gaps[SPOT_SITES[mark].findIndex((q) => q.id === id)]! - least) < 1e-9, mark);
    }
  }
  assert.deepEqual(spotsNear(9000, 9000, out), noSpots(), 'what was near before is forgotten');
  for (const bad of BAD) for (const [x, z] of [[bad, 0], [0, bad]] as const) assert.deepEqual(spotsNear(x, z, out), noSpots());
});

test('42. a line is said beside its own places and nowhere else, and each can be heard at some hour', () => {
  for (const line of LINES_V3.filter((l) => l.spot)) {
    const { mark } = line.spot!, sites = placesOf(line);
    const heard = (spots: NearSpots | undefined): boolean => ROUND_V3.some((now) => fits(line, moment({ ...now, spots })));
    for (const id of sites) assert.ok(SPOT_SITES[mark].some((s) => s.id === id), line.id + ' ' + id);
    for (const site of SPOT_SITES[mark]) assert.equal(heard(at3(mark, site.id)), sites.includes(site.id), line.id + ' at ' + site.id);
    for (const other of SPOTS) if (other !== mark) assert.ok(!heard(at3(other, SPOT_SITES[other][0]!.id)), line.id + ' at ' + other);
    assert.ok(!heard(noSpots()) && !heard(undefined), line.id);
  }
  // Each of the nineteen places has several lines in the afternoon, for students and for others.
  for (const mark of SPOTS) for (const { id } of SPOT_SITES[mark]) for (const student of [true, false]) {
    const now = moment({ ...by(16), spots: at3(mark, id), stage: 'playing', student });
    assert.ok(LINES_V3.filter((l) => l.spot && fits(l, now)).length >= 5, id);
  }
});

test('43. the years on the lips of people are those on the panels', () => {
  for (const site of HISTORY_SITES) {
    const own = ofSpot('history_walk').filter((l) => l.spot!.sites?.includes(site.id));
    assert.ok(own.length >= 2, site.id);
    for (const l of own) assert.deepEqual(l.spot!.sites, [site.id]);
    // The four digits before 년 belong to this panel. The new wing of the hospital opened in 2023, as its card says.
    for (const l of own) for (const [, y] of l.text.matchAll(/(\d{4})년/g)) assert.ok(site.year.startsWith(y!) || (site.id === 'science_med_campus' && y === '2023'), l.text);
  }
  for (const [id, year] of [['boseong_start', '1905년'], ['hall_year', '1934년'], ['university_year', '1946년'], ['goyeonjeon_year', '1965년'], ['science_year', '2006년']] as const) assert.ok(v3('history_walk.' + id).text.includes(year), id);
  const stories = read('src/places/campus_history_walk/stories.ts');
  for (const fact of ['이용익', '현상윤', '화강석', '사적', '3,000여 명', '2023년']) assert.ok(stories.includes(fact), fact);
  assert.deepEqual(v3('history_walk.april_remember').spot!.sites, ['april18_1960']);
  assert.ok(v3('history_walk.tour').text.includes(HISTORY_SITES.length + '곳'));
});

test('44. the buskers are praised while they play, from 15:00 to 23:30 without rain, and missed while they rest', () => {
  const kinds = (clockMinutes: number, weather: 'clear' | 'cloudy' | 'rain', rain: number): (Stage | undefined)[] => {
    const now = moment({ clockMinutes, rain, night: clockMinutes > 18 * 60 ? 1 : 0, spots: at3('campus_busking', BUSKING_SITES[1]!.id), stage: stageAt(clockMinutes, { weather, rain }) });
    return [...new Set(ofSpot('campus_busking').filter((l) => fits(l, now)).map((l) => l.stage))];
  };
  assert.deepEqual([BUSK_FROM_MIN, BUSK_TO_MIN], [15 * 60, 23 * 60 + 30]);
  for (const clock of [BUSK_FROM_MIN, 19 * 60, BUSK_TO_MIN]) {
    assert.deepEqual(kinds(clock, 'clear', 0), ['playing'], String(clock));
    assert.deepEqual(kinds(clock, 'cloudy', 0.24), ['playing'], String(clock));
    assert.deepEqual(kinds(clock, 'rain', 1), ['resting'], String(clock));
    assert.deepEqual(kinds(clock, 'clear', 0.25), ['resting'], 'the last drops');
    // The buskers pack up with the first drops, before others speak of rain.
    assert.deepEqual(kinds(clock, 'rain', 0), ['resting'], 'the first drops');
  }
  for (const clock of [0, 9 * 60, BUSK_FROM_MIN - 1, BUSK_TO_MIN + 1]) for (const rain of [0, 1]) assert.deepEqual(kinds(clock, rain ? 'rain' : 'clear', rain), [], String(clock));
  // The same answer as the module that plays the music.
  for (let clock = 0; clock < 1440; clock += 15) for (const rain of [0, 0.2, 0.25, 1]) for (const weather of ['clear', 'rain'] as const) {
    assert.equal(stageAt(clock, { weather, rain }) === 'playing', isPerforming({ weather, rain, clockMinutes: clock }), [clock, rain, weather].join(' '));
  }
  for (const bad of BAD) assert.notEqual(stageAt(bad, { weather: 'clear', rain: 0 }), 'playing');
  assert.ok(ofSpot('campus_busking').filter((l) => l.stage === 'playing').length >= 8 && ofSpot('campus_busking').filter((l) => l.stage === 'resting').length >= 3);
  assert.ok(ofSpot('campus_busking').every((l) => l.stage !== undefined));
  assert.ok(v3('campus_busking.tip').text.includes(TIP_WON.toLocaleString('ko-KR') + '원'));
});

test('45. each cat is talked about at its own shelter, by its own name', () => {
  const names = CATS.map((c) => c.name);
  for (const site of CAT_SITES) {
    const own = ofSpot('cat_shelters').filter((l) => l.spot!.sites?.includes(site.id)), name = names[site.index]!;
    assert.ok(own.length >= 2, site.id);
    for (const l of own) {
      assert.deepEqual(l.spot!.sites, [site.id]);
      assert.ok(l.text.includes(name), l.text);
    }
  }
  for (const l of ofSpot('cat_shelters').filter((q) => !q.spot!.sites)) for (const name of names) assert.ok(!l.text.includes(name), l.text);
  assert.match(v3('cat_shelters.only_food').text, /사료만 줘야지/);
  assert.ok(v3('cat_shelters.count').text.includes(CAT_SITES.length + '곳'));
});

test('46. at the pickup places people wait for what is cooked there at that hour', () => {
  const orders = ofSpot('delivery_hubs').filter((l) => l.spot!.sites);
  assert.equal(new Set(orders.flatMap((l) => l.spot!.sites!)).size, PICKUP_HUBS.length, 'each of the three has its own');
  for (const l of orders) {
    const order = DELIVERY_ORDERS.find((o) => 'delivery_hubs.' + o.id === l.id);
    assert.ok(order, l.id);
    assert.deepEqual(l.spot!.sites, [order.hubId]);
    assert.deepEqual(l.hours, order.hours.map((q) => q * 60));
    // Every word of the menu that the line names stands in the order.
    assert.ok(order.menu.split(' ').filter((word) => l.text.includes(word)).length >= 2, l.text + ' for ' + order.menu);
  }
  const chicken = v3('delivery_hubs.anam_chicken'), spots = at3('delivery_hubs', 'hub_anam');
  for (const [clock, ok] of [[16, false], [18, true], [1, true], [3, false]] as const) assert.equal(fits(chicken, moment({ clockMinutes: clock * 60, spots })), ok, String(clock));
});

test('47. the queue at the food trucks stands from 11 to 21, and each truck has lines of its own', () => {
  for (const l of ofSpot('food_trucks')) for (const [clock, ok] of [[10 * 60 + 59, false], [11 * 60, true], [20 * 60 + 59, true], [21 * 60, false], [3 * 60, false]] as const) {
    assert.equal(fits(l, moment({ clockMinutes: clock, spots: at3('food_trucks', placesOf(l)[0]!) })), ok, l.id + ' ' + clock);
  }
  for (const [name, zone] of [['민광', 'minju_plaza'], ['하스', 'hana_square']] as const) {
    const own = ofSpot('food_trucks').filter((l) => l.text.includes(name));
    assert.ok(own.length > 0, name);
    for (const l of own) assert.deepEqual(l.spot!.sites, TRUCK_SITES.filter((s) => s.zone === zone).map((s) => s.id));
  }
  assert.ok(ofSpot('food_trucks').some((l) => l.text.includes('줄')) && ofSpot('food_trucks').some((l) => l.text.includes('냄새')));
});

test('48. every fame comes from its own keys in the save, and one step less is not enough', () => {
  for (const [what, p, fames] of FAME_SAVES) assert.deepEqual([...famesOf(p)].sort(), [...fames].sort(), what);
  assert.deepEqual([...famesOf(FAMOUS)].sort(), [...FAMES].sort());
  assert.deepEqual([DELIVERIES_FROM, STREAK_FROM, RUN_STARS], [3, 3, 9]);
  // Three in a row are known even when the number of all deliveries is lost.
  assert.deepEqual([...famesOf({ [BEST_STREAK_KEY]: 3 })], ['courier', 'courier_streak']);
  assert.ok(famesOf({ [DONE_KEY]: 250, [BEST_STREAK_KEY]: 40 }).has('courier_streak'));
  for (const [key, all] of [[HISTORY_KEY, ALL_READ], [TIPPED_KEY, ALL_TIPPED], [FED_KEY, ALL_FED], [VISITED_KEY, ALL_VISITED]] as const) {
    for (let bit = 1; bit <= all; bit <<= 1) assert.equal(famesOf({ [key]: all & ~bit }).size, 0, key + ' without ' + bit);
  }
  assert.equal(famesOf({ [DONE_KEY]: 2, [BEST_STREAK_KEY]: 2 }).size, 0);
  for (const c of COURSES) {
    assert.equal(famesOf({ ...RUNS, [runKey(c.id)]: c.goldS * 10 + 1 }).size, 0, c.id + ' a tenth too slow');
    assert.equal(famesOf(Object.fromEntries(Object.entries(RUNS).filter(([k]) => k !== runKey(c.id)))).size, 0, c.id + ' never run');
  }
  assert.equal(famesOf({ [COMPLETE_KEY]: 1 }).size, 0, 'the stars count, and they stand in the records');
});

test('49. damaged values in the save make nobody famous and stop nothing', () => {
  for (const bad of [NaN, Infinity, -Infinity, -1, -3, 0, '63', '3', '', null, undefined, true, {}, [], [63], 1e99, 2 ** 31, 2.5, -0]) {
    // 2 ** 31 deliveries are many, but a number that the game could have counted.
    const p = Object.fromEntries(Object.keys(FAMOUS).map((k) => [k, bad]));
    const expected = bad === 2 ** 31 ? ['courier', 'courier_streak'] : [];
    assert.deepEqual([...famesOf(p)], expected, String(bad));
  }
  for (const [key, all] of [[HISTORY_KEY, ALL_READ], [TIPPED_KEY, ALL_TIPPED], [FED_KEY, ALL_FED], [VISITED_KEY, ALL_VISITED]] as const) {
    for (const bad of [all + 1, all * 2 + 1, all + 0.5, -all]) assert.equal(famesOf({ [key]: bad }).size, 0, key + ' ' + bad);
  }
  for (const progress of [null, undefined, 7, 'x', [], NaN]) assert.equal(famesOf(progress).size, 0, String(progress));
  // One damaged value does not take the others with it.
  assert.deepEqual([...famesOf({ ...FAMOUS, [HISTORY_KEY]: NaN, [DONE_KEY]: '3', [BEST_STREAK_KEY]: -3 })].sort(), ['busking_all', 'cats_all', 'fair_all', 'running_ace']);
  const broken = new Proxy({}, { get: () => { throw new Error('broken'); } });
  for (const answer of [() => { throw new Error('locked'); }, () => undefined, () => ({ status: 'corrupt' }), () => ({ status: 'ok' }), () => ({ status: 'ok', save: { progress: broken } })]) {
    const known = readReputation({ read: answer } as unknown as Services['save']);
    assert.deepEqual([known.deeds.size, known.fames.size], [0, 0]);
  }
});

test('50. titles and counts in the lines about the player are those of the modules that give them', () => {
  assert.equal(v3('fame.cats_title').text, CAT_TITLE + '님이다!');
  assert.ok(ACE_TITLE.endsWith('러닝 크루 에이스') && v3('fame.running_title').text.includes('러닝 크루 에이스'));
  for (const [id, words] of [
    ['history_all', HISTORY_SITES.length + '곳'], ['busking_all', BUSKING_SITES.length + '곳'], ['cats_all', CAT_SITES.length + '곳'], ['fair_all', BOOTH_COUNT + '곳'],
    ['running_stars', COURSES.length * 3 + '개'], ['running_courses', COURSES.length + '개'], ['streak_who', STREAK_FROM + '연속'],
  ] as const) assert.ok(v3('fame.' + id).text.includes(words), id);
  for (const l of LINES_V3.filter((q) => q.fame)) {
    assert.ok(fits(l, moment({ fames: new Set([l.fame!]) })), l.id);
    assert.ok(!fits(l, moment({ fames: new Set(FAMES.filter((f) => f !== l.fame)) })) && !fits(l, moment()), l.id);
    // Whoever is only known for many deliveries never made three in a row.
    if (/연속|연달아/.test(l.text)) assert.equal(l.fame, 'courier_streak', l.text);
  }
});

test('51. in the street, people talk about each of the nineteen places when they pass it', async () => {
  openPage();
  let near = 0, all = 0;
  for (const mark of SPOTS) for (const { id, x, z } of SPOT_SITES[mark]) {
    const heard = await heardAt(mark, id, (r) => { r.env.setClock(16 * 60); r.env.setWeather('clear', 0); });
    assert.ok(heard.some((l) => l.spot?.mark === mark && placesOf(l).includes(id)), id);
    for (const l of heard) if (l.spot) assert.ok(placesOf(l).some((q) => { const s = SPOT_SITES[l.spot!.mark].find((p) => p.id === q)!; return Math.hypot(s.x - x, s.z - z) < SPOT_RADIUS_M + FAR_M + 9; }), l.id + ' at ' + id);
    near += heard.filter((l) => l.spot || l.near).length;
    all += heard.length;
  }
  assert.ok(near / all > 0.4 && near / all < 0.9, near + ' of ' + all);
  // Away from all of them nobody mentions one.
  const r = await street({ gapS: [0.3, 0.4], edition: 3 }, [600, 900]);
  crowd(r);
  const heard = listen(r, 60).map(lineOf);
  assert.ok(heard.length > 10 && heard.every((l) => l.spot === undefined && l.fame === undefined));
});

test('52. beside a stage in the street, rain turns applause into regret, and at noon nobody speaks of a concert', async () => {
  openPage();
  const stage = async (clock: number, rain: boolean): Promise<Set<Stage | undefined>> => {
    const heard = await heardAt('campus_busking', 'chamsari_corner', (r) => { r.env.setClock(clock); r.env.setWeather(rain ? 'rain' : 'clear', 0); }, 120);
    return new Set(heard.filter((l) => l.spot?.mark === 'campus_busking').map((l) => l.stage));
  };
  assert.deepEqual([...await stage(19 * 60, false)], ['playing']);
  assert.deepEqual([...await stage(19 * 60, true)], ['resting']);
  assert.deepEqual([...await stage(12 * 60, false)], []);
  assert.deepEqual([...await stage(12 * 60, true)], []);
});

test('53. now and then somebody knows what the player has finished, and nothing that is not in the save', async () => {
  openPage();
  const heard = async (p: Record<string, number>): Promise<{ about: FameId[]; share: number }> => {
    const r = await street({ gapS: [0.3, 0.4], edition: 3 });
    saved(r, progress(p));
    crowd(r);
    const lines = listen(r, 400).map(lineOf), about = lines.filter((l) => l.fame);
    r.mod.dispose();
    return { about: [...new Set(about.map((l) => l.fame!))].sort(), share: about.length / lines.length };
  };
  const all = await heard(FAMOUS);
  assert.ok(all.share > 0.03 && all.share < 0.2, 'sometimes: ' + all.share);
  for (const [what, p, fames] of FAME_SAVES) {
    const one = await heard(p);
    assert.ok(one.about.length > 0 && one.about.every((f) => fames.includes(f)), what + ': ' + one.about.join(' '));
    assert.ok(one.share < 0.2, what);
  }
  assert.deepEqual((await heard({})).about, []);
});

test('54. deeds and fames come out of one look at the save, at most every ten seconds, and nothing is written', async () => {
  openPage();
  const r = await street({ gapS: [0.1, 0.2], edition: 3 }), looks: number[] = [];
  let now = 0;
  const count = saved(r, () => { looks.push(now); return progress({ ...FULL, ...FAMOUS })(); });
  r.run(20, (t) => { now = t; });
  assert.equal(count.reads, 0, 'nobody there');
  crowd(r);
  const heard: string[] = [];
  let shown = 0;
  r.run(300, (t) => { now = 20 + t; if (r.system.stats().shown !== shown) { shown = r.system.stats().shown; heard.push(r.system.bubbles().at(-1)!.lineId); } });
  assert.ok(heard.some((id) => id.startsWith('known.')) && heard.some((id) => id.startsWith('fame.')), 'both are told');
  assert.ok(count.reads >= 10 && count.reads <= 300 / DEEDS_EVERY_S + 1, String(count.reads));
  for (let i = 1; i < looks.length; i++) assert.ok(looks[i]! - looks[i - 1]! >= DEEDS_EVERY_S - 0.05, String(looks[i]! - looks[i - 1]!));
  assert.equal(count.writes, 0);
  // Something finished in the meantime is known after the next look, and forgotten with the next game.
  const later = await street({ gapS: [0.1, 0.2], edition: 3 });
  let done: Record<string, number> = {};
  saved(later, () => progress(done)());
  crowd(later);
  assert.ok(listen(later, 60).every((id) => !lineOf(id).fame));
  done = { [HISTORY_KEY]: ALL_READ };
  assert.ok(listen(later, 200).some((id) => lineOf(id).fame === 'history_all'));
  done = {};
  later.mod.reset!(1);
  assert.ok(listen(later, 60).every((id) => !lineOf(id).fame));
});

test('55. the game itself starts with all three sets, while callers of the second one hear nothing new', async () => {
  openPage();
  const { x, z } = TRUCK_SITES[0]!;
  const heard = async (own: boolean): Promise<string[]> => {
    const r = await street({}, [x, z + 9]);
    saved(r, progress(FAMOUS));
    if (own) { r.mod = createModule(r.s) as Rig['mod']; await r.mod.init(); r.system = campusBanterOf(r.s)!; }
    r.env.setClock(16 * 60);
    crowd(r);
    const out: string[] = [];
    let shown = 0;
    for (let t = 0; t < 400; t += DT) {
      r.mod.frame!.ui!({ frameDt: DT, alpha: 1, tick: 1 });
      if (r.system.stats().shown !== shown) { shown = r.system.stats().shown; out.push(r.system.bubbles().at(-1)!.lineId); }
    }
    r.mod.dispose();
    return out;
  };
  const game = (await heard(true)).map(lineOf), before = await heard(false);
  assert.ok(game.some((l) => l.spot) && game.some((l) => l.fame) && game.some((l) => LINES.includes(l)), 'the game');
  assert.ok(before.length > 30 && before.every((id) => LINES.some((l) => l.id === id)), 'the second set alone');
  assert.match(read('src/app/modules.ts'), /createModule as campusBanter \} from '\.\.\/actors\/campus_banter\/module\.ts'/);
});

test('56. running or driving past the new places searches neither the page nor the save, and the search for them leaves no garbage', async () => {
  const page = openPage(), site = SPOT_SITES.food_trucks[0]!, r = await street({ edition: 3 }, [site.x, site.z + 9]), count = saved(r, progress(FAMOUS));
  crowd(r);
  r.env.setClock(16 * 60);
  for (const speed of [7, 14]) {
    r.set(r.me, (e) => { e.velocity.z = -speed; });
    page.asked = 0;
    r.run(60);
    assert.deepEqual([page.asked, count.reads, r.system.stats().shown, r.system.stats().nextInS], [0, 0, 0, 0], String(speed));
  }
  r.set(r.me, (e) => { e.velocity.z = 0; });
  r.until(() => r.system.bubbles().length === 1, 2);
  assert.equal(count.reads, 1);
  assert.ok(page.asked > 0);

  const out = noSpots();
  const search = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) spotsNear((i % 900) - 750, (i % 1300) - 600, out); return process.memoryUsage().heapUsed - from; };
  search(50_000);
  const left = Math.min(...Array.from({ length: 5 }, () => Math.abs(search(200_000))));
  assert.ok(left < 200_000, left + ' bytes after 200000 searches');
});

test('57. without a bubble, a frame of a player on the move leaves nothing behind in the memory', async () => {
  openPage();
  const r = await street({ edition: 3 }), life = createStreetLife(r.s, { headless: true });
  await life.init();
  crowd(r, 6);
  // Somebody has spoken, so that a rest is counted down as well.
  r.until(() => r.system.bubbles().length === 1);
  r.set(r.me, (e) => { e.velocity.x = 7; });
  r.until(() => r.system.bubbles().length === 0, 5);
  const { frame } = r.mod, still = { frameDt: 1e-6, alpha: 1, tick: 1 }, clock = performance.now;
  // Reading the clock makes a number in Node. It serves stats() alone and is not what is measured here.
  performance.now = () => 1.5;
  try {
    const frames = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) frame!.ui!(still); return process.memoryUsage().heapUsed - from; };
    frames(100_000);
    const each = Math.min(...Array.from({ length: 6 }, () => Math.abs(frames(100_000)))) / 100_000;
    assert.ok(r.system.stats().coolingDown > 0 && r.system.bubbles().length === 0);
    assert.ok(each < 2, each + ' bytes in a frame');
  } finally {
    performance.now = clock;
    life.dispose();
  }
});

test('58. with all three sets, the same seed still tells the same story and the random numbers of the game stay untouched', async () => {
  openPage();
  const story = async (seed: number): Promise<string> => {
    const { x, z } = SPOT_SITES.cat_shelters[3]!, r = await street({ gapS: [0.5, 1], edition: 3 }, [x, z + 9]), before = r.random.digest();
    saved(r, progress({ ...FULL, ...FAMOUS }));
    r.mod.reset!(seed);
    crowd(r);
    const heard = listen(r, 200);
    assert.equal(r.random.digest(), before);
    assert.ok(heard.some((id) => id.startsWith('cat_shelters.')) && heard.some((id) => id.startsWith('fame.')), heard.join(' '));
    r.mod.dispose();
    return heard.join('|');
  };
  assert.equal(await story(3), await story(3));
  assert.notEqual(await story(3), await story(4));
});

test('59. gives way to the cards of boards, booths, panels and shelters, and never to its own bubbles', () => {
  const list = OVERLAYS.split(', ');
  assert.equal(new Set(list).size, list.length);
  assert.ok(list.every((q) => q.trim() === q && q.length > 1));
  for (const [selector, dir, root, card] of [
    ['.cb-root .cb-card', 'campus_boards', 'cb-root', 'cb-card'], ['.cf-root .cf-card', 'campus_club_fair', 'cf-root', 'cf-card'], ['.hw-root .hw-card', 'campus_history_walk', 'hw-root', 'hw-card'],
    ['.cs-root:not([hidden])', 'campus_cat_shelters', 'cs-root ccs-root', 'cs-card ccs-card'],
  ] as const) {
    assert.ok(list.includes(selector), selector);
    const source = read('src/places/' + dir + '/card.ts');
    assert.ok(source.includes("'" + root + "'") && source.includes("'" + card + "'"), dir);
  }
  // The root of campus_boards has the same name as the one of this module, so the name alone must not count.
  assert.ok(!list.includes('.cb-root') && !list.some((q) => q.includes('.cb-line')));
  assert.doesNotMatch(read('src/actors/campus_banter/view.ts'), /'cb-card'/);
});

test('60. the look of a bubble stays off the paragraphs of a notice, which have the same class', async () => {
  const board = read('src/places/campus_boards/card.ts');
  assert.ok(board.includes("el('p', 'cb-line', line)"), 'the reason for this test');
  const about = CAMPUS_BANTER_CSS.trim().split('\n').filter((rule) => rule.includes('.cb-line'));
  assert.equal(about.length, 2);
  for (const rule of about) assert.ok(rule.startsWith(':where(.cb-root) > .cb-line'), rule);
  // The bubbles themselves hang right below their root.
  const page = openPage(), r = await street({ edition: 3 });
  r.person(9);
  r.until(() => r.system.bubbles().length === 1);
  assert.equal(page.lines()[0]!.parent!.className, 'cb-root');
});

test('61. the picker with all lines: places before weather and night, and nothing twice in a row', () => {
  let a = 1;
  const rng = (): number => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  const share = (now: BanterMoment, wanted: (l: BanterLine) => boolean): number => {
    let n = 0;
    for (let i = 0; i < 600; i++) { const line = new LinePicker(rng, LINES_ALL).pick(now)!; assert.ok(fits(line, now)); if (wanted(line)) n++; }
    return n / 600;
  };
  const beside = moment({ ...by(19), spots: at3('campus_busking', 'minju_square'), stage: 'playing', fames: new Set(FAMES) });
  assert.ok(share(beside, (l) => l.spot !== undefined) > 0.45);
  const famous = share(beside, (l) => l.fame !== undefined);
  assert.ok(famous > 0.05 && famous < 0.16, String(famous));
  assert.equal(share({ ...beside, fames: new Set() }, (l) => l.fame !== undefined), 0);
  const picker = new LinePicker(rng, LINES_ALL), order: string[] = [];
  for (let i = 0; i < 80; i++) { const line = picker.pick(beside)!; order.push(line.id); picker.remember(line); }
  for (let i = 12; i < order.length; i++) assert.ok(!order.slice(i - 12, i).includes(order[i]!), order[i] + ' came back too soon');
  // Without a list it knows the first two sets, as before.
  for (let i = 0; i < 300; i++) assert.ok(LINES.includes(new LinePicker(rng).pick(beside)!));
});

// ---- the fourth set: night lanterns, sports grounds, drift zones, kiosks, stone lanterns and payphones, and the newer collections

import { LINES_ALL_V4, LINES_V4, noSpotsV4, SPOT_SITES_V4, SPOTS_V4, spotsNearV4 } from '../../src/actors/campus_banter/index.ts';
import type { CampusSpotV4, NearSpotsV4 } from '../../src/actors/campus_banter/index.ts';
import {
  COMPLETE_KEY as DRIFT_BONUS_KEY, COMPLETE_TITLE as DRIFT_TITLE, DRIFT_ZONES, recordKey as driftKey, TOTAL_STARS as DRIFT_STARS,
} from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { ALL_FOUND, COMPLETE_TITLE as TIGER_TITLE, FOUND_KEY, TIGER_TOTAL } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { MILESTONES as QUIZ_MILESTONES } from '../../src/gameplay/campus_quiz/catalog.ts';
import { LANTERN_SPANS } from '../../src/places/anam_night_lanterns/sites.ts';
import { KIOSK_SITES, LANTERN_SITES, PAYPHONE_SITES, RECYCLING_SITES } from '../../src/places/anam_v4_props_b2/sites.ts';
import { PROP_SITES as SPORTS_SITES } from '../../src/places/campus_sports_craft/sites.ts';

const at4 = (mark: CampusSpotV4, site: string): NearSpotsV4 => ({ ...noSpotsV4(), [mark]: site });
const v4 = (id: string): BanterLine => { const line = LINES_V4.find((l) => l.id === id); assert.ok(line, id); return line; };
const ofSpotV4 = (mark: CampusSpotV4): BanterLine[] => LINES_V4.filter((l) => l.spotV4?.mark === mark);
const placesOfV4 = (line: BanterLine): readonly string[] => line.spotV4!.sites ?? [...new Set(SPOT_SITES_V4[line.spotV4!.mark].map((s) => s.id))];
const lineOfV4 = (id: string): BanterLine => { const line = LINES_ALL_V4.find((l) => l.id === id); assert.ok(line, id); return line; };

/** Three stars in every drift zone, and not one point more. */
const DRIFTS = Object.fromEntries(DRIFT_ZONES.map((q) => [driftKey(q.id), q.goals[2]]));
/** The smallest save for every fame of the fourth set. */
const FAME_SAVES_V4: readonly (readonly [string, Readonly<Record<string, number>>, FameId])[] = [
  ['one tiger', { [FOUND_KEY]: 1 }, 'tiger_found'],
  ['ten tigers', { [FOUND_KEY]: ALL_FOUND }, 'tiger_all'],
  ['one star', { [driftKey(DRIFT_ZONES[0]!.id)]: DRIFT_ZONES[0]!.goals[0] }, 'drift_first'],
  ['twelve stars', DRIFTS, 'drift_king'],
  ['thirty questions', { [SOLVED_KEY]: ALL_SOLVED }, 'quiz_full'],
  ['the highest title', { [CODEX_RANK_KEY]: CODEX_RANKS.length - 1 }, 'codex_top'],
];
const FAMES_V4 = FAME_SAVES_V4.map(([, , fame]) => fame);
const FAMOUS_V4: Readonly<Record<string, number>> = { [FOUND_KEY]: ALL_FOUND, ...DRIFTS, [SOLVED_KEY]: ALL_SOLVED, [CODEX_RANK_KEY]: CODEX_RANKS.length - 1 };

/** What is heard nine metres before a point, by somebody who knows all four sets. */
async function heardAtV4(at: { readonly x: number; readonly z: number }, clock: number, rain = false, seconds = 60): Promise<BanterLine[]> {
  const r = await street({ gapS: [0.3, 0.4], edition: 4 }, [at.x, at.z + 9]);
  r.env.setClock(clock);
  r.env.setWeather(rain ? 'rain' : 'clear', 0);
  crowd(r);
  const heard = listen(r, seconds).map(lineOfV4);
  r.mod.dispose();
  return heard;
}

test('62. the fourth set comes on top: the 321 lines before it are the same to the letter', () => {
  assert.deepEqual([LINES_V1.length, LINES_V2.length, LINES_V3.length, LINES_ALL.length], [90, 131, 100, 321]);
  // Test 38 holds the first two sets. As there, numbers, titles and menus belong to other modules, which may change them.
  const names = [CAT_TITLE, ...DELIVERY_ORDERS.map((o) => o.menu)];
  const written = LINES_V3.map((l) => ({ ...l, text: names.reduce((text, name) => text.replaceAll(name, '*'), l.text).replace(/\d+(?:,\d+)*/g, '#') }));
  assert.equal(createHash('sha256').update(JSON.stringify(written)).digest('hex'), '38d5930e527d5cc6c31f66958b5d57aa04252ca257b5f0abab236eefa05b3d43');
  assert.ok(LINES_V4.length >= 90 && LINES_ALL_V4.length >= 411, LINES_V4.length + ' of ' + LINES_ALL_V4.length);
  assert.deepEqual(LINES_ALL_V4, [...LINES_ALL, ...LINES_V4]);
  for (const l of LINES_ALL) assert.ok(l.spotV4 === undefined && !FAMES_V4.includes(l.fame!), l.id);
});

test('63. every line of the fourth set is one Korean line of at most 18 characters that nobody said before', () => {
  const plain = (text: string): string => text.replace(/[^가-힣0-9A-Z]/g, '');
  assert.equal(new Set(LINES_ALL_V4.map((l) => l.text)).size, LINES_ALL_V4.length);
  assert.equal(new Set(LINES_ALL_V4.map((l) => plain(l.text))).size, LINES_ALL_V4.length, 'also without spaces and signs');
  assert.equal(new Set(LINES_ALL_V4.map((l) => l.id)).size, LINES_ALL_V4.length);
  assert.equal(MAX_LINE_LENGTH, 18);
  for (const { id, text } of LINES_V4) {
    assert.ok([...text].length <= 18, text + ' has ' + [...text].length + ' characters');
    // The name of one drift zone has a Latin letter.
    assert.match(text.replace('S커브', '커브'), /^[가-힣0-9 ,.!?]+$/, text);
    assert.doesNotMatch(text, / {2}|^ | $/, text);
    assert.doesNotMatch(id + text, /[{}$]|undefined|NaN|null|Infinity|\[object/, text);
    assert.ok(sizeOf(text, 16).width < 330, text);
  }
});

test('64. fourteen lines for every new place, twenty about the player, fourteen for every day, each with one reason to be said', () => {
  assert.deepEqual([...SPOTS_V4], ['night_lanterns', 'sports_courts', 'drift_zones', 'v4_street_props']);
  for (const mark of SPOTS_V4) assert.ok(ofSpotV4(mark).length >= 14, mark + ' ' + ofSpotV4(mark).length);
  assert.ok(LINES_V4.filter((l) => l.fame).length >= 20);
  for (const fame of FAMES_V4) assert.ok(LINES_V4.filter((l) => l.fame === fame).length >= 4, fame);
  assert.ok(LINES_V4.filter((l) => l.fame).every((l) => FAMES_V4.includes(l.fame!)));
  const day = LINES_V4.filter((l) => !l.spotV4 && !l.fame);
  assert.ok(day.length >= 14, String(day.length));
  for (const l of day) {
    assert.ok(l.hours || l.light || l.sky === 'rain', l.id + ' belongs to an hour, to the dark or to the rain');
    assert.ok(DAY_ROUND.some((now) => fits(l, moment({ ...now, zone: l.at?.[0] ?? 'anam' }))), l.id + ' is never heard');
  }
  assert.ok(day.filter((l) => l.sky === 'rain').length >= 4 && day.filter((l) => l.light === 'night').length >= 4 && day.filter((l) => l.hours).length >= 8);
  for (const l of LINES_V4) assert.ok(!(l.spotV4 && l.fame) && !l.near && !l.deed && !l.spot && !l.stage && !l.chime, l.id);
});

test('65. the new places are where their own modules put them, and count up to 22 m', () => {
  const at = (list: readonly { id: string; x: number; z: number }[]): (string | number)[][] => list.map((s) => [s.id, s.x, s.z]);
  assert.deepEqual(at(SPOT_SITES_V4.night_lanterns), LANTERN_SPANS.map((s) => [s.id, (s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]));
  assert.deepEqual(at(SPOT_SITES_V4.sports_courts), at(SPORTS_SITES));
  assert.deepEqual(at(SPOT_SITES_V4.drift_zones), DRIFT_ZONES.flatMap((q) => [q.points[0]!, q.points.at(-1)!].map(([x, z]) => [q.id, x, z])));
  assert.deepEqual(at(SPOT_SITES_V4.v4_street_props), at([...KIOSK_SITES, ...LANTERN_SITES, ...PAYPHONE_SITES]));
  assert.deepEqual(SPOTS_V4.map((mark) => SPOT_SITES_V4[mark].length), [12, 16, 8, 13]);
  // Neither a coordinate nor a key of the save is copied.
  for (const f of ['lines_v4.ts', 'fame.ts']) assert.doesNotMatch(read('src/actors/campus_banter/' + f), /-?\d+\.\d+|tigers\.found|driftzone\.|quiz\.solved|codex\.rank/, f);

  const out = noSpotsV4();
  for (const s of SPOTS_V4.flatMap((mark) => SPOT_SITES_V4[mark])) for (const [dx, dz] of [[0, 0], [7, -5], [SPOT_RADIUS_M, 0], [0, SPOT_RADIUS_M + 0.01], [-14, 14], [15, 17]] as const) {
    const x = s.x + dx, z = s.z + dz;
    assert.equal(spotsNearV4(x, z, out), out);
    for (const mark of SPOTS_V4) {
      const sites = SPOT_SITES_V4[mark], gaps = sites.map((q) => Math.hypot(q.x - x, q.z - z)), least = Math.min(...gaps), id = out[mark];
      if (least > 22 + 1e-6) assert.equal(id, null, mark);
      else if (least < 22 - 1e-6) assert.ok(sites.some((q, i) => q.id === id && Math.abs(gaps[i]! - least) < 1e-9), mark);
    }
  }
  assert.deepEqual(spotsNearV4(9000, 9000, out), noSpotsV4(), 'what was near before is forgotten');
  for (const bad of BAD) for (const [x, z] of [[bad, 0], [0, bad]] as const) assert.deepEqual(spotsNearV4(x, z, out), noSpotsV4());
});

test('66. a line of the fourth set is said beside its own places and nowhere else, and each can be heard at some hour', () => {
  for (const line of LINES_V4.filter((l) => l.spotV4)) {
    const { mark } = line.spotV4!, sites = placesOfV4(line);
    const heard = (spotsV4: NearSpotsV4 | undefined): boolean => DAY_ROUND.some((now) => fits(line, moment({ ...now, spotsV4 })));
    for (const id of sites) assert.ok(SPOT_SITES_V4[mark].some((s) => s.id === id), line.id + ' ' + id);
    for (const site of SPOT_SITES_V4[mark]) assert.equal(heard(at4(mark, site.id)), sites.includes(site.id), line.id + ' at ' + site.id);
    for (const other of SPOTS_V4) if (other !== mark) assert.ok(!heard(at4(other, SPOT_SITES_V4[other][0]!.id)), line.id + ' at ' + other);
    assert.ok(!heard(noSpotsV4()) && !heard(undefined), line.id);
  }
  // Every place has several lines on a dry evening, for students and for others.
  for (const mark of SPOTS_V4) for (const { id } of SPOT_SITES_V4[mark]) for (const student of [true, false]) {
    const now = moment({ ...by(20), spotsV4: at4(mark, id), student });
    assert.ok(LINES_V4.filter((l) => l.spotV4 && fits(l, now)).length >= 4, id);
  }
});

test('67. nobody speaks of the night lanterns by day or in the rain', () => {
  const lanterns = ofSpotV4('night_lanterns');
  const heard = (night: number, rain: number, clockMinutes = 20 * 60): number => {
    let most = 0;
    for (const { id } of LANTERN_SPANS) most = Math.max(most, lanterns.filter((l) => fits(l, moment({ clockMinutes, night, rain, clear: true, spotsV4: at4('night_lanterns', id) }))).length);
    return most;
  };
  for (const l of lanterns) assert.deepEqual([l.light, l.sky], ['night', 'dry'], l.id);
  assert.ok(heard(1, 0) >= 9 && heard(0.55, 0.24) >= 9);
  assert.equal(heard(0.54, 0), 0, 'before dark');
  assert.equal(heard(1, 0.25), 0, 'the first drops');
  for (let clock = 0; clock < 1440; clock += 30) for (const [night, rain] of [[0, 0], [0, 1], [1, 1]] as const) assert.equal(heard(night, rain, clock), 0, [clock, night, rain].join(' '));
  // Each street speaks of its own strings.
  for (const [word, district] of [['참살이길', 'chamsari'], ['법후', 'beophu'], ['고대앞', 'godae_ap'], ['안암역', 'godae_ap']] as const) {
    const own = lanterns.filter((l) => l.text.includes(word));
    assert.ok(own.length > 0, word);
    for (const l of own) assert.deepEqual(l.spotV4!.sites, LANTERN_SPANS.filter((s) => s.district === district).map((s) => s.id), l.text);
  }
});

test('68. sports grounds, drift zones and street props are named where they are', () => {
  const named = (mark: CampusSpotV4, word: RegExp, sites: readonly { readonly id: string }[], inside = false): void => {
    const own = ofSpotV4(mark).filter((l) => word.test(l.text)), ids = sites.map((s) => s.id);
    assert.ok(own.length > 0 && ids.length > 0, String(word));
    for (const l of own) if (inside) assert.ok(l.spotV4!.sites!.every((id) => ids.includes(id)), l.text); else assert.deepEqual(l.spotV4!.sites, ids, l.text);
  };
  for (const [word, zone] of [[/녹지|골대|골키퍼|배너/, 'nokji_field'], [/화정|농구/, 'hwajeong_gym'], [/애기능|계단/, 'aegineung']] as const) named('sports_courts', word, SPORTS_SITES.filter((s) => s.zone === zone));
  named('sports_courts', /턱걸이|평행봉/, SPORTS_SITES.filter((s) => s.kind === 'pullup_bars' || s.kind === 'parallel_bars'));
  named('sports_courts', /보관함/, SPORTS_SITES.filter((s) => s.kind === 'court_set'));
  for (const l of ofSpotV4('sports_courts')) assert.equal(fits(l, moment({ rain: 1, spotsV4: at4('sports_courts', placesOfV4(l)[0]!) })), l.id === 'sports_courts.rain', l.text);

  for (const zone of DRIFT_ZONES) {
    const own = ofSpotV4('drift_zones').filter((l) => l.spotV4!.sites?.includes(zone.id));
    assert.ok(own.length >= 2 && own.some((l) => l.text.startsWith(zone.name + ' ')), zone.name);
    for (const l of own) assert.deepEqual(l.spotV4!.sites, [zone.id], l.text);
  }
  assert.ok(v4('drift_zones.stars').text.includes(DRIFT_ZONES.length + '곳') && v4('drift_zones.stars').text.includes(DRIFT_STARS + '개'));

  named('v4_street_props', /커피/, KIOSK_SITES, true);
  named('v4_street_props', /석등/, LANTERN_SITES, true);
  named('v4_street_props', /공중전화|동전|번호/, PAYPHONE_SITES, true);
  for (const [word, sites, zone] of [
    ['참살이길', KIOSK_SITES, 'chamsari'], ['과도', KIOSK_SITES, 'science_library'], ['고려대역 나오면', KIOSK_SITES, 'korea_univ_station'], ['본관', LANTERN_SITES, 'main_hall'], ['인촌', LANTERN_SITES, 'inchon_hall'],
    ['계단 위', LANTERN_SITES, 'central_plaza_top'], ['안암역', PAYPHONE_SITES, 'anam_station'], ['고려대역 공중전화', PAYPHONE_SITES, 'korea_univ_station'], ['병원', PAYPHONE_SITES, 'anam_hospital'], ['법후', PAYPHONE_SITES, 'beophu'],
  ] as const) named('v4_street_props', new RegExp(word), sites.filter((s) => s.zone === zone));
  assert.ok(v4('v4_street_props.lantern_count').text.includes(LANTERN_SITES.length + '개'));
  for (const { id } of RECYCLING_SITES) assert.ok(ofSpotV4('v4_street_props').every((l) => !placesOfV4(l).includes(id)), id);
  for (const l of ofSpotV4('v4_street_props').filter((q) => q.text.includes('커피'))) assert.ok(!fits(l, moment({ clockMinutes: 3 * 60, spotsV4: at4('v4_street_props', placesOfV4(l)[0]!), rain: l.sky === 'rain' ? 1 : 0 })), l.text);
});

test('69. every fame of the fourth set comes from its own key in the save, and one step less is not enough', () => {
  for (const [what, p, fame] of FAME_SAVES_V4) assert.deepEqual([...famesOf(p)], [fame], what);
  assert.deepEqual([...famesOf(FAMOUS_V4)].sort(), ['codex_top', 'drift_king', 'quiz_full', 'tiger_all']);
  assert.deepEqual([...famesOf({ ...FAMOUS, ...FAMOUS_V4 })].sort(), [...FAMES, 'codex_top', 'drift_king', 'quiz_full', 'tiger_all'].sort());
  for (let i = 0; i < TIGER_TOTAL; i++) {
    assert.deepEqual([...famesOf({ [FOUND_KEY]: 2 ** i })], ['tiger_found']);
    assert.deepEqual([...famesOf({ [FOUND_KEY]: ALL_FOUND - 2 ** i })], ['tiger_found'], 'without tiger ' + i);
  }
  for (const q of DRIFT_ZONES) {
    const key = driftKey(q.id);
    assert.deepEqual([...famesOf({ [key]: q.goals[0] })], ['drift_first'], q.id);
    assert.equal(famesOf({ [key]: q.goals[0] - 1 }).size, 0, q.id + ' without a star');
    assert.deepEqual([...famesOf({ ...DRIFTS, [key]: q.goals[2] - 1 })], ['drift_first'], q.id + ' a point short');
  }
  assert.equal(famesOf({ [DRIFT_BONUS_KEY]: 1 }).size, 0, 'the stars count, and they stand in the records');
  for (let i = 0; i < QUESTION_COUNT; i++) assert.equal(famesOf({ [SOLVED_KEY]: ALL_SOLVED - 2 ** i }).size, 0, 'without question ' + i);
  for (let rank = 0; rank < CODEX_RANKS.length - 1; rank++) assert.equal(famesOf({ [CODEX_RANK_KEY]: rank }).size, 0, CODEX_RANKS[rank]!.title);
});

test('70. damaged values under the new keys make nobody famous and take nothing else with them', () => {
  const keys = Object.keys(FAMOUS_V4);
  for (const bad of [NaN, Infinity, -Infinity, -1, 0, -0, '1', '1023', '9', '', null, undefined, true, {}, [], [1023], 1e99, 2 ** 60, 0.5]) {
    assert.equal(famesOf(Object.fromEntries(keys.map((k) => [k, bad]))).size, 0, String(bad));
    assert.deepEqual([...famesOf({ ...Object.fromEntries(keys.map((k) => [k, bad])), [HISTORY_KEY]: ALL_READ })], ['history_all'], String(bad));
  }
  for (const [key, all] of [[FOUND_KEY, ALL_FOUND], [SOLVED_KEY, ALL_SOLVED], [CODEX_RANK_KEY, CODEX_RANKS.length - 1]] as const) {
    for (const bad of [all + 1, all * 2 + 1, all + 0.5, all - 0.5, -all, String(all)]) assert.equal(famesOf({ [key]: bad }).size, 0, key + ' ' + bad);
  }
  // One broken record costs its three stars and leaves the others.
  for (const q of DRIFT_ZONES) for (const bad of [NaN, '9999', q.goals[2] + 0.5, -q.goals[2], null]) assert.deepEqual([...famesOf({ ...DRIFTS, [driftKey(q.id)]: bad })], ['drift_first'], q.id + ' ' + bad);
  assert.deepEqual([...famesOf({ ...FAMOUS_V4, [FOUND_KEY]: 'x', [SOLVED_KEY]: NaN })].sort(), ['codex_top', 'drift_king']);
});

test('71. titles and counts of the newer collections are those of the modules that give them', () => {
  const top = CODEX_RANKS.at(-1)!.title;
  assert.equal(top, '크림슨 안암의 영원한 전설');
  assert.equal(v4('fame.codex_arrives').text, '와, ' + top + '!');
  assert.equal(v4('fame.codex_who').text, top + '이래');
  assert.equal(v4('fame.tiger_title').text, TIGER_TITLE + '다!');
  assert.equal(v4('fame.drift_title').text, DRIFT_TITLE + ' 떴다!');
  assert.ok(v4('fame.trivia_title').text.includes(QUIZ_MILESTONES.at(-1)!.title));
  assert.deepEqual([TIGER_TOTAL, DRIFT_STARS, QUESTION_COUNT], [10, 12, 30]);
  for (const [id, words] of [['tiger_all', TIGER_TOTAL + '종'], ['drift_all', DRIFT_STARS + '개'], ['drift_zones', DRIFT_ZONES.length + '곳'], ['trivia_all', QUESTION_COUNT + '문항']] as const) assert.ok(v4('fame.' + id).text.includes(words), id);
  for (const l of LINES_V4.filter((q) => q.fame)) {
    assert.ok(fits(l, moment({ fames: new Set([l.fame!]) })), l.id);
    assert.ok(!fits(l, moment({ fames: new Set([...FAMES, ...FAMES_V4].filter((f) => f !== l.fame)) })) && !fits(l, moment()), l.id);
  }
});

test('72. in the street, people talk about each of the new places when they pass it', async () => {
  openPage();
  let near = 0, all = 0;
  for (const mark of SPOTS_V4) for (const site of SPOT_SITES_V4[mark]) {
    const heard = await heardAtV4(site, mark === 'night_lanterns' ? 21 * 60 : 16 * 60);
    assert.ok(heard.some((l) => l.spotV4?.mark === mark && placesOfV4(l).includes(site.id)), site.id);
    for (const l of heard) if (l.spotV4) assert.ok(SPOT_SITES_V4[l.spotV4.mark].some((q) => placesOfV4(l).includes(q.id) && Math.hypot(q.x - site.x, q.z - site.z) < 22 + FAR_M + 9), l.id + ' at ' + site.id);
    near += heard.filter((l) => l.spotV4 || l.spot || l.near).length;
    all += heard.length;
  }
  assert.ok(near / all > 0.4 && near / all < 0.9, near + ' of ' + all);
  const away = await heardAtV4({ x: 600, z: 900 }, 21 * 60);
  assert.ok(away.length > 10 && away.every((l) => !l.spotV4 && !l.fame));
});

test('73. below the lanterns in the street, daylight and rain leave them unmentioned', async () => {
  openPage();
  for (const id of ['chamsari_4', 'beophu_3']) {
    const site = SPOT_SITES_V4.night_lanterns.find((s) => s.id === id)!;
    const count = async (clock: number, rain: boolean): Promise<number> => (await heardAtV4(site, clock, rain, 120)).filter((l) => l.spotV4?.mark === 'night_lanterns').length;
    assert.ok(await count(21 * 60, false) > 5, id);
    assert.deepEqual([await count(12 * 60, false), await count(12 * 60, true)], [0, 0], id);
    const r = await street({ gapS: [0.3, 0.4], edition: 4 }, [site.x, site.z + 9]);
    r.env.setClock(21 * 60);
    r.env.setWeather('rain', 0);
    crowd(r);
    const wet = listen(r, 120).map(lineOfV4);
    assert.ok(wet.length > 20 && r.env.rain >= 0.25);
    assert.ok(wet.every((l) => l.spotV4?.mark !== 'night_lanterns'), id);
  }
});

test('74. now and then somebody knows the newer collections, and nothing that is not in the save', async () => {
  openPage();
  const heard = async (p: Record<string, number>): Promise<{ about: FameId[]; share: number }> => {
    const r = await street({ gapS: [0.3, 0.4], edition: 4 }), count = saved(r, progress(p));
    crowd(r);
    const lines = listen(r, 400).map(lineOfV4), about = lines.filter((l) => l.fame);
    assert.equal(count.writes, 0);
    r.mod.dispose();
    return { about: [...new Set(about.map((l) => l.fame!))].sort(), share: lines.filter((l) => l.fame || l.deed).length / lines.length };
  };
  for (const [what, p, fame] of FAME_SAVES_V4) {
    const one = await heard(p);
    assert.deepEqual(one.about, [fame], what);
    assert.ok(one.share > 0.02 && one.share < 0.2, what + ': ' + one.share);
  }
  const all = await heard({ ...FULL, ...FAMOUS, ...FAMOUS_V4 });
  assert.ok(all.share > 0.03 && all.share < 0.2 && all.about.some((f) => FAMES_V4.includes(f)), all.share + ' ' + all.about.join(' '));
  assert.deepEqual((await heard({})).about, []);
});

test('75. the game itself knows the fourth set, while callers of the second and the third hear nothing new', async () => {
  openPage();
  const site = SPOT_SITES_V4.sports_courts.find((s) => s.id === 'pullup_plaza')!;
  const heard = async (edition: 2 | 3 | 'game'): Promise<string[]> => {
    const r = await street(edition === 'game' ? {} : { edition }, [site.x, site.z + 9]);
    saved(r, progress(FAMOUS_V4));
    if (edition === 'game') { r.mod = createModule(r.s) as Rig['mod']; await r.mod.init(); r.system = campusBanterOf(r.s)!; }
    r.env.setClock(20 * 60);
    crowd(r);
    const out = listen({ ...r, run: (seconds, each) => { for (let t = 0; t < seconds; t += DT) { r.mod.frame!.ui!({ frameDt: DT, alpha: 1, tick: 1 }); each?.(t); } } }, 400);
    r.mod.dispose();
    return out;
  };
  const game = (await heard('game')).map(lineOfV4), fresh = new Set(LINES_V4.map((l) => l.id));
  assert.ok(game.some((l) => l.spotV4) && game.some((l) => FAMES_V4.includes(l.fame!)) && game.some((l) => LINES_ALL.includes(l)), 'the game');
  for (const edition of [2, 3] as const) {
    const before = await heard(edition);
    assert.ok(before.length > 30 && before.every((id) => !fresh.has(id)), 'edition ' + edition);
  }
});

test('76. the search for the new places and a frame of a player on the move leave nothing behind in the memory', async () => {
  const out = noSpotsV4();
  const search = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) spotsNearV4((i % 900) - 750, (i % 1300) - 600, out); return process.memoryUsage().heapUsed - from; };
  search(50_000);
  const left = Math.min(...Array.from({ length: 5 }, () => Math.abs(search(200_000))));
  assert.ok(left < 200_000, left + ' bytes after 200000 searches');

  openPage();
  const site = SPOT_SITES_V4.drift_zones[0]!, r = await street({ edition: 4 }, [site.x, site.z + 9]), count = saved(r, progress(FAMOUS_V4));
  crowd(r, 6);
  r.until(() => r.system.bubbles().length === 1);
  r.set(r.me, (e) => { e.velocity.x = 7; });
  r.until(() => r.system.bubbles().length === 0, 5);
  const { frame } = r.mod, still = { frameDt: 1e-6, alpha: 1, tick: 1 }, clock = performance.now, reads = count.reads;
  // Reading the clock makes a number in Node, as in test 57.
  performance.now = () => 1.5;
  try {
    const frames = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) frame!.ui!(still); return process.memoryUsage().heapUsed - from; };
    frames(100_000);
    const each = Math.min(...Array.from({ length: 6 }, () => Math.abs(frames(100_000)))) / 100_000;
    assert.ok(each < 2, each + ' bytes in a frame');
    assert.equal(count.reads, reads);
  } finally {
    performance.now = clock;
  }
});

test('77. with all four sets, the same seed still tells the same story and the random numbers of the game stay untouched', async () => {
  openPage();
  const story = async (seed: number): Promise<string> => {
    const { x, z } = SPOT_SITES_V4.v4_street_props.find((s) => s.id === LANTERN_SITES[2]!.id)!, r = await street({ gapS: [0.5, 1], edition: 4 }, [x, z + 9]), before = r.random.digest();
    saved(r, progress(FAMOUS_V4));
    r.mod.reset!(seed);
    crowd(r);
    const heard = listen(r, 200);
    assert.equal(r.random.digest(), before);
    assert.ok(heard.some((id) => id.startsWith('v4_street_props.')) && heard.some((id) => lineOfV4(id).fame), heard.join(' '));
    r.mod.dispose();
    return heard.join('|');
  };
  assert.equal(await story(3), await story(3));
  assert.notEqual(await story(3), await story(4));
});

test('78. the picker with all four sets: new places before weather and night, and nothing twice in a row', () => {
  let a = 1;
  const rng = (): number => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  const now = moment({ ...by(21), zone: 'chamsari', spotsV4: at4('night_lanterns', 'chamsari_4'), fames: new Set(FAMES_V4) });
  const share = (wanted: (l: BanterLine) => boolean): number => {
    let n = 0;
    for (let i = 0; i < 600; i++) { const line = new LinePicker(rng, LINES_ALL_V4).pick(now)!; assert.ok(fits(line, now)); if (wanted(line)) n++; }
    return n / 600;
  };
  assert.ok(share((l) => l.spotV4 !== undefined) > 0.45);
  const famous = share((l) => l.fame !== undefined);
  assert.ok(famous > 0.05 && famous < 0.16, String(famous));
  const picker = new LinePicker(rng, LINES_ALL_V4), order: string[] = [];
  for (let i = 0; i < 80; i++) { const line = picker.pick(now)!; order.push(line.id); picker.remember(line); }
  for (let i = 12; i < order.length; i++) assert.ok(!order.slice(i - 12, i).includes(order[i]!), order[i] + ' came back too soon');
});

// ---- the fifth set: photo arches, murals, leaves, flags, name stones, taxi stands, rooftop signs, lit crossings, props of the squares, and the newest collections

import {
  CODEX_HALF, fitsV5, LINES_ALL_V5, LINES_V5, LinePickerV5, noSpotsV5, SPOT_SITES_V5, SPOTS_V5, spotsNearV5, TAXI_STREAK_FROM,
} from '../../src/actors/campus_banter/index.ts';
import type { CampusSpotV5, NearSpotsV5 } from '../../src/actors/campus_banter/index.ts';
import { BEST_STREAK_KEY as TAXI_STREAK_KEY, comboBonus, DONE_KEY as TAXI_DONE_KEY, EARNED_KEY as TAXI_EARNED_KEY, STANDS, TITLE as TAXI_TITLE, TITLE_RIDES } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { CODEX_COUNT, CODEX_EARNED_KEY, CODEX_MILESTONES, codexKey } from '../../src/gameplay/campus_codex/catalog.ts';
import { ALL_FOUND as ALL_RETURNED, FOUND_KEY as LOST_KEY, ITEM_TOTAL, LOST_FOUND_TITLE, LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { ROOF_SIGNS } from '../../src/places/anam_rooftop_signs/sites.ts';
import { CROSSWALK_SITES } from '../../src/places/anam_smart_crosswalks/sites.ts';
import { DESIGNS } from '../../src/places/anam_street_murals/atlas.ts';
import { MURAL_SITES } from '../../src/places/anam_street_murals/sites.ts';
import { CARPET_SITES, placeCarpets } from '../../src/places/campus_autumn_carpet/sites.ts';
import { HEADLINE as ARCH_HEADLINE } from '../../src/places/campus_photo_frames/sign.ts';
import { PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { FLAG_SITES, POLES } from '../../src/places/ku_ceremonial_flags/sites.ts';
import { HEADLINE as STONE_HEADLINE } from '../../src/places/ku_college_monoliths/plaque.ts';
import { MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';
import { BOLLARD_SITES, PROP_SITES as PLAZA_SITES, RACK_SITES, TABLE_SITES, UMBRELLA_SITES } from '../../src/places/ku_plaza_props_b4/sites.ts';

const at5 = (mark: CampusSpotV5, site: string): NearSpotsV5 => ({ ...noSpotsV5(), [mark]: site });
const v5 = (id: string): BanterLine => { const line = LINES_V5.find((l) => l.id === id); assert.ok(line, id); return line; };
const ofSpotV5 = (mark: CampusSpotV5): BanterLine[] => LINES_V5.filter((l) => l.spotV5?.mark === mark);
const placesOfV5 = (line: BanterLine): readonly string[] => line.spotV5!.sites ?? SPOT_SITES_V5[line.spotV5!.mark].map((s) => s.id);
const lineOfV5 = (id: string): BanterLine => { const line = LINES_ALL_V5.find((l) => l.id === id); assert.ok(line, id); return line; };
/** The lines of the fifth set that somebody could say beside a place. */
const sayableV5 = (mark: CampusSpotV5, site: string, now: Partial<BanterMoment>): BanterLine[] => LINES_V5.filter((l) => l.spotV5 && fitsV5(l, moment({ clear: true, ...now, spotsV5: at5(mark, site) })));
const WET: Partial<BanterMoment> = { rain: 1, clear: false };

const CODEX_FULL: Readonly<Record<string, number>> = Object.fromEntries(CODEX_MILESTONES.map((m) => [codexKey(m.id), 1]));
const codexOf = (n: number): Record<string, number> => Object.fromEntries(CODEX_MILESTONES.slice(0, n).map((m) => [codexKey(m.id), 1]));
/** The smallest save for every fame of the fifth set, and the fames that it brings. */
const FAME_SAVES_V5: readonly (readonly [string, Readonly<Record<string, number>>, readonly FameId[]])[] = [
  ['one lost thing', { [LOST_KEY]: 1 }, ['lost_first']],
  ['ten lost things', { [LOST_KEY]: 1023 }, ['lost_all']],
  ['one ride', { [TAXI_DONE_KEY]: 1, [TAXI_STREAK_KEY]: 1 }, ['taxi_first']],
  ['three rides in a row', { [TAXI_DONE_KEY]: 3, [TAXI_STREAK_KEY]: 3 }, ['taxi_first', 'taxi_streak']],
  ['ten rides', { [TAXI_DONE_KEY]: 10, [TAXI_STREAK_KEY]: 2 }, ['taxi_master']],
  ['half of the codex', codexOf(38), ['codex_half']],
  ['the whole codex', CODEX_FULL, ['codex_full']],
];
const FAMES_V5 = [...new Set(FAME_SAVES_V5.flatMap(([, , fames]) => fames))];
const FAMOUS_V5: Readonly<Record<string, number>> = { [LOST_KEY]: ALL_RETURNED, [TAXI_DONE_KEY]: TITLE_RIDES, [TAXI_STREAK_KEY]: TAXI_STREAK_FROM, ...CODEX_FULL };

/** What is heard nine metres before a point, by somebody who knows all five sets. */
async function heardAtV5(at: { readonly x: number; readonly z: number }, clock: number, rain = false, seconds = 40): Promise<BanterLine[]> {
  const r = await street({ gapS: [0.3, 0.4], edition: 5 }, [at.x, at.z + 9]);
  r.env.setClock(clock);
  r.env.setWeather(rain ? 'rain' : 'clear', 0);
  crowd(r);
  const heard = listen(r, seconds).map(lineOfV5);
  r.mod.dispose();
  return heard;
}

test('79. the fifth set comes on top: the 440 lines before it are the same to the letter', () => {
  assert.deepEqual([LINES_V1.length, LINES_V2.length, LINES_V3.length, LINES_V4.length, LINES_ALL_V4.length], [90, 131, 100, 119, 440]);
  // Tests 26, 38 and 62 hold the first three sets. As there, numbers and names belong to other modules, which may change them.
  const names = [CODEX_RANKS.at(-1)!.title, TIGER_TITLE, DRIFT_TITLE, QUIZ_MILESTONES.at(-1)!.title, ...DRIFT_ZONES.map((q) => q.name)];
  const written = LINES_V4.map((l) => ({ ...l, text: names.reduce((text, name) => text.replaceAll(name, '*'), l.text).replace(/\d+(?:,\d+)*/g, '#') }));
  assert.equal(createHash('sha256').update(JSON.stringify(written)).digest('hex'), '18d1af266d9cce9b4d0fcc2e69a4c3dbad5c64493d7a706c62ce2a6dc6ce0e45');
  assert.deepEqual(LINES_ALL_V5, [...LINES_ALL_V4, ...LINES_V5]);
  for (const l of LINES_ALL_V4) assert.ok(l.spotV5 === undefined && !FAMES_V5.includes(l.fame!), l.id);
});

test('80. every line of the fifth set is one Korean line of at most 18 characters that nobody said before', () => {
  const plain = (text: string): string => text.replace(/[^가-힣0-9A-Z]/g, '');
  assert.equal(new Set(LINES_ALL_V5.map((l) => l.text)).size, LINES_ALL_V5.length);
  assert.equal(new Set(LINES_ALL_V5.map((l) => plain(l.text))).size, LINES_ALL_V5.length, 'also without spaces and signs');
  assert.equal(new Set(LINES_ALL_V5.map((l) => l.id)).size, LINES_ALL_V5.length);
  for (const { id, text } of LINES_V5) {
    assert.ok([...text].length <= MAX_LINE_LENGTH && [...text].length <= 18, text + ' has ' + [...text].length + ' characters');
    // Two halls, one shop and the lamps have Latin letters in their names.
    assert.match(text.replace(/CJ|SK|PC|LED/, ''), /^[가-힣0-9 ,.!?]+$/, text);
    assert.doesNotMatch(text, / {2}|^ | $/, text);
    assert.doesNotMatch(id + text, /[{}$]|undefined|NaN|null|Infinity|\[object/, text);
    assert.ok(sizeOf(text, 16).width < 330, text);
  }
});

test('81. at least 110 lines: 70 beside the six new sights, 22 about the player, 18 about night, weather and street, each with one reason to be said', () => {
  assert.deepEqual([...SPOTS_V5], ['photo_frames', 'street_murals', 'autumn_carpet', 'ceremonial_flags', 'college_monoliths', 'taxi_stands', 'roof_signs', 'smart_crosswalks', 'plaza_props']);
  const least: Readonly<Record<CampusSpotV5, number>> = {
    photo_frames: 12, street_murals: 14, autumn_carpet: 14, ceremonial_flags: 12, college_monoliths: 12, taxi_stands: 10, roof_signs: 6, smart_crosswalks: 6, plaza_props: 6,
  };
  for (const mark of SPOTS_V5) assert.ok(ofSpotV5(mark).length >= least[mark], mark + ' ' + ofSpotV5(mark).length);
  const sights = SPOTS_V5.slice(0, 6).reduce((n, mark) => n + ofSpotV5(mark).length, 0), about = (...fames: FameId[]): number => LINES_V5.filter((l) => fames.includes(l.fame!)).length;
  assert.ok(sights >= 70 && about(...FAMES_V5) >= 22 && LINES_V5.length - sights - about(...FAMES_V5) >= 18 && LINES_V5.length >= 110, String(LINES_V5.length));
  assert.ok(about('lost_first') >= 4 && about('lost_all') >= 5 && about('taxi_first', 'taxi_streak') >= 4 && about('taxi_master') >= 5 && about('codex_half', 'codex_full') >= 4);
  for (const fame of FAMES_V5) assert.ok(about(fame) >= 3, fame);
  assert.equal(LINES_V5.filter((l) => l.fame).length, about(...FAMES_V5));
  for (const l of LINES_V5) assert.ok(!(l.spotV5 && l.fame) && !l.near && !l.deed && !l.spot && !l.stage && !l.chime && !l.spotV4, l.id);
});

test('82. the 103 places are where their own modules put them, and nothing of theirs is copied', () => {
  const at = (list: readonly { id: string; x: number; z: number }[]): (string | number)[][] => list.map((s) => [s.id, s.x, s.z]);
  for (const [mark, sites] of [
    ['photo_frames', PHOTO_FRAME_SITES], ['street_murals', MURAL_SITES], ['ceremonial_flags', FLAG_SITES], ['college_monoliths', MONOLITH_SITES], ['roof_signs', ROOF_SIGNS], ['plaza_props', PLAZA_SITES],
  ] as const) assert.deepEqual(at(SPOT_SITES_V5[mark]), at(sites), mark);
  assert.deepEqual(at(SPOT_SITES_V5.taxi_stands), STANDS.map((s) => [s.id, ...s.at]));
  assert.deepEqual(at(SPOT_SITES_V5.smart_crosswalks), CROSSWALK_SITES.map((s) => [s.id, ...s.at]));
  // The module of the leaves lays them on the ground and says where their middle is.
  const ground = { ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'grass', placeId: null }) } as unknown as Services['world'], laid = placeCarpets(ground);
  assert.equal(laid.length, CARPET_SITES.length);
  laid.forEach((c, i) => { const s = SPOT_SITES_V5.autumn_carpet[i]!; assert.ok(s.id === c.site.id && Math.hypot(s.x - c.x, s.z - c.z) < 1e-9, s.id); });
  assert.deepEqual(SPOTS_V5.map((mark) => SPOT_SITES_V5[mark].length), [4, 10, 16, 5, 12, 4, 16, 16, 20]);

  const source = read('src/actors/campus_banter/lines_v5.ts');
  for (const f of ['lines_v5.ts', 'fame.ts', 'picker.ts']) assert.doesNotMatch(read('src/actors/campus_banter/' + f), /-?\d{2,}\.\d+|lost_found\.|taxi\.(?:done|best|earned)|codex\./, f);
  for (const name of [
    LOST_FOUND_TITLE, TAXI_TITLE, '1905', '76', '10종', '10번', '16군데', '4.18', ...MONOLITH_SITES.map((s) => s.name), ...ROOF_SIGNS.map((s) => s.name), ...PHOTO_FRAME_SITES.map((s) => s.view.name + '이'),
  ]) assert.ok(!source.includes(name), name + ' is written down instead of read');
});

test('83. the new places count up to 22 m, the closest of its kind first, and a broken position is near nothing', () => {
  const out = noSpotsV5();
  assert.deepEqual(Object.keys(out), [...SPOTS_V5]);
  for (const s of SPOTS_V5.flatMap((mark) => SPOT_SITES_V5[mark])) for (const [dx, dz] of [[0, 0], [7, -5], [SPOT_RADIUS_M, 0], [0, SPOT_RADIUS_M + 0.01], [-14, 14], [15, 17]] as const) {
    const x = s.x + dx, z = s.z + dz;
    assert.equal(spotsNearV5(x, z, out), out);
    for (const mark of SPOTS_V5) {
      const sites = SPOT_SITES_V5[mark], gaps = sites.map((q) => Math.hypot(q.x - x, q.z - z)), least = Math.min(...gaps), id = out[mark];
      if (least > 22 + 1e-6) assert.equal(id, null, mark);
      else if (least < 22 - 1e-6) assert.ok(sites.some((q, i) => q.id === id && Math.abs(gaps[i]! - least) < 1e-9), mark);
    }
  }
  assert.deepEqual(spotsNearV5(9000, 9000, out), noSpotsV5(), 'what was near before is forgotten');
  for (const bad of BAD) for (const [x, z] of [[bad, 0], [0, bad]] as const) assert.deepEqual(spotsNearV5(x, z, out), noSpotsV5());
});

test('84. a line of the fifth set is said beside its own places and nowhere else, and each can be heard at some hour', () => {
  for (const line of LINES_V5.filter((l) => l.spotV5)) {
    const { mark } = line.spotV5!, sites = placesOfV5(line);
    const heard = (spotsV5: NearSpotsV5 | undefined): boolean => DAY_ROUND.some((now) => fitsV5(line, moment({ ...now, spotsV5 })));
    for (const id of sites) assert.ok(SPOT_SITES_V5[mark].some((s) => s.id === id), line.id + ' ' + id);
    for (const site of SPOT_SITES_V5[mark]) assert.equal(heard(at5(mark, site.id)), sites.includes(site.id), line.id + ' at ' + site.id);
    // Several kinds share ids such as main_gate, which must not mix them up.
    for (const other of SPOTS_V5) if (other !== mark) for (const site of SPOT_SITES_V5[other]) assert.ok(!heard(at5(other, site.id)), line.id + ' at ' + other + ' ' + site.id);
    assert.ok(!heard(noSpotsV5()) && !heard(undefined), line.id);
  }
});

test('85. every place has something to say on a dry evening and in the rain, to students and to others', () => {
  for (const mark of SPOTS_V5) for (const { id } of SPOT_SITES_V5[mark]) for (const student of [true, false]) {
    const evening = sayableV5(mark, id, { ...by(20), student }).length, wet = sayableV5(mark, id, { ...by(20), ...WET, student }).length;
    const table = mark === 'plaza_props' && TABLE_SITES.some((s) => s.id === id), quiet = mark === 'autumn_carpet' || mark === 'plaza_props';
    // Nobody sits at a wet table, and a table beside a food truck speaks in the morning alone.
    assert.ok(evening >= (table ? 0 : quiet ? 1 : 4), id + ' in the evening: ' + evening);
    assert.ok(wet >= (table ? 0 : mark === 'plaza_props' ? 1 : 3), id + ' in the rain: ' + wet);
    assert.ok(DAY_ROUND.some((now) => sayableV5(mark, id, { ...now, student }).length > 0), id);
  }
});

test('86. leaves and tables beside a food truck leave a dry day to the truck, and all others have lines of their own', () => {
  const beside = (s: { readonly x: number; readonly z: number }): boolean => TRUCK_SITES.some((t) => Math.hypot(t.x - s.x, t.z - s.z) <= SPOT_RADIUS_M);
  const tables = SPOT_SITES_V5.plaza_props.filter((s) => TABLE_SITES.some((q) => q.id === s.id)), given: string[] = [];
  for (const [mark, sites] of [['autumn_carpet', SPOT_SITES_V5.autumn_carpet], ['plaza_props', tables]] as const) for (const s of sites) {
    const noon = [11, 12, 13, 14, 15, 16, 17].map((hour) => sayableV5(mark, s.id, by(hour)).length);
    if (beside(s)) { given.push(s.id); assert.deepEqual(noon, [0, 0, 0, 0, 0, 0, 0], s.id); } else assert.ok(Math.min(...noon) >= 1, s.id + ' ' + noon.join(' '));
    assert.ok(sayableV5(mark, s.id, by(9)).length >= 1, s.id + ' in the morning');
  }
  assert.deepEqual(given, ['minju_north', 'picnic_table_01']);
});

test('87. arches: the year of the headline, the landmark behind each one, and lights after dark alone', () => {
  assert.ok(ARCH_HEADLINE.includes('1905') && v5('photo_frames.year').text.startsWith('1905 아치'));
  assert.ok(v5('photo_frames.count').text.includes(PHOTO_FRAME_SITES.length + '곳'));
  for (const site of PHOTO_FRAME_SITES) {
    const own = v5('photo_frames.' + site.id);
    assert.deepEqual(own.spotV5!.sites, [site.id]);
    assert.ok(own.text.includes(site.view.name) || own.text.includes(site.title), own.text);
  }
  assert.ok(v5('photo_frames.minju_square').text.includes('4.18 기념탑') && v5('photo_frames.hana_square').text.includes('하나스퀘어 유리건물'));
  for (const l of ofSpotV5('photo_frames').filter((q) => /불 들어|조명/.test(q.text))) assert.equal(l.light, 'night', l.text);
  for (const l of ofSpotV5('photo_frames').filter((q) => /찍을래|찍자|찍어 줘/.test(q.text))) assert.equal(l.sky, 'dry', l.text);
});

test('88. murals: people speak of the picture that is really on the wall', () => {
  for (const [word, design] of [[/호랑이/, 0], [/자유|교훈|돌아치/, 1], [/커피|기타|음표/, 2], [/입실렌티|크림슨|응원가/, 3]] as const) {
    const own = ofSpotV5('street_murals').filter((l) => word.test(l.text)), ids = MURAL_SITES.filter((s) => s.design === design).map((s) => s.id);
    assert.ok(own.length >= 3 && ids.length >= 2, String(word));
    for (const l of own) assert.deepEqual(l.spotV5!.sites, ids, l.text);
  }
  assert.equal(v5('street_murals.motto').text.split('!')[0], DESIGNS[1].title.split(' · ').join(', '));
  assert.ok(DESIGNS[3].title.startsWith(v5('street_murals.wave_cheer').text.split('!')[0]!));
  assert.ok(v5('street_murals.count').text.includes(MURAL_SITES.length + '점'));
  for (const [word, zone] of [['법후', 'beophu'], ['고대앞', 'godae_front']] as const) {
    for (const l of ofSpotV5('street_murals').filter((q) => q.text.includes(word))) assert.deepEqual(l.spotV5!.sites, MURAL_SITES.filter((s) => s.zone === zone).map((s) => s.id), l.text);
  }
});

test('89. leaves: whirling when it is clear, silent and slippery in the rain, ginkgo and maple below their own trees', () => {
  const own = ofSpotV5('autumn_carpet');
  for (const l of own) {
    if (/젖|비 맞/.test(l.text)) assert.equal(l.sky, 'rain', l.text); else assert.ok(l.sky === 'dry' || l.sky === 'clear', l.text);
    if (/바람|춤/.test(l.text)) assert.equal(l.sky, 'clear', l.text);
    if (/은행잎|은행나무/.test(l.text)) for (const id of placesOfV5(l)) assert.equal(CARPET_SITES.find((s) => s.id === id)!.tree.kind, 'ginkgo', l.text);
    if (/단풍잎/.test(l.text)) for (const id of placesOfV5(l)) assert.ok(CARPET_SITES.find((s) => s.id === id)!.maple > 0.5, l.text);
  }
  assert.ok(own.filter((l) => l.sky === 'rain').length >= 4 && own.filter((l) => l.sky === 'clear').length >= 2);
  assert.ok(!sayableV5('autumn_carpet', 'main_gate', { ...by(12), clear: false }).some((l) => l.sky === 'clear'), 'a dull day has no whirling leaves');
  for (const { id } of CARPET_SITES) {
    assert.ok(sayableV5('autumn_carpet', id, { ...by(14), ...WET }).every((l) => l.sky === 'rain'), id);
    assert.ok(sayableV5('autumn_carpet', id, by(9)).every((l) => l.sky !== 'rain'), id);
  }
  for (const [word, district] of [['중앙광장', 'central_plaza'], ['다람쥐길', 'squirrel_trail'], ['인촌', 'inchon_hill'], ['애기능', 'aegi_woods'], ['참살이길', 'chamsari']] as const) {
    const l = v5('autumn_carpet.' + district);
    assert.ok(l.text.includes(word));
    assert.deepEqual(l.spotV5!.sites, CARPET_SITES.filter((s) => s.district === district).map((s) => s.id), l.text);
  }
});

test('90. flags: three poles with the tallest in the middle, waving when dry, hanging in the rain, lit after dark', () => {
  assert.ok(v5('ceremonial_flags.three').text.includes(POLES.length + '개') && v5('ceremonial_flags.count').text.includes(FLAG_SITES.length + '곳'));
  const middle = POLES.find((p) => p.u === 0)!;
  assert.ok(POLES.every((p) => p === middle || p.height < middle.height), 'the reason for "가운데 깃대가 제일 높네"');
  for (const l of ofSpotV5('ceremonial_flags')) {
    if (/펄럭|시원/.test(l.text)) assert.equal(l.sky, 'dry', l.text);
    if (/바람/.test(l.text)) assert.equal(l.sky, 'clear', l.text);
    if (/축 처졌|무거워/.test(l.text)) assert.equal(l.sky, 'rain', l.text);
    if (/조명/.test(l.text)) assert.equal(l.light, 'night', l.text);
  }
  for (const { id } of FLAG_SITES) assert.deepEqual(v5('ceremonial_flags.' + id).spotV5!.sites, [id]);
});

test('91. each of the twelve name stones is called by the name that is cut into it, and only there', () => {
  for (const { id, name } of MONOLITH_SITES) {
    const own = ofSpotV5('college_monoliths').filter((l) => l.text.startsWith(name));
    assert.deepEqual(own.map((l) => [l.id, l.spotV5!.sites]), [['college_monoliths.' + id, [id]]], name);
  }
  assert.ok(STONE_HEADLINE.includes('1905') && v5('college_monoliths.year').text.includes('1905'));
  assert.ok(v5('college_monoliths.count').text.includes(MONOLITH_SITES.length + '개'));
  assert.equal(v5('college_monoliths.night').light, 'night');
  assert.equal(v5('college_monoliths.rain').sky, 'rain');
});

test('92. taxi stands: each by its own name, at the hours and in the weather that make people want a taxi', () => {
  assert.ok(v5('taxi_stands.count').text.includes(STANDS.length + '곳'));
  for (const [id, word] of [['main_gate', '정문'], ['anam_station', '안암역'], ['korea_univ_station', '고려대역'], ['anam_hospital', '퇴원']] as const) {
    const own = ofSpotV5('taxi_stands').filter((l) => l.text.includes(word));
    assert.deepEqual(own.map((l) => l.spotV5!.sites), [[id]], word);
  }
  const heard = (id: string, now: Partial<BanterMoment>): boolean => sayableV5('taxi_stands', 'anam_station', now).some((l) => l.id === 'taxi_stands.' + id);
  assert.ok(heard('last_train', by(1)) && !heard('last_train', by(23)) && !heard('last_train', by(12)));
  assert.ok(heard('night', by(23)) && heard('night', by(2)) && !heard('night', by(19)));
  assert.ok(heard('late_class', by(9)) && !heard('late_class', by(15)) && !heard('late_class', { ...by(9), student: false }));
  for (const id of ['rain', 'rain_hard']) assert.ok(heard(id, { ...by(12), ...WET }) && !heard(id, by(12)), id);
});

test('93. rooftop signs and the lights of the crossings are spoken of after dark alone', () => {
  for (const mark of ['roof_signs', 'smart_crosswalks'] as const) {
    for (const l of ofSpotV5(mark)) assert.equal(l.light, 'night', l.id);
    for (const { id } of SPOT_SITES_V5[mark]) {
      for (let clock = 0; clock < 1440; clock += 60) for (const wet of [{}, WET]) assert.equal(sayableV5(mark, id, { clockMinutes: clock, night: 0.54, ...wet }).length, 0, id);
      assert.ok(sayableV5(mark, id, { clockMinutes: 1260, night: 0.55 }).length >= 3, id);
    }
  }
  for (const l of ofSpotV5('roof_signs').filter((q) => q.spotV5!.sites)) {
    const [id] = l.spotV5!.sites!;
    assert.ok(l.spotV5!.sites!.length === 1 && l.text.startsWith(ROOF_SIGNS.find((s) => s.id === id)!.name + ' '), l.text);
  }
  assert.ok(ofSpotV5('roof_signs').filter((l) => l.spotV5!.sites).length >= 5);
  assert.equal(v5('roof_signs.rain').sky, 'rain');
  assert.ok(v5('smart_crosswalks.count').text.includes(CROSSWALK_SITES.length + '군데'));
  assert.deepEqual(v5('smart_crosswalks.ogeori').spotV5!.sites, ['anam_ogeori_north', 'anam_ogeori_south', 'anam_ogeori_west']);
  assert.deepEqual(v5('smart_crosswalks.main_gate').spotV5!.sites, ['main_gate']);
});

test('94. bollards, umbrella stands, tables and scooters are spoken of where they stand', () => {
  for (const [word, sites] of [[/호랑이/, BOLLARD_SITES], [/우산/, UMBRELLA_SITES], [/테이블/, TABLE_SITES], [/킥보드/, RACK_SITES]] as const) {
    const own = ofSpotV5('plaza_props').filter((l) => word.test(l.text)), ids = sites.map((s) => s.id);
    assert.ok(own.length >= 3, String(word));
    for (const l of own) assert.ok(l.spotV5!.sites!.every((id) => ids.includes(id)), l.text);
    for (const id of ids) assert.ok(own.some((l) => l.spotV5!.sites!.includes(id)), id);
  }
  assert.deepEqual(v5('plaza_props.bollard_hall').spotV5!.sites, BOLLARD_SITES.filter((s) => s.zone === 'main_hall').map((s) => s.id));
  for (const l of ofSpotV5('plaza_props').filter((q) => q.text.includes('테이블'))) assert.equal(l.sky, 'dry', l.text);
  const { id } = UMBRELLA_SITES[0]!, gone = v5('plaza_props.umbrella_gone');
  assert.ok(sayableV5('plaza_props', id, WET).includes(gone) && !sayableV5('plaza_props', id, { ...WET, umbrella: true }).includes(gone));
});

test('95. every fame of the fifth set comes from its own key in the save, and one step less is not enough', () => {
  for (const [what, p, fames] of FAME_SAVES_V5) assert.deepEqual([...famesOf(p)].sort(), [...fames].sort(), what);
  assert.deepEqual([...famesOf(FAMOUS_V5)].sort(), ['codex_full', 'lost_all', 'taxi_master', 'taxi_streak']);
  assert.deepEqual([...famesOf({ ...FAMOUS, ...FAMOUS_V4, ...FAMOUS_V5 })].sort(), [...famesOf(FAMOUS), ...famesOf(FAMOUS_V4), ...famesOf(FAMOUS_V5)].sort());
  assert.deepEqual([ITEM_TOTAL, ALL_RETURNED, TITLE_RIDES, TAXI_STREAK_FROM, CODEX_HALF, CODEX_COUNT, CODEX_MILESTONES.length], [10, 1023, 10, 3, 38, 76, 76]);
  for (let i = 0; i < ITEM_TOTAL; i++) {
    assert.deepEqual([...famesOf({ [LOST_KEY]: 2 ** i })], ['lost_first']);
    assert.deepEqual([...famesOf({ [LOST_KEY]: ALL_RETURNED - 2 ** i })], ['lost_first'], 'without ' + LOST_ITEMS[i]!.id);
  }
  for (let done = 1; done < 10; done++) assert.deepEqual([...famesOf({ [TAXI_DONE_KEY]: done })], ['taxi_first'], done + ' rides');
  for (const done of [10, 11, 500]) assert.deepEqual([...famesOf({ [TAXI_DONE_KEY]: done })], ['taxi_master'], done + ' rides');
  assert.ok(comboBonus(TAXI_STREAK_FROM) > comboBonus(TAXI_STREAK_FROM - 1), 'the third ride in a row pays more as well');
  assert.equal(famesOf({ [TAXI_STREAK_KEY]: 2 }).size, 0);
  assert.deepEqual([...famesOf({ [TAXI_STREAK_KEY]: 7 })], ['taxi_streak']);
  assert.equal(famesOf({ [TAXI_EARNED_KEY]: 90_000, [CODEX_EARNED_KEY]: 90_000 }).size, 0, 'money is no fame');
  for (const [n, fames] of [[0, []], [37, []], [38, ['codex_half']], [75, ['codex_half']], [76, ['codex_full']]] as const) assert.deepEqual([...famesOf(codexOf(n))], fames, n + ' milestones');
});

test('96. damaged values under the newest keys make nobody famous and take nothing else with them', () => {
  const keys = Object.keys(FAMOUS_V5);
  for (const bad of [NaN, Infinity, -Infinity, -1, 0, -0, '1', '1023', '10', '', null, undefined, true, {}, [], [1023], 1e99, 2 ** 60, 0.5]) {
    const broken = Object.fromEntries(keys.map((k) => [k, bad]));
    assert.equal(famesOf(broken).size, 0, String(bad));
    assert.deepEqual([...famesOf({ ...broken, [HISTORY_KEY]: ALL_READ })], ['history_all'], String(bad));
  }
  for (const bad of [1024, 2047, 1022.5, -1023, '1023']) assert.equal(famesOf({ [LOST_KEY]: bad }).size, 0, String(bad));
  for (const bad of [10.5, 3.2, '10', -10]) assert.equal(famesOf({ [TAXI_DONE_KEY]: bad, [TAXI_STREAK_KEY]: bad }).size, 0, String(bad));
  // One broken mark costs one milestone.
  for (const bad of [NaN, '1', -1, 0.5]) assert.deepEqual([...famesOf({ ...CODEX_FULL, [codexKey(CODEX_MILESTONES[40]!.id)]: bad })], ['codex_half'], String(bad));
  assert.deepEqual([...famesOf({ ...FAMOUS_V5, [LOST_KEY]: 'x', [TAXI_DONE_KEY]: NaN })].sort(), ['codex_full', 'taxi_streak']);
  for (const nothing of [null, undefined, 7, 'save', []]) assert.equal(famesOf(nothing).size, 0);
});

test('97. titles and counts of the newest collections are those of the modules that give them', () => {
  assert.deepEqual([LOST_FOUND_TITLE, TAXI_TITLE], ['안암의 수호천사', '안암 베스트 드라이버']);
  assert.equal(v5('fame.lost_title').text, LOST_FOUND_TITLE + '다!');
  assert.equal(v5('fame.lost_title_who').text, '저분이 ' + LOST_FOUND_TITLE + '래');
  assert.equal(v5('fame.taxi_title').text, TAXI_TITLE + ' 떴다!');
  assert.equal(v5('fame.taxi_title_who').text, '저분이 ' + TAXI_TITLE + '래');
  for (const [id, words] of [
    ['lost_all', ITEM_TOTAL + '종'], ['taxi_rides', TITLE_RIDES + '번'], ['taxi_streak', TAXI_STREAK_FROM + '연속'], ['codex_half', CODEX_COUNT + '종'], ['codex_full', CODEX_COUNT + '종'], ['codex_ranks', CODEX_RANKS.length + '개'],
  ] as const) assert.ok(v5('fame.' + id).text.includes(words), id);
  const everybody = [...FAMES, ...FAMES_V4, ...FAMES_V5];
  for (const l of LINES_V5.filter((q) => q.fame)) {
    assert.ok(fitsV5(l, moment({ fames: new Set([l.fame!]) })), l.id);
    assert.ok(!fitsV5(l, moment({ fames: new Set(everybody.filter((f) => f !== l.fame)) })) && !fitsV5(l, moment()), l.id);
  }
});

test('98. nobody gives away what is still lost or where it lies', () => {
  const lost = LINES_V5.filter((l) => l.fame === 'lost_first' || l.fame === 'lost_all');
  // Names of the things, their places and every longer word of the posts about them.
  const secrets = new Set(LOST_ITEMS.flatMap((q) => [q.name, q.zone, ...(q.name + ' ' + q.zone + ' ' + q.hint).split(/[^가-힣A-Z0-9]+/)]).filter((w) => w.length >= 2));
  // Every lost thing has an owner, so this word of a post gives nothing away.
  secrets.delete('주인');
  assert.ok(lost.length >= 9 && secrets.size > 60 && secrets.has('중앙광장') && secrets.has('텀블러'));
  for (const l of lost) {
    for (const word of l.text.split(/[^가-힣A-Z0-9]+/)) assert.ok(!secrets.has(word), l.text + ': ' + word);
    for (const q of LOST_ITEMS) assert.ok(!l.text.includes(q.name) && !l.text.includes(q.zone), l.text);
    assert.doesNotMatch(l.text, /광장|잔디|풀밭|산책로|길|뒤|옆|앞|쪽|역|관|아직|남은/, l.text);
    assert.equal(l.at, undefined, l.id + ' must not point at a quarter');
  }
  // Nor does a line beside a place speak of lost things.
  for (const l of LINES_V5.filter((q) => !q.fame)) assert.doesNotMatch(l.text, /분실물|잃어버|주인/, l.text);
});

test('99. the lines about the highest title stay within 18 characters, and the new ones about the codex have reasons of their own', () => {
  for (const l of LINES_ALL_V5.filter((q) => q.text.includes(CODEX_RANKS.at(-1)!.title) || q.fame === 'codex_top' || q.deed === 'legend')) assert.ok([...l.text].length <= 18, l.text);
  assert.ok(LINES_V5.every((l) => l.fame !== 'codex_top'));
  assert.deepEqual([...famesOf({ [CODEX_RANK_KEY]: CODEX_RANKS.length - 1 })], ['codex_top']);
  assert.deepEqual([...famesOf({ ...CODEX_FULL, [CODEX_RANK_KEY]: CODEX_RANKS.length - 1 })].sort(), ['codex_full', 'codex_top']);
});

test('100. the picker of the fifth set makes the same choices as the old one while the lines are the same', () => {
  const numbers = (seed: number): (() => number) => { let a = seed; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; };
  const now: readonly BanterMoment[] = [
    moment(by(12)), moment({ ...by(21), zone: 'chamsari', spotsV4: at4('night_lanterns', 'chamsari_4'), fames: new Set(FAMES_V4) }), moment({ ...by(23), ...WET, zone: 'minju' }),
    moment({ ...by(16), spots: at3('food_trucks', TRUCK_SITES[0]!.id), stage: 'playing', student: false }), moment({ ...by(3), zone: 'hospital', fames: new Set(FAMES) }),
  ];
  for (const seed of [1, 7, 1905]) {
    const before = new LinePicker(numbers(seed), LINES_ALL_V4), after = new LinePickerV5(numbers(seed), LINES_ALL_V4);
    for (let i = 0; i < 400; i++) {
      const at = now[Math.floor(i / 40) % now.length]!, line = before.pick(at)!;
      assert.equal(after.pick(at), line, seed + ' ' + i);
      before.remember(line);
      after.remember(line);
      if (i === 200) { before.reset(); after.reset(); }
    }
  }
  assert.equal(new LinePickerV5(numbers(1), []).pick(now[0]!), null);
  // Few lines, all said lately: the oldest one comes round again, with both.
  const few = LINES_V1.slice(-3).filter((l) => !l.hours), a = new LinePicker(numbers(5), few), b = new LinePickerV5(numbers(5), few);
  for (let i = 0; i < 12; i++) { const line = a.pick(now[0]!)!; assert.equal(b.pick(now[0]!), line); a.remember(line); b.remember(line); }
});

test('101. the picker with all five sets: new places before weather and night, a tenth about the player, and nothing twice in a row', () => {
  let a = 1;
  const rng = (): number => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  const now = moment({ ...by(21), zone: 'main_hall', spotsV5: at5('photo_frames', 'main_hall'), fames: new Set(FAMES_V5) });
  const share = (at: BanterMoment, wanted: (l: BanterLine) => boolean): number => {
    let n = 0;
    for (let i = 0; i < 600; i++) { const line = new LinePickerV5(rng).pick(at)!; assert.ok(fitsV5(line, at)); if (wanted(line)) n++; }
    return n / 600;
  };
  const near = share(now, (l) => l.spotV5 !== undefined), famous = share(now, (l) => l.fame !== undefined);
  assert.ok(near > 0.45 && near < 0.75, String(near));
  assert.ok(famous > 0.05 && famous < 0.16, String(famous));
  assert.equal(share({ ...now, fames: new Set(), spotsV5: undefined }, (l) => l.fame !== undefined || l.spotV5 !== undefined), 0);
  const picker = new LinePickerV5(rng), order: string[] = [];
  for (let i = 0; i < 80; i++) { const line = picker.pick(now)!; order.push(line.id); picker.remember(line); }
  for (let i = 12; i < order.length; i++) assert.ok(!order.slice(i - 12, i).includes(order[i]!), order[i] + ' came back too soon');
});

test('102. autumn, night and rain: each new line for every day has its hour, and a dry afternoon keeps the talk of before', () => {
  const day = LINES_V5.filter((l) => !l.spotV5 && !l.fame);
  assert.ok(day.length >= 10 && day.filter((l) => l.light === 'night').length >= 5 && day.filter((l) => l.sky === 'rain').length >= 3);
  for (const l of day) {
    assert.ok(l.hours || l.light || l.sky === 'rain', l.id);
    assert.ok(DAY_ROUND.some((now) => fitsV5(l, moment({ ...now, zone: l.at?.[0] ?? 'anam' }))), l.id + ' is never heard');
    for (let hour = 11; hour < 17; hour++) for (const zone of ['minju', 'campus', 'chamsari', 'anam'] as const) assert.ok(!fitsV5(l, moment({ ...by(hour), zone })), l.id + ' at ' + hour);
    if (/야경|밤|불빛/.test(l.text)) assert.equal(l.light, 'night', l.text);
    if (/비/.test(l.text) && !/비친/.test(l.text)) assert.equal(l.sky, 'rain', l.text);
  }
});

test('103. in the street, people talk about each of the 103 new places when they pass it', async () => {
  openPage();
  let near = 0, all = 0;
  for (const mark of SPOTS_V5) for (const site of SPOT_SITES_V5[mark]) {
    // Beside the food trucks, leaves and tables have the morning.
    const heard = await heardAtV5(site, mark === 'roof_signs' || mark === 'smart_crosswalks' ? 21 * 60 : 9 * 60 + 30, false, 60);
    assert.ok(heard.some((l) => l.spotV5?.mark === mark && placesOfV5(l).includes(site.id)), mark + ' ' + site.id);
    for (const l of heard) if (l.spotV5) assert.ok(SPOT_SITES_V5[l.spotV5.mark].some((q) => placesOfV5(l).includes(q.id) && Math.hypot(q.x - site.x, q.z - site.z) < 22 + FAR_M + 9), l.id + ' at ' + site.id);
    near += heard.filter((l) => l.spotV5 || l.spotV4 || l.spot || l.near).length;
    all += heard.length;
  }
  assert.ok(near / all > 0.4 && near / all < 0.9, near + ' of ' + all);
  const away = await heardAtV5({ x: 600, z: 900 }, 21 * 60, false, 60);
  assert.ok(away.length > 10 && away.every((l) => !l.spotV5 && !l.fame));
});

test('104. in the street, rain wets leaves and flags, and daylight puts out the signs and the lights of the crossings', async () => {
  openPage();
  const about = async (mark: CampusSpotV5, id: string, clock: number, rain: boolean): Promise<BanterLine[]> =>
    (await heardAtV5(SPOT_SITES_V5[mark].find((s) => s.id === id)!, clock, rain, 90)).filter((l) => l.spotV5?.mark === mark);
  const wet = await about('autumn_carpet', 'inchon_hill', 14 * 60, true), dry = await about('autumn_carpet', 'inchon_hill', 14 * 60, false);
  assert.ok(wet.length > 3 && wet.every((l) => l.sky === 'rain') && dry.length > 3 && dry.every((l) => l.sky !== 'rain'));
  assert.ok((await about('ceremonial_flags', 'business', 14 * 60, true)).every((l) => l.sky === undefined || l.sky === 'rain'));
  for (const [mark, id] of [['roof_signs', 'pc'], ['smart_crosswalks', 'anam_station_west']] as const) {
    assert.ok((await about(mark, id, 21 * 60, false)).length > 3, id);
    assert.deepEqual([await about(mark, id, 12 * 60, false), await about(mark, id, 12 * 60, true)], [[], []], id);
  }
});

test('105. now and then somebody knows the newest collections, from one look at the save every ten seconds, and nothing is written', async () => {
  openPage();
  const heard = async (answer: () => unknown): Promise<{ about: FameId[]; share: number; lines: number }> => {
    const r = await street({ gapS: [0.3, 0.4], edition: 5 }), count = saved(r, answer);
    crowd(r);
    const lines = listen(r, 400).map(lineOfV5), about = lines.filter((l) => l.fame);
    assert.equal(count.writes, 0);
    assert.ok(count.reads >= 1 && count.reads <= 400 / DEEDS_EVERY_S + 1, count.reads + ' looks');
    r.mod.dispose();
    return { about: [...new Set(about.map((l) => l.fame!))].sort(), share: lines.filter((l) => l.fame || l.deed).length / lines.length, lines: lines.length };
  };
  for (const [what, p, fames] of FAME_SAVES_V5) {
    const one = await heard(progress(p));
    assert.deepEqual(one.about, [...fames].sort(), what);
    assert.ok(one.share > 0.02 && one.share < 0.2, what + ': ' + one.share);
  }
  const all = await heard(progress({ ...FULL, ...FAMOUS, ...FAMOUS_V4, ...FAMOUS_V5 }));
  assert.ok(all.share > 0.03 && all.share < 0.2 && all.about.some((f) => FAMES_V5.includes(f)), all.share + ' ' + all.about.join(' '));
  for (const answer of [progress({}), progress({ [LOST_KEY]: 'x', [TAXI_DONE_KEY]: NaN }), progress(null), () => ({ status: 'corrupt' }), () => { throw new Error('no storage'); }]) {
    const nobody = await heard(answer);
    assert.ok(nobody.lines > 30 && nobody.about.length === 0);
  }
});

test('106. the game itself knows the fifth set, while callers of the sets before hear nothing new', async () => {
  openPage();
  const site = SPOT_SITES_V5.college_monoliths.find((s) => s.id === 'school_of_law')!;
  const heard = async (edition: 2 | 3 | 4 | 'game'): Promise<string[]> => {
    const r = await street(edition === 'game' ? {} : { edition }, [site.x, site.z + 9]);
    saved(r, progress(FAMOUS_V5));
    if (edition === 'game') { r.mod = createModule(r.s) as Rig['mod']; await r.mod.init(); r.system = campusBanterOf(r.s)!; }
    r.env.setClock(20 * 60);
    crowd(r);
    const out = listen({ ...r, run: (seconds, each) => { for (let t = 0; t < seconds; t += DT) { r.mod.frame!.ui!({ frameDt: DT, alpha: 1, tick: 1 }); each?.(t); } } }, 400);
    r.mod.dispose();
    return out;
  };
  const game = (await heard('game')).map(lineOfV5), fresh = new Set(LINES_V5.map((l) => l.id));
  assert.ok(game.some((l) => l.spotV5) && game.some((l) => FAMES_V5.includes(l.fame!)) && game.some((l) => LINES_ALL_V4.includes(l)), 'the game');
  for (const edition of [2, 3, 4] as const) {
    const before = await heard(edition);
    assert.ok(before.length > 30 && before.every((id) => !fresh.has(id)), 'edition ' + edition);
  }
});

test('107. the search for the newest places and a frame of a player on the move leave nothing behind, and a frame takes far less than 0.2 ms', async () => {
  const out = noSpotsV5();
  const search = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) spotsNearV5((i % 900) - 750, (i % 1300) - 600, out); return process.memoryUsage().heapUsed - from; };
  search(50_000);
  const left = Math.min(...Array.from({ length: 5 }, () => Math.abs(search(200_000))));
  assert.ok(left < 200_000, left + ' bytes after 200000 searches');

  openPage();
  const site = SPOT_SITES_V5.autumn_carpet[0]!, r = await street({ edition: 5 }, [site.x, site.z + 9]), count = saved(r, progress(FAMOUS_V5));
  crowd(r, 6);
  r.until(() => r.system.bubbles().length === 1);
  let spent = 0, frames = 0;
  r.run(60, () => { spent += r.system.stats().lastFrameMs; frames++; });
  assert.ok(spent / frames < 0.2, spent / frames + ' ms');
  r.set(r.me, (e) => { e.velocity.x = 7; });
  r.until(() => r.system.bubbles().length === 0, 5);
  const { frame } = r.mod, still = { frameDt: 1e-6, alpha: 1, tick: 1 }, clock = performance.now, reads = count.reads;
  // Reading the clock makes a number in Node, as in test 57.
  performance.now = () => 1.5;
  try {
    const idle = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) frame!.ui!(still); return process.memoryUsage().heapUsed - from; };
    idle(100_000);
    const each = Math.min(...Array.from({ length: 6 }, () => Math.abs(idle(100_000)))) / 100_000;
    assert.ok(each < 2, each + ' bytes in a frame');
    assert.equal(count.reads, reads);
  } finally {
    performance.now = clock;
  }
});

test('108. with all five sets, the same seed still tells the same story and the random numbers of the game stay untouched', async () => {
  openPage();
  const story = async (seed: number): Promise<string> => {
    const { x, z } = SPOT_SITES_V5.ceremonial_flags.find((s) => s.id === 'business')!, r = await street({ gapS: [0.5, 1], edition: 5 }, [x, z + 9]), before = r.random.digest();
    saved(r, progress(FAMOUS_V5));
    r.mod.reset!(seed);
    crowd(r);
    const heard = listen(r, 200);
    assert.equal(r.random.digest(), before);
    assert.ok(heard.some((id) => id.startsWith('ceremonial_flags.')) && heard.some((id) => FAMES_V5.includes(lineOfV5(id).fame!)), heard.join(' '));
    r.mod.dispose();
    return heard.join('|');
  };
  assert.equal(await story(3), await story(3));
  assert.notEqual(await story(3), await story(4));
});
