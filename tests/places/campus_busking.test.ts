/**
 * GameModule 'campus_busking' against the real map, the ground that the city generator really draws, everything the other modules put near
 * the ground, a strict fake of Web Audio, and the real Game with its player and keys. Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { after, test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardNodeMaterial } from 'three/webgpu';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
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
import { BUSKING_RADIUS_M, BUSKING_SPOTS } from '../../src/audio/campus_ambience/zones.ts';
import { onCue, radioState } from '../../src/audio/cues.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildMarkings, onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { HudState } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { campusCodexOf, createCampusCodex } from '../../src/gameplay/campus_codex/module.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { campusQuizOf, createCampusQuiz } from '../../src/gameplay/campus_quiz/module.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { campusRunningClubOf, createCampusRunningClub } from '../../src/gameplay/campus_running_club/module.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { checkCatalog } from '../../src/gameplay/dynamic_events/catalog.ts';
import { Game } from '../../src/gameplay/game.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions } from '../../src/gameplay/npc_interactions/module.ts';
import { load } from '../../src/gameplay/save.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as createPhysics } from '../../src/physics/module.ts';
import { ALLEY_SITES, EXTENTS as ALLEY_EXTENTS } from '../../src/places/anam_alley_craft/sites.ts';
import { SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { PATIO_SITES, HALF_D_M as PATIO_HALF_D, HALF_W_M as PATIO_HALF_W } from '../../src/places/anam_cafe_patios/sites.ts';
import { KINDS as FRONT_KINDS, STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import {
  ALL_TIPPED, ambienceGuitars, ATLAS_PX, AUDIBLE_M, BANNER_PART, boardPart, buildPrints, buildProps, buildVeil, BUSKING_SITES, BuskingBand, BuskingSystem, CARD_PART,
  CHEER_PROMPT, COOLDOWN_S, COUNT_KEY, createBuskingAtlas, createCampusBusking, createModule, CULL_DISTANCE_M, eighthOf, ENCORE_S, FAME_KEY, falloff, glowOf, GRILLE_PART,
  HALF_D_M, HALF_W_M, hz, isBuskingHour, isPerforming, KEY_NOTES, LAMP_GLOW, MAX_BED_ERROR_M, MAX_DRAW_CALLS, MAX_SLOPE, MAX_VOICES, MIN_AMBIENCE_GUITAR_M,
  MIN_CROSSING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_MUSIC_EVENT_M, MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M,
  MIN_STAIR_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MIN_WATER_CLEARANCE_M, NOTE_PART, pointOf, promptFor, render, RUG_PART, scorePart, SKIRT_M, stageMatrix, STRING_NOTES,
  TIP_PROMPT, TIP_RADIUS_M, tipCount, TIPPED_KEY, tippedMask, TUNES, twoLines, YIELD,
} from '../../src/places/campus_busking/index.ts';
import type { BuskingAudioContext, BuskingSite, CampusBuskingModule, Voice } from '../../src/places/campus_busking/index.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { CHEER_SPOT, CHEER_STAGE } from '../../src/places/campus_festival/sites.ts';
import { BOOTH_SITES as FAIR_SITES, HALF_D_M as FAIR_HALF_D, HALF_W_M as FAIR_HALF_W, LEAVE_RADIUS_M } from '../../src/places/campus_club_fair/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { sizeOf, STANDS as CHAMSARI_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { PROP_SITES, PROPS as SIGNATURE_PROPS } from '../../src/places/ku_signature_props/sites.ts';
import { MINJU_STAGE_SITE } from '../../src/places/night_campus/sites.ts';
import { STANDS as HERO_STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { UMBRELLA_STAND_SITES } from '../../src/places/weather_life/sites.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { settings } from '../../src/ui/settings.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [number, number];
const ROOT = new URL('../../', import.meta.url);
const FOLDER = 'src/places/campus_busking/';
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const json = (rel: string): unknown => JSON.parse(text('public/content/' + rel + '.json'));
/** The city as the game builds it. The shop survey is part of it where the private files are present. */
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));
const [MINJU, CHAMSARI, HANA] = BUSKING_SITES as readonly [BuskingSite, BuskingSite, BuskingSite];
const EVENTS = checkCatalog(json('events/world_events')).events;

// ---- geometry of the map, written out here so that the module does not check itself

const inRing = (x: number, z: number, ring: readonly (readonly number[])[]): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
};
const segmentDistance = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1], q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / q)) : 0;
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
};
/** 0 inside the ring. */
const ringDistance = (x: number, z: number, ring: readonly (readonly number[])[]): number =>
  inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length])), Infinity);
/** Points at most 0.15 m apart over the whole footprint, edges included. */
const plan = (s: BuskingSite): P2[] => {
  const nu = Math.ceil((2 * HALF_W_M) / 0.15), nv = Math.ceil((2 * HALF_D_M) / 0.15), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(pointOf(s, HALF_W_M * ((2 * i) / nu - 1), HALF_D_M * ((2 * k) / nv - 1)));
  return out;
};
/** Distance from a point to the footprint; 0 inside. */
function toStage(s: BuskingSite, x: number, z: number): number {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - HALF_W_M), Math.max(0, Math.abs(dx * sin + dz * cos) - HALF_D_M));
}
/** Least distance from the footprint to a line, sampled every 0.1 m. */
function toLine(s: BuskingSite, a: P2, b: P2): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1));
  let least = Infinity;
  for (let i = 0; i <= n; i++) least = Math.min(least, toStage(s, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n));
  return least;
}
const near = (x: number, z: number, reach: number): readonly BuskingSite[] => BUSKING_SITES.filter((s) => Math.abs(s.x - x) < reach && Math.abs(s.z - z) < reach);
/** Nothing with this radius at this point may come closer to a stage than the gap. Returns how many stages were near enough to matter. */
function keep(what: string, x: number, z: number, radius: number, gap = MIN_PROP_CLEARANCE_M): number {
  for (const s of near(x, z, 9)) assert.ok(toStage(s, x, z) - radius >= gap, s.id + ' and ' + what + ' at ' + x.toFixed(2) + ', ' + z.toFixed(2) + ': ' + (toStage(s, x, z) - radius).toFixed(2) + ' m');
  return near(x, z, 20).length;
}
function keepBox(what: string, q: { x: number; z: number; yaw: number }, x0: number, x1: number, z0: number, z1: number, gap = MIN_PROP_CLEARANCE_M): number {
  if (near(q.x, q.z, 22).length === 0) return 0;
  const nu = Math.max(1, Math.ceil((x1 - x0) / 0.15)), nv = Math.max(1, Math.ceil((z1 - z0) / 0.15));
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) keep(what, ...pointOf(q, x0 + ((x1 - x0) * i) / nu, z0 + ((z1 - z0) * k) / nv), 0, gap);
  return 1;
}
/** Smallest distance from any stage to a spot, which has to be at least the gap. */
function farFrom(id: string, x: number, z: number, gap: number): number {
  const d = Math.min(...BUSKING_SITES.map((s) => toStage(s, x, z)));
  assert.ok(d >= gap, id + ' is ' + d.toFixed(2) + ' m from a stage');
  return d;
}

interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i], b, half: r.width / 2 })));
/** Metres to the edge of the nearest of these ways, negative on it. */
const edge = (s: BuskingSite, list: readonly Way[]): number =>
  list.filter((w) => segmentDistance(s.x, s.z, w.a, w.b) < w.half + 25).reduce((d, w) => Math.min(d, toLine(s, w.a, w.b) - w.half), Infinity);
const DRIVE = waysOf(file.roads.filter((r) => r.drive && !r.tunnel));
const CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing'));
const STAIRS = waysOf(file.roads.filter((r) => r.kind === 'steps'));
const FOOT = waysOf(file.roads.filter((r) => !r.drive && !r.tunnel && r.kind !== 'steps'));
const WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
const WALKS: readonly { a: P2; b: P2 }[] = (() => {
  const { nav } = world, out: { a: P2; b: P2 }[] = [];
  const node = (i: number): P2 => [nav.nodesF[i * 8], nav.nodesF[i * 8 + 2]];
  for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * 8 + 5] & NavEdgeFlag.Walk) out.push({ a: node(nav.edgesU[e * 8]), b: node(nav.edgesU[e * 8 + 1]) });
  return out;
})();

// ---- the ground as it is drawn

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
      const corner = (k: number): Corner => { const j = p.index[i + k] * 3; return [p.position[j] + ox, p.position[j + 1] + oy, p.position[j + 2] + oz]; };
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
function drawnAt(x: number, z: number): { y: number; material: string } {
  let best: { y: number; material: string } | null = null;
  for (const { t: [a, b, c], material } of facetsAt(x, z)) {
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d, w = 1 - u - v;
    if (Math.min(u, v, w) < -1e-6) continue;
    const y = a[1] * u + b[1] * v + c[1] * w;
    if (!best || y > best.y) best = { y, material };
  }
  assert.ok(best, 'no ground is drawn at ' + x + ', ' + z);
  return best;
}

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

// ---- a scene without a browser

interface Harness {
  readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly hud: HudState; readonly calls: string[];
  readonly environment: { clockMinutes: number; night: number; weather: string; rain: number; wetness: number };
  readonly player: { position: { x: number; y: number; z: number }; vehicle: number | null; archetype: string; downedS: number }; readonly sim: { pursuit: { state: string } };
}
function harness(site: BuskingSite = MINJU, ground: WorldQuery = world): Harness {
  const scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 2000), calls: string[] = [];
  camera.position.set(site.x, 20, site.z);
  const environment = { clockMinutes: 1200, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0, timeScale: 1 };
  const physics = new Proxy({}, { get: (_t, name) => () => { calls.push(String(name)); return 1; } }), quiet = new Proxy({}, { get: () => () => () => undefined });
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async (id: string) => { calls.push('load ' + id); throw new Error('no file'); }, release() {} };
  const save = { read: () => ({ status: 'empty' }), write() {}, clear() {} }, hud = emptyHud();
  hud.screen = 'playing';
  const [x, z] = pointOf(site, 0, 2);
  const player = { position: { x, y: world.ground(x, z)!.y, z }, vehicle: null, archetype: 'player', downedS: 0 }, sim = { pursuit: { state: 'none' } };
  const entities = { playerId: 1, get: (id: number) => (id === 1 ? player : id === 2 ? { archetype: 'hatchback' } : null) };
  const services = { world: ground, scene, camera, environment, physics, assets, save, events: quiet, input: { pressed: () => false }, hud, entities, sim, random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, hud, calls, player, sim };
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 }, TICK = { tick: 1, dt: 1 / 60, timeS: 0 };
async function started(h: Harness): Promise<CampusBuskingModule> {
  const m = createCampusBusking(h.services, { createContext: () => null });
  await m.init();
  return m;
}
/** Lets lamps and covers follow the sky to the end. */
const settleSky = (m: CampusBuskingModule): void => { for (let i = 0; i < 120; i++) m.frame!.stream!(FRAME); };
const eachVertex = (g: BufferGeometry, f: (v: Vector3, i: number) => void): void => { const at = g.getAttribute('position'), v = new Vector3(); for (let i = 0; i < at.count; i++) f(v.fromBufferAttribute(at, i), i); };

// ---- places

test('01. campus_busking is one group at the origin, and init() may run twice', async () => {
  const h = harness(), m = createModule(h.services) as CampusBuskingModule;
  assert.equal(m.name, 'campus_busking');
  await m.init();
  await m.init();
  assert.equal(h.scene.children.length, 1);
  const root = h.scene.children[0];
  assert.deepEqual([root.name, root.type, root.matrixAutoUpdate, ...root.position.toArray(), ...root.scale.toArray()], ['campus_busking', 'Group', false, 0, 0, 0, 1, 1, 1]);
  assert.equal(m.system!.placements.length, 3, 'every stage finds its ground');
  m.dispose();
});

test('02. three stages with their names and songs, each at the place it is named after', () => {
  assert.deepEqual(BUSKING_SITES.map((s) => [s.id, s.index, s.label, s.song]), [
    ['minju_square', 0, '민주광장 어쿠스틱 무대', '민주광장 노을 어쿠스틱'], ['chamsari_corner', 1, '참살이길 인디 버스킹 코너', '안암 밤거리 인디 발라드'], ['hana_square', 2, '하나스퀘어 석양 버스킹', '하나스퀘어 저녁 재즈'],
  ]);
  const square = file.areas.find((a) => a.name === 'Hana Square 광장')!.ring;
  const lane = file.roads.filter((r) => r.name === '고려대로24길').flatMap((r) => r.pts.slice(1).map((b, i) => segmentDistance(CHAMSARI.x, CHAMSARI.z, r.pts[i], b)));
  const clock = CLOCK_SITES.find((q) => q.label === '민주광장')!, board = BOARD_SITES.find((q) => q.label === '민주광장')!;
  assert.ok(Math.hypot(MINJU.x - clock.x, MINJU.z - clock.z) < 20 && Math.hypot(MINJU.x - board.x, MINJU.z - board.z) < 35 && Math.hypot(MINJU.x - CHEER_STAGE.x, MINJU.z - CHEER_STAGE.z) < 40, 'on the lawn of 민주광장, between its clock and the pond');
  const tent = FRONT_STANDS.find((q) => q.id === 'pocha_set_chamsari_3')!;
  assert.ok(Math.min(...lane) < 35 && Math.hypot(tent.x - CHAMSARI.x, tent.z - CHAMSARI.z) < 8, 'chamsari_corner is ' + Math.min(...lane).toFixed(1) + ' m from 참살이길');
  assert.ok(ringDistance(HANA.x, HANA.z, square) < 25, 'hana_square is ' + ringDistance(HANA.x, HANA.z, square).toFixed(1) + ' m from its square');
});

test('03. no stage enters a building, and 1.8 m stay free before every wall and door', async () => {
  assert.ok(MIN_WALL_CLEARANCE_M >= 1.8);
  let least = Infinity, doors = 0;
  for (const s of BUSKING_SITES) for (const [x, z] of plan(s)) {
    assert.equal(world.buildingAt(x, z), null, s.id);
    assert.equal(beforeDoor(ix, x, z, 0.3), false, s.id + ' stands before a door');
    for (const f of ix.footprints.in(x - 9, z - 9, x + 9, z + 9)) { const d = ringDistance(x, z, f.ring); least = Math.min(least, d); assert.ok(d >= MIN_WALL_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + f.info.id); }
  }
  assert.ok(least < 9, 'the check must have met walls');
  for (const l of await landmarks()) for (const a of l.anchors ?? []) { doors++; const [x, z] = pointOf({ x: l.origin[0], z: l.origin[2], yaw: l.yaw }, a.position[0], a.position[2]); farFrom(l.id + '.' + a.id, x, z, MIN_SPOT_CLEARANCE_M); }
  for (const f of shopFiles()) for (const q of f.shops) if (q.floor === 0) farFrom(q.id, q.position[0], q.position[1], 3);
  assert.ok(doors >= 30, doors + ' anchors');
});

test('04. every stage keeps 1 m from the kerb of every road for cars', () => {
  assert.ok(MIN_ROAD_CLEARANCE_M >= 1);
  const gaps = BUSKING_SITES.map((s) => edge(s, DRIVE));
  gaps.forEach((d, i) => { assert.ok(d >= MIN_ROAD_CLEARANCE_M, BUSKING_SITES[i].id + ' is ' + d.toFixed(2) + ' m from a kerb'); });
  for (const s of BUSKING_SITES) for (const [x, z] of plan(s)) assert.ok(ix.roadEdge(x, z) >= MIN_ROAD_CLEARANCE_M && !ix.onSidewalk(x, z), s.id + ' by the index of the city');
  assert.ok(Math.min(...gaps) < 6, 'the check must have met kerbs');
});

test('05. crossings, stairs, and 1.8 m beside every line on which people walk stay free', () => {
  assert.ok(MIN_PASSAGE_M >= 1.8 && MIN_CROSSING_CLEARANCE_M >= 1.5);
  let met = 0;
  for (const s of BUSKING_SITES) {
    assert.ok(edge(s, CROSSINGS) >= MIN_CROSSING_CLEARANCE_M && edge(s, STAIRS) >= MIN_STAIR_CLEARANCE_M, s.id);
    assert.ok(edge(s, FOOT) > 0.5, s.id + ' stands on a footpath: ' + edge(s, FOOT).toFixed(2));
    for (const p of world.points) if (p.kind === 'crossing') assert.ok(toStage(s, p.position.x, p.position.z) >= 3, s.id + ' hides a crossing');
    for (const q of WALKS) if (segmentDistance(s.x, s.z, q.a, q.b) < 9) { met++; const d = toLine(s, q.a, q.b); assert.ok(d >= MIN_PASSAGE_M, s.id + ' is ' + d.toFixed(2) + ' m from a walking line'); }
  }
  assert.ok(met >= 3 && CROSSINGS.length > 100, met + ' lines');
});

test('06. no stage touches an opening of the terrain, water, a sports ground, a parking bay or a floor of a landmark', async () => {
  assert.ok(file.holes.length >= 10 && WET.length >= 6);
  const taken = file.areas.filter((a) => ['pitch', 'track', 'parking', 'parking_space', 'bleachers', 'construction', 'fitness_station', 'sand'].includes(a.kind));
  for (const s of BUSKING_SITES) for (const [x, z] of plan(s)) {
    for (const h of file.holes) assert.ok(ringDistance(x, z, h.ring) >= MIN_HOLE_CLEARANCE_M, s.id + ' at ' + h.id);
    for (const a of WET) assert.ok(ringDistance(x, z, a.ring) >= MIN_WATER_CLEARANCE_M, s.id + ' at water');
    for (const a of taken) assert.equal(inRing(x, z, a.ring), false, s.id + ' in ' + a.kind);
    assert.equal(onSteps(ix, x, z, 1.5), false, s.id + ' on steps');
    assert.ok(!['stairs', 'water', 'indoor', 'ice'].includes(world.ground(x, z)!.surface), s.id);
  }
  for (const l of await landmarks()) for (const f of l.floors ?? []) {
    const ring = f.ring.map(([x, z]) => pointOf({ x: l.origin[0], z: l.origin[2], yaw: l.yaw }, x, z)), y = f.y + l.origin[1];
    // Rooms below the lawn are in nobody's way.
    for (const s of BUSKING_SITES) if (ringDistance(s.x, s.z, ring) < 4 && y > world.terrainHeight(s.x, s.z) - 1.5) for (const [x, z] of plan(s)) assert.equal(inRing(x, z, ring), false, s.id + ' stands on ' + l.id + '.' + f.id);
  }
});

test('07. the stage lies on the drawn ground: hardly any slope, no gap, and every foot reaches into the earth', () => {
  const p = new Vector3();
  for (const s of BUSKING_SITES) {
    const m = stageMatrix(world, s)!, up = new Vector3().setFromMatrixColumn(m, 1);
    assert.ok(Math.hypot(up.x, up.z) / up.y <= MAX_SLOPE, s.id + ' stands at ' + (Math.hypot(up.x, up.z) / up.y).toFixed(3));
    for (let u = -HALF_W_M; u <= HALF_W_M + 1e-9; u += 0.1) for (let v = -HALF_D_M; v <= HALF_D_M + 1e-9; v += 0.1) {
      p.set(u, 0, v).applyMatrix4(m);
      const gap = p.y - drawnAt(p.x, p.z).y;
      assert.ok(Math.abs(gap) <= MAX_BED_ERROR_M, s.id + ' is ' + gap.toFixed(3) + ' m off the ground');
    }
    assert.ok(['grass', 'stonePaving', 'brickPaving', 'sidewalk', 'asphalt', 'granite'].includes(drawnAt(s.x, s.z).material), s.id + ' on ' + drawnAt(s.x, s.z).material);
  }
  assert.ok(SKIRT_M > 2 * MAX_BED_ERROR_M);
  // Everything that comes near the ground goes on below it, except what lies on the rug or in the case.
  const g = buildProps(), at = g.getAttribute('position');
  for (const [name, x0, x1, z0, z1] of [['amplifier', -1.2, -0.64, -0.64, -0.3], ['board', -1.2, -0.66, 0.3, 0.7], ['stool', -0.12, 0.24, -0.6, -0.25], ['cajon', -0.56, -0.25, -0.75, -0.45], ['guitar stand', 0.5, 0.82, -0.75, -0.3], ['case', 0, 1.1, 0.5, 0.62]] as const) {
    let low = Infinity;
    for (let i = 0; i < at.count; i++) if (at.getX(i) > x0 && at.getX(i) < x1 && at.getZ(i) > z0 && at.getZ(i) < z1) low = Math.min(low, at.getY(i));
    assert.ok(Math.abs(low + SKIRT_M) < 0.02, 'the ' + name + ' ends at ' + low.toFixed(3));
  }
  g.dispose();
});

test('08. trees, shrubs, beds, lamps, poles, signals, benches, bins and stops of the city stay clear', () => {
  const seen = { tree: 0, prop: 0, pole: 0 };
  for (const keepOut of [[], [...CHAMSARI_STANDS, ...HERO_STANDS].map((q) => [q.x, q.z] as const)]) {
    const layout = planLayout(ix, keepOut);
    for (const t of layout.trees) seen.tree += keep(t.name, t.x, t.z, 0.35);
    for (const p of layout.props) seen.prop += keep(p.kind, p.x, p.z, 0.25);
  }
  for (const key of new Set(BUSKING_SITES.flatMap((s) => [-14, 0, 14].flatMap((a) => [-14, 0, 14].map((b) => chunkOf(s.x + a, s.z + b)))))) {
    for (const p of furnitureOf(ix, key)) seen.prop += keepBox(p.kind, p, -EXTENT[p.kind][0], EXTENT[p.kind][0], -EXTENT[p.kind][1], EXTENT[p.kind][1]);
    for (const t of treesOf(ix, key)) seen.tree += keep('tree', t.x, t.z, 0.35);
    for (const q of shrubsOf(ix, key)) keep('shrub', q[0], q[2], 0.2);
    for (const q of signalsOf(ix, key)) keep('signal', q.x, q.z, 0.3);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.3) for (const w of [BED_GAP, BED_GAP + BED_DEPTH]) keep('bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, 0, 0.5);
  }
  for (const p of campusLamps(ix)) seen.pole += keep('campus lamp', p.x, p.z, 0.2);
  for (const r of ix.data.roads) for (const p of polesOf(ix, r)) seen.pole += keep('pole', p.x, p.z, 0.2);
  for (const p of world.points) if (p.kind !== 'crossing') keep(p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' || p.kind === 'subway_entrance' ? 2.7 : 0.2);
  for (const f of shopFiles()) for (const q of f.items) if (!/^(road|streetBanner)/.test(q.kind)) keep(q.kind, q.x, q.z, 0.4);
  assert.ok(seen.tree > 10 && seen.prop > 10 && seen.pole > 0, JSON.stringify(seen));
});

test('09. nothing overlaps the things of the districts, the heroes, the alleys and the parked cars', () => {
  let met = 0;
  for (const q of FRONT_STANDS) { const { min, max, mount } = FRONT_KINDS[q.model]; if (mount === 'ground' || q.lift + min[1] < 2.2) met += keepBox(q.id, { ...q, yaw: q.turn }, min[0], max[0], min[2], max[2]); }
  for (const q of CHAMSARI_STANDS) { const [w, d] = sizeOf(q.model); met += keepBox(q.id, { ...q, yaw: q.turn }, -w, w, -d, d); }
  for (const q of HERO_STANDS) if (q.fixedY === null) met += keepBox(q.id, { ...q, yaw: q.turn }, -1.2, 1.2, -0.8, 0.8);
  for (const q of FLEET_SITES) { const { width, length } = VEHICLES[q.kind]; met += keepBox(q.id, q, -width / 2, width / 2, -length / 2, length / 2, MIN_PASSAGE_M); }
  for (const q of ALLEY_SITES) { const { halfW, halfD } = ALLEY_EXTENTS[q.kind]; met += keepBox(q.id, q, -halfW, halfW, -halfD, halfD); }
  met += keepBox('stage of night_campus', MINJU_STAGE_SITE, -MINJU_STAGE_SITE.halfW, MINJU_STAGE_SITE.halfW, -MINJU_STAGE_SITE.halfD, MINJU_STAGE_SITE.halfD, MIN_SPOT_CLEARANCE_M);
  met += keepBox('podium of campus_festival', CHEER_STAGE, -CHEER_STAGE.halfW, CHEER_STAGE.halfW, -CHEER_STAGE.halfD, CHEER_STAGE.halfD, MIN_SPOT_CLEARANCE_M);
  for (const q of FAIR_SITES) met += keepBox('tent ' + q.id, q, -FAIR_HALF_W, FAIR_HALF_W, -FAIR_HALF_D, FAIR_HALF_D, MIN_SPOT_CLEARANCE_M);
  for (const q of PATIO_SITES) met += keepBox(q.id, q, -PATIO_HALF_W, PATIO_HALF_W, -PATIO_HALF_D, PATIO_HALF_D, MIN_PASSAGE_M);
  for (const q of PROP_SITES) {
    const { width, depth, front, openM } = SIGNATURE_PROPS[q.kind], [w, d] = [width / 2, depth / 2];
    met += keepBox(q.id, q, -w, w, -d, d, 1.5);
    // Guests queue before the hatch of a truck, and people read a kiosk.
    keepBox('the front of ' + q.id, q, front === '-x' ? -w - Math.min(5, openM) : -w, w, -d, front === '-x' ? d : d + openM);
  }
  assert.deepEqual([FLEET_SITES.length, ALLEY_SITES.length, FAIR_SITES.length, PATIO_SITES.length, PROP_SITES.length], [11, 92, 6, 10, 14]);
  assert.ok(met >= 3, met + ' things');
});

test('10. every other spot that answers E stays 3.5 m away from the edge of a stage, and out of the reach of its own E', () => {
  assert.ok(MIN_SPOT_CLEARANCE_M >= 3.5);
  const points = allInteractionPoints();
  assert.ok(points.length > 50);
  const all: { id: string; x: number; z: number }[] = [
    ...points.map((p) => ({ id: p.id, x: p.at[0], z: p.at[1] })), ...QUIZ_SPOTS.map((p) => ({ id: 'quiz ' + p.id, x: p.at[0], z: p.at[1] })), ...STOPS.map((p) => ({ id: 'shuttle ' + p.id, x: p.at[0], z: p.at[1] })),
    ...[...JOB_SPOTS, ...PRESS_SITES].map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...SPORT_SPOTS.map((q) => ({ id: q.title, x: q.at[0], z: q.at[1] })), ...TIGER_BADGES.map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })),
    ...[...VIEW_SITES, ...BOARD_SITES, ...STALL_SITES, ...CLOCK_SITES, ...BIKE_STATIONS, ...SHELTER_SITES, ...UMBRELLA_STAND_SITES].map((q) => ({ id: q.id, x: q.x, z: q.z })), { id: 'cheer spot', x: CHEER_SPOT[0], z: CHEER_SPOT[1] }, ...COURSES.flatMap((c) => [c.start, ...c.checkpoints.map((q) => q.at)].map((q) => ({ id: 'run ' + c.id, x: q[0], z: q[1] }))),
    ...allHabitatSpots().map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })),
  ];
  for (const q of all) { farFrom(q.id, q.x, q.z, MIN_SPOT_CLEARANCE_M); for (const s of BUSKING_SITES) assert.ok(Math.hypot(q.x - s.x, q.z - s.z) > TIP_RADIUS_M + 1.5, q.id); }
  // An open card of the club fair closes before the prompt of a stage comes.
  for (const q of FAIR_SITES) for (const s of BUSKING_SITES) assert.ok(Math.hypot(q.x - s.x, q.z - s.z) > LEAVE_RADIUS_M + TIP_RADIUS_M, s.id + ' and the tent ' + q.id);
  for (const d of DOG_SPECS) for (const [x, z] of [d.home, ...d.patrol]) farFrom(d.id, x, z, 1.8);
});

test('11. all 40 street events keep every one of their spots, and the three that make music start 15 m away', () => {
  assert.equal(EVENTS.length, 40);
  for (const e of EVENTS) for (const [name, q] of Object.entries(e.spots)) farFrom(e.id + '.' + name, q.x, q.z, MIN_SPOT_CLEARANCE_M);
  for (const id of ['cs-busking', 'cp-minju-night-cheer', 'cp-inchon-strings']) {
    const e = EVENTS.find((q) => q.id === id)!, at = e.spots[e.at];
    assert.ok(farFrom(id, at.x, at.z, MIN_MUSIC_EVENT_M) >= 15);
  }
});

test('12. every point of the missions and activities stays free, and so do the bus lines', () => {
  const spots: { id: string; x: number; z: number }[] = [], num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? walk(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) spots.push({ id, x: q.x, z: q.z });
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) spots.push({ id, x: o[0] as number, z: o[o.length - 1] as number });
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  assert.ok(spots.length > 2000, spots.length + ' points');
  for (const q of spots) farFrom(q.id, q.x, q.z, 1.8);
  for (const r of buildTransitRoutes(world)) for (const p of [...r.points, ...r.stops]) farFrom(r.spec.label, p.x, p.z, 2.5);
});

test('13. nothing that twenty-seven neighbouring modules draw near the ground comes within 0.8 m', async () => {
  const names = [
    'places/campus_terraces', 'places/campus_boards', 'places/campus_monuments', 'places/campus_flora', 'places/campus_festival', 'places/landmark_craft', 'places/science_beophu_craft', 'places/water_craft', 'places/road_craft',
    'places/anam_signage_craft', 'places/campus_arch_detail', 'places/campus_viewpoints', 'places/anam_alley_craft', 'places/anam_food_stalls', 'places/anam_bus_shelters', 'places/campus_clocks', 'places/campus_bike_stations',
    'places/night_campus', 'places/campus_club_fair', 'places/anam_cafe_patios', 'places/anam_subway_craft', 'gameplay/world_interactions', 'gameplay/anam_speed_traps', 'gameplay/campus_quiz', 'gameplay/campus_shuttle_travel', 'gameplay/campus_sports', 'gameplay/campus_running_club',
  ];
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const, m = new Matrix4();
  for (const name of names) {
    const h = harness();
    // Culling must not hide anything from this test.
    h.camera.position.set(Number.NaN, 20, Number.NaN);
    const { createModule: create } = (await import('../../src/' + name + '/module.ts')) as { createModule: ModuleFactory }, mod: GameModule = create(h.services);
    await mod.init();
    h.scene.updateMatrixWorld(true);
    let triangles = 0;
    h.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry, at = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
          corners.forEach((v, j) => v.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          triangles++;
          const [a, b, c] = corners;
          if (!BUSKING_SITES.some((s) => Math.min(a.x, b.x, c.x) < s.x + 4 && Math.max(a.x, b.x, c.x) > s.x - 4 && Math.min(a.z, b.z, c.z) < s.z + 4 && Math.max(a.z, b.z, c.z) > s.z - 4)) continue;
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.2));
          for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
            const w = n - u - v, x = (a.x * u + b.x * v + c.x * w) / n, z = (a.z * u + b.z * v + c.z * w) / n, over = (a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z);
            // Garlands and awnings hang above. Paint lies flat, but nobody may stand on it either.
            if (over > 2.6 || (over < 0.06 && name !== 'places/road_craft')) continue;
            for (const s of near(x, z, 6)) assert.ok(toStage(s, x, z) >= MIN_PROP_CLEARANCE_M - 0.05, s.id + ' is ' + toStage(s, x, z).toFixed(2) + ' m from ' + o.name + ' of ' + name);
          }
        }
      }
    });
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose();
  }
});

test('14. the audience has 3 m of open, walkable ground before every stage, and somebody walks by', () => {
  for (const s of BUSKING_SITES) {
    for (const u of [-1.2, -0.6, 0, 0.6, 1.2]) for (let d = 0.1; d <= 3; d += 0.1) {
      const [x, z] = pointOf(s, u, HALF_D_M + d), g = world.ground(x, z);
      assert.equal(world.buildingAt(x, z), null, s.id + ' faces a wall');
      assert.ok(g && !['stairs', 'water', 'indoor'].includes(g.surface) && Math.abs(g.y - world.ground(s.x, s.z)!.y) < 0.5, s.id + ' faces ' + g?.surface);
    }
    const [x, z] = pointOf(s, 0, HALF_D_M);
    assert.ok(WALKS.some((q) => segmentDistance(x, z, q.a, q.b) < 6), s.id + ' plays for nobody');
  }
});

test('15. no stage is heard where campus_ambience plays its own guitar, and no two stages are heard at once', () => {
  assert.equal(MIN_AMBIENCE_GUITAR_M, BUSKING_RADIUS_M + 24);
  assert.equal(ambienceGuitars, BUSKING_SPOTS);
  for (const s of BUSKING_SITES) {
    for (const q of BUSKING_SPOTS) assert.ok(Math.hypot(q.x - s.x, q.z - s.z) >= MIN_AMBIENCE_GUITAR_M, s.id + ' is ' + Math.hypot(q.x - s.x, q.z - s.z).toFixed(1) + ' m from ' + q.name);
    for (const q of BUSKING_SITES) assert.ok(q === s || Math.hypot(q.x - s.x, q.z - s.z) > 2 * AUDIBLE_M);
  }
});

// ---- look

test('16. shapes are finite, stay inside the footprint, and every triangle looks the way its corners turn', () => {
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let triangles = 0;
  for (const g of [buildProps(), buildPrints(), buildVeil()]) {
    for (const [name, at] of Object.entries(g.attributes)) for (const v of at.array) if (!Number.isFinite(v)) assert.fail(g.name + '.' + name);
    eachVertex(g, (v) => { assert.ok(Math.abs(v.x) <= HALF_W_M + 1e-6 && Math.abs(v.z) <= HALF_D_M + 1e-6 && v.y >= -SKIRT_M - 0.015 && v.y < 1.62, g.name + ' reaches ' + v.toArray().map((q) => q.toFixed(3)).join(', ')); });
    const at = g.getAttribute('position'), nor = g.getAttribute('normal');
    triangles += at.count / 3;
    for (let i = 0; i < at.count; i += 3) {
      a.fromBufferAttribute(at, i); b.fromBufferAttribute(at, i + 1).sub(a); c.fromBufferAttribute(at, i + 2).sub(a);
      b.cross(c);
      for (let k = 0; k < 3; k++) { c.fromBufferAttribute(nor, i + k); assert.ok(Math.abs(c.length() - 1) < 1e-4 && b.dot(c) > 0, g.name + ' triangle ' + i / 3); }
    }
    g.dispose();
  }
  assert.ok(triangles > 1500 && triangles < 9000, triangles + ' triangles');
});

/** Canvases that write down what is written on them. */
function recordCanvas(): { texts: string[]; sizes: string[]; restore(): void } {
  const texts: string[] = [], sizes: string[] = [], page = globalThis as { OffscreenCanvas?: unknown }, had = page.OffscreenCanvas;
  const g = new Proxy({}, { get: (_o, k: string) => (k === 'fillText' ? (t: string) => { texts.push(t); } : () => {}), set: () => true });
  page.OffscreenCanvas = class { constructor(w: number, h: number) { sizes.push(w + 'x' + h); } getContext(): unknown { return g; } };
  return { texts, sizes, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}

test('17. one atlas of 1024 x 1024 carries LIVE BUSKING, the song of every stage and the tip case in Korean, and its parts do not overlap', () => {
  const canvas = recordCanvas();
  try {
    const atlas = createBuskingAtlas(), said = canvas.texts.join(' ');
    assert.deepEqual([atlas.painted, canvas.sizes, ATLAS_PX], [true, ['1024x1024'], 1024]);
    for (const words of ['LIVE BUSKING', '오늘의 곡', '팁 케이스', '감사합니다', ...BUSKING_SITES.map((s) => s.song)]) assert.ok(said.includes(words), words);
    atlas.map.dispose();
  } finally { canvas.restore(); }
  assert.deepEqual(BUSKING_SITES.map((s) => twoLines(s.song).join(' / ')), ['민주광장 노을 / 어쿠스틱', '안암 밤거리 / 인디 발라드', '하나스퀘어 / 저녁 재즈']);
  const plain = createBuskingAtlas();
  assert.ok(!plain.painted && plain.map.image, 'without a canvas a plain colour stands in');
  const parts = [...BUSKING_SITES.flatMap((_, i) => [boardPart(i), scorePart(i)]), BANNER_PART, RUG_PART, GRILLE_PART, CARD_PART, NOTE_PART];
  parts.forEach(([x, y, w, h], i) => {
    assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS_PX && y + h <= ATLAS_PX, 'part ' + i);
    for (const [a, b, c, d] of parts.slice(i + 1)) assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, 'part ' + i + ' overlaps another');
  });
});

test('18. the budget holds: three instanced meshes at most, no light, no shadow casting, no collider, no file', async () => {
  const h = harness(), m = await started(h), sys = m.system!;
  h.environment.night = 1;
  settleSky(m);
  assert.equal(MAX_DRAW_CALLS, 3);
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.ok(o instanceof InstancedMesh && o.receiveShadow && !Array.isArray(o.material), o.name);
  });
  const s = sys.stats();
  assert.deepEqual([meshes, s.drawCalls, s.visibleDrawCalls, s.pointLightCount, s.colliderCount], [3, 3, 3, 0, 0]);
  h.environment.night = 0;
  settleSky(m);
  assert.equal(m.api.drawCalls, 2, 'by day the pool of light is not drawn');
  m.dispose();
  assert.deepEqual(h.calls, [], 'neither physics nor files are asked');
  assert.doesNotMatch(readdirSync(new URL(FOLDER, ROOT)).map((f) => text(FOLDER + f)).join('\n'), /PointLight\(|SpotLight\(|\.physics\b|fetch\(|Math\.random\(|Date\.now|new Audio\(|\.(?:mp3|ogg|wav)\b/);
});

test('19. a stage is drawn within 120 m on the ground plane, at any height, with its own board', async () => {
  assert.equal(CULL_DISTANCE_M, 120);
  const h = harness(), m = await started(h), sys = m.system!, at = new Matrix4();
  for (const s of BUSKING_SITES) for (const [d, on] of [[119.9, true], [120.1, false]] as const) {
    h.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    m.frame!.stream!(FRAME);
    const want = BUSKING_SITES.filter((q) => Math.hypot(q.x - h.camera.position.x, q.z - h.camera.position.z) <= 120);
    assert.deepEqual(sys.visibleStages.map((q) => q.site), want);
    assert.equal(want.includes(s), on, s.id + ' at ' + d);
    for (const mesh of sys.meshes) {
      assert.equal(mesh.count, want.length);
      if (want.length === 0) assert.equal(mesh.visible, false);
      want.forEach((q, i) => { mesh.getMatrixAt(i, at); assert.ok(Math.hypot(at.elements[12] - q.x, at.elements[14] - q.z) < 0.01, q.id); assert.ok(mesh.boundingBox!.containsPoint(new Vector3(q.x, at.elements[13] + 1, q.z))); });
    }
    const column = sys.meshes[1].geometry.getAttribute('aColumn');
    want.forEach((q, i) => { assert.equal(column.getX(i), q.index, 'its own song'); });
  }
  const before = sys.visibleStages;
  for (const bad of [Number.NaN, Infinity]) { h.camera.position.x = bad; m.frame!.stream!(FRAME); assert.deepEqual(sys.visibleStages, before, 'a broken camera keeps the last picture'); }
  m.dispose();
});

test('20. the clip lamp is off by day and comes on from dusk without a jump', async () => {
  let last = 0;
  for (let n = 0; n <= 100; n++) { const v = glowOf(n / 100); assert.ok(v >= last && v - last < 0.05, 'at ' + n); last = v; }
  assert.deepEqual([glowOf(0), glowOf(-1), glowOf(Number.NaN), glowOf(undefined), glowOf(1)], [0, 0, 0, 0, 1]);
  const h = harness(), m = await started(h), sys = m.system!;
  assert.equal(sys.stats().lampGlow, 0);
  h.environment.night = 1;
  m.frame!.stream!(FRAME);
  assert.equal(sys.stats().lampGlow, LAMP_GLOW);
  assert.ok((sys.meshes[0].material as MeshStandardNodeMaterial).emissiveNode && (sys.meshes[1].material as MeshStandardNodeMaterial).emissiveNode);
  const shares = [...sys.meshes[0].geometry.getAttribute('aFinish').array].filter((_, i) => i % 4 === 2);
  assert.ok(shares.some((v) => v === 1) && shares.every((v) => v === 1 || (v > 0 && v < 0.24)), 'a bulb, and a soft shine on what stands around it');
  m.dispose();
});

test('21. rain puts lamp and LED out and covers the things within two seconds, and the LED sleeps outside the hours', async () => {
  const h = harness(), m = await started(h), sys = m.system!;
  h.environment.night = 1;
  m.frame!.stream!(FRAME);
  assert.ok(sys.stats().ledGlow > 0 && sys.stats().cover === 0);
  for (const [weather, rain] of [['rain', 0], ['clear', 0.3], ['clear', Number.NaN]] as const) {
    Object.assign(h.environment, { weather, rain });
    m.frame!.stream!(FRAME);
    assert.ok(sys.stats().cover > 0 && sys.stats().cover < 0.1, 'it takes a moment');
    settleSky(m);
    assert.deepEqual([sys.stats().lampGlow, sys.stats().ledGlow, sys.stats().cover], [0, 0, 1], weather + ' ' + rain);
    assert.equal(sys.meshes[2].visible, true, 'the covers are drawn');
    Object.assign(h.environment, { weather: 'cloudy', rain: 0.1 });
    settleSky(m);
    assert.deepEqual([sys.stats().lampGlow, sys.stats().cover], [LAMP_GLOW, 0]);
  }
  h.environment.clockMinutes = 700;
  settleSky(m);
  assert.equal(sys.stats().ledGlow, 0);
  m.dispose();
});

test('22. a frame leaves no litter and sends no buffer while the same stages stay in reach', async () => {
  const h = harness(), m = await started(h), versions = (): number[] => m.system!.meshes.map((q) => q.instanceMatrix.version), before = versions();
  h.camera.position.x += 1;
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const frame = (): void => { m.frame!.stream!(FRAME); };
  for (let i = 0; i < 60_000; i++) frame();
  const litter = Math.min(...Array.from({ length: 4 }, () => { collect(); const used = process.memoryUsage().heapUsed; for (let i = 0; i < 20_000; i++) frame(); return process.memoryUsage().heapUsed - used; }));
  // One object per frame would be 40 bytes or more.
  assert.ok(litter < 20_000 * 40, litter + ' bytes');
  assert.deepEqual(versions(), before);
  const body = /  update\(dt: number\): void \{([\s\S]*?)\n  \}/.exec(text(FOLDER + 'system.ts'))![1];
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone)\(|\[\s*\.\.\.|for \(const/);
  m.dispose();
});

test('23. dispose() frees everything once, may be repeated, and the module can start again', async () => {
  const h = harness(), page = globalThis as { window?: unknown };
  page.window = {};
  try {
    const m = await started(h), sys = m.system!, freed = new Map<object, number>(), all = new Set<object>();
    assert.equal((page.window as Window).__campusBusking, m.api);
    for (const q of sys.meshes) for (const o of [q, q.geometry, q.material as Material]) all.add(o);
    all.add(sys.atlas.map);
    for (const o of all) (o as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed.set(o, (freed.get(o) ?? 0) + 1); });
    assert.equal(all.size, 10);
    m.dispose(); m.dispose(); sys.dispose();
    assert.deepEqual([freed.size, new Set(freed.values()).size, h.scene.children.length, m.system, m.performer], [10, 1, 0, null, null]);
    assert.equal('__campusBusking' in (page.window as object), false);
    m.frame!.stream!(FRAME); m.frame!.ui!(FRAME); m.tick!.script!(TICK); m.tick!.resolve!(TICK); m.reset!(1); sys.update(1);
    assert.deepEqual([m.api.activeId, m.api.playing, m.api.drawCalls], [null, false, 0]);
    await m.init();
    assert.equal(h.scene.children.length, 1);
    m.dispose();
  } finally { delete page.window; }
});

test('24. missing ground and broken numbers leave a stage out, and the others keep their own boards', () => {
  const flat = (y: number | null): WorldQuery => ({ ...world, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'sidewalk', placeId: null }) });
  for (const y of [null, Number.NaN, Infinity]) { assert.equal(stageMatrix(flat(y), MINJU), null); const sys = new BuskingSystem(harness(MINJU, flat(y)).services); assert.deepEqual([sys.placements.length, sys.stats().visibleDrawCalls], [0, 0]); sys.dispose(); }
  for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }]) assert.equal(stageMatrix(world, { ...MINJU, ...bad }), null);
  const sys = new BuskingSystem(harness(HANA).services, [{ ...MINJU, x: Number.NaN }, HANA]);
  assert.deepEqual([sys.placements.length, sys.meshes[1].geometry.getAttribute('aColumn').getX(0)], [1, 2]);
  assert.ok(sys.meshes.every((q) => [...q.instanceMatrix.array].every(Number.isFinite)));
  sys.dispose();
});

// ---- Web Audio without a browser. It refuses every number that a browser would refuse and works out the value of a parameter at any time.

const finite = (v: number, what: string): number => { assert.ok(typeof v === 'number' && Number.isFinite(v), what + ' ' + v); return v; };
class Param {
  #base: number;
  #events: { type: 'set' | 'linear' | 'exp'; v: number; t: number }[] = [];
  readonly #audio: FakeAudio;
  constructor(audio: FakeAudio, v: number) { this.#audio = audio; this.#base = v; }
  get value(): number { return this.at(this.#audio.currentTime); }
  set value(v: number) { this.#base = finite(v, 'value'); this.#audio.writes++; }
  #add(type: 'set' | 'linear' | 'exp', v: number, t: number): void {
    finite(v, type);
    assert.ok(finite(t, 'time') >= 0);
    if (type === 'exp') assert.ok(v > 0, 'exponential ramp to ' + v);
    this.#audio.writes++;
    // The start of the last ramp is all that is needed of the past.
    const now = this.#audio.currentTime;
    while (this.#events.length > 1 && this.#events[1].t < now) this.#base = this.#events.shift()!.v;
    this.#events.push({ type, v, t });
    this.#events.sort((a, b) => a.t - b.t);
  }
  setValueAtTime(v: number, t: number): void { this.#add('set', v, t); }
  linearRampToValueAtTime(v: number, t: number): void { this.#add('linear', v, t); }
  exponentialRampToValueAtTime(v: number, t: number): void { this.#add('exp', v, t); }
  cancelScheduledValues(t: number): void { finite(t, 'cancel'); this.#events = this.#events.filter((e) => e.t < t); }
  at(t: number): number {
    let v = this.#base, from = 0;
    for (const e of this.#events) {
      if (e.t <= t) { v = e.v; from = e.t; continue; }
      const k = (t - from) / (e.t - from);
      if (e.type === 'linear') return v + (e.v - v) * k;
      return e.type === 'exp' && v > 0 ? v * (e.v / v) ** k : v;
    }
    return v;
  }
}
type Kind = 'gain' | 'filter' | 'oscillator' | 'source' | 'panner' | 'speakers';
class Node {
  readonly outs = new Set<Node>();
  readonly gain: Param; readonly frequency: Param; readonly Q: Param; readonly pan: Param; readonly playbackRate: Param;
  readonly kind: Kind;
  type = ''; loop = false; buffer: { data: Float32Array } | null = null; onended: (() => void) | null = null;
  started = -1; stopped = Infinity; dropped = false;
  constructor(audio: FakeAudio, kind: Kind) { this.kind = kind; this.gain = new Param(audio, 1); this.frequency = new Param(audio, 440); this.Q = new Param(audio, 1); this.pan = new Param(audio, 0); this.playbackRate = new Param(audio, 1); }
  connect(n: Node): void { this.outs.add(n); }
  disconnect(): void { this.outs.clear(); this.dropped = true; }
  start(t = 0, offset = 0): void { assert.ok(this.started < 0 && finite(t, 'start') >= 0 && finite(offset, 'offset') >= 0); this.started = t; }
  stop(t = 0): void { assert.ok(this.started >= 0 && finite(t, 'stop') >= 0); this.stopped = Math.min(this.stopped, t); }
}
class FakeAudio {
  currentTime = 0; readonly sampleRate = 48000; state: AudioContextState = 'running'; writes = 0; closed = 0; made = 0; oscillators = 0;
  /** Sources that still sound or will, as a real context keeps them. */
  live: Node[] = [];
  readonly fixed: Node[] = [];
  readonly destination = new Node(this, 'speakers');
  #make(kind: Kind): Node { this.made++; return new Node(this, kind); }
  createGain(): Node { const n = this.#make('gain'); if (this.fixed.length < 5) this.fixed.push(n); return n; }
  createBiquadFilter(): Node { return this.#make('filter'); }
  createStereoPanner(): Node { const n = this.#make('panner'); this.panner = n; return n; }
  panner: Node | null = null;
  createOscillator(): Node { this.oscillators++; const n = this.#make('oscillator'); this.live.push(n); return n; }
  createBufferSource(): Node { const n = this.#make('source'); this.live.push(n); return n; }
  createBuffer(_channels: number, length: number, rate: number): unknown { const data = new Float32Array(length); return { length, sampleRate: rate, data, copyToChannel(q: Float32Array) { data.set(q); } }; }
  async resume(): Promise<void> { this.state = 'running'; }
  async suspend(): Promise<void> { this.state = 'suspended'; }
  async close(): Promise<void> { this.closed++; this.state = 'closed'; }
  pass(s: number): void { if (this.state === 'running') this.currentTime += s; this.live = this.live.filter((n) => !n.dropped && n.stopped > this.currentTime); }
  get port(): BuskingAudioContext { return this as unknown as BuskingAudioContext; }
  /** Loudest possible sum at the speakers right now. */
  get output(): number {
    const path = (n: Node): number => (n === this.destination ? 1 : [...n.outs].reduce((sum, o) => sum + (o.kind === 'gain' ? o.gain.value : 1) * path(o), 0));
    return this.live.filter((n) => n.started >= 0 && n.started <= this.currentTime).reduce((sum, n) => sum + path(n), 0);
  }
  /** Fixed gains in the order in which they are made: mix, place, yield, volume, gate. */
  level(i: 0 | 1 | 2 | 3 | 4): number { return this.fixed[i].gain.value; }
}
interface Playing extends Harness { readonly m: CampusBuskingModule; readonly audio: FakeAudio; run(seconds: number, dt?: number): Promise<void>; to(site: BuskingSite, distance: number): void }
async function playing(site: BuskingSite = HANA, distance = 2): Promise<Playing> {
  const h = harness(site), audio = new FakeAudio(), m = createCampusBusking(h.services, { createContext: () => audio.port, startImmediately: true });
  await m.init();
  const run = async (seconds: number, dt = 1 / 30): Promise<void> => {
    for (let t = 0; t < seconds - 1e-9; t += dt) { audio.pass(dt); m.frame!.stream!(FRAME); m.frame!.ui!({ ...FRAME, frameDt: dt }); if (audio.state !== 'running') await Promise.resolve(); }
  };
  const to = (s: BuskingSite, d: number): void => { const [x, z] = pointOf(s, 0, d); Object.assign(h.player.position, { x, z, y: world.ground(x, z)?.y ?? 0 }); h.camera.position.set(x, 20, z); };
  to(site, distance);
  return Object.assign(h, { m, audio, run, to });
}

test('25. instruments are finite, end at 0, sound at their pitch, and come out the same every time', () => {
  for (const [voice, notes] of [['string', STRING_NOTES], ['keys', KEY_NOTES], ['thump', [60]], ['snap', [60]], ['clap', [60]]] as const) for (const midi of notes) {
    const a = render(voice as Voice, midi);
    assert.ok(a.every((v) => Number.isFinite(v) && Math.abs(v) <= 1), voice + midi);
    assert.ok(Math.max(...a.map(Math.abs)) > 0.8 && a[0] === 0 && Math.abs(a[a.length - 1]) < 1e-6, voice + midi);
    assert.deepEqual(a, render(voice as Voice, midi));
    if (voice !== 'string' && voice !== 'keys') continue;
    // The strongest repetition near the wanted period.
    const period = 24000 / hz(midi), from = 3000, corr = (lag: number): number => { let s = 0; for (let i = 0; i < 4000; i++) { const k = Math.floor(lag), f = lag - k; s += a[from + i] * (a[from + i + k] * (1 - f) + a[from + i + k + 1] * f); } return s; };
    let best = 0, top = -Infinity;
    for (let lag = period * 0.94; lag < period * 1.06; lag += 0.02) { const v = corr(lag); if (v > top) { top = v; best = lag; } }
    assert.ok(Math.abs(1200 * Math.log2(best / period)) < 12, voice + midi + ' is ' + (1200 * Math.log2(period / best)).toFixed(1) + ' cents off');
  }
});

test('26. each stage has a loop of four bars of its own: folk, a dreamy ballad with electric piano, and swinging sevenths with a cajon', () => {
  const { minju_square: folk, chamsari_corner: ballad, hana_square: jazz } = TUNES;
  assert.equal(new Set(Object.values(TUNES).map((t) => t.chords.map((c) => c.name).join())).size, 3);
  for (const t of Object.values(TUNES)) {
    assert.deepEqual([t.chords.length, t.pluck.length, t.thump.length, t.snap.length, t.keys.length], [4, 8, 8, 8, 8]);
    for (const c of t.chords) assert.ok(c.bass >= 36 && c.bass < c.tones[0] && c.tones.every((n, i) => i === 0 || n > c.tones[i - 1]) && c.tones[3] <= 76, c.name);
    assert.ok(t.thump.some((v) => v > 0) && t.pad > 0 && eighthOf(t, true) < eighthOf(t, false));
  }
  assert.ok(ballad.keys.some((v) => v > 0) && ballad.bpm < folk.bpm && folk.keys.every((v) => v === 0));
  assert.ok(jazz.chords.every((c) => /7|13/.test(c.name)) && jazz.swing > 0.2 && jazz.thump.filter((v) => v > 0).length >= 4);
});

test('27. the music is gone at 24 m, grows smoothly towards the stage, and moves with the head', async () => {
  assert.equal(AUDIBLE_M, 24);
  let last = 0;
  for (let d = 24; d >= 0; d -= 0.1) { const v = falloff(d); assert.ok(v >= last && v - last < 0.015, 'at ' + d); last = v; }
  assert.deepEqual([falloff(24), falloff(30), falloff(Number.NaN), falloff(-1), falloff(0)], [0, 0, 0, 0, 1]);
  const g = await playing(MINJU, 24.3);
  await g.run(2);
  assert.deepEqual([g.m.api.activeId, g.audio.made], [null, 0], 'no context before there is something to hear');
  const heard: number[] = [];
  for (const d of [20, 12, 6, 2]) { g.to(MINJU, d); await g.run(1.5); heard.push(g.audio.level(1)); assert.equal(g.m.api.activeId, 'minju_square'); assert.ok(g.m.api.playing); }
  assert.ok(heard.every((v, i) => i === 0 || v > heard[i - 1]) && heard[0] > 0 && heard[3] > 0.95, heard.join());
  g.to(MINJU, 6);
  // Right of the camera points along +x of its matrix.
  const look = (yaw: number): void => { g.camera.rotation.set(0, yaw, 0); g.camera.updateMatrixWorld(true); };
  look(MINJU.yaw + Math.PI / 2); await g.run(1); const one = g.audio.panner!.pan.value;
  look(MINJU.yaw - Math.PI / 2); await g.run(1); const other = g.audio.panner!.pan.value;
  assert.ok(one * other < 0 && Math.abs(one) > 0.3 && Math.abs(one) <= 0.7, one + ' ' + other);
  g.to(MINJU, 40);
  await g.run(5);
  assert.deepEqual([g.m.api.playing, g.audio.level(1), g.audio.level(4), g.audio.state], [false, 0, 0, 'suspended'], 'exactly silent, and the context rests');
  g.m.dispose();
});

test('28. they play from 15:00 to 23:30 and stop for the rain', async () => {
  for (const [m, on] of [[899, false], [900, true], [1200, true], [1410, true], [1411, false], [60, false], [900 + 1440, true], [Number.NaN, false], [Infinity, false]] as const) assert.equal(isBuskingHour(m), on, String(m));
  assert.equal(isPerforming({ clockMinutes: 1000, weather: 'cloudy', rain: 0.24 }), true);
  for (const bad of [{ weather: 'rain', rain: 0 }, { weather: 'clear', rain: 0.25 }, { weather: 'clear', rain: Number.NaN }]) assert.equal(isPerforming({ clockMinutes: 1000, ...bad }), false);
  const g = await playing();
  await g.run(4);
  const notes = g.m.performer!.band!.notes;
  assert.ok(notes > 10 && g.audio.output > 0.01, notes + ' notes');
  for (const [change, back] of [[{ weather: 'rain' }, { weather: 'clear' }], [{ rain: 0.4 }, { rain: 0 }], [{ clockMinutes: 1420 }, { clockMinutes: 1200 }]] as const) {
    Object.assign(g.environment, change);
    await g.run(1);
    assert.deepEqual([g.m.api.playing, g.audio.level(4), g.audio.output], [false, 0, 0], JSON.stringify(change));
    const before = g.m.performer!.band!.notes;
    await g.run(4);
    assert.equal(g.m.performer!.band!.notes, before);
    Object.assign(g.environment, back);
    await g.run(2);
    assert.ok(g.m.api.playing && g.m.performer!.band!.notes > before && g.audio.output > 0.01, 'and goes on after ' + JSON.stringify(change));
  }
  g.m.dispose();
  assert.equal(g.audio.closed, 1);
});

test('29. the band gives way to a pursuit, the bells of the hour, the radio, talk, menus and rooms, and follows both sliders', async () => {
  const g = await playing(HANA), giving = (): number => g.audio.level(2), radio = { ...radioState.now }, had = settings.now;
  const near01 = (a: number, b: number, what: string): void => { assert.ok(Math.abs(a - b) < 0.01, what + ': ' + a); };
  try {
    radioState.set({ station: 0, onPhone: false });
    await g.run(2);
    near01(giving(), 1, 'peace');
    for (const state of ['chasing', 'searching']) { g.sim.pursuit.state = state; await g.run(1); near01(giving(), YIELD.pursuit, state); g.sim.pursuit.state = 'none'; await g.run(1); near01(giving(), 1, 'after it'); }
    radioState.set({ station: 1, onPhone: true });
    await g.run(1);
    near01(giving(), YIELD.radio, 'radio on the phone');
    radioState.set({ station: 1, onPhone: false });
    await g.run(1);
    near01(giving(), 1, 'a radio in somebody else’s car');
    g.player.vehicle = 2;
    await g.run(1);
    near01(giving(), YIELD.radio * YIELD.car, 'radio in the own car');
    g.player.vehicle = null;
    radioState.set({ station: 0 });
    g.hud.subtitle = { speaker: 'A', text: '안녕', untilTick: 1e9 };
    await g.run(1);
    near01(giving(), YIELD.talk, 'talk');
    g.hud.subtitle = null;
    // The clock of 하나스퀘어 stands 23 m away and rings at the hour.
    g.environment.clockMinutes = 1199.5;
    await g.run(0.5);
    g.environment.clockMinutes = 1200.1;
    await g.run(1);
    near01(giving(), YIELD.bells, 'bells');
    await g.run(12);
    near01(giving(), 1, 'after the bells');
    settings.set('master', 1); settings.set('ambience', 1);
    await g.run(0.5);
    near01(g.audio.level(3), 1, 'both sliders up');
    settings.set('master', 0.5);
    await g.run(0.5);
    near01(g.audio.level(3), 0.25, 'squared like the mixer');
    settings.set('ambience', 0);
    await g.run(0.5);
    assert.equal(g.audio.output, 0);
    settings.set('ambience', 1);
    for (const screen of ['paused', 'map', 'title', 'credits'] as const) { g.hud.screen = screen; await g.run(1); assert.equal(g.audio.level(4), 0, screen); }
    g.hud.screen = 'playing';
    await g.run(1);
    assert.ok(g.audio.output > 0);
    // Below the lawn lies the exhibition hall of 하나스퀘어.
    const { ground } = g.services.world;
    (g.services as { world: WorldQuery }).world = { ...world, ground: (x, z, y) => (y === undefined ? ground(x, z) : { y: -2, normal: { x: 0, y: 1, z: 0 }, surface: 'indoor', placeId: 'hana_square' }) };
    await g.run(1);
    assert.deepEqual([g.m.api.playing, g.audio.output], [false, 0], 'indoors');
  } finally {
    radioState.set(radio);
    settings.set('master', had.master); settings.set('ambience', had.ambience);
    g.m.dispose();
  }
});

test('30. an encore strums at once, plays faster and fuller for ten seconds, and then goes back', async () => {
  const count = async (g: Playing, s: number): Promise<number> => { const from = g.m.performer!.band!.notes; await g.run(s); return g.m.performer!.band!.notes - from; };
  for (const site of BUSKING_SITES) {
    const g = await playing(site);
    await g.run(3);
    const calm = await count(g, 9);
    const before = g.m.performer!.band!.notes;
    g.m.performer!.encore();
    assert.ok(g.m.performer!.band!.notes - before >= 5, 'the first chord comes at once');
    const lively = await count(g, 9);
    assert.ok(g.m.performer!.band!.encore && lively > calm * 1.4, site.id + ': ' + calm + ' and ' + lively + ' notes');
    assert.equal(ENCORE_S, 10);
    await g.run(1.6);
    assert.deepEqual([g.m.performer!.band!.encore, g.m.performer!.stats.encoreS], [false, 0]);
    const after = await count(g, 9);
    assert.ok(Math.abs(after - calm) <= calm * 0.2, site.id + ': ' + calm + ' and later ' + after);
    g.m.dispose();
  }
});

test('31. without Web Audio, or with a context that cannot be made, everything runs on silently', async () => {
  for (const createContext of [() => null, () => { throw new Error('no device'); }, undefined]) {
    const h = harness(HANA), m = createCampusBusking(h.services, { ...(createContext ? { createContext } : {}), startImmediately: true });
    await m.init();
    for (let i = 0; i < 100; i++) { m.frame!.stream!(FRAME); m.frame!.ui!(FRAME); }
    m.performer!.encore(); m.performer!.applaud();
    assert.deepEqual([m.performer!.stats.state, m.performer!.band, m.api.playing, m.api.activeId], ['headless', null, true, 'hana_square']);
    m.reset!(1);
    m.dispose();
  }
});

test('32. 20,000 frames with broken clocks, places, frame times and weather never write a broken number or pile up voices', async () => {
  const g = await playing(HANA);
  let a = 1, peak = 0, most = 0, clock = 900;
  const r = (): number => (a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296, bad = [Number.NaN, Infinity, -Infinity, -1e9, 1e300];
  const maybe = (v: number, p = 0.01): number => (r() < p ? bad[Math.floor(r() * bad.length)] : v);
  for (let i = 0; i < 20_000; i++) {
    const s = BUSKING_SITES[Math.floor(i / 1500) % 3];
    clock = r() < 0.0005 ? r() * 1440 : (clock + 1 / 30) % 1440;
    if (clock < 890) clock = 890;
    Object.assign(g.environment, { clockMinutes: maybe(clock), rain: maybe(r() < 0.9 ? 0 : r()), night: maybe(r()), wetness: maybe(r()), weather: r() < 0.01 ? 'rain' : 'clear' });
    Object.assign(g.player.position, { x: maybe(s.x + 14 * r()), y: maybe(world.terrainHeight(s.x, s.z)), z: maybe(s.z) });
    g.camera.position.x = maybe(s.x);
    g.camera.matrixWorld.elements[0] = maybe(1);
    g.hud.screen = r() < 0.01 ? 'paused' : 'playing';
    if (r() < 0.003) g.m.performer!.encore();
    if (r() < 0.003) g.m.performer!.applaud();
    const frameDt = maybe(1 / 30);
    // Now and then the sound runs on while no frame is drawn.
    g.audio.pass(r() < 0.001 ? 5 : 1 / 30);
    g.m.frame!.stream!({ ...FRAME, frameDt });
    g.m.frame!.ui!({ ...FRAME, frameDt });
    most = Math.max(most, g.m.performer!.band?.voices ?? 0);
    if (i % 10 === 0) { const out = g.audio.output; assert.ok(Number.isFinite(out) && out >= 0 && out < 3, 'output ' + out); peak = Math.max(peak, out); }
    if (g.audio.state !== 'running') await Promise.resolve();
  }
  assert.ok(g.m.performer!.band!.notes > 1500 && g.audio.oscillators > 50 && peak > 0.05, [g.m.performer!.band!.notes, g.audio.oscillators, peak].join(' '));
  assert.ok(most > 5 && most <= MAX_VOICES, most + ' voices');
  assert.ok(g.m.system!.meshes.every((q) => [...q.instanceMatrix.array].every(Number.isFinite)));
  g.m.dispose();
  // The band by itself: nothing is left connected after dispose().
  const audio = new FakeAudio(), band = new BuskingBand(audio.port);
  band.play('minju_square');
  for (let i = 0; i < 60; i++) { audio.pass(1 / 30); band.update(); }
  assert.ok(band.voices > 0 && band.tuning === 0);
  band.dispose(); band.dispose(); band.update(); band.play('hana_square'); band.startEncore();
  assert.equal(band.voices, 0);
});

// ---- tips, in the real Game

const CONTENT = checkContent({
  activities: json('activities'), map: json('map'), opening: json('opening'),
  missions: ['story', 'side'].flatMap((d) => (json(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: json(d + '/' + n) }))),
}, contentSpecs);
const quietMissions = Object.fromEntries(CONTENT.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done', step: 0, best: 1 }]));
const games = new WeakMap<Services, Game>();
const { script } = Game.prototype;
Game.prototype.script = function (this: Game, c): void { games.set(this.s, this); script.call(this, c); };
after(() => { Game.prototype.script = script; });

interface Over { money?: number; progress?: Record<string, number>; clock?: number }
/** A save after the opening, in which no mission starts by itself. */
const freeSave = (over: Over = {}): SaveV1 => ({
  version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: over.clock ?? 1080, collectibles: [], unlockedRespawns: [],
  missions: { opening: { state: 'done', step: 10, best: 1 }, ...quietMissions } as SaveV1['missions'], progress: over.progress ?? {},
  player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: over.money ?? 20000, credits: 0, warningPoints: 0 },
});

/** The game without a screen: map, physics, keys, player and rules, with the stages in their place behind them. */
async function play(over: Over = {}, storage = new Map<string, string>()) {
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
  const paid: { delta: number; reason: string; balance: number }[] = [], heard: string[] = [];
  events.on('money.changed', (e) => { paid.push({ ...e }); });
  const deaf = onCue((c) => { heard.push(c); });
  const camera = createCamera(s, () => { input.frame(); }), body = createPlayer(s, camera.rig), mod = createCampusBusking(s, { createContext: () => null });
  const g: { other: HudState['prompt'] } = { other: null };
  const other: GameModule = { name: 'other', async init() {}, tick: { resolve() { if (g.other) s.hud.prompt = g.other; } }, dispose() {} };
  const modules = [
    environment.module, createPhysics(s), createGameplay(s, () => Promise.resolve(CONTENT)), createWorldInteractions(s, { headless: true, audioContext: null }),
    createNpcInteractions(s, { headless: true }), createCampusCodex(s, { headless: true }), createCampusQuiz(s, { headless: true }), createCampusRunningClub(s, { audioContext: null }), other, mod, body.module,
  ];
  if (storage.size === 0) s.save.write(freeSave(over));
  const loop = createLoop(modules, { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); } });
  for (const m of modules) await m.init();
  body.control.spawn({ x: -30, y: world.ground(-30, 40)!.y + 0.02, z: 40 }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  const step = (ticks = 4): void => { for (let i = 0; i < ticks; i++) { loop.runTicks(1); mod.frame!.ui!(FRAME); } };
  step(10);
  const game = games.get(s)!;
  assert.ok(game);
  return Object.assign(g, {
    s, mod, game, storage, step, heard, paid,
    /** Puts the player before a stage, this far from its middle. */
    at(site: BuskingSite, distance = 1.9): void {
      const [x, z] = pointOf(site, 0, distance);
      s.physics.character(entities.playerId)!.teleport({ x, y: world.ground(x, z)!.y + 0.02, z }, site.yaw);
      step(6);
      const p = entities.get(entities.playerId)!.position;
      assert.ok(Math.hypot(p.x - x, p.z - z) < 0.12, site.id + ': the player stands elsewhere');
    },
    press(): void { input.port.inject('interact', 1, 1); step(4); },
    toast: (part: string) => s.hud.toasts.find((q) => (q.title + ' ' + q.body).includes(part)),
    saved(): SaveV1 { const r = s.save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; },
    tips: (): number[] => paid.filter((p) => p.reason === 'busking:tip').map((p) => p.delta),
    end(): void { deaf(); for (const m of [...modules].reverse()) m.dispose(); assert.deepEqual(errors, []); },
  });
}
const COOL_TICKS = COOLDOWN_S * 60 + 10;

test('33. the prompt comes within 2.6 m of the middle and not beyond, and names tip or applause by the wallet', async () => {
  assert.deepEqual([TIP_RADIUS_M, promptFor(1000), promptFor(999), TIP_PROMPT, CHEER_PROMPT], [2.6, TIP_PROMPT, CHEER_PROMPT, '버스킹 팁 주기 (₩1,000 · 앵콜)', '박수로 버스킹 응원하기']);
  const g = await play();
  for (const site of BUSKING_SITES) {
    g.at(site, TIP_RADIUS_M + 0.15);
    assert.notEqual(g.s.hud.prompt?.text, TIP_PROMPT, site.id);
    g.at(site, TIP_RADIUS_M - 0.15);
    assert.deepEqual(g.s.hud.prompt, { key: 'E', text: TIP_PROMPT }, site.id);
    for (const m of g.s.hud.markers) assert.ok(Math.hypot(m.position.x - site.x, m.position.z - site.z) >= 3.5, site.id + ' is too close to ' + m.id);
  }
  g.at(HANA, TIP_RADIUS_M + 0.15);
  g.press();
  assert.deepEqual(g.tips(), [], 'E does nothing out of reach');
  g.at(HANA);
  g.game.g.money = 999;
  g.step();
  assert.deepEqual(g.s.hud.prompt, { key: 'E', text: CHEER_PROMPT });
  g.end();
});

test('34. E takes ₩1,000, starts the encore, thanks, counts, and raises the good name once for every stage', async () => {
  const g = await play({ money: 10000, progress: { fame: 5 } });
  BUSKING_SITES.forEach((site, i) => {
    g.at(site);
    g.heard.length = 0;
    const had = g.s.hud.money;
    g.press();
    assert.equal(g.tips().length, i + 1);
    assert.equal(g.tips()[i], -1000);
    assert.equal(g.s.hud.money, had - 1000);
    assert.ok(g.mod.performer!.stats.encoreS > 9 && g.mod.performer!.stats.encoreS <= 10, 'encore');
    assert.ok(g.toast('앵콜! ' + site.song) && g.toast('명성 +2') && g.toast(i + 1 + '/3'), JSON.stringify(g.s.hud.toasts));
    assert.equal(g.s.hud.subtitle?.text, site.thanks[0]);
    assert.deepEqual(g.heard, ['receipt']);
    const { progress, player } = g.saved();
    assert.deepEqual([progress[TIPPED_KEY], progress[COUNT_KEY], progress[FAME_KEY], player.money], [(1 << (i + 1)) - 1, i + 1, 5 + 2 * (i + 1), g.s.hud.money]);
    assert.deepEqual([g.mod.api.tippedMask, g.mod.api.tipCount, g.mod.api.activeId, g.mod.api.playing], [(1 << (i + 1)) - 1, i + 1, site.id, true]);
    g.step(COOL_TICKS);
  });
  g.press();
  assert.equal(g.s.hud.subtitle?.text, HANA.thanks[1], 'an old friend by now');
  assert.deepEqual([g.saved().progress[TIPPED_KEY], g.saved().progress[COUNT_KEY], g.saved().progress[FAME_KEY]], [ALL_TIPPED, 4, 11], 'no second fame');
  g.end();
});

test('35. whoever has less than ₩1,000 claps for nothing, and nothing is taken or counted', async () => {
  const g = await play({ money: 999 });
  g.at(CHAMSARI);
  g.press();
  assert.deepEqual([g.tips(), g.s.hud.money, g.mod.last], [[], 999, { site: 'chamsari_corner', paid: false, fresh: false }]);
  assert.ok(g.toast('박수'), JSON.stringify(g.s.hud.toasts));
  assert.deepEqual([g.mod.api.tippedMask, g.mod.api.tipCount, g.game.g.progress[FAME_KEY] ?? 0, g.mod.performer!.stats.encoreS], [0, 0, 0, 0]);
  assert.equal(g.mod.cooldownS > 17, true, 'applause rests as well');
  g.end();
});

test('36. after E the prompt rests for 18 seconds at every stage', async () => {
  assert.equal(COOLDOWN_S, 18);
  const g = await play();
  g.at(MINJU);
  g.press();
  assert.equal(g.s.hud.prompt, null);
  g.press();
  g.step(17 * 60);
  g.press();
  assert.deepEqual([g.s.hud.prompt, g.tips().length], [null, 1]);
  g.step(70);
  assert.equal((g.s.hud as HudState).prompt?.text, TIP_PROMPT);
  g.press();
  assert.equal(g.tips().length, 2);
  g.end();
});

test('37. in the rain and outside the hours nobody asks for anything', async () => {
  const g = await play({ clock: 1080 });
  g.at(MINJU);
  assert.equal(g.s.hud.prompt?.text, TIP_PROMPT);
  g.s.environment.setWeather('rain', 0);
  g.step(4);
  g.press();
  assert.deepEqual([g.s.hud.prompt, g.tips(), g.mod.near], [null, [], null]);
  g.s.environment.setWeather('clear', 0);
  g.step(4);
  assert.equal(g.s.hud.prompt?.text, TIP_PROMPT);
  for (const m of [800, 1430]) { g.s.environment.setClock(m); g.step(4); g.press(); assert.deepEqual([g.s.hud.prompt, g.tips()], [null, []], String(m)); }
  g.end();
});

test('38. a prompt of somebody else goes first and keeps the key', async () => {
  const g = await play();
  g.at(HANA);
  g.other = { key: 'E', text: '다른 일' };
  g.step(3);
  assert.deepEqual(g.s.hud.prompt, g.other);
  g.press();
  assert.deepEqual(g.tips(), []);
  g.other = null;
  g.step();
  // Somebody who comes later in the tick has put another prompt over it.
  g.s.hud.prompt = { key: 'E', text: '강아지 쓰다듬기' };
  g.press();
  assert.deepEqual(g.tips(), [], 'the key belongs to the prompt on the screen');
  g.step();
  g.press();
  assert.deepEqual(g.tips(), [-1000]);
  g.end();
});

test('39. missions, timers, pursuit, warnings, falls, vehicles, menus, the codex, the quiz, a view, photo mode and notices keep the case closed', async () => {
  const g = await play(), { s, game } = g, me = s.entities.playerId, page = globalThis as { document?: unknown; window?: unknown };
  g.at(MINJU);
  const pursue = (state: string) => () => { (s.sim.pursuit as { state: string }).state = state; }, screen = (name: HudState['screen']) => () => { s.hud.screen = name; };
  const picture = (selector: string) => () => { Object.defineProperty(globalThis, 'document', { value: { querySelector: (q: string) => (q.includes(selector) ? {} : null) }, configurable: true }); }, noPicture = (): void => { delete page.document; };
  const quiz = campusQuizOf(s)!.quiz;
  const busy: Record<string, readonly [on: () => void, off: () => void]> = {
    mission: [() => { Object.defineProperty(game.missions, 'running', { get: () => 'race', configurable: true }); }, () => { delete (game.missions as { running?: unknown }).running; }],
    chase: [pursue('chasing'), pursue('none')],
    search: [pursue('searching'), pursue('none')],
    warning: [() => { game.warning.reset(60); }, () => { game.warning.reset(0); }],
    fall: [() => { s.entities.mutate(me, 'physics', (e) => { e.downedS = 5; }); }, () => { s.entities.mutate(me, 'physics', (e) => { e.downedS = 0; }); }],
    menu: [screen('paused'), screen('playing')],
    map: [screen('map'), screen('playing')],
    phone: [screen('phone'), screen('playing')],
    codex: [() => { assert.ok(campusCodexOf(s)!.api.open()); }, () => { campusCodexOf(s)!.api.close(); }],
    quiz: [() => { Object.defineProperty(quiz, 'round', { get: () => ({}), configurable: true }); }, () => { delete (quiz as { round?: unknown }).round; }],
    view: [() => { page.window = { __campusViewpoints: { activeId: 'hana_square' } }; }, () => { delete page.window; }],
    'photo mode': [picture('pa-photo-active'), noPicture],
    'phone camera': [picture('.shooting'), noPicture],
    'open notice': [picture('.cb-card'), noPicture],
  };
  for (const [name, [on, off]] of Object.entries(busy)) {
    g.step(4);
    assert.equal(s.hud.prompt?.text, TIP_PROMPT, 'before ' + name);
    on();
    // The quiz itself reads its round, so only this module looks at the made-up one.
    if (name === 'quiz') { s.hud.prompt = null; g.mod.tick!.script!(TICK); g.mod.tick!.resolve!(TICK); } else g.step(2);
    assert.equal(g.mod.near, null, name);
    if (s.hud.screen === 'playing') assert.notEqual(s.hud.prompt?.text, TIP_PROMPT, name);
    if (name !== 'quiz') g.press();
    assert.deepEqual(g.tips(), [], name);
    off();
    g.step(4);
  }
  // During a run of the running club, from its real start and back with the run going on.
  const club = campusRunningClubOf(s)!;
  g.step(4);
  assert.equal(s.hud.prompt?.text, TIP_PROMPT);
  const [cx, cz] = COURSES[0].start;
  s.physics.character(me)!.teleport({ x: cx, y: world.ground(cx, cz)!.y + 0.02, z: cz }, 0);
  g.step(4);
  assert.ok(club.start(COURSES[0].id) && club.run, 'blocked by ' + club.blocked());
  s.hud.prompt = null;
  const here = pointOf(MINJU, 0, 1.9), seat = s.entities.get(me)!, look = s.entities.get;
  (s.entities as { get: typeof look }).get = (id) => (id === me ? { ...seat, position: { x: here[0], y: world.ground(...here)!.y, z: here[1] } } : look.call(s.entities, id));
  g.mod.tick!.script!(TICK);
  g.mod.tick!.resolve!(TICK);
  assert.deepEqual([g.mod.near, s.hud.prompt], [null, null], 'a runner has no time');
  (s.entities as { get: typeof look }).get = look;
  club.cancel();
  g.at(MINJU);
  // From the seat of a vehicle, looked at through the module alone.
  const real = s.entities.get(me)!, { get } = s.entities;
  (s.entities as { get: typeof get }).get = (id) => (id === me ? { ...real, vehicle: 7 as never } : get.call(s.entities, id));
  s.hud.prompt = null;
  g.mod.tick!.script!(TICK);
  g.mod.tick!.resolve!(TICK);
  assert.equal(s.hud.prompt, null, 'nobody tips from a car');
  (s.entities as { get: typeof get }).get = get;
  g.end();
});

test('40. tips come back with the save, damaged values count as nothing, and reset() forgets the old game', async () => {
  for (const v of [undefined, null, 'x', Number.NaN, -1, 1.5, ALL_TIPPED + 1, Infinity]) assert.equal(tippedMask(v), 0, String(v));
  for (const v of [undefined, null, '3', Number.NaN, -1, 1.5, Infinity]) assert.equal(tipCount(v), 0, String(v));
  assert.deepEqual([tippedMask(5), tipCount(12), ALL_TIPPED, TIPPED_KEY, COUNT_KEY], [5, 12, 7, 'busking.tipped', 'busking.count']);
  const g = await play({ money: 5000 });
  g.at(CHAMSARI);
  g.press();
  assert.equal(load(g.s.save).status, 'loaded');
  g.end();
  const later = await play({}, g.storage);
  assert.deepEqual([later.mod.api.tippedMask, later.mod.api.tipCount, later.s.hud.money], [2, 1, 4000]);
  later.at(CHAMSARI);
  later.press();
  assert.deepEqual([later.mod.last?.fresh, later.mod.api.tipCount, later.saved().progress[FAME_KEY]], [false, 2, 2]);
  later.mod.reset!(1);
  assert.deepEqual([later.mod.near, later.mod.last, later.mod.cooldownS, later.mod.api.tipCount], [null, null, 0, 0]);
  later.end();
});

test('41. window.__campusBusking can be read and not changed', async () => {
  const h = harness(HANA), m = await started(h);
  h.environment.clockMinutes = 1000;
  m.frame!.ui!(FRAME);
  assert.deepEqual(Object.keys(m.api), ['sites', 'activeId', 'playing', 'tippedMask', 'tipCount', 'drawCalls']);
  assert.deepEqual([m.api.sites.length, m.api.sites[2].song, m.api.activeId, m.api.playing, m.api.tippedMask, m.api.tipCount], [3, HANA.song, 'hana_square', true, 0, 0]);
  assert.throws(() => { (m.api as { tipCount: number }).tipCount = 9; });
  assert.throws(() => { (m.api.sites as unknown[]).push(1); });
  assert.throws(() => { (m.api.sites[0] as { x: number }).x = 0; });
  m.dispose();
});

test('42. the wiring adds one import and one entry right behind campusClocks, and nothing else', () => {
  const name = 'patches/w19_campus_busking_wiring.patch', patch = text(name), line = "import { createModule as campusBusking } from '../places/campus_busking/module.ts';";
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = patch.split('\n'), plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length, plus[0]], [2, 1, line]);
  assert.equal(plus[1], minus[0].replace(' campusClocks, beophuDistrict, ', ' campusClocks, campusBusking, beophuDistrict, '));
  assert.notEqual(plus[1], minus[0]);
  // What the tests of the clocks and the bike stations expect of the list still holds.
  assert.match(plus[1], /weatherLife, (?:\w+, )*campusClocks, (?:\w+, )*beophuDistrict,/);
  assert.match(plus[1], / weatherLife, campusBikeStations, (?:\w+, )*beophuDistrict,/);
  const modules = text('src/app/modules.ts');
  if (modules.includes('campusBusking')) {
    assert.ok(modules.includes(line));
    assert.match(modules, / campusClocks, (?:\w+, )*campusBusking, (?:\w+, )*beophuDistrict,/);
  } else if (modules.includes(minus[0])) execFileSync('git', ['apply', '--check', name], { cwd: ROOT, stdio: 'pipe' });
});
