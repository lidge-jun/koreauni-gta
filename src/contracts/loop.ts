import type { PerspectiveCamera, Scene } from 'three/webgpu';
import type { AssetPort } from './assets.ts';
import type { EntityStore } from './entity.ts';
import type { EnvironmentPort } from './environment.ts';
import type { EventBus } from './events.ts';
import type { HudState } from './hud.ts';
import type { InputPort } from './input.ts';
import type { MaterialPort } from './materials.ts';
import type { PhysicsPort } from './physics.ts';
import type { PlaceRegistry } from './place.ts';
import type { QualityPort } from './quality.ts';
import type { SavePort } from './save.ts';
import type { SimPort } from './sim.ts';
import type { WorldQuery } from './world.ts';

/** Seconds per fixed tick. */
export const FIXED_DT = 1 / 60;
export const MAX_SUBSTEPS = 5;

export const TICK_PHASES = ['input', 'script', 'control', 'sim', 'physics', 'resolve'] as const;
export type TickPhase = (typeof TICK_PHASES)[number];
export const FRAME_PHASES = ['camera', 'stream', 'animate', 'ui', 'render'] as const;
export type FramePhase = (typeof FRAME_PHASES)[number];

export interface TickCtx { readonly tick: number; readonly dt: number; readonly timeS: number }
/** alpha: 0..1 position between the previous and current tick. frameDt: seconds. */
export interface FrameCtx { readonly frameDt: number; readonly alpha: number; readonly tick: number }

export interface GameModule {
  readonly name: string;
  init(): Promise<void>;
  tick?: Partial<Record<TickPhase, (c: TickCtx) => void>>;
  frame?: Partial<Record<FramePhase, (c: FrameCtx) => void>>;
  reset?(seed: number): void;
  dispose(): void;
}
export type ModuleFactory = (s: Services) => GameModule;

/** Ports are filled in by modules during start-up. Read them inside init/tick/frame, never at import time. */
export interface Services {
  world: WorldQuery;
  physics: PhysicsPort;
  sim: SimPort;
  materials: MaterialPort;
  environment: EnvironmentPort;
  readonly entities: EntityStore;
  readonly events: EventBus;
  readonly input: InputPort;
  readonly assets: AssetPort;
  readonly places: PlaceRegistry;
  readonly quality: QualityPort;
  readonly save: SavePort;
  readonly hud: HudState;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  /** Independent deterministic stream per name. Game logic must not use Math.random or Date.now. */
  random(stream: string): () => number;
}
