import type { Game } from '../../gameplay/game.ts';
import { ALL_FED, COMPLETE_REWARD_WON, COMPLETE_TITLE, FED_KEY, REWARD_REASON, SHELTER_COUNT, countFed, fedMask, won } from './sites.ts';
import type { ShelterSite } from './sites.ts';

export interface CareResult {
  /** False when this shelter had been cared for before. */
  readonly fresh: boolean;
  /** Bit n is set for every shelter that has been cared for, this one included. */
  readonly mask: number;
  readonly count: number;
  /** Won that arrived, 0 unless this was the last of the five. */
  readonly rewardWon: number;
}

const TOAST_S = 7;

export const fedOf = (game: Game | null): number => fedMask(game?.g.progress[FED_KEY]);

/** Fills both bowls. The fifth mark and its payment go into the same save, so the reward comes exactly once. */
export function care(game: Game, site: ShelterSite): CareResult {
  const before = fedOf(game);
  const mask = before | (1 << site.index);
  const count = countFed(mask);
  if (mask === before) return { fresh: false, mask, count, rewardWon: 0 };

  game.g.progress[FED_KEY] = mask;
  let rewardWon = 0;
  if (mask === ALL_FED) {
    const had = game.g.money;
    game.pay(COMPLETE_REWARD_WON, REWARD_REASON);
    rewardWon = game.g.money - had;
    game.voice.toast(COMPLETE_TITLE, '캠퍼스 급식소 ' + SHELTER_COUNT + '곳 돌봄 완료! +' + won(rewardWon), 'good', TOAST_S);
  }
  game.save();
  return { fresh: true, mask, count, rewardWon };
}
