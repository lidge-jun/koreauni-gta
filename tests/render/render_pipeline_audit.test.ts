/**
 * Production audit of the picture: windows without a size, tabs that come back, a graphics driver that never answers, something that goes wrong in the
 * middle of a frame, and what is left on the graphics card afterwards. The pipeline tests run the real renderer of three.js on a graphics card made of
 * paper, which keeps a list of every texture that is made and given back.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, BufferGeometry, Color, DirectionalLight, Group, HalfFloatType, Mesh, MeshStandardNodeMaterial, NodeMaterial, PerspectiveCamera, RenderTarget, Scene, SpriteNodeMaterial, Vector2, WebGPURenderer } from 'three/webgpu';
import type { Material, Node, Object3D } from 'three/webgpu';
import { normalView } from 'three/tsl';
import { QUALITY } from '../../src/app/quality.ts';
import { Shaders, startUp } from '../../src/render/compile.ts';
import type { Drawn, Inside } from '../../src/render/compile.ts';
import { AROUND, Curtain, LONGEST, REHEARSAL } from '../../src/render/curtain.ts';
import type { Stage } from '../../src/render/curtain.ts';
import { buildPipeline } from '../../src/render/pipeline.ts';
import type { Pipeline } from '../../src/render/pipeline.ts';
import { effectsOf, resolutionOf } from '../../src/render/quality.ts';
import type { Effects } from '../../src/render/quality.ts';
import { sized } from '../../src/render/scale.ts';
import { glassMirror, trackCamera } from '../../src/render/screen.ts';
import { Arrival, Sending } from '../../src/render/send.ts';
import type { Buffers, Piece } from '../../src/render/send.ts';
import { Swaps } from '../../src/render/swap.ts';

// ---- a graphics driver that answers when it is told to

interface Driver extends Inside { asked: { o: Drawn; answer(): void }[]; onTheSpot: number }
const driver = (): Driver => {
  const data = new Map<object, { pipeline?: unknown; error?: boolean }>();
  const f: Driver = {
    asked: [], onTheSpot: 0,
    backend: {
      get(o) { let d = data.get(o); if (!d) data.set(o, d = {}); return d; },
      createRenderPipeline(o, promises) {
        const d = f.backend.get(o.pipeline);
        if (!promises) { f.onTheSpot++; d.pipeline = {}; return; }
        promises.push(new Promise((go) => { f.asked.push({ o, answer() { d.pipeline = {}; go(); } }); }));
      },
    },
    _pipelines: { isReady: (o) => f.backend.get(o.pipeline).pipeline !== undefined },
  };
  return f;
};
const thing = (object: Object3D, pipeline: object = {}): Drawn => ({ object, geometry: new BufferGeometry(), pipeline });
const flush = async (): Promise<void> => { for (let i = 0; i < 20; i++) await null; };

test('a driver that never answers does not hold the start of the game for ever', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = driver(), shaders = new Shaders(f, () => false); let started = false;
  void startUp(shaders, () => { f.backend.createRenderPipeline(thing(new Mesh()), null); shaders.drawn(); }, async () => {}).then(() => { started = true; });
  await flush(); assert.equal(started, false); assert.ok(shaders.pending > 0);
  for (let s = 0; s < 5; s++) { t.mock.timers.tick(1000); await flush(); } assert.equal(started, false, 'five seconds are not unusual for a first start');
  for (let s = 0; s < 60; s++) { t.mock.timers.tick(1000); await flush(); } assert.ok(started, 'more than a minute of silence');
  assert.equal(shaders.pending, 0, 'nothing else waits for them again');
});

test('a slow driver is waited for as long as it goes on answering', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = driver(), shaders = new Shaders(f, () => false); for (let i = 0; i < 12; i++) f.backend.createRenderPipeline(thing(new Mesh()), null);
  let settled = false; void shaders.settled().then(() => { settled = true; });
  // Two minutes in all, one answer every ten seconds.
  for (const a of f.asked) { assert.equal(settled, false); for (let s = 0; s < 10; s++) { t.mock.timers.tick(1000); await flush(); } a.answer(); await flush(); }
  assert.ok(settled); assert.equal(shaders.pending, 0);
});

test('a street whose shader is never answered for is let go in the end and compiled on the spot', async () => {
  const f = driver(), shaders = new Shaders(f, (_o, _g, waited) => waited > 1200), wall = new Mesh(), o = thing(wall), play = shaders.rehearse([wall], true);
  f.backend.createRenderPipeline(o, null); const frame = (): void => { f._pipelines.isReady(o); shaders.drawn(); };
  for (let i = 0; i < 1200; i++) frame(); assert.equal(play.ready(), false, 'twenty seconds: the driver may still be at it');
  for (let i = 0; i < 6000; i++) frame(); assert.ok(play.ready(), 'two minutes'); play.end();
  assert.equal(f._pipelines.isReady(o), true); assert.equal(f.onTheSpot, 1);
});

test('a mesh whose next material is never answered for keeps the old one, and its stand-in goes', async () => {
  const f = driver(), shaders = new Shaders(f, () => false), wall = new Mesh(), street = new Group(); street.add(wall);
  let result: boolean | null = null; void shaders.warm(wall, wall.material as Material).then((v) => { result = v; }); const o = thing(street.children[1]!); f.backend.createRenderPipeline(o, null);
  for (let i = 0; i < 1200; i++) { f._pipelines.isReady(o); shaders.drawn(); } await flush(); assert.equal(result, null);
  for (let i = 0; i < 6000; i++) { f._pipelines.isReady(o); shaders.drawn(); } await flush(); assert.equal(result, false); assert.deepEqual(street.children, [wall]);
});

test('the end of one rehearsal does not let go of what another one still holds back', () => {
  const f = driver(), shaders = new Shaders(f, () => false), mesh = new Mesh(), o = thing(mesh); f.backend.get(o.pipeline).pipeline = {};
  const first = shaders.rehearse([mesh]), second = shaders.rehearse([mesh]); first.end(); first.end();
  assert.equal(f._pipelines.isReady(o), false, 'the second one is not over'); assert.equal(second.ready(), false); second.end(); assert.equal(f._pipelines.isReady(o), true);
});

// ---- the curtain

const stage = (more: Partial<Stage> = {}): { c: Curtain; log: string[]; frames(n: number, now: number, step?: number): number } => {
  const log: string[] = [], c = new Curtain({ pending: () => 0, settled: () => Promise.resolve(), restart: () => { log.push('restart'); }, show: (v) => { log.push(v ? 'show' : 'hide'); }, ...more });
  return { c, log, frames(n, now, step = 16) { for (let i = 0; i < n; i++) c.drawn(now += step); return now; } };
};

test('the picture comes back also when waiting for the shaders ends in an error', async () => {
  const { c, frames } = stage({ settled: () => Promise.reject(new Error('device lost')) }); c.close(); const now = frames(3, 0); await flush(); frames(REHEARSAL, now); assert.ok(c.open);
});

test('time in which the page was hidden does not count as waiting for the streets', async () => {
  let near = false; const { c, frames } = stage({ around: () => near }); c.close(); let now = frames(2, 0); await flush(); now = frames(REHEARSAL + 30, now); assert.equal(c.open, false);
  // No frame is drawn in a hidden tab, so no street has come any closer either.
  now += 60_000; now = frames(5, now); assert.equal(c.open, false, 'a town with holes'); now = frames(60, now); assert.equal(c.open, false);
  near = true; now = frames(1, now); assert.ok(c.open);
  near = false; c.cover(); now = frames(REHEARSAL + 1, now); now += 60_000; now = frames(1, now); assert.equal(c.open, false); frames(Math.ceil(AROUND / 16), now); assert.ok(c.open, 'but never for good');
});

test('a look at another tab for five seconds is not a wait of five seconds', async () => {
  const page = new EventTarget(), was = Object.getOwnPropertyDescriptor(globalThis, 'document'); Object.defineProperty(globalThis, 'document', { value: page, configurable: true });
  try {
    let near = false; const { c, frames } = stage({ around: () => near }); c.close(); let now = frames(2, 0); await flush(); now = frames(REHEARSAL + 5, now); page.dispatchEvent(new Event('visibilitychange')); now += AROUND; now = frames(20, now); assert.equal(c.open, false, 'a town with holes'); near = true; frames(1, now); assert.ok(c.open);
  } finally { if (was) Object.defineProperty(globalThis, 'document', was); else delete (globalThis as { document?: unknown }).document; }
});

test('a shader that is being compiled gets its time also when the page was hidden meanwhile', async () => {
  let answer = (): void => {}; const { c, log, frames } = stage({ settled: () => new Promise((go) => { answer = go; }) }); c.close(); let now = frames(10, 0);
  now = frames(5, now + 60_000); assert.deepEqual(log, ['hide'], 'still waiting'); answer(); await flush(); frames(REHEARSAL, now); assert.ok(c.open);
});

test('frames that take very long do not keep the picture hidden for ever', async () => {
  const a = stage({ around: () => false }); a.c.close(); let now = a.frames(2, 0); await flush(); now = a.frames(REHEARSAL, now); a.frames(12, now, AROUND + 1000); assert.ok(a.c.open);
  const b = stage({ settled: () => new Promise(() => {}) }); b.c.close(); b.frames(24, 0, LONGEST + 1000); assert.ok(b.c.open);
});

test('a second jump behind the curtain gets the full time for its own streets', async () => {
  let near = true; const { c, log, frames } = stage({ around: () => near }); c.close(); let now = frames(2, 0); await flush(); now = frames(REHEARSAL, now); assert.ok(c.open);
  near = false; c.cover(); now = frames(250, now); assert.equal(c.open, false); c.cover(); now = frames(100, now); assert.equal(c.open, false, '5.6 s after the first jump, 1.6 s after the second');
  frames(250, now); assert.ok(c.open); assert.deepEqual(log, ['hide', 'restart', 'show', 'hide', 'restart', 'show']);
});

// ---- sizes

test('every window and every display gives a size that can be drawn', () => {
  for (const q of Object.values(QUALITY)) for (const w of [0, 1, 37, 1920, 7680, NaN]) for (const h of [0, 1, 22, 1080, 4320, NaN]) for (const d of [0, 0.25, 1, 1.25, 3, NaN, Infinity, -1, undefined as unknown as number]) {
    const { ratio, scale } = resolutionOf(q, w, h, d), at = [q.tier, w, h, d].join(' '); assert.ok(Number.isFinite(ratio) && ratio > 0, at + ' ratio ' + ratio); assert.ok(scale > 0 && scale <= 1, at + ' scale ' + scale);
  }
});

test('the share that is drawn follows the window without jumps, so it cannot swing between two sizes', () => {
  for (const q of Object.values(QUALITY)) for (const d of [1, 1.5, 2]) { let last = resolutionOf(q, 640, 360, d); for (let w = 641; w < 4000; w++) { const r = resolutionOf(q, w, Math.round(w * 9 / 16), d); assert.ok(Math.abs(r.ratio * r.scale - last.ratio * last.scale) < 0.01, q.tier + ' ' + w); assert.ok(r.scale <= last.scale + 0.01); last = r; } }
});

test('an effect asks for its share of the canvas, at least one pixel, and leaves the renderer as it is', () => {
  const real = new (class { getDrawingBufferSize(to: Vector2): Vector2 { return to.set(3, 2); } })(), got: string[] = [], ask = (r: typeof real): string => { const v = r.getDrawingBufferSize(new Vector2()); return v.x + 'x' + v.y; };
  const inner = sized({ updateBefore({ renderer }: { renderer: typeof real }) { got.push('inner ' + ask(renderer)); } }, () => 0.7);
  const outer = sized({ updateBefore(f: { renderer: typeof real }) { inner.updateBefore(f); got.push('outer ' + ask(f.renderer), 'again ' + ask(f.renderer)); } }, () => 0.25), broken = sized({ updateBefore() { throw new Error('lost'); } }, () => 0.5) as unknown as { updateBefore(f: object): void };
  outer.updateBefore({ renderer: real }); assert.deepEqual(got, ['inner 2x1', 'outer 1x1', 'again 3x2']);
  const known = real.getDrawingBufferSize; for (let i = 0; i < 5; i++) outer.updateBefore({ renderer: real }); assert.equal(real.getDrawingBufferSize, known, 'nothing new is made for a frame');
  assert.throws(() => { broken.updateBefore({ renderer: real }); }, /lost/); assert.equal(ask(real), '3x2');
});

// ---- the whole pipeline of three.js on a graphics card made of paper

interface Sheet { label: string; width: number; height: number }
interface Card { live: Set<Sheet>; made: number; /** numbers that no shader can work with, among those handed over */ broken: number; /** the same for what is no number at all */ none: number }
const stubs = globalThis as unknown as Record<string, unknown>;
stubs.self ??= globalThis; stubs.GPUTextureUsage ??= { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };
stubs.GPUBufferUsage ??= { MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128, INDIRECT: 256, QUERY_RESOLVE: 512 };
stubs.GPUMapMode ??= { READ: 1, WRITE: 2 }; stubs.GPURenderBundleEncoder ??= class {}; stubs.requestAnimationFrame ??= () => 0; stubs.cancelAnimationFrame ??= () => {};
Object.defineProperty(globalThis, 'navigator', { value: { gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' } }, configurable: true });

const paper = (card: Card): GPUDevice => {
  const encoder = (): object => new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : () => undefined) }), nothing = (): object => ({ getCompilationInfo: async () => ({ messages: [] }) }), compiled = (): object => ({ getBindGroupLayout: () => ({}) });
  const d: Record<string, unknown> = {
    features: new Set(['core-features-and-limits', 'rg11b10ufloat-renderable']), limits: { maxSampledTexturesPerShaderStage: 48, maxUniformBufferBindingSize: 65536, minUniformBufferOffsetAlignment: 256 }, lost: new Promise(() => {}),
    addEventListener() {}, pushErrorScope() {}, popErrorScope: async () => null,
    queue: { submit() {}, writeTexture() {}, copyExternalImageToTexture() {}, onSubmittedWorkDone: async () => {}, writeBuffer(_b: object, _at: number, data: ArrayBufferView | ArrayBuffer) { if (data instanceof Float32Array) for (const v of data) if (Number.isNaN(v)) card.none++; else if (v === Infinity || v === -Infinity) card.broken++; } },
    createTexture(q: { label: string; size: { width: number; height: number } }) { const s = { label: q.label, width: q.size.width, height: q.size.height, createView: () => ({}), destroy() { card.live.delete(s); } }; card.made++; card.live.add(s); return s; },
    createBuffer: (q: { size: number }) => ({ size: q.size, getMappedRange: () => new ArrayBuffer(q.size), unmap() {}, destroy() {} }),
    createCommandEncoder: () => ({ beginRenderPass: encoder, beginComputePass: encoder, finish: () => ({}), copyTextureToTexture() {}, copyBufferToBuffer() {}, copyBufferToTexture() {}, resolveQuerySet() {} }),
    createRenderBundleEncoder: encoder, createRenderPipeline: compiled, createRenderPipelineAsync: async () => compiled(),
  };
  for (const name of ['createShaderModule', 'createBindGroupLayout', 'createPipelineLayout', 'createBindGroup', 'createSampler', 'createQuerySet']) d[name] = nothing; return d as unknown as GPUDevice;
};
interface Set_ { card: Card; renderer: WebGPURenderer; scene: Scene; camera: PerspectiveCamera; box: Mesh; pipeline: Pipeline; scale: number; draw(n?: number): void; window(w: number, h: number): void }
const WIDTH = 192, HEIGHT = 128;
const TIERS = [['low', 1], ['medium', 0.77], ['high', 1], ['high', 0.6]] as const;
const setUp = async (tier: 'low' | 'medium' | 'high' | 'ultra', scale: number, over: Partial<Effects> = {}): Promise<Set_> => {
  const card: Card = { live: new Set(), made: 0, broken: 0, none: 0 }, canvas = { width: WIDTH, height: HEIGHT, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, getContext: () => ({ configure() {}, unconfigure() {}, getCurrentTexture: () => ({ createView: () => ({}) }) }) };
  const renderer = new WebGPURenderer({ canvas: canvas as unknown as HTMLCanvasElement, antialias: false, device: paper(card) }); await renderer.init(); assert.ok((renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend);
  renderer.shadowMap.enabled = true; renderer.setPixelRatio(1); renderer.setSize(WIDTH, HEIGHT, false);
  const scene = new Scene(), camera = new PerspectiveCamera(60, WIDTH / HEIGHT, 0.1, 100), sun = new DirectionalLight(0xffffff, 3), box = new Mesh(new BoxGeometry(), new MeshStandardNodeMaterial());
  scene.name = 'town'; scene.background = new Color(0x88aaff); camera.position.z = 5; sun.position.set(2, 5, 3); sun.castShadow = true; sun.shadow.mapSize.set(64, 64); box.castShadow = box.receiveShadow = true; scene.add(sun, sun.target, box);
  // The shafts need a cascade that has been drawn before, see module.ts.
  const rain = { scene: new Scene(), material: new SpriteNodeMaterial() }, pipeline = buildPipeline({ renderer, scene, camera, rain, halo: { build() {} }, sun, effects: { ...effectsOf(QUALITY[tier], scale), shafts: false, ...over }, shaftLight: null } as unknown as Parameters<typeof buildPipeline>[0]);
  const s: Set_ = {
    card, renderer, scene, camera, box, pipeline, scale,
    draw(n = 1) { for (let i = 0; i < n; i++) { (renderer as unknown as { _nodes: { nodeFrame: { update(): void } } })._nodes.nodeFrame.update(); pipeline.render(); } },
    window(w, h) { renderer.setSize(w, h, false); if (h > 0) { camera.aspect = w / h; camera.updateProjectionMatrix(); } const px = renderer.getDrawingBufferSize(new Vector2()); pipeline.resize(px.x, px.y, scale); },
  };
  s.window(WIDTH, HEIGHT); return s;
};

for (const [tier, scale] of TIERS) {
  const name = tier + ' at ' + scale;
  test('the pipeline gives back every texture, also when it is drawn once more after its end: ' + name, async () => {
    const s = await setUp(tier, scale); s.draw(3); const first = s.card.live.size; assert.ok(first > 10); for (const [w, h] of [[300, 90], [64, 200], [WIDTH, HEIGHT]] as const) { s.window(w, h); s.draw(2); s.pipeline.restart(); s.draw(2); assert.equal(s.card.live.size, first, 'as many as before for ' + w + 'x' + h); }
    s.pipeline.dispose(); const left = s.card.live.size; assert.ok(left <= 4, [...s.card.live].map((t) => t.label + ' ' + t.width).join()); s.pipeline.dispose(); s.pipeline.restart(); assert.equal(s.card.live.size, left);
    // A change of quality that fails half-way leaves the old pipeline in use.
    s.draw(2); s.pipeline.dispose(); assert.equal(s.card.live.size, left);
  });

  test('a window without a size costs nothing and changes nothing: ' + name, async () => {
    const s = await setUp(tier, scale); s.draw(4); const made = s.card.made, matrix = s.camera.projectionMatrix.toArray();
    for (const [w, h] of [[0, 0], [WIDTH, 0], [0, HEIGHT]] as const) { s.window(w, h); s.draw(3); } s.window(WIDTH, HEIGHT); s.draw(3);
    assert.equal(s.card.made - made, 0, 'textures made anew'); assert.deepEqual(s.camera.projectionMatrix.toArray(), matrix);
  });

  test('a window of a few pixels gives the effects numbers they can work with: ' + name, async () => {
    const s = await setUp(tier, scale); for (const [w, h] of [[1, 1], [3, 2], [40, 9], [500, 1]] as const) { s.window(w, h); s.draw(2); assert.equal(s.card.broken, 0, w + 'x' + h); }
  });

  test('something that goes wrong in the middle of a picture is over with the next one: ' + name, async () => {
    const s = await setUp(tier, scale), { renderer, scene, camera, box } = s; s.draw(4);
    const state = (): object => ({ tone: renderer.toneMapping, colours: renderer.outputColorSpace, target: renderer.getRenderTarget(), mrt: renderer.getMRT(), context: (renderer as unknown as { contextNode: unknown }).contextNode === context, transparent: renderer.transparent, xr: renderer.xr.enabled, name: scene.name, over: scene.overrideMaterial, sky: scene.background, matrix: camera.projectionMatrix.toArray(), inverse: camera.projectionMatrixInverse.toArray(), mask: camera.layers.mask });
    const context = (renderer as unknown as { contextNode: unknown }).contextNode, before = state(); let shadow = false; const failed: boolean[] = [];
    box.onBeforeRender = () => { if ((renderer.getRenderTarget()?.depthTexture?.name ?? '').includes('Shadow') === shadow) throw new Error('boom'); };
    for (shadow of [false, true]) { assert.throws(() => { s.draw(); }, /boom/); failed.push(shadow); assert.deepEqual(state(), before, shadow ? 'in the shadow map' : 'in the picture'); }
    box.onBeforeRender = () => {}; s.draw(3); assert.deepEqual(failed, [false, true]); assert.deepEqual(state(), before);
  });
}

test('glass lets go of the pictures of a pipeline that is gone', async () => {
  const s = await setUp('high', 1, { glass: true }), pane = new NodeMaterial(); pane.fragmentNode = glassMirror(normalView as unknown as Node<'vec3'>) as never; s.draw(3); s.pipeline.dispose();
  const alone = new Scene(), target = new RenderTarget(8, 8, { type: HalfFloatType }); alone.add(new Mesh(new BoxGeometry(), pane)); s.renderer.setRenderTarget(target); s.renderer.render(alone, s.camera); s.renderer.setRenderTarget(null);
  assert.deepEqual(/* that of the canvas stays */ [...s.card.live].filter((t) => t.width === WIDTH && t.label !== 'Depth').map((t) => t.label), []);
});

test('the view of the frame before stays a view while the window has no size', async () => {
  const s = await setUp('low', 1), pane = new NodeMaterial(), alone = new Scene(), target = new RenderTarget(8, 8, { type: HalfFloatType }); pane.fragmentNode = glassMirror(normalView as unknown as Node<'vec3'>) as never; alone.add(new Mesh(new BoxGeometry(), pane)); s.camera.updateMatrixWorld();
  const look = (aspect: number): void => { s.camera.aspect = aspect; s.camera.updateProjectionMatrix(); trackCamera(s.camera); }, draw = (): number => { const was = s.card.none + s.card.broken; s.draw(); s.renderer.setRenderTarget(target); s.renderer.render(alone, s.camera); s.renderer.setRenderTarget(null); return s.card.none + s.card.broken - was; };
  look(1.5); look(1.5); assert.equal(draw(), 0); for (const aspect of [NaN, Infinity, 0]) { look(aspect); look(1.5); assert.equal(draw(), 0, 'after ' + aspect); }
});

test('an error does not make three.js write and compile everything anew', async () => {
  const s = await setUp('medium', 0.77); let compiled = 0; const b = s.renderer.backend as unknown as { createRenderPipeline(...a: unknown[]): void }, own = b.createRenderPipeline.bind(b); s.draw(6); b.createRenderPipeline = (...a) => { compiled++; own(...a); };
  for (let i = 0; i < 5; i++) { s.box.onBeforeRender = () => { throw new Error('boom'); }; assert.throws(() => { s.draw(); }, /boom/); s.box.onBeforeRender = () => {}; s.draw(2); } const r = s.renderer as unknown as { _callDepth: number; lighting: { _cache: unknown[] } }; assert.deepEqual([compiled, r._callDepth, r.lighting._cache.length], [0, -1, 0]);
});

// ---- work of every frame

test('the list of what may be seen of a street is made once for each step', () => {
  const piece = (): Piece => ({ warm() {}, ready() {} }), core = [piece(), piece()], fine = [piece()]; let all = false; const buffers = { _attributes: {}, _geometries: {} } as unknown as Buffers;
  const a = new Arrival<Piece>({ core, fine, corners: new Sending([]), sheet: { done: true, step() {} }, work: [] }, (pieces) => ({ ready: () => pieces === core || all, end() {} }));
  assert.deepEqual(a.shown, []); assert.equal(a.shown, a.shown); a.step(buffers); for (let i = 0; i < 1000 && a.state === 'rehearsing'; i++) a.look(); assert.equal(a.state, 'walls'); assert.deepEqual(a.shown, core); assert.equal(a.shown, a.shown);
  all = true; assert.ok(a.look()); assert.deepEqual(a.shown, [...core, ...fine]); assert.equal(a.shown, a.shown);
});

test('buildings that stand still cost no text in every frame, and one that moves is noticed at once', () => {
  const scene = new Scene(), models = Array.from({ length: 6 }, (_, i) => { const g = new Group(); g.position.set(10 + (i >> 1), 0, 5); g.add(new Mesh()); scene.add(g); return g; }), swaps = new Swaps(() => ({ ready: () => true, end() {} }));
  const frame = (): void => { swaps.before(scene, true); swaps.after(); }; for (let i = 0; i < 4; i++) frame();
  const join = Array.prototype.join; let calls = 0; Array.prototype.join = function (this: unknown[], by?: string) { calls++; return join.call(this, by); }; try { for (let i = 0; i < 10; i++) frame(); } finally { Array.prototype.join = join; } assert.equal(calls, 0);
  const played: unknown[] = [], keen = new Swaps((m) => { played.push(m); return { ready: () => false, end: () => { played.push('end'); } }; }); keen.before(scene, true); keen.after(); const late = new Group(); late.position.copy(models[0]!.position); late.add(new Mesh()); scene.add(late);
  keen.before(scene, true); keen.after(); assert.equal(played.length, 1); assert.equal(keen.busy, 1); late.quaternion.set(0, 1, 0, 0); keen.before(scene, true); keen.after(); assert.deepEqual(played.slice(1), ['end']); assert.equal(keen.busy, 0);
});
