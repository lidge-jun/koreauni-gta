import type { Services } from '../../contracts/loop.ts';
import type { SaveV1 } from '../../contracts/save.ts';
import type { Game } from '../../gameplay/game.ts';
import { START_MONEY } from '../../gameplay/save.ts';
import { ALL_READ, BOARD_COUNT, COLLECTION_TITLE, COMPLETE_REWARD_WON, READ_KEY, REWARD_REASON, countRead, readMask } from './sites.ts';
import type { BoardSite } from './sites.ts';

export interface ReadResult {
  /** False when the board had been read before. */
  readonly fresh: boolean;
  readonly count: number;
  /** Won that arrived, 0 unless this was the last board. */
  readonly rewardWon: number;
}

const TOAST_S = 7;
const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');

/**
 * Which boards have been read. The running Game owns the progress and the money. Without a Game, as in tests and tools, both live in
 * the stored save.
 */
export class BoardCollection {
  readonly #s: Pick<Services, 'save' | 'hud' | 'events' | 'entities' | 'environment'>;
  #game: Game | null = null;
  #own = 0;
  #toastId = -1;

  constructor(s: Pick<Services, 'save' | 'hud' | 'events' | 'entities' | 'environment'>) {
    this.#s = s;
    this.reload();
  }

  attach(game: Game | null): void {
    this.#game = game;
  }

  /** Forgets the running game and starts again from the stored save. */
  reload(): void {
    this.#game = null;
    const saved = this.#s.save.read();
    this.#own = saved.status === 'ok' ? readMask(saved.save.progress[READ_KEY]) : 0;
  }

  get mask(): number {
    return this.#game ? readMask(this.#game.g.progress[READ_KEY]) : this.#own;
  }

  get count(): number {
    return countRead(this.mask);
  }

  has(site: BoardSite): boolean {
    return (this.mask & (1 << site.index)) !== 0;
  }

  read(site: BoardSite): ReadResult {
    const before = this.mask;
    const after = before | (1 << site.index);
    if (after === before) return { fresh: false, count: countRead(before), rewardWon: 0 };

    // The last board and the payment go into the same save, so the reward comes exactly once.
    const complete = after === ALL_READ;
    let rewardWon = 0;
    const game = this.#game;
    if (game) {
      game.g.progress[READ_KEY] = after;
      if (complete) {
        const had = game.g.money;
        game.pay(COMPLETE_REWARD_WON, REWARD_REASON);
        rewardWon = game.g.money - had;
      }
      game.save();
    } else {
      this.#own = after;
      if (complete) {
        rewardWon = COMPLETE_REWARD_WON;
        this.#s.hud.money += rewardWon;
        this.#s.events.emit('money.changed', { delta: rewardWon, balance: this.#s.hud.money, reason: REWARD_REASON });
      }
      this.#store(after, rewardWon);
    }
    if (complete) this.#announce(rewardWon);
    return { fresh: true, count: countRead(after), rewardWon };
  }

  #announce(rewardWon: number): void {
    const body = '게시판 ' + BOARD_COUNT + '곳을 모두 읽었습니다. 소식값 +' + won(rewardWon);
    if (this.#game) {
      this.#game.voice.toast(COLLECTION_TITLE, body, 'good', TOAST_S);
      return;
    }
    this.#s.hud.toasts.push({ id: this.#toastId--, title: COLLECTION_TITLE, body, tone: 'good', untilTick: Number.MAX_SAFE_INTEGER });
  }

  #store(mask: number, rewardWon: number): void {
    const { save, entities, environment } = this.#s;
    const stored = save.read();
    const savedAt = new Date().toISOString();
    const me = entities.get(entities.playerId);
    const base: SaveV1 = stored.status === 'ok' ? stored.save : {
      version: 1, seed: 0, savedAt, clockMinutes: environment.clockMinutes,
      player: { position: me ? { ...me.position } : { x: 0, y: 0, z: 0 }, yaw: me?.yaw ?? 0, health: 100, money: START_MONEY, credits: 0, warningPoints: 0 },
      missions: {}, collectibles: [], unlockedRespawns: [], progress: {},
    };
    save.write({ ...base, savedAt, player: { ...base.player, money: base.player.money + rewardWon }, progress: { ...base.progress, [READ_KEY]: mask } });
  }
}
