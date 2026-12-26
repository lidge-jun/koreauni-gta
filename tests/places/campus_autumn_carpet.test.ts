/** GameModule campus_autumn_carpet against the real map, the trees, streets and doors of the city, and the ground mesh that the city draws. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Color, InstancedMesh, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { float, positionGeometry, positionLocal, positionWorld } from 'three/tsl';
import type { CityIndex } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { onSteps } from '../../src/city/ground/markings.ts';
import { buildGround, NEAR } from '../../src/city/ground/mesh.ts';
import { beforeDoor } from '../../src/city/props/furniture.ts';
import { blockedArea, treesOf } from '../../src/city/props/plants.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { site as PLAZA } from '../../src/places/campus/generated/central_plaza.ts';
import { toGame } from '../../src/places/campus/landmark.ts';
import {
  AUTUMN_ORANGE, AutumnCarpetSystem, BED_MARK, buildPatch, buildWindLeaf, CARPET_SITES, createCampusAutumnCarpet, createMaterials, createModule, CULL_DISTANCE_M, DISTRICT_LABELS, DRY_BROWN, GINKGO_GOLD,
  GINKGO_LEAF, KERB_HEIGHT_M, LEAF_REACH, LIE_HIGH_M, LIE_LOW_M, MAPLE_CRIMSON, MAPLE_LEAF, MAX_DRAW_CALLS, MAX_SLOPE_DEG, MAX_TRIANGLES, MODULE_NAME, nextAngle, PATCH_RADIUS_M, PATCH_TRIANGLES, placeCarpet,
  placeCarpets, planeAt, SWIRL, TREE_REACH_M, TURNS, WET_CALM, WET_ROUGHNESS, WIND_LEAVES_PER_SITE, WIND_LOOP_S,
} from '../../src/places/campus_autumn_carpet/index.ts';
import type { CampusAutumnCarpetModule, CarpetSite, District, P2 } from '../../src/places/campus_autumn_carpet/index.ts';
import { FLORA_SITES } from '../../src/places/campus_flora/index.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
type Num = readonly number[];
let city: CityIndex | null = null;
const index = (): CityIndex => (city ??= loadIndex(world));

// ---- geometry of the map, written out here so that the module does not check itself

function inRing(x: number, z: number, ring: readonly (readonly number[])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]! as [number, number];
    const [bx, bz] = ring[j]! as [number, number];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
function toSegment(x: number, z: number, a: Num, b: Num): number {
  const [dx, dz] = [b[0]! - a[0]!, b[1]! - a[1]!];
  const q = dx * dx + dz * dz;
  const t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (z - a[1]!) * dz) / q)) : 0;
  return Math.hypot(x - a[0]! - t * dx, z - a[1]! - t * dz);
}
const toEdge = (x: number, z: number, ring: readonly Num[]): number => ring.reduce((d, a, i) => Math.min(d, toSegment(x, z, a, ring[(i + 1) % ring.length]!)), Infinity);
const middleOf = (s: CarpetSite): P2 => [s.patches.reduce((n, p) => n + p[0], 0) / s.patches.length, s.patches.reduce((n, p) => n + p[1], 0) / s.patches.length];
/** The middle of a patch and points round it, out to its farthest leaf. */
const spots = ([x, z]: P2): P2[] => [[x, z], ...Array.from({ length: 24 }, (_, i): P2 => { const r = i % 2 ? PATCH_RADIUS_M : PATCH_RADIUS_M / 2; return [x + Math.cos((i / 24) * Math.PI * 2) * r, z + Math.sin((i / 24) * Math.PI * 2) * r]; })];

/** The ground as the city draws it close up: raised pavements, kerbs and the stone borders of lawns. Height and material of what lies on top. */
interface Tri { readonly p: readonly Num[]; readonly material: string }
const GROUND = new Map<string, Map<string, Tri[]>>();
function drawnGround(x: number, z: number): { y: number; material: string } | null {
  let best: { y: number; material: string } | null = null;
  // Borders of a chunk reach a little into the next one.
  for (const key of new Set([[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([a, b]) => chunkOf(x + a!, z + b!)))) {
    let squares = GROUND.get(key);
    if (!squares) {
      GROUND.set(key, squares = new Map());
      const b = new Builder([0, 0, 0], false);
      const [cx, cz] = key.split('_').map(Number);
      buildGround(index(), cx!, cz!, b, { ...NEAR, edging: true });
      for (const part of [...b.finish(false).parts, ...b.finish(true).parts]) for (let i = 0; i < part.index.length; i += 3) {
        const p = [0, 1, 2].map((k) => Array.from(part.position.subarray(part.index[i + k]! * 3, part.index[i + k]! * 3 + 3)));
        const [xs, zs] = [p.map((q) => q[0]!), p.map((q) => q[2]!)];
        for (let a = Math.floor(Math.min(...xs)); a <= Math.max(...xs); a++) for (let c = Math.floor(Math.min(...zs)); c <= Math.max(...zs); c++) {
          const list = squares.get(a + ' ' + c);
          if (list) list.push({ p, material: part.material }); else squares.set(a + ' ' + c, [{ p, material: part.material }]);
        }
      }
    }
    for (const { p: [a, b, c], material } of squares.get(Math.floor(x) + ' ' + Math.floor(z)) ?? []) {
      const det = (b![2]! - c![2]!) * (a![0]! - c![0]!) + (c![0]! - b![0]!) * (a![2]! - c![2]!);
      if (Math.abs(det) < 1e-10) continue;
      const u = ((b![2]! - c![2]!) * (x - c![0]!) + (c![0]! - b![0]!) * (z - c![2]!)) / det;
      const v = ((c![2]! - a![2]!) * (x - c![0]!) + (a![0]! - c![0]!) * (z - c![2]!)) / det;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = u * a![1]! + v * b![1]! + (1 - u - v) * c![1]!;
      if (best === null || y > best.y) best = { y, material };
    }
  }
  return best;
}

// ---- the shaders, worked out for one corner or one point

interface AnyNode {
  readonly uuid: string; readonly type?: string; readonly constructor: { readonly name: string }; readonly op?: string; readonly method?: string; readonly components?: string; readonly value?: unknown;
  readonly _attributeName?: string; readonly node?: AnyNode; readonly nodes?: AnyNode[]; readonly rawInputs?: AnyNode[]; readonly aNode?: AnyNode; readonly bNode?: AnyNode; readonly cNode?: AnyNode;
  readonly condNode?: AnyNode; readonly ifNode?: AnyNode; readonly elseNode?: AnyNode;
}
interface Point { readonly attributes: Readonly<Record<string, Num>>; /** place after the matrix of the instance */ readonly local: Num; readonly at?: Num }
const idOf = (n: unknown): string => (n as AnyNode).uuid;
/** The generator behind hash() of three.js. */
function hash32(v: number): number {
  const state = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0;
  const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737) >>> 0;
  return (((word >>> 22) ^ word) >>> 0) / 4294967296;
}
function shade(node: unknown, point: Point): Num {
  const known = new Map<string, Num>([[idOf(positionLocal), point.local], [idOf(positionGeometry), point.attributes.position!], ...(point.at ? [[idOf(positionWorld), point.at] as const] : [])]);
  const run = (n: AnyNode): Num => {
    const old = known.get(n.uuid);
    if (old) return old;
    const v = work(n);
    known.set(n.uuid, v);
    return v;
  };
  const each = (f: (...v: number[]) => number, ...args: (AnyNode | undefined)[]): Num => {
    const v = args.map((a) => run(a!));
    return Array.from({ length: Math.max(...v.map((q) => q.length)) }, (_, i) => f(...v.map((q) => q[q.length === 1 ? 0 : i]!)));
  };
  const soft = (e: number, f: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - e) / (f - e))); return t * t * (3 - 2 * t); };
  const work = (n: AnyNode): Num => {
    const kind = n.constructor.name;
    if (kind === 'AttributeNode') return point.attributes[n._attributeName!]!;
    if (kind === 'VaryingNode' || kind === 'SubBuildNode') return run(n.node!);
    if (kind === 'ConvertNode') return run(n.node!).map((v) => (/uint/.test(String((n as { convertTo?: string }).convertTo)) ? Math.trunc(v) : v));
    if (kind === 'UniformNode' || kind === 'ConstNode') return typeof n.value === 'number' ? [n.value] : (n.value as { toArray(): number[] }).toArray();
    if (kind === 'SplitNode') { const v = run(n.node!); return [...n.components!].map((c) => v['xyzw'.indexOf(c)]!); }
    if (kind === 'JoinNode') return n.nodes!.flatMap(run);
    if (kind === 'ConditionalNode') return run(run(n.condNode!)[0] ? n.ifNode! : n.elseNode!);
    if (kind === 'ShaderCallNodeInternal' && n.rawInputs?.length === 1) return run(n.rawInputs[0]!).map(hash32);
    if (kind === 'OperatorNode') {
      if (n.op === '||') return run(n.aNode!)[0] ? [1] : run(n.bNode!);
      if (n.op === '!') return [run(n.aNode!)[0] ? 0 : 1];
      return each({ '+': (a: number, b: number) => a + b, '-': (a: number, b: number) => a - b, '*': (a: number, b: number) => a * b, '/': (a: number, b: number) => a / b, '>': (a: number, b: number) => (a > b ? 1 : 0) }[n.op!]!, n.aNode, n.bNode);
    }
    if (kind === 'MathNode') {
      const { aNode: a, bNode: b, cNode: c } = n;
      switch (n.method) {
        case 'length': return [Math.hypot(...run(a!))];
        case 'normalize': { const v = run(a!); const l = Math.hypot(...v); return v.map((q) => q / l); }
        case 'cross': { const [[px, py, pz], [qx, qy, qz]] = [run(a!), run(b!)] as unknown as [[number, number, number], [number, number, number]]; return [py * qz - pz * qy, pz * qx - px * qz, px * qy - py * qx]; }
        // Seen from close by.
        case 'fwidth': return run(a!).map(() => 0);
        case 'mix': return each((p, q, t) => p * (1 - t) + q * t, a, b, c);
        case 'smoothstep': return each(soft, a, b, c);
        case 'step': return each((e, x) => (x < e ? 0 : 1), a, b);
        case 'clamp': return each((x, lo, hi) => Math.min(hi, Math.max(lo, x)), a, b, c);
        case 'atan': return each(Math.atan2, a, b);
        case 'min': case 'max': case 'pow': return each(Math[n.method], a, b);
        case 'oneMinus': return each((x) => 1 - x, a);
        case 'fract': return each((x) => x - Math.floor(x), a);
        case 'sin': case 'cos': case 'abs': case 'floor': return each(Math[n.method], a);
      }
      throw new Error('no rule for ' + n.method);
    }
    throw new Error('no rule for ' + kind);
  };
  return run(node as AnyNode);
}
const matrix = new Matrix4();
/** A corner of an instance as the shader receives it. */
function pointOf(mesh: InstancedMesh, i: number, corner: number, at?: Num): Point {
  const attributes = Object.fromEntries(Object.entries(mesh.geometry.attributes).map(([k, a]) => [k, Array.from({ length: a.itemSize }, (_, c) => a.getComponent((a as { isInstancedBufferAttribute?: boolean }).isInstancedBufferAttribute ? i : corner, c))]));
  mesh.getMatrixAt(i, matrix);
  return { attributes, local: new Vector3().fromArray(attributes.position!).applyMatrix4(matrix).toArray(), at };
}

interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: Record<string, unknown>; readonly touched: string[] }
function harness(x = 10.8, z = -1, of: WorldQuery = world): Harness {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 2000);
  camera.position.set(x, 5, z);
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0, timeScale: 1 };
  const touched: string[] = [];
  const never = (what: string): unknown => new Proxy({}, { get: (_t, k) => { touched.push(what + '.' + String(k)); return () => undefined; }, set: (_t, k) => { touched.push(what + '.' + String(k)); return true; } });
  const services = { world: of, scene, camera, environment, physics: never('physics'), assets: never('assets'), hud: never('hud'), input: never('input'), events: never('events'), places: never('places'), entities: never('entities'), save: never('save') } as unknown as Services;
  return { services, scene, camera, environment, touched };
}
async function started(h: Harness): Promise<CampusAutumnCarpetModule> {
  const mod = createCampusAutumnCarpet(h.services);
  await mod.init();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const frame = (mod: CampusAutumnCarpetModule, frameDt = 1 / 60): void => { mod.frame!.stream!({ ...FRAME, frameDt }); mod.frame!.animate!({ ...FRAME, frameDt }); };
const layer = (sys: AutumnCarpetSystem, name: 'carpet' | 'wind'): InstancedMesh => sys.meshes.find((m) => m.name === MODULE_NAME + '.' + name)!;

/** Every corner that lies on the ground, of all carpets. */
interface Lying { readonly site: CarpetSite; readonly x: number; readonly y: number; readonly z: number; readonly up: number }
let lyingCorners: Lying[] | null = null;
function lying(): Lying[] {
  if (lyingCorners) return lyingCorners;
  const sys = new AutumnCarpetSystem({ scene: new Scene(), world });
  const mesh = layer(sys, 'carpet');
  const out: Lying[] = [];
  let i = 0;
  for (const c of sys.placements) for (const p of c.patches) {
    for (let k = 0; k < mesh.geometry.getAttribute('position').count; k++) {
      const [x, y, z] = shade(sys.materials.carpetPlace, pointOf(mesh, i, k));
      out.push({ site: c.site, x: x!, y: y!, z: z!, up: p.up[1] });
    }
    i++;
  }
  sys.dispose();
  return (lyingCorners = out);
}

test('1. the module starts on its own and init() is idempotent', async () => {
  const h = harness();
  const mod = createModule(h.services) as CampusAutumnCarpetModule;
  assert.equal(mod.name, 'campus_autumn_carpet');
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.length, 1);
  const root = h.scene.children[0]!;
  assert.deepEqual([root.name, root.type, ...root.position.toArray()], ['campus_autumn_carpet', 'Group', 0, 0, 0]);
  assert.equal(mod.system!.placements.length, CARPET_SITES.length, 'every carpet finds its ground');
  assert.equal(mod.system!.stats().patches, CARPET_SITES.reduce((n, s) => n + s.patches.length, 0), 'every patch finds its ground');
  mod.dispose();
});

test('2. 14 to 16 carpets in all ten districts, each in its part of the map', () => {
  assert.ok(CARPET_SITES.length >= 14 && CARPET_SITES.length <= 16);
  assert.equal(new Set(CARPET_SITES.map((s) => s.id)).size, CARPET_SITES.length);
  assert.equal(new Set(CARPET_SITES.map((s) => s.label)).size, CARPET_SITES.length);
  assert.deepEqual(new Set(CARPET_SITES.map((s) => s.district)), new Set(Object.keys(DISTRICT_LABELS)));
  const box: Readonly<Record<District, readonly [number, number, number, number]>> = {
    central_plaza: [-140, -140, 30, 35], main_gate: [-40, -20, 40, 50], main_hall: [-175, -175, -85, -75], minju_plaza: [-252, 56, -68, 240], squirrel_trail: [-225, -210, -145, -115],
    inchon_hill: [-330, -190, -245, -70], aegi_woods: [-660, 430, -560, 530], hana_square: [-800, 300, -600, 430], anam_ro: [-480, -30, 80, 700], chamsari: [-460, 200, -380, 640],
  };
  for (const s of CARPET_SITES) { const [x, z] = middleOf(s); const b = box[s.district]; assert.ok(x > b[0] && z > b[1] && x < b[2] && z < b[3], s.id + ' at ' + x.toFixed(1) + ', ' + z.toFixed(1)); }
  CARPET_SITES.forEach((a, i) => CARPET_SITES.slice(i + 1).forEach((b) => { const [p, q] = [middleOf(a), middleOf(b)]; assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) > 12, a.id + ' and ' + b.id); }));
  // 안암로 runs beside its carpet, and both carpets of 참살이길 lie at an end of 고려대로24길.
  const near = (id: string, name: string, most: number): void => { const [x, z] = middleOf(CARPET_SITES.find((s) => s.id === id)!); const d = Math.min(...file.roads.filter((r) => r.name?.replace(/\s/g, '') === name).flatMap((r) => r.pts.slice(1).map((q, i) => toSegment(x, z, r.pts[i]!, q)))); assert.ok(d < most, id + ' is ' + d.toFixed(1) + ' m from ' + name); };
  near('anam_ro', '안암로', 14);
  near('chamsari_north', '고려대로24길', 25);
  near('chamsari_south', '고려대로24길', 25);
  near('squirrel_trail', '다람쥐길', 9);
});

test('3. every carpet belongs to a ginkgo or maple of the city, and no leaf is farther than 4 m from its trunk', () => {
  assert.equal(TREE_REACH_M, 4);
  const kinds = { ginkgo: 'treeB', maple: 'treeA' } as const;
  for (const s of CARPET_SITES) {
    const tree = treesOf(index(), chunkOf(s.tree.x, s.tree.z)).find((t) => Math.hypot(t.x - s.tree.x, t.z - s.tree.z) < 0.01);
    assert.ok(tree, s.id + ' has no tree');
    assert.equal(tree.name, kinds[s.tree.kind], s.id);
    assert.ok(s.tree.kind === 'maple' ? s.maple > 0.7 : s.maple < 0.3, s.id + ' has the leaves of another tree');
    for (const p of s.patches) assert.ok(Math.hypot(p[0] - tree.x, p[1] - tree.z) - PATCH_RADIUS_M > 0.15 * tree.scale, s.id + ' lies in the trunk');
  }
  let far = 0;
  for (const v of lying()) far = Math.max(far, Math.hypot(v.x - v.site.tree.x, v.z - v.site.tree.z));
  assert.ok(far <= TREE_REACH_M && far > 3, far.toFixed(2) + ' m');
  assert.ok(CARPET_SITES.some((s) => s.tree.kind === 'maple') && CARPET_SITES.some((s) => s.tree.kind === 'ginkgo'));
});

test('4. no leaf lies on a carriageway or its kerb', () => {
  const roads = world.roads.filter((r) => !r.tunnel && !/^(footway|pedestrian|path|steps|sidewalk|crossing|cycleway|corridor)$/.test(r.kind));
  let least = Infinity;
  for (const v of lying()) for (const r of roads) for (let i = 1; i < r.points.length; i++) {
    const [a, b] = [r.points[i - 1]!, r.points[i]!];
    if (Math.min(a.x, b.x) > v.x + 15 || Math.max(a.x, b.x) < v.x - 15 || Math.min(a.z, b.z) > v.z + 15 || Math.max(a.z, b.z) < v.z - 15) continue;
    const d = toSegment(v.x, v.z, [a.x, a.z], [b.x, b.z]) - r.width / 2;
    if (d < least) least = d;
    assert.ok(d > 0.16, v.site.id + ' is ' + d.toFixed(2) + ' m from ' + (r.name ?? r.id));
  }
  assert.ok(least < 2, 'the carpets of the avenues are near, ' + least.toFixed(2));
});

test('5. no leaf lies in a house, against a wall or before a door', () => {
  for (const s of CARPET_SITES) for (const p of s.patches) {
    for (const [x, z] of spots(p)) {
      assert.equal(world.buildingAt(x, z), null, s.id);
      assert.equal(beforeDoor(index(), x, z, 0.1), false, s.id + ' lies before a door');
    }
    for (const b of file.buildings) if (Math.abs(b.ring[0]![0] - p[0]) < 250 && Math.abs(b.ring[0]![1] - p[1]) < 250) assert.ok(toEdge(p[0], p[1], b.ring) - PATCH_RADIUS_M > 0.6, s.id + ' touches ' + (b.name ?? b.id));
  }
});

test('6. water, steps, sports grounds, car parks and openings of the terrain stay free', () => {
  for (const s of CARPET_SITES) for (const p of s.patches) for (const [x, z] of spots(p)) {
    const g = world.ground(x, z);
    assert.ok(g && ['stone', 'sidewalk', 'grass', 'dirt'].includes(g.surface), s.id + ' lies on ' + g?.surface);
    assert.ok(!file.holes.some((h) => inRing(x, z, h.ring)), s.id + ' lies over an opening');
    assert.equal(onSteps(index(), x, z, 0.4), false, s.id + ' lies on steps');
    assert.equal(blockedArea(index(), x, z), false, s.id);
  }
});

test('7. the deck of 중앙광장 and the planters of campus_flora cover no carpet', () => {
  const rings = PLAZA.floors.map((f) => f.ring.map(([x, z]) => toGame(PLAZA, x!, z!)));
  // The deck begins right outside the opening of the terrain, so some floor has to be found there.
  assert.ok(rings.some((r) => inRing(2.36, -30.06, r)), 'the floors are somewhere else');
  for (const site of CARPET_SITES) for (const p of site.patches) {
    for (const [x, z] of spots(p)) assert.ok(!rings.some((r) => inRing(x, z, r)), site.id + ' lies under the plaza');
    for (const f of FLORA_SITES) {
      const [dx, dz] = [p[0] - f.x, p[1] - f.z];
      const [u, v] = [dx * Math.cos(f.yaw) - dz * Math.sin(f.yaw), dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw)];
      assert.ok(Math.hypot(Math.max(0, Math.abs(u) - f.halfW), Math.max(0, Math.abs(v) - f.halfD)) > PATCH_RADIUS_M, site.id + ' lies under ' + f.id);
    }
  }
});

test('8. carpets lie on level paving and the rim of lawns, on one side of every kerb and stone border', () => {
  assert.equal(MAX_SLOPE_DEG, 10);
  for (const s of CARPET_SITES) {
    let paved = 0;
    for (const p of s.patches) {
      const n = world.ground(...p)!.normal;
      assert.ok((Math.acos(n.y) * 180) / Math.PI <= MAX_SLOPE_DEG, s.id + ' is too steep');
      const below = spots(p).map(([x, z]) => drawnGround(x, z)!);
      if (below[0]!.material !== 'grass') paved++;
      for (const g of below) assert.ok(['sidewalk', 'stonePaving', 'brickPaving', 'granite', 'grass'].includes(g.material), s.id + ' touches ' + g.material);
    }
    // Beside 다람쥐길 the paving is narrow, and most of its leaves lie on the rim of the lawn.
    assert.ok(paved / s.patches.length > (s.id === 'squirrel_trail' ? 0.3 : 0.49), s.id + ' hides in the grass: ' + paved + ' of ' + s.patches.length);
    assert.ok(s.patches.length >= 12, s.id + ' is no carpet');
    assert.ok(s.lift === 0 || s.lift === KERB_HEIGHT_M);
  }
  assert.equal(CARPET_SITES.filter((s) => s.lift === KERB_HEIGHT_M).length, 3, 'the avenues have raised pavements');
});

test('9. every corner of every lying leaf is 0.015 to 0.025 m above the ground that the city draws', () => {
  assert.deepEqual([LIE_LOW_M, LIE_HIGH_M], [0.015, 0.025]);
  let [low, high] = [Infinity, -Infinity];
  for (const v of lying()) {
    const g = drawnGround(v.x, v.z);
    assert.ok(g, v.site.id + ' hangs over nothing');
    const gap = (v.y - g.y) * v.up;
    low = Math.min(low, gap);
    high = Math.max(high, gap);
    assert.ok(gap >= LIE_LOW_M && gap <= LIE_HIGH_M, v.site.id + ' is ' + (gap * 1000).toFixed(1) + ' mm above the ground');
  }
  assert.ok(lying().length > 40_000 && high - low > 0.004, 'heights ' + low.toFixed(4) + ' to ' + high.toFixed(4));
});

test('10. every patch takes the normal of its ground, and no two patches of a carpet share a height', () => {
  const sys = new AutumnCarpetSystem({ scene: new Scene(), world });
  const mesh = layer(sys, 'carpet');
  const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()];
  let tilted = 0;
  let i = 0;
  for (const c of sys.placements) {
    for (const p of c.patches) {
      mesh.getMatrixAt(i++, matrix);
      matrix.extractBasis(x, y, z);
      const n = world.ground(p.at[0], p.at[2])!.normal;
      assert.ok(y.distanceTo(n as Vector3) < 1e-6, c.site.id + ' does not follow the slope');
      assert.ok(Math.abs(x.dot(y)) + Math.abs(y.dot(z)) + Math.abs(z.dot(x)) < 1e-6 && Math.abs(matrix.determinant() - 1) < 1e-5, c.site.id + ' is bent or mirrored');
      if (n.y < 0.9985) tilted++;
    }
    c.site.patches.forEach((a, k) => c.site.patches.slice(k + 1).forEach((b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.45, c.site.id + ' has two patches in one place')));
  }
  assert.ok(tilted > 60, 'most of the campus slopes, ' + tilted);
  sys.dispose();
});

test('11. leaves have real outlines: a split fan and five points, five triangles each, facing up', () => {
  const area = (l: typeof GINKGO_LEAF): number[] => Array.from({ length: l.length / 3 }, (_, i) => { const [a, b, c] = l.slice(i * 3, i * 3 + 3) as [typeof l[0], typeof l[0], typeof l[0]]; return ((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)) / 2; });
  for (const l of [GINKGO_LEAF, MAPLE_LEAF]) { assert.equal(l.length, 15); assert.ok(area(l).every((a) => a > 1e-3), 'a triangle looks down or is empty'); }
  const covers = (l: typeof GINKGO_LEAF, x: number, z: number): boolean => area(l).some((_, i) => inRing(x, z, l.slice(i * 3, i * 3 + 3).map((c) => [c.x, c.z])));
  // Ginkgo: broad above, open in the middle of the edge, and narrow at the stalk.
  assert.ok(covers(GINKGO_LEAF, 0.2, 0.3) && covers(GINKGO_LEAF, -0.2, 0.3) && !covers(GINKGO_LEAF, 0, 0.35));
  const width = (z: number): number => { const xs = Array.from({ length: 241 }, (_, i) => (i - 120) / 160).filter((x) => covers(GINKGO_LEAF, x, z)); return xs.length ? Math.max(...xs) - Math.min(...xs) : 0; };
  assert.ok(width(0.06) > 0.95 && width(-0.2) < 0.5 && width(-0.45) < 0.1 && width(-0.45) > 0);
  // Maple: the outline has five points with notches between them.
  const rim = Array.from({ length: 360 }, (_, i) => { const a = (i * Math.PI) / 180; let r = 0; while (r < 0.8 && covers(MAPLE_LEAF, Math.sin(a) * (r + 0.005), Math.cos(a) * (r + 0.005))) r += 0.005; return r; });
  const tips = rim.filter((r, i) => r > 0.35 && Array.from({ length: 31 }, (_, k) => rim[(i + k - 15 + 360) % 360]!).every((q, k) => (k < 15 ? q < r : q <= r)));
  assert.equal(tips.length, 5);
  assert.ok(Math.min(...rim) > 0.15 && Math.min(...rim) < 0.3);
});

test('12. leaves carry gold, crimson, orange and brown, in different shades', () => {
  assert.deepEqual([GINKGO_GOLD, MAPLE_CRIMSON, AUTUMN_ORANGE, DRY_BROWN], [0xe8b931, 0xa81d2c, 0xd96b27, 0x8c5a2b]);
  const palette = [GINKGO_GOLD, MAPLE_CRIMSON, AUTUMN_ORANGE, DRY_BROWN].map((h) => new Color(h).toArray());
  const g = buildPatch();
  const [ginkgo, maple] = [g.getAttribute('aGinkgoTint'), g.getAttribute('aMapleTint')];
  const main = (a: typeof ginkgo, i: number): number => {
    const c = [a.getX(i), a.getY(i), a.getZ(i)];
    const l = Math.hypot(...c);
    const near = palette.map((p) => p.reduce((n, v, k) => n + v * c[k]!, 0) / Math.hypot(...p) / l);
    return near.indexOf(Math.max(...near));
  };
  const count = (a: typeof ginkgo): number[] => { const n = [0, 0, 0, 0]; for (let i = 0; i < a.count; i++) if (ginkgo.getW(i) !== BED_MARK) n[main(a, i)]!++; return n; };
  const [a, b] = [count(ginkgo), count(maple)];
  assert.ok(a[0]! > a[2]! && a[0]! > a[3]! && a[1] === 0 && a[2]! + a[3]! > 0, 'ginkgo ' + a);
  assert.ok(b[1]! > 0 && b[2]! > 0 && b[0] === 0, 'maple ' + b);
  assert.ok(new Set(Array.from({ length: ginkgo.count }, (_, i) => ginkgo.getX(i).toFixed(4))).size > 12, 'all leaves have one shade');
});

test('13. maples shed maple leaves and ginkgos ginkgo leaves, in shape and colour', async () => {
  const mod = await started(harness());
  const sys = mod.system!;
  const wind = layer(sys, 'wind');
  // Without a camera every carpet is drawn.
  const seen = new AutumnCarpetSystem({ scene: new Scene(), world });
  // The way between the outlines of both leaves is not empty where the maple leaf is chosen.
  const isMaple = (mesh: InstancedMesh, i: number, first: number): boolean => {
    const moved = [0, 1, 2].map((k) => { const p = pointOf(mesh, i, first + k); const at = shade(seen.materials.carpetPlace, p); return Math.hypot(...at.map((v, c) => v - p.local[c]!)); });
    return Math.max(...moved) > 0.01;
  };
  const mesh = layer(seen, 'carpet');
  const leaves = Array.from({ length: mesh.geometry.getAttribute('position').count / 15 }, (_, i) => mesh.geometry.getAttribute('position').count - 15 * (i + 1)).filter((k) => mesh.geometry.getAttribute('aGinkgoTint').getW(k) !== BED_MARK);
  let i = 0;
  for (const c of seen.placements) {
    let [maples, all] = [0, 0];
    for (let n = 0; n < c.patches.length; n++, i++) for (const k of leaves) {
      const maple = isMaple(mesh, i, k);
      const tint = shade(seen.materials.carpet.colorNode, pointOf(mesh, i, k));
      const own = pointOf(mesh, i, k).attributes[maple ? 'aMapleTint' : 'aGinkgoTint']!;
      assert.ok(tint.every((v, q) => Math.abs(v - own[q]!) < 1e-6), c.site.id + ' has a leaf in the colour of the other tree');
      all++;
      if (maple) maples++;
    }
    assert.ok(Math.abs(maples / all - c.site.maple) < 0.12, c.site.id + ': ' + (maples / all).toFixed(2) + ' of ' + c.site.maple);
  }
  // Leaves in the wind are chosen one by one.
  const shares = Array.from({ length: wind.count }, (_, k) => pointOf(wind, k, 0).attributes.aAcross![3]!);
  assert.ok(shares.every((v) => v === 0 || v === 1) && shares.includes(0) && shares.includes(1));
  seen.dispose();
  mod.dispose();
});

test('14. below them lie older leaves, thick in the middle of a patch and thin at the rim of a carpet', () => {
  const sys = new AutumnCarpetSystem({ scene: new Scene(), world });
  const mesh = layer(sys, 'carpet');
  const bed = Array.from({ length: mesh.geometry.getAttribute('position').count }, (_, i) => i).find((i) => mesh.geometry.getAttribute('aGinkgoTint').getW(i) === BED_MARK)!;
  const mask = (sys.materials.carpet as unknown as { maskNode: unknown }).maskNode;
  const cover = (i: number, from: number, to: number): number => {
    const p = pointOf(mesh, i, bed);
    mesh.getMatrixAt(i, matrix);
    let n = 0;
    const N = 160;
    for (let k = 0; k < N; k++) {
      const [r, a] = [Math.sqrt(from * from + ((k + 0.5) / N) * (to * to - from * from)), k * 2.39996];
      n += shade(mask, { ...p, at: new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r).applyMatrix4(matrix).toArray() })[0]!;
    }
    return n / N;
  };
  let first = 0;
  const [middle, edge, rim]: [number[], number[], number[]] = [[], [], []];
  for (const c of sys.placements.slice(0, 8)) { middle.push(cover(first, 0, 0.15)); edge.push(cover(first, 0.395, 0.42)); rim.push(cover(first + c.patches.length - 1, 0, 0.15)); first += c.patches.length; }
  const mean = (l: number[]): number => l.reduce((n, v) => n + v, 0) / l.length;
  assert.ok(mean(middle) > 0.45, 'the middle is bare: ' + mean(middle).toFixed(2));
  assert.ok(mean(rim) < mean(middle) - 0.15 && mean(rim) > 0.05, 'the rim is not thinner: ' + mean(rim).toFixed(2));
  assert.ok(mean(edge) === 0, 'the plate itself can be seen: ' + mean(edge).toFixed(2));
  // The leaves on top are never cut.
  assert.deepEqual(shade(mask, pointOf(mesh, 0, mesh.geometry.getAttribute('position').count - 1)), [1]);
  sys.dispose();
});

test('15. the budget holds: two instanced draw calls, 18 000 triangles, no light, shadow, collider or file', async () => {
  const h = harness();
  const mod = await started(h);
  const s = mod.system!.stats();
  assert.deepEqual([MAX_DRAW_CALLS, MAX_TRIANGLES], [2, 18_000]);
  assert.deepEqual([s.drawCalls, s.visibleDrawCalls, s.pointLightCount, s.colliderCount], [2, 2, 0, 0]);
  let [meshes, triangles] = [0, 0];
  h.scene.traverse((o) => {
    assert.ok(!(o as { isLight?: boolean }).isLight, o.name);
    assert.equal(o.castShadow, false, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    assert.ok(o instanceof InstancedMesh, o.name);
    meshes++;
    triangles += (o.geometry.getAttribute('position').count / 3) * o.instanceMatrix.count;
    assert.equal(Array.isArray(o.material), false);
    assert.equal(o.geometry.groups.length, 0, 'groups would be further draw calls');
    assert.equal((o.material as { transparent: boolean }).transparent, false);
    assert.ok(Object.keys(o.geometry.attributes).length <= 8 && o.instanceMatrix.count <= 1000, o.name + ' needs more vertex buffers than WebGPU guarantees');
  });
  assert.equal(meshes, 2);
  assert.ok(triangles === s.triangles && triangles <= MAX_TRIANGLES && triangles > 12_000, triangles + ' triangles');
  assert.equal(buildPatch().getAttribute('position').count / 3, PATCH_TRIANGLES);
  for (let i = 0; i < 5; i++) frame(mod);
  mod.reset!(1);
  mod.dispose();
  assert.deepEqual(h.touched, [], 'physics, files, keys, events and the HUD are never used');
  for (const f of readdirSync(new URL('src/places/campus_autumn_carpet/', ROOT))) {
    assert.ok(!/\.(glb|gltf|png|jpe?g|webp|ktx2|hdr)\b|https?:|fetch\(|PointLight\(|physics\.|assets\.|TextureLoader|\bhud\b|Math\.random|Date\.now/.test(text('src/places/campus_autumn_carpet/' + f)), f);
  }
});

test('16. culling draws exactly the carpets within 120 m on the ground plane', async () => {
  assert.equal(CULL_DISTANCE_M, 120);
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  for (const [x, z] of [[10, 0], [-130, -90], [-150, 105], [-277, -112], [-630, 455], [-700, 350], [-48, 98], [-447, 226], [-396, 625]] as const) {
    // Height does not count.
    h.camera.position.set(x, 600, z);
    frame(mod);
    const want = CARPET_SITES.filter((s) => { const m = middleOf(s); return Math.hypot(m[0] - x, m[1] - z) <= CULL_DISTANCE_M; });
    assert.ok(want.length > 0 && want.length < CARPET_SITES.length);
    assert.deepEqual(sys.visibleCarpets.map((c) => c.site), want);
    const [carpet, wind] = [layer(sys, 'carpet'), layer(sys, 'wind')];
    assert.deepEqual([carpet.count, wind.count], [want.reduce((n, s) => n + s.patches.length, 0), want.length * WIND_LEAVES_PER_SITE]);
    const patches = want.flatMap((s) => s.patches);
    for (let i = 0; i < carpet.count; i++) {
      const p = shade(sys.materials.carpetPlace, pointOf(carpet, i, 0));
      assert.ok(Math.hypot(p[0]! - patches[i]![0], p[2]! - patches[i]![1]) <= PATCH_RADIUS_M + 0.001, 'another patch is drawn');
    }
    for (const mesh of [carpet, wind]) for (let i = 0; i < mesh.count; i += 5) for (const k of [0, 8, 14]) {
      const p = shade(mesh === carpet ? sys.materials.carpetPlace : sys.materials.windPlace, pointOf(mesh, i, k));
      assert.ok(mesh.boundingSphere!.containsPoint(new Vector3().fromArray(p)), 'a leaf leaves the bounds');
    }
  }
  const edge = middleOf(CARPET_SITES[CARPET_SITES.length - 1]!);
  h.camera.position.set(edge[0], 5, edge[1] + 119.9);
  frame(mod);
  assert.equal(sys.stats().visibleCarpets, 1);
  h.camera.position.z += 0.2;
  frame(mod);
  assert.deepEqual([sys.stats().visibleCarpets, sys.stats().visibleDrawCalls, sys.stats().visibleTriangles], [0, 0, 0]);
  h.camera.position.set(0, 5, 0);
  frame(mod);
  assert.ok(sys.stats().visibleCarpets >= 3, 'carpets must come back');
  mod.dispose();
});

/** Corners of some leaves in the wind, in the directions of the ground below: height above it and way from the middle of their patch. */
function flying(mod: CampusAutumnCarpetModule): { height: number; away: number; at: Num }[] {
  const sys = mod.system!;
  const mesh = layer(sys, 'wind');
  const out: { height: number; away: number; at: Num }[] = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    const back = matrix.clone().invert();
    for (let k = 0; k < mesh.geometry.getAttribute('position').count; k++) {
      const at = shade(sys.materials.windPlace, pointOf(mesh, i, k));
      const p = new Vector3().fromArray(at).applyMatrix4(back);
      out.push({ height: p.y, away: Math.hypot(p.x, p.z), at });
    }
  }
  return out;
}

test('17. in dry weather a few leaves turn 0.05 to 0.55 m above their carpet', async () => {
  const h = harness();
  const mod = await started(h);
  let [low, high, moved] = [Infinity, -Infinity, 0];
  let before = flying(mod);
  for (let step = 0; step < 40; step++) {
    for (let k = 0; k < 6; k++) frame(mod, 0.1);
    const now = flying(mod);
    now.forEach((p, i) => {
      low = Math.min(low, p.height);
      high = Math.max(high, p.height);
      assert.ok(p.away <= PATCH_RADIUS_M + 0.03, 'a leaf is blown ' + p.away.toFixed(2) + ' m away');
      moved = Math.max(moved, Math.hypot(...p.at.map((v, c) => v - before[i]!.at[c]!)));
    });
    before = now;
  }
  assert.ok(low >= 0.05 && high <= 0.55, low.toFixed(3) + ' to ' + high.toFixed(3) + ' m');
  assert.ok(low < 0.12 && high > 0.45, 'the leaves use the whole height, ' + low.toFixed(3) + ' to ' + high.toFixed(3) + ' m');
  assert.ok(moved > 0.2);
  // Soft: nothing jumps from one picture to the next, the seam of the loop included.
  const { air } = mod.system!.materials;
  air.x = Math.PI * 2 - 1e-4;
  let last = flying(mod);
  for (let k = 0; k < 6; k++) { frame(mod); const now = flying(mod); now.forEach((p, i) => assert.ok(Math.hypot(...p.at.map((v, c) => v - last[i]!.at[c]!)) < 0.03, 'a leaf jumps')); last = now; }
  assert.ok(air.x < 0.1, 'the loop has begun again');
  const was = air.x;
  frame(mod);
  assert.ok(air.z === was && air.x > was, 'the passes that follow movement need the last angle');
  for (const n of Object.values(TURNS)) assert.ok(Number.isInteger(n) && n / WIND_LOOP_S < 0.5);
  mod.dispose();
});

test('18. rain or wet ground brings the leaves down, and they lie still', async () => {
  assert.ok(WET_CALM >= 0.8 && WET_CALM <= 1);
  for (const wet of [{ rain: 1, wetness: 0 }, { rain: 0, wetness: 1 }]) {
    const h = harness();
    const mod = await started(h);
    const way = (): number => { const a = flying(mod); for (let k = 0; k < 30; k++) frame(mod); return Math.max(...flying(mod).map((p, i) => Math.hypot(...p.at.map((v, c) => v - a[i]!.at[c]!)))); };
    for (let k = 0; k < 30; k++) frame(mod);
    const dry = way();
    const angle = mod.system!.stats().angle;
    Object.assign(h.environment, wet);
    frame(mod);
    const down = flying(mod);
    assert.ok(Math.max(...down.map((p) => p.height)) < 0.09 && Math.min(...down.map((p) => p.height)) > 0.005, JSON.stringify(wet) + ' ' + Math.min(...down.map((p) => p.height)).toFixed(3) + ' to ' + Math.max(...down.map((p) => p.height)).toFixed(3));
    assert.ok(way() < dry * (1 - 0.8), 'wet leaves still fly');
    assert.ok(mod.system!.stats().angle - angle < 0.01);
    Object.assign(h.environment, { rain: 0, wetness: 0 });
    frame(mod);
    assert.ok(Math.max(...flying(mod).map((p) => p.height)) > 0.4, 'they rise again');
    mod.dispose();
  }
  assert.ok(nextAngle(1, 0.05, 1) - 1 <= (nextAngle(1, 0.05, 0) - 1) * 0.2);
});

test('19. water makes leaves darker and smoother through one uniform for both layers', async () => {
  const h = harness();
  const mod = await started(h);
  const { materials } = mod.system!;
  for (const name of ['carpet', 'wind'] as const) {
    const mesh = layer(mod.system!, name);
    const corners = Array.from({ length: 15 }, (_, i) => mesh.geometry.getAttribute('position').count - 1 - i);
    const look = (wetness: number): { light: number; rough: number }[] => {
      h.environment.wetness = wetness;
      frame(mod, 0);
      return corners.map((k) => ({ light: shade(materials[name].colorNode, pointOf(mesh, 0, k)).reduce((n, v) => n + v, 0), rough: shade(materials[name].roughnessNode, pointOf(mesh, 0, k))[0]! }));
    };
    const [dry, damp, soaked] = [look(0), look(0.5), look(1)];
    dry.forEach((d, i) => {
      assert.ok(d.light > damp[i]!.light && damp[i]!.light > soaked[i]!.light, name + ' does not darken');
      assert.ok(soaked[i]!.light < d.light * 0.7 && soaked[i]!.light > d.light * 0.25, name);
      assert.ok(d.rough > 0.8 && damp[i]!.rough < d.rough && soaked[i]!.rough < damp[i]!.rough && Math.abs(soaked[i]!.rough - WET_ROUGHNESS) < 1e-6 && WET_ROUGHNESS < 0.5, name);
    });
  }
  const uniforms = new Set<string>();
  const seen = new Set<unknown>();
  const walk = (n: unknown): void => {
    if (!(n as { isNode?: boolean } | null)?.isNode || seen.has(n)) return;
    seen.add(n);
    if ((n as AnyNode).constructor.name === 'UniformNode') uniforms.add((n as { name: string }).name);
    for (const v of Object.values(n as object)) if (Array.isArray(v)) v.forEach(walk); else walk(v);
  };
  for (const m of [materials.carpet, materials.wind]) for (const n of [m.colorNode, m.roughnessNode]) walk(n);
  walk(materials.carpetPlace);
  walk(materials.windPlace);
  assert.deepEqual([...uniforms], ['autumnCarpetAir']);
  mod.dispose();
});

test('20. frames write buffers only when the near set changes and create no objects', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const versions = (): number[] => sys.meshes.flatMap((m) => [m.instanceMatrix.version, ...['aAcross', 'aAlong'].map((k) => (m.geometry.getAttribute(k) as BufferAttribute).version)]);
  const before = versions();
  for (let i = 0; i < 100; i++) { h.camera.position.x += 0.0005; frame(mod); }
  assert.deepEqual(versions(), before);
  const arrays = sys.meshes.map((m) => m.instanceMatrix.array);
  const walk = (n: number): void => { for (let i = 0; i < n; i++) { h.camera.position.set(-160 + (i % 320), 5, -60); sys.updateCulling(); sys.updateEnvironment(1 / 60); } };
  walk(20_000);
  const { setFlagsFromString } = await import('node:v8');
  const { runInNewContext } = await import('node:vm');
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  // The compiler and the test runner use memory of their own now and then. What the frames themselves make would be there in every round.
  let grown = Infinity;
  for (let round = 0; round < 5; round++) {
    collect();
    const start = process.memoryUsage().heapUsed;
    walk(20_000);
    grown = Math.min(grown, process.memoryUsage().heapUsed - start);
  }
  // One small object in every call would be more than 300 kB.
  assert.ok(grown < 250_000, grown + ' bytes in 20 000 frames');
  sys.meshes.forEach((m, i) => assert.equal(m.instanceMatrix.array, arrays[i]));
  assert.notDeepEqual(versions(), before);
  mod.dispose();
});

test('21. broken numbers and missing ground never reach a buffer', async () => {
  const h = harness();
  const mod = await started(h);
  const before = mod.system!.stats();
  for (const bad of [Number.NaN, Infinity, -Infinity]) {
    h.camera.position.set(bad, 5, 0);
    h.environment.rain = Number.NaN;
    h.environment.wetness = undefined;
    frame(mod, bad === Infinity ? -1 : bad);
    assert.deepEqual(mod.system!.stats(), before, 'a broken camera or clock keeps the last picture');
  }
  mod.dispose();
  const s = CARPET_SITES[0]!;
  assert.equal(placeCarpet(world, { ...s, lift: Number.NaN }), null);
  assert.equal(placeCarpet(world, { ...s, patches: [[Number.NaN, 0], [1e9, 0]] }), null);
  assert.equal(placeCarpet(world, { ...s, patches: [...s.patches, [Infinity, 0]] })!.patches.length, s.patches.length);
  assert.equal(planeAt({ ...world, ground: () => ({ y: 1, normal: { x: 0, y: 1, z: 0 }, surface: 'indoor', placeId: 'x' }) }, 0, 0, 0, 0), null);
  const scene = new Scene();
  const empty = new AutumnCarpetSystem({ scene, world: { ...world, ground: () => null } });
  assert.deepEqual([empty.stats().carpets, empty.stats().drawCalls, empty.stats().triangles], [0, 0, 0]);
  empty.updateCulling();
  empty.updateEnvironment(1);
  empty.dispose();
  assert.equal(scene.children.length, 0);
});

test('22. reset() may be repeated and leaves the state of a fresh start, and two starts are equal', async () => {
  const h = harness();
  const mod = await started(h);
  const place = (): Num => shade(mod.system!.materials.windPlace, pointOf(layer(mod.system!, 'wind'), 3, 4));
  const [fresh, still] = [mod.system!.stats(), place()];
  h.camera.position.set(-630, 5, 455);
  h.environment.rain = 1;
  for (let i = 0; i < 9; i++) frame(mod, 0.1);
  assert.notDeepEqual(mod.system!.stats(), fresh);
  h.camera.position.set(10.8, 5, -1);
  h.environment.rain = 0;
  for (let i = 0; i < 3; i++) { mod.reset!(i); assert.deepEqual(mod.system!.stats(), fresh); assert.deepEqual(place(), still); assert.equal(h.scene.children.length, 1); }
  mod.dispose();
  const list = (): number[] => { const sys = new AutumnCarpetSystem({ scene: new Scene(), world }); const l = sys.meshes.flatMap((m) => [...m.instanceMatrix.array]); sys.dispose(); return l; };
  assert.deepEqual(list(), list());
  assert.deepEqual(placeCarpets(world), placeCarpets(world));
});

test('23. dispose() frees every resource once, detaches the group and may be repeated', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const resources: { addEventListener(type: 'dispose', f: () => void): void }[] = [...sys.meshes, ...sys.meshes.map((m) => m.geometry as BufferGeometry), sys.materials.carpet, sys.materials.wind] as never;
  assert.equal(new Set(resources).size, 6);
  const freed = new Map<object, number>();
  for (const r of resources) r.addEventListener('dispose', () => freed.set(r, (freed.get(r) ?? 0) + 1));
  mod.dispose();
  mod.dispose();
  sys.dispose();
  assert.equal(freed.size, 6);
  assert.ok([...freed.values()].every((n) => n === 1));
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed && sys.stats().drawCalls === 0 && sys.visibleCarpets.length === 0);
  sys.updateCulling();
  sys.updateEnvironment(1);
  sys.reset();
  frame(mod);
  mod.reset!(1);
  await mod.init();
  assert.equal(h.scene.children.length, 1, 'the module can start again');
  mod.dispose();
});

test('24. shapes are finite, stay within their radius, and materials need no picture', () => {
  for (const g of [buildPatch(), buildWindLeaf()]) for (const [name, a] of Object.entries(g.attributes)) assert.ok((a.array as Float32Array).every(Number.isFinite), name);
  const g = buildPatch();
  const [p, m] = [g.getAttribute('position'), g.getAttribute('aMaple')];
  for (let i = 0; i < p.count; i++) for (const k of [0, 1]) assert.ok(Math.hypot(p.getX(i) + m.getX(i) * k, p.getZ(i) + m.getZ(i) * k) <= PATCH_RADIUS_M + 1e-6);
  assert.ok(LEAF_REACH < 0.8 && SWIRL.lying > LIE_LOW_M);
  const all = createMaterials();
  for (const x of [all.carpet, all.wind]) assert.deepEqual([x.map, x.normalMap, x.emissiveNode, x.metalness], [null, null, null, 0]);
  assert.ok(all.carpet.polygonOffset && all.carpet.polygonOffsetFactor < 0, 'far carpets would flicker against the ground');
  assert.deepEqual(shade(float(2).mul(3), { attributes: { position: [0] }, local: [0] }), [6]);
  all.dispose();
});

test('25. the wiring adds one import and one entry right after campusFlora', () => {
  const importLine = "import { createModule as campusAutumnCarpet } from '../places/campus_autumn_carpet/module.ts';";
  const mods = text('src/app/modules.ts');
  const patch = new URL('patches/w26_campus_autumn_carpet_wiring.patch', ROOT);
  if (mods.includes('campusAutumnCarpet')) {
    assert.ok(mods.includes(importLine));
    assert.match(mods, /campusFlora, campusAutumnCarpet,/);
  } else assert.ok(existsSync(patch), 'the module is neither wired nor is there a patch for it');
  if (!existsSync(patch)) return;
  const lines = readFileSync(patch, 'utf8').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++'));
  const removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('---'));
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], '+' + importLine);
  assert.ok(added[1]!.includes('campusFlora, campusAutumnCarpet, scienceBeophuCraft,'));
  assert.equal(added[1]!.slice(1).replace('campusAutumnCarpet, ', ''), removed[0]!.slice(1));
});
