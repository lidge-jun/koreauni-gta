/** world.ground() with its spatial indexes against the linear version it replaced: equal to the last bit, never stale, and faster. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BuildingInfo, FloorSpec, GroundHit, Surface } from '../../src/contracts/world.ts';
import { HOUSES } from '../../src/places/beophu_district/generated/houses.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { site as mainHall } from '../../src/places/campus/generated/main_hall.ts';
import { toGame } from '../../src/places/campus/landmark.ts';
import { SITES as anamInteriors } from '../../src/places/anam_interiors/sites.ts';
import { SITES as hanaSci } from '../../src/places/hana_sci/sites.ts';
import { site as piville } from '../../src/places/piville/generated/piville.ts';
import { site as library } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as sciencePlaza } from '../../src/places/science_plaza/generated/site.ts';
import { BoxGrid, insideRing, project, type Ring } from '../../src/world/geometry.ts';
import { areaSurface, DEFAULT_SURFACE, roadSurface } from '../../src/world/surface.ts';
import { createWorld, type World } from '../../src/world/world.ts';
import { file, navBuffer } from './load.ts';

type Ground = (x: number, z: number, fromY?: number) => GroundHit | null;
interface Pair { world: World; before: Ground; add(placeId: string, floor: FloorSpec): () => void }

function mulberry(seed: number): () => number {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ringBox = (r: Ring): [number, number, number, number] => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];

/** ground() as it was before the indexes: every hole and every floor on each call, the terrain cell found twice. */
function linearGround(world: World, floors: readonly { placeId: string; floor: FloorSpec; box: Float32Array }[]): Ground {
  const { bounds, terrain: { x0, z0, step, nx, nz, h }, holes, buildings } = world;
  const locate = (x: number, z: number) => {
    const gx = Math.max(0, Math.min(nx - 1, (x - x0) / step)), gz = Math.max(0, Math.min(nz - 1, (z - z0) / step));
    const i = Math.min(nx - 2, Math.floor(gx)), j = Math.min(nz - 2, Math.floor(gz)), k = j * nx + i;
    return { a: h[k], b: h[k + 1], c: h[k + nx], d: h[k + nx + 1], fx: gx - i, fz: gz - j };
  };
  const height = (x: number, z: number): number => { const { a, b, c, d, fx, fz } = locate(x, z); return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz); };
  const normal = (x: number, z: number) => {
    const { a, b, c, d, fx, fz } = locate(x, z), lower = fx + fz <= 1, sx = (lower ? b - a : d - c) / step, sz = (lower ? c - a : d - b) / step, m = Math.hypot(sx, 1, sz);
    return { x: -sx / m, y: 1 / m, z: -sz / m };
  };
  const segs = file.roads.filter((r) => !r.tunnel && r.layer < 2).flatMap((r) => r.pts.slice(1).map((q, i) => ({ a: r.pts[i], b: q, half: r.width / 2, drive: r.drive, kind: r.kind })));
  const roadGrid = new BoxGrid(bounds, 16, Float32Array.from(segs.flatMap(({ a, b, half: w }) => [Math.min(a[0], b[0]) - w, Math.min(a[1], b[1]) - w, Math.max(a[0], b[0]) + w, Math.max(a[1], b[1]) + w])));
  const size = (r: Ring): number => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  const areas = file.areas.map((a) => ({ ring: a.ring as Ring, size: size(a.ring), surface: areaSurface(a.kind, a.surface, a.name) })).filter((a) => a.surface !== null).sort((p, q) => p.size - q.size);
  const areaGrid = new BoxGrid(bounds, 32, Float32Array.from(areas.flatMap((a) => ringBox(a.ring)))), buildingGrid = new BoxGrid(bounds, 32, Float32Array.from(buildings.flatMap((b) => ringBox(b.ring))));
  const surfaceAt = (x: number, z: number): Surface => {
    let walkway: Surface | null = null, best = -1;
    for (let k = roadGrid.from(x, z), end = roadGrid.to(x, z); k < end; k++) {
      const { a, b, half, drive, kind } = segs[roadGrid.item(k)];
      if (!drive && walkway === 'stairs') continue;
      const t = project(x, z, a[0], a[1], b[0], b[1]), dx = a[0] + (b[0] - a[0]) * t - x, dz = a[1] + (b[1] - a[1]) * t - z;
      if (dx * dx + dz * dz > half * half) continue;
      const s = roadSurface(kind);
      if (drive) return s;
      if (walkway === null || s === 'stairs' || walkway === 'dirt') walkway = s;
    }
    if (walkway) return walkway;
    for (let k = areaGrid.from(x, z), end = areaGrid.to(x, z); k < end; k++) { const i = areaGrid.item(k); if ((best < 0 || i < best) && insideRing(x, z, areas[i].ring)) best = i; }
    return best < 0 ? DEFAULT_SURFACE : areas[best].surface!;
  };
  const buildingAt = (x: number, z: number): BuildingInfo | null => {
    for (let k = buildingGrid.from(x, z), end = buildingGrid.to(x, z); k < end; k++) { const b = buildings[buildingGrid.item(k)]; if (insideRing(x, z, b.ring) && !b.holes.some((r) => insideRing(x, z, r))) return b; }
    return null;
  };
  return (x, z, fromY) => {
    if (!(x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ)) return null;
    const limit = fromY === undefined ? Infinity : fromY + 0.5;
    let y = -Infinity, surface: Surface | null = null, placeId: string | null = null, onTerrain = false;
    if (!holes.some((o) => insideRing(x, z, o.ring))) { const g = height(x, z); if (g <= limit) { y = g; onTerrain = true; } }
    for (const f of floors) {
      if (f.floor.y <= y || f.floor.y > limit) continue;
      if (fromY === undefined ? f.floor.ceilingY < 1000 : fromY >= f.floor.ceilingY) continue;
      if (x < f.box[0] || z < f.box[1] || x > f.box[2] || z > f.box[3] || !insideRing(x, z, f.floor.ring)) continue;
      y = f.floor.y; surface = f.floor.surface; placeId = f.placeId; onTerrain = false;
    }
    if (fromY !== undefined && limit > y) { const b = buildingAt(x, z); if (b && b.owner === 'city' && b.roofY <= limit && b.roofY > y) return { y: b.roofY, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }; }
    if (onTerrain) return { y, normal: normal(x, z), surface: surfaceAt(x, z), placeId: null };
    return surface === null ? null : { y, normal: { x: 0, y: 1, z: 0 }, surface, placeId };
  };
}
/** A world and the linear version over the same map, whose floors come and go together. */
function pair(): Pair {
  const world = createWorld(file, navBuffer()), floors: { placeId: string; floor: FloorSpec; box: Float32Array }[] = [];
  return {
    world, before: linearGround(world, floors),
    add(placeId, floor) {
      const off = world.registerFloor(placeId, floor), [a, b, c, d] = ringBox(floor.ring), entry = { placeId, floor, box: Float32Array.of(a - 0.01, b - 0.01, c + 0.01, d + 0.01) }; floors.push(entry);
      return () => { off(); const i = floors.indexOf(entry); if (i >= 0) floors.splice(i, 1); };
    },
  };
}

interface Site { id: string; origin: readonly number[]; yaw: number; floors: readonly { id: string; y: number; surface: string; ring: readonly (readonly number[])[]; ceilingY: number }[] }
/** Floors as the modules of the places register them. */
const REAL: { placeId: string; floor: FloorSpec }[] = [
  ...([centralPlaza, mainHall, library, sciencePlaza, piville, ...anamInteriors, ...hanaSci] as unknown as Site[]).flatMap((s) => s.floors.map((f) => ({
    placeId: s.id, floor: { id: s.id + '.' + f.id, y: f.y + s.origin[1], surface: f.surface as Surface, ceilingY: f.ceilingY + s.origin[1], ring: f.ring.map((p) => toGame(s as never, p[0], p[1])) },
  }))),
  ...(HOUSES as unknown as Site[]).flatMap((h) => h.floors.map((f) => ({ placeId: h.id, floor: { id: h.id + '.' + f.id, y: f.y, surface: f.surface as Surface, ceilingY: f.ceilingY, ring: f.ring.map((p) => [p[0], p[1]] as const) } }))),
];
const quad = (x: number, z: number, w: number, d = w): FloorSpec['ring'] => [[x - w, z - d], [x + w, z - d], [x + w, z + d], [x - w, z + d]];
/** Made up floors around real buildings and holes: indoor and open air, overlapping, some at the same height. */
function madeUp(world: World, r: () => number, count: number): { placeId: string; floor: FloorSpec }[] {
  return Array.from({ length: count }, (_, i) => {
    const ring = i % 4 === 0 ? world.holes[i % world.holes.length].ring : world.buildings[Math.floor(r() * world.buildings.length)].ring, [x, z] = ring[Math.floor(r() * ring.length)], y = Math.round((world.terrainHeight(x, z) + (r() - 0.4) * 8) * 2) / 2;
    return { placeId: 'made-up-' + (i % 7), floor: { id: String(i), y, surface: i % 3 ? 'indoor' : 'ice', ceilingY: i % 5 < 2 ? 5000 : y + 1 + r() * 4, ring: quad(x, z, 1 + r() * 30, 1 + r() * 30) } };
  });
}

const show = (h: GroundHit | null): string => JSON.stringify(h);
/** Same numbers bit for bit, so -0 and 0 differ. */
function same(p: Pair, x: number, z: number, fromY?: number): GroundHit | null {
  const got = p.world.ground(x, z, fromY), want = p.before(x, z, fromY);
  const ok = got === null || want === null ? got === want : Object.is(got.y, want.y) && Object.is(got.normal.x, want.normal.x) && Object.is(got.normal.y, want.normal.y) && Object.is(got.normal.z, want.normal.z) && got.surface === want.surface && got.placeId === want.placeId;
  if (!ok) assert.fail(`ground(${x}, ${z}, ${fromY}) is ${show(got)}, was ${show(want)}`);
  return got;
}

test('ground equals the linear version at 12,000 places, each with and without a height', (t) => {
  const p = pair(), { world } = p, b = world.bounds, r = mulberry(12), pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)];
  const floors = [...REAL, ...madeUp(world, r, 160)]; for (const f of floors) p.add(f.placeId, f.floor);
  const seen = { none: 0, terrain: 0, floor: 0, roof: 0 }, surfaces = new Set<string>(), places = new Set<string>(); let calls = 0;
  const rings: (() => Ring)[] = [() => pick(floors).floor.ring, () => pick(world.holes).ring, () => pick(world.buildings).ring, () => pick(world.areas).ring, () => pick(world.roads).points.map((q) => [q.x, q.z] as const)];
  for (let k = 0; k < 12000; k++) {
    let x = b.minX + r() * (b.maxX - b.minX), z = b.minZ + r() * (b.maxZ - b.minZ);
    if (k % 6) {
      // Corners, edges and insides of outlines, where a box that is too small would show.
      const ring = rings[k % 6 - 1](), i = Math.floor(r() * ring.length), [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], m = r(), s = r() < 0.3 ? 0 : r();
      x = ax + (bx - ax) * s; z = az + (bz - az) * s;
      if (m > 0.75) { const e = ringBox(ring); x = e[0] + r() * (e[2] - e[0]); z = e[1] + r() * (e[3] - e[1]); } else if (m > 0.5) { x += (r() - 0.5) * 0.02; z += (r() - 0.5) * 0.02; } else if (m > 0.4) { x = Math.fround(x); z = Math.fround(z); }
    }
    const g = world.terrainHeight(x, z), house = world.buildingAt(x, z), heights = [undefined, g + 0.02, g + (r() - 0.4) * 12, house ? house.roofY + (r() - 0.5) * 1.2 : g + 60];
    for (const fromY of heights) {
      const hit = same(p, x, z, fromY); calls++;
      if (!hit) { seen.none++; continue; }
      surfaces.add(hit.surface); if (hit.placeId !== null) { seen.floor++; places.add(hit.placeId); } else if (hit.y === g) seen.terrain++; else seen.roof++;
    }
  }
  t.diagnostic(`${calls} calls over ${REAL.length} real and ${floors.length - REAL.length} made up floors: ${JSON.stringify(seen)}`);
  assert.ok(REAL.length > 700 && world.holes.length > 10 && calls === 48000);
  assert.ok(Object.values(seen).every((n) => n > 1000), JSON.stringify(seen)); assert.ok(surfaces.size >= 8, [...surfaces].join()); assert.ok(places.size >= 15, [...places].join());
});

test('floors answer at once when they come, go and move', () => {
  const p = pair(), { world } = p, x = -60.3, z = -200.7, y = world.terrainHeight(x, z) + 2, up = { x: 0, y: 1, z: 0 }, spec = (id: string, over: Partial<FloorSpec> = {}): FloorSpec => ({ id, y, surface: 'indoor', ring: quad(x, z, 3), ceilingY: 5000, ...over });
  assert.equal(same(p, x, z)?.placeId, null);
  const first = p.add('first', spec('a')); assert.deepEqual(same(p, x, z), { y, normal: up, surface: 'indoor', placeId: 'first' });
  const second = p.add('second', spec('a', { surface: 'ice' })); assert.equal(same(p, x, z)?.placeId, 'first', 'of two floors at one height the older answers');
  const higher = p.add('higher', spec('a', { y: y + 1 })); assert.equal(same(p, x, z)?.placeId, 'higher'); assert.equal(same(p, x, z, y)?.placeId, 'first');
  higher(); assert.equal(same(p, x, z)?.placeId, 'first');
  first(); assert.deepEqual(same(p, x, z), { y, normal: up, surface: 'ice', placeId: 'second' });
  first(); assert.equal(same(p, x, z)?.placeId, 'second', 'taking a floor away twice leaves the others alone');
  const again = p.add('first', spec('a')); assert.equal(same(p, x, z)?.placeId, 'second', 'a floor that comes back is the youngest');
  second(); again(); assert.equal(same(p, x, z)?.placeId, null); assert.equal(same(p, x, z)?.y, world.terrainHeight(x, z));
  // The height of a FloorSpec may change while it is registered, as in a lift.
  const lift = spec('lift'), off = p.add('lift', lift); for (const h of [y, y + 5, y - 30, y + 1]) { lift.y = h; assert.equal(same(p, x, z)?.placeId ?? null, h < y ? null : 'lift'); } off(); assert.equal(same(p, x, z)?.placeId, null);
});

test('2,000 random changes to the floors never leave a stale answer', () => {
  const p = pair(), r = mulberry(77), live: { off(): void; floor: FloorSpec }[] = []; let hits = 0, emptied = 0;
  const pool = [...REAL.filter((_, i) => i % 5 === 0), ...madeUp(p.world, r, 200)].map((f, i) => ({ ...f, floor: { ...f.floor, id: 'n' + i } })), free = [...pool];
  for (let k = 0; k < 2000; k++) {
    let at: FloorSpec;
    if (k % 500 === 499) { at = live[0].floor; for (const f of live.splice(0)) f.off(); free.splice(0, free.length, ...pool); emptied++; }
    else if (live.length > 0 && (free.length === 0 || r() < 0.45)) { const [f] = live.splice(Math.floor(r() * live.length), 1); f.off(); at = f.floor; }
    else { const [f] = free.splice(Math.floor(r() * free.length), 1); live.push({ off: p.add(f.placeId, f.floor), floor: f.floor }); at = f.floor; }
    const [a, b, c, d] = ringBox(at.ring);
    for (let n = 0; n < 4; n++) { const x = a + r() * (c - a), z = b + r() * (d - b); if (same(p, x, z, n % 2 ? undefined : at.y + 0.1)?.placeId) hits++; }
  }
  assert.equal(emptied, 4); assert.ok(hits > 1000, String(hits));
});

test('the edge of the world and numbers that are none are safe', () => {
  const p = pair(), { world } = p, b = world.bounds, bad = [NaN, Infinity, -Infinity], w = 6;
  const corners: [number, number][] = [[b.minX, b.minZ], [b.maxX, b.minZ], [b.minX, b.maxZ], [b.maxX, b.maxZ]];
  const check = (): void => {
    for (const v of bad) for (const fromY of [undefined, 0, 1e9]) for (const [x, z] of [[v, 0], [0, v], [v, v]]) assert.equal(same(p, x, z, fromY), null);
    for (const [x, z] of corners) {
      for (const fromY of [undefined, 500, -500, ...bad]) { same(p, x, z, fromY); for (const s of [-1e-9, 1e-9, -3, 3]) { same(p, x + s, z, fromY); same(p, x, z + s, fromY); } }
      assert.equal(same(p, x === b.minX ? x - 0.001 : x + 0.001, z), null); assert.equal(same(p, x, z === b.minZ ? z - 0.001 : z + 0.001), null);
    }
    for (const fromY of bad) for (let k = 0; k < 200; k++) same(p, b.minX + (k + 0.5) * (b.maxX - b.minX) / 200, b.minZ + ((k * 37) % 200) * (b.maxZ - b.minZ) / 200, fromY);
  };
  check();
  corners.forEach(([x, z], i) => { p.add('corner', { id: String(i), y: 200 + i, surface: 'stone', ring: quad(x, z, w), ceilingY: 5000 }); });
  p.add('wide', { id: 'all', y: 150, surface: 'stone', ring: quad(0, 0, 1e5), ceilingY: 5000 }); p.add('far', { id: 'out', y: 300, surface: 'stone', ring: quad(b.maxX + 500, 0, 20), ceilingY: 5000 });
  p.add('broken', { id: 'nan', y: 170, surface: 'dirt', ring: [[NaN, NaN], [-100, -100], [100, -100], [100, 100], [-100, 100]], ceilingY: 5000 });
  check();
  assert.equal(same(p, b.minX + 1, b.minZ + 1)?.placeId, 'corner'); assert.equal(same(p, b.minX + 40, b.minZ + 40)?.placeId, 'wide'); same(p, 0, 0); same(p, 99, 5); same(p, -99, 5);
});

test('every answer is an object of its own', () => {
  const { world } = pair(), a = world.ground(-415, 410)!, copy = structuredClone(a), b = world.ground(-140, -128)!;
  assert.notEqual(a, b); assert.notEqual(a.normal, b.normal); assert.deepEqual(a, copy);
  a.normal.x = 9; assert.deepEqual(world.ground(-415, 410), copy);
});

test('50,000 calls take less than half the time of the linear version', (t) => {
  const p = pair(), { world, before } = p, r = mulberry(3); for (const f of REAL) p.add(f.placeId, f.floor);
  const walk = (x0: number, z0: number, w: number, d: number): Float64Array => { const at = new Float64Array(150000); for (let i = 0; i < at.length; i += 3) { at[i] = x0 + r() * w; at[i + 1] = z0 + r() * d; at[i + 2] = world.terrainHeight(at[i], at[i + 1]) + 0.1; } return at; };
  const run = (f: Ground, at: Float64Array): { ms: number; sum: number } => { let sum = 0; const from = performance.now(); for (let i = 0; i < at.length; i += 3) sum += f(at[i], at[i + 1], at[i + 2])?.y ?? 0; return { ms: performance.now() - from, sum }; };
  const median = (list: number[]): number => list.sort((a, b) => a - b)[list.length >> 1];
  for (const [name, at] of [['Chamsari-gil', walk(-460, 230, 130, 240)], ['campus', walk(-250, -250, 300, 250)]] as const) {
    const old: number[] = [], now: number[] = [];
    for (let k = 0; k < 7; k++) { const a = run(before, at), b = run(world.ground, at); assert.equal(a.sum, b.sum); old.push(a.ms); now.push(b.ms); }
    const a = median(old), b = median(now); t.diagnostic(`${name}, ${REAL.length} floors: ${a.toFixed(1)} ms before, ${b.toFixed(1)} ms now, ${(a / b).toFixed(1)} times as fast`);
    assert.ok(b * 2 < a, `${name}: ${a.toFixed(1)} ms before, ${b.toFixed(1)} ms now`);
  }
});
