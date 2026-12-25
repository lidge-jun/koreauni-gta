import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Group, Matrix4, MeshStandardNodeMaterial, PerspectiveCamera, Scene, Texture, Vector3 } from 'three/webgpu';
import type { BufferGeometry, InstancedMesh, MeshStandardMaterial } from 'three/webgpu';
import { float } from 'three/tsl';
import { planBuilding } from '../../src/city/buildings/plan.ts';
import { buildBuilding } from '../../src/city/buildings/shell.ts';
import { KNOWN_CAMPUS } from '../../src/city/buildings/known_campus.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import { SheetPair, SignSheet } from '../../src/city/signs/sheet.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { PLACE_BUILDING_IDS } from '../../src/contracts/place.ts';
import type { BuildingId, BuildingInfo, WorldQuery } from '../../src/contracts/world.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';
import { classifyCampusBuildings } from '../../src/places/campus_arch_detail/classify.ts';
import { buildModernDetails } from '../../src/places/campus_arch_detail/modern.ts';
import { WorldClearanceIndex } from '../../src/places/landmark_craft/clearance.ts';
import { ShopFacadesCraft } from '../../src/places/landmark_craft/shop_facades.ts';
import {
  BEACON_GLOW, BEACON_HEIGHT, BEACON_PERIOD, campusKeepOut, createSkylineCraft, CULL_DISTANCE, CULL_STEP, EDGE_CLEARANCE, KINDS, MAX_DRAW_CALLS, MIN_AREA, MIN_HEIGHT, MIN_RISE, MODULE_NAME, planSkyline,
  SHAPES, SIZES, SkylineSystem,
} from '../../src/places/skyline_craft/index.ts';
import type { RoofItem, RoofKind } from '../../src/places/skyline_craft/index.ts';

const ROOT = new URL('../../', import.meta.url);
const file = new URL('public/data/world.json', ROOT), nav = new URL('public/data/nav.bin', ROOT);
assert.ok(existsSync(file) && existsSync(nav), 'skyline_craft is tested on the real map: put world.json and nav.bin into public/data');
const bytes = readFileSync(nav), raw = JSON.parse(readFileSync(file, 'utf8')) as WorldFile;
const world: WorldQuery = createWorld(raw, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
const ix = new CityIndex(withSurveyed(cityData(world, []))), layout = planSkyline(ix, campusKeepOut(world));
const shapes = Object.fromEntries(KINDS.map((k) => [k, SHAPES[k]()])) as Record<RoofKind, BufferGeometry>;
const infoOf = (i: { building: string }): BuildingInfo => world.building(i.building as BuildingId)!;
const byBuilding = new Map<string, RoofItem[]>(); for (const i of layout.items) { const l = byBuilding.get(i.building); if (l) l.push(i); else byBuilding.set(i.building, [i]); }
/** Everything but the roof edge, which belongs at the edge. */ const machines = layout.items.filter((i) => i.kind !== 'roof_edge');

type P2 = readonly [number, number];
const inRing = (x: number, z: number, r: readonly P2[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, az] = r[i]!, [bx, bz] = r[j]!; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c; } return c; };
const onRoof = (b: BuildingInfo, x: number, z: number): boolean => inRing(x, z, b.ring) && !b.holes.some((h) => inRing(x, z, h));
const edgeDistance = (b: BuildingInfo, x: number, z: number): number => { let best = Infinity; for (const r of [b.ring, ...b.holes]) r.forEach(([ax, az], i) => { const [bx, bz] = r[(i + 1) % r.length]!, dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z)); }); return best; };
const matrixOf = (i: RoofItem): Matrix4 => new Matrix4().makeRotationY(i.yaw).scale(new Vector3(i.sx, i.sy, i.sz)).setPosition(i.x, i.y, i.z);
/** Position relative to an item, in the metres of its shape before scaling. */
const relative = (i: RoofItem, x: number, z: number): P2 => { const dx = x - i.x, dz = z - i.z, c = Math.cos(i.yaw), s = Math.sin(i.yaw); return [(dx * c - dz * s) / i.sx, (dx * s + dz * c) / i.sz]; };
const cornersOf = (i: RoofItem): P2[] => { const { hw, hd } = SIZES[i.kind as keyof typeof SIZES], m = matrixOf(i); return ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as const).map(([a, b]) => { const v = new Vector3(a, 0, b).applyMatrix4(m); return [v.x, v.z] as const; }); };
/** Separating axes for two convex outlines. */
const touching = (a: readonly P2[], b: readonly P2[], gap = 0): boolean => [a, b].every((r) => r.every((p, i) => { const q = r[(i + 1) % r.length]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]), nx = (q[1] - p[1]) / l, nz = -(q[0] - p[0]) / l, on = (s: readonly P2[]): number[] => s.map((v) => v[0] * nx + v[1] * nz), u = on(a), v = on(b); return Math.min(...u) < Math.max(...v) + gap && Math.min(...v) < Math.max(...u) + gap; }));
const square = (x: number, z: number, h: number): P2[] => [[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]];

interface Stage { s: Services; scene: Scene; camera: PerspectiveCamera; env: { night: number }; touched: string[] }
function stage(x = -400, z = 500): Stage {
  const scene = new Scene(), camera = new PerspectiveCamera(), env = { night: 0 }, touched: string[] = []; camera.position.set(x, 60, z);
  const physics = new Proxy({}, { get: (_, k) => () => { touched.push(String(k)); } });
  return { s: { world, scene, camera, environment: env, physics } as unknown as Services, scene, camera, env, touched };
}
const PLACES = { 안암오거리: [-377, 600], 참살이길: [-410, 400], 본관: [-216, -124], 다람쥐길: [-250, -200], 애기능: [-600, 420], 안암병원: [-640, 60] } as const;

test('1. skyline_craft is an independent module and init() is idempotent', async () => {
  const t = stage(); let planned = 0; const mod = createSkylineCraft(t.s, async () => { planned++; return layout; });
  assert.equal(mod.name, MODULE_NAME); assert.equal(mod.name, 'skyline_craft'); assert.equal(mod.system, null);
  await Promise.all([mod.init(), mod.init()]); await mod.init();
  assert.equal(planned, 1); assert.equal(t.scene.children.length, 1); assert.ok(mod.system!.stats().visibleInstances > 0);
  mod.dispose();
});

test('2. every item stands on a real building of world.json that is tall and large enough', () => {
  assert.ok(layout.roofs.length > 800, layout.roofs.length + ' roofs');
  for (const r of layout.roofs) {
    const b = world.building(r.id as BuildingId); assert.ok(b, r.id); assert.equal(b.owner, 'city');
    assert.ok(r.height >= MIN_HEIGHT && b.roofY - b.baseY >= 9.5, r.id + ' is ' + r.height.toFixed(1) + ' m tall'); assert.ok(b.area >= MIN_AREA, r.id);
  }
  const ids = new Set(layout.roofs.map((r) => r.id)); assert.deepEqual([...byBuilding.keys()].filter((id) => !ids.has(id)), []);
  assert.equal(MIN_HEIGHT, 10); assert.equal(MIN_AREA, 120);
});

test('3. landmarks with their own models stay untouched', () => {
  for (const id of PLACE_BUILDING_IDS) assert.ok(!byBuilding.has(id), id);
  // Nor does anything reach into the outline of one.
  const own = world.buildings.filter((b) => b.owner === 'place');
  for (const i of layout.items) for (const b of own) if (Math.abs(b.ring[0]![0] - i.x) < 150 && Math.abs(b.ring[0]![1] - i.z) < 150) assert.ok(!inRing(i.x, i.z, b.ring), i.building + ' overlaps ' + b.id);
});

test('4. gothic halls and pitched, arched or open roofs stay untouched', () => {
  let seen = 0;
  for (const [id, k] of Object.entries(KNOWN_CAMPUS)) if (k.idiom === 'gothic' || k.roof === 'pitched' || k.roof === 'arched' || k.open || k.twin) { seen++; assert.ok(!byBuilding.has(id), id + ' ' + (k.plaque ?? '')); }
  assert.ok(seen > 20);
  for (const id of byBuilding.keys()) { const c = planBuilding(ix, ix.byId.get(id)!).campus; assert.ok(!c || c.idiom !== 'gothic' && c.roof === 'flat', id); }
  for (const r of layout.roofs) assert.doesNotMatch(r.name ?? '', /본관$|중앙도서관|인촌기념관|대강당|대학원|우당교양관|화정체육관/);
});

test('5. feet stand exactly on the roof that the city draws', () => {
  for (const r of layout.roofs) {
    const p = planBuilding(ix, ix.byId.get(r.id)!); assert.equal(r.roofY, p.roofY);
    assert.ok(Math.abs(p.roofY - infoOf({ building: r.id }).roofY) < 0.7, r.id); for (const i of byBuilding.get(r.id)!) assert.equal(i.y, p.roofY);
  }
  for (const k of KINDS) assert.ok(shapes[k].boundingBox!.min.y >= 0, k + ' reaches below the roof');
});

test('6. every vertex of every item lies inside the outline of its building', () => {
  const v = new Vector3();
  for (const i of layout.items) {
    const b = infoOf(i), m = matrixOf(i), { min, max } = shapes[i.kind].boundingBox!;
    // The corners of the box around a shape contain it.
    for (const x of [min.x, (min.x + max.x) / 2, max.x]) for (const z of [min.z, max.z]) { v.set(x, 0, z).applyMatrix4(m); assert.ok(onRoof(b, v.x, v.z), i.kind + ' leaves ' + i.building + ' at ' + v.x.toFixed(2) + ', ' + v.z.toFixed(2)); }
  }
});

test('7. houses, machines, tanks and lamps keep 2 m from the roof edge', () => {
  assert.equal(EDGE_CLEARANCE, 2);
  for (const i of machines) {
    const b = infoOf(i), c = cornersOf(i), [p, q] = [c[0]!, c[2]!];
    for (let k = 0; k < 4; k++) for (let t = 0; t < 1; t += 0.125) { const e = c[(k + 1) % 4]!, x = c[k]![0] + (e[0] - c[k]![0]) * t, z = c[k]![1] + (e[1] - c[k]![1]) * t; assert.ok(edgeDistance(b, x, z) >= EDGE_CLEARANCE - 1e-6, i.kind + ' on ' + i.building + ' is ' + edgeDistance(b, x, z).toFixed(2) + ' m from the edge'); }
    // No corner of the outline and no courtyard inside the item.
    for (const r of [b.ring, ...b.holes]) for (const [x, z] of r) assert.ok(!inRing(x, z, c), i.building); assert.ok(p[0] !== q[0]);
  }
});

test('8. nothing hangs over streets or into anybody\'s way', () => {
  assert.equal(MIN_RISE, 5); for (const i of layout.items) { const b = infoOf(i); assert.ok(i.y >= b.topGroundY + MIN_RISE, i.building); assert.ok(i.y >= world.terrainHeight(i.x, i.z) + MIN_RISE); }
  for (const i of layout.items) for (const other of [world.buildingAt(i.x, i.z)]) assert.ok(other && other.roofY <= i.y + 0.7, i.kind + ' is buried in ' + other?.id);
});

test('9. items on one roof do not touch each other', () => {
  const near = new Map<string, { i: RoofItem; c: P2[] }[]>();
  for (const i of machines) { const c = cornersOf(i), key = Math.floor(i.x / 20) + ' ' + Math.floor(i.z / 20); for (const o of [-1, 0, 1].flatMap((a) => [-1, 0, 1].flatMap((b) => near.get(Math.floor(i.x / 20) + a + ' ' + (Math.floor(i.z / 20) + b)) ?? []))) assert.ok(!touching(c, o.c), i.kind + ' and ' + o.i.kind + ' on ' + i.building + ', ' + o.i.building); const l = near.get(key); if (l) l.push({ i, c }); else near.set(key, [{ i, c }]); }
});

test('10. solar panels and machine boxes of campus_arch_detail stay clear', () => {
  const { solarPanels, mechBoxes } = buildModernDetails(classifyCampusBuildings(world), world); let compared = 0;
  for (const [list, half] of [[solarPanels, 0.55], [mechBoxes, 1.1]] as const) for (const p of list) for (const i of byBuilding.get(p.buildingId) ?? []) if (i.kind !== 'roof_edge') { compared++; assert.ok(!touching(cornersOf(i), square(p.worldX, p.worldZ, half)), i.kind + ' on ' + i.building); }
  assert.ok(compared > 1000, compared + ' pairs');
});

test('11. rooms, tanks and machines that the city puts on roofs are either enclosed or clear', () => {
  let enclosed = 0, houses = 0;
  layout.roofs.forEach((r, n) => {
    if (!r.campus && n % 5) return; houses++;
    const p = planBuilding(ix, ix.byId.get(r.id)!), b = new Builder([0, 0, 0], false), props: Parameters<typeof buildBuilding>[2]['props'] = {}, items = byBuilding.get(r.id)!.filter((i) => i.kind !== 'roof_edge'), info = infoOf({ building: r.id });
    for (const w of p.walls) w.shops = []; // signs need font files
    buildBuilding(ix, p, { b, props, near: true, rich: false, fonts: new Map(), sheet: new SheetPair(b, new SignSheet(1024, 26), new SignSheet(1024, 26)) });
    const points: [number, number, number][] = Object.values(props).flatMap((l) => l.filter((q) => q[1] >= p.roofY).map((q): [number, number, number] => [q[0], q[1] + 0.3, q[2]]));
    for (const q of b.finish().parts) for (let i = 0; i < q.position.length; i += 3) if (q.position[i + 1]! > p.roofY + 0.15) points.push([q.position[i]!, q.position[i + 1]!, q.position[i + 2]!]);
    for (const [x, y, z] of points) for (const i of items) {
      const [u, w] = relative(i, x, z), { hw, hd, h } = SIZES[i.kind as keyof typeof SIZES], v = (y - i.y) / i.sy; if (Math.abs(u) > hw || Math.abs(w) > hd || v > h || edgeDistance(info, x, z) < 1) continue;
      const hidden = i.kind === 'penthouse' ? Math.abs(u) < 1.65 && Math.abs(w) < 1.8 && v < 2.85 : i.kind === 'water_tank' && Math.hypot(u, w) < 1.06 && v < 2.3;
      assert.ok(hidden && !r.campus, i.kind + ' on ' + r.id + ' cuts something of the city at ' + [u, v, w].map((q) => q.toFixed(2)).join(', ')); enclosed++;
    }
  });
  assert.ok(houses > 200 && enclosed > 1000, houses + ' houses, ' + enclosed + ' enclosed vertices');
});

test('12. tanks and frames of landmark_craft on shop roofs stay clear of the new machines', () => {
  const shops = new ShopFacadesCraft(new Group(), new WorldClearanceIndex(world), new Texture(), float(0) as never, float(0) as never, new MeshStandardNodeMaterial()); let compared = 0;
  for (const p of shops.placements) if (p.kind === 'roof_tank' || p.kind === 'roof_parapet') for (const i of byBuilding.get(p.buildingId) ?? []) {
    // A stair house encloses the stair head of the city, which those frames already touch.
    if (i.kind === 'roof_edge' || i.kind === 'penthouse' && p.kind === 'roof_parapet') continue; compared++;
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), box = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]): P2 => [p.x + a * p.halfW * c + b * p.halfD * s, p.z - a * p.halfW * s + b * p.halfD * c]);
    assert.ok(!touching(cornersOf(i), box), i.kind + ' and ' + p.kind + ' on ' + p.buildingId);
  }
  assert.ok(compared > 100, compared + ' pairs'); shops.dispose();
});

test('13. every quarter seen from the hills has a furnished skyline', () => {
  for (const [name, [x, z]] of Object.entries(PLACES)) {
    const count = Object.fromEntries(KINDS.map((k) => [k, layout.items.filter((i) => i.kind === k && Math.hypot(i.x - x, i.z - z) < CULL_DISTANCE).length])) as Record<RoofKind, number>;
    assert.ok(count.penthouse >= 10 && count.hvac >= 10 && count.cooling_tower >= 5 && count.water_tank >= 5 && count.roof_edge >= 100 && count.beacon >= 5, name + ' ' + JSON.stringify(count));
  }
});

test('14. obstacle lights stand on all roofs from 24 m and on no lower one', () => {
  assert.equal(BEACON_HEIGHT, 24); let tall = 0;
  for (const r of layout.roofs) { const n = byBuilding.get(r.id)!.filter((i) => i.kind === 'beacon').length; if (r.height >= BEACON_HEIGHT) { tall++; assert.ok(n >= 1 && n <= 4, r.id + ' has ' + n); } else assert.equal(n, 0, r.id); }
  assert.ok(tall > 80, tall + ' tall roofs');
  for (const id of ['448707900', '448707045', '26628705']) assert.ok(byBuilding.get(id)!.some((i) => i.kind === 'beacon'), id);
  // The lens looks over the parapet of 0.95 m and the rail above it.
  assert.ok(SIZES.beacon.h > 2.2);
});

test('15. budget: at most six instanced draw calls, no light, no shadow casting, no collider', async () => {
  const t = stage(), mod = createSkylineCraft(t.s, async () => layout); await mod.init();
  assert.equal(MAX_DRAW_CALLS, 6); let drawn = 0;
  t.scene.traverse((o) => { const m = o as InstancedMesh; assert.ok(!(o as { isLight?: boolean }).isLight); if (!(m as { isMesh?: boolean }).isMesh) return; drawn++; assert.ok(m.isInstancedMesh); assert.equal(m.castShadow, false); assert.ok(!Array.isArray(m.material)); });
  assert.ok(drawn <= MAX_DRAW_CALLS && drawn === mod.system!.stats().drawCalls);
  for (let k = 0; k < 120; k++) { mod.frame!.stream!({ frameDt: 1 / 60, alpha: 1, tick: k }); mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: k }); }
  assert.deepEqual(t.touched, []); assert.equal(mod.tick, undefined); mod.dispose();
});

test('16. the busiest view stays below 200 000 triangles', () => {
  const t = stage(), sys = new SkylineSystem(t.s, layout); let most = 0;
  for (let x = -1000; x <= 300; x += 50) for (let z = -700; z <= 950; z += 50) { t.camera.position.set(x, 80, z); sys.cull(); most = Math.max(most, sys.stats().visibleTriangles); }
  assert.ok(most > 50_000 && most < 200_000, most + ' triangles'); sys.dispose();
});

test('17. obstacle lights are dark by day and pulse red at night', () => {
  const t = stage(), sys = new SkylineSystem(t.s, layout), mesh = sys.meshes.find((m) => m.name.endsWith('beacon'))!, lamp = mesh.material as MeshStandardMaterial;
  sys.animate(0.4); assert.equal(lamp.emissiveIntensity, 0);
  t.env.night = 1; const seen: number[] = []; for (let k = 0; k < 120; k++) { sys.animate(BEACON_PERIOD / 120); seen.push(lamp.emissiveIntensity); }
  assert.ok(Math.max(...seen) > BEACON_GLOW * 0.99 && Math.min(...seen) > BEACON_GLOW * 0.3 && Math.min(...seen) < BEACON_GLOW * 0.4);
  t.env.night = 0.5; sys.animate(0); assert.ok(lamp.emissiveIntensity > 0 && lamp.emissiveIntensity <= BEACON_GLOW / 2);
  t.env.night = NaN; sys.animate(NaN); assert.equal(lamp.emissiveIntensity, 0);
  assert.ok(lamp.emissive.r > 0.9 && lamp.emissive.g < 0.05 && lamp.emissive.b < 0.05);
  // Only vertices of the lens read the bright half of the mask.
  const uv = mesh.geometry.getAttribute('uv'), p = mesh.geometry.getAttribute('position'); let lit = 0; for (let i = 0; i < uv.count; i++) if (uv.getX(i) > 0.5) { lit++; assert.ok(p.getY(i) >= 2.04); } assert.ok(lit > 0 && lit < uv.count);
  for (const m of sys.meshes) if (m !== mesh) assert.equal((m.material as MeshStandardMaterial).emissive.getHex(), 0);
  sys.dispose();
});

test('18. culling never draws anything beyond 240 m on the ground plane', () => {
  const t = stage(), sys = new SkylineSystem(t.s, layout); assert.equal(CULL_DISTANCE, 240);
  for (let k = 0; k <= 400; k++) {
    const x = -700 + k * 1.3, z = 500 - k * 0.9; t.camera.position.set(x, 30 + k, z); sys.cull(); if (k % 20) continue;
    const drawn = sys.visible(), far = (i: RoofItem): number => Math.hypot(i.x - x, i.z - z); assert.ok(drawn.length > 0);
    assert.ok(drawn.every((i) => far(i) <= CULL_DISTANCE)); assert.equal(drawn.length, sys.stats().visibleInstances);
    assert.ok(new Set(drawn).size >= layout.items.filter((i) => far(i) <= CULL_DISTANCE - 2 * CULL_STEP).length);
    for (const m of sys.meshes) { const ball = m.boundingSphere!, at = new Matrix4(), v = new Vector3(); for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, at); assert.ok(v.setFromMatrixPosition(at).distanceTo(ball.center) <= ball.radius); } }
  }
  t.camera.position.set(9000, 50, 9000); sys.cull(); assert.equal(sys.stats().visibleDrawCalls, 0); assert.ok(sys.meshes.every((m) => !m.visible && m.count === 0));
  sys.dispose();
});

test('19. buffers are written only when the visible set changes', () => {
  const t = stage(), sys = new SkylineSystem(t.s, layout), versions = (): number[] => sys.meshes.map((m) => m.instanceMatrix.version), before = versions();
  for (let k = 0; k < 30; k++) sys.cull(); t.camera.position.x += CULL_STEP / 2; sys.cull(); assert.deepEqual(versions(), before);
  t.camera.position.x += 120; sys.cull(); assert.notDeepEqual(versions(), before);
  t.camera.position.x = NaN; const n = sys.stats().visibleInstances; sys.cull(); assert.equal(sys.stats().visibleInstances, n); sys.dispose();
});

test('20. shapes are finite, light, within their footprint and closed to the outside', () => {
  for (const k of KINDS) {
    const g = shapes[k], p = g.getAttribute('position'), n = g.getAttribute('normal'), index = g.index!, a = new Vector3(), b = new Vector3(), c = new Vector3(), m = new Vector3();
    for (const name of ['position', 'normal', 'color', 'uv']) assert.ok(Array.from(g.getAttribute(name).array).every(Number.isFinite), k + ' ' + name);
    assert.ok(index.count / 3 <= 640, k + ' has ' + index.count / 3 + ' triangles');
    for (let i = 0; i < index.count; i += 3) { a.fromBufferAttribute(p, index.getX(i)); b.fromBufferAttribute(p, index.getX(i + 1)).sub(a); c.fromBufferAttribute(p, index.getX(i + 2)).sub(a); const face = b.cross(c); assert.ok(face.length() > 1e-9, k + ' has an empty triangle'); assert.ok(face.dot(m.fromBufferAttribute(n, index.getX(i))) > 0, k + ' triangle ' + i / 3 + ' faces inwards'); }
    if (k === 'roof_edge') continue; const { min, max } = g.boundingBox!, { hw, hd, h } = SIZES[k]; assert.ok(Math.max(-min.x, max.x) <= hw && Math.max(-min.z, max.z) <= hd && max.y <= h, k);
  }
});

test('21. the layout is deterministic and survives the way out of the worker', () => {
  const again = planSkyline(ix, campusKeepOut(world)); assert.deepEqual(again, layout); assert.deepEqual(structuredClone(layout), layout);
  assert.ok(layout.items.every((i) => [i.x, i.y, i.z, i.yaw, i.sx, i.sy, i.sz].every(Number.isFinite)));
});

test('22. dispose() frees everything once, may be repeated, and the module can start again', async () => {
  const t = stage(), mod = createSkylineCraft(t.s, async () => layout); await mod.init(); const sys = mod.system!, freed = new Map<string, number>(), count = (k: string) => (): void => { freed.set(k, (freed.get(k) ?? 0) + 1); };
  for (const m of sys.meshes) m.geometry.addEventListener('dispose', count(m.name));
  for (const m of new Set(sys.meshes.map((q) => q.material as MeshStandardMaterial))) { m.addEventListener('dispose', count(m.name)); m.emissiveMap?.addEventListener('dispose', count('mask')); }
  mod.dispose(); mod.dispose(); sys.dispose(); sys.cull(); sys.animate(1);
  assert.equal(freed.size, 10, JSON.stringify([...freed])); assert.ok([...freed.values()].every((n) => n === 1), JSON.stringify([...freed])); assert.equal(t.scene.children.length, 0); assert.equal(mod.system, null); assert.ok(sys.isDisposed);
  mod.frame!.stream!({ frameDt: 0.016, alpha: 1, tick: 1 }); mod.frame!.animate!({ frameDt: 0.016, alpha: 1, tick: 1 });
  await mod.init(); assert.equal(t.scene.children.length, 1); mod.dispose();
});

test('23. a module that is disposed while it plans adds nothing, and a failed plan is reported', async () => {
  const t = stage(); let finish = (): void => {}; const mod = createSkylineCraft(t.s, () => new Promise((done) => { finish = () => done(layout); })), starting = mod.init();
  mod.dispose(); finish(); await starting; assert.equal(t.scene.children.length, 0); assert.equal(mod.system, null);
  await assert.rejects(createSkylineCraft(t.s, () => Promise.reject(new Error('no map'))).init(), /no map/);
});

test('24. src/app/modules.ts registers skylineCraft right behind beophuDistrict', () => {
  const mods = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8');
  assert.ok(mods.includes("import { createModule as skylineCraft } from '../places/skyline_craft/module.ts';"));
  const list = mods.slice(mods.indexOf('export const MODULES')), at = (n: string): number => list.indexOf(' ' + n + ',');
  assert.ok(at('beophuDistrict') > 0 && at('skylineCraft') > at('beophuDistrict'));
});
