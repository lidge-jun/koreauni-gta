import { cue } from '../../audio/cues.ts';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { HudState } from '../../contracts/hud.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { KeyHold, wrapOffers } from '../anam_delivery_express/guards.ts';
import type { Offers } from '../anam_delivery_express/guards.ts';
import { anamDeliveryOf } from '../anam_delivery_express/module.ts';
import { DriftController } from '../anam_drift_zones/controller.ts';
import { anamTaxiOf } from '../anam_taxi_dispatch/module.ts';
import { campusCodexOf } from '../campus_codex/module.ts';
import { campusJobsOf } from '../campus_jobs/module.ts';
import { campusQuizOf } from '../campus_quiz/module.ts';
import { campusRunningClubOf } from '../campus_running_club/module.ts';
import { campusShuttleOf } from '../campus_shuttle_travel/module.ts';
import { campusSportsOf } from '../campus_sports/module.ts';
import { directorOf } from '../dynamic_events/module.ts';
import type { Game } from '../game.ts';
import { kuManagerOf } from '../ku_activities/module.ts';
import { npcInteractionsOf } from '../npc_interactions/module.ts';
import { worldInteractionsOf } from '../world_interactions/module.ts';
import {
  bestKey, bestOf, CIRCUITS, COMPLETE_KEY, COMPLETE_TITLE, COMPLETE_WON, COUNTDOWN_S, EARNED_KEY, earnedOf, HINT_REACH_M, JUMP_M, LEVEL_M, LIMIT_SHARE, OFF_FAR_M, OFF_S, ON_FOOT_TEXT, REASON, RESULT_S, ROOM_M,
  savedStarsOf, STAR_WON, starsKey, starsOf, START_REACH_M, START_SPEED, START_TEXT, tenthsOf, TOTAL_STARS, TURN_TEXT, wonText,
} from './catalog.ts';
import type { Checkpoint, Circuit, Gate, Stars } from './catalog.ts';

// ---- the way

/** A circuit measured along its centreline. */
export interface Course {
  readonly circuit: Circuit;
  /** Metres from the start to every point of the centreline. */
  readonly at: Float64Array;
  /** The same for every checkpoint. */
  readonly checkpointAt: Float64Array;
}

export function courseOf(circuit: Circuit): Course {
  const { points, checkpoints } = circuit, at = new Float64Array(points.length), checkpointAt = new Float64Array(checkpoints.length);
  for (let i = 1; i < points.length; i++) at[i] = at[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  // In order, because the outer loop drives some of its road twice: a checkpoint lies on the first piece behind the one before it that touches it.
  let from = 0;
  checkpoints.forEach(({ at: [x, z] }, n) => {
    let best = Infinity;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, l = at[i]! - at[i - 1]!, k = share(a, points[i]!, x, z), d = Math.hypot(a[0] + (points[i]![0] - a[0]) * k - x, a[1] + (points[i]![1] - a[1]) * k - z);
      if (d < best - 0.5 && at[i - 1]! + l * k > from) { best = d; checkpointAt[n] = at[i - 1]! + l * k; }
    }
    from = checkpointAt[n]!;
  });
  return { circuit, at, checkpointAt };
}

/** Where the point nearest to a place lies between a and b, 0..1. */
function share(a: readonly number[], b: readonly number[], x: number, z: number): number {
  const dx = b[0]! - a[0]!, dz = b[1]! - a[1]!, q = dx * dx + dz * dz;
  return q > 0 ? Math.min(1, Math.max(0, ((x - a[0]!) * dx + (z - a[1]!) * dz) / q)) : 0;
}

/** Metres of the way before the last checkpoint and behind the next one that still belong to a leg. */
const LEG_ROOM_M = 25;

/** Metres from the kerb of the leg that leads to checkpoint 'next', 0 on the road. It makes nothing new. */
export function besideCourse({ circuit: { points }, at, checkpointAt }: Course, next: number, x: number, z: number): number {
  const from = (next === 0 ? 0 : checkpointAt[next - 1]!) - LEG_ROOM_M, to = checkpointAt[next]! + LEG_ROOM_M;
  let least = Infinity;
  for (let i = 1; i < points.length; i++) {
    if (at[i]! < from || at[i - 1]! > to) continue;
    const a = points[i - 1]!, b = points[i]!, k = share(a, b, x, z), ex = a[0] + (b[0] - a[0]) * k - x, ez = a[1] + (b[1] - a[1]) * k - z, d = Math.sqrt(ex * ex + ez * ez) - b[2] / 2;
    if (d < least) least = d;
  }
  return Math.max(0, least);
}

export const COURSES: readonly Course[] = CIRCUITS.map(courseOf);

/** Metres that a place lies ahead of the line of a gate, and to its right. */
const aheadOf = (g: Gate, x: number, z: number): number => -(x - g.at[0]) * Math.sin(g.yaw) - (z - g.at[1]) * Math.cos(g.yaw);
const rightOf = (g: Gate, x: number, z: number): number => (x - g.at[0]) * Math.cos(g.yaw) - (z - g.at[1]) * Math.sin(g.yaw);

// ---- records and pay

export interface CircuitReceipt {
  readonly circuit: Circuit;
  readonly tenths: number;
  /** Stars of this race alone. */
  readonly stars: Stars;
  readonly best: number;
  readonly newBest: boolean;
  /** What really arrived for the stars: a lucky day adds a tenth. */
  readonly paid: number;
  /** The same for the bonus. 0 unless this race brought the twelfth star. */
  readonly bonus: number;
  /** Stars on all circuits together, 0 to 12. */
  readonly total: number;
}

/**
 * Records and rewards. SaveV1.progress is the only memory: that of the running Game, or behind the title, where the Game has not read its save yet,
 * the stored one. Stars and best time are two keys. When they disagree the higher number of stars counts, so that damage to one of them never pays twice.
 */
export class CircuitLedger {
  readonly #s: Pick<Services, 'save'>;
  #game: Game | null = null;
  #stored: Readonly<Record<string, unknown>> = {};

  constructor(s: Pick<Services, 'save'>) { this.#s = s; }

  attach(game: Game): void { this.#game = game; }
  /** Forgets the running game and reads the stored save again. */
  reset(): void {
    this.#game = null;
    const saved = this.#s.save.read();
    this.#stored = saved.status === 'ok' ? { ...saved.save.progress } : {};
  }

  get #progress(): Readonly<Record<string, unknown>> { return this.#game ? this.#game.g.progress : this.#stored; }

  best(circuit: Circuit): number | null { return bestOf(circuit, this.#progress[bestKey(circuit.id)]); }
  stars(circuit: Circuit): Stars { return Math.max(savedStarsOf(this.#progress[starsKey(circuit.id)]), starsOf(circuit, this.best(circuit))) as Stars; }
  get totalStars(): number { return CIRCUITS.reduce((n, c) => n + this.stars(c), 0); }
  get earned(): number { return earnedOf(this.#progress[EARNED_KEY]); }
  /** The bonus for all twelve stars was paid. */
  get crowned(): boolean { return earnedOf(this.#progress[COMPLETE_KEY]) > 0; }

  /** Writes a finished race down, pays for stars that are new and saves the game. Null when no game is running. */
  record(circuit: Circuit, seconds: number): CircuitReceipt | null {
    const game = this.#game;
    if (!game || !Number.isFinite(seconds) || seconds <= 0) return null;
    const { progress } = game.g, tenths = tenthsOf(seconds), before = this.best(circuit), had = this.stars(circuit), stars = starsOf(circuit, tenths), best = before === null ? tenths : Math.min(before, tenths), now = Math.max(had, stars) as Stars;
    progress[bestKey(circuit.id)] = best;
    progress[starsKey(circuit.id)] = now;
    const paid = this.#pay(game, STAR_WON[now] - STAR_WON[had], circuit.id), total = this.totalStars;
    let bonus = 0;
    if (total === TOTAL_STARS && !this.crowned) {
      progress[COMPLETE_KEY] = 1;
      bonus = this.#pay(game, COMPLETE_WON, 'complete');
    }
    progress[EARNED_KEY] = this.earned + paid + bonus;
    game.save();
    return { circuit, tenths, stars, best, newBest: before === null || tenths < before, paid, bonus, total };
  }

  #pay(game: Game, amount: number, what: string): number {
    if (amount <= 0) return 0;
    const before = game.g.money;
    game.pay(amount, REASON + what);
    return game.g.money - before;
  }
}

// ---- the drift zones

/**
 * A gate of anam_drift_zones begins a run by itself when a car drives through, and the winding course leads through one of the zones. That would throw
 * one game out of the other in the middle of a bend, so the gates sleep during a race, as they do for anam_taxi_dispatch. The zones offer no look at a
 * running course either: the same hook notes it, and a course that is already being drifted holds up a start. The module sets it up in init, so that it
 * lies below the one of the taxi and both come off in turn.
 */
const drifts = new WeakMap<Game, DriftController>();
const racing = new Set<Game>();
let hooks = 0;
let unhook: (() => void) | null = null;
export function hookDrift(): () => void {
  if (hooks++ === 0) {
    const before = DriftController.prototype.block;
    let live = true;
    const mine = function (this: DriftController): ReturnType<DriftController['block']> {
      if (live) {
        drifts.set(this.game, this);
        if (this.run === null && racing.has(this.game)) return 'event';
      }
      return before.call(this);
    };
    DriftController.prototype.block = mine;
    unhook = () => {
      live = false;
      if (DriftController.prototype.block === mine) DriftController.prototype.block = before;
    };
  }
  let on = true;
  return () => {
    if (!on) return;
    on = false;
    if (--hooks > 0) return;
    unhook?.();
    unhook = null;
  };
}

// ---- a race

/** Why no race can start, or why one had to end. */
export type Block = 'menu' | 'layer' | 'onfoot' | 'downed' | 'mission' | 'pursuit' | 'event';
export type CancelReason = Block | 'offcourse' | 'moved' | 'timeout' | 'reset';

export interface Race {
  readonly course: Course;
  readonly vehicle: EntityId;
  /** Seconds until the start. The car stands still and the clock waits until it has reached zero. */
  readonly countdownS: number;
  /** Seconds since the start. */
  readonly t: number;
  /** Index of the checkpoint to drive to. */
  readonly next: number;
  /** Seconds that the car has been beside the course. */
  readonly offS: number;
  /** Metres to the next checkpoint as the crow flies, and where it lies, radians to the right of the nose of the car. */
  readonly distanceM: number;
  readonly turn: number;
}
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** A line of help beside a start. */
export interface Notice { readonly circuit: Circuit; readonly text: string }

/** Metres between which a start is marked on the map, and the least for a checkpoint. src/ui lays a disc of its own over markers that are nearer. */
export const MARKER_FROM_M = 55;
const START_MARKER_M = 260;
const WHY: Readonly<Record<Exclude<CancelReason, 'reset'>, string>> = {
  menu: '메뉴를 열어 기록 측정을 중단했습니다', layer: '다른 화면을 열어 기록 측정을 중단했습니다', onfoot: '차에서 내려 기록 측정을 중단했습니다', downed: '넘어져서 기록 측정을 중단했습니다',
  mission: '임무가 시작되어 기록 측정을 중단했습니다', pursuit: '쫓기는 중에는 기록을 잴 수 없습니다', event: '다른 활동이 시작되어 기록 측정을 중단했습니다', offcourse: '코스를 벗어나 기록 측정을 중단했습니다',
  moved: '다른 곳으로 옮겨져 기록 측정을 중단했습니다', timeout: '제한 시간이 지났습니다. 출발선에서 다시 도전할 수 있습니다',
};
const FOOT = CIRCUITS.map((circuit): Notice => ({ circuit, text: ON_FOOT_TEXT }));
const TURN = CIRCUITS.map((circuit): Notice => ({ circuit, text: TURN_TEXT }));
const PROMPTS = CIRCUITS.map((c): NonNullable<HudState['prompt']> => ({ key: 'E', text: START_TEXT + ' · ' + c.name }));

/**
 * Older speed cameras of the sandbox stand on all four courses. They hand out warning points above 50 km/h, and two passes make a chase, so that nobody
 * could finish the outer loop at a speed worth a star. They look away during missions. A race counts as one of those: a camera notes that the car has
 * passed and writes no fine. The six cameras of anam_speed_traps only keep records and go on.
 */
function calmCameras({ sandbox: { traps } }: Game): () => void {
  const before = traps.tick;
  let on = true;
  const mine = (free: boolean): void => { before.call(traps, free && !on); };
  traps.tick = mine;
  return () => {
    on = false;
    if (traps.tick === mine) traps.tick = before;
  };
}

/** The rules of the circuits. It belongs to one running Game. */
export class CircuitController {
  readonly game: Game;
  readonly #s: Services;
  readonly #ledger: CircuitLedger;
  /** A drawer, the photo mode or another layer of the page has the attention. */
  readonly #layer: () => boolean;
  readonly #key: KeyHold;
  readonly #offBase: () => void;
  #offRace: (() => void) | null = null;
  #offCameras: (() => void) | null = null;
  #race: Mutable<Race> | null = null;
  #receipt: CircuitReceipt | null = null;
  #receiptS = 0;
  #lastCancel: CancelReason | null = null;
  #notice: Notice | null = null;
  /** Number of the circuit that E begins, or -1. The HUD holds its very prompt when the player sees it. */
  #offer = -1;
  #x = 0;
  #z = 0;
  /** The way from every checkpoint to the finish, for the map. */
  #ways: readonly (readonly Vec3[])[] = [];

  constructor(s: Services, game: Game, ledger: CircuitLedger, layer: () => boolean) {
    this.#s = s;
    this.game = game;
    this.#ledger = ledger;
    this.#layer = layer;
    this.#key = new KeyHold(s);
    this.#offBase = wrapOffers(game, (before) => {
      const base = before();
      return { markers: [...base.markers, ...this.#startMarkers()], actions: base.actions };
    });
  }

  get race(): Readonly<Race> | null { return this.#race; }
  /** The last result, as long as it is on screen. */
  get receipt(): CircuitReceipt | null { return this.#receipt; }
  get lastCancel(): CancelReason | null { return this.#lastCancel; }
  get notice(): Notice | null { return this.#notice; }

  /** Null when nothing but the road has the attention. During a race it says what has to end it. The page is asked last, because that costs most. */
  block(): Block | null {
    const s = this.#s, g = this.game, me = s.entities.get(s.entities.playerId);
    if (!me || s.hud.screen !== 'playing') return 'menu';
    if (me.downedS > 0) return 'downed';
    if (g.missions.running !== null || g.missions.view || g.missions.result !== null || g.opening.running || g.opening.view || g.perks.busy || s.hud.timer !== null) return 'mission';
    const { state } = s.sim.pursuit;
    if (g.warning.level > 0 || state === 'chasing' || state === 'searching') return 'pursuit';
    const npc = npcInteractionsOf(s);
    // Some events of the street begin by themselves when a car comes near. They hold up a start, but they must not cost a race.
    if ((this.#race === null && (directorOf(s)?.current ?? null) !== null) || (kuManagerOf(s)?.active ?? null) !== null || (campusJobsOf(s)?.jobs.routine ?? null) !== null || (campusSportsOf(s)?.active ?? null) !== null
      || (campusShuttleOf(s)?.phase ?? null) !== null || (campusRunningClubOf(s)?.run ?? null) !== null || (anamDeliveryOf(s)?.delivery.active ?? null) !== null || (anamTaxiOf(s)?.taxi.active ?? null) !== null
      || (drifts.get(g)?.run ?? null) !== null || (npc?.talk.activeSession ?? null) !== null || npc?.indoor.isKaraokeActive === true || worldInteractionsOf(s)?.seats.sitting === true) return 'event';
    if (campusCodexOf(s)?.api.isOpen === true || campusQuizOf(s)?.api.open === true || this.#layer()) return 'layer';
    return this.#ride() ? null : 'onfoot';
  }

  // ---- a tick

  /** Phase 'script', before the player module reads E: with the prompt of a start on screen the key begins a race and nobody leaves the car. */
  script(): void {
    const { hud, input } = this.#s, i = this.#offer;
    if (i < 0 || hud.prompt !== PROMPTS[i] || !input.pressed('interact')) return;
    this.#offer = -1;
    if (this.start(COURSES[i]!)) this.#key.on = true;
  }

  /** Phase 'sim', after the player module has read the keys and before physics moves the car: it waits for the start with its brakes on. */
  hold(): void {
    this.#key.on = false;
    const race = this.#race;
    if (!race || race.countdownS <= 0) return;
    const car = this.#s.physics.vehicle(race.vehicle);
    // The pedal would drive a standing car backwards.
    car?.setInput({ throttle: 0, brake: car.speed > 0.4 ? 1 : 0, steer: 0, handbrake: true });
  }

  /** Phase 'resolve', after physics has moved the car and the Game has written the HUD. */
  resolve(dt: number): void {
    const { hud } = this.#s;
    if (this.#receipt && hud.screen === 'playing' && (this.#receiptS -= dt) <= 0) this.#receipt = null;
    if (this.#race) this.#drive(this.#race, dt);
    this.#look();
    if (this.#race) hud.route ??= this.#ways[this.#race.next] ?? null;
  }

  start(course: Course): boolean {
    const v = this.#ride(), i = COURSES.indexOf(course);
    if (this.#race || !v || i < 0 || this.block() !== null || !this.#stands(v, course.circuit.start) || !this.#faces(v, course.circuit.start)) return false;
    this.#race = { course, vehicle: v.id, countdownS: COUNTDOWN_S, t: 0, next: 0, offS: 0, distanceM: 0, turn: 0 };
    this.#x = v.position.x;
    this.#z = v.position.z;
    this.#aim(this.#race, v);
    this.#receipt = null;
    this.#lastCancel = null;
    this.#notice = null;
    this.#offer = -1;
    this.#ways = this.#lay(course);
    racing.add(this.game);
    this.#offCameras = calmCameras(this.game);
    // The outermost layer: only the next checkpoint, so that no job, bench or street event answers in between.
    this.#offRace = wrapOffers(this.game, () => this.#raceOffers());
    cue('tick');
    return true;
  }

  cancel(reason: CancelReason): boolean {
    const race = this.#race;
    if (!race) return false;
    this.#end();
    this.#lastCancel = reason;
    if (reason !== 'reset') {
      this.game.voice.toast(race.course.circuit.name, WHY[reason], 'info', 4);
      cue('back');
    }
    return true;
  }

  dispose(): void {
    this.cancel('reset');
    this.#receipt = this.#notice = null;
    this.#offer = -1;
    this.#offBase();
    this.#key.dispose();
  }

  // ---- parts

  /** The car, bus or motorcycle under the player. Kick scooters, animals and chairs do not count. */
  #ride(): Readonly<EntityState> | null {
    const { entities } = this.#s, seat = entities.get(entities.playerId)?.vehicle ?? null, v = seat === null ? null : entities.get(seat);
    return v && v.kind === EntityKind.Vehicle && v.archetype !== 'kickboard' && v.archetype in ARCHETYPES ? v : null;
  }

  #level(at: Gate['at'], y: number): boolean {
    const g = this.#s.world.ground(at[0], at[1]);
    return g !== null && Math.abs(g.y - y) <= LEVEL_M;
  }

  /** Slow, on the road and at the line of a start. */
  #stands(v: Readonly<EntityState>, gate: Gate): boolean {
    const { x, y, z } = v.position;
    return Math.abs(aheadOf(gate, x, z)) <= START_REACH_M && Math.abs(rightOf(gate, x, z)) <= gate.width / 2 && Math.hypot(v.velocity.x, v.velocity.z) <= START_SPEED && this.#level(gate.at, y);
  }
  #faces(v: Readonly<EntityState>, gate: Gate): boolean { return Math.cos(v.yaw - gate.yaw) > 0.5; }

  /** What a start offers to whoever stands there: the key in a car, a line of help on foot or the wrong way round. */
  #look(): void {
    const { hud, entities } = this.#s, me = entities.get(entities.playerId);
    this.#offer = -1;
    this.#notice = null;
    if (!me || this.#race) return;
    const { x, z } = me.position, i = CIRCUITS.findIndex(({ start: { at } }) => (x - at[0]) ** 2 + (z - at[1]) ** 2 <= HINT_REACH_M ** 2);
    if (i < 0) return;
    const { start } = CIRCUITS[i]!, why = this.block();
    // A card of its own and no prompt: with a prompt on screen the player module would not let anybody into a car that stands near.
    if (why === 'onfoot') { if (this.#level(start.at, me.position.y)) this.#notice = FOOT[i]!; return; }
    const v = why === null ? this.#ride() : null;
    if (!v || !this.#stands(v, start)) return;
    if (!this.#faces(v, start)) { this.#notice = TURN[i]!; return; }
    if (hud.prompt !== null) return;
    this.#offer = i;
    hud.prompt = PROMPTS[i]!;
  }

  #aim(race: Mutable<Race>, v: Readonly<EntityState>): void {
    const [x, z] = race.course.circuit.checkpoints[race.next]!.at, dx = x - v.position.x, dz = z - v.position.z, sin = Math.sin(v.yaw), cos = Math.cos(v.yaw);
    race.distanceM = Math.hypot(dx, dz);
    race.turn = Math.atan2(dx * cos - dz * sin, -dx * sin - dz * cos);
  }

  #drive(race: Mutable<Race>, dt: number): void {
    const why = this.block();
    if (why !== null) { this.cancel(why); return; }
    const v = this.#ride()!, { x, y, z } = v.position, { course } = race, { checkpoints, starsS } = course.circuit;
    // Not <= JUMP_M would let broken numbers pass.
    if (v.id !== race.vehicle || !(Math.hypot(x - this.#x, z - this.#z) <= JUMP_M)) { this.cancel('moved'); return; }
    this.#x = x;
    this.#z = z;
    if (race.countdownS > 0) { this.#count(race, dt); this.#aim(race, v); return; }
    race.t += dt;
    const to = checkpoints[race.next]!;
    this.#aim(race, v);
    if (race.distanceM <= to.radius && this.#level(to.at, y)) {
      race.next++;
      if (race.next === checkpoints.length) { this.#finish(race); return; }
      cue('snap', race.next);
      this.#aim(race, v);
      return;
    }
    const beside = besideCourse(course, race.next, x, z);
    race.offS = beside > ROOM_M ? race.offS + dt : 0;
    if (beside > ROOM_M + OFF_FAR_M || race.offS > OFF_S) this.cancel('offcourse');
    else if (race.t > starsS[0] * LIMIT_SHARE) this.cancel('timeout');
  }

  #count(race: Mutable<Race>, dt: number): void {
    const before = Math.ceil(race.countdownS - 1e-6);
    race.countdownS -= dt;
    // A rest below a tenth of a tick is rounding.
    if (race.countdownS <= dt * 0.1) {
      race.countdownS = 0;
      cue('stamp');
    } else if (Math.ceil(race.countdownS - 1e-6) < before) cue('tick');
  }

  #finish(race: Race): void {
    this.#end();
    this.#ledger.attach(this.game);
    const receipt = this.#ledger.record(race.course.circuit, race.t);
    if (!receipt) return;
    this.#receipt = receipt;
    this.#receiptS = RESULT_S;
    cue(receipt.stars > 0 ? 'relief' : 'select', receipt.stars);
    if (receipt.bonus > 0) this.game.voice.toast(COMPLETE_TITLE, '네 서킷 모두 별 3개 · ' + wonText(receipt.bonus), 'good', 8);
  }

  #end(): void {
    const { hud } = this.#s;
    if (hud.route !== null && this.#ways.includes(hud.route)) hud.route = null;
    this.#race = null;
    this.#ways = [];
    racing.delete(this.game);
    this.#offRace?.();
    this.#offCameras?.();
    this.#offRace = this.#offCameras = null;
  }

  // ---- the map

  #lay({ circuit: { points, checkpoints }, at, checkpointAt }: Course): readonly (readonly Vec3[])[] {
    const { world } = this.#s, all = points.map(([x, z]): Vec3 => ({ x, y: world.ground(x, z)?.y ?? world.terrainHeight(x, z), z }));
    return checkpoints.map((_, n) => all.filter((_p, i) => n === 0 || at[i]! >= checkpointAt[n - 1]! - 1));
  }

  #startMarkers(): Offers['markers'] {
    const out: Offers['markers'] = [];
    if (this.#race || this.block() !== null) return out;
    const { x, z } = this.game.body.me().position;
    for (const c of CIRCUITS) {
      const d = Math.hypot(c.start.at[0] - x, c.start.at[1] - z);
      if (d >= MARKER_FROM_M && d <= START_MARKER_M) out.push({ id: 'circuit:' + c.id, kind: 'activity', at: c.start.at, label: c.place + ' · ' + c.name });
    }
    return out;
  }

  #raceOffers(): Offers {
    const race = this.#race;
    if (!race || race.distanceM < MARKER_FROM_M) return { markers: [], actions: [] };
    const { checkpoints } = race.course.circuit, to: Checkpoint = checkpoints[race.next]!;
    return { markers: [{ id: 'circuit:next', kind: 'activity', at: to.at, label: '체크포인트 ' + (race.next + 1) + '/' + checkpoints.length + ' · ' + to.name }], actions: [] };
  }
}
