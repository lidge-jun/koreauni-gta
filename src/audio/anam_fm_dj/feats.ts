/** What the player has done around Anam, read from SaveV1.progress, so that the host can answer to it. Nothing is written here. */

import { countOf as countDelivered, DONE_KEY } from '../../gameplay/anam_delivery_express/catalog.ts';
import { COMPLETE_KEY as DRIFT_COMPLETE_KEY, DRIFT_ZONES, recordKey as driftKey, recordOf as driftOf, starsOf as driftStarsOf, TOTAL_STARS } from '../../gameplay/anam_drift_zones/catalog.ts';
import { MAX_KMH, MAX_STARS, recordKey, SPEED_TRAPS, starsFor, TRAP_COUNT } from '../../gameplay/anam_speed_traps/catalog.ts';
import { BEST_STREAK_KEY, comboBonus, countOf as countRides, DONE_KEY as TAXI_KEY, TITLE_RIDES } from '../../gameplay/anam_taxi_dispatch/catalog.ts';
import { CODEX_COUNT, CODEX_MILESTONES, CODEX_RANKS, codexKey } from '../../gameplay/campus_codex/catalog.ts';
import { countOf as countFound, FOUND_KEY, maskOf as foundMask, TIGER_TOTAL } from '../../gameplay/campus_hidden_tigers/catalog.ts';
import { countOf as countReturned, FOUND_KEY as LOST_KEY, ITEM_TOTAL, maskOf as returnedMask } from '../../gameplay/campus_lost_and_found/catalog.ts';
import { countSolved, QUESTION_COUNT, readMask as solvedMask, SOLVED_KEY } from '../../gameplay/campus_quiz/catalog.ts';
import { COMPLETE_KEY, COURSES, recordKey as runKey, recordOf, starsOf } from '../../gameplay/campus_running_club/catalog.ts';
import { RIDES_KEY, ridesOf } from '../../gameplay/campus_shuttle_travel/catalog.ts';
import { ANAM_12_LANDMARKS, PHOTO_CHALLENGE_COUNT, photoStampKey } from '../../gameplay/photo_challenge/catalog.ts';
import { BADGE_TOTAL, badgeKey, TIGER_BADGES } from '../../gameplay/tiger_badges/catalog.ts';
import { countTasted, STALL_COUNT, TASTED_KEY, tastedMask } from '../../places/anam_food_stalls/sites.ts';
import { countRead, READ_KEY, readMask } from '../../places/campus_boards/sites.ts';
import { countFed, FED_KEY, fedMask, SHELTER_COUNT } from '../../places/campus_cat_shelters/sites.ts';
import { BOOTH_COUNT, countVisited, VISITED_KEY, visitedMask } from '../../places/campus_club_fair/sites.ts';
import { countSeen, SEEN_KEY, seenMask } from '../../places/campus_viewpoints/sites.ts';

type FirstFeatId =
  | 'snack' | 'snack_all' | 'shuttle' | 'quiz' | 'quiz_all' | 'photo' | 'photo_all'
  | 'speed3' | 'speed_all' | 'badge' | 'badge_all' | 'board' | 'view' | 'codex';
type NewFeatId = 'club' | 'club_all' | 'run3' | 'run_all';
type FeatV4Id = 'feed' | 'feed_all' | 'ride' | 'rider' | 'statue' | 'statue_all' | 'drift' | 'drift_all';
type FeatV5Id = 'back' | 'back_all' | 'taxi' | 'taxi_combo' | 'taxi_master' | 'codex_legend' | 'codex_all';
export type FeatId = FirstFeatId | NewFeatId | FeatV4Id | FeatV5Id;
/** Deliveries that make a rider. */
export const RIDER_DELIVERIES = 5;
/** Taxi rides in a row that bring the whole bonus. */
export const BEST_STREAK = Array.from({ length: TITLE_RIDES }, (_, i) => i + 1).find((n) => comboBonus(n) === comboBonus(TITLE_RIDES))!;
/** The last title of the codex. */
export const CODEX_LEGEND = CODEX_RANKS[CODEX_RANKS.length - 1]!;
/** How often each was done. 0: not yet. */
export type Feats = Readonly<Record<FirstFeatId, number>>;

const PHOTO_KEYS = ANAM_12_LANDMARKS.map((l) => photoStampKey(l.id));
const BADGE_KEYS = TIGER_BADGES.map((b) => badgeKey(b.id));
const CODEX_KEYS = CODEX_MILESTONES.map((m) => codexKey(m.id));

type Saved = Readonly<Record<string, unknown>>;
const savedOf = (progress: unknown): Saved => (typeof progress === 'object' && progress !== null ? progress : {}) as Saved;
const numOf = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const full = (n: number, all: number): number => Number(n >= all);
const marksIn = (saved: Saved, keys: readonly string[]): number => keys.reduce((n, key) => n + (numOf(saved[key]) > 0 ? 1 : 0), 0);

/** Reads anything. A value that no game could have written counts as nothing done. */
export function featsOf(progress: unknown): Feats {
  const saved = savedOf(progress);
  const num = (key: string): number => numOf(saved[key]);
  const marks = (keys: readonly string[]): number => marksIn(saved, keys);

  const snack = countTasted(tastedMask(saved[TASTED_KEY]));
  const quiz = countSolved(solvedMask(saved[SOLVED_KEY]));
  const photo = marks(PHOTO_KEYS);
  const badge = marks(BADGE_KEYS);
  // A record is kept in tenths of a km/h.
  const speed3 = SPEED_TRAPS.filter((t) => starsFor(t, Math.min(MAX_KMH * 10, num(recordKey(t.id)))) === MAX_STARS).length;
  return {
    snack, snack_all: full(snack, STALL_COUNT),
    shuttle: ridesOf(num(RIDES_KEY)),
    quiz, quiz_all: full(quiz, QUESTION_COUNT),
    photo, photo_all: full(photo, PHOTO_CHALLENGE_COUNT),
    speed3, speed_all: full(speed3, TRAP_COUNT),
    badge, badge_all: full(badge, BADGE_TOTAL),
    board: countRead(readMask(saved[READ_KEY])),
    view: countSeen(seenMask(saved[SEEN_KEY])),
    codex: marks(CODEX_KEYS),
  };
}

/** The club fair and the running club. run3: courses with three stars. run_all: the title for all of them. */
export function newFeatsOf(progress: unknown): Readonly<Record<NewFeatId, number>> {
  const saved = savedOf(progress);
  const club = countVisited(visitedMask(saved[VISITED_KEY]));
  return {
    club, club_all: full(club, BOOTH_COUNT),
    run3: COURSES.filter((c) => starsOf(c, recordOf(numOf(saved[runKey(c.id)]))) === 3).length,
    run_all: Number(saved[COMPLETE_KEY] === 1),
  };
}

/**
 * Cat shelters, deliveries, golden statues and drift zones. Each is 0 or 1, because the host talks about the first one and about all of them,
 * and the second bowl is no first bowl.
 */
export function featsV4Of(progress: unknown): Readonly<Record<FeatV4Id, number>> {
  const saved = savedOf(progress);
  const fed = countFed(fedMask(saved[FED_KEY])), delivered = countDelivered(saved[DONE_KEY]), found = countFound(foundMask(saved[FOUND_KEY]));
  const stars = DRIFT_ZONES.reduce((n, q) => n + driftStarsOf(q, driftOf(saved[driftKey(q.id)])), 0);
  return {
    feed: full(fed, 1), feed_all: full(fed, SHELTER_COUNT),
    ride: full(delivered, 1), rider: full(delivered, RIDER_DELIVERIES),
    statue: full(found, 1), statue_all: full(found, TIGER_TOTAL),
    // The title is written down together with the twelfth star, so one without the other is a damaged save.
    drift: full(stars, 1), drift_all: Number(stars === TOTAL_STARS && saved[DRIFT_COMPLETE_KEY] === 1),
  };
}

/** Lost things that are back with their owners, the call taxi, and the end of the codex. Each is 0 or 1, as in featsV4Of(). */
export function featsV5Of(progress: unknown): Readonly<Record<FeatV5Id, number>> {
  const saved = savedOf(progress);
  const back = countReturned(returnedMask(saved[LOST_KEY])), rides = countRides(saved[TAXI_KEY]), pages = marksIn(saved, CODEX_KEYS);
  return {
    back: full(back, 1), back_all: full(back, ITEM_TOTAL),
    // Nobody has more rides in a row than rides, so a longer streak is a damaged save.
    taxi: full(rides, 1), taxi_combo: full(Math.min(rides, countRides(saved[BEST_STREAK_KEY])), BEST_STREAK), taxi_master: full(rides, TITLE_RIDES),
    codex_legend: full(pages, CODEX_LEGEND.at), codex_all: full(pages, CODEX_COUNT),
  };
}

/** Notices what is new since the last look. Looking costs about two hundred reads, so it is done when the host is about to speak. */
export class FeatLog {
  #last: Readonly<Record<FeatId, number>> | null = null;
  #done: ReadonlySet<FeatId> = new Set();
  readonly #fresh = new Set<FeatId>();

  /** Everything done so far. */
  get done(): ReadonlySet<FeatId> { return this.#done; }
  /** Done again or for the first time while the radio was there, and not talked about yet. */
  get fresh(): ReadonlySet<FeatId> { return this.#fresh; }

  /** The first look at a save is only a starting point: old deeds are no news. */
  look(progress: unknown): void {
    const now = { ...featsOf(progress), ...newFeatsOf(progress), ...featsV4Of(progress), ...featsV5Of(progress) };
    const ids = Object.keys(now) as FeatId[];
    if (this.#last) for (const id of ids) if (now[id] > this.#last[id]) this.#fresh.add(id);
    this.#last = now;
    this.#done = new Set(ids.filter((id) => now[id] > 0));
  }

  spoken(id: FeatId): void { this.#fresh.delete(id); }

  /** Another save, or none. */
  reset(): void {
    this.#last = null;
    this.#done = new Set();
    this.#fresh.clear();
  }
}
