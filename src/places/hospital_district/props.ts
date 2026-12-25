import { Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, MeshStandardMaterial, MeshStandardNodeMaterial, Object3D } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Services } from '../../contracts/loop.ts';
import { drape, toGeometry } from './drape.ts';
import type { Materials } from './materials.ts';
import { seat, turned } from './seat.ts';
import type { Overlay } from './seat.ts';
import type { GroundPiece, PropKind, PropSpot } from './types.ts';

/** Metres from the middle of a zone's nearest thing at which the fine and the plain models are shown. */
const NEAR = 48, GONE = 210, SLACK = 8, CLEAR: readonly string[] = ['clear', 'decal', 'letters'];
/**
 * Tripo Wave 2 props: metres from the camera at which the fine version is shown, which has 14,000 to 30,000 triangles and is for people on foot, and
 * the last sight of the plain one. The fine one comes and goes within a shorter way.
 */
export const TRIPO_NEAR = 18, TRIPO_GONE = 130, TRIPO_SLACK = 5, TRIPO_AHEAD = 25, NEAR_SLACK = 3, NEAR_AHEAD = 16, TRIPO_WARM = 30, TRIPO_RETRY = 5000;
const NEAR_IN = TRIPO_NEAR ** 2, NEAR_OUT = (TRIPO_NEAR + NEAR_SLACK) ** 2, GONE_IN = TRIPO_GONE ** 2, GONE_OUT = (TRIPO_GONE + TRIPO_SLACK) ** 2;
const UP = new Vector3(0, 1, 0);
/** Models of the Tripo Wave 2 lane, by the thing they replace or add. Files are hospital_district.tripo.<name>.lod0 / .lod1. */
export const TRIPO: Readonly<Record<string, string>> = {
  stretcher_bay: 'hosp_stretcher',
  wheelchair_bay: 'hosp_wheelchair',
  shuttle_shelter: 'hosp_shuttle_shelter',
  bench_planter: 'hosp_bench_planter',
  barrier: 'hosp_barrier_gate',
  hosp_kiosk: 'hosp_kiosk',
  pharmacy_sign: 'hosp_pharmacy_sign',
};
const tripoId = (kind: string, lod: Lod): string | null => (TRIPO[kind] ? 'hospital_district.tripo.' + TRIPO[kind] + '.lod' + lod : null);
interface Placed extends PropSpot { y: number; matrix: Matrix4 }
type Lod = 0 | 1;
interface TripoPiece { mesh: InstancedMesh; unpack: Matrix4; own: MeshStandardNodeMaterial }
interface TripoPart { warm: number; wanted: boolean; turn: number; retryAt: number; pieces: TripoPiece[]; /** 1 for every thing that is drawn in this version */ shown: Uint8Array }

/** Everything loose on the ground, and the ground pieces themselves. Procedural props are merged per zone; Tripo Wave 2 props stream per kind in a fine and a plain version. */
export function createProps(s: Services, mats: Materials, kinds: Readonly<Record<string, PropKind>>, spots: readonly PropSpot[], pieces: readonly GroundPiece[], over: Overlay | null) {
  const placed: Placed[] = spots.map((q) => { const k = kinds[q.kind]; if (!k) throw new Error('hospital_district has no thing called ' + q.kind); const y = seat(s.world, q, k, over); return { ...q, y, matrix: new Matrix4().compose(new Vector3(q.x, y, q.z), new Quaternion().setFromAxisAngle(UP, q.yaw), new Vector3(1, 1, 1)) }; });
  const zones = [...new Set(placed.map((q) => q.zone))].map((id) => ({ id, things: placed.filter((q) => q.zone === id), groups: [null, null] as [Group | null, Group | null], lod: null as Lod | null }));
  const stock: [Map<string, Map<string, BufferGeometry>> | null, Map<string, Map<string, BufferGeometry>> | null] = [null, null], owned: BufferGeometry[] = [];
  let asked = false, failed: unknown = null, ground: Group | null = null;

  const hasTripo = (kind: string): boolean => { const id = tripoId(kind, 0); return id !== null && s.assets.has(id); };
  const tripoCrowds = Object.keys(TRIPO).map((kind) => {
    const list = placed.filter((q) => q.kind === kind), n = list.length, modelled = hasTripo(kind), part = (): TripoPart => ({ warm: 0, wanted: false, turn: 0, retryAt: 0, pieces: [], shown: new Uint8Array(n) }), parts: readonly [TripoPart, TripoPart] = [part(), part()], near = new Uint8Array(n), there = new Uint8Array(n), at = new Matrix4();
    const drop = (p: TripoPart, lod: Lod): void => {
      if (!p.pieces.length) return;
      for (const { mesh, own } of p.pieces) { s.scene.remove(mesh); mesh.geometry.dispose(); mesh.dispose(); for (const t of new Set([own.map, own.normalMap, own.roughnessMap, own.metalnessMap, own.aoMap])) t?.dispose(); mats.dropScan(own); }
      p.pieces = []; p.shown.fill(0); const id = tripoId(kind, lod); if (id) s.assets.release(id);
    };
    const want = async (lod: Lod, on: boolean): Promise<void> => {
      const id = tripoId(kind, lod); if (!id || !s.assets.has(id)) return;
      const p = parts[lod]; if (p.wanted === on || (on && performance.now() < p.retryAt)) return; p.wanted = on; const turn = ++p.turn; if (!on) { drop(p, lod); return; }
      let scene: Object3D; try { ({ scene } = await s.assets.load<{ scene: Object3D }>(id)); } catch (e) { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + TRIPO_RETRY; } throw e; }
      if (turn !== p.turn) { if (!p.wanted) s.assets.release(id); return; }
      const found: Mesh[] = []; scene.updateMatrixWorld(true); scene.traverse((o) => { if (o instanceof Mesh) found.push(o); }); if (!found.length) throw new Error(id + ' has no mesh');
      p.pieces = found.map((one): TripoPiece => {
        const own = mats.scan(one.material as MeshStandardMaterial), m = new InstancedMesh(one.geometry, own, list.length), unpack = one.matrixWorld.clone();
        m.name = id; m.castShadow = false; m.receiveShadow = true; m.count = 0; m.visible = false; m.matrixAutoUpdate = false; m.frustumCulled = lod === 1;
        list.forEach((l, i) => { m.setMatrixAt(i, at.multiplyMatrices(l.matrix, unpack)); }); s.scene.add(m); return { mesh: m, unpack, own };
      });
      p.warm = TRIPO_WARM;
    };
    // Called in every frame, so nothing is made unless something changes.
    const ask = (lod: Lod, on: boolean): void => { const p = parts[lod]; if (p.wanted === on || (on && performance.now() < p.retryAt)) return; want(lod, on).catch((e: unknown) => { failed = e; }); };
    /** Writes the places of what is shown. */
    const lay = (p: TripoPart): void => {
      for (const { mesh: m, unpack } of p.pieces) {
        let k = 0; for (let i = 0; i < n; i++) if (p.shown[i]) m.setMatrixAt(k++, at.multiplyMatrices(list[i]!.matrix, unpack));
        m.count = k; m.visible = k > 0; if (k === 0) continue;
        m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.computeBoundingBox();
      }
    };
    return {
      kind, list,
      update(x: number, z: number): void {
        if (!modelled) return;
        let least = Infinity, first = -1;
        for (let i = 0; i < n; i++) {
          const q = list[i]!, d = (x - q.x) ** 2 + (z - q.z) ** 2; if (d < least) { least = d; first = i; }
          near[i] = d < (near[i] ? NEAR_OUT : NEAR_IN) ? 1 : 0; there[i] = d < (there[i] ? GONE_OUT : GONE_IN) ? 1 : 0;
        }
        least = Math.sqrt(least); ask(1, least < TRIPO_GONE + (parts[1].wanted ? TRIPO_AHEAD + TRIPO_SLACK : TRIPO_AHEAD)); ask(0, least < TRIPO_NEAR + (parts[0].wanted ? NEAR_AHEAD + TRIPO_SLACK : NEAR_AHEAD));
        const [f, plain] = parts, alone = f.pieces.length > 0 && f.warm === 0;
        if (f.pieces.length && f.warm > 0 && --f.warm === 0) for (const p of f.pieces) p.mesh.frustumCulled = true;
        // While the fine version is new, the nearest thing is drawn in both.
        let fresh = false, moved = false;
        for (let i = 0; i < n; i++) {
          const a = there[i] && (near[i] || (!alone && i === first)) ? 1 : 0, b = there[i] && !(alone && near[i]) ? 1 : 0;
          if (f.pieces.length && f.shown[i] !== a) { f.shown[i] = a; fresh = true; } if (plain.pieces.length && plain.shown[i] !== b) { plain.shown[i] = b; moved = true; }
        }
        if (fresh) lay(f); if (moved) lay(plain);
      },
      dispose(): void { void want(0, false); void want(1, false); },
    };
  }).filter((c) => c.list.length > 0);

  /** Splits the file into things and their surfaces. Meshes are called thing|surface. */
  const take = async (lod: Lod): Promise<void> => {
    const { scene } = await s.assets.load<{ scene: Object3D }>('hospital_district.props.lod' + lod), m = new Map<string, Map<string, BufferGeometry>>(); scene.updateMatrixWorld(true);
    scene.traverse((c) => { if (!(c instanceof Mesh)) return; const own = c.material as Material, [kind, slot] = own.name.split('|') as [string, string]; own.dispose(); c.geometry.applyMatrix4(c.matrixWorld); let k = m.get(kind); if (!k) m.set(kind, (k = new Map())); k.set(slot, c.geometry); });
    stock[lod] = m;
  };
  const assemble = (things: readonly Placed[], lod: Lod): Group => {
    const g = new Group(), bySlot = new Map<string, BufferGeometry[]>();
    for (const q of things) { if (hasTripo(q.kind)) continue; const k = stock[lod]!.get(q.kind); if (!k) throw new Error('hospital_district.props.lod' + lod + ' lacks ' + q.kind); for (const [slot, geo] of k) { const c = geo.clone().applyMatrix4(q.matrix); let l = bySlot.get(slot); if (!l) bySlot.set(slot, (l = [])); l.push(c); } }
    for (const [slot, l] of bySlot) { const geo = mergeGeometries(l); for (const c of l) c.dispose(); owned.push(geo); const m = new Mesh(geo, mats.outside(slot)), clear = CLEAR.includes(slot); m.name = slot; m.castShadow = lod === 0 && !clear; m.receiveShadow = !clear; if (clear) m.renderOrder = slot === 'clear' ? 2 : 1; m.matrixAutoUpdate = false; g.add(m); }
    g.visible = false; g.matrixAutoUpdate = false; s.scene.add(g); return g;
  };
  return {
    placed,
    addCollision(): void {
      for (const q of placed) for (const b of kinds[q.kind]!.boxes) { const [x0, x1, y0, y1, z0, z1] = b as [number, number, number, number, number, number], [x, z] = turned(q, (x0 + x1) / 2, (z0 + z1) / 2); s.physics.addStatic('hospital_district.props', { shape: 'box', half: { x: (x1 - x0) / 2, y: (y1 - y0) / 2, z: (z1 - z0) / 2 } }, { x, y: q.y + (y0 + y1) / 2, z }, q.yaw, 'stone'); }
    },
    layGround(): void {
      ground = new Group(); ground.name = 'hospital_district ground'; const o = [pieces[0]!.ring[0]![0]!, 0, pieces[0]!.ring[0]![1]!]; ground.position.set(o[0]!, 0, o[2]!);
      for (const slot of new Set(pieces.map((p) => p.slot))) { const geo = toGeometry(drape(s.world, pieces.filter((p) => p.slot === slot), o, (x, z) => over?.(x, z) ?? -Infinity)); owned.push(geo); const m = new Mesh(geo, mats.laid(slot)); m.name = slot; m.receiveShadow = true; m.renderOrder = slot === 'decal' ? 1 : 0; m.matrixAutoUpdate = false; ground.add(m); }
      ground.updateMatrixWorld(true); ground.matrixAutoUpdate = false; s.scene.add(ground);
    },
    update(x: number, z: number): void {
      if (failed !== null) { const e = failed; failed = null; throw new Error('the things of hospital_district did not load', { cause: e }); }
      for (const c of tripoCrowds) c.update(x, z);
      for (const zone of zones) {
        let d = Infinity; for (let i = 0; i < zone.things.length; i++) { const q = zone.things[i]!; d = Math.min(d, Math.hypot(q.x - x, q.z - z)); }
        const lod: Lod | null = d < NEAR + (zone.lod === 0 ? SLACK : 0) ? 0 : d < GONE + (zone.lod === 1 ? SLACK : 0) ? 1 : null;
        if (lod !== null && !asked) { asked = true; Promise.all([take(0), take(1)]).catch((e: unknown) => { failed = e; }); }
        if (!stock[0] || !stock[1]) continue; if (lod !== null && !zone.groups[lod]) zone.groups[lod] = assemble(zone.things, lod);
        if (lod !== zone.lod) { zone.lod = lod; zone.groups.forEach((g, i) => { if (g) g.visible = i === lod; }); }
      }
    },
    dispose(): void { for (const c of tripoCrowds) c.dispose(); for (const q of zones) for (const g of q.groups) if (g) s.scene.remove(g); if (ground) s.scene.remove(ground); for (const g of owned) g.dispose(); for (const m of stock) if (m) for (const k of m.values()) for (const g of k.values()) g.dispose(); s.physics.removeOwner('hospital_district.props'); for (const l of [0, 1]) if (stock[l]) s.assets.release('hospital_district.props.lod' + l); owned.length = 0; },
  };
}
export type Props = ReturnType<typeof createProps>;
