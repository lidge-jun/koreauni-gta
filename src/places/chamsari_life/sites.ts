import type { Surface } from '../../contracts/world.ts';
import { MODELS } from './generated/models.ts';
import { STANDS as PLACED } from './generated/stands.ts';

export type ModelName = keyof typeof MODELS;
/** One thing on the pavement. Models have their middle on the origin, feet at y = 0 and their front towards +Z, so the front looks towards (sin turn, cos turn). */
export interface Stand { id: string; /** asset ids are chamsari_life.<model>.lod0 and .lod1 */ model: ModelName; x: number; z: number; /** radians about y */ turn: number; /** drawn pavement above the terrain, metres: a raised kerb that dips at crossings */ lift: number; /** 0..1, picks the paint */ shade: number }
/** A lit area of a model in metres. from and to are corners of a box; only faces that look along the axis with at least the given share glow. */
export interface Glow { from: readonly [number, number, number]; to: readonly [number, number, number]; axis?: 'x' | 'z'; strength: number }
export interface Kind {
  /** follow: lies on the slope like anything on wheels or loose feet. level: stands upright on a thin concrete base that fills the slope. */ footing: 'follow' | 'level';
  /** half sizes of the collision box as a share of the model, and its height as a share */ solid: readonly [x: number, y: number, z: number]; surface: Surface;
  /** metres from the camera: fine model, and last sight of the plain one */ near: number; gone: number;
  /** what lights up after dark */ glow: readonly Glow[]; /** its light on the street: colour, candela, metres of reach, place in the frame of the model */ lamp: { colour: number; power: number; reach: number; at: readonly [number, number, number] } | null;
  /** paints, multiplied with the picture; plain white is the model as made */ paints: readonly number[];
}
const plain = [0xffffff] as const, W = 99;
export const KINDS: Readonly<Record<ModelName, Kind>> = {
  delivery_scooter: { footing: 'follow', solid: [0.62, 0.8, 0.94], surface: 'stone', near: 26, gone: 120, glow: [], lamp: null, paints: [0xffffff, 0xf2dfc4, 0xaeb6c2, 0xffffff, 0xd5e2ee] },
  terrace_table: { footing: 'follow', solid: [0.8, 0.72, 0.8], surface: 'stone', near: 24, gone: 110, glow: [], lamp: null, paints: plain },
  parasol_table: { footing: 'follow', solid: [0.66, 0.4, 0.66], surface: 'stone', near: 26, gone: 135, glow: [], lamp: null, paints: plain },
  menu_board: { footing: 'follow', solid: [0.95, 0.95, 0.8], surface: 'stone', near: 20, gone: 90, glow: [], lamp: null, paints: [0xffffff, 0xe9dccb, 0xffffff] },
  light_sign: { footing: 'follow', solid: [0.95, 0.98, 0.7], surface: 'stone', near: 24, gone: 135, glow: [{ from: [-W, 0.2, -W], to: [W, W, W], axis: 'z', strength: 1 }], lamp: { colour: 0xffc64a, power: 16, reach: 6, at: [0, 0.95, 0.75] }, paints: plain },
  air_sign: { footing: 'follow', solid: [0.95, 0.98, 0.95], surface: 'stone', near: 26, gone: 135, glow: [{ from: [-W, 0.24, -W], to: [W, W, W], strength: 0.8 }], lamp: { colour: 0xff6a4a, power: 14, reach: 6.5, at: [0, 1.3, 0.8] }, paints: plain },
  vending_machine: { footing: 'level', solid: [0.98, 1, 0.98], surface: 'stone', near: 24, gone: 135, glow: [{ from: [-W, 0.62, 0], to: [W, W, W], axis: 'z', strength: 0.85 }], lamp: { colour: 0xdfeaff, power: 18, reach: 6.5, at: [0, 1.25, 1.05] }, paints: plain },
  photo_booth: { footing: 'level', solid: [0.98, 1, 0.98], surface: 'stone', near: 28, gone: 135, glow: [{ from: [-W, 1.8, 0], to: [W, W, W], axis: 'z', strength: 0.55 }, { from: [-0.02, 0.2, 0], to: [W, 1.8, W], axis: 'z', strength: 0.3 }, { from: [-W, 0.2, 0], to: [-0.02, 1.8, W], strength: 0.22 }], lamp: { colour: 0xffd2c4, power: 20, reach: 7.5, at: [0.2, 1.7, 1.35] }, paints: plain },
  ac_stack: { footing: 'level', solid: [0.98, 1, 0.98], surface: 'stone', near: 22, gone: 110, glow: [], lamp: null, paints: [0xffffff, 0xe8e2d4, 0xd9dcda] },
  bungeo_cart: { footing: 'follow', solid: [0.92, 0.45, 0.7], surface: 'stone', near: 30, gone: 135, glow: [{ from: [-W, 0.85, -W], to: [W, 1.75, W], strength: 0.42 }, { from: [-W, 1.75, -W], to: [W, W, W], strength: 0.26 }, { from: [-W, 0.1, 0.2], to: [W, 0.85, W], axis: 'z', strength: 0.16 }], lamp: { colour: 0xffb45e, power: 26, reach: 8.5, at: [0, 1.95, 1.0] }, paints: plain },
  fruit_stand: { footing: 'follow', solid: [0.98, 0.7, 0.94], surface: 'stone', near: 26, gone: 130, glow: [{ from: [-W, 0.3, -W], to: [W, W, W], strength: 0.1 }], lamp: { colour: 0xfff0d2, power: 18, reach: 6.5, at: [0, 2.1, 0.7] }, paints: plain },
};
export const STANDS: readonly Stand[] = PLACED;
/** A point of a stand's frame on the map. */
export const toGame = (q: Pick<Stand, 'x' | 'z' | 'turn'>, u: number, w: number): [number, number] => { const s = Math.sin(q.turn), c = Math.cos(q.turn); return [q.x + u * c + w * s, q.z - u * s + w * c]; };
/** Half width, half depth and height of a model on the ground, metres. */
export const sizeOf = (m: ModelName): readonly [hx: number, hz: number, tall: number] => { const { min, max } = MODELS[m]; return [Math.max(-min[0], max[0]), Math.max(-min[2], max[2]), max[1]]; };
