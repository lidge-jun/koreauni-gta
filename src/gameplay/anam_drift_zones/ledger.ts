import type { Services } from '../../contracts/loop.ts';
import type { Game } from '../game.ts';
import { COMPLETE_KEY, COMPLETE_WON, DRIFT_ZONES, MAX_SCORE, recordKey, recordOf, STAR_WON, starsOf, TOTAL_STARS } from './catalog.ts';
import type { DriftZone, Stars } from './catalog.ts';

export interface DriftReceipt {
  readonly zone: DriftZone;
  readonly score: number;
  /** Stars of this run alone. */
  readonly stars: Stars;
  readonly best: number;
  readonly newBest: boolean;
  /** What really arrived for the stars: a lucky day of the game raises it. */
  readonly paid: number;
  /** The same for the bonus. 0 unless this run brought the twelfth star. */
  readonly bonus: number;
  /** Stars in all zones together, 0 to 12. */
  readonly total: number;
}

const REASON = 'driftzone:';

/**
 * Records and rewards. SaveV1.progress is the only memory: that of the running Game, or behind the title, where the Game has not read its save
 * yet, the stored one. A star counts as paid when the record holds it, because both change in the same step.
 */
export class DriftLedger {
  readonly #s: Pick<Services, 'save'>;
  #game: Game | null = null;
  #stored: Readonly<Record<string, number>> = {};

  constructor(s: Pick<Services, 'save'>) { this.#s = s; }

  attach(game: Game): void { this.#game = game; }

  /** Forgets the running game and reads the stored save again. */
  reset(): void {
    this.#game = null;
    const saved = this.#s.save.read();
    this.#stored = saved.status === 'ok' ? { ...saved.save.progress } : {};
  }

  get #progress(): Readonly<Record<string, number>> { return this.#game ? this.#game.g.progress : this.#stored; }

  best(zone: DriftZone): number { return recordOf(this.#progress[recordKey(zone.id)]); }
  stars(zone: DriftZone): Stars { return starsOf(zone, this.best(zone)); }
  get totalStars(): number { return DRIFT_ZONES.reduce((sum, q) => sum + this.stars(q), 0); }
  /** The bonus for all twelve stars was paid. */
  get crowned(): boolean { return recordOf(this.#progress[COMPLETE_KEY]) > 0; }

  /** Writes a finished run down, pays for stars that are new and saves the game when anything changed. Null when no game is running. */
  record(zone: DriftZone, score: number): DriftReceipt | null {
    const game = this.#game;
    if (!game || !Number.isInteger(score) || score < 0 || score > MAX_SCORE) return null;
    const { progress } = game.g, before = this.best(zone), newBest = score > before;
    if (newBest) progress[recordKey(zone.id)] = score;
    const best = Math.max(before, score), paid = this.#pay(game, STAR_WON[starsOf(zone, best)] - STAR_WON[starsOf(zone, before)], zone.id), total = this.totalStars;
    let bonus = 0;
    const crown = total === TOTAL_STARS && !this.crowned;
    if (crown) {
      progress[COMPLETE_KEY] = 1;
      bonus = this.#pay(game, COMPLETE_WON, 'complete');
    }
    if (newBest || crown) game.save();
    return { zone, score, stars: starsOf(zone, score), best, newBest, paid, bonus, total };
  }

  #pay(game: Game, amount: number, what: string): number {
    if (amount <= 0) return 0;
    const before = game.g.money;
    game.pay(amount, REASON + what);
    return game.g.money - before;
  }
}
