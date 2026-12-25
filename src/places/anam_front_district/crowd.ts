import { InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh } from 'three/webgpu';
import type { MeshStandardMaterial, MeshStandardNodeMaterial, Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Seat } from './ground.ts';
import type { DistrictMaterials } from './materials.ts';
import { KINDS, shiftOf } from './sites.ts';
import type { Stand, ThingName } from './sites.ts';

/** Metres a camera has to go back before a model changes again, metres before the last sight at which a file is asked for, and milliseconds before a file that did not load is asked for again. */
export const SLACK = 5, AHEAD = 25, RETRY = 5000;
/** Frames in which a new fine model is drawn on top of the plain one, so that nothing is gone while its buffers are on their way. */
export const WARM = 30;
/** Things that are seen from at least this far keep their shadow in the plain version, metres. */
const TALL = 120;
export type Lod = 0 | 1;
export interface Placed { q: Stand; seat: Seat; /** the frame of the model on the map */ matrix: Matrix4 }
export interface Shared { street: MeshStandardNodeMaterial; pane: MeshStandardNodeMaterial }
interface Piece { mesh: InstancedMesh; /** packed corners to metres */ unpack: Matrix4; /** made for this file alone */ own: MeshStandardNodeMaterial | null }
interface Part { warm: number; wanted: boolean; turn: number; retryAt: number; pieces: Piece[]; shown: string }

/** All things of one model: one file for each distance, and one draw for each surface in it, however many of them stand in the street. */
export function createCrowd(s: Services, mats: DistrictMaterials, shared: Shared, model: ThingName, list: readonly Placed[]) {
  const kind = KINDS[model], parts = [0, 1].map((): Part => ({ warm: 0, wanted: false, turn: 0, retryAt: 0, pieces: [], shown: '' })) as [Part, Part], near = new Set<number>(), there = new Set<number>(), at = new Matrix4(); let failed: unknown = null;
  const idOf = (lod: Lod): string => 'anam_front_district.' + model + '.lod' + lod;
  const drop = (p: Part, lod: Lod): void => {
    if (!p.pieces.length) return;
    for (const { mesh, own } of p.pieces) { s.scene.remove(mesh); mesh.geometry.dispose(); mesh.dispose(); if (own) { for (const t of new Set([own.map, own.normalMap, own.roughnessMap, own.metalnessMap, own.aoMap])) t?.dispose(); mats.drop(own); } }
    p.pieces = []; p.shown = ''; s.assets.release(idOf(lod));
  };
  const want = async (lod: Lod, on: boolean): Promise<void> => {
    const p = parts[lod]; if (p.wanted === on || (on && performance.now() < p.retryAt)) return; p.wanted = on; const turn = ++p.turn; if (!on) { drop(p, lod); return; }
    let scene: Object3D; try { ({ scene } = await s.assets.load<{ scene: Object3D }>(idOf(lod))); } catch (e) { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + RETRY; } throw e; }
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) s.assets.release(idOf(lod)); return; }
    const found: Mesh[] = []; scene.updateMatrixWorld(true); scene.traverse((o) => { if (o instanceof Mesh) found.push(o); }); if (!found.length) throw new Error(idOf(lod) + ' has no mesh');
    p.pieces = found.map((one): Piece => {
      const glass = one.name.startsWith('glass'), own = kind.style === 'scan' ? mats.scan(one.material as MeshStandardMaterial) : null, m = new InstancedMesh(one.geometry, own ?? (glass ? shared.pane : shared.street), list.length), unpack = one.matrixWorld.clone(); m.name = idOf(lod) + (glass ? '.glass' : '');
      m.castShadow = !glass && kind.style !== 'scan' && (lod === 0 || kind.gone >= TALL); m.receiveShadow = !glass; if (glass) m.renderOrder = 3; m.count = 0; m.visible = false; m.frustumCulled = lod === 1; if (kind.style === 'kit') one.geometry.setAttribute('aShift', new InstancedBufferAttribute(new Float32Array(list.length * 2), 2));
      list.forEach((l, i) => { m.setMatrixAt(i, at.multiplyMatrices(l.matrix, unpack)); }); s.scene.add(m); return { mesh: m, unpack, own };
    });
    p.warm = WARM;
  };
  const ask = (lod: Lod, on: boolean): void => { want(lod, on).catch((e: unknown) => { failed = e; }); };
  const show = (p: Part, which: readonly number[]): void => {
    const key = which.join(); if (!p.pieces.length || key === p.shown) return; p.shown = key;
    for (const { mesh: m, unpack } of p.pieces) {
      m.count = which.length; m.visible = which.length > 0; if (!which.length) continue; const shift = m.geometry.getAttribute('aShift') as InstancedBufferAttribute | undefined;
      which.forEach((i, k) => { const { q, matrix } = list[i]!; m.setMatrixAt(k, at.multiplyMatrices(matrix, unpack)); shift?.setXY(k, ...shiftOf(q)); }); m.instanceMatrix.needsUpdate = true; if (shift) shift.needsUpdate = true; m.computeBoundingSphere(); m.computeBoundingBox();
    }
  };
  return {
    model, list,
    update(x: number, z: number): void {
      if (failed !== null) { const e = failed; failed = null; throw new Error('anam_front_district.' + model + ' did not load', { cause: e }); }
      let least = Infinity, first = 0; list.forEach(({ q }, i) => { const d = Math.hypot(x - q.x, z - q.z); if (d < least) { least = d; first = i; } if (d < (near.has(i) ? kind.near + SLACK : kind.near)) near.add(i); else near.delete(i); if (d < (there.has(i) ? kind.gone + SLACK : kind.gone)) there.add(i); else there.delete(i); });
      ask(1, least < kind.gone + (parts[1].wanted ? AHEAD + SLACK : AHEAD)); ask(0, least < kind.near + (parts[0].wanted ? AHEAD + SLACK : AHEAD));
      const f = parts[0], all = [...there].sort((a, b) => a - b), close = all.filter((i) => near.has(i)), alone = f.pieces.length > 0 && f.warm === 0; if (f.pieces.length && f.warm > 0 && --f.warm === 0) for (const p of f.pieces) p.mesh.frustumCulled = true;
      show(f, !alone && !close.includes(first) && there.has(first) ? [...close, first] : close); show(parts[1], alone ? all.filter((i) => !near.has(i)) : all);
    },
    state: () => ({ loaded: ([0, 1] as const).filter((l) => parts[l].pieces.length), shown: parts.map((p) => (p.pieces[0]?.mesh.visible ? p.pieces[0].mesh.count : 0)) }),
    dispose(): void { ask(0, false); ask(1, false); },
  };
}
export type Crowd = ReturnType<typeof createCrowd>;
