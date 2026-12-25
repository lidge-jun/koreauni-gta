/** Lit lamps of the traffic lights. Poles and dark lenses belong to the street meshes; everything that shines is one mesh for all poles in sight. */
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import type { Group, Node } from 'three/webgpu';
import { attribute, mix, uniform } from 'three/tsl';
import type { ChunkKey } from '../../contracts/world.ts';
import { rgb } from '../core/geo.ts';
import type { Rgb } from '../core/geo.ts';
import { blinkOn, lightsAt } from './signal_phase.ts';
import type { Control, SignalPlan } from './signal_phase.ts';
import { signalsIn } from './signal_place.ts';
import type { Placement, Placements } from './street.ts';

/** Lamps of one pole, bit by bit: people first, then the head over the lanes from left to right. */
export const Lit = { Stop: 1, Walk: 2, Red: 4, Amber: 8, Arrow: 16, Green: 32 } as const;
/** Lamps that shine now. Junctions here let cars turn left together with the ones going straight, so the arrow comes with the green light. */
export function litAt(c: Control | null, mast: boolean, tick: number, cars: Control | null = c): number {
  const l = { walk: lightsAt(c, tick).walk, car: mast ? lightsAt(cars, tick).car : 'flash' }, on = blinkOn(tick), people = l.walk === 'red' ? Lit.Stop : l.walk === 'green' || (l.walk === 'blink' && on) ? Lit.Walk : 0; if (!mast) return people;
  return people | (l.car === 'red' ? Lit.Red : l.car === 'amber' || (l.car === 'flash' && on) ? Lit.Amber : l.car === 'green' ? Lit.Green | Lit.Arrow : 0);
}

const RED = rgb(0xff2a18), AMBER = rgb(0xffa414), GREEN = rgb(0x22e58a);
type P2 = readonly [number, number];
const box = (u0: number, v0: number, u1: number, v1: number): readonly P2[] => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
const disc = (radius: number): readonly P2[] => Array.from({ length: 16 }, (_, k): P2 => [Math.cos(k / 8 * Math.PI) * radius, Math.sin(k / 8 * Math.PI) * radius]);
/** Convex pieces, counter-clockwise from the front. The standing man covers the dark one of drawSignal. */
const STANDING = [box(-0.022, 0.085, 0.022, 0.125), box(-0.036, 0, 0.036, 0.078), box(-0.034, -0.095, -0.006, 0), box(0.006, -0.095, 0.034, 0)];
const WALKING = [box(-0.018, 0.087, 0.026, 0.127), [[-0.03, 0.002], [0.026, 0.002], [0.03, 0.078], [-0.022, 0.078]], [[-0.062, -0.095], [-0.034, -0.095], [0.004, 0.004], [-0.026, 0.004]], [[0.036, -0.095], [0.064, -0.095], [0.026, 0.004], [-0.006, 0.004]], [[-0.066, 0.014], [-0.05, 0.004], [-0.018, 0.058], [-0.024, 0.076]], [[0.052, 0.016], [0.066, 0.028], [0.034, 0.076], [0.026, 0.056]]] as readonly (readonly P2[])[];
const ARROW = [box(-0.012, -0.022, 0.088, 0.022), [[-0.095, 0], [-0.005, -0.072], [-0.005, 0.072]]] as readonly (readonly P2[])[];
const LAMP = [disc(0.134)];
/** Millimetres before the dark lens, so that both never fight for the same depth. */
const AHEAD = 0.007;

interface Pole { control: Control | null; /** for the head over the lanes */ cars: Control | null; mast: boolean; lit: number; /** first index and number of indices of each lamp, in the order of the bits */ lamps: (readonly [from: number, count: number])[] }
export class SignalLamps {
  readonly mesh: Mesh; private readonly plan: SignalPlan; private readonly chunks = new Map<ChunkKey, readonly Placement[]>(); private poles: Pole[] = []; private all = new Uint32Array(0); private stale = false;
  /** 0 by day, 1 at night: eyes are used to less light then. */ private readonly night = uniform(0);
  constructor(root: Group, plan: SignalPlan) {
    this.plan = plan; const m = new MeshBasicNodeMaterial(); m.name = 'signal lamps'; m.colorNode = (attribute('color', 'vec3') as unknown as Node<'vec3'>).mul(mix(4.2, 3.2, this.night as never) as never) as never;
    this.mesh = new Mesh(new BufferGeometry(), m); this.mesh.name = 'signals'; this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.visible = false; root.add(this.mesh);
  }
  /** Number of poles in the loaded streets. */ get count(): number { return this.poles.length; }
  set(key: ChunkKey, placements: Placements | null): void {
    const list = placements ? signalsIn(placements) : []; if (!list.length && !this.chunks.has(key)) return; if (list.length) this.chunks.set(key, list); else this.chunks.delete(key); this.stale = true;
  }
  private rebuild(): void {
    this.stale = false; this.poles = []; const position: number[] = [], colour: number[] = [], index: number[] = [];
    for (const list of this.chunks.values()) for (const [x, y, z, turn, half, arm] of list) {
      // The road runs along (-nz, nx), away from the crossing, see signalsOf.
      const nx = Math.sin(turn), nz = Math.cos(turn), dx = -nz, dz = nx, lamps: Pole['lamps'] = [];
      const lamp = (rx: number, rz: number, fx: number, fz: number, u: number, v: number, w: number, c: Rgb, shape: readonly (readonly P2[])[]): void => {
        const from = index.length; for (const p of shape) { const first = position.length / 3; for (const [a, b] of p) { position.push(x + rx * (u + a) + fx * w, y + v + b, z + rz * (u + a) + fz * w); colour.push(...c); } for (let k = 2; k < p.length; k++) index.push(first, first + k - 1, first + k); }
        lamps.push([from, index.length - from]);
      };
      lamp(nz, -nx, nx, nz, 0, 2.86, 0.262 + AHEAD, RED, STANDING); lamp(nz, -nx, nx, nz, 0, 2.52, 0.262 + AHEAD, GREEN, WALKING);
      if (arm) { const out = Math.sign(-dz * nx + dx * nz) || 1, m = out * (Math.min(half * 0.72, 6) - 0.8); ([[RED, LAMP], [AMBER, LAMP], [GREEN, ARROW], [GREEN, LAMP]] as const).forEach(([c, shape], i) => { lamp(-dz, dx, -dx, -dz, m - 0.495 + i * 0.33, 5.97, 0.243 + AHEAD, c, shape); }); }
      // Middle of the crossing: 3.1 m back along the road and across the kerb, as signalsOf set the pole.
      const cx = x + nx * (half + 0.62) - dx * 3.1, cz = z + nz * (half + 0.62) - dz * 3.1; this.poles.push({ control: this.plan.at(cx, cz, dx, dz), cars: arm ? this.plan.cars(cx, cz, dx, dz) : null, mast: arm === 1, lit: -1, lamps });
    }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3)); const i = new BufferAttribute(new Uint32Array(index.length), 1); i.setUsage(DynamicDrawUsage); g.setIndex(i); this.all = new Uint32Array(index); this.mesh.geometry.dispose(); this.mesh.geometry = g;
  }
  /** Call every frame. Writes to the GPU only when a lamp changes. */
  update(tick: number, night: number): void {
    this.night.value = night; let changed = this.stale; if (this.stale) this.rebuild();
    for (const p of this.poles) { const lit = litAt(p.control, p.mast, tick, p.cars); if (lit !== p.lit) { p.lit = lit; changed = true; } } if (!changed) return;
    const i = this.mesh.geometry.index; let n = 0; if (i) { const to = i.array as Uint32Array; for (const p of this.poles) p.lamps.forEach(([from, count], bit) => { if (p.lit >> bit & 1) { to.set(this.all.subarray(from, from + count), n); n += count; } }); i.needsUpdate = true; }
    this.mesh.geometry.setDrawRange(0, n); this.mesh.visible = n > 0;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as MeshBasicNodeMaterial).dispose(); }
}
