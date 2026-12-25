/**
 * Progressive post-title activation and shader warming for origin-rooted detail layers: the architectural details of
 * Wave 4, the plants, night lights, weather, buses, room life and small monuments of Waves 6 to 8, the road paint, roofs,
 * festival garlands, steam and leaves, and signs of Waves 9 and 10, the shop signs, birds and fireflies, bulletin boards,
 * waterfalls and tyre smoke of Waves 11 and 12, and the study terraces, night food stalls, speed cameras and parked cars of
 * Waves 12 to 14. A name whose module is not in the game costs nothing.
 *
 * Behind the initial loading curtain (`hidden === true`) these non-core meshes stay hidden, so cold startup only compiles
 * the starting view and LG-POSCO. Once the title is open they are warmed strictly one mesh at a time, and a new one begins
 * only in a frame that has time left.
 */
import type { Object3D, Scene } from 'three/webgpu';
import { FIRST_DRAWS_MS } from './compile.ts';
import type { Rehearsal } from './compile.ts';

/** Idle frame budget in ms for progressive detail mesh warming (3.5 ms, the same as for all first draws). */
export const DETAIL_WARMUP_BUDGET_MS = FIRST_DRAWS_MS;
/** Maximum frames a single detail mesh may remain in rehearsal before activating anyway. */
export const DETAIL_WARMUP_MAX_FRAMES = 180;
/**
 * Frames over budget in a row after which one mesh begins all the same. On a computer that needs more than the budget for
 * every frame the details would otherwise never appear. What the mesh costs is still limited by Shaders.budget.
 */
export const DETAIL_WARMUP_PATIENCE = 30;
/**
 * Idle frames without a visible detail left to warm after which the ones their owners keep hidden are got ready as well: rooms nobody has
 * entered, night lights by day, puddles on a dry day. They are not seen meanwhile.
 */
export const DETAIL_WARMUP_QUIET = 30;

const LANDMARK_DEFERRED_RE = /(?:^|[\s._-])(?:shop|plaza)/i;
/** The 4.18 monument is a landmark of its own. Its GLB has meshes with any name, so the groups above them count as well. */
const MONUMENT_418_RE = /(?:^|[\s._-])418(?:[\s._-]|$)/;
const always = (): boolean => true;

const within = (mesh: Object3D, root: Object3D, name: RegExp): boolean => {
  for (let o: Object3D | null = mesh; o && o !== root; o = o.parent) if (name.test(o.name)) return true;
  return false;
};

/** Origin-rooted scene groups with details that can wait, and which of their meshes do. */
const DEFERRED: ReadonlyMap<string, (mesh: Object3D, root: Object3D) => boolean> = new Map([
  ['campus_arch_detail', always],
  // The subway exits beside LG-POSCO are part of the first view of the game.
  ['landmark_craft', (mesh: Object3D) => LANDMARK_DEFERRED_RE.test(mesh.name)],
  ['campus_flora', always],
  ['night_campus', always],
  ['weather_life', always],
  ['campus_transit', always],
  ['interior_life', always],
  ['campus_monuments', (mesh: Object3D, root: Object3D) => !within(mesh, root, MONUMENT_418_RE)],
  ['road_craft', always],
  ['skyline_craft', always],
  ['campus_festival', always],
  ['campus_living_fx', always],
  ['science_beophu_craft', always],
  ['anam_signage_craft', always],
  ['campus_skies', always],
  ['campus_boards', always],
  ['water_craft', always],
  // Hidden and empty until the first skid, so it is got ready in quiet frames.
  ['drift_fx', always],
  ['campus_terraces', always],
  ['anam_food_stalls', always],
  ['anam_speed_traps', always],
  ['anam_parked_fleet', always],
]);

/**
 * Groups whose meshes make up one thing: the lamps of a bus must not drive about before its body is there, neither signal lamps nor
 * festival pennants may hang in the air without their posts, nor posters without their board, and no water falls without its stone wall.
 * Terraces come with parasols and tables, food stalls with their awnings, and speed cameras with gate and arch. Parked cars stand on their own.
 */
const REVEALED_TOGETHER: ReadonlySet<string> = new Set([
  'campus_transit', 'road_craft', 'campus_festival', 'campus_boards', 'water_craft', 'campus_terraces', 'anam_food_stalls', 'anam_speed_traps',
]);

/** Whether a top-level origin-rooted scene group contains deferrable detail meshes. */
export function isDeferredDetailRoot(o: Object3D): boolean {
  return DEFERRED.has(o.name);
}

/** Whether a mesh under a deferred detail root should defer behind the initial loading curtain. */
export function isDeferredDetailMesh(root: Object3D, mesh: Object3D): boolean {
  if (!(mesh as { isMesh?: boolean }).isMesh) return false;
  return DEFERRED.get(root.name)?.(mesh, root) ?? false;
}

const eachDeferred = (scene: Pick<Scene, 'children'>, found: (mesh: Object3D, root: Object3D) => void): void => {
  for (const o of scene.children) {
    if (!isDeferredDetailRoot(o) || o.position.lengthSq() !== 0) continue;
    o.traverse((c) => {
      if (isDeferredDetailMesh(o, c)) found(c, o);
    });
  }
};

/** Collects all origin-rooted detail meshes that wait behind the initial loading curtain. */
export function collectDeferredDetailMeshes(scene: Pick<Scene, 'children'>): Object3D[] {
  const out: Object3D[] = [];
  eachDeferred(scene, (mesh) => { out.push(mesh); });
  return out;
}

const isEmptyInstanced = (o: Object3D): boolean =>
  (o as { isInstancedMesh?: boolean; count?: number }).isInstancedMesh === true &&
  ((o as { count?: number }).count ?? 0) <= 0;

/** Whether the owner lets it be drawn. A mesh in a hidden group is never drawn, so a rehearsal of it would compile nothing. */
const isShown = (mesh: Object3D): boolean => {
  if (isEmptyInstanced(mesh)) return false;
  for (let o: Object3D | null = mesh; o; o = o.parent) if (!o.visible) return false;
  return true;
};

export interface DetailWarmupBudget {
  /** True while behind the initial loading cover or closed curtain. */
  hidden: boolean;
  /** Milliseconds already spent in the current frame before DetailWarmup runs. */
  spentMs?: number;
  /** Idle frame budget in ms; defaults to DETAIL_WARMUP_BUDGET_MS. */
  budgetMs?: number;
  /** True when higher-priority shader, street arrival, or landmark swap work is active. */
  busy?: boolean;
}

export class DetailWarmup {
  private readonly rootOf = new WeakMap<Object3D, Object3D>();
  private readonly activated = new WeakSet<Object3D>();
  private readonly queue: Object3D[] = [];
  /** Warmed meshes that stay hidden until the rest of their thing is warm as well. */
  private readonly ready: Object3D[] = [];
  private now: { mesh: Object3D; play: Rehearsal; since: number; /** kept hidden by its owner */ unseen: boolean } | null = null;
  private readonly undo: [Object3D, 'visible' | 'frustumCulled', boolean][] = [];
  private frame = 0;
  private over = 0;
  private quiet = 0;
  private readonly rehearse: (meshes: readonly Object3D[]) => Rehearsal;

  constructor(rehearse: (meshes: readonly Object3D[]) => Rehearsal) {
    this.rehearse = rehearse;
  }

  /** Number of discovered detail meshes not yet activated (waiting, warming, or warm and waiting for the others). */
  get pending(): number {
    return this.queue.length + this.ready.length + (this.now ? 1 : 0);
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

  /** Runs in every frame: a model that has just been loaded would be seen for a moment and then disappear again. */
  private scan(scene: Pick<Scene, 'children'>): void {
    eachDeferred(scene, (mesh, root) => {
      if (this.rootOf.has(mesh)) return;
      this.rootOf.set(mesh, root);
      this.queue.push(mesh);
    });
  }

  private static prune(list: Object3D[]): void {
    for (let i = list.length - 1; i >= 0; i--) if (list[i]!.parent === null) list.splice(i, 1);
  }

  /** Ends the current rehearsal. The mesh is warm, or goes back into the queue. */
  private finish(outcome: 'warm' | 'first' | 'last' | 'gone'): void {
    const { mesh, play } = this.now!;
    play.end();
    this.now = null;
    if (outcome === 'first') this.queue.unshift(mesh);
    else if (outcome === 'last') this.queue.push(mesh);
    else if (outcome === 'warm') {
      if (REVEALED_TOGETHER.has(this.rootOf.get(mesh)!.name)) this.ready.push(mesh);
      else this.activated.add(mesh);
    }
  }

  /**
   * Shows warmed meshes once nothing of the same thing is still to be warmed. Those that can be seen do not wait for parts their owner hides.
   * Those out of sight wait for every part, because their owner may show all of them at any time.
   */
  private reveal(): void {
    if (this.ready.length === 0) return;
    const waiting = new Set<Object3D>(), unfinished = new Set<Object3D>();
    if (this.now) waiting.add(this.rootOf.get(this.now.mesh)!);
    for (const m of this.queue) (isShown(m) ? waiting : unfinished).add(this.rootOf.get(m)!);
    for (let i = this.ready.length - 1; i >= 0; i--) {
      const mesh = this.ready[i]!, root = this.rootOf.get(mesh)!;
      if (waiting.has(root) || (unfinished.has(root) && !isShown(mesh))) continue;
      this.activated.add(mesh);
      this.ready.splice(i, 1);
    }
  }

  private hide(mesh: Object3D): void {
    if (!mesh.visible) return;
    this.undo.push([mesh, 'visible', true]);
    mesh.visible = false;
  }

  /** Lets three.js come across a mesh its owner keeps hidden. Shaders holds it back while it rehearses, and all else in its group stays hidden. */
  private uncover(mesh: Object3D): void {
    let top: Object3D | null = null;
    for (let o: Object3D | null = mesh; o; o = o.parent) {
      if (o.visible) continue;
      this.undo.push([o, 'visible', false]);
      o.visible = true;
      top = o;
    }
    if (top && top !== mesh) top.traverse((o) => { if (o !== mesh && (o as { isMesh?: boolean }).isMesh) this.hide(o); });
  }

  /** Call right before rendering a frame; restores temporary visibility/culling changes in after(). */
  before(scene: Pick<Scene, 'children'>, opts: DetailWarmupBudget): void {
    this.frame++;
    this.scan(scene);
    DetailWarmup.prune(this.queue);
    DetailWarmup.prune(this.ready);

    if (this.now) {
      const { mesh, play, since } = this.now;
      if (mesh.parent === null) this.finish('gone');
      // Behind the curtain it is not drawn, so its shaders are not asked for. It begins again once the picture is back.
      else if (opts.hidden) this.finish('first');
      // Owner hid or emptied this mesh mid-rehearsal; defer until it becomes active again.
      else if (!this.now.unseen && !isShown(mesh)) this.finish('last');
      else if (play.ready() || this.frame - since >= DETAIL_WARMUP_MAX_FRAMES) this.finish('warm');
    }

    if (!opts.hidden) {
      const limit = opts.budgetMs ?? DETAIL_WARMUP_BUDGET_MS, late = opts.spentMs !== undefined && opts.spentMs >= limit;
      this.over = late && opts.busy !== true ? this.over + 1 : 0;
      if (!this.now && opts.busy !== true && (!late || this.over > DETAIL_WARMUP_PATIENCE)) {
        // Strictly 1 mesh per idle frame, and what can be seen goes first.
        let pick = this.queue.findIndex(isShown);
        const unseen = pick < 0;
        this.quiet = unseen ? this.quiet + 1 : 0;
        if (unseen && this.queue.length > 0 && this.quiet > DETAIL_WARMUP_QUIET) pick = 0;
        if (pick >= 0) {
          const [mesh] = this.queue.splice(pick, 1);
          this.now = { mesh: mesh!, play: this.rehearse([mesh!]), since: this.frame, unseen };
          this.over = 0;
        }
      }
      if (this.now?.unseen) this.uncover(this.now.mesh);
      if (this.now && this.now.mesh.frustumCulled) {
        this.undo.push([this.now.mesh, 'frustumCulled', true]);
        this.now.mesh.frustumCulled = false;
      }
      this.reveal();
    }

    // Everything that is not activated stays hidden during render until its turn.
    for (const m of this.queue) this.hide(m);
    for (const m of this.ready) this.hide(m);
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
