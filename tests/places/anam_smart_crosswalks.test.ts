/**
 * GameModule 'anam_smart_crosswalks': strips at real crossings of the map, on the drawn paving, in step with the lights of the city, and in its
 * budget. Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Color, Group, InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material } from 'three/webgpu';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex, inside, KERB_WIDTH } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { signalsOf } from '../../src/city/props/furniture.ts';
import { lightsAt, SignalPlan } from '../../src/city/props/signal_phase.ts';
import { litAt, Lit } from '../../src/city/props/signals.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import * as fleet from '../../src/places/anam_parked_fleet/sites.ts';
import { SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import {
  CAP_M, clockAt, commonPeriod, createAnamSmartCrosswalks, createMaterials, createModule, CROSSWALK_SITES, CULL_DISTANCE_M, DAY_GLOW, glowOf, GREEN, KERB_OFFSET_M, lengthOf, LENS_Y_M, levelsAt, MAX_DRAW_CALLS,
  MAX_GROUND_GAP_M, MIN_PROP_CLEARANCE_M, MODULE_NAME, NIGHT_FROM, NOMINAL_LENGTH_M, OWN_BLINK_AT_S, OWN_CYCLE_S, OWN_STOP_AT_S, ownTiming, RAMP_S, RED, seatStrip, seatStrips, SKIRT_M, spillOf, STRIP_COUNT, STRIP_WIDTH_M,
  timingsOf, TOP_M, WET_FROM,
} from '../../src/places/anam_smart_crosswalks/index.ts';
import type { AnamSmartCrosswalksModule, CrosswalkSite, Strip } from '../../src/places/anam_smart_crosswalks/index.ts';
import { EXIT_SITES, tilesOf } from '../../src/places/anam_subway_craft/index.ts';
import * as v4 from '../../src/places/anam_v4_props_b2/sites.ts';
import { toGame } from '../../src/places/campus/landmark.ts';
import { SITES as GATES } from '../../src/places/campus_gates/sites.ts';
import * as hero from '../../src/places/ku_hero_props/sites.ts';
import * as signature from '../../src/places/ku_signature_props/sites.ts';
import { KEEP_OFF } from '../../src/places/road_craft/config.ts';
import { buildLayout } from '../../src/places/road_craft/index.ts';
import { cityThings, planLayout } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

type P2 = readonly [x: number, z: number];
const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));
const STRIPS = seatStrips(world, CROSSWALK_SITES);
const frameAt = (tick: number): { frameDt: number; alpha: number; tick: number } => ({ frameDt: 1 / 60, alpha: 0.5, tick });

// ---- geometry of the map, written out here so that the module does not check itself

interface Spot { readonly x: number; readonly z: number; readonly yaw: number; readonly length: number }
const spotOf = (s: CrosswalkSite, side: 0 | 1): Spot => ({ x: s.strips[side][0], z: s.strips[side][1], yaw: s.yaw + side * Math.PI, length: lengthOf(s.cells) });
const SPOTS = CROSSWALK_SITES.flatMap((s) => ([0, 1] as const).map((side) => ({ id: s.id + '.' + side, spot: spotOf(s, side) })));
/** u along the kerb, v away from the road. */
const pointOf = (s: Spot, u: number, v: number): P2 => [s.x + Math.cos(s.yaw) * u + Math.sin(s.yaw) * v, s.z - Math.sin(s.yaw) * u + Math.cos(s.yaw) * v];
function plan(s: Spot, nu = 24): P2[] {
  const out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (const v of [-1, 0, 1]) out.push(pointOf(s, (i / nu - 0.5) * s.length, (v * STRIP_WIDTH_M) / 2));
  return out;
}
/** Distance from a point to the footprint, 0 inside. */
function toStrip(s: Spot, x: number, z: number): number {
  const dx = x - s.x, dz = z - s.z, u = dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw), v = dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw);
  return Math.hypot(Math.max(0, Math.abs(u) - s.length / 2), Math.max(0, Math.abs(v) - STRIP_WIDTH_M / 2));
}
const segment = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const dx = b[0]! - a[0]!, dz = b[1]! - a[1]!, q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (z - a[1]!) * dz) / q)) : 0;
  return Math.hypot(x - a[0]! - t * dx, z - a[1]! - t * dz);
};
/** Metres from the footprint to the nearest carriageway of world.json, negative on it. */
function roadDistance(s: Spot): number {
  let d = Infinity;
  const body = plan(s);
  for (const r of file.roads) if (r.drive && !r.tunnel) for (let i = 1; i < r.pts.length; i++) if (segment(s.x, s.z, r.pts[i - 1]!, r.pts[i]!) < r.width / 2 + 6) for (const [x, z] of body) d = Math.min(d, segment(x, z, r.pts[i - 1]!, r.pts[i]!) - r.width / 2);
  return d;
}

/** Triangles of the ground as the city draws it, in squares of one metre. */
type Piece = readonly [a: readonly number[], b: readonly number[], c: readonly number[], material: string];
const drawnChunks = new Map<string, Map<string, Piece[]>>();
function piecesOf(key: string): Map<string, Piece[]> {
  let cells = drawnChunks.get(key);
  if (cells) return cells;
  drawnChunks.set(key, (cells = new Map()));
  const [cx, cz] = key.split('_').map(Number) as [number, number], b = new Builder(chunkOrigin(ix, cx, cz), true);
  buildGround(ix, cx, cz, b, NEAR, { vertices: [], indices: [] });
  const g = b.finish();
  for (const p of g.parts) for (let k = 0; k < p.index.length; k += 3) {
    const [a, q, c] = [0, 1, 2].map((j) => [0, 1, 2].map((n) => p.position[p.index[k + j]! * 3 + n]! + g.origin[n]!)) as [number[], number[], number[]], xs = [a[0]!, q[0]!, c[0]!], zs = [a[2]!, q[2]!, c[2]!];
    for (let i = Math.floor(Math.min(...xs)); i <= Math.floor(Math.max(...xs)); i++) for (let j = Math.floor(Math.min(...zs)); j <= Math.floor(Math.max(...zs)); j++) { const id = i + '_' + j, l = cells.get(id); if (l) l.push([a, q, c, p.material]); else cells.set(id, [[a, q, c, p.material]]); }
  }
  return cells;
}
function drawn(x: number, z: number): { readonly y: number; readonly material: string } | null {
  let best: { y: number; material: string } | null = null;
  for (const [a, b, c, material] of piecesOf(chunkOf(x, z)).get(Math.floor(x) + '_' + Math.floor(z)) ?? []) {
    const det = (b[2]! - c[2]!) * (a[0]! - c[0]!) + (c[0]! - b[0]!) * (a[2]! - c[2]!);
    if (Math.abs(det) < 1e-9) continue;
    const u = ((b[2]! - c[2]!) * (x - c[0]!) + (c[0]! - b[0]!) * (z - c[2]!)) / det, v = ((c[2]! - a[2]!) * (x - c[0]!) + (a[0]! - c[0]!) * (z - c[2]!)) / det;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    const y = u * a[1]! + v * b[1]! + (1 - u - v) * c[1]!;
    if (!best || y > best.y) best = { y, material };
  }
  return best;
}
const PAVING = /^(sidewalk|stonePaving|brickPaving)$/;

/** Things on the pavement: what the city draws, signal posts and signs of road_craft, bus shelters, stops, lamps and exits. */
const THINGS: readonly (readonly [what: string, x: number, z: number, r: number])[] = (() => {
  const out: [string, number, number, number][] = [], keys = new Set(SPOTS.flatMap(({ spot: s }) => [-8, 8].flatMap((a) => [-8, 8].map((b) => chunkOf(s.x + a, s.z + b))))), craft = buildLayout(world);
  for (const key of keys) {
    const { trees, props } = cityThings(ix, key);
    for (const t of trees) out.push(['tree', t.x, t.z, 0.3]);
    for (const p of props) out.push([p.kind, p.x, p.z, p.kind === 'bollard' ? 0.06 : 0.2]);
  }
  for (const p of craft.crossings.flatMap((c) => c.posts)) out.push(['signal post', p.x, p.z, 0.3]);
  for (const p of craft.signs) out.push(['street sign', p.x, p.z, 0.1]);
  for (const p of SHELTER_SITES) out.push(['bus shelter', p.x, p.z, 2]);
  for (const p of world.points) if (p.kind === 'bus_stop' || p.kind === 'subway_entrance') out.push([p.kind, p.position.x, p.position.z, 1]);
  return out;
})();
const TILES = EXIT_SITES.flatMap((e) => tilesOf(e));

/** Everything that is wrong with a strip at this spot. Empty for a good one. */
function problems(s: Spot): string[] {
  const out: string[] = [], body = plan(s), ground = body.map(([x, z]) => drawn(x, z));
  if (ground.some((g) => !g || !PAVING.test(g.material))) out.push('off the pavement');
  if (roadDistance(s) < KERB_WIDTH) out.push('at the carriageway');
  // The stone of the kerb begins at most 3 cm before the strip.
  for (const u of [-0.45, -0.25, 0, 0.25, 0.45]) if (![0.03, 0.06, 0.1].some((d) => drawn(...pointOf(s, u * s.length, -STRIP_WIDTH_M / 2 - d))?.material === 'kerb')) { out.push('away from the kerb'); break; }
  for (const [what, x, z, r] of THINGS) if (toStrip(s, x, z) < r + MIN_PROP_CLEARANCE_M) out.push('on a ' + what);
  if (TILES.some((t) => toStrip(s, t.x, t.z) < 0.22)) out.push('on tactile paving');
  if (body.some(([x, z]) => world.buildingAt(x, z) !== null || ix.open(x, z) || onSteps(ix, x, z, 0.1))) out.push('in a building, an opening or on stairs');
  return out;
}

// ---- a scene without a browser

interface View { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number; wetness: number }; readonly physicsCalls: string[]; readonly touched: string[] }
function view(): View {
  const scene = new Scene(), camera = new PerspectiveCamera(), physicsCalls: string[] = [], touched: string[] = [];
  camera.position.set(50, 20, -5);
  const environment = { night: 0, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0, timeScale: 1 };
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const quiet = (what: string): object => new Proxy({}, { get: (_t, k) => { touched.push(what + '.' + String(k)); return () => () => undefined; } });
  const save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} };
  const services = { world, scene, camera, environment, physics, assets, save, events: quiet('events'), input: quiet('input'), places: quiet('places'), entities: { playerId: 1, get: () => null }, hud: emptyHud(), random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, physicsCalls, touched };
}
async function shown(v = view()): Promise<{ v: View; mod: AnamSmartCrosswalksModule }> {
  const mod = createAnamSmartCrosswalks(v.services);
  await mod.init();
  return { v, mod };
}

// ---- places

test('1. anam_smart_crosswalks is a module of its own, init() may run twice, and its group stands still at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'anam_smart_crosswalks');
  await mod.init();
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === 'anam_smart_crosswalks');
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.type, roots[0]!.matrixAutoUpdate, roots[0]!.position.toArray()], ['Group', false, [0, 0, 0]]);
  mod.dispose();
});

test('2. sixteen crossings with two strips each, at every place that was ordered', () => {
  assert.equal(CROSSWALK_SITES.length, 16);
  assert.equal(STRIP_COUNT, 32);
  assert.equal(STRIPS.length, 32, 'every strip found ground');
  assert.equal(new Set(CROSSWALK_SITES.map((s) => s.id)).size, 16);
  for (const word of ['정문', '안암역', '안암오거리', '고려대역', '안암병원', '법후', '개운사입구']) assert.ok(CROSSWALK_SITES.some((s) => s.label.includes(word)), word);
  for (const a of CROSSWALK_SITES) {
    assert.ok(Number.isInteger(a.cells) && a.cells >= 6 && a.cells <= 8, a.id);
    assert.ok(lengthOf(a.cells) >= 2.4 && lengthOf(a.cells) <= 3.6, a.id);
    for (const b of CROSSWALK_SITES) if (a !== b) assert.ok(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) > 20, a.id + ' and ' + b.id);
  }
});

test('3. every site is a crossing of world.json, on the middle line of the road that it names', () => {
  for (const s of CROSSWALK_SITES) {
    const [x, z] = s.at, road = file.roads.filter((r) => r.name === s.road && r.drive).flatMap((r) => r.pts.slice(1).map((b, i) => ({ r, a: r.pts[i]!, b, d: segment(x, z, r.pts[i]!, b) }))).sort((p, q) => p.d - q.d)[0]!;
    assert.ok(road.d < 0.02, s.id + ' is ' + road.d.toFixed(2) + ' m off ' + s.road);
    const l = Math.hypot(road.b[0]! - road.a[0]!, road.b[1]! - road.a[1]!), dx = (road.b[0]! - road.a[0]!) / l, dz = (road.b[1]! - road.a[1]!) / l;
    // A crossing of the map may lie on one half of a wide road, so only the place along the road counts.
    assert.ok(world.points.some((p) => { const ex = p.position.x - x, ez = p.position.z - z; return p.kind === 'crossing' && Math.abs(ex * dx + ez * dz) < 0.1 && Math.abs(ez * dx - ex * dz) < road.r.width / 2; }), s.id + ' is no crossing of the map');
    assert.ok(Math.abs(Math.sin(s.yaw) * dx + Math.cos(s.yaw) * dz) < 0.005, s.id + ' is not at right angles to the road');
    s.strips.forEach(([a, b], side) => {
      const e = side ? -1 : 1, across = ((a - x) * Math.sin(s.yaw) + (b - z) * Math.cos(s.yaw)) * e, off = Math.abs((a - x) * dx + (b - z) * dz);
      assert.ok(Math.abs(across - road.r.width / 2 - KERB_OFFSET_M) < 0.02, s.id + '.' + side + ' is ' + (across - road.r.width / 2).toFixed(3) + ' m behind the edge');
      assert.ok(off <= 0.85, s.id + '.' + side + ' is ' + off.toFixed(2) + ' m beside the crossing');
    });
  }
});

test('4. all strips lie on the drawn pavement right behind the kerb stone, off the road and off everything that stands there', () => {
  assert.ok(THINGS.length > 200 && TILES.length > 200);
  for (const { id, spot } of SPOTS) assert.deepEqual(problems(spot), [], id);
});

test('5. the checks notice a bad spot', () => {
  const base = SPOTS[0]!.spot, moved = (u: number, v: number, from = base): Spot => { const [x, z] = pointOf(from, u, v); return { ...from, x, z }; };
  assert.ok(problems(moved(0, -0.12)).includes('at the carriageway'));
  assert.ok(problems(moved(0, -1)).includes('off the pavement'));
  assert.ok(problems(moved(0, 0.12)).includes('away from the kerb'));
  assert.ok(problems(moved(0, 0.2)).includes('on a bollard'));
  assert.ok(problems({ ...base, yaw: base.yaw + 0.1 }).length > 0, 'askew');
  assert.ok(problems({ ...base, x: TILES[0]!.x, z: TILES[0]!.z }).includes('on tactile paving'));
  const house = world.buildings.find((b) => b.area > 400)!.ring;
  assert.ok(problems({ ...base, x: (house[0]![0] + house[1]![0]) / 2, z: (house[0]![1] + house[1]![1]) / 2 }).includes('in a building, an opening or on stairs'));
});

/** Height of a strip's plane above the drawn ground, at all points of its footprint. */
function gaps(q: Strip): { least: number; most: number } {
  const s = spotOf(CROSSWALK_SITES[q.site]!, q.side), back = q.matrix.clone().invert(), p = new Vector3();
  let least = Infinity, most = -Infinity;
  for (const [x, z] of plan(s, 36)) {
    const y = drawn(x, z)!.y;
    p.set(x, y, z).applyMatrix4(back);
    least = Math.min(least, -p.y);
    most = Math.max(most, -p.y);
  }
  return { least, most };
}

test('6. each frame sits within 2 cm of the drawn paving: its top never drowns and its skirt always reaches the ground', () => {
  assert.equal(MAX_GROUND_GAP_M, 0.02);
  assert.deepEqual([TOP_M, SKIRT_M, STRIP_WIDTH_M], [0.014, 0.06, 0.14]);
  let worst = 0;
  for (const q of STRIPS) {
    const { least, most } = gaps(q), id = CROSSWALK_SITES[q.site]!.id + '.' + q.side;
    worst = Math.max(worst, Math.abs(least), Math.abs(most));
    assert.ok(least > -MAX_GROUND_GAP_M && most < MAX_GROUND_GAP_M, id + ': ' + least.toFixed(4) + ' to ' + most.toFixed(4));
    assert.ok(least + LENS_Y_M > 0.004, id + ': the paving comes within ' + ((least + LENS_Y_M) * 1000).toFixed(1) + ' mm of the lens');
    assert.ok(most < SKIRT_M - 0.02, id + ' hangs in the air');
  }
  assert.ok(worst > 0.001, 'real slopes were measured');
});

test('7. the matrices stretch along the kerb only, stand upright and put the light on the side of the pavement', () => {
  for (const q of STRIPS) {
    const s = spotOf(CROSSWALK_SITES[q.site]!, q.side), x = new Vector3(), y = new Vector3(), z = new Vector3();
    q.matrix.extractBasis(x, y, z);
    assert.ok(Math.abs(x.length() - q.length / NOMINAL_LENGTH_M) < 1e-9 && Math.abs(y.length() - 1) < 1e-9 && Math.abs(z.length() - 1) < 1e-9);
    assert.ok(Math.abs(x.dot(y)) < 1e-9 && Math.abs(y.dot(z)) < 1e-9 && q.matrix.determinant() > 0 && y.y > 0.97);
    assert.ok(z.x * Math.sin(s.yaw) + z.z * Math.cos(s.yaw) > 0.97, 'z looks away from the road');
  }
  for (const s of CROSSWALK_SITES) assert.ok(Math.hypot(s.strips[0][0] - s.strips[1][0], s.strips[0][1] - s.strips[1][1]) > 7);
});

/** Modules that need the files of their models, a page or a build by Vite. */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);
test('8. nothing that any other module of the game sets on the ground stands on a strip', async () => {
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
          for (const { id, spot: s } of SPOTS) {
            if (x0 > s.x + 2 || x1 < s.x - 2 || z0 > s.z + 2 || z1 < s.z - 2) continue;
            met++;
            const n = Math.min(400, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.1)));
            for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
              const q = n - u - w, x = (a.x * u + b.x * w + c.x * q) / n, z = (a.z * u + b.z * w + c.z * q) / n;
              if (toStrip(s, x, z) >= 0.02) continue;
              const over = (a.y * u + b.y * w + c.y * q) / n - world.terrainHeight(x, z);
              // Branches, roofs and wires hang above.
              assert.ok(over > 2.2 || over < -0.3, id + ' lies below ' + o.name + ' of ' + name + ' at ' + over.toFixed(2) + ' m');
            }
          }
        }
      }
    });
    mod.dispose();
  }
  for (const name of ['places/road_craft', 'places/anam_subway_craft', 'places/anam_bus_shelters', 'places/anam_food_stalls', 'places/anam_alley_craft', 'places/campus_bike_stations']) assert.ok(drew.has(name), name + ' was asked');
  assert.ok(drew.size >= 30 && met > 20, drew.size + ' modules, ' + met + ' triangles near a strip');
});

interface Landmark { id: string; origin: number[]; yaw: number; anchors?: { id: string; kind: string; position: number[] }[]; floors?: { id: string; y: number; ring: number[][] }[] }
test('9. what comes from model files keeps away as well: hydrants, signs and cones, parked vehicles, kiosks, sunshades, gates, doors and floors of landmarks', async () => {
  let near = 0;
  const keep = (what: string, x: number, z: number, r: number): void => { for (const { id, spot } of SPOTS) { const d = toStrip(spot, x, z); if (d < 30) near++; assert.ok(d >= r, id + ' is ' + d.toFixed(2) + ' m from ' + what); } };
  const own = planLayout(ix).props;
  assert.ok(['hydrant', 'roadSign', 'cone'].every((k) => own.some((p) => p.kind === k)));
  for (const p of own) keep('a ' + p.kind, p.x, p.z, p.kind === 'bollard' ? 0.06 + MIN_PROP_CLEARANCE_M : 0.3);
  for (const q of fleet.FLEET_SITES) keep(q.id, q.x, q.z, Math.hypot(fleet.VEHICLES[q.kind].length, fleet.VEHICLES[q.kind].width) / 2 + 0.3);
  for (const [sites, sizes] of [[signature.PROP_SITES, signature.PROPS], [v4.PROP_SITES, v4.PROPS], [hero.PROP_SITES, hero.PROPS]] as const) for (const q of sites) { const { width, depth } = (sizes as Record<string, { width: number; depth: number }>)[q.kind]!; keep(q.id, q.x, q.z, Math.hypot(width, depth) / 2 + 0.3); }
  for (const [x, z] of KEEP_OFF) keep('a sunshade', x, z, 0.5);
  let bands = 0;
  for (const g of GATES) for (const b of g.strips) b.line.slice(1).forEach((q, i) => {
    const a = toGame(g, b.line[i]![0]!, b.line[i]![1]!), c = toGame(g, q[0]!, q[1]!);
    bands++;
    for (const { id, spot } of SPOTS) for (const [x, z] of plan(spot, 8)) assert.ok(segment(x, z, a, c) > b.w / 2 + 0.05, id + ' lies on ' + b.slot + ' of ' + g.id);
  });
  assert.ok(bands > 50, bands + ' bands');
  const found = new Map<string, Landmark>(), places = new URL('src/places/', ROOT);
  const dig = (o: unknown, depth: number): void => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    const q = o as Partial<Landmark>;
    if (Array.isArray(q.origin) && typeof q.yaw === 'number') found.set(String(q.id), q as Landmark); else for (const v of Object.values(o)) dig(v, depth + 1);
  };
  for (const d of readdirSync(places)) {
    const dir = new URL(d + '/generated/', places);
    if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith('.ts') && readFileSync(new URL(f, dir), 'utf8').includes('origin')) dig({ ...(await import(new URL(f, dir).href) as object) }, 0);
  }
  for (const l of found.values()) {
    const onMap = (x: number, z: number): P2 => pointOf({ x: l.origin[0]!, z: l.origin[2]!, yaw: l.yaw, length: 0 }, x, z);
    for (const a of l.anchors ?? []) if (a.kind === 'door') keep(l.id + '.' + a.id, ...onMap(a.position[0]!, a.position[2]!), 2);
    for (const f of l.floors ?? []) {
      const ring = f.ring.map(([x, z]) => onMap(x!, z!));
      for (const { id, spot } of SPOTS) if (Math.abs(f.y - world.terrainHeight(spot.x, spot.z)) < 2) for (const [x, z] of plan(spot, 8)) assert.equal(inside(x, z, ring), false, id + ' lies on ' + l.id + '.' + f.id);
    }
  }
  assert.ok(found.size >= 20 && near > 100, found.size + ' landmarks, ' + near + ' things near a strip');
});

test('10. a site without ground or with a broken number is left out with both of its strips', () => {
  const s = CROSSWALK_SITES[0]!;
  assert.ok(seatStrip(world, s, 0, 0));
  assert.equal(seatStrips({ terrainHeight: () => Number.NaN, points: [] }, [s]).length, 0);
  assert.equal(seatStrips(world, [{ ...s, strips: [s.strips[0], [Number.NaN, 0]] }, CROSSWALK_SITES[1]!]).length, 2);
  assert.equal(seatStrips(world, [{ ...s, yaw: Infinity }]).length, 0);
});

// ---- signals

const signalPlan = new SignalPlan(world.nav), TIMINGS = timingsOf(world);
type Control = Parameters<typeof lightsAt>[0];
/** A lamp of a strip takes three ticks to come on or go out. Around a change of the city's lamp the two are not compared. */
const FADE_TICKS = Math.ceil(RAMP_S * 60);
function settled(c: Control, tick: number): boolean {
  const now = litAt(c, false, tick);
  for (let k = -FADE_TICKS; k <= FADE_TICKS; k++) if (litAt(c, false, Math.max(0, tick + k)) !== now) return false;
  return true;
}

test('11. twelve crossings follow the signal of the simulation, and only the four without one run their own round', () => {
  const own = CROSSWALK_SITES.filter((_, i) => !TIMINGS[i]!.synced).map((s) => s.id);
  assert.deepEqual(own, ['jeonggyeong_gate', 'anam_hospital_west', 'science_campus', 'beophu_alley']);
  CROSSWALK_SITES.forEach((s, i) => {
    const dx = Math.cos(s.yaw), dz = -Math.sin(s.yaw), a = signalPlan.at(...s.at, dx, dz), b = signalPlan.at(...s.at, -dx, -dz);
    assert.deepEqual(a, b, s.id + ': both sides of the road read the same signal');
    assert.equal(a !== null, TIMINGS[i]!.synced, s.id);
    if (a) assert.equal(TIMINGS[i]!.cycle, a.cycle);
  });
});

test('12. strips and lamps for people change at the same tick, over two whole rounds', () => {
  const period = commonPeriod(TIMINGS);
  let seen = 0;
  CROSSWALK_SITES.forEach((s, i) => {
    const t = TIMINGS[i]!;
    if (!t.synced) return;
    const c = signalPlan.at(...s.at, Math.cos(s.yaw), -Math.sin(s.yaw)), found = { green: 0, blink: 0, red: 0 };
    for (let tick = 0; tick < t.cycle * 120; tick++) {
      const l = levelsAt(t, clockAt(tick, period)), { walk } = lightsAt(c, tick);
      assert.ok(l.green >= 0 && l.green <= 1 && l.red >= 0 && l.red <= 1);
      found[walk as 'green']++;
      if (!settled(c, tick)) continue;
      for (const n of [l.green, l.red]) assert.ok(n < 1e-6 || n > 1 - 1e-6, s.id + ' is half lit at tick ' + tick);
      const people = litAt(c, false, tick);
      assert.equal(l.green < 1e-6 && l.red < 1e-6, people === 0, s.id + ' at tick ' + tick + ': dark');
      assert.equal(l.green > 0.5, people === Lit.Walk, s.id + ' at tick ' + tick + ': green, the lamp shows ' + walk);
      assert.equal(l.red > 0.5, people === Lit.Stop, s.id + ' at tick ' + tick + ': red, the lamp shows ' + walk);
      seen++;
    }
    assert.ok(found.green > 0 && found.blink > 500 && found.red > found.green, s.id + JSON.stringify(found));
  });
  assert.equal(FADE_TICKS, 3);
  assert.ok(seen > 80_000, seen + ' ticks compared');
});

test('13. the lamps that hang at these crossings are asked for by the same signal', () => {
  let poles = 0;
  CROSSWALK_SITES.forEach((s, i) => {
    for (const p of signalsOf(ix, chunkOf(...s.at))) {
      // The middle of the crossing of a pole, as src/city/props/signals.ts finds it.
      const x = p.x + p.nx * (p.half + 0.62) - p.dx * 3.1, z = p.z + p.nz * (p.half + 0.62) - p.dz * 3.1;
      if (Math.hypot(x - s.at[0], z - s.at[1]) > 1) continue;
      poles++;
      const c = signalPlan.at(x, z, p.dx, p.dz), t = TIMINGS[i]!;
      assert.equal(c !== null, t.synced, s.id);
      if (!c) continue;
      for (let tick = 7; tick < c.cycle * 60; tick += 31) { const l = levelsAt(t, clockAt(tick, commonPeriod(TIMINGS))); if (settled(c, tick)) assert.equal(l.red > 0.5, litAt(c, false, tick) === Lit.Stop, s.id); }
    }
  });
  assert.ok(poles >= 16, poles + ' poles');
});

test('14. no crossing with lights of road_craft was taken: those run on a third clock', () => {
  for (const c of buildLayout(world).crossings) if (c.posts.length) for (const s of CROSSWALK_SITES) assert.ok(Math.hypot(c.at.x - s.at[0], c.at.z - s.at[1]) > 6, s.id + ' has lights of ' + c.site.id);
});

test('15. a crossing of its own: 12 s green, 4 s blinking, 18 s red, and round again', () => {
  assert.deepEqual([OWN_CYCLE_S, OWN_BLINK_AT_S, OWN_STOP_AT_S], [34, 12, 16]);
  const t = ownTiming(0), at = (s: number): string => { const l = levelsAt(t, s); return (l.green > 0.99 ? 'G' : l.green < 0.01 ? '-' : 'g') + (l.red > 0.99 ? 'R' : l.red < 0.01 ? '-' : 'r'); };
  assert.equal(t.shift, 0);
  for (let s = 0.1; s < 12; s += 0.1) assert.equal(at(s), 'G-', s.toFixed(1));
  for (let k = 12; k < 16; k++) { assert.equal(at(k + 0.25), 'G-', k + ' bright'); assert.equal(at(k + 0.75), '--', k + ' dark'); }
  for (let s = 16.1; s < 33.9; s += 0.1) assert.equal(at(s), '-R', s.toFixed(1));
  for (const s of [3, 12.75, 20]) assert.equal(at(s + 34), at(s));
  // Seconds of each colour, counted.
  const count = { G: 0, off: 0, R: 0 };
  for (let k = 0; k < 3400; k++) { const l = levelsAt(t, k / 100); if (l.red > 0.5) count.R++; else if (l.green > 0.5) count.G++; else count.off++; }
  assert.ok(Math.abs(count.G - 1400) <= 20 && Math.abs(count.off - 200) <= 20 && Math.abs(count.R - 1800) <= 20, JSON.stringify(count));
});

test('16. the colours never mix, change without a jump, and the clock starts over unnoticed', () => {
  const period = commonPeriod(TIMINGS);
  assert.equal(period, 3060);
  for (const t of TIMINGS) {
    let last = levelsAt(t, 0);
    for (let k = 1; k <= t.cycle * 200; k++) {
      const l = levelsAt(t, (k / 200) % period);
      assert.ok(Math.min(l.green, l.red) < 1e-9, 'both at once');
      // Two fades meet where the blinking begins with a dark half.
      assert.ok(Math.abs(l.green - last.green) <= (2 * 0.005) / RAMP_S + 1e-6 && Math.abs(l.red - last.red) <= 0.005 / RAMP_S + 1e-6, 'a jump at ' + k / 200);
      last = l;
    }
    assert.equal(period % t.cycle, 0);
    for (const s of [0.3, 11, 47.7]) assert.deepEqual(levelsAt(t, clockAt(s * 60 + period * 60, period)), levelsAt(t, clockAt(s * 60, period)));
  }
  assert.deepEqual([clockAt(0, period), clockAt(-5, period), clockAt(Number.NaN, period), clockAt(90, period)], [0, 0, 0, 1.5]);
});

test('17. both ends of a crossing get the same timing in the instance list, and neighbours without a signal differ', async () => {
  const { v, mod } = await shown(), system = mod.system!;
  for (const s of CROSSWALK_SITES) {
    v.camera.position.set(s.at[0], 20, s.at[1]);
    mod.frame!.stream!(frameAt(1));
    const at = system.lights.geometry.getAttribute('aTiming'), drawnNow = system.visibleStrips;
    assert.equal(at.itemSize, 4);
    const mine = drawnNow.flatMap((q, i) => (CROSSWALK_SITES[q.site] === s ? [[0, 1, 2, 3].map((k) => at.array[i * 4 + k]!)] : [])), t = TIMINGS[CROSSWALK_SITES.indexOf(s)]!;
    assert.equal(mine.length, 2, s.id);
    assert.deepEqual(mine[0], mine[1], s.id);
    assert.deepEqual(mine[0], [...new Float32Array([t.cycle, t.shift, t.blinkAt, t.stopAt])], s.id);
  }
  assert.equal(new Set(TIMINGS.filter((t) => !t.synced).map((t) => t.shift)).size, 4);
  mod.dispose();
});

test('18. a world without signals still works: every crossing runs its own round', () => {
  const bare = new Proxy(world, { get: (o, k) => (k === 'nav' ? undefined : Reflect.get(o, k) as unknown) });
  assert.ok(timingsOf(bare).every((t) => !t.synced && t.cycle === OWN_CYCLE_S));
});

// ---- look

/** Whether a shader reads this value. */
const reads = (node: unknown, hit: (n: { value?: unknown; _attributeName?: string }) => boolean): boolean => { let found = false; (node as { traverse(f: (n: never) => void): void }).traverse((n) => { if (hit(n)) found = true; }); return found; };

test('19. the shader works the colours out from clock and timing', () => {
  const m = createMaterials(), named = (name: string) => (n: { _attributeName?: string }): boolean => n._attributeName === name;
  for (const node of [m.light.emissiveNode, m.light.opacityNode]) { assert.ok(reads(node, named('aTiming'))); assert.ok(reads(node, (n) => n === m.airNode)); }
  assert.ok(reads(m.light.emissiveNode, named('aSize')) && reads(m.frame.roughnessNode, (n) => n === m.airNode));
  assert.deepEqual([GREEN, RED], [0x18e070, 0xff2a3c]);
  const g = new Color(GREEN), r = new Color(RED);
  assert.ok(g.g > 4 * g.b && g.g > 50 * g.r && r.r > 20 * r.b && r.r > 20 * r.g);
  // Exactly these two colours go into the light, none of them bent on the way.
  for (const c of [g, r]) assert.ok(reads(m.light.emissiveNode, ({ value: v }) => { const q = v as { x?: number; y?: number; z?: number } | undefined; return q?.x === c.r && q.y === c.g && q.z === c.b; }), c.getHexString() + ' is not in the shader');
  assert.deepEqual([m.light.transparent, m.light.depthWrite, m.frame.transparent, m.light.polygonOffset], [true, false, false, true]);
  m.dispose();
});

test('20. the strips glow softly by day, brighter after dusk and in the rain, and light the paving only then', async () => {
  assert.deepEqual([NIGHT_FROM, WET_FROM], [0.3, 0.2]);
  assert.ok(DAY_GLOW > 0.4 && DAY_GLOW < 1);
  for (const n of [0, 0.15, 0.3]) for (const w of [0, 0.1, 0.2]) assert.deepEqual([glowOf(n, w), spillOf(n, w)], [DAY_GLOW, 0]);
  assert.ok(glowOf(0.35, 0) > DAY_GLOW && glowOf(0, 0.25) > DAY_GLOW && spillOf(0.35, 0) > 0 && spillOf(0, 0.25) > 0);
  assert.ok(glowOf(1, 0) >= 1.6 * DAY_GLOW && glowOf(1, 1) > glowOf(1, 0) && glowOf(1, 1) > glowOf(0, 1) && spillOf(1, 1) > spillOf(1, 0) && spillOf(1, 1) < 0.6);
  let last = DAY_GLOW;
  for (let n = 0; n <= 1; n += 0.01) { const q = glowOf(n, n); assert.ok(q >= last && q - last < 0.1); last = q; }
  assert.deepEqual([glowOf(Number.NaN, undefined), glowOf(-3, -1), glowOf(9, 9)], [DAY_GLOW, DAY_GLOW, glowOf(1, 1)]);
  const { v, mod } = await shown();
  v.environment.night = 1; v.environment.wetness = 0.9;
  mod.frame!.animate!(frameAt(90));
  const q = mod.system!.stats();
  assert.deepEqual([q.glow, q.spill, q.wetness, q.clock], [glowOf(1, 0.9), spillOf(1, 0.9), 0.9, 1.5]);
  for (const tick of [-1, 0, 1, 1234, 3060 * 60 + 7, 9_999_999]) { mod.frame!.animate!(frameAt(tick)); assert.equal(mod.system!.stats().clock, clockAt(tick, 3060)); }
  v.environment.night = Number.NaN; v.environment.wetness = -2;
  mod.frame!.animate!(frameAt(90));
  assert.deepEqual([mod.system!.stats().glow, mod.system!.stats().wetness], [DAY_GLOW, 0]);
  mod.dispose();
});

test('21. shapes: finite, 0.14 m wide, 14 mm high with a skirt of 6 cm, flat normals that match the triangles, and no light over the kerb', async () => {
  const { mod } = await shown(), { frames, lights } = mod.system!;
  for (const mesh of [frames, lights]) {
    const g = mesh.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal'), list = g.index!, [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    for (let i = 0; i < p.array.length; i++) assert.ok(Number.isFinite(p.array[i]!));
    for (let k = 0; k < list.count; k += 3) {
      a.fromBufferAttribute(p, list.getX(k)); b.fromBufferAttribute(p, list.getX(k + 1)); c.fromBufferAttribute(p, list.getX(k + 2));
      const face = b.sub(a).cross(c.sub(a));
      assert.ok(face.length() > 1e-9, 'an empty triangle');
      assert.ok(face.normalize().dot(a.fromBufferAttribute(n, list.getX(k))) > 0.999, mesh.name + ' looks inwards');
    }
  }
  frames.geometry.computeBoundingBox();
  const { min, max } = frames.geometry.boundingBox!, near = (x: number, y: number): void => { assert.ok(Math.abs(x - y) < 1e-6, x + ' for ' + y); };
  near(max.x - min.x, NOMINAL_LENGTH_M); near(max.y, TOP_M); near(min.y, -SKIRT_M); near(max.z, STRIP_WIDTH_M / 2); near(min.z, -STRIP_WIDTH_M / 2);
  const q = lights.geometry.getAttribute('position');
  for (let i = 0; i < q.count; i++) assert.ok(q.getZ(i) > -STRIP_WIDTH_M / 2 && q.getY(i) < TOP_M && Math.abs(q.getX(i)) <= NOMINAL_LENGTH_M / 2 - CAP_M + 1e-6, 'light over the kerb');
  mod.dispose();
});

// ---- budget

test('22. budget: two instanced meshes, no light, no shadow casting, no collider, and nothing asks for keys or screen', async () => {
  const { v, mod } = await shown();
  assert.equal(MAX_DRAW_CALLS, 2);
  const meshes: InstancedMesh[] = [];
  mod.system!.root.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    assert.ok(o instanceof InstancedMesh, o.name);
    assert.deepEqual([o.castShadow, o.matrixAutoUpdate, Array.isArray(o.material)], [false, false, false], o.name);
    meshes.push(o);
  });
  assert.ok(meshes.length === 2 && meshes.every((m) => m.instanceMatrix.count === 32));
  for (let i = 0; i < 5; i++) { mod.frame!.stream!(frameAt(i)); mod.frame!.animate!(frameAt(i)); }
  const stats = mod.system!.stats();
  assert.deepEqual([stats.drawCalls, stats.pointLights, stats.strips, stats.syncedSites], [2, 0, 32, 12]);
  assert.ok(stats.triangles > 500 && stats.triangles < 3000, stats.triangles + ' triangles');
  assert.equal(mod.tick, undefined);
  mod.dispose();
  assert.deepEqual([v.physicsCalls, v.touched], [[], []]);
  assert.deepEqual(v.services.hud, emptyHud());
});

test('23. no mesh needs more than eight vertex buffers, the most that WebGPU takes', async () => {
  const { mod } = await shown();
  for (const m of [mod.system!.frames, mod.system!.lights]) {
    const buffers = new Set(Object.values(m.geometry.attributes).map((a) => (a instanceof InterleavedBufferAttribute ? a.data : a)));
    // The matrix of the instance may take one more.
    assert.ok(buffers.size + 1 <= 8, m.name + ' needs ' + (buffers.size + 1));
  }
  mod.dispose();
});

test('24. strips beyond 135 m on the ground plane are left out, and the instance lists hold exactly the others', async () => {
  assert.equal(CULL_DISTANCE_M, 135);
  const { v, mod } = await shown(), system = mod.system!, m = new Matrix4(), c = new Vector3();
  for (const s of STRIPS) for (const [d, on] of [[134.9, true], [135.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(frameAt(1));
    const want = STRIPS.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 135);
    assert.equal(want.includes(s), on);
    assert.deepEqual(system.visibleStrips.map((q) => [q.site, q.side]), want.map((q) => [q.site, q.side]));
    const size = system.lights.geometry.getAttribute('aSize');
    for (const mesh of [system.frames, system.lights]) {
      assert.deepEqual([mesh.count, mesh.visible], [want.length, want.length > 0]);
      want.forEach((q, i) => {
        mesh.getMatrixAt(i, m);
        assert.ok(m.elements.every((e, k) => e === Math.fround(q.matrix.elements[k]!)), mesh.name);
        assert.equal(size.getY(i), q.cells);
        for (const u of [-0.5, 0.5]) assert.ok(mesh.boundingSphere!.distanceToPoint(c.set(u * NOMINAL_LENGTH_M, 0, 0.42).applyMatrix4(q.matrix)) <= 0, 'a strip leaves its bounds');
      });
    }
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(frameAt(1));
  assert.ok(system.stats().visibleDrawCalls === 0 && system.stats().visibleStrips === 0);
  v.camera.position.set(50, 20, -5);
  mod.reset!(1);
  assert.equal(system.stats().visibleStrips, 2);
  for (const [x, z] of [[Number.NaN, -5], [50, Infinity]] as const) {
    v.camera.position.set(x, 20, z);
    mod.frame!.stream!(frameAt(1));
    assert.equal(system.stats().visibleStrips, 2, 'a broken camera keeps the last picture');
  }
  mod.dispose();
});

test('25. a frame allocates nothing, also while strips come and go, and writes to the instance lists only then', async () => {
  const { v, mod } = await shown(), { stream, animate } = mod.frame!, ctx = { frameDt: 1 / 60, alpha: 0.5, tick: 0 };
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 500 === 0) { v.camera.position.x = i % 1000 ? 50 : -430; v.environment.night = i / n; v.environment.wetness = 1 - i / n; } ctx.tick = i; stream!(ctx); animate!(ctx); }
    return process.memoryUsage().heapUsed - from;
  };
  // The smallest object takes 16 bytes, which comes to 160 kB in every run that the collector does not cut short. Until the engine has compiled
  // the code, which takes a while on a busy computer, numbers cost memory as well. So this waits for five small runs in a row.
  const grown: number[] = [];
  for (let row = 0; row < 5; ) {
    const n = run(10_000);
    grown.push(n);
    row = n >= 0 && n < 100_000 ? row + 1 : 0;
    assert.ok(grown.length < 400, 'every frame leaves something behind: ' + grown.slice(-8).join(' ') + ' bytes');
  }
  const before = mod.system!.lights.instanceMatrix.version;
  for (let i = 0; i < 100; i++) { ctx.tick = i; stream!(ctx); animate!(ctx); }
  assert.equal(mod.system!.lights.instanceMatrix.version, before);
  mod.dispose();
});

test('26. dispose() frees every geometry, material and mesh once, may run twice, and the module can start again', async () => {
  const { v, mod } = await shown(), system = mod.system!, things = [system.frames, system.lights].flatMap((m): (InstancedMesh | BufferGeometry | Material)[] => [m, m.geometry, m.material as Material]);
  let freed = 0;
  for (const t of new Set(things)) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed++; });
  mod.dispose();
  mod.dispose();
  system.dispose();
  assert.equal(freed, 6);
  assert.equal(v.scene.children.length, 0);
  assert.equal(mod.system, null);
  mod.frame!.stream!(frameAt(1)); mod.frame!.animate!(frameAt(1)); mod.reset!(1); system.updateCulling(); system.updateLights(5);
  assert.ok(system.isDisposed && system.stats().drawCalls === 0 && system.stats().visibleStrips === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  mod.dispose();
});

test('27. the source makes everything itself: no files, clock, chance, lights, colliders or keys, and no file over 350 lines', () => {
  const dir = 'src/places/anam_smart_crosswalks/', files = readdirSync(new URL(dir, ROOT));
  assert.deepEqual(files.sort(), ['cycle.ts', 'geometry.ts', 'index.ts', 'materials.ts', 'module.ts', 'seat.ts', 'sites.ts', 'system.ts']);
  for (const f of files) {
    const code = text(dir + f);
    assert.ok(!/\.(glb|gltf|png|jpe?g|webp|ktx2|hdr)\b|https?:|assets\.load|fetch\(|PointLight\(|SpotLight\(|Math\.random|Date\.now|performance\.now|addStatic|addSensor|\.physics\b|\.hud\b|\.input\b|'interact'/.test(code), f);
    assert.ok(code.split('\n').length <= 351, f + ' is too long');
  }
});

// ---- wiring

test('28. the wiring adds one import and one entry between roadCraft and anamSignageCraft, and nothing else', () => {
  const name = 'patches/w25_anam_smart_crosswalks_wiring.patch', line = "import { createModule as anamSmartCrosswalks } from '../places/anam_smart_crosswalks/module.ts';", lines = text(name).split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length], [2, 1]);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0]!.replace('roadCraft, anamSignageCraft,', 'roadCraft, anamSmartCrosswalks, anamSignageCraft,'));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('anamSmartCrosswalks')) {
    assert.ok(modules.includes(line));
    assert.match(modules, /roadCraft,(?: \w+,)* anamSmartCrosswalks,(?: \w+,)* anamSignageCraft,/);
    return;
  }
  // The patch goes onto the file as it is now.
  const dir = mkdtempSync(join(tmpdir(), 'w25-crosswalks-'));
  try {
    mkdirSync(join(dir, 'src/app'), { recursive: true });
    writeFileSync(join(dir, 'src/app/modules.ts'), modules);
    execFileSync('git', ['apply', fileURLToPath(new URL(name, ROOT))], { cwd: dir, env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
    assert.ok(readFileSync(join(dir, 'src/app/modules.ts'), 'utf8').includes('campusTransit, roadCraft, anamSmartCrosswalks, anamSignageCraft,'));
  } finally { rmSync(dir, { recursive: true }); }
});

test('29. the group fits the warm-up of details, once the parent names it there', () => {
  if (!text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) return;
  const q = new Group();
  q.name = MODULE_NAME;
  assert.ok(isDeferredDetailRoot(q));
});
