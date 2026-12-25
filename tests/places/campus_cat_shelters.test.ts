/**
 * GameModule 'campus_cat_shelters': places on the real map, the look in its budget, the sound, and visits with the real Game, player and keys.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardMaterial, Texture } from 'three/webgpu';
import { allHabitatSpots } from '../../src/actors/campus_animals/catalog.ts';
import { OVERLAYS } from '../../src/actors/campus_banter/neighbours.ts';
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
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf } from '../../src/city/props/furniture.ts';
import { campusLamps } from '../../src/city/props/lanterns.ts';
import { shrubsOf } from '../../src/city/props/plants.ts';
import type { GameEvents } from '../../src/contracts/events.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { SPORTS_CSS } from '../../src/gameplay/campus_sports/panel.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { inspect } from '../../src/gameplay/inspect.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions } from '../../src/gameplay/npc_interactions/module.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as createPhysics } from '../../src/physics/module.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { FLEET_SITES } from '../../src/places/anam_parked_fleet/index.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES, CARD_CSS as BOARD_CSS } from '../../src/places/campus_boards/index.ts';
import {
  ALL_FED, ATLAS_H, ATLAS_W, BOARD_LINES, BOWLS, CARD_CSS, CARE_PROMPT, CARE_RADIUS_M, CATS, CLOSE_PROMPT, COMPLETE_REWARD_WON, COMPLETE_TITLE, CULL_DISTANCE_M, CareSound, DECK_M, DECK_RECT,
  EMPTY_DROP_M, FED_KEY, HALF_D_M, HALF_W_M, HEIGHT_M, HOUSE, LEAVE_RADIUS_M, MAX_DRAW_CALLS, MIN_CROSSING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_PASSAGE_M, MIN_PATH_CLEARANCE_M,
  MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MODULE_NAME, OTHER_OVERLAYS, POST_U_M, POST_V_M, POUR_S, PURR_S, SAMPLE_RATE,
  SHELTER_COUNT, SHELTER_SITES, SKIRT_M, countFed, createCampusCatShelters, createModule, createShelterAtlas, fedMask, nearestShelter, pointOf, portrait, pourSamples, purrSamples, sayingOf,
} from '../../src/places/campus_cat_shelters/index.ts';
import type { CampusCatSheltersModule, CampusCatSheltersOptions, ShelterSite } from '../../src/places/campus_cat_shelters/index.ts';
import { BOOTH_SITES } from '../../src/places/campus_club_fair/sites.ts';
import { BUSKING_SITES as BUSKERS } from '../../src/places/campus_busking/sites.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { HISTORY_SITES as HISTORY_STONES } from '../../src/places/campus_history_walk/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { PROPS, PROP_SITES } from '../../src/places/ku_signature_props/sites.ts';
import { STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import { settings } from '../../src/ui/settings.ts';
import { LANDMARKS } from '../../src/world/landmarks.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [x: number, z: number];
type Ring = readonly (readonly number[])[];
interface Spot { readonly x: number; readonly z: number; readonly yaw: number }
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const TICK = { tick: 1, dt: 1 / 60, timeS: 0 };

// ---- geometry of the map, written out here so that the module does not check itself

const inRing = (x: number, z: number, ring: Ring): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!, [bx, bz] = ring[j]!;
    if (az! > z !== bz! > z && x < ((bx! - ax!) * (z - az!)) / (bz! - az!) + ax!) inside = !inside;
  }
  return inside;
};
const segmentDistance = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const dx = b[0]! - a[0]!, dz = b[1]! - a[1]!, q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (z - a[1]!) * dz) / q)) : 0;
  return Math.hypot(x - a[0]! - t * dx, z - a[1]! - t * dz);
};
/** 0 inside the ring. */
const ringDistance = (x: number, z: number, ring: Ring): number =>
  inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity);
const closeTo = (s: Spot, ring: Ring, m: number): boolean => {
  const xs = ring.map((p) => p[0]!), zs = ring.map((p) => p[1]!);
  return s.x > Math.min(...xs) - m && s.x < Math.max(...xs) + m && s.z > Math.min(...zs) - m && s.z < Math.max(...zs) + m;
};
/** Points of the whole footprint, at most 0.12 m apart, edges included. */
function plan(s: Spot): P2[] {
  const nu = Math.ceil((2 * HALF_W_M) / 0.12), nv = Math.ceil((2 * HALF_D_M) / 0.12), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(pointOf(s, HALF_W_M * ((2 * i) / nu - 1), HALF_D_M * ((2 * k) / nv - 1)));
  return out;
}
/** Distance from a point to the footprint, 0 inside. */
function toShelter(s: Spot, x: number, z: number): number {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - HALF_W_M), Math.max(0, Math.abs(dx * sin + dz * cos) - HALF_D_M));
}
interface Way { readonly a: P2; readonly b: P2; readonly half: number; readonly name: string | null }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2, name: r.name ?? null })));
const DRIVE = waysOf(file.roads.filter((r) => r.drive && !r.tunnel));
const FOOT = waysOf(file.roads.filter((r) => !r.drive && !r.tunnel));
const STEPS = waysOf(file.roads.filter((r) => r.kind === 'steps'));
const CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing'));
const WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
/** Lines of nav.bin on which people walk. */
const WALKS: readonly Way[] = (() => {
  const { nav } = world, out: Way[] = [], node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Walk) out.push({ a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!), half: 0, name: null });
  return out;
})();
/** Least distance between the footprint and the edge of any of these ways. */
function wayDistance(s: Spot, ways: readonly Way[]): number {
  let least = Infinity;
  for (const w of ways) if (segmentDistance(s.x, s.z, w.a, w.b) < w.half + 16) for (const [x, z] of plan(s)) least = Math.min(least, segmentDistance(x, z, w.a, w.b) - w.half);
  return least;
}
const wallDistance = (s: Spot): number => Math.min(Infinity, ...file.buildings.filter((b) => closeTo(s, b.ring, 40)).flatMap((b) => plan(s).map(([x, z]) => ringDistance(x, z, b.ring))));

/** Everything on the map that a shelter at this spot would be in the way of. Empty for a good spot. */
function problems(s: Spot): string[] {
  const out: string[] = [], body = plan(s);
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null) || wallDistance(s) < MIN_WALL_CLEARANCE_M) out.push('at a wall');
  if (body.some(([x, z]) => beforeDoor(ix, x, z, 0.5))) out.push('before a door');
  if (wayDistance(s, DRIVE) < MIN_ROAD_CLEARANCE_M) out.push('at the carriageway');
  if (wayDistance(s, CROSSINGS) < MIN_CROSSING_CLEARANCE_M) out.push('at a crossing');
  if (wayDistance(s, STEPS) < MIN_STAIR_CLEARANCE_M || body.some(([x, z]) => onSteps(ix, x, z, MIN_STAIR_CLEARANCE_M) || world.ground(x, z)?.surface === 'stairs')) out.push('at stairs');
  if (file.holes.some((h) => closeTo(s, h.ring, 8) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (WET.some((a) => closeTo(s, a.ring, 8) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (wayDistance(s, FOOT) < MIN_PATH_CLEARANCE_M) out.push('on a footpath');
  if (wayDistance(s, WALKS) < MIN_PASSAGE_M / 2) out.push('on a walking line');
  return out;
}

// ---- a scene without a browser

interface View { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number; wetness: number }; readonly physicsCalls: string[] }
function view(): View {
  const scene = new Scene(), camera = new PerspectiveCamera(), physicsCalls: string[] = [];
  camera.position.set(-70, 20, 20);
  const environment = { night: 0, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0 };
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const quiet = new Proxy({}, { get: () => () => () => undefined }), save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} };
  const services = { world, scene, camera, environment, physics, assets, save, events: quiet, input: quiet, places: quiet, entities: { playerId: 1, get: () => null }, hud: emptyHud(), random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, physicsCalls };
}
async function shown(v = view()): Promise<{ v: View; mod: CampusCatSheltersModule }> {
  const mod = createCampusCatShelters(v.services, { headless: true, createContext: () => null });
  await mod.init();
  return { v, mod };
}

// ---- places

test('1. campus_cat_shelters is a module of its own, init() may run twice, and its group stands at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'campus_cat_shelters');
  await mod.init();
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.position.toArray(), roots[0]!.scale.toArray()], [[0, 0, 0], [1, 1, 1]]);
  mod.dispose();
});

test('2. five shelters with their names, and a cat with a profile of its own at each', () => {
  assert.deepEqual(SHELTER_SITES.map((s) => [s.id, s.index, s.name]), [
    ['aegineung_cheese', 0, '애기능 치즈 쉼터'], ['sk_future_tuxedo', 1, '미래관 턱시도 쉼터'], ['squirrel_calico', 2, '다람쥐길 삼색이 쉼터'], ['minju_black', 3, '민주광장 까망이 쉼터'], ['central_mackerel', 4, '중광 고등어 쉼터'],
  ]);
  assert.deepEqual(CATS.map((c) => c.id), SHELTER_SITES.map((s) => s.id));
  for (const [i, c] of CATS.entries()) {
    assert.ok(SHELTER_SITES[i]!.name.includes(c.name) && c.trait.length > 15 && c.spot.length > 8, c.id);
    assert.ok(/^<svg .*<\/svg>$/.test(portrait(c)), c.id);
    assert.equal(new Set(c.sayings).size, 3);
    assert.deepEqual([0, 1, 2, 3, undefined, Number.NaN, -4, 'x'].map((d) => c.sayings.indexOf(sayingOf(c, d) as never)), [0, 1, 2, 0, 0, 0, 0, 0]);
  }
  assert.equal(new Set(CATS.map(portrait)).size, 5);
});

test('3. every shelter stands in the part of the campus it is named after', () => {
  const [cheese, tuxedo, calico, black, mackerel] = SHELTER_SITES as unknown as [ShelterSite, ShelterSite, ShelterSite, ShelterSite, ShelterSite];
  const area = (id: string): Ring => file.areas.find((a) => a.id === id)!.ring, house = (id: string): Ring => file.buildings.find((b) => b.id === id)!.ring;
  assert.ok(inRing(cheese.x, cheese.z, area('786081238')), 'on 애기능동산');
  assert.ok(ringDistance(tuxedo.x, tuxedo.z, area('802936071')) < 30, 'near the 육생비오톱');
  assert.ok(ringDistance(tuxedo.x, tuxedo.z, house('744727180')) < 20, 'beside SK미래관');
  assert.ok(ringDistance(calico.x, calico.z, house('392749251')) < 25, 'at the approach to 인촌기념관');
  assert.ok(Math.min(...FOOT.filter((w) => w.name === '다람쥐길').map((w) => segmentDistance(calico.x, calico.z, w.a, w.b))) < 50, 'within sight of 다람쥐길');
  assert.ok(ringDistance(black.x, black.z, area('448204961')) < 15, 'at 민주광장');
  assert.ok(ringDistance(mackerel.x, mackerel.z, file.holes.find((h) => h.id === 'central_plaza')!.ring) < 25, 'on the rim of 중앙광장');
  // Shade for the black cat.
  const trees = [-20, 0, 20].flatMap((a) => cityThings(ix, chunkOf(black.x + a, black.z)).trees);
  assert.ok(Math.min(...trees.map((t) => Math.hypot(t.x - black.x, t.z - black.z))) < 4, 'below a tree');
  for (const a of SHELTER_SITES) for (const b of SHELTER_SITES) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 25, a.id + ' and ' + b.id);
});

test('4. walls, doors, carriageways, crossings, stairs, openings, water, footpaths and walking lines stay free', () => {
  assert.ok(file.holes.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000);
  assert.ok(MIN_ROAD_CLEARANCE_M >= 1 && MIN_PASSAGE_M >= 1.8);
  for (const s of SHELTER_SITES) {
    assert.deepEqual(problems(s), [], s.id);
    for (const [x, z] of plan(s)) {
      const g = world.ground(x, z);
      assert.ok(g && Number.isFinite(g.y) && !['water', 'indoor', 'stairs', 'ice', 'asphalt'].includes(g.surface), s.id + ' on ' + g?.surface);
      assert.equal(ix.open(x, z), false, s.id);
    }
  }
});

test('5. the checks notice a bad spot', () => {
  const at = (x: number, z: number): string[] => problems({ x, z, yaw: 0.4 });
  const middle = (w: Way): P2 => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
  assert.ok(at(-166, -140).includes('at a wall'));
  assert.ok(at(...middle(DRIVE[0]!)).includes('at the carriageway'));
  assert.ok(at(...middle(CROSSINGS[0]!)).includes('at a crossing'));
  assert.ok(at(...middle(STEPS[0]!)).includes('at stairs'));
  assert.ok(at(-60, -45).includes('at an opening'));
  assert.ok(at(-57, 80).includes('at water'));
  assert.ok(at(...middle(WALKS.find((w) => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) > 5)!)).includes('on a walking line'));
});

test('6. the entrance looks at the nearest path, and the way from there to the bowls is open, dry and level', () => {
  for (const s of SHELTER_SITES) {
    let near = Infinity, to: P2 = [0, 0];
    for (const w of FOOT) {
      const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1], q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((s.x - w.a[0]) * dx + (s.z - w.a[1]) * dz) / q)) : 0;
      const at: P2 = [w.a[0] + t * dx, w.a[1] + t * dz], d = Math.hypot(at[0] - s.x, at[1] - s.z) - w.half;
      if (d < near) { near = d; to = at; }
    }
    const far = Math.hypot(to[0] - s.x, to[1] - s.z), ahead = ((to[0] - s.x) * Math.sin(s.yaw) + (to[1] - s.z) * Math.cos(s.yaw)) / far;
    assert.ok(near < 6 && ahead > 0.9, s.id + ': way ' + near.toFixed(1) + ' m away, ahead ' + ahead.toFixed(2));
    let last = world.ground(...to)!.y;
    for (let k = 1; k <= 40; k++) {
      const x = to[0] + ((s.x - to[0]) * k) / 40, z = to[1] + ((s.z - to[1]) * k) / 40, g = world.ground(x, z)!;
      assert.ok(world.buildingAt(x, z) === null && !['water', 'indoor', 'asphalt'].includes(g.surface) && !ix.open(x, z), s.id);
      assert.ok(Math.abs(g.y - last) < 0.25, s.id + ' has a step in front');
      last = g.y;
    }
  }
});

test('7. trees, lamps, poles, benches, racks, boards, shrubs and beds of the city stay clear', () => {
  const seen = { tree: 0, prop: 0, furniture: 0, lamp: 0, green: 0 };
  const keep = (kind: keyof typeof seen, what: string, x: number, z: number): void => {
    for (const s of SHELTER_SITES) {
      const d = toShelter(s, x, z);
      if (d < 16) seen[kind]++;
      assert.ok(d >= MIN_PROP_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + what);
    }
  };
  for (const key of new Set(SHELTER_SITES.flatMap((s) => [-16, 0, 16].flatMap((a) => [-16, 0, 16].map((b) => chunkOf(s.x + a, s.z + b)))))) {
    const { trees, props } = cityThings(ix, key);
    for (const t of trees) keep('tree', 'a tree', t.x, t.z);
    for (const p of props) keep('prop', 'a ' + p.kind, p.x, p.z);
    for (const p of furnitureOf(ix, key)) for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) keep('furniture', 'a ' + p.kind, ...pointOf(p, u * EXTENT[p.kind][0], v * EXTENT[p.kind][1]));
    for (const q of shrubsOf(ix, key)) keep('green', 'a shrub', q[0], q[2]);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.5) keep('green', 'a bed', b.f.x + b.f.rx * u + b.f.nx * (BED_GAP + BED_DEPTH), b.f.z + b.f.rz * u + b.f.nz * (BED_GAP + BED_DEPTH));
  }
  for (const p of campusLamps(ix)) keep('lamp', 'a campus lamp', p.x, p.z);
  for (const p of world.points) if (p.kind !== 'crossing') keep('lamp', 'a ' + p.kind, p.position.x, p.position.z);
  assert.ok(seen.tree > 5 && seen.furniture > 5 && seen.lamp > 0, JSON.stringify(seen));
});

/** Buildings of the landmark modules, as their builds describe them. Their models are files that this test does not have. */
interface Landmark { id: string; origin: number[]; yaw: number; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ring: number[][] }[] }
test('8. no shelter stands before a door, or on a floor that a landmark lays outdoors', async () => {
  const found = new Map<string, Landmark>(), places = new URL('src/places/', ROOT);
  const dig = (o: unknown, depth: number): void => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    const q = o as Partial<Landmark>;
    if (Array.isArray(q.origin) && typeof q.yaw === 'number') found.set(String(q.id), q as Landmark); else for (const v of Object.values(o)) dig(v, depth + 1);
  };
  for (const d of readdirSync(places)) {
    const dir = new URL(d + '/generated/', places);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.endsWith('.ts') && readFileSync(new URL(f, dir), 'utf8').includes('origin')) dig({ ...(await import(new URL(f, dir).href) as object) }, 0);
  }
  assert.ok(found.size >= 20, found.size + ' landmarks');
  let doors = 0, floors = 0;
  for (const l of found.values()) {
    const onMap = (x: number, z: number): P2 => pointOf({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x, z);
    for (const a of l.anchors ?? []) if (a.kind === 'door') {
      const [x, z] = onMap(a.position[0]!, a.position[2]!);
      doors++;
      for (const s of SHELTER_SITES) assert.ok(toShelter(s, x, z) >= 5, s.id + ' stands before ' + l.id + '.' + a.id);
    }
    for (const f of l.floors ?? []) {
      const ring = f.ring.map(([x, z]) => onMap(x!, z!));
      floors++;
      for (const s of SHELTER_SITES) if (closeTo(s, ring, 5)) for (const [x, z] of plan(s)) assert.equal(inRing(x, z, ring), false, s.id + ' stands on ' + l.id + '.' + f.id);
    }
  }
  assert.ok(doors >= 30 && floors > 100, doors + ' doors, ' + floors + ' floors');
});

/** Modules that need the files of their models, a page or a build by Vite. What they put on the map is checked in 4, 7, 8, 10 and 11. */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);

test('9. nothing that any other module of the game draws near the ground comes close', async () => {
  const names = [...text('src/app/modules.ts').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((m) => m[1]!).filter((n) => !n.endsWith(MODULE_NAME));
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), drew = new Set<string>();
  let met = 0;
  for (const name of names) {
    const v = view();
    // Culling must not hide anything from this test.
    v.camera.position.set(Number.NaN, 20, Number.NaN);
    v.environment.night = 1;
    let mod: GameModule;
    try {
      const { createModule: create } = await import(new URL('src/' + name + '/module.ts', ROOT).href) as { createModule: ModuleFactory };
      mod = create(v.services);
      await mod.init();
    } catch (e) {
      assert.ok(NOT_HERE.has(name), name + ' does not start: ' + String(e));
      continue;
    }
    v.scene.updateMatrixWorld(true);
    v.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, at = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      if (!at) return;
      drew.add(name);
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
          corners.forEach((c, j) => c.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          const [a, b, c] = corners;
          const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
          const close = SHELTER_SITES.filter((s) => x0 < s.x + 8 && x1 > s.x - 8 && z0 < s.z + 8 && z1 > s.z - 8);
          if (close.length === 0) continue;
          met++;
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.25));
          for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
            const q = n - u - w, x = (a.x * u + b.x * w + c.x * q) / n, z = (a.z * u + b.z * w + c.z * q) / n, over = (a.y * u + b.y * w + c.y * q) / n - world.terrainHeight(x, z);
            // Garlands and branches hang above, paint and puddles lie on the ground.
            if (over > HEIGHT_M + 0.6 || over < 0.05) continue;
            for (const s of close) assert.ok(toShelter(s, x, z) >= MIN_PROP_CLEARANCE_M, s.id + ' is ' + toShelter(s, x, z).toFixed(2) + ' m from ' + o.name + ' of ' + name);
          }
        }
      }
    });
    mod.dispose();
  }
  for (const name of ['campus_monuments', 'campus_clocks', 'anam_cafe_patios', 'campus_bike_stations', 'anam_subway_craft', 'campus_boards', 'campus_club_fair', 'campus_flora', 'campus_terraces', 'landmark_craft', 'water_craft']) assert.ok(drew.has('places/' + name), name + ' was asked');
  assert.ok(drew.size >= 30 && met > 100, drew.size + ' modules, ' + met + ' triangles near a shelter');
});

test('10. parked cars, statues, signature props, running courses, bike racks and bus lines pass every shelter', () => {
  for (const s of SHELTER_SITES) {
    for (const q of [...FLEET_SITES, ...BIKE_STATIONS]) assert.ok(toShelter(s, q.x, q.z) >= 6, s.id + ' and ' + q.id);
    for (const q of STANDS) assert.ok(toShelter(s, q.x, q.z) >= 4, s.id + ' and ' + q.id);
    // Models from files, which test 9 does not see.
    for (const q of PROP_SITES) assert.ok(toShelter(s, q.x, q.z) >= Math.hypot(PROPS[q.kind].width, PROPS[q.kind].depth) / 2 + MIN_PROP_CLEARANCE_M, s.id + ' and ' + q.id);
    for (const q of COURSES) for (const p of q.checkpoints) assert.ok(toShelter(s, ...p.at) >= 5, s.id + ' and ' + p.name);
    for (const r of buildTransitRoutes(world)) for (const p of r.points) assert.ok(toShelter(s, p.x, p.z) >= 1.25 + 1, s.id + ' stands in the way of ' + r.spec.label);
  }
});

interface Named { readonly id: string; readonly at: P2 }
const named = (list: readonly { readonly id?: string; readonly title?: string; readonly at: readonly number[] }[]): Named[] => list.map((q) => ({ id: q.id ?? q.title ?? '', at: [q.at[0]!, q.at[1]!] }));
const placed = (list: readonly { readonly id: string; readonly x: number; readonly z: number }[]): Named[] => list.map((q) => ({ id: q.id, at: [q.x, q.z] }));
/** Everything that answers E. */
const E_SPOTS: readonly Named[] = [
  ...named(allInteractionPoints()), ...named([...JOB_SPOTS, ...PRESS_SITES]), ...named(SPORT_SPOTS), ...named(TIGER_BADGES), ...named(STOPS), ...named(QUIZ_SPOTS), ...COURSES.map((q) => ({ id: q.id, at: q.start })),
  ...named(allHabitatSpots().filter((q) => q.species === 'dog')), ...placed(STALL_SITES), ...placed(BOARD_SITES), ...placed(BOOTH_SITES), ...placed(HISTORY_STONES), ...placed(BUSKERS), ...placed(VIEW_SITES),
  { id: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] }, { id: 'cheer spot', at: CHEER_SPOT },
];

test('11. no other spot that answers E shares the reach of a shelter, and missions, events and landmarks keep their places', () => {
  assert.equal(CARE_RADIUS_M, 2.6);
  assert.ok(E_SPOTS.length > 90 && E_SPOTS.every((q) => q.at.every(Number.isFinite)), E_SPOTS.length + ' spots');
  // The widest reach among them is 3 m.
  for (const q of E_SPOTS) for (const s of SHELTER_SITES) { const d = Math.hypot(q.at[0] - s.x, q.at[1] - s.z); assert.ok(d > CARE_RADIUS_M + 3, s.id + ' is ' + d.toFixed(2) + ' m from ' + q.id); }
  for (const q of allHabitatSpots()) for (const s of SHELTER_SITES) assert.ok(toShelter(s, ...q.at) >= 1.5, s.id + ' and ' + q.id);
  for (const [id, q] of Object.entries(LANDMARKS)) for (const s of SHELTER_SITES) assert.ok(toShelter(s, q.x, q.z) >= 3, s.id + ' and ' + id);

  const spots: Named[] = [], num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? walk(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) spots.push({ id, at: [q.x, q.z] });
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) spots.push({ id, at: [o[0] as number, o[o.length - 1] as number] });
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  assert.ok(spots.length > 2000, spots.length + ' points');
  for (const q of spots) for (const s of SHELTER_SITES) { const d = toShelter(s, ...q.at); assert.ok(d >= 1.8, s.id + ' is ' + d.toFixed(2) + ' m from ' + q.id); }
});

test('12. every shelter is seated: no soil on the deck, and no air below plinth and post on a slope', async () => {
  const { mod } = await shown();
  for (const { site, y, matrix } of mod.system!.placements) {
    const over = (u: number, v: number): number => { const [x, z] = pointOf(site, u, v); return y - world.ground(x, z)!.y; };
    const { u0, u1, v0, v1 } = DECK_RECT;
    let least = Infinity;
    for (let i = 0; i <= 30; i++) for (let k = 0; k <= 30; k++) {
      const gap = over(u0 + ((u1 - u0) * i) / 30, v0 + ((v1 - v0) * k) / 30);
      least = Math.min(least, gap);
      assert.ok(gap > -0.02 && gap + DECK_M > 0.08, site.id + ': the ground reaches the deck, ' + gap.toFixed(3));
      assert.ok(gap < SKIRT_M - 0.05, site.id + ': air below the plinth, ' + gap.toFixed(3));
    }
    assert.ok(least < 0.02, site.id + ' floats by ' + least.toFixed(3));
    assert.ok(over(POST_U_M, POST_V_M) < SKIRT_M - 0.05 && over(POST_U_M, POST_V_M) >= -1e-9, site.id + ': post');
    assert.deepEqual([matrix.elements[4], matrix.elements[5], matrix.elements[6]], [0, 1, 0], site.id + ' leans');
    assert.equal(mod.system!.footY(site), y);
  }
  mod.dispose();
});

// ---- look

test('13. budget: at most four instanced meshes, no light, no shadow casting, no collider, and shadows are received', async () => {
  const { v, mod } = await shown(), { meshes } = mod.system!;
  assert.ok(MAX_DRAW_CALLS === 4 && meshes.length <= MAX_DRAW_CALLS);
  let drawables = 0;
  mod.system!.root.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    drawables++;
    assert.ok(o instanceof InstancedMesh && o.receiveShadow, o.name);
    assert.equal(Array.isArray(o.material), false, o.name + ' is one draw call');
  });
  assert.equal(drawables, meshes.length);
  assert.deepEqual([mod.system!.stats().drawCalls, mod.system!.stats().pointLightCount], [meshes.length, 0]);
  for (let i = 0; i < 5; i++) { mod.tick!.script!(TICK); mod.tick!.resolve!(TICK); mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); mod.frame!.ui!(FRAME); }
  const triangles = meshes.reduce((n, m) => n + m.geometry.attributes.position!.count / 3, 0);
  assert.ok(triangles < 12_000, triangles + ' triangles');
  mod.dispose();
  assert.deepEqual(v.physicsCalls, []);
});

test('14. no mesh needs more than eight vertex buffers, the most that WebGPU takes', async () => {
  const { mod } = await shown();
  for (const m of mod.system!.meshes) {
    const buffers = new Set(Object.values(m.geometry.attributes).map((a) => (a instanceof InterleavedBufferAttribute ? a.data : a)));
    // The matrices of the instances may take one more.
    assert.ok(buffers.size + 1 <= 8, m.name + ' needs ' + (buffers.size + 1) + ' vertex buffers');
  }
  mod.dispose();
});

test('15. a house of 0.85 x 0.60 x 0.72 m with two bowls before it, all within the footprint', async () => {
  assert.deepEqual([HOUSE.width, HOUSE.depth, HOUSE.height], [0.85, 0.6, 0.72]);
  const { mod } = await shown(), [, body, prints] = mod.system!.meshes;
  const at = body!.geometry.getAttribute('position'), finish = body!.geometry.getAttribute('aFinish');
  let [u0, u1, v0, v1, top] = [9, -9, 9, -9, 0];
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    assert.ok([x, y, z, finish.getX(i), finish.getY(i), finish.getZ(i), finish.getW(i)].every(Number.isFinite));
    assert.ok(Math.abs(x) <= HALF_W_M + 1e-6 && Math.abs(z) <= HALF_D_M + 1e-6 && y >= -SKIRT_M - 1e-6 && y <= HEIGHT_M + 1e-6, [x, y, z].join());
    // The roof is what lies above the bowls and beside the board.
    if (y > DECK_M + 0.4 && x > -0.289) { u0 = Math.min(u0, x); u1 = Math.max(u1, x); v0 = Math.min(v0, z); v1 = Math.max(v1, z); top = Math.max(top, y - DECK_M); }
  }
  assert.ok(Math.abs(u1 - u0 - 0.85) < 0.03 && Math.abs(v1 - v0 - 0.6) < 0.01 && Math.abs(top - 0.72) < 0.02, [u1 - u0, v1 - v0, top].map((n) => n.toFixed(3)).join());
  for (const [u, v] of [BOWLS.food, BOWLS.water]) assert.ok(v > HOUSE.v + 0.3 && v + 0.1 < DECK_RECT.v1 && u - 0.1 > DECK_RECT.u0 && u + 0.1 < DECK_RECT.u1, 'a bowl stands on the deck before the house');
  // What fills the bowls disappears below their bottom while they are empty.
  let filling = 0;
  for (let i = 0; i < at.count; i++) if (finish.getW(i) === 1) { filling++; assert.ok(at.getY(i) - EMPTY_DROP_M < DECK_M + 0.012 && at.getY(i) < DECK_M + 0.07, String(at.getY(i))); }
  assert.ok(filling > 500);
  assert.equal(prints!.geometry.getAttribute('position').count, 12, 'board and plate');
  mod.dispose();
});

interface Painted { readonly texts: string[]; readonly sizes: string[]; restore(): void }
/** A canvas that writes down what is written on it. */
function recordCanvas(): Painted {
  const texts: string[] = [], sizes: string[] = [];
  const g = new Proxy({ fillText: (t: string) => { texts.push(t); } } as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => {}), set: () => true });
  const page = globalThis as { OffscreenCanvas?: unknown }, had = page.OffscreenCanvas;
  page.OffscreenCanvas = class { constructor(w: number, h: number) { sizes.push(w + 'x' + h); } getContext(): unknown { return g; } };
  return { texts, sizes, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}

test('16. one atlas carries every board: whose shelter it is, and no other food', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.deepEqual(canvas.sizes, [ATLAS_W + 'x' + ATLAS_H]);
    assert.deepEqual([...BOARD_LINES], ['고대 냥이 급식소', '사료 외 음식 금지']);
    for (const s of SHELTER_SITES) {
      const from = canvas.texts.indexOf(s.name.split(' ')[0]!);
      assert.deepEqual(canvas.texts.slice(from - 1, from + 4), ['고대 냥이 급식소', s.name.slice(0, s.name.indexOf(' ')), s.name.slice(s.name.indexOf(' ') + 1), '사료 외 음식 금지', CATS[s.index]!.name]);
    }
    const uv = mod.system!.meshes[2]!.geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) assert.ok(uv.getX(i) > 0 && uv.getX(i) < 0.2 && uv.getY(i) > 0 && uv.getY(i) < 1);
    mod.dispose();
  } finally { canvas.restore(); }
  assert.equal(createShelterAtlas().painted, false, 'without a canvas a plain colour stands in');
});

test('17. rain reaches the wood, and damaged weather counts as dry', async () => {
  const { v, mod } = await shown();
  for (const [given, want] of [[0, 0], [0.4, 0.4], [1, 1], [7, 1], [-1, 0], [Number.NaN, 0]] as const) {
    v.environment.wetness = given;
    mod.frame!.animate!(FRAME);
    assert.equal(mod.system!.stats().wetness, want);
  }
  const body = mod.system!.meshes[1]!, m = body.material as MeshStandardMaterial & { colorNode: unknown; roughnessNode: unknown };
  assert.ok(m.colorNode && m.roughnessNode, 'both follow the weather');
  const finish = body.geometry.getAttribute('aFinish'), wood = new Set(Array.from({ length: finish.count }, (_, i) => finish.getZ(i)));
  assert.ok(wood.has(0) && wood.has(1), 'wood soaks, china does not');
  mod.dispose();
});

test('18. shelters beyond 120 m on the ground plane are left out, and the others keep their place, column and bowls', async () => {
  assert.equal(CULL_DISTANCE_M, 120);
  const { v, mod } = await shown(), system = mod.system!, m = new Matrix4(), at = new Vector3(), full = 0b01010;
  system.setFull(full);
  for (const s of SHELTER_SITES) for (const [d, on] of [[119.9, true], [120.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const drawn = SHELTER_SITES.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 120);
    assert.equal(drawn.includes(s), on);
    assert.deepEqual(system.visibleShelters.map((p) => p.site.id), drawn.map((q) => q.id));
    for (const mesh of system.meshes) {
      assert.equal(mesh.count, drawn.length);
      drawn.forEach((q, i) => {
        mesh.getMatrixAt(i, m);
        at.setFromMatrixPosition(m);
        assert.ok(Math.hypot(at.x - q.x, at.z - q.z) < 1e-3, q.id);
        assert.deepEqual([mesh.geometry.getAttribute('aShelter').getX(i), mesh.geometry.getAttribute('aFull').getX(i)], [q.index, (full >> q.index) & 1]);
        assert.ok(mesh.boundingBox!.containsPoint(at.set(q.x, system.footY(q) + 0.5, q.z)), q.id + ' is in the box');
      });
    }
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(FRAME);
  assert.ok(system.stats().visibleDrawCalls === 0 && system.meshes.every((q) => !q.visible));
  v.camera.position.x = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(system.stats().visibleShelters, 0, 'a broken camera keeps the last picture');
  mod.dispose();
});

test('19. a frame allocates nothing, also while shelters come and go', async () => {
  const v = view(), me = { position: { x: -72, y: 5, z: 97 } };
  Object.assign(v.services, { input: { pressed: () => false } });
  Object.assign(v.services.entities, { get: () => me });
  const { mod } = await shown(v), { stream, animate, ui } = mod.frame!, { script, resolve } = mod.tick!;
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 500 === 0) v.camera.position.x = i % 1000 ? 60 : -80; stream!(FRAME); animate!(FRAME); script!(TICK); resolve!(TICK); ui!(FRAME); }
    return process.memoryUsage().heapUsed - from;
  };
  run(100_000);
  // Short runs, so that the collector does not hide what was made. The middle one is safe from a run in which it did come by.
  const grown = Array.from({ length: 15 }, () => run(10_000)).sort((a, b) => a - b)[7]!;
  // The smallest object takes 16 bytes, which would come to 160 kB.
  assert.ok(grown < 100_000, grown + ' bytes');
  mod.dispose();
});

test('20. dispose() frees every geometry, material and picture once, may run twice, and the module can start again', async () => {
  const { v, mod } = await shown(), system = mod.system!, things = new Set<BufferGeometry | Material | Texture | InstancedMesh>();
  for (const m of system.meshes) { const q = m.material as MeshStandardMaterial; for (const t of [m, m.geometry, q, q.map]) if (t) things.add(t); }
  assert.equal(things.size, 3 * 3 + 1);
  let freed = 0;
  for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed++; });
  mod.dispose();
  mod.dispose();
  system.dispose();
  assert.equal(freed, things.size);
  assert.equal(v.scene.children.length, 0);
  assert.deepEqual([mod.system, mod.sound, mod.open], [null, null, null]);
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); mod.frame!.ui!(FRAME); mod.tick!.script!(TICK); mod.tick!.resolve!(TICK); mod.reset!(1); system.updateCulling(); system.updateWeather(); system.setFull(31);
  assert.ok(system.isDisposed && system.stats().visibleShelters === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  mod.dispose();
});

// ---- sound

interface Tape { readonly calls: number[]; readonly started: number[]; live: number; now: number; state: AudioContextState; closed: boolean }
/** Web Audio that writes down every number it is given and counts the nodes that are still connected. */
function fakeAudio(now = 0): { tape: Tape; make: NonNullable<CampusCatSheltersOptions['createContext']> } {
  const tape: Tape = { calls: [], started: [], live: 0, now, state: 'running', closed: false };
  const param = () => {
    let value = 0;
    const note = (...n: number[]): void => { tape.calls.push(...n); };
    return { get value() { return value; }, set value(v: number) { note(v); value = v; }, setValueAtTime: note, linearRampToValueAtTime: note, exponentialRampToValueAtTime: note, setTargetAtTime: note, cancelScheduledValues: note };
  };
  const node = (more: object): object => { let on = false; return Object.assign({ connect() { if (!on) tape.live++; on = true; }, disconnect() { if (on) tape.live--; on = false; } }, more); };
  const ctx = {
    get currentTime() { return tape.now; }, sampleRate: 48000, get state() { return tape.state; }, destination: {},
    createGain: () => node({ gain: param() }),
    createBufferSource: () => node({ buffer: null, start(...n: number[]) { tape.calls.push(...n); tape.started.push(n[0]!); }, stop(n = 0) { tape.calls.push(n); } }),
    createBuffer: (_c: number, length: number, rate: number) => { tape.calls.push(length, rate); const data = new Float32Array(length); return { length, getChannelData: () => data, copyToChannel(q: Float32Array) { data.set(q); } }; },
    async resume() { tape.state = 'running'; }, async suspend() { tape.state = 'suspended'; }, async close() { tape.closed = true; tape.state = 'closed'; },
  };
  return { tape, make: () => ctx as never };
}

test('21. food, water and purr are made from formulas: finite, neither clipped nor silent, without a click at the ends', () => {
  for (const [name, samples, seconds] of [['pour', pourSamples(), POUR_S], ['purr', purrSamples(), PURR_S]] as const) {
    assert.equal(samples.length, Math.floor(seconds * SAMPLE_RATE));
    let most = 0;
    for (const x of samples) { assert.ok(Number.isFinite(x), name); most = Math.max(most, Math.abs(x)); }
    assert.ok(most <= 0.8001 && most > 0.79, name + ' peaks at ' + most);
    assert.ok(Math.abs(samples[0]!) < 0.001 && Math.abs(samples.at(-1)!) < 0.001, name);
  }
  const level = (q: Float32Array, a: number, b: number): number => Math.sqrt(q.slice(a * SAMPLE_RATE, b * SAMPLE_RATE).reduce((n, x) => n + x * x, 0) / ((b - a) * SAMPLE_RATE));
  const pour = pourSamples();
  assert.ok(level(pour, 0.1, 0.8) > 0.01 && level(pour, 1.1, 1.6) > 0.01, 'food, then water');
  assert.deepEqual(pourSamples(), pour, 'the same every time');
  // The purr beats about 25 times a second: its loudness repeats after 1/25.5 s far better than after half of that.
  const purr = purrSamples().slice(0.25 * SAMPLE_RATE, 0.75 * SAMPLE_RATE).map(Math.abs), mean = purr.reduce((a, b) => a + b, 0) / purr.length;
  const again = (lag: number): number => { let n = 0; for (let i = 0; i + lag < purr.length; i++) n += (purr[i]! - mean) * (purr[i + lag]! - mean); return n; };
  assert.ok(again(Math.round(SAMPLE_RATE / 25.5)) > 2 * Math.abs(again(Math.round(SAMPLE_RATE / 51))));
});

test('22. no AudioParam ever gets NaN, voices end, the context rests, and dispose() closes it', async () => {
  for (const now of [0, 12.5, Number.NaN, -3, Infinity]) {
    const { tape, make } = fakeAudio(now), sound = new CareSound({ createContext: make });
    assert.equal(tape.calls.length, 0, 'nothing is made before the first visit');
    assert.equal(sound.play(true), true);
    assert.equal(sound.voices, 2);
    sound.play(false);
    assert.equal(sound.voices, 1, 'a second visit takes the place of the first');
    const had = settings.now.master;
    settings.set('master', 0.3);
    settings.set('master', had);
    assert.ok(tape.calls.length > 20 && tape.calls.every((n) => Number.isFinite(n) && n >= 0), String(tape.calls));
    tape.now = 100;
    sound.update();
    assert.deepEqual([sound.voices, tape.live], [0, 1], 'only the volume is left');
    sound.update();
    assert.equal(tape.state, 'suspended');
    sound.play(true);
    assert.equal(tape.state, 'running');
    sound.dispose();
    sound.dispose();
    assert.deepEqual([tape.live, tape.closed, sound.play(true)], [0, true, false]);
    const after = tape.calls.length;
    settings.set('master', 0.4);
    settings.set('master', had);
    assert.equal(tape.calls.length, after, 'no longer listening to the sliders');
  }
  assert.equal(new CareSound({ createContext: () => null }).play(true), false);
  assert.equal(new CareSound({ createContext: () => { throw new Error('no device'); } }).play(true), false);
});

// ---- with the real game

const contentFile = (n: string): unknown => JSON.parse(text('public/content/' + n + '.json'));
const CONTENT = checkContent({
  activities: contentFile('activities'), map: contentFile('map'), opening: contentFile('opening'),
  missions: ['story', 'side'].flatMap((d) => (contentFile(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: contentFile(d + '/' + n) }))),
}, contentSpecs);
const quiet = Object.fromEntries(CONTENT.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done', step: 0, best: 1 }]));
/** A save after the opening, in which no mission starts by itself. */
const freeGame = (over: { money?: number; progress?: Record<string, number> } = {}): SaveV1 => ({
  version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 780, collectibles: [], unlockedRespawns: [],
  missions: { opening: { state: 'done', step: 10, best: 1 }, ...quiet } as SaveV1['missions'], progress: over.progress ?? {},
  player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: over.money ?? 5000, credits: 0, warningPoints: 0 },
});

interface Play {
  readonly s: Services; readonly mod: CampusCatSheltersModule; readonly storage: Map<string, string>; readonly paid: number[]; readonly errors: unknown[]; readonly tape: Tape;
  /** A prompt that some other module shows, or null. */ other: Services['hud']['prompt'];
  /** Puts the player in front of a shelter, at a distance from its middle. */ at(site: ShelterSite, distance: number): Promise<void>;
  go(x: number, z: number, yaw?: number): Promise<void>; step(ticks?: number): Promise<void>; press(): Promise<void>; saved(): SaveV1; end(): void;
}
/** The game without a screen: map, physics, keys, player and rules, with campus_cat_shelters in its place behind them. */
async function play(over: Parameters<typeof freeGame>[0] = {}, storage = new Map<string, string>()): Promise<Play> {
  const errors: unknown[] = [];
  // The basement of 중앙광장 has no floor here, because its module is not running. What the Game parks there finds no ground.
  const fail = (_where: string, e: unknown): void => { if (!String(e).includes('no ground for patrolCart')) errors.push(e); };
  const random = createRandom(1234), input = createInput(), entities = createEntityStore(), events = createEventBus(fail), environment = createEnvironment(), places = createPlaces(() => s, fail);
  const s = {
    world, sim: createEmptySim(), environment: environment.port, entities, events, input: input.port, places: places.registry, quality: createQuality('low'),
    assets: { has: () => false, all: () => [], load: () => Promise.reject(new Error('no files here')), release() {} },
    save: createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } }),
    hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n: string) => random.stream(n),
  } as unknown as Services;
  const paid: number[] = [];
  events.on('money.changed', (e: GameEvents['money.changed']) => { if (e.reason === 'campus_cat_shelters') paid.push(e.delta); });
  const { tape, make } = fakeAudio();
  const camera = createCamera(s, () => { input.frame(); }), body = createPlayer(s, camera.rig), mod = createCampusCatShelters(s, { headless: true, createContext: make });
  const g: Pick<Play, 'other'> = { other: null };
  const other: GameModule = { name: 'other', async init() {}, tick: { resolve() { if (g.other) s.hud.prompt = g.other; } }, dispose() {} };
  const modules = [
    environment.module, createPhysics(s), createGameplay(s, () => Promise.resolve(CONTENT)), createWorldInteractions(s, { headless: true, audioContext: null }), createNpcInteractions(s, { headless: true }), other, mod, body.module,
  ];
  if (storage.size === 0) s.save.write(freeGame(over));
  const loop = createLoop(modules, { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); } });
  for (const m of modules) await m.init();
  body.control.spawn({ x: -30, y: world.ground(-30, 40)!.y + 0.02, z: 40 }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  const step = async (ticks = 4): Promise<void> => { for (let i = 0; i < ticks; i++) loop.runTicks(1); mod.frame!.animate!(FRAME); mod.frame!.ui!(FRAME); };
  const go = async (x: number, z: number, yaw = 0): Promise<void> => { s.physics.character(entities.playerId)!.teleport({ x, y: world.ground(x, z)!.y + 0.02, z }, yaw); await step(6); };
  await step(10);
  return Object.assign(g, {
    s, mod, storage, paid, errors, tape, step, go,
    async at(site: ShelterSite, distance: number) {
      const [x, z] = pointOf(site, 0, distance);
      await go(x, z, site.yaw);
      const p = entities.get(entities.playerId)!.position;
      assert.ok(Math.hypot(p.x - x, p.z - z) < 0.1, site.id + ': the player stands ' + Math.hypot(p.x - x, p.z - z).toFixed(2) + ' m off');
    },
    async press() { input.port.inject('interact', 1, 1); await step(4); },
    saved(): SaveV1 { const r = s.save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; },
    end() { for (const m of [...modules].reverse()) m.dispose(); },
  });
}

test('23. the prompt comes within 2.6 m, and E opens the card, fills the bowls and plays the sound while the game goes on', async () => {
  const g = await play(), site = SHELTER_SITES[0]!;
  await g.at(site, CARE_RADIUS_M + 0.15);
  assert.equal(g.s.hud.prompt, null);
  await g.press();
  assert.equal(g.mod.open, null, 'E does nothing out of reach');
  await g.at(site, CARE_RADIUS_M - 0.15);
  assert.deepEqual(g.s.hud.prompt, { key: 'E', text: '고양이 급식소 돌보기 — 사료·물 채우기' });
  assert.equal(g.mod.system!.full, 0);
  await g.press();
  assert.deepEqual([g.mod.open!.cat, g.mod.open!.fresh, g.mod.open!.count], [CATS[0], true, 1]);
  assert.deepEqual([g.mod.system!.full, g.mod.sound!.voices, g.tape.started.length], [1, 2, 2]);
  assert.deepEqual(g.s.hud.prompt, { key: 'E', text: CLOSE_PROMPT });
  const clock = g.s.environment.clockMinutes;
  await g.step(60);
  assert.ok(g.s.hud.screen === 'playing' && g.s.environment.clockMinutes > clock, 'the clock runs on');
  assert.ok(g.mod.open, 'the card stays');
  await g.press();
  assert.equal(g.mod.open === null, true, 'E closes the card');
  await g.press();
  assert.deepEqual([(g.mod as CampusCatSheltersModule).open?.fresh, g.mod.sound!.voices], [false, 1], 'the second time the cat only purrs');
  await g.at(site, LEAVE_RADIUS_M - 0.2);
  assert.ok(g.mod.open, 'still beside the shelter');
  await g.at(site, LEAVE_RADIUS_M + 0.2);
  assert.deepEqual([g.mod.open, g.s.hud.prompt], [null, null], 'walking away closes it as well');
  assert.ok(g.tape.calls.every(Number.isFinite));
  assert.deepEqual(g.errors, []);
  g.end();
});

test('24. a prompt of another module goes first and keeps the key', async () => {
  const g = await play();
  g.other = { key: 'E', text: '학생에게 말 걸기' };
  await g.at(SHELTER_SITES[2]!, 1.6);
  assert.equal(g.s.hud.prompt?.text, '학생에게 말 걸기');
  await g.press();
  assert.deepEqual([g.mod.open, g.mod.fed], [null, 0]);
  g.other = null;
  await g.step();
  assert.equal(g.s.hud.prompt?.text, CARE_PROMPT);
  await g.press();
  assert.ok(g.mod.open);
  g.end();
});

test('25. pursuit, falls and menus switch the shelters off, close an open card and stop the sound behind a menu', async () => {
  const g = await play(), site = SHELTER_SITES[3]!, { s } = g, me = s.entities.playerId;
  const busy: Record<string, { on(): void; off(): void }> = {
    pursuit: { on() { (s.sim.pursuit as { state: string }).state = 'chasing'; }, off() { (s.sim.pursuit as { state: string }).state = 'none'; } },
    fall: { on() { s.entities.mutate(me, 'physics', (e) => { e.downedS = 1; }); }, off() { s.entities.mutate(me, 'physics', (e) => { e.downedS = 0; }); } },
    menu: { on() { s.hud.screen = 'paused'; }, off() { s.hud.screen = 'playing'; } },
    map: { on() { s.hud.screen = 'map'; }, off() { s.hud.screen = 'playing'; } },
  };
  for (const [name, { on, off }] of Object.entries(busy)) {
    await g.at(site, 1.6);
    await g.press();
    assert.ok(g.mod.open, name);
    on();
    await g.step(2);
    assert.equal(g.mod.open, null, name + ' closes the card');
    assert.notEqual(s.hud.prompt?.text, CARE_PROMPT, name);
    if (name === 'menu' || name === 'map') assert.equal(g.mod.sound!.sounding, false, name);
    off();
    await g.step(2);
  }
  g.end();
});

test('26. a running mission has no time for cats', async () => {
  const g = await play(), race = CONTENT.activities.find((a) => a.id === 'race')!;
  await g.go(race.at[0], race.at[1]);
  await g.press();
  assert.equal(inspect().running, 'race');
  await g.at(SHELTER_SITES[1]!, 1.6);
  assert.equal(inspect().running, 'race');
  assert.notEqual(g.s.hud.prompt?.text, CARE_PROMPT);
  await g.press();
  assert.deepEqual([g.mod.open, g.mod.fed], [null, 0]);
  g.end();
});

test('27. all five can be cared for on the real map; the last one pays 2,500 won and one toast, once, and a new start knows it', async () => {
  assert.deepEqual([FED_KEY, ALL_FED, COMPLETE_REWARD_WON], ['catshelters.fed', 0b11111, 2500]);
  const g = await play({ money: 5000 }), toasts = new Set<number>();
  const count = (): number => { for (const t of g.s.hud.toasts) if (t.title === COMPLETE_TITLE) toasts.add(t.id); return toasts.size; };
  for (const [i, site] of SHELTER_SITES.entries()) {
    await g.at(site, 1.6);
    assert.equal(g.s.hud.prompt?.text, CARE_PROMPT, site.id + ' offers its card');
    for (const m of g.s.hud.markers) assert.ok(Math.hypot(m.position.x - site.x, m.position.z - site.z) >= 4, site.id + ' is too close to ' + m.id);
    await g.press();
    assert.deepEqual([g.mod.open?.site, g.mod.open?.count], [site, i + 1]);
    assert.equal(g.saved().progress['catshelters.fed'], (1 << (i + 1)) - 1);
    assert.deepEqual(g.paid, i === 4 ? [2500] : []);
    assert.equal(count(), i === 4 ? 1 : 0);
    if (i < 4) await g.press();
  }
  const toast = g.s.hud.toasts.find((t) => t.title === COMPLETE_TITLE)!;
  assert.deepEqual([toast.title, toast.body, toast.tone], ['고대 냥이 수호자', '캠퍼스 급식소 5곳 돌봄 완료! +₩2,500', 'good']);
  assert.equal(g.s.hud.money, 7500);
  assert.deepEqual([g.saved().progress['catshelters.fed'], g.saved().player.money], [31, 7500], 'marks and money are in the same save');
  for (const site of SHELTER_SITES) { if (g.mod.open) await g.press(); await g.at(site, 1.6); await g.press(); assert.equal(g.mod.open?.rewardWon, 0, 'a shelter can be visited again'); }
  assert.deepEqual([g.paid, count()], [[2500], 1]);
  assert.deepEqual(g.errors, []);
  g.end();
  const later = await play({}, g.storage);
  await later.at(SHELTER_SITES[2]!, 1.6);
  assert.deepEqual([later.mod.fed, later.mod.system!.full], [31, 31], 'the bowls are still full');
  await later.press();
  assert.ok(later.mod.open);
  assert.deepEqual(later.paid, []);
  later.end();
});

test('28. damaged saves count as nothing done and can still be completed once', async () => {
  for (const v of [undefined, null, 'x', Number.NaN, -1, 1.5, ALL_FED + 1, Infinity, {}, true]) assert.equal(fedMask(v), 0, String(v));
  assert.deepEqual([fedMask(ALL_FED), countFed(0b10110), SHELTER_COUNT], [31, 3, 5]);
  // The Game itself refuses a save with negative counters as a whole, so those never arrive here.
  for (const broken of [999, 2.5]) {
    const g = await play({ progress: { [FED_KEY]: broken } });
    assert.equal(g.mod.fed, 0);
    await g.at(SHELTER_SITES[4]!, 1.6);
    await g.press();
    assert.deepEqual([g.saved().progress[FED_KEY], g.paid, g.errors], [1 << 4, [], []]);
    g.end();
  }
  assert.equal(nearestShelter({ x: Number.NaN, y: 0, z: 0 }, () => 0), null);
  const s = SHELTER_SITES[0]!;
  assert.equal(nearestShelter({ x: s.x, y: 9, z: s.z }, () => 0), null, 'another floor');
});

// ---- the card on the page

/** As much of a page as the card uses. */
class FakeElement {
  className = ''; textContent = ''; id = ''; type = ''; title = ''; src = ''; alt = '';
  parent: FakeElement | null = null;
  readonly dataset: Record<string, string> = {};
  readonly attributes: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  readonly listeners: Record<string, () => void> = {};
  readonly tag: string;
  constructor(tag: string) { this.tag = tag; }
  append(...more: (FakeElement | string)[]): void {
    for (const m of more) { const e = typeof m === 'string' ? Object.assign(new FakeElement('#text'), { textContent: m }) : m; e.parent = this; this.children.push(e); }
  }
  remove(): void { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  addEventListener(k: string, f: () => void): void { this.listeners[k] = f; }
  all(name: string): FakeElement[] { return this.children.flatMap((c) => [...(c.className.split(' ').includes(name) ? [c] : []), ...c.all(name)]); }
  get text(): string { return this.textContent + this.children.map((c) => c.text).join(''); }
}
function fakePage() {
  const ui = new FakeElement('div'), head = new FakeElement('head'), faces: { status: string; family: string }[] = [], fonts = Object.assign(new EventTarget(), { [Symbol.iterator]: () => faces[Symbol.iterator]() });
  const asked: string[] = [];
  const doc = Object.assign(new EventTarget(), {
    head, body: new FakeElement('body'), pointerLockElement: null as unknown, focused: true, hidden: false, fonts, taken: false,
    createElement: (tag: string) => new FakeElement(tag), getElementById: (id: string) => (id === 'ui' ? ui : null), querySelector: (q: string) => { asked.push(q); return doc.taken ? {} : null; }, hasFocus() { return doc.focused; },
  });
  const win = new EventTarget(), had = (['window', 'document'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
  // Counts what is still being listened to.
  const counts = new Map<EventTarget, number>();
  for (const t of [win, doc, fonts]) {
    counts.set(t, 0);
    const { addEventListener: add, removeEventListener: remove } = t;
    t.addEventListener = (...a: Parameters<typeof add>): void => { counts.set(t, counts.get(t)! + 1); add.apply(t, a); };
    t.removeEventListener = (...a: Parameters<typeof remove>): void => { counts.set(t, counts.get(t)! - 1); remove.apply(t, a); };
  }
  return { ui, head, doc, win, faces, fonts, asked, listening: (t: EventTarget): number => counts.get(t)!, restore() { for (const [k, d] of had) if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]; } };
}

test('29. card and Escape: the whole profile is on the page, Escape closes it before the menu sees the key, and nothing is left behind', async () => {
  // The Game runs first, without a page. Then the page appears and a second module on the same Services shows its card there.
  const g = await play(), canvas = recordCanvas(), page = fakePage();
  try {
    const site = SHELTER_SITES[4]!, cat = CATS[4]!, { tape, make } = fakeAudio();
    const mod = createCampusCatShelters(g.s, { createContext: make });
    await mod.init();
    await g.at(site, 1.6);
    let pressed = false;
    const input = g.s.input.pressed;
    Object.defineProperty(g.s.input, 'pressed', { value: () => pressed, configurable: true, writable: true });
    const tick = (press = false): void => { pressed = press; mod.tick!.script!(TICK); pressed = false; g.s.hud.prompt = null; mod.tick!.resolve!(TICK); };
    const open = (): void => { tick(); tick(true); };
    let menu = 0;
    assert.deepEqual([page.listening(page.win), page.listening(page.doc)], [1, 2]);
    page.win.addEventListener('keydown', () => { menu++; });
    page.doc.addEventListener('pointerlockchange', () => { menu++; });
    const escape = (): Event => { const e = Object.assign(new Event('keydown', { cancelable: true }), { code: 'Escape', repeat: false }); page.win.dispatchEvent(e); return e; };

    assert.equal(escape().defaultPrevented, false, 'without a card Escape belongs to the menu');
    assert.equal(menu, 1);
    // Something else is open.
    page.doc.taken = true;
    open();
    assert.deepEqual([mod.open, g.s.hud.prompt], [null, null], 'no prompt behind another card');
    page.doc.taken = false;
    open();
    const [root] = page.ui.children;
    assert.equal(page.ui.children.length, 1);
    assert.deepEqual([root!.className, root!.children[0]!.className], ['cs-root ccs-root', 'cs-card ccs-card'], 'the names that other modules look for');
    for (const q of [cat.name, cat.trait, cat.spot, mod.open!.saying, site.name, site.place, '특징', '좋아하는 자리', '오늘의 한마디', '사료를 가득 담고 물을 새로 갈았습니다.', '돌본 급식소 1/5', 'E 닫기']) assert.ok(root!.text.includes(q), q);
    assert.equal(root!.all('ccs-mark').length, 5);
    assert.equal(root!.all('ccs-mark').filter((m) => m.dataset.fed === 'true').length, 1);
    assert.ok(root!.all('ccs-portrait')[0]!.src.startsWith('data:image/svg+xml,'));
    assert.equal(root!.all('ccs-card')[0]!.attributes['aria-modal'], 'false');
    assert.ok(mod.sound!.sounding);
    page.doc.hidden = true;
    page.doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(mod.sound!.sounding, false, 'silent in a hidden tab');
    assert.equal(escape().defaultPrevented, true);
    assert.equal(menu, 1, 'the menu stays closed');
    assert.equal(page.ui.children.length, 0);

    // With the mouse steering, the browser only reports that the mouse is free again.
    open();
    page.doc.dispatchEvent(new Event('pointerlockchange'));
    assert.deepEqual([mod.open, menu], [null, 1]);
    open();
    page.doc.focused = false;
    page.doc.dispatchEvent(new Event('pointerlockchange'));
    assert.equal(menu, 2, 'another window came up: the game may pause');
    assert.ok(mod.open);
    page.ui.all('ccs-close')[0]!.listeners.click!();
    assert.equal(mod.open, null);
    open();
    page.doc.taken = true;
    mod.frame!.ui!(FRAME);
    assert.equal(page.ui.children.length, 0, 'gone behind another card');
    page.doc.taken = false;
    open();
    assert.equal(page.head.children.length, 1, 'one style sheet');

    // The boards are drawn once more when the font of the headlines is there.
    const once = canvas.texts.length;
    page.fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, once, 'another font');
    page.faces.push({ status: 'loaded', family: 'Nanum Notice' });
    page.fonts.dispatchEvent(new Event('loadingdone'));
    page.fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, once * 2);

    mod.dispose();
    assert.equal(page.ui.children.length + page.head.children.length, 0);
    assert.deepEqual([tape.live, tape.closed], [0, true]);
    escape();
    assert.equal(menu, 3);
    assert.deepEqual([page.listening(page.win), page.listening(page.doc), page.listening(page.fonts)], [1, 1, 0], 'only the listeners of this test are left');
    Object.defineProperty(g.s.input, 'pressed', { value: input, configurable: true, writable: true });
  } finally {
    page.restore();
    canvas.restore();
  }
  g.end();
});

test('30. the shared list of overlays may name cs-root: the card does not close itself, and still yields to the panel of campus_sports', () => {
  const list = OTHER_OVERLAYS.split(', ');
  assert.deepEqual(list.filter((q) => q.includes('.cs-')), ['.cs-root:not([hidden]):not(.ccs-root)']);
  for (const q of OVERLAYS.split(', ')) if (!q.includes('.cs-')) assert.ok(list.includes(q), q);
  assert.ok(list.includes('.cb-root .cb-card'));
});

test('31. the card keeps to paper, ink and crimson, to its own rules, and to the place that campus_boards has checked at every window size', () => {
  const css = CARD_CSS.replace(/@keyframes [\w-]+ \{ (?:from|to) \{[^}]*\} \}/g, '').replace(/@media \([^)]*\) \{/g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)], selectors = rules.flatMap((m) => m[1]!.split(/,(?![^(]*\))/)).map((q) => q.trim()).filter(Boolean);
  assert.ok(selectors.length > 20);
  for (const q of selectors) assert.ok(/^(?:#ui\S* )?\.ccs-root/.test(q), q + ' would reach the panel of campus_sports');
  assert.deepEqual([...new Set(CARD_CSS.match(/#[0-9a-f]{6}\b/g))].sort(), ['#1a1715', '#8b0029', '#f6f1e7']);
  assert.ok(!CARD_CSS.includes('!important'));
  // campus_sports styles cs-card too. Everything it sets there is set again here.
  const theirs = /:where\(\.cs-root\) \.cs-card\{([^}]*)\}/.exec(SPORTS_CSS)![1]!, mine = rules.find((m) => m[1]!.trim() === '.ccs-root .ccs-card')![2]!;
  for (const [, key] of theirs.matchAll(/(?:^|;)([\w-]+):/g)) assert.ok(new RegExp('(?:^|[; ])' + key!.replace('border-top', 'border') + ':').test(mine), key + ' leaks in');
  for (const rule of [
    'bottom: calc(var(--ccs-gap) + var(--ccs-dial) + 3.6em); width: min(27em, calc(100vw - 23.5em - 3 * var(--ccs-gap))); max-height: calc(100vh - 2 * var(--ccs-gap) - var(--ccs-dial) - 3.6em)', 'width: min(27em, calc(100vw - 21em - 3 * var(--ccs-gap)))',
    'top: calc(var(--ccs-gap) + 17em); bottom: auto; width: calc(100vw - 2 * var(--ccs-gap)); max-height: max(8em, calc(100vh - 2 * var(--ccs-gap) - 41em))', '--ccs-gap: 1.5em; --ccs-dial: 12.6em', '--ccs-gap: 1em; --ccs-dial: 11.2em',
  ]) { assert.ok(CARD_CSS.includes(rule), rule); assert.ok(BOARD_CSS.includes(rule.replaceAll('--ccs-', '--cb-')), 'campus_boards has moved: ' + rule); }
});

test('32. the wiring adds one import and one entry between campusClubFair and weatherLife, and nothing else', () => {
  const line = "import { createModule as campusCatShelters } from '../places/campus_cat_shelters/module.ts';", lines = text('patches/w20_campus_cat_shelters_wiring.patch').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('campusClubFair, weatherLife,', 'campusClubFair, campusCatShelters, weatherLife,'));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('campusCatShelters')) { assert.ok(modules.includes(line)); assert.match(modules, /campusClubFair, campusCatShelters, weatherLife,/); } else assert.ok(modules.includes(minus[0]!), 'the patch no longer fits src/app/modules.ts');
});
