/**
 * What this module changes in the picture of the city. Trees and lamp posts are instances under the object 'city' (src/city/props/instances.ts): their
 * lists aPlace (x, y, z, turn) and aLook (size, colour) are written anew when the view changes, so an instance is hidden by setting its size to 0 after
 * every such write. Chunk meshes read cityCleared in src/city/materials.ts.
 */
import { Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Vector4 } from 'three/webgpu';
import type { BufferAttribute, BufferGeometry, Material, Object3D, Scene } from 'three/webgpu';
import { isTree } from '../../city/props/trees.ts';
import type { LampRecord } from '../../render/lamps.ts';
import { KINDS } from './kinds.ts';
import type { PropSpot, TreeSpot } from './kinds.ts';

/** scene.userData.cityCleared with the hook applied: x, z, radius and lowest height of cleared places, and how many are in use. */
export interface Cleared { places: Vector4[]; count: { value: number } }
/** Reach around the foot that surely holds the whole thing and nothing else, metres. */
const HOLDS: Partial<Record<PropSpot['kind'], number>> = { campusLamp: 0.75, bollard: 0.12, litterBin: 0.5 };
/** Shapes of one tree that sways: the same buffers and materials as in the city, drawn once at its own place. */
interface Copy { root: Group; meshes: Map<object, Mesh>; place: InstancedBufferAttribute; look: InstancedBufferAttribute }
interface Hidden { x: number; z: number; tree: boolean; /** what it had before it was hidden */ scale: number; /** null for a thing that is simply gone */ copy: Copy | null }
const NEAR = 0.02;

export class CityView {
  private readonly scene: Scene; private readonly root = new Group(); private readonly hidden: Hidden[] = []; private readonly dark: { spot: PropSpot; /** seconds of flicker left, Infinity while it is broken */ s: number }[] = []; private readonly bright = new WeakMap<LampRecord, number>(); private readonly cleared: PropSpot[] = []; private readonly spare: Copy[] = [];
  constructor(scene: Scene) { this.scene = scene; this.root.name = 'world_impacts swaying'; scene.add(this.root); }
  private get city(): Object3D | undefined { return this.scene.getObjectByName('city'); }
  private get hook(): Cleared | undefined { return this.scene.userData.cityCleared as Cleared | undefined; }
  get canClear(): boolean { const h = this.hook; return !!h && this.cleared.length < h.places.length; }

  // ---- things that are gone

  clear(t: PropSpot): void {
    if (t.kind === 'lampPost') { this.hidden.push({ x: t.x, z: t.z, tree: false, scale: t.scale, copy: null }); return; }
    if (HOLDS[t.kind] === undefined) return; this.cleared.push(t); this.writeCleared();
  }
  unclear(t: PropSpot): void {
    const i = this.hidden.findIndex((h) => !h.tree && h.x === t.x && h.z === t.z); if (i >= 0) { this.show(this.hidden[i]!); this.hidden.splice(i, 1); }
    const k = this.cleared.indexOf(t); if (k >= 0) { this.cleared.splice(k, 1); this.writeCleared(); }
    if (KINDS[t.kind].lamp) { const d = this.dark.findIndex((q) => q.spot === t); if (d >= 0) this.dark.splice(d, 1); this.lamps(t, 1); }
  }
  /** Each broken chunk prop keeps its shader slot until restoration. Never evict an occupied slot. */
  private writeCleared(): void { const h = this.hook; if (!h) return; const n = Math.min(h.places.length, this.cleared.length); for (let i = 0; i < n; i++) { const t = this.cleared[this.cleared.length - 1 - i]!; h.places[i]!.set(t.x, t.z, HOLDS[t.kind]!, t.y + 0.04); } h.count.value = n; }

  // ---- lamps

  /** Match the actual light, not every street light in a square around the foot.
   * See buildStreet and buildCampusLamp. The surveyed 0.8-scale posts have no light record. */
  private lamps(t: PropSpot, share: number): void {
    const city = this.city; if (!city || t.scale !== 1) return;
    const campus = t.kind === 'campusLamp', out = campus ? 0.2 : 1.9;
    const x = t.x - Math.sin(t.yaw) * out, z = t.z - Math.cos(t.yaw) * out, y = t.y + (campus ? 4.75 : 7.6);
    for (const g of city.children) {
      const list = g.userData.lamps as LampRecord[] | undefined;
      if (list) for (const l of list) {
        if (l.kind !== 'street' || Math.abs(l.x - x) > NEAR || Math.abs(l.z - z) > NEAR || Math.abs(l.y - y) > NEAR) continue;
        let full = this.bright.get(l);
        if (full === undefined) this.bright.set(l, full = l.intensity);
        l.intensity = full * share;
      }
    }
  }
  darken(spot: PropSpot): void {
    const d = this.dark.find((q) => q.spot === spot);
    if (d) d.s = Infinity; else this.dark.push({ spot, s: Infinity });
    this.lamps(spot, 0);
  }
  flicker(spot: PropSpot): void {
    if (!this.dark.some((d) => d.spot === spot)) this.dark.push({ spot, s: 0.7 });
  }

  // ---- instances

  /** Calls f with the lists of every kind of tree or lamp and the row of the instance at x, z. */
  private find(h: Hidden, f: (m: Mesh, place: BufferAttribute, look: BufferAttribute, row: number) => void): void {
    const city = this.city; if (!city) return;
    for (const o of city.children) {
      const g = (o as Mesh).geometry as InstancedBufferGeometry | undefined; if (!g?.isInstancedBufferGeometry || !g.attributes.aLook) continue; const kind = o.name.slice(0, o.name.indexOf(' ')); if (h.tree ? !isTree(kind) : kind !== 'lampPost') continue;
      const place = g.attributes.aPlace as BufferAttribute, look = g.attributes.aLook as BufferAttribute, a = place.array; for (let i = 0; i < g.instanceCount; i++) if (Math.abs(a[i * 4]! - h.x) < NEAR && Math.abs(a[i * 4 + 2]! - h.z) < NEAR) { f(o as Mesh, place, look, i); break; }
    }
  }
  private static size(look: BufferAttribute, row: number, to: number): void { look.array[row * 4] = to; look.addUpdateRange(row * 4, 4); look.needsUpdate = true; }
  private show(h: Hidden): void { this.find(h, (_m, _p, look, row) => { if (look.array[row * 4] === 0) CityView.size(look, row, h.scale); }); }

  /** A tree leaves the lists of the city and gets a copy that can lean. Null while its street is not drawn. */
  sway(t: TreeSpot): object | null {
    const h: Hidden = { x: t.x, z: t.z, tree: true, scale: t.scale, copy: null }; let found = false; this.find(h, () => { found = true; }); if (!found) return null;
    let c = this.spare.pop(); if (!c) { c = { root: new Group(), meshes: new Map(), place: new InstancedBufferAttribute(new Float32Array(4), 4), look: new InstancedBufferAttribute(new Float32Array(4), 4) }; c.root.matrixAutoUpdate = false; this.root.add(c.root); }
    c.root.visible = true; for (const m of c.meshes.values()) m.visible = false; h.copy = c; this.hidden.push(h); return h;
  }
  /** lean: how far the top of the tree moves for every metre of height; rustle: the same for the crown on top of that. */
  lean(handle: object, t: TreeSpot, x: number, z: number, rustleX: number, rustleZ: number): void {
    const c = (handle as Hidden).copy; if (!c) return;
    for (const m of c.meshes.values()) { if (!m.visible) continue; const leaves = m.material as Material, k = leaves.name.endsWith('foliage') ? 1 : 0, a = x + rustleX * k, b = z + rustleZ * k; m.matrix.set(1, a, 0, t.x, 0, 1, 0, t.y, 0, b, 1, t.z, 0, 0, 0, 1); m.matrixWorldNeedsUpdate = true; }
  }
  still(handle: object): void { const h = handle as Hidden, i = this.hidden.indexOf(h); if (i < 0) return; this.hidden.splice(i, 1); this.show(h); if (h.copy) { h.copy.root.visible = false; this.spare.push(h.copy); h.copy = null; } }
  private copyOf(c: Copy, m: Mesh, shadow: boolean): Mesh {
    const key = m.geometry.attributes.position!, old = c.meshes.get(key); if (old) return old;
    const g = new InstancedBufferGeometry(); for (const [n, a] of Object.entries((m.geometry as BufferGeometry).attributes)) g.setAttribute(n, a as BufferAttribute); g.setIndex(m.geometry.index); g.setAttribute('aPlace', c.place); g.setAttribute('aLook', c.look); g.instanceCount = 1;
    const mesh = new Mesh(g, m.material as Material); mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; mesh.castShadow = !shadow; mesh.receiveShadow = true; mesh.name = 'swaying ' + m.name; mesh.visible = false; c.meshes.set(key, mesh); c.root.add(mesh); return mesh;
  }

  /** Phase 'animate', after the city has written its lists in 'stream'. */
  frame(dt: number): void {
    for (const h of this.hidden) {
      const c = h.copy; this.find(h, (m, place, look, row) => {
        const size = look.array[row * 4]!, shadow = m.name.includes(' shadow'); if (size === 0) return;
        if (!shadow) h.scale = size; else if (h.copy === null) h.scale ||= size;
        if (c && !shadow) {
          // The distance step may change while it sways: only the shapes the city would draw now are shown.
          const a = c.place.array, b = c.look.array; let other = false; for (const q of c.meshes.values()) other ||= q.visible && !q.name.startsWith('swaying ' + m.name.split(' ').slice(0, 2).join(' ')); if (other) for (const q of c.meshes.values()) q.visible = false;
          a[0] = a[1] = a[2] = 0; a[3] = place.array[row * 4 + 3]!; for (let i = 0; i < 4; i++) b[i] = look.array[row * 4 + i]!; c.place.needsUpdate = c.look.needsUpdate = true; this.copyOf(c, m, false).visible = true;
        }
        this.zero.push(look, row);
      });
    }
    // Meshes of one tree share their list, so it is cleared only after all of them have been read.
    for (let i = 0; i < this.zero.length; i += 2) CityView.size(this.zero[i] as BufferAttribute, this.zero[i + 1] as number, 0); this.zero.length = 0;
    for (let i = this.dark.length - 1; i >= 0; i--) { const d = this.dark[i]!; if (d.s === Infinity) { this.lamps(d.spot, 0); continue; } d.s -= dt; if (d.s <= 0) { this.lamps(d.spot, 1); this.dark.splice(i, 1); } else this.lamps(d.spot, Math.sin(d.s * 47) * Math.sin(d.s * 21) > 0 ? 1 : 0.12); }
  }
  private readonly zero: (BufferAttribute | number)[] = [];
  reset(): void {
    for (const h of [...this.hidden]) if (h.copy) this.still(h);
    for (const d of this.dark) this.lamps(d.spot, 1);
    this.dark.length = 0; this.cleared.length = 0; this.writeCleared();
  }
  dispose(): void { this.reset(); for (const h of this.hidden) this.show(h); this.hidden.length = 0; this.root.removeFromParent(); for (const c of this.spare) for (const m of c.meshes.values()) m.geometry.dispose(); this.spare.length = 0; }
}
