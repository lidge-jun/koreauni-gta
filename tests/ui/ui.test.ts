import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { neighbour } from '../../src/ui/focus.ts';
import { clock, countdown, distance, particle, streetName, won } from '../../src/ui/format.ts';
import { freeSlot } from '../../src/ui/hud.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { Board } from '../../src/ui/board.ts';
import { TOPICS } from '../../src/ui/board_lines.ts';
import { Combo, COMBO_S, countIn, familyOf, gradeOf, secondsIn } from '../../src/ui/feats.ts';
import { choices, refuses } from '../../src/ui/hud.ts';
import { TIPS } from '../../src/ui/keys.ts';
import { featCard, Punch } from '../../src/ui/punch.ts';
import { kindOfRide, type RideKind } from '../../src/ui/ride.ts';
import { DEFAULTS, parseSettings } from '../../src/ui/settings.ts';
import { parseReward, Result, VERDICT_MEDALS } from '../../src/ui/sheets.ts';
import { ahead, offRoute } from '../../src/ui/waypoint.ts';

test('numbers read the way they are written in Korea', () => {
  assert.equal(won(1284300), '1,284,300원'); assert.equal(clock(8 * 60 + 58), '08:58'); assert.equal(clock(1440 + 5), '00:05'); assert.equal(distance(437), '435m'); assert.equal(distance(1240), '1.2km');
});
test('the countdown shows zero only when the time is over', () => { assert.equal(countdown(83.2), '1:24'); assert.equal(countdown(0.4), '0:01'); assert.equal(countdown(0), '0:00'); assert.equal(countdown(-3), '0:00'); });
test('particles follow the last syllable', () => { assert.equal(particle('본관', '으로', '로'), '본관으로'); assert.equal(particle('서울', '으로', '로'), '서울로'); assert.equal(particle('도서관', '을', '를'), '도서관을'); assert.equal(particle('학교', '을', '를'), '학교를'); });
test('damaged settings keep every value that is still good', () => {
  assert.deepEqual(parseSettings(null), DEFAULTS); assert.deepEqual(parseSettings('{oops'), DEFAULTS); assert.deepEqual(parseSettings('[]'), DEFAULTS);
  const s = parseSettings(JSON.stringify({ master: 7, music: 0.25, sensitivity: 'fast', subtitles: false, quality: 'nice', shake: null })); assert.equal(s.master, 1); assert.equal(s.music, 0.25); assert.equal(s.sensitivity, DEFAULTS.sensitivity); assert.equal(s.subtitles, false); assert.equal(s.quality, null); assert.equal(s.shake, DEFAULTS.shake);
});
test('directions move to the neighbour in line, not to a closer one at the side', () => {
  const b = (x: number, y: number) => ({ x, y, w: 80, h: 30 }), from = b(100, 100), list = [b(100, 160), b(220, 135), b(220, 100), b(100, 40)];
  assert.equal(neighbour(from, list, 'down'), 0); assert.equal(neighbour(from, list, 'right'), 2); assert.equal(neighbour(from, list, 'up'), 3); assert.equal(neighbour(from, list, 'left'), -1);
});
test('a route is followed forwards and leaving it is noticed', () => {
  const p = (x: number, z: number) => ({ x, y: 0, z }), route = [p(0, 0), p(50, 0), p(50, 50), p(0, 50)]; let at = ahead(route, 10, 1); assert.equal(at, 1); at = ahead(route, 49, 20, at); assert.equal(at, 2); at = ahead(route, 20, 50, at); assert.equal(at, 3); assert.ok(offRoute(route, 20, 51, at) < 1.01); assert.ok(offRoute(route, 20, 90, at) > 39);
});
test('a notice takes the lowest gap it fits and never moves the others', () => { assert.equal(freeSlot([], 60), 0); assert.equal(freeSlot([{ from: 0, to: 60 }], 60), 60); assert.equal(freeSlot([{ from: 60, to: 120 }], 60), 0); assert.equal(freeSlot([{ from: 60, to: 120 }], 80), 120); });
test('the street of shops goes by its usual name', () => { assert.equal(streetName('고려대로24길'), '참살이길'); assert.equal(streetName('안암로'), '안암로'); });
test('every key in the corner does what the key map says', () => {
  const on = new Map<string, (e: unknown) => void>(), g = globalThis as unknown as Record<string, unknown>, before = [g.addEventListener, g.HTMLInputElement]; g.addEventListener = (k: string, f: (e: unknown) => void) => { on.set(k, f); }; g.HTMLInputElement = class {};
  try {
    const input = createInput(); input.attach({ addEventListener() {} } as unknown as HTMLElement); const context: Record<RideKind, 'foot' | 'vehicle' | 'ride'> = { foot: 'foot', skate: 'foot', car: 'vehicle', scooter: 'vehicle', tiger: 'ride', chair: 'ride' };
    for (const [kind, tips] of Object.entries(TIPS)) { assert.equal(new Set(tips.map((t) => t.cap)).size, tips.length, kind); for (const t of tips) { if (!t.action) continue; input.port.setContext(context[kind as RideKind]); on.get('keydown')!({ code: t.code, repeat: false, target: null, preventDefault() {} }); input.sample(); assert.equal(input.port.value(t.action), 1, `${kind} ${t.cap} -> ${t.action}`); on.get('keyup')!({ code: t.code }); input.sample(); } }
  } finally { [g.addEventListener, g.HTMLInputElement] = before; }
});
test('rides are told apart', () => { assert.equal(kindOfRide(null, 'foot', false), 'foot'); assert.equal(kindOfRide(null, 'skate', false), 'skate'); assert.equal(kindOfRide('taxi', null, true), 'car'); assert.equal(kindOfRide('kickboard', null, true), 'scooter'); assert.equal(kindOfRide('tiger', 'tiger', false), 'tiger'); assert.equal(kindOfRide('officeChair', 'chair', false), 'chair'); });
test('notices about driving become cards and everything else stays a receipt', () => { assert.equal(familyOf({ title: '니어미스 ×3' }), 'miss'); assert.equal(familyOf({ title: '과속 단속' }), 'camera'); assert.equal(familyOf({ title: '학사경고 2단계 · 면담' }), 'warning'); assert.equal(familyOf({ title: '학사 상담' }), null); assert.equal(familyOf({ title: '새 활동 2개' }), null); assert.equal(countIn('니어미스 ×12'), 12); assert.equal(countIn('드리프트'), null); });
test('a combo counts up while it lasts', () => { const c = new Combo(); assert.equal(c.add(), 1); c.tick(COMBO_S - 0.1); assert.equal(c.add(), 2); assert.equal(c.add(7), 7); c.tick(COMBO_S + 0.1); assert.equal(c.count, 0); assert.equal(c.add(), 1); assert.equal(gradeOf(1), 'C+'); assert.equal(gradeOf(9), 'A+'); });
test('the length of a trick is read from its notice', () => { assert.equal(secondsIn('공중 체공 1.4초 · +500원'), 1.4); assert.equal(secondsIn('0.4m 차이 · +200원'), 0); });
test('prompts that say no are recognised', () => { for (const t of ['접수기 점검 중 12초', '보는 눈이 있어서 갈아입을 수 없습니다', '접수기: 4단계부터는 총장님 결재가 필요합니다', '쫓기는 중에는 쓸 수 없습니다', '오늘 전은 다 부쳤습니다']) assert.ok(refuses(t), t); for (const t of ['세단 타기', '소명서 제출 (4초)', '과잠 바꿔 입기 15,000원', '할머니의 전 먹기', '바로 다시 하기']) assert.ok(!refuses(t, 20000), t); assert.ok(refuses('과잠 바꿔 입기 15,000원', 3000)); });
test('the board writes about what happened, fills in every blank and keeps talking', () => {
  for (const [k, v] of Object.entries(TOPICS)) { assert.ok(v.posts.length >= 2 && v.replies.length >= 3, k); for (const [a, b] of v.posts) { assert.ok(a.length <= 34, `${k}: ${a}`); for (const m of `${a}${b}`.matchAll(/\{(\w+)\}/g)) assert.ok(['place', 'n', 'title'].includes(m[1]), m[0]); } }
  let r = 1; const environment = { clockMinutes: 600, weather: 'clear' }, s = { environment, random: () => () => { r = (r * 16807) % 2147483647; return r / 2147483647; } } as unknown as ConstructorParameters<typeof Board>[0], b = new Board(s, () => '참살이길'), seen: string[] = []; b.onPost = (p) => { seen.push(p.topic); };
  b.about('tigerRide'); b.about('tigerRide'); b.about('speeding', { n: 63 }); b.about('done', { title: '9시 출석 레이스' }); for (let i = 0; i < 60 * 60; i++) b.tick(1 / 60, false);
  assert.deepEqual(seen, ['tigerRide', 'speeding', 'done']); for (const p of b.posts) { assert.ok(!/[{}]/.test(p.title + p.body + p.replies.map((q) => q.text).join('')), p.title); assert.ok(p.replies.length >= 2 && p.likes > 0, p.title); } assert.equal(b.unread, 3); b.seen(); assert.equal(b.unread, 0); const likes = b.posts[0].likes; b.like(b.posts[0]); assert.equal(b.posts[0].likes, likes + 1); b.like(b.posts[0]); assert.equal(b.posts[0].likes, likes);
});
test('a question is split into its answers', () => { assert.deepEqual(choices({ key: 'A · W · S', text: 'A 자고 아침 맞기   W 깨어날 곳을 여기로   S 그만두기' }), [{ cap: 'A', text: '자고 아침 맞기' }, { cap: 'W', text: '깨어날 곳을 여기로' }, { cap: 'S', text: '그만두기' }]); assert.equal(choices({ key: 'E', text: '세단 타기' }), null); assert.equal(choices(null), null); });

class MiniClassList {
  #set = new Set<string>();
  syncFrom(v: string): void { this.#set = new Set(v.split(/\s+/).filter(Boolean)); }
  toString(): string { return [...this.#set].join(' '); }
  add(...c: string[]): void { for (const x of c) this.#set.add(x); }
  remove(...c: string[]): void { for (const x of c) this.#set.delete(x); }
  contains(c: string): boolean { return this.#set.has(c); }
  toggle(c: string, force?: boolean): boolean { const on = force ?? !this.#set.has(c); if (on) this.#set.add(c); else this.#set.delete(c); return on; }
}

class MiniEl {
  readonly tag: string;
  readonly attrs = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly classList = new MiniClassList();
  children: (MiniEl | string)[] = [];
  #text = '';
  constructor(tag: string) { this.tag = tag.toLowerCase(); }
  get className(): string { return this.classList.toString(); }
  set className(v: string) { this.classList.syncFrom(v); }
  get textContent(): string { return this.children.length ? this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('') : this.#text; }
  set textContent(v: string) { this.children = []; this.#text = v; }
  setAttribute(k: string, v: string): void { if (k === 'class') this.className = v; else this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return k === 'class' ? this.className : (this.attrs.get(k) ?? null); }
  append(...nodes: (MiniEl | string)[]): void { this.children.push(...nodes); }
  replaceChildren(...nodes: (MiniEl | string)[]): void { this.children = [...nodes]; this.#text = ''; }
  addEventListener(): void {}
  findAll(pred: (el: MiniEl) => boolean, out: MiniEl[] = []): MiniEl[] {
    for (const c of this.children) {
      if (typeof c === 'string') continue;
      if (pred(c)) out.push(c);
      c.findAll(pred, out);
    }
    return out;
  }
  find(pred: (el: MiniEl) => boolean): MiniEl | null { return this.findAll(pred)[0] ?? null; }
}

function withFakeDom<T>(fn: () => T): T {
  const g = globalThis as unknown as Record<string, unknown>, prev = g.document;
  g.document = { createElement: (tag: string) => new MiniEl(tag), createElementNS: (_ns: string, tag: string) => new MiniEl(tag) };
  try { return fn(); } finally { g.document = prev; }
}

test('mission reward strings split cleanly into labels, values and keycaps', () => {
  assert.deepEqual(parseReward('첫 완료 3학점'), { key: null, label: '첫 완료', value: '3학점' });
  assert.deepEqual(parseReward('상금 15,000원'), { key: null, label: '상금', value: '15,000원' });
  assert.deepEqual(parseReward('상금 (연속 85%) 12,800원'), { key: null, label: '상금 (연속 85%)', value: '12,800원' });
  assert.deepEqual(parseReward('신기록 (이전 48.2초)'), { key: null, label: '신기록', value: '이전 48.2초' });
  assert.deepEqual(parseReward('E 바로 다시 하기'), { key: 'E', label: '바로 다시 하기', value: null });
  assert.deepEqual(parseReward('+5,000원'), { key: null, label: '', value: '+5,000원' });
  assert.deepEqual(parseReward('칭호 "지각 방어자"'), { key: null, label: '칭호 "지각 방어자"', value: null });
});

test('Result renders gold, clear, fail and null states with stamps, rewards and timer bar', () => {
  withFakeDom(() => {
    const res = new Result();
    const root = res.root as unknown as MiniEl;
    assert.equal(root.getAttribute('role'), 'status');
    assert.equal(root.classList.contains('on'), false);

    res.update({ title: '9시 출석 레이스 42.3초', line: '교수님보다 먼저 착석했습니다.', rewards: ['첫 완료 3학점', '금메달 1학점', '상금 15,000원', '신기록 (이전 48.2초)'], medal: 'gold' });
    assert.equal(root.classList.contains('on'), true);
    assert.equal(root.dataset.medal, 'gold');
    assert.equal(root.find((e) => e.tag === 'h2')?.textContent, VERDICT_MEDALS.gold.heading);
    assert.equal(root.find((e) => e.classList.contains('verdict-code'))?.textContent, '성적 제01호');
    assert.equal(root.find((e) => e.tag === 'h3')?.textContent, '9시 출석 레이스 42.3초');
    assert.equal(root.find((e) => e.classList.contains('stamp'))?.textContent, 'A+');
    assert.equal(root.findAll((e) => e.classList.contains('item')).length, 4);
    assert.ok(root.find((e) => e.classList.contains('verdict-timer')), 'timer bar rendered');

    res.update({ title: '학식 배달 1:12', line: '국물이 식기 전에 도착했습니다.', rewards: [], medal: 'clear' });
    assert.equal(root.dataset.medal, 'clear');
    assert.equal(root.find((e) => e.tag === 'h2')?.textContent, VERDICT_MEDALS.clear.heading);
    assert.equal(root.find((e) => e.classList.contains('verdict-code'))?.textContent, '성적 제02호');
    assert.equal(root.find((e) => e.classList.contains('stamp'))?.textContent, '통과');
    assert.equal(root.find((e) => e.classList.contains('items')), null, 'empty rewards omit .items');

    res.update({ title: '9시 출석 레이스', line: '출석부가 닫혔습니다.', rewards: ['E 바로 다시 하기'], medal: 'fail' });
    assert.equal(root.dataset.medal, 'fail');
    assert.equal(root.find((e) => e.tag === 'h2')?.textContent, VERDICT_MEDALS.fail.heading);
    assert.equal(root.find((e) => e.classList.contains('verdict-code'))?.textContent, '통지 제03호');
    assert.equal(root.find((e) => e.classList.contains('stamp'))?.textContent, '재수강');
    assert.equal(root.find((e) => e.tag === 'kbd')?.textContent, 'E');

    res.update(null);
    assert.equal(root.classList.contains('on'), false);
    assert.equal(root.dataset.medal, undefined);
  });
});

test('Punch renders compact feat and warning cards and respects blocked/clear', () => {
  withFakeDom(() => {
    const p = new Punch();
    const root = p.root as unknown as MiniEl;
    p.show(featCard('miss', '니어미스 ×3', '0.4m 차이 · +400원', 3, 0));
    assert.equal(root.classList.contains('on'), true);
    assert.equal(root.dataset.tone, 'feat');
    assert.equal(root.dataset.family, 'miss');
    assert.equal(root.find((e) => e.tag === 'em')?.textContent, 'B+');
    assert.equal(root.find((e) => e.tag === 'b')?.textContent, '×3');

    p.show({ family: 'warning', title: '학사경고 2단계', body: '경비대가 추적합니다', note: '', seal: '면담', combo: 0, tone: 'warn' });
    assert.equal(root.dataset.tone, 'warn');
    assert.equal(root.find((e) => e.tag === 'b')?.textContent, '');

    p.tick(0.1, 4, true);
    assert.equal(root.classList.contains('on'), false, 'blocked hides punch card');
    p.clear();
    assert.equal(root.dataset.tone, undefined);
  });
});

test('HUD CSS keeps .verdict and .mid off screen center and preserves reduced-motion', () => {
  const css = readFileSync(new URL('../../src/ui/ui.css', import.meta.url), 'utf8');
  const verdictBlock = /(?:^|\n)\.verdict\{[^}]+\}/.exec(css)?.[0] ?? '';
  const midBlock = /(?:^|\n)\.mid\{[^}]+\}/.exec(css)?.[0] ?? '';

  assert.ok(verdictBlock.length > 0, '.verdict rule present');
  assert.ok(!/left\s*:\s*50%/.test(verdictBlock), '.verdict must not be centered at left: 50%');
  assert.ok(/right\s*:\s*var\(--gap\)/.test(verdictBlock), '.verdict must anchor to the right edge');
  assert.ok(/pointer-events\s*:\s*none/.test(verdictBlock), '.verdict must keep pointer-events: none');

  assert.ok(midBlock.length > 0, '.mid rule present');
  assert.ok(!/left\s*:\s*50%/.test(midBlock), '.mid must not be centered at left: 50%');
  assert.ok(/left\s*:\s*var\(--gap\)/.test(midBlock), '.mid must anchor below top-left objective');
  assert.ok(/justify-items\s*:\s*start/.test(midBlock), '.mid must left-align punch cards');

  assert.ok(/\.hud:has\(\+\s*\.verdict\.on\)\s*\.notice\.on/.test(css), 'verdict separates cleanly from .notice');
  assert.ok(/@media\s*\(max-width\s*:\s*900px\)/.test(css), 'narrow viewport responsive rule present');
  assert.ok(/@media\s*\(prefers-reduced-motion\s*:\s*reduce\)/.test(css), 'prefers-reduced-motion rule preserved');
  assert.ok(!/\.(verdict|grade|punch)[^{]*\{[^}]*border-left\s*:/.test(css), 'no one-sided left accent bar on verdict/grade/punch');
});
