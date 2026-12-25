import { ARCHETYPES } from '../../contracts/archetypes.ts';
import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import type { Services } from '../../contracts/loop.ts';
import { campusCodexOf } from '../campus_codex/module.ts';
import { campusJobsOf } from '../campus_jobs/module.ts';
import { campusQuizOf } from '../campus_quiz/module.ts';
import { campusRunningClubOf } from '../campus_running_club/module.ts';
import { campusShuttleOf } from '../campus_shuttle_travel/module.ts';
import { campusSportsOf } from '../campus_sports/module.ts';
import type { Spot } from '../content.ts';
import { directorOf } from '../dynamic_events/module.ts';
import type { Game } from '../game.ts';
import type { Interactable, Marker } from '../kit.ts';
import { kuManagerOf } from '../ku_activities/module.ts';
import { npcInteractionsOf } from '../npc_interactions/module.ts';
import { worldInteractionsOf } from '../world_interactions/module.ts';
import { FLOOR_M } from './catalog.ts';

/** Why no order can be picked up right now. */
export type Block = 'menu' | 'downed' | 'mission' | 'pursuit' | 'event' | 'busy' | 'held';
export type Offers = { markers: Marker[]; actions: Interactable[] };

/** The photo mode, the drawer of phone_apps, the camera of the phone, a bulletin board, a club booth, a history panel or a panorama: Escape belongs to them. */
const LAYERS = '#ui.pa-photo-active, .pa-photo-active, .pa-drawer.on, .ui.shooting, .cb-card, .cv-card, .cf-card, .hw-card';
export const inPhotoView = (): boolean =>
  typeof document !== 'undefined' && document.querySelector('#ui.pa-photo-active, #ui .ui.shooting') !== null;

/** Somebody talks to the player, or a microphone or a seat holds them. */
function occupied(s: Services): boolean {
  const npc = npcInteractionsOf(s);
  return (npc?.talk.activeSession ?? null) !== null || npc?.indoor.isKaraokeActive === true || worldInteractionsOf(s)?.seats.sitting === true;
}

/** Something else on the page that Escape closes first. */
export const escapeIsTaken = (s: Services): boolean =>
  campusCodexOf(s)?.api.isOpen === true || occupied(s) || (typeof document !== 'undefined' && document.querySelector(LAYERS) !== null);

/** The mission, chase or other activity that shuts out a delivery, or null. It ends a running one as well. */
export function rivalOf(s: Services, g: Game): 'mission' | 'pursuit' | 'event' | null {
  if (g.missions.running !== null || g.missions.result !== null || g.opening.running || g.perks.busy || s.hud.timer !== null) return 'mission';
  const { state } = s.sim.pursuit;
  if (g.warning.level > 0 || state === 'chasing' || state === 'searching') return 'pursuit';
  const event = (directorOf(s)?.current ?? null) !== null || (kuManagerOf(s)?.active ?? null) !== null || (campusJobsOf(s)?.jobs.routine ?? null) !== null
    || (campusSportsOf(s)?.active ?? null) !== null || (campusShuttleOf(s)?.phase ?? null) !== null || (campusQuizOf(s)?.quiz.round ?? null) !== null
    || (campusRunningClubOf(s)?.run ?? null) !== null;
  return event ? 'event' : null;
}

/** null when an order may be picked up. Feet, scooters, cars and even tigers are all fine. */
export function blockOf(s: Services, g: Game | null): Block | null {
  const me = s.entities.get(s.entities.playerId);
  if (!g || !me || s.hud.screen !== 'playing' || campusCodexOf(s)?.api.isOpen === true || inPhotoView()) return 'menu';
  if (me.downedS > 0) return 'downed';
  return rivalOf(s, g) ?? (occupied(s) ? 'busy' : g.body.frozen ? 'held' : null);
}

/** Metres from the player to a place. In a vehicle its body counts, as it does for getting in: nobody parks the middle of a car on a doorstep. */
export function reachTo(s: Services, at: Spot): number {
  const me = s.entities.get(s.entities.playerId);
  if (!me) return Infinity;
  const ride = me.vehicle === null ? null : s.entities.get(me.vehicle), size = ride ? ARCHETYPES[ride.archetype as ArchetypeKey]?.size : undefined;
  if (!ride || !size) return Math.hypot(at[0] - me.position.x, at[1] - me.position.z);
  const dx = at[0] - ride.position.x, dz = at[1] - ride.position.z, sin = Math.sin(ride.yaw), cos = Math.cos(ride.yaw);
  return Math.hypot(Math.max(0, Math.abs(dx * sin + dz * cos) - size[0] / 2), Math.max(0, Math.abs(dx * cos - dz * sin) - size[1] / 2));
}

export function sameFloor(s: Services, at: Spot): boolean {
  const me = s.entities.get(s.entities.playerId), ground = s.world.ground(at[0], at[1]);
  return me !== null && ground !== null && Math.abs(ground.y - me.position.y) <= FLOOR_M;
}

/** Puts a layer around sandbox.offers. Another module may wrap it again, so a layer that ends below others only passes on. */
export function wrapOffers(g: Game, layer: (before: () => Offers) => Offers): () => void {
  const { sandbox } = g, before = sandbox.offers;
  let on = true;
  const mine = (): Offers => (on ? layer(() => before.call(sandbox)) : before.call(sandbox));
  sandbox.offers = mine;
  return () => {
    on = false;
    if (sandbox.offers === mine) sandbox.offers = before;
  };
}

/**
 * In a vehicle E gets out. When it has just handed over an order it must not do that as well, so the key can be held back until the vehicle
 * rules have run. It works for the keyboard, a gamepad and automated play alike.
 */
export class KeyHold {
  /** E is not seen by anyone while this is true. */
  on = false;
  readonly #release: () => void;

  constructor(s: Services) {
    const { input } = s, before = input.pressed;
    let live = true;
    const mine: typeof input.pressed = (a) => (live && this.on && a === 'interact' ? false : before.call(input, a));
    input.pressed = mine;
    this.#release = () => {
      live = false;
      if (input.pressed === mine) input.pressed = before;
    };
  }

  dispose(): void {
    this.on = false;
    this.#release();
  }
}
