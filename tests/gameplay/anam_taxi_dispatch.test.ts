/**
 * GameModule 'anam_taxi_dispatch' on the real map with the real physics and the real Game: where its eight stops are, whether every ride can be
 * driven in time, the comfort of the passenger, fares, combo, title and save, what ends a ride, the keys, the card, the marks, the sounds and the wiring.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Color, InstancedMesh, Light, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { MeshBasicMaterial } from 'three/webgpu';
import { createCamera } from '../../src/app/camera.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createLoop } from '../../src/app/loop.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createPlayer } from '../../src/app/player.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import { DRIVE } from '../../src/city/core/data.ts';
import { cornersOf, furnitureOf } from '../../src/city/props/furniture.ts';
import type { ArchetypeKey } from '../../src/contracts/archetypes.ts';
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { MARKED_PLACES } from '../../src/gameplay/anam_delivery_express/index.ts';
import { anamDeliveryOf, createAnamDeliveryExpress } from '../../src/gameplay/anam_delivery_express/module.ts';
import { DRIFT_ZONES } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { courseById, DriftController } from '../../src/gameplay/anam_drift_zones/controller.ts';
import { createAnamDriftZones } from '../../src/gameplay/anam_drift_zones/module.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { gateEnds } from '../../src/gameplay/anam_speed_traps/gate.ts';
import {
  anamTaxiOf, BEST_STREAK_KEY, buildRing, buildSign, comboBonus, comfortTip, countOf, crashLoss, createAnamTaxiDispatch, createModule, CRIMSON, CULL_DISTANCE_M, distanceText, DONE_KEY, EARNED_KEY, FOOT_DEPTH_M, GOLD, isTaxiCar, landingLoss, LEAVE_S,
  MAX_DRAW_CALLS, MAX_LOSS, MIN_DELIVERY_CLEARANCE_M, MIN_GATE_CLEARANCE_M, MIN_SHUTTLE_CLEARANCE_M, MODULE_NAME, NEIGHBOURS, nextRide, PAY_REASON, RECEIPT_S, receiptCard, RING_HALF_LENGTH_M, RING_HALF_WIDTH_M, runCard,
  SIGN_HEIGHT_M, SIGN_REACH_M, SMOOTH_WON, SOFT_JOLT, SOFT_LANDING, STANDS, STOP_RADIUS_M, STOP_SPEED, stopOf, TAXI_CARS, TAXI_CSS, TAXI_RIDES, TAXI_STOPS, TaxiSynth, timeTip, TITLE, TITLE_REASON, TITLE_RIDES, TITLE_WON, waitsAt, won,
} from '../../src/gameplay/anam_taxi_dispatch/index.ts';
import type { AnamTaxiAPI, Box, StandId, SynthAudioContext, TaxiRide, TaxiStop } from '../../src/gameplay/anam_taxi_dispatch/index.ts';
import { campusCodexOf, createCampusCodex } from '../../src/gameplay/campus_codex/module.ts';
import { campusJobsOf, createCampusJobs } from '../../src/gameplay/campus_jobs/module.ts';
import { campusQuizOf, createCampusQuiz } from '../../src/gameplay/campus_quiz/module.ts';
import { campusRunningClubOf, createCampusRunningClub } from '../../src/gameplay/campus_running_club/module.ts';
import { STOPS as SHUTTLE_STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { campusShuttleOf, createCampusShuttleTravel } from '../../src/gameplay/campus_shuttle_travel/module.ts';
import { campusSportsOf, createCampusSports } from '../../src/gameplay/campus_sports/module.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { createDynamicEvents, directorOf } from '../../src/gameplay/dynamic_events/module.ts';
import { checkKuCatalog } from '../../src/gameplay/ku_activities/catalog.ts';
import { createKuActivities, kuManagerOf } from '../../src/gameplay/ku_activities/module.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { Grid } from '../../src/places/world_impacts/kinds.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { Solids } from '../../src/places/world_impacts/solids.ts';
import { settings } from '../../src/ui/settings.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), OWN = 'src/gameplay/anam_taxi_dispatch/';
const source = (path: string): string => readFileSync(ROOT + path, 'utf8');
const readJson = (name: string): unknown => JSON.parse(source('public/content/' + name + '.json'));
const shipped = checkContent({
  activities: readJson('activities'), map: readJson('map'), opening: readJson('opening'),
  missions: ['story', 'side'].flatMap((d) => (readJson(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: readJson(d + '/' + n) }))),
}, contentSpecs);
/** One cart is parked on the roof of the central plaza, a floor that only the finished building brings along. */
const content: typeof shipped = { ...shipped, map: { ...shipped.map, rides: shipped.map.rides.filter((q) => world.ground(q.at[0], q.at[1]) !== null) } };
/** Missions that start by themselves would end a ride in the middle of a test. */
const quiet = Object.fromEntries(content.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done' as const, step: 0, best: 1 }]));

type P2 = readonly [number, number];
const gap = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);
const near = (a: number, b: number, by: number, what: string): void => { assert.ok(Math.abs(a - b) <= by, what + ': ' + a + ' is not ' + b); };
const rideOf = (id: string): TaxiRide => TAXI_RIDES.find((q) => q.id === id)!;
const [gate, station, lyceum, hospital] = STANDS as unknown as [TaxiStop & { id: StandId }, TaxiStop & { id: StandId }, TaxiStop & { id: StandId }, TaxiStop & { id: StandId }];
const NOON = 12 * 60;

// ---- the catalog

test('catalog: four stands, eight destinations, three rides at each stand, and every stop is a destination', () => {
  assert.deepEqual(STANDS.map((q) => q.id), ['main_gate', 'anam_station', 'korea_univ_station', 'anam_hospital']);
  assert.deepEqual(TAXI_STOPS.map((q) => q.id), ['main_gate', 'anam_station', 'korea_univ_station', 'anam_hospital', 'hana_square', 'beophu', 'chamsari', 'hwajeong']);
  assert.equal(TAXI_RIDES.length, 12);
  for (const s of STANDS) assert.equal(TAXI_RIDES.filter((q) => q.from === s.id).length, 3, s.id);
  assert.deepEqual(new Set(TAXI_RIDES.map((q) => q.to)), new Set(TAXI_STOPS.map((q) => q.id)));
  for (const pick of ['id', 'passenger', 'line', 'thanks'] as const) assert.equal(new Set(TAXI_RIDES.map((q) => q[pick])).size, 12, pick);
  for (const q of TAXI_RIDES) {
    assert.notEqual(q.from as string, q.to);
    assert.ok(gap(stopOf(q.from).at, stopOf(q.to).at) > 250, q.id + ' is too short');
    assert.ok(q.basePay >= 2000 && q.basePay <= 4000 && q.basePay % 500 === 0, q.id);
    assert.ok(q.tipMax >= 500 && q.tipMax <= 1500 && q.tipMax % 100 === 0, q.id);
    assert.ok(q.line.length <= 45 && q.thanks.length <= 45 && /[가-힣]/.test(q.line), q.id);
  }
});

test('catalog: the hours pass midnight, every stand has somebody at every hour, and all twelve passengers have their time', () => {
  const late = rideOf('station_graduate');
  assert.deepEqual([19, 20, 23, 0, 9, 10].map((h) => waitsAt(late, h * 60)), [false, true, true, true, true, false]);
  assert.deepEqual([waitsAt(late, 24 * 60 + 30), waitsAt(late, -60), waitsAt(late, NaN)], [true, true, false]);
  for (let h = 0; h < 24; h++) for (const s of STANDS) assert.ok(TAXI_RIDES.some((q) => q.from === s.id && waitsAt(q, h * 60)), s.id + ' at ' + h);
});

test('catalog: the next passenger is fixed by the state, fits the time of day, never comes twice in a row, and all three get their turn', () => {
  for (const { id } of STANDS) {
    let history: string[] = [];
    const seen = new Set<string>();
    for (let k = 0; k < 300; k++) {
      const minutes = (k * 61) % 1440, q = nextRide(id, minutes, history, k), last = history.at(-1);
      assert.equal(nextRide(id, minutes, [...history], k), q);
      assert.notEqual(q.id, last);
      if (TAXI_RIDES.some((o) => o.from === id && o.id !== last && waitsAt(o, minutes))) assert.ok(waitsAt(q, minutes), q.id + ' at ' + minutes);
      history = [...history.filter((o) => o !== q.id), q.id];
      seen.add(q.id);
    }
    assert.equal(seen.size, 3, id);
  }
  for (const done of [NaN, -3, 1.5, Infinity]) assert.ok(nextRide('main_gate', NOON, [], done));
  for (const f of readdirSync(ROOT + OWN)) assert.doesNotMatch(source(OWN + f), /Math\.random|Date\.now|performance\.now|!important|fetch\(|\.(?:mp3|ogg|wav)\b/, f);
});

test('pay: tips follow the time and the comfort, the bonus the row of rides', () => {
  const q = { tipMax: 1000, limitS: 80 };
  assert.deepEqual([timeTip(q, 80), timeTip(q, 40), timeTip(q, 0), timeTip(q, 200), timeTip(q, NaN), timeTip(q, -5)], [1000, 500, 0, 1000, 0, 0]);
  assert.deepEqual([comfortTip(100), comfortTip(99), comfortTip(74), comfortTip(50), comfortTip(49), comfortTip(0), comfortTip(NaN)], [SMOOTH_WON, 1000, 700, 500, 0, 0, 0]);
  assert.deepEqual([0, 1, 2, 3, 4, 50].map(comboBonus), [0, 0, 1000, 2000, 2000, 2000]);
  assert.deepEqual([undefined, null, NaN, -4, Infinity, '7', {}, 0.4, 3, 3.9].map(countOf), [0, 0, 0, 0, 0, 0, 0, 0, 3, 3]);
  assert.ok(Number.isSafeInteger(countOf(1e300) + 1));
});

test('comfort: bumps do nothing, harder blows cost more, and no single one ends a smooth ride', () => {
  assert.deepEqual([crashLoss(SOFT_JOLT - 0.01), crashLoss(NaN), crashLoss(-3), landingLoss(SOFT_LANDING), landingLoss(NaN)], [0, 0, 0, 0, 0]);
  for (const f of [crashLoss, landingLoss]) { let last = 0; for (let v = 0; v < 90; v += 0.5) { const now = f(v); assert.ok(now >= last && now <= MAX_LOSS); last = now; } assert.equal(last, MAX_LOSS); }
  assert.ok(MAX_LOSS < 50 && crashLoss(SOFT_JOLT) >= 5);
});

// ---- where the stops are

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
const drives = file.roads.filter((r) => r.drive || DRIVE.has(r.kind)), index = loadIndex(world), layout = planLayout(index, []);
/** The largest of the five cars. */
const HALF_L = Math.max(...TAXI_CARS.map((k) => ARCHETYPES[k].size[0])) / 2, HALF_W = Math.max(...TAXI_CARS.map((k) => ARCHETYPES[k].size[1])) / 2;
const ahead = (q: TaxiStop): P2 => [-Math.sin(q.yaw), -Math.cos(q.yaw)], right = (q: TaxiStop): P2 => [Math.cos(q.yaw), -Math.sin(q.yaw)];
const spotAt = (q: TaxiStop, along: number, across: number): P2 => { const f = ahead(q), r = right(q); return [q.at[0] + f[0] * along + r[0] * across, q.at[1] + f[1] * along + r[1] * across]; };
/** Metres from a point to the body of a car that is parked at the stop. */
const carGap = (q: TaxiStop, x: number, z: number): number => { const f = ahead(q), r = right(q), dx = x - q.at[0], dz = z - q.at[1]; return Math.hypot(Math.max(0, Math.abs(dx * f[0] + dz * f[1]) - HALF_L), Math.max(0, Math.abs(dx * r[0] + dz * r[1]) - HALF_W)); };

test('map: every stop lies on its road, inside the right-hand kerb, along the lane and on level asphalt', () => {
  for (const q of TAXI_STOPS) {
    const road = file.roads.find((r) => r.id === q.roadId)!;
    assert.ok(road && road.drive && !road.tunnel && !road.bridge, q.id);
    // The outer wheels stay on the road, and the car stands on its right half.
    const off = lineGap(q.at[0], q.at[1], road.pts);
    assert.ok(off + HALF_W <= road.width / 2 - 0.25, q.id + ' is ' + (road.width / 2 - off - HALF_W).toFixed(2) + ' m from the kerb');
    let tangent: P2 = [0, 0], least = Infinity, side = 0;
    for (let i = 1; i < road.pts.length; i++) { const a = road.pts[i - 1]! as unknown as P2, b = road.pts[i]! as unknown as P2, d = segGap(...q.at, a, b), l = gap(a, b); if (d < least && l > 0) { least = d; tangent = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; side = (q.at[0] - a[0]) * -tangent[1] + (q.at[1] - a[1]) * tangent[0]; } }
    const along = tangent[0] * ahead(q)[0] + tangent[1] * ahead(q)[1];
    assert.ok(road.oneway ? along > 0.999 : Math.abs(along) > 0.999, q.id + ' stands across the lane');
    assert.ok(side * Math.sign(along) > 0.4, q.id + ' stands on the left');
    // Whoever comes the other way still gets through: on two-way streets the middle of the road stays free.
    if (!road.oneway && road.width >= 5.4) assert.ok(off - HALF_W > 0.2, q.id + ' blocks the middle of the road');
    const y = world.ground(...q.at)!.y;
    for (const a of [-HALF_L, 0, HALF_L]) for (const b of [-HALF_W, 0, HALF_W]) {
      const g = world.ground(...spotAt(q, a, b))!;
      assert.ok(g.surface === 'asphalt' && g.placeId === null, q.id + ' on ' + g.surface);
      assert.ok(g.normal.y > 0.985 && Math.abs(g.y - y) < 0.5, q.id + ' slopes');
    }
    for (const r of drives) if (r.id !== road.id && r.name !== road.name && !r.tunnel) assert.ok(lineGap(...q.at, r.pts) - r.width / 2 > 4, q.id + ' is at the mouth of ' + (r.name ?? r.id));
  }
});

test('map: walls, openings, trees, posts, benches and crossings keep off the parked car', () => {
  const things = [...layout.trees.map((t) => ({ id: 'tree', x: t.x, z: t.z })), ...layout.props.map((p) => ({ id: p.kind as string, x: p.x, z: p.z }))];
  assert.ok(things.length > 3000);
  for (const q of TAXI_STOPS) {
    for (const b of file.buildings) assert.ok(ringGap(...q.at, b.ring as readonly P2[]) >= HALF_W + 0.8, q.id + ' at ' + (b.name ?? b.id));
    for (const h of file.holes) assert.ok(ringGap(...q.at, h.ring as readonly P2[]) > 4, q.id + ' at ' + h.id);
    for (const t of things) assert.ok(carGap(q, t.x, t.z) >= 0.5, q.id + ': ' + t.id + ' at ' + carGap(q, t.x, t.z).toFixed(2) + ' m');
    for (const i of [-10, 0, 10]) for (const k of [-10, 0, 10]) for (const f of furnitureOf(index, chunkOf(q.at[0] + i, q.at[1] + k))) for (const c of cornersOf(f.kind, f.x, f.z, f.yaw)) assert.ok(carGap(q, c[0]!, c[1]!) >= 0.5, q.id + ' at a ' + f.kind);
    for (const p of file.points) if (p.kind === 'crossing' || p.kind === 'traffic_signals') assert.ok(gap(q.at, p.p as unknown as P2) > 11, q.id + ' at a ' + p.kind);
  }
});

test('neighbours: clear of speed cameras, drift courses, shuttle stops, delivery places, everything that answers E, and each other', async () => {
  for (const q of TAXI_STOPS) {
    for (const t of SPEED_TRAPS) assert.ok(segGap(...q.at, ...gateEnds(t)) >= MIN_GATE_CLEARANCE_M, q.id + ' and ' + t.id);
    for (const d of DRIFT_ZONES) assert.ok(lineGap(...q.at, d.points) >= MIN_GATE_CLEARANCE_M, q.id + ' and ' + d.id);
    for (const p of MARKED_PLACES) assert.ok(gap(q.at, p.at) >= MIN_DELIVERY_CLEARANCE_M, q.id + ' and the delivery at ' + p.id);
    for (const p of SHUTTLE_STOPS) assert.ok(gap(q.at, p.at) >= MIN_SHUTTLE_CLEARANCE_M, q.id + ' and the shuttle at ' + p.id);
    for (const o of TAXI_STOPS) if (o !== q) assert.ok(gap(q.at, o.at) > 40, q.id + ' and ' + o.id);
  }
  // Every place that the other modules have frozen in their own lists, and every place of the game content.
  const spots: { id: string; x: number; z: number }[] = [], seen = new Set<unknown>();
  const collect = (v: unknown, id: string, deep = 0): void => {
    if (!v || typeof v !== 'object' || seen.has(v) || deep > 9 || ArrayBuffer.isView(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { if (v.length === 2 && v.every((n) => typeof n === 'number')) spots.push({ id, x: v[0] as number, z: v[1] as number }); else for (const q of v) collect(q, id, deep + 1); return; }
    const o = v as Record<string, unknown>;
    if (typeof o.x === 'number' && typeof o.z === 'number') spots.push({ id: id + ' ' + String(o.id ?? ''), x: o.x, z: o.z });
    for (const [k, q] of Object.entries(o)) if (!/^(ring|outline|size|half|points$)/i.test(k)) collect(q, id + '/' + k, deep + 1);
  };
  let read = 0;
  for (const path of [...readdirSync(ROOT + 'src/places').map((d) => 'src/places/' + d + '/sites.ts'), ...readdirSync(ROOT + 'src/gameplay').filter((d) => d !== MODULE_NAME && d !== 'anam_drift_zones').map((d) => 'src/gameplay/' + d + '/catalog.ts')]) {
    try { source(path); } catch { continue; }
    collect({ ...(await import(new URL('../../' + path, import.meta.url).href) as object) }, path);
    read++;
  }
  assert.ok(read > 25, read + ' lists');
  for (const f of readdirSync(ROOT + 'public/content', { recursive: true }).map(String).filter((q) => q.endsWith('.json'))) collect(readJson(f.slice(0, -5)), f);
  assert.ok(spots.length > 2000, spots.length + ' places');
  // Posts, bins and tables of the street only have to stay clear of the car. Whatever answers E, or belongs to a mission, keeps farther away.
  const answers = (id: string): boolean => !id.startsWith('src/places/') || /BOARD|BOOTH|VIEW|HISTORY|SHELTER|STATION|SITES\/spot/.test(id);
  assert.ok(spots.filter((p) => answers(p.id)).length > 1500);
  for (const q of TAXI_STOPS) for (const p of spots) {
    const d = gap(q.at, [p.x, p.z]);
    assert.ok(answers(p.id) ? d >= 4 && carGap(q, p.x, p.z) >= 1.5 : carGap(q, p.x, p.z) >= 0.6, q.id + ' is ' + d.toFixed(1) + ' m from ' + p.id);
    assert.ok(gap(q.sign, [p.x, p.z]) >= 1.5, 'the sign of ' + q.id + ' is ' + gap(q.sign, [p.x, p.z]).toFixed(1) + ' m from ' + p.id);
  }
});

test('signs: each stands beside its stop behind the edge of the road, at the right height, and touches nothing', () => {
  const things = [...layout.trees, ...layout.props];
  for (const q of TAXI_STOPS) {
    const [x, z] = q.sign, kerb = Math.min(...drives.filter((r) => !r.tunnel).map((r) => lineGap(x, z, r.pts) - r.width / 2)), g = world.ground(x, z)!;
    assert.ok(kerb >= 0.3, q.id + ' stands ' + kerb.toFixed(2) + ' m from the road');
    assert.ok(gap(q.at, q.sign) < 4.5 && carGap(q, x, z) > 0.5, q.id + ' is far from its stop or in the way of the door');
    assert.ok((x - q.at[0]) * right(q)[0] + (z - q.at[1]) * right(q)[1] > 1, q.id + ' is on the other side of the car');
    assert.ok(!['water', 'stairs', 'indoor'].includes(g.surface) && g.normal.y > 0.95, q.id + ' on ' + g.surface);
    assert.equal(index.onSidewalk(x, z), q.signLift > 0, q.id + ': raised pavement');
    for (const b of file.buildings) assert.ok(ringGap(x, z, b.ring as readonly P2[]) >= SIGN_REACH_M + 0.2, q.id + ' at a wall');
    for (const t of things) assert.ok(gap(q.sign, [t.x, t.z]) >= 0.9, q.id + ' at ' + ((t as { kind?: string }).kind ?? 'a tree'));
  }
});

// ---- the running game

interface RigOptions { progress?: Record<string, number>; storage?: Map<string, string>; headless?: boolean; audio?: SynthAudioContext | null }

async function setup(o: RigOptions = {}) {
  const storage = o.storage ?? new Map<string, string>(), errors: string[] = [], paid: { delta: number; reason: string }[] = [], colliders: string[] = [];
  const random = createRandom(4242), input = createInput(), entities = createEntityStore(), environment = createEnvironment();
  const fail = (where: string, e: unknown): void => { errors.push(where + ': ' + (e instanceof Error ? e.stack : String(e))); };
  const events = createEventBus(fail);
  const none = <T>(name: string): T => new Proxy({}, { get: (_, k) => { throw new Error(name + '.' + String(k) + ' is not here'); } }) as T;
  const save = createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  const s = {
    world, physics: none('physics'), sim: createEmptySim(), materials: none('materials'), environment: environment.port, entities, events, input: input.port,
    assets: none('assets'), places: null, quality: createQuality('low'), save, hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n: string) => random.stream(n),
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, fail).registry;
  events.on('money.changed', (e) => { paid.push({ delta: e.delta, reason: e.reason }); });
  if (save.read().status === 'empty') {
    save.write({
      version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: NOON,
      player: { position: { x: 0, y: world.ground(0, 0)!.y, z: 0 }, yaw: 0, health: 100, money: 1000, credits: 0, warningPoints: 0 },
      missions: { opening: { state: 'done', step: 10, best: 1 }, ...quiet }, collectibles: [], unlockedRespawns: [], progress: { day: 3, ...o.progress },
    });
  }
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig), physics = physicsModule(s);
  const module = createAnamTaxiDispatch(s, { headless: o.headless ?? true, audioContext: o.audio ?? null }), drift = createAnamDriftZones(s, { headless: true, audioContext: null });
  // The trunks and posts of the street, so that a careless driver runs into them.
  let solids: Solids | null = null;
  const street: GameModule = { name: 'street', async init() {}, tick: { script() { const v = entities.get(entities.playerId)?.vehicle ?? null, p = v === null ? null : entities.get(v)?.position; if (p) solids?.update(p.x, p.z); } }, dispose() { solids?.clear(); } };
  // The order of src/app/modules.ts.
  const modules: GameModule[] = [
    environment.module, physics, street, createGameplay(s, () => Promise.resolve(content)), createDynamicEvents(s, () => Promise.resolve(readJson('events/world_events'))), createKuActivities(s, () => Promise.resolve(checkKuCatalog(readJson('ku_activities')))),
    createCampusSports(s, { headless: true, audioContext: null }), createWorldInteractions(s, { headless: true, audioContext: null }), createNpcInteractions(s, { headless: true }), drift, createCampusCodex(s, { headless: true }), createCampusJobs(s, { headless: true, audioContext: null }),
    createCampusShuttleTravel(s, { headless: true, audioContext: null }), createCampusRunningClub(s, { headless: true, audioContext: null }), createCampusQuiz(s, { headless: true }), createAnamDeliveryExpress(s, { headless: true, audioContext: null }), module, player.module, cam.module,
  ];
  const loop = createLoop(modules, {
    beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); },
  });
  await physics.init();
  solids = new Solids(s, new Grid(layout.trees), new Grid(layout.props.map((p, id) => ({ ...p, id, state: 'up' as const, since: 0, held: false }))));
  const pressed = s.input.pressed;
  for (const m of modules) {
    if (m === physics) continue;
    const { addStatic } = s.physics;
    if (m === module) s.physics.addStatic = (...a) => { colliders.push(a[0]); return addStatic.apply(s.physics, a); };
    await m.init();
    if (m === module) s.physics.addStatic = addStatic;
  }
  player.control.spawn({ x: 0, y: world.ground(0, 0)!.y + 0.02, z: 0 }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  loop.runTicks(3);
  const game = anamTaxiOf(s)!.taxi.game!;
  assert.ok(game, 'the module has found the running game');
  // The street events come and go by chance and have tests of their own.
  directorOf(s)!.closed = () => 'season';

  const me = () => entities.get(entities.playerId)!, live = () => anamTaxiOf(s)!, taxi = () => live().taxi, car = () => entities.get(me().vehicle!)!;
  const run = (seconds: number): void => { loop.runTicks(Math.round(seconds * 60)); };
  /** Puts the car or the player somewhere and lets it come to rest. */
  const go = (x: number, z: number, yaw = 0): void => {
    const y = world.ground(x, z)!.y, { vehicle } = me();
    if (vehicle !== null) { s.physics.vehicle(vehicle)!.teleport({ x, y: y + 0.05, z }, yaw); loop.runTicks(20); return; }
    const p = { x, y: y + 0.02, z };
    s.physics.character(entities.playerId)!.teleport(p, yaw);
    entities.mutate(entities.playerId, 'physics', (e) => { e.position = { ...p }; e.velocity = { x: 0, y: 0, z: 0 }; });
    loop.runTicks(4);
  };
  const tap = (a: Parameters<typeof input.port.inject>[0] = 'interact'): void => { input.port.inject(a, 1, 1); loop.runTicks(3); };
  const seat = (archetype: ArchetypeKey, x: number, z: number, yaw = 0): EntityId => {
    const { vehicle } = me();
    if (vehicle !== null) { game.body.vacate(vehicle); game.body.removeVehicle(vehicle); }
    const id = game.body.spawnVehicle(archetype, x, z, yaw);
    loop.runTicks(20); game.body.sit(id); loop.runTicks(20);
    return id;
  };
  const at = (q: TaxiStop): void => { if (me().vehicle === null) seat('taxi', ...q.at, q.yaw); else go(...q.at, q.yaw); };
  /** Drives up to a stand and presses E. */
  const begin = (q: TaxiStop = gate): TaxiRide => { at(q); tap(); const { active } = taxi(); assert.ok(active, 'E takes a passenger: ' + taxi().blocked()); return active.ride; };
  const finish = (): void => { at(taxi().active!.to); tap(); };
  /** Sets the clock so that a certain passenger waits. */
  const wish = (id: string): TaxiRide => {
    const q = rideOf(id);
    for (let round = 0; round < 6; round++) {
      for (let k = 0; k < 24; k++) { environment.port.setClock(((q.hours[0] + k) % 24) * 60 + 5); if (taxi().offerAt(q.from).id === id) return q; }
      begin(stopOf(q.from)); finish();
    }
    return assert.fail(id + ' never waits');
  };
  const stored = (): SaveV1 => { const r = save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; };
  return {
    s, game, loop, storage, errors, paid, colliders, module, drift, cam, me, car, run, go, at, tap, begin, finish, wish, seat, stored, pressed, input,
    get live() { return live(); }, get taxi() { return taxi(); },
    prompt: (): string | null => s.hud.prompt?.text ?? null,
    progress: (): Record<string, number> => game.g.progress,
    toasts: (): string[] => s.hud.toasts.map((t) => t.title),
    fares: (): number[] => paid.filter((p) => p.reason === PAY_REASON).map((p) => p.delta),
    draw: (dt = 1 / 60): void => { module.frame!.animate!({ frameDt: dt, alpha: 1, tick: 0 }); module.frame!.ui!({ frameDt: dt, alpha: 1, tick: 0 }); },
    end(): void { for (const m of [...modules].reverse()) m.dispose(); assert.deepEqual(errors, []); },
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;
async function withRig(o: RigOptions, f: (r: Rig) => void | Promise<void>): Promise<void> {
  const r = await setup(o);
  try { await f(r); } finally { r.end(); }
}

const yawOf = (x: number, z: number): number => Math.atan2(-x, -z), wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** What a driver sees through the window: he rounds the corners of the way and keeps off trunks and posts. Changes the points in place. */
function look(way: P2[]): void {
  const fine: P2[] = [way[0]!];
  for (let i = 1; i < way.length; i++) { const a = way[i - 1]!, b = way[i]!, n = Math.max(1, Math.round(gap(a, b) / 1.5)); for (let k = 1; k <= n; k++) fine.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
  const posts = [...layout.trees, ...layout.props].filter((q) => fine.some((p) => Math.abs(p[0] - q.x) < 4 && Math.abs(p[1] - q.z) < 4)), room = 2.4;
  for (let round = 0; round < 40; round++) for (let i = 2; i < fine.length - 5; i++) {
    let [x, z] = fine[i]!;
    const a = fine[i - 1]!, b = fine[i + 1]!;
    x += ((a[0] + b[0]) / 2 - x) * 0.4;
    z += ((a[1] + b[1]) / 2 - z) * 0.4;
    for (const q of posts) { const d = Math.hypot(x - q.x, z - q.z); if (d < room && d > 0) { x += ((x - q.x) / d) * (room - d) * 0.5; z += ((z - q.z) / d) * (room - d) * 0.5; } }
    fine[i] = [x, z];
  }
  way.splice(0, way.length, ...fine);
}
/**
 * Drives along the roads with nothing but pedals and wheel, brakes for bends, and stops beside the sign. most: m/s on the straight.
 * Returns seconds and top speed. The driver keeps to the way that the map proposes and knows no short cuts.
 */
function driveTo(r: Rig, to: TaxiStop, most: number): { seconds: number; top: number } {
  const id = r.me().vehicle!, f = ahead(to), start = r.me().position, way: P2[] = [[start.x, start.z]];
  const add = (p: P2): void => { if (gap(p, way.at(-1)!) > 0.3) way.push(p); };
  for (const q of world.route(start, { x: to.at[0], y: 0, z: to.at[1] }, 'drive')!) if (gap([q.x, q.z], to.at) > 10) add([q.x, q.z]);
  // The way of the map ends beside the stop on the centreline. The last metres lead across to the kerb, from whichever side he comes.
  const [x, z] = way.at(-1)!, side = (to.at[0] - x) * f[0] + (to.at[1] - z) * f[1] >= 0 ? 5 : -5;
  add([to.at[0] - f[0] * side, to.at[1] - f[1] * side]);
  add(to.at);
  look(way);
  const marks = [0];
  for (let i = 1; i < way.length; i++) marks.push(marks[i - 1]! + gap(way[i - 1]!, way[i]!));
  const length = marks.at(-1)!;
  const point = (d: number): P2 => {
    let i = 1;
    while (i < way.length - 1 && marks[i]! < d) i++;
    const a = way[i - 1]!, b = way[i]!, k = (Math.max(0, d) - marks[i - 1]!) / (marks[i]! - marks[i - 1]!);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  };
  const course = (a: P2, b: P2): number => yawOf(b[0] - a[0], b[1] - a[1]);
  let along = 0, ticks = 0, top = 0;
  while (ticks < 60 * 240 && r.taxi.active) {
    const v = r.s.entities.get(id)!, here: P2 = [v.position.x, v.position.z], c = r.s.physics.vehicle(id)!, speed = Math.hypot(v.velocity.x, v.velocity.z);
    if (gap(here, to.at) <= STOP_RADIUS_M - 1.5 && speed <= STOP_SPEED - 0.5) break;
    for (let d = along, best = gap(here, point(along)); d < Math.min(length, along + 6); d += 0.5) { const e = gap(here, point(d)); if (e < best) { best = e; along = d; } }
    const off = wrap(course(here, point(along + Math.min(9, Math.max(4.5, speed * 0.75)))) - v.yaw);
    let pace = Math.min(most, Math.max(1.8, Math.sqrt(4 * Math.max(0, length - along - 3))));
    for (let k = 0; k < 28 && along + k + 4 < length; k += 2) {
      const bend = Math.abs(wrap(course(point(along + k), point(along + k + 4)) - course(point(along + k - 4), point(along + k))));
      if (bend > 0.05) pace = Math.min(pace, Math.sqrt(Math.max(5, (4 * 3) / bend) + 6 * Math.max(0, k - 3)));
    }
    r.s.input.inject(off > 0 ? 'steerLeft' : 'steerRight', Math.min(1, Math.abs(off) * 2.2), 1);
    if (c.speed < pace) r.s.input.inject('throttle', Math.min(1, 0.25 + (pace - c.speed) * 0.3), 1);
    else if (c.speed > pace + 0.5) r.s.input.inject('brake', Math.min(1, (c.speed - pace) * 0.35), 1);
    r.loop.runTicks(1);
    top = Math.max(top, speed);
    ticks++;
  }
  return { seconds: ticks / 60, top };
}

test('real driving: all twelve rides arrive in time on the real physics, with a real E at both ends and without a scratch', async (t) => {
  const wrong: string[] = [];
  for (const [k, ride] of TAXI_RIDES.entries()) await withRig({}, (r) => {
    const from = stopOf(ride.from), to = stopOf(ride.to), archetype = TAXI_CARS[k % TAXI_CARS.length]!;
    r.seat(archetype, ...from.at, from.yaw);
    r.wish(ride.id);
    r.at(from);
    const fares = r.fares().length;
    r.tap();
    assert.equal(r.taxi.active?.ride.id, ride.id);
    const { seconds, top } = driveTo(r, to, 13), run = r.taxi.active, used = seconds / ride.limitS;
    t.diagnostic(ride.id + ' (' + archetype + '): ' + seconds.toFixed(1) + ' s of ' + ride.limitS + ', ' + Math.round(used * 100) + ' %, up to ' + (top * 3.6).toFixed(0) + ' km/h, comfort ' + (run?.comfort.toFixed(0) ?? r.taxi.receipt?.failure + ' ' + r.taxi.lastCancel));
    assert.ok(run, ride.id + ' did not arrive: ' + (r.taxi.receipt?.failure ?? r.taxi.lastCancel));
    if (used < 0.6 || used > 0.75) wrong.push(ride.id + ' takes ' + Math.round(used * 100) + ' % of its time');
    assert.equal(run.comfort, 100, ride.id + ': kerbs and slopes are no accidents');
    assert.equal(r.prompt(), '손님 내려 드리기');
    r.tap();
    assert.deepEqual([r.taxi.active, r.taxi.receipt?.ride.id, r.taxi.receipt?.failure, r.taxi.receipt?.smooth, r.fares().length], [null, ride.id, null, SMOOTH_WON, fares + 1]);
    assert.notEqual(r.me().vehicle, null, 'E paid and nobody got out');
  });
  assert.deepEqual(wrong, []);
});

// ---- getting in and out

test('stand: E is offered within 5 m of all four stands, up to 3 m/s, in five kinds of cars and nowhere else', async () => {
  await withRig({}, (r) => {
    assert.deepEqual([STOP_RADIUS_M, STOP_SPEED], [5, 3]);
    for (const q of STANDS) {
      r.at(q);
      const ride = r.taxi.offerAt(q.id);
      assert.deepEqual(r.s.hud.prompt, { key: 'E', text: '손님 태우기 · ' + ride.passenger + ' → ' + stopOf(ride.to).label }, q.id);
      assert.ok(r.s.hud.markers.some((m) => m.id === 'taxi:' + q.id && m.kind === 'activity'));
      r.go(...spotAt(q, 4.8, 0), q.yaw);
      assert.match(r.prompt() ?? '', /^손님 태우기/, q.id + ' at 4.8 m');
      r.go(...spotAt(q, 5.2, 0), q.yaw);
      assert.equal(r.prompt(), null, q.id + ' at 5.2 m');
    }
    r.at(gate);
    const roll = (speed: number): string | null => { const f = ahead(gate); r.s.entities.mutate(r.me().vehicle!, 'physics', (e) => { e.velocity = { x: f[0] * speed, y: 0, z: f[1] * speed }; }); r.taxi.resolve(1 / 60); return r.taxi.start('main_gate') ? 'taken' : r.prompt(); };
    r.s.hud.prompt = null;
    assert.equal(roll(3.1), null, 'too fast');
    assert.equal(roll(2.9), 'taken');
    r.taxi.cancel('quit');
    for (const [archetype, fits] of [...TAXI_CARS.map((k) => [k, true] as const), ['bus', false], ['shuttle', false], ['ambulance', false], ['patrolCart', false], ['scooter', false], ['kickboard', false]] as const) {
      r.seat(archetype, ...gate.at, gate.yaw);
      assert.equal(/^손님 태우기/.test(r.prompt() ?? ''), fits, archetype);
      assert.equal(r.taxi.blocked(), fits ? null : 'nocar', archetype);
      assert.equal(isTaxiCar(archetype), fits);
      if (!fits) assert.equal(r.taxi.start('main_gate'), false, archetype);
    }
    for (const k of ['tiger', 'officeChair', 'player', '']) assert.equal(isTaxiCar(k), false, k);
    // On foot nobody gets in.
    r.game.body.vacate(r.me().vehicle!);
    r.go(...spotAt(gate, 0, -3));
    assert.deepEqual([r.taxi.blocked(), r.taxi.start('main_gate')], ['nocar', false]);
    assert.doesNotMatch(r.prompt() ?? '', /손님/);
  });
});

test('ride: E takes the passenger, the road leads to the golden stop, and elsewhere E still gets out', async () => {
  await withRig({}, (r) => {
    const ride = r.begin(), run = r.taxi.active!, to = stopOf(ride.to);
    r.run(0.2);
    assert.equal(r.s.hud.subtitle?.speaker, ride.passenger);
    assert.equal(r.s.hud.subtitle?.text, ride.line);
    assert.ok(r.s.hud.markers.some((m) => m.id === 'taxi:' + to.id && m.kind === 'objective' && m.label === '목적지 ' + to.label));
    assert.ok(!r.s.hud.markers.some((m) => m.kind === 'activity' && m.id.startsWith('taxi:')));
    const { route } = r.s.hud;
    assert.ok(route && route.length > 10 && gap([route.at(-1)!.x, route.at(-1)!.z], to.at) < 15, 'a way on the map');
    assert.ok(run.distanceM > gap(gate.at, to.at) && run.distanceM < 2500, 'metres along the road: ' + run.distanceM);
    assert.ok(Number.isFinite(run.turn) && Math.abs(run.turn) <= Math.PI);
    assert.equal(r.prompt(), null);
    r.tap();
    assert.equal(r.me().vehicle, null, 'E gets out');
    assert.ok(r.taxi.active, 'the passenger waits a moment');
    r.run(LEAVE_S - 1);
    assert.ok(r.taxi.active!.awayS > LEAVE_S - 1.3);
    r.game.body.sit(run.vehicle);
    r.run(0.1);
    assert.equal(r.taxi.active!.awayS, 0, 'back in time');
    r.game.body.vacate(run.vehicle);
    r.run(LEAVE_S + 0.2);
    assert.deepEqual([r.taxi.active, r.taxi.lastCancel, r.s.hud.route], [null, 'left', null]);
    r.game.body.sit(run.vehicle);
    r.begin();
    r.seat('sedan', ...FAR);
    r.run(0.1);
    assert.deepEqual([r.taxi.active, r.taxi.lastCancel], [null, 'left'], 'another car');
  });
});
/** Open ground at the middle of 안암로. */
const FAR: P2 = [-34.7, 100];

test('way: the arrow points along the road, to the right as a positive angle, and a new way is found after a wrong turn', async () => {
  await withRig({}, (r) => {
    r.begin();
    const id = r.me().vehicle!, first = r.s.hud.route;
    r.run(0.4);
    const v = r.s.entities.get(id)!, base = r.taxi.active!.turn;
    r.s.entities.mutate(id, 'physics', (e) => { e.yaw = v.yaw + 0.5; });
    r.taxi.resolve(1 / 60);
    near(wrap(r.taxi.active!.turn - base), 0.5, 0.02, 'a nose to the left has the way on its right');
    r.go(-300, 212, 1.5);
    r.run(3);
    assert.ok(r.s.hud.route && r.s.hud.route !== first, 'a new way');
    assert.ok(gap([r.s.hud.route[0]!.x, r.s.hud.route[0]!.z], [-300, 212]) < 25);
  });
});

test('drop: only in the same car, beside the sign, slow and on the same level', async () => {
  await withRig({}, (r) => {
    const { to } = (r.begin(), r.taxi.active!);
    r.go(...spotAt(to, 5.3, 0), to.yaw);
    assert.deepEqual([r.prompt(), r.taxi.arrive()], [null, false]);
    r.go(...spotAt(to, 4.7, 0), to.yaw);
    assert.equal(r.prompt(), '손님 내려 드리기');
    const set = (f: (e: { velocity: { x: number; y: number; z: number }; position: { x: number; y: number; z: number } }) => void): void => { r.s.entities.mutate(r.me().vehicle!, 'physics', (e) => { f(e as never); }); };
    set((e) => { e.velocity = { x: 3.2, y: 0, z: 0 }; });
    assert.equal(r.taxi.arrive(), false, 'too fast');
    set((e) => { e.velocity = { x: 0, y: 0, z: 0 }; e.position = { ...e.position, y: e.position.y + 5 }; });
    assert.equal(r.taxi.arrive(), false, 'on a bridge');
    set((e) => { e.position = { ...e.position, y: e.position.y - 5 }; });
    // The driver sits in another car at the same place, before the rules have seen it.
    const mine = r.me().vehicle!, other = r.game.body.spawnVehicle('sedan', ...FAR, 0), sit = (id: EntityId): void => { r.s.entities.mutate(r.s.entities.playerId, 'script', (e) => { e.vehicle = id; }); r.s.hud.prompt = null; r.taxi.resolve(1 / 60); };
    r.s.entities.mutate(other, 'physics', (e) => { e.position = { ...r.s.entities.get(mine)!.position }; });
    sit(other);
    assert.deepEqual([r.prompt(), r.taxi.arrive()], [null, false], 'another car');
    sit(mine);
    assert.equal(r.prompt(), '손님 내려 드리기');
    assert.equal(r.taxi.arrive(), true);
    assert.equal(r.taxi.arrive(), false, 'once');
  });
});

// ---- pay and save

test('fare: base, time, comfort and combo arrive together, are saved at once and come back with the save', async () => {
  const storage = new Map<string, string>();
  let earned = 0;
  assert.deepEqual([DONE_KEY, BEST_STREAK_KEY, EARNED_KEY], ['taxi.done', 'taxi.bestStreak', 'taxi.earned']);
  await withRig({ storage }, (r) => {
    const ride = r.begin();
    r.run(10);
    near(ride.limitS - r.taxi.active!.leftS, 10, 0.2, 'the clock');
    r.at(r.taxi.active!.to);
    const { leftS } = r.taxi.active!;
    r.tap();
    const q = r.taxi.receipt!;
    assert.deepEqual([q.base, q.time, q.smooth, q.combo, q.paid, q.bonus], [ride.basePay, timeTip(ride, leftS), SMOOTH_WON, 0, ride.basePay + timeTip(ride, leftS) + SMOOTH_WON, 0]);
    assert.deepEqual(r.fares(), [q.paid]);
    earned = q.paid;
    const { progress, player } = r.stored();
    assert.deepEqual([progress[DONE_KEY], progress[BEST_STREAK_KEY], progress[EARNED_KEY]], [1, 1, earned]);
    // The codex of the campus may have paid for a new place on the way.
    assert.ok(earned > 0 && player.money === 1000 + sum(r.paid.map((p) => p.delta)), 'saved together');
    r.run(0.1);
    assert.equal(r.s.hud.subtitle?.text, ride.thanks);
    r.run(RECEIPT_S - 0.6);
    assert.ok(r.taxi.receipt);
    r.run(0.8);
    assert.equal(r.taxi.receipt, null);
  });
  await withRig({ storage }, (r) => {
    assert.deepEqual([r.taxi.doneCount, r.taxi.bestStreak, r.taxi.earned, r.taxi.streak], [1, 1, earned, 0]);
    r.begin(); r.finish();
    assert.equal(r.taxi.doneCount, 2);
  });
});

test('fare: a lucky day adds a tenth, and the receipt and the sum show what arrived', async () => {
  await withRig({ progress: { luckUntilDay: 9, 'statue.met': 1 } }, (r) => {
    r.begin(); r.finish();
    const { base, time, smooth, paid } = r.taxi.receipt!;
    assert.equal(paid, Math.round((base + time + smooth) * 1.1));
    assert.deepEqual([r.taxi.earned, r.fares()], [paid, [paid]]);
  });
});

test('combo: the second in a row adds 1,000 won, the third and later 2,000, and a lost passenger starts it again', async () => {
  await withRig({}, (r) => {
    const play = (q: TaxiStop): number => { r.begin(q); r.finish(); return r.taxi.receipt!.combo; };
    assert.deepEqual([play(gate), play(station), play(lyceum), play(hospital)], [0, 1000, 2000, 2000]);
    assert.deepEqual([r.taxi.streak, r.taxi.bestStreak], [4, 4]);
    const last = r.taxi.receipt!.ride.id;
    assert.notEqual(r.begin(hospital).id, last);
    r.taxi.cancel('quit');
    assert.deepEqual([r.taxi.streak, play(gate), r.taxi.bestStreak, r.taxi.doneCount], [0, 0, 4, 5]);
  });
});

test('title: the tenth ride brings 안암 베스트 드라이버 and 8,000 won once, also after loading', async () => {
  const storage = new Map<string, string>(), bonus = (r: Rig): number[] => r.paid.filter((p) => p.reason === TITLE_REASON).map((p) => p.delta);
  assert.deepEqual([TITLE, TITLE_RIDES, TITLE_WON], ['안암 베스트 드라이버', 10, 8000]);
  await withRig({ storage, progress: { [DONE_KEY]: 8, [BEST_STREAK_KEY]: 3, [EARNED_KEY]: 40000 } }, (r) => {
    r.begin(); r.finish();
    assert.deepEqual([r.taxi.doneCount, r.taxi.title, bonus(r)], [9, null, []]);
    r.begin(station); r.finish();
    assert.deepEqual([r.taxi.doneCount, r.taxi.title, bonus(r), r.taxi.receipt!.bonus], [10, TITLE, [8000], 8000]);
    assert.ok(r.toasts().includes(TITLE));
    const { progress, player } = r.stored();
    assert.equal(progress[EARNED_KEY], 40000 + sum(r.fares()) + 8000);
    assert.equal(player.money, 1000 + sum(r.paid.map((p) => p.delta)), 'saved together');
    r.begin(gate); r.finish();
    assert.deepEqual([r.taxi.doneCount, bonus(r)], [11, [8000]]);
  });
  await withRig({ storage }, (r) => { r.begin(); r.finish(); assert.deepEqual([r.taxi.doneCount, r.taxi.title, bonus(r)], [12, TITLE, []]); });
});

test('save: damaged counters count as nothing, pay nothing by themselves and are whole numbers after the next ride', async () => {
  await withRig({ progress: { [DONE_KEY]: 3.7, [BEST_STREAK_KEY]: 1e300, [EARNED_KEY]: 0.2 } }, (r) => {
    assert.deepEqual([r.taxi.doneCount, r.taxi.earned], [3, 0]);
    for (const bad of [NaN, -3, Infinity, 'x', null]) {
      for (const k of [DONE_KEY, BEST_STREAK_KEY, EARNED_KEY]) (r.progress() as Record<string, unknown>)[k] = bad;
      assert.deepEqual([r.taxi.doneCount, r.taxi.bestStreak, r.taxi.earned, r.taxi.title], [0, 0, 0, null], String(bad));
    }
    r.begin(); r.finish();
    assert.equal(r.taxi.receipt!.bonus, 0);
    const { progress } = r.stored();
    assert.deepEqual([progress[DONE_KEY], progress[BEST_STREAK_KEY], progress[EARNED_KEY]], [1, 1, r.taxi.receipt!.paid]);
  });
});

// ---- what goes wrong

test('late: without pay when the time is over, and the row of rides ends', async () => {
  await withRig({}, (r) => {
    r.begin(); r.finish();
    const ride = r.begin(station), paid = r.fares().length;
    r.run(ride.limitS - 0.5);
    assert.ok(r.taxi.active);
    r.run(0.6);
    assert.deepEqual([r.taxi.active, r.taxi.receipt!.failure, r.taxi.receipt!.paid, r.fares().length, r.taxi.streak, r.taxi.doneCount], [null, 'late', 0, paid, 0, 1]);
  });
});

test('comfort: a touch and the crash of others cost nothing, one accident counts once, and at 0 % the passenger gets out', async () => {
  await withRig({}, (r) => {
    r.begin();
    const id = r.me().vehicle!, mass = ARCHETYPES.taxi.massKg + 70, hit = (jolt: number, vehicle = id, other: EntityId | null = null): void => { r.s.events.emit('vehicle.collided', { vehicle, other, impulse: jolt * mass, at: { x: 0, y: 0, z: 0 } }); r.loop.runTicks(1); };
    const comfort = (): number => r.taxi.active!.comfort;
    r.run(1);
    hit(SOFT_JOLT - 0.1); hit(9, 777 as EntityId);
    assert.equal(comfort(), 100);
    hit(4);
    near(comfort(), 100 - crashLoss(4), 1e-6, 'a crash');
    hit(4); hit(3);
    near(comfort(), 100 - crashLoss(4), 1e-6, 'the same moment');
    hit(6);
    near(comfort(), 100 - crashLoss(6), 1e-6, 'only the worst of it');
    r.run(1);
    hit(3, 777 as EntityId, id);
    near(comfort(), 100 - crashLoss(6) - crashLoss(3), 1e-6, 'somebody ran into the taxi');
    r.finish();
    assert.equal(r.taxi.receipt!.smooth, comfortTip(100 - crashLoss(6) - crashLoss(3)));
    r.begin(station);
    const paid = r.paid.length;
    for (let k = 0; k < 6 && r.taxi.active; k++) { r.run(1); hit(20); }
    assert.deepEqual([r.taxi.active, r.taxi.receipt!.failure, r.taxi.streak, r.paid.length, r.taxi.doneCount], [null, 'upset', 0, paid, 1]);
  });
});

test('comfort: on the real physics a hop from a kerb is nothing, a fall and a tree trunk are', async (t) => {
  await withRig({}, (r) => {
    r.begin();
    const id = r.me().vehicle!, v = r.s.physics.vehicle(id)!, comfort = (): number => r.taxi.active!.comfort, drop = (height: number): void => { v.teleport({ x: FAR[0], y: world.ground(...FAR)!.y + height, z: FAR[1] }, 2.46); r.run(2); };
    drop(0.1);
    drop(0.45);
    assert.equal(comfort(), 100, 'a hop');
    drop(4);
    assert.ok(comfort() < 90 && comfort() >= 100 - MAX_LOSS, 'a fall of four metres: ' + comfort());
    r.taxi.cancel('quit');
    r.begin(hospital);
    const car = r.me().vehicle!, q = layout.trees.filter((o) => gap(hospital.at, [o.x, o.z]) < 40).sort((a, b) => gap(hospital.at, [a.x, a.z]) - gap(hospital.at, [b.x, b.z]))[0]!, yaw = Math.atan2(0, 1), body = r.s.physics.vehicle(car)!;
    body.teleport({ x: q.x, y: world.ground(q.x, q.z + 9)!.y + 0.1, z: q.z + 9 }, yaw);
    r.run(0.5);
    r.s.physics.impulse(car, { x: 0, y: 0, z: -ARCHETYPES.taxi.massKg * 11 });
    r.run(1.5);
    t.diagnostic('into a tree at 11 m/s: ' + comfort().toFixed(0) + ' %');
    assert.ok(comfort() < 90 && comfort() >= 100 - MAX_LOSS, 'a tree: ' + comfort());
  });
});

// ---- other games

const swapped = (o: object, k: string, v: unknown): (() => void) => { const had = Object.getOwnPropertyDescriptor(o, k); Object.defineProperty(o, k, { get: () => v, configurable: true }); return () => { if (had) Object.defineProperty(o, k, had); else delete (o as Record<string, unknown>)[k]; }; };

test('guards: every other game, a chase, a menu, a fall and the codex hold a ride back and end it, without pay', async () => {
  await withRig({}, (r) => {
    const { s, game } = r, screen = (v: 'paused' | 'map' | 'phone') => () => { s.hud.screen = v; return () => { s.hud.screen = 'playing'; }; };
    const cases: [string, string, () => () => void][] = [
      ['mission', 'mission', () => swapped(game.missions, 'running', 'race')], ['timer', 'mission', () => swapped(s.hud, 'timer', { label: 'x', remainingS: 9, warnBelowS: 3 })],
      ['warning', 'pursuit', () => swapped(game.warning, 'level', 1)],
      ['job', 'event', () => swapped(campusJobsOf(s)!.jobs, 'routine', { kind: 'study' })], ['sport', 'event', () => swapped(campusSportsOf(s)!, 'active', 'hoops')],
      ['shuttle', 'event', () => swapped(campusShuttleOf(s)!, 'phase', { kind: 'map' })], ['quiz', 'event', () => swapped(campusQuizOf(s)!.quiz, 'round', {})],
      ['run', 'event', () => swapped(campusRunningClubOf(s)!, 'run', {})], ['event', 'event', () => swapped(directorOf(s)!, 'current', {})],
      ['ku', 'event', () => swapped(kuManagerOf(s)!, 'active', {})], ['delivery', 'event', () => swapped(anamDeliveryOf(s)!.delivery, 'active', {})],
      ['paused', 'menu', screen('paused')], ['map', 'menu', screen('map')], ['phone', 'menu', screen('phone')], ['codex', 'menu', () => swapped(campusCodexOf(s)!.api, 'isOpen', true)],
      ['talk', 'menu', () => swapped(npcInteractionsOf(s)!.talk, 'activeSession', {})],
      ['fall', 'downed', () => { s.entities.mutate(s.entities.playerId, 'script', (e) => { e.downedS = 5; }); return () => { s.entities.mutate(s.entities.playerId, 'script', (e) => { e.downedS = 0; }); }; }],
    ];
    for (const [name, why, on] of cases) {
      r.begin();
      const undo = on();
      try {
        assert.equal(r.taxi.arrive(), false, name);
        r.module.tick!.script!({ tick: 0, dt: 1 / 60, timeS: 0 });
        assert.deepEqual([r.taxi.active, r.taxi.lastCancel], [null, why], name + ' ends the ride');
        assert.notEqual(r.taxi.blocked(), null, name + ' holds it back');
        assert.equal(r.taxi.start('main_gate'), false, name);
      } finally { undo(); }
      r.run(0.05);
      assert.match(r.prompt() ?? '', /^손님 태우기/, name + ' is over');
    }
    assert.deepEqual(r.paid.filter((p) => p.reason.startsWith('taxi:')), []);
    assert.ok(r.toasts().includes('운행 취소'));
  });
});

test('guards: the real events of a chase, a mission and a knock-out end it at once', async () => {
  await withRig({}, (r) => {
    const { s } = r;
    for (const [reason, emit] of [
      ['pursuit', () => { s.events.emit('warning.changed', { from: 0, to: 1 }); }], ['mission', () => { s.events.emit('mission.changed', { id: 'x', state: 'active', step: 0 }); }], ['downed', () => { s.events.emit('entity.downed', { id: s.entities.playerId, by: null }); }],
    ] as const) { r.begin(); emit(); r.loop.runTicks(1); assert.deepEqual([r.taxi.active, r.taxi.lastCancel], [null, reason]); }
    r.begin();
    s.events.emit('warning.changed', { from: 1, to: 0 });
    s.events.emit('mission.changed', { id: 'x', state: 'offered', step: 0 });
    s.events.emit('entity.downed', { id: 4242 as EntityId, by: null });
    r.run(0.1);
    assert.ok(r.taxi.active);
    r.game.warning.add('assault', 20, 1);
    r.run(0.1);
    assert.deepEqual([r.taxi.active, r.taxi.lastCancel], [null, 'pursuit']);
  });
});

test('drift zones: the gates sleep while a passenger is on board, a running course ends a ride, and both work again afterwards', async () => {
  await withRig({}, (r) => {
    const g = courseById('beophu_s_curve').gates[0], drift = (): { run: object | null } => r.drift as unknown as { run: object | null }, original = DriftController.prototype.block;
    /** Carries the car over the line of the gate. */
    const over = (): void => { for (const d of [-0.3, -0.1, 0.1]) { r.s.entities.mutate(r.me().vehicle!, 'physics', (e) => { e.position = { x: g.x + g.inX * d, y: world.ground(g.x, g.z)!.y, z: g.z + g.inZ * d }; }); r.drift.tick!.resolve!({ tick: 0, dt: 1 / 60, timeS: 0 }); } };
    r.begin();
    r.run(1.2);
    over();
    assert.deepEqual([drift().run, r.taxi.active !== null], [null, true], 'driving through with a passenger');
    r.taxi.cancel('quit');
    r.run(1.2);
    over();
    assert.ok(drift().run, 'an empty car starts the course: ' + r.taxi.blocked());
    assert.equal(r.taxi.blocked(), 'event');
    r.go(...gate.at, gate.yaw);
    r.run(0.2);
    assert.equal(drift().run, null);
    r.begin();
    // Should a course run all the same, the passenger gets out instead of both games going on.
    const ctl = (r.drift as unknown as { controller: DriftController }).controller, undo = swapped(ctl, 'run', {});
    ctl.block();
    r.module.tick!.script!({ tick: 0, dt: 1 / 60, timeS: 0 });
    undo();
    assert.deepEqual([r.taxi.active, r.taxi.lastCancel], [null, 'event']);
    r.module.dispose();
    assert.notEqual(DriftController.prototype.block, original, 'the hook has gone');
  });
});

test('delivery: with a passenger on board a pickup place offers nothing, and E there does not start a delivery', async () => {
  await withRig({}, (r) => {
    const hub = MARKED_PLACES.find((q) => q.id === 'hub_anam')!;
    r.seat('taxi', ...hub.at);
    assert.match(r.prompt() ?? '', /^배달 픽업/, 'an empty car may deliver');
    r.begin();
    r.go(...hub.at);
    assert.equal(r.prompt(), null);
    r.tap();
    assert.deepEqual([anamDeliveryOf(r.s)!.delivery.active, r.taxi.active !== null, r.me().vehicle], [null, true, null]);
    r.run(0.1);
    assert.ok(!r.s.hud.markers.some((m) => m.id.startsWith('delivery:')));
  });
});

// ---- the page

type Win = EventTarget & { __anamTaxiDispatch?: AnamTaxiAPI };
const swap = (name: string, value: unknown): (() => void) => { const had = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); return () => { if (had) Object.defineProperty(globalThis, name, had); else delete (globalThis as Record<string, unknown>)[name]; }; };
function fakeWindow() {
  const win = new EventTarget() as Win, restore = swap('window', win);
  return {
    win, restore,
    press(code: string, over: object = {}): Event {
      const { target, ...rest } = over as { target?: object }, e = Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...rest });
      if (target) Object.defineProperty(e, 'target', { value: target });
      win.dispatchEvent(e);
      return e;
    },
  };
}
const boxOf = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
const touches = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
/** As much of a page as the card uses. */
class FakeElement {
  children: (FakeElement | string)[] = []; readonly dataset: Record<string, string> = {}; readonly attributes: Record<string, string> = {}; readonly style: Record<string, string> = {}; readonly tag: string;
  hidden = false; parent: FakeElement | null = null; size: readonly [number, number] = [0, 0]; writes = 0;
  constructor(tag: string) { this.tag = tag; }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  append(...list: (FakeElement | string)[]): void { for (const c of list) { if (c instanceof FakeElement) { c.remove(); c.parent = this; } this.children.push(c); } }
  prepend(c: FakeElement): void { this.append(c); this.children.unshift(this.children.pop()!); }
  remove(): void { const list = this.parent?.children; if (list) list.splice(list.indexOf(this), 1); this.parent = null; }
  getBoundingClientRect(): Box & { width: number; height: number } { const left = parseFloat(this.style.left ?? '0'), top = parseFloat(this.style.top ?? '0'), [width, height] = this.size; return { left, top, right: left + width, bottom: top + height, width, height }; }
  get textContent(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v: string) { this.writes++; this.children = [v]; }
  get parentElement(): FakeElement | null { return this.parent; }
  contains(q: unknown): boolean { return q === this || this.children.some((c) => c instanceof FakeElement && c.contains(q)); }
  all(cls: string): FakeElement[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...((c.attributes.class ?? '').split(' ').includes(cls) ? [c] : []), ...c.all(cls)])); }
}
class FakeObserver {
  static live = new Set<FakeObserver>(); readonly call: (list: object[]) => void;
  constructor(call: (list: object[]) => void) { this.call = call; }
  observe(): void { FakeObserver.live.add(this); }
  disconnect(): void { FakeObserver.live.delete(this); }
}
function fakePage() {
  const head = new FakeElement('head'), host = new FakeElement('div'), state = { photo: false, layer: false, focus: true, on: false, opacity: '1', others: [] as Box[] };
  const page = Object.assign(new EventTarget(), {
    head, body: host, pointerLockElement: null as object | null, hasFocus: () => state.focus, createElement: (t: string) => new FakeElement(t), createElementNS: (_: string, t: string) => new FakeElement(t), getElementById: (id: string) => (id === 'ui' ? host : null),
    querySelector: (q: string) => (state.photo || (state.layer && q.includes('.pa-drawer.on')) ? host : null),
    querySelectorAll: () => state.others.map((b) => ({ classList: { contains: () => state.on }, getBoundingClientRect: () => ({ ...b, width: b.right - b.left, height: b.bottom - b.top }) })),
  });
  const undo = [swap('document', page), swap('innerWidth', 1280), swap('innerHeight', 720), swap('getComputedStyle', () => ({ visibility: 'visible', opacity: state.opacity })), swap('MutationObserver', FakeObserver)];
  return { page, head, host, state, restore: () => { for (const f of undo) f(); } };
}
/** The other modules of the game start without a page; then the taxi starts again with one. */
async function withPage(o: RigOptions, f: (r: Rig, w: ReturnType<typeof fakeWindow>, p: ReturnType<typeof fakePage>) => void | Promise<void>): Promise<void> {
  await withRig(o, async (r) => {
    const w = fakeWindow(), p = fakePage();
    try { await r.module.init(); r.run(0.1); await f(r, w, p); } finally { r.module.dispose(); p.restore(); w.restore(); }
  });
}

test('Escape: gives the ride up and nobody else sees it, but an idle driver, a menu, a text field and other keys leave it alone', async () => {
  await withPage({}, (r, w, p) => {
    let seen = 0;
    w.win.addEventListener('keydown', () => { seen++; });
    assert.equal(w.press('Escape').defaultPrevented, false);
    r.begin();
    for (const f of [() => { p.state.layer = true; return () => { p.state.layer = false; }; }, () => { p.state.photo = true; return () => { p.state.photo = false; }; }, () => { r.s.hud.screen = 'paused'; return () => { r.s.hud.screen = 'playing'; }; }]) { const undo = f(); w.press('Escape'); undo(); assert.ok(r.taxi.active); }
    w.press('KeyW'); w.press('Escape', { ctrlKey: true }); w.press('Escape', { target: { tagName: 'INPUT' } });
    assert.deepEqual([seen, r.taxi.active !== null], [7, true]);
    assert.equal(w.press('Escape', { repeat: true }).defaultPrevented, true);
    assert.ok(r.taxi.active, 'a key that is held down gives nothing up');
    assert.equal(w.press('Escape').defaultPrevented, true);
    assert.deepEqual([seen, r.taxi.active, r.taxi.lastCancel, r.s.hud.screen, r.taxi.streak], [7, null, 'quit', 'playing', 0]);
    w.press('Escape');
    assert.equal(seen, 8, 'the next one opens the menu again');
  });
});

test('mouse: Escape in the captured view gives the ride up without the pause menu; another window with the focus still pauses', async () => {
  await withPage({}, (r, _w, p) => {
    let paused = 0;
    p.page.addEventListener('pointerlockchange', () => { if (!p.page.pointerLockElement) paused++; });
    const lock = (on: boolean): void => { p.page.pointerLockElement = on ? {} : null; p.page.dispatchEvent(new Event('pointerlockchange')); };
    lock(true); r.begin(); lock(false);
    assert.deepEqual([r.taxi.active, r.taxi.lastCancel, paused], [null, 'quit', 0]);
    lock(true); lock(false);
    assert.equal(paused, 1, 'without a passenger the pause menu opens');
    lock(true); r.begin(); p.state.focus = false; lock(false);
    assert.deepEqual([paused, r.taxi.active !== null], [2, true]);
  });
});

test('photo and drawer: both end a ride and hold a new one back', async () => {
  await withPage({}, (r, _w, p) => {
    for (const [key, why] of [['photo', 'photo'], ['layer', 'menu']] as const) {
      r.begin();
      p.state[key] = true;
      r.run(0.05);
      assert.deepEqual([r.taxi.active, r.taxi.lastCancel, r.taxi.blocked()], [null, why, 'menu'], key);
      assert.equal(r.taxi.start('main_gate'), false);
      p.state[key] = false;
      r.run(0.05);
    }
  });
});

test('card: passenger, destination, metres, time and comfort, then the receipt, and nothing is left behind', async () => {
  await withPage({ headless: false }, (r, w, p) => {
    const mine = (cls: string): FakeElement => p.host.all(cls)[0]!, text = (cls: string): string => mine(cls).textContent;
    r.draw();
    assert.equal(p.host.all('atd-root').length, 0, 'nothing before the first passenger');
    const ride = r.begin(), { to } = r.taxi.active!;
    r.draw();
    assert.deepEqual([text('atd-title'), text('atd-note'), text('atd-main'), text('atd-mood'), text('atd-key')], [ride.passenger, '기본 ' + won(ride.basePay), to.label, '승차감 100%', 'Esc 포기']);
    assert.match(text('atd-line'), /^\d+(?:\.\d)?k?m 남음$/);
    assert.match(text('atd-figure'), /^\d:\d\d$/);
    assert.match(mine('atd-arrow').style.transform!, /^rotate\(-?\d+deg\)$/);
    const card = mine('atd-card'), title = mine('atd-title'), { writes } = title;
    r.draw();
    assert.equal(title.writes, writes, 'an unchanged frame leaves the page alone');
    card.size = [380, 110];
    p.state.others = [boxOf(400, 20, 880, 120)];
    r.draw(0.3);
    assert.equal(touches(card.getBoundingClientRect(), p.state.others[0]!), false, 'it makes room');
    // A notice that is switched on between two looks: the card is out of the way before anything is painted.
    p.state.others = []; card.style.left = ''; r.module.dispose();
    assert.equal(FakeObserver.live.size, 0);
    return again(r, p);
  });
});

/** The second half, with a module that has started afresh. */
async function again(r: Rig, p: ReturnType<typeof fakePage>): Promise<void> {
  const w = { win: (globalThis as unknown as { window: Win }).window }, mine = (cls: string): FakeElement => p.host.all(cls)[0]!, text = (cls: string): string => mine(cls).textContent;
  await r.module.init(); r.run(0.1); r.begin(); r.draw();
  const { to } = r.taxi.active!, card = mine('atd-card');
  card.size = [380, 110]; r.draw(0.3);
  const notice = boxOf(400, 20, 880, 120), tell = (list: object[]): void => { for (const o of [...FakeObserver.live]) o.call(list); };
  assert.ok(touches(card.getBoundingClientRect(), notice) && FakeObserver.live.size === 1);
  Object.assign(p.state, { others: [notice], on: false, opacity: '0' });
  tell([{ type: 'attributes', target: p.host, addedNodes: [] }]);
  assert.ok(touches(card.getBoundingClientRect(), notice), 'an unseen notice needs no room');
  p.state.on = true;
  tell([{ type: 'childList', target: p.host, addedNodes: [{ nodeType: 3 }] }, { type: 'attributes', target: card, addedNodes: [] }]);
  assert.ok(touches(card.getBoundingClientRect(), notice), 'words that change are of no interest');
  tell([{ type: 'attributes', target: p.host, addedNodes: [] }]);
  assert.equal(touches(card.getBoundingClientRect(), notice), false, 'at once, without a frame');
  const low = card.getBoundingClientRect().top;
  p.state.others = [];
  for (let k = 0; k < 4; k++) r.draw(0.3);
  assert.equal(card.getBoundingClientRect().top, low, 'it does not hurry back');
  for (let k = 0; k < 4; k++) r.draw(0.3);
  assert.ok(card.getBoundingClientRect().top < low, 'but it goes back');
  p.state.others = [notice];
  Object.assign(p.state, { on: false, opacity: '1' });
  p.state.others = [boxOf(0, 0, 1280, 720)]; r.draw(0.3);
  assert.equal(card.style.visibility, 'hidden', 'rather unseen than over something');
  p.state.others = []; r.draw(0.3);
  assert.equal(card.style.visibility, '');
  r.at(to); r.go(...spotAt(to, 4, 0), to.yaw); r.draw();
  assert.equal(text('atd-line'), '금색 표시 안에 차를 세우세요');
  r.tap(); r.draw();
  const q = r.taxi.receipt!;
  assert.deepEqual([text('atd-title'), text('atd-figure'), text('atd-main'), card.dataset.tone, mine('atd-bar').hidden, mine('atd-key').hidden, mine('atd-arrow').style.display], ['운행 완료', won(q.paid), '기본 ' + won(q.base), 'done', true, true, 'none']);
  assert.equal(text('atd-line'), '시간 팁 ' + won(q.time) + ' + 승차감 팁 ' + won(q.smooth));
  p.state.photo = true; r.draw(); assert.equal(mine('atd-root').hidden, true, 'not in a photo'); p.state.photo = false;
  r.s.hud.screen = 'map'; r.draw(); assert.equal(mine('atd-root').hidden, true); r.s.hud.screen = 'playing';
  r.run(RECEIPT_S + 0.2); r.draw();
  assert.equal(mine('atd-root').hidden, true);
  r.module.dispose();
  assert.deepEqual([p.host.children.length, p.head.children.length, '__anamTaxiDispatch' in w.win, FakeObserver.live.size], [0, 0, false, 0]);
}

test('card: the words for failures, a combo, a driver outside and the last seconds', () => {
  const ride = rideOf('gate_freshman'), to = stopOf(ride.to), base = { ride, to, base: 0, time: 0, smooth: 0, combo: 0, paid: 0, bonus: 0, streak: 0, best: 2, done: 4 };
  assert.deepEqual([receiptCard({ ...base, failure: 'late' }).main, receiptCard({ ...base, failure: 'upset' }).main], ['제한 시간이 지났습니다', '손님이 중간에 내렸습니다']);
  const good = receiptCard({ ...base, failure: null, base: 3500, time: 400, smooth: 1500, combo: 2000, paid: 7400, streak: 3, best: 4, done: 12 });
  assert.deepEqual([good.main, good.line, good.figure, good.mood], ['기본 ₩3,500', '시간 팁 ₩400 + 승차감 팁 ₩1,500 + 연속 ₩2,000', '₩7,400', '3연속 · 최고 4연속 · 누적 12회']);
  assert.equal(receiptCard({ ...base, failure: null }).line, '팁 없음');
  const run = { ride, from: gate, to, vehicle: 1 as EntityId, t: 0, leftS: 14.2, comfort: 31.6, awayS: 0, distanceM: 1234, turn: 0.5, near: false }, q = runCard(run);
  assert.deepEqual([q.figure, q.line, q.mood, q.late, q.rough, q.escape], ['0:15', '1.2km 남음', '승차감 32%', true, true, true]);
  assert.deepEqual([runCard({ ...run, awayS: 2.5 }).line, runCard({ ...run, awayS: 2.5 }).turn, runCard({ ...run, comfort: 0.2 }).mood], ['차로 돌아가세요 · 6초', null, '승차감 1%']);
  assert.deepEqual([distanceText(4), distanceText(87), distanceText(999), distanceText(-3)], ['0m', '90m', '1000m', '0m']);
});

test('style: every rule starts at :where(.atd-root), in crimson #8b0029, ivory #f7f4ee and ink #1a1715, and the card knows its neighbours', () => {
  const rules = TAXI_CSS.replace(/@media \([^)]*\) \{/g, ''), selectors = [...rules.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1]!.split(',')).map((q) => q.trim()).filter(Boolean);
  assert.ok(selectors.length > 20);
  for (const q of selectors) { assert.ok(q.startsWith(':where(.atd-root)'), q); for (const c of q.matchAll(/\.([a-z][\w-]*)/g)) assert.ok(c[1]!.startsWith('atd-'), q); }
  for (const c of ['#8b0029', '#f7f4ee', '#1a1715', 'pointer-events: none']) assert.ok(TAXI_CSS.includes(c), c);
  assert.doesNotMatch(TAXI_CSS, /!important|url\(|@import/);
  for (const q of ['.hud .tl > *', '.hud .tc > *', '.hud .tr > *', '.hud .bl > *', '.hud .br > *', '.pa-dock', '.pa-radio-toast', '.afm-card', '.ast-card', '.ade-card', '.adz-card', '.cq-card', '.crc-card', '.cs-card', '.cj-card']) assert.ok(NEIGHBOURS.split(',').includes(q), q);
});

test('window.__anamTaxiDispatch: a frozen snapshot of the running game', async () => {
  const w = fakeWindow();
  try {
    await withRig({ progress: { [DONE_KEY]: 12, [BEST_STREAK_KEY]: 5, [EARNED_KEY]: 61000 } }, (r) => {
      const api = w.win.__anamTaxiDispatch!, idle = api.snapshot();
      assert.deepEqual([idle.active, idle.doneCount, idle.bestStreak, idle.earned, idle.streak, idle.title, idle.stops.length, idle.stops.filter((q) => q.stand).length], [null, 12, 5, 61000, 0, TITLE, 8, 4]);
      const ride = r.begin(), { active } = api.snapshot();
      assert.deepEqual([active!.ride, active!.from, active!.to, active!.comfort, active!.basePay], [ride.id, 'main_gate', ride.to, 100, ride.basePay]);
      for (const f of [() => { (api as { snapshot: unknown }).snapshot = null; }, () => { (api.snapshot() as { doneCount: number }).doneCount = 99; }, () => { (active as { leftS: number }).leftS = 999; }, () => { (idle.stops as unknown[]).push(1); }, () => { (idle.stops[0] as { x: number }).x = 0; }]) assert.throws(f, TypeError);
      assert.equal(r.taxi.doneCount, 12);
    });
    assert.equal('__anamTaxiDispatch' in w.win, false);
  } finally { w.restore(); }
});

// ---- the marks

test('marks: at most two instanced draw calls, no light, shadow or collider, crimson stands and one golden goal', async () => {
  await withRig({}, (r) => {
    const { marks } = r.live, { root, rings, signs } = marks, look = (x: number, z: number): void => { r.s.camera.position.set(x, 600, z); r.draw(); }, at = new Matrix4(), p = new Vector3();
    const has = (m: InstancedMesh, hex: number): boolean => { const c = m.geometry.getAttribute('color'), q = new Color(hex); return [...Array(c.count).keys()].some((i) => Math.abs(c.getX(i) - q.r) + Math.abs(c.getY(i) - q.g) + Math.abs(c.getZ(i) - q.b) < 1e-4); };
    assert.deepEqual([root.name, root.parent, root.position.toArray(), root.children.length, MAX_DRAW_CALLS], [MODULE_NAME, r.s.scene, [0, 0, 0], 2, 2]);
    root.traverse((o) => { assert.ok(!(o instanceof Light) && !o.castShadow && !o.receiveShadow); });
    for (const m of [rings, signs]) { const q = m.material as MeshBasicMaterial; assert.ok(m instanceof InstancedMesh && !Array.isArray(q) && !q.transparent); assert.ok(m.geometry.getAttribute('position').count < 3000); }
    assert.deepEqual(r.colliders, []);
    r.at(gate);
    for (const q of STANDS) {
      look(...q.at);
      assert.deepEqual([marks.shown, marks.drawCalls, rings.count, signs.count], [[q.id], 2, 1, 1]);
      rings.getMatrixAt(0, at); p.setFromMatrixPosition(at);
      assert.ok(gap([p.x, p.z], q.at) < 1e-3 && Math.abs(p.y - world.ground(...q.at)!.y - 0.05) < 1e-3, q.id);
      signs.getMatrixAt(0, at); p.setFromMatrixPosition(at);
      assert.ok(gap([p.x, p.z], q.sign) < 1e-3 && Math.abs(p.y - world.ground(...q.sign)!.y - q.signLift) < 1e-3, q.id);
      assert.deepEqual([has(rings, CRIMSON), has(signs, CRIMSON), has(rings, GOLD), has(signs, GOLD)], [true, true, false, false], 'crimson');
    }
    look(...stopOf('beophu').at);
    assert.equal(marks.drawCalls, 0, 'no passenger waits there');
    r.begin();
    const { to } = r.taxi.active!;
    look(...gate.at);
    assert.deepEqual([marks.shown, marks.drawCalls], [[], 0], 'no other passenger during a ride');
    look(...to.at);
    assert.deepEqual([marks.shown, marks.drawCalls, rings.count], [[to.id], 2, 1]);
    const wide = new Set<string>();
    for (let i = 0; i < 100; i++) { r.draw(); rings.getMatrixAt(0, at); const size = p.setFromMatrixScale(at); assert.ok(size.x >= 0.9 - 1e-6 && size.x <= 1 + 1e-6 && Math.abs(size.x - size.z) < 1e-6 && Math.abs(size.y - 1) < 1e-6); wide.add(size.x.toFixed(3)); }
    assert.ok(wide.size > 20, 'the ring breathes');
    rings.getMatrixAt(0, at); assert.ok(gap([p.setFromMatrixPosition(at).x, p.z], to.at) < 1e-3);
    assert.deepEqual([has(rings, CRIMSON), has(signs, CRIMSON), has(rings, GOLD), has(signs, GOLD)], [false, false, true, true], 'gold');
    for (const dt of [1 / 60, NaN, -1, 1e9]) r.draw(dt);
    assert.ok([...rings.instanceMatrix.array, ...signs.instanceMatrix.array].every(Number.isFinite));
    r.taxi.cancel('quit');
    r.s.hud.screen = 'paused'; r.run(0.1); r.s.hud.screen = 'playing';
    const undo = swapped(r.game.missions, 'running', 'race');
    r.run(0.1); look(...gate.at);
    undo();
    assert.equal(marks.drawCalls, 0, 'nobody waits during a mission');
  });
});

test('marks: they go 120 m from the camera on the ground plane, whatever its height', async () => {
  await withRig({}, (r) => {
    r.at(gate);
    const { marks } = r.live, [x, z] = gate.at, look = (dx: number, dz: number, y = 10): number => { r.s.camera.position.set(x + dx, y, z + dz); r.draw(); return marks.drawCalls; };
    assert.equal(CULL_DISTANCE_M, 120);
    assert.deepEqual([look(119.9, 0), look(120.1, 0), look(0, -119.9), look(0, -120.1), look(0, 0, 4000), look(84, 84), look(86, 86), look(NaN, 0)], [2, 0, 2, 0, 2, 2, 0, 0]);
    look(0, 0);
    const { version } = marks.rings.instanceMatrix;
    for (let i = 0; i < 9; i++) look(i, 0);
    assert.equal(marks.rings.instanceMatrix.version, version, 'buffers rest while nothing changes');
    r.begin();
    const { to } = r.taxi.active!;
    for (const [d, calls] of [[119.9, 2], [120.1, 0]] as const) { r.s.camera.position.set(to.at[0] + d, 5, to.at[1]); r.draw(); assert.equal(marks.drawCalls, calls); }
  });
});

test('marks: a ring that keeps inside the lane and a slim sign that hangs over neither road nor wall', () => {
  const size = (g: ReturnType<typeof buildRing>): { x: number; z: number; low: number; high: number } => { const p = g.getAttribute('position'); let x = 0, z = 0, low = Infinity, high = -Infinity; for (let i = 0; i < p.count; i++) { x = Math.max(x, Math.abs(p.getX(i))); z = Math.max(z, Math.abs(p.getZ(i))); low = Math.min(low, p.getY(i)); high = Math.max(high, p.getY(i)); } assert.ok([...p.array, ...g.getAttribute('color').array].every(Number.isFinite)); return { x, z, low, high }; };
  const ring = size(buildRing(GOLD)), sign = size(buildSign(GOLD, 0));
  near(ring.x, RING_HALF_WIDTH_M, 1e-6, 'width'); near(ring.z, RING_HALF_LENGTH_M, 1e-6, 'length'); near(ring.high - ring.low, 0, 1e-6, 'flat');
  assert.ok(RING_HALF_LENGTH_M > HALF_L && RING_HALF_WIDTH_M > HALF_W);
  assert.ok(sign.x <= SIGN_REACH_M && sign.z <= SIGN_REACH_M);
  near(sign.high, SIGN_HEIGHT_M, 1e-6, 'height'); near(sign.low, -FOOT_DEPTH_M, 1e-6, 'foot');
  for (const q of TAXI_STOPS) { const road = file.roads.find((o) => o.id === q.roadId)!; for (const a of [-2, 0, 2]) assert.ok(lineGap(...spotAt(q, a, RING_HALF_WIDTH_M), road.pts) <= road.width / 2 + 0.05, q.id + ': the ring lies on the kerb'); }
});

test('marks: a frame makes no objects, waiting or during a ride', async (t) => {
  await withRig({}, (r) => {
    const frame = { tick: 0, frameDt: 1 / 60, alpha: 1 }, animate = r.module.frame!.animate!, grown = (): number => {
      for (let i = 0; i < 20_000; i++) animate(frame);
      // The garbage collector may clear up in the middle of a stretch and hide what it cost, so the middle one of nine counts.
      return [...Array(9).keys()].map(() => { const heap = process.memoryUsage().heapUsed; for (let i = 0; i < 20_000; i++) animate(frame); return process.memoryUsage().heapUsed - heap; }).sort((p, q) => p - q)[4]!;
    };
    r.at(gate);
    r.s.camera.position.set(gate.at[0], 20, gate.at[1]);
    // One object of 16 bytes in every frame would be 320 000 bytes.
    const waiting = grown();
    t.diagnostic('20,000 frames at a stand: ' + waiting + ' bytes');
    assert.ok(waiting < 100_000, 'a frame at a stand makes objects: ' + waiting);
    assert.equal(r.live.marks.drawCalls, 2);
    r.begin();
    r.s.camera.position.set(r.taxi.active!.to.at[0], 20, r.taxi.active!.to.at[1]);
    const riding = grown();
    t.diagnostic('20,000 frames of a ride: ' + riding + ' bytes');
    assert.ok(riding < 100_000, 'a frame of a ride makes objects: ' + riding);
    assert.equal(r.live.marks.drawCalls, 2);
  });
});

// ---- sound

/** Checks every number that reaches an AudioParam. */
function fakeAudio() {
  const log: { op: string; v: number; t: number }[] = [], bad: string[] = [], state = { sources: 0, closed: 0 };
  const param = (): AudioParam => { const f = (op: string) => (v: number, t: number): void => { log.push({ op, v, t }); if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0 || (op === 'exp' && v <= 0)) bad.push([op, v, t].join(' ')); }; return { setValueAtTime: f('set'), linearRampToValueAtTime: f('lin'), exponentialRampToValueAtTime: f('exp') } as unknown as AudioParam; };
  const node = () => ({ frequency: param(), gain: param(), type: '', connect() {}, disconnect() {}, start(t: number) { state.sources++; if (!Number.isFinite(t)) bad.push('start ' + t); }, stop(t: number) { if (!Number.isFinite(t)) bad.push('stop ' + t); } });
  const raw = { currentTime: 1.5, sampleRate: 48000, state: 'running', destination: {}, resume: async () => {}, close: async () => { state.closed++; }, createOscillator: node, createGain: node };
  return { context: raw as unknown as SynthAudioContext, raw, log, bad, state };
}

test('sound: meter, fanfare, warning and countdown give Web Audio only real numbers, follow the volume and are silent without it', () => {
  const all = (q: TaxiSynth): void => { q.boarded(); q.failed(); q.knocked(); q.hurry(); for (const n of [1, 2, 9, NaN, Infinity, -4]) for (const smooth of [true, false]) q.arrived(n, smooth); };
  for (const currentTime of [1.5, NaN, Infinity, -5]) for (const volume of [1, 0.3, NaN, Infinity, -1]) {
    const a = fakeAudio(); Object.assign(a.raw, { currentTime });
    const q = new TaxiSynth({ context: a.context, volume: () => volume });
    all(q);
    assert.deepEqual(a.bad, []);
    if (volume > 0 && Number.isFinite(volume)) assert.ok(a.state.sources > 40); else assert.equal(a.state.sources, 0);
    q.dispose(); q.dispose();
    const n = a.log.length; all(q);
    assert.deepEqual([a.log.length, a.state.closed], [n, 0], 'an injected context belongs to its owner');
  }
  for (const q of [new TaxiSynth(), new TaxiSynth({ context: null })]) { all(q); q.dispose(); all(q); }
});

test('sound: a ride plays the meter, a warning per accident, the countdown and a longer fanfare without a knock', async () => {
  const { effects } = settings.now, a = fakeAudio(), played = (): number => { const n = a.state.sources; a.state.sources = 0; return n; };
  await withRig({ audio: a.context }, (r) => {
    try {
      settings.set('effects', 1);
      const ride = r.begin();
      assert.equal(played(), 2, 'two beeps');
      r.finish();
      assert.equal(played(), 7, 'without a knock');
      r.begin(station); played();
      for (let k = 0; k < 3; k++) r.s.events.emit('vehicle.collided', { vehicle: r.me().vehicle!, other: null, impulse: (3 + k) * 1620, at: { x: 0, y: 0, z: 0 } });
      r.loop.runTicks(1);
      assert.equal(played(), 3, 'one warning');
      r.finish();
      assert.equal(played(), 4);
      const slow = r.begin(gate); played();
      r.run(slow.limitS - 0.5);
      assert.equal(played(), 10, 'the last ten seconds');
      r.run(1);
      assert.equal(played(), 2, 'failed');
      assert.ok(ride && a.bad.length === 0);
    } finally { settings.set('effects', effects); }
  });
});

// ---- end and wiring

test('end: dispose twice frees everything, keys and offers are as before, and the module can start again', async () => {
  const w = fakeWindow();
  try {
    await withRig({}, async (r) => {
      const { marks } = r.live;
      let freed = 0;
      for (const m of [marks.rings, marks.signs]) { m.geometry.addEventListener('dispose', () => { freed++; }); (m.material as MeshBasicMaterial).addEventListener('dispose', () => { freed++; }); }
      r.begin();
      const vehicle = r.me().vehicle!;
      r.module.dispose();
      r.module.dispose();
      marks.update({ frameDt: 1 }, { x: 0, z: 0 }, true, null);
      assert.deepEqual([freed, marks.root.parent, marks.drawCalls, anamTaxiOf(r.s)], [4, null, 0, null]);
      assert.ok(!r.game.sandbox.offers().markers.some((m) => m.id.startsWith('taxi:')));
      assert.equal(w.press('Escape').defaultPrevented, false);
      r.go(...gate.at, gate.yaw);
      assert.equal(r.prompt(), null);
      r.s.events.emit('vehicle.collided', { vehicle, other: null, impulse: 9000, at: { x: 0, y: 0, z: 0 } });
      for (let k = 0; k < 3; k++) { await r.module.init(); r.run(0.1); }
      assert.match(r.prompt() ?? '', /^손님 태우기/);
      assert.equal(r.s.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
      assert.equal(createModule(r.s).name, MODULE_NAME);
    });
  } finally { w.restore(); }
});

test('reset: a running ride goes without a message, and the counters come from the save', async () => {
  await withRig({}, (r) => {
    r.begin(); r.finish(); r.begin(station);
    r.module.reset!(1);
    assert.deepEqual([r.taxi.active, r.taxi.receipt, r.taxi.lastCancel], [null, null, 'reset']);
    r.run(0.1);
    assert.deepEqual([r.taxi.doneCount, r.taxi.streak], [1, 0]);
    assert.ok(!r.toasts().includes('운행 취소'));
  });
});

test('wiring: the patch adds one import and one entry right after anamDeliveryExpress, and fits src/app/modules.ts', () => {
  const name = 'patches/w26_anam_taxi_dispatch_wiring.patch', patch = source(name), modules = source('src/app/modules.ts');
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  const lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1)), added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], "import { createModule as anamTaxiDispatch } from '../gameplay/anam_taxi_dispatch/module.ts';");
  assert.equal(added[1], removed[0]!.replace(' anamDeliveryExpress, ', ' anamDeliveryExpress, anamTaxiDispatch, '));
  if (modules.includes(added[0]!)) assert.match(modules, /^export const MODULES.*anamDeliveryExpress, anamTaxiDispatch, /m);
  else execFileSync('git', ['apply', '--check', name], { cwd: ROOT, stdio: 'pipe' });
});
