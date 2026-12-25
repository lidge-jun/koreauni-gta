import { Mesh, PointLight } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Anchor, AnchorKind, PlaceDefinition } from '../../contracts/place.ts';
import type { FloorSpec, Surface } from '../../contracts/world.ts';
import { distanceTo, pickLevel, readCollision, toGame } from '../campus/landmark.ts';
import type { Level } from '../campus/landmark.ts';
import type { Materials } from './materials.ts';
import type { Pavement } from './pavement.ts';

/** Written by build.mjs. Frame of the house: X from the alley to the media hall, Y up from the floor of the cafe, Z towards the lane in the south. */
export interface PivilleSite {
  id: string; label: string; building: string; /** game position of the frame, metres */ origin: number[]; /** radians */ yaw: number; /** minX, maxX, minZ, maxZ */ footprint: number[];
  /** picture with the light map on top and one panorama per probe below; range: light of a full texel */ light: { width: number; height: number; lightHeight: number; probe: number[]; range: number };
  /** Where polished surfaces take their reflections from. box: minX, maxX, minY, maxY, minZ, maxZ */ probes: { box: number[]; at: number[] }[];
  anchors: { id: string; kind: string; position: number[]; yaw: number }[];
  floors: { id: string; y: number; surface: string; ring: number[][]; ceilingY: number }[];
}
type Part = 'lod0' | 'lod1' | 'lod2' | 'interior';
const PARTS: readonly Part[] = ['lod0', 'lod1', 'lod2', 'interior'];
/** Glass, light and lettering throw no shadow. */
const NO_SHADOW: ReadonlySet<string> = new Set(['clear', 'lamp', 'sign', 'paint', 'glass']);
/** Lamps under the overhang, over the timber deck and in the covered court of block S: place, reach in metres, brightness, share that burns by day. */
export const LAMPS = [[-3, 1.5, 0.4, 13, 10, 0.3], [9.4, 6.3, 0, 15, 10, 0.25], [23.6, 4.1, -2.6, 14, 10, 0.8]] as const;
const id = (part: string): string => 'piville.' + part;

/** The house: its entry in the place registry, its collision, and an update that keeps the right models in the scene. */
export function createLandmark(s: Services, mats: Materials, site: PivilleSite, pavement: Pavement | null) {
  const [ox, up, oz] = site.origin as [number, number, number];
  const floors: FloorSpec[] = site.floors.map((f) => ({ id: site.id + '.' + f.id, y: f.y + up, surface: f.surface as Surface, ceilingY: f.ceilingY + up, ring: f.ring.map((p) => toGame(site, p[0]!, p[1]!)) }));
  const anchors: Anchor[] = site.anchors.map((a) => { const [x, z] = toGame(site, a.position[0]!, a.position[2]!); return { id: a.id, kind: a.kind as AnchorKind, position: { x, y: a.position[1]! + up, z }, yaw: a.yaw + site.yaw }; });
  const parts = new Map(PARTS.map((p) => [p, { wanted: false, turn: 0, model: null as Object3D | null, failed: null as unknown }]));
  // The lamps stay in the scene, so that night never changes the number of lights.
  const lamps = LAMPS.map(([x, y, z, reach]) => { const l = new PointLight(0xffc680, 0, reach, 1.4), [gx, gz] = toGame(site, x, z); l.name = 'piville.light'; l.position.set(gx, y + up, gz); s.scene.add(l); return l; });
  let level: Level = 2;
  const free = (part: Part, o: Object3D): void => { o.traverse((c) => { if (c instanceof Mesh) c.geometry.dispose(); }); s.assets.release(id(part)); if (part === 'interior') mats.dropRooms(); };
  const want = async (part: Part, on: boolean): Promise<void> => {
    const p = parts.get(part)!;
    if (p.wanted === on) return;
    p.wanted = on;
    const turn = ++p.turn;
    if (!on) { if (p.model) { s.scene.remove(p.model); free(part, p.model); p.model = null; } return; }
    const [o] = await Promise.all([s.assets.load<{ scene: Object3D }>(id(part)).then((g) => g.scene), part === 'interior' ? mats.prepareRooms(site) : mats.prepareSigns()]);
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) free(part, o); return; }
    o.traverse((c) => {
      if (!(c instanceof Mesh)) return;
      const slot = (c.material as { name: string }).name, outside = part !== 'interior';
      c.name = slot; c.material = outside ? mats.outside(slot) : mats.room(slot); c.castShadow = outside && part !== 'lod2' && !NO_SHADOW.has(slot); c.receiveShadow = outside && !NO_SHADOW.has(slot);
      if (slot === 'sign' || slot === 'paint' || slot === 'decal') c.renderOrder = 1; else if (slot === 'clear' || slot === 'glassIn' || slot === 'rail') c.renderOrder = 2;
    });
    o.name = id(part); o.position.set(ox, up, oz); o.rotation.y = site.yaw; o.visible = false; o.updateMatrixWorld(true);
    p.model = o; s.scene.add(o);
  };
  const ask = (part: Part, on: boolean): void => { const p = parts.get(part)!; want(part, on).catch((e: unknown) => { p.failed = e; p.wanted = false; }); };
  const model = (part: Part): Object3D | null => parts.get(part)!.model;
  const [cx, cz] = toGame(site, 14, 0);
  const place: PlaceDefinition = {
    id: site.id, label: site.label, buildingIds: [site.building] as unknown as PlaceDefinition['buildingIds'], center: { x: cx, y: up, z: cz }, preloadRadius: 320, activeRadius: 60, anchors, floors,
    // The far model is always there. Nearer ones and the rooms follow the camera in update().
    async load(l) { if (l === 'exterior') await want('lod2', true); },
    unload() {},
  };
  return {
    place, site,
    async addCollision(): Promise<void> { const c = readCollision(await s.assets.load<ArrayBuffer>(id('collision'))); s.physics.addStatic('piville', { shape: 'trimesh', ...c }, { x: ox, y: up, z: oz }, site.yaw, 'stone'); },
    update(x: number, z: number): void {
      for (const [n, p] of parts) if (p.failed) { const e = p.failed; p.failed = null; throw new Error(id(n) + ' did not load', { cause: e }); }
      level = pickLevel(level, distanceTo(site, x, z));
      ask('lod2', true); ask('lod1', level < 2); ask('lod0', level === 0); ask('interior', level === 0);
      // The near model has real windows, so it waits for the rooms behind them.
      const ready = (l: Level): boolean => model(('lod' + l) as Part) !== null && (l > 0 || model('interior') !== null), shown = ([0, 1, 2] as const).find((l) => l >= level && ready(l));
      for (const l of [0, 1, 2] as const) { const m = model(('lod' + l) as Part); if (m) m.visible = l === shown; }
      const rooms = model('interior'); if (rooms) rooms.visible = shown === 0;
      pavement?.show(shown ?? 2);
      lamps.forEach((l, i) => { l.intensity = level < 2 ? LAMPS[i]![4] * Math.max(s.environment.night, LAMPS[i]![5]) : 0; });
    },
    /** True for a point under a ceiling of the house. */
    inside: (p: { x: number; y: number; z: number }): boolean => { const g = s.world.ground(p.x, p.z, p.y); return g?.placeId === site.id && g.surface === 'indoor' || distanceTo(site, p.x, p.z) === 0 && g?.placeId === site.id && g.surface === 'stairs' && site.floors.some((f) => f.ceilingY < 900 && Math.abs(f.y + up - g.y) < 0.01 && f.surface === 'stairs'); },
    state: () => ({ level, loaded: PARTS.filter((p) => model(p)), shown: PARTS.filter((p) => model(p)?.visible) }),
    dispose(): void { for (const p of PARTS) void want(p, false); for (const l of lamps) { s.scene.remove(l); l.dispose(); } s.physics.removeOwner('piville'); },
  };
}
