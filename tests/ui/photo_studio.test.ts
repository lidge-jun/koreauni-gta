/**
 * The studio of the phone camera (src/ui/photo.ts): film looks, grid, postcard, the badge of the twelve views,
 * saving, one judgement of the photo challenge per picture, and that nothing of it stays behind on the page. Runs against a small page made of plain objects.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { PerspectiveCamera } from 'three/webgpu';
import { onCue, type Cue } from '../../src/audio/cues.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { PhotoChallengeController } from '../../src/gameplay/photo_challenge/controller.ts';
import { createPhotoChallenge, photoChallengeOf } from '../../src/gameplay/photo_challenge/index.ts';
import type { CaptureSource, PhotoChallengeAPI } from '../../src/gameplay/photo_challenge/index.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../../src/gameplay/photo_challenge/catalog.ts';
import { FILMS, Photo } from '../../src/ui/photo.ts';

const STYLE_ID = 'ku-photo-studio-style';
type Handler = (e: FakeEvent) => void;

class FakeEvent {
  readonly type: string; target: unknown = null; stopped = false; cut = false; prevented = false; [key: string]: unknown;
  constructor(type: string, init: Record<string, unknown> = {}) { this.type = type; Object.assign(this, init); }
  stopPropagation(): void { this.stopped = true; }
  stopImmediatePropagation(): void { this.stopped = true; this.cut = true; }
  preventDefault(): void { this.prevented = true; }
}

/** Keeps listeners apart by function and capture, the way a browser does. */
class Listeners {
  list: { type: string; fn: Handler; capture: boolean }[] = [];
  add(type: string, fn: Handler, o?: boolean | { capture?: boolean }): void { const capture = typeof o === 'object' ? o.capture ?? false : o ?? false; if (!this.list.some((l) => l.type === type && l.fn === fn && l.capture === capture)) this.list.push({ type, fn, capture }); }
  remove(type: string, fn: Handler, o?: boolean | { capture?: boolean }): void { const capture = typeof o === 'object' ? o.capture ?? false : o ?? false; this.list = this.list.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture)); }
  run(e: FakeEvent): void { for (const l of [...this.list]) { if (e.cut) return; if (l.type === e.type) l.fn(e); } }
}

interface Drawing { op: string; filter: string; fill: string; stroke: string; args: unknown[] }
class FakeContext {
  readonly log: Drawing[] = []; filter = 'none'; fillStyle = ''; strokeStyle = ''; font = ''; textAlign = ''; textBaseline = ''; lineWidth = 1; lineJoin = '';
  #note(op: string, args: unknown[]): void { this.log.push({ op, filter: this.filter, fill: this.fillStyle, stroke: this.strokeStyle, args }); }
  drawImage(...a: unknown[]): void { this.#note('drawImage', a); }
  fillRect(...a: unknown[]): void { this.#note('fillRect', a); }
  strokeRect(...a: unknown[]): void { this.#note('strokeRect', a); }
  fillText(...a: unknown[]): void { this.#note('fillText', a); }
  strokeText(...a: unknown[]): void { this.#note('strokeText', a); }
  of(op: string): Drawing[] { return this.log.filter((d) => d.op === op); }
}

class El {
  readonly tagName: string; parent: El | null = null; children: (El | string)[] = []; readonly attrs = new Map<string, string>(); readonly style: Record<string, string> = { filter: '' }; readonly on = new Listeners();
  width = 0; height = 0; offsetWidth = 0; readonly context = new FakeContext();
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  readonly classList = {
    all: (): string[] => (this.attrs.get('class') ?? '').split(/\s+/).filter(Boolean),
    contains: (c: string): boolean => this.classList.all().includes(c),
    add: (c: string): void => { this.classList.toggle(c, true); }, remove: (c: string): void => { this.classList.toggle(c, false); },
    toggle: (c: string, force?: boolean): void => { const now = new Set(this.classList.all()); if (force ?? !now.has(c)) now.add(c); else now.delete(c); this.attrs.set('class', [...now].join(' ')); },
  };
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string): void { this.attrs.delete(k); }
  append(...c: (El | string)[]): void { for (const x of c) { if (x instanceof El) x.parent = this; this.children.push(x); } }
  remove(): void { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  get textContent(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v: string) { this.children = [v]; }
  addEventListener(t: string, f: Handler, o?: boolean): void { this.on.add(t, f, o); }
  getContext(): FakeContext { return this.context; }
  toBlob(done: (b: object | null) => void, type: string): void { blobs.push({ type, done }); if (!holdBlobs) done({}); }
  /** Bubbles up to the window. */
  send(e: FakeEvent): FakeEvent { e.target = this; for (let n: El | null = this; n && !e.stopped; n = n.parent) n.on.run(e); if (!e.stopped) page.run(e); return e; }
  click(): void { if (this.attrs.has('disabled')) return; clicked.push(this); this.send(new FakeEvent('click', { button: 0 })); }
  all(): El[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [c, ...c.all()])); }
  find(cls: string): El { const e = this.all().find((x) => x.classList.contains(cls)); assert.ok(e, `no .${cls}`); return e; }
}

let page = new Listeners(), head = new El('head'), made: El[] = [], clicked: El[] = [], blobs: { type: string; done: (b: object | null) => void }[] = [], holdBlobs = false, revoked: string[] = [], cues: Cue[] = [], ms = 0, offCue = (): void => {};
const before = new Map<string, PropertyDescriptor | undefined>(), realCreate = URL.createObjectURL, realRevoke = URL.revokeObjectURL, realNow = performance.now;
const put = (k: string, value: unknown): void => { if (!before.has(k)) before.set(k, Object.getOwnPropertyDescriptor(globalThis, k)); Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }); };

beforeEach(() => {
  page = new Listeners(); head = new El('head'); made = []; clicked = []; blobs = []; holdBlobs = false; revoked = []; cues = []; ms = 1000; let n = 0;
  put('document', { head, createElement: (t: string) => { const e = new El(t); made.push(e); return e; }, getElementById: (id: string) => head.all().find((e) => e.getAttribute('id') === id) ?? null });
  put('addEventListener', (t: string, f: Handler, o?: boolean) => { page.add(t, f, o); }); put('removeEventListener', (t: string, f: Handler, o?: boolean) => { page.remove(t, f, o); });
  URL.createObjectURL = () => `blob:${++n}`; URL.revokeObjectURL = (u) => { revoked.push(u); }; performance.now = () => ms; offCue = onCue((c) => { cues.push(c); });
});
afterEach(() => {
  offCue(); URL.createObjectURL = realCreate; URL.revokeObjectURL = realRevoke; performance.now = realNow;
  for (const [k, d] of before) { if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]; } before.clear();
});

const GATE = ANAM_12_LANDMARKS.find((l) => l.id === 'main_gate')!;
function studio(progress: Record<string, number> = {}, viewFilter = '') {
  const camera = new PerspectiveCamera(60, 16 / 9), changes: boolean[] = [], view = new El('canvas'); view.width = 1920; view.height = 1080; view.style.filter = viewFilter;
  let looks = 0; const environment = { clockMinutes: 14 * 60 + 20 };
  const s = { camera, environment, world: { terrainHeight: () => { looks++; return 0; } }, entities: { playerId: 1, get: () => undefined }, save: { read: () => ({ status: 'ok', save: { progress } }) } } as unknown as Services;
  const photo = new Photo(s, view as unknown as HTMLCanvasElement, () => '고려대 정문', (on) => { changes.push(on); }), root = photo.root as unknown as El;
  const chips = root.all().filter((e) => e.classList.contains('ku-chip'));
  return {
    s, photo, view, root, chips, changes, camera, environment, progress, chip: (cap: string): El => chips.find((c) => c.textContent.startsWith(cap))!, badge: root.find('ku-aim'), grid: root.find('ku-grid'),
    /** How often the twelve views were compared with the camera. */
    looks: (): number => looks / ANAM_12_LANDMARKS.length,
    key(code: string, more: Record<string, unknown> = {}): FakeEvent { const e = new FakeEvent('keydown', { code, repeat: false, ...more }); e.target = more.target ?? view; page.run(e); return e; },
    aim(l = GATE): void { camera.position.set(l.at[0], 1.6, l.at[1] + 20); camera.lookAt(l.at[0], 3, l.at[1]); }, away(): void { camera.position.set(3000, 1.6, 3000); },
    /** Takes a picture and gives back the canvas it was drawn on. */
    async shoot(): Promise<El> { const from = made.length; photo.take(); photo.frame(); await Promise.resolve(); return made.slice(from).find((e) => e.tagName === 'CANVAS')!; },
  };
}
const pressed = (e: El): string | null => e.getAttribute('aria-pressed');

test('there are four film looks and the first one leaves the picture alone', () => { assert.deepEqual(FILMS.map((f) => f.name), ['원본', '안암 35mm', '크림슨 엽서', '고대 흑백']); assert.equal(FILMS[0].filter, 'none'); assert.match(FILMS[3].filter, /grayscale\(1\)/); assert.equal(new Set(FILMS.map((f) => f.filter)).size, 4); });
test('keys 1 to 4 colour the canvas, and exactly one chip is down', () => {
  const t = studio(); t.photo.open(); assert.equal(t.view.style.filter, '');
  for (const i of [1, 2, 3, 0]) { t.key(`Digit${i + 1}`); assert.equal(t.view.style.filter, i === 0 ? '' : FILMS[i].filter); assert.deepEqual(t.chips.slice(0, 4).map(pressed), FILMS.map((_, k) => String(k === i))); }
  t.key('Numpad4'); assert.equal(t.view.style.filter, FILMS[3].filter); t.photo.dispose();
});
test('closing gives the canvas back the filter it had, also after several looks', () => { const t = studio({}, 'blur(2px)'); t.photo.open(); assert.equal(t.view.style.filter, 'blur(2px)'); t.key('Digit2'); t.key('Digit3'); t.photo.open(); t.key('Digit4'); t.photo.close(); assert.equal(t.view.style.filter, 'blur(2px)'); t.photo.dispose(); assert.equal(t.view.style.filter, 'blur(2px)'); });
test('disposing an open camera restores the canvas without opening the phone again', () => { const t = studio({}, 'contrast(1.1)'); t.photo.open(); t.key('Digit3'); t.photo.dispose(); assert.equal(t.view.style.filter, 'contrast(1.1)'); assert.equal(t.photo.active, false); assert.deepEqual(t.changes, [true]); });
test('a closed camera never touches the canvas, and the chosen film is back on opening', () => { const t = studio(); t.photo.open(); t.key('Digit2'); t.photo.close(); t.view.style.filter = 'sepia(1)'; t.photo.close(); t.photo.frame(); assert.equal(t.view.style.filter, 'sepia(1)'); t.photo.open(); assert.equal(t.view.style.filter, FILMS[1].filter); t.photo.close(); assert.equal(t.view.style.filter, 'sepia(1)'); t.photo.dispose(); });
test('the picture gets the same film as the canvas, and the writing on it does not', async () => { const t = studio(); t.photo.open(); for (const [i, f] of FILMS.entries()) { t.key(`Digit${i + 1}`); const g = (await t.shoot()).context; assert.equal(g.of('drawImage')[0].filter, f.filter); assert.equal(g.of('fillText')[0].filter, 'none'); } t.photo.dispose(); });
test('G shows and hides the grid of thirds', () => { const t = studio(); t.photo.open(); assert.equal(t.grid.children.length, 4); assert.equal(t.grid.classList.contains('on'), false); t.key('KeyG'); assert.equal(t.grid.classList.contains('on'), true); assert.equal(pressed(t.chip('G')), 'true'); t.chip('G').click(); assert.equal(t.grid.classList.contains('on'), false); assert.equal(pressed(t.chip('G')), 'false'); t.photo.dispose(); });
test('without the postcard a picture looks the way it always did', async () => { const t = studio(); t.photo.open(); const c = await t.shoot(), g = c.context; assert.deepEqual([c.width, c.height], [1280, 720]); assert.deepEqual(g.of('drawImage')[0].args.slice(1), [0, 0, 1280, 720]); assert.deepEqual(g.log.map((d) => d.op), ['drawImage', 'strokeText', 'fillText']); assert.deepEqual(g.of('fillText')[0].args, ['고려대 정문 14:20', 1254, 694]); t.photo.dispose(); });
test('F puts the picture on an ivory card with crimson hairlines, place and time', async () => {
  const t = studio(); t.photo.open(); t.key('KeyF'); assert.equal(pressed(t.chip('F')), 'true'); const c = await t.shoot(), g = c.context, [, x, y, w, h] = g.of('drawImage')[0].args as number[];
  assert.equal(g.log[0].op, 'fillRect'); assert.equal(g.log[0].fill, '#f6f1e7'); assert.deepEqual(g.log[0].args, [0, 0, c.width, c.height]); assert.equal(g.of('strokeRect')[0].stroke, '#8b0029');
  assert.equal(c.width, 1280); assert.equal(x + w + x, c.width); assert.ok(Math.abs(w / h - 16 / 9) < 0.01, 'the picture keeps its shape'); assert.ok(c.height - y - h > 3 * y, 'the wide margin is at the bottom');
  assert.deepEqual(g.of('fillText').map((d) => d.args[0]), ['KOREA UNIV. · ANAM', '고려대 정문', '14:20']); for (const d of g.of('fillText')) assert.ok((d.args[2] as number) > y + h && (d.args[2] as number) < c.height); assert.equal(g.of('strokeText').length, 0);
  t.key('KeyF'); assert.equal((await t.shoot()).height, 720); t.photo.dispose();
});
test('the badge names the view in the frame and goes away with it', () => { const t = studio(); t.aim(); t.photo.frame(); assert.equal(t.badge.classList.contains('on'), false, 'closed camera'); t.photo.open(); t.photo.frame(); assert.equal(t.badge.classList.contains('on'), true); assert.equal(t.badge.textContent, '안암 12경 조준 · 고려대 정문'); t.away(); ms += 200; t.photo.frame(); assert.equal(t.badge.classList.contains('on'), false); t.photo.dispose(); });
test('every one of the twelve views can be locked on', () => { const t = studio(); t.photo.open(); for (const l of ANAM_12_LANDMARKS) { t.aim(l); ms += 200; t.photo.frame(); assert.equal(t.badge.textContent, `안암 12경 조준 · ${l.name}`); } t.photo.dispose(); });
test('the frame is judged five times a second, however fast the game draws', () => { const t = studio(); t.photo.open(); for (let i = 0; i < 120; i++) { t.photo.frame(); ms += 1000 / 120; } assert.equal(t.looks(), 5); t.photo.close(); for (let i = 0; i < 10; i++) { ms += 200; t.photo.frame(); } assert.equal(t.looks(), 5, 'a closed camera does not look'); t.photo.dispose(); });
test('closing takes the badge away and opening looks at once', () => { const t = studio(); t.aim(); t.photo.open(); t.photo.frame(); t.photo.close(); assert.equal(t.badge.classList.contains('on'), false); t.photo.open(); t.photo.frame(); assert.equal(t.badge.classList.contains('on'), true); t.photo.dispose(); });
test('a view with a stamp carries a tick, from the save or from the running challenge', () => {
  const t = studio({ [photoStampKey('main_gate')]: 1 }); t.aim(); t.photo.open(); t.photo.frame(); assert.equal(t.badge.textContent, '안암 12경 조준 · 고려대 정문 ✓'); t.photo.dispose();
  const got = new Set<string>(); put('window', { __photoChallenge: { hasStamp: (id: string) => got.has(id) } as Partial<PhotoChallengeAPI> }); const u = studio(); u.aim(); u.photo.open(); u.photo.frame(); assert.equal(u.badge.textContent, '안암 12경 조준 · 고려대 정문'); got.add('main_gate'); ms += 200; u.photo.frame(); assert.equal(u.badge.textContent, '안암 12경 조준 · 고려대 정문 ✓'); u.photo.dispose();
});
test('twelve pictures are kept, older ones give their memory back', async () => { const t = studio(); t.photo.open(); for (let i = 0; i < 14; i++) await t.shoot(); assert.equal(t.photo.shots.length, 12); assert.deepEqual(revoked, ['blob:1', 'blob:2']); assert.deepEqual(t.photo.shots[0], { url: 'blob:3', place: '고려대 정문', at: '14:20' }); assert.ok(blobs.every((b) => b.type === 'image/jpeg')); assert.ok(t.root.textContent.includes('12장')); t.photo.dispose(); assert.equal(revoked.length, 14); assert.equal(new Set(revoked).size, 14); assert.equal(t.photo.shots.length, 0); });
test('a picture that is finished after the end is thrown away', async () => { const t = studio(); t.photo.open(); holdBlobs = true; await t.shoot(); t.photo.dispose(); blobs[0].done({}); assert.equal(t.photo.shots.length, 0); assert.deepEqual(revoked, []); });
test('D and the button download the newest picture', async () => {
  const t = studio(); t.photo.open(); assert.equal(t.chip('D').getAttribute('disabled'), ''); t.key('KeyD'); assert.equal(clicked.length, 0); assert.equal(cues.at(-1), 'error');
  await t.shoot(); t.environment.clockMinutes = 9 * 60 + 5; await t.shoot(); assert.equal(t.chip('D').getAttribute('disabled'), null); t.key('KeyD'); const a = clicked.at(-1)!; assert.equal(a.tagName, 'A'); assert.equal(a.getAttribute('href'), 'blob:2'); assert.equal(a.getAttribute('download'), 'koreauni-0905.jpg');
  clicked = []; t.chip('D').click(); assert.equal(clicked.filter((e) => e.tagName === 'A').length, 1); assert.equal(t.photo.shots.length, 2); t.photo.dispose();
});
test('a press on the controls takes no picture and moves no focus, a press on the view takes one', async () => {
  const t = studio(); t.photo.open(); for (const c of [...t.chips, t.root.find('ku-studio')]) { const e = c.send(new FakeEvent('mousedown', { button: 0 })); assert.equal(e.stopped, true); assert.equal(e.prevented, true); c.click(); } t.photo.frame(); await Promise.resolve(); assert.equal(t.photo.shots.length, 0);
  t.view.send(new FakeEvent('mousedown', { button: 2 })); t.photo.frame(); await Promise.resolve(); assert.equal(t.photo.shots.length, 0); t.view.send(new FakeEvent('mousedown', { button: 0 })); t.photo.frame(); await Promise.resolve(); assert.equal(t.photo.shots.length, 1); t.photo.dispose();
});
test('chips do the same as their keys', () => { const t = studio(); t.photo.open(); for (const i of [3, 1, 2]) { t.chip(String(i + 1)).click(); assert.equal(t.view.style.filter, FILMS[i].filter); } t.chip('F').click(); assert.equal(pressed(t.chip('F')), 'true'); t.photo.dispose(); });
test('a closed camera leaves every key and chip to the game', () => { const t = studio(); for (const code of ['Digit2', 'Digit3', 'KeyG', 'KeyF', 'KeyD']) { const e = t.key(code); assert.equal(e.prevented || e.stopped, false, code); } for (const c of t.chips) c.click(); assert.equal(t.view.style.filter, ''); assert.equal(t.grid.classList.contains('on'), false); assert.equal(pressed(t.chip('F')), 'false'); assert.deepEqual(cues, []); t.photo.dispose(); });
test('an open camera takes only its own keys', () => {
  const t = studio(); t.photo.open(); for (const code of ['Escape', 'Enter', 'Tab', 'KeyM', 'KeyW', 'Digit5']) assert.equal(t.key(code).stopped, false, code); for (const mod of ['ctrlKey', 'metaKey', 'altKey']) assert.equal(t.key('KeyD', { [mod]: true }).prevented, false, mod); t.key('KeyG', { target: new El('input') }); assert.equal(t.grid.classList.contains('on'), false);
  const e = t.key('KeyG'); assert.ok(e.stopped && e.prevented); assert.ok(t.key('KeyG', { repeat: true }).stopped); assert.equal(t.grid.classList.contains('on'), true, 'a held key counts once'); t.photo.dispose();
});
test('zoom and lens work as before', () => { const t = studio(); t.photo.lens(); assert.equal(t.camera.fov, 60); t.photo.open(); t.photo.zoom(2); t.photo.lens(); assert.ok(Math.abs(Math.tan(t.camera.fov * Math.PI / 360) - Math.tan(Math.PI / 6) / 2) < 1e-9); assert.ok(t.root.textContent.includes('2.0배')); t.photo.zoom(100); assert.ok(t.root.textContent.includes('6.0배')); page.run(new FakeEvent('wheel', { deltaY: 1 })); assert.ok(t.root.textContent.includes('5.4배')); t.photo.close(); t.photo.open(); assert.ok(t.root.textContent.includes('1.0배')); assert.deepEqual(t.changes, [true, false, true]); t.photo.dispose(); });
test('one scoped style sheet serves every camera and leaves with the last one', () => { const sheets = (): El[] => head.all().filter((e) => e.getAttribute('id') === STYLE_ID), a = studio(), b = studio(); assert.equal(sheets().length, 1); for (const line of sheets()[0].textContent.trim().split('\n')) assert.ok(line.startsWith(':where(.finder) '), line); a.photo.dispose(); a.photo.dispose(); assert.equal(sheets().length, 1); b.photo.dispose(); assert.equal(sheets().length, 0); });
test('dispose removes every listener', () => { const t = studio(); assert.deepEqual(page.list.map((l) => l.type).sort(), ['keydown', 'mousedown', 'wheel']); t.photo.open(); t.photo.dispose(); assert.deepEqual(page.list, []); });
test('the shutter sounds once per picture, in the task of the press and not in the frame', async () => {
  const t = studio(), shutters = (): number => cues.filter((c) => c === 'shutter').length; t.photo.open();
  t.photo.take(); t.photo.take(); await Promise.resolve(); assert.equal(shutters(), 1, 'before the frame, and one picture sounds once'); t.photo.frame(); await Promise.resolve(); assert.equal(shutters(), 1, 'the frame adds none'); assert.equal(t.photo.shots.length, 1);
  await t.shoot(); assert.equal(shutters(), 2); assert.equal(t.photo.shots.length, 2); t.photo.dispose();
});
test('one press is judged once by the photo challenge, however many ticks pass before the frame', async () => {
  const t = studio(), hud = emptyHud(); hud.screen = 'playing'; hud.money = 5000;
  Object.assign(t.s, { hud, events: { emit: () => undefined }, save: { read: () => ({ status: 'empty' }), write: () => undefined } });
  const judged: CaptureSource[] = [], real = PhotoChallengeController.prototype.capture;
  PhotoChallengeController.prototype.capture = function (source = 'api', override) { judged.push(source); return real.call(this, source, override); };
  const challenge = createPhotoChallenge(t.s, { headless: true }); let tick = 0;
  const ticks = (n: number): void => { for (let i = 0; i < n; i++) challenge.tick!.script!({ tick: ++tick } as never); };
  try {
    await challenge.init(); t.aim(); t.photo.open(); t.photo.take(); await Promise.resolve(); ticks(6); t.photo.frame(); await Promise.resolve(); ticks(6); t.photo.frame(); await Promise.resolve();
    assert.deepEqual(judged, ['phone_camera']); assert.equal(t.photo.shots.length, 1); assert.equal(cues.filter((c) => c === 'shutter').length, 1); assert.equal(cues.filter((c) => c === 'stamp').length, 1);
    const last = photoChallengeOf(t.s)!.snapshot().lastCapture!; assert.equal(last.firstTime, true); assert.equal(last.landmark?.id, 'main_gate'); assert.equal(hud.money, 5000 + last.rewardWon);
    assert.equal(hud.toasts.length, 1, 'nothing covers the notice of the first stamp'); assert.match(hud.toasts[0].title, /기록 완료/);
    // A second press is a second picture, and only then the challenge says that it has this view.
    t.photo.take(); await Promise.resolve(); ticks(6); t.photo.frame(); await Promise.resolve(); assert.deepEqual(judged, ['phone_camera', 'phone_camera']); assert.match(hud.toasts.at(-1)!.title, /이미 기록됨/);
  } finally { PhotoChallengeController.prototype.capture = real; challenge.dispose?.(); t.photo.dispose(); }
});
