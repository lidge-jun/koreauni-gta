import { MODELS } from './generated/models.ts';
import { STANDS as PLACED } from './generated/stands.ts';

/** What the game knows about a prototype. Frame: feet at y = 0, front towards +z; things for walls have their back at z = 0. */
export interface Model {
  readonly group: 'food' | 'home'; readonly on: 'ground' | 'wall' | 'span'; readonly footing: 'follow' | 'level'; readonly solid: readonly [number, number, number] | null; readonly art: 'fascia' | 'blade' | 'menu' | 'villa' | null;
  readonly lamp: readonly [colour: number, power: number, reach: number, x: number, y: number, z: number] | null; readonly min: readonly number[]; readonly max: readonly number[]; readonly triangles: readonly number[];
}
export type ModelName = keyof typeof MODELS;
export type Zone = 'beophu' | 'gaeunsa' | 'anam9ga';
/** One thing in the street. Its front looks towards (sin turn, cos turn). */
export interface Stand {
  id: string; model: ModelName; zone: Zone; x: number; z: number; /** radians about y */ turn: number;
  /** drawn pavement above the terrain under it, metres */ lift: number;
  /** Metres from the ground in front of it up to its origin, for things that hang on a wall or over the street. Things that stand have none. */ up?: number;
  /** its width against the width as made */ stretch?: number;
  /** which shop or house its open face names */ art?: string; /** paints, 0xRRGGBB */ a: number; b: number;
}
export const STANDS: readonly Stand[] = PLACED;
export const modelOf = (q: Pick<Stand, 'model'>): Model => MODELS[q.model];
/** A point of the frame of a stand on the map. */
export const toGame = (q: Pick<Stand, 'x' | 'z' | 'turn'>, u: number, w: number): [number, number] => { const s = Math.sin(q.turn), c = Math.cos(q.turn); return [q.x + u * c + w * s, q.z - u * s + w * c]; };
/** Box of a stand in its own frame: x from and to, z from and to, height. */
export function boxOf(q: Pick<Stand, 'model' | 'stretch'>): readonly [x0: number, x1: number, z0: number, z1: number, tall: number] { const { min, max } = modelOf(q), k = q.stretch ?? 1; return [min[0]! * k, max[0]! * k, min[2]!, isFront(q) ? FRONT_DEEP : max[2]!, max[1]!]; }
/** Shop fronts reach further out above people's heads than on the ground. */
export const FRONT_DEEP = 0.4;
export const isFront = (q: Pick<Stand, 'model'>): boolean => q.model.startsWith('front_');
/** Houses on the map that this lane draws itself, because people can walk in. */
export const HOUSE_IDS = { cafe: '31318b3c-b997-43db-812c-462e4efc96da', diner: 'dffe6938-7b11-43a4-941d-bd1c6dae076d' } as const;
/** Hangs instead of standing. */
export const hangs = (q: Stand): boolean => q.up !== undefined;
