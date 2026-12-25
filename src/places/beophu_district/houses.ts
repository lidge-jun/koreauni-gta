/** The two houses people can walk into: their place in the registry, their collision, the models for near and far, and the door that slides open. */
import { Group, Mesh } from 'three/webgpu';
import type { BufferGeometry, Object3D } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { AnchorKind, PlaceDefinition } from '../../contracts/place.ts';
import type { BuildingId, Surface } from '../../contracts/world.ts';
import { HOUSES as WRITTEN } from './generated/houses.ts';
import { geometryOf } from './kit.ts';
import type { Joined } from './kit.ts';
import type { Spot } from './lamps.ts';
import type { Materials } from './materials.ts';

/** Written by build.ts. Everything in game coordinates. */
export interface House {
  key: string; id: string; label: string; building: string; origin: readonly [number, number, number] | readonly number[]; ring: readonly (readonly number[])[];
  floors: readonly { id: string; y: number; surface: string; ring: readonly (readonly number[])[]; ceilingY: number }[]; anchors: readonly { id: string; kind: string; position: readonly number[]; yaw: number }[]; lamps: readonly (readonly number[])[];
  /** middle of the opening of a sliding door */ door: { at: readonly number[]; y: number; yaw: number } | null;
}
export const HOUSES = WRITTEN;
type Part = 'shell' | 'rooms' | 'far';
/** Metres from the outline within which the near models are loaded and kept, and within which the smallest parts are drawn. */
export const NEAR = 85, SLACK = 15, FINE = 34;
const RETRY = 5000, NO_SHADOW = new Set(['glassClear', 'sign', 'prints', 'room', 'pane', 'mirror']);
/** Metres a leaf moves aside, and how near somebody has to come. */
const OPEN = 0.94, REACH = 2.6;

export function readCollision(b: ArrayBuffer): { vertices: Float32Array; indices: Uint32Array } { const [nv, nf] = new Uint32Array(b, 0, 2) as unknown as [number, number]; if (b.byteLength !== 8 + nv * 12 + nf * 12) throw new Error('collision file has the wrong length'); return { vertices: new Float32Array(b, 8, nv * 3), indices: new Uint32Array(b, 8 + nv * 12, nf * 3) }; }
/** Metres on the ground from the outline of a house, 0 inside. */
export function distanceTo(h: House, x: number, z: number): number { let d = Infinity, c = false; for (let i = 0, j = h.ring.length - 1; i < h.ring.length; j = i++) { const [ax, az] = h.ring[j] as [number, number], [bx, bz] = h.ring[i] as [number, number], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(x - ax - t * dx, z - az - t * dz)); if (bz > z !== az > z && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) c = !c; } return c ? 0 : d; }
/** Corners of a file in the way the city's materials read them. */
function rebuilt(g: BufferGeometry, slot: string): BufferGeometry {
  const n = g.getAttribute('position').count, j: Joined = { slot, position: new Float32Array(n * 3), normal: new Int8Array(n * 4), uv: new Float32Array(n * 2), tint: new Uint8Array(n * 4), wear: new Uint8Array(n * 4), index: Uint32Array.from(g.index!.array) }, p = g.getAttribute('position'), m = g.getAttribute('normal'), u = g.getAttribute('uv'), c = g.getAttribute('color'), w = g.getAttribute('_wear'), s = g.getAttribute('_surface');
  for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { j.position[i * 3 + k] = p.getComponent(i, k); j.normal[i * 4 + k] = Math.round(m.getComponent(i, k) * 127); } j.normal[i * 4 + 3] = s.getX(i); for (let k = 0; k < 2; k++) j.uv[i * 2 + k] = u.getComponent(i, k); for (let k = 0; k < 4; k++) { j.tint[i * 4 + k] = Math.round(c.getComponent(i, k) * 255); j.wear[i * 4 + k] = Math.round(w.getComponent(i, k) * 255); } }
  const out = geometryOf(j), light = g.getAttribute('uv1'); if (light) out.setAttribute('uv1', light); return out;
}

export function createHouse(s: Services, mats: Materials, h: House) {
  const name = 'beophu_district.' + h.key, [ox, oy, oz] = h.origin as readonly [number, number, number], parts = new Map((['shell', 'rooms', 'far'] as const).map((p) => [p, { wanted: false, turn: 0, model: null as Group | null, failed: null as unknown, retryAt: 0 }])); let near = false, slide = 0, leaves: Object3D[] = [];
  const free = (part: Part, g: Group | null): void => { if (g) { s.scene.remove(g); g.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); }); } s.assets.release(name + '_' + part); if (part === 'rooms') { leaves = []; mats.dropLight(h.key + '_light'); } };
  const fetch = async (part: Part, on: boolean): Promise<void> => {
    const p = parts.get(part)!; if (p.wanted === on) return; p.wanted = on; const turn = ++p.turn; if (!on) { if (p.model) { free(part, p.model); p.model = null; } return; }
    const [file, light] = await Promise.all([s.assets.load<{ scene: Object3D }>(name + '_' + part), part === 'rooms' ? mats.light(h.key + '_light') : null]);
    // Asked for something else while the file was on its way.
    if (turn !== p.turn) { if (!p.wanted) free(part, null); return; }
    const g = new Group(); g.name = name + ' ' + part; g.position.set(ox, oy, oz); file.scene.updateMatrixWorld(true);
    for (const node of file.scene.children) {
      const moving = node.name.startsWith('leaf_'), inner = new Group(); inner.name = node.name;
      node.traverse((o) => { if (!(o instanceof Mesh)) return; const slot = (o.material as { name: string }).name, m = new Mesh(rebuilt(o.geometry as BufferGeometry, slot), part === 'rooms' && !moving ? mats.room(slot) : mats.street(slot)); m.name = name + ' ' + node.name + ' ' + slot; if (light) m.userData.light = light; m.castShadow = part === 'shell' && node.name === 'base' && !NO_SHADOW.has(slot); m.receiveShadow = part !== 'far' && slot !== 'glassClear'; if (slot === 'glassClear') m.renderOrder = 3; inner.add(m); });
      if (moving && h.door) { inner.position.set(h.door.at[0]! - ox, h.door.y - oy, h.door.at[1]! - oz); inner.rotation.y = h.door.yaw; leaves.push(inner); } g.add(inner);
    }
    g.visible = false; g.updateMatrixWorld(true); p.model = g; s.scene.add(g);
  };
  const ask = (part: Part, on: boolean): void => { const p = parts.get(part)!, turn = p.turn + (p.wanted === on ? 0 : 1); if (on && !p.wanted && performance.now() < p.retryAt) return; fetch(part, on).catch((e: unknown) => { if (turn === p.turn) { p.wanted = false; p.retryAt = performance.now() + RETRY; } p.failed = e; }); };
  const mid = [h.ring.reduce((n, p) => n + p[0]!, 0) / h.ring.length, h.ring.reduce((n, p) => n + p[1]!, 0) / h.ring.length] as const;
  const place: PlaceDefinition = { id: h.id, label: h.label, buildingIds: [h.building as BuildingId], center: { x: mid[0], y: oy, z: mid[1] }, preloadRadius: 320, activeRadius: 40, anchors: h.anchors.map((a) => ({ id: h.id + '.' + a.id, kind: a.kind as AnchorKind, position: { x: a.position[0]!, y: a.position[1]!, z: a.position[2]! }, yaw: a.yaw })), floors: h.floors.map((f) => ({ id: h.id + '.' + f.id, y: f.y, surface: f.surface as Surface, ceilingY: f.ceilingY, ring: f.ring as readonly (readonly [number, number])[] })), async load(l) { if (l === 'exterior') ask('far', true); }, unload() {} };
  return {
    place, house: h,
    /** Light for people in the rooms; the rooms themselves wear their baked map. */
    spots: h.lamps.map(([x, y, z]): Spot => ({ x: x!, y: y!, z: z!, colour: 0xffdfb4, power: 5, reach: 7, always: true })),
    async addCollision(): Promise<void> { s.physics.addStatic(name, { shape: 'trimesh', ...readCollision(await s.assets.load<ArrayBuffer>(name + '_collision')) }, { x: ox, y: oy, z: oz }, 0, 'stone'); },
    update(x: number, z: number): void {
      const d = distanceTo(h, x, z); near = d < (near ? NEAR + SLACK : NEAR); ask('far', true); ask('shell', near); ask('rooms', near);
      const shell = parts.get('shell')!.model, rooms = parts.get('rooms')!.model, far = parts.get('far')!.model, full = near && shell !== null && rooms !== null;
      // The plain house stands there until both halves of the full one have come.
      if (shell) { shell.visible = full; const fine = shell.children.find((c) => c.name === 'detail'); if (fine) fine.visible = d < FINE; } if (rooms) rooms.visible = full; if (far) far.visible = !full;
      for (const [n, p] of parts) if (p.failed !== null) { const e = p.failed; p.failed = null; throw new Error(name + '_' + n + ' did not load', { cause: e }); }
    },
    /** Leaves of the door follow whoever stands before them. */
    animate(people: readonly { x: number; z: number }[], dt: number): void { if (!h.door || !leaves.length) return; const [x, z] = h.door.at as [number, number], want = people.some((p) => Math.hypot(p.x - x, p.z - z) < REACH) ? 1 : 0; if (slide === want) return; slide += Math.sign(want - slide) * Math.min(Math.abs(want - slide), dt * 1.6); const e = slide * slide * (3 - 2 * slide) * OPEN, c = Math.cos(h.door.yaw), n = Math.sin(h.door.yaw); for (const l of leaves) { const k = l.name === 'leaf_left' ? -e : e; l.position.set(x - ox + c * k, h.door.y - oy, z - oz - n * k); l.updateMatrixWorld(true); } },
    state: () => ({ near, slide, loaded: [...parts].filter(([, p]) => p.model).map(([n]) => n), shown: [...parts].filter(([, p]) => p.model?.visible).map(([n]) => n) }),
    dispose(): void { for (const p of parts.keys()) void fetch(p, false).catch(() => {}); s.physics.removeOwner(name); },
  };
}
export type LiveHouse = ReturnType<typeof createHouse>;
