/** Keeps the squares around the camera filled: a plain layer that is seen from far, and the finest parts within a few steps. */
import { Mesh } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Placed } from './ground.ts';
import { geometryOf, join, readKit } from './kit.ts';
import type { Kit } from './kit.ts';
import type { Materials } from './materials.ts';

/** Edge of a square, and how near the camera has to be to its rim, metres at high quality. Slack keeps a square from coming and going. */
export const LAYERS = [{ file: 'kit_base', size: 40, near: 170 }, { file: 'kit_detail', size: 20, near: 26 }] as const;
export const SLACK = 12;
/** Metres before the first square at which its file is fetched, and milliseconds before a file that did not load is asked for again. */
const AHEAD = 60, RETRY = 5000;
interface Square { x: number; z: number; list: Placed[]; meshes: Mesh[] | null }
const NO_SHADOW = new Set(['room', 'glassClear', 'mirror']);

export function createStreet(s: Services, mats: Materials, placed: readonly Placed[]) {
  const layers = LAYERS.map((l) => { const squares = new Map<string, Square>(); for (const p of placed) { const x = Math.floor(p.q.x / l.size), z = Math.floor(p.q.z / l.size), k = x + ' ' + z, e = squares.get(k); if (e) e.list.push(p); else squares.set(k, { x, z, list: [p], meshes: null }); } return { ...l, squares: [...squares.values()], kit: null as Kit | null, wanted: false, turn: 0, retryAt: 0 }; });
  type Layer = (typeof layers)[number]; let failed: unknown = null; const id = (l: Layer): string => 'beophu_district.' + l.file;
  const drop = (q: Square): void => { for (const m of q.meshes ?? []) { s.scene.remove(m); m.geometry.dispose(); } q.meshes = null; };
  const fill = (l: Layer, q: Square): void => {
    const y = q.list.reduce((n, p) => n + p.seat.y, 0) / q.list.length, origin = [(q.x + 0.5) * l.size, y, (q.z + 0.5) * l.size] as const;
    q.meshes = join(l.kit!, q.list, origin, l.file === 'kit_base').map((j) => { const m = new Mesh(geometryOf(j), mats.street(j.slot)); m.name = 'beophu ' + l.file + ' ' + q.x + ' ' + q.z + ' ' + j.slot; m.position.set(...origin); m.updateMatrixWorld(true); m.matrixAutoUpdate = false; m.castShadow = l.file === 'kit_base' && !NO_SHADOW.has(j.slot); m.receiveShadow = j.slot !== 'glassClear'; if (j.slot === 'glassClear') m.renderOrder = 3; s.scene.add(m); return m; });
  };
  const want = async (l: Layer, on: boolean): Promise<void> => {
    if (l.wanted === on || (on && performance.now() < l.retryAt)) return; l.wanted = on; const turn = ++l.turn; if (!on) { for (const q of l.squares) drop(q); if (l.kit) { l.kit = null; s.assets.release(id(l)); } return; }
    let scene: Object3D; try { ({ scene } = await s.assets.load<{ scene: Object3D }>(id(l))); } catch (e) { if (turn === l.turn) { l.wanted = false; l.retryAt = performance.now() + RETRY; } throw e; }
    // Asked for something else while the file was on its way.
    if (turn !== l.turn) { if (!l.wanted) s.assets.release(id(l)); return; } l.kit = readKit(scene);
  };
  return {
    layers,
    update(x: number, z: number): void {
      if (failed !== null) { const e = failed; failed = null; throw new Error('beophu_district: a file of the street did not load', { cause: e }); }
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
    dispose(): void { for (const l of layers) void want(l, false); },
  };
}
export type Street = ReturnType<typeof createStreet>;
