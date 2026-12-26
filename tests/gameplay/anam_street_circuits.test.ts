/**
 * GameModule 'anam_street_circuits' on the real map with the real physics, the real Game and the real keys: where its four courses run on the drive
 * network, what stands near their starts, whether every star can be driven, what ends a race, pay, title and save, the gates, the card and the wiring.
 * Needs public/data/world.json and public/data/nav.bin.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Light, Mesh, PerspectiveCamera, Scene } from 'three/webgpu';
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
import { onCue } from '../../src/audio/cues.ts';
import { DRIVE } from '../../src/city/core/data.ts';
import type { ArchetypeKey } from '../../src/contracts/archetypes.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import { NavEdgeFlag } from '../../src/contracts/nav.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { MARKED_PLACES } from '../../src/gameplay/anam_delivery_express/index.ts';
import { anamDeliveryOf, createAnamDeliveryExpress } from '../../src/gameplay/anam_delivery_express/module.ts';
import { DRIFT_ZONES } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { courseById as driftCourse, DriftController } from '../../src/gameplay/anam_drift_zones/controller.ts';
import { createAnamDriftZones } from '../../src/gameplay/anam_drift_zones/module.ts';
import type { AnamDriftZonesModule } from '../../src/gameplay/anam_drift_zones/module.ts';
import { placeCard } from '../../src/gameplay/anam_drift_zones/view.ts';
import type { Box } from '../../src/gameplay/anam_drift_zones/view.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { gateEnds } from '../../src/gameplay/anam_speed_traps/gate.ts';
import {
  ANAM_STREET_CIRCUITS_CSS, anamStreetCircuitsOf, besideCourse, bestKey, bestOf, buildArches, buildStarts, buildVeils, circuitById, CIRCUITS, CLEAR_M, clockText, COMPLETE_KEY, COMPLETE_TITLE, COMPLETE_WON, COUNTDOWN_S, COURSES,
  createAnamStreetCircuits, createMaterials, createModule, CULL_DISTANCE_M, degreesOf, EARNED_KEY, earnedOf, FASTEST, FOOT_DEPTH_M, HINT_REACH_M, LIMIT_SHARE, MAX_DRAW_CALLS, metresText, MODULE_NAME, NEIGHBOURS, OFF_S, ON_FOOT_TEXT, PAINT_LIFT_M,
  POST_OFFSET_M, POST_REACH_M, REASON, RESULT_S, ROOM_M, savedStarsOf, STAR_WON, starsKey, starsOf, START_REACH_M, START_TEXT, tenthsOf, TOTAL_STARS, TURN_TEXT,
} from '../../src/gameplay/anam_street_circuits/index.ts';
import type { Circuit, CircuitId, Gate, StreetCircuitsSnapshot } from '../../src/gameplay/anam_street_circuits/index.ts';
import { STANDS, TAXI_STOPS } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { anamTaxiOf, createAnamTaxiDispatch } from '../../src/gameplay/anam_taxi_dispatch/module.ts';
import { campusCodexOf, createCampusCodex } from '../../src/gameplay/campus_codex/module.ts';
import { campusJobsOf, createCampusJobs } from '../../src/gameplay/campus_jobs/module.ts';
import { campusQuizOf, createCampusQuiz } from '../../src/gameplay/campus_quiz/module.ts';
import { COURSES as RUNS } from '../../src/gameplay/campus_running_club/catalog.ts';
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
import { createWorldInteractions, worldInteractionsOf } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { Grid } from '../../src/places/world_impacts/kinds.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { Solids } from '../../src/places/world_impacts/solids.ts';
import { loadIndex } from '../city/helpers.ts';
import { file, world } from '../world/load.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), OWN = 'src/gameplay/anam_street_circuits/', PATCH = 'patches/w28_anam_street_circuits_wiring.patch';
const source = (path: string): string => readFileSync(ROOT + path, 'utf8');
const readJson = (name: string): unknown => JSON.parse(source('public/content/' + name + '.json'));
const shipped = checkContent({
  activities: readJson('activities'), map: readJson('map'), opening: readJson('opening'),
  missions: ['story', 'side'].flatMap((d) => (readJson(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: readJson(d + '/' + n) }))),
}, contentSpecs);
/** One cart is parked on the roof of the central plaza, a floor that only the finished building brings along. */
const content: typeof shipped = { ...shipped, map: { ...shipped.map, rides: shipped.map.rides.filter((q) => world.ground(q.at[0], q.at[1]) !== null) } };
/** Missions that start by themselves would end a race in the middle of a test. */
const quiet = Object.fromEntries(content.missions.filter((d) => (d.params.mission as Mission).auto).map((d) => [d.id, { state: 'done' as const, step: 0, best: 1 }]));
const layout = planLayout(loadIndex(world), []);

/** The rule of the drift zones before any of these tests has touched it. */
const { block } = DriftController.prototype;

type P2 = readonly [number, number];
const DT = 1 / 60;
const gap = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const near = (a: number, b: number, by: number, what: string): void => { assert.ok(Math.abs(a - b) <= by, what + ': ' + a + ' is not ' + b); };
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Ahead of a gate and to its right, metres. */
const beside = (g: Gate, ahead: number, right: number): P2 => [g.at[0] - Math.sin(g.yaw) * ahead + Math.cos(g.yaw) * right, g.at[1] - Math.cos(g.yaw) * ahead - Math.sin(g.yaw) * right];

// ---- the running game

interface RigOptions { readonly progress?: Record<string, number>; readonly storage?: Map<string, string>; readonly headless?: boolean }

/** The modules that matter, in the order of src/app/modules.ts, with real keys, real physics, and the trunks and posts of the street to run into. */
async function setup(o: RigOptions = {}) {
  const storage = o.storage ?? new Map<string, string>(), errors: string[] = [], paid: { delta: number; reason: string }[] = [], colliders: string[] = [];
  const random = createRandom(4242), input = createInput(), entities = createEntityStore(), environment = createEnvironment();
  const fail = (where: string, e: unknown): void => { errors.push(where + ': ' + (e instanceof Error ? e.stack : String(e))); };
  const events = createEventBus(fail), none = <T>(name: string): T => new Proxy({}, { get: (_, k) => { throw new Error(name + '.' + String(k) + ' is not here'); } }) as T;
  const save = createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  const empty = createEmptySim(), pursuit = { state: 'none', pursuers: 0, escape: 0 };
  const s = {
    world, physics: none('physics'), sim: new Proxy(empty, { get: (q, k) => (k === 'pursuit' ? pursuit : Reflect.get(q, k, q)) }), materials: none('materials'), environment: environment.port, entities, events, input: input.port,
    assets: none('assets'), places: null, quality: createQuality('low'), save, hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n: string) => random.stream(n),
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, fail).registry;
  events.on('money.changed', (e) => { paid.push({ delta: e.delta, reason: e.reason }); });
  if (save.read().status === 'empty') save.write({
    version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 720,
    player: { position: { x: 0, y: world.ground(0, 0)!.y, z: 0 }, yaw: 0, health: 100, money: 1000, credits: 0, warningPoints: 0 },
    missions: { opening: { state: 'done', step: 10, best: 1 }, ...quiet }, collectibles: [], unlockedRespawns: [], progress: { day: 3, ...o.progress },
  });
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig), physics = physicsModule(s);
  const module = createAnamStreetCircuits(s, { headless: o.headless ?? true }), drift: AnamDriftZonesModule = createAnamDriftZones(s, { headless: true, audioContext: null });
  let solids: Solids | null = null;
  const street: GameModule = { name: 'street', async init() {}, tick: { script() { const v = entities.get(entities.playerId)?.vehicle ?? null, p = v === null ? null : entities.get(v)?.position; if (p) solids?.update(p.x, p.z); } }, dispose() { solids?.clear(); } };
  const mute = { headless: true, audioContext: null }, modules: GameModule[] = [
    environment.module, physics, street, createGameplay(s, () => Promise.resolve(content)), createDynamicEvents(s, () => Promise.resolve(readJson('events/world_events'))), createKuActivities(s, () => Promise.resolve(checkKuCatalog(readJson('ku_activities')))),
    createCampusSports(s, mute), createWorldInteractions(s, mute), createNpcInteractions(s, { headless: true }), drift, module, createCampusCodex(s, { headless: true }), createCampusJobs(s, mute), createCampusShuttleTravel(s, mute), createCampusRunningClub(s, mute),
    createCampusQuiz(s, { headless: true }), createAnamDeliveryExpress(s, mute), createAnamTaxiDispatch(s, mute), player.module, cam.module,
  ];
  const loop = createLoop(modules, { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); } });
  await physics.init();
  solids = new Solids(s, new Grid(layout.trees), new Grid(layout.props.map((p, id) => ({ ...p, id, state: 'up' as const, since: 0, held: false }))));
  const pressed = s.input.pressed;
  for (const m of modules) {
    if (m === physics) continue;
    const { addStatic, addDynamic, addProxy } = s.physics;
    if (m === module) Object.assign(s.physics, { addStatic: () => { colliders.push('static'); return 0; }, addDynamic: () => { colliders.push('dynamic'); }, addProxy: () => { colliders.push('proxy'); } });
    await m.init();
    if (m === module) Object.assign(s.physics, { addStatic, addDynamic, addProxy });
  }
  player.control.spawn({ x: 0, y: world.ground(0, 0)!.y + 0.02, z: 0 }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  loop.runTicks(3);
  const liveOf = () => anamStreetCircuitsOf(s)!, { game } = liveOf().controller!;
  // The street events come and go by chance and have tests of their own.
  directorOf(s)!.closed = () => 'season';

  const toasts: string[] = [], toast = game.voice.toast.bind(game.voice);
  game.voice.toast = (title, ...rest) => { toasts.push(title); toast(title, ...rest); };
  const me = () => entities.get(entities.playerId)!, car = () => entities.get(me().vehicle!)!;
  /** Puts the car or the player somewhere and lets it come to rest. */
  const go = (x: number, z: number, yaw = 0, settle = true): void => {
    const y = world.ground(x, z)!.y, { vehicle } = me();
    if (vehicle !== null) { s.physics.vehicle(vehicle)!.teleport({ x, y: y + 0.05, z }, yaw); loop.runTicks(settle ? 20 : 1); return; }
    const p = { x, y: y + 0.02, z };
    s.physics.character(entities.playerId)!.teleport(p, yaw);
    entities.mutate(entities.playerId, 'physics', (e) => { e.position = { ...p }; e.velocity = { x: 0, y: 0, z: 0 }; });
    loop.runTicks(4);
  };
  const tap = (a: Parameters<typeof input.port.inject>[0] = 'interact'): void => { input.port.inject(a, 1, 1); loop.runTicks(3); };
  const walk = (): void => { const { vehicle } = me(); if (vehicle !== null) { game.body.vacate(vehicle); game.body.removeVehicle(vehicle); loop.runTicks(3); } };
  const seat = (archetype: ArchetypeKey, x: number, z: number, yaw = 0): EntityId => {
    walk();
    const id = game.body.spawnVehicle(archetype, x, z, yaw);
    loop.runTicks(20);
    game.body.sit(id);
    loop.runTicks(20);
    return id;
  };
  const at = (id: CircuitId, archetype: ArchetypeKey = 'sedan'): void => { const { start } = circuitById(id); if (me().vehicle === null) seat(archetype, ...start.at, start.yaw); else go(...start.at, start.yaw); };
  /** Drives up to a start and presses E. */
  const begin = (id: CircuitId = 'anam_outer_loop', archetype: ArchetypeKey = 'sedan'): void => { at(id, archetype); tap(); assert.equal(liveOf().race?.course.circuit.id, id, 'E begins a race: ' + liveOf().blocked() + ' ' + s.hud.prompt?.text); };
  /** Waits for the start. */
  const green = (): void => { for (let i = 0; i < 60 * COUNTDOWN_S + 5 && liveOf().race && liveOf().race!.countdownS > 0; i++) loop.runTicks(1); assert.equal(liveOf().race?.countdownS, 0); };
  /** Carries the car from the start through every checkpoint within the given seconds, along the middle of the road, without waiting for physics. */
  const carry = (id: CircuitId, seconds: number, until = Infinity): void => {
    begin(id);
    green();
    const race = liveOf().race!, { course } = race, { circuit: { points }, at: marks } = course, length = marks.at(-1)!, ticks = Math.round(seconds * 60), v = me().vehicle!, control = s.physics.vehicle(v)!;
    for (let n = Math.round(race.t * 60) + 1; liveOf().race === race && n <= ticks; n++) {
      const d = Math.min(length, (length * n) / ticks);
      if (d > until) return;
      let i = 1;
      while (i < marks.length - 1 && marks[i]! < d) i++;
      const a = points[i - 1]!, b = points[i]!, k = (d - marks[i - 1]!) / (marks[i]! - marks[i - 1]!), x = a[0] + (b[0] - a[0]) * k, z = a[1] + (b[1] - a[1]) * k;
      control.teleport({ x, y: world.ground(x, z)!.y + 0.05, z }, Math.atan2(a[0] - b[0], a[1] - b[1]));
      loop.runTicks(1);
    }
  };
  const stored = (): SaveV1 => { const r = save.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; };
  return {
    s, game, loop, storage, errors, paid, colliders, module, drift, pursuit, toasts, me, car, go, at, tap, walk, begin, green, carry, seat, stored, pressed, input, environment,
    get live() { return liveOf(); },
    run: (seconds: number): void => { loop.runTicks(Math.round(seconds * 60)); },
    prompt: (): string | null => s.hud.prompt?.text ?? null,
    progress: (): Record<string, number> => game.g.progress,
    own: (): number[] => paid.filter((p) => p.reason.startsWith(REASON)).map((p) => p.delta),
    draw: (dt = DT): void => { module.frame!.animate!({ frameDt: dt, alpha: 1, tick: 0 }); module.frame!.ui!({ frameDt: dt, alpha: 1, tick: 0 }); },
    end(): void { for (const m of [...modules].reverse()) m.dispose(); assert.deepEqual(errors, []); },
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;
async function withRig(o: RigOptions, f: (r: Rig) => void | Promise<void>): Promise<void> {
  const r = await setup(o);
  try { await f(r); } finally { r.end(); }
}

// ---- somebody at the wheel

/** Top speed on the straight, m/s, the side force that he trusts in a bend, m/s^2, and how far he rounds the corners off, passes over the line. */
interface Style { readonly speed: number; readonly side: number; readonly smooth: number }
const ACE: Style = { speed: 99, side: 7, smooth: 110 }, GOOD: Style = { speed: 20.5, side: 5.5, smooth: 110 }, EASY: Style = { speed: 18.2, side: 4.5, smooth: 80 };
/** 북악산로 is 7.4 m wide: nobody rounds much off there. The sprint turns into a road as narrow. */
const styleFor = (id: CircuitId, style: Style): Style => (id === 'beophu_winding_run' ? { ...style, smooth: 24, side: Math.min(6.5, style.side) } : id === 'chamsari_hospital_sprint' ? { ...style, side: Math.min(6, style.side) } : style);
/** How to turn round on a road of 20 m: from the right-hand kerb round the middle to the other one, metres along the road and to the right of the outward way. */
const U_TURN: readonly P2[] = [[-34, 1], [-18, 6.6], [-4, 7.6], [2, 7.4], [6.5, 4.6], [8.4, 0], [6.5, -4.6], [2, -7.2], [-5, -7.2], [-20, -5], [-40, -1]];
/** The sharp left from 안암로 into 고려대로, round the kerb of the inner corner. */
const LEFT_TURN: readonly P2[] = [[-150, 253], [-136, 237], [-124.5, 222], [-120.5, 213], [-122.5, 205.5], [-128, 201.5], [-136, 200.5], [-145, 201.3]];

/** Metres from the start to the point of the way where the outer loop turns back. */
const turnAt = (at: Float64Array, points: Circuit['points']): number => at[points.reduce((n, p, i) => (p[1] > points[n]![1] ? i : n), 0)]!;
/** The two bends of the outer loop that nobody takes in one sweep. */
const tight = (id: CircuitId, p: P2): boolean => id === 'anam_outer_loop' && (gap(p, circuitById(id).checkpoints[3]!.at) < 26 || gap(p, [-128, 212]) < 26);
/** The line of the driver, a point every metre. */
function lineOf({ circuit: { id, points }, at, checkpointAt }: (typeof COURSES)[number], smooth: number): P2[] {
  const way: P2[] = points.map(([x, z]) => [x, z]);
  const instead = (line: readonly P2[], a: number, b: number): void => { const from = at.findIndex((d) => d > a); way.splice(from, at.findIndex((d) => d > b) - from, ...line); };
  if (id === 'anam_outer_loop') { instead(LEFT_TURN, checkpointAt[6]! - 95, checkpointAt[6]! - 1); const gate = COURSES[0]!.circuit.checkpoints[3]!; instead(U_TURN.map(([a, right]) => beside(gate, a + 2, right)), checkpointAt[3]! - 36, 2 * turnAt(at, points) - checkpointAt[3]! + 42); }
  let line: P2[] = [];
  for (let i = 1; i < way.length; i++) { const a = way[i - 1]!, b = way[i]!, n = Math.max(1, Math.round(gap(a, b))); for (let k = 0; k < n; k++) line.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
  line.push(way.at(-1)!);
  for (let n = 0; n < smooth; n++) line = line.map((p, i) => (i === 0 || i === line.length - 1 || (n > 12 && tight(id, p)) ? p : [(line[i - 1]![0] + p[0] * 2 + line[i + 1]![0]) / 4, (line[i - 1]![1] + p[1] * 2 + line[i + 1]![1]) / 4]));
  // He looks beyond the finish as well.
  const a = line.at(-2)!, b = line.at(-1)!, l = gap(a, b) || 1;
  for (let k = 1; k <= 30; k++) line.push([b[0] + ((b[0] - a[0]) / l) * k, b[1] + ((b[1] - a[1]) / l) * k]);
  return line;
}

interface Lap { readonly seconds: number; readonly stars: number; readonly finished: boolean; readonly why: string | null; readonly shock: number; readonly top: number; readonly beside: number }
/** One race with nothing but the keys: E at the start, then pedals and wheel. */
function drive(r: Rig, id: CircuitId, driver: Style, archetype: ArchetypeKey = 'sedan'): Lap {
  r.walk();
  r.begin(id, archetype);
  const { course } = r.live.race!, style = styleFor(id, driver), line = lineOf(course, style.smooth), v = r.car(), control = r.s.physics.vehicle(v.id)!, press = r.input.port;
  const cap = line.map((b, i) => { const a = line[Math.max(0, i - 4)]!, c = line[Math.min(line.length - 1, i + 4)]!, turn = Math.abs(wrap(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]))); return Math.min(style.speed, Math.sqrt(((tight(id, b) ? Math.min(4, style.side) : style.side) * 4) / Math.max(1e-4, turn))); });
  for (let i = cap.length - 2; i >= 0; i--) cap[i] = Math.min(cap[i]!, Math.sqrt(cap[i + 1]! ** 2 + 2 * Math.min(6.5, style.side)));
  let i = 0, shock = 0, top = 0, off = 0, seconds = 0;
  while (r.live.race) {
    const { race } = r.live, { x, z } = v.position, speed = Math.hypot(v.velocity.x, v.velocity.z);
    seconds = race.t;
    off = Math.max(off, besideCourse(course, race.next, x, z));
    while (i < line.length - 1 && gap(line[i + 1]!, [x, z]) <= gap(line[i]!, [x, z])) i++;
    const to = line[Math.min(line.length - 1, i + Math.round(3.5 + speed * 0.4))]!, steer = Math.max(-1, Math.min(1, -wrap(Math.atan2(x - to[0], z - to[1]) - v.yaw) * 2.4)), want = cap[Math.min(cap.length - 1, i + 2)]!;
    press.inject('throttle', speed < want ? 1 : 0, 1);
    press.inject('brake', speed > want + 0.8 ? 1 : 0, 1);
    press.inject('steerRight', Math.max(0, steer), 1);
    press.inject('steerLeft', Math.max(0, -steer), 1);
    r.loop.runTicks(1);
    top = Math.max(top, speed);
    shock = Math.max(shock, control.feel.shock);
  }
  const { receipt } = r.live;
  return { seconds: receipt ? receipt.tenths / 10 : seconds, stars: receipt?.stars ?? 0, finished: receipt !== null, why: r.live.lastCancel, shock, top, beside: off };
}

// ---- the map

const { nav } = world, node = (i: number): P2 => [nav.nodesF[i * 8]!, nav.nodesF[i * 8 + 2]!];
const segGap = (x: number, z: number, a: P2, b: P2): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
};
const lineGap = (x: number, z: number, pts: readonly (readonly number[])[]): number => { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, segGap(x, z, pts[i - 1] as unknown as P2, pts[i] as unknown as P2)); return d; };
const roads = file.roads.filter((r) => (r.drive || DRIVE.has(r.kind)) && !r.tunnel);
/** Metres to the kerb of the nearest carriageway, negative on it. */
const kerbGap = (x: number, z: number): number => Math.min(...roads.map((r) => lineGap(x, z, r.pts) - r.width / 2));
const things = [...layout.trees.map((t) => ({ id: 'tree', x: t.x, z: t.z })), ...layout.props.map((p) => ({ id: p.kind as string, x: p.x, z: p.z }))];
/** Every metre of a centreline: place, direction and width. */
const metres = (c: Circuit): { x: number; z: number; dx: number; dz: number; width: number; at: number }[] => {
  const out = [];
  let at = 0;
  for (let i = 1; i < c.points.length; i++) {
    const [ax, az] = c.points[i - 1]!, [bx, bz, width] = c.points[i]!, l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(l));
    for (let k = 0; k < n; k++) out.push({ x: ax + ((bx - ax) * k) / n, z: az + ((bz - az) * k) / n, dx: (bx - ax) / l, dz: (bz - az) / l, width, at: at + (l * k) / n });
    at += l;
  }
  return out;
};
const driveEdges: { a: P2; b: P2; dx: number; dz: number }[] = [];
for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Drive) { const a = node(nav.edgesU[e * 8]!), b = node(nav.edgesU[e * 8 + 1]!), l = gap(a, b) || 1; driveEdges.push({ a, b, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l }); }

test('catalog: four circuits of 500 m to 1.4 km with six to nine checkpoints, twelve stars, and keys and names of their own', () => {
  assert.deepEqual(CIRCUITS.map((c) => c.id), ['anam_outer_loop', 'chamsari_hospital_sprint', 'beophu_winding_run', 'ku_campus_grand_prix']);
  assert.equal(TOTAL_STARS, 12);
  assert.equal(new Set(CIRCUITS.flatMap((c) => [c.name, c.place])).size, 8);
  for (const c of CIRCUITS) {
    const [one, two, three] = c.starsS;
    assert.ok(c.lengthM >= 500 && c.lengthM <= 1400, c.id + ' is ' + c.lengthM + ' m');
    near(COURSES.find((q) => q.circuit === c)!.at.at(-1)!, c.lengthM, 1, c.id + ' length');
    assert.ok(c.checkpoints.length >= 6 && c.checkpoints.length <= 9, c.id);
    assert.ok(three >= 25 && three < two && two < one && one <= 65, c.id + ' ' + c.starsS);
    assert.deepEqual([null, one * 10 + 1, one * 10, two * 10 + 1, two * 10, three * 10 + 1, three * 10, 1].map((t) => starsOf(c, t)), [0, 0, 1, 1, 2, 2, 3, 3], c.id);
    assert.deepEqual([bestKey(c.id), starsKey(c.id)], ['circuit.best.' + c.id, 'circuit.stars.' + c.id]);
    assert.ok(new Set(c.checkpoints.map((q) => q.name)).size === c.checkpoints.length && c.checkpoints.every((q) => /[가-힣]/.test(q.name)), c.id);
    assert.match(c.checkpoints.at(-1)!.name, /결승선$/);
  }
  assert.deepEqual([EARNED_KEY, COMPLETE_KEY, COMPLETE_TITLE], ['circuit.earned', 'circuit.complete', '안암 스트리트 레이서']);
  assert.deepEqual([[...STAR_WON], COMPLETE_WON], [[0, 2500, 5000, 8000], 15_000]);
});

test('nav.bin: every metre of every centreline runs along a drive edge, in a direction in which one may drive', () => {
  assert.ok(driveEdges.length > 5000);
  for (const c of CIRCUITS) for (const m of metres(c)) {
    // The outer loop turns back at the end of a street, where the way has no direction for a moment.
    const fits = driveEdges.some((e) => e.dx * m.dx + e.dz * m.dz > 0.9 && segGap(m.x, m.z, e.a, e.b) < 0.35);
    assert.ok(fits, c.id + ' leaves the drive network at ' + m.at.toFixed(0) + ' m: ' + m.x.toFixed(1) + ', ' + m.z.toFixed(1));
  }
});

test('nav.bin: the drive router connects every start with its checkpoints, all in the main network', () => {
  const main = new Map<number, number>(), of = (x: number, z: number): number => { let best = -1, d = Infinity; for (let i = 0; i < nav.nodeCount; i++) if (nav.nodesU[i * 8 + 3]! & 1) { const e = gap(node(i), [x, z]); if (e < d) { d = e; best = i; } } return nav.nodesU[best * 8 + 7]!; };
  for (const c of CIRCUITS) [c.start, ...c.checkpoints].forEach((g, i, all) => {
    const part = of(...g.at);
    main.set(part, (main.get(part) ?? 0) + 1);
    if (i === 0) return;
    const from = all[i - 1]!.at, way = world.route({ x: from[0], y: 0, z: from[1] }, { x: g.at[0], y: 0, z: g.at[1] }, 'drive');
    assert.ok(way && way.length > 1, c.id + ': no way to checkpoint ' + i);
  });
  assert.equal(main.size, 1, 'one connected network');
});

test('map: starts and checkpoints lie on asphalt in the middle of the road, in driving order, and look along it', () => {
  for (const course of COURSES) {
    const { circuit: c, checkpointAt } = course, way = metres(c);
    [c.start, ...c.checkpoints].forEach((g, i) => {
      const at = i === 0 ? 0 : checkpointAt[i - 1]!, what = c.id + ' gate ' + i, m = way.reduce((p, q) => (Math.abs(q.at - at) < Math.abs(p.at - at) ? q : p));
      assert.ok(gap([m.x, m.z], g.at) < 1.2, what + ' lies ' + gap([m.x, m.z], g.at).toFixed(2) + ' m beside the way');
      assert.ok(-Math.sin(g.yaw) * m.dx - Math.cos(g.yaw) * m.dz > 0.96, what + ' looks elsewhere');
      const road = roads.find((r) => r.width === g.width && lineGap(...g.at, r.pts) < 0.2);
      assert.ok(road && !road.bridge, what + ' has the width of its road');
      for (const share of [-0.42, -0.2, 0, 0.2, 0.42]) assert.equal(world.ground(...beside(g, 0, g.width * share))!.surface, 'asphalt', what);
      if (i === 0) return;
      const { radius } = c.checkpoints[i - 1]!;
      assert.ok(radius >= g.width / 2 + 1 && radius <= g.width / 2 + 2, what + ' covers its road and no more');
      const leg = at - (i === 1 ? 0 : checkpointAt[i - 2]!);
      assert.ok(leg >= 40 && leg <= 215, what + ' comes after ' + leg.toFixed(0) + ' m');
    });
    near(checkpointAt.at(-1)!, course.at.at(-1)!, 0.5, c.id + ' ends at its last checkpoint');
  }
});

test('map: buildings stand back from the whole width of the way, and openings from its lanes', () => {
  const inRing = (x: number, z: number, ring: readonly P2[]): boolean => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i]!, [c, d] = ring[j]!; if ((b > z) !== (d > z) && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit; } return hit; };
  const ringGap = (x: number, z: number, ring: readonly P2[]): number => (inRing(x, z, ring) ? 0 : lineGap(x, z, [...ring, ring[0]!]));
  for (const c of CIRCUITS) for (const m of metres(c).filter((_, i) => i % 4 === 0)) {
    for (const b of file.buildings) { const [x, z] = b.ring[0] as unknown as P2; if (gap([x, z], [m.x, m.z]) < 120) assert.ok(ringGap(m.x, m.z, b.ring as readonly P2[]) >= m.width / 2, c.id + ' at ' + m.at.toFixed(0) + ' m meets a wall'); }
    // The map has exit 2 of 안암역 reach over the kerb of 고려대로. Both lanes beside the middle stay free.
    for (const h of file.holes) assert.ok(ringGap(m.x, m.z, h.ring as readonly P2[]) > Math.min(6, m.width / 2), c.id + ' at ' + m.at.toFixed(0) + ' m meets ' + h.id);
  }
});

test('neighbours: every start keeps 12 m from all that answers E or belongs to a mission, and 40 m from cameras and drift gates', async () => {
  for (const { id, start, checkpoints } of CIRCUITS) {
    for (const t of SPEED_TRAPS) assert.ok(segGap(...start.at, ...gateEnds(t)) >= 40, id + ' and the camera ' + t.id);
    for (const z of DRIFT_ZONES) for (const p of [z.points[0]!, z.points.at(-1)!]) assert.ok(gap(start.at, [p[0], p[1]]) >= 40, id + ' and the drift gate of ' + z.id);
    for (const [name, list] of [['taxi', TAXI_STOPS], ['delivery', MARKED_PLACES], ['shuttle', SHUTTLE_STOPS]] as const) for (const q of list) assert.ok(gap(start.at, q.at) >= 12, id + ' and the ' + name + ' at ' + q.id);
    for (const q of RUNS) for (const p of [q.start, ...q.checkpoints.map((k) => k.at)]) assert.ok(gap(start.at, p) >= 12, id + ' and the running club');
    for (const o of CIRCUITS) if (o.id !== id) assert.ok(gap(start.at, o.start.at) > 40, id + ' and ' + o.id);
    // An arch over the road must not stand where a taxi lets somebody out.
    for (const k of checkpoints) for (const q of TAXI_STOPS) assert.ok(gap(k.at, q.at) >= 12, id + ': ' + k.name + ' and the taxi at ' + q.id);
  }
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
  for (const path of [...readdirSync(ROOT + 'src/places').map((d) => 'src/places/' + d + '/sites.ts'), ...readdirSync(ROOT + 'src/gameplay').filter((d) => d !== MODULE_NAME).map((d) => 'src/gameplay/' + d + '/catalog.ts')]) {
    if (!existsSync(ROOT + path)) continue;
    collect({ ...(await import(new URL('../../' + path, import.meta.url).href) as object) }, path);
    read++;
  }
  for (const f of readdirSync(ROOT + 'public/content', { recursive: true }).map(String).filter((q) => q.endsWith('.json'))) collect(readJson(f.slice(0, -5)), f);
  assert.ok(read > 25 && spots.length > 5000, read + ' lists, ' + spots.length + ' places');
  // Furniture that answers nothing: hydrants, planters, crossing lights, banners, lanterns, murals, parked cars, and the corners of map districts.
  const silent = /STANDS|BANNER|ALLEY|CROSSWALK|LANTERN|PARKED|FLEET|MURAL|ROOF|CODEX_MILESTONES|MONOLITH|HERO/i;
  for (const { id, start } of CIRCUITS) for (const p of spots) if (!silent.test(p.id)) assert.ok(gap(start.at, [p.x, p.z]) >= 12, id + ' is ' + gap(start.at, [p.x, p.z]).toFixed(1) + ' m from ' + p.id);
});

test('neighbours: in the running game nothing offers E within 12 m of a start', async () => {
  await withRig({}, (r) => {
    for (const { id, start } of CIRCUITS) {
      r.go(...start.at, start.yaw);
      const { actions } = (r.game as unknown as { options(): { actions: { id: string; at: P2 }[] } }).options();
      for (const a of actions) assert.ok(gap(start.at, a.at) >= 12, id + ' is ' + gap(start.at, a.at).toFixed(1) + ' m from ' + a.id);
      assert.equal(r.prompt(), null, id);
    }
  });
});

// ---- a race

test('way: a course knows how far a car is beside the leg it drives', () => {
  for (const course of COURSES) for (const [next, c] of course.circuit.checkpoints.entries()) {
    assert.equal(besideCourse(course, next, ...c.at), 0);
    near(besideCourse(course, next, ...beside(c, 0, c.width / 2 + 5)), 5, 0.6, course.circuit.id + ' ' + next);
    near(besideCourse(course, next, ...beside(c, 0, -c.width / 2 - 5)), 5, 0.6, course.circuit.id + ' ' + next);
  }
  // Far along the course is no part of the first leg.
  assert.ok(besideCourse(COURSES[1]!, 0, ...COURSES[1]!.circuit.checkpoints[4]!.at) > 300);
});

test('start: E in a standing car at the line counts down from three, and nobody leaves the car', async () => {
  await withRig({}, (r) => {
    for (const { id, name, checkpoints } of CIRCUITS) {
      r.at(id);
      assert.equal(r.prompt(), START_TEXT + ' · ' + name);
      const car = r.me().vehicle;
      r.tap();
      const race = r.live.race!;
      assert.deepEqual([race.course.circuit.id, race.next, race.t, r.me().vehicle], [id, 0, 0, car]);
      assert.ok(race.countdownS > COUNTDOWN_S - 0.1 && race.countdownS < COUNTDOWN_S);
      assert.ok(checkpoints.length > 0 && r.prompt() === null, 'no other key during a race');
      // The pedals do nothing before the start.
      const from = { ...r.car().position };
      r.input.port.inject('throttle', 1, 170);
      r.run(2.7);
      assert.ok(r.live.race!.countdownS > 0 && r.live.race!.t === 0);
      assert.ok(gap([from.x, from.z], [r.car().position.x, r.car().position.z]) < 0.25, id + ' rolls ' + gap([from.x, from.z], [r.car().position.x, r.car().position.z]).toFixed(2) + ' m');
      r.green();
      r.input.port.inject('throttle', 1, 90);
      r.run(1.5);
      assert.ok(gap([from.x, from.z], [r.car().position.x, r.car().position.z]) > 3, id + ' does not start');
      near(r.live.race!.t, 1.5, 0.05, 'the clock runs from the start');
      r.live.controller!.cancel('reset');
    }
  });
});

test('start: only slowly, at the line, on the road, and in something with an engine and tyres', async () => {
  await withRig({}, (r) => {
    const { start } = circuitById('anam_outer_loop'), mine = (): boolean => r.prompt()?.startsWith(START_TEXT) ?? false;
    r.seat('sedan', ...start.at, start.yaw);
    for (const [ahead, right, offered] of [[0, 0, true], [START_REACH_M - 0.5, 0, true], [0.5 - START_REACH_M, 0, true], [START_REACH_M + 0.7, 0, false], [-START_REACH_M - 0.7, 0, false], [0, 6, true], [0, -6, true]] as const) { r.go(...beside(start, ahead, right), start.yaw); assert.equal(mine(), offered, ahead + ' m ahead, ' + right + ' m to the right'); }
    r.go(...start.at, start.yaw);
    r.s.physics.impulse(r.me().vehicle!, { x: -Math.sin(start.yaw) * 1500 * 5, y: 0, z: -Math.cos(start.yaw) * 1500 * 5 });
    r.loop.runTicks(3);
    assert.equal(mine(), false, 'at 18 km/h E still leaves the car');
    for (const archetype of ['bus', 'scooter', 'taxi'] as const) { r.seat(archetype, ...start.at, start.yaw); assert.equal(mine(), true, archetype); }
    r.seat('kickboard', ...start.at, start.yaw);
    assert.deepEqual([mine(), r.live.notice?.text], [false, ON_FOOT_TEXT]);
    assert.equal(r.live.controller!.start(COURSES[0]!), false);
    const other = circuitById('ku_campus_grand_prix').start;
    r.seat('sedan', ...beside(other, 0, other.width / 2 + 1.5), other.yaw);
    assert.equal(mine(), false, 'on the pavement');
    assert.equal(r.live.controller!.start(COURSES[3]!), false);
    r.go(...beside(other, 0, 3), other.yaw);
    assert.equal(mine(), true);
    assert.equal(r.live.controller!.start(COURSES[0]!), false, 'the start of another circuit');
    // Something else has the prompt already, or takes its place: then E is not for the circuit.
    const taken = r.s.hud.prompt = { key: 'E', text: '다른 일' };
    r.live.controller!.resolve(DT);
    assert.equal(r.s.hud.prompt, taken);
    r.loop.runTicks(1);
    assert.equal(mine(), true);
    r.s.hud.prompt = { key: 'E', text: '다른 일' };
    r.tap();
    assert.deepEqual([r.live.race, r.me().vehicle], [null, null]);
  });
});

test('start: somebody on foot reads that a car is needed, keeps the use of E, and cannot begin', async () => {
  await withRig({}, (r) => {
    for (const course of COURSES) {
      const { start } = course.circuit;
      r.go(...beside(start, 0, 2), start.yaw);
      assert.deepEqual([r.live.notice?.text, r.live.notice?.circuit.id], [ON_FOOT_TEXT, course.circuit.id]);
      assert.equal(r.prompt(), null, 'no key is offered');
      r.tap();
      assert.equal(r.live.race, null);
      assert.equal(r.live.controller!.start(course), false);
      r.go(...beside(start, HINT_REACH_M + 1, 0), start.yaw);
      assert.equal(r.live.notice, null);
    }
    // A car beside the line can still be entered.
    const { start } = circuitById('ku_campus_grand_prix'), car = r.game.body.spawnVehicle('sedan', ...start.at, start.yaw);
    r.go(...beside(start, 0, 1.9), start.yaw);
    assert.equal(r.prompt(), '세단 타기');
    assert.equal(r.live.notice?.text, ON_FOOT_TEXT);
    r.tap();
    assert.equal(r.me().vehicle, car);
    r.loop.runTicks(2);
    assert.equal(r.prompt(), START_TEXT + ' · ' + circuitById('ku_campus_grand_prix').name);
  });
});

test('start: a car that points the wrong way is told to turn round', async () => {
  await withRig({}, (r) => {
    const { start } = circuitById('beophu_winding_run');
    r.seat('sedan', ...start.at, start.yaw + Math.PI);
    assert.deepEqual([r.prompt(), r.live.notice?.text], [null, TURN_TEXT]);
    assert.equal(r.live.controller!.start(COURSES[2]!), false);
    r.go(...start.at, start.yaw + 0.9);
    assert.deepEqual([r.prompt()?.startsWith(START_TEXT), r.live.notice], [true, null]);
  });
});

test('checkpoints: they count in their order only, within their radius and at the height of the road', async () => {
  await withRig({}, (r) => {
    r.begin('ku_campus_grand_prix');
    r.green();
    const race = r.live.race!, { circuit } = race.course, controller = r.live.controller!, v = r.car(), jump = (x: number, z: number, lift = 0): void => {
      // Straight to the rules, a step of three metres at a time.
      for (let n = Math.ceil(gap([v.position.x, v.position.z], [x, z]) / 3), k = 1, from = { ...v.position }; k <= n; k++) { r.s.entities.mutate(v.id, 'physics', (e) => { const px = from.x + ((x - from.x) * k) / n, pz = from.z + ((z - from.z) * k) / n; e.position = { x: px, y: world.ground(px, pz)!.y + lift, z: pz }; }); controller.resolve(1e-4); }
    };
    const [first, second] = circuit.checkpoints as [typeof circuit.checkpoints[0], typeof circuit.checkpoints[0]];
    jump(...beside(first, -first.radius - 0.4, 0));
    assert.equal(race.next, 0, 'just before it');
    jump(...beside(first, 0, 0), 8);
    assert.equal(race.next, 0, 'on a bridge above it');
    jump(...beside(first, 0.1, 0));
    assert.equal(race.next, 1);
    jump(...beside(first, 1, 0));
    assert.equal(race.next, 1, 'it counts once');
    jump(...beside(second, 0, second.radius - 0.5));
    assert.equal(race.next, 2, 'at the edge of the road');
    // The arrow on the card: the next gate lies ahead, and to the right of a car that looks to the left.
    const [, , third] = circuit.checkpoints;
    for (const [left, turn] of [[0, 0], [Math.PI / 2, Math.PI / 2], [-Math.PI / 2, -Math.PI / 2]] as const) {
      const { x, z } = v.position;
      r.s.entities.mutate(v.id, 'physics', (e) => { e.yaw = Math.atan2(x - third!.at[0], z - third!.at[1]) + left; });
      controller.resolve(1e-4);
      near(race.turn, turn, 1e-6, 'the way to the next gate');
      near(race.distanceM, gap([x, z], third!.at), 1e-6, 'and how far it is');
    }
    controller.cancel('reset');
    // The outer loop drives 안암로 twice: the way back does not count on the way out.
    r.begin('anam_outer_loop');
    r.green();
    r.live.controller!.cancel('reset');
    r.carry('anam_outer_loop', 45, 420);
    assert.equal(r.live.race?.next, 3, 'three gates on the way out, although a gate of the way back was near');
  });
});

for (const { id, starsS } of CIRCUITS) test('real driving: ' + id + ' gives three, two and one star to three ways of driving, without a crash', async (t) => {
  await withRig({}, (r) => {
    for (const [stars, style] of [[3, ACE], [2, GOOD], [1, EASY]] as const) {
      const before = r.own().length, lap = drive(r, id, style);
      t.diagnostic(stars + ' stars: ' + lap.seconds.toFixed(1) + ' s of ' + starsS[stars - 1]! + ' s, up to ' + (lap.top * 3.6).toFixed(0) + ' km/h');
      assert.ok(lap.finished, 'ended by ' + lap.why);
      assert.equal(lap.stars, stars, lap.seconds + ' s');
      assert.ok(lap.seconds >= 25 && lap.seconds <= 65, lap.seconds + ' s');
      assert.ok(lap.shock < 3, 'a crash of ' + lap.shock.toFixed(1) + ' m/s');
      assert.ok(lap.beside < ROOM_M, 'beside the course by ' + lap.beside.toFixed(1) + ' m');
      assert.equal(r.own().length - before, stars === 3 ? 1 : 0, 'the first race has brought all three stars');
    }
    assert.equal(r.game.warning.points, 0, 'nobody is after the racer');
    assert.equal(r.progress()[starsKey(id)], 3);
  });
});

test('real driving: other cars earn stars everywhere, and a van and a scooter get through as well', async (t) => {
  await withRig({}, (r) => {
    for (const { id } of CIRCUITS) for (const [archetype, side] of [['hatchback', 7], ['suv', 6], ['van', 6], ['scooter', 4]] as const) {
      const lap = drive(r, id, { speed: 99, side, smooth: archetype === 'scooter' ? 60 : 110 }, archetype);
      t.diagnostic(id + ' ' + archetype + ' ' + lap.seconds.toFixed(1) + ' s, ' + lap.stars + ' stars');
      assert.ok(lap.finished, id + ' ' + archetype + ' ended by ' + lap.why);
      if (archetype !== 'scooter') assert.ok(lap.stars >= 2, id + ' ' + archetype + ' ' + lap.seconds);
    }
  });
});

// ---- what ends a race

/** Replaces a value of a running module for a while. */
const own = (o: object, key: string, value: unknown): [() => void, () => void] => {
  const was = Object.getOwnPropertyDescriptor(o, key);
  return [() => { Object.defineProperty(o, key, { get: () => value, configurable: true }); }, () => { if (was) Object.defineProperty(o, key, was); else delete (o as Record<string, unknown>)[key]; }];
};

test('guards: menus, missions, chases, falls and every other activity end a race and hold up a start, without pay or record', async () => {
  await withRig({}, (r) => {
    const { s, game } = r, id = s.entities.playerId, only = (): void => { r.live.controller!.resolve(DT); };
    const screen = (v: 'paused' | 'map' | 'phone' | 'result'): [() => void, () => void] => [() => { s.hud.screen = v; }, () => { s.hud.screen = 'playing'; }];
    const cases: Record<string, readonly [why: string, on: () => void, off: () => void]> = {
      paused: ['menu', ...screen('paused')], map: ['menu', ...screen('map')], phone: ['menu', ...screen('phone')], result: ['menu', ...screen('result')],
      fall: ['downed', () => { s.entities.mutate(id, 'script', (e) => { e.downedS = 5; }); }, () => { s.entities.mutate(id, 'script', (e) => { e.downedS = 0; }); }],
      mission: ['mission', ...own(game.missions, 'running', 'race')], opening: ['mission', ...own(game.opening, 'running', true)], perks: ['mission', ...own(game.perks, 'busy', true)], clock: ['mission', () => { s.hud.timer = { label: '', remainingS: 9, warnBelowS: 3 }; }, () => { s.hud.timer = null; }],
      warning: ['pursuit', ...own(game.warning, 'level', 1)], chase: ['pursuit', () => { r.pursuit.state = 'chasing'; }, () => { r.pursuit.state = 'none'; }], search: ['pursuit', () => { r.pursuit.state = 'searching'; }, () => { r.pursuit.state = 'none'; }],
      ku: ['event', ...own(kuManagerOf(s)!, 'active', {})], sports: ['event', ...own(campusSportsOf(s)!, 'active', 'hoops')], talk: ['event', ...own(npcInteractionsOf(s)!.talk, 'activeSession', {})], karaoke: ['event', ...own(npcInteractionsOf(s)!.indoor, 'isKaraokeActive', true)],
      job: ['event', ...own(campusJobsOf(s)!.jobs, 'routine', { kind: 'none' })], shuttle: ['event', ...own(campusShuttleOf(s)!, 'phase', { kind: 'map' })], running: ['event', ...own(campusRunningClubOf(s)!, 'run', {})], bench: ['event', ...own(worldInteractionsOf(s)!.seats, 'sitting', true)],
      delivery: ['event', ...own(anamDeliveryOf(s)!.delivery, 'active', {})], taxi: ['event', ...own(anamTaxiOf(s)!.taxi, 'active', {})], drift: ['event', ...((): [() => void, () => void] => { const [on, off] = own(r.drift.controller!, 'run', {}); return [() => { on(); r.drift.controller!.block(); }, off]; })()],
      codex: ['layer', ...own(campusCodexOf(s)!.api, 'isOpen', true)], quiz: ['layer', ...own(campusQuizOf(s)!.quiz, 'round', {})],
    };
    for (const [name, [why, on, off]] of Object.entries(cases)) {
      r.begin();
      if (Object.keys(cases).indexOf(name) % 2 === 0) r.green();
      on();
      only();
      assert.deepEqual([r.live.race, r.live.lastCancel, r.live.receipt], [null, why, null], name + ' ends the race');
      assert.equal(r.live.blocked(), why, name);
      assert.equal(r.live.controller!.start(COURSES[0]!), false, name + ' holds up the start');
      off();
      assert.equal(r.live.blocked(), null, 'after ' + name);
    }
    assert.deepEqual(r.own(), []);
    assert.ok(!Object.keys(r.progress()).some((k) => k.startsWith('circuit.')));
    assert.ok(r.toasts.includes(circuitById('anam_outer_loop').name), 'the player is told');
  });
});

test('guards: a street event that begins by itself holds up a start but costs nobody a race', async () => {
  await withRig({}, (r) => {
    const [on, off] = own(directorOf(r.s)!, 'current', {});
    r.begin();
    r.green();
    on();
    r.live.controller!.resolve(DT);
    assert.ok(r.live.race, 'ended by ' + r.live.lastCancel);
    r.live.controller!.cancel('reset');
    assert.deepEqual([r.live.blocked(), r.live.controller!.start(COURSES[0]!)], ['event', false]);
    off();
    assert.equal(r.live.blocked(), null);
  });
});

test('guards: getting out ends a race, during the countdown and at speed, and the car obeys its keys again', async () => {
  await withRig({}, (r) => {
    r.begin();
    r.run(0.5);
    r.tap();
    assert.deepEqual([r.me().vehicle, r.live.race, r.live.lastCancel], [null, null, 'onfoot']);
    r.begin('beophu_winding_run');
    r.green();
    r.input.port.inject('throttle', 1, 150);
    r.run(2.5);
    assert.ok(Math.hypot(r.car().velocity.x, r.car().velocity.z) > 6);
    r.tap();
    assert.deepEqual([r.me().vehicle, r.live.race, r.live.lastCancel], [null, null, 'onfoot'], 'a jump out of the moving car');
    assert.deepEqual(r.own(), []);
  });
});

test('limits: four seconds beside the course, farther away at once, another place, broken numbers and the end of the time', async () => {
  await withRig({}, (r) => {
    const { circuit } = COURSES[0]!, controller = (): NonNullable<typeof r.live.controller> => r.live.controller!, far = beside(circuit.start, 0, circuit.start.width / 2 + ROOM_M + 3), slide = (to: P2): void => {
      const v = r.car(), from = { ...v.position }, n = Math.ceil(gap([from.x, from.z], to) / 3);
      for (let k = 1; k <= n && r.live.race; k++) { r.s.entities.mutate(v.id, 'physics', (e) => { const x = from.x + ((to[0] - from.x) * k) / n, z = from.z + ((to[1] - from.z) * k) / n; e.position = { x, y: world.terrainHeight(x, z), z }; }); controller().resolve(DT); }
    };
    const stay = (seconds: number): void => { for (let i = 0; i < Math.round(seconds * 60) && r.live.race; i++) controller().resolve(DT); };
    r.begin(); r.green();
    slide(far); stay(OFF_S - 0.5);
    assert.ok(r.live.race && r.live.race.offS > 3, 'there is time to come back');
    slide(circuit.start.at); stay(0.1);
    assert.equal(r.live.race!.offS, 0, 'and all of it is there again');
    slide(far); stay(OFF_S + 0.3);
    assert.deepEqual([r.live.race, r.live.lastCancel], [null, 'offcourse']);
    r.begin(); r.green();
    slide(beside(circuit.start, -20, 75));
    assert.equal(r.live.lastCancel, 'offcourse', 'far away at once');
    r.begin(); r.green();
    r.go(...circuit.checkpoints[0]!.at, 0, false);
    assert.equal(r.live.lastCancel, 'moved');
    r.begin(); r.green();
    r.s.entities.mutate(r.me().vehicle!, 'physics', (e) => { e.position = { ...e.position, x: NaN }; });
    controller().resolve(DT);
    assert.equal(r.live.lastCancel, 'moved', 'broken numbers');
    r.at('anam_outer_loop');
    r.begin(); r.green();
    const second = r.game.body.spawnVehicle('taxi', ...beside(circuit.start, 0, 3), circuit.start.yaw);
    r.s.entities.mutate(r.s.entities.playerId, 'script', (e) => { e.vehicle = second; });
    controller().resolve(DT);
    assert.equal(r.live.lastCancel, 'moved', 'another car');
    r.at('anam_outer_loop');
    r.begin(); r.green();
    stay(circuit.starsS[0] * LIMIT_SHARE - 1);
    assert.ok(r.live.race, 'late, but still allowed to finish');
    stay(1.5);
    assert.equal(r.live.lastCancel, 'timeout');
    assert.deepEqual([r.own(), r.live.receipt], [[], null]);
  });
});

test('drift zones: their gates sleep during a race through the bends of 북악산로, and work before and after it', async () => {
  await withRig({}, (r) => {
    const zone = driftCourse('beophu_s_curve'), g = zone.gates[1], cross = (): void => { r.go(g.x - g.inX * 9, g.z - g.inZ * 9, Math.atan2(-g.inX, -g.inZ)); r.s.physics.impulse(r.me().vehicle!, { x: g.inX * 1500 * 11, y: 0, z: g.inZ * 1500 * 11 }); r.run(1.6); };
    r.seat('sedan', ...circuitById('beophu_winding_run').start.at);
    cross();
    assert.equal(r.drift.run?.course.zone.id, 'beophu_s_curve', 'a gate begins a run');
    assert.equal(r.live.blocked(), 'event', 'and a run holds up a start');
    r.drift.controller!.cancel('reset');
    let ran = 0;
    const { tick } = r.drift, resolve = tick!.resolve!;
    tick!.resolve = (c) => { resolve(c); if (r.drift.run) ran++; };
    const lap = drive(r, 'beophu_winding_run', GOOD);
    assert.ok(lap.finished, 'ended by ' + lap.why);
    assert.equal(ran, 0, 'no drift run begins in a race');
    tick!.resolve = resolve;
    cross();
    assert.ok(r.drift.run, 'the gates are awake again');
  });
});

test('old speed cameras: they look away during a race and write their fines again after it', async () => {
  await withRig({}, (r) => {
    const camera = content.map.speedTraps.find((t) => t.id === 'trap-3')!, passes = CIRCUITS.map((c) => content.map.speedTraps.filter((t) => lineGap(...t.at, c.points) < 9).length);
    assert.ok(passes.every((n) => n > 0), 'one of them stands on every course: ' + passes);
    const lap = drive(r, 'chamsari_hospital_sprint', ACE);
    assert.ok(lap.finished && lap.top * 3.6 > camera.limitKmh + 20);
    assert.deepEqual([r.game.warning.points, r.progress()['trap.trap-3']], [0, undefined]);
    r.go(camera.at[0] + 45, camera.at[1] - 1.5, Math.PI / 2);
    r.s.physics.impulse(r.me().vehicle!, { x: -1500 * 23, y: 0, z: 0 });
    r.run(3);
    assert.ok(r.game.warning.points > 0 && r.progress()['trap.trap-3']! > camera.limitKmh, 'at the same place without a race');
  });
});

// ---- pay and save

/** Seconds that are good for so many stars. A car that is carried passes the finish a little early. */
const paceFor = (c: Circuit, stars: number): number => (stars === 0 ? c.starsS[0] * 1.2 : c.starsS[stars - 1]! - 0.5);

test('pay: a star is paid once, only the difference counts, and a slower race changes nothing', async () => {
  await withRig({}, (r) => {
    const id = 'beophu_winding_run', c = circuitById(id);
    let best = Infinity, sum = 0;
    for (const [stars, paid] of [[0, 0], [1, 2500], [1, 0], [2, 2500], [1, 0], [3, 3000], [3, 0], [0, 0]] as const) {
      const before = r.own().length;
      r.carry(id, paceFor(c, stars));
      const q = r.live.receipt!;
      assert.ok(q, 'ended by ' + r.live.lastCancel);
      assert.deepEqual([q.stars, q.paid, q.bonus, q.newBest], [stars, paid, 0, q.tenths < best]);
      best = Math.min(best, q.tenths);
      sum += paid;
      assert.deepEqual([q.best, r.own().slice(before)], [best, paid ? [paid] : []]);
      const { progress, } = r.stored();
      assert.deepEqual([progress[bestKey(id)], progress[starsKey(id)] ?? 0, progress[EARNED_KEY] ?? 0], [best, starsOf(c, best), sum], 'saved together');
    }
    assert.equal(sum, STAR_WON[3]);
    r.run(RESULT_S + 0.1);
    assert.equal(r.live.receipt, null, 'the result goes away');
  });
});

test('twelve stars: fifteen thousand and the title once, also after loading', async () => {
  const storage = new Map<string, string>(), crowned = (r: Rig): number => r.toasts.filter((t) => t === COMPLETE_TITLE).length, last = circuitById('ku_campus_grand_prix'), snap = (r: Rig): StreetCircuitsSnapshot => r.live.api.snapshot();
  await withRig({ storage }, (r) => {
    for (const c of CIRCUITS.slice(0, 3)) { r.carry(c.id, paceFor(c, 3)); assert.equal(r.live.receipt?.stars, 3, c.id + ' ' + r.live.lastCancel); }
    r.carry(last.id, paceFor(last, 2));
    assert.deepEqual([r.live.receipt!.total, r.live.receipt!.bonus, crowned(r), snap(r).title, r.stored().progress[COMPLETE_KEY]], [11, 0, 0, null, undefined]);
  });
  await withRig({ storage }, (r) => {
    assert.deepEqual([snap(r).totalStars, snap(r).earned], [11, 3 * 8000 + 5000], 'from the save');
    r.carry(last.id, paceFor(last, 3));
    assert.deepEqual([r.live.receipt!.paid, r.live.receipt!.bonus, r.live.receipt!.total], [3000, COMPLETE_WON, 12]);
    assert.deepEqual([r.own(), crowned(r), r.stored().progress[COMPLETE_KEY], r.stored().progress[EARNED_KEY]], [[3000, COMPLETE_WON], 1, 1, 4 * 8000 + COMPLETE_WON]);
    r.carry(last.id, paceFor(last, 3) - 1);
    assert.deepEqual([r.live.receipt!.newBest, r.live.receipt!.bonus, r.own().length, crowned(r)], [true, 0, 2, 1]);
  });
  await withRig({ storage }, (r) => {
    r.carry('beophu_winding_run', paceFor(circuitById('beophu_winding_run'), 3) - 1);
    assert.deepEqual([r.own(), crowned(r), snap(r).title, snap(r).totalStars, snap(r).maxStars], [[], 0, COMPLETE_TITLE, 12, 12]);
    r.s.hud.screen = 'title';
    r.module.reset!(1);
    assert.deepEqual([r.live.controller === null, snap(r).title, snap(r).totalStars, snap(r).earned], [true, COMPLETE_TITLE, 12, 4 * 8000 + COMPLETE_WON], 'behind the title the stored records are shown');
  });
});

test('save: broken values count as nothing, disagreeing ones never pay twice, and a damaged file starts afresh', async () => {
  const c = circuitById('anam_outer_loop'), least = (c.lengthM / FASTEST) * 10;
  for (const bad of [undefined, null, NaN, Infinity, -5, 0, 1, least - 1, 1e9, '520', {}]) assert.equal(bestOf(c, bad), null, String(bad));
  assert.deepEqual([bestOf(c, 520.4), bestOf(c, Math.ceil(least))], [520, Math.ceil(least)]);
  assert.deepEqual([0, 1, 2, 3, 4, -1, 2.5, NaN, '3', null, undefined].map(savedStarsOf), [0, 1, 2, 3, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([12.9, -1, NaN, Infinity, '7', undefined, 1e12].map(earnedOf), [12, 0, 0, 0, 0, 0, 999_999_999]);
  assert.deepEqual([tenthsOf(52.04), tenthsOf(0), clockText(754), clockText(600)], [520, 1, '1:15.4', '1:00.0']);
  // A record of one tenth, three stars without a time, a time without its stars, and nonsense in all keys of the last one.
  const progress = { 'circuit.best.anam_outer_loop': 1, 'circuit.stars.chamsari_hospital_sprint': 3, 'circuit.best.beophu_winding_run': 400, 'circuit.best.ku_campus_grand_prix': 0.5, 'circuit.stars.ku_campus_grand_prix': 7, 'circuit.earned': 0.2, 'circuit.unknown': 4 };
  await withRig({ progress }, (r) => {
    assert.deepEqual(r.live.api.snapshot().circuits.map((q) => [q.best, q.stars]), [[null, 0], [null, 3], [400, 2], [null, 0]]);
    const run = (id: CircuitId, stars: number): number => { const n = r.own().length; r.carry(id, paceFor(circuitById(id), stars)); return r.own().slice(n).reduce((a, b) => a + b, 0); };
    assert.equal(run('chamsari_hospital_sprint', 3), 0, 'its stars were paid before');
    assert.equal(run('beophu_winding_run', 3), 3000, 'only the third star is new');
    assert.equal(run('anam_outer_loop', 1), 2500);
    // Values that no save could hold, put into the running game.
    Object.assign(r.progress(), { [bestKey('ku_campus_grand_prix')]: NaN, [starsKey('ku_campus_grand_prix')]: 'x', [EARNED_KEY]: -4 });
    assert.equal(run('ku_campus_grand_prix', 2), 5000);
    for (const [k, v] of Object.entries(r.stored().progress)) if (k.startsWith('circuit.')) assert.ok(Number.isFinite(v) && v >= 0, k + ' ' + v);
    assert.equal(r.stored().progress[EARNED_KEY], 5000);
  });
  const storage = new Map<string, string>();
  await withRig({ storage }, () => {});
  for (const k of storage.keys()) storage.set(k, '{broken');
  await withRig({ storage }, (r) => { assert.deepEqual([r.live.api.snapshot().totalStars, r.live.api.snapshot().title, r.live.blocked()], [0, null, 'mission'], 'the opening of a new game'); });
});

// ---- the map on screen, and the end of a game

test('map: starts are marked from afar, a race shows its next checkpoint and the way, and nothing stays behind', async () => {
  await withRig({}, (r) => {
    const { s } = r, ids = (): string[] => s.hud.markers.map((m) => m.id).filter((id) => id.startsWith('circuit:')), c = circuitById('ku_campus_grand_prix');
    r.go(...beside(c.start, 100, 0));
    assert.deepEqual(ids(), [], 'whoever walks has no use for them');
    r.seat('sedan', ...beside(c.start, 100, 0));
    assert.deepEqual(ids(), ['circuit:ku_campus_grand_prix']);
    assert.equal(s.hud.markers.find((m) => m.id === 'circuit:ku_campus_grand_prix')!.label, c.place + ' · ' + c.name);
    r.begin(c.id);
    r.loop.runTicks(2);
    assert.deepEqual(ids(), ['circuit:next'], 'the starts are gone during a race');
    assert.equal(s.hud.markers.find((m) => m.id === 'circuit:next')!.label, '체크포인트 1/8 · 고려대역');
    const way = s.hud.route!;
    near(gap([way[0]!.x, way[0]!.z], c.start.at), 0, 0.1, 'from the start');
    near(gap([way.at(-1)!.x, way.at(-1)!.z], c.checkpoints.at(-1)!.at), 0, 0.1, 'to the finish');
    assert.ok(way.every((p) => Number.isFinite(p.y)));
    r.live.controller!.cancel('reset');
    r.loop.runTicks(2);
    assert.deepEqual([ids(), s.hud.route], [[], null], 'here the start itself is in sight');
    r.go(...beside(c.start, 100, 0));
    assert.deepEqual(ids(), ['circuit:ku_campus_grand_prix'], 'after a race the map is as before');
    r.carry(c.id, 45, 300);
    const cut = s.hud.route!;
    assert.ok(cut.length < way.length && gap([cut[0]!.x, cut[0]!.z], c.start.at) > 60, 'the way behind the car is gone');
  });
});

test('life: reset and dispose in the middle of a race give every borrowed rule back, and it can begin again', async () => {
  await withRig({}, (r) => { r.begin(); assert.notEqual(DriftController.prototype.block, block); });
  assert.equal(DriftController.prototype.block, block, 'the drift zones have their own rule again');
  const r = await setup();
  try {
    const { traps } = r.game.sandbox, look = traps.tick;
    r.begin();
    assert.notEqual(traps.tick, look);
    assert.ok(r.s.hud.route);
    r.module.reset!(1);
    assert.deepEqual([r.live.race === null, r.live.controller === null, r.s.hud.route === null, traps.tick === look], [true, true, true, true]);
    const keys = r.s.input.pressed;
    r.loop.runTicks(3);
    r.begin();
    assert.notEqual(r.s.input.pressed, keys);
    r.module.dispose();
    r.module.dispose();
    assert.equal(r.s.input.pressed, keys, 'the keys are read as before');
    assert.ok(anamStreetCircuitsOf(r.s) === null);
    assert.equal(traps.tick, look);
    assert.equal(r.s.scene.children.some((o) => o.name === MODULE_NAME), false);
    // Without the module the map and the keys are those of the Game again.
    r.go(...beside(circuitById('anam_outer_loop').start, 0, 70));
    assert.deepEqual([r.prompt(), r.s.hud.markers.filter((m) => m.id.startsWith('circuit:'))], [null, []]);
    r.loop.runTicks(5);
    await r.module.init();
    await r.module.init();
    r.loop.runTicks(3);
    assert.equal(r.s.scene.children.filter((o) => o.name === MODULE_NAME).length, 1);
    const live = anamStreetCircuitsOf(r.s)!;
    r.at('beophu_winding_run');
    r.tap();
    assert.equal(live.race?.course.circuit.id, 'beophu_winding_run');
    assert.equal(createModule(r.s).name, 'anam_street_circuits');
  } finally { r.end(); }
});

test('sound: three ticks and a stamp for the start, one signal for every checkpoint, and a fanfare for stars', async () => {
  await withRig({}, (r) => {
    const heard: string[] = [], off = onCue((c, step) => { heard.push(c + step); }), c = circuitById('beophu_winding_run');
    try {
      r.carry(c.id, paceFor(c, 2));
      assert.ok(r.live.receipt, 'ended by ' + r.live.lastCancel);
      // The codex stamps a place that the player sees for the first time, on arrival.
      assert.deepEqual(heard.slice(heard.indexOf('tick0')), ['tick0', 'tick0', 'tick0', 'stamp0', 'snap1', 'snap2', 'snap3', 'snap4', 'snap5', 'snap6', 'relief2']);
      heard.length = 0;
      r.begin(c.id);
      r.live.controller!.cancel('offcourse');
      assert.deepEqual(heard, ['tick0', 'back0']);
    } finally { off(); }
  });
});

test('determinism: the same keys give the same tenths and the same gates', async () => {
  const laps: [number, number][] = [], shapes: Float32Array[] = [];
  for (let i = 0; i < 2; i++) await withRig({}, (r) => { const lap = drive(r, 'ku_campus_grand_prix', GOOD); laps.push([lap.seconds, lap.top]); shapes.push(r.live.gates.arch.geometry.getAttribute('position').array as Float32Array); });
  assert.deepEqual(laps[0], laps[1]);
  assert.deepEqual(shapes[0], shapes[1]);
  for (const f of readdirSync(ROOT + OWN)) assert.doesNotMatch(source(OWN + f), /Math\.random|Date\.now|performance\.now/, f);
});

// ---- the gates

test('gates: the posts stand behind the kerb, clear of trees, posts, walls and the way of the walkers', () => {
  const walks: [P2, P2][] = [];
  for (let e = 0; e < nav.edgeCount; e++) if (!(nav.edgesU[e * 8 + 5]! & NavEdgeFlag.Drive)) walks.push([node(nav.edgesU[e * 8]!), node(nav.edgesU[e * 8 + 1]!)]);
  for (const c of CIRCUITS) [c.start, ...c.checkpoints].forEach((g, i) => { for (const side of [-1, 1]) {
    const [x, z] = beside(g, 0, side * (g.width / 2 + POST_OFFSET_M)), what = c.id + ' gate ' + i + (side < 0 ? ' left' : ' right');
    assert.ok(kerbGap(x, z) - POST_REACH_M >= 0.15, what + ' stands ' + kerbGap(x, z).toFixed(2) + ' m from the road');
    assert.equal(world.buildingAt(x, z), null, what);
    for (const q of things) assert.ok(gap([q.x, q.z], [x, z]) >= 0.9, what + ' at a ' + q.id);
    // The starts stand there all the time. Half a person is 0.28 m wide.
    if (i === 0) { const d = Math.min(...walks.map(([a, b]) => segGap(x, z, a, b))) - POST_REACH_M; assert.ok(d >= 0.3, what + ' leaves ' + d.toFixed(2) + ' m to the middle of the way'); }
  } });
});

test('gates: sound triangles, feet in the ground, free height for a bus, and paint that follows the road', () => {
  const rows = [buildStarts(world), buildArches(world), buildVeils(world)] as const, gates = [CIRCUITS.map((c): Gate => c.start), CIRCUITS.flatMap((c): readonly Gate[] => c.checkpoints), CIRCUITS.flatMap((c): readonly Gate[] => c.checkpoints)] as const;
  assert.deepEqual(rows.map((r) => r.ends.length - 1), [4, 30, 30]);
  assert.ok(CLEAR_M >= 4.5 && CULL_DISTANCE_M === 140);
  assert.ok(rows.reduce((n, r) => n + r.ends.at(-1)!, 0) < 60_000, 'small buffers');
  rows.forEach(({ geometry, ends }, kind) => {
    const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
    for (const name of ['position', 'normal', 'color', 'glow', 'uv']) assert.ok([...geometry.getAttribute(name).array].every(Number.isFinite), name);
    assert.equal(p.count, ends.at(-1));
    for (let i = 0; i < n.count; i++) near(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)), 1, 1e-4, 'normal');
    gates[kind]!.forEach((g, k) => {
      const ground = world.ground(...g.at)!.y, half = g.width / 2 + POST_OFFSET_M + POST_REACH_M;
      let paint = 0, beam = 0, foot = 0, deepest = 0;
      for (let i = ends[k]!; i < ends[k + 1]!; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), right = (x - g.at[0]) * Math.cos(g.yaw) - (z - g.at[1]) * Math.sin(g.yaw), under = world.ground(x, z)!.y;
        assert.ok(Math.abs(right) <= half + 0.02, 'nothing sticks out to the side');
        if (kind === 2) continue;
        if (Math.abs(right) > g.width / 2) { if (y < under) { foot++; deepest = Math.max(deepest, under - y); } continue; }
        // Over the road there is only paint and, higher than any bus, the beam.
        if (y - under < 1) { near(y - under, PAINT_LIFT_M, 0.002, 'paint'); assert.ok(n.getY(i) > 0.9, 'paint faces the sky'); paint++; } else { assert.ok(y - under >= CLEAR_M - 0.6 && y >= ground + CLEAR_M - 0.01, 'only ' + (y - under).toFixed(2) + ' m of height'); beam++; }
      }
      if (kind < 2) near(deepest, FOOT_DEPTH_M, 0.05, 'the feet reach into the ground');
      if (kind < 2) assert.ok(paint > 100 && beam > 40 && foot > 4, paint + ' ' + beam + ' ' + foot);
    });
  });
});

const look = (r: Rig, x: number, z: number): void => { r.s.camera.position.set(x, 900, z); r.draw(); };

test('drawing: three draw calls at most, node materials, no light, shadow or collider, and the root at the origin', async () => {
  await withRig({}, (r) => {
    const { gates } = r.live, meshes = gates.root.children as Mesh[];
    assert.deepEqual([gates.root.name, ...gates.root.position.toArray(), gates.root.parent === r.s.scene, meshes.length, MAX_DRAW_CALLS], [MODULE_NAME, 0, 0, 0, true, 3, 3]);
    let lights = 0;
    gates.root.traverse((o) => { if (o instanceof Light) lights++; assert.equal(o.castShadow, false); });
    assert.equal(lights, 0);
    for (const m of meshes) { assert.ok(m instanceof Mesh); assert.equal((m.material as { isNodeMaterial?: boolean }).isNodeMaterial, true, m.name); }
    const { solid, veil } = createMaterials();
    assert.ok(solid.colorNode && solid.emissiveNode && veil.colorNode && veil.opacityNode);
    assert.deepEqual([veil.transparent, veil.depthWrite], [true, false]);
    let most = 0;
    for (const c of CIRCUITS) { look(r, ...c.start.at); assert.equal(gates.drawCalls, 1, c.id + ' waits'); r.begin(c.id); look(r, ...c.start.at); most = Math.max(most, gates.drawCalls); r.live.controller!.cancel('reset'); }
    assert.equal(most, 3);
    assert.deepEqual(r.colliders, []);
    for (const f of readdirSync(ROOT + OWN)) assert.doesNotMatch(source(OWN + f), /addStatic|addDynamic|addProxy|PointLight|SpotLight|castShadow = true|!important|fetch\(/, f);
  });
});

test('drawing: gates disappear 140 m away on the ground plane, and only the next checkpoint is drawn', async () => {
  await withRig({}, (r) => {
    const { gates } = r.live, bit = (id: CircuitId): number => 1 << CIRCUITS.findIndex((c) => c.id === id), [x, z] = circuitById('ku_campus_grand_prix').start.at;
    assert.equal(CULL_DISTANCE_M, 140);
    for (const [dx, dz, shown] of [[0, 0, true], [139.9, 0, true], [140.1, 0, false], [0, -139.9, true], [0, -140.1, false], [99, 99, false], [98.9, 98.9, true]] as const) { look(r, x + dx, z + dz); assert.equal(gates.shownStarts, shown ? bit('ku_campus_grand_prix') : 0, dx + ', ' + dz); assert.equal(gates.drawCalls, shown ? 1 : 0); }
    // Two starts lie near each other and are drawn with one call.
    look(r, -46, 169);
    assert.equal(gates.shownStarts, bit('anam_outer_loop') | bit('chamsari_hospital_sprint'));
    assert.equal(gates.starts.geometry.drawRange.count, buildStarts(world).ends[2]);
    look(r, NaN, 0);
    assert.equal(gates.drawCalls, 0);
    const { ends } = buildArches(world), first = CIRCUITS[0]!.checkpoints.length + CIRCUITS[1]!.checkpoints.length;
    r.carry('beophu_winding_run', 40, 160);
    const { next, course } = r.live.race!, g = course.circuit.checkpoints[next]!;
    assert.equal(next, 2);
    look(r, ...g.at);
    assert.deepEqual([gates.shownArch, gates.arch.geometry.drawRange, gates.veil.visible], [first + next, { start: ends[first + next], count: ends[first + next + 1]! - ends[first + next]! }, true]);
    look(r, ...beside(g, -141, 0));
    assert.deepEqual([gates.shownArch, gates.arch.visible, gates.veil.visible], [-1, false, false]);
    r.live.controller!.cancel('reset');
    look(r, ...g.at);
    assert.equal(gates.arch.visible, false, 'no arch without a race');
  });
});

test('drawing: a frame makes no objects, neither idle nor during a race, and dispose may come twice', async () => {
  await withRig({}, (r) => {
    const { gates } = r.live, frame = { tick: 0, frameDt: DT, alpha: 1 }, animate = r.module.frame!.animate!, ui = r.module.frame!.ui!, grown = (): number => {
      const lap = (): void => { for (let i = 0; i < 20_000; i++) { animate(frame); ui(frame); } };
      // The garbage collector may clear up in the middle of a stretch and hide what it cost, so the middle one of nine counts. The compiler works
      // beside the test and needs some rounds until it keeps numbers off the heap. Whatever really makes an object never comes to rest.
      let least = Infinity;
      for (let round = 0; round < 12 && least >= 100_000; round++) least = [...Array(9).keys()].map(() => { const heap = process.memoryUsage().heapUsed; lap(); return process.memoryUsage().heapUsed - heap; }).sort((p, q) => p - q)[4]!;
      return least;
    };
    const [x, z] = circuitById('ku_campus_grand_prix').start.at;
    r.s.camera.position.set(3000, 20, 3000);
    // One object of 16 bytes in every frame would be 320 000 bytes.
    assert.ok(grown() < 100_000, 'an idle frame far away makes objects');
    r.s.camera.position.set(x, 20, z);
    assert.ok(grown() < 100_000, 'an idle frame at a start makes objects');
    r.begin('ku_campus_grand_prix');
    assert.ok(grown() < 100_000, 'a frame of a race makes objects');
    assert.equal(gates.drawCalls, 3);
    assert.ok(gates.clock.x > 0, 'the light moves');
    let freed = 0;
    const count = (o: unknown): void => { (o as { addEventListener(t: string, f: () => void): void }).addEventListener('dispose', () => { freed++; }); };
    for (const m of [gates.starts, gates.arch, gates.veil]) count(m.geometry);
    for (const m of new Set([gates.starts.material, gates.arch.material, gates.veil.material])) count(m);
    gates.dispose();
    gates.dispose();
    gates.update(frame, { x, z }, null);
    assert.deepEqual([freed, gates.drawCalls, gates.root.children.length, gates.root.parent === null], [5, 0, 0, true]);
  });
});

// ---- the card

test('style: every rule starts at :where(.asc-root), in crimson #8b0029, ivory #f7f4ee and ink #1a1715, and the mouse goes through', () => {
  const selectors = [...ANAM_STREET_CIRCUITS_CSS.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(',')).map((q) => q.trim());
  assert.ok(selectors.length > 25);
  for (const q of selectors) assert.ok(q.startsWith(':where(.asc-root)'), q);
  for (const c of ['#8b0029', '#f7f4ee', '#1a1715', 'pointer-events: none']) assert.ok(ANAM_STREET_CIRCUITS_CSS.includes(c), c);
  for (const q of ['.adz-card', '.atd-card', '.ade-card', '.ast-card', '.crc-card', '.verdict', '.pa-dock', '.hud .tl > *', '.hud .bc > *']) assert.ok(NEIGHBOURS.split(',').includes(q), q);
  assert.deepEqual([degreesOf(0), degreesOf(Math.PI / 2), degreesOf(0.05), degreesOf(NaN)], [0, 90, 5, 0]);
  assert.deepEqual([metresText(204), metresText(99.6), metresText(7.2)], ['200 m', '100 m', '7 m']);
});

const touches = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });

test('layout: the card touches nothing of the HUD in any window, and leaves the road in sight', () => {
  // Boxes of the HUD as Chromium lays them out, from the tests of anam_drift_zones, and the largest size of the card itself.
  const screens: [number, number, number, number, Box[]][] = [
    [1280, 720, 390, 150, [box(23, 23, 368, 79), box(497, 23, 783, 107), box(927, 23, 1257, 210), box(23, 131, 368, 185), box(1107, 157, 1260, 247), box(409, 77, 871, 123)]],
    [1920, 1080, 470, 180, [box(27, 27, 442, 95), box(789, 27, 1131, 129), box(1496, 27, 1893, 251), box(1737, 257, 1898, 347), box(708, 86, 1212, 132)]],
    [1024, 640, 364, 142, [box(16, 16, 300, 110), box(392, 16, 632, 60), box(694, 16, 1008, 160)]],
  ];
  for (const [w, h, cw, ch, boxes] of screens) {
    const spot = placeCard(cw, ch, w, h, boxes);
    assert.ok(spot, w + ' x ' + h);
    const mine = box(spot.left, spot.top, spot.left + cw, spot.top + ch);
    for (const q of boxes) assert.equal(touches(mine, q), false, w + ': ' + JSON.stringify(q));
    assert.ok(mine.bottom <= h / 2);
  }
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
  getBoundingClientRect() { const left = parseFloat(this.style.left ?? '0'), top = parseFloat(this.style.top ?? '0'); return { left, top, right: left + 390, bottom: top + 150, width: 390, height: 150 }; }
  get text(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.text)).join(''); }
  set textContent(v: string) { this.writes++; this.children.splice(0, this.children.length, v); }
  all(cls: string): FakeElement[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...(c.classes.includes(cls) ? [c] : []), ...c.all(cls)])); }
}

test('page: help, countdown, clock, goals, checkpoints, a warning beside the course, the result, and nothing left', async () => {
  // The Game paints its street signs on canvases while it starts, so it starts before there is a page.
  await withRig({}, async (r) => {
    const names = ['document', 'window', 'getComputedStyle', 'innerWidth', 'innerHeight'] as const, had = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n)), head = new FakeElement('head'), host = new FakeElement('div');
    const state = { layer: false, others: [] as object[] }, win: { __anamStreetCircuits?: { snapshot(): StreetCircuitsSnapshot } } = {};
    const page = { head, body: host, createElement: (t: string) => new FakeElement(t), createElementNS: (_: string, t: string) => new FakeElement(t), getElementById: () => host, querySelector: () => (state.layer ? host : null), querySelectorAll: () => state.others };
    const values: unknown[] = [page, win, () => ({ visibility: 'visible', opacity: '1' }), 1280, 720], text = (cls: string): string => host.all(cls).map((e) => e.text).join('|');
    r.module.dispose();
    names.forEach((n, i) => { Object.defineProperty(globalThis, n, { value: values[i], configurable: true, writable: true }); });
    const mod = createAnamStreetCircuits(r.s), id = 'beophu_winding_run', c = circuitById(id), ui = (dt = DT): void => { mod.frame!.ui!({ tick: 0, frameDt: dt, alpha: 1 }); };
    // The loop of the rig drives the module of the page in the place of its own.
    for (const phase of ['script', 'sim', 'resolve'] as const) r.module.tick![phase] = (k) => { mod.tick![phase]!(k); };
    try {
      await mod.init();
      r.loop.runTicks(2);
      const live = anamStreetCircuitsOf(r.s)!, control = (): NonNullable<typeof live.controller> => live.controller!;
      ui(); assert.equal(host.children.length, 0, 'nothing far away from the starts');
      r.go(...c.start.at, c.start.yaw); ui();
      assert.deepEqual([text('asc-note'), text('asc-head')], [ON_FOOT_TEXT, c.name + '서킷 타임어택']);
      r.at(id); r.tap(); ui();
      assert.deepEqual([text('asc-clock'), text('asc-head'), text('asc-note')], ['3', c.name + '체크포인트 0/7', '']);
      assert.equal(text('asc-goals'), '★★★ 0:38.0★★ 0:42.0★ 0:48.0');
      assert.match(text('asc-next'), /^다음 · 북악산로 첫 굽이\d+ m$/);
      const card = host.all('asc-card')[0]!, clock = host.all('asc-clock')[0]!, { writes } = clock;
      assert.equal(card.style.left, '445px'); ui(); assert.equal(clock.writes, writes, 'an unchanged frame leaves the page alone');
      while (live.race!.countdownS > 0) r.loop.runTicks(1);
      r.loop.runTicks(6); ui(); assert.equal(text('asc-clock'), '출발!');
      control().cancel('reset'); ui(); assert.equal(host.children.length, 0, 'a race that ends takes its card along');
      r.at(id); r.tap(); while (live.race!.countdownS > 0) r.loop.runTicks(1);
      const race = live.race as { t: number; next: number; offS: number } & NonNullable<typeof live.race>;
      race.t = 40.06; race.next = 6; ui();
      assert.deepEqual([text('asc-clock'), host.all('gone').map((e) => e.text), host.all('on').length], ['0:40.0', ['★★★ 0:38.0'], 6]);
      assert.match(text('asc-next'), /^결승 · 종암로 방면 결승선/);
      race.offS = 1.2; ui();
      assert.match(text('asc-next'), /^코스를 벗어났습니다 · 3초 안에 복귀/); assert.equal(host.all('asc-card')[0]!.dataset.off, 'true');
      // A notice opens above, and the card makes room, or waits unseen when there is none.
      state.others = [{ classList: { contains: () => false }, getBoundingClientRect: () => ({ ...box(409, 20, 871, 123), width: 462, height: 103 }) }]; ui(0.25);
      assert.equal(touches(host.all('asc-card')[0]!.getBoundingClientRect(), box(409, 20, 871, 123)), false);
      state.others = [{ classList: { contains: () => false }, getBoundingClientRect: () => ({ ...box(0, 0, 1280, 720), width: 1280, height: 720 }) }]; ui(0.25);
      assert.equal(host.all('asc-card')[0]!.style.visibility, 'hidden'); state.others = []; ui(0.25); assert.equal(host.all('asc-card')[0]!.style.visibility, '');
      r.s.hud.screen = 'map'; ui(); assert.equal(host.all('asc-root')[0]!.hidden, true, 'not over the map'); r.s.hud.screen = 'playing';
      state.layer = true; control().resolve(DT); assert.equal(live.lastCancel, 'layer', 'the photo mode ends a race'); state.layer = false; ui();
      // The finish.
      r.carry(id, 37);
      assert.ok(live.receipt, 'ended by ' + live.lastCancel);
      ui();
      assert.deepEqual([text('asc-head'), text('asc-stars'), text('asc-line')], [c.name + '완주', '★★★', '최고 기록 · 별 3개 달성']); assert.match(text('asc-foot'), /^모은 별 3\/12\+₩8,000$/);
      assert.equal(win.__anamStreetCircuits!.snapshot().circuits[2]!.best, live.receipt!.tenths); assert.throws(() => { (win.__anamStreetCircuits as { snapshot: unknown }).snapshot = null; }, TypeError);
      r.go(0, 60); r.run(RESULT_S); ui(); assert.equal(host.children.length, 0, 'gone after seven seconds');
      mod.dispose(); mod.dispose();
      assert.equal(head.children.length + host.children.length, 0); assert.equal('__anamStreetCircuits' in win, false);
    } finally {
      mod.dispose();
      names.forEach((n, i) => { const d = had[i]; if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as Record<string, unknown>)[n]; });
    }
  });
});

// ---- the wiring

test('wiring: the patch adds one import and one entry right after anamDriftZones, and the group to both lists of the warm-up', () => {
  const patch = source(PATCH), files = ['src/app/modules.ts', 'src/render/detail_warmup.ts'], lines = (sign: string): string[] => patch.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map((l) => l.slice(1));
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), files);
  const added = lines('+'), removed = lines('-');
  assert.deepEqual([added.length, removed.length], [4, 2]);
  assert.equal(added[0], "import { createModule as anamStreetCircuits } from '../gameplay/anam_street_circuits/module.ts';");
  assert.equal(added[1], removed[0]!.replace('anamDriftZones, ', 'anamDriftZones, anamStreetCircuits, '));
  assert.equal(added[2], "  ['anam_street_circuits', always],");
  assert.equal(added[3], removed[1]!.replace("'anam_drift_zones', ", "'anam_drift_zones', 'anam_street_circuits', "));
  const wired = source(files[0]!).includes(added[0]!), folder = mkdtempSync(join(tmpdir(), 'circuits-'));
  try {
    for (const f of files) { mkdirSync(join(folder, f, '..'), { recursive: true }); writeFileSync(join(folder, f), source(f)); }
    if (!wired) execFileSync('git', ['apply', ROOT + PATCH], { cwd: folder, stdio: 'pipe', env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
    const [modules, warmup] = files.map((f) => readFileSync(join(folder, f), 'utf8')) as [string, string];
    assert.match(modules, /^export const MODULES.*\banamSpeedTraps, (?:\w+, )*anamDriftZones, anamStreetCircuits, (?:\w+, )*photoChallenge, /m);
    assert.equal(modules.split('anamStreetCircuits').length, 3);
    assert.match(warmup, /\['anam_street_circuits', always\]/);
    assert.match(warmup.slice(warmup.indexOf('REVEALED_TOGETHER: ')), /'anam_street_circuits'/);
    assert.equal(warmup.split("'anam_street_circuits'").length, 3);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('stands: the taxi stands and the starts never offer E at the same place', () => {
  for (const q of STANDS) for (const c of CIRCUITS) assert.ok(gap(q.at, c.start.at) > 40, q.id + ' and ' + c.id);
});
