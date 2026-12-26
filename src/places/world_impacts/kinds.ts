/** What can be hit, how heavy it is and how it gives way. Plain numbers, shared by the worker, the game and the tests. */
import type { TreeName } from '../../city/props/trees.ts';

/** Drawn by the city: lampPost as an instance, the next three inside the mesh of their chunk. pole and mast never give way. */
export const CITY_KINDS = ['lampPost', 'campusLamp', 'bollard', 'litterBin', 'pole', 'mast'] as const;
/** Drawn by this module. */
export const OWN_KINDS = ['hydrant', 'roadSign', 'cone', 'trashBin', 'aBoard', 'chair', 'table', 'deliveryBox', 'planterPot'] as const;
export type PropKind = (typeof CITY_KINDS)[number] | (typeof OWN_KINDS)[number];
export const isOwn = (k: PropKind): boolean => (OWN_KINDS as readonly string[]).includes(k);

/** y is the ground, metres. */
export interface TreeSpot { name: TreeName; x: number; y: number; z: number; yaw: number; scale: number; /** 0..1, picks the colour */ seed: number }
export interface PropSpot { kind: PropKind; x: number; y: number; z: number; yaw: number; scale: number; seed: number }
export interface Layout { trees: TreeSpot[]; props: PropSpot[]; sections?: Float32Array }

export type Matter = 'metal' | 'plastic' | 'wood' | 'ceramic';
export interface Kind {
  massKg: number; /** half sizes of the body that flies, metres */ half: readonly [x: number, y: number, z: number];
  /** radius on the ground, metres */ radius: number;
  /** stands in the way of cars and people until it breaks */ solid: boolean;
  /** momentum that breaks it, kg m/s; Infinity never gives way */ breakAt: number;
  /** topple: snaps at the foot and falls over; fly: a loose body; shatter: only fragments remain */ way: 'topple' | 'fly' | 'shatter';
  /** below this many times breakAt a post only bends; 0 for things that never bend */ bends: number;
  matter: Matter; /** height of the lamp above the ground and its reach towards the street, metres */ lamp: readonly [up: number, out: number] | null;
}
const kind = (massKg: number, half: Kind['half'], radius: number, breakAt: number, matter: Matter, more: Partial<Kind> = {}): Kind => ({ massKg, half, radius, solid: true, breakAt, way: 'fly', bends: 0, matter, lamp: null, ...more });
const light = { solid: false } as const;
/** A car of 1500 kg has 9000 kg m/s at 22 km/h, a scooter with its rider about 3000 at full speed. */
export const KINDS: Readonly<Record<PropKind, Kind>> = {
  lampPost: kind(160, [0.12, 3.95, 0.12], 0.13, 9000, 'metal', { way: 'topple', lamp: [7.93, 1.75] }),
  campusLamp: kind(110, [0.12, 2.62, 0.12], 0.15, 6500, 'metal', { way: 'topple', lamp: [4.75, 0] }),
  bollard: kind(26, [0.07, 0.4, 0.07], 0.09, 4200, 'metal', { bends: 1.8 }),
  litterBin: kind(34, [0.42, 0.5, 0.21], 0.4, 1200, 'metal'),
  pole: kind(900, [0.17, 4.5, 0.17], 0.19, Infinity, 'metal'), mast: kind(400, [0.1, 3, 0.1], 0.11, Infinity, 'metal'),
  hydrant: kind(85, [0.215, 0.42, 0.195], 0.2, 5200, 'metal'),
  roadSign: kind(17, [0.30, 1.32, 0.09], 0.06, 2600, 'metal', { bends: 1.9 }),
  deliveryBox: kind(7, [0.29, 0.2, 0.21], 0.32, 0, 'wood', light),
  planterPot: kind(12, [0.25, 0.27, 0.25], 0.25, 0, 'ceramic', { ...light, way: 'shatter' }),
  cone: kind(3, [0.18, 0.35, 0.18], 0.18, 0, 'plastic', light), trashBin: kind(9, [0.3, 0.495, 0.3], 0.28, 0, 'plastic', light),
  aBoard: kind(8, [0.32, 0.52, 0.25], 0.3, 0, 'wood', light), chair: kind(3.5, [0.25, 0.43, 0.29], 0.24, 0, 'plastic', light), table: kind(10, [0.41, 0.375, 0.41], 0.4, 0, 'plastic', light),
};

/** Squares of the ground with what stands in them. Built once, read without making anything new. */
export class Grid<T extends { x: number; z: number }> {
  readonly size: number; private readonly cells = new Map<number, T[]>();
  constructor(items: Iterable<T>, size = 32) { this.size = size; for (const t of items) { const k = Grid.key(Math.floor(t.x / size), Math.floor(t.z / size)), l = this.cells.get(k); if (l) l.push(t); else this.cells.set(k, [t]); } }
  static key(i: number, k: number): number { return (i + 32768) * 65536 + k + 32768; }
  cell(i: number, k: number): readonly T[] { return this.cells.get(Grid.key(i, k)) ?? NONE as readonly T[]; }
  /** Calls f for everything whose square touches the circle; f looks at the distance itself. */
  around(x: number, z: number, r: number, f: (t: T) => void): void {
    const n = this.size; for (let i = Math.floor((x - r) / n); i <= Math.floor((x + r) / n); i++) for (let k = Math.floor((z - r) / n); k <= Math.floor((z + r) / n); k++) { const l = this.cells.get(Grid.key(i, k)); if (l) for (let q = 0; q < l.length; q++) f(l[q]!); }
  }
  /** The nearest one within r, or null. */
  nearest(x: number, z: number, r: number, ok: (t: T) => boolean = yes): T | null { let best: T | null = null, d = r; this.around(x, z, r, (t) => { const e = Math.hypot(t.x - x, t.z - z); if (e <= d && ok(t)) { d = e; best = t; } }); return best; }
}
const NONE: readonly unknown[] = [], yes = (): boolean => true;
