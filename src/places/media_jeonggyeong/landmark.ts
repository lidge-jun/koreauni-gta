import { Mesh, PointLight } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Anchor, AnchorKind, PlaceDefinition } from '../../contracts/place.ts';
import type { FloorSpec, Surface } from '../../contracts/world.ts';
import { distanceTo, pickLevel, readCollision, toGame } from '../campus/landmark.ts';
import type { LandmarkSite, Level } from '../campus/landmark.ts';
import type { HallMaterials, Rooms } from './materials.ts';

/** Written by build.py. Everything in site and probe is in the frame of the building. */
export interface Hall {
  folder: string; label: string; buildingIds: readonly string[];
  /** Where the picture that polished floors mirror was taken, and the box it is projected on. */ probe: { eye: number[]; min: number[]; max: number[] };
  /** Lamps at the doors and under the overhangs, lit after dark. reach in metres */ lamps: { position: number[]; colour: number; power: number; reach: number }[];
  site: LandmarkSite;
}
export type Part = 'lod0' | 'lod1' | 'lod2' | 'interior';
export const PARTS: readonly Part[] = ['lod0', 'lod1', 'lod2', 'interior'];
export const assetId = (hall: Pick<Hall, 'folder'>, name: string): string => 'media_jeonggyeong.' + hall.folder + '.' + name;

/** One step of a part at a time, so that a model can never be freed while it is still on its way. */
interface Slot { wanted: boolean; model: Object3D | null; rooms: Rooms | null; work: Promise<void>; failed: unknown }

/** One building: its definition for the place registry, and an update that keeps the right models in the scene. */
export function createHall(s: Services, mats: HallMaterials, hall: Hall) {
  const { site } = hall, owner = 'media_jeonggyeong.' + hall.folder, [ox, oy, oz] = site.origin as [number, number, number];
  const floors: FloorSpec[] = site.floors.map((f) => ({ id: site.id + '.' + f.id, y: f.y + oy, surface: f.surface as Surface, ceilingY: f.ceilingY + oy, ring: f.ring.map((p) => toGame(site, p[0]!, p[1]!)) }));
  const anchors: Anchor[] = site.anchors.map((a) => { const [x, z] = toGame(site, a.position[0]!, a.position[2]!); return { id: a.id, kind: a.kind as AnchorKind, position: { x, y: a.position[1]! + oy, z }, yaw: a.yaw + site.yaw }; });
  const slots = new Map<Part, Slot>(PARTS.map((p) => [p, { wanted: false, model: null, rooms: null, work: Promise.resolve(), failed: null }]));
  const of = (p: Part): Slot => slots.get(p)!;
  // The lamps stay in the scene, so that night never changes the number of lights.
  const lamps = hall.lamps.map((l) => { const o = new PointLight(l.colour, 0, l.reach, 1.2), [x, z] = toGame(site, l.position[0]!, l.position[2]!); o.name = owner + '.lamp'; o.position.set(x, l.position[1]! + oy, z); s.scene.add(o); return o; });
  let level: Level = 2;

  const drop = (part: Part, q: Slot): void => {
    if (!q.model) return;
    s.scene.remove(q.model); q.model.traverse((c) => { if (c instanceof Mesh) c.geometry.dispose(); });
    q.rooms?.dispose(); q.rooms = null; q.model = null; s.assets.release(assetId(hall, part));
  };
  const fetchPart = async (part: Part, q: Slot): Promise<void> => {
    const [file, rooms] = await Promise.all([s.assets.load<{ scene: Object3D }>(assetId(hall, part)), part === 'interior' ? mats.rooms(hall) : null]), o = file.scene;
    o.traverse((c) => {
      if (!(c instanceof Mesh)) return;
      const slot = (c.material as { name: string }).name, solid = slot === 'solid' || slot === 'glass';
      c.material = rooms?.resolve(slot) ?? mats.resolve(slot); c.castShadow = solid && (part === 'lod0' || part === 'lod1'); c.receiveShadow = solid;
      if (slot.endsWith('clear')) c.renderOrder = 2;
    });
    o.name = owner + '.' + part; o.position.set(ox, oy, oz); o.rotation.y = site.yaw; o.visible = false; o.updateMatrixWorld(true); q.model = o; q.rooms = rooms; s.scene.add(o);
  };
  const want = (part: Part, on: boolean): Promise<void> => {
    const q = of(part);
    if (q.wanted !== on) {
      q.wanted = on;
      q.work = q.work.then(async () => { if (q.wanted && !q.model) await fetchPart(part, q); if (!q.wanted) drop(part, q); }).catch((e: unknown) => { q.failed = e; q.wanted = false; });
    }
    return q.work;
  };
  const place: PlaceDefinition = {
    id: site.id, label: hall.label, buildingIds: hall.buildingIds as PlaceDefinition['buildingIds'], center: { x: ox, y: oy, z: oz }, preloadRadius: 320, activeRadius: 60, anchors, floors,
    // The far model stays for good, because the town leaves these buildings out. Nearer ones and the rooms follow the camera in update().
    async load(l) { if (l === 'exterior') { await want('lod2', true); check(); } },
    unload() {},
  };
  const check = (): void => { for (const [p, q] of slots) if (q.failed) { const cause = q.failed; q.failed = null; throw new Error(owner + '.' + p + ' did not load', { cause }); } };
  return {
    place,
    async addCollision(): Promise<void> {
      const c = readCollision(await s.assets.load<ArrayBuffer>(assetId(hall, 'collision')));
      s.physics.addStatic(owner, { shape: 'trimesh', ...c }, { x: ox, y: oy, z: oz }, site.yaw, 'stone');
    },
    update(x: number, z: number): void {
      check(); level = pickLevel(level, distanceTo(site, x, z));
      void want('lod2', true); void want('lod1', level < 2); void want('lod0', level === 0); void want('interior', level === 0);
      // The near model has real windows, so it waits for the rooms behind them.
      const ready = (l: Level): boolean => of(('lod' + l) as Part).model !== null && (l > 0 || of('interior').model !== null), shown = ([0, 1, 2] as const).find((l) => l >= level && ready(l));
      for (const l of [0, 1, 2] as const) { const m = of(('lod' + l) as Part).model; if (m) m.visible = l === shown; }
      const rooms = of('interior').model; if (rooms) rooms.visible = shown === 0;
      lamps.forEach((o, i) => { o.intensity = level < 2 ? hall.lamps[i]!.power * s.environment.night : 0; });
    },
    /** True for a point below a ceiling of this building. */
    inside: (p: { x: number; y: number; z: number }): boolean => { const g = s.world.ground(p.x, p.z, p.y); return g?.placeId === site.id && g.surface === 'indoor'; },
    state: () => ({ level, loaded: PARTS.filter((p) => of(p).model), shown: PARTS.filter((p) => of(p).model?.visible) }),
    async dispose(): Promise<void> { s.physics.removeOwner(owner); for (const o of lamps) { s.scene.remove(o); o.dispose(); } await Promise.all(PARTS.map((p) => want(p, false))); },
  };
}
export type HallView = ReturnType<typeof createHall>;

