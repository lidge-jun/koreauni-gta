import { OVERLAYS } from '../../actors/campus_banter/neighbours.ts';
import type { Services } from '../../contracts/loop.ts';
import { blockOf } from '../anam_delivery_express/guards.ts';
import type { Block } from '../anam_delivery_express/guards.ts';
import { anamDeliveryOf } from '../anam_delivery_express/module.ts';
import type { Game } from '../game.ts';

/** Why no statue can be collected right now. */
export type TigerBlock = Block | 'vehicle' | 'delivery' | 'card';

/** Cards, conversations, cameras and panels of the other modules, the bulletin boards among them. */
const CARDS = OVERLAYS + ', .cb-root .cb-card';
const cardOpen = (): boolean =>
  typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector(CARDS) !== null;

/** null while the player is on foot, awake and has nothing else going on. The page is asked last, because that costs most. */
export function tigerBlockOf(s: Services, g: Game | null): TigerBlock | null {
  if ((s.entities.get(s.entities.playerId)?.vehicle ?? null) !== null) return 'vehicle';
  if ((anamDeliveryOf(s)?.delivery.active ?? null) !== null) return 'delivery';
  return blockOf(s, g) ?? (cardOpen() ? 'card' : null);
}
