/**
 * GameModule anam_cafe_patios against the real map, the walking lines of nav.bin, the triangles the city generator draws with and without the shop
 * survey, and everything the other modules put near the ground.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { createModule as campusAnimals } from '../../src/actors/campus_animals/module.ts';
import { planBuilding } from '../../src/city/buildings/plan.ts';
import { buildChunk, withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, KERB_HEIGHT } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { merge } from '../../src/city/core/merge.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { beforeDoor } from '../../src/city/props/furniture.ts';
import { buildProto } from '../../src/city/props/protos.ts';
import type { ProtoName } from '../../src/city/props/street.ts';
import { fitShops } from '../../src/city/shops/front.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { FONT_FILES } from '../../src/city/signs/font.ts';
import type { Fonts } from '../../src/city/signs/font.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { createModule as anamSpeedTraps } from '../../src/gameplay/anam_speed_traps/module.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { BOARD_RADIUS_M, STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { createModule as campusShuttleTravel } from '../../src/gameplay/campus_shuttle_travel/module.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { createModule as campusSports } from '../../src/gameplay/campus_sports/module.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { createModule as tigerBadges } from '../../src/gameplay/tiger_badges/module.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createModule as worldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createModule as anamAlleyCraft } from '../../src/places/anam_alley_craft/module.ts';
import { ALLEY_SITES } from '../../src/places/anam_alley_craft/sites.ts';
import { createModule as anamAtmosphere } from '../../src/places/anam_atmosphere/module.ts';
import {
  ATLAS_SIZE, AnamCafePatiosSystem, buildChair, buildRoundTable, buildSetting, buildSquareTable, CELLS, CHAIR_TINTS, createAnamCafePatios, createModule, CULL_DISTANCE_M, DISTRICT_LABELS, GLOW_FROM,
  GLOW_FULL, GLOW_SIZE, glowOf, HALF_D_M, HALF_W_M, HEIGHT_M, LAMP_GLOW, LIT_CELLS, MAX_DRAW_CALLS, MAX_FOOT_GAP_M, MIN_CROSSING_CLEARANCE_M, MIN_DOOR_SIDE_M, MIN_HOLE_CLEARANCE_M, MIN_PASSAGE_M,
  MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALK_LINE_M, MIN_WATER_CLEARANCE_M, MODULE_NAME, PATIO_SITES, PAVEMENT_LIFT_M, placeParts, TABLE_TOP_M, WALL_GAP_M, WET_DARKER,
  WET_ROUGHNESS,
} from '../../src/places/anam_cafe_patios/index.ts';
import type { AnamCafePatiosModule, PatioDistrict, PatioPart, PatioSite } from '../../src/places/anam_cafe_patios/index.ts';
import { createModule as anamFoodStalls } from '../../src/places/anam_food_stalls/module.ts';
import { EAT_RADIUS_M, STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import * as front from '../../src/places/anam_front_district/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { createModule as anamSignageCraft } from '../../src/places/anam_signage_craft/module.ts';
import { BOARD } from '../../src/places/anam_signage_craft/config.ts';
import { BOARDS } from '../../src/places/anam_signage_craft/sites.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import { createModule as campusArchDetail } from '../../src/places/campus_arch_detail/module.ts';
import { createModule as campusBoards } from '../../src/places/campus_boards/module.ts';
import { createModule as campusFestival } from '../../src/places/campus_festival/module.ts';
import { createModule as campusFlora } from '../../src/places/campus_flora/module.ts';
import { createModule as campusLivingFx } from '../../src/places/campus_living_fx/module.ts';
import { createModule as campusMonuments } from '../../src/places/campus_monuments/module.ts';
import { createModule as campusTerraces } from '../../src/places/campus_terraces/module.ts';
import { TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { createModule as campusTransit } from '../../src/places/campus_transit/module.ts';
import { LINES } from '../../src/places/campus_transit/routes.ts';
import { createModule as campusViewpoints } from '../../src/places/campus_viewpoints/module.ts';
import { LOOK_RADIUS_M, VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import * as life from '../../src/places/chamsari_life/sites.ts';
import { createModule as landmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createModule as nightCampus } from '../../src/places/night_campus/module.ts';
import { createModule as roadCraft } from '../../src/places/road_craft/module.ts';
import { createModule as scienceBeophuCraft } from '../../src/places/science_beophu_craft/module.ts';
import { STANDS as STATUES } from '../../src/places/tripo_heroes/sites.ts';
import { createModule as waterCraft } from '../../src/places/water_craft/module.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
type P2 = readonly [number, number];

/**
 * 참살이길 has raised pavements of 4.4 m according to the shop survey (assets-src/city/shops). The public mirror comes without that folder, so this
 * one street record stands in for it there. With the survey the tests look at both cities, with the surveyed shops and with the generated ones.
 */
const STREET: ShopFile = {
  area: 'chamsari-street', note: '', items: [], buildings: [], shops: [],
  streets: [{ road: '183895344', walk: 4.4, paving: 'stonePaving', pavingColour: '#ffffff', gutter: 0.5, lines: null, survey: null, flag: 'assumed' }],
};
const survey = shopFiles();
const plain = new CityIndex(withSurveyed(cityData(world, [STREET])));
/**
 * The game draws the fronts of these four houses from the survey. The generator guesses other doors for them, which only a copy without the survey
 * shows, so guessed doors of these houses do not count. Before the first two it also guesses a stair or things on the pavement.
 */
const GUESSED_DOORS: ReadonlySet<string> = new Set(['vw15650-22705', '909d9955-c726-4813-a232-d9b2ffc1809c', 'vw16399-22955', 'd6a53211-9ea9-4313-ba2b-aede8165e08b']);
const GUESSED_THINGS: ReadonlySet<string> = new Set([...GUESSED_DOORS].slice(0, 2));
const CITIES: readonly CityIndex[] = survey.length > 0 ? [new CityIndex(withSurveyed(cityData(world, survey))), plain] : [plain];

// ---- geometry of the map, written out here so that the module does not check itself

function inRing(x: number, z: number, ring: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[j]!;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
function toSegment(x: number, z: number, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const q = dx * dx + dz * dz;
  const t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / q)) : 0;
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}
/** 0 inside the ring. */
const toRing = (x: number, z: number, ring: readonly P2[]): number => (inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, toSegment(x, z, a, ring[(i + 1) % ring.length]!)), Infinity));

interface Pose { readonly x: number; readonly z: number; readonly yaw: number }
const pointOf = (q: Pose, u: number, v: number): P2 => {
  const [sin, cos] = [Math.sin(q.yaw), Math.cos(q.yaw)];
  return [q.x + u * cos + v * sin, q.z - u * sin + v * cos];
};
/** Points at most 0.1 m apart over a rectangle in the frame of a site, edges included. */
function over(q: Pose, u0: number, u1: number, v0: number, v1: number): P2[] {
  const out: P2[] = [];
  const nu = Math.ceil((u1 - u0) / 0.1);
  const nv = Math.ceil((v1 - v0) / 0.1);
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(pointOf(q, u0 + ((u1 - u0) * i) / nu, v0 + ((v1 - v0) * k) / nv));
  return out;
}
const planOf = (q: Pose): P2[] => over(q, -HALF_W_M, HALF_W_M, -HALF_D_M, HALF_D_M);
/** The free way in front of a set. */
const wayOf = (q: Pose): P2[] => over(q, -HALF_W_M, HALF_W_M, HALF_D_M, HALF_D_M + MIN_PASSAGE_M);
/** Distance from a point to a rectangle in the frame of a site, 0 inside. */
function toBox(q: Pose, x: number, z: number, v0: number, v1: number): number {
  const [sin, cos] = [Math.sin(q.yaw), Math.cos(q.yaw)];
  const [dx, dz] = [x - q.x, z - q.z];
  const [u, v] = [dx * cos - dz * sin, dx * sin + dz * cos];
  return Math.hypot(Math.max(0, Math.abs(u) - HALF_W_M), Math.max(v0 - v, 0, v - v1));
}
const toPlan = (q: Pose, x: number, z: number): number => toBox(q, x, z, -HALF_D_M, HALF_D_M);
const toWay = (q: Pose, x: number, z: number): number => toBox(q, x, z, HALF_D_M, HALF_D_M + MIN_PASSAGE_M);
/** Least distance from a set to a line. */
function toLine(q: Pose, a: P2, b: P2): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1));
  let least = Infinity;
  for (let i = 0; i <= n; i++) least = Math.min(least, toPlan(q, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n));
  return least;
}

interface Way { readonly a: P2; readonly b: P2; readonly half: number; readonly name: string | null }
const legs = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2, name: r.name })));
const DRIVE = legs(file.roads.filter((r) => r.drive && !r.tunnel));
const STAIRS = legs(file.roads.filter((r) => r.kind === 'steps'));
const CROSSINGS = legs(file.roads.filter((r) => r.kind === 'crossing'));
const WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
const WALKS: readonly Way[] = (() => {
  const { nav } = world;
  const node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  const out: Way[] = [];
  for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Walk) out.push({ a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!), half: 0, name: null });
  return out;
})();
const near = (list: readonly Way[], q: Pose, reach = 8): Way[] => list.filter((w) => toSegment(q.x, q.z, w.a, w.b) < w.half + reach);
/** Metres to the edge of the nearest of these ways, negative on it. */
const edge = (list: readonly Way[], x: number, z: number): number => list.reduce((d, w) => Math.min(d, toSegment(x, z, w.a, w.b) - w.half), Infinity);

/** Doors, stairs and garages of shops, front doors of other houses and the open parking below them, on the frames of their walls. */
interface Opening { readonly f: { x: number; z: number; rx: number; rz: number; nx: number; nz: number }; readonly u0: number; readonly u1: number; readonly what: string }
function openingsNear(ix: CityIndex, q: Pose): Opening[] {
  const out: Opening[] = [];
  for (const f of ix.footprints.in(q.x - 5, q.z - 5, q.x + 5, q.z + 5)) {
    if (f.info.owner !== 'city' || f.info.kind === 'roof' || (ix === plain && GUESSED_DOORS.has(f.info.id))) continue;
    const p = planBuilding(ix, f);
    for (const w of p.walls) {
      const { length } = w.f;
      const shops = fitShops(w.shops, w.f, length).filter((shop) => shop.floor === 0 && shop.front);
      for (const shop of shops) {
        let u = shop.u0;
        for (const b of shop.front!.bays) {
          if (b.kind === 'door' || b.kind === 'stairs' || b.kind === 'garage') out.push({ f: w.f, u0: u, u1: u + b.width, what: b.kind + ' of ' + shop.id });
          u += b.width;
        }
      }
      if (shops.length > 0 || p.campus) continue;
      // The same rule as in wall() of src/city/buildings/shell.ts, which hands out no list of these.
      if (p.pilotis && w.street < 9 && length > 6) out.push({ f: w.f, u0: 0, u1: length, what: 'parking below ' + f.info.id });
      else if (w.street < 12 && length > 2.4) {
        const u0 = Math.max(0.5, Math.min(length - 1.7, length * (0.25 + 0.5 * p.seed)));
        out.push({ f: w.f, u0, u1: u0 + 1.2, what: 'front door of ' + f.info.id });
      }
    }
  }
  return out;
}

/** Everything on the map that a set at this place would be in the way of. Empty for a good place. */
function problems(q: Pose): string[] {
  const out = new Set<string>();
  const [plan, way] = [planOf(q), wayOf(q)];
  const [drive, stairs, crossings] = [near(DRIVE, q), near(STAIRS, q), near(CROSSINGS, q)];
  const rings = [...file.buildings.filter((b) => b.ring.some(([x, z]) => Math.hypot(x - q.x, z - q.z) < 120)).map((b) => b.ring), ...CITIES.flatMap((ix) => ix.footprints.in(q.x - 6, q.z - 6, q.x + 6, q.z + 6).map((f) => f.ring))]
    .filter((ring) => toRing(q.x, q.z, ring) < 6);
  const gap = Math.min(...plan.map(([x, z]) => rings.reduce((d, r) => Math.min(d, toRing(x, z, r)), Infinity)));
  if (plan.some(([x, z]) => world.buildingAt(x, z) !== null)) out.add('inside a building');
  if (gap < WALL_GAP_M[0]) out.add('too close to a wall');
  if (gap > WALL_GAP_M[1]) out.add('away from the wall');
  if (plan.some(([x, z]) => edge(drive, x, z) < MIN_ROAD_CLEARANCE_M)) out.add('too close to the carriageway');
  if (way.some(([x, z]) => edge(drive, x, z) < 0)) out.add('no passage before the carriageway');
  if (way.some(([x, z]) => rings.some((r) => inRing(x, z, r)))) out.add('no passage before a wall');
  for (const [x, z] of [...plan, ...way]) {
    if (edge(stairs, x, z) < MIN_STAIR_CLEARANCE_M || CITIES.some((ix) => onSteps(ix, x, z, 0.3))) out.add('at stairs');
    if (edge(crossings, x, z) < MIN_CROSSING_CLEARANCE_M) out.add('on a crossing');
    if (file.holes.some((h) => toRing(x, z, h.ring) < MIN_HOLE_CLEARANCE_M)) out.add('at an opening');
    if (WET.some((a) => toRing(x, z, a.ring) < MIN_WATER_CLEARANCE_M)) out.add('at water');
  }
  for (const [x, z] of plan) {
    if (CITIES.some((ix) => beforeDoor(ix, x, z, 0.1))) out.add('before a campus door');
    const g = world.ground(x, z);
    if (!g || !['sidewalk', 'stone'].includes(g.surface)) out.add('not on a pavement');
    else if (g.normal.y < 0.995) out.add('on a slope');
  }
  for (const o of CITIES.flatMap((ix) => openingsNear(ix, q))) for (const [x, z] of plan) {
    const along = (x - o.f.x) * o.f.rx + (z - o.f.z) * o.f.rz;
    const away = (x - o.f.x) * o.f.nx + (z - o.f.z) * o.f.nz;
    if (along > o.u0 - MIN_DOOR_SIDE_M && along < o.u1 + MIN_DOOR_SIDE_M && away > -0.5 && away < 2.4) out.add('before a door');
  }
  if (near(WALKS, q).some((w) => toLine(q, w.a, w.b) < MIN_WALK_LINE_M)) out.add('on a walking line');
  return [...out];
}

/** Sites whose surroundings reach this point. */
const around = (x: number, z: number, reach = 4): readonly PatioSite[] => PATIO_SITES.filter((s) => Math.abs(s.x - x) < reach && Math.abs(s.z - z) < reach);
/** Nothing of this radius at this point may touch a set or the way in front of it. */
let met = 0;
/** Houses whose sets apart() leaves out at the moment. */
let left: ReadonlySet<string> = new Set();
function apart(what: string, x: number, z: number, r = 0, gap = 0.03): void {
  for (const s of around(x, z)) {
    if (left.has(s.building)) continue;
    met++;
    assert.ok(toPlan(s, x, z) >= r + gap, s.id + ' touches ' + what + ' at ' + x.toFixed(2) + ', ' + z.toFixed(2) + ': ' + toPlan(s, x, z).toFixed(2) + ' m');
    assert.ok(toWay(s, x, z) > r, what + ' narrows the way in front of ' + s.id + ': ' + toWay(s, x, z).toFixed(2) + ' m');
  }
}
/** Every triangle between the ankles and the head of a passer-by, looked at every 6 cm. */
function triangle(what: string, a: Vector3, b: Vector3, c: Vector3): void {
  const [x0, x1, z0, z1] = [Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x), Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z)];
  if (!PATIO_SITES.some((s) => x0 < s.x + 3 && x1 > s.x - 3 && z0 < s.z + 3 && z1 > s.z - 3)) return;
  const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.06));
  for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
    const w = n - u - v;
    const x = (a.x * u + b.x * v + c.x * w) / n;
    const z = (a.z * u + b.z * v + c.z * w) / n;
    if (around(x, z, 3).length === 0) continue;
    const up = (a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z);
    // Paving and paint lie below, awnings and signs hang above people's heads.
    if (up > PAVEMENT_LIFT_M + 0.04 && up < 2.2) apart(what, x, z);
  }
}
const box = (what: string, q: Pose, u0: number, u1: number, v0: number, v1: number): void => { if (around(q.x, q.z, 9).length > 0) for (const [x, z] of over(q, u0, u1, v0, v1)) apart(what, x, z); };

// ---- a scene without a browser

interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: Record<string, unknown>; readonly touched: string[] }
function harness(x = PATIO_SITES[0]!.x, z = PATIO_SITES[0]!.z): Harness {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 2000);
  camera.position.set(x, 20, z);
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0, timeScale: 1 };
  const touched: string[] = [];
  // Every port that a decoration has no business with writes down that it was used.
  const port = (name: string): object => new Proxy({}, { get: (_t, key) => { touched.push(name + '.' + String(key)); return () => () => undefined; }, set: (_t, key) => { touched.push(name + '.' + String(key) + ' ='); return true; } });
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async (id: string) => { touched.push('assets.' + id); throw new Error('no file'); }, release() {} };
  const save = { read: () => ({ status: 'empty' }), write() { touched.push('save.write'); }, clear() {} };
  const services = { world, scene, camera, environment, assets, save, physics: port('physics'), events: port('events'), input: port('input'), entities: port('entities'), places: port('places'), hud: port('hud'), random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, touched };
}
async function started(h: Harness): Promise<AnamCafePatiosModule> {
  const mod = createAnamCafePatios(h.services);
  await mod.init();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const BUILDERS: Readonly<Record<PatioPart, () => BufferGeometry>> = { table_round: buildRoundTable, table_square: buildSquareTable, chair: buildChair, setting: buildSetting };
const PARTS = Object.keys(BUILDERS) as PatioPart[];
const corner = (g: BufferGeometry, i: number, m?: Matrix4): Vector3 => { const v = new Vector3().fromBufferAttribute(g.getAttribute('position'), i); return m ? v.applyMatrix4(m) : v; };

test('1. the module starts on its own, init() is idempotent and one group stands at the origin', async () => {
  const h = harness();
  const mod = createModule(h.services) as AnamCafePatiosModule;
  assert.equal(mod.name, 'anam_cafe_patios');
  assert.equal(MODULE_NAME, mod.name);
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.length, 1);
  const root = h.scene.children[0]!;
  assert.deepEqual([root.name, root.type, ...root.position.toArray(), ...root.scale.toArray()], ['anam_cafe_patios', 'Group', 0, 0, 0, 1, 1, 1]);
  assert.deepEqual(root.matrix.elements, new Matrix4().elements);
  mod.dispose();
});

test('2. ten sets: four in 참살이길, three in 고대앞, two in 법후, one at 안암오거리, each with table, two chairs and its setting', () => {
  assert.equal(PATIO_SITES.length, 10);
  const count = (d: PatioDistrict): number => PATIO_SITES.filter((s) => s.district === d).length;
  assert.deepEqual([count('chamsari'), count('godae_ap'), count('beophu'), count('ogeori')], [4, 3, 2, 1]);
  assert.deepEqual(Object.values(DISTRICT_LABELS), ['참살이길', '고대앞', '법후', '안암오거리']);
  assert.equal(new Set(PATIO_SITES.map((s) => s.id)).size, 10);
  const parts = placeParts(world);
  for (const s of PATIO_SITES) assert.deepEqual(parts.filter((p) => p.site === s).map((p) => p.part).sort(), ['chair', 'chair', 'setting', s.table === 'round' ? 'table_round' : 'table_square'], s.id);
  assert.ok(['round', 'square'].every((t) => PATIO_SITES.filter((s) => s.table === t).length >= 4), 'both kinds of table');
  assert.ok(new Set(PATIO_SITES.map((s) => s.tint)).size === CHAIR_TINTS.length, 'every stain is used');
});

test('3. every set looks at the street it is named after, in its own quarter and off the campus', () => {
  const quarter: Readonly<Record<PatioDistrict, readonly RegExp[]>> = {
    chamsari: [/^고려대로24길$/], godae_ap: [/^(제기로5길|고려대로26길)$/], beophu: [/^(북악산로(27|29|31)?길?|종암로(3|5)길)$/], ogeori: [/./],
  };
  const middle: Readonly<Record<PatioDistrict, readonly [number, number, number]>> = { chamsari: [-410, 415, 205], godae_ap: [-150, 200, 330], beophu: [80, -500, 200], ogeori: [-415, 590, 130] };
  const campus = file.areas.filter((a) => a.kind === 'university');
  for (const s of PATIO_SITES) {
    assert.ok(quarter[s.district].some((r) => r.test(s.street)), s.id + ' in ' + s.street);
    const [x, z, reach] = middle[s.district];
    assert.ok(Math.hypot(s.x - x, s.z - z) < reach, s.id + ' lies outside its quarter');
    // Straight ahead the first thing that is not pavement is that street.
    let ahead: Way | undefined;
    for (let v = HALF_D_M; v < 10 && !ahead; v += 0.1) { const p = pointOf(s, 0, v); ahead = DRIVE.find((w) => toSegment(p[0], p[1], w.a, w.b) < w.half); }
    assert.equal(ahead?.name, s.street, s.id);
    for (const a of campus) assert.equal(inRing(s.x, s.z, a.ring), false, s.id + ' stands on the campus');
    for (const t of TERRACE_SITES) assert.ok(Math.hypot(t.x - s.x, t.z - s.z) > 25, s.id + ' is close to ' + t.id);
  }
});

test('4. no set enters a building, and each stands 0.35 to 0.8 m in front of its own shop wall with its back to it', () => {
  assert.deepEqual([...WALL_GAP_M], [0.35, 0.8]);
  for (const s of PATIO_SITES) {
    const plan = planOf(s);
    for (const [x, z] of plan) assert.equal(world.buildingAt(x, z), null, s.id);
    const own = file.buildings.find((b) => b.id === s.building);
    assert.ok(own, s.id + ' has no house');
    for (const ring of [own.ring, ...CITIES.map((ix) => ix.byId.get(s.building)!.ring)]) {
      const d = Math.min(...plan.map(([x, z]) => toRing(x, z, ring)));
      assert.ok(d >= WALL_GAP_M[0] && d <= WALL_GAP_M[1], s.id + ' is ' + d.toFixed(3) + ' m from its wall');
      for (const u of [-0.6, 0, 0.6]) assert.ok(inRing(...pointOf(s, u, -HALF_D_M - 0.95), ring), s.id + ' does not turn its back to the wall');
    }
  }
});

test('5. walls, roads, crossings, stairs, openings, water, doors, slopes and walking lines: no set is in the way of anything on the map', () => {
  assert.ok(MIN_PASSAGE_M >= 1.8 && MIN_ROAD_CLEARANCE_M >= 1.8 && DRIVE.length > 500 && STAIRS.length > 20 && CROSSINGS.length > 100 && WET.length >= 6 && file.holes.length >= 10 && WALKS.length > 1000);
  for (const s of PATIO_SITES) assert.deepEqual(problems(s), [], s.id);
});

test('6. those checks notice a bad place', () => {
  const s = PATIO_SITES[0]!;
  const moved = (u: number, v: number, turn = 0): string[] => { const [x, z] = pointOf(s, u, v); return problems({ x, z, yaw: s.yaw + turn }); };
  assert.ok(moved(0, -0.6).includes('too close to a wall') || moved(0, -0.6).includes('inside a building'));
  assert.ok(moved(0, -2).includes('inside a building'));
  assert.ok(moved(0, 0.7).includes('away from the wall'));
  assert.ok(moved(0, 0, Math.PI).includes('no passage before a wall'));
  const road = DRIVE.find((w) => w.name === s.street)!;
  assert.ok(problems({ x: road.a[0], z: road.a[1], yaw: 0 }).includes('too close to the carriageway'));
  assert.ok(problems({ x: road.a[0], z: road.a[1], yaw: 0 }).includes('no passage before the carriageway'));
  assert.ok(problems({ x: CROSSINGS[0]!.a[0], z: CROSSINGS[0]!.a[1], yaw: 0 }).includes('on a crossing'));
  assert.ok(problems({ x: STAIRS[0]!.a[0], z: STAIRS[0]!.a[1], yaw: 0 }).includes('at stairs'));
  assert.ok(problems({ x: file.holes[0]!.ring[0]![0], z: file.holes[0]!.ring[0]![1], yaw: 0 }).includes('at an opening'));
  assert.ok(problems({ x: WET[0]!.ring[0]![0], z: WET[0]!.ring[0]![1], yaw: 0 }).includes('at water'));
  const walk = WALKS.find((w) => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) > 5)!;
  assert.ok(problems({ x: walk.a[0], z: walk.a[1], yaw: 0 }).includes('on a walking line'));
  // A set right before the nearest shop door of the first houses that have one.
  const doors = PATIO_SITES.flatMap((q) => CITIES.flatMap((ix) => openingsNear(ix, q)));
  assert.ok(doors.length >= 5, doors.length + ' doors, stairs and garages beside the sets');
  const d = doors[0]!;
  const u = (d.u0 + d.u1) / 2;
  const out = 0.5 + HALF_D_M;
  assert.ok(problems({ x: d.f.x + d.f.rx * u + d.f.nx * out, z: d.f.z + d.f.rz * u + d.f.nz * out, yaw: Math.atan2(d.f.nx, d.f.nz) }).includes('before a door'));
  // Two places that looked free until their pictures were seen: before the front door of a house, and before the parking below another.
  assert.ok(problems({ x: -404.941, z: 492.815, yaw: -1.55108 }).includes('before a door'));
  assert.ok(problems({ x: 119.066, z: -517.788, yaw: -1.22456 }).includes('before a door'));
});

test('7. no triangle that the city draws near the ground touches a set or the 1.8 m in front of it, with and without the shop survey', (t) => {
  if (survey.length === 0) t.diagnostic('NOT RUN without assets-src/city/shops: ' + PATIO_SITES.filter((s) => GUESSED_THINGS.has(s.building)).map((s) => s.id).join(', ') + ' against their surveyed fronts');
  const glyph = { advance: 0.6, minX: 0, maxX: 0.5, minY: 0, maxY: 0.7, points: [], triangles: [], loops: [] };
  const fonts = new Map(Object.keys(FONT_FILES).map((n) => [n, { has: () => true, glyph: () => glyph }])) as unknown as Fonts;
  const keys = new Set(PATIO_SITES.flatMap((s) => [-4, 4].flatMap((a) => [-4, 4].map((b) => chunkOf(s.x + a, s.z + b)))));
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let triangles = 0;
  let placed = 0;
  met = 0;
  for (const ix of CITIES) for (const key of keys) for (const layer of ['base', 'detail'] as const) {
    left = ix === plain ? GUESSED_THINGS : new Set();
    const [cx, cz] = key.split('_').map(Number) as [number, number];
    const r = buildChunk(ix, cx, cz, 0, fonts, layer);
    const [ox, oy, oz] = r.geo.origin;
    for (const p of r.geo.parts) for (let k = 0; k < p.index.length; k += 3) {
      [a, b, c].forEach((v, j) => v.fromArray(p.position, p.index[k + j]! * 3).add({ x: ox, y: oy, z: oz }));
      triangles++;
      triangle(p.material + ' of the city', a, b, c);
    }
    for (const [name, list] of Object.entries(r.placements)) for (const [x, y, z, yaw, scale] of list) {
      placed++;
      // Fallen leaves lie flat. Of a tree the trunk counts, its crown is above people's heads.
      if (name === 'leaves' || around(x, z, 6).length === 0) continue;
      if (/^(tree|pine)/.test(name)) { apart(name, x, z, 0.3); continue; }
      if (!/^(lampPost|shrub|ac)/.test(name)) { apart(name, x, z, 0.2); continue; }
      const m = new Matrix4().makeRotationY(yaw).scale(new Vector3(scale, scale, scale)).setPosition(x, y, z);
      for (const p of merge(buildProto(name as ProtoName, 1)).parts) for (let k = 0; k < p.index.length; k += 3) {
        [a, b, c].forEach((v, j) => v.fromArray(p.position, p.index[k + j]! * 3).applyMatrix4(m));
        triangle(name, a, b, c);
      }
    }
  }
  left = new Set();
  assert.ok(triangles > 500_000 && placed > 200 && met > 1000, [triangles, placed, met].join());
});

test('8. trees, hydrants, road signs, cones, bins, boards, tables and chairs of world_impacts stay clear', () => {
  const keep = [...life.STANDS, ...STATUES].map((q): P2 => [q.x, q.z]);
  const radius: Readonly<Record<string, number>> = { table: 0.42, aBoard: 0.33, trashBin: 0.3, chair: 0.25, hydrant: 0.2, cone: 0.18 };
  let things = 0;
  for (const ix of CITIES) {
    const { props, trees } = planLayout(ix, keep);
    things += props.length;
    for (const p of props) apart(p.kind, p.x, p.z, radius[p.kind] ?? 0.12);
    for (const t of trees) apart('tree', t.x, t.z, 0.3);
  }
  assert.ok(things > 1000, things + ' things');
});

test('9. nothing of chamsari_life, anam_front_district, beophu_district or tripo_heroes comes close', () => {
  met = 0;
  for (const q of life.STANDS) { const [w, d] = life.sizeOf(q.model); box(q.id, { ...q, yaw: q.turn }, -w, w, -d, d); }
  for (const q of front.STANDS) {
    const k = front.KINDS[q.model];
    if (k.mount !== 'ground' && q.lift + k.min[1] > 2.2) continue;
    box(q.id, { ...q, yaw: q.turn }, k.min[0], k.max[0], k.min[2], k.max[2]);
  }
  for (const q of beophu.STANDS) {
    if (q.up !== undefined && q.up > 2.2) continue;
    const [x0, x1, z0, z1] = beophu.boxOf(q);
    box(q.id, { ...q, yaw: q.turn }, x0, x1, z0, z1);
  }
  for (const q of STATUES) if (q.fixedY === null) box(q.id, { ...q, yaw: q.turn }, -1.3, 1.3, -1, 1);
  assert.ok(life.STANDS.length > 50 && front.STANDS.length > 50 && beophu.STANDS.length > 50 && met > 0, 'the check must have met something');
});

test('10. no triangle that 24 other modules draw near the ground touches a set or the way in front of it', async () => {
  const modules: readonly (readonly [string, ModuleFactory])[] = [
    ['anam_alley_craft', anamAlleyCraft], ['anam_food_stalls', anamFoodStalls], ['anam_speed_traps', anamSpeedTraps], ['campus_shuttle_travel', campusShuttleTravel], ['campus_viewpoints', campusViewpoints],
    ['campus_terraces', campusTerraces], ['campus_boards', campusBoards], ['world_interactions', worldInteractions], ['anam_signage_craft', anamSignageCraft], ['science_beophu_craft', scienceBeophuCraft],
    ['campus_monuments', campusMonuments], ['landmark_craft', landmarkCraft], ['campus_flora', campusFlora], ['campus_arch_detail', campusArchDetail], ['road_craft', roadCraft], ['campus_sports', campusSports],
    ['campus_festival', campusFestival], ['campus_transit', campusTransit], ['night_campus', nightCampus], ['water_craft', waterCraft], ['anam_atmosphere', anamAtmosphere], ['campus_living_fx', campusLivingFx],
    ['tiger_badges', tigerBadges], ['campus_animals', campusAnimals],
  ];
  assert.equal(modules.length, 24);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const m = new Matrix4();
  for (const [name, create] of modules) {
    const h = harness();
    // An empty game: nobody is there, no place is entered, no key is held.
    const nobody = new Proxy({}, { get: (_t, key) => (key === 'all' ? () => [] : key === 'get' || key === 'current' ? () => null : () => () => undefined) });
    Object.assign(h.services, { entities: nobody, places: nobody });
    const mod: GameModule = create(h.services);
    await mod.init();
    let triangles = 0;
    // Some modules fill their buffers only with what is near the camera, so the camera goes to every set. Without a camera such things are missing.
    for (const eye of PATIO_SITES) {
      h.camera.position.set(eye.x, world.terrainHeight(eye.x, eye.z) + 1.7, eye.z);
      h.camera.updateMatrixWorld();
      mod.frame?.camera?.(FRAME);
      mod.frame?.stream?.(FRAME);
      mod.frame?.animate?.(FRAME);
      h.scene.updateMatrixWorld(true);
      h.scene.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const g = o.geometry as BufferGeometry;
        const at = g.getAttribute('position');
        const list = g.index;
        g.computeBoundingSphere();
        const { center, radius } = g.boundingSphere!;
        const many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
        for (let i = 0; i < many; i++) {
          if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld);
          else m.copy(o.matrixWorld);
          triangles += (list?.count ?? at.count) / 3;
          a.copy(center).applyMatrix4(m);
          if (Math.hypot(a.x - eye.x, a.z - eye.z) > radius * m.getMaxScaleOnAxis() + 4) continue;
          for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
            [a, b, c].forEach((v, j) => v.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
            triangle(o.name + ' of ' + name, a, b, c);
          }
        }
      });
    }
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose();
  }
});

test('11. the 92 things of anam_alley_craft, 11 parked vehicles, 5 food stalls with their guests, 6 speed cameras, 6 shuttle stops, 5 viewpoints and the menu boards of anam_signage_craft keep their distance', () => {
  assert.deepEqual([ALLEY_SITES.length, FLEET_SITES.length, STALL_SITES.length, SPEED_TRAPS.length, STOPS.length, VIEW_SITES.length], [92, 11, 5, 6, 6, 5]);
  for (const s of PATIO_SITES) {
    for (const q of ALLEY_SITES) assert.ok(toPlan(s, q.x, q.z) > 0.75, s.id + ' and ' + q.id + ': ' + toPlan(s, q.x, q.z).toFixed(2));
    for (const q of STALL_SITES) assert.ok(toPlan(s, q.x, q.z) > EAT_RADIUS_M, s.id + ' crowds the guests of ' + q.id);
    for (const q of SPEED_TRAPS) assert.ok(toPlan(s, ...q.pole) > 1 && toPlan(s, ...q.at) > 5, s.id + ' and ' + q.id);
    for (const q of STOPS) assert.ok(toPlan(s, ...q.at) > BOARD_RADIUS_M + 1, s.id + ' stands at the stop ' + q.name);
    for (const q of VIEW_SITES) assert.ok(toPlan(s, q.x, q.z) > LOOK_RADIUS_M + 1, s.id + ' and ' + q.id);
  }
  assert.ok(BOARDS.length >= 15);
  for (const q of BOARDS) box(q.id, q, -BOARD.halfWidth, BOARD.halfWidth, -BOARD.halfDepth, BOARD.halfDepth);
  for (const q of FLEET_SITES) box(q.id, q, -VEHICLES[q.kind].width / 2, VEHICLES[q.kind].width / 2, -VEHICLES[q.kind].length / 2, VEHICLES[q.kind].length / 2);
  const least = Math.min(...PATIO_SITES.flatMap((s) => ALLEY_SITES.map((q) => toPlan(s, q.x, q.z))));
  assert.ok(least < 15, 'the nearest is ' + least.toFixed(1) + ' m away, so the check says something');
});

test('12. places that answer E, bus stops, jobs, sports, badges and every point of the missions stay free', () => {
  const spots: { id: string; x: number; z: number; r: number }[] = [];
  const add = (id: string, at: P2, r = MIN_SPOT_CLEARANCE_M): void => { spots.push({ id, x: at[0], z: at[1], r }); };
  for (const q of allInteractionPoints()) add(q.id, [q.at[0], q.at[1]]);
  for (const q of [...JOB_SPOTS, ...PRESS_SITES]) add(q.id, [q.at[0], q.at[1]]);
  for (const q of SPORT_SPOTS) add(q.title, [q.at[0], q.at[1]]);
  for (const q of TIGER_BADGES) add(q.id, [q.at[0], q.at[1]]);
  for (const l of LINES) for (const p of l.stops) add(p.name, p.at, 3);
  for (const p of world.points) add(p.kind, [p.position.x, p.position.z], p.kind === 'crossing' ? 4 : p.kind === 'bus_stop' || p.kind === 'subway_entrance' ? 3 : 0.5);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? walk(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) add(id, [q.x, q.z]);
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) add(id, [o[0] as number, o[o.length - 1] as number]);
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  assert.ok(spots.length > 2000, spots.length + ' points');
  for (const q of spots) for (const s of around(q.x, q.z, 9)) assert.ok(toPlan(s, q.x, q.z) >= q.r, s.id + ' is ' + toPlan(s, q.x, q.z).toFixed(2) + ' m from ' + q.id);
});

test('13. the sets are spread out: no two within 12 m of each other', () => {
  for (const a of PATIO_SITES) for (const b of PATIO_SITES) assert.ok(a === b || Math.hypot(a.x - b.x, a.z - b.z) > 12, a.id + ' and ' + b.id);
});

/** Height of the drawn ground at a point, from the triangles of the ground mesh itself. */
function drawnGround(ix: CityIndex): (x: number, z: number) => number {
  const chunks = new Map<string, readonly (readonly [Vector3, Vector3, Vector3])[]>();
  return (x, z) => {
    const key = chunkOf(x, z);
    let list = chunks.get(key);
    if (!list) {
      const [cx, cz] = key.split('_').map(Number) as [number, number];
      const b = new Builder(chunkOrigin(ix, cx, cz), true);
      buildGround(ix, cx, cz, b, NEAR, { vertices: [], indices: [] });
      const geo = b.finish();
      const found: [Vector3, Vector3, Vector3][] = [];
      for (const p of geo.parts) for (let k = 0; k < p.index.length; k += 3) {
        const [a, c, d] = [0, 1, 2].map((j) => new Vector3().fromArray(p.position, p.index[k + j]! * 3).add({ x: geo.origin[0], y: geo.origin[1], z: geo.origin[2] })) as [Vector3, Vector3, Vector3];
        if (PATIO_SITES.some((s) => Math.min(a.x, c.x, d.x) < s.x + 2 && Math.max(a.x, c.x, d.x) > s.x - 2 && Math.min(a.z, c.z, d.z) < s.z + 2 && Math.max(a.z, c.z, d.z) > s.z - 2)) found.push([a, c, d]);
      }
      chunks.set(key, (list = found));
    }
    let y = Number.NaN;
    for (const [a, b, c] of list) {
      const det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(det) < 1e-9) continue;
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / det;
      const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / det;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const h = u * a.y + v * b.y + (1 - u - v) * c.y;
      if (!(y >= h)) y = h;
    }
    return y;
  };
}

test('14. every foot of every table, chair and pot stands on the drawn pavement, within 2 cm, raised kerbs of 참살이길 included', () => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  assert.ok(MAX_FOOT_GAP_M <= 0.02);
  const parts = placeParts(world);
  const feet = new Map(PARTS.map((k) => {
    const g = BUILDERS[k]();
    return [k, Array.from({ length: g.getAttribute('position').count }, (_, i) => corner(g, i)).filter((v) => v.y < 0.001)] as const;
  }));
  for (const [k, list] of feet) assert.ok(list.length >= 8, k + ' has no feet');
  let raised = 0;
  // The survey decides where 참살이길 is raised, and both cities agree on it.
  for (const ix of CITIES) {
    const ground = drawnGround(ix);
    for (const { part, site, matrix } of parts) for (const v of feet.get(part)!) {
      const p = v.clone().applyMatrix4(matrix);
      const gap = p.y - ground(p.x, p.z);
      assert.ok(Math.abs(gap) <= MAX_FOOT_GAP_M, site.id + ' ' + part + ' has a foot ' + gap.toFixed(3) + ' m from the pavement');
    }
    for (const s of PATIO_SITES) {
      const lifts = planOf(s).map(([x, z]) => ground(x, z) - world.terrainHeight(x, z));
      assert.ok(Math.max(...lifts) - Math.min(...lifts) < 0.005 && Math.abs(lifts[0]! - s.lift) < 0.005, s.id + ' lies half on a kerb: ' + Math.min(...lifts).toFixed(3) + ' to ' + Math.max(...lifts).toFixed(3));
      if (s.lift > 0) { raised++; assert.ok(ix.onSidewalk(s.x, s.z), s.id); }
    }
  }
  assert.ok(raised >= CITIES.length, 'at least one set stands on a raised pavement');
  for (const p of parts) assert.deepEqual(p.matrix.elements.slice(4, 7), [0, 1, 0], p.site.id + ' leans');
});

test('15. shapes are finite, stay within the plan of a set, have outward faces and are light', () => {
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (const part of PARTS) {
    const g = BUILDERS[part]();
    for (const [name, at] of Object.entries(g.attributes)) for (const v of at.array) assert.ok(Number.isFinite(v), part + '.' + name);
    for (const v of g.getAttribute('uv').array) assert.ok(v >= 0 && v <= 1, part + ' leaves the atlas');
    assert.ok(g.index!.count / 3 <= 2400, part + ' has ' + g.index!.count / 3 + ' triangles');
    const [pos, nor] = [g.getAttribute('position'), g.getAttribute('normal')];
    for (let i = 0; i < g.index!.count; i += 3) {
      const [p, q, r] = [g.index!.getX(i), g.index!.getX(i + 1), g.index!.getX(i + 2)];
      a.fromBufferAttribute(pos, p);
      b.fromBufferAttribute(pos, q).sub(a);
      c.fromBufferAttribute(pos, r).sub(a);
      b.cross(c);
      a.fromBufferAttribute(nor, p).add(c.fromBufferAttribute(nor, q)).add(c.fromBufferAttribute(nor, r));
      assert.ok(b.length() > 1e-10 && b.dot(a) > 0, part + ' triangle ' + i / 3 + ' looks inwards');
    }
  }
  let [wide, deep, tall] = [0, 0, 0];
  for (const { part, site, matrix } of placeParts(world)) {
    const g = BUILDERS[part]();
    const ground = world.terrainHeight(site.x, site.z) + site.lift;
    for (let i = 0; i < pos(g); i++) {
      const v = corner(g, i, matrix);
      const [dx, dz] = [v.x - site.x, v.z - site.z];
      wide = Math.max(wide, Math.abs(dx * Math.cos(site.yaw) - dz * Math.sin(site.yaw)));
      deep = Math.max(deep, Math.abs(dx * Math.sin(site.yaw) + dz * Math.cos(site.yaw)));
      tall = Math.max(tall, v.y - ground);
    }
  }
  assert.ok(wide <= HALF_W_M && wide > HALF_W_M - 0.05, 'half width ' + wide.toFixed(3));
  assert.ok(deep <= HALF_D_M && deep > HALF_D_M - 0.05, 'half depth ' + deep.toFixed(3));
  assert.ok(tall <= HEIGHT_M + 0.05 && tall > 0.9, 'height ' + tall.toFixed(3));
});
const pos = (g: BufferGeometry): number => g.getAttribute('position').count;

test('16. table, chairs and pot leave each other room, and coffee, cake and lamp stand on the table', () => {
  for (const site of [PATIO_SITES[0]!, PATIO_SITES.find((s) => s.turned)!, PATIO_SITES.find((s) => s.table === 'square')!]) {
    const own = placeParts(world, [site]);
    const cloud = (p: (typeof own)[number]): Vector3[] => { const g = BUILDERS[p.part](); return Array.from({ length: pos(g) }, (_, i) => corner(g, i, p.matrix)); };
    const [table, setting, ...chairs] = own;
    const points = cloud(setting!);
    const floor = world.terrainHeight(site.x, site.z) + site.lift;
    const pot = points.filter((v) => v.y < floor + TABLE_TOP_M - 0.25 || Math.hypot(v.x - site.x, v.z - site.z) > 0.33);
    const top = points.filter((v) => !pot.includes(v));
    assert.ok(pot.length > 100 && top.length > 500);
    for (const v of top) assert.ok(Math.hypot(v.x - site.x, v.z - site.z) < 0.3 && v.y > floor + TABLE_TOP_M - 0.02 && v.y < floor + TABLE_TOP_M + 0.28, site.id + ' has something beside the table');
    for (const chair of chairs) for (const v of cloud(chair)) {
      assert.ok(Math.hypot(v.x - site.x, v.z - site.z) > 0.36, site.id + ': a chair reaches below the table');
      for (const w of pot) assert.ok(v.distanceTo(w) > 0.012, site.id + ': the pot touches a chair');
    }
    for (const v of cloud(table!)) for (const w of pot) if (w.y < floor + 0.25) assert.ok(v.distanceTo(w) > 0.02, site.id + ': the pot touches the table');
  }
});

test('17. each part has what was asked for: wood and terrazzo tops, dark steel, coffee, cake, terracotta, green leaves and a lamp', () => {
  const inside = (g: BufferGeometry, cell: keyof typeof CELLS): number => {
    const [c, at] = [CELLS[cell], g.getAttribute('uv')];
    let n = 0;
    for (let i = 0; i < at.count; i++) { const [x, y] = [at.getX(i) * ATLAS_SIZE, at.getY(i) * ATLAS_SIZE]; if (x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h) n++; }
    return n;
  };
  const [round, square, chair, setting] = PARTS.map((p) => BUILDERS[p]()) as [BufferGeometry, BufferGeometry, BufferGeometry, BufferGeometry];
  assert.ok(inside(round, 'wood') > 30 && inside(round, 'terrazzo') === 0);
  assert.ok(inside(square, 'terrazzo') > 20 && inside(square, 'wood') === 0);
  assert.ok(inside(chair, 'slat') > 150);
  for (const cell of ['latte', 'iced', 'cakeSide', 'cakeTop', 'shade', 'clay', 'soil', 'leaf'] as const) assert.ok(inside(setting, cell) >= 4, cell);
  const steel = (g: BufferGeometry): number => { const [c, s] = [g.getAttribute('color'), g.getAttribute('aSurface')]; let n = 0; for (let i = 0; i < c.count; i++) if (s.getY(i) > 0.5 && c.getX(i) < 0.05 && c.getY(i) < 0.05) n++; return n; };
  for (const g of [round, square, chair]) assert.ok(steel(g) > 150, g.name + ' has dark steel');
  assert.equal(inside(round, 'shade') + inside(square, 'shade') + inside(chair, 'shade'), 0, 'only lamps shine like lamps');
});

test('18. the budget holds: four draw calls, no light, no shadow, no collider, one material, no file', async () => {
  const h = harness();
  const mod = await started(h);
  const s = mod.system!.stats();
  assert.equal(MAX_DRAW_CALLS, 4);
  assert.equal(s.drawCalls, 4);
  assert.deepEqual([s.pointLightCount, s.colliderCount, s.instances], [0, 0, 40]);
  const materials = new Set<unknown>();
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.ok(!(o as { isLight?: boolean }).isLight, o.name);
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.ok(o instanceof InstancedMesh, o.name);
    assert.deepEqual([o.castShadow, o.receiveShadow], [false, true], o.name);
    materials.add(o.material);
    assert.ok(Object.keys(o.geometry.attributes).length + 2 <= 8, o.name + ' needs more vertex buffers than WebGPU guarantees');
  });
  assert.equal(meshes, 4);
  assert.equal(materials.size, 1);
  for (const q of PATIO_SITES) {
    h.camera.position.set(q.x, 3, q.z);
    mod.frame!.stream!(FRAME);
    assert.ok(mod.system!.stats().visibleTriangles <= 25_000, q.id + ' ' + mod.system!.stats().visibleTriangles);
  }
  mod.dispose();
  for (const f of readdirSync(new URL('src/places/anam_cafe_patios/', ROOT))) {
    assert.ok(!/\.(glb|gltf|png|jpe?g|webp|ktx2|hdr)\b|https?:|assets\.load|fetch\(|PointLight\(|Math\.random|Date\.now/.test(text('src/places/anam_cafe_patios/' + f)), f);
  }
});

test('19. the sets are decoration: no key E, no prompt, no physics, no save, no event, in no phase of the game', async () => {
  const h = harness();
  const mod = await started(h);
  for (let i = 0; i < 5; i++) { h.camera.position.x += 0.3; mod.frame!.stream!(FRAME); }
  h.environment.night = 1;
  mod.frame!.stream!(FRAME);
  mod.reset!(1);
  assert.equal(mod.tick, undefined);
  assert.deepEqual(Object.keys(mod.frame!), ['stream']);
  mod.dispose();
  assert.deepEqual(h.touched, []);
});

test('20. culling keeps exactly the sets within 115 m on the ground plane, whole, each with its own stain', async () => {
  assert.equal(CULL_DISTANCE_M, 115);
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const all = placeParts(world);
  const m = new Matrix4();
  const [seen, hidden] = [new Set<string>(), new Set<string>()];
  for (const q of PATIO_SITES) for (const [dx, dz] of [[0, 0], [60, 0], [0, -114], [116, 0], [-80, 82]] as const) {
    // Height does not count.
    h.camera.position.set(q.x + dx, 400, q.z + dz);
    mod.frame!.stream!(FRAME);
    const near = PATIO_SITES.filter((s) => Math.hypot(s.x - q.x - dx, s.z - q.z - dz) <= CULL_DISTANCE_M);
    for (const s of PATIO_SITES) (near.includes(s) ? seen : hidden).add(s.id);
    const want = all.filter((p) => near.includes(p.site));
    assert.equal(sys.stats().visibleInstances, want.length);
    assert.equal(sys.visibleParts().length, near.length * 4);
    for (const mesh of sys.meshes) {
      const list = want.filter((p) => mesh.name === MODULE_NAME + '.' + p.part);
      assert.deepEqual([mesh.count, mesh.visible], [list.length, list.length > 0]);
      list.forEach((p, i) => {
        mesh.getMatrixAt(i, m);
        m.elements.forEach((v, k) => assert.ok(Math.abs(v - p.matrix.elements[k]!) < 1e-3, p.site.id));
        const tint = mesh.instanceColor!;
        if (p.part === 'chair' && p.tint !== 0xffffff) assert.ok(tint.getX(i) + tint.getY(i) + tint.getZ(i) < 2.99, p.site.id + ' lost its stain');
        for (let k = 0; k < pos(mesh.geometry); k += 7) assert.ok(mesh.boundingSphere!.distanceToPoint(corner(mesh.geometry, k, m)) <= 0.01, p.site.id + ' leaves the bounds');
      });
    }
  }
  assert.deepEqual([seen.size, hidden.size], [10, 10]);
  h.camera.position.set(700, 5, 700);
  mod.frame!.stream!(FRAME);
  assert.deepEqual([sys.stats().visibleDrawCalls, sys.stats().visibleInstances], [0, 0]);
  h.camera.position.set(PATIO_SITES[0]!.x, 5, PATIO_SITES[0]!.z);
  mod.frame!.stream!(FRAME);
  assert.ok(sys.stats().visibleInstances >= 4, 'sets must come back');
  mod.dispose();
});

test('21. update() writes buffers only when the near set changes and creates no objects', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const versions = (): number[] => sys.meshes.flatMap((q) => [q.instanceMatrix.version, q.instanceColor!.version]);
  const before = versions();
  for (let i = 0; i < 100; i++) { h.camera.position.x += 0.0005; h.environment.night = i / 100; sys.update(); }
  assert.deepEqual(versions(), before);
  const arrays = sys.meshes.map((q) => q.instanceMatrix.array);
  const walk = (n: number): void => { for (let i = 0; i < n; i++) { h.camera.position.set(-420 + (i % 160), 5, 200 + (i % 500)); sys.update(); } };
  // Whole numbers, because the engine may box a fraction that the test itself hands over.
  h.environment.night = 1;
  walk(60_000);
  const { setFlagsFromString } = await import('node:v8');
  const { runInNewContext } = await import('node:vm');
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  // The engine itself makes garbage until it has compiled the loop, so the quietest of five rounds counts.
  const rounds = Array.from({ length: 5 }, () => {
    collect();
    const start = process.memoryUsage().heapUsed;
    walk(20_000);
    return process.memoryUsage().heapUsed - start;
  });
  // One small object in every call would be more than 300 kB in every round.
  assert.ok(Math.min(...rounds) < 100_000, rounds.join(', ') + ' bytes in 20 000 calls each');
  sys.meshes.forEach((q, i) => assert.equal(q.instanceMatrix.array, arrays[i]));
  assert.notDeepEqual(versions(), before);
  mod.dispose();
});

test('22. the table lamps come on softly from night = 0.2 through the emissive map', async () => {
  assert.equal(GLOW_FROM, 0.2);
  for (const night of [0, 0.1, 0.2]) assert.equal(glowOf(night), 0);
  let last = 0;
  for (let night = 0.21; night <= 1; night += 0.01) {
    const g = glowOf(night);
    assert.ok(g > 0 && g >= last && g - last < 0.06, 'jump at ' + night.toFixed(2));
    last = g;
  }
  assert.deepEqual([glowOf(GLOW_FULL), glowOf(9), glowOf(Number.NaN), glowOf(undefined)], [1, 1, 0, 0]);
  const h = harness();
  const mod = await started(h);
  const { material, atlas } = mod.system!;
  assert.equal(material.emissiveMap, atlas.glow);
  assert.equal(material.emissive.getHex(), 0xffffff);
  assert.equal(material.emissiveIntensity, 0, 'dark by day');
  h.environment.night = 0.4;
  mod.frame!.stream!(FRAME);
  assert.ok(material.emissiveIntensity > 0.2 && material.emissiveIntensity < LAMP_GLOW);
  h.environment.night = 1;
  mod.frame!.stream!(FRAME);
  assert.deepEqual([material.emissiveIntensity, mod.system!.stats().glow], [LAMP_GLOW, 1]);
  h.environment.night = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(material.emissiveIntensity, 0);
  mod.dispose();
});

test('23. rain makes table tops dark and smooth, and follows broken numbers nowhere', async () => {
  assert.ok(WET_DARKER > 0.2 && WET_DARKER < 0.5 && WET_ROUGHNESS < 0.15);
  // The last number of aSurface is how much rain changes a corner.
  for (const [build, cell] of [[buildRoundTable, 'wood'], [buildSquareTable, 'terrazzo']] as const) {
    const g = build();
    const [at, s] = [g.getAttribute('position'), g.getAttribute('aSurface')];
    let tops = 0;
    for (let i = 0; i < at.count; i++) if (at.getY(i) === Math.fround(TABLE_TOP_M) && g.getAttribute('normal').getY(i) > 0.99) { tops++; assert.equal(s.getZ(i), 1, cell); assert.ok(s.getX(i) > WET_ROUGHNESS * 3); }
    assert.ok(tops > 15, cell);
  }
  const h = harness();
  const mod = await started(h);
  const { material } = mod.system!;
  assert.ok(material.colorNode && material.roughnessNode && material.metalnessNode && material.vertexColors);
  for (const [wet, want] of [[0, 0], [0.4, 0.4], [1, 1], [7, 1], [Infinity, 0], [Number.NaN, 0]] as const) {
    h.environment.wetness = wet;
    mod.frame!.stream!(FRAME);
    assert.equal(mod.system!.stats().wetness, want);
  }
  mod.dispose();
});

test('24. broken numbers and missing ground never reach a buffer', async () => {
  const h = harness();
  const mod = await started(h);
  const before = mod.system!.stats();
  for (const bad of [Number.NaN, Infinity, -Infinity]) {
    h.camera.position.set(bad, 5, 0);
    mod.frame!.stream!(FRAME);
    assert.deepEqual(mod.system!.stats(), before, 'a broken camera keeps the last picture');
  }
  mod.dispose();
  const site = PATIO_SITES[0]!;
  assert.equal(placeParts(world, [{ ...site, x: Number.NaN }, { ...site, z: Infinity }, { ...site, yaw: Number.NaN }, { ...site, lift: Number.NaN }, site]).length, 4);
  const none: WorldQuery = { ...world, ground: () => null };
  const scene = new Scene();
  const empty = new AnamCafePatiosSystem({ scene, world: none });
  assert.deepEqual([empty.stats().instances, empty.stats().drawCalls], [0, 0]);
  empty.update();
  empty.dispose();
  assert.equal(scene.children.length, 0);
  for (const p of placeParts(world)) assert.ok(p.matrix.elements.every(Number.isFinite), p.site.id);
});

test('25. reset() may be repeated and leaves the state of a fresh start', async () => {
  const h = harness();
  const mod = await started(h);
  const fresh = mod.system!.stats();
  h.camera.position.set(700, 5, 700);
  h.environment.night = 1;
  h.environment.wetness = 1;
  mod.frame!.stream!(FRAME);
  assert.notDeepEqual(mod.system!.stats(), fresh);
  h.camera.position.set(PATIO_SITES[0]!.x, 20, PATIO_SITES[0]!.z);
  h.environment.night = 0;
  h.environment.wetness = 0;
  for (let i = 0; i < 3; i++) {
    mod.reset!(i);
    assert.deepEqual(mod.system!.stats(), fresh);
    assert.equal(h.scene.children.length, 1);
  }
  mod.dispose();
});

test('26. dispose() frees every resource once, detaches the group and may be repeated', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const resources = [...sys.meshes, ...sys.meshes.map((q) => q.geometry), sys.material, sys.atlas.map, sys.atlas.glow];
  assert.equal(new Set(resources).size, 4 + 4 + 1 + 2);
  const freed = new Map<object, number>();
  for (const r of resources) (r as { addEventListener(type: 'dispose', f: () => void): void }).addEventListener('dispose', () => freed.set(r, (freed.get(r) ?? 0) + 1));
  mod.dispose();
  mod.dispose();
  sys.dispose();
  assert.equal(freed.size, resources.length);
  assert.ok([...freed.values()].every((n) => n === 1));
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed);
  sys.update();
  sys.reset();
  mod.frame!.stream!(FRAME);
  mod.reset!(1);
  await mod.init();
  assert.equal(h.scene.children.length, 1, 'the module can start again');
  mod.dispose();
});

test('27. two canvases are painted, their cells apart, and in the emissive map only shade and table tops are lit', async () => {
  interface Log { readonly w: number; readonly h: number; readonly rects: { x: number; y: number; w: number; h: number; style: unknown }[]; readonly clips: { x: number; y: number }[] }
  const canvases: Log[] = [];
  class FakeCanvas {
    width: number;
    height: number;
    readonly log: Log;
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
      this.log = { w, h, rects: [], clips: [] };
      canvases.push(this.log);
    }
    getContext(): unknown {
      const { rects, clips } = this.log;
      const state: Record<string, unknown> = {};
      return new Proxy({}, {
        get: (_t, k) => {
          if (k === 'fillRect') return (x: number, y: number, w: number, h: number) => { rects.push({ x, y, w, h, style: state.fillStyle }); };
          if (k === 'translate') return (x: number, y: number) => { clips.push({ x, y }); };
          if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
          return () => undefined;
        },
        set: (_t, k, v) => { state[String(k)] = v; return true; },
      });
    }
  }
  const holder = globalThis as { OffscreenCanvas?: unknown };
  const had = holder.OffscreenCanvas;
  holder.OffscreenCanvas = FakeCanvas;
  try {
    (await started(harness())).dispose();
  } finally {
    if (had === undefined) delete holder.OffscreenCanvas;
    else holder.OffscreenCanvas = had;
  }
  assert.deepEqual(canvases.map((c) => [c.w, c.h]), [[ATLAS_SIZE, ATLAS_SIZE], [GLOW_SIZE, GLOW_SIZE]]);
  const light = canvases[1]!;
  assert.deepEqual(light.rects[0], { x: 0, y: 0, w: ATLAS_SIZE, h: ATLAS_SIZE, style: '#000000' }, 'dark before anything is lit');
  assert.deepEqual(light.clips, LIT_CELLS.map((n) => ({ x: CELLS[n].x, y: CELLS[n].y })));
  const cells = Object.values(CELLS);
  cells.forEach((q, i) => {
    assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= ATLAS_SIZE && q.y + q.h <= ATLAS_SIZE);
    for (const r of cells.slice(i + 1)) assert.ok(q.x + q.w <= r.x || r.x + r.w <= q.x || q.y + q.h <= r.y || r.y + r.h <= q.y);
  });
});

test('28. the wiring adds one import and one entry right between beophuDistrict and skylineCraft', () => {
  const importLine = "import { createModule as anamCafePatios } from '../places/anam_cafe_patios/module.ts';";
  const order = 'beophuDistrict, anamCafePatios, skylineCraft,';
  const mods = text('src/app/modules.ts');
  const patch = new URL('patches/w16_anam_cafe_patios_wiring.patch', ROOT);
  if (mods.includes('anamCafePatios')) {
    assert.ok(mods.includes(importLine));
    assert.match(mods, /beophuDistrict,(?: \w+,)* anamCafePatios,(?: \w+,)* skylineCraft,/);
  } else assert.ok(existsSync(patch), 'the module is neither wired nor is there a patch for it');
  if (!existsSync(patch)) return;
  const lines = readFileSync(patch, 'utf8').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++'));
  const removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('---'));
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], '+' + importLine);
  assert.ok(added[1]!.includes(order));
  assert.equal(added[1]!.slice(1).replace('anamCafePatios, ', ''), removed[0]!.slice(1));
});
