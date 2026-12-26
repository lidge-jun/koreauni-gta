/**
 * The phone, the map and the menus in a real browser. The page runs the real modules ui and phone_apps in the order in which the game
 * starts them, with the real keyboard, loop, event bus and entity store, over a flat stand-in for the city, because the map data is no part of this
 * repository. Without the Chromium of Playwright (npx playwright install chromium) the tests in the page are reported as skipped.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import type { EntityStore } from '../../src/contracts/entity.ts';
import type { HudState } from '../../src/contracts/hud.ts';
import type { AnamCarService, PhoneAppsRuntime } from '../../src/ui/phone_apps/index.ts';
import type { MapScreen } from '../../src/ui/mapscreen.ts';
import type { settings as Prefs } from '../../src/ui/settings.ts';
import type { Guide } from '../../src/ui/waypoint.ts';

interface Harness {
  hud: HudState; entities: EntityStore; apps: PhoneAppsRuntime & { view: NonNullable<PhoneAppsRuntime['view']>; anamcar: AnamCarService }; settings: typeof Prefs; radioState: { set(v: object): void };
  /** listeners on the window and the page that are still there */ heard: Map<string, number>;
  frames(n?: number): Promise<void>; go(screen: HudState['screen'], n?: number): Promise<void>; active(): string; dispose(): void; fakeMap(): { map: MapScreen; guide: Guide; canvas: HTMLCanvasElement };
}
declare const H: Harness;
declare global { interface Window { errors: string[] } }

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCRIPT = String.raw`
import { Scene, PerspectiveCamera } from 'three/webgpu';
import { createEntityStore } from '/src/app/entities.ts';
import { createEnvironment } from '/src/app/environment.ts';
import { createEventBus } from '/src/app/events.ts';
import { createLoop } from '/src/app/loop.ts';
import { createQuality } from '/src/app/quality.ts';
import { createRandom } from '/src/app/random.ts';
import { createSave } from '/src/app/save.ts';
import { radioState } from '/src/audio/cues.ts';
import { EntityKind } from '/src/contracts/entity.ts';
import { emptyHud } from '/src/contracts/hud.ts';
import { createInput } from '/src/input/keyboard.ts';
import { Carto } from '/src/ui/carto.ts';
import { MapScreen } from '/src/ui/mapscreen.ts';
import { createModule as ui } from '/src/ui/module.ts';
import { createModule as phoneApps } from '/src/ui/phone_apps/module.ts';
import { settings } from '/src/ui/settings.ts';
import { Guide } from '/src/ui/waypoint.ts';

window.FontFace = class { async load() { return this; } };
document.fonts.add = () => document.fonts;
const errors = window.errors = [], keep = (where) => (e) => { errors.push(where + ': ' + (e?.stack ?? e)); };
addEventListener('error', (e) => { errors.push('window: ' + e.message); });
const heard = new Map();
for (const target of [window, document]) {
  const { addEventListener: add, removeEventListener: remove } = target, live = new Map();
  const id = (k, f, o) => { const list = live.get(f) ?? new Set(); live.set(f, list); return [list, k + ':' + Boolean(typeof o === 'object' ? o?.capture : o)]; };
  // Playwright listens on the window for its own clicks. Those are not counted.
  target.addEventListener = (k, f, o) => { if (String(f).includes('_hitTargetInterceptor') || k.startsWith('__playwright')) { add.call(target, k, f, o); return; } const [list, key] = id(k, f, o); if (!list.has(key)) { list.add(key); heard.set(k, (heard.get(k) ?? 0) + 1); } add.call(target, k, f, o); };
  target.removeEventListener = (k, f, o) => { const [list, key] = id(k, f, o); if (list.delete(key)) heard.set(k, heard.get(k) - 1); remove.call(target, k, f, o); };
}
const world = {
  bounds: { minX: -1100, minZ: -750, maxX: 300, maxZ: 960 }, buildings: [], roads: [], pois: [], areas: [], points: [], holes: [], attribution: ['지도'], terrain: { x0: 0, z0: 0, step: 1, nx: 1, nz: 1, h: new Float32Array(1) },
  terrainHeight: () => 0, ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'asphalt', placeId: null }), surfaceParams: () => ({}),
  nearestRoad: (x, z) => ({ roadId: 'r', kind: 'secondary', name: '안암로', segment: 0, t: 0, point: { x: x + 12, y: 0, z }, tangent: { x: 0, y: 0, z: -1 }, distance: 12, width: 9, oneway: false }),
  route: (a, b) => [{ x: a.x, y: 0, z: a.z }, { x: b.x, y: 0, z: b.z }], building: () => null, buildingAt: () => null, buildingsIn: () => 0, findByName: () => [], registerFloor: () => () => {},
};
const entities = createEntityStore(), events = createEventBus((w, e) => keep(w)(e)), random = createRandom(7), environment = createEnvironment(), input = createInput(), cars = new Map();
const hud = emptyHud(); hud.money = 50000; hud.credits = 12; hud.screen = new URLSearchParams(location.search).get('screen') ?? 'playing';
const s = {
  world, entities, events, hud, input: input.port, environment: environment.port, random: (n) => random.stream(n), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.1, 5000),
  quality: createQuality('high'), save: createSave({ getItem: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, setItem() {}, removeItem: (k) => { localStorage.removeItem(k); } }), sim: {}, materials: {},
  assets: { all: () => [], has: () => false, load: async () => new ArrayBuffer(0) }, places: { all: () => [], get: () => null },
  physics: { raycast: () => null, vehicle: (id) => cars.get(id) ?? null, character: () => null, remove: (id) => { cars.delete(id); }, createVehicle: (id) => { const c = { id, teleport() {}, setInput() {} }; cars.set(id, c); return c; } },
};
entities.spawn(EntityKind.Player, { authority: 'physics', archetype: 'player', position: { x: 4, y: 0, z: 6 }, yaw: 0.5, health: 100, maxHealth: 100 });
// src/app/main.ts starts every module before ui, so phone_apps hears a key first.
const apps = phoneApps(s), page = ui(s), view = document.getElementById('view');
await apps.init(); await page.init(); const detach = input.attach(view); input.port.setContext('foot');
const loop = createLoop([environment.module, page, apps], { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError: (m, phase, e) => keep(m + '/' + phase)(e) });
let on = true, last = performance.now();
const run = (now) => { const dt = Math.max(0, (now - last) / 1000); last = now; if (on) { input.frame(); loop.advance(dt); requestAnimationFrame(run); } }; requestAnimationFrame(run);
view.focus();
const frames = (n = 3) => new Promise((done) => { const f = () => { if (n-- <= 0) done(); else requestAnimationFrame(f); }; f(); });
window.H = {
  hud, entities, settings, radioState, heard, frames, apps: window.__phoneApps, async go(screen, n = 3) { hud.screen = screen; await frames(n); }, dispose() { on = false; detach(); page.dispose(); apps.dispose(); },
  active() { const e = document.activeElement; return e.tagName.toLowerCase() + '.' + (e.getAttribute('class') ?? '') + '|' + (e.getAttribute('aria-label') ?? e.textContent).slice(0, 30); },
  /** A map of its own beside the game, whose guide can be read. */
  fakeMap() { const guide = new Guide(s), areas = Array.from({ length: 400 }, (_, i) => { const x = -1080 + (i % 20) * 70, z = -730 + Math.floor(i / 20) * 85; return { id: 'a' + i, kind: 'park', name: '공원 ' + i, ring: [[x, z], [x + 20, z], [x + 20, z + 20], [x, z + 20]] }; }), map = new MapScreen(s, new Carto({ ...world, areas }), guide, [], () => {}); map.root.classList.add('on'); map.root.style.zIndex = 50; document.querySelector('.ui').append(map.root); map.open(); map.frame(); return { map, guide, canvas: map.root.querySelector('canvas') }; },
};
document.documentElement.dataset.ready = '1';
`;

const exe = process.env.CHROMIUM || chromium.executablePath();
const missing = existsSync(exe) ? false : 'the Chromium of Playwright is not installed';
let server: ViteDevServer, browser: Browser, cache: string;
before(async () => {
  if (missing) return;
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8').replace(/<div id="start">[\s\S]*<\/body>/, '<script type="module" src="/@id/virtual:harness.js"></script></body>'); cache = mkdtempSync(join(tmpdir(), 'phone-map-'));
  server = await createServer({
    root: ROOT, configFile: false, logLevel: 'error', cacheDir: cache, publicDir: false, optimizeDeps: { noDiscovery: true, include: ['three', 'three/webgpu', 'three/tsl'] }, server: { port: 0, host: '127.0.0.1', hmr: false, watch: null },
    plugins: [{
      name: 'harness', resolveId: (id) => (id === 'virtual:harness.js' ? '\0' + id : null), load: (id) => (id === '\0virtual:harness.js' ? SCRIPT : null),
      configureServer(v) { v.middlewares.use((req, res, next) => { if (req.url?.startsWith('/harness')) { res.setHeader('content-type', 'text/html'); res.end(html); } else next(); }); },
    }],
  });
  await server.listen(); browser = await chromium.launch({ executablePath: exe });
});
after(async () => { if (missing) return; await browser?.close(); await server?.close(); rmSync(cache, { recursive: true, force: true }); });

interface Setup extends BrowserContextOptions { query?: string; init?: () => void; /** errors of the page are what the test is about */ rough?: boolean }
/** A test in a page of its own. It fails when any module threw, whatever else it looks at. */
function browse(name: string, setup: Setup, f: (p: Page) => Promise<void>): void {
  test(name, { skip: missing, timeout: 90_000 }, async () => {
    const { query = '', init, rough, ...options } = setup, context = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...options });
    try {
      const p = await context.newPage(), thrown: string[] = []; p.on('pageerror', (e) => { thrown.push(e.message); }); if (init) await p.addInitScript(init);
      await p.goto(`http://127.0.0.1:${(server.httpServer!.address() as { port: number }).port}/harness?test=1${query}`);
      await p.waitForFunction(() => document.documentElement.dataset.ready, null, { timeout: 30_000 }).catch(() => { throw new Error(`the page did not start: ${thrown.join()}`); });
      await p.evaluate(() => H.frames()); await f(p); if (!rough) assert.deepEqual([...thrown, ...await p.evaluate(() => window.errors)], []);
    } finally { await context.close(); }
  });
}
const drawer = async (p: Page, tab: 'everytime' | 'anamcar' | 'radio' | 'campus' | 'photo'): Promise<void> => { await p.evaluate(async (t) => { H.apps.view.openStandalone(t); await H.frames(16); }, tab); };
const frames = (p: Page, n = 3): Promise<void> => p.evaluate((k) => H.frames(k), n);
const press = async (p: Page, key: string): Promise<void> => { await p.keyboard.press(key); await frames(p); };
const active = (p: Page): Promise<string> => p.evaluate(() => H.active());
const box = async (p: Page, q: string): Promise<{ x: number; y: number; width: number; height: number }> => { const b = await p.locator(q).first().boundingBox(); assert.ok(b, q + ' is not on the page'); return b; };

// ---- settings
const blocked = async <T>(tag: string, storage: unknown, f: (m: typeof import('../../src/ui/settings.ts')) => T): Promise<T> => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'); Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  try { return f(await import(`../../src/ui/settings.ts?${tag}`) as typeof import('../../src/ui/settings.ts')); } finally { if (old) Object.defineProperty(globalThis, 'localStorage', old); else delete (globalThis as { localStorage?: unknown }).localStorage; }
};
const refuse = (): never => { throw new Error('denied'); };
test('settings: a store that refuses to be read or written leaves the defaults and keeps a choice for this visit', async () => {
  await blocked('refused', { getItem: refuse, setItem: refuse }, ({ settings, DEFAULTS }) => { assert.deepEqual(settings.now, DEFAULTS); settings.set('music', 0.25); assert.equal(settings.now.music, 0.25); });
});
test('settings: numbers stay in their range, and values that nobody can have meant change nothing and are not stored', async () => {
  const stored: string[] = [];
  await blocked('range', { getItem: () => null, setItem: (_: string, v: string) => { stored.push(v); } }, ({ settings, DEFAULTS }) => {
    let calls = 0; settings.on(() => { calls++; });
    settings.set('master', NaN); settings.set('subtitles', 'no' as never); settings.set('quality', 'best' as never); settings.set('shake', '1' as never); assert.deepEqual(settings.now, DEFAULTS); assert.equal(calls + stored.length, 0);
    settings.set('sensitivity', Infinity); assert.equal(settings.now.sensitivity, 3); settings.set('sensitivity', -4); assert.equal(settings.now.sensitivity, 0.2); settings.set('music', 9); assert.equal(settings.now.music, 1);
    assert.equal(calls, 3); assert.doesNotMatch(stored.join(), /"(?:master|music|effects|ambience|sensitivity|shake)":null/);
  });
});
browse('settings: the game starts while the browser refuses its storage', { init: () => { Object.defineProperty(Storage.prototype, 'getItem', { value() { throw new DOMException('denied', 'SecurityError'); } }); } }, async (p) => {
  await press(p, 'KeyM'); assert.equal(await p.locator('.mapscreen.on').count(), 1);
});
browse('settings: the form on the phone follows the volume in the radio tab beside it', {}, async (p) => {
  await press(p, 'KeyP'); await p.locator('.app[data-key=settings]').click(); await p.locator('#pa-tab-radio, .pa-tab').nth(3).click(); const slider = p.locator('.pa-slider-row input'); await slider.focus(); await press(p, 'Home');
  const field = p.locator('.phone .field', { hasText: '음악과 라디오' }); assert.deepEqual([await field.locator('input').inputValue(), await field.locator('output').textContent(), await field.locator('input').getAttribute('aria-valuetext')], ['0', '0%', '0%']);
});

// ---- sheets and focus
const SAVE = JSON.stringify({ version: 1, seed: 1, savedAt: '', clockMinutes: 600, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 1000, credits: 60, warningPoints: 0 }, missions: {}, collectibles: [], unlockedRespawns: [], progress: {} });
const withSave = async (p: Page): Promise<void> => { await p.evaluate((v) => { localStorage.setItem('anam.save.v1', v); }, SAVE); await p.reload(); await p.waitForFunction(() => document.documentElement.dataset.ready); await frames(p); };
const saved = (p: Page): Promise<boolean> => p.evaluate(() => localStorage.getItem('anam.save.v1') !== null);
browse('title: a double click on the new game keeps the save, a second press after a moment deletes it', { query: '&screen=title' }, async (p) => {
  await withSave(p); const line = p.locator('[data-page=restart]'); await line.dblclick(); await p.waitForTimeout(200); assert.equal(await saved(p), true); assert.match(await line.textContent() ?? '', /정말 처음부터 다시/);
  await p.waitForTimeout(800); await line.click(); await p.waitForFunction(() => localStorage.getItem('anam.save.v1') === null); await p.waitForFunction(() => document.documentElement.dataset.ready);
});
browse('title: Enter held down on the new game keeps the save', { query: '&screen=title' }, async (p) => {
  await withSave(p); await p.locator('[data-page=restart]').focus(); for (let i = 0; i < 24; i++) { await p.keyboard.down('Enter'); await p.waitForTimeout(40); } await p.keyboard.up('Enter'); await p.waitForTimeout(100); assert.equal(await saved(p), true);
});
browse('pause: opens on its first line, also after it was closed from the settings, and shows the whole balance on a phone', { viewport: { width: 390, height: 844 } }, async (p) => {
  await p.evaluate(() => { H.hud.money = 12_345_678; return H.go('paused'); }); await p.locator('.leave [data-page=settings]').click(); await p.evaluate(async () => { await H.go('playing'); await H.go('paused'); }); assert.match(await active(p), /계속하기/);
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('.leave dd')].filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)), []);
});
browse('focus: Shift+Tab from outside a layer begins at its end, Tab at its beginning, and both stay inside', {}, async (p) => {
  await p.evaluate(() => H.go('paused')); const lines = await p.locator('.leave .line').count();
  const at = await p.evaluate(async () => { const m = await import('/src/ui/focus.ts' as string) as typeof import('../../src/ui/focus.ts'), root = document.querySelector('.screen.on')!, all = m.focusable(root), out: number[] = []; for (const back of [true, false]) { (document.activeElement as HTMLElement).blur(); m.cycleFocus(root, back); out.push(all.indexOf(document.activeElement as HTMLElement)); } return out; }); assert.deepEqual(at, [lines - 1, 0]);
  for (let i = 0; i < lines + 3; i++) { await p.keyboard.press(i % 2 ? 'Tab' : 'Shift+Tab'); assert.equal(await p.evaluate(() => document.activeElement!.closest('.leave') !== null), true); }
});

// ---- phone
browse('phone: a speaker with a quotation mark in the name breaks nothing, and the focus stays on the thread', {}, async (p) => {
  await p.evaluate(async () => { H.hud.subtitle = { speaker: '김"교수\\', text: '과제 냈나?', untilTick: 1e9 }; await H.frames(5); }); await press(p, 'KeyP'); await p.locator('.app[data-key=messages]').click(); assert.match(await active(p), /김"교수/);
  await p.evaluate(async () => { H.hud.toasts.push({ id: 1, title: '새 활동', body: '둘', tone: 'info', untilTick: 1e9 }); await H.frames(5); }); assert.equal(await p.locator('.thread').count(), 2); assert.match(await active(p), /김"교수/);
});
browse('phone: a message that arrives between press and release does not swallow the click', {}, async (p) => {
  await p.evaluate(async () => { H.hud.subtitle = { speaker: '조교', text: '과제 냈나?', untilTick: 1e9 }; await H.frames(5); }); await press(p, 'KeyP'); await p.locator('.app[data-key=messages]').click(); const b = await box(p, '.thread');
  await p.mouse.move(b.x + 40, b.y + b.height / 2); await p.mouse.down(); await p.evaluate(async () => { H.hud.subtitle = { speaker: '조교', text: '대답하게', untilTick: 1e9 }; await H.frames(6); }); await p.mouse.up(); await frames(p); assert.equal(await p.locator('.talk').count(), 1);
});
browse('phone: the radio page follows a station that was chosen elsewhere', {}, async (p) => {
  await press(p, 'KeyP'); await p.locator('.app[data-key=radio]').click(); await p.evaluate(async () => { H.radioState.set({ station: 2, onPhone: true, song: '막차는 떠나고' }); await H.frames(); });
  assert.equal(await p.locator('.phone .station[aria-checked=true] b').textContent(), '막차 라디오'); assert.match(await p.locator('.phone .station[aria-checked=true]').textContent() ?? '', /막차는 떠나고/);
});
for (const [width, height, large] of [[961, 700, false], [1280, 720, false], [1920, 1080, false], [1920, 1080, true], [2560, 1440, true]] as const) browse(`layout: phone and drawer stand side by side at ${width}x${height}${large ? ' with large text' : ''}`, { viewport: { width, height } }, async (p) => {
  if (large) await p.evaluate(() => { H.settings.set('largeText', true); }); await press(p, 'KeyP'); await p.waitForTimeout(300); const phone = await box(p, '.phone'), apps = await box(p, '.pa-drawer'); assert.ok(apps.x + apps.width <= phone.x, JSON.stringify([apps, phone])); assert.ok(apps.x >= 0 && apps.width > 280, JSON.stringify(apps));
});
browse('layout: at 390x844 the phone can be used, and a tab opens as a sheet that goes away step by step', { viewport: { width: 390, height: 844 }, hasTouch: true }, async (p) => {
  await p.evaluate(() => H.go('phone')); await p.waitForTimeout(300);
  const covered = await p.evaluate(() => [...document.querySelectorAll('.phone button')].filter((e) => { const r = e.getBoundingClientRect(); return !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).map((e) => e.textContent)); assert.deepEqual(covered, []);
  await p.locator('.app[data-key=settings]').tap(); assert.equal(await p.locator('.phone .form').count(), 1); assert.equal(await p.locator('.pa-body').isVisible(), false);
  await p.locator('.pa-tab', { hasText: '안암카' }).tap(); await p.waitForTimeout(250); assert.equal(await p.locator('.pa-fleet-row').first().isVisible(), true); await press(p, 'Escape'); assert.equal(await p.locator('.pa-body').isVisible(), false); assert.equal(await p.evaluate(() => H.hud.screen), 'phone');
  await p.locator('.pa-tab', { hasText: '에타' }).tap(); await p.locator('.pa-drawer-head .pa-icon-close').tap(); await frames(p); assert.deepEqual([await p.locator('.pa-body').isVisible(), await p.evaluate(() => H.hud.screen)], [false, 'phone']);
});
browse('layout: a very long text without spaces stays inside every page of the apps at 390x844', { viewport: { width: 390, height: 844 } }, async (p) => {
  await drawer(p, 'everytime'); await p.evaluate(async () => { const { feed } = H.apps, post = feed.posts[0]!, long = '가나다라마바사'.repeat(30) + 'W'.repeat(160); Object.assign(post, { title: long, body: long, place: long }); feed.addUserComment(post.id, 'W'.repeat(140)); await H.frames(); });
  const wide = (): Promise<string[]> => p.evaluate(() => { const edge = document.querySelector('.pa-body')!.getBoundingClientRect(); return [...document.querySelectorAll('.pa-body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > edge.right + 0.5 || r.left < edge.left - 0.5); }).map((e) => e.className + ' ' + e.textContent!.slice(0, 20)); });
  assert.deepEqual(await wide(), []); await p.locator('.pa-post-btn').first().click(); assert.deepEqual(await wide(), []); for (const tab of ['anamcar', 'photo', 'radio', 'campus'] as const) { await drawer(p, tab); assert.deepEqual(await wide(), [], tab); }
});

// ---- the apps over the running game
browse('apps: the volume follows the mouse for the whole drag', {}, async (p) => {
  await drawer(p, 'radio'); const b = await box(p, '.pa-slider-row input'), y = b.y + b.height / 2; await p.mouse.move(b.x + b.width * 0.7, y); await p.mouse.down(); for (let i = 6; i >= 1; i--) { await p.mouse.move(b.x + b.width * i / 10, y); await frames(p, 2); } await p.mouse.up();
  const v = await p.evaluate(() => H.settings.now.music); assert.ok(v <= 0.15, String(v)); await press(p, 'ArrowRight'); await press(p, 'ArrowRight'); assert.ok(Math.abs(await p.evaluate(() => H.settings.now.music) - v - 0.1) < 1e-6); assert.match(await active(p), /라디오 볼륨/);
});
browse('apps: a half written comment, its cursor and the place in the page survive news in the feed', { viewport: { width: 1280, height: 460 } }, async (p) => {
  await drawer(p, 'everytime'); await p.locator('.pa-post-btn').first().click(); const input = p.locator('.pa-input'); await input.click(); await p.keyboard.type('hello'); await p.keyboard.press('ArrowLeft'); const top = await p.evaluate(() => document.querySelector('.pa-body')!.scrollTop); assert.ok(top > 0);
  await p.evaluate(async () => { H.apps.feed.toggleLike(H.apps.feed.posts[2]!.id); await H.frames(); }); await p.keyboard.type('X'); assert.equal(await input.inputValue(), 'hellXo'); assert.equal(await p.evaluate(() => document.querySelector('.pa-body')!.scrollTop), top);
  await p.locator('.pa-btn-sec', { hasText: '목록으로' }).click(); await p.locator('.pa-post-btn').first().click(); assert.equal(await input.inputValue(), 'hellXo');
  const before = await p.locator('.pa-comment').count(); await input.focus(); await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await frames(p); assert.equal(await p.locator('.pa-comment').count(), before + 1); assert.equal(await input.inputValue(), ''); assert.match(await active(p), /pa-input/);
});
browse('apps: news waits while a syllable is being composed', {}, async (p) => {
  await drawer(p, 'everytime'); await p.locator('.pa-post-btn').first().click(); await p.locator('.pa-input').click(); const cdp = await p.context().newCDPSession(p); await cdp.send('Input.imeSetComposition', { text: '하', selectionStart: 1, selectionEnd: 1 });
  await p.evaluate(async () => { H.apps.feed.toggleLike(H.apps.feed.posts[0]!.id); await H.frames(); }); await cdp.send('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 }); await cdp.send('Input.insertText', { text: '한' }); await frames(p);
  assert.equal(await p.locator('.pa-input').inputValue(), '한'); assert.equal(await p.locator('.pa-btn-sec[aria-pressed=true]').count(), 1, 'the like shows once the syllable is done');
});
browse('apps: a post that is pressed opens, also when the list changes before the release', {}, async (p) => {
  await drawer(p, 'everytime'); const b = await box(p, '.pa-post-btn'); await p.mouse.move(b.x + 60, b.y + 30); await p.mouse.down(); await p.evaluate(async () => { H.apps.feed.toggleLike(H.apps.feed.posts[1]!.id); await H.frames(); }); await p.mouse.up(); await frames(p); assert.equal(await p.locator('.pa-comment-form').count(), 1);
});
browse('apps: unread posts are marked in the list that is opened to read them', {}, async (p) => {
  await p.evaluate(async () => { H.apps.feed.enqueue('piano', { delayS: 0 }); await H.frames(8); }); assert.equal(await p.evaluate(() => H.apps.feed.unreadCount), 1); await drawer(p, 'everytime'); assert.equal(await p.locator('.pa-new-mark').count(), 1); assert.equal(await p.evaluate(() => H.apps.feed.unreadCount), 0);
  await p.evaluate(async () => { H.apps.view.closeDrawer(); await H.frames(); }); await drawer(p, 'everytime'); assert.equal(await p.locator('.pa-new-mark').count(), 0);
});
browse('apps: a toast goes when a map, a menu or the drawer opens, and does not come back over it', {}, async (p) => {
  const on = (): Promise<number> => p.locator('.pa-eta-toast.on').count(), post = (topic: 'piano' | 'tiger' | 'crash'): Promise<void> => p.evaluate(async (t) => { H.apps.feed.enqueue(t, { delayS: 0 }); await H.frames(8); }, topic);
  await post('piano'); assert.equal(await on(), 1); await press(p, 'KeyM'); assert.equal(await on(), 0); await p.evaluate(() => H.go('playing')); await post('tiger'); assert.equal(await on(), 1); await drawer(p, 'anamcar'); assert.equal(await on(), 0);
});
browse('apps: an empty board says where the other posts are', {}, async (p) => {
  await drawer(p, 'everytime'); const chips = p.locator('.pa-chip'); let empty = 0;
  for (let i = 1; i < await chips.count(); i++) { await chips.nth(i).click(); if (await p.locator('.pa-post-btn').count()) continue; empty++; assert.match(await p.locator('.pa-empty').textContent() ?? '', new RegExp(`^'${await chips.nth(i).textContent()}'.*전체`)); } assert.ok(empty > 0);
});
browse('apps: the keyboard goes round inside the drawer, presses its buttons and never reaches the game', {}, async (p) => {
  await drawer(p, 'everytime'); assert.match(await active(p), /pa-tab\|에타/); let round = 0; do { await press(p, 'Tab'); assert.equal(await p.evaluate(() => document.activeElement!.closest('.pa-drawer') !== null), true); } while (!/pa-tab\|에타/.test(await active(p)) && ++round < 40); assert.ok(round > 5 && round < 40); assert.equal(await p.evaluate(() => H.hud.screen), 'playing');
  const chip = p.locator('.pa-chip').nth(1); for (const key of ['Space', 'Enter']) { await p.locator('.pa-chip').first().click(); await chip.focus(); await press(p, key); assert.equal(await chip.getAttribute('aria-pressed'), 'true', key); assert.match(await active(p), /pa-chip\|실시간 제보/); }
  await p.locator('.pa-tab').first().focus(); await press(p, 'ArrowRight'); assert.match(await active(p), /안암카/); assert.equal(await p.locator('.pa-fleet-row').count(), 4); await press(p, 'End'); assert.match(await active(p), /캠퍼스/); await press(p, 'ArrowRight'); assert.match(await active(p), /에타/);
  const broken = await p.evaluate(() => [...document.querySelectorAll('.pa-tab')].filter((e) => document.getElementById(e.getAttribute('aria-controls') ?? '')?.getAttribute('role') !== 'tabpanel' || (e.getAttribute('aria-selected') === 'true') !== ((e as HTMLElement).tabIndex === 0)).length); assert.equal(broken, 0);
});
browse('apps: Escape leaves the text field, then the post, then the drawer, and the game has the focus again', {}, async (p) => {
  await drawer(p, 'everytime'); await p.locator('.pa-post-btn').first().click(); await p.locator('.pa-input').click(); await press(p, 'Escape'); assert.match(await active(p), /목록으로/); await press(p, 'Escape'); assert.match(await active(p), /pa-post-btn/);
  await p.locator('.pa-post-btn').first().click(); for (let i = 0; i < 5; i++) await p.keyboard.down('Escape'); await p.keyboard.up('Escape'); await frames(p); assert.match(await active(p), /pa-post-btn/, 'held down');
  await press(p, 'Escape'); assert.equal(await p.evaluate(() => H.apps.view.drawerOpen), false); assert.equal(await p.evaluate(() => document.activeElement!.id), 'view'); assert.equal(await p.evaluate(() => H.hud.screen), 'playing');
});
browse('apps: beside the phone Tab reaches both, and arrow keys move the cursor in a comment', {}, async (p) => {
  await press(p, 'KeyP'); const seen = new Set<string>(); for (let i = 0; i < 40; i++) { await p.keyboard.press('Tab'); seen.add(await p.evaluate(() => (document.activeElement!.closest('.pa-drawer') ? 'drawer' : document.activeElement!.closest('.phone') ? 'phone' : 'lost'))); } assert.deepEqual([...seen].sort(), ['drawer', 'phone']);
  await p.locator('.pa-post-btn').first().click(); await p.locator('.pa-input').click(); await p.keyboard.type('ab'); await press(p, 'ArrowLeft'); await p.keyboard.type('X'); assert.equal(await p.locator('.pa-input').inputValue(), 'aXb'); assert.match(await active(p), /pa-input/);
});
browse('apps: closing the phone closes the drawer that was open before it, and its X gives the mouse back to the game', {}, async (p) => {
  await drawer(p, 'everytime'); await press(p, 'KeyP'); await p.evaluate(() => H.go('playing', 5)); assert.equal(await p.evaluate(() => H.apps.view.drawerOpen), false);
  await p.locator('#view').click({ position: { x: 300, y: 300 } }); await p.waitForFunction(() => document.pointerLockElement !== null); await press(p, 'KeyP'); await p.waitForFunction(() => document.pointerLockElement === null); await p.locator('.pa-drawer-head .pa-icon-close').click(); await p.waitForFunction(() => document.pointerLockElement !== null, null, { timeout: 3000 }); assert.equal(await p.evaluate(() => H.hud.screen), 'playing');
});
browse('안암카: two quick presses pay once, the countdown runs, the focus stays and a refusal says why', {}, async (p) => {
  await drawer(p, 'anamcar'); const call = p.locator('.pa-fleet-row button').first(), money = (): Promise<number> => p.evaluate(() => H.hud.money), before = await money(); await call.dblclick(); await frames(p); assert.equal(await money(), before - 500); assert.match(await p.locator('.pa-status-msg').textContent() ?? '', /초 뒤에 다시/);
  assert.match(await active(p), /전동 킥보드/); const first = await call.textContent(); await p.waitForFunction((t) => document.querySelector('.pa-fleet-row button')!.textContent !== t, first, { timeout: 2500 }); assert.match(await call.textContent() ?? '', /^[1-4]초 대기$/); assert.match(await active(p), /전동 킥보드/);
  await p.evaluate(async () => { H.hud.money = 100; await H.frames(20); }); assert.match(await p.locator('.pa-summary-strip').textContent() ?? '', /100원/);
});
browse('안암카: called cars never pile up, and money that the game puts back is not charged twice', {}, async (p) => {
  const out = await p.evaluate(async () => {
    const { anamcar } = H.apps, me = H.entities.playerId; H.hud.money = 50_000;
    const a = anamcar.callVehicle('kickboard'); H.hud.money = 50_000; anamcar.tick(6); const once = anamcar.balance(); H.entities.mutate(me, 'physics', (e) => { e.vehicle = a.vehicleId; });
    const b = anamcar.callVehicle('scooter'), twice = anamcar.balance(); anamcar.tick(6); H.entities.mutate(me, 'physics', (e) => { e.vehicle = null; }); anamcar.callVehicle('taxi'); return { once, twice, old: [a, b].map((r) => H.entities.get(r.vehicleId!) !== null) };
  }); assert.deepEqual([out.once, out.twice, out.old], [49_500, 48_500, [false, false]]);
});

// ---- map
const center = async (p: Page): Promise<[number, number]> => { const b = await box(p, '.mapscreen.on .sheet canvas'); return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]; };
const target = (p: Page): Promise<string> => p.locator('.mapscreen.on p.target').first().innerText();
const picture = (p: Page): Promise<string> => p.locator('.mapscreen.on .sheet canvas').first().evaluate((c) => (c as HTMLCanvasElement).toDataURL());
browse('map: a drag ends with the map, with a cancelled pointer and with the release, never later', {}, async (p) => {
  await press(p, 'KeyM'); const [x, y] = await center(p), still = async (what: string): Promise<void> => { await frames(p); const one = await picture(p); await p.mouse.move(x - 120, y - 80, { steps: 4 }); await frames(p); assert.equal(await picture(p) === one, true, what); };
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 30, y, { steps: 3 }); await press(p, 'KeyM'); await p.mouse.up(); await press(p, 'KeyM'); await still('closed during a drag');
  await p.mouse.move(x, y); await p.mouse.down(); await press(p, 'KeyM'); await press(p, 'KeyM'); await still('opened again with the button still down'); await p.mouse.up();
  await p.mouse.move(x, y); await p.mouse.down(); await p.locator('.mapscreen canvas').first().evaluate((c) => { c.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })); }); await still('cancelled'); await p.mouse.up(); assert.match(await target(p), /지도를 눌러/);
});
browse('map: only the first button marks, and Enter held down marks once', {}, async (p) => {
  await press(p, 'KeyM'); const [x, y] = await center(p); for (const button of ['right', 'middle'] as const) { await p.mouse.click(x + 90, y + 60, { button }); assert.match(await target(p), /지도를 눌러/, button); }
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); for (let i = 0; i < 6; i++) await p.keyboard.down('Enter'); await p.keyboard.up('Enter'); assert.match(await target(p), /^목적지/);
});
browse('map: two fingers scale what lies between them and mark nothing', { hasTouch: true, viewport: { width: 390, height: 844 } }, async (p) => {
  await p.evaluate(() => H.go('map')); const [x, y] = await center(p), cdp = await p.context().newCDPSession(p), touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', d: number): Promise<unknown> => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }] });
  const scale = p.locator('.titleblock span').nth(1), before = await scale.textContent(); await touch('touchStart', 30); for (const d of [45, 60, 80, 100, 120]) { await touch('touchMove', d); await frames(p, 2); } await touch('touchEnd', 0); await frames(p); const m = (t: string | null): number => Number(/\d+/.exec(t ?? '')![0]);
  assert.ok(m(await scale.textContent()) < m(before), `${before} -> ${await scale.textContent()}`); assert.match(await target(p), /지도를 눌러/); await p.touchscreen.tap(x + 60, y + 40); assert.match(await target(p), /^목적지/);
});
browse('map: numbers that are none, and extreme ones, never lose the place', {}, async (p) => {
  const out = await p.evaluate(() => {
    const { map, guide } = H.fakeMap(), at = (): boolean => { guide.set(null); map.confirm(); const t = guide.target; return t !== null && Number.isFinite(t.x) && Number.isFinite(t.z) && t.x >= -1100 && t.x <= 300 && t.z >= -750 && t.z <= 960; }, bad: string[] = [];
    for (const f of [NaN, Infinity, 0, -1, 1e300, 1e-300]) { map.zoom(f); map.frame(); if (!at()) bad.push('zoom ' + f); map.open(); map.frame(); } for (const v of [NaN, Infinity, -Infinity, 1e300]) { map.pan(v, v); map.frame(); if (!at()) bad.push('pan ' + v); map.open(); map.frame(); } map.zoom(2, NaN, 5); if (!at()) bad.push('zoom at NaN');
    const me = H.entities.get(H.entities.playerId)!, x = me.position.x; (me.position as { x: number }).x = NaN; map.open(); map.frame(); if (!at()) bad.push('player'); (me.position as { x: number }).x = x; map.open();
    H.hud.markers = [{ id: 'lost', kind: 'shop', label: '없는 가게', position: { x: NaN, y: 0, z: 0 } }, { id: 'far', kind: 'shop', label: '먼 가게', position: { x: 9e5, y: 0, z: 0 } }]; map.frame(); const rows = [...map.root.querySelectorAll<HTMLElement>('.place')]; if (rows.some((e) => /없는 가게|NaN/.test(e.textContent!))) bad.push('marker'); rows.find((e) => e.textContent!.includes('먼 가게'))!.click(); if (guide.target?.x !== 300) bad.push('outside ' + guide.target?.x);
    map.root.remove(); return bad;
  }); assert.deepEqual(out, []);
});
browse('map: survives a sheet without height, a new pixel ratio and a canvas without a context', {}, async (p) => {
  const out = await p.evaluate(() => {
    const { map, canvas } = H.fakeMap(), size = (): number[] => [canvas.width, canvas.height], sheet = canvas.parentElement!, first = size(); sheet.style.cssText = 'height:0'; map.frame(); const none = size(); sheet.style.cssText = ''; Object.defineProperty(window, 'devicePixelRatio', { value: 3, configurable: true }); map.frame(); const sharp = size();
    canvas.getContext = () => null; map.pan(1, 0); map.frame(); map.root.remove(); return { first, none, sharp, css: [canvas.width / 2] };
  }); assert.deepEqual(out.none, out.first); assert.deepEqual(out.sharp, out.first.map((v) => v * 2));
});
browse('map: a destination that is reached goes from the open map, and markers that move are drawn anew', {}, async (p) => {
  await press(p, 'KeyM'); for (let i = 0; i < 6; i++) await p.locator('.zoom').first().click(); await p.locator('.zoom.here').click(); await p.locator('.mapscreen canvas').first().focus(); await p.keyboard.press('Enter'); assert.match(await target(p), /^목적지/); await p.waitForFunction(() => document.querySelector('.mapscreen p.target')!.textContent!.startsWith('지도를 눌러'), null, { timeout: 3000 }); assert.equal(await p.locator('.mapscreen .plain').first().isDisabled(), true);
  const put = (x: number): Promise<void> => p.evaluate(async (v) => { H.hud.markers = [{ id: 'm', kind: 'objective', label: '할 일', position: { x: v, y: 0, z: 40 } }]; await H.frames(); }, x); await put(60); const one = await picture(p); await put(-60); assert.equal(await picture(p) === one, false);
});
browse('map: clearing the destination and new entries in the list never drop the focus', {}, async (p) => {
  await press(p, 'KeyM'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('Enter'); await p.locator('.mapscreen .plain').first().focus(); await press(p, 'Enter'); await p.waitForTimeout(100); assert.match(await active(p), /^canvas/);
  await p.locator('.place').nth(2).focus(); const row = await active(p); await p.evaluate(async () => { H.hud.markers = [{ id: 'm', kind: 'objective', label: '할 일', position: { x: 5, y: 0, z: 7 } }]; await H.frames(); }); assert.equal(await active(p), row);
});
browse('map: every kind in the legend can be read', {}, async (p) => {
  for (const [width, height] of [[1280, 720], [1920, 1080], [390, 844]] as const) { await p.setViewportSize({ width, height }); await p.evaluate(() => H.go('map')); assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('.mapscreen.on .mx-show .tick>span')].filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)), [], String(width)); }
});

browse('map: no name lies under the buttons, the scale or the source', {}, async (p) => {
  const out = await p.evaluate(() => {
    const { map, canvas } = H.fakeMap(), g = canvas.getContext('2d')!, fill = g.fillText.bind(g), names: [string, number, number, number][] = []; g.fillText = (t: string, x: number, y: number) => { if (t.length > 1) names.push([t, x, y, g.measureText(t).width / 2]); fill(t, x, y); };
    const boxes = [...map.root.querySelectorAll<HTMLElement>('.zooms,.titleblock')].map((e) => [e.offsetLeft, e.offsetTop, e.offsetLeft + e.offsetWidth, e.offsetTop + e.offsetHeight]), H1 = canvas.clientHeight; boxes.push([24, H1 - 38, 60, H1 - 22]); const bad = new Set<string>(); let seen = 0;
    for (let x = 0; x < 40; x++) { names.length = 0; map.pan(x % 2 ? 1.7 : -3.1, x % 8 < 4 ? 1.3 : -1.6); map.frame(); seen += names.length; for (const [t, cx, cy, w] of names) for (const b of boxes) if (cx + w > b[0]! && cx - w < b[2]! && cy + 7 > b[1]! && cy - 7 < b[3]!) bad.add(t); } map.root.remove(); return { bad: [...bad], seen };
  }); assert.deepEqual(out.bad, []); assert.ok(out.seen > 40, String(out.seen));
});

// ---- leaks
browse('leaks: fifty rounds through phone, apps, map and menus leave no listener and no element behind', {}, async (p) => {
  const cdp = await p.context().newCDPSession(p); await cdp.send('Performance.enable'); await cdp.send('HeapProfiler.enable');
  const rounds = (n: number): Promise<void> => p.evaluate(async (k) => {
    for (let i = 0; i < k; i++) {
      await H.go('phone', 1); for (const key of ['messages', 'settings', 'radio', 'jobs', 'photos']) { document.querySelector<HTMLElement>(`.app[data-key=${key}]`)!.click(); document.querySelector<HTMLElement>('.phone [data-key=back]')!.click(); } for (const t of document.querySelectorAll<HTMLElement>('.pa-tab')) t.click(); document.querySelector<HTMLElement>('.pa-body button')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); window.dispatchEvent(new PointerEvent('pointerup'));
      await H.go('map', 1); document.querySelector<HTMLElement>('.place')!.click(); await H.go('paused', 1); document.querySelector<HTMLElement>('.leave [data-page=settings]')!.click(); await H.go('playing', 1); H.apps.view.openStandalone('radio'); await H.frames(1); H.apps.view.closeDrawer(); await H.go('playing', 1);
    }
  }, n);
  const count = async (): Promise<{ window: string; elements: number; nodes: number; listeners: number }> => { for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage'); const { metrics } = await cdp.send('Performance.getMetrics'), of = (k: string): number => metrics.find((m) => m.name === k)!.value; return { ...await p.evaluate(() => ({ window: JSON.stringify([...H.heard]), elements: document.querySelectorAll('*').length })), nodes: of('Nodes'), listeners: of('JSEventListeners') }; };
  await rounds(5); const before = await count(); await rounds(50); const now = await count(); assert.equal(now.window, before.window); assert.ok(now.elements - before.elements < 30 && now.nodes - before.nodes < 100 && now.listeners - before.listeners < 20, JSON.stringify([before, now]));
});
browse('leaks: after dispose nothing of the page and no listener is left', {}, async (p) => {
  await drawer(p, 'radio'); await p.evaluate(() => { H.dispose(); }); await p.keyboard.press('KeyA');
  assert.deepEqual(await p.evaluate(() => [[...H.heard].filter(([, n]) => n > 0), document.getElementById('ui')!.children.length, [...document.head.querySelectorAll('style')].filter((e) => /\.pa-root/.test(e.textContent!)).length]), [[], 0, 0]);
});
