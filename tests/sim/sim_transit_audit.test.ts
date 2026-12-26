/**
 * Audit of the simulation bridge, the drawn agents and the campus shuttle on the shipped map, with the real WebAssembly, physics and Game.
 * The map is read from public/data. A checkout without it (the public mirror) may name another folder in KU_DATA_DIR. Tests that need
 * the map are skipped, with a reason, when there is none; the tests of the bridge then use the small town of tests/sim/data.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { Agents } from '../../src/actors/agents.ts';
import type { Visual } from '../../src/actors/agents.ts';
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
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import type { ArchetypeKey } from '../../src/contracts/archetypes.ts';
import { EntityKind, indexOf, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId, EntityState, EntityStore } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import { FIXED_DT, MAX_SUBSTEPS } from '../../src/contracts/loop.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import { AGENT_WORDS, AgentFlag, AgentWord } from '../../src/contracts/sim.ts';
import type { SimPort } from '../../src/contracts/sim.ts';
import { BOARD_RADIUS_M, campusShuttleOf, CARD_S, createCampusShuttleTravel, FLOOR_M, REVEAL_MAX_S, RIDES_KEY, STOPS } from '../../src/gameplay/campus_shuttle_travel/index.ts';
import type { ShuttleStop } from '../../src/gameplay/campus_shuttle_travel/index.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { Game } from '../../src/gameplay/game.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { buildTransitRoutes } from '../../src/places/campus_transit/routes.ts';
import { createSimBridge } from '../../src/sim/bridge.ts';
import type { SimBridge, SimCore, ViewInput } from '../../src/sim/bridge.ts';
import { createSimModule, loadSimWasm } from '../../src/sim/module.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';
import type { World } from '../../src/world/world.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const data = [join(root, 'public/data'), process.env.KU_DATA_DIR, '/tmp/w30_sim_transit_data'].find((d) => d !== undefined && existsSync(join(d, 'world.json')) && existsSync(join(d, 'nav.bin'))) ?? null;
const needsMap = { skip: data === null ? 'no world.json and nav.bin: put them into public/data or name their folder in KU_DATA_DIR' : false };
const bytes = (path: string): Uint8Array => new Uint8Array(readFileSync(path));
const nav = bytes(data ? join(data, 'nav.bin') : join(root, 'tests/sim/data/town.bin'));
const wasmFile = readFileSync(join(root, 'src/sim/pkg/anam_sim_bg.wasm'));
const wasm = await loadSimWasm({ module_or_path: wasmFile });
let loaded: World | null = null;
const map = (): World => (loaded ??= createWorld(JSON.parse(readFileSync(join(data!, 'world.json'), 'utf8')) as WorldFile, nav.slice().buffer as ArrayBuffer));

// ---- the bridge

/** The camera of a running game: every tick sends it to Rust as one more command. */
const VIEW: ViewInput = { x: 0, y: 32, z: 6, yaw: 0, half: 0.8 };
/** The cells between two borders are counted one by one. Past 2^53 cells, or at infinity, such a loop never ends and the page hangs. */
const watched = (store: EntityStore): EntityStore => new Proxy(store, {
  get(o, k) {
    const v = Reflect.get(o, k, o) as unknown;
    if (k !== 'query') return v;
    return (x: number, z: number, ...rest: [number, never, never]) => { assert.ok(Math.abs(x) < 1e12 && Math.abs(z) < 1e12, 'a search around ' + x + ', ' + z + ' would never return'); return o.query(x, z, ...rest); };
  },
});
function street(vehicles = 40, peds = 80, seed = 5) {
  const entities = createEntityStore(), failed: string[] = [], events = createEventBus((w, e) => { failed.push(w + ': ' + String(e)); });
  const player = entities.spawn(EntityKind.Player, { archetype: 'player', authority: 'physics', position: { x: 0, y: 30, z: 0 } });
  let core: SimCore | null = null, given = 0;
  const spied = { ...wasm, create: (...a: Parameters<typeof wasm.create>): SimCore => { const c = core = wasm.create(...a), step = c.step.bind(c); c.step = (t, dt, obstacles, commands) => { given = obstacles; return step(t, dt, obstacles, commands); }; return c; } };
  const sim = createSimBridge(spied, nav, seed, { entities: watched(entities), events });
  let tick = 0;
  /** As the loop does it: an error is noted and the next tick runs all the same. */
  const run = (n: number, view: ViewInput | null = VIEW): void => {
    for (let i = 0; i < n; i++) { entities.beginTick(); try { sim.step(++tick, view, 0); } catch (e) { failed.push(e instanceof Error ? e.message : String(e)); } events.flush(); }
  };
  /** Ids of the bodies that Rust was told about in the last tick. */
  const told = (): number[] => { const u = new Uint32Array(wasm.memory.buffer, core!.obstacles_ptr(), given * 8); return Array.from({ length: given }, (_, i) => u[i * 8]!); };
  /** Where Rust believes the player to be: x, y, z, yaw and the velocity along x and z. */
  const believed = (): number[] => [...new Float32Array(wasm.memory.buffer, core!.obstacles_ptr() + 4, 6)];
  const slots = (flag: number = AgentFlag.Active): number[] => Array.from({ length: sim.capacity }, (_, i) => i).filter((i) => (sim.currU32[i * AGENT_WORDS + AgentWord.flags]! & flag) !== 0);
  const broken = (): number => slots().filter((i) => sim.currF32.subarray(i * AGENT_WORDS, i * AGENT_WORDS + 12).some((v) => !Number.isFinite(v))).length;
  const move = (id: EntityId, f: (e: EntityState) => void): void => { entities.mutate(id, 'physics', f); };
  const all = (kind: typeof EntityKind.Ped | typeof EntityKind.Vehicle): Readonly<EntityState>[] => [...entities.all(kind)].filter((e) => e.authority === 'sim');
  sim.setDensity(vehicles, peds);
  run(120);
  assert.deepEqual(failed, []);
  return { entities, events, player, sim, run, told, believed, slots, broken, move, all, failed };
}

test('bridge: a crowd of more bodies than Rust has room for costs the farthest ones, never the tick', () => {
  const g = street();
  const crowd = Array.from({ length: 300 }, (_, i) => g.entities.spawn(EntityKind.Ped, { archetype: 'studentA', authority: 'script', position: { x: 4 + (i % 20) * 3, y: 30, z: 4 + Math.floor(i / 20) * 3 } }));
  g.run(200);
  assert.deepEqual([...new Set(g.failed)], []);
  const told = new Set(g.told()), far = (id: EntityId): number => { const p = g.entities.get(id)!.position; return Math.hypot(p.x, p.z); };
  assert.equal(g.told()[0], g.player);
  assert.equal(told.size, 256);
  assert.ok(Math.max(...crowd.filter((id) => told.has(id)).map(far)) <= Math.min(...crowd.filter((id) => !told.has(id)).map(far)) + 1e-9, 'a near body was left out for a far one');
  for (const id of crowd) g.entities.despawn(id);
  g.run(200);
  assert.deepEqual(g.failed, []);
  assert.ok(g.slots().length > 100);
  g.sim.dispose();
});

test('bridge: failed ticks leave nothing behind that stops the ticks after them', () => {
  const g = street();
  const odd = g.entities.spawn(EntityKind.Prop, { archetype: 'no such thing', authority: 'script', position: { x: 3, y: 30, z: 3 } });
  g.run(400);
  assert.equal(g.failed.length, 400);
  assert.match(g.failed[0]!, /unknown archetype/);
  g.failed.length = 0;
  g.entities.despawn(odd);
  g.sim.setDensity(0, 60);
  g.run(5);
  assert.deepEqual(g.failed, []);
  assert.equal(g.all(EntityKind.Vehicle).length, 0, 'the commands arrive again');
  g.sim.dispose();
});

test('bridge: a player who is nowhere stays where Rust last knew them', () => {
  for (const bad of [{ x: NaN }, { x: NaN, y: NaN, z: NaN }, { x: Infinity }, { z: -Infinity }, { x: 1e20 }, { y: 1e39 }, { yaw: NaN }, { yaw: -Infinity }, { vx: NaN }, { vx: Infinity }]) {
    const g = street(), what = JSON.stringify(Object.entries(bad).map(([k, v]) => k + ' ' + v)), before = g.slots().length;
    g.move(g.player, (e) => { e.position.x = 6; e.velocity.z = 1; });
    g.run(1);
    g.sim.setWarning(3, { x: 5, y: 30, z: 5 });
    g.move(g.player, (e) => { const { yaw = e.yaw, vx = e.velocity.x, ...at } = bad as { yaw?: number; vx?: number }; Object.assign(e.position, at); e.yaw = yaw; e.velocity.x = vx; });
    g.run(60);
    assert.deepEqual(g.failed.slice(0, 1), [], what);
    assert.equal(g.broken(), 0, what);
    assert.equal(g.told()[0], g.player, what);
    assert.deepEqual(g.believed(), [6, 30, 0, 0, 0, 'vx' in bad ? 0 : 1], what);
    assert.ok(g.slots().length >= before - 5, what + ': the street emptied, ' + before + ' to ' + g.slots().length);
    g.move(g.player, (e) => { e.position = { x: 0, y: 30, z: 0 }; e.velocity = { x: 0, y: 0, z: 0 }; e.yaw = 0; });
    g.run(60);
    assert.deepEqual([g.failed.length, g.broken()], [0, 0], what);
    g.sim.dispose();
  }
});

test('bridge: a car that physics lost comes back to its last place, and not as a car nowhere', () => {
  const g = street(), car = g.all(EntityKind.Vehicle).sort((a, b) => Math.hypot(a.position.x, a.position.z) - Math.hypot(b.position.x, b.position.z))[0]!;
  g.sim.takeover(car.id);
  g.run(3);
  const at = { ...car.position };
  g.move(car.id, (e) => { e.position.x = NaN; e.velocity.z = -Infinity; e.yaw = NaN; });
  g.run(30);
  assert.equal(g.broken(), 0, 'a record that everybody around it reads');
  g.sim.release(car.id);
  g.run(1);
  assert.equal(car.authority, 'sim');
  assert.ok(Math.hypot(car.position.x - at.x, car.position.y - at.y, car.position.z - at.z) < 1, JSON.stringify(car.position) + ' is not ' + JSON.stringify(at));
  assert.ok(Number.isFinite(car.yaw + car.velocity.x + car.velocity.z));
  g.run(120);
  assert.deepEqual([g.failed.length, g.broken()], [0, 0]);
  g.sim.dispose();
});

test('bridge: commands with numbers that mean nothing do nothing', () => {
  // The twin never hears of them. Somebody may always be running from a car, so the whole state is compared.
  const g = street(), twin = street(), here = { x: 0, y: 30, z: 0 };
  for (const [p, radius, strength] of [[{ x: NaN, y: 30, z: NaN }, 20, 1], [here, NaN, 1], [here, 100, NaN], [{ x: Infinity, y: 0, z: 0 }, 20, 1]] as const) {
    g.sim.startle(p, radius, strength);
    g.run(3);
    twin.run(3);
    assert.equal(g.sim.stateHash(), twin.sim.stateHash(), 'startled by ' + [p.x, radius, strength].join());
  }
  twin.sim.dispose();
  g.sim.startle(here, 100, 1);
  g.run(3);
  assert.ok(g.slots(AgentFlag.Fleeing).length > 5, 'a real one still works');
  // Level -1 used to arrive as four billion, which is the highest level.
  g.sim.setWarning(-1, here);
  g.run(300);
  assert.deepEqual([g.sim.pursuit.state, g.sim.pursuit.pursuers], ['none', 0]);
  g.sim.dispose();
  assert.deepEqual(g.failed, []);
});

// The town of tests/sim/data is too small to escape in.
test('bridge: a warning without a place and a disguise without a number still end in a pursuit that ends', needsMap, () => {
  const h = street();
  h.sim.setWarning(3, { x: NaN, y: NaN, z: NaN });
  h.run(600);
  assert.equal(h.sim.pursuit.state, 'chasing', 'a warning without a place is about the place of the player');
  h.move(h.player, (e) => { e.position.x = 900; e.position.z = 900; });
  h.run(60);
  h.sim.disguise(NaN);
  h.run(60 * 100);
  assert.equal(h.sim.pursuit.state, 'none', 'the search still ends');
  assert.deepEqual(h.failed, []);
  h.sim.dispose();
});

test('bridge: knocked out for "not a number" seconds is not knocked out, and forever ends within a minute', () => {
  const g = street(0, 80), [a, b, c] = g.all(EntityKind.Ped) as [EntityState, EntityState, EntityState];
  for (const [e, s] of [[a, NaN], [b, Infinity], [c, 2]] as const) g.entities.mutate(e.id, 'script', (x) => { x.downedS = s; });
  g.run(2);
  assert.deepEqual([a.downedS, b.downedS > 0, c.downedS > 0], [0, true, true]);
  g.run(60 * 61);
  for (const e of [a, b, c]) assert.equal(g.entities.get(e.id)?.downedS ?? 0, 0);
  g.sim.dispose();
});

test('bridge: a body that is gone can be let go, and hundreds may go in one tick', () => {
  const g = street(100, 400);
  const [car, other] = g.all(EntityKind.Vehicle) as [EntityState, EntityState];
  g.sim.takeover(car.id);
  g.run(1);
  g.entities.despawn(car.id);
  assert.doesNotThrow(() => { g.sim.release(car.id); });
  g.entities.despawn(other.id);
  assert.doesNotThrow(() => { g.sim.takeover(other.id); });
  g.run(2);
  assert.deepEqual(g.failed, []);
  const gone = [...g.all(EntityKind.Vehicle), ...g.all(EntityKind.Ped)].map((e) => e.id);
  assert.ok(gone.length > 300, String(gone.length));
  for (const id of gone) g.entities.despawn(id);
  // Rust reports removals in a list of limited length, so a whole street takes two ticks.
  g.run(2);
  assert.deepEqual(g.failed, []);
  for (const id of gone) assert.notEqual(g.sim.currU32[indexOf(id) * AGENT_WORDS + AgentWord.id], id, 'Rust still moves ' + id);
  g.run(200);
  assert.deepEqual(g.failed, []);
  assert.ok(g.slots().length > 200, 'the streets fill up again');
  for (const i of g.slots()) assert.ok(g.entities.get(g.sim.currU32[i * AGENT_WORDS + AgentWord.id]! as EntityId), 'an agent without an entity');
  g.sim.dispose();
});

test('bridge: with every slot taken, the end of all of them hides no newcomer', () => {
  const g = street(100, 412);
  g.run(600);
  const gone = [...g.all(EntityKind.Vehicle), ...g.all(EntityKind.Ped)].map((e) => e.id);
  assert.ok(gone.length >= g.sim.capacity - 4, gone.length + ' of ' + g.sim.capacity);
  for (const id of gone) g.entities.despawn(id);
  g.run(300);
  assert.deepEqual([...new Set(g.failed)], []);
  assert.ok(g.slots().length > 200);
  g.sim.dispose();
});

test('bridge: reset in the middle of a theft and a pursuit leaves nothing of the old game', () => {
  const g = street(), car = g.all(EntityKind.Vehicle)[0]!;
  g.sim.takeover(car.id);
  g.sim.setWarning(4, { x: 5, y: 30, z: 5 });
  g.run(120);
  // Asked for in the tick of the restart: these belong to the old game, too.
  g.sim.startle({ x: 0, y: 30, z: 0 }, 50, 1);
  g.sim.reset(77);
  assert.deepEqual([g.slots().length, [...g.entities.all(EntityKind.Vehicle)].length, [...g.entities.all(EntityKind.Ped)].length], [0, 0, 0]);
  assert.deepEqual(g.sim.pursuit, { state: 'none', pursuers: 0, escape: 0 });
  g.sim.setDensity(30, 60);
  g.run(200);
  assert.deepEqual([g.failed.length, g.broken()], [0, 0]);
  assert.equal(g.slots(AgentFlag.Physics).length, 0);
  assert.equal(g.slots(AgentFlag.Fleeing).length, 0);
  g.sim.dispose();
});

test('bridge: after dispose it is an empty simulation, not a window into freed memory', () => {
  const g = street(), agents = new Agents();
  g.sim.dispose();
  assert.equal([...g.entities.all(EntityKind.Vehicle)].length + [...g.entities.all(EntityKind.Ped)].length, 0);
  assert.equal(g.slots().length, 0);
  assert.doesNotThrow(() => { g.sim.dispose(); g.sim.reset(3); g.sim.setDensity(4, 4); g.sim.step(999, VIEW, 0); g.sim.startle({ x: 0, y: 0, z: 0 }, 5, 1); });
  assert.equal(g.sim.stateHash(), 0);
  agents.update(g.sim, g.entities, 0.5, FIXED_DT);
  assert.equal(agents.list.slice(0, agents.count).filter((v) => v.key !== 'player').length, 0);
});

test('module: starting again frees the old simulation, and one that is stopped while it loads never appears', async () => {
  const { fetch } = globalThis, gate = { open: Promise.resolve() };
  globalThis.fetch = (async () => { await gate.open; return new Response(nav.slice()); }) as typeof fetch;
  try {
    const entities = createEntityStore(), s = { entities, events: createEventBus(() => {}), sim: createEmptySim(), environment: { rain: 0 }, camera: new PerspectiveCamera() } as unknown as Services;
    entities.spawn(EntityKind.Player, { archetype: 'player', authority: 'physics', position: { x: 0, y: 30, z: 0 } });
    const m = createSimModule({ navUrl: 'nav.bin', wasm: { module_or_path: wasmFile } as never })(s), size = (): number => wasm.memory.buffer.byteLength;
    await m.init();
    const first = s.sim as SimBridge;
    await m.init();
    const once = size();
    for (let i = 0; i < 4; i++) await m.init();
    assert.ok(size() - once < 2e6, 'four restarts keep ' + ((size() - once) / 1e6).toFixed(1) + ' MB more');
    assert.notEqual(s.sim, first);
    assert.equal(first.stateHash(), 0, 'the old one is gone');
    s.sim.setDensity(10, 10);
    for (let t = 1; t < 10; t++) m.tick!.sim!({ tick: t, dt: FIXED_DT, timeS: t * FIXED_DT });
    assert.ok([...entities.all(EntityKind.Ped)].length > 0);
    m.dispose();
    const last = s.sim;
    let go = (): void => {};
    gate.open = new Promise((ok) => { go = ok; });
    const loading = m.init();
    m.dispose();
    go();
    await loading;
    assert.equal(s.sim, last, 'a simulation that nobody owns');
  } finally { globalThis.fetch = fetch; }
});

test('loop: ten minutes in the background are at most five ticks, and nobody is thrown across the street', () => {
  const g = street(), before = new Map(g.slots().map((i) => [g.sim.currU32[i * AGENT_WORDS + AgentWord.id]!, g.sim.currF32.slice(i * AGENT_WORDS, i * AGENT_WORDS + 3)]));
  let ticks = 0;
  const loop = createLoop([{ name: 'sim', async init() {}, dispose() {}, tick: { sim() { ticks++; g.run(1); } } }], { beforeTick() {}, afterTick() {}, onError(_m, _p, e) { throw e; } });
  loop.advance(600);
  assert.ok(ticks <= MAX_SUBSTEPS, String(ticks));
  let most = 0;
  for (const i of g.slots()) { const o = i * AGENT_WORDS, p = before.get(g.sim.currU32[o + AgentWord.id]!); if (p) most = Math.max(most, Math.hypot(g.sim.currF32[o]! - p[0]!, g.sim.currF32[o + 2]! - p[2]!)); }
  assert.ok(most > 0 && most < 25 * MAX_SUBSTEPS * FIXED_DT, 'largest step ' + most);
  assert.deepEqual(g.failed, []);
  g.sim.dispose();
});

// ---- what is drawn

const TILTS = ['accel', 'turn'] as const;
/** One agent whose record the test writes. */
function single(key: ArchetypeKey = 'sedan') {
  const prev = new Float32Array(AGENT_WORDS), curr = new Float32Array(AGENT_WORDS), pu = new Uint32Array(prev.buffer), cu = new Uint32Array(curr.buffer), store = createEntityStore(), agents = new Agents(), a = ARCHETYPES[key];
  const sim = { capacity: 1, prevF32: prev, currF32: curr, currU32: cu } as unknown as SimPort;
  let id = makeEntityId(a.kind, 1, 0);
  return {
    agents,
    respawn(generation: number): void { id = makeEntityId(a.kind, generation, 0); },
    /** One tick and one picture after it. */
    show(p: { x?: number; z?: number; yaw?: number; vx?: number; vz?: number; pitch?: number }, dt = FIXED_DT): Visual | null {
      prev.set(curr);
      curr.fill(0);
      curr[0] = p.x ?? 0; curr[2] = p.z ?? 0; curr[3] = p.yaw ?? 0; curr[AgentWord.vx] = p.vx ?? 0; curr[AgentWord.vz] = p.vz ?? 0; curr[AgentWord.pitch] = p.pitch ?? 0;
      cu[AgentWord.id] = id; cu[AgentWord.archetype] = a.index; cu[AgentWord.flags] = AgentFlag.Active;
      if (pu[AgentWord.id] === 0) prev.set(curr);
      agents.update(sim, store, 1, dt);
      return agents.get(id);
    },
  };
}

test('agents: whoever appears at full speed has not just accelerated to it', () => {
  for (const dt of [1 / 144, 1 / 60, 0.1]) {
    const g = single();
    const v = g.show({ vz: -12 }, dt)!;
    assert.deepEqual([v.ahead, v.speed, v.accel, v.turn], [12, 12, 0, 0]);
    assert.ok(Math.abs(g.show({ z: -12 * dt, vz: -12 }, dt)!.accel) < 1e-6);
    // The next one in the same slot, out of the pool.
    g.respawn(2);
    assert.deepEqual(TILTS.map((k) => g.show({ x: 90, vz: 9, yaw: 2 }, dt)![k]), [0, 0]);
  }
});

test('agents: a teleport is a cut, for the tilt and for the motion vectors', () => {
  const g = single('studentA');
  let z = 0;
  for (let i = 0; i < 60; i++) { z -= 5 * FIXED_DT; g.show({ z, vz: -5, yaw: i * 0.02, pitch: 0.2 }); }
  assert.ok(g.agents.list[0]!.turn > 0.5);
  const v = g.show({ x: 300, yaw: 3 })!;
  assert.deepEqual([v.accel, v.turn, v.moved, v.ahead], [0, 0, 0, 0]);
  assert.deepEqual([v.px, v.pz, v.pyaw, v.ppitch, v.proll], [v.x, v.z, v.yaw, v.pitch, v.roll]);
  assert.ok(TILTS.every((k) => Math.abs(g.show({ x: 300, yaw: 3 })![k]) < 1e-6), 'nothing swings on afterwards');
});

test('agents: turned round on the spot is a jerk, not a spin of thirty turns a second', () => {
  const g = single('studentA');
  for (let i = 0; i < 5; i++) g.show({ vz: -3 });
  const v = g.show({ yaw: Math.PI * 0.99, vz: -3 })!;
  assert.ok(v.turn > 0 && v.turn <= 15 * (1 - Math.exp(-FIXED_DT / 0.12)) + 1e-9, String(v.turn));
});

test('agents: a fast car on a slow machine is still a car that drives', () => {
  const g = single(), dt = 0.1, speed = 32;
  let at = 0;
  for (let i = 0; i < 10; i++) {
    // Along a diagonal, where both axes count. Ticks lie between two pictures, so the last one is close by.
    at += speed * dt;
    const d = at * Math.SQRT1_2, v = speed * Math.SQRT1_2;
    g.show({ x: d, z: -d, vx: v, vz: -v, yaw: -Math.PI / 4 }, dt);
  }
  assert.ok(Math.abs(g.agents.list[0]!.moved - speed * dt) < 0.01, 'the wheels stand still: ' + g.agents.list[0]!.moved);
});

test('agents: one bad pose is held for that picture and does not stay in the smoothed values', () => {
  const store = createEntityStore(), agents = new Agents(), sim = createEmptySim(), id = store.spawn(EntityKind.Vehicle, { archetype: 'sedan', authority: 'physics', position: { x: 1, y: 2, z: 3 } });
  const frame = (f: (e: EntityState) => void): Visual => { store.beginTick(); store.mutate(id, 'physics', f); agents.update(sim, store, 1, FIXED_DT); return agents.get(id)!; };
  const sound = (v: Visual): void => { for (const [k, n] of Object.entries(v)) if (typeof n === 'number') assert.ok(Number.isFinite(n), k + ' is ' + n); };
  frame((e) => { e.velocity.z = -4; });
  const bad = frame((e) => { e.position.x = NaN; e.velocity.x = NaN; e.yaw = Infinity; });
  sound(bad);
  assert.deepEqual([bad.x, bad.y, bad.z, bad.moved], [1, 2, 3, 0]);
  assert.equal(agents.count, 1, 'it does not flicker');
  const speed = frame((e) => { e.position.x = 1; e.yaw = 0; e.velocity.x = NaN; });
  sound(speed);
  let v = speed;
  for (let i = 0; i < 5; i++) v = frame((e) => { e.velocity.x = 0; e.velocity.z = -4; });
  sound(v);
  assert.deepEqual([v.x, v.ahead, v.speed], [1, 4, 4]);
  // One that begins nowhere is not drawn until it is somewhere.
  const lost = store.spawn(EntityKind.Ped, { archetype: 'studentA', authority: 'script', position: { x: NaN, y: 0, z: 0 } });
  agents.update(sim, store, 1, FIXED_DT);
  assert.equal(agents.get(lost), null);
});

test('agents: two minutes on the shipped streets with a player who jumps across the map', () => {
  const g = street(60, 120), agents = new Agents(), known = new Set<EntityId>();
  let born = 0, most = { accel: 0, turn: 0 };
  for (let i = 0; i < 7200; i++) {
    if (i % 1200 === 600) g.move(g.player, (e) => { const [x, z] = STOPS[(i / 600) % 6]!.at; e.position.x = x; e.position.z = z; });
    g.run(1);
    if (i % 2) continue;
    agents.update(g.sim, g.entities, 0.5, 2 * FIXED_DT);
    for (const v of agents.list.slice(0, agents.count)) {
      assert.ok(Number.isFinite(v.x + v.y + v.z + v.yaw + v.pitch + v.roll + v.accel + v.turn + v.moved), v.key);
      if (!known.has(v.id)) { known.add(v.id); born++; assert.deepEqual([v.accel, v.turn, v.moved], [0, 0, 0], v.key); }
      for (const k of TILTS) most[k] = Math.max(most[k], Math.abs(v[k]));
    }
  }
  assert.ok(born > 400, String(born));
  assert.ok(most.accel <= 15 && most.turn <= 15, JSON.stringify(most));
  assert.deepEqual(g.failed, []);
  g.sim.dispose();
});

// ---- the shuttle

const readJson = (name: string): unknown => JSON.parse(readFileSync(join(root, 'public/content/' + name + '.json'), 'utf8'));
const games = new WeakMap<Services, Game>(), { script } = Game.prototype;
Game.prototype.script = function (this: Game, c): void { games.set(this.s, this); script.call(this, c); };
after(() => { Game.prototype.script = script; });
const stopOf = (id: ShuttleStop['id']): ShuttleStop => STOPS.find((q) => q.id === id)!;

async function campus(from: ShuttleStop['id']) {
  const world = map(), storage = new Map<string, string>(), disk = { full: false }, errors: string[] = [], [x, z] = stopOf(from).at;
  const missionFiles = ['story', 'side'].flatMap((d) => (readJson(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: readJson(d + '/' + n) })));
  const shipped = checkContent({ activities: readJson('activities'), map: readJson('map'), opening: readJson('opening'), missions: missionFiles }, contentSpecs);
  // One cart stands on a roof that only the finished building brings along.
  const content: typeof shipped = { ...shipped, map: { ...shipped.map, rides: shipped.map.rides.filter((q) => world.ground(q.at[0], q.at[1]) !== null) } };
  const random = createRandom(11), input = createInput(), entities = createEntityStore(), environment = createEnvironment();
  const fail = (where: string, e: unknown): void => { errors.push(where + ': ' + (e instanceof Error ? e.message : String(e))); };
  const events = createEventBus(fail), none = <T>(name: string): T => new Proxy({}, { get: (_, k) => { throw new Error(name + '.' + String(k) + ' is not here'); } }) as T;
  const save = createSave({ getItem: (k) => storage.get(k) ?? null, setItem(k, v) { if (disk.full) throw new Error('QuotaExceededError'); storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  const s = {
    world, physics: none('physics'), sim: createEmptySim(), materials: none('materials'), environment: environment.port, entities, events, input: input.port, assets: none('assets'), places: null,
    quality: createQuality('low'), save, hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n: string) => random.stream(n),
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, fail).registry;
  save.write({
    version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 780, player: { position: { x, y: world.ground(x, z)!.y, z }, yaw: 0, health: 100, money: 1000, credits: 0, warningPoints: 0 },
    missions: Object.fromEntries([...content.missions, { id: 'opening' }].map((m) => [m.id, { state: 'done' as const, step: 0, best: 1 }])), collectibles: [], unlockedRespawns: [], progress: { day: 3 },
  });
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig), physics = physicsModule(s), shuttle = createCampusShuttleTravel(s, { headless: true, audioContext: null });
  const modules: GameModule[] = [environment.module, physics, createGameplay(s, () => Promise.resolve(content)), shuttle, player.module, cam.module];
  const loop = createLoop(modules, { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); } });
  await physics.init();
  for (const m of modules) if (m !== physics) await m.init();
  player.control.spawn({ x, y: world.ground(x, z)!.y + 0.02, z }, 0);
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  environment.port.timeScale = 0;
  const run = (seconds: number): void => { for (let i = 0; i < Math.round(seconds * 60); i++) { loop.runTicks(1); loop.runFrame(FIXED_DT, 1); } };
  run(0.2);
  const me = (): Readonly<EntityState> => entities.get(entities.playerId)!, api = campusShuttleOf(s)!, game = games.get(s)!;
  const choose = (to: ShuttleStop['id']): boolean => api.choose(STOPS.indexOf(stopOf(to)) + 1);
  /** Metres the legs get within two seconds, straight ahead. */
  const walk = (): number => { const p = { ...me().position }; input.port.inject('moveForward', 1, 120); run(2.1); return Math.hypot(me().position.x - p.x, me().position.z - p.z); };
  const back = (id: ShuttleStop['id']): void => { game.body.place(...stopOf(id).at, 0); run(0.2); };
  return { s, world, game, api, me, run, walk, choose, back, player, shuttle, disk, errors, ride(to: ShuttleStop['id']): void { assert.ok(api.open(), 'no map: ' + api.blocked()); assert.ok(choose(to)); run(CARD_S + REVEAL_MAX_S + 0.2); }, end(): void { for (const m of [...modules].reverse()) m.dispose(); } };
}

/** On paving outdoors, in reach of the stop, off the road and with feet on the ground. */
function assertArrived(r: Awaited<ReturnType<typeof campus>>, id: ShuttleStop['id'], reach: number): void {
  const p = r.me().position, stop = stopOf(id), g = r.world.ground(p.x, p.z)!, road = r.world.nearestRoad(p.x, p.z, { drivable: true, maxDistance: 60 });
  assert.equal(r.api.phase, null, id);
  assert.equal(r.game.body.frozen, false, id);
  assert.ok(Math.hypot(p.x - stop.at[0], p.z - stop.at[1]) <= reach, id + ': ' + Math.hypot(p.x - stop.at[0], p.z - stop.at[1]).toFixed(2) + ' m away');
  assert.ok(Math.abs(p.y - g.y) < 0.06, id + ' stands ' + (p.y - g.y).toFixed(3) + ' m above the ground');
  assert.ok(Math.abs(g.y - r.world.ground(...stop.at)!.y) < FLOOR_M, id);
  assert.equal(r.world.buildingAt(p.x, p.z), null, id);
  assert.ok(!road || road.distance > road.width / 2, id + ' stands on ' + road?.name);
}

test('shuttle: every one of the thirty rides ends on the ground of its stop, with room to walk away', needsMap, async () => {
  const r = await campus('main_gate');
  for (const a of STOPS) for (const b of STOPS) {
    if (a === b) continue;
    r.back(a.id);
    r.ride(b.id);
    assertArrived(r, b.id, 0.1);
  }
  for (const q of STOPS) { r.back(q.id); r.ride(q.id === 'main_gate' ? 'hospital' : 'main_gate'); r.ride(q.id); const m = r.walk(); assert.ok(m > 4, q.id + ': only ' + m.toFixed(2) + ' m'); }
  assert.deepEqual(r.errors, []);
  r.end();
});

test('shuttle: with a vehicle on the stop the ride ends beside it', needsMap, async () => {
  for (const [id, archetype] of [['main_gate', 'bus'], ['hospital', 'bus'], ['law_back', 'van'], ['central_plaza', 'sedan'], ['hana_square', 'scooter']] as const) {
    const r = await campus('anam_station'), to = stopOf(id), car = r.game.body.spawnVehicle(archetype, to.at[0], to.at[1], to.yaw);
    r.run(1);
    const before = { ...r.s.entities.get(car)!.position };
    r.ride(id);
    assertArrived(r, id, BOARD_RADIUS_M);
    const v = r.s.entities.get(car)!, p = r.me().position, [l, w] = ARCHETYPES[archetype].size, dx = p.x - v.position.x, dz = p.z - v.position.z, sin = Math.sin(v.yaw), cos = Math.cos(v.yaw);
    assert.ok(Math.abs(dx * sin + dz * cos) > l / 2 || Math.abs(dx * cos - dz * sin) > w / 2, 'inside the ' + archetype + ' at ' + id);
    assert.ok(Math.hypot(v.position.x - before.x, v.position.z - before.z) < 0.05, 'the ' + archetype + ' was pushed away');
    assert.ok(r.api.open(), 'the stop still answers');
    r.api.close();
    const m = r.walk();
    assert.ok(m > 0.5, id + ', ' + archetype + ': stuck, ' + m.toFixed(2) + ' m');
    assert.deepEqual(r.errors, []);
    r.end();
  }
});

test('shuttle: with no room at all the ride does not begin, and costs nothing', needsMap, async () => {
  const r = await campus('anam_station'), to = stopOf('main_gate'), [x, z] = to.at, y = r.world.ground(x, z)!.y, at = { ...r.me().position }, clock = r.s.environment.clockMinutes;
  r.s.physics.addStatic('test.block', { shape: 'box', half: { x: 6, y: 3, z: 6 } }, { x, y, z }, 0, 'stone');
  r.ride('main_gate');
  assert.deepEqual([r.api.phase, r.api.rides, r.s.environment.clockMinutes, r.game.body.frozen], [null, 0, clock, false]);
  assert.ok(Math.hypot(r.me().position.x - at.x, r.me().position.z - at.z) < 0.1);
  assert.ok(r.s.hud.toasts.length > 0, 'the player is told');
  r.s.physics.removeOwner('test.block');
  r.ride('main_gate');
  assertArrived(r, 'main_gate', 0.1);
  assert.deepEqual(r.errors, []);
  r.end();
});

test('shuttle: a full disk costs the save of one ride, not a ride per tick', needsMap, async () => {
  const r = await campus('anam_station'), clock = r.s.environment.clockMinutes;
  const realSave = r.game.save.bind(r.game);
  r.disk.full = true;
  r.game.save = () => { realSave(); throw new Error('QuotaExceededError'); };
  r.ride('main_gate');
  r.run(2);
  assertArrived(r, 'main_gate', 0.1);
  assert.equal(r.api.rides, 1);
  assert.ok(r.s.environment.clockMinutes - clock <= 5, 'the clock ran ' + (r.s.environment.clockMinutes - clock) + ' minutes');
  assert.ok(r.errors.length >= 1 && r.errors.every((e) => e.includes('QuotaExceededError')), 'the error is still reported');
  r.game.save = realSave;
  r.disk.full = false;
  r.game.save();
  const saved = r.s.save.read();
  assert.equal(saved.status === 'ok' && saved.save.progress[RIDES_KEY], 1);
  r.end();
});

test('shuttle: one ride at a time, none from a car, and a car boarded meanwhile ends it', needsMap, async () => {
  const r = await campus('main_gate'), [x, z] = stopOf('main_gate').at, car = r.game.body.spawnVehicle('sedan', x + 2.4, z, 0);
  r.run(0.5);
  assert.ok(r.player.control.enter(car));
  r.run(0.1);
  assert.deepEqual([r.api.blocked(), r.api.open(), r.api.phase], ['vehicle', false, null]);
  assert.ok(r.player.control.exit());
  r.back('main_gate');
  assert.ok(r.api.open());
  assert.equal(r.api.open(), false);
  assert.ok(r.choose('anam_station'));
  for (const id of ['hospital', 'anam_station', 'law_back'] as const) assert.equal(r.choose(id), false);
  assert.deepEqual([r.api.open(), r.api.close()], [false, false]);
  r.run(3);
  assertArrived(r, 'anam_station', 0.1);
  assert.equal(r.api.rides, 1);
  r.back('main_gate');
  assert.ok(r.api.open() && r.choose('hospital'));
  r.run(0.1);
  r.game.body.sit(car);
  r.run(3);
  assert.deepEqual([r.api.phase, r.api.rides, r.me().vehicle, r.game.body.frozen], [null, 1, car, false]);
  assert.ok(Math.hypot(r.me().position.x - x, r.me().position.z - z) < 6, 'the car stayed behind');
  assert.deepEqual(r.errors, []);
  r.end();
});

test('shuttle: a restart during the ride gives the next player legs', needsMap, async () => {
  const r = await campus('anam_station'), [x, z] = stopOf('main_gate').at, old = r.me().id;
  assert.ok(r.api.open() && r.choose('main_gate'));
  r.run(0.1);
  r.s.physics.remove(old);
  r.s.entities.despawn(old);
  r.shuttle.reset!(1);
  r.player.control.spawn({ x, y: r.world.ground(x, z)!.y + 0.02, z }, 0);
  r.run(0.3);
  assert.equal(r.game.body.frozen, false);
  assert.ok(r.api.open(), 'the shuttle runs again');
  r.api.close();
  assert.ok(r.walk() > 4);
  assert.deepEqual(r.errors, []);
  r.end();
});

test('lines: the three buses of campus_transit run without a gap, on the ground and on the road', needsMap, () => {
  const w = map(), routes = buildTransitRoutes(w), walks = new Set(['footway', 'sidewalk', 'crossing', 'steps', 'path', 'pedestrian', 'corridor', 'cycleway']);
  // Streets overlap where they meet, so the nearest centreline is not always the one that is driven on.
  const lanes = w.roads.filter((r) => !walks.has(r.kind)).flatMap((r) => r.points.slice(1).map((b, i) => ({ a: r.points[i]!, b, half: r.width / 2 })));
  const onRoad = (x: number, z: number): boolean => lanes.some(({ a, b, half }) => { const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(a.x + dx * t - x, a.z + dz * t - z) <= half; });
  assert.equal(routes.length, 3);
  for (const q of routes) {
    assert.equal(q.stops.length, q.spec.stops.length, q.spec.id);
    q.points.forEach((p, i) => {
      const n = q.points[(i + 1) % q.points.length]!, g = w.ground(p.x, p.z);
      assert.ok(Math.hypot(n.x - p.x, n.z - p.z) < 2 * q.step, q.spec.id + ' jumps at ' + i);
      assert.ok(g && Math.abs(g.y - p.y) < 0.3, q.spec.id + ' leaves the ground at ' + i + ': ' + (g ? (p.y - g.y).toFixed(2) : 'none'));
      assert.equal(w.buildingAt(p.x, p.z), null, q.spec.id + ' in a building at ' + i);
      assert.ok(onRoad(p.x, p.z), q.spec.id + ' beside the road at ' + i);
    });
  }
});
