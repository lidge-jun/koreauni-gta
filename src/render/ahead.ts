/**
 * Cars, people and animals of every kind are loaded at the start but hidden until the first of them comes by, and at that moment three.js writes their
 * shaders. Here they are got ready a few at a time once the game runs, so neither the loading screen nor the first bus has to wait for them.
 */
import type { Object3D, Scene } from 'three/webgpu';
import { FIRST_DRAWS_MS } from './compile.ts';
import type { Rehearsal } from './compile.ts';
import { isDeferredDetailRoot } from './detail_warmup.ts';

/** Hidden things that are got ready at the same time. One that comes into view meanwhile is seen a few frames late, so it is only a handful. */
export const TOGETHER = 4;
/** Idle frame budget in ms for background warming after the title screen is visible. Matches FIRST_DRAWS_MS so no frame stalls past budget. */
export const IDLE_BUDGET_MS = FIRST_DRAWS_MS;
/** Smaller batch size while warming under an idle frame budget so shader handoffs stay smooth. */
export const IDLE_TOGETHER = 2;
/** Frames after which a handful is given up on. */
const LONGEST = 240;
/** Frames between rescans for late-loaded hidden groups (e.g. rare vehicle variants). */
const RESCAN_FRAMES = 30;
const lit = (o: Object3D): boolean => (o as { isLight?: boolean }).isLight === true || o.children.some(lit);

export interface AheadBudget {
  /** Milliseconds already spent in this frame before Ahead runs. */
  spentMs?: number;
  /** Idle frame budget in ms; defaults to IDLE_BUDGET_MS. */
  budgetMs?: number;
  /** True when higher-priority shader or swap work is already active on this frame. */
  busy?: boolean;
  /** Maximum hidden groups warmed simultaneously in this idle frame. */
  together?: number;
}

export class Ahead {
  private units: Object3D[] | null = null;
  private readonly seen = new WeakSet<Object3D>();
  private now: { units: Object3D[]; play: Rehearsal; since: number } | null = null;
  private readonly undo: [Object3D, 'visible' | 'frustumCulled'][] = [];
  private frame = 0;
  private lastScan = 0;
  private readonly rehearse: (meshes: readonly Object3D[]) => Rehearsal;
  constructor(rehearse: (meshes: readonly Object3D[]) => Rehearsal) { this.rehearse = rehearse; }
  /** things still to be got ready, null before the first call of before() */ get left(): number | null { return this.units === null ? null : this.units.length + (this.now?.units.length ?? 0); }
  /** whether a batch is currently rehearsing */ get active(): boolean { return this.now !== null; }
  /** Hidden things of the groups that move about. Buildings stand somewhere and are looked after in swap.ts, streets come with their own code. A lamp that is off would ask for other shaders. */
  private collect(scene: Pick<Scene, 'children'>): Object3D[] {
    const out: Object3D[] = [], look = (o: Object3D): void => {
      if (!o.visible) {
        if (!this.seen.has(o) && !lit(o)) { this.seen.add(o); out.push(o); }
        return;
      }
      for (const c of o.children) look(c);
    };
    for (const o of scene.children) if (o.position.lengthSq() === 0 && o.name !== 'city' && !isDeferredDetailRoot(o) && !(o as { isLight?: boolean }).isLight) look(o);
    this.lastScan = this.frame;
    return out;
  }
  /** Call before the scene is drawn, once the game can be seen. Optional budget paces warming onto idle frames only. */
  before(scene: Pick<Scene, 'children'>, budget?: AheadBudget): void {
    this.frame++;
    if (this.units === null) this.units = this.collect(scene);
    else if (this.units.length === 0 && !this.now && this.frame - this.lastScan >= RESCAN_FRAMES) this.units.push(...this.collect(scene));
    if (this.now) { const { units, play, since } = this.now; if (play.ready() || this.frame - since > LONGEST || units.some((o) => o.visible || o.parent === null)) { play.end(); this.now = null; } }
    if (budget) {
      const limit = budget.budgetMs ?? IDLE_BUDGET_MS;
      if (budget.busy === true || (budget.spentMs !== undefined && budget.spentMs >= limit)) return;
    }
    if (!this.now) {
      const limit = budget ? Math.max(1, budget.together ?? IDLE_TOGETHER) : TOGETHER;
      const units: Object3D[] = [];
      while (units.length < limit && this.units.length) { const o = this.units.shift()!; if (o.parent !== null && !o.visible) units.push(o); }
      if (!units.length) return;
      const meshes: Object3D[] = [];
      for (const o of units) o.traverse((c) => { if ((c as { isMesh?: boolean }).isMesh) meshes.push(c); });
      this.now = { units, play: this.rehearse(meshes), since: this.frame };
    }
    for (const u of this.now.units) u.traverse((o) => { if (!o.visible) { o.visible = true; this.undo.push([o, 'visible']); } if ((o as { isMesh?: boolean }).isMesh && o.frustumCulled) { o.frustumCulled = false; this.undo.push([o, 'frustumCulled']); } });
  }
  /** Call after the scene is drawn: the owners find everything as they left it. */
  after(): void { for (const [o, what] of this.undo) o[what] = what === 'frustumCulled'; this.undo.length = 0; }
}
