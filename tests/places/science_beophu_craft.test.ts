import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { planBuilding } from '../../src/city/buildings/plan.ts';
import { planPorch } from '../../src/city/buildings/porch.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { beforeDoor } from '../../src/city/props/furniture.ts';
import { pathDistance } from '../../src/city/props/ground.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { BuildingId, WorldQuery } from '../../src/contracts/world.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { boxOf, modelOf, STANDS, toGame as standToGame } from '../../src/places/beophu_district/sites.ts';
import { classifyCampusBuildings } from '../../src/places/campus_arch_detail/classify.ts';
import type { InstanceRecord } from '../../src/places/campus_arch_detail/classify.ts';
import { buildModernDetails } from '../../src/places/campus_arch_detail/modern.ts';
import { FLORA_SITES } from '../../src/places/campus_flora/index.ts';
import { distanceTo } from '../../src/places/hana_sci/site.ts';
import { SITES as HANA_SITES } from '../../src/places/hana_sci/sites.ts';
import { site as SCIENCE_PLAZA } from '../../src/places/science_plaza/generated/site.ts';
import { createLandmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { OGEORI_CHAMSARI_BOX, WorldClearanceIndex } from '../../src/places/landmark_craft/clearance.ts';
import {
  AC_SITES,
  ATLAS_H,
  ATLAS_W,
  AWNING_SITES,
  BALUSTRADE_SITES,
  BEOPHU_SITES,
  BLADE_SITES,
  CRAFT_SITES,
  CULL_DISTANCE_M,
  EMISSIVE_DAY,
  EMISSIVE_NIGHT,
  EXTENTS,
  FASCIA_SITES,
  GLOW_SCALE,
  LOUVER_SITES,
  MAX_DRAW_CALLS,
  MAX_PROTRUSION_M,
  MIN_HEAD_CLEARANCE_M,
  MIN_PASSAGE_M,
  MIN_ROAD_CLEARANCE_M,
  MODULE_NAME,
  PANEL,
  SCIENCE_SITES,
  SHADE_SITES,
  SHOP_SIGNS,
  SKIRT_M,
  SOLAR_SITES,
  TOTEM_NAMES,
  TOTEM_SITES,
  bladeCell,
  buildAcUnit,
  buildAwning,
  buildBalustradeFrame,
  buildBalustradeGlass,
  buildBladeSign,
  buildFasciaSign,
  buildLouverFin,
  buildSolarTable,
  buildSunshade,
  buildTotem,
  createModule,
  createScienceBeophuCraft,
  fasciaCell,
  totemCell,
} from '../../src/places/science_beophu_craft/index.ts';
import type { CraftKind, CraftSite, ScienceBeophuCraftModule } from '../../src/places/science_beophu_craft/index.ts';
import { TOTEM_ROWS } from '../../src/places/science_beophu_craft/placements.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';

const ROOT_URL = new URL('../../', import.meta.url);
type P2 = readonly [number, number];
interface RawBuilding { id: string; name: string | null; kind: string; roofY: number; ring: [number, number][]; holes: [number, number][][] }
interface RawWorld {
  roads: { drive: boolean; width: number; pts: [number, number][] }[];
  buildings: RawBuilding[];
  holes: { id: string; ring: [number, number][] }[];
  areas: { kind: string; ring: [number, number][] }[];
}
const worldText = readFileSync(new URL('public/data/world.json', ROOT_URL), 'utf8');
const nav = readFileSync(new URL('public/data/nav.bin', ROOT_URL));
const raw = JSON.parse(worldText) as RawWorld;
const world: WorldQuery = createWorld(JSON.parse(worldText) as WorldFile, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer);
const index = new WorldClearanceIndex(world);
const buildings = new Map(raw.buildings.map((b) => [b.id, b]));
const holes = new Map(raw.holes.map((h) => [h.id, h.ring]));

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
const ringDistance = (x: number, z: number, ring: readonly P2[]): number =>
  Math.min(...ring.map((a, i) => segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)));

/** A point of a site: u to its right, v towards its front, metres. */
const pointOf = (s: CraftSite, u: number, v: number): P2 => {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + v * sin, s.z - u * sin + v * cos];
};
/** Grid over the whole ground plan, at most 0.25 m apart, edges included. */
function footprint(s: CraftSite): P2[] {
  const e = EXTENTS[s.kind];
  const half = e.halfW * s.scaleX;
  const nu = Math.max(2, Math.ceil((half * 2) / 0.25));
  const nv = Math.max(1, Math.ceil((e.front + e.back) / 0.25));
  const out: P2[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) out.push(pointOf(s, -half + (2 * half * i) / nu, -e.back + ((e.front + e.back) * k) / nv));
  return out;
}
const PRINTS = new Map(CRAFT_SITES.map((s) => [s.id, footprint(s)]));
const WALL_KINDS: readonly CraftKind[] = ['fascia', 'blade', 'ac_unit', 'awning', 'louver', 'shade'];

const DRIVE = raw.roads.filter((r) => r.drive).flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
/** Distance from a ground plan to the edge of the nearest way with drive = true. */
function driveClearance(s: CraftSite): number {
  let best = Infinity;
  for (const g of DRIVE) {
    if (segmentDistance(s.x, s.z, g.a, g.b) > g.half + 6) continue;
    for (const [x, z] of PRINTS.get(s.id)!) best = Math.min(best, segmentDistance(x, z, g.a, g.b) - g.half);
  }
  return best;
}
/** The wall of its building a site hangs on: the segment nearest to it. */
function wallOf(s: CraftSite): { distance: number; normal: P2; u: number; length: number } {
  const ring = buildings.get(s.host!)!.ring;
  let best = { distance: Infinity, normal: [0, 0] as P2, u: 0, length: 0 };
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.3) return;
    const distance = segmentDistance(s.x, s.z, a, b);
    const t: P2 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    let normal: P2 = [t[1], -t[0]];
    const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (inRing(mid[0] + normal[0] * 0.05, mid[1] + normal[1] * 0.05, ring)) normal = [-normal[0], -normal[1]];
    const facing = normal[0] * Math.sin(s.yaw) + normal[1] * Math.cos(s.yaw);
    // Two walls meet in a corner. The one it faces away from counts.
    if (facing > 0.99 && distance < best.distance) best = { distance, normal, u: (s.x - a[0]) * t[0] + (s.z - a[1]) * t[1], length };
  });
  return best;
}
const groundBelow = (s: CraftSite): number => Math.max(...PRINTS.get(s.id)!.map(([x, z]) => world.ground(x, z)?.y ?? world.terrainHeight(x, z)));

interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: { night: number }; readonly physicsCalls: string[] }
function harness(x = -676, z = 480): Harness {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 2000);
  camera.position.set(x, 20, z);
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0 };
  const physicsCalls: string[] = [];
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  return { services: { world, scene, camera, environment, physics } as unknown as Services, scene, camera, environment, physicsCalls };
}
async function started(h: Harness): Promise<ScienceBeophuCraftModule> {
  const mod = createScienceBeophuCraft(h.services);
  await mod.init();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };

/** Upright box: centre, half sizes, turn, heights. */
interface Box { x: number; z: number; hx: number; hz: number; yaw: number; y0: number; y1: number }
const siteBox = (s: CraftSite, y: number): Box => {
  const e = EXTENTS[s.kind];
  const [x, z] = pointOf(s, 0, (e.front - e.back) / 2);
  return { x, z, hx: e.halfW * s.scaleX, hz: (e.front + e.back) / 2, yaw: s.yaw, y0: y, y1: y + e.height * s.scaleY };
};
/** Separating axes in the plane, and the heights. */
function overlap(a: Box, b: Box, slack = 0.005): boolean {
  if (a.y1 - slack <= b.y0 || b.y1 - slack <= a.y0) return false;
  for (const yaw of [a.yaw, b.yaw]) {
    for (const [ax, az] of [[Math.cos(yaw), -Math.sin(yaw)], [Math.sin(yaw), Math.cos(yaw)]] as const) {
      const reach = (q: Box): number => q.hx * Math.abs(Math.cos(q.yaw) * ax - Math.sin(q.yaw) * az) + q.hz * Math.abs(Math.sin(q.yaw) * ax + Math.cos(q.yaw) * az);
      if (Math.abs((a.x - b.x) * ax + (a.z - b.z) * az) >= reach(a) + reach(b) - slack) return false;
    }
  }
  return true;
}
const boxOfMatrix = (m: Matrix4, g: BufferGeometry | null): Box => {
  const e = m.elements;
  const lo = g ? (g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox!)).min : { x: -0.5, y: -0.5, z: -0.5 };
  const hi = g ? g.boundingBox!.max : { x: 0.5, y: 0.5, z: 0.5 };
  const c = new Vector3((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2).applyMatrix4(m);
  const h = [(hi.x - lo.x) / 2, (hi.y - lo.y) / 2, (hi.z - lo.z) / 2] as const;
  const sx = Math.hypot(e[0]!, e[2]!);
  const tall = h[0] * Math.abs(e[1]!) + h[1] * Math.abs(e[5]!) + h[2] * Math.abs(e[9]!);
  const yaw = Math.atan2(-e[2]!, e[0]!);
  const depth = h[1] * Math.hypot(e[4]!, e[6]!) + h[2] * Math.hypot(e[8]!, e[10]!);
  return { x: c.x, z: c.z, hx: h[0] * sx, hz: depth, yaw, y0: c.y - tall, y1: c.y + tall };
};
function assertApart(own: readonly { site: CraftSite; y: number }[], others: readonly { name: string; box: Box }[]): void {
  const cells = new Map<string, { name: string; box: Box }[]>();
  const key = (x: number, z: number): string => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
  for (const o of others) {
    const r = Math.hypot(o.box.hx, o.box.hz);
    for (let x = Math.floor((o.box.x - r) / 8); x <= Math.floor((o.box.x + r) / 8); x++) {
      for (let z = Math.floor((o.box.z - r) / 8); z <= Math.floor((o.box.z + r) / 8); z++) {
        const k = `${x},${z}`;
        const l = cells.get(k);
        if (l) l.push(o);
        else cells.set(k, [o]);
      }
    }
  }
  for (const { site, y } of own) {
    const box = siteBox(site, y);
    const seen = new Set(PRINTS.get(site.id)!.map(([x, z]) => key(x, z)));
    for (const k of seen) for (const o of cells.get(k) ?? []) assert.equal(overlap(box, o.box), false, `${site.id} cuts ${o.name}`);
  }
}

test('1. science_beophu_craft starts as an independent module and init() is idempotent', async () => {
  const h = harness();
  const mod = createModule(h.services) as ScienceBeophuCraftModule;
  assert.equal(mod.name, 'science_beophu_craft');
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
  assert.equal(mod.system!.placements.length, CRAFT_SITES.length, 'every placement finds its ground, wall or roof');
  mod.dispose();
});

test('2. the catalogue covers both districts with unique ids and every requested name', () => {
  assert.equal(new Set(CRAFT_SITES.map((s) => s.id)).size, CRAFT_SITES.length);
  assert.equal(SCIENCE_SITES.length + BEOPHU_SITES.length, CRAFT_SITES.length);
  const named = new Set(TOTEM_SITES.map((s) => TOTEM_NAMES[s.cell]!.ko));
  for (const name of ['공과대학', '정보대학', '이과대학', '하나스퀘어', '과학도서관', '애기능 동산', '창의관', '신공학관'] as const) assert.ok(named.has(name), name);
  assert.deepEqual(
    SHOP_SIGNS.map((s) => s.text),
    ['법후 24시 스터디카페', '복사·제본 30원', '고시식당 백반', '안암 원룸·오피스텔', '코인빨래방', '독서실', '김밥·라면', '카페 법후'],
  );
  for (let i = 0; i < SHOP_SIGNS.length; i++) assert.ok([...FASCIA_SITES, ...BLADE_SITES].filter((s) => s.cell === i).length >= 3, SHOP_SIGNS[i]!.text);
  assert.ok(FASCIA_SITES.length >= 24 && BLADE_SITES.length >= 24 && AC_SITES.length >= 40 && AWNING_SITES.length >= 24);
  assert.ok(SOLAR_SITES.length >= 100 && LOUVER_SITES.length >= 200 && SHADE_SITES.length >= 200 && BALUSTRADE_SITES.length >= 100);
});

test('3. every host is a real outline of world.json: university buildings in the north, ordinary houses behind the law school', () => {
  const campus = raw.areas.filter((a) => a.kind === 'university');
  for (const s of CRAFT_SITES) {
    if (s.kind === 'totem') continue;
    if (s.kind === 'balustrade') {
      assert.ok(holes.has(s.host!), `${s.id}: opening ${s.host}`);
      continue;
    }
    const b = buildings.get(s.host!);
    assert.ok(b, `${s.id}: building ${s.host}`);
    assert.equal(world.building(s.host as BuildingId)?.owner, 'city', `${s.id} hangs on a house another module draws`);
    const cx = b.ring.reduce((n, p) => n + p[0] / b.ring.length, 0);
    const cz = b.ring.reduce((n, p) => n + p[1] / b.ring.length, 0);
    if (s.district === 'science') assert.equal(b.kind, 'university', `${s.id} on ${b.name}`);
    else {
      assert.ok(!/university|college|school|library/.test(b.kind), `${s.id} on ${b.kind}`);
      assert.ok(!campus.some((a) => inRing(cx, cz, a.ring)), `${s.id} is on the campus`);
      assert.ok(cx > -115 && cx < 145 && cz > -655 && cz < -372, `${s.id} lies outside the lanes`);
    }
  }
});

test('4. every ground plan keeps 1.5 m to the edge of every way with drive = true', () => {
  let least = Infinity;
  for (const s of CRAFT_SITES) {
    const d = driveClearance(s);
    least = Math.min(least, d);
    assert.ok(d >= MIN_ROAD_CLEARANCE_M, `${s.id} keeps ${d.toFixed(2)} m`);
  }
  assert.ok(least < 10, 'the measurement has to see roads at all');
  assert.ok(MIN_ROAD_CLEARANCE_M >= 1.5);
});

test('5. nothing stands or hangs between 안암오거리 and 참살이길', () => {
  const b = OGEORI_CHAMSARI_BOX;
  for (const s of CRAFT_SITES) {
    for (const [x, z] of PRINTS.get(s.id)!) {
      assert.ok(x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ, s.id);
    }
  }
});

test('6. everything on a wall touches it, looks away from it and reaches out 0.65 m at most', () => {
  for (const s of CRAFT_SITES.filter((q) => WALL_KINDS.includes(q.kind))) {
    const w = wallOf(s);
    const e = EXTENTS[s.kind];
    assert.ok(w.distance <= 0.03, `${s.id} is ${w.distance.toFixed(3)} m off the wall of ${s.host}`);
    assert.ok(e.front + w.distance <= MAX_PROTRUSION_M + 0.005, `${s.id} reaches ${e.front} m`);
    const half = e.halfW * s.scaleX;
    assert.ok(w.u >= half - 0.05 && w.u <= w.length - half + 0.05, `${s.id} goes past the end of its wall`);
    for (const [x, z] of PRINTS.get(s.id)!) assert.ok(index.buildingDistance(x, z, 4, s.host!) > 0, `${s.id} enters the next house`);
  }
});

test('7. everything over a lane hangs 2.6 m above the ground or more, below the roof of its house', () => {
  for (const s of BEOPHU_SITES) {
    const head = s.y! - groundBelow(s);
    assert.ok(head >= MIN_HEAD_CLEARANCE_M, `${s.id} leaves ${head.toFixed(2)} m`);
    assert.ok(s.y! + EXTENTS[s.kind].height <= buildings.get(s.host!)!.roofY + 0.05, `${s.id} stands over the roof`);
  }
  for (const s of [...LOUVER_SITES, ...SHADE_SITES]) {
    assert.ok(s.y! - groundBelow(s) >= MIN_HEAD_CLEARANCE_M, `${s.id} leaves ${(s.y! - groundBelow(s)).toFixed(2)} m`);
    assert.ok(s.y! + EXTENTS[s.kind].height * s.scaleY <= buildings.get(s.host!)!.roofY, `${s.id} stands over the roof`);
  }
});

test('8. people keep 1.8 m: free of houses in front of every sign, and all around every totem', () => {
  for (const s of BEOPHU_SITES) {
    const e = EXTENTS[s.kind];
    for (const u of [-e.halfW, 0, e.halfW]) {
      for (let d = 0.2; d <= MIN_PASSAGE_M + 1e-6; d += 0.2) {
        const [x, z] = pointOf(s, u, e.front + d);
        assert.ok(index.buildingDistance(x, z, 4, s.host!) > 0, `${s.id} faces a wall ${d.toFixed(1)} m away`);
      }
    }
  }
  for (const s of TOTEM_SITES) {
    for (const [x, z] of PRINTS.get(s.id)!) {
      assert.ok(index.buildingDistance(x, z, 6) >= MIN_PASSAGE_M, `${s.id} narrows the way along a building`);
      assert.equal(index.inHole(x, z, MIN_PASSAGE_M), false, `${s.id} stands at an opening`);
    }
    const e = EXTENTS.totem;
    assert.ok(index.estimateSidewalkPassage(s.x, s.z, e.halfW, e.front, s.yaw) >= MIN_PASSAGE_M, s.id);
  }
});

test('9. totems stand on level open ground of the campus and close to what they name', () => {
  const near: Readonly<Record<string, readonly string[]>> = {
    공과대학: ['26628705'], 정보대학: ['394374373'], 이과대학: ['26628702'],
    과학도서관: ['26628700'], 창의관: ['26628706'], 신공학관: ['448707045'],
  };
  for (const s of TOTEM_SITES) {
    const hs = PRINTS.get(s.id)!.map(([x, z]) => world.terrainHeight(x, z));
    assert.ok(Math.max(...hs) - Math.min(...hs) <= SKIRT_M - 0.1, `${s.id} stands on a slope`);
    assert.ok(index.onCampus(s.x, s.z), `${s.id} is off the campus`);
    const { ko } = TOTEM_NAMES[s.cell]!;
    const ids = near[ko];
    if (ids) assert.ok(Math.min(...ids.map((id) => ringDistance(s.x, s.z, buildings.get(id)!.ring))) <= 30, `${ko} is too far from its building`);
    else if (ko === '하나스퀘어') assert.ok(Math.min(...['hana_west', 'hana_east'].map((id) => ringDistance(s.x, s.z, holes.get(id)!))) <= 30, `${ko} is too far from its halls`);
    else {
      const hill = world.areas.find((a) => a.name === '애기능동산')!;
      assert.ok(inRing(s.x, s.z, hill.ring) || ringDistance(s.x, s.z, hill.ring) <= 12, `${ko} is too far from the hill`);
    }
  }
});

test('10. photovoltaic tables lie flat on real roofs, a metre inside the edge, and face the south', async () => {
  const h = harness();
  const mod = await started(h);
  const y = new Map(mod.system!.placements.map((p) => [p.site.id, p.y]));
  for (const s of SOLAR_SITES) {
    const b = buildings.get(s.host!)!;
    for (const [x, z] of PRINTS.get(s.id)!) {
      assert.ok(inRing(x, z, b.ring), `${s.id} hangs over the edge of ${b.name}`);
      assert.ok(!b.holes.some((r) => inRing(x, z, r)), `${s.id} covers a courtyard`);
    }
    assert.ok(ringDistance(...pointOf(s, 0, 0), b.ring) >= 2, s.id);
    assert.ok(Math.cos(s.yaw) > 0.7, `${s.id} looks away from the sun`);
    assert.ok(Math.abs(y.get(s.id)! - b.roofY) < 0.01, `${s.id} floats`);
  }
  assert.ok(new Set(SOLAR_SITES.map((s) => s.host)).size >= 10);
  mod.dispose();
});

test('11. glass panels follow the edge of the openings in the plaza, end to end, without closing a stair', () => {
  for (const s of BALUSTRADE_SITES) {
    const ring = holes.get(s.host!)!;
    assert.ok(ringDistance(s.x, s.z, ring) <= 0.7, `${s.id} left the edge of ${s.host}`);
    // Away from the opening, onto the deck.
    assert.equal(inRing(...pointOf(s, 0, 0.8), ring), false, `${s.id} looks into the opening`);
    assert.equal(inRing(...pointOf(s, 0, -0.9), ring), true, `${s.id} has no opening behind it`);
    const kerb = s.y! - world.terrainHeight(...pointOf(s, 0, 1.2));
    assert.ok(kerb > 0.1 && kerb < 1.6, `${s.id} kerb ${kerb.toFixed(2)} m`);
    assert.ok(s.scaleX > 0.5 && s.scaleX < 1.65);
  }
  const length = BALUSTRADE_SITES.reduce((n, s) => n + s.scaleX * PANEL.length, 0);
  assert.ok(length > 250, `${length.toFixed(0)} m`);
  // The head of a stair is open on its short side at street level.
  for (const id of ['science_stair1', 'science_stair3']) {
    const ring = holes.get(id)!;
    const open = ring.filter((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      return !BALUSTRADE_SITES.some((s) => s.host === id && segmentDistance(s.x, s.z, a, b) < 0.7 && ringDistance(s.x, s.z, [a, b]) < 0.7);
    });
    assert.ok(open.length >= 1, `${id} is fenced on all sides`);
  }
});

test('12. the placements of this module do not cut each other', async () => {
  const h = harness();
  const mod = await started(h);
  const all = mod.system!.placements;
  for (const p of all) assertApart([p], all.filter((q) => q !== p && Math.hypot(q.site.x - p.site.x, q.site.z - p.site.z) < 6).map((q) => ({ name: q.site.id, box: siteBox(q.site, q.y) })));
  mod.dispose();
});

test('13. nothing cuts what campus_arch_detail and landmark_craft hang on the same buildings', async () => {
  const h = harness();
  const mod = await started(h);
  const own = mod.system!.placements;
  const hosts = new Set(SCIENCE_SITES.map((s) => s.host));
  const parts = buildModernDetails(classifyCampusBuildings(world), world) as unknown as Record<string, readonly InstanceRecord[]>;
  const arch = Object.entries(parts).flatMap(([name, list]) => list.filter((r) => hosts.has(r.buildingId)).map((r) => ({ name: `campus_arch_detail ${name}`, box: boxOfMatrix(r.matrix, null) })));
  assert.ok(arch.length > 1000);
  assertApart(own.filter((p) => p.site.district === 'science'), arch);

  const scene = new Scene();
  const landmark = createLandmarkCraft({ ...h.services, scene } as Services);
  await landmark.init();
  const m = new Matrix4();
  const craft: { name: string; box: Box }[] = [];
  scene.traverse((o) => {
    if (!(o instanceof InstancedMesh)) return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      craft.push({ name: o.name, box: boxOfMatrix(m, o.geometry) });
    }
  });
  assert.ok(craft.length > 200);
  assertApart(own, craft);
  landmark.dispose();
  mod.dispose();
});

test('14. nothing cuts the stands of beophu_district, the flora or the glass halls, and interaction spots stay free', async () => {
  const h = harness();
  const mod = await started(h);
  const own = mod.system!.placements;
  const stands = STANDS.map((q) => {
    const [x0, x1, z0, z1, tall] = boxOf(q);
    const [x, z] = standToGame(q, (x0 + x1) / 2, (z0 + z1) / 2);
    const [fx, fz] = standToGame(q, 0, modelOf(q).on === 'wall' ? 0.35 : 0);
    const y = (world.ground(fx, fz)?.y ?? world.terrainHeight(fx, fz)) + q.lift + (q.up ?? 0);
    return { name: q.id, box: { x, z, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, yaw: q.turn, y0: y, y1: y + tall } };
  });
  assertApart(own, stands);
  for (const s of TOTEM_SITES) {
    for (const q of STANDS) assert.ok(Math.hypot(q.x - s.x, q.z - s.z) >= 3, `${s.id} and ${q.id}`);
    for (const site of HANA_SITES) assert.ok(distanceTo(site, s.x, s.z) >= 0 && !raw.buildings.some((b) => site.buildingIds.includes(b.id) && inRing(s.x, s.z, b.ring)), s.id);
    for (const f of SCIENCE_PLAZA.floors.filter((q) => q.id !== 'base')) {
      const sin = Math.sin(SCIENCE_PLAZA.yaw);
      const cos = Math.cos(SCIENCE_PLAZA.yaw);
      const ring = f.ring.map(([x, z]): P2 => [SCIENCE_PLAZA.origin[0]! + x! * cos + z! * sin, SCIENCE_PLAZA.origin[2]! - x! * sin + z! * cos]);
      assert.equal(inRing(s.x, s.z, ring), false, `${s.id} stands in ${f.id}`);
    }
  }
  for (const s of CRAFT_SITES.filter((q) => q.kind === 'totem' || q.district === 'beophu')) {
    for (const p of allInteractionPoints()) assert.ok(Math.hypot(p.at[0] - s.x, p.at[1] - s.z) >= 2, `${s.id} and ${p.id}`);
    for (const f of FLORA_SITES) assert.ok(Math.hypot(f.x - s.x, f.z - s.z) >= 2, `${s.id} and ${f.id}`);
  }
  mod.dispose();
});

test('15. the budget holds: ten InstancedMeshes, no point light, no shadow, no collider', async () => {
  const h = harness();
  const mod = await started(h);
  const s = mod.system!.stats();
  assert.ok(s.drawCalls <= MAX_DRAW_CALLS && MAX_DRAW_CALLS <= 10, `${s.drawCalls} draw calls`);
  assert.equal(s.pointLightCount, 0);
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.ok(!(o as { isLight?: boolean }).isLight, o.name);
    if (!(o as { isMesh?: boolean }).isMesh) return;
    meshes++;
    assert.ok(o instanceof InstancedMesh, o.name);
    assert.equal(o.castShadow, false, o.name);
  });
  assert.equal(meshes, s.drawCalls);
  mod.frame!.stream!(FRAME);
  mod.frame!.animate!(FRAME);
  assert.deepEqual(h.physicsCalls, []);
  assert.equal(s.colliderCount, 0);
  // The densest spots of both districts.
  for (const [x, z] of [[-700, 560], [-780, 430], [20, -520], [-30, -470]] as const) {
    mod.system!.updateCulling(x, z);
    assert.ok(mod.system!.stats().visibleTriangles <= 60_000, `${mod.system!.stats().visibleTriangles} triangles at ${x}, ${z}`);
  }
  mod.dispose();
});

test('16. every mesh stays within the eight vertex buffers WebGPU guarantees', async () => {
  const mod = await started(harness());
  for (const m of mod.system!.meshes) {
    const buffers = Object.keys(m.geometry.attributes).length + 1 /* matrix */ + (m.instanceColor ? 1 : 0);
    assert.ok(buffers <= 8, `${m.name} needs ${buffers}`);
  }
  mod.dispose();
});

test('17. signs and lamps follow environment.night through the emissive picture', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  assert.equal(sys.stats().emissiveStrength, EMISSIVE_DAY);
  let before = sys.emissiveStrength;
  for (const night of [0.25, 0.5, 1]) {
    h.environment.night = night;
    mod.frame!.animate!(FRAME);
    assert.equal(sys.nightFactor, night);
    assert.ok(sys.emissiveStrength > before);
    before = sys.emissiveStrength;
  }
  assert.ok(Math.abs(before - EMISSIVE_NIGHT) < 1e-9 && EMISSIVE_NIGHT > EMISSIVE_DAY * 20);
  for (const k of ['science', 'beophu'] as const) {
    assert.ok(sys.materials[k].emissiveNode, k);
    assert.notEqual(sys.atlases[k].glow, sys.atlases[k].colour);
  }
  for (const [raw_, want] of [[Number.NaN, 0], [-1, 0], [7, 1], [0, 0]] as const) {
    h.environment.night = raw_;
    mod.frame!.animate!(FRAME);
    assert.equal(sys.nightFactor, want);
  }
  mod.dispose();
});

test('18. culling keeps exactly what lies within 140 m on the ground plane, with matching names and bounds', async () => {
  assert.equal(CULL_DISTANCE_M, 140);
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const m = new Matrix4();
  const p = new Vector3();
  for (const [x, z] of [[-676, 480], [-780, 330], [20, -520], [100, -450]] as const) {
    // Height does not count.
    h.camera.position.set(x, 300, z);
    mod.frame!.stream!(FRAME);
    const want = CRAFT_SITES.filter((s) => Math.hypot(s.x - x, s.z - z) <= CULL_DISTANCE_M).map((s) => s.id).sort();
    assert.ok(want.length > 20);
    assert.deepEqual(sys.visiblePlacements().map((q) => q.site.id).sort(), want);
    for (const mesh of sys.meshes) {
      const cells = mesh.geometry.getAttribute('aCell');
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        p.setFromMatrixPosition(m);
        assert.ok(Math.hypot(p.x - x, p.z - z) <= CULL_DISTANCE_M + 0.01, mesh.name);
        assert.ok(mesh.boundingSphere!.containsPoint(p), `${mesh.name} bounds miss an instance`);
        if (!/totem|fascia|blade/.test(mesh.name)) continue;
        // After compaction every sign still carries its own lettering.
        const site = CRAFT_SITES.find((s) => mesh.name.includes(s.kind) && Math.abs(s.x - p.x) < 1e-3 && Math.abs(s.z - p.z) < 1e-3 && (s.y === undefined || Math.abs(s.y - p.y) < 1e-3))!;
        const c = (site.kind === 'totem' ? totemCell : site.kind === 'fascia' ? fasciaCell : bladeCell);
        assert.ok(Math.abs(cells.getX(i) - (c(site.cell).x - c(0).x) / ATLAS_W) < 1e-6 && Math.abs(cells.getY(i) - (c(site.cell).y - c(0).y) / ATLAS_H) < 1e-6, site.id);
      }
    }
  }
  h.camera.position.set(900, 5, 900);
  mod.frame!.stream!(FRAME);
  assert.equal(sys.stats().visibleDrawCalls, 0);
  assert.ok(sys.meshes.every((q) => !q.visible));
  h.camera.position.set(-676, 5, 480);
  mod.frame!.stream!(FRAME);
  assert.ok(sys.stats().visibleInstances > 100, 'things must come back');
  mod.dispose();
});

test('19. buffers are uploaded only when the visible set changes', async () => {
  const h = harness();
  const mod = await started(h);
  const versions = (): number[] => mod.system!.meshes.map((q) => q.instanceMatrix.version);
  const before = versions();
  mod.frame!.stream!(FRAME);
  h.camera.position.x += 0.001;
  mod.frame!.stream!(FRAME);
  assert.deepEqual(versions(), before);
  h.camera.position.set(20, 5, -520);
  mod.frame!.stream!(FRAME);
  assert.notDeepEqual(versions(), before);
  mod.dispose();
});

test('20. shapes are finite, stay within the extents the placements were measured with, and are light', () => {
  const list: readonly (readonly [() => BufferGeometry, CraftKind])[] = [
    [buildTotem, 'totem'], [buildSolarTable, 'solar'], [buildLouverFin, 'louver'], [buildSunshade, 'shade'], [buildBalustradeFrame, 'balustrade'],
    [buildBalustradeGlass, 'balustrade'], [buildFasciaSign, 'fascia'], [buildBladeSign, 'blade'], [buildAcUnit, 'ac_unit'], [buildAwning, 'awning'],
  ];
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (const [make, kind] of list) {
    const g = make();
    const e = EXTENTS[kind];
    for (const [name, at] of Object.entries(g.attributes)) for (const v of at.array) assert.ok(Number.isFinite(v), `${g.name}.${name}`);
    const box = g.boundingBox!;
    const eps = 1e-4;
    assert.ok(box.min.x >= -e.halfW - eps && box.max.x <= e.halfW + eps, `${g.name} width ${box.min.x} ${box.max.x}`);
    assert.ok(box.min.z >= -e.back - eps && box.max.z <= e.front + eps, `${g.name} depth ${box.min.z} ${box.max.z}`);
    assert.ok(box.min.y >= (kind === 'totem' ? -SKIRT_M : -0.011) - eps && box.max.y <= e.height + eps, `${g.name} height ${box.min.y} ${box.max.y}`);
    assert.ok(g.index!.count / 3 <= 200, `${g.name} has ${g.index!.count / 3} triangles`);
    // Corners run the way their normals say, so that no face is seen from behind.
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    for (let i = 0; i < g.index!.count; i += 3) {
      const [p, q, r] = [g.index!.getX(i), g.index!.getX(i + 1), g.index!.getX(i + 2)];
      a.fromBufferAttribute(pos, p);
      b.fromBufferAttribute(pos, q).sub(a);
      c.fromBufferAttribute(pos, r).sub(a);
      assert.ok(b.cross(c).dot(a.fromBufferAttribute(nor, p)) > 0, `${g.name} triangle ${i / 3}`);
    }
    g.dispose();
  }
  const solar = buildSolarTable();
  const nor = solar.getAttribute('normal');
  assert.ok(nor.getY(0) > 0.9 && nor.getZ(0) > 0.3, 'modules look up and to the front');
  solar.dispose();
});

test('21. both atlases are painted at 2048 x 1024 with every name, the night pictures at half that size', async () => {
  const canvases: { w: number; h: number; texts: string[] }[] = [];
  class FakeCanvas {
    width: number;
    height: number;
    readonly log: { w: number; h: number; texts: string[] };
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
      this.log = { w, h, texts: [] };
      canvases.push(this.log);
    }
    getContext(): unknown {
      const { texts } = this.log;
      return new Proxy({}, { get: (_t, k) => (k === 'fillText' ? (t: string) => { texts.push(t); } : () => undefined), set: () => true });
    }
  }
  const holder = globalThis as { OffscreenCanvas?: unknown };
  const had = holder.OffscreenCanvas;
  holder.OffscreenCanvas = FakeCanvas;
  try {
    const mod = await started(harness());
    mod.dispose();
  } finally {
    if (had === undefined) delete holder.OffscreenCanvas;
    else holder.OffscreenCanvas = had;
  }
  assert.equal(canvases.length, 4);
  assert.deepEqual(canvases.map((c) => [c.w, c.h]), [[2048, 1024], [2048 * GLOW_SCALE, 1024 * GLOW_SCALE], [2048, 1024], [2048 * GLOW_SCALE, 1024 * GLOW_SCALE]]);
  for (const c of canvases.slice(0, 2)) {
    const written = c.texts.join('');
    for (const n of TOTEM_NAMES) assert.ok(written.includes(n.ko.replace(' ', '')) && c.texts.includes(n.en), n.ko);
  }
  for (const c of canvases.slice(2)) for (const s of SHOP_SIGNS) assert.ok(c.texts.includes(s.text) && s.tall.every((t) => c.texts.includes(t)), s.text);
  // Cells stay on the sheet and apart.
  const cells = [...SHOP_SIGNS.keys()].flatMap((i) => [fasciaCell(i), bladeCell(i)]);
  cells.forEach((q, i) => {
    assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= ATLAS_W && q.y + q.h <= ATLAS_H);
    for (const r of cells.slice(i + 1)) assert.ok(q.x + q.w <= r.x || r.x + r.w <= q.x || q.y + q.h <= r.y || r.y + r.h <= q.y);
  });
});

test('22. dispose() frees every resource once, detaches the group and may be repeated', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const freed = new Map<object, number>();
  const resources = [...sys.meshes, ...sys.meshes.map((q) => q.geometry), ...Object.values(sys.materials), ...Object.values(sys.atlases).flatMap((a) => [a.colour, a.glow])];
  assert.equal(new Set(resources).size, 10 + 10 + 3 + 4);
  for (const r of resources) (r as { addEventListener(type: 'dispose', f: () => void): void }).addEventListener('dispose', () => freed.set(r, (freed.get(r) ?? 0) + 1));
  mod.dispose();
  mod.dispose();
  sys.dispose();
  assert.equal(freed.size, resources.length);
  assert.ok([...freed.values()].every((n) => n === 1));
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed);
  mod.frame!.stream!(FRAME);
  mod.frame!.animate!(FRAME);
  await mod.init();
  assert.equal(h.scene.children.length, 1, 'the module can start again');
  mod.dispose();
});

test('23. the wiring adds one import and one entry right after campusFlora', () => {
  const importLine = "import { createModule as scienceBeophuCraft } from '../places/science_beophu_craft/module.ts';";
  const mods = readFileSync(new URL('src/app/modules.ts', ROOT_URL), 'utf8');
  const patchUrl = new URL('patches/w9_science_beophu_craft_wiring.patch', ROOT_URL);
  if (mods.includes('scienceBeophuCraft')) {
    assert.ok(mods.includes(importLine));
    assert.match(mods, /campusFlora, (?:campusAutumnCarpet, )?scienceBeophuCraft,/);
  } else assert.ok(existsSync(patchUrl), 'the module is neither wired nor is there a patch for it');
  if (!existsSync(patchUrl)) return;
  const lines = readFileSync(patchUrl, 'utf8').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++'));
  const removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('---'));
  assert.equal(added.length, 2);
  assert.equal(removed.length, 1);
  assert.equal(added[0], `+${importLine}`);
  assert.equal(added[1]!.slice(1).replace('campusFlora, scienceBeophuCraft,', 'campusFlora,'), removed[0]!.slice(1));
});

test('24. the totem of 아산이학관 stands beside the entrance steps and leaves the way to the door free', () => {
  const ix = new CityIndex(cityData(world, []));
  // The steps are planned here by the code of the city that draws them.
  const plan = planBuilding(ix, ix.byId.get('26628702' as BuildingId)!);
  const { f } = plan.campus!.front;
  const porch = planPorch(ix, plan, plan.campus!, plan.campus!.front)!;
  assert.ok(porch.steps.length > 0);
  const totem = TOTEM_SITES.find((s) => TOTEM_NAMES[s.cell]!.ko === '이과대학')!;
  for (const [x, z] of PRINTS.get(totem.id)!) assert.equal(beforeDoor(ix, x, z, 0), false, `${totem.id} blocks an entrance`);
  const aside = Math.min(...PRINTS.get(totem.id)!.map(([x, z]) => Math.abs((x - f.x) * f.rx + (z - f.z) * f.rz - porch.u)));
  const cheek = porch.width / 2 + 0.65; // Outer face of the low walls beside the steps, see buildPorch.
  assert.ok(aside >= cheek + 1, `${totem.id} is ${(aside - cheek).toFixed(2)} m beside the steps`);
  assert.ok(driveClearance(totem) >= 2, `${totem.id} moved towards the road`);
});

test('25. none of the ten totems stands in the ground in front of any entrance', () => {
  const ix = new CityIndex(cityData(world, []));
  const blocks = (s: CraftSite, spare: number): boolean => footprint(s).some(([x, z]) => beforeDoor(ix, x, z, spare));
  assert.equal(TOTEM_SITES.length, 10);
  assert.equal(TOTEM_SITES.length, TOTEM_ROWS.length);
  for (const s of TOTEM_SITES) assert.equal(blocks(s, 0), false, s.id + ' blocks an entrance');

  // The same measurement has to find the four that did block one, or it proves nothing.
  const surveyed = TOTEM_SITES.map((s, i): CraftSite => ({ ...s, x: TOTEM_ROWS[i]![1], z: TOTEM_ROWS[i]![2] }));
  assert.deepEqual(surveyed.filter((s) => blocks(s, 0)).map((s) => s.id), ['totem_002', 'totem_003', 'totem_009', 'totem_010']);

  for (const id of ['totem_002', 'totem_009', 'totem_010']) {
    const s = TOTEM_SITES.find((q) => q.id === id)!;
    const from = surveyed.find((q) => q.id === id)!;
    assert.equal(blocks(s, 0.5), false, id + ' keeps less than half a metre to the entrance');
    assert.ok(Math.hypot(s.x - from.x, s.z - from.z) <= 5, id + ' went too far from its door');
    assert.ok(driveClearance(s) >= 2, id + ' moved towards the road');
    assert.ok(PRINTS.get(id)!.every(([x, z]) => pathDistance(ix, x, z) > 0.5), id + ' stands on a footway');
  }
});
