import { Mesh } from 'three/webgpu';
import type { BufferGeometry, Material, Object3D, WebGPURenderer } from 'three/webgpu';

type Stage = 'setup' | 'analyze' | 'generate';
interface Source { flowNodes: Record<string, { build(b: Source): void }[]>; context: { position?: { isNode?: boolean } | null }; objectSpecific: boolean; prebuild(): void; setBuildStage(s: Stage | null): void; setShaderStage(s: string | null): void; flowNodeFromShaderStage(s: string, n: object): void; flowNode(n: object): void; buildCode(): void; buildUpdateNodes(): void }
/** The source of a shader. three.js forgets it as soon as nothing uses it any more. */
interface Written { usedTimes: number }
/** What the graphics card was given for a shader. three.js throws it away as soon as nothing uses it any more. */
interface Counted { usedTimes: number }
interface Made extends Counted { vertexProgram?: Counted; fragmentProgram?: Counted }
/** The part of three.js that writes the source of a shader. */
interface Writer { nodeBuilderCache: Map<unknown, Written>; getForRenderCacheKey(o: Drawn): unknown; get(o: Drawn): { nodeBuilderState?: object }; _createNodeBuilder(o: Drawn, m: unknown): Source; _createNodeBuilderState(b: Source): { usedTimes: number } }
/** NodeBuilder.build() of three.js in steps. One shader of a street takes about ten milliseconds, and most of it is the setup and the writing of the fragment part. */
export function* write(b: Source): Generator<void> {
  b.prebuild(); yield;
  for (const stage of ['setup', 'analyze', 'generate'] as const) {
    b.setBuildStage(stage); if (b.context.position?.isNode) b.flowNodeFromShaderStage('vertex', b.context.position);
    /* the fragment part comes first: it decides what the vertex part has to hand over */ for (const part of ['fragment', 'vertex', 'compute']) /* the setup may add to these lists while they are gone through */ for (const n of b.flowNodes[part]!) { b.setShaderStage(part); if (stage === 'generate') b.flowNode(n); else n.build(b); yield; }
  }
  b.setBuildStage(null); b.setShaderStage(null); b.buildCode(); b.buildUpdateNodes();
}
export interface Drawn { object: Object3D; geometry: BufferGeometry; pipeline: object; material?: unknown; /** what three.js wrote for it, null before it was first drawn */ _nodeBuilderState?: object | null; getAttributes?(): unknown[]; getBindings?(): unknown[] }
/** The parts inside the renderer of three.js that this file changes. */
export interface Inside { /** what is being drawn, while a shadow map puts its own material over it */ _currentSourceMaterial?: Material | null; /** missing in the tests that are about something else */ _nodes?: { needsRefresh(o: Drawn): number; updateBefore(o: Drawn): void } & Partial<Writer>; _geometries?: { updateForRender(o: Drawn): void }; backend: { device?: GPUDevice; get(o: object): { pipeline?: unknown; error?: boolean }; createRenderPipeline(o: Drawn, promises: Promise<void>[] | null): void }; _pipelines: { isReady(o: Drawn): boolean; updateForRender?(o: Drawn): void; _releasePipeline?(p: Made): void; _releaseProgram?(p: Counted): void } }
/** Frames a stand-in is drawn before its shaders are looked at: the furthest shadow map is drawn every fourth frame. */
export const WARM_FRAMES = 6;
/**
 * Milliseconds of one frame that go into things drawn for the first time. three.js writes the source of their shaders, uploads their pictures
 * and their corners at that moment. A landmark needs a hundred such steps, half a second when they all fall into one frame.
 */
export const FIRST_DRAWS_MS = 3.5;
/** The same while nobody sees the picture. The page still has to answer, so this has an end as well: without one a single frame took 1.6 s. */
export const HIDDEN_DRAWS_MS = 16;
/** The same behind the loading screen, where nobody plays yet: only the pictures and the bar there have to move. */
export const LOADING_DRAWS_MS = 50;
/** Frames drawn behind the loading screen before the first wait for the driver, see startUp(). */
export const START_ROUNDS = 3;
/**
 * Asks for the shaders of the starting view and waits for the driver once. Each frame hands over only so many shaders, and waiting after every
 * frame let the driver run dry in between. Here the frames follow one another, with a break for the page, and all of their shaders are awaited together.
 */
export async function startUp(shaders: Pick<Shaders, 'requested' | 'waiting' | 'settled'>, draw: () => void, pause: () => Promise<void> = () => new Promise((next) => { setTimeout(next, 0); }), rounds = START_ROUNDS): Promise<number> {
  let drawn = 0;
  while (drawn < rounds) { const before = shaders.requested; draw(); drawn++; if (drawn >= 2 && shaders.requested === before && shaders.waiting === 0) break; if (drawn < rounds) await pause(); }
  await shaders.settled(); return drawn;
}
/** Time in ms without a single answer from the driver after which nobody waits for it any longer. A first start may take minutes, but shaders go on arriving meanwhile. */
export const SILENT = 30_000;
/** Frames after which something counts as ready although the driver never answered for it, about a minute. What is still missing is then compiled on the spot. */
export const GIVEN_UP = 3600;
/** Whether something ends within so many ms. */
const within = (end: Promise<unknown>, ms: number): Promise<boolean> => new Promise((done) => { const t = setTimeout(() => { done(false); }, ms); void end.then(() => { clearTimeout(t); done(true); }); });
/** Frames without a sight of the thing after which its half-written shader is dropped. The furthest shadow map is drawn every fourth frame. */
const PATIENT = 8;
/** Shaders compiled on the spot in one frame at most. The rest of what is missing waits for the next frame, so the picture cannot stand still for long. */
export const HURRIED_AT_ONCE = 4;
/**
 * Shaders the graphics driver works on at the same time. With all of them at once the driver of a Mac is so busy that the small jobs a browser
 * needs for every picture wait behind them, and the page stands still for more than a second.
 */
export const AT_ONCE = 12;
/** A copy of a description that three.js uses again for the next shader. Objects of the graphics card stay the same. */
const copy = (v: unknown): unknown => Array.isArray(v) ? v.map(copy) : v !== null && typeof v === 'object' && Object.prototype.toString.call(v) === '[object Object]' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v;
/** Lets a device take on only so many shaders at a time, in the order they were asked for. first: whether the one being asked for goes before all that are not. */
export function queue(device: Pick<GPUDevice, 'createRenderPipelineAsync'>, most: number, first: () => boolean = () => false): void {
  const start = device.createRenderPipelineAsync.bind(device), ahead: (() => void)[] = [], line: (() => void)[] = []; let busy = 0; const next = (): void => { while (busy < most && ahead.length + line.length) { busy++; (ahead.shift() ?? line.shift()!)(); } };
  device.createRenderPipelineAsync = (d) => { const own = copy(d) as GPURenderPipelineDescriptor; const to = first() ? ahead : line; return new Promise((done, failed) => { to.push(() => { start(own).then(done, failed).finally(() => { busy--; next(); }); }); next(); }); };
}
interface Stand { from: number; needs: Set<object>; done: (ok: boolean) => void }
/**
 * Something that was put off has no shader yet. When its street is unloaded, three.js asks it for its corners and bindings to clear them away,
 * and would write the shader at that moment, outside of the pass it belongs to: with one picture to draw into instead of three. The next thing
 * of the same kind would find that wrong shader in the cache. Until it is written there is nothing to clear away.
 */
const nothing = (): unknown[] => [];
const bare = (o: Drawn): void => { o.getAttributes = nothing; o.getBindings = nothing; }, whole = (o: Drawn): void => { delete o.getAttributes; delete o.getBindings; };
/** Things that are got ready without being drawn. */
/**
 * New shaders that are handed to the graphics process in one frame. It reads each of them through before it goes on, and the picture waits meanwhile:
 * 18 at once, when a building came back whose source was still there, held it up for a tenth of a second. The time spent here does not tell.
 */
export const NEW_AT_ONCE = 2;
/** The same while nobody sees the picture. */
export const HIDDEN_AT_ONCE = 6;
/** The same behind the loading screen. */
export const LOADING_AT_ONCE = 24;
/** The shaders of a renderer, for code that streams its own things in. Tests have none. */
export const shadersOf = (renderer: object): Shaders | null => known.get(renderer) ?? null;
const known = new WeakMap<object, Shaders>();
export interface Rehearsal { /** true once nothing of them is missing any more */ ready(): boolean; end(): void }
/**
 * three.js compiles a shader at the moment something is first drawn with it, and the picture stands still until the graphics driver is done:
 * 18 s for the first start on a Mac. Here the driver compiles beside the running game. three.js leaves out what is not ready yet.
 */
export class Shaders {
  private readonly open = new Set<Promise<void>>(); private readonly inside: Inside; private readonly stands = new Map<Object3D, Stand>(); private readonly since = new WeakMap<object, number>(); private readonly held = new Map<Object3D, { from: number; needs: Set<object>; first: boolean; /** rehearsals it takes part in */ users: number }>(); /** shaders the driver has answered for */ private answers = 0; /** something that goes first was put off, in this frame and in the one before */ private hungry = false; /** the shader being asked for belongs to something that goes first */ private leads = false; private starved = false; private late = 0; private readonly aside = new WeakSet<object>(); private readonly kept = new WeakMap<Material, { sources: Map<unknown, Written>; made: Set<Made> }>(); /** new shaders in this frame */ private fresh = 0; private frames = 0; private now = 0; private spent = 0; private job: { o: Drawn; b: Source; steps: Generator<void>; at: number } | null = null;
  /** what one frame may spend on first draws, see FIRST_DRAWS_MS */ budget = Infinity; /** new shaders in one frame at most, see NEW_AT_ONCE */ atOnce = NEW_AT_ONCE; /** first draws that were put off in the last frame */ waiting = 0; /** first draws that were put off to a later frame so far */ putOff = 0; /** longest time in ms that first draws took in one frame since the budget was set */ longest = 0;
  /** shaders asked for since the start */ requested = 0; /** what was compiled while the picture waited, and how many frames before it had been asked for */ readonly hurried: string[] = [];
  /** needed: things that must not be missing for a moment. They are compiled on the spot if they are to be seen before they are ready. */
  constructor(renderer: WebGPURenderer | Inside, needed: (o: Object3D, geometry: BufferGeometry, /** frames since its shader was asked for */ waited: number) => boolean) {
    const inside = this.inside = renderer as unknown as Inside, b = inside.backend, create = b.createRenderPipeline.bind(b), p = inside._pipelines, isReady = p.isReady.bind(p); known.set(renderer, this); if (b.device) queue(b.device, AT_ONCE, () => this.leads);
    b.createRenderPipeline = (o, promises) => {
      this.requested++; if (promises) { create(o, promises); return; }
      const mine: Promise<void>[] = []; this.since.set(o.pipeline, this.frames); this.leads = this.held.get(o.object)?.first === true; create(o, mine); this.leads = false; for (const wait of mine) { const end = (): void => { this.answers++; this.open.delete(wait); }; this.open.add(wait); wait.then(end, end); }
    };
    this.share(inside);
    // three.js asks this for every single draw.
    p.isReady = (o) => {
      // Shaders are shared: what a stand-in needs may have been asked for by something else before, so it is noted here and not where it is created.
      if (this.aside.has(o)) return false;
      const held = this.held.size ? this.held.get(o.object) : undefined; if (held) { held.needs.add(o.pipeline); return false; }
      const stand = this.stands.get(o.object); if (stand) { stand.needs.add(o.pipeline); return isReady(o); }
      if (isReady(o)) return true; const waited = this.frames - (this.since.get(o.pipeline) ?? this.frames); if (this.now >= HURRIED_AT_ONCE || b.get(o.pipeline).error === true || !needed(o.object, o.geometry, waited)) return false;
      this.now++; this.hurried.push(o.object.name + ' ' + waited); create(o, null); return isReady(o);
    };
  }
  /** Spreads what is drawn for the first time over the frames. What does not fit is left out of this frame, like everything whose shader is still being compiled. */
  private share(inside: Inside): void {
    const n = inside._nodes, g = inside._geometries, p = inside._pipelines, last = p.updateForRender?.bind(p); if (!n || !g || !last) return; const refresh = n.needsRefresh.bind(n), before = n.updateBefore.bind(n), first = g.updateForRender.bind(g); let fresh: Drawn | null = null, since = 0;
    n.needsRefresh = (o) => {
      if (o._nodeBuilderState !== null || (o.object as { isQuadMesh?: boolean }).isQuadMesh) return refresh(o);
      const first = this.held.get(o.object)?.first === true;
      if (this.spent >= this.budget || this.budget !== Infinity && (this.fresh >= this.atOnce || this.starved && !first)) { this.aside.add(o); bare(o); this.putOff++; this.late++; if (first) this.hungry = true; const wait = this.stands.get(o.object) ?? this.held.get(o.object); if (wait) wait.from = this.frames; return 0; }
      if (this.aside.delete(o)) whole(o); fresh = o; since = performance.now(); const kind = refresh(o); this.keep(o, n); this.spent += performance.now() - since; return kind;
    };
    // This may draw a whole other picture, which has first draws of its own.
    n.updateBefore = (o) => { const mine = fresh; before(o); fresh = mine; };
    g.updateForRender = (o) => { if (o === fresh) since = performance.now(); first(o); };
    p.updateForRender = (o) => { if (this.aside.has(o)) return; const asked = this.requested; last(o); if (this.requested > asked) this.fresh++; if (o === fresh) { this.hold(o); this.spent += performance.now() - since; fresh = null; } };
  }
  /**
   * A street that goes takes the last user of many shaders with it, and the next street with the same walls had to have them written again, ten
   * milliseconds each, and compiled again. Source and compiled form stay until their material goes.
   */
  private of(o: Drawn): { sources: Map<unknown, Written>; made: Set<Made> } | null {
    const m = this.inside._currentSourceMaterial ?? (o.material as Material | undefined); if (!m?.isMaterial) return null; const old = this.kept.get(m); if (old) return old;
    const l = { sources: new Map<unknown, Written>(), made: new Set<Made>() }, cache = this.inside._nodes?.nodeBuilderCache, p = this.inside._pipelines; this.kept.set(m, l);
    const gone = (): void => {
      m.removeEventListener('dispose', gone); this.kept.delete(m); for (const [k, w] of l.sources) if (--w.usedTimes === 0 && cache?.get(k) === w) cache.delete(k);
      for (const q of l.made) { if (--q.usedTimes === 0) p._releasePipeline?.(q); for (const g of [q.vertexProgram, q.fragmentProgram]) if (g && --g.usedTimes === 0) p._releaseProgram?.(g); }
    }; m.addEventListener('dispose', gone); return l;
  }
  private keep(o: Drawn, n: Partial<Writer>): void {
    const cache = n.nodeBuilderCache; if (!cache || !n.get || !n.getForRenderCacheKey) return; const state = n.get(o).nodeBuilderState as Written | undefined, key = n.getForRenderCacheKey(o);
    /* some belong to one thing only and are never shared */ if (!state || cache.get(key) !== state) return; const l = this.of(o)?.sources; if (!l || l.get(key) === state) return; l.set(key, state); state.usedTimes++;
  }
  private hold(o: Drawn): void {
    const q = o.pipeline as Made | undefined, l = q?.vertexProgram && q.fragmentProgram && this.inside._pipelines._releasePipeline ? this.of(o) : null; if (!q || !l || l.made.has(q)) return; l.made.add(q); q.usedTimes++; q.vertexProgram!.usedTimes++; q.fragmentProgram!.usedTimes++;
  }
  /**
   * Whether the source of the shader is there. Otherwise goes on writing it for as long as this frame allows. What three.js looks at meanwhile,
   * such as the pictures drawn into, belongs to the pass, so the work goes on only when the same thing comes up in the same pass again. One
   * shader is written at a time, because parts of them are shared.
   */
  private written(o: Drawn, n: Partial<Writer>): boolean {
    if (this.budget === Infinity || !n.nodeBuilderCache || !n.get || n.nodeBuilderCache.has(n.getForRenderCacheKey!(o))) return true;
    if (this.job && this.job.o !== o) { if (this.frames - this.job.at <= PATIENT) return false; this.job = null; }
    if (!this.job) { const b = n._createNodeBuilder!(o, o.material); this.job = { o, b, steps: write(b), at: 0 }; } const { b, steps } = this.job; this.job.at = this.frames;
    try {
      while (this.spent < this.budget) {
        const t = performance.now(), { done } = steps.next(); this.spent += performance.now() - t; if (!done) continue;
        const state = n._createNodeBuilderState!(b); if (!b.objectSpecific) n.nodeBuilderCache.set(n.getForRenderCacheKey!(o), state); else { state.usedTimes++; n.get(o).nodeBuilderState = state; } this.job = null; return true;
      }
    } catch { /* three.js tries again in one go, reports what is wrong and draws something plain */ this.job = null; return true; }
    return false;
  }
  /** Gets meshes ready in every pass without drawing them. Call end() when they may be seen. first: everything else waits while these need the time of a frame. */
  rehearse(meshes: readonly Object3D[], first = false): Rehearsal {
    for (const m of meshes) { const h = this.held.get(m); if (h) { h.users++; h.from = this.frames; h.first ||= first; } else this.held.set(m, { from: this.frames, needs: new Set(), first, users: 1 }); } let over = false;
    return {
      ready: () => over || meshes.every((m) => { const h = this.held.get(m); if (!h) return true; const waited = this.frames - h.from; if (waited < WARM_FRAMES) return false; if (waited > GIVEN_UP) return true; for (const p of h.needs) { const d = this.inside.backend.get(p); if (!d.pipeline && d.error !== true) return false; } return true; }),
      end: () => { if (over) return; over = true; for (const m of meshes) { const h = this.held.get(m); if (h && --h.users === 0) this.held.delete(m); } },
    };
  }
  /** shaders being compiled */ get pending(): number { return this.open.size; }
  /** Resolves when everything asked for up to now is compiled, or when the driver has fallen silent. What it still owes then no longer counts as pending. */
  async settled(): Promise<void> {
    const mine = [...this.open]; if (!mine.length) return; const all = Promise.allSettled(mine);
    for (let before = -1; before !== this.answers;) { before = this.answers; if (await within(all, SILENT)) return; } for (const p of mine) this.open.delete(p);
  }
  /** Call after each drawn frame. */
  drawn(): void {
    this.frames++; this.now = 0; this.fresh = 0; this.starved = this.hungry; this.hungry = false; this.waiting = this.late; this.late = 0; this.longest = Math.max(this.longest, this.spent); this.spent = 0;
    for (const [mesh, s] of this.stands) {
      const waited = this.frames - s.from; if (waited < WARM_FRAMES) continue; let failed = waited > GIVEN_UP, missing = false; for (const p of s.needs) { const d = this.inside.backend.get(p); if (d.error === true) failed = true; else if (!d.pipeline) missing = true; }
      // Nothing noted: it was never drawn, for instance because its street has been unloaded meanwhile.
      if (missing && !failed) continue; this.stands.delete(mesh); mesh.removeFromParent(); s.done(s.needs.size > 0 && !failed);
    }
  }
  /** Compiles what a mesh will need with another material, in every pass, before it wears it. False when that failed or could not be tried. */
  warm(mesh: Mesh, material: Material): Promise<boolean> {
    if (!mesh.parent) return Promise.resolve(false); const stand = new Mesh(mesh.geometry, material); (stand as unknown as { count: number }).count = 0; stand.name = 'warm ' + mesh.name; stand.frustumCulled = false; stand.matrixAutoUpdate = false; stand.matrix.copy(mesh.matrix); stand.castShadow = mesh.castShadow; stand.receiveShadow = mesh.receiveShadow; stand.renderOrder = mesh.renderOrder; stand.userData = mesh.userData;
    mesh.parent.add(stand); return new Promise((done) => { this.stands.set(stand, { from: this.frames, needs: new Set(), done }); });
  }
}
