import { cue } from '../../audio/cues.ts';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import type { VehicleController } from '../../contracts/physics.ts';
import { anamDeliveryOf } from '../anam_delivery_express/module.ts';
import { anamTaxiOf } from '../anam_taxi_dispatch/module.ts';
import { campusCodexOf } from '../campus_codex/module.ts';
import { campusJobsOf } from '../campus_jobs/module.ts';
import { campusQuizOf } from '../campus_quiz/module.ts';
import { campusShuttleOf } from '../campus_shuttle_travel/module.ts';
import { campusSportsOf } from '../campus_sports/module.ts';
import { directorOf } from '../dynamic_events/module.ts';
import type { Game } from '../game.ts';
import { kuManagerOf } from '../ku_activities/module.ts';
import { npcInteractionsOf } from '../npc_interactions/module.ts';
import { worldInteractionsOf } from '../world_interactions/module.ts';
import { COMPLETE_TITLE, decimetres, goalDm, JUMP_COUNT, RAMP_LENGTH_M, RAMP_WIDTH_M, RESULT_S } from './catalog.ts';
import type { StuntJump } from './catalog.ts';
import type { FailReason, StuntLedger, StuntReceipt } from './ledger.ts';
import type { Ramp } from './ramp.ts';
import type { StuntSynth } from './synth.ts';

/** Why no jump can count, or why one had to be given up. */
export type Block = 'menu' | 'layer' | 'onfoot' | 'downed' | 'mission' | 'pursuit' | 'event';
export type CancelReason = Exclude<Block, 'onfoot' | 'downed'> | 'reset';

/** No vehicle moves this far in one tick. Something that does was put down elsewhere. */
export const JUMP_M = 4;
/** Part of the deck from which a car can take off: metres before the high edge, because a fast car may hop off the slope, and behind it, where the rear wheels of a bus leave last. */
const TAKEOFF_BEFORE_M = 5.4, TAKEOFF_AFTER_M = 3.4;
/** Metres beside the deck, and above or below it, that still count as being on it. */
const BESIDE_M = 0.4, DECK_GAP_M = 1;
/** m/s below which a car only drops off the edge, and the share of its speed that has to go along the ramp. */
export const TAKEOFF_SPEED = 4;
const AHEAD = 0.7;
/** m/s of level speed lost in one tick that count as a crash, in the air and on the wheels. A landing takes its blow upwards and costs far less. */
export const AIR_CRASH = 1.5;
export const GROUND_CRASH = 3;
/** Radians of roll beyond which the car no longer lands on its wheels. */
export const ROLL_MOST = 1;
/** Seconds in which the car has to find its wheels after the first touch, and how long all of them have to stay down. */
export const SETTLE_S = 2;
export const HOLD_S = 0.12;
export const FLIGHT_MOST_S = 8;
/** Seconds before the next jump can count. */
const REST_S = 0.5;

export interface Flight {
  readonly jump: StuntJump;
  readonly seat: EntityId;
  /** Where the wheels left the ramp. */
  readonly fromX: number;
  readonly fromZ: number;
  readonly speed: number;
  /** Seconds in the air. */
  airS: number;
  /** Metres on the ground plane. Both stand still after the first touch. */
  distance: number;
  landed: boolean;
}

const WHY: Readonly<Record<Exclude<CancelReason, 'reset'>, string>> = {
  menu: '메뉴를 열어 점프 측정을 중단했습니다', layer: '다른 화면을 열어 점프 측정을 중단했습니다', mission: '임무가 시작되어 점프 측정을 중단했습니다', pursuit: '쫓기는 중에는 점프를 잴 수 없습니다', event: '다른 활동이 시작되어 점프 측정을 중단했습니다',
};

/** The rules of the stunt jumps. It belongs to one running Game. A tick between two jumps makes no objects. */
export class StuntController {
  readonly game: Game;
  readonly #s: Services;
  readonly #ramps: readonly Ramp[];
  readonly #ledger: StuntLedger;
  readonly #synth: StuntSynth;
  /** A drawer, the photo mode or another layer of the page has the attention. */
  readonly #layer: () => boolean;
  #flight: Flight | null = null;
  #receipt: StuntReceipt | null = null;
  #receiptS = 0;
  #lastCancel: CancelReason | null = null;
  /** The vehicle of the last tick, where it was and how fast. */
  #seat: EntityId | null = null;
  #x = 0;
  #z = 0;
  #vx = 0;
  #vz = 0;
  /** The ramp that the wheels touched last, or -1, and where that was. */
  #edge = -1;
  #edgeX = 0;
  #edgeZ = 0;
  #restS = 0;
  #settleS = 0;
  #holdS = 0;

  constructor(s: Services, game: Game, ramps: readonly Ramp[], ledger: StuntLedger, synth: StuntSynth, layer: () => boolean) {
    this.#s = s;
    this.game = game;
    this.#ramps = ramps;
    this.#ledger = ledger;
    this.#synth = synth;
    this.#layer = layer;
  }

  get flight(): Readonly<Flight> | null { return this.#flight; }
  /** The last result, as long as it is on screen. */
  get receipt(): StuntReceipt | null { return this.#receipt; }
  get lastCancel(): CancelReason | null { return this.#lastCancel; }

  /** Null when nothing but the road has the attention. During a flight it says what has to end it. */
  block(): Block | null {
    const s = this.#s, g = this.game, me = s.entities.get(s.entities.playerId);
    if (!me || s.hud.screen !== 'playing') return 'menu';
    if (me.downedS > 0) return 'downed';
    if (g.missions.running !== null || g.missions.view || g.missions.result !== null || g.opening.running || g.opening.view || g.perks.busy || s.hud.timer !== null) return 'mission';
    const { state } = s.sim.pursuit;
    if (g.warning.level > 0 || state === 'chasing' || state === 'searching') return 'pursuit';
    const npc = npcInteractionsOf(s);
    // Some events of the street begin by themselves when a car comes near. They hold up a start, but they must not cost a flight.
    if ((this.#flight === null && (directorOf(s)?.current ?? null) !== null) || (kuManagerOf(s)?.active ?? null) !== null || (campusJobsOf(s)?.jobs.routine ?? null) !== null || (campusSportsOf(s)?.active ?? null) !== null
      || (campusShuttleOf(s)?.phase ?? null) !== null || (anamDeliveryOf(s)?.delivery.active ?? null) !== null || (anamTaxiOf(s)?.taxi.active ?? null) !== null || (npc?.talk.activeSession ?? null) !== null || npc?.indoor.isKaraokeActive === true
      || worldInteractionsOf(s)?.seats.sitting === true) return 'event';
    if (campusCodexOf(s)?.api.isOpen === true || campusQuizOf(s)?.api.open === true || this.#layer()) return 'layer';
    return this.#ride() ? null : 'onfoot';
  }

  /** After physics has moved the vehicle, so that place, speed and wheels belong to the same tick. */
  tick(dt: number): void {
    if (this.#s.hud.screen === 'playing') {
      if (this.#receipt && (this.#receiptS -= dt) <= 0) this.#receipt = null;
      this.#restS = Math.max(0, this.#restS - dt);
    }
    const flight = this.#flight;
    if (flight) {
      if ((this.#s.physics.vehicle(flight.seat)?.thrown ?? null) !== null) { this.#fail(flight, 'thrown'); return; }
      const why = this.block();
      if (why === 'onfoot' || why === 'downed') { this.#fail(flight, why); return; }
      if (why !== null) { this.cancel(why); return; }
    }
    const v = this.#ride(), car = v ? this.#s.physics.vehicle(v.id) : null;
    if (!v || !car || !Number.isFinite(v.position.x + v.position.y + v.position.z + v.velocity.x + v.velocity.z + v.yaw)) {
      if (flight) this.#fail(flight, 'moved');
      this.#forget();
      return;
    }
    const { x, z } = v.position, { x: vx, z: vz } = v.velocity, stepX = x - this.#x, stepZ = z - this.#z, same = this.#seat === v.id && stepX * stepX + stepZ * stepZ <= JUMP_M * JUMP_M;
    const lost = Math.sqrt(this.#vx * this.#vx + this.#vz * this.#vz) - Math.sqrt(vx * vx + vz * vz);
    this.#seat = v.id;
    this.#x = x;
    this.#z = z;
    this.#vx = vx;
    this.#vz = vz;
    if (!same) {
      this.#edge = -1;
      if (flight) this.#fail(flight, 'moved');
    } else if (flight) this.#fly(flight, v, car, lost, dt);
    else this.#look(v, car);
  }

  cancel(reason: CancelReason): boolean {
    const flight = this.#flight;
    if (!flight) return false;
    this.#end();
    this.#lastCancel = reason;
    if (reason !== 'reset') {
      this.game.voice.toast(flight.jump.name, WHY[reason], 'info', 4);
      cue('back');
    }
    return true;
  }

  dispose(): void {
    this.cancel('reset');
    this.#receipt = null;
    this.#forget();
  }

  // ---- parts

  #forget(): void { this.#seat = null; this.#edge = -1; }
  #end(): void {
    this.#flight = null;
    this.#forget();
    this.#restS = REST_S;
  }

  /** The car, bus or motorcycle under the player. Kick scooters, animals and chairs do not count. */
  #ride(): Readonly<EntityState> | null {
    const { entities } = this.#s, seat = entities.get(entities.playerId)?.vehicle ?? null, v = seat === null ? null : entities.get(seat);
    return v && v.kind === EntityKind.Vehicle && v.archetype !== 'kickboard' && v.archetype in ARCHETYPES ? v : null;
  }

  /** Number of the ramp whose upper part is below the middle of the car, or -1. */
  #under(v: Readonly<EntityState>): number {
    const { x, y, z } = v.position;
    for (let i = 0; i < JUMP_COUNT; i++) {
      const p = this.#ramps[i]!, ex = x - p.entryX, ez = z - p.entryZ, s = ex * p.dx + ez * p.dz;
      if (s < RAMP_LENGTH_M - TAKEOFF_BEFORE_M || s > RAMP_LENGTH_M + TAKEOFF_AFTER_M || Math.abs(ez * p.dx - ex * p.dz) > RAMP_WIDTH_M / 2 + BESIDE_M) continue;
      const rise = (p.lipY - p.baseY) * Math.min(1, s / RAMP_LENGTH_M);
      if (Math.abs(y - p.baseY - rise) <= DECK_GAP_M) return i;
    }
    return -1;
  }

  #look(v: Readonly<EntityState>, car: VehicleController): void {
    if (car.feel.airS === 0) {
      this.#edge = this.#under(v);
      this.#edgeX = v.position.x;
      this.#edgeZ = v.position.z;
      return;
    }
    if (this.#edge < 0 || car.feel.state !== 'air') return;
    const ramp = this.#ramps[this.#edge]!, { x: vx, z: vz } = v.velocity, speed = Math.sqrt(vx * vx + vz * vz);
    this.#edge = -1;
    if (this.#restS > 0 || speed < TAKEOFF_SPEED || vx * ramp.dx + vz * ramp.dz < speed * AHEAD || this.block() !== null) return;
    this.#flight = { jump: ramp.jump, seat: v.id, fromX: this.#edgeX, fromZ: this.#edgeZ, speed, airS: car.feel.airS, distance: Math.hypot(v.position.x - this.#edgeX, v.position.z - this.#edgeZ), landed: false };
    this.#receipt = null;
    this.#lastCancel = null;
    this.#settleS = this.#holdS = 0;
    this.#synth.takeoff();
  }

  #fly(flight: Flight, v: Readonly<EntityState>, car: VehicleController, lost: number, dt: number): void {
    const { feel, wheels } = car;
    if (feel.state === 'down' || Math.abs(v.roll) > ROLL_MOST) { this.#fail(flight, 'flipped'); return; }
    if (lost > (flight.landed ? GROUND_CRASH : AIR_CRASH)) { this.#fail(flight, 'crash'); return; }
    if (!flight.landed) {
      const ex = v.position.x - flight.fromX, ez = v.position.z - flight.fromZ;
      flight.distance = Math.sqrt(ex * ex + ez * ez);
      if (feel.airS > 0) {
        flight.airS = feel.airS;
        // Something else has hold of the car.
        if (flight.airS > FLIGHT_MOST_S) this.#fail(flight, 'moved');
        return;
      }
      flight.landed = true;
    }
    let down = true;
    for (let i = 0; i < wheels.length; i++) if (!wheels[i]!.contact) down = false;
    this.#holdS = down ? this.#holdS + dt : 0;
    this.#settleS += dt;
    if (this.#holdS >= HOLD_S) this.#finish(flight, decimetres(flight.distance) >= goalDm(flight.jump) ? null : 'short');
    else if (this.#settleS > SETTLE_S) this.#fail(flight, 'flipped');
  }

  #fail(flight: Flight, why: Exclude<FailReason, 'short'>): void { this.#finish(flight, why); }

  #finish(flight: Flight, failure: FailReason | null): void {
    this.#end();
    this.#ledger.attach(this.game);
    const receipt = this.#ledger.record(flight.jump, decimetres(flight.distance), flight.airS, failure);
    if (!receipt) return;
    this.#receipt = receipt;
    this.#receiptS = RESULT_S;
    if (receipt.success) this.#synth.success(receipt.first); else this.#synth.fail();
    if (receipt.crowned) this.game.voice.toast(COMPLETE_TITLE, '스턴트 점프대 ' + JUMP_COUNT + '곳 모두 성공 · +₩' + receipt.bonus.toLocaleString('ko-KR'), 'good', 8);
  }
}
