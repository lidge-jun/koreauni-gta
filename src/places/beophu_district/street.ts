/** Keeps the squares around the camera filled: a plain layer that is seen from far, the finest kit parts within a few steps, and Tripo Wave 2 props with LOD0/LOD1 and 160 m culling. */
import { InstancedMesh, Matrix4, Mesh } from 'three/webgpu';
import type { MeshStandardMaterial, MeshStandardNodeMaterial, Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Placed } from './ground.ts';
import { geometryOf, join, readKit } from './kit.ts';
import type { Kit } from './kit.ts';
import type { Materials } from './materials.ts';

/** Edge of a square, and how near the camera has to be to its rim, metres at high quality. Slack keeps a square from coming and going. */
export const LAYERS = [{ file: 'kit_base', size: 40, near: 170 }, { file: 'kit_detail', size: 20, near: 26 }] as const;
export const SLACK = 12;
/** Tripo Wave 2 props replacing procedural kit prototypes, with near LOD0 and far LOD1 culled beyond <= 160 m. */
export const TRIPO: Readonly<Record<string, { asset: string; near: number; gone: number }>> = {
  flower_pots: { asset: 'beophu_alley_pots', near: 26, gone: 140 },
  deck_terrace: { asset: 'beophu_cafe_deck', near: 28, gone: 150 },
  convex_mirror: { asset: 'beophu_convex_mirror', near: 30, gone: 160 },
  parcel_locker: { asset: 'beophu_mailbox_parcel', near: 26, gone: 150 },
  ice_freezer: { asset: 'beophu_mart_freezer', near: 26, gone: 140 },
  nopark_drums: { asset: 'beophu_nopark_cones', near: 24, gone: 130 },
  bike_rack: { asset: 'beophu_old_bike', near: 24, gone: 130 },
};
/** Metres before the first square at which its file is fetched, and milliseconds before a file that did not load is asked for again. */
const AHEAD = 60, TRIPO_AHEAD = 25, TRIPO_SLACK = 5, TRIPO_WARM = 30, RETRY = 5000;
interface Square { x: number; z: number; list: Placed[]; meshes: Mesh[] | null }
type Lod = 0 | 1;
interface TripoPiece { mesh: InstancedMesh; unpack: Matrix4; own: MeshStandardNodeMaterial }
interface TripoPart { warm: number; wanted: boolean; turn: number; retryAt: number; pieces: TripoPiece[]; shown: string }
const NO_SHADOW = new Set(['room', 'glassClear', 'mirror']);

export function createStreet(s: Services, mats: Materials, placed: readonly Placed[]) {
  const activeTripo = new Set<string>(Object.entries(TRIPO).filter(([, spec]) => s.assets.has('beophu_district.' + spec.asset + '.lod0')).map(([model]) => model));
  const layers = LAYERS.map((l) => { const squares = new Map<string, Square>(); for (const p of placed) { const x = Math.floor(p.q.x / l.size), z = Math.floor(p.q.z / l.size), k = x + ' ' + z, e = squares.get(k); if (e) e.list.push(p); else squares.set(k, { x, z, list: [p], meshes: null }); } return { ...l, squares: [...squares.values()], kit: null as Kit | null, wanted: false, turn: 0, retryAt: 0 }; });
  type Layer = (typeof layers)[number]; let failed: unknown = null; const id = (l: Layer): string => 'beophu_district.' + l.file;
  const drop = (q: Square): void => { for (const m of q.meshes ?? []) { s.scene.remove(m); m.geometry.dispose(); } q.meshes = null; };
  const fill = (l: Layer, q: Square): void => {
    const y = q.list.reduce((n, p) => n + p.seat.y, 0) / q.list.length, origin = [(q.x + 0.5) * l.size, y, (q.z + 0.5) * l.size] as const;
    q.meshes = join(l.kit!, q.list, origin, l.file === 'kit_base', activeTripo).map((j) => { const m = new Mesh(geometryOf(j), mats.street(j.slot)); m.name = 'beophu ' + l.file + ' ' + q.x + ' ' + q.z + ' ' + j.slot; m.position.set(...origin); m.updateMatrixWorld(true); m.matrixAutoUpdate = false; m.castShadow = l.file === 'kit_base' && !NO_SHADOW.has(j.slot); m.receiveShadow = j.slot !== 'glassClear'; if (j.slot === 'glassClear') m.renderOrder = 3; s.scene.add(m); return m; });
  };
  const want = async (l: Layer, on: boolean): Promise<void> => {
    if (l.wanted === on || (on && performance.now() < l.retryAt)) return; l.wanted = on; const turn = ++l.turn; if (!on) { for (const q of l.squares) drop(q); if (l.kit) { l.kit = null; s.assets.release(id(l)); } return; }
    let scene: Object3D; try { ({ scene } = await s.assets.load<{ scene: Object3D }>(id(l))); } catch (e) { if (turn === l.turn) { l.wanted = false; l.retryAt = performance.now() + RETRY; } throw e; }
    // Asked for something else while the file was on its way.
    if (turn !== l.turn) { if (!l.wanted) s.assets.release(id(l)); return; } l.kit = readKit(scene);
  };

  const tripoCrowds = Object.entries(TRIPO).filter(([model]) => activeTripo.has(model)).map(([model, spec]) => {
    const list = placed.filter((p) => p.q.model === model), parts = [0, 1].map((): TripoPart => ({ warm: 0, wanted: false, turn: 0, retryAt: 0, pieces: [], shown: '' })) as [TripoPart, TripoPart], near = new Set<number>(), there = new Set<number>(), at = new Matrix4();
    const assetId = (lod: Lod): string => 'beophu_district.' + spec.asset + '.lod' + lod;
    const dropPart = (p: TripoPart, lod: Lod): void => {
      if (!p.pieces.length) return;
      for (const { mesh, own } of p.pieces) { s.scene.remove(mesh); mesh.geometry.dispose(); mesh.dispose(); for (const t of new Set([own.map, own.normalMap, own.roughnessMap, own.metalnessMap, own.aoMap])) t?.dispose(); mats.dropScan(own); }
      p.pieces = []; p.shown = ''; s.assets.release(assetId(lod));
    };
    const wantPart = async (lod: Lod, on: boolean): Promise<void> => {
      const p = parts[lod]; if (p.wanted === on || (on && performance.now() < p.retryAt)) return; p.wanted = on; const turn = ++p.turn; if (!on) { dropPart(p, lod); return; }
      let scene: Object3D; try { ({ scene } = await s.assets.load<{ scene: Object3D }>(assetId(lod))); } catch (e) { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + RETRY; } throw e; }
      if (turn !== p.turn) { if (!p.wanted) s.assets.release(assetId(lod)); return; }
      const found: Mesh[] = []; scene.updateMatrixWorld(true); scene.traverse((o) => { if (o instanceof Mesh) found.push(o); }); if (!found.length) throw new Error(assetId(lod) + ' has no mesh');
      p.pieces = found.map((one): TripoPiece => {
        const own = mats.scan(one.material as MeshStandardMaterial), m = new InstancedMesh(one.geometry, own, list.length), unpack = one.matrixWorld.clone();
        m.name = assetId(lod); m.castShadow = lod === 0; m.receiveShadow = true; m.count = 0; m.visible = false; m.frustumCulled = lod === 1;
        list.forEach((l, i) => { m.setMatrixAt(i, at.multiplyMatrices(l.matrix, unpack)); }); s.scene.add(m); return { mesh: m, unpack, own };
      });
      p.warm = TRIPO_WARM;
    };
    const show = (p: TripoPart, which: readonly number[]): void => {
      const key = which.join(); if (!p.pieces.length || key === p.shown) return; p.shown = key;
      for (const { mesh: m, unpack } of p.pieces) {
        m.count = which.length; m.visible = which.length > 0; if (!which.length) continue;
        which.forEach((i, k) => { m.setMatrixAt(k, at.multiplyMatrices(list[i]!.matrix, unpack)); });
        m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.computeBoundingBox();
      }
    };
    return {
      model, list,
      update(x: number, z: number): void {
        if (!list.length) return;
        let least = Infinity, first = 0;
        list.forEach(({ q }, i) => {
          const d = Math.hypot(x - q.x, z - q.z); if (d < least) { least = d; first = i; }
          if (d < (near.has(i) ? spec.near + TRIPO_SLACK : spec.near)) near.add(i); else near.delete(i);
          if (d < (there.has(i) ? spec.gone + TRIPO_SLACK : spec.gone)) there.add(i); else there.delete(i);
        });
        wantPart(1, least < spec.gone + (parts[1].wanted ? TRIPO_AHEAD + TRIPO_SLACK : TRIPO_AHEAD)).catch((e: unknown) => { failed = e; });
        wantPart(0, least < spec.near + (parts[0].wanted ? TRIPO_AHEAD + TRIPO_SLACK : TRIPO_AHEAD)).catch((e: unknown) => { failed = e; });
        const f = parts[0], all = [...there].sort((a, b) => a - b), close = all.filter((i) => near.has(i)), alone = f.pieces.length > 0 && f.warm === 0;
        if (f.pieces.length && f.warm > 0 && --f.warm === 0) for (const p of f.pieces) p.mesh.frustumCulled = true;
        show(f, !alone && !close.includes(first) && there.has(first) ? [...close, first] : close);
        show(parts[1], alone ? all.filter((i) => !near.has(i)) : all);
      },
      dispose(): void { void wantPart(0, false); void wantPart(1, false); },
    };
  }).filter((c) => c.list.length > 0);

  return {
    layers,
    update(x: number, z: number): void {
      if (failed !== null) { const e = failed; failed = null; throw new Error('beophu_district: a file of the street did not load', { cause: e }); }
      for (const c of tripoCrowds) c.update(x, z);
      const scale = Math.max(0.5, Math.min(1.3, s.quality.current.lod0Distance / 160)); let built = false;
      for (const l of layers) {
        const far = (q: Square): number => Math.hypot(Math.max(q.x * l.size - x, 0, x - (q.x + 1) * l.size), Math.max(q.z * l.size - z, 0, z - (q.z + 1) * l.size)), near = l.near * scale; let least = Infinity, next: Square | null = null, d0 = Infinity;
        for (const q of l.squares) { const d = far(q); least = Math.min(least, d); if (q.meshes && d > near + SLACK) drop(q); else if (!q.meshes && d < near && d < d0) { d0 = d; next = q; } }
        want(l, least < near + AHEAD + (l.wanted ? SLACK : 0)).catch((e: unknown) => { failed = e; });
        // One square per frame, the nearest first, so that nobody feels it.
        if (l.kit && next && !built) { fill(l, next); built = true; }
      }
    },
    state: () => layers.map((l) => ({ file: l.file, loaded: l.kit !== null, squares: l.squares.filter((q) => q.meshes).length, meshes: l.squares.reduce((n, q) => n + (q.meshes?.length ?? 0), 0) })),
    dispose(): void { for (const c of tripoCrowds) c.dispose(); for (const l of layers) void want(l, false); },
  };
}
export type Street = ReturnType<typeof createStreet>;
