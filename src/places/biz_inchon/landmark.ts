import { Mesh } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Anchor, AnchorKind, PlaceDefinition } from '../../contracts/place.ts';
import type { FloorSpec, Surface } from '../../contracts/world.ts';
import { pickLevel, readCollision, ROOMS_IN, ROOMS_OUT, toGame } from '../campus/landmark.ts';
import type { Level } from '../campus/landmark.ts';
import type { Materials } from './materials.ts';

/** Written by build.mjs. Frame of the building: X to the right along the front, Y up from the main floor, Z towards the viewer. */
export interface LandmarkSite {
  id: string; label: string; building: string; /** game position of the frame, metres */ origin: number[]; /** radians */ yaw: number;
  /** minX, maxX, minZ, maxZ */ footprint: number[];
  /** Rooms with a roof: minX, maxX, minY, maxY, minZ, maxZ */ inside: number[][];
  /** picture with the light map on top and one panorama per probe below; range: light of a full texel */ light: { width: number; height: number; lightHeight: number; probe: number[]; range: number };
  /** Where polished surfaces take their reflections from. box: minX, maxX, minY, maxY, minZ, maxZ */ probes: { box: number[]; at: number[] }[];
  anchors: { id: string; kind: string; position: number[]; yaw: number }[];
  floors: { id: string; y: number; surface: string; ring: number[][]; ceilingY: number }[];
}
type PartName = 'lod0' | 'lod1' | 'lod2' | 'interior';
interface Part { name: PartName; wanted: boolean; /** counts requests, so that a late file is not used */ turn: number; model: Object3D | null; failed: unknown }
const ROOMS = 3;
/** Panes that stand in for the rooms while those are not loaded. */
const STAND_IN = '@doors';
const SEE_THROUGH: readonly string[] = ['clear', 'decal', 'gold', 'glassIn'];

/** One building: its entry in the place registry, its collision, and an update that keeps the right models in the scene. */
export function createLandmark(s: Services, mats: Materials, site: LandmarkSite) {
  const name = 'biz_inchon.' + site.id, up = site.origin[1]!, ox = site.origin[0]!, oz = site.origin[2]!, sin = Math.sin(site.yaw), cos = Math.cos(site.yaw), [x0, x1, z0, z1] = site.footprint as [number, number, number, number];
  const floors: FloorSpec[] = site.floors.map((f) => ({ id: site.id + '.' + f.id, y: f.y + up, surface: f.surface as Surface, ceilingY: f.ceilingY + up, ring: f.ring.map((p) => toGame(site, p[0]!, p[1]!)) }));
  const anchors: Anchor[] = site.anchors.map((a) => { const [x, z] = toGame(site, a.position[0]!, a.position[2]!); return { id: a.id, kind: a.kind as AnchorKind, position: { x, y: a.position[1]! + up, z }, yaw: a.yaw + site.yaw }; });
  const parts: Part[] = (['lod0', 'lod1', 'lod2', 'interior'] as const).map((n) => ({ name: n, wanted: false, turn: 0, model: null, failed: null })), standIns: Object3D[][] = [[], []];
  let level: Level = 2, /** a model came or went, or the level changed */ changed = true;

  const free = (p: Part, o: Object3D): void => { o.traverse((c) => { if (c instanceof Mesh) c.geometry.dispose(); }); s.assets.release(name + '.' + p.name); if (p.name === 'interior') mats.dropRooms(site.id); };
  const dress = (p: Part, o: Object3D): void => {
    const rooms = p.name === 'interior', far = p.name === 'lod2';
    o.traverse((c) => {
      if (!(c instanceof Mesh)) return;
      const slot = (c.material as { name: string }).name, clear = SEE_THROUGH.includes(slot); (c.material as { dispose(): void }).dispose();
      c.name = slot; c.material = rooms ? mats.room(site.id, slot) : far ? mats.far(slot) : mats.outside(slot.split('@')[0]!);
      c.castShadow = !rooms && !far && !clear; c.receiveShadow = !rooms && !clear; if (clear) c.renderOrder = slot === 'decal' || slot === 'gold' ? 1 : 2;
      c.matrixAutoUpdate = false; if (slot.endsWith(STAND_IN)) standIns[p.name === 'lod0' ? 0 : 1]!.push(c);
    });
    o.position.set(ox, up, oz); o.rotation.y = site.yaw; o.visible = false; o.updateMatrixWorld(true);
  };
  const load = async (p: Part): Promise<void> => {
    p.wanted = true; const turn = ++p.turn;
    const [o] = await Promise.all([s.assets.load<{ scene: Object3D }>(name + '.' + p.name).then((g) => g.scene), p.name === 'interior' ? mats.prepareRooms(site) : p.name === 'lod2' ? null : mats.prepareStone()]);
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) free(p, o); return; }
    dress(p, o); p.model = o; s.scene.add(o); changed = true;
  };
  const drop = (p: Part): void => { p.wanted = false; p.turn++; const o = p.model; if (!o) return; if (p.name === 'lod0' || p.name === 'lod1') standIns[p.name === 'lod0' ? 0 : 1]!.length = 0; s.scene.remove(o); p.model = null; free(p, o); changed = true; };
  const ask = (i: number, on: boolean): void => { const p = parts[i]!; if (p.wanted === on) return; if (on) load(p).catch((e: unknown) => { p.failed = e; p.wanted = false; }); else drop(p); };
  /** Shows the finest model that has arrived. */
  const show = (): void => {
    let shown = -1; for (let l = level as number; l <= 2 && shown < 0; l++) if (parts[l]!.model) shown = l;
    for (let l = 0; l <= 2; l++) { const m = parts[l]!.model; if (m) m.visible = l === shown; }
    const rooms = parts[ROOMS]!.model; if (rooms) rooms.visible = shown === 0 || shown === 1; for (const l of standIns) for (const c of l) c.visible = !rooms;
  };
  const [cx, cz] = toGame(site, (x0 + x1) / 2, (z0 + z1) / 2);
  const place: PlaceDefinition = {
    id: site.id, label: site.label, buildingIds: [site.building] as unknown as PlaceDefinition['buildingIds'], center: { x: cx, y: up, z: cz }, preloadRadius: 320, activeRadius: 60, anchors, floors,
    // The far model is always there. Nearer ones and the rooms follow the camera in update().
    async load(l) { if (l === 'exterior' && !parts[2]!.wanted) await load(parts[2]!); },
    unload() {},
  };
  return {
    place, site,
    async addCollision(): Promise<void> { const c = readCollision(await s.assets.load<ArrayBuffer>(name + '.collision')); s.physics.addStatic(name, { shape: 'trimesh', ...c }, { x: ox, y: up, z: oz }, site.yaw, 'stone'); },
    /** Called every frame: allocates nothing while the camera stays within one level. */
    update(gx: number, gz: number): void {
      for (let i = 0; i < parts.length; i++) { const p = parts[i]!; if (p.failed) { const e = p.failed; p.failed = null; throw new Error(name + '.' + p.name + ' did not load', { cause: e }); } }
      const dx = gx - ox, dz = gz - oz, x = dx * cos - dz * sin, z = dx * sin + dz * cos, d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)), next = pickLevel(level, d);
      if (next !== level) { level = next; changed = true; }
      ask(2, true); ask(1, level < 2); ask(0, level === 0); if (d < ROOMS_IN) ask(ROOMS, true); else if (d > ROOMS_OUT) ask(ROOMS, false);
      if (changed) { changed = false; show(); }
    },
    /** True for a game position in one of the rooms. */
    inside(gx: number, gy: number, gz: number): boolean {
      const dx = gx - ox, dz = gz - oz, x = dx * cos - dz * sin, y = gy - up, z = dx * sin + dz * cos;
      for (let i = 0; i < site.inside.length; i++) { const b = site.inside[i]!; if (x > b[0]! && x < b[1]! && y > b[2]! && y < b[3]! && z > b[4]! && z < b[5]!) return true; }
      return false;
    },
    state: () => ({ level, loaded: parts.filter((p) => p.model).map((p) => p.name), shown: parts.filter((p) => p.model?.visible).map((p) => p.name) }),
    dispose(): void { for (const p of parts) if (p.wanted) drop(p); s.physics.removeOwner(name); },
  };
}
export type Landmark = ReturnType<typeof createLandmark>;
