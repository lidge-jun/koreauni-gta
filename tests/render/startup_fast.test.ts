/** Startup latency reduction (core-only curtain + 4ms idle Ahead) and intro flyover LG-POSCO prewarming regression tests. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BufferAttribute, BufferGeometry, DirectionalLight, Group, Mesh, PerspectiveCamera, Scene } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import { Packed, sightOf } from '../../src/city/core/packed.ts';
import type { AssetEntry } from '../../src/contracts/assets.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { OpeningStep } from '../../src/gameplay/content.ts';
import { FLYOVER_MID_PLACE_RADIUS, FLYOVER_NEAR_PLACE_RADIUS, Opening, prewarmFlyoverDestination } from '../../src/gameplay/opening.ts';
import type { Kit } from '../../src/gameplay/kit.ts';
import type { Missions } from '../../src/gameplay/mission.ts';
import { Ahead, IDLE_BUDGET_MS, IDLE_TOGETHER } from '../../src/render/ahead.ts';
import { FIRST_DRAWS_MS, NEW_AT_ONCE, Shaders } from '../../src/render/compile.ts';
import type { Drawn, Inside } from '../../src/render/compile.ts';
import { AROUND, Curtain, LONGEST, PATIENCE, REHEARSAL } from '../../src/render/curtain.ts';
import { deferFarObjects, STARTUP_NEAR_RADIUS, uncullNear } from '../../src/render/module.ts';
import { Arrival, isCore, renewSending, SEND_BYTES, Sending } from '../../src/render/send.ts';
import type { Buffers } from '../../src/render/send.ts';

test('curtain opens promptly once core shaders and near streets are ready without blocking on non-core background shaders', async () => {
  assert.ok(REHEARSAL <= 6 && PATIENCE <= 1500 && LONGEST <= 10000 && AROUND <= 6000 && PATIENCE < AROUND);
  let totalPending = 12, corePending = 2, near = false;
  const settles: (() => void)[] = [], log: string[] = [];
  const c = new Curtain({
    pending: () => totalPending,
    corePending: () => corePending,
    settled: () => new Promise<void>((r) => { settles.push(r); }),
    restart: () => { log.push('restart'); },
    show: (v) => { log.push(v ? 'show' : 'hide'); },
    around: () => near,
  });
  const resolveAll = async (): Promise<void> => { for (const f of settles.splice(0)) f(); await null; await null; };

  c.close();
  c.drawn(0); c.drawn(16); // enters compiling
  await resolveAll();
  // Core shaders are still pending -> must re-compile even if near becomes true.
  near = true;
  for (let i = 0; i < REHEARSAL; i++) c.drawn(50 + i * 16);
  assert.equal(c.open, false, 'waits while core shaders are still pending');
  assert.equal(settles.length, 1);

  // Core shaders finish, but 12 non-core background shaders remain -> curtain opens immediately after rehearsal.
  corePending = 0;
  await resolveAll();
  for (let i = 0; i < REHEARSAL; i++) c.drawn(200 + i * 16);
  assert.equal(c.open, true, 'opens as soon as core shaders and near streets are ready');
  assert.equal(totalPending, 12, 'non-core background shaders continue asynchronously');
  assert.equal(log.at(-1), 'show');
});

test('deferFarObjects hides positioned landmarks beyond STARTUP_NEAR_RADIUS while preserving city, lights, origin actors, and near landmarks', () => {
  const scene = new Scene();
  const city = new Group(); city.name = 'city'; city.position.set(500, 0, 500);
  const sun = new DirectionalLight(); sun.position.set(800, 200, 800);
  const actors = new Group(); actors.name = 'actors'; actors.position.set(0, 0, 0);
  const mainGate = new Group(); mainGate.name = 'campus.main_gate.lod0'; mainGate.position.set(0, 0, -10);
  const mainHall = new Group(); mainHall.name = 'campus.main_hall.lod2'; mainHall.position.set(-140, 0, -128); // ~190m < 220m
  const lgPosco = new Group(); lgPosco.name = 'posco_lib.lg_posco.lod2'; lgPosco.position.set(83.3, 0, -206.8); // ~60m from intro landing cityNext (126, -165)
  const lgMesh = new Mesh(); lgPosco.add(lgMesh);
  const hospital = new Group(); hospital.name = 'medice.hospital.lod2'; hospital.position.set(-660, 0, 207); // ~692m > 220m
  const hana = new Group(); hana.name = 'hana_sci.hana_square.lod2'; hana.position.set(-716, 0, 372); // ~807m > 220m
  const hiddenAlready = new Group(); hiddenAlready.name = 'hidden'; hiddenAlready.position.set(900, 0, 900); hiddenAlready.visible = false;
  scene.add(city, sun, actors, mainGate, mainHall, lgPosco, hospital, hana, hiddenAlready);

  const deferred = deferFarObjects(scene, { x: 0, z: 0 }, STARTUP_NEAR_RADIUS, { x: 126, z: -165 });
  assert.deepEqual(deferred.map((o) => o.name), ['medice.hospital.lod2', 'hana_sci.hana_square.lod2']);
  const unculled = uncullNear(scene, { x: 126, z: -165 });
  assert.deepEqual(unculled, [lgMesh]);
  assert.equal(lgMesh.frustumCulled, false);
  for (const o of unculled) o.frustumCulled = true;
  assert.equal(lgMesh.frustumCulled, true);
  assert.equal(city.visible, true);
  assert.equal(sun.visible, true);
  assert.equal(actors.visible, true);
  assert.equal(mainGate.visible, true);
  assert.equal(mainHall.visible, true);
  assert.equal(lgPosco.visible, true);
  assert.equal(hospital.visible, false);
  assert.equal(hana.visible, false);
  assert.equal(hiddenAlready.visible, false);

  for (const o of deferred) o.visible = true;
  assert.equal(hospital.visible, true);
  assert.equal(hana.visible, true);
  assert.equal(hiddenAlready.visible, false, 'originally hidden objects stay hidden');
});

test('Ahead respects the 4ms idle frame budget, skips busy frames, discovers late rare vehicles, and releases visible vehicles immediately', () => {
  assert.equal(IDLE_BUDGET_MS, FIRST_DRAWS_MS);
  const scene = new Scene(), traffic = new Group();
  const cars = Array.from({ length: 5 }, (_, i) => { const m = new Mesh(); m.name = `car_${i}`; m.visible = false; traffic.add(m); return m; });
  scene.add(traffic);

  let ready = false, ended = 0;
  const batches: string[][] = [];
  const ahead = new Ahead((meshes) => {
    batches.push(meshes.map((m) => m.name));
    return { ready: () => ready, end: () => { ended++; } };
  });

  // Busy frame or frame already at >= 4ms budget -> zero work exposed.
  ahead.before(scene, { spentMs: 4.5, budgetMs: IDLE_BUDGET_MS, busy: false });
  assert.equal(cars.some((c) => c.visible), false, 'over-budget frame warms nothing');
  assert.equal(batches.length, 0);
  ahead.after();

  ahead.before(scene, { spentMs: 0.5, budgetMs: IDLE_BUDGET_MS, busy: true });
  assert.equal(cars.some((c) => c.visible), false, 'busy frame warms nothing');
  assert.equal(batches.length, 0);
  ahead.after();

  // Idle frame (< 4ms, !busy) -> warms IDLE_TOGETHER (2) hidden vehicles at a time.
  ahead.before(scene, { spentMs: 1.0, budgetMs: IDLE_BUDGET_MS, busy: false });
  assert.equal(batches.length, 1);
  assert.equal(batches[0]!.length, IDLE_TOGETHER);
  assert.equal(cars.filter((c) => c.visible).length, IDLE_TOGETHER);
  ahead.after();
  assert.equal(cars.some((c) => c.visible), false, 'visibility restored in after()');

  // If the owner makes a rehearsing vehicle visible even during a busy frame, rehearsal ends immediately.
  cars[0]!.visible = true;
  ahead.before(scene, { spentMs: 5.0, budgetMs: IDLE_BUDGET_MS, busy: true });
  assert.equal(ended, 1, 'real vehicle entering view is released immediately even on busy frame');
  assert.equal(ahead.active, false);
  ahead.after();

  // Drain remaining units on idle frames.
  ready = true;
  for (let i = 0; i < 6; i++) { ahead.before(scene, { spentMs: 0.5, budgetMs: IDLE_BUDGET_MS, busy: false }); ahead.after(); }
  assert.equal(ahead.left, 0);

  // Late-loaded RARE vehicle (e.g. bus) added asynchronously after initial scan is discovered on rescan without re-warming old cars.
  const bus = new Mesh(); bus.name = 'rare_bus'; bus.visible = false;
  traffic.add(bus);
  ready = false;
  const beforeBatches = batches.length;
  for (let i = 0; i < 35; i++) { ahead.before(scene, { spentMs: 0.5, budgetMs: IDLE_BUDGET_MS, busy: false }); ahead.after(); }
  assert.equal(batches.length, beforeBatches + 1);
  assert.deepEqual(batches.at(-1), ['rare_bus']);
});

test('P4 invariants hold: post-title 4ms budget keeps frames under 100ms and Arrival still blocks floating signs/windows before walls', (t) => {
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);

  // 1) Frame time cap with FIRST_DRAWS_MS = 4 and NEW_AT_ONCE = 2.
  const built = new Set<Drawn>();
  const inside = {
    backend: { get: () => ({ pipeline: {} }), createRenderPipeline() {} },
    _pipelines: { isReady: () => true, updateForRender() {} },
    _geometries: { updateForRender() {} },
    _nodes: { needsRefresh(o: Drawn) { if (!o._nodeBuilderState) { clock += 3; o._nodeBuilderState = {}; built.add(o); } return 2; }, updateBefore() {} },
  } as unknown as Inside;
  const shaders = new Shaders(inside, () => false);
  shaders.budget = FIRST_DRAWS_MS;
  shaders.atOnce = NEW_AT_ONCE;
  const draws: Drawn[] = Array.from({ length: 40 }, () => { const m = new Mesh(); return { object: m, geometry: m.geometry, pipeline: {}, _nodeBuilderState: null }; });
  let maxFrameMs = 0;
  for (let f = 0; f < 60 && built.size < draws.length; f++) {
    const start = clock;
    for (const o of draws) { if (inside._nodes!.needsRefresh(o) === 2) inside._geometries!.updateForRender(o); inside._pipelines.updateForRender!(o); }
    shaders.drawn();
    maxFrameMs = Math.max(maxFrameMs, clock - start);
  }
  assert.equal(built.size, draws.length);
  assert.ok(maxFrameMs < 100 && maxFrameMs <= FIRST_DRAWS_MS + 4, `max frame first-draw cost was ${maxFrameMs}ms`);

  // 2) Arrival still prevents signs/panes from rendering before ground & walls (0 floating signs/windows).
  const readySet = new Set<string>(['sign', 'pane']);
  const pipelines = new Map<Object3D, { name: string }>();
  const driver = {
    backend: { get: (p: object) => ({ pipeline: readySet.has((p as { name: string }).name) ? {} : undefined }), createRenderPipeline() {} },
    _pipelines: { isReady: (o: Drawn) => readySet.has((o.pipeline as { name: string }).name) },
  } as unknown as Inside;
  const arrivalShaders = new Shaders(driver, () => false);
  const kept = new Map<object, { version?: number }>();
  const gpu: Buffers = { _attributes: { get: (a) => kept.get(a) ?? {}, has: (a) => kept.has(a), update: (a) => { kept.set(a, { version: 0 }); }, delete: (a) => { kept.delete(a); } }, _geometries: { has: () => false } };
  const names = ['sign', 'pane', 'floor', 'solid'] as const;
  const geometries: BufferGeometry[] = [], first: BufferGeometry[] = [], core: Packed[] = [], fine: Packed[] = [];
  const meshes = names.map((name) => {
    const g = new BufferGeometry(), m = new Mesh(g); m.name = name;
    g.setAttribute('position', new BufferAttribute(new Float32Array(isCore(name) ? SEND_BYTES / 8 : 24), 3));
    const p = new Packed(m, Uint16Array.from([0, 1, 2, 2, 1, 3]), [{ tier: 0, box: [-5, 0, -30, 5, 9, -20], start: 0, count: 6 }], [0, 0, 0]);
    geometries.push(g); if (isCore(name)) first.push(g); (isCore(name) ? core : fine).push(p); return m;
  });
  let sheetDone = false;
  const arrival = new Arrival<Packed>(
    { core, fine, corners: new Sending(geometries, first), sheet: { get done() { return sheetDone; }, step() { sheetDone = true; } }, work: [] },
    (l, lead) => arrivalShaders.rehearse(l.map((p) => p.mesh), lead),
  );
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 500);
  const drawStreet = (): string[] => {
    renewSending(); arrival.step(gpu); arrival.look(true);
    const sight = sightOf(camera, [Infinity], null);
    for (const p of arrival.shown) p.update(sight, false);
    const shown = meshes.filter((m) => {
      let p = pipelines.get(m); if (!p) pipelines.set(m, p = { name: m.name });
      return m.visible && driver._pipelines.isReady({ object: m, geometry: m.geometry, pipeline: p }) && m.geometry.drawRange.count > 3;
    }).map((m) => m.name);
    arrivalShaders.drawn();
    return shown;
  };
  for (let i = 0; i < 40; i++) assert.deepEqual(drawStreet(), [], 'signs/panes never float while walls are unready');
  readySet.add('floor').add('solid');
  assert.deepEqual(drawStreet(), ['sign', 'pane', 'floor', 'solid']);
});

test('prewarmFlyoverDestination sets cityNext and prewarms LG-POSCO near assets and mid-ring neighbors safely', () => {
  const openingJson = JSON.parse(readFileSync(new URL('../../public/content/opening.json', import.meta.url), 'utf8')) as { steps: OpeningStep[] };
  const flyover = openingJson.steps.find((st): st is Extract<OpeningStep, { type: 'flyover' }> => st.type === 'flyover')!;
  assert.deepEqual(flyover.spawn, [126, -165]);

  const placeLoads: string[] = [], assetLoads: string[] = [];
  const makePlace = (id: string, x: number, z: number): PlaceDefinition => ({
    id, label: id, buildingIds: [], center: { x, y: 10, z }, preloadRadius: 320, activeRadius: 60, anchors: [], floors: [],
    async load(l) { placeLoads.push(`${id}:${l}`); }, unload() {},
  });
  const allPlaces: PlaceDefinition[] = [
    makePlace('lg_posco', 83.32, -206.75),       // ~60m <= FLYOVER_NEAR_PLACE_RADIUS (95m)
    makePlace('business_main', 72.24, -246.5),   // ~98m <= FLYOVER_MID_PLACE_RADIUS (190m)
    makePlace('central_library', 7.86, -273.14), // ~160m <= FLYOVER_MID_PLACE_RADIUS (190m)
    makePlace('medice-hospital', -660, 207),     // ~870m > preloadRadius -> untouched
  ];
  const entries = [
    { id: 'posco_lib.lg_posco.lod0', type: 'glb', url: 'a', bytes: 1 },
    { id: 'posco_lib.lg_posco.lod1', type: 'glb', url: 'b', bytes: 1 },
    { id: 'posco_lib.lg_posco.lod2', type: 'glb', url: 'c', bytes: 1 },
    { id: 'posco_lib.lg_posco.interior', type: 'glb', url: 'd', bytes: 1 },
    { id: 'posco_lib.lg_posco.collision', type: 'bin', url: 'e', bytes: 1 },
    { id: 'biz_inchon.business_main.lod0', type: 'glb', url: 'f', bytes: 1 },
    { id: 'biz_inchon.business_main.lod1', type: 'glb', url: 'g', bytes: 1 },
    { id: 'biz_inchon.business_main.lod2', type: 'glb', url: 'h', bytes: 1 },
    { id: 'posco_lib.central_library.lod0', type: 'glb', url: 'i', bytes: 1 },
    { id: 'posco_lib.central_library.lod1', type: 'glb', url: 'j', bytes: 1 },
    { id: 'medice/medice-hospital.lod0', type: 'glb', url: 'k', bytes: 1 },
  ] as unknown as AssetEntry[];
  const scene = new Scene();
  const s = {
    scene,
    places: { all: () => allPlaces },
    assets: { all: () => entries, load: async (id: string) => { assetLoads.push(id); return {}; } },
  } as unknown as Services;

  const summary = prewarmFlyoverDestination(s, flyover.spawn);
  assert.deepEqual(scene.userData.cityNext, { x: 126, z: -165 });
  assert.deepEqual(summary.places, ['lg_posco', 'business_main', 'central_library']);
  assert.deepEqual(placeLoads, ['lg_posco:exterior', 'business_main:exterior', 'central_library:exterior']);
  assert.ok(FLYOVER_NEAR_PLACE_RADIUS < FLYOVER_MID_PLACE_RADIUS);
  assert.deepEqual(assetLoads, [
    'posco_lib.lg_posco.lod0',
    'posco_lib.lg_posco.lod1',
    'posco_lib.lg_posco.lod2',
    'posco_lib.lg_posco.interior',
    'biz_inchon.business_main.lod1',
    'biz_inchon.business_main.lod2',
    'posco_lib.central_library.lod1',
  ]);

  // Headless harness (throwing assets Proxy) does not throw.
  const headlessScene = new Scene();
  const throwingAssets = new Proxy({}, { get() { throw new Error('no screen'); } });
  const headless = prewarmFlyoverDestination({ scene: headlessScene, places: { all: () => allPlaces }, assets: throwingAssets } as unknown as Services, flyover.spawn);
  assert.deepEqual(headlessScene.userData.cityNext, { x: 126, z: -165 });
  assert.deepEqual(headless.assets, []);
});

test('Opening flyover keeps cityNext alive across ticks and cleans it up on skip or reset', () => {
  const scene = new Scene();
  let moveForward = 0;
  const placed: [number, number, number][] = [];
  const step: OpeningStep = {
    type: 'flyover', seconds: 12, clock: 538, spawn: [126, -165], yaw: -2.6,
    path: [[38, 15, 34], [134, 4, -171]], look: [[-30, 8, -20], [118, 2, -138]],
    lines: [[null, 'test']],
  };
  const mState = { state: 'open' as 'open' | 'active' | 'done', step: 0, best: null as number | null };
  const s = {
    scene,
    environment: { setClock() {}, timeScale: 1, setWeather() {} },
    world: { terrainHeight: () => 0, buildingAt: () => null },
    physics: { sphereCast: (_o: unknown, _d: unknown, _r: number, max: number) => max },
    input: { value: (a: string) => (a === 'moveForward' ? moveForward : 0) },
    events: { emit() {} },
    places: { all: () => [] },
    assets: { all: () => [], load: async () => ({}) },
  } as unknown as Services;
  const kit = {
    s,
    content: { opening: { id: 'opening', steps: [step], end: [[null, 'end']] } },
    body: { place: (x: number, z: number, yaw: number) => { placed.push([x, z, yaw]); }, me: () => ({ position: { x: 126, y: 0, z: -165 }, yaw: -2.6, vehicle: null }) },
    voice: { say() {} },
    timeS: 0,
    save() {},
  } as unknown as Kit;
  const missions = { state: () => mState, result: null, dismiss() {} } as unknown as Missions;

  const opening = new Opening(kit, missions);
  opening.start();
  opening.tick(0.1);
  assert.deepEqual(placed, [[126, -165, -2.6]]);
  assert.deepEqual(scene.userData.cityNext, { x: 126, z: -165 });

  // Simulate main.ts clearing cityNext after NEXT_TICKS while flyover is still running.
  delete scene.userData.cityNext;
  opening.tick(0.1);
  assert.deepEqual(scene.userData.cityNext, { x: 126, z: -165 }, 're-asserted while flyover is active');

  // Player presses W to skip flyover -> advances and clears cityNext.
  moveForward = 1;
  opening.tick(0.15);
  assert.equal(opening.view, null);
  assert.equal(scene.userData.cityNext, undefined, 'cleared when leaving flyover');

  // Reset mid-flyover also cleans up cityNext without clobbering another owner's hint.
  mState.state = 'open'; mState.step = 0; moveForward = 0;
  opening.start();
  opening.tick(0.1);
  assert.deepEqual(scene.userData.cityNext, { x: 126, z: -165 });
  opening.reset();
  assert.equal(scene.userData.cityNext, undefined);
});
