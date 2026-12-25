/** Trees that are run into: they hold, sway for a moment and let their leaves go. */
import type { GameEvents } from '../../contracts/events.ts';
import type { Services } from '../../contracts/loop.ts';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import type { CityView } from './city_view.ts';
import type { Fx } from './fx.ts';
import { Grid } from './kinds.ts';
import type { TreeSpot } from './kinds.ts';
import { trunkRadius } from './solids.ts';

/** Seconds a tree sways, and how many can do so at a time. */ export const SWAY_S = 1.2, SWAYING = 6;
/** Blow that counts as full, and the least that moves a tree, kg m/s. */ export const FULL = 14000, LEAST = 60;
/** Share of the blow that throws the vehicle back off the trunk. */ const REBOUND = 0.13;
/** -1..1 at a time after the blow: a swing that dies away and ends exactly at rest. */
export const swayAt = (t: number, hz: number): number => (t <= 0 || t >= SWAY_S ? 0 : Math.sin(Math.PI * 2 * hz * t) * Math.exp(-2.4 * t) * Math.min(1, (SWAY_S - t) / 0.3));
/** Leaves that come down after a blow of strength 0..1. */
export const leavesFor = (k: number): number => 40 + Math.round(40 * Math.min(1, Math.max(0, k)));

export interface Sway { tree: TreeSpot | null; t: number; /** metres of the top per metre of height */ far: number; dx: number; dz: number; hz: number; handle: object | null }
export class Trees {
  readonly sways: readonly Sway[] = Array.from({ length: SWAYING }, () => ({ tree: null, t: 0, far: 0, dx: 0, dz: 1, hz: 2.4, handle: null }));
  private readonly s: Services; private readonly grid: Grid<TreeSpot>; private readonly fx: Fx; private readonly view: CityView;
  constructor(s: Services, grid: Grid<TreeSpot>, fx: Fx, view: CityView) { this.s = s; this.grid = grid; this.fx = fx; this.view = view; }

  /** Finds the trunk that a crash without another party was against. */
  private struck(e: Readonly<GameEvents['vehicle.collided']>): TreeSpot | null {
    const near = this.grid.nearest(e.at.x, e.at.z, 1, (t) => Math.hypot(t.x - e.at.x, t.z - e.at.z) < trunkRadius(t) + 0.45 && Math.abs(t.y - e.at.y) < 3); if (near) return near;
    // Without a contact point the report carries the middle of the vehicle: look around its body.
    const v = this.s.entities.get(e.vehicle); if (!v || Math.hypot(v.position.x - e.at.x, v.position.z - e.at.z) > 0.6 || !Object.hasOwn(ARCHETYPES, v.archetype)) return null; const [l, w] = ARCHETYPES[v.archetype as ArchetypeKey].size, fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    return this.grid.nearest(v.position.x, v.position.z, l, (t) => { const dx = t.x - v.position.x, dz = t.z - v.position.z, r = trunkRadius(t) + 0.25; return Math.abs(dx * fx + dz * fz) < l / 2 + r && Math.abs(dx * -fz + dz * fx) < w / 2 + r && Math.abs(t.y - v.position.y) < 2; });
  }
  collided(e: Readonly<GameEvents['vehicle.collided']>): boolean {
    if (e.other !== null || e.impulse < LEAST) return false; const t = this.struck(e); if (!t) return false;
    const v = this.s.entities.get(e.vehicle), dx = t.x - (v?.position.x ?? e.at.x), dz = t.z - (v?.position.z ?? e.at.z), d = Math.hypot(dx, dz) || 1, fresh = this.hit(t, e.impulse, dx / d, dz / d);
    if (fresh && this.s.physics.vehicle(e.vehicle)) this.s.physics.impulse(e.vehicle, { x: -dx / d * e.impulse * REBOUND, y: 0, z: -dz / d * e.impulse * REBOUND });
    return true;
  }
  /** False when the tree is still busy with the first blow. */
  hit(t: TreeSpot, impulse: number, dx: number, dz: number): boolean {
    const k = Math.min(1, impulse / FULL), far = 0.03 + 0.055 * Math.sqrt(k); let q = this.sways.find((s) => s.tree === t);
    if (q && q.t < 0.35) { q.far = Math.max(q.far, far); return false; }
    if (!q) { q = this.sways.find((s) => s.tree === null) ?? this.sways.reduce((a, b) => (b.t > a.t ? b : a)); this.rest(q); q.tree = t; q.handle = this.view.sway(t); }
    q.t = 0; q.far = far; q.dx = dx; q.dz = dz; q.hz = 2.5 / Math.sqrt(Math.max(0.6, t.scale));
    this.fx.leafFall(t, leavesFor(k), k, dx, dz); if (k > 0.3) this.fx.twigs(t, 2 + Math.round(4 * k), dx, dz);
    this.fx.sounds.play('wood', t.x, t.y + 0.9, t.z, 0.45 + 0.55 * Math.sqrt(k), 1.1 - 0.25 * k); this.fx.sounds.play('leaves', t.x, t.y + 4, t.z, 0.5 + 0.4 * k, 1); if (k > 0.3) this.fx.sounds.play('crack', t.x, t.y + 3, t.z, 0.3 + 0.5 * k, 1);
    return true;
  }
  private rest(q: Sway): void { if (q.handle) this.view.still(q.handle); q.handle = null; q.tree = null; }
  /** How far the top leans now, metres per metre of height. */
  leanOf(q: Sway): number { return q.far * swayAt(q.t, q.hz); }
  frame(dt: number): void {
    for (const q of this.sways) { if (!q.tree) continue; q.t += dt; if (q.t >= SWAY_S) this.rest(q); }
  }
  /** After the city has given up the instances, see CityView.frame. */
  draw(): void {
    for (const q of this.sways) { if (!q.tree || !q.handle) continue; const a = this.leanOf(q), rustle = q.far * 0.45 * swayAt(q.t, q.hz * 2.3), cross = q.far * 0.3 * swayAt(q.t, q.hz * 1.7); this.view.lean(q.handle, q.tree, q.dx * a, q.dz * a, q.dx * rustle - q.dz * cross, q.dz * rustle + q.dx * cross); }
  }
  reset(): void { for (const q of this.sways) this.rest(q); }
}
