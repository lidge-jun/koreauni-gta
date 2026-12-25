/** GameModule anam_night_lanterns against the real map, the wires, trees and roofs of the city and the modules that hang things nearby. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { Color, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry, MeshStandardNodeMaterial, Node } from 'three/webgpu';
import type { Out } from '../../src/city/buildings/parts.ts';
import type { CityIndex } from '../../src/city/core/data.ts';
import { Builder, seeded } from '../../src/city/core/geo.ts';
import { polesOf } from '../../src/city/props/lanterns.ts';
import { treesOf } from '../../src/city/props/plants.ts';
import { buildDrops, buildPole, buildSpan } from '../../src/city/props/street.ts';
import { TREES } from '../../src/city/props/trees.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import {
  AMBER, AnamNightLanternSystem, ANCHOR_GAP_M, BARE_END_M, buildSpans, CABLE_RADIUS_M, CREAM, createAnamNightLanterns, createModule, CRIMSON, CULL_DISTANCE_M, dip, DISTRICT_LABELS, GLOW_FROM, GLOW_FULL,
  glowOf, groundY, HANG_SIZE, KERB_HEIGHT_M, LANTERN_SPANS, MAX_ANCHOR_GAP_M, MAX_DRAW_CALLS, MAX_SWAY_M, MIN_BUILDING_HEIGHT_M, MIN_CLEARANCE_M, MODULE_NAME, placeSpan, placeSpans, PLATE, SWAY, SWAY_LOOP_S,
  swayWeight,
} from '../../src/places/anam_night_lanterns/index.ts';
import type { AnamNightLanternsModule, LanternDistrict, LanternSpan, PlacedSpan } from '../../src/places/anam_night_lanterns/index.ts';
import { BLADE, BLADE_HALF, BLADE_REACH, bladeBottom, BLADES } from '../../src/places/anam_signage_craft/index.ts';
import { buildFestivalLayout } from '../../src/places/campus_festival/layout.ts';
import { OGEORI_CHAMSARI_BOX } from '../../src/places/landmark_craft/clearance.ts';
import { catenaryDip, sampleSpanGroundRange, STRING_LIGHT_SPANS } from '../../src/places/night_campus/sites.ts';
import { campusKeepOut } from '../../src/places/skyline_craft/keepout.ts';
import { planSkyline, SIZES } from '../../src/places/skyline_craft/layout.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
type P2 = readonly [number, number];
let city: CityIndex | null = null;
const index = (): CityIndex => (city ??= loadIndex(world));

// ---- geometry of the map, written out here so that the module does not check itself

function inRing(x: number, z: number, ring: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[j]!;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
function toSegment(x: number, z: number, a: P2, b: P2): number {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const q = dx * dx + dz * dz;
  const t = q > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / q)) : 0;
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}
const toEdge = (x: number, z: number, ring: readonly P2[]): number => ring.reduce((d, a, i) => Math.min(d, toSegment(x, z, a, ring[(i + 1) % ring.length]!)), Infinity);
/** The nearest wall of a house: distance and outward direction, found by trying both sides. */
function wallOf(x: number, z: number, ring: readonly P2[]): { d: number; n: P2; end: number } {
  let best = { d: Infinity, n: [0, 0] as P2, end: 0 };
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const d = toSegment(x, z, a, b);
    if (d >= best.d) return;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n: P2 = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const out = inRing(mid[0] + n[0] * 0.02, mid[1] + n[1] * 0.02, ring) ? -1 : 1;
    best = { d, n: [n[0] * out, n[1] * out], end: Math.min(Math.hypot(x - a[0], z - a[1]), Math.hypot(x - b[0], z - b[1])) };
  });
  return best;
}
const houseOf = (id: string): (typeof file.buildings)[number] => { const b = file.buildings.find((q) => q.id === id); assert.ok(b, 'no house ' + id); return b; };
const PLACED = placeSpans(world);
const ENDS = PLACED.flatMap((p) => ([0, 1] as const).map((i) => ({ p, i, at: i === 0 ? p.span.a : p.span.b, house: houseOf(p.span.houses[i]), yaw: p.span.yaws[i] })));

interface Dot { readonly p: PlacedSpan; readonly x: number; readonly y: number; readonly z: number; /** half width of the wind here */ readonly wind: number }
/** Every vertex that is drawn, by string. */
const DOTS: Dot[] = [];
const BUILT = buildSpans(PLACED);
for (const { geometry, runs } of [BUILT.frame, BUILT.lights]) {
  const [at, sway, list] = [geometry.getAttribute('position'), geometry.getAttribute('aSway'), geometry.index!];
  runs.forEach(({ start, count }, i) => {
    for (const v of new Set(Array.from({ length: count }, (_, k) => list.getX(start + k)))) DOTS.push({ p: PLACED[i]!, x: at.getX(v), y: at.getY(v), z: at.getZ(v), wind: Math.hypot(sway.getX(v), sway.getY(v)) * MAX_SWAY_M });
  });
}
/** Points where a vertex can be: at rest and at both ends of its way. The wind blows square to the string. */
const reach = ({ p, x, z, wind }: Dot): P2[] => (wind < 1e-6 ? [[x, z]] : [-1, 0, 1].map((k): P2 => [x - p.dir[1] * wind * k, z + p.dir[0] * wind * k]));

interface Harness { readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly environment: Record<string, unknown>; readonly touched: string[] }
function harness(x = -417, z = 330): Harness {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 2000);
  camera.position.set(x, 20, z);
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0, timeScale: 1 };
  const touched: string[] = [];
  const never = (what: string): unknown => new Proxy({}, { get: (_t, k) => { touched.push(what + '.' + String(k)); return () => undefined; }, set: (_t, k) => { touched.push(what + '.' + String(k)); return true; } });
  const services = { world, scene, camera, environment, physics: never('physics'), assets: never('assets'), hud: never('hud'), input: never('input'), events: never('events'), places: never('places'), entities: never('entities'), save: never('save') } as unknown as Services;
  return { services, scene, camera, environment, touched };
}
async function started(h: Harness): Promise<AnamNightLanternsModule> {
  const mod = createAnamNightLanterns(h.services);
  await mod.init();
  return mod;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };

/** Works out a shader expression for one vertex, so that the tests read what the graphics card will do. */
type Num = readonly number[];
interface AnyNode { readonly type?: string; readonly constructor: { readonly name: string }; readonly op?: string; readonly method?: string; readonly components?: string; readonly value?: unknown; readonly name?: string | null; readonly _attributeName?: string; readonly node?: AnyNode; readonly nodes?: AnyNode[]; readonly aNode?: AnyNode; readonly bNode?: AnyNode; readonly cNode?: AnyNode }
function shade(node: unknown, attributes: Readonly<Record<string, Num>>): Num {
  const run = (n: AnyNode): Num => {
    const each = (f: (...v: number[]) => number, ...args: (AnyNode | undefined)[]): Num => {
      const v = args.map((a) => run(a!));
      return Array.from({ length: Math.max(...v.map((q) => q.length)) }, (_, i) => f(...v.map((q) => q[q.length === 1 ? 0 : i]!)));
    };
    const kind = n.constructor.name;
    if (kind === 'AttributeNode') return attributes[n._attributeName!]!;
    if (kind === 'VaryingNode' || kind === 'SubBuildNode' || kind === 'ConvertNode') return run(n.node!);
    if (kind === 'UniformNode' || kind === 'ConstNode') return typeof n.value === 'number' ? [n.value] : (n.value as { toArray(): number[] }).toArray();
    if (kind === 'SplitNode') { const v = run(n.node!); return [...n.components!].map((c) => v['xyzw'.indexOf(c)]!); }
    if (kind === 'JoinNode') return n.nodes!.flatMap(run);
    if (kind === 'OperatorNode') return each({ '+': (a: number, b: number) => a + b, '-': (a: number, b: number) => a - b, '*': (a: number, b: number) => a * b, '/': (a: number, b: number) => a / b }[n.op!]!, n.aNode, n.bNode);
    if (kind === 'MathNode') {
      const { aNode: a, bNode: b, cNode: c } = n;
      const step = (e: number, f: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - e) / (f - e))); return t * t * (3 - 2 * t); };
      switch (n.method) {
        case 'length': return [Math.hypot(...run(a!))];
        case 'dot': { const [p, q] = [run(a!), run(b!)]; return [p.reduce((s, v, i) => s + v * q[i]!, 0)]; }
        case 'fwidth': return run(a!).map(() => 0);
        case 'mix': return each((p, q, t) => p * (1 - t) + q * t, a, b, c);
        case 'smoothstep': return each(step, a, b, c);
        case 'step': return each((e, x) => (x < e ? 0 : 1), a, b);
        case 'clamp': return each((x, lo, hi) => Math.min(hi, Math.max(lo, x)), a, b, c);
        case 'pow': return each(Math.pow, a, b);
        case 'negate': return each((x) => -x, a);
        case 'fract': return each((x) => x - Math.floor(x), a);
        case 'sin': case 'abs': case 'exp': return each(Math[n.method], a);
      }
      throw new Error('no rule for ' + n.method);
    }
    // Normal and direction to the eye: the surface is seen face on.
    if (n.name === 'normalView' || kind === 'ShaderCallNodeInternal') return [0, 0, 1];
    throw new Error('no rule for ' + kind);
  };
  return run(node as AnyNode);
}
const valuesAt = (g: BufferGeometry, i: number): Record<string, Num> => Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, Array.from({ length: a.itemSize }, (_, c) => a.getComponent(i, c))]));
const layer = (mod: AnamNightLanternsModule, name: 'frame' | 'lights'): Mesh<BufferGeometry, MeshStandardNodeMaterial> => mod.system!.meshes.find((m) => m.name === MODULE_NAME + '.' + name)!;

test('1. the module starts on its own and init() is idempotent', async () => {
  const h = harness();
  const mod = createModule(h.services) as AnamNightLanternsModule;
  assert.equal(mod.name, 'anam_night_lanterns');
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.length, 1);
  const root = h.scene.children[0]!;
  assert.deepEqual([root.name, root.type, ...root.position.toArray()], ['anam_night_lanterns', 'Group', 0, 0, 0]);
  assert.equal(mod.system!.placements.length, LANTERN_SPANS.length, 'every string finds its ground');
  mod.dispose();
});

test('2. twelve strings: six over 참살이길, four behind the law school, two at the way into 고대앞', () => {
  const count = (d: LanternDistrict): number => LANTERN_SPANS.filter((s) => s.district === d).length;
  assert.deepEqual([LANTERN_SPANS.length, count('chamsari'), count('beophu'), count('godae_ap')], [12, 6, 4, 2]);
  assert.equal(new Set(LANTERN_SPANS.map((s) => s.id)).size, 12);
  assert.equal(new Set(LANTERN_SPANS.map((s) => s.label)).size, 12);
  assert.deepEqual(Object.keys(DISTRICT_LABELS).sort(), ['beophu', 'chamsari', 'godae_ap']);
  const box: Readonly<Record<LanternDistrict, readonly [number, number, number, number]>> = { chamsari: [-430, 225, -400, 565], beophu: [-110, -700, 200, -430], godae_ap: [-385, 210, -325, 300] };
  for (const s of LANTERN_SPANS) for (const [x, z] of [s.a, s.b]) { const b = box[s.district]; assert.ok(x > b[0] && z > b[1] && x < b[2] && z < b[3], s.id); }
  assert.ok(LANTERN_SPANS.some((s) => s.street === '종암로5길') && LANTERN_SPANS.some((s) => s.street.startsWith('북악산로')));
});

test('3. every string crosses the drivable street it is named after, and all of 참살이길 is 고려대로24길', () => {
  const side = (p: P2, a: P2, b: P2): number => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  for (const { id, district, street, a, b } of LANTERN_SPANS) {
    const own = file.roads.filter((r) => r.drive && r.name?.replace(/\s/g, '') === street);
    assert.ok(own.some((r) => r.pts.slice(1).some((q, i) => side(a, r.pts[i]!, q) !== side(b, r.pts[i]!, q) && side(r.pts[i]!, a, b) !== side(q, a, b))), id + ' does not cross ' + street);
    if (district === 'chamsari') assert.equal(street, '고려대로24길');
  }
});

test('4. both ends sit within 0.05 m in front of a wall of their own house and never inside of a house', () => {
  assert.ok(ANCHOR_GAP_M > 0.02 && ANCHOR_GAP_M <= MAX_ANCHOR_GAP_M && MAX_ANCHOR_GAP_M === 0.05);
  for (const { p, i, at, house, yaw } of ENDS) {
    const name = p.span.id + ' end ' + i;
    assert.equal(world.buildingAt(...(at as [number, number])), null, name + ' is inside of a house');
    assert.equal(inRing(at[0], at[1], house.ring), false, name);
    const wall = wallOf(at[0], at[1], house.ring);
    assert.ok(wall.d >= 0.02 && wall.d <= MAX_ANCHOR_GAP_M, name + ' is ' + wall.d.toFixed(3) + ' m from the wall');
    assert.ok(wall.n[0] * Math.sin(yaw) + wall.n[1] * Math.cos(yaw) > 0.9999, name + ' is not square to the wall');
    assert.ok(wall.end > PLATE.halfW + 0.1, name + ' hangs over the corner of the house');
  }
});

test('5. the houses face each other across the street, and nothing stands between them', () => {
  for (const p of PLACED) {
    const [na, nb] = ENDS.filter((e) => e.p === p).map((e) => wallOf(e.at[0], e.at[1], e.house.ring).n);
    assert.ok(na![0] * p.dir[0] + na![1] * p.dir[1] > 0.9, p.span.id + ' leaves the wall at a slant');
    assert.ok(nb![0] * p.dir[0] + nb![1] * p.dir[1] < -0.9, p.span.id + ' meets the wall at a slant');
    assert.notEqual(p.span.houses[0], p.span.houses[1]);
    assert.ok(p.length > 5 && p.length < 20, p.span.id);
    for (let s = 0; s <= p.length; s += 0.05) {
      const [x, z] = [p.span.a[0] + p.dir[0] * s, p.span.a[1] + p.dir[1] * s];
      assert.equal(world.buildingAt(x, z), null, p.span.id + ' runs through a house');
    }
  }
});

test('6. every house is at least 5.8 m tall and rises above its bracket', () => {
  assert.equal(MIN_BUILDING_HEIGHT_M, 5.8);
  for (const { p, i, at, house } of ENDS) {
    const name = p.span.id + ' end ' + i;
    const tall = (house as unknown as { height: number }).height;
    assert.ok(tall >= MIN_BUILDING_HEIGHT_M, name + ': ' + tall + ' m');
    assert.ok(house.roofY - groundY(world, at[0], at[1]) >= MIN_BUILDING_HEIGHT_M, name + ' stands too low in the slope');
    assert.ok(p.y + PLATE.halfH <= house.roofY - 0.3, name + ' reaches the roof');
  }
});

test('7. no vertex, at rest or in the wind, enters a wall', () => {
  assert.ok(DOTS.length > 20_000);
  let nearest = Infinity;
  for (const d of DOTS) {
    for (const [x, z] of reach(d)) assert.equal(world.buildingAt(x, z), null, d.p.span.id + ' enters a house at ' + x.toFixed(2) + ', ' + z.toFixed(2));
    if (d.wind === 0) for (const id of d.p.span.houses) nearest = Math.min(nearest, toEdge(d.x, d.z, houseOf(id).ring));
  }
  assert.ok(nearest > 0.001 && nearest < 0.01, 'the plates lie on the walls, ' + nearest.toFixed(4) + ' m away');
});

test('8. everything hangs at least 4.6 m above road, pavement and ground, lanterns and tassels in the wind included', () => {
  assert.equal(MIN_CLEARANCE_M, 4.6);
  let low = Infinity;
  for (const d of DOTS) for (const [x, z] of reach(d)) {
    const up = d.y - (groundY(world, x, z) + KERB_HEIGHT_M);
    low = Math.min(low, up);
    assert.ok(up >= MIN_CLEARANCE_M, d.p.span.id + ' hangs ' + up.toFixed(2) + ' m above the pavement');
  }
  assert.ok(low < 5, 'the lowest string must come close to the limit, ' + low.toFixed(2));
  for (const p of PLACED) for (const h of p.hangs) assert.ok(h.y - HANG_SIZE[h.kind].drop - groundY(world, h.x, h.z) >= MIN_CLEARANCE_M + KERB_HEIGHT_M, p.span.id);
});

test('9. the cable is a parabola between two ends of the same height', () => {
  assert.deepEqual([dip(0), dip(1), dip(0.5), dip(0.25)], [0, 0, 1, 0.75]);
  for (const p of PLACED) {
    assert.ok(p.span.sag >= 0.03 * p.length && p.span.sag <= 0.06 * p.length, p.span.id + ' sags ' + p.span.sag);
    for (const h of p.hangs) assert.ok(Math.abs(h.y - (p.y - p.span.sag * 4 * h.u * (1 - h.u))) < 1e-9);
    const own = DOTS.filter((d) => d.p === p);
    const middle = own.filter((d) => Math.abs((d.x - p.span.a[0]) * p.dir[0] + (d.z - p.span.a[1]) * p.dir[1] - p.length / 2) < 0.02);
    assert.ok(middle.some((d) => Math.abs(d.y - (p.y - p.span.sag)) < 2 * CABLE_RADIUS_M), p.span.id + ' is drawn elsewhere');
  }
});

test('10. bulbs and lanterns alternate evenly in amber, cream and crimson, and stay away from the walls', () => {
  assert.deepEqual([AMBER, CREAM, CRIMSON], [0xffb866, 0xfff1d6, 0xb81d3a]);
  const tones = new Map<number, number>();
  for (const { span, length, hangs } of PLACED) {
    const lanterns = hangs.filter((h) => h.kind !== 'bulb');
    assert.ok(lanterns.length >= 3 && lanterns.length % 2 === 1, span.id);
    assert.ok(hangs.length - lanterns.length >= lanterns.length, span.id + ' has too few bulbs');
    assert.ok(new Set(lanterns.map((h) => h.colour)).size >= 2 && new Set(lanterns.map((h) => h.kind)).size === 2, span.id + ' has no rhythm');
    hangs.forEach((h, i) => {
      assert.ok(Math.min(h.u, 1 - h.u) * length >= BARE_END_M - 1e-9, span.id);
      const mirror = hangs[hangs.length - 1 - i]!;
      assert.deepEqual([h.kind, h.colour], [mirror.kind, mirror.colour], span.id);
      if (i > 0) assert.ok((h.u - hangs[i - 1]!.u) * length > HANG_SIZE[h.kind].radius + HANG_SIZE[hangs[i - 1]!.kind].radius + 0.1, span.id + ' is crowded');
      if (h.kind !== 'bulb') tones.set(h.colour, (tones.get(h.colour) ?? 0) + 1);
    });
  }
  assert.deepEqual([...tones.keys()].sort(), [AMBER, CREAM, CRIMSON].sort());
  assert.ok(tones.get(AMBER)! > tones.get(CRIMSON)! && tones.get(CREAM)! > tones.get(CRIMSON)!, 'crimson is the accent');
});

test('11. the garlands of campus_festival are far away', () => {
  const { spans } = buildFestivalLayout(world);
  assert.ok(spans.length >= 10);
  for (const p of PLACED) for (const g of spans) assert.ok(toSegment(g.x, g.z, p.span.a, p.span.b) - g.radius > 100, p.span.id + ' and ' + g.id);
});

test('12. no hanging sign of anam_signage_craft is touched', () => {
  let near = Infinity;
  for (const q of BLADES) {
    const y0 = bladeBottom(world, q);
    const [s, c] = [Math.sin(q.yaw), Math.cos(q.yaw)];
    for (const d of DOTS) {
      if (Math.abs(d.x - q.x) > 4 || Math.abs(d.z - q.z) > 4) continue;
      for (const [x, z] of reach(d)) {
        const [u, w] = [(x - q.x) * c - (z - q.z) * s, (x - q.x) * s + (z - q.z) * c];
        const gap = Math.hypot(Math.max(0, Math.abs(u) - BLADE_HALF), Math.max(0, -w, w - BLADE_REACH), Math.max(0, y0 - d.y, d.y - y0 - BLADE.height));
        near = Math.min(near, gap);
        assert.ok(gap > 0.1, d.p.span.id + ' is ' + gap.toFixed(2) + ' m from ' + q.id);
      }
    }
  }
  assert.ok(near < 3, 'some sign must have been near, ' + near);
});

test('13. the fairy lights of night_campus hang in other places', () => {
  let near = Infinity;
  for (const l of STRING_LIGHT_SPANS) {
    const top = sampleSpanGroundRange(world, l.ax, l.az, l.bx, l.bz).maxGroundY + l.anchorClearance;
    for (let i = 0; i <= 60; i++) {
      const [x, y, z] = [l.ax + ((l.bx - l.ax) * i) / 60, top - l.sag * catenaryDip(i / 60), l.az + ((l.bz - l.az) * i) / 60];
      for (const p of PLACED) {
        const flat = toSegment(x, z, p.span.a, p.span.b);
        near = Math.min(near, flat);
        assert.ok(flat > 4, p.span.id + ' at ' + y.toFixed(1) + ' m hangs beside ' + l.id);
      }
    }
  }
  assert.ok(near < 40, 'both share the street');
});

test('14. tree crowns, poles and all wires of the city stay clear', () => {
  const ix = index();
  const keys = new Set(PLACED.flatMap((p) => [-12, 12].flatMap((a) => [-12, 12].flatMap((b) => [p.span.a, p.span.b].map(([x, z]) => chunkOf(x + a, z + b))))));
  let trees = 0;
  for (const key of keys) for (const t of treesOf(ix, key)) {
    trees++;
    const k = TREES[t.name];
    const foot = ix.height(t.x, t.z);
    for (const p of PLACED) if (toSegment(t.x, t.z, p.span.a, p.span.b) < k.reach * t.scale * 1.25 + 0.3) assert.ok(p.y - p.span.sag - 1 > foot + k.height * t.scale + 0.3, p.span.id + ' hangs in a tree');
  }
  assert.ok(trees > 20, trees + ' trees compared');
  // The city builds its poles and wires here just as in the game.
  const near = (x: number, z: number, r: number): boolean => PLACED.some((p) => toSegment(x, z, p.span.a, p.span.b) < r);
  const [a, b, c, q] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  let wires = 0;
  let least = Infinity;
  for (const r of ix.data.roads) {
    const poles = polesOf(ix, r);
    poles.forEach((pole, i) => {
      const next = poles[i + 1];
      if (!near(pole.x, pole.z, 50)) return;
      const build = new Builder([0, 0, 0], false);
      const o = { b: build, near: true, rich: false, props: {}, fonts: new Map(), sheet: { add: () => [0, 0, 1, 1] } } as unknown as Out;
      const rand = seeded(r.id + ' ' + i);
      buildPole(ix, o, pole, rand);
      if (next) buildSpan(o, pole, next, rand);
      buildDrops(ix, o, pole, rand);
      const parts = [...build.finish(false).parts, ...build.finish(true).parts];
      for (const part of parts) for (let k = 0; k < part.index.length; k += 3) {
        [a, b, c].forEach((v, j) => v.fromArray(part.position, part.index[k + j]! * 3));
        if (!near(a.x, a.z, 6) && !near(b.x, b.z, 6)) continue;
        const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.08));
        for (let u = 0; u <= n; u++) {
          q.copy(a).lerp(b, u / n);
          for (const p of PLACED) {
            const s = (q.x - p.span.a[0]) * p.dir[0] + (q.z - p.span.a[1]) * p.dir[1];
            if (s < 0 || s > p.length) continue;
            const flat = Math.abs(-(q.x - p.span.a[0]) * p.dir[1] + (q.z - p.span.a[1]) * p.dir[0]);
            if (flat > 0.6) continue;
            wires++;
            const wind = swayWeight(s / p.length) * MAX_SWAY_M;
            const cable = Math.hypot(Math.max(0, flat - wind), q.y - (p.y - p.span.sag * dip(s / p.length)));
            least = Math.min(least, cable);
            assert.ok(cable > 0.05, p.span.id + ' touches a wire at ' + s.toFixed(1) + ' m: ' + cable.toFixed(2));
            for (const h of p.hangs) {
              const size = HANG_SIZE[h.kind];
              const round = Math.hypot(s - h.u * p.length, Math.max(0, flat - wind)) - size.radius;
              const gap = Math.hypot(Math.max(0, round), Math.max(0, h.y - size.drop - q.y, q.y - h.y));
              assert.ok(gap > 0.05, 'a ' + h.kind + ' of ' + p.span.id + ' touches a wire');
            }
          }
        }
      }
    });
  }
  assert.ok(wires > 50 && least < 1, wires + ' points of wires compared, ' + least.toFixed(2) + ' m');
});

test('15. what skyline_craft puts on the roofs stays above, and the way in from 안암오거리 stays free', () => {
  const { items } = planSkyline(index(), campusKeepOut(world));
  assert.ok(items.length > 100);
  for (const q of items) {
    const half = q.kind === 'roof_edge' ? 0 : Math.hypot(SIZES[q.kind].hw * q.sx, SIZES[q.kind].hd * q.sz);
    for (const p of PLACED) if (toSegment(q.x, q.z, p.span.a, p.span.b) < half + 1) assert.ok(q.y > p.y + 0.3, p.span.id + ' meets a ' + q.kind);
  }
  const { minX, maxX, minZ, maxZ } = OGEORI_CHAMSARI_BOX;
  for (const d of DOTS) assert.ok(d.x < minX || d.x > maxX || d.z < minZ || d.z > maxZ, d.p.span.id);
});

test('16. shapes are finite, look outwards, and each lantern fills its size', () => {
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (const { geometry: g } of [BUILT.frame, BUILT.lights]) {
    for (const [name, q] of Object.entries(g.attributes)) assert.ok((q.array as Float32Array).every(Number.isFinite), name);
    const [pos, nor, list] = [g.getAttribute('position'), g.getAttribute('normal'), g.index!];
    let flat = 0;
    for (let i = 0; i < list.count; i += 3) {
      const [p, q, r] = [list.getX(i), list.getX(i + 1), list.getX(i + 2)];
      a.fromBufferAttribute(pos, p);
      b.fromBufferAttribute(pos, q).sub(a);
      c.fromBufferAttribute(pos, r).sub(a);
      b.cross(c);
      if (b.length() < 1e-9) { flat++; continue; }
      a.fromBufferAttribute(nor, p).add(c.fromBufferAttribute(nor, q)).add(c.fromBufferAttribute(nor, r));
      assert.ok(b.dot(a) > 0, 'triangle ' + i / 3 + ' looks inwards');
    }
    assert.equal(flat, 0, 'triangles without area');
  }
  for (const p of PLACED) for (const h of p.hangs) {
    const own = DOTS.filter((d) => d.p === p && Math.hypot(d.x - h.x, d.z - h.z) < 0.25 && d.y < h.y - 0.06);
    const size = HANG_SIZE[h.kind];
    assert.ok(Math.abs(h.y - Math.min(...own.map((d) => d.y)) - size.drop) < 0.005, h.kind + ' of ' + p.span.id + ' is ' + (h.y - Math.min(...own.map((d) => d.y))).toFixed(3) + ' m long');
    assert.ok(Math.max(...own.map((d) => Math.hypot(d.x - h.x, d.z - h.z))) <= size.radius + 0.01, h.kind);
  }
});

test('17. the budget holds: two draw calls, no light, no shadow, no collider, at most eight vertex buffers, no file', async () => {
  const h = harness();
  const mod = await started(h);
  const s = mod.system!.stats();
  assert.equal(MAX_DRAW_CALLS, 2);
  assert.deepEqual([s.drawCalls, s.visibleDrawCalls, s.pointLightCount, s.colliderCount, s.spans], [2, 2, 0, 0, 12]);
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.ok(!(o as { isLight?: boolean }).isLight, o.name);
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.equal(Array.isArray(o.material), false);
    assert.equal(o.geometry.groups.length, 0, 'groups would be further draw calls');
    assert.equal(o.castShadow, false);
    assert.equal((o.material as MeshStandardNodeMaterial).transparent, false);
    assert.ok(Object.keys(o.geometry.attributes).length <= 8, o.name + ' needs more vertex buffers than WebGPU guarantees');
  });
  assert.equal(meshes, 2);
  for (const p of PLACED) {
    h.camera.position.set(p.span.a[0], 3, p.span.a[1]);
    for (const night of [0, 1]) { h.environment.night = night; mod.frame!.stream!(FRAME); }
    assert.ok(mod.system!.stats().visibleTriangles < 50_000, p.span.id + ': ' + mod.system!.stats().visibleTriangles);
  }
  mod.reset!(1);
  mod.dispose();
  assert.deepEqual(h.touched, [], 'physics, files, keys, events and the HUD are never used');
  for (const f of readdirSync(new URL('src/places/anam_night_lanterns/', ROOT))) {
    assert.ok(!/\.(glb|gltf|png|jpe?g|webp|ktx2|hdr)\b|https?:|fetch\(|PointLight\(|physics\.|assets\.|TextureLoader|\bhud\b/.test(text('src/places/anam_night_lanterns/' + f)), f);
  }
});

test('18. culling keeps exactly the strings within 130 m on the ground plane', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const v = new Vector3();
  for (const [x, z] of [[-417, 330], [-420, 236], [-410, 540], [-372, 230], [121, -490], [102, -667], [-417, 460]] as const) {
    // Height does not count.
    h.camera.position.set(x, 400, z);
    mod.frame!.stream!(FRAME);
    const want = LANTERN_SPANS.filter((s) => toSegment(x, z, s.a, s.b) <= CULL_DISTANCE_M);
    assert.ok(want.length > 0 && want.length < 12);
    assert.deepEqual(sys.visibleSpans(), want);
    for (const mesh of sys.meshes) {
      const [at, list, { start, count }] = [mesh.geometry.getAttribute('position'), mesh.geometry.index!, mesh.geometry.drawRange];
      assert.ok(mesh.visible && start === 0 && count > 0);
      const drawn = new Set<LanternSpan>();
      for (let i = 0; i < count; i++) {
        v.fromBufferAttribute(at, list.getX(i));
        const own = LANTERN_SPANS.find((s) => toSegment(v.x, v.z, s.a, s.b) < 0.4)!;
        drawn.add(own);
        assert.ok(mesh.geometry.boundingSphere!.distanceToPoint(v) <= -MAX_SWAY_M + 1e-3, own.id + ' leaves the bounds');
      }
      assert.deepEqual(new Set(drawn), new Set(want));
    }
  }
  const edge = LANTERN_SPANS[0]!;
  h.camera.position.set(edge.a[0] - 129.9, 5, edge.a[1]);
  mod.frame!.stream!(FRAME);
  assert.ok(sys.visibleSpans().includes(edge));
  h.camera.position.x -= 0.5;
  mod.frame!.stream!(FRAME);
  assert.ok(!sys.visibleSpans().includes(edge));
  h.camera.position.set(700, 5, 700);
  mod.frame!.stream!(FRAME);
  assert.deepEqual([sys.stats().visibleDrawCalls, sys.stats().visibleSpans, sys.stats().visibleTriangles], [0, 0, 0]);
  h.camera.position.set(-417, 5, 330);
  mod.frame!.stream!(FRAME);
  assert.ok(sys.stats().visibleSpans >= 4, 'strings must come back');
  mod.dispose();
});

test('19. dark by day up to night = 0.30, full from 0.65 on, with a smooth change between', async () => {
  assert.deepEqual([GLOW_FROM, GLOW_FULL], [0.3, 0.65]);
  for (const night of [0, 0.1, 0.29, 0.3, Number.NaN, undefined, -3]) assert.equal(glowOf(night), 0);
  for (const night of [0.65, 0.8, 1, 9]) assert.equal(glowOf(night), 1);
  let last = 0;
  for (let night = 0.301; night < 0.65; night += 0.005) { const g = glowOf(night); assert.ok(g > last && g - last < 0.03, 'jump at ' + night.toFixed(3)); last = g; }
  const h = harness();
  const mod = await started(h);
  const { geometry: g, material: m } = layer(mod, 'lights');
  const glowing = (night: number): Num[] => { h.environment.night = night; mod.frame!.stream!(FRAME); return Array.from({ length: 400 }, (_, i) => shade(m.emissiveNode, valuesAt(g, i * 7))); };
  for (const night of [0, 0.3]) assert.ok(glowing(night).every((v) => v.every((q) => q === 0)), 'light at night = ' + night);
  const [half, full] = [glowing(0.475), glowing(1)];
  full.forEach((v, i) => {
    assert.ok(v[0]! > 0.02 && v[0]! > v[1]! && v[0]! > v[2]! * 1.5, 'a warm colour, not ' + v.map((q) => q.toFixed(3)).join());
    assert.ok(Math.abs(half[i]![0]! / v[0]! - 0.5) < 1e-3);
  });
  assert.ok(Math.max(...full.map((v) => v[0]!)) > 1);
  assert.equal(layer(mod, 'frame').material.emissiveNode, null, 'cables and metal never shine');
  mod.dispose();
});

test('20. the wind moves the middle a little and leaves both ends where they are', async () => {
  assert.deepEqual([swayWeight(0), swayWeight(1), swayWeight(0.5)], [0, 0, 1]);
  assert.ok(MAX_SWAY_M > 0.05 && MAX_SWAY_M < 0.2);
  const h = harness();
  h.environment.rain = 1;
  const mod = await started(h);
  let moved = 0;
  for (const name of ['frame', 'lights'] as const) {
    const { geometry: g, material: m } = layer(mod, name);
    const at = g.getAttribute('position');
    const chosen = Array.from({ length: at.count }, (_, i) => i).filter((i) => i % 41 === 0 || PLACED.some(({ span: s }) => Math.min(Math.hypot(at.getX(i) - s.a[0], at.getZ(i) - s.a[1]), Math.hypot(at.getX(i) - s.b[0], at.getZ(i) - s.b[1])) < 0.03));
    for (let step = 0; step < 6; step++) {
      mod.frame!.stream!({ ...FRAME, frameDt: 1.37 });
      for (const i of chosen) {
        const [x, y, z] = shade(m.positionNode, valuesAt(g, i));
        const way = Math.hypot(x! - at.getX(i), z! - at.getZ(i));
        assert.equal(y, at.getY(i), 'nothing sinks towards the street');
        const { span } = PLACED.find(({ span: s }) => toSegment(at.getX(i), at.getZ(i), s.a, s.b) < 0.4)!;
        const end = Math.min(Math.hypot(at.getX(i) - span.a[0], at.getZ(i) - span.a[1]), Math.hypot(at.getX(i) - span.b[0], at.getZ(i) - span.b[1]));
        if (end < 0.03) assert.equal(way, 0, span.id + ' pulls at its bracket');
        assert.ok(way <= MAX_SWAY_M + 1e-6, way + ' m');
        moved = Math.max(moved, way);
      }
    }
  }
  assert.ok(moved > 0.04, 'something must move, ' + moved.toFixed(3));
  // The clock runs in a loop. All waves turn a whole number of times in it, so nobody sees the seam.
  for (const turns of [SWAY.slowTurns, SWAY.quickTurns, SWAY.swingTurns]) assert.ok(Number.isInteger(turns) && turns / SWAY_LOOP_S < 1);
  mod.dispose();
});

test('21. rain makes cable, paper and glass smoother and a little darker', async () => {
  const h = harness();
  const mod = await started(h);
  for (const name of ['frame', 'lights'] as const) {
    const { geometry: g, material: m } = layer(mod, name);
    const look = (wetness: number): { rough: number; light: number }[] => {
      h.environment.wetness = wetness;
      mod.frame!.stream!(FRAME);
      return Array.from({ length: 200 }, (_, i) => ({ rough: shade(m.roughnessNode, valuesAt(g, i * 13))[0]!, light: shade(m.colorNode, valuesAt(g, i * 13)).reduce((s, v) => s + v, 0) }));
    };
    const [dry, damp, wet] = [look(0), look(0.5), look(1)];
    dry.forEach((d, i) => {
      assert.ok(d.rough > damp[i]!.rough && damp[i]!.rough > wet[i]!.rough && wet[i]!.rough > 0.1, name);
      assert.ok(wet[i]!.rough <= d.rough * 0.7 && wet[i]!.light <= d.light, name);
    });
    if (name === 'lights') assert.ok(Math.max(...dry.map((d) => d.rough)) > 0.85 && Math.min(...dry.map((d) => d.rough)) < 0.4, 'matt paper and smooth glass');
  }
  mod.dispose();
});

test('22. by day the cables are dark and the shades carry their own colours', () => {
  const colours = (g: BufferGeometry): Set<string> => { const p = g.getAttribute('aPaint'); return new Set(Array.from({ length: p.count }, (_, i) => new Color(p.getX(i), p.getY(i), p.getZ(i)).getHexString())); };
  const hex = (c: number): string => new Color(c).getHexString();
  assert.deepEqual(colours(BUILT.lights.geometry), new Set([AMBER, CREAM, CRIMSON].map(hex)));
  const p = BUILT.frame.geometry.getAttribute('aPaint');
  assert.ok(Math.max(p.getX(0), p.getY(0), p.getZ(0)) < 0.02, 'the first shape is a cable');
});

test('23. update() writes buffers only when the near set changes and creates no objects', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const versions = (): number[] => sys.meshes.map((m) => m.geometry.index!.version);
  const before = versions();
  h.environment.night = 1;
  for (let i = 0; i < 100; i++) { h.camera.position.x += 0.0005; sys.update(1 / 60); }
  assert.deepEqual(versions(), before);
  const arrays = sys.meshes.map((m) => m.geometry.index!.array);
  const walk = (n: number): void => { for (let i = 0; i < n; i++) { h.camera.position.set(-420 + (i % 160), 5, 200 + ((i / 10) % 500)); sys.update(1 / 60); } };
  walk(20_000);
  const { setFlagsFromString } = await import('node:v8');
  const { runInNewContext } = await import('node:vm');
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  collect();
  const start = process.memoryUsage().heapUsed;
  walk(20_000);
  const grown = process.memoryUsage().heapUsed - start;
  // One small object in every call would be more than 300 kB.
  assert.ok(grown < 250_000, grown + ' bytes in 20 000 calls');
  sys.meshes.forEach((m, i) => assert.equal(m.geometry.index!.array, arrays[i]));
  assert.notDeepEqual(versions(), before);
  mod.dispose();
});

test('24. broken numbers and missing ground never reach a buffer', async () => {
  const h = harness();
  const mod = await started(h);
  const before = mod.system!.stats();
  for (const bad of [Number.NaN, Infinity, -Infinity]) {
    h.camera.position.set(bad, 5, 0);
    mod.frame!.stream!({ ...FRAME, frameDt: bad });
    assert.deepEqual(mod.system!.stats(), before, 'a broken camera keeps the last picture');
  }
  const { geometry, material } = layer(mod, 'lights');
  assert.ok(shade(material.positionNode, valuesAt(geometry, 500)).every(Number.isFinite), 'a broken clock is ignored');
  mod.dispose();
  const s = LANTERN_SPANS[0]!;
  for (const bad of [{ ...s, up: Number.NaN }, { ...s, a: [Infinity, 0] as P2 }, { ...s, b: s.a }]) assert.equal(placeSpan(world, bad), null);
  const none: WorldQuery = { ...world, ground: () => null, terrainHeight: () => Number.NaN };
  const scene = new Scene();
  const empty = new AnamNightLanternSystem({ scene, world: none });
  assert.deepEqual([empty.stats().spans, empty.stats().drawCalls], [0, 0]);
  empty.update();
  empty.dispose();
  assert.equal(scene.children.length, 0);
});

test('25. reset() may be repeated and leaves the state of a fresh start', async () => {
  const h = harness();
  const mod = await started(h);
  const place = (): Num => { const { geometry, material } = layer(mod, 'lights'); return shade(material.positionNode as Node, valuesAt(geometry, 700)); };
  const [fresh, still] = [mod.system!.stats(), place()];
  h.camera.position.set(121, 5, -490);
  h.environment.night = 1;
  mod.frame!.stream!({ ...FRAME, frameDt: 3.3 });
  assert.notDeepEqual(mod.system!.stats(), fresh);
  assert.notDeepEqual(place(), still);
  h.camera.position.set(-417, 20, 330);
  h.environment.night = 0;
  for (let i = 0; i < 3; i++) {
    mod.reset!(i);
    assert.deepEqual(mod.system!.stats(), fresh);
    assert.deepEqual(place(), still);
    assert.equal(h.scene.children.length, 1);
  }
  mod.dispose();
});

test('26. dispose() frees every resource once, detaches the group and may be repeated', async () => {
  const h = harness();
  const mod = await started(h);
  const sys = mod.system!;
  const resources = [...sys.meshes.map((m) => m.geometry), sys.frameMaterial, sys.lightMaterial];
  assert.equal(new Set(resources).size, 4);
  const freed = new Map<object, number>();
  for (const r of resources) (r as { addEventListener(type: 'dispose', f: () => void): void }).addEventListener('dispose', () => freed.set(r, (freed.get(r) ?? 0) + 1));
  mod.dispose();
  mod.dispose();
  sys.dispose();
  assert.equal(freed.size, 4);
  assert.ok([...freed.values()].every((n) => n === 1));
  assert.equal(h.scene.children.length, 0);
  assert.equal(mod.system, null);
  assert.ok(sys.isDisposed && sys.stats().disposed && sys.stats().drawCalls === 0);
  sys.update(1);
  sys.reset();
  mod.frame!.stream!(FRAME);
  mod.reset!(1);
  await mod.init();
  assert.equal(h.scene.children.length, 1, 'the module can start again');
  mod.dispose();
});

test('27. the wiring adds one import and one entry between anamAlleyCraft and anamBusShelters', () => {
  const importLine = "import { createModule as anamNightLanterns } from '../places/anam_night_lanterns/module.ts';";
  const mods = text('src/app/modules.ts');
  const patch = new URL('patches/w22_anam_night_lanterns_wiring.patch', ROOT);
  if (mods.includes('anamNightLanterns')) {
    assert.ok(mods.includes(importLine));
    assert.match(mods, /anamAlleyCraft,(?: \w+,)* anamNightLanterns,(?: \w+,)* anamBusShelters,/);
  } else assert.ok(existsSync(patch), 'the module is neither wired nor is there a patch for it');
  if (!existsSync(patch)) return;
  const lines = readFileSync(patch, 'utf8').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++'));
  const removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('---'));
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], '+' + importLine);
  assert.ok(added[1]!.includes('anamAlleyCraft, anamNightLanterns, anamBusShelters,'));
  assert.equal(added[1]!.slice(1).replace('anamNightLanterns, ', ''), removed[0]!.slice(1));
});
