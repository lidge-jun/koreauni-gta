import { ARCHETYPES, type ArchetypeKey } from '../contracts/archetypes.ts';
import type { EntityId, EntityState } from '../contracts/entity.ts';
import type { Services } from '../contracts/loop.ts';
import type { RideFeel } from '../contracts/physics.ts';

export type RideKind = 'foot' | 'car' | 'scooter' | 'tiger' | 'skate' | 'chair';
export interface Ride { kind: RideKind; /** The thing under the player, or null on foot. */ id: EntityId | null; /** Name for the player. */ label: string; /** m/s */ speed: number; /** m/s */ top: number; feel: Readonly<RideFeel> | null; /** It has an engine and a radio. */ engine: boolean }
const TWO_WHEELS = new Set(['scooter', 'kickboard']);
/** Pure part of rideOf: what an archetype and a way of moving mean for keys and dials. */
export function kindOfRide(archetype: string | null, profile: string | null, engine: boolean): RideKind {
  if (engine) return TWO_WHEELS.has(archetype ?? '') ? 'scooter' : 'car';
  if (archetype === null) return profile === 'skate' ? 'skate' : 'foot';
  return archetype === 'tiger' || profile === 'tiger' ? 'tiger' : profile === 'skate' ? 'skate' : 'chair';
}
/** What the player is moving with right now. */
export function rideOf(s: Services, me: Readonly<EntityState>): Ride {
  const v = me.vehicle === null ? null : s.entities.get(me.vehicle), car = v ? s.physics.vehicle(v.id) : null, body = car ? null : s.physics.character(v?.id ?? me.id), a = v ? ARCHETYPES[v.archetype as ArchetypeKey] : null, q = (v ?? me).velocity;
  const kind = kindOfRide(v?.archetype ?? null, body?.profile ?? null, car !== null);
  return { kind, id: v?.id ?? null, label: a?.label ?? (kind === 'skate' ? '스케이트' : '도보'), speed: Math.hypot(q.x, q.z), top: a?.maxSpeed ?? (kind === 'skate' ? 11 : 7.2), feel: car?.feel ?? body?.feel ?? null, engine: car !== null };
}
