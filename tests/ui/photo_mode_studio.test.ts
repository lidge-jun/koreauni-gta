/**
 * Photo mode studio (K): grid, postcard frame, crimson preset, number keys, '안암 12경' aim badge, and clean-up.
 * The page is a small stand-in for the DOM. The frame loop, photo_challenge, and phone_apps are the real ones.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createLoop } from '../../src/app/loop.ts';
import type { Loop } from '../../src/app/loop.ts';
import { createRandom } from '../../src/app/random.ts';
import { onCue } from '../../src/audio/cues.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { InputContext } from '../../src/contracts/input.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { PHOTO_LANDMARK_REWARD, createPhotoChallenge, landmarkById, photoChallengeOf } from '../../src/gameplay/photo_challenge/index.ts';
import type { PhotoCaptureResult } from '../../src/gameplay/photo_challenge/index.ts';
import { FILTER_PRESETS, PhotoModeController, createModule } from '../../src/ui/phone_apps/index.ts';
import type { CapturedPhoto } from '../../src/ui/phone_apps/index.ts';
import { PHONE_APPS_CSS } from '../../src/ui/phone_apps/styles.ts';

type Fn = (...args: unknown[]) => void;

class Classes {
  readonly #node: El;
  constructor(node: El) { this.#node = node; }
  get #all(): string[] { return this.#node.className.split(' ').filter(Boolean); }
  contains(n: string): boolean { return this.#all.includes(n); }
  add(...n: string[]): void { this.#node.className = [...new Set([...this.#all, ...n])].join(' '); }
  remove(...n: string[]): void { this.#node.className = this.#all.filter((c) => !n.includes(c)).join(' '); }
  toggle(n: string, on = !this.contains(n)): boolean { if (on) this.add(n); else this.remove(n); return on; }
}

class El {
  readonly tagName: string;
  className = '';
  readonly classList = new Classes(this);
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = { filter: '' };
  textContent = '';
  hidden = false;
  type = '';
  value = '';
  href = '';
  download = '';
  offsetWidth = 0;
  parentNode: El | null = null;
  children: El[] = [];
  readonly attrs = new Map<string, string>();
  readonly listeners = new Map<string, Set<Fn>>();
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  append(...nodes: El[]): void { for (const n of nodes) { n.parentNode = this; this.children.push(n); } }
  replaceChildren(...nodes: El[]): void { this.children = []; this.append(...nodes); }
  remove(): void {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }
  addEventListener(t: string, f: Fn): void { this.listeners.set(t, (this.listeners.get(t) ?? new Set()).add(f)); }
  removeEventListener(t: string, f: Fn): void { this.listeners.get(t)?.delete(f); }
  fire(t: string): void { for (const f of this.listeners.get(t) ?? []) f({}); }
  click(): void { if (this.tagName === 'A') page.downloads.push(this.download); this.fire('click'); }
  /** Every element below this one, in document order. */
  all(): El[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  /** Enough for a chain of class names. */
  querySelector(q: string): El | null {
    const want = q.split('.').filter(Boolean);
    return this.all().find((e) => want.every((c) => e.classList.contains(c))) ?? null;
  }
}

interface Draw { op: string; args: unknown[]; fill: unknown; stroke: unknown; filter: string }
interface Print { draws: Draw[]; stops: string[]; mime: string; quality: number | undefined; finish: () => void }

/** A canvas that writes down what was drawn on it. */
class Sheet extends El {
  width = 0;
  height = 0;
  readonly draws: Draw[] = [];
  readonly stops: string[] = [];
  getContext(): unknown {
    const ctx: Record<string, unknown> = { fillStyle: '', strokeStyle: '', filter: 'none' };
    for (const op of ['drawImage', 'fillRect', 'strokeRect', 'fillText', 'strokeText']) {
      ctx[op] = (...args: unknown[]) => { this.draws.push({ op, args, fill: ctx.fillStyle, stroke: ctx.strokeStyle, filter: String(ctx.filter) }); };
    }
    ctx.createRadialGradient = () => ({ addColorStop: (_at: number, color: string) => { this.stops.push(color); } });
    return ctx;
  }
  toBlob(done: (b: Blob | null) => void, mime: string, quality?: number): void {
    const finish = (): void => { done(new Blob(['x'], { type: mime })); };
    page.prints.push({ draws: this.draws, stops: this.stops, mime, quality, finish });
    if (!page.holdEncoding) finish();
  }
}

const g = globalThis as unknown as Record<string, unknown>;
const real = { window: g.window, document: g.document, location: g.location, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
const page = {
  ui: new El('div'), view: new Sheet('canvas'), head: new El('head'), win: new Map<string, Set<Fn>>(),
  prints: [] as Print[], downloads: [] as string[], urls: new Set<string>(), holdEncoding: false,
};

beforeEach(() => {
  page.ui = new El('div'); page.view = new Sheet('canvas'); page.view.width = 1920; page.view.height = 1080;
  page.head = new El('head'); page.win = new Map(); page.prints = []; page.downloads = []; page.urls = new Set(); page.holdEncoding = false;
  g.window = {
    addEventListener: (t: string, f: Fn) => { page.win.set(t, (page.win.get(t) ?? new Set()).add(f)); },
    removeEventListener: (t: string, f: Fn) => { page.win.get(t)?.delete(f); },
    dispatchEvent: () => true,
  };
  g.document = {
    head: page.head, body: new El('body'), pointerLockElement: null,
    getElementById: (id: string) => (id === 'ui' ? page.ui : id === 'view' ? page.view : null),
    createElement: (t: string) => (t === 'canvas' ? new Sheet(t) : new El(t)),
    createElementNS: (_: string, t: string) => new El(t),
  };
  g.location = { search: '?test=1' };
  let n = 0;
  URL.createObjectURL = () => { const u = `blob:${++n}`; page.urls.add(u); return u; };
  URL.revokeObjectURL = (u: string) => { page.urls.delete(u); };
});

afterEach(() => {
  for (const k of ['window', 'document', 'location'] as const) { if (real[k] === undefined) delete g[k]; else g[k] = real[k]; }
  URL.createObjectURL = real.create; URL.revokeObjectURL = real.revoke;
});

function services(): Services {
  const hud = emptyHud(); hud.screen = 'playing'; hud.money = 5000;
  const entities = createEntityStore();
  let context: InputContext = 'foot';
  let saved: SaveV1 | null = null;
  const s = {
    entities, hud,
    events: createEventBus((where, e) => { throw new Error(where, { cause: e }); }),
    camera: new PerspectiveCamera(60, 16 / 9, 0.1, 1000),
    scene: new Scene(),
    environment: createEnvironment().port,
    random: createRandom(7).stream,
    save: {
      read: () => (saved ? { status: 'ok', save: structuredClone(saved) } : { status: 'empty' }),
      write: (v: SaveV1) => { saved = structuredClone(v); },
      clear: () => { saved = null; },
    },
    input: { get context() { return context; }, setContext(c: InputContext) { context = c; }, value: () => 0, pressed: () => false, released: () => false },
    world: {
      terrainHeight: () => 0,
      ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'asphalt', placeId: null }),
      nearestRoad: () => ({ name: '안암로' }),
      buildingAt: () => null,
    },
    places: { all: () => [], get: () => null },
    physics: { vehicle: () => null, character: () => null },
  } as unknown as Services;
  entities.spawn(EntityKind.Player, { authority: 'physics', position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100 });
  s.camera.position.set(0, 3, 6);
  s.environment.setClock(14 * 60 + 20);
  return s;
}

interface Studio {
  s: Services; photo: PhotoModeController; loop: Loop; mod: GameModule; challenge: GameModule | null;
  key: (code: string, extra?: object) => boolean;
  /** One animation frame: ticks first, then the frame phases, then whatever waits for the end of the task. */
  frame: () => Promise<void>;
  one: (cls: string) => El;
  button: (label: string) => El;
  aim: (id: string) => void;
}

async function studio(withChallenge = true): Promise<Studio> {
  const s = services();
  const challenge = withChallenge ? createPhotoChallenge(s) : null;
  const mod = createModule(s);
  const modules = challenge ? [challenge, mod] : [mod];
  for (const m of modules) await m.init?.();
  const loop = createLoop(modules, { beforeTick() {}, afterTick() {}, onError: (m, phase, e) => { throw new Error(`${m} ${phase}`, { cause: e }); } });
  const { photo } = (g.window as { __phoneApps: { photo: PhotoModeController } }).__phoneApps;
  const root = page.ui.querySelector('.pa-root')!;
  return {
    s, photo, loop, mod, challenge,
    key(code, extra = {}) {
      let handled = false;
      const e = { code, target: null, repeat: false, preventDefault() { handled = true; }, stopImmediatePropagation() {}, ...extra };
      for (const f of [...(page.win.get('keydown') ?? [])]) f(e);
      return handled;
    },
    // A browser empties the microtask queue after every key or click listener, so that happens before the next frame.
    async frame() { await Promise.resolve(); loop.advance(0.05); await new Promise((r) => { setImmediate(r); }); },
    one: (cls) => { const e = root.querySelector(cls); assert.ok(e, `${cls} is missing`); return e; },
    button: (label) => { const e = root.all().find((b) => b.tagName === 'BUTTON' && b.children.some((c) => c.textContent === label)); assert.ok(e, `button ${label} is missing`); return e; },
    aim(id) {
      const { at, yOffset } = landmarkById(id)!;
      Object.assign(photo.target, { x: at[0], y: yOffset, z: at[1] });
      photo.yaw = 0; photo.pitch = 0.05; photo.radius = 22; photo.applyCamera();
    },
  };
}

async function shoot(t: Studio): Promise<Print> {
  const before = page.prints.length;
  t.key('Space');
  await t.frame();
  assert.equal(page.prints.length, before + 1, 'one picture per press');
  return page.prints.at(-1)!;
}
const texts = (p: Print): string[] => p.draws.filter((d) => d.op === 'fillText').map((d) => String(d.args[0]));

// ---- Grid

test('grid: off by default, toggles only while photo mode is active', () => {
  const photo = new PhotoModeController(services(), null);
  assert.equal(photo.gridEnabled, false);
  photo.toggleGrid();
  assert.equal(photo.gridEnabled, false);
  photo.enter();
  photo.toggleGrid();
  assert.equal(photo.gridEnabled, true);
  photo.toggleGrid();
  assert.equal(photo.gridEnabled, false);
  photo.dispose();
});

test('grid: G and the button both switch the overlay and the pressed state', async () => {
  const t = await studio(); t.key('KeyK');
  assert.equal(t.one('.pa-pm-grid').classList.contains('on'), false);
  assert.equal(t.key('KeyG'), true);
  assert.equal(t.one('.pa-pm-grid').classList.contains('on'), true);
  assert.equal(t.button('그리드').getAttribute('aria-pressed'), 'true');
  t.button('그리드').click();
  assert.equal(t.photo.gridEnabled, false);
  assert.equal(t.one('.pa-pm-grid').classList.contains('on'), false);
  t.mod.dispose?.(); t.challenge?.dispose?.();
});

test('grid: stays usable while the controls are hidden with H', async () => {
  const t = await studio(); t.key('KeyK'); t.key('KeyH');
  assert.equal(t.photo.uiHidden, true);
  t.key('KeyG');
  assert.equal(t.one('.pa-pm-grid').classList.contains('on'), true);
  assert.doesNotMatch(PHONE_APPS_CSS, /ui-hidden \.pa-pm-(grid|postcard)/);
  assert.match(PHONE_APPS_CSS, /ui-hidden \.pa-photo-bar/);
  t.mod.dispose?.(); t.challenge?.dispose?.();
});

test('grid: is never drawn into the saved picture', async () => {
  const t = await studio(false); t.key('KeyK');
  const plain = await shoot(t);
  t.key('KeyG');
  const withGrid = await shoot(t);
  assert.deepEqual(withGrid.draws, plain.draws);
  t.mod.dispose?.();
});

// ---- Postcard frame

test('postcard: off by default, toggles only while photo mode is active', () => {
  const photo = new PhotoModeController(services(), null);
  assert.equal(photo.postcardEnabled, false);
  photo.togglePostcard();
  assert.equal(photo.postcardEnabled, false);
  photo.enter();
  photo.togglePostcard();
  assert.equal(photo.postcardEnabled, true);
  photo.dispose();
});

test('postcard: F and the button show the frame with credit, place, and in-game time', async () => {
  const t = await studio(); t.key('KeyK'); t.key('KeyF');
  assert.equal(t.one('.pa-pm-postcard').classList.contains('on'), true);
  assert.equal(t.one('.pa-photo-hud').classList.contains('postcard'), true);
  assert.equal(t.one('.pa-pm-credit').textContent, 'KOREA UNIV. · ANAM');
  assert.equal(t.one('.pa-pm-place').textContent, '안암로 · 14:20');
  t.photo.setTimePreset('night');
  assert.equal(t.one('.pa-pm-place').textContent, '안암로 · 21:30');
  t.button('엽서').click();
  assert.equal(t.photo.postcardEnabled, false);
  assert.equal(t.one('.pa-pm-postcard').classList.contains('on'), false);
  t.mod.dispose?.(); t.challenge?.dispose?.();
});

test('postcard: the saved JPEG contains the ivory mat, the 1px crimson line, and both captions', async () => {
  const t = await studio(false); t.key('KeyK'); t.key('KeyF');
  const p = await shoot(t);
  assert.equal(p.mime, 'image/jpeg');
  assert.equal(p.quality, 1, 'lower qualities halve the colour resolution and spoil the 1px line');
  assert.match(page.downloads[0]!, /^anam-postcard-1420-01\.jpg$/);
  assert.deepEqual(p.draws[0]!.args.slice(1), [0, 0, 1920, 1080], 'the picture is drawn before the mat');

  const mat = p.draws.filter((d) => d.op === 'fillRect' && d.fill === '#f6f1e7').map((d) => d.args as number[]);
  assert.deepEqual(mat, [[0, 0, 1920, 43], [0, 972, 1920, 108], [0, 43, 43, 929], [1877, 43, 43, 929]]);
  const line = p.draws.filter((d) => d.op === 'strokeRect');
  assert.equal(line.length, 1);
  assert.equal(line[0]!.stroke, '#8b0029');
  const [x, y, width, height] = line[0]!.args as [number, number, number, number];
  assert.ok(x > 0 && x < 43 && x + width > 1877 && x + width < 1920, 'the line lies on the mat, left and right');
  assert.ok(y > 0 && y < 43 && y + height > 972 && y + height < 1080, 'the line lies on the mat, top and bottom');
  assert.deepEqual(texts(p), ['KOREA UNIV. · ANAM', '안암로 · 14:20']);
  assert.equal(t.photo.photos[0]!.postcard, true);
  t.mod.dispose?.();
});

test('postcard: off saves the full frame as PNG without any mat', async () => {
  const t = await studio(false); t.key('KeyK');
  const p = await shoot(t);
  assert.equal(p.mime, 'image/png');
  assert.match(page.downloads[0]!, /^anam-photo-1420-01\.png$/);
  assert.deepEqual(p.draws[0]!.args.slice(1), [0, 0, 1920, 1080]);
  assert.equal(p.draws.some((d) => d.op === 'strokeRect' || d.fill === '#f6f1e7'), false);
  assert.deepEqual(texts(p), ['안암 · 안암로 14:20']);
  t.mod.dispose?.();
});

// ---- Presets and number keys

test('presets: the four old ones are unchanged and crimson comes fifth', () => {
  assert.deepEqual(FILTER_PRESETS.map((p) => p.id), ['none', 'film', 'cinema', 'mono', 'crimson']);
  assert.deepEqual(FILTER_PRESETS.slice(0, 4).map((p) => p.vignette), [0, 0.28, 0.18, 0.22]);
  assert.equal(FILTER_PRESETS[1]!.cssFilter, 'contrast(1.08) saturate(0.86) sepia(0.18) brightness(0.98)');
  assert.equal(FILTER_PRESETS[4]!.label, '크림슨 엽서');
});

test('crimson: preview and saved picture use the same filter and the same corner colours', async () => {
  const t = await studio(false); t.key('KeyK'); t.key('Digit5');
  const crimson = FILTER_PRESETS[4]!;
  assert.equal(page.view.style.filter, crimson.cssFilter);
  const p = await shoot(t);
  assert.equal(p.draws[0]!.filter, crimson.cssFilter);
  assert.deepEqual(p.stops, ['rgba(139,0,41,0.04)', 'rgba(88,0,26,0.26)']);
  for (const color of p.stops) assert.ok(t.one('.pa-pm-tone').style.background!.includes(color));
  t.key('Digit1');
  assert.equal(t.one('.pa-pm-tone').style.background, '');
  t.mod.dispose?.();
});

test('film keeps its neutral vignette in the saved picture', async () => {
  const t = await studio(false); t.key('KeyK'); t.key('Digit2');
  assert.deepEqual((await shoot(t)).stops, ['rgba(0,0,0,0)', 'rgba(10,12,15,0.28)']);
  t.mod.dispose?.();
});

test('number keys 1 to 5 pick the presets in order, on the main row and the numpad', async () => {
  const t = await studio(); t.key('KeyK');
  for (const row of ['Digit', 'Numpad']) {
    for (const [i, preset] of FILTER_PRESETS.entries()) {
      assert.equal(t.key(`${row}${i + 1}`), true);
      assert.equal(t.photo.filterPreset, preset.id);
      assert.equal(t.button(preset.label).getAttribute('aria-pressed'), 'true');
    }
  }
  assert.equal(t.key('Digit6'), false);
  assert.equal(t.photo.filterPreset, 'crimson');
  t.mod.dispose?.(); t.challenge?.dispose?.();
});

test('G, F, and numbers do nothing outside photo mode, in text fields, on key repeat, and with Ctrl', async () => {
  const t = await studio();
  const unchanged = (): void => { assert.deepEqual([t.photo.gridEnabled, t.photo.postcardEnabled, t.photo.filterPreset], [false, false, 'none']); };
  for (const code of ['KeyG', 'KeyF', 'Digit3']) assert.equal(t.key(code), false, 'left for the game');
  t.key('KeyK');
  for (const code of ['KeyG', 'KeyF', 'Digit3']) {
    t.key(code, { target: { tagName: 'INPUT', type: 'text' } }); unchanged();
    t.key(code, { target: { tagName: 'TEXTAREA' } }); unchanged();
    t.key(code, { repeat: true }); unchanged();
    assert.equal(t.key(code, { ctrlKey: true }), false, 'left for the browser'); unchanged();
  }
  t.mod.dispose?.(); t.challenge?.dispose?.();
});

test('zoom slider: survives its own input event, and shortcuts work while it has the focus', async () => {
  const t = await studio(); t.key('KeyK');
  const slider = t.one('.pa-slider');
  slider.value = '40'; slider.fire('input');
  assert.equal(t.photo.fov, 40);
  assert.equal(t.one('.pa-slider'), slider, 'a replaced slider would end the drag');
  t.key('KeyG', { target: slider });
  assert.equal(t.photo.gridEnabled, true);
  t.mod.dispose?.(); t.challenge?.dispose?.();
});

// ---- 안암 12경

test('aim badge: names a landmark without a stamp in crimson', async () => {
  const t = await studio(); t.key('KeyK'); t.aim('main_hall'); await t.frame(); await t.frame(); await t.frame();
  const badge = t.one('.pa-pm-aim');
  assert.equal(badge.textContent, '안암 12경 조준 · 본관 석조 파사드');
  assert.deepEqual([badge.classList.contains('on'), badge.classList.contains('done')], [true, false]);
  assert.match(PHONE_APPS_CSS, /\.pa-pm-aim \{[^}]*background: #8b0029/);
  t.mod.dispose?.(); t.challenge?.dispose?.();
});

test('aim badge: changes to the recorded state after the picture and in later sessions', async () => {
  const t = await studio(); t.key('KeyK'); t.aim('main_hall');
  await shoot(t); await t.frame(); await t.frame();
  const badge = t.one('.pa-pm-aim');
  assert.equal(badge.textContent, '✓ 안암 12경 · 본관 석조 파사드');
  assert.equal(badge.classList.contains('done'), true);
  assert.match(PHONE_APPS_CSS, /\.pa-pm-aim\.done \{[^}]*background: #f6f1e7;[^}]*color: #1a1715/);
  t.key('Escape'); t.key('KeyK'); t.aim('main_hall'); await t.frame(); await t.frame(); await t.frame();
  assert.equal(badge.classList.contains('done'), true);
  t.mod.dispose?.(); t.challenge?.dispose?.();
});

test('aim badge: hidden when nothing is framed, after exit, and without photo_challenge', async () => {
  const t = await studio(); t.key('KeyK'); t.aim('main_hall'); await t.frame(); await t.frame(); await t.frame();
  const badge = t.one('.pa-pm-aim');
  assert.equal(badge.classList.contains('on'), true);
  t.photo.yaw = Math.PI; Object.assign(t.photo.target, { x: 5000, z: 5000 }); await t.frame(); await t.frame(); await t.frame();
  assert.equal(badge.classList.contains('on'), false);
  t.aim('main_hall'); await t.frame(); await t.frame(); await t.frame();
  t.key('Escape');
  assert.equal(badge.classList.contains('on'), false);
  t.mod.dispose?.(); t.challenge?.dispose?.();

  const alone = await studio(false); alone.key('KeyK'); alone.aim('main_hall'); await alone.frame(); await alone.frame();
  assert.equal(alone.one('.pa-pm-aim').classList.contains('on'), false);
  alone.mod.dispose?.();
});

test('capture: one press in the real frame loop records one stamp and pays once', async () => {
  const t = await studio(); t.key('KeyK'); t.aim('main_hall'); await t.frame();
  const results: PhotoCaptureResult[] = [];
  let shutters = 0;
  const off = onCue((c) => { if (c === 'shutter') shutters++; });
  photoChallengeOf(t.s)!.onStamp((r) => { results.push(r); });
  const money = t.s.hud.money;
  await shoot(t); await t.frame(); await t.frame();
  assert.deepEqual(results.map((r) => [r.source, r.firstTime, r.landmark?.id]), [['photo_mode', true, 'main_hall']]);
  assert.equal(shutters, 1);
  assert.equal(t.s.hud.money, money + PHOTO_LANDMARK_REWARD);
  off(); t.mod.dispose?.(); t.challenge?.dispose?.();
});

test('capture: a second press before the frame is drawn is refused', async () => {
  const t = await studio(); t.key('KeyK'); t.aim('main_hall');
  const results: PhotoCaptureResult[] = [];
  photoChallengeOf(t.s)!.onStamp((r) => { results.push(r); });
  assert.equal(t.photo.requestCapture(), true);
  assert.equal(t.photo.requestCapture(), false);
  await t.frame();
  assert.equal(results.length, 1);
  assert.equal(page.prints.length, 1);
  assert.equal(t.photo.requestCapture(), true, 'free again after the picture');
  t.mod.dispose?.(); t.challenge?.dispose?.();
});

test('capture: keeps the settings of the shutter moment when photo mode closes during encoding', async () => {
  const t = await studio(false); t.key('KeyK'); t.key('Digit5'); t.key('KeyF');
  page.holdEncoding = true;
  const p = await shoot(t);
  t.key('Escape'); t.key('KeyK');
  p.finish();
  const shot: CapturedPhoto = t.photo.photos[0]!;
  assert.deepEqual([shot.filterPreset, shot.postcard], ['crimson', true]);
  t.mod.dispose?.();
});

// ---- Phone camera

test('phone camera: hides drawer and dock, and keeps the dock and toast positions', () => {
  assert.match(PHONE_APPS_CSS, /#ui:has\(\.ui\.shooting\) \.pa-drawer,\s*#ui:has\(\.ui\.shooting\) \.pa-dock \{\s*display: none;/);
  assert.match(PHONE_APPS_CSS, /\n\.pa-dock \{[^}]*right: 1\.4em;\s*top: 28%;/);
  assert.match(PHONE_APPS_CSS, /\n\.pa-eta-toast \{[^}]*top: 5\.4em;/);
});

test('phone camera: K does not open photo mode on top of it', async () => {
  const t = await studio();
  const ui = new El('div'); ui.className = 'ui shooting'; page.ui.append(ui);
  t.key('KeyK');
  assert.equal(t.photo.active, false);
  ui.className = 'ui';
  t.key('KeyK');
  assert.equal(t.photo.active, true);
  t.mod.dispose?.(); t.challenge?.dispose?.();
});

// ---- Clean-up

test('exit: restores canvas filter, grid, postcard, clock, and page classes, and the next session starts clean', async () => {
  const t = await studio();
  page.view.style.filter = 'blur(1px)';
  t.key('KeyK'); t.key('KeyG'); t.key('KeyF'); t.key('Digit5'); t.photo.setTimePreset('night');
  t.key('Escape');
  assert.deepEqual([t.photo.active, t.photo.gridEnabled, t.photo.postcardEnabled], [false, false, false]);
  assert.equal(page.view.style.filter, 'blur(1px)');
  assert.equal(t.s.environment.clockMinutes, 14 * 60 + 20);
  assert.equal(t.s.hud.screen, 'playing');
  assert.equal(page.ui.classList.contains('pa-photo-active'), false);
  for (const c of ['.pa-pm-grid', '.pa-pm-postcard', '.pa-photo-hud']) assert.equal(t.one(c).classList.contains('on'), false, c);
  t.key('KeyK');
  assert.deepEqual([t.photo.gridEnabled, t.photo.postcardEnabled, t.photo.filterPreset], [false, false, 'none']);
  t.mod.dispose?.(); t.challenge?.dispose?.();
});

test('exit: drops a picture that was requested but not drawn yet', async () => {
  const t = await studio(false); t.key('KeyK'); t.photo.requestCapture(); t.key('Escape');
  await t.frame();
  assert.equal(page.prints.length, 0);
  t.mod.dispose?.();
});

test('enter: keeps its signature and result, so a wrapper on the prototype sees every session', async () => {
  const base = PhotoModeController.prototype.enter;
  const seen: boolean[] = [];
  PhotoModeController.prototype.enter = function (this: PhotoModeController): boolean { const ok = base.call(this); seen.push(ok); return ok; };
  try {
    const t = await studio(); t.key('KeyK');
    assert.equal(t.photo.enter(), false, 'already active');
    assert.deepEqual(seen, [true, false]);
    assert.equal(base.length, 0);
    t.mod.dispose?.(); t.challenge?.dispose?.();
  } finally {
    PhotoModeController.prototype.enter = base;
  }
});

test('dispose: while active restores everything, removes every node and listener, and can run twice', async () => {
  const t = await studio(false); t.key('KeyK'); t.key('KeyG'); t.key('KeyF'); t.key('Digit5'); await shoot(t);
  assert.equal(page.urls.size, 1);
  t.photo.dispose(); t.photo.dispose(); t.mod.dispose?.(); t.mod.dispose?.();
  assert.deepEqual([t.photo.active, t.photo.gridEnabled, t.photo.postcardEnabled, t.photo.photos.length], [false, false, false, 0]);
  assert.equal(page.view.style.filter, '');
  assert.equal(page.ui.children.length, 0);
  assert.equal(page.head.children.length, 0);
  for (const [name, set] of page.win) assert.equal(set.size, 0, `${name} listener is left`);
  assert.equal(page.urls.size, 0, 'object URLs are released');
});

test('dispose: a picture that is still being encoded is not saved afterwards', async () => {
  const t = await studio(false); t.key('KeyK');
  page.holdEncoding = true;
  const p = await shoot(t);
  t.mod.dispose?.();
  p.finish();
  assert.deepEqual([page.downloads.length, page.urls.size, t.photo.photos.length], [0, 0, 0]);
});
