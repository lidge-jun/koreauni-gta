import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { InstancedMesh, MeshStandardNodeMaterial } from 'three/webgpu';
import { Builder } from '../../src/city/core/geo.ts';
import { CityIndex, cityData } from '../../src/city/core/data.ts';
import { buildMarkings } from '../../src/city/ground/markings.ts';
import { signalsOf } from '../../src/city/props/furniture.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import * as anamFront from '../../src/places/anam_front_district/sites.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import * as chamsari from '../../src/places/chamsari_life/sites.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';
import {
  blinkOn, buildLayout, createModule, createRoadCraft, CULL_DISTANCE, drape, faceCell, MAX_DRAW_CALLS, MODULE_NAME, NARROW_ENTRANCE, PAINT_CELLS, PAINT_LIFT, PASSAGE, PLATE_TO, plateCell, PLATES, ROAD_CLEARANCE,
  RoadCraftSystem, samples, SIGN_RADIUS, SIGNAL_BLINK, SIGNAL_CYCLE, SIGNAL_RADIUS, SITES, tileMatrix, walkLight,
} from '../../src/places/road_craft/index.ts';
import type { Layout, Mark, Tile } from '../../src/places/road_craft/index.ts';

const ROOT = new URL('../../', import.meta.url);
type P2 = readonly [number, number];
let real: { world: WorldQuery; file: WorldFile } | null = null, plan: Layout | null = null, city: CityIndex | null = null;
function map(): { world: WorldQuery; file: WorldFile } {
  if (real) return real;
  const file = new URL('public/data/world.json', ROOT), nav = new URL('public/data/nav.bin', ROOT);
  assert.ok(existsSync(file) && existsSync(nav), 'road_craft is tested on the real map: put world.json and nav.bin into public/data');
  const b = readFileSync(nav), json = JSON.parse(readFileSync(file, 'utf8')) as WorldFile;
  return (real = { file: json, world: createWorld(json, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer) });
}
const world = (): WorldQuery => map().world;
const layout = (): Layout => (plan ??= buildLayout(world()));
const index = (): CityIndex => (city ??= new CityIndex(cityData(world(), [])));

// Measured on the raw file, without any code of the module.
const toSegment = (x: number, z: number, [ax, az]: P2, [bx, bz]: P2): number => { const dx = bx - ax, dz = bz - az, q = dx * dx + dz * dz, t = q ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / q)) : 0; return Math.hypot(ax + dx * t - x, az + dz * t - z); };
/** Metres to the edge of the nearest road with drive = true, negative on it. */
const driveEdge = (x: number, z: number): number => { let d = Infinity; for (const r of map().file.roads) if (r.drive) for (let i = 1; i < r.pts.length; i++) d = Math.min(d, toSegment(x, z, r.pts[i - 1]! as P2, r.pts[i]! as P2) - r.width / 2); return d; };
const wall = (x: number, z: number): number => { if (world().buildingAt(x, z)) return 0; let d = Infinity; for (const b of map().file.buildings) for (let i = 0, j = b.ring.length - 1; i < b.ring.length; j = i++) d = Math.min(d, toSegment(x, z, b.ring[j]! as P2, b.ring[i]! as P2)); return d; };
const hole = (x: number, z: number): number => Math.min(...map().file.holes.flatMap((h) => h.ring.map((p, i) => toSegment(x, z, p as P2, h.ring[(i + 1) % h.ring.length]! as P2))));

/** Every upright thing: its foot, how far it reaches, and for signs the points along the plate. */
interface Upright { readonly id: string; readonly x: number; readonly z: number; readonly r: number; readonly plate: readonly P2[] }
const uprights = (): Upright[] => [
  ...layout().crossings.flatMap((c) => c.posts.map((p, i) => ({ id: c.site.id + ' signal ' + i, x: p.x, z: p.z, r: SIGNAL_RADIUS, plate: [] }))),
  ...layout().signs.map((s) => ({ id: s.site.id + ' sign', x: s.x, z: s.z, r: SIGN_RADIUS, plate: [0.25, 0.5, 0.75, 1].map((t): P2 => [s.x + s.dx * PLATE_TO * t, s.z + s.dz * PLATE_TO * t]) })),
];
const marks = (): Mark[] => [...layout().crossings.flatMap((c) => c.marks), ...layout().words.map((w) => w.mark)];

interface Env { clockMinutes: number; night: number; wetness: number; timeScale: number }
interface Stage { system: RoadCraftSystem; s: Services; env: Env; touched: string[] }
function stage(): Stage {
  const touched: string[] = [], env: Env = { clockMinutes: 600, night: 0, wetness: 0, timeScale: 1 }, physics = new Proxy({}, { get: (_, k) => () => { touched.push(String(k)); } });
  const s = { world: world(), scene: new Scene(), camera: new PerspectiveCamera(), environment: env, physics } as unknown as Services;
  return { system: new RoadCraftSystem(s), s, env, touched };
}
const layer = (t: Stage, name: string): InstancedMesh => t.system.root.getObjectByName(MODULE_NAME + '.' + name) as InstancedMesh;
const lookAt = (t: Stage, x: number, z: number): void => { t.s.camera.position.set(x, 30, z); t.system.frame(); };

test('1. twenty named places, each with a crossing on its own street, and stop lines at fourteen or more', () => {
  assert.ok(SITES.length >= 14 && SITES.length <= 20); assert.equal(new Set(SITES.map((s) => s.id)).size, SITES.length);
  let halted = 0;
  for (const site of SITES) {
    const own = layout().crossings.filter((c) => c.site === site && c.at.road.name === site.road);
    assert.ok(own.length, site.label + ' has a crossing over ' + site.road);
    assert.ok(own.every((c) => Math.hypot(c.at.x - site.at[0], c.at.z - site.at[1]) < 60 && c.marks.filter((m) => m.kind === 'bar').length >= 3), site.label);
    if (own.some((c) => c.marks.some((m) => m.kind === 'stop'))) halted++;
  }
  assert.ok(halted >= 14, halted + ' places with stop lines');
  for (const label of ['안암오거리', '고려대역 사거리', '고대 정문 앞', '개운사입구', '안암병원 앞', '법후 입구']) assert.ok(SITES.some((s) => s.label === label), label);
});

test('2. crossings of the map lie exactly on a crossing of world.json, new ones keep away from all of them', () => {
  const known = map().file.points.filter((p) => p.kind === 'crossing').map((p) => p.p as P2);
  for (const { site, source, at, half } of layout().crossings) {
    const d = Math.min(...known.map(([x, z]) => Math.hypot(x - at.x, z - at.z)));
    if (source === 'map') assert.ok(d < half + 1, site.id + ' is ' + d.toFixed(2) + ' m from its crossing'); else assert.ok(d >= 20, site.id + ' is only ' + d.toFixed(1) + ' m from the next crossing');
  }
  layout().crossings.forEach((a, i) => layout().crossings.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z) > 6, a.site.id + ' and ' + b.site.id + ' share a crossing')));
});

test('3. all paint lies on asphalt, never past the edge of its road, in a building or over an opening', () => {
  assert.ok(marks().length > 300);
  for (const m of marks()) {
    const where = m.kind + ' at ' + m.x.toFixed(1) + ', ' + m.z.toFixed(1);
    if (m.kind === 'stop') assert.ok(m.width < m.road.width - 0.7, where); else if (m.kind !== 'bar') assert.ok(m.width < m.road.width / 2, where);
    for (const [x, z] of samples(m)) {
      let own = Infinity; m.road.points.forEach((p, i) => { if (i) own = Math.min(own, toSegment(x, z, [m.road.points[i - 1]!.x, m.road.points[i - 1]!.z], [p.x, p.z])); });
      assert.ok(own < m.road.width / 2, where + ' leaves ' + m.road.name + ' by ' + (own - m.road.width / 2).toFixed(2));
      assert.equal(world().ground(x, z)?.surface, 'asphalt', where); assert.equal(world().buildingAt(x, z), null, where);
    }
  }
});

test('4. the bars run with the traffic, evenly spaced from kerb to kerb', () => {
  for (const c of layout().crossings) {
    const at = c.marks.filter((m) => m.kind === 'bar').map((m) => { assert.ok(Math.abs(m.fx * c.at.dx + m.fz * c.at.dz) > 0.999); assert.ok(m.length > m.width * 4); return (m.z - c.at.z) * c.at.dx - (m.x - c.at.x) * c.at.dz; }).sort((a, b) => a - b);
    const gaps = at.slice(1).map((v, i) => v - at[i]!); assert.ok(Math.max(...gaps) - Math.min(...gaps) < 1e-6 && gaps[0]! > 0.75 && gaps[0]! < 1.05, c.site.id + ' pitch ' + gaps[0]);
    assert.ok(at.at(-1)! - at[0]! > c.half * 2 - 2.35, c.site.id + ' spans the road');
  }
});

test('5. bars and stop lines cover those that the city paints on the same crossing', () => {
  const chunks = new Map<string, readonly P2[]>();
  /** Corners of everything white or yellow that the city paints in a chunk. */
  const painted = (key: string): readonly P2[] => {
    let list = chunks.get(key); if (list) return list; const b = new Builder([0, 0, 0], false); buildMarkings(index(), key, b);
    list = b.finish().parts.filter((p) => p.material === 'asphaltMarked').flatMap((p) => Array.from({ length: p.position.length / 3 }, (_, i): P2 => [p.position[i * 3]!, p.position[i * 3 + 2]!])); chunks.set(key, list); return list;
  };
  // The outer 0.6 m belong to the yellow line along the kerb. Where the map has two crossings within a few metres, as at the main gate, the stop line of the neighbour runs through the bars; those places are left out.
  let seen = 0;
  for (const id of ['anam_hospital', 'jegi_junction', 'beophu', 'jeonggyeong_gate', 'anam_market', 'ku_station']) {
    const c = layout().crossings.find((q) => q.site.id === id && q.source === 'map')!, bars = c.marks.filter((m) => m.kind === 'bar');
    for (const [x, z] of painted(chunkOf(c.at.x, c.at.z))) {
      const along = (x - c.at.x) * c.at.dx + (z - c.at.z) * c.at.dz, right = (z - c.at.z) * c.at.dx - (x - c.at.x) * c.at.dz;
      if (Math.abs(along) > c.deep + 0.001 || Math.abs(right) > c.half - 0.6) continue; seen++;
      assert.ok(bars.some((m) => Math.abs((x - m.x) * m.fx + (z - m.z) * m.fz) <= m.length / 2 && Math.abs((z - m.z) * m.fx - (x - m.x) * m.fz) <= m.width / 2), id + ': city paint looks out at ' + x.toFixed(2) + ', ' + z.toFixed(2));
    }
  }
  assert.ok(seen > 300, 'compared ' + seen + ' corners');
});

test('6. drivers keep right and meet the stop line before the bars', () => {
  let lines = 0;
  for (const c of layout().crossings) {
    const stops = c.marks.filter((m) => m.kind === 'stop'); assert.ok(stops.length <= (c.at.road.oneway ? 1 : 2)); lines += stops.length;
    for (const m of stops) {
      const ahead = (c.at.x - m.x) * m.fx + (c.at.z - m.z) * m.fz, right = (m.z - c.at.z) * m.fx - (m.x - c.at.x) * m.fz;
      assert.ok(ahead - c.deep > 1.9 && ahead - c.deep < 2.5, c.site.id + ' stop line ' + ahead.toFixed(2) + ' m before the middle');
      if (c.at.road.oneway) assert.ok(m.fx * c.at.dx + m.fz * c.at.dz > 0.999); else assert.ok(right - m.width / 2 > 0.2, c.site.id + ' stop line reaches into the other direction');
    }
  }
  assert.ok(lines >= 28, lines + ' stop lines');
});

const tiles = (): Tile[] => marks().flatMap((m) => drape(world(), m));
test('7. every tile of paint lies 45 mm above the ground along its normal, on slopes and in bends', () => {
  let steep = 0, worst = 0;
  for (const t of tiles()) {
    const g = world().ground(t.x, t.z)!; assert.ok(Math.abs(t.y - g.y - PAINT_LIFT) < 1e-9);
    const m = tileMatrix(t), up = new Vector3().setFromMatrixColumn(m, 1).normalize(); assert.ok(up.x * g.normal.x + up.y * g.normal.y + up.z * g.normal.z > 0.99999); if (g.normal.y < 0.999) steep++;
    assert.ok(m.determinant() > 0, 'the painted side looks up');
    for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) { const p = new Vector3(u, 0, v).applyMatrix4(m), gap = p.y - world().ground(p.x, p.z)!.y; worst = Math.max(worst, Math.abs(gap - PAINT_LIFT)); assert.ok(gap > 0.025 && gap < 0.065, t.mark.kind + ' hangs ' + gap.toFixed(3) + ' m above the ground at ' + p.x.toFixed(1) + ', ' + p.z.toFixed(1)); }
  }
  assert.equal(PAINT_LIFT, 0.045); assert.ok(steep > 20, steep + ' tiles on sloping ground'); assert.ok(worst < 0.02);
});

test('8. cutting a mark loses nothing of its area or its picture', () => {
  for (const m of marks()) {
    const cut = drape(world(), m); let area = 0, picture = 0;
    for (const t of cut) { area += t.length * t.width; picture += t.part[2] * t.part[3]; const v = (t.x - m.x) * m.fx + (t.z - m.z) * m.fz, u = (t.z - m.z) * m.fx - (t.x - m.x) * m.fz; assert.ok(Math.abs(t.part[0] + t.part[2] / 2 - 0.5 - u / m.width) < 1e-6 && Math.abs(t.part[1] + t.part[3] / 2 - 0.5 - v / m.length) < 1e-6); }
    assert.ok(Math.abs(area - m.length * m.width) < 1e-6 && Math.abs(picture - 1) < 1e-9);
  }
});

test('9. BUS stands beside real bus stops, 서행 before the crossings near the university, both for drivers on the right', () => {
  const { words } = layout(), stops = map().file.points.filter((p) => p.kind === 'bus_stop'), of = (k: string): typeof words => words.filter((w) => w.mark.kind === k);
  assert.ok(of('bus').length >= 12 && of('slow').length >= 8 && of('diamond').length >= 12, words.length + ' words');
  for (const { mark: m, near } of of('bus')) assert.ok(stops.some((p) => p.name === near && Math.hypot(p.p[0] - m.x, p.p[1] - m.z) < 26), 'BUS far from ' + near);
  for (const { mark: m, near } of of('slow')) assert.ok(layout().crossings.some((c) => c.site.id === near && c.site.slow && (c.at.x - m.x) * m.fx + (c.at.z - m.z) * m.fz > 12), '서행 behind ' + near);
  for (const { mark: m } of words) {
    const hit = world().roads.find((r) => r === m.road)!; let best = Infinity, side = 0, way = 0;
    hit.points.forEach((b, i) => { if (!i) return; const a = hit.points[i - 1]!, d = toSegment(m.x, m.z, [a.x, a.z], [b.x, b.z]), l = Math.hypot(b.x - a.x, b.z - a.z); if (d < best && l > 0.05) { best = d; way = ((b.x - a.x) * m.fx + (b.z - a.z) * m.fz) / l; side = (m.z - a.z) * m.fx - (m.x - a.x) * m.fz; } });
    if (hit.oneway) assert.ok(way > 0.9, m.kind + ' against a one-way street'); else assert.ok(side > m.width / 2, m.kind + ' on the wrong side');
  }
});

test('10. words, crossings and stop lines never overlap', () => {
  const all = marks().map((m) => ({ m, r: Math.hypot(m.length, m.width) / 2 })), words = layout().words.map((w) => w.mark);
  const apart = (a: Mark, b: Mark): boolean => ([[a.fx, a.fz], [-a.fz, a.fx], [b.fx, b.fz], [-b.fz, b.fx]] as const).some(([x, z]) => { const half = (m: Mark): number => (Math.abs(m.fx * x + m.fz * z) * m.length + Math.abs(-m.fz * x + m.fx * z) * m.width) / 2; return Math.abs((a.x - b.x) * x + (a.z - b.z) * z) > half(a) + half(b); });
  for (const w of words) for (const { m, r } of all) if (m !== w && Math.hypot(m.x - w.x, m.z - w.z) < r + 3) assert.ok(apart(w, m), w.kind + ' touches ' + m.kind + ' at ' + w.x.toFixed(1) + ', ' + w.z.toFixed(1));
});

test('11. every post and every plate stays 1.6 m or more from all roads with drive = true', () => {
  assert.equal(ROAD_CLEARANCE, 1.6); assert.ok(uprights().length >= 30);
  for (const { id, x, z, r, plate } of uprights()) {
    const d = driveEdge(x, z) - r; assert.ok(d >= 1.6, id + ' is ' + d.toFixed(2) + ' m from the road');
    for (const [px, pz] of plate) assert.ok(driveEdge(px, pz) >= 1.6, id + ' plate is ' + driveEdge(px, pz).toFixed(2) + ' m from the road');
  }
});

test('12. people keep 1.8 m on both sides of every post, and no post or plate touches a building', () => {
  assert.equal(PASSAGE, 1.8);
  for (const { id, x, z, r, plate } of uprights()) {
    assert.equal(world().buildingAt(x, z), null, id); const street = driveEdge(x, z) - r, back = wall(x, z) - r;
    assert.ok(street >= 1.8, id + ' leaves ' + street.toFixed(2) + ' m towards the road'); assert.ok(back >= 1.8, id + ' leaves ' + back.toFixed(2) + ' m towards the wall');
    for (const [px, pz] of plate) assert.ok(wall(px, pz) >= 0.5, id + ' plate is ' + wall(px, pz).toFixed(2) + ' m from a wall');
  }
});

test('13. nothing stands in the narrow entrance from Anam junction to 참살이길', () => {
  assert.deepEqual(NARROW_ENTRANCE, { minX: -425, maxX: -395, minZ: 570, maxZ: 620 });
  for (const { id, x, z, plate } of uprights()) for (const [px, pz] of [[x, z] as P2, ...plate]) assert.ok(px < -425 || px > -395 || pz < 570 || pz > 620, id + ' stands in the entrance');
});

test('14. posts stand on firm ground, away from subway stairs and bus shelters', () => {
  const points = map().file.points;
  for (const { id, x, z, r } of uprights()) {
    const g = world().ground(x, z); assert.ok(g && !['water', 'stairs', 'ice', 'indoor'].includes(g.surface), id); assert.ok(hole(x, z) - r > 1.7, id + ' is ' + hole(x, z).toFixed(1) + ' m from an opening');
    for (const p of points) if (p.kind === 'subway_entrance') assert.ok(Math.hypot(p.p[0] - x, p.p[1] - z) > 4, id + ' stands before a subway exit');
  }
  for (const c of layout().crossings) for (const p of c.posts) assert.ok(Math.abs(p.y - world().ground(p.x, p.z)!.y) < 1e-9);
});

test('15. posts stand clear of poles, trees, lamps, hydrants and the furniture of other modules', () => {
  const ix = index(), town = planLayout(ix), things = [...town.trees.map((t) => ({ what: 'tree', x: t.x, z: t.z })), ...town.props.map((p) => ({ what: p.kind as string, x: p.x, z: p.z }))];
  for (let i = -9; i < 6; i++) for (let k = -7; k < 9; k++) for (const s of signalsOf(ix, i + '_' + k)) things.push({ what: 'city signal', x: s.x, z: s.z });
  assert.ok(things.length > 5000);
  const boxes = [
    ...anamFront.STANDS.map((q) => ({ id: q.id, q, at: anamFront.toGame, k: anamFront.KINDS[q.model] })), ...chamsari.STANDS.map((q) => ({ id: q.id, q, at: chamsari.toGame, k: { min: chamsari.sizeOf(q.model).map((v) => -v), max: chamsari.sizeOf(q.model) } })),
  ].map((b) => ({ ...b, min: [b.k.min[0]!, b.k.min.at(-1)!], max: [b.k.max[0]!, b.k.max.at(-1)!] })); assert.ok(boxes.length > 500);
  for (const { id, x, z, r } of uprights()) {
    for (const t of things) assert.ok(Math.hypot(t.x - x, t.z - z) > r + 0.35, id + ' touches a ' + t.what);
    for (const b of boxes) { const [ox, oz] = b.at(b.q, 0, 0), [ux, uz] = b.at(b.q, 1, 0), [wx, wz] = b.at(b.q, 0, 1), u = (x - ox) * (ux - ox) + (z - oz) * (uz - oz), w = (x - ox) * (wx - ox) + (z - oz) * (wz - oz); assert.ok(u < b.min[0]! - r || u > b.max[0]! + r || w < b.min[1]! - r || w > b.max[1]! + r, id + ' stands in ' + b.id); }
    for (const q of beophu.STANDS) assert.ok(Math.hypot(q.x - x, q.z - z) > r + 0.8, id + ' stands in ' + q.id);
  }
  const own = uprights(); own.forEach((a, i) => own.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2, a.id + ' and ' + b.id)));
});

test('16. lights stand in pairs across the road, look at each other, and never where the city has its own', () => {
  const pairs = layout().crossings.filter((c) => c.posts.length); assert.ok(pairs.length >= 10, pairs.length + ' pairs');
  const poles = signalsOf, near = (x: number, z: number): number => { let d = Infinity; const [cx, cz] = chunkOf(x, z).split('_').map(Number); for (const i of [-1, 0, 1]) for (const k of [-1, 0, 1]) for (const s of poles(index(), (cx! + i) + '_' + (cz! + k))) d = Math.min(d, Math.hypot(s.x - x, s.z - z)); return d; };
  for (const c of pairs) {
    assert.equal(c.posts.length, 2); const [a, b] = c.posts as [typeof c.posts[0], typeof c.posts[0]];
    assert.ok(a.nx * b.nx + a.nz * b.nz < -0.999); const across = (b.x - a.x) * a.nx + (b.z - a.z) * a.nz; assert.ok(across > c.half * 2 + 3.2 && across < c.half * 2 + 7.5, c.site.id + ' posts ' + across.toFixed(1) + ' m apart');
    for (const p of c.posts) assert.ok(near(p.x, p.z) > 1.5, c.site.id + ' crowds a signal of the city');
    // The city's lights for this very crossing would hang 3.1 m beside its middle, just behind the kerb.
    for (const e of [1, -1]) assert.ok(near(c.at.x + c.at.dx * e * 3.1 - c.at.dz * e * (c.half + 0.62), c.at.z + c.at.dz * e * 3.1 + c.at.dx * e * (c.half + 0.62)) > 0.5, c.site.id + ' has lights already');
  }
});

test('17. red and green change every 15 seconds in a round of 30, from the clock alone', () => {
  assert.equal(SIGNAL_CYCLE, 30); let walks = 0, turns = 0, last = walkLight(599.99, 0).walk;
  for (let t = 0; t < 300; t += 0.25) {
    const a = walkLight(600 + t, 0), b = walkLight(600 + t, 1); assert.notEqual(a.walk, b.walk, 'the two phases take turns'); assert.deepEqual(a, walkLight(600 + t + SIGNAL_CYCLE, 0));
    if (a.walk) { walks++; assert.ok(a.left >= 1 && a.left <= 15); assert.equal(a.blinking, a.left <= SIGNAL_BLINK); } else assert.equal(a.left, 0); if (a.walk !== last) turns++; last = a.walk;
  }
  assert.equal(walks, 600); assert.equal(turns, 20);
  assert.deepEqual(walkLight(1440, 0), walkLight(0, 0), 'midnight goes unnoticed'); assert.equal(walkLight(Number.NaN, 0).walk, true);
  assert.notEqual(blinkOn(10.2, 1), blinkOn(10.7, 1)); assert.equal(blinkOn(10.2, 40), blinkOn(10.7, 40), 'no flicker while time races');
});

test('18. the lamps show what the clock says: one man per post, seconds only with the green one', () => {
  const t = stage(), pairs = t.system.layout.crossings.filter((c) => c.posts.length), c = pairs[0]!; lookAt(t, c.at.x, c.at.z);
  const lamps = layer(t, 'lamps'), glow = lamps.geometry.getAttribute('aGlow'), cell = lamps.geometry.getAttribute('aCell'); assert.ok(lamps.count >= 6 && lamps.count % 3 === 0);
  const m = new Matrix4(), first = Array.from({ length: lamps.count / 3 }, (_, i) => i * 3).find((i) => { lamps.getMatrixAt(i, m); return Math.hypot(m.elements[12]! - c.posts[0]!.x, m.elements[14]! - c.posts[0]!.z) < 0.5; })!;
  for (let s = 0; s < 60; s += 0.5) {
    t.env.clockMinutes = 900 + s; t.system.frame(); const l = walkLight(900 + s, c.phase), on = !l.blinking || blinkOn(900 + s, 1);
    assert.equal(glow.getX(first), l.walk ? 0 : 1); assert.equal(glow.getX(first + 1), l.walk && on ? 1 : 0); assert.equal(glow.getX(first + 2), l.walk ? 1 : 0);
    if (l.walk) assert.ok(Math.abs(cell.getX(first + 2) - faceCell(l.left)[0]) < 1e-6 && Math.abs(cell.getY(first + 2) - faceCell(l.left)[1]) < 1e-6, 'shows ' + l.left);
  }
  assert.ok((lamps.material as MeshStandardNodeMaterial).emissiveNode); const v = (glow as unknown as { version: number }).version; t.system.frame(); assert.equal((glow as unknown as { version: number }).version, v, 'nothing is sent while nothing changes');
  t.system.dispose();
});

test('19. at most eight draw calls, no light, no shadow, no collider, paint pulled towards the eye', () => {
  const t = stage(); let most = 0; assert.equal(MAX_DRAW_CALLS, 8);
  for (const p of t.system.places) { lookAt(t, p.x, p.z); most = Math.max(most, t.system.stats().drawCalls); }
  assert.equal(most, 5); let meshes = 0;
  t.system.root.traverse((o) => { assert.notEqual((o as { isLight?: boolean }).isLight, true); if ((o as { isMesh?: boolean }).isMesh) { meshes++; assert.equal((o as InstancedMesh).isInstancedMesh, true); assert.equal(o.castShadow, false); assert.equal(Array.isArray((o as InstancedMesh).material), false); } });
  assert.ok(meshes <= MAX_DRAW_CALLS); const { pointLights, colliders } = t.system.stats(); assert.equal(pointLights, 0); assert.equal(colliders, 0); assert.deepEqual(t.touched, [], 'physics was never called');
  const paint = layer(t, 'paint').material as MeshStandardNodeMaterial; assert.equal(paint.polygonOffset, true); assert.ok(paint.polygonOffsetFactor < 0 && paint.polygonOffsetUnits < 0); assert.equal(paint.depthWrite, false);
  t.system.dispose();
});

test('20. nothing is drawn beyond 140 m, height does not count', () => {
  const t = stage(), m = new Matrix4(), gate = SITES.find((s) => s.id === 'main_gate')!; assert.equal(CULL_DISTANCE, 140);
  for (const [x, z] of [gate.at, [-421, 214], [197, -464], [-700, 300]] as const) {
    lookAt(t, x, z); let n = 0;
    for (const name of ['paint', 'signal_posts', 'lamps', 'sign_posts', 'plates']) { const mesh = layer(t, name); n += mesh.count; assert.equal(mesh.visible, mesh.count > 0); for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); assert.ok(Math.hypot(m.elements[12]! - x, m.elements[14]! - z) <= 140, name + ' drawn too far away'); } }
    assert.equal(n, t.system.stats().instances); assert.ok(n > 0 && n < t.system.tiles.length);
  }
  const p = t.system.places.find((q) => q.id.startsWith('main_gate.map'))!, sees = (): boolean => t.system.visiblePlaces.includes(p);
  t.s.camera.position.set(p.x + 139 - p.radius, 900, p.z); t.system.frame(); assert.ok(sees()); t.s.camera.position.x += 2; t.system.frame(); assert.ok(!sees());
  lookAt(t, 9000, 9000); assert.equal(t.system.stats().drawCalls, 0); assert.equal(t.system.stats().instances, 0);
  t.system.dispose();
});

test('21. five blue street signs with the right name beside each street', () => {
  const { signs } = layout(); assert.deepEqual(PLATES.map((p) => p.name), ['안암로', '고려대로', '인촌로', '참살이길', '종암로']); assert.deepEqual([...new Set(signs.map((s) => s.plate))].sort(), PLATES.map((p) => p.name).sort());
  // 참살이길 is 고려대로24길, 인촌로 the former name of 고려대로.
  const street: Readonly<Record<string, string>> = { 참살이길: '고려대로24길', 인촌로: '고려대로' };
  for (const s of signs) {
    assert.equal(s.site.road, street[s.plate] ?? s.plate); let d = Infinity, along = 0;
    for (const r of map().file.roads) if (r.drive && r.name === s.site.road) for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1]! as P2, b = r.pts[i]! as P2, e = toSegment(s.x, s.z, a, b) - r.width / 2, l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (e < d && l > 0.05) { d = e; along = Math.abs((b[0] - a[0]) * s.dx + (b[1] - a[1]) * s.dz) / l; } }
    assert.ok(d < 4.5, s.plate + ' is ' + d.toFixed(1) + ' m from its street'); assert.ok(along > 0.95, s.plate + ' points along its street');
  }
  const cells = [...PLATES.map((p) => plateCell(p.name)), ...(['stop', 'walk'] as const).map(faceCell), ...Array.from({ length: 16 }, (_, i) => faceCell(i))];
  for (const list of [cells, Object.values(PAINT_CELLS)]) list.forEach(([u, v, w, h], i) => { assert.ok(u >= 0 && v >= 0 && w > 0 && h > 0 && u + w <= 1 && v + h <= 1); for (const [a, b, c, d] of list.slice(i + 1)) assert.ok(u + w <= a || a + c <= u || v + h <= b || b + d <= v, 'two pictures overlap'); });
});

test('22. the layout is the same every time', () => {
  const pick = (l: Layout): string => JSON.stringify([l.crossings.map((c) => [c.site.id, c.source, c.at.x, c.at.z, c.phase, c.posts, c.marks.length]), l.words.map((w) => [w.near, w.mark.kind, w.mark.x, w.mark.z]), l.signs.map((s) => [s.plate, s.x, s.z])]);
  assert.equal(pick(buildLayout(world())), pick(layout()));
});

test('23. dispose frees every buffer once and can be repeated', () => {
  const t = stage(); let geometries = 0, materials = 0, meshes = 0; assert.equal(t.s.scene.children.length, 1);
  for (const o of t.system.root.children as InstancedMesh[]) { meshes++; o.geometry.addEventListener('dispose', () => { geometries++; }); (o.material as MeshStandardNodeMaterial).addEventListener('dispose', () => { materials++; }); }
  t.system.dispose(); t.system.dispose(); assert.equal(geometries, meshes); assert.equal(materials, meshes);
  assert.equal(t.s.scene.children.length, 0); assert.equal(t.system.root.children.length, 0); assert.equal(t.system.disposed, true); t.system.frame(); assert.deepEqual(t.system.stats(), { drawCalls: 0, instances: 0, pointLights: 0, colliders: 0, visiblePlaces: 0, disposed: true });
});

test('24. the module starts once, follows the frame and shuts down', async () => {
  const t = stage(); t.system.dispose(); const m = createRoadCraft(t.s); assert.equal(m.name, 'road_craft'); assert.equal(createModule(t.s).name, MODULE_NAME); assert.equal(m.tick, undefined);
  await m.init(); const first = m.system; await m.init(); assert.equal(m.system, first); assert.equal(t.s.scene.children.length, 1);
  t.s.camera.position.set(50, 5, -5); m.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 }); assert.ok(first!.stats().visiblePlaces > 0); m.reset!(1);
  m.dispose(); m.dispose(); assert.equal(m.system, null); assert.equal(t.s.scene.children.length, 0);
  await m.init(); assert.ok(m.system && m.system !== first, 'it can start again'); m.dispose();
});

test('25. roadCraft is registered in src/app/modules.ts right behind campusTransit', () => {
  const modules = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8');
  assert.ok(modules.includes("import { createModule as roadCraft } from '../places/road_craft/module.ts';"));
  assert.ok(modules.includes('campusTransit, roadCraft, anamSmartCrosswalks, anamSignageCraft, humanitiesHall'));
});
