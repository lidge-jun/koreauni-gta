import { cue } from '../../audio/cues.ts';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { anamDeliveryOf } from '../anam_delivery_express/module.ts';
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
import { COMPLETE_TITLE, DRIFT_ZONES, RESULT_S } from './catalog.ts';
import type { ZoneId } from './catalog.ts';
import { courseOf, crossing, JUMP_M, Tracker } from './course.ts';
import type { Course, GateEnd } from './course.ts';
import type { DriftLedger, DriftReceipt } from './ledger.ts';
import { DriftMeter } from './meter.ts';
import type { Slip } from './meter.ts';
import type { DriftSynth } from './synth.ts';

/** Why no run can start, or why one had to end. */
export type Block = 'menu' | 'layer' | 'onfoot' | 'downed' | 'mission' | 'pursuit' | 'event';
export type CancelReason = Block | 'offcourse' | 'back' | 'stopped' | 'timeout' | 'moved' | 'reset';

export const COURSES: readonly Course[] = DRIFT_ZONES.map(courseOf);
export const courseById = (id: ZoneId): Course => COURSES.find((c) => c.zone.id === id)!;

/** A car on a bridge above or in a tunnel below does not pass a gate. */
export const GATE_HEIGHT_M = 4;
/** m/s below which the car stands, and seconds that ends a run. A spin through a standstill is shorter. */
export const STOP_SPEED = 1;
export const STOP_S = 2;
/** Seconds beside the course that end a run, and metres past its edge that end it at once. */
export const OFF_S = 1;
export const OFF_FAR_M = 8;
export const LIMIT_S = 90;
/** Seconds without another metre and a half of the way after which sliding brings nothing: circles on one spot are no way through. */
export const STALL_S = 1.5;
const ADVANCE_M = 1.5;
/** Seconds before the same car can start again, so that a turn on the line of a gate does not flicker. */
const REST_S = 1;
/** Seconds without a tyre on the road that still count as driving over a bump. */
const AIR_S = 0.05;

export interface Run {
  readonly course: Course;
  readonly from: GateEnd;
  /** Seconds since the gate. */
  t: number;
  /** Farthest way made, 0..1. */
  progress: number;
}

const WHY: Readonly<Record<Exclude<CancelReason, 'reset' | 'back'>, string>> = {
  menu: '메뉴를 열어 점수 측정을 중단했습니다', layer: '다른 화면을 열어 점수 측정을 중단했습니다', onfoot: '차에서 내려 점수 측정을 중단했습니다', downed: '넘어져서 점수 측정을 중단했습니다',
  mission: '임무가 시작되어 점수 측정을 중단했습니다', pursuit: '쫓기는 중에는 점수를 잴 수 없습니다', event: '다른 활동이 시작되어 점수 측정을 중단했습니다', offcourse: '코스를 벗어나 점수 측정을 중단했습니다',
  stopped: '차가 멈춰 점수 측정을 중단했습니다', timeout: '제한 시간이 지났습니다', moved: '코스를 벗어나 점수 측정을 중단했습니다',
};

/** The rules of the drift zones. It belongs to one running Game. */
export class DriftController {
  readonly game: Game;
  readonly meter = new DriftMeter();
  readonly tracker = new Tracker();
  readonly #s: Services;
  readonly #ledger: DriftLedger;
  readonly #synth: DriftSynth;
  /** A drawer, the photo mode or another layer of the page has the attention. */
  readonly #layer: () => boolean;
  readonly #slip: Slip = { ahead: 0, side: 0, grounded: false, shock: 0, advancing: false };
  #run: Run | null = null;
  #receipt: DriftReceipt | null = null;
  #receiptS = 0;
  #lastCancel: CancelReason | null = null;
  /** The vehicle of the last tick and where it was. */
  #seat: EntityId | null = null;
  #x = 0;
  #z = 0;
  #restS = 0;
  #stopS = 0;
  #offS = 0;
  #stallS = 0;
  /** Way made, 0..1, when #stallS last began. */
  #mark = 0;
  #level = 0;

  constructor(s: Services, game: Game, ledger: DriftLedger, synth: DriftSynth, layer: () => boolean) {
    this.#s = s;
    this.game = game;
    this.#ledger = ledger;
    this.#synth = synth;
    this.#layer = layer;
  }

  get run(): Readonly<Run> | null { return this.#run; }
  /** The last result, as long as it is on screen. */
  get receipt(): DriftReceipt | null { return this.#receipt; }
  get lastCancel(): CancelReason | null { return this.#lastCancel; }

  /** Null when nothing but the road has the attention. During a run it says what has to end it. */
  block(): Block | null {
    const s = this.#s, g = this.game, me = s.entities.get(s.entities.playerId);
    if (!me || s.hud.screen !== 'playing') return 'menu';
    if (me.downedS > 0) return 'downed';
    if (g.missions.running !== null || g.missions.view || g.missions.result !== null || g.opening.running || g.opening.view || g.perks.busy || s.hud.timer !== null) return 'mission';
    const { state } = s.sim.pursuit;
    if (g.warning.level > 0 || state === 'chasing' || state === 'searching') return 'pursuit';
    const npc = npcInteractionsOf(s);
    // Some events of the street begin by themselves when a car comes near. They hold up a start, but they must not cost a run.
    if ((this.#run === null && (directorOf(s)?.current ?? null) !== null) || (kuManagerOf(s)?.active ?? null) !== null || (campusJobsOf(s)?.jobs.routine ?? null) !== null || (campusSportsOf(s)?.active ?? null) !== null
      || (campusShuttleOf(s)?.phase ?? null) !== null || (anamDeliveryOf(s)?.delivery.active ?? null) !== null || (npc?.talk.activeSession ?? null) !== null || npc?.indoor.isKaraokeActive === true || worldInteractionsOf(s)?.seats.sitting === true) return 'event';
    if (campusCodexOf(s)?.api.isOpen === true || campusQuizOf(s)?.api.open === true || this.#layer()) return 'layer';
    return this.#ride() ? null : 'onfoot';
  }

  /** After physics has moved the vehicle, so that place and speed belong to the same tick. */
  tick(dt: number): void {
    if (this.#s.hud.screen === 'playing') {
      if (this.#receipt && (this.#receiptS -= dt) <= 0) this.#receipt = null;
      this.#restS = Math.max(0, this.#restS - dt);
    }
    const v = this.#ride(), run = this.#run;
    if (run) {
      const why = this.block();
      if (why !== null) { this.cancel(why); this.#seat = null; return; }
    }
    if (!v || !Number.isFinite(v.position.x + v.position.y + v.position.z + v.velocity.x + v.velocity.z + v.yaw)) {
      if (run) this.cancel('moved');
      this.#seat = null;
      return;
    }
    const { x, z } = v.position, ax = this.#x, az = this.#z, same = this.#seat === v.id;
    this.#seat = v.id;
    this.#x = x;
    this.#z = z;
    if (run) {
      if (!same || Math.hypot(x - ax, z - az) > JUMP_M) this.cancel('moved');
      else this.#drive(run, v, ax, az, dt);
    } else if (same && this.#restS <= 0) this.#look(v, ax, az);
  }

  cancel(reason: CancelReason): boolean {
    const run = this.#run;
    if (!run) return false;
    this.#run = null;
    this.#restS = REST_S;
    this.#lastCancel = reason;
    // Whoever only drives past, or turns round at once, hears nothing about it.
    if (reason !== 'reset' && reason !== 'back' && this.meter.score > 0) {
      this.game.voice.toast(run.course.zone.name, WHY[reason], 'info', 4);
      cue('back');
    }
    return true;
  }

  dispose(): void {
    this.cancel('reset');
    this.#receipt = null;
  }

  // ---- parts

  /** The car, bus or motorcycle under the player. Kick scooters, animals and chairs do not count. */
  #ride(): Readonly<EntityState> | null {
    const { entities } = this.#s, seat = entities.get(entities.playerId)?.vehicle ?? null, v = seat === null ? null : entities.get(seat);
    return v && v.kind === EntityKind.Vehicle && v.archetype !== 'kickboard' && v.archetype in ARCHETYPES ? v : null;
  }

  #look(v: Readonly<EntityState>, ax: number, az: number): void {
    const { x, y, z } = v.position;
    for (const course of COURSES) for (const from of [0, 1] as const) {
      const gate = course.gates[from];
      if (crossing(gate, ax, az, x, z) !== 1) continue;
      const ground = this.#s.world.ground(gate.x, gate.z);
      if (!ground || Math.abs(y - ground.y) > GATE_HEIGHT_M || this.block() !== null) return;
      this.#run = { course, from, t: 0, progress: 0 };
      this.#receipt = null;
      this.#lastCancel = null;
      this.#stopS = this.#offS = this.#stallS = this.#mark = this.#level = 0;
      this.meter.reset();
      this.tracker.begin(course, from);
      this.#synth.enter();
      return;
    }
  }

  #drive(run: Run, v: Readonly<EntityState>, ax: number, az: number, dt: number): void {
    const { course, from } = run, { tracker, meter } = this, { x, z } = v.position, { x: vx, z: vz } = v.velocity, speed = Math.hypot(vx, vz);
    run.t += dt;
    tracker.move(x, z);
    const way = (from === 0 ? tracker.along : course.length - tracker.along) / course.length;
    run.progress = Math.max(run.progress, way);
    if ((way - this.#mark) * course.length >= ADVANCE_M) { this.#mark = way; this.#stallS = 0; } else this.#stallS += dt;

    const car = this.#s.physics.vehicle(v.id), feel = car?.feel, sin = Math.sin(v.yaw), cos = Math.cos(v.yaw), slip = this.#slip;
    slip.ahead = -vx * sin - vz * cos;
    slip.side = vx * cos - vz * sin;
    slip.grounded = feel !== undefined && feel.state !== 'air' && feel.state !== 'down' && !(feel.airS > AIR_S);
    slip.shock = feel?.shock ?? 0;
    slip.advancing = this.#stallS < STALL_S;
    meter.step(dt, slip);
    const level = Math.floor((meter.multiplier - 1) * 2 + 1e-6);
    if (level > this.#level) this.#synth.combo(level);
    this.#level = level;

    // The far gate first: whoever drives through it has finished, even when this very tick would also end the run.
    if (crossing(course.gates[from === 0 ? 1 : 0], ax, az, x, z) === -1) { this.#finish(run); return; }
    if (crossing(course.gates[from], ax, az, x, z) === -1) { this.cancel('back'); return; }
    const past = tracker.off - tracker.half - course.zone.roomM;
    this.#offS = past > 0 ? this.#offS + dt : 0;
    this.#stopS = speed < STOP_SPEED ? this.#stopS + dt : 0;
    if (past > OFF_FAR_M || this.#offS > OFF_S) this.cancel('offcourse');
    else if (this.#stopS > STOP_S) this.cancel('stopped');
    else if (run.t > LIMIT_S) this.cancel('timeout');
  }

  #finish(run: Run): void {
    this.#run = null;
    this.#restS = REST_S;
    this.#ledger.attach(this.game);
    const receipt = this.#ledger.record(run.course.zone, this.meter.score);
    if (!receipt) return;
    this.#receipt = receipt;
    this.#receiptS = RESULT_S;
    this.#synth.finish(receipt.stars);
    if (receipt.bonus > 0) this.game.voice.toast(COMPLETE_TITLE, '드리프트 존 4곳 모두 별 3개 · +₩' + receipt.bonus.toLocaleString('ko-KR'), 'good', 8);
  }
}
