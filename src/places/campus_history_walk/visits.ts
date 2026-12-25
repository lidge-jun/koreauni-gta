import type { Game } from '../../gameplay/game.ts';
import { ALL_READ, COMPLETE_REWARD_WON, COMPLETE_TITLE, READ_KEY, REWARD_REASON, SITE_COUNT, countRead, readMask, won } from './sites.ts';
import type { HistorySite } from './sites.ts';

export interface ReadResult {
  /** False when this panel had been read before. */
  readonly fresh: boolean;
  /** Bit n is set for every panel that has been read, this one included. */
  readonly mask: number;
  readonly count: number;
  /** Won that arrived, 0 unless this was the last of the six. */
  readonly rewardWon: number;
}

const TOAST_S = 7;

export const readOf = (game: Game | null): number => readMask(game?.g.progress[READ_KEY]);

/** Marks a panel as read. The sixth mark and its payment go into the same save, so the reward comes exactly once. */
export function read(game: Game, site: HistorySite): ReadResult {
  const before = readOf(game);
  const mask = before | (1 << site.index);
  const count = countRead(mask);
  if (mask === before) return { fresh: false, mask, count, rewardWon: 0 };

  game.g.progress[READ_KEY] = mask;
  let rewardWon = 0;
  if (mask === ALL_READ) {
    const had = game.g.money;
    game.pay(COMPLETE_REWARD_WON, REWARD_REASON);
    rewardWon = game.g.money - had;
    game.voice.toast(COMPLETE_TITLE, '역사 패널 ' + SITE_COUNT + '곳을 모두 읽었습니다. 완주 보상 +' + won(rewardWon), 'good', TOAST_S);
  }
  game.save();
  return { fresh: true, mask, count, rewardWon };
}
