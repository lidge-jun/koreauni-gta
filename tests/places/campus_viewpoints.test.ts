/**
 * GameModule 'campus_viewpoints': places on the real map, the look in its budget, and the view with the real Game, player, camera and keys.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Quaternion, Scene, Texture, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardNodeMaterial } from 'three/webgpu';
import { DOG_SPECS, allHabitatSpots } from '../../src/actors/campus_animals/catalog.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/types.ts';
import { createCamera } from '../../src/app/camera.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createLoop } from '../../src/app/loop.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createPlayer } from '../../src/app/player.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import { onCue } from '../../src/audio/cues.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { EXTENT, beforeDoor, furnitureOf } from '../../src/city/props/furniture.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { campusCodexOf, createCampusCodex } from '../../src/gameplay/campus_codex/module.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { Game } from '../../src/gameplay/game.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { frameOf, inFrame } from '../../src/gameplay/sandbox/interiors.ts';
import { BOARDS, PLACES } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { load } from '../../src/gameplay/save.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as createPhysics } from '../../src/physics/module.ts';
import * as front from '../../src/places/anam_front_district/sites.ts';
import { BOARDS as MENU_STANDS } from '../../src/places/anam_signage_craft/sites.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import { site as mainGate } from '../../src/places/campus/generated/main_gate.ts';
import { HALF_W_M as BOARD_HALF_W, BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { CHEER_SPOT, CHEER_STAGE, GARLAND_SPANS } from '../../src/places/campus_festival/sites.ts';
import { FLORA_SITES } from '../../src/places/campus_flora/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { EXTENTS as TERRACE_EXTENTS, TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import * as chamsari from '../../src/places/chamsari_life/sites.ts';
import { createLandmark as hanaSci } from '../../src/places/hana_sci/place.ts';
import { SITES as HANA_SITES } from '../../src/places/hana_sci/sites.ts';
import { WorldClearanceIndex, orientedBoxSamplePoints } from '../../src/places/landmark_craft/clearance.ts';
import { createLandmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createHall } from '../../src/places/media_jeonggyeong/landmark.ts';
import { HALLS } from '../../src/places/media_jeonggyeong/module.ts';
import { site as centralLibrary } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as lgPosco } from '../../src/places/posco_lib/generated/lg_posco.ts';
import { createLandmark as poscoLib } from '../../src/places/posco_lib/landmark.ts';
import { buildLayout } from '../../src/places/road_craft/layout.ts';
import { TOTEM_ROWS } from '../../src/places/science_beophu_craft/placements.ts';
import { site as samsung } from '../../src/places/sk_samsung/generated/samsung_centennial.ts';
import { site as skFuture } from '../../src/places/sk_samsung/generated/sk_future.ts';
import { createLandmark as skSamsung } from '../../src/places/sk_samsung/landmark.ts';
import { STANDS as HEROES } from '../../src/places/tripo_heroes/sites.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import {
  ALL_SEEN,
  ATLAS_H,
  ATLAS_W,
  BACK_PROMPT,
  BLEND_IN_S,
  BLEND_OUT_S,
  CARD_CSS,
  CARD_KEYS,
  COMPLETE_REWARD_WON,
  COMPLETE_TITLE,
  CULL_DISTANCE_M,
  HALF_D_M,
  HALF_W_M,
  HEAL,
  LOOK_PROMPT,
  LOOK_RADIUS_M,
  MAX_DRAW_CALLS,
  MEDALLION_V_M,
  MIN_FIXTURE_CLEARANCE_M,
  MIN_ROAD_CLEARANCE_M,
  MIN_SPOT_CLEARANCE_M,
  MODULE_NAME,
  PAY_REASON,
  Panorama,
  SEEN_KEY,
  SWEEP_RAD,
  VIEW_COUNT,
  VIEW_S,
  VIEW_SITES,
  bearingOf,
  buildMedallion,
  buildPlates,
  buildStone,
  countSeen,
  createCampusViewpoints,
  createModule,
  createSignAtlas,
  nearestView,
  pointOf,
  seenMask,
  signTextOf,
  sweepAt,
  windOf,
} from '../../src/places/campus_viewpoints/index.ts';
import type { CampusViewpointsModule, ViewSite } from '../../src/places/campus_viewpoints/index.ts';
import { loadIndex, loadWorld } from '../city/helpers.ts';
import { file } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');
const contentFile = (n: string): unknown => JSON.parse(text('public/content/' + n + '.json'));
const world = loadWorld();
const city = loadIndex(world);
const index = new WorldClearanceIndex(world);
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const TICK = { tick: 1, dt: 1 / 60, timeS: 0 };
const FOLDER = 'src/places/campus_viewpoints/';

type Spot = readonly [x: number, z: number];
const at = pointOf;
/** Points every 20 cm or closer over the whole footprint. */
const filled = (s: ViewSite): Spot[] => {
  const n = Math.ceil((HALF_W_M * 2) / 0.2);
  const m = Math.ceil((HALF_D_M * 2) / 0.2);
  return Array.from({ length: (n + 1) * (m + 1) }, (_, i) => at(s, ((i % (n + 1)) / n * 2 - 1) * HALF_W_M, (Math.floor(i / (n + 1)) / m * 2 - 1) * HALF_D_M));
};
/** Distance from a point to the footprint of a viewpoint, 0 inside. */
function gapTo(s: ViewSite, x: number, z: number): number {
  const dx = x - s.x;
  const dz = z - s.z;
  const u = Math.abs(dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw));
  const v = Math.abs(dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw));
  return Math.hypot(Math.max(0, u - HALF_W_M), Math.max(0, v - HALF_D_M));
}
type P2 = readonly [number, number];
function segmentDistance(x: number, z: number, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const q = dx * dx + dz * dz;
  const t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / q)) : 0;
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}
function inRing(x: number, z: number, ring: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[j]!;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
const ringDistance = (x: number, z: number, ring: readonly P2[]): number =>
  inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity);

interface View {
  readonly services: Services;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly environment: { night: number };
  readonly physicsCalls: string[];
}
/** What the pictures need, without a Game. */
function view(x = VIEW_SITES[0]!.x, z = VIEW_SITES[0]!.z): View {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  camera.position.set(x, 20, z);
  const environment = { night: 0, wetness: 0, rain: 0, clockMinutes: 780, weather: 'clear', sunDirection: { x: 0.3, y: 0.8, z: 0.5 } };
  const physicsCalls: string[] = [];
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const entities = { playerId: 1, get: () => null };
  const assets = { has: () => false, all: () => [], load: () => Promise.reject(new Error('no files here')), release() {} };
  const quiet = new Proxy({}, { get: () => () => () => undefined });
  const save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  return { services: { world, scene, camera, environment, physics, entities, assets, save, events: quiet, input: quiet, hud: emptyHud(), random: () => () => 0.5 } as unknown as Services, scene, camera, environment, physicsCalls };
}
async function shown(v = view()): Promise<{ v: View; mod: CampusViewpointsModule }> {
  const mod = createCampusViewpoints(v.services, { headless: true });
  await mod.init();
  return { v, mod };
}

// ---- places

test('01. campus_viewpoints is a module of its own, draws into one group at the origin, and init() may run twice', async () => {
  const v = view();
  const mod = createModule(v.services);
  assert.equal(mod.name, 'campus_viewpoints');
  await mod.init();
  await mod.init();
  const groups = v.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(groups.length, 1);
  assert.equal(v.scene.children.length, 1);
  assert.deepEqual(groups[0]!.position.toArray(), [0, 0, 0]);
  assert.deepEqual(groups[0]!.rotation.toArray().slice(0, 3), [0, 0, 0]);
  mod.dispose();
});

test('02. five views, each with its own name, line and target', () => {
  assert.deepEqual(VIEW_SITES.map((s) => [s.index, s.name]), [
    [0, '본관·중앙광장 전망'], [1, '인촌기념관 언덕 전망'], [2, '애기능 동산 숲길 전망'], [3, '자연계·하나스퀘어 전망'], [4, '개운산·북악 방면 캠퍼스 전망'],
  ]);
  assert.equal(VIEW_COUNT, 5);
  assert.equal(new Set(VIEW_SITES.map((s) => s.id)).size, 5);
  assert.equal(new Set(VIEW_SITES.map((s) => s.line)).size, 5);
  for (const s of VIEW_SITES) {
    // The view goes to (-sin yaw, -cos yaw), like the camera of the game.
    const d = Math.hypot(s.lookTarget.x - s.x, s.lookTarget.z - s.z);
    assert.ok(d > 50, s.id);
    assert.ok(Math.hypot(s.x - Math.sin(s.yaw) * d - s.lookTarget.x, s.z - Math.cos(s.yaw) * d - s.lookTarget.z) < 1e-6, s.id);
  }
});

test('03. each view stands at the place it is named after, and nothing hides what it shows', () => {
  const area = (name: string) => file.areas.find((a) => a.name === name)!.ring as readonly P2[];
  const [plaza, inchon, grove, hana, ridge] = VIEW_SITES as [ViewSite, ViewSite, ViewSite, ViewSite, ViewSite];
  const dist = (s: ViewSite, x: number, z: number): number => Math.hypot(s.x - x, s.z - z);
  assert.ok(dist(plaza, mainGate.origin[0]!, mainGate.origin[2]!) < 60, 'at the lower end of 중앙광장');
  assert.ok(dist(inchon, -283, -154) < 95);
  assert.ok(ringDistance(grove.x, grove.z, area('애기능동산')) < 40, '애기능동산');
  assert.ok(ringDistance(hana.x, hana.z, area('Hana Square 광장')) < 20, '하나스퀘어');
  const y = (s: ViewSite): number => world.ground(s.x, s.z)!.y;
  assert.ok(y(ridge) > 60 && VIEW_SITES.every((s) => s === ridge || y(s) < y(ridge) - 40), 'the ridge lies high above the campus');
  assert.ok(y(inchon) > y(plaza) + 15, '언덕');
  // From the eye along the middle of the picture: the first wall belongs to the place on the sign.
  for (const [s, name] of [[plaza, '본관'], [inchon, '인촌기념관'], [hana, '하나스퀘어 유리건물']] as const) {
    const eye = y(s) + s.rise;
    const far = Math.hypot(s.lookTarget.x - s.x, s.lookTarget.z - s.z);
    let met: string | null = null;
    for (let d = 1; d < far + 30 && met === null; d += 0.5) {
      const [x, z] = at(s, 0, -d);
      const line = eye + ((s.lookTarget.y - eye) * d) / far;
      assert.ok(world.terrainHeight(x, z) < line, s.id + ' looks into the ground');
      const b = world.buildingAt(x, z);
      if (b && b.roofY > line) met = b.name ?? b.id;
    }
    assert.equal(met, name, s.id);
  }
  // No wall stands within 25 m anywhere in the sweep.
  for (const s of VIEW_SITES) for (let a = -45; a <= 45; a += 5) for (let d = 1; d < 25; d++) {
    const t = s.yaw + (a * Math.PI) / 180;
    assert.equal(world.buildingAt(s.x - Math.sin(t) * d, s.z - Math.cos(t) * d), null, s.id + ' at ' + a);
  }
});

test('04. every footprint stands on dry level ground outdoors, clear of buildings, stairs, doors, water and openings in the terrain', () => {
  const wet = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
  const taken = file.areas.filter((a) => ['pitch', 'track', 'parking', 'parking_space', 'bleachers', 'construction', 'sand', 'fitness_station'].includes(a.kind));
  assert.ok(wet.length > 5 && taken.length > 40 && file.holes.length > 9);
  for (const s of VIEW_SITES) {
    let [low, high] = [Infinity, -Infinity];
    for (const [x, z] of filled(s)) {
      assert.equal(world.buildingAt(x, z), null, s.id);
      const g = world.ground(x, z);
      assert.ok(g && Number.isFinite(g.y) && !['water', 'indoor', 'stairs', 'ice', 'asphalt'].includes(g.surface), s.id + ' on ' + g?.surface);
      [low, high] = [Math.min(low, g.y), Math.max(high, g.y)];
      assert.ok(!onSteps(city, x, z, 1) && !city.open(x, z), s.id + ' on stairs');
      assert.ok(!beforeDoor(city, x, z, 0.5), s.id + ' in front of a door');
      assert.equal(city.onSidewalk(x, z), false, s.id + ' would sink into a raised pavement');
      assert.equal(index.inHole(x, z, 1), false, s.id + ' at an opening');
      for (const h of file.holes) assert.ok(ringDistance(x, z, h.ring) >= 1, s.id + ' at hole ' + h.id);
      for (const a of wet) assert.ok(ringDistance(x, z, a.ring) >= 1, s.id + ' at water');
      for (const a of taken) assert.equal(inRing(x, z, a.ring), false, s.id + ' in ' + a.kind);
      assert.ok(index.buildingDistance(x, z) >= 2, s.id + ' is ' + index.buildingDistance(x, z).toFixed(2) + ' m from a wall');
    }
    assert.ok(high - low < 0.15, s.id + ' stands on a slope of ' + (high - low).toFixed(3) + ' m');
  }
});

test('05. every footprint keeps clear of the roads for cars and stands beside a footway, never on it', () => {
  const ways = file.roads.filter((r) => !r.drive && !r.tunnel);
  for (const s of VIEW_SITES) {
    let edge = Infinity;
    for (const [x, z] of filled(s)) {
      assert.ok(index.roadEdgeDistance(x, z) >= MIN_ROAD_CLEARANCE_M, s.id + ' is ' + index.roadEdgeDistance(x, z).toFixed(2) + ' m from the kerb');
      assert.ok(city.roadEdge(x, z) >= MIN_ROAD_CLEARANCE_M, s.id + ' by the index of the city');
      for (const r of ways) for (let i = 1; i < r.pts.length; i++) edge = Math.min(edge, segmentDistance(x, z, r.pts[i - 1]!, r.pts[i]!) - r.width / 2);
    }
    assert.ok(edge > 0.2 && edge < 8, s.id + ' is ' + edge.toFixed(2) + ' m from the next footway');
    const [gx, gz] = at(s, 0, 1.6);
    const end = world.route({ x: 0, y: 0, z: 0 }, { x: gx, y: 0, z: gz }, 'walk')?.at(-1);
    assert.ok(end && Math.hypot(end.x - gx, end.z - gz) < 1.5, 'no way leads to ' + s.id);
    assert.equal(index.touchesOgeoriChamsariCorridor(s.x, s.z, HALF_W_M + 1, HALF_D_M + 1, s.yaw), false);
  }
});

interface Named { readonly id: string; readonly at: Spot }
/** Every "at": [x, z] and { x, z } below a value, whatever it is called. */
function everyAt(value: unknown, id: string, out: Named[] = []): Named[] {
  if (Array.isArray(value)) value.forEach((v, i) => { everyAt(v, id + '.' + i, out); });
  else if (typeof value === 'object' && value !== null) {
    const o = value as Record<string, unknown>;
    if (Array.isArray(o.at) && typeof o.at[0] === 'number' && typeof o.at[1] === 'number') out.push({ id: id + ':' + String(o.id ?? o.label ?? ''), at: [o.at[0], o.at[1]] });
    if (typeof o.x === 'number' && typeof o.z === 'number') out.push({ id, at: [o.x, o.z] });
    for (const [k, v] of Object.entries(o)) if (k !== 'at') everyAt(v, id + '.' + k, out);
  }
  return out;
}
/** Spots inside the buildings, from the anchors that the places register. Nothing is loaded. */
function indoorSpots(): Named[] {
  const s = { world, scene: new Scene(), assets: { has: () => false, load: () => new Promise(() => {}), release() {} } } as unknown as Services;
  const none = {} as never;
  const places: PlaceDefinition[] = [
    ...[lgPosco, centralLibrary].map((q) => poscoLib(s, none, q).place), ...[skFuture, samsung].map((q) => skSamsung(s, none, q).place),
    ...HALLS.map((q) => createHall(s, none, q).place), ...HANA_SITES.map((q) => hanaSci(s, none, q).place),
  ];
  return Object.entries(PLACES).flatMap(([id, plan]) => {
    const place = places.find((p) => p.id === id);
    assert.ok(place, id);
    const frame = frameOf(place, plan.ref)!;
    return plan.spots.map((q) => ({ id: q.id, at: inFrame(frame, q.at[0], q.at[2]) as Spot }));
  });
}
function existingSpots(): Record<string, Named[]> {
  const missionFiles = ['side', 'story'].flatMap((d) => readdirSync(new URL('public/content/' + d + '/', ROOT)).filter((f) => f !== 'index.json').map((f) => d + '/' + f.replace('.json', '')));
  const map = contentFile('map') as { eats: Named[] };
  return {
    campus_boards: BOARD_SITES.map((b) => ({ id: b.id, at: [b.x, b.z] })),
    campus_monuments: allCampusMonumentSites().map((q) => ({ id: q.id, at: [q.x, q.z] })),
    anam_food_stalls: STALL_SITES.map((q) => ({ id: q.id, at: [q.x, q.z] })),
    tiger_badges: TIGER_BADGES.map((q) => ({ id: q.id, at: q.at })),
    campus_jobs: [...JOB_SPOTS, ...PRESS_SITES],
    campus_sports: SPORT_SPOTS.map((q) => ({ id: q.kind, at: q.at })),
    campus_festival: [{ id: 'cheer', at: CHEER_SPOT }],
    ku_activities: everyAt(contentFile('ku_activities'), 'ku'),
    world_interactions: allInteractionPoints().map((p) => ({ id: p.id, at: p.at })),
    eats: map.eats,
    street_life: [{ id: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] }],
    campus_animals: [...allHabitatSpots().map((h) => ({ id: h.id + ' ' + h.role, at: h.at })), ...DOG_SPECS.flatMap((d) => [d.home, ...d.patrol].map((p) => ({ id: d.id, at: p })))],
    map: everyAt(map, 'map'),
    activities: everyAt(contentFile('activities'), 'activity'),
    missions: missionFiles.flatMap((f) => everyAt(contentFile(f), f)),
    dynamic_events: everyAt(contentFile('events/world_events'), 'event'),
    map_boards: BOARDS.map(([x, z, yaw], i) => ({ id: String(i), at: [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1] })),
    interiors: indoorSpots(),
  };
}

test('06. every viewpoint keeps 3.5 m from every spot that answers E', () => {
  const groups = existingSpots();
  for (const [name, spots] of Object.entries(groups)) {
    assert.ok(spots.length > 0, name + ' has spots');
    for (const p of spots) for (const s of VIEW_SITES) {
      const d = Math.hypot(p.at[0] - s.x, p.at[1] - s.z);
      assert.ok(d >= MIN_SPOT_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + name + ' ' + p.id);
    }
  }
  assert.equal(MIN_SPOT_CLEARANCE_M, 3.5);
  assert.ok(Object.values(groups).flat().length > 800);
  for (const a of VIEW_SITES) for (const b of VIEW_SITES) assert.ok(a === b || Math.hypot(a.x - b.x, a.z - b.z) > 50);
});

test('07. no viewpoint touches monuments, plants, trees, lamps, benches, terraces, stalls or anything else in the lists of the other modules', async () => {
  const things: { id: string; x: number; z: number; r: number }[] = [];
  const add = (id: string, x: number, z: number, r: number): void => { things.push({ id, x, z, r }); };
  const plan = planLayout(city, chamsari.STANDS.map((q) => [q.x, q.z] as const));
  for (const q of plan.trees) add('tree ' + q.name, q.x, q.z, 0.5);
  for (const q of plan.props) add(q.kind, q.x, q.z, q.kind === 'table' ? 0.6 : 0.4);
  for (const s of VIEW_SITES) {
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
      for (const q of furnitureOf(city, Math.floor(s.x / 128) + i + '_' + (Math.floor(s.z / 128) + k))) add(q.kind, q.x, q.z, Math.hypot(EXTENT[q.kind][0], EXTENT[q.kind][1]));
    }
  }
  for (const q of chamsari.STANDS) add(q.id, q.x, q.z, Math.hypot(...chamsari.sizeOf(q.model).slice(0, 2)));
  for (const q of front.STANDS) {
    const { min, max, mount } = front.KINDS[q.model];
    if (mount !== 'wall') add(q.id, q.x, q.z, Math.hypot(Math.max(-min[0], max[0]), Math.max(-min[2], max[2])));
  }
  for (const q of beophu.STANDS) {
    const [x0, x1, z0, z1] = beophu.boxOf(q);
    if (!beophu.hangs(q)) add(q.id, q.x, q.z, Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1)));
  }
  for (const q of [...allCampusMonumentSites(), ...FLORA_SITES]) add(q.id, q.x, q.z, Math.hypot(q.halfW, q.halfD));
  for (const q of HEROES) add(q.id, q.x, q.z, 2);
  for (const q of BOARD_SITES) add('board ' + q.id, q.x, q.z, BOARD_HALF_W);
  for (const q of TERRACE_SITES) add(q.id, q.x, q.z, Math.hypot(TERRACE_EXTENTS[q.kind].halfW, TERRACE_EXTENTS[q.kind].halfD));
  for (const q of MENU_STANDS) add(q.id, q.x, q.z, 0.6);
  for (const q of GARLAND_SPANS) for (const p of [q.a, q.b]) add('mast ' + q.id, p[0], p[1], 0.8);
  add('cheer stage', CHEER_STAGE.x, CHEER_STAGE.z, 4);
  for (const q of UMBRELLA_STAND_SITES) add(q.id, q.x, q.z, 0.7);
  for (const [cell, x, z] of TOTEM_ROWS) add('totem ' + cell, x, z, 0.5);
  for (const q of buildLayout(world).signs) add('street sign', q.x, q.z, 1.3);
  const craft = createLandmarkCraft(view().services);
  await craft.init();
  for (const q of [...craft.system!.plazaItems, ...craft.system!.subwayExits]) add(q.id, q.x, q.z, Math.hypot(q.halfW, q.halfD));
  craft.dispose();
  for (const q of STALL_SITES) add(q.id, q.x, q.z, Math.hypot(q.halfW, q.halfD));
  for (const s of VIEW_SITES) for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
    const key = (Math.floor(s.x / 128) + i + '_' + (Math.floor(s.z / 128) + k)) as Parameters<typeof treesOf>[1];
    for (const q of treesOf(city, key)) add('tree', q.x, q.z, 0.5);
    for (const q of shrubsOf(city, key)) add('shrub', q[0], q[2], 0.5);
  }
  for (const q of campusLamps(city)) add('lamp', q.x, q.z, 0.4);
  for (const r of city.data.roads) for (const q of polesOf(city, r)) add('pole', q.x, q.z, 0.4);
  for (const q of world.points) if (q.kind !== 'crossing') add(q.kind, q.position.x, q.position.z, 0.5);
  assert.ok(things.length > 5000, String(things.length));
  for (const s of VIEW_SITES) for (const q of things) assert.ok(gapTo(s, q.x, q.z) - q.r > MIN_FIXTURE_CLEARANCE_M, s.id + ' touches ' + q.id + ' at ' + q.x + ', ' + q.z);
});

test('08. nothing that the neighbouring modules really draw comes close', async () => {
  const names = ['campus_flora', 'campus_monuments', 'landmark_craft', 'campus_festival', 'science_beophu_craft', 'campus_boards', 'water_craft', 'campus_terraces', 'anam_food_stalls', 'campus_transit', 'night_campus'];
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const m = new Matrix4();
  for (const name of names) {
    const v = view(Number.NaN, Number.NaN);
    const { createModule: create } = (await import('../../src/places/' + name + '/module.ts')) as { createModule: ModuleFactory };
    const mod = create(v.services);
    await mod.init();
    v.scene.updateMatrixWorld(true);
    let triangles = 0;
    v.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry;
      const p = g.getAttribute('position');
      const list = g.index;
      // Culling must not hide anything from this test.
      const many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld);
        else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? p.count); k += 3) {
          [a, b, c].forEach((q, j) => q.fromBufferAttribute(p, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          triangles++;
          for (const s of VIEW_SITES) {
            const near = 3 + Math.max(a.distanceTo(b), a.distanceTo(c));
            if (Math.abs(a.x - s.x) > near || Math.abs(a.z - s.z) > near) continue;
            const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.25));
            for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
              const q = n - u - w;
              const [x, z] = [(a.x * u + b.x * w + c.x * q) / n, (a.z * u + b.z * w + c.z * q) / n];
              if ((a.y * u + b.y * w + c.y * q) / n - world.terrainHeight(x, z) > 3) continue;
              assert.ok(gapTo(s, x, z) >= MIN_FIXTURE_CLEARANCE_M, s.id + ' and ' + o.name + ' of ' + name);
            }
          }
        }
      }
    });
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose();
  }
});

test('09. no viewpoint stands on a floor that a landmark lays, so the ground stays the same once places are registered', async () => {
  interface Site { origin: number[]; yaw: number; floors: { id: string; ring: number[][] }[] }
  const sites: Site[] = [];
  const dig = (o: unknown, depth: number): void => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    const q = o as Partial<Site>;
    if (Array.isArray(q.origin) && typeof q.yaw === 'number') { if (Array.isArray(q.floors)) sites.push(q as Site); }
    else for (const v of Object.values(o)) dig(v, depth + 1);
  };
  const places = new URL('src/places/', ROOT);
  for (const d of readdirSync(places)) {
    const dir = new URL(d + '/generated/', places);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.endsWith('.ts') && readFileSync(new URL(f, dir), 'utf8').includes('floors')) dig({ ...(await import(new URL(f, dir).href) as object) }, 0);
  }
  assert.ok(sites.length >= 20, sites.length + ' landmarks');
  for (const q of sites) for (const f of q.floors) {
    const [sin, cos] = [Math.sin(q.yaw), Math.cos(q.yaw)];
    const ring = f.ring.map(([x, z]): P2 => [q.origin[0]! + x! * cos + z! * sin, q.origin[2]! - x! * sin + z! * cos]);
    for (const s of VIEW_SITES) for (const [x, z] of filled(s)) assert.equal(inRing(x, z, ring), false, s.id + ' stands on ' + f.id);
  }
});

// ---- look

test('10. budget: three instanced meshes, no point light, no shadow casting, no collider, no file', async () => {
  const { v, mod } = await shown();
  const { meshes, root } = mod.system!;
  let drawables = 0;
  root.traverse((o) => {
    assert.notEqual((o as { isLight?: boolean }).isLight, true);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    drawables++;
    assert.ok(o instanceof InstancedMesh, o.name);
    assert.equal(o.castShadow, false, o.name);
    assert.equal(o.receiveShadow, true, o.name);
    assert.equal(Array.isArray(o.material), false, o.name + ' is one draw call');
  });
  assert.equal(MAX_DRAW_CALLS, 3);
  assert.ok(drawables <= MAX_DRAW_CALLS && drawables === meshes.length);
  assert.equal(mod.system!.stats().drawCalls, drawables);
  assert.equal(mod.system!.stats().pointLightCount, 0);
  assert.deepEqual(v.physicsCalls, []);
  const triangles = meshes.reduce((n, q) => n + q.geometry.attributes.position!.count / 3, 0);
  assert.ok(triangles < 9000, triangles + ' triangles');
  mod.dispose();
  assert.doesNotMatch(readdirSync(new URL(FOLDER, ROOT)).map((f) => text(FOLDER + f)).join('\n'), /PointLight\(|SpotLight\(|\.physics\b|assets\.load|fetch\(|Math\.random|Date\.now/);
});

test('11. every corner is a number, stays inside the footprint, and every face looks outwards', () => {
  for (const [g, v0] of [[buildStone(), 0], [buildPlates(), 0], [buildMedallion(), MEDALLION_V_M]] as const) {
    for (const [name, q] of Object.entries(g.attributes)) for (const n of q.array) if (!Number.isFinite(n)) assert.fail(g.name + '.' + name);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      assert.ok(Math.abs(p.getX(i)) <= HALF_W_M && Math.abs(p.getZ(i) + v0) <= HALF_D_M && p.getY(i) <= 1.1 && p.getY(i) >= -0.36, g.name + ' reaches ' + [p.getX(i), p.getY(i), p.getZ(i)].join(', '));
      assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-4);
      if (!g.name.endsWith('stone')) assert.ok(n.getY(i) >= -1e-6, g.name + ' has a face that looks down');
    }
    g.dispose();
  }
  // The sign leans towards the visitor: up and to +z.
  const plates = buildPlates();
  assert.ok(plates.getAttribute('normal').getY(0) > 0.6 && plates.getAttribute('normal').getZ(0) > 0.4);
  plates.dispose();
});

test('12. the stone faces the view, the compass looks north, and both reach the ground', async () => {
  const { mod } = await shown();
  const [p, q, one] = [new Vector3(), new Quaternion(), new Vector3()];
  for (const { site, y, matrix, north } of mod.system!.placements) {
    matrix.decompose(p, q, one);
    assert.ok(Math.abs(p.x - site.x) < 1e-9 && Math.abs(p.z - site.z) < 1e-9 && Math.abs(one.x - 1) < 1e-9);
    const ahead = new Vector3(0, 0, -1).applyQuaternion(q);
    assert.ok(Math.abs(ahead.x + Math.sin(site.yaw)) < 1e-9 && Math.abs(ahead.z + Math.cos(site.yaw)) < 1e-9, site.id);
    north.decompose(p, q, one);
    assert.ok(Math.abs(q.w - 1) < 1e-12, 'north is north');
    const [mx, mz] = at(site, 0, MEDALLION_V_M);
    assert.ok(Math.hypot(p.x - mx, p.z - mz) < 1e-9);
    for (const [x, z] of filled(site)) {
      const over = y - world.ground(x, z)!.y;
      assert.ok(over > -0.08 && over < 0.2, site.id + ' stands ' + over.toFixed(3) + ' m over the ground');
    }
  }
  mod.dispose();
});

interface Painted { readonly texts: string[]; readonly sizes: string[]; restore(): void }
/** A canvas that writes down what is written on it. */
function recordCanvas(): Painted {
  const texts: string[] = [];
  const sizes: string[] = [];
  const g = new Proxy({ fillText: (t: string) => { texts.push(t); } } as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => {}), set: () => true });
  const page = globalThis as { OffscreenCanvas?: unknown };
  const had = page.OffscreenCanvas;
  page.OffscreenCanvas = class {
    constructor(w: number, h: number) { sizes.push(w + 'x' + h); }
    getContext(): unknown { return g; }
  };
  return { texts, sizes, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}

test('13. one atlas of 1024 x 512 names every place, its direction and its height in Korean, and all meshes share it', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.equal(ATLAS_W + 'x' + ATLAS_H, '1024x512');
    assert.deepEqual(canvas.sizes, ['1024x512']);
    for (const letter of ['북', '동', '남', '서']) assert.ok(canvas.texts.includes(letter), letter);
    for (const { site, y } of mod.system!.placements) {
      const sign = signTextOf(site, y - world.ground(0, 0)!.y);
      for (const words of [sign.name, sign.direction, sign.height]) assert.ok(canvas.texts.includes(words), words);
      assert.match(sign.direction, new RegExp(bearingOf(site) + '° ' + site.towards));
      assert.match(sign.height, /^정문 기준 [+−]\d+ m$/);
    }
    mod.dispose();
  } finally { canvas.restore(); }
  // North is -z and east is +x.
  assert.deepEqual([0, Math.PI / 2, Math.PI, -Math.PI / 2].map((yaw) => windOf(bearingOf({ yaw }))), ['북', '서', '남', '동']);
  assert.equal(createSignAtlas([]).painted, false, 'without a canvas a plain colour stands in');
});

test('14. viewpoints beyond 120 m are left out, whatever the height, and a broken camera changes nothing', async () => {
  const { v, mod } = await shown();
  const system = mod.system!;
  const stand = (x: number, z: number): void => {
    v.camera.position.set(x, 400, z);
    mod.frame!.stream!(FRAME);
  };
  const m = new Matrix4();
  assert.equal(CULL_DISTANCE_M, 120);
  for (const s of VIEW_SITES) {
    stand(s.x + CULL_DISTANCE_M - 0.5, s.z);
    const seen = system.visibleSites;
    assert.ok(seen.some((p) => p.site === s), s.id);
    for (const mesh of system.meshes) {
      assert.equal(mesh.count, seen.length);
      assert.ok(mesh.boundingBox!.containsPoint(new Vector3(s.x, system.footY(s) + 0.5, s.z)));
      seen.forEach(({ site }, i) => {
        mesh.getMatrixAt(i, m);
        assert.ok(Math.hypot(m.elements[12]! - site.x, m.elements[14]! - site.z) < 0.7, site.id);
      });
    }
    stand(Number.NaN, Infinity);
    assert.equal(system.visibleSites.length, seen.length);
    stand(s.x + CULL_DISTANCE_M + 0.5, s.z);
    assert.ok(!system.visibleSites.some((p) => p.site === s), s.id);
  }
  stand(5000, 5000);
  assert.equal(system.stats().visibleDrawCalls, 0);
  assert.ok(system.meshes.every((q) => !q.visible));
  mod.dispose();
});

test('15. update() sends no buffer and makes no garbage while the same viewpoints stay in reach, and signs glow at night', async () => {
  const { v, mod } = await shown();
  const system = mod.system!;
  const versions = (): number[] => system.meshes.map((q) => q.instanceMatrix.version);
  const before = versions();
  v.camera.position.x += 1;
  // The first rounds warm the engine up, and other work of the process may fall into one of them. The best round counts.
  let garbage = Infinity;
  for (let round = 0; round < 8; round++) {
    const heap = process.memoryUsage().heapUsed;
    for (let i = 0; i < 50_000; i++) system.update();
    garbage = Math.min(garbage, Math.abs(process.memoryUsage().heapUsed - heap));
  }
  assert.ok(garbage < 100_000, 'update() leaves ' + garbage + ' bytes after 50,000 pictures');
  assert.deepEqual(versions(), before);
  assert.equal(system.glow, 0);
  v.environment.night = 1;
  system.update();
  const full = system.glow;
  assert.ok(full > 0.2);
  for (const day of [0, -1, Number.NaN]) {
    v.environment.night = day;
    system.update();
    assert.equal(system.glow, 0, 'night ' + day);
  }
  mod.dispose();
});

test('16. a map without numbers gives no matrix without numbers, and a broken position is out of reach', async () => {
  const v = view();
  Object.assign(v.services, { world: { ground: () => ({ y: Number.NaN }), terrainHeight: () => Infinity } });
  const { mod } = await shown(v);
  for (const { matrix, north } of mod.system!.placements) assert.ok([...matrix.elements, ...north.elements].every(Number.isFinite));
  mod.dispose();
  const s = VIEW_SITES[0]!;
  assert.equal(nearestView({ x: Number.NaN, y: 0, z: s.z }, () => 0), null);
  assert.equal(nearestView({ x: s.x, y: Infinity, z: s.z }, () => 0), null);
  assert.equal(nearestView({ x: s.x, y: 0, z: s.z }, () => 0), s);
  assert.equal(nearestView({ x: s.x, y: 5, z: s.z }, () => 0), null, 'another level');
});

test('17. dispose() frees every geometry, material and picture once, and may run twice', async () => {
  const canvas = recordCanvas();
  // The picture is only reachable through the nodes of the materials, so its class is watched.
  const pictures: string[] = [];
  const { dispose } = Texture.prototype;
  Texture.prototype.dispose = function (this: Texture): void { pictures.push(this.name); dispose.call(this); };
  try {
    const { v, mod } = await shown();
    const system = mod.system!;
    const things = new Set<BufferGeometry | Material | InstancedMesh>();
    for (const m of system.meshes) for (const t of [m, m.geometry, m.material as MeshStandardNodeMaterial]) things.add(t);
    assert.equal(things.size, 9);
    let freed = 0;
    for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed++; });
    mod.dispose();
    mod.dispose();
    system.dispose();
    assert.equal(freed, things.size);
    assert.deepEqual(pictures, ['campus_viewpoints.atlas']);
    assert.equal(v.scene.children.length, 0);
    assert.equal(mod.system, null);
    mod.frame!.stream!(FRAME);
    mod.tick!.script!(TICK);
    mod.tick!.resolve!(TICK);
    await mod.init();
    assert.equal(v.scene.children.length, 1, 'and may start again');
    mod.dispose();
  } finally {
    Texture.prototype.dispose = dispose;
    canvas.restore();
  }
});

// ---- the camera

test('18. the panorama swings slowly 25 degrees to both sides of the target', () => {
  assert.ok(Math.abs(SWEEP_RAD - (25 * Math.PI) / 180) < 1e-12);
  assert.ok(Math.abs(sweepAt(0) - SWEEP_RAD) < 1e-12 && Math.abs(sweepAt(VIEW_S) + SWEEP_RAD) < 1e-12 && Math.abs(sweepAt(VIEW_S / 2)) < 1e-12);
  for (let t = 0; t < VIEW_S; t += 1 / 60) {
    assert.ok(sweepAt(t + 1 / 60) <= sweepAt(t) && Math.abs(sweepAt(t)) <= SWEEP_RAD + 1e-12);
    assert.ok((sweepAt(t) - sweepAt(t + 1 / 60)) * 60 < (12 * Math.PI) / 180, 'no faster than 12 degrees a second');
  }
  const site = VIEW_SITES[4]!;
  const camera = new PerspectiveCamera(60, 16 / 9, 0.12, 5000);
  camera.position.set(site.x + 3, 70, site.z + 3);
  camera.rotation.set(-0.3, 2, 0, 'YXZ');
  const was = { p: camera.position.clone(), q: camera.quaternion.clone(), m: camera.projectionMatrix.clone() };
  const pan = new Panorama(camera);
  const foot = world.ground(site.x, site.z)!.y;
  pan.begin(site, foot);
  const look = new Vector3();
  const target = new Vector3(site.lookTarget.x, site.lookTarget.y, site.lookTarget.z);
  pan.apply(VIEW_S / 2, 1);
  assert.ok(camera.position.distanceTo(new Vector3(site.x, foot + site.rise, site.z)) < 1e-9);
  assert.equal(camera.fov, site.fov);
  camera.getWorldDirection(look);
  assert.ok(look.angleTo(target.clone().sub(camera.position)) < 1e-6, 'in the middle it looks at the target');
  const [flat, middle] = [new Vector3(), target.clone().sub(camera.position).setY(0)];
  for (const t of [0, 2, 5, VIEW_S]) {
    pan.apply(t, 1);
    camera.getWorldDirection(look);
    assert.ok(Math.abs(flat.copy(look).setY(0).angleTo(middle) - Math.abs(sweepAt(t))) < 1e-6);
    assert.ok(Math.abs(new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y) < 1e-9, 'the horizon stays level');
  }
  // Nobody else places this camera, so what comes back is what was there before.
  pan.apply(3, 0.4);
  pan.restore();
  assert.ok(camera.position.equals(was.p) && camera.quaternion.equals(was.q) && camera.projectionMatrix.equals(was.m) && camera.fov === 60);
  assert.equal(camera.rotation.order, 'YXZ');
  pan.restore();
  pan.apply(1, 1);
  assert.ok(camera.position.equals(was.p), 'after the end it writes nothing');
});

// ---- the view, in the real Game

const CONTENT = checkContent({
  activities: contentFile('activities'), map: contentFile('map'), opening: contentFile('opening'),
  missions: ['story', 'side'].flatMap((d) => (contentFile(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: contentFile(d + '/' + n) }))),
}, contentSpecs);
const quiet = Object.fromEntries(CONTENT.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done', step: 0, best: 1 }]));
const games = new WeakMap<Services, Game>();
const { script } = Game.prototype;
Game.prototype.script = function (this: Game, c): void { games.set(this.s, this); script.call(this, c); };

interface Over { money?: number; health?: number; progress?: Record<string, number> }
/** A save after the opening, in which no mission starts by itself. */
const freeSave = (over: Over = {}): SaveV1 => ({
  version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 780, collectibles: [], unlockedRespawns: [],
  missions: { opening: { state: 'done', step: 10, best: 1 }, ...quiet } as SaveV1['missions'], progress: over.progress ?? {},
  player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: over.health ?? 40, money: over.money ?? 20000, credits: 0, warningPoints: 0 },
});

/** The game without a screen: map, physics, keys, player and rules, with the viewpoints in their place behind them. */
async function play(over: Over = {}, storage = new Map<string, string>(), options: { headless?: boolean } = {}) {
  const errors: unknown[] = [];
  // The basement of 중앙광장 has no floor here, because its module is not running. What the Game parks there finds no ground.
  const fail = (_where: string, e: unknown): void => { if (!String(e).includes('no ground for patrolCart')) errors.push(e); };
  const random = createRandom(1234);
  const input = createInput();
  const entities = createEntityStore();
  const events = createEventBus(fail);
  const environment = createEnvironment();
  const places = createPlaces(() => s, fail);
  const s = {
    world, sim: createEmptySim(), environment: environment.port, entities, events, input: input.port, places: places.registry, quality: createQuality('low'),
    assets: { has: () => false, all: () => [], load: () => Promise.reject(new Error('no files here')), release() {} },
    save: createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } }),
    hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n: string) => random.stream(n),
  } as unknown as Services;
  const paid: { delta: number; reason: string }[] = [];
  events.on('money.changed', ({ delta, reason }) => { paid.push({ delta, reason }); });
  const heard: string[] = [];
  const deaf = onCue((c) => { heard.push(c); });

  const camera = createCamera(s, () => { input.frame(); });
  const body = createPlayer(s, camera.rig);
  const mod = createCampusViewpoints(s, { headless: options.headless ?? true });
  const g: { other: Services['hud']['prompt'] } = { other: null };
  const other: GameModule = { name: 'other', async init() {}, tick: { resolve() { if (g.other) s.hud.prompt = g.other; } }, dispose() {} };
  const modules: GameModule[] = [
    environment.module, createPhysics(s), createGameplay(s, () => Promise.resolve(CONTENT)), createWorldInteractions(s, { headless: true, audioContext: null }),
    createNpcInteractions(s, { headless: true }), createCampusCodex(s, { headless: true }), other, mod, body.module,
  ];
  if (storage.size === 0) s.save.write(freeSave(over));
  const loop = createLoop(modules, { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); } });
  for (const m of modules) await m.init();
  body.control.spawn({ x: -30, y: world.ground(-30, 40)!.y + 0.02, z: 40 }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  const step = (ticks = 4): void => { loop.runTicks(ticks); };
  step(10);
  const game = games.get(s)!;
  assert.ok(game);
  return Object.assign(g, {
    s, mod, game, storage, step, heard,
    /** Puts the player in front of a viewpoint. */
    at(site: ViewSite, distance = 1.6): void {
      const [x, z] = at(site, 0, distance);
      s.physics.character(entities.playerId)!.teleport({ x, y: world.ground(x, z)!.y + 0.02, z }, site.yaw);
      step(6);
      const p = entities.get(entities.playerId)!.position;
      assert.ok(Math.hypot(p.x - x, p.z - z) < 0.1, site.id + ': the player stands elsewhere');
    },
    press(): void {
      input.port.inject('interact', 1, 1);
      step(4);
    },
    /** One picture, in the order of src/app/main.ts: everything else first, the camera module, then the stream phase. */
    frame(): void {
      camera.module.frame!.camera!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
      mod.frame!.stream!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
    },
    rig: camera.rig, input,
    health: (): number => entities.get(entities.playerId)!.health,
    toast: (title: string) => s.hud.toasts.find((q) => q.title === title),
    saved(): SaveV1 {
      const r = s.save.read();
      assert.equal(r.status, 'ok');
      return (r as { save: SaveV1 }).save;
    },
    others: () => paid.filter((p) => p.reason !== PAY_REASON),
    paid: (): number[] => paid.filter((p) => p.reason === PAY_REASON).map((p) => p.delta),
    end(): void {
      deaf();
      for (const m of [...modules].reverse()) m.dispose();
      assert.deepEqual(errors, []);
    },
  });
}

/** Camera as numbers. */
const pose = (s: Services): number[] => [...s.camera.position.toArray(), ...s.camera.quaternion.toArray(), s.camera.fov, ...s.camera.projectionMatrix.elements];
const near = (a: readonly number[], b: readonly number[], most: number): boolean => a.every((q, i) => Math.abs(q - b[i]!) <= most);
type Playing = Awaited<ReturnType<typeof play>>;
/** Ticks and pictures for some seconds. */
const run = (g: Playing, seconds: number): void => { for (let i = 0; i < Math.round(seconds * 60); i++) { g.step(1); g.frame(); } };

test('19. the prompt comes within 2.5 m on foot and not beyond', async () => {
  const g = await play();
  for (const site of VIEW_SITES) {
    g.at(site, LOOK_RADIUS_M + 0.15);
    assert.notEqual(g.s.hud.prompt?.text, LOOK_PROMPT, site.id);
    g.at(site, LOOK_RADIUS_M - 0.15);
    assert.deepEqual(g.s.hud.prompt, { key: 'E', text: '캠퍼스 풍경 감상하기' }, site.id);
    for (const m of g.s.hud.markers) assert.ok(Math.hypot(m.position.x - site.x, m.position.z - site.z) >= MIN_SPOT_CLEARANCE_M, site.id + ' is too close to ' + m.id);
  }
  g.at(VIEW_SITES[0]!, LOOK_RADIUS_M + 0.15);
  g.press();
  assert.equal(g.mod.active, null, 'E does nothing out of reach');
  g.end();
});

test('20. E opens the view: the camera glides from the player to the panorama, health comes back and the bit is saved', async () => {
  const g = await play({ health: 40 });
  const site = VIEW_SITES[1]!;
  g.at(site);
  run(g, 1);
  const from = pose(g.s);
  const before = g.health();
  g.heard.length = 0;
  g.press();
  assert.equal(g.mod.active, site);
  assert.ok(Math.abs(g.health() - before - HEAL) < 1, 'health ' + before + ' -> ' + g.health());
  assert.equal(HEAL, 20);
  assert.equal(g.saved().progress[SEEN_KEY], 1 << 1);
  assert.deepEqual(g.heard, ['relief']);
  assert.ok(g.toast('캠퍼스 풍경 1/5')?.body.includes('체력 +20'), JSON.stringify(g.s.hud.toasts));
  g.frame();
  assert.ok(near(pose(g.s).slice(0, 3), from, 0.3), 'no jump at the start');
  const eye = new Vector3(site.x, g.mod.system!.footY(site) + site.rise, site.z);
  let gap = g.s.camera.position.distanceTo(eye);
  for (let i = 0; i < BLEND_IN_S * 60; i++) {
    g.step(1);
    g.frame();
    const now = g.s.camera.position.distanceTo(eye);
    assert.ok(now <= gap + 1e-6 && gap - now < 0.4, 'the camera glides');
    gap = now;
  }
  assert.ok(gap < 1e-6);
  const look = new Vector3();
  for (let i = 0; i < 5 * 60; i++) {
    g.step(1);
    g.frame();
    g.s.camera.getWorldDirection(look);
    const turn = Math.atan2(Math.sin(Math.atan2(-look.x, -look.z) - site.yaw), Math.cos(Math.atan2(-look.x, -look.z) - site.yaw));
    assert.ok(Math.abs(turn) <= SWEEP_RAD + 1e-6);
  }
  assert.equal(g.s.camera.fov, site.fov);
  assert.deepEqual(g.s.hud.prompt, { key: 'E', text: BACK_PROMPT }, 'the key belongs to the view');
  g.end();
});

test('21. health ends at 100, and broken health is repaired', async () => {
  const g = await play({ health: 90 });
  g.at(VIEW_SITES[3]!);
  g.press();
  assert.equal(g.health(), 100);
  g.press();
  g.step(80);
  g.press();
  assert.equal(g.health(), 100);
  assert.ok(g.s.hud.toasts.some((t) => t.body.includes('체력은 이미 가득합니다')), JSON.stringify(g.s.hud.toasts));
  g.press();
  g.step(80);
  g.s.entities.mutate(g.s.entities.playerId, 'script', (e) => { e.health = Number.NaN; });
  g.press();
  assert.equal(g.health(), 20);
  g.end();
});

test('22. E, every movement key and eight seconds end the view, and then the camera is exactly the one of the game', async () => {
  const g = await play();
  const site = VIEW_SITES[0]!;
  g.at(site);
  const twin = (): number[] => {
    // What the camera module alone makes of the same moment.
    g.frame();
    return pose(g.s);
  };
  run(g, 2);
  const home = twin();
  const ends: Record<string, () => void> = {
    E: () => { g.input.port.inject('interact', 1, 1); },
    W: () => { g.input.port.inject('moveForward', 1, 1); },
    A: () => { g.input.port.inject('moveLeft', 1, 1); },
    S: () => { g.input.port.inject('moveBack', 1, 1); },
    D: () => { g.input.port.inject('moveRight', 1, 1); },
    time: () => { run(g, VIEW_S - 1.5 + 0.1); },
  };
  for (const [name, end] of Object.entries(ends)) {
    g.at(site);
    g.rig.yaw = 0.4;
    run(g, 1.5);
    const still = pose(g.s);
    g.press();
    assert.equal(g.mod.active, site, name);
    run(g, 1.5);
    assert.ok(!near(pose(g.s), still, 0.5), name + ': the view is on');
    end();
    run(g, 0.1);
    assert.equal(g.mod.active, site, name + ': it glides back');
    run(g, BLEND_OUT_S + 0.1);
    assert.equal(g.mod.active, null, name);
    g.at(site);
    run(g, 2.5);
    assert.ok(near(pose(g.s), still, 1e-3), name + ': the camera is back');
  }
  assert.equal(home.length, pose(g.s).length);
  g.end();
});

test('23. a key that was held before E does not end the view at once, holding on does', async () => {
  const g = await play();
  const site = VIEW_SITES[0]!;
  g.at(site, 0.4);
  g.input.port.inject('moveBack', 1, 200);
  g.step(2);
  g.press();
  assert.equal(g.mod.active, site);
  g.step(10);
  assert.equal(g.mod.active, site);
  g.step(90);
  assert.equal(g.mod.active, null);
  g.end();
});

test('24. the fifth view pays 3,000 won and the title once, in the same save, and a new start knows it', async () => {
  const g = await play({ money: 20000 });
  for (const [i, site] of VIEW_SITES.entries()) {
    assert.equal(g.toast(COMPLETE_TITLE), undefined);
    g.at(site);
    g.press();
    assert.equal(g.mod.last?.count, i + 1, site.id);
    assert.equal(g.mod.last?.fresh, true);
    assert.equal(g.saved().progress[SEEN_KEY], (1 << (i + 1)) - 1);
    assert.deepEqual(g.paid(), i === 4 ? [COMPLETE_REWARD_WON] : []);
    if (i < 4) { g.press(); g.step(80); }
  }
  assert.equal(COMPLETE_REWARD_WON, 3000);
  assert.equal(COMPLETE_TITLE, '안암 산책가');
  const toast = g.toast(COMPLETE_TITLE);
  assert.ok(toast && toast.body.includes('₩3,000') && toast.tone === 'good', JSON.stringify(g.s.hud.toasts));
  assert.equal(g.heard.filter((c) => c === 'receipt').length, 1);
  assert.ok(g.others().every((p) => p.reason.startsWith('campus_codex')), JSON.stringify(g.others()));
  const balance = 20000 + 3000 + g.others().reduce((n, p) => n + p.delta, 0);
  assert.equal(g.saved().player.money, balance, 'bit and money are in the same save');
  assert.equal(g.saved().progress[SEEN_KEY], ALL_SEEN);
  assert.equal(load(g.s.save).status, 'loaded');
  g.press();
  g.step(80);
  g.press();
  assert.equal(g.mod.last?.fresh, false);
  assert.deepEqual(g.paid(), [3000], 'the reward comes once');
  g.end();

  const later = await play({}, g.storage);
  assert.equal(later.mod.seen, ALL_SEEN);
  later.at(VIEW_SITES[2]!);
  later.press();
  assert.ok(later.mod.active);
  assert.deepEqual(later.paid(), [], 'no second reward after loading');
  later.end();
});

test('25. a prompt of another module goes first and keeps the key', async () => {
  const g = await play();
  g.other = { key: 'E', text: '학생에게 말 걸기' };
  g.at(VIEW_SITES[3]!);
  assert.deepEqual(g.s.hud.prompt, g.other);
  g.press();
  assert.equal(g.mod.active, null);
  g.other = null;
  g.step();
  assert.deepEqual(g.s.hud.prompt, { key: 'E', text: LOOK_PROMPT });
  // Somebody who comes later in the tick has put another prompt over it.
  g.s.hud.prompt = { key: 'E', text: '강아지 쓰다듬기' };
  g.press();
  assert.equal(g.mod.active, null, 'the key belongs to the prompt on the screen');
  g.end();
});

test('26. missions, timers, pursuit, falls, menus, talks, the codex, photo mode and vehicles block the view and end a running one', async () => {
  const g = await play();
  const site = VIEW_SITES[0]!;
  const { s, game } = g;
  const me = s.entities.playerId;
  g.at(site);
  const pursue = (state: string) => () => { (s.sim.pursuit as { state: string }).state = state; };
  const screen = (name: Services['hud']['screen']) => () => { s.hud.screen = name; };
  const page = (selector: string) => () => { Object.defineProperty(globalThis, 'document', { value: { querySelector: (q: string) => (q.includes(selector) ? {} : null) }, configurable: true }); };
  const noPage = (): void => { delete (globalThis as { document?: unknown }).document; };
  const people = npcInteractionsOf(s)!;
  const { get } = s.entities;
  const real = s.entities.get(me)!;
  // The Game writes the timer in every tick, so it is shown to the module alone.
  const showing = { label: '제한 시간', remainingS: 30, warnBelowS: 5 };
  const busy: Record<string, readonly [on: () => void, off: () => void]> = {
    mission: [() => { Object.defineProperty(game.missions, 'running', { get: () => 'race', configurable: true }); }, () => { delete (game.missions as { running?: unknown }).running; }],
    timer: [() => { Object.defineProperty(s.hud, 'timer', { get: () => showing, set() {}, configurable: true }); }, () => { Object.defineProperty(s.hud, 'timer', { value: null, writable: true, configurable: true, enumerable: true }); }],
    talk: [() => { Object.defineProperty(people.talk, 'activeSession', { get: () => ({}), configurable: true }); }, () => { delete (people.talk as { activeSession?: unknown }).activeSession; }],
    chase: [pursue('chasing'), pursue('none')],
    search: [pursue('searching'), pursue('none')],
    warning: [() => { s.hud.warning = 1; }, () => { s.hud.warning = 0; }],
    fall: [() => { s.entities.mutate(me, 'physics', (e) => { e.downedS = 5; }); }, () => { s.entities.mutate(me, 'physics', (e) => { e.downedS = 0; }); }],
    menu: [screen('paused'), screen('playing')],
    map: [screen('map'), screen('playing')],
    phone: [screen('phone'), screen('playing')],
    codex: [() => { assert.ok(campusCodexOf(s)!.api.open()); }, () => { campusCodexOf(s)!.api.close(); }],
    'photo mode': [page('pa-photo-active'), noPage],
    'phone camera': [page('.shooting'), noPage],
    'open notice': [page('.cb-card'), noPage],
  };
  for (const [name, [on, off]] of Object.entries(busy)) {
    g.step(4);
    assert.equal(s.hud.prompt?.text, LOOK_PROMPT, 'before ' + name);
    on();
    // The module alone, so that nothing else reacts to the pretended state.
    g.mod.tick!.script!(TICK);
    assert.equal(g.mod.near, null, name);
    s.hud.prompt = null;
    g.mod.tick!.resolve!(TICK);
    assert.equal(s.hud.prompt, null, name + ' offers nothing');
    off();
    g.step(4);
    g.press();
    assert.equal(g.mod.active, site, 'a view before ' + name);
    on();
    g.mod.tick!.script!(TICK);
    assert.equal(g.mod.active, null, name + ' ends it at once');
    off();
    g.step(4);
  }
  (s.entities as { get: typeof get }).get = (id) => (id === me ? { ...real, vehicle: 7 as never } : get.call(s.entities, id));
  s.hud.prompt = null;
  g.mod.tick!.script!(TICK);
  g.mod.tick!.resolve!(TICK);
  assert.equal(s.hud.prompt, null, 'nothing is offered in a car');
  (s.entities as { get: typeof get }).get = get;
  // Behind a menu the ticks may stand still. The next picture ends the view and gives the camera back.
  g.step(4);
  run(g, 1);
  g.press();
  run(g, 2);
  s.hud.screen = 'paused';
  g.frame();
  assert.equal(g.mod.active, null);
  const after = pose(s);
  s.hud.screen = 'playing';
  g.frame();
  assert.ok(near(pose(s), after, 0.02));
  g.end();
});

test('27. damaged values count as nothing seen, and the game goes on with them', async () => {
  for (const v of [undefined, null, 'x', Number.NaN, -1, 1.5, ALL_SEEN + 1, Infinity]) assert.equal(seenMask(v), 0, String(v));
  assert.equal(ALL_SEEN, 31);
  assert.equal(seenMask(31), 31);
  assert.equal(countSeen(0b10101), 3);
  assert.equal(SEEN_KEY, 'views.seen');
  const g = await play({ progress: { [SEEN_KEY]: 4096.5 } });
  assert.equal(g.mod.seen, 0);
  g.at(VIEW_SITES[4]!);
  g.press();
  assert.equal(g.saved().progress[SEEN_KEY], 1 << 4);
  g.end();
});

// ---- the page

class FakeElement {
  className = '';
  textContent = '';
  readonly children: FakeElement[] = [];
  readonly dataset: Record<string, string> = {};
  readonly attributes: Record<string, string> = {};
  parent: FakeElement | null = null;
  readonly tag: string;
  constructor(tag: string) { this.tag = tag; }
  append(...list: FakeElement[]): void { for (const c of list) { c.parent = this; this.children.push(c); } }
  remove(): void {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  get text(): string { return this.textContent + this.children.map((c) => c.text).join('|'); }
}
function fakePage() {
  const ui = new FakeElement('div');
  const head = new FakeElement('head');
  const doc = Object.assign(new EventTarget(), {
    head, body: new FakeElement('body'), pointerLockElement: null as unknown, focused: true,
    createElement: (tag: string) => (tag === 'canvas' ? { getContext: () => null } : new FakeElement(tag)), getElementById: (id: string) => (id === 'ui' ? ui : null), querySelector: () => null,
    hasFocus() { return doc.focused; },
  });
  const win = new EventTarget() as EventTarget & { __campusViewpoints?: { seenCount: number; totalCount: number; activeId: string | null } };
  const had = (['window', 'document'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
  return { ui, head, doc, win, restore() { for (const [k, d] of had) if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]; } };
}

test('28. caption and Escape: one line on the page, Escape ends the view before the menu sees the key, and nothing is left behind', async () => {
  const g = await play();
  const site = VIEW_SITES[2]!;
  const page = fakePage();
  const mod = createCampusViewpoints(g.s);
  try {
    await mod.init();
    let menu = 0;
    let mouse = 0;
    page.win.addEventListener('keydown', () => { menu++; });
    page.win.addEventListener('mousemove', () => { mouse++; });
    page.doc.addEventListener('pointerlockchange', () => { menu++; });
    const api = page.win.__campusViewpoints!;
    assert.deepEqual([api.seenCount, api.totalCount, api.activeId], [0, 5, null]);
    assert.throws(() => { api.seenCount = 5; }, TypeError);
    assert.ok(Object.isFrozen(api));
    const escape = (): Event => {
      const e = Object.assign(new Event('keydown', { cancelable: true }), { code: 'Escape', repeat: false });
      page.win.dispatchEvent(e);
      return e;
    };
    assert.equal(escape().defaultPrevented, false, 'without a view Escape belongs to the menu');
    page.win.dispatchEvent(new Event('mousemove'));
    assert.deepEqual([menu, mouse], [1, 1]);
    g.at(site);
    // The module with a page runs beside the one of the harness, which is asked for nothing here.
    let pressed = false;
    const input = { pressed: (k: string) => pressed && k === 'interact', value: () => 0 };
    const s = g.s as { input: unknown };
    const real = s.input;
    const tick = (press = false): void => {
      pressed = press;
      s.input = input;
      mod.tick!.script!(TICK);
      g.s.hud.prompt = null;
      mod.tick!.resolve!(TICK);
      s.input = real;
    };
    const open = (): void => { tick(); tick(true); };
    const gone = (): void => { for (let i = 0; i < 80; i++) tick(); };
    open();
    assert.equal(mod.active, site);
    assert.deepEqual([api.seenCount, api.activeId], [1, site.id]);
    assert.equal(page.ui.children.length, 1);
    assert.equal(page.ui.children[0]!.className, 'cv-root');
    assert.equal(page.ui.children[0]!.text, [site.name, site.line, CARD_KEYS].join('|'));
    assert.equal(CARD_KEYS, 'Esc·E·이동키로 돌아가기');
    assert.equal(page.head.children.length, 1);
    page.win.dispatchEvent(new Event('mousemove'));
    assert.equal(mouse, 1, 'the camera of the player waits');
    assert.equal(escape().defaultPrevented, true);
    assert.equal(menu, 1, 'the menu stays closed');
    assert.equal(page.ui.children[0]!.dataset.leaving, 'true');
    gone();
    assert.equal(mod.active, null);
    assert.equal(page.ui.children.length + page.head.children.length, 0, 'caption and style sheet are gone');
    // With the mouse steering, the browser only reports that the mouse is free again.
    open();
    page.doc.dispatchEvent(new Event('pointerlockchange'));
    assert.equal(menu, 1);
    gone();
    assert.equal(mod.active, null);
    open();
    page.doc.focused = false;
    page.doc.dispatchEvent(new Event('pointerlockchange'));
    assert.equal(menu, 2, 'another window came up: the game may pause');
    assert.equal(mod.active, site);
    mod.dispose();
    assert.equal(page.ui.children.length + page.head.children.length, 0);
    assert.equal(page.win.__campusViewpoints, undefined);
    escape();
    page.win.dispatchEvent(new Event('mousemove'));
    assert.deepEqual([menu, mouse], [3, 2], 'no listener is left');
  } finally {
    mod.dispose();
    page.restore();
  }
  g.end();
});

test('29. the caption takes no mouse, cannot run over the edge, and its rules touch nothing without a caption', () => {
  assert.match(CARD_CSS, /:where\(\.cv-root\) \{[^}]*pointer-events: none/);
  assert.match(CARD_CSS, /\.cv-card \{[^}]*max-width: calc\(100% - 3em\)[^}]*flex-wrap: wrap/);
  assert.doesNotMatch(CARD_CSS, /pointer-events: auto|!important/);
  const css = CARD_CSS.replace(/@keyframes [\w-]+ \{ (?:from|to) \{[^}]*\} \}/g, '').replace(/@media \([^)]*\) \{/g, '');
  const selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(/,(?![^(]*\))/)).map((q) => q.trim()).filter(Boolean);
  assert.ok(selectors.length > 10);
  for (const q of selectors) assert.ok(q.includes('.cv-root'), q);
});

test('30. reset() and dispose() in the middle of a view give camera, caption and state back', async () => {
  for (const how of ['reset', 'dispose'] as const) {
    const g = await play();
    g.at(VIEW_SITES[0]!);
    run(g, 2);
    const still = pose(g.s);
    g.press();
    run(g, 3);
    assert.ok(!near(pose(g.s), still, 0.5));
    if (how === 'reset') g.mod.reset!(1); else g.mod.dispose();
    assert.ok(near(pose(g.s), still, 1e-3), how + ' gives the camera back at once');
    assert.equal(g.mod.active, null);
    assert.equal(g.mod.near, null);
    assert.equal(g.mod.last, null);
    assert.equal(g.mod.seen, 0);
    g.end();
  }
});

test('31. the wiring patch adds one import and one entry between missionBeacons and ui', () => {
  const patch = text('patches/w15_campus_viewpoints_wiring.patch');
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = patch.split('\n').filter((l) => /^[+-](?![+-])/.test(l));
  const added = lines.filter((l) => l.startsWith('+')).map((l) => l.slice(1));
  const removed = lines.filter((l) => l.startsWith('-')).map((l) => l.slice(1));
  assert.equal(added[0], "import { createModule as campusViewpoints } from '../places/campus_viewpoints/module.ts';");
  assert.equal(added.length, 2);
  assert.deepEqual(removed, [added[1]!.replace('missionBeacons, campusViewpoints, ui,', 'missionBeacons, ui,')]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('campusViewpoints')) {
    assert.match(modules, /missionBeacons, campusViewpoints, /);
    assert.equal(modules.split('campusViewpoints').length - 1, 2);
  } else if (modules.includes(removed[0]!)) execFileSync('git', ['apply', '--check', 'patches/w15_campus_viewpoints_wiring.patch'], { cwd: ROOT, stdio: 'pipe' });
});
