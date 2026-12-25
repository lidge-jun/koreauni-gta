/**
 * The drift zones on the real map with the real Game: where the courses run, driving in and out, the live score, a real car on the real physics,
 * what ends a run, pay and save, the gates, the sound, the card and the wiring patch.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { InstancedMesh, Light, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import { DRIVE, KERB_HEIGHT, KERB_WIDTH } from '../../src/city/core/data.ts';
import { cornersOf, furnitureOf } from '../../src/city/props/furniture.ts';
import { shrubsOf } from '../../src/city/props/plants.ts';
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import {
  ANAM_DRIFT_ZONES_CSS, buildLamp, buildPylon, COMBO_FULL_S, COMBO_GAP_S, COMPLETE_KEY, COMPLETE_TITLE, COMPLETE_WON, courseById, COURSES, createAnamDriftZones, createModule, CRASH_SHOCK, CRIMSON, crossing,
  CULL_DISTANCE_M, DRIFT_ZONES, DriftMeter, DriftSynth, FOOT_DEPTH_M, GAP_PX, GATE_EXTRA_M, GOLD, LIMIT_S, MAX_DRAW_CALLS, MAX_SCORE, multiplierOf, NEIGHBOURS, OFF_FAR_M, OFF_S, placeCard, PYLON_COUNT,
  PYLON_HEIGHT_M, PYLON_OFFSET_M, PYLON_REACH_M, pylonsOf, rateOf, recordKey, recordOf, RESULT_S, slipAngle, STALL_S, STAR_WON, starsOf, STOP_S, TOP_PX, TOTAL_STARS, Tracker,
} from '../../src/gameplay/anam_drift_zones/index.ts';
import type { AnamDriftZonesModule, Box, Course, DriftZone, GateEnd, Slip, SynthAudioContext, ZoneId } from '../../src/gameplay/anam_drift_zones/index.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { gateEnds } from '../../src/gameplay/anam_speed_traps/gate.ts';
import { campusCodexOf, createCampusCodex } from '../../src/gameplay/campus_codex/module.ts';
import { campusJobsOf, createCampusJobs } from '../../src/gameplay/campus_jobs/module.ts';
import { campusQuizOf, createCampusQuiz } from '../../src/gameplay/campus_quiz/module.ts';
import { campusShuttleOf, createCampusShuttleTravel } from '../../src/gameplay/campus_shuttle_travel/module.ts';
import { campusSportsOf, createCampusSports } from '../../src/gameplay/campus_sports/module.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { createDynamicEvents, directorOf } from '../../src/gameplay/dynamic_events/module.ts';
import { Game } from '../../src/gameplay/game.ts';
import { checkKuCatalog } from '../../src/gameplay/ku_activities/catalog.ts';
import { createKuActivities, kuManagerOf } from '../../src/gameplay/ku_activities/module.ts';
import { contentSpecs } from '../../src/gameplay/module.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { load } from '../../src/gameplay/save.ts';
import { createWorldInteractions, worldInteractionsOf } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as createPhysics } from '../../src/physics/module.ts';
import { Grid } from '../../src/places/world_impacts/kinds.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { Solids } from '../../src/places/world_impacts/solids.ts';
import { settings } from '../../src/ui/settings.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const source = (path: string): string => readFileSync(ROOT + path, 'utf8');
const readJson = (name: string): unknown => JSON.parse(source('public/content/' + name + '.json'));
type P2 = readonly [number, number];
const DT = 1 / 60;
const ENDS = [0, 1] as const;
const near = (a: number, b: number, by: number, what: string): void => { assert.ok(Math.abs(a - b) <= by, what + ': ' + a + ' is not ' + b); };

// ---- the map

const segGap = (x: number, z: number, a: P2, b: P2): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
};
const lineGap = (x: number, z: number, pts: readonly (readonly number[])[]): number => { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, segGap(x, z, pts[i - 1] as unknown as P2, pts[i] as unknown as P2)); return d; };
const inRing = (x: number, z: number, ring: readonly P2[]): boolean => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i]!, [c, d] = ring[j]!; if ((b > z) !== (d > z) && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit; }
  return hit;
};
const ringGap = (x: number, z: number, ring: readonly P2[]): number => (inRing(x, z, ring) ? 0 : lineGap(x, z, [...ring, ring[0]!]));
const drives = file.roads.filter((r) => r.drive || DRIVE.has(r.kind));
/** Metres to the kerb of the nearest carriageway, negative on it. */
const kerbGap = (x: number, z: number): number => Math.min(...drives.map((r) => lineGap(x, z, r.pts) - r.width / 2));
const buildingGap = (x: number, z: number): number => Math.min(...file.buildings.map((b) => ringGap(x, z, b.ring as readonly P2[])));
const waters = file.areas.filter((a) => /water|fountain|pond|pool|basin|stream/.test(a.kind)).map((a) => a.ring as readonly P2[]);
/** Every metre of the centreline: place, half width and distance from the first point. */
const metres = (c: Course): { x: number; z: number; half: number; at: number; tx: number; tz: number }[] => {
  const out = [];
  for (let i = 1; i < c.at.length; i++) {
    const a = c.zone.points[i - 1]!, b = c.zone.points[i]!, l = c.at[i]! - c.at[i - 1]!, n = Math.max(1, Math.ceil(l));
    for (let k = 0; k < n; k++) out.push({ x: a[0] + ((b[0] - a[0]) * k) / n, z: a[1] + ((b[1] - a[1]) * k) / n, half: b[2] / 2, at: c.at[i - 1]! + (l * k) / n, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l });
  }
  return out;
};
const index = loadIndex(world), layout = planLayout(index, []);
const pylons = COURSES.flatMap((c) => c.gates.flatMap((g, e) => pylonsOf(g).map((p, side) => ({ ...p, id: c.zone.id + ' ' + 'AB'[e] + side, zone: c.zone, gate: g }))));

test('catalog: four zones of 120 to 240 m with rising goals, names and keys of their own', () => {
  assert.deepEqual(DRIFT_ZONES.map((q) => q.id), ['gaeunsa_hairpin', 'inchon_hill_bend', 'anam_ogeori_corner', 'beophu_s_curve']);
  assert.equal(new Set(DRIFT_ZONES.map((q) => q.name)).size, 4);
  assert.equal(TOTAL_STARS, 12);
  for (const c of COURSES) {
    assert.ok(c.length >= 120 && c.length <= 240, c.zone.id + ' is ' + c.length.toFixed(1) + ' m');
    const [one, two, three] = c.zone.goals;
    assert.ok(one > 0 && one < two && two < three && three < MAX_SCORE, c.zone.id);
    assert.deepEqual([0, one - 1, one, two - 1, two, three - 1, three].map((n) => starsOf(c.zone, n)), [0, 0, 1, 1, 2, 2, 3]);
    assert.equal(recordKey(c.zone.id), 'driftzone.' + c.zone.id);
  }
  assert.equal(COMPLETE_KEY, 'driftzone.complete');
  assert.deepEqual([...STAR_WON], [0, 2000, 4000, 6000]);
  assert.deepEqual([COMPLETE_WON, COMPLETE_TITLE], [12_000, '안암 드리프트 킹']);
});

test('map: every centreline follows drivable roads above ground, on asphalt, at their real width', () => {
  for (const { zone } of COURSES) {
    const roads = zone.roadIds.map((id) => file.roads.find((r) => r.id === id)!);
    for (const r of roads) assert.ok(r && r.drive && !r.tunnel && !r.bridge, zone.id + ' ' + r?.id);
    const used = new Set<string>();
    zone.points.forEach(([x, z, width], i) => {
      const under = roads.filter((r) => lineGap(x, z, r.pts) < 0.02);
      assert.ok(under.length > 0, zone.id + ' point ' + i + ' lies beside its roads');
      assert.ok(under.some((r) => r.width === width), zone.id + ' point ' + i + ' has the width ' + width);
      for (const r of under) used.add(r.id);
    });
    assert.equal(used.size, roads.length, zone.id + ' uses all its roads');
  }
  for (const c of COURSES) for (const { x, z, at, tx, tz } of metres(c)) {
    const where = c.zone.id + ' at ' + at.toFixed(0) + ' m';
    assert.ok(drives.some((r) => !r.tunnel && c.zone.roadIds.includes(r.id) && lineGap(x, z, r.pts) < 0.05), where + ' leaves the centreline');
    // A car and a half on both sides of the line.
    for (const off of [-1.4, 0, 1.4]) assert.equal(world.ground(x - tz * off, z + tx * off)!.surface, 'asphalt', where);
  }
});

test('map: the roads bend as their names promise', () => {
  const turn = (a: P2, b: P2): number => (Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) * 180) / Math.PI;
  /** Largest turn to the left and to the right within some metres. */
  const bends = (c: Course, within: number): [left: number, right: number] => {
    const way = metres(c);
    let left = 0, right = 0;
    for (let i = 0; i < way.length; i++) for (let k = i, sum = 0; k + 1 < way.length && way[k + 1]!.at - way[i]!.at <= within; k++) {
      sum += turn([way[k]!.tx, way[k]!.tz], [way[k + 1]!.tx, way[k + 1]!.tz]);
      left = Math.max(left, -sum);
      right = Math.max(right, sum);
    }
    return [left, right];
  };
  const of = (id: ZoneId, within: number): [number, number] => bends(courseById(id), within), height = (id: ZoneId): number => { const p = courseById(id).zone.points, a = p[0]!, b = p.at(-1)!; return world.terrainHeight(b[0], b[1]) - world.terrainHeight(a[0], a[1]); };
  assert.ok(Math.max(...of('gaeunsa_hairpin', 20)) > 100, 'a hairpin: ' + of('gaeunsa_hairpin', 20));
  assert.ok(Math.max(...of('anam_ogeori_corner', 30)) > 110, 'a big corner: ' + of('anam_ogeori_corner', 30));
  for (const id of ['beophu_s_curve', 'inchon_hill_bend'] as const) { const both = of(id, 60); assert.ok(Math.min(...both) > 20, id + ' swings to both sides: ' + both); }
  assert.ok(height('inchon_hill_bend') > 10, 'uphill by ' + height('inchon_hill_bend').toFixed(1) + ' m');
  const roadName = (id: string): string | null | undefined => file.roads.find((r) => r.id === id)!.name;
  assert.deepEqual(DRIFT_ZONES.map((q) => [...new Set(q.roadIds.map(roadName))]), [['개운사길'], ['고려대로17길'], ['안암로', '무학로'], ['북악산로']]);
});

test('map: every zone keeps 40 m from the gates of the six speed cameras, and the zones keep apart', () => {
  const least = (c: Course): number => Math.min(...metres(c).flatMap(({ x, z }) => SPEED_TRAPS.map((t) => segGap(x, z, ...gateEnds(t)))));
  for (const c of COURSES) {
    assert.ok(least(c) >= 40, c.zone.id + ' comes within ' + least(c).toFixed(1) + ' m');
    for (const g of c.gates) for (const t of SPEED_TRAPS) assert.ok(Math.hypot(g.x - t.at[0], g.z - t.at[1]) >= 40, c.zone.id + ' and ' + t.id);
    for (const o of COURSES) if (o !== c) for (const { x, z } of metres(c)) assert.ok(lineGap(x, z, o.zone.points) > 80, c.zone.id + ' and ' + o.zone.id);
  }
});

test('map: the whole width of the road is clear of buildings, openings, water, trees and posts', () => {
  const things = [...layout.trees.map((t) => ({ id: 'tree', x: t.x, z: t.z })), ...layout.props.map((p) => ({ id: p.kind as string, x: p.x, z: p.z }))];
  assert.ok(things.length > 3000);
  for (const c of COURSES) {
    const way = metres(c), [a, b] = [way[0]!, way.at(-1)!], mid = [(a.x + b.x) / 2, (a.z + b.z) / 2] as const, close = things.filter((q) => Math.hypot(q.x - mid[0], q.z - mid[1]) < 260);
    for (const { x, z, half, at } of way) {
      const where = c.zone.id + ' at ' + at.toFixed(0) + ' m';
      // The map draws one house of 개운사길 up to 9.5 cm over the edge of the road. Everywhere else the walls stand back.
      assert.ok(buildingGap(x, z) >= half - (c.zone.id === 'gaeunsa_hairpin' ? 0.1 : 0), where + ': a building ' + buildingGap(x, z).toFixed(2) + ' m from the line');
      for (const h of file.holes) assert.ok(ringGap(x, z, h.ring as readonly P2[]) > half + 3, where + ' at ' + h.id);
      for (const w of waters) assert.ok(ringGap(x, z, w) > half + 3, where + ' at water');
      for (const q of close) assert.ok(Math.hypot(q.x - x, q.z - z) >= half + 0.25, where + ': ' + q.id + ' at ' + Math.hypot(q.x - x, q.z - z).toFixed(2) + ' m');
    }
  }
});

test('gates: every pylon stands behind the kerb on pavement, clear of all roads, walls, openings, water and stairs', () => {
  assert.equal(pylons.length, PYLON_COUNT);
  const steps = file.roads.filter((r) => r.kind === 'steps');
  for (const p of pylons) {
    const kerb = kerbGap(p.x, p.z);
    near(kerb, PYLON_OFFSET_M, 0.01, p.id + ' from the edge of the road');
    assert.ok(kerb - PYLON_REACH_M > KERB_WIDTH - 0.01, p.id + ' stands on the kerb stone');
    const g = world.ground(p.x, p.z)!;
    assert.equal(g.surface, 'sidewalk', p.id);
    assert.ok(g.normal.y > 0.96, p.id + ' stands on a slope of ' + g.normal.y.toFixed(3));
    assert.equal(index.onSidewalk(p.x, p.z), p.zone.lift > 0, p.id + ': raised pavement');
    assert.ok(p.zone.lift === 0 || p.zone.lift === KERB_HEIGHT);
    assert.ok(buildingGap(p.x, p.z) - PYLON_REACH_M >= 1.2, p.id + ' leaves ' + buildingGap(p.x, p.z).toFixed(2) + ' m to the wall');
    for (const h of file.holes) assert.ok(ringGap(p.x, p.z, h.ring as readonly P2[]) > 3, p.id + ' at ' + h.id);
    for (const w of waters) assert.ok(ringGap(p.x, p.z, w) > 3, p.id + ' at water');
    for (const r of steps) assert.ok(lineGap(p.x, p.z, r.pts) - r.width / 2 > 1, p.id + ' at stairs');
  }
});

test('gates: the way of the walkers stays free beside every pylon', () => {
  const { nav } = world, node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!], walks: [P2, P2][] = [];
  for (let e = 0; e < nav.edgeCount; e++) if (!(nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Drive)) walks.push([node(nav.edgesU[e * 8]!), node(nav.edgesU[e * 8 + 1]!)]);
  assert.ok(walks.length > 1000);
  // Half a person is 0.28 m wide.
  for (const p of pylons) { const d = Math.min(...walks.map(([a, b]) => segGap(p.x, p.z, a, b))) - PYLON_REACH_M; assert.ok(d >= 0.3, p.id + ' leaves ' + d.toFixed(2) + ' m to the middle of the way'); }
});

test('gates: nothing of the city, of another module or of the game content stands at a pylon', async () => {
  const spots: { id: string; x: number; z: number }[] = [...layout.trees.map((t) => ({ id: 'tree', x: t.x, z: t.z })), ...layout.props.map((p) => ({ id: p.kind as string, x: p.x, z: p.z }))], city = spots.length, seen = new Set<unknown>();
  const collect = (v: unknown, id: string, deep = 0): void => {
    if (!v || typeof v !== 'object' || seen.has(v) || deep > 7 || ArrayBuffer.isView(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { if (v.length === 2 && v.every((n) => typeof n === 'number')) spots.push({ id, x: v[0] as number, z: v[1] as number }); else for (const q of v) collect(q, id, deep + 1); return; }
    const o = v as Record<string, unknown>;
    if (typeof o.x === 'number' && typeof o.z === 'number') spots.push({ id: id + ' ' + String(o.id ?? ''), x: o.x, z: o.z });
    for (const [k, q] of Object.entries(o)) if (!/^(ring|outline|size|half)/i.test(k)) collect(q, id + '/' + k, deep + 1);
  };
  // Every place that the other modules have frozen in their own lists.
  const lists = [...readdirSync(ROOT + 'src/places').map((d) => 'src/places/' + d + '/sites.ts'), ...readdirSync(ROOT + 'src/gameplay').filter((d) => d !== 'anam_drift_zones').map((d) => 'src/gameplay/' + d + '/catalog.ts')];
  let read = 0;
  for (const path of lists) {
    try { readFileSync(ROOT + path); } catch { continue; }
    collect({ ...(await import(new URL('../../' + path, import.meta.url).href) as object) }, path);
    read++;
  }
  assert.ok(read > 25, read + ' lists');
  for (const f of readdirSync(ROOT + 'public/content', { recursive: true }).map(String).filter((q) => q.endsWith('.json'))) collect(readJson(f.slice(0, -5)), f);
  assert.ok(spots.length > city + 2000, spots.length + ' places');
  for (const p of pylons) {
    for (const q of spots) { const d = Math.hypot(q.x - p.x, q.z - p.z); assert.ok(d >= 1, p.id + ' is ' + d.toFixed(2) + ' m from ' + q.id); }
    for (const [i, k] of [-10, 0, 10].flatMap((a) => [-10, 0, 10].map((b) => [a, b] as const))) {
      const key = chunkOf(p.x + i, p.z + k);
      for (const f of furnitureOf(index, key)) assert.ok(ringGap(p.x, p.z, cornersOf(f.kind, f.x, f.z, f.yaw)) - PYLON_REACH_M >= 0.5, p.id + ' at a ' + f.kind);
      for (const s of shrubsOf(index, key)) assert.ok(Math.hypot(s[0]! - p.x, s[2]! - p.z) >= 0.8, p.id + ' in a shrub');
    }
  }
});

// ---- pure rules

test('gates: both ends are a start, only within the road and only by a real step', () => {
  for (const c of COURSES) for (const g of c.gates) {
    const p = (ahead: number, across: number): P2 => [g.x + g.inX * ahead - g.inZ * across, g.z + g.inZ * ahead + g.inX * across], go = (a: P2, b: P2): number => crossing(g, ...a, ...b);
    near(Math.hypot(g.inX, g.inZ), 1, 1e-9, 'unit');
    for (const w of [0, g.half - 0.05, 0.05 - g.half]) { assert.equal(go(p(-0.2, w), p(0.2, w)), 1, 'in'); assert.equal(go(p(0.2, w), p(-0.2, w)), -1, 'out'); }
    for (const w of [g.half + 0.05, -g.half - 0.05]) assert.equal(go(p(-0.2, w), p(0.2, w)), 0, 'beside the gate');
    assert.equal(go(p(-0.4, 0), p(-0.1, 0)), 0);
    assert.equal(go(p(-30, 0), p(30, 0)), 0, 'a teleport');
    for (const bad of [NaN, Infinity]) assert.equal(go([bad, 0], p(0.2, 0)) || go(p(-0.2, 0), [0, bad]), 0);
  }
  const { zone, gates } = COURSES[0]!;
  near(gates[0].half, zone.points[0]![2] / 2 + GATE_EXTRA_M, 1e-9, 'half');
});

test('tracker: follows the way from both ends, also through the hairpin, and knows how far off the car is', () => {
  for (const c of COURSES) for (const from of ENDS) {
    const t = new Tracker(), way = metres(c);
    if (from === 1) way.reverse();
    t.begin(c, from);
    for (const { x, z, at, half } of way) {
      t.move(x, z);
      near(t.along, at, 0.02, c.zone.id + ' along');
      assert.ok(t.off < 0.02);
      near(t.half, half, 5, 'half');
    }
    const last = way.at(-1)!;
    t.move(last.x - last.tz * 5, last.z + last.tx * 5);
    near(t.off, 5, 0.3, c.zone.id + ' beside the road');
  }
  const idle = new Tracker();
  idle.move(1, 2);
  assert.deepEqual([idle.along, idle.off], [0, 0]);
});

const slip = (o: Partial<Slip> = {}): Slip => ({ ahead: 10, side: 6, grounded: true, shock: 0, advancing: true, ...o });
const at = (speed: number, degrees: number): Pick<Slip, 'ahead' | 'side'> => ({ ahead: speed * Math.cos((degrees * Math.PI) / 180), side: speed * Math.sin((degrees * Math.PI) / 180) });

test('score: a slide counts from 6 m/s and between 10 and 68 degrees, to both sides alike', () => {
  near(slipAngle(10, 10), 45, 1e-9, 'angle');
  assert.equal(slipAngle(10, -10), slipAngle(10, 10));
  near(slipAngle(-10, 1), 174.3, 0.1, 'backwards');
  for (const [v, d, counts] of [[12, 9.9, false], [12, 10.1, true], [12, 67.9, true], [12, 68.1, false], [5.9, 35, false], [6.1, 35, true], [80, 35, false], [12, 120, false]] as const) {
    const m = new DriftMeter(), { ahead, side } = at(v, d);
    m.step(DT, slip({ ahead, side }));
    m.step(DT, slip({ ahead, side: -side }));
    assert.equal(m.sliding, counts, v + ' m/s at ' + d);
    assert.equal(rateOf(v, d) > 0, counts);
  }
  assert.ok(rateOf(12, 35) > rateOf(12, 15) && rateOf(16, 35) > rateOf(12, 35), 'wider and faster bring more');
  for (const o of [{ grounded: false }, { advancing: false }, { shock: CRASH_SHOCK }, { ahead: NaN }, { side: Infinity }]) { const m = new DriftMeter(); m.step(DT, slip(o)); assert.deepEqual([m.score, m.sliding, m.multiplier], [0, false, 1], JSON.stringify(o)); }
  const m = new DriftMeter();
  for (const dt of [0, -1, NaN, Infinity, 5]) m.step(dt, slip());
  assert.equal(m.multiplier, 1);
});

test('score: the multiplier grows from 1 to 3 with an unbroken slide, survives a swing to the other side and ends after a pause or a crash', () => {
  assert.deepEqual([multiplierOf(0), multiplierOf(COMBO_FULL_S / 2), multiplierOf(COMBO_FULL_S), multiplierOf(99)], [1, 2, 3, 3]);
  const m = new DriftMeter(), go = (s: number, o: Partial<Slip> = {}): number => { const before = m.score; for (let i = 0; i < Math.round(s * 60); i++) m.step(DT, slip({ ...at(12, 35), ...o })); return m.score - before; }, straight = at(12, 0);
  const first = go(1), later = (go(COMBO_FULL_S), go(1));
  assert.equal(m.multiplier, 3);
  assert.ok(later > first * 2.2 && later < first * 3, first + ' and ' + later);
  near(later, rateOf(12, 35) * 3, 2, 'one second at three times');
  assert.equal(go(COMBO_GAP_S - 0.1, straight), 0);
  assert.equal(m.multiplier, 3, 'a swing');
  go(0.1);
  go(COMBO_GAP_S + 0.1, straight);
  assert.equal(m.multiplier, 1, 'a pause');
  go(COMBO_FULL_S);
  m.step(DT, slip({ ...at(12, 35), shock: CRASH_SHOCK }));
  assert.equal(m.multiplier, 1, 'a crash');
  assert.equal(go(0.4), 0, 'no points right after it');
  assert.ok(go(1) > 0);
  assert.equal(m.top, 3);
  go(600);
  assert.equal(m.score, MAX_SCORE);
  m.reset();
  assert.deepEqual([m.score, m.multiplier, m.top, m.sliding], [0, 1, 1, false]);
});

// ---- the running game

const content = checkContent({
  activities: readJson('activities'), map: readJson('map'), opening: readJson('opening'),
  missions: ['story', 'side'].flatMap((d) => (readJson(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: readJson(d + '/' + n) }))),
}, contentSpecs);
/** Open ground far from every gate. */
const FAR: P2 = [-200, 60];
/** Everything is played through, so no mission starts by itself in the middle of a test. */
const PLAYED: SaveV1['missions'] = { opening: { state: 'done', step: 10, best: 300 }, ...Object.fromEntries([...content.activities, ...content.missions].map((m) => [m.id, { state: 'done' as const, step: 0, best: 1 }])) };
const saveWith = (progress: Record<string, number> = {}): SaveV1 => ({
  version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 750,
  player: { position: { x: FAR[0], y: world.terrainHeight(...FAR), z: FAR[1] }, yaw: 0, health: 100, money: 3000, credits: 0, warningPoints: 0 },
  missions: structuredClone(PLAYED), collectibles: [], unlockedRespawns: [], progress,
});

interface BenchOptions { readonly save?: SaveV1 | null; readonly storage?: Map<string, string>; /** the real physics, with trees and lamps to run into */ readonly real?: boolean; readonly headless?: boolean; readonly audio?: SynthAudioContext; /** the other games of the street */ readonly others?: boolean }

/** The real Game with real saves, events and map. Physics is a stand-in unless real is set. */
async function setup(o: BenchOptions = {}) {
  const storage = o.storage ?? new Map<string, string>(), port = createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  if (o.save !== null) port.write(o.save ?? saveWith());
  const entities = createEntityStore(), fail = (where: string, e: unknown): never => { throw new Error(where, { cause: e }); }, events = createEventBus(fail), paid: { delta: number; reason: string }[] = [], colliders: string[] = [];
  events.on('money.changed', (e) => { paid.push({ delta: e.delta, reason: e.reason }); });
  const place = (id: EntityId, p: { x: number; y: number; z: number }, yaw: number): void => { entities.mutate(id, 'physics', (e) => { e.position = { ...p }; e.yaw = yaw; }); };
  const characters = new Map<number, unknown>(), vehicles = new Map<number, unknown>(), feel = { state: 'ground', airS: 0, slide: 0, surge: 0, charge: 0, shock: 0 };
  const physics = {
    createCharacter(id: EntityId) {
      const c = { id, setInput() {}, setProfile() {}, profile: 'foot', grounded: true, surface: 'stone', velocity: { x: 0, y: 0, z: 0 }, stamina: 1, thrown: null, landingSpeed: 0, feel: {}, teleport(p: { x: number; y: number; z: number }, yaw: number) { place(id, p, yaw); } };
      characters.set(id, c);
      return c;
    },
    createVehicle: (id: EntityId) => { const c = { id, setInput() {}, teleport() {}, speed: 0, rpm: 0, wheels: [], feel, thrown: null }; vehicles.set(id, c); return c; },
    vehicle: (id: number) => vehicles.get(id) ?? null, character: (id: number) => characters.get(id) ?? null, remove: (id: number) => { characters.delete(id); vehicles.delete(id); },
    addStatic: (owner: string) => { colliders.push(owner); return 0; }, addDynamic: (owner: string) => { colliders.push(owner); }, addProxy() {}, removeOwner() {},
    raycast: () => null, sphereCast: (_o: unknown, _d: unknown, _r: number, max: number) => max, impulse() {},
  } as unknown as Services['physics'];
  const sky = createEnvironment().port, sim = createEmptySim(), pursuit = { state: 'none', pursuers: 0, escape: 0 };
  sky.setClock(750);
  const s = {
    world, physics, sim: new Proxy(sim, { get: (q, k) => (k === 'pursuit' ? pursuit : Reflect.get(q, k, q)) }), materials: {}, entities, events, input: createInput().port, assets: { all: () => [], has: () => false },
    environment: sky, places: null, quality: createQuality('medium'), save: port, hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(), random: createRandom(42).stream,
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, fail).registry;
  const motion = o.real ? createPhysics(s) : null;
  await motion?.init();
  const home = { x: FAR[0], y: world.terrainHeight(...FAR), z: FAR[1] }, me = entities.spawn(EntityKind.Player, { authority: 'physics', position: home, yaw: 0, health: 100 });
  s.physics.createCharacter(me, home, 0);
  const mod: AnamDriftZonesModule = createAnamDriftZones(s, { headless: o.headless ?? true, audioContext: o.audio ?? null });
  const others = !o.others ? [] : [
    createDynamicEvents(s, () => Promise.resolve(readJson('events/world_events'))), createKuActivities(s, () => Promise.resolve(checkKuCatalog(readJson('ku_activities')))), createCampusSports(s, { headless: true, audioContext: null }), createWorldInteractions(s, { headless: true, audioContext: null }),
    createNpcInteractions(s, { headless: true }), createCampusCodex(s, { headless: true }), createCampusJobs(s, { headless: true, audioContext: null }), createCampusShuttleTravel(s, { headless: true, audioContext: null }), createCampusQuiz(s, { headless: true }),
  ];
  const game = new Game(s, content), toasts: string[] = [], toast = game.voice.toast.bind(game.voice);
  game.voice.toast = (title, ...rest) => { toasts.push(title); toast(title, ...rest); };
  for (const m of [...others, mod]) await m.init();
  colliders.length = 0;
  let tick = 0, seat: EntityId | null = null;
  s.hud.screen = 'playing';
  const solids = o.real ? new Solids(s, new Grid(layout.trees), new Grid(layout.props.map((p, id) => ({ ...p, id, state: 'up' as const, since: 0, held: false })))) : null;
  const step = (ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      const c = { tick: ++tick, dt: DT, timeS: tick * DT };
      if (solids && seat !== null) { const p = entities.get(seat)!.position; solids.update(p.x, p.z); }
      game.script(c); motion?.tick?.physics?.(c); motion?.tick?.resolve?.(c); game.resolve(c); mod.tick!.resolve!(c); events.flush();
    }
  };
  const draw = (dt = DT): void => { const c = { tick, frameDt: dt, alpha: 1 }; mod.frame!.animate!(c); mod.frame!.ui!(c); };
  const sit = (archetype: string, x: number = FAR[0], z: number = FAR[1], yaw = 0, kind: EntityKind = EntityKind.Vehicle): EntityId => {
    if (seat !== null) { game.body.vacate(seat); s.physics.remove(seat); entities.despawn(seat); }
    const p = { x, y: world.ground(x, z)!.y + 0.2, z };
    seat = entities.spawn(kind, { authority: 'physics', archetype, position: p, yaw, tags: new Set(['own']) });
    if (kind === EntityKind.Vehicle) s.physics.createVehicle(seat, archetype, p, yaw); else s.physics.createCharacter(seat, p, yaw);
    game.body.sit(seat);
    return seat;
  };
  /** Puts the seat somewhere with a speed and a nose that points past its way by some degrees. */
  const move = (x: number, z: number, dx: number, dz: number, speed: number, degrees: number, lift = 0): void => {
    if (seat === null) sit('sedan');
    entities.mutate(seat!, 'physics', (e) => { e.position = { x, y: world.ground(x, z)!.y + lift, z }; e.velocity = { x: dx * speed, y: 0, z: dz * speed }; e.yaw = Math.atan2(-dx, -dz) + (degrees * Math.PI) / 180; });
    step();
  };
  /** Carries the car over the gate, then along the centreline, and slides until the score is reached. Without an end it leaves through the far gate. */
  const glide = (id: ZoneId, { from = 0 as GateEnd, points = 0, until = Infinity, speed = 14, lift = 0 } = {}): void => {
    const c = courseById(id), g = c.gates[from], spot = (d: number): [number, number, number, number] => {
      if (d <= 0) return [g.x + g.inX * d, g.z + g.inZ * d, g.inX, g.inZ];
      const w = from === 0 ? d : c.length - d, sign = from === 0 ? 1 : -1;
      let i = 1;
      while (i < c.at.length - 1 && c.at[i]! < w) i++;
      const a = c.zone.points[i - 1]!, b = c.zone.points[i]!, l = c.at[i]! - c.at[i - 1]!, k = (w - c.at[i - 1]!) / l;
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, (sign * (b[0] - a[0])) / l, (sign * (b[1] - a[1])) / l];
    };
    if (seat === null) sit('sedan');
    for (let d = -3 * speed * DT; d < Math.min(until, c.length + 2 * speed * DT); d += speed * DT) {
      const [x, z, dx, dz] = spot(d);
      move(x, z, dx, dz, speed, mod.run && mod.controller!.meter.score < points ? 38 : 0, lift);
    }
  };
  /** Lets the car stand far away until a new run may begin. */
  const rest = (seconds = 1.2): void => { move(...FAR, 1, 0, 0, 0); step(Math.round(seconds / DT)); };
  const stored = (): SaveV1 => { const r = port.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; };
  step();
  // The other games get to know the running Game in their first ticks.
  for (let i = 0; i < 3; i++) for (const m of others) for (const phase of ['script', 'control', 'resolve'] as const) m.tick?.[phase]?.({ tick: ++tick, dt: DT, timeS: tick * DT });
  return {
    s, game, mod, storage, paid, toasts, colliders, pursuit, feel, step, draw, sit, move, glide, rest, stored,
    own: () => paid.filter((p) => p.reason.startsWith('driftzone:')).map((p) => p.delta),
    get seat() { return seat; },
    end(): void { solids?.clear(); mod.dispose(); for (const m of others) m.dispose(); game.dispose(); motion?.dispose(); },
  };
}
type Bench = Awaited<ReturnType<typeof setup>>;
async function withBench(o: BenchOptions, f: (b: Bench) => void | Promise<void>): Promise<void> { const b = await setup(o); try { await f(b); } finally { b.end(); } }
const begin = (b: Bench, id: ZoneId = 'beophu_s_curve', until = 20): void => { b.rest(); b.glide(id, { until, points: 1e9 }); assert.equal(b.mod.run?.course.zone.id, id, 'no run: ' + b.mod.blocked()); };

test('driving in: all eight gates start a run by themselves, and the far gate ends it', async () => {
  await withBench({}, (b) => {
    for (const { zone } of COURSES) for (const from of ENDS) {
      b.rest();
      b.glide(zone.id, { from, until: 10 });
      assert.deepEqual([b.mod.run?.course.zone.id, b.mod.run?.from], [zone.id, from], zone.id + from);
      assert.equal(b.s.hud.prompt, null, 'no key is asked for');
      b.rest();
      assert.equal(b.mod.lastCancel, 'moved');
      b.glide(zone.id, { from, points: 200 });
      assert.equal(b.mod.run, null);
      assert.equal(b.mod.receipt?.zone.id, zone.id, zone.id + from + ' ended by ' + b.mod.lastCancel);
      assert.ok(b.mod.receipt!.score >= 200 && b.mod.receipt!.score < 260);
    }
  });
});

test('driving in: straight through brings nothing, in no zone, direction or speed', async () => {
  await withBench({}, (b) => {
    for (const { zone } of COURSES) for (const from of ENDS) for (const speed of [8, 20, 28]) {
      b.rest();
      b.glide(zone.id, { from, speed });
      assert.deepEqual([b.mod.receipt?.score, b.mod.receipt?.stars, b.mod.receipt?.paid], [0, 0, 0], zone.id + from + ' at ' + speed);
    }
    assert.deepEqual(b.own(), []);
    for (const { zone } of COURSES) assert.equal(b.stored().progress[recordKey(zone.id)], undefined);
  });
});

test('driving in: only with an engine and tyres, at the height of the road, and not twice within a second', async () => {
  await withBench({}, (b) => {
    for (const [archetype, kind] of [['kickboard', EntityKind.Vehicle], ['tiger', EntityKind.Animal]] as const) { b.sit(archetype, ...FAR, 0, kind); b.glide('beophu_s_curve', { until: 6 }); assert.equal(b.mod.run, null, archetype); }
    for (const archetype of ['scooter', 'bus', 'taxi']) { b.sit(archetype); b.step(); b.glide('beophu_s_curve', { until: 6 }); assert.ok(b.mod.run, archetype); b.rest(); }
    b.glide('beophu_s_curve', { until: 6, lift: 6 });
    assert.equal(b.mod.run, null, 'on a bridge');
    begin(b);
    b.rest(0.2);
    b.glide('beophu_s_curve', { until: 3 });
    assert.equal(b.mod.run, null, 'too soon');
  });
});

// ---- a real car on the real physics, among the trunks and lamp posts of the street

/** How the driver of the tests drives. Found by trying some thousand styles on the same physics, then frozen. */
interface Style {
  /** m/s at the gate and on the straight */ readonly v0: number; readonly vg: number;
  /** seconds that the driver looks ahead, and how far to the outside of a bend he aims, metres */ readonly look: number; readonly bias: number;
  /** when a bend is worth a slide: seconds ahead, over how many metres, radians, and how far off the way */ readonly h0: number; readonly H: number; readonly thr: number; readonly ez: number;
  /** handbrake: seconds, widest angle, and the speed above which it is pulled again */ readonly tf: number; readonly amax: number; readonly vmax: number;
  /** steering in the slide: base, gain, least, and how far past the way the slide ends */ readonly b: number; readonly k: number; readonly lo: number; readonly e0: number;
  /** m/s^2 of side force that the braking before a bend counts on */ readonly ay: number;
  /** weaving about the centreline: metres, wavelength, phase */ readonly A: number; readonly lam: number; readonly ph: number;
}
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

interface Drive { readonly score: number; readonly stars: number; readonly finished: boolean; readonly why: string | null; readonly shock: number; readonly topSpeed: number; readonly widest: number }
/** Drives a course from one gate to the other with nothing but pedals, wheel and handbrake. slides: false for somebody who only wants to get through. */
function drive(b: Bench, id: ZoneId, from: GateEnd, style: Style, slides: boolean, archetype = 'sedan'): Drive {
  const course = courseById(id), { at: marks, length, zone: { points } } = course, g = course.gates[from], yaw = Math.atan2(-g.inX, -g.inZ);
  const middle = (d: number): [number, number] => {
    const s = from === 0 ? d : length - d;
    let i = 1;
    while (i < marks.length - 1 && marks[i]! < s) i++;
    const k = (s - marks[i - 1]!) / (marks[i]! - marks[i - 1]!), p = points[i - 1]!, q = points[i]!;
    return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  };
  const way = (d: number): [number, number] => {
    const q = middle(d);
    if (style.A === 0) return q;
    const p = middle(d - 1), n = middle(d + 1), l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1, o = style.A * Math.sin((d / style.lam) * 6.2832 + style.ph);
    return [q[0] - ((n[1] - p[1]) / l) * o, q[1] + ((n[0] - p[0]) / l) * o];
  };
  const heading = (p: readonly number[], q: readonly number[]): number => Math.atan2(q[1]! - p[1]!, q[0]! - p[0]!), course3 = (p: readonly number[], q: readonly number[]): number => Math.atan2(-(q[0]! - p[0]!), -(q[1]! - p[1]!));

  const old = b.mod.receipt, x0 = g.x - g.inX * 7, z0 = g.z - g.inZ * 7, seat = b.sit(archetype, x0, z0, yaw), e = b.s.entities.get(seat)!, c = b.s.physics.vehicle(seat)!, { massKg } = ARCHETYPES[archetype as 'sedan'];
  b.step();
  c.teleport({ x: x0, y: world.ground(x0, z0)!.y + 0.05, z: z0 }, yaw);
  // It comes along the street and is not standing at the gate.
  b.s.physics.impulse(seat, { x: -Math.sin(yaw) * massKg * style.v0, y: 0, z: -Math.cos(yaw) * massKg * style.v0 });
  let mode: 'grip' | 'flick' | 'slide' = 'grip', sign = 0, hand = 0, begun = false, shock = 0, topSpeed = 0, widest = 0;
  for (let n = 0; n < 40 * 60; n++) {
    const { run } = b.mod;
    if (run) begun = true;
    else if (begun || n > 90) break;
    const d = !run ? 0 : from === 0 ? b.mod.controller!.tracker.along : length - b.mod.controller!.tracker.along;
    const { x: vx, z: vz } = e.velocity, { x, z } = e.position, v = Math.hypot(vx, vz), angle = Math.atan2(vx * Math.cos(e.yaw) - vz * Math.sin(e.yaw), -vx * Math.sin(e.yaw) - vz * Math.cos(e.yaw));
    const ahead = d + style.look * v + 3, f0 = way(ahead - 3), f1 = way(ahead + 3), f2 = way(Math.min(length + 20, ahead + 9)), outside = Math.max(-1, Math.min(1, wrap(heading(f1, f2) - heading(f0, f1)) * 4)) * style.bias;
    const t = way(Math.min(length + 8, ahead)), t2 = way(Math.min(length + 9, ahead + 1)), l = Math.hypot(t2[0] - t[0], t2[1] - t[1]) || 1;
    const want = course3([x, z], [t[0] - ((t2[1] - t[1]) / l) * outside, t[1] + ((t2[0] - t[0]) / l) * outside]), off = wrap(want - (v > 3 ? Math.atan2(-vx, -vz) : e.yaw));
    const q0 = way(d + style.h0 * v), q1 = way(d + style.h0 * v + 6), q2 = way(d + style.h0 * v + 6 + style.H), q3 = way(Math.min(length + 20, d + style.h0 * v + 12 + style.H)), bend = wrap(course3(q2, q3) - course3(q0, q1));
    let pace = style.vg;
    for (let k = 0; k < 30; k += 3) {
      const a0 = way(d + k - 4), a1 = way(d + k), a2 = way(Math.min(length + 8, d + k + 4)), turn = Math.abs(wrap(heading(a1, a2) - heading(a0, a1)));
      if (turn > 0.03) pace = Math.min(pace, Math.sqrt((style.ay * 5) / turn + 12 * Math.max(0, k - 2)));
    }
    let input = { throttle: 0.5, brake: 0, steer: 0, handbrake: false };
    if (mode === 'grip') {
      input = { throttle: v < pace ? 1 : 0, brake: v > pace + 1 ? 1 : 0, steer: Math.max(-1, Math.min(1, -wrap(want - e.yaw) * 2.2)), handbrake: false };
      if (slides && run && v > 8.2 && d < length - 4 && (Math.abs(bend) > style.thr || Math.abs(off) > style.ez)) { mode = 'flick'; sign = Math.sign(Math.abs(off) > style.ez ? off : bend); hand = style.tf; }
    }
    if (mode === 'flick') {
      input = { throttle: 1, brake: 0, steer: -sign, handbrake: hand < style.tf - 1.5 * DT };
      hand -= DT;
      if (hand <= 0 || Math.abs(angle) > style.amax) mode = 'slide';
    } else if (mode === 'slide') {
      const into = Math.max(style.lo, Math.min(1, style.b + style.k * off * sign));
      input = { throttle: 1, brake: 0, steer: -sign * into, handbrake: v > style.vmax && into > 0.4 };
      if (off * sign < -style.e0 || Math.abs(angle) < 0.12 || v < 6.5 || d > length - 1.5) mode = 'grip';
    }
    if (n < 8) input = { throttle: 0.5, brake: 0, steer: 0, handbrake: false };
    c.setInput(input);
    b.step();
    shock = Math.max(shock, c.feel.shock);
    topSpeed = Math.max(topSpeed, v);
    if (run && v > 4) widest = Math.max(widest, (Math.abs(angle) * 180) / Math.PI);
  }
  const r = b.mod.receipt === old ? null : b.mod.receipt, score = b.mod.controller!.meter.score;
  return { score, stars: starsOf(course.zone, score), finished: r !== null, why: b.mod.lastCancel, shock, topSpeed, widest };
}

/** One style for each direction of each zone, and the stars it is good for. */
const STYLES: readonly { readonly id: ZoneId; readonly from: GateEnd; readonly stars: number; readonly style: Style }[] = [
  { id: 'gaeunsa_hairpin', from: 0, stars: 3, style: { v0: 9.3288, vg: 8.2216, look: 0.5108, bias: -1.1537, h0: 0.3643, H: 2.2818, thr: 0.3893, ez: 0.2818, tf: 0.2111, amax: 0.7209, vmax: 22.83, b: 0.1, k: 2.2565, lo: 0.3438, e0: 0.475, ay: 12.5876, A: 0, lam: 55.2468, ph: 1.0262 } },
  { id: 'gaeunsa_hairpin', from: 1, stars: 2, style: { v0: 11.5158, vg: 10.7864, look: 0.7502, bias: -2, h0: 0.2337, H: 2.691, thr: 0.5306, ez: 0.4, tf: 0.325, amax: 0.8661, vmax: 21.1516, b: 0.3874, k: 0.5, lo: 0.1624, e0: 0.2388, ay: 25.0931, A: 0.5027, lam: 16.8329, ph: 5.2455 } },
  { id: 'inchon_hill_bend', from: 0, stars: 1, style: { v0: 13.1091, vg: 8.5101, look: 0.4684, bias: 1.1604, h0: 0.132, H: 10.9503, thr: 0.5392, ez: 0.0952, tf: 0.1606, amax: 0.5729, vmax: 17.5631, b: 0.2026, k: 2.7296, lo: 0.2716, e0: 0.0503, ay: 12.9996, A: 0, lam: 30, ph: 0 } },
  { id: 'inchon_hill_bend', from: 1, stars: 3, style: { v0: 12.4326, vg: 17.8907, look: 0.6005, bias: -1.557, h0: 0.1187, H: 8.0136, thr: 0.4929, ez: 0.3428, tf: 0.2087, amax: 0.7779, vmax: 23.489, b: 0.2634, k: 0.5, lo: 0.1975, e0: 0.05, ay: 20.3244, A: 0.0846, lam: 44.4125, ph: 3.8766 } },
  { id: 'anam_ogeori_corner', from: 0, stars: 3, style: { v0: 8.7358, vg: 16.2061, look: 0.4877, bias: -1.6424, h0: 0.8, H: 6.6056, thr: 0.5216, ez: 0.3413, tf: 0.5152, amax: 0.3984, vmax: 10.8859, b: 0.4162, k: 0.5, lo: 0.2762, e0: 0.1943, ay: 24.1313, A: 0, lam: 30, ph: 0 } },
  { id: 'anam_ogeori_corner', from: 1, stars: 3, style: { v0: 9.8317, vg: 10.8664, look: 0.732, bias: -2, h0: 0.2299, H: 2.8684, thr: 0.5382, ez: 0.3935, tf: 0.3281, amax: 0.8232, vmax: 21.4837, b: 0.3817, k: 0.5074, lo: 0.16, e0: 0.2156, ay: 25.3327, A: 0, lam: 30, ph: 0 } },
  { id: 'beophu_s_curve', from: 0, stars: 3, style: { v0: 15, vg: 19.3679, look: 0.6362, bias: -1.6819, h0: 0.4204, H: 12.633, thr: 0.4585, ez: 0.4, tf: 0.2551, amax: 0.7979, vmax: 21.8816, b: 0.1795, k: 0.7232, lo: 0.1863, e0: 0.0919, ay: 18.7671, A: 0.313, lam: 34.2069, ph: 4.1296 } },
  { id: 'beophu_s_curve', from: 1, stars: 3, style: { v0: 18.3148, vg: 21.4478, look: 0.6227, bias: -1.9369, h0: 0.3796, H: 10.7347, thr: 0.4252, ez: 0.3594, tf: 0.1713, amax: 0.8031, vmax: 20.4533, b: 0.1801, k: 0.5, lo: 0.1856, e0: 0.1396, ay: 20.1809, A: 0, lam: 20.9686, ph: 4.1282 } },
];

test('real driving: sliding brings stars from all eight gates, and three in every zone, without a crash', async (t) => {
  assert.equal(STYLES.length, 8);
  const reached = new Map<ZoneId, number>();
  for (const { id, from, stars, style } of STYLES) await withBench({ real: true }, (b) => {
    const r = drive(b, id, from, style, true), what = id + (from === 0 ? ' forwards ' : ' backwards ');
    t.diagnostic(what + r.score + ' points, ' + r.stars + ' stars, up to ' + (r.topSpeed * 3.6).toFixed(0) + ' km/h and ' + r.widest.toFixed(0) + ' degrees');
    assert.ok(r.finished, what + 'ended by ' + r.why);
    assert.ok(r.stars >= stars, what + 'brings ' + r.score);
    assert.ok(r.shock < CRASH_SHOCK, what + 'hits something with ' + r.shock.toFixed(1) + ' m/s');
    assert.equal(b.mod.receipt!.score, r.score);
    assert.deepEqual(b.own(), [STAR_WON[r.stars as 1 | 2 | 3]]);
    reached.set(id, Math.max(reached.get(id) ?? 0, r.stars));
  });
  assert.deepEqual([...reached.values()], [3, 3, 3, 3]);
});

test('real driving: whoever only drives through, slowly or fast, gets no star in any zone or direction', async (t) => {
  await withBench({ real: true }, (b) => {
    const calm: Style = { v0: 8, vg: 9, look: 0.2, bias: 0, h0: 0, H: 6, thr: 9, ez: 9, tf: 0, amax: 1, vmax: 99, b: 0, k: 0, lo: 0, e0: 0, ay: 2, A: 0, lam: 30, ph: 0 };
    let most = 0;
    for (const { zone } of COURSES) for (const from of ENDS) for (const vg of [9, 14, 20]) {
      b.step(80);
      const r = drive(b, zone.id, from, { ...calm, v0: Math.min(12, vg), vg }, false), what = zone.id + from + ' at ' + vg + ' m/s';
      assert.ok(r.finished, what + ' ended by ' + r.why);
      assert.equal(r.stars, 0, what + ' brings ' + r.score);
      assert.ok(r.score < zone.goals[0] / 4, what + ' brings ' + r.score);
      most = Math.max(most, r.score);
    }
    t.diagnostic('at most ' + most + ' points');
    assert.deepEqual(b.own(), []);
  });
});

// ---- what ends a run

test('guards: getting out, menus, missions, chases, a fall and other games stop a run and hold up a start, without pay or record', async () => {
  await withBench({ others: true }, (b) => {
    const { s, game } = b, id = s.entities.playerId, set = (f: (e: { vehicle: unknown; downedS: number }) => void): void => { s.entities.mutate(id, 'physics', (e) => { f(e as never); }); };
    const own = (o: object, key: string, value: unknown): [() => void, () => void] => {
      const was = Object.getOwnPropertyDescriptor(o, key);
      return [() => { Object.defineProperty(o, key, { get: () => value, configurable: true }); }, () => { if (was) Object.defineProperty(o, key, was); else delete (o as Record<string, unknown>)[key]; }];
    };
    const screen = (v: 'paused' | 'map' | 'phone' | 'result'): [() => void, () => void] => [() => { s.hud.screen = v; }, () => { s.hud.screen = 'playing'; }];
    let car: unknown = null;
    const cases: Record<string, readonly [why: string, on: () => void, off: () => void]> = {
      out: ['onfoot', () => { car = s.entities.get(id)!.vehicle; set((e) => { e.vehicle = null; }); }, () => { set((e) => { e.vehicle = car; }); }],
      paused: ['menu', ...screen('paused')], map: ['menu', ...screen('map')], phone: ['menu', ...screen('phone')], result: ['menu', ...screen('result')],
      fall: ['downed', () => { set((e) => { e.downedS = 5; }); }, () => { set((e) => { e.downedS = 0; }); }],
      mission: ['mission', ...own(game.missions, 'running', 'race')], opening: ['mission', ...own(game.opening, 'running', true)], clock: ['mission', () => { s.hud.timer = { label: '', remainingS: 9, warnBelowS: 3 }; }, () => { s.hud.timer = null; }],
      warning: ['pursuit', ...own(game.warning, 'level', 1)], chase: ['pursuit', () => { b.pursuit.state = 'chasing'; }, () => { b.pursuit.state = 'none'; }], search: ['pursuit', () => { b.pursuit.state = 'searching'; }, () => { b.pursuit.state = 'none'; }],
      ku: ['event', ...own(kuManagerOf(s)!, 'active', {})], sports: ['event', ...own(campusSportsOf(s)!, 'active', 'hoops')], talk: ['event', ...own(npcInteractionsOf(s)!.talk, 'activeSession', {})], job: ['event', ...own(campusJobsOf(s)!.jobs, 'routine', { kind: 'none' })],
      shuttle: ['event', ...own(campusShuttleOf(s)!, 'phase', { kind: 'map' })], bench: ['event', ...own(worldInteractionsOf(s)!.seats, 'sitting', true)],
      codex: ['layer', ...own(campusCodexOf(s)!.api, 'isOpen', true)], quiz: ['layer', ...own(campusQuizOf(s)!.quiz, 'round', {})],
    };
    const only = (): void => { b.mod.tick!.resolve!({ tick: 0, dt: DT, timeS: 0 }); }, g = courseById('beophu_s_curve').gates[0];
    /** The car over the line within one tick of the module, without the Game in between. */
    const over = (): void => { for (const d of [-0.2, 0.1]) { s.entities.mutate(b.seat!, 'physics', (e) => { e.position = { x: g.x + g.inX * d, y: world.ground(g.x, g.z)!.y, z: g.z + g.inZ * d }; }); only(); } };
    for (const [name, [why, on, off]] of Object.entries(cases)) {
      begin(b);
      assert.ok(b.mod.controller!.meter.score > 0);
      on();
      only();
      assert.deepEqual([b.mod.run, b.mod.lastCancel, b.mod.receipt], [null, why, null], name + ' ends the run');
      off();
      b.rest();
      on();
      assert.equal(b.mod.blocked(), why, name);
      over();
      assert.equal(b.mod.run, null, name + ' holds up the start');
      off();
      assert.equal(b.mod.blocked(), null, 'after ' + name);
    }
    // An event that begins by itself beside the road must not cost a run.
    const [on, off] = own(directorOf(s)!, 'current', {});
    begin(b);
    on();
    only();
    assert.ok(b.mod.run, 'ended by ' + b.mod.lastCancel);
    off();
    b.rest();
    on();
    assert.equal(b.mod.blocked(), 'event');
    over();
    assert.equal(b.mod.run, null);
    off();
    assert.deepEqual(b.own(), []);
    assert.ok(!Object.keys(game.g.progress).some((k) => k.startsWith('driftzone.')));
    assert.ok(b.toasts.includes(courseById('beophu_s_curve').zone.name));
  });
});

test('guards: leaving the road, turning back, standing, circling, a jump, a new car, broken numbers and a run without end', async () => {
  await withBench({}, (b) => {
    const c = courseById('beophu_s_curve'), p = c.zone.points[5]!, q = c.zone.points[6]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]), dx = (q[0] - p[0]) / l, dz = (q[1] - p[1]) / l, half = p[2] / 2 + c.zone.roomM;
    /** Beside the road, sideways from the point where begin() leaves the car. */
    const aside = (metresOff: number, ticks: number): void => { const { x, z } = b.s.entities.get(b.seat!)!.position, t = new Tracker(); t.begin(c, 0); t.move(x, z); for (let d = 0.5; d <= metresOff; d += 0.5) b.move(x - dz * d, z + dx * d, dx, dz, 8, 0); for (let i = 0; i < ticks && b.mod.run; i++) b.move(x - dz * metresOff, z + dx * metresOff, dx, dz, 8, 0); };
    begin(b, c.zone.id, c.at[5]!);
    aside(half - 0.5, 90);
    assert.ok(b.mod.run, 'the edge still counts');
    b.rest();
    begin(b, c.zone.id, c.at[5]!);
    aside(half + 2, 40);
    assert.ok(b.mod.run, 'for less than ' + OFF_S + ' s');
    aside(1, 40);
    assert.equal(b.mod.lastCancel, 'offcourse');
    begin(b, c.zone.id, c.at[5]!);
    aside(half + OFF_FAR_M + 1, 0);
    assert.deepEqual([b.mod.run, b.mod.lastCancel], [null, 'offcourse'], 'far away at once');

    const told = b.toasts.length, g = c.gates[0];
    b.rest();
    b.glide(c.zone.id, { until: 4 });
    for (let d = 3; d > -1; d -= 0.2) b.move(g.x + g.inX * d, g.z + g.inZ * d, -g.inX, -g.inZ, 12, 0);
    assert.deepEqual([b.mod.run, b.mod.lastCancel, b.toasts.length], [null, 'back', told], 'turned round, without a word');

    begin(b);
    const { x, z } = b.s.entities.get(b.seat!)!.position;
    for (let i = 0; i < (STOP_S - 0.2) / DT; i++) b.move(x, z, dx, dz, 0, 0);
    assert.ok(b.mod.run, 'a spin through a standstill');
    for (let i = 0; i < 0.4 / DT; i++) b.move(x, z, dx, dz, 0, 0);
    assert.equal(b.mod.lastCancel, 'stopped');

    begin(b);
    const at0 = b.s.entities.get(b.seat!)!.position, circle = (seconds: number): number => { const was = b.mod.controller!.meter.score; for (let i = 0; i < seconds / DT; i++) b.move(at0.x + Math.sin(i / 9) * 1.5, at0.z + Math.cos(i / 9) * 1.5, dx, dz, 10, 40); return b.mod.controller!.meter.score - was; };
    // One time round may still find a new metre and a half.
    circle(STALL_S + 1.5);
    assert.equal(circle(3), 0, 'circles on one spot bring nothing');
    assert.ok(b.mod.run);
    (b.mod.run as { t: number }).t = LIMIT_S;
    b.move(at0.x, at0.z, dx, dz, 10, 0);
    assert.equal(b.mod.lastCancel, 'timeout');

    begin(b);
    b.sit('hatchback', at0.x, at0.z);
    b.step();
    assert.equal(b.mod.lastCancel, 'moved', 'another car');
    begin(b);
    b.move(at0.x, at0.z, dx, dz, NaN, 0);
    assert.deepEqual([b.mod.run, b.mod.lastCancel], [null, 'moved'], 'no number');
    b.sit('sedan');
    begin(b);
    b.mod.reset!(1);
    assert.equal(b.mod.run, null);
    assert.deepEqual(b.own(), []);
  });
});

// ---- pay and save

const goal = (id: ZoneId, stars: 1 | 2 | 3): number => courseById(id).zone.goals[stars - 1]!;

test('pay: only the difference to the best run, whatever comes in between', async () => {
  await withBench({}, (b) => {
    const id = 'inchon_hill_bend', key = recordKey(id);
    let best = 0;
    for (const [stars, paid] of [[1, 2000], [1, 0], [2, 2000], [1, 0], [3, 2000], [3, 0]] as const) {
      b.rest();
      const before = b.own().length;
      b.glide(id, { points: goal(id, stars) });
      const r = b.mod.receipt!;
      assert.equal(r.stars, stars);
      assert.equal(r.newBest, r.score > best);
      best = Math.max(best, r.score);
      assert.deepEqual([r.best, r.paid, r.bonus], [best, paid, 0]);
      assert.deepEqual(b.own().slice(before), paid ? [paid] : []);
      assert.equal(b.stored().progress[key], best);
    }
    assert.equal(b.own().reduce((n, v) => n + v, 0), 6000);
    assert.equal(b.stored().player.money, 9000, 'saved together');
    b.step(Math.ceil(RESULT_S / DT) + 1);
    assert.equal(b.mod.receipt, null, 'the result goes away');
  });
});

test('pay: a first run with three stars gets everything at once, from the other end too', async () => {
  await withBench({}, (b) => { b.glide('gaeunsa_hairpin', { from: 1, points: goal('gaeunsa_hairpin', 3) }); assert.deepEqual([b.mod.receipt?.stars, b.mod.receipt?.paid], [3, 6000], 'ended by ' + b.mod.lastCancel); assert.deepEqual(b.own(), [6000]); });
});

test('twelve stars: twelve thousand and the title once, also after loading', async () => {
  const storage = new Map<string, string>(), crowned = (b: Bench): number => b.toasts.filter((t) => t === COMPLETE_TITLE).length;
  await withBench({ storage }, (b) => {
    for (const { id } of DRIFT_ZONES.slice(0, 3)) { b.rest(); b.glide(id, { points: goal(id, 3) }); assert.equal(b.mod.receipt?.stars, 3, id); }
    b.rest();
    b.glide('beophu_s_curve', { points: goal('beophu_s_curve', 2) });
    assert.deepEqual([b.mod.receipt!.total, crowned(b), b.mod.api.snapshot().title, b.stored().progress[COMPLETE_KEY]], [11, 0, null, undefined]);
  });
  await withBench({ storage, save: null }, (b) => {
    assert.equal(load(b.s.save).status, 'loaded');
    assert.equal(b.mod.api.snapshot().totalStars, 11);
    b.glide('beophu_s_curve', { points: goal('beophu_s_curve', 3) });
    assert.deepEqual([b.mod.receipt!.paid, b.mod.receipt!.bonus, b.mod.receipt!.total], [2000, 12_000, 12]);
    assert.deepEqual([b.own(), crowned(b), b.stored().progress[COMPLETE_KEY]], [[2000, 12_000], 1, 1]);
    b.rest();
    b.glide('beophu_s_curve', { points: goal('beophu_s_curve', 3) + 50 });
    assert.deepEqual([b.mod.receipt!.bonus, crowned(b), b.own().length], [0, 1, 2]);
  });
  await withBench({ storage, save: null }, (b) => {
    assert.equal(b.game.g.money, 3000 + 4 * 6000 + 12_000);
    b.glide('gaeunsa_hairpin', { points: goal('gaeunsa_hairpin', 3) + 80 });
    assert.deepEqual([b.own(), crowned(b)], [[], 0]);
    assert.equal(b.mod.api.snapshot().title, COMPLETE_TITLE);
    b.s.hud.screen = 'title';
    b.mod.reset!(1);
    assert.equal(b.mod.api.snapshot().totalStars, 12, 'behind the title the stored records are shown');
  });
});

test('save: a broken or edited record is read safely and pays nothing twice', async () => {
  for (const bad of [undefined, NaN, Infinity, -5, 0, 0.4, '900', null, {}]) assert.equal(recordOf(bad), 0, String(bad));
  assert.deepEqual([recordOf(1234.9), recordOf(9e12)], [1234, MAX_SCORE]);
  await withBench({ save: saveWith({ 'driftzone.gaeunsa_hairpin': 9e9, 'driftzone.beophu_s_curve': 0.5, 'driftzone.unknown': 7 }) }, (b) => {
    assert.deepEqual(b.mod.api.snapshot().zones.map((q) => [q.best, q.stars]), [[MAX_SCORE, 3], [0, 0], [0, 0], [0, 0]]);
    b.glide('gaeunsa_hairpin', { points: goal('gaeunsa_hairpin', 3) });
    assert.deepEqual([b.mod.receipt!.newBest, b.mod.receipt!.paid, b.own().length], [false, 0, 0]);
    // Values that no save could hold, put into the running game.
    for (const bad of [NaN, -3, 'x']) {
      (b.game.g.progress as Record<string, unknown>)[recordKey('anam_ogeori_corner')] = bad;
      assert.equal(b.mod.api.snapshot().zones[2]!.best, 0);
    }
    b.rest();
    b.glide('anam_ogeori_corner', { points: goal('anam_ogeori_corner', 1) });
    assert.deepEqual([b.mod.receipt!.newBest, b.mod.receipt!.paid], [true, 2000]);
    assert.ok(Number.isInteger(b.stored().progress[recordKey('anam_ogeori_corner')]));
  });
  const storage = new Map<string, string>();
  await withBench({ storage }, () => {});
  for (const k of storage.keys()) storage.set(k, '{broken');
  await withBench({ storage, save: null }, (b) => { assert.equal(b.mod.api.snapshot().totalStars, 0); b.glide('beophu_s_curve', { points: 100 }); assert.equal(b.mod.run, null); assert.equal(b.mod.blocked(), 'mission', 'the opening of a new game'); });
});

// ---- the gates

const look = (b: Bench, x: number, z: number): void => { b.s.camera.position.set(x, 900, z); b.draw(); };

test('drawing: two instanced draw calls at most, no light, shadow or collider, and the root at the origin', async () => {
  await withBench({}, (b) => {
    const v = b.mod.visuals!, meshes = v.root.children as InstancedMesh[];
    assert.deepEqual([v.root.name, ...v.root.position.toArray(), v.root.parent === b.s.scene], ['anam_drift_zones', 0, 0, 0, true]);
    assert.deepEqual([meshes.length, MAX_DRAW_CALLS], [2, 2]);
    let lights = 0;
    v.root.traverse((o) => { if (o instanceof Light) lights++; assert.equal(o.castShadow, false); });
    assert.equal(lights, 0);
    for (const m of meshes) { assert.ok(m instanceof InstancedMesh); assert.equal(Array.isArray(m.material), false); }
    for (const c of COURSES) for (const g of c.gates) { look(b, g.x, g.z); assert.equal(v.drawCalls, 2); }
    b.glide('beophu_s_curve', { points: 300 });
    b.draw();
    assert.deepEqual(b.colliders, []);
    for (const f of readdirSync(ROOT + 'src/gameplay/anam_drift_zones')) assert.doesNotMatch(source('src/gameplay/anam_drift_zones/' + f), /addStatic|addDynamic|addProxy|PointLight|SpotLight|Math\.random|Date\.now|!important|fetch\(/, f);
  });
});

test('drawing: slim pylons in a crimson and gold chequer, upright on the drawn pavement beside every gate', async () => {
  const body = buildPylon(), lamp = buildLamp(), p = body.getAttribute('position'), c = body.getAttribute('color'), counts = { crimson: 0, gold: 0 };
  let reach = 0, low = Infinity, high = -Infinity;
  for (const g of [body, lamp]) { const q = g.getAttribute('position'); assert.ok([...q.array, ...g.getAttribute('normal').array].every(Number.isFinite)); for (let i = 0; i < q.count; i++) { reach = Math.max(reach, Math.hypot(q.getX(i), q.getZ(i))); low = Math.min(low, q.getY(i)); high = Math.max(high, q.getY(i)); } }
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.2) counts[c.getY(i) > 0.2 ? 'gold' : 'crimson']++;
  assert.ok(reach <= PYLON_REACH_M && low >= -FOOT_DEPTH_M - 1e-6, reach + ' m');
  near(high, PYLON_HEIGHT_M, 1e-6, 'height');
  assert.ok(counts.crimson > 500 && Math.abs(counts.crimson - counts.gold) < 40, JSON.stringify(counts));
  assert.ok((p.count + lamp.getAttribute('position').count) / 3 < 600);
  assert.deepEqual([CRIMSON, GOLD > 0], [0x8b0029, true]);
  await withBench({}, (b) => {
    const m = new Matrix4(), v = new Vector3(), { pylons: mesh } = b.mod.visuals!;
    for (const q of pylons) {
      look(b, q.x, q.z);
      const spots = [...Array(mesh.count).keys()].map((i) => { mesh.getMatrixAt(i, m); return v.setFromMatrixPosition(m).clone(); }), mine = spots.find((s) => Math.hypot(s.x - q.x, s.z - q.z) < 0.01);
      assert.ok(mine, q.id);
      near(mine.y, world.ground(q.x, q.z)!.y + q.zone.lift, 1e-3, q.id + ' on the ground');
    }
  });
});

test('drawing: gates disappear 140 m away on the ground plane, and buffers are only sent when something changes', async () => {
  await withBench({}, (b) => {
    const v = b.mod.visuals!, g = courseById('beophu_s_curve').gates[0], [a] = pylonsOf(g);
    assert.equal(CULL_DISTANCE_M, 140);
    const nearest = (x: number, z: number): number => pylons.filter((p) => Math.hypot(p.x - x, p.z - z) <= CULL_DISTANCE_M).length;
    for (const [x, z] of [[a.x + 139.9, a.z], [a.x + 140.1, a.z], [a.x, a.z + 139.9], [a.x, a.z - 200], [0, 0]] as const) { look(b, x, z); assert.equal(v.shown, nearest(x, z)); }
    look(b, 3000, 3000);
    assert.deepEqual([v.drawCalls, v.pylons.visible, v.lamps.visible], [0, false, false]);
    look(b, NaN, 0);
    assert.equal(v.drawCalls, 0);
    look(b, g.x, g.z);
    const { version } = v.pylons.instanceMatrix, colours = (): string => [...v.lamps.instanceColor!.array].slice(0, v.shown * 3).map((n) => n.toFixed(2)).join();
    look(b, g.x + 3, g.z);
    assert.equal(v.pylons.instanceMatrix.version, version);
    const waiting = colours();
    b.glide('beophu_s_curve', { until: 8 });
    look(b, g.x, g.z);
    assert.notEqual(colours(), waiting, 'a run lights the gate to reach');
  });
});

test('drawing: a frame makes no objects, and dispose may come twice', async () => {
  await withBench({}, async (b) => {
    const v = b.mod.visuals!, g = courseById('beophu_s_curve').gates[0], objects = b.s.scene.children.length;
    const frame = { tick: 0, frameDt: DT, alpha: 1 }, animate = b.mod.frame!.animate!, grown = (): number => {
      for (let i = 0; i < 20_000; i++) animate(frame);
      // The garbage collector may clear up in the middle of a stretch and hide what it cost, so the middle one of nine counts.
      return [...Array(9).keys()].map(() => { const heap = process.memoryUsage().heapUsed; for (let i = 0; i < 20_000; i++) animate(frame); return process.memoryUsage().heapUsed - heap; }).sort((p, q) => p - q)[4]!;
    };
    b.s.camera.position.set(g.x, 20, g.z);
    // One object of 16 bytes in every frame would be 320 000 bytes.
    assert.ok(grown() < 100_000, 'a frame between two runs makes objects');
    b.glide('beophu_s_curve', { until: 8 });
    assert.ok(b.mod.run);
    assert.ok(grown() < 100_000, 'a frame of a run makes objects');
    assert.equal(v.drawCalls, 2);
    let freed = 0;
    for (const m of [v.pylons, v.lamps]) { m.geometry.addEventListener('dispose', () => { freed++; }); (m.material as { addEventListener(t: string, f: () => void): void }).addEventListener('dispose', () => { freed++; }); }
    b.mod.dispose();
    b.mod.dispose();
    v.dispose();
    v.update(g, null);
    assert.deepEqual([freed, v.drawCalls, b.s.scene.children.length, b.mod.run, b.mod.visuals], [4, 0, objects - 1, null, null]);
    b.glide('beophu_s_curve', { until: 8 });
    assert.equal(b.mod.run, null, 'a stopped module measures nothing');
    await b.mod.init();
    await b.mod.init();
    assert.equal(b.s.scene.children.filter((o) => o.name === 'anam_drift_zones').length, 1);
    b.rest();
    b.glide('beophu_s_curve', { until: 8 });
    assert.ok(b.mod.run, 'it can start again');
    assert.equal(createModule(b.s).name, 'anam_drift_zones');
  });
});

// ---- sound

function fakeAudio(time = 2) {
  const log = { starts: 0, peak: 0, bad: [] as string[], closed: 0, writes: 0, pitches: [] as number[] };
  const check = (op: string, v: number, t: number): void => { log.writes++; if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0 || (op === 'exp' && v <= 0)) log.bad.push([op, v, t].join(' ')); };
  const param = (level = false) => ({ setValueAtTime(v: number, t: number) { check('set', v, t); if (level) log.peak = Math.max(log.peak, v); else log.pitches.push(v); }, exponentialRampToValueAtTime(v: number, t: number) { check('exp', v, t); if (level) log.peak = Math.max(log.peak, v); } });
  const ctx = {
    currentTime: time, sampleRate: 48000, state: 'running', destination: {}, async resume() {}, async close() { log.closed++; },
    createOscillator: () => ({ type: 'sine', frequency: param(), connect() {}, start(t: number) { check('start', 0, t); log.starts++; }, stop(t: number) { check('stop', 0, t); } }), createGain: () => ({ gain: param(true), connect() {} }),
  };
  return { ctx: ctx as unknown as SynthAudioContext, log };
}
const all = (a: DriftSynth): void => { a.enter(); for (const n of [1, 2, 3, 4]) a.combo(n); for (const n of [0, 1, 2, 3]) a.finish(n); };

test('sound: entry, rising chain notes and a fanfare at the volume of the player, with no number that Web Audio refuses', () => {
  const was = { ...settings.now };
  try {
    settings.set('master', 1); settings.set('effects', 1);
    const loud = fakeAudio(); all(new DriftSynth(loud.ctx)); assert.deepEqual(loud.log.bad, []); assert.ok(loud.log.writes > 100);
    const notes = [1, 2, 3, 4].map((n) => { const a = fakeAudio(); new DriftSynth(a.ctx).combo(n); return a.log.pitches[0]!; }); assert.deepEqual(notes, [...new Set(notes)].sort((a, b) => a - b));
    settings.set('master', 0.5); const soft = fakeAudio(); all(new DriftSynth(soft.ctx)); near(soft.log.peak, loud.log.peak / 2, 1e-6, 'half as loud');
    settings.set('master', 1); settings.set('effects', 0); const mute = fakeAudio(); all(new DriftSynth(mute.ctx)); assert.equal(mute.log.starts, 0);
    settings.set('effects', 1);
    for (const t of [NaN, Infinity, -3]) { const odd = fakeAudio(t), a = new DriftSynth(odd.ctx); all(a); a.combo(NaN); a.combo(Infinity); a.finish(NaN); a.finish(-Infinity); assert.deepEqual(odd.log.bad, [], String(t)); }
  } finally { for (const k of ['master', 'effects'] as const) settings.set(k, was[k]); }
  for (const none of [new DriftSynth(), new DriftSynth(null)]) { all(none); none.dispose(); none.dispose(); all(none); }
  const { ctx, log } = fakeAudio(), a = new DriftSynth(ctx); a.dispose(); all(a); assert.deepEqual([log.closed, log.starts], [0, 0], 'a context of others stays open');
});

test('sound: a run plays its entry, four steps of the chain and the fanfare', async () => {
  const { ctx, log } = fakeAudio();
  await withBench({ audio: ctx }, (b) => {
    b.glide('inchon_hill_bend', { until: 1 });
    assert.equal(log.starts, 2, 'entry');
    b.rest(); log.starts = 0;
    b.glide('inchon_hill_bend', { points: 1e9 });
    assert.equal(b.mod.receipt!.stars, 3);
    assert.equal(log.starts, 2 + 4 * 2 + 8);
  });
  assert.deepEqual(log.bad, []);
});

// ---- the card

test('style: every rule starts at :where(.adz-root), in crimson #8b0029, ivory #f7f4ee and ink #1a1715', () => {
  const selectors = [...ANAM_DRIFT_ZONES_CSS.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(',')).map((q) => q.trim());
  assert.ok(selectors.length > 18);
  for (const q of selectors) assert.ok(q.startsWith(':where(.adz-root)'), q);
  for (const c of ['#8b0029', '#f7f4ee', '#1a1715', 'pointer-events: none']) assert.ok(ANAM_DRIFT_ZONES_CSS.includes(c), c);
  for (const q of ['.verdict', '.pa-dock', '.pa-radio-toast', '.afm-card', '.ast-card', '.crc-card', '.cst-card', '.cq-card', '.cj-card', '.ccx-card', '.ade-card']) assert.ok(NEIGHBOURS.split(',').includes(q), q);
});

const touches = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });

test('layout: the card touches nothing of the HUD in any window, and is hidden rather than laid over something', () => {
  // Boxes of the HUD as Chromium lays them out at 1280x720 and 1920x1080, from the test of campus_running_club, and the card of the speed cameras. The card itself is as large as Chromium makes its result.
  const screens: [number, number, number, number, Box[]][] = [
    [1280, 720, 375, 114, [box(23, 23, 368, 79), box(497, 23, 783, 107), box(927, 23, 1257, 210), box(23, 131, 368, 185), box(1107, 157, 1260, 247), box(409, 77, 871, 123)]],
    [1920, 1080, 451, 138, [box(27, 27, 442, 95), box(789, 27, 1131, 129), box(1496, 27, 1893, 251), box(1737, 257, 1898, 347), box(708, 86, 1212, 132)]],
    [1024, 640, 350, 108, [box(16, 16, 300, 110), box(392, 16, 632, 60), box(694, 16, 1008, 160)]],
    [2560, 1440, 525, 150, [box(2100, 16, 2544, 260), box(1090, 64, 1470, 168), box(1132, 178, 1428, 282)]],
  ];
  for (const [w, h, cw, ch, boxes] of screens) {
    const spot = placeCard(cw, ch, w, h, boxes);
    assert.ok(spot, w + ' x ' + h);
    const mine = box(spot.left, spot.top, spot.left + cw, spot.top + ch);
    for (const q of boxes) assert.equal(touches(mine, q), false, w + ': ' + JSON.stringify(q));
    assert.ok(mine.left >= GAP_PX && mine.right <= w - GAP_PX && mine.bottom <= h / 2, 'the road stays in sight');
    assert.deepEqual(placeCard(cw, ch, w, h, []), { left: Math.round((w - cw) / 2), top: TOP_PX });
  }
  assert.equal(placeCard(400, 100, 1280, 720, [box(0, 0, 1280, 500)]), null);
  assert.deepEqual(placeCard(400, 100, 1280, 720, [box(500, 0, 500, 900)]), { left: 440, top: TOP_PX }, 'things without a size are not in the way');
});

/** As much of a page as the card uses. */
class FakeElement {
  readonly children: (FakeElement | string)[] = []; readonly dataset: Record<string, string> = {}; readonly attributes: Record<string, string> = {}; readonly style: Record<string, string> = {}; readonly tag: string;
  parent: FakeElement | null = null; hidden = false; writes = 0;
  readonly classList = { toggle: (c: string, on: boolean) => { this.attributes.class = [...this.classes.filter((q) => q !== '' && q !== c), ...(on ? [c] : [])].join(' '); } };
  constructor(tag: string) { this.tag = tag; }
  get classes(): string[] { return (this.attributes.class ?? '').split(' '); }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  append(...list: (FakeElement | string)[]): void { for (const c of list) { if (c instanceof FakeElement) { c.remove(); c.parent = this; } this.children.push(c); } }
  remove(): void { const l = this.parent?.children; if (l) l.splice(l.indexOf(this), 1); this.parent = null; }
  getBoundingClientRect() { const left = parseFloat(this.style.left ?? '0'), top = parseFloat(this.style.top ?? '0'); return { left, top, right: left + 375, bottom: top + 112, width: 375, height: 112 }; }
  get text(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.text)).join(''); }
  set textContent(v: string) { this.writes++; this.children.splice(0, this.children.length, v); }
  all(cls: string): FakeElement[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...(c.classes.includes(cls) ? [c] : []), ...c.all(cls)])); }
}

test('page: live score, multiplier, stars and progress, then the result for six seconds, and nothing left', async () => {
  // The Game paints its street signs on canvases while it starts, so it starts before there is a page.
  await withBench({}, async (b) => {
    const names = ['document', 'window', 'getComputedStyle', 'innerWidth', 'innerHeight'] as const, had = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n)), head = new FakeElement('head'), host = new FakeElement('div');
    const state = { layer: false, others: [] as object[] }, win: { __anamDriftZones?: { snapshot(): { zones: { best: number }[] } } } = {};
    const page = { head, body: host, createElement: (t: string) => new FakeElement(t), createElementNS: (_: string, t: string) => new FakeElement(t), getElementById: () => host, querySelector: () => (state.layer ? host : null), querySelectorAll: () => state.others };
    const values: unknown[] = [page, win, () => ({ visibility: 'visible', opacity: '1' }), 1280, 720], text = (cls: string): string => host.all(cls).map((e) => e.text).join('|');
    names.forEach((n, i) => { Object.defineProperty(globalThis, n, { value: values[i], configurable: true, writable: true }); });
    const mod = createAnamDriftZones(b.s, { audioContext: null }), id = 'beophu_s_curve', { zone } = courseById(id), ui = (dt = DT): void => { mod.frame!.ui!({ tick: 0, frameDt: dt, alpha: 1 }); }, first = b.mod.tick!.resolve!;
    // The bench drives the module of the page along with its own.
    b.mod.tick!.resolve = (c) => { mod.tick!.resolve!(c); first(c); };
    try {
      await mod.init();
      b.step(); ui();
      assert.equal(host.children.length, 0, 'nothing before the first run');
      b.glide(id, { until: 4 }); ui();
      assert.deepEqual([text('adz-head'), text('adz-score'), text('adz-times'), text('adz-line')], [zone.name + '드리프트 존', '0', '×1.0', '다음 별 ' + zone.goals[0].toLocaleString('ko-KR')]);
      const card = host.all('adz-card')[0]!, score = host.all('adz-score')[0]!, writes = score.writes;
      assert.deepEqual([card.style.left, card.style.top], ['453px', TOP_PX + 'px']);
      ui(); assert.equal(score.writes, writes, 'an unchanged frame leaves the page alone');
      // A notice opens above, and the card makes room.
      state.others = [{ getBoundingClientRect: () => ({ ...box(409, 20, 871, 123), width: 462, height: 103 }) }]; ui(0.25);
      assert.equal(touches(card.getBoundingClientRect(), box(409, 20, 871, 123)), false); assert.equal(card.style.visibility, '');
      state.others = [{ getBoundingClientRect: () => ({ ...box(0, 0, 1280, 720), width: 1280, height: 720 }) }]; ui(0.25);
      assert.equal(card.style.visibility, 'hidden'); state.others = []; ui(0.25); assert.equal(card.style.visibility, '');
      b.rest(); b.glide(id, { until: 100, points: 1e9 }); ui();
      const live = mod.controller!;
      assert.equal(text('adz-score'), live.meter.score.toLocaleString('ko-KR')); assert.equal(text('adz-times'), '×' + (Math.floor(live.meter.multiplier * 10 + 1e-6) / 10).toFixed(1)); assert.equal(host.all('adz-times')[0]!.dataset.tone, 'hot');
      assert.equal(host.all('on').length, starsOf(zone, live.meter.score));
      const bar = host.all('adz-bar')[0]!.children[0] as FakeElement; near(Number(/scaleX\((.+)\)/.exec(bar.style.transform!)![1]), 100 / courseById(id).length, 0.02, 'progress');
      b.s.hud.screen = 'map'; ui(); assert.equal(host.all('adz-root')[0]!.hidden, true, 'not over the map'); b.s.hud.screen = 'playing';
      b.rest(); ui(); assert.equal(host.children.length, 0);
      b.glide(id, { points: goal(id, 3) }); ui();
      const r = mod.receipt!;
      assert.deepEqual([text('adz-head'), text('adz-score'), text('adz-stars'), text('adz-line')], [zone.name + '완주', r.score.toLocaleString('ko-KR'), '★★★', '최고 기록 · 별 3개 달성']); assert.match(text('adz-foot'), /^모은 별 3\/12/); assert.equal(host.all('on').length, 3);
      state.layer = true; ui(); assert.equal(host.all('adz-root')[0]!.hidden, true, 'not over a photo'); state.layer = false;
      b.rest(RESULT_S - 1.5); ui(); assert.equal(host.children.length, 1);
      b.rest(1.6); ui(); assert.equal(host.children.length, 0, 'gone after six seconds');
      assert.equal(win.__anamDriftZones!.snapshot().zones[3]!.best, r.best); assert.throws(() => { (win.__anamDriftZones as { snapshot: unknown }).snapshot = null; }, TypeError);
      mod.dispose(); mod.dispose();
      assert.equal(head.children.length + host.children.length, 0); assert.equal('__anamDriftZones' in win, false);
    } finally {
      mod.dispose();
      names.forEach((n, i) => { const d = had[i]; if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as Record<string, unknown>)[n]; });
    }
  });
});

// ---- the wiring

test('wiring: the patch adds one import and one entry between anamSpeedTraps and photoChallenge, and fits src/app/modules.ts', () => {
  const name = 'patches/w21_anam_drift_zones_wiring.patch', patch = source(name), modules = source('src/app/modules.ts');
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1)), added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], "import { createModule as anamDriftZones } from '../gameplay/anam_drift_zones/module.ts';");
  assert.equal(added[1], removed[0]!.replace('anamSpeedTraps, photoChallenge,', 'anamSpeedTraps, anamDriftZones, photoChallenge,'));
  if (modules.includes(added[0]!)) assert.match(modules, /^export const MODULES.*anamSpeedTraps, (?:\w+, )*anamDriftZones, (?:\w+, )*photoChallenge, /m);
  else execFileSync('git', ['apply', '--check', name], { cwd: ROOT, stdio: 'pipe' });
});
