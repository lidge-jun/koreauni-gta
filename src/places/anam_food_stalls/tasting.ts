import type { Game } from '../../gameplay/game.ts';
import { ALL_TASTED, COMPLETE_REWARD_WON, COMPLETE_TITLE, MAX_HEALTH, PAY_REASON, STALL_COUNT, TASTED_KEY, countTasted, tastedMask, won } from './sites.ts';
import type { StallSite } from './sites.ts';

export interface TasteResult {
  /** False when the wallet was too light. Nothing has changed then. */
  readonly paid: boolean;
  /** True when this food had not been eaten before. */
  readonly fresh: boolean;
  /** Health that really came back. */
  readonly healed: number;
  readonly count: number;
  /** Won that arrived, 0 unless this was the last of the five. */
  readonly rewardWon: number;
}

const TOAST_S = 5;
const REWARD_TOAST_S = 7;

export const tastedOf = (game: Game | null): number => tastedMask(game?.g.progress[TASTED_KEY]);

/** One bite: price, health, bit and, after the fifth stall, the reward. All of it goes into the same save, so the reward comes exactly once. */
export function taste(game: Game, site: StallSite): TasteResult {
  const before = tastedOf(game);
  const missing = site.priceWon - game.g.money;
  if (!(missing <= 0)) {
    const body = '잔액이 부족합니다.' + (missing > 0 ? ' ' + won(missing) + '만 더 모아 오시면 바로 해 드릴게요.' : '');
    game.voice.toast(site.label, body, 'bad', TOAST_S);
    return { paid: false, fresh: false, healed: 0, count: countTasted(before), rewardWon: 0 };
  }

  game.pay(-site.priceWon, PAY_REASON);
  let healed = 0;
  game.s.entities.mutate(game.s.entities.playerId, 'script', (e) => {
    const had = Number.isFinite(e.health) ? e.health : 0;
    const most = Number.isFinite(e.maxHealth) ? Math.min(MAX_HEALTH, e.maxHealth) : MAX_HEALTH;
    e.health = Math.max(had, Math.min(most, had + site.heal));
    healed = e.health - had;
  });

  const after = before | (1 << site.index);
  const fresh = after !== before;
  const count = countTasted(after);
  let rewardWon = 0;
  if (fresh) {
    game.g.progress[TASTED_KEY] = after;
    if (after === ALL_TASTED) {
      const had = game.g.money;
      game.pay(COMPLETE_REWARD_WON, PAY_REASON);
      rewardWon = game.g.money - had;
    }
  }
  const line = site.lines[fresh ? 0 : 1];
  const health = Math.round(healed) > 0 ? '체력 +' + Math.round(healed) : '체력은 이미 가득합니다';
  game.voice.toast(site.menu, line + ' ' + health + (fresh ? ', 안암 야식 ' + count + '/' + STALL_COUNT : ''), 'good', TOAST_S);
  if (fresh && after === ALL_TASTED) {
    game.voice.toast(COMPLETE_TITLE, '야식 노점 ' + STALL_COUNT + '곳을 모두 맛봤습니다. 완식 보상 +' + won(rewardWon), 'good', REWARD_TOAST_S);
  }
  game.save();
  return { paid: true, fresh, healed, count, rewardWon };
}
