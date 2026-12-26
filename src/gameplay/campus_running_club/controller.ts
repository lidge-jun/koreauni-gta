import { campusAnimalsOf } from '../../actors/campus_animals/module.ts';
import { DOG_INTERACT_RADIUS_M } from '../../actors/campus_animals/types.ts';
import { cue } from '../../audio/cues.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { campusCodexOf } from '../campus_codex/module.ts';
import { campusJobsOf } from '../campus_jobs/module.ts';
import { campusShuttleOf } from '../campus_shuttle_travel/module.ts';
import { campusSportsOf } from '../campus_sports/module.ts';
import { directorOf } from '../dynamic_events/module.ts';
import type { Game } from '../game.ts';
import { gapTo, vec } from '../kit.ts';
import type { Interactable, Marker } from '../kit.ts';
import { kuManagerOf } from '../ku_activities/module.ts';
import { npcInteractionsOf } from '../npc_interactions/module.ts';
import { worldInteractionsOf } from '../world_interactions/module.ts';
import {
  ACE_TITLE, CHECKPOINT_RADIUS_M, COMPLETE_KEY, COMPLETE_WON, COUNTDOWN_S, COURSES, FLOOR_M, JUMP_M, LIMIT_SHARE, PROMPT, recordKey, recordOf, RESULT_S, STAR_WON, START_RADIUS_M, starsOf, tenthsOf,
} from './catalog.ts';
import type { Course, CourseId, Spot, Stars } from './catalog.ts';
import type { RunSynth } from './synth.ts';

/** Why no run can start, or why one had to end. */
export type Block = 'menu' | 'vehicle' | 'downed' | 'mission' | 'pursuit' | 'event' | 'layer';
export type CancelReason = Block | 'quit' | 'moved' | 'timeout' | 'reset';

export interface Run {
  readonly course: Course;
  /** Seconds until the start. The clock runs once it has reached zero. */
  countdownS: number;
  /** Seconds since the start. */
  t: number;
  /** Index of the checkpoint to run to. */
  next: number;
}

export interface RunReceipt {
  readonly course: Course;
  readonly tenths: number;
  readonly stars: Stars;
  readonly best: number;
  readonly newBest: boolean;
  /** What really arrived for the stars: a lucky day adds a tenth. */
  readonly paid: number;
  /** The same for the bonus. 0 unless this run brought the ninth star. */
  readonly bonus: number;
  /** Stars on all courses together, 0 to 9. */
  readonly total: number;
}

type Offers = { markers: Marker[]; actions: Interactable[] };

const REASON = 'runclub:';
/** Metres between which a start is marked on the map, and the least for a checkpoint. src/ui lays a disc of its own over markers that are nearer; there the rings of this module show the place. */
export const MARKER_FROM_M = 55;
const START_MARKER_M = 160;
/** Fills the place of E during the countdown, so that nobody nearby answers. It never reaches the screen. */
const BUSY = '출발 준비';
const WHY: Readonly<Record<Exclude<CancelReason, 'reset'>, string>> = {
  menu: '메뉴를 열어 기록 측정을 중단했습니다', vehicle: '탈것에 올라 기록 측정을 중단했습니다', downed: '넘어져서 기록 측정을 중단했습니다', mission: '임무가 시작되어 기록 측정을 중단했습니다',
  pursuit: '쫓기는 중에는 기록을 잴 수 없습니다', event: '다른 활동이 시작되어 기록 측정을 중단했습니다', layer: '다른 화면을 열어 기록 측정을 중단했습니다', quit: '포기했습니다. 출발 지점에서 다시 도전할 수 있습니다',
  moved: '코스를 벗어나 기록 측정을 중단했습니다', timeout: '제한 시간이 지났습니다',
};

/** The rules of the time trials. It belongs to one running Game. */
export class RunController {
  readonly game: Game;
  readonly #s: Services;
  readonly #synth: RunSynth;
  /** A drawer, the photo mode or another layer of the page has the attention. */
  readonly #layer: () => boolean;
  readonly #releaseBase: () => void;
  #releaseRun: (() => void) | null = null;
  #run: Run | null = null;
  #receipt: RunReceipt | null = null;
  #receiptS = 0;
  #lastCancel: CancelReason | null = null;
  #held = false;
  #x = 0;
  #z = 0;
  /** The way to every checkpoint of the running course, for the map. */
  #legs: (readonly Vec3[] | null)[] = [];

  constructor(s: Services, game: Game, synth: RunSynth, layer: () => boolean) {
    this.#s = s;
    this.game = game;
    this.#synth = synth;
    this.#layer = layer;
    this.#releaseBase = this.#wrap((before) => {
      const base = before(), mine = this.#offers(base.actions);
      return { markers: [...base.markers, ...mine.markers], actions: [...base.actions, ...mine.actions] };
    });
  }

  get run(): Readonly<Run> | null { return this.#run; }
  /** The last result, as long as it is on screen. */
  get receipt(): RunReceipt | null { return this.#receipt; }
  get lastCancel(): CancelReason | null { return this.#lastCancel; }
  best(id: CourseId): number | null { return recordOf(this.game.g.progress[recordKey(id)]); }
  get totalStars(): number {
    let n = 0;
    for (const c of COURSES) n += starsOf(c, this.best(c.id));
    return n;
  }

  /** The course whose start is within reach of the player, on the same floor. */
  get here(): Course | null {
    const { position: p } = this.game.body.me();
    return COURSES.find((c) => gapTo(p, c.start) <= START_RADIUS_M && this.#level(c.start, p.y)) ?? null;
  }

  /** null when the player is on foot and nothing else has the attention. During a run it says what has to end it. */
  block(): Block | null {
    const s = this.#s, g = this.game, me = s.entities.get(s.entities.playerId);
    if (!me || s.hud.screen !== 'playing') return 'menu';
    if (me.vehicle !== null) return 'vehicle';
    if (me.downedS > 0) return 'downed';
    if (g.missions.running !== null || g.missions.result !== null || g.opening.running || g.perks.busy) return 'mission';
    const { state } = s.sim.pursuit;
    if (g.warning.level > 0 || state === 'chasing' || state === 'searching') return 'pursuit';
    const npc = npcInteractionsOf(s);
    // Some events of the street begin by themselves when somebody runs past. They hold up a start, but they must not cost a run.
    if ((this.#run === null && (directorOf(s)?.current ?? null) !== null) || (kuManagerOf(s)?.active ?? null) !== null || (campusJobsOf(s)?.jobs.routine ?? null) !== null || (campusSportsOf(s)?.active ?? null) !== null
      || (campusShuttleOf(s)?.phase ?? null) !== null || (npc?.talk.activeSession ?? null) !== null || npc?.indoor.isKaraokeActive === true || worldInteractionsOf(s)?.seats.sitting === true) return 'event';
    return campusCodexOf(s)?.api.isOpen === true || this.#layer() ? 'layer' : null;
  }

  // ---- a run

  start(course: Course): boolean {
    const { body } = this.game;
    if (this.#run || body.frozen || this.block() !== null) return false;
    body.freeze();
    this.#held = body.frozen;
    if (!this.#held) return false;
    const { x, z } = body.me().position;
    this.#x = x;
    this.#z = z;
    this.#legs = course.checkpoints.map((c, i) => this.#s.world.route(vec(i === 0 ? course.start : course.checkpoints[i - 1]!.at), vec(c.at), 'walk'));
    this.#run = { course, countdownS: COUNTDOWN_S, t: 0, next: 0 };
    this.#receipt = null;
    this.#lastCancel = null;
    // The outermost layer during a run: no bench, stall, shuttle or street event answers E on the way.
    this.#releaseRun = this.#wrap(() => this.#runOffers());
    this.#synth.count();
    return true;
  }

  cancel(reason: CancelReason): boolean {
    const run = this.#run;
    if (!run) return false;
    this.#release();
    this.#lastCancel = reason;
    if (reason !== 'reset') {
      this.game.voice.toast(run.course.name, WHY[reason], 'info', 4);
      cue('back');
    }
    return true;
  }

  tick(dt: number): void {
    if (this.#receipt && this.#s.hud.screen === 'playing' && (this.#receiptS -= dt) <= 0) this.#receipt = null;
    const run = this.#run;
    if (!run) return;
    const why = this.block();
    if (why !== null) { this.cancel(why); return; }
    const { body, sandbox } = this.game, { x, y, z } = body.me().position;
    if (Math.hypot(x - this.#x, z - this.#z) > JUMP_M) { this.cancel('moved'); return; }
    this.#x = x;
    this.#z = z;
    if (run.countdownS > 0) {
      // Standing still must not count as time in the air for the tricks of free play.
      sandbox.stunts.reset();
      this.#count(run, dt);
      return;
    }
    run.t += dt;
    if (run.t > run.course.bronzeS * LIMIT_SHARE) { this.cancel('timeout'); return; }
    const to = run.course.checkpoints[run.next]!;
    if (Math.hypot(x - to.at[0], z - to.at[1]) > CHECKPOINT_RADIUS_M || !this.#level(to.at, y)) return;
    run.next++;
    if (run.next === run.course.checkpoints.length) this.#finish(run);
    else this.#synth.pass(run.next, run.course.checkpoints.length);
  }

  // ---- the HUD

  /** Before the player module reads E: with no prompt on screen it would get into a car that stands near. */
  input(): void {
    if (this.#run && this.#run.countdownS > 0) this.#s.hud.prompt = { key: 'E', text: BUSY };
  }
  /** After the Game has written the HUD. */
  resolve(): void {
    const { hud } = this.#s;
    if (hud.prompt?.text === BUSY) hud.prompt = null;
    const run = this.#run;
    if (!run) return;
    // Somebody may have got into a car or into trouble during this very tick.
    const why = this.block();
    if (why !== null) { this.cancel(why); return; }
    hud.route ??= this.#legs[run.next] ?? null;
  }

  dispose(): void {
    this.cancel('reset');
    this.#receipt = null;
    this.#releaseBase();
  }

  // ---- parts

  #level(at: Spot, y: number): boolean {
    const g = this.#s.world.ground(at[0], at[1]);
    return g !== null && Math.abs(g.y - y) <= FLOOR_M;
  }

  #count(run: Run, dt: number): void {
    const before = Math.ceil(run.countdownS - 1e-6);
    run.countdownS -= dt;
    // A rest below a tenth of a tick is rounding.
    if (run.countdownS <= dt * 0.1) {
      run.countdownS = 0;
      this.#unfreeze();
      this.#synth.go();
    } else if (Math.ceil(run.countdownS - 1e-6) < before) this.#synth.count();
  }

  #finish(run: Run): void {
    const { course } = run, g = this.game, { progress } = g.g, key = recordKey(course.id);
    this.#release();
    const tenths = tenthsOf(run.t), before = this.best(course.id), best = before === null ? tenths : Math.min(before, tenths), newBest = best !== before, stars = starsOf(course, tenths);
    progress[key] = best;
    const paid = this.#pay(STAR_WON[starsOf(course, best)] - STAR_WON[starsOf(course, before)], course.id), total = this.totalStars;
    let bonus = 0;
    if (total === COURSES.length * 3 && progress[COMPLETE_KEY] !== 1) {
      progress[COMPLETE_KEY] = 1;
      bonus = this.#pay(COMPLETE_WON, 'complete');
      g.voice.toast(ACE_TITLE, '세 코스 모두 별 3개 · +₩' + bonus.toLocaleString('ko-KR'), 'good', 8);
    }
    this.#receipt = { course, tenths, stars, best, newBest, paid, bonus, total };
    this.#receiptS = RESULT_S;
    this.#synth.finish(stars);
    g.save();
  }

  #pay(amount: number, what: string): number {
    if (amount <= 0) return 0;
    const before = this.game.g.money;
    this.game.pay(amount, REASON + what);
    return this.game.g.money - before;
  }

  #unfreeze(): void {
    if (!this.#held) return;
    this.#held = false;
    // begin() of a mission lets go of the player and gives it a stage. Whatever holds the player after that belongs to the mission.
    if (this.game.missions.stage !== null) return;
    if (this.#s.entities.get(this.#s.entities.playerId)) this.game.body.unfreeze();
  }

  #release(): void {
    this.#run = null;
    this.#legs = [];
    this.#releaseRun?.();
    this.#releaseRun = null;
    this.#unfreeze();
  }

  /** Puts a layer around sandbox.offers. Another module may wrap it again, so a layer that ends below others only passes through. */
  #wrap(layer: (before: () => Offers) => Offers): () => void {
    const { sandbox } = this.game, before = sandbox.offers;
    let on = true;
    const mine = (): Offers => (on ? layer(() => before.call(sandbox)) : before.call(sandbox));
    sandbox.offers = mine;
    return () => {
      on = false;
      if (sandbox.offers === mine) sandbox.offers = before;
    };
  }

  /** The starts step back when anything else is offered on the same spot, or when a dog would answer the same key. */
  #offers(others: readonly Interactable[]): Offers {
    const out: Offers = { markers: [], actions: [] };
    if (this.#run || this.game.body.frozen || this.block() !== null) return out;
    const { position: p } = this.game.body.me();
    for (const c of COURSES) if (gapTo(p, c.start) >= MARKER_FROM_M && gapTo(p, c.start) <= START_MARKER_M) out.markers.push({ id: 'runclub:' + c.id, kind: 'activity', at: c.start, label: c.place + ' 러닝 크루' });
    const course = this.here;
    if (!course || others.some((a) => gapTo(p, a.at) < a.radius && a.text() !== null)) return out;
    if (campusAnimalsOf(this.#s)?.dogs().some((d) => Math.hypot(d.position.x - p.x, d.position.z - p.z) <= DOG_INTERACT_RADIUS_M)) return out;
    // The Game asks for less than the radius; the start answers at the full three metres too.
    out.actions.push({ id: 'runclub:' + course.id, at: course.start, radius: START_RADIUS_M + 1e-6, text: () => PROMPT, act: () => { this.start(course); } });
    return out;
  }

  #runOffers(): Offers {
    const run = this.#run;
    if (!run) return { markers: [], actions: [] };
    const { course: { checkpoints }, next } = run, to = checkpoints[next]!;
    if (gapTo(this.game.body.me().position, to.at) < MARKER_FROM_M) return { markers: [], actions: [] };
    return { markers: [{ id: 'runclub:next', kind: 'activity', at: to.at, label: '체크포인트 ' + (next + 1) + '/' + checkpoints.length + ' · ' + to.name }], actions: [] };
  }
}
