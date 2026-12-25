import { Color, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import type { MeshStandardMaterial, Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Seat } from './ground.ts';
import { markGlow } from './materials.ts';
import type { LifeMaterials } from './materials.ts';
import { KINDS } from './sites.ts';
import type { ModelName, Stand } from './sites.ts';

/** Metres a camera has to go back before a model changes again, metres before the last sight at which a file is asked for, and milliseconds before a file that did not load is asked for again. */
export const SLACK = 5, AHEAD = 25, RETRY = 5000;
/** Frames in which a new fine model is drawn on top of the plain one. The renderer leaves out what has no shader or picture yet, and nothing may be gone meanwhile. */
export const WARM = 45;
export type Lod = 0 | 1;
export interface Placed { q: Stand; seat: Seat; /** the frame of the model on the map */ matrix: Matrix4 }
const RIGHT = new Vector3(), UP = new Vector3(), FRONT = new Vector3(), ONE = new Vector3(1, 1, 1);
/** Turned towards the street and laid on the slope. */
export function frameOf(q: Stand, s: Seat): Matrix4 {
  const c = Math.cos(q.turn), n = Math.sin(q.turn); RIGHT.set(c, s.riseX, -n).normalize(); FRONT.set(n, s.riseZ, c); UP.crossVectors(FRONT, RIGHT).normalize(); FRONT.crossVectors(RIGHT, UP);
  const turn = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(RIGHT, UP, FRONT)); return new Matrix4().compose(new Vector3(q.x, s.y, q.z), turn, ONE);
}

interface Part { /** frames left until it may stand alone */ warm: number; wanted: boolean; turn: number; retryAt: number; mesh: InstancedMesh | null; /** packed corners to metres */ unpack: Matrix4; shown: string }
/** All things of one model: one file and one draw for each distance, however many of them stand in the street. */
export function createCrowd(s: Services, mats: LifeMaterials, model: ModelName, list: readonly Placed[]) {
  const kind = KINDS[model], parts: readonly [Part, Part] = [0, 1].map(() => ({ warm: 0, wanted: false, turn: 0, retryAt: 0, mesh: null, unpack: new Matrix4(), shown: '' })) as unknown as [Part, Part], near = new Set<number>(), there = new Set<number>(), paint = new Color(), at = new Matrix4(); let failed: unknown = null;
  const idOf = (lod: Lod): string => 'chamsari_life.' + model + '.lod' + lod;
  const drop = (p: Part, lod: Lod): void => {
    const m = p.mesh; if (!m) return; p.mesh = null; p.shown = ''; s.scene.remove(m); const k = m.material as MeshStandardMaterial; for (const t of new Set([k.map, k.normalMap, k.roughnessMap, k.metalnessMap, k.aoMap])) t?.dispose();
    m.geometry.dispose(); m.dispose(); mats.drop(k as unknown as Parameters<LifeMaterials['drop']>[0]); s.assets.release(idOf(lod));
  };
  const want = async (lod: Lod, on: boolean): Promise<void> => {
    const p = parts[lod]; if (p.wanted === on || (on && performance.now() < p.retryAt)) return; p.wanted = on; const turn = ++p.turn; if (!on) { drop(p, lod); return; }
    let scene: Object3D; try { ({ scene } = await s.assets.load<{ scene: Object3D }>(idOf(lod))); } catch (e) { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + RETRY; } throw e; }
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) s.assets.release(idOf(lod)); return; }
    let found: Mesh | null = null; scene.updateMatrixWorld(true); scene.traverse((o) => { if (o instanceof Mesh) found ??= o; }); const one = found as Mesh | null; if (!one) throw new Error(idOf(lod) + ' has no mesh');
    p.unpack.copy(one.matrixWorld); if (!one.geometry.getAttribute('aGlow')) markGlow(one.geometry, p.unpack, kind.glow);
    const m = new InstancedMesh(one.geometry, mats.dress(one.material as MeshStandardMaterial), list.length); m.name = idOf(lod); m.castShadow = m.receiveShadow = true; m.count = 0; m.visible = false;
    // Set once for all places, so the buffer exists before the shader is written.
    list.forEach((l, i) => { m.setMatrixAt(i, at.multiplyMatrices(l.matrix, p.unpack)); m.setColorAt(i, paint.set(0xffffff)); }); p.mesh = m; p.warm = WARM; m.frustumCulled = lod === 1; s.scene.add(m);
  };
  const ask = (lod: Lod, on: boolean): void => { want(lod, on).catch((e: unknown) => { failed = e; }); };
  const show = (p: Part, which: readonly number[]): void => {
    const m = p.mesh, key = which.join(); if (!m || key === p.shown) return; p.shown = key; m.count = which.length; m.visible = which.length > 0; if (!which.length) return;
    which.forEach((i, k) => { const { q, matrix } = list[i]!; m.setMatrixAt(k, at.multiplyMatrices(matrix, p.unpack)); m.setColorAt(k, paint.set(kind.paints[Math.min(kind.paints.length - 1, Math.floor(q.shade * kind.paints.length))]!)); });
    m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; m.computeBoundingSphere(); m.computeBoundingBox();
  };
  return {
    model, list,
    update(x: number, z: number): void {
      if (failed !== null) { const e = failed; failed = null; throw new Error('chamsari_life.' + model + ' did not load', { cause: e }); }
      let least = Infinity, first = 0; list.forEach(({ q }, i) => { const d = Math.hypot(x - q.x, z - q.z); if (d < least) { least = d; first = i; } if (d < (near.has(i) ? kind.near + SLACK : kind.near)) near.add(i); else near.delete(i); if (d < (there.has(i) ? kind.gone + SLACK : kind.gone)) there.add(i); else there.delete(i); });
      ask(1, least < kind.gone + (parts[1].wanted ? AHEAD + SLACK : AHEAD)); ask(0, least < kind.near + (parts[0].wanted ? AHEAD + SLACK : AHEAD));
      // The fine file comes while the thing is still far away. The nearest one is then drawn in both versions for a moment, also behind the camera, and the plain ones go only afterwards.
      const f = parts[0], all = [...there].sort((a, b) => a - b), close = all.filter((i) => near.has(i)), alone = f.mesh !== null && f.warm === 0; if (f.mesh && f.warm > 0 && --f.warm === 0) f.mesh.frustumCulled = true;
      show(f, !alone && !close.includes(first) && there.has(first) ? [...close, first] : close); show(parts[1], alone ? all.filter((i) => !near.has(i)) : all);
    },
    state: () => ({ loaded: ([0, 1] as const).filter((l) => parts[l].mesh), shown: parts.map((p) => (p.mesh?.visible ? p.mesh.count : 0)) }),
    dispose(): void { ask(0, false); ask(1, false); },
  };
}
export type Crowd = ReturnType<typeof createCrowd>;
