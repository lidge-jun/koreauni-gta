import { cue } from '../../audio/cues.ts';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { GameEvents } from '../../contracts/events.ts';
import type { HudState } from '../../contracts/hud.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { ahead, offRoute } from '../../ui/waypoint.ts';
import { blockOf, escapeIsTaken, inPhotoView, KeyHold, rivalOf, wrapOffers } from '../anam_delivery_express/guards.ts';
import type { Block as DeliveryBlock, Offers } from '../anam_delivery_express/guards.ts';
import { anamDeliveryOf } from '../anam_delivery_express/module.ts';
import { DriftController } from '../anam_drift_zones/controller.ts';
import { joltOf } from '../combat.ts';
import type { Game } from '../game.ts';
import {
  BEST_STREAK_KEY, comboBonus, comfortTip, countOf, crashLoss, DONE_KEY, EARNED_KEY, FLOOR_M, isTaxiCar, KNOCK_S, landingLoss, LEAVE_S, nextRide, PAY_REASON, RECEIPT_S, STANDS, STOP_RADIUS_M, STOP_SPEED,
  stopOf, TITLE, TITLE_REASON, TITLE_RIDES, TITLE_WON, timeTip,
} from './catalog.ts';
import type { StandId, TaxiRide, TaxiStop } from './catalog.ts';
import type { TaxiSynth } from './synth.ts';

// ---- the drift zones

/**
 * A gate of anam_drift_zones begins a run by itself when a car drives through. With a passenger on board that would throw one game out of the
 * other in the middle of the road, so the gates stay asleep during a ride. The zones offer no look at a running course either: the same hook notes it.
 */
const drifts = new WeakMap<Game, DriftController>();
const riding = new Set<Game>();
let hooks = 0;
let unhook: (() => void) | null = null;
function hookDrift(): () => void {
  if (hooks++ === 0) {
    const before = DriftController.prototype.block;
    let live = true;
    const mine = function (this: DriftController): ReturnType<DriftController['block']> {
      if (live) {
        drifts.set(this.game, this);
        if (this.run === null && riding.has(this.game)) return 'event';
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

// ---- what shuts a ride out

/** Why nobody can get in right now. */
export type Block = DeliveryBlock | 'running' | 'nocar';
export type CancelReason = 'quit' | 'left' | 'photo' | 'menu' | 'downed' | 'mission' | 'pursuit' | 'event' | 'reset';

/** A delivery or a drift course. The delivery job knows nothing of them, so its own list of rivals cannot name them. */
const otherDriving = (s: Services, g: Game): boolean => (anamDeliveryOf(s)?.delivery.active ?? null) !== null || (drifts.get(g)?.run ?? null) !== null;

/** What ends a ride that is under way, or null. The page is asked last, because that costs most. */
function endOf(s: Services, g: Game): CancelReason | null {
  if ((s.entities.get(s.entities.playerId)?.downedS ?? 0) > 0) return 'downed';
  const rival = rivalOf(s, g);
  if (rival !== null) return rival;
  if (otherDriving(s, g)) return 'event';
  if (s.hud.screen !== 'playing') return 'menu';
  return inPhotoView() ? 'photo' : escapeIsTaken(s) ? 'menu' : null;
}

// ---- a ride

export interface TaxiRun {
  readonly ride: TaxiRide;
  readonly from: TaxiStop;
  readonly to: TaxiStop;
  /** The car with the passenger. */ readonly vehicle: EntityId;
  /** Seconds since the doors closed. */ readonly t: number;
  readonly leftS: number;
  /** 100 for a smooth ride, 0 when the passenger has had enough. */ readonly comfort: number;
  /** Seconds that the driver has been out of the car. */ readonly awayS: number;
  /** Metres to go along the road. */ readonly distanceM: number;
  /** Where the road goes on, radians to the right of the nose of the car. */ readonly turn: number;
  /** The car is beside the sign, but still too fast. */ readonly near: boolean;
}
export interface TaxiReceipt {
  readonly ride: TaxiRide;
  readonly to: TaxiStop;
  /** null after an arrival in time. */ readonly failure: 'late' | 'upset' | null;
  readonly base: number; readonly time: number; readonly smooth: number; readonly combo: number;
  /** What really arrived for the ride: a lucky day adds a tenth. */ readonly paid: number;
  /** The same for the title. 0 unless this ride brought it. */ readonly bonus: number;
  readonly streak: number; readonly best: number; readonly done: number;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Prompt = NonNullable<HudState['prompt']>;

const MARKER_SHOW_M = 180;
const HURRY_S = 10;
/** Ticks between two looks at the way. */
const GUIDE_TICKS = 10;
/** The arrow points at the road this far ahead, metres. */
const LOOK_AHEAD_M = 22;
/** Metres beside the way after which a new one is looked for, and seconds between two searches. */
const OFF_WAY_M = 28, SEARCH_S = 2.5;
const DROP_TEXT = '손님 내려 드리기';
const CANCELLED: Readonly<Record<Exclude<CancelReason, 'reset'>, string>> = {
  quit: '손님이 다른 차를 부르기로 했습니다.',
  left: '차를 두고 내려 손님도 내렸습니다.',
  photo: '사진을 찍는 동안 손님이 내렸습니다.',
  menu: '화면을 연 사이 손님이 다른 차로 갈아탔습니다.',
  downed: '기사가 쓰러져 운행을 마쳤습니다.',
  mission: '다른 일이 시작돼 운행을 마쳤습니다.',
  pursuit: '쫓기는 차에서 손님이 내렸습니다.',
  event: '다른 활동을 시작해 운행을 마쳤습니다.',
};

/** Rules and pay of the taxi for one running Game at a time. */
export class TaxiController {
  readonly #s: Services;
  readonly #synth: TaxiSynth;
  readonly #key: KeyHold;
  readonly #offDrift: () => void;
  #game: Game | null = null;
  #offBase: (() => void) | null = null;
  #offRun: (() => void) | null = null;
  #run: Mutable<TaxiRun> | null = null;
  #receipt: TaxiReceipt | null = null;
  #receiptS = 0;
  #streak = 0;
  /** Finished rides since the game was opened, the latest last. */
  #history: string[] = [];
  lastCancel: CancelReason | null = null;
  /** The worst knock of the accident that is going on, and when it began. */
  #knock = { at: -Infinity, loss: 0 };
  #shock = Infinity;
  #way: { route: readonly Vec3[] | null; next: number; waitS: number; ticks: number; readonly goal: { x: number; z: number } } = { route: null, next: 0, waitS: 0, ticks: 0, goal: { x: 0, z: 0 } };
  /** What E does in the car. The HUD holds this very prompt when the player sees it. */
  #offer: { readonly prompt: Prompt; readonly act: () => void } | null = null;
  #open = false;

  constructor(s: Services, synth: TaxiSynth) {
    this.#s = s;
    this.#synth = synth;
    this.#key = new KeyHold(s);
    this.#offDrift = hookDrift();
  }

  // ---- state

  get game(): Game | null { return this.#game; }
  get active(): TaxiRun | null { return this.#run; }
  get receipt(): TaxiReceipt | null { return this.#receipt; }
  /** Seconds that the receipt still stays. */
  get receiptS(): number { return this.#receiptS; }
  get streak(): number { return this.#streak; }
  get doneCount(): number { return countOf(this.#game?.g.progress[DONE_KEY]); }
  get bestStreak(): number { return countOf(this.#game?.g.progress[BEST_STREAK_KEY]); }
  get earned(): number { return countOf(this.#game?.g.progress[EARNED_KEY]); }
  get title(): string | null { return this.doneCount >= TITLE_RIDES ? TITLE : null; }
  /** Passengers wait at the stands. False during a ride and while something else has the attention. */
  get open(): boolean { return this.#open; }

  /** null when a passenger may get in. */
  blocked(): Block | null {
    const s = this.#s, g = this.#game;
    if (this.#run) return 'running';
    const why = blockOf(s, g);
    if (why !== null) return why;
    if (otherDriving(s, g!)) return 'event';
    if (escapeIsTaken(s)) return 'menu';
    return this.#car() ? null : 'nocar';
  }
  /** The passenger who waits at a stand. */
  offerAt(id: StandId): TaxiRide { return nextRide(id, this.#s.environment.clockMinutes, this.#history, this.doneCount); }

  // ---- the running game

  attach(game: Game): void {
    if (this.#game === game) return;
    this.detach();
    this.#game = game;
    this.#offBase = wrapOffers(game, (before) => {
      const base = before();
      return { markers: [...base.markers, ...this.#standMarkers()], actions: base.actions };
    });
  }
  detach(): void {
    this.cancel('reset');
    this.#offBase?.();
    this.#offBase = null;
    this.#game = this.#offer = this.#receipt = null;
    this.#receiptS = this.#streak = 0;
    this.#history = [];
    this.#open = this.#key.on = false;
  }
  dispose(): void {
    this.detach();
    this.#key.dispose();
    this.#offDrift();
  }

  // ---- a tick

  /** Phase 'script', before the player module reads E. */
  tick(dt: number): void {
    const g = this.#game, s = this.#s, offer = this.#offer;
    if (!g || this.watch() || g.stopped) return;
    this.#receiptS = Math.max(0, this.#receiptS - dt);
    if (this.#receiptS === 0) this.#receipt = null;
    if (offer && s.hud.prompt === offer.prompt && s.input.pressed('interact')) {
      this.#offer = null;
      this.#key.on = true;
      offer.act();
    }
    const run = this.#run;
    if (!run || !this.#seated(run, dt)) return;
    this.#landing(run);
    if (this.#run !== run) return;
    const before = run.leftS;
    run.t += dt;
    run.leftS = Math.max(0, before - dt);
    if (run.leftS === 0) this.#fail('late');
    else if (run.leftS < HURRY_S && Math.ceil(run.leftS) !== Math.ceil(before)) this.#synth.hurry();
  }

  /** Ends a ride that something else has pushed aside. True when it did. */
  watch(): boolean {
    const why = this.#run && this.#game ? endOf(this.#s, this.#game) : null;
    return why !== null && this.cancel(why);
  }
  /** The rules of vehicles have read their keys. */
  releaseKey(): void { this.#key.on = false; }

  /** Phase 'resolve', after the Game and the delivery job have written the HUD. */
  resolve(dt: number): void {
    const g = this.#game, s = this.#s;
    if (!g || this.watch() || g.stopped) { this.#offer = null; return; }
    const run = this.#run, why = run ? 'running' : this.blocked(), me = s.entities.get(s.entities.playerId);
    this.#open = why === null || why === 'nocar';
    if (run) this.#guide(run, dt);
    const offer = why === null || run ? this.#carOffer() : null;
    if (offer?.text !== this.#offer?.prompt.text) this.#offer = offer && { prompt: { key: 'E', text: offer.text }, act: offer.act };
    // With a passenger on board E in the car belongs to the taxi: no other job may start from here.
    if (this.#offer && (run !== null || s.hud.prompt === null)) s.hud.prompt = this.#offer.prompt;
    else if (run && me?.vehicle === run.vehicle) s.hud.prompt = null;
  }

  #carOffer(): { text: string; act: () => void } | null {
    const v = this.#car();
    if (!v) return null;
    const run = this.#run;
    if (run) return run.vehicle === v.id && this.#stands(v, run.to) ? { text: DROP_TEXT, act: () => { this.arrive(); } } : null;
    const stand = STANDS.find((q) => this.#stands(v, q));
    if (!stand) return null;
    const ride = this.offerAt(stand.id);
    return { text: '손님 태우기 · ' + ride.passenger + ' → ' + stopOf(ride.to).label, act: () => { this.start(stand.id); } };
  }

  /** The car under the player that can take a passenger. */
  #car(): Readonly<EntityState> | null {
    const { entities } = this.#s, seat = entities.get(entities.playerId)?.vehicle ?? null, v = seat === null ? null : entities.get(seat);
    return v && v.kind === EntityKind.Vehicle && isTaxiCar(v.archetype) ? v : null;
  }
  #beside(v: Readonly<EntityState>, stop: TaxiStop): boolean {
    const { x, y, z } = v.position;
    if (!(Math.hypot(x - stop.at[0], z - stop.at[1]) <= STOP_RADIUS_M)) return false;
    const ground = this.#s.world.ground(stop.at[0], stop.at[1]);
    return ground !== null && Math.abs(ground.y - y) <= FLOOR_M;
  }
  /** Beside the sign and slow enough to open a door. */
  #stands(v: Readonly<EntityState>, stop: TaxiStop): boolean { return Math.hypot(v.velocity.x, v.velocity.z) <= STOP_SPEED && this.#beside(v, stop); }

  #standMarkers(): Offers['markers'] {
    if (!this.#open) return [];
    const { position } = this.#game!.body.me();
    return STANDS.filter((q) => Math.hypot(position.x - q.at[0], position.z - q.at[1]) <= MARKER_SHOW_M).map((q) => ({ id: 'taxi:' + q.id, kind: 'activity' as const, at: q.at, label: '콜택시 승강장 · ' + q.label }));
  }

  // ---- the way

  #guide(run: Mutable<TaxiRun>, dt: number): void {
    const s = this.#s, way = this.#way, v = s.entities.get(run.vehicle);
    if (!v) return;
    const { x, z } = v.position, [tx, tz] = run.to.at;
    run.near = this.#beside(v, run.to);
    way.waitS -= dt;
    if (way.ticks++ % GUIDE_TICKS === 0) {
      if (way.route) way.next = ahead(way.route, x, z, way.next);
      if (way.waitS <= 0 && (!way.route || offRoute(way.route, x, z, way.next) > OFF_WAY_M)) {
        way.route = s.world.route(v.position, { x: tx, y: 0, z: tz }, 'drive');
        way.next = way.route ? ahead(way.route, x, z) : 0;
        way.waitS = SEARCH_S;
      }
      let left = 0, px = x, pz = z, aimed = false;
      for (let i = way.next; way.route && i < way.route.length; i++) {
        const q = way.route[i]!, d = Math.hypot(q.x - px, q.z - pz);
        if (!aimed && left + d >= LOOK_AHEAD_M) {
          const k = d > 0 ? (LOOK_AHEAD_M - left) / d : 0;
          way.goal.x = px + (q.x - px) * k;
          way.goal.z = pz + (q.z - pz) * k;
          aimed = true;
        }
        left += d;
        px = q.x;
        pz = q.z;
      }
      run.distanceM = left + Math.hypot(tx - px, tz - pz);
      if (!aimed) { way.goal.x = tx; way.goal.z = tz; }
    }
    const dx = way.goal.x - x, dz = way.goal.z - z, sin = Math.sin(v.yaw), cos = Math.cos(v.yaw);
    run.turn = Math.atan2(dx * cos - dz * sin, -dx * sin - dz * cos);
    // The small map and the large one draw it. The Game has just cleared it, unless a mission needs it.
    if (s.hud.route === null) s.hud.route = way.route;
  }

  // ---- a ride

  start(id: StandId): boolean {
    const g = this.#game, v = this.#car(), from = STANDS.find((q) => q.id === id);
    if (!g || !v || !from || this.blocked() !== null || !this.#stands(v, from)) return false;
    const ride = this.offerAt(id), to = stopOf(ride.to);
    this.#run = { ride, from, to, vehicle: v.id, t: 0, leftS: ride.limitS, comfort: 100, awayS: 0, distanceM: Math.hypot(to.at[0] - v.position.x, to.at[1] - v.position.z), turn: 0, near: false };
    this.#receipt = this.lastCancel = null;
    this.#receiptS = 0;
    this.#knock = { at: -Infinity, loss: 0 };
    this.#shock = Infinity;
    this.#way = { route: null, next: 0, waitS: 0, ticks: 0, goal: { x: to.at[0], z: to.at[1] } };
    this.#open = false;
    riding.add(g);
    // The outermost layer: only the destination, so that no job, event or bench starts in between.
    this.#offRun = wrapOffers(g, () => ({ markers: [{ id: 'taxi:' + to.id, kind: 'objective', at: to.at, label: '목적지 ' + to.label }], actions: [] }));
    g.voice.quip(ride.passenger, ride.line, 1);
    this.#synth.boarded();
    return true;
  }

  arrive(): boolean {
    const g = this.#game, run = this.#run, v = this.#car();
    if (!g || !run || g.stopped || !v || v.id !== run.vehicle || !this.#stands(v, run.to) || endOf(this.#s, g) !== null) return false;
    const { ride, to, comfort } = run, { progress } = g.g, before = this.doneCount;
    this.#end();
    this.#streak++;
    this.#history = [...this.#history.filter((id) => id !== ride.id), ride.id];
    const base = ride.basePay, time = timeTip(ride, run.leftS), smooth = comfortTip(comfort), combo = comboBonus(this.#streak);
    const paid = this.#pay(g, base + time + smooth + combo, PAY_REASON), done = before + 1, first = before < TITLE_RIDES && done >= TITLE_RIDES, bonus = first ? this.#pay(g, TITLE_WON, TITLE_REASON) : 0;
    const earned = this.earned + paid + bonus, best = Math.max(this.bestStreak, this.#streak);
    progress[DONE_KEY] = done;
    progress[EARNED_KEY] = earned;
    progress[BEST_STREAK_KEY] = best;
    this.#print({ ride, to, failure: null, base, time, smooth, combo, paid, bonus, streak: this.#streak, best, done });
    this.#synth.arrived(this.#streak, comfort >= 100);
    g.voice.quip(ride.passenger, ride.thanks, 1);
    if (first) g.voice.toast(TITLE, '콜택시 ' + TITLE_RIDES + '회 운행 · +₩' + bonus.toLocaleString('ko-KR'), 'good', 8);
    g.save();
    return true;
  }
  #pay(g: Game, amount: number, reason: string): number {
    const before = g.g.money;
    g.pay(amount, reason);
    return g.g.money - before;
  }

  #fail(failure: 'late' | 'upset'): void {
    const { ride, to } = this.#run!;
    this.#end();
    this.#streak = 0;
    this.#print({ ride, to, failure, base: 0, time: 0, smooth: 0, combo: 0, paid: 0, bonus: 0, streak: 0, best: this.bestStreak, done: this.doneCount });
    this.#synth.failed();
  }

  /** Any ride that does not arrive ends the row, whatever the reason. */
  cancel(reason: CancelReason): boolean {
    if (!this.#run) return false;
    this.#end();
    this.#streak = 0;
    this.lastCancel = reason;
    if (reason !== 'reset') {
      this.#game?.voice.toast('운행 취소', CANCELLED[reason], 'info', 4);
      cue('back');
    }
    return true;
  }

  #end(): void {
    const { hud } = this.#s;
    if (hud.route !== null && hud.route === this.#way.route) hud.route = null;
    this.#run = this.#offer = null;
    if (this.#game) riding.delete(this.#game);
    this.#offRun?.();
    this.#offRun = null;
  }
  #print(receipt: TaxiReceipt): void {
    this.#receipt = receipt;
    this.#receiptS = RECEIPT_S;
  }

  // ---- the passenger

  /** False when the ride has ended because the driver is gone. The clock goes on while he is out for a moment. */
  #seated(run: Mutable<TaxiRun>, dt: number): boolean {
    const { entities } = this.#s, seat = entities.get(entities.playerId)?.vehicle ?? null;
    if (seat === run.vehicle) { run.awayS = 0; return true; }
    run.awayS += dt;
    if (seat === null && run.awayS < LEAVE_S && entities.get(run.vehicle) !== null) return true;
    this.cancel('left');
    return false;
  }

  crashed(e: Readonly<GameEvents['vehicle.collided']>): void {
    const run = this.#run, v = run && this.#s.entities.get(run.vehicle);
    if (run && v && (e.vehicle === run.vehicle || e.other === run.vehicle) && v.archetype in ARCHETYPES) this.#take(crashLoss(joltOf(e.impulse, v.archetype)), run);
  }

  /** Hard landings. Nobody reports those. */
  #landing(run: Mutable<TaxiRun>): void {
    const shock = this.#s.physics.vehicle(run.vehicle)?.feel.shock ?? 0, was = this.#shock;
    this.#shock = shock;
    // The shock fades by itself, so only a rising one is new.
    if (shock > was + 0.5) this.#take(landingLoss(shock), run);
  }

  #take(loss: number, run: Mutable<TaxiRun>): void {
    if (run !== this.#run || !(loss > 0)) return;
    const fresh = run.t - this.#knock.at >= KNOCK_S, more = fresh ? loss : loss - this.#knock.loss;
    if (more <= 0) return;
    this.#knock = { at: fresh ? run.t : this.#knock.at, loss };
    run.comfort = Math.max(0, run.comfort - more);
    if (run.comfort === 0) this.#fail('upset');
    else if (fresh) this.#synth.knocked();
  }
}
