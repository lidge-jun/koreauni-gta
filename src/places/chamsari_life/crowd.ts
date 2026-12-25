import { Color, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import type { MeshStandardMaterial, Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Seat } from './ground.ts';
import { markGlow } from './materials.ts';
import type { LifeMaterials } from './materials.ts';
import { KINDS, sizeOf } from './sites.ts';
import type { ModelName, Stand } from './sites.ts';

/** Metres a camera has to go back before a model changes again, metres before the last sight at which a file is asked for, and milliseconds before a file that did not load is asked for again. */
export const SLACK = 5, AHEAD = 25, RETRY = 5000;
/** The same for the fine version, which has five times the triangles: it is for people on foot, so it comes and goes close by. */
export const NEAR_SLACK = 3, NEAR_AHEAD = 16;
/** Metres from the camera at which the fine version is shown at most. What is taller than a person is looked at from further away. */
export const nearOf = (model: ModelName): number => Math.min(KINDS[model].near, sizeOf(model)[2] > 1.8 ? 20 : 16);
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

interface Part { /** frames left until it may stand alone */ warm: number; wanted: boolean; turn: number; retryAt: number; mesh: InstancedMesh | null; /** packed corners to metres */ unpack: Matrix4; /** 1 for every thing that is drawn in this version */ shown: Uint8Array }
/** All things of one model: one file and one draw for each distance, however many of them stand in the street. */
export function createCrowd(s: Services, mats: LifeMaterials, model: ModelName, list: readonly Placed[]) {
  const kind = KINDS[model], n = list.length, part = (): Part => ({ warm: 0, wanted: false, turn: 0, retryAt: 0, mesh: null, unpack: new Matrix4(), shown: new Uint8Array(n) }), parts: readonly [Part, Part] = [part(), part()], near = new Uint8Array(n), there = new Uint8Array(n), paint = new Color(), at = new Matrix4(); let failed: unknown = null;
  const nearM = nearOf(model), nearIn = nearM ** 2, nearOut = (nearM + NEAR_SLACK) ** 2, goneIn = kind.gone ** 2, goneOut = (kind.gone + SLACK) ** 2;
  const idOf = (lod: Lod): string => 'chamsari_life.' + model + '.lod' + lod;
  const drop = (p: Part, lod: Lod): void => {
    const m = p.mesh; if (!m) return; p.mesh = null; p.shown.fill(0); s.scene.remove(m); const k = m.material as MeshStandardMaterial; for (const t of new Set([k.map, k.normalMap, k.roughnessMap, k.metalnessMap, k.aoMap])) t?.dispose();
    m.geometry.dispose(); m.dispose(); mats.drop(k as unknown as Parameters<LifeMaterials['drop']>[0]); s.assets.release(idOf(lod));
  };
  const want = async (lod: Lod, on: boolean): Promise<void> => {
    const p = parts[lod]; if (p.wanted === on || (on && performance.now() < p.retryAt)) return; p.wanted = on; const turn = ++p.turn; if (!on) { drop(p, lod); return; }
    let scene: Object3D; try { ({ scene } = await s.assets.load<{ scene: Object3D }>(idOf(lod))); } catch (e) { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + RETRY; } throw e; }
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) s.assets.release(idOf(lod)); return; }
    let found: Mesh | null = null; scene.updateMatrixWorld(true); scene.traverse((o) => { if (o instanceof Mesh) found ??= o; }); const one = found as Mesh | null; if (!one) throw new Error(idOf(lod) + ' has no mesh');
    p.unpack.copy(one.matrixWorld); if (!one.geometry.getAttribute('aGlow')) markGlow(one.geometry, p.unpack, kind.glow);
    const m = new InstancedMesh(one.geometry, mats.dress(one.material as MeshStandardMaterial), list.length); m.name = idOf(lod); m.castShadow = false; m.receiveShadow = true; m.count = 0; m.visible = false; m.matrixAutoUpdate = false;
    // Set once for all places, so the buffer exists before the shader is written.
    list.forEach((l, i) => { m.setMatrixAt(i, at.multiplyMatrices(l.matrix, p.unpack)); m.setColorAt(i, paint.set(0xffffff)); }); p.mesh = m; p.warm = WARM; m.frustumCulled = lod === 1; s.scene.add(m);
  };
  // Called in every frame, so nothing is made unless something changes.
  const ask = (lod: Lod, on: boolean): void => { const p = parts[lod]; if (p.wanted === on || (on && performance.now() < p.retryAt)) return; want(lod, on).catch((e: unknown) => { failed = e; }); };
  /** Writes the places and paints of what is shown. */
  const lay = (p: Part): void => {
    const m = p.mesh!; let k = 0;
    for (let i = 0; i < n; i++) { if (!p.shown[i]) continue; const { q, matrix } = list[i]!; m.setMatrixAt(k, at.multiplyMatrices(matrix, p.unpack)); m.setColorAt(k, paint.set(kind.paints[Math.min(kind.paints.length - 1, Math.floor(q.shade * kind.paints.length))]!)); k++; }
    m.count = k; m.visible = k > 0; if (k === 0) return; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; m.computeBoundingSphere(); m.computeBoundingBox();
  };
  return {
    model, list,
    update(x: number, z: number): void {
      if (failed !== null) { const e = failed; failed = null; throw new Error('chamsari_life.' + model + ' did not load', { cause: e }); }
      let least = Infinity, first = -1;
      for (let i = 0; i < n; i++) { const { q } = list[i]!, d = (x - q.x) ** 2 + (z - q.z) ** 2; if (d < least) { least = d; first = i; } near[i] = d < (near[i] ? nearOut : nearIn) ? 1 : 0; there[i] = d < (there[i] ? goneOut : goneIn) ? 1 : 0; }
      least = Math.sqrt(least); ask(1, least < kind.gone + (parts[1].wanted ? AHEAD + SLACK : AHEAD)); ask(0, least < nearM + (parts[0].wanted ? NEAR_AHEAD + SLACK : NEAR_AHEAD));
      // The fine file comes while the thing is still far away. The nearest one is then drawn in both versions for a moment, also behind the camera, and the plain ones go only afterwards.
      const [f, plain] = parts, alone = f.mesh !== null && f.warm === 0; if (f.mesh && f.warm > 0 && --f.warm === 0) f.mesh.frustumCulled = true;
      let fresh = false, moved = false;
      for (let i = 0; i < n; i++) {
        const a = there[i] && (near[i] || (!alone && i === first)) ? 1 : 0, b = there[i] && !(alone && near[i]) ? 1 : 0;
        if (f.mesh && f.shown[i] !== a) { f.shown[i] = a; fresh = true; } if (plain.mesh && plain.shown[i] !== b) { plain.shown[i] = b; moved = true; }
      }
      if (fresh) lay(f); if (moved) lay(plain);
    },
    state: () => ({ loaded: ([0, 1] as const).filter((l) => parts[l].mesh), shown: parts.map((p) => (p.mesh?.visible ? p.mesh.count : 0)) }),
    dispose(): void { ask(0, false); ask(1, false); },
  };
}
export type Crowd = ReturnType<typeof createCrowd>;
