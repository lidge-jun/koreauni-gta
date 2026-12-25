import { Mesh } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { PlaceDefinition } from '../../contracts/place.ts';
import type { BuildingId } from '../../contracts/world.ts';
import type { AnamMaterials, Part } from './materials.ts';
import type { Pavement } from './pavement.ts';
import { anchorsOf, distances, floorsOf, pickLevel, readCollision, ROOMS_IN, ROOMS_OUT, toGame } from './site.ts';
import type { AnamSite, Level } from './site.ts';

const PARTS = ['lod0', 'lod1', 'lod2', 'interior'] as const, LEVELS = [0, 1, 2] as const;
/** Milliseconds before a file that did not load is asked for again. */
const RETRY = 5000;
/** Glass, light and prints throw no shadow. */
const NO_SHADOW = new Set(['clear', 'frosted', 'lamp', 'sign', 'signLit', 'goods', 'goodsLit', 'day', 'tact']);
interface State { wanted: boolean; turn: number; model: Object3D | null; doors: Object3D[]; failed: unknown; retryAt: number }

/** One site: its definition for the place registry, and an update that keeps the right models in the scene. pavement: ground around openings, for the station. */
export function createLandmark(s: Services, mats: AnamMaterials, site: AnamSite, pavement: Pavement | null) {
  const name = 'anam_interiors.' + site.id, [cx, cz] = toGame(site, site.centre[0]!, site.centre[2]!);
  const parts: Record<Part, State> = { lod0: fresh(), lod1: fresh(), lod2: fresh(), interior: fresh() }, lod = (l: Level): State => parts[('lod' + l) as Part];
  let level: Level = 2;
  const free = (part: Part, o: Object3D): void => { o.traverse((c) => { if (c instanceof Mesh) c.geometry.dispose(); }); s.assets.release(name + '.' + part); mats.drop(site.id, part); };
  const fetch = async (part: Part, on: boolean): Promise<void> => {
    const p = parts[part];
    if (p.wanted === on) return;
    p.wanted = on;
    const turn = ++p.turn;
    if (!on) { if (p.model) { s.scene.remove(p.model); free(part, p.model); p.model = null; p.doors = []; } return; }
    await mats.prepare(site.id, part);
    const o = (await s.assets.load<{ scene: Object3D }>(name + '.' + part)).scene;
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) free(part, o); return; }
    const doors: Object3D[] = [];
    o.traverse((c) => {
      if (c.name.startsWith('doors')) doors.push(c);
      if (!(c instanceof Mesh)) return;
      const slot = (c.material as { name: string }).name;
      c.material = mats.resolve(slot, site.id, part, c);
      c.castShadow = part !== 'lod2' && !NO_SHADOW.has(slot); c.receiveShadow = part !== 'lod2' && slot !== 'lamp';
      if (slot === 'clear' || slot === 'frosted') c.renderOrder = 3;
      c.matrixAutoUpdate = false;
    });
    o.position.set(site.origin[0]!, site.origin[1]!, site.origin[2]!); o.rotation.y = site.yaw; o.visible = false; o.updateMatrixWorld(true);
    p.model = o; p.doors = doors;
    s.scene.add(o);
  };
  const want = async (part: Part, on: boolean): Promise<void> => {
    const p = parts[part], turn = p.turn + (p.wanted === on ? 0 : 1);
    try { await fetch(part, on); } catch (e) { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + RETRY; } throw e; }
  };
  const ask = (part: Part, on: boolean): void => {
    const p = parts[part];
    if (p.wanted === on || (on && performance.now() < p.retryAt)) return;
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
      const d = distances(site, x, z), rooms = parts.interior;
      level = pickLevel(level, d.outline);
      ask('lod2', true); ask('lod1', level < 2); ask('lod0', level === 0);
      if (d.rooms < ROOMS_IN) ask('interior', true); else if (d.rooms > ROOMS_OUT) ask('interior', false);
      // Show the finest model that has arrived.
      let shown: Level | null = null;
      for (const l of LEVELS) if (shown === null && l >= level && lod(l).model) shown = l;
      for (const l of LEVELS) { const m = lod(l).model; if (m) m.visible = l === shown; }
      const open = rooms.model !== null && shown === 0;
      if (rooms.model) rooms.model.visible = open;
      // The closed glass fronts give way to the rooms.
      for (const c of parts.lod0.doors) c.visible = !open;
      pavement?.show(shown ?? 2);
      for (const n of PARTS) { const p = parts[n]; if (p.failed) { const e = p.failed; p.failed = null; throw new Error(name + '.' + n + ' did not load', { cause: e }); } }
    },
    state: () => ({ level, loaded: PARTS.filter((n) => parts[n].model), shown: PARTS.filter((n) => parts[n].model?.visible) }),
    dispose(): void { for (const n of PARTS) void want(n, false); s.physics.removeOwner(name); },
  };
}
const fresh = (): State => ({ wanted: false, turn: 0, model: null, doors: [], failed: null, retryAt: 0 });
