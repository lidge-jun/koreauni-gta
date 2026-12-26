/** The explorer map: its places against the modules that build them, stamps, search, toggles and clicks that mark a destination. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import type { HudState } from '../../src/contracts/hud.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { SavePort } from '../../src/contracts/save.ts';
import { BEST_STREAK_KEY, DONE_KEY, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { COMPLETE_KEY as DRIFT_COMPLETE, DRIFT_ZONES, recordKey as driftKey } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { recordKey, SPEED_TRAPS, starsFor } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { FOUND_KEY, TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { BARISTA_KEY, JOB_SPOTS, PRESS_KEY, PRESS_SITE_KEY, PRESS_SITES, STUDY_KEY } from '../../src/gameplay/campus_jobs/catalog.ts';
import { ALL_SOLVED, QUIZ_SPOTS, SOLVED_KEY } from '../../src/gameplay/campus_quiz/catalog.ts';
import { clockText, COMPLETE_KEY, COURSES, LIMIT_SHARE, recordKey as runKey } from '../../src/gameplay/campus_running_club/catalog.ts';
import { RIDES_KEY, STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { ANAM_12_LANDMARKS, PHOTO_COMPLETE_KEY, PHOTO_COUNT_KEY, photoStampKey } from '../../src/gameplay/photo_challenge/catalog.ts';
import { ALL_TASTED, STALL_SITES, TASTED_KEY, won } from '../../src/places/anam_food_stalls/sites.ts';
import { DISTRICT_LABELS, PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { PROP_SITES as V4_SITES } from '../../src/places/anam_v4_props_b2/sites.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES, READ_KEY } from '../../src/places/campus_boards/sites.ts';
import { ALL_TIPPED, BUSKING_SITES, TIPPED_KEY } from '../../src/places/campus_busking/sites.ts';
import { CATS } from '../../src/places/campus_cat_shelters/cats.ts';
import { ALL_FED, FED_KEY, SHELTER_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { BOOTH_TEXTS } from '../../src/places/campus_club_fair/booths.ts';
import { ALL_VISITED, BOOTH_SITES, VISITED_KEY } from '../../src/places/campus_club_fair/sites.ts';
import { ALL_READ as ALL_PANELS, HISTORY_SITES, READ_KEY as HISTORY_KEY } from '../../src/places/campus_history_walk/sites.ts';
import { HISTORY_STORIES } from '../../src/places/campus_history_walk/stories.ts';
import { MONUMENT_418_SITE } from '../../src/places/campus_monuments/sites.ts';
import { PROP_SITES as SPORT_SITES } from '../../src/places/campus_sports_craft/sites.ts';
import { LINES } from '../../src/places/campus_transit/routes.ts';
import { ALL_SEEN, SEEN_KEY, VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { TRUCK_SITES } from '../../src/places/ku_signature_props/sites.ts';
import { createLandmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { Carto } from '../../src/ui/carto.ts';
import type { HallMark } from '../../src/ui/halls.ts';
import { HALLS } from '../../src/ui/halls.ts';
import { activityPois, arenaPois, bikePois, boardPois, buskingPois, catPois, clubPois, coffeePois, deliveryPois, driftPois, exitPois, historyPois, indexIn, mapPois, patioPois, payphonePois, photoPois, quizPois, runClubPois, search, shuttlePois, speedPois, stallPois, stampedIn, statesIn, stopPois, truckPois, viewPois } from '../../src/ui/map_pois.ts';
import { MapScreen } from '../../src/ui/mapscreen.ts';
import { Guide } from '../../src/ui/waypoint.ts';
import { world } from '../world/load.ts';

// ---- a page small enough for this screen
type Handler = (e: Record<string, unknown>) => void;
class Style { value = ''; }
class Ctx {
  readonly drawn: { image: El; x: number; y: number }[] = []; readonly texts: string[] = []; font = ''; fillStyle = ''; strokeStyle = ''; lineWidth = 1; lineCap = ''; lineJoin = ''; textAlign = ''; textBaseline = '';
  readonly fills: string[] = [];
  drawImage(image: El, x: number, y: number, w: number, h: number): void { this.drawn.push({ image, x: x + w / 2, y: y + h / 2 }); }
  fillText(t: string): void { this.texts.push(t); } strokeText(): void {} measureText(t: string): { width: number } { return { width: t.length * 12 }; }
  fill(): void { this.fills.push(this.fillStyle); } stroke(): void {} fillRect(): void {} strokeRect(): void {} setTransform(): void {} save(): void {} restore(): void {} beginPath(): void {} closePath(): void {} rect(): void {} clip(): void {}
  moveTo(): void {} lineTo(): void {} arc(): void {} roundRect(): void {} bezierCurveTo(): void {} translate(): void {} rotate(): void {} scale(): void {}
}
class El {
  readonly tag: string; readonly attrs = new Map<string, string>(); readonly on = new Map<string, Handler[]>(); kids: (El | string)[] = []; parent: El | null = null; readonly style = new Style();
  checked = false; hidden = false; disabled = false; offsetWidth = 120; offsetHeight = 60; value = ''; scrollTop = 0; width = 0; height = 0; clientWidth = 0; clientHeight = 0; readonly ctx = new Ctx();
  constructor(tag: string) { this.tag = tag; if (tag === 'canvas') { this.clientWidth = 400; this.clientHeight = 300; } }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); if (k === 'checked') this.checked = true; }
  addEventListener(k: string, f: Handler): void { this.on.set(k, [...(this.on.get(k) ?? []), f]); }
  fire(k: string, e: Record<string, unknown> = {}): void { for (const f of this.on.get(k) ?? []) f({ target: this, preventDefault() {}, ...e }); }
  append(...n: (El | string)[]): void { for (const q of n) { if (q instanceof El) q.parent = this; this.kids.push(q); } }
  replaceChildren(...n: (El | string)[]): void { this.kids = []; this.append(...n); }
  get textContent(): string { return this.kids.map((q) => (typeof q === 'string' ? q : q.textContent)).join(''); }
  set textContent(v: string) { this.kids = v ? [v] : []; }
  get isConnected(): boolean { return this.parent ? this.parent.isConnected : this === page.body; }
  remove(): void { if (this.parent) this.parent.kids = this.parent.kids.filter((q) => q !== this); this.parent = null; }
  getContext(): Ctx { return this.ctx; } getBoundingClientRect(): { x: number; y: number } { return { x: 0, y: 0 }; } setPointerCapture(): void {} matches(): boolean { return false; }
  all(f: (e: El) => boolean): El[] { return this.kids.flatMap((q) => (typeof q === 'string' ? [] : [...(f(q) ? [q] : []), ...q.all(f)])); }
  has(c: string): boolean { return (this.attrs.get('class') ?? '').split(' ').includes(c); }
}
const page = { body: new El('body'), head: new El('head'), keys: [] as Handler[], /** everything the screen listens for on the window */ heard: new Set<string>(), active: null as El | null };
const globals: Record<string, unknown> = {
  document: { createElement: (t: string) => new El(t), createElementNS: (_: string, t: string) => new El(t), get head() { return page.head; }, getElementById: (id: string) => page.head.all((e) => e.attrs.get('id') === id)[0] ?? null, get activeElement() { return page.active; } },
  addEventListener: (k: string, f: Handler) => { page.heard.add(k); if (k === 'keydown') page.keys.push(f); }, removeEventListener: (_: string, f: Handler) => { page.keys = page.keys.filter((q) => q !== f); },
  Path2D: class { moveTo(): void {} lineTo(): void {} closePath(): void {} }, devicePixelRatio: 1,
};
const kept = new Map<string, PropertyDescriptor | undefined>();
before(() => { for (const [k, v] of Object.entries(globals)) { kept.set(k, Object.getOwnPropertyDescriptor(globalThis, k)); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); } });
after(() => { for (const [k, d] of kept) { if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]; } });
beforeEach(() => { page.body = new El('body'); page.head = new El('head'); page.keys = []; page.heard.clear(); page.active = null; });

// ---- the screen over the real map
const saved = (progress: Record<string, number> | null): Pick<SavePort, 'read'> => ({ read: () => (progress ? { status: 'ok', save: { progress } as never } : { status: 'empty' }) });
const START = { x: -60, z: 40 }, W = 400, H = 300;
const inside = (id: string): { x: number; z: number } => { const ring = world.buildings.find((b) => b.id === id)!.ring, xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]); return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 }; };
function open(o: { progress?: Record<string, number> | null; markers?: HudState['markers']; at?: { x: number; z: number }; halls?: boolean } = {}) {
  const progress = { now: o.progress ?? null }, hud = emptyHud(); hud.markers.push(...(o.markers ?? [])); const player = { position: { x: (o.at ?? START).x, y: 0, z: (o.at ?? START).z }, yaw: 0, vehicle: null };
  const s = { world, hud, entities: { playerId: 1, get: () => player }, save: { read: () => saved(progress.now).read() } } as unknown as Services;
  const halls: HallMark[] = o.halls === false ? [] : HALLS.filter((q) => q.buildings.length && world.buildings.some((b) => b.id === q.buildings[0])).map((hall) => { const at = inside(hall.buildings[0]); return { hall, ...at, doors: [at] }; });
  const guide = new Guide(s), closed = { times: 0 }, map = new MapScreen(s, new Carto(world), guide, halls, () => { closed.times++; }), root = map.root as unknown as El; page.body.append(root); map.open(); map.frame();
  const canvas = root.all((e) => e.tag === 'canvas')[0], find = root.all((e) => e.tag === 'input' && e.attrs.get('type') === 'search')[0];
  return {
    map, root, guide, hud, progress, canvas, find, closed,
    places: () => root.all((e) => e.has('place')), group: (k: string) => root.all((e) => e.attrs.get('data-group') === k)[0], heading: () => root.all((e) => e.tag === 'h3')[0].textContent,
    ask(q: string) { find.value = q; find.fire('input'); return this.places(); },
    toggle(row: El, on: boolean) { const box = row.all((e) => e.tag === 'input')[0]; box.checked = on; box.fire('change'); canvas.ctx.drawn.length = canvas.ctx.texts.length = 0; map.frame(); },
    click(x: number, y: number) { canvas.fire('pointerdown', { clientX: x, clientY: y, pointerId: 1 }); canvas.fire('pointerup', { clientX: x, clientY: y, pointerId: 1 }); },
    repaint() { canvas.ctx.drawn.length = canvas.ctx.texts.length = 0; map.pan(0, 0); map.frame(); return canvas.ctx; },
    key(e: Record<string, unknown>) { const seen = { stopped: false, prevented: false }; for (const f of [...page.keys]) f({ isComposing: false, keyCode: 0, repeat: false, target: find, stopImmediatePropagation() { seen.stopped = true; }, preventDefault() { seen.prevented = true; }, ...e }); return seen; },
  };
}
const label = (row: El): string => { const q = row.all((e) => e.has('mx-label'))[0].kids[0]; return typeof q === 'string' ? q : q.textContent; };
const near = (a: { x: number; z: number } | null, b: { x: number; z: number }, m = 0): void => { assert.ok(a && Math.hypot(a.x - b.x, a.z - b.z) <= m, JSON.stringify([a, b])); };

// ---- one source for every coordinate
test('the twelve landmarks stand where photo_challenge has them, in its order', () => {
  const list = photoPois(); assert.equal(list.length, 12);
  list.forEach((p, i) => { const l = ANAM_12_LANDMARKS[i]; assert.deepEqual([p.id, p.name, p.x, p.z, p.group], [l.id, l.name, l.at[0], l.at[1], 'photo12']); });
});
test('the 4.18 monument is one mark, at the place where campus_monuments builds it', () => {
  const list = mapPois(world).filter((p) => p.name.includes('기념탑')); assert.equal(list.length, 1); near(list[0], MONUMENT_418_SITE); assert.equal(list[0].id, MONUMENT_418_SITE.id);
});
test('the ten subway exits are those that landmark_craft builds canopies for', async () => {
  const craft = createLandmarkCraft({ scene: new Scene(), world, camera: new PerspectiveCamera(), environment: { night: 0, wetness: 0 } } as unknown as Services); await craft.init();
  const built = [...craft.system!.subwayExits].sort((a, b) => (a.id < b.id ? -1 : 1)), list = exitPois(world); craft.dispose(); assert.equal(list.length, 10);
  assert.deepEqual(list.map((p) => [p.id, p.name, p.x, p.z, p.number]), built.map((e) => [e.id, `${e.stationName} ${e.exitRef}번 출구`, e.rawX, e.rawZ, e.exitRef]));
});
test('every stop of the shuttle, 273 and 144 is on the map, and a shared kerb has one mark', () => {
  const list = stopPois(), all = LINES.flatMap((l) => l.stops.map((q) => ({ l, q })));
  for (const { l, q } of all) { const p = list.filter((v) => v.x === q.at[0] && v.z === q.at[1]); assert.equal(p.length, 1, q.name); assert.ok(p[0].words.includes(l.label) && p[0].words.includes(q.name), q.name); }
  assert.equal(list.length, new Set(all.map(({ q }) => q.at.join())).size); assert.equal(list.find((p) => p.name.startsWith('안암역(정경대학후문)'))?.note, '셔틀 · 273번 버스');
});
test('all places have ids of their own, lie on the map and can be walked to', () => {
  const list = mapPois(world), b = world.bounds; assert.equal(new Set(list.map((p) => p.id)).size, list.length);
  for (const p of list) { assert.ok(p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ, p.name); }
  const m = open({ halls: false }); for (const p of list) { m.ask(p.name).find((e) => label(e) === p.name)!.fire('click'); assert.equal(m.guide.target?.label, p.name); near(m.guide.target, p, 1.5); assert.ok(m.guide.route, p.name); }
});
test('the catalogue holds no coordinate of its own', () => { assert.doesNotMatch(readFileSync(new URL('../../src/ui/map_pois.ts', import.meta.url), 'utf8'), /\b(?:x|z|at)\s*:\s*\[?\s*-?\d|\[\s*-?\d+\.\d+\s*,/); });

// ---- stamps
test('stamps come from the photo12 keys of the save, and a missing or damaged save has none', () => {
  assert.deepEqual([...stampedIn(saved({ [photoStampKey('main_gate')]: 1, [photoStampKey('squirrel_statue')]: 0, [PHOTO_COUNT_KEY]: 7, [PHOTO_COMPLETE_KEY]: 1, 'shop.cu': 1 }))], ['main_gate']);
  assert.equal(stampedIn(saved(null)).size, 0); assert.equal(stampedIn({ read: () => ({ status: 'corrupt' }) }).size, 0);
});
test('the sidebar counts the stamps and the list says which landmarks are done', () => {
  const m = open({ progress: { 'photo12.main_gate': 1, 'photo12.tiger_statue': 1 } }); assert.ok(m.group('photo12').textContent.endsWith('안암 12경2/12'));
  const row = (n: string): string => m.places().find((e) => label(e) === n)!.textContent; assert.match(row('고려대 정문'), /✓.*촬영 완료/); assert.match(row('다람쥐상'), /미촬영/); assert.doesNotMatch(row('다람쥐상'), /✓/);
});
test('a stamp that arrives while the map is open shows without opening it again', (t) => {
  let now = 1000; t.mock.method(performance, 'now', () => now); const m = open(); assert.ok(m.group('photo12').textContent.endsWith('0/12'));
  m.progress.now = { 'photo12.main_hall': 1 }; now += 200; m.map.frame(); assert.ok(m.group('photo12').textContent.endsWith('0/12')); now += 1200; m.map.frame(); assert.ok(m.group('photo12').textContent.endsWith('1/12'));
});
test('a photographed landmark has a golden seal and one still to photograph a crimson one', () => {
  const m = open({ progress: { 'photo12.monument_418': 1 }, at: MONUMENT_418_SITE, halls: false }), at = (x: number, y: number) => m.canvas.ctx.drawn.find((d) => Math.hypot(d.x - x, d.y - y) < 2)!.image.ctx.fills;
  assert.ok(at(W / 2, H / 2).includes('#b98a2b')); const p = photoPois().find((q) => q.id === 'tiger_statue')!, k = 1.25, fills = at(W / 2 + (p.x - MONUMENT_418_SITE.x) * k, H / 2 + (p.z - MONUMENT_418_SITE.z) * k); assert.ok(fills.includes('#8b0029') && !fills.includes('#b98a2b'));
});

// ---- search
test('hangul is found by syllables, by initials and while the last syllable is still being typed', () => {
  assert.equal(indexIn('중앙도서관', '도서'), 2); assert.equal(indexIn('중앙도서관', 'ㅈㅇㄷㅅㄱ'), 0); assert.equal(indexIn('안암병원', '안아'), 0); assert.equal(indexIn('아마추어', '암'), 0); assert.equal(indexIn('4.18 기념탑', '418기념'), 0); assert.equal(indexIn('LG-POSCO경영관', 'lg posco'), 0);
  assert.equal(indexIn('안암병원', '아암'), -1); assert.equal(indexIn('본관', '  '), -1); assert.equal(indexIn('본관', '본관앞'), -1);
});
test('the exact name comes first, then beginnings, then what contains it, then other words', () => {
  const v = (label: string, d: number, words: string[] = []) => ({ label, d, words }); assert.deepEqual(search([v('카페', 1, ['정문']), v('고려대 정문', 2), v('정문 광장', 9), v('정문', 50)], '정문').map((q) => q.label), ['정문', '정문 광장', '고려대 정문', '카페']);
});
test('the search finds buildings, landmarks, stations, stops and markers, also those that are not ticked', () => {
  const m = open({ markers: [{ id: 'a', kind: 'shop', position: { x: -400, y: 0, z: 400 }, label: '팡이네 분식' }] }); m.toggle(m.group('photo12'), false); m.toggle(m.group('transit'), false);
  const first = (q: string): string => label(m.ask(q)[0]); assert.equal(first('본관'), '본관'); assert.equal(first('화정체육관'), '화정체육관'); assert.equal(first('다람쥐'), '다람쥐상'); assert.equal(first('고려대역 3'), '고려대역 3번 출구'); assert.equal(first('팡이'), '팡이네 분식'); assert.equal(first('참살이길'), '참살이길');
  const bus = m.ask('144').map(label); assert.deepEqual(bus.sort(), stopPois().filter((p) => p.note.includes('144')).map((p) => p.name).sort()); assert.equal(m.heading(), `검색 결과 ${bus.length}곳`);
  assert.equal(m.ask('없는곳이다').length, 0); assert.match(m.root.all((e) => e.has('empty'))[0].textContent, /없는곳이다/); m.ask(''); assert.equal(m.heading(), '가까운 곳'); assert.ok(m.places().length > 20);
});
test('a click on a result moves the sheet there and marks the destination', () => {
  const m = open({ halls: false }), stop = stopPois().find((p) => p.name.startsWith('안암오거리'))!; m.ask('안암오거리')[0].fire('click'); near(m.guide.target, stop); assert.equal(m.guide.target!.label, stop.name); assert.ok(m.guide.route!.length > 1);
  m.map.frame(); m.guide.set(null); m.map.confirm(); near(m.guide.target, stop);
});
test('a closed building is marked at the street beside it, so that a way leads there', () => {
  const m = open(); for (const n of ['화정체육관', '우당교양관', '일반대학원']) { m.ask(n)[0].fire('click'); assert.equal(m.guide.target!.label, n); assert.equal(world.buildingAt(m.guide.target!.x, m.guide.target!.z)?.name === n, false, n); assert.ok(m.guide.route, n); }
});

// ---- toggles and clicks
test('the two new toggles take their seals and list entries away and bring them back', () => {
  const m = open({ halls: false }), size = (g: string): number => { const names = new Set(mapPois(world).filter((p) => p.group === g).map((p) => p.name)); return m.places().filter((e) => names.has(label(e))).length; }, full = m.repaint().drawn.length;
  assert.deepEqual([size('photo12'), size('transit')], [12, 20]); m.toggle(m.group('photo12'), false); const less = m.canvas.ctx.drawn.length; assert.ok(less < full); assert.deepEqual([size('photo12'), size('transit')], [0, 20]);
  m.toggle(m.group('transit'), false); assert.equal(m.canvas.ctx.drawn.length, 0); assert.deepEqual([size('photo12'), size('transit')], [0, 0]); m.toggle(m.group('photo12'), true); m.toggle(m.group('transit'), true); assert.equal(m.canvas.ctx.drawn.length, full); assert.deepEqual([size('photo12'), size('transit')], [12, 20]);
});
test('a click on the seal of a landmark, an exit or a stop marks it at once', () => {
  for (const p of [photoPois()[8], exitPois(world)[1], stopPois().find((q) => q.name.startsWith('북문'))!]) { const m = open({ at: p, halls: false }); m.click(W / 2 + 6, H / 2 - 6); assert.equal(m.guide.target?.label, p.name); near(m.guide.target, p); m.click(W / 2, H / 2); near(m.guide.target, p); }
});
test('a seal that is not shown cannot be clicked', () => { const p = photoPois()[8], m = open({ at: p, halls: false }); m.toggle(m.group('photo12'), false); m.click(W / 2, H / 2); assert.notEqual(m.guide.target?.label, p.name); });
test('a marker of the game keeps its click beside a landmark', () => {
  const p = photoPois()[8], m = open({ at: p, halls: false, markers: [{ id: 'o', kind: 'objective', position: { x: p.x, y: 0, z: p.z }, label: '할 일' }] }); m.click(W / 2, H / 2); assert.equal(m.guide.target?.label, '할 일');
});

// ---- what was there before
test('the screen keeps its interface: open, focused, pan, zoom, confirm, frame, and the button that closes it', () => {
  const m = open({ halls: false }); assert.equal((m.root.attrs.get('class') ?? '').includes('mapscreen'), true); assert.equal(m.map.focused, false); page.active = m.canvas; assert.equal(m.map.focused, true);
  m.toggle(m.group('photo12'), false); m.toggle(m.group('transit'), false); m.map.confirm(); near(m.guide.target, START, 0.01); m.guide.set(null); m.map.zoom(2); m.map.pan(1, 0); m.map.frame(); m.map.confirm(); near(m.guide.target, { x: START.x + 70 / 2.5, z: START.z }, 0.01);
  m.map.confirm(); assert.equal(m.guide.target, null); m.root.all((e) => e.has('main'))[0].fire('click'); assert.equal(m.closed.times, 1);
});
test('opening the map again starts with an empty search around the player', () => { const m = open(); m.ask('본관'); m.map.open(); assert.equal(m.find.value, ''); assert.equal(m.heading(), '가까운 곳'); });
test('M types into the search instead of closing the map, and the keys that move or leave still pass', () => {
  const m = open(); assert.ok(m.key({ code: 'KeyM' }).stopped); assert.ok(m.key({ code: 'ArrowLeft' }).stopped); assert.ok(m.key({ code: 'Enter', isComposing: true }).stopped); assert.equal(m.guide.target === null, true);
  for (const code of ['Tab', 'ArrowDown', 'ArrowUp', 'Escape']) assert.equal(m.key({ code }).stopped, false, code); assert.equal(m.key({ code: 'KeyM', target: m.canvas }).stopped, false);
  m.ask('다람쥐상'); assert.ok(m.key({ code: 'Enter' }).stopped); assert.equal(m.guide.target?.label, '다람쥐상'); assert.ok(m.key({ code: 'Escape' }).stopped); assert.equal(m.find.value, ''); assert.equal(m.key({ code: 'Escape' }).stopped, false);
});
test('the key listener goes when the screen has left the page', () => { const m = open(); m.key({ code: 'KeyA' }); assert.equal(page.keys.length, 1); m.root.remove(); m.key({ code: 'KeyA' }); assert.equal(page.keys.length, 0); });
test('one style sheet serves every screen, and its rules stay inside the map', () => {
  open(); open(); const sheets = page.head.all((e) => e.tag === 'style'); assert.equal(sheets.length, 1); const css = sheets[0].textContent; for (const c of ['#8b0029', '#f6f1e7', '#1a1715']) assert.ok(css.includes(c), c);
  for (const [, rule] of css.replace(/@media[^{]*\{/g, '').matchAll(/([^{}]+)\{/g)) for (const part of rule.split(/,(?![^(]*\))/)) assert.ok(part.trim().startsWith(':where(.mapscreen) '), part);
});
// ---- what there is to do on the campus: stalls, speed cameras, notice boards, jobs and sports
const NIGHT = [...stallPois(), ...speedPois()], CAMPUS = [...boardPois(), ...activityPois()], poi = (id: string) => { const p = mapPois(world).find((q) => q.id === id); assert.ok(p, id); return p; };
const rows = (m: ReturnType<typeof open>, list: readonly { name: string }[]): number => { const names = new Set(list.map((p) => p.name)); return m.places().filter((e) => names.has(label(e))).length; };
const note = (row: El): string => row.all((e) => e.has('mx-label'))[0].all((e) => e.tag === 'small')[0].textContent;
const tip = (m: ReturnType<typeof open>): El => m.root.all((e) => e.has('mx-tip'))[0];
/** Where a place lies on the sheet after the map has moved to it at the scale it opens with: in the middle, or as near to it as the edge of the map allows. */
const onSheet = (p: { x: number; z: number }): [number, number] => { const k = 1.25, b = world.bounds, off = (v: number, a: number, c: number, view: number): number => (v - Math.min(c - view / 2 / k, Math.max(a + view / 2 / k, v))) * k; return [W / 2 + off(p.x, b.minX, b.maxX, W), H / 2 + off(p.z, b.minZ, b.maxZ, H)]; };
test('the five food stalls stand where their module builds them, with menu and price', () => {
  assert.equal(stallPois().length, 5); assert.deepEqual(stallPois().map((p) => [p.name, p.x, p.z, p.group]), STALL_SITES.map((s) => [s.label, s.x, s.z, 'night'])); STALL_SITES.forEach((s, i) => { assert.equal(stallPois()[i].note, `${s.menu} ${won(s.priceWon)}`); }); assert.equal(stallPois()[0].note, '고대토스트 ₩3,500');
});
test('the six speed cameras stand at the middle of their gates', () => {
  assert.equal(speedPois().length, 6); assert.deepEqual(speedPois().map((p) => [p.name, p.x, p.z, p.group]), SPEED_TRAPS.map((t) => [t.name, t.at[0], t.at[1], 'night']));
});
test('the eight notice boards stand where campus_boards has them', () => {
  assert.equal(boardPois().length, 8); assert.deepEqual(boardPois().map((p) => [p.name, p.x, p.z, p.group]), BOARD_SITES.map((s) => [`${s.label} 게시판`, s.x, s.z, 'campus']));
});
test('jobs, reporting sites and sports stand where their modules have them, and no two of the campus layer share a place', () => {
  assert.deepEqual(activityPois().map((p) => [p.x, p.z]), [...JOB_SPOTS, ...PRESS_SITES, ...SPORT_SPOTS].map((s) => [s.at[0], s.at[1]])); assert.equal(activityPois().length, 14);
  CAMPUS.forEach((p, i) => { for (const q of CAMPUS.slice(0, i)) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 4, `${p.name} ${q.name}`); });
});
test('each bit of stalls.tasted belongs to its own stall', () => {
  for (const s of STALL_SITES) { const now = statesIn(saved({ [TASTED_KEY]: 1 << s.index })); assert.deepEqual(stallPois().filter((p) => now.get(p.id)!.done).map((p) => p.name), [s.label]); }
  const now = statesIn(saved({ [TASTED_KEY]: ALL_TASTED })); for (const p of stallPois()) assert.equal(now.get(p.id)!.text, '시식 완료'); assert.equal(statesIn(saved(null)).get(stallPois()[0].id)!.text, '미시식');
});
test('each bit of boards.read belongs to its own board', () => {
  for (const s of BOARD_SITES) { const now = statesIn(saved({ [READ_KEY]: 1 << s.index })); assert.deepEqual(boardPois().filter((p) => now.get(p.id)!.done).map((p) => p.id), [`board_${s.id}`]); }
  const now = statesIn(saved({ [READ_KEY]: 1 })); assert.equal(now.get('board_minju_plaza')!.text, '열람 완료'); assert.equal(now.get('board_chamsari_plaza')!.text, '미열람');
});
test('a speed camera shows the stars and the best speed of its record', () => {
  for (const t of SPEED_TRAPS) t.starsKmh.forEach((kmh, i) => { for (const [tenths, stars] of [[kmh * 10 - 1, i], [kmh * 10, i + 1]]) { const v = statesIn(saved({ [recordKey(t.id)]: tenths })).get(`speedtrap_${t.id}`)!; assert.equal(v.stars, stars); assert.equal(v.stars, starsFor(t, tenths)); assert.equal(v.done, stars === 3); assert.equal(v.text, `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} 최고 ${(tenths / 10).toFixed(1)}km/h`); } });
  assert.deepEqual(statesIn(saved({})).get('speedtrap_goryeodaero'), { done: false, stars: 0, text: '☆☆☆ 기록 없음' });
});
test('jobs count their shifts, sports show their record, and the open assignment is told from the other sites', () => {
  const now = statesIn(saved({ [BARISTA_KEY]: 3, [STUDY_KEY]: 0, [PRESS_KEY]: 2, [PRESS_SITE_KEY]: 4, 'sports.hoops': 4, 'sports.sprint': 31.25, 'sports.stairs': 60 })), text = (id: string): string => now.get(id)!.text;
  assert.deepEqual(['job_cafe_chamsari', 'job_cafe_anam', 'job_study_library', 'job_press_minju', 'sport_hoops', 'sport_sprint', 'sport_stairs'].map(text), ['근무 3회', '근무 3회', '아직 안 함', '기사 2건', '최고 4/5골', '최고 31.25초', '최고 60계단']);
  assert.deepEqual(PRESS_SITES.filter((s) => text(`press_${s.id}`) === '지금 맡은 취재').map((s) => s.id), [PRESS_SITES[3].id]);
});
test('damaged values count as nothing, and the map still opens', () => {
  const keys = [TASTED_KEY, READ_KEY, ...SPEED_TRAPS.map((t) => recordKey(t.id)), BARISTA_KEY, STUDY_KEY, PRESS_KEY, PRESS_SITE_KEY, ...SPORT_SPOTS.map((s) => s.progressKey), photoStampKey('main_gate')], none = statesIn(saved({}));
  for (const bad of [NaN, -1, -Infinity, Infinity, '7', null, {}, true]) { const progress = Object.fromEntries(keys.map((k) => [k, bad])) as Record<string, number>; assert.deepEqual(statesIn(saved(progress)), none, String(bad)); const m = open({ progress }); assert.ok(m.group('night').textContent.endsWith('시식 0/5 · ★0/18'), String(bad)); assert.ok(m.group('campus').textContent.endsWith('열람 0/8')); }
  for (const mask of [1.5, 32, 1e9]) assert.equal(stallPois().filter((p) => statesIn(saved({ [TASTED_KEY]: mask })).get(p.id)!.done).length, 0, String(mask)); assert.equal(boardPois().filter((p) => statesIn(saved({ [READ_KEY]: 256 })).get(p.id)!.done).length, 0);
  assert.deepEqual(statesIn({ read: () => ({ status: 'corrupt' }) }), none); assert.deepEqual(statesIn({ read: () => ({ status: 'ok', save: {} as never }) }), none); assert.equal(statesIn(saved({ 'speedtrap.goryeodaero': 1e12 })).get('speedtrap_goryeodaero')!.text, '★★★ 최고 300.0km/h');
});
test('the two campus layers start unticked, so the map opens as it did before', () => {
  const m = open(); for (const g of ['night', 'campus']) assert.equal(m.group(g).all((e) => e.tag === 'input')[0].checked, false, g); for (const g of ['photo12', 'transit']) assert.equal(m.group(g).all((e) => e.tag === 'input')[0].checked, true, g); assert.deepEqual([rows(m, NIGHT), rows(m, CAMPUS)], [0, 0]);
});
test('each campus layer brings its own seals and list entries and takes them away again', () => {
  const m = open({ halls: false, at: { x: -410, z: 470 } }), before = m.repaint().drawn.map((d) => [d.x, d.y]); m.toggle(m.group('night'), true); assert.deepEqual([rows(m, NIGHT), rows(m, CAMPUS)], [11, 0]); const night = m.canvas.ctx.drawn.length; assert.ok(night > before.length);
  m.toggle(m.group('campus'), true); assert.deepEqual([rows(m, NIGHT), rows(m, CAMPUS)], [11, 22]); assert.ok(m.canvas.ctx.drawn.length > night); m.toggle(m.group('night'), false); assert.deepEqual([rows(m, NIGHT), rows(m, CAMPUS)], [0, 22]);
  m.toggle(m.group('campus'), false); assert.deepEqual([rows(m, NIGHT), rows(m, CAMPUS)], [0, 0]); assert.deepEqual(m.canvas.ctx.drawn.map((d) => [d.x, d.y]), before);
});
test('ticks stay as they were left when the map is opened again', () => { const m = open(); m.toggle(m.group('night'), true); m.map.open(); assert.equal(rows(m, NIGHT), 11); assert.equal(rows(m, CAMPUS), 0); });
test('stalls, cameras, boards, jobs and sports are found by name, menu, initials and half typed syllables while their layers are off', () => {
  const m = open(), cases: [string, string][] = [
    ['고대토스트', '고대토스트 카트'], ['ㄱㄷㅌㅅㅌ', '고대토스트 카트'], ['붕어빵', '붕어빵·호떡 리어카'], ['붕어빠', '붕어빵·호떡 리어카'], ['포장마차', '주황 포장마차'], ['가락우동', '주황 포장마차'], ['떡볶이', '고시촌 분식 매대'], ['ㅋㅂ', '야간 컵밥 카트'], ['컵바', '야간 컵밥 카트'],
    ['ㄱㄹㄷㄹ', '고려대로 정문 직선'], ['단속', '개운사길 커브 탈출'], ['스피드 단소', '종암로 법후 앞 직선'], ['ㄱㅅㅍ', '민주광장 게시판'], ['게시파', '법후 초입 게시판'], ['ㅂㄹㅅㅌ', '참살이길 카페 테라스'], ['알바', '안암역 카페 테라스'], ['농구', '농구 자유투'], ['농ㄱ', '농구 자유투'], ['스프린트', '200m 스프린트'], ['취재', '호상 취재 현장'],
  ];
  for (const [q, name] of cases) assert.ok(m.ask(q).map(label).includes(name), `${q}: ${m.ask(q).map(label).join()}`); assert.equal(m.ask('야식 포차').length, 5); assert.equal(m.ask('스피드 단속').length, 6); assert.equal(m.ask('고대 게시판').length, 8);
});
test('a result says what the place offers and how far the player is', () => {
  const m = open({ progress: { [TASTED_KEY]: 1, 'speedtrap.goryeodaero': 634, [READ_KEY]: 1 } }), line = (q: string): string => note(m.ask(q).find((e) => label(e).startsWith(q))!);
  assert.equal(line('고대토스트 카트'), '고대토스트 ₩3,500 · 시식 완료'); assert.equal(line('야간 컵밥'), '스팸마요 컵밥 ₩4,000 · 미시식'); assert.equal(line('고려대로 정문'), '스피드 단속 45/60/75km/h · ★★☆ 최고 63.4km/h'); assert.equal(line('민주광장 게시판'), '고대 게시판 · 열람 완료');
});
test('a click on a result marks the place and moves the sheet there although its layer is off', () => {
  for (const p of [...NIGHT, ...CAMPUS]) {
    const m = open({ halls: false }); m.ask(p.name).find((e) => label(e) === p.name)!.fire('click'); near(m.guide.target, p); assert.equal(m.guide.target!.label, p.name); assert.equal(m.group(p.group).all((e) => e.tag === 'input')[0].checked, false);
    m.guide.set(null); for (const g of ['photo12', 'transit']) m.toggle(m.group(g), false); m.toggle(m.group(p.group), true); const [cx, cy] = onSheet(p); // Its seal is there, moved aside by one width at most where another place is right beside it.
    assert.ok(m.repaint().drawn.filter((d) => Math.max(Math.abs(d.x - cx), Math.abs(d.y - cy)) < 25).some((d) => { m.guide.set(null); m.click(d.x, d.y); return m.guide.target?.label === p.name; }), p.name);
  }
});
test('of equally good results the places come before what there is to do at them, so Enter leads where it did before', () => {
  const m = open(); for (const [q, name] of [['안암오거리', '안암오거리 정류장'], ['본관', '본관'], ['참살이길', '참살이길'], ['중앙도서관', '중앙도서관']]) { m.ask(q); m.key({ code: 'Enter' }); assert.equal(m.guide.target?.label, name); }
  const v = (label: string, d: number, late?: boolean) => ({ label, d, late }); assert.deepEqual(search([v('정문 포차', 1, true), v('정문 광장', 9), v('정문', 50, true)], '정문').map((q) => q.label), ['정문', '정문 광장', '정문 포차']);
});
test('a click on a seal of a ticked campus layer marks it, and an unticked one cannot be clicked', () => {
  for (const id of ['stall_tent_anam_station', 'speedtrap_gaeunsa_curve', 'board_main_hall_walk', 'job_cafe_anam', 'sport_hoops']) {
    const p = poi(id), m = open({ at: p, halls: false }); m.click(W / 2, H / 2); assert.notEqual(m.guide.target?.label, p.name, id); m.guide.set(null); m.toggle(m.group(p.group), true); m.click(W / 2 + 5, H / 2 - 5); assert.equal(m.guide.target?.label, p.name); near(m.guide.target, p);
  }
});
test('a reporting site at the very place of a landmark has a seal of its own beside it, and no seal covers another', () => {
  const p = poi('press_inchon_hall'), m = open({ at: p }); m.toggle(m.group('night'), true); m.toggle(m.group('campus'), true); m.guide.set(null); const seals = m.repaint().drawn.map((d) => [d.x, d.y]);
  assert.ok(seals.length > 4); seals.forEach((a, i) => { for (const b of seals.slice(0, i)) assert.ok(Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) >= 22, JSON.stringify([a, b])); });
  const picked = new Set(seals.filter(([x, y]) => Math.hypot(x - W / 2, y - H / 2) < 60).map(([x, y]) => { m.guide.set(null); m.click(x, y); return m.guide.target?.label; })); assert.ok(picked.has('인촌기념관 취재 현장'), [...picked].join()); assert.ok(picked.has(photoPois().find((q) => q.x === p.x && q.z === p.z)!.name), [...picked].join());
});
test('names never push the seal of a ticked campus layer off the map', () => {
  for (const p of [...NIGHT, ...CAMPUS]) { const m = open({ at: p }); m.toggle(m.group('night'), true); m.toggle(m.group('campus'), true); const seen = new Set<string | undefined>(); for (const { x, y } of m.repaint().drawn) { m.guide.set(null); m.click(x, y); seen.add(m.guide.target?.label); } assert.ok(seen.has(p.name), p.name); }
});
test('the pointer over a seal shows menu, price and state, and the note goes with the pointer or the layer', () => {
  const p = poi('stall_toast_main_gate'), m = open({ at: p, halls: false, progress: { [TASTED_KEY]: 1 } }), over = (x: number, y: number): void => { m.canvas.fire('pointermove', { clientX: x, clientY: y, pointerId: 1 }); }; assert.equal(tip(m).hidden, true); m.toggle(m.group('photo12'), false); m.toggle(m.group('night'), true); over(W / 2, H / 2);
  assert.equal(tip(m).hidden, false); assert.deepEqual(tip(m).kids.map((q) => (q as El).textContent), ['고대토스트 카트', '고대토스트 ₩3,500', '시식 완료 ✓']); over(5, H - 5); assert.equal(tip(m).hidden, true);
  over(W / 2, H / 2); m.canvas.fire('pointerleave', { pointerType: 'mouse' }); assert.equal(tip(m).hidden, true); over(W / 2, H / 2); m.toggle(m.group('night'), false); assert.equal(tip(m).hidden, true);
  const t = poi('speedtrap_anamro_plaza'), n = open({ at: t, halls: false, progress: { 'speedtrap.anamro_plaza': 741 } }); n.toggle(n.group('night'), true); n.canvas.fire('pointermove', { clientX: W / 2, clientY: H / 2, pointerId: 1 }); assert.match(tip(n).textContent, /안암로 중앙광장 앞.*★★★ 최고 74\.1km\/h ✓/);
});
test('progress that arrives while the map is open shows in the ticks and the list', (t) => {
  let now = 1000; t.mock.method(performance, 'now', () => now); const m = open(); m.toggle(m.group('night'), true); assert.ok(m.group('night').textContent.endsWith('시식 0/5 · ★0/18')); const line = (n: string): string => m.places().find((e) => label(e) === n)!.textContent; assert.match(line('주황 포장마차'), /미시식/);
  m.progress.now = { [TASTED_KEY]: 4, [READ_KEY]: 3, 'speedtrap.gaeunsa_curve': 500 }; now += 1500; m.map.frame(); assert.ok(m.group('night').textContent.endsWith('시식 1/5 · ★2/18')); assert.ok(m.group('campus').textContent.endsWith('열람 2/8')); assert.match(line('주황 포장마차'), /✓.*시식 완료/); assert.match(line('개운사길 커브 탈출'), /★★☆ 최고 50\.0km\/h/);
  // The same number of stars, but a better speed.
  m.progress.now = { ...m.progress.now, 'speedtrap.gaeunsa_curve': 555 }; now += 1500; m.map.frame(); assert.match(line('개운사길 커브 탈출'), /★★☆ 최고 55\.5km\/h/);
});
test('what is done has a golden edge, and a camera has one gold star for each it has given', () => {
  const fills = (id: string, progress: Record<string, number>): string[] => { const p = poi(id), m = open({ at: p, halls: false, progress }); for (const g of ['photo12', 'transit']) m.toggle(m.group(g), false); m.toggle(m.group(p.group), true); return m.canvas.ctx.drawn.find((d) => Math.hypot(d.x - onSheet(p)[0], d.y - onSheet(p)[1]) < 1)!.image.ctx.fills; }, gold = (f: string[]): number => f.filter((c) => c === '#b98a2b').length;
  assert.equal(gold(fills('stall_cupbap_aegineung', {})), 0); assert.equal(gold(fills('stall_cupbap_aegineung', { [TASTED_KEY]: 16 })), 1); assert.equal(gold(fills('board_beophu_entry', { [READ_KEY]: 64 })), 1); assert.ok(fills('board_beophu_entry', {}).includes('#1a1715'));
  const t = SPEED_TRAPS[4]; assert.equal(gold(fills('speedtrap_jongamro_beophu', {})), 0); t.starsKmh.forEach((kmh, i) => { assert.equal(gold(fills('speedtrap_jongamro_beophu', { [recordKey(t.id)]: kmh * 10 })), i === 2 ? 4 : i + 1); });
});
test('when the page lets go of the screen nothing of it stays behind, and a new one starts afresh', () => {
  const m = open({ at: poi('stall_toast_main_gate') }); m.toggle(m.group('night'), true); m.toggle(m.group('campus'), true); m.canvas.fire('pointermove', { clientX: W / 2, clientY: H / 2, pointerId: 1 }); m.key({ code: 'KeyA' }); assert.deepEqual([...page.heard], ['keydown']); assert.equal(page.keys.length, 1);
  m.root.remove(); m.key({ code: 'KeyA' }); assert.equal(page.keys.length, 0); assert.equal(page.body.kids.length, 0);
  const n = open(); assert.equal(page.keys.length, 1); assert.equal(tip(n).hidden, true); assert.equal(n.group('night').all((e) => e.tag === 'input')[0].checked, false); assert.equal(page.head.all((e) => e.tag === 'style').length, 1);
});
// ---- shuttle stops, viewpoints and quiz places
const OUTINGS = [...shuttlePois(), ...viewPois(), ...quizPois()];
test('shuttle stops, viewpoints and quiz places stand where their catalogues have them, in the campus layer', () => {
  assert.deepEqual([shuttlePois().length, viewPois().length, quizPois().length], [6, 5, 4]); for (const p of OUTINGS) assert.equal(p.group, 'campus', p.name);
  assert.deepEqual(shuttlePois().map((p) => [p.id, p.name, p.x, p.z]), STOPS.map((s) => [`shuttle_${s.id}`, `${s.name} 셔틀 정류장`, s.at[0], s.at[1]]));
  assert.deepEqual(viewPois().map((p) => [p.id, p.name, p.x, p.z]), VIEW_SITES.map((s) => [`view_${s.id}`, s.name, s.x, s.z]));
  assert.deepEqual(quizPois().map((p) => [p.id, p.name, p.x, p.z]), QUIZ_SPOTS.map((s) => [`quiz_${s.id}`, `${s.label} 퀴즈`, s.at[0], s.at[1]]));
  OUTINGS.forEach((p, i) => { for (const q of [...CAMPUS, ...OUTINGS.slice(0, i)]) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 3.5, `${p.name} ${q.name}`); });
});
test('the sheet opens without them, and the campus tick brings all fifteen and takes them away again', () => {
  const m = open({ halls: false, at: { x: -690, z: 390 }, progress: { [RIDES_KEY]: 3, [SEEN_KEY]: ALL_SEEN, [SOLVED_KEY]: ALL_SOLVED } }), before = m.repaint().drawn.map((d) => [d.x, d.y]), texts = [...m.canvas.ctx.texts]; assert.equal(rows(m, OUTINGS), 0);
  m.toggle(m.group('campus'), true); assert.equal(rows(m, OUTINGS), 15); assert.equal(rows(m, CAMPUS), 22); assert.ok(m.canvas.ctx.drawn.length >= before.length + 3);
  m.toggle(m.group('campus'), false); assert.equal(rows(m, OUTINGS), 0); assert.deepEqual(m.canvas.ctx.drawn.map((d) => [d.x, d.y]), before); assert.deepEqual(m.canvas.ctx.texts, texts);
});
test('rides, views and solved questions show as the saved game has them', () => {
  const now = statesIn(saved({ [RIDES_KEY]: 7, [SEEN_KEY]: 0b01010, [SOLVED_KEY]: 0b1011 })), none = statesIn(saved({}));
  for (const p of shuttlePois()) { assert.deepEqual(now.get(p.id), { done: false, text: '탑승 7회' }); assert.deepEqual(none.get(p.id), { done: false, text: '탑승 0회' }); }
  for (const p of quizPois()) { assert.deepEqual(now.get(p.id), { done: false, text: '맞힌 문항 3/30' }); assert.deepEqual(none.get(p.id), { done: false, text: '맞힌 문항 0/30' }); assert.deepEqual(statesIn(saved({ [SOLVED_KEY]: ALL_SOLVED })).get(p.id), { done: true, text: '맞힌 문항 30/30' }); }
  VIEW_SITES.forEach((s) => { assert.deepEqual(now.get(`view_${s.id}`), s.index === 1 || s.index === 3 ? { done: true, text: '감상 완료' } : { done: false, text: '미감상' }); });
  for (const s of VIEW_SITES) assert.deepEqual(viewPois().filter((p) => statesIn(saved({ [SEEN_KEY]: 1 << s.index })).get(p.id)!.done).map((p) => p.name), [s.name]);
});
test('damaged rides, views and answers count as nothing, and the map still opens', () => {
  const none = statesIn(saved({})); for (const bad of [NaN, -1, -Infinity, Infinity, '7', null, {}, true]) { const progress = { [RIDES_KEY]: bad, [SEEN_KEY]: bad, [SOLVED_KEY]: bad } as unknown as Record<string, number>; assert.deepEqual(statesIn(saved(progress)), none, String(bad)); assert.ok(open({ progress }).group('campus').textContent.endsWith('전망 0/5 · 열람 0/8'), String(bad)); }
  for (const [key, bad] of [[SEEN_KEY, ALL_SEEN + 1], [SEEN_KEY, 1.5], [SOLVED_KEY, ALL_SOLVED + 1], [SOLVED_KEY, 2.5]] as const) assert.deepEqual(statesIn(saved({ [key]: bad })), none, `${key} ${bad}`); assert.equal(statesIn(saved({ [RIDES_KEY]: 2.9 })).get('shuttle_main_gate')!.text, '탑승 2회');
});
test('they are found by name, kind and initials while their layer is off', () => {
  const m = open(), names = (list: readonly { name: string }[]): string[] => list.map((p) => p.name), S = names(shuttlePois()), V = names(viewPois()), Q = names(quizPois()), cases: [string, string[]][] = [
    ['셔틀', S], ['ㅅㅌ', S], ['고대 순환 셔틀', S], ['셔트', S], ['전망대', V], ['ㅈㅁㄷ', V], ['전망', V], ['퀴즈', Q], ['ㅋㅈ', Q], ['고대 상식', Q], ['ㄱㄷㅅㅅㅋㅈ', Q],
    ['인촌기념관', [V[1], Q[2]]], ['ㅇㅊㄱㄴㄱ', [V[1], Q[2]]], ['하나스퀘어', [S[3], V[3], Q[3]]], ['ㅎㄴㅅㅋㅇ', [S[3], V[3], Q[3]]], ['법후', [S[5]]], ['안암병원', [S[4]]], ['개운산', [V[4]]], ['풍경', V],
  ];
  assert.equal(m.group('campus').all((e) => e.tag === 'input')[0].checked, false);
  for (const [q, want] of cases) { const got = m.ask(q).map(label); for (const n of want) assert.ok(got.includes(n), `${q}: ${n} is not among ${got.join()}`); }
  assert.deepEqual(m.ask('전망대').map(label).sort(), [...V].sort()); assert.deepEqual(m.ask('퀴즈').map(label).sort(), [...Q].sort());
  // Enter leads where it did before: to the landmark, the building or the stop of a line.
  for (const [q, name] of [['인촌기념관', '인촌기념관'], ['하나스퀘어', '하나스퀘어'], ['정문', '정문'], ['중앙광장', '중앙광장 지하캠퍼스'], ['안암역', '안암역(정경대학후문) 정류장'], ['본관', '본관']]) { m.ask(q); m.key({ code: 'Enter' }); assert.equal(m.guide.target?.label, name, q); }
});
test('their results say what the place is and how far the player has come', () => {
  const m = open({ progress: { [RIDES_KEY]: 4, [SEEN_KEY]: 1, [SOLVED_KEY]: 0b111 } }), row = (n: string): El => m.ask(n).find((e) => label(e) === n)!;
  assert.equal(note(row('고려대 정문 셔틀 정류장')), '고대 순환 셔틀 · 탑승 4회'); assert.equal(note(row('하나스퀘어 앞 퀴즈')), '고대 상식 퀴즈 · 맞힌 문항 3/30'); assert.equal(note(row('인촌기념관 언덕 전망')), '캠퍼스 전망대 · 미감상'); assert.doesNotMatch(row('인촌기념관 언덕 전망').textContent, /✓/); assert.match(row('본관·중앙광장 전망').textContent, /✓캠퍼스 전망대 · 감상 완료/);
});
test('a click on their result marks the place and moves the sheet there, and the seal there leads to the same place', () => {
  for (const p of OUTINGS) {
    const m = open({ halls: false }); m.ask(p.name).find((e) => label(e) === p.name)!.fire('click'); near(m.guide.target, p); assert.equal(m.guide.target!.label, p.name); assert.ok(m.guide.route, p.name); assert.equal(m.group('campus').all((e) => e.tag === 'input')[0].checked, false);
    m.toggle(m.group('campus'), true); const [cx, cy] = onSheet(p); assert.ok(m.repaint().drawn.filter((d) => Math.max(Math.abs(d.x - cx), Math.abs(d.y - cy)) < 25).some((d) => { m.guide.set(null); m.click(d.x, d.y); return m.guide.target?.label === p.name; }), p.name);
  }
});
test('with every layer ticked none of them is crowded off the map', () => {
  for (const p of OUTINGS) { const m = open({ at: p }); m.toggle(m.group('night'), true); m.toggle(m.group('campus'), true); const seen = new Set<string | undefined>(); for (const { x, y } of m.repaint().drawn) { m.guide.set(null); m.click(x, y); seen.add(m.guide.target?.label); } assert.ok(seen.has(p.name), p.name); }
});
test('the pointer over their seals shows name, kind and state', () => {
  const told = (id: string, progress: Record<string, number>): string[] => { const p = poi(id), m = open({ at: p, halls: false, progress }); for (const g of ['photo12', 'transit']) m.toggle(m.group(g), false); m.toggle(m.group('campus'), true); const [x, y] = onSheet(p); m.canvas.fire('pointermove', { clientX: x, clientY: y, pointerId: 1 }); assert.equal(tip(m).hidden, false, id); return tip(m).kids.map((q) => (q as El).textContent); };
  assert.deepEqual(told('shuttle_hospital', { [RIDES_KEY]: 2 }), ['고대안암병원 셔틀 정류장', '고대 순환 셔틀', '탑승 2회']); assert.deepEqual(told('view_gaeunsan_ridge', {}), ['개운산·북악 방면 캠퍼스 전망', '캠퍼스 전망대', '미감상']); assert.deepEqual(told('view_gaeunsan_ridge', { [SEEN_KEY]: 16 }), ['개운산·북악 방면 캠퍼스 전망', '캠퍼스 전망대', '감상 완료 ✓']);
  assert.deepEqual(told('quiz_hana_square', { [SOLVED_KEY]: 5 }), ['하나스퀘어 앞 퀴즈', '고대 상식 퀴즈', '맞힌 문항 2/30']); assert.deepEqual(told('quiz_hana_square', { [SOLVED_KEY]: ALL_SOLVED }), ['하나스퀘어 앞 퀴즈', '고대 상식 퀴즈', '맞힌 문항 30/30 ✓']);
});
test('a view that was seen has a golden edge, and one still to see is ink like the rest of its layer', () => {
  const fills = (id: string, progress: Record<string, number>): string[] => { const p = poi(id), m = open({ at: p, halls: false, progress }); for (const g of ['photo12', 'transit']) m.toggle(m.group(g), false); m.toggle(m.group('campus'), true); const [x, y] = onSheet(p); return m.canvas.ctx.drawn.find((d) => Math.hypot(d.x - x, d.y - y) < 1)!.image.ctx.fills; };
  assert.ok(fills('view_gaeunsan_ridge', { [SEEN_KEY]: 16 }).includes('#b98a2b')); const open_ = fills('view_gaeunsan_ridge', { [SEEN_KEY]: 15 }); assert.ok(open_.includes('#1a1715') && !open_.includes('#b98a2b')); assert.ok(!fills('shuttle_hospital', { [RIDES_KEY]: 9 }).includes('#b98a2b')); assert.ok(fills('quiz_hana_square', { [SOLVED_KEY]: ALL_SOLVED }).includes('#b98a2b'));
});
test('a ride, a view and an answer that arrive while the map is open show without opening it again', (t) => {
  let now = 1000; t.mock.method(performance, 'now', () => now); const m = open(); m.toggle(m.group('campus'), true); const line = (n: string): string => m.places().find((e) => label(e) === n)!.textContent; assert.ok(m.group('campus').textContent.endsWith('전망 0/5 · 열람 0/8'));
  m.progress.now = { [RIDES_KEY]: 1, [SEEN_KEY]: 0b11, [SOLVED_KEY]: 1 }; now += 1500; m.map.frame(); assert.ok(m.group('campus').textContent.endsWith('전망 2/5 · 열람 0/8')); assert.match(line('중앙광장·본관 셔틀 정류장'), /탑승 1회/); assert.match(line('본관·중앙광장 전망'), /✓.*감상 완료/); assert.match(line('본관 앞 퀴즈'), /맞힌 문항 1\/30/);
});
// ---- tents of the club fair, public bikes and café terraces
const CLUBS = clubPois(), BIKES = bikePois(), PATIOS = patioPois(), PLACES = [...CLUBS, ...BIKES, ...PATIOS], textOf = (id: string) => BOOTH_TEXTS.find((t) => t.id === id)!;
const ticked = (m: ReturnType<typeof open>, g: string): boolean => m.group(g).all((e) => e.tag === 'input')[0].checked;
test('tents, bike stations and terraces stand where their catalogues have them, in the campus layer', () => {
  assert.deepEqual([CLUBS.length, BIKES.length, PATIOS.length], [6, 6, 10]); for (const p of PLACES) assert.equal(p.group, 'campus', p.name);
  assert.deepEqual(CLUBS.map((p) => [p.kind, p.name, p.note, p.x, p.z]), BOOTH_SITES.map((s) => ['club', textOf(s.id).name, `${textOf(s.id).kind} · ${s.place}`, s.x, s.z]));
  assert.deepEqual(BIKES.map((p) => [p.kind, p.name, p.note, p.x, p.z]), BIKE_STATIONS.map((s) => ['bike', `${s.number} ${s.name}`, `서울자전거 따릉이 · ${s.place}`, s.x, s.z]));
  assert.deepEqual(PATIOS.map((p) => [p.id, p.kind, p.note, p.x, p.z]), PATIO_SITES.map((s) => [s.id, 'patio', `${s.street} · 야외석`, s.x, s.z]));
  const all = mapPois(world); for (const p of PLACES) assert.deepEqual(all.filter((q) => q.id === p.id), [p], p.name); assert.equal(all.filter((p) => p.group === 'campus').length, 113);
});
test('terraces are named after their district, and no two places of the map share a name with one', () => {
  PATIOS.forEach((p, i) => { const name = `${DISTRICT_LABELS[PATIO_SITES[i].district]} 카페 테라스`; assert.ok(p.name === name || p.name.startsWith(`${name} `), p.name); });
  assert.deepEqual(PATIOS.map((p) => p.name), ['참살이길 카페 테라스 1', '참살이길 카페 테라스 2', '참살이길 카페 테라스 3', '참살이길 카페 테라스 4', '고대앞 카페 테라스 1', '고대앞 카페 테라스 2', '고대앞 카페 테라스 3', '법후 카페 테라스 1', '법후 카페 테라스 2', '안암오거리 카페 테라스']);
  const all = mapPois(world).map((p) => p.name); for (const p of PLACES) assert.equal(all.filter((n) => n === p.name).length, 1, p.name);
});
test('the transit layer keeps its twenty places and its tick', () => {
  const transit = mapPois(world).filter((p) => p.group === 'transit'), m = open({ halls: false }); assert.equal(transit.length, 20); assert.deepEqual([...new Set(transit.map((p) => p.kind))].sort(), ['exit', 'stop']); assert.equal(ticked(m, 'transit'), true); assert.equal(ticked(m, 'campus'), false); assert.ok(m.group('transit').textContent.endsWith('20')); assert.equal(rows(m, transit), 20); assert.equal(rows(m, PLACES), 0);
});
test('the campus tick brings all twenty-two and takes them away again', () => {
  const m = open({ halls: false, at: { x: -100, z: 100 } }), before = m.repaint().drawn.map((d) => [d.x, d.y]); m.toggle(m.group('campus'), true); assert.deepEqual([rows(m, PLACES), rows(m, CAMPUS), rows(m, OUTINGS)], [22, 22, 15]); assert.ok(m.canvas.ctx.drawn.length > before.length);
  m.toggle(m.group('campus'), false); assert.equal(rows(m, PLACES), 0); assert.deepEqual(m.canvas.ctx.drawn.map((d) => [d.x, d.y]), before);
});
test('they are found by initials, kind, number and place while their layer is off', () => {
  const m = open(), has = (q: string, list: readonly { name: string }[]): void => { const got = m.ask(q).map(label); for (const p of list) assert.ok(got.includes(p.name), `${q}: ${p.name} is not among ${got.join()}`); }; assert.equal(ticked(m, 'campus'), false);
  for (const q of ['ㄷㅇㄹ', '동아리', '동아리 박람회', 'ㄷㅇㄹㅂㄹㅎ']) has(q, CLUBS); for (const q of ['ㄸㄹㅇ', '따릉이', '따르', '서울자전거', '자전거 대여소', 'ㅈㅈㄱ']) has(q, BIKES); for (const q of ['ㅋㅍ', '카페', '테라스', '안암 카페', 'ㅌㄹㅅ']) has(q, PATIOS);
  for (const s of BOOTH_SITES) { const p = CLUBS[s.index]; has(textOf(s.id).name, [p]); has(textOf(s.id).kind, [p]); has(s.place, [p]); } for (const [i, s] of BIKE_STATIONS.entries()) { has(s.number, [BIKES[i]]); has(s.number.slice(1), [BIKES[i]]); has(s.name, [BIKES[i]]); } for (const [i, s] of PATIO_SITES.entries()) { has(DISTRICT_LABELS[s.district], [PATIOS[i]]); has(s.street, [PATIOS[i]]); }
  has('ㅇㅇㄷ', [CLUBS[0]]); has('응원단', [CLUBS[0]]); assert.deepEqual(m.ask('따릉이').map(label).sort(), BIKES.map((p) => p.name).sort()); assert.deepEqual(m.ask('동아리 박람회').map(label).sort(), CLUBS.map((p) => p.name).sort());
});
test('a result found by its initials, and Enter after a whole word, set the destination and a way there', () => {
  const m = open(); for (const [q, list] of [['ㄷㅇㄹ', CLUBS], ['ㄸㄹㅇ', BIKES], ['ㅋㅍ', PATIOS]] as const) { const hit = m.ask(q).find((e) => list.some((v) => v.name === label(e)))!, p = list.find((v) => v.name === label(hit))!; m.guide.set(null); hit.fire('click'); assert.equal(m.guide.target?.label, p.name); near(m.guide.target, p); assert.ok(m.guide.route!.length > 1, q); }
  for (const [q, list] of [['동아리 박람회', CLUBS], ['따릉이', BIKES], ['응원단', [CLUBS[0]]], ['ㅇㅇㄷ', [CLUBS[0]]]] as const) { m.guide.set(null); m.ask(q); m.key({ code: 'Enter' }); const p = list.find((v) => v.name === m.guide.target?.label); assert.ok(p, `${q}: ${m.guide.target?.label}`); near(m.guide.target, p); assert.ok(m.guide.route!.length > 1, q); }
});
test('each bit of clubfair.visited belongs to its own tent, in the list as in the state', () => {
  for (const s of BOOTH_SITES) { const now = statesIn(saved({ [VISITED_KEY]: 1 << s.index })); assert.deepEqual(CLUBS.filter((p) => now.get(p.id)!.done).map((p) => p.name), [textOf(s.id).name]); for (const p of CLUBS) assert.equal(now.get(p.id)!.text, now.get(p.id)!.done ? '방문 완료' : '미방문'); }
  const now = statesIn(saved({ [VISITED_KEY]: ALL_VISITED })); assert.ok(CLUBS.every((p) => now.get(p.id)!.done)); for (const p of [...BIKES, ...PATIOS]) assert.equal(now.get(p.id), undefined, p.name);
  const m = open({ progress: { [VISITED_KEY]: 1 } }), row = (p: { name: string }): El => m.ask(p.name).find((e) => label(e) === p.name)!; assert.equal(note(row(CLUBS[0])), '응원 · 민주광장 · 방문 완료'); assert.match(row(CLUBS[0]).textContent, /✓/); assert.equal(note(row(CLUBS[3])), '로보틱스 학회 · 중앙광장 동쪽 산책로 · 미방문'); assert.doesNotMatch(row(CLUBS[3]).textContent, /✓/);
  assert.equal(note(row(BIKES[1])), '서울자전거 따릉이 · 정문 앞 안암로 보도 뒤 잔디 가장자리'); assert.equal(note(row(PATIOS[9])), '안암로 · 야외석');
});
test('the campus tick counts the tents, and damaged values count as none', () => {
  for (let n = 0; n <= 6; n++) assert.ok(open({ progress: { [VISITED_KEY]: (1 << n) - 1 } }).group('campus').textContent.endsWith(`게시판·활동부스 ${n}/6 · 전망 0/5 · 열람 0/8`), String(n));
  const none = statesIn(saved({})); for (const bad of [NaN, -1, 1.5, Infinity, ALL_VISITED + 1, '7', null, {}, true]) { const progress = { [VISITED_KEY]: bad } as unknown as Record<string, number>; assert.deepEqual(statesIn(saved(progress)), none, String(bad)); assert.ok(open({ progress }).group('campus').textContent.endsWith('부스 0/6 · 전망 0/5 · 열람 0/8'), String(bad)); }
});
test('a visit that arrives while the map is open shows, and the save is still read once a second at most', (t) => {
  let now = 1000, reads = 0, progress: Record<string, number> = {}; t.mock.method(performance, 'now', () => now); const m = open(); m.toggle(m.group('campus'), true); Object.defineProperty(m.progress, 'now', { get: () => { reads++; return progress; } });
  progress = { [VISITED_KEY]: 0b100001 }; for (let i = 0; i < 180; i++) { now += 1000 / 60; m.map.frame(); } assert.ok(reads >= 1 && reads <= 3, String(reads)); assert.ok(m.group('campus').textContent.endsWith('부스 2/6 · 전망 0/5 · 열람 0/8')); const line = (p: { name: string }): string => m.places().find((e) => label(e) === p.name)!.textContent; assert.match(line(CLUBS[5]), /✓.*방문 완료/); assert.match(line(CLUBS[4]), /미방문/);
  const before = reads; for (const q of ['ㄷㅇㄹ', 'ㄸㄹㅇ', 'ㅋㅍ', '']) m.ask(q); assert.equal(reads, before, 'typing does not read the save');
});
test('a click on the result of a tent, a station or a terrace marks it, and the seal there leads to the same place', () => {
  for (const p of PLACES) {
    const m = open({ halls: false }); m.ask(p.name).find((e) => label(e) === p.name)!.fire('click'); near(m.guide.target, p); assert.equal(m.guide.target!.label, p.name); assert.ok(m.guide.route, p.name); assert.equal(ticked(m, 'campus'), false);
    m.toggle(m.group('campus'), true); const [cx, cy] = onSheet(p); // Two widths aside at most: around 민주광장 there is no room any nearer.
    assert.ok(m.repaint().drawn.filter((d) => Math.max(Math.abs(d.x - cx), Math.abs(d.y - cy)) < 49).some((d) => { m.guide.set(null); m.click(d.x, d.y); return m.guide.target?.label === p.name; }), p.name);
  }
});
test('with every layer ticked each tent, station and terrace keeps a seal', () => {
  for (const p of PLACES) { const m = open({ at: p }); m.toggle(m.group('night'), true); m.toggle(m.group('campus'), true); const seen = new Set<string | undefined>(); for (const { x, y } of m.repaint().drawn) { m.guide.set(null); m.click(x, y); seen.add(m.guide.target?.label); } assert.ok(seen.has(p.name), p.name); }
});
test('tent, bicycle and paper cup have drawings of their own, in the ink of their layer, and a visited tent has a golden edge', () => {
  const drawing = (kind: string, name: string): string => { const m = open(), glyph = m.ask(name).find((e) => label(e) === name)!.all((e) => e.has('glyph'))[0]; assert.equal(glyph.attrs.get('data-kind'), kind); assert.equal(glyph.attrs.get('data-tone'), 'campus'); return glyph.all((e) => e.tag === 'path')[0].attrs.get('d')!; };
  const mine = [drawing('club', CLUBS[0].name), drawing('bike', BIKES[0].name), drawing('patio', PATIOS[0].name)], others = [drawing('board', boardPois()[0].name), drawing('shuttle', shuttlePois()[0].name), drawing('view', viewPois()[0].name), drawing('quiz', quizPois()[0].name), drawing('cafe', '안암역 카페 테라스')]; assert.equal(new Set([...mine, ...others]).size, 8);
  const fills = (p: { name: string; x: number; z: number }, progress: Record<string, number>): string[] => { const m = open({ at: p, halls: false, progress }); for (const g of ['photo12', 'transit']) m.toggle(m.group(g), false); m.toggle(m.group('campus'), true); const [x, y] = onSheet(p); return m.canvas.ctx.drawn.find((d) => Math.hypot(d.x - x, d.y - y) < 1)!.image.ctx.fills; };
  for (const p of [CLUBS[2], BIKES[4], PATIOS[9]]) assert.deepEqual([...new Set(fills(p, {}))], ['#f6f1e7', '#1a1715'], p.name); assert.ok(fills(CLUBS[2], { [VISITED_KEY]: 4 }).includes('#b98a2b')); assert.ok(!fills(CLUBS[2], { [VISITED_KEY]: 0b111011 }).includes('#b98a2b'));
});
test('the pointer over their seals shows name, what is there and whether the tent was visited', () => {
  const told = (p: { x: number; z: number }, progress: Record<string, number>): string[] => { const m = open({ at: p, halls: false, progress }); for (const g of ['photo12', 'transit']) m.toggle(m.group(g), false); m.toggle(m.group('campus'), true); const [x, y] = onSheet(p); m.canvas.fire('pointermove', { clientX: x, clientY: y, pointerId: 1 }); return tip(m).kids.map((q) => (q as El).textContent); };
  assert.deepEqual(told(CLUBS[2], {}), ['고대 사진동아리 호영회', '사진 · 본관 앞 잔디밭', '미방문']); assert.deepEqual(told(CLUBS[2], { [VISITED_KEY]: 4 }), ['고대 사진동아리 호영회', '사진 · 본관 앞 잔디밭', '방문 완료 ✓']); assert.deepEqual(told(BIKES[4], {}), ['#1319 고대안암병원 앞', '서울자전거 따릉이 · 메디컴플렉스 앞 보도블록 광장']); assert.deepEqual(told(PATIOS[9], {}), ['안암오거리 카페 테라스', '안암로 · 야외석']);
});
// ---- starts of the running club and the crimson food trucks
const RUNS = runClubPois(), TRUCKS = truckPois(), NEW = [...RUNS, ...TRUCKS], runs = (...tenths: unknown[]): Record<string, number> => Object.fromEntries(COURSES.map((c, i) => [runKey(c.id), tenths[i]]).filter(([, v]) => v !== undefined)) as Record<string, number>;
/** The seal of a place as it was painted, wherever its neighbours left room for it: the one whose click leads to that place. */
const sealOf = (m: ReturnType<typeof open>, p: { name: string }) => { const seal = [...m.repaint().drawn].find((d) => { m.guide.set(null); m.click(d.x, d.y); return m.guide.target?.label === p.name; }); assert.ok(seal, p.name); m.guide.set(null); return seal; };
test('the three starts and the two trucks stand where their catalogues have them, in the campus layer', () => {
  assert.deepEqual([RUNS.length, TRUCKS.length], [3, 2]); for (const p of NEW) assert.equal(p.group, 'campus', p.name);
  assert.deepEqual(RUNS.map((p) => [p.id, p.kind, p.name, p.note, p.x, p.z, p.words]), COURSES.map((c) => [`runclub_${c.id}`, 'runclub', c.name, `러닝 크루 · ${c.lengthM}m · ${c.place}`, c.start[0], c.start[1], ['러닝', '러닝 크루', '타임어택', c.name, c.place]]));
  assert.deepEqual(TRUCKS.map((p) => [p.id, p.kind, p.note, p.x, p.z, p.words]), TRUCK_SITES.map((s) => [s.id, 'truck', `${s.label} · 크림슨 푸드트럭`, s.x, s.z, ['푸드트럭', '크림슨 푸드트럭', '트럭', s.label]]));
  assert.deepEqual(TRUCKS.map((p) => p.name), ['민주광장 크림슨 푸드트럭', '하나스퀘어 크림슨 푸드트럭']); assert.deepEqual(RUNS.map((p) => p.note), ['러닝 크루 · 400m · 본관 앞뜰', '러닝 크루 · 426m · 본관 뒤', '러닝 크루 · 550m · 정문 앞 산책로']);
  const all = mapPois(world); for (const p of NEW) { assert.deepEqual(all.filter((q) => q.id === p.id), [p], p.name); assert.equal(all.filter((q) => q.name === p.name).length, 1, p.name); } assert.deepEqual(all.slice(-5), NEW, 'they come last, so that no seal from before gives way to one of them');
});
test('the sheet opens without them, and the campus tick brings all five and takes them away again', () => {
  const m = open({ halls: false, at: RUNS[0], progress: runs(600, 800, 1300) }), before = m.repaint().drawn.map((d) => [d.x, d.y]), texts = [...m.canvas.ctx.texts]; assert.equal(ticked(m, 'campus'), false); assert.equal(rows(m, NEW), 0); assert.equal(rows(m, mapPois(world).filter((p) => p.group === 'transit')), 20);
  m.toggle(m.group('campus'), true); assert.deepEqual([rows(m, NEW), rows(m, PLACES), rows(m, CAMPUS), rows(m, OUTINGS)], [5, 22, 22, 15]); assert.ok(m.group('campus').textContent.endsWith('게시판·활동부스 0/6 · 전망 0/5 · 열람 0/8'), 'the summary of the layer stays as it was');
  m.toggle(m.group('campus'), false); assert.equal(rows(m, NEW), 0); assert.deepEqual(m.canvas.ctx.drawn.map((d) => [d.x, d.y]), before); assert.deepEqual(m.canvas.ctx.texts, texts);
});
test('they are found by initials, kind, course and place while their layer is off, and Enter leads there', () => {
  const m = open(), names = (list: readonly { name: string }[]): string[] => list.map((p) => p.name), has = (q: string, want: readonly string[]): void => { const got = m.ask(q).map(label); for (const n of want) assert.ok(got.includes(n), `${q}: ${n} is not among ${got.join()}`); }; assert.equal(ticked(m, 'campus'), false);
  for (const q of ['ㄹㄴ', '러닝', '러니', '러닝 크루', 'ㄹㄴㅋㄹ', '타임어택', 'ㅌㅇㅇㅌ', '타임어']) has(q, names(RUNS)); for (const q of ['ㅍㄷ', 'ㅍㄷㅌㄹ', '푸드트럭', '푸드트', '트럭', 'ㅌㄹ', '크림슨 푸드트럭', 'ㅋㄹㅅㅍㄷㅌㄹ']) has(q, names(TRUCKS));
  for (const c of COURSES) { has(c.name, [c.name]); has(c.place, [c.name]); } TRUCK_SITES.forEach((s, i) => { has(s.label, [TRUCKS[i].name]); }); has('다람쥐길 트', [RUNS[1].name]); has('민주광장 크', [TRUCKS[0].name]); has('하나스퀘어 크', [TRUCKS[1].name]);
  assert.deepEqual(m.ask('러닝 크루').map(label).sort(), names(RUNS).sort()); assert.deepEqual(m.ask('타임어택').map(label).sort(), names(RUNS).sort()); assert.deepEqual(m.ask('푸드트럭').map(label).sort(), names(TRUCKS).sort());
  for (const [q, list] of [['ㅌㅇㅇㅌ', RUNS], ['러닝 크루', RUNS], ['ㅍㄷㅌㄹ', TRUCKS], ['푸드트럭', TRUCKS]] as const) { m.guide.set(null); m.ask(q); m.key({ code: 'Enter' }); const p = list.find((v) => v.name === m.guide.target?.label); assert.ok(p, `${q}: ${m.guide.target?.label}`); near(m.guide.target, p); assert.ok(m.guide.route!.length > 1, q); }
  // Enter leads where it did before: to the building, the landmark or the stop of a line.
  for (const [q, name] of [['본관', '본관'], ['중앙광장', '중앙광장 지하캠퍼스'], ['정문', '정문'], ['인촌기념관', '인촌기념관'], ['하나스퀘어', '하나스퀘어'], ['참살이길', '참살이길']]) { m.ask(q); m.key({ code: 'Enter' }); assert.equal(m.guide.target?.label, name, q); }
});
test('a course shows its stars and the best time, gold only for three stars, and a truck has no state', () => {
  COURSES.forEach((c, i) => {
    const at = (tenths: number) => statesIn(saved({ [runKey(c.id)]: tenths })).get(RUNS[i].id);
    for (const [seconds, stars] of [[c.goldS, 3], [c.silverS, 2], [c.bronzeS, 1]] as const) { assert.deepEqual(at(seconds * 10), { done: stars === 3, text: `${'★'.repeat(stars)} 최고 ${clockText(seconds * 10)}` }); const slower = stars > 1 ? `${'★'.repeat(stars - 1)} ` : ''; assert.deepEqual(at(seconds * 10 + 1), { done: false, text: `${slower}최고 ${clockText(seconds * 10 + 1)}` }); }
    const limit = Math.round(c.bronzeS * LIMIT_SHARE * 10); assert.deepEqual(at(limit), { done: false, text: `최고 ${clockText(limit)}` }); assert.deepEqual(at(limit + 1), { done: false, text: '미도전' }, 'a run is broken off before that');
    for (const [j, p] of RUNS.entries()) if (j !== i) assert.deepEqual(statesIn(saved({ [runKey(c.id)]: 500 })).get(p.id), { done: false, text: '미도전' }, 'each record belongs to its own course');
  });
  assert.deepEqual(RUNS.map((p) => statesIn(saved(runs(654, 801))).get(p.id)), [{ done: true, text: '★★★ 최고 1:05.4' }, { done: false, text: '★★ 최고 1:20.1' }, { done: false, text: '미도전' }]); for (const p of TRUCKS) assert.equal(statesIn(saved(runs(1, 1, 1))).get(p.id), undefined);
  assert.deepEqual(statesIn(saved({ [COMPLETE_KEY]: 1 })), statesIn(saved({})), 'the bonus for nine stars is no record of a course');
});
test('damaged records count as none, spoil no other course, and the map still opens', () => {
  const none = statesIn(saved({})); for (const bad of [NaN, -1, 0, 0.4, -Infinity, Infinity, 1e12, '7', null, {}, true]) { assert.deepEqual(statesIn(saved(runs(bad, bad, bad))), none, String(bad)); assert.equal(statesIn(saved(runs(bad, 700, bad))).get(RUNS[1].id)!.text, '★★★ 최고 1:10.0', String(bad)); const m = open({ progress: runs(bad, bad, bad) }); for (const row of m.ask('러닝 크루')) assert.match(note(row), / · 미도전$/, String(bad)); }
});
test('their results and the pointer over their seals say what is there and how far the player has come', () => {
  const m = open({ progress: runs(654, 1200) }), row = (p: { name: string }): El => m.ask(p.name).find((e) => label(e) === p.name)!;
  assert.equal(note(row(RUNS[0])), '러닝 크루 · 400m · 본관 앞뜰 · ★★★ 최고 1:05.4'); assert.match(row(RUNS[0]).textContent, /✓/); assert.equal(note(row(RUNS[1])), '러닝 크루 · 426m · 본관 뒤 · 최고 2:00.0'); assert.doesNotMatch(row(RUNS[1]).textContent, /✓/); assert.equal(note(row(RUNS[2])), '러닝 크루 · 550m · 정문 앞 산책로 · 미도전'); assert.equal(note(row(TRUCKS[0])), '민주광장 서쪽 가장자리 · 크림슨 푸드트럭');
  const told = (p: { name: string; x: number; z: number }, progress: Record<string, number>): string[] => { const n = open({ at: p, halls: false, progress }); for (const g of ['photo12', 'transit']) n.toggle(n.group(g), false); n.toggle(n.group('campus'), true); const { x, y } = sealOf(n, p); n.canvas.fire('pointermove', { clientX: x, clientY: y, pointerId: 1 }); assert.equal(tip(n).hidden, false); return tip(n).kids.map((q) => (q as El).textContent); };
  assert.deepEqual(told(RUNS[2], runs(undefined, undefined, 980)), ['정문·참살이길 스트리트 런', '러닝 크루 · 550m · 정문 앞 산책로', '★★★ 최고 1:38.0 ✓']); assert.deepEqual(told(RUNS[2], {}), ['정문·참살이길 스트리트 런', '러닝 크루 · 550m · 정문 앞 산책로', '미도전']); assert.deepEqual(told(TRUCKS[1], {}), ['하나스퀘어 크림슨 푸드트럭', '하나스퀘어 광장 서쪽 · 크림슨 푸드트럭']);
});
test('a click on their result marks the place and moves the sheet there, and the seal there leads to the same place', () => {
  for (const p of NEW) {
    const m = open({ halls: false }); m.ask(p.name).find((e) => label(e) === p.name)!.fire('click'); near(m.guide.target, p); assert.equal(m.guide.target!.label, p.name); assert.ok(m.guide.route!.length > 1, p.name); assert.equal(ticked(m, 'campus'), false);
    m.toggle(m.group('campus'), true); const [cx, cy] = onSheet(p), seal = sealOf(m, p); assert.ok(Math.max(Math.abs(seal.x - cx), Math.abs(seal.y - cy)) < 25, p.name);
  }
});
test('with every layer ticked each start and truck keeps a seal', () => {
  for (const p of NEW) { const m = open({ at: p }); m.toggle(m.group('night'), true); m.toggle(m.group('campus'), true); sealOf(m, p); }
});
test('stopwatch and food truck have drawings of their own, in the ink of their layer, and only three stars bring the golden edge', () => {
  const drawing = (kind: string, name: string): string => { const m = open(), glyph = m.ask(name).find((e) => label(e) === name)!.all((e) => e.has('glyph'))[0]; assert.equal(glyph.attrs.get('data-kind'), kind); assert.equal(glyph.attrs.get('data-tone'), 'campus'); return glyph.all((e) => e.tag === 'path')[0].attrs.get('d')!; };
  const firsts = [...new Map(mapPois(world).filter((p) => p.group === 'campus').map((p) => [p.kind, p])).values()], mine = [drawing('runclub', RUNS[0].name), drawing('truck', TRUCKS[0].name)]; assert.notEqual(mine[0], mine[1]); for (const p of firsts) if (p.kind !== 'runclub' && p.kind !== 'truck') assert.ok(!mine.includes(drawing(p.kind, p.name)), p.kind);
  const fills = (p: { name: string; x: number; z: number }, progress: Record<string, number>): string[] => { const m = open({ at: p, halls: false, progress }); for (const g of ['photo12', 'transit']) m.toggle(m.group(g), false); m.toggle(m.group('campus'), true); return sealOf(m, p).image.ctx.fills; };
  for (const p of [RUNS[2], TRUCKS[1]]) assert.deepEqual([...new Set(fills(p, {}))], ['#f6f1e7', '#1a1715'], p.name); assert.ok(fills(RUNS[2], runs(undefined, undefined, 980)).includes('#b98a2b')); assert.ok(!fills(RUNS[2], runs(undefined, undefined, 981)).includes('#b98a2b')); assert.ok(!fills(TRUCKS[1], runs(1, 1, 1)).includes('#b98a2b'));
});
test('a run that ends while the map is open shows, the save is read once a second at most, and typing never reads it', (t) => {
  let now = 1000, reads = 0, progress: Record<string, number> = {}; t.mock.method(performance, 'now', () => now); const m = open(); m.toggle(m.group('campus'), true); Object.defineProperty(m.progress, 'now', { get: () => { reads++; return progress; } }); const line = (): string => m.places().find((e) => label(e) === RUNS[0].name)!.textContent; assert.match(line(), /미도전/);
  progress = runs(790); for (let i = 0; i < 180; i++) { now += 1000 / 60; m.map.frame(); } assert.ok(reads >= 1 && reads <= 3, String(reads)); assert.match(line(), /★★ 최고 1:19\.0/); assert.doesNotMatch(line(), /✓/); progress = runs(680); now += 1500; m.map.frame(); assert.match(line(), /✓.*★★★ 최고 1:08\.0/);
  const before = reads; for (const q of ['ㄹ', 'ㄹㄴ', 'ㅌㅇㅇㅌ', 'ㅍㄷ', 'ㅍㄷㅌㄹ', '']) m.ask(q); assert.equal(reads, before, 'typing does not read the save');
});
// ---- V6: history walk, buskers, cat shelters and pickup places of the delivery job
const PANELS = historyPois(), STAGES = buskingPois(), CAT_HOUSES = catPois(), PICKUPS = deliveryPois(), V6 = [...PANELS, ...STAGES, ...CAT_HOUSES, ...PICKUPS];
const V6_ALL: Record<string, number> = { [HISTORY_KEY]: ALL_PANELS, [TIPPED_KEY]: ALL_TIPPED, [FED_KEY]: ALL_FED, [DONE_KEY]: 12, [BEST_STREAK_KEY]: 5 };
test('the seventeen new places stand where their catalogues have them, in the campus layer', () => {
  assert.deepEqual([PANELS.length, STAGES.length, CAT_HOUSES.length, PICKUPS.length], [6, 3, 5, 3]); for (const p of V6) assert.equal(p.group, 'campus', p.name);
  assert.deepEqual(PANELS.map((p) => [p.id, p.kind, p.name, p.note, p.x, p.z]), HISTORY_SITES.map((s) => [`history_${s.id}`, 'history', `역사 산책 ${s.year}`, `${HISTORY_STORIES.find((q) => q.id === s.id)!.title} · ${s.place}`, s.x, s.z]));
  assert.deepEqual(STAGES.map((p) => [p.id, p.kind, p.name, p.note, p.x, p.z]), BUSKING_SITES.map((s) => [`busking_${s.id}`, 'busking', s.label, `${s.song} · 공연 15:00~23:30`, s.x, s.z]));
  assert.deepEqual(CAT_HOUSES.map((p) => [p.id, p.kind, p.name, p.note, p.x, p.z]), SHELTER_SITES.map((s) => [`cat_${s.id}`, 'cat', s.name, `고양이 급식소 · ${CATS.find((c) => c.id === s.id)!.name} · ${s.place}`, s.x, s.z]));
  assert.deepEqual(PICKUPS.map((p) => [p.id, p.kind, p.name, p.note, p.x, p.z]), PICKUP_HUBS.map((s) => [`delivery_${s.id}`, 'delivery', s.label, '안암 배달 알바', s.at[0], s.at[1]]));
  const all = mapPois(world); for (const p of V6) { assert.deepEqual(all.filter((q) => q.id === p.id), [p], p.name); assert.equal(all.filter((q) => q.name === p.name).length, 1, p.name); }
});
test('the sheet opens without the seventeen, and the campus tick brings them and takes them away again', () => {
  for (const at of [PANELS[0], STAGES[2], CAT_HOUSES[3], PICKUPS[1]]) {
    const m = open({ halls: false, at, progress: V6_ALL }), before = m.repaint().drawn.map((d) => [d.x, d.y]), texts = [...m.canvas.ctx.texts], list = m.places().length; assert.equal(ticked(m, 'campus'), false); assert.equal(rows(m, V6), 0); assert.equal(rows(m, mapPois(world).filter((p) => p.group === 'transit')), 20);
    m.toggle(m.group('campus'), true); assert.deepEqual([rows(m, V6), rows(m, NEW), rows(m, PLACES), rows(m, CAMPUS), rows(m, OUTINGS)], [17, 5, 22, 22, 15]); assert.ok(m.group('campus').textContent.endsWith('게시판·활동부스 0/6 · 전망 0/5 · 열람 0/8'), 'the summary of the layer stays as it was');
    m.toggle(m.group('campus'), false); assert.equal(rows(m, V6), 0); assert.equal(m.places().length, list); assert.deepEqual(m.canvas.ctx.drawn.map((d) => [d.x, d.y]), before); assert.deepEqual(m.canvas.ctx.texts, texts);
  }
});
test('they look for room after every other place, so that no seal from before gives way to one of them', () => {
  const mine = new Set(V6.map((p) => p.name)), others = new Set(mapPois(world).filter((p) => !mine.has(p.name)).map((p) => p.name)); let met = 0;
  for (const at of V6) { const m = open({ at, halls: false }); m.toggle(m.group('night'), true); m.toggle(m.group('campus'), true); const order = [...m.repaint().drawn].map((d) => { m.guide.set(null); m.click(d.x, d.y); return m.guide.target?.label ?? ''; }), first = order.findIndex((n) => mine.has(n)), last = order.findLastIndex((n) => others.has(n)); assert.ok(first >= 0, at.name); if (last >= 0) { met++; assert.ok(first > last, `${at.name}: ${order.join()}`); } }
  assert.ok(met >= 10, String(met));
});
test('they are found by word, initials, cat, year and place while their layer is off', () => {
  const m = open(), names = (list: readonly { name: string }[]): string[] => list.map((p) => p.name), has = (q: string, want: readonly string[]): void => { const got = m.ask(q).map(label); for (const n of want) assert.ok(got.includes(n), `${q}: ${n} is not among ${got.join()}`); }, only = (q: string, list: readonly { name: string }[]): void => { assert.deepEqual(m.ask(q).map(label).sort(), names(list).sort(), q); }; assert.equal(ticked(m, 'campus'), false);
  for (const q of ['역사', 'ㅇㅅ', '역사 산책', 'ㅇㅅㅅㅊ']) has(q, names(PANELS)); for (const q of ['버스킹', '버스키', 'ㅂㅅㅋ', '공연']) has(q, names(STAGES)); for (const q of ['고양이', '급식소', 'ㄱㅇㅇ', 'ㄱㅅㅅ', '고양이 급식소', '쉼터']) has(q, names(CAT_HOUSES)); for (const q of ['배달', 'ㅂㄷ', '안암 배달', '픽업존', 'ㅍㅇㅈ']) has(q, names(PICKUPS));
  only('역사', PANELS); only('버스킹', STAGES); only('고양이', CAT_HOUSES); only('급식소', CAT_HOUSES); only('배달', PICKUPS);
  ['치즈', '턱시도', '삼색이', '까망이', '고등어'].forEach((q, i) => { only(q, [CAT_HOUSES[i]]); }); ['1905', '1934', '1946', '1960', '1965', '2006'].forEach((q, i) => { only(q, [PANELS[i]]); });
  HISTORY_SITES.forEach((s, i) => { has(HISTORY_STORIES[i].title, [PANELS[i].name]); has(s.place, [PANELS[i].name]); }); BUSKING_SITES.forEach((s, i) => { has(s.song, [STAGES[i].name]); }); for (const p of V6) has(p.name, [p.name]); ['참살이길 먹자골목', '안암역 식당가', '법후 골목 식당가'].forEach((q, i) => { only(q, [PICKUPS[i]]); });
  // The six panels stay within the results wherever the player stands, although ㅇㅅ fits more places than the list shows.
  for (const at of V6) { const n = open({ at }), got = n.ask('ㅇㅅ').map(label); for (const p of PANELS) assert.ok(got.includes(p.name), `${at.name}: ${p.name}`); }
  for (const [q, name] of [['치즈', CAT_HOUSES[0].name], ['1960', PANELS[3].name]]) { m.guide.set(null); m.ask(q); m.key({ code: 'Enter' }); assert.equal(m.guide.target?.label, name); assert.ok(m.guide.route!.length > 1, q); }
});
test('each bit marks its own panel, stage and shelter, and the deliveries show their two counters at every pickup place', () => {
  const none = statesIn(saved({})); for (const p of PANELS) assert.deepEqual(none.get(p.id), { done: false, text: '안 읽음' }); for (const p of STAGES) assert.deepEqual(none.get(p.id), { done: false, text: '미응원' }); for (const p of CAT_HOUSES) assert.deepEqual(none.get(p.id), { done: false, text: '돌봄 전' }); for (const p of PICKUPS) assert.deepEqual(none.get(p.id), { done: false, text: '완료 0건 · 최고 0연속' });
  for (const [key, list, text] of [[HISTORY_KEY, PANELS, '읽음'], [TIPPED_KEY, STAGES, '응원 완료'], [FED_KEY, CAT_HOUSES, '돌봄 완료']] as const) list.forEach((p, i) => { const now = statesIn(saved({ [key]: 1 << i })); assert.deepEqual(now.get(p.id), { done: true, text }); assert.deepEqual([...now].filter(([id, v]) => v.text !== none.get(id)!.text).map(([id]) => id), [p.id]); });
  const now = statesIn(saved({ [DONE_KEY]: 12, [BEST_STREAK_KEY]: 5 })); for (const p of PICKUPS) assert.deepEqual(now.get(p.id), { done: false, text: '완료 12건 · 최고 5연속' }); assert.deepEqual([...now].filter(([id, v]) => v.text !== none.get(id)!.text).map(([id]) => id), PICKUPS.map((p) => p.id));
});
test('damaged values of the four count as nothing, spoil no other, and the map still opens', () => {
  const none = statesIn(saved({})); for (const bad of [NaN, -1, Infinity, -Infinity, 1e300, '7', null, {}, true]) { const progress = Object.fromEntries(Object.keys(V6_ALL).map((k) => [k, bad])) as unknown as Record<string, number>; assert.deepEqual(statesIn(saved(progress)), none, String(bad)); const m = open({ progress }); for (const row of m.ask('배달')) assert.match(note(row), / · 완료 0건 · 최고 0연속$/, String(bad)); }
  for (const [key, over] of [[HISTORY_KEY, ALL_PANELS + 1], [TIPPED_KEY, ALL_TIPPED + 1], [FED_KEY, ALL_FED + 1]] as const) for (const bad of [over, 1.5]) assert.deepEqual(statesIn(saved({ [key]: bad })), none, `${key} ${bad}`);
  const mixed = statesIn(saved({ ...V6_ALL, [TIPPED_KEY]: NaN, [DONE_KEY]: -3 })); assert.ok([...PANELS, ...CAT_HOUSES].every((p) => mixed.get(p.id)!.done)); assert.ok(STAGES.every((p) => !mixed.get(p.id)!.done)); assert.equal(mixed.get(PICKUPS[0].id)!.text, '완료 0건 · 최고 5연속');
});
test('their results and the pointer over their seals say what is there and how far the player has come', () => {
  const m = open({ progress: { [HISTORY_KEY]: 1, [TIPPED_KEY]: 4, [FED_KEY]: 0b10, [DONE_KEY]: 3, [BEST_STREAK_KEY]: 2 } }), row = (p: { name: string }): El => m.ask(p.name).find((e) => label(e) === p.name)!, line = (p: { name: string }): [string, boolean] => [note(row(p)), row(p).textContent.includes('✓')];
  assert.deepEqual([PANELS[0], PANELS[3], STAGES[2], STAGES[0], CAT_HOUSES[1], CAT_HOUSES[0], PICKUPS[0]].map(line), [['보성전문학교 개교 · 정문 안쪽 산책로 · 읽음', true], ['4·18 고려대 의거 · 민주광장 서쪽 · 안 읽음', false], ['하나스퀘어 저녁 재즈 · 공연 15:00~23:30 · 응원 완료', true], ['민주광장 노을 어쿠스틱 · 공연 15:00~23:30 · 미응원', false], ['고양이 급식소 · 턱시도 · SK미래관에서 육생비오톱 가는 길 · 돌봄 완료', true], ['고양이 급식소 · 치즈 · 애기능 동산 숲길 가장자리 · 돌봄 전', false], ['안암 배달 알바 · 완료 3건 · 최고 2연속', false]]);
  const told = (p: { name: string; x: number; z: number }): string[] => { const n = open({ at: p, halls: false, progress: V6_ALL }); for (const g of ['photo12', 'transit']) n.toggle(n.group(g), false); n.toggle(n.group('campus'), true); const { x, y } = sealOf(n, p); n.canvas.fire('pointermove', { clientX: x, clientY: y, pointerId: 1 }); assert.equal(tip(n).hidden, false); return tip(n).kids.map((q) => (q as El).textContent); };
  assert.deepEqual([PANELS[1], STAGES[1], CAT_HOUSES[4], PICKUPS[2]].map(told), [['역사 산책 1934', '석조 본관 준공 · 본관 앞 잔디밭', '읽음 ✓'], ['참살이길 인디 버스킹 코너', '안암 밤거리 인디 발라드 · 공연 15:00~23:30', '응원 완료 ✓'], ['중광 고등어 쉼터', '고양이 급식소 · 고등어 · 중앙광장 동쪽 산책로 옆 잔디', '돌봄 완료 ✓'], ['법후 골목 식당가 픽업존', '안암 배달 알바', '완료 12건 · 최고 5연속']]);
});
test('a click on the result of each of the seventeen marks it, and with every layer ticked each keeps a seal that leads there', () => {
  for (const p of V6) {
    const m = open({ halls: false }); m.ask(p.name).find((e) => label(e) === p.name)!.fire('click'); near(m.guide.target, p); assert.equal(m.guide.target!.label, p.name); assert.ok(m.guide.route!.length > 1, p.name); assert.equal(ticked(m, 'campus'), false);
    const n = open({ at: p }); n.toggle(n.group('night'), true); n.toggle(n.group('campus'), true); const [cx, cy] = onSheet(p), seal = sealOf(n, p); /* Two widths aside at most, as around 민주광장. */ assert.ok(Math.max(Math.abs(seal.x - cx), Math.abs(seal.y - cy)) < 49, p.name);
  }
});
test('plaque, guitar, cat and scooter have drawings of their own, in the ink of their layer, and gold marks what is done', () => {
  const drawing = (p: { kind: string; name: string }): string => { const m = open(), glyph = m.ask(p.name).find((e) => label(e) === p.name)!.all((e) => e.has('glyph'))[0]; assert.equal(glyph.attrs.get('data-kind'), p.kind); assert.equal(glyph.attrs.get('data-tone'), 'campus'); return glyph.all((e) => e.tag === 'path')[0].attrs.get('d')!; };
  const firsts = [PANELS[0], STAGES[0], CAT_HOUSES[0], PICKUPS[0]], kinds = firsts.map((p) => p.kind as string), mine = firsts.map(drawing), others = [...new Map(mapPois(world).filter((p) => p.group === 'campus' && !kinds.includes(p.kind)).map((p) => [p.kind, p])).values()].map(drawing); assert.equal(new Set(mine).size, 4); for (const d of mine) assert.ok(!others.includes(d), d);
  const fills = (p: { name: string; x: number; z: number }, progress: Record<string, number>): string[] => { const m = open({ at: p, halls: false, progress }); for (const g of ['photo12', 'transit']) m.toggle(m.group(g), false); m.toggle(m.group('campus'), true); return sealOf(m, p).image.ctx.fills; };
  for (const p of firsts) assert.deepEqual([...new Set(fills(p, {}))], ['#f6f1e7', '#1a1715'], p.name); assert.deepEqual(firsts.map((p) => fills(p, V6_ALL).includes('#b98a2b')), [true, true, true, false]);
});
test('progress of the four that arrives while the map is open shows, and the save is still read once a second at most', (t) => {
  let now = 1000, reads = 0, progress: Record<string, number> = {}; t.mock.method(performance, 'now', () => now); const m = open(); m.toggle(m.group('campus'), true); Object.defineProperty(m.progress, 'now', { get: () => { reads++; return progress; } }); const line = (p: { name: string }): string => m.places().find((e) => label(e) === p.name)!.textContent; assert.match(line(PANELS[2]), /안 읽음/);
  progress = { [HISTORY_KEY]: 0b100, [TIPPED_KEY]: 0b10, [FED_KEY]: 0b1000, [DONE_KEY]: 1, [BEST_STREAK_KEY]: 1 }; for (let i = 0; i < 180; i++) { now += 1000 / 60; m.map.frame(); } assert.ok(reads >= 1 && reads <= 3, String(reads)); assert.match(line(PANELS[2]), /✓.* · 읽음/); assert.match(line(STAGES[1]), /✓.*응원 완료/); assert.match(line(CAT_HOUSES[3]), /✓.*돌봄 완료/); assert.match(line(PICKUPS[0]), /완료 1건 · 최고 1연속/);
  const before = reads; for (const q of ['ㅇㅅ', 'ㅂㅅㅋ', 'ㄱㅇㅇ', 'ㅂㄷ', '']) m.ask(q); assert.equal(reads, before, 'typing does not read the save');
});
// ---- V7: drift zones, sports grounds, coffee kiosks and payphones
const DRIFTS = driftPois(), ARENAS = arenaPois(), KIOSKS = coffeePois(), PHONES = payphonePois(), V7 = [...DRIFTS, ...ARENAS, ...KIOSKS, ...PHONES];
const scores = (...points: unknown[]): Record<string, number> => Object.fromEntries(DRIFT_ZONES.map((z, i) => [driftKey(z.id), points[i]]).filter(([, v]) => v !== undefined)) as Record<string, number>;
const V7_ALL = scores(...DRIFT_ZONES.map((z) => z.goals[2]));
test('the fourteen new places stand where their catalogues have them, in the campus layer', () => {
  assert.deepEqual([DRIFTS.length, ARENAS.length, KIOSKS.length, PHONES.length], [4, 3, 3, 4]); for (const p of V7) assert.equal(p.group, 'campus', p.name);
  assert.deepEqual(DRIFTS.map((p) => [p.id, p.kind, p.name, p.note, p.x, p.z]), DRIFT_ZONES.map((z) => ['driftzone_' + z.id, 'drift', z.name, '드리프트 존 · ' + z.place + ' · ' + z.goals.join('/') + '점', z.points[0][0], z.points[0][1]]));
  assert.deepEqual(ARENAS.map((p) => p.name), ['녹지운동장 체육시설', '화정체육관 체육시설', '애기능 체육시설']); for (const [i, zone] of (['nokji_field', 'hwajeong_gym', 'aegineung'] as const).entries()) { const s = SPORT_SITES.find((q) => q.zone === zone)!; assert.deepEqual([ARENAS[i].id, ARENAS[i].kind, ARENAS[i].note, ARENAS[i].x, ARENAS[i].z], ['arena_' + zone, 'arena', '캠퍼스 체육시설 · ' + s.label, s.x, s.z]); assert.ok(s.label.startsWith(ARENAS[i].name.split(' ')[0])); }
  assert.deepEqual(KIOSKS.map((p) => [p.id, p.kind, p.note, p.x, p.z]), V4_SITES.filter((s) => s.kind === 'coffee_kiosk').map((s) => [s.id, 'coffee', s.label, s.x, s.z])); assert.deepEqual(KIOSKS.map((p) => p.name), ['참살이길 커피 키오스크', '과학도서관 커피 키오스크', '고려대역 커피 키오스크']);
  assert.deepEqual(PHONES.map((p) => [p.id, p.kind, p.note, p.x, p.z]), V4_SITES.filter((s) => s.kind === 'payphone_booth').map((s) => [s.id, 'payphone', s.label, s.x, s.z])); assert.deepEqual(PHONES.map((p) => p.name), ['안암역 공중전화 부스', '고려대역 공중전화 부스', '고대안암병원 공중전화 부스', '법후 공중전화 부스']);
  const all = mapPois(world); for (const p of V7) { assert.deepEqual(all.filter((q) => q.id === p.id), [p], p.name); assert.equal(all.filter((q) => q.name === p.name).length, 1, p.name); } assert.equal(all.length, 156); assert.equal(all.filter((p) => p.kind === 'drift' || p.kind === 'arena' || p.kind === 'coffee' || p.kind === 'payphone').length, 14);
});
test('the hidden golden tigers stay hidden: no mark, no search result and no import gives one away', () => {
  const all = mapPois(world), m = open(); assert.equal(TIGER_SITES.length, 10); assert.doesNotMatch(readFileSync(new URL('../../src/ui/map_pois.ts', import.meta.url), 'utf8') + readFileSync(new URL('../../src/ui/mapscreen.ts', import.meta.url), 'utf8'), /from '[^']*campus_hidden_tigers/);
  for (const t of TIGER_SITES) { assert.ok(!all.some((p) => p.name.includes(t.name) || p.id.includes('tiger_' + t.id) || Math.hypot(p.x - t.at[0], p.z - t.at[1]) < 2), t.name); assert.equal(m.ask(t.name).length, 0, t.name); } for (const q of ['황금', '황금 호랑이', '황금 호랑이 상']) assert.equal(m.ask(q).length, 0, q);
  const text = (progress: Record<string, number>): string => { const n = open({ progress }); n.toggle(n.group('campus'), true); return n.root.textContent; }; assert.equal(text({ [FOUND_KEY]: 1023 }), text({}));
});
test('the sheet opens without the fourteen, and the campus tick brings them and takes them away again', () => {
  for (const at of [DRIFTS[2], ARENAS[1], KIOSKS[1], PHONES[0]]) {
    const m = open({ halls: false, at, progress: V7_ALL }), before = m.repaint().drawn.map((d) => [d.x, d.y]), texts = [...m.canvas.ctx.texts], list = m.places().length; assert.equal(ticked(m, 'campus'), false); assert.equal(rows(m, V7), 0);
    m.toggle(m.group('campus'), true); assert.deepEqual([rows(m, V7), rows(m, V6), rows(m, NEW), rows(m, PLACES), rows(m, CAMPUS), rows(m, OUTINGS)], [14, 17, 5, 22, 22, 15]); assert.equal(m.places().length, list + 113); assert.ok(m.group('campus').textContent.endsWith('게시판·활동부스 0/6 · 전망 0/5 · 열람 0/8'), 'the summary of the layer stays as it was');
    m.toggle(m.group('campus'), false); assert.equal(rows(m, V7), 0); assert.deepEqual(m.canvas.ctx.drawn.map((d) => [d.x, d.y]), before); assert.deepEqual(m.canvas.ctx.texts, texts);
  }
});
test('a place from before keeps its seat where a new one stands right beside it, also one of those that are painted last', () => {
  for (const [older, newer] of [[poi('sport_hoops'), ARENAS[1]], [poi('sport_stairs'), ARENAS[2]]]) { const m = open({ at: older, halls: false }); for (const g of ['photo12', 'transit']) m.toggle(m.group(g), false); m.toggle(m.group('campus'), true); const [x, y] = onSheet(older), first = sealOf(m, older); assert.ok(Math.hypot(first.x - x, first.y - y) < 0.01, older.name); assert.ok(Math.hypot(sealOf(m, newer).x - x, sealOf(m, newer).y - y) >= 22, newer.name); }
  // Zoomed out the seals around a history panel are so close that several must move. The panel still moves by one width at most, and the kiosk takes what is left.
  const panel = PANELS[5], kiosk = KIOSKS[1], f = 0.6, m = open({ at: panel, halls: false }), aside = (p: { name: string; x: number; z: number }): number => { const { x, y } = sealOf(m, p); return Math.hypot(x - W / 2 - (p.x - panel.x) * 1.25 * f, y - H / 2 - (p.z - panel.z) * 1.25 * f); };
  for (const g of ['photo12', 'transit']) m.toggle(m.group(g), false); m.toggle(m.group('campus'), true); m.map.zoom(f); assert.ok(aside(panel) < 25, String(aside(panel))); assert.ok(aside(kiosk) > 20, String(aside(kiosk)));
});
test('with the campus layer ticked no seal covers another, and no name is cut off or covered', () => {
  const zooms = { offsetLeft: 330, offsetTop: 10, offsetWidth: 60, offsetHeight: 90 }, titles = { offsetLeft: 230, offsetTop: 250, offsetWidth: 160, offsetHeight: 40 }, box = (e: typeof zooms): number[] => [e.offsetLeft, e.offsetTop, e.offsetLeft + e.offsetWidth, e.offsetTop + e.offsetHeight], meet = (a: number[], b: number[]): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]; let named = 0;
  for (const p of V7) for (const [dx, dz] of [[0, 0], [90, 60], [-130, -90]]) for (const f of [1, 1.7]) {
    const at = { x: p.x + dx, z: p.z + dz }, m = open({ at }); Object.assign(m.root.all((e) => e.has('zooms'))[0], zooms); Object.assign(m.root.all((e) => e.has('titleblock'))[0], titles); m.toggle(m.group('campus'), true); m.map.zoom(f);
    const names: { t: string; b: number[] }[] = [], ctx = m.canvas.ctx as unknown as { fillText(t: string, x: number, y: number): void }; ctx.fillText = (t, x, y) => { names.push({ t, b: [x - t.length * 6, y - 8, x + t.length * 6, y + 8] }); }; const seals = [...m.repaint().drawn].map((d) => [d.x - 11, d.y - 11, d.x + 11, d.y + 11]);
    seals.forEach((a, i) => { for (const b of seals.slice(0, i)) assert.ok(Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) >= 22, p.name); });
    names.forEach(({ t, b }, i) => { assert.ok(b[0] >= 0 && b[1] >= 0 && b[2] <= W && b[3] <= H, p.name + ': ' + t + ' is cut off at ' + b.join()); for (const o of [...seals, ...names.slice(0, i).map((n) => n.b), box(zooms), box(titles)]) assert.ok(!meet(b, o), p.name + ': ' + t + ' is covered'); if (V7.some((q) => q.name === t)) named++; });
    if (dx === 0) { const [ax, ay] = onSheet(p), x = W / 2 + (ax - W / 2) * f, y = H / 2 + (ay - H / 2) * f; for (const { t, b } of names) assert.ok(!meet(b, [x - 10, y - 10, x + 10, y + 10]), p.name + ': the arrow covers ' + t); }
  }
  assert.ok(named >= 14, String(named));
});
test('they are found by word, initials, place and equipment while their layer is off', () => {
  const m = open(), names = (list: readonly { name: string }[]): string[] => list.map((p) => p.name), has = (q: string, want: readonly { name: string }[]): void => { const got = m.ask(q).map(label); for (const p of want) assert.ok(got.includes(p.name), q + ': ' + p.name + ' is not among ' + got.join()); }, only = (q: string, list: readonly { name: string }[]): void => { assert.deepEqual(m.ask(q).map(label).sort(), names(list).sort(), q); }; assert.equal(ticked(m, 'campus'), false);
  for (const q of ['드리프트', '드리프트 존', '드리프', 'ㄷㄹㅍㅌ', '체커', '체커 플래그', 'ㅊㅋ', '레이싱']) only(q, DRIFTS); for (const q of ['체육시설', 'ㅊㅇㅅㅅ', '경기장', '스포츠']) has(q, ARENAS); for (const q of ['커피', '키오스크', '커피 키오스크', '키오스', 'ㅋㅍ ㅋㅇㅅㅋ', '길거리 커피']) only(q, KIOSKS); for (const q of ['공중전화', '공중전', '전화 부스', '전화박스', '공중전화 부스', 'ㄱㅈㅈㅎ ㅂㅅ']) only(q, PHONES); has('ㄱㅈㅈㅎ', PHONES);
  has('운동장', [ARENAS[0]]); has('체육관', [ARENAS[1]]); has('골대', [ARENAS[0]]); has('철봉', [ARENAS[1]]); has('평행봉', [ARENAS[1]]); has('준비운동', [ARENAS[2]]); has('안암오거리', [DRIFTS[2]]); has('개운사길', [DRIFTS[0]]); has('종암로5길', [PHONES[3]]); for (const p of V7) has(p.name, [p]);
  // Enter leads where it did before: to the building, the street or the exit.
  for (const [q, name] of [['화정체육관', '화정체육관'], ['녹지운동장', '녹지운동장'], ['참살이길', '참살이길'], ['고려대역 3', '고려대역 3번 출구'], ['과학도서관', '과학도서관'], ['안암오거리', '안암오거리 정류장']]) { m.ask(q); m.key({ code: 'Enter' }); assert.equal(m.guide.target?.label, name, q); }
  for (const [q, list] of [['드리프트', DRIFTS], ['키오스크', KIOSKS], ['공중전화', PHONES]] as const) { m.guide.set(null); m.ask(q); m.key({ code: 'Enter' }); const p = list.find((v) => v.name === m.guide.target?.label); assert.ok(p, q + ': ' + m.guide.target?.label); near(m.guide.target, p); assert.ok(m.guide.route!.length > 1, q); }
  m.ask('없는곳이다'); assert.match(m.root.all((e) => e.has('empty'))[0].textContent, /드리프트, 체육시설, 커피 키오스크, 공중전화/);
});
test('a drift zone shows its stars and best score, gold only for three stars, and the other three have no state', () => {
  const none = statesIn(saved({})); for (const p of DRIFTS) assert.deepEqual(none.get(p.id), { done: false, text: '☆☆☆ 기록 없음' }); for (const p of [...ARENAS, ...KIOSKS, ...PHONES]) assert.equal(statesIn(saved(V7_ALL)).get(p.id), undefined, p.name);
  DRIFT_ZONES.forEach((z, i) => z.goals.forEach((goal, n) => { for (const [score, stars] of [[goal - 1, n], [goal, n + 1]]) { const now = statesIn(saved(scores(...DRIFT_ZONES.map((_, j) => (j === i ? score : undefined))))); assert.deepEqual(now.get(DRIFTS[i].id), { done: stars === 3, text: '★'.repeat(stars) + '☆'.repeat(3 - stars) + ' 최고 ' + score + '점' }); assert.deepEqual([...now].filter(([id, v]) => v.text !== none.get(id)!.text).map(([id]) => id), [DRIFTS[i].id]); } }));
  for (const bad of [NaN, -1, 0, 0.4, Infinity, -Infinity, '700', null, {}, true]) { assert.deepEqual(statesIn(saved(scores(bad, bad, bad, bad))), none, String(bad)); assert.equal(statesIn(saved(scores(bad, 1100))).get(DRIFTS[1].id)!.text, '★★☆ 최고 1100점', String(bad)); } assert.deepEqual(statesIn(saved({ [DRIFT_COMPLETE]: 1 })), none, 'the bonus is no record of a zone');
});
test('a click on the result of each of the fourteen marks it, and with every layer ticked each keeps a seal that leads there', () => {
  for (const p of V7) {
    const m = open({ halls: false }); m.ask(p.name).find((e) => label(e) === p.name)!.fire('click'); near(m.guide.target, p); assert.equal(m.guide.target!.label, p.name); assert.ok(m.guide.route!.length > 1, p.name); assert.equal(ticked(m, 'campus'), false);
    const n = open({ at: p }); n.toggle(n.group('night'), true); n.toggle(n.group('campus'), true); const [cx, cy] = onSheet(p), seal = sealOf(n, p); assert.ok(Math.max(Math.abs(seal.x - cx), Math.abs(seal.y - cy)) < 25, p.name);
  }
});
test('their results and the pointer over their seals say what is there and how far the player has come', () => {
  const m = open({ progress: scores(640, 1100) }), row = (p: { name: string }): El => m.ask(p.name).find((e) => label(e) === p.name)!; assert.equal(note(row(DRIFTS[0])), '드리프트 존 · 개운사길 · 200/400/600점 · ★★★ 최고 640점'); assert.match(row(DRIFTS[0]).textContent, /✓/); assert.equal(note(row(DRIFTS[1])), '드리프트 존 · 고려대로17길 · 500/1100/1800점 · ★★☆ 최고 1100점'); assert.doesNotMatch(row(DRIFTS[1]).textContent, /✓/);
  const told = (p: { name: string; x: number; z: number }): string[] => { const n = open({ at: p, halls: false, progress: V7_ALL }); for (const g of ['photo12', 'transit']) n.toggle(n.group(g), false); n.toggle(n.group('campus'), true); const { x, y } = sealOf(n, p); n.canvas.fire('pointermove', { clientX: x, clientY: y, pointerId: 1 }); assert.equal(tip(n).hidden, false); return tip(n).kids.map((q) => (q as El).textContent); };
  assert.deepEqual([DRIFTS[2], ARENAS[0], KIOSKS[2], PHONES[0]].map(told), [['안암오거리 빅 코너', '드리프트 존 · 안암오거리 · 600/1300/2100점', '★★★ 최고 2100점 ✓'], ['녹지운동장 체육시설', '캠퍼스 체육시설 · 녹지운동장 남쪽 골대'], ['고려대역 커피 키오스크', '고려대역 3번 출구 남쪽 보도 안쪽'], ['안암역 공중전화 부스', '안암역 3번 출구 동쪽 길가']]);
});
test('flag, stadium, kiosk and payphone have drawings of their own, in the ink of their layer, and gold marks a zone with three stars', () => {
  const drawing = (p: { kind: string; name: string }): string => { const m = open(), glyph = m.ask(p.name).find((e) => label(e) === p.name)!.all((e) => e.has('glyph'))[0]; assert.equal(glyph.attrs.get('data-kind'), p.kind); return glyph.all((e) => e.tag === 'path')[0].attrs.get('d')!; };
  const firsts = [DRIFTS[0], ARENAS[0], KIOSKS[0], PHONES[0]], kinds = firsts.map((p) => p.kind as string), mine = firsts.map(drawing), others = [...new Map(mapPois(world).filter((p) => p.kind !== 'exit' && !kinds.includes(p.kind)).map((p) => [p.kind, p])).values()].map(drawing); assert.equal(others.length, 24); assert.equal(new Set(mine).size, 4); for (const p of firsts) assert.equal(open().ask(p.name).find((e) => label(e) === p.name)!.all((e) => e.has('glyph'))[0].attrs.get('data-tone'), 'campus'); for (const d of mine) { assert.ok(!others.includes(d), d); assert.match(d, /^M[\d.\sa-zA-Z-]+Z$/); }
  const fills = (p: { name: string; x: number; z: number }, progress: Record<string, number>): string[] => { const m = open({ at: p, halls: false, progress }); for (const g of ['photo12', 'transit']) m.toggle(m.group(g), false); m.toggle(m.group('campus'), true); return sealOf(m, p).image.ctx.fills; };
  for (const p of firsts) assert.deepEqual([...new Set(fills(p, {}))], ['#f6f1e7', '#1a1715'], p.name); assert.deepEqual(firsts.map((p) => fills(p, V7_ALL).includes('#b98a2b')), [true, false, false, false]); assert.ok(!fills(DRIFTS[0], scores(599)).includes('#b98a2b'));
});
test('a drift that ends while the map is open shows, and the save is still read once a second at most', (t) => {
  let now = 1000, reads = 0, progress: Record<string, number> = {}; t.mock.method(performance, 'now', () => now); const m = open(); m.toggle(m.group('campus'), true); Object.defineProperty(m.progress, 'now', { get: () => { reads++; return progress; } }); const line = (): string => m.places().find((e) => label(e) === DRIFTS[3].name)!.textContent; assert.match(line(), /☆☆☆ 기록 없음/);
  progress = scores(undefined, undefined, undefined, 500); for (let i = 0; i < 180; i++) { now += 1000 / 60; m.map.frame(); } assert.ok(reads >= 1 && reads <= 3, String(reads)); assert.match(line(), /★★☆ 최고 500점/); assert.doesNotMatch(line(), /✓/); progress = scores(undefined, undefined, undefined, 800); now += 1500; m.map.frame(); assert.match(line(), /✓.*★★★ 최고 800점/);
  const before = reads; for (const q of ['드리프트', 'ㅋㅇㅅㅋ', '공중전화', '']) m.ask(q); assert.equal(reads, before, 'typing does not read the save');
});
