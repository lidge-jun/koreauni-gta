/**
 * Progressive post-title activation and shader warming for origin-rooted Wave 4
 * architectural detail layers (`campus_arch_detail` and `landmark_craft` shop/plaza).
 *
 * Behind the initial loading curtain (`hidden === true`), these non-core detail
 * meshes stay hidden so cold startup only compiles starting-view + LG-POSCO shaders.
 * Once the title opens, meshes activate and warm strictly one mesh at a time within
 * the 4 ms idle frame budget so no frame incurs a Long Task spike.
 */
import type { Object3D, Scene } from 'three/webgpu';
import { FIRST_DRAWS_MS } from './compile.ts';
import type { Rehearsal } from './compile.ts';

/** Idle frame budget in ms for progressive detail mesh warming (matches FIRST_DRAWS_MS = 4 ms). */
export const DETAIL_WARMUP_BUDGET_MS = FIRST_DRAWS_MS;
/** Maximum frames a single detail mesh may remain in rehearsal before activating anyway. */
export const DETAIL_WARMUP_MAX_FRAMES = 180;

const LANDMARK_DEFERRED_RE = /(?:^|[\s._-])(?:shop|plaza)/i;

/** Whether a top-level origin-rooted scene group contains deferrable Wave 4 detail meshes. */
export function isDeferredDetailRoot(o: Object3D): boolean {
  return o.name === 'campus_arch_detail' || o.name === 'landmark_craft';
}

/** Whether a mesh under a deferred detail root should defer behind the initial loading curtain. */
export function isDeferredDetailMesh(root: Object3D, mesh: Object3D): boolean {
  if (!(mesh as { isMesh?: boolean }).isMesh) return false;
  if (root.name === 'campus_arch_detail') return true;
  if (root.name === 'landmark_craft') return LANDMARK_DEFERRED_RE.test(mesh.name);
  return false;
}

/** Collects all origin-rooted Wave 4 detail meshes (campus_arch_detail + landmark_craft shop/plaza). */
export function collectDeferredDetailMeshes(scene: Pick<Scene, 'children'>): Object3D[] {
  const out: Object3D[] = [];
  for (const o of scene.children) {
    if (!isDeferredDetailRoot(o) || o.position.lengthSq() !== 0) continue;
    o.traverse((c) => {
      if (isDeferredDetailMesh(o, c)) out.push(c);
    });
  }
  return out;
}

const isEmptyInstanced = (o: Object3D): boolean =>
  (o as { isInstancedMesh?: boolean; count?: number }).isInstancedMesh === true &&
  ((o as { count?: number }).count ?? 0) <= 0;

export interface DetailWarmupBudget {
  /** True while behind the initial loading cover or closed curtain. */
  hidden: boolean;
  /** Milliseconds already spent in the current frame before DetailWarmup runs. */
  spentMs?: number;
  /** Idle frame budget in ms; defaults to DETAIL_WARMUP_BUDGET_MS (4 ms). */
  budgetMs?: number;
  /** True when higher-priority shader, street arrival, or landmark swap work is active. */
  busy?: boolean;
}

export class DetailWarmup {
  private readonly seen = new WeakSet<Object3D>();
  private readonly activated = new WeakSet<Object3D>();
  private readonly queue: Object3D[] = [];
  private now: { mesh: Object3D; play: Rehearsal; since: number } | null = null;
  private readonly undo: [Object3D, 'visible' | 'frustumCulled', boolean][] = [];
  private frame = 0;
  private lastScan = -Infinity;
  private readonly rehearse: (meshes: readonly Object3D[]) => Rehearsal;

  constructor(rehearse: (meshes: readonly Object3D[]) => Rehearsal) {
    this.rehearse = rehearse;
  }

  /** Number of discovered detail meshes not yet activated (waiting + currently warming). */
  get pending(): number {
    return this.queue.length + (this.now ? 1 : 0);
  }

  /** Whether a detail mesh is currently rehearsing its shader. */
  get active(): boolean {
    return this.now !== null;
  }

  /** Currently warming mesh, if any (for diagnostics and tests). */
  get current(): Object3D | null {
    return this.now?.mesh ?? null;
  }

  /** Whether a given detail mesh has finished warming and is permanently activated. */
  isActivated(mesh: Object3D): boolean {
    return this.activated.has(mesh);
  }

  private scan(scene: Pick<Scene, 'children'>): void {
    this.lastScan = this.frame;
    for (const mesh of collectDeferredDetailMeshes(scene)) {
      if (this.seen.has(mesh)) continue;
      this.seen.add(mesh);
      this.queue.push(mesh);
    }
  }

  private pruneQueue(): void {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (this.queue[i]!.parent === null) this.queue.splice(i, 1);
    }
  }

  /** Call right before rendering a frame; restores temporary visibility/culling changes in after(). */
  before(scene: Pick<Scene, 'children'>, opts: DetailWarmupBudget): void {
    this.frame++;
    if (this.lastScan < 0 || this.frame - this.lastScan >= 30) {
      this.scan(scene);
    }
    this.pruneQueue();

    if (this.now) {
      const { mesh, play, since } = this.now;
      if (mesh.parent === null) {
        play.end();
        this.now = null;
      } else if (!mesh.visible || isEmptyInstanced(mesh)) {
        // Owner hid or emptied this mesh mid-rehearsal; defer until it becomes active again.
        play.end();
        this.queue.push(mesh);
        this.now = null;
      } else if (play.ready() || this.frame - since >= DETAIL_WARMUP_MAX_FRAMES) {
        play.end();
        this.activated.add(mesh);
        this.now = null;
      }
    }

    if (opts.hidden) {
      if (this.now && this.now.mesh.visible) {
        this.undo.push([this.now.mesh, 'visible', true]);
        this.now.mesh.visible = false;
      }
      for (const m of this.queue) {
        if (m.visible) {
          this.undo.push([m, 'visible', true]);
          m.visible = false;
        }
      }
      return;
    }

    const limit = opts.budgetMs ?? DETAIL_WARMUP_BUDGET_MS;
    const canStart = opts.busy !== true && (opts.spentMs === undefined || opts.spentMs < limit);

    if (!this.now && canStart && this.queue.length > 0) {
      // Strictly 1 eligible visible mesh per idle frame.
      let pickIdx = -1;
      for (let i = 0; i < this.queue.length; i++) {
        const m = this.queue[i]!;
        if (m.parent !== null && m.visible && !isEmptyInstanced(m)) {
          pickIdx = i;
          break;
        }
      }
      if (pickIdx >= 0) {
        const [mesh] = this.queue.splice(pickIdx, 1);
        this.now = { mesh: mesh!, play: this.rehearse([mesh!]), since: this.frame };
      }
    }

    if (this.now && this.now.mesh.frustumCulled) {
      this.undo.push([this.now.mesh, 'frustumCulled', true]);
      this.now.mesh.frustumCulled = false;
    }

    // Keep all remaining queued detail meshes hidden during render until their turn.
    for (const m of this.queue) {
      if (m.visible) {
        this.undo.push([m, 'visible', true]);
        m.visible = false;
      }
    }
  }

  /** Call in finally right after pipeline.render() so owners always see their own visibility/culling state. */
  after(): void {
    for (let i = this.undo.length - 1; i >= 0; i--) {
      const [o, prop, prev] = this.undo[i]!;
      o[prop] = prev;
    }
    this.undo.length = 0;
  }
}
