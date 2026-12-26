/**
 * GameModule 'ku_ceremonial_flags': places on the real map, the seat of every base, the three designs, the wind, rain and night, the budget,
 * culling, clean-up and wiring. Needs public/data/world.json and public/data/nav.bin. The test of the collision meshes needs public/assets as well.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { DoubleSide, InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardMaterial, Texture } from 'three/webgpu';
import { allHabitatSpots } from '../../src/actors/campus_animals/catalog.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { beforeDoor, EXTENT, furnitureOf } from '../../src/city/props/furniture.ts';
import { campusLamps } from '../../src/city/props/lanterns.ts';
import { shrubsOf } from '../../src/city/props/plants.ts';
import { TREES } from '../../src/city/props/trees.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { TAXI_STOPS } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { ANAM_12_LANDMARKS } from '../../src/gameplay/photo_challenge/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { PROP_SITES as V4_PROPS } from '../../src/places/anam_v4_props_b2/sites.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { site as mainGate } from '../../src/places/campus/generated/main_gate.ts';
import { site as mainHall } from '../../src/places/campus/generated/main_hall.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/index.ts';
import { BUSKING_SITES } from '../../src/places/campus_busking/sites.ts';
import { SHELTER_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_SITES } from '../../src/places/campus_club_fair/sites.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { MONUMENT_418_SITE } from '../../src/places/campus_monuments/sites.ts';
import { PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { PROP_SITES as SPORTS_PROPS } from '../../src/places/campus_sports_craft/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import {
  ART, ATLAS_H, ATLAS_W, BASE_RADIUS_M, CENTRE_HEIGHT_M, CLOTH, CULL_DISTANCE_M, DESIGN, DIAGONAL, DROOP_M, FLAG_SITES, HEADLINE, LIGHTS_FULL_AT, LIGHTS_ON_AT, MAX_DRAW_CALLS, MAX_FOOT_GAP_M,
  MIN_CROSSING_CLEARANCE_M, MIN_CROWN_CLEARANCE_M, MIN_FURNITURE_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_MISSION_CLEARANCE_M, MIN_NEIGHBOUR_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SHRUB_CLEARANCE_M,
  MIN_STAIR_CLEARANCE_M, MIN_TREE_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MODULE_NAME, NUMBERS, POLES, POLE_COUNT, POLE_SPACING_M, ROW_PX, SIDE_HEIGHT_M, SKIRT_M,
  TAEGEUK_BLUE, TAEGEUK_RED, TRIGRAMS, WET_DARK, WIND_PERIOD_S, buildFlags, buildPoles, clothPoint, createKuCeremonialFlags, createModule, flutter, lightStrength, pointOf, stretchAt,
} from '../../src/places/ku_ceremonial_flags/index.ts';
import type { FlagSite, KuCeremonialFlagsModule } from '../../src/places/ku_ceremonial_flags/index.ts';
import { PROPS as HERO_PROPS, PROP_SITES as HERO_SITES } from '../../src/places/ku_hero_props/sites.ts';
import { PROPS, PROP_SITES } from '../../src/places/ku_signature_props/sites.ts';
import { STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [x: number, z: number];
type Ring = readonly (readonly number[])[];
interface Spot { readonly x: number; readonly z: number; readonly yaw: number }
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };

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

/** A row covers a strip from the first pole to the fly of the last flag, as wide as a base or the swing of the cloth. All distances start at its edge. */
const [U0, U1, HALF] = [-POLE_SPACING_M, POLE_SPACING_M + CLOTH.hoist + CLOTH.width, 0.36] as const;
const LINE: readonly number[] = Array.from({ length: 41 }, (_, i) => U0 + ((U1 - U0) * i) / 40);
const strip = (s: Spot): P2[] => LINE.map((u) => pointOf(s, u, 0));
const local = (s: Spot, x: number, z: number): P2 => {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return [dx * cos - dz * sin, dx * sin + dz * cos];
};
/** Distance from a point to that strip, negative inside. */
function toRow(s: Spot, x: number, z: number): number {
  const [u, v] = local(s, x, z);
  return Math.hypot(u - Math.max(U0, Math.min(U1, u)), v) - HALF;
}
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const DRIVE = waysOf(file.roads.filter((r) => r.drive && !r.tunnel));
const STEPS = waysOf(file.roads.filter((r) => r.kind === 'steps'));
const CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing'));
const WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
/** Lines of nav.bin on which people walk. */
const WALKS: readonly Way[] = (() => {
  const { nav } = world, out: Way[] = [], node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Walk) out.push({ a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!), half: 0 });
  return out;
})();
function wayDistance(s: Spot, ways: readonly Way[]): number {
  let least = Infinity;
  for (const w of ways) if (segmentDistance(s.x, s.z, w.a, w.b) < w.half + 16) for (const [x, z] of strip(s)) least = Math.min(least, segmentDistance(x, z, w.a, w.b) - w.half - HALF);
  return least;
}
const ringsDistance = (s: Spot, rings: readonly Ring[]): number => {
  let least = Infinity;
  for (const r of rings) if (closeTo(s, r, 18)) for (const [x, z] of strip(s)) least = Math.min(least, ringDistance(x, z, r) - HALF);
  return least;
};
const WALLS = file.buildings.map((b) => b.ring), HOLES = file.holes.map((h) => h.ring), WATER = WET.map((a) => a.ring);
/** Largest difference between the ground in the middle of a base and the ground anywhere below it, over the three poles. */
const footGap = (s: Spot): number => Math.max(...POLES.flatMap(({ u }) => {
  const [x, z] = pointOf(s, u, 0), y = world.ground(x, z)?.y ?? Number.NaN;
  return Array.from({ length: 96 }, (_, i) => { const a = (i / 32) * Math.PI * 2, r = BASE_RADIUS_M * (1 - Math.floor(i / 32) / 3); return Math.abs((world.ground(x + Math.cos(a) * r, z + Math.sin(a) * r)?.y ?? Number.NaN) - y); });
}));

/** Everything on the map that a row at this spot would be in the way of. Empty for a good spot. */
function problems(s: Spot): string[] {
  const out: string[] = [], body = strip(s);
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null) || ringsDistance(s, WALLS) < MIN_WALL_CLEARANCE_M) out.push('at a wall');
  if (body.some(([x, z]) => beforeDoor(ix, x, z, 0.5))) out.push('before a door');
  if (wayDistance(s, DRIVE) < MIN_ROAD_CLEARANCE_M) out.push('at the carriageway');
  if (wayDistance(s, CROSSINGS) < MIN_CROSSING_CLEARANCE_M) out.push('at a crossing');
  if (wayDistance(s, STEPS) < MIN_STAIR_CLEARANCE_M || body.some(([x, z]) => onSteps(ix, x, z, MIN_STAIR_CLEARANCE_M) || world.ground(x, z)?.surface === 'stairs')) out.push('at stairs');
  if (body.some(([x, z]) => ix.open(x, z)) || ringsDistance(s, HOLES) < MIN_HOLE_CLEARANCE_M) out.push('at an opening');
  if (ringsDistance(s, WATER) < MIN_WATER_CLEARANCE_M) out.push('at water');
  if (wayDistance(s, WALKS) < MIN_WALK_LINE_CLEARANCE_M) out.push('on a walking line');
  if (!(footGap(s) <= MAX_FOOT_GAP_M)) out.push('on a slope');
  return out;
}

interface Thing { readonly what: string; readonly x: number; readonly z: number; readonly gap: number }
/** What the city sets up around a spot, with the distance that each thing needs. */
function cityAround(s: Spot): Thing[] {
  const out: Thing[] = [];
  for (const key of new Set([-18, 0, 18].flatMap((a) => [-18, 0, 18].map((b) => chunkOf(s.x + a, s.z + b))))) {
    const { trees, props } = cityThings(ix, key);
    for (const t of trees) out.push({ what: 'tree', x: t.x, z: t.z, gap: Math.max(MIN_TREE_CLEARANCE_M, TREES[t.name].reach * t.scale + MIN_CROWN_CLEARANCE_M) });
    for (const p of props) out.push({ what: p.kind, x: p.x, z: p.z, gap: /lamp|pole|mast/i.test(p.kind) ? MIN_TREE_CLEARANCE_M : MIN_FURNITURE_CLEARANCE_M });
    for (const p of furnitureOf(ix, key)) for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 1]) { const [x, z] = pointOf(p, u * EXTENT[p.kind][0], v * EXTENT[p.kind][1]); out.push({ what: p.kind, x, z, gap: MIN_FURNITURE_CLEARANCE_M }); }
    for (const q of shrubsOf(ix, key)) out.push({ what: 'shrub', x: q[0], z: q[2], gap: MIN_SHRUB_CLEARANCE_M });
  }
  for (const p of campusLamps(ix)) out.push({ what: 'campus lamp', x: p.x, z: p.z, gap: MIN_TREE_CLEARANCE_M });
  for (const p of world.points) if (p.kind !== 'crossing') out.push({ what: p.kind, x: p.position.x, z: p.position.z, gap: MIN_TREE_CLEARANCE_M });
  return out;
}
const tooClose = (s: Spot, things: readonly Thing[]): string[] => things.filter((t) => toRow(s, t.x, t.z) < t.gap).map((t) => t.what);

interface Named { readonly id: string; readonly at: P2; /** half its size */ readonly half: number }
const named = (group: string, list: readonly { readonly id?: string; readonly title?: string; readonly at: readonly number[] }[]): Named[] => list.map((q) => ({ id: group + '.' + (q.id ?? q.title ?? ''), at: [q.at[0]!, q.at.at(-1)!], half: 0 }));
const placed = (group: string, list: readonly { readonly id: string; readonly x: number; readonly z: number }[], half: (i: number) => number = () => 0): Named[] => list.map((q, i) => ({ id: group + '.' + q.id, at: [q.x, q.z], half: half(i) }));
/** Everything that answers E, and everything the neighbours have set up. */
const NEIGHBOURS: readonly Named[] = [
  ...named('E', allInteractionPoints()), ...named('job', [...JOB_SPOTS, ...PRESS_SITES]), ...named('sport', SPORT_SPOTS), ...named('badge', TIGER_BADGES), ...named('shuttle', STOPS), ...named('quiz', QUIZ_SPOTS), ...named('tiger', TIGER_SITES),
  ...named('photo', ANAM_12_LANDMARKS), ...named('delivery', [...PICKUP_HUBS, ...DROP_SPOTS]), ...named('taxi', TAXI_STOPS), ...placed('lost', LOST_ITEMS), ...named('dog', allHabitatSpots().filter((q) => q.species === 'dog')),
  ...COURSES.flatMap((q) => [{ id: 'run.' + q.id, at: [q.start[0], q.start.at(-1)!] as P2, half: 0 }, ...named('run', q.checkpoints.map((p) => ({ id: p.name, at: p.at })))]),
  ...placed('stall', STALL_SITES), ...placed('campus_boards', BOARD_SITES), ...placed('campus_club_fair', BOOTH_SITES), ...placed('campus_history_walk', HISTORY_SITES), ...placed('campus_busking', BUSKING_SITES),
  ...placed('campus_viewpoints', VIEW_SITES), ...placed('campus_cat_shelters', SHELTER_SITES), ...placed('campus_bike_stations', BIKE_STATIONS), ...placed('campus_clocks', CLOCK_SITES), ...placed('campus_photo_frames', PHOTO_FRAME_SITES),
  ...placed('campus_monuments', [MONUMENT_418_SITE]), ...placed('campus_sports_craft', SPORTS_PROPS), ...placed('anam_v4_props_b2', V4_PROPS), ...placed('tripo_heroes', STANDS),
  ...placed('ku_signature_props', PROP_SITES, (i) => Math.hypot(PROPS[PROP_SITES[i]!.kind].width, PROPS[PROP_SITES[i]!.kind].depth) / 2),
  ...placed('ku_hero_props', HERO_SITES, (i) => Math.hypot(HERO_PROPS[HERO_SITES[i]!.kind].width, HERO_PROPS[HERO_SITES[i]!.kind].depth) / 2),
  { id: 'cheer spot', at: CHEER_SPOT, half: 0 },
];
const nearest = (s: Spot): { readonly id: string; readonly d: number } =>
  NEIGHBOURS.reduce((best, q) => { const d = toRow(s, ...q.at) - q.half; return d < best.d ? { id: q.id, d } : best; }, { id: '', d: Infinity });

/** The models of 중앙광장, 정문 and 본관 bring paving, trees and walls of their own, which world.ground() knows nothing about. Their footprint covers all of it. */
const MODELS = [centralPlaza, mainGate, mainHall];
const modelDistance = (s: Spot, l: (typeof MODELS)[number]): number => {
  const [x0, x1, z0, z1] = l.footprint as unknown as [number, number, number, number], at = { x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw };
  return Math.min(...strip(s).map(([x, z]) => { const [u, v] = local(at, x, z); return Math.hypot(Math.max(0, x0 - u, u - x1), Math.max(0, z0 - v, v - z1)); })) - HALF;
};

/** Buildings of the landmark modules, as their builds describe them. */
interface Landmark { id: string; origin: number[]; yaw: number; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ceilingY: number; ring: number[][] }[] }
async function landmarks(): Promise<Map<string, Landmark>> {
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
  return found;
}

/** Highest point of a flagpole with some air. Everything up to there counts, such as wires and garlands. */
const TALL_M = CENTRE_HEIGHT_M + 1;
/** Points of a triangle, at most 0.25 m apart, that lie close to a row and between the ground and TALL_M. */
function touches(corners: readonly [Vector3, Vector3, Vector3], seen: (s: FlagSite, d: number) => void): boolean {
  const [a, b, c] = corners;
  const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
  const close = FLAG_SITES.filter((s) => x0 < s.x + 11 && x1 > s.x - 11 && z0 < s.z + 11 && z1 > s.z - 11);
  if (close.length === 0) return false;
  const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.25));
  for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
    const q = n - u - w, x = (a.x * u + b.x * w + c.x * q) / n, z = (a.z * u + b.z * w + c.z * q) / n, over = (a.y * u + b.y * w + c.y * q) / n - world.terrainHeight(x, z);
    // Paint, puddles and paving lie on the ground.
    if (over <= TALL_M && over >= 0.06) for (const s of close) seen(s, toRow(s, x, z));
  }
  return true;
}

// ---- a scene without a browser

interface Air { night: number; rain: number; wetness: number }
interface View { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: Air; readonly touched: Set<string> }
/** touched: the ports that a module has asked for anything. */
function view(): View {
  const scene = new Scene(), camera = new PerspectiveCamera(), touched = new Set<string>();
  camera.position.set(-70, 20, 20);
  const environment = { night: 0, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0 };
  const quiet = new Proxy({}, { get: () => () => () => undefined });
  const rest: Record<string, unknown> = {
    physics: new Proxy({}, { get: () => () => 1 }), events: quiet, input: quiet, places: quiet, save: { read: () => ({ status: 'empty' }), write() {}, clear() {} },
    assets: { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} },
    entities: { playerId: 1, get: () => null }, hud: emptyHud(), random: () => () => 0.5,
  };
  const services = new Proxy({ world, scene, camera, environment, ...rest }, { get(o, k: string) { if (k in rest) touched.add(k); return (o as Record<string, unknown>)[k]; } }) as unknown as Services;
  return { services, scene, camera, environment, touched };
}
async function shown(v = view()): Promise<{ v: View; mod: KuCeremonialFlagsModule }> {
  const mod = createKuCeremonialFlags(v.services);
  await mod.init();
  return { v, mod };
}

// ---- places

test('1. ku_ceremonial_flags is a module of its own, init() may run twice, and its group stands at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'ku_ceremonial_flags');
  await mod.init();
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.position.toArray(), roots[0]!.scale.toArray()], [[0, 0, 0], [1, 1, 1]]);
  mod.dispose();
});

test('2. five rows of three poles, 2.2 m apart, the national flag in the middle and higher than the others', async () => {
  assert.equal(POLE_COUNT, 15);
  assert.deepEqual(FLAG_SITES.map((s) => [s.id, s.index]), [['main_gate', 0], ['main_hall', 1], ['minju_square', 2], ['business', 3], ['hana_square', 4]]);
  assert.deepEqual(POLES.map((p) => [p.u, p.height, p.design]), [[-2.2, 6.8, DESIGN.crimson], [0, 7.4, DESIGN.taegeukgi], [2.2, 6.8, DESIGN.stoneTower]]);
  const { mod } = await shown(), { placements } = mod.system!;
  assert.equal(placements.length, 15);
  for (let i = 0; i < 15; i += 3) {
    const [a, b, c] = [placements[i]!, placements[i + 1]!, placements[i + 2]!];
    for (const [p, q, d] of [[a, b, 2.2], [b, c, 2.2], [a, c, 4.4]] as const) assert.ok(Math.abs(Math.hypot(p.x - q.x, p.z - q.z) - d) < 1e-9, b.site.id);
  }
  mod.dispose();
});

test('3. every row stands on the square it is named after', () => {
  const [gate, hall, minju, business, hana] = FLAG_SITES as unknown as [FlagSite, FlagSite, FlagSite, FlagSite, FlagSite];
  const to = (s: FlagSite, id: string): number => ringDistance(s.x, s.z, (file.buildings.find((b) => b.id === id) ?? file.areas.find((a) => a.id === id))!.ring);
  assert.ok(to(gate, '944932586') < 60 && modelDistance(gate, centralPlaza) < 15, 'beside 중앙광장 and 정문');
  assert.ok(to(hall, '183044140') < 30, 'before 본관');
  assert.ok(to(minju, '448204961') < 25 && to(minju, '435326230') < 12, 'between 민주광장 and 4.18기념관');
  assert.ok(to(business, '785748494') < 30 && to(business, '448208838') < 30, 'between the square of the business school and 경영본관');
  assert.ok(to(hana, '352453975') < 5, 'on Hana Square');
  // The wind comes from the west everywhere.
  for (const s of FLAG_SITES) { const [x] = pointOf(s, 1, 0); assert.ok(x - s.x > 0.6, s.id + ' flies to the east'); }
});

test('4. walls 3.5 m, carriageways 2.5 m and walking lines 2 m, doors, crossings, stairs, openings and water stay free', () => {
  assert.ok(MIN_WALL_CLEARANCE_M >= 3.5 && MIN_ROAD_CLEARANCE_M >= 2.5 && MIN_WALK_LINE_CLEARANCE_M >= 2);
  assert.ok(HOLES.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000);
  for (const s of FLAG_SITES) {
    assert.deepEqual(problems(s), [], s.id);
    for (const [x, z] of strip(s)) { const g = world.ground(x, z); assert.ok(g && Number.isFinite(g.y) && !['water', 'indoor', 'stairs', 'ice', 'asphalt'].includes(g.surface), s.id + ' on ' + g?.surface); }
  }
});

test('5. mutation: the checks notice rows that were moved to a bad spot', () => {
  const at = (x: number, z: number, yaw = 0.4): string[] => problems({ x, z, yaw });
  const middle = (w: Way): P2 => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
  assert.ok(at(-166, -140).includes('at a wall'));
  assert.ok(at(...middle(DRIVE[0]!)).includes('at the carriageway'));
  assert.ok(at(...middle(CROSSINGS[0]!)).includes('at a crossing'));
  assert.ok(at(...middle(STEPS[0]!)).includes('at stairs'));
  assert.ok(at(-60, -45).includes('at an opening'));
  assert.ok(at(-57, 80).includes('at water'));
  assert.ok(at(...middle(WALKS.find((w) => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) > 5)!)).includes('on a walking line'));
  assert.ok(at(-110, -90).includes('on a slope'));
  for (const s of FLAG_SITES) {
    const q = NEIGHBOURS.find((k) => k.id === nearest(s).id)!, tree = cityAround(s).filter((t) => t.what === 'tree').sort((a, b) => toRow(s, a.x, a.z) - toRow(s, b.x, b.z))[0]!;
    assert.ok(nearest({ ...s, x: q.at[0], z: q.at[1] + 3 }).d < MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' on a neighbour');
    assert.ok(tooClose({ ...s, x: tree.x + 2, z: tree.z }, [tree]).length === 1, s.id + ' below a tree');
  }
});

test('6. trees and lamps are at least 3 m away, no crown reaches the cloth, and furniture and shrubs stay clear', () => {
  assert.equal(MIN_TREE_CLEARANCE_M, 3);
  for (const s of FLAG_SITES) {
    const things = cityAround(s);
    assert.deepEqual(tooClose(s, things), [], s.id);
    assert.ok(things.filter((t) => t.what === 'tree').length > 3, s.id + ' has trees around');
  }
});

test('7. every row stays 4 m clear of the ground that the models of 중앙광장, 정문 and 본관 cover', () => {
  for (const s of FLAG_SITES) for (const l of MODELS) assert.ok(modelDistance(s, l) >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + modelDistance(s, l).toFixed(2) + ' m from ' + l.id);
  assert.ok(modelDistance({ x: -48.5, z: 6, yaw: 0.765 }, centralPlaza) < 0, 'mutation: the terrace of the plaza');
});

test('8. no row stands before a door, or on a floor that a landmark lays outdoors', async () => {
  const found = await landmarks();
  let doors = 0, floors = 0;
  for (const l of found.values()) {
    const onMap = (x: number, z: number): P2 => pointOf({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x, z);
    for (const a of l.anchors ?? []) if (a.kind === 'door') { doors++; for (const s of FLAG_SITES) assert.ok(toRow(s, ...onMap(a.position[0]!, a.position[2]!)) >= 5, s.id + ' stands before ' + l.id + '.' + a.id); }
    for (const f of l.floors ?? []) {
      const ring = f.ring.map(([x, z]) => onMap(x!, z!));
      floors++;
      const under = (x: number, z: number): boolean => l.origin[1]! + f.ceilingY < world.terrainHeight(x, z) - 1;
      for (const s of FLAG_SITES) if (closeTo(s, ring, 5)) for (const [x, z] of strip(s)) assert.equal(inRing(x, z, ring) && !under(x, z), false, s.id + ' stands on ' + l.id + '.' + f.id);
    }
  }
  assert.ok(found.size >= 20 && doors >= 30 && floors > 100, found.size + ' landmarks, ' + doors + ' doors, ' + floors + ' floors');
});

/** Modules that need the files of their models, a page or a build by Vite. What they put on the map is checked in 4, 7, 8, 10, 11 and 12. */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);

test('9. nothing that any other module of the game draws, up to a metre above the poles, comes within 4 m of a row', async () => {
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
          if (touches(corners, (s, d) => assert.ok(d >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + o.name + ' of ' + name))) met++;
        }
      }
    });
    mod.dispose();
  }
  for (const name of ['campus_photo_frames', 'campus_monuments', 'campus_clocks', 'campus_boards', 'campus_viewpoints', 'campus_club_fair', 'campus_history_walk', 'campus_busking', 'campus_cat_shelters', 'campus_bike_stations', 'campus_festival', 'landmark_craft']) assert.ok(drew.has('places/' + name), name + ' was asked');
  assert.ok(drew.size >= 30 && met > 20, drew.size + ' modules, ' + met + ' triangles near a row');
});

const COLLISION = new URL('public/assets/', ROOT);
test('10. no collision mesh of a landmark comes within 3.5 m of a row', { skip: existsSync(COLLISION) ? false : 'the collision meshes of public/assets are not there' }, async () => {
  const find = (d: URL): URL[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? find(new URL(e.name + '/', d)) : /collision\.bin$/.test(e.name) ? [new URL(e.name, d)] : []));
  const found = await landmarks(), corners = [new Vector3(), new Vector3(), new Vector3()] as const;
  let files = 0, met = 0;
  for (const u of find(COLLISION)) {
    const [folder, name] = u.pathname.split('/').slice(-2) as [string, string], id = name === 'collision.bin' ? folder : name.replace(/[._]collision\.bin$/, ''), hero = STANDS.find((q) => q.id === id);
    const l = found.get(id) ?? (id === 'media_hall' ? [...found.values()].find((q) => q.origin[0] === -268 && q.origin[2] === 170) : undefined) ?? (hero ? { origin: [hero.x, world.ground(hero.x, hero.z)!.y, hero.z], yaw: hero.turn } : undefined);
    // The two houses of 법후 are hundreds of metres away from every row.
    if (!l) { assert.ok(['cafe', 'diner'].includes(id), 'nobody knows where ' + id + ' stands'); continue; }
    const b = readFileSync(u), raw = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, [nv, nf] = new Uint32Array(raw, 0, 2) as unknown as [number, number];
    const at = new Float32Array(raw, 8, nv * 3), index = new Uint32Array(raw, 8 + nv * 12, nf * 3), turn = new Matrix4().makeRotationY(l.yaw).setPosition(l.origin[0]!, l.origin[1]!, l.origin[2]!);
    files++;
    for (let i = 0; i < index.length; i += 3) {
      corners.forEach((c, j) => c.fromArray(at, index[i + j]! * 3).applyMatrix4(turn));
      if (touches(corners, (s, d) => assert.ok(d >= MIN_WALL_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + id))) met++;
    }
  }
  assert.ok(files >= 39 && met > 10, files + ' files, ' + met + ' triangles near a row');
});

test('11. every spot that answers E and every neighbour is at least 4 m away, and buses and animals pass freely', () => {
  assert.ok(MIN_NEIGHBOUR_CLEARANCE_M >= 4);
  assert.ok(NEIGHBOURS.length > 180 && NEIGHBOURS.every((q) => q.at.every(Number.isFinite)), NEIGHBOURS.length + ' spots');
  for (const s of FLAG_SITES) {
    const q = nearest(s);
    assert.ok(q.d >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + q.d.toFixed(2) + ' m from ' + q.id);
    for (const r of buildTransitRoutes(world)) for (const p of r.points) assert.ok(toRow(s, p.x, p.z) >= 1.25 + 1, s.id + ' stands in the way of ' + r.spec.label);
    for (const p of allHabitatSpots()) assert.ok(toRow(s, p.at[0]!, p.at.at(-1)!) >= 1.5, s.id + ' and ' + p.id);
  }
});

test('12. missions and activities keep their places', () => {
  const spots: Named[] = [], num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? walk(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) spots.push({ id, at: [q.x, q.z], half: 0 });
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) spots.push({ id, at: [o[0] as number, o[o.length - 1] as number], half: 0 });
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  assert.ok(spots.length > 2000, spots.length + ' points');
  for (const q of spots) for (const s of FLAG_SITES) { const d = toRow(s, ...q.at); assert.ok(d >= MIN_MISSION_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + q.id); }
});

test('13. each of the fifteen bases sits on its own ground: within 2 cm all around, 15 cm of granite below, and plumb', async () => {
  assert.deepEqual([SKIRT_M, BASE_RADIUS_M, MAX_FOOT_GAP_M], [0.15, 0.34, 0.02]);
  const v = view();
  // Culling must not leave out a row.
  v.camera.position.x = Number.NaN;
  const { mod } = await shown(v), { placements, meshes } = mod.system!, at = meshes[1]!.geometry.getAttribute('position'), p = new Vector3(), m = new Matrix4();
  const heights = new Set<number>();
  placements.forEach((q, i) => {
    meshes[1]!.getMatrixAt(i, m);
    assert.deepEqual([m.elements[4], m.elements[5], m.elements[6]], [0, 1, 0], q.site.id + ' leans');
    assert.ok(Math.abs(q.y - world.ground(q.x, q.z)!.y) < 1e-9 && Math.abs(m.elements[13]! - q.y) < 1e-4);
    heights.add(Math.round(q.y * 1000));
    let bottom = 0;
    for (let k = 0; k < at.count; k++) {
      if (at.getY(k) > -SKIRT_M + 1e-4) continue;
      p.fromBufferAttribute(at, k).applyMatrix4(m);
      const over = p.y - world.ground(p.x, p.z)!.y;
      bottom++;
      assert.ok(over <= -SKIRT_M + MAX_FOOT_GAP_M && over >= -SKIRT_M - MAX_FOOT_GAP_M, q.site.id + '.' + q.pole.id + ': ' + over.toFixed(4));
    }
    assert.ok(bottom >= 8);
  });
  // Mutation: one height for the whole row would leave some bases in the air.
  assert.ok(FLAG_SITES.some((s) => { const y = placements.filter((q) => q.site === s).map((q) => q.y); return Math.max(...y) - Math.min(...y) > MAX_FOOT_GAP_M; }) && heights.size > 10);
  mod.dispose();
});

// ---- look

test('14. a pole of 6.8 m that the shader stretches to 7.4 m, all of it above its base, and finite everywhere', () => {
  const g = buildPoles(), at = g.getAttribute('position'), lift = g.getAttribute('aLight');
  let top = 0, tall = 0;
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    for (const name of ['position', 'normal', 'color', 'aSurface', 'aLight']) { const a = g.getAttribute(name); for (let k = 0; k < a.itemSize; k++) assert.ok(Number.isFinite(a.getComponent(i, k)), name); }
    assert.ok(Math.hypot(x, z) <= BASE_RADIUS_M + 1e-6 && y >= -SKIRT_M - 1e-6);
    assert.ok(Math.abs(lift.getZ(i) - stretchAt(y)) < 1e-6);
    if (y < 1.25) assert.equal(lift.getZ(i), 0, 'the lower part is never stretched');
    top = Math.max(top, y);
    tall = Math.max(tall, y + (CENTRE_HEIGHT_M - SIDE_HEIGHT_M) * lift.getZ(i));
  }
  assert.ok(Math.abs(top - SIDE_HEIGHT_M) < 1e-6 && Math.abs(tall - CENTRE_HEIGHT_M) < 1e-6, top + ' and ' + tall);
  // Hooks, pulley and finial move up together with the cloth.
  const cloth = buildFlags(), c = cloth.getAttribute('position');
  let [low, high, left, right] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < c.count; i++) { low = Math.min(low, c.getY(i)); high = Math.max(high, c.getY(i)); left = Math.min(left, c.getX(i)); right = Math.max(right, c.getX(i)); }
  assert.ok(Math.abs(right - left - 1.65) < 1e-6 && Math.abs(high - low - 1.1) < 1e-6 && c.count === 19 * 11);
  assert.equal(stretchAt(low), 1);
  assert.ok(right < POLE_SPACING_M - 0.3, 'the cloth ends before the next pole');
  g.dispose();
  cloth.dispose();
});

test('15. the national flag follows the decree: 3 to 2, the circle half as high as the flag, and the trigrams at their corners', () => {
  assert.ok(Math.abs(CLOTH.width / CLOTH.height - 1.5) < 1e-9 && Math.abs(ART.w / ART.h - 1.5) < 1e-9);
  assert.ok(Math.abs(Math.tan(DIAGONAL) - 2 / 3) < 1e-12);
  assert.deepEqual([TAEGEUK_RED, TAEGEUK_BLUE], ['#cd2e3a', '#0047a0']);
  const corner = Object.fromEntries(TRIGRAMS.map((t) => [t.name, [Math.sign(Math.cos(t.angle)), Math.sign(Math.sin(t.angle)), t.broken.map((b) => (b ? '-' : '=')).join('')]]));
  // x towards the fly, y downwards: 건 above the hoist, 곤 below the fly, 감 above the fly, 리 below the hoist.
  assert.deepEqual(corner, { 건: [-1, -1, '==='], 감: [1, -1, '-=-'], 리: [-1, 1, '=-='], 곤: [1, 1, '---'] });
});

interface Painted { readonly texts: string[]; readonly sizes: string[]; readonly fills: Set<string>; restore(): void }
/** A canvas that writes down what is drawn on it. */
function recordCanvas(): Painted {
  const texts: string[] = [], sizes: string[] = [], fills = new Set<string>();
  const g = new Proxy({ fillText: (t: string) => { texts.push(t); } } as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => {}), set: (_, k, v) => { if (k === 'fillStyle') fills.add(String(v)); return true; } });
  const page = globalThis as { OffscreenCanvas?: unknown }, had = page.OffscreenCanvas;
  page.OffscreenCanvas = class { constructor(w: number, h: number) { sizes.push(w + 'x' + h); } getContext(): unknown { return g; } };
  return { texts, sizes, fills, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}

test('16. one atlas carries the three designs, with KOREA UNIVERSITY 1905 in the colours of the university', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.deepEqual(canvas.sizes, [ATLAS_W + 'x' + ATLAS_H]);
    assert.equal(HEADLINE, 'KOREA UNIVERSITY 1905');
    assert.deepEqual(canvas.texts, [HEADLINE]);
    for (const c of ['#cd2e3a', '#0047a0', '#000000', '#8b0029', '#f6f1e7', '#d9b36a']) assert.ok(canvas.fills.has(c), c);
    assert.ok(ART.y + ART.h < ROW_PX && ROW_PX * 3 <= ATLAS_H && ART.x + ART.w <= ATLAS_W);
    assert.equal((mod.system!.meshes[2]!.material as MeshStandardMaterial).side, DoubleSide);
    mod.dispose();
  } finally { canvas.restore(); }
});

test('17. the hoist never moves, and the fly swings most', () => {
  const swing = (u: number, wet: number): number => { let most = 0; for (let t = 0; t < WIND_PERIOD_S; t += 0.05) for (const v of [0, 0.5, 1]) most = Math.max(most, Math.abs(clothPoint(u, v, { phase: 1, seconds: t, wet })[2])); return most; };
  for (const wet of [0, 0.5, 1]) for (let t = 0; t < 60; t += 0.37) for (let v = 0; v <= 1; v += 0.1) for (const phase of [0, 2.4, 5]) {
    for (const d of flutter(NUMBERS, 0, v, { phase, seconds: t, wet })) assert.ok(d === 0, 'the hoist moves by ' + d);
    const [x, y, z] = clothPoint(1, v, { phase, seconds: t, wet });
    assert.ok(x > 1.4 && x <= CLOTH.width && Math.abs(z) < 0.3 && y > v * CLOTH.height - 0.6, [x, y, z].join());
  }
  const reach = [0.25, 0.5, 0.75, 1].map((u) => swing(u, 0));
  for (let i = 1; i < 4; i++) assert.ok(reach[i]! > reach[i - 1]! * 1.3, reach.join());
  assert.ok(reach[3]! > 0.18, 'the fly swings by ' + reach[3]);
  assert.ok(swing(1, 1) < reach[3]! * 0.6, 'wet cloth is calmer');
});

test('18. two waves run from the hoist to the fly, cloth neither stretches nor jumps, and the wind repeats without a seam', () => {
  const at = (u: number, seconds: number): number => clothPoint(u, 0.5, { phase: 0.7, seconds, wet: 0 })[2];
  // The best match of the shape a moment later lies further out.
  const score = (shift: number): number => { let sum = 0; for (let t = 0; t < 20; t += 0.1) for (let u = 0.3; u < 0.8; u += 0.05) sum += (at(u, t) / u - at(u + shift, t + 0.1) / (u + shift)) ** 2; return sum; };
  const best = Array.from({ length: 41 }, (_, i) => -0.2 + i * 0.01).reduce((a, b) => (score(b) < score(a) ? b : a));
  assert.ok(best > 0.03, 'the waves run outwards, ' + best);
  // More than one frequency: the fly crosses the middle at uneven intervals.
  const zeros: number[] = [];
  for (let t = 0; t < 40; t += 0.01) if (at(1, t) < 0 !== at(1, t + 0.01) < 0) zeros.push(t);
  const gaps = zeros.slice(1).map((t, i) => t - zeros[i]!);
  assert.ok(Math.max(...gaps) > Math.min(...gaps) * 1.3, gaps.length + ' crossings');
  for (const wet of [0, 1]) for (let t = 0; t < 30; t += 0.7) {
    let length = 0, last = clothPoint(0, 0.5, { phase: 0, seconds: t, wet });
    for (let i = 1; i <= 100; i++) { const p = clothPoint(i / 100, 0.5, { phase: 0, seconds: t, wet }); length += Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]); last = p; }
    assert.ok(Math.abs(length / CLOTH.width - 1) < 0.06, 'length ' + length.toFixed(3));
  }
  for (const u of [0.3, 1]) for (const phase of [0, 3]) { const [a, b] = [0, WIND_PERIOD_S].map((seconds) => clothPoint(u, 0.3, { phase, seconds, wet: 0.3 })); a!.forEach((q, i) => assert.ok(Math.abs(q - b![i]!) < 1e-9)); }
});

test('19. rain makes the cloth heavy: the fly sinks steadily, by a third of a metre when soaked', async () => {
  const mean = (wet: number): number => { let sum = 0, n = 0; for (let t = 0; t < WIND_PERIOD_S; t += 0.1) { sum += clothPoint(1, 0.5, { phase: 0, seconds: t, wet })[1]; n++; } return sum / n; };
  let last = Infinity;
  for (const wet of [0, 0.25, 0.5, 0.75, 1]) { assert.ok(mean(wet) < last); last = mean(wet); }
  assert.ok(Math.abs(mean(0) - mean(1) - DROOP_M.wet) < 0.02 && DROOP_M.wet > 0.25 && DROOP_M.wet < 0.5);
  assert.ok(WET_DARK > 0.1 && WET_DARK < 0.5);
  const { v, mod } = await shown(), wetness = (rain: number, wet: number): number => { v.environment.rain = rain; v.environment.wetness = wet; mod.frame!.animate!(FRAME); return mod.system!.stats().wetness; };
  assert.deepEqual([wetness(0, 0), wetness(0.4, 0.1), wetness(0, 0.7), wetness(5, 0), wetness(Number.NaN, -1)], [0, 0.4, 0.7, 1, 0]);
  mod.dispose();
});

test('20. the clock of the wind follows the frames, forgives long pauses and never leaves its period', async () => {
  const { mod } = await shown(), seconds = (frameDt: number): number => { mod.frame!.animate!({ ...FRAME, frameDt }); return mod.system!.stats().seconds; };
  assert.equal(seconds(0), 0);
  assert.ok(Math.abs(seconds(0.016) - 0.016) < 1e-9);
  assert.ok(Math.abs(seconds(30) - 0.116) < 1e-9);
  for (const bad of [Number.NaN, -4]) assert.ok(Math.abs(seconds(bad) - 0.116) < 1e-9);
  for (let i = 0; i < 2000; i++) { const t = seconds(0.1); assert.ok(t >= 0 && t < WIND_PERIOD_S); }
  mod.dispose();
});

test('21. above night 0.35 flags, poles and ground shine without a light source, and damaged values stay dark', async () => {
  const { v, mod } = await shown(), lights = (night: number): number => { v.environment.night = night; mod.frame!.animate!(FRAME); return mod.system!.stats().lights; };
  assert.equal(LIGHTS_ON_AT, 0.35);
  for (const dark of [0, 0.2, 0.35, -1, Number.NaN]) assert.equal(lights(dark), 0, String(dark));
  assert.ok(lights(0.351) > 0.25);
  let last = 0;
  for (let n = 0.36; n <= 1; n += 0.02) { assert.ok(lights(n) >= last); last = lights(n); }
  assert.deepEqual([lights(LIGHTS_FULL_AT), lights(1), lights(9), lightStrength(1)], [1, 1, 1, 1]);
  assert.equal(lights(0), 0, 'dark again in the morning');
  for (const m of mod.system!.meshes) assert.ok((m.material as unknown as { emissiveNode: unknown }).emissiveNode, m.name);
  // The top of the pole catches more light than its middle.
  const g = mod.system!.meshes[1]!.geometry, at = g.getAttribute('position'), light = g.getAttribute('aLight');
  const most = (y0: number, y1: number): number => { let q = 0; for (let i = 0; i < at.count; i++) if (at.getY(i) >= y0 && at.getY(i) <= y1) q = Math.max(q, light.getY(i)); return q; };
  assert.ok(most(6.5, 6.8) > 0.3 && most(0.3, 0.6) > 0.5 && most(1.6, 4) < 0.1);
  mod.dispose();
});

// ---- budget

test('22. three draw calls, no light, no shadow casting, no collider, and no port besides scene, world, camera and environment', async () => {
  const { v, mod } = await shown(), { meshes } = mod.system!;
  assert.ok(MAX_DRAW_CALLS === 3 && meshes.length === 3);
  let drawables = 0;
  mod.system!.root.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    drawables++;
    assert.ok(o instanceof InstancedMesh && o.receiveShadow, o.name);
    assert.equal(Array.isArray(o.material), false, o.name + ' is one draw call');
  });
  assert.equal(drawables, 3);
  const stats = mod.system!.stats();
  assert.deepEqual([stats.drawCalls, stats.pointLightCount], [3, 0]);
  assert.ok(stats.trianglesPerPole < 5_000, stats.trianglesPerPole + ' triangles');
  for (let i = 0; i < 5; i++) { mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); }
  assert.deepEqual([mod.tick, mod.frame!.ui], [undefined, undefined], 'no E and no HUD');
  mod.dispose();
  assert.deepEqual([...v.touched], [], 'neither physics nor input, HUD, events or save');
});

test('23. no mesh needs more than eight vertex buffers, the most that WebGPU takes', async () => {
  const { mod } = await shown();
  for (const m of mod.system!.meshes) {
    const buffers = new Set(Object.values(m.geometry.attributes).map((a) => (a instanceof InterleavedBufferAttribute ? a.data : a)));
    // The matrices of the instances take one more.
    assert.ok(buffers.size + 1 <= 8, m.name + ' needs ' + (buffers.size + 1) + ' vertex buffers');
  }
  mod.dispose();
});

test('24. rows beyond 150 m on the ground plane are left out, and the others keep their place and their flags', async () => {
  assert.equal(CULL_DISTANCE_M, 150);
  const { v, mod } = await shown(), system = mod.system!, m = new Matrix4(), at = new Vector3();
  for (const s of FLAG_SITES) for (const [d, on] of [[149.9, true], [150.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const want = FLAG_SITES.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 150);
    assert.equal(want.includes(s), on);
    assert.deepEqual(system.visibleSites.map((q) => q.id), want.map((q) => q.id));
    const [ground, poles, flags] = system.meshes as [InstancedMesh, InstancedMesh, InstancedMesh];
    assert.deepEqual([ground.count, poles.count, flags.count, poles.visible], [want.length, want.length * 3, want.length * 3, want.length > 0]);
    want.forEach((q, i) => {
      assert.equal(ground.geometry.getAttribute('aSite').getX(i), q.index);
      POLES.forEach((p, k) => {
        const [x, z] = pointOf(q, p.u, 0), own = flags.geometry.getAttribute('aOwn');
        for (const mesh of [poles, flags]) { mesh.getMatrixAt(i * 3 + k, m); at.setFromMatrixPosition(m); assert.ok(Math.hypot(at.x - x, at.z - z) < 1e-3, q.id); }
        assert.equal(own.getW(i * 3 + k), p.design);
        assert.ok(Math.abs(own.getX(i * 3 + k) - Math.cos(q.yaw)) < 1e-6 && Math.abs(own.getY(i * 3 + k) - Math.sin(q.yaw)) < 1e-6);
        for (const u of [0, CLOTH.hoist + CLOTH.width]) { const [fx, fz] = pointOf(q, p.u + u, 0); assert.ok(flags.boundingBox!.containsPoint(at.set(fx, world.ground(x, z)!.y + p.height, fz)), q.id + ' is in the box'); }
      });
    });
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(FRAME);
  assert.ok(system.stats().visibleDrawCalls === 0 && system.stats().visibleTriangles === 0 && system.meshes.every((q) => !q.visible));
  v.camera.position.x = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(system.stats().visibleSites, 0, 'a broken camera keeps the last picture');
  mod.dispose();
});

test('25. a frame allocates nothing, also while rows come and go, rain falls and night comes', async () => {
  const { v, mod } = await shown(), { stream, animate } = mod.frame!;
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 500 === 0) { v.camera.position.x = i % 1000 ? 300 : -80; v.environment.night = i % 1000 ? 1 : 0; v.environment.rain = i % 1000 ? 0 : 1; } stream!(FRAME); animate!(FRAME); }
    return process.memoryUsage().heapUsed - from;
  };
  run(100_000);
  // Short runs, so that the collector does not hide what was made. The middle one is safe from a run in which it did come by.
  const grown = Array.from({ length: 15 }, () => run(10_000)).sort((a, b) => a - b)[7]!;
  // The smallest object takes 16 bytes, which would come to 160 kB.
  assert.ok(grown < 100_000, grown + ' bytes');
  mod.dispose();
});

test('26. dispose() frees every geometry, material and picture once, may run twice, and the module can start again', async () => {
  const { v, mod } = await shown(), system = mod.system!, things = new Set<BufferGeometry | Material | Texture | InstancedMesh>();
  for (const m of system.meshes) { const q = m.material as MeshStandardMaterial; for (const t of [m, m.geometry, q, q.map]) if (t) things.add(t); }
  assert.equal(things.size, 3 * 3 + 1);
  const freed = new Map<object, number>();
  for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed.set(t, (freed.get(t) ?? 0) + 1); });
  mod.dispose();
  mod.dispose();
  system.dispose();
  assert.deepEqual([freed.size, ...new Set(freed.values())], [things.size, 1]);
  assert.equal(v.scene.children.length, 0);
  assert.equal(mod.system, null);
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); system.updateCulling(); system.updateAir(1);
  assert.ok(system.isDisposed && system.stats().visibleSites === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  mod.dispose();
});

test('27. the wiring adds the module after campusPhotoFrames and warms its meshes together, and nothing else', () => {
  const lines = text('patches/w26_ku_ceremonial_flags_wiring.patch').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts', '+++ b/src/render/detail_warmup.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [4, 2]);
  const line = "import { createModule as kuCeremonialFlags } from '../places/ku_ceremonial_flags/module.ts';";
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('campusPhotoFrames,', 'campusPhotoFrames, kuCeremonialFlags,'));
  assert.equal(plus[2], "  ['ku_ceremonial_flags', always],");
  assert.equal(plus[3], minus[1]!.replace("'campus_photo_frames',", "'campus_photo_frames', 'ku_ceremonial_flags',"));
  const modules = text('src/app/modules.ts'), warmup = text('src/render/detail_warmup.ts');
  if (modules.includes('kuCeremonialFlags')) {
    assert.ok(modules.includes(line));
    // Another module of the same wave, such as kuCollegeMonoliths, may stand in between.
    assert.match(modules, /campusHistoryWalk, campusPhotoFrames,(?: \w+,)* kuCeremonialFlags,(?: \w+,)* skylineCraft,/);
    assert.ok(isDeferredDetailRoot(Object.assign(new Scene(), { name: MODULE_NAME })));
    assert.equal(warmup.split("'ku_ceremonial_flags'").length, 3, 'once in DEFERRED and once in REVEALED_TOGETHER');
  } else assert.ok(/campusPhotoFrames,(?: \w+,)* skylineCraft,/.test(modules) && warmup.includes("'campus_photo_frames',"), 'the place for the patch is gone');
});
