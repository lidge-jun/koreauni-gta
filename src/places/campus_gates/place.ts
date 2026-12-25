import { Mesh } from 'three/webgpu';
import type { Group, Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { PlaceDefinition } from '../../contracts/place.ts';
import { distanceTo, pickLevel, readCollision, toGame } from '../campus/landmark.ts';
import type { Level } from '../campus/landmark.ts';
import type { GateMaterials } from './materials.ts';
import { anchorsOf, floorsOf, placeId } from './site.ts';
import type { GateSite } from './site.ts';
import { createStrips } from './strips.ts';

type Part = 'lod0' | 'lod1' | 'lod2' | 'interior';
const PARTS: readonly Part[] = ['lod0', 'lod1', 'lod2', 'interior'];
/** Metres from the outline within which the rooms are loaded and kept. */
const ROOMS_IN = 45, ROOMS_OUT = 70;
/** Milliseconds before a file that did not load is asked for again. */
const RETRY = 5000;
/** Panes that look into the rooms while those are loaded, and like dark glass before. */
const OPEN = '@open';
const SEE_THROUGH = new Set(['clear', 'bars', 'decal', 'rail']);

/** One gate, wall or house: its entry in the place registry, its collision, and an update that keeps the right models in the scene. */
export function createPlace(s: Services, mats: GateMaterials, site: GateSite) {
  const name = 'campus_gates.' + site.id, [x, y, z] = site.origin as [number, number, number], [x0, x1, z0, z1] = site.footprint as [number, number, number, number];
  const parts = new Map(PARTS.map((p) => [p, { wanted: false, turn: 0, model: null as Object3D | null, failed: null as unknown, retryAt: 0 }])); let level: Level = 2, strips: Group | null = null;
  const free = (part: Part, o: Object3D): void => { o.traverse((c) => { if (c instanceof Mesh) c.geometry.dispose(); }); s.assets.release(name + '.' + part); if (part === 'interior') mats.dropRooms(); };
  const fetch = async (part: Part, on: boolean): Promise<void> => {
    const p = parts.get(part)!; if (p.wanted === on) return; p.wanted = on; const turn = ++p.turn;
    if (!on) { if (p.model) { s.scene.remove(p.model); free(part, p.model); p.model = null; } return; }
    const [o] = await Promise.all([s.assets.load<{ scene: Object3D }>(name + '.' + part).then((g) => g.scene), part === 'interior' ? mats.prepareRooms(name, site.rooms!.range) : null]);
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) free(part, o); return; }
    o.traverse((c) => {
      if (!(c instanceof Mesh)) return; const slot = (c.material as { name: string }).name, plain = slot.split('@')[0]!; c.name = slot;
      c.material = part === 'interior' ? mats.room(plain) : part === 'lod2' ? mats.far(plain) : mats.outside(slot.endsWith(OPEN) ? 'curtain' : plain);
      const solid = !SEE_THROUGH.has(plain); c.castShadow = solid && part !== 'interior' && part !== 'lod2'; c.receiveShadow = solid && part !== 'interior'; if (!solid) c.renderOrder = plain === 'decal' ? 2 : 3; c.matrixAutoUpdate = false;
    });
    o.position.set(x, y, z); o.rotation.y = site.yaw; o.visible = false; o.updateMatrixWorld(true); p.model = o; s.scene.add(o);
  };
  const want = async (part: Part, on: boolean): Promise<void> => { const p = parts.get(part)!, turn = p.turn + (p.wanted === on ? 0 : 1); try { await fetch(part, on); } catch (e) { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + RETRY; } throw e; } };
  const ask = (part: Part, on: boolean): void => { const p = parts.get(part)!; if (on && !p.wanted && performance.now() < p.retryAt) return; want(part, on).catch((e: unknown) => { p.failed = e; }); };
  const [cx, cz] = toGame({ origin: site.origin, yaw: site.yaw } as never, (x0 + x1) / 2, (z0 + z1) / 2);
  const place: PlaceDefinition = {
    // A gate is where its piers stand, a house where its middle is.
    id: placeId(site), label: site.label, buildingIds: site.buildings as unknown as PlaceDefinition['buildingIds'], center: site.rooms ? { x: cx, y, z: cz } : { x, y, z }, preloadRadius: 320, activeRadius: 60, anchors: anchorsOf(site), floors: floorsOf(site),
    // The far model is always there. Nearer ones and the rooms follow the camera in update().
    async load(l) { if (l === 'exterior') await want('lod2', true); },
    unload() {},
  };
  return {
    place, site,
    async addCollision(): Promise<void> { const c = readCollision(await s.assets.load<ArrayBuffer>(name + '.collision')); s.physics.addStatic(name, { shape: 'trimesh', ...c }, { x, y, z }, site.yaw, 'stone'); strips = createStrips(s.world, site, mats); if (strips) s.scene.add(strips); },
    update(px: number, pz: number): void {
      const d = distanceTo(site as never, px, pz); level = pickLevel(level, d); ask('lod2', true); ask('lod1', level < 2); ask('lod0', level === 0); if (site.rooms) { if (d < ROOMS_IN) ask('interior', true); else if (d > ROOMS_OUT) ask('interior', false); }
      // Show the finest model that has arrived.
      const shown = ([0, 1, 2] as const).find((l) => l >= level && parts.get(('lod' + l) as Part)!.model), rooms = parts.get('interior')!.model, open = rooms !== null && shown !== undefined && shown < 2;
      for (const l of [0, 1, 2] as const) { const m = parts.get(('lod' + l) as Part)!.model; if (!m) continue; m.visible = l === shown; if (site.rooms && l < 2) for (const c of m.children) if (c instanceof Mesh && c.name.endsWith(OPEN)) { c.material = mats.outside(open ? 'clear' : 'curtain'); c.renderOrder = open ? 3 : 0; } }
      if (rooms) rooms.visible = open; if (strips) strips.visible = level < 2;
      for (const [n, p] of parts) if (p.failed) { const e = p.failed; p.failed = null; throw new Error(name + '.' + n + ' did not load', { cause: e }); }
    },
    /** True for a game position inside the rooms. */
    inside: (px: number, py: number, pz: number): boolean => site.rooms !== null && py > y - 0.5 && py < y + 11 && floorsOf(site).some((f) => f.surface === 'indoor' && insideRing(px, pz, f.ring)),
    state: () => ({ level, loaded: [...parts].filter(([, p]) => p.model).map(([n]) => n), shown: [...parts].filter(([, p]) => p.model?.visible).map(([n]) => n) }),
    dispose(): void { for (const p of parts.keys()) void want(p, false).catch(() => {}); if (strips) { s.scene.remove(strips); for (const m of strips.children) if (m instanceof Mesh) m.geometry.dispose(); } s.physics.removeOwner(name); },
  };
}
const insideRing = (x: number, z: number, r: FloorRing): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, az] = r[i]!, [bx, bz] = r[j]!; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c; } return c; };
type FloorRing = readonly (readonly [number, number])[];
