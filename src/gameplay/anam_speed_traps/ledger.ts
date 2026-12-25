import type { Services } from '../../contracts/loop.ts';
import type { Game } from '../game.ts';
import {
  COMPLETE_BONUS_WON, COMPLETE_KEY, COMPLETE_REASON, MAX_KMH, MAX_STARS, recordKey, rewardFor, SPEED_TRAPS, STAR_REASON, starsFor,
} from './catalog.ts';
import type { SpeedTrap } from './catalog.ts';

export interface PassReceipt {
  readonly trap: SpeedTrap;
  /** This pass, tenths of a km/h. */
  readonly tenths: number;
  /** Stars of this pass alone. */
  readonly stars: number;
  /** Record after this pass, tenths of a km/h, and its stars. */
  readonly best: number;
  readonly bestStars: number;
  readonly newBest: boolean;
  /** What arrived in the wallet for new stars. A lucky day of the game raises it. */
  readonly rewardWon: number;
  /** The same for the bonus of all six, 0 unless this pass completed them. */
  readonly bonusWon: number;
}

/**
 * Records and rewards. SaveV1.progress is the only memory: that of the running Game, or behind the title, where the Game has not read its save
 * yet, the stored one. A star counts as paid when the record holds it, because both change in the same step.
 */
export class TrapLedger {
  readonly #s: Pick<Services, 'save'>;
  #game: Game | null = null;
  #stored: Readonly<Record<string, number>> = {};

  constructor(s: Pick<Services, 'save'>) {
    this.#s = s;
  }

  get #progress(): Readonly<Record<string, number>> {
    return this.#game ? this.#game.g.progress : this.#stored;
  }

  attach(game: Game): void {
    this.#game = game;
  }

  /** Forgets the running game and reads the stored save again. */
  reset(): void {
    this.#game = null;
    const saved = this.#s.save.read();
    this.#stored = saved.status === 'ok' ? { ...saved.save.progress } : {};
  }

  /** Tenths of a km/h, 0 without a record. */
  best(index: number): number {
    const v = this.#progress[recordKey(SPEED_TRAPS[index]!.id)];
    return v !== undefined && Number.isFinite(v) && v > 0 ? Math.min(MAX_KMH * 10, Math.round(v)) : 0;
  }

  stars(index: number): number {
    return starsFor(SPEED_TRAPS[index]!, this.best(index));
  }

  get totalStars(): number {
    return SPEED_TRAPS.reduce((sum, _, i) => sum + this.stars(i), 0);
  }

  get complete(): boolean {
    return SPEED_TRAPS.every((_, i) => this.stars(i) === MAX_STARS);
  }

  /** Writes a pass down, pays for stars that are new and saves the game when anything changed. Null when no game is running. */
  record(index: number, tenths: number): PassReceipt | null {
    const game = this.#game;
    const trap = SPEED_TRAPS[index];
    if (!game || !trap || !Number.isInteger(tenths) || tenths < 0 || tenths > MAX_KMH * 10) return null;
    const { progress } = game.g;
    const before = this.best(index);
    const starsBefore = this.stars(index);
    const newBest = tenths > before;
    if (newBest) progress[recordKey(trap.id)] = tenths;
    const bestStars = this.stars(index);
    const rewardWon = this.#pay(game, rewardFor(starsBefore, bestStars), STAR_REASON);
    let bonusWon = 0;
    if (this.complete && !((progress[COMPLETE_KEY] ?? 0) > 0)) {
      progress[COMPLETE_KEY] = 1;
      bonusWon = this.#pay(game, COMPLETE_BONUS_WON, COMPLETE_REASON);
    }
    if (newBest || bonusWon > 0) game.save();
    return { trap, tenths, stars: starsFor(trap, tenths), best: this.best(index), bestStars, newBest, rewardWon, bonusWon };
  }

  #pay(game: Game, amount: number, reason: string): number {
    if (amount <= 0) return 0;
    const before = game.g.money;
    game.pay(amount, reason);
    return game.g.money - before;
  }
}
