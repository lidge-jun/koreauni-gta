/** GameModule campus_clocks against the real map, the modules around it, the furniture of the city generator and a strict fake of Web Audio. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { allHabitatSpots } from '../../src/actors/campus_animals/catalog.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { computeClockTowerAudibility } from '../../src/audio/campus_ambience/zones.ts';
import { radioState } from '../../src/audio/cues.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { BED_DEPTH, BED_GAP, bedsOf, beforeDoor, EXTENT, furnitureOf, signalsOf } from '../../src/city/props/furniture.ts';
import { campusLamps, polesOf } from '../../src/city/props/lanterns.ts';
import { shrubsOf, treesOf } from '../../src/city/props/plants.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { HudState } from '../../src/contracts/hud.ts';
import type { GameModule, ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { createModule as anamSpeedTraps } from '../../src/gameplay/anam_speed_traps/module.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { BOARD_RADIUS_M, STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS, SPRINT } from '../../src/gameplay/campus_sports/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { ALLEY_SITES, EXTENTS as ALLEY_EXTENTS } from '../../src/places/anam_alley_craft/sites.ts';
import { createModule as anamFoodStalls } from '../../src/places/anam_food_stalls/module.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { FLEET_SITES, VEHICLES } from '../../src/places/anam_parked_fleet/sites.ts';
import { createModule as campusBoards } from '../../src/places/campus_boards/module.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import {
  ANSWER_DELAY_S, BELL_LEVEL, BELL_PARTIALS, BellEngine, buildBody, buildDial, buildHourHand, buildMinuteHand, CHIME_RADIUS_M, CHIME_SOURCES, chimeFalloff,
  CLOCK_HEIGHT_M, CLOCK_SITES, CampusClocksSystem, createCampusClocks, createModule, CULL_DISTANCE_M, DIAL_NAME, DIAL_PX, DIAL_Y_M, DIAL_Z_M, dialGlow,
  FOUNDATION_M, FULL_HOURS, GLOW_NIGHT, HEAD_ROOM_M, hourAngle, HourTracker, MAX_DRAW_CALLS, MAX_RELIEF_M, MAX_STEP_MIN, MIN_GAP_S, MIN_PASSAGE_M,
  MIN_PATH_CLEARANCE_M, minuteAngle, MODULE_NAME, nearestSource, NIGHT_START, NUMERALS, pealOf, PLINTH_HALF_M, ringSeconds, wrapMinutes,
} from '../../src/places/campus_clocks/index.ts';
import type { CampusClocksModule, ChimeAudioContext, ClockSite } from '../../src/places/campus_clocks/index.ts';
import { CHEER_SPOT, CHEER_STAGE, GARLAND_SPANS } from '../../src/places/campus_festival/sites.ts';
import { createModule as campusFestival } from '../../src/places/campus_festival/module.ts';
import { createModule as campusFlora } from '../../src/places/campus_flora/module.ts';
import { createModule as campusLivingFx } from '../../src/places/campus_living_fx/module.ts';
import { createModule as campusMonuments } from '../../src/places/campus_monuments/module.ts';
import { createModule as campusTerraces } from '../../src/places/campus_terraces/module.ts';
import { WorldClearanceIndex } from '../../src/places/landmark_craft/clearance.ts';
import { createModule as landmarkCraft } from '../../src/places/landmark_craft/module.ts';
import { createModule as nightCampus } from '../../src/places/night_campus/module.ts';
import { createModule as scienceBeophuCraft } from '../../src/places/science_beophu_craft/module.ts';
import { createModule as waterCraft } from '../../src/places/water_craft/module.ts';
import { file, world } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, ROOT), 'utf8');
const json = (rel: string): unknown => JSON.parse(text('public/content/' + rel + '.json'));
const index = new WorldClearanceIndex(world);
const DEG = Math.PI / 180;

// ---- geometry of the map, written out here so that the module does not check itself

type P2 = readonly [x: number, z: number];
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
/** 0 inside the ring. */
const ringDistance = (x: number, z: number, ring: readonly P2[]): number =>
  inRing(x, z, ring) ? 0 : ring.reduce((d, a, i) => Math.min(d, segmentDistance(x, z, a, ring[(i + 1) % ring.length]!)), Infinity);
const pointOf = (s: ClockSite, u: number, v: number): P2 => [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
/** Grid over the plinth, 0.1 m apart, edges included. */
const PLANS = new Map(CLOCK_SITES.map((s) => [s.id, Array.from({ length: 121 }, (_, i) => pointOf(s, ((i % 11) / 5 - 1) * PLINTH_HALF_M, (Math.floor(i / 11) / 5 - 1) * PLINTH_HALF_M))]));
const planOf = (s: ClockSite): readonly P2[] => PLANS.get(s.id)!;
/** Distance from a point to the plinth; 0 inside. */
function toPlinth(s: ClockSite, x: number, z: number): number {
  const dx = x - s.x;
  const dz = z - s.z;
  const u = Math.abs(dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw));
  const v = Math.abs(dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw));
  return Math.hypot(Math.max(0, u - PLINTH_HALF_M), Math.max(0, v - PLINTH_HALF_M));
}
const keepAway = (what: string, x: number, z: number, free = MIN_PASSAGE_M): void => {
  for (const s of CLOCK_SITES) {
    const d = toPlinth(s, x, z);
    assert.ok(d >= free, s.id + ' is ' + d.toFixed(2) + ' m from ' + what);
  }
};
interface Way { readonly a: P2; readonly b: P2; readonly half: number }
const waysOf = (list: typeof file.roads): Way[] => list.flatMap((r) => r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, half: r.width / 2 })));
const wayDistance = (s: ClockSite, ways: readonly Way[]): number => {
  let least = Infinity;
  for (const w of ways) if (segmentDistance(s.x, s.z, w.a, w.b) < w.half + 15) for (const [x, z] of planOf(s)) least = Math.min(least, segmentDistance(x, z, w.a, w.b) - w.half);
  return least;
};

// ---- Web Audio without a browser. It refuses every number that a browser would refuse and works out the value of a parameter at any time.

const finite = (v: number, what: string): number => { assert.ok(typeof v === 'number' && Number.isFinite(v), what + ' ' + v); return v; };
class Param {
  #base: number;
  #events: { type: 'set' | 'linear' | 'exp'; v: number; t: number }[] = [];
  readonly #audio: FakeAudio;
  constructor(audio: FakeAudio, v: number) { this.#audio = audio; this.#base = v; }
  get value(): number { return this.at(this.#audio.currentTime); }
  set value(v: number) { this.#base = finite(v, 'value'); this.#audio.writes++; }
  #add(type: 'set' | 'linear' | 'exp', v: number, t: number): void {
    finite(v, type);
    assert.ok(finite(t, 'time') >= 0);
    if (type === 'exp') assert.ok(v > 0, 'exponential ramp to ' + v);
    this.#audio.writes++;
    this.#events.push({ type, v, t });
    this.#events.sort((a, b) => a.t - b.t);
  }
  setValueAtTime(v: number, t: number): void { this.#add('set', v, t); }
  linearRampToValueAtTime(v: number, t: number): void { this.#add('linear', v, t); }
  exponentialRampToValueAtTime(v: number, t: number): void { this.#add('exp', v, t); }
  cancelScheduledValues(t: number): void { finite(t, 'cancel'); this.#events = this.#events.filter((e) => e.t < t); }
  at(t: number): number {
    let v = this.#base;
    let from = 0;
    for (const e of this.#events) {
      if (e.t <= t) { v = e.v; from = e.t; continue; }
      const k = (t - from) / (e.t - from);
      if (e.type === 'linear') return v + (e.v - v) * k;
      if (e.type === 'exp' && v > 0) return v * (e.v / v) ** k;
      return v;
    }
    return v;
  }
}
type Kind = 'gain' | 'filter' | 'oscillator' | 'panner' | 'speakers';
class Node {
  readonly outs = new Set<Node>();
  readonly gain: Param; readonly frequency: Param; readonly Q: Param; readonly pan: Param;
  readonly kind: Kind;
  type = '';
  onended: (() => void) | null = null;
  started = -1;
  stopped = Infinity;
  dropped = false;
  constructor(audio: FakeAudio, kind: Kind) {
    this.kind = kind;
    this.gain = new Param(audio, 1); this.frequency = new Param(audio, 440); this.Q = new Param(audio, 1); this.pan = new Param(audio, 0);
  }
  connect(n: Node): void { this.outs.add(n); }
  disconnect(): void { this.outs.clear(); this.dropped = true; }
  start(t = 0): void { assert.ok(this.started < 0 && finite(t, 'start') >= 0); this.started = t; }
  stop(t = 0): void { assert.ok(this.started >= 0 && finite(t, 'stop') >= 0); this.stopped = Math.min(this.stopped, t); }
}
class FakeAudio {
  currentTime = 0;
  readonly sampleRate = 48000;
  state: AudioContextState = 'running';
  writes = 0;
  resumes = 0;
  closed = 0;
  /** The browser holds the sound back. */
  blocked = false;
  readonly nodes: Node[] = [];
  readonly destination = new Node(this, 'speakers');
  #make(kind: Kind): Node { const n = new Node(this, kind); this.nodes.push(n); return n; }
  createGain(): Node { return this.#make('gain'); }
  createBiquadFilter(): Node { return this.#make('filter'); }
  createOscillator(): Node { return this.#make('oscillator'); }
  createStereoPanner(): Node { return this.#make('panner'); }
  async resume(): Promise<void> { this.resumes++; if (!this.blocked) this.state = 'running'; }
  async suspend(): Promise<void> { this.state = 'suspended'; }
  async close(): Promise<void> { this.closed++; this.state = 'closed'; }
  pass(s: number): void { if (this.state === 'running') this.currentTime += s; }
  get port(): ChimeAudioContext { return this as unknown as ChimeAudioContext; }
  get bells(): Node[] { return this.nodes.filter((n) => n.kind === 'oscillator' && !n.dropped); }
  /** Loudest possible sum at the speakers right now. */
  get output(): number {
    const path = (n: Node): number => n === this.destination ? 1 : [...n.outs].reduce((sum, o) => sum + (o.kind === 'gain' ? o.gain.value : 1) * path(o), 0);
    return this.bells.filter((n) => n.started <= this.currentTime && n.stopped > this.currentTime).reduce((sum, n) => sum + path(n), 0);
  }
}

// ---- a game without a browser

interface Harness {
  readonly services: Services; readonly scene: Scene; readonly camera: PerspectiveCamera; readonly hud: HudState; readonly physicsCalls: string[];
  readonly environment: { clockMinutes: number; night: number; rain: number; wetness: number; weather: string };
  readonly player: { position: { x: number; y: number; z: number }; vehicle: number | null; archetype: string }; ride: string | null;
}
function harness(x = CLOCK_SITES[0]!.x, z = CLOCK_SITES[0]!.z + 6): Harness {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 2000);
  camera.position.set(x, 20, z);
  const environment = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0 };
  const physicsCalls: string[] = [];
  const physics = new Proxy({}, { get: (_t, name) => () => { physicsCalls.push(String(name)); return 1; } });
  const assets = { has: () => false, all: () => [], entry: () => { throw new Error('no entry'); }, load: async () => { throw new Error('no file'); }, release() {} };
  const quiet = new Proxy({}, { get: () => () => () => undefined });
  const save = { read: () => ({ status: 'empty' }), write() {}, clear() {} };
  const hud = emptyHud();
  hud.screen = 'playing';
  const player = { position: { x, y: world.terrainHeight(Number.isFinite(x) ? x : 0, Number.isFinite(z) ? z : 0), z }, vehicle: null, archetype: 'player' };
  const h: Harness = { scene, camera, environment, hud, physicsCalls, player, ride: null, services: null as unknown as Services };
  const entities = { playerId: 1, get: (id: number) => (id === 1 ? player : id === 2 && h.ride ? { archetype: h.ride } : null) };
  (h as { services: Services }).services = { world, scene, camera, environment, physics, assets, save, events: quiet, input: quiet, hud, entities, random: () => () => 0.5 } as unknown as Services;
  return h;
}
const FRAME = { frameDt: 1 / 60, alpha: 1, tick: 1 };
const draw = (m: GameModule): void => { m.frame!.stream!(FRAME); m.frame!.animate!(FRAME); };
async function started(h: Harness): Promise<CampusClocksModule> {
  const m = createCampusClocks(h.services, { createContext: () => null });
  await m.init();
  return m;
}
interface Playing extends Harness {
  readonly m: CampusClocksModule; readonly audio: FakeAudio;
  /** Lets the game run for real seconds; the clock goes one minute a second, as in the game. */
  run(seconds: number, dt?: number): Promise<void>;
  to(x: number, z: number): void;
}
async function playing(o: { x?: number; z?: number; clock?: number } = {}): Promise<Playing> {
  const h = harness(o.x, o.z);
  const audio = new FakeAudio();
  const m = createCampusClocks(h.services, { createContext: () => audio.port, startImmediately: true });
  await m.init();
  h.environment.clockMinutes = o.clock ?? 599;
  const run = async (seconds: number, dt = 1 / 30): Promise<void> => {
    for (let t = 0; t < seconds - 1e-9; t += dt) {
      if (h.hud.screen === 'playing' || h.hud.screen === 'phone') h.environment.clockMinutes = (h.environment.clockMinutes + dt) % 1440;
      audio.pass(dt);
      m.frame!.ui!({ ...FRAME, frameDt: dt });
      if (audio.state !== 'running') await Promise.resolve();
    }
  };
  const to = (x: number, z: number): void => { Object.assign(h.player.position, { x, y: world.terrainHeight(x, z), z }); h.camera.position.set(x, 20, z); };
  m.frame!.ui!(FRAME);
  return Object.assign(h, { m, audio, run, to });
}
const [GATE, , , HANA] = CLOCK_SITES as readonly [ClockSite, ClockSite, ClockSite, ClockSite];

// ---- places

test('01. campus_clocks is one group at the origin and init() is idempotent', async () => {
  const h = harness();
  const m = createModule(h.services) as CampusClocksModule;
  assert.equal(m.name, 'campus_clocks');
  assert.equal(MODULE_NAME, m.name);
  await m.init();
  await m.init();
  const groups = h.scene.children.filter((c) => c.name === MODULE_NAME);
  assert.equal(h.scene.children.length, 1);
  assert.equal(groups.length, 1);
  assert.deepEqual([...groups[0]!.position.toArray(), ...groups[0]!.scale.toArray()], [0, 0, 0, 1, 1, 1]);
  assert.equal(m.system!.placements.length, 4, 'every clock finds its ground');
  m.dispose();
});

test('02. one clock each at 정문, 중앙광장, 민주광장 and 하나스퀘어, on the campus', () => {
  assert.deepEqual(CLOCK_SITES.map((s) => s.id), ['main_gate', 'central_plaza', 'minju_plaza', 'hana_square']);
  const ring = (id: ClockSite['id']): readonly P2[] => ({
    main_gate: file.buildings.find((b) => b.id === '944932586')!.ring as readonly P2[],
    central_plaza: file.holes.find((q) => q.id === 'central_plaza')!.ring as readonly P2[],
    minju_plaza: [[-95, 105]] as readonly P2[],
    hana_square: file.areas.find((a) => a.name === 'Hana Square 광장')!.ring as readonly P2[],
  })[id];
  const most = { main_gate: 15, central_plaza: 20, minju_plaza: 32, hana_square: 5 };
  for (const s of CLOCK_SITES) {
    const d = ringDistance(s.x, s.z, ring(s.id));
    assert.ok(d <= most[s.id], s.id + ' is ' + d.toFixed(1) + ' m away');
    assert.ok(index.onCampus(s.x, s.z), s.id + ' is off the campus');
  }
});

test('03. no plinth stands in or within the passage of a building outline', () => {
  let least = Infinity;
  for (const s of CLOCK_SITES) for (const b of file.buildings) {
    if (Math.abs(b.ring[0]![0] - s.x) > 200 || Math.abs(b.ring[0]![1] - s.z) > 200) continue;
    for (const [x, z] of planOf(s)) {
      assert.equal(world.buildingAt(x, z), null, s.id);
      const d = ringDistance(x, z, b.ring as readonly P2[]);
      least = Math.min(least, d);
      assert.ok(d >= MIN_PASSAGE_M, s.id + ' is ' + d.toFixed(2) + ' m from ' + (b.name ?? b.id));
    }
  }
  assert.ok(least < 30, 'the check must have met walls');
});

test('04. every plinth keeps 1.8 m from the kerb of every drivable road and stays off raised pavements', () => {
  const drive = waysOf(file.roads.filter((r) => r.drive));
  const ix = new CityIndex(cityData(world, []));
  for (const s of CLOCK_SITES) {
    const d = wayDistance(s, drive);
    assert.ok(d >= MIN_PASSAGE_M, s.id + ' is ' + d.toFixed(2) + ' m from a kerb');
    assert.ok(index.boxRoadEdgeDistance(s.x, s.z, PLINTH_HALF_M, PLINTH_HALF_M, s.yaw) >= MIN_PASSAGE_M, s.id);
    for (const [x, z] of planOf(s)) assert.equal(ix.onSidewalk(x, z), false, s.id + ' would sink into a raised pavement');
  }
});

test('05. clocks stand beside a footpath, never on it, and 1.8 m from stairs', () => {
  const foot = waysOf(file.roads.filter((r) => !r.drive && !r.tunnel));
  const stairs = waysOf(file.roads.filter((r) => r.kind === 'steps'));
  for (const s of CLOCK_SITES) {
    const d = wayDistance(s, foot);
    assert.ok(d >= MIN_PATH_CLEARANCE_M && d <= 5, s.id + ' is ' + d.toFixed(2) + ' m from the next footpath');
    assert.ok(wayDistance(s, stairs) >= MIN_PASSAGE_M, s.id + ' stands at a stair');
  }
});

test('06. no plinth comes close to a terrain hole, water, sports ground or car park', () => {
  const wet = file.areas.filter((a) => /water|river|fountain/.test(a.kind));
  const taken = file.areas.filter((a) => /pitch|track|parking|bleachers|construction|sand|fitness/.test(a.kind));
  assert.ok(wet.length >= 6 && file.holes.length >= 10 && taken.length > 40);
  for (const s of CLOCK_SITES) for (const [x, z] of planOf(s)) {
    for (const q of [...file.holes, ...wet, ...taken]) assert.ok(ringDistance(x, z, q.ring as readonly P2[]) >= MIN_PASSAGE_M, s.id + ' at ' + q.id);
    const g = world.ground(x, z);
    assert.ok(g && !['water', 'indoor', 'stairs', 'asphalt'].includes(g.surface), s.id + ' stands on ' + g?.surface);
  }
});

test('07. every foundation closes the gap to the ground and no plinth is buried', () => {
  const sys = new CampusClocksSystem({ scene: new Scene(), world });
  for (const { site, y } of sys.placements) {
    const heights = planOf(site).map(([x, z]) => world.ground(x, z)!.y);
    const top = Math.max(...heights);
    assert.ok(top - Math.min(...heights) <= MAX_RELIEF_M, site.id + ' stands on a slope of ' + (top - Math.min(...heights)).toFixed(3) + ' m');
    assert.ok(Math.abs(y - top) < 0.02, site.id);
    assert.ok(y - FOUNDATION_M < Math.min(...heights) - 0.1, site.id + ' floats');
  }
  sys.dispose();
});

test('08. entrances stay free: no clock before a door of the city or of a landmark, nor on a floor that a landmark lays', async () => {
  const ix = new CityIndex(cityData(world, []));
  for (const s of CLOCK_SITES) assert.equal(beforeDoor(ix, s.x, s.z, PLINTH_HALF_M * Math.SQRT2), false, s.id);
  interface Site { origin: number[]; yaw: number; floors?: { id: string; ring: number[][] }[]; anchors?: { id: string; kind: string; position: number[] }[] }
  const sites: Site[] = [];
  const dig = (o: unknown, depth: number): void => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    const q = o as Partial<Site>;
    if (Array.isArray(q.origin) && typeof q.yaw === 'number') sites.push(q as Site);
    else for (const v of Object.values(o)) dig(v, depth + 1);
  };
  const places = new URL('src/places/', ROOT);
  for (const d of readdirSync(places)) {
    const dir = new URL(d + '/generated/', places);
    if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith('.ts')) dig({ ...(await import(new URL(f, dir).href) as object) }, 0);
  }
  let floors = 0;
  let doors = 0;
  for (const q of sites) {
    const [sin, cos] = [Math.sin(q.yaw), Math.cos(q.yaw)];
    const map = (x: number, z: number): P2 => [q.origin[0]! + x * cos + z * sin, q.origin[2]! - x * sin + z * cos];
    for (const f of q.floors ?? []) {
      floors++;
      const ring = f.ring.map(([x, z]) => map(x!, z!));
      for (const s of CLOCK_SITES) if (Math.abs(ring[0]![0] - s.x) < 150) assert.ok(ringDistance(s.x, s.z, ring) > PLINTH_HALF_M * Math.SQRT2, s.id + ' stands on ' + f.id);
    }
    for (const a of q.anchors ?? []) {
      if (a.kind === 'door') doors++;
      keepAway('anchor ' + a.id, ...map(a.position[0]!, a.position[2]!));
    }
  }
  assert.ok(sites.length >= 20 && floors > 1000 && doors > 10, [sites.length, floors, doors].join(' '));
});

test('09. benches, racks, bins, boards, beds, trees, lamps, signals and bus stops leave the passage free', () => {
  const ix = new CityIndex(cityData(world, []));
  const seen: Record<string, number> = {};
  const keep = (what: string, x: number, z: number, free?: number): void => {
    seen[what] = (seen[what] ?? 0) + 1;
    keepAway(what, x, z, free);
  };
  for (const key of new Set(CLOCK_SITES.flatMap((s) => [-14, 0, 14].flatMap((a) => [-14, 0, 14].map((b) => chunkOf(s.x + a, s.z + b)))))) {
    for (const p of furnitureOf(ix, key)) {
      const [half, deep] = EXTENT[p.kind];
      for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) {
        keep(p.kind, p.x + u * half * Math.cos(p.yaw) + v * deep * Math.sin(p.yaw), p.z - u * half * Math.sin(p.yaw) + v * deep * Math.cos(p.yaw));
      }
    }
    // A crown would hide the dials.
    for (const t of treesOf(ix, key)) keep('tree', t.x, t.z, 2.5);
    for (const q of shrubsOf(ix, key)) keep('shrub', q[0], q[2], 0.7);
    for (const q of signalsOf(ix, key)) keep('signal', q.x, q.z);
    for (const b of bedsOf(ix, key)) for (let u = b.u0; u <= b.u1; u += 0.5) {
      const w = BED_GAP + BED_DEPTH;
      keep('bed', b.f.x + b.f.rx * u + b.f.nx * w, b.f.z + b.f.rz * u + b.f.nz * w);
    }
  }
  for (const p of campusLamps(ix)) keep('lamp', p.x, p.z);
  for (const r of ix.data.roads) for (const p of polesOf(ix, r)) keep('pole', p.x, p.z);
  for (const p of world.points) if (p.kind !== 'crossing') keep(p.kind, p.position.x, p.position.z);
  for (const kind of ['bench', 'tree', 'lamp', 'shrub']) assert.ok(seen[kind]! > 0, 'the check never met a ' + kind);
});

test('10. every E spot, mission mark, job, badge, board, food stall, shuttle stop, alley prop, parked car and festival stage stays free', () => {
  let found = 0;
  const walk = (o: unknown, where: string): void => {
    const spot = (x: unknown, z: unknown): void => { if (typeof x === 'number' && typeof z === 'number') { found++; keepAway(where, x, z, 1.8); } };
    if (Array.isArray(o)) {
      if (o.length === 2) spot(o[0], o[1]);
      for (const v of o) walk(v, where);
    } else if (o && typeof o === 'object') {
      const { x, z } = o as { x?: unknown; z?: unknown };
      spot(x, z);
      for (const [k, v] of Object.entries(o)) walk(v, where + '.' + k);
    }
  };
  for (const d of ['story', 'side']) for (const n of json(d + '/index') as string[]) walk(json(d + '/' + n), n);
  for (const n of ['activities', 'ku_activities', 'map', 'opening', 'events/world_events']) walk(json(n), n);
  walk([allInteractionPoints(), allHabitatSpots()], 'E spot');
  walk([JOB_SPOTS, PRESS_SITES, SPORT_SPOTS, SPRINT, TIGER_BADGES], 'gameplay');
  walk([BOARD_SITES, CHEER_SPOT, GARLAND_SPANS], 'props');
  for (const q of STALL_SITES) keepAway('food stall ' + q.id, q.x, q.z, Math.hypot(q.halfW, q.halfD) + MIN_PASSAGE_M);
  for (const q of STOPS) keepAway('shuttle stop ' + q.id, q.at[0], q.at[1], BOARD_RADIUS_M);
  for (const q of ALLEY_SITES) keepAway('alley prop ' + q.id, q.x, q.z, Math.hypot(ALLEY_EXTENTS[q.kind].halfW, ALLEY_EXTENTS[q.kind].halfD) + MIN_PASSAGE_M);
  for (const q of FLEET_SITES) keepAway('parked ' + q.id, q.x, q.z, VEHICLES[q.kind].length / 2 + MIN_PASSAGE_M);
  keepAway('cheer stage', CHEER_STAGE.x, CHEER_STAGE.z, Math.hypot(CHEER_STAGE.halfW, CHEER_STAGE.halfD) + MIN_PASSAGE_M);
  assert.ok(found > 500, String(found));
});

test('11. nothing that twelve neighbouring modules draw up to 5 m above the ground comes within 1.8 m', async () => {
  const modules: readonly (readonly [string, ModuleFactory])[] = [
    ['campus_boards', campusBoards], ['campus_monuments', campusMonuments], ['campus_terraces', campusTerraces], ['campus_festival', campusFestival],
    ['landmark_craft', landmarkCraft], ['campus_flora', campusFlora], ['science_beophu_craft', scienceBeophuCraft], ['water_craft', waterCraft],
    ['campus_living_fx', campusLivingFx], ['night_campus', nightCampus], ['anam_food_stalls', anamFoodStalls],
    ['anam_speed_traps', anamSpeedTraps],
  ];
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const;
  const m = new Matrix4();
  for (const [name, create] of modules) {
    const h = harness(Number.NaN, Number.NaN);
    const mod = create(h.services);
    await mod.init();
    h.scene.updateMatrixWorld(true);
    let triangles = 0;
    h.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry;
      const at = g.getAttribute('position');
      const list = g.index;
      // Culling must not hide anything from this test.
      const many = o instanceof InstancedMesh ? o.instanceMatrix.count : 1;
      for (let i = 0; i < many; i++) {
        if (o instanceof InstancedMesh) m.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld);
        else m.copy(o.matrixWorld);
        for (let k = 0; k + 2 < (list?.count ?? at.count); k += 3) {
          corners.forEach((v, j) => v.fromBufferAttribute(at, list ? list.getX(k + j) : k + j).applyMatrix4(m));
          triangles++;
          const [a, b, c] = corners;
          const size = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
          if (!CLOCK_SITES.some((s) => Math.hypot(a.x - s.x, a.z - s.z) < size + 4)) continue;
          const n = Math.max(1, Math.ceil(size / 0.25));
          for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
            const w = n - u - v;
            const x = (a.x * u + b.x * v + c.x * w) / n;
            const z = (a.z * u + b.z * v + c.z * w) / n;
            const over = (a.y * u + b.y * v + c.y * w) / n - world.terrainHeight(x, z);
            if (over < 5) keepAway(o.name + ' of ' + name, x, z);
          }
        }
      }
    });
    assert.ok(triangles > 100, name + ' drew ' + triangles + ' triangles');
    mod.dispose();
  }
});

test('12. people pass on every side: 1.8 m of open, walkable ground around each plinth and head room below the drum', () => {
  for (const s of CLOCK_SITES) {
    let samples = 0;
    for (let a = 0; a < 72; a++) for (const r of [0.3, 0.8, 1.3, 1.8]) {
      const [c, q] = [Math.cos(a * 5 * DEG), Math.sin(a * 5 * DEG)];
      const edge = PLINTH_HALF_M / Math.max(Math.abs(c), Math.abs(q)) + r;
      const [x, z] = pointOf(s, c * edge, q * edge);
      if (toPlinth(s, x, z) > MIN_PASSAGE_M) continue;
      samples++;
      assert.equal(world.buildingAt(x, z), null, s.id);
      assert.ok(index.roadEdgeDistance(x, z) > 0, s.id + ' forces people onto the road');
      const g = world.ground(x, z);
      assert.ok(g && g.surface !== 'water' && g.surface !== 'stairs', s.id + ' has no way past it');
      const [ix, iz] = pointOf(s, c * (edge - 0.3), q * (edge - 0.3));
      assert.ok(Math.abs(g.y - world.ground(ix, iz)!.y) < 0.2, s.id + ' stands at a ledge');
    }
    assert.ok(samples > 200);
    assert.ok(index.estimateSidewalkPassage(s.x, s.z, PLINTH_HALF_M, PLINTH_HALF_M, s.yaw) >= MIN_PASSAGE_M, s.id);
  }
  const body = buildBody();
  const at = body.getAttribute('position');
  for (let i = 0; i < at.count; i++) if (Math.max(Math.abs(at.getX(i)), Math.abs(at.getZ(i))) > PLINTH_HALF_M) assert.ok(at.getY(i) > HEAD_ROOM_M);
  body.dispose();
});

// ---- hands

const TIMES: readonly (readonly [label: string, minutes: number, hour: number, minute: number])[] = [
  ['00:00', 0, 0, 0], ['03:15', 195, 97.5, 90], ['06:30', 390, 195, 180], ['09:45', 585, 292.5, 270], ['12:00', 720, 0, 0], ['23:59', 1439, 359.5, 354],
];

test('13. hour hand = (h % 12 + m / 60) x 30 degrees, minute hand = m x 6 degrees', () => {
  for (const [label, t, hour, minute] of TIMES) {
    assert.ok(Math.abs(hourAngle(t) / DEG - hour) < 1e-9, label + ' hour');
    assert.ok(Math.abs(minuteAngle(t) / DEG - minute) < 1e-9, label + ' minute');
  }
  for (let t = 0; t < 1440; t++) {
    const [h, m] = [Math.floor(t / 60), t % 60];
    assert.ok(Math.abs(hourAngle(t) / DEG - ((h % 12) + m / 60) * 30) < 1e-9 && Math.abs(minuteAngle(t) / DEG - m * 6) < 1e-9, h + ':' + m);
  }
  assert.deepEqual([wrapMinutes(-1), wrapMinutes(1440), wrapMinutes(1500), wrapMinutes(Number.NaN), wrapMinutes(Infinity)], [1439, 0, 60, Number.NaN, Number.NaN]);
});

/** Angles that a reader in front of a dial sees, clockwise from twelve. */
function readDial(m: CampusClocksModule, hands: 'hourHands' | 'minuteHands', slot: number): number {
  const sys = m.system!;
  const matrix = new Matrix4();
  sys.dials.getMatrixAt(slot, matrix);
  const normal = new Vector3(0, 0, 1).transformDirection(matrix);
  // The reader looks against the normal, so his right is up x normal.
  const right = new Vector3(0, 1, 0).cross(normal);
  sys[hands].getMatrixAt(slot, matrix);
  const tip = new Vector3(0, 1, 0).transformDirection(matrix);
  assert.ok(Math.abs(tip.dot(normal)) < 1e-6, 'hands lie flat on the dial');
  assert.ok(new Vector3(0, 0, 1).transformDirection(matrix).dot(normal) > 0.999, 'hands show their front');
  assert.ok(Math.abs(matrix.determinant() - 1) < 1e-5);
  return ((Math.atan2(tip.dot(right), tip.y) / DEG) + 360) % 360;
}
const turnGap = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);

test('14. on all visible dials, front and back, the drawn hands show 00:00, 03:15, 06:30, 09:45 and 12:00 to their readers', async () => {
  for (const s of CLOCK_SITES) {
    const h = harness(s.x, s.z + 5);
    const m = await started(h);
    for (const [label, t, hour, minute] of TIMES) {
      h.environment.clockMinutes = t;
      draw(m);
      assert.ok(m.system!.hourHands.count >= 2);
      for (let i = 0; i < m.system!.hourHands.count; i++) {
        assert.ok(turnGap(readDial(m, 'hourHands', i), hour) < 0.01, s.id + ' ' + label + ' hour ' + readDial(m, 'hourHands', i));
        assert.ok(turnGap(readDial(m, 'minuteHands', i), minute) < 0.01, s.id + ' ' + label + ' minute ' + readDial(m, 'minuteHands', i));
      }
    }
    m.dispose();
  }
});

test('15. the hands follow the real clock of the game in every frame, across an hour and midnight', async () => {
  const h = harness();
  const real = createEnvironment();
  (h.services as { environment: unknown }).environment = real.port;
  const m = await started(h);
  for (const from of [479.5, 1439.2]) {
    real.port.setClock(from);
    draw(m);
    let last = readDial(m, 'minuteHands', 0);
    for (let i = 0; i < 90; i++) {
      real.module.tick!.script!({ tick: i, dt: 1 / 60, timeS: i / 60 });
      draw(m);
      const now = readDial(m, 'minuteHands', 0);
      const step = ((now - last + 540) % 360) - 180;
      assert.ok(Math.abs(step - 0.1) < 0.01, 'the minute hand went ' + step + ' degrees in one frame');
      assert.ok(turnGap(readDial(m, 'hourHands', 1), hourAngle(real.port.clockMinutes) / DEG) < 0.01);
      last = now;
    }
  }
  m.dispose();
});

test('16. both dials lie outside the drum, their hands above them and inside the rim', () => {
  const body = buildBody().boundingBox!;
  const dial = buildDial();
  assert.ok(DIAL_Z_M > 0.14 && body.max.y <= CLOCK_HEIGHT_M + 1e-6 && body.min.y >= -FOUNDATION_M - 1e-6);
  assert.ok(body.max.x < 0.65 && body.max.z <= PLINTH_HALF_M + 1e-6);
  const hour = buildHourHand().boundingBox!;
  const minute = buildMinuteHand().boundingBox!;
  assert.ok(hour.min.z > 0 && minute.min.z > hour.max.z, 'the hands pass each other');
  assert.ok(hour.max.y < minute.max.y && minute.max.y < dial.boundingSphere!.radius);
  assert.ok(DIAL_Z_M + minute.max.z < 0.198, 'the rim protects the hands');
  for (const build of [buildBody, buildDial, buildHourHand, buildMinuteHand]) {
    const g = build();
    const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
    const v = [0, 1, 2].map(() => new Vector3());
    for (const at of Object.values(g.attributes)) for (const q of at.array) assert.ok(Number.isFinite(q), g.name);
    for (let i = 0; i < g.index!.count; i += 3) {
      const ids = [0, 1, 2].map((k) => g.index!.getX(i + k));
      v.forEach((q, k) => q.fromBufferAttribute(p, ids[k]!));
      const face = v[1]!.clone().sub(v[0]!).cross(v[2]!.clone().sub(v[0]!));
      const out = ids.reduce((sum, id) => sum.add(new Vector3().fromBufferAttribute(n, id)), new Vector3());
      assert.ok(face.length() > 1e-12 && face.dot(out) > 0, g.name + ' triangle ' + i / 3 + ' looks inwards');
    }
    g.dispose();
  }
  assert.ok(CLOCK_HEIGHT_M > DIAL_Y_M + 0.6);
});

// ---- light and picture

test('17. the dials light themselves from environment.night above 0.15 on, in a warm ivory', async () => {
  const h = harness();
  const m = await started(h);
  const paint = m.system!.dialMaterial;
  const glow = (night: number): number => { h.environment.night = night; draw(m); return paint.emissiveIntensity; };
  for (const night of [0, 0.1, NIGHT_START, -1, Number.NaN]) assert.equal(glow(night), 0, 'dark at ' + night);
  const [dusk, evening, full] = [glow(0.2), glow(0.4), glow(1)];
  assert.ok(dusk > 0 && evening > dusk && full > evening);
  assert.equal(full, GLOW_NIGHT);
  assert.equal(glow(Infinity), GLOW_NIGHT);
  assert.ok(paint.emissive.r > paint.emissive.g && paint.emissive.g > paint.emissive.b && paint.emissive.b > 0.3, 'warm ivory');
  assert.equal(paint.emissiveMap, paint.map, 'numerals stay dark at night');
  assert.equal(dialGlow(undefined), 0);
  assert.equal(m.system!.stats().pointLightCount, 0);
  m.dispose();
});

test('18. one 512 x 512 picture with Roman numerals and crimson marks serves all dials', async () => {
  const canvases: { w: number; h: number; texts: string[]; colours: Set<string> }[] = [];
  class FakeCanvas {
    readonly log: (typeof canvases)[number];
    width: number;
    height: number;
    constructor(w: number, h: number) { this.width = w; this.height = h; this.log = { w, h, texts: [], colours: new Set() }; canvases.push(this.log); }
    getContext(): unknown {
      const { texts, colours } = this.log;
      return new Proxy({}, { get: (_t, k) => (k === 'fillText' ? (t: string) => { texts.push(t); } : () => undefined), set: (_t, k, v) => { if (k === 'fillStyle' || k === 'strokeStyle') colours.add(String(v)); return true; } });
    }
  }
  const holder = globalThis as { OffscreenCanvas?: unknown };
  const had = holder.OffscreenCanvas;
  holder.OffscreenCanvas = FakeCanvas;
  try {
    const m = await started(harness());
    const maps = new Set<unknown>();
    m.system!.root.traverse((o) => { if (o instanceof Mesh && o.material instanceof MeshStandardMaterial && o.material.map) maps.add(o.material.map); });
    assert.equal(maps.size, 1);
    m.dispose();
  } finally {
    if (had === undefined) delete holder.OffscreenCanvas;
    else holder.OffscreenCanvas = had;
  }
  assert.deepEqual(canvases.map((c) => [c.w, c.h]), [[DIAL_PX, DIAL_PX]]);
  assert.equal(DIAL_PX, 512);
  assert.equal(NUMERALS.length, 12);
  for (const t of [...NUMERALS, DIAL_NAME]) assert.ok(canvases[0]!.texts.includes(t), t);
  assert.ok(canvases[0]!.colours.has('#8b0029') && canvases[0]!.colours.has('#f4ecd8'));
});

// ---- budget

test('19. at most five draw calls, all instanced; no light, shadow, collider or file', async () => {
  const h = harness();
  const m = await started(h);
  draw(m);
  let meshes = 0;
  h.scene.traverse((o) => {
    assert.ok(!(o as { isLight?: boolean }).isLight, o.name);
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.ok(o instanceof InstancedMesh, o.name);
    assert.equal(o.castShadow, false, o.name);
    assert.ok(!Array.isArray(o.material), o.name);
  });
  const s = m.system!.stats();
  assert.ok(meshes <= MAX_DRAW_CALLS && MAX_DRAW_CALLS === 5, meshes + ' draw calls');
  assert.equal(s.drawCalls, meshes);
  assert.ok(s.triangles < 15_000, s.triangles + ' triangles');
  assert.deepEqual([h.physicsCalls.length, s.colliderCount, s.pointLightCount], [0, 0, 0]);
  m.dispose();
  for (const f of readdirSync(new URL('src/places/campus_clocks/', ROOT))) {
    assert.ok(!/\.(glb|gltf|png|jpe?g|webp|ktx2|mp3|ogg|wav|m4a)\b|https?:|assets\.load|fetch\(|decodeAudioData/.test(text('src/places/campus_clocks/' + f)), f + ' asks for a file');
  }
});

test('20. culling keeps exactly the clocks within 130 m on the ground plane, with their bounds', async () => {
  assert.equal(CULL_DISTANCE_M, 130);
  const h = harness();
  const m = await started(h);
  const sys = m.system!;
  const matrix = new Matrix4();
  for (const [x, z] of [[GATE.x, GATE.z], [HANA.x + 129.9, HANA.z], [HANA.x + 130.1, HANA.z], [-60, 40], [400, 400]] as const) {
    h.camera.position.set(x, 900, z);
    draw(m);
    const want = CLOCK_SITES.filter((s) => Math.hypot(s.x - x, s.z - z) <= CULL_DISTANCE_M);
    assert.deepEqual([sys.body.count, sys.dials.count, sys.hourHands.count, sys.minuteHands.count], [want.length, want.length * 2, want.length * 2, want.length * 2]);
    assert.equal(sys.stats().visibleDrawCalls, want.length ? 4 : 0);
    want.forEach((s, i) => {
      sys.body.getMatrixAt(i, matrix);
      assert.ok(Math.hypot(matrix.elements[12]! - s.x, matrix.elements[14]! - s.z) < 1e-3, s.id);
      for (const y of [-0.3, CLOCK_HEIGHT_M]) assert.ok(sys.body.boundingSphere!.containsPoint(new Vector3(0.5, y, 0.5).applyMatrix4(matrix)), s.id + ' leaves its bounds');
      for (const side of [0, 1]) assert.ok(turnGap(readDial(m, 'minuteHands', i * 2 + side), minuteAngle(h.environment.clockMinutes) / DEG) < 0.01, 'hands come back with the right time');
    });
  }
  m.dispose();
});

test('21. frames make no objects, and buffers go to the graphics card only when something moved', async () => {
  const h = harness();
  const m = await started(h);
  const versions = (): number[] => m.system!.meshes.map((q) => q.instanceMatrix.version);
  draw(m);
  const before = versions();
  draw(m);
  assert.deepEqual(versions(), before);
  h.environment.clockMinutes += 0.02;
  draw(m);
  assert.deepEqual(versions().map((v, i) => v - before[i]!), [0, 0, 1, 1], 'only the hands');
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  /** Bytes that 20,000 frames leave to the garbage collector. */
  const litter = (frame: (i: number) => void): number => {
    for (let i = 0; i < 60_000; i++) frame(i);
    collect();
    const used = process.memoryUsage().heapUsed;
    for (let i = 0; i < 20_000; i++) frame(i);
    const left = process.memoryUsage().heapUsed - used;
    collect();
    assert.ok(process.memoryUsage().heapUsed - used < 200_000, 'nothing is kept');
    return left;
  };
  const step = (): void => { m.frame!.stream!(FRAME); m.frame!.animate!(FRAME); };
  const still = litter(step);
  const moving = litter((i) => { h.environment.clockMinutes = (i * 0.0166) % 59; step(); });
  // One object per frame would be 40 bytes or more. With running hands V8 boxes a few of the numbers it hands from call to call.
  assert.ok(still < 20_000 * 40, 'a still clock left ' + still + ' bytes');
  assert.ok(moving < 20_000 * 120, 'a running clock left ' + moving + ' bytes');
  m.dispose();
});

test('22. NaN and Infinity never reach a matrix or a material', async () => {
  const h = harness();
  const m = await started(h);
  draw(m);
  const picture = (): number[][] => m.system!.meshes.map((q) => [...q.instanceMatrix.array]);
  const before = picture();
  for (const bad of [Number.NaN, Infinity, -Infinity]) {
    h.camera.position.set(bad, 5, 0);
    Object.assign(h.environment, { clockMinutes: bad, night: -bad, wetness: bad });
    draw(m);
    assert.deepEqual(picture(), before, 'the last picture stays');
    assert.ok(Number.isFinite(m.system!.dialMaterial.emissiveIntensity));
  }
  m.dispose();
  const site = CLOCK_SITES[0]!;
  const scene = new Scene();
  const sys = new CampusClocksSystem({ scene, world }, [{ ...site, x: Number.NaN }, { ...site, yaw: Infinity }, site]);
  assert.equal(sys.placements.length, 1);
  assert.ok(sys.meshes.every((q) => [...q.instanceMatrix.array].every(Number.isFinite)));
  sys.dispose();
});

test('23. reset() may be repeated; dispose() frees everything once and the module can start again', async () => {
  const h = harness();
  const m = await started(h);
  const sys = m.system!;
  for (let i = 0; i < 3; i++) m.reset!(i);
  assert.equal(h.scene.children.length, 1);
  const resources = [...sys.meshes, ...sys.meshes.map((q) => q.geometry), sys.castMaterial, sys.dialMaterial, sys.dialTexture];
  assert.equal(new Set(resources).size, 11);
  const freed = new Map<object, number>();
  for (const r of resources) (r as unknown as { addEventListener(t: 'dispose', f: () => void): void }).addEventListener('dispose', () => freed.set(r, (freed.get(r) ?? 0) + 1));
  assert.ok(h.scene.userData.campusClocksChime);
  m.dispose();
  m.dispose();
  sys.dispose();
  assert.equal(freed.size, resources.length);
  assert.ok([...freed.values()].every((n) => n === 1));
  assert.deepEqual([h.scene.children.length, m.system, m.chime, h.scene.userData.campusClocksChime], [0, null, null, undefined]);
  draw(m);
  m.frame!.ui!(FRAME);
  m.reset!(1);
  await m.init();
  assert.equal(h.scene.children.length, 1);
  m.dispose();
});

// ---- carillon

test('24. a running clock passes each of the 24 hours exactly once a day, midnight included', () => {
  const t = new HourTracker();
  const seen: number[] = [];
  for (let i = 0; i <= 1440 * 30; i++) {
    const hour = t.update(510 + i / 30, 1 / 30);
    if (hour !== null) seen.push(hour);
  }
  assert.deepEqual(seen, Array.from({ length: 24 }, (_, i) => (i + 9) % 24));
});

test('25. setting the clock never rings: jumps, steps back, scrubbing and broken numbers only move the known time', () => {
  const t = new HourTracker();
  assert.equal(t.update(540, 1 / 60), null, 'loading a game at 09:00 is silent');
  for (const to of [720, 719, 1080, 1260, 540, 0, 1439, 60, 59.9]) for (let i = 0; i < 5; i++) assert.equal(t.update(to, 1 / 60), null, 'jump to ' + to);
  for (let m = 0; m < 1440 * 3; m += MAX_STEP_MIN + 0.5) assert.equal(t.update(m, 1 / 60), null, 'dragging a slider');
  for (const bad of [Number.NaN, Infinity, -Infinity]) assert.equal(t.update(bad, bad), null);
  assert.equal(t.update(660.01, 1 / 60), null, 'the first good number after a broken one is a start');
  // Pushed back and forth over the same hour.
  t.reset();
  let rings = 0;
  for (let i = 0; i < 600; i++) if (t.update(i % 2 ? 720.01 : 719.99, 1 / 60) !== null) rings++;
  assert.equal(rings, 1, 'one chime within ' + MIN_GAP_S + ' s');
  // After a jump the clock goes on and the next hour rings again.
  t.reset();
  t.update(600, 1);
  t.update(1019.9, 1 / 60);
  assert.equal(t.update(1020.01, 1 / 60), 17);
});

test('26. the closest of 본관 and the four clocks is heard, softer with every metre and gone at 260 m', () => {
  assert.equal(CHIME_RADIUS_M, 260);
  assert.deepEqual(CHIME_SOURCES.map((s) => s.id), ['main_hall', ...CLOCK_SITES.map((s) => s.id)]);
  for (const [i, s] of CHIME_SOURCES.entries()) assert.equal(nearestSource(s.x + 1, s.z), i);
  assert.equal(nearestSource(Number.NaN, 0), -1);
  assert.equal(chimeFalloff(0), 1);
  for (let d = 1; d <= 260; d++) assert.ok(chimeFalloff(d) < chimeFalloff(d - 1), 'at ' + d);
  for (const d of [260, 500, Infinity, Number.NaN, -1]) assert.equal(chimeFalloff(d), 0);
});

test('27. a bell is hum, prime, minor third, fifth and octave whose high partials fade first, and it ends at exactly 0', () => {
  assert.deepEqual(BELL_PARTIALS.slice(0, 5).map((p) => p[0]), [0.5, 1, 1.2, 1.5, 2]);
  for (let i = 1; i < BELL_PARTIALS.length; i++) assert.ok(BELL_PARTIALS[i]![2] < BELL_PARTIALS[i - 1]![2]);
  assert.ok(BELL_PARTIALS.reduce((n, p) => n + p[1], 0) <= 1 + 1e-9);
  const audio = new FakeAudio();
  const e = new BellEngine(audio.port);
  e.setVolumes(1, 1);
  e.setOpen(true);
  e.setPlace(1, 0, 6000);
  audio.pass(1);
  assert.ok(e.ring([{ hz: 440, at: 0, level: 1 }]));
  assert.equal(e.ring([{ hz: 440, at: 0, level: 1 }]), false, 'chimes never pile up');
  const begin = audio.bells[0]!.started;
  const heard = (t: number): number => { audio.currentTime = begin + t; return audio.output; };
  assert.equal(heard(-0.001), 0);
  const curve = [0.005, 0.1, 0.3, 0.8, 1.5, 2.5].map(heard);
  assert.ok(curve[0]! > BELL_LEVEL * 0.9 && curve[0]! <= BELL_LEVEL + 1e-9);
  for (let i = 1; i < curve.length; i++) assert.ok(curve[i]! < curve[i - 1]!, 'it only fades');
  assert.ok(curve[2]! < curve[0]! * 0.55 && curve[2]! > curve[0]! * 0.1, 'a strike, then a long ring');
  assert.equal(heard(ringSeconds(440) + 0.021), 0);
  audio.pass(0.2);
  e.update();
  assert.equal(e.voices, 0);
  assert.ok(audio.nodes.filter((n) => n.kind === 'oscillator').every((n) => n.dropped));
  e.dispose();
  e.dispose();
  assert.ok(audio.nodes.every((n) => n.dropped));
});

test('28. 09:00, 12:00 and 18:00 have the full phrase, the others a short one, and nights are soft; no peal clips', () => {
  assert.deepEqual([...FULL_HOURS], [9, 12, 18]);
  for (let hour = 0; hour < 24; hour++) {
    const peal = pealOf(hour);
    assert.equal(peal.length, FULL_HOURS.includes(hour) ? 11 : 5);
    assert.ok(Math.max(...peal.map((s) => s.level)) === (hour >= 22 || hour < 6 ? 0.55 : 1));
    const end = Math.max(...peal.map((s) => s.at + ringSeconds(s.hz)));
    assert.ok(end + ANSWER_DELAY_S < 60, 'over before the next hour');
    const audio = new FakeAudio();
    const e = new BellEngine(audio.port);
    e.setVolumes(1, 1); e.setOpen(true); e.setPlace(1, 0, 6000);
    audio.pass(1);
    e.ring(peal);
    let top = 0;
    for (let t = 0; t < end + 0.2; t += 0.01) { audio.pass(0.01); top = Math.max(top, audio.output); }
    assert.ok(top > 0.05 && top < 0.75, hour + ' peaks at ' + top);
    assert.equal(audio.output, 0);
    e.dispose();
  }
});

test('29. passing 10:00 beside a clock rings once; it answers after the bells that already ring around 본관, and at once at 하나스퀘어', async () => {
  for (const [s, delay] of [[GATE, ANSWER_DELAY_S], [HANA, 0]] as const) {
    assert.equal(computeClockTowerAudibility(s.x, s.z) > 0.01, delay > 0);
    const g = await playing({ x: s.x + 5, z: s.z, clock: 599.5 });
    await g.run(0.4);
    assert.equal(g.m.chime!.stats.rings, 0);
    const from = g.audio.currentTime;
    await g.run(0.3);
    assert.deepEqual([g.m.chime!.stats.rings, g.m.chime!.stats.lastHour], [1, 10]);
    const first = Math.min(...g.audio.bells.map((n) => n.started)) - from;
    assert.ok(first >= delay && first < delay + 0.5, s.id + ' starts after ' + first);
    await g.run(delay + 1);
    assert.ok(g.audio.output > 0.02, s.id + ' ' + g.audio.output);
    await g.run(20);
    assert.equal(g.audio.output, 0);
    assert.equal(g.audio.bells.length, 0, 'finished bells are cleared away');
    assert.equal(g.audio.state, 'suspended', 'the context rests');
    await g.run(41);
    assert.equal(g.m.chime!.stats.rings, 2, 'the next hour wakes it');
    assert.ok(g.audio.resumes >= 1);
    g.m.dispose();
    assert.equal(g.audio.closed, 1);
  }
});

test('30. it gets softer with the distance and is not rung beyond 260 m', async () => {
  const levels: number[] = [];
  for (const d of [2, 60, 150, 240, 262]) {
    const g = await playing({ x: HANA.x - d, z: HANA.z, clock: 599.9 });
    await g.run(1.2);
    levels.push(g.audio.output);
    assert.equal(g.m.chime!.stats.rings, d < 260 ? 1 : 0, d + ' m');
    g.m.dispose();
  }
  for (let i = 1; i < levels.length; i++) assert.ok(levels[i]! < levels[i - 1]!, levels.join(' '));
  assert.equal(levels.at(-1), 0);
});

test('31. title, menu, map, credits, a hidden tab and every room are silent, also in the middle of a chime', async () => {
  for (const screen of ['title', 'paused', 'map', 'credits'] as const) {
    const g = await playing({ x: HANA.x + 5, z: HANA.z, clock: 599.9 });
    g.hud.screen = screen;
    for (let i = 0; i < 20; i++) { g.environment.clockMinutes += 0.02; await g.run(1 / 30); }
    assert.equal(g.m.chime!.stats.rings, 0, screen);
    g.hud.screen = 'playing';
    await g.run(MIN_GAP_S + 1);
    assert.equal(g.audio.bells.length, 0, 'an hour that passed behind ' + screen + ' is not made up for');
    g.environment.clockMinutes = 659.9;
    await g.run(0.05);
    await g.run(1.5);
    assert.ok(g.audio.output > 0.01, 'rings again after ' + screen);
    g.hud.screen = screen;
    await g.run(0.2);
    assert.ok(g.audio.bells.length > 0);
    assert.equal(g.audio.output, 0, screen);
    g.m.dispose();
  }
  const holder = globalThis as { document?: unknown };
  const listeners: (() => void)[] = [];
  const page = { hidden: false, addEventListener: (_t: string, f: () => void) => { listeners.push(f); }, removeEventListener: (_t: string, f: () => void) => { listeners.splice(listeners.indexOf(f), 1); } };
  holder.document = page;
  try {
    const g = await playing({ x: HANA.x + 5, z: HANA.z, clock: 599.9 });
    await g.run(1);
    assert.ok(g.audio.output > 0.01);
    page.hidden = true;
    for (const f of [...listeners]) f();
    assert.deepEqual([g.audio.output, g.audio.bells.length, g.audio.state], [0, 0, 'suspended']);
    g.m.dispose();
    assert.equal(listeners.length, 0);
  } finally { delete holder.document; }

  const g = await playing({ x: HANA.x + 5, z: HANA.z, clock: 599.9 });
  await g.run(1);
  assert.ok(g.audio.output > 0.01);
  const outside = g.services.world;
  (g.services as { world: unknown }).world = new Proxy(outside, { get: (t, k) => (k === 'ground' ? () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'indoor', placeId: null }) : Reflect.get(t, k) as unknown) });
  await g.run(0.6);
  assert.equal(g.audio.output, 0, 'walking into a room');
  g.environment.clockMinutes = 719.9;
  await g.run(25);
  g.environment.clockMinutes = 779.9;
  await g.run(0.5);
  assert.equal(g.m.chime!.stats.rings, 1, 'no new chime indoors');
  g.m.dispose();
});

test('32. radio, a conversation, a car and rain turn it down; the sliders reach 0', async () => {
  const level = async (change: (g: Playing) => void): Promise<number> => {
    const g = await playing({ x: HANA.x + 5, z: HANA.z, clock: 599.9 });
    change(g);
    await g.run(1);
    const v = g.m.chime!.stats.level;
    g.m.dispose();
    return v;
  };
  const radio = radioState.now;
  radioState.set({ station: 0, onPhone: false });
  const free = await level(() => {});
  assert.ok(free > 0.9);
  assert.ok(Math.abs(await level((g) => { g.scene.userData.anamFmDjStats = { heard: true }; }) - free * 0.25) < 1e-3);
  assert.ok(await level((g) => { g.hud.subtitle = { speaker: null, text: '안녕', untilTick: 1e9 }; }) < free * 0.7);
  assert.ok(await level((g) => { g.environment.rain = 1; }) < free * 0.8);
  const car = await level((g) => { g.player.vehicle = 2; g.ride = 'sedan'; });
  assert.ok(car < free * 0.6);
  radioState.set({ station: 1, onPhone: false });
  assert.ok(await level((g) => { g.player.vehicle = 2; g.ride = 'sedan'; }) < car * 0.3, 'the car radio');
  assert.ok(Math.abs(await level(() => {}) - free) < 1e-3, 'a radio nobody hears changes nothing');
  radioState.set({ station: 1, onPhone: true });
  assert.ok(await level(() => {}) < free * 0.3, 'the radio of the phone');
  radioState.set({ station: radio.station, onPhone: radio.onPhone });
  const audio = new FakeAudio();
  const e = new BellEngine(audio.port);
  e.setOpen(true); e.setPlace(1, 0, 6000); e.setVolumes(1, 0);
  e.ring(pealOf(9));
  audio.pass(1);
  assert.equal(audio.output, 0);
  e.dispose();
});

test('33. dragging the time of the campus tab for a minute rings nothing; the hour after it rings once', async () => {
  const g = await playing({ x: HANA.x + 5, z: HANA.z, clock: 300 });
  for (let i = 0; i < 1800; i++) { g.environment.clockMinutes = (i * 37) % 1440; await g.run(1 / 30); }
  assert.equal(g.m.chime!.stats.rings, 0);
  g.environment.clockMinutes = 1079.5;
  await g.run(1.5);
  assert.deepEqual([g.m.chime!.stats.rings, g.m.chime!.stats.lastHour], [1, 18]);
  g.m.dispose();
});

test('34. a chime that the browser holds back is dropped, and without Web Audio the clocks still run', async () => {
  const g = await playing({ x: HANA.x + 5, z: HANA.z, clock: 599.9 });
  g.audio.state = 'suspended';
  g.audio.blocked = true;
  await g.run(1);
  assert.ok(g.audio.bells.length > 0);
  await g.run(2);
  assert.equal(g.audio.bells.length, 0);
  g.m.dispose();
  const h = harness();
  const m = await started(h);
  m.frame!.ui!(FRAME);
  h.environment.clockMinutes = 899.99;
  m.frame!.ui!(FRAME);
  h.environment.clockMinutes = 900.01;
  m.frame!.ui!(FRAME);
  assert.deepEqual([m.chime!.stats.hours, m.chime!.stats.rings], [1, 0]);
  m.dispose();
});

test('35. 20,000 frames with broken clocks, places, frame times and rain never write a broken number', async () => {
  const g = await playing({ x: HANA.x, z: HANA.z, clock: 500 });
  let a = 1;
  const r = (): number => (a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296;
  const bad = [Number.NaN, Infinity, -Infinity, -1e9, 1e300];
  const maybe = (v: number, p = 0.01): number => (r() < p ? bad[Math.floor(r() * bad.length)]! : v);
  let clock = 500;
  let peak = 0;
  for (let i = 0; i < 20_000; i++) {
    clock = (clock + 1 / 30) % 1440;
    if (r() < 0.0005) clock = r() * 1440;
    const at = CHIME_SOURCES[Math.floor(i / 2000) % CHIME_SOURCES.length]!;
    g.environment.clockMinutes = maybe(clock, 0.002);
    g.environment.rain = maybe(r());
    g.environment.night = maybe(r());
    Object.assign(g.player.position, { x: maybe(at.x + 20 * r()), y: maybe(20), z: maybe(at.z) });
    g.camera.position.x = maybe(at.x);
    g.camera.matrixWorld.elements[0] = maybe(1);
    g.hud.screen = r() < 0.02 ? 'paused' : 'playing';
    const frameDt = maybe(1 / 30);
    g.audio.pass(1 / 30);
    g.m.frame!.stream!(FRAME);
    g.m.frame!.animate!(FRAME);
    g.m.frame!.ui!({ ...FRAME, frameDt });
    if (i % 10 === 0) {
      const out = g.audio.output;
      assert.ok(Number.isFinite(out) && out >= 0 && out < 1, 'output ' + out);
      peak = Math.max(peak, out);
    }
    if (g.audio.state !== 'running') await Promise.resolve();
  }
  assert.ok(g.m.chime!.stats.rings >= 4 && g.audio.writes > 500 && peak > 0.01, [g.m.chime!.stats.rings, g.audio.writes, peak].join(' '));
  assert.ok(g.m.system!.meshes.every((q) => [...q.instanceMatrix.array].every(Number.isFinite)));
  g.m.dispose();
});

// ---- wiring

test('36. the wiring adds one import and one entry between weatherLife and beophuDistrict', () => {
  const importLine = "import { createModule as campusClocks } from '../places/campus_clocks/module.ts';";
  const order = 'weatherLife, campusClocks, beophuDistrict,';
  const mods = text('src/app/modules.ts');
  const patch = new URL('patches/w14_campus_clocks_wiring.patch', ROOT);
  if (mods.includes('campusClocks')) assert.ok(mods.includes(importLine) && /weatherLife, (?:\w+, )*campusClocks, (?:\w+, )*beophuDistrict,/.test(mods));
  else assert.ok(existsSync(patch), 'the module is neither wired nor is there a patch for it');
  if (!existsSync(patch)) return;
  const lines = readFileSync(patch, 'utf8').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++'));
  const removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('---'));
  assert.deepEqual([added.length, removed.length], [2, 1]);
  assert.equal(added[0], '+' + importLine);
  assert.ok(added[1]!.includes(order));
  assert.equal(added[1]!.slice(1).replace('campusClocks, ', ''), removed[0]!.slice(1));
});
