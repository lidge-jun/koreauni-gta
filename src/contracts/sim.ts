import type { EntityId } from './entity.ts';
import type { Vec3 } from './math.ts';

/** Agent record: 16 words, 64 bytes, little-endian. The slot equals indexOf(id). */
export const SIM_ABI_VERSION = 1;
export const AGENT_WORDS = 16;
export const AgentWord = { x: 0, y: 1, z: 2, yaw: 3, vx: 4, vy: 5, vz: 6, yawRate: 7, pitch: 8, roll: 9, speed: 10, animPhase: 11, id: 12, archetype: 13, flags: 14, state: 15 } as const;
/** Word 13: archetype index in the low 16 bits, colour seed in the high 16. Word 15: behaviour in the low 8 bits, edge index above. */
export const AgentFlag = { Active: 1, Fleeing: 2, Pursuing: 4, Braking: 8, Beacon: 16, WantsProxy: 32, Physics: 64, Downed: 128, Umbrella: 256, Phone: 512, Grouped: 1024, Returning: 2048 } as const;
/** Obstacle and command records are 8 words, event records 8 words. */
export const RECORD_WORDS = 8;
export const SimCommand = { Spawn: 1, Despawn: 2, SetWarning: 3, Startle: 4, Takeover: 5, Release: 6, Density: 7, Disguise: 8, View: 16, Rain: 17, Down: 18, Abandon: 19 } as const;
export const SimEvent = { Spawned: 1, Despawned: 2, Caught: 3, PursuitChanged: 4, NearMiss: 5, Honk: 6, Downed: 16, BossHit: 17, AbiFault: 18 } as const;

export interface SimPort {
  readonly capacity: number;
  /** Views may be replaced after a step. Read them again every tick. */
  readonly prevF32: Float32Array; readonly currF32: Float32Array; readonly currU32: Uint32Array;
  setDensity(vehicles: number, peds: number): void;
  /** level 0..5 */ setWarning(level: number, lastSeen: Vec3): void;
  startle(at: Vec3, radius: number, /** 0..1 */ strength: number): void;
  /** Hands an agent to physics from this tick on. Call in 'resolve'. */ takeover(id: EntityId): void;
  release(id: EntityId): void;
  /** Shortens the search time after changing clothes, 0..1. */ disguise(factor: number): void;
  readonly pursuit: { state: 'none' | 'suspicious' | 'chasing' | 'searching'; pursuers: number; /** 0..1 */ escape: number };
  stateHash(): number;
}
