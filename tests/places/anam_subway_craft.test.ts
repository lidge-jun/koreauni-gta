/** GameModule anam_subway_craft against the real map, the ground that the city draws, the station, the canopies of landmark_craft and every module around it. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, MeshStandardNodeMaterial, Object3D } from 'three/webgpu';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, KERB_HEIGHT } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf } from '../../src/city/props/furniture.ts';
import { shrubsOf } from '../../src/city/props/plants.ts';
import { TREES } from '../../src/city/props/trees.ts';
import type { TreeName } from '../../src/city/props/trees.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { createModule as anamSpeedTraps } from '../../src/gameplay/anam_speed_traps/module.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createModule as worldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createModule as anamAlleyCraft } from '../../src/places/anam_alley_craft/module.ts';
import { createModule as anamBusShelters } from '../../src/places/anam_bus_shelters/module.ts';
import { createModule as anamFoodStalls } from '../../src/places/anam_food_stalls/module.ts';
import { EAT_RADIUS_M, STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { KINDS as FRONT_KINDS, STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { site as anamStation } from '../../src/places/anam_interiors/generated/anam_station.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/index.ts';
import { createModule as anamSignageCraft } from '../../src/places/anam_signage_craft/module.ts';
import {
  arrowOf, ATLAS_HEIGHT, ATLAS_WIDTH, BOLLARD, bollardMatrix, createAnamSubwayCraft, createModule, CULL_DISTANCE_M, drawAtlas, ENTRY, EXIT_SITES, faceBox, faceShift, glowOf,
  LINE6, MAX_DRAW_CALLS, MIN_CROSSING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M, MIN_KERB_CLEARANCE_M, MIN_PASSAGE_M, MIN_PROP_CLEARANCE_M, MIN_WALK_CLEARANCE_M, MODULE_NAME,
  PAVEMENT_LIFT_M, POLE, poleMatrix, ridge, SIGN, SIGN_GLOW, signText, SubwayCraftSystem, TILE, TILE_LIFT_M, tileMatrix, tilesOf, toWorld,
} from '../../src/places/anam_subway_craft/index.ts';
import type { AnamSubwayCraftModule, ExitSite } from '../../src/places/anam_subway_craft/index.ts';
import { createModule as campusArchDetail } from '../../src/places/campus_arch_detail/module.ts';
import { createModule as campusBikeStations } from '../../src/places/campus_bike_stations/module.ts';
import { createModule as campusBoards } from '../../src/places/campus_boards/module.ts';
import { createModule as campusClocks } from '../../src/places/campus_clocks/module.ts';
import { createModule as campusFestival } from '../../src/places/campus_festival/module.ts';
import { createModule as campusFlora } from '../../src/places/campus_flora/module.ts';
import { createModule as campusMonuments } from '../../src/places/campus_monuments/module.ts';
import { createModule as campusTerraces } from '../../src/places/campus_terraces/module.ts';
import { createModule as campusViewpoints } from '../../src/places/campus_viewpoints/module.ts';
import { createLandmarkCraft, createModule as landmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createModule as roadCraft } from '../../src/places/road_craft/module.ts';
import { createModule as scienceBeophuCraft } from '../../src/places/science_beophu_craft/module.ts';
import { createModule as waterCraft } from '../../src/places/water_craft/module.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [number, number];
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
/** The shop survey (assets-src/city/shops) is not in the public mirror. The exits keep clear with it and without it. */
const surveyed: readonly ShopFile[] = shopFiles();
const ix = new CityIndex(withSurveyed(cityData(world, surveyed)));

// ---- geometry of the map, written out here so that the module does not check itself

const inRing = (x: number, z: number, ring: readonly (readonly number[])[]): boolean => {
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
const ringDistance = (x: number, z: number, ring: readonly (readonly number[])[]): number =>
  inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity);
const wallGap = (x: number, z: number): number => Math.min(9, ...ix.footprints.in(x - 9, z - 9, x + 9, z + 9).map((f) => ringDistance(x, z, f.ring)));

interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const local = (w: { a: P2; b: P2 }): boolean => EXIT_SITES.some((s) => segmentDistance(s.pole.x, s.pole.z, w.a, w.b) < 40);
const DRIVE = waysOf(file.roads.filter((r) => r.drive && !r.tunnel)).filter(local), CROSSINGS = waysOf(file.roads.filter((r) => r.kind === 'crossing')).filter(local);
const WALKS = (() => {
  const { nav } = world, out: { a: P2; b: P2 }[] = [], node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Walk) out.push({ a: node(nav.edgesU[e * 8]!), b: node(nav.edgesU[e * 8 + 1]!) });
  return out.filter(local);
})();
const toWays = (x: number, z: number, list: readonly Way[]): number => list.reduce((d, w) => Math.min(d, segmentDistance(x, z, w.a, w.b) - w.half), Infinity);

/** The ground as the city draws it, with kerbs and their ramps. Cells that a terrain opening touches are closed by the station with the same surface. */
const drawn = (() => {
  const chunks = new Map<string, Map<string, number[][]>>();
  const load = (key: string): Map<string, number[][]> => {
    const had = chunks.get(key); if (had) return had;
    const grid = new Map<string, number[][]>(), [cx, cz] = key.split('_').map(Number) as [number, number], o = chunkOrigin(ix, cx, cz), b = new Builder(o); chunks.set(key, grid);
    buildGround(ix, cx, cz, b, NEAR);
    for (const p of b.finish().parts) for (let i = 0; i < p.index.length; i += 3) {
      const t: number[] = [];
      for (let k = 0; k < 3; k++) { const v = p.index[i + k]! * 3; t.push(p.position[v]! + o[0], p.position[v + 1]! + o[1], p.position[v + 2]! + o[2]); }
      for (let a = Math.floor(Math.min(t[0]!, t[3]!, t[6]!)); a <= Math.max(t[0]!, t[3]!, t[6]!); a++) for (let c = Math.floor(Math.min(t[2]!, t[5]!, t[8]!)); c <= Math.max(t[2]!, t[5]!, t[8]!); c++) { const k = a + '_' + c, l = grid.get(k); if (l) l.push(t); else grid.set(k, [t]); }
    }
    return grid;
  };
  return (x: number, z: number): number => {
    let best = -Infinity;
    for (const t of load(chunkOf(x, z)).get(Math.floor(x) + '_' + Math.floor(z)) ?? []) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = t as [number, number, number, number, number, number, number, number, number], d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) best = Math.max(best, u * ay + v * by + (1 - u - v) * cy);
    }
    return best > -Infinity ? best : world.terrainHeight(x, z) + (ix.onSidewalk(x, z) ? KERB_HEIGHT : 0);
  };
})();

// ---- the things of the module as bodies

/** A box on the map: middle, half sizes, turn, and its height above the terrain. */
interface Body { readonly id: string; readonly x: number; readonly z: number; readonly yaw: number; readonly w: number; readonly d: number; readonly low: number; readonly high: number }
const postsOf = (s: ExitSite): Body[] => [
  { id: s.id + ' pole', x: s.pole.x, z: s.pole.z, yaw: s.pole.yaw, w: POLE.baseHalf, d: POLE.baseHalf, low: 0, high: SIGN.y0 },
  ...s.bollards.map((b, i): Body => ({ id: s.id + ' bollard ' + (i + 1), x: b.x, z: b.z, yaw: 0, w: BOLLARD.baseRadius, d: BOLLARD.baseRadius, low: 0, high: BOLLARD.height })),
];
const signOf = (s: ExitSite): Body => { const [x, z] = toWorld(s.pole, (SIGN.x0 + SIGN.x1) / 2, 0); return { id: s.id + ' sign', x, z, yaw: s.pole.yaw, w: (SIGN.x1 - SIGN.x0) / 2 + 0.026, d: SIGN.thick / 2, low: SIGN.y0 - 0.03, high: POLE.height + 0.2 }; };
const pavingOf = (s: ExitSite): Body[] => tilesOf(s).map((t, i) => ({ id: s.id + ' tile ' + i, x: t.x, z: t.z, yaw: t.yaw, w: TILE / 2, d: TILE / 2, low: 0, high: TILE_LIFT_M }));
const POSTS = EXIT_SITES.flatMap(postsOf), SIGNS = EXIT_SITES.map(signOf), PAVING = EXIT_SITES.flatMap(pavingOf);
/** Grid over the plan of a body, at most 0.1 m apart, edges included. */
function plan(b: Body): P2[] {
  const nu = Math.max(1, Math.ceil(b.w / 0.05)), nv = Math.max(1, Math.ceil(b.d / 0.05)), out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(toWorld(b, b.w * ((2 * i) / nu - 1), b.d * ((2 * k) / nv - 1)));
  return out;
}
/** Distance on the plan from a point to a body, 0 inside. */
function toBody(b: Body, x: number, z: number): number {
  const s = Math.sin(b.yaw), c = Math.cos(b.yaw), dx = x - b.x, dz = z - b.z;
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - b.w), Math.max(0, Math.abs(dx * s + dz * c) - b.d));
}
const near = (list: readonly Body[], x: number, z: number, reach: number): Body[] => list.filter((b) => Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach);
/** Fails when a thing of somebody else comes too close to a post, or lies on the paving. */
const keep = (what: string, x: number, z: number, radius: number): number => {
  for (const b of near(POSTS, x, z, 6)) assert.ok(toBody(b, x, z) - radius >= MIN_PROP_CLEARANCE_M, b.id + ' and ' + what + ': ' + (toBody(b, x, z) - radius).toFixed(2) + ' m');
  for (const b of near(PAVING, x, z, 3)) assert.ok(toBody(b, x, z) - Math.min(radius, 0.2) >= 0, b.id + ' lies below ' + what);
  return near(POSTS, x, z, 14).length;
};
const keepBox = (what: string, q: { x: number; z: number; yaw: number }, w: number, d: number): number => {
  let met = 0;
  if (near(POSTS, q.x, q.z, 20).length) for (let i = -8; i <= 8; i++) for (let k = -4; k <= 4; k++) { const [x, z] = toWorld(q, (w * i) / 8, (d * k) / 4); met += keep(what, x, z, 0); }
  return met;
};

// ---- a scene without a browser

interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number; wetness: number }; readonly calls: string[] }
function harness(assets?: unknown): Harness {
  const scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 2000), calls: string[] = [];
  camera.position.set(Number.NaN, 20, Number.NaN);
  const watch = (port: string): unknown => new Proxy({}, { get: (_t, name) => () => { calls.push(port + '.' + String(name)); return () => undefined; } });
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0 }, save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const none = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: () => Promise.reject(new Error('no file')), release() {} };
  const services = { world, scene, camera, environment, save, assets: assets ?? none, physics: watch('physics'), events: watch('events'), input: watch('input'), places: watch('places'), entities: watch('entities'), hud: watch('hud'), random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, calls };
}
async function started(h = harness()): Promise<Harness & { mod: AnamSubwayCraftModule; layer(name: string): InstancedMesh<BufferGeometry, MeshStandardNodeMaterial> }> {
  const mod = createAnamSubwayCraft(h.services);
  await mod.init(); h.scene.updateMatrixWorld(true);
  return { ...h, mod, layer: (name) => mod.system!.root.getObjectByName(MODULE_NAME + '.' + name) as InstancedMesh<BufferGeometry, MeshStandardNodeMaterial> };
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };

type Triangle = readonly [Vector3, Vector3, Vector3];
/** Every triangle below an object that reaches into one of the ten surroundings, in the place where it is drawn. */
function triangles(root: Object3D, reach: number, f: (t: Triangle, mesh: Mesh) => void): number {
  const m = new Matrix4(); let n = 0;
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g = o.geometry as BufferGeometry, at = g.getAttribute('position'), list = g.index, many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
    g.computeBoundingSphere();
    const ball = g.boundingSphere!, mid = new Vector3();
    for (let i = 0; i < many; i++) {
      if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
      const r = ball.radius * m.getMaxScaleOnAxis() + reach; mid.copy(ball.center).applyMatrix4(m);
      n += (list?.count ?? at.count) / 3;
      if (!EXIT_SITES.some((s) => Math.hypot(s.stairs.x - mid.x, s.stairs.z - mid.z) < r + 8)) continue;
      for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) f([0, 1, 2].map((j) => new Vector3().fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m)) as unknown as Triangle, o);
    }
  });
  return n;
}
/** Points on a triangle, at most step apart. */
function sample([a, b, c]: Triangle, step: number, f: (x: number, y: number, z: number) => void): void {
  const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / step));
  for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) { const w = n - u - v; f((a.x * u + b.x * v + c.x * w) / n, (a.y * u + b.y * v + c.y * w) / n, (a.z * u + b.z * v + c.z * w) / n); }
}
/** True when the edge p-q goes through the triangle. */
function pierces(p: Vector3, q: Vector3, [a, b, c]: Triangle): boolean {
  const d = q.clone().sub(p), e1 = b.clone().sub(a), e2 = c.clone().sub(a), h = d.clone().cross(e2), det = e1.dot(h);
  if (Math.abs(det) < 1e-12) return false;
  const s = p.clone().sub(a), u = s.dot(h) / det; if (u < 0 || u > 1) return false;
  const k = s.cross(e1), v = d.dot(k) / det; if (v < 0 || u + v > 1) return false;
  const t = e2.dot(k) / det; return t >= 0 && t <= 1;
}
const meet = (s: Triangle, t: Triangle): boolean => [0, 1, 2].some((i) => pierces(s[i]!, s[(i + 1) % 3]!, t) || pierces(t[i]!, t[(i + 1) % 3]!, s));
/** Pairs of triangles of two scenes that go through each other. */
function collisions(mine: Object3D, others: Object3D): { mine: number; others: number; hits: string[] } {
  const grid = new Map<string, { t: Triangle; name: string }[]>(), S = 0.5, hits: string[] = [];
  const cells = (t: Triangle): string[] => { const out: string[] = [], xs = t.map((p) => p.x), zs = t.map((p) => p.z); for (let i = Math.floor(Math.min(...xs) / S); i <= Math.floor(Math.max(...xs) / S); i++) for (let k = Math.floor(Math.min(...zs) / S); k <= Math.floor(Math.max(...zs) / S); k++) out.push(i + '_' + k); return out; };
  let a = 0, b = 0;
  triangles(mine, 0, (t, o) => { a++; for (const k of cells(t)) { const l = grid.get(k); if (l) l.push({ t, name: o.name }); else grid.set(k, [{ t, name: o.name }]); } });
  triangles(others, 0, (t, o) => { b++; const seen = new Set<Triangle>(); for (const k of cells(t)) for (const q of grid.get(k) ?? []) { if (seen.has(q.t)) continue; seen.add(q.t); if (meet(q.t, t)) hits.push(q.name + ' through ' + o.name + ' at ' + t[0].toArray().map((v) => v.toFixed(2)).join(', ')); } });
  return { mine: a, others: b, hits };
}

// ---- the sites

test('1. there are four exits of 안암역 and six of 고려대역, each beside its own exit on the map', () => {
  assert.deepEqual(EXIT_SITES.map((s) => s.station + s.exit), ['anam1', 'anam2', 'anam3', 'anam4', ...[1, 2, 3, 4, 5, 6].map((n) => 'korea_univ' + n)]);
  assert.equal(new Set(EXIT_SITES.map((s) => s.id)).size, 10);
  const points = file.points.filter((p) => p.kind === 'subway_entrance' && p.ref);
  assert.equal(points.length, 10);
  for (const s of EXIT_SITES) {
    const own = points.find((p) => p.p[0] < 0 === (s.station === 'anam') && p.ref === String(s.exit))!, far = Math.hypot(own.p[0] - s.stairs.x, own.p[1] - s.stairs.z);
    assert.ok(far < 8, s.id + ' is ' + far.toFixed(1) + ' m from its exit');
    assert.ok(Math.hypot(s.pole.x - s.stairs.x, s.pole.z - s.stairs.z) < 6, s.id + ' has its pole elsewhere');
    assert.ok(tilesOf(s).length >= 8 && s.bollards.length >= 2, s.id);
    for (const b of s.bollards) assert.ok(Math.hypot(b.x - s.stairs.x, b.z - s.stairs.z) < 9, s.id);
  }
});

/** What the model of the station shows above the ground outdoors, measured in public/assets/landmarks/anam_interiors/anam_station/lod0.glb: x0, x1, z0, z1. */
const STATION: readonly (readonly [number, number, number, number])[] = [
  [-477.31, -474.9, 197.94, 202.86], [-474.9, -465.62, 198.67, 202.13], [-478, -477.5, 202.47, 202.97], [-402.3, -390.3, 203.05, 207.26],
  [-391.6, -389.19, 225.14, 229.96], [-399.08, -391.6, 225.87, 229.23], [-389, -388.5, 225.03, 225.53], [-489.82, -487.4, 227.36, 232.79], [-487.4, -478.12, 228.47, 231.68], [-490.5, -490, 227.63, 228.13],
];
const stationGap = (x: number, z: number): number => Math.min(...STATION.map(([x0, x1, z0, z1]) => Math.hypot(Math.max(0, x0 - x, x - x1), Math.max(0, z0 - z, z - z1))));

test('2. the paving begins 0.2 to 0.6 m before the real stairs: the platforms of 안암역 and the canopies of landmark_craft at 고려대역', async () => {
  const lm = createLandmarkCraft(harness().services); await lm.init();
  for (const s of EXIT_SITES) {
    const first = Math.min(...s.pads.map((p) => p.v));
    assert.ok(first >= 0.2 && first <= 0.6, s.id);
    assert.ok(s.pads.some((p) => p.kind === 'dot' && p.v <= 0.6 && p.cols * TILE >= 1.2 && p.rows === 2), s.id + ' has no two rows of dots before the stairs');
    if (s.station === 'korea_univ') {
      const c = lm.system!.subwayExits.find((q) => q.station === 'korea_univ' && q.exitNumber === s.exit)!, [x, z] = toWorld(c, 0, 0.94);
      assert.ok(Math.hypot(x - s.stairs.x, z - s.stairs.z) < 0.05 && Math.abs(c.yaw - s.stairs.yaw) < 0.002, s.id + ' is not before its canopy');
    } else {
      // The opening of the stairs lies behind the platform, and the paving on the other side of it.
      const a = anamStation.anchors.find((q) => q.id === 'anam.exit' + s.exit)!, door: P2 = [a.position[0]! + anamStation.origin[0]!, a.position[2]! + anamStation.origin[2]!];
      assert.ok(Math.hypot(door[0] - s.stairs.x, door[1] - s.stairs.z) < 6, s.id);
      const [x, z] = toWorld(s.stairs, 0, 0.3); assert.ok(stationGap(s.stairs.x, s.stairs.z) < 0.02 && stationGap(x, z) > 0.2, s.id + ' does not begin at the edge of the platform');
    }
  }
  lm.dispose();
});

test('3. a pole is 3.6 m tall, and its sign leaves 3 m of head room above the ground below it', async () => {
  assert.equal(POLE.height, 3.6);
  assert.equal(LINE6, 0xcd7c2f);
  const { mod, layer } = await started(), poles = layer('poles').geometry, signs = layer('sign_boxes').geometry;
  poles.computeBoundingBox();
  assert.ok(Math.abs(poles.boundingBox!.max.y - 3.6) < 1e-6 && poles.boundingBox!.min.y < 0);
  const at = signs.getAttribute('position'), face = signs.getAttribute('aFace'); let y0 = 9, y1 = 0, x0 = 9, x1 = -9;
  for (let i = 0; i < at.count; i++) if (face.getX(i) === 1) { y0 = Math.min(y0, at.getY(i)); y1 = Math.max(y1, at.getY(i)); x0 = Math.min(x0, at.getX(i)); x1 = Math.max(x1, at.getX(i)); }
  assert.ok(y0 >= 3 && y1 <= 3.6 && x1 - x0 >= 1.4, 'the face reaches from ' + y0 + ' to ' + y1);
  EXIT_SITES.forEach((s, i) => {
    const y = SIGNS[i]!, foot = new Vector3().setFromMatrixPosition(poleMatrix(world, s.pole)).y;
    for (const [x, z] of plan(y)) assert.ok(foot + SIGN.y0 - 0.026 - drawn(x, z) >= 2.7, s.id + ' hangs low');
  });
  mod.dispose();
});

test('4. poles and bollards stand on the drawn ground, neither above it nor in it', () => {
  const p = new Vector3();
  for (const s of EXIT_SITES) for (const [what, m, half, q] of [
    ['pole', poleMatrix(world, s.pole), POLE.baseHalf, s.pole] as const, ...s.bollards.map((b) => ['bollard', bollardMatrix(world, b), BOLLARD.baseRadius, b] as const),
  ]) {
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { p.set(u! * half, 0, v! * half).applyMatrix4(m); return p.y - drawn(p.x, p.z); });
    // The highest corner touches the ground, and the base below the lowest one is deep enough.
    assert.ok(Math.abs(Math.min(...corners)) <= 0.006, s.id + ' ' + what + ' is ' + Math.min(...corners).toFixed(3) + ' m off the ground');
    assert.ok(Math.max(...corners) < 0.1, s.id + ' ' + what + ' stands on a steep slope');
    assert.ok(Math.abs(drawn(q.x, q.z) - world.terrainHeight(q.x, q.z) - q.lift) <= 0.004, s.id + ' ' + what + ' expects another pavement');
  }
});

test('5. the top of every tile lies 2.5 cm above the drawn ground, on slopes as well', () => {
  assert.equal(TILE_LIFT_M, 0.025);
  const p = new Vector3(); let steepest = 0;
  for (const s of EXIT_SITES) for (const t of tilesOf(s)) {
    const m = tileMatrix(world, t);
    for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) {
      p.set((u * TILE) / 2, TILE_LIFT_M, (v * TILE) / 2).applyMatrix4(m);
      const over = p.y - drawn(p.x, p.z);
      assert.ok(Math.abs(over - TILE_LIFT_M) <= 0.0125, s.id + ' has a tile corner ' + over.toFixed(3) + ' m above the ground');
    }
    assert.ok(m.determinant() > 0.999 && m.determinant() < 1.001, s.id + ' has a mirrored or sheared tile');
    steepest = Math.max(steepest, Math.acos(m.elements[5]!));
  }
  assert.ok(steepest > 0.08, 'no tile lies on a slope');
});

test('6. raised pavements of 13 cm and level ground both occur, and nothing stands across an edge', () => {
  assert.equal(PAVEMENT_LIFT_M, KERB_HEIGHT);
  const lifts = EXIT_SITES.flatMap((s) => [s.pole.lift, ...s.bollards.map((b) => b.lift), ...s.pads.map((p) => p.lift)]);
  assert.deepEqual([...new Set(lifts)].sort(), [0, PAVEMENT_LIFT_M]);
  for (const b of [...POSTS, ...PAVING]) { const h = plan(b).map(([x, z]) => drawn(x, z) - world.terrainHeight(x, z)); assert.ok(Math.max(...h) - Math.min(...h) < 0.02, b.id + ' stands across a kerb'); }
});

test('7. everything keeps half a metre from the openings of the terrain', () => {
  let least = Infinity;
  for (const b of [...POSTS, ...PAVING, ...SIGNS]) for (const [x, z] of plan(b)) for (const h of file.holes) if (Math.abs(h.ring[0]![0] - x) < 60 && Math.abs(h.ring[0]![1] - z) < 60) { const d = ringDistance(x, z, h.ring); least = Math.min(least, d); assert.ok(d >= MIN_HOLE_CLEARANCE_M, b.id + ' is ' + d.toFixed(2) + ' m from ' + h.id); }
  assert.ok(least < 3, 'the check must have met an opening');
});

test('8. 1.8 m stay free between every post and every wall, and no paving runs into a house', () => {
  let least = Infinity;
  for (const b of POSTS) for (const [x, z] of plan(b)) { const d = wallGap(x, z); least = Math.min(least, d); assert.ok(d >= MIN_PASSAGE_M, b.id + ' is ' + d.toFixed(2) + ' m from a wall'); }
  for (const b of PAVING) for (const [x, z] of plan(b)) { assert.equal(world.buildingAt(x, z), null, b.id); assert.ok(wallGap(x, z) >= 0.25, b.id + ' touches a wall'); }
  for (const b of SIGNS) for (const [x, z] of plan(b)) assert.ok(wallGap(x, z) >= 0.5, b.id + ' reaches a wall');
  assert.ok(least < 2.5, 'the check must have met walls');
});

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

test('9. no post stands before a door of the campus, of a landmark or of a surveyed shop, nor on a floor that a landmark lays outdoors', async () => {
  let doors = 0;
  const check = (what: string, x: number, z: number): void => { doors++; for (const b of near(POSTS, x, z, 12)) assert.ok(toBody(b, x, z) >= MIN_PASSAGE_M, b.id + ' stands before ' + what); };
  for (const b of POSTS) for (const [x, z] of plan(b)) assert.equal(beforeDoor(ix, x, z, 0), false, b.id);
  for (const l of await landmarks()) {
    const at = (x: number, z: number): P2 => toWorld({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw }, x, z);
    for (const a of l.anchors ?? []) if (a.kind === 'door') check(l.id + '.' + a.id, ...at(a.position[0]!, a.position[2]!));
    for (const f of l.floors ?? []) {
      const ring = f.ring.map(([x, z]) => at(x!, z!)), y = f.y + l.origin[1]!;
      for (const b of [...POSTS, ...PAVING]) {
        // The passages of 안암역 run several metres below the street.
        if (Math.hypot(ring[0]![0] - b.x, ring[0]![1] - b.z) > 80 || y < world.terrainHeight(b.x, b.z) - 1.5) continue;
        for (const [x, z] of plan(b)) assert.equal(inRing(x, z, ring), false, b.id + ' stands on ' + l.id + '.' + f.id);
      }
    }
  }
  for (const f of surveyed) for (const q of f.shops) if (q.floor === 0) check(q.id, q.position[0], q.position[1]);
  assert.ok(doors >= 30, doors + ' doors');
});

test('10. nothing stands or lies on a carriageway, and no sign hangs over one', () => {
  let least = Infinity;
  for (const b of [...POSTS, ...PAVING]) for (const [x, z] of plan(b)) { const d = toWays(x, z, DRIVE); least = Math.min(least, d); assert.ok(d >= MIN_KERB_CLEARANCE_M, b.id + ' is ' + d.toFixed(2) + ' m from the kerb'); }
  for (const b of SIGNS) for (const [x, z] of plan(b)) assert.ok(toWays(x, z, DRIVE) >= 0.05, b.id + ' hangs over the carriageway');
  assert.ok(least < 0.6, 'the check must have met a kerb');
});

test('11. crossings stay free', () => {
  for (const b of POSTS) for (const [x, z] of plan(b)) assert.ok(toWays(x, z, CROSSINGS) >= MIN_CROSSING_CLEARANCE_M, b.id + ' stands on a crossing');
  for (const b of PAVING) for (const [x, z] of plan(b)) assert.ok(toWays(x, z, CROSSINGS) > 0, b.id + ' lies on a crossing');
  assert.ok(CROSSINGS.length > 5);
});

test('12. every post keeps off the lines on which people walk and off the way to the stairs', () => {
  let met = 0;
  for (const b of POSTS) for (const w of WALKS) { const d = Math.min(...plan(b).map(([x, z]) => segmentDistance(x, z, w.a, w.b))); if (d < 3) met++; assert.ok(d >= MIN_WALK_CLEARANCE_M, b.id + ' is ' + d.toFixed(2) + ' m from a walking line'); }
  assert.ok(met > 10);
  for (const s of EXIT_SITES) for (const b of POSTS) for (const [x, z] of plan(b)) {
    const dx = x - s.stairs.x, dz = z - s.stairs.z, sin = Math.sin(s.stairs.yaw), cos = Math.cos(s.stairs.yaw), u = dx * cos - dz * sin, v = dx * sin + dz * cos;
    assert.ok(Math.abs(u) >= ENTRY.halfWidth || v < 0 || v > ENTRY.length, b.id + ' stands in the way to ' + s.id);
  }
});

test('13. a wheelchair passes between any two posts', () => {
  for (const a of POSTS) for (const b of POSTS) if (a !== b) for (const [x, z] of plan(b)) assert.ok(toBody(a, x, z) >= 0.9, a.id + ' and ' + b.id + ' stand ' + toBody(a, x, z).toFixed(2) + ' m apart');
});

test('14. stairs, water, pitches and building sites stay free', () => {
  const taken = file.areas.filter((a) => /water|river|fountain|pitch|track|bleachers|construction|sand|fitness_station/.test(a.kind));
  assert.ok(taken.length > 20);
  for (const b of [...POSTS, ...PAVING]) for (const [x, z] of plan(b)) {
    assert.equal(onSteps(ix, x, z, 0.4), false, b.id + ' is on steps');
    assert.ok(!['water', 'stairs', 'indoor'].includes(world.ground(x, z)!.surface), b.id);
    for (const a of taken) assert.equal(inRing(x, z, a.ring), false, b.id + ' is in ' + a.kind);
  }
});

// ---- the things around

test('15. no triangle of the module goes through a triangle of landmark_craft, and 30 cm stay free around every post', async () => {
  const { mod, scene } = await started(), other = harness(), lm = createLandmarkCraft(other.services);
  await lm.init(); other.scene.updateMatrixWorld(true);
  assert.equal(lm.system!.subwayExits.length, 10);
  const found = collisions(scene, other.scene);
  assert.ok(found.mine > 10_000 && found.others > 5_000, found.mine + ' and ' + found.others + ' triangles');
  assert.deepEqual(found.hits, []);
  let least = Infinity;
  triangles(other.scene, 1, (t) => { sample(t, 0.1, (x, y, z) => {
    const over = y - world.terrainHeight(x, z);
    for (const b of near(POSTS, x, z, 3)) if (over > 0.02 && over < b.high) { const d = toBody(b, x, z); least = Math.min(least, d); assert.ok(d >= MIN_PROP_CLEARANCE_M, b.id + ' is ' + d.toFixed(2) + ' m from a canopy'); }
    for (const b of near(SIGNS, x, z, 3)) if (over > b.low && over < b.high) assert.ok(toBody(b, x, z) >= 0.25, b.id + ' touches a canopy');
    for (const b of near(PAVING, x, z, 2)) if (over > -0.2 && over < 2.2) assert.ok(toBody(b, x, z) >= 0.05, b.id + ' reaches below a canopy');
  }); });
  assert.ok(least < 1, 'the check must have met a canopy');
  mod.dispose(); lm.dispose();
});

test('16. the check for collisions notices a canopy in the way', async () => {
  const { mod, scene } = await started(), other = harness(), lm = createLandmarkCraft(other.services);
  await lm.init();
  const s = EXIT_SITES[4]!, c = lm.system!.subwayExits.find((q) => q.station === 'korea_univ' && q.exitNumber === 1)!;
  // One whole module, moved so that the pole of the exit stands in the corner of the canopy.
  mod.system!.root.matrixAutoUpdate = true; const [x, z] = toWorld(c, 1.58, 0.8); mod.system!.root.position.set(x - s.pole.x, 0, z - s.pole.z);
  scene.updateMatrixWorld(true); other.scene.updateMatrixWorld(true);
  assert.ok(collisions(scene, other.scene).hits.length > 0);
  mod.dispose(); lm.dispose();
});

test('17. nothing that nineteen neighbouring modules draw reaches a post, a sign or the paving', async () => {
  const modules: readonly (readonly [string, ModuleFactory])[] = [
    ['landmark_craft', landmarkCraft], ['campus_arch_detail', campusArchDetail], ['campus_terraces', campusTerraces], ['campus_boards', campusBoards], ['campus_monuments', campusMonuments],
    ['campus_flora', campusFlora], ['campus_festival', campusFestival], ['science_beophu_craft', scienceBeophuCraft], ['water_craft', waterCraft], ['road_craft', roadCraft],
    ['anam_signage_craft', anamSignageCraft], ['world_interactions', worldInteractions], ['anam_food_stalls', anamFoodStalls], ['anam_speed_traps', anamSpeedTraps],
    ['anam_alley_craft', anamAlleyCraft], ['anam_bus_shelters', anamBusShelters], ['campus_bike_stations', campusBikeStations], ['campus_clocks', campusClocks], ['campus_viewpoints', campusViewpoints],
  ];
  for (const [name, create] of modules) {
    const h = harness(), mod: GameModule = create(h.services);
    await mod.init(); h.scene.updateMatrixWorld(true);
    const n = triangles(h.scene, 1, (t, o) => { sample(t, 0.15, (x, y, z) => {
      const over = y - world.terrainHeight(x, z);
      if (over < 0.05 || over > 4) return;
      for (const b of near(POSTS, x, z, 2)) if (over < b.high) assert.ok(toBody(b, x, z) >= MIN_PROP_CLEARANCE_M, b.id + ' and ' + o.name + ' of ' + name);
      for (const b of near(SIGNS, x, z, 2)) if (over > b.low) assert.ok(toBody(b, x, z) >= 0.2, b.id + ' and ' + o.name + ' of ' + name);
      for (const b of near(PAVING, x, z, 1)) if (over < 2.2) assert.ok(toBody(b, x, z) >= 0.05, b.id + ' and ' + o.name + ' of ' + name);
    }); });
    assert.ok(n > 100, name + ' drew ' + n + ' triangles');
    mod.dispose();
  }
});

test('18. the parked taxis and scooters stay at least 1.8 m away, T1 at 안암역 and T2 at 고려대역 among them', () => {
  assert.deepEqual(FLEET_SITES.filter((q) => q.kind === 'taxi').slice(0, 2).map((q) => [q.x, q.z]), [[-464.8, 245.2], [239.2, -146.2]]);
  for (const q of FLEET_SITES) { const v = VEHICLES[q.kind], car: Body = { id: q.id, x: q.x, z: q.z, yaw: q.yaw, w: v.width / 2, d: v.length / 2, low: 0, high: v.height }; for (const b of [...POSTS, ...SIGNS, ...PAVING]) for (const [x, z] of plan(b)) assert.ok(toBody(car, x, z) >= MIN_PASSAGE_M, b.id + ' and ' + q.id); }
});

test('19. trees, lamps, signals, bins, benches, beds and shop clutter of the city stay clear, and no crown hides a sign', () => {
  const layout = planLayout(ix), seen = { tree: 0, prop: 0 };
  for (const t of layout.trees) { seen.tree += keep(t.name, t.x, t.z, 0.35); const kind = TREES[t.name as TreeName], crown = (kind.reach + kind.puff) * t.scale; for (const b of near(SIGNS, t.x, t.z, 7)) assert.ok(toBody(b, t.x, t.z) >= crown, b.id + ' hangs in the crown of a tree'); }
  for (const p of layout.props) seen.prop += keep(p.kind, p.x, p.z, p.kind === 'pole' || p.kind === 'bollard' ? 0.15 : 0.3);
  for (const key of new Set(EXIT_SITES.flatMap((s) => [-14, 0, 14].flatMap((a) => [-14, 0, 14].map((b) => chunkOf(s.pole.x + a, s.pole.z + b)))))) {
    for (const p of furnitureOf(ix, key)) keepBox(p.kind, p, EXTENT[p.kind][0], EXTENT[p.kind][1]);
    for (const q of shrubsOf(ix, key)) keep('shrub', q[0], q[2], 0.4);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.5) for (const w of [BED_GAP, BED_GAP + BED_DEPTH]) keep('bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, 0);
  }
  for (const p of world.points) if (p.kind !== 'crossing' && p.kind !== 'subway_entrance' && p.kind !== 'tree') keep(p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' ? 2 : 0.3);
  for (const f of surveyed) for (const q of f.items) if (!/^(road|streetBanner)/.test(q.kind)) keep(q.kind, q.x, q.z, 0.4);
  assert.ok(seen.tree > 5 && seen.prop > 10, JSON.stringify(seen));
});

test('20. the things of anam_front_district stay clear, its own exit signs and maps among them', () => {
  let met = 0, signs = 0;
  for (const q of FRONT_STANDS) {
    const k = FRONT_KINDS[q.model];
    if (k.mount === 'ground') { const n = keepBox(q.id, { ...q, yaw: q.turn }, k.foot[0], k.foot[1]); met += n; if (n > 0 && /^exit_/.test(q.id)) signs++; }
    // Sunshades, awnings and shelters reach further at the height of a sign.
    if (k.max[1] + (k.mount === 'ground' ? 0 : q.lift) > SIGN.y0 - 0.2) { const wide = Math.max(k.max[0], -k.min[0], k.max[2], -k.min[2]); for (const b of SIGNS) assert.ok(toBody(b, q.x, q.z) >= (q.model === 'exit_sign' ? 0.5 : wide), b.id + ' and ' + q.id); }
  }
  assert.ok(met > 100 && signs >= 10, met + ' points, ' + signs + ' signs');
});

test('21. places that answer E, food stalls, speed cameras, jobs, sports, badges and every point of the missions stay free', () => {
  const spots: { id: string; x: number; z: number }[] = [
    ...allInteractionPoints().map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...[...JOB_SPOTS, ...PRESS_SITES].map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })),
    ...SPORT_SPOTS.map((q) => ({ id: q.title, x: q.at[0], z: q.at[1] })), ...TIGER_BADGES.map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })), ...SPEED_TRAPS.map((q) => ({ id: q.id, x: q.pole[0], z: q.pole[1] })),
  ];
  for (const q of STALL_SITES) for (const b of POSTS) assert.ok(toBody(b, q.x, q.z) >= EAT_RADIUS_M, b.id + ' stands at the stall ' + q.id);
  const walk = (dir: URL): URL[] => readdirSync(dir).flatMap((f) => { const u = new URL(f, dir); return statSync(u).isDirectory() ? walk(new URL(f + '/', dir)) : f.endsWith('.json') ? [u] : []; });
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const dig = (o: unknown, id: string): void => {
    if (!o || typeof o !== 'object') return;
    const q = o as { x?: unknown; z?: unknown };
    if (num(q.x) && num(q.z)) spots.push({ id, x: q.x, z: q.z });
    if (Array.isArray(o) && (o.length === 2 || o.length === 3) && o.every(num)) spots.push({ id, x: o[0] as number, z: o[o.length - 1] as number });
    for (const [k, v] of Object.entries(o)) dig(v, id + '.' + k);
  };
  for (const u of walk(new URL('public/content/', ROOT))) dig(JSON.parse(readFileSync(u, 'utf8')), u.pathname.split('/').pop()!);
  assert.ok(spots.length > 2000, spots.length + ' points');
  for (const q of spots) for (const b of near(POSTS, q.x, q.z, 8)) assert.ok(toBody(b, q.x, q.z) >= 0.7, b.id + ' is ' + toBody(b, q.x, q.z).toFixed(2) + ' m from ' + q.id);
  // The first steps of a new game begin at 126, -165.
  for (const b of POSTS) assert.ok(toBody(b, 126, -165) >= 6, b.id + ' stands where the game begins');
});

test('22. the platforms, walls and lamp posts of the station itself stay clear', () => {
  for (const b of POSTS) for (const [x, z] of plan(b)) assert.ok(stationGap(x, z) >= MIN_PROP_CLEARANCE_M, b.id + ' is ' + stationGap(x, z).toFixed(2) + ' m from the station');
  for (const b of [...PAVING, ...SIGNS]) for (const [x, z] of plan(b)) assert.ok(stationGap(x, z) >= 0.08, b.id + ' touches the station');
});

// ---- the signs

test('23. each sign names the line, the station and the exit, and both pictures have room for all of them', () => {
  assert.deepEqual(EXIT_SITES.map(signText), [...[1, 2, 3, 4].map((n) => '6 안암(고대병원앞) ' + n + '번 출구'), ...[1, 2, 3, 4, 5, 6].map((n) => '6 고려대(종암) ' + n + '번 출구')]);
  const boxes = EXIT_SITES.flatMap((_, i) => [faceBox(i, 1), faceBox(i, -1)]);
  assert.deepEqual([ATLAS_WIDTH, ATLAS_HEIGHT], [2048, 1024]);
  boxes.forEach((a, i) => { assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= ATLAS_WIDTH && a.y + a.h <= 900); for (const b of boxes.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, 'two faces overlap'); });
  assert.ok(Math.abs((SIGN.x1 - SIGN.x0) / (SIGN.y1 - SIGN.y0) - boxes[0]!.w / boxes[0]!.h) < 0.01, 'the writing is stretched');
  assert.equal(new Set(EXIT_SITES.map((_, i) => faceShift(i).join())).size, 10);
  // The shape carries the picture of the first exit, and v runs upwards.
  EXIT_SITES.forEach((_, i) => { const b = faceBox(i, 1), first = faceBox(0, 1); assert.deepEqual(faceShift(i).map((v) => Math.round(v * 1e6) + 0), [(b.x - first.x) / ATLAS_WIDTH, (first.y - b.y) / ATLAS_HEIGHT].map((v) => Math.round(v * 1e6) + 0)); });
});

test('24. the canvas shows the texts, the ring in the colour of line 6, and at night the same in light on dark', () => {
  const run = (lit: boolean): { texts: string[]; colours: Set<string>; rings: number; arrows: number } => {
    const texts: string[] = [], colours = new Set<string>(); let rings = 0, arrows = 0;
    const pen = new Proxy({ font: '' } as Record<string, unknown>, {
      get: (t, k) => {
        if (k === 'fillText') return (s: string) => { texts.push(s); colours.add(String(t.fillStyle)); };
        if (k === 'measureText') return (s: string) => ({ width: s.length * Number(/([\d.]+)px/.exec(String(t.font))![1]) * 0.8 });
        if (k === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
        if (k === 'arc') return () => { rings++; colours.add(String(t.strokeStyle)); };
        if (k === 'rotate') return () => { arrows++; };
        return k in t ? t[k as string] : () => undefined;
      },
      set: (t, k, v) => { t[k as string] = v; return true; },
    });
    drawAtlas(pen as unknown as CanvasRenderingContext2D, lit); return { texts, colours, rings, arrows };
  };
  const day = run(false), night = run(true), of = (list: string[], s: string): number => list.filter((q) => q === s).length;
  for (const r of [day, night]) {
    assert.equal(of(r.texts, '안암(고대병원앞)'), 8); assert.equal(of(r.texts, '고려대(종암)'), 12); assert.equal(of(r.texts, '번 출구'), 20);
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => of(r.texts, String(n))), [4, 4, 4, 4, 2, 2 + 20]);
    assert.deepEqual([r.rings, r.arrows], [20, 20]);
  }
  assert.ok(day.colours.has('#cd7c2f') && day.texts.includes('계단 주의'));
  const bright = (c: string): number => { const n = parseInt(c.slice(1), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
  for (const c of night.colours) if (c !== '#15181b') assert.ok(bright(c) > 0.5, c + ' is too dark to shine');
});

test('25. whoever follows an arrow comes closer to the stairs, on both sides of every sign', () => {
  for (const s of EXIT_SITES) for (const side of [1, -1] as const) {
    const a = (arrowOf(s, side) * Math.PI) / 4, right = Math.sin(a) * side, on = -Math.cos(a) * side, [x, z] = toWorld(s.pole, right * 0.5, on * 0.5);
    const before = Math.hypot(s.pole.x - s.stairs.x, s.pole.z - s.stairs.z), after = Math.hypot(x - s.stairs.x, z - s.stairs.z);
    assert.ok(before - after > 0.4, s.id + (side === 1 ? ' front' : ' back') + ' points elsewhere');
  }
});

test('26. dots are raised in six rows of six, ridges in four bars along the way', () => {
  const peaks = (dots: boolean, along: (t: number) => P2): number => { let n = 0, was = false; for (let i = 0; i < 600; i++) { const up = ridge(dots, ...along((i + 0.5) / 600)) > 0.5; if (up && !was) n++; was = up; } return n; };
  assert.deepEqual([peaks(true, (t) => [t, 1 / 12]), peaks(true, (t) => [1 / 12, t]), peaks(false, (t) => [t, 0.5]), peaks(false, (t) => [1 / 8, t])], [6, 6, 4, 1]);
  // Bars run away from the stairs, crossed ones along the steps.
  for (const s of EXIT_SITES) { const spots = tilesOf(s); let i = 0; for (const p of s.pads) for (let k = 0; k < p.cols * p.rows; k++, i++) assert.ok(Math.abs(spots[i]!.yaw - s.stairs.yaw - (p.kind === 'cross' ? Math.PI / 2 : 0)) < 1e-9 && spots[i]!.dots === (p.kind === 'dot')); }
});

// ---- the module

test('27. the module starts once, as a group of its own name at the origin, and touches no key, no prompt and no collider', async () => {
  const h = harness(), mod = createModule(h.services) as AnamSubwayCraftModule;
  assert.equal(mod.name, 'anam_subway_craft');
  await Promise.all([mod.init(), mod.init()]); await mod.init();
  const roots = h.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(roots.length, 1);
  assert.deepEqual([...roots[0]!.position.toArray(), ...roots[0]!.scale.toArray(), roots[0]!.rotation.y], [0, 0, 0, 1, 1, 1, 0]);
  assert.ok(isDeferredDetailRoot(roots[0]!), 'the detail warmup knows the group by its name and place');
  assert.ok(roots[0]!.children.every((c) => c instanceof InstancedMesh && c.name.startsWith(MODULE_NAME + '.')));
  for (let i = 0; i < 5; i++) mod.frame!.stream!(FRAME);
  mod.reset!(1); mod.dispose();
  assert.deepEqual(h.calls, []);
  assert.equal(mod.tick, undefined);
});

test('28. at most four draw calls, no lamp, no shadow cast, shadows received', async () => {
  const { mod, scene } = await started(), s = mod.system!.stats(); let meshes = 0;
  scene.traverse((o) => { assert.equal((o as { isLight?: boolean }).isLight ?? false, false); if (o instanceof Mesh) { meshes++; assert.deepEqual([o.castShadow, o.receiveShadow], [false, true], o.name); } });
  assert.deepEqual([meshes, MAX_DRAW_CALLS, s.drawCalls, s.pointLights, s.colliders], [4, 4, 4, 0, 0]);
  assert.deepEqual([s.exits, s.visibleExits, s.poles], [10, 10, 10]);
  assert.equal(s.tiles, PAVING.length); assert.equal(s.bollards, POSTS.length - 10);
  mod.dispose();
});

test('29. an exit is drawn within 130 m on the ground plane, at any height, with its own sign and all of its parts', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const { mod, camera, layer } = await started(), p = new Vector3(), m = new Matrix4();
  for (const s of EXIT_SITES) for (const [d, on] of [[129.9, true], [130.1, false]] as const) {
    camera.position.set(s.pole.x + d * 0.6, 900, s.pole.z - d * 0.8); mod.frame!.stream!(FRAME);
    const seen = EXIT_SITES.filter((q) => Math.hypot(q.pole.x - camera.position.x, q.pole.z - camera.position.z) <= 130), poles = layer('poles'), signs = layer('sign_boxes');
    assert.equal(seen.includes(s), on);
    assert.deepEqual([poles.count, signs.count, layer('tactile_paving').count, layer('bollards').count], [seen.length, seen.length, seen.flatMap(tilesOf).length, seen.flatMap((q) => q.bollards).length], s.id + ' at ' + d);
    seen.forEach((q, i) => {
      signs.getMatrixAt(i, m); p.setFromMatrixPosition(m); assert.ok(Math.hypot(p.x - q.pole.x, p.z - q.pole.z) < 1e-3);
      const cell = signs.geometry.getAttribute('aCell'), want = faceShift(EXIT_SITES.indexOf(q)); assert.ok(Math.abs(cell.getX(i) - want[0]) < 1e-6 && Math.abs(cell.getY(i) - want[1]) < 1e-6, q.id + ' shows the sign of another exit');
    });
  }
  camera.position.set(0, 20, 5000); mod.frame!.stream!(FRAME);
  assert.deepEqual([mod.system!.stats().drawCalls, mod.system!.stats().visibleExits, layer('poles').visible], [0, 0, false]);
  camera.position.set(-440, 20, 214); mod.frame!.stream!(FRAME); assert.equal(mod.system!.stats().visibleExits, 4);
  for (const bad of [Number.NaN, Infinity]) { camera.position.x = bad; mod.frame!.stream!(FRAME); assert.equal(mod.system!.stats().visibleExits, 4, 'a broken camera keeps the last picture'); }
  mod.dispose();
});

test('30. a frame allocates nothing, also when the set of exits changes', async () => {
  const { mod, camera } = await started(), { stream } = mod.frame!;
  const body = /  frame\(\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/anam_subway_craft/system.ts'))![1]! + /  show\(mask: number\): void \{([\s\S]*?)\n  \}/.exec(text('src/places/anam_subway_craft/system.ts'))![1]!;
  assert.doesNotMatch(body, /\bnew\b|=>|\.(map|filter|forEach|slice|clone|subarray)\(|\[\s*\.\.\.|for \(const/);
  const run = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) { camera.position.x = i % 100 === 0 ? 170 : -440; camera.position.z = 100; stream!(FRAME); } return process.memoryUsage().heapUsed - from; };
  run(20_000);
  const grown = Math.min(run(100_000), run(100_000), run(100_000));
  assert.ok(grown < 1_000_000, grown + ' bytes');
  mod.dispose();
});

test('31. the signs are dark by day and light up at night, and rain only changes the ground and the posts', async () => {
  const h = harness(), { mod } = await started(h), glow = (night: number): number => { h.environment.night = night; mod.frame!.stream!(FRAME); return mod.system!.stats().glow; };
  assert.deepEqual([glow(0), glow(0.1), glow(0.7), glow(1)], [0, 0, 1, 1]);
  let last = 0; for (let n = 0; n <= 1; n += 0.05) { const g = glow(n); assert.ok(g >= last); last = g; }
  assert.deepEqual([glow(Number.NaN), glowOf(-1), glowOf(9)], [0, 0, 1]);
  assert.ok(SIGN_GLOW >= 1);
  const signs = mod.system!.root.getObjectByName(MODULE_NAME + '.sign_boxes') as InstancedMesh<BufferGeometry, MeshStandardNodeMaterial>;
  assert.ok(signs.material.emissiveNode, 'the signs shine');
  for (const other of ['poles', 'tactile_paving', 'bollards']) assert.equal((mod.system!.root.getObjectByName(MODULE_NAME + '.' + other) as typeof signs).material.emissiveNode, null, other);
  for (const w of [1, -3, Number.NaN, 9]) { h.environment.wetness = w; mod.frame!.stream!(FRAME); }
  mod.dispose();
});

test('32. dispose() frees every shape, material and picture once, may be repeated, and the module can start again', async () => {
  const { mod, scene } = await started(), sys = mod.system!, freed = new Map<string, number>(), hear = (o: object, id: string): void => { freed.set(id, 0); (o as { addEventListener(t: 'dispose', f: () => void): void }).addEventListener('dispose', () => { freed.set(id, freed.get(id)! + 1); }); };
  sys.root.children.forEach((c) => { const m = c as InstancedMesh<BufferGeometry, MeshStandardNodeMaterial>; hear(m, m.name + ' mesh'); hear(m.geometry, m.name + ' shape'); hear(m.material, m.name + ' material'); });
  const pictures = new Set<object>(), signs = sys.root.getObjectByName(MODULE_NAME + '.sign_boxes') as InstancedMesh<BufferGeometry, MeshStandardNodeMaterial>;
  for (const n of [signs.material.colorNode, signs.material.emissiveNode]) n!.traverse((q) => { const t = q as unknown as { isTextureNode?: boolean; value: object }; if (t.isTextureNode) pictures.add(t.value); });
  for (const t of pictures) hear(t, (t as { name: string }).name);
  mod.dispose(); mod.dispose(); sys.dispose();
  assert.equal(freed.size, 14);
  for (const [id, n] of freed) assert.equal(n, 1, id);
  assert.deepEqual([scene.children.length, mod.system === null, sys.disposed, sys.stats().drawCalls, sys.stats().disposed], [0, true, true, 0, true]);
  mod.frame!.stream!(FRAME); mod.reset!(1); sys.frame();
  await mod.init(); assert.equal(mod.system!.stats().poles, 10); mod.dispose();
  // Tests of other modules start the game without a camera or an environment.
  const bare = new SubwayCraftSystem({ scene: new Scene(), world }); bare.frame(); assert.equal(bare.stats().visibleExits, 10); bare.dispose();
});

test('33. a module that is shut down while its font is on the way does not come back', async () => {
  let arrive = (): void => {};
  const g = globalThis as { FontFace?: unknown; document?: unknown }, had = [g.FontFace, g.document], fonts: unknown[] = [];
  g.FontFace = class { family: string; constructor(family: string) { this.family = family; } load(): Promise<unknown> { return Promise.resolve(this); } };
  g.document = { fonts: { add: (f: unknown) => { fonts.push(f); }, [Symbol.iterator]: () => fonts[Symbol.iterator]() }, createElement: () => ({ getContext: () => null }) };
  try {
    const h = harness({ has: () => true, load: () => new Promise((r) => { arrive = () => { r(new ArrayBuffer(8)); }; }) }), mod = createAnamSubwayCraft(h.services), pending = mod.init();
    mod.dispose(); arrive(); await pending;
    assert.deepEqual([mod.system === null, h.scene.children.length], [true, 0]);
    await mod.init();
    assert.deepEqual([fonts.length, mod.system!.stats().poles], [1, 10], 'the font is there and is not added twice');
    mod.dispose();
    const broken = harness({ has: () => true, load: () => Promise.reject(new Error('404')) }), other = createAnamSubwayCraft(broken.services), warn = console.warn; let heard = 0; fonts.length = 0;
    console.warn = () => { heard++; };
    try { await other.init(); } finally { console.warn = warn; }
    assert.deepEqual([heard, other.system!.stats().poles], [1, 10], 'without the font the signs still stand'); other.dispose();
  } finally { [g.FontFace, g.document] = had; }
});

test('34. the wiring adds one import and one entry between landmarkCraft and campusMonuments, and nothing else', () => {
  const line = "import { createModule as anamSubwayCraft } from '../places/anam_subway_craft/module.ts';", lines = text('patches/w16_anam_subway_craft_wiring.patch').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('landmarkCraft, campusMonuments,', 'landmarkCraft, anamSubwayCraft, campusMonuments,'));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('anamSubwayCraft')) { assert.ok(modules.includes(line)); assert.match(modules, /landmarkCraft, anamSubwayCraft, campusMonuments,/); } else assert.ok(modules.includes(minus[0]!), 'the patch no longer fits src/app/modules.ts');
});
