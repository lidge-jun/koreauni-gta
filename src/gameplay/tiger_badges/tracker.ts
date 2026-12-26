import type { Services } from '../../contracts/loop.ts';
import { balanceAfter } from '../economy.ts';
import type { Game } from '../game.ts';
import {
  BADGE_BONUS_REASON, BADGE_COUNT_KEY, BADGE_MILESTONES, BADGE_REWARD_REASON, BADGE_REWARD_WON, badgeKey, TIGER_BADGES,
} from './catalog.ts';
import type { BadgeMilestone, TigerBadge } from './catalog.ts';

export interface BadgePickup {
  readonly badge: TigerBadge;
  readonly count: number;
  /** What arrived in the wallet. A lucky day of the game raises both sums. */
  readonly rewardWon: number;
  readonly milestone: BadgeMilestone | null;
  readonly bonusWon: number;
}

const KEYS: readonly string[] = TIGER_BADGES.map((b) => badgeKey(b.id));

/**
 * Knows which badges are found. SaveV1.progress is the only record: that of the running Game, or behind the title,
 * where the Game has not read its save yet, the stored one.
 */
export class BadgeTracker {
  readonly #s: Services;
  #game: Game | null = null;
  #stored: Readonly<Record<string, number>> = {};
  #saveDue = false;

  constructor(s: Services) {
    this.#s = s;
  }

  get #progress(): Readonly<Record<string, number>> {
    return this.#game ? this.#game.g.progress : this.#stored;
  }

  hasAt(index: number): boolean {
    return (this.#progress[KEYS[index]!] ?? 0) > 0;
  }

  has(id: string): boolean {
    const i = TIGER_BADGES.findIndex((b) => b.id === id);
    return i >= 0 && this.hasAt(i);
  }

  /** Counted from the marks, so a wrong 'badges.count' in an edited save changes nothing. */
  get count(): number {
    let n = 0;
    for (let i = 0; i < KEYS.length; i++) if (this.hasAt(i)) n++;
    return n;
  }

  attach(game: Game): void {
    this.#game = game;
  }

  /** Forgets the running game and reads the stored save again. */
  reset(): void {
    this.#game = null;
    this.#saveDue = false;
    const saved = this.#s.save.read();
    this.#stored = saved.status === 'ok' ? { ...saved.save.progress } : {};
  }

  /** Marks, pays and saves a badge. Null when it was found before or no game is running. */
  collect(index: number): BadgePickup | null {
    const game = this.#game;
    const badge = TIGER_BADGES[index];
    if (!game || !badge || this.hasAt(index)) return null;

    const { progress } = game.g;
    progress[KEYS[index]!] = 1;
    const count = this.count;
    progress[BADGE_COUNT_KEY] = count;

    const rewardWon = this.#pay(game, BADGE_REWARD_WON, BADGE_REWARD_REASON);
    const milestone = BADGE_MILESTONES.find((m) => m.at === count) ?? null;
    const bonusWon = milestone ? this.#pay(game, milestone.bonusWon, BADGE_BONUS_REASON) : 0;

    this.#saveDue = true;
    if (!this.flush()) this.#patchStored(rewardWon + bonusWon);
    return { badge, count, rewardWon, milestone, bonusWon };
  }

  /** Saves the whole game as soon as its own rules allow it. Returns whether nothing is left to save. */
  flush(): boolean {
    const game = this.#game;
    if (!this.#saveDue || !game) return true;
    // The autosave of the Game does not run in these states either: a half-finished mission must not be stored.
    if (game.missions.running !== null || game.opening.running || game.body.me().downedS > 0) return false;
    game.save();
    this.#saveDue = false;
    return true;
  }

  #pay(game: Game, amount: number, reason: string): number {
    const before = game.g.money;
    game.pay(amount, reason);
    return game.g.money - before;
  }

  /** During a mission only the marks and their money go into the last save, so closing the page does not lose a badge. */
  #patchStored(wonNow: number): void {
    const saved = this.#s.save.read();
    if (saved.status !== 'ok') return;
    const { save } = saved;
    const progress: Record<string, number> = { ...save.progress };
    KEYS.forEach((key, i) => { if (this.hasAt(i)) progress[key] = 1; });
    progress[BADGE_COUNT_KEY] = this.count;
    this.#s.save.write({
      ...save,
      savedAt: new Date().toISOString(),
      player: { ...save.player, money: balanceAfter(save.player.money, wonNow) },
      progress,
    });
  }
}
