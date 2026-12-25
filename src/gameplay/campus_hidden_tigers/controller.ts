import type { Services } from '../../contracts/loop.ts';
import { wrapOffers } from '../anam_delivery_express/guards.ts';
import type { Offers } from '../anam_delivery_express/guards.ts';
import type { Game } from '../game.ts';
import { gapTo } from '../kit.ts';
import type { Interactable } from '../kit.ts';
import {
  ALL_FOUND, COLLECT_RADIUS_M, COMPLETE_REASON, COMPLETE_TITLE, COMPLETE_WON, countOf, FIND_REASON, FIND_WON, FLOOR_M, FOUND_KEY, HINT_EVERY_S, HINT_RADIUS_M, maskOf,
  nearestHidden, PROMPT, TIGER_SITES, TIGER_TOTAL, won,
} from './catalog.ts';
import type { TigerSite } from './catalog.ts';
import { tigerBlockOf } from './guards.ts';
import type { TigerSynth } from './synth.ts';

export interface TigerFind {
  readonly site: TigerSite;
  readonly count: number;
  /** What really arrived. A lucky day of the game adds a tenth. */
  readonly paid: number;
  /** 0 unless this was the last statue. */
  readonly bonus: number;
}

const FIND_TOAST_S = 5.5;
const COMPLETE_TOAST_S = 9;

/** Finds, pay and chimes. SaveV1.progress is the only record: that of the running Game, or the stored one behind the title. */
export class TigerController {
  readonly #s: Services;
  readonly #synth: Pick<TigerSynth, 'hint' | 'found'>;
  /** One action for each statue, so that offering one makes no new closures. */
  readonly #actions: readonly Interactable[];
  #game: Game | null = null;
  #release: (() => void) | null = null;
  #stored = 0;
  #hintS = 0;
  last: TigerFind | null = null;

  constructor(s: Services, synth: Pick<TigerSynth, 'hint' | 'found'>) {
    this.#s = s;
    this.#synth = synth;
    const text = (): string => PROMPT;
    this.#actions = TIGER_SITES.map((q) => ({ id: 'hidden_tiger:' + q.id, at: q.at, radius: COLLECT_RADIUS_M, text, act: () => { this.#press(q.index); } }));
    this.#recall();
  }

  get game(): Game | null { return this.#game; }
  get mask(): number { return this.#game ? maskOf(this.#game.g.progress[FOUND_KEY]) : this.#stored; }
  get count(): number { return countOf(this.mask); }

  #recall(): void {
    const saved = this.#s.save.read();
    this.#stored = saved.status === 'ok' ? maskOf(saved.save.progress[FOUND_KEY]) : 0;
  }

  attach(game: Game): void {
    if (this.#game === game) return;
    this.#letGo();
    this.#game = game;
    this.#release = wrapOffers(game, (before) => this.#offers(before()));
  }
  #letGo(): void {
    this.#release?.();
    this.#release = this.#game = null;
    this.#hintS = 0;
  }
  /** Forgets the running game and reads the stored save again. */
  detach(): void {
    this.#letGo();
    this.last = null;
    this.#recall();
  }

  /** The hidden statue within a radius on the same floor, or -1. */
  #near(radius: number): number {
    const me = this.#s.entities.get(this.#s.entities.playerId);
    if (!me) return -1;
    const { x, y, z } = me.position;
    const i = nearestHidden(x, z, this.mask, radius);
    if (i < 0) return -1;
    const { at } = TIGER_SITES[i]!;
    const ground = this.#s.world.ground(at[0], at[1]);
    return ground !== null && Math.abs(ground.y - y) <= FLOOR_M ? i : -1;
  }

  /** Whoever else answers E here goes first. */
  #offers(base: Offers): Offers {
    const i = this.#near(COLLECT_RADIUS_M);
    if (i < 0 || tigerBlockOf(this.#s, this.#game) !== null) return base;
    const { position } = this.#s.entities.get(this.#s.entities.playerId)!;
    for (const a of base.actions) if (gapTo(position, a.at) < a.radius && a.text() !== null) return base;
    return { markers: base.markers, actions: [...base.actions, this.#actions[i]!] };
  }

  /** The key belongs to the prompt on the screen. */
  #press(index: number): void {
    if (this.#s.hud.prompt?.text === PROMPT) this.collect(index);
  }

  /** Marks, pays and saves in one go. Null when the statue is out of reach, was found before or something else is going on. */
  collect(index: number): TigerFind | null {
    const game = this.#game;
    if (!game || this.#near(COLLECT_RADIUS_M) !== index || index < 0 || tigerBlockOf(this.#s, game) !== null) return null;
    const site = TIGER_SITES[index]!;
    const mask = this.mask | (1 << index);
    game.g.progress[FOUND_KEY] = mask;
    const paid = this.#pay(game, FIND_WON, FIND_REASON);
    const bonus = mask === ALL_FOUND ? this.#pay(game, COMPLETE_WON, COMPLETE_REASON) : 0;
    game.save();
    const count = countOf(mask);
    game.voice.toast('황금 호랑이 발견 (' + count + '/' + TIGER_TOTAL + ')', site.log, 'good', FIND_TOAST_S);
    if (mask === ALL_FOUND) game.voice.toast(COMPLETE_TITLE, '황금 호랑이 상 ' + TIGER_TOTAL + '종을 모두 찾았습니다. 완주 보너스 ' + won(bonus), 'good', COMPLETE_TOAST_S);
    this.#synth.found(mask === ALL_FOUND);
    this.#hintS = HINT_EVERY_S[0];
    this.last = { site, count, paid, bonus };
    return this.last;
  }
  #pay(game: Game, amount: number, reason: string): number {
    const before = game.g.money;
    game.pay(amount, reason);
    return game.g.money - before;
  }

  /** Phase 'script': the chime of a hidden statue nearby. The pause goes on while the player walks in and out of earshot. */
  tick(dt: number): void {
    this.#hintS = Math.max(0, this.#hintS - dt);
    if (this.#hintS > 0 || !this.#game) return;
    const i = this.#near(HINT_RADIUS_M);
    if (i < 0 || tigerBlockOf(this.#s, this.#game) !== null) return;
    const near = 1 - gapTo(this.#s.entities.get(this.#s.entities.playerId)!.position, TIGER_SITES[i]!.at) / HINT_RADIUS_M;
    this.#hintS = HINT_EVERY_S[0] + (HINT_EVERY_S[1] - HINT_EVERY_S[0]) * near;
    this.#synth.hint(near);
  }

  dispose(): void {
    this.#letGo();
  }
}
