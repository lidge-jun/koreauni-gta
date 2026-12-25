import type { EntityId } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { campusAnimalsOf } from '../campus_animals/module.ts';
import { BEOJJI_FOLLOW_AFFINITY } from '../street_life/types.ts';
import { streetLifeOf } from '../street_life/module.ts';
import type { YieldReason } from './types.ts';

/**
 * Conversations, cameras, drawers and activities that are open while hud.screen still says 'playing'.
 * The classes belong to photo mode, the photo studio, the phone, the codex, conversations, events, results, activities, jobs and sports.
 */
export const OVERLAYS = [
  '.pa-photo-active', '.ui.shooting', '.pa-drawer.on', '.ccx-panel',
  '.ni-root:not([hidden]) .ni-card:not([hidden])', '.ni-root:not([hidden]) .ni-bub', '.dyn:not([hidden]) .say',
  '.verdict.on', '.relock.on', '.ku-act:not([hidden])', '.cj-root:not([hidden]) .cj-card', '.cs-root:not([hidden])', '.cst-map', '.cv-root', '.cq-root', '.cf-root .cf-card', '.hw-root .hw-card',
  // campus_boards calls its root cb-root, as this module does. Only its card tells them apart.
  '.cb-root .cb-card',
].join(', ');

/** What the state of the game says. It costs next to nothing, so it is asked in every frame. */
export function yieldByGame(s: Services): YieldReason | null {
  const { hud } = s;
  if (hud.screen !== 'playing' || hud.result !== null) return 'screen';
  if (hud.subtitle !== null) return 'subtitle';
  if (hud.warning > 0) return 'pursuit';
  if (hud.objective !== null || hud.timer !== null || hud.gauge !== null) return 'mission';
  // list() makes an array, and most of the time there is nothing to put into it.
  const life = streetLifeOf(s);
  if (life && life.bubbles.count > 0) for (const b of life.bubbles.list()) if (b.tag === 'reaction') return 'reaction';
  return null;
}

/** What the page says. Asked while a bubble is up and before a new one. */
export function yieldByPage(): YieldReason | null {
  return typeof document !== 'undefined' && document.querySelector(OVERLAYS) !== null ? 'overlay' : null;
}

/** A bubble of 버찌, of the daily schedule or of a dog. */
export interface OtherBubble {
  readonly entityId: EntityId | null;
  readonly at: { readonly x: number; readonly y: number; readonly z: number };
  readonly text: string;
}

export function otherBubbles(s: Services): OtherBubble[] {
  const out: OtherBubble[] = [];
  for (const b of streetLifeOf(s)?.bubbles.list() ?? []) {
    const p = s.entities.get(b.entityId)?.position;
    if (p) out.push({ entityId: b.entityId, at: { x: p.x, y: p.y + b.yOffset, z: p.z }, text: b.text });
  }
  for (const b of campusAnimalsOf(s)?.bubbles.list() ?? []) {
    out.push({ entityId: null, at: { x: b.position.x, y: b.position.y + b.yOffset, z: b.position.z }, text: b.text });
  }
  return out;
}

export function catAtHome(s: Services): boolean {
  const cat = streetLifeOf(s)?.beojji;
  return cat !== undefined && cat.entityId !== null && cat.level < BEOJJI_FOLLOW_AFFINITY;
}
