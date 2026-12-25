import { Box3, BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, Sphere, SRGBColorSpace, Texture, Vector3 } from 'three/webgpu';
import type { Material, Scene, WebGPURenderer } from 'three/webgpu';
import type { FrameCtx, GameModule, ModuleFactory } from '../contracts/loop.ts';
import { CHUNK } from '../contracts/world.ts';
import type { ChunkKey } from '../contracts/world.ts';
import type { World } from '../world/world.ts';
import { cityData } from './core/data.ts';
import type { Lamp, PartData } from './core/geo.ts';
import { merge } from './core/merge.ts';
import type { MergedGeo, MeshPart } from './core/merge.ts';
import { Packed, PackedPlaces, sightOf } from './core/packed.ts';
import type { Sight } from './core/packed.ts';
import type { ChunkResult, Layer } from './chunk.ts';
import { CityMaterials, CLEARED, COVER_FAR } from './materials.ts';
import { buildCover } from './props/foliage.ts';
import type { CoverKind } from './props/foliage.ts';
import { Instances, ShadowMesh } from './props/instances.ts';
import type { Shape } from './props/instances.ts';
import { buildProto } from './props/protos.ts';
import { SignalPlan } from './props/signal_phase.ts';
import { SignalLamps } from './props/signals.ts';
import type { ProtoName } from './props/street.ts';
import { checkShopFile, joinSurveys } from './shops/record.ts';
import type { ShopFile } from './shops/record.ts';
import { FONT_FILES } from './signs/font.ts';
import type { FontName } from './signs/font.ts';
import { STRIP } from './signs/sheet.ts';
import { SheetUpload } from './signs/upload.ts';
import { shadersOf } from '../render/compile.ts';
import { Arrival, countSending, isCore, pace, Sending } from '../render/send.ts';
import type { Buffers } from '../render/send.ts';
import type { Reply, Request } from './worker.ts';

/** Extra distance before a chunk drops back to a simpler version, metres. */
const HYSTERESIS = 12;
/** Reach of the recessed windows and lit rooms, of the detail layer on top and of the plain version, as parts of the distances in the quality settings: 56 m, 35 m and 270 m at high quality. */
export const NEARBY = 0.35, DETAIL = 0.22, PLAIN = 0.6;
/** How far the squares of a chunk are drawn, by their distance step, metres at high quality. */
const STEPS = [Infinity, 70, 28, 12];
const WORKERS = 3;
/** Streets are chosen for where the camera will be after this many seconds as well, up to this many metres ahead. */
const LEAD_S = 1.6, LEAD_MOST = 36;
/** Milliseconds of a frame in which another piece of work for a new street is begun: while driving, after the player was put somewhere else, and while nobody sees the picture. */
const WORK_MS = 1, HURRY_MS = 4, HIDDEN_MS = 12;
/** Metres in one frame that nobody drives: the player was put somewhere else, and what is around comes first. */
const JUMP = 25;
/** Streets nearer than this have to be there before the picture is shown again after a jump, metres. */
const AROUND = 40;
/** Streets that wait for their shaders at the same time. Each holds its old and its new version. */
const WAITING = 6;
const SHOPS = import.meta.glob<ShopFile>('../../assets-src/city/shops/*.json', { eager: true, import: 'default' });

declare global { interface Window { /** Present only with ?test=1, for review pictures. */ __city?: { height(x: number, z: number): number; stats(): CityStats; scene: Scene } } }
export interface CityStats { /** the streets around the camera are there */ near: boolean; /** how often the camera was put somewhere else */ cuts: number; /** outside the camera, in the picture */ shownTriangles: number; loadedChunks: number; pendingLoads: number; detailed: number; meshes: number; triangles: number; instances: number; geometryBytes: number; textureBytes: number; buildMs: { chunk: ChunkKey; lod: number; ms: number; paintMs: number }[]; farMs: number }
interface Loaded { lod: 0 | 1; layer: Layer; /** its way into the picture. Until that has ended nothing of it is seen. */ arrival: Arrival<Packed | PackedPlaces>; group: Group; /** when it may be seen: shadows, and only what is in view */ settle(): void; triangles: number; meshes: number; bytes: number; textureBytes: number; dispose(): void }
interface Slot { key: ChunkKey; x: number; z: number; loaded: Loaded | null; pending: 0 | 1 | null; /** the detail layer on top */ fine: Loaded | null; finePending: boolean }
type Done = Extract<Reply, { chunk: ChunkResult }>;

class Pool {
  private readonly workers: { w: Worker; busy: number | null }[] = []; private readonly waiting = new Map<number, { ok: (r: Reply) => void; no: (e: Error) => void }>(); private readonly queue: { id: number; q: Request; rank: () => number }[] = []; private next = 1;
  async start(init: () => Request): Promise<void> {
    await Promise.all(Array.from({ length: WORKERS }, () => new Promise<void>((ok, no) => {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), slot = { w, busy: null as number | null };
      w.onerror = (e) => { no(new Error(`city worker: ${e.message}`)); if (slot.busy !== null) this.waiting.get(slot.busy)?.no(new Error(`city worker: ${e.message}`)); };
      w.onmessage = ({ data: r }: MessageEvent<Reply>) => {
        if ('ready' in r) { this.workers.push(slot); ok(); return; }
        if ('error' in r && r.id === -1) { no(new Error(r.error)); return; }
        const p = this.waiting.get(r.id); this.waiting.delete(r.id); slot.busy = null; this.pump(); if ('error' in r) p?.no(new Error(r.error)); else p?.ok(r);
      };
      w.postMessage(init());
    })));
  }
  run(q: { type: 'chunk'; cx: number; cz: number; lod: 0 | 1; layer: Layer; strips: true } | { type: 'far' }, rank: () => number): Promise<Reply> { const id = this.next++; return new Promise((ok, no) => { this.waiting.set(id, { ok, no }); this.queue.push({ id, q: { ...q, id }, rank }); this.pump(); }); }
  private pump(): void { for (const s of this.workers) { if (s.busy !== null || !this.queue.length) continue; let k = 0; for (let i = 1; i < this.queue.length; i++) if (this.queue[i].rank() < this.queue[k].rank()) k = i; const [j] = this.queue.splice(k, 1); s.busy = j.id; s.w.postMessage(j.q); } }
  stop(): void { for (const s of this.workers) s.w.terminate(); this.workers.length = 0; this.queue.length = 0; }
}

const bytesOf = (parts: readonly MeshPart[]): number => parts.reduce((n, p) => n + p.position.byteLength + p.normal.byteLength + p.uv.byteLength + (p.uv1?.byteLength ?? 0) + p.tint.byteLength + p.wear.byteLength + (p.light?.byteLength ?? 0) + (p.facade?.byteLength ?? 0) + p.index.byteLength, 0);
function geometryOf(p: PartData & { blocks?: MeshPart['blocks'] }): BufferGeometry {
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(p.position, 3)); g.setAttribute('normal', new BufferAttribute(p.normal, 4, true)); g.setAttribute('uv', new BufferAttribute(p.uv, 2)); if (p.uv1) g.setAttribute('uv1', new BufferAttribute(p.uv1, 2, p.uv1 instanceof Uint16Array));
  g.setAttribute('aTint', new BufferAttribute(p.tint, 4, true)); g.setAttribute('aWear', new BufferAttribute(p.wear, 4, true)); if (p.light) g.setAttribute('aLight', new BufferAttribute(p.light, 4, true)); if (p.facade) g.setAttribute('aFacade', new BufferAttribute(p.facade, 4));
  g.setIndex(new BufferAttribute(p.index, 1)); if (!p.blocks?.length) { g.computeBoundingSphere(); g.computeBoundingBox(); return g; }
  // The worker has measured every square. Looking at each corner again took up to 20 ms for a street.
  const room = new Box3(); for (const { box: b } of p.blocks) { room.min.min(low.fromArray(b)); room.max.max(low.fromArray(b, 3)); } g.boundingBox = room; g.boundingSphere = room.getBoundingSphere(new Sphere()); return g;
}
/**
 * The graphics card has these by now and nothing changes them again. Keeping them as well took gigabytes, and the more memory a page holds, the
 * more often the browser stops it to clean up. three.js still looks at the kind of the empty lists. The light map's coordinates are read once more.
 */
function spare(g: BufferGeometry): void { for (const n of ['position', 'normal', 'uv', 'aTint', 'aWear', 'aLight', 'aFacade']) { const a = g.attributes[n]; if (a instanceof BufferAttribute && !(a instanceof InstancedBufferAttribute) && !kept.has(a)) a.array = new (a.array.constructor as new (n: number) => typeof a.array)(0); } }
/** Shapes that many streets share. */
const kept = new WeakSet<object>();
/** The sun's cameras leave out whole meshes, so a big shape is cut into the four quarters of its chunk. */
function shadowMeshes(shape: NonNullable<MergedGeo['shadow']>, material: Material, quarters: boolean): ShadowMesh[] {
  const position = new BufferAttribute(shape.position, 3), squares = new Map<string, NonNullable<MergedGeo['shadow']>['blocks'][number][]>(); for (const b of shape.blocks) { const k = quarters ? `${b.box[0] + b.box[3] > 0} ${b.box[2] + b.box[5] > 0}` : '', e = squares.get(k); if (e) e.push(b); else squares.set(k, [b]); }
  return [...squares.values()].map((list) => {
    const index = new Uint32Array(list.reduce((n, b) => n + b.count, 0)), room = new Box3(); let n = 0; for (const b of list) { index.set(shape.index.subarray(b.start, b.start + b.count), n); n += b.count; room.min.min(low.fromArray(b.box)); room.max.max(low.fromArray(b.box, 3)); }
    const g = new BufferGeometry(); g.setAttribute('position', position); g.setIndex(new BufferAttribute(index, 1)); g.boundingBox = room; g.boundingSphere = room.getBoundingSphere(new Sphere()); return new ShadowMesh(g, material);
  });
}
const low = new Vector3();

export const createModule: ModuleFactory = (s): GameModule => {
  const root = new Group(); root.name = 'city'; const slots = new Map<ChunkKey, Slot>(), ready: Done[] = [], /** streets that wait for their shaders */ waiting: { q: Slot; next: Loaded }[] = [], pool = new Pool();
  let materials: CityMaterials, crowd: Instances, signals: SignalLamps, far: Packed[] = [], sight: Sight | null = null, turn = 0, arriving: { q: Slot; next: Loaded } | null = null, hurry = true, failure: Error | null = null, renderer: WebGPURenderer | null = null;
  const stats: CityStats = { near: false, cuts: 0, shownTriangles: 0, loadedChunks: 0, pendingLoads: 0, detailed: 0, meshes: 0, triangles: 0, instances: 0, geometryBytes: 0, textureBytes: 0, buildMs: [], farMs: 0 };
  const coverShapes = new Map<CoverKind, BufferGeometry>();
  const was = new Vector3(Infinity, 0, 0), lead = new Vector3();
  const from = (q: Slot, cx: number, cz: number): number => Math.hypot(Math.max(q.x * CHUNK - cx, 0, cx - (q.x + 1) * CHUNK), Math.max(q.z * CHUNK - cz, 0, cz - (q.z + 1) * CHUNK));
  /** Metres to a chunk from the camera, or from where it is about to be: src/app/main.ts names the place where a saved game goes on. */
  const distance = (q: Slot): number => { const c = s.camera.position, next = s.scene.userData.cityNext as { x: number; z: number } | undefined; return Math.min(from(q, c.x, c.z), from(q, c.x + lead.x, c.z + lead.z), next ? from(q, next.x, next.z) : Infinity); };
  /** Follows the movement of the camera. It turns within a moment, so that a corner taken fast does not call for streets on the other side. */
  const look = (dt: number): void => {
    const c = s.camera.position, dx = c.x - was.x, dz = c.z - was.z, far = Math.hypot(dx, dz); was.copy(c); if (!(far < JUMP)) { hurry = true; stats.cuts++; lead.set(0, 0, 0); return; } if (dt <= 0) return;
    const k = Math.min(1, dt * 4); lead.x += (dx / dt * LEAD_S - lead.x) * k; lead.z += (dz / dt * LEAD_S - lead.z) * k; const l = Math.hypot(lead.x, lead.z); if (l > LEAD_MOST) lead.multiplyScalar(LEAD_MOST / l);
  };
  const rank = (q: Slot): number => { const c = s.camera, e = c.matrixWorld.elements, dx = (q.x + 0.5) * CHUNK - c.position.x, dz = (q.z + 0.5) * CHUNK - c.position.z, l = Math.hypot(dx, dz) || 1; return distance(q) - 60 * Math.max(0, (-e[8] * dx - e[10] * dz) / l); };

  const show = ({ chunk: r, strips, paintMs }: Done): Loaded => {
    const group = new Group(); group.position.set(...r.geo.origin); group.name = `city ${r.key}${r.layer === 'detail' ? ' detail' : ''}`;
    const sheet = new SheetUpload(strips, r.sheet.size, r.sheet.height);
    const own: Material[] = [], geometries: BufferGeometry[] = [], first: BufferGeometry[] = [], core: (Packed | PackedPlaces)[] = [], fine: (Packed | PackedPlaces)[] = [], shades: ShadowMesh[] = []; let signs: Material | null = null;
    for (const p of r.geo.parts) {
      let m: Material; if (p.material === 'sign') { if (!signs) own.push(signs = materials.sign(sheet.texture)); m = signs; } else m = materials.get(p.material, p.light !== null);
      const g = geometryOf(p), mesh = new Mesh(g, m); geometries.push(g); mesh.name = p.material; mesh.receiveShadow = p.material !== 'glassClear'; mesh.matrixAutoUpdate = false; if (p.material === 'glassClear') mesh.renderOrder = 2; const lead = isCore(p.material); if (lead) first.push(g); (lead ? core : fine).push(new Packed(mesh, p.index, p.blocks, r.geo.origin)); group.add(mesh);
    }
    if (r.geo.shadow && r.layer === 'base') for (const mesh of shadowMeshes(r.geo.shadow, materials.get('roof', false), r.lod === 0)) { mesh.visible = false; shades.push(mesh); geometries.push(mesh.geometry); group.add(mesh); }
    for (const k of r.cover) {
      const base = coverShapes.get(k.kind)!, g = new InstancedBufferGeometry(); for (const [n, a] of Object.entries(base.attributes)) g.setAttribute(n, a); g.setIndex(base.index); g.boundingSphere = new Sphere(new Vector3(), 1e5);
      const mesh = new Mesh(g, materials.get('cover', false)); mesh.name = 'cover'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; fine.push(new PackedPlaces(mesh, g, k.places, k.tiles, r.geo.origin)); geometries.push(g); group.add(mesh);
    }
    group.userData = { lamps: (r.layer === 'base' ? r.geo.lamps : []) satisfies readonly Lamp[], lightmap: r.geo.lightmap }; group.updateMatrixWorld(true); group.matrixAutoUpdate = false;
    stats.buildMs.push({ chunk: r.key, lod: r.lod, ms: Math.round(r.buildMs), paintMs: Math.round(paintMs) }); if (stats.buildMs.length > 200) stats.buildMs.splice(0, 100);
    const work: (() => void)[] = [], o = { x: 0, y: 0, z: 0 };
    if (r.lod === 0 && r.layer === 'base') { const { walkway } = r; if (walkway) work.push(() => { s.physics.addStatic(`city ${r.key}`, { shape: 'trimesh', ...walkway }, o, 0, 'sidewalk'); }); for (const e of r.extra) work.push(() => { s.physics.addStatic(`city ${r.key}`, { shape: 'trimesh', ...e }, o, 0, 'stone'); }); }
    const strip = { get done() { return sheet.done; }, step() { if (renderer) sheet.step(renderer); countSending(STRIP * 4); } }, arrival = new Arrival<Packed | PackedPlaces>({ core, fine, corners: new Sending(geometries, first), sheet: strip, work }, (pieces, lead) => shadersOf(renderer!)?.rehearse(pieces.map((p) => p.mesh), lead) ?? { ready: () => true, end() {} });
    return { lod: r.lod, layer: r.layer, arrival, settle() { for (const g of geometries) spare(g); for (const m of shades) m.visible = true; if (r.layer === 'base') crowd.set(r.key, r.placements); }, group, triangles: r.geo.triangles, meshes: r.geo.parts.length, bytes: bytesOf(r.geo.parts) + r.cover.reduce((n, k) => n + k.places.byteLength, 0), textureBytes: Math.round(r.sheet.size * r.sheet.height * 4 * 4 / 3), dispose() { arrival.drop(renderer as unknown as Buffers | null); group.removeFromParent(); /* the materials are shared and stay, and three.js would keep everything it made for these meshes along with them */ for (const m of [...group.children]) (m as unknown as { dispose(): void }).dispose(); for (const g of geometries) g.dispose(); for (const m of own) m.dispose(); sheet.dispose(); if (r.lod === 0 && r.layer === 'base') s.physics.removeOwner(`city ${r.key}`); } };
  };
  const drop = (q: Slot): void => { if (q.loaded) { q.loaded.dispose(); crowd.set(q.key, null); } q.loaded = null; }, dropFine = (q: Slot): void => { q.fine?.dispose(); q.fine = null; };
  const wantFine = (q: Slot): boolean => distance(q) < s.quality.current.lod0Distance * DETAIL + (q.fine ? HYSTERESIS : 0);
  const want = (q: Slot): 0 | 1 | null => { const d = distance(q), { lod0Distance: a, lod1Distance: b } = s.quality.current, now = q.loaded?.lod; if (d < a * NEARBY + (now === 0 ? HYSTERESIS : 0)) return 0; if (d < b * PLAIN + (now !== undefined ? HYSTERESIS : 0)) return 1; return null; };

  const unwanted = (q: Slot, layer: Layer): boolean => layer === 'detail' ? !wantFine(q) : want(q) === null, given = (q: Slot, layer: Layer): void => { if (layer === 'detail') q.finePending = false; else q.pending = null; };

  const stream = ({ tick, frameDt }: FrameCtx): void => {
    if (failure) { const e = failure; failure = null; throw e; } look(frameDt); let dropped = false;
    for (const q of slots.values()) {
      if (!wantFine(q)) { if (q.fine && (hurry || !dropped)) { dropFine(q); dropped = true; } } else if (!q.fine && !q.finePending) { q.finePending = true; pool.run({ type: 'chunk', cx: q.x, cz: q.z, lod: 0, layer: 'detail', strips: true }, () => rank(q) + 40).then((r) => { ready.push(r as Done); }, (e: unknown) => { q.finePending = false; failure = e instanceof Error ? e : new Error(String(e)); }); }
      const lod = want(q); if (lod === null) { /* one street per frame is cleared away */ if (q.loaded && (hurry || !dropped)) { drop(q); dropped = true; } continue; }
      if (q.loaded?.lod === lod || q.pending !== null) continue;
      q.pending = lod; pool.run({ type: 'chunk', cx: q.x, cz: q.z, lod, layer: 'base', strips: true }, () => rank(q)).then((r) => { ready.push(r as Done); }, (e: unknown) => { q.pending = null; failure = e instanceof Error ? e : new Error(String(e)); });
    }
    // The older version of a chunk stays until the whole new one is there, its shaders included. The work for it is cut into pieces: it is put together,
    // some megabytes of corners follow, ground and walls first, then strips of signs and colliders. A frame begins pieces only for so long, also after a jump.
    let fresh = false;
    // Details may wait for their street, so they take no place away from it.
    if (!arriving && ready.length && waiting.filter((w) => w.next.layer === 'base').length < WAITING) {
      let k = 0; const place = (r: Done): number => rank(slots.get(r.chunk.key)!) + (r.chunk.layer === 'detail' ? 40 : 0); for (let i = 1; i < ready.length; i++) if (place(ready[i]) < place(ready[k])) k = i;
      const [done] = ready.splice(k, 1), q = slots.get(done.chunk.key)!, next = done.chunk.layer; if (unwanted(q, next)) given(q, next); else { arriving = { q, next: show(done) }; root.add(arriving.next.group); fresh = true; }
    }
    if (arriving && renderer && (hurry || pace.hidden || !fresh)) {
      const { arrival } = arriving.next, until = performance.now() + (pace.hidden ? HIDDEN_MS : hurry ? HURRY_MS : WORK_MS); while (arrival.step(renderer as unknown as Buffers) && performance.now() < until);
      if (arrival.state !== 'sending') { waiting.push(arriving); arriving = null; }
    }
    for (let i = waiting.length - 1; i >= 0; i--) {
      const w = waiting[i], { q, next } = w, was = next.arrival.state; if (was === 'rehearsing' && unwanted(q, next.layer)) { waiting.splice(i, 1); given(q, next.layer); next.dispose(); continue; }
      if (was === 'walls' && next !== q.loaded && next !== q.fine) { waiting.splice(i, 1); continue; }
      // Details lie on top of the full version of the street and mean nothing without it.
      if (!next.arrival.look(next.layer === 'base' || q.loaded?.lod === 0)) continue;
      if (was === 'rehearsing') { given(q, next.layer); if (next.layer === 'detail') { dropFine(q); q.fine = next; } else { drop(q); q.loaded = next; } next.settle(); } if (next.arrival.state === 'whole') waiting.splice(i, 1);
    }
    let pending = ready.length, loaded = 0, detailed = 0, tri = 0, meshes = 0, bytes = 0, tex = 0; for (const q of slots.values()) { if (q.pending !== null) pending++; if (q.finePending) pending++; if (q.loaded) { loaded++; if (q.loaded.lod === 0) detailed++; } for (const l of [q.loaded, q.fine]) if (l) { tri += l.triangles; meshes += l.meshes; bytes += l.bytes; tex += l.textureBytes; } }
    const eye = s.camera.position; let near = true; for (const q of slots.values()) { if (!near) break; if (from(q, eye.x, eye.z) > AROUND) continue; const lod = want(q); near = lod === null || q.loaded !== null && q.loaded.lod <= lod; } if (near) hurry = false;
    const scale = s.quality.current.lod0Distance / 160, now = sight = sightOf(s.camera, [...STEPS.map((q) => q * scale), COVER_FAR], sight); let k = 0; turn++;
    for (const q of slots.values()) {
      // Every mesh is looked over for squares it no longer needs once in 16 frames.
      for (const l of [q.loaded, q.fine]) if (l) for (const p of l.arrival.shown) p.update(now, (k++ + turn) % 16 === 0);
    }
    for (const p of far) p.update(now, (k++ + turn) % 16 === 0); // leaves out every chunk that is loaded properly
    crowd.update(s.camera, s.quality.current.propDensity, Math.min(110, s.quality.current.shadowDistance)); signals.update(tick, s.environment.night); materials.night.value = s.environment.night; materials.wetness.value = s.environment.wetness;
    Object.assign(stats, { near, loadedChunks: loaded, pendingLoads: pending, detailed, meshes, triangles: tri, geometryBytes: bytes, textureBytes: tex, instances: crowd.shown, shownTriangles: crowd.triangles });
  };

  return {
    name: 'city',
    async init() {
      const files = joinSurveys(Object.values(SHOPS)), known = (id: string): boolean => s.world.buildings.some((b) => b.id === id), bad = files.flatMap((f) => checkShopFile(f, known).map((e) => `${f.area}: ${e}`)); if (bad.length) throw new Error(`shop records have ${bad.length} problem(s):\n  ${bad.slice(0, 20).join('\n  ')}`);
      materials = new CityMaterials(s.materials); await materials.load(s.assets);
      const names = Object.keys(FONT_FILES) as FontName[], fonts = await Promise.all(names.map(async (n) => [n, await s.assets.load<ArrayBuffer>(`city.font.${n}`)] as [FontName, ArrayBuffer]));
      const wanted = [...new Set(files.flatMap((f) => f.shops.flatMap((q) => q.signs.flatMap((g) => (g.photo ? [g.photo] : [])))))], photos = await Promise.all(wanted.map(async (n) => [n, await s.assets.load<ArrayBuffer>(n)] as [string, ArrayBuffer]));
      const data = cityData(s.world, files); await pool.start(() => ({ type: 'init', data, fonts, photos }));
      const t = s.world.terrain; for (let z = Math.floor(t.z0 / CHUNK); z <= Math.floor((t.z0 + (t.nz - 1) * t.step) / CHUNK); z++) for (let x = Math.floor(t.x0 / CHUNK); x <= Math.floor((t.x0 + (t.nx - 1) * t.step) / CHUNK); x++) slots.set(`${x}_${z}`, { key: `${x}_${z}`, x, z, loaded: null, pending: null, fine: null, finePending: false });
      const r = await pool.run({ type: 'far' }, () => -1); if (!('far' in r)) throw new Error('the city worker answered with the wrong result');
far = r.far.parts.map((p) => { const mesh = new Mesh(geometryOf(p), materials.get(p.material, false)); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.name = `far ${p.material}`; root.add(mesh); return new Packed(mesh, p.index, p.blocks, [0, 0, 0], (key) => !!slots.get(key as ChunkKey)?.loaded); }); stats.farMs = Math.round(r.far.buildMs);
      const white = new Texture(whitePicture()); white.colorSpace = SRGBColorSpace; white.flipY = false; white.needsUpdate = true; const glow = materials.sign(white, true), shapes = new Map<string, Shape[]>();
      // The signals of nav.bin are not part of the shared world contract.
      signals = new SignalLamps(root, new SignalPlan((s.world as World).nav));
      crowd = new Instances(root, (n: ProtoName, level: number) => { const id = `${n} ${level}`; let l = shapes.get(id); if (!l) shapes.set(id, l = merge(buildProto(n, level as 0 | 1 | 2 | 3)).parts.map((p) => ({ geometry: geometryOf(p), material: p.material === 'sign' ? glow : materials.get(p.material, false, true), triangles: p.index.length / 3 }))); return l; }, signals);
      for (const k of ['grass', 'fallen'] as const) { const g = geometryOf(buildCover(k).parts[0]); for (const a of Object.values(g.attributes)) kept.add(a); coverShapes.set(k, g); }
      s.scene.add(root); s.scene.userData.cityCleared = CLEARED; s.scene.userData.cityStats = stats; const before = s.scene.onBeforeRender; s.scene.onBeforeRender = function (this: Scene, ...a) { renderer = a[0] as unknown as WebGPURenderer; s.scene.onBeforeRender = before; before.apply(this, a); }; /* no port hands out the renderer */ if (new URLSearchParams(location.search).get('test') === '1') window.__city = { height: (x, z) => s.world.terrainHeight(x, z), stats: () => stats, scene: s.scene }; s.quality.onChange(() => { crowd.refresh(); });
    },
    frame: { stream },
    dispose() { pool.stop(); arriving?.next.dispose(); for (const { q, next } of waiting) if (next !== q.loaded && next !== q.fine) next.dispose(); for (const q of slots.values()) { if (q.loaded) drop(q); dropFine(q); } for (const g of coverShapes.values()) g.dispose(); crowd.dispose(); signals.dispose(); root.removeFromParent(); materials.dispose(); },
  };
};
const whitePicture = (): OffscreenCanvas => { const c = new OffscreenCanvas(4, 4), g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 4, 4); return c; };
