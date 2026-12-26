/**
 * GameModule 'anam_street_murals': real blank walls of the real city, nothing on or in them behind the paint, the look in its budget, night
 * and rain. Needs public/data/world.json and public/data/nav.bin. With the sign fonts and the shop survey in place it also checks the
 * city as it is shipped; without them it checks the plainer one that can be built from the map alone.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector2, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardNodeMaterial, Texture } from 'three/webgpu';
import { positionWorld } from 'three/tsl';
import { buildChunk, withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import type { GeoData } from '../../src/city/core/geo.ts';
import { SURFACE_NAMES } from '../../src/city/core/surface.ts';
import { groundY } from '../../src/city/props/ground.ts';
import { buildProto } from '../../src/city/props/protos.ts';
import type { ProtoName } from '../../src/city/props/street.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { FONT_FILES } from '../../src/city/signs/font.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import { FRAME_PHASES } from '../../src/contracts/loop.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { ALLEY_SITES } from '../../src/places/anam_alley_craft/sites.ts';
import { KINDS as FRONT_KINDS, STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { LANTERN_SPANS } from '../../src/places/anam_night_lanterns/sites.ts';
import { BLADES, BOARDS } from '../../src/places/anam_signage_craft/sites.ts';
import {
  ART, ATLAS_H, ATLAS_W, baseOf, CELL, cellOf, COAT, COURSE, createAnamStreetMurals, createAtlas, createMaterials, createModule, CRIMSON, cropOf, CULL_DISTANCE_M, DESIGNS, DUSK, EDGE_M, GOLD, HEIGHT_RANGE_M, IVORY, LAMP_TINT,
  LIFT_RANGE_M, lightStrength, MAX_DRAW_CALLS, MIN_END_M, MIN_GAP_M, MODULE_NAME, MURAL_SITES, NIGHT_GLOW, OFFSET_RANGE_M, paintAtlas, pointOf, ROUGHNESS, SAFE_W, StreetMuralsSystem, WALL_OFFSET_M, wallCode, WET_SHADE, WIDTH_RANGE_M,
} from '../../src/places/anam_street_murals/index.ts';
import type { AnamStreetMuralsModule, MuralSite, Pen, WallKind } from '../../src/places/anam_street_murals/index.ts';
import { boxOf, STANDS as BEOPHU_STANDS } from '../../src/places/beophu_district/sites.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import { loadFonts, shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
type P3 = readonly [x: number, y: number, z: number];
const indexOf = (shops: readonly ShopFile[]): CityIndex => new CityIndex(withSurveyed(cityData(world, shops)));
/** The city from the map alone, and with the shop survey if it is here. */
const SURVEY = shopFiles();
const CITIES: readonly (readonly [name: string, ix: CityIndex])[] = [['map', indexOf([])], ...(SURVEY.length ? [['survey', indexOf(SURVEY)] as const] : [])];
const FONTS = Object.values(FONT_FILES).every((f) => existsSync(new URL('public/assets/city/fonts/' + f, ROOT))) ? loadFonts() : null;

// ---- walls, read here on their own so that the module does not check itself

interface Wall { readonly ax: number; readonly az: number; readonly bx: number; readonly bz: number; readonly length: number; /** along it from a */ readonly t: number; readonly off: number; readonly nx: number; readonly nz: number }
/** The wall of a house nearest to a point, with the normal that points out of the house. */
function wallAt(ix: CityIndex, building: string, x: number, z: number): Wall {
  const f = ix.byId.get(building);
  assert.ok(f, 'no house ' + building);
  let best: Wall | null = null;
  const area = f.ring.reduce((n, p, i) => { const q = f.ring[(i + 1) % f.ring.length]!; return n + p[0] * q[1] - q[0] * p[1]; }, 0);
  f.ring.forEach((a, i) => {
    const b = f.ring[(i + 1) % f.ring.length]!, dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz), t = ((x - a[0]) * dx + (z - a[1]) * dz) / length, off = Math.abs((x - a[0]) * dz - (z - a[1]) * dx) / length + Math.max(0, -t, t - length), out = area > 0 ? 1 : -1;
    if (!best || off < best.off) best = { ax: a[0], az: a[1], bx: b[0], bz: b[1], length, t, off, nx: (dz / length) * out, nz: (-dx / length) * out };
  });
  return best!;
}

/** Whether a triangle and an upright rectangle share a point. */
function meet(t: readonly number[], x0: number, y0: number, x1: number, y1: number): boolean {
  const [ax, ay, bx, by, cx, cy] = t as [number, number, number, number, number, number];
  if (Math.max(ax, bx, cx) < x0 || Math.min(ax, bx, cx) > x1 || Math.max(ay, by, cy) < y0 || Math.min(ay, by, cy) > y1) return false;
  for (const [px, py, qx, qy] of [[ax, ay, bx, by], [bx, by, cx, cy], [cx, cy, ax, ay]] as const) {
    const nx = qy - py, ny = px - qx, a = [ax * nx + ay * ny, bx * nx + by * ny, cx * nx + cy * ny], b = [x0 * nx + y0 * ny, x1 * nx + y0 * ny, x0 * nx + y1 * ny, x1 * nx + y1 * ny];
    if (Math.max(...a) < Math.min(...b) || Math.min(...a) > Math.max(...b)) return false;
  }
  return true;
}
/** Depth of the space before a wall that has to be empty behind, in and before the paint. */
const DEPTH_M = 0.6;
/** A point nearer to the plain of the wall than this lies on it. */
const FLAT_M = 0.004;
interface Seen { readonly holes: number; readonly met: readonly string[]; readonly kinds: ReadonlySet<string> }
/** Sorts everything near the murals into their frames: what covers the wall behind the paint, and what else is there. */
class Front {
  readonly #sites: readonly (MuralSite & { base: number })[];
  readonly #cover: Map<string, Uint8Array>[] = [];
  readonly #met = new Map<string, Set<string>>();
  readonly #kinds = new Map<string, Set<string>>();
  static readonly STEP = 0.1;
  triangles = 0;
  constructor(sites: readonly MuralSite[]) { this.#sites = sites.map((s) => ({ ...s, base: baseOf(world, s)! })); }
  /** wall: which drawing of the house this belongs to, or null for things that are no walls. */
  add(what: string, a: P3, b: P3, c: P3, wall: string | null = null, kind = ''): void {
    for (const s of this.#sites) {
      const r = s.width / 2 + 2;
      if (Math.min(a[0], b[0], c[0]) > s.x + r || Math.max(a[0], b[0], c[0]) < s.x - r || Math.min(a[2], b[2], c[2]) > s.z + r || Math.max(a[2], b[2], c[2]) < s.z - r) continue;
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), q = [a, b, c].map((p) => [(p[0] - s.x) * cos - (p[2] - s.z) * sin, p[1] - s.base, (p[0] - s.x) * sin + (p[2] - s.z) * cos] as const);
      const near = Math.min(...q.map((p) => p[2])), far = Math.max(...q.map((p) => p[2])), flat = q.flatMap((p) => [p[0], p[1]]), w = s.width / 2;
      if (far < -FLAT_M || near > DEPTH_M) continue;
      this.triangles++;
      if (Math.max(Math.abs(near), Math.abs(far)) <= FLAT_M) {
        if (wall === null || !meet(flat, -w, 0, w, s.height)) continue;
        let cells = this.#coverOf(s.id).get(wall);
        const nu = Math.ceil(s.width / Front.STEP), nv = Math.ceil(s.height / Front.STEP);
        if (!cells) this.#coverOf(s.id).set(wall, cells = new Uint8Array(nu * nv));
        for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) { const u = -w + ((i + 0.5) * s.width) / nu, v = ((k + 0.5) * s.height) / nv; if (meet(flat, u, v, u, v)) cells[i + k * nu] = 1; }
        if (kind) { const l = this.#kinds.get(s.id); if (l) l.add(kind); else this.#kinds.set(s.id, new Set([kind])); }
      } else if (far > FLAT_M && meet(flat, -w - MIN_GAP_M, -MIN_GAP_M, w + MIN_GAP_M, s.height + MIN_GAP_M)) { const l = this.#met.get(s.id), t = what + ' at ' + near.toFixed(2) + ' m'; if (l) l.add(t); else this.#met.set(s.id, new Set([t])); }
    }
  }
  #coverOf(id: string): Map<string, Uint8Array> { const i = this.#sites.findIndex((s) => s.id === id); return this.#cover[i] ??= new Map(); }
  geo(what: string, g: GeoData, place: (p: P3) => P3, wall: string | null): void {
    for (const part of g.parts) for (let i = 0; i < part.index.length; i += 3) {
      const k = part.index[i]!, [a, b, c] = [0, 1, 2].map((j) => { const v = part.index[i + j]! * 3; return place([part.position[v]!, part.position[v + 1]!, part.position[v + 2]!]); }) as [P3, P3, P3];
      this.add(what + ' (' + part.material + ')', a, b, c, wall, SURFACE_NAMES[part.normal[k * 4 + 3]!] ?? '');
    }
  }
  of(id: string, walls: readonly string[] = []): Seen { return { holes: walls.reduce((n, w) => n + (this.#coverOf(id).get(w)?.reduce((k, v) => k + (v ? 0 : 1), 0) ?? 1e4), 0), met: [...(this.#met.get(id) ?? [])], kinds: this.#kinds.get(id) ?? new Set() }; }
  check(walls: readonly string[] = []): string[] { return this.#sites.flatMap((s) => { const o = this.of(s.id, walls); return [...(o.holes ? [s.id + ': ' + o.holes + ' holes in the wall'] : []), ...o.met.slice(0, 4).map((m) => s.id + ' meets ' + m)]; }); }
}
/** Two pictures of a house: from near by, with all that hangs on it, and from afar. */
const DRAWN = ['near', 'far'] as const;
function cityFront(ix: CityIndex, sites: readonly MuralSite[]): Front {
  const front = new Front(sites);
  for (const key of new Set(sites.flatMap((s) => [-6, 6].flatMap((a) => [-6, 6].map((b) => chunkOf(s.x + a, s.z + b)))))) {
    const [cx, cz] = key.split('_').map(Number) as [number, number];
    for (const [lod, layer, name] of [...(FONTS ? [[0, 'base', 'near'], [0, 'detail', 'near']] as const : []), [1, 'base', 'far'] as const] as const) {
      const { geo, placements } = buildChunk(ix, cx, cz, lod, FONTS ?? new Map(), layer), o = geo.origin;
      front.geo('the ' + name + ' city', geo, (p) => [p[0] + o[0], p[1] + o[1], p[2] + o[2]], layer === 'base' ? name : null);
      for (const [n, list] of Object.entries(placements)) for (const [x, y, z, yaw, k] of list!) {
        if (!sites.some((s) => Math.hypot(s.x - x, s.z - z) < 9)) continue;
        const sin = Math.sin(yaw), cos = Math.cos(yaw);
        front.geo('a ' + n, buildProto(n as ProtoName, 0), ([a, b, c]) => [x + (a * cos + c * sin) * k, y + b * k, z + (-a * sin + c * cos) * k], null);
      }
    }
  }
  return front;
}
const FRONTS = new Map<string, Front>();
const frontOf = (name: string, ix: CityIndex): Front => { let f = FRONTS.get(name); if (!f) FRONTS.set(name, f = cityFront(ix, MURAL_SITES)); return f; };
const DRAWINGS = FONTS ? DRAWN : (['far'] as const);

// ---- a scene without a browser

interface View { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number; wetness: number; rain: number }; readonly physicsCalls: string[]; readonly touched: string[] }
function view(): View {
  const scene = new Scene(), camera = new PerspectiveCamera(), physicsCalls: string[] = [], touched: string[] = [];
  camera.position.set(-380, 5, 270);
  const environment = { night: 0, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0 };
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const quiet = (what: string): object => new Proxy({}, { get: (_t, k) => { touched.push(what + '.' + String(k)); return k === 'all' ? () => [] : () => () => undefined; } });
  const save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} };
  const services = { world, scene, camera, environment, physics, assets, save, events: quiet('events'), input: quiet('input'), places: quiet('places'), entities: { playerId: 1, get: () => null, all: () => [], query: () => 0, renderPose: () => false }, hud: emptyHud(), random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, physicsCalls, touched };
}
async function shown(v = view()): Promise<{ v: View; mod: AnamStreetMuralsModule }> {
  const mod = createAnamStreetMurals(v.services);
  await mod.init();
  return { v, mod };
}
/** Makes every mural visible, whatever the distance. */
function showAll(mod: AnamStreetMuralsModule, v: View): void { v.camera.position.set(Number.NaN, 5, Number.NaN); mod.reset!(1); }
/** Corners of a drawn sheet on the map. */
function cornersOf(mesh: InstancedMesh, row: number): Vector3[] {
  const at = mesh.geometry.getAttribute('position') as BufferAttribute, m = new Matrix4().fromArray(mesh.instanceMatrix.array, row * 16);
  return Array.from({ length: at.count }, (_, i) => new Vector3().fromBufferAttribute(at, i).applyMatrix4(m));
}

// ---- places

test('1. anam_street_murals is a module of its own, init() may run twice, and its group stands still at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'anam_street_murals');
  await mod.init();
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === 'anam_street_murals');
  assert.equal(roots.length, 1);
  assert.deepEqual([roots[0]!.type, roots[0]!.matrixAutoUpdate, roots[0]!.matrix.elements], ['Group', false, new Matrix4().elements]);
  mod.dispose();
});

test('2. eight to ten murals in four quarters, all four designs, and never the same one twice in a quarter', () => {
  assert.ok(MURAL_SITES.length >= 8 && MURAL_SITES.length <= 10);
  assert.equal(new Set(MURAL_SITES.map((s) => s.id)).size, MURAL_SITES.length);
  assert.equal(new Set(MURAL_SITES.map((s) => s.building)).size, MURAL_SITES.length);
  // Boxes round 참살이길, 법후, 고대앞 and the edges of the campus on the map.
  const inside = { chamsari: [-470, -340, 170, 700], beophu: [10, 260, -640, -400], godae_front: [60, 300, -120, 130], campus_edge: [-600, 160, -500, 360] } as const;
  for (const zone of ['chamsari', 'beophu', 'godae_front', 'campus_edge'] as const) {
    const list = MURAL_SITES.filter((s) => s.zone === zone), [x0, x1, z0, z1] = inside[zone];
    assert.ok(list.length >= 2, zone);
    assert.equal(new Set(list.map((s) => s.design)).size, list.length, zone);
    for (const s of list) assert.ok(s.x > x0 && s.x < x1 && s.z > z0 && s.z < z1, s.id);
  }
  assert.equal(new Set(MURAL_SITES.map((s) => s.design)).size, 4);
  for (const a of MURAL_SITES) for (const b of MURAL_SITES) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 30, a.id + ' and ' + b.id);
});

test('3. sizes stay within 2.6 to 4.2 m by 1.8 to 2.6 m', () => {
  assert.deepEqual([WIDTH_RANGE_M, HEIGHT_RANGE_M, LIFT_RANGE_M, OFFSET_RANGE_M, MIN_END_M], [[2.6, 4.2], [1.8, 2.6], [0.65, 1.1], [0.035, 0.045], 0.4]);
  for (const s of MURAL_SITES) assert.ok(s.width >= 2.6 && s.width <= 4.2 && s.height >= 1.8 && s.height <= 2.6, s.id);
});

for (const [name, ix] of CITIES) test('4. (' + name + ') every mural lies on a real outer wall, looks straight away from it and ends 0.4 m before both of its ends', () => {
  for (const s of MURAL_SITES) {
    const w = wallAt(ix, s.building, s.x, s.z), f = ix.byId.get(s.building)!;
    assert.ok(w.off < 0.002, s.id + ' is ' + w.off.toFixed(4) + ' m off its wall');
    assert.ok(Math.sin(s.yaw) * w.nx + Math.cos(s.yaw) * w.nz > 0.999999, s.id + ' looks elsewhere');
    assert.ok(Math.min(w.t, w.length - w.t) - s.width / 2 >= 0.4, s.id + ' ends ' + (Math.min(w.t, w.length - w.t) - s.width / 2).toFixed(2) + ' m before the end of its wall');
    assert.equal(f.info.owner, 'city', s.id + ' is on a house of another module');
    // Outside of every house, and with room to stand before it.
    for (const u of [-0.45, 0, 0.45]) { const [x, z] = pointOf(s, u * s.width, 0.05); assert.equal(ix.buildingAt(x, z), null, s.id); assert.ok(ix.clearance(x, z, w.nx, w.nz, 8, f) > 3, s.id + ' has a house before it'); }
  }
});

for (const [name, ix] of CITIES) test('5. (' + name + ') the lower edge is 0.65 to 1.1 m above the ground everywhere along the mural', () => {
  for (const s of MURAL_SITES) for (let u = -0.5; u <= 0.5; u += 0.02) for (const n of [0.12, 0.4, 0.8]) {
    const [x, z] = pointOf(s, u * s.width, n), lift = baseOf(world, s)! - groundY(ix, x, z);
    assert.ok(lift >= 0.65 && lift <= 1.1, s.id + ' starts ' + lift.toFixed(3) + ' m above the ground');
  }
});

test('6. the sheets that are drawn float 0.035 to 0.045 m before the wall, all corners alike, with their front to the street', async () => {
  const { v, mod } = await shown(), mesh = mod.system!.mesh;
  showAll(mod, v);
  assert.ok(WALL_OFFSET_M >= 0.035 && WALL_OFFSET_M <= 0.045);
  MURAL_SITES.forEach((s, row) => {
    const w = wallAt(CITIES[0]![1], s.building, s.x, s.z), c = cornersOf(mesh, row), ys = c.map((p) => p.y);
    for (const p of c) { const d = (p.x - w.ax) * w.nx + (p.z - w.az) * w.nz; assert.ok(d >= 0.035 && d <= 0.045, s.id + ' floats ' + d.toFixed(4) + ' m'); }
    assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - s.height) < 1e-4 && Math.abs(Math.min(...ys) - baseOf(world, s)!) < 1e-4, s.id);
    assert.ok(Math.abs(Math.hypot(c[1]!.x - c[0]!.x, c[1]!.z - c[0]!.z) - s.width) < 1e-4, s.id);
    // Normal of the first triangle as it is wound, and the picture from left to right as seen from the street.
    const i = mesh.geometry.index!, [a, b, d] = [0, 1, 2].map((k) => c[i.getX(k)]!) as [Vector3, Vector3, Vector3], n = b.clone().sub(a).cross(d.clone().sub(a)).normalize(), uv = mesh.geometry.getAttribute('uv');
    assert.ok(n.x * w.nx + n.z * w.nz > 0.99999, s.id + ' shows its back');
    const left = c.findIndex((_, k) => uv.getX(k) === 0 && uv.getY(k) === 0), right = c.findIndex((_, k) => uv.getX(k) === 1 && uv.getY(k) === 0);
    assert.ok((c[right]!.x - c[left]!.x) * w.nz - (c[right]!.z - c[left]!.z) * w.nx > 0, s.id + ' is mirrored');
    assert.ok(c[left]!.y < c[c.findIndex((_, k) => uv.getY(k) === 1)]!.y, s.id + ' hangs upside down');
  });
  mod.dispose();
});

for (const [name, ix] of CITIES) test('7. (' + name + ') the wall behind the paint is whole: no window, door, shop front, sign, pipe, cable, meter or air conditioner, from near by and from afar', () => {
  const front = frontOf(name, ix);
  assert.deepEqual(front.check(DRAWINGS), []);
  assert.ok(front.triangles > 200, front.triangles + ' triangles near a mural');
});

test('8. the check of test 7 does see windows, doors and shop signs', () => {
  // The same walls, looked at one after the other over their whole length: somewhere each check has to fail.
  const [name, ix] = CITIES.at(-1)!, slid = MURAL_SITES.flatMap((s) => { const w = wallAt(ix, s.building, s.x, s.z); return Array.from({ length: Math.floor((w.length - s.width) / 1.3) + 1 }, (_, i) => { const t = s.width / 2 + i * 1.3, dx = (w.bx - w.ax) / w.length, dz = (w.bz - w.az) / w.length; return { ...s, id: s.id + ' ' + i, x: w.ax + dx * t, z: w.az + dz * t, up: baseOf(world, s)! - world.terrainHeight(w.ax + dx * t, w.az + dz * t) }; }); });
  const front = cityFront(ix, slid), bad = front.check(DRAWINGS);
  assert.ok(new Set(bad.map((b) => b.split(' ')[0])).size >= (FONTS ? 7 : 4), name + ': ' + bad.length + ' hits');
  assert.ok(!FONTS || bad.some((b) => b.includes('holes in the wall')));
  assert.ok(bad.some((b) => b.includes(' meets ')));
});

/** The stone of this house is written down only in the shop survey. Without that file the city makes one up. */
const CLAD_BY_SURVEY = 'chamsari_26gil';
test('9. brick, stone and plaster are what the city draws there', () => {
  const kind = (n: string): WallKind => (n === 'redBrick' ? 'brick' : n === 'plaster' || n === 'concrete' ? 'plaster' : 'stone');
  const [name, ix] = CITIES.at(-1)!;
  for (const s of MURAL_SITES) {
    if (!SURVEY.length && s.id === CLAD_BY_SURVEY) continue;
    const { kinds } = frontOf(name, ix).of(s.id);
    assert.deepEqual([...new Set([...kinds].map(kind))], [s.wall], s.id + ' is on ' + [...kinds].join(', '));
  }
  assert.ok(new Set(MURAL_SITES.map((s) => s.wall)).size === 3);
});

/** Modules that need the files of their models, a page or a build by Vite. */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);
/** Things that these modules are known to have. A mural put right there has to be found out, or the check of test 10 would be blind to them. */
const probe = (name: string, x: number, z: number, yaw: number): MuralSite => ({ ...MURAL_SITES[0]!, id: name, x, z, yaw, width: 4, height: 6, up: 0 });
const PROBES: readonly MuralSite[] = [
  ...BLADES.slice(0, 3).map((q) => probe('anam_signage_craft blade ' + q.id, q.x, q.z, q.yaw)), ...BOARDS.slice(0, 2).map((q) => probe('anam_signage_craft board ' + q.id, q.x, q.z, q.yaw)),
  ...ALLEY_SITES.slice(0, 4).map((q) => probe('anam_alley_craft ' + q.id, q.x, q.z, 0)), ...BOARD_SITES.slice(0, 3).map((q) => probe('campus_boards ' + q.id, q.x, q.z, 0)), ...LANTERN_SPANS.slice(0, 4).map((q) => ({ ...probe('anam_night_lanterns ' + q.id, q.a[0], q.a[1], q.yaws[0]), height: 9 })),
];
test('10. nothing that other modules draw touches a mural: shop signs, alley furniture, bulletin boards, lanterns and all the rest', async () => {
  const names = [...text('src/app/modules.ts').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((m) => m[1]!).filter((n) => !n.endsWith(MODULE_NAME));
  const front = new Front(MURAL_SITES), probes = new Front(PROBES), drew = new Set<string>(), m = new Matrix4(), p = [new Vector3(), new Vector3(), new Vector3()] as const;
  for (const name of names) {
    const v = view();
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
    // Many modules draw only what is near the camera, and nothing at all for a broken one. So somebody goes and stands before every wall.
    for (const s of [...MURAL_SITES, ...PROBES]) {
      const [x, z] = pointOf(s, 0, 5);
      v.camera.position.set(x, world.terrainHeight(x, z) + 1.7, z);
      v.camera.updateMatrixWorld(true);
      for (const phase of FRAME_PHASES) mod.frame?.[phase]?.(FRAME);
      v.scene.updateMatrixWorld(true);
      v.scene.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const g = o.geometry as BufferGeometry, at = g.getAttribute('position') as BufferAttribute | undefined, list = g.index, many = o instanceof InstancedMesh ? o.count : 1;
        if (!at) return;
        if (many > 0) drew.add(name);
        for (let i = 0; i < many; i++) {
          if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld); else m.copy(o.matrixWorld);
          const { start, count } = g.drawRange, end = Math.min(list?.count ?? at.count, start + count);
          for (let q = start; q + 2 < end; q += 3) {
            // Far things are left for the wall that they are near to.
            p[0].fromBufferAttribute(at, list ? list.getX(q) : q).applyMatrix4(m);
            if (Math.abs(p[0].x - s.x) > 40 || Math.abs(p[0].z - s.z) > 40) continue;
            for (const j of [1, 2] as const) p[j].fromBufferAttribute(at, list ? list.getX(q + j) : q + j).applyMatrix4(m);
            for (const f of [front, probes]) f.add(o.name + ' of ' + name, p[0].toArray(), p[1].toArray(), p[2].toArray());
          }
        }
      });
    }
    mod.dispose();
  }
  for (const s of PROBES) assert.ok(probes.of(s.id).met.some((w) => w.includes(' of places/' + s.id.split(' ')[0]!)), 'the check does not see ' + s.id);
  for (const name of ['places/landmark_craft', 'places/science_beophu_craft', 'places/campus_arch_detail', 'places/anam_street_banners', 'places/anam_cafe_patios', 'places/anam_food_stalls']) assert.ok(drew.has(name), name + ' was asked');
  assert.ok(drew.size >= 30, drew.size + ' modules');
  assert.deepEqual(front.check(), []);
});

test('11. blade signs, stalls and flower pots of the two street districts, whose models are not here, keep clear as well', () => {
  let near = 0;
  const stands = [
    ...FRONT_STANDS.map((q) => { const { min, max } = FRONT_KINDS[q.model]; return { q, y: q.lift, box: [min[0], max[0], min[1], max[1], min[2], max[2]] as const }; }),
    ...BEOPHU_STANDS.map((q) => { const [x0, x1, z0, z1, tall] = boxOf(q); return { q, y: q.lift + (q.up ?? 0), box: [x0, x1, 0, tall, z0, z1] as const }; }),
  ];
  for (const { q, y, box } of stands) for (const s of MURAL_SITES) {
    if (Math.hypot(q.x - s.x, q.z - s.z) > 9) continue;
    near++;
    const sin = Math.sin(q.turn), cos = Math.cos(q.turn), at = [box[0], box[1]].flatMap((a) => [box[4], box[5]].map((b) => { const x = q.x + a * cos + b * sin - s.x, z = q.z - a * sin + b * cos - s.z; return [x * Math.cos(s.yaw) - z * Math.sin(s.yaw), x * Math.sin(s.yaw) + z * Math.cos(s.yaw)] as const; }));
    const low = world.terrainHeight(q.x, q.z) + y + box[2] - baseOf(world, s)!, u = at.map((p) => p[0]), n = at.map((p) => p[1]), w = s.width / 2 + MIN_GAP_M;
    // Nothing may stand before the picture within 3 m either, or nobody would see it.
    const apart = Math.min(...u) > w || Math.max(...u) < -w || Math.max(...n) < 0 || Math.min(...n) > 3 || low > s.height + MIN_GAP_M || low + box[3] - box[2] < 0.3;
    assert.ok(apart, s.id + ' is behind ' + q.id);
  }
  assert.ok(near >= 2, near + ' stands near by');
});

test('12. street props that cars can knock over stand clear of the paint', () => {
  const { props } = planLayout(CITIES.at(-1)![1]);
  assert.ok(props.length > 1000);
  for (const s of MURAL_SITES) for (const p of props) {
    const x = p.x - s.x, z = p.z - s.z, u = x * Math.cos(s.yaw) - z * Math.sin(s.yaw), n = x * Math.sin(s.yaw) + z * Math.cos(s.yaw);
    assert.ok(Math.abs(u) > s.width / 2 + 0.4 || n < 0 || n > 0.9, s.id + ' has a ' + p.kind + ' ' + n.toFixed(2) + ' m before it');
  }
});

test('13. people see it: a street or a path within 25 m has every mural in plain sight', () => {
  const ix = CITIES.at(-1)![1];
  for (const s of MURAL_SITES) {
    const [x, z] = pointOf(s, 0, 0.1);
    let best = Infinity;
    for (const r of file.roads) for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1]!, b = r.pts[i]!, n = Math.max(1, Math.ceil(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!)));
      for (let k = 0; k <= n; k++) {
        const dx = a[0]! + ((b[0]! - a[0]!) * k) / n - x, dz = a[1]! + ((b[1]! - a[1]!) * k) / n - z, d = Math.hypot(dx, dz);
        if (d < best && d < 25 && (dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw)) / d > 0.35 && ix.clearance(x, z, dx / d, dz / d, d) >= d - 0.05) best = d;
      }
    }
    assert.ok(best < 25, s.id + ' is out of sight');
  }
});

// ---- the picture

/** Writes down what is drawn, with the cell it is clipped to. */
function recorder(): { pen: Pen; words: string[]; colors: Set<string>; clips: number[][]; depth(): number; lost: number } {
  const words: string[] = [], colors = new Set<string>(), clips: number[][] = [];
  let depth = 0, rect: number[] = [];
  const out = { words, colors, clips, depth: () => depth, lost: 0 } as ReturnType<typeof recorder>;
  const known: Record<string, unknown> = {
    save() { depth++; }, restore() { depth--; }, rect(...r: number[]) { rect = r; }, clip() { clips.push(rect); }, fillText(t: string) { words.push(t); }, strokeText() {},
  };
  out.pen = new Proxy(known, {
    get: (t, k) => t[k as string] ?? ((...a: unknown[]) => { if (a.some((v) => typeof v === 'number' && !Number.isFinite(v))) out.lost++; }),
    set: (_t, k, v) => { if (k === 'fillStyle' || k === 'strokeStyle') colors.add(String(v)); return true; },
  }) as unknown as Pen;
  return out;
}
test('14. one atlas of 2048 x 1024 in two rows of two, every design clipped to its own cell with a gutter all round', () => {
  assert.deepEqual([ATLAS_W, ATLAS_H, CELL.w, CELL.h], [2048, 1024, 1024, 512]);
  assert.ok(ART.x >= 16 && ART.y >= 16 && CELL.w - ART.x - ART.w >= 16 && CELL.h - ART.y - ART.h >= 16);
  assert.deepEqual([0, 1, 2, 3].map(cellOf), [[0, 0], [1024, 0], [0, 512], [1024, 512]]);
  const r = recorder();
  paintAtlas(r.pen);
  assert.deepEqual(r.clips, [0, 1, 2, 3].map((d) => [...cellOf(d), CELL.w, CELL.h]));
  assert.deepEqual([r.depth(), r.lost], [0, 0]);
});

test('15. crimson, ivory and antique gold as ordered, and the words of all four designs', () => {
  assert.deepEqual([CRIMSON, IVORY, GOLD], ['#8b0029', '#f6f1e7', '#d8b878']);
  const r = recorder();
  paintAtlas(r.pen);
  for (const c of [CRIMSON, IVORY, GOLD]) assert.ok(r.colors.has(c), c);
  for (const w of ['1905', 'ANAM', '자유', '정의', '진리', '안암', '입실렌티', ...DESIGNS.flatMap((d) => d.words)]) assert.ok(r.words.includes(w), w);
  assert.equal(new Set(DESIGNS.map((d) => d.title)).size, 4);
});

test('16. walls of other shapes cut only the sides, and never into the part that has to be seen', () => {
  for (const s of MURAL_SITES) {
    const crop = cropOf(s.width, s.height);
    assert.ok(crop <= 1 && crop * ART.w >= SAFE_W - 6, s.id + ' shows ' + (crop * ART.w).toFixed(0) + ' pixels');
    // Undistorted: a pixel is as wide as it is high, but for 2 % on the longest walls.
    assert.ok(Math.abs((s.width / (crop * ART.w)) / (s.height / ART.h) - 1) < 0.02, s.id + ' is stretched');
  }
});

// ---- budget

test('17. one draw, no light, no shadow, nothing for the physics, and no other service is touched', async () => {
  const { v, mod } = await shown();
  showAll(mod, v);
  const stats = mod.system!.stats(), meshes: Mesh[] = [];
  v.scene.traverse((o) => { if (o instanceof Mesh) meshes.push(o); assert.ok(!(o as { isLight?: boolean }).isLight); });
  assert.equal(MAX_DRAW_CALLS, 2);
  assert.ok(meshes.length <= 2 && stats.drawCalls === meshes.length && stats.visibleDrawCalls <= 2);
  assert.deepEqual([stats.pointLightCount, stats.murals, stats.visibleMurals], [0, MURAL_SITES.length, MURAL_SITES.length]);
  assert.ok(stats.triangles <= 200);
  for (const m of meshes) { assert.equal(m.castShadow, false); assert.equal(m.receiveShadow, true); }
  for (let i = 0; i < 5; i++) { mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); }
  assert.equal(mod.tick, undefined);
  assert.deepEqual([v.physicsCalls, v.touched], [[], []]);
  mod.dispose();
});

test('18. it starts without a canvas, a camera or a sky, and leaves out sites that have no ground', () => {
  const scene = new Scene(), system = new StreetMuralsSystem({ scene, world });
  assert.equal(system.stats().visibleMurals, MURAL_SITES.length);
  system.updateCulling(); system.updateEnvironment();
  assert.deepEqual([system.stats().glow, system.stats().wetness], [0, 0]);
  system.dispose();
  const holes = new StreetMuralsSystem({ scene, world: { ...world, terrainHeight: () => Number.NaN } as Services['world'] });
  assert.deepEqual([holes.stats().murals, holes.mesh.visible], [0, false]);
  holes.dispose();
});

// ---- shader: read as a graph, and worked out for one pixel

interface Graph { type: string; traverse(f: (n: unknown) => void): void }
const reads = (node: unknown, value: unknown): boolean => { let found = false; (node as Graph).traverse((n) => { if (n === value) found = true; }); return found; };
interface Pixel { u: number; v: number; look: readonly number[]; night?: number; wet?: number; y?: number; noise?: number; /** metres covered by a pixel */ size?: number }
/** Value of a node at one pixel, with a white picture. Knows just the nodes that this material is made of. */
function work(node: unknown, at: Pixel, looked: number[][] = []): number[] {
  const n = node as { type: string; op: string; method: string; components: string; value: unknown; node: unknown; aNode: unknown; bNode: unknown; cNode: unknown; nodes: unknown[]; uvNode: unknown; getAttributeName?(b: null): string }, go = (m: unknown): number[] => work(m, at, looked);
  if ((node as object) === (positionWorld as object)) return [0, at.y ?? 0, 0];
  const each = (f: (...v: number[]) => number, ...list: number[][]): number[] => Array.from({ length: Math.max(...list.map((l) => l.length)) }, (_, i) => f(...list.map((l) => l[l.length === 1 ? 0 : i]!)));
  switch (n.type) {
    case 'ConstNode': case 'UniformNode': { const v = n.value; return typeof v === 'number' ? [v] : v instanceof Vector2 ? [at.night ?? 0, at.wet ?? 0] : (v as Vector3).toArray(); }
    case 'AttributeNode': return n.getAttributeName!(null) === 'uv' ? [at.u, at.v] : [...at.look];
    case 'SplitNode': { const v = go(n.node); return [...n.components].map((c) => v['xyzw'.indexOf(c)]!); }
    case 'JoinNode': return n.nodes.flatMap(go);
    case 'ConvertNode': case 'VarNode': return go(n.node);
    case 'TextureNode': looked.push(go(n.uvNode)); return [1, 1, 1, 1];
    case 'FunctionOverloadingNode': return [at.noise ?? 0];
    case 'OperatorNode': { const f = { '+': (a: number, b: number) => a + b, '-': (a: number, b: number) => a - b, '*': (a: number, b: number) => a * b, '/': (a: number, b: number) => a / b }[n.op]; assert.ok(f, 'operator ' + n.op); return each(f, go(n.aNode), go(n.bNode)); }
    case 'MathNode': {
      const clamp = (x: number): number => Math.min(1, Math.max(0, x)), f: Record<string, (...v: number[]) => number> = { mix: (a, b, t) => a! + (b! - a!) * t!, min: Math.min, max: Math.max, floor: Math.floor, fract: (x) => x! - Math.floor(x!), abs: Math.abs, fwidth: () => at.size ?? 0.0005, smoothstep: (a, b, x) => { const t = clamp((x! - a!) / (b! - a!)); return t * t * (3 - 2 * t); } };
      assert.ok(f[n.method], 'method ' + n.method);
      return each(f[n.method]!, ...[n.aNode, n.bNode, n.cNode].filter((m) => m !== null && m !== undefined).map(go));
    }
    default: throw new Error('unknown node ' + n.type);
  }
}
const lookOf = (s: MuralSite): number[] => [s.design, s.width, s.height, wallCode(s.wall)];
const paint = (): { m: ReturnType<typeof createMaterials>; free(): void } => { const a = createAtlas(), m = createMaterials(a.texture); return { m, free() { m.dispose(); a.dispose(); } }; };

test('19. each instance shows its own cell of the atlas, upright, whole in height, and nothing of its neighbours', () => {
  const { m, free } = paint();
  for (const s of MURAL_SITES) for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]] as const) {
    const looked: number[][] = [], [cx, cy] = cellOf(s.design), crop = cropOf(s.width, s.height);
    work(m.paint.colorNode, { u, v, look: lookOf(s) }, looked);
    assert.equal(looked.length, 1);
    const [x, y] = [looked[0]![0]! * ATLAS_W, (1 - looked[0]![1]!) * ATLAS_H];
    assert.ok(Math.abs(x - (cx + ART.x + (0.5 + (u - 0.5) * crop) * ART.w)) < 1e-6 && Math.abs(y - (cy + ART.y + (1 - v) * ART.h)) < 1e-6, s.id + ' reads ' + x.toFixed(1) + ', ' + y.toFixed(1));
  }
  free();
});

test('20. paint runs out softly: nothing at the rim, half way within the edge, a full coat inside, and the wall is never drawn over in depth', () => {
  const { m, free } = paint();
  assert.deepEqual([m.paint.transparent, m.paint.depthWrite, m.paint.depthTest, m.paint.metalness], [true, false, true, 0]);
  // Looked at on the face of a brick, beside its joints. Noise of 1 is the deepest pore.
  const y = (3.5 + COURSE.joint) * COURSE.height;
  for (const s of MURAL_SITES) for (const noise of [-1, 0, 1]) {
    const look = lookOf(s), a = (u: number, v: number): number => work(m.paint.opacityNode, { u, v, look, noise, y })[0]!;
    for (const [u, v] of [[0, 0.5], [1, 0.5], [0.5, 0], [0.5, 1], [0, 0], [1, 1]] as const) assert.ok(Math.abs(a(u, v)) < 1e-9, s.id + ' has a hard edge');
    assert.ok(a(0.5, 0.5) > (noise > 0 ? 0.6 : 0.85) && a(0.5, 0.5) <= 1, s.id + ' is too thin: ' + a(0.5, 0.5));
    if (noise === 0) { const half = a(EDGE_M / 2 / s.width, 0.5); assert.ok(half > 0.2 && half < 0.75, 'half way it is ' + half.toFixed(2)); }
  }
  assert.ok(EDGE_M >= 0.08 && EDGE_M <= 0.25 && COAT < 1);
  free();
});

test('21. fine grain of plaster and brick, too faint to hide the picture, and gone before it could sparkle', () => {
  const { m, free } = paint(), brick = MURAL_SITES.find((s) => s.wall === 'brick')!, plaster = MURAL_SITES.find((s) => s.wall === 'plaster')!;
  const tone = (s: MuralSite, p: Partial<Pixel>): number => work(m.paint.colorNode, { u: 0.5, v: 0.5, look: lookOf(s), y: 0.5 * COURSE.height, ...p })[0]!;
  const swing = tone(plaster, { noise: 0.5 }) - tone(plaster, { noise: -0.5 });
  assert.ok(Math.abs(swing) > 0.03 && Math.abs(swing) < 0.3, 'grain of ' + swing.toFixed(2));
  assert.ok(Math.abs(tone(plaster, { noise: 0.5, size: 0.05 }) - tone(plaster, { noise: -0.5, size: 0.05 })) < Math.abs(swing), 'from afar there is less of it');
  // Joints lie at the heights of the courses, and only on brick.
  const at = (k: number): number => (k + COURSE.joint) * COURSE.height;
  for (const k of [3, 410]) assert.ok(tone(brick, { y: at(k) }) < tone(brick, { y: at(k + 0.5) }) * 0.9, 'a joint shows');
  assert.equal(tone(plaster, { y: at(3) }), tone(plaster, { y: at(3.5) }));
  assert.equal(tone(brick, { y: at(3), size: 0.05 }), tone(brick, { y: at(3.5), size: 0.05 }), 'from afar no joint is drawn');
  free();
});

test('22. at night the paint throws back a little warm light, never more than 0.10, and by day none', async () => {
  const { v, mod } = await shown(), { m, free } = paint();
  const at = (night: number): number => { v.environment.night = night; mod.frame!.animate!(FRAME); return mod.system!.stats().glow; };
  assert.deepEqual([at(0), at(DUSK), at(Number.NaN), at(-4)], [0, 0, 0, 0]);
  assert.ok(at(0.36) > 0 && at(0.5) < at(0.7) && at(1) === 1 && at(7) === 1);
  let last = 0;
  for (let n = 0; n <= 1; n += 0.01) { const q = lightStrength(n); assert.ok(q >= last && q <= 1); last = q; }
  assert.ok(reads(m.paint.emissiveNode, m.night));
  const look = lookOf(MURAL_SITES[0]!);
  for (const y of [0, 0.5, 1]) {
    // A white picture is the brightest there can be.
    const lit = work(m.paint.emissiveNode, { u: 0.5, v: y, look, night: 1 });
    for (const c of lit) assert.ok(c > 0.02 && c <= 0.1, 'it gives off ' + c.toFixed(3));
    assert.ok(lit[0]! > lit[2]!, 'the light is warm');
    assert.deepEqual(work(m.paint.emissiveNode, { u: 0.5, v: y, look, night: 0 }), [0, 0, 0]);
  }
  assert.ok(NIGHT_GLOW <= 0.1 && LAMP_TINT.every((c) => c <= 1));
  free();
  mod.dispose();
});

test('23. rain and wetness darken the paint and make it glossier, and damaged weather counts as dry', async () => {
  const { v, mod } = await shown(), { m, free } = paint();
  const at = (wetness: number, rain = 0): number => { Object.assign(v.environment, { wetness, rain }); mod.frame!.animate!(FRAME); return mod.system!.stats().wetness; };
  assert.deepEqual([at(0), at(0.4), at(0.2, 0.7), at(3), at(Number.NaN, Number.NaN), at(-1)], [0, 0.4, 0.7, 1, 0, 0]);
  const look = lookOf(MURAL_SITES[0]!), one = (n: unknown, wet: number): number => work(n, { u: 0.5, v: 0.5, look, wet })[0]!;
  assert.ok(Math.abs(one(m.paint.colorNode, 1) / one(m.paint.colorNode, 0) - WET_SHADE) < 1e-9 && WET_SHADE > 0.4 && WET_SHADE < 0.85);
  assert.ok(Math.abs(one(m.paint.roughnessNode, 0) - ROUGHNESS[0]) < 1e-9 && Math.abs(one(m.paint.roughnessNode, 1) - ROUGHNESS[1]) < 1e-9);
  assert.ok(ROUGHNESS[0] > 0.8 && ROUGHNESS[1] < 0.6 && ROUGHNESS[1] > 0.2, 'wet masonry, not a mirror');
  assert.ok(one(m.paint.roughnessNode, 0.5) < one(m.paint.roughnessNode, 0));
  free();
  mod.dispose();
});

// ---- each frame

test('24. murals beyond 130 m on the ground plane are left out, and the lists hold exactly the others', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const { v, mod } = await shown(), system = mod.system!, { mesh } = system;
  for (const s of MURAL_SITES) for (const [d, on] of [[129.9, true], [130.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const drawn = MURAL_SITES.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 130);
    assert.equal(drawn.includes(s), on, s.id);
    assert.deepEqual(system.visibleMurals.map((p) => p.site.id), drawn.map((q) => q.id));
    assert.deepEqual([mesh.count, mesh.visible], [drawn.length, drawn.length > 0]);
    drawn.forEach((q, i) => {
      const [x, z] = pointOf(q, 0, WALL_OFFSET_M), look = mesh.geometry.getAttribute('aLook');
      assert.deepEqual([mesh.instanceMatrix.array[i * 16 + 12], mesh.instanceMatrix.array[i * 16 + 14]], [Math.fround(x), Math.fround(z)], q.id);
      assert.deepEqual([look.getX(i), look.getY(i), look.getZ(i), look.getW(i)], lookOf(q).map(Math.fround), q.id);
      for (const p of cornersOf(mesh, i)) assert.ok(mesh.boundingSphere!.distanceToPoint(p) < 0.01, q.id + ' leaves its bounds');
    });
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(FRAME);
  assert.deepEqual([system.stats().visibleDrawCalls, system.stats().visibleTriangles], [0, 0]);
  v.camera.position.x = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(system.stats().visibleMurals, 0, 'a broken camera keeps the last picture');
  v.camera.position.set(MURAL_SITES[0]!.x, 5, MURAL_SITES[0]!.z);
  mod.reset!(1);
  assert.ok(system.stats().visibleMurals >= 1);
  mod.dispose();
});

test('25. a frame allocates nothing, also while murals come and go', async () => {
  const { v, mod } = await shown(), { stream, animate } = mod.frame!;
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 500 === 0) v.camera.position.x = i % 1000 ? -380 : 120; stream!(FRAME); animate!(FRAME); }
    return process.memoryUsage().heapUsed - from;
  };
  run(100_000);
  // Short runs, so that the collector does not hide what was made. The middle one is safe from a run in which it did come by.
  const grown = Array.from({ length: 15 }, () => run(10_000)).sort((a, b) => a - b)[7]!;
  // The smallest object takes 16 bytes, which would come to 160 kB.
  assert.ok(grown < 100_000, grown + ' bytes');
  mod.dispose();
});

test('26. dispose() frees geometry, material, picture and instances once, may run twice, and the module can start again', async () => {
  const { v, mod } = await shown(), system = mod.system!, things = new Set<BufferGeometry | Material | Texture | InstancedMesh>([system.atlas.texture, system.mesh, system.mesh.geometry, system.mesh.material as MeshStandardNodeMaterial]);
  assert.equal(things.size, 4);
  let freed = 0;
  for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed++; });
  mod.dispose();
  mod.dispose();
  system.dispose();
  assert.equal(freed, things.size);
  assert.deepEqual([v.scene.children.length, mod.system], [0, null]);
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); mod.reset!(1); system.updateCulling(); system.updateEnvironment(); system.reset();
  assert.ok(system.isDisposed && system.stats().visibleMurals === 0 && system.stats().drawCalls === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  mod.dispose();
});

// ---- wiring

test('27. the wiring adds one import and one entry right after anamStreetBanners, and nothing else', () => {
  const name = 'patches/w26_anam_street_murals_wiring.patch', line = "import { createModule as anamStreetMurals } from '../places/anam_street_murals/module.ts';", lines = text(name).split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length, plus[0]], [2, 1, line]);
  assert.equal(plus[1], minus[0]!.replace('anamStreetBanners, interiorLife,', 'anamStreetBanners, anamStreetMurals, interiorLife,'));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('anamStreetMurals')) {
    assert.ok(modules.includes(line));
    assert.match(modules, /anamStreetBanners, anamStreetMurals,/);
    return;
  }
  // The patch goes onto the file as it is now.
  const dir = mkdtempSync(join(tmpdir(), 'w26-murals-'));
  try {
    mkdirSync(join(dir, 'src/app'), { recursive: true });
    writeFileSync(join(dir, 'src/app/modules.ts'), modules);
    execFileSync('git', ['apply', fileURLToPath(new URL(name, ROOT))], { cwd: dir, env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
    const wired = readFileSync(join(dir, 'src/app/modules.ts'), 'utf8');
    assert.ok(wired.includes(line) && wired.includes('campusSportsCraft, anamStreetBanners, anamStreetMurals, interiorLife, actors,'));
  } finally { rmSync(dir, { recursive: true }); }
});

test('28. the group fits the warm-up of details, once the parent names it there', () => {
  assert.deepEqual(readdirSync(new URL('src/places/anam_street_murals/', ROOT)).sort(), ['atlas.ts', 'geometry.ts', 'index.ts', 'materials.ts', 'module.ts', 'sites.ts', 'system.ts']);
  if (!text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) return;
  const q = new Group();
  q.name = MODULE_NAME;
  assert.ok(isDeferredDetailRoot(q));
});
