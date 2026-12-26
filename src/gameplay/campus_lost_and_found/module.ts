import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import type { FrameCtx, GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { wrapOffers } from '../anam_delivery_express/guards.ts';
import type { Offers } from '../anam_delivery_express/guards.ts';
import { tigerBlockOf } from '../campus_hidden_tigers/guards.ts';
import type { TigerBlock } from '../campus_hidden_tigers/guards.ts';
import { Game } from '../game.ts';
import { gapTo } from '../kit.ts';
import type { Interactable } from '../kit.ts';
import {
  ALL_FOUND, COMPLETE_REASON, COMPLETE_WON, countOf, FIND_REASON, FLOOR_M, FOUND_KEY, ITEM_TOTAL, LOST_FOUND_TITLE, LOST_ITEMS, maskOf, MODULE_NAME, nearestLost, PICK_RADIUS_M, POST_RADIUS_M,
  promptOf, spotOf, won,
} from './catalog.ts';
import type { LostItem, LostItemId } from './catalog.ts';
import { LostFoundSystem } from './system.ts';

/** Notes the running Game of each Services on its first tick, as campus_hidden_tigers and the other gameplay modules do. */
const games = new WeakMap<Services, Game>();
let noting = false;
function noteGames(): void {
  if (noting) return;
  noting = true;
  const { script } = Game.prototype;
  Game.prototype.script = function (this: Game, c): void {
    if (games.get(this.s) !== this) games.set(this.s, this);
    script.call(this, c);
  };
}

/**
 * Why nothing can be picked up right now, or null. The rules are those of the hidden tigers: on foot, awake, with the game on screen and nothing
 * else going on. A run of anam_drift_zones needs a vehicle and ends with it, so 'vehicle' covers that one.
 */
export const lostFoundBlockOf = (s: Services, g: Game | null): TigerBlock | null => tigerBlockOf(s, g);

export interface LostFind {
  readonly item: LostItem;
  readonly count: number;
  /** What really arrived. A lucky day of the game adds a tenth. */
  readonly paid: number;
  /** 0 unless this was the last item. */
  readonly bonus: number;
}

const FIND_TOAST_S = 5.5;
const COMPLETE_TOAST_S = 9;
const POST_TOAST_S = 6;
/** Seconds between two looks for a post to show. */
const POST_EVERY_S = 0.5;

/** Finds, pay and posts. SaveV1.progress is the only record: that of the running Game, or the stored one behind the title. */
export class LostFoundController {
  readonly #s: Services;
  /** One action for each item, so that offering one makes no new closures. */
  readonly #actions: readonly Interactable[];
  #game: Game | null = null;
  #release: (() => void) | null = null;
  #stored = 0;
  /** Posts that were shown in this session, as a set of bits. */
  #posted = 0;
  #postS = 0;
  last: LostFind | null = null;

  constructor(s: Services) {
    this.#s = s;
    this.#actions = LOST_ITEMS.map((q) => {
      const words = promptOf(q);
      return { id: 'lost_found:' + q.id, at: spotOf(q), radius: PICK_RADIUS_M, text: () => words, act: () => { this.#press(q.index, words); } };
    });
    this.#recall();
  }

  get game(): Game | null { return this.#game; }
  get mask(): number { return this.#game ? maskOf(this.#game.g.progress[FOUND_KEY]) : this.#stored; }
  get count(): number { return countOf(this.mask); }
  get title(): string | null { return this.mask === ALL_FOUND ? LOST_FOUND_TITLE : null; }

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
    this.#postS = 0;
  }
  /** Forgets the running game and reads the stored save again. */
  detach(): void {
    this.#letGo();
    this.last = null;
    this.#posted = 0;
    this.#recall();
  }

  /** The nearest item within a radius on the same floor that is not in the set, or -1. */
  #near(radius: number, mask: number): number {
    const me = this.#s.entities.get(this.#s.entities.playerId);
    if (!me) return -1;
    const { x, y, z } = me.position, i = nearestLost(x, z, mask, radius);
    if (i < 0) return -1;
    const ground = this.#s.world.ground(LOST_ITEMS[i]!.x, LOST_ITEMS[i]!.z);
    return ground !== null && Math.abs(ground.y - y) <= FLOOR_M ? i : -1;
  }

  /** Whoever else answers E here goes first. */
  #offers(base: Offers): Offers {
    const i = this.#near(PICK_RADIUS_M, this.mask);
    if (i < 0 || lostFoundBlockOf(this.#s, this.#game) !== null) return base;
    const { position } = this.#s.entities.get(this.#s.entities.playerId)!;
    for (const a of base.actions) if (gapTo(position, a.at) < a.radius && a.text() !== null) return base;
    return { markers: base.markers, actions: [...base.actions, this.#actions[i]!] };
  }

  /** The key belongs to the prompt on the screen. */
  #press(index: number, words: string): void {
    if (this.#s.hud.prompt?.text === words) this.collect(index);
  }

  /** Marks, pays and saves in one go. Null when the item is out of reach, was found before or something else is going on. */
  collect(index: number): LostFind | null {
    const game = this.#game;
    if (!game || index < 0 || this.#near(PICK_RADIUS_M, this.mask) !== index || lostFoundBlockOf(this.#s, game) !== null) return null;
    const item = LOST_ITEMS[index]!, mask = this.mask | (1 << index), count = countOf(mask);
    game.g.progress[FOUND_KEY] = mask;
    interactionsOf(this.#s)?.play('inspectPickup', item.x, item.z);
    const paid = this.#pay(game, item.reward, FIND_REASON), bonus = mask === ALL_FOUND ? this.#pay(game, COMPLETE_WON, COMPLETE_REASON) : 0;
    game.save();
    game.voice.toast(item.name + ' 주인 찾기 완료 (' + count + '/' + ITEM_TOTAL + ')', item.ownerReply + ' 사례금 ' + won(paid), 'good', FIND_TOAST_S);
    if (mask === ALL_FOUND) game.voice.toast('칭호 획득: ' + LOST_FOUND_TITLE, '분실물 ' + ITEM_TOTAL + '종이 모두 주인에게 돌아갔습니다. 완주 보너스 ' + won(bonus), 'good', COMPLETE_TOAST_S);
    this.last = { item, count, paid, bonus };
    return this.last;
  }
  #pay(game: Game, amount: number, reason: string): number {
    const before = game.g.money;
    game.pay(amount, reason);
    return game.g.money - before;
  }

  /** Phase 'script': whoever comes near a lost item reads the post about it, once in a session and never on top of another notice. */
  tick(dt: number): void {
    this.#postS -= dt;
    if (this.#postS > 0 || !this.#game) return;
    this.#postS = POST_EVERY_S;
    const i = this.#near(POST_RADIUS_M, this.mask | this.#posted);
    if (i < 0 || this.#s.hud.toasts.length > 0 || lostFoundBlockOf(this.#s, this.#game) !== null) return;
    this.#posted |= 1 << i;
    this.#game.voice.toast('에타 분실물 제보 · ' + LOST_ITEMS[i]!.zone, LOST_ITEMS[i]!.hint, 'info', POST_TOAST_S);
  }

  dispose(): void {
    this.#letGo();
  }
}

export interface LostItemSnapshot extends LostItem { readonly found: boolean }
/** For looking only: every value is read from the running game, and nothing can be set. */
export interface CampusLostAndFoundAPI {
  readonly foundCount: number;
  readonly total: number;
  readonly foundMask: number;
  /** '안암의 수호천사' once all ten are found, else null. */
  readonly title: string | null;
  readonly items: readonly LostItemSnapshot[];
}
declare global {
  interface Window { __campusLostAndFound?: CampusLostAndFoundAPI }
}

export interface LostAndFoundLive { readonly finds: LostFoundController; readonly system: LostFoundSystem; readonly api: CampusLostAndFoundAPI }
const running = new WeakMap<Services, LostAndFoundLive>();
/** The running module, for tests and other modules. */
export const campusLostAndFoundOf = (s: Services): LostAndFoundLive | null => running.get(s) ?? null;

const apiOf = (finds: LostFoundController): CampusLostAndFoundAPI => Object.freeze({
  get foundCount() { return finds.count; },
  get total() { return ITEM_TOTAL; },
  get foundMask() { return finds.mask; },
  get title() { return finds.title; },
  get items() {
    const { mask } = finds;
    return Object.freeze(LOST_ITEMS.map((q) => Object.freeze({ ...q, found: ((mask >> q.index) & 1) === 1 })));
  },
});

/** Frames between two looks at the darkness. */
const NIGHT_EVERY = 30;

/**
 * GameModule 'campus_lost_and_found' (고려대 분실물 찾기): ten things that students lost on the campus and in Anam. E beside one on foot brings it back.
 * It shows nothing but the prompt and the notices of the game. Register it right after campusHiddenTigers in src/app/modules.ts.
 */
export function createCampusLostAndFound(s: Services): GameModule {
  noteGames();
  let live: LostAndFoundLive | null = null;
  let night = 0;
  let frames = 0;

  const stop = (): void => {
    if (!live) return;
    live.finds.dispose();
    live.system.dispose();
    if (typeof window !== 'undefined' && window.__campusLostAndFound === live.api) delete window.__campusLostAndFound;
    if (running.get(s) === live) running.delete(s);
    live = null;
  };

  return {
    name: MODULE_NAME,
    async init() {
      stop();
      frames = 0;
      const finds = new LostFoundController(s);
      live = { finds, system: new LostFoundSystem(s), api: apiOf(finds) };
      running.set(s, live);
      if (typeof window !== 'undefined') window.__campusLostAndFound = live.api;
    },
    tick: {
      script({ dt }) {
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (!live || !game || s.hud.screen === 'title') return;
        live.finds.attach(game);
        live.finds.tick(dt);
      },
    },
    frame: {
      animate(frame: FrameCtx) {
        if (!live) return;
        // The port works the darkness out anew each time and hands over a new number object. Dusk is slow enough for a look twice a second.
        if (frames++ % NIGHT_EVERY === 0) night = s.environment.night;
        live.system.update(frame, s.camera.position, night, live.finds.mask);
      },
    },
    reset() {
      live?.finds.detach();
      games.delete(s);
    },
    dispose: stop,
  };
}

export const createModule: ModuleFactory = (s) => createCampusLostAndFound(s);
