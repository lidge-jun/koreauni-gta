import type { Surface } from '../../contracts/world.ts';
import { LOOKS } from './generated/looks.ts';
import { MODELS } from './generated/models.ts';
import { STANDS as PLACED } from './generated/stands.ts';

export type ThingName = keyof typeof MODELS;
/**
 * One thing in the street. Models have their front towards +Z, so the front looks towards (sin turn, cos turn). Things on the ground stand with
 * their middle on the origin. Things on a wall or a pole have the origin at the wall or in the middle of the pole.
 */
export interface Stand {
  id: string; /** asset ids are anam_front_district.<model>.lod0 and .lod1 */ model: ThingName; x: number; z: number; /** radians about y */ turn: number;
  /** metres above the terrain at x, z: the raised kerb below things on the ground, the hanging height of the others */ lift: number;
  /** which picture of its kind it shows */ look: number;
}
export type Mount = 'ground' | 'wall' | 'pole';
/** Corners of a collision box in the frame of the model: x0, x1, y0, y1, z0, z1. */
export type Block = readonly [number, number, number, number, number, number];
export interface Lamp { colour: number; /** candela */ power: number; /** metres */ reach: number; at: readonly [number, number, number] }
export interface Model {
  min: readonly [number, number, number]; max: readonly [number, number, number]; triangles: readonly [number, number];
  mount: Mount; /** follow: lies on the slope. level: stands upright on a base that fills the slope. */ footing: 'follow' | 'level';
  /** half width and half depth of what touches the ground */ foot: readonly [number, number]; solids: readonly Block[]; surface: Surface;
  /** metres from the camera: fine model, and last sight of the plain one */ near: number; gone: number;
  lamp: Lamp | null; /** colour of the lamp for each look, when they differ */ lamps: readonly number[] | null;
  /** kit: shares the sheet and the material of the lane. scan: brings its own pictures. */ style: 'kit' | 'scan';
}
export const KINDS: Readonly<Record<ThingName, Model>> = MODELS;
export const STANDS: readonly Stand[] = PLACED;
/** How far the picture of a look lies from the first one in the sheet. */
export const shiftOf = (q: Pick<Stand, 'model' | 'look'>): readonly [number, number] => { const l = (LOOKS as Readonly<Record<string, readonly (readonly [number, number])[]>>)[q.model]; return l?.[q.look % l.length] ?? [0, 0]; };
/** A point of a stand's frame on the map. */
export const toGame = (q: Pick<Stand, 'x' | 'z' | 'turn'>, u: number, w: number): [number, number] => { const s = Math.sin(q.turn), c = Math.cos(q.turn); return [q.x + u * c + w * s, q.z - u * s + w * c]; };
