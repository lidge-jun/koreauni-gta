/**
 * GameModule 'ku_campus_pavilions' on the real map with its neighbours: where the six pavilions stand, how they are built, what they cost, their
 * lights, clean-up and the wiring. Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { InstancedMesh, Matrix4, Mesh, MeshStandardNodeMaterial, PerspectiveCamera, Ray, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/types.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround as buildCityGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, doorways, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import { TREES } from '../../src/city/props/trees.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { TAXI_STOPS } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { ANAM_12_LANDMARKS } from '../../src/gameplay/photo_challenge/catalog.ts';
import { BOARDS } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { SHELTER_SITES as BUS_SHELTERS } from '../../src/places/anam_bus_shelters/sites.ts';
import { PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { FLEET_SITES } from '../../src/places/anam_parked_fleet/sites.ts';
import { PROP_SITES as V4_SITES } from '../../src/places/anam_v4_props_b2/sites.ts';
import { STANDS as BEOPHU_STANDS } from '../../src/places/beophu_district/sites.ts';
import { SCULPTURE_SITES } from '../../src/places/campus_art_sculptures/sites.ts';
import { CARPET_SITES } from '../../src/places/campus_autumn_carpet/sites.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { BUSKING_SITES } from '../../src/places/campus_busking/sites.ts';
import { SHELTER_SITES as CAT_SHELTERS } from '../../src/places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_SITES } from '../../src/places/campus_club_fair/sites.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { SITES as GATE_SITES } from '../../src/places/campus_gates/sites.ts';
import { HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { PILLAR_SITES } from '../../src/places/campus_poster_pillars/sites.ts';
import { PROP_SITES as SPORTS_SITES } from '../../src/places/campus_sports_craft/sites.ts';
import { TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { GROUND, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import {
  ATLAS_H, ATLAS_W, BEAM, BENCH, buildPavilion, CampusPavilionsSystem, CELL_H, CELL_W, createKuCampusPavilions, CULL_DISTANCE_M, DRAW_ORDER, FLOOR_M, groundShift, HALF_D_M, HALF_W_M, HEIGHT_M, LIGHTS_FULL_AT,
  LIGHTS_ON_AT, lightStrength, lineLight, LINES, MAX_DRAW_CALLS, MAX_FOOT_GAP_M, MAX_RELIEF_M, MIN_CROSSING_CLEARANCE_M, MIN_DOOR_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_KERB_CLEARANCE_M, MIN_NEIGHBOUR_CLEARANCE_M,
  MIN_PATH_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MODULE_NAME, paintPlaques, PAVILION_SITES, PLAQUE, plaqueUv,
  pointOf, POST, SKIRT_M, STEP_M, TABLE,
} from '../../src/places/ku_campus_pavilions/index.ts';
import type { PavilionId, PavilionSite } from '../../src/places/ku_campus_pavilions/index.ts';
import { PROP_SITES as B5_SITES, PROPS as B5_PROPS } from '../../src/places/ku_campus_props_b5/sites.ts';
import { FLAG_SITES } from '../../src/places/ku_ceremonial_flags/sites.ts';
import { MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';
import { PROP_SITES as HERO_PROPS } from '../../src/places/ku_hero_props/sites.ts';
import { PROP_SITES as PLAZA_SITES } from '../../src/places/ku_plaza_props_b4/sites.ts';
import { PROP_SITES as KU_SITES } from '../../src/places/ku_signature_props/sites.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url), root = fileURLToPath(ROOT), OWN = root + 'src/places/ku_campus_pavilions/', PATCH = 'patches/w28_ku_campus_pavilions_wiring.patch';
const city = loadIndex(world);
const SITES = PAVILION_SITES;
type P2 = readonly [x: number, z: number];
type Ring = readonly (readonly number[])[];
type Stand = Pick<PavilionSite, 'x' | 'z' | 'yaw'>;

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
const ringDistance = (x: number, z: number, ring: Ring): number => (inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity));
/** A point in the frame of a pavilion: to the right, and towards the front. */
const local = (s: Stand, x: number, z: number): P2 => { const dx = x - s.x, dz = z - s.z, c = Math.cos(s.yaw), n = Math.sin(s.yaw); return [dx * c - dz * n, dx * n + dz * c]; };
/** From the rectangle of the plinth to a point. The numbers are those of the order, 4.2 m by 3 m. */
const gapTo = (s: Stand, [x, z]: P2): number => { const [u, v] = local(s, x, z); return Math.hypot(Math.max(0, Math.abs(u) - 2.1), Math.max(0, Math.abs(v) - 1.5)); };
/** Points all around the edge of the plinth, 15 cm apart, and some in its middle. */
const plan = (s: Stand): P2[] => {
  const c = Math.cos(s.yaw), n = Math.sin(s.yaw), out: P2[] = [];
  for (let i = -14; i <= 14; i++) for (let k = -10; k <= 10; k++) if (Math.abs(i) === 14 || Math.abs(k) === 10 || (i % 3 === 0 && k % 3 === 0)) { const u = i * 0.15, v = k * 0.15; out.push([s.x + u * c + v * n, s.z - u * n + v * c]); }
  return out;
};
const least = (list: readonly number[]): number => list.reduce((a, b) => Math.min(a, b), Infinity);
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const DRIVE = waysOf(file.roads.filter((r) => r.drive && !r.tunnel)), FOOT = waysOf(file.roads.filter((r) => !r.drive && !r.tunnel));
const STEPS = waysOf(file.roads.filter((r) => r.kind === 'steps')), CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing'));
const WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind)), TAKEN = file.areas.filter((a) => ['pitch', 'track', 'bleachers', 'construction', 'parking', 'parking_space', 'sand', 'fitness_station', 'playground'].includes(a.kind));
const LANES: Way[] = [], WALKS: Way[] = [];
{
  const { nav } = world, node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  for (let e = 0; e < nav.edgeCount; e++) {
    const flags = nav.edgesU[e * 8 + 5]!, q = { a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!) };
    if (flags & NavEdgeFlag.Drive) LANES.push({ ...q, half: nav.edgesF[e * 8 + 3]! });
    if (flags & NavEdgeFlag.Walk) WALKS.push({ ...q, half: 0 });
  }
}
const wayGap = (body: readonly P2[], ways: readonly Way[]): number => {
  const [x, z] = body[0]!;
  // Ways far away do not matter.
  const near = ways.filter((w) => segmentDistance(x, z, w.a, w.b) - w.half < 60);
  return least(body.map((p) => near.reduce((d, w) => Math.min(d, segmentDistance(...p, w.a, w.b) - w.half), Infinity)));
};
const areaGap = (body: readonly P2[], rings: readonly Ring[]): number => least(rings.map((r) => least(body.map((p) => ringDistance(...p, r)))));
const wallGap = (body: readonly P2[]): number => areaGap(body, file.buildings.filter((b) => least(b.ring.map((q) => Math.hypot(q[0]! - body[0]![0], q[1]! - body[0]![1]))) < 150).map((b) => b.ring));
const doorGap = (body: readonly P2[]): number => {
  const [x, z] = body[0]!;
  return least(city.footprints.in(x - 60, z - 60, x + 60, z + 60).flatMap((f) => doorways(city, f).map((d) => { const at = (u: number): P2 => [d.f.x + d.f.rx * u, d.f.z + d.f.rz * u]; return least(body.map((p) => segmentDistance(...p, at(d.u0), at(d.u1)))); })));
};

/** Everything on the map that a plinth at this spot would be in the way of. Empty for a good spot. */
function problems(s: Stand): string[] {
  const out: string[] = [], body = plan(s);
  if (body.some((p) => world.buildingAt(...p) !== null || city.buildingAt(...p) !== null) || wallGap(body) < MIN_WALL_CLEARANCE_M) out.push('at a wall');
  if (doorGap(body) < MIN_DOOR_CLEARANCE_M) out.push('before a door');
  if (wayGap(body, DRIVE) < MIN_ROAD_CLEARANCE_M || wayGap(body, LANES) < MIN_ROAD_CLEARANCE_M || body.some((p) => city.roadEdge(...p) < MIN_ROAD_CLEARANCE_M)) out.push('at the carriageway');
  if (wayGap(body, CROSSINGS) < MIN_CROSSING_CLEARANCE_M) out.push('at a crossing');
  if (wayGap(body, STEPS) < MIN_STAIR_CLEARANCE_M || body.some((p) => onSteps(city, ...p, MIN_STAIR_CLEARANCE_M) || world.ground(...p)?.surface === 'stairs')) out.push('at stairs');
  if (areaGap(body, file.holes.map((h) => h.ring)) < MIN_HOLE_CLEARANCE_M || body.some((p) => city.open(...p))) out.push('at an opening');
  if (areaGap(body, WET.map((a) => a.ring)) < MIN_WATER_CLEARANCE_M || body.some((p) => world.ground(...p)?.surface === 'water')) out.push('at water');
  if (wayGap(body, WALKS) < MIN_WALK_LINE_CLEARANCE_M || wayGap(body, FOOT) < MIN_PATH_CLEARANCE_M) out.push('on a walking line');
  if (areaGap(body, TAKEN.map((a) => a.ring)) < 1) out.push('on a pitch, a building site or in a parking bay');
  const heights = body.map((p) => world.ground(...p)?.y ?? NaN);
  if (!(Math.max(...heights) - Math.min(...heights) <= MAX_RELIEF_M)) out.push('on a slope');
  return out;
}

interface Landmark { id: string; origin: number[]; yaw: number; footprint?: number[]; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ring: number[][] }[] }
/** Buildings and grounds of the landmark modules, as their builds describe them. */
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
  return [...found.values()];
}

// ---- catalogue

test('1. catalogue: six pavilions with ids, names and places of their own, in a frozen list', () => {
  assert.deepEqual(SITES.map((s) => s.id), ['central_east', 'contemplation_hill', 'minju_lawn', 'business_inchon', 'aegineung_hill', 'nokji_garden']);
  assert.deepEqual(SITES.map((s) => s.title), ['석탑뜰 쉼터', '사색의 쉼터', '민주뜰 쉼터', '인촌길 쉼터', '애기능 쉼터', '녹지 쉼터']);
  assert.equal(new Set(SITES.map((s) => s.english)).size, 6);
  assert.deepEqual(SITES.map((s) => s.index), [0, 1, 2, 3, 4, 5]);
  for (const s of SITES) assert.ok(Object.isFrozen(s) && [s.x, s.z, s.yaw].every(Number.isFinite) && Math.abs(s.yaw) <= Math.PI && /^[A-Z][A-Za-z ]+$/.test(s.english) && /^[가-힣 ]+$/.test(s.title), s.id);
  assert.ok(Object.isFrozen(SITES));
  assert.deepEqual([MODULE_NAME, CULL_DISTANCE_M, MAX_DRAW_CALLS, HALF_W_M, HALF_D_M, HEIGHT_M], ['ku_campus_pavilions', 150, 3, 2.1, 1.5, 2.85]);
  // The numbers of the order. A lower limit would make the checks below worthless.
  assert.deepEqual([MIN_WALL_CLEARANCE_M, MIN_DOOR_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_PATH_CLEARANCE_M, MIN_KERB_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_NEIGHBOUR_CLEARANCE_M, MAX_RELIEF_M, MAX_FOOT_GAP_M, SKIRT_M], [2.5, 4.5, 2, 1.8, 1.3, 0.25, 1.8, 4, 0.2, 0.02, 0.2]);
});

test('2. zones: every pavilion stands at the place it is named for', () => {
  const area = (name: string): Ring[] => file.areas.filter((a) => a.name === name).map((a) => a.ring), house = (name: string): Ring[] => file.buildings.filter((b) => b.name === name).map((b) => b.ring);
  const near: Record<PavilionId, readonly [Ring[], number]> = {
    central_east: [house('백주년기념삼성관'), 30], contemplation_hill: [area('사색의동산'), 3], minju_lawn: [[[[...DROP_SPOTS.find((q) => q.id === 'minju_plaza')!.at]]], 75],
    business_inchon: [house('본관'), 25], aegineung_hill: [area('애기능동산'), 0], nokji_garden: [house('고려대학교 의과대학'), 40],
  };
  for (const s of SITES) {
    const [rings, reach] = near[s.id];
    assert.ok(rings.length > 0, 'the map lost ' + s.zone);
    const d = least(rings.map((r) => (r.length > 1 ? ringDistance(s.x, s.z, r) : Math.hypot(s.x - r[0]![0]!, s.z - r[0]![1]!))));
    assert.ok(d <= reach, s.id + ' is ' + d.toFixed(1) + ' m from ' + s.zone);
  }
  // East of the main gate and of the central plaza, and between the business school and the Inchon hall.
  const middle = (name: string): number => { const ring = house(name)[0]!; return ring.reduce((n, p) => n + p[0]!, 0) / ring.length; }, [east, between] = [SITES[0]!, SITES[3]!];
  assert.ok(east.x > middle('고려대학교 정문') + 40);
  assert.ok(between.x > middle('인촌기념관') + 100 && between.x < middle('경영본관') - 100);
});

// ---- places on the real map

type Corner = readonly [number, number, number];
/** Triangles of the ground that the city generator really draws in the chunk of a point. */
const drawnChunks = new Map<string, (readonly [Corner, Corner, Corner])[]>();
function trianglesOf(cx: number, cz: number): (readonly [Corner, Corner, Corner])[] {
  const key = cx + '_' + cz;
  let list = drawnChunks.get(key);
  if (!list) {
    drawnChunks.set(key, (list = []));
    const b = new Builder(chunkOrigin(city, cx, cz), true);
    buildCityGround(city, cx, cz, b, { ...NEAR, edging: true }, { vertices: [], indices: [] });
    buildMarkings(city, key as never, b);
    const g = b.finish(false), [ox, oy, oz] = g.origin;
    for (const p of g.parts) for (let i = 0; i < p.index.length; i += 3) {
      const corner = (k: number): Corner => { const j = p.index[i + k]! * 3; return [p.position[j]! + ox, p.position[j + 1]! + oy, p.position[j + 2]! + oz]; };
      list.push([corner(0), corner(1), corner(2)]);
    }
  }
  return list;
}
/** The cells of the ground are not in line with the chunks, so a point within half a metre of the border may be drawn by the neighbour. */
function drawnY(x: number, z: number): number {
  let best = -Infinity;
  const chunks = new Set([-0.5, 0.5].flatMap((a) => [-0.5, 0.5].map((b) => Math.floor((x + a) / 128) + '_' + Math.floor((z + b) / 128))));
  for (const key of chunks) for (const [a, b, c] of trianglesOf(...(key.split('_').map(Number) as [number, number]))) {
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
    if (Math.min(u, v, 1 - u - v) >= -1e-6) best = Math.max(best, a[1] * u + b[1] * v + c[1] * (1 - u - v));
  }
  for (const g of GROUND) if (g.slot === 'paver' && inRing(x, z, g.ring)) best = Math.max(best, world.terrainHeight(x, z) + g.lift);
  return best;
}
const bench = (extra: object = {}): { scene: Scene; system: CampusPavilionsSystem } => { const scene = new Scene(); return { scene, system: new CampusPavilionsSystem({ scene, world, ...extra } as never) }; };
const meshOf = (v: CampusPavilionsSystem, name: string) => v.meshes.find((m) => m.name === MODULE_NAME + '.' + name)!;

const PART = buildPavilion(), PART_POINTS = PART.position.length / 3;

test('3. ground: solid and open below the whole plinth, and its foot follows the drawn ground within 2 cm at every point and in between', (t) => {
  const { system } = bench(), at = meshOf(system, 'structure').geometry.getAttribute('position');
  assert.equal(at.count, PART_POINTS * 6);
  for (const s of SITES) {
    const seat = system.seats[s.index]!, corners = new Set<string>(), foot: { u: number; v: number; y: number }[] = [];
    for (const p of plan(s)) { const g = world.ground(...p); assert.ok(g && ['grass', 'stone', 'dirt', 'sidewalk'].includes(g.surface) && g.placeId === null, s.id + ' on ' + g?.surface); }
    let worst = 0, deep = Infinity, level = Infinity;
    for (let i = 0; i < PART_POINTS; i++) {
      const [u, h, v] = [PART.position[i * 3]!, PART.position[i * 3 + 1]!, PART.position[i * 3 + 2]!], k = s.index * PART_POINTS + i, [x, y, z] = [at.getX(k), at.getY(k), at.getZ(k)], [wx, wz] = pointOf(s, u, v);
      assert.ok(Math.hypot(x - wx, z - wz) < 1e-3, s.id + ' is out of place');
      // Whatever is above the foot is level.
      if (h >= 0.14) { assert.ok(Math.abs(y - seat.y - h) < 1e-4, s.id + ' leans'); }
      if (Math.abs(u) < HALF_W_M - 1e-6 && Math.abs(v) < HALF_D_M - 1e-6) continue;
      if (h === 0) {
        foot.push({ u, v, y });
        worst = Math.max(worst, Math.abs(y - drawnY(x, z)), Math.abs(y - world.ground(x, z)!.y));
        if (Math.abs(u) > HALF_W_M - 1e-6 && Math.abs(v) > HALF_D_M - 1e-6) corners.add(Math.sign(u) + '_' + Math.sign(v));
      }
      if (h < -0.1) deep = Math.min(deep, drawnY(x, z) - y);
      if (h >= 0.14 && h < STEP_M) level = Math.min(level, y - drawnY(x, z));
    }
    // The straight edge between two neighbouring points of the foot.
    for (const a of foot) for (const b of foot) {
      const long = Math.hypot(a.u - b.u, a.v - b.v);
      if (long < 0.01 || long > 0.18 || (a.u !== b.u && a.v !== b.v)) continue;
      const [x, z] = pointOf(s, (a.u + b.u) / 2, (a.v + b.v) / 2);
      worst = Math.max(worst, Math.abs((a.y + b.y) / 2 - drawnY(x, z)));
    }
    const h = plan(s).map((p) => world.ground(...p)!.y), relief = Math.max(...h) - Math.min(...h);
    t.diagnostic(s.id + ': foot off the drawn ground by ' + (worst * 1000).toFixed(1) + ' mm at most, relief ' + relief.toFixed(3) + ' m, the step ends ' + level.toFixed(3) + ' m above the highest ground');
    assert.ok(foot.length >= 80 && corners.size === 4 && worst <= MAX_FOOT_GAP_M, s.id + ': ' + foot.length + ' points, ' + worst.toFixed(3) + ' m');
    assert.ok(relief <= MAX_RELIEF_M && Math.abs(seat.y - (Math.max(...h) + Math.min(...h)) / 2) < 0.01, s.id + ' is not seated in the middle of its ground');
    assert.ok(deep >= 0.17 && deep <= 0.23, s.id + ' has a skirt of ' + deep.toFixed(3));
    assert.ok(level > 0.03, s.id + ' sinks in: ' + level.toFixed(3));
    // The lawn below the floor stays below it.
    for (const p of plan(s)) assert.ok(drawnY(...p) < seat.y + STEP_M - 0.02, s.id + ': the ground comes through the step');
  }
  // The sheet with shade and light lies on the ground as well. Only its faint rim may pass below the low stone border of a path.
  const pool = meshOf(system, 'glow').geometry, sheet = pool.getAttribute('position'), light = pool.getAttribute('pavPool');
  let below = 0, points = 0;
  for (let i = 0; i < sheet.count; i++) {
    if (light.getZ(i) === 1) continue;
    points++;
    const off = sheet.getY(i) - drawnY(sheet.getX(i), sheet.getZ(i));
    if (off < -0.004 && off > -0.12) { below++; continue; }
    assert.ok(off >= -0.004 && off < 0.03, 'the sheet is ' + off.toFixed(3) + ' m above the ground');
  }
  t.diagnostic(below + ' of ' + points + ' points of the sheet pass below a border');
  assert.ok(points > 1500 && below < points * 0.03, below + ' points below a border');
  system.dispose();
});

/** From the plinth to the nearest kerb or border that the city draws, metres. 9 when there is none within 1.2 m. */
function kerbGap(s: Stand): number {
  let d = 9;
  for (let i = -33; i <= 33; i++) for (let k = -27; k <= 27; k++) {
    const u = i * 0.1, v = k * 0.1, out = Math.hypot(Math.max(0, Math.abs(u) - 2.1), Math.max(0, Math.abs(v) - 1.5));
    if (out >= d) continue;
    const [x, z] = pointOf(s, u, v), g = world.ground(x, z);
    if (!g || Math.abs(drawnY(x, z) - g.y) > 0.012) d = out;
  }
  return d;
}

test('3b. borders: no kerb and no low stone border that the city draws runs into a plinth', (t) => {
  for (const s of SITES) { const d = kerbGap(s); t.diagnostic(s.id + ': ' + (d === 9 ? 'no border within 1.2 m' : d.toFixed(2) + ' m to a border')); assert.ok(d >= MIN_KERB_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from a border'); }
  // A place that every other rule allowed, with a border right through the plinth.
  assert.equal(kerbGap({ x: -681, z: -43.5, yaw: -1.87 }), 0);
});

test('4. off limits: walls, doors, carriageways, crossings, stairs, openings, water, walking lines, pitches and slopes keep their distance', (t) => {
  assert.ok(file.holes.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000 && LANES.length > 1000 && TAKEN.length > 10);
  for (const s of SITES) {
    const body = plan(s), h = body.map((p) => world.ground(...p)!.y);
    t.diagnostic(s.id + ' (' + s.x + ', ' + s.z + '): wall ' + wallGap(body).toFixed(1) + ', door ' + doorGap(body).toFixed(1) + ', carriageway ' + Math.min(wayGap(body, DRIVE), wayGap(body, LANES)).toFixed(1) + ', walking line ' + wayGap(body, WALKS).toFixed(1) + ', footpath ' + wayGap(body, FOOT).toFixed(1) + ' m, relief ' + (Math.max(...h) - Math.min(...h)).toFixed(3));
    assert.deepEqual(problems(s), [], s.id);
    // People see it from the path.
    assert.ok(wayGap(body, WALKS) <= 12, s.id + ' is out of the way');
    for (const q of SITES) if (q !== s) assert.ok(Math.hypot(q.x - s.x, q.z - s.z) > 100, s.id + ' and ' + q.id + ' share a place');
  }
});

test('5. the checks notice a bad spot, whichever rule it breaks', () => {
  const middle = (w: Way): Stand => ({ x: (w.a[0] + w.b[0]) / 2, z: (w.a[1] + w.b[1]) / 2, yaw: 0.4 }), first = (r: Ring): Stand => ({ x: r[0]![0]!, z: r[0]![1]!, yaw: 0.4 }), long = (w: Way): boolean => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) > 5;
  const bad: [string, Stand][] = [
    ['at a wall', first(file.buildings[0]!.ring)], ['at the carriageway', middle(DRIVE[0]!)], ['at a crossing', middle(CROSSINGS[0]!)], ['at stairs', middle(STEPS[0]!)], ['at an opening', { x: -60, z: -45, yaw: 0 }],
    ['at water', first(WET[0]!.ring)], ['on a walking line', middle(WALKS.find(long)!)], ['on a pitch, a building site or in a parking bay', first(TAKEN[0]!.ring)],
  ];
  for (const [why, s] of bad) assert.ok(problems(s).includes(why), why + ': ' + problems(s));
  const f = city.footprints.in(-300, -300, 0, 0).find((q) => doorways(city, q).length > 0)!, d = doorways(city, f)[0]!, u = (d.u0 + d.u1) / 2;
  assert.ok(problems({ x: d.f.x + d.f.rx * u + d.f.nx * 4, z: d.f.z + d.f.rz * u + d.f.nz * 4, yaw: 0 }).includes('before a door'));
  // Just outside and just inside the distance to a wall.
  const s = SITES[3]!, wall = wallGap(plan(s));
  let hit = 0;
  for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8, q = { x: s.x + Math.sin(a) * (wall - 1), z: s.z + Math.cos(a) * (wall - 1), yaw: s.yaw }; if (problems(q).includes('at a wall')) hit++; }
  assert.ok(hit > 0, 'one of the ways leads to the wall');
  let steep = 0;
  for (let i = 0; i < 400; i++) if (problems({ x: -300 + (i % 20) * 30, z: -400 + Math.floor(i / 20) * 40, yaw: 0 }).includes('on a slope')) steep++;
  assert.ok(steep > 20);
});

test('6. landmarks: clear of their models, doors and outdoor floors, central_plaza, main_gate and main_hall among them', async () => {
  const all = await landmarks();
  let doors = 0, floors = 0;
  for (const id of ['central_plaza', 'main_gate', 'main_hall', 'central_library', 'lg_posco', 'business_main', 'science_library', 'science_plaza', 'college', 'student_union']) assert.ok(all.some((l) => l.id === id), id);
  for (const l of all) {
    const [ox, , oz] = l.origin as [number, number, number], sin = Math.sin(l.yaw), cos = Math.cos(l.yaw), onMap = (u: number, v: number): P2 => [ox + u * cos + v * sin, oz - u * sin + v * cos];
    for (const a of l.anchors ?? []) if (a.kind === 'door') { doors++; for (const s of SITES) assert.ok(gapTo(s, onMap(a.position[0]!, a.position[2]!)) >= MIN_DOOR_CLEARANCE_M, s.id + ' stands before ' + l.id + '.' + a.id); }
    for (const f of l.floors ?? []) {
      floors++;
      const ring = f.ring.map(([u, v]) => onMap(u!, v!));
      for (const s of SITES) if (f.y + l.origin[1]! > world.ground(s.x, s.z)!.y - 1.5) assert.ok(least(plan(s).map((p) => ringDistance(...p, ring))) > 0.5, s.id + ' stands on ' + l.id + '.' + f.id);
    }
    // The central plaza lies below the ground. Its outline is that of the opening.
    if (l.footprint) for (const s of SITES) for (const [x, z] of plan(s)) {
      const dx = x - ox, dz = z - oz, u = dx * cos - dz * sin, v = dx * sin + dz * cos, [x0, x1, z0, z1] = l.footprint as [number, number, number, number];
      assert.ok(Math.hypot(Math.max(x0 - u, 0, u - x1), Math.max(z0 - v, 0, v - z1)) >= 1.5, s.id + ' touches the model of ' + l.id);
    }
  }
  assert.ok(doors >= 30 && floors > 100 && all.length >= 20, all.length + ' landmarks, ' + doors + ' doors, ' + floors + ' floors');
});

test('7. city: trees, lamps, poles, benches, racks, shrubs, beds and signals are 1.8 m away, and no crown grows into a roof', (t) => {
  const seen = { tree: 0, prop: 0, furniture: 0, lamp: 0 };
  for (const s of SITES) {
    let best = { d: Infinity, what: '' };
    const keep = (kind: keyof typeof seen, what: string, x: number, z: number): void => {
      const d = gapTo(s, [x, z]);
      if (d < 16) seen[kind]++;
      if (d < best.d) best = { d, what };
      assert.ok(d >= MIN_PROP_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + what);
    };
    for (const key of new Set([-16, 0, 16].flatMap((a) => [-16, 0, 16].map((b) => chunkOf(s.x + a, s.z + b))))) {
      const { trees, props } = cityThings(city, key);
      for (const q of [...trees, ...treesOf(city, key)]) {
        keep('tree', 'a tree', q.x, q.z);
        const kind = TREES[q.name as keyof typeof TREES];
        if (kind.base * q.scale < HEIGHT_M + 0.4) assert.ok(gapTo(s, [q.x, q.z]) >= kind.reach * q.scale, s.id + ' stands below the crown of a ' + q.name);
      }
      for (const p of props) keep('prop', 'a ' + p.kind, p.x, p.z);
      for (const p of furnitureOf(city, key)) for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) { const a = u * EXTENT[p.kind][0], b = v * EXTENT[p.kind][1]; keep('furniture', 'a ' + p.kind, p.x + a * Math.cos(p.yaw) + b * Math.sin(p.yaw), p.z - a * Math.sin(p.yaw) + b * Math.cos(p.yaw)); }
      for (const p of shrubsOf(city, key)) keep('furniture', 'a shrub', p[0], p[2]);
      for (const p of signalsOf(city, key)) keep('lamp', 'a signal', p.x, p.z);
      for (const b of bedsOf(city, key)) for (let u = b.u0; u <= b.u1; u += 0.5) keep('furniture', 'a bed', b.f.x + b.f.rx * u + b.f.nx * (BED_GAP + BED_DEPTH), b.f.z + b.f.rz * u + b.f.nz * (BED_GAP + BED_DEPTH));
    }
    for (const p of campusLamps(city)) keep('lamp', 'a campus lamp', p.x, p.z);
    for (const r of city.data.roads) for (const p of polesOf(city, r)) keep('lamp', 'a pole', p.x, p.z);
    for (const p of world.points) keep('lamp', 'a ' + p.kind, p.position.x, p.position.z);
    t.diagnostic(s.id + ': ' + best.d.toFixed(1) + ' m from ' + best.what);
  }
  assert.ok(seen.tree > 10 && seen.furniture > 5 && seen.lamp > 0, JSON.stringify(seen));
});

/** Modules that need the files of their models, a page or a build by Vite. What they put on the map is checked in 4, 6 and 9. */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);

test('8. neighbours: nothing that any other module of the game draws comes near a pavilion', async (t) => {
  const names = [...readFileSync(root + 'src/app/modules.ts', 'utf8').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((m) => m[1]!).filter((n) => !n.endsWith(MODULE_NAME));
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), drew = new Set<string>(), closest = SITES.map(() => ({ d: Infinity, what: 'nothing within 14 m' }));
  let met = 0;
  for (const name of names) {
    const scene = new Scene(), camera = new PerspectiveCamera(), idle = new Proxy({}, { get: () => () => () => undefined });
    // Culling must not hide anything from this test.
    camera.position.set(NaN, 20, NaN);
    const s = {
      world, scene, camera, environment: { night: 1, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0 }, physics: new Proxy({}, { get: () => () => 1 }),
      assets: { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} },
      save: { read: () => ({ status: 'empty' }), write() {}, clear() {} }, events: idle, input: idle, places: idle, entities: { playerId: 1, get: () => null }, hud: emptyHud(), random: () => () => 0.5,
    } as unknown as Services;
    let mod: GameModule;
    try {
      mod = ((await import(new URL('src/' + name + '/module.ts', ROOT).href)) as { createModule: ModuleFactory }).createModule(s);
      await mod.init();
    } catch (e) { assert.ok(NOT_HERE.has(name), name + ' does not start: ' + String(e)); continue; }
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, at = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      if (!at) return;
      drew.add(name);
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
          corners.forEach((c, j) => c.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          const [a, b, c] = corners, x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
          for (const q of SITES) {
            if (x0 > q.x + 14 || x1 < q.x - 14 || z0 > q.z + 14 || z1 < q.z - 14) continue;
            met++;
            const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.25));
            for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
              const r = n - u - w, px = (a.x * u + b.x * w + c.x * r) / n, pz = (a.z * u + b.z * w + c.z * r) / n, over = (a.y * u + b.y * w + c.y * r) / n - world.terrainHeight(px, pz);
              // Paint and puddles lie on the ground, and garlands hang above.
              if (over < 0.05 || over > 4.4) continue;
              const d = gapTo(q, [px, pz]);
              if (over < 2.4 && d < closest[q.index]!.d) closest[q.index] = { d, what: o.name || name };
              assert.ok(d >= (over < 3.2 ? MIN_PROP_CLEARANCE_M : 0.6), q.id + ' is ' + d.toFixed(2) + ' m from ' + o.name + ' of ' + name);
            }
          }
        }
      }
    });
    mod.dispose();
  }
  for (const s of SITES) t.diagnostic(s.id + ': ' + (Number.isFinite(closest[s.index]!.d) ? closest[s.index]!.d.toFixed(1) + ' m from ' : '') + closest[s.index]!.what);
  assert.ok(drew.size >= 30 && met > 20, drew.size + ' modules, ' + met + ' triangles near a pavilion');
  for (const name of ['campus_monuments', 'campus_photo_frames', 'campus_history_walk', 'campus_boards', 'campus_viewpoints', 'campus_clocks', 'campus_club_fair', 'campus_cat_shelters', 'campus_busking', 'campus_bike_stations', 'campus_flora', 'campus_terraces', 'campus_art_sculptures', 'campus_poster_pillars', 'ku_college_monoliths', 'campus_sports_craft', 'ku_ceremonial_flags']) assert.ok(drew.has('places/' + name), name + ' was asked');
});

interface Named { readonly label: string; readonly at: P2 }
const readJson = (name: string): unknown => JSON.parse(readFileSync(root + 'public/content/' + name + '.json', 'utf8'));
/** The places of the other modules, everything outdoors that answers E, every stop of whatever moves, and everybody a mission puts on the campus. */
function spots(): Record<string, Named[]> {
  const found: Record<string, Named[]> = {};
  const put = (group: string, label: string, at: P2): void => { (found[group] ??= []).push({ label, at }); };
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  /** Takes every position of a data file, however deep it lies. */
  const walk = (group: string, label: string, v: unknown): void => {
    if (typeof v !== 'object' || v === null) return;
    if (Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every(num)) put(group, label, [v[0]!, v.at(-1)!]);
    const { x, z } = v as { x?: unknown; z?: unknown };
    if (num(x) && num(z)) put(group, label, [x, z]);
    for (const [k, q] of Object.entries(v)) walk(group, label + '.' + k, q);
  };
  for (const name of ['map', 'activities', 'ku_activities', 'opening']) walk(name, name, readJson(name));
  walk('dynamic_events', 'events', readJson('events/world_events'));
  for (const d of ['side', 'story']) for (const f of readdirSync(root + 'public/content/' + d)) if (f !== 'index.json') walk('missions', f, readJson(d + '/' + f.replace('.json', '')));
  const named: Record<string, readonly { id?: string; kind?: string; at: P2 }[]> = {
    world_interactions: allInteractionPoints(), JOB_SPOTS, PRESS_SITES, QUIZ_SPOTS, STOPS, SPORT_SPOTS, PICKUP_HUBS, DROP_SPOTS, habitats: allHabitatSpots(), campus_hidden_tigers: TIGER_SITES, TIGER_BADGES, ANAM_12_LANDMARKS,
    SPEED_TRAPS: SPEED_TRAPS.map((q) => ({ id: q.id, at: q.pole })),
  };
  for (const [group, list] of Object.entries(named)) for (const p of list) put(group, p.id ?? p.kind ?? '', p.at);
  const placed: Record<string, readonly { id?: string; kind?: string; x: number; z: number }[]> = {
    campus_monuments: allCampusMonumentSites(), campus_photo_frames: PHOTO_FRAME_SITES, campus_history_walk: HISTORY_SITES, campus_boards: BOARD_SITES, campus_viewpoints: VIEW_SITES, campus_clocks: CLOCK_SITES, campus_club_fair: BOOTH_SITES,
    campus_cat_shelters: CAT_SHELTERS, campus_busking: BUSKING_SITES, campus_bike_stations: BIKE_STATIONS, campus_sports_craft: SPORTS_SITES, ku_signature_props: KU_SITES, anam_v4_props_b2: V4_SITES, ku_hero_props: HERO_PROPS,
    campus_art_sculptures: SCULPTURE_SITES, campus_terraces: TERRACE_SITES, ku_campus_props_b5: B5_SITES, campus_lost_and_found: LOST_ITEMS, ku_plaza_props_b4: PLAZA_SITES, ku_ceremonial_flags: FLAG_SITES, campus_poster_pillars: PILLAR_SITES, ku_college_monoliths: MONOLITH_SITES, STALL_SITES, PATIO_SITES, FLEET_SITES, HERO_STANDS, FRONT_STANDS, CHAMSARI_STANDS, BEOPHU_STANDS, HOSPITAL_PROPS, UMBRELLA_STAND_SITES, BUS_SHELTERS,
    GATE_SITES: (GATE_SITES as readonly { id: string; origin: readonly number[] }[]).map((q) => ({ id: q.id, x: q.origin[0]!, z: q.origin[2]! })),
  };
  for (const [group, list] of Object.entries(placed)) for (const p of list) put(group, p.id ?? p.kind ?? '', [p.x, p.z]);
  for (const c of COURSES) for (const at of [c.start, ...c.checkpoints.map((q) => q.at)]) put('COURSES', c.id, at);
  for (const [x, z, yaw] of BOARDS) put('map boards', 'map board', [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1]);
  for (const d of DOG_SPECS) for (const at of [d.home, ...d.patrol]) put('dogs', d.id, at);
  walk('anam_taxi_dispatch', 'stop', TAXI_STOPS);
  put('beojji', 'beojji', [BEOJJI_HOME.x, BEOJJI_HOME.z]);
  put('cheer', 'cheer spot', CHEER_SPOT);
  return found;
}

test('9. spots: 4 m from the places of every neighbour module and from every spot that answers E', (t) => {
  const groups = spots();
  for (const name of ['campus_monuments', 'campus_photo_frames', 'campus_history_walk', 'campus_boards', 'campus_viewpoints', 'campus_clocks', 'campus_club_fair', 'campus_cat_shelters', 'campus_busking', 'campus_bike_stations', 'campus_sports_craft', 'ku_signature_props', 'anam_v4_props_b2', 'ku_hero_props', 'campus_lost_and_found', 'campus_hidden_tigers', 'ku_plaza_props_b4', 'ku_ceremonial_flags', 'campus_poster_pillars', 'ku_college_monoliths', 'campus_art_sculptures', 'campus_terraces', 'ku_campus_props_b5', 'anam_taxi_dispatch', 'world_interactions', 'dynamic_events', 'missions']) assert.ok(groups[name]!.length > 0, name);
  assert.ok(Object.values(groups).flat().length > 2000);
  for (const s of SITES) {
    let best = { d: Infinity, what: '' };
    for (const [group, list] of Object.entries(groups)) for (const e of list) { const d = gapTo(s, e.at); if (d < best.d) best = { d, what: group + ' ' + e.label }; assert.ok(d >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + group + ' ' + e.label); }
    t.diagnostic(s.id + ': ' + best.d.toFixed(1) + ' m from ' + best.what);
  }
  // Leaves lie on the ground, but none of them may lie under a plinth.
  for (const s of SITES) for (const at of CARPET_SITES.flatMap((c) => c.patches)) assert.ok(gapTo(s, at) > 0.5, s.id + ' stands on a carpet of leaves');
  // The models of B5 are not loaded here, so their size counts on top.
  for (const s of SITES) for (const q of B5_SITES) assert.ok(gapTo(s, [q.x, q.z]) - Math.hypot(B5_PROPS[q.kind].width, B5_PROPS[q.kind].depth) / 2 >= MIN_PROP_CLEARANCE_M, s.id + ' and ' + q.id);
  // The measure notices a spot that is too close.
  const [e] = groups.campus_clocks!;
  assert.ok(gapTo({ x: e!.at[0] + 6, z: e!.at[1], yaw: 0 }, e!.at) < MIN_NEIGHBOUR_CLEARANCE_M && gapTo({ x: e!.at[0] + 6.2, z: e!.at[1], yaw: 0 }, e!.at) > MIN_NEIGHBOUR_CLEARANCE_M);
});

test('10. front: the open front with its name looks towards the nearest path', () => {
  for (const s of SITES) {
    const [fx, fz] = pointOf(s, 0, 3), path = WALKS.reduce((best, w) => { const d = segmentDistance(s.x, s.z, w.a, w.b); return d < best.d ? { d, w } : best; }, { d: Infinity, w: WALKS[0]! });
    assert.ok(segmentDistance(fx, fz, path.w.a, path.w.b) < path.d - 2.4, s.id + ' turns its back on the path');
  }
});

// ---- shapes

/** Volume of every part of a pavilion: triangles that share corners belong together. */
function volumes(position: readonly number[]): number[] {
  const parent: number[] = [], ids = new Map<string, number>(), top = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!; return i; };
  const corner = Array.from({ length: position.length / 3 }, (_, i) => { const k = [0, 1, 2].map((j) => Math.round(position[i * 3 + j]! * 1e4)).join(); let id = ids.get(k); if (id === undefined) { id = parent.length; ids.set(k, id); parent.push(id); } return id; });
  for (let i = 0; i < corner.length; i += 3) for (const k of [1, 2]) parent[top(corner[i + k]!)] = top(corner[i]!);
  const sum = new Map<number, number>(), [p, q, r] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < corner.length; i += 3) { p.fromArray(position, i * 3); q.fromArray(position, i * 3 + 3); r.fromArray(position, i * 3 + 6); const k = top(corner[i]!); sum.set(k, (sum.get(k) ?? 0) + p.dot(q.cross(r)) / 6); }
  return [...sum.values()];
}

test('11. shape: closed parts with outward faces that fill 4.2 m by 3 m by 2.85 m and nothing beyond', () => {
  const b = PART, n = PART_POINTS, [p, q, r, m] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()], low = new Vector3(9, 9, 9), high = new Vector3(-9, -9, -9);
  assert.deepEqual([b.normal.length, b.color.length, b.surface.length, b.grain.length, b.index.length % 3], [n * 3, n * 3, n * 4, n * 3, 0]);
  const edges = new Map<string, number>(), key = (i: number): string => [0, 1, 2].map((k) => Math.round(b.position[i * 3 + k]! * 1e4)).join(), soup: number[] = [];
  for (let i = 0; i < b.index.length; i += 3) {
    const [i0, i1, i2] = [b.index[i]!, b.index[i + 1]!, b.index[i + 2]!];
    p.fromArray(b.position, i0 * 3); q.fromArray(b.position, i1 * 3); r.fromArray(b.position, i2 * 3);
    for (const v of [p, q, r]) { low.min(v); high.max(v); soup.push(v.x, v.y, v.z); }
    const face = q.clone().sub(p).cross(r.clone().sub(p));
    assert.ok(face.length() > 1e-9, 'a face without a surface');
    for (const k of [i0, i1, i2]) { m.fromArray(b.normal, k * 3); assert.ok(Math.abs(m.length() - 1) < 1e-3 && m.dot(face) > 0, 'a normal points inwards'); }
    for (const [from, to] of [[key(i0), key(i1)], [key(i1), key(i2)], [key(i2), key(i0)]] as const) edges.set(from < to ? from + '|' + to : to + '|' + from, (edges.get(from < to ? from + '|' + to : to + '|' + from) ?? 0) + (from < to ? 1 : -1));
  }
  assert.equal([...edges.values()].filter((v) => v !== 0).length, 0, 'open edges');
  const parts = volumes(soup);
  assert.ok(parts.length >= 100 && parts.every((v) => v > 0), parts.length + ' parts, ' + parts.filter((v) => v <= 0).length + ' inside out');
  for (const [got, want] of [[low.x, -2.1], [low.y, -0.2], [low.z, -1.5], [high.x, 2.1], [high.y, 2.85], [high.z, 1.5]] as const) assert.ok(Math.abs(got - want) < 2e-3, got + ' instead of ' + want);
  assert.ok(b.index.length / 3 > 3000 && b.index.length / 3 < 8000, b.index.length / 3 + ' triangles');
  for (const v of b.surface) assert.ok(v >= 0 && v <= 1);
  for (const v of b.color) assert.ok(v >= 0 && v <= 1);
});

/** Triangles of a pavilion that a straight line meets, as parts of its length. */
function hits(from: readonly number[], to: readonly number[]): number[] {
  const ray = new Ray(new Vector3(...from as [number, number, number]), new Vector3(to[0]! - from[0]!, to[1]! - from[1]!, to[2]! - from[2]!)), long = ray.direction.length(), out: number[] = [], [p, q, r, at] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  ray.direction.normalize();
  for (let i = 0; i < PART.index.length; i += 3) {
    p.fromArray(PART.position, PART.index[i]! * 3); q.fromArray(PART.position, PART.index[i + 1]! * 3); r.fromArray(PART.position, PART.index[i + 2]! * 3);
    if (ray.intersectTriangle(p, q, r, false, at)) { const d = at.distanceTo(ray.origin) / long; if (d <= 1) out.push(d); }
  }
  return out.sort((a, b) => a - b);
}

test('12. parts: two steps, four posts on footings, an open roof, eaves in crimson, two benches and a slim table with room between them', () => {
  // The floor with its joints, and the lower step in front of it.
  for (const [u, v] of [[0.6, 1.2], [-0.6, -1.2], [0.5, 0]] as const) assert.ok(Math.abs(2 - 2 * hits([u, 2, v], [u, 0, v])[0]! - FLOOR_M) < 0.015, 'the floor at ' + u + ', ' + v);
  assert.ok(Math.abs(1 - hits([0.3, 1, 1.42], [0.3, 0, 1.42])[0]! - STEP_M) < 0.01, 'the step before the floor');
  for (const x of [-POST.x, POST.x]) for (const z of [-POST.z, POST.z]) for (const y of [0.4, 1, 1.6, 2.1]) assert.ok(hits([x, y, z + Math.sign(z)], [x, y, z]).length > 0, 'a post at ' + x + ', ' + z);
  // Open to the front and to the back at the height of the eyes, except for the posts.
  let open = 0;
  for (let i = -20; i <= 20; i++) if (hits([i * 0.1, 1.75, 3], [i * 0.1, 1.75, -3]).length === 0) open++;
  assert.ok(open >= 34, open + ' of 41 views through the pavilion are free');
  // Light falls through the louvres, although not everywhere.
  let through = 0, all = 0;
  for (let u = -1.5; u <= 1.5; u += 0.037) for (let v = -1; v <= 1; v += 0.043) { all++; if (hits([u, 2.6, v], [u + 0.2, 3.1, v - 0.55]).length === 0) through++; }
  assert.ok(through > all * 0.15 && through < all * 0.9, (through / all).toFixed(2) + ' of the roof is open');
  // Benches on both sides, a table in the middle, and at least 70 cm for the legs between them.
  for (const x of [-BENCH.x, BENCH.x]) assert.ok(Math.abs(2 - 2 * hits([x + 0.05, 2, 0.3], [x + 0.05, 0, 0.3])[0]! - FLOOR_M - BENCH.seat) < 0.01, 'the seat at ' + x);
  assert.ok(Math.abs(2 - 2 * hits([0, 2, 0.1], [0, 0, 0.1])[0]! - FLOOR_M - TABLE.top) < 0.01);
  assert.ok(BENCH.x - BENCH.halfW - TABLE.halfW > 0.7 && BENCH.seat >= 0.42 && BENCH.seat <= 0.48);
  // Nobody hits the board or a beam with the head.
  assert.ok(PLAQUE.y - PLAQUE.h / 2 - FLOOR_M > 1.85 && BEAM.y0 - FLOOR_M > 2);
  // Crimson is far more red than green. It is on the eaves only, all around.
  const sides = new Set<string>(), tones = new Set<string>();
  for (let i = 0; i < PART_POINTS; i++) {
    const [red, green, blue] = [0, 1, 2].map((k) => PART.color[i * 3 + k]!) as [number, number, number], [x, y, z] = [0, 1, 2].map((k) => PART.position[i * 3 + k]!) as [number, number, number];
    tones.add(PART.surface.slice(i * 4, i * 4 + 4).join());
    if (red < 0.08 || green > red * 0.05 || blue > red * 0.2) continue;
    assert.ok(y > 2.5 && y < 2.8 && (Math.abs(x) > 1.95 || Math.abs(z) > 1.4), 'crimson at ' + [x, y, z]);
    sides.add(Math.abs(z) > 1.42 && Math.abs(PART.normal[i * 3 + 2]!) > 0.9 ? 'z' + Math.sign(z) : Math.abs(PART.normal[i * 3]!) > 0.9 ? 'x' + Math.sign(x) : '');
  }
  for (const k of ['z1', 'z-1', 'x1', 'x-1']) assert.ok(sides.has(k), 'no crimson on ' + k);
  assert.ok(tones.size >= 7, tones.size + ' finishes');
  // The braces rise from the posts to the beams: halfway between, they are lower at the post.
  for (const s of [-1, 1]) assert.ok(hits([s * (POST.x - 0.1), 2.3, 2], [s * (POST.x - 0.1), 2.3, POST.z]).length === 0 && hits([s * (POST.x - 0.27), 2.32, 2], [s * (POST.x - 0.27), 2.32, POST.z]).length > 0, 'a brace leans the wrong way');
});

test('13. foot: groundShift moves the foot all the way, the top of the step not at all', () => {
  const ground = (u: number, v: number): number => 0.03 * u - 0.02 * v;
  for (const [u, v] of [[-2.1, 1.5], [2.1, -1.5], [0.3, 1.5]] as const) {
    for (const y of [-0.2, 0]) assert.equal(groundShift(ground, u, y, v), ground(u, v));
    for (const y of [0.14, 0.17, 2]) assert.equal(groundShift(ground, u, y, v), 0);
    assert.ok(Math.abs(groundShift(ground, u, 0.06, v)) < Math.abs(ground(u, v)));
  }
});

test('14. name boards: six rows with a Korean and an English name, legible, inside the atlas and undistorted', () => {
  const words: { text: string; x: number; y: number; px: number }[] = [], g = new Proxy({} as Record<string, unknown>, {
    get: (o, k) => (k === 'fillText' ? (text: string, x: number, y: number) => { words.push({ text, x, y, px: Number(/(\d+)px/.exec(String(o.font))![1]) }); } : o[k as string] ?? (() => {})),
    set: (o, k, v) => { o[k as string] = v; return true; },
  });
  paintPlaques(g as never);
  assert.equal(words.length, 12);
  for (const s of SITES) {
    const y = s.index * CELL_H, own = words.filter((w) => w.y >= y && w.y < y + CELL_H), { u0, u1, v0, v1 } = plaqueUv(s.index);
    assert.deepEqual(own.map((w) => w.text), [s.title, s.english]);
    assert.ok(own[0]!.px >= 80 && own[1]!.px >= 36);
    assert.ok(u0 >= 0 && u1 <= 1 && 1 - v1 >= y / ATLAS_H && 1 - v0 <= (y + CELL_H) / ATLAS_H && u0 < u1 && v0 < v1);
    assert.ok(Math.abs(((u1 - u0) * ATLAS_W) / ((v1 - v0) * ATLAS_H) - PLAQUE.w / PLAQUE.h) < 0.01, 'the letters are stretched');
  }
  assert.equal(ATLAS_W, CELL_W);
  // Each board hangs before the front beam of its own pavilion, looks to the front, and reads from left to right.
  const { system } = bench(), mesh = meshOf(system, 'plaques').geometry, at = mesh.getAttribute('position'), n = mesh.getAttribute('normal'), uv = mesh.getAttribute('uv');
  assert.equal(at.count, 24);
  for (const s of SITES) for (let i = s.index * 4; i < s.index * 4 + 4; i++) {
    const [u, v] = local(s, at.getX(i), at.getZ(i)), cell = plaqueUv(s.index);
    assert.ok(Math.abs(v - PLAQUE.z) < 1e-3 && Math.abs(Math.abs(u) - PLAQUE.w / 2) < 1e-3 && n.getX(i) * Math.sin(s.yaw) + n.getZ(i) * Math.cos(s.yaw) > 0.999, s.id);
    assert.ok(Math.abs(uv.getX(i) - (u < 0 ? cell.u0 : cell.u1)) < 1e-6 && uv.getY(i) > cell.v0 - 1e-6 && uv.getY(i) < cell.v1 + 1e-6, s.id);
  }
  for (const u of [-0.8, 0, 0.8]) assert.equal(hits([u, PLAQUE.y, 4], [u, PLAQUE.y, PLAQUE.z + 1e-4]).length, 0, 'something hangs before the board');
  system.dispose();
});

// ---- scene

test('15. scene: one group at the origin, three static meshes, no light, no collider, shadows received but not cast', () => {
  const touched: string[] = [], { scene, system } = bench({ physics: new Proxy({}, { get: (_, k) => { touched.push(String(k)); return () => 1; } }) }), st = system.stats();
  assert.deepEqual([system.root.name, system.root.parent, system.root.position.toArray(), system.root.children.length], [MODULE_NAME, scene, [0, 0, 0], 3]);
  assert.ok(st.drawCalls <= MAX_DRAW_CALLS && st.pointLightCount === 0 && st.triangles < 50_000, JSON.stringify(st));
  let lights = 0;
  scene.traverse((o) => { if ((o as { isLight?: boolean }).isLight) lights++; });
  assert.deepEqual([lights, touched], [0, []]);
  for (const m of system.meshes) {
    assert.deepEqual([m.castShadow, m.receiveShadow, m.geometry.groups.length, Array.isArray(m.material), m instanceof InstancedMesh], [false, true, 0, false, false], m.name);
    assert.ok(m.material instanceof MeshStandardNodeMaterial);
    for (const a of Object.values(m.geometry.attributes)) for (const v of a.array) if (!Number.isFinite(v)) assert.fail(m.name);
  }
  assert.ok(system.meshes.every((m) => (m.material.emissiveNode ?? null) !== null) && !meshOf(system, 'glow').material.depthWrite && !meshOf(system, 'structure').material.transparent);
  for (const f of readdirSync(OWN)) assert.doesNotMatch(readFileSync(OWN + f, 'utf8'), /new (?:Point|Spot|RectArea)Light|addStatic|addCollider|castShadow = true|innerHTML|Math\.random|Date\.now|performance\.now/, f);
  system.dispose();
});

/** Words that WGSL keeps for itself. The names of attributes end up in the shader unchanged, and one of these makes the whole shader fail. */
const WGSL_RESERVED = new Set(('NULL Self abstract active alignas alignof as asm asm_fragment async attribute auto await become cast catch class co_await co_return co_yield coherent column_major common compile compile_fragment concept const_cast '
  + 'consteval constexpr constinit crate debugger decltype delete demote demote_to_helper do dynamic_cast enum explicit export extends extern external fallthrough filter final finally friend from fxgroup get goto groupshared highp impl implements import '
  + 'inline instanceof interface layout lowp macro macro_rules match mediump meta mod module move mut mutable namespace new nil noexcept noinline nointerpolation non_coherent noncoherent noperspective null nullptr of operator package packoffset partial '
  + 'pass patch pixelfragment precise precision premerge priv protected pub public readonly ref regardless register reinterpret_cast require resource restrict self set shared sizeof smooth snorm static static_assert static_cast std subroutine super target '
  + 'template this thread_local throw trait try type typedef typeid typename typeof union unless unorm unsafe unsized use using varying virtual volatile wgsl where with writeonly yield '
  + 'alias break case const const_assert continue continuing default diagnostic discard else enable false fn for if let loop override requires return struct switch true var while').split(' '));
test('16. WebGPU: at most eight vertex buffers for a mesh, motion vectors included, and no attribute is named with a word that WGSL reserves', () => {
  const { system } = bench();
  assert.ok(WGSL_RESERVED.has('trait') && WGSL_RESERVED.has('patch') && WGSL_RESERVED.size > 150);
  for (const m of system.meshes) {
    // Even if the meshes were instanced, with matrices for this frame and the last one, eight would be enough.
    const buffers = new Set(Object.values(m.geometry.attributes)).size + 2;
    assert.ok(buffers <= 8, m.name + ' needs ' + buffers);
    for (const name of Object.keys(m.geometry.attributes)) assert.ok(!WGSL_RESERVED.has(name) && /^[a-z][A-Za-z0-9]*$/.test(name), name);
  }
  // Names that the shaders ask for exist in the geometry.
  const asked = [...readFileSync(OWN + 'system.ts', 'utf8').matchAll(/attribute\('(\w+)'/g)].map((m) => m[1]!), there = new Set(system.meshes.flatMap((m) => Object.keys(m.geometry.attributes)));
  assert.ok(asked.length >= 4);
  // Everything that the geometry carries beyond the usual attributes is used.
  for (const name of there) assert.ok(asked.includes(name) || ['position', 'normal', 'uv'].includes(name), name + ' is of no use');
  for (const name of asked) assert.ok(there.has(name) && !WGSL_RESERVED.has(name), name);
  system.dispose();
});

test('17. culling: 150 m on the ground plane, whatever the height, and the range that is drawn holds exactly the pavilions in view', () => {
  const camera = new PerspectiveCamera(), { system } = bench({ camera }), look = (x: number, z: number, y = 2): number => { camera.position.set(x, y, z); system.updateCulling(); return system.shown; };
  const lone = SITES[2]!, sets = new Set<number>();
  /** The pavilions that the drawn range of a mesh really holds, with the number of times each is drawn. */
  const drawn = (name: string): number[] => {
    const g = meshOf(system, name).geometry, at = g.getAttribute('position'), index = g.index!, { start, count } = g.drawRange, seen: number[] = [0, 0, 0, 0, 0, 0], step = name === 'plaques' ? 1 : 101;
    const per = system.stats().triangles && at.count / 6;
    for (let i = start; i < start + count; i += step) seen[Math.floor(index.getX(i) / per)]!++;
    assert.ok(start + count <= index.count);
    return seen.map((n, i) => (n > 0 ? i : -1)).filter((i) => i >= 0);
  };
  const size = (name: string): number => meshOf(system, name).geometry.index!.count / DRAW_ORDER.length;
  assert.equal(look(lone.x, lone.z + 149.9), 1 << 2);
  assert.equal(look(lone.x, lone.z + 149.9, 900), 1 << 2);
  assert.equal(look(lone.x, lone.z + 150.1), 0);
  assert.deepEqual([system.stats().visibleDrawCalls, system.meshes.some((m) => m.visible), system.stats().visibleTriangles], [0, false, 0]);
  look(lone.x, lone.z); look(NaN, 0); assert.equal(system.shown, 1 << 2, 'a camera without a place keeps the last picture');
  for (let x = -900; x <= 300; x += 7) for (let z = -500; z <= 700; z += 7) {
    const want = SITES.reduce((n, s) => (Math.hypot(s.x - x, s.z - z) <= 150 ? n | (1 << s.index) : n), 0);
    assert.equal(look(x, z), want);
    if (!want || sets.has(want)) continue;
    sets.add(want);
    const list = SITES.filter((s) => want & (1 << s.index));
    for (const m of system.meshes) {
      const name = m.name.slice(MODULE_NAME.length + 1);
      assert.deepEqual(drawn(name), list.map((s) => s.index), name);
      assert.equal(m.geometry.drawRange.count, size(name) * list.length, 'nothing is drawn twice and nothing in vain');
      for (const s of list) for (const [u, v] of [[-2.1, -1.5], [2.1, 1.5]] as const) { const [px, pz] = pointOf(s, u, v); for (const h of [-0.3, HEIGHT_M]) assert.ok(m.geometry.boundingSphere!.containsPoint(new Vector3(px, system.seats[s.index]!.y + h, pz)) && m.geometry.boundingBox!.containsPoint(new Vector3(px, system.seats[s.index]!.y + h, pz))); }
    }
    assert.ok(system.stats().visibleDrawCalls === 3 && system.stats().visiblePavilions === list.length);
  }
  // The first site, the hill and the lawn behind the main hall come into view in every combination.
  for (const mask of [0b1, 0b10, 0b1000, 0b11, 0b1001, 0b1010, 0b1011, 0b100, 0b10000, 0b100000]) assert.ok(sets.has(mask), 'never seen: ' + mask.toString(2));
  // Before any culling, and without a camera, all six are there.
  const { system: free } = bench();
  free.updateCulling();
  assert.equal(free.shown, 63);
  free.dispose(); system.dispose();
});

test('18. night: dark by day, on above 0.35, full from 0.65, below the rafters and on the floor, and dark on the outside', async () => {
  assert.deepEqual([LIGHTS_ON_AT, LIGHTS_FULL_AT], [0.35, 0.65]);
  for (const n of [NaN, -1, 0, 0.2, 0.35]) assert.equal(lightStrength(n), 0, String(n));
  assert.ok(lightStrength(0.36) > 0 && lightStrength(0.36) < 0.02 && Math.abs(lightStrength(0.5) - 0.5) < 1e-9 && lightStrength(0.64) < 1);
  for (let n = 0.35; n < 0.65; n += 0.01) assert.ok(lightStrength(n + 0.01) > lightStrength(n) && lightStrength(n + 0.01) - lightStrength(n) < 0.06, 'a smooth ramp');
  for (const n of [0.65, 0.8, 1, 5]) assert.equal(lightStrength(n), 1);
  const environment = { night: 0 }, module = createKuCampusPavilions({ scene: new Scene(), world, camera: new PerspectiveCamera(), environment } as never);
  await module.init();
  for (const [night, want] of [[0, 0], [0.35, 0], [0.5, 0.5], [0.65, 1], [1, 1], [0.1, 0]] as const) { environment.night = night; module.frame!.animate!({ frameDt: 0.016, alpha: 1, tick: 0 }); assert.ok(Math.abs(module.system!.stats().lights - want) < 1e-9); }
  module.dispose();
  // Rafters, floor and seats are lit, the outside is not.
  assert.ok(lineLight(0.3, 2.57, 0.3, 0, -1, 0) > 0.3 && lineLight(0, FLOOR_M, 0.8, 0, 1, 0) > 0.2 && lineLight(1.2, 0.76, 0, 0, 1, 0) > 0.2);
  assert.ok(lineLight(2.06, 2.66, 0, 1, 0, 0) < 0.02 && lineLight(0, 0.08, 1.5, 0, 0, 1) < 0.02 && lineLight(0, HEIGHT_M, 0, 0, 1, 0) < 0.12);
  const { system } = bench(), tint = meshOf(system, 'structure').geometry.getAttribute('pavTint'), glow = meshOf(system, 'glow').geometry, pool = glow.getAttribute('pavPool'), at = glow.getAttribute('position'), n = glow.getAttribute('normal');
  let lit = 0;
  for (let i = 0; i < tint.count; i++) { const w = tint.getW(i); assert.ok(w >= 0 && w <= 1); if (w > 0.3) lit++; }
  assert.ok(lit > tint.count * 0.05, lit + ' lit points');
  // Four lines that look down for each pavilion: two below the rafters, two below the seats, and none of them inside of something else.
  const heights: number[] = [];
  let [lines, wash, shade] = [0, 0, 0];
  for (let i = 0; i < pool.count; i++) {
    assert.ok([pool.getX(i), pool.getY(i), pool.getZ(i)].every((v) => v >= 0 && v <= 1));
    const s = SITES[Math.floor(i / (pool.count / 6))]!, [u, v] = local(s, at.getX(i), at.getZ(i)), y = at.getY(i) - system.seats[s.index]!.y;
    if (pool.getZ(i) !== 1) { wash = Math.max(wash, pool.getY(i)); shade = Math.max(shade, pool.getX(i)); assert.ok(gapTo(s, [at.getX(i), at.getZ(i)]) <= 1.51); continue; }
    lines++; heights.push(y);
    assert.ok(n.getY(i) === -1 && y > FLOOR_M && y < BEAM.y1 && Math.abs(u) < HALF_W_M && Math.abs(v) < HALF_D_M, s.id);
    assert.equal(hits([u, y - 0.0005, v], [u, y - 0.03, v]).length, 0, 'a line of light is buried');
  }
  assert.deepEqual([lines, heights.filter((y) => Math.abs(y - LINES.y) < 1e-3).length], [6 * 16, 6 * 8]);
  assert.ok(wash > 0.7 && wash < 1 && shade > 0.3 && shade < 0.6);
  system.dispose();
});

test('18b. faces: on the map every face still looks where its normal points, so nothing is culled as a back face or lit from the wrong side', () => {
  const { system } = bench(), [p, q, r, m] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  for (const mesh of system.meshes) {
    const g = mesh.geometry, at = g.getAttribute('position'), n = g.getAttribute('normal');
    let faces = 0;
    for (let i = 0; i < g.index!.count; i += 3) {
      const [a, b, c] = [g.index!.getX(i), g.index!.getX(i + 1), g.index!.getX(i + 2)];
      p.fromBufferAttribute(at, a); q.fromBufferAttribute(at, b).sub(p); r.fromBufferAttribute(at, c).sub(p); m.fromBufferAttribute(n, a);
      const across = q.cross(r);
      // Around the corners the innermost row of the sheet has no width. Slivers of the chamfers are too small for the precision of the map.
      if (across.length() < 1e-4) continue;
      faces++;
      // The foot and the sheet follow the ground, which turns their faces a little.
      assert.ok(across.normalize().dot(m) > 0.9, mesh.name + ' has a face that looks ' + across.dot(m).toFixed(2));
    }
    assert.ok(faces >= 12, mesh.name);
  }
  system.dispose();
});

test('19. frames: 200,000 of them leave nothing on the heap, also while pavilions come and go', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void, camera = new PerspectiveCamera(), environment = { night: 0.5 };
  const module = createKuCampusPavilions({ scene: new Scene(), world, camera, environment } as never), frame = { frameDt: 1 / 60, alpha: 1, tick: 0 }, a = SITES[0]!, b = SITES[4]!;
  await module.init();
  const { stream, animate } = module.frame!, play = (n: number): void => { for (let i = 0; i < n; i++) { const q = i & 64 ? a : b; camera.position.x = q.x; camera.position.z = q.z; stream!(frame); animate!(frame); } };
  // Until V8 has compiled the code for good, plain sums make numbers on the heap. So the quietest of several rounds counts.
  let grown = Infinity;
  for (let round = 0; round < 8 && grown >= 10_000; round++) {
    play(50_000);
    collect();
    const before = process.memoryUsage().heapUsed;
    play(200_000);
    grown = Math.min(grown, Math.abs(process.memoryUsage().heapUsed - before));
  }
  assert.ok(grown < 10_000, (grown / 200_000).toFixed(2) + ' bytes for each frame');
  module.dispose();
});

// ---- life of the module

function swap(name: string, value: unknown): () => void {
  const had = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return () => { if (had) Object.defineProperty(globalThis, name, had); else delete (globalThis as Record<string, unknown>)[name]; };
}
/** A page with a canvas and a set of fonts. */
function fakePage() {
  const state = { painted: 0, added: 0, removed: 0 }, list: { family: string; status: string }[] = [];
  class Fonts extends EventTarget {
    [Symbol.iterator](): Iterator<{ family: string; status: string }> { return list[Symbol.iterator](); }
    override addEventListener(...a: Parameters<EventTarget['addEventListener']>): void { state.added++; super.addEventListener(...a); }
    override removeEventListener(...a: Parameters<EventTarget['removeEventListener']>): void { state.removed++; super.removeEventListener(...a); }
  }
  class Canvas { width: number; height: number; constructor(w: number, h: number) { this.width = w; this.height = h; } getContext(): object { return new Proxy({} as Record<string, unknown>, { get: (o, k) => (k === 'fillText' ? () => { state.painted++; } : o[k as string] ?? (() => {})), set: (o, k, v) => { o[k as string] = v; return true; } }); } }
  const fonts = new Fonts(), undo = [swap('document', { fonts }), swap('OffscreenCanvas', Canvas)];
  return { state, list, fonts, restore: (): void => { for (const f of undo) f(); } };
}

test('20. fonts: the plaques are drawn again once when the font of the game arrives, with an event or without one, and the listener goes', () => {
  for (const how of ['event', 'silent'] as const) {
    const page = fakePage();
    try {
      const { system } = bench();
      assert.deepEqual([page.state.painted, page.state.added], [12, 1]);
      page.fonts.dispatchEvent(new Event('loadingdone'));
      for (let i = 0; i < 300; i++) system.updateFonts();
      assert.equal(page.state.painted, 12, 'another font changes nothing');
      page.list.push({ family: 'Nanum Notice', status: 'loaded' });
      if (how === 'event') page.fonts.dispatchEvent(new Event('loadingdone')); else for (let i = 0; i < 60; i++) system.updateFonts();
      assert.deepEqual([page.state.painted, page.state.removed], [24, 1], how);
      page.fonts.dispatchEvent(new Event('loadingdone'));
      for (let i = 0; i < 300; i++) system.updateFonts();
      assert.equal(page.state.painted, 24, 'only once');
      system.dispose();
    } finally { page.restore(); }
  }
  const page = fakePage();
  try {
    const { system } = bench();
    system.dispose();
    assert.deepEqual([page.state.added, page.state.removed], [1, 1]);
    page.list.push({ family: 'Nanum Notice', status: 'loaded' });
    page.fonts.dispatchEvent(new Event('loadingdone'));
    system.updateFonts();
    assert.equal(page.state.painted, 12, 'nothing is drawn after the end');
    // With the font already there, one painting is enough and nobody listens.
    const { system: late } = bench();
    assert.deepEqual([page.state.painted, page.state.added], [24, 1]);
    late.dispose();
  } finally { page.restore(); }
});

test('21. end: dispose twice frees every geometry, material and the texture exactly once, and the module can start again', async () => {
  const scene = new Scene(), module = createKuCampusPavilions({ scene, world, camera: new PerspectiveCamera(), environment: { night: 1 } } as never), freed = new Map<string, number>(), running = (): CampusPavilionsSystem | null => module.system;
  assert.equal(running(), null);
  await module.init();
  const system = running()!, meshes = system.meshes;
  await module.init();
  assert.ok(running() === system && scene.children.length === 1, 'a second start changes nothing');
  const watch = (what: string, o: { addEventListener(type: 'dispose', f: () => void): void }): void => { freed.set(what, 0); o.addEventListener('dispose', () => { freed.set(what, freed.get(what)! + 1); }); };
  for (const m of meshes) { watch(m.name + '.geometry', m.geometry as never); watch(m.name + '.material', m.material as never); }
  watch('texture', meshOf(system, 'plaques').material.map! as never);
  module.dispose();
  module.dispose();
  system.dispose();
  assert.deepEqual([[...freed.values()], freed.size, scene.children.length, system.root.children.length, system.isDisposed, system.shown, running()], [Array(7).fill(1), 7, 0, 0, true, 0, null]);
  module.frame!.stream!({ frameDt: 0.016, alpha: 1, tick: 0 }); module.frame!.animate!({ frameDt: 0.016, alpha: 1, tick: 0 });
  system.updateCulling(); system.updateNight(); system.updateFonts();
  await module.init();
  assert.ok(scene.children.length === 1 && running() !== system);
  module.dispose();
});

// ---- wiring

test('22. wiring: the patch registers the module between campusTerraces and campusSportsCraft, and its group with the progressive warm-up', () => {
  const patch = readFileSync(root + PATCH, 'utf8'), modules = readFileSync(root + 'src/app/modules.ts', 'utf8'), warmup = readFileSync(root + 'src/render/detail_warmup.ts', 'utf8');
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts', 'src/render/detail_warmup.ts']);
  const lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1));
  const added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [4, 2]);
  assert.equal(added[0], "import { createModule as kuCampusPavilions } from '../places/ku_campus_pavilions/module.ts';");
  assert.equal(added[1], removed[0]!.replace(' campusTerraces, campusSportsCraft, ', ' campusTerraces, kuCampusPavilions, campusSportsCraft, '));
  assert.equal(added[2], "  ['ku_campus_pavilions', always],");
  assert.equal(added[3], removed[1]!.replace("'campus_art_sculptures', ", "'campus_art_sculptures', 'ku_campus_pavilions', "));
  assert.ok(added[1] !== removed[0] && added[3] !== removed[1]);
  if (modules.includes(added[0]!)) {
    assert.match(modules, /^export const MODULES.*campusTerraces, kuCampusPavilions, campusSportsCraft, /m);
    assert.equal(warmup.split("'ku_campus_pavilions'").length, 3, 'once in DEFERRED and once in REVEALED_TOGETHER');
  } else execFileSync('git', ['apply', '--check', PATCH], { cwd: root });
});

test('23. repository: the module is made of its six files, and no map data is in the commit', () => {
  assert.deepEqual(readdirSync(OWN).sort(), ['craft.ts', 'index.ts', 'module.ts', 'plaques.ts', 'sites.ts', 'system.ts']);
  const commitFiles = execFileSync('git', ['log', '-n', '1', '--pretty=format:', '--name-only', '--', 'src/places/ku_campus_pavilions'], { cwd: root, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
  assert.deepEqual(commitFiles.filter((f) => f.startsWith('public/data/')), []);
});
