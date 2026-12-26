import type { EntityId } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import type { MoveSet } from '../moves.ts';

export interface InteractionSet {
  readonly rig: MoveSet['rig'];
  readonly clips: Pick<MoveSet['clips'], 'sit' | 'talk' | 'text'>;
}

export type Interaction = 'benchSit' | 'talk' | 'kioskUse' | 'photoPose' | 'inspectPickup' | 'phoneHold' | 'doorPush' | 'waveGreet';
export type Detail = 'pickup' | 'pet' | 'plaque' | 'counter';
export interface SeatTarget {
  readonly at: readonly [number, number];
  readonly yaw: number;
  readonly hasProp: boolean;
  readonly kind: 'bench' | 'steps' | 'terrace';
}

/** Presentation only. A headless game has no listener, and no queued actions to replay on load. */
export interface InteractionSink {
  play(kind: Interaction, x?: number, z?: number, detail?: Detail): void;
  seat(spot: SeatTarget): void;
  talkTo(id: EntityId | null): void;
  camera(open: boolean): void;
  action(id: string, at: readonly [number, number]): void;
}

const listeners = new WeakMap<Services, InteractionSink>();
export const interactionsOf = (s: Services): InteractionSink | undefined => listeners.get(s);
export function attach(s: Services, sink: InteractionSink): () => void {
  listeners.set(s, sink);
  return () => { if (listeners.get(s) === sink) listeners.delete(s); };
}
