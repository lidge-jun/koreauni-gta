import type { EntityId, EntityState, EntityStore, Pose } from '../../src/contracts/entity.ts';
import { EntityKind, kindOf, makeEntityId } from '../../src/contracts/entity.ts';
import type { EventBus, GameEvents } from '../../src/contracts/events.ts';
import { FIXED_DT } from '../../src/contracts/loop.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { Vec3 } from '../../src/contracts/math.ts';
import type { BuildingId, BuildingInfo, GroundHit, Surface, TerrainHole, WorldQuery } from '../../src/contracts/world.ts';
import { SURFACE_PARAMS } from '../../src/world/surface.ts';
import { createModule } from '../../src/physics/module.ts';
import type { Physics } from '../../src/physics/module.ts';

export interface TestWorldOptions {
  /** metres, half size */ size?: number;
  height?: (x: number, z: number) => number; surface?: (x: number, z: number) => Surface;
  buildings?: { x: number; z: number; w: number; d: number; h: number }[]; holes?: TerrainHole[];
}
export function testWorld(o: TestWorldOptions = {}): WorldQuery {
  const step = 4, half = o.size ?? 200, n = Math.round((2 * half) / step) + 1, h = new Float32Array(n * n), height = o.height ?? (() => 0);
  for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) h[iz * n + ix] = height(-half + ix * step, -half + iz * step);
  const terrain = { x0: -half, z0: -half, step, nx: n, nz: n, h };
  const terrainHeight = (x: number, z: number): number => {
    const gx = Math.min(Math.max((x + half) / step, 0), n - 1.0001), gz = Math.min(Math.max((z + half) / step, 0), n - 1.0001);
    const ix = Math.floor(gx), iz = Math.floor(gz), u = gx - ix, v = gz - iz;
    const a = h[iz * n + ix], b = h[iz * n + ix + 1], c = h[(iz + 1) * n + ix], d = h[(iz + 1) * n + ix + 1];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  const buildings = (o.buildings ?? []).map((b, i): BuildingInfo => ({
    id: `b${i}` as BuildingId, name: null, kind: 'yes', source: 'osm', heightSource: 'height', baseY: terrainHeight(b.x, b.z), topGroundY: terrainHeight(b.x, b.z), roofY: terrainHeight(b.x, b.z) + b.h,
    levels: 3, area: b.w * b.d, ring: [[b.x - b.w / 2, b.z - b.d / 2], [b.x + b.w / 2, b.z - b.d / 2], [b.x + b.w / 2, b.z + b.d / 2], [b.x - b.w / 2, b.z + b.d / 2]], holes: [], chunk: '0_0', owner: 'city', poiIds: [],
  }));
  const none = (): never => { throw new Error('not part of the test world'); };
  return {
    bounds: { minX: -half, minZ: -half, maxX: half, maxZ: half }, terrain, buildings, roads: [], pois: [], areas: [], points: [], holes: o.holes ?? [], attribution: [],
    terrainHeight,
    ground: (x, z): GroundHit => ({ y: terrainHeight(x, z), normal: { x: 0, y: 1, z: 0 }, surface: o.surface?.(x, z) ?? 'asphalt', placeId: null }),
    surfaceParams: (s) => SURFACE_PARAMS[s], nearestRoad: none, route: none, building: none, buildingAt: none, buildingsIn: none, findByName: none, registerFloor: none,
  };
}

/** Entity store with the same write checks as the real one. */
export class TestEntities implements EntityStore {
  readonly playerId: EntityId;
  readonly states = new Map<EntityId, EntityState>();
  private next = 4096;
  constructor() { this.playerId = this.spawn(EntityKind.Player, { archetype: 'player', authority: 'physics' }); }
  spawn(kind: EntityKind, init: Partial<Omit<EntityState, 'id' | 'kind'>>): EntityId { const id = makeEntityId(kind, 1, this.next++); this.adopt(id, init); return id; }
  adopt(id: EntityId, init: Partial<Omit<EntityState, 'id' | 'kind'>>): void {
    this.states.set(id, { id, kind: kindOf(id), authority: 'physics', position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0, velocity: { x: 0, y: 0, z: 0 }, health: 100, maxHealth: 100, archetype: 'player', downedS: 0, vehicle: null, tags: new Set(), ...init });
  }
  despawn(id: EntityId): void { this.states.delete(id); }
  get(id: EntityId): EntityState | null { return this.states.get(id) ?? null; }
  mutate(id: EntityId, writer: 'physics' | 'sim' | 'script', fn: (s: EntityState) => void): boolean {
    const s = this.states.get(id);
    if (!s) return false;
    if (s.authority !== writer) throw new Error(`${writer} may not write entity ${id}`);
    fn(s); return true;
  }
  setAuthority(id: EntityId, next: 'physics' | 'sim' | 'script'): void { const s = this.states.get(id); if (s) s.authority = next; }
  query(): number { throw new Error('not part of the test store'); }
  *all(kind: EntityKind): Iterable<EntityState> { for (const s of this.states.values()) if (s.kind === kind) yield s; }
  renderPose(_id: EntityId, _alpha: number, _out: Pose): boolean { throw new Error('not part of the test store'); }
}
export class TestEvents implements EventBus {
  readonly log: { k: keyof GameEvents; e: GameEvents[keyof GameEvents] }[] = [];
  emit<K extends keyof GameEvents>(k: K, e: GameEvents[K]): void { this.log.push({ k, e }); }
  on(): () => void { return () => {}; }
  collisions(): GameEvents['vehicle.collided'][] { return this.log.filter((x) => x.k === 'vehicle.collided').map((x) => x.e as GameEvents['vehicle.collided']); }
}
export interface Rig { physics: Physics; entities: TestEntities; events: TestEvents; module: GameModule; services: Services; world: WorldQuery; ticks: number; step(n?: number, each?: (i: number) => void): void; vehicle(archetype: string, p: Vec3, yaw?: number): EntityId; dispose(): void }
export async function rig(world: WorldQuery = testWorld()): Promise<Rig> {
  const entities = new TestEntities(), events = new TestEvents();
  // Only the ports that physics reads. Anything else is undefined and would fail loudly.
  const services = { world, entities, events, environment: { wetness: 0 } } as unknown as Services;
  const module = createModule(services);
  await module.init();
  const r: Rig = {
    physics: services.physics as Physics, entities, events, module, services, world, ticks: 0,
    step(n = 1, each) { for (let i = 0; i < n; i++) { each?.(i); module.tick?.physics?.({ tick: r.ticks, dt: FIXED_DT, timeS: r.ticks * FIXED_DT }); r.ticks++; } },
    vehicle(archetype, p, yaw = 0) { const id = entities.spawn(EntityKind.Vehicle, { archetype, position: { ...p }, yaw }); services.physics.createVehicle(id, archetype, p, yaw); return id; },
    dispose() { module.dispose(); },
  };
  return r;
}
export const STILL = { moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false };
export const COAST = { throttle: 0, brake: 0, steer: 0, handbrake: false };
export const seeded = (seed: number): (() => number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
