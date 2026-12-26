import type { Services } from '../../contracts/loop.ts';
import type { Game } from '../game.ts';
import { clearedOf, COMPLETE_WON, fameOf, FIRST_WON, FULL_MASK, goalDm, MASK_KEY, maskOf, MAX_DM, RECORD_STEP_DM, RECORD_WON, recordKey, recordOf, STUNT_JUMPS } from './catalog.ts';
import type { StuntJump } from './catalog.ts';

/** Why a jump does not count. 'short' is a clean landing before the goal. */
export type FailReason = 'short' | 'flipped' | 'crash' | 'thrown' | 'onfoot' | 'downed' | 'moved';

export interface StuntReceipt {
  readonly jump: StuntJump;
  /** Tenths of a metre. */
  readonly dm: number;
  readonly airS: number;
  readonly success: boolean;
  readonly failure: FailReason | null;
  /** Tenths of a metre of the best clean landing, this one included. */
  readonly best: number;
  readonly newBest: boolean;
  /** The first time that this ramp was cleared. */
  readonly first: boolean;
  /** What really arrived for the jump: a lucky day of the game raises it. */
  readonly paid: number;
  /** The same for the bonus of the eighth ramp, else 0. */
  readonly bonus: number;
  readonly crowned: boolean;
  /** Points of fame that this jump brought. */
  readonly fame: number;
  /** Ramps that are cleared now. */
  readonly cleared: number;
}

const REASON = 'stuntjump:';

/**
 * Records and rewards. SaveV1.progress is the only memory: that of the running Game, or behind the title, where the Game has not read its save yet,
 * the stored one. The money for a ramp counts as paid when its bit is in the mask, because both change in the same step. The last bit is also the bonus.
 */
export class StuntLedger {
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

  /** Tenths of a metre, 0 without a record. */
  best(jump: StuntJump): number { return recordOf(this.#progress[recordKey(jump.id)]); }
  get mask(): number { return maskOf(this.#progress[MASK_KEY]); }
  isCleared(jump: StuntJump): boolean { return (this.mask & (1 << STUNT_JUMPS.indexOf(jump))) !== 0; }
  get cleared(): number { return clearedOf(this.mask); }
  get fame(): number { return fameOf(this.mask); }
  get crowned(): boolean { return this.mask === FULL_MASK; }

  /** Writes a jump down, pays for it and saves the game when anything changed. A failed landing changes nothing. Null when no game is running. */
  record(jump: StuntJump, dm: number, airS: number, failure: FailReason | null): StuntReceipt | null {
    const game = this.#game, index = STUNT_JUMPS.indexOf(jump);
    if (!game || index < 0 || !Number.isInteger(dm) || dm < 0 || dm > MAX_DM) return null;
    const { progress } = game.g, before = this.best(jump), clean = failure === null || failure === 'short', success = failure === null && dm >= goalDm(jump), newBest = clean && dm > before;
    const mask = this.mask, first = success && (mask & (1 << index)) === 0, now = first ? mask | (1 << index) : mask, crowned = first && now === FULL_MASK;
    if (newBest) progress[recordKey(jump.id)] = dm;
    if (first) progress[MASK_KEY] = now;
    const paid = this.#pay(game, first ? FIRST_WON : success && newBest && dm - before >= RECORD_STEP_DM ? RECORD_WON : 0, jump.id), bonus = this.#pay(game, crowned ? COMPLETE_WON : 0, 'complete');
    if (newBest || first) game.save();
    return { jump, dm, airS, success, failure: success ? null : failure ?? 'short', best: Math.max(before, newBest ? dm : 0), newBest, first, paid, bonus, crowned, fame: fameOf(now) - fameOf(mask), cleared: clearedOf(now) };
  }

  #pay(game: Game, amount: number, what: string): number {
    if (amount <= 0) return 0;
    const before = game.g.money;
    game.pay(amount, REASON + what);
    return game.g.money - before;
  }
}
