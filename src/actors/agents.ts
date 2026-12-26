import { ARCHETYPES } from '../contracts/archetypes.ts';
import { EntityKind, NO_ENTITY, SIM_INDEX_LIMIT, kindOf } from '../contracts/entity.ts';
import type { EntityId, EntityStore, Pose } from '../contracts/entity.ts';
import { AGENT_WORDS, AgentFlag, AgentWord } from '../contracts/sim.ts';
import type { SimPort } from '../contracts/sim.ts';

/** Low 8 bits of word 15, same numbers as crates/sim/src/abi.rs. Not in the contract yet. */
export const Behaviour = {
  None: 0, Cruise: 1, Yield: 2, Signal: 3, Blocked: 4, Swerve: 5, Manoeuvre: 6, Parked: 7,
  Walk: 16, WaitCross: 17, Cross: 18, Idle: 19, Dodge: 20, Flee: 21, Cower: 22, Down: 23,
} as const;

/** Everything the drawing code knows about one moving thing. Reused between agents, so nothing is allocated while playing. */
export interface Visual {
  id: EntityId; kind: EntityKind; archetype: number; key: string;
  /** 0..1 random numbers that stay with the agent */ seed: number; seed2: number;
  flags: number; behaviour: number;
  /** drawn this frame */ x: number; y: number; z: number; yaw: number; pitch: number; roll: number;
  /** drawn one frame earlier, for motion vectors */ px: number; py: number; pz: number; pyaw: number; ppitch: number; proll: number;
  /** m/s along the body, positive ahead */ ahead: number;
  /** m/s on the ground */ speed: number; vx: number; vz: number;
  /** rad/s, positive to the left */ turn: number;
  /** m/s^2 along the body, smoothed */ accel: number;
  /** metres moved along the body since the last frame */ moved: number;
  /** seconds left lying down as the entity reports it, 0 when up */ downedS: number;
  /** who moves it: the simulation buffer or the entity store */ fromSim: boolean;
  /** what is left of a jump at a hand-over between the two, fades out */ ex: number; ey: number; ez: number; eyaw: number;
  /** seconds since it appeared */ age: number;
  /** metres from the camera */ distance: number;
  stamp: number;
  /** kept by the crowd and the traffic */ slot: number; level: number; fade: number;
}
const blank = (): Visual => ({
  id: NO_ENTITY, kind: EntityKind.Ped, archetype: 0, key: '', seed: 0, seed2: 0, flags: 0, behaviour: 0,
  x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, px: 0, py: 0, pz: 0, pyaw: 0, ppitch: 0, proll: 0,
  ahead: 0, speed: 0, vx: 0, vz: 0, turn: 0, accel: 0, moved: 0, downedS: 0, fromSim: false, ex: 0, ey: 0, ez: 0, eyaw: 0, age: 0, distance: 0, stamp: 0, slot: -1, level: -1, fade: 1,
});

const TAU = Math.PI * 2;
export const wrap = (a: number): number => { const d = a % TAU; return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d; };
/** A larger step within one tick is a teleport and is not smeared over the frame, metres. */
const TELEPORT = 4;
/** Nothing in town turns faster, rad/s. What seems to was set down facing another way. */
const TURN_MOST = 15;
/** Seconds until 63 % of a hand-over jump is gone. */
const HANDOVER_S = 0.09;
const hash = (n: number): number => { let h = Math.imul(n ^ (n >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export const KEY_BY_INDEX: readonly string[] = (() => { const list: string[] = []; for (const [k, a] of Object.entries(ARCHETYPES)) list[a.index] = k; return list; })();
const INDEX_BY_KEY = new Map(Object.entries(ARCHETYPES).map(([k, a]) => [k, a.index]));

/** Pose of one simulation record between two ticks. Returns false when the slot is empty. */
export function readAgent(prev: Float32Array, curr: Float32Array, prevIds: Uint32Array, currU: Uint32Array, slot: number, alpha: number, out: Pose): boolean {
  const o = slot * AGENT_WORDS;
  if ((currU[o + AgentWord.flags]! & AgentFlag.Active) === 0) return false;
  const x = curr[o]!, y = curr[o + 1]!, z = curr[o + 2]!, yaw = curr[o + 3]!, pitch = curr[o + AgentWord.pitch]!, roll = curr[o + AgentWord.roll]!;
  const same = prevIds[o + AgentWord.id] === currU[o + AgentWord.id], ax = prev[o]!, ay = prev[o + 1]!, az = prev[o + 2]!;
  const t = !same || Math.abs(x - ax) + Math.abs(y - ay) + Math.abs(z - az) > TELEPORT ? 1 : alpha, p = out.position;
  if (t === 1) { p.x = x; p.y = y; p.z = z; out.yaw = yaw; out.pitch = pitch; out.roll = roll; return true; }
  p.x = ax + (x - ax) * t; p.y = ay + (y - ay) * t; p.z = az + (z - az) * t;
  out.yaw = prev[o + 3]! + wrap(yaw - prev[o + 3]!) * t; out.pitch = prev[o + AgentWord.pitch]! + (pitch - prev[o + AgentWord.pitch]!) * t; out.roll = prev[o + AgentWord.roll]! + wrap(roll - prev[o + AgentWord.roll]!) * t;
  return true;
}

const KINDS = [EntityKind.Player, EntityKind.Ped, EntityKind.Vehicle, EntityKind.Pursuer, EntityKind.Animal, EntityKind.Boss, EntityKind.Prop] as const;

/** One list of visuals from two sources: the simulation buffers and entities that physics or missions move. */
export class Agents {
  /** Visuals of this frame; only the first count entries are valid. */
  readonly list: Visual[] = [];
  count = 0;
  /** Called when an agent appears and when it is gone. */
  onEnter: (v: Visual) => void = () => {};
  onLeave: (v: Visual) => void = () => {};
  private readonly byId = new Map<number, Visual>();
  private readonly pool: Visual[] = [];
  private readonly pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };
  private stamp = 0;
  /** The visual that take() has just returned did not get to its place by moving. */
  private cut = false;
  /** Whole-number views of the buffers; the simulation swaps two of them every tick. */
  private readonly views = new Map<Float32Array, Uint32Array>();

  get(id: EntityId): Visual | null { return this.byId.get(id) ?? null; }

  update(sim: SimPort, entities: EntityStore, alpha: number, dt: number): void {
    this.stamp++; this.count = 0;
    const { prevF32, currF32, currU32 } = sim;
    let prevIds = this.views.get(prevF32); if (!prevIds) { if (this.views.size > 7) this.views.clear(); prevIds = new Uint32Array(prevF32.buffer, prevF32.byteOffset, prevF32.length); this.views.set(prevF32, prevIds); }
    for (let slot = 0; slot < sim.capacity; slot++) {
      const o = slot * AGENT_WORDS, flags = currU32[o + AgentWord.flags]!;
      if ((flags & AgentFlag.Active) === 0) continue;
      const id = currU32[o + AgentWord.id]! as EntityId, e = entities.get(id);
      const free = (flags & AgentFlag.Physics) === 0 && (e === null || e.authority === 'sim');
      if (free ? !readAgent(prevF32, currF32, prevIds, currU32, slot, alpha, this.pose) : !entities.renderPose(id, alpha, this.pose)) continue;
      const v = this.take(id, currU32[o + AgentWord.archetype]! & 0xffff, currU32[o + AgentWord.archetype]! >>> 16, free, dt);
      if (!v) continue;
      v.flags = flags; v.behaviour = currU32[o + AgentWord.state]! & 0xff; v.downedS = e?.downedS ?? 0;
      if (free) this.motion(v, currF32[o + AgentWord.vx]!, currF32[o + AgentWord.vz]!, dt); else this.motion(v, e!.velocity.x, e!.velocity.z, dt);
    }
    for (const kind of KINDS) for (const e of entities.all(kind)) {
      if ((e.id & 0xfffff) < SIM_INDEX_LIMIT) continue;
      const index = INDEX_BY_KEY.get(e.archetype);
      if (index === undefined || !entities.renderPose(e.id, alpha, this.pose)) continue;
      const v = this.take(e.id, index, e.id & 0xffff, false, dt);
      if (!v) continue;
      v.flags = AgentFlag.Active | (e.downedS > 0 ? AgentFlag.Downed : 0) | (e.authority === 'physics' ? AgentFlag.Physics : 0); v.behaviour = 0; v.downedS = e.downedS;
      this.motion(v, e.velocity.x, e.velocity.z, dt);
    }
    if (this.byId.size !== this.count) for (const [id, v] of this.byId) if (v.stamp !== this.stamp) { this.byId.delete(id); this.onLeave(v); v.id = NO_ENTITY; this.pool.push(v); }
  }

  /** Null for something new without a place yet. */
  private take(id: EntityId, archetype: number, colour: number, fromSim: boolean, dt: number): Visual | null {
    const p = this.pose, at = p.position, sound = Number.isFinite(at.x + at.y + at.z + p.yaw + p.pitch + p.roll); let v = this.byId.get(id);
    this.cut = v === undefined || !sound; if (v === undefined && !sound) return null;
    if (v === undefined) {
      v = this.pool.pop() ?? blank();
      v.id = id; v.kind = kindOf(id); v.archetype = archetype; v.key = KEY_BY_INDEX[archetype] ?? ''; v.seed = hash(id ^ (colour << 7)); v.seed2 = hash((id * 31) ^ colour);
      v.x = at.x; v.y = at.y; v.z = at.z; v.yaw = p.yaw; v.pitch = p.pitch; v.roll = p.roll; v.fromSim = fromSim; v.ex = v.ey = v.ez = v.eyaw = 0; v.speed = v.ahead = v.turn = v.accel = v.vx = v.vz = 0; v.age = 0; v.level = -1; v.fade = 1; v.slot = -1; v.downedS = 0;
      this.byId.set(id, v); v.stamp = this.stamp; this.list[this.count++] = v; this.onEnter(v);
      v.px = v.x; v.py = v.y; v.pz = v.z; v.pyaw = v.yaw; v.ppitch = v.pitch; v.proll = v.roll; v.moved = 0;
      return v;
    }
    v.px = v.x; v.py = v.y; v.pz = v.z; v.pyaw = v.yaw; v.ppitch = v.pitch; v.proll = v.roll; v.age += dt;
    if (!sound) { v.moved = 0; v.stamp = this.stamp; this.list[this.count++] = v; return v; }
    if (v.fromSim !== fromSim) {
      // The new owner may put it a few centimetres elsewhere: keep the picture where it was and let the difference fade.
      v.fromSim = fromSim; v.ex = v.x + v.vx * dt - at.x; v.ey = v.y - at.y; v.ez = v.z + v.vz * dt - at.z; v.eyaw = wrap(v.yaw - p.yaw);
      if (Math.abs(v.ex) + Math.abs(v.ey) + Math.abs(v.ez) > TELEPORT) v.ex = v.ey = v.ez = v.eyaw = 0;
    }
    const k = Math.exp(-dt / HANDOVER_S); v.ex *= k; v.ey *= k; v.ez *= k; v.eyaw *= k;
    v.x = at.x + v.ex; v.y = at.y + v.ey; v.z = at.z + v.ez; v.yaw = p.yaw + v.eyaw; v.pitch = p.pitch; v.roll = p.roll;
    const dx = v.x - v.px, dz = v.z - v.pz; v.moved = -dx * Math.sin(v.yaw) - dz * Math.cos(v.yaw);
    // Several ticks lie between two pictures of a slow machine. What the last speed explains is no teleport.
    if (Math.abs(dx) + Math.abs(v.y - v.py) + Math.abs(dz) > TELEPORT + (Math.abs(v.vx) + Math.abs(v.vz)) * dt) { v.px = v.x; v.py = v.y; v.pz = v.z; v.pyaw = v.yaw; v.ppitch = v.pitch; v.proll = v.roll; v.moved = 0; this.cut = true; }
    v.stamp = this.stamp; this.list[this.count++] = v;
    return v;
  }
  private motion(v: Visual, vx: number, vz: number, dt: number): void {
    if (!Number.isFinite(vx + vz)) { vx = v.vx; vz = v.vz; }
    const ahead = -vx * Math.sin(v.yaw) - vz * Math.cos(v.yaw);
    // A jump has no speed: whoever has just appeared or was set down elsewhere begins upright.
    if (this.cut) v.accel = v.turn = 0;
    else if (dt > 0) { const k = 1 - Math.exp(-dt / 0.12); v.accel += (Math.max(-15, Math.min(15, (ahead - v.ahead) / dt)) - v.accel) * k; v.turn += (Math.max(-TURN_MOST, Math.min(TURN_MOST, wrap(v.yaw - v.pyaw) / dt)) - v.turn) * k; }
    v.ahead = ahead; v.vx = vx; v.vz = vz; v.speed = Math.hypot(vx, vz);
  }
  clear(): void { for (const v of this.byId.values()) { this.onLeave(v); this.pool.push(v); } this.byId.clear(); this.count = 0; }
}
