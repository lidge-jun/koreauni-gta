/**
 * GameModule 'anam_street_banners': real lamp posts on the real map, free air round the cloth, the look in its budget, night, rain and wind.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three/webgpu';
import type { Material, MeshStandardNodeMaterial, Texture } from 'three/webgpu';
import { buildChunk, withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { Builder, seeded } from '../../src/city/core/geo.ts';
import type { GeoData } from '../../src/city/core/geo.ts';
import { signalsOf } from '../../src/city/props/furniture.ts';
import { groundY, wallDistance } from '../../src/city/props/ground.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { buildProto } from '../../src/city/props/protos.ts';
import { buildCampusLamp } from '../../src/city/props/street.ts';
import type { ProtoName } from '../../src/city/props/street.ts';
import { FONT_FILES } from '../../src/city/signs/font.ts';
import { SignSheet } from '../../src/city/signs/sheet.ts';
import type { GameEvents } from '../../src/contracts/events.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { KINDS as STREET_KINDS, STANDS } from '../../src/places/anam_front_district/sites.ts';
import {
  ARM_REACH_M, ART, ATLAS_H, ATLAS_W, BANNER_SITES, bracketGeometry, CLAMP, CLOTH, clothGeometry, COLUMN_W, createAnamStreetBanners, createAtlas, createMaterials, createModule, CULL_DISTANCE_M, DESIGNS, DUSK, footOf,
  lightStrength, MAX_DRAW_CALLS, MIN_AIR_CLEARANCE_M, MIN_FOOT_M, MIN_ROAD_SIGHT, MIN_SIGNAL_CLEARANCE_M, MIN_WALL_CLEARANCE_M, MODULE_NAME, NIGHT_GLOW, nextSeconds, pointOf, POSTS, RETURN_DISTANCE_M, shaftRadius,
  SLEEVE_RADIUS_M, StreetBannersSystem, SWING_M, swingAt, WAVES, GUST, WET_CALM, WIND_PERIOD_S,
} from '../../src/places/anam_street_banners/index.ts';
import type { AnamStreetBannersModule, BannerSite, PostKind } from '../../src/places/anam_street_banners/index.ts';
import { KINDS } from '../../src/places/world_impacts/kinds.ts';
import { cityThings } from '../../src/places/world_impacts/layout.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import { loadFonts, shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const ix = new CityIndex(withSurveyed(cityData(world, shopFiles())));
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
type P3 = readonly [x: number, y: number, z: number];
const around = (s: Pick<BannerSite, 'x' | 'z'>, m: number): string[] => [...new Set([-m, 0, m].flatMap((a) => [-m, 0, m].map((b) => chunkOf(s.x + a, s.z + b))))];
const site = (id: string): BannerSite => BANNER_SITES.find((s) => s.id === id)!;

// ---- the map, read here on its own so that the module does not check itself

const segmentDistance = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const dx = b[0]! - a[0]!, dz = b[1]! - a[1]!, q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (z - a[1]!) * dz) / q)) : 0;
  return Math.hypot(x - a[0]! - t * dx, z - a[1]! - t * dz);
};
/** Name of the nearest carriageway and the distance to its edge. */
function roadAt(x: number, z: number): { name: string | null; d: number } {
  let best: { name: string | null; d: number } = { name: null, d: Infinity };
  for (const r of file.roads) if (r.drive && !r.tunnel) for (let i = 1; i < r.pts.length; i++) { const d = segmentDistance(x, z, r.pts[i - 1]!, r.pts[i]!) - r.width / 2; if (d < best.d) best = { name: r.name ?? null, d }; }
  return best;
}
/** The post of the city at a site, or undefined. */
const postAt = (s: BannerSite): { x: number; y: number; z: number; yaw: number } | undefined => cityThings(ix, chunkOf(s.x, s.z)).props.find((p) => p.kind === s.post && p.scale === 1 && Math.hypot(p.x - s.x, p.z - s.z) < 0.002);
/** Lowest height of cloth, sleeve and arm over the ground below them. */
function footRoom(s: BannerSite): number {
  const y = footOf(world, s)! + POSTS[s.post].low;
  let room = Infinity;
  for (let u = 0; u <= ARM_REACH_M; u += 0.02) for (const n of [-SWING_M, 0, SWING_M]) { const [x, z] = pointOf(s, u, n); room = Math.min(room, y - SLEEVE_RADIUS_M - Math.max(groundY(ix, x, z), world.ground(x, z)?.y ?? -Infinity)); }
  return room;
}
/** Distance from a point to the space that cloth, sleeves and arms can fill. */
function toBanner(s: BannerSite, y0: number, p: P3): number {
  const dx = p[0] - s.x, dz = p[2] - s.z, sin = Math.sin(s.turn), cos = Math.cos(s.turn), u = dx * cos - dz * sin, n = dx * sin + dz * cos, v = p[1] - y0;
  return Math.hypot(Math.max(0, CLOTH.gap - 0.02 - u, u - ARM_REACH_M), Math.max(0, -0.03 - v, v - CLOTH.height - 0.03), Math.max(0, Math.abs(n) - SWING_M));
}
interface Met { d: number; what: string }
/** Nearest thing to every banner, by points on the triangles at most 0.1 m apart. */
class Air {
  readonly near = new Map<string, Met>();
  readonly sites: readonly (BannerSite & { y0: number })[];
  triangles = 0;
  constructor(sites: readonly BannerSite[]) { this.sites = sites.map((s) => ({ ...s, y0: footOf(world, s)! + POSTS[s.post].low })); }
  add(what: string, a: P3, b: P3, c: P3, own: (s: BannerSite, x: number, z: number) => boolean = () => false): void {
    for (const s of this.sites) {
      if (Math.min(a[0], b[0], c[0]) > s.x + 3 || Math.max(a[0], b[0], c[0]) < s.x - 3 || Math.min(a[2], b[2], c[2]) > s.z + 3 || Math.max(a[2], b[2], c[2]) < s.z - 3 || Math.min(a[1], b[1], c[1]) > s.y0 + 3.5 || Math.max(a[1], b[1], c[1]) < s.y0 - 2) continue;
      this.triangles++;
      const l = (p: P3, q: P3): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), n = Math.min(300, Math.max(1, Math.ceil(Math.max(l(a, b), l(b, c), l(c, a)) / 0.1)));
      for (let i = 0; i <= n; i++) for (let k = 0; k <= n - i; k++) {
        const q = n - i - k, p: P3 = [(a[0] * i + b[0] * k + c[0] * q) / n, (a[1] * i + b[1] * k + c[1] * q) / n, (a[2] * i + b[2] * k + c[2] * q) / n];
        if (own(s, p[0], p[2])) continue;
        const d = toBanner(s, s.y0, p), old = this.near.get(s.id);
        if (!old || d < old.d) this.near.set(s.id, { d, what });
      }
    }
  }
  geo(what: string, g: GeoData, place: (p: P3) => P3, own?: (s: BannerSite, x: number, z: number) => boolean): void {
    for (const part of g.parts) for (let i = 0; i < part.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => { const k = part.index[i + j]! * 3; return place([part.position[k]!, part.position[k + 1]!, part.position[k + 2]!]); }) as [P3, P3, P3];
      this.add(what, a, b, c, own);
    }
  }
  check(least = MIN_AIR_CLEARANCE_M): string[] { return [...this.near].filter(([, m]) => m.d < least).map(([id, m]) => id + ' is ' + m.d.toFixed(2) + ' m from ' + m.what); }
}
const PROTOS = new Map<string, GeoData>();
const proto = (n: string): GeoData => { let g = PROTOS.get(n); if (!g) PROTOS.set(n, g = buildProto(n as ProtoName, 0)); return g; };
const placed = (x: number, y: number, z: number, yaw: number, k: number) => ([a, b, c]: P3): P3 => { const s = Math.sin(yaw), o = Math.cos(yaw); return [x + (a * o + c * s) * k, y + b * k, z + (-a * s + c * o) * k]; };
/** Without the sign fonts, which are no part of this repository, chunks can only be built in their plainer form. */
const FONTS = Object.values(FONT_FILES).every((f) => existsSync(new URL('public/assets/city/fonts/' + f, ROOT))) ? loadFonts() : null;
/** Everything the city itself draws: streets, buildings, signs, wires, signals, lanterns, trees and lamp posts. */
function cityAir(sites: readonly BannerSite[]): Air {
  const air = new Air(sites), own = (s: BannerSite, x: number, z: number): boolean => s.post === 'campusLamp' && Math.hypot(x - s.x, z - s.z) < 0.75;
  for (const key of new Set(sites.flatMap((s) => around(s, 8)))) {
    const [cx, cz] = key.split('_').map(Number) as [number, number];
    for (const layer of FONTS ? (['base', 'detail'] as const) : (['base'] as const)) {
      const { geo } = buildChunk(ix, cx, cz, FONTS ? 0 : 1, FONTS ?? new Map(), layer), o = geo.origin;
      air.geo('the city', geo, (p) => [p[0] + o[0], p[1] + o[1], p[2] + o[2]], own);
    }
    const { trees, props } = cityThings(ix, key);
    for (const t of trees) if (sites.some((s) => Math.hypot(s.x - t.x, s.z - t.z) < 12)) air.geo('a ' + t.name, proto(t.name), placed(t.x, t.y, t.z, t.yaw, t.scale));
    for (const p of props) if (p.kind === 'lampPost' && sites.some((s) => { const d = Math.hypot(s.x - p.x, s.z - p.z); return d < 12 && d > 0.01; })) air.geo('a lamp post', proto('lampPost'), placed(p.x, p.y, p.z, p.yaw, p.scale));
  }
  return air;
}

// ---- a scene without a browser

type Hit = GameEvents['vehicle.collided'];
interface View { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number; wetness: number; rain: number }; readonly physicsCalls: string[]; readonly touched: string[]; hit(e: Partial<Hit> & Pick<Hit, 'at'>): void; listeners(): number }
function view(): View {
  const scene = new Scene(), camera = new PerspectiveCamera(), physicsCalls: string[] = [], touched: string[] = [], heard = new Set<(e: Hit) => void>();
  camera.position.set(0, 5, 20);
  const environment = { night: 0, clockMinutes: 780, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, weather: 'clear', rain: 0, wetness: 0 };
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const quiet = (what: string): object => new Proxy({}, { get: (_t, k) => { touched.push(what + '.' + String(k)); return () => () => undefined; } });
  const events = { emit() {}, on(k: string, f: (e: Hit) => void) { if (k !== 'vehicle.collided') { touched.push('events.' + k); return () => {}; } heard.add(f); return () => { heard.delete(f); }; } };
  const save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} };
  const services = { world, scene, camera, environment, physics, assets, save, events, input: quiet('input'), places: quiet('places'), entities: { playerId: 1, get: () => null }, hud: emptyHud(), random: () => () => 0.5 } as unknown as Services;
  return { services, scene, camera, environment, physicsCalls, touched, hit(e) { for (const f of heard) f({ vehicle: 1 as Hit['vehicle'], other: null, impulse: 100, ...e }); }, listeners: () => heard.size };
}
async function shown(v = view()): Promise<{ v: View; mod: AnamStreetBannersModule }> {
  const mod = createAnamStreetBanners(v.services);
  await mod.init();
  return { v, mod };
}
/** Makes every banner visible, whatever the distance. */
function showAll(mod: AnamStreetBannersModule, v: View): void { v.camera.position.set(Number.NaN, 5, Number.NaN); mod.reset!(1); }
/** Corners of a mesh on the map. Clamps move out by the radius of their post, as the vertex shader does it. */
function cornersOf(mod: AnamStreetBannersModule, layer: 0 | 1, row: number): Vector3[] {
  const mesh = mod.system!.meshes[layer]!, g = mesh.geometry, at = g.getAttribute('position'), m = new Matrix4().fromArray(mesh.instanceMatrix.array, row * 16), push = g.getAttribute('aPush'), post = g.getAttribute('aPost');
  return Array.from({ length: at.count }, (_, i) => {
    const p = new Vector3().fromBufferAttribute(at, i).applyMatrix4(m);
    if (layer === 1) return p;
    const r = post.getZ(row) + (post.getW(row) - post.getZ(row)) * push.getZ(i), ux = post.getX(row), uz = post.getY(row);
    return p.add(new Vector3((ux * push.getX(i) - uz * push.getY(i)) * r, 0, (uz * push.getX(i) + ux * push.getY(i)) * r));
  });
}

// ---- places

test('1. anam_street_banners is a module of its own, init() may run twice, and its group stands still at the origin', async () => {
  const v = view(), mod = createModule(v.services);
  assert.equal(mod.name, 'anam_street_banners');
  await mod.init();
  await mod.init();
  const roots = v.scene.children.filter((c) => c.name === 'anam_street_banners');
  assert.equal(roots.length, 1);
  assert.equal(v.listeners(), 1);
  assert.deepEqual([roots[0]!.type, roots[0]!.matrixAutoUpdate, roots[0]!.matrix.elements], ['Group', false, new Matrix4().elements]);
  mod.dispose();
});

test('2. twenty banners in four zones, every design five times, neighbours of a street in turn crimson and ivory', () => {
  assert.ok(BANNER_SITES.length >= 16 && BANNER_SITES.length <= 20);
  assert.equal(new Set(BANNER_SITES.map((s) => s.id)).size, BANNER_SITES.length);
  for (const zone of ['main_gate', 'anam_ro', 'goryeodae_ro', 'central_plaza'] as const) {
    const list = BANNER_SITES.filter((s) => s.zone === zone);
    assert.equal(list.length, 5, zone);
    list.slice(1).forEach((s, i) => assert.notEqual(DESIGNS[s.design].ground, DESIGNS[list[i]!.design].ground, s.id));
  }
  for (const d of [0, 1, 2, 3]) assert.equal(BANNER_SITES.filter((s) => s.design === d).length, 5);
  for (const a of BANNER_SITES) for (const b of BANNER_SITES) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 15, a.id + ' and ' + b.id);
});

test('3. every banner hangs on a lamp post that the city really draws, within 2 mm, and its arm points away from the carriageway', () => {
  for (const s of BANNER_SITES) {
    const p = postAt(s);
    assert.ok(p, s.id + ' has no ' + s.post);
    assert.ok(Math.abs(p.y - footOf(world, s)!) < 0.002, s.id + ' starts ' + (p.y - footOf(world, s)!).toFixed(3) + ' m off the foot');
    // Both kinds of post look towards (-sin yaw, -cos yaw), where the street is.
    assert.ok(Math.cos(s.turn) * Math.sin(p.yaw) - Math.sin(s.turn) * Math.cos(p.yaw) > 0.9999, s.id + ' is askew');
    assert.ok(roadAt(...pointOf(s, ARM_REACH_M, 0)).d >= 0.5, s.id + ' reaches over a carriageway');
    if (s.post === 'campusLamp') assert.ok(campusLamps(ix).some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 0.002), s.id);
  }
});

test('4. gate, 안암로 and 고려대로 use the posts of the avenues, the plaza its lanterns, and no banner hangs on a pole with cables', () => {
  for (const s of BANNER_SITES) {
    const { name } = roadAt(s.x, s.z);
    if (s.zone === 'central_plaza') assert.deepEqual([s.post, s.x > -160 && s.x < 100 && s.z > -140 && s.z < 50], ['campusLamp', true], s.id);
    else assert.deepEqual([s.post, name], ['lampPost', s.zone === 'goryeodae_ro' ? '고려대로' : '안암로'], s.id);
    if (s.zone === 'main_gate') assert.ok(Math.hypot(s.x, s.z) < 90, s.id);
  }
  for (const id of ['station_east', 'station_west']) assert.ok(world.points.some((p) => p.kind === 'subway_entrance' && Math.hypot(p.position.x - site(id).x, p.position.z - site(id).z) < 40), id);
  const poles = ix.data.roads.flatMap((r) => polesOf(ix, r));
  assert.ok(poles.length > 500);
  for (const s of BANNER_SITES) assert.ok(poles.every((p) => Math.hypot(p.x - s.x, p.z - s.z) > 2), s.id);
});

test('5. the lanterns chosen do not already carry a banner of the city', () => {
  // The same draw as buildCampusLamp() in src/city/props/street.ts.
  assert.match(text('src/city/props/street.ts'), /seeded\('lamp ' \+ Math\.round\(p\.x\) \+ ' ' \+ Math\.round\(p\.z\)\)\(\); if \(seed < 0\.62\) lampBanner/);
  for (const s of BANNER_SITES) if (s.post === 'campusLamp') assert.ok(seeded('lamp ' + Math.round(s.x) + ' ' + Math.round(s.z))() >= 0.62, s.id);
});

test('6. everything that hangs keeps 3.1 m over the ground and ends below 4.7 m', async () => {
  assert.equal(MIN_FOOT_M, 3.1);
  const { v, mod } = await shown();
  showAll(mod, v);
  BANNER_SITES.forEach((s, row) => {
    assert.ok(footRoom(s) >= MIN_FOOT_M, s.id + ' hangs ' + footRoom(s).toFixed(3) + ' m high');
    const all = [...cornersOf(mod, 0, row), ...cornersOf(mod, 1, row)], foot = footOf(world, s)!;
    for (const p of all) assert.ok(p.y - Math.max(groundY(ix, p.x, p.z), world.ground(p.x, p.z)!.y) >= MIN_FOOT_M, s.id + ': a corner is only ' + (p.y - groundY(ix, p.x, p.z)).toFixed(3) + ' m high');
    const top = Math.max(...all.map((p) => p.y)) - foot;
    assert.ok(top > 4.55 && top < 4.7, s.id + ' ends at ' + top.toFixed(2));
    if (s.post === 'campusLamp') assert.ok(top < 4.66, 'the lantern post is 4.66 m high');
  });
  mod.dispose();
});

/** Largest radius of a drawn post at a height, by cutting its triangles. */
function drawnRadius(g: GeoData, x: number, z: number, y: number, reach: number): number {
  let r = 0;
  const o = g.origin;
  for (const q of g.parts) for (let i = 0; i < q.index.length; i += 3) {
    const t = [0, 1, 2].map((j) => { const k = q.index[i + j]! * 3; return [q.position[k]! + o[0] - x, q.position[k + 1]! + o[1], q.position[k + 2]! + o[2] - z] as const; });
    if (t.some((p) => Math.hypot(p[0], p[2]) > reach)) continue;
    for (let j = 0; j < 3; j++) { const a = t[j]!, b = t[(j + 1) % 3]!; if (a[1] === b[1] || (a[1] - y) * (b[1] - y) > 0) continue; const w = (y - a[1]) / (b[1] - a[1]); r = Math.max(r, Math.hypot(a[0] + (b[0] - a[0]) * w, a[2] + (b[2] - a[2]) * w)); }
  }
  return r;
}
test('7. both clamps close round the drawn shaft: no air to speak of, and at most a hair of steel inside', () => {
  const b = new Builder([0, 0, 0], true), sheet = new SignSheet(1024, 128);
  buildCampusLamp({ b, sheet, fonts: new Map(), near: true, rich: false, props: {} } as unknown as Parameters<typeof buildCampusLamp>[0], { x: site('plaza_west').x, y: 0, z: site('plaza_west').z, dx: 0, dz: 1, height: 9, transformer: false, lit: true });
  const drawn: Record<PostKind, [GeoData, number, number]> = { lampPost: [proto('lampPost'), 0, 0], campusLamp: [b.finish(), site('plaza_west').x, site('plaza_west').z] };
  for (const kind of ['lampPost', 'campusLamp'] as const) for (const y of [POSTS[kind].low, POSTS[kind].low + CLOTH.height]) {
    const [g, x, z] = drawn[kind], real = drawnRadius(g, x, z, y, 0.12), inner = shaftRadius(kind, y) + CLAMP.slack;
    assert.ok(real > 0.02, kind + ' is there at ' + y);
    assert.ok(Math.abs(inner - real) < 0.003, kind + ' at ' + y.toFixed(2) + ': clamp ' + inner.toFixed(4) + ', post ' + real.toFixed(4));
  }
  assert.equal(shaftRadius('campusLamp', 9), 0);
});

test('8. walls stay 1 m and signals 5 m away, and no arm of a signal reaches the cloth', () => {
  const signals = new Set(BANNER_SITES.flatMap((s) => around(s, 20))), poles = [...signals].flatMap((k) => signalsOf(ix, k));
  assert.ok(poles.length > 20);
  for (const s of BANNER_SITES) {
    const end = pointOf(s, ARM_REACH_M, 0), wall = Math.min(wallDistance(ix, ...end, 12), wallDistance(ix, s.x, s.z, 12));
    assert.ok(wall >= MIN_WALL_CLEARANCE_M, s.id + ' is ' + wall.toFixed(2) + ' m from a wall');
    for (const p of poles) assert.ok(Math.hypot(p.x - s.x, p.z - s.z) >= MIN_SIGNAL_CLEARANCE_M, s.id + ' is ' + Math.hypot(p.x - s.x, p.z - s.z).toFixed(1) + ' m from a signal');
  }
});

test('9. crowns of trees, buildings, signs, wires and other lamps of the city leave half a metre of air', () => {
  const air = cityAir(BANNER_SITES);
  assert.deepEqual(air.check(), []);
  assert.ok(air.triangles > 300, air.triangles + ' triangles near a banner');
});

test('10. flags, plates and all else of anam_front_district that reaches so high leaves half a metre of air', () => {
  let high = 0;
  for (const q of STANDS) {
    const k = STREET_KINDS[q.model], top = world.terrainHeight(q.x, q.z) + q.lift + k.max[1], reach = Math.hypot(Math.max(-k.min[0], k.max[0]), Math.max(-k.min[2], k.max[2]));
    for (const s of BANNER_SITES) {
      const y0 = footOf(world, s)! + POSTS[s.post].low, d = Math.hypot(q.x - s.x, q.z - s.z);
      if (d > 60 || top < y0 - MIN_AIR_CLEARANCE_M) continue;
      high++;
      assert.ok(d - reach - ARM_REACH_M >= MIN_AIR_CLEARANCE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + q.id);
    }
  }
  assert.ok(high > 10, high + ' high things near by');
});

/** Modules that need the files of their models, a page or a build by Vite. */
const NOT_HERE = new Set([
  'places/campus', 'places/biz_inchon', 'places/posco_lib', 'places/sk_samsung', 'places/media_jeonggyeong', 'places/piville', 'places/hana_sci', 'places/science_plaza', 'places/anam_interiors',
  'places/tripo_heroes', 'places/anam_front_district', 'places/campus_gates', 'places/weather_life', 'places/beophu_district', 'places/skyline_craft', 'places/humanities_hall', 'places/world_impacts',
  'places/medice', 'places/hospital_district', 'gameplay/dynamic_events', 'gameplay/ku_activities', 'gameplay/npc_interactions',
]);
test('11. signs, string lights, garlands and everything else that other modules draw leave half a metre of air', async () => {
  const names = [...text('src/app/modules.ts').matchAll(/from '\.\.\/((?:places|gameplay|actors)\/\w+)\/module\.ts'/g)].map((m) => m[1]!).filter((n) => !n.endsWith(MODULE_NAME));
  const air = new Air(BANNER_SITES), drew = new Set<string>(), m = new Matrix4(), p = [new Vector3(), new Vector3(), new Vector3()] as const;
  for (const name of names) {
    const v = view();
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
          p.forEach((c, j) => c.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          air.add(o.name + ' of ' + name, p[0].toArray(), p[1].toArray(), p[2].toArray());
        }
      }
    });
    mod.dispose();
  }
  for (const name of ['places/night_campus', 'places/anam_night_lanterns', 'places/campus_festival', 'places/anam_signage_craft', 'places/road_craft', 'places/anam_bus_shelters', 'places/anam_subway_craft', 'places/campus_flora', 'places/campus_transit']) assert.ok(drew.has(name), name + ' was asked');
  assert.ok(drew.size >= 30, drew.size + ' modules');
  assert.deepEqual(air.check(), []);
});

/** Share of views from the carriageway in which no tree is in front of the cloth. */
function sight(s: BannerSite): number {
  const trees: Mesh[] = [], paint = new MeshBasicMaterial({ side: DoubleSide }), ray = new Raycaster(), y0 = footOf(world, s)! + POSTS[s.post].low;
  for (const key of around(s, 40)) for (const t of cityThings(ix, key).trees) if (Math.hypot(t.x - s.x, t.z - s.z) < 40) for (const part of proto(t.name).parts) {
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(part.position, 3)); g.setIndex(new BufferAttribute(part.index, 1));
    const m = new Mesh(g, paint); m.position.set(t.x, t.y, t.z); m.rotation.y = t.yaw; m.scale.setScalar(t.scale); m.updateMatrixWorld(); trees.push(m);
  }
  let clear = 0, all = 0;
  for (const side of [-1, 1]) for (const u of [-4.5, -7.5, -11]) for (const d of [8, 12, 18, 25, 32]) for (const v of [0.35, 1.1]) {
    const [x, z] = pointOf(s, u, d * side), eye = new Vector3(x, world.terrainHeight(x, z) + 1.35, z), [cx, cz] = pointOf(s, CLOTH.gap + CLOTH.width / 2, 0), to = new Vector3(cx, y0 + v, cz).sub(eye);
    ray.far = to.length() - 0.05; ray.set(eye, to.normalize()); all++;
    if (ray.intersectObjects(trees, false).length === 0) clear++;
  }
  return clear / all;
}
test('12. from the carriageway, 8 to 32 m away, trees leave every banner in sight in at least seven views of ten', () => {
  const list = BANNER_SITES.map((s) => ({ id: s.id, share: sight(s) }));
  assert.deepEqual(list.filter((q) => q.share < MIN_ROAD_SIGHT).map((q) => q.id + ' ' + q.share.toFixed(2)), []);
  assert.ok(list.reduce((n, q) => n + q.share, 0) / list.length > 0.85, 'on average');
});

test('13. the checks notice a bad place', () => {
  const s = site('gate_left');
  assert.equal(postAt({ ...s, x: s.x + 0.01 }), undefined, 'a centimetre beside the post');
  assert.equal(postAt({ ...s, post: 'campusLamp' }), undefined);
  // Posts that were turned down: a crown grows into the cloth of the first, and trees hide the second.
  const street = (id: string, x: number, z: number): BannerSite => {
    const p = cityThings(ix, chunkOf(x, z)).props.find((q) => q.kind === 'lampPost' && Math.hypot(q.x - x, q.z - z) < 0.01)!;
    return { ...s, id, x: p.x, z: p.z, turn: Math.atan2(-Math.cos(p.yaw), Math.sin(p.yaw)) };
  };
  const crowned = street('crowned', -214.245, 193.923), hidden = street('hidden', -543.135, 207.534);
  assert.ok(postAt(crowned) && postAt(hidden));
  assert.match(cityAir([crowned]).check().join(), /^crowned is 0\.\d\d m from a tree/);
  assert.ok(sight(hidden) < MIN_ROAD_SIGHT);
  const low = POSTS.lampPost as { low: number }, was = low.low;
  try { low.low = 3.05; assert.ok(footRoom(s) < MIN_FOOT_M); } finally { low.low = was; }
  assert.ok(footRoom(s) >= MIN_FOOT_M);
});

test('14. a site without ground or with a broken number is left out', () => {
  const v = view(), s = BANNER_SITES[0]!;
  assert.equal(footOf({ terrainHeight: () => Number.NaN }, s), null);
  const system = new StreetBannersSystem(v.services, [s, { ...s, x: Number.NaN }, { ...s, z: Infinity }, { ...s, turn: Number.NaN }]);
  assert.deepEqual(system.placements.map((p) => p.site), [s]);
  system.dispose();
  const none = new StreetBannersSystem({ ...v.services, world: { ...world, terrainHeight: () => Number.NaN } });
  none.updateCulling();
  assert.deepEqual([none.placements.length, none.stats().visibleDrawCalls], [0, 0]);
  none.dispose();
});

// ---- look

test('15. budget: two instanced meshes, no light, no shadow casting, no collider, and nothing asks for keys or screen', async () => {
  const { v, mod } = await shown(), { meshes } = mod.system!;
  assert.deepEqual([MAX_DRAW_CALLS, meshes.length], [2, 2]);
  let drawables = 0;
  mod.system!.root.traverse((o) => {
    assert.equal((o as { isLight?: boolean }).isLight ?? false, false, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    drawables++;
    assert.ok(o instanceof InstancedMesh, o.name);
    assert.deepEqual([o.castShadow, o.receiveShadow, o.matrixAutoUpdate, Array.isArray(o.material)], [false, true, false, false], o.name);
    // three.js draws see-through material with two sides twice.
    assert.equal((o.material as Material).transparent, false, o.name);
  });
  assert.equal(drawables, 2);
  for (let i = 0; i < 5; i++) { mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); }
  const stats = mod.system!.stats();
  assert.deepEqual([stats.drawCalls, stats.pointLightCount, stats.banners], [2, 0, BANNER_SITES.length]);
  assert.ok(stats.triangles > 5000 && stats.triangles < 20_000, stats.triangles + ' triangles');
  assert.equal(mod.tick, undefined);
  mod.dispose();
  assert.deepEqual([v.physicsCalls, v.touched], [[], []]);
  assert.deepEqual(v.services.hud, emptyHud());
});

test('16. no mesh needs more than eight vertex buffers, the most that WebGPU takes, motion included', async () => {
  const { mod } = await shown();
  for (const m of mod.system!.meshes) {
    // One more for the matrices of the instances, and one for those of the frame before.
    const buffers = new Set(Object.values(m.geometry.attributes)).size + 2;
    assert.ok(buffers <= 8, m.name + ' needs ' + buffers);
    assert.equal(m.instanceColor, null);
  }
  mod.dispose();
});

test('17. the source makes everything itself: no files, clock, chance, lights, colliders, keys or screen', () => {
  const dir = 'src/places/anam_street_banners/', files = readdirSync(new URL(dir, ROOT));
  assert.ok(files.length >= 7);
  for (const f of files) {
    const code = text(dir + f);
    assert.ok(!/\.(glb|gltf|png|jpe?g|webp|ktx2|hdr)\b|https?:|assets\.load|fetch\(|PointLight\(|SpotLight\(|Math\.random|Date\.now|addStatic|addSensor|\.physics\b|\.hud\b|\.input\b|'interact'|castShadow = true/.test(code), f);
    assert.ok(code.split('\n').length <= 351, f + ' is too long');
  }
});

test('18. a cloth of 0.58 x 1.45 m between two arms, clear of the post, with sound corners and normals', async () => {
  assert.deepEqual([CLOTH.width, CLOTH.height], [0.58, 1.45]);
  const cloth = clothGeometry(), bracket = bracketGeometry();
  cloth.computeBoundingBox(); bracket.computeBoundingBox();
  const c = cloth.boundingBox!, b = bracket.boundingBox!;
  assert.ok(Math.abs(c.max.x - c.min.x - 0.58) < 1e-6 && Math.abs(c.min.x - CLOTH.gap) < 1e-6);
  assert.ok(Math.abs(c.max.y - c.min.y - 1.45 - 2 * SLEEVE_RADIUS_M) < 1e-3, 'cloth and the two sleeves');
  assert.ok(Math.abs(b.max.x - ARM_REACH_M) < 1e-3 && b.max.x > c.max.x, 'the arms end outside the cloth');
  const widest = Math.max(...BANNER_SITES.flatMap((s) => [0, CLOTH.height].map((h) => shaftRadius(s.post, POSTS[s.post].low + h)))) + CLAMP.slack + CLAMP.wall;
  assert.ok(widest < CLOTH.gap - 0.03, 'the clamp ends before the cloth');
  for (const g of [cloth, bracket]) {
    const n = g.getAttribute('normal'), at = g.getAttribute('position');
    for (let i = 0; i < n.count; i++) assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-4 && Number.isFinite(at.getX(i) + at.getY(i) + at.getZ(i)));
  }
  const uv = cloth.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) assert.ok(uv.getX(i) >= -1e-6 && uv.getX(i) <= 1 + 1e-6 && uv.getY(i) >= -1e-6 && uv.getY(i) <= 1 + 1e-6);
});

/** A canvas that writes down what is written on it. */
function recordCanvas(): { texts: { t: string; x: number }[]; sizes: string[]; fills: string[]; restore(): void } {
  const texts: { t: string; x: number }[] = [], sizes: string[] = [], fills: string[] = [];
  let left = 0, style = '';
  const own: Record<string, unknown> = { fillText: (t: string) => { texts.push({ t, x: left }); }, translate: (x: number) => { left = x; }, fillRect: (x: number, y: number, w: number, h: number) => { fills.push([style, x, y, w, h].join(' ')); } };
  const g = new Proxy(own, { get: (o, k: string) => o[k] ?? (() => {}), set: (_o, k, v) => { if (k === 'fillStyle') style = String(v); return true; } });
  const page = globalThis as { OffscreenCanvas?: unknown }, had = page.OffscreenCanvas;
  page.OffscreenCanvas = class { constructor(w: number, h: number) { sizes.push(w + 'x' + h); } getContext(): unknown { return g; } };
  return { texts, sizes, fills, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}
test('19. one atlas carries the four designs in turn on crimson and ivory, each in its own column', async () => {
  const canvas = recordCanvas();
  try {
    const { mod } = await shown();
    assert.deepEqual(canvas.sizes, [ATLAS_W + 'x' + ATLAS_H]);
    const column = (i: number): string => canvas.texts.filter((q) => Math.floor(q.x / COLUMN_W) === i).map((q) => q.t).join(' ');
    assert.deepEqual([0, 1, 2, 3].map(column), ['고 려 대 학 교 1905 KOREA UNIV.', '자유 정의 진리 고려대학교 LIBERTAS JUSTITIA VERITAS', '민 족 고 대 안암캠퍼스 ANAM CAMPUS', '고연전 필승 입실렌티 CRIMSON SPIRIT']);
    assert.deepEqual(DESIGNS.map((d) => d.ground), ['crimson', 'ivory', 'crimson', 'ivory']);
    for (const [i, colour] of ['#8b0029', '#f6f1e7', '#8b0029', '#f6f1e7'].entries()) assert.ok(canvas.fills.includes([colour, i * COLUMN_W, 0, COLUMN_W, ATLAS_H].join(' ')), 'ground ' + i);
    assert.equal((mod.system!.atlas.texture as { isCanvasTexture?: boolean }).isCanvasTexture, true);
    mod.dispose();
  } finally { canvas.restore(); }
  assert.ok(Math.abs(ART.w / ART.h - CLOTH.width / CLOTH.height) < 1e-9, 'nothing is stretched');
  assert.ok(ART.x >= 8 && ART.x + ART.w <= COLUMN_W - 8 && ART.y + ART.h <= ATLAS_H, 'a margin keeps neighbours out of small mipmaps');
  const plain = createAtlas();
  assert.equal((plain.texture as { isDataTexture?: boolean }).isDataTexture, true, 'without a canvas a plain colour stands in');
  plain.dispose();
});

test('20. the atlas is drawn once more when the serif of the game arrives, and never after dispose()', () => {
  const canvas = recordCanvas(), page = globalThis as { document?: unknown }, had = page.document, heard = new Set<() => void>(), faces: { status: string; family: string }[] = [];
  page.document = { fonts: { [Symbol.iterator]: () => faces[Symbol.iterator](), addEventListener: (_k: string, f: () => void) => heard.add(f), removeEventListener: (_k: string, f: () => void) => heard.delete(f) } };
  try {
    const a = createAtlas(), once = canvas.texts.length, version = a.texture.version;
    faces.push({ status: 'loaded', family: 'Plex KR' });
    for (const f of [...heard]) f();
    assert.equal(canvas.texts.length, once, 'another font changes nothing');
    faces.push({ status: 'loaded', family: '"Nanum Notice"' });
    for (const f of [...heard]) f();
    assert.deepEqual([canvas.texts.length, a.texture.version > version, heard.size], [once * 2, true, 0]);
    a.dispose();
    faces.length = 0;
    const b = createAtlas();
    assert.equal(heard.size, 1);
    b.dispose();
    assert.equal(heard.size, 0);
  } finally { canvas.restore(); if (had === undefined) delete page.document; else page.document = had; }
});

type Graph = { traverse(f: (n: unknown) => void): void };
/** Whether a shader reads this value. */
const reads = (node: unknown, value: unknown): boolean => { let found = false; (node as Graph).traverse((n) => { if (n === value) found = true; }); return found; };
const kinds = (node: unknown): Set<string> => { const out = new Set<string>(); (node as Graph).traverse((n) => { out.add((n as { type: string }).type); }); return out; };

test('21. both sides are printed: the cloth has two sides and the picture is turned round when seen from behind', () => {
  const a = createAtlas(), m = createMaterials(a.texture);
  assert.equal(m.cloths.side, DoubleSide);
  assert.ok(kinds(m.cloths.colorNode).has('FrontFacingNode'), 'the picture knows the side');
  assert.ok(kinds(m.cloths.normalNode).has('FrontFacingNode'), 'and so does the light');
  m.dispose(); a.dispose();
});

test('22. at night the cloth throws back a little light, at most 0.18, and by day none', async () => {
  const { v, mod } = await shown(), a = createAtlas(), m = createMaterials(a.texture);
  const at = (night: number): number => { v.environment.night = night; mod.frame!.animate!(FRAME); return mod.system!.stats().glow; };
  assert.equal(DUSK, 0.35);
  assert.deepEqual([at(0), at(DUSK), at(Number.NaN), at(-4)], [0, 0, 0, 0]);
  assert.ok(at(0.36) > 0 && at(0.5) < at(0.7) && at(1) === 1 && at(7) === 1);
  let last = 0;
  for (let n = 0; n <= 1; n += 0.01) { const q = lightStrength(n); assert.ok(q >= last && q <= 1); last = q; }
  assert.ok(NIGHT_GLOW > 0.05 && NIGHT_GLOW <= 0.18);
  assert.ok(reads(m.cloths.emissiveNode, m.night));
  assert.equal(m.brackets.emissiveNode, null, 'steel does not shine');
  m.dispose(); a.dispose();
  mod.dispose();
});

test('23. rain and wetness darken and calm the cloth, and damaged weather counts as dry', async () => {
  const { v, mod } = await shown(), a = createAtlas(), m = createMaterials(a.texture);
  const at = (wetness: number, rain = 0): number => { Object.assign(v.environment, { wetness, rain }); mod.frame!.animate!(FRAME); return mod.system!.stats().wetness; };
  assert.deepEqual([at(0), at(0.4), at(0.2, 0.7), at(3), at(Number.NaN, Number.NaN), at(-1)], [0, 0.4, 0.7, 1, 0, 0]);
  for (const node of [m.cloths.colorNode, m.cloths.roughnessNode, m.cloths.positionNode, m.brackets.roughnessNode]) assert.ok(reads(node, m.wet));
  m.dispose(); a.dispose();
  mod.dispose();
});

test('24. the wind moves the cloth in the vertex shader, holds both arms still, calms in the rain and repeats without a jump', async () => {
  const { mod } = await shown(), a = createAtlas(), m = createMaterials(a.texture);
  assert.ok(reads(m.cloths.positionNode, m.seconds) && reads(m.cloths.normalNode, m.seconds) && !reads(m.brackets.positionNode, m.seconds));
  let most = 0;
  for (let t = 0; t < WIND_PERIOD_S; t += 0.05) for (const u of [0, 0.5, 1]) {
    for (const v of [0, 1]) assert.ok(Math.abs(swingAt(u, v, 1, t, 0)) < 1e-9, 'held at the arms');
    for (const v of [0.25, 0.5, 0.75]) { const d = Math.abs(swingAt(u, v, 1, t, 0)); most = Math.max(most, d); assert.ok(d <= SWING_M && Math.abs(swingAt(u, v, 1, t + 1 / 60, 0) - swingAt(u, v, 1, t, 0)) < 0.004, 'it sways gently'); }
  }
  assert.ok(most > 0.04, 'the freest point swings ' + most.toFixed(3) + ' m');
  const span = (u: number, wet: number): number => { const l = Array.from({ length: 1300 }, (_, i) => swingAt(u, 0.5, 2, i * 0.05, wet)); return Math.max(...l) - Math.min(...l); };
  assert.ok(span(1, 0) > span(0, 0) * 1.8, 'the outer edge is freer');
  assert.ok(Math.abs(span(1, 1) / span(1, 0) - (1 - WET_CALM)) < 1e-9 && WET_CALM >= 0.5);
  for (const w of [...WAVES, GUST]) assert.ok(Math.abs((w.speed * WIND_PERIOD_S) / (2 * Math.PI) - Math.round((w.speed * WIND_PERIOD_S) / (2 * Math.PI))) < 1e-9);
  for (const t of [0, 1.3, 40]) assert.ok(Math.abs(swingAt(1, 0.5, 2, t, 0) - swingAt(1, 0.5, 2, t + WIND_PERIOD_S, 0)) < 1e-9);
  assert.deepEqual([nextSeconds(1, 5), nextSeconds(1, Number.NaN), nextSeconds(1, -1), nextSeconds(WIND_PERIOD_S - 0.01, 0.02) < 0.02], [1.1, 1, 1, true]);
  const before = mod.system!.stats().seconds;
  mod.frame!.animate!(FRAME);
  assert.ok(Math.abs(mod.system!.stats().seconds - before - 1 / 60) < 1e-9);
  m.dispose(); a.dispose();
  mod.dispose();
});

test('25. banners beyond 140 m on the ground plane are left out, and the lists hold exactly the others', async () => {
  assert.equal(CULL_DISTANCE_M, 140);
  const { v, mod } = await shown(), system = mod.system!, [brackets, cloths] = system.meshes as [InstancedMesh, InstancedMesh];
  for (const s of BANNER_SITES) for (const [d, on] of [[139.9, true], [140.1, false]] as const) {
    v.camera.position.set(s.x + d * 0.6, 900, s.z - d * 0.8);
    mod.frame!.stream!(FRAME);
    const drawn = BANNER_SITES.filter((q) => Math.hypot(q.x - v.camera.position.x, q.z - v.camera.position.z) <= 140);
    assert.equal(drawn.includes(s), on, s.id);
    assert.deepEqual(system.visibleBanners.map((p) => p.site.id), drawn.map((q) => q.id));
    for (const mesh of [brackets, cloths]) {
      assert.deepEqual([mesh.count, mesh.visible], [drawn.length, drawn.length > 0]);
      drawn.forEach((q, i) => assert.deepEqual([mesh.instanceMatrix.array[i * 16 + 12], mesh.instanceMatrix.array[i * 16 + 14]], [Math.fround(q.x), Math.fround(q.z)], q.id));
    }
    drawn.forEach((q, i) => {
      assert.deepEqual([cloths.geometry.getAttribute('aLook').getZ(i), brackets.geometry.getAttribute('aPost').getZ(i)], [q.design, Math.fround(shaftRadius(q.post, POSTS[q.post].low))], q.id);
      for (const layer of [0, 1] as const) for (const p of cornersOf(mod, layer, i)) assert.ok(cloths.boundingSphere!.distanceToPoint(p) < 0.01, q.id + ' leaves its bounds');
    });
  }
  v.camera.position.set(5000, 0, 5000);
  mod.frame!.stream!(FRAME);
  assert.deepEqual([system.stats().visibleDrawCalls, system.stats().visibleTriangles], [0, 0]);
  v.camera.position.x = Number.NaN;
  mod.frame!.stream!(FRAME);
  assert.equal(system.stats().visibleBanners, 0, 'a broken camera keeps the last picture');
  v.camera.position.set(10, 5, 20);
  mod.reset!(1);
  assert.ok(system.stats().visibleBanners >= 5);
  mod.dispose();
});

test('26. a banner falls with its post and is back after the camera was far away; light bumps and other posts change nothing', async () => {
  const { v, mod } = await shown(), system = mod.system!, s = site('gate_left'), there = (): boolean => system.visibleBanners.some((p) => p.site === s), at = { x: s.x, y: 20, z: s.z };
  assert.ok(there());
  v.hit({ at: { ...at, x: s.x + 0.12 }, impulse: 500 });
  v.hit({ at, other: 7 as Hit['other'], impulse: 90_000 });
  v.hit({ at: { ...at, x: s.x + 1 }, impulse: 90_000 });
  assert.ok(there(), 'the post still stands');
  // world_impacts reports a broken post at its very middle, with what the car lost.
  v.hit({ at, impulse: 40 });
  assert.equal(there(), false);
  mod.frame!.stream!(FRAME);
  assert.equal(there(), false, 'it stays down while somebody is near');
  assert.ok(system.visibleBanners.length >= 4, 'the others hang on');
  v.camera.position.set(s.x + RETURN_DISTANCE_M + 1, 5, s.z);
  mod.frame!.stream!(FRAME);
  v.camera.position.set(s.x + 10, 5, s.z);
  mod.frame!.stream!(FRAME);
  assert.ok(there(), 'back with the post');
  v.hit({ at: { ...at, x: s.x + 0.12 }, impulse: KINDS.lampPost.breakAt });
  assert.equal(there(), false, 'a hard blow from outside');
  mod.reset!(1);
  assert.ok(there());
  assert.ok(RETURN_DISTANCE_M > 140, 'world_impacts puts posts back beyond 140 m');
  mod.dispose();
  assert.equal(v.listeners(), 0);
});

test('27. a frame allocates nothing, also while banners come and go', async () => {
  const { v, mod } = await shown(), { stream, animate } = mod.frame!;
  const run = (n: number): number => {
    const from = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) { if (i % 500 === 0) v.camera.position.x = i % 1000 ? -60 : 40; stream!(FRAME); animate!(FRAME); }
    return process.memoryUsage().heapUsed - from;
  };
  run(100_000);
  // Short runs, so that the collector does not hide what was made. The middle one is safe from a run in which it did come by.
  const grown = Array.from({ length: 15 }, () => run(10_000)).sort((a, b) => a - b)[7]!;
  // The smallest object takes 16 bytes, which would come to 160 kB.
  assert.ok(grown < 100_000, grown + ' bytes');
  mod.dispose();
});

test('28. dispose() frees every geometry, material and picture once, may run twice, and the module can start again', async () => {
  const { v, mod } = await shown(), system = mod.system!, things = new Set<BufferGeometry | Material | Texture | InstancedMesh>([system.atlas.texture]);
  for (const m of system.meshes) for (const t of [m, m.geometry, m.material as MeshStandardNodeMaterial]) things.add(t);
  assert.equal(things.size, 3 * 2 + 1);
  let freed = 0;
  for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed++; });
  mod.dispose();
  mod.dispose();
  system.dispose();
  assert.equal(freed, things.size);
  assert.deepEqual([v.scene.children.length, mod.system, v.listeners()], [0, null, 0]);
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); mod.reset!(1); system.updateCulling(); system.updateEnvironment(1); system.reset(); system.collided({ x: 0, y: 0, z: 0 }, 1e6);
  assert.ok(system.isDisposed && system.stats().visibleBanners === 0 && system.stats().drawCalls === 0);
  await mod.init();
  assert.equal(v.scene.children.length, 1);
  mod.dispose();
});

// ---- wiring

test('29. the wiring adds one import and one entry between campusSportsCraft and interiorLife, and nothing else', () => {
  const name = 'patches/w25_anam_street_banners_wiring.patch', line = "import { createModule as anamStreetBanners } from '../places/anam_street_banners/module.ts';", lines = text(name).split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length, plus[0]], [2, 1, line]);
  assert.equal(plus[1], minus[0]!.replace('campusSportsCraft, interiorLife,', 'campusSportsCraft, anamStreetBanners, interiorLife,'));
  assert.notEqual(plus[1], minus[0]);
  const modules = text('src/app/modules.ts');
  if (modules.includes('anamStreetBanners')) {
    assert.ok(modules.includes(line));
    assert.match(modules, /campusSportsCraft,(?: \w+,)* anamStreetBanners,(?: \w+,)* interiorLife,/);
    return;
  }
  // The patch goes onto the file as it is now.
  const dir = mkdtempSync(join(tmpdir(), 'w25-banners-'));
  try {
    mkdirSync(join(dir, 'src/app'), { recursive: true });
    writeFileSync(join(dir, 'src/app/modules.ts'), modules);
    execFileSync('git', ['apply', fileURLToPath(new URL(name, ROOT))], { cwd: dir, env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
    const wired = readFileSync(join(dir, 'src/app/modules.ts'), 'utf8');
    assert.ok(wired.includes(line) && wired.includes('campusTerraces, campusSportsCraft, anamStreetBanners, interiorLife, actors,'));
  } finally { rmSync(dir, { recursive: true }); }
});

test('30. the group fits the warm-up of details, once the parent names it there', () => {
  if (!text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) return;
  const q = new Group();
  q.name = MODULE_NAME;
  assert.ok(isDeferredDetailRoot(q));
});
