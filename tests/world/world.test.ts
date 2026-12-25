import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Services } from '../../src/contracts/loop.ts';
import { NAV_EDGE_WORDS as EW, NAV_NODE_WORDS as NW } from '../../src/contracts/nav.ts';
import type { BuildingInfo, Surface } from '../../src/contracts/world.ts';
import { insideRing, project, segmentsCross } from '../../src/world/geometry.ts';
import { createModule } from '../../src/world/module.ts';
import { wallsClear } from '../../src/world/route.ts';
import { createWorld, onMainDrive } from '../../src/world/world.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { file, navBuffer, world } from './load.ts';

function mulberry(seed: number): () => number {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const b = world.bounds;
const spot = (r: () => number): [number, number] => [b.minX + r() * (b.maxX - b.minX), b.minZ + r() * (b.maxZ - b.minZ)];

/** Height by barycentric weights on the triangle that holds the point, written without the shortcut in src/world. */
function triangleHeight(x: number, z: number): number {
  const t = file as unknown as { terrain: { x0: number; z0: number; step: number; nx: number; h: number[] } }, { x0, z0, step, nx, h } = t.terrain;
  const i = Math.floor((x - x0) / step), j = Math.floor((z - z0) / step);
  const p = (di: number, dj: number): [number, number, number] => [x0 + (i + di) * step, z0 + (j + dj) * step, h[(j + dj) * nx + i + di]];
  const across = [p(0, 1), p(1, 0)] as const;
  for (const corner of [p(0, 0), p(1, 1)]) {
    const [a, c, d] = [corner, across[0], across[1]], q = (c[1] - d[1]) * (a[0] - d[0]) + (d[0] - c[0]) * (a[1] - d[1]);
    const u = ((c[1] - d[1]) * (x - d[0]) + (d[0] - c[0]) * (z - d[1])) / q, v = ((d[1] - a[1]) * (x - d[0]) + (a[0] - d[0]) * (z - d[1])) / q, w = 1 - u - v;
    if (u >= -1e-9 && v >= -1e-9 && w >= -1e-9) return u * a[2] + v * c[2] + w * d[2];
  }
  throw new Error('point outside both triangles');
}

test('2,000 random heights match the triangle split', () => {
  const r = mulberry(1); let worst = 0;
  for (let k = 0; k < 2000; k++) {
    const [x, z] = spot(r), want = triangleHeight(x, z), g = world.ground(x, z);
    if (world.holes.some((h) => insideRing(x, z, h.ring))) continue;
    assert.ok(g);
    worst = Math.max(worst, Math.abs(world.terrainHeight(x, z) - want), Math.abs(g.y - want));
    assert.ok(Math.abs(Math.hypot(g.normal.x, g.normal.y, g.normal.z) - 1) < 1e-6 && g.normal.y > 0.5);
    const e = 1e-3, slope = (world.terrainHeight(x + e, z) - world.terrainHeight(x, z)) / e;
    if (Math.floor((x + e - b.minX) / 4) === Math.floor((x - b.minX) / 4) && Math.abs(((x - b.minX) / 4) % 1 + ((z - b.minZ) / 4) % 1 - 1) > 0.01) assert.ok(Math.abs(-g.normal.x / g.normal.y - slope) < 0.01);
  }
  assert.ok(worst < 1e-3, `worst ${worst}`);
});

test('ids are unique strings', () => {
  for (const [what, list] of Object.entries({ buildings: file.buildings, roads: file.roads, areas: file.areas, pois: file.pois, underground: file.underground })) {
    const ids = list.map((q) => q.id);
    assert.ok(ids.every((i) => typeof i === 'string'), what); assert.equal(new Set(ids).size, ids.length, what);
  }
  assert.ok(file.buildings.some((q) => q.id.endsWith('#2')), 'repeated source ids carry a suffix');
  const known = new Set(file.buildings.map((q) => q.id));
  for (const p of file.pois) assert.ok(p.building === null || known.has(p.building));
});

test('only eateries, cafes and shops may show their name', () => {
  const bad = /병원|의원|치과|한의|약국|교회|성당|장례|상조|법무|세무|부동산|clinic|hospital|church|dental|funeral/i;
  const signs = world.pois.filter((p) => p.signAllowed), hidden = world.pois.filter((p) => !p.signAllowed);
  for (const p of signs) { assert.doesNotMatch(p.name, bad); assert.doesNotMatch(p.kind, /pharm|hospital|clinic|doctor|dent|worship|relig|funeral|estate|office_(?!supply)|school|university|bank|government/); }
  assert.ok(signs.length > 400 && hidden.length > 150);
  const kinds = new Set(hidden.map((p) => p.kind));
  for (const k of ['pharmacy', 'hospital', 'christian_place_of_worship', 'funeral_service', 'estate_agent']) assert.ok(kinds.has(k), k);
  assert.ok(signs.some((p) => p.name.includes('영철버거')) && signs.some((p) => p.name === '고모집'));
});

test('underground outlines stay apart from buildings', () => {
  assert.equal(world.underground.length, 3);
  assert.ok(world.underground.some((u) => u.name === '중앙광장지하'));
  for (const u of world.underground) assert.equal(world.buildings.find((q) => q.id === u.id), undefined);
});

interface Surveyed { id: string; ring?: [number, number][]; shopFile?: string | null }
const surveyFile = (path: string): { buildings: Surveyed[]; shops?: { id: string; building: string }[] } => JSON.parse(readFileSync(new URL('../../assets-src/city/' + path, import.meta.url), 'utf8'));
const surveyFiles = (path: string): string[] => readdirSync(new URL('../../assets-src/city/' + path, import.meta.url)).filter((n) => n.endsWith('.json'));
test('every surveyed building is on the map under its own id and outline', () => {
  const known = new Map(file.buildings.map((q) => [q.id, q])), bad: string[] = []; let rings = 0;
  for (const f of surveyFiles('shops/')) {
    const d = surveyFile('shops/' + f);
    for (const q of d.shops ?? []) if (!known.has(q.building)) bad.push(`${f}: shop ${q.id} stands in ${q.building}, which is missing`);
    for (const q of d.buildings) {
      const on = known.get(q.id); if (!on) { bad.push(`${f}: ${q.id} is missing`); continue; }
      if (!q.ring) continue;
      rings++; if (q.ring.some(([x, z]) => Math.min(...on.ring.map((a, i) => { const b = on.ring[(i + 1) % on.ring.length], t = project(x, z, a[0], a[1], b[0], b[1]); return Math.hypot(a[0] + (b[0] - a[0]) * t - x, a[1] + (b[1] - a[1]) * t - z); })) > 0.1)) bad.push(`${f}: ${q.id} has another outline`);
    }
  }
  for (const f of surveyFiles('')) for (const q of surveyFile(f).buildings) if (q.shopFile && !known.has(q.id)) bad.push(`${f}: ${q.id} is missing`);
  assert.deepEqual(bad, []); assert.ok(rings >= 39);
});

test('no quarter is an empty lot', (t) => {
  // The first map had 19 buildings around the Anam crossing and 17 along Muhak-ro.
  const area = (x0: number, x1: number, z0: number, z1: number): number => file.buildings.filter((q) => { const x = q.ring.reduce((s, p) => s + p[0], 0) / q.ring.length, z = q.ring.reduce((s, p) => s + p[1], 0) / q.ring.length; return x > x0 && x < x1 && z > z0 && z < z1; }).length;
  const seen = { ogeori: area(-480, -340, 465, 740), muhakro: area(-460, -330, 640, 960), chamsari: area(-460, -330, 230, 470), godaeap: area(0, 200, -140, 140), jegi: area(-120, 290, 200, 800), station: area(-560, -330, 180, 300) };
  t.diagnostic(JSON.stringify(seen));
  assert.ok(seen.ogeori >= 80 && seen.muhakro >= 70 && seen.chamsari >= 110 && seen.godaeap >= 170 && seen.jegi >= 600 && seen.station >= 65);
});

const lanes = file.roads.filter((r) => r.drive && !r.tunnel && r.layer < 2);
function gap(ring: BuildingInfo['ring'], ax: number, az: number, bx: number, bz: number): number {
  if (insideRing(ax, az, ring)) return 0;
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [px, pz] = ring[j], [qx, qz] = ring[i];
    if (segmentsCross(ax, az, bx, bz, px, pz, qx, qz)) return 0;
    const d = (x: number, z: number, x1: number, z1: number, x2: number, z2: number): number => { const t = project(x, z, x1, z1, x2, z2); return Math.hypot(x1 + (x2 - x1) * t - x, z1 + (z2 - z1) * t - z); };
    best = Math.min(best, d(ax, az, px, pz, qx, qz), d(bx, bz, px, pz, qx, qz), d(px, pz, ax, az, bx, bz), d(qx, qz, ax, az, bx, bz));
  }
  return best;
}
test('no building stands more than 1 m inside a roadway', () => {
  const near: BuildingInfo[] = [], bad: string[] = []; let worst = 0;
  for (const r of lanes) for (let i = 0; i + 1 < r.pts.length; i++) {
    const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
    world.buildingsIn((ax + bx) / 2, (az + bz) / 2, Math.hypot(ax - bx, az - bz) / 2 + r.width, near);
    for (const q of near) {
      if (q.owner === 'place' && q.name === '고려대학교 정문') continue;
      const inside = r.width / 2 - gap(q.ring, ax, az, bx, bz); worst = Math.max(worst, inside);
      if (inside > 1) bad.push(`${q.id} ${q.name} in ${r.id} by ${inside.toFixed(2)}`);
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(worst < 0.5, `worst ${worst}`);
});

test('a car fits along every edge of the main road network', () => {
  const nav = world.nav, bad: number[][] = []; let count = 0;
  for (let e = 0; e < nav.edgeCount; e++) {
    if (!onMainDrive(nav, e)) continue;
    count++;
    const a = nav.edgesU[e * EW] * NW, c = nav.edgesU[e * EW + 1] * NW, [ax, az, bx, bz] = [nav.nodesF[a], nav.nodesF[a + 2], nav.nodesF[c], nav.nodesF[c + 2]];
    const L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L, nz = (bx - ax) / L;
    for (const s of [-1, 0, 1]) if (!wallsClear(nav, ax + nx * s, az + nz * s, bx + nx * s, bz + nz * s)) bad.push([ax, az]);
  }
  assert.ok(count > 5000); assert.deepEqual(bad, []);
});

test('road slopes stay drivable and the ambulance ramp stays under 12%', () => {
  const slope = (p: readonly [number, number], q: readonly [number, number]): number => Math.abs(world.terrainHeight(...p) - world.terrainHeight(...q)) / Math.hypot(p[0] - q[0], p[1] - q[1]);
  let steep = 0, all = 0, ramp = 0;
  for (const r of lanes) for (let i = 0; i + 1 < r.pts.length; i++) {
    if (Math.hypot(r.pts[i][0] - r.pts[i + 1][0], r.pts[i][1] - r.pts[i + 1][1]) < 2) continue;
    const s = slope(r.pts[i], r.pts[i + 1]); all++; if (s > 0.2) steep++;
    if (r.id === '1460799298') ramp = Math.max(ramp, s);
  }
  assert.ok(ramp > 0 && ramp <= 0.12, `ramp ${ramp}`); assert.ok(steep <= 5, `${steep} of ${all}`);
});

interface Survey { points: { x: number; z: number; y: number }[]; contours: { lines: { y: number; confidence: number; line: [number, number][] }[] }[] }
const survey = JSON.parse(readFileSync(new URL('../../tools/survey_heights.json', import.meta.url), 'utf8')) as Survey;
test('the ground follows the measured heights', (t) => {
  const off = survey.points.map((p) => world.terrainHeight(p.x, p.z) - p.y);
  t.diagnostic(survey.points.map((p, i) => `(${p.x}, ${p.z}) ${p.y} ${off[i] >= 0 ? '+' : ''}${off[i].toFixed(2)}`).join('; '));
  assert.ok(survey.points.length >= 9); assert.ok(off.every((d) => Math.abs(d) < 1.8), "printed spot heights");
  const lines = survey.contours.flatMap((c) => c.lines).flatMap((l) => l.line.map(([x, z]) => Math.abs(world.terrainHeight(x, z) - l.y))).sort((a, b) => a - b);
  t.diagnostic(`${lines.length} contour points: median ${lines[lines.length >> 1].toFixed(2)} m, 90% within ${lines[Math.floor(lines.length * 0.9)].toFixed(2)} m`);
  assert.ok(lines[lines.length >> 1] < 1 && lines[Math.floor(lines.length * 0.9)] < 3);
});

test('streets are smooth along their centre line', (t) => {
  // What an 11 m moving average leaves is what a car feels at 40 km/h.
  const rough: { id: string; name: string | null; kind: string; cm: number }[] = [];
  for (const r of file.roads) {
    if (!r.drive || r.tunnel || r.layer >= 2) continue;
    const y: number[] = [];
    for (let i = 0; i + 1 < r.pts.length; i++) { const [p, q] = [r.pts[i], r.pts[i + 1]], n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) * 2)); for (let k = 0; k < n; k++) y.push(world.terrainHeight(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n)); }
    if (y.length < 140) continue;
    let sum = 0, square = 0; for (let k = 0; k < 23; k++) sum += y[k];
    const n = y.length - 22; for (let k = 0; k < n; k++) { square += (y[k + 11] - sum / 23) ** 2; sum += (y[k + 23] ?? 0) - y[k]; }
    rough.push({ id: r.id, name: r.name, kind: r.kind, cm: Math.sqrt(square / n) * 100 });
  }
  rough.sort((a, b) => b.cm - a.cm);
  t.diagnostic(`${rough.length} streets over 70 m, median ${rough[rough.length >> 1].cm.toFixed(2)} cm, over 2 cm: ${rough.filter((r) => r.cm > 2).map((r) => `${r.name ?? r.id} ${r.cm.toFixed(1)}`).join(', ')}`);
  assert.ok(rough[rough.length >> 1].cm < 1); assert.ok(rough.every((r) => r.cm < 5));
  assert.ok(rough.filter((r) => /^(primary|secondary)$/.test(r.kind)).every((r) => r.cm < 2.5));
});

test('the rink floor is level and steep walkways are stairs', () => {
  const rink = world.findByName('고려대학교 아이스링크')[0], ys = rink.ring.map(([x, z]) => world.terrainHeight(x, z));
  assert.ok(Math.max(...ys) - Math.min(...ys) < 0.05);
  for (const r of file.roads) {
    if (r.drive || r.tunnel || r.bridge || r.kind === 'steps' || r.kind === 'crossing') continue;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const [p, q] = [r.pts[i], r.pts[i + 1]], L = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (L > 3) assert.ok(Math.abs(world.terrainHeight(...p) - world.terrainHeight(...q)) / L <= 0.38, `${r.id} at ${p}`);
    }
  }
});

test('ground answers for floors, holes, roofs and the world edge', () => {
  const w = createWorld({ ...file, holes: [{ id: 'pit', ring: [[-70, -60], [-50, -60], [-50, -40], [-70, -40]] }] }, navBuffer()), y = w.terrainHeight(-60, -50);
  assert.equal(w.ground(-60, -50), null);
  const ring = [[-72, -62], [-48, -62], [-48, -38], [-72, -38]] as const;
  const off = w.registerFloor('pool', { id: 'floor', y: y - 4, surface: 'indoor', ring, ceilingY: y - 0.5 });
  assert.equal(w.ground(-60, -50), null, 'an indoor floor is not outdoors');
  assert.deepEqual(w.ground(-60, -50, y - 3.9), { y: y - 4, normal: { x: 0, y: 1, z: 0 }, surface: 'indoor', placeId: 'pool' });
  assert.equal(w.ground(-60, -50, y), null, 'above the ceiling the floor is hidden');
  assert.equal(w.ground(-71, -50, w.terrainHeight(-71, -50))?.placeId, null, 'beside the hole the ground still carries');
  assert.throws(() => w.registerFloor('pool', { id: 'floor', y: 0, surface: 'indoor', ring, ceilingY: 3 }), /already/);
  off(); assert.equal(w.ground(-60, -50, y - 3.9), null);
  assert.equal(world.ground(b.maxX + 1, 0), null);
  const house = world.buildings.find((q) => q.owner === 'city' && q.holes.length === 0 && q.ring.length === 4)!;
  const cx = house.ring.reduce((s, p) => s + p[0], 0) / 4, cz = house.ring.reduce((s, p) => s + p[1], 0) / 4;
  assert.equal(world.ground(cx, cz, house.roofY)?.y, house.roofY); assert.equal(world.ground(cx, cz)?.y, world.terrainHeight(cx, cz));
  assert.equal(world.ground(cx, cz, world.terrainHeight(cx, cz) - 2), null, 'nothing lies below the ground');
});

test('surfaces follow roads and areas', () => {
  const at = (x: number, z: number): Surface | undefined => world.ground(x, z)?.surface;
  assert.equal(at(-393.5, 735.7), 'asphalt'); assert.equal(at(-1066.7, -335.3), 'grass');
  const pieces = (kind: string) => file.roads.filter((r) => r.kind === kind && !r.tunnel);
  const share = (kind: string, want: Surface): number => {
    let hit = 0, all = 0;
    for (const r of pieces(kind)) for (let i = 0; i + 1 < r.pts.length; i++) { all++; if (at((r.pts[i][0] + r.pts[i + 1][0]) / 2, (r.pts[i][1] + r.pts[i + 1][1]) / 2) === want) hit++; }
    return hit / all;
  };
  assert.ok(share('sidewalk', 'sidewalk') > 0.95, `${share('sidewalk', 'sidewalk')}`); assert.ok(share('steps', 'stairs') > 0.95); assert.ok(share('crossing', 'asphalt') > 0.8);
  assert.equal(world.surfaceParams('ice').footBrake, 2.2);
});

test('nearestRoad and building lookups agree with a full scan', () => {
  const r = mulberry(7), out: BuildingInfo[] = [];
  for (let k = 0; k < 150; k++) {
    const [x, z] = spot(r); let best = Infinity;
    for (const q of lanes) for (let i = 0; i + 1 < q.pts.length; i++) { const [p, s] = [q.pts[i], q.pts[i + 1]], t = project(x, z, p[0], p[1], s[0], s[1]); best = Math.min(best, Math.hypot(p[0] + (s[0] - p[0]) * t - x, p[1] + (s[1] - p[1]) * t - z)); }
    const hit = world.nearestRoad(x, z, { drivable: true })!;
    assert.ok(Math.abs(hit.distance - best) < 1e-6); assert.ok(Math.abs(Math.hypot(hit.point.x - x, hit.point.z - z) - best) < 1e-6);
    if (best > 1) assert.equal(world.nearestRoad(x, z, { drivable: true, maxDistance: best - 0.5 }), null);
    const n = world.buildingsIn(x, z, 60, out), want = world.buildings.filter((q) => gap(q.ring, x, z, x, z) <= 60);
    assert.equal(n, want.length); assert.deepEqual(new Set(out.map((q) => q.id)), new Set(want.map((q) => q.id)));
    const holder = world.buildings.filter((q) => insideRing(x, z, q.ring) && !q.holes.some((h) => insideRing(x, z, h)));
    assert.equal(world.buildingAt(x, z) !== null, holder.length > 0);
  }
  const main = world.nearestRoad(0, 0, { mainComponentOnly: true })!; assert.ok(main.distance >= world.nearestRoad(0, 0)!.distance);
});

test('createModule loads the files and publishes the world', async () => {
  const g = globalThis as { document?: unknown; fetch: unknown }, before = { document: g.document, fetch: g.fetch }, seen: string[] = [];
  g.document = { baseURI: 'http://game.test/sub/' };
  g.fetch = async (u: URL) => { seen.push(u.pathname); return u.pathname.endsWith('.json') ? new Response(JSON.stringify(file)) : new Response(navBuffer()); };
  try {
    const s = {} as Services; await createModule(s).init();
    assert.deepEqual(seen.sort(), ['/sub/data/nav.bin', '/sub/data/world.json']); assert.equal(s.world.buildings.length, world.buildings.length);
    g.fetch = async () => new Response('', { status: 404 });
    await assert.rejects(createModule({} as Services).init(), /HTTP 404/);
  } finally { g.document = before.document; g.fetch = before.fetch; }
});
