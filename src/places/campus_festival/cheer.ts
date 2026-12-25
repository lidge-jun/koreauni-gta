/** The rules of the cheer: when E is offered, what it pays and what is kept in the saved game. */
import type { Interactable, Kit, Marker } from '../../gameplay/kit.ts';
import { CONFETTI_S } from './confetti.ts';
import { CHEER_LINE, CHEER_PROMPT, CHEER_SPOT, CHEER_STAGE } from './sites.ts';

/** Keys of SaveV1.progress: how often the player cheered, and the last game day + 1 on which it was paid. */
export const CHEER_KEY = 'festival.cheer';
export const CHEER_DAY_KEY = 'festival.cheerDay';
export const CHEER_REWARD_WON = 1000;
/** The next cheer has to wait until the paper has settled, seconds. */
export const CHEER_AGAIN_S = CONFETTI_S + 0.5;
const SHOWN_M = 40;
const ID = 'festival:cheer';

const gapTo = (p: { readonly x: number; readonly z: number }, at: readonly [x: number, z: number]): number => Math.hypot(p.x - at[0], p.z - at[1]);

export interface Offers {
  markers: Marker[];
  actions: Interactable[];
}
export interface CheerResult {
  /** Cheers so far, with this one. */
  readonly count: number;
  /** Won that really arrived; 0 when today's money was paid before. */
  readonly paid: number;
}

export class CheerSpot {
  private readonly kit: Kit;
  private readonly show: () => void;
  private waitS = 0;

  /** show: starts sound and confetti. */
  constructor(kit: Kit, show: () => void) {
    this.kit = kit;
    this.show = show;
  }

  get count(): number {
    const n = this.kit.g.progress[CHEER_KEY] ?? 0;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  private get today(): number {
    return (this.kit.g.progress.day ?? 0) + 1;
  }
  get paidToday(): boolean {
    return this.kit.g.progress[CHEER_DAY_KEY] === this.today;
  }
  get resting(): boolean {
    return this.waitS > 0;
  }

  /** others: everything else that E could do. Whatever of it is in reach keeps the prompt. */
  offers(others: () => readonly Interactable[]): Offers {
    const me = this.kit.body.me();
    if (me.vehicle !== null || me.downedS > 0 || this.kit.warning.level > 0 || gapTo(me.position, CHEER_SPOT) > SHOWN_M) return { markers: [], actions: [] };
    return {
      markers: [{ id: ID, kind: 'activity', at: CHEER_SPOT, label: CHEER_STAGE.label }],
      actions: [{
        id: ID,
        at: CHEER_SPOT,
        radius: CHEER_STAGE.spotRadius,
        text: () => (this.resting || this.taken(others()) ? null : CHEER_PROMPT),
        act: () => { if (!this.resting) this.cheer(); },
      }],
    };
  }

  private taken(others: readonly Interactable[]): boolean {
    const { position } = this.kit.body.me();
    return others.some((a) => gapTo(position, a.at) < a.radius && a.text() !== null);
  }

  cheer(): CheerResult {
    const { kit } = this;
    const { progress } = kit.g;
    this.waitS = CHEER_AGAIN_S;
    const count = this.count + 1;
    progress[CHEER_KEY] = count;

    let paid = 0;
    if (!this.paidToday) {
      progress[CHEER_DAY_KEY] = this.today;
      // A lucky day of the squirrel statue adds to it, so the notice names what really arrived.
      const before = kit.g.money;
      kit.pay(CHEER_REWARD_WON, 'festival_cheer');
      paid = kit.g.money - before;
    }

    this.show();
    kit.voice.toast(
      CHEER_LINE,
      paid > 0 ? `응원 ${count}회째 · 오늘의 응원 용돈 +${paid.toLocaleString('ko-KR')}원` : `응원 ${count}회째 · 오늘 용돈은 받았습니다. 내일 또 외쳐 주세요.`,
      paid > 0 ? 'good' : 'info',
      CONFETTI_S,
    );
    kit.voice.quip('나', CHEER_LINE, 0);
    kit.save();
    return { count, paid };
  }

  tick(dt: number): void {
    this.waitS = Math.max(0, this.waitS - dt);
  }
}
