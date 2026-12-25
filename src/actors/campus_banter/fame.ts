/**
 * What the player has finished on the campus lately, read from SaveV1.progress with the keys and the checks of the modules that write it.
 * It is told by campus_banter alone and stands beside the deeds of npc_interactions, which come out of the same look at the save.
 */
import type { SavePort } from '../../contracts/save.ts';
import { BEST_STREAK_KEY, countOf, DONE_KEY } from '../../gameplay/anam_delivery_express/catalog.ts';
import { COURSES, recordKey, recordOf, starsOf } from '../../gameplay/campus_running_club/catalog.ts';
import { deedsOf, NO_DEEDS } from '../../gameplay/npc_interactions/dialogue_campus.ts';
import type { CampusDeeds } from '../../gameplay/npc_interactions/dialogue_campus.ts';
import { ALL_TIPPED, TIPPED_KEY, tippedMask } from '../../places/campus_busking/sites.ts';
import { ALL_FED, FED_KEY, fedMask } from '../../places/campus_cat_shelters/sites.ts';
import { ALL_VISITED, VISITED_KEY, visitedMask } from '../../places/campus_club_fair/sites.ts';
import { ALL_READ, READ_KEY, readMask } from '../../places/campus_history_walk/sites.ts';
import type { CampusFames, FameId } from './types.ts';

export const NO_FAMES: CampusFames = new Set<FameId>();
/** Finished deliveries, and deliveries in a row, from which on people know the rider. */
export const DELIVERIES_FROM = 3;
export const STREAK_FROM = 3;
/** Three stars on every course of the running club. */
export const RUN_STARS = COURSES.length * 3;

/** Counts and records are whole numbers from 1 on. Anything else is damaged and counts as nothing. */
const whole = (v: unknown): number | undefined => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 ? v : undefined);

/** Reads anything. A value that no game could have written counts as nothing done. */
export function famesOf(progress: unknown): CampusFames {
  if (typeof progress !== 'object' || progress === null) return NO_FAMES;
  const p = progress as Readonly<Record<string, unknown>>;
  const streak = countOf(whole(p[BEST_STREAK_KEY]));
  let stars = 0;
  for (const course of COURSES) stars += starsOf(course, recordOf(whole(p[recordKey(course.id)])));
  const out = new Set<FameId>();
  if (readMask(p[READ_KEY]) === ALL_READ) out.add('history_all');
  if (tippedMask(p[TIPPED_KEY]) === ALL_TIPPED) out.add('busking_all');
  if (fedMask(p[FED_KEY]) === ALL_FED) out.add('cats_all');
  if (countOf(whole(p[DONE_KEY])) >= DELIVERIES_FROM || streak >= STREAK_FROM) out.add('courier');
  if (streak >= STREAK_FROM) out.add('courier_streak');
  if (visitedMask(p[VISITED_KEY]) === ALL_VISITED) out.add('fair_all');
  if (stars === RUN_STARS) out.add('running_ace');
  return out;
}

export interface Reputation { readonly deeds: CampusDeeds; readonly fames: CampusFames }
export const UNKNOWN: Reputation = { deeds: NO_DEEDS, fames: NO_FAMES };

/** One look at the save for both. A save that is missing, broken or out of reach is one of somebody unknown. */
export function readReputation(save: Pick<SavePort, 'read'>): Reputation {
  try {
    const r = save.read();
    return r.status === 'ok' ? { deeds: deedsOf(r.save.progress), fames: famesOf(r.save.progress) } : UNKNOWN;
  } catch { return UNKNOWN; }
}
