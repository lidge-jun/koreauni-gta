/**
 * The stunt jumps on the real map with the real Game: where the ramps stand, a real car on the real physics over all eight, what makes a jump fail,
 * pay and save, the model, the sound, the card and the wiring patch.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Light, Mesh, PerspectiveCamera, Scene } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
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
import { DRIFT_ZONES } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import type { Box } from '../../src/gameplay/anam_drift_zones/index.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { gateEnds } from '../../src/gameplay/anam_speed_traps/gate.ts';
import {
  ANAM_STUNT_JUMPS_CSS, buildRamp, clearedOf, colliderOf, COMPLETE_FAME, COMPLETE_TITLE, COMPLETE_WON, createAnamStuntJumps, createModule, CRIMSON, CULL_DISTANCE_M, decimetres, FAILURES, fameOf, FIRST_FAME, FIRST_WON,
  FULL_MASK, GLOW_FULL, glowAt, goalDm, GROUND_CRASH, JUMP_COUNT, LANDING_M, LAUNCH_DEG, MASK_KEY, maskOf, MAX_DM, MAX_DRAW_CALLS, metresText, NEIGHBOURS, RAIL_WIDTH_M, RAMP_LENGTH_M, RAMP_WIDTH_M, rampOf,
  RECORD_STEP_DM, RECORD_WON, recordKey, recordOf, RESULT_S, RUN_UP_M, STUNT_JUMPS, StuntLedger, StuntSynth, tenthsText,
} from '../../src/gameplay/anam_stunt_jumps/index.ts';
import type { AnamStuntJumpsModule, JumpId, Ramp, StuntJump, StuntReceipt, SynthAudioContext } from '../../src/gameplay/anam_stunt_jumps/index.ts';
import { anamDeliveryOf, createAnamDeliveryExpress } from '../../src/gameplay/anam_delivery_express/module.ts';
import { anamTaxiOf, createAnamTaxiDispatch } from '../../src/gameplay/anam_taxi_dispatch/module.ts';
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
import { createSimBridge } from '../../src/sim/bridge.ts';
import { loadSimWasm } from '../../src/sim/module.ts';
import { settings } from '../../src/ui/settings.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, navBuffer, world } from '../world/load.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const source = (path: string): string => readFileSync(ROOT + path, 'utf8');
const readJson = (name: string): unknown => JSON.parse(source('public/content/' + name + '.json'));
type P2 = readonly [number, number];
const DT = 1 / 60;
const near = (a: number, b: number, by: number, what: string): void => { assert.ok(Math.abs(a - b) <= by, what + ': ' + a + ' is not ' + b); };
const jumpOf = (id: JumpId): StuntJump => STUNT_JUMPS.find((q) => q.id === id)!;
const ramps: readonly Ramp[] = STUNT_JUMPS.map((q) => rampOf(world, q));
const half = RAMP_WIDTH_M / 2, wide = half + RAIL_WIDTH_M;
/** A place s metres along the jump from the front edge and r metres to the right. */
const spot = (p: Ramp, s: number, r = 0): P2 => [p.entryX + p.dx * s - p.dz * r, p.entryZ + p.dz * s + p.dx * r];
/** The other way round. */
const along = (p: Ramp, x: number, z: number): [s: number, r: number] => [(x - p.entryX) * p.dx + (z - p.entryZ) * p.dz, (z - p.entryZ) * p.dx - (x - p.entryX) * p.dz];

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
const reachable = <T extends { ring: readonly P2[] }>(p: Ramp, list: readonly T[]): T[] => { const [x, z] = spot(p, 4); return list.filter((b) => b.ring.some((q) => Math.hypot(q[0] - x, q[1] - z) < 160) || inRing(x, z, b.ring)); };
const waters = file.areas.filter((a) => /water|fountain|pond|pool|basin|stream/.test(a.kind)) as unknown as { ring: readonly P2[] }[];
const index = loadIndex(world), layout = planLayout(index, []);
const posts = [...layout.trees.map((t) => ({ id: 'tree', x: t.x, z: t.z })), ...layout.props.map((p) => ({ id: p.kind as string, x: p.x, z: p.z }))];
/** Every metre from the start of the run-up to the end of the landing. */
const way = (p: Ramp): { s: number; x: number; z: number }[] => Array.from({ length: Math.round(RUN_UP_M + RAMP_LENGTH_M + LANDING_M) + 1 }, (_, i) => { const s = i - RUN_UP_M, [x, z] = spot(p, s); return { s, x, z }; });
const footprint = (p: Ramp): P2[] => [0, 1.85, 3.7, 5.55, RAMP_LENGTH_M].flatMap((s) => [-wide, 0, wide].map((r) => spot(p, s, r)));

test('catalog: eight ramps in eight places, with goals, names and keys of their own', () => {
  assert.equal(JUMP_COUNT, 8);
  assert.equal(FULL_MASK, 255);
  for (const pick of [(q: StuntJump) => q.id, (q: StuntJump) => q.name, (q: StuntJump) => q.place]) assert.equal(new Set(STUNT_JUMPS.map(pick)).size, 8);
  for (const q of STUNT_JUMPS) {
    assert.equal(recordKey(q.id), 'stuntjump.' + q.id);
    assert.ok(q.goalM >= 10 && q.goalM <= 20 && goalDm(q) === q.goalM * 10, q.id);
    for (const o of STUNT_JUMPS) if (o !== q) assert.ok(Math.hypot(o.x - q.x, o.z - q.z) > 200, q.id + ' and ' + o.id);
  }
  assert.equal(MASK_KEY, 'stuntjump.mask');
  assert.deepEqual([FIRST_WON, RECORD_WON, COMPLETE_WON, COMPLETE_TITLE], [3000, 500, 15_000, '안암 스턴트 마스터']);
  assert.deepEqual([fameOf(0), fameOf(0b101), fameOf(FULL_MASK)], [0, 2 * FIRST_FAME, 8 * FIRST_FAME + COMPLETE_FAME]);
  assert.deepEqual([clearedOf(0), clearedOf(0b1010001), clearedOf(FULL_MASK)], [0, 3, 8]);
  assert.deepEqual([13.99, 14, 14.04, 0.3].map(decimetres), [139, 140, 140, 3]);
});

test('map: 36 m of run-up and 36 m of landing are clear of buildings, openings, water, stairs, trees, posts, benches and shrubs', (t) => {
  assert.ok(RUN_UP_M >= 35 && LANDING_M >= 35 && posts.length > 3000);
  const steps = file.roads.filter((r) => r.kind === 'steps');
  for (const p of ramps) {
    const id = p.jump.id, houses = reachable(p, file.buildings as unknown as { ring: readonly P2[] }[]), holes = reachable(p, file.holes as unknown as { ring: readonly P2[] }[]), pools = reachable(p, waters), close = posts.filter((q) => Math.hypot(q.x - p.jump.x, q.z - p.jump.z) < 80);
    let wall = Infinity, post = Infinity;
    const keys = new Set<string>();
    for (const { s, x, z } of way(p)) {
      const where = id + ' at ' + s.toFixed(0) + ' m', house = Math.min(Infinity, ...houses.map((b) => ringGap(x, z, b.ring))), thing = Math.min(Infinity, ...close.map((q) => Math.hypot(q.x - x, q.z - z)));
      wall = Math.min(wall, house);
      post = Math.min(post, thing);
      assert.ok(house >= 1.5, where + ': a building at ' + house.toFixed(2) + ' m');
      assert.ok(thing >= 1.6, where + ': a tree or post at ' + thing.toFixed(2) + ' m');
      for (const h of [...holes, ...pools]) assert.ok(ringGap(x, z, h.ring) > 2, where + ': an opening or water');
      for (const r of steps) assert.ok(lineGap(x, z, r.pts) - r.width / 2 > 1.4, where + ': stairs');
      const g = world.ground(x, z)!;
      assert.ok(g.normal.y > (Math.abs(s) > 20 ? 0.96 : 0.98), where + ': a slope of ' + g.normal.y.toFixed(3));
      for (const r of [-1, 0, 1]) assert.equal(index.onSidewalk(...spot(p, s, r)), false, where + ': a kerb');
      keys.add(chunkOf(x, z));
    }
    for (const key of keys) {
      for (const f of furnitureOf(index, key)) for (const { s, x, z } of way(p)) assert.ok(ringGap(x, z, cornersOf(f.kind, f.x, f.z, f.yaw)) >= 1.4, id + ' at ' + s.toFixed(0) + ' m: a ' + f.kind);
      for (const q of shrubsOf(index, key)) for (const { s, x, z } of way(p)) assert.ok(Math.hypot(q[0]! - x, q[2]! - z) >= 1.4, id + ' at ' + s.toFixed(0) + ' m: a shrub');
    }
    t.diagnostic(id + ': walls ' + wall.toFixed(1) + ' m and posts ' + post.toFixed(1) + ' m from the line');
  }
});

test('map: every ramp stands off the lanes of all streets and off the ways of the walkers', () => {
  const { nav } = world, node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
  for (const p of ramps) {
    const ground = footprint(p);
    // The lanes fill a carriageway from kerb to kerb.
    for (const r of file.roads) if (r.drive && !r.tunnel && !(r.bridge && r.layer === 2)) for (const [x, z] of ground) { const d = lineGap(x, z, r.pts) - r.width / 2; assert.ok(d >= 0.3, p.jump.id + ' is ' + d.toFixed(2) + ' m from ' + (r.name ?? r.kind)); }
    for (let e = 0; e < nav.edgeCount; e++) if (!(nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Drive)) {
      const a = node(nav.edgesU[e * 8]!), b = node(nav.edgesU[e * 8 + 1]!);
      if (Math.hypot(a[0] - p.jump.x, a[1] - p.jump.z) < 200) for (const [x, z] of ground) assert.ok(segGap(x, z, a, b) >= 1, p.jump.id + ' stands in the way of the walkers');
    }
  }
});

test('map: the real traffic and crowd never drive or walk through a ramp', async (t) => {
  const wasm = await loadSimWasm({ module_or_path: readFileSync(ROOT + 'src/sim/pkg/anam_sim_bg.wasm') }), nav = new Uint8Array(navBuffer());
  for (const p of ramps) {
    const entities = createEntityStore(), [x, z] = spot(p, -20, 5);
    entities.spawn(EntityKind.Player, { archetype: 'player', authority: 'physics', position: { x, y: world.terrainHeight(x, z), z } });
    const sim = createSimBridge(wasm, nav, 3, { entities, events: createEventBus(() => { /* nobody listens */ }) });
    sim.setDensity(60, 150);
    let seen = 0;
    for (let tick = 1; tick <= 60 * 60; tick++) {
      entities.beginTick();
      sim.step(tick, null, 0);
      if (tick % 6 !== 0) continue;
      for (const kind of [EntityKind.Vehicle, EntityKind.Ped]) for (const e of entities.all(kind)) {
        const [s, r] = along(p, e.position.x, e.position.z), [long, broad] = kind === EntityKind.Vehicle ? ARCHETYPES[e.archetype as 'sedan'].size : [0.5, 0.5];
        if (Math.abs(s) < 60 && Math.abs(r) < 30) seen++;
        assert.ok(s < -broad / 2 || s > RAMP_LENGTH_M + broad / 2 || Math.abs(r) > wide + broad / 2, p.jump.id + ': a ' + e.archetype + ' of ' + long + ' m on the ramp after ' + (tick / 60).toFixed(0) + ' s');
      }
    }
    sim.dispose();
    t.diagnostic(p.jump.id + ': ' + seen + ' sightings nearby, none on the ramp');
  }
});

test('map: speed cameras, drift courses and everything that other modules have put down keep their distance', async (t) => {
  for (const p of ramps) {
    for (const { x, z, s } of way(p)) {
      for (const c of SPEED_TRAPS) assert.ok(segGap(x, z, ...gateEnds(c)) >= 25, p.jump.id + ' at ' + s + ' m and ' + c.id);
      for (const c of DRIFT_ZONES) assert.ok(lineGap(x, z, c.points) >= 25, p.jump.id + ' at ' + s + ' m and ' + c.id);
    }
  }
  const spots: { id: string; x: number; z: number }[] = [], seen = new Set<unknown>();
  const collect = (v: unknown, id: string, deep = 0): void => {
    if (!v || typeof v !== 'object' || seen.has(v) || deep > 7 || ArrayBuffer.isView(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { if (v.length === 2 && v.every((n) => typeof n === 'number')) spots.push({ id, x: v[0] as number, z: v[1] as number }); else for (const q of v) collect(q, id, deep + 1); return; }
    const o = v as Record<string, unknown>;
    if (typeof o.x === 'number' && typeof o.z === 'number') spots.push({ id: id + ' ' + String(o.id ?? ''), x: o.x, z: o.z });
    for (const [k, q] of Object.entries(o)) if (!/^(ring|outline|size|half)/i.test(k)) collect(q, id + '/' + k, deep + 1);
  };
  // Every place that the other modules have frozen in their own lists.
  const lists = [...readdirSync(ROOT + 'src/places').flatMap((d) => ['sites', 'layout', 'placements', 'site'].map((n) => 'src/places/' + d + '/' + n + '.ts')), ...readdirSync(ROOT + 'src/gameplay').filter((d) => d !== 'anam_stunt_jumps').map((d) => 'src/gameplay/' + d + '/catalog.ts')];
  const read = new Set<string>();
  for (const path of lists) {
    try { readFileSync(ROOT + path); } catch { continue; }
    collect({ ...(await import(new URL('../../' + path, import.meta.url).href) as object) }, path);
    read.add(path.split('/')[2]!);
  }
  for (const name of ['anam_speed_traps', 'anam_drift_zones', 'anam_taxi_dispatch', 'anam_bus_shelters', 'anam_smart_crosswalks', 'campus_shuttle_travel', 'campus_bike_stations']) assert.ok(read.has(name), name);
  for (const f of readdirSync(ROOT + 'public/content', { recursive: true }).map(String).filter((q) => q.endsWith('.json'))) collect(readJson(f.slice(0, -5)), f);
  assert.ok(spots.length > 2000, spots.length + ' places');
  for (const p of ramps) {
    let ramp = Infinity, line = Infinity, who = '';
    for (const q of spots) {
      const [s, r] = along(p, q.x, q.z), away = (from: number, to: number, side: number): number => Math.hypot(Math.max(from - s, 0, s - to), Math.max(0, Math.abs(r) - side)), a = away(0, RAMP_LENGTH_M, wide), b = away(-RUN_UP_M, RAMP_LENGTH_M + LANDING_M, 0);
      if (a < ramp) { ramp = a; who = q.id; }
      line = Math.min(line, b);
    }
    t.diagnostic(p.jump.id + ': nearest thing ' + ramp.toFixed(1) + ' m from the ramp (' + who.slice(0, 60) + '), ' + line.toFixed(1) + ' m from the line');
    assert.ok(ramp >= 2.5, p.jump.id + ' is ' + ramp.toFixed(2) + ' m from ' + who);
    assert.ok(line >= 3, p.jump.id + ': something stands ' + line.toFixed(2) + ' m from the line');
  }
});

// ---- the shape

test('ramp: 7.4 m long, 4.2 m wide, 1.3 to 1.8 m high, never steeper than 15 degrees, with a front edge within 2 cm of the ground', () => {
  assert.ok(RAMP_LENGTH_M >= 6 && RAMP_LENGTH_M <= 7.5 && RAMP_WIDTH_M >= 3.8 && RAMP_WIDTH_M + 2 * RAIL_WIDTH_M <= 4.5 && LAUNCH_DEG >= 12 && LAUNCH_DEG <= 15);
  for (const p of ramps) {
    const { id } = p.jump;
    for (let r = -half; r <= half + 1e-9; r += 0.1) { const step = p.deck(0, r) - p.ground(0, r); assert.ok(step >= 0 && step <= 0.0201, id + ': a step of ' + step.toFixed(3)); }
    const line = p.ground(RAMP_LENGTH_M, 0) - p.ground(0, 0), rise = p.lipY - p.baseY - line;
    assert.ok(rise >= 1.3 && rise <= 1.8, id + ' rises ' + rise.toFixed(2));
    for (let s = 0; s < RAMP_LENGTH_M; s += 0.1) for (const r of [-half, -1, 0, 1, half]) {
      assert.ok(p.deck(s, r) - p.ground(s, r) >= 0.019, id + ': ground above the deck at ' + s.toFixed(1));
      const slope = (Math.atan((p.deck(s + 0.1, r) - p.deck(s, r)) / 0.1 - line / RAMP_LENGTH_M) * 180) / Math.PI;
      assert.ok(slope > -1.5 && slope < 15.5, id + ': ' + slope.toFixed(1) + ' degrees at ' + s.toFixed(1));
    }
    // The high edge is level, so that no car leaves it with a roll.
    near(p.deck(RAMP_LENGTH_M, -half), p.deck(RAMP_LENGTH_M, half), 1e-9, id);
  }
});

// ---- the running game

const content = checkContent({
  activities: readJson('activities'), map: readJson('map'), opening: readJson('opening'),
  missions: ['story', 'side'].flatMap((d) => (readJson(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: readJson(d + '/' + n) }))),
}, contentSpecs);
/** Open ground far from every ramp. */
const FAR: P2 = [-200, 60];
/** Everything is played through, so no mission starts by itself in the middle of a test. */
const PLAYED: SaveV1['missions'] = { opening: { state: 'done', step: 10, best: 300 }, ...Object.fromEntries([...content.activities, ...content.missions].map((m) => [m.id, { state: 'done' as const, step: 0, best: 1 }])) };
const saveWith = (progress: Record<string, number> = {}): SaveV1 => ({
  version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 750,
  player: { position: { x: FAR[0], y: world.terrainHeight(...FAR), z: FAR[1] }, yaw: 0, health: 100, money: 3000, credits: 0, warningPoints: 0 },
  missions: structuredClone(PLAYED), collectibles: [], unlockedRespawns: [], progress,
});

interface BenchOptions { readonly save?: SaveV1 | null; readonly storage?: Map<string, string>; readonly headless?: boolean; readonly audio?: SynthAudioContext; /** the other games of the street */ readonly others?: boolean }

/** The real Game with real saves, events, map and Rapier physics, with trunks and lamp posts to run into. */
async function setup(o: BenchOptions = {}) {
  const storage = o.storage ?? new Map<string, string>(), port = createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  if (o.save !== null) port.write(o.save ?? saveWith());
  const fail = (where: string, e: unknown): never => { throw new Error(where, { cause: e }); }, entities = createEntityStore(), events = createEventBus(fail), paid: { delta: number; reason: string }[] = [];
  events.on('money.changed', (e) => { paid.push({ delta: e.delta, reason: e.reason }); });
  const environment = createEnvironment(), sky = environment.port, sim = createEmptySim(), pursuit = { state: 'none', pursuers: 0, escape: 0 };
  sky.setClock(750);
  const s = {
    world, physics: null, sim: new Proxy(sim, { get: (q, k) => (k === 'pursuit' ? pursuit : Reflect.get(q, k, q)) }), materials: {}, entities, events, input: createInput().port, assets: { all: () => [], has: () => false },
    environment: sky, places: null, quality: createQuality('medium'), save: port, hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(), random: createRandom(42).stream,
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, fail).registry;
  const motion = createPhysics(s);
  await motion.init();
  const home = { x: FAR[0], y: world.terrainHeight(...FAR), z: FAR[1] }, me = entities.spawn(EntityKind.Player, { authority: 'physics', position: home, yaw: 0, health: 100 });
  s.physics.createCharacter(me, home, 0);
  const mod: AnamStuntJumpsModule = createAnamStuntJumps(s, { headless: o.headless ?? true, audioContext: o.audio ?? null });
  const others = !o.others ? [] : [
    createDynamicEvents(s, () => Promise.resolve(readJson('events/world_events'))), createKuActivities(s, () => Promise.resolve(checkKuCatalog(readJson('ku_activities')))), createCampusSports(s, { headless: true, audioContext: null }), createWorldInteractions(s, { headless: true, audioContext: null }),
    createNpcInteractions(s, { headless: true }), createCampusCodex(s, { headless: true }), createCampusJobs(s, { headless: true, audioContext: null }), createCampusShuttleTravel(s, { headless: true, audioContext: null }), createCampusQuiz(s, { headless: true }),
    createAnamDeliveryExpress(s, { headless: true, audioContext: null }), createAnamTaxiDispatch(s, { headless: true, audioContext: null }),
  ];
  const game = new Game(s, content), toasts: string[] = [], toast = game.voice.toast.bind(game.voice);
  game.voice.toast = (title, ...rest) => { toasts.push(title); toast(title, ...rest); };
  for (const m of [...others, mod]) await m.init();
  let tick = 0, seat: EntityId | null = null;
  s.hud.screen = 'playing';
  const solids = new Solids(s, new Grid(layout.trees), new Grid(layout.props.map((p, id) => ({ ...p, id, state: 'up' as const, since: 0, held: false }))));
  const step = (ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      const c = { tick: ++tick, dt: DT, timeS: tick * DT };
      if (seat !== null) { const p = entities.get(seat)!.position; solids.update(p.x, p.z); }
      game.script(c); motion.tick?.physics?.(c); motion.tick?.resolve?.(c); game.resolve(c); mod.tick!.resolve!(c); events.flush();
    }
  };
  const draw = (dt = DT): void => { const c = { tick, frameDt: dt, alpha: 1 }; mod.frame!.animate!(c); mod.frame!.ui!(c); };
  const sit = (archetype: string, x: number, z: number, yaw: number): EntityId => {
    if (seat !== null) { game.body.vacate(seat); s.physics.remove(seat); entities.despawn(seat); }
    const p = { x, y: world.ground(x, z)!.y + 0.05, z };
    seat = entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype, position: p, yaw, tags: new Set(['own']) });
    s.physics.createVehicle(seat, archetype, p, yaw);
    game.body.sit(seat);
    return seat;
  };
  const stored = (): SaveV1 => { const r = port.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; };
  step();
  // The other games get to know the running Game in their first ticks.
  for (let i = 0; i < 3; i++) for (const m of others) for (const phase of ['script', 'control', 'resolve'] as const) m.tick?.[phase]?.({ tick: ++tick, dt: DT, timeS: tick * DT });
  return {
    s, game, mod, storage, paid, toasts, pursuit, step, draw, sit, stored,
    own: () => paid.filter((p) => p.reason.startsWith('stuntjump:')).map((p) => p.delta),
    get seat() { return seat; },
    end(): void { solids.clear(); mod.dispose(); for (const m of others) m.dispose(); game.dispose(); motion.dispose(); },
  };
}
type Bench = Awaited<ReturnType<typeof setup>>;
async function withBench(o: BenchOptions, f: (b: Bench) => void | Promise<void>): Promise<void> { const b = await setup(o); try { await f(b); } finally { b.end(); } }

interface Ride {
  /** m/s that the car has at the start, and the speed the driver holds */ readonly push?: number; readonly hold?: number;
  /** metres before the ramp and beside its middle */ readonly from?: number; readonly beside?: number;
  readonly archetype?: string;
  /** Called after every tick of the flight. False ends the drive there. */ readonly inAir?: (tick: number) => boolean | void;
}
interface Drive { readonly entry: number; readonly takeoff: number; readonly receipt: StuntReceipt | null; readonly flew: boolean; /** level speed lost in one tick, at most: before the edge, and from the first touch on */ readonly snag: number; readonly bump: number; readonly roll: number; readonly up: number; readonly stopS: number }
/** Drives a car over a ramp with nothing but pedals and wheel, and brakes behind the landing. */
function drive(b: Bench, id: JumpId, { push = 0, hold = 99, from = RUN_UP_M, beside = 0, archetype = 'sedan', inAir }: Ride = {}): Drive {
  const p = ramps.find((q) => q.jump.id === id)!, old = b.mod.receipt, [x0, z0] = spot(p, -from, beside), seat = b.sit(archetype, x0, z0, p.yaw), e = b.s.entities.get(seat)!, car = b.s.physics.vehicle(seat)!;
  b.step();
  if (push > 0) b.s.physics.impulse(seat, { x: p.dx * ARCHETYPES[archetype as 'sedan'].massKg * push, y: 0, z: p.dz * ARCHETYPES[archetype as 'sedan'].massKg * push });
  b.step(2);
  let entry = 0, takeoff = 0, flew = false, snag = 0, bump = 0, roll = 0, up = 0, air = 0, last = Math.hypot(e.velocity.x, e.velocity.z), landed = false, stopS = 0, receipt: StuntReceipt | null = null;
  for (let n = 0; n < 14 * 60; n++) {
    const [s, r] = along(p, e.position.x, e.position.z), v = Math.hypot(e.velocity.x, e.velocity.z), off = Math.atan2(Math.sin(p.yaw - e.yaw), Math.cos(p.yaw - e.yaw)), flying = b.mod.flight !== null && !b.mod.flight.landed;
    if (s < 0) entry = v;
    if (flying) flew = true;
    landed ||= flew && !flying;
    car.setInput({ throttle: !landed && v < hold ? 1 : 0, brake: landed && b.mod.flight === null ? 1 : 0, steer: flying ? 0 : Math.max(-1, Math.min(1, -off * 2.5 - (r - beside) * 0.12)), handbrake: false });
    b.step();
    const now = Math.hypot(e.velocity.x, e.velocity.z), lost = last - now;
    if (!flew && s > -3) snag = Math.max(snag, lost);
    if (flew && b.mod.flight?.landed !== false && !landed) bump = Math.max(bump, lost);
    last = now;
    // On a long way to a stop the result has left the screen before the car stands.
    if (b.mod.receipt !== old) receipt ??= b.mod.receipt;
    if (b.mod.flight && takeoff === 0) takeoff = b.mod.flight.speed;
    if (flew) roll = Math.max(roll, Math.abs(e.roll));
    up = Math.max(up, e.position.y - p.baseY);
    if (b.mod.flight && !b.mod.flight.landed && inAir?.(air++) === false) { if (b.mod.receipt !== old) receipt ??= b.mod.receipt; break; }
    stopS = along(p, e.position.x, e.position.z)[0];
    if (landed && b.mod.flight === null && now < 0.6) break;
    if (!flew && s > RAMP_LENGTH_M + 12) break;
  }
  return { entry, takeoff, receipt, flew, snag, bump, roll, up, stopS };
}

test('real driving: a sedan that starts 36 m before the ramp clears all eight, and the last one brings the title', async (t) => {
  const seen: string[] = [];
  await withBench({}, (b) => {
    let mask = 0;
    STUNT_JUMPS.forEach((jump, i) => {
      const r = drive(b, jump.id), q = r.receipt!, what = jump.id + ': ';
      assert.ok(r.flew && q, what + 'no jump');
      t.diagnostic([jump.id, 'at ' + jump.x + ', ' + jump.z, 'entry ' + (r.entry * 3.6).toFixed(0) + ' km/h', 'take-off ' + (r.takeoff * 3.6).toFixed(1) + ' km/h (' + r.takeoff.toFixed(1) + ' m/s)', metresText(q.dm) + ' of ' + jump.goalM + ' m', q.airS.toFixed(2) + ' s', 'roll ' + r.roll.toFixed(2), 'stops ' + (r.stopS - RAMP_LENGTH_M).toFixed(0) + ' m behind the ramp'].join(' | '));
      assert.deepEqual([q.jump.id, q.success, q.failure, q.first, q.paid], [jump.id, true, null, true, FIRST_WON], what + q.failure + ' after ' + q.dm);
      assert.ok(q.dm >= goalDm(jump) + 5, what + 'only just: ' + q.dm);
      assert.ok(q.airS >= 0.7 && q.airS <= 1.5, what + q.airS + ' s');
      assert.ok(r.snag < 0.6, what + 'the front edge or the deck takes ' + r.snag.toFixed(2) + ' m/s');
      assert.ok(r.bump < GROUND_CRASH * 0.6, what + 'the landing takes ' + r.bump.toFixed(2) + ' m/s');
      assert.ok(r.roll < 0.45, what + 'rolls by ' + r.roll.toFixed(2));
      assert.ok(q.dm / 10 < LANDING_M && r.stopS - RAMP_LENGTH_M < LANDING_M + 10, what + 'stops ' + r.stopS.toFixed(0) + ' m after the front edge');
      mask |= 1 << i;
      const { progress } = b.stored();
      assert.deepEqual([progress[MASK_KEY], progress[recordKey(jump.id)], q.cleared, q.crowned, q.bonus], [mask, q.dm, i + 1, i === 7, i === 7 ? COMPLETE_WON : 0]);
      seen.push(jump.id);
    });
    assert.deepEqual(b.own(), [...Array(8).fill(FIRST_WON), COMPLETE_WON]);
    assert.equal(b.toasts.filter((q) => q === COMPLETE_TITLE).length, 1);
    const { cleared, title, fame } = b.mod.api.snapshot();
    assert.deepEqual([cleared, title, fame], [8, COMPLETE_TITLE, 100]);
  });
  assert.equal(seen.length, 8);
});

test('real driving: off the middle and up to 85 km/h every ramp still brings the car down on its wheels', async (t) => {
  await withBench({}, (b) => {
    for (const { id } of STUNT_JUMPS) for (const ride of [{ beside: 0.7 }, { beside: -0.7 }, { push: 18 }, { push: 24 }] as const) {
      const r = drive(b, id, ride), what = id + ' ' + JSON.stringify(ride) + ': ';
      assert.ok(r.receipt?.success, what + r.receipt?.failure + ' at ' + r.receipt?.dm);
      assert.ok(r.snag < 1 && r.roll < 0.6, what + r.snag.toFixed(2) + ' m/s and ' + r.roll.toFixed(2));
      if ('push' in ride && ride.push === 24) t.diagnostic(id + ' at ' + (r.takeoff * 3.6).toFixed(0) + ' km/h: ' + metresText(r.receipt!.dm) + ', ' + r.receipt!.airS.toFixed(2) + ' s');
    }
  });
});

test('real driving: other cars, a bus and a motorcycle can jump as well', async (t) => {
  await withBench({}, (b) => {
    for (const archetype of ['taxi', 'hatchback', 'suv', 'van', 'scooter', 'bus']) {
      const r = drive(b, 'jongam_road', { archetype, push: 8 });
      t.diagnostic(archetype + ': ' + (r.receipt ? metresText(r.receipt.dm) + ' ' + (r.receipt.failure ?? 'success') : 'no jump'));
      assert.ok(r.receipt, archetype + ' does not jump');
    }
  });
});

test('failures: too slow falls short of the goal on every ramp and brings neither pay nor a bit, but keeps the distance', async () => {
  await withBench({}, (b) => {
    for (const jump of STUNT_JUMPS) {
      const { receipt } = drive(b, jump.id, { hold: 12 });
      assert.deepEqual([receipt?.success, receipt?.failure, receipt?.paid, receipt?.first], [false, 'short', 0, false], jump.id);
      assert.ok(receipt!.dm > 40 && receipt!.dm < goalDm(jump), jump.id + ': ' + receipt!.dm);
      assert.equal(b.stored().progress[recordKey(jump.id)], receipt!.dm);
    }
    assert.equal(b.stored().progress[MASK_KEY], undefined);
    assert.deepEqual(b.own(), []);
    const crawl = drive(b, 'main_gate', { hold: 3 });
    assert.deepEqual([crawl.flew, crawl.receipt], [false, null], 'rolling off the edge is no jump');
  });
});

test('failures: getting out, a fall, a crash in the air, a roll, a thrown rider and a car that is put elsewhere', async () => {
  await withBench({}, (b) => {
    const { s } = b, id = s.entities.playerId;
    const cases: Record<string, readonly [JumpId, () => boolean | void]> = {
      onfoot: ['main_gate', () => { b.game.body.vacate(b.seat!); b.step(); return false; }],
      downed: ['science_north', () => { s.entities.mutate(id, 'physics', (e) => { e.downedS = 5; }); b.step(); s.entities.mutate(id, 'physics', (e) => { e.downedS = 0; }); return false; }],
      moved: ['green_field', () => { s.physics.vehicle(b.seat!)!.teleport({ x: FAR[0], y: world.terrainHeight(...FAR) + 1, z: FAR[1] }, 0); b.step(); return false; }],
      thrown: ['aegineung', () => { (s.physics.vehicle(b.seat!) as unknown as { thrown: object | null }).thrown = { tick: 1, impact: 9, velocity: { x: 0, y: 0, z: 0 } }; b.mod.tick!.resolve!({ tick: 0, dt: DT, timeS: 0 }); return false; }],
    };
    for (const [why, [jump, act]] of Object.entries(cases)) {
      const { receipt } = drive(b, jump, { inAir: (n) => (n === 15 ? act() : undefined) });
      assert.deepEqual([receipt?.jump.id, receipt?.success, receipt?.failure, receipt?.paid], [jump, false, why, 0], why);
      assert.equal(b.mod.flight, null);
    }
    // A real wall across the landing.
    const p = ramps.find((q) => q.jump.id === 'jongam_road')!, [x, z] = spot(p, RAMP_LENGTH_M + 9);
    s.physics.addStatic('wall', { shape: 'box', half: { x: 4, y: 3, z: 0.4 } }, { x, y: world.terrainHeight(x, z) + 3, z }, p.yaw, 'stone');
    const wall = drive(b, 'jongam_road').receipt!;
    s.physics.removeOwner('wall');
    assert.deepEqual([wall.success, wall.failure], [false, 'crash']);
    // A blow from the side that turns the car over.
    const roof = drive(b, 'gosanja_stream', { inAir: (n) => { if (n !== 3) return; const e = s.entities.get(b.seat!)!, side = ramps[6]!; s.physics.impulse(b.seat!, { x: 0, y: 5200, z: 0 }, { x: e.position.x - side.dz * 1.2, y: e.position.y + 0.5, z: e.position.z + side.dx * 1.2 }); } }).receipt!;
    assert.deepEqual([roof.success, roof.failure], [false, 'flipped']);
    for (const { id: q } of STUNT_JUMPS) assert.equal(b.game.g.progress[recordKey(q)], undefined, 'a failed landing leaves no record');
    assert.equal(b.game.g.progress[MASK_KEY], undefined);
    assert.deepEqual(b.own(), []);
  });
});

test('failures: the way back over the high edge, a car that is dropped onto the ramp and a hop on the spot count for nothing', async () => {
  await withBench({}, (b) => {
    const p = ramps[7]!, [x, z] = spot(p, RAMP_LENGTH_M - 1), seat = b.sit('sedan', x, z, p.yaw), car = b.s.physics.vehicle(seat)!;
    car.teleport({ x, y: p.lipY + 1.4, z }, p.yaw + Math.PI);
    b.step(120);
    assert.deepEqual([b.mod.flight, b.mod.receipt], [null, null]);
    // A car that stands on the deck and is thrown straight up.
    car.teleport({ x, y: p.lipY + 0.05, z }, p.yaw);
    b.step(20);
    b.s.physics.impulse(seat, { x: p.dx * 1500, y: 1500 * 5, z: p.dz * 1500 });
    let air = 0;
    for (let i = 0; i < 60; i++) { b.step(); if (car.feel.state === 'air') air++; assert.equal(b.mod.flight, null, 'a hop on the spot is no jump'); }
    assert.ok(air > 10, 'it was in the air for ' + air + ' ticks');
  });
});

test('guards: menus, layers, missions, chases and other games end a flight without a result and hold up a start', async () => {
  await withBench({ others: true }, (b) => {
    const { s, game } = b;
    const own = (o: object, key: string, value: unknown): [() => void, () => void] => {
      const was = Object.getOwnPropertyDescriptor(o, key);
      return [() => { Object.defineProperty(o, key, { get: () => value, configurable: true }); }, () => { if (was) Object.defineProperty(o, key, was); else delete (o as Record<string, unknown>)[key]; }];
    };
    const screen = (v: 'paused' | 'map' | 'phone' | 'result'): [() => void, () => void] => [() => { s.hud.screen = v; }, () => { s.hud.screen = 'playing'; }];
    const cases: Record<string, readonly [why: string, on: () => void, off: () => void]> = {
      paused: ['menu', ...screen('paused')], map: ['menu', ...screen('map')], phone: ['menu', ...screen('phone')], result: ['menu', ...screen('result')],
      mission: ['mission', ...own(game.missions, 'running', 'race')], opening: ['mission', ...own(game.opening, 'running', true)], clock: ['mission', () => { s.hud.timer = { label: '', remainingS: 9, warnBelowS: 3 }; }, () => { s.hud.timer = null; }],
      warning: ['pursuit', ...own(game.warning, 'level', 1)], chase: ['pursuit', () => { b.pursuit.state = 'chasing'; }, () => { b.pursuit.state = 'none'; }],
      ku: ['event', ...own(kuManagerOf(s)!, 'active', {})], sports: ['event', ...own(campusSportsOf(s)!, 'active', 'hoops')], talk: ['event', ...own(npcInteractionsOf(s)!.talk, 'activeSession', {})], job: ['event', ...own(campusJobsOf(s)!.jobs, 'routine', { kind: 'none' })],
      shuttle: ['event', ...own(campusShuttleOf(s)!, 'phase', { kind: 'map' })], bench: ['event', ...own(worldInteractionsOf(s)!.seats, 'sitting', true)], delivery: ['event', ...own(anamDeliveryOf(s)!.delivery, 'active', {})], taxi: ['event', ...own(anamTaxiOf(s)!.taxi, 'active', {})],
      codex: ['layer', ...own(campusCodexOf(s)!.api, 'isOpen', true)], quiz: ['layer', ...own(campusQuizOf(s)!.quiz, 'round', {})],
    };
    const only = (): void => { b.mod.tick!.resolve!({ tick: 0, dt: DT, timeS: 0 }); };
    for (const [name, [why, on, off]] of Object.entries(cases)) {
      const { receipt } = drive(b, 'jongam_road', { inAir: (n) => { if (n !== 5) return; on(); assert.equal(b.mod.blocked(), why, name); only(); off(); return false; } });
      assert.deepEqual([receipt, b.mod.flight, b.mod.lastCancel], [null, null, why], name);
    }
    // Nothing starts while an event of the street has the attention, but one that begins by itself does not cost a flight.
    const [on, off] = own(directorOf(s)!, 'current', {});
    assert.equal(drive(b, 'jongam_road', { inAir: (n) => { if (n === 5) on(); } }).receipt?.success, true);
    b.step(60);
    assert.equal(b.mod.blocked(), 'event');
    assert.equal(drive(b, 'jongam_road').flew, false);
    off();
  });
});

// ---- pay and save

test('pay: the first success, then only for a clearly longer jump, and never for a shorter one', async () => {
  await withBench({}, (b) => {
    const id = 'gosanja_stream', first = drive(b, id).receipt!, same = drive(b, id).receipt!, far = drive(b, id, { push: 18 }).receipt!, short = drive(b, id, { hold: 12 }).receipt!;
    assert.deepEqual([first, same, far, short].map((r) => [r.success, r.first, r.paid, r.fame]), [[true, true, FIRST_WON, FIRST_FAME], [true, false, 0, 0], [true, false, RECORD_WON, 0], [false, false, 0, 0]]);
    assert.ok(far.newBest && far.dm > first.dm + RECORD_STEP_DM && !short.newBest);
    assert.deepEqual([short.best, b.stored().progress[recordKey(id)], b.stored().progress[MASK_KEY]], [far.dm, far.dm, 1 << 6]);
    assert.deepEqual(b.own(), [FIRST_WON, RECORD_WON]);
    const others = b.paid.filter((q) => !q.reason.startsWith('stuntjump:')).reduce((n, q) => n + q.delta, 0);
    assert.equal(b.game.g.money, 3000 + FIRST_WON + RECORD_WON + others);
    assert.ok(b.stored().player.money >= 3000 + FIRST_WON + RECORD_WON, 'saved together');
    b.step(Math.ceil(RESULT_S / DT) + 1);
    assert.equal(b.mod.receipt, null, 'the result goes away');
  });
});

test('ledger: only whole and possible distances, and a record step below half a metre pays nothing', async () => {
  await withBench({}, (b) => {
    const ledger = new StuntLedger(b.s), jump = jumpOf('green_field'), goal = goalDm(jump);
    assert.equal(ledger.record(jump, goal, 1, null), null, 'no game yet');
    ledger.attach(b.game);
    for (const bad of [NaN, -1, 1.5, MAX_DM + 1, Infinity]) assert.equal(ledger.record(jump, bad, 1, null), null, String(bad));
    assert.equal(ledger.record(jump, goal - 1, 1, null)!.failure, 'short', 'one decimetre before the goal');
    assert.deepEqual([ledger.record(jump, goal, 1, null)!.paid, ledger.record(jump, goal + RECORD_STEP_DM - 1, 1, null)!.paid, ledger.record(jump, goal + 2 * RECORD_STEP_DM - 1, 1, null)!.paid], [FIRST_WON, 0, RECORD_WON]);
    const crash = ledger.record(jump, 900, 3, 'crash')!;
    assert.deepEqual([crash.success, crash.newBest, crash.best], [false, false, goal + 2 * RECORD_STEP_DM - 1]);
  });
});

test('save: records, mask and title come back after loading, and nothing is paid twice', async () => {
  const storage = new Map<string, string>(), crowned = (b: Bench): number => b.toasts.filter((q) => q === COMPLETE_TITLE).length;
  const seven = Object.fromEntries([...STUNT_JUMPS.slice(0, 7).map((q) => [recordKey(q.id), goalDm(q) + 3]), [MASK_KEY, 127]]) as Record<string, number>;
  await withBench({ storage, save: saveWith(seven) }, (b) => {
    assert.deepEqual([b.mod.api.snapshot().cleared, b.mod.api.snapshot().title], [7, null]);
    const { receipt } = drive(b, 'jongam_road');
    assert.deepEqual([receipt!.crowned, receipt!.paid, receipt!.bonus, receipt!.fame, crowned(b)], [true, FIRST_WON, COMPLETE_WON, FIRST_FAME + COMPLETE_FAME, 1]);
  });
  await withBench({ storage, save: null }, (b) => {
    assert.equal(load(b.s.save).status, 'loaded');
    const { jumps, title, cleared } = b.mod.api.snapshot();
    assert.deepEqual([title, cleared, jumps.every((q) => q.cleared), jumps[0]!.bestM], [COMPLETE_TITLE, 8, true, (goalDm(STUNT_JUMPS[0]!) + 3) / 10]);
    assert.ok(b.game.g.money >= 3000 + FIRST_WON + COMPLETE_WON, 'the money came back as well');
    drive(b, 'jongam_road');
    assert.deepEqual([b.own(), crowned(b)], [[], 0]);
    b.s.hud.screen = 'title';
    b.mod.reset!(1);
    assert.equal(b.mod.api.snapshot().cleared, 8, 'behind the title the stored records are shown');
  });
});

test('save: a broken or edited record is read safely', async () => {
  for (const bad of [undefined, NaN, Infinity, -5, 0, 0.4, '900', null, {}]) { assert.equal(recordOf(bad), 0, String(bad)); assert.equal(maskOf(bad), 0, String(bad)); }
  assert.deepEqual([recordOf(163.9), recordOf(9e12), maskOf(255), maskOf(256), maskOf(3.5)], [163, MAX_DM, 255, 0, 0]);
  await withBench({ save: saveWith({ 'stuntjump.main_gate': 9e9, 'stuntjump.mask': 999, 'stuntjump.unknown': 7 }) }, (b) => {
    assert.deepEqual([b.mod.api.snapshot().jumps[0]!.bestM, b.mod.api.snapshot().cleared], [MAX_DM / 10, 0]);
    const { receipt } = drive(b, 'main_gate');
    assert.deepEqual([receipt!.success, receipt!.first, receipt!.newBest, b.stored().progress[MASK_KEY]], [true, true, false, 1]);
  });
});

// ---- the model and the collider

const look = (b: Bench, x: number, z: number): void => { b.s.camera.position.set(x, 900, z); b.draw(); };

test('collider: Rapier finds the deck where the model draws it, solid below, and gone after dispose', async () => {
  await withBench({}, (b) => {
    const down = { x: 0, y: -1, z: 0 }, hit = (x: number, z: number, y: number) => b.s.physics.raycast({ x, y, z }, down, 12);
    for (const p of ramps) for (let s = 0.05; s < RAMP_LENGTH_M - 0.1; s += 0.35) for (const r of [-1.9, -0.7, 0.03, 0.9, 1.9]) {
      const [x, z] = spot(p, s, r), y = hit(x, z, p.lipY + 3)!.point.y;
      near(y, p.deck(s, r), 0.012, p.jump.id + ' at ' + s.toFixed(2) + ', ' + r);
    }
    for (const p of ramps) {
      const { indices, vertices } = colliderOf(p), n = vertices.length / 3;
      assert.ok(vertices.every(Number.isFinite) && indices.every((i) => i < n) && indices.length % 3 === 0 && indices.length / 3 < 700, p.jump.id);
      const [x, z] = spot(p, RAMP_LENGTH_M + 3), back = b.s.physics.raycast({ x, y: p.baseY + 0.6, z }, { x: -p.dx, y: 0, z: -p.dz }, 6)!;
      near(back.distance, 3, 0.05, p.jump.id + ': the high end is closed');
    }
    const p = ramps[0]!, [x, z] = spot(p, 6);
    b.mod.dispose();
    near(hit(x, z, p.lipY + 3)!.point.y, p.ground(6, 0), 0.05, 'only the ground is left');
  });
});

test('drawing: one draw call for a ramp and three at most anywhere, four vertex buffers, no light and no cast shadow', async () => {
  await withBench({}, (b) => {
    const v = b.mod.visuals!, meshes = v.root.children as Mesh[];
    assert.deepEqual([v.root.name, ...v.root.position.toArray(), v.root.parent === b.s.scene, meshes.length], ['anam_stunt_jumps', 0, 0, 0, true, 8]);
    let lights = 0, most = 0;
    v.root.traverse((o) => { if (o instanceof Light) lights++; });
    assert.equal(lights, 0);
    for (const m of meshes) {
      assert.deepEqual([m.castShadow, m.receiveShadow, m.frustumCulled, m.material === v.material], [false, true, true, true]);
      const names = Object.keys(m.geometry.attributes);
      assert.deepEqual(names, ['position', 'normal', 'color', 'aGlow']);
      for (const n of names) { assert.doesNotMatch(n, /^(array|bool|break|case|const|continue|default|discard|else|enable|f16|f32|fn|for|i32|if|let|loop|mat\w*|override|private|ptr|return|sampler|struct|switch|target|texture\w*|true|false|u32|uniform|var|vec\w*|while|active|filter|final|from|meta|mod|new|of|ref|self|set|smooth|type|use|with)$/); assert.ok([...m.geometry.getAttribute(n).array].every(Number.isFinite), n); }
      const count = m.geometry.getAttribute('position').count / 3;
      assert.ok(count > 500 && count < 4500, count + ' triangles');
    }
    for (let x = -1100; x < 300; x += 25) for (let z = -750; z < 960; z += 25) { look(b, x, z); most = Math.max(most, v.drawCalls); }
    assert.ok(most >= 1 && most <= MAX_DRAW_CALLS, most + ' draw calls');
    for (const f of readdirSync(ROOT + 'src/gameplay/anam_stunt_jumps')) assert.doesNotMatch(source('src/gameplay/anam_stunt_jumps/' + f), /PointLight|SpotLight|Math\.random|Date\.now|!important|fetch\(|new Audio\(|castShadow = true/, f);
  });
});

test('drawing: the model stays with its collider, carries crimson, amber and wood, and glows only at night', async () => {
  for (const p of ramps) {
    const g = buildRamp(p), at = g.getAttribute('position'), glow = g.getAttribute('aGlow'), n = g.getAttribute('normal');
    let lit = 0, up = 0;
    for (let i = 0; i < at.count; i++) {
      const s = at.getX(i) * p.dx + at.getZ(i) * p.dz, r = at.getZ(i) * p.dx - at.getX(i) * p.dz;
      assert.ok(s > -0.1 && s < RAMP_LENGTH_M + 0.1 && Math.abs(r) < wide + 0.06, p.jump.id + ': a part at ' + s.toFixed(2) + ', ' + r.toFixed(2));
      if (glow.getX(i) > 0) { lit++; assert.ok(glow.getX(i) > glow.getY(i) && glow.getY(i) >= 0, 'warm light'); }
      if (Math.abs(r) < half - 0.05 && s > 0.1 && s < RAMP_LENGTH_M - 0.1 && n.getY(i) > 0.9) { up++; near(at.getY(i) + p.baseY, p.deck(s, r), 0.003, p.jump.id + ' deck'); }
    }
    assert.ok(lit > 300 && up > 600, lit + ' and ' + up);
  }
  assert.equal(CRIMSON, 0x8b0029);
  assert.deepEqual([glowAt(0), glowAt(0.05), glowAt(1), glowAt(NaN)], [0, 0, GLOW_FULL, 0]);
  assert.ok(glowAt(0.3) > 0 && glowAt(0.3) < glowAt(0.5));
  await withBench({}, (b) => {
    const v = b.mod.visuals!, was = b.s.environment;
    for (const [night, want] of [[0, 0], [1, GLOW_FULL], [0, 0]] as const) {
      Object.defineProperty(was, 'night', { get: () => night, configurable: true });
      look(b, 0, 0);
      assert.equal(v.glow, want);
    }
  });
});

test('drawing: ramps disappear 150 m away on the ground plane, a tick and a frame make no objects, and dispose may come twice', async () => {
  await withBench({}, async (b) => {
    const v = b.mod.visuals!, q = STUNT_JUMPS[7]!, objects = b.s.scene.children.length;
    assert.equal(CULL_DISTANCE_M, 150);
    for (const [d, n] of [[0, 1], [149.9, 1], [150.1, 0], [-149.9, 1], [-151, 0]] as const) { look(b, q.x, q.z + d); assert.deepEqual([v.drawCalls, v.meshes[7]!.visible], [n, n === 1], String(d)); }
    look(b, NaN, 0);
    assert.equal(v.drawCalls, 0);
    const frame = { tick: 0, frameDt: DT, alpha: 1 }, tick = { tick: 0, dt: DT, timeS: 0 };
    const grown = (f: () => void): number => {
      for (let i = 0; i < 20_000; i++) f();
      // The garbage collector may clear up in the middle of a stretch and hide what it cost, so the middle one of nine counts.
      return [...Array(9).keys()].map(() => { const heap = process.memoryUsage().heapUsed; for (let i = 0; i < 20_000; i++) f(); return process.memoryUsage().heapUsed - heap; }).sort((x, y) => x - y)[4]!;
    };
    b.s.camera.position.set(q.x, 20, q.z);
    // One object of 16 bytes every time would be 320 000 bytes.
    const frames = grown(() => { b.mod.frame!.animate!(frame); b.mod.frame!.ui!(frame); }), p = ramps[7]!;
    assert.ok(frames < 100_000, 'a frame makes objects: ' + frames);
    b.sit('sedan', ...spot(p, -10), p.yaw);
    b.step(30);
    const ticks = grown(() => { b.mod.tick!.resolve!(tick); });
    assert.ok(ticks < 100_000, 'a tick between two jumps makes objects: ' + ticks);
    let freed = 0;
    for (const m of v.meshes) m.geometry.addEventListener('dispose', () => { freed++; });
    v.material.addEventListener('dispose', () => { freed++; });
    b.mod.dispose();
    b.mod.dispose();
    v.dispose();
    v.update(q);
    assert.deepEqual([freed, v.drawCalls, b.s.scene.children.length, b.mod.flight, b.mod.visuals], [9, 0, objects - 1, null, null]);
    assert.equal(drive(b, 'jongam_road').receipt, null, 'a stopped module measures nothing');
    await b.mod.init();
    await b.mod.init();
    assert.equal(b.s.scene.children.filter((o) => o.name === 'anam_stunt_jumps').length, 1);
    assert.equal(drive(b, 'jongam_road').receipt?.success, true, 'it can start again');
    assert.equal(createModule(b.s).name, 'anam_stunt_jumps');
  });
});

// ---- sound

function fakeAudio(time = 2) {
  const log = { starts: 0, peak: 0, bad: [] as string[], closed: 0, sweeps: [] as [number, number][] };
  const check = (op: string, v: number, t: number): void => { if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0 || (op === 'exp' && v <= 0)) log.bad.push([op, v, t].join(' ')); };
  const param = (level = false) => { let from = 0; return { setValueAtTime(v: number, t: number) { check('set', v, t); from = v; }, exponentialRampToValueAtTime(v: number, t: number) { check('exp', v, t); if (level) log.peak = Math.max(log.peak, v); else log.sweeps.push([from, v]); } }; };
  const ctx = {
    currentTime: time, sampleRate: 48000, state: 'running', destination: {}, async resume() {}, async close() { log.closed++; },
    createOscillator: () => ({ type: 'sine', frequency: param(), connect() {}, start(t: number) { check('start', 0, t); log.starts++; }, stop(t: number) { check('stop', 0, t); } }), createGain: () => ({ gain: param(true), connect() {} }),
  };
  return { ctx: ctx as unknown as SynthAudioContext, log };
}
const all = (a: StuntSynth): void => { a.takeoff(); a.success(false); a.success(true); a.fail(); };

test('sound: a rising take-off, a fanfare and a falling thud at the volume of the player, with no number that Web Audio refuses', async () => {
  const was = { ...settings.now };
  try {
    settings.set('master', 1); settings.set('effects', 1);
    const heard = (f: (a: StuntSynth) => void): [number, number][] => { const a = fakeAudio(); f(new StuntSynth(a.ctx)); assert.deepEqual(a.log.bad, []); return a.log.sweeps; };
    assert.ok(heard((a) => { a.takeoff(); }).every(([from, to]) => to > from * 2), 'the take-off rises');
    assert.ok(heard((a) => { a.fail(); }).every(([from, to]) => to < from && from < 200), 'the thud is low and falls');
    assert.ok(heard((a) => { a.success(true); }).length > heard((a) => { a.success(false); }).length, 'the first success gets more');
    const loud = fakeAudio(); all(new StuntSynth(loud.ctx));
    settings.set('master', 0.5); const soft = fakeAudio(); all(new StuntSynth(soft.ctx)); near(soft.log.peak, loud.log.peak / 2, 1e-6, 'half as loud');
    settings.set('master', 1); settings.set('effects', 0); const mute = fakeAudio(); all(new StuntSynth(mute.ctx)); assert.equal(mute.log.starts, 0);
    settings.set('effects', 1);
    for (const t of [NaN, Infinity, -3]) { const odd = fakeAudio(t); all(new StuntSynth(odd.ctx)); assert.deepEqual(odd.log.bad, [], String(t)); }
    const { ctx, log } = fakeAudio();
    await withBench({ audio: ctx }, (b) => {
      drive(b, 'jongam_road', { inAir: (n) => { if (n === 1) assert.equal(log.starts, 2, 'take-off'); } });
      assert.equal(log.starts, 2 + 8, 'fanfare');
      drive(b, 'jongam_road', { hold: 12 });
      assert.equal(log.starts, 10 + 2 + 2, 'thud');
    });
  } finally { for (const k of ['master', 'effects'] as const) settings.set(k, was[k]); }
  for (const none of [new StuntSynth(), new StuntSynth(null)]) { all(none); none.dispose(); none.dispose(); all(none); }
  const { ctx, log } = fakeAudio(), a = new StuntSynth(ctx); a.dispose(); all(a); assert.deepEqual([log.closed, log.starts], [0, 0], 'a context of others stays open');
});

// ---- the card

test('style: every rule starts at :where(.asj-root), in crimson #8b0029, ivory #f7f4ee and ink #1a1715', () => {
  const selectors = [...ANAM_STUNT_JUMPS_CSS.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(',')).map((q) => q.trim());
  assert.ok(selectors.length > 15);
  for (const q of selectors) assert.ok(q.startsWith(':where(.asj-root)'), q);
  for (const c of ['#8b0029', '#f7f4ee', '#1a1715', 'pointer-events: none']) assert.ok(ANAM_STUNT_JUMPS_CSS.includes(c), c);
  for (const q of ['.verdict', '.pa-dock', '.adz-card', '.atd-card', '.ast-card', '.ade-card']) assert.ok(NEIGHBOURS.split(',').includes(q), q);
  assert.deepEqual([tenthsText(0), tenthsText(163), tenthsText(-4), tenthsText(9e9), tenthsText(NaN), metresText(97)], ['0.0', '16.3', '0.0', '150.0', '0.0', '9.7m']);
});

/** As much of a page as the card uses. */
class FakeElement {
  readonly children: (FakeElement | string)[] = []; readonly dataset: Record<string, string> = {}; readonly attributes: Record<string, string> = {}; readonly style: Record<string, string> = {}; readonly tag: string;
  parent: FakeElement | null = null; hidden = false; writes = 0;
  constructor(tag: string) { this.tag = tag; }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  append(...list: (FakeElement | string)[]): void { for (const c of list) { if (c instanceof FakeElement) { c.remove(); c.parent = this; } this.children.push(c); } }
  remove(): void { const l = this.parent?.children; if (l) l.splice(l.indexOf(this), 1); this.parent = null; }
  getBoundingClientRect() { const left = parseFloat(this.style.left ?? '0'), top = parseFloat(this.style.top ?? '0'); return { left, top, right: left + 375, bottom: top + 112, width: 375, height: 112 }; }
  get text(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.text)).join(''); }
  set textContent(v: string) { this.writes++; this.children.splice(0, this.children.length, v); }
  all(cls: string): FakeElement[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...((c.attributes.class ?? '').split(' ').includes(cls) ? [c] : []), ...c.all(cls)])); }
}
const touches = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test('page: live distance, air time and goal, then the result for six seconds, never over a menu or a photo, and nothing left', async () => {
  // The Game paints its street signs on canvases while it starts, so it starts before there is a page.
  await withBench({}, async (b) => {
    const names = ['document', 'window', 'getComputedStyle', 'innerWidth', 'innerHeight'] as const, had = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n)), head = new FakeElement('head'), host = new FakeElement('div');
    const state = { layer: false, others: [] as object[] }, win: { __anamStuntJumps?: { snapshot(): { cleared: number } } } = {};
    const page = { head, body: host, createElement: (t: string) => new FakeElement(t), createElementNS: (_: string, t: string) => new FakeElement(t), getElementById: () => host, querySelector: () => (state.layer ? host : null), querySelectorAll: () => state.others };
    const values: unknown[] = [page, win, () => ({ visibility: 'visible', opacity: '1' }), 1280, 720], text = (cls: string): string => host.all(cls).map((e) => e.text).join('|');
    b.mod.dispose();
    names.forEach((n, i) => { Object.defineProperty(globalThis, n, { value: values[i], configurable: true, writable: true }); });
    const mod = createAnamStuntJumps(b.s, { audioContext: null }), ui = (dt = DT): void => { mod.frame!.ui!({ tick: 0, frameDt: dt, alpha: 1 }); }, jump = jumpOf('jongam_road');
    // The bench drives the module of the page in place of its own.
    b.mod.tick!.resolve = (c) => { mod.tick!.resolve!(c); };
    const ride = (o: Ride = {}): void => {
      const p = ramps[7]!, seat = b.sit('sedan', ...spot(p, -RUN_UP_M), p.yaw), car = b.s.physics.vehicle(seat)!;
      let air = 0;
      for (let n = 0; n < 600 && (n < 60 || mod.receipt === null) && mod.lastCancel === null; n++) {
        car.setInput({ throttle: Math.abs(car.speed) < (o.hold ?? 99) ? 1 : 0, brake: 0, steer: 0, handbrake: false });
        b.step();
        ui();
        if (mod.flight && !mod.flight.landed && o.inAir?.(air++) === false) return;
      }
    };
    try {
      await mod.init();
      b.step(); ui();
      assert.equal(host.children.length, 0, 'nothing before the first jump');
      ride({ inAir: (n) => {
        const f = mod.flight!;
        assert.equal(text('asj-far'), metresText(decimetres(f.distance)));
        assert.equal(text('asj-air'), '체공 ' + tenthsText(decimetres(f.airS)) + 's');
        if (n !== 20) return;
        assert.deepEqual([text('asj-head'), text('asj-line')], [jump.name + '스턴트 점프', '목표 13.5m']);
        const card = host.all('asj-card')[0]!, far = host.all('asj-far')[0]!.children[0] as FakeElement, { writes } = far;
        const { style } = host.all('asj-bar')[0]!.children[0] as FakeElement, now = style.transform!;
        let sets = 0;
        Object.defineProperty(style, 'transform', { get: () => now, set: () => { sets++; }, configurable: true });
        ui(); assert.deepEqual([far.writes, sets], [writes, 0], 'an unchanged frame leaves the page alone');
        Object.defineProperty(style, 'transform', { value: now, writable: true, configurable: true });
        near(Number(/scaleX\((.+)\)/.exec((host.all('asj-bar')[0]!.children[0] as FakeElement).style.transform!)![1]), f.distance / jump.goalM, 0.02, 'progress');
        state.others = [{ getBoundingClientRect: () => ({ left: 409, top: 20, right: 871, bottom: 123, width: 462, height: 103 }) }]; ui(0.25);
        assert.equal(touches(card.getBoundingClientRect(), { left: 409, top: 20, right: 871, bottom: 123 }), false, 'it makes room');
        state.others = [{ getBoundingClientRect: () => ({ left: 0, top: 0, right: 1280, bottom: 720, width: 1280, height: 720 }) }]; ui(0.25);
        assert.equal(card.style.visibility, 'hidden'); state.others = []; ui(0.25); assert.equal(card.style.visibility, '');
        b.s.hud.screen = 'map'; ui(); assert.equal(host.all('asj-root')[0]!.hidden, true, 'not over the map'); b.s.hud.screen = 'playing';
      } });
      const r = mod.receipt!;
      assert.deepEqual([r.success, text('asj-head'), text('asj-far'), text('asj-line'), text('asj-foot')], [true, jump.name + '성공', metresText(r.dm), '최고 기록 · 목표 13.5m', '성공한 점프대 1/8+₩3,000 · 명성 +10']);
      state.layer = true; ui(); assert.equal(host.all('asj-root')[0]!.hidden, true, 'not over a photo'); state.layer = false;
      b.step(Math.round((RESULT_S - 1) / DT)); ui(); assert.equal(host.children.length, 1);
      b.step(Math.round(1.2 / DT)); ui(); assert.equal(host.children.length, 0, 'gone after six seconds');
      ride({ hold: 12 });
      assert.deepEqual([text('asj-head'), text('asj-foot')], [jump.name + FAILURES.short, '성공한 점프대 1/8다시 도전하세요']);
      assert.equal(win.__anamStuntJumps!.snapshot().cleared, 1); assert.throws(() => { (win.__anamStuntJumps as { snapshot: unknown }).snapshot = null; }, TypeError);
      b.step(Math.ceil(RESULT_S / DT) + 1); ui();
      // The phone opens in the middle of a flight.
      ride({ inAir: (n) => { if (n !== 5) return; state.layer = true; b.step(); ui(); return false; } });
      assert.deepEqual([mod.flight, mod.lastCancel, host.children.length], [null, 'layer', 0]); state.layer = false;
      mod.dispose(); mod.dispose();
      assert.equal(head.children.length + host.children.length, 0); assert.equal('__anamStuntJumps' in win, false);
    } finally {
      mod.dispose();
      names.forEach((n, i) => { const d = had[i]; if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as Record<string, unknown>)[n]; });
    }
  });
});

// ---- the wiring

test('wiring: the patch adds the module between anamDriftZones and photoChallenge and to both lists of the detail warm-up, and fits the tree', () => {
  const name = 'patches/w28_anam_stunt_jumps_wiring.patch', patch = source(name), modules = source('src/app/modules.ts'), warmup = source('src/render/detail_warmup.ts');
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts', 'src/render/detail_warmup.ts']);
  const lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1)), added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [4, 2]);
  assert.equal(added[0], "import { createModule as anamStuntJumps } from '../gameplay/anam_stunt_jumps/module.ts';");
  assert.equal(added[1], removed[0]!.replace('anamDriftZones, photoChallenge,', 'anamDriftZones, anamStuntJumps, photoChallenge,'));
  assert.equal(added[2], "  ['anam_stunt_jumps', always],");
  assert.equal(added[3], removed[1]!.replace("'anam_drift_zones',", "'anam_drift_zones', 'anam_stunt_jumps',"));
  if (modules.includes(added[0]!)) {
    assert.match(modules, /^export const MODULES.*anamDriftZones, (?:\w+, )*anamStuntJumps, (?:\w+, )*photoChallenge, /m);
    assert.ok(warmup.includes(added[2]!) && /REVEALED_TOGETHER[^;]*'anam_stunt_jumps'/s.test(warmup));
  } else execFileSync('git', ['apply', '--check', name], { cwd: ROOT, stdio: 'pipe' });
});

test('commit: the commit that brought this module carries nothing of public/data', () => {
  const files = execFileSync('git', ['log', '-n', '1', '--pretty=format:', '--name-only', '--', 'src/gameplay/anam_stunt_jumps'], { cwd: ROOT, encoding: 'utf8' });
  assert.doesNotMatch(files, /^public\/data\//m);
});
