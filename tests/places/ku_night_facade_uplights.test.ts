/**
 * GameModule 'ku_night_facade_uplights': forty lamps at the foot of ten halls against the real map, the ground that the city generator draws, the
 * deployed models of the landmarks, everything that the other modules draw or answer, and the budget of the module itself.
 * Needs public/data/world.json and public/data/nav.bin. The models of the landmarks are measured as well where public/assets is there.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AdditiveBlending, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, NormalBlending, PerspectiveCamera, Scene, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material } from 'three/webgpu';
import { allHabitatSpots } from '../../src/actors/campus_animals/catalog.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/types.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, doorways, EXTENT, furnitureOf } from '../../src/city/props/furniture.ts';
import { campusLamps } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { PLACE_BUILDING_IDS } from '../../src/contracts/place.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { TAXI_STOPS } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { ANAM_12_LANDMARKS } from '../../src/gameplay/photo_challenge/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { MURAL_SITES } from '../../src/places/anam_street_murals/sites.ts';
import { PROP_SITES as V4_SITES, PROPS as V4_PROPS } from '../../src/places/anam_v4_props_b2/sites.ts';
import { HALF_M as SCULPTURE_HALF, SCULPTURE_SITES } from '../../src/places/campus_art_sculptures/sites.ts';
import { BIKE_STATIONS, HALF_D_M as STATION_D, HALF_W_M as STATION_W } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { BUSKING_SITES, HALF_D_M as STAGE_D, HALF_W_M as STAGE_W } from '../../src/places/campus_busking/sites.ts';
import { HALF_D_M as CAT_D, HALF_W_M as CAT_W, SHELTER_SITES as CAT_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_SITES, HALF_D_M as BOOTH_D, HALF_W_M as BOOTH_W } from '../../src/places/campus_club_fair/sites.ts';
import { HALF_D_M as PANEL_D, HALF_W_M as PANEL_W, HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { HALF_D_M as FRAME_D, HALF_W_M as FRAME_W, PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { BASE_R_M as PILLAR_R, PILLAR_SITES } from '../../src/places/campus_poster_pillars/sites.ts';
import { PROP_SITES as SPORTS_PROPS } from '../../src/places/campus_sports_craft/sites.ts';
import { EXTENTS as TERRACE_EXTENTS, TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { GROUND as HOSPITAL_GROUND, KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import { PROP_SITES as CAMPUS_B5_SITES, PROPS as CAMPUS_B5_PROPS } from '../../src/places/ku_campus_props_b5/sites.ts';
import { BASE_RADIUS_M, FLAG_SITES, POLES } from '../../src/places/ku_ceremonial_flags/sites.ts';
import { HALF_D_M as STONE_D, HALF_W_M as STONE_W, MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';
import { PROP_SITES as HERO_SITES, PROPS as HERO_PROPS } from '../../src/places/ku_hero_props/sites.ts';
import { PROP_SITES as PLAZA_SITES, PROPS as PLAZA_PROPS } from '../../src/places/ku_plaza_props_b4/sites.ts';
import { PROP_SITES as KU_SITES, PROPS as KU_PROPS } from '../../src/places/ku_signature_props/sites.ts';
import { STANDS as TRIPO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import {
  BEAM_MAX_M, BEAM_SHARE, CULL_DISTANCE_M, FADE_M, FLOOR_M, HALF_D_M, HALF_W_M, HALLS, LENS, LIGHTS_FULL_AT, LIGHTS_ON_AT, LIGHT_LIMIT, MAX_DRAW_CALLS, MAX_TRIANGLES, MAX_UNEVEN_M, MIN_ANSWER_CLEARANCE_M,
  MIN_CROSSING_CLEARANCE_M, MIN_DOOR_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_NEIGHBOUR_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MODULE_NAME,
  POOL_LIFT_M, RIM_M, SKIRT_M, UPLIGHT_COUNT, UPLIGHT_SITES, WALL_GAP_M, WALL_GAP_RANGE_M, WASH_OFFSET_M, WASH_OFFSET_RANGE_M, beamHeight, buildBody, buildLens, buildWash, createKuNightFacadeUplights, createModule,
  groundOf, kelvinColour, lightStrength, rainStrength, shapeOf, tintOf, washBack, washMatrix,
} from '../../src/places/ku_night_facade_uplights/index.ts';
import type { FacadeUplightsSystem, HallId, KuNightFacadeUplightsModule, UplightSite } from '../../src/places/ku_night_facade_uplights/index.ts';
import { loadGlb } from '../actors/load.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [x: number, z: number];
type Ring = readonly (readonly number[])[];
interface Spot { readonly x: number; readonly z: number; readonly yaw: number }
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));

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
/** 0 inside the ring. */
const ringDistance = (x: number, z: number, ring: Ring): number =>
  inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity);
const closeTo = (s: P2, ring: Ring, m: number): boolean => {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of ring) { x0 = Math.min(x0, x!); x1 = Math.max(x1, x!); z0 = Math.min(z0, z!); z1 = Math.max(z1, z!); }
  return s[0] > x0 - m && s[0] < x1 + m && s[1] > z0 - m && s[1] < z1 + m;
};
const at = (s: Spot, u: number, v: number): P2 => [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
const local = (s: Spot, x: number, z: number): P2 => {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return [dx * cos - dz * sin, dx * sin + dz * cos];
};
/** Points of the whole footprint, at most 0.12 m apart, edges included. */
function plan(s: Spot): P2[] {
  const nu = Math.ceil((2 * HALF_W_M) / 0.12), nv = Math.ceil((2 * HALF_D_M) / 0.12), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(at(s, HALF_W_M * ((2 * i) / nu - 1), HALF_D_M * ((2 * k) / nv - 1)));
  return out;
}
/** Distance from a point to the footprint, 0 inside. */
function toBase(s: Spot, x: number, z: number): number {
  const [u, v] = local(s, x, z);
  return Math.hypot(Math.max(0, Math.abs(u) - HALF_W_M), Math.max(0, Math.abs(v) - HALF_D_M));
}
/** Distance from the footprint to a box of another thing, 0 where they touch. */
function toBox(s: Spot, q: Spot, x0: number, x1: number, z0: number, z1: number): number {
  let least = Infinity;
  for (const [x, z] of plan(s)) { const [u, v] = local(q, x, z); least = Math.min(least, Math.hypot(Math.max(0, x0 - u, u - x1), Math.max(0, z0 - v, v - z1))); }
  for (const [a, b] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as const) least = Math.min(least, toBase(s, ...at(q, a, b)));
  return least;
}

// ---- the map

interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const DRIVE = waysOf(file.roads.filter((r) => r.drive && !r.tunnel));
const FOOT = waysOf(file.roads.filter((r) => !r.drive && !r.tunnel));
const STEPS = waysOf(file.roads.filter((r) => r.kind === 'steps'));
const CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing'));
const WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
const TAKEN = file.areas.filter((a) => /pitch|track|construction|parking|sand|fitness|playground/.test(a.kind));
/** Lines of nav.bin on which people walk, and lanes with half their width. */
const [WALKS, LANES] = ((): [Way[], Way[]] => {
  const { nav } = world, walks: Way[] = [], lanes: Way[] = [], node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  for (let e = 0; e < nav.edgeCount; e++) {
    const flags = nav.edgesU[e * 8 + 5]!, a = node(nav.edgesU[e * 8]!), b = node(nav.edgesU[e * 8 + 1]!);
    if (flags & NavEdgeFlag.Walk) walks.push({ a, b, half: 0 });
    if (flags & NavEdgeFlag.Drive) lanes.push({ a, b, half: nav.edgesF[e * 8 + 3]! });
  }
  return [walks, lanes];
})();
/** Least distance between the footprint and the edge of any of these ways. Ways farther than 16 m away count as Infinity. */
function wayDistance(s: Spot, ways: readonly Way[]): number {
  let least = Infinity;
  for (const w of ways) if (segmentDistance(s.x, s.z, w.a, w.b) < w.half + 16) for (const [x, z] of plan(s)) least = Math.min(least, segmentDistance(x, z, w.a, w.b) - w.half);
  return least;
}

// ---- the ground as the city generator draws it

type Corner = readonly [number, number, number];
interface Facet { readonly t: readonly [Corner, Corner, Corner]; readonly material: string }
const drawnChunks = new Map<string, Map<string, Facet[]>>();
function facetsAt(x: number, z: number): readonly Facet[] {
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
/** Topmost drawn surface at a point: height and material. */
function drawnAt(x: number, z: number): { y: number; material: string } | null {
  let best: { y: number; material: string } | null = null;
  for (const { t: [a, b, c], material } of facetsAt(x, z)) {
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d, w = 1 - u - v;
    if (Math.min(u, v, w) < -1e-6) continue;
    const y = a[1] * u + b[1] * v + c[1] * w;
    if (!best || y > best.y) best = { y, material };
  }
  for (const g of HOSPITAL_GROUND) if (g.slot === 'paver' && inRing(x, z, g.ring)) { const y = world.terrainHeight(x, z) + g.lift; if (!best || y > best.y) best = { y, material: 'paver' }; }
  return best;
}

// ---- the models of the landmarks, as their builds describe them

interface Landmark { readonly id: string; readonly origin: number[]; readonly yaw: number; readonly footprint?: number[]; readonly anchors?: { id: string; kind: string; position: number[] }[]; readonly floors?: { id: string; y: number; ceilingY: number; ring: number[][] }[] }
const LANDMARKS: readonly Landmark[] = await (async () => {
  const found = new Map<string, Landmark>(), places = new URL('src/places/', ROOT);
  const dig = (o: unknown, depth: number, from: string): void => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    const q = o as Partial<Landmark>;
    if (Array.isArray(q.origin) && typeof q.yaw === 'number') found.set(from + '/' + (q.id ?? ''), q as Landmark); else for (const v of Object.values(o)) dig(v, depth + 1, from);
  };
  for (const d of readdirSync(places)) {
    const dir = new URL(d + '/generated/', places);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.endsWith('.ts') && readFileSync(new URL(f, dir), 'utf8').includes('origin')) dig({ ...(await import(new URL(f, dir).href) as object) }, 0, d + '/' + f.slice(0, -3));
  }
  return [...found].map(([id, l]) => ({ ...l, id }));
})();
const frameOf = (l: Landmark): Spot => ({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw });
/** Every door: those of the models, and the ground before the porches of the other schools, which is DOOR_ROOM_M deep already. */
const DOORS: readonly { readonly id: string; readonly at: P2 }[] = LANDMARKS.flatMap((l) => (l.anchors ?? []).filter((a) => a.kind === 'door').map((a) => ({ id: l.id + '.' + a.id, at: at(frameOf(l), a.position[0]!, a.position[2]!) })));
/** src/city/props/furniture.ts counts this much ground before the last step of a porch as its doorway. */
const DOOR_ROOM_M = 4;
const doorDistance = (s: Spot): number => {
  let least = DOORS.reduce((d, q) => Math.min(d, toBase(s, ...q.at)), Infinity);
  for (const f of ix.footprints.in(s.x - 20, s.z - 20, s.x + 20, s.z + 20)) for (const d of doorways(ix, f)) for (const [x, z] of plan(s)) {
    const u = (x - d.f.x) * d.f.rx + (z - d.f.z) * d.f.rz, w = (x - d.f.x) * d.f.nx + (z - d.f.z) * d.f.nz;
    least = Math.min(least, Math.hypot(Math.max(0, d.u0 - u, u - d.u1), Math.max(0, w - (d.out - DOOR_ROOM_M), -w)));
  }
  return least;
};

// ---- everything that answers E, and everything that the neighbours have set up

interface Named { readonly id: string; readonly at: P2 }
const named = (group: string, list: readonly { readonly id?: string; readonly title?: string; readonly at: readonly number[] }[]): Named[] => list.map((q) => ({ id: group + ' ' + (q.id ?? q.title ?? ''), at: [q.at[0]!, q.at.at(-1)!] }));
const placed = (group: string, list: readonly { readonly id: string; readonly x: number; readonly z: number }[]): Named[] => list.map((q) => ({ id: group + ' ' + q.id, at: [q.x, q.z] }));
const ANSWERS: readonly Named[] = [
  ...named('interaction', allInteractionPoints()), ...named('job', [...JOB_SPOTS, ...PRESS_SITES]), ...named('sport', SPORT_SPOTS), ...named('badge', TIGER_BADGES), ...named('shuttle', STOPS), ...named('quiz', QUIZ_SPOTS),
  ...named('tiger', TIGER_SITES), ...placed('lost', LOST_ITEMS), ...named('taxi', TAXI_STOPS), ...TAXI_STOPS.map((q) => ({ id: 'taxi sign ' + q.id, at: q.sign })), ...named('photo', ANAM_12_LANDMARKS), ...named('dog', allHabitatSpots().filter((q) => q.species === 'dog')), ...COURSES.map((q) => ({ id: 'run ' + q.id, at: q.start })),
  ...COURSES.flatMap((q) => q.checkpoints.map((p) => ({ id: 'run ' + p.name, at: p.at }))), ...placed('view', VIEW_SITES), ...placed('board', BOARD_SITES), ...placed('clock', CLOCK_SITES), ...placed('tent', BOOTH_SITES),
  ...placed('panel', HISTORY_SITES), ...placed('stage', BUSKING_SITES), ...placed('cats', CAT_SITES), ...placed('bikes', BIKE_STATIONS), ...placed('frame', PHOTO_FRAME_SITES), ...placed('hero', TRIPO_STANDS), { id: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] },
];
const nearestAnswer = (s: Spot): { readonly id: string; readonly d: number } =>
  ANSWERS.reduce((best, q) => { const d = toBase(s, ...q.at); return d < best.d ? { id: q.id, d } : best; }, { id: '', d: Infinity });

/** Outlines that the neighbours publish. Models that come from files are known by these only. */
interface Outline extends Spot { readonly id: string; readonly halfW: number; readonly halfD: number }
const outlines = (group: string, list: readonly (Spot & { readonly id: string })[], halfW: number, halfD: number): Outline[] => list.map((q) => ({ id: group + ' ' + q.id, x: q.x, z: q.z, yaw: q.yaw, halfW, halfD }));
const sized = <K extends string>(group: string, list: readonly (Spot & { readonly id: string; readonly kind: K })[], sizes: Readonly<Record<K, { readonly width: number; readonly depth: number }>>): Outline[] =>
  list.map((q) => ({ id: group + ' ' + q.id, x: q.x, z: q.z, yaw: q.yaw, halfW: sizes[q.kind].width / 2, halfD: sizes[q.kind].depth / 2 }));
const OUTLINES: readonly Outline[] = [
  ...allCampusMonumentSites().map((q) => ({ ...q, id: 'campus_monuments ' + q.id })),
  ...outlines('campus_photo_frames', PHOTO_FRAME_SITES, FRAME_W, FRAME_D), ...outlines('campus_history_walk', HISTORY_SITES, PANEL_W, PANEL_D), ...outlines('campus_club_fair', BOOTH_SITES, BOOTH_W, BOOTH_D),
  ...outlines('campus_cat_shelters', CAT_SITES, CAT_W, CAT_D), ...outlines('campus_busking', BUSKING_SITES, STAGE_W, STAGE_D), ...outlines('campus_bike_stations', BIKE_STATIONS, STATION_W, STATION_D),
  ...outlines('campus_boards', BOARD_SITES, 1.1, 0.4), ...outlines('campus_viewpoints', VIEW_SITES, 0.8, 0.8), ...outlines('campus_clocks', CLOCK_SITES.map((q) => ({ id: q.id, x: q.x, z: q.z, yaw: 0 })), 0.7, 0.7),
  ...sized('ku_signature_props', KU_SITES, KU_PROPS), ...sized('anam_v4_props_b2', V4_SITES, V4_PROPS), ...sized('ku_hero_props', HERO_SITES, HERO_PROPS), ...sized('ku_plaza_props_b4', PLAZA_SITES, PLAZA_PROPS),
  ...outlines('campus_sports_craft', SPORTS_PROPS.map((q) => ({ id: q.id, x: q.x, z: q.z, yaw: 0 })), 0.6, 0.6), ...outlines('weather_life', UMBRELLA_STAND_SITES.map((q) => ({ id: q.id, x: q.x, z: q.z, yaw: 0 })), 0.4, 0.4),
  ...outlines('campus_art_sculptures', SCULPTURE_SITES, SCULPTURE_HALF, SCULPTURE_HALF), ...outlines('campus_poster_pillars', PILLAR_SITES, PILLAR_R, PILLAR_R), ...sized('ku_campus_props_b5', CAMPUS_B5_SITES, CAMPUS_B5_PROPS),
  ...outlines('ku_college_monoliths', MONOLITH_SITES, STONE_W, STONE_D), ...MURAL_SITES.map((q) => ({ id: 'anam_street_murals ' + q.id, x: q.x, z: q.z, yaw: q.yaw, halfW: q.width / 2, halfD: 0.1 })),
  ...FLAG_SITES.flatMap((q) => POLES.map((p) => { const [x, z] = at(q, p.u, 0); return { id: 'ku_ceremonial_flags ' + q.id + ' ' + p.id, x, z, yaw: q.yaw, halfW: BASE_RADIUS_M, halfD: BASE_RADIUS_M }; })),
  ...TERRACE_SITES.map((q) => ({ id: 'campus_terraces ' + q.id, x: q.x, z: q.z, yaw: q.yaw, halfW: TERRACE_EXTENTS[q.kind].halfW, halfD: TERRACE_EXTENTS[q.kind].halfD })),
  ...TRIPO_STANDS.map((q) => ({ id: 'tripo_heroes ' + q.id, x: q.x, z: q.z, yaw: q.turn, halfW: q.base === 'plinth' ? 3.2 : 1.2, halfD: q.base === 'plinth' ? 3.2 : 0.8 })),
  ...HOSPITAL_PROPS.map((q) => { const { foot } = HOSPITAL_KINDS[q.kind]!; return { id: 'hospital_district ' + q.kind, x: q.x, z: q.z, yaw: q.yaw, halfW: foot[0]!, halfD: foot[1]! }; }),
];
function nearestOutline(s: Spot): { readonly id: string; readonly d: number } {
  let best = { id: '', d: Infinity };
  for (const q of OUTLINES) {
    if (Math.hypot(q.x - s.x, q.z - s.z) > best.d + 8) continue;
    const d = toBox(s, q, -q.halfW, q.halfW, -q.halfD, q.halfD);
    if (d < best.d) best = { id: q.id, d };
  }
  return best;
}

/** Trees, shrubs, beds, lamps, poles, benches, racks and boards of the city around a spot. */
interface Thing { readonly what: string; readonly x: number; readonly z: number }
const thingsAt = new Map<string, readonly Thing[]>();
function cityAround(s: Spot): Thing[] {
  const out: Thing[] = [];
  for (const key of new Set([-16, 0, 16].flatMap((a) => [-16, 0, 16].map((b) => chunkOf(s.x + a, s.z + b))))) {
    let list = thingsAt.get(key);
    if (!list) {
      const found: Thing[] = [], add = (what: string, x: number, z: number): void => { found.push({ what, x, z }); }, { trees, props } = cityThings(ix, key);
      for (const t of [...trees, ...treesOf(ix, key)]) add('a tree', t.x, t.z);
      for (const p of props) add('a ' + p.kind, p.x, p.z);
      for (const p of furnitureOf(ix, key)) for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) add('a ' + p.kind, ...at(p, u * EXTENT[p.kind][0], v * EXTENT[p.kind][1]));
      for (const q of shrubsOf(ix, key)) add('a shrub', q[0], q[2]);
      for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.25) for (const w of [BED_GAP, BED_GAP + BED_DEPTH / 2, BED_GAP + BED_DEPTH]) add('a bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w);
      for (const p of campusLamps(ix)) if (chunkOf(p.x, p.z) === key) add('a campus lamp', p.x, p.z);
      for (const p of world.points) if (p.kind !== 'crossing' && chunkOf(p.position.x, p.position.z) === key) add('a ' + p.kind, p.position.x, p.position.z);
      thingsAt.set(key, (list = found));
    }
    for (const q of list) if (Math.abs(q.x - s.x) < 16 && Math.abs(q.z - s.z) < 16) out.push(q);
  }
  return out;
}

const relief = (s: Spot): number => { const y = plan(s).map(([x, z]) => world.ground(x, z)?.y ?? Number.NaN); return Math.max(...y) - Math.min(...y); };
/** How far the drawn ground lies from the ground that the module asks for, at the worst point below the base. */
const drawnGap = (s: Spot): number => Math.max(...plan(s).map(([x, z]) => Math.abs((drawnAt(x, z)?.y ?? Infinity) - world.ground(x, z)!.y)));

/** Everything on the map that a lamp at this spot would be in the way of. Empty for a good spot. own: the hall whose wall it lights. */
function problems(s: Spot, own: string): string[] {
  const out: string[] = [], body = plan(s);
  for (const b of file.buildings) if (b.id !== own && closeTo([s.x, s.z], b.ring, 1) && body.some(([x, z]) => ringDistance(x, z, b.ring) < 0.5)) out.push('at the wall of another building');
  if (doorDistance(s) < MIN_DOOR_CLEARANCE_M || body.some(([x, z]) => beforeDoor(ix, x, z, 0))) out.push('before a door');
  if (Math.min(wayDistance(s, DRIVE), wayDistance(s, LANES)) < MIN_ROAD_CLEARANCE_M) out.push('at the carriageway');
  if (wayDistance(s, CROSSINGS) < MIN_CROSSING_CLEARANCE_M) out.push('at a crossing');
  if (wayDistance(s, STEPS) < MIN_STAIR_CLEARANCE_M || body.some(([x, z]) => onSteps(ix, x, z, MIN_STAIR_CLEARANCE_M) || world.ground(x, z)?.surface === 'stairs')) out.push('at stairs');
  if (body.some(([x, z]) => ix.open(x, z)) || file.holes.some((h) => closeTo([s.x, s.z], h.ring, 8) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (WET.some((a) => closeTo([s.x, s.z], a.ring, 8) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at water');
  if (wayDistance(s, WALKS) < MIN_WALK_LINE_CLEARANCE_M) out.push('on a walking line');
  if (TAKEN.some((a) => closeTo([s.x, s.z], a.ring, 2) && body.some(([x, z]) => inRing(x, z, a.ring)))) out.push('on a pitch or in a parking bay');
  return out;
}
const problemsOf = (s: UplightSite): string[] => problems(s, HALLS[s.hall].building);

// ---- the models of the halls as they are deployed

interface Face { readonly slot: string; /** three corners in the frame of a lamp */ readonly p: Float64Array }
const LEAVES = /leafage|leafbody|leaf$|bark|blade|hedge|\/bed$/;
/** Panes that let the eye through, lettering, and pieces that stand in for rooms. */
const THIN = /clear|decal/;
const MODEL_ROOTS = ['campus/', 'landmarks/'].map((d) => new URL('public/assets/' + d, ROOT));
const lodFiles = (name: string): URL[] => {
  const find = (d: URL): URL[] => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? find(new URL(e.name + '/', d)) : e.name === name ? [new URL(e.name, d)] : [])) : []);
  return MODEL_ROOTS.flatMap(find);
};
const MODELS = lodFiles('lod0.glb');
const SKIP = MODELS.length > 0 ? false : 'public/assets is not there';
const folderOf = (u: URL): string => u.pathname.split('/').at(-2)!;

/** All triangles of the deployed models that come within reach of a lamp, in the frame of that lamp. */
const surveyed = new Map<string, Promise<Map<string, { readonly own: Face[]; readonly others: (Face & { readonly model: string })[] }>>>();
const REACH = { u: 2.6, v: 2.4, low: -1, high: 9 } as const;
function survey(level: 'lod0' | 'lod1'): Promise<Map<string, { readonly own: Face[]; readonly others: (Face & { readonly model: string })[] }>> {
  let done = surveyed.get(level);
  if (!done) surveyed.set(level, done = (async () => {
    const out = new Map(UPLIGHT_SITES.map((s) => [s.id, { own: [] as Face[], others: [] as (Face & { model: string })[] }]));
    const corners = [new Vector3(), new Vector3(), new Vector3()] as const;
    for (const l of LANDMARKS) {
      const near = UPLIGHT_SITES.filter((s) => Math.hypot(l.origin[0]! - s.x, l.origin[2]! - s.z) < 200);
      const url = lodFiles(level + '.glb').find((u) => l.id.split('/').includes(folderOf(u)));
      if (near.length === 0 || !url) continue;
      const { scene } = await loadGlb(url.pathname.split('/public/assets/')[1]!), name = folderOf(url);
      scene.position.set(l.origin[0]!, l.origin[1]!, l.origin[2]!);
      scene.rotation.y = l.yaw;
      scene.updateMatrixWorld(true);
      scene.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const slot = (o.material as Material).name, p = (o.geometry as BufferGeometry).getAttribute('position'), list = (o.geometry as BufferGeometry).index;
        if (THIN.test(slot)) return;
        for (let i = 0; i + 2 < (list?.count ?? p.count); i += 3) {
          corners.forEach((q, k) => q.fromBufferAttribute(p, list ? list.getX(i + k) : i + k).applyMatrix4(o.matrixWorld));
          const [a, b, c] = corners, x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
          for (const s of near) {
            if (x0 > s.x + 4 || x1 < s.x - 4 || z0 > s.z + 4 || z1 < s.z - 4) continue;
            const q = new Float64Array(9);
            corners.forEach((w, k) => { const [u, v] = local(s, w.x, w.z); q.set([u, w.y - s.y, v], k * 3); });
            const span = (k: number): [number, number] => [Math.min(q[k]!, q[k + 3]!, q[k + 6]!), Math.max(q[k]!, q[k + 3]!, q[k + 6]!)], [us, ys, vs] = [span(0), span(1), span(2)];
            if (us[0] > REACH.u || us[1] < -REACH.u || ys[0] > REACH.high || ys[1] < REACH.low || vs[0] > REACH.v || vs[1] < -REACH.v) continue;
            if (s.hall === name) out.get(s.id)!.own.push({ slot, p: q }); else out.get(s.id)!.others.push({ slot, p: q, model: name });
          }
        }
      });
    }
    return out;
  })());
  return done;
}
/** Where a line through (a, b) along an axis meets the faces. axis 1: from above, a = u and b = v. axis 2: from the front, a = u and b = y. */
function meets(faces: readonly Face[], axis: 1 | 2, a: number, b: number): { readonly d: number; readonly slot: string }[] {
  const w = axis === 1 ? 2 : 1, out: { d: number; slot: string }[] = [];
  for (const { p, slot } of faces) {
    const det = (p[3 + w]! - p[6 + w]!) * (p[0]! - p[6]!) + (p[6]! - p[3]!) * (p[w]! - p[6 + w]!);
    if (Math.abs(det) < 1e-10) continue;
    const s = ((p[3 + w]! - p[6 + w]!) * (a - p[6]!) + (p[6]! - p[3]!) * (b - p[6 + w]!)) / det, t = ((p[6 + w]! - p[w]!) * (a - p[6]!) + (p[0]! - p[6]!) * (b - p[6 + w]!)) / det;
    if (Math.min(s, t, 1 - s - t) > -1e-7) out.push({ d: s * p[axis]! + t * p[3 + axis]! + (1 - s - t) * p[6 + axis]!, slot });
  }
  return out.sort((x, y) => y.d - x.d);
}
/** Outermost face behind the front of the bezel at a height. */
const wallAt = (faces: readonly Face[], u: number, y: number): { readonly d: number; readonly slot: string } | undefined => meets(faces, 2, u, y).find((q) => q.d < HALF_D_M);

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
async function shown(v = view()): Promise<{ v: View; mod: KuNightFacadeUplightsModule; system: FacadeUplightsSystem }> {
  const mod = createKuNightFacadeUplights(v.services);
  await mod.init();
  return { v, mod, system: mod.system! };
}
/** All forty lamps, whatever the distance. */
const EVERYWHERE = Number.NaN;
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const cornersOf = (g: BufferGeometry, m: Matrix4): Vector3[] => { const p = g.getAttribute('position'); return Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i).applyMatrix4(m)); };

// ---- places

test('01. ku_night_facade_uplights is a module of its own, init() may run twice, and its group stands at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'ku_night_facade_uplights');
  await mod.init();
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.position.toArray(), roots[0]!.scale.toArray()], [[0, 0, 0], [1, 1, 1]]);
  mod.dispose();
});

test('02. ten halls of world.json, by number, name and eaves, with three to five lamps each and 36 to 44 in all', () => {
  assert.deepEqual(Object.values(HALLS).map((h) => h.name), ['본관', '중앙도서관', '인촌기념관', '백주년기념삼성관', 'LG-POSCO경영관', '현대자동차경영관', 'SK미래관', '정경관', '4.18기념관', '과학도서관']);
  assert.ok(UPLIGHT_COUNT === UPLIGHT_SITES.length && UPLIGHT_COUNT >= 36 && UPLIGHT_COUNT <= 44, UPLIGHT_COUNT + ' lamps');
  assert.equal(new Set(UPLIGHT_SITES.map((s) => s.id)).size, UPLIGHT_COUNT);
  for (const [id, h] of Object.entries(HALLS)) {
    const b = file.buildings.find((q) => q.id === h.building), n = UPLIGHT_SITES.filter((s) => s.hall === id).length;
    assert.ok(b && b.name === h.mapName && b.name.includes(h.name), id + ' and ' + b?.name);
    assert.equal(b.roofY, h.roofY, id);
    assert.ok(n >= 3 && n <= 5, id + ' has ' + n);
  }
  assert.equal(new Set(Object.values(HALLS).map((h) => h.building)).size, 10);
});

test('03. every lamp stands at the edge of its own hall and lights that hall, not a neighbour', () => {
  for (const s of UPLIGHT_SITES) {
    const ring = file.buildings.find((b) => b.id === HALLS[s.hall].building)!.ring;
    const edge = ring.reduce((d, a, i) => Math.min(d, segmentDistance(s.x, s.z, a, ring[(i + 1) % ring.length]!)), Infinity);
    // The towers of 중앙도서관 stand 3.2 m before the outline of the map, and the walls of 본관 up to 2 m behind it.
    assert.ok(edge < 4, s.id + ' is ' + edge.toFixed(2) + ' m from the outline');
    assert.ok(inRing(...at(s, 0, -6), ring), s.id + ' looks away from its hall');
    assert.ok(!inRing(...at(s, 0, 4), ring), s.id + ' stands inside its hall');
    const other = file.buildings.filter((b) => b.name && b.area > 600 && b.id !== HALLS[s.hall].building).reduce((d, b) => Math.min(d, ringDistance(s.x, s.z, b.ring)), Infinity);
    assert.ok(other > edge, s.id + ' stands closer to another hall');
  }
  // Mutation: turned around, the beam would shine away from the wall.
  const s = UPLIGHT_SITES[0]!, ring = file.buildings.find((b) => b.id === HALLS[s.hall].building)!.ring;
  assert.ok(!inRing(...at({ ...s, yaw: s.yaw + Math.PI }, 0, -6), ring));
});

test('04. bezels stand 0.28 to 0.45 m from the wall and parallel to it, and beams hang 0.06 to 0.10 m before the outermost stone', async () => {
  assert.deepEqual([[...WALL_GAP_RANGE_M], [...WASH_OFFSET_RANGE_M]], [[0.28, 0.45], [0.06, 0.1]]);
  assert.ok(WALL_GAP_M >= WALL_GAP_RANGE_M[0] && WALL_GAP_M <= WALL_GAP_RANGE_M[1] && WALL_GAP_M - HALF_D_M > 0.2);
  assert.ok(WASH_OFFSET_M >= WASH_OFFSET_RANGE_M[0] && WASH_OFFSET_M <= WASH_OFFSET_RANGE_M[1]);
  const { v, mod, system } = await shown(), [body, , wash] = system.meshes, m = new Matrix4();
  v.camera.position.x = EVERYWHERE;
  system.reset();
  UPLIGHT_SITES.forEach((s, i) => {
    assert.ok(s.relief >= 0 && s.relief <= 0.2, s.id);
    body!.getMatrixAt(i, m);
    for (const p of cornersOf(body!.geometry, m)) {
      const [u, w] = local(s, p.x, p.z);
      assert.ok(Math.abs(u) <= HALF_W_M + 1e-3 && Math.abs(w) <= HALF_D_M + 1e-3, s.id + ': the bezel is turned out of its place');
    }
    wash!.getMatrixAt(i, m);
    const part = wash!.geometry.getAttribute('aPart');
    cornersOf(wash!.geometry, m).forEach((p, k) => {
      const [u, w] = local(s, p.x, p.z), fromWall = w + WALL_GAP_M;
      assert.ok(Math.abs(Math.abs(u) - s.halfW) < 1e-3, s.id);
      if (part.getZ(k) === 0) assert.ok(Math.abs(fromWall - s.relief - WASH_OFFSET_M) < 1e-3, s.id + ': the beam hangs ' + (fromWall - s.relief).toFixed(3) + ' m before the stone');
      else assert.ok(fromWall > 0.05 && fromWall < WASH_OFFSET_M + s.relief + s.pool + 1e-3, s.id);
    });
  });
  mod.dispose();
});

test('05. no beam is higher than 7.5 m or than 72 % of its wall, and none comes near the eaves', async () => {
  assert.deepEqual([BEAM_MAX_M, BEAM_SHARE], [7.5, 0.72]);
  const { v, mod, system } = await shown(), wash = system.meshes[2]!, m = new Matrix4();
  v.camera.position.x = EVERYWHERE;
  system.reset();
  UPLIGHT_SITES.forEach((s, i) => {
    const { roofY } = file.buildings.find((b) => b.id === HALLS[s.hall].building)!, high = beamHeight(s);
    assert.equal(high, Math.min(7.5, (roofY - s.y) * 0.72), s.id);
    assert.ok(high >= 5, s.id + ' lights only ' + high.toFixed(1) + ' m');
    wash.getMatrixAt(i, m);
    const top = Math.max(...cornersOf(wash.geometry, m).map((p) => p.y));
    assert.ok(top < roofY - 1.5 && top - s.y < 7.5 + POOL_LIFT_M + 0.2, s.id + ' ends ' + (roofY - top).toFixed(2) + ' m below the eaves');
  });
  assert.ok(UPLIGHT_SITES.some((s) => beamHeight(s) < 7.5) && UPLIGHT_SITES.some((s) => beamHeight(s) === 7.5), 'both rules are at work');
  // Mutation: a beam of the full height would pass the eaves of 4.18기념관, and a wall that ends below the lamp gets no beam.
  const low = UPLIGHT_SITES.find((s) => s.hall === 'memorial_418')!;
  assert.ok(low.y + 7.5 > HALLS.memorial_418.roofY && beamHeight({ hall: 'memorial_418', y: 14 }) === 0);
  mod.dispose();
});

/** What a lamp finds behind it, metres and shares. */
interface Wall { /** from the middle of the bezel to the wall at its foot */ readonly gap: number; /** from the sheet of light to the outermost stone behind it */ readonly free: number; readonly glass: number; /** rows without a wall */ readonly empty: number }
function wallBehind(s: UplightSite, faces: readonly Face[], halfW = s.halfW): Wall {
  let foot = -Infinity, out = -Infinity, stone = 0, glass = 0, rows = 0, empty = 0;
  for (let u = -0.36; u <= 0.361; u += 0.06) for (let y = 0.1; y < 1.3; y += 0.1) foot = Math.max(foot, wallAt(faces, u, y)?.d ?? -Infinity);
  for (let y = 0.08; y < beamHeight(s); y += 0.1) {
    let seen = 0, n = 0;
    for (let u = -halfW; u <= halfW + 1e-6; u += 0.05) {
      const q = wallAt(faces, u, y);
      n++;
      if (!q) continue;
      out = Math.max(out, q.d);
      if (q.d > -WALL_GAP_M - 0.6) seen++;
      if (/glass|curtain/.test(q.slot)) glass++; else stone++;
    }
    rows++;
    if (seen < n * 0.7) empty++;
  }
  return { gap: -foot, free: -washBack(s) - out, glass: glass / (stone + glass), empty: empty / rows };
}
const wrong = (w: Wall): string[] => [
  ...(Math.abs(w.gap - WALL_GAP_M) < 0.012 && w.gap >= WALL_GAP_RANGE_M[0] && w.gap <= WALL_GAP_RANGE_M[1] ? [] : ['stands ' + w.gap.toFixed(3) + ' m from the wall']),
  ...(w.free >= WASH_OFFSET_RANGE_M[0] - 0.003 && w.free <= WASH_OFFSET_RANGE_M[1] + 0.003 ? [] : ['hangs ' + w.free.toFixed(3) + ' m before the stone']),
  ...(w.glass <= 0.25 ? [] : ['shines on glass']), ...(w.empty <= 0.03 ? [] : ['has no wall behind it']),
];
test('06. on the deployed models: the wall is where the site says, nothing cuts through a beam, and it falls on stone', { skip: SKIP }, async () => {
  const near = await survey('lod0'), far = await survey('lod1'), stones = (id: string, from: typeof near): Face[] => from.get(id)!.own.filter((f) => !LEAVES.test(f.slot));
  for (const s of UPLIGHT_SITES) {
    assert.deepEqual(wrong(wallBehind(s, stones(s.id, near))), [], s.id);
    // The plainer model for the distance may end a little further in, but it must not come through the beam either.
    const w = wallBehind(s, stones(s.id, far));
    assert.ok(w.free > 0.03 && w.gap >= WALL_GAP_RANGE_M[0] && w.gap <= WALL_GAP_RANGE_M[1], s.id + ' and lod1: ' + [w.gap, w.free].map((q) => q.toFixed(3)).join());
  }
  // Mutation: a wall that comes 5 cm forward, a beam wide enough to reach the windows beside a pillar, and a lamp before no wall at all.
  const s = UPLIGHT_SITES.find((q) => q.id === 'samsung_centennial_2')!, faces = stones(s.id, near), closer = faces.map((f) => ({ slot: f.slot, p: f.p.map((q, k) => (k % 3 === 2 ? q + 0.05 : q)) }));
  assert.equal(wrong(wallBehind(s, closer)).length, 2);
  assert.ok(wallBehind(s, faces, 2.2).glass > 0.25 && wrong(wallBehind(s, faces, 2.2)).includes('shines on glass'));
  assert.ok(wrong(wallBehind(s, faces.filter((f) => f.p[1]! < 3))).includes('has no wall behind it'));
});

/** Lamps that stand on the paving of a landmark, which lies over the ground of the city. */
const ON_PAVING = new Set(['main_hall_1', 'main_hall_2', 'main_hall_3', 'main_hall_4', 'central_library_1', 'central_library_2', 'sk_future_1', 'sk_future_2', 'sk_future_3', 'memorial_418_1', 'memorial_418_2', 'memorial_418_3']);
/** Points of a bezel, and how far the drawn ground lies above its plane there. */
const unevenness = (s: UplightSite, ground: (u: number, v: number) => number): number[] => {
  const out: number[] = [];
  for (let i = -4; i <= 4; i++) for (let k = -2; k <= 2; k++) { const u = (i / 4) * HALF_W_M, v = (k / 2) * HALF_D_M; out.push(ground(u, v) - groundOf(s, u, v)); }
  return out;
};
test('07. bezels lie flat in the ground that the city generator draws: it never rises over the glass, and no gap opens below', () => {
  for (const s of UPLIGHT_SITES) {
    const over = unevenness(s, (u, v) => drawnAt(...at(s, u, v))?.y ?? (ON_PAVING.has(s.id) ? groundOf(s, u, v) : Number.NaN));
    assert.ok(Math.max(...over) < FLOOR_M, s.id + ': the ground rises over the lamp by ' + Math.max(...over).toFixed(3));
    if (ON_PAVING.has(s.id)) continue;
    assert.ok(Math.min(...over) > -2 * MAX_UNEVEN_M && Math.min(...over) > -SKIRT_M + 0.05, s.id + ': the ground lies ' + Math.min(...over).toFixed(3) + ' below');
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) assert.ok(Math.abs(world.ground(...at(s, u * HALF_W_M, v * HALF_D_M))!.y - groundOf(s, u * HALF_W_M, v * HALF_D_M)) < 2 * MAX_UNEVEN_M, s.id);
  }
  // Mutation: a level bezel would miss sloping ground by more than its glass lies above it.
  assert.ok(UPLIGHT_SITES.some((s) => Math.abs(s.slopeU) * HALF_W_M > FLOOR_M && Math.abs(s.slopeV) * HALF_D_M > FLOOR_M));
});

test('08. on the deployed models: lamps on paving lie on that paving, and nothing of any landmark covers a lamp or stands beside it', { skip: SKIP }, async () => {
  let paved = 0;
  for (const [id, { own, others }] of await survey('lod0')) {
    const s = UPLIGHT_SITES.find((q) => q.id === id)!, all = [...own, ...others], over: number[] = [];
    for (let i = -4; i <= 4; i++) for (let k = -2; k <= 2; k++) {
      const u = (i / 4) * HALF_W_M, v = (k / 2) * HALF_D_M, plane = s.slopeU * u + s.slopeV * v;
      const hits = meets(all, 1, u, v).filter((q) => q.d < 3).map((q) => q.d - plane), city = (drawnAt(...at(s, u, v))?.y ?? -Infinity) - s.y - plane;
      assert.ok(hits.every((h) => h < FLOOR_M), id + ' lies below something at ' + Math.max(...hits).toFixed(2) + ' m');
      over.push(Math.max(city, ...hits));
    }
    if (ON_PAVING.has(id)) { paved++; assert.ok(Math.min(...over) > -0.02, id + ' floats by ' + (-Math.min(...over)).toFixed(3)); }
    // Seen from the side: no wall, planter or hedge in the 0.35 m around the front and the ends of a bezel.
    for (const { p, slot, ...f } of all) for (let a = 0; a <= 12; a++) for (let b = 0; b <= 12 - a; b++) {
      const c = 12 - a - b, [u, y, v] = [0, 1, 2].map((k) => (p[k]! * a + p[3 + k]! * b + p[6 + k]! * c) / 12) as [number, number, number];
      if (y - s.slopeU * u - s.slopeV * v < 0.2 || y > 2 || v < -HALF_D_M) continue;
      const d = Math.hypot(Math.max(0, Math.abs(u) - HALF_W_M), Math.max(0, v - HALF_D_M));
      // Blades of grass may lean over the granite.
      assert.ok(d > (/blade/.test(slot) ? 0 : 0.12), id + ' is ' + d.toFixed(2) + ' m from ' + ((f as { model?: string }).model ?? 'its own hall') + ' ' + slot);
    }
  }
  assert.equal(paved, ON_PAVING.size);
});

test('09. doors, carriageways, crossings, stairs, openings, water, walking lines and other buildings stay free', () => {
  assert.ok(MIN_DOOR_CLEARANCE_M >= 2 && MIN_ROAD_CLEARANCE_M >= 1 && MIN_WALK_LINE_CLEARANCE_M >= 0.5 && MIN_CROSSING_CLEARANCE_M >= 2);
  assert.ok(file.holes.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000 && LANES.length > 1000 && DOORS.length >= 30);
  for (const s of UPLIGHT_SITES) assert.deepEqual(problemsOf(s), [], s.id);
});

test('10. mutation: the checks notice lamps that were moved to a bad spot', () => {
  const bad = (x: number, z: number, yaw = 0.4): string[] => problems({ x, z, yaw }, ''), middle = (w: Way): P2 => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
  assert.ok(bad(-166, -140).includes('at the wall of another building'));
  assert.ok(bad(...middle(DRIVE[0]!)).includes('at the carriageway'));
  assert.ok(bad(...middle(CROSSINGS[0]!)).includes('at a crossing'));
  assert.ok(bad(...middle(STEPS[0]!)).includes('at stairs'));
  assert.ok(bad(-60, -45).includes('at an opening'));
  assert.ok(bad(-57, 80).includes('at water'));
  assert.ok(bad(...middle(WALKS.find((w) => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) > 5)!)).includes('on a walking line'));
  assert.ok(bad(...DOORS[0]!.at).includes('before a door'));
  for (const s of UPLIGHT_SITES) {
    const w = WALKS.reduce((a, b) => (segmentDistance(s.x, s.z, a.a, a.b) < segmentDistance(s.x, s.z, b.a, b.b) ? a : b));
    assert.ok(problems({ ...s, x: middle(w)[0], z: middle(w)[1] }, HALLS[s.hall].building).includes('on a walking line'), s.id);
  }
});

test('11. trees, lamps, poles, benches, racks, boards, shrubs and beds of the city stay clear', () => {
  let seen = 0;
  for (const s of UPLIGHT_SITES) for (const t of cityAround(s)) {
    const d = toBase(s, t.x, t.z);
    if (d < 16) seen++;
    assert.ok(d >= MIN_PROP_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + t.what);
  }
  assert.ok(seen > 40, seen + ' things nearby');
});

test('12. name stones, photo arches, flagpoles, murals, props and every spot that answers E keep their distance', () => {
  for (const group of ['ku_college_monoliths', 'campus_photo_frames', 'ku_ceremonial_flags', 'anam_street_murals', 'ku_plaza_props_b4', 'ku_signature_props', 'ku_hero_props', 'campus_monuments', 'campus_boards', 'campus_clocks', 'campus_history_walk', 'campus_bike_stations', 'campus_terraces', 'weather_life', 'campus_art_sculptures', 'campus_poster_pillars', 'ku_campus_props_b5'])
    assert.ok(OUTLINES.some((q) => q.id.startsWith(group + ' ') && [q.x, q.z, q.yaw, q.halfW, q.halfD].every(Number.isFinite)), group + ' is looked at');
  for (const s of UPLIGHT_SITES) {
    const q = nearestAnswer(s), o = nearestOutline(s);
    assert.ok(q.d >= MIN_ANSWER_CLEARANCE_M, s.id + ' is ' + q.d.toFixed(2) + ' m from ' + q.id);
    assert.ok(o.d >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + o.d.toFixed(2) + ' m from ' + o.id);
    for (const t of UPLIGHT_SITES) if (t !== s) assert.ok(Math.hypot(t.x - s.x, t.z - s.z) > 2, s.id + ' and ' + t.id);
  }
  // Mutation: a lamp below a name stone is noticed.
  assert.equal(nearestOutline({ ...UPLIGHT_SITES[0]!, x: MONOLITH_SITES[0]!.x, z: MONOLITH_SITES[0]!.z }).d, 0);
});

/** Modules that need the files of their models, a page or a build by Vite. What they put on the map is checked in 08, 09 and 12. */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);
/** The least distance from any bezel to what a triangle covers between ankle and head, and to which lamp. */
function nearestLamp(a: Vector3, b: Vector3, c: Vector3): { readonly d: number; readonly id: string; readonly met: number } {
  const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
  let best = { d: Infinity, id: '' }, met = 0;
  for (const s of UPLIGHT_SITES) {
    if (!(x0 < s.x + 3 && x1 > s.x - 3 && z0 < s.z + 3 && z1 > s.z - 3)) continue;
    met++;
    const n = Math.min(600, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.15)));
    for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
      const w = n - u - v, x = (a.x * u + b.x * v + c.x * w) / n, z = (a.z * u + b.z * v + c.z * w) / n, y = (a.y * u + b.y * v + c.y * w) / n;
      if (Math.abs(x - s.x) > 3 || Math.abs(z - s.z) > 3 || y < s.y + 0.06 || y > s.y + 2) continue;
      const d = toBase(s, x, z);
      if (d < best.d) best = { d, id: s.id };
    }
  }
  return { ...best, met };
}
/** campus_flora has set two stone urns before the tower of 본관. The beams rise behind them, and the lamps keep this much clear. */
const BEHIND_URNS = new Set(['main_hall_2', 'main_hall_3']), URN_CLEARANCE_M = 0.35;
test('13. nothing that any other module of the game draws near the ground comes within 0.6 m of a bezel', async () => {
  const names = [...text('src/app/modules.ts').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((m) => m[1]!).filter((n) => !n.endsWith(MODULE_NAME));
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), ball = new Sphere(), drew = new Set<string>();
  const close = new Map<string, number>();
  let met = 0;
  for (const name of names) {
    const v = view();
    // Culling must not hide anything from this test.
    v.camera.position.set(EVERYWHERE, 20, EVERYWHERE);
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
      const g = o.geometry as BufferGeometry, p = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      if (!p) return;
      drew.add(name);
      g.computeBoundingSphere();
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        const { center: c, radius: r } = ball.copy(g.boundingSphere!).applyMatrix4(m);
        if (Number.isFinite(r) && !UPLIGHT_SITES.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < r + 5)) continue;
        for (let k = 0; k + 2 < (list?.count ?? p.count); k += 3) {
          corners.forEach((q, j) => q.fromBufferAttribute(p, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          // Paint and leaves lie on the ground, garlands hang above.
          const near = nearestLamp(...corners);
          met += near.met;
          if (near.d < (BEHIND_URNS.has(near.id) && name.endsWith('campus_flora') ? URN_CLEARANCE_M : MIN_NEIGHBOUR_CLEARANCE_M)) close.set(near.id + ' and ' + o.name + ' of ' + name, Math.min(near.d, close.get(near.id + ' and ' + o.name + ' of ' + name) ?? Infinity));
        }
      }
    });
    mod.dispose();
  }
  assert.deepEqual([...close], []);
  for (const name of ['ku_college_monoliths', 'ku_ceremonial_flags', 'anam_street_murals', 'campus_photo_frames', 'campus_monuments', 'campus_boards', 'campus_history_walk', 'campus_flora', 'campus_arch_detail', 'landmark_craft', 'night_campus']) assert.ok(drew.has('places/' + name), name + ' was asked');
  assert.ok(drew.size >= 30 && met > 0, drew.size + ' modules, ' + met + ' triangles near a lamp');
});

test('14. halls that already have beams of campus_arch_detail are not lit a second time', () => {
  // That module draws the beams of all halls that the city builds itself. Ours are built by their own modules, which it leaves out.
  for (const h of Object.values(HALLS)) assert.ok(PLACE_BUILDING_IDS.includes(h.building), h.name + ' would get two sets of beams');
  assert.match(text('src/places/campus_arch_detail/classify.ts'), /PLACE_ID_SET/);
});

// ---- budget

test('15. budget: three draw calls, no light, no shadow casting, no collider, and no port besides scene, camera and environment', async () => {
  const { v, mod, system } = await shown();
  assert.ok(MAX_DRAW_CALLS === 3 && system.meshes.length === 3);
  let drawables = 0;
  system.root.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    drawables++;
    assert.ok(o instanceof InstancedMesh && !Array.isArray(o.material), o.name + ' is one draw call');
  });
  assert.equal(drawables, 3);
  assert.deepEqual(system.meshes.map((m) => m.name), ['body', 'lens', 'wash'].map((n) => MODULE_NAME + '.' + n));
  const stats = system.stats();
  assert.deepEqual([stats.drawCalls, stats.pointLightCount, stats.colliderCount], [3, 0, 0]);
  for (let i = 0; i < 5; i++) { mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); }
  assert.deepEqual([mod.tick, mod.frame!.ui], [undefined, undefined], 'no E and no HUD');
  mod.dispose();
  assert.deepEqual([...v.touched], [], 'neither physics nor input, HUD, events, assets or save');
  for (const f of ['sites', 'geometry', 'materials', 'craft', 'module', 'index']) assert.doesNotMatch(text('src/places/ku_night_facade_uplights/' + f + '.ts'), /PointLight\(|SpotLight\(|Math\.random|Date\.now|performance\.now|fetch\(|physics\.|assets\.|\.(png|jpe?g|webp|glb|ktx2)\b/, f);
});

test('16. forty lamps, beams and glass included, stay below 4000 triangles', async () => {
  assert.equal(MAX_TRIANGLES, 4000);
  const { v, mod, system } = await shown(), counted = system.meshes.reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3 * m.instanceMatrix.count, 0);
  v.environment.night = 1;
  v.camera.position.x = EVERYWHERE;
  system.reset();
  assert.equal(system.meshes[0]!.instanceMatrix.count, UPLIGHT_COUNT);
  assert.ok(counted <= MAX_TRIANGLES, counted + ' triangles');
  assert.deepEqual([system.stats().triangles, system.stats().visibleTriangles], [counted, counted]);
  mod.dispose();
});

test('17. no mesh needs more than eight vertex buffers, the most that WebGPU takes', async () => {
  const { mod, system } = await shown();
  // The matrices of the instances take one more.
  for (const m of system.meshes) assert.ok(new Set(Object.values(m.geometry.attributes)).size + 1 <= 8, m.name);
  mod.dispose();
});

// ---- shape of the lamp

test('18. a low bezel with clean faces: everything to be seen lies over the ground and below the rim, and all faces look outwards', () => {
  const body = buildBody(), lens = buildLens();
  let bottom = 0, granite = 0;
  for (const g of [body, lens]) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), list = g.index, v = [new Vector3(), new Vector3(), new Vector3()] as const, a = new Vector3(), b = new Vector3();
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      assert.ok([x, y, z].every(Number.isFinite) && Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-3);
      assert.ok(Math.abs(x) <= HALF_W_M + 1e-6 && Math.abs(z) <= HALF_D_M + 1e-6 && y <= RIM_M + 1e-6, [x, y, z].join());
      if (y < 0) { bottom++; assert.ok(Math.abs(y + SKIRT_M) < 1e-6 && (Math.abs(Math.abs(x) - HALF_W_M) < 1e-6 || Math.abs(Math.abs(z) - HALF_D_M) < 1e-6), 'only the skirt goes into the ground'); }
      else { granite++; assert.ok(y >= FLOOR_M - 1e-6, 'the paving would hide a part at ' + y); }
    }
    for (let i = 0; i < (list?.count ?? p.count); i += 3) {
      v.forEach((q, k) => q.fromBufferAttribute(p, list ? list.getX(i + k) : i + k));
      const face = a.subVectors(v[1], v[0]).cross(b.subVectors(v[2], v[0]));
      assert.ok(face.length() > 1e-9, 'a face without area');
      assert.ok(face.normalize().dot(b.fromBufferAttribute(n, list ? list.getX(i) : i)) > 0.6, 'a face is turned inside out');
      assert.ok(face.y > -0.75, 'a face looks down');
    }
    g.dispose();
  }
  assert.ok(bottom > 0 && granite > 0 && LENS.y >= FLOOR_M && LENS.y + LENS.dome < RIM_M, 'the glass lies below the rim');
  assert.ok(RIM_M <= 0.03, 'nobody trips over it');
});

test('19. the sheets are two rectangles: one stands on the ground before the wall, one lies over the bezel and ends before kerbs', async () => {
  const wash = buildWash(), p = wash.getAttribute('position'), part = wash.getAttribute('aPart');
  assert.equal(p.count, 8);
  for (let i = 0; i < 8; i++) assert.deepEqual([part.getX(i), part.getY(i)], [p.getX(i), part.getZ(i) ? p.getZ(i) : p.getY(i)]);
  // Seen from before the wall and from above. A sheet that is turned round would not be drawn.
  const list = wash.index!, v = [new Vector3(), new Vector3(), new Vector3()] as const, n = wash.getAttribute('normal');
  for (let i = 0; i < list.count; i += 3) {
    v.forEach((q, k) => q.fromBufferAttribute(p, list.getX(i + k)));
    const face = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize(), ground = part.getZ(list.getX(i));
    assert.deepEqual([face.x, face.y, face.z].map(Math.round), [0, ground, 1 - ground], 'face ' + i / 3);
    assert.ok(face.dot(new Vector3().fromBufferAttribute(n, list.getX(i))) > 0.99);
  }
  wash.dispose();
  const m = new Matrix4(), g = buildWash();
  for (const s of UPLIGHT_SITES) {
    assert.ok(s.pool > washBack(s) && s.pool <= 1.2, s.id);
    for (const q of cornersOf(g, washMatrix(s, m)).slice(4)) { const [u, v] = local(s, q.x, q.z), over = q.y - groundOf(s, u, v); assert.ok(over > RIM_M && over < 0.05, s.id + ': the light lies ' + over.toFixed(3) + ' m over the ground'); }
    // Above the drawn ground where there is light to be seen.
    if (!ON_PAVING.has(s.id)) for (let v = -HALF_D_M; v < s.pool - washBack(s) - 0.05; v += 0.1) for (const u of [-0.3, 0, 0.3]) assert.ok(drawnAt(...at(s, u, v))!.y < groundOf(s, u, v) + POOL_LIFT_M, s.id + ': the ground hides its light');
  }
  g.dispose();
});

// ---- light

test('20. up to night 0.42 nothing shines and the beams are not even drawn', async () => {
  assert.ok(LIGHTS_ON_AT >= 0.4 && LIGHTS_ON_AT === 0.42 && LIGHTS_FULL_AT === 0.85);
  const { v, mod, system } = await shown(), wash = system.meshes[2]!;
  for (const dark of [0, 0.1, 0.2, 0.3, 0.39, 0.399, 0.4, 0.42, -1, Number.NaN]) {
    v.environment.night = 1;
    mod.frame!.animate!(FRAME);
    assert.equal(wash.visible, true);
    v.environment.night = dark;
    mod.frame!.animate!(FRAME);
    assert.deepEqual([system.stats().night, wash.visible, system.stats().visibleDrawCalls], [0, false, 2], 'night ' + dark);
    // The noon rain does not light them either.
    v.environment.rain = 1;
    mod.frame!.animate!(FRAME);
    mod.frame!.stream!(FRAME);
    assert.deepEqual([system.stats().night, wash.visible], [0, false]);
    v.environment.rain = 0;
  }
  // Everything that shines is multiplied by the same uniform.
  const materials = text('src/places/ku_night_facade_uplights/materials.ts');
  for (const line of ['body.emissiveNode', 'lens.emissiveNode', 'wash.opacityNode']) assert.match(materials.split('\n').find((l) => l.includes(line + ' ='))!, /mul\(uNight\)/, line);
  mod.dispose();
});

test('21. between 0.42 and 0.85 the light comes up softly, and never jumps', async () => {
  const { v, mod, system } = await shown(), at21 = (night: number): number => { v.environment.night = night; mod.frame!.animate!(FRAME); return system.stats().night; };
  let last = 0;
  for (let n = 0.42; n <= 1.0001; n += 0.01) { const now = at21(n); assert.ok(now >= last && now - last < 0.04, n.toFixed(2) + ': ' + now); last = now; }
  assert.ok(at21(0.43) > 0 && at21(0.43) < 0.01 && Math.abs(at21(0.635) - 0.5) < 1e-6 && at21(0.84) < 1);
  assert.deepEqual([at21(0.85), at21(1), at21(9)], [1, 1, 1]);
  assert.equal(system.meshes[2]!.visible, true);
  assert.equal(at21(0), 0, 'dark again in the morning');
  assert.equal(lightStrength(undefined), 0);
  mod.dispose();
});

const BEAMS = UPLIGHT_SITES.map((s) => ({ halfW: s.halfW, height: beamHeight(s), pool: s.pool }));
test('22. rain adds a little light at the foot and on the ground, stays there while the ground is wet, and never overexposes', async () => {
  const { v, mod, system } = await shown(), rainAt = (rain: number, wetness: number): number => { Object.assign(v.environment, { night: 1, rain, wetness }); mod.frame!.animate!(FRAME); return system.stats().rain; };
  assert.deepEqual([rainAt(0, 0), rainAt(1, 0), rainAt(5, 0), rainAt(Number.NaN, 0)], [0, 1, 1, 0]);
  assert.ok(rainAt(0, 1) > 0.5 && rainAt(0, 1) < 1 && rainAt(0.4, 0.1) === 0.4 && rainStrength(undefined, undefined) === 0);
  assert.equal(system.stats().night, 1, 'rain leaves the lamps alone');
  mod.dispose();
  const whole = (b: (typeof BEAMS)[number], from: number, to: number, ground: boolean, rain: number): number => { let sum = 0; for (let x = -1; x <= 1; x += 0.1) for (let t = from; t <= to; t += 0.02) sum += shapeOf(b, x, t, ground, 1, rain); return sum; };
  for (const b of BEAMS) {
    const foot = whole(b, 0, 0.2, false, 1) / whole(b, 0, 0.2, false, 0), top = whole(b, 0.6, 1, false, 1) / whole(b, 0.6, 1, false, 0), pool = whole(b, 0, 1, true, 1) / whole(b, 0, 1, true, 0);
    assert.ok(foot > 1.02 && foot < 1.2 && top >= 1 && top < 1.02 && foot > top, [foot, top].join());
    assert.ok(pool > 1.8 && pool < 3.5, 'on the ground ' + pool);
    for (const rain of [0, 0.5, 1]) for (let x = -1; x <= 1; x += 0.05) for (let t = 0; t <= 1; t += 0.02) for (const ground of [false, true]) { const l = shapeOf(b, x, t, ground, 1, rain); assert.ok(l >= 0 && l < LIGHT_LIMIT && LIGHT_LIMIT <= 1, 'light ' + l); }
  }
});

test('23. a beam is brightest low over the lamp, widens and fades upwards, and no edge of a sheet can be seen', () => {
  for (const b of BEAMS) {
    const middle = (y: number): number => shapeOf(b, 0, y / b.height, false, 1, 0);
    assert.ok(middle(0.5) > 0.4 && middle(0.5) > middle(2) && middle(2) > middle(4) && middle(4) > middle(5) && middle(0) < middle(0.5) / 2, 'along the wall');
    assert.ok(middle(b.height * 0.5) > 0.1, 'it still reaches the middle of the wall');
    const wide = (t: number): number => { const half = shapeOf(b, 0, t, false, 1, 0) / 2; for (let x = 0; x <= 1; x += 0.005) if (shapeOf(b, x, t, false, 1, 0) < half) return x; return 1; };
    assert.ok(wide(0.6) > wide(0.1), 'it widens');
    for (let k = 0; k <= 1; k += 0.05) {
      assert.ok(shapeOf(b, 1, k, false, 1, 1) < 1e-9 && shapeOf(b, -1, k, false, 1, 1) < 1e-9 && shapeOf(b, k, 1, false, 1, 1) < 1e-9, 'on the wall');
      assert.ok(shapeOf(b, 1, k, true, 1, 1) < 1e-9 && shapeOf(b, k, 1, true, 1, 1) < 1e-9, 'on the ground');
    }
    assert.equal(shapeOf(b, 0.1, 0.1, false, 0, 1), 0);
  }
});

test('24. warm light of 2700 to 3000 K, and a touch of crimson on one or two halls', async () => {
  assert.deepEqual(Object.values(HALLS).filter((h) => h.hue === 'accent').map((h) => h.name), ['본관', '4.18기념관']);
  for (const [id, h] of Object.entries(HALLS) as [HallId, (typeof HALLS)[HallId]][]) {
    const [r, g, b] = tintOf(id);
    assert.ok(h.kelvin >= 2700 && h.kelvin <= 3000, id);
    assert.ok(r === 1 && g > b && b > 0 && g < 0.7 && g > 0.25, id + ' ' + [r, g, b].join());
    if (h.hue === 'accent') for (const o of Object.keys(HALLS) as HallId[]) if (HALLS[o].hue === 'warm') assert.ok(tintOf(o)[1] > g + 0.1 && tintOf(o)[2] > b, id + ' is redder than ' + o);
  }
  const [warm, cool] = [kelvinColour(2700), kelvinColour(6000)];
  assert.ok(Math.abs(warm[1] - 0.4) < 0.03 && Math.abs(warm[2] - 0.1) < 0.03 && cool[1] > 0.8 && cool[2] > 0.7);
  // Every lamp carries the colour of its own hall, and the beam its own size.
  const { v, mod, system } = await shown();
  v.camera.position.x = EVERYWHERE;
  system.reset();
  for (const mesh of system.meshes) { const tint = mesh.geometry.getAttribute('aTint'); UPLIGHT_SITES.forEach((s, i) => tintOf(s.hall).forEach((c, k) => assert.ok(Math.abs(tint.getComponent(i, k) - c) < 1e-6, s.id))); }
  const beam = system.meshes[2]!.geometry.getAttribute('aBeam');
  UPLIGHT_SITES.forEach((s, i) => assert.ok(Math.abs(beam.getX(i) - s.halfW) < 1e-6 && Math.abs(beam.getY(i) - beamHeight(s)) < 1e-5 && Math.abs(beam.getZ(i) - s.pool) < 1e-6, s.id));
  mod.dispose();
});

test('25. node materials for WebGPU: beams are added to the picture, write no depth and take no fog, and nothing is loaded', async () => {
  const { mod, system } = await shown(), { body, lens, wash, uNight, uRain } = system.materials;
  assert.ok(body instanceof MeshStandardNodeMaterial && lens instanceof MeshStandardNodeMaterial && wash instanceof MeshBasicNodeMaterial);
  assert.deepEqual([wash.transparent, wash.depthWrite, wash.depthTest, wash.blending, wash.fog], [true, false, true, AdditiveBlending, false]);
  for (const m of [body, lens]) assert.deepEqual([m.transparent, m.depthWrite, m.blending], [false, true, NormalBlending], m.name);
  assert.ok(body.colorNode && body.roughnessNode && body.metalnessNode && body.emissiveNode && lens.colorNode && lens.emissiveNode && wash.colorNode && wash.opacityNode);
  assert.deepEqual([body.map, lens.map, wash.map, wash.positionNode], [null, null, null, null]);
  assert.deepEqual([uNight.value, uRain.value], [0, 0]);
  mod.dispose();
});

// ---- life

test('26. lamps beyond 160 m on the ground plane are left out, and the others keep their place, colour and size', async () => {
  assert.equal(CULL_DISTANCE_M, 160);
  assert.ok(FADE_M[0] < FADE_M[1] && FADE_M[1] < CULL_DISTANCE_M, 'the light has faded before a lamp is left out');
  const { v, mod, system } = await shown(), m = new Matrix4(), p = new Vector3();
  v.environment.night = 1;
  mod.frame!.animate!(FRAME);
  for (const s of UPLIGHT_SITES.filter((_, i) => i % 3 === 0)) for (const [d, on] of [[159.9, true], [160.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const want = UPLIGHT_SITES.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 160);
    assert.equal(want.includes(s), on, s.id);
    assert.deepEqual(system.visibleUplights.map((q) => q.id), want.map((q) => q.id));
    for (const mesh of system.meshes) {
      assert.deepEqual([mesh.count, mesh.visible], [want.length, want.length > 0]);
      const tint = mesh.geometry.getAttribute('aTint');
      want.forEach((q, i) => {
        mesh.getMatrixAt(i, m);
        const [x, z] = at(q, 0, mesh.name.endsWith('wash') ? -washBack(q) : 0);
        p.setFromMatrixPosition(m);
        assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-3 && Math.abs(tint.getY(i) - tintOf(q.hall)[1]) < 1e-6, q.id);
        assert.ok(mesh.boundingBox!.containsPoint(p) && mesh.boundingSphere!.containsPoint(p), q.id + ' is in the box');
        if (mesh.name.endsWith('wash')) assert.ok(Math.abs(mesh.geometry.getAttribute('aBeam').getX(i) - q.halfW) < 1e-6, q.id);
      });
    }
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(FRAME);
  assert.ok(system.stats().visibleDrawCalls === 0 && system.stats().visibleTriangles === 0 && system.meshes.every((q) => !q.visible));
  v.environment.night = 0.9;
  mod.frame!.animate!(FRAME);
  assert.equal(system.stats().visibleDrawCalls, 0, 'nightfall far away draws nothing');
  v.camera.position.x = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(system.stats().visibleUplights, 0, 'a broken camera keeps the last picture');
  mod.dispose();
});

test('27. a frame allocates nothing, also while lamps come and go and night falls', async () => {
  const { v, mod } = await shown(), { stream, animate } = mod.frame!;
  let turn = 0;
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 100 === 0) { turn++; v.camera.position.x = turn % 2 ? 90 : -180; v.environment.night = turn % 2 ? 1 : 0; v.environment.rain = turn % 3 ? 0 : 1; } stream!(FRAME); animate!(FRAME); }
    return process.memoryUsage().heapUsed - from;
  };
  for (let i = 0; i < 100; i++) run(1000);
  // Runs so short that the collector hardly ever comes by and hides what was made. The middle one is safe from a run in which it did.
  const grown = Array.from({ length: 41 }, () => run(1000)).sort((a, b) => a - b)[20]!;
  // One object of 16 bytes in every frame, the smallest there is, would come to 16 kB.
  assert.ok(grown < 12_000, grown + ' bytes');
  mod.dispose();
});

test('28. two starts give the same numbers bit for bit, and reset() goes back to the present hour and place', async () => {
  const [a, b] = [await shown(), await shown()];
  a.system.meshes.forEach((m, k) => {
    const o = b.system.meshes[k]!;
    assert.deepEqual(m.instanceMatrix.array, o.instanceMatrix.array, m.name);
    for (const [name, q] of Object.entries(m.geometry.attributes)) assert.deepEqual((q as { array: unknown }).array, (o.geometry.getAttribute(name) as { array: unknown }).array, m.name + ' ' + name);
  });
  const before = a.system.stats();
  a.v.camera.position.set(5000, 0, 5000);
  a.mod.frame!.stream!(FRAME);
  a.v.camera.position.copy(b.v.camera.position);
  a.mod.reset!(7);
  assert.deepEqual(a.system.stats(), before);
  assert.deepEqual(a.system.meshes[0]!.instanceMatrix.array, b.system.meshes[0]!.instanceMatrix.array);
  a.v.environment.night = 1;
  a.mod.reset!(7);
  assert.ok(a.system.stats().night === 1 && a.system.meshes[2]!.visible);
  a.mod.dispose();
  b.mod.dispose();
});

test('29. dispose() frees every geometry and material once, may run twice, and the module can start again', async () => {
  const { v, mod, system } = await shown(), things = new Set<BufferGeometry | Material | InstancedMesh>();
  for (const m of system.meshes) for (const t of [m, m.geometry, m.material as Material]) things.add(t);
  assert.equal(things.size, 9);
  const freed = new Map<object, number>();
  for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed.set(t, (freed.get(t) ?? 0) + 1); });
  mod.dispose();
  assert.ok(system.isDisposed && freed.size === 9, 'the module frees its system');
  mod.dispose();
  system.dispose();
  assert.deepEqual([...things].map((t) => freed.get(t)), Array.from({ length: 9 }, () => 1));
  assert.equal(v.scene.children.length, 0);
  assert.equal(mod.system, null);
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); mod.reset!(1); system.updateCulling(); system.updateLight(); system.reset();
  assert.ok(system.isDisposed && system.stats().disposed && system.stats().visibleUplights === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  mod.dispose();
});

test('30. the wiring adds one import and one entry right behind nightCampus, and nothing else', () => {
  const rel = 'patches/w28_ku_night_facade_uplights_wiring.patch', lines = text(rel).split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  const line = "import { createModule as kuNightFacadeUplights } from '../places/ku_night_facade_uplights/module.ts';";
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace(' nightCampus, ', ' nightCampus, kuNightFacadeUplights, '));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('kuNightFacadeUplights')) assert.ok(modules.includes(line) && / nightCampus, kuNightFacadeUplights,/.test(modules));
  else execFileSync('git', ['apply', '--check', rel], { cwd: ROOT, stdio: 'pipe' });
});
