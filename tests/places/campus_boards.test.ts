/**
 * GameModule 'campus_boards': places on the real map, the look in its budget, and reading with the real Game, player and keys.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardMaterial, Texture } from 'three/webgpu';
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
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameEvents } from '../../src/contracts/events.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { EXTENT, furnitureOf } from '../../src/city/props/furniture.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { inspect } from '../../src/gameplay/inspect.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { createNpcInteractions } from '../../src/gameplay/npc_interactions/module.ts';
import { PHOTO_CHALLENGE_CSS } from '../../src/gameplay/photo_challenge/toast.ts';
import { frameOf, inFrame } from '../../src/gameplay/sandbox/interiors.ts';
import { BOARDS, PLACES } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as createPhysics } from '../../src/physics/module.ts';
import { FLORA_SITES } from '../../src/places/campus_flora/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { createLandmark as hanaSci } from '../../src/places/hana_sci/place.ts';
import { SITES as HANA_SITES } from '../../src/places/hana_sci/sites.ts';
import { WorldClearanceIndex, orientedBoxSamplePoints } from '../../src/places/landmark_craft/clearance.ts';
import { createHall } from '../../src/places/media_jeonggyeong/landmark.ts';
import { HALLS } from '../../src/places/media_jeonggyeong/module.ts';
import { site as centralLibrary } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as lgPosco } from '../../src/places/posco_lib/generated/lg_posco.ts';
import { createLandmark as poscoLib } from '../../src/places/posco_lib/landmark.ts';
import { site as samsung } from '../../src/places/sk_samsung/generated/samsung_centennial.ts';
import { site as skFuture } from '../../src/places/sk_samsung/generated/sk_future.ts';
import { createLandmark as skSamsung } from '../../src/places/sk_samsung/landmark.ts';
import { STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import {
  ALL_READ,
  ATLAS_H,
  ATLAS_W,
  BOARD_COUNT,
  BOARD_SITES,
  CARD_CSS,
  CLOSE_PROMPT,
  COLLECTION_TITLE,
  COMPLETE_REWARD_WON,
  CULL_DISTANCE_M,
  FOOT_DEPTH_M,
  HALF_D_M,
  HALF_W_M,
  LEAVE_RADIUS_M,
  MAX_DRAW_CALLS,
  MIN_ROAD_CLEARANCE_M,
  MIN_SPOT_CLEARANCE_M,
  MODULE_NAME,
  NOTICES,
  POST_X_M,
  READ_KEY,
  READ_PROMPT,
  READ_RADIUS_M,
  countRead,
  createCampusBoards,
  createModule,
  createPosterAtlas,
  lampLight,
  readMask,
} from '../../src/places/campus_boards/index.ts';
import type { BoardSite, CampusBoardsModule } from '../../src/places/campus_boards/index.ts';
import { loadIndex, loadWorld } from '../city/helpers.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');
const world = loadWorld();
const city = loadIndex(world);
const index = new WorldClearanceIndex(world);
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };

type Spot = readonly [x: number, z: number];
const corners = (s: BoardSite): readonly Spot[] => orientedBoxSamplePoints(s.x, s.z, HALF_W_M, HALF_D_M, s.yaw);
const ahead = (s: BoardSite, d: number): Spot => [s.x + Math.sin(s.yaw) * d, s.z + Math.cos(s.yaw) * d];
/** Distance from a point to the footprint of a board, 0 inside. */
function gapTo(s: BoardSite, x: number, z: number): number {
  const dx = x - s.x;
  const dz = z - s.z;
  const u = Math.abs(dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw));
  const v = Math.abs(dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw));
  return Math.hypot(Math.max(0, u - HALF_W_M), Math.max(0, v - HALF_D_M));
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
  camera.position.set(BOARD_SITES[0]!.x, 20, BOARD_SITES[0]!.z);
  const environment = { night: 0, clockMinutes: 780 };
  const physicsCalls: string[] = [];
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); } });
  const save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const entities = { playerId: 1, get: () => null };
  return { services: { world, scene, camera, environment, physics, save, entities, hud: emptyHud() } as unknown as Services, scene, camera, environment, physicsCalls };
}
async function shown(v = view()): Promise<{ v: View; mod: CampusBoardsModule }> {
  const mod = createCampusBoards(v.services, { headless: true });
  await mod.init();
  return { v, mod };
}

// ---- places

test('1. campus_boards is a module of its own and init() may run twice', async () => {
  const v = view();
  const mod = createModule(v.services);
  assert.equal(mod.name, 'campus_boards');
  await mod.init();
  await mod.init();
  assert.equal(v.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
  mod.dispose();
});

test('2. eight boards at the eight places, each with a notice of its own', () => {
  assert.deepEqual(BOARD_SITES.map((s) => s.label), ['민주광장', '중앙광장 지하', '본관 산책로', '정경·문과대', '애기능 학생회관', '안암병원 정원', '법후 초입', '참살이길']);
  assert.deepEqual(BOARD_SITES.map((s) => s.index), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(new Set(BOARD_SITES.map((s) => s.id)).size, 8);
  assert.equal(NOTICES.length, 8);
  assert.equal(new Set(NOTICES.map((n) => n.title)).size, 8);
  assert.equal(new Set(NOTICES.map((n) => n.body.join())).size, 8);
  for (const n of NOTICES) assert.ok(n.body.length >= 3 && n.body.join('').length >= 90, n.title);
});

test('3. every footprint stands on dry ground outdoors, clear of buildings, stairs and openings in the terrain', () => {
  for (const s of BOARD_SITES) {
    for (const [x, z] of corners(s)) {
      assert.equal(world.buildingAt(x, z), null, s.id);
      const g = world.ground(x, z);
      assert.ok(g && Number.isFinite(g.y) && !['water', 'indoor', 'stairs', 'ice'].includes(g.surface), s.id + ' on ' + g?.surface);
      assert.ok(!onSteps(city, x, z, 0.4) && !city.open(x, z), s.id + ' on stairs');
    }
    assert.ok(index.boxBuildingDistance(s.x, s.z, HALF_W_M, HALF_D_M, s.yaw) >= 1.5, s.id);
    assert.equal(index.boxInHole(s.x, s.z, HALF_W_M, HALF_D_M, s.yaw, 0.5), false, s.id);
  }
});

test('4. every footprint keeps 1.8 m from every road for cars', () => {
  for (const s of BOARD_SITES) {
    const d = index.boxRoadEdgeDistance(s.x, s.z, HALF_W_M, HALF_D_M, s.yaw);
    assert.ok(d >= MIN_ROAD_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from the kerb');
    for (const [x, z] of corners(s)) assert.ok(city.roadEdge(x, z) >= MIN_ROAD_CLEARANCE_M, s.id + ' by the index of the city');
  }
});

test('5. the drive from 안암오거리 to 참살이길 stays free', () => {
  for (const s of BOARD_SITES) assert.equal(index.touchesOgeoriChamsariCorridor(s.x, s.z, HALF_W_M, HALF_D_M, s.yaw), false, s.id);
});

/** Spots inside the buildings, from the anchors that the places register. Nothing is loaded. */
function indoorSpots(): { id: string; at: Spot }[] {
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
    return plan.spots.map((q) => ({ id: 'interiors:' + q.id, at: inFrame(frame, q.at[0], q.at[2]) as Spot }));
  });
}
interface Named { readonly id: string; readonly at: Spot }
function existingSpots(): Record<string, Named[]> {
  const read = (n: string) => JSON.parse(text('public/content/' + n + '.json'));
  const map = read('map') as Record<string, unknown>;
  const list = (key: string): Named[] => map[key] as Named[];
  const missions = ['side', 'story'].flatMap((d) => readdirSync(new URL('public/content/' + d + '/', ROOT)).filter((f) => f !== 'index.json').map((f) => read(d + '/' + f.replace('.json', '')) as Partial<Named>));
  const events = (read('events/world_events') as { events: { id: string; at: string; spots: Record<string, { x: number; z: number }> }[] }).events;
  return {
    world_interactions: allInteractionPoints().map((p) => ({ id: p.id, at: p.at })),
    ku_activities: (read('ku_activities') as { activities: Named[] }).activities,
    interiors: indoorSpots(),
    maps: BOARDS.map(([x, z, yaw], i) => ({ id: 'map:' + i, at: [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1] })),
    eats: list('eats'),
    street_life: [{ id: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] }, ...list('cats')],
    campus_animals: allHabitatSpots().map((h) => ({ id: h.id + ' ' + h.role, at: h.at })),
    town: ['kiosks', 'wardrobes', 'tigers', 'shops', 'goods', 'homes', 'rides', 'rumors'].flatMap(list).concat([map.statue as Named, { id: 'jeon', at: (map.jeon as Named).at }], (map.travel as { stops: Named[] }[]).flatMap((t) => t.stops)),
    missions: [...(read('activities') as Named[]), ...missions.filter((m): m is Named => m.at !== undefined)],
    dynamic_events: events.map((e) => ({ id: e.id, at: [e.spots[e.at]!.x, e.spots[e.at]!.z] })),
  };
}

test('6. every board keeps 3 m from every spot that answers E', () => {
  const groups = existingSpots();
  for (const [name, spots] of Object.entries(groups)) {
    assert.ok(spots.length > 0, name + ' has spots');
    for (const p of spots) {
      for (const s of BOARD_SITES) {
        const d = Math.hypot(p.at[0] - s.x, p.at[1] - s.z);
        assert.ok(d >= MIN_SPOT_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + name + ' ' + p.id);
      }
    }
  }
  assert.ok(Object.values(groups).flat().length > 450);
  assert.ok(DOG_SPECS.length === 3);
});

test('7. no board touches monuments, plants, statues, trees, lamps or benches', () => {
  for (const s of BOARD_SITES) {
    for (const q of [...allCampusMonumentSites(), ...FLORA_SITES]) assert.ok(gapTo(s, q.x, q.z) > Math.hypot(q.halfW, q.halfD) + 0.3, s.id + ' touches ' + q.id);
    for (const q of STANDS) assert.ok(gapTo(s, q.x, q.z) > 2, s.id + ' touches ' + q.id);
    const cx = Math.floor(s.x / 128);
    const cz = Math.floor(s.z / 128);
    for (let i = -1; i <= 1; i++) {
      for (let k = -1; k <= 1; k++) {
        const key = cx + i + '_' + (cz + k);
        const { trees, props } = cityThings(city, key);
        for (const q of [...trees, ...props]) assert.ok(gapTo(s, q.x, q.z) > 0.6, s.id + ' touches something at ' + q.x.toFixed(1) + ', ' + q.z.toFixed(1));
        for (const q of furnitureOf(city, key)) assert.ok(gapTo(s, q.x, q.z) > Math.hypot(EXTENT[q.kind][0], EXTENT[q.kind][1]) + 0.3, s.id + ' touches a ' + q.kind);
      }
    }
  }
});

test('8. a path passes in front of every board, and nobody has to walk around it', () => {
  const ways = world.roads.filter((r) => !r.tunnel && ['footway', 'path', 'pedestrian', 'sidewalk', 'cycleway'].includes(r.kind));
  for (const s of BOARD_SITES) {
    let near = Infinity;
    let edge = Infinity;
    let front = -1;
    for (const r of ways) {
      for (let i = 1; i < r.points.length; i++) {
        const a = r.points[i - 1]!;
        const b = r.points[i]!;
        const foot = (x: number, z: number): Spot => {
          const q = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
          const t = q > 0 ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / q)) : 0;
          return [a.x + t * (b.x - a.x), a.z + t * (b.z - a.z)];
        };
        const [fx, fz] = foot(s.x, s.z);
        const d = Math.hypot(fx - s.x, fz - s.z);
        if (d < near) {
          near = d;
          front = ((fx - s.x) * Math.sin(s.yaw) + (fz - s.z) * Math.cos(s.yaw)) / d;
        }
        for (const [x, z] of corners(s)) {
          const [gx, gz] = foot(x, z);
          edge = Math.min(edge, Math.hypot(gx - x, gz - z) - r.width / 2);
        }
      }
    }
    assert.ok(near < 7 && front > 0.7, s.id + ': path ' + near.toFixed(1) + ' m away, ahead ' + front.toFixed(2));
    assert.ok(edge > 0.05, s.id + ' reaches ' + edge.toFixed(2) + ' m into a path');
    const y = world.ground(s.x, s.z)!.y;
    for (const d of [1, 1.5, 2, 2.5]) {
      const [x, z] = ahead(s, d);
      assert.equal(world.buildingAt(x, z), null, s.id);
      assert.ok(index.roadEdgeDistance(x, z) > 0.5, s.id + ': readers would stand on the road');
      assert.ok(Math.abs(world.ground(x, z)!.y - y) < 0.5, s.id + ' has a step in front');
    }
  }
});

test('9. feet reach the ground on both sides of every board', async () => {
  const { mod } = await shown();
  for (const { site, y } of mod.system!.placements) {
    for (const side of [-1, 1]) {
      const g = world.ground(site.x + side * POST_X_M * Math.cos(site.yaw), site.z - side * POST_X_M * Math.sin(site.yaw))!.y;
      assert.ok(y - g >= -1e-6 && y - g < FOOT_DEPTH_M - 0.1, site.id + ' floats by ' + (y - g).toFixed(2) + ' m');
    }
  }
  mod.dispose();
});

// ---- look

test('10. budget: four instanced meshes, no point light, no shadow casting, no collider', async () => {
  const { v, mod } = await shown();
  const { meshes } = mod.system!;
  assert.ok(meshes.length <= MAX_DRAW_CALLS && MAX_DRAW_CALLS === 4);
  let drawables = 0;
  mod.system!.root.traverse((o) => {
    if ((o as { isMesh?: boolean }).isMesh) {
      drawables++;
      assert.ok(o instanceof InstancedMesh, o.name);
      assert.equal(o.castShadow, false, o.name);
      assert.equal(Array.isArray(o.material), false, o.name + ' is one draw call');
    }
  });
  assert.equal(drawables, meshes.length);
  assert.equal(mod.system!.stats().drawCalls, meshes.length);
  assert.equal(mod.system!.stats().pointLightCount, 0);
  assert.deepEqual(v.physicsCalls, []);
  const triangles = meshes.reduce((n, m) => n + m.geometry.attributes.position!.count / 3, 0);
  assert.ok(triangles < 2500, triangles + ' triangles per board');
  mod.dispose();
});

interface Painted { readonly texts: string[]; readonly sizes: string[]; restore(): void }
/** A canvas that writes down what is written on it. */
function recordCanvas(): Painted {
  const texts: string[] = [];
  const sizes: string[] = [];
  const g = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }), fillText: (t: string) => { texts.push(t); } } as Record<string, unknown>, {
    get: (o, k: string) => o[k] ?? (() => {}),
    set: () => true,
  });
  const page = globalThis as { OffscreenCanvas?: unknown };
  const had = page.OffscreenCanvas;
  page.OffscreenCanvas = class {
    constructor(w: number, h: number) { sizes.push(w + 'x' + h); }
    getContext(): unknown { return g; }
  };
  return { texts, sizes, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}

test('11. the atlas is 2048 x 1024 and shows all eight posters and signs, drawn again once when the fonts arrive', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.deepEqual(canvas.sizes, ['2048x1024']);
    assert.equal(ATLAS_W + 'x' + ATLAS_H, '2048x1024');
    const all = canvas.texts.join(' ').replaceAll(' ', '');
    for (const words of ['입실렌티', '관현악단·밴드부 신입 모집', '4.18 구국대장정', '시험기간 열람실 매너', '다람쥐 먹이 금지', '참살이 야식 동아리', '법후 고시식당 식단표', '안암 자취방 구함']) {
      assert.ok(all.includes(words.replaceAll(' ', '')), words);
      assert.ok(NOTICES.some((n) => n.poster === words), words);
    }
    for (const s of BOARD_SITES) assert.ok(canvas.texts.includes(s.label + ' 게시판'), s.label);
    const once = canvas.texts.length;
    for (let i = 0; i < 50; i++) mod.system!.updateFonts(() => false);
    assert.equal(canvas.texts.length, once);
    for (let i = 0; i < 100; i++) mod.system!.updateFonts(() => true);
    assert.equal(canvas.texts.length, once * 2);
    mod.dispose();
  } finally { canvas.restore(); }
  assert.equal(createPosterAtlas().painted, false, 'without a canvas a plain colour stands in');
});

test('12. a lamp lights the board at night through the emissive map and is off by day', async () => {
  const { v, mod } = await shown();
  const lit = mod.system!.meshes.map((m) => m.material as MeshStandardMaterial).filter((m) => m.emissiveMap);
  assert.equal(lit.length, 2, 'posters and cork');
  const step = (night: number): number[] => {
    v.environment.night = night;
    mod.frame!.animate!(FRAME);
    return lit.map((m) => m.emissiveIntensity);
  };
  assert.deepEqual(step(0), [0, 0]);
  const dusk = step(0.5);
  const night = step(1);
  dusk.forEach((d, i) => { assert.ok(d > 0 && night[i]! > d); });
  for (const m of lit) assert.ok(m.emissive.r > m.emissive.g && m.emissive.g > m.emissive.b, 'warm light');
  assert.deepEqual(step(Number.NaN), [0, 0]);
  assert.ok(lampLight(0.5, 0.88) > lampLight(0.5, 0.5) && lampLight(0.5, 0.5) > lampLight(0.5, 0.05), 'light comes from above');
  assert.equal(lampLight(0.5, 1), 1, 'the lamp itself');
  mod.dispose();
});

test('13. boards beyond 110 m are left out, and the others keep their own posters', async () => {
  const { v, mod } = await shown();
  const system = mod.system!;
  const stand = (x: number, z: number): void => {
    v.camera.position.set(x, 400, z);
    mod.frame!.stream!(FRAME);
  };
  const m = new Matrix4();
  for (const s of BOARD_SITES) {
    stand(s.x + CULL_DISTANCE_M - 0.5, s.z);
    assert.ok(system.visibleBoards.some((p) => p.site === s), s.id + ' within reach, whatever the height');
    for (const mesh of system.meshes) {
      assert.equal(mesh.count, system.visibleBoards.length);
      system.visibleBoards.forEach(({ site }, i) => {
        mesh.getMatrixAt(i, m);
        const at = new Vector3().setFromMatrixPosition(m);
        assert.ok(Math.hypot(at.x - site.x, at.z - site.z) < 1e-3, site.id);
        const cells = mesh.geometry.getAttribute('aBoard');
        if (cells) assert.equal(cells.getX(i), site.index);
      });
    }
    stand(s.x + CULL_DISTANCE_M + 0.5, s.z);
    assert.ok(!system.visibleBoards.some((p) => p.site === s), s.id + ' out of reach');
  }
  stand(5000, 5000);
  assert.equal(system.stats().visibleDrawCalls, 0);
  assert.ok(system.meshes.every((q) => !q.visible));
  mod.dispose();
});

test('14. dispose() frees every geometry, material and picture once, and may run twice', async () => {
  const { v, mod } = await shown();
  const system = mod.system!;
  const things = new Set<BufferGeometry | Material | Texture | InstancedMesh>();
  for (const m of system.meshes) {
    const material = m.material as MeshStandardMaterial;
    for (const t of [m, m.geometry, material, material.map, material.emissiveMap]) if (t) things.add(t);
  }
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
  mod.tick!.resolve!({ tick: 1, dt: 1 / 60, timeS: 0 });
});

// ---- reading, in the real Game

const contentFile = (n: string): unknown => JSON.parse(text('public/content/' + n + '.json'));
const CONTENT = checkContent({
  activities: contentFile('activities'), map: contentFile('map'), opening: contentFile('opening'),
  missions: ['story', 'side'].flatMap((d) => (contentFile(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: contentFile(d + '/' + n) }))),
}, contentSpecs);
const quiet = Object.fromEntries(CONTENT.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done', step: 0, best: 1 }]));
/** A save after the opening, in which no mission starts by itself. */
const freeGame = (over: { money?: number; progress?: Record<string, number> } = {}): SaveV1 => ({
  version: 1, seed: 7, savedAt: '2026-12-23T00:00:00.000Z', clockMinutes: 780, collectibles: [], unlockedRespawns: [],
  missions: { opening: { state: 'done', step: 10, best: 1 }, ...quiet } as SaveV1['missions'], progress: over.progress ?? {},
  player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: over.money ?? 5000, credits: 0, warningPoints: 0 },
});

interface Play {
  readonly s: Services;
  readonly mod: CampusBoardsModule;
  readonly storage: Map<string, string>;
  /** A prompt that some other module shows, or null. */
  other: Services['hud']['prompt'];
  /** Puts the player in front of a board. */
  at(site: BoardSite, distance: number): Promise<void>;
  go(x: number, z: number, yaw?: number): Promise<void>;
  step(ticks?: number): Promise<void>;
  press(): Promise<void>;
  saved(): SaveV1;
  paid(): number[];
  errors(): unknown[];
  end(): void;
}
/** The game without a screen: map, physics, keys, player and rules, with campus_boards in its place behind them. */
async function play(over: Parameters<typeof freeGame>[0] = {}, storage = new Map<string, string>()): Promise<Play> {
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
  const paid: number[] = [];
  events.on('money.changed', (e: GameEvents['money.changed']) => { if (e.reason === 'campus_boards') paid.push(e.delta); });

  const camera = createCamera(s, () => { input.frame(); });
  const body = createPlayer(s, camera.rig);
  const mod = createCampusBoards(s, { headless: true });
  const g: Pick<Play, 'other'> = { other: null };
  const other: GameModule = { name: 'other', async init() {}, tick: { resolve() { if (g.other) s.hud.prompt = g.other; } }, dispose() {} };
  const physics = createPhysics(s);
  const modules = [
    environment.module, physics, createGameplay(s, () => Promise.resolve(CONTENT)), createWorldInteractions(s, { headless: true, audioContext: null }),
    createNpcInteractions(s, { headless: true }), other, mod, body.module,
  ];
  if (storage.size === 0) s.save.write(freeGame(over));
  const loop = createLoop(modules, { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); } });
  for (const m of modules) await m.init();
  const start = world.ground(-30, 40)!;
  body.control.spawn({ x: -30, y: start.y + 0.02, z: 40 }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  const step = async (ticks = 4): Promise<void> => {
    for (let i = 0; i < ticks; i++) loop.runTicks(1);
    mod.frame!.ui!(FRAME);
  };
  const go = async (x: number, z: number, yaw = 0): Promise<void> => {
    s.physics.character(entities.playerId)!.teleport({ x, y: world.ground(x, z)!.y + 0.02, z }, yaw);
    await step(6);
  };
  await step(10);
  return Object.assign(g, {
    s, mod, storage, step,
    async at(site: BoardSite, distance: number) {
      const [x, z] = ahead(site, distance);
      await go(x, z, site.yaw);
      const p = entities.get(entities.playerId)!.position;
      assert.ok(Math.hypot(p.x - x, p.z - z) < 0.1, site.id + ': the player stands ' + Math.hypot(p.x - x, p.z - z).toFixed(2) + ' m off');
    },
    go,
    async press() {
      input.port.inject('interact', 1, 1);
      await step(4);
    },
    saved(): SaveV1 {
      const r = s.save.read();
      assert.equal(r.status, 'ok');
      return (r as { save: SaveV1 }).save;
    },
    paid: () => paid,
    errors: () => errors,
    end() { for (const m of [...modules].reverse()) m.dispose(); },
  });
}

test('15. the prompt comes within 2.6 m, and E opens the notice while the game goes on', async () => {
  const g = await play();
  const site = BOARD_SITES[0]!;
  await g.at(site, READ_RADIUS_M + 0.15);
  assert.equal(g.s.hud.prompt, null);
  await g.press();
  assert.equal(g.mod.open, null, 'E does nothing out of reach');
  await g.at(site, READ_RADIUS_M - 0.15);
  assert.deepEqual(g.s.hud.prompt, { key: 'E', text: READ_PROMPT });
  await g.press();
  assert.equal(g.mod.open!.notice, NOTICES[0]);
  assert.equal(g.s.hud.screen, 'playing');
  assert.deepEqual(g.s.hud.prompt, { key: 'E', text: CLOSE_PROMPT });
  const clock = g.s.environment.clockMinutes;
  await g.step(60);
  assert.ok(g.s.environment.clockMinutes > clock, 'the clock runs on');
  assert.ok(g.mod.open, 'the notice stays');
  assert.deepEqual(g.errors(), []);
  g.end();
});

test('16. E closes the notice, and so does walking 3.5 m away', async () => {
  const g = await play();
  const site = BOARD_SITES[1]!;
  await g.at(site, 1.6);
  await g.press();
  assert.ok(g.mod.open);
  await g.press();
  assert.equal(g.mod.open, null);
  assert.equal(g.s.hud.prompt?.text, READ_PROMPT);
  await g.press();
  await g.at(site, LEAVE_RADIUS_M - 0.2);
  assert.ok(g.mod.open, 'still in reach at 3.3 m');
  await g.at(site, LEAVE_RADIUS_M + 0.2);
  assert.equal(g.mod.open, null);
  assert.equal(g.s.hud.prompt, null);
  g.end();
});

test('17. a prompt of another module goes first and keeps the key', async () => {
  const g = await play();
  g.other = { key: 'E', text: '학생에게 말 걸기' };
  await g.at(BOARD_SITES[2]!, 1.6);
  assert.equal(g.s.hud.prompt?.text, '학생에게 말 걸기');
  await g.press();
  assert.equal(g.mod.open, null);
  assert.equal(g.mod.collection!.count, 0);
  g.other = null;
  await g.step();
  assert.equal(g.s.hud.prompt?.text, READ_PROMPT);
  await g.press();
  assert.ok(g.mod.open);
  g.end();
});

test('18. missions, pursuit, vehicles, falls and menus switch the boards off and close an open notice', async () => {
  const g = await play();
  const site = BOARD_SITES[0]!;
  const { s } = g;
  const me = s.entities.playerId;
  const busy: Record<string, { on(): void; off(): void }> = {
    pursuit: { on() { (s.sim.pursuit as { state: string }).state = 'chasing'; }, off() { (s.sim.pursuit as { state: string }).state = 'none'; } },
    fall: { on() { s.entities.mutate(me, 'physics', (e) => { e.downedS = 1; }); }, off() { s.entities.mutate(me, 'physics', (e) => { e.downedS = 0; }); } },
    menu: { on() { s.hud.screen = 'paused'; }, off() { s.hud.screen = 'playing'; } },
  };
  for (const [name, { on, off }] of Object.entries(busy)) {
    await g.at(site, 1.6);
    await g.press();
    assert.ok(g.mod.open, name);
    on();
    await g.step(2);
    assert.equal(g.mod.open, null, name + ' closes the notice');
    assert.notEqual(s.hud.prompt?.text, READ_PROMPT, name);
    off();
    await g.step(2);
  }
  // In a vehicle and in a mission, looked at through the services alone.
  const v = view();
  const state = { vehicle: null as number | null, pressed: false };
  Object.assign(v.services, {
    entities: { playerId: 1, get: () => ({ position: { x: ahead(site, 1.6)[0], y: world.ground(...ahead(site, 1.6))!.y, z: ahead(site, 1.6)[1] }, vehicle: state.vehicle, downedS: 0, yaw: 0 }) },
    sim: { pursuit: { state: 'none' } }, input: { pressed: () => state.pressed }, events: { emit() {} },
  });
  v.services.hud.screen = 'playing';
  const { mod } = await shown(v);
  const tick = (): void => {
    v.services.hud.prompt = null;
    mod.tick!.script!({ tick: 1, dt: 1 / 60, timeS: 0 });
    mod.tick!.resolve!({ tick: 1, dt: 1 / 60, timeS: 0 });
  };
  tick();
  assert.equal(v.services.hud.prompt!.text, READ_PROMPT);
  state.vehicle = 7;
  tick();
  assert.equal(v.services.hud.prompt, null, 'nothing to read from a car');
  state.vehicle = null;
  v.services.hud.warning = 1;
  tick();
  assert.equal(v.services.hud.prompt, null, 'nor with a warning');
  mod.dispose();
  g.end();
});

test('19. a running mission has no time for notices', async () => {
  const g = await play();
  const race = CONTENT.activities.find((a) => a.id === 'race')!;
  await g.go(race.at[0], race.at[1]);
  await g.press();
  assert.equal(inspect().running, 'race');
  await g.at(BOARD_SITES[0]!, 1.6);
  assert.equal(inspect().running, 'race');
  assert.notEqual(g.s.hud.prompt?.text, READ_PROMPT);
  await g.press();
  assert.equal(g.mod.open, null);
  assert.equal(g.mod.collection!.count, 0);
  g.end();
});

test('20. the first reading is saved as one bit, and a new start knows it', async () => {
  const g = await play();
  await g.at(BOARD_SITES[3]!, 1.6);
  await g.press();
  assert.equal(g.saved().progress[READ_KEY], 1 << 3);
  await g.press();
  await g.at(BOARD_SITES[6]!, 1.6);
  await g.press();
  assert.equal(g.saved().progress[READ_KEY], (1 << 3) | (1 << 6));
  assert.equal(g.mod.open!.count, 2);
  assert.deepEqual(g.paid(), []);
  g.end();
  const later = await play({}, g.storage);
  assert.equal(later.mod.collection!.count, 2);
  assert.ok(later.mod.collection!.has(BOARD_SITES[3]!) && !later.mod.collection!.has(BOARD_SITES[0]!));
  later.end();
});

test('21. all eight boards can be read on the real map; the last one pays 3,000 won and the title, once', async () => {
  const g = await play({ money: 5000 });
  for (const [i, site] of BOARD_SITES.entries()) {
    await g.at(site, 1.6);
    assert.equal(g.s.hud.prompt?.text, READ_PROMPT, site.id + ' offers its notice');
    for (const m of g.s.hud.markers) assert.ok(Math.hypot(m.position.x - site.x, m.position.z - site.z) >= MIN_SPOT_CLEARANCE_M, site.id + ' is too close to ' + m.id);
    await g.press();
    assert.equal(g.mod.open?.site, site);
    assert.equal(g.mod.open?.notice, NOTICES[site.index]);
    assert.equal(g.mod.open?.count, i + 1);
    assert.deepEqual(g.paid(), i === 7 ? [COMPLETE_REWARD_WON] : []);
    if (i < 7) await g.press();
  }
  assert.equal(COMPLETE_REWARD_WON, 3000);
  assert.equal(g.s.hud.money, 8000);
  const toast = g.s.hud.toasts.find((t) => t.title === COLLECTION_TITLE);
  assert.ok(toast && toast.body.includes('₩3,000') && toast.tone === 'good', JSON.stringify(g.s.hud.toasts));
  assert.equal(g.saved().progress[READ_KEY], ALL_READ);
  assert.equal(g.saved().player.money, 8000, 'mark and money are in the same save');
  await g.press();
  await g.press();
  assert.ok(g.mod.open, 'a read board can be read again');
  assert.deepEqual(g.paid(), [COMPLETE_REWARD_WON]);
  assert.deepEqual(g.errors(), []);
  g.end();
});

test('22. damaged values count as nothing read', () => {
  for (const v of [undefined, null, 'x', Number.NaN, -1, 1.5, ALL_READ + 1, Infinity]) assert.equal(readMask(v), 0, String(v));
  assert.equal(readMask(ALL_READ), 255);
  assert.equal(countRead(0b1010_0001), 3);
  assert.equal(BOARD_COUNT, 8);
});

test('23. without a Game the marks go straight into the stored save and leave the rest of it alone', async () => {
  const v = view();
  let stored: SaveV1 = { ...freeGame({ money: 700, progress: { day: 3, [READ_KEY]: ALL_READ & ~1 } }) };
  const paid: number[] = [];
  Object.assign(v.services, { save: { read: () => ({ status: 'ok', save: stored }), write: (s: SaveV1) => { stored = s; }, clear() {} }, events: { emit: (_k: string, e: { delta: number }) => { paid.push(e.delta); } } });
  const { mod } = await shown(v);
  assert.equal(mod.collection!.count, 7);
  assert.deepEqual(mod.collection!.read(BOARD_SITES[1]!), { fresh: false, count: 7, rewardWon: 0 });
  assert.deepEqual(mod.collection!.read(BOARD_SITES[0]!), { fresh: true, count: 8, rewardWon: 3000 });
  assert.deepEqual([stored.progress[READ_KEY], stored.progress.day, stored.player.money], [ALL_READ, 3, 3700]);
  assert.deepEqual(paid, [3000]);
  mod.dispose();
});

// ---- the card on the page

/** As much of a page as the card uses. */
class FakeElement {
  className = '';
  textContent = '';
  id = '';
  type = '';
  title = '';
  parent: FakeElement | null = null;
  readonly dataset: Record<string, string> = {};
  readonly attributes: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  readonly listeners: Record<string, () => void> = {};
  readonly tag: string;
  constructor(tag: string) { this.tag = tag; }
  append(...more: (FakeElement | string)[]): void {
    for (const m of more) {
      const e = typeof m === 'string' ? Object.assign(new FakeElement('#text'), { textContent: m }) : m;
      e.parent = this;
      this.children.push(e);
    }
  }
  remove(): void {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  addEventListener(k: string, f: () => void): void { this.listeners[k] = f; }
  all(name: string): FakeElement[] { return this.children.flatMap((c) => [...(c.className === name ? [c] : []), ...c.all(name)]); }
  get text(): string { return this.textContent + this.children.map((c) => c.text).join(''); }
}
function fakePage() {
  const ui = new FakeElement('div');
  const head = new FakeElement('head');
  const doc = Object.assign(new EventTarget(), {
    head, body: new FakeElement('body'), pointerLockElement: null as unknown, focused: true, fonts: [],
    createElement: (tag: string) => new FakeElement(tag), getElementById: (id: string) => (id === 'ui' ? ui : null), querySelector: () => null,
    hasFocus() { return doc.focused; },
  });
  const win = new EventTarget();
  const had = (['window', 'document'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
  return { ui, head, doc, win, restore() { for (const [k, d] of had) if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]; } };
}

test('24. card and Escape: the whole notice is on the page, Escape closes it before the menu sees the key, and nothing is left behind', async () => {
  const canvas = recordCanvas();
  const page = fakePage();
  try {
    const v = view();
    const site = BOARD_SITES[6]!;
    const [x, z] = ahead(site, 1.5);
    let pressed = false;
    Object.assign(v.services, {
      entities: { playerId: 1, get: () => ({ position: { x, y: world.ground(x, z)!.y, z }, vehicle: null, downedS: 0, yaw: 0 }) },
      sim: { pursuit: { state: 'none' } }, input: { pressed: () => pressed },
    });
    v.services.hud.screen = 'playing';
    const mod = createCampusBoards(v.services);
    await mod.init();
    const tick = (press = false): void => {
      pressed = press;
      mod.tick!.script!({ tick: 1, dt: 1 / 60, timeS: 0 });
      v.services.hud.prompt = null;
      mod.tick!.resolve!({ tick: 1, dt: 1 / 60, timeS: 0 });
    };
    const read = (): void => { tick(); tick(true); };
    let menu = 0;
    page.win.addEventListener('keydown', () => { menu++; });
    page.doc.addEventListener('pointerlockchange', () => { menu++; });
    const escape = (): Event => {
      const e = Object.assign(new Event('keydown', { cancelable: true }), { code: 'Escape', repeat: false });
      page.win.dispatchEvent(e);
      return e;
    };

    assert.equal(escape().defaultPrevented, false, 'without a notice Escape belongs to the menu');
    assert.equal(menu, 1);
    read();
    const [root] = page.ui.children;
    assert.equal(page.ui.children.length, 1);
    assert.equal(root!.className, 'cb-root');
    const notice = NOTICES[site.index]!;
    for (const words of [notice.title, notice.by, notice.sign, site.label + ' 게시판', COLLECTION_TITLE + ' 1/8', ...notice.body]) assert.ok(root!.text.includes(words), words);
    assert.equal(root!.all('cb-mark').filter((m) => m.dataset.read === 'true').length, 1);
    assert.equal(escape().defaultPrevented, true);
    assert.equal(menu, 1, 'the menu stays closed');
    assert.equal(page.ui.children.length, 0);

    // With the mouse steering, the browser only reports that the mouse is free again.
    read();
    page.doc.dispatchEvent(new Event('pointerlockchange'));
    assert.equal(mod.open, null);
    assert.equal(menu, 1);
    read();
    page.doc.focused = false;
    page.doc.dispatchEvent(new Event('pointerlockchange'));
    assert.equal(menu, 2, 'another window came up: the game may pause');
    assert.ok(mod.open);

    page.ui.all('cb-close')[0]!.listeners.click!();
    assert.equal(mod.open, null);
    read();
    v.services.hud.screen = 'map';
    mod.frame!.ui!(FRAME);
    assert.equal(page.ui.children.length, 0, 'gone behind the map');
    v.services.hud.screen = 'playing';
    read();
    assert.equal(page.head.children.length, 1, 'one style sheet');
    mod.dispose();
    assert.equal(page.ui.children.length + page.head.children.length, 0);
    escape();
    assert.equal(menu, 3, 'no listener is left');
  } finally {
    page.restore();
    canvas.restore();
  }
});

test('25. every rule of the style sheet is limited to the card', () => {
  const css = CARD_CSS.replace(/@keyframes [\w-]+ \{ (?:from|to) \{[^}]*\} \}/g, '').replace(/@media \([^)]*\) \{/g, '');
  const selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(/,(?![^(]*\))/)).map((q) => q.trim()).filter(Boolean);
  assert.ok(selectors.length > 20);
  for (const q of selectors) assert.ok(/^(?:#ui\S* )?(?::where\(\.cb-root\)|\.cb-root)/.test(q), q);
  assert.ok(!CARD_CSS.includes('!important'));
});

test('26. the card and the mission slip, phone buttons, photo hint and prompt share no pixel at any window size', () => {
  const ui = text('src/ui/ui.css');
  const phone = text('src/ui/phone_apps/styles.ts');
  // The other side of the comparison. When one of these changes, the numbers below have to follow.
  for (const [where, rule] of [
    [ui, 'font:400 clamp(14px,calc(9px + .47vw),26px)'], [ui, '.verdict{position:absolute;right:var(--gap);top:calc(var(--gap) + 3.2em);width:min(23.5em,calc(100vw - 3em))'],
    [ui, '.verdict{right:var(--gap);top:calc(var(--gap) + 2.9em);width:min(21em,calc(100vw - 2 * var(--gap)))}'], [ui, '.bc{--w:min(40em,calc(100vw - 48.4em));left:50%;bottom:var(--gap)'],
    [ui, '.bl{left:var(--gap);bottom:var(--gap);width:12.6em'], [phone, 'top: 28%;'], [phone, 'bottom: 5.5rem;'], [PHOTO_CHALLENGE_CSS, 'bottom: 136px;'],
    [CARD_CSS, 'bottom: calc(var(--cb-gap) + var(--cb-dial) + 3.6em); width: min(27em, calc(100vw - 23.5em - 3 * var(--cb-gap)))'], [CARD_CSS, 'width: min(27em, calc(100vw - 21em - 3 * var(--cb-gap)))'],
    [CARD_CSS, 'top: calc(var(--cb-gap) + 17em); bottom: auto;'], [CARD_CSS, 'max-height: max(8em, calc(100vh - 2 * var(--cb-gap) - 41em))'],
  ] as const) assert.ok(where.includes(rule), rule);

  type Box = { x0: number; x1: number; y0: number; y1: number };
  const meet = (a: Box, b: Box): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  for (const [w, h] of [[3840, 2160], [2560, 1440], [1920, 1080], [1600, 900], [1366, 768], [1280, 720], [1024, 768], [961, 700], [900, 700], [800, 900], [720, 1000], [600, 960], [390, 844]] as const) {
    const em = Math.max(14, Math.min(26, 9 + 0.0047 * w));
    const small = w <= 900;
    const narrow = w <= 720;
    const gap = (small ? 1 : 1.5) * em;
    const slipW = Math.min((small ? 21 : 23.5) * em, w - (small ? 2 * gap : 3 * em));
    const bottom = gap + (small ? 11.2 : 12.6) * em + 3.6 * em;
    const cardW = narrow ? w - 2 * gap : Math.min(27 * em, w - slipW - 3 * gap);
    const most = narrow ? Math.max(8 * em, h - 2 * gap - 41 * em) : h - gap - bottom;
    const top = narrow ? gap + 17 * em : h - bottom - most;
    const card: Box = { x0: gap, x1: gap + cardW, y0: top, y1: top + most };
    assert.ok(cardW >= 15 * em && most >= 8 * em, w + 'x' + h + ' leaves room to read');
    const others: Record<string, Box> = {
      verdict: { x0: w - gap - slipW, x1: w - gap, y0: gap + 2.9 * em, y1: narrow ? gap + 16 * em : h },
      'pa-dock': { x0: w - 1.4 * em - 160, x1: w, y0: w <= 960 ? h - 88 - 100 : 0, y1: w <= 960 ? h - 88 : h * 0.28 + 60 },
      'pc-hint': { x0: 0, x1: w, y0: h - 136 - 34 - 8, y1: h - 136 },
      // Prompt with two lines of subtitles below it. Its column has hardly any width left on a narrow window, so the words stand one below the other.
      prompt: { x0: 0, x1: w, y0: h - gap - (narrow ? 23.8 : 9) * em, y1: h - gap },
      dial: { x0: gap, x1: gap + 12.6 * em, y0: h - gap - (small ? 11.2 : 12.6) * em - 0.46 * em, y1: h - gap },
    };
    for (const [name, box] of Object.entries(others)) assert.equal(meet(card, box), false, name + ' at ' + w + 'x' + h);
  }
});

test('27. the wiring patch adds one import and one entry right after campusMonuments', () => {
  const patch = text('patches/w9_campus_boards_wiring.patch');
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = patch.split('\n').filter((l) => /^[+-](?![+-])/.test(l));
  const added = lines.filter((l) => l.startsWith('+')).map((l) => l.slice(1));
  const removed = lines.filter((l) => l.startsWith('-')).map((l) => l.slice(1));
  assert.equal(added[0], "import { createModule as campusBoards } from '../places/campus_boards/module.ts';");
  assert.equal(added.length, 2);
  assert.deepEqual(removed, [added[1]!.replace('campusMonuments, campusBoards,', 'campusMonuments,')]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('campusBoards')) {
    assert.match(modules, /campusMonuments, (?:campusArtSculptures, )?campusBoards,/);
    assert.equal(modules.split('campusBoards').length - 1, 2);
  } else if (modules.includes(removed[0]!)) execFileSync('git', ['apply', '--check', 'patches/w9_campus_boards_wiring.patch'], { cwd: ROOT, stdio: 'pipe' });
});
