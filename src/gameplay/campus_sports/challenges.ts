import { HOOPS, hoopsWon, SPRINT, sprintWon, STAIRS, stairsWon } from './catalog.ts';
import type { SportKind, Spot } from './catalog.ts';
import type { SportsSynth } from './synth.ts';

/** What the player did in one tick. */
export interface ChallengeInput {
  readonly shoot: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly x: number;
  readonly z: number;
  /** Height above the ground below the player. */ readonly height: number;
}

export type Pip = 'todo' | 'now' | 'made' | 'missed';
export interface PanelView {
  readonly title: string;
  readonly figure: string;
  readonly unit: string;
  readonly line: string;
  readonly tone: 'plain' | 'good' | 'bad';
  readonly bar: {
    /** 0..1 */ readonly value: number;
    readonly needle: boolean;
    /** Sweet spot of the needle. */ readonly zone: readonly [from: number, to: number] | null;
    /** Marks on the bar, 0..1. */ readonly marks: readonly number[];
  };
  readonly pips: readonly Pip[] | null;
  readonly keys: readonly (readonly [key: string, label: string])[];
}

export interface ChallengeResult {
  readonly ok: boolean;
  /** The value that is kept as a record. */ readonly record: number;
  readonly won: number;
  readonly summary: string;
}

export interface Challenge {
  readonly kind: SportKind;
  /** The player stands still and the keys belong to the challenge. */ readonly standing: boolean;
  tick(dt: number, input: ChallengeInput): ChallengeResult | null;
  view(): PanelView;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const ESC = ['Esc', '취소'] as const;

/** Five free throws. A needle swings over the bar and Space stops it. */
export class HoopsChallenge implements Challenge {
  readonly kind = 'hoops' as const;
  readonly standing = true;
  readonly shots: boolean[] = [];
  phase: 'aim' | 'flight' | 'rest' = 'aim';
  needle = 0;
  zone: readonly [number, number];
  private t = 0;
  private hit = false;
  private readonly random: () => number;
  private readonly synth: SportsSynth;

  constructor(random: () => number, synth: SportsSynth) {
    this.random = random;
    this.synth = synth;
    this.zone = this.nextZone();
  }
  get goals(): number { return this.shots.filter(Boolean).length; }

  private nextZone(): readonly [number, number] {
    const [from, to] = HOOPS.centre;
    const { width } = HOOPS.shots[this.shots.length]!;
    const middle = from + (to - from) * clamp01(this.random());
    return [middle - width / 2, middle + width / 2];
  }

  tick(dt: number, input: ChallengeInput): ChallengeResult | null {
    this.t += dt;
    if (this.phase === 'aim') {
      this.needle = 0.5 - 0.5 * Math.cos((this.t / HOOPS.shots[this.shots.length]!.periodS) * Math.PI * 2);
      if (!input.shoot) return null;
      this.hit = this.needle >= this.zone[0] && this.needle <= this.zone[1];
      this.phase = 'flight';
      this.t = 0;
      this.synth.release();
      return null;
    }
    if (this.phase === 'flight') {
      if (this.t < HOOPS.flightS) return null;
      this.shots.push(this.hit);
      this.phase = 'rest';
      this.t = 0;
      if (this.hit) this.synth.swish();
      else this.synth.rim();
      return null;
    }
    if (this.t < HOOPS.restS) return null;
    const { goals } = this;
    if (this.shots.length === HOOPS.shots.length) {
      return { ok: goals > 0, record: goals, won: hoopsWon(goals), summary: `${goals}/${this.shots.length}골` };
    }
    this.phase = 'aim';
    this.t = 0;
    this.needle = 0;
    this.zone = this.nextZone();
    return null;
  }

  view(): PanelView {
    const last = this.shots.at(-1);
    const told = this.phase === 'rest';
    return {
      title: '농구 자유투',
      figure: `${this.goals}`,
      unit: `/ ${HOOPS.shots.length}골`,
      line: told ? (last ? '깨끗하게 들어갔습니다' : '림을 맞고 나왔습니다') : this.phase === 'flight' ? '공이 날아갑니다' : '바늘이 진한 칸에 올 때 던지세요',
      tone: told ? (last ? 'good' : 'bad') : 'plain',
      bar: { value: clamp01(this.needle), needle: true, zone: this.zone, marks: [] },
      pips: HOOPS.shots.map((_, i) => (i < this.shots.length ? (this.shots[i] ? 'made' : 'missed') : i === this.shots.length ? 'now' : 'todo')),
      keys: [['Space', '슛'], ESC],
    };
  }
}

/** One lap over the field through four rings, against the clock. */
export class SprintChallenge implements Challenge {
  readonly kind = 'sprint' as const;
  readonly standing = false;
  /** Index of the ring that comes next. */ next = 0;
  elapsedS = 0;
  running = false;
  private waitS = 0;
  private from: Spot | null = null;
  private readonly synth: SportsSynth;

  constructor(synth: SportsSynth) { this.synth = synth; }

  tick(dt: number, input: ChallengeInput): ChallengeResult | null {
    this.from ??= [input.x, input.z];
    if (!this.running) {
      this.waitS += dt;
      if (Math.hypot(input.x - this.from[0], input.z - this.from[1]) < SPRINT.stepM && this.waitS < SPRINT.graceS) return null;
      this.running = true;
      this.synth.whistle();
    }
    this.elapsedS += dt;
    if (this.elapsedS > SPRINT.limitS) return { ok: false, record: 0, won: 0, summary: `${SPRINT.limitS}초 초과` };
    const ring = SPRINT.rings[this.next]!;
    if (Math.hypot(input.x - ring[0], input.z - ring[1]) > SPRINT.ringRadius || Math.abs(input.height) > SPRINT.ringHeight) return null;
    this.next++;
    this.synth.ring(this.next);
    if (this.next < SPRINT.rings.length) return null;
    // Kept in hundredths, rounded up so that the record is never better than the run.
    const seconds = Math.ceil(this.elapsedS * 100 - 1e-6) / 100;
    return { ok: true, record: seconds, won: sprintWon(seconds), summary: `${seconds.toFixed(2)}초${seconds <= SPRINT.goldS ? ' · 골드' : ''}` };
  }

  view(): PanelView {
    const gold = this.elapsedS <= SPRINT.goldS;
    return {
      title: '200m 스프린트',
      figure: this.elapsedS.toFixed(1),
      unit: '초',
      line: !this.running
        ? '첫걸음부터 시간을 잽니다'
        : gold ? `골드까지 ${(SPRINT.goldS - this.elapsedS).toFixed(1)}초` : `완주까지 ${Math.max(0, SPRINT.limitS - this.elapsedS).toFixed(1)}초`,
      tone: this.running && !gold ? 'bad' : 'plain',
      bar: { value: clamp01(this.elapsedS / SPRINT.limitS), needle: false, zone: null, marks: [SPRINT.goldS / SPRINT.limitS] },
      pips: SPRINT.rings.map((_, i) => (i < this.next ? 'made' : i === this.next ? 'now' : 'todo')),
      keys: [['Shift', '달리기'], ESC],
    };
  }
}

/** Twelve seconds of left and right foot in turn. */
export class StairsChallenge implements Challenge {
  readonly kind = 'stairs' as const;
  readonly standing = true;
  steps = 0;
  elapsedS = 0;
  running = false;
  private waitS = 0;
  private foot: 'A' | 'D' | null = null;
  private slippedS = 0;
  private readonly recent: number[] = [];
  private readonly synth: SportsSynth;

  constructor(synth: SportsSynth) { this.synth = synth; }

  /** Steps per second over the last moments. */
  get pace(): number {
    const span = Math.min(STAIRS.paceS, Math.max(0.4, this.elapsedS));
    return this.recent.length / span;
  }

  tick(dt: number, input: ChallengeInput): ChallengeResult | null {
    // Both keys in one tick are one step at most.
    const foot = input.left && input.right ? (this.foot === 'A' ? 'D' : 'A') : input.left ? 'A' : input.right ? 'D' : null;
    if (!this.running) {
      this.waitS += dt;
      if (foot === null && this.waitS < STAIRS.graceS) return null;
      this.running = true;
      this.synth.whistle();
    } else {
      this.elapsedS += dt;
    }
    this.slippedS = Math.max(0, this.slippedS - dt);
    if (this.elapsedS >= STAIRS.durationS) {
      const ok = this.steps >= STAIRS.goal;
      return { ok, record: this.steps, won: stairsWon(this.steps), summary: ok ? `${this.steps}계단` : `${this.steps}/${STAIRS.goal}계단` };
    }
    if (foot !== null) {
      if (foot === this.foot) {
        this.steps = Math.max(0, this.steps - STAIRS.slip);
        this.slippedS = 0.5;
        this.synth.slip();
      } else {
        this.steps++;
        this.recent.push(this.elapsedS);
        this.synth.step(foot === 'A', this.steps);
      }
      this.foot = foot;
    }
    while (this.recent.length > 0 && this.recent[0]! < this.elapsedS - STAIRS.paceS) this.recent.shift();
    return null;
  }

  view(): PanelView {
    const left = Math.max(0, STAIRS.durationS - this.elapsedS);
    const full = (STAIRS.top / STAIRS.durationS) * 1.2;
    const reached = this.steps >= STAIRS.goal;
    return {
      title: '고대 체력 훈련',
      figure: `${this.steps}`,
      unit: `/ ${STAIRS.goal}계단`,
      line: !this.running
        ? 'A와 D를 번갈아 눌러 시작하세요'
        : this.slippedS > 0 ? '발이 엉켰습니다. A와 D를 번갈아 누르세요' : `${reached ? '목표 달성, 더 올라가세요' : '눈금보다 빠르게 유지하세요'} · ${left.toFixed(1)}초`,
      tone: this.slippedS > 0 ? 'bad' : reached ? 'good' : 'plain',
      bar: { value: clamp01(this.pace / full), needle: false, zone: null, marks: [STAIRS.goal / STAIRS.durationS / full, STAIRS.top / STAIRS.durationS / full] },
      pips: null,
      keys: [['A', '왼발'], ['D', '오른발'], ESC],
    };
  }
}
