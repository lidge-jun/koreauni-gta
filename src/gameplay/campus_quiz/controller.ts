import { cue } from '../../audio/cues.ts';
import type { Services } from '../../contracts/loop.ts';
import { campusCodexOf } from '../campus_codex/module.ts';
import { campusJobsOf } from '../campus_jobs/module.ts';
import { campusShuttleOf } from '../campus_shuttle_travel/module.ts';
import { campusSportsOf } from '../campus_sports/module.ts';
import { directorOf } from '../dynamic_events/module.ts';
import { TOTAL_CREDITS } from '../economy.ts';
import type { Game } from '../game.ts';
import { gapTo } from '../kit.ts';
import type { Interactable, Marker } from '../kit.ts';
import { kuManagerOf } from '../ku_activities/module.ts';
import { npcInteractionsOf } from '../npc_interactions/module.ts';
import { worldInteractionsOf } from '../world_interactions/module.ts';
import {
  countSolved,
  drawRound,
  FLOOR_M,
  LEASH_M,
  MILESTONES,
  PERFECT_CREDITS,
  PERFECT_WON,
  PROMPT_TEXT,
  QUESTION_COUNT,
  QUIZ_RADIUS_M,
  QUIZ_REASON,
  QUIZ_SPOTS,
  readMask,
  RIGHT_WON,
  shuffled,
  SOLVED_KEY,
} from './catalog.ts';
import type { QuizMilestone, QuizQuestion, QuizSpot } from './catalog.ts';

/** Why a round cannot start or has to end. */
export type Block = 'menu' | 'mission' | 'event' | 'pursuit' | 'vehicle' | 'downed' | 'held';
export type CloseReason = Block | 'closed' | 'done' | 'left' | 'reset';
export type RoundPhase = 'ask' | 'answer' | 'summary';

export interface RoundItem {
  readonly question: QuizQuestion;
  /** What the keys 1 to 4 choose, as indices into question.choices. */
  readonly order: readonly number[];
}
export interface QuizRound {
  readonly spot: QuizSpot;
  readonly items: readonly RoundItem[];
  readonly index: number;
  readonly phase: RoundPhase;
  /** Place on the card that was chosen, 0..3, or null before the answer. */
  readonly picked: number | null;
  readonly right: number;
  /** Won that arrived during this round. */
  readonly won: number;
  /** Won that arrived for the last answer alone. */
  readonly answerWon: number;
  /** Won and credits that arrived for three right answers. */
  readonly perfectWon: number;
  readonly credits: number;
  readonly milestones: readonly QuizMilestone[];
}
export interface RoundSnapshot {
  readonly spot: string;
  /** 1-based number of the question. */
  readonly number: number;
  readonly size: number;
  readonly phase: RoundPhase;
  readonly right: number;
}

type Offers = { markers: Marker[]; actions: Interactable[] };
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const MARKER_SHOW_M = 180;
/** Keeps E for the quiz while a question is open. It never reaches the screen. */
const THINKING = '고대 상식 퀴즈 푸는 중';

/** phone_apps marks #ui in photo mode; src/ui marks its own layer while the phone camera is up. */
export const inPhotoView = (): boolean =>
  typeof document !== 'undefined' && document.querySelector('#ui.pa-photo-active, #ui .ui.shooting') !== null;

export const isRight = (r: QuizRound): boolean => r.picked !== null && r.items[r.index]!.order[r.picked] === r.items[r.index]!.question.answer;

/** Rules and rewards of the quiz. It belongs to free play on foot, and the game goes on behind the card. */
export class QuizController {
  /** Goes up whenever the card has something new to show. */
  revision = 0;
  lastClose: CloseReason | null = null;
  readonly #s: Services;
  readonly #rng: () => number;
  #game: Game | null = null;
  #offGame: (() => void) | null = null;
  #round: Mutable<QuizRound> | null = null;

  constructor(s: Services) {
    this.#s = s;
    this.#rng = s.random('campus_quiz');
  }

  get game(): Game | null { return this.#game; }
  get round(): QuizRound | null { return this.#round; }
  get mask(): number { return readMask(this.#game?.g.progress[SOLVED_KEY]); }
  get solvedCount(): number { return countSolved(this.mask); }

  snapshot(): RoundSnapshot | null {
    const r = this.#round;
    return r && Object.freeze({ spot: r.spot.id, number: r.index + 1, size: r.items.length, phase: r.phase, right: r.right });
  }

  // ---- the running game

  attach(game: Game): void {
    if (this.#game === game) return;
    this.detach();
    this.#game = game;
    const { sandbox } = game, before = sandbox.offers;
    let on = true;
    const mine = (): Offers => {
      if (on && this.#round) return { markers: [], actions: [this.#during(this.#round)] };
      const base = before.call(sandbox);
      if (!on) return base;
      const own = this.#offers();
      return { markers: [...base.markers, ...own.markers], actions: [...base.actions, ...own.actions] };
    };
    sandbox.offers = mine;
    this.#offGame = () => {
      on = false;
      // Another module may have wrapped the offers since. Then this link stays and only passes on.
      if (sandbox.offers === mine) sandbox.offers = before;
    };
  }

  detach(): void {
    this.close('reset');
    this.#offGame?.();
    this.#offGame = null;
    this.#game = null;
  }

  /** null when a round may run. */
  block(): Block | null {
    const s = this.#s, g = this.#game, me = s.entities.get(s.entities.playerId);
    if (!g || !me || s.hud.screen !== 'playing' || campusCodexOf(s)?.api.isOpen || inPhotoView()) return 'menu';
    if (me.vehicle !== null) return 'vehicle';
    if (me.downedS > 0) return 'downed';
    if (g.missions.running !== null || g.missions.result !== null || g.opening.running || g.perks.busy || s.hud.timer !== null) return 'mission';
    const { state } = s.sim.pursuit;
    if (g.warning.level > 0 || state === 'chasing' || state === 'searching') return 'pursuit';
    if ((directorOf(s)?.current ?? null) !== null || (kuManagerOf(s)?.active ?? null) !== null) return 'event';
    if ((campusJobsOf(s)?.jobs.routine ?? null) !== null || (campusSportsOf(s)?.active ?? null) !== null || (campusShuttleOf(s)?.phase ?? null) !== null) return 'event';
    const npc = npcInteractionsOf(s);
    if ((npc?.talk.activeSession ?? null) !== null || npc?.indoor.isKaraokeActive === true || worldInteractionsOf(s)?.seats.sitting === true) return 'event';
    return g.body.frozen ? 'held' : null;
  }

  tick(): void {
    const r = this.#round;
    if (!r) return;
    const why = this.block();
    if (why !== null) this.close(why);
    else if (gapTo(this.#game!.body.me().position, r.spot.at) > LEASH_M) this.close('left');
  }

  /** After every rule has written the HUD. */
  resolve(): void {
    const { hud } = this.#s;
    if (hud.prompt?.text === THINKING) hud.prompt = null;
  }

  // ---- what E does

  #offers(): Offers {
    const markers: Marker[] = [], actions: Interactable[] = [];
    if (this.block() !== null) return { markers, actions };
    const { position } = this.#game!.body.me();
    for (const spot of QUIZ_SPOTS) {
      const gap = gapTo(position, spot.at), id = QUIZ_REASON + spot.id;
      if (gap <= MARKER_SHOW_M) markers.push({ id, kind: 'activity', at: spot.at, label: spot.label + ' 상식 퀴즈' });
      if (gap > QUIZ_RADIUS_M || !this.#sameFloor(spot)) continue;
      actions.push({ id, at: spot.at, radius: QUIZ_RADIUS_M, text: () => (this.block() === null ? PROMPT_TEXT : null), act: () => { this.start(spot); } });
    }
    return { markers, actions };
  }

  #sameFloor(spot: QuizSpot): boolean {
    const ground = this.#s.world.ground(spot.at[0], spot.at[1]);
    return ground !== null && Math.abs(ground.y - this.#game!.body.me().position.y) <= FLOOR_M;
  }

  #during(r: QuizRound): Interactable {
    const { x, z } = this.#game!.body.me().position;
    return { id: QUIZ_REASON + 'now', at: [x, z], radius: 1, text: () => (r.phase === 'ask' ? THINKING : this.nextLabel), act: () => { this.next(); } };
  }

  /** What the button on the card and E do after an answer. */
  get nextLabel(): string {
    const r = this.#round;
    return !r || r.phase === 'summary' ? '퀴즈 닫기' : r.index + 1 < r.items.length ? '다음 문항' : '결과 보기';
  }

  start(spot: QuizSpot): boolean {
    if (this.#round || this.block() !== null) return false;
    if (gapTo(this.#game!.body.me().position, spot.at) > QUIZ_RADIUS_M || !this.#sameFloor(spot)) return false;
    const items = drawRound(this.mask, this.#rng).map((question) => ({ question, order: shuffled([0, 1, 2, 3], this.#rng) }));
    this.#round = { spot, items, index: 0, phase: 'ask', picked: null, right: 0, won: 0, answerWon: 0, perfectWon: 0, credits: 0, milestones: [] };
    this.lastClose = null;
    this.revision++;
    cue('page');
    return true;
  }

  /** Keys 1 to 4 and the buttons of the card. Everything is paid here, so closing the card later loses nothing. */
  choose(n: number): boolean {
    const r = this.#round, g = this.#game;
    if (!r || !g || r.phase !== 'ask' || !Number.isInteger(n) || n < 1 || n > 4 || this.block() !== null) return false;
    r.picked = n - 1;
    r.phase = 'answer';
    r.answerWon = 0;
    if (isRight(r)) {
      const { progress } = g.g;
      r.right++;
      r.answerWon = this.#pay(RIGHT_WON, 'right');
      r.won += r.answerWon;
      progress[SOLVED_KEY] = this.mask | (1 << r.items[r.index]!.question.index);
      if (r.right === r.items.length) {
        r.perfectWon = this.#pay(PERFECT_WON, 'perfect');
        r.won += r.perfectWon;
        r.credits = Math.max(0, Math.min(PERFECT_CREDITS, TOTAL_CREDITS - g.g.credits));
        if (r.credits > 0) g.credit(r.credits, QUIZ_REASON + 'perfect');
      }
      this.#reward(r);
      cue('stamp');
      g.save();
    } else cue('error');
    this.revision++;
    return true;
  }

  #reward(r: Mutable<QuizRound>): void {
    const g = this.#game!, { progress } = g.g, solved = this.solvedCount;
    for (const m of MILESTONES) {
      if (solved < m.at || (progress[m.key] ?? 0) > 0) continue;
      progress[m.key] = 1;
      const won = this.#pay(m.won, 'reward' + m.at);
      r.won += won;
      r.milestones = [...r.milestones, m];
      g.voice.toast(m.title, '고대 상식 ' + m.at + '/' + QUESTION_COUNT + '문항 달성. 보너스 ₩' + won.toLocaleString('ko-KR'), 'good', 7);
      cue('receipt');
    }
  }

  /** What really arrived: a lucky day adds a tenth. */
  #pay(amount: number, reason: string): number {
    const g = this.#game!, before = g.g.money;
    g.pay(amount, QUIZ_REASON + reason);
    return g.g.money - before;
  }

  /** From an answer to the next question, from the last one to the result, and from there back to the campus. */
  next(): boolean {
    const r = this.#round;
    if (!r || r.phase === 'ask') return false;
    if (r.phase === 'summary') return this.close('done');
    if (r.index + 1 < r.items.length) {
      r.index++;
      r.picked = null;
      r.answerWon = 0;
      r.phase = 'ask';
    } else r.phase = 'summary';
    this.revision++;
    cue('page');
    return true;
  }

  close(reason: CloseReason = 'closed'): boolean {
    if (!this.#round) return false;
    this.#round = null;
    this.lastClose = reason;
    this.revision++;
    if (reason !== 'reset') cue('back');
    return true;
  }
}
