/**
 * 'campus_banter': which line fits where and when, how many bubbles there are and how often, the free parts of the screen, giving way to
 * everything else, broken numbers, cleaning up, and the wiring patch. Entities, clock and projection are the real ones; the page is a stand-in.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import {
  banterZoneAt, campusBanterOf, CAMPUS_BANTER_CSS, clearance, createCampusBanter, createModule, FAR_M, fits, GAP_S, hudZones, LINES, LinePicker, MARGIN_PX, MAX_BUBBLES,
  MAX_LINE_LENGTH, MODULE_NAME, NEAR_M, overlaps, PERSON_COOLDOWN_S, SHOW_S, sizeOf, ZONE_SHAPES,
} from '../../src/actors/campus_banter/index.ts';
import type { BanterMoment, BanterSystem, Box, CampusBanterOptions } from '../../src/actors/campus_banter/index.ts';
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
