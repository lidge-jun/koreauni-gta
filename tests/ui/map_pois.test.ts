/** V8 of the campus map: stands of the call taxi, crimson photo arches and street murals, and that nothing on it gives away what is hidden. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { SavePort } from '../../src/contracts/save.ts';
import { BEST_STREAK_KEY as DELIVERY_STREAK, DONE_KEY as DELIVERY_KEY } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { BEST_STREAK_KEY, DONE_KEY, EARNED_KEY, STANDS, TAXI_STOPS } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { FOUND_KEY as TIGERS_KEY, TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { ALL_FOUND, FOUND_KEY as ITEMS_KEY, LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { MURAL_SITES } from '../../src/places/anam_street_murals/sites.ts';
import { PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { Carto } from '../../src/ui/carto.ts';
import { HALLS, type HallMark } from '../../src/ui/halls.ts';
import { mapPois, muralPois, photoFramePois, statesIn, taxiPois, type MapPoi } from '../../src/ui/map_pois.ts';
import { MapScreen } from '../../src/ui/mapscreen.ts';
import { Guide } from '../../src/ui/waypoint.ts';
import { world } from '../world/load.ts';

// ---- a page small enough for this screen

type Handler = (e: Record<string, unknown>) => void;
interface Drawn { image: El; x: number; y: number }

class Ctx {
  readonly drawn: Drawn[] = [];
  readonly names: { text: string; x: number; y: number }[] = [];
  readonly fills: string[] = [];
  fillStyle = '';
  drawImage(image: El, x: number, y: number, w: number, h: number): void { this.drawn.push({ image, x: x + w / 2, y: y + h / 2 }); }
  fillText(text: string, x: number, y: number): void { this.names.push({ text, x, y }); }
  measureText(t: string): { width: number } { return { width: t.length * 12 }; }
  fill(): void { this.fills.push(this.fillStyle); }
}
for (const k of ['strokeText', 'stroke', 'fillRect', 'strokeRect', 'setTransform', 'save', 'restore', 'beginPath', 'closePath', 'rect', 'clip', 'moveTo', 'lineTo', 'arc', 'roundRect', 'bezierCurveTo', 'translate', 'rotate', 'scale']) Object.defineProperty(Ctx.prototype, k, { value() {} });

class El {
  readonly tag: string;
  readonly attrs = new Map<string, string>();
  readonly on = new Map<string, Handler[]>();
  readonly style = {};
  readonly ctx = new Ctx();
  kids: (El | string)[] = [];
  parent: El | null = null;
  checked = false; hidden = false; disabled = false; value = ''; scrollTop = 0;
  width = 0; height = 0; clientWidth = 0; clientHeight = 0; offsetLeft = 0; offsetTop = 0; offsetWidth = 0; offsetHeight = 0;
  constructor(tag: string) { this.tag = tag; if (tag === 'canvas') { this.clientWidth = W; this.clientHeight = H; } }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); if (k === 'checked') this.checked = true; }
  addEventListener(k: string, f: Handler): void { this.on.set(k, [...(this.on.get(k) ?? []), f]); }
  fire(k: string, e: Record<string, unknown> = {}): void { for (const f of this.on.get(k) ?? []) f({ target: this, preventDefault() {}, ...e }); }
  append(...nodes: (El | string)[]): void { for (const n of nodes) { if (n instanceof El) n.parent = this; this.kids.push(n); } }
  replaceChildren(...nodes: (El | string)[]): void { this.kids = []; this.append(...nodes); }
  get textContent(): string { return this.kids.map((n) => (typeof n === 'string' ? n : n.textContent)).join(''); }
  set textContent(v: string) { this.kids = v ? [v] : []; }
  get isConnected(): boolean { return this.parent ? this.parent.isConnected : this === body; }
  getContext(): Ctx { return this.ctx; }
  getBoundingClientRect(): { x: number; y: number } { return { x: 0, y: 0 }; }
  setPointerCapture(): void {}
  matches(): boolean { return false; }
  all(f: (e: El) => boolean): El[] { return this.kids.flatMap((n) => (typeof n === 'string' ? [] : [...(f(n) ? [n] : []), ...n.all(f)])); }
  has(c: string): boolean { return (this.attrs.get('class') ?? '').split(' ').includes(c); }
}

const W = 400, H = 300, K = 1.25;
let body = new El('body'), head = new El('head');
const globals: Record<string, unknown> = {
  document: { createElement: (t: string) => new El(t), createElementNS: (_: string, t: string) => new El(t), get head() { return head; }, getElementById: (id: string) => head.all((e) => e.attrs.get('id') === id)[0] ?? null, activeElement: null },
  addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1,
  Path2D: class { moveTo(): void {} lineTo(): void {} closePath(): void {} },
};
const kept = new Map<string, PropertyDescriptor | undefined>();
before(() => { for (const [k, value] of Object.entries(globals)) { kept.set(k, Object.getOwnPropertyDescriptor(globalThis, k)); Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }); } });
after(() => { for (const [k, d] of kept) { if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]; } });
beforeEach(() => { body = new El('body'); head = new El('head'); });

// ---- the screen over the real map

type Progress = Record<string, number>;
const saved = (progress: Progress): Pick<SavePort, 'read'> => ({ read: () => ({ status: 'ok', save: { progress } as never }) });
const middle = (id: string): { x: number; z: number } => {
  const ring = world.buildings.find((b) => b.id === id)!.ring, xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
};
const MARKS: HallMark[] = HALLS.filter((q) => q.buildings.length && world.buildings.some((b) => b.id === q.buildings[0])).map((hall) => { const at = middle(hall.buildings[0]!); return { hall, ...at, doors: [at] }; });
const label = (row: El): string => { const q = row.all((e) => e.has('mx-label'))[0]!.kids[0]!; return typeof q === 'string' ? q : q.textContent; };
const note = (row: El): string => row.all((e) => e.has('mx-label'))[0]!.all((e) => e.tag === 'small')[0]!.textContent;

function open(o: { at?: { x: number; z: number }; halls?: boolean; progress?: Progress; layers?: readonly string[] } = {}) {
  const game = { progress: o.progress ?? {}, reads: 0 }, at = o.at ?? { x: -60, z: 40 }, player = { position: { x: at.x, y: 0, z: at.z }, yaw: 0, vehicle: null };
  const s = { world, hud: emptyHud(), entities: { playerId: 1, get: () => player }, save: { read: () => { game.reads++; return saved(game.progress).read(); } } } as unknown as Services;
  const guide = new Guide(s), map = new MapScreen(s, new Carto(world), guide, o.halls === false ? [] : MARKS, () => {}), root = map.root as unknown as El;
  body.append(root);
  const canvas = root.all((e) => e.tag === 'canvas')[0]!, find = root.all((e) => e.attrs.get('type') === 'search')[0]!, tip = root.all((e) => e.has('mx-tip'))[0]!;
  const box = (group: string): El => root.all((e) => e.attrs.get('data-group') === group)[0]!.all((e) => e.tag === 'input')[0]!;
  const m = {
    map, root, guide, game, canvas, tip, box,
    tick(group: string, on: boolean): void { box(group).checked = on; box(group).fire('change'); map.frame(); },
    paint(): Ctx { canvas.ctx.drawn.length = canvas.ctx.names.length = 0; map.pan(0, 0); map.frame(); return canvas.ctx; },
    rows: (): El[] => root.all((e) => e.has('place')),
    ask(q: string): El[] { find.value = q; find.fire('input'); return m.rows(); },
    row(p: { name: string }): El { const e = m.ask(p.name).find((r) => label(r) === p.name); assert.ok(e, p.name + ' is not found'); return e; },
    click(x: number, y: number): string | undefined { guide.set(null); for (const k of ['pointerdown', 'pointerup']) canvas.fire(k, { clientX: x, clientY: y, pointerId: 1 }); return guide.target?.label; },
    /** The seal whose click leads to the place, wherever its neighbours left room for it. */
    seal(p: { name: string }): Drawn { const d = [...m.paint().drawn].find((q) => m.click(q.x, q.y) === p.name); guide.set(null); assert.ok(d, p.name + ' has no seal'); return d; },
  };
  map.open(); map.frame();
  if (o.layers) for (const g of ['photo12', 'transit', 'night', 'campus']) m.tick(g, o.layers.includes(g));
  return m;
}
/** Where the place in the middle of the sheet is painted if nothing stands beside it. At the edge of the world the sheet stops before it. */
const seat = (p: { x: number; z: number }): readonly [number, number] => {
  const b = world.bounds, off = (v: number, from: number, to: number, view: number): number => (v - Math.min(to - view / 2 / K, Math.max(from + view / 2 / K, v))) * K;
  return [W / 2 + off(p.x, b.minX, b.maxX, W), H / 2 + off(p.z, b.minZ, b.maxZ, H)];
};

const TAXIS = taxiPois(), ARCHES = photoFramePois(), MURALS = muralPois(), V8 = [...TAXIS, ...ARCHES, ...MURALS], FIRSTS = [TAXIS[0]!, ARCHES[0]!, MURALS[0]!];
const poi = (id: string): MapPoi => { const p = mapPois(world).find((q) => q.id === id); assert.ok(p, id); return p; };
const names = (list: readonly { name: string }[]): string[] => list.map((p) => p.name).sort();

// ---- places

test('the four stands of the call taxi are marked on the road where the car stops, and mere destinations are not', () => {
  assert.equal(TAXIS.length, 4);
  assert.deepEqual(TAXIS.map((p) => [p.id, p.kind, p.group, p.name, p.note, p.x, p.z]), STANDS.map((s) => ['taxi_' + s.id, 'taxi', 'campus', s.label + ' 택시 승차장', '안암 콜택시', s.at[0], s.at[1]]));
  const all = mapPois(world);
  for (const s of TAXI_STOPS.slice(4)) assert.ok(!all.some((p) => p.kind === 'taxi' && (p.name.includes(s.label) || (p.x === s.at[0] && p.z === s.at[1]))), s.label);
});

test('the four photo arches stand where their module builds them and name the landmark behind them', () => {
  assert.equal(ARCHES.length, 4);
  assert.deepEqual(ARCHES.map((p) => [p.id, p.kind, p.group, p.name, p.note, p.x, p.z]), PHOTO_FRAME_SITES.map((s) => ['photoframe_' + s.id, 'photo_frame', 'campus', s.title + ' 포토 아치', '크림슨 포토 아치 · 배경 ' + s.view.name, s.x, s.z]));
  assert.deepEqual(ARCHES.map((p) => p.note.split('배경 ')[1]), ['본관', '본관', '4.18 기념탑', '하나스퀘어 유리건물']);
});

test('the ten murals are marked one metre before their paint, outside every building, under the wall they are on', () => {
  assert.equal(MURALS.length, 10);
  MURAL_SITES.forEach((s, i) => {
    const p = MURALS[i]!, dx = p.x - s.x, dz = p.z - s.z;
    assert.deepEqual([p.id, p.kind, p.group, p.note], ['mural_' + s.id, 'mural', 'campus', '안암 거리 벽화 · ' + s.label]);
    assert.ok(Math.abs(dx - Math.sin(s.yaw)) < 1e-9 && Math.abs(dz - Math.cos(s.yaw)) < 1e-9, p.name + ' is before the paint');
    assert.equal(world.buildingAt(p.x, p.z), null, p.name);
  });
  assert.deepEqual(MURALS.map((p) => p.name), ['참살이길 벽화 1', '참살이길 벽화 2', '참살이길 벽화 3', '법후 벽화 1', '법후 벽화 2', '법후 벽화 3', '고대앞 벽화 1', '고대앞 벽화 2', '캠퍼스 벽화 1', '캠퍼스 벽화 2']);
});

test('all eighteen are on the map once, under names and ids of their own, and no coordinate is written down', () => {
  const all = mapPois(world);
  assert.equal(V8.length, 18);
  for (const p of V8) { assert.deepEqual(all.filter((q) => q.id === p.id), [p], p.name); assert.equal(all.filter((q) => q.name === p.name).length, 1, p.name); }
  assert.deepEqual(all.filter((p) => ['taxi', 'photo_frame', 'mural'].includes(p.kind)), V8);
  assert.equal(all.length, 156);
  const source = readFileSync(new URL('../../src/ui/map_pois.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\b(?:x|z|at)\s*:\s*\[?\s*-?\d|\[\s*-?\d+\.\d+\s*,/);
  for (const from of ['anam_taxi_dispatch/catalog', 'campus_photo_frames/sites', 'anam_street_murals/sites']) assert.ok(source.includes(from + ".ts'"), from);
});

// ---- what stays hidden

test('no lost thing and no golden tiger is on the map: no import, no mark, no word and no search result', () => {
  for (const file of ['map_pois', 'mapscreen']) assert.doesNotMatch(readFileSync(new URL('../../src/ui/' + file + '.ts', import.meta.url), 'utf8'), /from '[^']*(?:campus_lost_and_found|campus_hidden_tigers)/, file);
  const all = mapPois(world), m = open(), said = all.flatMap((p) => [p.id, p.name, p.note, ...p.words]);
  assert.deepEqual([LOST_ITEMS.length, TIGER_SITES.length], [10, 10]);
  const hidden = [...LOST_ITEMS.map((q) => ({ id: q.id as string, name: q.name, x: q.x, z: q.z })), ...TIGER_SITES.map((t) => ({ id: 'tiger_' + t.id, name: t.name, x: t.at[0], z: t.at[1] }))];
  assert.equal(hidden.length, 20);
  for (const q of hidden) {
    assert.deepEqual(all.filter((p) => Math.hypot(p.x - q.x, p.z - q.z) < 2).map((p) => p.name), [], q.name + ' has a mark');
    assert.deepEqual(said.filter((w) => w.includes(q.name) || w.includes(q.id)), [], q.name);
    assert.equal(m.ask(q.name).length, 0, q.name);
  }
  for (const q of LOST_ITEMS) assert.ok(!said.some((w) => w.includes(q.hint) || w.includes(q.ownerReply)), q.name);
  for (const q of ['분실물', '분실물 찾기', '안암의 수호천사', '황금 호랑이', '황금 호랑이 상']) assert.equal(m.ask(q).length, 0, q);
});

test('what was found of them changes nothing on the map', () => {
  const none = statesIn(saved({}));
  for (const progress of [{ [ITEMS_KEY]: ALL_FOUND }, { [ITEMS_KEY]: 0b101 }, { [TIGERS_KEY]: 1023 }] as Progress[]) {
    assert.deepEqual(statesIn(saved(progress)), none);
    const shown = (p: Progress): unknown[] => { const m = open({ progress: p, layers: ['photo12', 'transit', 'night', 'campus'] }), c = m.paint(); return [m.root.textContent, c.names, c.drawn.map((d) => [d.x, d.y])]; };
    assert.deepEqual(shown(progress), shown({}));
  }
});

// ---- the layer

test('the map opens without the eighteen, and the campus tick brings them and takes them away again', () => {
  for (const at of FIRSTS) {
    const m = open({ at, halls: false }), listed = (): string[] => m.rows().map(label).filter((n) => V8.some((p) => p.name === n)).sort(), look = (): unknown[] => { const c = m.paint(); return [c.drawn.map((d) => [d.x, d.y]), structuredClone(c.names)]; };
    const before = look();
    assert.equal(m.box('campus').checked, false);
    assert.deepEqual(listed(), []);
    m.tick('campus', true);
    assert.deepEqual(listed(), names(V8));
    m.seal(at);
    m.tick('campus', false);
    assert.deepEqual(listed(), []);
    assert.deepEqual(look(), before);
  }
});

test('with every layer ticked each of the eighteen has a seal right at its place, and it leads there', () => {
  for (const p of V8) {
    const m = open({ at: p, layers: ['photo12', 'transit', 'night', 'campus'] }), d = m.seal(p), [x, y] = seat(p);
    assert.ok(Math.max(Math.abs(d.x - x), Math.abs(d.y - y)) < 25, p.name);
    m.click(d.x, d.y);
    assert.ok(Math.hypot(m.guide.target!.x - p.x, m.guide.target!.z - p.z) < 0.01, p.name);
  }
});

test('a place from before never gives way to a new one, also one of those that are painted last', () => {
  // The first two sit right at their place. The others had moved aside by one width before the arches came, and stay there.
  for (const [older, newer, aside] of [['bike_main_gate', TAXIS[0]!, 0], ['board_jeonggyeong_mungwa', MURALS[8]!, 0], ['history_main_hall_1934', ARCHES[0]!, 24], ['food_truck_02', ARCHES[3]!, 24]] as const) {
    const p = poi(older), m = open({ at: p, halls: false, layers: ['campus'] }), d = m.seal(p), n = m.seal(newer);
    assert.ok(Math.abs(Math.hypot(d.x - W / 2, d.y - H / 2) - aside) < 0.01, p.name + ' has moved');
    assert.ok(Math.max(Math.abs(n.x - d.x), Math.abs(n.y - d.y)) >= 22, newer.name + ' covers ' + p.name);
    m.map.zoom(0.6);
    m.seal(p);
  }
});

test('around each of them no seal covers another, and no name is cut off or covered', () => {
  const zooms = { offsetLeft: 330, offsetTop: 10, offsetWidth: 60, offsetHeight: 90 }, titles = { offsetLeft: 230, offsetTop: 250, offsetWidth: 160, offsetHeight: 40 };
  const edges = (e: typeof zooms): number[] => [e.offsetLeft, e.offsetTop, e.offsetLeft + e.offsetWidth, e.offsetTop + e.offsetHeight], meet = (a: number[], b: number[]): boolean => a[0]! < b[2]! && a[2]! > b[0]! && a[1]! < b[3]! && a[3]! > b[1]!;
  const named = new Set<string>();
  for (const p of V8) for (const f of [1, 1.7]) {
    const m = open({ at: { x: p.x + 40, z: p.z + 30 } });
    Object.assign(m.root.all((e) => e.has('zooms'))[0]!, zooms); Object.assign(m.root.all((e) => e.has('titleblock'))[0]!, titles);
    m.tick('campus', true); m.map.zoom(f);
    const c = m.paint(), seals = c.drawn.map((d) => [d.x - 11, d.y - 11, d.x + 11, d.y + 11]), tags = c.names.map((n) => ({ text: n.text, b: [n.x - n.text.length * 6, n.y - 8, n.x + n.text.length * 6, n.y + 8] }));
    seals.forEach((a, i) => { for (const b of seals.slice(0, i)) assert.ok(Math.max(Math.abs(a[0]! - b[0]!), Math.abs(a[1]! - b[1]!)) >= 22, p.name + ': two seals overlap'); });
    tags.forEach(({ text, b }, i) => {
      assert.ok(b[0]! >= 0 && b[1]! >= 0 && b[2]! <= W && b[3]! <= H, p.name + ': ' + text + ' is cut off');
      for (const o of [...seals, ...tags.slice(0, i).map((t) => t.b), edges(zooms), edges(titles)]) assert.ok(!meet(b, o), p.name + ': ' + text + ' is covered');
      if (V8.some((q) => q.name === text)) named.add(text);
    });
  }
  // In the thick of 안암역 and 하나스퀘어 a name stays away and its seal alone is there. The pointer and the list still say what it is.
  assert.ok(named.size >= 15, [...named].join());
});

// ---- search

test('they are found by kind, initials, place, landmark and wall while their layer is off', () => {
  const m = open(), only = (q: string, list: readonly { name: string }[]): void => { assert.deepEqual(m.ask(q).map(label).sort(), names(list), q); }, has = (q: string, p: { name: string }): void => { const got = m.ask(q).map(label); assert.ok(got.includes(p.name), q + ': ' + got.join()); };
  assert.equal(m.box('campus').checked, false);
  for (const q of ['택시', '콜택시', '안암 콜택시', '택시 승차장', '콜택', 'ㅌㅅ ㅅㅊㅈ']) only(q, TAXIS);
  for (const q of ['포토 아치', '포토아치', '크림슨 포토', '포토존', 'ㅍㅌ ㅇㅊ']) only(q, ARCHES);
  for (const q of ['벽화', '거리 벽화', '안암 거리 벽화']) only(q, MURALS);
  for (const [i, s] of STANDS.entries()) has(s.label, TAXIS[i]!);
  for (const [i, s] of PHOTO_FRAME_SITES.entries()) { has(s.title, ARCHES[i]!); has(s.view.name, ARCHES[i]!); }
  for (const [i, s] of MURAL_SITES.entries()) has(s.label, MURALS[i]!);
  only('법후 벽화', MURALS.slice(3, 6)); only('고대앞 벽화', MURALS.slice(6, 8)); only('캠퍼스 벽화', MURALS.slice(8));
  m.ask('없는곳이다');
  assert.match(m.root.all((e) => e.has('empty'))[0]!.textContent, /공중전화, 콜택시, 포토 아치, 벽화나 카페 이름으로/);
});

test('a click on the result of each of the eighteen marks exactly that place, and a way leads there', () => {
  for (const p of V8) {
    const m = open({ halls: false });
    m.row(p).fire('click');
    assert.equal(m.guide.target?.label, p.name);
    assert.ok(Math.hypot(m.guide.target!.x - p.x, m.guide.target!.z - p.z) < 0.01, p.name + ' is led elsewhere');
    assert.ok(m.guide.route!.length > 1, p.name);
  }
});

// ---- what the saved game says

test('the stands show the rides and the best streak once there are any, and only they change', () => {
  const none = statesIn(saved({}));
  for (const p of TAXIS) assert.deepEqual(none.get(p.id), { done: false, text: '기록 없음' });
  for (const p of [...ARCHES, ...MURALS]) assert.equal(statesIn(saved({ [DONE_KEY]: 12 })).get(p.id), undefined, p.name);
  for (const [done, best, text] of [[1, 1, '완료 1건 · 최고 1연속'], [12, 5, '완료 12건 · 최고 5연속'], [3, 0, '완료 3건 · 최고 0연속'], [0, 2, '완료 0건 · 최고 2연속'], [999_999_999, 7, '완료 999999999건 · 최고 7연속']] as const) {
    const now = statesIn(saved({ [DONE_KEY]: done, [BEST_STREAK_KEY]: best }));
    for (const p of TAXIS) assert.deepEqual(now.get(p.id), { done: false, text });
    assert.deepEqual([...now].filter(([id, v]) => v.text !== none.get(id)!.text).map(([id]) => id), TAXIS.map((p) => p.id));
  }
  for (const other of [{ [DELIVERY_KEY]: 9, [DELIVERY_STREAK]: 4 }, { [EARNED_KEY]: 50_000 }] as Progress[]) for (const p of TAXIS) assert.equal(statesIn(saved(other)).get(p.id)!.text, '기록 없음');
});

test('damaged counters count as nothing, spoil no other, and the map still opens', () => {
  const none = statesIn(saved({}));
  for (const bad of [NaN, Infinity, -Infinity, -1, -0.5, 0.5, 7.5, 1e9, 1e300, 2 ** 53, '7', null, {}, true] as unknown as number[]) {
    assert.deepEqual(statesIn(saved({ [DONE_KEY]: bad, [BEST_STREAK_KEY]: bad })), none, String(bad));
    const first = (progress: Progress): string => statesIn(saved(progress)).get(TAXIS[0]!.id)!.text;
    assert.equal(first({ [DONE_KEY]: bad, [BEST_STREAK_KEY]: 5 }), '완료 0건 · 최고 5연속', String(bad));
    assert.equal(first({ [DONE_KEY]: 12, [BEST_STREAK_KEY]: bad }), '완료 12건 · 최고 0연속', String(bad));
    assert.equal(note(open({ progress: { [DONE_KEY]: bad } }).row(TAXIS[1]!)), '안암 콜택시 · 기록 없음', String(bad));
  }
});

test('the results and the pointer over the seals say what is there and how far the player has come', () => {
  const progress = { [DONE_KEY]: 12, [BEST_STREAK_KEY]: 5 }, m = open({ progress });
  assert.deepEqual([TAXIS[1]!, ARCHES[2]!, MURALS[7]!].map((p) => note(m.row(p))), ['안암 콜택시 · 완료 12건 · 최고 5연속', '크림슨 포토 아치 · 배경 4.18 기념탑', '안암 거리 벽화 · 고대앞 고산자로60길 옆, 붉은 벽돌 외벽']);
  const told = (p: MapPoi): string[] => { const n = open({ at: p, halls: false, progress, layers: ['campus'] }), d = n.seal(p); n.canvas.fire('pointermove', { clientX: d.x, clientY: d.y, pointerId: 1 }); assert.equal(n.tip.hidden, false); return n.tip.kids.map((q) => (q as El).textContent); };
  assert.deepEqual([TAXIS[3]!, ARCHES[3]!, MURALS[3]!].map(told), [['고대안암병원 입구 택시 승차장', '안암 콜택시', '완료 12건 · 최고 5연속'], ['하나스퀘어 포토 아치', '크림슨 포토 아치 · 배경 하나스퀘어 유리건물'], ['법후 벽화 1', '안암 거리 벽화 · 법후 북악산로, 체육생활관 길가 외벽']]);
});

test('a ride that ends while the map is open shows, and the save is still read once a second at most', (t) => {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const m = open({ layers: ['campus'] }), line = (): string => note(m.rows().find((r) => label(r) === TAXIS[2]!.name)!), before = m.game.reads;
  assert.equal(line(), '안암 콜택시 · 기록 없음');
  m.game.progress = { [DONE_KEY]: 1, [BEST_STREAK_KEY]: 1 };
  for (let i = 0; i < 180; i++) { now += 1000 / 60; m.map.frame(); }
  assert.ok(m.game.reads - before >= 1 && m.game.reads - before <= 3, String(m.game.reads - before));
  assert.equal(line(), '안암 콜택시 · 완료 1건 · 최고 1연속');
  // A new game takes the record away again.
  m.game.progress = {}; now += 1500; m.map.frame();
  assert.equal(line(), '안암 콜택시 · 기록 없음');
});

// ---- drawings

test('taxi, arch and paint roller have drawings of their own, in the ink and ivory of their layer and never in gold', () => {
  const m = open(), drawing = (p: MapPoi): string => { const g = m.row(p).all((e) => e.has('glyph'))[0]!; assert.deepEqual([g.attrs.get('data-kind'), g.attrs.get('data-tone')], [p.kind, 'campus']); return g.all((e) => e.tag === 'path')[0]!.attrs.get('d')!; };
  const mine = FIRSTS.map(drawing), rest = [...new Map(mapPois(world).filter((p) => p.kind !== 'exit' && !FIRSTS.some((q) => q.kind === p.kind)).map((p) => [p.kind, p])).values()];
  assert.equal(new Set(mine).size, 3);
  for (const d of mine) assert.match(d, /^M[\d.\sa-zA-Z-]+Z$/);
  for (const p of rest) assert.ok(!mine.includes(m.row(p).all((e) => e.tag === 'path')[0]!.attrs.get('d')!), p.name);
  for (const p of FIRSTS) { const d = open({ at: p, halls: false, progress: { [DONE_KEY]: 500, [BEST_STREAK_KEY]: 99 }, layers: ['campus'] }).seal(p); assert.deepEqual([...new Set(d.image.ctx.fills)], ['#f6f1e7', '#1a1715'], p.name); }
});
