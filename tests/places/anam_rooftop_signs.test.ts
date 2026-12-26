/**
 * GameModule 'anam_rooftop_signs' on the real map: roofs that the city really draws, free of its own roof rooms and of skyline_craft, the look
 * in its budget, dusk, distance and clean-up. Needs public/data/world.json and public/data/nav.bin.
 *
 * Roof heights come from the shop surveys in assets-src/city/shops. A checkout without them, like the public mirror, knows some houses only
 * by the map, up to 1.2 m higher or lower and some with other things on the roof. The exact comparison of height, wall and roof rooms is then
 * left out: test 4 is skipped and says so, and test 3 is content with the coarser one.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { float } from 'three/tsl';
import { Group, MeshStandardNodeMaterial, PerspectiveCamera, Scene, Texture, Vector3 } from 'three/webgpu';
import type { BufferGeometry, InstancedMesh, Material, Matrix4 } from 'three/webgpu';
import type { Out } from '../../src/city/buildings/parts.ts';
import { planBuilding } from '../../src/city/buildings/plan.ts';
import type { BuildingPlan, WallPlan } from '../../src/city/buildings/plan.ts';
import { buildBuilding } from '../../src/city/buildings/shell.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { SheetPair, SignSheet } from '../../src/city/signs/sheet.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { PLACE_BUILDING_IDS } from '../../src/contracts/place.ts';
import {
  ATLAS_H, ATLAS_W, BLEED, cellOf, createAnamRooftopSigns, createAtlas, createModule, CULL_DISTANCE_M, DEPTH, faceOf, GLOW_FROM, GLOW_FULL, glowOf, layoutAtlas, LIFT_M, LOOKS, MAX_DRAW_CALLS, membersOf, MIN_SPACING_M,
  MODULE_NAME, pointOf, RIM_M, ROOF_SIGNS, RooftopSignsSystem, signMatrix, STAND, ZONE_LABELS,
} from '../../src/places/anam_rooftop_signs/index.ts';
import type { AnamRooftopSignsModule, RoofSign, Zone } from '../../src/places/anam_rooftop_signs/index.ts';
import { LANTERN_SPANS, placeSpans } from '../../src/places/anam_night_lanterns/index.ts';
import { bladeFootprint, BLADES, bladeTop } from '../../src/places/anam_signage_craft/index.ts';
import { WorldClearanceIndex } from '../../src/places/landmark_craft/clearance.ts';
import { ShopFacadesCraft } from '../../src/places/landmark_craft/shop_facades.ts';
import { campusKeepOut, EDGE_IN, EDGE_OUT, ITEM_GAP, planSkyline, SIZES } from '../../src/places/skyline_craft/index.ts';
import type { RoofItem } from '../../src/places/skyline_craft/index.ts';
import { isDeferredDetailRoot } from '../../src/render/detail_warmup.ts';
import { shopFiles } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const surveys = shopFiles();
const SURVEYED = surveys.length > 0;
const NO_SURVEY = 'assets-src/city/shops is not in this checkout, so the city cannot know the surveyed roof heights';
const ix = new CityIndex(withSurveyed(cityData(world, surveys)));
const keep = campusKeepOut(world);
const skyline = planSkyline(ix, keep);
const landmark = new ShopFacadesCraft(new Group(), new WorldClearanceIndex(world), new Texture(), float(0) as never, float(0) as never, new MeshStandardNodeMaterial());
const sign = (id: string): RoofSign => ROOF_SIGNS.find((s) => s.id === id)!;

// ---- geometry of the map, written out here so that the module does not check itself

type P2 = readonly [x: number, z: number];
const inRing = (x: number, z: number, r: readonly P2[]): boolean => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, az] = r[i]!, [bx, bz] = r[j]!; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c; }
  return c;
};
const toSegment = (x: number, z: number, a: readonly number[], b: readonly number[]): number => {
  const dx = b[0]! - a[0]!, dz = b[1]! - a[1]!, q = dx * dx + dz * dz, t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (z - a[1]!) * dz) / q)) : 0;
  return Math.hypot(x - a[0]! - t * dx, z - a[1]! - t * dz);
};
/** Widest gap between two convex outlines along the axes of both. Negative where they overlap. */
const gapOf = (a: readonly P2[], b: readonly P2[]): number => {
  let best = -Infinity;
  for (const r of [a, b]) r.forEach((p, i) => {
    const q = r[(i + 1) % r.length]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1e-6) return;
    const nx = (q[1] - p[1]) / l, nz = -(q[0] - p[0]) / l, on = (s: readonly P2[]): number[] => s.map((v) => v[0] * nx + v[1] * nz), u = on(a), v = on(b);
    best = Math.max(best, Math.min(...u) - Math.max(...v), Math.min(...v) - Math.max(...u));
  });
  return best;
};
const BOX = [-0.5, 0.5].flatMap((x) => [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].map((z) => new Vector3(x, y, z))));
const cornersOf = (m: Matrix4, place: Matrix4): Vector3[] => BOX.map((v) => v.clone().applyMatrix4(m).applyMatrix4(place));
/** Every corner of steel and case on the map. */
const pointsOf = (s: RoofSign): Vector3[] => { const place = signMatrix(s); return membersOf(s).flatMap((m) => cornersOf(m.matrix, place)); };
/** What the sign really covers, seen from above. */
function outlineOf(s: RoofSign): P2[] {
  const own = membersOf(s).flatMap((m) => BOX.map((v) => v.clone().applyMatrix4(m.matrix))), u = own.map((v) => v.x), z = own.map((v) => v.z), [u0, u1, z0, z1] = [Math.min(...u), Math.max(...u), Math.min(...z), Math.max(...z)];
  return ([[u0, z0], [u1, z0], [u1, z1], [u0, z1]] as const).map(([a, b]) => pointOf(s, a, b));
}
const rectangle = (x: number, z: number, yaw: number, hw: number, hd: number): P2[] => ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as const).map(([a, b]) => pointOf({ x, z, yaw }, a, b));
const itemOutline = (i: RoofItem): P2[] => {
  if (i.kind === 'roof_edge') return rectangle(i.x, i.z, i.yaw, i.sx / 2, (EDGE_IN - EDGE_OUT) / 2);
  const { hw, hd } = SIZES[i.kind];
  return rectangle(i.x, i.z, i.yaw, hw * i.sx, hd * i.sz);
};

const ROADS: Readonly<Record<Zone, readonly string[]>> = { goryeodae_ro: ['고려대로'], chamsari: ['고려대로24길'], ogeori: ['안암로', '고려대로24길'], anam_ro: ['안암로'] };
/** Middle of the junction, see tests/places/skyline_craft.test.ts. */
const OGEORI: P2 = [-377, 600];
/** Metres straight out of the wall to the carriageway of one of these roads. */
function toRoad(s: RoofSign, names: readonly string[]): number {
  const roads = file.roads.filter((r) => names.includes(r.name ?? '') && r.drive && !r.tunnel);
  for (let d = 0; d <= 16; d += 0.25) { const [x, z] = pointOf(s, 0, d); if (roads.some((r) => r.pts.some((p, i) => i > 0 && toSegment(x, z, r.pts[i - 1]!, p) < r.width / 2))) return d; }
  return Infinity;
}

interface Obstacle { readonly what: string; readonly outline: readonly P2[]; readonly low: number; readonly high: number }
const built = new Map<string, Obstacle[]>();
/** Everything that the city draws above the slab of this roof, triangle by triangle, with the small things of the near layer. */
function cityRoof(p: BuildingPlan): Obstacle[] {
  const id = p.fp.info.id, old = built.get(id); if (old) return old;
  const out: Obstacle[] = [];
  for (const layer of ['base', 'detail'] as const) {
    const fresh = planBuilding(ix, p.fp), b = new Builder([0, 0, 0], true), props: Out['props'] = {};
    // Signs on the walls need font files. The shops stay, because their kitchens and stairs decide what comes on the roof.
    for (const w of fresh.walls) w.shops = w.shops.map((q) => ({ ...q, signs: [] }));
    b.only = layer;
    buildBuilding(ix, fresh, { b, props, near: true, rich: true, fonts: new Map(), sheet: new SheetPair(b, new SignSheet(1024, 26), new SignSheet(1024, 26)) });
    for (const q of b.finish(layer === 'detail').parts) for (let i = 0; i < q.index.length; i += 3) {
      const v = [0, 1, 2].map((k) => q.index[i + k]! * 3), ys = v.map((k) => q.position[k + 1]!);
      if (Math.max(...ys) > p.roofY + 0.05) out.push({ what: 'city ' + q.material, outline: v.map((k): P2 => [q.position[k]!, q.position[k + 2]!]), low: Math.min(...ys), high: Math.max(...ys) });
    }
    if (layer === 'base') for (const [kind, list] of Object.entries(props)) for (const [x, y, z] of list) if (y >= p.roofY - 0.05) out.push({ what: 'city ' + kind, outline: rectangle(x, z, 0, 0.65, 0.65), low: y, high: y + 1.4 });
  }
  built.set(id, out);
  return out;
}
/** Things that other modules put on this roof. */
const guests = (id: string, roofY: number): Obstacle[] => [
  ...skyline.items.filter((i) => i.building === id).map((i): Obstacle => ({ what: 'skyline_craft ' + i.kind, outline: itemOutline(i), low: i.y, high: i.y + 5 })),
  ...landmark.placements.filter((p) => p.buildingId === id && (p.kind === 'roof_tank' || p.kind === 'roof_parapet')).map((p): Obstacle => ({ what: 'landmark_craft ' + p.kind, outline: rectangle(p.x, p.z, p.yaw, p.halfW, p.halfD), low: roofY, high: roofY + 3 })),
];

/** The least air between a sign and something of a kind on its roof, metres. */
function airTo(s: RoofSign, list: readonly Obstacle[]): { air: number; what: string } {
  const own = outlineOf(s), top = s.roofY + LIFT_M + s.height;
  return list.reduce((m, o) => { if (o.high < s.roofY + 0.05 || o.low > top) return m; const air = gapOf(own, o.outline); return air < m.air ? { air, what: o.what } : m; }, { air: Infinity, what: '' });
}

const PLACES: ReadonlySet<string> = new Set(PLACE_BUILDING_IDS);
const DRESSED: ReadonlySet<string> = new Set(keep.dressed);
/** Everything that is wrong with the place of a sign. The strict part needs the surveys. */
function faults(s: RoofSign, strict = SURVEYED): string[] {
  const bad: string[] = [], fp = ix.byId.get(s.building); if (!fp) return ['no such house'];
  const { info, ring, holes } = fp, p = planBuilding(ix, fp);
  if (info.owner !== 'city' || PLACES.has(info.id)) bad.push('landmark');
  if (p.campus || p.style === 'campus' || DRESSED.has(info.id)) bad.push('campus');
  if (p.eaves || !['yes', 'commercial', 'retail', 'office'].includes(info.kind)) bad.push('roof is not flat');
  if (strict && p.style !== 'commercial') bad.push('not a shop building');
  const off = s.roofY - p.roofY;
  if (Math.abs(off) > (strict ? 0.001 : 1.2)) bad.push(off > 0 ? 'floats' : 'sinks');

  // The anchor lies on a wall that looks the way of the sign, at a street of its zone.
  const wall = p.walls.reduce<WallPlan | null>((m, w) => { const u = (s.x - w.f.x) * w.f.rx + (s.z - w.f.z) * w.f.rz, d = Math.abs((s.x - w.f.x) * w.f.nx + (s.z - w.f.z) * w.f.nz); return u > 0 && u < w.f.length && d < (strict ? 0.01 : 0.4) && w.f.nx * Math.sin(s.yaw) + w.f.nz * Math.cos(s.yaw) > (strict ? 0.99999 : 0.995) ? w : m; }, null);
  if (!wall) bad.push('not at a wall'); else if (wall.clear < 5) bad.push('faces a wall');
  if (toRoad(s, ROADS[s.zone]) > 14) bad.push('not at its street');
  if (s.zone === 'ogeori' && Math.hypot(s.x - OGEORI[0], s.z - OGEORI[1]) > 145) bad.push('not at the junction');

  // Nothing leaves the roof, and the feet stand on the slab.
  const points = pointsOf(s), low = Math.min(...points.map((v) => v.y));
  if (Math.abs(low - s.roofY) > 1e-5) bad.push('feet are not on the slab');
  if (points.some((v) => !inRing(v.x, v.z, ring) || holes.some((h) => inRing(v.x, v.z, h)))) bad.push('leaves the roof');
  else if (points.some((v) => ring.some((a, i) => toSegment(v.x, v.z, a, ring[(i + 1) % ring.length]!) < (strict ? 0.29 : 0)))) bad.push('in the parapet');
  if (ix.footprints.in(Math.min(...points.map((v) => v.x)), Math.min(...points.map((v) => v.z)), Math.max(...points.map((v) => v.x)), Math.max(...points.map((v) => v.z))).some((o) => o !== fp && points.some((v) => inRing(v.x, v.z, o.ring)))) bad.push('in another house');
  if (strict && airTo(s, cityRoof(p)).air < 0.05) bad.push('cuts ' + airTo(s, cityRoof(p)).what);
  for (const g of guests(info.id, p.roofY)) if (airTo(s, [g]).air < (g.what.endsWith('roof_edge') ? 0.03 : ITEM_GAP)) bad.push('cuts ' + g.what);
  for (const [x, z, r] of keep.spots) if (gapOf(outlineOf(s), rectangle(x, z, 0, r, r)) < 0) bad.push('cuts campus_arch_detail');
  return [...new Set(bad)];
}
/** Pairs of signs that stand too close. */
const crowded = (list: readonly RoofSign[]): string[] => list.flatMap((a, i) => list.slice(i + 1).filter((b) => Math.hypot(a.x - b.x, a.z - b.z) < MIN_SPACING_M || a.building === b.building).map((b) => a.id + ' and ' + b.id));

// ---- a stage

interface View { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number | undefined }; readonly touched: string[] }
function view(x = -400, z = 450): View {
  const scene = new Scene(), camera = new PerspectiveCamera(), touched: string[] = [], environment = { night: 0 as number | undefined, clockMinutes: 780, rain: 0, wetness: 0, weather: 'clear' };
  camera.position.set(x, 30, z);
  const quiet = (what: string): object => new Proxy({}, { get: (_t, k) => { touched.push(what + '.' + String(k)); return () => () => undefined; } });
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} };
  return { services: { world, scene, camera, environment, physics: quiet('physics'), events: quiet('events'), input: quiet('input'), places: quiet('places'), save: quiet('save'), assets, hud: emptyHud() } as unknown as Services, scene, camera, environment, touched };
}
async function shown(v = view()): Promise<{ v: View; mod: AnamRooftopSignsModule }> { const mod = createAnamRooftopSigns(v.services); await mod.init(); return { v, mod }; }

// ---- places

test('1. sixteen signs, four in each of the four quarters, one upright in each, all different', () => {
  assert.equal(ROOF_SIGNS.length, 16);
  for (const zone of Object.keys(ZONE_LABELS) as Zone[]) { const l = ROOF_SIGNS.filter((s) => s.zone === zone); assert.deepEqual([l.length, l.filter((s) => s.upright).length], [4, 1], zone); }
  for (const key of ['id', 'name', 'icon', 'building', 'sub'] as const) assert.equal(new Set(ROOF_SIGNS.map((s) => s[key])).size, 16, key);
  for (const s of ROOF_SIGNS) {
    if (s.upright) assert.ok(s.width >= 1.4 && s.width <= 1.8 && s.height >= 3.6 && s.height <= 4.8, s.id); else assert.ok(s.width >= 4.2 && s.width <= 5.8 && s.height >= 1.3 && s.height <= 1.7, s.id);
    assert.equal(((s.top ? s.top + ' ' : '') + s.big), s.name); assert.match(s.name, /[가-힣]/); assert.doesNotMatch(s.name + s.sub, /\d{2,4}-\d{3,4}/, 'no phone numbers');
  }
  assert.ok(new Set(ROOF_SIGNS.map((s) => s.width + 'x' + s.height)).size >= 12, 'sizes differ'); assert.equal(new Set(ROOF_SIGNS.map((s) => s.look)).size, 5);
});

test('2. no name is that of a shop on the map or in the surveys', () => {
  const plain = (n: string): string => n.replace(/[\s·]/g, ''), known = new Set([...world.pois.map((p) => p.name), ...surveys.flatMap((f) => f.shops.map((s) => s.name))].filter(Boolean).map(plain));
  assert.ok(known.size > 200); assert.deepEqual(ROOF_SIGNS.filter((s) => known.has(plain(s.name))).map((s) => s.name), []);
});

test('3. every sign stands on the flat roof of a real shop building at a street of its quarter, free of everything else up there', () => {
  for (const s of ROOF_SIGNS) { assert.ok(world.building(s.building as never), s.id + ' is on a house of world.json'); assert.deepEqual(faults(s), [], s.id); }
});

test('4. feet stand on the very slab that the city draws, walls and heights as surveyed', { skip: SURVEYED ? false : NO_SURVEY }, () => {
  for (const s of ROOF_SIGNS) { const p = planBuilding(ix, ix.byId.get(s.building)!); assert.ok(Math.abs(p.roofY - s.roofY) < 0.0002, s.id + ': ' + (s.roofY - p.roofY)); assert.ok(p.roofY - p.streetY >= 10 && p.roofY - p.streetY <= 25, s.id); }
});

test('5. signs are at least 12 m apart', () => {
  assert.deepEqual(crowded(ROOF_SIGNS), []); assert.equal(MIN_SPACING_M, 12);
});

test('6. skyline_craft and landmark_craft keep their room: measured air on every roof', (t) => {
  let machines = 0, edges = 0, least = Infinity;
  for (const s of ROOF_SIGNS) {
    const list = guests(s.building, s.roofY), edge = list.filter((g) => g.what.endsWith('roof_edge')), rest = list.filter((g) => !g.what.endsWith('roof_edge')), a = airTo(s, rest), e = airTo(s, edge);
    machines += rest.length; edges += edge.length; least = Math.min(least, a.air);
    t.diagnostic([s.id, 'machines', a.air === Infinity ? '-' : a.air.toFixed(2) + ' (' + a.what + ')', 'edge', e.air === Infinity ? '-' : e.air.toFixed(3), 'city', airTo(s, cityRoof(planBuilding(ix, ix.byId.get(s.building)!))).air.toFixed(2)].join(' '));
  }
  assert.ok(machines >= 25 && edges >= 25, machines + ' machines, ' + edges + ' edges'); assert.ok(least >= ITEM_GAP, String(least));
});

test('7. hanging signs, lantern strings and everything on the walls stay far below', () => {
  for (const s of ROOF_SIGNS) {
    const own = outlineOf(s);
    for (const q of BLADES) if (Math.hypot(q.x - s.x, q.z - s.z) < 30) assert.ok(bladeTop(world, q) < s.roofY || gapOf(own, bladeFootprint(q).slice(0, 3)) > 1, s.id + ' and ' + q.id);
  }
  const spans = placeSpans(world); assert.equal(spans.length, LANTERN_SPANS.length);
  for (const { span, y } of spans) for (const s of ROOF_SIGNS) if (Math.min(Math.hypot(span.a[0] - s.x, span.a[1] - s.z), Math.hypot(span.b[0] - s.x, span.b[1] - s.z)) < 20) assert.ok(y + 1 < s.roofY, s.id + ' and ' + span.id);
});

test('8. from the street the box shows above the parapet and both guard rails', () => {
  // Rail of the city: parapet 0.95, coping 0.05, rail 0.59. Rail of skyline_craft: 1.6.
  assert.ok(LIFT_M > 1.6);
  for (const s of ROOF_SIGNS) for (const steep of [0, 1, 1.9]) assert.ok(LIFT_M - DEPTH.rim * steep > 1.0, s.id + ': the parapet hides nothing of the sheet up to this angle');
});

// ---- mutants: the checks find what is wrong

test('9. the checks notice wrong houses: campus, landmark, tiled roof, home, and one that does not exist', () => {
  const s = sign('pc'), on = (id: string): string[] => faults({ ...s, building: id }, true);
  assert.deepEqual(on('no-such-house'), ['no such house']);
  const campus = [...ix.byId.values()].find((f) => f.info.owner === 'city' && planBuilding(ix, f).campus)!; assert.ok(on(campus.info.id).includes('campus'));
  const place = [...ix.byId.values()].find((f) => f.info.owner === 'place')!; assert.ok(on(place.info.id).includes('landmark'));
  const tiled = [...ix.byId.values()].find((f) => f.info.owner === 'city' && planBuilding(ix, f).eaves)!; assert.ok(on(tiled.info.id).includes('roof is not flat') && on(tiled.info.id).includes('not a shop building'));
  // The neighbour is a fine shop building, but not the one below the sign.
  assert.ok(on(sign('chicken').building).some((f) => f === 'leaves the roof' || f === 'not at a wall'));
});

test('10. the checks notice signs that float, sink, lean over the street, turn round, or stand in a stair house', () => {
  for (const s of ROOF_SIGNS) {
    assert.ok(faults({ ...s, roofY: s.roofY + 2.5 }).includes('floats'), s.id); assert.ok(faults({ ...s, roofY: s.roofY - 2.5 }).includes('sinks'), s.id);
    if (SURVEYED) { assert.ok(faults({ ...s, roofY: s.roofY + 0.02 }).includes('floats'), s.id); assert.ok(faults({ ...s, roofY: s.roofY - 0.02 }).includes('sinks'), s.id); }
    const [x, z] = pointOf(s, 0, 0.6); assert.ok(faults({ ...s, x, z }).includes('leaves the roof'), s.id);
    const round = faults({ ...s, yaw: s.yaw + Math.PI }); assert.ok(round.includes('leaves the roof') && round.includes('not at a wall'), s.id);
  }
  let hit = 0;
  for (const s of ROOF_SIGNS) for (const i of skyline.items) if (i.building === s.building && i.kind !== 'roof_edge') { const [x, z] = pointOf({ x: i.x, z: i.z, yaw: s.yaw }, 0, 1); hit++; assert.ok(faults({ ...s, x, z }).includes('cuts skyline_craft ' + i.kind), s.id + ' in ' + i.kind); }
  assert.ok(hit >= 15, hit + ' items');
});

test('11. the checks notice what the city itself puts on roofs, and signs that crowd', () => {
  let rooms = 0;
  for (const s of ROOF_SIGNS) for (const o of cityRoof(planBuilding(ix, ix.byId.get(s.building)!))) {
    if (o.high < s.roofY + 2.3 || o.low > s.roofY + 1 || rooms > 60) continue;
    const x = o.outline.reduce((n, q) => n + q[0], 0) / 3, z = o.outline.reduce((n, q) => n + q[1], 0) / 3, [ax, az] = pointOf({ x, z, yaw: s.yaw }, 0, 1); rooms++;
    assert.ok(faults({ ...s, x: ax, z: az }, true).some((f) => f.startsWith('cuts city')), s.id + ' in ' + o.what);
  }
  assert.ok(rooms > 20, String(rooms));
  const s = sign('gym'), [x, z] = pointOf(s, 11.9, 0); assert.deepEqual(crowded([s, { ...sign('pc'), x, z }]), ['gym and pc']); assert.deepEqual(crowded([s, { ...sign('pc'), building: s.building }]), ['gym and pc']);
});

// ---- shape

test('12. every sign is a joined steel stand: feet on the slab, posts into the case, braces back to the roof, nothing outside its strip', () => {
  for (const s of ROOF_SIGNS) {
    const members = membersOf(s), boxes = members.map((m) => ({ m, v: BOX.map((q) => q.clone().applyMatrix4(m.matrix)) })), top = LIFT_M + s.height;
    for (const { m, v } of boxes) for (const q of v) {
      assert.ok(q.y >= -1e-9 && q.y <= top + 1e-9, s.id + ' ' + m.part + ' y ' + q.y); assert.ok(q.z <= -STAND.front && q.z >= -STAND.back, s.id + ' ' + m.part + ' z ' + q.z); assert.ok(Math.abs(q.x) <= s.width / 2 + 1e-9, s.id + ' ' + m.part);
      assert.ok(m.matrix.determinant() > 0, 'not turned inside out');
    }
    const plates = members.filter((m) => m.part === 'plate').length, posts = boxes.filter(({ m, v }) => m.part === 'tube' && Math.min(...v.map((q) => q.y)) === 0);
    assert.equal(plates, posts.length * 2); assert.ok(posts.length >= 2); for (const { v } of posts) assert.ok(Math.max(...v.map((q) => q.y)) > top - 0.2, 'posts reach up behind the case');
    const [cabinet] = boxes.filter(({ m }) => m.part === 'control'), back = Math.max(...cabinet!.v.map((q) => q.z)), mid = cabinet!.v.reduce((n, q) => n + q.x / 8, 0);
    assert.ok(posts.some(({ v }) => Math.abs(Math.min(...v.map((q) => q.z)) - back) < 1e-6 && Math.abs(v.reduce((n, q) => n + q.x / 8, 0) - mid) < 1e-6), 'the cabinet hangs on a post');
    // Whatever is there hangs together: growing from one plate through touching boxes reaches every member.
    const near = (a: Vector3[], b: Vector3[]): boolean => (['x', 'y', 'z'] as const).every((k) => Math.min(...a.map((q) => q[k])) <= Math.max(...b.map((q) => q[k])) + 0.012 && Math.min(...b.map((q) => q[k])) <= Math.max(...a.map((q) => q[k])) + 0.012);
    const seen = new Set([boxes.findIndex(({ m }) => m.part === 'case')]); for (const i of seen) boxes.forEach((b, k) => { if (near(boxes[i]!.v, b.v)) seen.add(k); }); assert.equal(seen.size, boxes.length, s.id + ' has loose parts');
  }
});

test('13. the sheet lies inside the rim before the case and looks at the street', () => {
  for (const s of ROOF_SIGNS) {
    const at = (x: number, y: number): Vector3 => new Vector3(x, y, 0).applyMatrix4(faceOf(s)), a = at(-0.5, -0.5), b = at(0.5, 0.5);
    assert.ok(Math.abs(b.x - a.x - (s.width - 2 * RIM_M)) < 1e-9 && Math.abs(b.y - a.y - (s.height - 2 * RIM_M)) < 1e-9 && Math.abs(a.y - LIFT_M - RIM_M) < 1e-9);
    assert.ok(-a.z > DEPTH.rim && -a.z < DEPTH.caseFront - 0.03, 'far enough before the case for the depth buffer');
    const n = new Vector3(0, 0, 1).transformDirection(signMatrix(s)), [x, z] = pointOf(s, 0, 1); assert.ok(Math.abs(n.x - (x - s.x)) < 1e-9 && Math.abs(n.z - (z - s.z)) < 1e-9);
  }
});

// ---- picture

/** A canvas that writes down what is written on it, and where. */
function recordCanvas(): { texts: { t: string; x: number; y: number; font: string }[]; restore(): void } {
  const texts: { t: string; x: number; y: number; font: string }[] = [];
  let font = '';
  const own: Record<string, unknown> = { fillText: (t: string, x: number, y: number) => { texts.push({ t, x, y, font }); }, measureText: (t: string) => ({ width: [...t].length * Number.parseFloat(font) * 0.9 }), createLinearGradient: () => ({ addColorStop() {} }) };
  const g = new Proxy(own, { get: (o, k: string) => o[k] ?? (() => {}), set: (_o, k, v) => { if (k === 'font') font = String(v); return true; } });
  const page = globalThis as { OffscreenCanvas?: unknown }, had = page.OffscreenCanvas;
  page.OffscreenCanvas = class { getContext(): unknown { return g; } };
  return { texts, restore() { if (had === undefined) delete page.OffscreenCanvas; else page.OffscreenCanvas = had; } };
}
test('14. one picture holds every sheet in its true shape, apart from the others, with its own words', () => {
  const rects = layoutAtlas();
  rects.forEach((r, i) => {
    const s = ROOF_SIGNS[i]!; assert.ok(Math.abs(r.w / r.h - (s.width - 2 * RIM_M) / (s.height - 2 * RIM_M)) < 1e-9, s.id + ' is stretched');
    assert.ok(r.x >= BLEED && r.y >= BLEED && r.x + r.w <= ATLAS_W - BLEED + 1 && r.y + r.h <= ATLAS_H - BLEED + 1e-6, s.id); for (const c of cellOf(r)) assert.ok(c >= 0 && c <= 1);
    rects.slice(i + 1).forEach((q) => { assert.ok(r.x + r.w + 2 * BLEED <= q.x + 1e-6 || q.x + q.w + 2 * BLEED <= r.x + 1e-6 || r.y + r.h + 2 * BLEED <= q.y + 1e-6 || q.y + q.h + 2 * BLEED <= r.y + 1e-6, s.id + ' touches another sheet'); });
    assert.ok(r.w / (s.width - 2 * RIM_M) > 100, 'at least 100 pixels for a metre');
  });
  const canvas = recordCanvas();
  try {
    const a = createAtlas(); assert.equal((a.texture as { isCanvasTexture?: boolean }).isCanvasTexture, true);
    rects.forEach((r, i) => {
      const s = ROOF_SIGNS[i]!, words = canvas.texts.filter((q) => q.x > r.x && q.x < r.x + r.w && q.y > r.y && q.y < r.y + r.h).map((q) => q.t);
      assert.deepEqual(words, s.upright ? [s.top, s.sub, ...s.big] : [s.big, s.sub], s.id);
    });
    assert.ok(canvas.texts.every((q) => Number.parseFloat(q.font) >= 18), 'nothing is too small to read'); a.dispose();
  } finally { canvas.restore(); }
  const plain = createAtlas(); assert.equal((plain.texture as { isDataTexture?: boolean }).isDataTexture, true, 'without a canvas a plain colour stands in'); plain.dispose();
});

test('15. writing and ground differ clearly on all five looks', () => {
  const bright = (hex: string): number => { const c = [1, 3, 5].map((i) => { const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!; };
  const ratio = (a: string, b: string): number => { const [x, y] = [bright(a), bright(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  for (const [name, l] of Object.entries(LOOKS)) { assert.ok(ratio(l.ink, l.ground) > 3.5, name + ' ' + ratio(l.ink, l.ground).toFixed(2)); assert.ok(ratio(l.accent, l.ground) > 2.7, name + ' accent ' + ratio(l.accent, l.ground).toFixed(2)); }
});

test('16. the picture is drawn once more when the sign fonts arrive, and never after dispose()', () => {
  const canvas = recordCanvas(), page = globalThis as { document?: unknown }, had = page.document, heard = new Set<() => void>(), faces: { status: string; family: string }[] = [], ring = (): void => { for (const f of [...heard]) f(); };
  page.document = { fonts: { [Symbol.iterator]: () => faces[Symbol.iterator](), addEventListener: (_k: string, f: () => void) => heard.add(f), removeEventListener: (_k: string, f: () => void) => heard.delete(f) } };
  try {
    const a = createAtlas(), once = canvas.texts.length, version = a.texture.version; assert.ok(once > 40);
    faces.push({ status: 'loaded', family: 'anam-sign-black' }, { status: 'loading', family: 'anam-sign-square' }); ring(); assert.equal(canvas.texts.length, once, 'one font is not enough');
    faces.push({ status: 'loaded', family: '"anam-sign-square"' }, { status: 'loaded', family: 'anam-sign-gothic' }); ring(); ring();
    assert.deepEqual([canvas.texts.length, a.texture.version > version, heard.size], [once * 2, true, 0]); a.dispose();
    const ready = createAtlas(); assert.equal(heard.size, 0, 'nothing to wait for'); ready.dispose();
    faces.length = 0; const b = createAtlas(), then = canvas.texts.length; assert.equal(heard.size, 1); const late = [...heard]; b.dispose(); assert.equal(heard.size, 0);
    assert.equal(canvas.texts.length, then); assert.equal(late.length, 1);
  } finally { canvas.restore(); if (had === undefined) delete page.document; else page.document = had; }
});

// ---- the module in the game

test('17. a module of its own: init() may run twice, one group at the origin, nothing else touched', async () => {
  const v = view(), mod = createModule(v.services) as AnamRooftopSignsModule; assert.deepEqual([mod.name, MODULE_NAME, mod.system], ['anam_rooftop_signs', 'anam_rooftop_signs', null]);
  await Promise.all([mod.init(), mod.init()]); await mod.init(); assert.equal(v.scene.children.length, 1);
  const root = v.scene.children[0]!; assert.deepEqual([root.name, root.position.lengthSq(), root.children.length], [MODULE_NAME, 0, 2]);
  for (let i = 0; i < 5; i++) { mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); } mod.reset!(1);
  assert.deepEqual(v.touched, [], 'no physics, events, input or places'); assert.equal(mod.tick, undefined); mod.dispose();
  // Shut down while the fonts were on their way.
  const w = view(), early = createAnamRooftopSigns(w.services), going = early.init(); early.dispose(); await going; assert.deepEqual([early.system, w.scene.children.length], [null, 0]);
});

test('18. two draw calls, no light, no collider, no shadow casting, few triangles', async () => {
  const { mod } = await shown(), q = mod.system!.stats(); assert.deepEqual([q.drawCalls, q.pointLightCount, q.colliderCount, q.signs, MAX_DRAW_CALLS], [2, 0, 0, 16, 2]); assert.ok(q.drawCalls <= 3 && q.triangles < 8000, q.triangles + ' triangles');
  for (const m of mod.system!.meshes) { assert.deepEqual([m.castShadow, m.receiveShadow, m.isInstancedMesh], [false, true, true]); assert.equal((m.material as Material).transparent, false); } mod.dispose();
});

test('19. no mesh needs more than eight vertex buffers, the most that WebGPU guarantees, motion included', async () => {
  const { mod } = await shown();
  for (const m of mod.system!.meshes) {
    // Counted at the worst: each column of the matrix in a buffer of its own. Then the shared ones: matrices of this frame and of the last.
    const own = new Set(Object.values(m.geometry.attributes)).size + (m.instanceColor ? 1 : 0); assert.ok(own + 4 <= 8, m.name + ' needs ' + (own + 4)); assert.ok(own + 2 <= 8, m.name + ' with motion');
  }
  mod.dispose();
});

test('20. what is drawn is what was planned: every instance on its roof, colours and cells in step', async () => {
  const { v, mod } = await shown(); v.camera.position.x = Number.NaN; mod.reset!(1); const [frames, faces] = mod.system!.meshes as unknown as readonly [InstancedMesh, InstancedMesh]; assert.equal(faces.count, 16); let at = 0; const cells = layoutAtlas().map(cellOf);
  ROOF_SIGNS.forEach((s, i) => {
    const place = signMatrix(s), members = membersOf(s), cell = faces.geometry.getAttribute('aCell');
    for (const m of members) { const want = place.clone().multiply(m.matrix).elements; for (let k = 0; k < 16; k++) assert.ok(Math.abs(frames.instanceMatrix.array[at * 16 + k]! - want[k]!) < 1e-3); at++; }
    const face = place.clone().multiply(faceOf(s)).elements; for (let k = 0; k < 16; k++) assert.ok(Math.abs(faces.instanceMatrix.array[i * 16 + k]! - face[k]!) < 1e-3);
    [cell.getX(i), cell.getY(i), cell.getZ(i), cell.getW(i)].forEach((c, k) => { assert.ok(Math.abs(c - cells[i]![k]!) < 1e-6); });
  });
  assert.equal(frames.count, at); mod.dispose();
});

test('21. dark by day, on from 0.30, full from 0.60, and only the sheets shine', async () => {
  const { v, mod } = await shown(), at = (night: number | undefined): number => { v.environment.night = night; mod.frame!.animate!(FRAME); return mod.system!.stats().glow; };
  assert.deepEqual([GLOW_FROM, GLOW_FULL], [0.3, 0.6]); assert.deepEqual([at(0), at(0.2), at(0.3), at(Number.NaN), at(undefined), at(-3)], [0, 0, 0, 0, 0, 0]); assert.deepEqual([at(0.6), at(0.8), at(1), at(9)], [1, 1, 1, 1]); assert.ok(Math.abs(at(0.45) - 0.5) < 1e-9);
  let last = 0; for (let n = 0; n <= 1; n += 0.005) { const g = glowOf(n); assert.ok(g >= last && g - last < 0.03, 'no jump at ' + n); last = g; }
  const { frameMaterial, faceMaterial, glowUniform } = mod.system!, reads = (node: unknown, value: unknown): boolean => { let found = false; (node as { traverse(f: (n: unknown) => void): void }).traverse((n) => { if (n === value) found = true; }); return found; };
  assert.ok(reads(faceMaterial.emissiveNode, glowUniform)); assert.ok(!reads(faceMaterial.colorNode, glowUniform)); assert.equal(frameMaterial.emissiveNode, null); assert.equal(frameMaterial.emissive.getHex(), 0); mod.dispose();
});

test('22. nothing beyond 220 m on the ground is drawn, everything within is, whatever the height', async () => {
  const { v, mod } = await shown(); assert.equal(CULL_DISTANCE_M, 220);
  const look = (x: number, y: number, z: number): string[] => { v.camera.position.set(x, y, z); mod.frame!.stream!(FRAME); return mod.system!.visibleSigns.map((s) => s.id); };
  for (const [x, z] of [[-377, 600], [-410, 400], [-216, -124], [-100, 150], [-330, 215], [0, 0]] as const) for (const y of [2, 400]) assert.deepEqual(look(x, y, z), ROOF_SIGNS.filter((s) => Math.hypot(s.x - x, s.z - z) <= 220).map((s) => s.id));
  for (const s of ROOF_SIGNS) { assert.ok(look(s.x + 219.9, 5, s.z).includes(s.id), s.id); assert.ok(!look(s.x + 220.1, 5, s.z).includes(s.id), s.id); }
  assert.deepEqual(look(2000, 5, 2000), []); assert.deepEqual([mod.system!.stats().visibleDrawCalls, mod.system!.stats().visibleTriangles], [0, 0]);
  const some = look(-410, 30, 400); assert.ok(some.length >= 4); assert.deepEqual(look(Number.NaN, 5, 0), some, 'a broken camera keeps the picture');
  // The bounds hold every corner that is drawn, so that nothing disappears at the edge of the picture.
  const [frames] = mod.system!.meshes; for (const s of mod.system!.visibleSigns) for (const p of pointsOf(s)) assert.ok(frames!.boundingSphere!.containsPoint(p) && frames!.boundingBox!.containsPoint(p), s.id); mod.dispose();
});

test('23. a frame allocates nothing, also while signs come and go', async () => {
  const { v, mod } = await shown(), { stream, animate } = mod.frame!;
  const run = (n: number): number => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) { if (i % 500 === 0) { v.camera.position.x = i % 1000 ? -400 : -150; v.environment.night = i % 1000 ? 0.4 : 0.5; } stream!(FRAME); animate!(FRAME); } return process.memoryUsage().heapUsed - from; };
  run(100_000);
  // Short runs, so that the collector does not hide what was made. The middle one is safe from a run in which it did come by.
  const grown = Array.from({ length: 15 }, () => run(10_000)).sort((a, b) => a - b)[7]!;
  // The smallest object takes 16 bytes, which would come to 160 kB.
  assert.ok(grown < 100_000, grown + ' bytes'); mod.dispose();
});

test('24. buffers are written only when the set of near signs changes', async () => {
  const { v, mod } = await shown(), versions = (): number[] => mod.system!.meshes.map((m) => m.instanceMatrix.version), before = versions();
  for (let i = 0; i < 50; i++) { v.camera.position.x += 0.01; mod.frame!.stream!(FRAME); } assert.deepEqual(versions(), before); v.camera.position.set(0, 5, 100); mod.frame!.stream!(FRAME); assert.ok(versions().every((n, i) => n === before[i]! + 1)); mod.dispose();
});

test('25. dispose() frees every geometry, material and picture once, may run twice, and the module can start again', async () => {
  const { v, mod } = await shown(), system = mod.system!, things = new Set<BufferGeometry | Material | Texture | InstancedMesh>([system.atlas.texture]); for (const m of system.meshes) for (const t of [m, m.geometry, m.material as Material]) things.add(t); assert.equal(things.size, 7);
  const freed = new Map<unknown, number>(); for (const t of things) (t as unknown as { addEventListener(k: string, f: () => void): void }).addEventListener('dispose', () => { freed.set(t, (freed.get(t) ?? 0) + 1); });
  mod.dispose(); mod.dispose(); system.dispose(); assert.equal(freed.size, 7); assert.ok([...freed.values()].every((n) => n === 1)); assert.deepEqual([v.scene.children.length, mod.system, system.isDisposed], [0, null, true]);
  mod.frame!.stream!(FRAME); mod.frame!.animate!(FRAME); mod.reset!(1); system.updateCulling(); system.updateGlow(); system.reset(); assert.deepEqual([system.stats().drawCalls, system.stats().visibleSigns], [0, 0]);
  await mod.init(); assert.equal(v.scene.children.length, 1); mod.dispose(); assert.equal(v.scene.children.length, 0);
  assert.throws(() => new RooftopSignsSystem(v.services, Array.from({ length: 32 }, () => ROOF_SIGNS[0]!)), /31/);
});

test('26. the source makes everything itself: no files, clock, chance, lights, colliders or screen', () => {
  const dir = 'src/places/anam_rooftop_signs/', files = readdirSync(new URL(dir, ROOT)).sort(); assert.deepEqual(files, ['craft.ts', 'index.ts', 'module.ts', 'sign.ts', 'sites.ts', 'system.ts']);
  for (const f of files) assert.doesNotMatch(text(dir + f), /\.(glb|gltf|png|jpe?g|webp|ktx2|hdr)\b|https?:|fetch\(|PointLight\(|SpotLight\(|Math\.random|Date\.now|addStatic|addSensor|\.physics\b|\.hud\b|castShadow = true/, f);
});

// ---- wiring

test('27. the wiring adds one import and one entry right behind skylineCraft, and the name to both lists of the warm-up, and nothing else', () => {
  const name = 'patches/w26_anam_rooftop_signs_wiring.patch', line = "import { createModule as anamRooftopSigns } from '../places/anam_rooftop_signs/module.ts';", files = ['src/app/modules.ts', 'src/render/detail_warmup.ts'], lines = text(name).split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), files.map((f) => '+++ b/' + f));
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual([plus.length, minus.length, plus[0], plus[2]], [4, 2, line, "  ['anam_rooftop_signs', always],"]);
  assert.equal(plus[1], minus[0]!.replace('skylineCraft, ', 'skylineCraft, anamRooftopSigns, ')); assert.equal(plus[3], minus[1] + " 'anam_rooftop_signs',");
  const wired = (modules: string, warmup: string): void => {
    assert.ok(modules.includes(line)); assert.match(modules, /skylineCraft, anamRooftopSigns,/); assert.ok(warmup.includes("['anam_rooftop_signs', always]")); assert.match(warmup.slice(warmup.indexOf('REVEALED_TOGETHER: ')).split(']);')[0]!, /'anam_rooftop_signs'/);
  };
  const now = files.map(text) as [string, string]; if (now[0].includes('anamRooftopSigns')) { wired(...now); return; }
  // The patch goes onto the files as they are now.
  const dir = mkdtempSync(join(tmpdir(), 'w26-rooftop-'));
  try {
    files.forEach((f, i) => { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), now[i]!); });
    execFileSync('git', ['apply', fileURLToPath(new URL(name, ROOT))], { cwd: dir, env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } }); wired(...(files.map((f) => readFileSync(join(dir, f), 'utf8')) as [string, string]));
  } finally { rmSync(dir, { recursive: true }); }
});

test('28. the group fits the warm-up of details, once the parent names it there', () => {
  if (!text('src/render/detail_warmup.ts').includes("'" + MODULE_NAME + "'")) return;
  const q = new Group(); q.name = MODULE_NAME; assert.ok(isDeferredDetailRoot(q));
});
