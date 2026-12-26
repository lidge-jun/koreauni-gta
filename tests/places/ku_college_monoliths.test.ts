/**
 * GameModule 'ku_college_monoliths': twelve name stones against the real map, the ground that the city generator draws, the models of the
 * landmarks, everything that the other modules draw or answer, and the budget of the module itself.
 * Needs public/data/world.json and public/data/nav.bin. The collision meshes of the landmarks are read as well where public/assets is there.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, PerspectiveCamera, Scene, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardMaterial, Texture } from 'three/webgpu';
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
import { PROP_SITES as V4_SITES, PROPS as V4_PROPS } from '../../src/places/anam_v4_props_b2/sites.ts';
import { BIKE_STATIONS, HALF_D_M as STATION_D, HALF_W_M as STATION_W } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { BUSKING_SITES, HALF_D_M as STAGE_D, HALF_W_M as STAGE_W } from '../../src/places/campus_busking/sites.ts';
import { HALF_D_M as CAT_D, HALF_W_M as CAT_W, SHELTER_SITES as CAT_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_SITES, HALF_D_M as BOOTH_D, HALF_W_M as BOOTH_W } from '../../src/places/campus_club_fair/sites.ts';
import { HALF_D_M as PANEL_D, HALF_W_M as PANEL_W, HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { HALF_D_M as FRAME_D, HALF_W_M as FRAME_W, PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { PROP_SITES as SPORTS_PROPS } from '../../src/places/campus_sports_craft/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { GROUND as HOSPITAL_GROUND, KINDS as HOSPITAL_KINDS, PROPS as HOSPITAL_PROPS } from '../../src/places/hospital_district/generated/district.ts';
import { PROP_SITES as HERO_SITES, PROPS as HERO_PROPS } from '../../src/places/ku_hero_props/sites.ts';
import { PROP_SITES as PLAZA_SITES, PROPS as PLAZA_PROPS } from '../../src/places/ku_plaza_props_b4/sites.ts';
import { PROP_SITES as KU_SITES, PROPS as KU_PROPS } from '../../src/places/ku_signature_props/sites.ts';
import { STANDS as TRIPO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import {
  ATLAS_H, ATLAS_W, COURSE_M, CULL_DISTANCE_M, HALF_D_M, HALF_W_M, HEADLINE, HUG_M, LEAN, LIGHTS_FULL_AT, LIGHTS_ON_AT, MAX_BUILDING_DISTANCE_M, MAX_DRAW_CALLS, MAX_FOOT_GAP_M, MAX_RELIEF_M,
  MIN_ANSWER_CLEARANCE_M, MIN_CROSSING_CLEARANCE_M, MIN_DOOR_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_MODEL_CLEARANCE_M, MIN_NEIGHBOUR_CLEARANCE_M, MIN_PATH_CLEARANCE_M, MIN_PROP_CLEARANCE_M,
  MIN_ROAD_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALK_LINE_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MODULE_NAME, MONOLITH_COUNT, MONOLITH_H_M, MONOLITH_SITES, PLATE, PLATE_PART,
  ROW_PX, SKIRT_M, STONE, createKuCollegeMonoliths, createModule, createPlaqueAtlas, englishLines, groundShift, lightStrength, pointOf, sectionAt,
} from '../../src/places/ku_college_monoliths/index.ts';
import type { KuCollegeMonolithsModule } from '../../src/places/ku_college_monoliths/index.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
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
const ringsAround = (s: Spot, m: number): Ring[] => [...ix.footprints.in(s.x - m, s.z - m, s.x + m, s.z + m).map((f) => f.ring), ...file.buildings.filter((b) => closeTo([s.x, s.z], b.ring, m)).map((b) => b.ring)];
const wallDistance = (s: Spot): number => ringsAround(s, 14).reduce((d, r) => plan(s).reduce((e, [x, z]) => Math.min(e, ringDistance(x, z, r)), d), Infinity);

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
/** The box around the long wall beside 안암로 also holds the ground before and behind it. */
const BOXED = LANDMARKS.filter((l) => l.footprint?.length === 4 && !l.id.startsWith('campus_gates/anam_wall'));
/** Distance from the footprint to the ground that the nearest model of a landmark covers, and which one that is. */
function nearestModel(s: Spot): { readonly id: string; readonly d: number } {
  let best = { id: '', d: Infinity };
  for (const l of BOXED) {
    const [x0, x1, z0, z1] = l.footprint as [number, number, number, number], [u, v] = local(frameOf(l), s.x, s.z);
    if (Math.hypot(Math.max(0, x0 - u, u - x1), Math.max(0, z0 - v, v - z1)) > best.d + 2) continue;
    const d = toBox(s, frameOf(l), x0, x1, z0, z1);
    if (d < best.d) best = { id: l.id, d };
  }
  return best;
}
/** Every door: those of the models, and the ground before the porches of the other schools, which is DOOR_ROOM_M deep already. */
const DOORS: readonly { readonly id: string; readonly at: P2 }[] = LANDMARKS.flatMap((l) => (l.anchors ?? []).filter((a) => a.kind === 'door').map((a) => ({ id: l.id + '.' + a.id, at: at(frameOf(l), a.position[0]!, a.position[2]!) })));
/** src/city/props/furniture.ts counts this much ground before the last step of a porch as its doorway. */
const DOOR_ROOM_M = 4;
const doorDistance = (s: Spot): number => {
  let least = DOORS.reduce((d, q) => Math.min(d, toBase(s, ...q.at)), Infinity);
  for (const f of ix.footprints.in(s.x - 20, s.z - 20, s.x + 20, s.z + 20)) for (const d of doorways(ix, f)) for (const [x, z] of plan(s)) {
    const u = (x - d.f.x) * d.f.rx + (z - d.f.z) * d.f.rz, w = (x - d.f.x) * d.f.nx + (z - d.f.z) * d.f.nz;
    least = Math.min(least, Math.hypot(Math.max(0, d.u0 - u, u - d.u1), Math.max(0, w - (d.out - DOOR_ROOM_M))));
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

/** Everything on the map that a stone at this spot would be in the way of. Empty for a good spot. */
function problems(s: Spot): string[] {
  const out: string[] = [], body = plan(s);
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null) || wallDistance(s) < MIN_WALL_CLEARANCE_M) out.push('at a wall');
  if (doorDistance(s) < MIN_DOOR_CLEARANCE_M || body.some(([x, z]) => beforeDoor(ix, x, z, 0))) out.push('before a door');
  if (Math.min(wayDistance(s, DRIVE), wayDistance(s, LANES)) < MIN_ROAD_CLEARANCE_M) out.push('at the carriageway');
  if (wayDistance(s, CROSSINGS) < MIN_CROSSING_CLEARANCE_M) out.push('at a crossing');
  if (wayDistance(s, STEPS) < MIN_STAIR_CLEARANCE_M || body.some(([x, z]) => onSteps(ix, x, z, MIN_STAIR_CLEARANCE_M) || world.ground(x, z)?.surface === 'stairs')) out.push('at stairs');
  if (body.some(([x, z]) => ix.open(x, z)) || file.holes.some((h) => closeTo([s.x, s.z], h.ring, 8) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (WET.some((a) => closeTo([s.x, s.z], a.ring, 8) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (wayDistance(s, FOOT) < MIN_PATH_CLEARANCE_M) out.push('on a footpath');
  if (wayDistance(s, WALKS) < MIN_WALK_LINE_CLEARANCE_M) out.push('on a walking line');
  if (TAKEN.some((a) => closeTo([s.x, s.z], a.ring, 2) && body.some(([x, z]) => inRing(x, z, a.ring)))) out.push('on a pitch or in a parking bay');
  if (nearestModel(s).d < MIN_MODEL_CLEARANCE_M) out.push('on the ground of a landmark');
  if (!(relief(s) <= MAX_RELIEF_M)) out.push('on a slope');
  return out;
}

/** What the deployed models really cover, measured in public/assets: lod0.glb and collision.bin together, in the frame of each model. x0, x1, z0, z1. */
const MEASURED: Readonly<Record<string, readonly [number, number, number, number]>> = {
  central_plaza: [-81.3, 80, -85, 46], main_gate: [-11.4, 11.4, -5.6, 0.1], main_hall: [-37.6, 37.6, -20.8, 4.4], anam_station: [-60.5, 44.7, -17.8, 18.8],
  memorial_418: [-13.9, 31.3, -2.2, 28.7], shop_bunsik: [0, 8.6, -1.1, 12], shop_cu: [-0.8, 9.2, -1.3, 14.6], shop_waffle: [-5.4, 17.9, -1.1, 17.3],
  student_union: [-1.1, 58.9, -8.2, 26.8], business_main: [-46.8, 36.3, -28, 21.2], hyundai_motor: [-19.7, 23.7, -55, 31.4], inchon_hall: [-35.8, 35.8, -65.1, 22.3],
  anam_wall: [-109.9, 175.4, -23.9, -6.9], beophu: [-11.9, 9.2, -41.5, 3.6], bugaksan_gate: [-39.9, 4.2, -2.1, 7.5], haesong: [-14.2, 14.2, -24, 9.4],
  jeonghu: [-5.2, 7.9, -46, 4.1], science_north: [-6.3, 5.4, -22.1, 22.1], science_south: [-6.7, 6.5, -15.9, 0.7], hana_square: [-121, 62.4, -54.8, 0],
  science_library: [-57.7, 57.7, -3.4, 40.1], atrium: [-17.3, 18.6, -20, 9.5], college: [-44.7, 57.9, -29.8, 32.1], moonsook: [-24.1, 23.8, -25, 2.4],
  nursing: [-36, 23.5, -38.9, 7.7], pharmacies: [-20.3, 19.9, -12.9, 1.8], walks: [-21.4, 28.7, -59.4, 40.8], humanities_hall: [-28.8, 35.7, -34.5, 5.1],
  jeonggyeong: [-10.1, 10.1, -82, 13.6], media_hall: [-33.3, 29.1, -47, 24.6], piville: [-12.5, 38.2, -13.4, 13.1], central_library: [-25.3, 39.3, -64.3, 8.6],
  lg_posco: [-52.4, 33.9, -58.8, 2.3], science_plaza: [-72, 63.2, -60.9, 93], samsung_centennial: [-56.6, 34, -54.9, 5.4], sk_future: [-32.2, 72.1, -84.1, 3.7],
};
/**
 * The boxes of these models hold free ground as well: the square before 경영본관, the lawn over the cellar of 하나스퀘어, and the corner between
 * the ramp and the back door of 정경관. Test 04 keeps to the outline that their builds name, and test 09 looks at their real triangles.
 */
const OPEN_GROUND: ReadonlySet<string> = new Set(['business_main', 'hana_square', 'jeonggyeong']);
const partOf = (id: string): string => Object.keys(MEASURED).find((k) => id.split('/').includes(k)) ?? '';

// ---- a scene without a browser

interface View { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number }; readonly touched: Set<string> }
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
async function shown(v = view()): Promise<{ v: View; mod: KuCollegeMonolithsModule }> {
  const mod = createKuCollegeMonoliths(v.services);
  await mod.init();
  return { v, mod };
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };

// ---- places

test('01. ku_college_monoliths is a module of its own, init() may run twice, and its group stands at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'ku_college_monoliths');
  await mod.init();
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.position.toArray(), roots[0]!.scale.toArray()], [[0, 0, 0], [1, 1, 1]]);
  mod.dispose();
});

test('02. twelve stones name twelve buildings of world.json, and each stands beside its own', () => {
  assert.deepEqual(MONOLITH_SITES.map((s) => [s.index, s.name, s.english]), [
    [0, '중앙도서관', 'Central Library'], [1, '정경관', 'College of Political Science & Economics'], [2, '문과대학', 'College of Liberal Arts'], [3, '경영본관', 'Korea University Business School'],
    [4, 'CJ법학관', 'School of Law'], [5, 'SK미래관', 'SK Future Hall'], [6, '백주년기념삼성관', 'Centennial Memorial Samsung Hall'], [7, '하나과학관', 'Hana Science Hall'],
    [8, '공학관', 'College of Engineering'], [9, '생명과학관', 'College of Life Sciences'], [10, '과학도서관', 'Science Library'], [11, '화정체육관', 'Hwajeong Tiger Dome'],
  ]);
  assert.deepEqual([MONOLITH_COUNT, new Set(MONOLITH_SITES.map((s) => s.id)).size, new Set(MONOLITH_SITES.map((s) => s.building)).size], [12, 12, 12]);
  for (const s of MONOLITH_SITES) {
    const b = file.buildings.find((q) => q.id === s.building);
    assert.ok(b && b.name === s.mapName && b.name.includes(s.name), s.id + ' and ' + b?.name);
    const own = Math.min(...plan(s).map(([x, z]) => ringDistance(x, z, b.ring)));
    assert.ok(own >= MIN_WALL_CLEARANCE_M && own <= MAX_BUILDING_DISTANCE_M, s.id + ' is ' + own.toFixed(2) + ' m from ' + b.name);
    // Nobody may take the stone for the sign of another named hall.
    for (const o of file.buildings) if (o !== b && o.name && o.area > 600) assert.ok(Math.min(...plan(s).map(([x, z]) => ringDistance(x, z, o.ring))) > own - 1.5, s.id + ' stands closer to ' + o.name);
  }
  // Mutation: with the numbers of two buildings exchanged, the distance gives it away.
  assert.ok(ringDistance(MONOLITH_SITES[0]!.x, MONOLITH_SITES[0]!.z, file.buildings.find((q) => q.id === MONOLITH_SITES[1]!.building)!.ring) > MAX_BUILDING_DISTANCE_M);
});

/** Distance to the nearest point of a walking line from which the plate can be read. */
function walkInFront(s: Spot): number {
  let least = Infinity;
  for (const w of WALKS) if (segmentDistance(s.x, s.z, w.a, w.b) < 16) for (let i = 0, n = Math.max(1, Math.ceil(Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) / 0.25)); i <= n; i++) {
    const [u, v] = local(s, w.a[0] + ((w.b[0] - w.a[0]) * i) / n, w.a[1] + ((w.b[1] - w.a[1]) * i) / n);
    if (v > 1 && Math.abs(u) < 1.2 * v) least = Math.min(least, Math.hypot(u, v));
  }
  return least;
}
/** What stands between the plate and readers up to 6.5 m away, who come from the sides as well. */
const hiding = (s: Spot): string[] => cityAround(s).filter((t) => { const [u, v] = local(s, t.x, t.z); return v > 0 && v < 6.5 && Math.abs(u) < (/tree|lamp|pole|board|totem/i.test(t.what) ? 0.9 + 0.3 * v : v < 3.5 ? 0.85 : 0); }).map((t) => t.what);
test('03. people walk past the front of every stone, and nothing stands between them and the plate', () => {
  for (const s of MONOLITH_SITES) {
    assert.ok(walkInFront(s) <= 12, s.id + ': nobody walks past the plate');
    for (let v = HALF_D_M + 0.2; v <= 3.5; v += 0.2) for (const u of [-0.8, 0, 0.8]) {
      const [x, z] = at(s, u, v), g = world.ground(x, z);
      assert.ok(g && world.buildingAt(x, z) === null && !ix.open(x, z) && !['water', 'indoor', 'stairs'].includes(g.surface), s.id + ' has no room before it');
      assert.ok(Math.abs(g.y - world.ground(s.x, s.z)!.y) < 0.13 * v + 0.05, s.id + ': the ground before it is steep');
    }
    assert.deepEqual(hiding(s), [], s.id);
  }
  // Mutation: this lawn beside 정경관 is free, but the path runs behind the back of the stone.
  const lonely = { x: -312.5, z: 81.5, yaw: -2.399 };
  assert.ok(problems(lonely).length === 0 && walkInFront(lonely) > 12);
  // Mutation: at this spot before 중앙도서관 a tree of the row along the path stands in the view.
  const shaded = { x: 18, z: -261.5, yaw: 0.862 };
  assert.ok(problems(shaded).length === 0 && hiding(shaded).includes('a tree'));
});

test('04. walls, doors, carriageways, crossings, stairs, openings, water, footpaths, walking lines and the ground of the landmarks stay free', () => {
  assert.ok(MIN_WALL_CLEARANCE_M >= 1.8 && MIN_DOOR_CLEARANCE_M >= 3.5 && MIN_ROAD_CLEARANCE_M >= 1.5 && MIN_WALK_LINE_CLEARANCE_M >= 1.5);
  assert.ok(file.holes.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000 && LANES.length > 1000 && DOORS.length >= 30 && BOXED.length >= 25);
  for (const s of MONOLITH_SITES) {
    assert.deepEqual(problems(s), [], s.id);
    for (const [x, z] of plan(s)) {
      const g = world.ground(x, z);
      assert.ok(g && Number.isFinite(g.y) && ['grass', 'stone'].includes(g.surface), s.id + ' on ' + g?.surface);
    }
  }
});

test('05. mutation: the checks notice stones that were moved to a bad spot', () => {
  const bad = (x: number, z: number, yaw = 0.4): string[] => problems({ x, z, yaw });
  const middle = (w: Way): P2 => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
  assert.ok(bad(-166, -140).includes('at a wall'));
  assert.ok(bad(...middle(DRIVE[0]!)).includes('at the carriageway'));
  assert.ok(bad(...middle(CROSSINGS[0]!)).includes('at a crossing'));
  assert.ok(bad(...middle(STEPS[0]!)).includes('at stairs'));
  assert.ok(bad(-60, -45).includes('at an opening'));
  assert.ok(bad(-57, 80).includes('at water'));
  assert.ok(bad(...middle(WALKS.find((w) => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) > 5)!)).includes('on a walking line'));
  assert.ok(bad(...DOORS[0]!.at).includes('before a door'));
  assert.ok(bad(-150, -75).includes('on a slope'));
  // This lawn is empty on the map, but the model of 중앙광장 lays a raised terrace over it.
  assert.deepEqual(bad(-48.5, 6, 0.765), ['on the ground of a landmark']);
  // Every stone pushed into its own building, or out to the middle of the nearest walking line.
  for (const s of MONOLITH_SITES) {
    const ring = file.buildings.find((b) => b.id === s.building)!.ring, [px, pz] = ring.reduce((a, b) => (Math.hypot(a[0]! - s.x, a[1]! - s.z) < Math.hypot(b[0]! - s.x, b[1]! - s.z) ? a : b)) as unknown as P2;
    assert.ok(bad(px, pz, s.yaw).includes('at a wall'), s.id);
    const w = WALKS.reduce((a, b) => (segmentDistance(s.x, s.z, a.a, a.b) < segmentDistance(s.x, s.z, b.a, b.b) ? a : b));
    assert.ok(bad(...middle(w), s.yaw).includes('on a walking line'), s.id);
  }
});

test('06. trees, lamps, poles, benches, racks, boards, shrubs and beds of the city stay clear', () => {
  let seen = 0;
  for (const s of MONOLITH_SITES) for (const t of cityAround(s)) {
    const d = toBase(s, t.x, t.z);
    if (d < 16) seen++;
    assert.ok(d >= MIN_PROP_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + t.what);
  }
  assert.ok(seen > 40, seen + ' things nearby');
});

test('07. the models of the landmarks as they are deployed keep their ground, also where they reach beyond the outline that their builds name', () => {
  assert.ok(Object.keys(MEASURED).length >= 30);
  let measured = 0;
  for (const l of BOXED) {
    const box = MEASURED[partOf(l.id)];
    if (!box) continue;
    measured++;
    if (OPEN_GROUND.has(partOf(l.id))) continue;
    for (const s of MONOLITH_SITES) if (Math.hypot(l.origin[0]! - s.x, l.origin[2]! - s.z) < 200) {
      const d = toBox(s, frameOf(l), ...(box as [number, number, number, number]));
      assert.ok(d >= MIN_MODEL_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from the model ' + l.id);
    }
  }
  assert.ok(measured >= 30, measured + ' models');
  // No stone stands on a floor that a landmark lays outdoors. Rooms below the ground are in nobody's way.
  for (const l of LANDMARKS) for (const f of l.floors ?? []) {
    const ring = f.ring.map(([x, z]) => at(frameOf(l), x!, z!));
    for (const s of MONOLITH_SITES) if (closeTo([s.x, s.z], ring, 3)) for (const [x, z] of plan(s)) assert.ok(!inRing(x, z, ring) || l.origin[1]! + f.ceilingY < world.terrainHeight(x, z) - 1, s.id + ' stands on ' + l.id + '.' + f.id);
  }
});

/** What a triangle covers on the ground plane comes no closer to any stone than this. lo and hi: heights above the ground that matter. */
function keepOff(what: string, a: Vector3, b: Vector3, c: Vector3, gap: number, lo: number, hi: number): number {
  const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
  let met = 0;
  for (const s of MONOLITH_SITES) {
    if (!(x0 < s.x + 5 && x1 > s.x - 5 && z0 < s.z + 5 && z1 > s.z - 5)) continue;
    met++;
    const n = Math.min(600, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.2)));
    for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
      const w = n - u - v, x = (a.x * u + b.x * v + c.x * w) / n, z = (a.z * u + b.z * v + c.z * w) / n;
      if (Math.abs(x - s.x) > 5 || Math.abs(z - s.z) > 5) continue;
      const over = (a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z), d = toBase(s, x, z);
      if (over > lo && over < hi) assert.ok(d >= gap, s.id + ' is ' + d.toFixed(2) + ' m from ' + what);
    }
  }
  return met;
}

/** Modules that need the files of their models, a page or a build by Vite. What they put on the map is checked in 04, 06, 07, 09, 10 and 11. */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);

test('08. nothing that any other module of the game draws near the ground comes within 2 m of a base', async () => {
  const names = [...text('src/app/modules.ts').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((m) => m[1]!).filter((n) => !n.endsWith(MODULE_NAME));
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4(), ball = new Sphere(), drew = new Set<string>();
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
      const g = o.geometry as BufferGeometry, p = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      if (!p) return;
      drew.add(name);
      g.computeBoundingSphere();
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        const { center: c, radius: r } = ball.copy(g.boundingSphere!).applyMatrix4(m);
        if (Number.isFinite(r) && !MONOLITH_SITES.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < r + 8)) continue;
        for (let k = 0; k + 2 < (list?.count ?? p.count); k += 3) {
          corners.forEach((q, j) => q.fromBufferAttribute(p, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          // Paint and puddles lie on the ground, garlands hang above.
          met += keepOff(o.name + ' of ' + name, ...corners, MIN_NEIGHBOUR_CLEARANCE_M, 0.05, MONOLITH_H_M + 0.7);
        }
      }
    });
    mod.dispose();
  }
  for (const name of ['campus_monuments', 'campus_photo_frames', 'campus_history_walk', 'campus_boards', 'campus_viewpoints', 'campus_clocks', 'campus_club_fair', 'campus_cat_shelters', 'campus_busking', 'campus_bike_stations', 'campus_terraces', 'campus_flora', 'campus_arch_detail', 'landmark_craft']) assert.ok(drew.has('places/' + name), name + ' was asked');
  assert.ok(drew.size >= 30 && met > 20, drew.size + ' modules, ' + met + ' triangles near a stone');
});

const MODEL_FILES = ((): URL[] => {
  const find = (d: URL): URL[] => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? find(new URL(e.name + '/', d)) : e.name === 'collision.bin' ? [new URL(e.name, d)] : [])) : []);
  return [...find(new URL('public/assets/campus/', ROOT)), ...find(new URL('public/assets/landmarks/', ROOT))];
})();
test('09. the collision meshes of the landmarks leave a free half metre around every base', { skip: MODEL_FILES.length > 0 ? false : 'public/assets is not there' }, () => {
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, turn = new Matrix4();
  let files = 0, met = 0;
  for (const u of MODEL_FILES) {
    const folder = u.pathname.split('/').at(-2)!, l = LANDMARKS.find((q) => q.id.split('/').includes(folder));
    assert.ok(l, 'nobody knows where ' + u.pathname + ' stands');
    const b = readFileSync(u), raw = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, [nv, nf] = new Uint32Array(raw, 0, 2) as unknown as [number, number];
    assert.equal(raw.byteLength, 8 + nv * 12 + nf * 12, u.pathname);
    const p = new Float32Array(raw, 8, nv * 3), index = new Uint32Array(raw, 8 + nv * 12, nf * 3), box = MEASURED[partOf(l.id)]!;
    turn.makeRotationY(l.yaw).setPosition(l.origin[0]!, l.origin[1]!, l.origin[2]!);
    for (let i = 0; i < p.length; i += 3) assert.ok(p[i]! > box[0] - 0.1 && p[i]! < box[1] + 0.1 && p[i + 2]! > box[2] - 0.1 && p[i + 2]! < box[3] + 0.1, l.id + ' has grown since it was measured');
    for (let i = 0; i < index.length; i += 3) { corners.forEach((q, j) => q.fromArray(p, index[i + j]! * 3).applyMatrix4(turn)); met += keepOff('the model ' + l.id, ...corners, MIN_MODEL_CLEARANCE_M, -0.4, MONOLITH_H_M + 0.7); }
    files++;
  }
  assert.ok(files >= 25 && met > 0, files + ' models, ' + met + ' triangles near a stone');
});

test('10. every spot that answers E is at least 3.5 m from the base, and the outlines of all neighbours at least 2 m', () => {
  assert.ok(MIN_ANSWER_CLEARANCE_M >= 3.5 && ANSWERS.length > 150 && ANSWERS.every((q) => q.at.every(Number.isFinite)), ANSWERS.length + ' spots');
  for (const group of ['campus_monuments', 'campus_photo_frames', 'campus_history_walk', 'campus_boards', 'campus_viewpoints', 'campus_clocks', 'campus_club_fair', 'campus_cat_shelters', 'campus_busking', 'campus_bike_stations', 'ku_signature_props', 'anam_v4_props_b2', 'ku_hero_props', 'ku_plaza_props_b4'])
    assert.ok(OUTLINES.some((q) => q.id.startsWith(group + ' ') && [q.x, q.z, q.yaw, q.halfW, q.halfD].every(Number.isFinite)), group + ' is looked at');
  for (const s of MONOLITH_SITES) {
    const q = nearestAnswer(s), o = nearestOutline(s);
    assert.ok(q.d >= MIN_ANSWER_CLEARANCE_M, s.id + ' is ' + q.d.toFixed(2) + ' m from ' + q.id);
    assert.ok(o.d >= MIN_NEIGHBOUR_CLEARANCE_M, s.id + ' is ' + o.d.toFixed(2) + ' m from ' + o.id);
    for (const r of buildTransitRoutes(world)) for (const p of r.points) assert.ok(toBase(s, p.x, p.z) >= 1.25 + 1, s.id + ' stands in the way of ' + r.spec.label);
    for (const p of allHabitatSpots()) assert.ok(toBase(s, ...p.at) >= 1.5, s.id + ' and ' + p.id);
    for (const t of MONOLITH_SITES) if (t !== s) assert.ok(Math.hypot(t.x - s.x, t.z - s.z) > 25, s.id + ' and ' + t.id);
    // Mutation: the same stone beside its nearest spot and beside its nearest neighbour is noticed.
    const a = ANSWERS.find((k) => k.id === q.id)!, b = OUTLINES.find((k) => k.id === o.id)!;
    assert.ok(nearestAnswer({ ...s, x: a.at[0] + 3, z: a.at[1] }).d < MIN_ANSWER_CLEARANCE_M && nearestOutline({ ...s, x: b.x, z: b.z }).d === 0, s.id);
  }
});

test('11. missions and activities keep their places', () => {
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
  for (const q of spots) for (const s of MONOLITH_SITES) { const d = toBase(s, ...q.at); assert.ok(d >= 1.8, s.id + ' is ' + d.toFixed(2) + ' m from ' + q.id); }
});

// ---- the seat on the ground

test('12. every corner of the base meets the ground within 2 cm, 15 cm of granite lie below, and no part floats or sinks', async () => {
  assert.equal(SKIRT_M, 0.15);
  const { mod } = await shown(), { placements } = mod.system!, body = mod.system!.meshes[1]!.geometry.getAttribute('position');
  for (const { site, y, corners, matrix } of placements) {
    assert.deepEqual([matrix.elements[4], matrix.elements[5], matrix.elements[6]], [0, 1, 0], site.id + ' leans');
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const [x, z] = pointOf(site, u * HALF_W_M, v * HALF_D_M), gap = y + groundShift(corners, u * HALF_W_M, 0, v * HALF_D_M) - world.ground(x, z)!.y;
      assert.ok(Math.abs(gap) <= MAX_FOOT_GAP_M, site.id + ': corner ' + gap.toFixed(4));
    }
    let bottom = 0, step = 0;
    for (let i = 0; i < body.count; i++) {
      const [a, b, c] = [body.getX(i), body.getY(i), body.getZ(i)], over = y + b + groundShift(corners, a, b, c) - world.ground(...pointOf(site, a, c))!.y;
      if (b < -SKIRT_M + 1e-4) { bottom++; assert.ok(over < -0.1, site.id + ': air below the base, ' + over.toFixed(3)); }
      if (Math.abs(b - COURSE_M) < 1e-4) { step++; assert.ok(over > 0.07 && over < 0.13, site.id + ': the lower step is ' + over.toFixed(3) + ' m high'); }
      // The upper step is level and still looks out where the ground is highest.
      if (Math.abs(b - HUG_M) < 1e-4) assert.ok(over > COURSE_M + 0.02, site.id + ': the upper step sinks');
    }
    assert.ok(bottom >= 4 && step >= 4);
  }
  // Mutation: a level base without groundShift() would miss the ground by more than 2 cm at the slope of some site.
  assert.ok(placements.some(({ corners }) => Math.max(...corners.map(Math.abs)) > MAX_FOOT_GAP_M));
  assert.deepEqual([groundShift([1, 1, 1, 1], 0, COURSE_M, 0), groundShift([1, 1, 1, 1], 0, HUG_M, 0)], [1, 0], 'the upper step is level');
  mod.dispose();
});

test('13. the ground that the city generator draws lies where the module looks for it, below the base and below the sheet of light', () => {
  for (const s of MONOLITH_SITES) assert.ok(drawnGap(s) <= 0.02, s.id + ': ' + drawnGap(s).toFixed(3));
  // Mutation: the kerb of 안암로 is drawn higher than the ground of the map says.
  assert.ok(drawnGap({ x: -10, z: 52, yaw: 0 }) > 0.02);
});

// ---- look

test('14. budget: three draw calls, no light, no shadow casting, no collider, and no port besides scene, world, camera and environment', async () => {
  const { v, mod } = await shown(), { meshes } = mod.system!;
  assert.ok(MAX_DRAW_CALLS === 3 && meshes.length <= MAX_DRAW_CALLS);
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
  const stats = mod.system!.stats();
  assert.deepEqual([stats.drawCalls, stats.pointLightCount], [3, 0]);
  assert.ok(stats.trianglesPerMonolith < 4_000, stats.trianglesPerMonolith + ' triangles');
  for (let i = 0; i < 5; i++) { mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); }
  assert.deepEqual([mod.tick, mod.frame!.ui, mod.reset], [undefined, undefined, undefined], 'no E and no HUD');
  mod.dispose();
  assert.deepEqual([...v.touched], [], 'neither physics nor input, HUD, events or save');
  for (const f of ['sites', 'plaque', 'craft', 'system', 'module', 'index']) assert.doesNotMatch(text('src/places/ku_college_monoliths/' + f + '.ts'), /PointLight\(|SpotLight\(|Math\.random|Date\.now|fetch\(|physics\.|assets\.|\.(png|jpe?g|webp|glb|ktx2)\b/, f);
});

test('15. no mesh needs more than eight vertex buffers, the most that WebGPU takes', async () => {
  const { mod } = await shown();
  for (const m of mod.system!.meshes) {
    const buffers = new Set(Object.values(m.geometry.attributes).map((a) => (a instanceof InterleavedBufferAttribute ? a.data : a)));
    // The matrices of the instances take one more.
    assert.ok(buffers.size + 1 <= 8, m.name + ' needs ' + (buffers.size + 1) + ' vertex buffers');
  }
  mod.dispose();
});

test('16. a tapered stone 1.48 m high on two steps 1.65 m wide and 0.58 m deep, all above its footprint', async () => {
  assert.deepEqual([MONOLITH_H_M, 2 * HALF_W_M, 2 * HALF_D_M], [1.48, 1.65, 0.58]);
  const { mod } = await shown(), { geometry } = mod.system!.meshes[1]!, p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
  let top = -1, wide = 0, deep = 0;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    for (const name of ['position', 'normal', 'color', 'aSurface']) { const a = geometry.getAttribute(name); for (let k = 0; k < a.itemSize; k++) assert.ok(Number.isFinite(a.getComponent(i, k)), name); }
    assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-3, 'a normal without length');
    assert.ok(Math.abs(x) <= HALF_W_M + 1e-6 && Math.abs(z) <= HALF_D_M + 1e-6 && y >= -SKIRT_M - 1e-6, [x, y, z].join());
    [top, wide, deep] = [Math.max(top, y), Math.max(wide, Math.abs(x)), Math.max(deep, Math.abs(z))];
  }
  assert.ok(Math.abs(top - MONOLITH_H_M) < 1e-6 && Math.abs(wide - HALF_W_M) < 1e-6 && Math.abs(deep - HALF_D_M) < 1e-6, [top, wide, deep].join());
  const [foot, shoulder] = [sectionAt(STONE.foot), sectionAt(STONE.shoulder)];
  assert.ok(shoulder[0] < foot[0] && shoulder[1] < foot[1], 'it narrows upwards');
  mod.dispose();
});

test('17. the plate lies just before the front of the stone, inside its outline, and leans back with it', async () => {
  const { mod } = await shown(), { geometry } = mod.system!.meshes[2]!, p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const [w, d] = sectionAt(p.getY(i)), out = p.getZ(i) - d;
    assert.ok(out > 0.0115 && out < 0.0135, 'the plate stands out by ' + out.toFixed(4));
    assert.ok(Math.abs(p.getX(i)) < w - 0.02 && p.getY(i) > STONE.foot + 0.2 && p.getY(i) < 1.25, 'the plate leaves the stone');
    assert.ok(n.getZ(i) > 0.99 && Math.abs(n.getY(i) - Math.sin(LEAN)) < 1e-6);
  }
  assert.ok(Math.abs(PLATE.w / PLATE.h - PLATE_PART[2] / PLATE_PART[3]) < 1e-9, 'letters keep their shape');
  mod.dispose();
});

test('18. the colours of the university: crimson #8B0029 and brass #B98D45', async () => {
  const craft = text('src/places/ku_college_monoliths/craft.ts');
  assert.ok(craft.includes('CRIMSON: Finish = { hex: 0x8b0029') && craft.includes('BRASS: Finish = { hex: 0xb98d45'));
  const { mod } = await shown(), g = mod.system!.meshes[1]!.geometry, p = g.getAttribute('position'), c = g.getAttribute('color');
  let bands = 0;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 1.275 && p.getY(i) < 1.334 && c.getX(i) > 6 * c.getY(i)) bands++;
  assert.ok(bands > 20, 'a crimson band below the cap');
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

test('19. one atlas of twelve rows carries all plates, and each stone shows the row of its site', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.deepEqual(canvas.sizes, [ATLAS_W + 'x' + ATLAS_H]);
    assert.equal(HEADLINE, 'KOREA UNIVERSITY 1905');
    assert.deepEqual(canvas.texts, MONOLITH_SITES.flatMap((s) => [HEADLINE, s.name, ...englishLines(s.english)]));
    assert.deepEqual(englishLines('College of Political Science & Economics'), ['College of Political', 'Science & Economics']);
    const { geometry } = mod.system!.meshes[2]!, uv = geometry.getAttribute('uv');
    assert.ok(12 * ROW_PX === ATLAS_H && ATLAS_H <= 4096);
    for (let i = 0; i < uv.count; i++) assert.ok(uv.getX(i) > 0 && uv.getX(i) < 1 && uv.getY(i) < 1 && uv.getY(i) > 1 - ROW_PX / ATLAS_H);
    mod.dispose();
  } finally { canvas.restore(); }
  assert.equal(createPlaqueAtlas().painted, false, 'without a canvas a plain colour stands in');
});

test('20. above night 0.35 plate, stone and ground are lit without a light source, and damaged values stay dark', async () => {
  const { v, mod } = await shown(), lights = (night: number): number => { v.environment.night = night; mod.frame!.animate!(FRAME); return mod.system!.stats().lights; };
  assert.deepEqual([LIGHTS_ON_AT, LIGHTS_FULL_AT], [0.35, 0.65]);
  for (const dark of [0, 0.2, 0.35, -1, Number.NaN]) assert.equal(lights(dark), 0, String(dark));
  assert.ok(lights(0.351) > 0.25);
  let last = 0;
  for (let n = 0.36; n <= 1; n += 0.02) { assert.ok(lights(n) >= last); last = lights(n); }
  assert.deepEqual([lights(LIGHTS_FULL_AT), lights(1), lights(9)], [1, 1, 1]);
  assert.ok(lights(0.64) < 1);
  assert.equal(lights(0), 0, 'dark again in the morning');
  assert.equal(lightStrength(1), 1);
  for (const m of mod.system!.meshes) assert.ok((m.material as MeshStandardMaterial & { emissiveNode: unknown }).emissiveNode, m.name);
  const [ground, body] = mod.system!.meshes, look = body!.geometry.getAttribute('aSurface'), p = body!.geometry.getAttribute('position'), part = ground!.geometry.getAttribute('aPart'), g = ground!.geometry.getAttribute('position');
  let lamp = 0, warm = 0, behind = 0;
  for (let i = 0; i < look.count; i++) if (look.getW(i) > 0) { lamp++; assert.ok(p.getZ(i) > STONE.d0 && p.getY(i) > HUG_M && p.getY(i) < 0.24, 'the lamp stands on the step before the stone'); }
  for (let i = 0; i < part.count; i++) if (g.getZ(i) > HALF_D_M) warm = Math.max(warm, part.getZ(i)); else if (g.getZ(i) < -HALF_D_M) behind = Math.max(behind, part.getZ(i));
  assert.ok(lamp >= 24 && warm > 0.7 && behind < 0.3, [lamp, warm, behind].join());
  mod.dispose();
});

test('21. stones beyond 120 m on the ground plane are left out, and the others keep their place and their plate', async () => {
  assert.equal(CULL_DISTANCE_M, 120);
  const { v, mod } = await shown(), system = mod.system!, m = new Matrix4(), p = new Vector3();
  for (const s of MONOLITH_SITES) for (const [d, on] of [[119.9, true], [120.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const want = MONOLITH_SITES.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 120);
    assert.equal(want.includes(s), on);
    assert.deepEqual(system.visibleMonoliths.map((q) => q.site.id), want.map((q) => q.id));
    for (const mesh of system.meshes) {
      assert.deepEqual([mesh.count, mesh.visible], [want.length, want.length > 0]);
      want.forEach((q, i) => {
        mesh.getMatrixAt(i, m);
        p.setFromMatrixPosition(m);
        const { corners, y } = system.placements[q.index]!, own = mesh.geometry.getAttribute('aCorners');
        assert.ok(Math.hypot(p.x - q.x, p.z - q.z) < 1e-3, q.id);
        assert.equal(mesh.geometry.getAttribute('aSite').getX(i), q.index);
        corners.forEach((c, k) => assert.ok(Math.abs(own.getComponent(i, k) - c) < 1e-6));
        assert.ok(mesh.boundingBox!.containsPoint(p.set(q.x, y + 1, q.z)), q.id + ' is in the box');
      });
    }
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(FRAME);
  assert.ok(system.stats().visibleDrawCalls === 0 && system.stats().visibleTriangles === 0 && system.meshes.every((q) => !q.visible));
  v.camera.position.x = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(system.stats().visibleMonoliths, 0, 'a broken camera keeps the last picture');
  mod.dispose();
});

test('22. a frame allocates nothing, also while stones come and go and night falls', async () => {
  const { v, mod } = await shown(), { stream, animate } = mod.frame!;
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 500 === 0) { v.camera.position.x = i % 1000 ? 90 : -80; v.environment.night = i % 1000 ? 1 : 0; } stream!(FRAME); animate!(FRAME); }
    return process.memoryUsage().heapUsed - from;
  };
  run(100_000);
  // Short runs, so that the collector does not hide what was made. The middle one is safe from a run in which it did come by.
  const grown = Array.from({ length: 15 }, () => run(10_000)).sort((a, b) => a - b)[7]!;
  // The smallest object takes 16 bytes, which would come to 160 kB.
  assert.ok(grown < 100_000, grown + ' bytes');
  mod.dispose();
});

test('23. dispose() frees every geometry, material and picture once, may run twice, and the module can start again', async () => {
  const { v, mod } = await shown(), system = mod.system!, things = new Set<BufferGeometry | Material | Texture | InstancedMesh>();
  for (const m of system.meshes) { const q = m.material as MeshStandardMaterial; for (const t of [m, m.geometry, q, q.map]) if (t) things.add(t); }
  assert.equal(things.size, 3 * 3 + 1);
  const freed = new Map<object, number>();
  for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed.set(t, (freed.get(t) ?? 0) + 1); });
  mod.dispose();
  mod.dispose();
  system.dispose();
  assert.deepEqual([...things].map((t) => freed.get(t)), Array.from({ length: 10 }, () => 1));
  assert.equal(v.scene.children.length, 0);
  assert.equal(mod.system, null);
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); system.updateCulling(); system.updateNight();
  assert.ok(system.isDisposed && system.stats().visibleMonoliths === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  mod.dispose();
});

test('24. the plates are drawn once more when the font of the game has arrived, and nothing listens after dispose()', async () => {
  const canvas = recordCanvas(), faces: { status: string; family: string }[] = [], fonts = Object.assign(new EventTarget(), { [Symbol.iterator]: () => faces[Symbol.iterator]() });
  let listening = 0;
  const add = fonts.addEventListener.bind(fonts), remove = fonts.removeEventListener.bind(fonts);
  fonts.addEventListener = (...a: Parameters<typeof add>) => { listening++; add(...a); };
  fonts.removeEventListener = (...a: Parameters<typeof remove>) => { listening--; remove(...a); };
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { value: { fonts }, configurable: true, writable: true });
  try {
    const { mod } = await shown(), once = canvas.texts.length;
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, once, 'another font');
    faces.push({ status: 'loaded', family: 'Nanum Notice' });
    fonts.dispatchEvent(new Event('loadingdone'));
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, once * 2);
    assert.equal(listening, 0, 'it has heard enough');
    mod.dispose();
    faces.length = 0;
    const later = await shown(), drawnThen = canvas.texts.length;
    assert.equal(listening, 1);
    later.mod.dispose();
    assert.equal(listening, 0, 'a listener stays behind');
    faces.push({ status: 'loaded', family: 'Nanum Notice' });
    fonts.dispatchEvent(new Event('loadingdone'));
    assert.equal(canvas.texts.length, drawnThen);
  } finally {
    if (had) Object.defineProperty(globalThis, 'document', had); else delete (globalThis as { document?: unknown }).document;
    canvas.restore();
  }
});

test('25. the wiring adds the module right behind campusPhotoFrames and warms its meshes together, and nothing else', () => {
  const rel = 'patches/w26_ku_college_monoliths_wiring.patch', lines = text(rel).split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts', '+++ b/src/render/detail_warmup.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [4, 2]);
  const line = "import { createModule as kuCollegeMonoliths } from '../places/ku_college_monoliths/module.ts';";
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('campusPhotoFrames, ', 'campusPhotoFrames, kuCollegeMonoliths, '));
  assert.notEqual(plus[1], minus[0]);
  assert.equal(plus[2], "  ['ku_college_monoliths', always],");
  assert.equal(plus[3], minus[1]!.replace("'campus_photo_frames',", "'campus_photo_frames', 'ku_college_monoliths',"));
  assert.notEqual(plus[3], minus[1]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('kuCollegeMonoliths')) {
    assert.ok(modules.includes(line));
    assert.match(modules, /campusPhotoFrames, kuCollegeMonoliths,/);
    assert.ok(isDeferredDetailRoot(Object.assign(new Scene(), { name: MODULE_NAME })));
  } else execFileSync('git', ['apply', '--check', rel], { cwd: ROOT, stdio: 'pipe' });
});
