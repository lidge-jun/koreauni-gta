/** A new street is never seen in parts: windows and signs do not hang in the air while its ground and walls are still missing. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferAttribute, BufferGeometry, Mesh, Object3D, PerspectiveCamera } from 'three/webgpu';
import { Packed, sightOf } from '../../src/city/core/packed.ts';
import { AT_ONCE, HIDDEN_AT_ONCE, HIDDEN_DRAWS_MS, FIRST_DRAWS_MS, LOADING_DRAWS_MS, Shaders, shadersOf, WARM_FRAMES } from '../../src/render/compile.ts';
import type { Drawn, Inside } from '../../src/render/compile.ts';
import { AROUND, Curtain, PATIENCE, REHEARSAL } from '../../src/render/curtain.ts';
import { Arrival, countSending, isCore, pace, PATIENT, renewSending, SEND_BYTES, SEND_HIDDEN, Sending } from '../../src/render/send.ts';
import type { Buffers } from '../../src/render/send.ts';

/** A graphics driver that has a shader ready only when the test says so. */
function driver(): Inside & { ready: Set<string>; ask(m: Object3D): boolean } {
  const pipelines = new Map<Object3D, { name: string }>(), ready = new Set<string>(), data = (o: object): { pipeline?: unknown } => ({ pipeline: ready.has((o as { name: string }).name) ? {} : undefined });
  const inside = { ready, backend: { get: data, createRenderPipeline() { throw new Error('a shader was compiled while the picture waited'); } }, _pipelines: { isReady: (o: Drawn) => data(o.pipeline).pipeline !== undefined } } as unknown as Inside & { ready: Set<string>; ask(m: Object3D): boolean };
  inside.ask = (m) => { let p = pipelines.get(m); if (!p) pipelines.set(m, p = { name: m.name }); return inside._pipelines.isReady({ object: m, geometry: (m as Mesh).geometry, pipeline: p }); }; return inside;
}
function card(): Buffers & { sent: object[]; gone: object[] } {
  const kept = new Map<object, { version?: number }>(), sent: object[] = [], gone: object[] = [];
  return { sent, gone, _attributes: { get: (a) => kept.get(a) ?? {}, has: (a) => kept.has(a), update: (a) => { kept.set(a, { version: 0 }); sent.push(a); }, delete: (a) => { kept.delete(a); gone.push(a); } }, _geometries: { has: () => false } };
}
/** Small buffers of signs and panes come first in the list, large ones of ground and walls last: the order in which they used to go. */
function street(names: readonly string[] = ['sign', 'pane', 'floor', 'solid'], strips = 2) {
  const gpu = card(), f = driver(), shaders = new Shaders(f, () => false), geometries: BufferGeometry[] = [], first: BufferGeometry[] = [], core: Packed[] = [], fine: Packed[] = [], camera = new PerspectiveCamera(60, 1.6, 0.1, 500), work: string[] = []; let painted = 0;
  const meshes = names.map((name) => {
    const g = new BufferGeometry(), mesh = new Mesh(g); mesh.name = name; g.setAttribute('position', new BufferAttribute(new Float32Array(isCore(name) ? SEND_BYTES / 4 * 0.75 : 30), 3)); const p = new Packed(mesh, Uint16Array.from([0, 1, 2, 2, 1, 3]), [{ tier: 0, box: [-5, 0, -30, 5, 9, -20], start: 0, count: 6 }], [0, 0, 0]);
    geometries.push(g); if (isCore(name)) first.push(g); (isCore(name) ? core : fine).push(p); return mesh;
  });
  const corners = new Sending(geometries, first), arrival = new Arrival<Packed>({ core, fine, corners, sheet: { get done() { return painted === strips; }, step() { painted++; } }, work: [() => { work.push('walkway'); }, () => { work.push('wall'); }] }, (l, lead) => shaders.rehearse(l.map((p) => p.mesh), lead));
  /** One frame as in src/city/module.ts, then what three.js would draw. */
  const frame = (may = true): string[] => {
    renewSending(); arrival.step(gpu); arrival.look(may); const sight = sightOf(camera, [Infinity], null); for (const p of arrival.shown) p.update(sight, false);
    const drawn = meshes.filter((m) => m.visible && f.ask(m)).filter((m) => m.geometry.drawRange.count > 3); for (const m of drawn) assert.ok([...Object.values(m.geometry.attributes), m.geometry.index!].every((a) => gpu._attributes.has(a)), m.name + ' is drawn before its corners are there'); shaders.drawn(); return drawn.map((m) => m.name);
  };
  return { gpu, f, shaders, arrival, corners, meshes, frame, work, mesh: (n: string) => meshes.find((m) => m.name === n)! };
}
const ALL = ['sign', 'pane', 'floor', 'solid'];

test('windows and signs stay hidden while ground and walls are only partly uploaded, and all of it appears in one frame', () => {
  const s = street(); for (const n of ALL) s.f.ready.add(n); let partly = 0, first: string[] | null = null;
  for (let i = 0; i < 60 && !first; i++) { const drawn = s.frame(); if (!s.corners.led) { partly++; assert.equal(s.mesh('sign').visible || s.mesh('pane').visible, false, 'frame ' + i); } if (drawn.length) first = drawn; }
  assert.ok(partly >= 1, 'the upload took several frames'); assert.deepEqual(first, ALL); assert.equal(s.arrival.state, 'whole');
});
test('a sign whose shader is ready first waits for the shader of the wall', () => {
  // This is what was seen on Windows: all corners were there, and the driver was still busy with the walls.
  const s = street(); s.f.ready.add('sign').add('pane'); for (let i = 0; i < 300; i++) assert.deepEqual(s.frame(), [], 'frame ' + i); assert.ok(s.corners.done);
  s.f.ready.add('floor'); for (let i = 0; i < 20; i++) assert.deepEqual(s.frame(), [], 'ground alone is no street'); s.f.ready.add('solid'); assert.deepEqual(s.frame(), ALL);
});
test('whatever answers first, no frame shows a hanging part without all of the ground and the walls', () => {
  const orders = ALL.flatMap((a) => ALL.filter((b) => b !== a).flatMap((b) => ALL.filter((c) => c !== a && c !== b).map((c) => [a, b, c, ALL.find((d) => d !== a && d !== b && d !== c)!]))); assert.equal(orders.length, 24);
  for (const order of orders) { const s = street(); let seen = 0; for (let i = 0; i < 90; i++) { if (i % 15 === 14 && order.length) s.f.ready.add(order.shift()!); const drawn = s.frame(); if (drawn.length) { seen++; assert.equal(drawn.length, 4); } } assert.ok(seen > 0); }
});
test('ground and walls go to the graphics card before signs and panes', () => {
  const s = street(); while (!s.corners.done) s.frame(); const name = (b: object): string => s.meshes.find((m) => m.geometry.index === b || Object.values(m.geometry.attributes).includes(b as never))!.name, order = s.gpu.sent.map(name);
  assert.equal(new Set(order.slice(0, 4)).size, 2); assert.ok(order.slice(0, 4).every(isCore), order.join()); assert.ok(order.slice(4).every((n) => !isCore(n)), order.join()); assert.equal(order.length, 8);
  assert.deepEqual(['floor', 'solid', 'warm solid', 'town', 'roof'].map(isCore), [true, true, true, true, true]); assert.deepEqual(['sign', 'pane', 'glassClear', 'cover', 'foliage'].map(isCore), [false, false, false, false, false]);
});
test('a street can be walked on before it can be seen', () => { const s = street(); for (const n of ALL) s.f.ready.add(n); while (!s.frame().length); assert.deepEqual(s.work, ['walkway', 'wall']); });
test('a sign that never gets its shader holds the walls up only for a while, walls that never get theirs hold everything', () => {
  const s = street(); s.f.ready.add('floor').add('solid').add('pane'); let n = 0; while (!s.frame().length && n < PATIENT * 2) n++; assert.ok(n >= PATIENT && n < PATIENT + 60, String(n)); assert.equal(s.arrival.state, 'walls'); assert.deepEqual(s.frame(), ['floor', 'solid']); assert.equal(s.mesh('pane').visible, false);
  s.f.ready.add('sign'); assert.deepEqual(s.frame(), ALL); const bare = street(); bare.f.ready.add('sign').add('pane'); for (let i = 0; i < PATIENT * 2; i++) assert.deepEqual(bare.frame(), []);
});
test('the details of a street wait until the street itself is there', () => { const s = street(); for (const n of ALL) s.f.ready.add(n); for (let i = 0; i < 80; i++) assert.deepEqual(s.frame(false), []); assert.deepEqual(s.frame(true), ALL); });
test('a street that goes before it was seen leaves nothing behind', () => {
  const s = street(); for (let i = 0; i < 30; i++) s.frame(); assert.equal(s.arrival.state, 'rehearsing'); s.arrival.drop(s.gpu); assert.equal(s.gpu.gone.length, 8); s.f.ready.add('solid'); assert.ok(s.f.ask(s.mesh('solid')), 'nothing holds the mesh back any more');
});

/** three.js as far as first draws go. Writing the shader of one thing takes ms. */
let clock = 0;
function writer(ms: number) {
  const made = new Set<Drawn>(), f = { backend: { get: () => ({ pipeline: {} }), createRenderPipeline() {} }, _pipelines: { isReady: () => true, updateForRender() {} }, _geometries: { updateForRender() {} }, _nodes: { needsRefresh(o: Drawn) { if (!o._nodeBuilderState) { clock += ms; o._nodeBuilderState = {}; made.add(o); } return 2; }, updateBefore() {} } } as unknown as Inside, shaders = new Shaders(f, () => false);
  const draw = (all: readonly Drawn[]): void => { for (const o of all) { if (f._nodes!.needsRefresh(o) === 2) f._geometries!.updateForRender(o); f._pipelines.updateForRender!(o); } shaders.drawn(); }; return { f, shaders, made, draw };
}
const thing = (object: Object3D = new Mesh()): Drawn => ({ object, geometry: (object as Mesh).geometry, pipeline: {}, _nodeBuilderState: null });
test('the time of a frame goes to ground and walls first, and the rest comes after them', (t) => {
  t.mock.method(performance, 'now', () => clock); const { shaders, made, draw } = writer(5), others = Array.from({ length: 6 }, () => thing()), walls = Array.from({ length: 3 }, () => thing()); shaders.budget = FIRST_DRAWS_MS; shaders.rehearse(walls.map((o) => o.object), true);
  // The walls come last in the order of drawing, so without a rule they would wait for everything else.
  const order: string[] = []; for (let i = 0; i < 12; i++) { const had = made.size; draw([...others, ...walls]); assert.ok(made.size - had <= 1, 'one of them fills the frame'); order.push([...made].slice(had).map((o) => (walls.includes(o) ? 'wall' : 'other')).join()); }
  assert.deepEqual(order.slice(0, 5), ['other', 'wall', 'wall', 'wall', 'other']); assert.equal(made.size, 9); assert.equal(shaders.waiting, 0);
});
test('no frame takes on more first draws than fit, also while nobody sees the picture', (t) => {
  t.mock.method(performance, 'now', () => clock); for (const limit of [FIRST_DRAWS_MS, HIDDEN_DRAWS_MS, LOADING_DRAWS_MS]) { const { shaders, draw } = writer(10), all = Array.from({ length: 100 }, () => thing()); shaders.budget = limit; shaders.atOnce = HIDDEN_AT_ONCE; let most = 0, frames = 0; do { const from = clock; draw(all); most = Math.max(most, clock - from); frames++; } while (shaders.waiting > 0 && frames < 500); assert.ok(most < limit + 10 && most < 100, limit + ' ms: ' + most); assert.ok(all.every((o) => o._nodeBuilderState)); }
});
test('the shaders of a renderer can be found by code that streams its own things in', () => { const f = driver(), s = new Shaders(f, () => false); assert.equal(shadersOf(f), s); assert.equal(shadersOf({}), null); assert.ok(WARM_FRAMES > 0); });

test('the curtain waits for the streets around the player, but not for ever, and closes again after a jump', () => {
  const log: string[] = []; let near = false; const c = new Curtain({ pending: () => 0, settled: () => Promise.resolve(), restart: () => { log.push('restart'); }, show: (v) => { log.push(v ? 'show' : 'hide'); }, around: () => near }), run = (n: number, now: number): void => { for (let i = 0; i < n; i++) c.drawn(now); };
  c.close(); return Promise.resolve().then(async () => {
    run(2, 0); await null; await null; run(REHEARSAL * 4, 100); assert.equal(c.open, false, 'the street is missing'); run(3, 100 + PATIENCE + 1); assert.equal(c.open, false, 'longer than for a late shader'); near = true; run(1, 200 + PATIENCE); assert.ok(c.open);
    near = false; log.length = 0; c.cover(); assert.equal(c.open, false); assert.deepEqual(log, ['hide', 'restart']); c.cover(); assert.equal(log.length, 2, 'closed already'); run(REHEARSAL, 9000); assert.equal(c.open, false); near = true; run(1, 9100); assert.ok(c.open);
    near = false; c.cover(); run(REHEARSAL, 20000); run(1, 20000 + AROUND - 1); assert.equal(c.open, false); run(1, 20000 + AROUND); assert.ok(c.open, 'a town with a gap is better than none');
  });
});
test('more corners go in a frame while nobody sees the picture', () => {
  const part = (): BufferGeometry => new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(SEND_BYTES / 4), 3)), all = (): Sending => new Sending(Array.from({ length: 10 }, part)); const a = card(), b = card(); renewSending(); all().step(a); assert.equal(a.sent.length, 1); assert.equal(pace.hidden, false); renewSending(true); all().step(b); assert.equal(b.sent.length, SEND_HIDDEN / SEND_BYTES); assert.equal(pace.hidden, true); renewSending();
});
test('the driver takes the shaders of ground and walls before all others that wait in line', async () => {
  const begun: string[] = [], end: (() => void)[] = [], device = { createRenderPipelineAsync: (d: GPURenderPipelineDescriptor) => { begun.push(String(d.label)); return new Promise<GPURenderPipeline>((done) => { end.push(() => { done({} as GPURenderPipeline); }); }); } };
  const f = { backend: { device, get: () => ({}), createRenderPipeline(o: Drawn, promises: Promise<void>[]) { promises.push(device.createRenderPipelineAsync({ label: o.object.name, layout: 'auto' } as never).then(() => {})); } }, _pipelines: { isReady: () => false } } as unknown as Inside, shaders = new Shaders(f, () => false);
  const ask = (name: string, first = false): void => { const m = new Mesh(); m.name = name; if (first) shaders.rehearse([m], true); f.backend.createRenderPipeline(thing(m), null); }; for (let i = 0; i < AT_ONCE + 30; i++) ask('car ' + i); ask('floor', true); ask('solid', true); assert.equal(begun.length, AT_ONCE);
  for (let i = 0; i < 3; i++) { end.shift()!(); await new Promise((go) => { setTimeout(go, 0); }); } assert.deepEqual(begun.slice(AT_ONCE), ['floor', 'solid', 'car ' + AT_ONCE]);
});
test('after a jump the picture does not wait for shaders of things far away', () => {
  let near = true, pending = 0; return Promise.resolve().then(async () => {
    const open = new Curtain({ pending: () => pending, settled: () => Promise.resolve(), restart: () => {}, show: () => {}, around: () => near }); open.close(); open.drawn(0); open.drawn(0); await null; await null; for (let i = 0; i < REHEARSAL; i++) open.drawn(10); assert.ok(open.open);
    near = false; pending = 135; open.cover(); for (let i = 0; i < REHEARSAL; i++) open.drawn(20); assert.equal(open.open, false); near = true; open.drawn(30); assert.ok(open.open); });
});

test('the signs of a street go to the graphics card a few megabytes per frame, however fast handing them over is', () => {
  const STRIP = 1 << 20;
  for (const [hidden, most] of [[false, SEND_BYTES], [true, SEND_HIDDEN]] as const) {
    let left = 47, frames = 0, longest = 0; const gpu = card(), sheet = { get done() { return left === 0; }, step() { left--; countSending(STRIP); } }, arrival = new Arrival({ core: [], fine: [], corners: new Sending([]), sheet, work: [] }, () => ({ ready: () => true, end() {} }));
    while (arrival.state === 'sending') { assert.ok(++frames < 100); renewSending(hidden); const before = left; while (arrival.step(gpu)); longest = Math.max(longest, before - left); }
    assert.equal(left, 0); assert.equal(longest * STRIP, most); assert.ok(frames >= Math.ceil(47 * STRIP / most), String(frames));
  }
  renewSending();
});
