/**
 * GameModule 'campus_sports_craft': places on the real map, seating on its slopes, the look in its budget, night, rain and wind.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DoubleSide, Group, InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardNodeMaterial, Texture } from 'three/webgpu';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf } from '../../src/city/props/furniture.ts';
import { campusLamps } from '../../src/city/props/lanterns.ts';
import { shrubsOf } from '../../src/city/props/plants.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { DROP_SPOTS, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/index.ts';
import { SPORT_SPOTS, spotOf, SPRINT } from '../../src/gameplay/campus_sports/catalog.ts';
import * as v4 from '../../src/places/anam_v4_props_b2/sites.ts';
import { BUSKING_SITES } from '../../src/places/campus_busking/sites.ts';
import { SHELTER_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { BOOTH_SITES } from '../../src/places/campus_club_fair/sites.ts';
import { HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import {
  ATLAS_H, ATLAS_W, BALL_RADIUS_M, BALLS, BANNER, BANNER_PARTS, BANNER_TEXT, bedAt, BOTTLES, CAGE, createAtlas, createCampusSportsCraft, createMaterials, createModule, CULL_DISTANCE_M, DUSK,
  fitBed, FLAG_PARTS, FOOTPRINTS, GOAL, GUIDE_PART, GUIDE_TITLE, hugWeight, LAYERS, lightStrength, MAX_DRAW_CALLS, MIN_COURSE_CLEARANCE_M, MIN_CROSSING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M,
  MIN_OWN_CLEARANCE_M, MIN_PASSAGE_M, MIN_PATH_CLEARANCE_M, MIN_PROP_CLEARANCE_M, MIN_ROAD_CLEARANCE_M, MIN_SPORT_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WALL_CLEARANCE_M,
  MIN_WATER_CLEARANCE_M, MODULE_NAME, nextSeconds, piecesOf, PITCH_ID, pointOf, PROP_SITES, PULLUP_BARS_M, seat, SEATING, SIGN_GLOW, SKIRT_M, swingAt, WARMUP_PART, WARMUP_STEPS, WARMUP_TITLE, WIND_PERIOD_S,
} from '../../src/places/campus_sports_craft/index.ts';
import type { CampusSportsCraftModule, LayerName, Part, PropKind, PropSite } from '../../src/places/campus_sports_craft/index.ts';
import { TERRACE_SITES } from '../../src/places/campus_terraces/sites.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import * as signature from '../../src/places/ku_signature_props/sites.ts';
import { STANDS } from '../../src/places/tripo_heroes/sites.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [x: number, z: number];
type Ring = readonly (readonly number[])[];
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const ofKind = (...kinds: PropKind[]): readonly PropSite[] => PROP_SITES.filter((s) => kinds.includes(s.kind));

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
/** Points of the whole footprint, at most 0.2 m apart, edges included. */
function plan(s: PropSite): P2[] {
  const f = FOOTPRINTS[s.kind], nu = Math.ceil((f.u1 - f.u0) / 0.2), nv = Math.ceil((f.v1 - f.v0) / 0.2), sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) {
    const u = f.u0 + ((f.u1 - f.u0) * i) / nu, v = f.v0 + ((f.v1 - f.v0) * k) / nv;
    out.push([s.x + u * cos + v * sin, s.z - u * sin + v * cos]);
  }
  return out;
}
/** A point of the map in the frame of a prop. */
const local = (s: PropSite, x: number, z: number): P2 => {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), dx = x - s.x, dz = z - s.z;
  return [dx * cos - dz * sin, dx * sin + dz * cos];
};
/** Distance from a point to the footprint, 0 inside. */
function toProp(s: PropSite, x: number, z: number): number {
  const [u, v] = local(s, x, z), f = FOOTPRINTS[s.kind];
  return Math.hypot(Math.max(0, f.u0 - u, u - f.u1), Math.max(0, f.v0 - v, v - f.v1));
}
const closeTo = (s: PropSite, ring: Ring, m: number): boolean => {
  const xs = ring.map((p) => p[0]!), zs = ring.map((p) => p[1]!), r = m + 5;
  return s.x > Math.min(...xs) - r && s.x < Math.max(...xs) + r && s.z > Math.min(...zs) - r && s.z < Math.max(...zs) + r;
};
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const DRIVE = waysOf(file.roads.filter((r) => r.drive && !r.tunnel));
const FOOT = waysOf(file.roads.filter((r) => !r.drive && !r.tunnel));
const STEPS = waysOf(file.roads.filter((r) => r.kind === 'steps'));
const CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing'));
const WET = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
/** Lines of nav.bin on which people walk. */
const WALKS: readonly Way[] = (() => {
  const { nav } = world, out: Way[] = [], node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Walk) out.push({ a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!), half: 0 });
  return out;
})();
/** Least distance between the footprint and the edge of any of these ways. */
function wayDistance(s: PropSite, ways: readonly Way[]): number {
  const body = plan(s);
  let least = Infinity;
  for (const w of ways) if (segmentDistance(s.x, s.z, w.a, w.b) < w.half + 16) for (const [x, z] of body) least = Math.min(least, segmentDistance(x, z, w.a, w.b) - w.half);
  return least;
}
const wallDistance = (s: PropSite): number => Math.min(Infinity, ...file.buildings.filter((b) => closeTo(s, b.ring, 40)).flatMap((b) => plan(s).map(([x, z]) => ringDistance(x, z, b.ring))));
const PITCH = file.areas.find((a) => a.id === PITCH_ID)!.ring as Ring;
const LAP: readonly Way[] = SPRINT.rings.map((b, i) => ({ a: SPRINT.rings[(i + SPRINT.rings.length - 1) % SPRINT.rings.length]!, b, half: 0 }));

/** Everything that a prop at this spot would be in the way of. Empty for a good spot. */
function problems(s: PropSite): string[] {
  const out: string[] = [], body = plan(s);
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null) || wallDistance(s) < MIN_WALL_CLEARANCE_M) out.push('at a wall');
  if (body.some(([x, z]) => beforeDoor(ix, x, z, 0.5))) out.push('before a door');
  if (wayDistance(s, DRIVE) < MIN_ROAD_CLEARANCE_M) out.push('at the carriageway');
  if (wayDistance(s, CROSSINGS) < MIN_CROSSING_CLEARANCE_M || world.points.some((p) => p.kind === 'crossing' && toProp(s, p.position.x, p.position.z) < MIN_CROSSING_CLEARANCE_M)) out.push('at a crossing');
  if (wayDistance(s, STEPS) < MIN_STAIR_CLEARANCE_M || body.some(([x, z]) => onSteps(ix, x, z, MIN_STAIR_CLEARANCE_M) || world.ground(x, z)?.surface === 'stairs')) out.push('at stairs');
  if (file.holes.some((h) => closeTo(s, h.ring, 8) && body.some(([x, z]) => ringDistance(x, z, h.ring) < MIN_HOLE_CLEARANCE_M))) out.push('at an opening');
  if (WET.some((a) => closeTo(s, a.ring, 8) && body.some(([x, z]) => ringDistance(x, z, a.ring) < MIN_WATER_CLEARANCE_M))) out.push('at water');
  if (wayDistance(s, FOOT) < MIN_PATH_CLEARANCE_M) out.push('on a footpath');
  if (wayDistance(s, WALKS) < MIN_PASSAGE_M / 2) out.push('on a walking line');
  if (SPORT_SPOTS.some((q) => toProp(s, ...q.at) < MIN_SPORT_CLEARANCE_M) || wayDistance(s, LAP) < MIN_SPORT_CLEARANCE_M) out.push('in the way of a sport');
  return out;
}

// ---- a scene without a browser

interface View { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number; wetness: number }; readonly physicsCalls: string[]; readonly touched: string[] }
function view(): View {
  const scene = new Scene(), camera = new PerspectiveCamera(), physicsCalls: string[] = [], touched: string[] = [];
  camera.position.set(-800, 60, -380);
  const environment = { night: 0, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0 };
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const quiet = (what: string): object => new Proxy({}, { get: (_t, k) => { touched.push(what + '.' + String(k)); return () => () => undefined; } });
  const save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} };
  const services = { world, scene, camera, environment, physics, assets, save, events: quiet('events'), input: quiet('input'), places: quiet('places'), entities: { playerId: 1, get: () => null }, hud: emptyHud(), random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, physicsCalls, touched };
}
async function shown(v = view()): Promise<{ v: View; mod: CampusSportsCraftModule }> {
  const mod = createCampusSportsCraft(v.services);
  await mod.init();
  return { v, mod };
}
const materialOf = (mod: CampusSportsCraftModule, layer: LayerName): MeshStandardNodeMaterial => mod.system!.meshes[LAYERS.indexOf(layer)]!.material as MeshStandardNodeMaterial;

/** The corners of a prop in a layer, on the map. */
function cornersOf(mod: CampusSportsCraftModule, layer: LayerName, id: string): Vector3[] {
  const system = mod.system!, i = system.placements.findIndex((p) => p.site.id === id), share = system.shareOf(layer, i);
  if (!share) return [];
  const at = system.meshes[LAYERS.indexOf(layer)]!.geometry.getAttribute('position'), list = system.trianglesOf(layer).subarray(share.from, share.from + share.count);
  return [...new Set(list)].map((k) => new Vector3().fromBufferAttribute(at, k));
}

// ---- places

test('1. campus_sports_craft is a module of its own, init() may run twice, and its group stands still at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'campus_sports_craft');
  await mod.init();
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === 'campus_sports_craft');
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.type, roots[0]!.matrixAutoUpdate, roots[0]!.position.toArray(), roots[0]!.scale.toArray()], ['Group', false, [0, 0, 0], [1, 1, 1]]);
  assert.deepEqual(roots[0]!.matrix.elements, new Matrix4().elements);
  mod.dispose();
});

test('2. the three grounds have everything that was ordered', () => {
  const count = (zone: string, kind: PropKind): number => PROP_SITES.filter((s) => s.zone === zone && s.kind === kind).length;
  assert.deepEqual([count('nokji_field', 'goal'), count('nokji_field', 'dugout'), count('nokji_field', 'corner_flag') + count('nokji_field', 'banner_pole')], [2, 2, 6]);
  assert.deepEqual([count('hwajeong_gym', 'court_set'), count('hwajeong_gym', 'pullup_bars') + count('hwajeong_gym', 'parallel_bars'), count('aegineung', 'sign_set')], [2, 2, 2]);
  assert.equal(PROP_SITES.length, 16);
  assert.equal(new Set(PROP_SITES.map((s) => s.id)).size, 16);
  for (const kind of ['corner_flag', 'banner_pole', 'sign_set'] as const) assert.deepEqual([...new Set(ofKind(kind).map((s) => s.variant))].sort(), [0, 1], kind + ' in crimson and ivory, or guide and warm-up');
});

test('3. each goal stands on the middle of an end of the real pitch, along its line, and looks into the field', () => {
  assert.equal(PITCH.length, 4);
  const ends = [[PITCH[0]!, PITCH[1]!], [PITCH[2]!, PITCH[3]!]] as const, middle: P2 = [PITCH.reduce((n, p) => n + p[0]!, 0) / 4, PITCH.reduce((n, p) => n + p[1]!, 0) / 4];
  ofKind('goal').forEach((s, i) => {
    const [a, b] = ends[i]!, l = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
    assert.ok(Math.abs(l - 63.5) < 0.2, 'the short sides are the ends');
    assert.ok(Math.hypot(s.x - (a[0]! + b[0]!) / 2, s.z - (a[1]! + b[1]!) / 2) < 0.02, s.id + ' is off the middle');
    for (const u of [-1, 1]) assert.ok(segmentDistance(...pointOf(s, u * GOAL.width / 2, 0), a, b) < 0.03, s.id + ' is askew');
    assert.ok(Math.sin(s.yaw) * (middle[0] - s.x) + Math.cos(s.yaw) * (middle[1] - s.z) > 45, s.id + ' looks away from the field');
    for (const u of [-1, 0, 1]) assert.ok(!inRing(...pointOf(s, u * 3, -1), PITCH), s.id + ': the net is behind the line');
  });
});

test('4. the corner flags mark the corners of the pitch; dugouts and banners stand beyond the touchline on the side of the stand', () => {
  assert.deepEqual(ofKind('corner_flag').map((s) => [s.x, s.z]), PITCH.map((p) => [p[0], p[1]]));
  const stand = file.areas.find((a) => a.id === '1494626166')!.ring as Ring;
  for (const s of ofKind('dugout', 'banner_pole')) {
    const off = Math.min(...plan(s).map(([x, z]) => ringDistance(x, z, PITCH)));
    assert.ok(off >= 1 && off <= 3, s.id + ' is ' + off.toFixed(2) + ' m from the pitch');
    assert.ok(segmentDistance(s.x, s.z, PITCH[3]!, PITCH[0]!) < 3 && ringDistance(s.x, s.z, stand) < 20, s.id + ' is not on the side of the stand');
    assert.ok(inRing(...pointOf(s, 0, 8), PITCH), s.id + ' does not face the pitch');
  }
});

test('5. benches with balls and bars belong to 화정체육관 and its court, the boards to the stairs of 애기능', () => {
  const court = file.areas.find((a) => a.id === '923278821')!.ring as Ring, hoops = spotOf('hoops').at, stairs = spotOf('stairs').at;
  const site = (id: string): PropSite => PROP_SITES.find((s) => s.id === id)!;
  for (const id of ['court_set_plaza', 'pullup_plaza', 'parallel_plaza']) assert.ok(toProp(site(id), ...hoops) <= 18, id + ' is not in the forecourt');
  const beside = Math.min(...plan(site('court_set_court')).map(([x, z]) => ringDistance(x, z, court)));
  assert.ok(beside >= 1.2 && beside <= 4, 'the bench is ' + beside.toFixed(2) + ' m from the court');
  assert.ok(inRing(...pointOf(site('court_set_court'), 0, 8), court), 'and looks at the court');
  for (const s of ofKind('sign_set')) assert.ok(toProp(s, ...stairs) <= 16, s.id);
  const near = site('sign_stairs');
  assert.ok(Math.sin(near.yaw) * (stairs[0] - near.x) + Math.cos(near.yaw) * (stairs[1] - near.z) > 0, 'whoever trains at the stairs sees the front of the guide');
});

test('6. hoops, sprint and stairs keep 4 m, and so does every metre of the sprint lap', () => {
  assert.equal(MIN_SPORT_CLEARANCE_M, 4);
  assert.deepEqual(SPORT_SPOTS.map((q) => q.kind), ['hoops', 'sprint', 'stairs']);
  let least = Infinity;
  for (const s of PROP_SITES) {
    for (const q of SPORT_SPOTS) assert.ok(toProp(s, ...q.at) >= 4, s.id + ' is ' + toProp(s, ...q.at).toFixed(2) + ' m from ' + q.kind);
    for (const w of LAP) for (let t = 0; t <= 1; t += 0.01) least = Math.min(least, toProp(s, w.a[0] + (w.b[0] - w.a[0]) * t, w.a[1] + (w.b[1] - w.a[1]) * t));
  }
  assert.ok(least >= 4 + SPRINT.ringRadius && least < 40, 'the lap passes at ' + least.toFixed(2) + ' m');
});

test('7. starts, checkpoints and legs of campus_running_club stay clear', () => {
  assert.equal(COURSES.length, 3);
  for (const c of COURSES) {
    const stops = [c.start, ...c.checkpoints.map((k) => k.at)];
    for (const s of PROP_SITES) {
      for (const q of stops) assert.ok(toProp(s, ...q) >= MIN_COURSE_CLEARANCE_M, s.id + ' stands on ' + c.id);
      stops.slice(1).forEach((b, i) => { for (let t = 0; t <= 1; t += 0.05) assert.ok(toProp(s, stops[i]![0] + (b[0] - stops[i]![0]) * t, stops[i]![1] + (b[1] - stops[i]![1]) * t) >= MIN_COURSE_CLEARANCE_M, s.id + ' and ' + c.id); });
    }
  }
});

test('8. walls, doors, carriageways, crossings, stairs, openings, water, footpaths and walking lines stay free', () => {
  assert.ok(MIN_PASSAGE_M >= 1.8 && file.holes.length >= 10 && WET.length >= 6 && CROSSINGS.length > 100 && STEPS.length > 50 && WALKS.length > 1000);
  for (const s of PROP_SITES) assert.deepEqual(problems(s), [], s.id);
});

test('9. every footprint lies on open solid ground', () => {
  for (const s of PROP_SITES) for (const [x, z] of plan(s)) {
    const g = world.ground(x, z);
    assert.ok(g && Number.isFinite(g.y) && !['water', 'indoor', 'stairs', 'ice', 'asphalt'].includes(g.surface), s.id + ' on ' + g?.surface);
    assert.equal(world.buildingAt(x, z), null, s.id);
    assert.equal(ix.open(x, z), false, s.id);
    assert.equal(g.y, world.terrainHeight(x, z), s.id + ' stands on a floor of some building');
  }
});

test('10. the checks notice a bad spot', () => {
  const base = PROP_SITES.find((s) => s.kind === 'dugout')!, at = (x: number, z: number, kind: PropKind = 'dugout'): string[] => problems({ ...base, kind, x, z });
  const middle = (w: Way): P2 => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
  assert.ok(at(-820, -480).includes('at a wall'));
  assert.ok(at(...middle(DRIVE[0]!)).includes('at the carriageway'));
  assert.ok(at(...middle(CROSSINGS[0]!)).includes('at a crossing'));
  assert.ok(at(...middle(STEPS[0]!)).includes('at stairs'));
  assert.ok(at(-60, -45).includes('at an opening'));
  assert.ok(at(-57, 80).includes('at water'));
  assert.ok(at(...middle(WALKS.find((w) => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) > 5)!)).includes('on a walking line'));
  assert.ok(at(-770, -443).includes('in the way of a sport'));
  assert.ok(at(-785.7, -339.2, 'goal').includes('in the way of a sport'), 'a goal on the lap');
});

test('11. trees, lamps, poles, benches, boards, shrubs and beds of the city stay clear', () => {
  const seen = { tree: 0, prop: 0, furniture: 0, lamp: 0, green: 0 };
  const keep = (kind: keyof typeof seen, what: string, x: number, z: number, m = MIN_PROP_CLEARANCE_M): void => {
    for (const s of PROP_SITES) {
      const d = toProp(s, x, z);
      if (d < 25) seen[kind]++;
      assert.ok(d >= m, s.id + ' is ' + d.toFixed(2) + ' m from ' + what);
    }
  };
  for (const key of new Set(PROP_SITES.flatMap((s) => [-16, 0, 16].flatMap((a) => [-16, 0, 16].map((b) => chunkOf(s.x + a, s.z + b)))))) {
    const { trees, props } = cityThings(ix, key);
    for (const t of trees) keep('tree', 'a tree', t.x, t.z, 1);
    for (const p of props) keep('prop', 'a ' + p.kind, p.x, p.z);
    for (const p of furnitureOf(ix, key)) for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) keep('furniture', 'a ' + p.kind, ...pointOf(p, u * EXTENT[p.kind][0], v * EXTENT[p.kind][1]));
    for (const q of shrubsOf(ix, key)) keep('green', 'a shrub', q[0], q[2]);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.5) keep('green', 'a bed', b.f.x + b.f.rx * u + b.f.nx * (BED_GAP + BED_DEPTH), b.f.z + b.f.rz * u + b.f.nz * (BED_GAP + BED_DEPTH));
  }
  for (const p of campusLamps(ix)) keep('lamp', 'a campus lamp', p.x, p.z);
  for (const p of world.points) if (p.kind !== 'crossing') keep('lamp', 'a ' + p.kind, p.position.x, p.position.z);
  assert.ok(seen.tree > 5 && seen.furniture > 5 && seen.lamp > 3 && seen.green > 3, JSON.stringify(seen));
});

/** Modules that need the files of their models, a page or a build by Vite. Tests 8, 9, 12, 14 and 15 look at what they put on the map. */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);

interface Landmark { id: string; origin: number[]; yaw: number; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ring: number[][] }[] }
test('12. nothing stands before a door of a landmark, or on a floor that it lays outdoors', async () => {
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
  let doors = 0, floors = 0;
  for (const l of found.values()) {
    const onMap = (x: number, z: number): P2 => pointOf({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x, z);
    for (const a of l.anchors ?? []) if (a.kind === 'door') { doors++; for (const s of PROP_SITES) assert.ok(toProp(s, ...onMap(a.position[0]!, a.position[2]!)) >= 5, s.id + ' stands before ' + l.id + '.' + a.id); }
    for (const f of l.floors ?? []) {
      const ring = f.ring.map(([x, z]) => onMap(x!, z!));
      floors++;
      // The rooms below 자연계 중앙광장 lie 6 m under the lawn.
      for (const s of PROP_SITES) if (closeTo(s, ring, 5) && Math.abs(f.y - world.ground(s.x, s.z)!.y) < 4) for (const [x, z] of plan(s)) assert.equal(inRing(x, z, ring), false, s.id + ' stands on ' + l.id + '.' + f.id);
    }
  }
  assert.ok(found.size >= 20 && doors >= 30 && floors > 100, found.size + ' landmarks, ' + doors + ' doors, ' + floors + ' floors');
});

test('13. nothing that any other module of the game draws near the ground comes close', async () => {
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
          const [a, b, c] = corners, x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
          if (x1 < -900 || x0 > -540 || z1 < -480 || z0 > 560) continue;
          const close = PROP_SITES.filter((s) => x0 < s.x + 9 && x1 > s.x - 9 && z0 < s.z + 9 && z1 > s.z - 9);
          if (close.length === 0) continue;
          met++;
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.25));
          for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
            const q = n - u - w, x = (a.x * u + b.x * w + c.x * q) / n, z = (a.z * u + b.z * w + c.z * q) / n, over = (a.y * u + b.y * w + c.y * q) / n - world.terrainHeight(x, z);
            // Branches hang above, paint and puddles lie on the ground.
            if (over > 3 || over < 0.05) continue;
            for (const s of close) assert.ok(toProp(s, x, z) >= MIN_PROP_CLEARANCE_M, s.id + ' is ' + toProp(s, x, z).toFixed(2) + ' m from ' + o.name + ' of ' + name);
          }
        }
      }
    });
    mod.dispose();
  }
  for (const name of ['places/campus_flora', 'places/campus_terraces', 'places/campus_club_fair', 'places/campus_cat_shelters', 'places/campus_history_walk', 'places/campus_busking', 'places/science_beophu_craft', 'places/anam_v4_props_b2', 'gameplay/anam_delivery_express']) assert.ok(drew.has(name), name + ' was asked');
  assert.ok(drew.size >= 30 && met > 100, drew.size + ' modules, ' + met + ' triangles near a prop');
});

test('14. sites and spots of the neighbouring modules, statues, trucks, kiosks and bus lines keep their distance', async () => {
  const lists: readonly (readonly [name: string, list: readonly P2[]])[] = [
    ['campus_cat_shelters', SHELTER_SITES.map((q) => [q.x, q.z])], ['campus_history_walk', HISTORY_SITES.map((q) => [q.x, q.z])], ['campus_busking', BUSKING_SITES.map((q) => [q.x, q.z])],
    ['campus_club_fair', BOOTH_SITES.map((q) => [q.x, q.z])], ['anam_delivery_express', [...PICKUP_HUBS, ...DROP_SPOTS].map((q) => [q.at[0], q.at[1]])], ['campus_terraces', TERRACE_SITES.map((q) => [q.x, q.z])], ['tripo_heroes', STANDS.map((q) => [q.x, q.z])],
  ];
  for (const [name, list] of lists) { assert.ok(list.length > 1, name); for (const q of list) for (const s of PROP_SITES) assert.ok(toProp(s, ...q) >= MIN_SPOT_CLEARANCE_M, s.id + ' is ' + toProp(s, ...q).toFixed(2) + ' m from ' + name); }
  // Models from files, which test 13 sees as stand-ins at most.
  for (const [sites, sizes] of [[signature.PROP_SITES, signature.PROPS], [v4.PROP_SITES, v4.PROPS]] as const) for (const q of sites) {
    const { width, depth } = (sizes as Record<string, { width: number; depth: number }>)[q.kind]!;
    for (const s of PROP_SITES) assert.ok(toProp(s, q.x, q.z) >= Math.hypot(width, depth) / 2 + MIN_SPOT_CLEARANCE_M, s.id + ' and ' + q.id);
  }
  for (const r of buildTransitRoutes(world)) for (const p of r.points) for (const s of PROP_SITES) assert.ok(toProp(s, p.x, p.z) >= 1.25 + 1, s.id + ' stands in the way of ' + r.spec.label);
  // Whatever any module lists with a place, whether it answers E or not. Balustrades are fences without anybody who stops there.
  let listed = 0;
  for (const area of ['places', 'gameplay']) for (const name of readdirSync(new URL('src/' + area + '/', ROOT))) for (const f of ['sites.ts', 'catalog.ts']) {
    const url = new URL('src/' + area + '/' + name + '/' + f, ROOT);
    if (name === MODULE_NAME || name === 'science_beophu_craft' || name === 'campus_skies' || !existsSync(url)) continue;
    for (const list of Object.values(await import(url.href) as object)) if (Array.isArray(list)) for (const q of list as { id?: unknown; x?: unknown; z?: unknown; at?: unknown }[]) {
      const at = Array.isArray(q?.at) ? q.at as unknown[] : [q?.x, q?.z], x = at[0], z = at[at.length - 1];
      if (typeof x !== 'number' || typeof z !== 'number') continue;
      listed++;
      for (const s of PROP_SITES) assert.ok(toProp(s, x, z) >= MIN_SPOT_CLEARANCE_M, s.id + ' is ' + toProp(s, x, z).toFixed(2) + ' m from ' + String(q.id) + ' of ' + name);
    }
  }
  assert.ok(listed > 500, listed + ' places');
});

test('15. every coordinate in the missions, activities and street events keeps 3 m', () => {
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  let spots = 0, near = 0;
  const check = (id: string, x: number, z: number): void => {
    spots++;
    for (const s of PROP_SITES) { const d = toProp(s, x, z); if (d < 15) near++; assert.ok(d >= MIN_SPOT_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + id); }
  };
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? walk(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) check(id, q.x, q.z);
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) check(id, o[0] as number, o[o.length - 1] as number);
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  assert.ok(spots > 2000 && near > 5, spots + ' points, ' + near + ' near a prop');
});

test('16. the props leave each other room', () => {
  for (const a of PROP_SITES) for (const b of PROP_SITES) if (a !== b) { const d = Math.min(...plan(a).map(([x, z]) => toProp(b, x, z))); assert.ok(d >= MIN_OWN_CLEARANCE_M, a.id + ' is ' + d.toFixed(2) + ' m from ' + b.id); }
});

// ---- on the ground

/** Lowest and highest corner over the ground of every connected shape of a prop, metres. */
function shapesOf(mod: CampusSportsCraftModule, id: string): { low: number; high: number }[] {
  const system = mod.system!, i = system.placements.findIndex((p) => p.site.id === id), { from, count } = system.shareOf('body', i)!;
  const at = system.meshes[0]!.geometry.getAttribute('position'), list = system.trianglesOf('body').subarray(from, from + count), over = new Map<string, string>(), p = new Vector3();
  const key = (k: number): string => { p.fromBufferAttribute(at, k); return p.x.toFixed(4) + ' ' + p.y.toFixed(4) + ' ' + p.z.toFixed(4); };
  const top = (k: string): string => { let q = k; while (over.has(q) && over.get(q) !== q) q = over.get(q)!; return q; };
  const height = new Map<string, number>();
  for (let k = 0; k < list.length; k += 3) {
    const [a, b, c] = [key(list[k]!), key(list[k + 1]!), key(list[k + 2]!)];
    for (const [q, n] of [[a, list[k]!], [b, list[k + 1]!], [c, list[k + 2]!]] as const) if (!height.has(q)) { p.fromBufferAttribute(at, n); height.set(q, p.y - world.ground(p.x, p.z)!.y); over.set(q, q); }
    over.set(top(b), top(a));
    over.set(top(c), top(a));
  }
  const out = new Map<string, { low: number; high: number }>();
  for (const [q, h] of height) { const t = top(q), o = out.get(t) ?? { low: Infinity, high: -Infinity }; o.low = Math.min(o.low, h); o.high = Math.max(o.high, h); out.set(t, o); }
  return [...out.values()];
}

test('17. every prop stands in the ground on all its feet: no air below them, and none sinks deeper than its skirt', async () => {
  const { mod } = await shown();
  const feet: Readonly<Record<PropKind, number>> = { goal: 4, dugout: 15, corner_flag: 1, banner_pole: 1, court_set: 10, pullup_bars: 4, parallel_bars: 4, sign_set: 8 };
  for (const s of PROP_SITES) {
    // Corners deep in the ground, counted once for each place 0.12 m apart.
    const planted: Vector3[] = [];
    for (const p of cornersOf(mod, 'body', s.id)) if (p.y - world.ground(p.x, p.z)!.y < -0.15 && planted.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 0.12)) planted.push(p);
    assert.ok(planted.length >= feet[s.kind], s.id + ' has ' + planted.length + ' feet in the ground');
    for (const q of shapesOf(mod, s.id)) {
      assert.ok(q.low >= -SKIRT_M - 0.09, s.id + ' goes ' + q.low.toFixed(3) + ' m deep');
      assert.ok(q.high > 0.02, s.id + ' has a buried part');
    }
  }
  // Bottle carriers stay rigid and still touch the ground, and mats neither float nor drown.
  for (const { site, bed } of mod.system!.placements) for (const p of piecesOf(site)) {
    const mat = p.layer === 'body' && (site.kind === 'pullup_bars' || site.kind === 'parallel_bars') && p.geometry.type === 'BoxGeometry';
    if (!p.on && !mat) continue;
    p.geometry.computeBoundingBox();
    if (p.on && p.geometry.boundingBox!.min.y > 0.001) continue;
    seat(p.geometry, world, site, bed, p.on);
    const at = p.geometry.getAttribute('position'), over = Array.from({ length: at.count }, (_, i) => at.getY(i) - world.ground(at.getX(i), at.getZ(i))!.y);
    assert.ok(Math.min(...over) <= 0.005 && Math.min(...over) > -0.25, site.id + ' lies ' + Math.min(...over).toFixed(3) + ' m over the ground');
    if (mat) { const top = over.filter((h) => h > 0); assert.ok(top.length === at.count / 2 && top.every((h) => Math.abs(h - 0.04) < 0.02), site.id + ': the mat follows the ground'); } else assert.ok(Math.max(...over.filter((h) => h < 0.05).map(Math.abs)) < 0.02, site.id + ': the carrier tilts out of the ground');
  }
  mod.dispose();
});

test('18. a goal keeps its 7.32 x 2.44 m over the sloping ends of the pitch, with upright posts', async () => {
  const { mod } = await shown();
  let steep = 0;
  for (const { site, bed } of mod.system!.placements.filter((p) => p.site.kind === 'goal')) {
    assert.ok(Math.abs(GOAL.width / GOAL.height - 3) < 1e-9);
    steep = Math.max(steep, Math.abs(bed.slopeU));
    for (let i = -10; i <= 10; i++) {
      const u = (i / 10) * (GOAL.width / 2), under = bedAt(bed, u, 0) + GOAL.height - world.ground(...pointOf(site, u, 0))!.y;
      assert.ok(Math.abs(under - 2.44) < 0.07, site.id + ' is ' + under.toFixed(3) + ' m high at ' + u.toFixed(1));
    }
    const body = cornersOf(mod, 'body', site.id).map((p) => ({ q: local(site, p.x, p.z), y: p.y - bedAt(bed, ...local(site, p.x, p.z)) }));
    assert.ok(Math.abs(Math.max(...body.map((c) => c.y)) - (GOAL.height + 2 * GOAL.post)) < 0.02);
    for (const side of [-1, 1]) for (const c of body.filter((b) => Math.abs(b.q[1]) < 0.061 && Math.abs(b.q[0] - side * (GOAL.width / 2 + GOAL.post)) < 0.0601)) assert.ok(side * c.q[0] >= GOAL.width / 2 - 1e-3, 'a post leans into the mouth');
  }
  assert.ok(steep > 0.1, 'the north end is the hard case');
  mod.dispose();
});

test('19. seats, boards and bars stay level and at a height that suits a person', async () => {
  const { mod } = await shown();
  for (const { site, bed } of mod.system!.placements) {
    assert.equal(SEATING[site.kind], site.kind === 'goal' ? 'plane' : 'level');
    if (site.kind === 'goal') continue;
    assert.deepEqual([bed.slopeU, bed.slopeV], [0, 0], site.id);
    if (site.kind === 'corner_flag' || site.kind === 'banner_pole') continue;
    const off = plan(site).map(([x, z]) => world.ground(x, z)!.y - bed.y);
    assert.ok(Math.max(...off.map(Math.abs)) < 0.17, site.id + ' stands on ground that is ' + Math.max(...off.map(Math.abs)).toFixed(3) + ' m off its bed');
  }
  assert.deepEqual([hugWeight(-1), hugWeight(0), hugWeight(0.25), hugWeight(0.5), hugWeight(2)], [1, 1, 0.5, 0, 0]);
  mod.dispose();
});

test('20. the ground that the city draws lies at the same height', () => {
  const cache = new Map<string, Vector3[][]>();
  // At the edge of a chunk either side may draw the point.
  const drawn = (x: number, z: number): number => {
    const all = [...new Set([-0.01, 0.01].flatMap((a) => [-0.01, 0.01].map((b) => chunkOf(x + a, z + b))))].map((key) => drawnIn(key, x, z)).filter(Number.isFinite);
    return all.length ? Math.max(...all) : Number.NaN;
  };
  const drawnIn = (key: string, x: number, z: number): number => {
    const [cx, cz] = key.split('_').map(Number) as [number, number];
    if (!cache.has(key)) {
      const b = new Builder(chunkOrigin(ix, cx, cz), true), all: Vector3[][] = [];
      buildGround(ix, cx, cz, b, NEAR, { vertices: [], indices: [] });
      const geo = b.finish(), o = new Vector3(...geo.origin);
      for (const p of geo.parts) for (let k = 0; k < p.index.length; k += 3) {
        const t = [0, 1, 2].map((j) => new Vector3().fromArray(p.position, p.index[k + j]! * 3).add(o));
        if (PROP_SITES.some((s) => Math.hypot(t[0]!.x - s.x, t[0]!.z - s.z) < 60)) all.push(t);
      }
      cache.set(key, all);
    }
    let y = Number.NaN;
    for (const [a, b, c] of cache.get(key)! as [Vector3, Vector3, Vector3][]) {
      const det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(det) < 1e-9) continue;
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / det, v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / det;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const h = u * a.y + v * b.y + (1 - u - v) * c.y;
      if (!(y >= h)) y = h;
    }
    return y;
  };
  for (const s of PROP_SITES) {
    const f = FOOTPRINTS[s.kind];
    for (const u of [f.u0, (f.u0 + f.u1) / 2, f.u1]) for (const v of [f.v0, f.v1]) {
      const [x, z] = pointOf(s, u, v), gap = drawn(x, z) - world.ground(x, z)!.y;
      assert.ok(Math.abs(gap) <= 0.02, s.id + ': the drawn ground is ' + gap.toFixed(3) + ' m off');
    }
  }
});

test('21. a site without ground or with a broken number is left out', () => {
  const s = PROP_SITES[0]!;
  assert.ok(fitBed(world, s));
  assert.equal(fitBed({ ground: () => null }, s), null);
  for (const bad of [{ x: Number.NaN }, { z: Infinity }, { yaw: Number.NaN }]) assert.equal(fitBed(world, { ...s, ...bad }), null);
});

// ---- look

test('22. budget: at most four instanced meshes, no light, no shadow casting, no collider, and nothing asks for keys or screen', async () => {
  const { v, mod } = await shown(), { meshes } = mod.system!;
  assert.ok(MAX_DRAW_CALLS === 4 && meshes.length <= 4 && meshes.length === LAYERS.length);
  let drawables = 0;
  mod.system!.root.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    drawables++;
    assert.ok(o instanceof InstancedMesh, o.name);
    assert.deepEqual([o.castShadow, o.receiveShadow, o.matrixAutoUpdate, o.count], [false, true, false, 1], o.name);
    assert.equal(Array.isArray(o.material), false, o.name + ' is one draw call');
    const m = o.material as Material;
    // three.js draws see-through material with two sides twice, unless it is told not to.
    if (m.transparent && m.side === DoubleSide) assert.equal(m.forceSinglePass, true, o.name + ' would be drawn twice');
  });
  assert.equal(drawables, meshes.length);
  for (let i = 0; i < 5; i++) { mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); }
  const stats = mod.system!.stats();
  assert.deepEqual([stats.drawCalls, stats.pointLightCount], [4, 0]);
  assert.ok(stats.triangles > 5000 && stats.triangles < 20_000, stats.triangles + ' triangles');
  assert.equal(mod.tick, undefined);
  mod.dispose();
  assert.deepEqual([v.physicsCalls, v.touched], [[], []]);
  assert.deepEqual(v.services.hud, emptyHud());
});

test('23. no mesh needs more than eight vertex buffers, the most that WebGPU takes', async () => {
  const { mod } = await shown();
  for (const m of mod.system!.meshes) {
    const buffers = new Set(Object.values(m.geometry.attributes).map((a) => (a instanceof InterleavedBufferAttribute ? a.data : a)));
    // The matrix of the instance may take one more.
    assert.ok(buffers.size + 1 <= 8, m.name + ' needs ' + (buffers.size + 1) + ' vertex buffers');
  }
  mod.dispose();
});

test('24. the source makes everything itself: no files, clock, chance, lights, colliders or keys', () => {
  const dir = 'src/places/campus_sports_craft/';
  const files = readdirSync(new URL(dir, ROOT));
  assert.ok(files.length >= 8);
  for (const f of files) {
    const code = text(dir + f);
    assert.ok(!/\.(glb|gltf|png|jpe?g|webp|ktx2|hdr)\b|https?:|assets\.load|fetch\(|PointLight\(|SpotLight\(|Math\.random|Date\.now|addStatic|addSensor|\.physics\b|\.hud\b|\.input\b|'interact'/.test(code), f);
    assert.ok(code.split('\n').length <= 351, f + ' is too long');
  }
});

test('25. all corners are finite and stay within the footprint up to head height, and all normals have length one', async () => {
  const { mod } = await shown();
  for (const { site, bed } of mod.system!.placements) for (const layer of LAYERS) {
    const f = FOOTPRINTS[site.kind];
    for (const p of cornersOf(mod, layer, site.id)) {
      assert.ok(Number.isFinite(p.x + p.y + p.z), site.id);
      const [u, v] = local(site, p.x, p.z), y = p.y - bedAt(bed, u, v);
      // Flags swing above the heads of people, the small ones at the edge of the field reach over 0.35 m.
      if (layer === 'flags' || (site.kind === 'banner_pole' && y > 2)) continue;
      assert.ok(u >= f.u0 - 1e-3 && u <= f.u1 + 1e-3 && v >= f.v0 - 1e-3 && v <= f.v1 + 1e-3, site.id + '.' + layer + ' reaches out to ' + u.toFixed(3) + ', ' + v.toFixed(3));
    }
  }
  for (const m of mod.system!.meshes) {
    const n = m.geometry.getAttribute('normal');
    for (let i = 0; i < n.count; i++) assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-4, m.name);
  }
  assert.ok(BANNER.foot >= 2, 'people pass below a banner');
  mod.dispose();
});

test('26. six balls lie in each cage without hanging in the air, a carrier holds six bottles, and the bars rise in three steps', () => {
  const set = piecesOf(ofKind('court_set')[0]!), balls = set.filter((p) => p.layer === 'body' && p.geometry.type === 'SphereGeometry').map((p) => { p.geometry.computeBoundingBox(); return p.geometry.boundingBox!.getCenter(new Vector3()); });
  assert.equal(BALLS, 6);
  assert.equal(balls.length, BALLS);
  const floor = Math.min(...balls.map((b) => b.y));
  assert.ok(Math.abs(floor - (CAGE.low + 0.015 + BALL_RADIUS_M)) < 1e-3, 'on the floor of the cage');
  balls.forEach((b, i) => {
    const others = balls.filter((_, k) => k !== i).map((q) => q.distanceTo(b));
    assert.ok(Math.min(...others) >= 2 * BALL_RADIUS_M - 2e-3, 'two balls share a place');
    if (b.y > floor + 0.01) assert.ok(balls.filter((q) => q.y < b.y && q.distanceTo(b) < 2 * BALL_RADIUS_M + 2e-3).length >= 2, 'a ball hangs in the air');
    assert.ok(Math.abs(b.x - 1.03) <= CAGE.width / 2 - BALL_RADIUS_M && Math.abs(b.z) <= CAGE.depth / 2 - BALL_RADIUS_M && b.y + BALL_RADIUS_M < CAGE.high, 'a ball sticks out of its cage');
  });
  const wires = set.filter((p) => p.layer === 'net');
  assert.equal(wires.length, 4);
  assert.equal(BOTTLES, 6);
  assert.ok(piecesOf(ofKind('dugout')[0]!).filter((p) => p.on).length >= 1 + 3 + 2 * BOTTLES);
  assert.ok(PULLUP_BARS_M.length === 3 && PULLUP_BARS_M.every((h, i) => i === 0 || h - PULLUP_BARS_M[i - 1]! >= 0.3));
});

test('27. the nets are see-through sheets of square cells and do not hide what is behind them', async () => {
  const { mod } = await shown(), net = materialOf(mod, 'net'), g = mod.system!.meshes[LAYERS.indexOf('net')]!.geometry;
  assert.deepEqual([net.transparent, net.depthWrite, net.side, net.forceSinglePass], [true, false, DoubleSide, true]);
  assert.ok(net.opacityNode);
  const look = g.getAttribute('aNet');
  for (let i = 0; i < look.count; i++) assert.ok(look.getX(i) >= 0.05 && look.getX(i) <= 0.13 && look.getY(i) > 0.03 && look.getY(i) < 0.12);
  for (const layer of ['body', 'flags', 'signs'] as const) assert.equal(materialOf(mod, layer).transparent, false, layer);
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

test('28. one atlas carries both boards, banners and flags, and its parts do not overlap', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.deepEqual(canvas.sizes, [ATLAS_W + 'x' + ATLAS_H]);
    assert.ok(canvas.texts.includes('녹지운동장 · 화정체육관') && canvas.texts.includes('준비운동 필수'));
    assert.deepEqual([GUIDE_TITLE, WARMUP_TITLE], ['녹지운동장 · 화정체육관', '준비운동 필수']);
    for (const q of SPORT_SPOTS) assert.ok(canvas.texts.includes(q.title) && canvas.texts.includes(q.place), q.title);
    WARMUP_STEPS.forEach((w, i) => { assert.ok(canvas.texts.includes(i + 1 + '. ' + w), w); });
    for (const c of BANNER_TEXT) assert.ok(canvas.texts.filter((t) => t === c).length >= 2, c + ' on both banners');
    assert.equal((mod.system!.atlas as { isCanvasTexture?: boolean }).isCanvasTexture, true);
    mod.dispose();
  } finally { canvas.restore(); }
  const parts: Part[] = [GUIDE_PART, WARMUP_PART, ...BANNER_PARTS, ...FLAG_PARTS];
  parts.forEach(([x, y, w, h], i) => {
    assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS_W && y + h <= ATLAS_H, 'part ' + i + ' leaves the atlas');
    for (const [a, b, c, d] of parts.slice(i + 1)) assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, 'part ' + i + ' lies on another');
  });
  assert.equal((createAtlas() as { isDataTexture?: boolean }).isDataTexture, true, 'without a canvas a plain colour stands in');
});

/** Whether a shader reads this value. */
const reads = (node: unknown, value: unknown): boolean => { let found = false; (node as { traverse(f: (n: unknown) => void): void }).traverse((n) => { if (n === value) found = true; }); return found; };

test('29. the boards shine softly after dark and never by day', async () => {
  const { v, mod } = await shown(), m = createMaterials(createAtlas());
  const at = (night: number): number => { v.environment.night = night; mod.frame!.animate!(FRAME); return mod.system!.stats().lights; };
  assert.deepEqual([at(0), at(DUSK), at(Number.NaN), at(-4)], [0, 0, 0, 0]);
  assert.ok(at(0.5) > 0 && at(0.5) < at(0.7) && at(1) === 1 && at(7) === 1);
  let last = 0;
  for (let n = 0; n <= 1; n += 0.01) { const q = lightStrength(n); assert.ok(q >= last && q <= 1); last = q; }
  assert.ok(SIGN_GLOW >= 0.2 && SIGN_GLOW <= 0.6, 'readable, but no lamp');
  assert.ok(reads(m.layers.signs.emissiveNode, m.night));
  for (const layer of ['body', 'net', 'flags'] as const) assert.equal(m.layers[layer].emissiveNode, null, layer);
  m.dispose();
  mod.dispose();
});

test('30. rain darkens and wets everything, and damaged weather counts as dry', async () => {
  const { v, mod } = await shown(), m = createMaterials(createAtlas());
  const at = (wetness: number): number => { v.environment.wetness = wetness; mod.frame!.animate!(FRAME); return mod.system!.stats().wetness; };
  assert.deepEqual([at(0), at(0.4), at(1), at(3), at(Number.NaN), at(-1)], [0, 0.4, 1, 1, 0, 0]);
  for (const layer of LAYERS) assert.ok(reads(m.layers[layer].colorNode, m.wet), layer + ' gets darker');
  for (const layer of ['body', 'signs'] as const) assert.ok(reads(m.layers[layer].roughnessNode, m.wet), layer + ' begins to shine');
  assert.ok(reads(m.layers.flags.positionNode, m.wet), 'wet cloth hangs heavier');
  m.dispose();
  mod.dispose();
});

test('31. the wind moves the cloth in the vertex shader, holds it at the pole, calms down in the rain and repeats without a jump', async () => {
  const { mod } = await shown(), m = createMaterials(createAtlas()), g = mod.system!.meshes[LAYERS.indexOf('flags')]!.geometry, wind = g.getAttribute('aWind');
  assert.ok(reads(m.layers.flags.positionNode, m.seconds) && reads(m.layers.flags.normalNode, m.seconds));
  for (const layer of ['body', 'net', 'signs'] as const) assert.equal(m.layers[layer].positionNode, null, layer + ' stands still');
  let held = 0, most = 0;
  for (let i = 0; i < wind.count; i++) { const r = wind.getX(i); assert.ok(Number.isFinite(r + wind.getY(i)) && r >= -1e-9 && r <= 0.15); if (r < 1e-6) held++; most = Math.max(most, r); }
  assert.ok(held >= 4 * 6 + 2 * 13 && most > 0.08, held + ' corners are held, the freest swings ' + most.toFixed(3) + ' m');
  assert.ok(swingAt(0, 3, 5, 0) === 0);
  const swing = (wet: number): number[] => Array.from({ length: 400 }, (_, i) => swingAt(0.1, 2, i * 0.05, wet));
  const dry = swing(0), rain = swing(1), span = (l: number[]): number => Math.max(...l) - Math.min(...l);
  assert.ok(span(dry) > 0.1 && dry.every((d) => Math.abs(d) <= 0.1) && Math.abs(span(rain) / span(dry) - 0.4) < 1e-9);
  dry.slice(1).forEach((d, i) => { assert.ok(Math.abs(d - dry[i]!) < 0.03, 'it flutters gently'); });
  assert.ok(Math.abs(swingAt(0.1, 2, 0.3, 0) - swingAt(0.1, 2, 0.3 + WIND_PERIOD_S, 0)) < 1e-9);
  assert.ok(nextSeconds(WIND_PERIOD_S - 0.01, 0.02) < 0.02);
  assert.deepEqual([nextSeconds(1, 5), nextSeconds(1, Number.NaN), nextSeconds(1, -1)], [1.1, 1, 1]);
  const before = mod.system!.stats().seconds;
  mod.frame!.animate!(FRAME);
  assert.ok(Math.abs(mod.system!.stats().seconds - before - 1 / 60) < 1e-9, 'time passes with the frames');
  m.dispose();
  mod.dispose();
});

test('32. props beyond 130 m on the ground plane are left out, and the index lists hold exactly the others', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const { v, mod } = await shown(), system = mod.system!, far = new Vector3();
  for (const s of PROP_SITES) for (const [d, on] of [[129.9, true], [130.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const drawn = PROP_SITES.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 130);
    assert.equal(drawn.includes(s), on, s.id);
    assert.deepEqual(system.visibleProps.map((p) => p.site.id), drawn.map((q) => q.id));
    system.meshes.forEach((mesh, k) => {
      const layer = LAYERS[k]!, all = system.trianglesOf(layer), want = drawn.flatMap((q) => { const c = system.shareOf(layer, PROP_SITES.indexOf(q)); return c ? [...all.subarray(c.from, c.from + c.count)] : []; });
      assert.equal(mesh.visible, want.length > 0, mesh.name);
      if (want.length === 0) return;
      const { start, count } = mesh.geometry.drawRange, index = mesh.geometry.index!;
      assert.deepEqual([start, count], [0, want.length], mesh.name);
      assert.ok(want.every((n, i) => index.getX(i) === n), mesh.name);
      const at = mesh.geometry.getAttribute('position');
      for (let i = 0; i < count; i += 97) assert.ok(mesh.boundingBox!.containsPoint(far.fromBufferAttribute(at, index.getX(i))) && mesh.boundingSphere!.distanceToPoint(far) < 0.01, mesh.name + ' leaves its bounds');
    });
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(FRAME);
  assert.ok(system.stats().visibleDrawCalls === 0 && system.stats().visibleTriangles === 0 && system.meshes.every((q) => !q.visible));
  v.camera.position.x = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(system.stats().visibleProps, 0, 'a broken camera keeps the last picture');
  v.camera.position.set(-800, 60, -350);
  mod.reset!(1);
  assert.equal(system.stats().visibleProps, 14);
  mod.dispose();
});

test('33. a frame allocates nothing, also while props come and go', async () => {
  const { v, mod } = await shown(), { stream, animate } = mod.frame!;
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 500 === 0) v.camera.position.x = i % 1000 ? -700 : -800; stream!(FRAME); animate!(FRAME); }
    return process.memoryUsage().heapUsed - from;
  };
  run(100_000);
  // Short runs, so that the collector does not hide what was made. The middle one is safe from a run in which it did come by.
  const grown = Array.from({ length: 15 }, () => run(10_000)).sort((a, b) => a - b)[7]!;
  // The smallest object takes 16 bytes, which would come to 160 kB.
  assert.ok(grown < 100_000, grown + ' bytes');
  mod.dispose();
});

test('34. dispose() frees every geometry, material and picture once, may run twice, and the module can start again', async () => {
  const { v, mod } = await shown(), system = mod.system!, things = new Set<BufferGeometry | Material | Texture | InstancedMesh>([system.atlas]);
  for (const m of system.meshes) for (const t of [m, m.geometry, m.material as Material]) things.add(t);
  assert.equal(things.size, 3 * 4 + 1);
  let freed = 0;
  for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed++; });
  mod.dispose();
  mod.dispose();
  system.dispose();
  assert.equal(freed, things.size);
  assert.equal(v.scene.children.length, 0);
  assert.equal(mod.system, null);
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); mod.reset!(1); system.updateCulling(); system.updateEnvironment(1); system.reset();
  assert.ok(system.isDisposed && system.stats().visibleProps === 0 && system.stats().drawCalls === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  mod.dispose();
});

// ---- wiring

test('35. the wiring adds one import and one entry between campusTerraces and interiorLife, and nothing else', () => {
  const line = "import { createModule as campusSportsCraft } from '../places/campus_sports_craft/module.ts';", patch = text('patches/w24_campus_sports_craft_wiring.patch'), lines = patch.split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('campusTerraces, interiorLife,', 'campusTerraces, campusSportsCraft, interiorLife,'));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('campusSportsCraft')) {
    assert.ok(modules.includes(line));
    assert.match(modules, /campusTerraces,(?: \w+,)* campusSportsCraft,(?: \w+,)* interiorLife,/);
    return;
  }
  // The patch goes onto the file as it is now.
  const dir = mkdtempSync(join(tmpdir(), 'w24-sports-'));
  try {
    mkdirSync(join(dir, 'src/app'), { recursive: true });
    writeFileSync(join(dir, 'src/app/modules.ts'), modules);
    execFileSync('git', ['apply', fileURLToPath(new URL('patches/w24_campus_sports_craft_wiring.patch', ROOT))], { cwd: dir, env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
    const wired = readFileSync(join(dir, 'src/app/modules.ts'), 'utf8');
    assert.ok(wired.includes(line) && wired.includes('hospitalDistrict, campusTerraces, campusSportsCraft, interiorLife, actors,'));
  } finally { rmSync(dir, { recursive: true }); }
});

test('36. the group fits the warm-up of details, once the parent names it there', () => {
  if (!text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) return;
  const q = new Group();
  q.name = MODULE_NAME;
  assert.ok(isDeferredDetailRoot(q));
});
