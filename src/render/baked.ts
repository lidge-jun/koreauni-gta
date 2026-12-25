import { Data3DTexture, HalfFloatType, LinearFilter, Mesh, NoColorSpace, RGBAFormat, Texture } from 'three/webgpu';
import type { BufferGeometry, Material, Node, Object3D } from 'three/webgpu';
import { float, normalWorld, texture, uv, vec3 } from 'three/tsl';
import type { AssetPort } from '../contracts/assets.ts';
import { skyLight } from './ambient.ts';
import type { Stored } from './ambient.ts';
import { StreetMaterial, blankMap } from './materials/street.ts';
import { SPREAD } from './materials/still.ts';
import { U } from './uniforms.ts';
import { setProbes, setProbeShare } from './volumes.ts';
import type { ProbeGrid } from './volumes.ts';

type F = Node<'float'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
export interface BakedMap { chunk: string; width: number; height: number; signature: string; clipped: number }
export interface BakedIndex { lamps: number; sun: number; maps: BakedMap[]; probes: (ProbeGrid & { id: string })[] }
/** Metres on the ground from a place to a region's box of probes, 0 inside. */
export const reach = (g: ProbeGrid, x: number, z: number): number => Math.hypot(Math.max(g.min[0] - x, 0, x - g.min[0] - g.count[0] * g.step), Math.max(g.min[2] - z, 0, z - g.min[2] - g.count[2] * g.step));
interface PartLike { name: string; geometry: Pick<BufferGeometry, 'getAttribute' | 'index'> }
/** Short print of a street's light-map layout. A map only fits the exact geometry it was baked for. */
export function signature(parts: readonly PartLike[]): string {
  let h = 2166136261, n = 0; const mix = (v: number): void => { h = Math.imul(h ^ (v & 0xffff), 16777619); h = Math.imul(h ^ (v >>> 16), 16777619); };
  for (const p of parts) { const a = p.geometry.getAttribute('uv1')?.array; if (!a) continue; mix(a.length); for (let i = 0; i < p.name.length; i++) mix(p.name.charCodeAt(i)); for (let i = 0; i < a.length; i += 37) mix(Math.round(a[i] * 65535)); n += a.length; }
  return `${n}-${(h >>> 0).toString(16)}`;
}
interface Pair { light: Texture; lamps: Texture }
/** Compiles what a mesh needs with another material before it wears it, see compile.ts. */
export type Warm = (mesh: Mesh, material: Material) => Promise<boolean>;

/** How the corners of a mesh are stored. The graphics card needs another shader for each way, also when the names are the same. */
export const layout = (g: BufferGeometry): string => Object.entries(g.attributes).map(([n, a]) => [n, a.array.constructor.name, a.itemSize, a.normalized].join(' ')).join();

/** Puts baked maps on the streets they were made for and reports the ones that no longer fit. */
export class Baked {
  private readonly index: BakedIndex; private readonly assets: AssetPort; private readonly pairs = new Map<string, Promise<Pair>>(); private readonly swapped = new Map<Material, StreetMaterial>(); private readonly state = new WeakMap<Object3D, 'loading' | 'on' | 'stale' | /** kept its own light because the shaders of the baked one failed */ 'plain'>(); /** chunk keys whose geometry changed after the bake */ readonly stale = new Set<string>(); pending = 0;
  private readonly inputs = { key: 'lightmap', read: (): Stored => this.nodes() }; private stored: Stored | null = null; private readonly report: (m: string) => void; private readonly warm: Warm; private readonly warmed = new Map<string, Promise<boolean>>();
  constructor(index: BakedIndex, assets: AssetPort, report: (m: string) => void, warm: Warm) { this.index = index; this.assets = assets; this.report = report; this.warm = warm; }
  static async load(assets: AssetPort, report: (m: string) => void, warm: Warm): Promise<Baked> { return new Baked(await assets.load<BakedIndex>('env.baked.index'), assets, report, warm); }
  private readonly grids = new Map<string, Data3DTexture | null>(); private shown: string | null = null; private share = 0; /** frames in which the share stays 0 after a change */ private hold = 0;
  /** Shows the probes of the nearest region. Two regions never overlap, so the old one fades out before the new one fades in. */
  private region(x: number, z: number, dt: number): void {
    const near = this.index.probes.map((g) => ({ g, d: reach(g, x, z) })).sort((a, b) => a.d - b.d)[0]; if (!near) return; const { g, d } = near;
    if (!this.grids.has(g.id) && d < 260) { this.grids.set(g.id, null); this.pending++; void this.grid(g).then((t) => { this.grids.set(g.id, t); }, (e: unknown) => { this.report(String(e)); }).finally(() => { this.pending--; }); }
    const t = this.grids.get(g.id), change = Boolean(t) && this.shown !== g.id; if (this.hold > 0) this.hold--; else this.share = Math.min(1, Math.max(0, this.share + (change ? -1 : 1) * dt / 0.4)); if (change && t && (this.shown === null || this.share === 0)) { setProbes(t, g); this.shown = g.id; this.share = 0; this.hold = SPREAD + 1; } setProbeShare(this.shown === null ? 0 : this.share);
  }
  private async grid(p: ProbeGrid & { id: string }): Promise<Data3DTexture> {
    const raw = await this.assets.load<ArrayBuffer>(`env.baked.probes-${p.id}`), [nx, ny, nz] = p.count;
    if (raw.byteLength !== nx * ny * nz * 6 * 8) throw new Error('baked probes do not match their index'); const t = new Data3DTexture(new Uint16Array(raw), nx * 6, ny, nz); t.format = RGBAFormat; t.type = HalfFloatType; t.minFilter = t.magFilter = LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; t.name = `light probes ${p.id}`; return t;
  }
  private nodes(): Stored {
    if (this.stored) return this.stored; const map = (k: keyof Pair): V4 => (texture(blankMap()) as unknown as { onObjectUpdate(f: (e: { object: Object3D }) => Texture | undefined): V4 }).onObjectUpdate(({ object }) => (object.userData.baked as Pair | undefined)?.[k]);
    const a = (map('light') as unknown as { sample(u: Node): V4 }).sample(uv(1) as unknown as Node), b = (map('lamps') as unknown as { sample(u: Node): V4 }).sample(uv(1) as unknown as Node), s = a.rgb.mul(a.rgb), sun = s.y.mul(U.sets.x).add(s.z.mul(U.sets.y)).div(this.index.sun);
    const light = skyLight(normalWorld as unknown as V3, float(1) as unknown as F).mul(s.x).add(vec3(U.sunColour).mul(sun)).add(b.rgb.mul(b.rgb).mul(this.index.lamps).mul(U.sets.z));
    return this.stored = { diffuse: light.mul(Math.PI) as unknown as V3, occlusion: null, rain: a.w as unknown as F };
  }
  isBaked = (g: Object3D): boolean => this.state.get(g) === 'on';
  /** Call with the loaded chunks each frame; work happens only for new ones. */
  update(groups: readonly Object3D[], at: { x: number; z: number }, dt: number): void {
    this.region(at.x, at.z, dt);
    for (const g of groups) {
      if (this.state.has(g) || !g.userData.lightmap) continue; const key = g.name.slice(5).replace(' ', '-'), m = this.index.maps.find((q) => q.chunk === key); if (!m) continue; const parts = g.children.filter((o): o is Mesh => o instanceof Mesh), have = signature(parts), box = g.userData.lightmap as { width: number; height: number };
      if (have !== m.signature || box.width !== m.width || box.height !== m.height) { this.state.set(g, 'stale'); if (!this.stale.has(key)) { this.stale.add(key); this.report(`baked light for street ${key} was made for other geometry (${m.signature}, now ${have}); run src/render/bake again`); } continue; }
      this.state.set(g, 'loading'); this.pending++; void this.pair(key).then(async (p) => { this.state.set(g, await this.apply(parts, p) ? 'on' : 'plain'); }, (e: unknown) => { this.report(String(e)); }).finally(() => { this.pending--; });
    }
  }
  private pair(key: string): Promise<Pair> {
    let p = this.pairs.get(key); if (!p) this.pairs.set(key, p = Promise.all(['light', 'lamps'].map(async (k) => { const t = await this.assets.load<Texture>(`env.baked.${key}_${k}`); if (!t.isTexture) throw new Error(`baked map ${key}_${k} is not a picture`); t.colorSpace = NoColorSpace; t.minFilter = t.magFilter = LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; })).then(([light, lamps]) => ({ light, lamps }))); return p;
  }
  /** The street keeps its old look until the shaders of the new one are ready, so no wall goes missing in between. False when they failed: then all of it keeps the old look. */
  private async apply(parts: readonly Mesh[], pair: Pair): Promise<boolean> {
    const wear: [Mesh, StreetMaterial, Promise<boolean>][] = []; for (const mesh of parts) {
      const m = mesh.material as Material; if (!(m instanceof StreetMaterial) || !m.surface || !mesh.geometry.hasAttribute('uv1')) continue; let b = this.swapped.get(m);
      // The city stores a rough guess of lamp light in the emission of rooms. The baked map replaces it.
      if (!b) { b = m.clone() as StreetMaterial; b.name = m.name; b.baked = this.inputs; b.emissiveNode = null; this.swapped.set(m, b); }
      mesh.userData.baked = pair; wear.push([mesh, b, this.ready(mesh, b)]);
    }
    const ok = await Promise.all(wear.map((q) => q[2])), bad = wear.find((_, i) => !ok[i]); if (bad) { if (bad[0].parent?.parent) this.report('the baked light of ' + bad[0].name + ' did not compile'); return false; }
    for (const [mesh, b] of wear) mesh.material = b; return true;
  }
  /** Meshes of one kind share their shaders, so one of them is enough. Only success is remembered: a street that was unloaded meanwhile says nothing about the next. */
  private async ready(mesh: Mesh, m: StreetMaterial): Promise<boolean> {
    const kind = m.uuid + mesh.receiveShadow + mesh.castShadow + layout(mesh.geometry), before = this.warmed.get(kind); if (before && await before) return true;
    const mine = this.warm(mesh, m); this.warmed.set(kind, mine); const ok = await mine; if (!ok && this.warmed.get(kind) === mine) this.warmed.delete(kind); return ok;
  }
  /** Call when the effects change, which asks for other shaders. */
  forget(): void { this.warmed.clear(); }
  dispose(): void { for (const t of this.grids.values()) t?.dispose(); for (const m of this.swapped.values()) m.dispose(); for (const m of this.index.maps) for (const k of ['light', 'lamps']) if (this.pairs.has(m.chunk)) this.assets.release(`env.baked.${m.chunk}_${k}`); }
}
