import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import { EntityKind, NO_ENTITY, SIM_INDEX_LIMIT, indexOf, kindOf } from '../contracts/entity.ts';
import type { EntityId, EntityState, EntityStore } from '../contracts/entity.ts';
import type { EventBus } from '../contracts/events.ts';
import { FIXED_DT } from '../contracts/loop.ts';
import type { Vec3 } from '../contracts/math.ts';
import { AGENT_WORDS, AgentFlag, AgentWord, RECORD_WORDS, SIM_ABI_VERSION, SimCommand, SimEvent } from '../contracts/sim.ts';
import type { SimPort } from '../contracts/sim.ts';
import { ARCHETYPE_KEYS, PrivateCommand, PrivateEvent, archetypeHash } from './abi.ts';

/** The part of the wasm-bindgen class that the bridge uses. Tests replace it with a fake. */
export interface SimCore {
  load_nav(bytes: Uint8Array): boolean;
  last_error(): string;
  step(tick: number, dt: number, obstacles: number, commands: number): number;
  reset(seed: number): void;
  prev_ptr(): number; curr_ptr(): number; obstacles_ptr(): number; commands_ptr(): number; events_ptr(): number;
  state_hash(): number;
  pursuit_state(): number; pursuers(): number; escape(): number;
  free?(): void;
}
export interface SimWasm {
  readonly memory: { readonly buffer: ArrayBuffer };
  abiVersion(): number;
  archetypeHash(): number;
  create(seed: number, agents: number, obstacles: number, commands: number): SimCore;
}
export interface BridgeDeps { readonly entities: EntityStore; readonly events: EventBus }
export interface ViewInput { readonly x: number; readonly y: number; readonly z: number; /** radians */ readonly yaw: number; /** half of the horizontal angle, radians */ readonly half: number }
export interface SimBridge extends SimPort {
  /** Reads the world, runs one tick in Rust and writes the results back. */
  step(tick: number, view: ViewInput | null, rain: number): void;
  reset(seed: number): void;
  /** Events that Rust reported in the last step, by type number. For tests and tools. */
  readonly eventCounts: ReadonlyMap<number, number>;
  dispose(): void;
}
/** 'vehicle.honked' joined GameEvents after this branch began. This type fits the contract before and after that change. */
interface HonkBus { emit(k: 'vehicle.honked', e: { vehicle: EntityId; at: Vec3 }): void }
const AGENTS = 512;
/** Commands that callers may give in one tick. */
const CALLER_COMMANDS = 254;
/** Beside those of the callers there is room for the camera, the rain and one command about every agent. */
export const CAPACITY = { agents: AGENTS, obstacles: 256, commands: CALLER_COMMANDS + 2 + AGENTS } as const;
/** Rust reports every removal in a list of 512 events. The rest of it stays free for what Rust removes and creates by itself in the same tick. */
const REMOVALS_PER_TICK = 300;
const OBSTACLE_RANGE = 120;
const PURSUIT_STATES = ['none', 'suspicious', 'chasing', 'searching'] as const;
const OBSTACLE_KINDS = [EntityKind.Ped, EntityKind.Vehicle, EntityKind.Pursuer, EntityKind.Animal, EntityKind.Boss, EntityKind.Prop] as const;
/** The map is two kilometres wide. A larger number is a mistake, and a search around it would count grid cells without end. */
const LARGEST = 1e5;
/** Every number is one, and none is larger than the world. */
const sound = (a: number, b = 0, c = 0, d = 0, e = 0): boolean => Math.abs(a) <= LARGEST && Math.abs(b) <= LARGEST && Math.abs(c) <= LARGEST && Math.abs(d) <= LARGEST && Math.abs(e) <= LARGEST;
interface Place { x: number; y: number; z: number; yaw: number }
interface Waiting { op: number; target: number; f: readonly number[] }

/** Stops the start of the game when Rust and TypeScript do not agree on the shared memory. */
export function checkAbi(wasm: SimWasm): void {
  const abi = wasm.abiVersion();
  if (abi !== SIM_ABI_VERSION) throw new Error(`simulation ABI mismatch: anam_sim.wasm has version ${abi}, src/contracts/sim.ts expects ${SIM_ABI_VERSION}. Run tools/build_sim.`);
  const theirs = wasm.archetypeHash(), ours = archetypeHash();
  if (theirs !== ours) throw new Error(`archetype tables differ: anam_sim.wasm has hash ${theirs}, src/contracts/archetypes.ts gives ${ours}. Update crates/sim/src/archetype.rs and run tools/build_sim.`);
}

export function createSimBridge(wasm: SimWasm, nav: Uint8Array, seed: number, deps: BridgeDeps): SimBridge {
  checkAbi(wasm);
  const { entities, events } = deps;
  const core = wasm.create(seed, CAPACITY.agents, CAPACITY.obstacles, CAPACITY.commands);
  if (!core.load_nav(nav)) {
    const why = core.last_error();
    core.free?.();
    throw new Error(`nav.bin was refused: ${why}`);
  }
  let gone = false;

  let buffer: ArrayBuffer | null = null;
  let prevF32 = new Float32Array(0), currF32 = new Float32Array(0), currU32 = new Uint32Array(0);
  let obsF = new Float32Array(0), obsU = new Uint32Array(0), cmdF = new Float32Array(0), cmdU = new Uint32Array(0), evF = new Float32Array(0), evU = new Uint32Array(0);
  const refresh = (): void => {
    if (wasm.memory.buffer === buffer) return;
    const b = buffer = wasm.memory.buffer;
    const f = (p: number, records: number, words: number): Float32Array<ArrayBuffer> => new Float32Array(b, p, records * words);
    const u = (p: number, records: number, words: number): Uint32Array<ArrayBuffer> => new Uint32Array(b, p, records * words);
    prevF32 = f(core.prev_ptr(), CAPACITY.agents, AGENT_WORDS);
    currF32 = f(core.curr_ptr(), CAPACITY.agents, AGENT_WORDS);
    currU32 = u(core.curr_ptr(), CAPACITY.agents, AGENT_WORDS);
    obsF = f(core.obstacles_ptr(), CAPACITY.obstacles, RECORD_WORDS); obsU = u(core.obstacles_ptr(), CAPACITY.obstacles, RECORD_WORDS);
    cmdF = f(core.commands_ptr(), CAPACITY.commands, RECORD_WORDS); cmdU = u(core.commands_ptr(), CAPACITY.commands, RECORD_WORDS);
    evF = f(core.events_ptr(), 1, RECORD_WORDS); evU = u(core.events_ptr(), 1, RECORD_WORDS);
  };
  refresh();

  // Commands wait here until the next step, because Rust reads its buffer only then.
  const queue: Waiting[] = [];
  /** What the bridge itself has to say in this step. Made anew every time, so that a failed step leaves nothing behind. */
  const upkeep: Waiting[] = [];
  const push = (op: number, target: number, f: readonly number[]): void => {
    if (gone) return;
    if (queue.length >= CALLER_COMMANDS) throw new Error(`more than ${CALLER_COMMANDS} simulation commands in one tick`);
    queue.push({ op, target, f });
  };
  const taken = new Set<EntityId>();
  const adopted = new Set<EntityId>();
  /** Last sound place of the player and of every body that physics holds. */
  const places = new Map<EntityId, Place>();
  const counts = new Map<number, number>();
  const near: EntityId[] = [];
  let state: SimPort['pursuit'] = { state: 'none', pursuers: 0, escape: 0 };
  let announced = 'none/0';

  const size = (s: Readonly<EntityState>): readonly [number, number] => {
    const a = ARCHETYPES[s.archetype as ArchetypeKey];
    if (!a) throw new Error(`entity ${s.id} has the unknown archetype "${s.archetype}"`);
    return [a.size[0] * 0.5, a.size[1] * 0.5];
  };
  let obstacles = 0;
  /** Where a body is. One with broken numbers is where it was last seen, and nowhere (null) when nobody has seen it. */
  const placeOf = (id: EntityId, s: Readonly<EntityState>): Readonly<Place> | null => {
    const { x, y, z } = s.position, p = places.get(id);
    if (!sound(x, y, z, s.yaw)) return p ?? null;
    if (!p) return { x, y, z, yaw: s.yaw };
    p.x = x; p.y = y; p.z = z; p.yaw = s.yaw;
    return p;
  };
  const remember = (id: EntityId, s: Readonly<EntityState>): void => { const p = placeOf(id, s); if (p && !places.has(id)) places.set(id, p); };
  const obstacle = (id: EntityId, body: Readonly<EntityState>): void => {
    if (obstacles >= CAPACITY.obstacles) throw new Error(`more than ${CAPACITY.obstacles} simulation obstacles: ${taken.size} taken over, ${near.length} near the player`);
    const [l, w] = size(body), p = placeOf(id, body);
    if (!p) return;
    const o = obstacles++ * RECORD_WORDS, { x: vx, z: vz } = body.velocity, moves = sound(vx, vz);
    obsU[o] = id;
    obsF[o + 1] = p.x; obsF[o + 2] = p.y; obsF[o + 3] = p.z;
    obsF[o + 4] = p.yaw; obsF[o + 5] = moves ? vx : 0; obsF[o + 6] = moves ? vz : 0;
    obsU[o + 7] = Math.round(w * 100) | (Math.round(l * 100) << 16);
  };
  const gap2 = (id: EntityId, x: number, z: number): number => { const p = entities.get(id)!.position; return (p.x - x) ** 2 + (p.z - z) ** 2; };
  const writeObstacles = (): void => {
    obstacles = 0;
    const me = entities.get(entities.playerId);
    // Bodies in physics keep their obstacle at any distance: without it Rust would report a fault.

    if (!me) {
      for (const id of taken) obstacle(id, entities.get(id)!);
      return;
    }
    remember(me.id, me);
    const at = placeOf(me.id, me), x = at?.x ?? NaN, z = at?.z ?? NaN;
    const ride = me.vehicle === null ? null : entities.get(me.vehicle);
    obstacle(me.id, ride ?? me);
    for (const id of taken) obstacle(id, entities.get(id)!);
    near.length = 0;
    if (!at) return;
    entities.query(x, z, OBSTACLE_RANGE, OBSTACLE_KINDS, near);
    let others = 0;
    for (const id of near) {
      const s = entities.get(id)!;
      if (s.authority === 'sim' || taken.has(id) || id === me.id || id === me.vehicle || s.vehicle !== null) continue;
      near[others++] = id;
    }
    near.length = others;
    // The crowd of a mission can be larger than the list. Then the farthest bodies are left out: nobody runs into them soon.
    const room = Math.max(0, CAPACITY.obstacles - obstacles);
    if (others > room) {
      near.sort((a, b) => gap2(a, x, z) - gap2(b, x, z) || a - b);
      near.length = room;
    }
    for (const id of near) obstacle(id, entities.get(id)!);
  };

  const at = (o: number): Vec3 => ({ x: evF[o + 4]!, y: evF[o + 5]!, z: evF[o + 6]! });
  const alive = (id: number): EntityId | null => (entities.get(id as EntityId) ? (id as EntityId) : null);
  const readEvents = (n: number): void => {
    let fault: EntityId | null = null;
    evF = new Float32Array(wasm.memory.buffer, core.events_ptr(), n * RECORD_WORDS);
    evU = new Uint32Array(wasm.memory.buffer, core.events_ptr(), n * RECORD_WORDS);
    counts.clear();
    for (let i = 0; i < n; i++) {
      const o = i * RECORD_WORDS, kind = evU[o]!, a = evU[o + 1]! as EntityId, b = evU[o + 2]!, value = evF[o + 7]!;
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      switch (kind) {
        case SimEvent.Spawned: {
          const archetype = ARCHETYPE_KEYS.get(b);
          if (!archetype) throw new Error(`the simulation created the unknown archetype ${b}`);
          entities.adopt(a, { archetype, position: at(o), yaw: value });
          adopted.add(a);
          break;
        }
        case SimEvent.Despawned:
          entities.despawn(a);
          adopted.delete(a);
          taken.delete(a);
          places.delete(a);
          break;
        case SimEvent.Caught: events.emit('player.caught', { by: a }); break;
        case SimEvent.Honk: (events as unknown as HonkBus).emit('vehicle.honked', { vehicle: a, at: at(o) }); break;
        case PrivateEvent.Downed: {
          entities.mutate(a, 'sim', (s) => { s.downedS = Math.max(s.downedS, value); });
          events.emit('entity.downed', { id: a, by: alive(b) });
          break;
        }
        case PrivateEvent.BossHit: {
          const target = alive(b);
          if (target !== null) events.emit('entity.damaged', { target, source: a, amount: kindOf(target) === EntityKind.Player ? 35 : 100, cause: 'boss' });
          break;
        }
        // Reported after the others, or the agents they announce would never get their entities.
        case PrivateEvent.AbiFault: fault ??= a; break;
        default: break;
      }
    }
    if (fault !== null) throw new Error(`simulation fault: agent ${fault} belongs to physics but had no obstacle record`);
  };
  const copyPoses = (): void => {
    for (let slot = 0; slot < CAPACITY.agents; slot++) {
      const o = slot * AGENT_WORDS, id = currU32[o + AgentWord.id]! as EntityId;
      if (id === NO_ENTITY) continue;
      const s = entities.get(id);
      if (!s) {
        // Removed by someone else, and Rust hears of it with the next step.
        if (adopted.has(id)) continue;
        throw new Error(`agent ${id} in slot ${slot} has no entity`);
      }
      if (s.authority !== 'sim') continue;
      const down = (currU32[o + AgentWord.flags]! & AgentFlag.Downed) !== 0;
      entities.mutate(id, 'sim', (e) => {
        e.position.x = currF32[o]!; e.position.y = currF32[o + 1]!; e.position.z = currF32[o + 2]!;
        e.yaw = currF32[o + 3]!; e.pitch = currF32[o + 8]!; e.roll = currF32[o + 9]!;
        e.velocity.x = currF32[o + 4]!; e.velocity.y = currF32[o + 5]!; e.velocity.z = currF32[o + 6]!;
        e.downedS = down ? Math.max(e.downedS - FIXED_DT, FIXED_DT) : 0;
      });
    }
  };
  /** Gameplay may knock someone out by setting downedS. Rust has to know, or the agent would walk on. */
  const readKnockOuts = (): void => {
    for (const id of adopted) {
      const s = entities.get(id);
      if (!s || s.authority !== 'sim' || s.kind !== EntityKind.Ped) continue;
      if (Number.isNaN(s.downedS)) entities.mutate(id, 'sim', (e) => { e.downedS = 0; });
      if (s.downedS <= 0) continue;
      const flags = currU32[indexOf(id) * AGENT_WORDS + AgentWord.flags]!;
      if ((flags & AgentFlag.Downed) === 0) upkeep.push({ op: PrivateCommand.Down, target: id, f: [s.downedS] });
    }
  };
  /** Someone else removed the entity of a live agent: Rust has to forget it too. The agent stays on the list until Rust says that it has. */
  const readRemovals = (): void => {
    let left = REMOVALS_PER_TICK;
    for (const id of adopted) {
      if (entities.get(id)) continue;
      places.delete(id);
      // A body of physics goes at once: without an entity it has no obstacle, and Rust would report a fault.
      if (taken.delete(id) || left-- > 0) upkeep.push({ op: SimCommand.Despawn, target: id, f: [] });
    }
  };
  // A stolen car has no driver any more: after its release it stays where it is.
  const stopListening = events.on('vehicle.entered', (e) => { if (adopted.has(e.vehicle)) push(PrivateCommand.Abandon, e.vehicle, []); });
  const own = (id: EntityId, what: string): void => {
    if (indexOf(id) >= SIM_INDEX_LIMIT || !adopted.has(id)) throw new Error(`${what}: entity ${id} does not belong to the simulation`);
  };

  return {
    capacity: CAPACITY.agents,
    get prevF32() { return prevF32; },
    get currF32() { return currF32; },
    get currU32() { return currU32; },
    get pursuit() { return state; },
    eventCounts: counts,
    setDensity(vehicles, peds) { if (!Number.isNaN(vehicles + peds)) push(SimCommand.Density, 0, [vehicles, peds]); },
    setWarning(level, p) {
      if (Number.isNaN(level)) return;
      // Without a sound place the search begins where the player was last seen.
      const at = sound(p.x, p.y, p.z) ? p : places.get(entities.playerId) ?? { x: 0, y: 0, z: 0 };
      push(SimCommand.SetWarning, Math.trunc(Math.max(0, Math.min(5, level))), [at.x, at.y, at.z]);
    },
    startle(p, radius, strength) { if (sound(p.x, p.y, p.z, radius, strength)) push(SimCommand.Startle, 0, [p.x, p.y, p.z, radius, strength]); },
    takeover(id) {
      own(id, 'takeover');
      const s = entities.get(id);
      if (!s || taken.has(id)) return;
      push(SimCommand.Takeover, id, []);
      entities.setAuthority(id, 'physics');
      taken.add(id);
      remember(id, s);
    },
    release(id) {
      own(id, 'release');
      const s = entities.get(id);
      if (!s || !taken.has(id)) return;
      const p = placeOf(id, s), { x: vx, z: vz } = s.velocity, moves = sound(vx, vz);
      if (!p) throw new Error(`release: entity ${id} was never at a sound place`);
      push(SimCommand.Release, id, [p.x, p.y, p.z, p.yaw, moves ? vx : 0, moves ? vz : 0]);
      taken.delete(id);
      places.delete(id);
      entities.setAuthority(id, 'sim');
    },
    disguise(factor) { if (!Number.isNaN(factor)) push(SimCommand.Disguise, 0, [factor]); },
    stateHash: () => (gone ? 0 : core.state_hash() >>> 0),

    step(tick, view, rain) {
      if (gone) return;
      refresh();
      upkeep.length = 0;
      readRemovals();
      readKnockOuts();
      // Without a sound one Rust goes on with the last camera.
      if (view && sound(view.x, view.y, view.z, view.yaw, view.half)) upkeep.push({ op: PrivateCommand.View, target: 0, f: [view.x, view.y, view.z, view.yaw, view.half] });
      upkeep.push({ op: PrivateCommand.Rain, target: 0, f: [Number.isNaN(rain) ? 0 : rain] });
      let commands = 0;
      for (const list of [queue, upkeep]) for (const c of list) {
        const o = commands++ * RECORD_WORDS;
        cmdU[o] = c.op; cmdU[o + 1] = c.target;
        for (let k = 0; k < 6; k++) cmdF[o + 2 + k] = c.f[k] ?? 0;
      }
      writeObstacles();
      const n = core.step(tick, FIXED_DT, obstacles, commands) >>> 0;
      if (n === 0xffffffff) throw new Error(`simulation step failed: ${core.last_error()}`);
      queue.length = 0;
      refresh();
      readEvents(n);
      copyPoses();
      const name = PURSUIT_STATES[core.pursuit_state()]!;
      state = { state: name, pursuers: core.pursuers(), escape: core.escape() };
      const key = `${state.state}/${state.pursuers}`;
      if (key !== announced) {
        announced = key;
        events.emit('pursuit.changed', { state: state.state, pursuers: state.pursuers });
      }
    },
    reset(next) {
      if (gone) return;
      for (const id of adopted) entities.despawn(id);
      adopted.clear(); taken.clear(); places.clear(); counts.clear(); queue.length = 0;
      state = { state: 'none', pursuers: 0, escape: 0 };
      announced = 'none/0';
      core.reset(next >>> 0);
      buffer = null;
      refresh();
    },
    dispose() {
      if (gone) return;
      gone = true;
      stopListening();

      for (const id of adopted) entities.despawn(id);
      adopted.clear(); taken.clear(); places.clear(); counts.clear(); queue.length = upkeep.length = 0;
      state = { state: 'none', pursuers: 0, escape: 0 };
      // Whoever still holds this port must not look into memory that belongs to the next simulation.
      const words = CAPACITY.agents * AGENT_WORDS;
      prevF32 = new Float32Array(words); currF32 = new Float32Array(words); currU32 = new Uint32Array(words);
      core.free?.();
    },
  };
}
