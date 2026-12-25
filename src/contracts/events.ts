import type { EntityId } from './entity.ts';
import type { Vec3 } from './math.ts';

export interface GameEvents {
  'entity.damaged': { target: EntityId; source: EntityId | null; amount: number; cause: 'melee' | 'vehicle' | 'fall' | 'boss' };
  'entity.downed': { id: EntityId; by: EntityId | null };
  'vehicle.entered': { vehicle: EntityId; actor: EntityId };
  'vehicle.exited': { vehicle: EntityId; actor: EntityId };
  /** impulse: kg m/s */
  'vehicle.collided': { vehicle: EntityId; other: EntityId | null; impulse: number; at: Vec3 };
  'vehicle.honked': { vehicle: EntityId; at: Vec3 };
  'crime.reported': { kind: 'theft' | 'assault' | 'traffic' | 'trespass' | 'property' | 'noise'; at: Vec3; points: number };
  'warning.changed': { from: number; to: number };
  'pursuit.changed': { state: 'none' | 'suspicious' | 'chasing' | 'searching'; pursuers: number };
  'player.caught': { by: EntityId };
  'mission.changed': { id: string; state: 'offered' | 'active' | 'completed' | 'failed'; step: number };
  'place.entered': { placeId: string };
  'place.left': { placeId: string };
  'player.respawned': { anchor: string; fee: number };
  'money.changed': { delta: number; balance: number; reason: string };
  'credits.changed': { delta: number; total: number; reason: string };
  'crowd.startled': { at: Vec3; radius: number };
  'footstep': { id: EntityId; surface: string; /** m/s */ speed: number };
}
/** Events raised during a tick are delivered once after 'resolve'. Events raised by handlers wait for the next tick. */
export interface EventBus {
  emit<K extends keyof GameEvents>(k: K, e: GameEvents[K]): void;
  on<K extends keyof GameEvents>(k: K, f: (e: Readonly<GameEvents[K]>) => void): () => void;
}
