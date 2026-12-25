import type { ArchetypeKey } from './archetypes.ts';
import type { EntityId, EntityState } from './entity.ts';
import type { GameEvents } from './events.ts';
import type { Action } from './input.ts';
import type { Weather } from './environment.ts';
import type { QualityTier } from './quality.ts';
import type { SaveV1 } from './save.ts';
import type { Surface } from './world.ts';

export interface TestResult { ok: boolean; reason: 'arrived' | 'timeout' | 'stuck' | 'downed' | 'noRoute'; ticks: number; /** metres left */ distance: number; at: { x: number; y: number; z: number } }
export interface TestState {
  tick: number; seed: number; clockMinutes: number;
  player: Readonly<EntityState>; surface: Surface | null; placeId: string | null;
  vehicle: null | { id: EntityId; speed: number; wheelsOnGround: number };
  warning: number; money: number; credits: number;
  missions: SaveV1['missions'];
  counts: { vehicles: number; peds: number; pursuers: number; loadedChunks: number; pendingLoads: number };
}
export interface GameError { tick: number; source: 'window' | 'promise' | 'console' | 'gpu' | 'wasm' | 'module'; message: string }
/** Present only with ?test=1. Movement helpers press real input actions. */
export interface GameTestApi {
  readonly version: 1;
  ready(): Promise<void>;
  start(o?: { seed?: number; save?: SaveV1 | null; quality?: QualityTier; clockMinutes?: number; weather?: Weather }): Promise<void>;
  setClock(mode: 'realtime' | 'manual'): void;
  /** Runs ticks, then draws one frame. */ step(ticks: number): Promise<void>;
  press(a: Action, ticks: number, value?: number): Promise<void>;
  moveTo(x: number, z: number, o?: { sprint?: boolean; radius?: number; timeoutTicks?: number }): Promise<TestResult>;
  driveTo(x: number, z: number, o?: { maxSpeed?: number; radius?: number; timeoutTicks?: number }): Promise<TestResult>;
  teleport(t: { x: number; z: number; y?: number; yaw?: number } | { place: string; anchor: string }): Promise<void>;
  look(yaw: number, pitch: number): void;
  freeCamera(pose: null | { x: number; y: number; z: number; tx: number; ty: number; tz: number; fov?: number }): void;
  enterNearestVehicle(): Promise<EntityId | null>;
  spawnVehicle(archetype: ArchetypeKey): Promise<EntityId>;
  startMission(id: string): Promise<void>;
  waitFor<K extends keyof GameEvents>(e: K, timeoutTicks: number): Promise<GameEvents[K]>;
  state(): TestState;
  errors(): readonly GameError[];
  perf(): { frames: number; cpuP50: number; cpuP95: number; cpuP99: number; gpuP50: number | null; gpuP95: number | null; drawCalls: number; triangles: number; droppedTicks: number };
  hash(): string;
}
declare global { interface Window { __game?: GameTestApi } }
