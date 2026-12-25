/** One building or ground: loads its files, puts them at the height of the current terrain, and switches detail by distance. */
import { Group, Mesh, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material, Object3D, Texture } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import type { PlaceDefinition } from '../../contracts/place.ts';
import type { BuildingId, Surface } from '../../contracts/world.ts';
import { footing, makeFrame, toLocal, toWorld } from './ground.ts';
import type { Apron, Frame } from './ground.ts';
import { placeSite } from './layout.ts';
import type { SiteMeta, SubFrame } from './layout.ts';
import { asLightMap, isGlass } from './materials.ts';
import type { Library, N, Probe, SiteTextures } from './materials.ts';

interface Loaded { scene: Object3D }
/** Parts that carry indoor light. */
const INDOOR = new Set(['int', 'lob', 'ice', 'doorL', 'doorR']);
export type Special = (part: string, material: string, tex: SiteTextures) => Material | null;

export class Site {
  readonly meta: SiteMeta; readonly frame: Frame; readonly root = new Group(); readonly place: PlaceDefinition;
  readonly #s: Services; readonly #lib: Library; readonly #special: Special; readonly #haze: ((c: N) => N) | null;
  readonly #levels: { far: Group; mid: Group | null; near: Group | null; interior: Group | null } = { far: new Group(), mid: null, near: null, interior: null };
  readonly #aprons: Apron[]; readonly #centre: [number, number]; readonly #doors: { left: Object3D[]; right: Object3D[]; open: number; slide: number; at: Vec3; reach: number }[] = [];
  readonly #cache = new Map<string, Material>(); readonly #near: EntityId[] = []; readonly #ownedGeo: BufferGeometry[] = [];
  shown: 'far' | 'mid' | 'near' = 'far';

  constructor(s: Services, lib: Library, meta: SiteMeta, special: Special, haze: ((c: N) => N) | null) {
    this.#s = s; this.#lib = lib; this.meta = meta; this.#special = special; this.#haze = haze;
    const { frame: f, aprons, floors, anchors, centre } = placeSite(s.world, meta); this.frame = f; this.#aprons = aprons; this.#centre = centre;
    this.root.name = meta.id; this.root.position.set(f.ox, f.y, f.oz); this.root.rotation.y = meta.yaw; this.root.add(this.#levels.far); this.root.updateMatrixWorld(true);
    this.place = {
      id: meta.id, label: meta.label, buildingIds: meta.buildings as BuildingId[], center: { x: this.#centre[0], y: f.y, z: this.#centre[1] }, preloadRadius: meta.radius, activeRadius: meta.radius / 2, anchors, floors,
      load: (level) => (level === 'exterior' ? this.#loadExterior() : this.#loadInterior()), unload: (level) => { this.#unload(level); },
    };
  }
  /** The rough version stays in memory for the whole game, because the city leaves these buildings out. */
  async init(): Promise<void> { this.#s.scene.add(this.root); this.#fillFar(this.#levels.far, await this.#scene(this.meta.files.far)); }
  #sub(t: SubFrame | undefined): Frame { return t ? makeFrame(toWorld(this.frame, t[0], t[1]), this.meta.yaw + t[2], this.frame.y) : this.frame; }
  #pose(t?: SubFrame): Pick<SiteTextures, 'axis' | 'origin'> { const f = this.#sub(t); return { axis: new Vector3(f.cos, 0, -f.sin), origin: new Vector3(f.ox, f.y, f.oz) }; }
  async #scene(id: string): Promise<Object3D> { return (await this.#s.assets.load<Loaded>(id)).scene; }
  async #light(id: string): Promise<Texture | null> { return this.#s.assets.has(id) ? asLightMap(await this.#s.assets.load<Texture>(id)) : null; }

  #material(part: string, name: string, tex: SiteTextures, set: string): Material {
    const indoor = INDOOR.has(part), key = `${set}|${indoor ? part : ''}|${name}`; let m = this.#cache.get(key);
    if (!m) { m = this.#special(part, name, tex) ?? (indoor ? this.#lib.baked(name, tex, this.#haze) : this.#lib.lit(name, tex)); this.#cache.set(key, m); }
    return m;
  }
  #fillFar(into: Group, from: Object3D): void {
    const buckets: Record<'opaque' | 'glass' | 'lamp' | 'sign', BufferGeometry[]> = { opaque: [], glass: [], lamp: [], sign: [] };
    from.updateMatrixWorld(true);
    from.traverse((o) => {
      if (!(o as Mesh).isMesh) return;
      const source = o as Mesh, [part, name] = String(source.userData.name ?? source.parent?.userData.name ?? source.name).split('|');
      if (part === 'col' || !name || INDOOR.has(part)) return;
      const key: keyof typeof buckets = name === 'lamp' || name === 'lampNight' ? 'lamp' : name === 'sign' || name === 'signLit' ? 'sign' : isGlass(name) || name === 'film' ? 'glass' : 'opaque';
      const raw = source.geometry.index ? source.geometry.toNonIndexed() : source.geometry.clone();
      raw.applyMatrix4(source.matrixWorld);
      for (const attr of Object.keys(raw.attributes)) if (attr !== 'position' && attr !== 'normal' && attr !== 'uv' && attr !== 'color') raw.deleteAttribute(attr);
      buckets[key].push(raw);
    });
    for (const key of ['opaque', 'glass', 'lamp', 'sign'] as const) {
      const list = buckets[key]; if (list.length === 0) continue;
      const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (list.length > 1) for (const g of list) g.dispose();
      this.#ownedGeo.push(merged);
      const matKey = `far|${key}`; let mat = this.#cache.get(matKey);
      if (!mat) { mat = this.#lib.farLit(key); this.#cache.set(matKey, mat); }
      const m = new Mesh(merged, mat); m.name = `far|${key}`; m.castShadow = key === 'opaque'; m.receiveShadow = key === 'opaque'; into.add(m);
    }
    this.root.updateMatrixWorld(true);
  }
  #fill(into: Group, from: Object3D, tex: SiteTextures, probes?: Record<string, Probe>): void {
    const meshes: Mesh[] = []; from.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
    for (const source of meshes) {
      // GLTFLoader rewrites names, the original stays in userData.
      const [part, name] = String(source.userData.name ?? source.parent?.userData.name ?? source.name).split('|'); if (part === 'col' || !name) continue;
      const probe = probes ? probes[part === 'lob' || part.startsWith('door') ? 'lob' : 'int'] ?? probes.int : null, m = new Mesh(source.geometry, this.#material(part, name, { ...tex, probe }, into.name));
      m.name = `${part}|${name}`; const indoor = INDOOR.has(part), see = isGlass(name) || name === 'net' || name === 'film'; m.castShadow = !indoor && !see; m.receiveShadow = !indoor; if (indoor && see) m.renderOrder = 2; into.add(m);
    }
    this.root.updateMatrixWorld(true);
  }

  async #loadExterior(): Promise<void> {
    const { files, id } = this.meta, [near, mid, ao, night] = await Promise.all([this.#scene(files.near), this.#scene(files.mid), this.#light(`${files.near}.ao`), this.#light(`${files.near}.night`)]);
    const g = new Group(), h = new Group(), pose = this.#pose(); g.name = 'near'; h.name = 'mid'; this.#fill(g, near, { light: null, ao, night, probe: null, ...pose }); this.#fill(h, mid, { light: null, ao: null, night: null, probe: null, ...pose });
    const bare: SiteTextures = { light: null, ao: null, night: null, probe: null, ...pose }, at = { x: this.frame.ox, y: this.frame.y, z: this.frame.oz };
    near.traverse((o) => { const [part, surface] = String(o.userData.name ?? o.name).split('|'); if (part === 'col' && (o as Mesh).isMesh) this.#collide((o as Mesh).geometry, surface as Surface, at); });
    for (const ring of this.meta.footings) { const s = footing(this.#s.world, this.frame, ring); if (!s.empty) { const m = new Mesh(s.geometry(), this.#material('ground', 'concrete', bare, 'bare')); m.castShadow = m.receiveShadow = true; g.add(m); h.add(m.clone()); this.#s.physics.addStatic(id, { shape: 'trimesh', ...s.mesh() }, at, this.meta.yaw, 'stone'); } }
    for (const a of this.#aprons) { const m = new Mesh(a.strip.geometry(), this.#material('ground', a.surface === 'asphalt' ? 'asphalt' : 'concrete', bare, 'bare')); m.receiveShadow = true; g.add(m); h.add(m.clone()); this.#s.physics.addStatic(id, { shape: 'trimesh', ...a.strip.mesh() }, at, this.meta.yaw, a.surface); }
    this.#levels.near = g; this.#levels.mid = h; this.root.add(g, h); this.root.updateMatrixWorld(true);
  }
  #collide(g: BufferGeometry, surface: Surface, at: Vec3): void {
    const p = g.getAttribute('position'), v = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) v.set([p.getX(i), p.getY(i), p.getZ(i)], i * 3);
    this.#s.physics.addStatic(this.meta.id, { shape: 'trimesh', vertices: v, indices: Uint32Array.from(g.getIndex()!.array) }, at, this.meta.yaw, surface);
  }
  async #loadInterior(): Promise<void> {
    const file = this.meta.files.interior; if (!file) return;
    const names = Object.keys(this.meta.probes ?? {}), [scene, light, ...maps] = await Promise.all([this.#scene(file), this.#light(`${file}.light`), ...names.map((n) => this.#s.assets.load<Texture>(`${file}.${n}`))]);
    const probes = Object.fromEntries(names.map((n, i) => { const p = this.meta.probes![n]; return [n, { map: maps[i] as Texture, ...this.#pose(p.frame), centre: new Vector3(...p.centre), min: new Vector3(...p.min), max: new Vector3(...p.max) }]; }));
    const g = new Group(); g.name = 'interior'; this.#fill(g, scene, { light, ao: null, night: null, probe: null, ...this.#pose() }, probes); this.#levels.interior = g; this.root.add(g); this.root.updateMatrixWorld(true);
    for (const d of this.meta.doors ?? []) { const [x, z] = toWorld(this.frame, d.at[0], d.at[2]), pick = (n: string): Object3D[] => g.children.filter((c) => c.name.startsWith(`${n}|`)); this.#doors.push({ left: pick(d.parts[0]), right: pick(d.parts[1]), open: 0, slide: d.slide, at: { x, y: this.frame.y + d.at[1], z }, reach: d.reach }); }
  }
  #unload(level: 'exterior' | 'interior'): void {
    const drop = (g: Group | null): void => { if (!g) return; this.root.remove(g); /* the materials stay for the next visit */ g.traverse((o) => { (o as unknown as { dispose(): void }).dispose(); if ((o as Mesh).isMesh) (o as Mesh).geometry.dispose(); }); };
    if (level === 'interior') { drop(this.#levels.interior); this.#levels.interior = null; this.#doors.length = 0; if (this.meta.files.interior) this.#s.assets.release(this.meta.files.interior); return; }
    drop(this.#levels.near); drop(this.#levels.mid); this.#levels.near = this.#levels.mid = null; this.#s.physics.removeOwner(this.meta.id); this.#s.assets.release(this.meta.files.near); this.#s.assets.release(this.meta.files.mid);
  }

  /** True when a world point lies in the enterable part. */
  inside(p: Readonly<Vec3>): boolean { const b = this.meta.interior?.box; if (!b) return false; const [x, z] = toLocal(this.#sub(this.meta.interior!.frame), p.x, p.z), y = p.y - this.frame.y; return x > b[0] && y > b[1] && z > b[2] && x < b[3] && y < b[4] && z < b[5]; }
  /** True on a ground with floodlights. */
  floodlit(p: Readonly<Vec3>): boolean { const b = this.meta.lit?.box; if (!b) return false; const [x, z] = toLocal(this.frame, p.x, p.z), y = p.y - this.frame.y; return x > b[0] && y > b[1] && z > b[2] && x < b[3] && y < b[4] && z < b[5]; }
  stream(): void {
    const c = this.#s.camera.position, [x, z] = toLocal(this.frame, c.x, c.z), xs = this.meta.footprint.map((p) => p[0]), zs = this.meta.footprint.map((p) => p[1]);
    const d = Math.hypot(Math.max(Math.min(...xs) - x, 0, x - Math.max(...xs)), Math.max(Math.min(...zs) - z, 0, z - Math.max(...zs)), Math.max(0, c.y - this.frame.y - 30)), q = this.#s.quality.current, l = this.#levels;
    const slack = 6, nearTo = q.lod0Distance + (this.shown === 'near' ? slack : 0), midTo = q.lod1Distance * 1.6 + (this.shown === 'mid' ? slack : 0); this.shown = l.near && d < nearTo ? 'near' : l.mid && d < midTo ? 'mid' : 'far';
    l.far.visible = this.shown === 'far'; if (l.near) l.near.visible = this.shown === 'near'; if (l.mid) l.mid.visible = this.shown === 'mid'; if (l.interior) l.interior.visible = d < 45;
    if (l.far.visible) { const farShadow = d < (q.shadowDistance ?? 150) + 100; for (const c of l.far.children) if (c.name === 'far|opaque') c.castShadow = farShadow; }
  }
  animate(dt: number): void {
    for (const d of this.#doors) {
      const someone = this.#s.entities.query(d.at.x, d.at.z, d.reach, [EntityKind.Player, EntityKind.Ped, EntityKind.Pursuer, EntityKind.Animal], this.#near) > 0 && this.#near.some((id) => Math.abs((this.#s.entities.get(id)?.position.y ?? 1e9) - d.at.y) < 2);
      const to = someone ? 1 : 0; d.open += Math.sign(to - d.open) * Math.min(Math.abs(to - d.open), dt / 0.55); const e = d.open * d.open * (3 - 2 * d.open) * d.slide;
      for (const o of d.left) o.position.x = -e; for (const o of d.right) o.position.x = e;
    }
  }
  dispose(): void { this.#unload('interior'); this.#unload('exterior'); this.#s.scene.remove(this.root); for (const g of this.#ownedGeo) g.dispose(); this.#ownedGeo.length = 0; for (const m of this.#cache.values()) m.dispose(); this.#cache.clear(); }
}
