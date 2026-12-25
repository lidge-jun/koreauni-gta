/**
 * GameModule anam_v4_props_b2 against the real map, the ground that the city generator really draws, the walking lines and lanes of nav.bin, the
 * modules around it and mock models. The checks of the map need public/data/world.json and nav.bin and are skipped where those files are not there.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, Texture, Vector3 } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, KERB_HEIGHT } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { createModule as anamSpeedTraps } from '../../src/gameplay/anam_speed_traps/module.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { STOPS as SHUTTLE_STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { createModule as campusRunningClub } from '../../src/gameplay/campus_running_club/module.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createModule as worldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createModule as anamAlleyCraft } from '../../src/places/anam_alley_craft/module.ts';
import { ALLEY_SITES, EXTENTS as ALLEY_EXTENTS } from '../../src/places/anam_alley_craft/sites.ts';
import { createModule as anamBusShelters } from '../../src/places/anam_bus_shelters/module.ts';
import { SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { createModule as anamCafePatios } from '../../src/places/anam_cafe_patios/module.ts';
import { HALF_D_M as PATIO_D, HALF_W_M as PATIO_W, PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { createModule as anamFoodStalls } from '../../src/places/anam_food_stalls/module.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { KINDS as FRONT_KINDS, STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { createModule as anamSignageCraft } from '../../src/places/anam_signage_craft/module.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import { createModule as anamSubwayCraft } from '../../src/places/anam_subway_craft/module.ts';
import { EXIT_SITES } from '../../src/places/anam_subway_craft/sites.ts';
import {
  BACK_GAP_M, buildFallback, createAnamV4PropsB2, createModule, CULL_DISTANCE_M, KIOSK_SITES, LANTERN_SITES, MAX_GAP_M, MAX_SLOPE, MIN_CROSSING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M,
  MIN_MONUMENT_CLEARANCE_M, MIN_OWN_CLEARANCE_M, MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALL_CLEARANCE_M,
  MIN_WATER_CLEARANCE_M, MODULE_NAME, PAVEMENT_LIFT_M, PAYPHONE_SITES, pointOf, PROP_KINDS, PROP_SITES, PROPS, RECYCLING_SITES, seat, V4PropsSystem, WINDOW_GLOW,
} from '../../src/places/anam_v4_props_b2/index.ts';
import type { AnamV4PropsB2Module, PropKind, PropSite, PropZone } from '../../src/places/anam_v4_props_b2/index.ts';
import { createModule as campusArchDetail } from '../../src/places/campus_arch_detail/module.ts';
import { createModule as campusBikeStations } from '../../src/places/campus_bike_stations/module.ts';
import { BIKE_STATIONS, HALF_D_M as STATION_D, HALF_W_M as STATION_W } from '../../src/places/campus_bike_stations/sites.ts';
import { createModule as campusBoards } from '../../src/places/campus_boards/module.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { createModule as campusBusking } from '../../src/places/campus_busking/module.ts';
import { BUSKING_SITES, HALF_D_M as STAGE_D, HALF_W_M as STAGE_W } from '../../src/places/campus_busking/sites.ts';
import { createModule as campusCatShelters } from '../../src/places/campus_cat_shelters/module.ts';
import { HALF_D_M as CAT_D, HALF_W_M as CAT_W, SHELTER_SITES as CAT_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { createModule as campusClocks } from '../../src/places/campus_clocks/module.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { createModule as campusClubFair } from '../../src/places/campus_club_fair/module.ts';
import { BOOTH_SITES as FAIR_SITES, HALF_D_M as FAIR_D, HALF_W_M as FAIR_W } from '../../src/places/campus_club_fair/sites.ts';
import { createModule as campusFestival } from '../../src/places/campus_festival/module.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { createModule as campusFlora } from '../../src/places/campus_flora/module.ts';
import { SITES as GATE_SITES } from '../../src/places/campus_gates/sites.ts';
import { createModule as campusHistoryWalk } from '../../src/places/campus_history_walk/module.ts';
import { HALF_D_M as PANEL_D, HALF_W_M as PANEL_W, HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { createModule as campusMonuments } from '../../src/places/campus_monuments/module.ts';
import { allCampusMonumentSites, STONE_LANTERN_SITES } from '../../src/places/campus_monuments/sites.ts';
import { createModule as campusTerraces } from '../../src/places/campus_terraces/module.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { createModule as campusViewpoints } from '../../src/places/campus_viewpoints/module.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { sizeOf, STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { GROUND, KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import { createModule as kuSignatureProps } from '../../src/places/ku_signature_props/module.ts';
import { PROP_SITES as KU_SITES, PROPS as KU_PROPS } from '../../src/places/ku_signature_props/sites.ts';
import { createModule as landmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createModule as nightCampus } from '../../src/places/night_campus/module.ts';
import { createModule as roadCraft } from '../../src/places/road_craft/module.ts';
import { createModule as scienceBeophuCraft } from '../../src/places/science_beophu_craft/module.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { createModule as waterCraft } from '../../src/places/water_craft/module.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { shopFiles } from '../city/helpers.ts';

type P2 = readonly [number, number];
type Ring = readonly (readonly number[])[];
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');

// ---- the map, where its files are there

/** 참살이길 has raised pavements of 4.4 m according to the shop survey. The public mirror comes without it, so this one record stands in for it there. */
const surveyed = shopFiles();
const STREET: ShopFile = {
  area: 'chamsari-street', note: '', items: [], buildings: [], shops: [],
  streets: [{ road: '183895344', walk: 4.4, paving: 'stonePaving', pavingColour: '#ffffff', gutter: 0.5, lines: null, survey: null, flag: 'assumed' }],
};
/** Without the survey both cities are looked at: the generated one with the raised pavement of 참살이길 and the one without it. */
const CITIES: readonly (readonly ShopFile[])[] = surveyed.length > 0 ? [surveyed, [STREET]] : [[STREET], []];
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
interface RealMap { readonly file: WorldFile; readonly world: WorldQuery; readonly ix: CityIndex; readonly cities: readonly CityIndex[]; readonly stairs: readonly Way[]; readonly drive: readonly Way[]; readonly crossings: readonly Way[]; readonly lanes: readonly Way[]; readonly walks: readonly Way[]; readonly wet: WorldFile['areas'] }

async function readMap(): Promise<RealMap | null> {
  if (!['world.json', 'nav.bin'].every((f) => existsSync(new URL('public/data/' + f, ROOT)))) return null;
  const { file, world } = await import('../world/load.ts'), { nav } = world;
  const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
  const node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!], walks: Way[] = [], lanes: Way[] = [];
  // nav.bin holds the middle of each carriageway with half its width; traffic uses all of it at most.
  for (let e = 0; e < nav.edgeCount; e++) {
    const flags = nav.edgesU[e * 8 + 5]!, q: Way = { a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!), half: nav.edgesF[e * 8 + 3]! };
    if (flags & NavEdgeFlag.Walk) walks.push(q);
    if (flags & NavEdgeFlag.Drive) lanes.push(q);
  }
  const cities = CITIES.map((shops) => new CityIndex(withSurveyed(cityData(world, shops))));
  return {
    file, world, ix: cities[0]!, cities, walks, lanes, stairs: waysOf(file.roads.filter((r) => r.kind === 'steps')),
    drive: waysOf(file.roads.filter((r) => r.drive && !r.tunnel)), crossings: waysOf(file.roads.filter((r) => r.kind === 'crossing')), wet: file.areas.filter((a) => /water|river|fountain/.test(a.kind)),
  };
}
const map = await readMap();
const onMap = (name: string, f: (m: RealMap) => void | Promise<void>): void => { test(name, { skip: map ? false : 'public/data is not there' }, () => f(map!)); };

/** Ground of the runtime checks: the real one, or a gentle slope. */
const slope = { ground: (x: number, z: number) => ({ y: 10 + 0.01 * x - 0.008 * z, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }), terrainHeight: (x: number, z: number) => 10 + 0.01 * x - 0.008 * z } as unknown as WorldQuery;
const anyWorld = map?.world ?? slope;

// ---- geometry, written out here so that the module does not check itself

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
const middleOf = (r: Ring): P2 => [r.reduce((q, p) => q + p[0]!, 0) / r.length, r.reduce((q, p) => q + p[1]!, 0) / r.length];
/** 0 inside the ring. */
const ringDistance = (x: number, z: number, ring: Ring): number => (inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity));
const closeTo = (s: PropSite, ring: Ring, m = 12): boolean => {
  const xs = ring.map((p) => p[0]!), zs = ring.map((p) => p[1]!);
  return s.x > Math.min(...xs) - m && s.x < Math.max(...xs) + m && s.z > Math.min(...zs) - m && s.z < Math.max(...zs) + m;
};
const at = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): P2 => [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
/** Grid over the whole footprint, at most this far apart, edges included. */
function plan(s: PropSite, gap = 0.1): P2[] {
  const { width: w, depth: d } = PROPS[s.kind], nu = Math.ceil(w / gap), nv = Math.ceil(d / gap), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(at(s, w * (i / nu - 0.5), d * (k / nv - 0.5)));
  return out;
}
/** Distance from a point to the footprint; 0 inside. */
function toBody(s: PropSite, x: number, z: number): number {
  const { width: w, depth: d } = PROPS[s.kind], sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - w / 2), Math.max(0, Math.abs(dx * sin + dz * cos) - d / 2));
}
/** Least distance from the footprint to a line, sampled every 0.1 m. */
function toLine(s: PropSite, a: P2, b: P2): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1));
  let least = Infinity;
  for (let i = 0; i <= n; i++) least = Math.min(least, toBody(s, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n));
  return least;
}
const nearWays = (s: PropSite, list: readonly Way[], reach: number): Way[] => list.filter((q) => segmentDistance(s.x, s.z, q.a, q.b) - q.half < reach);
const edgeOf = (list: readonly Way[], x: number, z: number): number => list.reduce((d, q) => Math.min(d, segmentDistance(x, z, q.a, q.b) - q.half), Infinity);
const near = (x: number, z: number, reach: number): readonly PropSite[] => PROP_SITES.filter((s) => Math.abs(s.x - x) < reach && Math.abs(s.z - z) < reach);
/** Points of a box on the ground that belongs to something else. */
function eachOnBox(q: { x: number; z: number; yaw: number }, halfW: number, halfD: number, f: (x: number, z: number) => void): void {
  const nu = Math.ceil(halfW / 0.1), nv = Math.ceil(halfD / 0.1);
  for (let i = -nu; i <= nu; i++) for (let k = -nv; k <= nv; k++) { const [x, z] = at(q, (halfW * i) / nu, (halfD * k) / nv); f(x, z); }
}
/** Ground in front of the side that people use, over its whole width. */
function ahead(s: PropSite, deep: number, f: (x: number, z: number, far: number) => void): void {
  const { width: w, depth: d } = PROPS[s.kind];
  for (let i = -10; i <= 10; i++) for (let b = 0.05; b <= deep + 1e-9; b += 0.05) { const [x, z] = at(s, (w * i) / 20, d / 2 + b); f(x, z, b); }
}

// ---- the ground as it is drawn: the mesh of the city generator, and the pavers that hospital_district lays on it

type Corner = readonly [number, number, number];
interface Facet { readonly t: readonly [Corner, Corner, Corner]; readonly material: string }
const drawnCities = new Map<CityIndex, Map<string, Map<string, Facet[]>>>();
function facetsAt(ix: CityIndex, x: number, z: number): readonly Facet[] {
  let drawnChunks = drawnCities.get(ix);
  if (!drawnChunks) drawnCities.set(ix, (drawnChunks = new Map()));
  const [cx, cz] = [Math.floor(x / 128), Math.floor(z / 128)], key = cx + '_' + cz;
  let squares = drawnChunks.get(key);
  if (!squares) {
    drawnChunks.set(key, (squares = new Map()));
    const b = new Builder(chunkOrigin(ix, cx, cz), true);
    buildGround(ix, cx, cz, b, { ...NEAR, edging: true }, { vertices: [], indices: [] });
    buildMarkings(ix, key, b);
    const g = b.finish(false), [ox, oy, oz] = g.origin;
    for (const p of g.parts) for (let i = 0; i < p.index.length; i += 3) {
      const corner = (k: number): Corner => { const j = p.index[i + k]! * 3; return [p.position[j]! + ox, p.position[j + 1]! + oy, p.position[j + 2]! + oz]; };
      const t = [corner(0), corner(1), corner(2)] as const, xs = t.map((q) => q[0]), zs = t.map((q) => q[2]);
      for (let u = Math.floor(Math.min(...xs)); u <= Math.floor(Math.max(...xs)); u++) for (let v = Math.floor(Math.min(...zs)); v <= Math.floor(Math.max(...zs)); v++) {
        const list = squares.get(u + ',' + v);
        if (list) list.push({ t, material: p.material }); else squares.set(u + ',' + v, [{ t, material: p.material }]);
      }
    }
  }
  return squares.get(Math.floor(x) + ',' + Math.floor(z)) ?? [];
}
/** Topmost drawn surface at a point: absolute height and material. */
function drawnAt({ world }: RealMap, ix: CityIndex, x: number, z: number): { y: number; material: string } | null {
  let best: { y: number; material: string } | null = null;
  for (const { t: [a, b, c], material } of facetsAt(ix, x, z)) {
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d, w = 1 - u - v;
    if (Math.min(u, v, w) < -1e-6) continue;
    const y = a[1] * u + b[1] * v + c[1] * w;
    if (!best || y > best.y) best = { y, material };
  }
  for (const g of GROUND) if (g.slot === 'paver' && inRing(x, z, g.ring)) { const y = world.terrainHeight(x, z) + g.lift; if (!best || y > best.y) best = { y, material: 'paver' }; }
  return best;
}
const PAVED: ReadonlySet<string> = new Set(['sidewalk', 'stonePaving', 'brickPaving', 'granite', 'asphalt', 'paver']);

/** Buildings and grounds of the landmark modules, as their builds describe them. */
interface Landmark { id: string; origin: number[]; yaw: number; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ring: number[][] }[] }
async function landmarks(): Promise<Landmark[]> {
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
  return [...found.values()];
}

/** Everything on the map that a prop at this spot would be in the way of. Empty for a good spot. */
function problems(m: RealMap, s: PropSite): string[] {
  const out: string[] = [], body = plan(s), { file, world } = m;
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null || m.cities.some((c) => c.buildingAt(x, z) !== null))) out.push('inside a building');
  // The cities also know the buildings of the shop survey, where that is there.
  const rings: Ring[] = [...m.cities.flatMap((c) => c.footprints.in(s.x - 6, s.z - 6, s.x + 6, s.z + 6).map((f) => f.ring)), ...file.buildings.filter((b) => closeTo(s, b.ring)).map((b) => b.ring)];
  const wall = Math.min(Infinity, ...rings.flatMap((r) => body.map(([x, z]) => ringDistance(x, z, r))));
  if (s.kind === 'recycling_station' ? !(wall >= BACK_GAP_M[0] && wall <= BACK_GAP_M[1]) : wall < MIN_WALL_CLEARANCE_M) out.push('at a wall');
  const drive = [...nearWays(s, m.drive, 8), ...nearWays(s, m.lanes, 8)];
  if (body.some(([x, z]) => edgeOf(drive, x, z) < MIN_ROAD_CLEARANCE_M || m.cities.some((c) => c.roadEdge(x, z) < MIN_ROAD_CLEARANCE_M))) out.push('on the carriageway');
  if (nearWays(s, m.walks, 8).some((q) => toLine(s, q.a, q.b) < MIN_PASSAGE_M / 2)) out.push('on a walking line');
  const crossings = nearWays(s, m.crossings, 8), stairs = nearWays(s, m.stairs, 8);
  if (body.some(([x, z]) => edgeOf(crossings, x, z) < MIN_CROSSING_CLEARANCE_M)) out.push('on a crossing');
  if (file.holes.some((h) => closeTo(s, h.ring) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (m.wet.some((a) => closeTo(s, a.ring) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (body.some(([x, z]) => edgeOf(stairs, x, z) < MIN_STAIR_CLEARANCE_M || m.cities.some((c) => onSteps(c, x, z, MIN_STAIR_CLEARANCE_M)) || ['stairs', 'water', 'indoor', 'ice'].includes(world.ground(x, z)?.surface ?? 'water'))) out.push('on stairs');
  if (body.some(([x, z]) => m.cities.some((c) => beforeDoor(c, x, z, 0.3)))) out.push('before a door');
  if (file.areas.some((a) => TAKEN.has(a.kind) && closeTo(s, a.ring) && body.some(([x, z]) => inRing(x, z, a.ring)))) out.push('on a pitch, a building site or in a parking bay');
  return out;
}
const TAKEN: ReadonlySet<string> = new Set(['pitch', 'track', 'bleachers', 'construction', 'parking', 'parking_space', 'sand', 'fitness_station', 'playground']);

// ---- a scene without a browser, and models without files

/** Size as measured, on y = 0, with a mark on the used side, nested like a file of the asset lane, with a lamp that must go. */
function mockModel(kind: PropKind): { scene: Group; shared: { dispose: number }[] } {
  const { width, height, depth } = PROPS[kind], scene = new Group(), inner = new Group(), map_ = new Texture();
  const paint = new MeshStandardMaterial({ map: map_ }), glass = new MeshStandardMaterial(), body = new BoxGeometry(width, height, depth), mark = new BoxGeometry(0.02, 0.2, 0.02);
  inner.position.y = 0.1;
  inner.add(new PointLight(0xffffff, 3));
  const hull = new Mesh(body, paint), sign = new Mesh(mark, glass);
  hull.name = 'hull'; hull.castShadow = true; hull.position.y = height / 2 - 0.1;
  sign.name = 'front'; sign.castShadow = true; sign.position.set(0, 0.9, depth / 2 - 0.01);
  inner.add(hull, sign); scene.add(inner);
  const shared = [map_, paint, glass, body, mark].map((r) => { const c = { dispose: 0 }; (r as { addEventListener(t: 'dispose', f: () => void): void }).addEventListener('dispose', () => { c.dispose++; }); return c; });
  return { scene, shared };
}
type Outcome = 'ok' | 'missing' | 'broken' | 'empty';
interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number }; readonly loads: string[]; readonly releases: string[]; readonly physicsCalls: string[]; readonly models: Record<PropKind, ReturnType<typeof mockModel>>; settle(): void }
function harness(outcome: Outcome | Partial<Record<PropKind, Outcome>> = 'ok', held = false, ground: WorldQuery = anyWorld): Harness {
  const scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 2000), loads: string[] = [], releases: string[] = [], physicsCalls: string[] = [];
  camera.position.set(0, 20, 20);
  const models = Object.fromEntries(PROP_KINDS.map((k) => [k, mockModel(k)])) as Record<PropKind, ReturnType<typeof mockModel>>;
  const kindOf = (id: string): PropKind | undefined => PROP_KINDS.find((k) => PROPS[k].asset === id);
  const of = (id: string): Outcome => { const k = kindOf(id); return typeof outcome === 'string' ? outcome : k ? outcome[k] ?? 'ok' : 'missing'; };
  let settle = (): void => {};
  const gate = held ? new Promise<void>((r) => { settle = r; }) : Promise.resolve();
  const assets = {
    has: (id: string) => kindOf(id) !== undefined && of(id) !== 'missing', all: () => [], entry: () => { throw new Error('no entry'); }, release: (id: string) => { releases.push(id); },
    async load(id: string) { loads.push(id); await gate; if (of(id) === 'broken') throw new Error(id + ' returned 404'); return { scene: of(id) === 'empty' ? new Group() : models[kindOf(id)!].scene }; },
  };
  const quiet = new Proxy({}, { get: () => () => () => undefined }), save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0 };
  const services = { world: ground, scene, camera, environment, physics, assets, save, events: quiet, input: quiet, places: quiet, entities: quiet, hud: {}, random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, loads, releases, physicsCalls, models, settle: () => { settle(); } };
}
async function started(h: Harness): Promise<AnamV4PropsB2Module> {
  const mod = createAnamV4PropsB2(h.services);
  await mod.init();
  await mod.system!.load();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const ASSETS = PROP_KINDS.map((k) => PROPS[k].asset);
const all = (state: string): Record<string, string> => Object.fromEntries(PROP_KINDS.map((k) => [k, state]));

// ---- the catalogue

test('01. the catalogue holds three kiosks, six recycling stations, six lanterns and four booths with finite numbers and names of their own', () => {
  assert.deepEqual([KIOSK_SITES.length, RECYCLING_SITES.length, LANTERN_SITES.length, PAYPHONE_SITES.length, PROP_SITES.length], [3, 6, 6, 4, 19]);
  assert.equal(new Set(PROP_SITES.map((s) => s.id)).size, 19);
  assert.equal(new Set(PROP_SITES.map((s) => s.label)).size, 19);
  for (const s of PROP_SITES) assert.ok([s.x, s.z, s.yaw, s.lift].every(Number.isFinite), s.id);
  assert.deepEqual(ASSETS, ['props.ku_street_coffee_kiosk', 'props.ku_recycling_station', 'props.ku_campus_stone_lantern', 'props.ku_korean_payphone_booth']);
  assert.deepEqual(PROP_KINDS.map((k) => [PROPS[k].width, PROPS[k].height, PROPS[k].depth]), [[2.2, 2.45, 2.46], [2.1, 1.15, 0.68], [0.9, 2.25, 0.9], [0.986, 2.25, 0.95]]);
  const p = new Vector3();
  for (const s of PROP_SITES) { p.set(0.7, 0, -1.3).applyMatrix4(new Matrix4().makeRotationY(s.yaw).setPosition(s.x, 0, s.z)); for (const [x, z] of [pointOf(s, 0.7, -1.3), at(s, 0.7, -1.3)]) assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-9, s.id); }
});

// ---- the spots on the map

onMap('02. every prop stands near the place it is named after', ({ file }) => {
  const house = (name: string): Ring[] => file.buildings.filter((b) => b.name === name).map((b) => b.ring), hole = (id: string): Ring => file.holes.find((h) => h.id === id)!.ring;
  const road = (name: string, ok: (p: readonly number[]) => boolean = () => true): Ring[] => file.roads.filter((r) => r.name === name && r.drive).flatMap((r) => r.pts.filter(ok).map((p) => [p]));
  const stops = (name: string): Ring[] => file.points.filter((p) => p.kind === 'bus_stop' && p.name === name).map((p) => [p.p]);
  const exits = (station: string): Ring[] => EXIT_SITES.filter((e) => e.station === station).map((e) => [[e.stairs.x, e.stairs.z]]);
  const anchors: Readonly<Record<PropZone, readonly [Ring[], number]>> = {
    chamsari: [road('고려대로24길', ([x, z]) => Math.abs(x! + 411) < 5 && z! > 480), 30], science_library: [house('과학도서관'), 25], korea_univ_station: [exits('korea_univ'), 35],
    main_hall: [house('본관'), 15], minju_plaza: [house('4.18기념관'), 1], centennial_hall: [house('백주년기념삼성관'), 1], hana_square: [house('하나스퀘어 유리건물'), 1], beophu: [road('종암로5길'), 25],
    inchon_hall: [house('인촌기념관'), 35], central_plaza_top: [[hole('central_plaza')], 25], anam_station: [exits('anam'), 30], anam_hospital: [stops('고대병원'), 15],
  };
  for (const s of PROP_SITES) {
    const [rings, reach] = anchors[s.zone];
    assert.ok(rings.length > 0, 'the map lost ' + s.zone);
    const d = Math.min(...rings.map((r) => (r.length > 2 ? ringDistance(s.x, s.z, r) : Math.hypot(r[0]![0]! - s.x, r[0]![1]! - s.z))));
    assert.ok(d <= reach, s.id + ' is ' + d.toFixed(1) + ' m from ' + s.zone);
  }
});

onMap('03. no footprint touches a building, a carriageway, a walking line, a crossing, an opening, water, stairs, a doorway, a pitch or a building site', (m) => {
  assert.ok(MIN_WALL_CLEARANCE_M >= 1.8 && MIN_PASSAGE_M >= 1.8 && MIN_ROAD_CLEARANCE_M >= 0.35 && BACK_GAP_M[0] >= 0.3 && BACK_GAP_M[1] <= 0.7);
  assert.ok(m.file.holes.length >= 10 && m.wet.length >= 6 && m.crossings.length > 100 && m.stairs.length > 50 && m.walks.length > 1000 && m.lanes.length > 1000);
  for (const s of PROP_SITES) assert.deepEqual(problems(m, s), [], s.id);
  for (const p of m.world.points) if (p.kind === 'crossing') for (const s of PROP_SITES) assert.ok(toBody(s, p.position.x, p.position.z) >= 3, s.id + ' hides a crossing');
});

onMap('04. the checks notice a bad spot', (m) => {
  const put = (x: number, z: number, yaw = 0, kind: PropKind = 'coffee_kiosk'): string[] => problems(m, { ...PROP_SITES[0]!, kind, x, z, yaw });
  assert.ok(put(...middleOf(m.file.buildings.find((b) => b.id === '183068872')!.ring)).includes('inside a building'));
  assert.ok(put(...m.file.holes.find((h) => h.id === 'anam_exit1')!.ring[0]!).includes('at an opening'));
  assert.ok(put(...m.wet[0]!.ring[0]!).includes('at water'));
  assert.ok(put(...m.crossings[0]!.a).includes('on a crossing'));
  assert.ok(put(...m.drive[0]!.a).includes('on the carriageway'));
  assert.ok(put(...m.walks[0]!.a).includes('on a walking line'));
  assert.ok(put(...m.stairs[0]!.a).includes('on stairs'));
  assert.ok(put(...middleOf(m.file.areas.find((a) => a.kind === 'construction')!.ring)).includes('on a pitch, a building site or in a parking bay'));
  const bin = RECYCLING_SITES[0]!;
  assert.ok(put(...at(bin, 0, 1), bin.yaw, 'recycling_station').includes('at a wall'), 'too far from its wall');
  assert.ok(put(...at(bin, 0, -0.4), bin.yaw, 'recycling_station').includes('at a wall'), 'too close to its wall');
});

onMap('05. each recycling station turns its back to its wall, along its whole width', (m) => {
  const { width: w, depth: d } = PROPS.recycling_station;
  for (const s of RECYCLING_SITES) for (const u of [-w / 2, -w / 4, 0, w / 4, w / 2]) {
    const [x, z] = at(s, u, -d / 2), gap = Math.min(...m.ix.footprints.in(x - 3, z - 3, x + 3, z + 3).map((f) => ringDistance(x, z, f.ring)));
    assert.ok(gap >= BACK_GAP_M[0] && gap <= BACK_GAP_M[1], s.id + ' has its back ' + gap.toFixed(2) + ' m from a wall');
  }
});

onMap('06. no prop stands before a door of a landmark or a surveyed shop, or on a floor that a landmark lays outdoors', async ({ world }) => {
  let doors = 0;
  const check = (what: string, x: number, z: number): void => { doors++; for (const s of near(x, z, 12)) assert.ok(toBody(s, x, z) >= 3, s.id + ' stands ' + toBody(s, x, z).toFixed(2) + ' m before ' + what); };
  for (const l of await landmarks()) {
    const frame = { x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw };
    for (const a of l.anchors ?? []) if (a.kind === 'door') check(l.id + '.' + a.id, ...at(frame, a.position[0]!, a.position[2]!));
    for (const f of l.floors ?? []) {
      const ring = f.ring.map(([x, z]) => at(frame, x!, z!)), y = f.y + l.origin[1]!;
      // Passages below the street are in nobody's way.
      for (const s of PROP_SITES) if (closeTo(s, ring, 5) && y > world.terrainHeight(s.x, s.z) - 1.5) for (const [x, z] of plan(s)) assert.equal(inRing(x, z, ring), false, s.id + ' stands on ' + l.id + '.' + f.id);
    }
  }
  for (const f of surveyed) for (const q of f.shops) if (q.floor === 0) check(q.id, q.position[0], q.position[1]);
  assert.ok(doors >= 30, doors + ' doors');
});

onMap('07. a passage of 1.8 m around every prop leads wherever it led before', (m) => {
  const STEP = 0.25, REACH = 11, half = MIN_PASSAGE_M / 2, layout = planLayout(m.ix);
  for (const s of PROP_SITES) {
    const n = Math.round((2 * REACH) / STEP) + 1, x0 = s.x - REACH, z0 = s.z - REACH, before = new Uint8Array(n * n), after = new Uint8Array(n * n);
    const rings: Ring[] = [...m.ix.footprints.in(x0 - 1, z0 - 1, s.x + REACH + 1, s.z + REACH + 1).map((f) => f.ring), ...[...m.file.holes, ...m.wet].filter((h) => closeTo(s, h.ring, REACH + 1)).map((h) => h.ring)];
    const drive = nearWays(s, m.drive, REACH + 2), round = [...layout.trees.map((t) => [t.x, t.z, 0.35]), ...layout.props.map((p) => [p.x, p.z, 0.3])].filter(([x, z]) => Math.abs(x! - s.x) < REACH + 2 && Math.abs(z! - s.z) < REACH + 2);
    // The whole width of the passage stays off the carriageway.
    for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
      const x = x0 + i * STEP, z = z0 + k * STEP;
      before[i * n + k] = Number(rings.every((r) => ringDistance(x, z, r) >= half) && edgeOf(drive, x, z) >= half && round.every(([a, b, r]) => Math.hypot(a! - x, b! - z) >= half + r!));
      after[i * n + k] = Number(before[i * n + k] === 1 && toBody(s, x, z) >= half);
    }
    const parts = (free: Uint8Array): Int32Array => {
      const out = new Int32Array(n * n), stack: number[] = [];
      let id = 0;
      for (let c = 0; c < free.length; c++) {
        if (!free[c] || out[c]) continue;
        id++; stack.push(c); out[c] = id;
        while (stack.length) { const q = stack.pop()!, i = Math.floor(q / n), k = q % n; for (const [a, b] of [[i - 1, k], [i + 1, k], [i, k - 1], [i, k + 1]] as const) if (a >= 0 && b >= 0 && a < n && b < n && free[a * n + b] && !out[a * n + b]) { out[a * n + b] = id; stack.push(a * n + b); } }
      }
      return out;
    };
    const was = parts(before), now = parts(after), seen = new Map<number, Map<number, number>>();
    for (let c = 0; c < now.length; c++) if (now[c]) { const q = seen.get(was[c]!) ?? new Map<number, number>(); q.set(now[c]!, (q.get(now[c]!) ?? 0) + 1); seen.set(was[c]!, q); }
    assert.ok(seen.size > 0, s.id);
    // A strip of less than 2 m2 between a prop and a kerb leads nowhere and is no way.
    for (const q of seen.values()) assert.ok([...q.values()].filter((cells) => cells * STEP * STEP > 2).length <= 1, s.id + ' cuts a passage into ' + JSON.stringify([...q.values()]));
  }
});

onMap('08. 1.8 m of open ground lie before every front', (m) => {
  const layout = planLayout(m.ix), things = [...layout.trees.map((t) => [t.x, t.z, 0.35] as const), ...layout.props.map((p) => [p.x, p.z, 0.3] as const)];
  for (const s of PROP_SITES) {
    const close = things.filter(([x, z]) => Math.hypot(x - s.x, z - s.z) < 8), rings = [...m.file.holes, ...m.wet].filter((h) => closeTo(s, h.ring, 8)).map((h) => h.ring), drive = nearWays(s, m.drive, 8), y0 = m.world.ground(s.x, s.z)!.y;
    ahead(s, MIN_PASSAGE_M, (x, z, far) => {
      const where = s.id + ' at ' + far.toFixed(2) + ' m';
      assert.ok(m.cities.every((c) => c.buildingAt(x, z) === null) && m.world.buildingAt(x, z) === null, where + ' looks at a wall');
      assert.ok(!onSteps(m.ix, x, z, 0) && rings.every((r) => !inRing(x, z, r)), where + ' looks into an opening, water or stairs');
      assert.ok(close.every(([a, b, r]) => Math.hypot(a - x, b - z) > r), where + ' looks at a tree or pole');
      assert.ok(Math.abs(m.world.ground(x, z)!.y - y0) < 0.35, where + ' looks at a step');
      if (s.kind === 'coffee_kiosk') assert.ok(edgeOf(drive, x, z) > 0, where + ' serves the carriageway');
    });
  }
});

onMap('09. every footprint lies on one level at the height that the city really draws, with and without the raised pavement of 참살이길', (m) => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  for (const s of PROP_SITES) for (const ix of m.cities) {
    let [low, high] = [Infinity, -Infinity];
    for (const [x, z] of plan(s)) {
      const d = drawnAt(m, ix, x, z);
      assert.ok(d, s.id + ' stands where nothing is drawn');
      const lift = d.y - m.world.ground(x, z)!.y;
      [low, high] = [Math.min(low, lift), Math.max(high, lift)];
      assert.ok(PAVED.has(d.material) || (d.material === 'grass' && s.kind === 'stone_lantern'), s.id + ' stands on ' + d.material);
      if (s.lift > 0) assert.ok(ix.onSidewalk(x, z), s.id + ' reaches over the pavement');
    }
    assert.ok(high - low <= 0.012, s.id + ' stands across an edge of ' + (high - low).toFixed(3) + ' m');
    assert.ok(Math.abs((low + high) / 2 - s.lift) <= 0.006, s.id + ' is lifted ' + s.lift + ' m, the ground is drawn at ' + low.toFixed(3) + ' to ' + high.toFixed(3));
  }
  assert.ok(PROP_SITES.some((s) => s.lift === PAVEMENT_LIFT_M), 'one of them stands on a raised pavement');
});

onMap('10. every base lies on the drawn slope without a gap, and no body leans by more than two degrees or is sheared', (m) => {
  const p = new Vector3(), x = new Vector3(), y = new Vector3(), z = new Vector3();
  let most = 0;
  for (const s of PROP_SITES) {
    const body = seat(m.world, s)!, { width: w, depth: d } = PROPS[s.kind];
    body.extractBasis(x, y, z);
    for (const a of [x, y, z]) assert.ok(Math.abs(a.length() - 1) < 1e-9, s.id);
    assert.ok(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(z.dot(x)) < 1e-9 && body.determinant() > 0.999, s.id + ' is sheared or mirrored');
    assert.ok(Math.abs(Math.sin(Math.atan2(z.x, z.z) - s.yaw)) < 1e-9 && Math.cos(Math.atan2(z.x, z.z) - s.yaw) > 0, s.id + ' looks elsewhere');
    assert.ok(Math.hypot(y.x, y.z) / y.y <= MAX_SLOPE, s.id + ' leans by ' + ((Math.acos(y.y) * 180) / Math.PI).toFixed(2) + ' degrees');
    for (let i = 0; i <= 20; i++) for (let k = 0; k <= 20; k++) {
      p.set(w * (i / 20 - 0.5), 0, d * (k / 20 - 0.5)).applyMatrix4(body);
      const gap = p.y - drawnAt(m, m.ix, p.x, p.z)!.y;
      most = Math.max(most, Math.abs(gap));
      assert.ok(Math.abs(gap) <= MAX_GAP_M, s.id + ' is ' + gap.toFixed(3) + ' m off its ground');
    }
  }
  assert.ok(Math.atan(MAX_SLOPE) * 180 / Math.PI <= 2.01 && most > 0);
});

// ---- the neighbours

const keepBox = (what: string, q: { x: number; z: number; yaw: number }, halfW: number, halfD: number, clear = MIN_PROP_CLEARANCE_M): number => {
  if (near(q.x, q.z, 12).length) eachOnBox(q, halfW, halfD, (x, z) => { for (const s of near(x, z, 8)) assert.ok(toBody(s, x, z) >= clear, s.id + ' and ' + what + ': ' + toBody(s, x, z).toFixed(2) + ' m'); });
  return near(q.x, q.z, 25).length;
};

onMap('11. trees, lamps, poles, signs, bins, benches, racks, beds and stops of the city stay clear', ({ world, file, cities }) => {
  const seen = { tree: 0, prop: 0, furniture: 0 };
  const keep = (what: string, x: number, z: number, radius: number): number => { for (const s of near(x, z, 6)) assert.ok(toBody(s, x, z) - radius >= MIN_PROP_CLEARANCE_M, s.id + ' and ' + what + ': ' + (toBody(s, x, z) - radius).toFixed(2) + ' m'); return near(x, z, 12).length; };
  for (const ix of cities) {
    for (const keepOff of [[], [...CHAMSARI_STANDS, ...HERO_STANDS].map((q) => [q.x, q.z] as const)]) {
      const layout = planLayout(ix, keepOff);
      for (const t of layout.trees) seen.tree += keep(t.name, t.x, t.z, 0.35);
      for (const p of layout.props) seen.prop += keep(p.kind, p.x, p.z, p.kind === 'pole' || p.kind === 'bollard' ? 0.2 : 0.45);
    }
    for (const key of new Set(PROP_SITES.flatMap((s) => [-14, 0, 14].flatMap((a) => [-14, 0, 14].map((b) => chunkOf(s.x + a, s.z + b)))))) {
      for (const p of furnitureOf(ix, key)) { seen.furniture += keepBox(p.kind, p, EXTENT[p.kind][0], EXTENT[p.kind][1]); }
      for (const t of treesOf(ix, key)) seen.tree += keep('tree', t.x, t.z, 0.35);
      for (const q of signalsOf(ix, key)) keep('signal', q.x, q.z, 0.3);
      for (const q of shrubsOf(ix, key)) keep('shrub', q[0], q[2], 0.4);
      for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.25) for (const w of [BED_GAP, BED_GAP + BED_DEPTH]) keep('bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, 0);
    }
    for (const p of campusLamps(ix)) keep('campus lamp', p.x, p.z, 0.2);
    for (const r of ix.data.roads) for (const p of polesOf(ix, r)) keep('pole', p.x, p.z, 0.2);
  }
  for (const p of world.points) if (p.kind !== 'crossing') keep(p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' || p.kind === 'subway_entrance' ? 2 : 0.35);
  for (const f of surveyed) { for (const q of f.items) if (!/^(road|streetBanner)/.test(q.kind)) keep(q.kind, q.x, q.z, 0.4); for (const q of f.shops) if (q.floor === 0) keep(q.id, q.position[0], q.position[1], q.width / 2); }
  assert.ok(file.points.length > 100 && seen.tree > 0 && seen.prop > 5 && seen.furniture > 5, JSON.stringify(seen));
});

onMap('12. placements of the districts, the parked cars, the signature props, the stalls, the shelters, the stations and the exits stay clear', () => {
  let met = 0;
  assert.deepEqual([KU_SITES.length, FLEET_SITES.length, SHELTER_SITES.length, BIKE_STATIONS.length, EXIT_SITES.length, STALL_SITES.length, PATIO_SITES.length, FAIR_SITES.length, CLOCK_SITES.length, VIEW_SITES.length, BOARD_SITES.length, BUSKING_SITES.length, HISTORY_SITES.length, CAT_SITES.length], [14, 11, 6, 6, 10, 5, 10, 6, 4, 5, 8, 3, 6, 5]);
  for (const q of KU_SITES) met += keepBox(q.id, q, KU_PROPS[q.kind].width / 2, KU_PROPS[q.kind].depth / 2, MIN_PASSAGE_M);
  for (const q of FLEET_SITES) met += keepBox(q.id, q, VEHICLES[q.kind].width / 2, VEHICLES[q.kind].length / 2, MIN_PASSAGE_M);
  for (const q of STALL_SITES) met += keepBox(q.id, q, q.halfW, q.halfD, MIN_PASSAGE_M);
  for (const q of FAIR_SITES) met += keepBox('tent ' + q.id, q, FAIR_W, FAIR_D, MIN_PASSAGE_M);
  for (const q of BUSKING_SITES) met += keepBox('stage ' + q.id, q, STAGE_W, STAGE_D, MIN_PASSAGE_M);
  for (const q of CAT_SITES) met += keepBox('cats ' + q.id, q, CAT_W, CAT_D, MIN_PASSAGE_M);
  for (const q of HISTORY_SITES) met += keepBox('panel ' + q.id, q, PANEL_W, PANEL_D, MIN_PASSAGE_M);
  for (const q of BIKE_STATIONS) met += keepBox('station ' + q.id, q, STATION_W, STATION_D, MIN_PASSAGE_M);
  for (const q of PATIO_SITES) met += keepBox(q.id, q, PATIO_W, PATIO_D, MIN_PASSAGE_M);
  for (const q of SHELTER_SITES) met += keepBox(q.id, q, 1.9, 0.95, MIN_PASSAGE_M);
  for (const q of ALLEY_SITES) { const { halfW, halfD } = ALLEY_EXTENTS[q.kind]; met += keepBox(q.id, q, halfW, halfD); }
  for (const e of EXIT_SITES) for (const s of PROP_SITES) { assert.ok(toBody(s, e.stairs.x, e.stairs.z) >= 4, s.id + ' stands before ' + e.id); for (const q of [e.pole, ...e.bollards]) assert.ok(toBody(s, q.x, q.z) >= MIN_PASSAGE_M, s.id + ' stands at ' + e.id); }
  for (const q of FRONT_STANDS) { const { min, max, mount } = FRONT_KINDS[q.model]; if (mount === 'ground' || q.lift + min[1] < 2.6) met += keepBox(q.id, { ...q, yaw: q.turn }, Math.max(-min[0], max[0]), Math.max(-min[2], max[2])); }
  for (const q of CHAMSARI_STANDS) { const [w, d] = sizeOf(q.model); met += keepBox(q.id, { ...q, yaw: q.turn }, w, d); }
  for (const q of HERO_STANDS) met += keepBox(q.id, { ...q, yaw: q.turn }, 1.2, 0.8);
  for (const q of HOSPITAL_PROPS) { const { foot } = HOSPITAL_KINDS[q.kind]!; met += keepBox(q.kind, q, foot[0]!, foot[1]!); }
  for (const q of beophu.STANDS) { const [a, b, c, d] = beophu.boxOf(q); met += keepBox(q.id, { x: q.x, z: q.z, yaw: q.turn }, Math.max(-a, b), Math.max(-c, d)); }
  // The streets have phone booths of anam_front_district already.
  const booths = FRONT_STANDS.filter((q) => q.model === 'phone_booth');
  assert.ok(booths.length >= 3);
  for (const s of PAYPHONE_SITES) for (const q of booths) assert.ok(Math.hypot(q.x - s.x, q.z - s.z) > 50, s.id + ' and ' + q.id);
  assert.ok(met > 20, met + ' things');
});

onMap('13. nothing that twenty-eight neighbouring modules draw reaches a footprint', async ({ world }) => {
  const modules: readonly (readonly [string, ModuleFactory])[] = [
    ['campus_terraces', campusTerraces], ['campus_boards', campusBoards], ['campus_monuments', campusMonuments], ['campus_flora', campusFlora], ['campus_festival', campusFestival],
    ['landmark_craft', landmarkCraft], ['science_beophu_craft', scienceBeophuCraft], ['water_craft', waterCraft], ['road_craft', roadCraft], ['anam_signage_craft', anamSignageCraft],
    ['world_interactions', worldInteractions], ['anam_food_stalls', anamFoodStalls], ['anam_speed_traps', anamSpeedTraps], ['campus_clocks', campusClocks], ['anam_alley_craft', anamAlleyCraft],
    ['anam_bus_shelters', anamBusShelters], ['campus_viewpoints', campusViewpoints], ['night_campus', nightCampus], ['campus_arch_detail', campusArchDetail],
    ['campus_club_fair', campusClubFair], ['anam_cafe_patios', anamCafePatios], ['campus_bike_stations', campusBikeStations], ['anam_subway_craft', anamSubwayCraft], ['ku_signature_props', kuSignatureProps],
    ['campus_busking', campusBusking], ['campus_history_walk', campusHistoryWalk], ['campus_running_club', campusRunningClub], ['campus_cat_shelters', campusCatShelters],
  ];
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4();
  for (const [name, create] of modules) {
    const h = harness('missing');
    h.camera.position.set(Number.NaN, 20, Number.NaN);
    const mod: GameModule = create(h.services);
    await mod.init();
    h.scene.updateMatrixWorld(true);
    let triangles = 0;
    h.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, points = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? points.count); k += 3) {
          corners.forEach((v, j) => v.fromBufferAttribute(points, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          triangles++;
          const [a, b, c] = corners;
          if (!PROP_SITES.some((s) => Math.min(a.x, b.x, c.x) < s.x + 4 && Math.max(a.x, b.x, c.x) > s.x - 4 && Math.min(a.z, b.z, c.z) < s.z + 4 && Math.max(a.z, b.z, c.z) > s.z - 4)) continue;
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.2));
          for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
            const w = n - u - v, x = (a.x * u + b.x * v + c.x * w) / n, z = (a.z * u + b.z * v + c.z * w) / n, over = (a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z);
            // Garlands hang above. Paint lies flat, but nothing may cover the crossings and lines of road_craft either.
            if (over > 2.75 || (over < 0.06 && name !== 'road_craft')) continue;
            for (const s of near(x, z, 6)) assert.ok(toBody(s, x, z) >= MIN_PROP_CLEARANCE_M, s.id + ' and ' + o.name + ' of ' + name + ': ' + toBody(s, x, z).toFixed(2) + ' m');
          }
        }
      }
    });
    // The models of ku_signature_props are not here, test 12 knows their boxes.
    if (name !== 'ku_signature_props') assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose?.();
  }
});

onMap('14. places that answer E stay 3 m away, and the people and things of public/content 1.8 m', () => {
  const spots: { id: string; x: number; z: number }[] = [
    ...allInteractionPoints().map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...[...JOB_SPOTS, ...PRESS_SITES].map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })),
    ...SPORT_SPOTS.map((q) => ({ id: q.title, x: q.at[0], z: q.at[1] })), ...TIGER_BADGES.map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...SPEED_TRAPS.map((q) => ({ id: q.id, x: q.pole[0], z: q.pole[1] })),
    ...QUIZ_SPOTS.map((q) => ({ id: 'quiz ' + q.id, x: q.at[0], z: q.at[1] })), ...SHUTTLE_STOPS.map((q) => ({ id: 'shuttle ' + q.id, x: q.at[0], z: q.at[1] })), ...VIEW_SITES.map((q) => ({ id: 'view ' + q.id, x: q.x, z: q.z })),
    ...BOARD_SITES.map((q) => ({ id: 'board ' + q.id, x: q.x, z: q.z })), ...STALL_SITES.map((q) => ({ id: 'stall ' + q.id, x: q.x, z: q.z })), ...FAIR_SITES.map((q) => ({ id: 'tent ' + q.id, x: q.x, z: q.z })), ...allHabitatSpots().map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...CLOCK_SITES.map((q) => ({ id: 'clock ' + q.id, x: q.x, z: q.z })),
    ...BUSKING_SITES.map((q) => ({ id: 'stage ' + q.id, x: q.x, z: q.z })), ...HISTORY_SITES.map((q) => ({ id: 'panel ' + q.id, x: q.x, z: q.z })),
    ...CAT_SITES.map((q) => ({ id: 'cats ' + q.id, x: q.x, z: q.z })), ...[...PICKUP_HUBS, ...DROP_SPOTS].map((q) => ({ id: 'delivery ' + q.id, x: q.at[0], z: q.at[1] })),
    ...COURSES.flatMap((c) => [c.start, ...c.checkpoints.map((q) => q.at)].map(([x, z], i) => ({ id: 'run ' + c.id + ' ' + i, x, z }))), { id: 'cheer', x: CHEER_SPOT[0], z: CHEER_SPOT[1] },
  ];
  assert.ok(spots.length > 80, spots.length + ' spots');
  for (const q of spots) for (const s of PROP_SITES) assert.ok(toBody(s, q.x, q.z) >= MIN_SPOT_CLEARANCE_M, s.id + ' is ' + toBody(s, q.x, q.z).toFixed(2) + ' m from ' + q.id);
  for (const d of DOG_SPECS) for (const q of [d.home, ...d.patrol]) for (const s of near(q[0], q[1], 8)) assert.ok(toBody(s, q[0], q[1]) >= 1.2, s.id + ' stands in the way of ' + d.id);
  for (const q of UMBRELLA_STAND_SITES) for (const s of near(q.x, q.z, 8)) assert.ok(toBody(s, q.x, q.z) >= 1.2, s.id + ' stands at ' + q.id);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? walk(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  let points = 0;
  const check = (id: string, x: number, z: number): void => {
    points++;
    // Things to use have fixed places in these files; the rest are marks of missions that people pass.
    const clear = /^(map|ku_activities|activities)\.json/.test(id) && !/litter|rides|speedTraps/.test(id) ? MIN_SPOT_CLEARANCE_M : MIN_PASSAGE_M;
    for (const s of near(x, z, 8)) assert.ok(toBody(s, x, z) >= clear, s.id + ' is ' + toBody(s, x, z).toFixed(2) + ' m from ' + id);
  };
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) check(id, q.x, q.z);
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) check(id, o[0] as number, o[o.length - 1] as number);
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  assert.ok(points > 2000, points + ' points');
});

onMap('15. buses pass every prop, props keep 4 m between each other, and lanterns 8 m from every lantern, monument and signpost of campus_monuments', ({ world }) => {
  const routes = buildTransitRoutes(world);
  assert.equal(routes.length, 3);
  for (const r of routes) {
    for (const p of r.points) for (const s of near(p.x, p.z, 8)) assert.ok(toBody(s, p.x, p.z) >= 1.25 + 0.5, s.id + ' stands in the way of ' + r.spec.label);
    for (const q of r.stops) for (const s of PROP_SITES) assert.ok(toBody(s, q.x, q.z) >= 4, s.id + ' stands at the stop ' + q.name);
  }
  assert.ok(MIN_OWN_CLEARANCE_M >= 4);
  for (const a of PROP_SITES) for (const b of PROP_SITES) if (a !== b) {
    for (const [x, z] of plan(b)) assert.ok(toBody(a, x, z) >= MIN_OWN_CLEARANCE_M, a.id + ' and ' + b.id);
    if (a.kind === 'stone_lantern' && b.kind === 'stone_lantern') assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 5, a.id + ' and ' + b.id);
  }
  assert.equal(STONE_LANTERN_SITES.length, 16);
  assert.ok(MIN_MONUMENT_CLEARANCE_M >= 8);
  for (const q of allCampusMonumentSites()) for (const s of PROP_SITES) eachOnBox(q, q.halfW, q.halfD, (x, z) => { assert.ok(toBody(s, x, z) >= (s.kind === 'stone_lantern' ? MIN_MONUMENT_CLEARANCE_M : MIN_PASSAGE_M), s.id + ' and ' + q.id); });
});

onMap('16. the gates of the campus stay clear', () => {
  // The box around the long wall beside 안암로 also holds the ground before and behind it.
  const gates = GATE_SITES.filter((g) => g.id !== 'anam_wall');
  assert.equal(gates.length, GATE_SITES.length - 1);
  for (const g of gates) {
    const [x0, x1, z0, z1] = g.footprint as [number, number, number, number], frame = { x: g.origin[0]!, z: g.origin[2]!, yaw: g.yaw }, ring = [at(frame, x0, z0), at(frame, x1, z0), at(frame, x1, z1), at(frame, x0, z1)];
    for (const s of PROP_SITES) for (const [x, z] of plan(s, 0.2)) assert.ok(ringDistance(x, z, ring) >= MIN_PROP_CLEARANCE_M, s.id + ' stands in ' + g.id);
  }
});

// ---- the module

test('17. the module starts once, at the origin, and does not wait for its files', async () => {
  const h = harness('ok', true), mod = createModule(h.services) as AnamV4PropsB2Module;
  assert.equal(mod.name, 'anam_v4_props_b2');
  await mod.init();
  await mod.init();
  const roots = h.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual(roots[0]!.position.toArray(), [0, 0, 0]);
  assert.equal(roots[0]!.children.length, 0, 'nothing stands in for a model on its way');
  assert.deepEqual(mod.system!.stats().load, all('loading'));
  h.settle();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 19);
  mod.dispose();
});

test('18. each file is loaded once and cloned for its spots, which share geometry and material, and no stand-in is left', async () => {
  const h = harness(), mod = await started(h);
  await mod.system!.load();
  assert.deepEqual([...h.loads].sort(), [...ASSETS].sort());
  const placed = mod.system!.placements(), hull = (id: string): Mesh => placed.get(id)!.getObjectByName('hull') as Mesh;
  assert.deepEqual([...placed.keys()].sort(), PROP_SITES.map((s) => s.id).sort());
  for (const kind of PROP_KINDS) {
    const list = PROP_SITES.filter((s) => s.kind === kind);
    assert.equal(new Set(list.map((s) => hull(s.id))).size, list.length);
    assert.equal(new Set(list.map((s) => hull(s.id).geometry)).size, 1);
    assert.equal(new Set(list.map((s) => hull(s.id).material)).size, 1);
    assert.equal(h.models[kind].scene.parent, null, 'the loaded model itself stays out of the scene');
  }
  assert.equal(mod.system!.stats().fallbacks, 0);
  h.scene.traverse((o) => { assert.doesNotMatch(o.name, /fallback/); });
  mod.dispose();
});

test('19. models stand at their spots at full size with the front ahead, and nothing moves any more', async () => {
  const h = harness(), mod = await started(h), p = new Vector3();
  h.scene.updateMatrixWorld(true);
  for (const s of PROP_SITES) {
    const o = mod.system!.placements().get(s.id)!, want = seat(anyWorld, s)!, back = o.matrixWorld.clone().invert(), size = new Box3();
    assert.ok(o.matrixWorld.elements.every((v, i) => Math.abs(v - want.elements[i]!) < 1e-9), s.id);
    o.traverse((q) => {
      assert.equal(q.matrixAutoUpdate, false, s.id);
      if (!(q instanceof Mesh)) return;
      const points = (q.geometry as BufferGeometry).getAttribute('position');
      for (let i = 0; i < points.count; i++) size.expandByPoint(p.fromBufferAttribute(points, i).applyMatrix4(q.matrixWorld).applyMatrix4(back));
    });
    const { width, height, depth } = PROPS[s.kind], got = size.getSize(new Vector3());
    assert.ok(Math.abs(size.min.y) < 1e-6 && Math.abs(got.x - width) < 1e-6 && Math.abs(got.y - height) < 1e-6 && Math.abs(got.z - depth) < 1e-6, s.id + ' has another size');
    o.getObjectByName('front')!.getWorldPosition(p);
    assert.ok((p.x - s.x) * Math.sin(s.yaw) + (p.z - s.z) * Math.cos(s.yaw) > depth / 2 - 0.1, s.id + ' looks elsewhere');
  }
  mod.dispose();
});

test('20. without the files nothing is asked for, and simple shapes of the size of the models stand at all nineteen spots', async () => {
  const h = harness('missing'), mod = await started(h);
  assert.deepEqual(h.loads, []);
  const { load, placed, fallbacks } = mod.system!.stats();
  assert.deepEqual([load, placed, fallbacks], [all('fallback'), 19, 19]);
  const shapes = new Set<BufferGeometry>(), materials = new Set<unknown>();
  h.scene.traverse((o) => { if (o instanceof Mesh) { shapes.add(o.geometry as BufferGeometry); materials.add(o.material); assert.match(o.name, /fallback/); } });
  assert.deepEqual([shapes.size, materials.size], [5, 5], 'one shape for each kind and the windows of the lantern');
  for (const kind of PROP_KINDS) {
    const g = buildFallback(kind), { width, height, depth } = PROPS[kind];
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    assert.ok(Math.abs(min.y) < 1e-6 && Math.abs(max.y - height) < 1e-6, kind + ' is ' + max.y + ' m high');
    for (const [a, b] of [[max.x, width / 2], [-min.x, width / 2], [max.z, depth / 2], [-min.z, depth / 2]] as const) assert.ok(a <= b + 1e-6 && a > b - 0.06, kind + ' reaches ' + a + ' m, the model ' + b);
    assert.ok([...(g.getAttribute('position').array as Float32Array), ...(g.getAttribute('color').array as Float32Array)].every(Number.isFinite));
    assert.ok(g.index!.count / 3 <= 300, kind + ' has ' + g.index!.count / 3 + ' triangles');
    g.dispose();
  }
  mod.dispose();
  assert.deepEqual(h.releases, []);
  assert.equal(h.scene.children.length, 0);
  // Tests of other modules start the game without an asset port.
  const bare = new V4PropsSystem({ scene: new Scene(), world: anyWorld });
  await bare.load(); bare.update();
  assert.equal(bare.stats().placed, 19);
  bare.dispose();
});

test('21. a file that fails or holds no mesh gets its stand-in, the other models stand, and no rejection escapes', async () => {
  const noise: unknown[] = [], heard = (e: unknown): void => { noise.push(e); };
  process.on('unhandledRejection', heard);
  for (const bad of ['broken', 'empty'] as const) {
    const h = harness({ payphone_booth: bad }), mod = await started(h), { load, placed, fallbacks } = mod.system!.stats();
    assert.deepEqual([load, placed, fallbacks], [{ ...all('ready'), payphone_booth: 'fallback' }, 19, 4]);
    const meshes = (id: string): string[] => { const out: string[] = []; mod.system!.placements().get(id)!.traverse((o) => { if (o instanceof Mesh) out.push(o.name); }); return out; };
    assert.deepEqual(meshes('payphone_booth_01'), [MODULE_NAME + '.fallback.payphone_booth']);
    assert.deepEqual(meshes('coffee_kiosk_01'), ['hull', 'front']);
    mod.dispose();
    // The asset port drops a failed request itself. An empty file is given back once.
    assert.deepEqual([...h.releases].sort(), ASSETS.filter((id) => bad === 'empty' || id !== PROPS.payphone_booth.asset).sort());
  }
  await new Promise((r) => { setTimeout(r, 10); });
  process.off('unhandledRejection', heard);
  assert.deepEqual(noise, []);
});

test('22. no shadow is cast, shadows are received, no lamp is left, and physics, keys and HUD are never touched', async () => {
  for (const outcome of ['ok', 'missing'] as const) {
    const h = harness(outcome), touched: string[] = [];
    const spy = (port: string): unknown => new Proxy({}, { get: (_t, name) => { touched.push(port + '.' + String(name)); return () => undefined; }, set: (_t, name) => { touched.push(port + '.' + String(name)); return true; } });
    Object.assign(h.services, { hud: spy('hud'), input: spy('input'), events: spy('events'), save: spy('save') });
    const mod = await started(h);
    let meshes = 0;
    h.scene.traverse((o) => {
      assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
      assert.equal(o.castShadow, false, o.name);
      if (o instanceof Mesh) { meshes++; assert.equal(o.receiveShadow, true, o.name); }
    });
    assert.equal(meshes, outcome === 'ok' ? 2 * 19 : 19 + LANTERN_SITES.length);
    mod.frame!.stream!(FRAME); mod.reset!(1);
    const s = mod.system!.stats();
    assert.deepEqual([s.pointLightCount, s.colliderCount], [0, 0]);
    mod.dispose();
    assert.deepEqual([...h.physicsCalls, ...touched], []);
  }
});

test('23. everything is visible after loading and while the camera has no place, so the detail warmup meets all four kinds', async () => {
  const h = harness();
  h.camera.position.set(5000, 20, 5000);
  const mod = await started(h), sys = mod.system!;
  assert.equal(sys.stats().visible, 19, 'before the first frame');
  mod.frame!.stream!(FRAME);
  assert.equal(sys.stats().visible, 0, 'out of reach');
  for (const bad of [Number.NaN, Infinity]) {
    h.camera.position.set(5000, 20, 5000); mod.frame!.stream!(FRAME);
    h.camera.position.x = bad; mod.frame!.stream!(FRAME);
    assert.equal(sys.stats().visible, 19, String(bad));
  }
  mod.dispose();
  // The parent names this group in src/render/detail_warmup.ts. Once it does, name and place must fit.
  if (text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) { const q = new Group(); q.name = MODULE_NAME; assert.ok(isDeferredDetailRoot(q)); }
});

test('24. a prop is drawn within 130 m on the ground plane, at any height', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const h = harness(), mod = await started(h), sys = mod.system!, shown = (): string[] => [...sys.placements()].filter(([, o]) => o.visible).map(([id]) => id).sort();
  for (const s of PROP_SITES) for (const [d, on] of [[129.9, true], [130.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    assert.equal(sys.placements().get(s.id)!.visible, on, s.id + ' at ' + d);
    assert.deepEqual(shown(), PROP_SITES.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 130).map((q) => q.id).sort());
  }
  mod.dispose();
});

test('25. the windows of a stand-in lantern are dark by day and warm at night', async () => {
  const h = harness('missing'), mod = await started(h), pane = h.scene.getObjectByName(MODULE_NAME + '.fallback.windows') as Mesh, paint = pane.material as MeshStandardMaterial;
  for (const [night, glow] of [[0, 0], [0.5, WINDOW_GLOW / 2], [1, WINDOW_GLOW], [Number.NaN, 0]] as const) { h.environment.night = night; mod.frame!.stream!(FRAME); assert.equal(paint.emissiveIntensity, glow, 'night ' + night); }
  assert.ok(paint.emissive.r > paint.emissive.b);
  mod.dispose();
});

test('26. a frame allocates nothing', async () => {
  const body = /\n  update\(\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/anam_v4_props_b2/system.ts'))![1]!;
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|\[\s*\.\.\.|for \(const/);
  for (const outcome of ['ok', 'missing'] as const) {
    const h = harness(outcome), mod = await started(h), { stream } = mod.frame!;
    const run = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) stream!(FRAME); return process.memoryUsage().heapUsed - from; };
    run(50_000);
    // One small object per frame would come to more than 3 MB.
    const grown = Math.min(run(200_000), run(200_000), run(200_000));
    assert.ok(grown < 1_000_000, grown + ' bytes');
    mod.dispose();
  }
});

test('27. dispose() releases the files, frees every shared resource once and may be repeated', async () => {
  const h = harness(), mod = await started(h), sys = mod.system!;
  mod.dispose(); mod.dispose(); sys.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed && sys.stats().placed === 0);
  mod.frame!.stream!(FRAME); mod.reset!(1); sys.update();
  await mod.init();
  await mod.system!.load();
  assert.equal(mod.system!.stats().placed, 19, 'the module can start again');
  mod.dispose();
  // Stand-ins are freed as well.
  const bare = harness('missing'), other = await started(bare), counts = new Map<unknown, number>();
  bare.scene.traverse((o) => { if (o instanceof Mesh) for (const r of [o.geometry as BufferGeometry, o.material as MeshStandardMaterial]) if (!counts.has(r)) { counts.set(r, 0); r.addEventListener('dispose', () => { counts.set(r, counts.get(r)! + 1); }); } });
  other.dispose();
  assert.deepEqual([...counts.values()], Array.from({ length: 10 }, () => 1));
});

test('28. a file that arrives after dispose() is freed, released once and never shown, also when the module has started again', async () => {
  const h = harness('ok', true), mod = createAnamV4PropsB2(h.services);
  await mod.init();
  const sys = mod.system!, pending = sys.load();
  mod.dispose();
  assert.deepEqual([...h.releases].sort(), [...ASSETS].sort());
  h.settle();
  await pending;
  assert.equal(h.releases.length, 4);
  for (const k of PROP_KINDS) assert.deepEqual(h.models[k].shared.map((c) => c.dispose), [1, 1, 1, 1, 1], k);
  assert.deepEqual([sys.stats().placed, h.scene.children.length], [0, 0]);
  // A request that fails after dispose() brings no stand-in either.
  const late = harness('broken', true), gone = createAnamV4PropsB2(late.services);
  await gone.init();
  const old = gone.system!, waiting = old.load();
  gone.dispose();
  await gone.init();
  late.settle();
  await waiting;
  await gone.system!.load();
  assert.deepEqual([old.stats().placed, gone.system!.stats().fallbacks, late.scene.children.length], [0, 19, 1]);
  gone.dispose();
});

test('29. missing ground and broken numbers leave a spot out', async () => {
  const s = PROP_SITES[0]!, ground = (y: number | null): WorldQuery => ({ ...anyWorld, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }) }) as unknown as WorldQuery;
  for (const y of [null, Number.NaN, Infinity]) {
    assert.equal(seat(ground(y), s), null);
    const mod = await started(harness('ok', false, ground(y)));
    assert.equal(mod.system!.stats().placed, 0);
    mod.dispose();
  }
  for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }, { lift: Number.NaN }]) assert.equal(seat(anyWorld, { ...s, ...bad }), null);
  assert.deepEqual(new Vector3().setFromMatrixPosition(seat(ground(12), { ...s, lift: 0.13 })!).toArray(), [s.x, 12.13, s.z]);
});

test('30. the wiring adds one import and one entry behind kuSignatureProps and before ui, and nothing else', () => {
  const rel = 'patches/w20_anam_v4_props_b2_wiring.patch', line = "import { createModule as anamV4PropsB2 } from '../places/anam_v4_props_b2/module.ts';", patch = text(rel), lines = patch.split('\n');
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((q) => q[1]), ['src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace(' kuSignatureProps, ui,', ' kuSignatureProps, anamV4PropsB2, ui,'));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('anamV4PropsB2')) { assert.ok(modules.includes(line)); assert.match(modules, / kuSignatureProps, (?:\w+, )*anamV4PropsB2, (?:\w+, )*ui,/); }
  else execFileSync('git', ['apply', '--check', rel], { cwd: ROOT, stdio: 'pipe' });
});
