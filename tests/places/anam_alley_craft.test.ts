/** GameModule anam_alley_craft against the real map, the shops and street furniture of the city generator and the modules around it. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { planBuilding } from '../../src/city/buildings/plan.ts';
import type { CityIndex } from '../../src/city/core/data.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { BED_DEPTH, BED_GAP, beforeDoor, bedsOf, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import { fitShops } from '../../src/city/shops/front.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { createModule as campusSports } from '../../src/gameplay/campus_sports/module.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createModule as worldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createModule as anamFoodStalls } from '../../src/places/anam_food_stalls/module.ts';
import { EAT_RADIUS_M, STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import * as front from '../../src/places/anam_front_district/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { createModule as anamSignageCraft } from '../../src/places/anam_signage_craft/module.ts';
import {
  A_FRAME_SITES, ALLEY_SITES, AnamAlleySystem, ATLAS_SIZE, BAND_GLOW, BOLLARD_SITES, BOLLARD_SPACING_M, buildAFrame, buildBollard, buildCabinet, buildHydrant, CABINET_SITES, CABINET_TINTS, CELLS,
  createAnamAlleyCraft, createModule, CULL_DISTANCE_M, EXTENTS, FOOT_M, GLOW_FROM, GLOW_FULL, glowOf, HYDRANT_SITES, HYDRANT_TEXT, INK, MAX_DRAW_CALLS, MIN_BUILDING_CLEARANCE_M, MIN_HOLE_CLEARANCE_M,
  MIN_PASSAGE_M, MIN_ROAD_CLEARANCE_M, MIN_SPOT_CLEARANCE_M, MIN_STAIR_CLEARANCE_M, MIN_WATER_CLEARANCE_M, MODULE_NAME, placeSites, PLATE_TEXT, POSTER_GLOW, posterCell, POSTERS, posterShift, SKIRT_M,
  tintOf, WALL_GAP_M, WARNING_TEXT,
} from '../../src/places/anam_alley_craft/index.ts';
import type { AlleyKind, AlleySite, AnamAlleyModule } from '../../src/places/anam_alley_craft/index.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import { createModule as campusArchDetail } from '../../src/places/campus_arch_detail/module.ts';
import { createModule as campusBoards } from '../../src/places/campus_boards/module.ts';
import { createModule as campusFlora } from '../../src/places/campus_flora/module.ts';
import { createModule as campusMonuments } from '../../src/places/campus_monuments/module.ts';
import { createModule as campusTerraces } from '../../src/places/campus_terraces/module.ts';
import { LINES } from '../../src/places/campus_transit/routes.ts';
import * as life from '../../src/places/chamsari_life/sites.ts';
import { OGEORI_CHAMSARI_BOX } from '../../src/places/landmark_craft/clearance.ts';
import { createModule as landmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createModule as roadCraft } from '../../src/places/road_craft/module.ts';
import { createModule as scienceBeophuCraft } from '../../src/places/science_beophu_craft/module.ts';
import { STANDS as STATUES } from '../../src/places/tripo_heroes/sites.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { loadIndex, shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
type P2 = readonly [number, number];

/** The city as the game builds it. The shop survey is part of it where the private files are present. */
let city: CityIndex | null = null;
const index = (): CityIndex => (city ??= loadIndex(world));
const surveyed = shopFiles().length > 0;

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

const pointOf = (q: { x: number; z: number; yaw: number }, u: number, v: number): P2 => {
  const [sin, cos] = [Math.sin(q.yaw), Math.cos(q.yaw)];
  return [q.x + u * cos + v * sin, q.z - u * sin + v * cos];
};
/** Points at most 0.12 m apart over a rectangle in the frame of a site, edges included. */
function over(q: AlleySite, u0: number, u1: number, v0: number, v1: number): P2[] {
  const out: P2[] = [];
  const nu = Math.ceil((u1 - u0) / 0.12);
  const nv = Math.ceil((v1 - v0) / 0.12);
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(pointOf(q, u0 + ((u1 - u0) * i) / nu, v0 + ((v1 - v0) * k) / nv));
  return out;
}
const planOf = (q: AlleySite): P2[] => over(q, -EXTENTS[q.kind].halfW, EXTENTS[q.kind].halfW, -EXTENTS[q.kind].halfD, EXTENTS[q.kind].halfD);
/** The free way in front of a site. */
const wayOf = (q: AlleySite): P2[] => over(q, -EXTENTS[q.kind].halfW, EXTENTS[q.kind].halfW, EXTENTS[q.kind].halfD, EXTENTS[q.kind].halfD + MIN_PASSAGE_M);
/** Distance from a point to a rectangle in the frame of a site, 0 inside. */
function toBox(q: { x: number; z: number; yaw: number }, x: number, z: number, u0: number, u1: number, v0: number, v1: number): number {
  const [sin, cos] = [Math.sin(q.yaw), Math.cos(q.yaw)];
  const [dx, dz] = [x - q.x, z - q.z];
  const [u, v] = [dx * cos - dz * sin, dx * sin + dz * cos];
  return Math.hypot(Math.max(u0 - u, 0, u - u1), Math.max(v0 - v, 0, v - v1));
}
const toPlan = (q: AlleySite, x: number, z: number): number => toBox(q, x, z, -EXTENTS[q.kind].halfW, EXTENTS[q.kind].halfW, -EXTENTS[q.kind].halfD, EXTENTS[q.kind].halfD);
const toWay = (q: AlleySite, x: number, z: number): number => toBox(q, x, z, -EXTENTS[q.kind].halfW, EXTENTS[q.kind].halfW, EXTENTS[q.kind].halfD, EXTENTS[q.kind].halfD + MIN_PASSAGE_M);

const legs = (list: typeof file.roads): { a: P2; b: P2; half: number }[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const DRIVE = legs(file.roads.filter((r) => r.drive));
const STAIRS = legs(file.roads.filter((r) => r.kind === 'steps'));
const near = <T extends { a: P2; b: P2; half: number }>(list: readonly T[], q: AlleySite): T[] => list.filter((w) => toSegment(q.x, q.z, w.a, w.b) < w.half + 8);
/** Metres to the edge of the nearest of these ways, negative on it. */
const edge = (list: readonly { a: P2; b: P2; half: number }[], x: number, z: number): number => list.reduce((d, w) => Math.min(d, toSegment(x, z, w.a, w.b) - w.half), Infinity);
const housesNear = (q: AlleySite): typeof file.buildings => file.buildings.filter((b) => b.ring.some(([x, z]) => Math.hypot(x - q.x, z - q.z) < 120)).filter((b) => toRing(q.x, q.z, b.ring) < 6);

/** Sites by the 8 m squares that their surroundings reach. */
const SQUARES = new Map<string, AlleySite[]>();
for (const s of ALLEY_SITES) {
  for (let i = Math.floor((s.x - 5) / 8); i <= Math.floor((s.x + 5) / 8); i++) {
    for (let k = Math.floor((s.z - 5) / 8); k <= Math.floor((s.z + 5) / 8); k++) SQUARES.set(i + ',' + k, [...(SQUARES.get(i + ',' + k) ?? []), s]);
  }
}
const NONE: readonly AlleySite[] = [];
const around = (x: number, z: number): readonly AlleySite[] => SQUARES.get(Math.floor(x / 8) + ',' + Math.floor(z / 8)) ?? NONE;
/** Nothing of this radius at this point may touch a site or the way in front of it. */
let met = 0;
function apart(what: string, x: number, z: number, r: number, gap = 0.1): void {
  for (const s of around(x, z)) {
    met++;
    assert.ok(toPlan(s, x, z) >= r + gap, s.id + ' touches ' + what + ' at ' + x.toFixed(2) + ', ' + z.toFixed(2) + ': ' + toPlan(s, x, z).toFixed(2) + ' m');
    assert.ok(toWay(s, x, z) >= r, what + ' narrows the way in front of ' + s.id + ': ' + toWay(s, x, z).toFixed(2) + ' m');
  }
}

// ---- a scene without a browser

interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: Record<string, unknown>; readonly physicsCalls: string[] }
function harness(x = -412, z = 330): Harness {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 2000);
  camera.position.set(x, 20, z);
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0, timeScale: 1 };
  const physicsCalls: string[] = [];
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} };
  const quiet = new Proxy({}, { get: () => () => () => undefined });
  const save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const services = { world, scene, camera, environment, physics, assets, save, events: quiet, input: quiet, entities: quiet, places: quiet, hud: {}, random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, physicsCalls };
}
async function started(h: Harness): Promise<AnamAlleyModule> {
  const mod = createAnamAlleyCraft(h.services);
  await mod.init();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const BUILDERS: Readonly<Record<AlleyKind, () => BufferGeometry>> = { a_frame: buildAFrame, bollard: buildBollard, hydrant: buildHydrant, cabinet: buildCabinet };
const KINDS = Object.keys(BUILDERS) as AlleyKind[];

test('1. the module starts on its own, init() is idempotent and one group stands at the origin', async () => {
  const h = harness();
  const mod = createModule(h.services) as AnamAlleyModule;
  assert.equal(mod.name, 'anam_alley_craft');
  assert.equal(MODULE_NAME, mod.name);
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.length, 1);
  const root = h.scene.children[0]!;
  assert.deepEqual([root.name, root.type, ...root.position.toArray()], ['anam_alley_craft', 'Group', 0, 0, 0]);
  assert.equal(mod.system!.placements.length, ALLEY_SITES.length, 'every site finds its ground');
  mod.dispose();
});

test('2. 24 A-frames, 44 bollards, 14 hydrants and 10 cabinets, spread over the quarter', () => {
  assert.deepEqual([A_FRAME_SITES.length, BOLLARD_SITES.length, HYDRANT_SITES.length, CABINET_SITES.length], [24, 44, 14, 10]);
  assert.equal(new Set(ALLEY_SITES.map((s) => s.id)).size, 92);
  const covers = (list: readonly AlleySite[], want: readonly string[]): void => { for (const d of want) assert.ok(list.some((s) => s.district === d), list[0]!.kind + ' misses ' + d); };
  covers(A_FRAME_SITES, ['chamsari', 'godae_ap', 'beophu', 'ogeori']);
  covers(BOLLARD_SITES, ['chamsari', 'godae_ap', 'anam_station']);
  covers(HYDRANT_SITES, ['chamsari', 'godae_ap', 'beophu', 'ogeori', 'anam_station', 'campus_edge']);
  covers(CABINET_SITES, ['anam_station', 'godae_ap', 'beophu']);
  assert.ok(POSTERS.every((_, i) => A_FRAME_SITES.some((s) => s.variant === i)), 'every poster hangs somewhere');
  assert.deepEqual([...new Set(CABINET_SITES.map(tintOf))].sort(), [...CABINET_TINTS].sort(), 'green and grey cabinets');
});

test('3. every site lies in the street and district it is named after', () => {
  const box: Readonly<Record<string, readonly [number, number, number, number]>> = {
    chamsari: [-441, 205, -385, 570], godae_ap: [-385, 205, -275, 515], ogeori: [-510, 515, -300, 722], beophu: [40, -592, 262, -428], godae_front: [-5, -130, 215, 76], anam_station: [-500, 135, -345, 292],
  };
  const campus = file.areas.filter((a) => a.kind === 'university');
  const plain = (n: string | null): string => (n ?? '이면도로').replace(/\s/g, '');
  for (const s of ALLEY_SITES) {
    const b = box[s.district];
    if (b) assert.ok(s.x >= b[0] && s.z >= b[1] && s.x <= b[2] && s.z <= b[3], s.id);
    else assert.ok(Math.min(...campus.map((a) => a.ring.reduce((d, p, i) => Math.min(d, toSegment(s.x, s.z, p, a.ring[(i + 1) % a.ring.length]!)), Infinity))) < 15, s.id + ' is far from the campus');
    if (!s.street) continue;
    const own = file.roads.filter((r) => r.drive && plain(r.name) === s.street);
    assert.ok(edge(legs(own), s.x, s.z) < 1.2, s.id + ' does not stand at ' + s.street);
  }
});

test('4. no plan enters a building outline, and A-frames stand 0.35 to 0.55 m in front of their own wall', () => {
  for (const s of ALLEY_SITES) {
    const plan = planOf(s);
    for (const [x, z] of plan) assert.equal(world.buildingAt(x, z), null, s.id + ' stands in a building');
    const gap = Math.min(...housesNear(s).flatMap((b) => plan.map(([x, z]) => toRing(x, z, b.ring))));
    assert.ok(gap >= MIN_BUILDING_CLEARANCE_M, s.id + ' is ' + gap.toFixed(2) + ' m from a house');
    if (s.kind !== 'a_frame') continue;
    const own = file.buildings.find((b) => b.id === s.building);
    assert.ok(own, s.id + ' has no house');
    const d = Math.min(...plan.map(([x, z]) => toRing(x, z, own.ring)));
    assert.ok(d >= WALL_GAP_M[0] && d <= WALL_GAP_M[1], s.id + ' is ' + d.toFixed(3) + ' m from its wall');
    const [bx, bz] = pointOf(s, 0, -EXTENTS.a_frame.halfD - 0.7);
    assert.ok(inRing(bx, bz, own.ring), s.id + ' does not turn its back to the wall');
  }
});

test('5. no plan reaches onto a carriageway, by centre line and width of world.json', () => {
  let least = Infinity;
  for (const s of ALLEY_SITES) {
    const ways = near(DRIVE, s);
    const d = Math.min(...planOf(s).map(([x, z]) => edge(ways, x, z)));
    least = Math.min(least, d);
    assert.ok(d >= MIN_ROAD_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from the carriageway');
    if (s.kind === 'a_frame') assert.ok(d >= MIN_PASSAGE_M, s.id + ' stands too close to the traffic');
  }
  assert.ok(least < 0.5, 'the check must have met kerbs');
  const { minX, maxX, minZ, maxZ } = OGEORI_CHAMSARI_BOX;
  for (const s of ALLEY_SITES) assert.ok(s.x < minX - 0.5 || s.x > maxX + 0.5 || s.z < minZ - 0.5 || s.z > maxZ + 0.5, s.id + ' stands in the entrance from 안암오거리');
});

test('6. at least 1.8 m stays free in front of everything: no road, wall, opening or stair', () => {
  assert.ok(MIN_PASSAGE_M >= 1.8);
  for (const s of ALLEY_SITES) {
    const ways = near(DRIVE, s);
    const stairs = near(STAIRS, s);
    const houses = housesNear(s);
    for (const [x, z] of wayOf(s)) {
      assert.ok(edge(ways, x, z) >= 0, 'the way in front of ' + s.id + ' runs over the road');
      assert.ok(edge(stairs, x, z) >= 0, 'the way in front of ' + s.id + ' meets a stair');
      for (const b of houses) assert.ok(toRing(x, z, b.ring) > 0, 'the way in front of ' + s.id + ' ends at a wall');
      for (const h of file.holes) assert.equal(inRing(x, z, h.ring), false, 'the way in front of ' + s.id + ' ends at ' + h.id);
    }
  }
});

test('7. no plan touches a terrain hole, a stair or water, and all stand on firm, gentle ground', () => {
  const wet = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
  assert.ok(wet.length >= 6 && file.holes.length >= 10);
  for (const s of ALLEY_SITES) {
    const stairs = near(STAIRS, s);
    for (const [x, z] of planOf(s)) {
      for (const h of file.holes) assert.ok(toRing(x, z, h.ring) >= MIN_HOLE_CLEARANCE_M, s.id + ' at ' + h.id);
      for (const a of wet) assert.ok(toRing(x, z, a.ring) >= MIN_WATER_CLEARANCE_M, s.id + ' at water');
      assert.ok(edge(stairs, x, z) >= MIN_STAIR_CLEARANCE_M, s.id + ' at a stair');
      assert.equal(onSteps(index(), x, z, 0.3), false, s.id);
      const g = world.ground(x, z);
      assert.ok(g && Number.isFinite(g.y), s.id + ' has no ground');
      assert.ok(!['water', 'indoor', 'stairs', 'grass', 'asphalt'].includes(g.surface), s.id + ' stands on ' + g.surface);
      assert.ok(g.normal.y >= 0.985, s.id + ' stands on a slope');
    }
  }
});

test('8. no campus entrance is blocked: beforeDoor() is false for every plan', () => {
  for (const s of ALLEY_SITES) for (const [x, z] of planOf(s)) assert.equal(beforeDoor(index(), x, z, 0.1), false, s.id + ' stands before a door');
});

test('9. no A-frame stands before the door, stairs or garage of a shop', () => {
  const ix = index();
  let doors = 0;
  for (const s of A_FRAME_SITES) {
    for (const f of ix.footprints.in(s.x - 3, s.z - 3, s.x + 3, s.z + 3)) {
      if (f.info.owner !== 'city' || f.info.kind === 'roof') continue;
      for (const w of planBuilding(ix, f).walls) for (const shop of fitShops(w.shops, w.f, w.f.length)) {
        if (shop.floor !== 0 || !shop.front) continue;
        let u = shop.u0;
        for (const b of shop.front.bays) {
          const [u0, u1] = [u, u + b.width];
          u = u1;
          if (b.kind !== 'door' && b.kind !== 'stairs' && b.kind !== 'garage') continue;
          doors++;
          for (const [x, z] of planOf(s)) {
            const along = (x - w.f.x) * w.f.rx + (z - w.f.z) * w.f.rz;
            const out = (x - w.f.x) * w.f.nx + (z - w.f.z) * w.f.nz;
            assert.ok(along < u0 - 0.2 || along > u1 + 0.2 || out < -0.5 || out > 2, s.id + ' stands before a ' + b.kind + ' of ' + shop.id);
          }
        }
      }
    }
  }
  assert.ok(doors >= 15, doors + ' doors compared');
});

test('10. bollards stand in straight rows of two or three beside a crossing or the mouth of a lane', () => {
  const rows = Map.groupBy(BOLLARD_SITES, (s) => s.row!);
  assert.equal(rows.size, 16);
  const crossings = file.points.filter((p) => p.kind === 'crossing').map((p) => p.p);
  const ends = new Map<string, { p: P2; arms: number }>();
  for (const r of file.roads) if (r.drive) r.pts.forEach((p, i) => { const e = ends.get(p.join()) ?? { p, arms: 0 }; e.arms += i === 0 || i === r.pts.length - 1 ? 1 : 2; ends.set(p.join(), e); });
  const mouths = [...ends.values()].filter((e) => e.arms >= 3).map((e) => e.p);
  for (const [id, row] of rows) {
    assert.ok(row.length === 2 || row.length === 3, id);
    assert.equal(new Set(row.map((s) => s.yaw)).size, 1, id + ' is not in line');
    row.slice(1).forEach((s, i) => {
      const a = row[i]!;
      assert.ok(Math.abs(Math.hypot(s.x - a.x, s.z - a.z) - BOLLARD_SPACING_M) < 0.02, id + ' is spaced unevenly');
      assert.ok(Math.abs((s.x - a.x) * Math.sin(a.yaw) + (s.z - a.z) * Math.cos(a.yaw)) < 0.01, id + ' leaves the kerb line');
    });
    const mid = row[1]!;
    const close = (list: readonly P2[]): boolean => list.some(([x, z]) => Math.hypot(x - mid.x, z - mid.z) < 11.5);
    // Crossings that road_craft adds lie at junctions as well.
    assert.ok(close(crossings) || close(mouths), id + ' guards nothing');
  }
});

test('11. the city draws nothing in these places: furniture, trees, lamps, signals, poles, beds and stops', () => {
  const ix = index();
  met = 0;
  const keys = new Set(ALLEY_SITES.flatMap((s) => [-6, 6].flatMap((a) => [-6, 6].map((b) => chunkOf(s.x + a, s.z + b)))));
  for (const key of keys) {
    for (const p of furnitureOf(ix, key)) {
      const [half, deep] = EXTENT[p.kind];
      for (let u = -half; u <= half + 1e-9; u += half / 4) for (const v of [-deep, 0, deep]) apart(p.kind, ...pointOf(p, u, v), 0.05);
    }
    for (const t of treesOf(ix, key)) apart('tree', t.x, t.z, 0.25);
    for (const q of shrubsOf(ix, key)) apart('shrub', q[0], q[2], 0.4);
    for (const q of signalsOf(ix, key)) apart('signal', q.x, q.z, 0.15);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.4) for (const w of [BED_GAP, BED_GAP + BED_DEPTH]) apart('bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, 0.05);
  }
  for (const p of campusLamps(ix)) apart('campus lamp', p.x, p.z, 0.15);
  for (const r of ix.data.roads) for (const p of polesOf(ix, r)) apart('pole', p.x, p.z, 0.2);
  for (const p of world.points) if (p.kind !== 'crossing') apart(p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' ? 1 : 0.2);
  assert.ok(met > 20, 'the check must have met something, not ' + met);
});

test('12. bollards, hydrants, signs, cones and shop clutter of world_impacts stay clear, and no two hydrants stand together', () => {
  const keep = [...life.STANDS, ...STATUES].map((q): P2 => [q.x, q.z]);
  const { props, trees } = planLayout(index(), keep);
  const radius: Readonly<Record<string, number>> = { table: 0.42, aBoard: 0.33, trashBin: 0.3, chair: 0.25, hydrant: 0.2, cone: 0.18 };
  met = 0;
  for (const p of props) apart(p.kind, p.x, p.z, radius[p.kind] ?? 0.12);
  for (const t of trees) apart('tree', t.x, t.z, 0.25);
  assert.ok(met > 30, 'the check must have met something');
  const others = props.filter((p) => p.kind === 'hydrant');
  assert.ok(others.length > 40);
  for (const s of HYDRANT_SITES) {
    for (const p of others) assert.ok(Math.hypot(p.x - s.x, p.z - s.z) > 15, s.id + ' stands beside another hydrant');
    for (const q of HYDRANT_SITES) assert.ok(q === s || Math.hypot(q.x - s.x, q.z - s.z) > 50, s.id + ' and ' + q.id);
  }
});

test('13. nothing of chamsari_life, anam_front_district or beophu_district comes close', () => {
  met = 0;
  const fill = (what: string, q: { x: number; z: number; turn: number }, x0: number, x1: number, z0: number, z1: number): void => {
    if (around(q.x, q.z).length === 0) return;
    const nu = Math.ceil((x1 - x0) / 0.15);
    const nv = Math.ceil((z1 - z0) / 0.15);
    for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) apart(what, ...pointOf({ x: q.x, z: q.z, yaw: q.turn }, x0 + ((x1 - x0) * i) / nu, z0 + ((z1 - z0) * k) / nv), 0);
  };
  for (const q of life.STANDS) { const [hx, hz] = life.sizeOf(q.model); fill(q.id, q, -hx, hx, -hz, hz); }
  for (const q of front.STANDS) {
    const k = front.KINDS[q.model];
    if (k.mount !== 'ground' && q.lift + k.min[1] > 2.2) continue;
    fill(q.id, q, k.min[0], k.max[0], k.min[2], k.max[2]);
  }
  for (const q of beophu.STANDS) {
    if (q.up !== undefined && q.up > 2.2) continue;
    const [a, b, c, d] = beophu.boxOf(q);
    fill(q.id, q, a, b, c, d);
  }
  assert.ok(met > 0, 'the check must have met something');
});

test('14. no triangle that the neighbouring modules draw near the ground comes close', async () => {
  const modules: readonly (readonly [string, ModuleFactory])[] = [
    ['anam_signage_craft', anamSignageCraft], ['science_beophu_craft', scienceBeophuCraft], ['campus_terraces', campusTerraces], ['campus_boards', campusBoards], ['campus_monuments', campusMonuments],
    ['world_interactions', worldInteractions], ['landmark_craft', landmarkCraft], ['campus_flora', campusFlora], ['campus_arch_detail', campusArchDetail], ['road_craft', roadCraft], ['campus_sports', campusSports], ['anam_food_stalls', anamFoodStalls],
  ];
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const;
  const m = new Matrix4();
  for (const [name, create] of modules) {
    const h = harness(Number.NaN, Number.NaN);
    const mod: GameModule = create(h.services);
    await mod.init();
    h.scene.updateMatrixWorld(true);
    let triangles = 0;
    h.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry;
      const at = g.getAttribute('position');
      const list = g.index;
      // Culling must not hide anything from this test.
      const many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld);
        else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
          corners.forEach((v, j) => v.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          triangles++;
          const [a, b, c] = corners;
          if (around(a.x, a.z).length + around(b.x, b.z).length + around(c.x, c.z).length === 0) continue;
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.12));
          for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
            const w = n - u - v;
            const x = (a.x * u + b.x * v + c.x * w) / n;
            const z = (a.z * u + b.z * v + c.z * w) / n;
            const up = (a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z);
            // Paint on the road and signs above people's heads are in nobody's way.
            if (up > 0.2 && up < 2.2) apart(o.name + ' of ' + name, x, z, 0);
          }
        }
      }
    });
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose();
  }
});

test('15. places that answer E and the bus stops of campus_transit stay free', () => {
  const spots = allInteractionPoints();
  assert.ok(spots.length > 50);
  for (const s of ALLEY_SITES) {
    for (const p of spots) assert.ok(toPlan(s, p.at[0], p.at[1]) >= MIN_SPOT_CLEARANCE_M, s.id + ' crowds ' + p.id);
    for (const l of LINES) for (const p of l.stops) assert.ok(toPlan(s, p.at[0], p.at[1]) >= 3, s.id + ' stands at the stop ' + p.name);
  }
});

test('16. things of this module leave each other room', () => {
  for (const a of ALLEY_SITES) for (const b of ALLEY_SITES) {
    if (a === b || Math.hypot(a.x - b.x, a.z - b.z) > 6 || (a.row !== undefined && a.row === b.row)) continue;
    for (const [x, z] of planOf(b)) {
      assert.ok(toPlan(a, x, z) >= 1, a.id + ' and ' + b.id);
      assert.ok(toWay(a, x, z) > 0, b.id + ' narrows the way in front of ' + a.id);
    }
  }
});

test('17. the lift is that of the drawn pavement, and nothing floats or is buried', () => {
  const ix = index();
  const p = new Vector3();
  let raised = 0;
  for (const s of ALLEY_SITES) {
    assert.ok(s.lift >= 0 && s.lift <= 0.131, s.id);
    if (s.lift > 0.1) raised++;
    // Without the survey the city does not know the raised pavement of 참살이길.
    if (s.lift > 0.1 && (surveyed || s.street !== undefined && s.street !== '고려대로24길')) assert.ok(ix.onSidewalk(s.x, s.z), s.id + ' would float');
  }
  assert.ok(raised > 20);
  const lowest = new Map(KINDS.map((k) => {
    const at = BUILDERS[k]().getAttribute('position');
    const all = Array.from({ length: at.count }, (_, i) => new Vector3().fromBufferAttribute(at, i));
    return [k, all.filter((v) => v.y < -(k === 'a_frame' ? FOOT_M : SKIRT_M) + 0.008)] as const;
  }));
  for (const { site, matrix } of placeSites(world)) {
    const feet = lowest.get(site.kind)!;
    assert.ok(feet.length >= 4, site.kind);
    for (const v of feet) {
      p.copy(v).applyMatrix4(matrix);
      const up = p.y - site.lift - world.ground(p.x, p.z)!.y;
      if (site.kind === 'a_frame') assert.ok(Math.abs(up + FOOT_M) < 0.03, site.id + ' has a foot at ' + up.toFixed(3));
      else assert.ok(up < -0.12 && up > -SKIRT_M - 0.12, site.id + ' ends ' + up.toFixed(3) + ' m from the ground');
    }
    assert.deepEqual(matrix.elements.slice(4, 7), [0, 1, 0], site.id + ' leans');
  }
});

test('18. shapes are finite, fill their plans, have outward faces and are light', () => {
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (const kind of KINDS) {
    const g = BUILDERS[kind]();
    const e = EXTENTS[kind];
    for (const [name, at] of Object.entries(g.attributes)) for (const v of at.array) assert.ok(Number.isFinite(v), kind + '.' + name);
    const box = g.boundingBox!;
    assert.ok(box.max.x <= e.halfW + 1e-4 && box.min.x >= -e.halfW - 1e-4 && box.max.x > e.halfW - 0.02, kind + ' width ' + box.max.x);
    assert.ok(box.max.z <= e.halfD + 1e-4 && box.min.z >= -e.halfD - 1e-4 && -box.min.z > e.halfD - 0.02, kind + ' depth ' + box.min.z + ' ' + box.max.z);
    assert.ok(Math.abs(box.max.y - e.height) < 0.02, kind + ' height ' + box.max.y);
    assert.ok(g.index!.count / 3 <= 1100, kind + ' has ' + g.index!.count / 3 + ' triangles');
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    for (let i = 0; i < g.index!.count; i += 3) {
      const [p, q, r] = [g.index!.getX(i), g.index!.getX(i + 1), g.index!.getX(i + 2)];
      a.fromBufferAttribute(pos, p);
      b.fromBufferAttribute(pos, q).sub(a);
      c.fromBufferAttribute(pos, r).sub(a);
      b.cross(c);
      a.fromBufferAttribute(nor, p).add(c.fromBufferAttribute(nor, q)).add(c.fromBufferAttribute(nor, r));
      assert.ok(b.length() > 1e-10, kind + ' triangle ' + i / 3 + ' has no area');
      assert.ok(b.dot(a) > 0, kind + ' triangle ' + i / 3 + ' looks inwards');
    }
    g.dispose();
  }
});

test('19. the hydrant is red with brass caps, the bollard carries reflective bands, both leaves of a board carry the poster', () => {
  const count = (g: BufferGeometry, f: (r: number, gr: number, b: number, metal: number, ink: number) => boolean): number => {
    const [paint, map] = [g.getAttribute('aPaint'), g.getAttribute('aMap')];
    let n = 0;
    for (let i = 0; i < paint.count; i++) if (f(paint.getX(i), paint.getY(i), paint.getZ(i), map.getZ(i), map.getW(i))) n++;
    return n;
  };
  assert.ok(count(buildHydrant(), (r, g, b) => r > 0.25 && g < 0.03 && b < 0.03) > 150, 'red paint');
  assert.ok(count(buildHydrant(), (r, g, b, metal) => metal > 0.8 && r > g && g > b * 2) > 60, 'brass');
  assert.ok(count(buildBollard(), (_r, _g, _b, _m, ink) => ink === INK.band) >= 60, 'tape');
  assert.ok(count(buildBollard(), (_r, _g, _b, metal) => metal > 0.7) >= 60, 'stainless steel');
  assert.equal(count(buildAFrame(), (_r, _g, _b, _m, ink) => ink === INK.poster), 8, 'two printed leaves');
});

test('20. the budget holds: at most six draw calls, no light, no shadow, no collider, one material, no file', async () => {
  const h = harness();
  const mod = await started(h);
  const s = mod.system!.stats();
  assert.equal(MAX_DRAW_CALLS, 6);
  assert.equal(s.drawCalls, 4);
  assert.deepEqual([s.pointLightCount, s.colliderCount, s.instances], [0, 0, 92]);
  const materials = new Set<unknown>();
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.ok(!(o as { isLight?: boolean }).isLight, o.name);
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.ok(o instanceof InstancedMesh, o.name);
    assert.deepEqual([o.castShadow, o.receiveShadow], [false, true], o.name);
    materials.add(o.material);
    assert.ok(Object.keys(o.geometry.attributes).length + 1 <= 8, o.name + ' needs more vertex buffers than WebGPU guarantees');
  });
  assert.equal(meshes, s.drawCalls);
  assert.equal(materials.size, 1);
  for (let i = 0; i < 5; i++) mod.frame!.stream!(FRAME);
  mod.reset!(1);
  assert.deepEqual(h.physicsCalls, []);
  for (const q of ALLEY_SITES) {
    h.camera.position.set(q.x, 3, q.z);
    mod.frame!.stream!(FRAME);
    assert.ok(mod.system!.stats().visibleTriangles <= 25_000, q.id);
  }
  mod.dispose();
  for (const f of readdirSync(new URL('src/places/anam_alley_craft/', ROOT))) {
    assert.ok(!/\.(glb|gltf|png|jpe?g|webp|ktx2|hdr)\b|https?:|assets\.load|fetch\(|PointLight\(/.test(text('src/places/anam_alley_craft/' + f)), f);
  }
});

test('21. culling keeps exactly what lies within 115 m on the ground plane, with its own poster and colour', async () => {
  assert.equal(CULL_DISTANCE_M, 115);
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const m = new Matrix4();
  const p = new Vector3();
  for (const [x, z] of [[-412, 330], [-420, 220], [-300, 400], [190, -470], [-420, 640]] as const) {
    // Height does not count.
    h.camera.position.set(x, 400, z);
    mod.frame!.stream!(FRAME);
    const want = ALLEY_SITES.filter((q) => Math.hypot(q.x - x, q.z - z) <= CULL_DISTANCE_M);
    assert.ok(want.length >= 5, want.length + ' at ' + x + ', ' + z);
    assert.deepEqual(new Set(sys.visibleSites()), new Set(want));
    assert.equal(sys.stats().visibleInstances, want.length);
    for (const mesh of sys.meshes) {
      const list = want.filter((q) => mesh.name === MODULE_NAME + '.' + q.kind);
      assert.equal(mesh.count, list.length);
      assert.equal(mesh.visible, list.length > 0);
      const at = mesh.geometry.getAttribute('position');
      const shift = mesh.geometry.getAttribute('aPoster');
      list.forEach((q, i) => {
        mesh.getMatrixAt(i, m);
        assert.ok(Math.abs(m.elements[12]! - q.x) < 1e-3 && Math.abs(m.elements[14]! - q.z) < 1e-3, q.id);
        const [u, v] = q.kind === 'a_frame' ? posterShift(q.variant) : [0, 0];
        assert.ok(Math.abs(shift.getX(i) - u) < 1e-6 && Math.abs(shift.getY(i) - v) < 1e-6, q.id + ' shows another poster');
        for (let k = 0; k < at.count; k += 5) assert.ok(mesh.boundingSphere!.distanceToPoint(p.fromBufferAttribute(at, k).applyMatrix4(m)) <= 0.01, q.id + ' leaves the bounds');
      });
    }
  }
  h.camera.position.set(700, 5, 700);
  mod.frame!.stream!(FRAME);
  assert.deepEqual([sys.stats().visibleDrawCalls, sys.stats().visibleInstances], [0, 0]);
  h.camera.position.set(-412, 5, 330);
  mod.frame!.stream!(FRAME);
  assert.ok(sys.stats().visibleInstances > 10, 'things must come back');
  mod.dispose();
});

test('22. update() writes buffers only when the near set changes and creates no objects', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const versions = (): number[] => sys.meshes.map((q) => q.instanceMatrix.version);
  const before = versions();
  for (let i = 0; i < 100; i++) { h.camera.position.x += 0.0005; sys.update(); }
  assert.deepEqual(versions(), before);
  // Walking through the whole quarter, buffers and bounds included.
  const arrays = sys.meshes.map((q) => q.instanceMatrix.array);
  const walk = (n: number): void => { for (let i = 0; i < n; i++) { h.camera.position.set(-420 + (i % 160), 5, 200 + (i % 500)); sys.update(); } };
  walk(20_000);
  const { setFlagsFromString } = await import('node:v8');
  const { runInNewContext } = await import('node:vm');
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  collect();
  const start = process.memoryUsage().heapUsed;
  walk(20_000);
  const grown = process.memoryUsage().heapUsed - start;
  // One small object in every call would be more than 300 kB.
  assert.ok(grown < 250_000, grown + ' bytes in 20 000 calls');
  sys.meshes.forEach((q, i) => assert.equal(q.instanceMatrix.array, arrays[i]));
  assert.notDeepEqual(versions(), before);
  mod.dispose();
});

test('23. tape and posters show softly from night = 0.15 on, and rain is followed', async () => {
  assert.equal(GLOW_FROM, 0.15);
  for (const night of [0, 0.1, 0.15]) assert.equal(glowOf(night), 0);
  let last = 0;
  for (let night = 0.16; night <= 1; night += 0.01) {
    const g = glowOf(night);
    assert.ok(g > 0 && g >= last && g - last < 0.05, 'jump at ' + night.toFixed(2));
    last = g;
  }
  assert.deepEqual([glowOf(GLOW_FULL), glowOf(9), glowOf(Number.NaN), glowOf(undefined)], [1, 1, 0, 0]);
  assert.ok(POSTER_GLOW > 0 && POSTER_GLOW <= 0.25 && BAND_GLOW > 0 && BAND_GLOW <= 0.35, 'a hint, no lamp');
  const h = harness();
  const mod = await started(h);
  assert.ok(mod.system!.material.emissiveNode && mod.system!.material.colorNode);
  h.environment.night = 1;
  h.environment.wetness = 0.4;
  mod.frame!.stream!(FRAME);
  assert.deepEqual([mod.system!.stats().glow, mod.system!.stats().wetness], [1, 0.4]);
  h.environment.night = Number.NaN;
  h.environment.wetness = Infinity;
  mod.frame!.stream!(FRAME);
  assert.deepEqual([mod.system!.stats().glow, mod.system!.stats().wetness], [0, 0]);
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
  const site = A_FRAME_SITES[0]!;
  assert.equal(placeSites(world, [{ ...site, x: Number.NaN }, { ...site, z: Infinity }, { ...site, yaw: Number.NaN }, { ...site, lift: Number.NaN }, site]).length, 1);
  const none: WorldQuery = { ...world, ground: () => null };
  const scene = new Scene();
  const empty = new AnamAlleySystem({ scene, world: none });
  assert.deepEqual([empty.stats().instances, empty.stats().drawCalls], [0, 0]);
  empty.update();
  empty.dispose();
  assert.equal(scene.children.length, 0);
  for (const q of placeSites(world)) assert.ok(q.matrix.elements.every(Number.isFinite), q.site.id);
});

test('25. reset() may be repeated and leaves the state of a fresh start', async () => {
  const h = harness();
  const mod = await started(h);
  const fresh = mod.system!.stats();
  h.camera.position.set(190, 5, -470);
  h.environment.night = 1;
  mod.frame!.stream!(FRAME);
  assert.notDeepEqual(mod.system!.stats(), fresh);
  h.camera.position.set(-412, 20, 330);
  h.environment.night = 0;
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
  const resources = [...sys.meshes, ...sys.meshes.map((q) => q.geometry), sys.material, sys.atlas];
  assert.equal(new Set(resources).size, 4 + 4 + 1 + 1);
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

test('27. one 1024 x 1024 canvas is painted with all Korean lettering, its cells apart', async () => {
  const canvases: { w: number; h: number; texts: string[] }[] = [];
  class FakeCanvas {
    width: number;
    height: number;
    readonly log: { w: number; h: number; texts: string[] };
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
      this.log = { w, h, texts: [] };
      canvases.push(this.log);
    }
    getContext(): unknown {
      const { texts } = this.log;
      return new Proxy({}, { get: (_t, k) => (k === 'fillText' ? (t: string, x: number, y: number) => { assert.ok(x >= 0 && x <= ATLAS_SIZE && y >= 0 && y <= ATLAS_SIZE, t); texts.push(t); } : () => undefined), set: () => true });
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
  assert.deepEqual(canvases.map((c) => [c.w, c.h]), [[1024, 1024]]);
  const { texts } = canvases[0]!;
  assert.equal(POSTERS.length, 12);
  for (const p of POSTERS) for (const t of [...p.title, p.top, p.foot, ...p.rows.flat()]) assert.ok(texts.includes(t), t);
  for (const t of [...WARNING_TEXT, ...PLATE_TEXT, ...HYDRANT_TEXT]) assert.ok(texts.includes(t), t);
  const all = POSTERS.map((p) => p.title.join(' ')).join('|');
  for (const word of ['아메리카노 2,000원', '제육덮밥 김치찌개', '돈까스 우동', '24시 스터디카페', '흑백복사 30원', '생맥주 치킨', '수제버거', '김밥 떡볶이', '안암 베이커리', '코인 노래방', '고대 기념품', '원룸 하숙 안내']) assert.ok(all.includes(word), word);
  const cells = [...POSTERS.map((_, i) => posterCell(i)), ...Object.values(CELLS)];
  cells.forEach((q, i) => {
    assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= ATLAS_SIZE && q.y + q.h <= ATLAS_SIZE);
    for (const r of cells.slice(i + 1)) assert.ok(q.x + q.w <= r.x || r.x + r.w <= q.x || q.y + q.h <= r.y || r.y + r.h <= q.y);
  });
});

test('28. parked taxis and scooters, food stalls with their guests and speed cameras stay clear', () => {
  const fill = (what: string, q: { x: number; z: number; yaw: number }, halfW: number, halfD: number): void => {
    const [nu, nv] = [Math.ceil(halfW / 0.1), Math.ceil(halfD / 0.1)];
    for (let i = -nu; i <= nu; i++) for (let k = -nv; k <= nv; k++) apart(what, ...pointOf(q, (halfW * i) / nu, (halfD * k) / nv), 0, 0.3);
  };
  assert.ok(FLEET_SITES.length >= 11 && STALL_SITES.length >= 5 && SPEED_TRAPS.length >= 6);
  for (const q of FLEET_SITES) fill(q.id, q, VEHICLES[q.kind].width / 2, VEHICLES[q.kind].length / 2);
  for (const q of STALL_SITES) {
    fill(q.id, q, q.halfW, q.halfD);
    for (const s of ALLEY_SITES) assert.ok(toPlan(s, q.x, q.z) > EAT_RADIUS_M, s.id + ' crowds the guests of ' + q.id);
  }
  for (const q of SPEED_TRAPS) apart('speed camera ' + q.id, q.pole[0], q.pole[1], 0.3);
  // The nearest of them has to be close enough that the check says something.
  const least = Math.min(...FLEET_SITES.flatMap((q) => ALLEY_SITES.map((s) => toPlan(s, q.x, q.z))));
  assert.ok(least < 12, least.toFixed(1) + ' m to the nearest vehicle');
});

test('29. the wiring adds one import and one entry between skylineCraft and campusTransit, away from the orders that other tests pin', () => {
  const importLine = "import { createModule as anamAlleyCraft } from '../places/anam_alley_craft/module.ts';";
  const order = 'skylineCraft, anamAlleyCraft, campusTransit,';
  const mods = text('src/app/modules.ts');
  const patch = new URL('patches/w15_anam_alley_craft_wiring.patch', ROOT);
  if (mods.includes('anamAlleyCraft')) {
    assert.ok(mods.includes(importLine));
    assert.match(mods, /skylineCraft,(?: \w+,)* anamAlleyCraft,(?: \w+,)* campusTransit,/);
  } else assert.ok(existsSync(patch), 'the module is neither wired nor is there a patch for it');
  if (!existsSync(patch)) return;
  const lines = readFileSync(patch, 'utf8').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++'));
  const removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('---'));
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], '+' + importLine);
  assert.ok(added[1]!.includes(order));
  assert.equal(added[1]!.slice(1).replace('anamAlleyCraft, ', ''), removed[0]!.slice(1));
});
