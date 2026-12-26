/**
 * Progressive post-title activation and shader warming for origin-rooted detail layers: the architectural details of
 * Wave 4, the plants, night lights, weather, buses, room life and small monuments of Waves 6 to 8, the road paint, roofs,
 * festival garlands, steam and leaves, and signs of Waves 9 and 10, the shop signs, birds and fireflies, bulletin boards,
 * waterfalls and tyre smoke of Waves 11 and 12, the study terraces, night food stalls, speed cameras and parked cars of
 * Waves 12 to 14, and the alley and subway furniture, viewpoints, clocks, quiz markers, shuttle stops, club fair, bus shelters,
 * cafe patios and bike stations of Waves 14 to 16. A name whose module is not in the game costs nothing.
 *
 * Behind the initial loading curtain (`hidden === true`) these non-core meshes stay hidden, so cold startup only compiles
 * the starting view and LG-POSCO. Once the title is open they are warmed strictly one mesh at a time. A new one begins in a
 * frame that has time left, or after a few frames without any. Clones of a warm mesh need no turn of their own.
 */
import type { BufferGeometry, Material, Mesh, Object3D, Scene } from 'three/webgpu';
import { FIRST_DRAWS_MS } from './compile.ts';
import type { Rehearsal } from './compile.ts';

/** Idle frame budget in ms for progressive detail mesh warming (3.5 ms, the same as for all first draws). */
export const DETAIL_WARMUP_BUDGET_MS = FIRST_DRAWS_MS;
/** Maximum frames a single detail mesh may remain in rehearsal before activating anyway. */
export const DETAIL_WARMUP_MAX_FRAMES = 180;
/**
 * Frames over budget in a row after which one mesh begins all the same. On a computer that needs more than the budget for
 * every frame the details would otherwise never appear. What the mesh costs is still limited by Shaders.budget.
 * A rehearsal takes at least WARM_FRAMES, so with a shorter pause than that a hundred meshes are ready within some 700 frames.
 */
export const DETAIL_WARMUP_PATIENCE = 5;
/**
 * Idle frames without a visible detail left to warm after which the ones their owners keep hidden are got ready as well: rooms nobody has
 * entered, night lights by day, puddles on a dry day. They are not seen meanwhile.
 */
export const DETAIL_WARMUP_QUIET = 6;
/** Frames between two full searches. In between only groups that were given something new are searched, in that very frame. */
const RESCAN_FRAMES = 30;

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
  ['campus_autumn_carpet', always],
  ['night_campus', always],
  ['ku_night_facade_uplights', always],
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
  ['campus_poster_pillars', always],
  ['water_craft', always],
  // Hidden and empty until the first skid, so it is got ready in quiet frames.
  ['drift_fx', always],
  ['campus_terraces', always],
  ['anam_food_stalls', always],
  ['anam_speed_traps', always],
  ['anam_parked_fleet', always],
  ['anam_alley_craft', always],
  ['campus_viewpoints', always],
  ['campus_clocks', always],
  ['campus_quiz', always],
  ['campus_shuttle_travel', always],
  // The name that the marks of the shuttle stops and running courses have in the scene.
  ['campus_shuttle_travel.rings', always],
  ['campus_running_club.rings', always],
  ['anam_delivery_express', always],
  ['anam_taxi_dispatch', always],
  ['campus_hidden_tigers', always],
  ['campus_lost_and_found', always],
  ['campus_art_sculptures', always],
  ['ku_campus_pavilions', always],
  ['anam_subway_craft', always],
  ['campus_club_fair', always],
  ['campus_cat_shelters', always],
  ['campus_photo_frames', always],
  ['ku_college_monoliths', always],
  ['ku_campus_wayfinding', always],
  ['ku_ceremonial_flags', always],
  ['anam_bus_shelters', always],
  ['anam_cafe_patios', always],
  ['campus_bike_stations', always],
  ['ku_signature_props', always],
  ['anam_v4_props_b2', always],
  ['ku_plaza_props_b4', always],
  ['ku_campus_props_b5', always],
  ['ku_campus_props_b8', always],
  ['ku_campus_props_b9', always],
  ['ku_hero_props', always],
  ['ku_campus_props_b7', always],
  ['ku_campus_props_b6', always],
  ['ku_campus_props_b11', always],
  ['ku_campus_props_b10', always],
  ['ku_campus_props_b14', always],
  ['campus_history_walk', always],
  ['campus_busking', always],
  ['campus_sports_craft', always],
  ['anam_smart_crosswalks', always],
  ['anam_drift_zones', always],
  ['anam_stunt_jumps', always],
  ['anam_street_circuits', always],
  ['anam_night_lanterns', always],
  ['anam_alley_string_lights', always],
  ['anam_street_banners', always],
  ['anam_street_murals', always],
  ['anam_rooftop_signs', always],
]);

/**
 * Groups whose meshes make up one thing: the lamps of a bus must not drive about before its body is there, neither signal lamps nor
 * festival pennants may hang in the air without their posts, nor posters without their board, and no water falls without its stone wall.
 * Terraces come with parasols and tables, food stalls with their awnings, and speed cameras with gate and arch. Parked cars stand on their own.
 * Clocks come with dials and hands, viewpoints with sign and compass, and shelters, patios, fair booths, bike racks and subway furniture as a whole.
 */
const REVEALED_TOGETHER: ReadonlySet<string> = new Set([
  'campus_transit', 'ku_campus_props_b11', 'ku_campus_props_b10', 'ku_campus_props_b14', 'road_craft', 'campus_photo_frames', 'ku_night_facade_uplights', 'ku_college_monoliths', 'ku_campus_wayfinding', 'ku_ceremonial_flags', 'campus_festival', 'campus_boards', 'campus_poster_pillars', 'water_craft', 'campus_terraces', 'anam_food_stalls', 'anam_speed_traps',
  'campus_viewpoints', 'campus_clocks', 'anam_subway_craft', 'campus_club_fair', 'campus_cat_shelters', 'anam_bus_shelters', 'anam_cafe_patios', 'campus_bike_stations', 'campus_history_walk', 'campus_busking', 'campus_hidden_tigers', 'campus_lost_and_found', 'campus_art_sculptures', 'ku_campus_pavilions', 'campus_sports_craft', 'anam_smart_crosswalks', 'anam_drift_zones', 'anam_stunt_jumps', 'anam_street_circuits', 'anam_night_lanterns', 'anam_alley_string_lights', 'anam_street_banners', 'anam_rooftop_signs',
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

const isOriginDetailRoot = (o: Object3D): boolean => isDeferredDetailRoot(o) && o.position.lengthSq() === 0;

/** Collects all origin-rooted detail meshes that wait behind the initial loading curtain. */
export function collectDeferredDetailMeshes(scene: Pick<Scene, 'children'>): Object3D[] {
  const out: Object3D[] = [];
  for (const root of scene.children) {
    if (isOriginDetailRoot(root)) root.traverse((o) => { if (isDeferredDetailMesh(root, o)) out.push(o); });
  }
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

/** What a mesh is drawn with. An array of materials is kept as a copy, because its owner may change it. */
interface Look { material: Material | readonly Material[]; traits: number }

/** What three.js looks at besides geometry and material when it chooses the shaders of a mesh and the passes that need one. */
const traitsOf = (mesh: Mesh): number => {
  const m = mesh as { isInstancedMesh?: boolean; instanceColor?: object | null; isSkinnedMesh?: boolean };
  return (mesh.receiveShadow ? 1 : 0) | (mesh.castShadow ? 2 : 0) | (m.isInstancedMesh ? 4 : 0) | (m.instanceColor ? 8 : 0) | (m.isSkinnedMesh ? 16 : 0);
};

const isSameMaterial = (a: Look['material'], b: Look['material']): boolean => {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** A deferred group in the scene. */
interface Place {
  readonly root: Object3D;
  readonly together: boolean;
  /** Everything below the root that may be given children, with the number and the last of its children when it was searched. */
  readonly watched: Object3D[];
  readonly sizes: number[];
  readonly lasts: (Object3D | undefined)[];
  /** The last frame in which a visible mesh, and one its owner hides, was still to be warmed. */
  waiting: number;
  unfinished: number;
}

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
  private readonly placeOf = new WeakMap<Object3D, Place>();
  private readonly placeOfRoot = new WeakMap<Object3D, Place>();
  /** The deferred groups in the order of the scene. */
  private readonly places: Place[] = [];
  private sceneSize = -1;
  private sceneLast: Object3D | undefined = undefined;
  private scanned = 0;
  private readonly activated = new WeakSet<Object3D>();
  /** What has been warmed so far. */
  private readonly warm = new WeakMap<BufferGeometry, Look[]>();
  /** Something is warm or waits since the queue was last searched for clones. */
  private clonesDue = false;
  private readonly queue: Object3D[] = [];
  /** Warmed meshes that stay hidden until the rest of their thing is warm as well. */
  private readonly ready: Object3D[] = [];
  private now: { mesh: Object3D; play: Rehearsal; since: number; /** kept hidden by its owner */ unseen: boolean } | null = null;
  /** Three lists side by side that keep their length, so that a frame allocates nothing. */
  private readonly undoObj: (Object3D | null)[] = [];
  private readonly undoProp: ('visible' | 'frustumCulled')[] = [];
  private readonly undoVal: boolean[] = [];
  private undoCount = 0;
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

  /**
   * Runs in every frame: a model that has just been loaded would be seen for a moment and then disappear again. three.js puts new children at the
   * end, so number and last child tell whether something came. Names and places that change later are noticed by the full search.
   */
  private scan(scene: Pick<Scene, 'children'>): void {
    const { children } = scene, last = children[children.length - 1];
    if (children.length === this.sceneSize && last === this.sceneLast && this.frame - this.scanned < RESCAN_FRAMES) {
      for (const place of this.places) if (DetailWarmup.hasChanged(place)) this.search(place);
      return;
    }
    this.sceneSize = children.length;
    this.sceneLast = last;
    this.scanned = this.frame;
    this.places.length = 0;
    for (const root of children) {
      if (!isOriginDetailRoot(root)) continue;
      let place = this.placeOfRoot.get(root);
      if (!place) {
        place = { root, together: REVEALED_TOGETHER.has(root.name), watched: [], sizes: [], lasts: [], waiting: 0, unfinished: 0 };
        this.placeOfRoot.set(root, place);
      }
      this.places.push(place);
      this.search(place);
    }
  }

  private static hasChanged({ watched, sizes, lasts }: Place): boolean {
    for (let i = 0; i < watched.length; i++) {
      const { children } = watched[i]!;
      if (children.length !== sizes[i] || children[children.length - 1] !== lasts[i]) return true;
    }
    return false;
  }

  private search(place: Place): void {
    const { root, watched, sizes, lasts } = place;
    let n = 0;
    root.traverse((o) => {
      // Meshes without children are most of a group and are hardly ever given any.
      if (o.children.length > 0 || !(o as { isMesh?: boolean }).isMesh) {
        watched[n] = o;
        sizes[n] = o.children.length;
        lasts[n++] = o.children[o.children.length - 1];
      }
      if (!isDeferredDetailMesh(root, o) || this.placeOf.has(o)) return;
      this.placeOf.set(o, place);
      this.queue.push(o);
      this.clonesDue = true;
    });
    watched.length = sizes.length = lasts.length = n;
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
      this.remember(mesh as Mesh);
      this.settle(mesh);
    }
  }

  /** A warm mesh is shown at once, or together with the rest of its thing. */
  private settle(mesh: Object3D): void {
    if (this.placeOf.get(mesh)!.together) this.ready.push(mesh);
    else this.activated.add(mesh);
  }

  private remember(mesh: Mesh): void {
    if (this.isWarm(mesh)) return;
    const { geometry, material } = mesh, look: Look = { material: Array.isArray(material) ? [...material] : material, traits: traitsOf(mesh) }, looks = this.warm.get(geometry);
    if (looks) looks.push(look);
    else this.warm.set(geometry, [look]);
    this.clonesDue = true;
  }

  /** Whether a mesh with the same geometry, material and shaders has been warmed. */
  private isWarm(mesh: Mesh): boolean {
    const looks = this.warm.get(mesh.geometry);
    if (!looks) return false;
    for (const l of looks) if (l.traits === traitsOf(mesh) && isSameMaterial(l.material, mesh.material)) return true;
    return false;
  }

  /** Takes the clones of warm meshes out of the queue. There is nothing left to compile for them, and Shaders paces their first draws. */
  private settleClones(): void {
    if (!this.clonesDue) return;
    this.clonesDue = false;
    let kept = 0;
    for (const mesh of this.queue) {
      if (this.isWarm(mesh as Mesh)) this.settle(mesh);
      else this.queue[kept++] = mesh;
    }
    this.queue.length = kept;
  }

  /**
   * Shows warmed meshes once nothing of the same thing is still to be warmed. Those that can be seen do not wait for parts their owner hides.
   * Those out of sight wait for every part, because their owner may show all of them at any time.
   */
  private reveal(): void {
    if (this.ready.length === 0) return;
    if (this.now) this.placeOf.get(this.now.mesh)!.waiting = this.frame;
    for (const m of this.queue) {
      const place = this.placeOf.get(m)!;
      if (isShown(m)) place.waiting = this.frame;
      else place.unfinished = this.frame;
    }
    for (let i = this.ready.length - 1; i >= 0; i--) {
      const mesh = this.ready[i]!, place = this.placeOf.get(mesh)!;
      if (place.waiting === this.frame || (place.unfinished === this.frame && !isShown(mesh))) continue;
      this.activated.add(mesh);
      this.ready.splice(i, 1);
    }
  }

  /** Sets a flag until after(). */
  private put(o: Object3D, prop: 'visible' | 'frustumCulled', value: boolean): void {
    const i = this.undoCount++;
    this.undoObj[i] = o;
    this.undoProp[i] = prop;
    this.undoVal[i] = o[prop];
    o[prop] = value;
  }

  private hide(mesh: Object3D): void {
    if (mesh.visible) this.put(mesh, 'visible', false);
  }

  private hideOthers(o: Object3D, mesh: Object3D): void {
    if (o !== mesh && (o as { isMesh?: boolean }).isMesh) this.hide(o);
    for (const c of o.children) this.hideOthers(c, mesh);
  }

  /** Lets three.js come across a mesh its owner keeps hidden. Shaders holds it back while it rehearses, and all else in its group stays hidden. */
  private uncover(mesh: Object3D): void {
    let top: Object3D | null = null;
    for (let o: Object3D | null = mesh; o; o = o.parent) {
      if (o.visible) continue;
      this.put(o, 'visible', true);
      top = o;
    }
    if (top && top !== mesh) this.hideOthers(top, mesh);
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
      this.settleClones();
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
      if (this.now?.mesh.frustumCulled) this.put(this.now.mesh, 'frustumCulled', false);
      this.reveal();
    }

    // Everything that is not activated stays hidden during render until its turn.
    for (const m of this.queue) this.hide(m);
    for (const m of this.ready) this.hide(m);
  }

  /** Call in finally right after pipeline.render() so owners always see their own visibility/culling state. */
  after(): void {
    for (let i = this.undoCount - 1; i >= 0; i--) {
      this.undoObj[i]![this.undoProp[i]!] = this.undoVal[i]!;
      this.undoObj[i] = null;
    }
    this.undoCount = 0;
  }
}
