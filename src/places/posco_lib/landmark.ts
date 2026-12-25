import { Mesh } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Anchor, AnchorKind, PlaceDefinition } from '../../contracts/place.ts';
import type { FloorSpec, Surface } from '../../contracts/world.ts';
import { LANE } from './materials.ts';
import type { Library } from './materials.ts';
import type { Site } from './site.ts';

export type Level = 0 | 1 | 2;
type Part = 'lod0' | 'lod1' | 'lod2' | 'interior';
/** Metres from the outline of the building. A model is kept until the camera is SLACK beyond its limit. */
export const NEAR = 55, MIDDLE = 170, SLACK = 12, ROOMS_IN = 70, ROOMS_OUT = 95, /** rooms are drawn from this distance */ ROOMS_SEEN = 48;
/** A floor with a ceiling this high lies under the open sky, as in src/world/world.ts. */
export const OPEN_AIR = 1000;
/** Seconds before a file that did not load is asked for again. Doubles up to 32 times this. */
const RETRY = 2;
const WALKERS = [EntityKind.Player, EntityKind.Ped, EntityKind.Pursuer, EntityKind.Animal];

export function toGame(s: Site, x: number, z: number): [number, number] {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  return [s.origin[0]! + x * cos + z * sin, s.origin[2]! - x * sin + z * cos];
}
export function toLocal(s: Site, gx: number, gz: number): [number, number] {
  const dx = gx - s.origin[0]!, dz = gz - s.origin[2]!, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  return [dx * cos - dz * sin, dx * sin + dz * cos];
}
/** Distance on the ground from a game position to the outline of the building. */
export function distanceTo(s: Site, gx: number, gz: number): number {
  const [x, z] = toLocal(s, gx, gz), [x0, x1, z0, z1] = s.footprint as [number, number, number, number];
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
}
export function pickLevel(now: Level, d: number): Level {
  return d < (now === 0 ? NEAR + SLACK : NEAR) ? 0 : d < (now < 2 ? MIDDLE + SLACK : MIDDLE) ? 1 : 2;
}
export function readCollision(b: ArrayBuffer): { vertices: Float32Array; indices: Uint32Array } {
  const head = new Uint32Array(b, 0, 2), nv = head[0]!, nf = head[1]!;
  if (b.byteLength !== 8 + nv * 12 + nf * 12) throw new Error('collision file has the wrong length');
  return { vertices: new Float32Array(b, 8, nv * 3), indices: new Uint32Array(b, 8 + nv * 12, nf * 3) };
}
/** The triangles that lie wholly in a room, and the others. Feet and rain treat them differently. Slabs reach a little under the walls. */
const UNDER_WALLS = 0.35;
export function splitSurfaces(s: Site, m: { vertices: Float32Array; indices: Uint32Array }): { surface: Surface; vertices: Float32Array; indices: Uint32Array }[] {
  const v = m.vertices, rooms: number[] = [], outside: number[] = [];
  for (let i = 0; i < m.indices.length; i += 3) {
    const t = [m.indices[i]!, m.indices[i + 1]!, m.indices[i + 2]!];
    (s.rooms.some((r) => t.every((k) => [0, 1, 2].every((a) => { const more = a === 1 ? 0 : UNDER_WALLS; return v[k * 3 + a]! >= r.min[a]! - more && v[k * 3 + a]! <= r.max[a]! + more; }))) ? rooms : outside).push(...t);
  }
  return [{ surface: 'indoor', vertices: v, indices: new Uint32Array(rooms) }, { surface: 'stone', vertices: v, indices: new Uint32Array(outside) }];
}
/** True for a game position in one of the rooms. */
export function insideRooms(s: Site, p: { x: number; y: number; z: number }): boolean {
  const [x, z] = toLocal(s, p.x, p.z), y = p.y - s.origin[1]! + 0.4;
  return s.rooms.some((r) => x > r.min[0]! && x < r.max[0]! && y > r.min[1]! && y < r.max[1]! && z > r.min[2]! && z < r.max[2]!);
}

/** One building: the definition for the place registry, and an update that keeps the right models in the scene. */
export function createLandmark(s: Services, lib: Library, site: Site) {
  const name = LANE + '.' + site.id, base = { x: site.origin[0]!, y: site.origin[1]!, z: site.origin[2]! };
  const floors: FloorSpec[] = site.floors.map((f) => ({ id: site.id + '.' + f.id, y: f.y + base.y, surface: f.surface as Surface, ceilingY: f.ceilingY >= OPEN_AIR ? f.ceilingY : f.ceilingY + base.y, ring: f.ring.map((p) => toGame(site, p[0]!, p[1]!)) }));
  const anchors: Anchor[] = site.anchors.map((a) => { const [x, z] = toGame(site, a.position[0]!, a.position[2]!); return { id: a.id, kind: a.kind as AnchorKind, position: { x, y: a.position[1]! + base.y, z }, yaw: a.yaw + site.yaw }; });
  interface State { wanted: boolean; turn: number; job: Promise<void> | null; model: Object3D | null; free: (() => void) | null; failed: unknown; tries: number; /** not asked for again before this time */ after: number }
  const parts = new Map<Part, State>();
  for (const p of ['lod0', 'lod1', 'lod2', 'interior'] as const) parts.set(p, { wanted: false, turn: 0, job: null, model: null, free: null, failed: null, tries: 0, after: 0 });
  const doors = site.doors.map((d) => { const [x, z] = toGame(site, d.at[0]!, d.at[2]!); return { d, x, y: base.y + d.at[1]!, z, open: 0, left: null as Object3D | null, right: null as Object3D | null }; });
  const near: EntityId[] = [];
  let level: Level = 2, seconds = 0;
  const bring = async (part: Part, p: State, turn: number): Promise<void> => {
    const id = name + '.' + part, [file, skins] = await Promise.allSettled([s.assets.load<{ scene: Object3D }>(id), part === 'interior' ? lib.rooms(site) : null]);
    if (file.status === 'rejected' || skins.status === 'rejected') {
      // Half of it may have arrived. A newer request may be using that half.
      if (turn === p.turn || !p.wanted) { if (skins.status === 'fulfilled') skins.value?.dispose(); if (file.status === 'fulfilled') s.assets.release(id); }
      throw file.status === 'rejected' ? file.reason : (skins as PromiseRejectedResult).reason;
    }
    const o = file.value.scene, rooms = skins.value;
    const free = (): void => { o.traverse((c) => { if (c instanceof Mesh) c.geometry.dispose(); }); rooms?.dispose(); s.assets.release(id); };
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) free(); return; }
    o.traverse((c) => {
      if (!(c instanceof Mesh)) return;
      const slot = (c.material as { name: string }).name, see = slot === 'clear';
      c.material = rooms ? rooms.get(slot) : lib.outer(slot);
      // The far model throws no shadow: it would add its draws to every cascade.
      c.castShadow = (part === 'lod0' || part === 'lod1') && !see; c.receiveShadow = part !== 'interior' && !see; if (see) c.renderOrder = 2;
    });
    o.name = id; o.position.set(base.x, base.y, base.z); o.rotation.y = site.yaw; o.visible = false; o.updateMatrixWorld(true);
    if (part === 'interior') for (const q of doors) { q.left = o.getObjectByName(q.d.nodes[0]!) ?? null; q.right = o.getObjectByName(q.d.nodes[1]!) ?? null; }
    p.model = o; p.free = free; p.tries = 0;
    s.scene.add(o);
  };
  /** Settles when the part is in the scene, also for a part that is already on its way. */
  const want = (part: Part, on: boolean): Promise<void> => {
    const p = parts.get(part)!;
    if (p.wanted === on) return p.job ?? Promise.resolve();
    p.wanted = on;
    const turn = ++p.turn;
    if (on) return p.job = bring(part, p, turn).catch((e: unknown) => { if (turn === p.turn) { p.wanted = false; p.job = null; p.after = seconds + RETRY * 2 ** Math.min(p.tries++, 5); } throw e; });
    p.job = null;
    if (p.model) { s.scene.remove(p.model); p.free?.(); p.model = null; p.free = null; if (part === 'interior') for (const q of doors) q.left = q.right = null; }
    return Promise.resolve();
  };
  const ask = (part: Part, on: boolean): void => { const p = parts.get(part)!; if (p.wanted !== on && (!on || seconds >= p.after)) want(part, on).catch((e: unknown) => { p.failed = e; }); };
  const place: PlaceDefinition = {
    id: site.id, label: site.label, buildingIds: site.buildingIds as unknown as PlaceDefinition['buildingIds'], center: base, preloadRadius: 320, activeRadius: 60, anchors, floors,
    // The far model is always there. Nearer ones and the rooms follow the camera in update(), because the registry asks for rooms 320 m away.
    async load(l) { if (l === 'exterior') await want('lod2', true); },
    unload() {},
  };
  return {
    place, site,
    async addCollision(): Promise<void> {
      const id = name + '.collision';
      for (const { surface, vertices, indices } of splitSurfaces(site, readCollision(await s.assets.load<ArrayBuffer>(id)))) s.physics.addStatic(name, { shape: 'trimesh', vertices, indices }, base, site.yaw, surface);
      s.assets.release(id);
    },
    /** Throws once for every file that did not load, after everything else is up to date. */
    update(x: number, z: number, dt: number): void {
      seconds += dt;
      const d = distanceTo(site, x, z);
      level = pickLevel(level, d);
      ask('lod2', true); ask('lod1', level < 2); ask('lod0', level === 0);
      if (d < ROOMS_IN) ask('interior', true); else if (d > ROOMS_OUT) ask('interior', false);
      // Show the finest model that has arrived.
      const shown = ([0, 1, 2] as const).find((l) => l >= level && parts.get(('lod' + l) as Part)!.model), rooms = parts.get('interior')!.model, open = rooms !== null && d < ROOMS_SEEN && shown !== undefined && shown < 2;
      for (const l of [0, 1, 2] as const) { const m = parts.get(('lod' + l) as Part)!.model; if (m) m.visible = l === shown; }
      if (rooms) rooms.visible = open;
      for (const l of [0, 1] as const) { const c = parts.get(('lod' + l) as Part)!.model?.getObjectByName('closed'); if (c) c.visible = !open; }
      for (const [n, p] of parts) if (p.failed) { const e = p.failed; p.failed = null; throw new Error(name + '.' + n + ' did not load', { cause: e }); }
    },
    /** Sliding leaves follow the people in front of them. */
    animate(dt: number): void {
      for (const q of doors) {
        if (!q.left || !q.right) continue;
        const someone = s.entities.query(q.x, q.z, q.d.reach, WALKERS, near) > 0 && near.some((id) => Math.abs((s.entities.get(id)?.position.y ?? 1e9) - q.y) < 2), to = someone ? 1 : 0;
        q.open += Math.sign(to - q.open) * Math.min(Math.abs(to - q.open), dt / 0.6);
        const e = q.open * q.open * (3 - 2 * q.open) * q.d.slide; q.left.position.x = -e; q.right.position.x = e;
      }
    },
    state: () => ({ level, loaded: [...parts].filter(([, p]) => p.model).map(([n]) => n), shown: [...parts].filter(([, p]) => p.model?.visible).map(([n]) => n), doors: doors.map((q) => q.open) }),
    dispose(): void { for (const p of parts.keys()) void want(p, false); s.physics.removeOwner(name); },
  };
}
export type Landmark = ReturnType<typeof createLandmark>;
