import { InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh } from 'three/webgpu';
import type { MeshStandardMaterial, MeshStandardNodeMaterial, Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Seat } from './ground.ts';
import type { DistrictMaterials } from './materials.ts';
import { KINDS, shiftOf } from './sites.ts';
import type { Stand, ThingName } from './sites.ts';

/** Metres a camera has to go back before a model changes again, metres before the last sight at which a file is asked for, and milliseconds before a file that did not load is asked for again. */
export const SLACK = 5, AHEAD = 25, RETRY = 5000;
/**
 * Scanned things have 13,000 to 48,000 triangles in the fine version, so from a car only the plain one is drawn: metres of the fine version and of
 * the last sight at most. The fine one comes and goes within a shorter way than the plain one.
 */
export const SCAN_NEAR = 20, SCAN_GONE = 135, NEAR_SLACK = 3, NEAR_AHEAD = 16;
/** Frames in which a new fine model is drawn on top of the plain one, so that nothing is gone while its buffers are on their way. */
export const WARM = 30;
/** Things that are seen from at least this far keep their shadow in the plain version, metres. */
const TALL = 120;
export type Lod = 0 | 1;
export interface Placed { q: Stand; seat: Seat; /** the frame of the model on the map */ matrix: Matrix4 }
export interface Shared { street: MeshStandardNodeMaterial; pane: MeshStandardNodeMaterial }
interface Piece { mesh: InstancedMesh; /** packed corners to metres */ unpack: Matrix4; /** made for this file alone */ own: MeshStandardNodeMaterial | null }
interface Part { warm: number; wanted: boolean; turn: number; retryAt: number; pieces: Piece[]; /** 1 for every thing that is drawn in this version */ shown: Uint8Array }
/** Metres from the camera at which the fine version of a kind is shown, and the last sight of the plain one. */
export const rangeOf = (model: ThingName): readonly [near: number, gone: number] => { const { near, gone, style } = KINDS[model]; return style === 'scan' ? [Math.min(near, SCAN_NEAR), Math.min(gone, SCAN_GONE)] : [near, gone]; };

/** All things of one model: one file for each distance, and one draw for each surface in it, however many of them stand in the street. */
export function createCrowd(s: Services, mats: DistrictMaterials, shared: Shared, model: ThingName, list: readonly Placed[]) {
  const kind = KINDS[model], [nearM, goneM] = rangeOf(model), n = list.length, part = (): Part => ({ warm: 0, wanted: false, turn: 0, retryAt: 0, pieces: [], shown: new Uint8Array(n) }), parts: readonly [Part, Part] = [part(), part()], near = new Uint8Array(n), there = new Uint8Array(n), at = new Matrix4(); let failed: unknown = null;
  const nearIn = nearM ** 2, nearOut = (nearM + NEAR_SLACK) ** 2, goneIn = goneM ** 2, goneOut = (goneM + SLACK) ** 2;
  const idOf = (lod: Lod): string => 'anam_front_district.' + model + '.lod' + lod;
  const drop = (p: Part, lod: Lod): void => {
    if (!p.pieces.length) return;
    for (const { mesh, own } of p.pieces) { s.scene.remove(mesh); mesh.geometry.dispose(); mesh.dispose(); if (own) { for (const t of new Set([own.map, own.normalMap, own.roughnessMap, own.metalnessMap, own.aoMap])) t?.dispose(); mats.drop(own); } }
    p.pieces = []; p.shown.fill(0); s.assets.release(idOf(lod));
  };
  const want = async (lod: Lod, on: boolean): Promise<void> => {
    const p = parts[lod]; if (p.wanted === on || (on && performance.now() < p.retryAt)) return; p.wanted = on; const turn = ++p.turn; if (!on) { drop(p, lod); return; }
    let scene: Object3D; try { ({ scene } = await s.assets.load<{ scene: Object3D }>(idOf(lod))); } catch (e) { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + RETRY; } throw e; }
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) s.assets.release(idOf(lod)); return; }
    const found: Mesh[] = []; scene.updateMatrixWorld(true); scene.traverse((o) => { if (o instanceof Mesh) found.push(o); }); if (!found.length) throw new Error(idOf(lod) + ' has no mesh');
    p.pieces = found.map((one): Piece => {
      const glass = one.name.startsWith('glass'), own = kind.style === 'scan' ? mats.scan(one.material as MeshStandardMaterial) : null, m = new InstancedMesh(one.geometry, own ?? (glass ? shared.pane : shared.street), list.length), unpack = one.matrixWorld.clone(); m.name = idOf(lod) + (glass ? '.glass' : '');
      m.castShadow = !glass && kind.style !== 'scan' && (lod === 0 || kind.gone >= TALL); m.receiveShadow = !glass; if (glass) m.renderOrder = 3; m.count = 0; m.visible = false; m.matrixAutoUpdate = false; m.frustumCulled = lod === 1; if (kind.style === 'kit') one.geometry.setAttribute('aShift', new InstancedBufferAttribute(new Float32Array(list.length * 2), 2));
      list.forEach((l, i) => { m.setMatrixAt(i, at.multiplyMatrices(l.matrix, unpack)); }); s.scene.add(m); return { mesh: m, unpack, own };
    });
    p.warm = WARM;
  };
  // Called in every frame, so nothing is made unless something changes.
  const ask = (lod: Lod, on: boolean): void => { const p = parts[lod]; if (p.wanted === on || (on && performance.now() < p.retryAt)) return; want(lod, on).catch((e: unknown) => { failed = e; }); };
  /** Writes the places of what is shown. */
  const lay = (p: Part): void => {
    for (const { mesh: m, unpack } of p.pieces) {
      const shift = m.geometry.getAttribute('aShift') as InstancedBufferAttribute | undefined; let k = 0;
      for (let i = 0; i < n; i++) { if (!p.shown[i]) continue; const { q, matrix } = list[i]!; m.setMatrixAt(k, at.multiplyMatrices(matrix, unpack)); if (shift) { const [u, v] = shiftOf(q); shift.setXY(k, u, v); } k++; }
      m.count = k; m.visible = k > 0; if (k === 0) continue; m.instanceMatrix.needsUpdate = true; if (shift) shift.needsUpdate = true; m.computeBoundingSphere(); m.computeBoundingBox();
    }
  };
  return {
    model, list,
    update(x: number, z: number): void {
      if (failed !== null) { const e = failed; failed = null; throw new Error('anam_front_district.' + model + ' did not load', { cause: e }); }
      let least = Infinity, first = -1;
      for (let i = 0; i < n; i++) { const { q } = list[i]!, d = (x - q.x) ** 2 + (z - q.z) ** 2; if (d < least) { least = d; first = i; } near[i] = d < (near[i] ? nearOut : nearIn) ? 1 : 0; there[i] = d < (there[i] ? goneOut : goneIn) ? 1 : 0; }
      least = Math.sqrt(least); ask(1, least < goneM + (parts[1].wanted ? AHEAD + SLACK : AHEAD)); ask(0, least < nearM + (parts[0].wanted ? NEAR_AHEAD + SLACK : NEAR_AHEAD));
      const [f, plain] = parts, alone = f.pieces.length > 0 && f.warm === 0; if (f.pieces.length && f.warm > 0 && --f.warm === 0) for (const p of f.pieces) p.mesh.frustumCulled = true;
      // While the fine version is new, the nearest thing is drawn in both.
      let fresh = false, moved = false;
      for (let i = 0; i < n; i++) {
        const a = there[i] && (near[i] || (!alone && i === first)) ? 1 : 0, b = there[i] && !(alone && near[i]) ? 1 : 0;
        if (f.pieces.length && f.shown[i] !== a) { f.shown[i] = a; fresh = true; } if (plain.pieces.length && plain.shown[i] !== b) { plain.shown[i] = b; moved = true; }
      }
      if (fresh) lay(f); if (moved) lay(plain);
    },
    state: () => ({ loaded: ([0, 1] as const).filter((l) => parts[l].pieces.length), shown: parts.map((p) => (p.pieces[0]?.mesh.visible ? p.pieces[0].mesh.count : 0)) }),
    dispose(): void { ask(0, false); ask(1, false); },
  };
}
export type Crowd = ReturnType<typeof createCrowd>;
