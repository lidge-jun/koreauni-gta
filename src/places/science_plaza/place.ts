import { Mesh } from 'three/webgpu';
import type { Material, Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { PlaceDefinition } from '../../contracts/place.ts';
import { anchorsOf, distanceTo, floorsOf, pickLevel, readCollision, ROOMS_IN, ROOMS_OUT, toGame } from '../hana_sci/site.ts';
import type { Level } from '../hana_sci/site.ts';
import { site } from './generated/site.ts';
import type { PlazaMaterials } from './materials.ts';

const PARTS = ['lod0', 'lod1', 'lod2', 'interior'] as const;
type PartName = (typeof PARTS)[number];
interface Part { wanted: boolean; /** counts requests, so that a late file is not used */ turn: number; model: Object3D | null; failed: unknown; retryAt: number }
/** Milliseconds before a file that did not load is asked for again. */
const RETRY = 5000;
/** Glass, lamps and lettering throw no shadows. */
const NO_SHADOW = new Set(['clear', 'milk', 'lamp', 'sign', 'signLit', 'books']);
/** Closed panes that stand in for the rooms while those are not loaded. */
const STAND_IN = 'doors';

/** The plaza: its entry in the place registry, its collision, and an update that keeps the right models in the scene. */
export function createPlaza(s: Services, mats: PlazaMaterials) {
  const [cx, cz] = toGame(site, site.centre[0]!, site.centre[2]!), parts = new Map<PartName, Part>(), panes: Object3D[] = [];
  for (const n of PARTS) parts.set(n, { wanted: false, turn: 0, model: null, failed: null, retryAt: 0 });
  let level: Level = 2, /** a model came or went, or the level changed */ changed = true;

  const free = (n: PartName, o: Object3D): void => { o.traverse((c) => { if (c instanceof Mesh) c.geometry.dispose(); }); s.assets.release(site.id + '.' + n); mats.drop(site.id, n); };
  const dress = (n: PartName, o: Object3D): void => {
    o.traverse((c) => {
      if (!(c instanceof Mesh)) return;
      const slot = (c.material as Material).name, near = n === 'lod0' || n === 'lod1'; (c.material as Material).dispose();
      c.material = mats.resolve(slot, site.id, n, c);
      // Rooms carry their light in their map. Only what stands under the sky is worth drawing into the shadow maps.
      c.castShadow = near && !NO_SHADOW.has(slot) && !slot.startsWith('port/'); c.receiveShadow = n !== 'lod2' && slot !== 'lamp';
      if (slot === 'clear') c.renderOrder = 3;
      c.matrixAutoUpdate = false; if (n === 'lod0' && c.name.startsWith(STAND_IN)) panes.push(c);
    });
    o.position.set(site.origin[0]!, site.origin[1]!, site.origin[2]!); o.rotation.y = site.yaw; o.visible = false; o.updateMatrixWorld(true);
  };
  const load = async (n: PartName, p: Part): Promise<void> => {
    p.wanted = true; const turn = ++p.turn;
    try {
      await mats.prepare(site.id, n);
      const o = (await s.assets.load<{ scene: Object3D }>(site.id + '.' + n)).scene;
      // Asked for something else while the file was on its way.
      if (turn !== p.turn) { if (!p.wanted) free(n, o); return; }
      dress(n, o); p.model = o; s.scene.add(o); changed = true;
    } catch (e) { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + RETRY; } throw e; }
  };
  const drop = (n: PartName, p: Part): void => { p.wanted = false; p.turn++; const o = p.model; if (!o) return; if (n === 'lod0') panes.length = 0; s.scene.remove(o); p.model = null; free(n, o); changed = true; };
  const ask = (n: PartName, on: boolean): void => {
    const p = parts.get(n)!; if (p.wanted === on) return;
    if (!on) { drop(n, p); return; }
    if (performance.now() >= p.retryAt) load(n, p).catch((e: unknown) => { p.failed = e; });
  };
  /** Shows the finest model that has arrived, and the rooms only behind the near one. */
  const show = (): void => {
    const shown = ([0, 1, 2] as const).find((l) => l >= level && parts.get(PARTS[l])!.model), rooms = parts.get('interior')!.model, open = rooms !== null && shown === 0;
    for (const l of [0, 1, 2] as const) { const m = parts.get(PARTS[l])!.model; if (m) m.visible = l === shown; }
    if (rooms) rooms.visible = open;
    for (const c of panes) c.visible = !open;
  };
  const place: PlaceDefinition = {
    id: site.id, label: site.label, buildingIds: [], center: { x: cx, y: site.centre[1]!, z: cz }, preloadRadius: 340, activeRadius: 80, anchors: anchorsOf(site), floors: floorsOf(site),
    // The far model is always there. Nearer ones and the rooms follow the camera in update().
    async load(l) { const p = parts.get('lod2')!; if (l === 'exterior' && !p.wanted) await load('lod2', p); },
    unload() {},
  };
  return {
    place,
    /** Once, at the start: the openings in the ground are permanent, so what carries people over them has to be as well. */
    async addCollision(): Promise<void> {
      const c = readCollision(await s.assets.load<ArrayBuffer>(site.id + '.collision'));
      s.physics.addStatic(site.id, { shape: 'trimesh', ...c }, { x: site.origin[0]!, y: site.origin[1]!, z: site.origin[2]! }, site.yaw, 'stone');
    },
    /** Called every frame: allocates nothing while the camera stays within one level. */
    update(x: number, z: number): void {
      const d = distanceTo(site, x, z), next = pickLevel(level, d);
      if (next !== level) { level = next; changed = true; }
      ask('lod2', true); ask('lod1', level < 2); ask('lod0', level === 0);
      if (d < ROOMS_IN) ask('interior', true); else if (d > ROOMS_OUT) ask('interior', false);
      if (changed) { changed = false; show(); }
      for (const [n, p] of parts) if (p.failed) { const e = p.failed; p.failed = null; throw new Error(site.id + '.' + n + ' did not load', { cause: e }); }
    },
    state: () => ({ level, loaded: PARTS.filter((n) => parts.get(n)!.model), shown: PARTS.filter((n) => parts.get(n)!.model?.visible) }),
    dispose(): void { for (const [n, p] of parts) if (p.wanted) drop(n, p); s.physics.removeOwner(site.id); },
  };
}
export type Plaza = ReturnType<typeof createPlaza>;
