import { BufferAttribute, BufferGeometry, Group, Mesh } from 'three/webgpu';
import type { Material, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Object3D, Texture } from 'three/webgpu';
import type { CityMaterials } from '../../city/materials.ts';
import type { Services } from '../../contracts/loop.ts';
import type { PlaceDefinition } from '../../contracts/place.ts';
import type { BuildingId } from '../../contracts/world.ts';
import type { Spot } from './lamps.ts';
import { anchorsOf, floorsOf, readCollision, toMap, toSite } from './site.ts';
import type { RoomSite } from './site.ts';

/** Metres from the outline: small parts of the front, the finer outside with its room, the plain outside. A version is kept until the camera is SLACK beyond its limit. */
export const DETAIL = 34, NEAR = 58, MIDDLE = 190, SLACK = 10;
/** Milliseconds before a file that did not load is asked for again. */
const RETRY = 5000;
type Slice = readonly [from: number, bytes: number];
interface PartHead { material: string; shadow: boolean; position: Slice; normal: Slice; uv: Slice; tint: Slice; wear: Slice; light: Slice | null; facade: Slice | null; short: boolean; index: Slice }
export type Range = 'near' | 'detail' | 'mid' | 'far';
export interface RoomMaterials { room: MeshBasicNodeMaterial; glazing: MeshBasicNodeMaterial; front: MeshStandardNodeMaterial }

/** The outside of a house, written by shell/build_shells.ts in the city's own format and drawn with the city's own materials. */
export function readShell(raw: ArrayBuffer): { origin: readonly [number, number, number]; groups: Readonly<Record<Range, readonly { material: string; shadow: boolean; stored: boolean; geometry: BufferGeometry }[]>> } {
  const length = new Uint32Array(raw, 0, 1)[0]!, base = 4 + length, head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, length))) as { origin: [number, number, number]; groups: Record<Range, PartHead[]> };
  const make = (p: PartHead): BufferGeometry => {
    const g = new BufferGeometry(), floats = ([at, n]: Slice, k: number): BufferAttribute => new BufferAttribute(new Float32Array(raw, base + at, n / 4), k), bytes = ([at, n]: Slice): BufferAttribute => new BufferAttribute(new Uint8Array(raw, base + at, n), 4, true);
    g.setAttribute('position', floats(p.position, 3)); g.setAttribute('normal', new BufferAttribute(new Int8Array(raw, base + p.normal[0], p.normal[1]), 4, true)); g.setAttribute('uv', floats(p.uv, 2)); g.setAttribute('aTint', bytes(p.tint)); g.setAttribute('aWear', bytes(p.wear)); if (p.light) g.setAttribute('aLight', bytes(p.light)); if (p.facade) g.setAttribute('aFacade', floats(p.facade, 4));
    g.setIndex(new BufferAttribute(p.short ? new Uint16Array(raw, base + p.index[0], p.index[1] / 2) : new Uint32Array(raw, base + p.index[0], p.index[1] / 4), 1)); g.computeBoundingBox(); g.computeBoundingSphere(); return g;
  };
  return { origin: head.origin, groups: Object.fromEntries(Object.entries(head.groups).map(([n, list]) => [n, list.map((p) => ({ material: p.material, shadow: p.shadow, stored: p.light !== null, geometry: make(p) }))])) as never };
}

/** One house that people can walk into: its definition for the place registry, collision from the start, and an update that keeps the right version in the scene. */
export function createHouse(s: Services, city: CityMaterials, mats: RoomMaterials, site: RoomSite) {
  const name = 'anam_front_district.' + site.id, [cx, cz] = toMap(site, site.centre[0]!, site.centre[2]!), floor = site.centre[1]!; let shell: Record<Range, Group> | null = null, signs: Texture | null = null, sign: Material | null = null, gone = false, failed: unknown = null, level: 0 | 1 | 2 = 2, close = false;
  const room = { wanted: false, turn: 0, retryAt: 0, root: null as Object3D | null };
  const loadShell = async (): Promise<void> => {
    const [raw, picture] = await Promise.all([s.assets.load<ArrayBuffer>(name + '.shell'), s.assets.load<Texture>(name + '.signs')]); if (gone) return; signs = picture; signs.flipY = false; signs.anisotropy = 8; signs.needsUpdate = true; s.assets.release(name + '.shell'); const m = sign = city.sign(signs), { origin, groups } = readShell(raw);
    shell = Object.fromEntries((Object.keys(groups) as Range[]).map((n) => { const g = new Group(); g.name = name + '.' + n; g.position.set(...origin); for (const p of groups[n]) { const o = new Mesh(p.geometry, p.material === 'sign' ? m : city.get(p.material, p.stored)); o.name = p.material; o.matrixAutoUpdate = false; o.receiveShadow = p.material !== 'glassClear'; o.castShadow = n !== 'far' && n !== 'detail' && p.material !== 'glassClear' && p.material !== 'sign'; if (p.material === 'glassClear') o.renderOrder = 2; g.add(o); } g.visible = false; g.updateMatrixWorld(true); g.matrixAutoUpdate = false; s.scene.add(g); return [n, g]; })) as unknown as Record<Range, Group>;
  };
  const drop = (): void => { if (!room.root) return; s.scene.remove(room.root); room.root.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); }); room.root = null; s.assets.release(name + '.room'); };
  const want = async (on: boolean): Promise<void> => {
    if (room.wanted === on || (on && performance.now() < room.retryAt)) return; room.wanted = on; const turn = ++room.turn; if (!on) { drop(); return; }
    let scene: Object3D; try { ({ scene } = await s.assets.load<{ scene: Object3D }>(name + '.room')); } catch (e) { if (turn === room.turn) { room.wanted = false; room.retryAt = performance.now() + RETRY; } throw e; }
    if (turn !== room.turn) { if (!room.wanted) s.assets.release(name + '.room'); return; }
    scene.traverse((o) => { if (!(o instanceof Mesh)) return; const kind = o.name.startsWith('glass') ? 'glass' : o.name.startsWith('front') ? 'front' : 'room'; o.matrixAutoUpdate = false; o.material = kind === 'glass' ? mats.glazing : kind === 'front' ? mats.front : mats.room; if (kind === 'glass') o.renderOrder = 4; o.castShadow = o.receiveShadow = kind === 'front'; if (kind === 'front') o.geometry.setAttribute('aShift', new BufferAttribute(new Float32Array(o.geometry.getAttribute('position').count * 2), 2)); });
    scene.position.set(site.origin[0]!, floor, site.origin[2]!); scene.rotation.y = site.yaw; scene.visible = false; scene.updateMatrixWorld(true); room.root = scene; s.scene.add(scene);
  };
  const place: PlaceDefinition = { id: site.id, label: site.label, buildingIds: site.buildingIds as readonly BuildingId[], center: { x: cx, y: floor, z: cz }, preloadRadius: 320, activeRadius: 40, anchors: anchorsOf(site), floors: floorsOf(site), async load() {}, unload() {} };
  return {
    site, place,
    /** Lamps for people in the room. They burn by day as well. */
    spots: site.lamps.map((l): Spot => { const [x, z] = toMap(site, l.at[0], l.at[2]); return { x, y: l.at[1], z, colour: l.colour, power: l.power, reach: l.reach, always: true }; }),
    async addCollision(): Promise<void> { s.physics.addStatic(name, { shape: 'trimesh', ...readCollision(await s.assets.load<ArrayBuffer>(name + '.collision')) }, { x: site.origin[0]!, y: 0, z: site.origin[2]! }, site.yaw, 'stone'); s.assets.release(name + '.collision'); },
    /** The city has no house here any more, so the plain outside is there before the game starts. */
    loadShell,
    update(x: number, z: number): void {
      if (failed !== null) { const e = failed; failed = null; throw new Error(name + '.room did not load', { cause: e }); }
      const [u, w] = toSite(site, x, z), [x0, x1, z0, z1] = site.footprint as [number, number, number, number], d = Math.hypot(Math.max(x0 - u, 0, u - x1), Math.max(z0 - w, 0, w - z1)); level = d < NEAR + (level === 0 ? SLACK : 0) ? 0 : d < MIDDLE + (level < 2 ? SLACK : 0) ? 1 : 2; close = d < DETAIL + (close ? SLACK / 2 : 0);
      want(level === 0).catch((e: unknown) => { failed = e; });
      // The front has a hole for the door, so it is shown together with the room behind it.
      const open = level === 0 && room.root !== null; if (room.root) room.root.visible = open; if (!shell) return; shell.near.visible = open; shell.detail.visible = open && close; shell.mid.visible = !open && level < 2; shell.far.visible = !open && level === 2;
    },
    state: () => ({ level, close, room: room.root !== null, shown: shell ? (Object.keys(shell) as Range[]).filter((n) => shell![n].visible) : [] }),
    dispose(): void { gone = true; void want(false); if (shell) for (const g of Object.values(shell)) { s.scene.remove(g); for (const o of g.children) (o as Mesh).geometry.dispose(); } shell = null; sign?.dispose(); if (signs) { signs.dispose(); s.assets.release(name + '.signs'); } s.physics.removeOwner(name); },
  };
}
export type House = ReturnType<typeof createHouse>;
