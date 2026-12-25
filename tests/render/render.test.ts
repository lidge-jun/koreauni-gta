import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardNodeMaterial, NodeBuilder, PointLight, Scene, Texture } from 'three/webgpu';
import type { Material, Node, Object3D, PassNode } from 'three/webgpu';
import { texture, uv } from 'three/tsl';
import { MATERIAL_NAMES } from '../../src/contracts/materials.ts';
import { QUALITY } from '../../src/app/quality.ts';
import { sky } from '../../src/render/bake/openness.ts';
import type { Field } from '../../src/render/bake/openness.ts';
import type { AssetPort } from '../../src/contracts/assets.ts';
import type { MaterialPort } from '../../src/contracts/materials.ts';
import { createAnamMaterials } from '../../src/places/anam_interiors/materials.ts';
import { createHanaSciMaterials } from '../../src/places/hana_sci/materials.ts';
import { Ahead, TOGETHER } from '../../src/render/ahead.ts';
import { layout, reach, signature } from '../../src/render/baked.ts';
import { HURRIED_AT_ONCE, NEW_AT_ONCE, queue, Shaders, WARM_FRAMES, write } from '../../src/render/compile.ts';
import type { Drawn, Inside } from '../../src/render/compile.ts';
import { resting } from '../../src/render/finish.ts';
import { freesNormals, picturesOf } from '../../src/render/freed.ts';
import { Curtain, LONGEST, PATIENCE, REHEARSAL } from '../../src/render/curtain.ts';
import { rank } from '../../src/render/lamps.ts';
import type { LampRecord } from '../../src/render/lamps.ts';
import { due, lost, SPREAD } from '../../src/render/materials/still.ts';
import { tileNoise } from '../../src/render/noise.ts';
import { effectsOf, resolutionOf } from '../../src/render/quality.ts';
import { visiting, VISITS } from '../../src/render/scale.ts';
import { Signs } from '../../src/render/signs.ts';
import { setWeights, skyState } from '../../src/render/sky.ts';
import { renewSending, SEND_BYTES, Sending } from '../../src/render/send.ts';
import type { Buffers } from '../../src/render/send.ts';
import { LONGEST_REHEARSAL, Swaps } from '../../src/render/swap.ts';
import { FACADES, LAYER, LAYER_COUNT, LOOK, SURFACES } from '../../src/render/materials/surfaces.ts';

const flat = (n = 200, top = 0): Field => ({ nx: n, nz: n, step: 2, x0: -n, z0: -n, top: new Float32Array(n * n).fill(top) });
test('every material name has a look, and every surface points at a stored scan', () => {
  for (const n of MATERIAL_NAMES) assert.ok(LOOK[n], n); for (const [n, s] of Object.entries(SURFACES)) assert.ok(s.layer >= 0 && s.layer < LAYER_COUNT && s.size > 0.2 && s.size < 5, n);
  assert.equal(new Set(Object.values(LAYER)).size, LAYER_COUNT); for (const f of Object.values(FACADES)) assert.ok(f.surface in SURFACES && f.width < f.pitch);
});
test('open ground sees the whole sky and a street sees a slot of it', () => {
  const open = sky(flat(), 0, 0.4, 0); assert.ok(Math.abs(open[0] - 0.5) < 0.01 && Math.abs(open[2] - 0.75) < 0.01 && Math.abs(open[1]) < 0.01);
  const f = flat(); for (let j = 0; j < f.nz; j++) for (let i = 0; i < f.nx; i++) if (Math.abs(f.x0 + i * 2) > 5) f.top[j * f.nx + i] = 12;
  const mid = sky(f, 0, 0.4, 0), side = sky(f, 4, 0.4, 0); assert.ok(mid[0] > 0.1 && mid[0] < 0.35, String(mid[0])); assert.ok(side[1] < -0.02, 'the sky opens away from the near wall');
});
test('noise repeats without a seam', () => {
  const n = 64, a = tileNoise(8, 3, 5, n); let inner = 0, seam = 0; for (let y = 0; y < n; y++) { seam = Math.max(seam, Math.abs(a[y * n] - a[y * n + n - 1])); for (let x = 1; x < n; x++) inner = Math.max(inner, Math.abs(a[y * n + x] - a[y * n + x - 1])); } assert.ok(seam <= inner * 1.2, seam + ' vs ' + inner);
});
test('light sets hand over from day to dusk to lamps without a gap', () => {
  const noon = setWeights(780, 0.6, 0), late = setWeights(1035, 0.1, 0.1), night = setWeights(1260, -0.4, 1); assert.deepEqual([noon.x, noon.y, noon.z], [1, 0, 0.45]); assert.ok(late.y > 0.99 && late.z < 0.6); assert.deepEqual([night.x, night.y, night.z], [0, 0, 1]);
  for (let m = 0; m < 1440; m += 5) { const s = setWeights(m, 0.2, 0); assert.ok(Math.abs(s.x + s.y - 1) < 1e-9); }
});
test('the sun fades before the horizon and rain hides it', () => {
  assert.ok(skyState(-0.019, 0.6, 0).sun.r < 1e-3 && !skyState(-0.03, 0.6, 0).fromSun); assert.ok(skyState(0.6, 0, 0).sun.r > 3); assert.ok(skyState(0.6, 0, 1).sun.r < 0.3); assert.ok(skyState(0.05, 0.3, 0).exposure > skyState(0.6, 0, 0).exposure); assert.ok(skyState(0.05, 0, 0).sky > skyState(0.6, 0, 0).sky);
});
test('sky light and exposure do not jump when the sun goes down', () => {
  const a = skyState(-0.0199, 0.7, 0), b = skyState(-0.0201, 0.7, 0); assert.ok(Math.abs(a.sky - b.sky) < 0.02 && Math.abs(a.exposure - b.exposure) < 0.02, a.sky + ' then ' + b.sky);
});
test('a still mesh is checked in full when new, after a change and every so often, and rests otherwise', () => {
  assert.ok(due(100, 50, undefined, 0)); assert.ok(due(100, 102, 99, 0), 'while textures change'); assert.ok(due(100, 98, 60, 0), 'hidden during a change'); assert.ok(!due(100, 50, 95, 3)); assert.ok(due(100, 50, 76, 7));
  let full = 0; for (let id = 0; id < 80; id++) { let last = id % 16; for (let f = 16; f < 176; f++) if (due(f, 0, last, id)) { full++; last = f; } } assert.ok(full / (80 * 160) < 0.07, String(full / (80 * 160)));
});
test('lamps in front and near come first, and the limit holds', () => {
  const l = (x: number, z: number, intensity = 30): LampRecord => ({ x, y: 4, z, colour: [1, 1, 1], intensity, range: 12, kind: 'street' }), all = [l(0, -10), l(0, 60), l(0, -40), l(3, 4), l(0, -500)], got = rank(all, 0, 2, 0, 0, -1, 3, 110);
  assert.deepEqual(got, [all[3], all[0], all[2]]); assert.equal(rank(all, 0, 2, 0, 0, -1, 1, 110).length, 1);
});
test('a changed light-map layout gets another signature', () => {
  const part = (v: number[]): { name: string; geometry: never } => ({ name: 'asphalt', geometry: { getAttribute: (n: string) => (n === 'uv1' ? { array: new Float32Array(v) } : undefined), index: null } as never }), a = signature([part([0.1, 0.2, 0.3, 0.4])]); assert.equal(a, signature([part([0.1, 0.2, 0.3, 0.4])])); assert.notEqual(a, signature([part([0.11, 0.2, 0.3, 0.4])])); assert.notEqual(a, signature([part([0.1, 0.2])]));
});
test('the distance to a region of probes is 0 inside its box and grows outside', () => {
  const g = { min: [-511, 0, 129] as const, step: 2, levels: [0.5], count: [64, 6, 320] as const }; assert.equal(reach(g, -415, 380), 0); assert.equal(reach(g, -363, 380), 20); assert.ok(reach(g, 0, 0) > 380);
});
test('quality steps only add effects as they go up', () => {
  const [low, medium, high, ultra] = (['low', 'medium', 'high', 'ultra'] as const).map((t) => effectsOf(QUALITY[t])); assert.equal(low.prepass, false); assert.equal(low.antialias, 'fxaa'); assert.equal(medium.antialias, 'taau'); assert.equal(high.antialias, 'traa'); assert.ok(high.shafts && !medium.shafts); assert.ok(low.lamps < medium.lamps && medium.lamps < high.lamps && high.lamps < ultra.lamps); assert.equal(effectsOf(QUALITY.high, 0.6).antialias, 'taau');
});
test('screen reflections in glass, contact shadows, grain and halos follow the quality step', () => {
  const [low, medium, high, ultra] = (['low', 'medium', 'high', 'ultra'] as const).map((t) => effectsOf(QUALITY[t]));
  assert.deepEqual([low, medium, high, ultra].map((e) => e.contact), [false, true, true, true]); assert.deepEqual([low, medium, high, ultra].map((e) => e.glass), [false, false, true, true]);
  assert.deepEqual([low.micro, low.halos], [0, 0]); assert.ok(medium.micro > 0 && medium.micro < high.micro && medium.halos > 0 && medium.halos < high.halos && high.halos < ultra.halos);
});
test('the canvas keeps the sharpness of the display while the picture behind it stays within its budget', () => {
  const at = (t: 'low' | 'medium' | 'high' | 'ultra', w: number, h: number, d: number) => { const r = resolutionOf(QUALITY[t], w, h, d); return { ...r, shown: w * h * r.ratio ** 2 / 1e6, drawn: w * h * (r.ratio * r.scale) ** 2 / 1e6 }; };
  // A 1080p window looks as before: the whole picture on high, 0.77 of it on medium.
  assert.deepEqual([at('high', 1920, 1080, 1).ratio, at('high', 1920, 1080, 1).scale], [1, 1]); assert.equal(at('medium', 1920, 1080, 1).scale, QUALITY.medium.renderScale);
  // Retina laptop: every pixel of the display. Ultrawide at twice the density: no fewer than the 1.5 that was the limit before.
  for (const t of ['medium', 'high'] as const) { const r = at(t, 1512, 982, 2), u = at(t, 3840, 1080, 2); assert.equal(r.ratio, 2); assert.ok(r.drawn < 2.4 && r.scale >= 0.5, JSON.stringify(r)); assert.ok(u.ratio >= 1.5 && u.shown < 9.5 && u.drawn < 2.5, JSON.stringify(u)); }
  // Never fewer pixels than the display of a plain screen, however wide, and never below half each way.
  for (const t of ['medium', 'high', 'ultra'] as const) { const r = at(t, 7680, 2160, 1); assert.equal(r.ratio, 1); assert.ok(r.scale >= 0.5); }
  // There the lower limit outweighs the budget of medium and high: a quarter of 16.6 MP is drawn.
  assert.equal(at('high', 7680, 2160, 1).drawn.toFixed(2), '4.15');
  assert.deepEqual(resolutionOf(QUALITY.low, 1920, 1080, 2), { ratio: QUALITY.low.renderScale, scale: 1 });
});
test('a pass at half size looks at every pixel of a block once in four frames', () => {
  assert.deepEqual([...new Set(VISITS.map(([x, y]) => x + ' ' + y))].sort(), ['-0.5 -0.5', '-0.5 0.5', '0.5 -0.5', '0.5 0.5']);
});
interface Fake extends Inside { made: { o: Drawn; done(ok: boolean): void }[]; sync: number }
const fake = (): Fake => {
  const data = new Map<object, { pipeline?: unknown; error?: boolean }>(), f: Fake = { made: [], sync: 0, backend: { get(o) { let d = data.get(o); if (!d) data.set(o, d = {}); return d; }, createRenderPipeline(o, promises) { const d = f.backend.get(o.pipeline); if (!promises) { f.sync++; d.pipeline = {}; return; } promises.push(new Promise((go) => { f.made.push({ o, done(ok) { if (ok) d.pipeline = {}; else d.error = true; go(); } }); })); } }, _pipelines: { isReady: (o) => f.backend.get(o.pipeline).pipeline !== undefined } }; return f;
};
const wall = (): Mesh => { const m = new Mesh(new BufferGeometry()); m.name = 'wall'; new Group().add(m); return m; }, asked = (object: Object3D, pipeline: object = {}): Drawn => ({ object, geometry: new BufferGeometry(), pipeline }), frames = (s: Shaders, n: number): void => { for (let i = 0; i < n; i++) s.drawn(); };
test('shaders compile beside the game, and only what must be seen is compiled on the spot, a few in each frame', async () => {
  const f = fake(), s = new Shaders(f, (o) => o.name === 'wall'), tree = asked(new Mesh()), walls = Array.from({ length: HURRIED_AT_ONCE + 2 }, () => asked(wall()));
  for (const o of [tree, ...walls]) f.backend.createRenderPipeline(o, null); assert.equal(s.pending, walls.length + 1); assert.equal(f.sync, 0);
  assert.equal(f._pipelines.isReady(tree), false); assert.equal(walls.filter((o) => f._pipelines.isReady(o)).length, HURRIED_AT_ONCE); s.drawn(); assert.equal(walls.filter((o) => f._pipelines.isReady(o)).length, walls.length); assert.equal(f.sync, walls.length);
  for (const m of f.made) m.done(true); await s.settled(); assert.equal(s.pending, 0); assert.ok(f._pipelines.isReady(tree));
  const broken = asked(wall()); f.backend.createRenderPipeline(broken, null); f.made.at(-1)!.done(false); await s.settled(); assert.equal(f._pipelines.isReady(broken), false); assert.equal(f.sync, walls.length, 'a broken shader is not tried again in every frame');
});
test('something small is let off for a while, then it is compiled on the spot as well', () => {
  const f = fake(), s = new Shaders(f, (_o, _g, waited) => waited > 3), car = asked(new Mesh()); s.drawn(); f.backend.createRenderPipeline(car, null); frames(s, 3); assert.equal(f._pipelines.isReady(car), false); s.drawn(); assert.ok(f._pipelines.isReady(car)); assert.equal(f.sync, 1);
});
test('a mesh changes its material only when every shader for it is ready, also those another mesh asked for', async () => {
  const f = fake(), s = new Shaders(f, () => true), stand = (m: Mesh): Object3D => m.parent!.children.at(-1)!;
  // The shader is already on its way for something else, so nothing new is asked for.
  const m = wall(), shared = {}; f.backend.createRenderPipeline(asked(new Mesh(), shared), null); let ok: boolean | null = null; void s.warm(m, m.material as Material).then((v) => { ok = v; }); f._pipelines.isReady(asked(stand(m), shared)); frames(s, WARM_FRAMES + 3); await null; assert.equal(ok, null); f.made[0]!.done(true); await s.settled(); s.drawn(); await null; assert.equal(ok, true); assert.equal(m.parent!.children.length, 1); assert.equal(f.sync, 0);
  const b = wall(), bad = {}, tried = s.warm(b, b.material as Material); f.backend.createRenderPipeline(asked(stand(b), bad), null); f._pipelines.isReady(asked(stand(b), bad)); f.made[1]!.done(false); await s.settled(); frames(s, WARM_FRAMES); assert.equal(await tried, false);
  const gone = wall(), never = s.warm(gone, gone.material as Material); frames(s, WARM_FRAMES); assert.equal(await never, false, 'a street unloaded meanwhile is not a success');
});
test('the curtain opens on a complete picture, waits for late shaders but not for ever, and a second change starts over', async () => {
  const log: string[] = []; let pending = 1, go: (() => void)[] = []; const c = new Curtain({ pending: () => pending, settled: () => new Promise((r) => { go.push(r); }), restart: () => { log.push('restart'); }, show: (v) => { log.push(v ? 'show' : 'hide'); } }), step = (n: number, now = 0): void => { for (let i = 0; i < n; i++) c.drawn(now); }, ready = async (): Promise<void> => { for (const g of go.splice(0)) g(); await null; await null; };
  c.close(); step(50); assert.deepEqual(log, ['hide']); await ready(); step(REHEARSAL, 10); assert.equal(c.open, false, 'a shader asked for during the rehearsal'); pending = 0; await ready(); step(REHEARSAL, 20); assert.ok(c.open); assert.deepEqual(log, ['hide', 'restart', 'restart', 'show']);
  c.close(); step(2); c.close(); await ready(); step(1); assert.equal(c.open, false, 'the answer belonged to the change before'); step(1); pending = 5; await ready(); step(REHEARSAL, 100); await ready(); step(REHEARSAL, 100 + PATIENCE); assert.ok(c.open);
  c.close(); step(2, 5000); step(50, 5000 + LONGEST); assert.equal(c.open, false); step(1, 5001 + LONGEST); step(REHEARSAL, 5002 + LONGEST); assert.ok(c.open, 'a shader that is never answered for does not hide the game for good'); await ready(); step(1); assert.ok(c.open, 'a late answer changes nothing');
});
test('a pass at half size moves its triangle and tells where it looked', () => {
  const at = { value: { x: 100, y: 50 } }, material = {}, node = { _resolution: at, setSize() {}, updateBefore() {} } as { _resolution: typeof at; setSize(w: number, h: number): void; updateBefore(f?: unknown): void }; visiting(node, material);
  // Half a pixel of a picture of 200 x 100 is a two hundredth of the width of clip space, which spans two.
  const uniforms = new Set<string>(); for (let i = 0; i < 4; i++) { node.updateBefore({}); node.setSize(200, 100); (material as { vertexNode: { traverse(f: (n: { isUniformNode?: boolean; value?: { x: number; y: number; isVector2?: boolean } }) => void): void } }).vertexNode.traverse((n) => { if (n.isUniformNode && n.value?.isVector2) uniforms.add(n.value.x + ' ' + n.value.y); }); }
  assert.deepEqual([...uniforms].sort(), ['-0.005 -0.01', '-0.005 0.01', '0.005 -0.01', '0.005 0.01']);
});
test('two meshes share their shaders only when their corners are stored the same way', () => {
  const g = (a: BufferAttribute): string => layout(new BufferGeometry().setAttribute('uv1', a)); assert.equal(g(new BufferAttribute(new Float32Array(4), 2)), g(new BufferAttribute(new Float32Array(8), 2))); assert.notEqual(g(new BufferAttribute(new Float32Array(4), 2)), g(new BufferAttribute(new Uint16Array(4), 2, true)));
});
test('the graphics driver gets only so many shaders at a time, in order, and a failed one makes room for the next', async () => {
  const module = new (class { readonly [Symbol.toStringTag] = 'GPUShaderModule'; })(), begun: { label: string; module: unknown; end: (ok: boolean) => void }[] = [];
  const device = { createRenderPipelineAsync: (d: GPURenderPipelineDescriptor) => new Promise<GPURenderPipeline>((done, failed) => { begun.push({ label: String(d.label), module: d.vertex.module, end: (ok) => { if (ok) done({ label: d.label } as GPURenderPipeline); else failed(new Error('bad ' + d.label)); } }); }) };
  queue(device, 2); const shared = { label: '', layout: 'auto', vertex: { module } } as unknown as GPURenderPipelineDescriptor, turn = (): Promise<void> => new Promise((go) => { setTimeout(go, 0); });
  const asked = ['a', 'b', 'c', 'd'].map((label) => { shared.label = label; return device.createRenderPipelineAsync(shared).then((p) => p.label, (e: Error) => e.message); });
  assert.deepEqual(begun.map((x) => x.label), ['a', 'b']); begun[0]!.end(false); await turn(); assert.deepEqual(begun.map((x) => x.label), ['a', 'b', 'c'], 'three.js fills the same description again for the next shader');
  begun[1]!.end(true); await turn(); begun[2]!.end(true); begun[3]!.end(true); assert.deepEqual(await Promise.all(asked), ['bad a', 'b', 'c', 'd']); assert.ok(begun.every((x) => x.module === module), 'objects of the graphics card are passed on as they are');
});
test('pictures of the frame before are freed with the effect that keeps them', () => {
  const gone: Texture[] = [], r = { _textures: { _destroyTexture: (t: Texture) => { gone.push(t); } } }, [now, last, a, b] = [new Texture(), new Texture(), new Texture(), new Texture()];
  picturesOf(r, { _textures: { output: now }, _previousTextures: { output: last } } as unknown as PassNode).dispose(); assert.deepEqual(gone.splice(0), [now, last]);
  // A restart throws the copy away and takes another in the middle of a frame.
  const node = freesNormals(r, { _previousNormalTexture: a, updateBefore() { if (this._previousNormalTexture !== a) return; a.dispose(); this._previousNormalTexture = b; } }); node.updateBefore(); node.updateBefore(); assert.deepEqual(gone.splice(0), [a]); b.dispose(); assert.deepEqual(gone, [b]);
});

/** Time that passes only while something is built, so a slow machine measures the same. */
let clock = 0;
/** The parts of three.js that get a thing ready, each step of which takes some milliseconds. */
const busy = (ms: number): { f: Fake; draw(o: Drawn): boolean; built: Drawn[] } => {
  const f = fake(), built: Drawn[] = [], wait = (): void => { clock += ms; };
  f._nodes = { needsRefresh: (o) => { if (!o._nodeBuilderState) { wait(); built.push(o); o._nodeBuilderState = {}; } return 2; }, updateBefore() {} }; f._geometries = { updateForRender() {} }; f._pipelines.updateForRender = (o) => { f.backend.get(o.pipeline).pipeline ??= {}; };
  // In the order of Renderer._renderObjectDirect().
  return { f, built, draw(o) { if (f._nodes!.needsRefresh(o) === 2) { f._nodes!.updateBefore(o); f._geometries!.updateForRender(o); } f._pipelines.updateForRender!(o); return f._pipelines.isReady(o); } };
}, fresh = (object: Object3D = new Mesh()): Drawn => ({ ...asked(object), _nodeBuilderState: null });
test('things drawn for the first time are spread over the frames, and what is drawn already never waits', (t) => {
  t.mock.method(performance, 'now', () => clock);
  const { f, draw, built } = busy(3), s = new Shaders(f, () => false), all = Array.from({ length: 6 }, () => fresh()); s.budget = 4;
  assert.equal(all.filter(draw).length, 2, 'the second one starts within the budget'); assert.equal(built.length, 2); assert.equal(s.putOff, 4); s.drawn(); assert.equal(all.filter(draw).length, 4); s.drawn(); assert.equal(all.filter(draw).length, 6); s.drawn(); assert.equal(all.filter(draw).length, 6); assert.equal(built.length, 6, 'each of them once');
  const quad = fresh(); (quad.object as { isQuadMesh?: boolean }).isQuadMesh = true; const more = Array.from({ length: 3 }, () => fresh()); s.drawn(); more.forEach(draw); assert.ok(draw(quad), 'an effect that is left out would leave the whole picture out'); s.drawn(); s.budget = Infinity; assert.equal(Array.from({ length: 5 }, () => fresh()).filter(draw).length, 5, 'behind the curtain nothing has to wait');
});
test('something put off that is cleared away before it was drawn does not get a shader outside of its pass', (t) => {
  t.mock.method(performance, 'now', () => clock);
  const { f, draw } = busy(3), s = new Shaders(f, () => false); let outside = 0;
  /** asks for its shader when it is cleared away, like the render objects of three.js */ class Asks { object = new Mesh(); geometry = this.object.geometry; pipeline = {}; _nodeBuilderState: object | null = null; getAttributes(): unknown[] { if (!this._nodeBuilderState) outside++; return [1]; } getBindings(): unknown[] { if (!this._nodeBuilderState) outside++; return [2]; } }
  const all = Array.from({ length: 4 }, () => new Asks()); s.budget = 4; assert.deepEqual(all.map((o) => draw(o)), [true, true, false, false]);
  assert.deepEqual([all[2]!.getAttributes(), all[2]!.getBindings(), outside], [[], [], 0]); s.drawn(); assert.ok(draw(all[3]!)); assert.deepEqual([all[3]!.getAttributes(), all[3]!.getBindings(), outside], [[1], [2], 0], 'as before once it is drawn');
});
test('a shader written in steps is written in the order of three.js', () => {
  const record = (): { log: string[]; b: never } => {
    const log: string[] = [], node = (name: string, more?: () => void): object => ({ build() { log.push('build ' + name); more?.(); } }), flowNodes = { fragment: [] as object[], vertex: [] as object[], compute: [] as object[] };
    // The setup of the light adds a flow behind it, as varyings do.
    let added = false; flowNodes.fragment.push(node('colour', () => { if (!added) { added = true; flowNodes.fragment.push(node('late')); } })); flowNodes.vertex.push(node('place'));
    return { log, b: { flowNodes, context: { position: { isNode: true } }, prebuild() { log.push('prebuild'); }, setBuildStage(x: unknown) { log.push('stage ' + x); }, setShaderStage(x: unknown) { log.push('part ' + x); }, flowNodeFromShaderStage(x: string) { log.push('flow ' + x); }, flowNode(n: object) { log.push('write ' + Object.values(flowNodes).flat().indexOf(n)); }, buildCode() { log.push('code'); }, buildUpdateNodes() { log.push('updates'); } } as never };
  }, plain = (l: string[]): string[] => l.filter((x) => !x.startsWith('part ')), whole = record(), steps = record(); (NodeBuilder.prototype as unknown as { build(): void }).build.call(whole.b); let n = 0; for (const _ of write(steps.b)) n++; assert.deepEqual(plain(steps.log), plain(whole.log)); assert.ok(n > 6 && steps.log.includes('build late'));
});
test('a near model is got ready behind the far one, which stays until everything of the new one is there', () => {
  const scene = new Scene(), model = (name: string, visible: boolean, ...parts: string[]): Group => { const g = new Group(); g.name = name; g.position.set(10, 2, -30); g.visible = visible; for (const p of parts) { const m = new Mesh(); m.name = p; g.add(m); } scene.add(g); return g; };
  let ready = false, ended = 0; const asked: string[][] = [], swaps = new Swaps((meshes) => { asked.push(meshes.map((m) => m.name)); return { ready: () => ready, end: () => { ended++; } }; }), seen = (open = true): string[] => { swaps.before(scene, open); const l = scene.children.filter((o) => o.visible).map((o) => o.name + ':' + o.children.filter((c) => c.visible).map((c) => c.name)); swaps.after(); return l; };
  const far = model('far', true, 'walls', 'doors'); assert.deepEqual(seen(), ['far:walls,doors']); assert.equal(asked.length, 0, 'nothing stands there yet, so it appears as fast as it can');
  // The owner swaps the models, and the rooms take the place of the closed doors.
  const near = model('near', true, 'stones'), rooms = model('rooms', true, 'hall'); far.visible = false; far.children[1]!.visible = false;
  assert.deepEqual(seen(), ['far:walls,doors', 'near:stones', 'rooms:hall']); assert.deepEqual(asked, [['stones'], ['hall']]); assert.equal(near.children[0]!.frustumCulled, false, 'also what is off the screen is got ready'); assert.deepEqual([far.visible, far.children[1]!.visible, near.visible], [false, false, true], 'the owner finds everything as it left it');
  ready = true; assert.deepEqual(seen(), ['near:stones', 'rooms:hall']); assert.equal(ended, 2); assert.equal(near.children[0]!.frustumCulled, true); near.visible = false; far.visible = true; assert.deepEqual(seen(), ['far:walls', 'rooms:hall'], 'a model that was seen before is shown at once');
  // Something hidden is got ready early, a model that never gets ready is shown in the end, and nothing waits behind the curtain.
  ready = false; const late = model('late', false, 'roof'); seen(); assert.equal(asked.length, 3); far.visible = false; late.visible = true; assert.ok(seen().includes('far:walls')); for (let i = 0; i < LONGEST_REHEARSAL; i++) seen(); assert.ok(!seen().includes('far:walls')); const last = model('last', true, 'tower'); late.visible = false; assert.ok(!seen(false).some((x) => x.startsWith('late'))); scene.remove(last); seen(); assert.equal(swaps.busy, 0);
});
test('signs of all squares wear one material and keep their own sheet', () => {
  const signs = new Signs(), sheets = [new Texture(), new Texture()], [a, b] = sheets.map((t) => { const m = new MeshStandardNodeMaterial(); m.colorNode = texture(t, uv()).rgb.mul(0.5) as never; return new Mesh(new BufferGeometry(), m); }); const first = a!.material; signs.dress(a!); signs.dress(b!); assert.equal(a!.material, b!.material); assert.notEqual(a!.material, first, 'the first square may go'); assert.deepEqual([a!.userData.sheet, b!.userData.sheet], sheets); signs.dress(a!); assert.equal(a!.userData.sheet, sheets[0]);
  type Sheet = { isTextureNode?: boolean; value: Texture; update(e: { object: Mesh }): void }; const found: Sheet[] = []; (a!.material as unknown as { colorNode: Node }).colorNode.traverse((n) => { if ((n as unknown as Sheet).isTextureNode) found.push(n as unknown as Sheet); }); for (const [i, m] of [b!, a!].entries()) { found[0]!.update({ object: m }); assert.equal(found[0]!.value, sheets[1 - i]); }
});
test('an effect rests only while nothing of it can be seen', () => { let idle = true, n = 0; const e = resting({ updateBefore() { n++; } }, () => idle) as { updateBefore(): void }; e.updateBefore(); assert.equal(n, 0); idle = false; e.updateBefore(); assert.equal(n, 1); });
test('a still mesh is written anew when one of its own buffers is gone, not when any other is', () => {
  const [mine, index, other] = [{}, {}, {}], there = new Set<object>([mine!, index!, other!]), o = { id: 1, object: { static: true }, _geometries: { attributes: { disposeVersion: 0, has: (a: object) => there.has(a) } }, getVertexBuffers: () => [mine!], getIndex: () => index! };
  assert.equal(lost(o), false); there.delete(other!); assert.equal(lost(o), false, 'a street behind the car is cleared away'); there.delete(index!); assert.ok(lost(o)); there.add(index!); there.delete(mine!); assert.ok(lost(o));
});
/** The part of three.js that keeps the buffers of the graphics card. */
const card = (): Buffers & { sent: object[]; gone: object[] } => { const kept = new Map<object, { version?: number }>(), sent: object[] = [], gone: object[] = []; return { sent, gone, _attributes: { get: (a) => kept.get(a) ?? {}, has: (a) => kept.has(a), update: (a) => { kept.set(a, { version: 0 }); sent.push(a); }, delete: (a) => { kept.delete(a); gone.push(a); } }, _geometries: { has: () => false } }; };
test('the corners of new models reach the graphics card a few megabytes per frame, shared ones once', () => {
  const part = (): BufferGeometry => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(SEND_BYTES / 8), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(SEND_BYTES / 8), 2)); return g; }, [a, b] = [part(), part()]; b!.setAttribute('uv', a!.getAttribute('uv')); a!.setIndex([0, 1, 2]);
  const c = card(), s = new Sending([a!, b!]); renewSending(); assert.equal(s.step(c), false); assert.equal(c.sent.length, 2, 'two halves fill the frame'); assert.equal(s.step(c), false); assert.equal(c.sent.length, 2, 'nothing more in the same frame'); renewSending(); assert.ok(s.step(c)); assert.equal(c.sent.length, 4); assert.equal(new Set(c.sent).size, 4);
  const again = new Sending([a!]); renewSending(); assert.ok(again.step(c)); assert.equal(c.sent.length, 4, 'what is there already is not sent again'); const early = new Sending([part()]); early.step(c); early.drop(c); assert.ok(c.gone.length > 0, 'a model that goes before it was drawn leaves nothing behind');
});
test('a model is neither drawn nor rehearsed until its corners are there, and the old one stays meanwhile', () => {
  const scene = new Scene(), model = (name: string): Group => { const g = new Group(); g.name = name; g.position.set(4, 0, 9); g.add(new Mesh()); scene.add(g); return g; }; let there = false, played = 0, dropped = 0; const swaps = new Swaps(() => { played++; return { ready: () => true, end: () => {} }; }, () => ({ step: () => there, drop: () => { dropped++; } })), seen = (): string[] => { swaps.before(scene, true); const l = scene.children.filter((o) => o.visible).map((o) => o.name); swaps.after(); return l; };
  const far = model('far'); assert.deepEqual(seen(), ['far']); const near = model('near'); far.visible = false; assert.deepEqual(seen(), ['far']); assert.deepEqual([near.visible, far.visible, played, swaps.busy], [true, false, 0, 1]); assert.deepEqual(seen(), ['far']); there = true; seen(); assert.equal(played, 1); assert.deepEqual(seen(), ['near']); there = false; const third = model('third'); seen(); let freed = 0; third.children[0]!.addEventListener('dispose' as never, () => { freed++; }); scene.remove(third); seen(); assert.deepEqual([dropped, freed], [1, 1]);
});
test('the source of a shader outlives the last thing that used it, until its material goes', () => {
  const cache = new Map<unknown, { usedTimes: number }>(), data = new Map<object, { nodeBuilderState?: { usedTimes: number } }>(), f = fake(); let written = 0;
  f._nodes = { nodeBuilderCache: cache, getForRenderCacheKey: () => 'wall', get: (o: object) => { let d = data.get(o); if (!d) data.set(o, d = {}); return d; }, needsRefresh(o: Drawn) { const d = (f._nodes!.get as unknown as (o: object) => { nodeBuilderState?: { usedTimes: number } })(o); let w = cache.get('wall'); if (!w) { written++; cache.set('wall', w = { usedTimes: 0 }); } w.usedTimes++; d.nodeBuilderState = w; o._nodeBuilderState = w; return 2; }, updateBefore() {} } as unknown as Inside['_nodes']; f._geometries = { updateForRender() {} }; f._pipelines.updateForRender = () => {}; new Shaders(f, () => false);
  const material = new MeshStandardNodeMaterial(), thing = (): Drawn => ({ ...asked(new Mesh()), material, _nodeBuilderState: null }), clear = (o: Drawn): void => { const w = data.get(o)!.nodeBuilderState!; if (--w.usedTimes === 0) cache.delete('wall'); };
  const a = thing(); f._nodes!.needsRefresh(a); clear(a); const b = thing(); f._nodes!.needsRefresh(b); assert.equal(written, 1); clear(b); material.dispose(); assert.equal(cache.size, 0); f._nodes!.needsRefresh(thing()); assert.equal(written, 2);
});
test('after a change that may take a moment every still mesh is checked once, a few of them in each frame', () => {
  const per = new Map<number, number>(); for (let id = 0; id < 120; id++) { let last = 100 - (id % 3), n = 0; for (let f = 101; f <= 100 + SPREAD; f++) if (due(f, 0, last, id, 100)) { last = f; n++; per.set(f, (per.get(f) ?? 0) + 1); } assert.equal(n, 1, String(id)); }
  assert.equal(per.size, SPREAD); assert.ok(Math.max(...per.values()) <= 120 / SPREAD);
});
test('hidden cars are got ready a handful at a time, unseen, and one that comes by is let go at once', () => {
  const scene = new Scene(), traffic = new Group(), house = new Group(), lamps = new Group(), cars = Array.from({ length: TOGETHER + 2 }, (_, i) => { const m = new Mesh(); m.name = 'car ' + i; m.visible = i === 0; traffic.add(m); return m; }); house.position.set(9, 0, 9); const door = new Mesh(); door.visible = false; house.add(door); const off = new Group(); off.visible = false; off.add(new PointLight(), new Mesh()); lamps.add(off); scene.add(traffic, house, lamps);
  let ready = false, ended = 0; const asked: string[][] = [], ahead = new Ahead((l) => { asked.push(l.map((o) => o.name)); return { ready: () => ready, end: () => { ended++; } }; }), frame = (): string[] => { ahead.before(scene); const l = cars.filter((m) => m.visible).map((m) => m.name); ahead.after(); return l; };
  assert.equal(frame().length, TOGETHER + 1); assert.deepEqual(cars.map((m) => m.visible), cars.map((_, i) => i === 0)); assert.ok(cars[1]!.frustumCulled); frame(); assert.deepEqual(asked, [['car 1', 'car 2', 'car 3', 'car 4']]); assert.equal(ahead.left, TOGETHER + 1);
  cars[2]!.visible = true; frame(); assert.equal(ended, 1, 'the owner shows one of them'); assert.deepEqual(asked[1], ['car 5']); ready = true; frame(); assert.deepEqual([ended, ahead.left, asked.length], [2, 0, 2]); assert.equal(door.visible || off.visible, false, 'neither buildings nor lamps are touched');
});
test('rooms of two buildings wear one material and each mesh keeps its own light', async () => {
  const pictures = new Map<string, Texture>(), assets = { load: async (id: string) => { let t = pictures.get(id); if (!t) pictures.set(id, t = new Texture()); return t; }, release: () => {} } as unknown as AssetPort, port = { get: () => new MeshStandardNodeMaterial() } as unknown as MaterialPort;
  type Light = { isTextureNode?: boolean; value: Texture; update(e: { object: Mesh }): void };
  for (const [name, mats, sites] of [['hana_sci', await createHanaSciMaterials(assets, port), ['hana_square', 'science_library']], ['anam_interiors', await createAnamMaterials(assets), ['one', 'two']]] as const) {
    const [a, b] = [new Mesh(), new Mesh()], [s, t] = sites; await mats.prepare(s, 'interior'); await mats.prepare(t, 'interior'); await mats.prepare(s, 'lod0'); const m = mats.resolve('solid', s, 'interior', a), lights = [s, t].map((x) => pictures.get(name + '.' + x + '.interior_light')!);
    assert.equal(mats.resolve('solid', t, 'interior', b), m); assert.deepEqual([a.userData.light === lights[0], b.userData.light === lights[1]], [true, true]); assert.notEqual(mats.resolve('solid', s, 'lod0', new Mesh()), m); assert.notEqual(mats.resolve('solid', s, 'lod1', new Mesh()), mats.resolve('solid', s, 'lod0', new Mesh()));
    const nodes = (): Light[] => { const l = new Set<Light>(); (m as unknown as { emissiveNode: Node }).emissiveNode.traverse((n) => { const q = n as unknown as Light; if (q.isTextureNode && lights.includes(q.value)) l.add(q); }); return [...l]; };
    const [light] = nodes(); assert.ok(light, name); light.update({ object: b }); assert.equal(light.value, lights[1]); light.update({ object: a }); assert.equal(light.value, lights[0]); mats.drop(s, 'interior'); assert.notEqual(light.value, lights[0], 'a picture that is gone is not asked for again'); mats.dispose();
  }
});
test('no more than a few new shaders are handed over in a frame, however little time they take here', () => {
  const g = fake(), asks = new Set<object>(), all = Array.from({ length: 18 }, () => fresh()), most: number[] = []; g._nodes = { needsRefresh: (o) => { o._nodeBuilderState ??= {}; return 2; }, updateBefore() {} }; g._geometries = { updateForRender() {} }; g._pipelines.updateForRender = (o) => { if (!asks.has(o)) { asks.add(o); g.backend.createRenderPipeline(o, null); } };
  const t = new Shaders(g, () => false), show = (o: Drawn): void => { if (g._nodes!.needsRefresh(o) === 2) g._geometries!.updateForRender(o); g._pipelines.updateForRender!(o); }; t.budget = 4;
  for (let i = 0; i < 9; i++) { const n = asks.size; all.forEach(show); most.push(asks.size - n); t.drawn(); } assert.deepEqual(most, most.map(() => NEW_AT_ONCE)); assert.equal(asks.size, all.length);
  t.budget = Infinity; const more = Array.from({ length: 5 }, () => fresh()); more.forEach(show); assert.equal(asks.size, all.length + 5, 'behind the curtain all of them go at once');
});
test('a compiled shader outlives the last thing that wore it, until its material goes', () => {
  const f = fake(), made = { usedTimes: 0, vertexProgram: { usedTimes: 0 }, fragmentProgram: { usedTimes: 0 } }, gone: object[] = []; f._nodes = { needsRefresh: (o) => { o._nodeBuilderState ??= {}; return 2; }, updateBefore() {} }; f._geometries = { updateForRender() {} };
  const all = [made, made.vertexProgram, made.fragmentProgram]; f._pipelines._releasePipeline = (p) => { gone.push(p); }; f._pipelines._releaseProgram = (p) => { gone.push(p); }; f._pipelines.updateForRender = () => { for (const q of all) q.usedTimes++; }; new Shaders(f, () => false);
  const material = new MeshStandardNodeMaterial(), wear = (): void => { const o: Drawn = { ...asked(new Mesh(), made), material, _nodeBuilderState: null }; f._nodes!.needsRefresh(o); f._geometries!.updateForRender(o); f._pipelines.updateForRender!(o); }, leave = (): void => { for (const q of all) q.usedTimes--; };
  wear(); leave(); assert.deepEqual(all.map((q) => q.usedTimes), [1, 1, 1]); wear(); wear(); leave(); leave(); assert.deepEqual(all.map((q) => q.usedTimes), [1, 1, 1], 'held once per material'); material.dispose(); assert.deepEqual(gone, all); assert.deepEqual(all.map((q) => q.usedTimes), [0, 0, 0]);
});
