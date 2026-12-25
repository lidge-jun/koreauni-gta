/** The module on a flat test street, with the game's own physics, entities and events. Only the picture and the simulation are stand-ins. */
import { BufferGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Vector4 } from 'three/webgpu';
import { createEntityStore } from '../../../src/app/entities.ts';
import { createEventBus } from '../../../src/app/events.ts';
import { EntityKind } from '../../../src/contracts/entity.ts';
import type { EntityId } from '../../../src/contracts/entity.ts';
import type { GameEvents } from '../../../src/contracts/events.ts';
import { FIXED_DT } from '../../../src/contracts/loop.ts';
import type { Services } from '../../../src/contracts/loop.ts';
import type { WorldQuery } from '../../../src/contracts/world.ts';
import { createModule as physics } from '../../../src/physics/module.ts';
import type { Physics } from '../../../src/physics/module.ts';
import { createWorldImpacts } from '../../../src/places/world_impacts/index.ts';
import type { Parts, Thing } from '../../../src/places/world_impacts/index.ts';
import type { PropKind, PropSpot, TreeSpot } from '../../../src/places/world_impacts/kinds.ts';
import { testWorld } from '../../physics/fixture.ts';

export const tree = (x: number, z: number, more: Partial<TreeSpot> = {}): TreeSpot => ({ name: 'treeB', x, y: 0, z, yaw: 0.4, scale: 1, seed: 0.3, ...more });
export const prop = (kind: PropKind, x: number, z: number, more: Partial<PropSpot> = {}): PropSpot => ({ kind, x, y: 0, z, yaw: 0, scale: 1, seed: 0.5, ...more });

/** The object 'city' with one list of trees or lamps as src/city/props/instances.ts keeps it. write() does what the city does after the view has changed. */
export function cityOf(scene: Scene, trees: readonly TreeSpot[], lamps: readonly PropSpot[]) {
  const city = new Group(), lists: { mesh: Mesh; write(): void }[] = [], records = lamps.map((l) => ({ x: l.x, y: l.y + 7.6, z: l.z - 1.9, colour: [1, 0.8, 0.5], intensity: 130, range: 26, kind: 'street' })); city.name = 'city';
  const list = (name: string, items: readonly { x: number; y: number; z: number; yaw: number; scale: number }[], place: InstancedBufferAttribute, look: InstancedBufferAttribute): void => {
    const g = new InstancedBufferGeometry(), base = new BufferGeometry(); base.setAttribute('position', new InstancedBufferAttribute(new Float32Array(9), 3)); g.setAttribute('position', base.getAttribute('position')); g.setAttribute('aPlace', place); g.setAttribute('aLook', look); const material = new MeshStandardMaterial(); material.name = name.split(' ').slice(-2).join(' '); const mesh = new Mesh(g, material); mesh.name = name; city.add(mesh);
    lists.push({ mesh, write() { items.forEach((t, i) => { place.setXYZW(i, t.x, t.y, t.z, t.yaw); look.setXYZW(i, t.scale, 0.8, 0.6, 0.1); }); g.instanceCount = items.length; } });
  }, rows = (n: number): InstancedBufferAttribute => new InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 4), 4);
  if (trees.length) { const a = rows(trees.length), b = rows(trees.length); list('treeB 0 city solid', trees, a, b); list('treeB 0 city foliage', trees, a, b); list('treeB 1 shadow city foliage', trees, rows(trees.length), rows(trees.length)); }
  if (lamps.length) { const a = rows(lamps.length), b = rows(lamps.length); list('lampPost 0 city solid', lamps, a, b); list('lampPost 1 shadow city solid', lamps, rows(lamps.length), rows(lamps.length)); }
  const chunk = new Group(); chunk.name = 'city 0_0'; chunk.userData.lamps = records; city.add(chunk); scene.add(city); const write = (): void => { for (const l of lists) l.write(); }; write();
  return { records, write, size: (name: string, i: number): number => (lists.find((l) => l.mesh.name === name)!.mesh.geometry.getAttribute('aLook').array as Float32Array)[i * 4]! };
}

export interface Street { s: Services; parts: Parts; physics: Physics; city: ReturnType<typeof cityOf>; log: { k: string; e: unknown }[]; env: { night: number; wetness: number; rain: number }; shove: { now: boolean }; ticks: number;
  /** Runs ticks and draws one picture after each. */ run(seconds: number, each?: () => void): void; car(archetype: string, x: number, z: number, speed: number, yaw?: number): EntityId; walk(x: number, z: number, vx: number, vz: number): void; me(): EntityId; thing(kind: PropKind, n?: number): Thing; hits(): GameEvents['vehicle.collided'][]; reset(): void; dispose(): void }
export async function street(o: { trees?: TreeSpot[]; props?: PropSpot[]; hook?: boolean; world?: WorldQuery; /** draws the city, instead of the stand-in lists */ city?: (scene: Scene, trees: TreeSpot[], props: PropSpot[]) => void }): Promise<Street> {
  const errors: unknown[] = [], entities = createEntityStore(), events = createEventBus((_w, e) => { errors.push(e); }), scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 4000), log: Street['log'] = [], env = { night: 1, wetness: 0, rain: 0 }, shove = { now: false }, trees = o.trees ?? [], props = o.props ?? [];
  if (o.hook !== false) scene.userData.cityCleared = { places: Array.from({ length: 32 }, () => new Vector4()), count: { value: 0 } };
  const s = { world: o.world ?? { ...testWorld(), buildingAt: () => null }, entities, events, environment: env, scene, camera, quality: { current: { tier: 'high' } }, hud: { screen: 'playing' }, input: { pressed: (a: string) => a === 'shove' && shove.now }, sim: { startle: () => { log.push({ k: 'startle', e: null }); } } } as unknown as Services;
  o.city?.(scene, trees, props); const city = cityOf(o.city ? new Scene() : scene, trees, props.filter((p) => p.kind === 'lampPost')), body = physics(s), impacts = createWorldImpacts(s, async () => ({ trees, props })); await body.init(); await impacts.init(); for (const k of ['vehicle.collided', 'crowd.startled'] as const) events.on(k, (e) => { log.push({ k, e }); });
  entities.spawn(EntityKind.Player, { archetype: 'player', authority: 'physics', position: { x: 0, y: 0, z: 0 } }); s.physics.createCharacter(entities.playerId, { x: 0, y: 0.05, z: 0 }, 0); camera.position.set(0, 3, 12); camera.lookAt(0, 1, 0); camera.updateMatrixWorld();
  const r: Street = {
    s, parts: impacts.parts!, physics: s.physics as Physics, city, log, env, shove, ticks: 0,
    run(seconds, each) { for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) { const c = { tick: ++r.ticks, dt: FIXED_DT, timeS: r.ticks * FIXED_DT }; entities.beginTick(); each?.(); impacts.tick!.control!(c); body.tick!.physics!(c); events.flush(); impacts.frame!.animate!({ frameDt: FIXED_DT, alpha: 1, tick: r.ticks }); } if (errors.length) throw errors[0]; },
    car(archetype, x, z, speed, yaw = 0) {
      const id = entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype, position: { x, y: 0.05, z }, yaw, velocity: { x: -Math.sin(yaw) * speed, y: 0, z: -Math.cos(yaw) * speed } }); s.physics.createVehicle(id, archetype, { x, y: 0.05, z }, yaw).setInput({ throttle: 0, brake: 0, steer: 0, handbrake: false });
      entities.mutate(entities.playerId, 'physics', (e) => { e.vehicle = id; e.position.x = x; e.position.z = z; }); return id;
    },
    walk(x, z, vx, vz) { const c = s.physics.character(entities.playerId)!; if (Math.hypot(x - entities.get(entities.playerId)!.position.x, z - entities.get(entities.playerId)!.position.z) > 0.01) c.teleport({ x, y: 0.02, z }, 0); c.setInput({ moveX: vx, moveZ: vz, sprint: Math.hypot(vx, vz) > 0.9, jump: false, crouch: false }); },
    me: () => entities.playerId, thing: (kind, n = 0) => impacts.parts!.things.filter((t) => t.kind === kind)[n]!, hits: () => log.filter((l) => l.k === 'vehicle.collided').map((l) => l.e as GameEvents['vehicle.collided']),
    reset() { impacts.reset!(1); }, dispose() { impacts.dispose(); body.dispose(); },
  };
  return r;
}
/** Follows the vehicle with the player, as the game does for whoever sits in it. */
export const ride = (g: Street, id: EntityId) => (): void => { const v = g.s.entities.get(id)!; g.s.entities.mutate(g.me(), 'physics', (e) => { e.position.x = v.position.x; e.position.y = v.position.y; e.position.z = v.position.z; e.velocity = { ...v.velocity }; }); };
