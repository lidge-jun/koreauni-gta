import { cue } from '../../audio/cues.ts';
import type { GameEvents } from '../../contracts/events.ts';
import type { HudState } from '../../contracts/hud.ts';
import type { Services } from '../../contracts/loop.ts';
import { joltOf } from '../combat.ts';
import type { Game } from '../game.ts';
import { gapTo } from '../kit.ts';
import type { Interactable } from '../kit.ts';
import {
  BEST_STREAK_KEY, comboBonus, countOf, crashLoss, DONE_KEY, DROP_RADIUS_M, dropOf, EARNED_KEY, FRAGILE_FACTOR, hubOf, hurtLoss, KNOCK_S, landingLoss,
  nextOrder, PAY_REASON, PICKUP_HUBS, PICKUP_RADIUS_M, RECEIPT_S, SOFT_LANDING_FOOT, SOFT_LANDING_RIDE, speedTip,
} from './catalog.ts';
import type { DeliveryOrder, DropSpot, PickupHub } from './catalog.ts';
import { blockOf, KeyHold, reachTo, rivalOf, sameFloor, wrapOffers } from './guards.ts';
import type { Block, Offers } from './guards.ts';
import type { DeliverySynth } from './synth.ts';

export interface DeliveryRun {
  readonly order: DeliveryOrder;
  readonly hub: PickupHub;
  readonly drop: DropSpot;
  /** Seconds since the pickup. */ readonly t: number;
  readonly leftS: number;
  /** 100 for an untouched bag, 0 for a broken one. */ readonly condition: number;
}
export interface Receipt {
  readonly order: DeliveryOrder;
  readonly drop: DropSpot;
  /** null after a delivery in time. */ readonly failure: 'late' | 'broken' | null;
  readonly base: number; readonly tip: number; readonly combo: number;
  /** What really arrived: a lucky day adds a tenth. */ readonly paid: number;
  readonly streak: number; readonly best: number;
}
export type CancelReason = 'quit' | 'photo' | 'downed' | 'mission' | 'pursuit' | 'event' | 'reset';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Prompt = NonNullable<HudState['prompt']>;

const MARKER_SHOW_M = 180;
const HURRY_S = 10;
const DROP_TEXT = '배달 완료하기';
const CANCELLED: Readonly<Record<Exclude<CancelReason, 'reset'>, string>> = {
  quit: '주문을 가게로 돌려보냈습니다. 배달료는 없습니다.',
  photo: '사진을 찍는 동안 다른 라이더에게 넘어갔습니다.',
  downed: '쓰러지는 바람에 주문이 취소됐습니다.',
  mission: '다른 일이 시작돼 주문을 넘겼습니다.',
  pursuit: '쫓기는 라이더에게는 배달을 맡길 수 없습니다.',
  event: '다른 활동을 시작해 주문을 넘겼습니다.',
};

/** Rules and pay of the delivery job for one running Game at a time. */
export class DeliveryController {
  readonly #s: Services;
  readonly #synth: DeliverySynth;
  readonly #key: KeyHold;
  #game: Game | null = null;
  #offBase: (() => void) | null = null;
  #offRun: (() => void) | null = null;
  #run: Mutable<DeliveryRun> | null = null;
  #receipt: Receipt | null = null;
  #receiptS = 0;
  #streak = 0;
  /** Finished orders since the game was opened, the latest last. */
  #history: string[] = [];
  lastCancel: CancelReason | null = null;
  /** The worst knock of the accident that is going on, and when it began. */
  #knock = { at: -Infinity, loss: 0 };
  #air = { ride: null as number | null, shock: 0, grounded: true };
  /** What E does in a vehicle. The HUD holds this very prompt when the player sees it. */
  #ride: { readonly prompt: Prompt; readonly act: () => void } | null = null;

  constructor(s: Services, synth: DeliverySynth) {
    this.#s = s;
    this.#synth = synth;
    this.#key = new KeyHold(s);
  }

  // ---- state

  get game(): Game | null { return this.#game; }
  get active(): DeliveryRun | null { return this.#run; }
  get receipt(): Receipt | null { return this.#receipt; }
  /** Seconds that the receipt still stays. */
  get receiptS(): number { return this.#receiptS; }
  get streak(): number { return this.#streak; }
  get doneCount(): number { return countOf(this.#game?.g.progress[DONE_KEY]); }
  get bestStreak(): number { return countOf(this.#game?.g.progress[BEST_STREAK_KEY]); }
  get earned(): number { return countOf(this.#game?.g.progress[EARNED_KEY]); }
  /** Metres to the destination as the crow flies, or null without an order. */
  get distanceM(): number | null { return this.#run ? reachTo(this.#s, this.#run.drop.at) : null; }

  /** null when an order may be picked up. */
  blocked(): Block | 'running' | null { return this.#run ? 'running' : blockOf(this.#s, this.#game); }
  /** The order that waits at a pickup place. */
  offerAt(hub: PickupHub): DeliveryOrder { return nextOrder(hub.id, this.#s.environment.clockMinutes, this.#history, this.doneCount); }

  // ---- the running game

  attach(game: Game): void {
    if (this.#game === game) return;
    this.detach();
    this.#game = game;
    this.#offBase = wrapOffers(game, (before) => {
      const base = before(), own = this.#hubOffers();
      return { markers: [...base.markers, ...own.markers], actions: [...base.actions, ...own.actions] };
    });
  }
  detach(): void {
    this.cancel('reset');
    this.#offBase?.();
    this.#offBase = null;
    this.#game = this.#ride = this.#receipt = null;
    this.#receiptS = this.#streak = 0;
    this.#history = [];
    this.#key.on = false;
  }
  dispose(): void {
    this.detach();
    this.#key.dispose();
  }

  // ---- a tick

  /** Phase 'script', before the player module reads E. */
  tick(dt: number): void {
    const g = this.#game, s = this.#s, ride = this.#ride;
    if (!g || g.stopped) return;
    this.#receiptS = Math.max(0, this.#receiptS - dt);
    if (this.#receiptS === 0) this.#receipt = null;
    if (this.watch()) return;
    if (ride && s.hud.prompt === ride.prompt && s.input.pressed('interact')) {
      this.#ride = null;
      this.#key.on = true;
      ride.act();
    }
    const run = this.#run;
    if (!run) return;
    this.#landing(run);
    if (this.#run !== run) return;
    const before = run.leftS;
    run.t += dt;
    run.leftS = Math.max(0, before - dt);
    if (run.leftS === 0) this.#fail('late');
    else if (run.leftS < HURRY_S && Math.ceil(run.leftS) !== Math.ceil(before)) this.#synth.hurry();
  }

  /** Ends a delivery that something else has pushed aside. True when it did. */
  watch(): boolean {
    const why = this.#run && this.#game && !this.#game.stopped ? rivalOf(this.#s, this.#game) : null;
    return why !== null && this.cancel(why);
  }
  /** The rules of vehicles have read their keys. */
  releaseKey(): void { this.#key.on = false; }

  /** Phase 'resolve', after the Game has written the HUD. It offers nothing to somebody in a vehicle, so E is free there. */
  resolve(): void {
    const g = this.#game, s = this.#s;
    if (!g || g.stopped || this.watch()) { this.#ride = null; return; }
    const offer = s.entities.get(s.entities.playerId)?.vehicle != null ? this.#rideOffer() : null;
    if (offer?.text !== this.#ride?.prompt.text) this.#ride = offer && { prompt: { key: 'E', text: offer.text }, act: offer.act };
    if (this.#ride && s.hud.prompt === null) s.hud.prompt = this.#ride.prompt;
  }
  #rideOffer(): { text: string; act: () => void } | null {
    if (this.#run) return this.#atDrop() ? { text: DROP_TEXT, act: () => { this.deliver(); } } : null;
    const hub = this.blocked() === null ? PICKUP_HUBS.find((q) => this.#atHub(q)) : undefined;
    return hub ? { text: this.#invite(hub), act: () => { this.start(hub); } } : null;
  }

  // ---- what E does on foot

  #atHub(hub: PickupHub): boolean { return reachTo(this.#s, hub.at) <= PICKUP_RADIUS_M && sameFloor(this.#s, hub.at); }
  #atDrop(): boolean { return this.#run !== null && reachTo(this.#s, this.#run.drop.at) <= DROP_RADIUS_M && sameFloor(this.#s, this.#run.drop.at); }
  #invite(hub: PickupHub): string { return '배달 픽업 · ' + this.offerAt(hub).menu; }

  #hubOffers(): Offers {
    const markers: Offers['markers'] = [], actions: Interactable[] = [];
    if (this.blocked() !== null) return { markers, actions };
    const { position } = this.#game!.body.me();
    for (const hub of PICKUP_HUBS) {
      const id = 'delivery:' + hub.id;
      if (gapTo(position, hub.at) <= MARKER_SHOW_M) markers.push({ id, kind: 'activity', at: hub.at, label: hub.label });
      if (this.#atHub(hub)) actions.push({ id, at: hub.at, radius: PICKUP_RADIUS_M, text: () => (this.blocked() === null ? this.#invite(hub) : null), act: () => { this.start(hub); } });
    }
    return { markers, actions };
  }
  /** The outermost layer during a delivery: only the destination, so that no job, event or bench starts in between. */
  #runOffers(): Offers {
    const run = this.#run;
    if (!run) return { markers: [], actions: [] };
    const { at, label, id } = run.drop;
    return {
      markers: [{ id: 'delivery:' + id, kind: 'objective', at, label: '배달지 ' + label }],
      actions: this.#atDrop() ? [{ id: 'delivery:drop', at, radius: DROP_RADIUS_M, text: () => DROP_TEXT, act: () => { this.deliver(); } }] : [],
    };
  }

  // ---- a delivery

  start(hub: PickupHub): boolean {
    const g = this.#game;
    if (!g || this.blocked() !== null || !this.#atHub(hub)) return false;
    const order = this.offerAt(hub);
    this.#run = { order, hub: hubOf(order.hubId), drop: dropOf(order.dropId), t: 0, leftS: order.limitS, condition: 100 };
    this.#receipt = this.lastCancel = null;
    this.#receiptS = 0;
    this.#knock = { at: -Infinity, loss: 0 };
    this.#air = { ride: null, shock: Infinity, grounded: true };
    this.#offRun = wrapOffers(g, () => this.#runOffers());
    this.#synth.accepted();
    return true;
  }

  deliver(): boolean {
    const g = this.#game, run = this.#run;
    if (!g || !run || g.stopped || !this.#atDrop() || rivalOf(this.#s, g) !== null) return false;
    const { order, drop } = run, { progress } = g.g;
    this.#end();
    this.#streak++;
    this.#history = [...this.#history.filter((id) => id !== order.id), order.id];
    const base = order.basePay, tip = speedTip(order, run.leftS, run.condition), combo = comboBonus(this.#streak), before = g.g.money;
    g.pay(base + tip + combo, PAY_REASON);
    const paid = g.g.money - before;
    progress[DONE_KEY] = this.doneCount + 1;
    progress[EARNED_KEY] = this.earned + paid;
    progress[BEST_STREAK_KEY] = Math.max(this.bestStreak, this.#streak);
    this.#print({ order, drop, failure: null, base, tip, combo, paid, streak: this.#streak, best: this.bestStreak });
    this.#synth.settled(this.#streak);
    g.save();
    return true;
  }

  #fail(failure: 'late' | 'broken'): void {
    const { order, drop } = this.#run!;
    this.#end();
    this.#streak = 0;
    this.#print({ order, drop, failure, base: 0, tip: 0, combo: 0, paid: 0, streak: 0, best: this.bestStreak });
    this.#synth.failed();
  }

  /** Any order that does not arrive ends the row of deliveries, whatever the reason. */
  cancel(reason: CancelReason): boolean {
    if (!this.#run) return false;
    this.#end();
    this.#streak = 0;
    this.lastCancel = reason;
    if (reason !== 'reset') {
      this.#game?.voice.toast('배달 취소', CANCELLED[reason], 'info', 4);
      cue('back');
    }
    return true;
  }

  #end(): void {
    this.#run = this.#ride = null;
    this.#offRun?.();
    this.#offRun = null;
  }
  #print(receipt: Receipt): void {
    this.#receipt = receipt;
    this.#receiptS = RECEIPT_S;
  }

  // ---- the bag

  hurt(e: Readonly<GameEvents['entity.damaged']>): void {
    const me = this.#s.entities.get(this.#s.entities.playerId);
    // Damage from the own vehicle follows a crash that has counted already.
    if (!this.#run || !me || e.target !== me.id || (e.cause === 'vehicle' && me.vehicle !== null && e.source === me.vehicle)) return;
    this.#take(hurtLoss(e.amount));
  }
  crashed(e: Readonly<GameEvents['vehicle.collided']>): void {
    const { entities } = this.#s, ride = entities.get(entities.playerId)?.vehicle ?? null, v = ride === null ? null : entities.get(ride);
    if (this.#run && v && (e.vehicle === ride || e.other === ride)) this.#take(crashLoss(joltOf(e.impulse, v.archetype)));
  }

  /** Hard landings. Nobody reports those of a vehicle, and on foot only the ones that hurt. */
  #landing(run: DeliveryRun): void {
    const { entities, physics } = this.#s, me = entities.get(entities.playerId)!, was = this.#air;
    if (me.vehicle === null) {
      const c = physics.character(me.id), grounded = c?.grounded ?? true;
      this.#air = { ride: null, shock: 0, grounded };
      if (c && grounded && !was.grounded && was.ride === null) this.#take(landingLoss(c.landingSpeed, SOFT_LANDING_FOOT), run);
      return;
    }
    const shock = (physics.vehicle(me.vehicle) ?? physics.character(me.vehicle))?.feel.shock ?? 0;
    this.#air = { ride: me.vehicle, shock, grounded: true };
    // The shock fades by itself, so only a rising one is new.
    if (was.ride === me.vehicle && shock > was.shock + 0.5) this.#take(landingLoss(shock, SOFT_LANDING_RIDE), run);
  }

  #take(loss: number, run = this.#run as Mutable<DeliveryRun> | null): void {
    if (!run || run !== this.#run || !(loss > 0)) return;
    const full = loss * (run.order.fragile ? FRAGILE_FACTOR : 1), fresh = run.t - this.#knock.at >= KNOCK_S;
    const more = fresh ? full : full - this.#knock.loss;
    if (more <= 0) return;
    this.#knock = { at: fresh ? run.t : this.#knock.at, loss: full };
    run.condition = Math.max(0, run.condition - more);
    if (run.condition === 0) this.#fail('broken');
    else this.#synth.knocked();
  }
}
