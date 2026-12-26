import { Mesh } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Anchor, AnchorKind, PlaceDefinition } from '../../contracts/place.ts';
import type { FloorSpec, Surface } from '../../contracts/world.ts';
import { distanceTo, pickLevel, readCollision, ROOMS_IN, ROOMS_OUT, toGame } from '../campus/landmark.ts';
import type { Level } from '../campus/landmark.ts';
import type { Materials } from './materials.ts';

/** Written by build.mjs. Frame of the building: X to the right along the front, Y up from the ground floor, Z towards the viewer. */
export interface LandmarkSite {
  id: string; label: string; building: string; /** game position of the main door, metres */ origin: number[]; /** radians */ yaw: number; /** minX, maxX, minZ, maxZ */ footprint: number[];
  /** picture with the light map on top and one panorama per probe below; range: light of a full texel */ light: { width: number; height: number; lightHeight: number; probe: number[]; range: number };
  /** Where polished surfaces take their reflections from. box: minX, maxX, minY, maxY, minZ, maxZ */ probes: { box: number[]; at: number[] }[];
  anchors: { id: string; kind: string; position: number[]; yaw: number }[];
  floors: { id: string; y: number; surface: string; ring: number[][]; ceilingY: number }[];
}
type Part = 'lod0' | 'lod1' | 'lod2' | 'interior';
const PARTS: readonly Part[] = ['lod0', 'lod1', 'lod2', 'interior'];
/** Panes that stand in for the rooms while those are not loaded. */
const STAND_IN = '@doors';

/** One building: its entry in the place registry, its collision, and an update that keeps the right models in the scene. */
export function createLandmark(s: Services, mats: Materials, site: LandmarkSite) {
  const name = 'sk_samsung.' + site.id, up = site.origin[1]!;
  const floors: FloorSpec[] = site.floors.map((f) => ({ id: site.id + '.' + f.id, y: f.y + up, surface: f.surface as Surface, ceilingY: f.ceilingY + up, ring: f.ring.map((p) => toGame(site, p[0]!, p[1]!)) }));
  const anchors: Anchor[] = site.anchors.map((a) => { const [x, z] = toGame(site, a.position[0]!, a.position[2]!); return { id: a.id, kind: a.kind as AnchorKind, position: { x, y: a.position[1]! + up, z }, yaw: a.yaw + site.yaw }; });
  const parts = new Map(PARTS.map((p) => [p, { wanted: false, turn: 0, model: null as Object3D | null, failed: null as unknown }]));
  let level: Level = 2;
  const free = (part: Part, o: Object3D): void => { o.traverse((c) => { if (c instanceof Mesh) c.geometry.dispose(); }); s.assets.release(name + '.' + part); if (part === 'interior') mats.dropRooms(site.id); };
  const want = async (part: Part, on: boolean): Promise<void> => {
    const p = parts.get(part)!;
    if (p.wanted === on) return;
    p.wanted = on;
    const turn = ++p.turn;
    if (!on) { if (p.model) { s.scene.remove(p.model); free(part, p.model); p.model = null; } return; }
    const [o] = await Promise.all([s.assets.load<{ scene: Object3D }>(name + '.' + part).then((g) => g.scene), part === 'interior' ? mats.prepareRooms(site) : part === 'lod2' ? null : mats.prepareStone()]);
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) free(part, o); return; }
    o.traverse((c) => {
      if (!(c instanceof Mesh)) return;
      const slot = (c.material as { name: string }).name;
      c.name = slot; c.material = part === 'interior' ? mats.room(site.id, slot) : part === 'lod2' ? mats.far(slot) : mats.outside(slot.split('@')[0]!);
      const seeThrough = slot === 'clear' || slot === 'decal';
      c.castShadow = part !== 'interior' && part !== 'lod2' && !seeThrough; c.receiveShadow = part !== 'interior' && !seeThrough;
      if (seeThrough || slot === 'glassIn' || slot === 'rail') c.renderOrder = slot === 'decal' ? 1 : 2;
    });
    o.position.set(site.origin[0]!, up, site.origin[2]!); o.rotation.y = site.yaw; o.visible = false; o.updateMatrixWorld(true);
    p.model = o; s.scene.add(o);
  };
  const ask = (part: Part, on: boolean): void => { const p = parts.get(part)!; want(part, on).catch((e: unknown) => { p.failed = e; p.wanted = false; }); };
  const [cx, cz] = toGame(site, (site.footprint[0]! + site.footprint[1]!) / 2, -20);
  const place: PlaceDefinition = {
    id: site.id, label: site.label, buildingIds: [site.building] as unknown as PlaceDefinition['buildingIds'], center: { x: cx, y: up, z: cz }, preloadRadius: 320, activeRadius: 60, anchors, floors,
    // The far model is always there. Nearer ones and the rooms follow the camera in update().
    async load(l) { if (l === 'exterior') await want('lod2', true); },
    unload() {},
  };
  return {
    place, site,
    async addCollision(): Promise<void> {
      const c = readCollision(await s.assets.load<ArrayBuffer>(name + '.collision'));
      s.physics.addStatic(name, { shape: 'trimesh', ...c }, { x: site.origin[0]!, y: up, z: site.origin[2]! }, site.yaw, 'stone');
      // The deployed SK Future collision ends at step_6. Keep its front door on a real floor instead of leaving a 1.46 m gap before the anchor.
      const landing = site.floors.find((f) => f.id === 'door_landing');
      if (landing) {
        const xs = landing.ring.map((p) => p[0]!), zs = landing.ring.map((p) => p[1]!);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), [x, z] = toGame(site, (x0 + x1) / 2, (z0 + z1) / 2);
        s.physics.addStatic(name, { shape: 'box', half: { x: (x1 - x0) / 2, y: 0.06, z: (z1 - z0) / 2 } }, { x, y: landing.y + up - 0.06, z }, site.yaw, 'stone');
      }
    },
    update(x: number, z: number): void {
      for (const [n, p] of parts) if (p.failed) { const e = p.failed; p.failed = null; throw new Error(name + '.' + n + ' did not load', { cause: e }); }
      const d = distanceTo(site, x, z); level = pickLevel(level, d);
      ask('lod2', true); ask('lod1', level < 2); ask('lod0', level === 0);
      if (d < ROOMS_IN) ask('interior', true); else if (d > ROOMS_OUT) ask('interior', false);
      // Show the finest model that has arrived.
      const shown = ([0, 1, 2] as const).find((l) => l >= level && parts.get(('lod' + l) as Part)!.model), rooms = parts.get('interior')!.model;
      for (const l of [0, 1, 2] as const) { const m = parts.get(('lod' + l) as Part)!.model; if (m) m.visible = l === shown; }
      if (rooms) rooms.visible = shown !== undefined && shown < 2;
      for (const l of [0, 1] as const) parts.get(('lod' + l) as Part)!.model?.traverse((c) => { if (c.name.endsWith(STAND_IN)) c.visible = !rooms; });
    },
    /** True for a game position inside the outline and below the roof. */
    inside: (x: number, y: number, z: number): boolean => distanceTo(site, x, z) === 0 && y > up - 1 && y < up + 17,
    state: () => ({ level, loaded: [...parts].filter(([, p]) => p.model).map(([n]) => n), shown: [...parts].filter(([, p]) => p.model?.visible).map(([n]) => n) }),
    dispose(): void { for (const p of parts.keys()) void want(p, false); s.physics.removeOwner(name); },
  };
}
