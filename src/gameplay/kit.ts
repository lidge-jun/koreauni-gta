import type { EntityId } from '../contracts/entity.ts';
import type { GameEvents } from '../contracts/events.ts';
import type { HudState } from '../contracts/hud.ts';
import type { Services } from '../contracts/loop.ts';
import type { Vec3 } from '../contracts/math.ts';
import type { Body } from './body.ts';
import type { Cast } from './cast.ts';
import type { ActivityDef, Content, ParamType, Spot } from './content.ts';
import type { Feel } from './feel.ts';
import type { GameState } from './save.ts';
import type { Voice } from './voice.ts';
import type { Warning } from './warning.ts';

export interface Marker { id: string; kind: HudState['markers'][number]['kind']; at: Spot; label: string }
export interface Interactable { id: string; at: Spot; radius: number; /** null hides it */ text: () => string | null; act: () => void }
/** What the running activity shows. The HUD is rebuilt from it every tick, so nothing can be left behind. */
export interface Stage {
  objective: string | null; hint: string | null; gauge: HudState['gauge']; timer: HudState['timer'];
  /** Where to go. The route follows roads in a vehicle and paths on foot. */ goal: (Marker & { route: boolean; /** Overrides the choice by vehicle. */ mode?: 'walk' | 'drive' }) | null;
  markers: Marker[]; actions: Interactable[];
  /** A question that is waiting for an answer, shown as the prompt. */ choice: { key: string; text: string } | null;
}
export const emptyStage = (): Stage => ({ objective: null, hint: null, gauge: null, timer: null, goal: null, markers: [], actions: [], choice: null });

export type Outcome =
  | { ok: true; /** measured in the unit of the activity */ score: number; bonus?: number; notes?: string[] }
  | { ok: false; reason: string };
export interface Activity {
  /** Phase 'script'. Returns the outcome once. */ tick(dt: number): Outcome | null;
  /** Phase 'resolve': bodies have moved, near misses and acceleration are known. */ resolve?(dt: number): void;
  /** The clock ran out. Null means that it added time and goes on. Without this the activity fails with 'time'. */ timeUp?(): Outcome | null;
  collided?(e: Readonly<GameEvents['vehicle.collided']>): void;
  dispose?(): void;
  /** Camera position and target while a scene is shown. */ readonly view?: { x: number; y: number; z: number; tx: number; ty: number; tz: number } | null;
}
/** What an activity gets. Actors, vehicles and floors that belong to owner disappear with it. */
export interface Run {
  readonly kit: Kit; readonly def: ActivityDef; readonly stage: Stage; readonly owner: string;
  /** Seconds since the start. */ t: number; /** Added to the time limit. */ extraS: number;
  readonly retry: boolean; readonly story: boolean;
  /** Vehicle that belongs to the activity, removed on a retry. */ vehicles: EntityId[];
  /** Survives a retry and is empty at a fresh start: checkpoints live here. */ readonly memory: Record<string, unknown>;
  /** All rules by name, for activities inside a mission. */ readonly kinds?: Readonly<Record<string, ActivityKind>>;
}
export interface ActivityKind {
  readonly spec: Readonly<Record<string, ParamType>>;
  /** Reason why the place or partner system is missing, or null when it can be played. */ blocked?(kit: Kit, def: ActivityDef): string | null;
  create(run: Run): Activity;
}

export interface Kit {
  readonly s: Services; readonly content: Content; readonly g: GameState;
  readonly voice: Voice; readonly cast: Cast; readonly body: Body; readonly feel: Feel; readonly warning: Warning;
  readonly tick: number; readonly timeS: number;
  /** Deterministic numbers, 0..1. */ rng(): number;
  pay(amount: number, reason: string): void;
  credit(amount: number, reason: string): void;
  crime(kind: GameEvents['crime.reported']['kind'], points: number): void;
  hurt(amount: number, cause: GameEvents['entity.damaged']['cause'], by: EntityId | null): void;
  has(key: string): boolean;
  /** Repeats the start of the running activity. */ retry(): void;
  save(): void;
  quiet(): boolean;
  /** Someone saw the player here: the search starts again around this place. */ sighted(): void;
  /** Metres from the last sighting. */ awayFromSighting(): number;
}

export const pick = <T>(list: readonly T[], rng: () => number): T => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
export const gapTo = (p: { x: number; z: number }, at: Spot): number => Math.hypot(p.x - at[0], p.z - at[1]);
export const vec = (at: Spot): Vec3 => ({ x: at[0], y: 0, z: at[1] });
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
/** Typed access to parameters that checkContent has already verified. */
export const params = <T>(def: ActivityDef): T => def.params as T;
/** Walking or driving path; content tests guarantee that it exists. */
export function path(kit: Kit, from: Spot, to: Spot, mode: 'walk' | 'drive'): readonly Vec3[] {
  const p = kit.s.world.route(vec(from), vec(to), mode);
  if (!p || p.length < 2) throw new Error(`no ${mode} route from ${from.join(', ')} to ${to.join(', ')}`);
  return p;
}
/** A free spot near a point: outside buildings and with a clear view from the point. */
export function freeSpot(kit: Kit, x: number, z: number, dx: number, dz: number): Spot {
  const { world, physics } = kit.s, y = (world.ground(x, z)?.y ?? 0) + 0.9, want = Math.hypot(dx, dz);
  if (want < 0.05) return [x, z];
  const free = physics.sphereCast({ x, y, z }, { x: dx, y: 0, z: dz }, 0.3, want + 0.4), d = free < want + 0.39 ? Math.max(0, free - 0.25) : want;
  return [x + (dx / want) * Math.min(want, d), z + (dz / want) * Math.min(want, d)];
}
/** A near place in plain sight: no wall, step or drop on the straight line. The walking network can be far to the side of open ground and would lead away first. */
export function openWay(world: Pick<Kit['s']['world'], 'ground' | 'buildingAt'>, a: Vec3, b: Vec3, most = 40): boolean {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if (d > most) return false; if (d < 1) return true;
  const n = Math.ceil(d / 0.5), sx = (-dz / d) * 0.6, sz = (dx / d) * 0.6; let y = a.y;
  for (let i = 0; i <= n; i++) {
    const x = a.x + (dx * i) / n, z = a.z + (dz * i) / n, g = world.ground(x, z, y + 0.3); if (!g || Math.abs(g.y - y) > 0.45) return false; y = g.y;
    // Doors and stalls stand close to walls, so the width only counts on the way.
    const middle = (d * i) / n > 1 && (d * i) / n < d - 2;
    if (world.buildingAt(x, z) || (middle && (world.buildingAt(x + sx, z + sz) || world.buildingAt(x - sx, z - sz)))) return false;
  }
  return true;
}
