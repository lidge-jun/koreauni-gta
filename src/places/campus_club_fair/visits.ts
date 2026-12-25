import type { Game } from '../../gameplay/game.ts';
import { ALL_VISITED, BOOTH_COUNT, COMPLETE_REWARD_WON, COMPLETE_TITLE, REWARD_REASON, VISITED_KEY, countVisited, visitedMask, won } from './sites.ts';
import type { BoothSite } from './sites.ts';

export interface VisitResult {
  /** False when this tent had been visited before. */
  readonly fresh: boolean;
  /** Bit n is set for every tent that has been visited, this one included. */
  readonly mask: number;
  readonly count: number;
  /** Won that arrived, 0 unless this was the last of the six. */
  readonly rewardWon: number;
}

const TOAST_S = 7;

export const visitedOf = (game: Game | null): number => visitedMask(game?.g.progress[VISITED_KEY]);

/** Marks a tent as visited. The sixth mark and its payment go into the same save, so the reward comes exactly once. */
export function visit(game: Game, site: BoothSite): VisitResult {
  const before = visitedOf(game);
  const mask = before | (1 << site.index);
  const count = countVisited(mask);
  if (mask === before) return { fresh: false, mask, count, rewardWon: 0 };

  game.g.progress[VISITED_KEY] = mask;
  let rewardWon = 0;
  if (mask === ALL_VISITED) {
    const had = game.g.money;
    game.pay(COMPLETE_REWARD_WON, REWARD_REASON);
    rewardWon = game.g.money - had;
    game.voice.toast(COMPLETE_TITLE, '부스 ' + BOOTH_COUNT + '곳을 모두 둘러봤습니다. 박람회 완주 보상 +' + won(rewardWon), 'good', TOAST_S);
  }
  game.save();
  return { fresh: true, mask, count, rewardWon };
}
