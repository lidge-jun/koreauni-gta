import { BoxGeometry, Group, Mesh } from 'three/webgpu';
import type { BufferGeometry, Material, Matrix4, MeshStandardMaterial, Object3D, Texture } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Services } from '../../contracts/loop.ts';
import type { PlaceDefinition } from '../../contracts/place.ts';
import { MODELS } from './generated/models.ts';
import type { Finish, HeroMaterials } from './materials.ts';
import { BENCH, PLINTH, toGame } from './sites.ts';
import type { Stand } from './sites.ts';
import { ROOM_LIGHT } from './generated/light.ts';

/** Metres a camera has to go back before a model changes again, and milliseconds before a file that did not load is asked for again. */
export const SLACK = 6, RETRY = 5000;
type Lod = 0 | 1;
const FINISH: Readonly<Record<Stand['model'], Finish | 'room'>> = { ku_tiger_statue: 'stone', ku_squirrel_statue: 'lacquer', korean_pojangmacha: 'cart', inchon_statue: 'room', kubs_elephant: 'room', grand_piano: 'room' };

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): BufferGeometry => new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
const joined = (parts: BufferGeometry[]): BufferGeometry => { const g = mergeGeometries(parts); for (const p of parts) p.dispose(); return g; };
/** Half width, half depth and top of the granite below a statue, upper one first. */
export const tiers = (model: Stand['model']): readonly (readonly [x: number, z: number, y: number])[] => { const { max } = MODELS[model], x = max[0] - 0.03, z = max[2] - 0.03; return [[x, z, 0.04], [x + PLINTH.tread, z + PLINTH.tread, -PLINTH.drop]]; };
/** What a statue stands on, in the frame of the stand. */
export function baseOf(q: Pick<Stand, 'base' | 'model'>): BufferGeometry | null {
  if (q.base === 'plinth') return joined(tiers(q.model).map(([x, z, y]) => box(-x, x, -PLINTH.deep, y, -z, z)));
  // A slab on two side panels that reach down to the slope.
  if (q.base === 'bench') { const { half, deep, tall, off } = BENCH, t = 0.05; return joined([box(off - half, off + half, tall - t, tall, -deep, deep), ...[off - half, off + half - t].map((x) => box(x, x + t, -0.25, tall - t, -deep, deep))]); }
  return null;
}
export function readCollision(b: ArrayBuffer): { vertices: Float32Array; indices: Uint32Array } {
  const [nv, nf] = new Uint32Array(b, 0, 2) as unknown as [number, number];
  if (b.byteLength !== 8 + nv * 12 + nf * 12) throw new Error('collision file has the wrong length');
  return { vertices: new Float32Array(b, 8, nv * 3), indices: new Uint32Array(b, 8 + nv * 12, nf * 3) };
}

/** Files shared by all stands of one model. They stay while any stand uses them. */
export function createShelf(s: Services, mats: HeroMaterials) {
  interface File_ { geometry: BufferGeometry; from: MeshStandardMaterial; maps: readonly Texture[]; /** one for each room, or one for all outside */ worn: Map<string, Material>; /** scales packed corners back to metres */ matrix: Matrix4 }
  interface Kept { users: number; ready: Promise<File_> }
  const kept = new Map<string, Kept>(), dress = (q: Pick<Stand, 'id' | 'model'>, from: MeshStandardMaterial): Material => { const f = FINISH[q.model]; return f === 'room' ? mats.indoors(from, ROOM_LIGHT[q.id as keyof typeof ROOM_LIGHT]) : mats.dress(from, f); };
  return {
    async take(q: Pick<Stand, 'id' | 'model'>, lod: Lod): Promise<{ geometry: BufferGeometry; material: Material; matrix: Matrix4 }> {
      const { model } = q, id = 'tripo_heroes.' + model + '.lod' + lod; let k = kept.get(id);
      if (!k) {
        k = { users: 0, ready: s.assets.load<{ scene: Object3D }>(id).then(({ scene }) => {
          let mesh: Mesh | null = null; scene.updateMatrixWorld(true); scene.traverse((c) => { if (c instanceof Mesh) mesh ??= c; });
          const m = mesh as Mesh | null; if (!m) throw new Error(id + ' has no mesh');
          const from = m.material as MeshStandardMaterial, maps = [...new Set([from.map, from.normalMap, from.roughnessMap, from.metalnessMap, from.aoMap])].filter((t) => t !== null);
          return { geometry: m.geometry, from, maps, worn: new Map(), matrix: m.matrixWorld.clone() };
        }) };
        kept.set(id, k); k.ready.catch(() => { if (kept.get(id) === k) kept.delete(id); });
      }
      k.users++; const f = await k.ready, key = FINISH[model] === 'room' ? q.id : ''; let material = f.worn.get(key); if (!material) f.worn.set(key, (material = dress(q, f.from))); return { geometry: f.geometry, material, matrix: f.matrix };
    },
    give(model: Stand['model'], lod: Lod): void {
      const id = 'tripo_heroes.' + model + '.lod' + lod, k = kept.get(id); if (!k || --k.users > 0) return;
      kept.delete(id); s.assets.release(id);
      void k.ready.then(({ geometry, worn, maps }) => { geometry.dispose(); for (const t of maps) t.dispose(); for (const m of worn.values()) mats.drop(m); }, () => {});
    },
    get size(): number { return kept.size; },
  };
}
export type Shelf = ReturnType<typeof createShelf>;

export function createStand(s: Services, mats: HeroMaterials, shelf: Shelf, q: Stand) {
  const y = q.fixedY ?? (s.world.ground(q.x, q.z)?.y ?? s.world.terrainHeight(q.x, q.z)) + q.lift, up = q.base === 'bench' ? BENCH.tall : 0, owner = 'tripo_heroes.' + q.id, { max } = MODELS[q.model];
  const parts: Record<Lod, { wanted: boolean; turn: number; root: Group | null; retryAt: number }> = { 0: { wanted: false, turn: 0, root: null, retryAt: 0 }, 1: { wanted: false, turn: 0, root: null, retryAt: 0 } };
  let near = false, there = false, failed: unknown = null, base: Mesh | null = null;
  const put = (o: Object3D): void => { o.position.set(q.x, y, q.z); o.rotation.y = q.turn; o.updateMatrixWorld(true); };
  const want = async (lod: Lod, on: boolean): Promise<void> => {
    const p = parts[lod]; if (p.wanted === on || (on && performance.now() < p.retryAt)) return;
    p.wanted = on; const turn = ++p.turn;
    if (!on) { if (p.root) { s.scene.remove(p.root); p.root = null; shelf.give(q.model, lod); } return; }
    let got: Awaited<ReturnType<Shelf['take']>>;
    try { got = await shelf.take(q, lod); } catch (e) { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + RETRY; } throw e; }
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { shelf.give(q.model, lod); return; }
    const root = new Group(), m = new Mesh(got.geometry, got.material); m.matrixAutoUpdate = false; m.matrix.copy(got.matrix); m.matrix.elements[13] += up; m.castShadow = m.receiveShadow = q.fixedY === null; // rooms carry their shadows in the light map
    root.name = owner + '.lod' + lod; root.add(m); put(root); root.visible = false; p.root = root; s.scene.add(root);
  };
  const ask = (lod: Lod, on: boolean): void => { want(lod, on).catch((e: unknown) => { failed = e; }); };
  const place: PlaceDefinition | null = q.label === null ? null : { id: q.id, label: q.label, buildingIds: [], center: { x: q.x, y, z: q.z }, preloadRadius: 120, activeRadius: 9, anchors: [{ id: 'front', kind: 'view', position: ((): { x: number; y: number; z: number } => { const [x, z] = toGame(q, 0, max[2] + 3); return { x, y: s.world.terrainHeight(x, z), z }; })(), yaw: q.turn }], floors: [], async load() {}, unload() {} };
  return {
    stand: q, place, y,
    /** Once, at the start, so that nobody walks through a statue that is still on its way. */
    async addCollision(): Promise<void> {
      const at = { x: q.x, y, z: q.z };
      if (q.solids) { for (const b of q.solids) { const [x, z] = toGame(q, b.at[0], b.at[2]); s.physics.addStatic(owner, { shape: 'box', half: { x: b.half[0], y: b.half[1], z: b.half[2] } }, { x, y: y + b.at[1], z }, q.turn, q.surface); } } else s.physics.addStatic(owner, { shape: 'trimesh', ...readCollision(await s.assets.load<ArrayBuffer>('tripo_heroes.' + q.model + '.collision')) }, at, q.turn, q.surface);
      if (q.base === 'plinth') for (const [hx, hz, top] of [...tiers(q.model), [max[0] - PLINTH.back, max[2] - PLINTH.back, PLINTH.step] as const]) { const h = (PLINTH.deep + top) / 2; s.physics.addStatic(owner, { shape: 'box', half: { x: hx, y: h, z: hz } }, { x: q.x, y: y + top - h, z: q.z }, q.turn, q.surface); }
    },
    update(x: number, z: number): void {
      if (failed !== null) { const e = failed; failed = null; throw new Error(owner + ' did not load', { cause: e }); }
      const d = Math.hypot(x - q.x, z - q.z); near = d < (near ? q.near + SLACK : q.near); there = d < (there ? q.gone + SLACK : q.gone);
      ask(1, there); ask(0, near);
      const fine = near && parts[0].root !== null; if (parts[0].root) parts[0].root.visible = fine; if (parts[1].root) parts[1].root.visible = !fine;
      if (there && !base && q.base) { const g = baseOf(q); if (g) { base = new Mesh(g, q.base === 'plinth' ? mats.granite() : mats.bench()); base.name = owner + '.base'; base.castShadow = base.receiveShadow = true; put(base); s.scene.add(base); } }
      if (base) base.visible = there;
    },
    state: () => ({ near, there, loaded: ([0, 1] as const).filter((l) => parts[l].root), shown: ([0, 1] as const).filter((l) => parts[l].root?.visible) }),
    dispose(): void { ask(0, false); ask(1, false); if (base) { s.scene.remove(base); base.geometry.dispose(); base = null; } s.physics.removeOwner(owner); },
  };
}
export type Standing = ReturnType<typeof createStand>;
