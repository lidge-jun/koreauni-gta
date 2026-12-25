/** What the player has done around Anam, read from SaveV1.progress, so that the host can answer to it. Nothing is written here. */

import { MAX_KMH, MAX_STARS, recordKey, SPEED_TRAPS, starsFor, TRAP_COUNT } from '../../gameplay/anam_speed_traps/catalog.ts';
import { CODEX_MILESTONES, codexKey } from '../../gameplay/campus_codex/catalog.ts';
import { countSolved, QUESTION_COUNT, readMask as solvedMask, SOLVED_KEY } from '../../gameplay/campus_quiz/catalog.ts';
import { COMPLETE_KEY, COURSES, recordKey as runKey, recordOf, starsOf } from '../../gameplay/campus_running_club/catalog.ts';
import { RIDES_KEY, ridesOf } from '../../gameplay/campus_shuttle_travel/catalog.ts';
import { ANAM_12_LANDMARKS, PHOTO_CHALLENGE_COUNT, photoStampKey } from '../../gameplay/photo_challenge/catalog.ts';
import { BADGE_TOTAL, badgeKey, TIGER_BADGES } from '../../gameplay/tiger_badges/catalog.ts';
import { countTasted, STALL_COUNT, TASTED_KEY, tastedMask } from '../../places/anam_food_stalls/sites.ts';
import { countRead, READ_KEY, readMask } from '../../places/campus_boards/sites.ts';
import { BOOTH_COUNT, countVisited, VISITED_KEY, visitedMask } from '../../places/campus_club_fair/sites.ts';
import { countSeen, SEEN_KEY, seenMask } from '../../places/campus_viewpoints/sites.ts';

type FirstFeatId =
  | 'snack' | 'snack_all' | 'shuttle' | 'quiz' | 'quiz_all' | 'photo' | 'photo_all'
  | 'speed3' | 'speed_all' | 'badge' | 'badge_all' | 'board' | 'view' | 'codex';
type NewFeatId = 'club' | 'club_all' | 'run3' | 'run_all';
export type FeatId = FirstFeatId | NewFeatId;
/** How often each was done. 0: not yet. */
export type Feats = Readonly<Record<FirstFeatId, number>>;

const PHOTO_KEYS = ANAM_12_LANDMARKS.map((l) => photoStampKey(l.id));
const BADGE_KEYS = TIGER_BADGES.map((b) => badgeKey(b.id));
const CODEX_KEYS = CODEX_MILESTONES.map((m) => codexKey(m.id));

type Saved = Readonly<Record<string, unknown>>;
const savedOf = (progress: unknown): Saved => (typeof progress === 'object' && progress !== null ? progress : {}) as Saved;
const numOf = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const full = (n: number, all: number): number => Number(n >= all);

/** Reads anything. A value that no game could have written counts as nothing done. */
export function featsOf(progress: unknown): Feats {
  const saved = savedOf(progress);
  const num = (key: string): number => numOf(saved[key]);
  const marks = (keys: readonly string[]): number => keys.reduce((n, key) => n + (num(key) > 0 ? 1 : 0), 0);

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

/** Notices what is new since the last look. Looking costs about a hundred reads, so it is done when the host is about to speak. */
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
    const now = { ...featsOf(progress), ...newFeatsOf(progress) };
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
