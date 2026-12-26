/**
 * Wave 11-16 detail groups in the progressive warm-up: hidden behind the loading curtain, warmed one mesh at a time after the title, boards,
 * waterfalls, terraces, food stalls and speed cameras shown whole, and tyre smoke got ready before the first skid. Clones of a warm mesh are
 * shown without a turn of their own, new meshes are found at once, and a slow computer gets through a long queue in seconds. The groups of the
 * earlier waves are in perf_boot_v2.test.ts.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import type { Services } from '../../src/contracts/loop.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { StopRings } from '../../src/gameplay/campus_shuttle_travel/rings.ts';
import { MODULE_NAME as QUIZ } from '../../src/gameplay/campus_quiz/catalog.ts';
import { QuizMarkers } from '../../src/gameplay/campus_quiz/module.ts';
import { MODULE_NAME as ALLEY } from '../../src/places/anam_alley_craft/sites.ts';
import { AnamAlleySystem } from '../../src/places/anam_alley_craft/system.ts';
import { FLEET_SITES, MODULE_NAME as FLEET, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { ParkedFleetSystem } from '../../src/places/anam_parked_fleet/system.ts';
import { MODULE_NAME as SIGNAGE } from '../../src/places/anam_signage_craft/config.ts';
import { BLADES, BOARDS } from '../../src/places/anam_signage_craft/sites.ts';
import { AnamSignageSystem } from '../../src/places/anam_signage_craft/system.ts';
import { BOARD_SITES, MODULE_NAME as NOTICES } from '../../src/places/campus_boards/sites.ts';
import { CampusBoardsSystem } from '../../src/places/campus_boards/system.ts';
import { MODULE_NAME as CLOCKS } from '../../src/places/campus_clocks/sites.ts';
import { CampusClocksSystem } from '../../src/places/campus_clocks/system.ts';
import { MODULE_NAME as SKIES } from '../../src/places/campus_skies/sites.ts';
import { CampusSkiesSystem } from '../../src/places/campus_skies/system.ts';
import { MODULE_NAME as TERRACES, TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { CampusTerracesSystem } from '../../src/places/campus_terraces/system.ts';
import { MODULE_NAME as VIEWS } from '../../src/places/campus_viewpoints/sites.ts';
import { ViewpointsSystem } from '../../src/places/campus_viewpoints/system.ts';
import { MODULE_NAME as DRIFT } from '../../src/places/drift_fx/config.ts';
import { DriftFxSystem } from '../../src/places/drift_fx/system.ts';
import { MODULE_NAME as WATER, SITES as WATER_SITES } from '../../src/places/water_craft/sites.ts';
import { WaterCraftSystem } from '../../src/places/water_craft/system.ts';
import { Ahead, IDLE_BUDGET_MS } from '../../src/render/ahead.ts';
import { FIRST_DRAWS_MS, NEW_AT_ONCE, Shaders, WARM_FRAMES } from '../../src/render/compile.ts';
import type { Drawn, Inside } from '../../src/render/compile.ts';
import {
  collectDeferredDetailMeshes, DETAIL_WARMUP_BUDGET_MS, DETAIL_WARMUP_PATIENCE, DETAIL_WARMUP_QUIET, DetailWarmup, isDeferredDetailMesh, isDeferredDetailRoot,
} from '../../src/render/detail_warmup.ts';
import { deferFarObjects, STARTUP_NEAR_RADIUS } from '../../src/render/module.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';

/** The meshes of every new group in the order in which its system adds them. */
const PARTS = {
  anam_signage_craft: ['blade_frames', 'blade_faces', 'board_bodies', 'board_posters'],
  campus_skies: ['soaring_birds', 'lantern_fireflies', 'high_leaves'],
  campus_boards: ['frame', 'cork', 'posters', 'glass'],
  water_craft: ['stone', 'surface', 'falls', 'spray'],
  drift_fx: ['skid_marks', 'smoke'],
} as const;
type Name = keyof typeof PARTS;
const NEW = Object.keys(PARTS) as Name[], WHOLE = ['campus_boards', 'water_craft'] as const;
const EARLIER = [
  'campus_arch_detail', 'landmark_craft', 'campus_flora', 'night_campus', 'weather_life', 'campus_transit', 'interior_life', 'campus_monuments',
  'road_craft', 'skyline_craft', 'campus_festival', 'campus_living_fx', 'science_beophu_craft',
];
/** Waves 12 to 14. The terraces have the meshes of their system. The three others come with modules of their own, so their parts are examples. */
const LATEST_PARTS = {
  campus_terraces: ['study_table', 'bicycle_rack', 'bicycle', 'recycling', 'pergola'],
  anam_food_stalls: ['cart', 'awning', 'lanterns'],
  anam_speed_traps: ['gate', 'arch', 'camera'],
  anam_parked_fleet: ['sedan', 'van', 'scooter'],
} as const;
type Latest = keyof typeof LATEST_PARTS;
const LATEST = Object.keys(LATEST_PARTS) as Latest[], LATEST_WHOLE = ['campus_terraces', 'anam_food_stalls', 'anam_speed_traps'] as const;
/** Waves 14 to 16, by the names that were agreed for their groups, and those of them that are only shown whole. */
const NEWEST = [
  'anam_alley_craft', 'campus_viewpoints', 'campus_clocks', 'campus_quiz', 'campus_shuttle_travel', 'anam_subway_craft', 'campus_club_fair', 'campus_cat_shelters', 'campus_photo_frames', 'ku_college_monoliths', 'ku_campus_wayfinding', 'ku_ceremonial_flags', 'anam_bus_shelters', 'anam_cafe_patios', 'campus_bike_stations', 'ku_signature_props', 'anam_v4_props_b2', 'ku_plaza_props_b4', 'ku_campus_props_b5', 'ku_campus_props_b8', 'ku_campus_props_b9', 'ku_hero_props', 'ku_campus_props_b7', 'ku_campus_props_b6', 'ku_campus_props_b11', 'ku_campus_props_b10', 'ku_campus_props_b14', 'campus_history_walk', 'campus_busking', 'campus_hidden_tigers', 'campus_lost_and_found', 'campus_art_sculptures', 'ku_campus_pavilions', 'campus_sports_craft', 'anam_drift_zones', 'anam_stunt_jumps', 'anam_street_circuits', 'anam_night_lanterns', 'anam_alley_string_lights', 'anam_street_banners', 'anam_street_murals', 'anam_smart_crosswalks', 'anam_rooftop_signs', 'anam_taxi_dispatch', 'campus_autumn_carpet', 'campus_poster_pillars', 'ku_night_facade_uplights'
];
const NEWEST_WHOLE = ['ku_campus_props_b11', 'ku_campus_props_b10', 'ku_campus_props_b14', 'anam_smart_crosswalks', 'campus_viewpoints', 'campus_clocks', 'anam_subway_craft', 'campus_club_fair', 'campus_cat_shelters', 'campus_photo_frames', 'ku_college_monoliths', 'ku_campus_wayfinding', 'ku_ceremonial_flags', 'campus_poster_pillars', 'anam_bus_shelters', 'anam_cafe_patios', 'campus_bike_stations', 'campus_history_walk', 'campus_busking', 'campus_hidden_tigers', 'campus_lost_and_found', 'campus_art_sculptures', 'ku_campus_pavilions', 'campus_sports_craft', 'anam_drift_zones', 'anam_stunt_jumps', 'anam_street_circuits', 'anam_night_lanterns', 'anam_alley_string_lights', 'anam_street_banners', 'anam_rooftop_signs', 'ku_night_facade_uplights'];
const IDLE = { hidden: false, spentMs: 1, budgetMs: DETAIL_WARMUP_BUDGET_MS, busy: false };
const COVERED = { hidden: true, spentMs: 0 };
/** A frame of a computer that is never within the budget. */
const SLOW = { ...IDLE, spentMs: 12 };

function mesh(name: string, parent: Object3D): Mesh { const m = new Mesh(); m.name = name; parent.add(m); return m; }
function group(name: string, parent: Object3D): Group { const g = new Group(); g.name = name; parent.add(g); return g; }
/** A stand-in for the group of a module, with a mesh for each of its parts. */
function stage(scene: Scene, name: Name) { const root = group(name, scene); return { root, parts: PARTS[name].map((p) => mesh(name + '.' + p, root)) }; }
const full = (name: Name): string[] => PARTS[name].map((p) => name + '.' + p);
const fullLatest = (name: Latest): string[] => LATEST_PARTS[name].map((p) => name + '.' + p);
function stageLatest(scene: Scene, name: Latest) { const root = group(name, scene); return { root, parts: fullLatest(name).map((n) => mesh(n, root)) }; }

/** A warm-up whose shaders are ready when the test says so. frame() returns what the player sees: Shaders keeps the rehearsing mesh out of the picture. */
function warmer() {
  const state = { ready: true, begun: [] as string[][], drawn: [] as string[] };
  const warmup = new DetailWarmup((meshes) => { state.begun.push(meshes.map((m) => m.name)); return { ready: () => state.ready, end() {} }; });
  const frame = (scene: Scene, opts: Parameters<DetailWarmup['before']>[1] = IDLE): string[] => {
    warmup.before(scene, opts); state.drawn = []; const seen: string[] = [];
    scene.traverseVisible((o) => { if (!(o as Mesh).isMesh) return; state.drawn.push(o.name); if (o !== warmup.current && (o as InstancedMesh).count !== 0) seen.push(o.name); });
    warmup.after(); return seen;
  };
  return { state, warmup, frame };
}

const FLAT = {
  areas: [], terrain: { x0: 0, z0: 0, step: 1 }, buildingAt: () => null, terrainHeight: () => 0, ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 } }),
} as unknown as WorldQuery;
function services(world: WorldQuery = FLAT): Services {
  const environment = { night: 0, rain: 0, wetness: 0, weather: 'clear', clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 } };
  return {
    world, environment, scene: new Scene(), camera: new PerspectiveCamera(), quality: { current: { propDensity: 1 } }, entities: { playerId: 1, get: () => null }, hud: { screen: 'title' },
  } as unknown as Services;
}
/** The real systems, each of which puts its group into the scene by itself. */
const SYSTEMS: Record<Name, (s: Services) => { readonly root: Group; dispose(): void }> = {
  anam_signage_craft: (s) => new AnamSignageSystem(s), campus_skies: (s) => new CampusSkiesSystem(s), campus_boards: (s) => new CampusBoardsSystem(s),
  water_craft: (s) => new WaterCraftSystem(s), drift_fx: (s) => new DriftFxSystem(s),
};

// ---- names

test('the five Wave 11-12 groups wait under the names their modules really use', () => {
  assert.deepEqual([SIGNAGE, SKIES, NOTICES, WATER, DRIFT], NEW);
  assert.deepEqual([BLADES.length, BOARDS.length, BOARD_SITES.length], [32, 15, 8]);
  for (const name of [SIGNAGE, SKIES, NOTICES, WATER, DRIFT]) {
    const scene = new Scene(), root = group(name, scene), part = mesh('any name', group('holder', root));
    assert.equal(isDeferredDetailRoot(root), true, name); assert.equal(isDeferredDetailMesh(root, part), true, name); assert.equal(isDeferredDetailMesh(root, root), false, name);
    assert.deepEqual(collectDeferredDetailMeshes(scene).map((o) => o.uuid), [part.uuid], name);
  }
});

test('of all names that modules in src/places give themselves, exactly the registered ones wait', () => {
  const places = new URL('../../src/places/', import.meta.url), found = new Set<string>();
  for (const dir of readdirSync(places, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    for (const f of readdirSync(new URL(dir.name + '/', places))) {
      const name = f.endsWith('.ts') ? /export const MODULE_NAME = '([^']+)'/.exec(readFileSync(new URL(dir.name + '/' + f, places), 'utf8'))?.[1] : undefined;
      if (name) found.add(name);
    }
  }
  // landmark_craft writes its name down without a constant.
  const waiting = [...found].filter((name) => { const g = new Group(); g.name = name; return isDeferredDetailRoot(g); });
  // Some groups were registered before their modules, so they count from the day these are there.
  assert.ok(found.has(TERRACES));
  assert.deepEqual(waiting.sort(), [...EARLIER.filter((n) => n !== 'landmark_craft'), ...NEW, ...[...LATEST, ...NEWEST].filter((n) => found.has(n))].sort());
});

for (const name of NEW) test('the real ' + name + ' puts one group at the origin, and all of its meshes wait', () => {
  const s = services(), system = SYSTEMS[name](s), root = s.scene.children.find((o) => o.name === name);
  assert.ok(root === system.root, 'the group itself is a child of the scene'); assert.equal(root.position.lengthSq(), 0);
  assert.deepEqual(collectDeferredDetailMeshes(s.scene).map((o) => o.name), full(name));
  system.dispose();
});

// ---- behind the curtain and after it

test('behind the curtain the new groups are hidden and nothing of them is warmed', () => {
  const scene = new Scene(), parts = NEW.flatMap((n) => stage(scene, n).parts), city = mesh('wall', group('city', scene)), { state, warmup, frame } = warmer();
  for (let i = 0; i < DETAIL_WARMUP_QUIET * 3; i++) assert.deepEqual(frame(scene, COVERED), ['wall']);
  assert.equal(state.begun.length, 0); assert.equal(warmup.pending, parts.length); for (const m of parts) assert.equal(m.visible, true, m.name + ' is as its owner left it');
  const hidden = deferFarObjects(scene, { x: 0, z: 0 }, STARTUP_NEAR_RADIUS);
  assert.deepEqual(hidden.map((o) => o.name), parts.map((o) => o.name), 'the start-up frames leave them out as well'); assert.equal(city.visible, true);
});

test('after the title the new groups are warmed one mesh per frame', () => {
  const scene = new Scene(), parts = NEW.flatMap((n) => stage(scene, n).parts), { state, warmup, frame } = warmer(); frame(scene, COVERED);
  for (let i = 1; i <= parts.length; i++) { frame(scene); assert.equal(state.begun.length, i); assert.equal(state.begun.at(-1)!.length, 1); }
  assert.deepEqual(frame(scene), parts.map((m) => m.name)); assert.equal(warmup.pending, 0); assert.deepEqual(state.begun.flat(), parts.map((m) => m.name), 'each of them once');
});

test('signs, birds and tyre smoke do not wait for the rest of their group', () => {
  for (const name of NEW.filter((n) => !(WHOLE as readonly string[]).includes(n))) {
    const scene = new Scene(), { parts } = stage(scene, name), { warmup, frame } = warmer();
    parts.forEach((_, i) => { frame(scene); assert.deepEqual(parts.map((m) => warmup.isActivated(m)), parts.map((_m, k) => k < i), name); });
  }
});

// ---- shown whole

test('boards and waterfalls appear in one frame, once their last mesh is warm', () => {
  for (const name of WHOLE) {
    const scene = new Scene(), { parts } = stage(scene, name), { state, warmup, frame } = warmer();
    for (let i = 0; i < parts.length; i++) { assert.deepEqual(frame(scene), [], name + ' ' + i); assert.ok(parts.every((m) => !warmup.isActivated(m)), name); assert.equal(warmup.pending, parts.length); }
    assert.deepEqual(state.begun, full(name).map((n) => [n]), 'still one at a time');
    // The last shader takes its time. Everything else is warm and keeps waiting for it.
    state.ready = false; for (let i = 0; i < 20; i++) assert.deepEqual(frame(scene), [], name);
    state.ready = true; assert.deepEqual(frame(scene), full(name)); assert.ok(parts.every((m) => warmup.isActivated(m)), name); assert.equal(warmup.pending, 0);
  }
});

test('boards do not wait for waterfalls, and neither waits for a part its owner does not show', () => {
  const scene = new Scene(), boards = stage(scene, 'campus_boards'), water = stage(scene, 'water_craft'), { state, frame } = warmer();
  // A pond has a rim and a surface but no falls and no spray.
  water.parts[2]!.visible = water.parts[3]!.visible = false;
  for (let i = 0; i < 4; i++) assert.deepEqual(frame(scene), []); assert.deepEqual(frame(scene), full('campus_boards')); frame(scene);
  assert.deepEqual(frame(scene), [...full('campus_boards'), 'water_craft.stone', 'water_craft.surface']); assert.equal(state.begun.length, 6); assert.equal(boards.root.visible, true);
});

test('who walks away from a board and comes back never finds sheets without the frame', () => {
  for (const name of WHOLE) {
    const scene = new Scene(), { root, parts } = stage(scene, name), { state, warmup, frame } = warmer(), first = full(name)[0]!;
    // The player leaves while the frame is being warmed, so it goes to the end of the line. Out of sight the others are warmed before it.
    state.ready = false; frame(scene); assert.equal(warmup.current?.name, first); root.visible = false; state.ready = true;
    while (state.begun.length < parts.length) { frame(scene); assert.ok(state.begun.length <= parts.length); }
    assert.equal(state.begun.flat().includes(first) && state.begun.at(-1)![0] !== first, true, 'the frame is the last one left');
    // A new street arrives: the last sheet gets warm, and nothing begins after it.
    frame(scene, { ...IDLE, busy: true }); assert.equal(warmup.active, false);
    root.visible = true; state.ready = false; for (let i = 0; i < 10; i++) assert.deepEqual(frame(scene), [], name); assert.equal(warmup.current?.name, first);
    state.ready = true; assert.deepEqual(frame(scene), full(name)); assert.equal(warmup.pending, 0);
  }
});

test('boards warmed out of sight are there at once when the player reaches them', () => {
  const scene = new Scene(), { root, parts } = stage(scene, 'campus_boards'), { state, warmup, frame } = warmer(); root.visible = false;
  for (let i = 0; i <= DETAIL_WARMUP_QUIET + parts.length; i++) assert.deepEqual(frame(scene), []);
  assert.equal(warmup.pending, 0); assert.equal(root.visible, false); root.visible = true; assert.deepEqual(frame(scene), full('campus_boards')); assert.equal(state.begun.length, parts.length);
});

// ---- hidden and empty at first

test('tyre smoke and skid marks are warmed in quiet frames although they are hidden and empty, so the first skid draws at once', () => {
  const s = services(), system = new DriftFxSystem(s), { state, warmup, frame } = warmer(), batches = [system.marks.mesh, system.smoke.mesh], city = mesh('wall', group('city', s.scene));
  const untouched = (): void => { assert.deepEqual([system.root.visible, ...batches.map((m) => m.visible), ...batches.map((m) => m.count)], [false, false, false, 0, 0]); };
  untouched(); for (let i = 0; i < DETAIL_WARMUP_QUIET; i++) assert.deepEqual(frame(s.scene), ['wall']); assert.equal(state.begun.length, 0, 'only after a while without anything to see');
  // three.js has to come across the mesh, otherwise its shader is never asked for. Only one of the two is uncovered at a time.
  assert.deepEqual(frame(s.scene), ['wall']); assert.deepEqual(state.drawn, ['drift_fx.skid_marks', 'wall']); untouched();
  assert.deepEqual(frame(s.scene), ['wall']); assert.deepEqual(state.drawn, ['drift_fx.smoke', 'wall']); untouched();
  assert.deepEqual(frame(s.scene), ['wall']); assert.deepEqual(state.drawn, ['wall']); assert.equal(warmup.pending, 0); for (const m of batches) assert.equal(warmup.isActivated(m), true, m.name);
  system.smoke.push(new Matrix4(), 0, 0, 0, 1); system.smoke.end(); system.root.visible = true;
  assert.deepEqual(frame(s.scene), ['drift_fx.smoke', 'wall']); assert.equal(state.begun.length, 2, 'nothing is warmed again'); assert.equal(city.visible, true); system.dispose();
});

test('a skid before the quiet frames goes first in line and is not seen until it is warm', () => {
  const s = services(), system = new DriftFxSystem(s), { state, warmup, frame } = warmer(); stage(s.scene, 'campus_boards').root.visible = false; frame(s.scene);
  system.smoke.push(new Matrix4(), 0, 0, 0, 1); system.smoke.end(); system.root.visible = true; state.ready = false;
  assert.deepEqual(frame(s.scene), []); assert.deepEqual(state.begun, [['drift_fx.smoke']]); state.ready = true; assert.deepEqual(frame(s.scene), ['drift_fx.smoke']); assert.equal(warmup.isActivated(system.marks.mesh), false); system.dispose();
});

test('a covered picture does not count as quiet, and hidden smoke is not warmed behind it', () => {
  const s = services(), system = new DriftFxSystem(s), { state, frame } = warmer();
  for (let i = 0; i < DETAIL_WARMUP_QUIET * 4; i++) frame(s.scene, COVERED); assert.equal(state.begun.length, 0);
  for (let i = 0; i < DETAIL_WARMUP_QUIET; i++) frame(s.scene); assert.equal(state.begun.length, 0); frame(s.scene); assert.deepEqual(state.begun, [['drift_fx.skid_marks']]); system.dispose();
});

// ---- terraces, food stalls, speed cameras and parked cars

test('the four Wave 12-14 groups wait with all of their meshes, however deep and whatever their names', () => {
  assert.equal(TERRACES, LATEST[0]); assert.deepEqual(LATEST, ['campus_terraces', 'anam_food_stalls', 'anam_speed_traps', 'anam_parked_fleet']);
  for (const name of LATEST) {
    const scene = new Scene(), root = group(name, scene), parts = [mesh('any name', root), mesh('', group('holder', group('row', root)))];
    assert.equal(isDeferredDetailRoot(root), true, name); for (const m of parts) assert.equal(isDeferredDetailMesh(root, m), true, name); assert.equal(isDeferredDetailMesh(root, root), false, name);
    assert.deepEqual(collectDeferredDetailMeshes(scene).map((o) => o.uuid), parts.map((o) => o.uuid), name);
  }
});

test('the Wave 12-14 groups stay hidden behind the curtain and are warmed one mesh per frame after it', () => {
  const scene = new Scene(), parts = LATEST.flatMap((n) => stageLatest(scene, n).parts), all = parts.map((m) => m.name); mesh('wall', group('city', scene)); const { state, warmup, frame } = warmer();
  for (let i = 0; i < DETAIL_WARMUP_QUIET * 3; i++) assert.deepEqual(frame(scene, COVERED), ['wall']);
  assert.equal(state.begun.length, 0); assert.equal(warmup.pending, parts.length); for (const m of parts) assert.equal(m.visible, true, m.name + ' is as its owner left it');
  const hidden = deferFarObjects(scene, { x: 0, z: 0 }, STARTUP_NEAR_RADIUS); assert.deepEqual(hidden.map((o) => o.name), all); for (const o of hidden) o.visible = true;
  for (let i = 1; i <= parts.length; i++) { frame(scene); assert.equal(state.begun.length, i); assert.equal(state.begun.at(-1)!.length, 1); }
  assert.deepEqual(frame(scene), [...all, 'wall']); assert.equal(warmup.pending, 0); assert.deepEqual(state.begun.flat(), all, 'each of them once');
  // A frame without time left, or one with more urgent work, begins nothing.
  const later = new Scene(), slow = warmer(); stageLatest(later, 'anam_food_stalls'); for (const opts of [{ ...IDLE, spentMs: DETAIL_WARMUP_BUDGET_MS }, { ...IDLE, busy: true }]) { assert.deepEqual(slow.frame(later, opts), []); assert.equal(slow.state.begun.length, 0); }
});

test('terraces, food stalls and speed cameras are never seen in halves', () => {
  for (const name of LATEST_WHOLE) {
    const scene = new Scene(), { parts } = stageLatest(scene, name), { state, warmup, frame } = warmer();
    for (let i = 0; i < parts.length; i++) { assert.deepEqual(frame(scene), [], name + ' ' + i); assert.ok(parts.every((m) => !warmup.isActivated(m)), name); assert.equal(warmup.pending, parts.length); }
    assert.deepEqual(state.begun, fullLatest(name).map((n) => [n]), 'still one at a time');
    state.ready = false; for (let i = 0; i < 20; i++) assert.deepEqual(frame(scene), [], name);
    state.ready = true; assert.deepEqual(frame(scene), fullLatest(name)); assert.ok(parts.every((m) => warmup.isActivated(m)), name); assert.equal(warmup.pending, 0);
  }
});

test('every parked car appears as soon as it is warm, and no group waits for another', () => {
  const scene = new Scene(), fleet = stageLatest(scene, 'anam_parked_fleet'), stalls = stageLatest(scene, 'anam_food_stalls'), traps = stageLatest(scene, 'anam_speed_traps'), { warmup, frame } = warmer(), cars = fullLatest('anam_parked_fleet');
  fleet.parts.forEach((_, i) => { assert.deepEqual(frame(scene), cars.slice(0, i)); });
  for (let i = 0; i < stalls.parts.length; i++) assert.deepEqual(frame(scene), cars);
  for (let i = 0; i < traps.parts.length; i++) assert.deepEqual(frame(scene), [...cars, ...fullLatest('anam_food_stalls')]);
  assert.deepEqual(frame(scene), [...cars, ...fullLatest('anam_food_stalls'), ...fullLatest('anam_speed_traps')]); assert.equal(warmup.pending, 0);
});

test('the real terraces put one group at the origin and appear at once, without waiting for props that are far away', () => {
  const s = services(), at = TERRACE_SITES.find((q) => q.kind === 'study_table')!; s.camera.position.set(at.x, 2, at.z);
  const system = new CampusTerracesSystem(s), { state, warmup, frame } = warmer(), root = s.scene.children.find((o) => o.name === TERRACES);
  assert.ok(root === system.root, 'the group itself is a child of the scene'); assert.equal(root.position.lengthSq(), 0);
  assert.deepEqual(collectDeferredDetailMeshes(s.scene).map((o) => o.name), fullLatest('campus_terraces'));
  system.updateCulling(); const near = system.meshes.filter((m) => m.visible).map((m) => m.name); assert.ok(near.includes('campus_terraces.study_table'));
  for (let i = 0; i < 5; i++) assert.deepEqual(frame(s.scene, COVERED), []); assert.equal(state.begun.length, 0);
  for (let i = 0; i < near.length; i++) assert.deepEqual(frame(s.scene), []); assert.deepEqual(frame(s.scene), near); assert.deepEqual(state.begun, near.map((n) => [n]));
  for (let i = 0; i < DETAIL_WARMUP_QUIET + 10; i++) assert.deepEqual(frame(s.scene), near); assert.equal(warmup.pending, 0, 'the props far away are ready as well');
  system.dispose(); assert.equal(collectDeferredDetailMeshes(s.scene).length, 0);
});

test('the Wave 12-14 names take nothing along that has to be there from the start', () => {
  const scene = new Scene(), keep = ['city', 'player', 'actors', 'traffic', 'crowd', 'lights'].map((n) => mesh(n + ' mesh', group(n, scene)));
  keep.push(mesh('landmark_craft subway_glass', group('landmark_craft', scene)), mesh('campus_monuments.418_granite', group('campus_monuments', scene)));
  const lg = group('posco_lib.lg_posco.lod0', scene); lg.position.set(83.3, 0, -206.8); keep.push(mesh('lg', lg));
  const late = LATEST.flatMap((n) => stageLatest(scene, n).parts.map((m) => m.name)), { frame } = warmer(), always = keep.map((m) => m.name);
  assert.deepEqual(collectDeferredDetailMeshes(scene).map((m) => m.name), late); assert.deepEqual(frame(scene, COVERED), always);
  for (let i = 0; i <= late.length; i++) { const seen = frame(scene); for (const n of always) assert.ok(seen.includes(n), n); }
  for (const name of ['campus_terrace', 'campus_terraces_2', 'food_stalls', 'anam_food_stall', 'speed_traps', 'anam_speed_trap', 'parked_fleet', 'anam_parked_fleet_2', 'anamcar', 'mission_beacons', 'world_impacts']) {
    const g = new Group(); g.name = name; assert.equal(isDeferredDetailRoot(g), false, name); assert.equal(isDeferredDetailMesh(g, mesh('shop plaza lantern', g)), false, name);
  }
});

// ---- everything else

test('the 13 earlier groups still wait, and what has to be there from the start still does not', () => {
  assert.equal(EARLIER.length, 13);
  for (const name of EARLIER) { const root = new Group(); root.name = name; assert.equal(isDeferredDetailRoot(root), true, name); assert.equal(isDeferredDetailMesh(root, mesh(name + ' plaza lantern', root)), true, name); }
  const scene = new Scene(), keep = ['city', 'player', 'actors', 'traffic', 'crowd', 'lights'].map((n) => mesh(n + ' mesh', group(n, scene)));
  keep.push(mesh('landmark_craft subway_glass', group('landmark_craft', scene)), mesh('campus_monuments.418_granite', group('campus_monuments', scene)));
  const lg = group('posco_lib.lg_posco.lod0', scene); lg.position.set(83.3, 0, -206.8); keep.push(mesh('lg', lg));
  const late = NEW.flatMap((n) => stage(scene, n).parts.map((m) => m.name)), { frame } = warmer(), always = keep.map((m) => m.name);
  assert.deepEqual(collectDeferredDetailMeshes(scene).map((m) => m.name), late); assert.deepEqual(frame(scene, COVERED), always);
  for (let i = 0; i <= late.length; i++) { const seen = frame(scene); for (const n of always) assert.ok(seen.includes(n), n); }
  for (const name of ['campus_board', 'campus_skies_2', 'water', 'drift', 'anam_signage', 'anam_atmosphere']) { const g = new Group(); g.name = name; assert.equal(isDeferredDetailRoot(g), false, name); }
});

test('background warming of hidden cars leaves the new groups to DetailWarmup', () => {
  const scene = new Scene(), begun: string[] = [], ahead = new Ahead((l) => { begun.push(...l.map((m) => m.name)); return { ready: () => true, end() {} }; });
  for (const n of NEW) stage(scene, n).root.visible = false; mesh('bus', group('traffic', scene)).visible = false;
  for (let i = 0; i < 40; i++) { ahead.before(scene, { spentMs: 0, budgetMs: IDLE_BUDGET_MS }); ahead.after(); } assert.deepEqual(begun, ['bus']);
});

test('with the real map, the finished Wave 11-12 systems stay hidden at first and are all warm soon after the title', (t) => {
  const at = (f: string): URL => new URL('../../public/data/' + f, import.meta.url); if (!existsSync(at('world.json')) || !existsSync(at('nav.bin'))) { t.skip('public/data is not there'); return; }
  const nav = readFileSync(at('nav.bin')), world = createWorld(JSON.parse(readFileSync(at('world.json'), 'utf8')) as WorldFile, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer);
  const s = services(world), falls = WATER_SITES.find((q) => q.id === '786081237')!; s.camera.position.set(falls.x, world.terrainHeight(falls.x, falls.z) + 2, falls.z);
  const made = NEW.map((n) => SYSTEMS[n](s)), all = NEW.flatMap(full), { state, warmup, frame } = warmer();
  const water = made[NEW.indexOf('water_craft')] as WaterCraftSystem; assert.ok(water.meshes.stone.visible && water.meshes.surface.visible, 'the camera stands at the water');
  for (let i = 0; i < 10; i++) assert.deepEqual(frame(s.scene, COVERED), []); assert.deepEqual(collectDeferredDetailMeshes(s.scene).map((m) => m.name), all);
  let last = 0; for (let i = 0; warmup.pending > 0; i++) {
    assert.ok(i < DETAIL_WARMUP_QUIET + all.length * 2, 'still waiting: ' + warmup.pending); const wet = frame(s.scene).filter((n) => n.startsWith('water_craft.')).length;
    assert.ok(wet === 0 || wet === water.stats.visibleDrawCalls, 'all of the water or none of it'); assert.ok(state.begun.length - last <= 1); last = state.begun.length;
  }
  assert.deepEqual(state.begun.flat().sort(), [...all].sort()); for (const m of made) m.dispose(); assert.equal(collectDeferredDetailMeshes(s.scene).length, 0);
});

// ---- clones of a warm mesh

/** The real module with two models of one mesh each, as in the files of the game. The camera stands beside the given spot. */
async function parkedFleet(at = 'taxi_04') {
  const s = services(), site = FLEET_SITES.find((q) => q.id === at)!; assert.ok(site, at); s.camera.position.set(site.x + 4, 2, site.z + 4);
  const model = (name: string): { scene: Group } => { const scene = new Group(), m = new Mesh(new BufferGeometry(), new MeshStandardMaterial()); m.name = name; scene.add(m); return { scene }; };
  const files = new Map([[VEHICLES.taxi.asset as string, model('ku_seoul_taxi')], [VEHICLES.scooter.asset as string, model('ku_delivery_scooter')]]);
  (s as { assets: unknown }).assets = { has: (id: string) => files.has(id), load: async (id: string) => files.get(id), release() {} };
  const system = new ParkedFleetSystem(s); await system.load(); return { scene: s.scene, system, cars: collectDeferredDetailMeshes(s.scene) as Mesh[] };
}

test('two rehearsals are enough for all eleven parked cars, also for those too far away to be drawn', async () => {
  const { scene, system, cars } = await parkedFleet(), { state, warmup, frame } = warmer();
  assert.equal(cars.length, 11); assert.deepEqual(['taxi', 'scooter'].map((n) => cars.filter((m) => m.name.endsWith(n)).length), [5, 6]);
  assert.ok(system.stats().visible > 0 && system.stats().visible < 11, 'some of them are hidden by their module');
  for (let i = 0; i < 10; i++) assert.deepEqual(frame(scene, COVERED), []); assert.equal(state.begun.length, 0);
  let frames = 0; while (warmup.pending > 0) { assert.ok(++frames <= (DETAIL_WARMUP_PATIENCE + 2) * 2 + DETAIL_WARMUP_QUIET, 'still waiting: ' + warmup.pending); frame(scene, SLOW); }
  assert.deepEqual(state.begun.map((l) => l.length), [1, 1]); assert.deepEqual(state.begun.flat().sort(), ['ku_delivery_scooter', 'ku_seoul_taxi']);
  for (const m of cars) assert.equal(warmup.isActivated(m), true, m.parent!.parent!.name); assert.equal(frame(scene, SLOW).length, system.stats().visible); system.dispose();
});

test('parked cars that arrive after all other details do not wait for the end of a long queue twice', async () => {
  const { scene, system, cars } = await parkedFleet(), first = new Scene(), g = group('campus_flora', first), { state, warmup, frame } = warmer(); for (let i = 0; i < 20; i++) mesh('plant ' + i, g);
  frame(first); const root = scene.children.find((o) => o.name === FLEET)!; first.add(root);
  while (warmup.pending > 0) { assert.ok(state.begun.length <= 22); frame(first); } assert.equal(state.begun.length, 22); assert.ok(cars.every((m) => warmup.isActivated(m))); system.dispose();
});

test('behind the curtain a clone of a warm mesh stays hidden, and it is shown once the curtain is open', () => {
  const scene = new Scene(), root = group(FLEET, scene), car = mesh('car', root), { state, warmup, frame } = warmer(); frame(scene); assert.deepEqual(frame(scene), ['car']);
  const early = car.clone(), whole = group('campus_clocks', scene); early.name = 'early'; root.add(early); const dial = car.clone(); dial.name = 'dial'; whole.add(dial);
  for (let i = 0; i < 40; i++) { assert.deepEqual(frame(scene, COVERED), ['car']); assert.equal(warmup.isActivated(early), false); assert.equal(warmup.isActivated(dial), false); assert.equal(early.visible, true, 'as its owner left it'); }
  assert.equal(warmup.pending, 2); assert.deepEqual(frame(scene), ['car', 'early', 'dial']); assert.equal(state.begun.length, 1);
  // The same while there is no time left or something more urgent goes on: nothing is compiled for it.
  for (const opts of [SLOW, { ...IDLE, busy: true }]) { const late = car.clone(); root.add(late); frame(scene, opts); assert.equal(warmup.isActivated(late), true); } assert.equal(state.begun.length, 1);
});

test('a clone in a thing that is shown whole waits for the rest of it', () => {
  const scene = new Scene(), first = mesh('bracket', group(FLEET, scene)), root = group('campus_clocks', scene), hand = first.clone(), dial = mesh('dial', root); hand.name = 'hand'; root.add(hand);
  const { state, warmup, frame } = warmer(); frame(scene); assert.deepEqual(frame(scene), ['bracket']); assert.equal(warmup.isActivated(hand), false); assert.equal(warmup.current, dial);
  assert.deepEqual(frame(scene), ['bracket', 'dial', 'hand']); assert.deepEqual(state.begun, [['bracket'], ['dial']]);
});

test('only the same geometry with the same materials in the same order counts as a clone, and only if three.js uses the same shaders', () => {
  const geometry = new BufferGeometry(), [a, b] = [new MeshStandardMaterial(), new MeshStandardMaterial()], scene = new Scene(), root = group(FLEET, scene), { state, warmup, frame } = warmer();
  const add = (name: string, m: Mesh): Mesh => { m.name = name; root.add(m); return m; }, owned = [a, b], first = add('first', new Mesh(geometry, owned));
  frame(scene); frame(scene); assert.equal(warmup.isActivated(first), true); const same = add('same', new Mesh(geometry, [a, b])); frame(scene); assert.equal(warmup.isActivated(same), true); assert.equal(state.begun.length, 1);
  const shaded = new Mesh(geometry, [a, b]); shaded.receiveShadow = true;
  const others = [new Mesh(geometry, [b, a]), new Mesh(geometry, [a]), new Mesh(geometry, a), new Mesh(new BufferGeometry(), [a, b]), shaded, new InstancedMesh(geometry, [a, b], 2)]; others.forEach((m, i) => add('other ' + i, m));
  for (let i = 0; i <= others.length; i++) frame(scene); assert.deepEqual(state.begun.flat(), ['first', ...others.map((m) => m.name)]); assert.ok(others.every((m) => warmup.isActivated(m)));
  // The owner of the first mesh may change its list of materials afterwards.
  owned[0] = b; const swapped = add('swapped', new Mesh(geometry, [b, b])); frame(scene); assert.equal(warmup.isActivated(swapped), false); assert.deepEqual(state.begun.at(-1), ['swapped']);
});

// ---- Waves 14 to 16

test('the Wave 14-20 groups wait behind the curtain, and those made of parts are shown whole', () => {
  assert.equal(NEWEST.length, 47); assert.deepEqual([ALLEY, VIEWS, CLOCKS, QUIZ], NEWEST.slice(0, 4));
  for (const name of [...NEWEST, 'campus_shuttle_travel.rings', 'anam_delivery_express']) {
    const scene = new Scene(), root = group(name, scene), parts = ['a', 'b', 'c'].map((n) => mesh(name + '.' + n, root)), all = parts.map((m) => m.name), { state, warmup, frame } = warmer(), whole = NEWEST_WHOLE.includes(name);
    assert.equal(isDeferredDetailRoot(root), true, name); assert.deepEqual(collectDeferredDetailMeshes(scene).map((o) => o.name), all, name);
    for (let i = 0; i < 5; i++) assert.deepEqual(frame(scene, COVERED), [], name); assert.equal(state.begun.length, 0);
    for (let i = 0; i < parts.length; i++) assert.deepEqual(frame(scene), whole ? [] : all.slice(0, i), name + ' ' + i);
    assert.deepEqual(frame(scene), all, name); assert.equal(warmup.pending, 0); assert.deepEqual(state.begun, all.map((n) => [n]), 'still one at a time');
  }
});

test('the Wave 14-16 modules that are in the game put their meshes below exactly these names, at the origin', () => {
  const make: [string, (s: Services) => { readonly root: Group; dispose(): void }][] = [
    [ALLEY, (s) => new AnamAlleySystem(s)], [VIEWS, (s) => new ViewpointsSystem(s)], [CLOCKS, (s) => new CampusClocksSystem(s)], [QUIZ, (s) => new QuizMarkers(s)], ['campus_shuttle_travel.rings', (s) => new StopRings(s)],
  ];
  for (const [name, build] of make) {
    const s = services(), system = build(s), root = s.scene.children.find((o) => o.name === name); assert.ok(root === system.root, name); let meshes = 0; root.traverse((o) => { if ((o as Mesh).isMesh) meshes++; });
    assert.ok(meshes > 0, name); assert.equal(collectDeferredDetailMeshes(s.scene).length, meshes, name); system.dispose();
  }
});

// ---- what a frame costs

test('new meshes are found in the very next frame, wherever they are added, while an unchanged scene is not searched', () => {
  const scene = new Scene(), root = group(FLEET, scene), row = group('row', root), inner = group('inner', row); mesh('first', inner); mesh('wall', group('city', scene)); const { warmup, frame } = warmer(); let searched = 0;
  const walk = root.traverse.bind(root); root.traverse = (f) => { searched++; walk(f); }; frame(scene, COVERED); assert.equal(searched, 1);
  for (let i = 0; i < 20; i++) frame(scene, COVERED); assert.equal(searched, 1);
  const early = { ...IDLE, busy: true }; let waiting = warmup.pending;
  const found = (what: string, add: () => void): void => { add(); assert.deepEqual(frame(scene, early), ['wall'], what); assert.equal(warmup.pending, ++waiting, what); };
  found('in the group', () => { mesh('a', root); }); found('two groups further down', () => { mesh('b', inner); }); found('in a new group', () => { mesh('c', group('new', row)); });
  found('in the place of another one', () => { mesh('d', row); const e = row.children.at(-1)!; frame(scene, early); waiting++; row.remove(e); waiting--; mesh('e', row); });
  found('with a group of its own', () => { mesh('f', group('campus_flora', scene)); }); found('in a group that was empty', () => { const g = group('campus_quiz', scene); frame(scene, early); mesh('g', g); });
  // A group that gets its name or its place later on is found by the regular search.
  const late = group('unnamed', scene); mesh('h', late); assert.deepEqual(frame(scene, early), ['wall', 'h']); late.name = 'campus_boards'; for (let i = 0; i < 30; i++) frame(scene, early); assert.deepEqual(frame(scene, early), ['wall']); assert.equal(warmup.pending, waiting + 1);
});

test('before() and after() leave everything as the owners had it, thousands of times, and keep nothing of a frame', () => {
  const scene = new Scene(), g = group('campus_flora', scene), night = group('night_campus', scene), parts = Array.from({ length: 30 }, (_, i) => mesh('m' + i, i % 3 ? g : night)); night.visible = false; parts.forEach((m, i) => { m.visible = i % 5 !== 0; m.frustumCulled = i % 2 === 0; });
  const flags = (): boolean[] => [g.visible, night.visible, ...parts.flatMap((m) => [m.visible, m.frustumCulled])], owners = flags(), { state, warmup, frame } = warmer(), kept = warmup as unknown as { undoObj: (Object3D | null)[]; undoCount: number }; state.ready = false;
  for (let i = 0; i < 3000; i++) { frame(scene, i % 7 === 0 ? COVERED : SLOW); assert.deepEqual(flags(), owners); assert.equal(kept.undoCount, 0); }
  assert.ok(kept.undoObj.length <= parts.length + 2, 'no more places than flags that were ever changed in one frame'); assert.ok(kept.undoObj.every((o) => o === null), 'removed meshes can be freed'); assert.ok(state.begun.length > 0);
});

test('with the real shader queue a computer that is always over budget gets a hundred different details within 700 frames, one after the other', (t) => {
  let clock = 0; t.mock.method(performance, 'now', () => clock); const made = new Set<object>();
  const inside = { backend: { get: (p: object) => ({ pipeline: made.has(p) ? {} : undefined }), createRenderPipeline() {} }, _pipelines: { isReady: (o: Drawn) => made.has(o.pipeline), updateForRender(o: Drawn) { made.add(o.pipeline); } }, _geometries: { updateForRender() {} }, _nodes: { needsRefresh(o: Drawn) { if (!o._nodeBuilderState) { clock += 2; o._nodeBuilderState = {}; } return 2; }, updateBefore() {} } } as unknown as Inside;
  const shaders = new Shaders(inside, () => false), scene = new Scene(), roots = ['campus_flora', 'campus_boards', FLEET, 'campus_clocks'].map((n) => group(n, scene)), all = Array.from({ length: 100 }, (_, i) => mesh('m' + i, roots[i % 4]!));
  let begun = 0, frames = 0; const warmup = new DetailWarmup((l) => { begun += l.length; return shaders.rehearse(l); }), draws = new Map(all.map((m) => [m, { object: m, geometry: m.geometry, pipeline: {}, _nodeBuilderState: null } as Drawn])); shaders.budget = FIRST_DRAWS_MS; shaders.atOnce = NEW_AT_ONCE;
  while (warmup.pending > 0 || frames === 0) {
    assert.ok(++frames <= 700, 'still waiting: ' + warmup.pending); const before = begun; warmup.before(scene, SLOW); assert.ok(begun - before <= 1); let fresh = 0;
    for (const m of all) { if (!m.visible) continue; const o = draws.get(m)!; if (o._nodeBuilderState === null) fresh++; if (inside._nodes!.needsRefresh(o) === 2) inside._geometries!.updateForRender(o); inside._pipelines.updateForRender!(o); }
    warmup.after(); shaders.drawn(); assert.ok(fresh <= 1, 'one new shader in a frame at most');
  }
  t.diagnostic(frames + ' frames'); assert.equal(begun, 100); assert.ok(frames >= 100 * WARM_FRAMES, 'it does not rush either'); for (const m of all) assert.equal(warmup.isActivated(m), true, m.name);
});
