import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, MeshStandardMaterial } from 'three/webgpu';
import type { Services } from '../../src/contracts/loop.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { classifyCampusBuildings } from '../../src/places/campus_arch_detail/classify.ts';
import { buildGothicDetails } from '../../src/places/campus_arch_detail/gothic.ts';
import { buildNightLighting } from '../../src/places/campus_arch_detail/lighting.ts';
import { buildModernDetails } from '../../src/places/campus_arch_detail/modern.ts';
import { buildCampusPlaques } from '../../src/places/campus_arch_detail/plaques.ts';
import type { InstanceRecord } from '../../src/places/campus_arch_detail/classify.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import {
  ATLAS_PX,
  CELL,
  CELL_PX,
  CULL_DISTANCE_M,
  FLORA_SITES,
  FOOTPRINTS,
  IVY_TRELLIS_SITES,
  MAX_DRAW_CALLS,
  MIN_PASSAGE_M,
  MIN_ROAD_CLEARANCE_M,
  MIN_SPOT_CLEARANCE_M,
  MODULE_NAME,
  OPAQUE_CELLS,
  PLANTER_SITES,
  ROCK_SITES,
  STONE_POT_SITES,
  TRELLIS_HEIGHT_M,
  buildBedFlowers,
  buildBoxwoodHedge,
  buildFern,
  buildIvyTrellis,
  buildMossyRock,
  buildPlanterKerb,
  buildStonePot,
  buildWildflowers,
  createCampusFlora,
  createModule,
  paintFloraAtlas,
} from '../../src/places/campus_flora/index.ts';
import type { CampusFloraModule, CellName, FloraKind, FloraSite } from '../../src/places/campus_flora/index.ts';
import { WorldClearanceIndex } from '../../src/places/landmark_craft/clearance.ts';
import { STANDS } from '../../src/places/tripo_heroes/sites.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';

const ROOT_URL = new URL('../../', import.meta.url);

interface RawRoad { kind: string; width: number; drive: boolean; pts: [number, number][] }
interface RawWorld { roads: RawRoad[]; buildings: { id: string; ring: [number, number][] }[]; holes: { id: string; ring: [number, number][] }[] }

const worldText = readFileSync(new URL('public/data/world.json', ROOT_URL), 'utf8');
const nav = readFileSync(new URL('public/data/nav.bin', ROOT_URL));
const raw = JSON.parse(worldText) as RawWorld;
const world: WorldQuery = createWorld(
  JSON.parse(worldText) as WorldFile,
  nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer,
);
const index = new WorldClearanceIndex(world);

type P2 = readonly [number, number];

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

/** Grid over the whole footprint, at most 0.2 m apart, edges included. */
function footprint(s: FloraSite): P2[] {
  const out: P2[] = [];
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  const nu = Math.max(2, Math.ceil((s.halfW * 2) / 0.2));
  const nv = Math.max(2, Math.ceil((s.halfD * 2) / 0.2));
  for (let i = 0; i <= nu; i++) {
    for (let k = 0; k <= nv; k++) {
      const u = -s.halfW + (2 * s.halfW * i) / nu;
      const v = -s.halfD + (2 * s.halfD * k) / nv;
      out.push([s.x + u * cos + v * sin, s.z - u * sin + v * cos]);
    }
  }
  return out;
}
const PRINTS = new Map(FLORA_SITES.map((s) => [s.id, footprint(s)]));
const of = (kind: FloraKind): FloraSite[] => FLORA_SITES.filter((s) => s.kind === kind);

const roadSegments = (keep: (r: RawRoad) => boolean): { a: P2; b: P2; half: number }[] =>
  raw.roads.filter(keep).flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));

/** Smallest distance from a footprint to the edge of any of the given ways. */
function edgeDistance(s: FloraSite, segments: readonly { a: P2; b: P2; half: number }[]): number {
  let best = Infinity;
  const reach = Math.hypot(s.halfW, s.halfD) + 6;
  for (const g of segments) {
    if (segmentDistance(s.x, s.z, g.a, g.b) > g.half + reach) continue;
    for (const [x, z] of PRINTS.get(s.id)!) best = Math.min(best, segmentDistance(x, z, g.a, g.b) - g.half);
  }
  return best;
}

interface Harness {
  readonly services: Services;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly environment: { wetness: number };
  readonly physicsCalls: string[];
}

function harness(x = -216, z = -124): Harness {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 2000);
  camera.position.set(x, 20, z);
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0 };
  const physicsCalls: string[] = [];
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  return { services: { world, scene, camera, environment, physics } as unknown as Services, scene, camera, environment, physicsCalls };
}

async function started(h: Harness): Promise<CampusFloraModule> {
  const mod = createCampusFlora(h.services);
  await mod.init();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };

test('1. campus_flora starts as an independent module and init() is idempotent', async () => {
  const h = harness();
  const mod = createModule(h.services);
  assert.equal(mod.name, 'campus_flora');
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
  mod.dispose();
});

test('2. the catalogue covers all three planter zones, the trail and the stone buildings with unique ids', () => {
  assert.equal(new Set(FLORA_SITES.map((s) => s.id)).size, FLORA_SITES.length);
  for (const zone of ['central_plaza', 'main_hall', 'inchon_hall'] as const) {
    assert.ok(PLANTER_SITES.filter((s) => s.zone === zone).length >= 8, `${zone} needs at least 8 planter segments`);
  }
  assert.ok(ROCK_SITES.length >= 30);
  assert.ok(of('fern').length >= 30 && of('wildflower').length >= 20);
  for (const name of ['본관', '중앙도서관', '법학관 구관']) {
    assert.ok(STONE_POT_SITES.filter((s) => s.building === name).length === 2, `${name} needs a pair of pots`);
    assert.ok(IVY_TRELLIS_SITES.filter((s) => s.building === name).length >= 2, `${name} needs ivy on both sides`);
  }
});

test('3. no footprint enters a building outline of world.json', () => {
  for (const s of FLORA_SITES) {
    for (const [x, z] of PRINTS.get(s.id)!) {
      assert.equal(world.buildingAt(x, z), null, `${s.id} stands in a building`);
      for (const b of raw.buildings) {
        if (Math.abs(b.ring[0]![0] - x) > 160 || Math.abs(b.ring[0]![1] - z) > 160) continue;
        assert.equal(inRing(x, z, b.ring), false, `${s.id} stands in outline ${b.id}`);
      }
    }
  }
});

test('4. pots and trellises stand close to a wall without touching it, everything else keeps 0.5 m', () => {
  for (const s of FLORA_SITES) {
    const d = Math.min(...PRINTS.get(s.id)!.map(([x, z]) => index.buildingDistance(x, z, 8)));
    if (s.kind === 'ivy_trellis') assert.ok(d >= 0.1 && d <= 0.8, `${s.id} wall gap ${d.toFixed(2)} m`);
    else if (s.kind === 'stone_pot') assert.ok(d >= 0.1, `${s.id} wall gap ${d.toFixed(2)} m`);
    else assert.ok(d >= 0.5, `${s.id} wall gap ${d.toFixed(2)} m`);
  }
});

test('5. no footprint enters a terrain hole, water or a room', () => {
  for (const s of FLORA_SITES) {
    for (const [x, z] of PRINTS.get(s.id)!) {
      for (const h of raw.holes) assert.equal(inRing(x, z, h.ring), false, `${s.id} lies in hole ${h.id}`);
      const g = world.ground(x, z);
      assert.ok(g && Number.isFinite(g.y), `${s.id} has no ground`);
      assert.ok(g.surface !== 'water' && g.surface !== 'indoor', `${s.id} stands on ${g.surface}`);
    }
  }
});

test('6. every footprint keeps 1.2 m from every drivable road of world.json', () => {
  const drive = roadSegments((r) => r.drive);
  for (const s of FLORA_SITES) {
    const d = edgeDistance(s, drive);
    assert.ok(d >= MIN_ROAD_CLEARANCE_M, `${s.id} is ${d.toFixed(2)} m from the roadway`);
    assert.ok(index.boxRoadEdgeDistance(s.x, s.z, s.halfW, s.halfD, s.yaw) >= MIN_ROAD_CLEARANCE_M, s.id);
  }
});

test('7. no footprint narrows a footpath, and every mapped path stays at least 1.8 m wide where flora stands', () => {
  const foot = raw.roads.filter((r) => !r.drive && r.kind !== 'corridor');
  const segments = roadSegments((r) => foot.includes(r));
  let beside = 0;
  for (const s of FLORA_SITES) {
    const d = edgeDistance(s, segments);
    assert.ok(d >= 0.1, `${s.id} reaches into a footpath (${d.toFixed(2)} m)`);
    for (const g of segments) {
      if (segmentDistance(s.x, s.z, g.a, g.b) > g.half + 2) continue;
      beside++;
      const free = 2 * Math.min(...PRINTS.get(s.id)!.map(([x, z]) => segmentDistance(x, z, g.a, g.b)));
      assert.ok(free >= MIN_PASSAGE_M, `${s.id} leaves ${free.toFixed(2)} m of path`);
    }
  }
  assert.ok(beside > 100, 'the check must have found the paths');
});

test('8. a passage of 1.8 m stays open beside every item', () => {
  for (const s of FLORA_SITES) {
    const w = index.estimateSidewalkPassage(s.x, s.z, s.halfW, s.halfD, s.yaw);
    assert.ok(w >= MIN_PASSAGE_M, `${s.id} leaves ${w.toFixed(2)} m`);
  }
});

test('9. the drive from 안암오거리 to 참살이길 stays clear', () => {
  for (const s of FLORA_SITES) {
    for (const [x, z] of PRINTS.get(s.id)!) {
      assert.equal(x >= -425 && x <= -395 && z >= 570 && z <= 620, false, `${s.id} blocks the corridor`);
    }
  }
});

test('10. every item keeps 2.2 m from interactions, monuments and hero statues', () => {
  const spots = [
    ...allInteractionPoints().map((p) => ({ id: p.id, x: p.at[0], z: p.at[1] })),
    ...allCampusMonumentSites(),
    ...STANDS,
  ];
  assert.ok(spots.length > 60);
  for (const s of FLORA_SITES) {
    for (const p of spots) {
      const d = Math.min(...PRINTS.get(s.id)!.map(([x, z]) => Math.hypot(x - p.x, z - p.z)));
      assert.ok(d >= MIN_SPOT_CLEARANCE_M, `${s.id} is ${d.toFixed(2)} m from ${p.id}`);
    }
  }
});

test('11. every item keeps 2.2 m from campus_arch_detail pieces at its own height', () => {
  const buildings = classifyCampusBuildings(world);
  const lists: (readonly InstanceRecord[])[] = [
    ...(Object.values(buildGothicDetails(buildings, world)) as (readonly InstanceRecord[])[]),
    ...(Object.values(buildModernDetails(buildings, world)) as (readonly InstanceRecord[])[]),
    ...(Object.values(buildNightLighting(buildings)) as (readonly InstanceRecord[])[]),
    buildCampusPlaques(buildings).frameInstances,
  ];
  const records = lists.flat();
  assert.ok(records.length > 5000);
  const height: Readonly<Record<FloraKind, number>> = { planter: 1, rock: 1, fern: 1, wildflower: 1, stone_pot: 1.4, ivy_trellis: TRELLIS_HEIGHT_M };
  for (const s of FLORA_SITES) {
    const y = s.deckY ?? world.ground(s.x, s.z)!.y;
    for (const r of records) {
      if (r.maxY < y || r.minY > y + height[s.kind]) continue;
      const d = Math.hypot(r.worldX - s.x, r.worldZ - s.z);
      assert.ok(d >= MIN_SPOT_CLEARANCE_M, `${s.id} is ${d.toFixed(2)} m from a detail of ${r.buildingId}`);
    }
  }
});

test('12. solid items do not overlap each other', () => {
  const solid = FLORA_SITES.filter((s) => s.kind !== 'fern' && s.kind !== 'wildflower');
  for (const a of solid) {
    const sin = Math.sin(a.yaw);
    const cos = Math.cos(a.yaw);
    for (const b of solid) {
      if (a === b || Math.hypot(a.x - b.x, a.z - b.z) > 4) continue;
      for (const [x, z] of PRINTS.get(b.id)!) {
        const dx = x - a.x;
        const dz = z - a.z;
        const inside = Math.abs(dx * cos - dz * sin) < a.halfW - 0.03 && Math.abs(dx * sin + dz * cos) < a.halfD - 0.03;
        assert.equal(inside, false, `${a.id} overlaps ${b.id}`);
      }
    }
  }
});

test('13. boulders and undergrowth line both sides of 다람쥐길 near the squirrel statue', () => {
  const trail = roadSegments((r) => !r.drive).filter((g) => [g.a, g.b].every(([x, z]) => x > -252 && x < -176 && z > -170 && z < -114));
  const sides = { left: 0, right: 0 };
  for (const s of [...ROCK_SITES, ...of('fern'), ...of('wildflower')]) {
    let best = Infinity;
    let side = 0;
    for (const g of trail) {
      const d = segmentDistance(s.x, s.z, g.a, g.b);
      if (d >= best) continue;
      best = d;
      side = (g.b[0] - g.a[0]) * (s.z - g.a[1]) - (g.b[1] - g.a[1]) * (s.x - g.a[0]);
    }
    assert.ok(best <= 4, `${s.id} is ${best.toFixed(1)} m from the trail`);
    if (side > 0) sides.left++;
    else sides.right++;
  }
  assert.ok(sides.left >= 20 && sides.right >= 20, JSON.stringify(sides));
  assert.ok(ROCK_SITES.some((s) => Math.hypot(s.x + 216.2, s.z + 124.2) < 12), 'no boulder near the statue');
});

test('14. foot heights follow the ground, or the deck of the landmark where it is higher', async () => {
  const mod = await started(harness());
  for (const { site, y } of mod.system!.placements) {
    const heights = PRINTS.get(site.id)!.map(([x, z]) => world.ground(x, z)!.y);
    if (site.deckY !== undefined) {
      assert.equal(y, site.deckY);
      const rise = y - world.terrainHeight(site.x, site.z);
      assert.ok(rise > 0 && rise < 1.4, `${site.id} deck is ${rise.toFixed(2)} m above the terrain`);
    } else {
      assert.ok(y <= Math.max(...heights) + 0.02 && y >= Math.min(...heights) - 0.02, `${site.id} floats or sinks`);
      // The stone skirt reaches 0.45 m down.
      if (site.kind === 'planter' || site.kind === 'stone_pot') assert.ok(y - Math.min(...heights) < 0.42, `${site.id} shows a gap`);
    }
  }
  mod.dispose();
});

test('15. budget: at most 8 instanced draw calls, no point light, no shadow casting, no collider', async () => {
  const h = harness();
  const mod = await started(h);
  let draws = 0;
  h.scene.traverse((o) => {
    assert.notEqual((o as { isLight?: boolean }).isLight, true, 'no light of any kind');
    assert.equal(o.castShadow, false, `${o.name} casts a shadow`);
    if (!(o instanceof Mesh)) return;
    assert.ok(o instanceof InstancedMesh, `${o.name} is not instanced`);
    draws++;
  });
  assert.ok(draws > 0 && draws <= MAX_DRAW_CALLS && MAX_DRAW_CALLS === 8);
  const st = mod.system!.stats();
  assert.equal(st.drawCalls, draws);
  assert.equal(st.pointLightCount, 0);
  assert.equal(st.colliderCount, 0);
  mod.frame!.stream!(FRAME);
  mod.frame!.animate!(FRAME);
  mod.dispose();
  assert.deepEqual(h.physicsCalls, [], 'the module must never touch physics');
});

test('16. culling draws exactly the items within 130 m on the ground plane', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const h = harness();
  const mod = await started(h);
  const m = new Matrix4();
  const p = new Vector3();
  for (const [x, z] of [[-216, -124], [-90, -88], [10, -30], [-300, -100], [-120, -70]] as const) {
    h.camera.position.set(x, 900, z);
    mod.frame!.stream!(FRAME);
    const want = FLORA_SITES.filter((s) => Math.hypot(s.x - x, s.z - z) <= CULL_DISTANCE_M).map((s) => s.id).sort();
    assert.deepEqual(mod.system!.visiblePlacements().map((q) => q.site.id).sort(), want);
    for (const mesh of mod.system!.meshes) {
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        p.setFromMatrixPosition(m);
        assert.ok(Math.hypot(p.x - x, p.z - z) <= CULL_DISTANCE_M + 0.01, mesh.name);
        assert.ok(mesh.boundingSphere!.containsPoint(p), `${mesh.name} bounds miss an instance`);
      }
    }
  }
  h.camera.position.set(900, 5, 900);
  mod.frame!.stream!(FRAME);
  assert.equal(mod.system!.stats().visibleDrawCalls, 0);
  assert.ok(mod.system!.meshes.every((q) => !q.visible));
  h.camera.position.set(-216, 5, -124);
  mod.frame!.stream!(FRAME);
  assert.ok(mod.system!.stats().visibleInstances > 100, 'items must come back');
  mod.dispose();
});

test('17. buffers are uploaded only when the visible set changes', async () => {
  const h = harness();
  const mod = await started(h);
  const versions = (): number[] => mod.system!.meshes.map((q) => q.instanceMatrix.version);
  const before = versions();
  mod.frame!.stream!(FRAME);
  h.camera.position.x += 0.001;
  mod.frame!.stream!(FRAME);
  assert.deepEqual(versions(), before);
  h.camera.position.set(-60, 5, -80);
  mod.frame!.stream!(FRAME);
  assert.notDeepEqual(versions(), before);
  mod.dispose();
});

test('18. geometry is finite, within its footprint and light enough', () => {
  const build: readonly (readonly [() => BufferGeometry, FloraKind, number])[] = [
    [buildPlanterKerb, 'planter', 0.42],
    [buildBoxwoodHedge, 'planter', 1.1],
    [buildBedFlowers, 'planter', 1.1],
    [buildMossyRock, 'rock', 0.6],
    [buildFern, 'fern', 0.6],
    [buildWildflowers, 'wildflower', 0.6],
    [buildStonePot, 'stone_pot', 1.55],
    [buildIvyTrellis, 'ivy_trellis', TRELLIS_HEIGHT_M + 0.1],
  ];
  for (const [make, kind, h] of build) {
    const [w, d] = FOOTPRINTS[kind];
    const g = make();
    for (const name of ['position', 'normal', 'uv', 'color'] as const) {
      for (const v of g.getAttribute(name).array) assert.ok(Number.isFinite(v), `${g.name}.${name}`);
    }
    const b = g.boundingBox!;
    const e = 1e-4; // positions are stored as 32-bit floats
    assert.ok(b.min.x >= -w - e && b.max.x <= w + e && b.min.z >= -d - e && b.max.z <= d + e, `${g.name} ${JSON.stringify(b)}`);
    assert.ok(b.min.y <= 0.36 && b.max.y <= h + e, `${g.name} height ${b.max.y}`);
    assert.ok(g.index!.count / 3 <= 1400, `${g.name} has ${g.index!.count / 3} triangles`);
    g.dispose();
  }
});

test('19. the atlas is deterministic; stone is closed, leaf cards have cut-out edges', () => {
  const a = paintFloraAtlas();
  assert.deepEqual(a, paintFloraAtlas());
  assert.equal(a.length, ATLAS_PX * ATLAS_PX * 4);
  for (const name of Object.keys(CELL) as CellName[]) {
    const x0 = (CELL[name] % 4) * CELL_PX;
    const y0 = Math.floor(CELL[name] / 4) * CELL_PX;
    let solid = 0;
    for (let y = 0; y < CELL_PX; y++) for (let x = 0; x < CELL_PX; x++) if (a[((y0 + y) * ATLAS_PX + x0 + x) * 4 + 3] === 255) solid++;
    const share = solid / (CELL_PX * CELL_PX);
    if (OPAQUE_CELLS.includes(name)) assert.equal(share, 1, name);
    else assert.ok(share > 0.1 && share < 0.85, `${name} covers ${share.toFixed(2)}`);
  }
});

test('20. rain darkens the shared material and dry weather restores it', async () => {
  const h = harness();
  const mod = await started(h);
  const mat = mod.system!.meshes[0]!.material as MeshStandardMaterial;
  const dry = [mat.roughness, mat.color.r];
  h.environment.wetness = 1;
  mod.frame!.animate!(FRAME);
  assert.ok(mat.roughness < dry[0]! - 0.3 && mat.color.r < dry[1]!);
  h.environment.wetness = 0;
  mod.frame!.animate!(FRAME);
  assert.deepEqual([mat.roughness, mat.color.r], dry);
  mod.dispose();
});

test('21. dispose() frees every resource once, detaches the scene group and may be repeated', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const freed = new Map<object, number>();
  const mat = sys.meshes[0]!.material as MeshStandardMaterial;
  const resources = [...sys.meshes, ...sys.meshes.map((q) => q.geometry), mat, mat.map!];
  assert.equal(new Set(sys.meshes.map((q) => q.material)).size, 1);
  for (const r of resources) {
    (r as { addEventListener(type: 'dispose', f: () => void): void }).addEventListener('dispose', () => freed.set(r, (freed.get(r) ?? 0) + 1));
  }
  mod.dispose();
  mod.dispose();
  sys.dispose();
  assert.equal(freed.size, resources.length);
  assert.ok([...freed.values()].every((n) => n === 1));
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed);
  mod.frame!.stream!(FRAME);
  mod.frame!.animate!(FRAME);
  await mod.init();
  assert.equal(h.scene.children.length, 1, 'the module can start again');
  mod.dispose();
});

test('22. campusFlora is wired into src/app/modules.ts right after campusArchDetail', () => {
  const mods = readFileSync(new URL('src/app/modules.ts', ROOT_URL), 'utf8');
  assert.ok(mods.includes("import { createModule as campusFlora } from '../places/campus_flora/module.ts';"));
  assert.ok(mods.includes('campusArchDetail, campusFlora, landmarkCraft'));
});
