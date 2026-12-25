import { COMBO_FULL_S, COMBO_GAP_S, CRASH_SHOCK, MAX_ANGLE, MAX_MULTIPLIER, MAX_SCORE, MIN_ANGLE, MIN_SPEED } from './catalog.ts';

/** Points per second and per m/s at the widest angle that adds, with a multiplier of 1. */
const RATE = 14;
/** Degrees from which a wider slide brings no more. */
const FULL_ANGLE = 38;
/** Share of the rate at the smallest angle. */
const LEAST_SHARE = 0.4;
/** Faster than any vehicle: a jolt of the physics. */
const MAX_SPEED = 60;
/** Seconds without points after a crash. */
const CRASH_REST_S = 0.5;

/** What one tick of physics says about the car. Reused, so that a tick makes nothing new. */
export interface Slip {
  /** m/s forwards, along the nose of the car */ ahead: number;
  /** m/s to its right */ side: number;
  /** Tyres on the road. */ grounded: boolean;
  /** m/s lost to the latest blow */ shock: number;
  /** The car makes its way along the course. Circles on one spot do not. */ advancing: boolean;
}

/** Degrees between the nose and the way of the car, or 0 for anything that cannot be a slide. */
export function slipAngle(ahead: number, side: number): number {
  const speed = Math.hypot(ahead, side);
  return speed >= MIN_SPEED && speed <= MAX_SPEED ? (Math.atan2(Math.abs(side), ahead) * 180) / Math.PI : 0;
}
/** Points per second before the multiplier. */
export function rateOf(speed: number, angle: number): number {
  if (!(speed >= MIN_SPEED && speed <= MAX_SPEED && angle >= MIN_ANGLE && angle <= MAX_ANGLE)) return 0;
  return RATE * speed * (LEAST_SHARE + (1 - LEAST_SHARE) * Math.min(1, (angle - MIN_ANGLE) / (FULL_ANGLE - MIN_ANGLE)));
}
export const multiplierOf = (comboS: number): number => 1 + (MAX_MULTIPLIER - 1) * Math.min(1, Math.max(0, comboS) / COMBO_FULL_S);

/** The score of one run. */
export class DriftMeter {
  #points = 0;
  #comboS = 0;
  #gapS = 0;
  #restS = 0;
  /** Degrees, 0 without a slide. */
  angle = 0;
  sliding = false;
  /** Highest multiplier of the run. */
  top = 1;

  /** Whole points, as they are shown, stored and judged. */
  get score(): number { return Math.min(MAX_SCORE, Math.floor(this.#points)); }
  get multiplier(): number { return multiplierOf(this.#comboS); }

  reset(): void {
    this.#points = this.#comboS = this.#gapS = this.#restS = this.angle = 0;
    this.sliding = false;
    this.top = 1;
  }

  step(dt: number, slip: Readonly<Slip>): void {
    if (!(dt > 0 && dt < 1)) return;
    this.#restS = Math.max(0, this.#restS - dt);
    if (slip.shock >= CRASH_SHOCK) { this.#comboS = 0; this.#restS = CRASH_REST_S; }
    const angle = slipAngle(slip.ahead, slip.side), rate = slip.grounded && slip.advancing && this.#restS === 0 ? rateOf(Math.hypot(slip.ahead, slip.side), angle) : 0;
    this.sliding = rate > 0;
    this.angle = this.sliding ? angle : 0;
    if (!this.sliding) {
      if ((this.#gapS += dt) > COMBO_GAP_S) this.#comboS = 0;
      return;
    }
    this.#gapS = 0;
    this.#comboS = Math.min(COMBO_FULL_S, this.#comboS + dt);
    this.top = Math.max(this.top, this.multiplier);
    this.#points = Math.min(MAX_SCORE, this.#points + rate * this.multiplier * dt);
  }
}
