/**
 * GameModule 'anam_food_stalls': places on the real map, the look in its budget, and eating with the real Game, player and keys.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardNodeMaterial, Texture } from 'three/webgpu';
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
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { campusCodexOf, createCampusCodex } from '../../src/gameplay/campus_codex/module.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { Game } from '../../src/gameplay/game.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions } from '../../src/gameplay/npc_interactions/module.ts';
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
  ALL_TASTED,
  ATLAS_H,
  ATLAS_W,
  COMPLETE_REWARD_WON,
  COMPLETE_TITLE,
  CULL_DISTANCE_M,
  EAT_RADIUS_M,
  FOOT_DEPTH_M,
  LAMPS_ON_AT,
  MAX_DRAW_CALLS,
  MIN_ROAD_CLEARANCE_M,
  MIN_SPOT_CLEARANCE_M,
  MODULE_NAME,
  PAY_REASON,
  STALL_COUNT,
  STALL_HEIGHT_M,
  STALL_SITES,
  TASTED_KEY,
  buildBody,
  buildSheets,
  buildVinyl,
  countTasted,
  createAnamFoodStalls,
  createModule,
  createStallAtlas,
  lampStrength,
  nearestStall,
  promptOf,
  tastedMask,
} from '../../src/places/anam_food_stalls/index.ts';
import type { AnamFoodStallsModule, StallSite } from '../../src/places/anam_food_stalls/index.ts';
import { loadIndex, loadWorld } from '../city/helpers.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');
const contentFile = (n: string): unknown => JSON.parse(text('public/content/' + n + '.json'));
const world = loadWorld();
const city = loadIndex(world);
const index = new WorldClearanceIndex(world);
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const TICK = { tick: 1, dt: 1 / 60, timeS: 0 };

type Spot = readonly [x: number, z: number];
const corners = (s: StallSite): readonly Spot[] => orientedBoxSamplePoints(s.x, s.z, s.halfW, s.halfD, s.yaw);
const at = (s: StallSite, u: number, v: number): Spot => [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
/** Points every 25 cm or closer over the whole footprint. */
const filled = (s: StallSite): Spot[] => {
  const n = Math.ceil((s.halfW * 2) / 0.25);
  const m = Math.ceil((s.halfD * 2) / 0.25);
  return Array.from({ length: (n + 1) * (m + 1) }, (_, i) => at(s, ((i % (n + 1)) / n * 2 - 1) * s.halfW, (Math.floor(i / (n + 1)) / m * 2 - 1) * s.halfD));
};
/** Distance from a point to the footprint of a stall, 0 inside. */
function gapTo(s: StallSite, x: number, z: number): number {
  const dx = x - s.x;
  const dz = z - s.z;
  const u = Math.abs(dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw));
  const v = Math.abs(dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw));
  return Math.hypot(Math.max(0, u - s.halfW), Math.max(0, v - s.halfD));
}

interface View {
  readonly services: Services;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly environment: { night: number };
  readonly physicsCalls: string[];
}
/** What the pictures need, without a Game. */
function view(): View {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  camera.position.set(STALL_SITES[0]!.x, 20, STALL_SITES[0]!.z);
  const environment = { night: 0, wetness: 0, clockMinutes: 780 };
  const physicsCalls: string[] = [];
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); } });
  const entities = { playerId: 1, get: () => null };
  return { services: { world, scene, camera, environment, physics, entities, hud: emptyHud() } as unknown as Services, scene, camera, environment, physicsCalls };
}
async function shown(v = view()): Promise<{ v: View; mod: AnamFoodStallsModule }> {
  const mod = createAnamFoodStalls(v.services);
  await mod.init();
  return { v, mod };
}

// ---- places

test('01. anam_food_stalls is a module of its own and init() may run twice', async () => {
  const v = view();
  const mod = createModule(v.services);
  assert.equal(mod.name, 'anam_food_stalls');
  await mod.init();
  await mod.init();
  assert.equal(v.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
  mod.dispose();
});

test('02. five stalls with the agreed food, price and health', () => {
  assert.deepEqual(STALL_SITES.map((s) => [s.index, s.menu, s.priceWon, s.heal]), [
    [0, '고대토스트', 3500, 25], [1, '붕어빵 3개', 2000, 18], [2, '어묵·가락우동', 4500, 35], [3, '떡볶이·어묵', 3000, 22], [4, '스팸마요 컵밥', 4000, 30],
  ]);
  assert.equal(STALL_COUNT, 5);
  assert.equal(new Set(STALL_SITES.map((s) => s.id)).size, 5);
  assert.equal(new Set(STALL_SITES.flatMap((s) => s.lines)).size, 10);
  assert.equal(promptOf(STALL_SITES[0]!), '고대토스트 사먹기 (₩3,500)');
});

test('03. each stall stands at the place it is named after', () => {
  const near = (i: number, x: number, z: number): number => Math.hypot(STALL_SITES[i]!.x - x, STALL_SITES[i]!.z - z);
  assert.ok(near(0, mainGate.origin[0]!, mainGate.origin[2]!) < 15, 'main gate');
  // On the side of the street, which is where the front of the gate looks.
  const s = STALL_SITES[0]!;
  assert.ok((s.x - mainGate.origin[0]!) * Math.sin(mainGate.yaw) + (s.z - mainGate.origin[2]!) * Math.cos(mainGate.yaw) > 3, 'outside the gate');
  const street = world.nearestRoad(STALL_SITES[1]!.x, STALL_SITES[1]!.z, { drivable: true, maxDistance: 15 });
  assert.equal(street?.name, '고려대로24길', '참살이길');
  const exits = world.points.filter((p) => p.kind === 'subway_entrance').map((p) => near(2, p.position.x, p.position.z));
  assert.ok(Math.min(...exits) < 40, 'an exit of 안암역 is ' + Math.min(...exits).toFixed(0) + ' m away');
  assert.ok(near(3, -98, -388) < 12, '법후 초입');
  assert.ok(near(4, -611, 444.5) < 12, '애기능 학생회관');
});

test('04. every footprint stands on dry ground outdoors, clear of buildings, stairs, doors and openings in the terrain', () => {
  for (const s of STALL_SITES) {
    for (const [x, z] of filled(s)) {
      assert.equal(world.buildingAt(x, z), null, s.id);
      const g = world.ground(x, z);
      assert.ok(g && Number.isFinite(g.y) && !['water', 'indoor', 'stairs', 'ice'].includes(g.surface), s.id + ' on ' + g?.surface);
      assert.ok(!onSteps(city, x, z, 0.4) && !city.open(x, z), s.id + ' on stairs');
      assert.ok(!beforeDoor(city, x, z, 0.2), s.id + ' in front of a door');
      assert.equal(index.inHole(x, z, 0.5), false, s.id + ' at an opening');
      assert.ok(index.buildingDistance(x, z) >= 1.5, s.id + ' is ' + index.buildingDistance(x, z).toFixed(2) + ' m from a wall');
    }
  }
});

test('05. every footprint keeps 1.8 m from every road for cars', () => {
  for (const s of STALL_SITES) {
    for (const [x, z] of filled(s)) {
      assert.ok(index.roadEdgeDistance(x, z) >= MIN_ROAD_CLEARANCE_M, s.id + ' is ' + index.roadEdgeDistance(x, z).toFixed(2) + ' m from the kerb');
      assert.ok(city.roadEdge(x, z) >= MIN_ROAD_CLEARANCE_M, s.id + ' by the index of the city');
    }
  }
});

test('06. the drive from 안암오거리 to 참살이길 stays free', () => {
  for (const s of STALL_SITES) assert.equal(index.touchesOgeoriChamsariCorridor(s.x, s.z, s.halfW + 1, s.halfD + 1, s.yaw), false, s.id);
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

test('07. every stall keeps 3 m from every spot that answers E', () => {
  const groups = existingSpots();
  for (const [name, spots] of Object.entries(groups)) {
    assert.ok(spots.length > 0, name + ' has spots');
    for (const p of spots) {
      for (const s of STALL_SITES) {
        const d = Math.hypot(p.at[0] - s.x, p.at[1] - s.z);
        assert.ok(d >= MIN_SPOT_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + name + ' ' + p.id);
      }
    }
  }
  assert.ok(Object.values(groups).flat().length > 800, String(Object.values(groups).flat().length));
  for (const a of STALL_SITES) for (const b of STALL_SITES) assert.ok(a === b || Math.hypot(a.x - b.x, a.z - b.z) > 2 * EAT_RADIUS_M);
});

test('08. no stall touches monuments, plants, trees, lamps, benches, bins or anything else that stands in the street', async () => {
  const things: { id: string; x: number; z: number; r: number }[] = [];
  const add = (id: string, x: number, z: number, r: number): void => { things.push({ id, x, z, r }); };
  const plan = planLayout(city, chamsari.STANDS.map((q) => [q.x, q.z] as const));
  for (const q of plan.trees) add('tree ' + q.name, q.x, q.z, 0.5);
  for (const q of plan.props) add(q.kind, q.x, q.z, q.kind === 'table' ? 0.6 : 0.4);
  for (const s of STALL_SITES) {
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
  assert.ok(things.length > 5000, String(things.length));
  for (const s of STALL_SITES) for (const q of things) assert.ok(gapTo(s, q.x, q.z) - q.r > 0.5, s.id + ' touches ' + q.id + ' at ' + q.x + ', ' + q.z);
  // The granite of the main gate, by the outline of its model.
  const [x0, x1, z0, z1] = mainGate.footprint as [number, number, number, number];
  for (const s of STALL_SITES) for (const [x, z] of filled(s)) {
    const dx = x - mainGate.origin[0]!;
    const dz = z - mainGate.origin[2]!;
    const u = dx * Math.cos(mainGate.yaw) - dz * Math.sin(mainGate.yaw);
    const v = dx * Math.sin(mainGate.yaw) + dz * Math.cos(mainGate.yaw);
    assert.ok(!(u > x0 - 1 && u < x1 + 1 && v > z0 - 1 && v < z1 + 1), s.id + ' in the gate');
  }
});

test('09. a way passes in front of every stall, no footway is blocked, and guests have room to stand', () => {
  const ways = world.roads.filter((r) => !r.tunnel && ['footway', 'path', 'pedestrian', 'sidewalk', 'cycleway'].includes(r.kind));
  for (const s of STALL_SITES) {
    let edge = Infinity;
    for (const r of ways) for (let i = 1; i < r.points.length; i++) {
      const a = r.points[i - 1]!;
      const b = r.points[i]!;
      for (const [x, z] of corners(s)) {
        const q = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
        const t = q > 0 ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / q)) : 0;
        edge = Math.min(edge, Math.hypot(a.x + t * (b.x - a.x) - x, a.z + t * (b.z - a.z) - z) - r.width / 2);
      }
    }
    assert.ok(edge > 0.8 && edge < 6, s.id + ' is ' + edge.toFixed(2) + ' m from the next footway');
    const y = world.ground(s.x, s.z)!.y;
    for (const d of [1, 1.6, 2.2, 2.6]) {
      const [x, z] = at(s, 0, d);
      assert.equal(world.buildingAt(x, z), null, s.id);
      assert.ok(index.roadEdgeDistance(x, z) > 0.8, s.id + ': guests would stand on the road');
      assert.ok(Math.abs(world.ground(x, z)!.y - y) < 0.4, s.id + ' has a step in front');
    }
    const [gx, gz] = at(s, 0, 1.6);
    const end = world.route({ x: 0, y: 0, z: 0 }, { x: gx, y: 0, z: gz }, 'walk')?.at(-1);
    assert.ok(end && Math.hypot(end.x - gx, end.z - gz) < 1.5, 'no way leads to ' + s.id);
  }
});

const KIND_LOW: Readonly<Record<string, number>> = { follow: 0.06, level: FOOT_DEPTH_M };
test('10. wheels stand on the ground and the poles of the tent reach it', async () => {
  const { mod } = await shown();
  const p = new Vector3();
  for (const { site, matrix } of mod.system!.placements) {
    const up = p.setFromMatrixColumn(matrix, 1).y;
    assert.ok(site.footing === 'level' ? up === 1 : up > Math.cos((6 * Math.PI) / 180), site.id + ' leans too much');
    assert.ok(Math.abs(matrix.determinant() - 1) < 1e-6, site.id + ' is mirrored or stretched');
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      p.set(u * site.halfW * 0.75, 0, v * site.halfD * 0.75).applyMatrix4(matrix);
      const gap = p.y - world.ground(p.x, p.z)!.y;
      assert.ok(Math.abs(gap) < KIND_LOW[site.footing]!, site.id + ' is ' + gap.toFixed(3) + ' m off the ground');
    }
  }
  mod.dispose();
});

// ---- look

test('11. budget: four instanced meshes, no point light, no shadow casting, no collider', async () => {
  const { v, mod } = await shown();
  const { meshes } = mod.system!;
  assert.equal(MAX_DRAW_CALLS, 4);
  let drawables = 0;
  mod.system!.root.traverse((o) => {
    if (!(o as { isMesh?: boolean }).isMesh) return;
    drawables++;
    assert.ok(o instanceof InstancedMesh, o.name);
    assert.equal(o.castShadow, false, o.name);
    assert.equal(Array.isArray(o.material), false, o.name + ' is one draw call');
  });
  assert.ok(drawables <= MAX_DRAW_CALLS);
  assert.equal(drawables, meshes.length);
  assert.equal(mod.system!.stats().drawCalls, meshes.length);
  assert.equal(mod.system!.stats().pointLightCount, 0);
  assert.deepEqual(v.physicsCalls, []);
  const triangles = meshes.reduce((n, m) => n + m.geometry.attributes.position!.count / 3, 0);
  assert.ok(triangles < 40000, triangles + ' triangles');
  mod.dispose();
  assert.doesNotMatch(readdirSync(new URL('src/places/anam_food_stalls/', ROOT)).map((f) => text('src/places/anam_food_stalls/' + f)).join('\n'), /PointLight\(|SpotLight\(|\.physics\b|assets\.load|fetch\(/);
});

test('12. every corner is a number, belongs to one stall and stays inside the footprint of that stall', () => {
  for (const g of [buildBody(), buildSheets(), buildVinyl()]) {
    for (const [name, a] of Object.entries(g.attributes)) for (const q of a.array) if (!Number.isFinite(q)) assert.fail(g.name + '.' + name);
    const p = g.getAttribute('position');
    const kind = g.getAttribute('aKind');
    const seen = new Set<number>();
    for (let i = 0; i < p.count; i++) {
      const s = STALL_SITES[kind.getX(i)]!;
      seen.add(s.index);
      if (Math.abs(p.getX(i)) > s.halfW || Math.abs(p.getZ(i)) > s.halfD || p.getY(i) > STALL_HEIGHT_M || p.getY(i) < -FOOT_DEPTH_M - 0.01) {
        assert.fail(g.name + ' of ' + s.id + ' reaches ' + [p.getX(i), p.getY(i), p.getZ(i)].map((q) => q.toFixed(2)).join(', '));
      }
      assert.equal(kind.getX(i - (i % 3)), kind.getX(i), 'a triangle belongs to one stall');
    }
    if (!g.name.endsWith('vinyl')) assert.equal(seen.size, 5, g.name);
    g.dispose();
  }
});

interface Painted { readonly texts: string[]; readonly sizes: string[]; restore(): void }
/** A canvas that writes down what is written on it. */
function recordCanvas(): Painted {
  const texts: string[] = [];
  const sizes: string[] = [];
  const gradient = () => ({ addColorStop() {} });
  const g = new Proxy({ createLinearGradient: gradient, createRadialGradient: gradient, fillText: (t: string) => { texts.push(t); } } as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => {}), set: () => true });
  const page = globalThis as { OffscreenCanvas?: unknown };
  const had = page.OffscreenCanvas;
  page.OffscreenCanvas = class {
    constructor(w: number, h: number) { sizes.push(w + 'x' + h); }
    getContext(): unknown { return g; }
  };
  return { texts, sizes, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}

test('13. the atlas is 2048 x 1024, names every stall and its price in Korean, and is drawn again once when the fonts arrive', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.equal(ATLAS_W + 'x' + ATLAS_H, '2048x1024');
    assert.deepEqual(canvas.sizes, ['2048x1024', '1024x512']);
    for (const words of ['고대토스트', '붕어빵·호떡', '안암 포장마차', '고시촌 분식', '애기능 컵밥', '영업중', '우동']) assert.ok(canvas.texts.includes(words), words);
    for (const s of STALL_SITES) {
      const i = canvas.texts.findIndex((t, k) => t === s.menu && canvas.texts[k + 1] === s.priceWon.toLocaleString('ko-KR'));
      assert.ok(i >= 0, s.menu + ' costs the same on the board and at the counter');
    }
    const once = canvas.texts.length;
    for (let i = 0; i < 50; i++) mod.system!.updateFonts(() => false);
    assert.equal(canvas.texts.length, once);
    for (let i = 0; i < 100; i++) mod.system!.updateFonts(() => true);
    assert.equal(canvas.texts.length, once * 2);
    mod.dispose();
  } finally { canvas.restore(); }
  assert.equal(createStallAtlas().painted, false, 'without a canvas plain colours stand in');
});

test('14. cloth, signs and bulbs glow through the emissive map from night 0.45 on and are off by day', async () => {
  const { v, mod } = await shown();
  const materials = mod.system!.meshes.map((m) => m.material as MeshStandardNodeMaterial);
  const sheets = materials.find((m) => m.name.endsWith('.sheets'))!;
  assert.ok(sheets.emissiveMap && sheets.map);
  for (const m of materials) assert.ok(m.emissive.r > m.emissive.g && m.emissive.g > m.emissive.b, m.name + ' shines warm');
  const step = (night: number): number[] => {
    v.environment.night = night;
    mod.frame!.animate!(FRAME);
    return materials.map((m) => m.emissiveIntensity);
  };
  for (const day of [0, 0.2, LAMPS_ON_AT - 0.001, Number.NaN, -1]) assert.deepEqual(step(day), [0, 0, 0, 0], 'night ' + day);
  const dusk = step(LAMPS_ON_AT);
  const night = step(1);
  dusk.forEach((d, i) => { assert.ok(d > 0 && night[i]! > d); });
  assert.deepEqual(step(Infinity), night);
  assert.deepEqual(step(0), [0, 0, 0, 0], 'off again in the morning');
  assert.equal(LAMPS_ON_AT, 0.45);
  for (let n = LAMPS_ON_AT; n < 1; n += 0.01) assert.ok(lampStrength(n + 0.01) >= lampStrength(n) && lampStrength(n) <= 1);
  mod.dispose();
});

test('15. stalls beyond 120 m are left out, and each instance shows its own stall', async () => {
  const { v, mod } = await shown();
  const system = mod.system!;
  const stand = (x: number, z: number): void => {
    v.camera.position.set(x, 400, z);
    mod.frame!.stream!(FRAME);
  };
  const m = new Matrix4();
  assert.equal(CULL_DISTANCE_M, 120);
  for (const s of STALL_SITES) {
    stand(s.x + CULL_DISTANCE_M - 0.5, s.z);
    assert.ok(system.visibleStalls.some((p) => p.site === s), s.id + ' within reach, whatever the height');
    for (const mesh of system.meshes) {
      assert.equal(mesh.count, system.visibleStalls.length);
      system.visibleStalls.forEach(({ site }, i) => {
        mesh.getMatrixAt(i, m);
        const p = new Vector3().setFromMatrixPosition(m);
        assert.ok(Math.hypot(p.x - site.x, p.z - site.z) < 1e-3, site.id);
        assert.equal(mesh.geometry.getAttribute('aStall').getX(i), site.index);
      });
      assert.ok(mesh.boundingBox!.containsPoint(new Vector3(s.x, system.footY(s) + 1, s.z)));
    }
    const before = system.visibleStalls.length;
    stand(Number.NaN, Infinity);
    assert.equal(system.visibleStalls.length, before, 'a broken camera changes nothing');
    stand(s.x + CULL_DISTANCE_M + 0.5, s.z);
    assert.ok(!system.visibleStalls.some((p) => p.site === s), s.id + ' out of reach');
  }
  stand(5000, 5000);
  assert.equal(system.stats().visibleDrawCalls, 0);
  assert.ok(system.meshes.every((q) => !q.visible));
  mod.dispose();
});

test('16. a map without numbers gives no matrix without numbers', async () => {
  const v = view();
  Object.assign(v.services, { world: { ground: () => ({ y: Number.NaN }), terrainHeight: () => Infinity } });
  const { mod } = await shown(v);
  for (const { matrix } of mod.system!.placements) assert.ok(matrix.elements.every(Number.isFinite));
  for (const mesh of mod.system!.meshes) assert.ok([...mesh.geometry.getAttribute('position').array].every(Number.isFinite), mesh.name);
  mod.dispose();
  const s = STALL_SITES[0]!;
  assert.equal(nearestStall({ x: Number.NaN, y: 0, z: s.z }, () => 0), null);
  assert.equal(nearestStall({ x: s.x, y: Infinity, z: s.z }, () => 0), null);
  assert.equal(nearestStall({ x: s.x, y: 0, z: s.z }, () => 0), s);
  assert.equal(nearestStall({ x: s.x, y: 5, z: s.z }, () => 0), null, 'another level');
});

test('17. dispose() frees every geometry, material and picture once, and may run twice', async () => {
  const { v, mod } = await shown();
  const system = mod.system!;
  const things = new Set<BufferGeometry | Material | Texture | InstancedMesh>();
  for (const m of system.meshes) {
    const material = m.material as MeshStandardNodeMaterial;
    for (const t of [m, m.geometry, material, material.map, material.emissiveMap]) if (t) things.add(t);
  }
  assert.equal(things.size, 4 * 3 + 2);
  let freed = 0;
  for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed++; });
  mod.dispose();
  mod.dispose();
  system.dispose();
  assert.equal(freed, things.size);
  assert.equal(v.scene.children.length, 0);
  assert.equal(mod.system, null);
  mod.frame!.stream!(FRAME);
  mod.frame!.animate!(FRAME);
  mod.tick!.script!(TICK);
  mod.tick!.resolve!(TICK);
  await mod.init();
  assert.equal(v.scene.children.length, 1, 'and may start again');
  mod.dispose();
});

// ---- eating, in the real Game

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

/** The game without a screen: map, physics, keys, player and rules, with the stalls in their place behind them. */
async function play(over: Over = {}, storage = new Map<string, string>()) {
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
  const mod = createAnamFoodStalls(s);
  const g: { other: Services['hud']['prompt'] } = { other: null };
  const other: GameModule = { name: 'other', async init() {}, tick: { resolve() { if (g.other) s.hud.prompt = g.other; } }, dispose() {} };
  const modules = [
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
    /** Puts the player in front of a stall. */
    at(site: StallSite, distance = 1.7): void {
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
    health: (): number => entities.get(entities.playerId)!.health,
    toast: (title: string) => s.hud.toasts.find((q) => q.title === title),
    saved(): SaveV1 {
      const r = s.save.read();
      assert.equal(r.status, 'ok');
      return (r as { save: SaveV1 }).save;
    },
    others: () => paid.filter((p) => p.reason !== 'anam_food_stalls'),
    paid: (): number[] => paid.filter((p) => p.reason === 'anam_food_stalls').map((p) => p.delta),
    end(): void {
      deaf();
      for (const m of [...modules].reverse()) m.dispose();
      assert.deepEqual(errors, []);
    },
  });
}

test('18. the prompt with food and price comes within 2.6 m and not beyond', async () => {
  const g = await play();
  for (const site of STALL_SITES) {
    g.at(site, EAT_RADIUS_M + 0.15);
    assert.notEqual(g.s.hud.prompt?.text, promptOf(site));
    g.at(site, EAT_RADIUS_M - 0.15);
    assert.deepEqual(g.s.hud.prompt, { key: 'E', text: promptOf(site) }, site.id);
    for (const m of g.s.hud.markers) assert.ok(Math.hypot(m.position.x - site.x, m.position.z - site.z) >= MIN_SPOT_CLEARANCE_M, site.id + ' is too close to ' + m.id);
  }
  g.at(STALL_SITES[0]!, EAT_RADIUS_M + 0.15);
  g.press();
  assert.deepEqual(g.paid(), [], 'E does nothing out of reach');
  g.end();
});

test('19. E pays the price, gives the health back, says so, makes a sound and saves the bit', async () => {
  const g = await play({ money: 10000, health: 40 });
  const site = STALL_SITES[2]!;
  g.at(site);
  const before = g.health();
  g.heard.length = 0;
  g.press();
  assert.deepEqual(g.paid(), [-4500]);
  assert.equal(g.s.hud.money, 5500);
  assert.ok(Math.abs(g.health() - before - 35) < 1, 'health ' + before + ' -> ' + g.health());
  const toast = g.toast(site.menu);
  assert.ok(toast && toast.tone === 'good' && toast.body.includes(site.lines[0]) && toast.body.includes('체력 +35') && toast.body.includes('1/5'), JSON.stringify(g.s.hud.toasts));
  assert.deepEqual(g.heard, ['relief']);
  assert.equal(g.saved().progress[TASTED_KEY], 1 << 2);
  assert.equal(g.saved().player.money, 5500);
  assert.equal(g.mod.tasted, 1 << 2);
  g.end();
});

test('20. without enough money nothing changes, and the stall says it kindly', async () => {
  const g = await play({ money: 1500, health: 40 });
  const site = STALL_SITES[1]!;
  g.at(site);
  const before = g.health();
  g.heard.length = 0;
  g.press();
  assert.deepEqual(g.paid(), []);
  assert.equal(g.s.hud.money, 1500);
  assert.ok(g.health() - before < 1);
  const toast = g.toast(site.label);
  assert.ok(toast && toast.body.includes('잔액이 부족합니다') && toast.body.includes('₩500') && toast.tone === 'bad', JSON.stringify(g.s.hud.toasts));
  assert.deepEqual(g.heard, ['error']);
  assert.equal(g.mod.tasted, 0);
  assert.equal(g.game.g.progress[TASTED_KEY], undefined);
  g.end();
  const exact = await play({ money: 2000 });
  exact.at(site);
  exact.press();
  assert.equal(exact.s.hud.money, 0, 'the exact sum is enough');
  assert.equal(exact.mod.tasted, 1 << 1);
  exact.end();
});

test('21. health ends at 100, and broken health is repaired', async () => {
  const g = await play({ health: 90 });
  g.at(STALL_SITES[4]!);
  g.press();
  assert.equal(g.health(), 100);
  g.step(90);
  g.press();
  assert.equal(g.health(), 100);
  assert.ok(g.s.hud.toasts.some((t) => t.body.includes('체력은 이미 가득합니다')), JSON.stringify(g.s.hud.toasts));
  g.s.entities.mutate(g.s.entities.playerId, 'script', (e) => { e.health = Number.NaN; });
  g.step(70);
  g.press();
  assert.equal(g.health(), 30);
  g.end();
});

test('22. a second bite waits for a second, pays again and counts once', async () => {
  const g = await play();
  const site = STALL_SITES[0]!;
  g.at(site);
  g.press();
  assert.ok(g.s.hud.prompt === null);
  g.press();
  assert.deepEqual(g.paid(), [-3500], 'two quick presses pay once');
  g.step(70);
  assert.deepEqual(g.s.hud.prompt, { key: 'E', text: promptOf(site) });
  g.press();
  assert.deepEqual(g.paid(), [-3500, -3500]);
  assert.equal(g.mod.tasted, 1);
  assert.equal(g.mod.last?.fresh, false);
  assert.ok(g.s.hud.toasts.some((t) => t.body.includes(site.lines[1])));
  g.end();
});

test('23. a prompt of another module goes first and keeps the key', async () => {
  const g = await play();
  g.other = { key: 'E', text: '학생에게 말 걸기' };
  g.at(STALL_SITES[3]!);
  assert.deepEqual(g.s.hud.prompt, g.other);
  g.press();
  assert.deepEqual(g.paid(), []);
  g.other = null;
  g.step();
  assert.deepEqual(g.s.hud.prompt, { key: 'E', text: promptOf(STALL_SITES[3]!) });
  // Somebody who comes later in the tick has put another prompt over it.
  g.s.hud.prompt = { key: 'E', text: '강아지 쓰다듬기' };
  g.press();
  assert.deepEqual(g.paid(), [], 'the key belongs to the prompt on the screen');
  g.step();
  g.press();
  assert.deepEqual(g.paid(), [-3000]);
  g.end();
});

test('24. missions, pursuit, warnings, vehicles, falls, menus, the codex, photo mode and an open notice close the stall', async () => {
  const g = await play();
  const site = STALL_SITES[0]!;
  const { s, game } = g;
  const me = s.entities.playerId;
  g.at(site);
  const pursue = (state: string) => () => { (s.sim.pursuit as { state: string }).state = state; };
  const screen = (name: Services['hud']['screen']) => () => { s.hud.screen = name; };
  const page = (selector: string) => () => { Object.defineProperty(globalThis, 'document', { value: { querySelector: (q: string) => (q.includes(selector) ? {} : null) }, configurable: true }); };
  const noPage = (): void => { delete (globalThis as { document?: unknown }).document; };
  const running = (id: string | null) => () => { Object.defineProperty(game.missions, 'running', { get: () => id, configurable: true }); };
  const busy: Record<string, readonly [on: () => void, off: () => void]> = {
    mission: [running('race'), () => { delete (game.missions as { running?: unknown }).running; }],
    chase: [pursue('chasing'), pursue('none')],
    search: [pursue('searching'), pursue('none')],
    warning: [() => { game.warning.reset(60); }, () => { game.warning.reset(0); }],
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
    assert.equal(s.hud.prompt?.text, promptOf(site), 'before ' + name);
    on();
    g.step(2);
    assert.equal(g.mod.near, null, name);
    if (s.hud.screen === 'playing') assert.notEqual(s.hud.prompt?.text, promptOf(site), name);
    g.press();
    assert.deepEqual(g.paid(), [], name);
    off();
    g.step(4);
  }
  // From the seat of a vehicle, looked at through the module alone.
  const real = s.entities.get(me)!;
  const { get } = s.entities;
  (s.entities as { get: typeof get }).get = (id) => (id === me ? { ...real, vehicle: 7 as never } : get.call(s.entities, id));
  s.hud.prompt = null;
  g.mod.tick!.script!(TICK);
  g.mod.tick!.resolve!(TICK);
  assert.equal(s.hud.prompt, null, 'nothing is sold into a car');
  (s.entities as { get: typeof get }).get = get;
  g.end();
});

test('25. the fifth stall pays 5,000 won and the title once, in the same save, and a new start knows it', async () => {
  const g = await play({ money: 20000 });
  const prices = STALL_SITES.map((s) => -s.priceWon);
  for (const [i, site] of STALL_SITES.entries()) {
    assert.equal(g.toast(COMPLETE_TITLE), undefined);
    g.at(site);
    g.press();
    assert.equal(g.mod.last?.count, i + 1, site.id);
    assert.deepEqual(g.paid(), [...prices.slice(0, i + 1), ...(i === 4 ? [COMPLETE_REWARD_WON] : [])]);
    if (i < 4) g.step(70);
  }
  assert.equal(COMPLETE_REWARD_WON, 5000);
  assert.equal(COMPLETE_TITLE, '안암 야식 미식가');
  const toast = g.toast(COMPLETE_TITLE);
  assert.ok(toast && toast.body.includes('₩5,000') && toast.tone === 'good', JSON.stringify(g.s.hud.toasts));
  assert.equal(g.heard.filter((c) => c === 'receipt').length, 1);
  // The codex pays for places it sees for the first time. Nobody else has paid anything.
  assert.ok(g.others().every((p) => p.reason.startsWith('campus_codex')), JSON.stringify(g.others()));
  const balance = 20000 - 17000 + 5000 + g.others().reduce((n, p) => n + p.delta, 0);
  assert.equal(g.s.hud.money, balance);
  assert.equal(g.saved().progress[TASTED_KEY], ALL_TASTED);
  assert.equal(g.saved().player.money, balance, 'bit and money are in the same save');
  assert.equal(load(g.s.save).status, 'loaded');
  g.step(70);
  g.press();
  assert.equal(g.paid().filter((d) => d > 0).length, 1, 'the reward comes once');
  g.end();

  const later = await play({}, g.storage);
  assert.equal(later.mod.tasted, ALL_TASTED);
  later.at(STALL_SITES[1]!);
  later.press();
  assert.deepEqual(later.paid(), [-2000], 'no second reward after loading');
  later.end();
});

test('26. damaged values count as nothing eaten', () => {
  for (const v of [undefined, null, 'x', Number.NaN, -1, 1.5, ALL_TASTED + 1, Infinity]) assert.equal(tastedMask(v), 0, String(v));
  assert.equal(ALL_TASTED, 31);
  assert.equal(tastedMask(31), 31);
  assert.equal(countTasted(0b10101), 3);
  assert.equal(PAY_REASON, 'anam_food_stalls');
  assert.equal(TASTED_KEY, 'stalls.tasted');
});

test('27. reset() forgets the old game and its prompt', async () => {
  const g = await play();
  g.at(STALL_SITES[0]!);
  g.press();
  assert.equal(g.mod.tasted, 1);
  g.mod.reset!(1);
  assert.equal(g.mod.tasted, 0);
  assert.equal(g.mod.near, null);
  assert.equal(g.mod.last, null);
  g.end();
});

test('28. the wiring patch adds one import and one entry right after campusBoards', () => {
  const patch = text('patches/w13_anam_food_stalls_wiring.patch');
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = patch.split('\n').filter((l) => /^[+-](?![+-])/.test(l));
  const added = lines.filter((l) => l.startsWith('+')).map((l) => l.slice(1));
  const removed = lines.filter((l) => l.startsWith('-')).map((l) => l.slice(1));
  assert.equal(added[0], "import { createModule as anamFoodStalls } from '../places/anam_food_stalls/module.ts';");
  assert.equal(added.length, 2);
  assert.deepEqual(removed, [added[1]!.replace('campusBoards, anamFoodStalls,', 'campusBoards,')]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('anamFoodStalls')) {
    assert.match(modules, /campusBoards, (?:campusPosterPillars, )?anamFoodStalls,/);
    assert.equal(modules.split('anamFoodStalls').length - 1, 2);
  } else if (modules.includes(removed[0]!)) execFileSync('git', ['apply', '--check', 'patches/w13_anam_food_stalls_wiring.patch'], { cwd: ROOT, stdio: 'pipe' });
});
