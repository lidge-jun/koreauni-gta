/** Wave 6-10 detail layers behind the loading curtain, their activation one by one after the title, and the first wait for the graphics driver. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DirectionalLight, Group, InstancedMesh, Mesh, PerspectiveCamera, Scene } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import type { Services } from '../../src/contracts/loop.ts';
import { createCampusFlora } from '../../src/places/campus_flora/module.ts';
import { MODULE_NAME as FLORA } from '../../src/places/campus_flora/sites.ts';
import { createCampusFestival } from '../../src/places/campus_festival/module.ts';
import { MODULE_NAME as FESTIVAL } from '../../src/places/campus_festival/sites.ts';
import { createCampusLivingFx } from '../../src/places/campus_living_fx/module.ts';
import { MODULE_NAME as LIVING_FX } from '../../src/places/campus_living_fx/sites.ts';
import { createCampusMonuments, MODULE_NAME as MONUMENTS } from '../../src/places/campus_monuments/index.ts';
import { MODULE_NAME as TRANSIT } from '../../src/places/campus_transit/system.ts';
import { MODULE_NAME as INTERIOR } from '../../src/places/interior_life/module.ts';
import { MODULE_NAME as NIGHT } from '../../src/places/night_campus/sites.ts';
import { MODULE_NAME as ROADS } from '../../src/places/road_craft/config.ts';
import { RoadCraftSystem } from '../../src/places/road_craft/system.ts';
import { MODULE_NAME as CRAFT } from '../../src/places/science_beophu_craft/sites.ts';
import { ScienceBeophuCraftSystem } from '../../src/places/science_beophu_craft/system.ts';
import { MODULE_NAME as SKYLINE, SkylineSystem } from '../../src/places/skyline_craft/system.ts';
import { MODULE_NAME as WEATHER } from '../../src/places/weather_life/sites.ts';
import { Ahead, IDLE_BUDGET_MS } from '../../src/render/ahead.ts';
import { AT_ONCE, FIRST_DRAWS_MS, NEW_AT_ONCE, queue, Shaders, START_ROUNDS, startUp, WARM_FRAMES } from '../../src/render/compile.ts';
import type { Drawn, Inside } from '../../src/render/compile.ts';
import { DETAIL_WARMUP_MAX_FRAMES, DETAIL_WARMUP_PATIENCE, DETAIL_WARMUP_QUIET } from '../../src/render/detail_warmup.ts';
import { collectDeferredDetailMeshes, deferFarObjects, DETAIL_WARMUP_BUDGET_MS, DetailWarmup, isDeferredDetailMesh, isDeferredDetailRoot, STARTUP_NEAR_RADIUS, uncullNear } from '../../src/render/module.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';

const WAVES_6_TO_8 = [FLORA, NIGHT, WEATHER, TRANSIT, INTERIOR, MONUMENTS], WAVES_9_AND_10 = [ROADS, SKYLINE, FESTIVAL, LIVING_FX, CRAFT];
const LANDING = { x: 126, z: -165 };
const IDLE = { hidden: false, spentMs: 1, budgetMs: DETAIL_WARMUP_BUDGET_MS, busy: false };
const COVERED = { hidden: true, spentMs: 0 };

function mesh(name: string, parent: Object3D): Mesh { const m = new Mesh(); m.name = name; parent.add(m); return m; }
function group(name: string, parent: Object3D): Group { const g = new Group(); g.name = name; parent.add(g); return g; }
/** Names are compared, because a whole scene in the message of a failed test takes minutes to write. */
const names = (l: Iterable<Object3D | null>): string[] => [...l].map((o) => o?.uuid + ' ' + o?.name).sort();
/** A warm-up whose shaders are ready when the test says so. It notes every rehearsal and what was visible while it was drawn. */
function warmer() {
  const state = { ready: false, ended: 0, begun: [] as string[][] };
  const warmup = new DetailWarmup((meshes) => { state.begun.push(meshes.map((m) => m.name)); return { ready: () => state.ready, end: () => { state.ended++; } }; });
  const frame = (scene: Scene, opts: Parameters<DetailWarmup['before']>[1] = IDLE): string[] => {
    warmup.before(scene, opts); const seen: string[] = [];
    const look = (o: Object3D): void => { if (!o.visible) return; if ((o as Mesh).isMesh) seen.push(o.name); for (const c of o.children) look(c); };
    look(scene); warmup.after(); return seen;
  };
  return { state, warmup, frame };
}
/** The 4.18 monument as campus_monuments builds it, before and after its GLB has arrived, among lanterns and signposts. */
function monuments(scene: Scene) {
  const root = group(MONUMENTS, scene), fallback = group('campus_monuments.418_fallback', root);
  const hero = [mesh('campus_monuments.418_granite', fallback), mesh('campus_monuments.418_bronze', fallback), mesh('campus_monuments.418_uplight', root)];
  const instance = group('campus_monuments.glb.418_monument.instance', group('campus_monuments.glb.418_monument', root)); hero.push(mesh('Object_4', instance));
  const small = [mesh('campus_monuments.stone_lantern_body', root), mesh('campus_monuments.stone_lantern_glass', root), mesh('campus_monuments.wayfinding_stele_body', root), mesh('campus_monuments.wayfinding_stele_sign', root)];
  small.push(mesh('Object_4', group('campus_monuments.glb.stone_lantern.l1', group('campus_monuments.glb.stone_lantern', root))));
  return { root, hero, small };
}

test('all first draws, background warming and detail warming share a budget of 3.5 ms', () => {
  assert.equal(DETAIL_WARMUP_BUDGET_MS, 3.5); assert.equal(FIRST_DRAWS_MS, 3.5); assert.equal(IDLE_BUDGET_MS, 3.5);
});

test('every Wave 6-8 detail group waits behind the curtain, under the name its module really uses', () => {
  assert.deepEqual(WAVES_6_TO_8, ['campus_flora', 'night_campus', 'weather_life', 'campus_transit', 'interior_life', 'campus_monuments']);
  for (const name of [...WAVES_6_TO_8, 'campus_arch_detail', 'landmark_craft']) { const g = new Group(); g.name = name; assert.equal(isDeferredDetailRoot(g), true, name); }
  for (const name of WAVES_6_TO_8) { const scene = new Scene(), m = mesh(name + '.part', group(name, scene)); assert.deepEqual(names(collectDeferredDetailMeshes(scene)), names([m]), name); }
});

test('every Wave 9-10 detail group waits as well, under the name its module really uses', () => {
  assert.deepEqual(WAVES_9_AND_10, ['road_craft', 'skyline_craft', 'campus_festival', 'campus_living_fx', 'science_beophu_craft']);
  for (const name of WAVES_9_AND_10) { const scene = new Scene(), root = group(name, scene), m = mesh(name + '.part', root); assert.equal(isDeferredDetailRoot(root), true, name); assert.equal(isDeferredDetailMesh(root, m), true, name); assert.equal(isDeferredDetailMesh(root, root), false, name); assert.deepEqual(names(collectDeferredDetailMeshes(scene)), names([m]), name); }
});

test('the Wave 9-10 groups take nothing along that has to be there from the start', () => {
  const scene = new Scene(), sun = new DirectionalLight(); scene.add(sun); const late = WAVES_9_AND_10.map((n) => mesh(n + '.part', group(n, scene)));
  const keep = ['city', 'player', 'traffic', 'crowd'].map((n) => mesh(n + ' mesh', group(n, scene))); keep.push(mesh('landmark_craft subway_canopy_frame', group('landmark_craft', scene)), ...monuments(scene).hero);
  const lg = group('posco_lib.lg_posco.lod0', scene); lg.position.set(83.3, 0, -206.8); keep.push(mesh('lg', lg));
  const hidden = deferFarObjects(scene, { x: 0, z: 0 }, STARTUP_NEAR_RADIUS, LANDING); for (const m of late) { assert.ok(hidden.includes(m), m.name); assert.equal(m.visible, false, m.name); }
  for (const m of keep) { assert.equal(m.visible, true, m.name); for (let o: Object3D | null = m; o; o = o.parent) assert.equal(o.visible, true, m.name); } assert.equal(sun.visible, true);
  // The same after the title, while the details are warmed one by one.
  for (const o of hidden) o.visible = true; const { frame } = warmer(); for (let i = 0; i < 20; i++) { const seen = frame(scene); for (const m of keep) assert.ok(seen.includes(m.name), m.name); }
});

test('Wave 9-10 details are warmed one mesh at a time after the title, never behind the curtain', () => {
  const scene = new Scene(), all = WAVES_9_AND_10.flatMap((n) => { const g = group(n, scene); return ['a', 'b', 'c'].map((k) => mesh(n + '.' + k, g)); }), { state, warmup, frame } = warmer(); state.ready = true;
  for (let i = 0; i < 20; i++) assert.deepEqual(frame(scene, COVERED), []); assert.equal(state.begun.length, 0); assert.equal(warmup.pending, all.length);
  for (let i = 1; i <= all.length; i++) { frame(scene); assert.equal(state.begun.length, i); assert.equal(state.begun.at(-1)!.length, 1); } frame(scene); assert.equal(warmup.pending, 0); for (const m of all) assert.equal(warmup.isActivated(m), true, m.name);
});

test('signal lamps and festival pennants do not hang in the air before their posts are there', () => {
  for (const [name, parts] of [[ROADS, ['paint', 'signal_posts', 'lamps', 'sign_posts', 'plates']], [FESTIVAL, ['frame', 'pennants', 'banners', 'stage']]] as const) {
    const scene = new Scene(), root = group(name, scene), all = parts.map((n) => mesh(name + '.' + n, root)), { state, warmup, frame } = warmer(); state.ready = true; const seen = new Set<number>();
    for (let i = 0; i <= parts.length; i++) { frame(scene); seen.add(all.filter((m) => warmup.isActivated(m)).length); } assert.deepEqual([...seen], [0, parts.length], name); assert.ok(state.begun.every((l) => l.length === 1), 'still one at a time');
  }
});

test('a skyline whose layout arrives after the title is never seen before it is warm', () => {
  const scene = new Scene(), { state, warmup, frame } = warmer(); frame(scene); const roofs = mesh('skyline_craft.penthouse', group(SKYLINE, scene)); assert.deepEqual(frame(scene), ['skyline_craft.penthouse'], 'drawn once by its rehearsal, which Shaders keeps out of the picture'); assert.equal(warmup.current, roofs); assert.equal(warmup.isActivated(roofs), false);
  state.ready = true; frame(scene); assert.equal(warmup.isActivated(roofs), true);
});

test('streets, actors, the player, LG-POSCO and lights are no detail groups', () => {
  for (const name of ['', 'city', 'city 0_0', 'player', 'traffic', 'crowd', 'creatures', 'campus_animals', 'street_life_beojji', 'posco_lib.lg_posco.lod0', 'posco_lib.lg_posco.lod2', 'campus.main_gate.lod0', 'campus_floral', 'mission_beacons', 'world_impacts', 'road_crafts', 'skyline', 'lights']) {
    const g = new Group(); g.name = name; assert.equal(isDeferredDetailRoot(g), false, name); assert.equal(isDeferredDetailMesh(g, mesh('shop plaza lantern', g)), false, name);
  }
  const sun = new DirectionalLight(); assert.equal(isDeferredDetailRoot(sun), false);
});

test('groups and lights inside a detail group are left alone, only its meshes wait', () => {
  const root = new Group(); root.name = FLORA; const sub = group('campus_flora.holder', root), sun = new DirectionalLight(); root.add(sun);
  assert.equal(isDeferredDetailMesh(root, root), false); assert.equal(isDeferredDetailMesh(root, sub), false); assert.equal(isDeferredDetailMesh(root, sun), false);
});

test('the 4.18 monument never waits, also as a GLB whose meshes have names of their own, while lanterns and signposts do', () => {
  const scene = new Scene(), { root, hero, small } = monuments(scene);
  for (const m of hero) assert.equal(isDeferredDetailMesh(root, m), false, m.name);
  for (const m of small) assert.equal(isDeferredDetailMesh(root, m), true, m.name);
  assert.deepEqual(names(collectDeferredDetailMeshes(scene)), names(small));
  assert.equal(isDeferredDetailMesh(root, mesh('campus_monuments.stone_lantern_4180', root)), true, 'only the number itself names the monument');
});

test('the subway exits of landmark_craft beside LG-POSCO still never wait', () => {
  const root = new Group(); root.name = 'landmark_craft';
  for (const n of ['landmark_craft subway_canopy_frame', 'landmark_craft subway_glass', 'landmark_craft subway_totem_sign']) assert.equal(isDeferredDetailMesh(root, mesh(n, root)), false, n);
  for (const n of ['landmark_craft shop_awnings', 'landmark_craft plaza_banner']) assert.equal(isDeferredDetailMesh(root, mesh(n, root)), true, n);
});

test('behind the loading curtain only details disappear, and everything is as before after the frame', () => {
  const scene = new Scene(), sun = new DirectionalLight(); scene.add(sun);
  const keep = ['city', 'player', 'traffic', 'crowd'].map((n) => mesh(n + ' mesh', group(n, scene)));
  const lg = group('posco_lib.lg_posco.lod2', scene); lg.position.set(83.3, 0, -206.8); keep.push(mesh('lg', lg));
  const subway = mesh('landmark_craft subway_glass', group('landmark_craft', scene)); keep.push(subway);
  const { hero, small } = monuments(scene); keep.push(...hero);
  const wait = [...small, ...WAVES_6_TO_8.filter((n) => n !== MONUMENTS).map((n) => mesh(n + '.part', group(n, scene)))];
  const asleep = mesh('night_campus.off', scene.getObjectByName(NIGHT)!); asleep.visible = false;
  const hidden = deferFarObjects(scene, { x: 0, z: 0 }, STARTUP_NEAR_RADIUS, LANDING), unculled = uncullNear(scene, LANDING);
  assert.deepEqual(names(hidden), names(wait)); for (const m of wait) assert.equal(m.visible, false, m.name);
  for (const m of keep) assert.equal(m.visible, true, m.name); assert.equal(lg.visible, true); assert.equal(sun.visible, true);
  assert.deepEqual(unculled.map((o) => o.name), ['lg'], 'LG-POSCO is still compiled before the curtain lifts');
  for (const o of hidden) o.visible = true; assert.equal(asleep.visible, false, 'what its owner had hidden stays hidden');
});

test('a closed curtain starts no rehearsal, and each open frame starts one mesh at most', () => {
  const scene = new Scene(), all = [FLORA, WEATHER, INTERIOR].flatMap((n) => { const g = group(n, scene); return [mesh(n + '.a', g).name, mesh(n + '.b', g).name]; }), { state, warmup, frame } = warmer();
  for (let i = 0; i < 50; i++) assert.deepEqual(frame(scene, COVERED), []);
  assert.equal(state.begun.length, 0); assert.equal(warmup.pending, all.length);
  state.ready = true; for (let i = 0; i < all.length; i++) { const begun: number = state.begun.length; frame(scene); assert.equal(state.begun.length - begun, 1); assert.equal(state.begun.at(-1)!.length, 1); }
  assert.deepEqual(state.begun.flat(), all); assert.deepEqual(frame(scene), all); assert.equal(warmup.pending, 0); assert.equal(state.ended, all.length);
});

test('no detail begins in a frame that is busy or has used up its time', () => {
  const scene = new Scene(); mesh('campus_flora.a', group(FLORA, scene)); const { state, frame } = warmer();
  frame(scene, { ...IDLE, spentMs: DETAIL_WARMUP_BUDGET_MS }); frame(scene, { ...IDLE, spentMs: 9 }); assert.equal(state.begun.length, 0);
  for (let i = 0; i < DETAIL_WARMUP_PATIENCE * 4; i++) frame(scene, { ...IDLE, spentMs: 9, busy: true }); assert.equal(state.begun.length, 0, 'streets always go first');
  frame(scene, { ...IDLE, spentMs: DETAIL_WARMUP_BUDGET_MS - 0.1 }); assert.equal(state.begun.length, 1);
});

test('a computer that is over budget in every frame gets its details all the same, one after a pause', () => {
  const scene = new Scene(), g = group(FLORA, scene), all = ['a', 'b', 'c'].map((n) => mesh(n, g)), { state, warmup, frame } = warmer(), slow = { ...IDLE, spentMs: 12 }; state.ready = true;
  for (let i = 0; i < DETAIL_WARMUP_PATIENCE; i++) frame(scene, slow); assert.equal(state.begun.length, 0);
  frame(scene, slow); assert.equal(state.begun.length, 1);
  for (let i = 0; i < DETAIL_WARMUP_PATIENCE; i++) frame(scene, slow); assert.equal(state.begun.length, 1, 'the pause starts over');
  for (let i = 0; i < DETAIL_WARMUP_PATIENCE * 3; i++) frame(scene, slow); for (const m of all) assert.equal(warmup.isActivated(m), true, m.name);
});

test('a mesh in a hidden group is not taken for warm just because it was its turn', () => {
  const scene = new Scene(), night = group(NIGHT, scene), bulbs = mesh('night_campus.bulbs', night), { state, warmup, frame } = warmer(); state.ready = true; night.visible = false;
  for (let i = 0; i < DETAIL_WARMUP_QUIET; i++) frame(scene); assert.equal(state.begun.length, 0); assert.equal(warmup.isActivated(bulbs), false);
  night.visible = true; frame(scene); assert.deepEqual(state.begun, [['night_campus.bulbs']]); frame(scene); assert.equal(warmup.isActivated(bulbs), true);
});

test('what its owner keeps hidden is got ready last, one by one, with nothing else of its group in the picture', () => {
  const scene = new Scene(), night = group(NIGHT, scene), a = mesh('night a', night), b = mesh('night b', night), day = mesh('day', group(FLORA, scene)), { state, warmup, frame } = warmer(); night.visible = false; b.visible = false; state.ready = true;
  frame(scene); assert.deepEqual(state.begun, [['day']]); for (let i = 0; i < DETAIL_WARMUP_QUIET; i++) assert.deepEqual(frame(scene), ['day']); assert.equal(state.begun.length, 1, 'only after a while without anything to see');
  // Shaders keeps the mesh that rehearses out of the picture. The first one is warm by the second frame and must not be drawn along with it.
  assert.deepEqual(frame(scene).sort(), ['day', 'night a']); assert.deepEqual([night.visible, a.visible, b.visible], [false, true, false], 'the owner finds everything as it was');
  assert.deepEqual(frame(scene).sort(), ['day', 'night b']); assert.equal(warmup.isActivated(a), true); assert.deepEqual(frame(scene), ['day']); assert.equal(warmup.pending, 0); assert.deepEqual([night.visible, a.visible, b.visible], [false, true, false]);
  night.visible = b.visible = true; assert.deepEqual(frame(scene).sort(), ['day', 'night a', 'night b'], 'in the evening they are there at once'); assert.equal(state.begun.length, 3); assert.equal(warmup.isActivated(day), true);
});

test('empty instanced layers do not hold up the others and are warmed once they have something to show', () => {
  const scene = new Scene(), g = group(WEATHER, scene), snow = new InstancedMesh(undefined, undefined, 4); snow.name = 'snow'; snow.count = 0; g.add(snow); mesh('puddles', g);
  const { state, warmup, frame } = warmer(); state.ready = true; frame(scene); frame(scene); assert.deepEqual(state.begun, [['puddles']]); assert.equal(warmup.pending, 1);
  snow.count = 3; frame(scene); assert.deepEqual(state.begun.at(-1), ['snow']);
});

test('a curtain that closes in the middle of a rehearsal sends the mesh back to the front of the line', () => {
  const scene = new Scene(), g = group(INTERIOR, scene), a = mesh('a', g); mesh('b', g); const { state, warmup, frame } = warmer();
  frame(scene); assert.equal(warmup.current?.name, 'a'); state.ready = true;
  assert.deepEqual(frame(scene, COVERED), []); assert.equal(warmup.active, false); assert.equal(warmup.isActivated(a), false, 'it was never drawn'); assert.equal(state.ended, 1);
  state.ready = false; frame(scene); assert.equal(warmup.current?.name, 'a');
});

test('a model that arrives late is never seen before it is warm', () => {
  const scene = new Scene(), root = group(MONUMENTS, scene), { state, warmup, frame } = warmer(); for (let i = 0; i < 7; i++) frame(scene, { ...IDLE, busy: true });
  const lantern = mesh('late', group('campus_monuments.glb.stone_lantern', root)); assert.deepEqual(frame(scene, { ...IDLE, busy: true }), [], 'hidden in its very first frame'); assert.equal(lantern.visible, true, 'its owner sees nothing of that');
  frame(scene); state.ready = true; frame(scene); assert.equal(warmup.isActivated(lantern), true); assert.deepEqual(frame(scene), ['late']);
});

test('a bus appears whole: no lamps or wheels drive about without the body', () => {
  const scene = new Scene(), root = group(TRANSIT, scene), body = mesh('body', root), wheels = mesh('wheels', root), lamps = mesh('lamps', root), away = mesh('far away', root); away.visible = false;
  const { state, warmup, frame } = warmer(); state.ready = true; const seen: number[] = [];
  for (let i = 0; i < 6; i++) { frame(scene); seen.push([body, wheels, lamps].filter((m) => warmup.isActivated(m)).length); }
  assert.deepEqual(state.begun, [['body'], ['wheels'], ['lamps']], 'still one at a time'); assert.deepEqual(new Set(seen), new Set([0, 3])); assert.deepEqual(frame(scene), ['body', 'wheels', 'lamps']);
  assert.equal(warmup.isActivated(away), false); away.visible = true; frame(scene); frame(scene); assert.equal(warmup.isActivated(away), true);
});

test('a shader that never comes holds the line up only for a while, and unloaded meshes leave it', () => {
  const scene = new Scene(), g = group(FLORA, scene), a = mesh('a', g), b = mesh('b', g), c = mesh('c', g), { warmup, frame } = warmer();
  frame(scene); c.removeFromParent(); for (let i = 0; i < DETAIL_WARMUP_MAX_FRAMES; i++) frame(scene);
  assert.equal(warmup.isActivated(a), true); assert.equal(warmup.current?.name, 'b'); b.removeFromParent(); frame(scene); assert.equal(warmup.pending, 0); assert.equal(warmup.active, false);
});

test('background warming of hidden cars leaves the detail groups to DetailWarmup', () => {
  const scene = new Scene(), begun: string[] = [], ahead = new Ahead((l) => { begun.push(...l.map((m) => m.name)); return { ready: () => true, end() {} }; });
  for (const n of [...WAVES_6_TO_8, ...WAVES_9_AND_10]) mesh(n + '.hidden', group(n, scene)).visible = false; mesh('bus', group('traffic', scene)).visible = false;
  for (let i = 0; i < 40; i++) { ahead.before(scene, { spentMs: 0, budgetMs: IDLE_BUDGET_MS }); ahead.after(); } assert.deepEqual(begun, ['bus']);
});

test('with the real shader queue 24 details take many frames, and none costs more than the budget and one shader', (t) => {
  let clock = 0; t.mock.method(performance, 'now', () => clock); const COST = 2, made = new Map<object, object>();
  const inside = { backend: { get: (p: object) => ({ pipeline: made.get(p) }), createRenderPipeline() {} }, _pipelines: { isReady: (o: Drawn) => made.has(o.pipeline), updateForRender(o: Drawn) { made.set(o.pipeline, {}); } }, _geometries: { updateForRender() {} }, _nodes: { needsRefresh(o: Drawn) { if (!o._nodeBuilderState) { clock += COST; o._nodeBuilderState = {}; } return 2; }, updateBefore() {} } } as unknown as Inside;
  const shaders = new Shaders(inside, () => false), warmup = new DetailWarmup((l) => shaders.rehearse(l)), scene = new Scene(), g = group(FLORA, scene), all = Array.from({ length: 24 }, (_, i) => mesh('m' + i, g)), draws = new Map(all.map((m) => [m, { object: m, geometry: m.geometry, pipeline: { of: m.name }, _nodeBuilderState: null } as Drawn])), seen = new Set<Object3D>(); shaders.budget = FIRST_DRAWS_MS; shaders.atOnce = NEW_AT_ONCE;
  let frames = 0, most = 0;
  while (warmup.pending || !frames) {
    assert.ok(++frames < 2000); const start = clock; warmup.before(scene, IDLE); let fresh = 0;
    for (const m of all) { if (!m.visible) continue; const o = draws.get(m)!; if (o._nodeBuilderState === null) fresh++; if (inside._nodes!.needsRefresh(o) === 2) inside._geometries!.updateForRender(o); inside._pipelines.updateForRender!(o); if (inside._pipelines.isReady(o)) seen.add(m); }
    warmup.after(); shaders.drawn(); assert.ok(fresh <= 1); most = Math.max(most, clock - start);
  }
  assert.ok(most <= FIRST_DRAWS_MS + COST, String(most)); assert.ok(frames >= 24 * WARM_FRAMES, String(frames)); for (const m of all) assert.equal(warmup.isActivated(m), true);
});

test('start-up draws its frames first and waits for the driver once', async () => {
  const log: string[] = [], s = { requested: 0, waiting: 5, async settled() { log.push('wait'); } };
  assert.equal(await startUp(s, () => { s.requested += 24; log.push('draw'); }, async () => { log.push('pause'); }), START_ROUNDS);
  assert.deepEqual(log, ['draw', 'pause', 'draw', 'pause', 'draw', 'wait']);
});

test('start-up stops early when nothing new is asked for, but never before the second frame', async () => {
  let draws = 0, waits = 0; const s = { requested: 7, waiting: 0, async settled() { waits++; } }; assert.equal(await startUp(s, () => { draws++; }, async () => {}), 2); assert.equal(draws, 2); assert.equal(waits, 1);
  s.waiting = 1; draws = 0; assert.equal(await startUp(s, () => { draws++; }, async () => {}), START_ROUNDS, 'something was put off');
});

test('start-up hands an error of a frame or of the driver on', async () => {
  await assert.rejects(startUp({ requested: 0, waiting: 0, async settled() {} }, () => { throw new Error('draw'); }, async () => {}), /draw/);
  await assert.rejects(startUp({ requested: 0, waiting: 0, settled: () => Promise.reject(new Error('driver')) }, () => {}, async () => {}), /driver/);
});

test('one wait keeps the driver busy: the same shaders are ready sooner than with a wait after every frame', async () => {
  /** 30 shaders of unequal length in each of three frames. Returns the time at which the last one is ready, on a clock of its own. */
  const run = async (once: boolean): Promise<{ at: number; made: number }> => {
    let now = 0, made = 0; const due: { at: number; done: () => void }[] = [], turn = (): Promise<void> => new Promise((r) => { setImmediate(r); });
    const device = { createRenderPipelineAsync: (d: { ms: number }) => new Promise<void>((done) => { due.push({ at: now + d.ms, done }); }) } as unknown as Pick<GPUDevice, 'createRenderPipelineAsync'>; queue(device, AT_ONCE);
    const open = new Set<Promise<unknown>>(), s = { requested: 0, waiting: 1, async settled() { let over = false; const all = Promise.all([...open]).then(() => { over = true; }); await turn(); while (!over) { due.sort((a, b) => a.at - b.at); const next = due.shift(); if (next) { now = next.at; next.done(); } await turn(); } await all; } };
    const draw = (): void => { for (let i = 0; i < 30; i++) { s.requested++; const p = device.createRenderPipelineAsync({ ms: 40 + (i * 37) % 200 } as unknown as GPURenderPipelineDescriptor).then(() => { made++; }); open.add(p); void p.finally(() => open.delete(p)); } };
    if (once) await startUp(s, draw, async () => {}); else for (let i = 0; i < START_ROUNDS; i++) { draw(); await s.settled(); } return { at: now, made };
  };
  const before = await run(false), after = await run(true); assert.equal(before.made, 90); assert.equal(after.made, 90, 'nothing is left out'); assert.ok(after.at < before.at, after.at + ' < ' + before.at);
});

test('with the real map, plants and small monuments of the finished modules wait and the 4.18 monument stays', async (t) => {
  const at = (f: string): URL => new URL('../../public/data/' + f, import.meta.url); if (!existsSync(at('world.json')) || !existsSync(at('nav.bin'))) { t.skip('public/data is not there'); return; }
  const nav = readFileSync(at('nav.bin')), world = createWorld(JSON.parse(readFileSync(at('world.json'), 'utf8')) as WorldFile, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer), scene = new Scene();
  const s = { world, scene, camera: new PerspectiveCamera(), environment: { night: 0, rain: 0, wetness: 0, weather: 'clear', clockMinutes: 840, sunDirection: { x: 0, y: 1, z: 0 } }, physics: { addStatic() {}, removeOwner() {} }, assets: { has: () => false } } as unknown as Services, modules = [createCampusFlora(s), createCampusMonuments(s)];
  for (const m of modules) await m.init(); const shown = (n: string): Object3D[] => { const l: Object3D[] = []; scene.getObjectByName(n)!.traverse((o) => { if ((o as Mesh).isMesh && o.visible) l.push(o); }); return l; };
  assert.ok(shown(FLORA).length > 0); assert.ok(shown(MONUMENTS).length > 3); const hidden = deferFarObjects(scene, { x: 0, z: 0 }, STARTUP_NEAR_RADIUS, LANDING);
  assert.equal(shown(FLORA).length, 0); assert.deepEqual(shown(MONUMENTS).map((o) => o.name).sort(), ['campus_monuments.418_bronze', 'campus_monuments.418_granite', 'campus_monuments.418_uplight']);
  for (const o of hidden) o.visible = true; for (const m of modules) m.dispose();
});

test('with the real map, everything the finished Wave 9-10 systems draw waits behind the curtain', (t) => {
  const at = (f: string): URL => new URL('../../public/data/' + f, import.meta.url); if (!existsSync(at('world.json')) || !existsSync(at('nav.bin'))) { t.skip('public/data is not there'); return; }
  const nav = readFileSync(at('nav.bin')), world = createWorld(JSON.parse(readFileSync(at('world.json'), 'utf8')) as WorldFile, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer), scene = new Scene(), camera = new PerspectiveCamera(); camera.position.set(-20, 20, 20);
  const s = { world, scene, camera, environment: { night: 1, rain: 0, wetness: 0, weather: 'clear', clockMinutes: 1260, sunDirection: { x: 0, y: 1, z: 0 } }, random: () => () => 0.5, quality: { current: { propDensity: 1 } }, entities: { playerId: 1, get: () => null }, places: { all: () => [], get: () => null }, hud: { screen: 'title' }, assets: { has: () => false } } as unknown as Services;
  const roof = { kind: 'penthouse', x: 0, y: 12, z: 0, yaw: 0, sx: 4, sy: 3, sz: 4, tint: 0x888888 }, made: { dispose(): void }[] = [new RoadCraftSystem(s), new ScienceBeophuCraftSystem(s), new SkylineSystem(s, { items: [roof] } as unknown as ConstructorParameters<typeof SkylineSystem>[1])];
  const festival = createCampusFestival(s, { audioContext: null }), fx = createCampusLivingFx(s); void festival.init(); void fx.init(); made.push(festival, fx);
  for (const n of WAVES_9_AND_10) { const root = scene.getObjectByName(n); assert.ok(root, n); assert.equal(root.position.lengthSq(), 0, n); let meshes = 0; root.traverse((o) => { if ((o as Mesh).isMesh) { meshes++; assert.equal(isDeferredDetailMesh(root, o), true, o.name); } }); assert.ok(meshes > 0, n); }
  const hidden = deferFarObjects(scene, { x: 0, z: 0 }, STARTUP_NEAR_RADIUS, LANDING); assert.ok(hidden.length > 0); scene.traverseVisible((o) => { assert.notEqual((o as Mesh).isMesh, true, o.name); }); for (const o of hidden) o.visible = true; for (const m of made) m.dispose();
});
