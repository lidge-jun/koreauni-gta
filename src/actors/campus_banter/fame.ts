/**
 * What the player has finished on the campus lately, read from SaveV1.progress with the keys and the checks of the modules that write it.
 * It is told by campus_banter alone and stands beside the deeds of npc_interactions, which come out of the same look at the save.
 */
import type { SavePort } from '../../contracts/save.ts';
import { BEST_STREAK_KEY, countOf, DONE_KEY } from '../../gameplay/anam_delivery_express/catalog.ts';
import {
  DRIFT_ZONES, recordKey as driftKey, recordOf as driftRecordOf, starsOf as driftStarsOf, TOTAL_STARS as DRIFT_STARS,
} from '../../gameplay/anam_drift_zones/catalog.ts';
import { BEST_STREAK_KEY as TAXI_STREAK_KEY, DONE_KEY as TAXI_DONE_KEY, TITLE_RIDES } from '../../gameplay/anam_taxi_dispatch/catalog.ts';
import { CODEX_COUNT, CODEX_MILESTONES, CODEX_RANK_KEY, CODEX_RANKS, codexKey } from '../../gameplay/campus_codex/catalog.ts';
import { ALL_FOUND, FOUND_KEY, maskOf as tigerMask } from '../../gameplay/campus_hidden_tigers/catalog.ts';
import { ALL_FOUND as ALL_RETURNED, FOUND_KEY as RETURNED_KEY, maskOf as returnedMask } from '../../gameplay/campus_lost_and_found/catalog.ts';
import { ALL_SOLVED, readMask as solvedMask, SOLVED_KEY } from '../../gameplay/campus_quiz/catalog.ts';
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
/** Rides of the taxi in a row from which on people know the driver: as many as the codex asks for. */
export const TAXI_STREAK_FROM = ((): number => {
  const rule = CODEX_MILESTONES.find((m) => m.id === 'taxi_streak')?.rule;
  if (rule?.kind !== 'count') throw new Error('campus_banter: the codex has no taxi_streak');
  return rule.target;
})();
/** Milestones of the codex from which on people notice how full it is. */
export const CODEX_HALF = Math.ceil(CODEX_COUNT / 2);
const CODEX_KEYS: readonly string[] = CODEX_MILESTONES.map((m) => codexKey(m.id));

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
  // Whoever has everything is no beginner any more, so of each pair only one is told.
  const tigers = tigerMask(p[FOUND_KEY]);
  if (tigers !== 0) out.add(tigers === ALL_FOUND ? 'tiger_all' : 'tiger_found');
  let drift = 0;
  for (const zone of DRIFT_ZONES) drift += driftStarsOf(zone, driftRecordOf(whole(p[driftKey(zone.id)])));
  if (drift > 0) out.add(drift === DRIFT_STARS ? 'drift_king' : 'drift_first');
  if (solvedMask(p[SOLVED_KEY]) === ALL_SOLVED) out.add('quiz_full');
  if (whole(p[CODEX_RANK_KEY]) === CODEX_RANKS.length - 1) out.add('codex_top');
  const returned = returnedMask(p[RETURNED_KEY]);
  if (returned !== 0) out.add(returned === ALL_RETURNED ? 'lost_all' : 'lost_first');
  const rides = whole(p[TAXI_DONE_KEY]) ?? 0;
  if (rides > 0) out.add(rides >= TITLE_RIDES ? 'taxi_master' : 'taxi_first');
  if ((whole(p[TAXI_STREAK_KEY]) ?? 0) >= TAXI_STREAK_FROM) out.add('taxi_streak');
  let marks = 0;
  for (const key of CODEX_KEYS) if (whole(p[key]) !== undefined) marks++;
  if (marks >= CODEX_HALF) out.add(marks === CODEX_KEYS.length ? 'codex_full' : 'codex_half');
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
