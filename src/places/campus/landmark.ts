import { Mesh } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Anchor, AnchorKind, PlaceDefinition } from '../../contracts/place.ts';
import type { FloorSpec, Surface } from '../../contracts/world.ts';
import type { CampusMaterials, Mirror } from './materials.ts';

/** Written by build.py. Everything is in the frame of the building: X along the front, Y up from its ground line, Z towards the viewer. */
export interface LandmarkSite {
  id: string; /** game position of the frame, metres */ origin: number[]; /** radians */ yaw: number;
  /** minX, maxX, minZ, maxZ */ footprint: number[];
  floors: { id: string; y: number; surface: string; ring: number[][]; ceilingY: number }[];
  anchors: { id: string; kind: string; position: number[]; yaw: number }[];
  /** what the polished floors of its rooms reflect */ mirror?: Mirror;
}
export interface LandmarkInfo { site: LandmarkSite; label: string; buildingIds: readonly string[] }
export type Level = 0 | 1 | 2;

/** Metres from the outline of the building. A model is kept until the camera is SLACK beyond its limit. Beyond SHADOW the far model casts none. */
export const NEAR = 60, MIDDLE = 170, SLACK = 12, ROOMS_IN = 80, ROOMS_OUT = 110, SHADOW = 250;

export function toGame(s: LandmarkSite, x: number, z: number): [number, number] {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  return [s.origin[0]! + x * cos + z * sin, s.origin[2]! - x * sin + z * cos];
}
/** Distance on the ground from a game position to the outline of the building. */
export function distanceTo(s: LandmarkSite, gx: number, gz: number): number {
  const dx = gx - s.origin[0]!, dz = gz - s.origin[2]!, sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  const x = dx * cos - dz * sin, z = dx * sin + dz * cos, [x0, x1, z0, z1] = s.footprint as [number, number, number, number];
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
}
export function pickLevel(now: Level, d: number): Level {
  const near = now === 0 ? NEAR + SLACK : NEAR, middle = now < 2 ? MIDDLE + SLACK : MIDDLE;
  return d < near ? 0 : d < middle ? 1 : 2;
}
export function readCollision(b: ArrayBuffer): { vertices: Float32Array; indices: Uint32Array } {
  const [nv, nf] = new Uint32Array(b, 0, 2) as unknown as [number, number];
  if (b.byteLength !== 8 + nv * 12 + nf * 12) throw new Error('collision file has the wrong length');
  return { vertices: new Float32Array(b, 8, nv * 3), indices: new Uint32Array(b, 8 + nv * 12, nf * 3) };
}

/** One building: definition for the place registry, and an update that keeps the right models in the scene. */
export function createLandmark(s: Services, mats: CampusMaterials, info: LandmarkInfo) {
  const { site } = info, name = 'campus.' + site.id;
  const floors: FloorSpec[] = site.floors.map((f) => ({ id: site.id + '.' + f.id, y: f.y + site.origin[1]!, surface: f.surface as Surface, ceilingY: f.ceilingY + site.origin[1]!, ring: f.ring.map((p) => toGame(site, p[0]!, p[1]!)) }));
  const anchors: Anchor[] = site.anchors.map((a) => {
    const [x, z] = toGame(site, a.position[0]!, a.position[2]!);
    return { id: a.id, kind: a.kind as AnchorKind, position: { x, y: a.position[1]! + site.origin[1]!, z }, yaw: a.yaw + site.yaw };
  });
  type Part = 'lod0' | 'lod1' | 'lod2' | 'interior';
  const parts = new Map<Part, { wanted: boolean; turn: number; model: Object3D | null; failed: unknown }>();
  for (const p of ['lod0', 'lod1', 'lod2', 'interior'] as const) parts.set(p, { wanted: false, turn: 0, model: null, failed: null });
  let level: Level = 2, dropped = 0, shadowless = false;
  const free = (part: Part, o: Object3D): void => { o.traverse((c) => { if (c instanceof Mesh) c.geometry.dispose(); }); s.assets.release(name + '.' + part); mats.drop(name + '.' + part); };
  const want = async (part: Part, on: boolean): Promise<void> => {
    const p = parts.get(part)!;
    if (p.wanted === on) return;
    p.wanted = on;
    const turn = ++p.turn;
    if (!on) { if (p.model) { s.scene.remove(p.model); free(part, p.model); p.model = null; } return; }
    await mats.prepare(name + '.' + part, site.mirror ?? null);
    const o = (await s.assets.load<{ scene: Object3D }>(name + '.' + part)).scene;
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { dropped++; if (!p.wanted) free(part, o); return; }
    o.traverse((c) => {
      if (!(c instanceof Mesh)) return;
      c.material = mats.resolve((c.material as { name: string }).name, name + '.' + part);
      c.castShadow = part !== 'interior' && !(part === 'lod2' && shadowless); c.receiveShadow = true;
    });
    o.name = name + '.' + part;
    o.position.set(site.origin[0]!, site.origin[1]!, site.origin[2]!); o.rotation.y = site.yaw; o.visible = false; o.updateMatrixWorld(true);
    p.model = o;
    s.scene.add(o);
  };
  const ask = (part: Part, on: boolean): void => { const p = parts.get(part)!; want(part, on).catch((e: unknown) => { p.failed = e; p.wanted = false; }); };
  const place: PlaceDefinition = {
    id: site.id, label: info.label, buildingIds: info.buildingIds as PlaceDefinition['buildingIds'],
    center: { x: site.origin[0]!, y: site.origin[1]!, z: site.origin[2]! }, preloadRadius: 320, activeRadius: 60, anchors, floors,
    // The far model is always there. Nearer ones and the rooms follow the camera in update().
    async load(l) { if (l === 'exterior') await want('lod2', true); },
    unload() {},
  };
  return {
    place,
    async addCollision(): Promise<void> {
      const c = readCollision(await s.assets.load<ArrayBuffer>(name + '.collision'));
      s.physics.addStatic(name, { shape: 'trimesh', ...c }, { x: site.origin[0]!, y: site.origin[1]!, z: site.origin[2]! }, site.yaw, 'stone');
    },
    update(x: number, z: number): void {
      for (const [n, p] of parts) if (p.failed) { const e = p.failed; p.failed = null; throw new Error(name + '.' + n + ' did not load', { cause: e }); }
      const d = distanceTo(site, x, z);
      level = pickLevel(level, d);
      const away = d > (shadowless ? SHADOW - SLACK : SHADOW);
      if (away !== shadowless) { shadowless = away; parts.get('lod2')!.model?.traverse((c) => { if (c instanceof Mesh) c.castShadow = !away; }); }
      ask('lod2', true);
      ask('lod1', level < 2); ask('lod0', level === 0);
      const rooms = parts.get('interior')!;
      if (!s.assets.has(name + '.interior')) { /* no rooms to walk into */ } else if (d < ROOMS_IN) ask('interior', true); else if (d > ROOMS_OUT) ask('interior', false);
      // Show the finest model that has arrived.
      const shown = ([0, 1, 2] as const).find((l) => l >= level && parts.get(('lod' + l) as Part)!.model);
      for (const l of [0, 1, 2] as const) { const m = parts.get(('lod' + l) as Part)!.model; if (m) m.visible = l === shown; }
      if (rooms.model) rooms.model.visible = shown !== undefined && shown < 2;
      for (const l of [0, 1] as const) parts.get(('lod' + l) as Part)!.model?.traverse((c) => { if (c.name.startsWith('doors')) c.visible = !rooms.model; });
    },
    state: () => ({ level, dropped, loaded: [...parts].filter(([, p]) => p.model).map(([n]) => n), shown: [...parts].filter(([, p]) => p.model?.visible).map(([n]) => n) }),
    dispose(): void { for (const p of parts.keys()) void want(p, false); s.physics.removeOwner(name); },
  };
}
