import { cue } from '../../audio/cues.ts';
import type { Services } from '../../contracts/loop.ts';
import { campusJobsOf } from '../campus_jobs/module.ts';
import { directorOf } from '../dynamic_events/module.ts';
import type { Game } from '../game.ts';
import { gapTo } from '../kit.ts';
import type { Interactable, Marker } from '../kit.ts';
import { kuManagerOf } from '../ku_activities/module.ts';
import { npcInteractionsOf } from '../npc_interactions/module.ts';
import { worldInteractionsOf } from '../world_interactions/module.ts';
import { ALL3_BONUS_WON, ALL3_KEY, ALL3_TITLE, betterOf, SPORT_SPOTS, SPORTS_REASON, SPRINT, spotOf } from './catalog.ts';
import type { SportKind } from './catalog.ts';
import { HoopsChallenge, SprintChallenge, StairsChallenge } from './challenges.ts';
import type { Challenge, ChallengeResult } from './challenges.ts';
import type { SportsSynth } from './synth.ts';

/** Why a challenge cannot start or has to end. */
export type Block = 'menu' | 'mission' | 'event' | 'pursuit' | 'vehicle' | 'downed' | 'held';
export type CancelReason = Block | 'quit' | 'reset';
export interface SportReceipt {
  readonly kind: SportKind;
  readonly ok: boolean;
  /** What really arrived: a lucky day adds a tenth. */ readonly won: number;
  readonly record: number;
  /** Best value after this run, 0 without one. */ readonly best: number;
  readonly newBest: boolean;
  /** The bonus for all three was paid with this run. */ readonly all3: boolean;
}
type Offers = { markers: Marker[]; actions: Interactable[] };

const MARKER_SHOW_M = 180;
const FLOOR_M = 2.4;
/** The press that started a challenge must not end it. */
const QUIT_LOCK_S = 0.6;
const won = (n: number): string => `${n.toLocaleString('ko-KR')}원`;
const within = (offers: readonly Interactable[], p: { x: number; z: number }): boolean =>
  offers.some((a) => gapTo(p, a.at) < a.radius && a.text() !== null);

/** Runs one challenge at a time for one Game and keeps out of the way of everything else. */
export class SportsController {
  receipt: SportReceipt | null = null;
  lastCancel: CancelReason | null = null;
  private run: Challenge | null = null;
  private runS = 0;
  private froze = false;
  private releaseOffers: (() => void) | null = null;
  private readonly releaseBase: () => void;
  private readonly s: Services;
  private readonly g: Game;
  private readonly synth: SportsSynth;
  private readonly random: () => number;

  constructor(s: Services, g: Game, synth: SportsSynth, random: () => number) {
    this.s = s;
    this.g = g;
    this.synth = synth;
    this.random = random;
    this.releaseBase = this.wrap((before) => {
      const base = before();
      const mine = this.offers(base.actions);
      return { markers: [...base.markers, ...mine.markers], actions: [...base.actions, ...mine.actions] };
    });
  }

  get active(): Challenge | null { return this.run; }

  /** Puts a layer around sandbox.offers. Another module may wrap it again, so a layer that ends below others only passes through. */
  private wrap(layer: (before: () => Offers) => Offers): () => void {
    const { sandbox } = this.g;
    const before = sandbox.offers;
    let on = true;
    const mine = (): Offers => (on ? layer(() => before.call(sandbox)) : before.call(sandbox));
    sandbox.offers = mine;
    return () => {
      on = false;
      if (sandbox.offers === mine) sandbox.offers = before;
    };
  }

  /** null when a challenge may run. */
  block(): Block | null {
    const { s, g } = this;
    const me = s.entities.get(s.entities.playerId);
    if (!me || g.stopped) return 'menu';
    if (me.vehicle !== null) return 'vehicle';
    if (me.downedS > 0) return 'downed';
    if (g.missions.running !== null || g.missions.result !== null || g.opening.running || g.perks.busy) return 'mission';
    const { state } = s.sim.pursuit;
    if (g.warning.level > 0 || state === 'chasing' || state === 'searching') return 'pursuit';
    if ((directorOf(s)?.current ?? null) !== null || (kuManagerOf(s)?.active ?? null) !== null || (campusJobsOf(s)?.jobs.routine ?? null) !== null) return 'event';
    const npc = npcInteractionsOf(s);
    if ((npc?.talk.activeSession ?? null) !== null || npc?.indoor.isKaraokeActive === true || worldInteractionsOf(s)?.seats.sitting === true) return 'event';
    return null;
  }
  canStart(): Block | 'running' | null {
    if (this.run) return 'running';
    return this.block() ?? (this.g.body.frozen ? 'held' : null);
  }

  start(kind: SportKind): boolean {
    if (this.canStart() !== null) return false;
    const { g, synth } = this;
    this.run = kind === 'hoops' ? new HoopsChallenge(this.random, synth) : kind === 'sprint' ? new SprintChallenge(synth) : new StairsChallenge(synth);
    this.runS = 0;
    this.receipt = null;
    this.lastCancel = null;
    if (this.run.standing) {
      g.body.freeze();
      this.froze = g.body.frozen;
    }
    // The outermost layer while the challenge runs: E belongs to it, and no bench, shop or event answers.
    this.releaseOffers = this.wrap(() => this.runOffers());
    cue('offer');
    return true;
  }

  private release(): void {
    this.run = null;
    this.releaseOffers?.();
    this.releaseOffers = null;
    if (!this.froze) return;
    this.froze = false;
    // begin() of a mission lets go of the player and gives it a stage. Whatever holds the player after that belongs to the mission.
    if (this.g.missions.stage !== null) return;
    if (this.s.entities.get(this.s.entities.playerId)) this.g.body.unfreeze();
  }

  cancel(reason: CancelReason): boolean {
    const { run } = this;
    if (!run) return false;
    this.release();
    this.lastCancel = reason;
    if (reason !== 'reset') {
      this.g.voice.toast(spotOf(run.kind).title, '도전을 중단했습니다', 'info', 3);
      cue('back');
    }
    return true;
  }

  tick(dt: number): void {
    const { run, s, g } = this;
    if (!run) return;
    const why = this.block();
    // Behind a menu the rules stand still, like everywhere else in the game.
    if (why === 'menu') return;
    if (why !== null) { this.cancel(why); return; }
    this.runS += dt;
    // Standing still must not count as time in the air for the tricks of free play.
    if (this.froze) g.sandbox.stunts.reset();
    const me = g.body.me();
    const ground = s.world.ground(me.position.x, me.position.z, me.position.y + 0.5);
    const result = run.tick(dt, {
      shoot: s.input.pressed('jump'),
      left: s.input.pressed('moveLeft'),
      right: s.input.pressed('moveRight'),
      x: me.position.x,
      z: me.position.z,
      height: ground ? me.position.y - ground.y : 0,
    });
    if (result) this.finish(run, result);
  }

  private pay(amount: number, reason: string): number {
    const before = this.g.g.money;
    this.g.pay(amount, SPORTS_REASON + reason);
    return this.g.g.money - before;
  }

  private finish(run: Challenge, result: ChallengeResult): void {
    const { g, synth } = this;
    const spot = spotOf(run.kind);
    const { progress } = g.g;
    this.release();
    const before = progress[spot.progressKey];
    if (!result.ok) {
      this.receipt = { kind: run.kind, ok: false, won: 0, record: result.record, best: before ?? 0, newBest: false, all3: false };
      g.voice.toast(spot.title, `${result.summary} · 다시 도전해 보세요`, 'bad', 5);
      synth.failed();
      return;
    }
    const best = betterOf(run.kind, before, result.record);
    const newBest = best !== before;
    progress[spot.progressKey] = best;
    const paid = this.pay(result.won, run.kind);
    g.voice.toast(spot.title, `${result.summary} · +${won(paid)}${newBest ? ' · 최고 기록' : ''}`, 'good', 6);
    // Every record is above zero as soon as its challenge was cleared once.
    const all3 = !((progress[ALL3_KEY] ?? 0) > 0) && SPORT_SPOTS.every((q) => (progress[q.progressKey] ?? 0) > 0);
    if (all3) {
      progress[ALL3_KEY] = 1;
      const bonus = this.pay(ALL3_BONUS_WON, 'all3');
      g.voice.toast(ALL3_TITLE, `캠퍼스 스포츠 3종을 모두 해냈습니다 · +${won(bonus)}`, 'good', 8);
    }
    this.receipt = { kind: run.kind, ok: true, won: paid, record: result.record, best, newBest, all3 };
    synth.cleared();
    g.save();
  }

  /** The three places. They step back when anything else is offered on the same spot. */
  private offers(others: readonly Interactable[]): Offers {
    const markers: Marker[] = [];
    const actions: Interactable[] = [];
    if (this.canStart() !== null) return { markers, actions };
    const { position } = this.g.body.me();
    for (const spot of SPORT_SPOTS) {
      const gap = gapTo(position, spot.at);
      if (gap <= MARKER_SHOW_M) markers.push({ id: `campus_sports:${spot.kind}`, kind: 'activity', at: spot.at, label: `${spot.place} ${spot.title}` });
      if (gap >= spot.radius || within(others, position)) continue;
      const ground = this.s.world.ground(spot.at[0], spot.at[1]);
      if (!ground || Math.abs(ground.y - position.y) > FLOOR_M) continue;
      actions.push({
        id: `campus_sports:${spot.kind}`,
        at: spot.at,
        radius: spot.radius,
        text: () => (this.canStart() === null ? spot.offer : null),
        act: () => { this.start(spot.kind); },
      });
    }
    return { markers, actions };
  }

  /** While a challenge runs E gives up, unless a mission, a shop or a friend stands right here and asks first. */
  private runOffers(): Offers {
    const { run, g } = this;
    if (!run) return { markers: [], actions: [] };
    const { x, z } = g.body.me().position;
    const asked = (): boolean => within([...g.missions.offers().actions, ...g.town.offers().actions, ...g.perks.offers().actions], { x, z });
    const quit: Interactable = {
      id: 'campus_sports:quit',
      at: [x, z],
      radius: 1,
      text: () => (asked() ? null : '도전 그만두기'),
      act: () => { if (this.runS > QUIT_LOCK_S) this.cancel('quit'); },
    };
    const markers: Marker[] = run instanceof SprintChallenge && run.next < SPRINT.rings.length
      ? [{ id: 'campus_sports:ring', kind: 'activity', at: SPRINT.rings[run.next]!, label: `링 ${run.next + 1}/${SPRINT.rings.length}` }]
      : [];
    return { markers, actions: [quit] };
  }

  dispose(): void {
    this.cancel('reset');
    this.releaseBase();
  }
}
