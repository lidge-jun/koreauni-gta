/** Lamps, trees, air conditioners and other repeated objects: picks the right shape for every distance and leaves out what nobody sees. */
import { BufferAttribute, Frustum, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Group, Material, PerspectiveCamera } from 'three/webgpu';
import type { ChunkKey } from '../../contracts/world.ts';
import { leafColour, PROTO_NAMES, sameAs } from './protos.ts';
import { isSignal } from './signal_place.ts';
import type { SignalLamps } from './signals.ts';
import { isTree } from './trees.ts';
import type { ProtoName, Placement, Placements } from './street.ts';

/** True for the sun's cameras. Their left and right sides are parallel, those of the player's camera are not. */
export const isSunView = (f: Frustum): boolean => f.planes[0].normal.dot(f.planes[1].normal) < -0.9999;
/** Exists only in shadow maps. */
export class ShadowMesh extends Mesh {
  constructor(g: BufferGeometry, m: Material) { super(g, m); this.castShadow = true; this.receiveShadow = false; this.matrixAutoUpdate = false; this.name = 'shadow'; }
  override intersectsFrustum(f: Frustum): boolean { return isSunView(f) && super.intersectsFrustum(f); }
}
/** Shadows of repeated objects: the list already holds only what is near enough. */
class ShadowCrowd extends ShadowMesh { override intersectsFrustum(f: Frustum): boolean { return isSunView(f); } }

/** Metres up to which each shape is used, fine to rough, and beyond which the object is left out. */
const REACH = (n: ProtoName): readonly number[] => (isTree(n) ? [26, 75, 170, Infinity] : n.startsWith('ac') ? [13, 42, 120] : n === 'leaves' ? [34] : n === 'shrub' ? [20, 90] : [32, 95, 220]);
/** Height and radius that surely contain the object at scale 1, metres. */
const SIZE = (n: ProtoName): readonly [middle: number, radius: number] => (isTree(n) ? [4.8, 6.5] : n.startsWith('ac') ? [0.5, 1.3] : n === 'lampPost' ? [4, 4.6] : n === 'leaves' ? [0, 1.2] : [0.5, 0.9]);
const FIELDS = 8;
/** Name of the material of lit panels. They lie on a body that already throws the shadow. */
export const GLOW = 'city sign';
interface Item { name: number; x: number; y: number; z: number; radius: number; middle: number; seed: number; tree: boolean; data: Float32Array }
interface Crowd { meshes: Mesh[]; list: Float32Array; count: number; place: InstancedBufferAttribute; look: InstancedBufferAttribute; triangles: number }
export interface Shape { geometry: BufferGeometry; material: Material; triangles: number }

export class Instances {
  private readonly root: Group; private readonly crowds = new Map<string, Crowd>(); private readonly chunks = new Map<ChunkKey, { items: Item[]; x: number; y: number; z: number; radius: number }>(); private readonly shapes: (name: ProtoName, level: number) => readonly Shape[];
  private readonly view = new Matrix4(); private readonly frustum = new Frustum(); private readonly ball = new Sphere(); private readonly last = new Matrix4(); private changed = true; private readonly shadeAt = new Vector3(Infinity, 0, 0);
  /** objects in the picture and their triangles */ shown = 0; triangles = 0;
  /** Traffic lights travel with the other objects of a chunk but light up on their own. */ private readonly signals: SignalLamps | null;
  constructor(root: Group, shapes: (name: ProtoName, level: number) => readonly Shape[], signals: SignalLamps | null = null) { this.root = root; this.shapes = shapes; this.signals = signals; }

  set(key: ChunkKey, placements: Placements | null): void {
    this.signals?.set(key, placements); this.changed = true; this.shadeAt.x = Infinity; if (!placements) { this.chunks.delete(key); return; } const items: Item[] = [];
    for (const [n, list] of Object.entries(placements) as [ProtoName, readonly Placement[]][]) if (!isSignal(n)) for (const p of list) {
      const [middle, radius] = SIZE(n), c = leafColour(n, p[5]) ?? [1, 1, 1]; items.push({ name: PROTO_NAMES.indexOf(n), x: p[0], y: p[1], z: p[2], radius: radius * p[4], middle: middle * p[4], seed: p[5], tree: isTree(n), data: new Float32Array([p[0], p[1], p[2], p[3], p[4], c[0], c[1], c[2]]) });
    }
    if (!items.length) { this.chunks.delete(key); return; } let [x, y, z] = [0, 0, 0]; for (const i of items) { x += i.x / items.length; y += (i.y + i.middle) / items.length; z += i.z / items.length; }
    this.chunks.set(key, { items, x, y, z, radius: items.reduce((m, i) => Math.max(m, Math.hypot(i.x - x, i.y + i.middle - y, i.z - z) + i.radius), 0) });
  }
  clear(): void { this.chunks.clear(); this.changed = true; }
  refresh(): void { this.changed = true; this.shadeAt.x = Infinity; }

  /** density: share of the woods that is kept beyond 70 m. shade: metres around the camera whose objects throw shadows. */
  update(camera: PerspectiveCamera, density: number, shade: number): void {
    camera.updateMatrixWorld(); this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (!this.changed && this.view.equals(this.last)) return; this.last.copy(this.view); this.changed = false;
    this.frustum.setFromProjectionMatrix(this.view, camera.coordinateSystem, camera.reversedDepth); const c = camera.position; for (const e of this.crowds.values()) if (e.meshes[0] instanceof ShadowMesh === false) e.count = 0; this.shown = 0; this.triangles = 0;
    for (const k of this.chunks.values()) {
      this.ball.center.set(k.x, k.y, k.z); this.ball.radius = k.radius; if (!this.frustum.intersectsSphere(this.ball)) continue;
      for (const i of k.items) {
        const d = Math.hypot(i.x - c.x, i.z - c.z), n = PROTO_NAMES[i.name], reach = REACH(n); if (d >= reach[reach.length - 1] || d > 70 && density < 1 && i.tree && i.seed > density) continue;
        this.ball.center.set(i.x, i.y + i.middle, i.z); this.ball.radius = i.radius; if (!this.frustum.intersectsSphere(this.ball)) continue; let level = 0; while (d >= reach[level]) level++; this.put(n, level, false, i.data);
      }
    }
    for (const e of this.crowds.values()) if (e.meshes[0] instanceof ShadowMesh === false) { this.send(e); this.shown += e.count; this.triangles += e.count * e.triangles; }
    // Shadows also fall into the picture from objects behind the camera. That list changes only while walking.
    if (Math.hypot(this.shadeAt.x - c.x, this.shadeAt.z - c.z) < 4) return; this.shadeAt.copy(c); for (const e of this.crowds.values()) if (e.meshes[0] instanceof ShadowMesh) e.count = 0;
    for (const k of this.chunks.values()) if (Math.hypot(k.x - c.x, k.z - c.z) < k.radius + shade) for (const i of k.items) { if (PROTO_NAMES[i.name] === 'leaves') continue; const d = Math.hypot(i.x - c.x, i.z - c.z), small = !i.tree && PROTO_NAMES[i.name] !== 'lampPost'; if (d < (small ? Math.min(45, shade) : shade)) this.put(PROTO_NAMES[i.name], i.tree && d < 40 ? 1 : 2, true, i.data); }
    for (const e of this.crowds.values()) if (e.meshes[0] instanceof ShadowMesh) this.send(e);
  }
  private put(kind: ProtoName, step: number, shadow: boolean, data: Float32Array): void {
    const [n, level, scale] = sameAs(kind, step), id = `${n} ${level}${shadow ? ' shadow' : ''}`; let e = this.crowds.get(id); if (!e) this.crowds.set(id, e = this.crowd(id, n, level, shadow, 32));
    if ((e.count + 1) * FIELDS > e.list.length) { const a = new Float32Array(e.list.length * 2); a.set(e.list); e.list = a; } e.list.set(data, e.count * FIELDS); e.list[e.count++ * FIELDS + 4] *= scale;
  }
  private crowd(id: string, n: ProtoName, level: number, shadow: boolean, room: number): Crowd {
    const place = new InstancedBufferAttribute(new Float32Array(room * 4), 4), look = new InstancedBufferAttribute(new Float32Array(room * 4), 4), shapes = this.shapes(n, level).filter((s) => !shadow || !s.material.transparent && s.material.name !== GLOW);
    const meshes = shapes.map(({ geometry, material }) => { const g = new InstancedBufferGeometry(); for (const [k, a] of Object.entries(geometry.attributes)) g.setAttribute(k, a as BufferAttribute); g.setIndex(geometry.index); g.setAttribute('aPlace', place); g.setAttribute('aLook', look); g.boundingSphere = new Sphere(new Vector3(), 1e5); g.instanceCount = 0; const m = shadow ? new ShadowCrowd(g, material) : new Mesh(g, material); m.name = `${id} ${material.name}`; m.visible = false; m.matrixAutoUpdate = false; if (!shadow) { m.receiveShadow = !material.transparent; m.frustumCulled = false; } this.root.add(m); return m; });
    return { meshes, list: new Float32Array(room * FIELDS), count: 0, place, look, triangles: shapes.reduce((k, s) => k + s.triangles, 0) };
  }
  private send(e: Crowd): void {
    if (e.count > e.place.count) {
      // Buffers cannot grow, so the meshes get new ones.
      const room = Math.ceil(e.count * 1.5); e.place = new InstancedBufferAttribute(new Float32Array(room * 4), 4); e.look = new InstancedBufferAttribute(new Float32Array(room * 4), 4);
      for (const m of e.meshes) { const old = m.geometry as InstancedBufferGeometry, g = new InstancedBufferGeometry(); for (const [k, a] of Object.entries(old.attributes)) g.setAttribute(k, a as BufferAttribute); g.setIndex(old.index); g.setAttribute('aPlace', e.place); g.setAttribute('aLook', e.look); g.boundingSphere = old.boundingSphere; m.geometry = g; old.dispose(); }
    }
    const p = e.place.array as Float32Array, l = e.look.array as Float32Array; for (let i = 0; i < e.count; i++) { const s = i * FIELDS, t = i * 4; for (let k = 0; k < 4; k++) { p[t + k] = e.list[s + k]; l[t + k] = e.list[s + 4 + k]; } }
    if (e.count) for (const a of [e.place, e.look]) { a.clearUpdateRanges(); a.addUpdateRange(0, e.count * 4); a.needsUpdate = true; }
    for (const m of e.meshes) { (m.geometry as InstancedBufferGeometry).instanceCount = e.count; m.visible = e.count > 0; }
  }
  get meshCount(): number { let n = 0; for (const e of this.crowds.values()) n += e.count ? e.meshes.length : 0; return n; }
  dispose(): void { for (const e of this.crowds.values()) for (const m of e.meshes) { m.removeFromParent(); m.geometry.dispose(); } this.crowds.clear(); }
}
