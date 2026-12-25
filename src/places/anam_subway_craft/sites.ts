/**
 * The ten exits: 안암역 1 to 4 and 고려대역 1 to 6.
 *
 * At 안암역 the stairs are the ones of src/places/anam_interiors, whose stone platforms reach past the openings of the terrain. At 고려대역 they are
 * the canopies of src/places/landmark_craft. Posts have no collider, so each one keeps off the roadway, off the lines on which people walk
 * and off the ground before the stairs. The coordinates were searched against world.json, nav.bin, the ground, trees and furniture that the city draws and the
 * meshes of the modules around, then frozen here. tests/places/anam_subway_craft.test.ts repeats the checks.
 */
import { PAVEMENT_LIFT_M } from './config.ts';

export type Station = 'anam' | 'korea_univ';
/** dot: stop, stairs or a turn ahead. bar: ridges run away from the stairs. cross: ridges run along the steps. */
export type TileKind = 'dot' | 'bar' | 'cross';
/** Block of tiles in the frame of the stairs: u to the right and v away from the stairs, both to its nearest left corner, metres. lift: drawn ground above the terrain. */
export interface Pad { readonly kind: TileKind; readonly u: number; readonly v: number; readonly cols: number; readonly rows: number; readonly lift: number }
export interface PoleSpot {
  readonly x: number; readonly z: number;
  /** Radians about y. The front looks towards (sin yaw, cos yaw), and the light box hangs towards (cos yaw, -sin yaw). */
  readonly yaw: number;
  /** Height of the drawn ground above the terrain. */ readonly lift: number;
}
export interface ExitSite {
  readonly id: string; readonly station: Station; readonly exit: number;
  /** Middle of the foot of the stairs, or of the front of the canopy. yaw looks away from them. */
  readonly stairs: { readonly x: number; readonly z: number; readonly yaw: number };
  readonly pads: readonly Pad[];
  readonly pole: PoleSpot;
  readonly bollards: readonly { readonly x: number; readonly z: number; readonly lift: number }[];
}

const T = 0.3, UP = PAVEMENT_LIFT_M, HALF_PI = Math.PI / 2;
const pad = (kind: TileKind, u: number, v: number, cols: number, rows: number, lift = 0): Pad => ({ kind, u, v, cols, rows, lift });
/** Two rows of dots across the stairs, 30 cm before them, and ridges that lead there with dots at their far end. */
const straight = (cols: number, v: number, lead: number): Pad[] => [
  pad('dot', (-cols * T) / 2, v, cols, 2), pad('bar', -T, v + 2 * T, 2, lead), pad('dot', -T, v + (2 + lead) * T, 2, 2),
];
const post = (x: number, z: number, lift = 0): { x: number; z: number; lift: number } => ({ x, z, lift });

export const EXIT_SITES: readonly ExitSite[] = [
  {
    id: 'anam_1', station: 'anam', exit: 1, stairs: { x: -477.31, z: 200.4, yaw: -HALF_PI },
    pads: [pad('dot', -1.2, 0.3, 8, 2), pad('cross', -3.6, 0.3, 8, 2), pad('dot', -4.2, 0.3, 2, 2)],
    pole: { x: -479.2, z: 197.9, yaw: HALF_PI, lift: 0 },
    bollards: [post(-473.6, 197.7), post(-472.1, 197.7), post(-470.6, 197.7)],
  },
  {
    id: 'anam_2', station: 'anam', exit: 2, stairs: { x: -391.4, z: 203.05, yaw: Math.PI },
    pads: [pad('dot', -0.9, 0.35, 6, 2, UP), pad('bar', -0.15, 0.95, 1, 2, UP), pad('dot', -0.15, 1.55, 1, 1, UP), pad('cross', -3.15, 1.55, 10, 1, UP)],
    pole: { x: -393.85, z: 202.5, yaw: HALF_PI, lift: UP },
    bollards: [post(-387.3, 202.5, UP), post(-388.6, 202.52, UP)],
  },
  {
    id: 'anam_3', station: 'anam', exit: 3, stairs: { x: -389.19, z: 227.55, yaw: HALF_PI },
    pads: [pad('dot', -1.5, 0.3, 8, 2)],
    pole: { x: -387.85, z: 223.75, yaw: -HALF_PI, lift: UP },
    bollards: [post(-386.4, 223.72, UP), post(-385, 223.7, UP)],
  },
  {
    id: 'anam_4', station: 'anam', exit: 4, stairs: { x: -489.82, z: 230.08, yaw: -HALF_PI },
    pads: [pad('dot', -1.85, 0.3, 3, 2, UP), pad('dot', -0.35, 0.3, 5, 2)],
    pole: { x: -486.9, z: 227.65, yaw: HALF_PI, lift: UP },
    bollards: [post(-485.4, 226.24, UP), post(-483.9, 226.18, UP), post(-492.5, 226.45, UP)],
  },
  {
    id: 'korea_univ_1', station: 'korea_univ', exit: 1, stairs: { x: 118.91, z: -164.78, yaw: -2.086 },
    pads: straight(9, 0.3, 6),
    pole: { x: 119.16, z: -167.05, yaw: 1.06, lift: 0 },
    bollards: [post(117.7, -167.71), post(116.39, -168.45)],
  },
  {
    id: 'korea_univ_2', station: 'korea_univ', exit: 2, stairs: { x: 164.95, z: -213.68, yaw: -1.789 },
    pads: straight(9, 0.3, 2),
    pole: { x: 168, z: -215.2, yaw: 0, lift: 0 },
    bollards: [post(164.04, -211.88), post(165.25, -215.9)],
  },
  {
    id: 'korea_univ_3', station: 'korea_univ', exit: 3, stairs: { x: 213.89, z: -252.27, yaw: -1.604 },
    pads: straight(9, 0.3, 4),
    pole: { x: 213.3, z: -249.8, yaw: 0, lift: 0 },
    bollards: [post(213.36, -254.24), post(211.86, -254.29)],
  },
  {
    id: 'korea_univ_4', station: 'korea_univ', exit: 4, stairs: { x: 217.17, z: -169.38, yaw: -1.354 },
    pads: [pad('dot', 0, 0.2, 4, 2, UP)],
    pole: { x: 219.35, z: -172.5, yaw: 0, lift: 0 },
    bollards: [post(216.76, -167.29, UP), post(217.12, -165.89, UP)],
  },
  {
    id: 'korea_univ_5', station: 'korea_univ', exit: 5, stairs: { x: 194.08, z: -116.38, yaw: -1.023 },
    pads: [pad('dot', -1.35, 0.35, 5, 2)],
    pole: { x: 194.75, z: -120, yaw: -2.593, lift: UP },
    bollards: [post(196.14, -117.99, UP), post(196.92, -116.71, UP)],
  },
  {
    id: 'korea_univ_6', station: 'korea_univ', exit: 6, stairs: { x: 153.8, z: -118.09, yaw: 0.862 },
    pads: straight(9, 0.6, 4),
    pole: { x: 155.8, z: -119.3, yaw: 0, lift: 0 },
    bollards: [post(153.59, -115.70), post(154.73, -114.72), post(156.89, -118.01)],
  },
];
