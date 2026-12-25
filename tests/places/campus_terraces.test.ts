/** GameModule campus_terraces against the real map, the modules around it and the furniture of the city generator. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { BED_DEPTH, BED_GAP, bedsOf, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import type { Surface, WorldQuery } from '../../src/contracts/world.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { SPORT_SPOTS, SPRINT } from '../../src/gameplay/campus_sports/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createModule as campusBoards } from '../../src/places/campus_boards/module.ts';
import { BOARD_SITES, READ_RADIUS_M } from '../../src/places/campus_boards/sites.ts';
import { CHEER_SPOT, CHEER_STAGE, GARLAND_SPANS } from '../../src/places/campus_festival/sites.ts';
import { createModule as campusFestival } from '../../src/places/campus_festival/module.ts';
import { createModule as campusFlora } from '../../src/places/campus_flora/module.ts';
import { FLORA_SITES } from '../../src/places/campus_flora/sites.ts';
import { createModule as campusMonuments } from '../../src/places/campus_monuments/module.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import {
  ATLAS_H,
  ATLAS_W,
  BICYCLE_HALF_M,
  BICYCLE_TEXT,
  BIN_LABELS,
  CELLS,
  CRIMSON,
  CULL_DISTANCE_M,
  EXTENTS,
  GLOW_DAY,
  GLOW_NIGHT,
  HEADER_TEXT,
  IVORY,
  MAX_BED_ERROR_M,
  MAX_DRAW_CALLS,
  MAX_SLOPE,
  MIN_BUILDING_CLEARANCE_M,
  MIN_CITY_PROP_CLEARANCE_M,
  MIN_HOLE_CLEARANCE_M,
  MIN_MODULE_CLEARANCE_M,
  MIN_PATH_CLEARANCE_M,
  MIN_ROAD_CLEARANCE_M,
  MIN_SPOT_CLEARANCE_M,
  MIN_STAIR_CLEARANCE_M,
  MIN_WATER_CLEARANCE_M,
  MODULE_NAME,
  PAD_M,
  PARASOL_EDGE_M,
  PERGOLA_HEAD_M,
  PERGOLA_SITES,
  RACK_SITES,
  RACK_SLOTS,
  RECYCLING_SITES,
  SKIRT_M,
  TABLE_SITES,
  TERRACE_SITES,
  CampusTerracesSystem,
  bicyclesOf,
  buildBicycle,
  buildPergola,
  buildRack,
  buildRecycling,
  buildStudyTable,
  createCampusTerraces,
  createModule,
  fitBed,
  placeProps,
  pointOf,
  tintsOf,
} from '../../src/places/campus_terraces/index.ts';
import type { CampusTerracesModule, P2, TerraceSite, TerraceZone } from '../../src/places/campus_terraces/index.ts';
import { OGEORI_CHAMSARI_BOX, WorldClearanceIndex } from '../../src/places/landmark_craft/clearance.ts';
import { createModule as landmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createModule as scienceBeophuCraft } from '../../src/places/science_beophu_craft/module.ts';
import { CRAFT_SITES } from '../../src/places/science_beophu_craft/sites.ts';
import { createModule as waterCraft } from '../../src/places/water_craft/module.ts';
import { createWorld } from '../../src/world/world.ts';
import { file, navBuffer, world } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const index = new WorldClearanceIndex(world);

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
function segmentDistance(x: number, z: number, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const q = dx * dx + dz * dz;
  const t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / q)) : 0;
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}
/** 0 inside the ring. */
const ringDistance = (x: number, z: number, ring: readonly P2[]): number =>
  inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity);

/** Grid over the whole plan, at most 0.2 m apart, edges included. */
function plan(s: TerraceSite): P2[] {
  const { halfW, halfD } = EXTENTS[s.kind];
  const nu = Math.ceil((2 * halfW) / 0.2);
  const nv = Math.ceil((2 * halfD) / 0.2);
  const out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(pointOf(s, halfW * ((2 * i) / nu - 1), halfD * ((2 * k) / nv - 1)));
  return out;
}
const PLANS = new Map(TERRACE_SITES.map((s) => [s.id, plan(s)]));
const planOf = (s: TerraceSite): readonly P2[] => PLANS.get(s.id)!;
/** Distance from a point to the plan of a prop; 0 inside. */
function toPlan(s: TerraceSite, x: number, z: number): number {
  const { halfW, halfD } = EXTENTS[s.kind];
  const [sin, cos] = [Math.sin(s.yaw), Math.cos(s.yaw)];
  const [dx, dz] = [x - s.x, z - s.z];
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - halfW), Math.max(0, Math.abs(dx * sin + dz * cos) - halfD));
}
/** Least distance between the plan and the edge of any of these ways. */
function wayDistance(s: TerraceSite, ways: readonly { a: P2; b: P2; half: number }[]): number {
  let least = Infinity;
  for (const w of ways) {
    if (segmentDistance(s.x, s.z, w.a, w.b) > w.half + 12) continue;
    for (const [x, z] of planOf(s)) least = Math.min(least, segmentDistance(x, z, w.a, w.b) - w.half);
  }
  return least;
}
const waysOf = (list: typeof file.roads): { a: P2; b: P2; half: number }[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const DRIVE = waysOf(file.roads.filter((r) => r.drive));
const FOOT = waysOf(file.roads.filter((r) => !r.drive && !r.tunnel));
const STAIRS = waysOf(file.roads.filter((r) => r.kind === 'steps'));

// ---- a scene without a browser

interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: Record<string, unknown>; readonly physicsCalls: string[] }
function harness(x = -20, z = -245): Harness {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 2000);
  camera.position.set(x, 20, z);
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0 };
  const physicsCalls: string[] = [];
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} };
  const quiet = new Proxy({}, { get: () => () => () => undefined });
  const save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const services = { world, scene, camera, environment, physics, assets, save, events: quiet, input: quiet, hud: {}, random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, physicsCalls };
}
async function started(h: Harness): Promise<CampusTerracesModule> {
  const mod = createCampusTerraces(h.services);
  await mod.init();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };

/** Props by the 8 m squares their surroundings reach, so that a corner is compared with its neighbours only. */
const SQUARES = new Map<string, TerraceSite[]>();
for (const s of TERRACE_SITES) {
  for (let i = Math.floor((s.x - 6) / 8); i <= Math.floor((s.x + 6) / 8); i++) {
    for (let k = Math.floor((s.z - 6) / 8); k <= Math.floor((s.z + 6) / 8); k++) SQUARES.set(i + ',' + k, [...(SQUARES.get(i + ',' + k) ?? []), s]);
  }
}
const around = (x: number, z: number): readonly TerraceSite[] => SQUARES.get(Math.floor(x / 8) + ',' + Math.floor(z / 8)) ?? [];

test('1. campus_terraces starts as an independent module and init() is idempotent', async () => {
  const h = harness();
  const mod = createModule(h.services) as CampusTerracesModule;
  assert.equal(mod.name, 'campus_terraces');
  assert.equal(MODULE_NAME, mod.name);
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
  const own = mod.system!.placements.filter((p) => p.layer !== 'bicycle');
  assert.equal(own.length, TERRACE_SITES.length, 'every site finds its ground');
  mod.dispose();
});

test('2. the catalogue holds the requested number of props in every requested part of the campus', () => {
  assert.equal(new Set(TERRACE_SITES.map((s) => s.id)).size, TERRACE_SITES.length);
  const between = (list: readonly TerraceSite[], lo: number, hi: number): void => assert.ok(list.length >= lo && list.length <= hi, list[0]!.kind + ' ' + list.length);
  between(TABLE_SITES, 12, 16);
  between(RACK_SITES, 14, 18);
  between(RECYCLING_SITES, 12, 16);
  between(PERGOLA_SITES, 3, 4);
  const covers = (list: readonly TerraceSite[], zones: readonly TerraceZone[]): void => { for (const z of zones) assert.ok(list.some((s) => s.zone === z), list[0]!.kind + ' misses ' + z); };
  covers(TABLE_SITES, ['central_library', 'sk_future', 'centennial', 'minju', 'business', 'hana_square']);
  covers(RACK_SITES, ['main_gate', 'central_library', 'dormitory', 'aegineung', 'science', 'beophu']);
  covers(RECYCLING_SITES, ['central_plaza', 'minju', 'central_library', 'sk_future', 'business', 'centennial', 'hana_square', 'science']);
});

test('3. every prop stands near the place it is named after', () => {
  const ring = (id: string): readonly P2[] => file.buildings.find((b) => b.id === id)!.ring;
  const hole = (id: string): readonly P2[] => file.holes.find((q) => q.id === id)!.ring;
  const near: Readonly<Record<TerraceZone, readonly (readonly P2[])[]>> = {
    central_library: [ring('469055517'), ring('337127951')],
    sk_future: [ring('744727180')],
    centennial: [ring('435326229')],
    minju: [[[-95, 105]]],
    business: [ring('448208838'), ring('469055518'), ring('6913139')],
    hana_square: [hole('hana_west'), hole('hana_east'), hole('science_library')],
    main_gate: [ring('944932586')],
    dormitory: ['448714509', '448714510', '448714512', '448714514', '448714515', '448715680', '744727181'].map(ring),
    aegineung: [file.areas.find((a) => a.name === '애기능동산')!.ring],
    science: [...['26628705', '26628706', '448707045', '26628702'].map(ring), hole('science_valley'), hole('science_garden')],
    beophu: [ring('337127949'), ring('337127950'), ring('471318176')],
    central_plaza: [hole('central_plaza')],
    humanities: [ring('469055520'), ring('1460707417')],
  };
  for (const s of TERRACE_SITES) {
    const d = Math.min(...near[s.zone].map((r) => ringDistance(s.x, s.z, r)));
    assert.ok(d <= 60, s.id + ' is ' + d.toFixed(0) + ' m from ' + s.zone);
    assert.ok(index.onCampus(s.x, s.z), s.id + ' is off the campus');
  }
});

test('4. no plan enters or comes close to a building outline of world.json', () => {
  let least = Infinity;
  for (const s of TERRACE_SITES) {
    for (const [x, z] of planOf(s)) assert.equal(world.buildingAt(x, z), null, s.id + ' stands in a building');
    for (const b of file.buildings) {
      if (Math.abs(b.ring[0]![0] - s.x) > 200 || Math.abs(b.ring[0]![1] - s.z) > 200) continue;
      for (const [x, z] of planOf(s)) {
        const d = ringDistance(x, z, b.ring);
        least = Math.min(least, d);
        assert.ok(d >= MIN_BUILDING_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + (b.name ?? b.id));
      }
    }
  }
  assert.ok(least < 5, 'the check must have met walls');
});

test('5. every plan keeps 1.5 m from the kerb of every drivable road, by centre line and width', () => {
  assert.ok(MIN_ROAD_CLEARANCE_M >= 1.5);
  let least = Infinity;
  for (const s of TERRACE_SITES) {
    const d = wayDistance(s, DRIVE);
    least = Math.min(least, d);
    assert.ok(d >= MIN_ROAD_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from the roadway');
    const { halfW, halfD } = EXTENTS[s.kind];
    assert.ok(index.boxRoadEdgeDistance(s.x, s.z, halfW, halfD, s.yaw) >= MIN_ROAD_CLEARANCE_M, s.id);
    for (const [x, z] of planOf(s)) assert.ok(!(x > OGEORI_CHAMSARI_BOX.minX && x < OGEORI_CHAMSARI_BOX.maxX && z > OGEORI_CHAMSARI_BOX.minZ && z < OGEORI_CHAMSARI_BOX.maxZ), s.id);
  }
  assert.ok(least < 6, 'the check must have met roads');
});

test('6. props stand beside the walkways, never on them, and stairs stay free', () => {
  for (const s of TERRACE_SITES) {
    const d = wayDistance(s, FOOT);
    assert.ok(d >= MIN_PATH_CLEARANCE_M, s.id + ' reaches into a footpath (' + d.toFixed(2) + ' m)');
    assert.ok(d <= (s.kind === 'bicycle_rack' ? 2.5 : 4), s.id + ' is ' + d.toFixed(2) + ' m away from the next footpath');
    assert.ok(wayDistance(s, STAIRS) >= MIN_STAIR_CLEARANCE_M, s.id + ' stands at a stair');
  }
});

test('7. no plan touches a terrain hole, water, a sports ground or a car park', () => {
  const wet = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
  const taken = file.areas.filter((a) => ['pitch', 'track', 'parking', 'parking_space', 'bleachers', 'construction', 'sand', 'fitness_station'].includes(a.kind));
  assert.ok(wet.length >= 6 && file.holes.length >= 10 && taken.length > 40);
  for (const s of TERRACE_SITES) {
    for (const [x, z] of planOf(s)) {
      for (const q of file.holes) assert.ok(ringDistance(x, z, q.ring) >= MIN_HOLE_CLEARANCE_M, s.id + ' at hole ' + q.id);
      for (const a of wet) assert.ok(ringDistance(x, z, a.ring) >= MIN_WATER_CLEARANCE_M, s.id + ' at water ' + (a.name ?? a.id));
      for (const a of taken) assert.equal(inRing(x, z, a.ring), false, s.id + ' stands in ' + a.kind + ' ' + (a.name ?? a.id));
      const g = world.ground(x, z);
      assert.ok(g && Number.isFinite(g.y), s.id + ' has no ground');
      assert.ok(!['water', 'indoor', 'stairs', 'asphalt'].includes(g.surface), s.id + ' stands on ' + g.surface);
    }
  }
});

test('8. every prop lies flush: no pad floats, none is buried, tyres touch the ground and posts stay upright', () => {
  const p = new Vector3();
  const lowestOf = new Map<string, Vector3[]>();
  for (const [name, build] of [['study_table', buildStudyTable], ['bicycle_rack', buildRack], ['recycling', buildRecycling], ['pergola', buildPergola], ['bicycle', buildBicycle]] as const) {
    const at = build().getAttribute('position');
    const all = Array.from({ length: at.count }, (_, i) => new Vector3().fromBufferAttribute(at, i));
    // Lower edge of pads and rails, or of the two tyres.
    lowestOf.set(name, all.filter((v) => (name === 'bicycle' ? v.y < 0.0025 : v.y < -SKIRT_M + 1e-4)));
    lowestOf.set(name + ' top', name === 'bicycle' ? [] : all.filter((v) => Math.abs(v.y - (name === 'bicycle_rack' ? 0.03 : PAD_M)) < 1e-4));
  }
  const placed = placeProps(world);
  assert.equal(placed.filter((q) => q.layer !== 'bicycle').length, TERRACE_SITES.length);
  for (const q of placed) {
    assert.ok(q.bed.error <= MAX_BED_ERROR_M, q.site.id + ' lies ' + q.bed.error.toFixed(3) + ' m off the ground');
    assert.ok(Math.hypot(q.bed.slopeU, q.bed.slopeV) <= MAX_SLOPE, q.site.id + ' stands on a slope');
    const feet = lowestOf.get(q.layer)!;
    assert.ok(feet.length >= 4, q.layer);
    for (const v of feet) {
      p.copy(v).applyMatrix4(q.matrix);
      const over = p.y - world.ground(p.x, p.z)!.y;
      if (q.layer === 'bicycle') assert.ok(Math.abs(over) <= 0.045, q.site.id + ' bicycle stands ' + over.toFixed(3) + ' m off the ground');
      else assert.ok(over <= -0.1 && over >= -0.25, q.site.id + ' skirt ends ' + over.toFixed(3) + ' m from the ground');
    }
    for (const v of lowestOf.get(q.layer + ' top')!) {
      p.copy(v).applyMatrix4(q.matrix);
      const over = p.y - world.ground(p.x, p.z)!.y;
      assert.ok(over >= 0 && over <= 0.08, q.site.id + ' pad shows ' + over.toFixed(3) + ' m');
    }
    if (q.layer === 'bicycle') continue;
    const e = q.matrix.elements;
    assert.deepEqual([e[4], e[5], e[6]], [0, 1, 0], q.site.id + ' leans');
    assert.ok(Math.abs(e[12]! - q.site.x) < 1e-9 && Math.abs(e[14]! - q.site.z) < 1e-9);
  }
});

test('9. nothing that campus_flora, campus_monuments, landmark_craft, campus_festival, science_beophu_craft, campus_boards and water_craft draw comes close', async () => {
  const modules: readonly (readonly [string, ModuleFactory])[] = [
    ['campus_flora', campusFlora], ['campus_monuments', campusMonuments], ['landmark_craft', landmarkCraft], ['campus_festival', campusFestival], ['science_beophu_craft', scienceBeophuCraft],
    ['campus_boards', campusBoards], ['water_craft', waterCraft],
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
          const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.25));
          for (let u = 0; u <= n; u++) {
            for (let v = 0; v <= n - u; v++) {
              const w = n - u - v;
              const x = (a.x * u + b.x * v + c.x * w) / n;
              const z = (a.z * u + b.z * v + c.z * w) / n;
              const over = (a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z);
              if (over > 3) continue;
              for (const s of around(x, z)) assert.ok(toPlan(s, x, z) >= MIN_MODULE_CLEARANCE_M, s.id + ' and ' + o.name + ' of ' + name);
            }
          }
        }
      }
    });
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose();
  }
});

test('10. the listed places of the neighbouring modules stay free', () => {
  const lists: Readonly<Record<string, readonly { id: string; x: number; z: number; free: number }[]>> = {
    campus_flora: FLORA_SITES.map((q) => ({ id: q.id, x: q.x, z: q.z, free: Math.hypot(q.halfW, q.halfD) })),
    campus_monuments: allCampusMonumentSites().map((q) => ({ id: q.id, x: q.x, z: q.z, free: Math.hypot(q.halfW, q.halfD) + 0.5 })),
    campus_festival: [
      ...GARLAND_SPANS.flatMap((q) => [q.a, q.b].map(([x, z]) => ({ id: 'mast of ' + q.id, x, z, free: 1 }))),
      { id: CHEER_STAGE.id, x: CHEER_STAGE.x, z: CHEER_STAGE.z, free: Math.hypot(CHEER_STAGE.halfW, CHEER_STAGE.halfD) },
      { id: 'cheer spot', x: CHEER_SPOT[0], z: CHEER_SPOT[1], free: CHEER_STAGE.spotRadius },
    ],
    science_beophu_craft: CRAFT_SITES.map((q) => ({ id: q.id, x: q.x, z: q.z, free: 1 })),
    campus_jobs: [...JOB_SPOTS, ...PRESS_SITES].map((q) => ({ id: q.id, x: q.at[0], z: q.at[1], free: MIN_SPOT_CLEARANCE_M })),
    campus_sports: [...SPORT_SPOTS.map((q) => ({ id: q.title, x: q.at[0], z: q.at[1], free: MIN_SPOT_CLEARANCE_M })), ...SPRINT.rings.map(([x, z]) => ({ id: 'ring', x, z, free: SPRINT.ringRadius + 1 }))],
    campus_boards: BOARD_SITES.map((q) => ({ id: q.id, x: q.x, z: q.z, free: READ_RADIUS_M })),
    tiger_badges: TIGER_BADGES.map((q) => ({ id: q.id, x: q.at[0], z: q.at[1], free: MIN_SPOT_CLEARANCE_M })),
    world_interactions: allInteractionPoints().map((q) => ({ id: q.id, x: q.at[0], z: q.at[1], free: MIN_SPOT_CLEARANCE_M })),
  };
  for (const [name, list] of Object.entries(lists)) {
    assert.ok(list.length >= 7, name);
    for (const q of list) for (const s of TERRACE_SITES) {
      const d = toPlan(s, q.x, q.z);
      assert.ok(d >= q.free, s.id + ' is ' + d.toFixed(2) + ' m from ' + q.id + ' of ' + name);
    }
  }
});

test('11. racks, bins, benches, boards, beds, trees and lamps of the city generator stay clear', () => {
  const ix = new CityIndex(cityData(world, []));
  const seen: Record<string, number> = {};
  const keys = new Set(TERRACE_SITES.flatMap((s) => [-14, 0, 14].flatMap((a) => [-14, 0, 14].map((b) => chunkOf(s.x + a, s.z + b)))));
  const keep = (what: string, x: number, z: number, free: number): void => {
    seen[what] = (seen[what] ?? 0) + 1;
    for (const s of around(x, z)) assert.ok(toPlan(s, x, z) >= free, s.id + ' and ' + what + ' at ' + x.toFixed(1) + ', ' + z.toFixed(1) + ': ' + toPlan(s, x, z).toFixed(2) + ' m');
  };
  for (const key of keys) {
    for (const p of furnitureOf(ix, key)) {
      const [half, deep] = EXTENT[p.kind];
      // Along the whole piece, so that a long rack counts with both of its ends.
      for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) {
        const [x, z] = pointOf({ x: p.x, z: p.z, yaw: p.yaw }, u * half, v * deep);
        keep(p.kind, x, z, MIN_CITY_PROP_CLEARANCE_M);
      }
    }
    for (const t of treesOf(ix, key)) keep('tree', t.x, t.z, 0.7);
    for (const q of shrubsOf(ix, key)) keep('shrub', q[0], q[2], 0.6);
    for (const q of signalsOf(ix, key)) keep('signal', q.x, q.z, 1);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.5) {
      const w = BED_GAP + BED_DEPTH;
      keep('bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w, 0.6);
    }
  }
  for (const p of campusLamps(ix)) keep('lamp', p.x, p.z, 1);
  for (const r of ix.data.roads) for (const p of polesOf(ix, r)) keep('pole', p.x, p.z, 1);
  for (const p of world.points) if (p.kind !== 'crossing') keep(p.kind, p.position.x, p.position.z, p.kind === 'bus_stop' ? 2.5 : 0.7);
  for (const kind of ['rack', 'recycle', 'bench', 'tree', 'lamp', 'bed']) assert.ok(seen[kind]! > 0, 'the check never met a ' + kind);
  // Pavements beside streets are drawn 13 cm above the terrain that world.ground() reports.
  for (const s of TERRACE_SITES) for (const [x, z] of planOf(s)) assert.equal(ix.onSidewalk(x, z), false, s.id + ' would sink into a raised pavement');
});

test('12. no plan overlaps a floor that a landmark lays, so world.ground() stays the same once places are registered', async () => {
  interface Site { origin: number[]; yaw: number; floors: { id: string; y: number; surface: string; ceilingY: number; ring: number[][] }[] }
  const sites: Site[] = [];
  const dig = (o: unknown, depth: number): void => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    const q = o as Partial<Site>;
    if (Array.isArray(q.origin) && typeof q.yaw === 'number') { if (Array.isArray(q.floors)) sites.push(q as Site); }
    else for (const v of Object.values(o)) dig(v, depth + 1);
  };
  const places = new URL('src/places/', ROOT);
  for (const d of readdirSync(places)) {
    const dir = new URL(d + '/generated/', places);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.endsWith('.ts') && readFileSync(new URL(f, dir), 'utf8').includes('floors')) dig({ ...(await import(new URL(f, dir).href) as object) }, 0);
  }
  assert.ok(sites.length >= 20, sites.length + ' landmarks');
  const full = createWorld(file, navBuffer());
  sites.forEach((q, n) => {
    const [sin, cos] = [Math.sin(q.yaw), Math.cos(q.yaw)];
    for (const f of q.floors) {
      const ring = f.ring.map(([x, z]): P2 => [q.origin[0]! + x! * cos + z! * sin, q.origin[2]! - x! * sin + z! * cos]);
      full.registerFloor('p' + n, { id: f.id, y: f.y + q.origin[1]!, surface: f.surface as Surface, ceilingY: f.ceilingY + q.origin[1]!, ring });
      const xs = ring.map((p) => p[0]);
      const zs = ring.map((p) => p[1]);
      for (const s of TERRACE_SITES) {
        if (s.x < Math.min(...xs) - 4 || s.x > Math.max(...xs) + 4 || s.z < Math.min(...zs) - 4 || s.z > Math.max(...zs) + 4) continue;
        for (const [x, z] of planOf(s)) assert.equal(inRing(x, z, ring), false, s.id + ' stands on ' + f.id);
      }
    }
  });
  for (const s of TERRACE_SITES) for (const [x, z] of planOf(s)) assert.equal(full.ground(x, z)?.y, world.ground(x, z)!.y, s.id);
});

test('13. the props of this module leave a passage between each other', () => {
  for (const a of TERRACE_SITES) for (const b of TERRACE_SITES) {
    if (a === b || Math.hypot(a.x - b.x, a.z - b.z) > 9) continue;
    for (const [x, z] of planOf(b)) assert.ok(toPlan(a, x, z) >= 1, a.id + ' and ' + b.id);
  }
  // Bicycles at one rack: neither frames nor handlebars share a place.
  for (const s of RACK_SITES) {
    const list = bicyclesOf(s);
    assert.ok(list.length >= 3 && list.length <= RACK_SLOTS.length, s.id);
    assert.equal(new Set(list.map((b) => b.slot)).size, list.length);
    for (const b of list) {
      assert.ok(RACK_SLOTS[b.slot] !== undefined);
      assert.ok(Math.abs(b.shift) + BICYCLE_HALF_M <= EXTENTS.bicycle_rack.halfD, s.id);
      const next = list.find((q) => q.slot === b.slot + 1);
      if (next) assert.notEqual(next.reversed, b.reversed, s.id + ' has two handlebars side by side');
    }
  }
});

test('14. shapes are finite, stay within their plans, have outward faces and are light', () => {
  const limits = {
    study_table: [buildStudyTable, 3200], bicycle_rack: [buildRack, 900], recycling: [buildRecycling, 600], pergola: [buildPergola, 1100],
  } as const;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const check = (g: BufferGeometry, halfW: number, halfD: number, height: number, most: number): void => {
    for (const [name, at] of Object.entries(g.attributes)) for (const v of at.array) assert.ok(Number.isFinite(v), g.name + '.' + name);
    const box = g.boundingBox!;
    assert.ok(box.min.x >= -halfW - 1e-4 && box.max.x <= halfW + 1e-4, g.name + ' width ' + box.min.x + ' ' + box.max.x);
    assert.ok(box.min.z >= -halfD - 1e-4 && box.max.z <= halfD + 1e-4, g.name + ' depth ' + box.min.z + ' ' + box.max.z);
    assert.ok(box.min.y >= -SKIRT_M - 1e-4 && box.max.y <= height, g.name + ' height ' + box.min.y + ' ' + box.max.y);
    assert.ok(g.index!.count / 3 <= most, g.name + ' has ' + g.index!.count / 3 + ' triangles');
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    for (let i = 0; i < g.index!.count; i += 3) {
      const [p, q, r] = [g.index!.getX(i), g.index!.getX(i + 1), g.index!.getX(i + 2)];
      a.fromBufferAttribute(pos, p);
      b.fromBufferAttribute(pos, q).sub(a);
      c.fromBufferAttribute(pos, r).sub(a);
      b.cross(c);
      a.fromBufferAttribute(nor, p).add(c.fromBufferAttribute(nor, q)).add(c.fromBufferAttribute(nor, r));
      assert.ok(b.length() > 1e-12, g.name + ' triangle ' + i / 3 + ' has no area');
      assert.ok(b.dot(a) > 0, g.name + ' triangle ' + i / 3 + ' looks inwards');
    }
    g.dispose();
  };
  for (const [kind, [build, most]] of Object.entries(limits)) {
    const e = EXTENTS[kind as keyof typeof limits];
    check(build(), e.halfW, e.halfD, e.height, most);
  }
  check(buildBicycle(), 0.26, BICYCLE_HALF_M, 1.1, 2200);
  assert.ok(PARASOL_EDGE_M >= 2 && PERGOLA_HEAD_M >= 2.2, 'people walk below cloth and beams');
  // The outermost bicycle stays inside the plan of its rack.
  assert.ok(Math.max(...RACK_SLOTS) + 0.09 + 0.26 <= EXTENTS.bicycle_rack.halfW);
});

test('15. parasols are crimson and ivory, the bins carry three differently coloured lids', () => {
  assert.deepEqual([...new Set(TABLE_SITES.map((s) => tintsOf(s).join()))].sort(), [[CRIMSON, IVORY].join(), [IVORY, CRIMSON].join()].sort());
  assert.equal(BIN_LABELS.length, 3);
  assert.deepEqual(BIN_LABELS.map((l) => l.ko), ['일반쓰레기', '플라스틱', '캔·종이']);
  assert.ok(new Set(RACK_SITES.flatMap((s) => bicyclesOf(s).map((b) => b.tint))).size >= 6);
});

test('16. the budget holds: at most six draw calls, no light, no shadow, no collider, one material, no file', async () => {
  const h = harness();
  const mod = await started(h);
  const s = mod.system!.stats();
  assert.ok(MAX_DRAW_CALLS === 6 && s.drawCalls <= MAX_DRAW_CALLS, s.drawCalls + ' draw calls');
  assert.equal(s.pointLightCount, 0);
  const materials = new Set<unknown>();
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.ok(!(o as { isLight?: boolean }).isLight, o.name);
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.ok(o instanceof InstancedMesh, o.name);
    assert.equal(o.castShadow, false, o.name);
    materials.add(o.material);
    assert.ok(Object.keys(o.geometry.attributes).length + 1 <= 8, o.name + ' needs more vertex buffers than WebGPU guarantees');
  });
  assert.equal(meshes, s.drawCalls);
  assert.equal(materials.size, 1);
  mod.frame!.stream!(FRAME);
  mod.frame!.animate!(FRAME);
  mod.reset!(1);
  assert.deepEqual(h.physicsCalls, []);
  assert.equal(s.colliderCount, 0);
  for (const q of TERRACE_SITES) {
    mod.system!.updateCulling(q.x, q.z);
    assert.ok(mod.system!.stats().visibleTriangles <= 90_000, mod.system!.stats().visibleTriangles + ' triangles at ' + q.id);
  }
  mod.dispose();
  for (const f of readdirSync(new URL('src/places/campus_terraces/', ROOT))) {
    assert.ok(!/\.(glb|gltf|png|jpe?g|webp|ktx2|hdr)\b|https?:|assets\.load|fetch\(/.test(text('src/places/campus_terraces/' + f)), f + ' asks for a file');
  }
});

test('17. culling keeps exactly what lies within 130 m on the ground plane, with its own colours and bounds', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const m = new Matrix4();
  const p = new Vector3();
  for (const [x, z] of [[-20, -245], [-90, 105], [-700, 480], [-500, -360]] as const) {
    h.camera.position.set(x, 400, z);
    mod.frame!.stream!(FRAME);
    const want = sys.placements.filter((q) => Math.hypot(q.matrix.elements[12]! - x, q.matrix.elements[14]! - z) <= CULL_DISTANCE_M);
    assert.ok(want.length > 5);
    assert.deepEqual(new Set(sys.visiblePlacements()), new Set(want));
    assert.equal(sys.stats().visibleInstances, want.length);
    for (const mesh of sys.meshes) {
      const list = want.filter((q) => mesh.name === MODULE_NAME + '.' + q.layer);
      assert.equal(mesh.count, list.length);
      assert.equal(mesh.visible, list.length > 0);
      const tint = mesh.geometry.getAttribute('aTintA');
      const at = mesh.geometry.getAttribute('position');
      const red = (hex: number): number => { const c = ((hex >> 16) & 255) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
      list.forEach((q, i) => {
        mesh.getMatrixAt(i, m);
        assert.ok(m.elements.every((v, k) => Math.abs(v - q.matrix.elements[k]!) < 1e-3), mesh.name);
        assert.ok(Math.abs(tint.getX(i) - red(q.tintA)) < 1e-4, mesh.name + ' lost its colour');
        for (let k = 0; k < at.count; k += 7) assert.ok(mesh.boundingSphere!.distanceToPoint(p.fromBufferAttribute(at, k).applyMatrix4(m)) <= 0.01, mesh.name + ' leaves its bounds');
      });
    }
  }
  h.camera.position.set(250, 5, 700);
  mod.frame!.stream!(FRAME);
  assert.equal(sys.stats().visibleDrawCalls, 0);
  h.camera.position.set(-20, 5, -245);
  mod.frame!.stream!(FRAME);
  assert.ok(sys.stats().visibleInstances > 10, 'things must come back');
  mod.dispose();
});

test('18. buffers are uploaded only when the visible set changes', async () => {
  const h = harness();
  const mod = await started(h);
  const versions = (): number[] => mod.system!.meshes.map((q) => q.instanceMatrix.version);
  const before = versions();
  mod.frame!.stream!(FRAME);
  h.camera.position.x += 0.001;
  mod.frame!.stream!(FRAME);
  assert.deepEqual(versions(), before);
  h.camera.position.set(-700, 5, 480);
  mod.frame!.stream!(FRAME);
  assert.notDeepEqual(versions(), before);
  mod.dispose();
});

test('19. NaN and Infinity never reach a buffer', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const before = sys.stats();
  for (const bad of [Number.NaN, Infinity, -Infinity]) {
    h.camera.position.set(bad, 5, 0);
    mod.frame!.stream!(FRAME);
    assert.deepEqual(sys.stats(), before, 'a broken camera keeps the last picture');
    h.environment.night = bad;
    h.environment.wetness = bad;
    mod.frame!.animate!(FRAME);
    assert.deepEqual([sys.stats().night, sys.stats().wetness], [0, 0]);
  }
  for (const [night, want] of [[-1, 0], [0.4, 0.4], [9, 1]] as const) {
    h.environment.night = night;
    mod.frame!.animate!(FRAME);
    assert.equal(sys.stats().night, want);
  }
  assert.ok(GLOW_NIGHT > GLOW_DAY * 5);
  mod.dispose();

  const site = TABLE_SITES[0]!;
  const broken: TerraceSite[] = [{ ...site, x: Number.NaN }, { ...site, z: Infinity }, { ...site, yaw: Number.NaN }, site];
  assert.equal(placeProps(world, broken).length, 1);
  const ground = (y: number | null): WorldQuery => ({ ...world, ground: () => (y === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface: 'grass', placeId: null }) });
  for (const y of [null, Number.NaN, Infinity]) {
    assert.equal(fitBed(ground(y), site, 1, 1), null);
    const scene = new Scene();
    const empty = new CampusTerracesSystem({ scene, world: ground(y) });
    assert.deepEqual([empty.stats().instances, empty.stats().drawCalls], [0, 0]);
    empty.updateCulling(0, 0);
    empty.dispose();
    assert.equal(scene.children.length, 0);
  }
  const flat = fitBed(ground(12), site, 1, 1)!;
  assert.deepEqual([flat.y, flat.slopeU, flat.slopeV, flat.error].map((v) => Math.round(v * 1e9) / 1e9), [12, 0, 0, 0]);
  for (const q of placeProps(world)) assert.ok(q.matrix.elements.every(Number.isFinite), q.site.id);
});

test('20. reset() may be repeated and leaves the state of a fresh start', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const fresh = sys.stats();
  const shown = (): number[][] => sys.meshes.map((q) => [...q.instanceMatrix.array].slice(0, q.count * 16));
  const picture = shown();
  h.camera.position.set(-700, 5, 480);
  h.environment.night = 1;
  mod.frame!.stream!(FRAME);
  mod.frame!.animate!(FRAME);
  assert.notDeepEqual(sys.stats(), fresh);
  h.camera.position.set(-20, 20, -245);
  h.environment.night = 0;
  for (let i = 0; i < 3; i++) {
    mod.reset!(i);
    assert.deepEqual(sys.stats(), fresh);
    assert.deepEqual(shown(), picture);
    assert.equal(h.scene.children.length, 1);
  }
  mod.dispose();
  mod.reset!(1);
  sys.reset();
  assert.equal(h.scene.children.length, 0);
});

test('21. dispose() frees every resource once, detaches the group and may be repeated', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const resources = [...sys.meshes, ...sys.meshes.map((q) => q.geometry), sys.material, sys.atlas];
  assert.equal(new Set(resources).size, 5 + 5 + 1 + 1);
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
  mod.frame!.stream!(FRAME);
  mod.frame!.animate!(FRAME);
  await mod.init();
  assert.equal(h.scene.children.length, 1, 'the module can start again');
  mod.dispose();
});

test('22. the atlas is painted once with all its lettering, its cells apart', async () => {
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
      return new Proxy({}, { get: (_t, k) => (k === 'fillText' ? (t: string) => { texts.push(t); } : () => undefined), set: () => true });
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
  assert.deepEqual(canvases.map((c) => [c.w, c.h]), [[ATLAS_W, ATLAS_H]]);
  for (const t of [HEADER_TEXT, BICYCLE_TEXT, ...BIN_LABELS.map((l) => l.ko)]) assert.ok(canvases[0]!.texts.includes(t), t);
  const cells = Object.values(CELLS);
  cells.forEach((q, i) => {
    assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= ATLAS_W && q.y + q.h <= ATLAS_H);
    for (const r of cells.slice(i + 1)) assert.ok(q.x + q.w <= r.x || r.x + r.w <= q.x || q.y + q.h <= r.y || r.y + r.h <= q.y);
  });
});

test('23. the wiring adds one import and one entry between hospitalDistrict and interiorLife', () => {
  const importLine = "import { createModule as campusTerraces } from '../places/campus_terraces/module.ts';";
  const order = 'hospitalDistrict, campusTerraces, interiorLife,';
  const mods = text('src/app/modules.ts');
  const patch = new URL('patches/w12_campus_terraces_wiring.patch', ROOT);
  if (mods.includes('campusTerraces')) assert.ok(mods.includes(importLine) && /hospitalDistrict, campusTerraces,(?: \w+,)* interiorLife,/.test(mods));
  else assert.ok(existsSync(patch), 'the module is neither wired nor is there a patch for it');
  if (!existsSync(patch)) return;
  const lines = readFileSync(patch, 'utf8').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++'));
  const removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('---'));
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], '+' + importLine);
  assert.ok(added[1]!.includes(order));
  assert.equal(added[1]!.slice(1).replace('campusTerraces, ', ''), removed[0]!.slice(1));
});
