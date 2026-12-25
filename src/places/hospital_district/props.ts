import { Group, Matrix4, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, Object3D } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Services } from '../../contracts/loop.ts';
import { drape, toGeometry } from './drape.ts';
import type { Materials } from './materials.ts';
import { groundAt, seat, turned } from './seat.ts';
import type { Overlay } from './seat.ts';
import type { GroundPiece, PropKind, PropSpot } from './types.ts';

/** Metres from the middle of a zone's nearest thing at which the fine and the plain models are shown. */
const NEAR = 48, GONE = 210, SLACK = 8, CLEAR: readonly string[] = ['clear', 'decal', 'letters'];
const UP = new Vector3(0, 1, 0);
/** Models of the Tripo lane, by the thing they replace. A file only has to be listed in the manifest to be used. */
export const TRIPO: Readonly<Record<string, string>> = { stretcher_bay: 'hosp_stretcher', wheelchair_bay: 'hosp_wheelchair', shuttle_shelter: 'hosp_shuttle_shelter', bench_planter: 'hosp_bench_planter', barrier: 'hosp_barrier_gate' };
const tripoId = (kind: string): string | null => (TRIPO[kind] ? 'hospital_district.tripo.' + TRIPO[kind] : null);
interface Placed extends PropSpot { y: number; matrix: Matrix4 }
type Lod = 0 | 1;

/** Everything loose on the ground, and the ground pieces themselves. Things of one zone are drawn together, one draw for every surface. */
export function createProps(s: Services, mats: Materials, kinds: Readonly<Record<string, PropKind>>, spots: readonly PropSpot[], pieces: readonly GroundPiece[], over: Overlay | null) {
  const placed: Placed[] = spots.map((q) => { const k = kinds[q.kind]; if (!k) throw new Error('hospital_district has no thing called ' + q.kind); const y = seat(s.world, q, k, over); return { ...q, y, matrix: new Matrix4().compose(new Vector3(q.x, y, q.z), new Quaternion().setFromAxisAngle(UP, q.yaw), new Vector3(1, 1, 1)) }; });
  const zones = [...new Set(placed.map((q) => q.zone))].map((id) => ({ id, things: placed.filter((q) => q.zone === id), groups: [null, null] as [Group | null, Group | null], lod: null as Lod | null }));
  const stock: [Map<string, Map<string, BufferGeometry>> | null, Map<string, Map<string, BufferGeometry>> | null] = [null, null], owned: BufferGeometry[] = [], guests: Object3D[] = []; let asked = false, failed: unknown = null, ground: Group | null = null;

  /** Splits the file into things and their surfaces. Meshes are called thing|surface. */
  const take = async (lod: Lod): Promise<void> => {
    const { scene } = await s.assets.load<{ scene: Object3D }>('hospital_district.props.lod' + lod), m = new Map<string, Map<string, BufferGeometry>>(); scene.updateMatrixWorld(true);
    scene.traverse((c) => { if (!(c instanceof Mesh)) return; const own = c.material as Material, [kind, slot] = own.name.split('|') as [string, string]; own.dispose(); c.geometry.applyMatrix4(c.matrixWorld); let k = m.get(kind); if (!k) m.set(kind, (k = new Map())); k.set(slot, c.geometry); });
    stock[lod] = m;
  };
  const assemble = (things: readonly Placed[], lod: Lod): Group => {
    const g = new Group(), bySlot = new Map<string, BufferGeometry[]>();
    for (const q of things) { const id = tripoId(q.kind); if (id && s.assets.has(id)) continue; const k = stock[lod]!.get(q.kind); if (!k) throw new Error('hospital_district.props.lod' + lod + ' lacks ' + q.kind); for (const [slot, geo] of k) { const c = geo.clone().applyMatrix4(q.matrix); let l = bySlot.get(slot); if (!l) bySlot.set(slot, (l = [])); l.push(c); } }
    for (const [slot, l] of bySlot) { const geo = mergeGeometries(l); for (const c of l) c.dispose(); owned.push(geo); const m = new Mesh(geo, mats.outside(slot)), clear = CLEAR.includes(slot); m.name = slot; m.castShadow = lod === 0 && !clear; m.receiveShadow = !clear; if (clear) m.renderOrder = slot === 'clear' ? 2 : 1; m.matrixAutoUpdate = false; g.add(m); }
    g.visible = false; g.matrixAutoUpdate = false; s.scene.add(g); return g;
  };
  /** Finished models with their own pictures, standing where ours would. Their foot point is the middle of their base. */
  const invite = async (): Promise<void> => { for (const q of placed) { const id = tripoId(q.kind); if (!id || !s.assets.has(id)) continue; const o = (await s.assets.load<{ scene: Object3D }>(id)).scene.clone(true); o.traverse((c) => { if (c instanceof Mesh) c.castShadow = c.receiveShadow = true; }); o.applyMatrix4(q.matrix); o.updateMatrixWorld(true); guests.push(o); s.scene.add(o); } };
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
      for (const zone of zones) {
        let d = Infinity; for (let i = 0; i < zone.things.length; i++) { const q = zone.things[i]!; d = Math.min(d, Math.hypot(q.x - x, q.z - z)); }
        const lod: Lod | null = d < NEAR + (zone.lod === 0 ? SLACK : 0) ? 0 : d < GONE + (zone.lod === 1 ? SLACK : 0) ? 1 : null;
        if (lod !== null && !asked) { asked = true; Promise.all([take(0), take(1), invite()]).catch((e: unknown) => { failed = e; }); }
        if (!stock[0] || !stock[1]) continue; if (lod !== null && !zone.groups[lod]) zone.groups[lod] = assemble(zone.things, lod);
        if (lod !== zone.lod) { zone.lod = lod; zone.groups.forEach((g, i) => { if (g) g.visible = i === lod; }); }
      }
    },
    dispose(): void { for (const q of zones) for (const g of q.groups) if (g) s.scene.remove(g); for (const o of guests) s.scene.remove(o); if (ground) s.scene.remove(ground); for (const g of owned) g.dispose(); for (const m of stock) if (m) for (const k of m.values()) for (const g of k.values()) g.dispose(); s.physics.removeOwner('hospital_district.props'); for (const l of [0, 1]) if (stock[l]) s.assets.release('hospital_district.props.lod' + l); owned.length = 0; },
  };
}
export type Props = ReturnType<typeof createProps>;
