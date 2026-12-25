import { Mesh } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { PlaceDefinition } from '../../contracts/place.ts';
import type { BuildingId } from '../../contracts/world.ts';
import type { HanaSciMaterials } from './materials.ts';
import { anchorsOf, distanceTo, floorsOf, pickLevel, readCollision, ROOMS_IN, ROOMS_OUT, toGame } from './site.ts';
import type { LandmarkSite, Level } from './site.ts';

type Part = 'lod0' | 'lod1' | 'lod2' | 'interior';
const PARTS = ['lod0', 'lod1', 'lod2', 'interior'] as const;
/** Glass and light do not throw shadows; everything else of the near models does. */
/** Milliseconds before a file that did not load is asked for again. */
const RETRY = 5000;
const NO_SHADOW = new Set(['clear', 'milk', 'lamp', 'sign', 'signLit', 'books']);

/** One building: definition for the place registry, and an update that keeps the right models in the scene. */
export function createLandmark(s: Services, mats: HanaSciMaterials, site: LandmarkSite) {
  const name = 'hana_sci.' + site.id, [cx, cz] = toGame(site, site.centre[0]!, site.centre[2]!);
  const parts = new Map<Part, { wanted: boolean; turn: number; model: Object3D | null; failed: unknown; retryAt: number }>();
  for (const p of PARTS) parts.set(p, { wanted: false, turn: 0, model: null, failed: null, retryAt: 0 });
  let level: Level = 2;
  const free = (part: Part, o: Object3D): void => { o.traverse((c) => { if (c instanceof Mesh) c.geometry.dispose(); }); s.assets.release(name + '.' + part); mats.drop(site.id, part); };
  const fetch = async (part: Part, on: boolean): Promise<void> => {
    const p = parts.get(part)!;
    if (p.wanted === on) return;
    p.wanted = on;
    const turn = ++p.turn;
    if (!on) { if (p.model) { s.scene.remove(p.model); free(part, p.model); p.model = null; } return; }
    await mats.prepare(site.id, part);
    const o = (await s.assets.load<{ scene: Object3D }>(name + '.' + part)).scene;
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) free(part, o); return; }
    o.traverse((c) => {
      if (!(c instanceof Mesh)) return;
      const slot = (c.material as { name: string }).name;
      c.material = mats.resolve(slot, site.id, part, c);
      c.castShadow = part !== 'lod2' && !NO_SHADOW.has(slot); c.receiveShadow = part !== 'lod2' && slot !== 'lamp';
      if (slot === 'clear' || slot === 'milk') c.renderOrder = 3;
      c.matrixAutoUpdate = false;
    });
    o.position.set(site.origin[0]!, site.origin[1]!, site.origin[2]!); o.rotation.y = site.yaw; o.visible = false; o.updateMatrixWorld(true);
    p.model = o;
    s.scene.add(o);
  };
  const want = async (part: Part, on: boolean): Promise<void> => {
    const p = parts.get(part)!, turn = p.turn + (p.wanted === on ? 0 : 1);
    try { await fetch(part, on); } catch (e) { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + RETRY; } throw e; }
  };
  const ask = (part: Part, on: boolean): void => {
    const p = parts.get(part)!;
    if (on && !p.wanted && performance.now() < p.retryAt) return;
    want(part, on).catch((e: unknown) => { p.failed = e; });
  };
  const place: PlaceDefinition = {
    id: site.id, label: site.label, buildingIds: site.buildingIds as readonly BuildingId[],
    center: { x: cx, y: site.centre[1]!, z: cz }, preloadRadius: 320, activeRadius: 70, anchors: anchorsOf(site), floors: floorsOf(site),
    // The far model is always there. Nearer ones and the rooms follow the camera in update().
    async load(l) { if (l === 'exterior') await want('lod2', true); },
    unload() {},
  };
  return {
    place,
    /** Once, at the start: the openings in the ground are permanent, so what carries people over them has to be as well. */
    async addCollision(): Promise<void> {
      const c = readCollision(await s.assets.load<ArrayBuffer>(name + '.collision'));
      s.physics.addStatic(name, { shape: 'trimesh', ...c }, { x: site.origin[0]!, y: site.origin[1]!, z: site.origin[2]! }, site.yaw, 'stone');
    },
    update(x: number, z: number): void {
      const d = distanceTo(site, x, z), rooms = parts.get('interior')!;
      level = pickLevel(level, d);
      ask('lod2', true); ask('lod1', level < 2); ask('lod0', level === 0);
      if (d < ROOMS_IN) ask('interior', true); else if (d > ROOMS_OUT) ask('interior', false);
      // Show the finest model that has arrived.
      const shown = ([0, 1, 2] as const).find((l) => l >= level && parts.get(('lod' + l) as Part)!.model);
      for (const l of [0, 1, 2] as const) { const m = parts.get(('lod' + l) as Part)!.model; if (m) m.visible = l === shown; }
      const open = rooms.model !== null && shown === 0;
      if (rooms.model) rooms.model.visible = open;
      // The closed glass fronts give way to the rooms.
      parts.get('lod0')!.model?.traverse((c) => { if (c.name.startsWith('doors')) c.visible = !open; });
      for (const [n, p] of parts) if (p.failed) { const e = p.failed; p.failed = null; throw new Error(name + '.' + n + ' did not load', { cause: e }); }
    },
    state: () => ({ level, loaded: [...parts].filter(([, p]) => p.model).map(([n]) => n), shown: [...parts].filter(([, p]) => p.model?.visible).map(([n]) => n) }),
    dispose(): void { for (const p of parts.keys()) void want(p, false); s.physics.removeOwner(name); },
  };
}
