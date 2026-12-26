/**
 * 'anam_signage_craft' on the real map: every sign and board against public/data/world.json and the other modules, day and night, the budget
 * (at most 4 draw calls, no lights, no shadows, no colliders, 130 m), disposal and the wiring patch. Distances are measured on the raw file.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { InstancedMesh, MeshStandardNodeMaterial } from 'three/webgpu';
import type { AssetPort } from '../../src/contracts/assets.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { PLACE_BUILDING_IDS } from '../../src/contracts/place.ts';
import type { BuildingId, WorldQuery } from '../../src/contracts/world.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import * as front from '../../src/places/anam_front_district/sites.ts';
import * as beophu from '../../src/places/beophu_district/sites.ts';
import * as life from '../../src/places/chamsari_life/sites.ts';
import { OGEORI_CHAMSARI_BOX, pointInOgeoriChamsariBox } from '../../src/places/landmark_craft/clearance.ts';
import { catenaryDip, sampleSpanGroundRange, STRING_LIGHT_SPANS } from '../../src/places/night_campus/sites.ts';
import { BEOPHU_SITES, EXTENTS } from '../../src/places/science_beophu_craft/sites.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';
import {
  AnamSignageSystem, ATLAS_HEIGHT, ATLAS_WIDTH, BLADE, BLADE_GLOW, BLADE_HALF, BLADE_REACH, bladeBottom, bladeCell, bladeFootprint, BLADES, bladeTop, BOARD, BOARD_ROAD_GAP, BOARD_SPOT_GAP, BOARD_WALL_GAP,
  boardFootprint, BOARDS, createAnamSignageCraft, createModule, CULL_DISTANCE, drawAtlas, GLOW_FROM, GLOW_FULL, glowOf, KERB_HEIGHT, LOOKS, MAX_DRAW_CALLS, MIN_CLEARANCE, MODULE_NAME, posterCell, ROOF_MARGIN, THEMES, toWorld,
} from '../../src/places/anam_signage_craft/index.ts';
import type { Pen, Theme } from '../../src/places/anam_signage_craft/index.ts';

const ROOT = new URL('../../', import.meta.url);
type P2 = readonly [number, number];
let real: { world: WorldQuery; file: WorldFile } | null = null;
function map(): { world: WorldQuery; file: WorldFile } {
  if (real) return real;
  const file = new URL('public/data/world.json', ROOT), nav = new URL('public/data/nav.bin', ROOT);
  assert.ok(existsSync(file) && existsSync(nav), 'anam_signage_craft is tested on the real map: put world.json and nav.bin into public/data');
  const b = readFileSync(nav), json = JSON.parse(readFileSync(file, 'utf8')) as WorldFile;
  return (real = { file: json, world: createWorld(json, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer) });
}
const world = (): WorldQuery => map().world;

const toSegment = (x: number, z: number, [ax, az]: P2, [bx, bz]: P2): number => {
  const dx = bx - ax, dz = bz - az, q = dx * dx + dz * dz, t = q ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / q)) : 0;
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
};
const toRing = (x: number, z: number, ring: readonly (readonly number[])[]): number => Math.min(...ring.map((p, i) => toSegment(x, z, p as unknown as P2, ring[(i + 1) % ring.length] as unknown as P2)));
const inRing = (x: number, z: number, ring: readonly (readonly number[])[]): boolean => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[j]!, [bx, bz] = ring[i]!; if (az! > z !== bz! > z && x < ((bx! - ax!) * (z - az!)) / (bz! - az!) + ax!) c = !c; }
  return c;
};
/** Metres to the edge of the nearest road with drive = true, negative on it. */
const driveEdge = (x: number, z: number): number => { let d = Infinity; for (const r of map().file.roads) if (r.drive) for (let i = 1; i < r.pts.length; i++) d = Math.min(d, toSegment(x, z, r.pts[i - 1]! as P2, r.pts[i]! as P2) - r.width / 2); return d; };
/** Metres to the nearest house, -1 inside of one. */
const houseGap = (x: number, z: number, except = ''): number => { let d = Infinity; for (const b of map().file.buildings) if (b.id !== except) { if (inRing(x, z, b.ring)) return -1; d = Math.min(d, toRing(x, z, b.ring)); } return d; };
/** Distance between a point and a box lying in the frame of a stand. */
const toBox = (x: number, z: number, q: { x: number; z: number; turn: number }, x0: number, x1: number, z0: number, z1: number): number => {
  const s = Math.sin(q.turn), c = Math.cos(q.turn), dx = x - q.x, dz = z - q.z, u = dx * c - dz * s, w = dx * s + dz * c;
  return Math.hypot(Math.max(x0 - u, 0, u - x1), Math.max(z0 - w, 0, w - z1));
};
/** The area of the box on the ground, filled with points every few centimetres. */
const filled = (q: { x: number; z: number; yaw: number }, hu: number, w0: number, w1: number): P2[] => [0, 0.2, 0.4, 0.6, 0.8, 1].flatMap((a) => [-1, -0.5, 0, 0.5, 1].map((b) => toWorld(q, b * hu, w0 + (w1 - w0) * a)));

interface Env { night: number }
interface Stage { system: AnamSignageSystem; s: Services; env: Env; touched: string[] }
function services(): Omit<Stage, 'system'> {
  const touched: string[] = [], env: Env = { night: 0 }, physics = new Proxy({}, { get: (_, k) => () => { touched.push(String(k)); } });
  return { s: { world: world(), scene: new Scene(), camera: new PerspectiveCamera(), environment: env, physics } as unknown as Services, env, touched };
}
const stage = (): Stage => { const q = services(); return { ...q, system: new AnamSignageSystem(q.s) }; };
const lookAt = (t: Stage, x: number, z: number, y = 40): void => { t.s.camera.position.set(x, y, z); t.system.frame(); };
const LAYERS = ['blade_frames', 'blade_faces', 'board_bodies', 'board_posters'] as const;
const layer = (t: Stage, name: (typeof LAYERS)[number]): InstancedMesh => { const m = t.system.root.children.find((o) => o.name === MODULE_NAME + '.' + name); assert.ok(m, name); return m as InstancedMesh; };
const glowNow = (t: Stage): number => (layer(t, 'blade_faces').material as MeshStandardNodeMaterial).emissiveIntensity;
const STREET: P2 = [-413.5, 330];

test('1. between 28 and 40 hanging signs and 12 to 16 boards, in all four shopping streets', () => {
  assert.ok(BLADES.length >= 28 && BLADES.length <= 40, BLADES.length + ' signs'); assert.ok(BOARDS.length >= 12 && BOARDS.length <= 16, BOARDS.length + ' boards');
  for (const d of ['chamsari', 'ogeori', 'godae_front', 'beophu'] as const) { assert.ok(BLADES.filter((q) => q.district === d).length >= 4, d); assert.ok(BOARDS.some((q) => q.district === d), d); }
  const ids = [...BLADES, ...BOARDS].map((q) => q.id); assert.equal(new Set(ids).size, ids.length);
});

test('2. every sign and board belongs to a shop of world.json in the same, city-owned building', () => {
  const shops = /restaurant|cafe|coffee|tea|bar|pharmacy|karaoke/;
  for (const q of [...BLADES, ...BOARDS]) {
    const poi = map().file.pois.find((p) => p.id === q.poi); assert.ok(poi, q.id + ' has no place on the map');
    assert.equal(poi.building, q.building, q.id); assert.match(poi.kind, shops, q.id); assert.ok(!(PLACE_BUILDING_IDS as readonly string[]).includes(q.building), q.id + ' hangs on a house of another module');
    assert.equal(world().building(q.building as BuildingId)?.owner, 'city'); assert.ok(Math.hypot(poi.p[0]! - q.x, poi.p[1]! - q.z) < 18, q.id + ' is far from its shop');
  }
});

test('3. names are only written where the map allows them on a sign', () => {
  const plain = (t: string): string => t.replace(/\s/g, '');
  for (const q of BLADES) {
    const poi = map().file.pois.find((p) => p.id === q.poi)!, name = q.lines.join('');
    if (poi.sign) assert.ok(plain(poi.name).includes(name), q.id + ' says ' + name + ' for ' + poi.name); else assert.ok(['약국', '노래방'].includes(name), q.id + ' shows the name of ' + poi.name);
  }
});

test('4. every hanging sign starts on a wall of its building and looks away from it', () => {
  for (const q of BLADES) {
    const ring = map().file.buildings.find((b) => b.id === q.building)!.ring; assert.ok(toRing(q.x, q.z, ring) < 0.03, q.id + ' floats before the wall');
    const [ix, iz] = toWorld(q, 0, -0.15), [ox, oz] = toWorld(q, 0, 0.15); assert.ok(inRing(ix, iz, ring) && !inRing(ox, oz, ring), q.id + ' looks into the house');
    const wall = ring.map((p, i) => [p, ring[(i + 1) % ring.length]!] as const).filter(([a, b]) => toSegment(q.x, q.z, a as P2, b as P2) < 0.03);
    assert.ok(wall.some(([a, b]) => { const l = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!); return Math.abs(((b[0]! - a[0]!) * Math.sin(q.yaw) + (b[1]! - a[1]!) * Math.cos(q.yaw)) / l) < 0.01; }), q.id + ' is not square to the wall');
  }
});

test('5. the underside hangs at least 3.4 m above the ground, above raised pavements as well', () => {
  for (const q of BLADES) { const y = bladeBottom(world(), q); for (const [x, z] of filled(q, 0.35, 0, BLADE_REACH + 0.25)) assert.ok(y - (world().ground(x, z)!.y + KERB_HEIGHT) >= MIN_CLEARANCE, q.id + ' hangs at ' + (y - world().ground(x, z)!.y).toFixed(2) + ' m'); }
});

test('6. no sign rises above the roof of its house', () => {
  for (const q of BLADES) { const b = map().file.buildings.find((o) => o.id === q.building)!; assert.ok(bladeTop(world(), q) <= b.roofY - ROOF_MARGIN, q.id); assert.ok(bladeTop(world(), q) - bladeBottom(world(), q) === BLADE.height || Math.abs(bladeTop(world(), q) - bladeBottom(world(), q) - BLADE.height) < 1e-9); }
});

test('7. no hanging sign reaches over a carriageway', () => {
  for (const q of BLADES) for (const [x, z] of filled(q, BLADE_HALF, 0, BLADE_REACH)) assert.ok(driveEdge(x, z) >= 0.25, q.id + ' is ' + driveEdge(x, z).toFixed(2) + ' m from the road');
});

test('8. no hanging sign is buried in its own house or touches a neighbour', () => {
  for (const q of BLADES) for (const [x, z] of filled(q, BLADE_HALF, 0.08, BLADE_REACH)) { assert.ok(houseGap(x, z) > 0.03, q.id + ' is buried'); assert.ok(houseGap(x, z, q.building) >= 1, q.id + ' touches the next house'); }
});

test('9. nothing hangs or stands over an opening of the terrain, and all of it is within the map', () => {
  for (const q of BLADES) for (const [x, z] of bladeFootprint(q)) for (const h of map().file.holes) assert.ok(!inRing(x, z, h.ring) && toRing(x, z, h.ring) > 0.35, q.id + ' over ' + h.id);
  for (const q of BOARDS) for (const [x, z] of boardFootprint(q)) for (const h of map().file.holes) assert.ok(!inRing(x, z, h.ring) && toRing(x, z, h.ring) > 0.9, q.id + ' over ' + h.id);
  const b = world().bounds; for (const q of [...BLADES, ...BOARDS]) assert.ok(q.x > b.minX && q.x < b.maxX && q.z > b.minZ && q.z < b.maxZ);
});

test('10. the way from 안암오거리 into 참살이길 stays free', () => {
  const { minX, maxX, minZ, maxZ } = OGEORI_CHAMSARI_BOX;
  for (const [id, points] of [...BLADES.map((q) => [q.id, filled(q, BLADE_HALF, 0, BLADE_REACH)] as const), ...BOARDS.map((q) => [q.id, boardFootprint(q)] as const)]) for (const [x, z] of points) {
    assert.equal(pointInOgeoriChamsariBox(x, z), false, id); assert.ok(x < minX - 0.5 || x > maxX + 0.5 || z < minZ - 0.5 || z > maxZ + 0.5, id + ' stands at the edge of the entrance');
  }
});

test('11. no hanging sign touches the fairy lights of night_campus', () => {
  for (const sp of STRING_LIGHT_SPANS) {
    const top = sampleSpanGroundRange(world(), sp.ax, sp.az, sp.bx, sp.bz).maxGroundY + sp.anchorClearance;
    for (let i = 0; i <= 200; i++) {
      const u = i / 200, x = sp.ax + (sp.bx - sp.ax) * u, z = sp.az + (sp.bz - sp.az) * u, y = top - sp.sag * catenaryDip(u);
      for (const q of BLADES) { const y0 = bladeBottom(world(), q), flat = toBox(x, z, { x: q.x, z: q.z, turn: q.yaw }, -BLADE_HALF, BLADE_HALF, 0, BLADE_REACH), high = Math.max(y0 - y, 0, y - y0 - BLADE.height); assert.ok(Math.hypot(flat, high) > 0.4, q.id + ' touches ' + sp.id); }
    }
  }
});

test('12. hanging signs keep clear of the wall signs, awnings and lamps of the other districts', () => {
  for (const q of BLADES) {
    const y0 = bladeBottom(world(), q), y1 = y0 + BLADE.height;
    for (const [x, z] of filled(q, BLADE_HALF, 0.05, BLADE_REACH)) {
      for (const s of front.STANDS) { const k = front.KINDS[s.model], y = (world().ground(s.x, s.z)?.y ?? 0) + s.lift; if (Math.hypot(s.x - x, s.z - z) < 8 && y + k.max[1] > y0 && y + k.min[1] < y1) assert.ok(toBox(x, z, s, k.min[0], k.max[0], k.min[2], k.max[2]) > 0.1, q.id + ' touches ' + s.id); }
      for (const s of beophu.STANDS) { if (Math.hypot(s.x - x, s.z - z) > 9) continue; const [a, b, c, d, tall] = beophu.boxOf(s), [gx, gz] = beophu.toGame(s, 0, 0.6), y = s.up === undefined ? world().ground(s.x, s.z)!.y + s.lift : world().ground(gx, gz)!.y + s.up; if (y + tall > y0 && y - 0.2 < y1) assert.ok(toBox(x, z, s, a, b, c, d) > 0.1, q.id + ' touches ' + s.id); }
      for (const s of BEOPHU_SITES) { const e = EXTENTS[s.kind]; if (s.y! + e.height * s.scaleY > y0 - 0.1 && s.y! < y1 + 0.1) assert.ok(toBox(x, z, { x: s.x, z: s.z, turn: s.yaw }, -e.halfW * s.scaleX, e.halfW * s.scaleX, -e.back, e.front) > 0.15, q.id + ' touches ' + s.id + ' of science_beophu_craft'); }
    }
  }
  BLADES.forEach((a, i) => { for (const b of BLADES.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 3, a.id + ' and ' + b.id); });
});

test('13. boards stand at least 1 m from every carriageway', () => {
  for (const q of BOARDS) for (const [x, z] of boardFootprint(q)) assert.ok(driveEdge(x, z) >= BOARD_ROAD_GAP, q.id + ' is ' + driveEdge(x, z).toFixed(2) + ' m from the road');
});

test('14. boards stand 0.4 to 1.2 m from the wall of their own shop', () => {
  for (const q of BOARDS) { const ring = map().file.buildings.find((b) => b.id === q.building)!.ring; for (const [x, z] of boardFootprint(q)) { const d = houseGap(x, z); assert.ok(d >= BOARD_WALL_GAP[0] && d <= BOARD_WALL_GAP[1], q.id + ' is ' + d.toFixed(2) + ' m from the wall'); } assert.ok(toRing(q.x, q.z, ring) <= BOARD_WALL_GAP[1], q.id + ' stands at the house next door'); }
});

test('15. boards keep 1.8 m from every spot where the player presses E', () => {
  const spots = allInteractionPoints(); assert.ok(spots.length > 50);
  for (const q of BOARDS) for (const [x, z] of boardFootprint(q)) for (const s of spots) assert.ok(Math.hypot(s.at[0] - x, s.at[1] - z) >= BOARD_SPOT_GAP, q.id + ' crowds ' + s.id);
});

test('16. boards keep 1.8 m from the stalls and tables of chamsari_life and anam_front_district', () => {
  let near = Infinity;
  for (const q of BOARDS) for (const [x, z] of boardFootprint(q)) {
    for (const s of life.STANDS) { const [hx, hz] = life.sizeOf(s.model), d = toBox(x, z, s, -hx, hx, -hz, hz); near = Math.min(near, d); assert.ok(d >= BOARD_SPOT_GAP, q.id + ' is ' + d.toFixed(2) + ' m from ' + s.id); }
    for (const s of front.STANDS) { const k = front.KINDS[s.model]; if (k.mount !== 'ground') continue; const d = toBox(x, z, s, k.min[0], k.max[0], k.min[2], k.max[2]); near = Math.min(near, d); assert.ok(d >= BOARD_SPOT_GAP, q.id + ' is ' + d.toFixed(2) + ' m from ' + s.id); }
    for (const s of beophu.STANDS) if (s.up === undefined) { const [a, b, c, e] = beophu.boxOf(s); assert.ok(toBox(x, z, s, a, b, c, e) >= BOARD_SPOT_GAP, q.id + ' crowds ' + s.id); }
  }
  assert.ok(near < 60, 'the stands were really compared');
});

test('17. boards stand on firm, level pavement and at least 1.2 m stays free beside them', () => {
  for (const q of BOARDS) {
    for (const [x, z] of boardFootprint(q)) { const g = world().ground(x, z)!; assert.ok(!['water', 'stairs', 'grass', 'indoor'].includes(g.surface), q.id + ' on ' + g.surface); assert.ok(g.normal.y >= 0.985, q.id + ' on a slope'); }
    assert.ok(q.lift >= 0 && q.lift <= KERB_HEIGHT + 0.01, q.id);
    const ring = map().file.buildings.find((b) => b.id === q.building)!.ring, [ax, az] = toWorld(q, 1, 0), way = toRing(ax, az, ring) > toRing(q.x, q.z, ring) ? 1 : -1;
    for (let w = BOARD.halfWidth + 0.1; w <= BOARD.halfWidth + 1.2; w += 0.1) { const [x, z] = toWorld(q, way * w, 0); assert.ok(houseGap(x, z) > 0.1, q.id + ' blocks the way'); }
  }
  BOARDS.forEach((a, i) => { for (const b of BOARDS.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 4, a.id + ' and ' + b.id); });
});

test('18. drawn corners agree with the checked footprints and heights', () => {
  const t = stage(), m = new Matrix4(), v = new Vector3(), seen = new Set<string>();
  for (const [ex, ez] of [STREET, [-430, 230], [-420, 500], [-400, 640], [130, 0], [110, -500]] as const) for (const name of LAYERS) {
    lookAt(t, ex, ez); const near = (list: readonly { x: number; z: number }[], r: number): number[] => list.flatMap((q, i) => (Math.hypot(q.x - ex, q.z - ez) + r <= CULL_DISTANCE ? [i] : []));
    const mesh = layer(t, name), p = mesh.geometry.getAttribute('position'), blade = name.startsWith('blade'), shown = blade ? near(BLADES, BLADE_REACH) : near(BOARDS, BOARD.halfWidth); assert.equal(mesh.count, shown.length);
    shown.forEach((site, n) => {
      mesh.getMatrixAt(n, m); seen.add((blade ? BLADES : BOARDS)[site]!.id);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m);
        if (blade) { const q = BLADES[site]!, y0 = bladeBottom(world(), q); assert.ok(v.y >= y0 - 1e-3 && v.y <= y0 + BLADE.height + 1e-3, q.id); assert.ok(toBox(v.x, v.z, { x: q.x, z: q.z, turn: q.yaw }, -BLADE_HALF, BLADE_HALF, -0.08, BLADE_REACH) < 1e-3, q.id); }
        else { const q = BOARDS[site]!, y = world().ground(q.x, q.z)!.y + q.lift; assert.ok(toBox(v.x, v.z, { x: q.x, z: q.z, turn: q.yaw }, -BOARD.halfWidth, BOARD.halfWidth, -BOARD.halfDepth, BOARD.halfDepth) < 0.09, q.id); assert.ok(v.y > y - 0.08 && v.y < y + BOARD.height + 0.06, q.id); }
      }
    });
  }
  assert.equal(seen.size, BLADES.length + BOARDS.length, 'every sign and board was drawn once'); t.system.dispose();
});

test('19. printed by day, lit at night, and a smooth change in between', () => {
  const t = stage(); lookAt(t, ...STREET);
  for (const night of [0, 0.1, GLOW_FROM]) { t.env.night = night; t.system.frame(); assert.equal(glowNow(t), 0, 'no light at night = ' + night); }
  let last = 0; for (let night = 0.21; night <= 1; night += 0.01) { t.env.night = night; t.system.frame(); const g = glowNow(t); assert.ok(g > 0 && g >= last && g - last < BLADE_GLOW * 0.05, 'jump at ' + night.toFixed(2)); last = g; }
  assert.equal(last, BLADE_GLOW); assert.equal(glowOf(GLOW_FULL), 1); assert.equal(glowOf(Number.NaN), 0); assert.equal(glowOf(9), 1);
  const posters = layer(t, 'board_posters').material as MeshStandardNodeMaterial; assert.ok(posters.emissiveIntensity > 0 && posters.emissiveIntensity < BLADE_GLOW / 3, 'paper is no lamp');
  for (const name of ['blade_faces', 'board_posters'] as const) { const m = layer(t, name).material as MeshStandardNodeMaterial; assert.ok(m.emissiveNode && m.colorNode); assert.equal(m.emissive.getHex(), 0xffffff); }
  t.env.night = 0; t.system.frame(); assert.equal(glowNow(t), 0, 'off again in the morning'); t.system.dispose();
});

test('20. at most four instanced draw calls, no light, no shadow, no collider', () => {
  const t = stage(); let most = 0; assert.equal(MAX_DRAW_CALLS, 4);
  for (const q of [...BLADES, ...BOARDS]) { lookAt(t, q.x, q.z); most = Math.max(most, t.system.stats().drawCalls); } assert.equal(most, 4);
  let meshes = 0; t.system.root.traverse((o) => { assert.notEqual((o as { isLight?: boolean }).isLight, true); if ((o as { isMesh?: boolean }).isMesh) { meshes++; assert.equal((o as InstancedMesh).isInstancedMesh, true); assert.equal(o.castShadow, false); assert.equal(Array.isArray((o as InstancedMesh).material), false); } });
  assert.equal(meshes, 4); const { pointLights, colliders } = t.system.stats(); assert.equal(pointLights, 0); assert.equal(colliders, 0); assert.deepEqual(t.touched, [], 'physics was never called');
  let triangles = 0; for (const n of LAYERS) { const g = layer(t, n).geometry; triangles += ((g.index?.count ?? g.getAttribute('position').count) / 3) * (n.startsWith('blade') ? BLADES.length : BOARDS.length); } assert.ok(triangles < 25000, triangles + ' triangles');
  t.system.dispose();
});

test('21. nothing is drawn beyond 130 m, height does not count', () => {
  const t = stage(), m = new Matrix4(); assert.equal(CULL_DISTANCE, 130);
  for (const [x, z] of [STREET, [-420, 620], [130, 10], [140, -480]] as const) {
    lookAt(t, x, z); let n = 0;
    for (const name of LAYERS) { const mesh = layer(t, name); n += mesh.count; assert.equal(mesh.visible, mesh.count > 0); for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); assert.ok(Math.hypot(m.elements[12]! - x, m.elements[14]! - z) <= 130); } }
    assert.ok(n > 0 && n < 2 * (BLADES.length + BOARDS.length)); assert.equal(t.system.stats().instances, n);
  }
  const q = BLADES.find((b) => b.id === 'blade.samtong')!, others = BLADES.filter((b) => b !== q); const has = (): boolean => { const mesh = layer(t, 'blade_frames'); for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); if (Math.hypot(m.elements[12]! - q.x, m.elements[14]! - q.z) < 0.01) return true; } return false; };
  assert.ok(others.length); lookAt(t, q.x + CULL_DISTANCE - BLADE_REACH - 0.1, q.z, 900); assert.ok(has()); lookAt(t, q.x + CULL_DISTANCE + 0.1, q.z, 900); assert.ok(!has());
  lookAt(t, 9000, 9000); assert.equal(t.system.stats().drawCalls, 0); assert.equal(t.system.stats().instances, 0); t.system.dispose();
});

test('22. buffers are only sent when other signs come into reach', () => {
  const t = stage(); lookAt(t, ...STREET); const version = (): number[] => LAYERS.map((n) => layer(t, n).instanceMatrix.version), v = version();
  t.env.night = 1; t.system.frame(); lookAt(t, STREET[0], STREET[1] + 0.01); assert.deepEqual(version(), v); lookAt(t, 130, 10); version().forEach((q, i) => { assert.ok(q > v[i]!); }); t.system.dispose();
});

test('23. every face has its own picture inside the 2048 x 1024 atlas', () => {
  assert.equal(ATLAS_WIDTH, 2048); assert.equal(ATLAS_HEIGHT, 1024); const cells = [...BLADES.map((_, i) => bladeCell(i)), ...(Object.keys(THEMES) as Theme[]).map(posterCell)];
  cells.forEach(([u, v, w, h], i) => { assert.ok(u >= 0 && v >= 0 && w > 0 && h > 0 && u + w <= 1 && v + h <= 1); for (const [a, b, c, d] of cells.slice(i + 1)) assert.ok(u + w <= a || a + c <= u || v + h <= b || b + d <= v, 'two pictures overlap'); });
  for (const [, , w, h] of BLADES.map((_, i) => bladeCell(i))) assert.ok(Math.abs((w * 2) / h / (BLADE.width / BLADE.height) - 1) < 0.05, 'letters are not stretched');
  for (const q of BOARDS) assert.ok(THEMES[q.theme]); for (const t of ['오늘의 커피', '고대 학식 국밥', '파전·막걸리', '수제버거', '분식·떡볶이', '인쇄·제본']) assert.ok(Object.values(THEMES).some((p) => p.title.join(' ') === t && BOARDS.some((b) => THEMES[b.theme] === p)), t);
});

test('24. the atlas writes every name, and all letters stand out from their ground', () => {
  const written: string[] = [], noop = (): void => {}, pen = new Proxy({} as Record<string, unknown>, { get: (o, k) => (k === 'fillText' ? (s: string) => { written.push(s); } : k === 'measureText' ? (s: string) => ({ width: s.length * 10 }) : String(k).startsWith('create') ? () => ({ addColorStop: noop }) : k in o ? o[String(k)] : noop), set: (o, k, v) => { o[String(k)] = v; return true; } });
  drawAtlas(pen as unknown as Pen); const all = written.join(''); for (const q of BLADES) { for (const l of q.lines) assert.ok(all.includes(l), l); assert.ok(written.includes(q.tag), q.tag); } for (const p of Object.values(THEMES)) for (const s of [...p.title, ...p.menu.map(([n]) => n)]) assert.ok(written.includes(s), s);
  const light = (hex: string): number => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; }, contrast = (a: string, b: string): number => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  for (const [n, l] of Object.entries({ ...LOOKS, ...THEMES })) assert.ok(contrast(l.ink, l.ground) >= 4.5, n + ' has a contrast of ' + contrast(l.ink, l.ground).toFixed(1));
});

test('25. dispose frees every buffer and the picture once and can be repeated', () => {
  const t = stage(); let geometries = 0, materials = 0, meshes = 0; assert.equal(t.s.scene.children.length, 1);
  for (const o of t.system.root.children as InstancedMesh[]) { meshes++; o.geometry.addEventListener('dispose', () => { geometries++; }); (o.material as MeshStandardNodeMaterial).addEventListener('dispose', () => { materials++; }); }
  t.system.dispose(); t.system.dispose(); assert.equal(meshes, 4); assert.equal(geometries, 4); assert.equal(materials, 4); assert.equal(t.s.scene.children.length, 0); assert.equal(t.system.root.children.length, 0); t.system.frame();
  assert.deepEqual(t.system.stats(), { drawCalls: 0, instances: 0, pointLights: 0, colliders: 0, disposed: true });
});

test('26. the module starts once, follows the frame, shuts down, also while it is still starting', async () => {
  const { s } = services(), m = createAnamSignageCraft(s); assert.equal(m.name, 'anam_signage_craft'); assert.equal(createModule(s).name, MODULE_NAME); assert.equal(m.tick, undefined);
  await Promise.all([m.init(), m.init()]); const first = m.system; assert.ok(first); await m.init(); assert.equal(m.system, first); assert.equal(s.scene.children.length, 1);
  s.camera.position.set(STREET[0], 5, STREET[1]); m.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 }); assert.ok(first.stats().instances > 0); m.reset!(1);
  m.dispose(); m.dispose(); assert.equal(m.system, null); assert.equal(s.scene.children.length, 0);
  const late = m.init(); m.dispose(); await late; assert.equal(m.system, null, 'nothing is left behind'); assert.equal(s.scene.children.length, 0);
  await m.init(); assert.ok(m.system && m.system !== first, 'it can start again'); m.dispose();
  const asked: string[] = [], assets = { has: (id: string) => { asked.push(id); return false; } } as unknown as AssetPort, q = createAnamSignageCraft({ ...services().s, assets }); await q.init(); assert.ok(q.system, 'starts without a font'); assert.deepEqual(asked, [], 'no fonts without a page'); q.dispose();
});

test('27. the wiring patch adds one import and one entry right behind roadCraft, and nothing else', () => {
  const patch = readFileSync(new URL('patches/w11_anam_signage_wiring.patch', ROOT), 'utf8'), lines = patch.split('\n'), added = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), gone = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  assert.deepEqual(lines.filter((l) => l.startsWith('diff ')), ['diff --git a/src/app/modules.ts b/src/app/modules.ts']); const own = "import { createModule as anamSignageCraft } from '../places/anam_signage_craft/module.ts';";
  assert.equal(added.length, 2); assert.equal(gone.length, 1); assert.equal(added[0], own); assert.ok(gone[0]!.startsWith('export const MODULES')); assert.equal(added[1], gone[0]!.replace(' roadCraft,', ' roadCraft, anamSignageCraft,'));
  // Holds before and after the patch is applied, and when another lane has added its module in between.
  const modules = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8'); if (modules.includes('anam_signage_craft')) { assert.ok(modules.includes(own)); assert.match(modules, /\broadCraft,(?: \w+,)* anamSignageCraft,/); } else assert.match(modules, /\broadCraft, /);
});
