/** One AudioParam that moves in straight lines and really arrives, so that "silent" means exactly 0. */

import {
  cancelScheduledValues,
  linearRampToValueAtTime,
  safeClamp,
  safeTime,
  setParamValue,
  setValueAtTime,
  type SafeAudioParamLike,
} from '../campus_ambience/safe_audio.ts';

/** Changes below this share of the range are left out, so that a slow walk does not write a new ramp in every frame. */
const STEP = 0.002;

/**
 * setTargetAtTime() never reaches its goal, and reading param.value during a ramp differs between browsers. This class therefore keeps
 * its own record of the ramp. A broken goal (NaN, Infinity) becomes the value at rest.
 */
export class Glide {
  readonly #param: SafeAudioParamLike;
  readonly #min: number;
  readonly #max: number;
  readonly #rest: number;
  #from: number;
  #goal: number;
  #start = 0;
  #end = 0;

  constructor(param: SafeAudioParamLike, value: number, min: number, max: number, rest = min) {
    this.#param = param;
    this.#min = min;
    this.#max = max;
    this.#rest = safeClamp(rest, min, max, min);
    this.#goal = this.#from = setParamValue(param, value, this.#rest, min, max);
  }

  get goal(): number { return this.#goal; }
  /** Context time at which the goal is reached. */
  get arrivesAt(): number { return this.#end; }

  at(now: number): number {
    const t = safeTime(now, this.#end);
    if (t >= this.#end) return this.#goal;
    if (t <= this.#start) return this.#from;
    return this.#from + (this.#goal - this.#from) * ((t - this.#start) / (this.#end - this.#start));
  }

  to(goal: number, now: number, seconds: number): void {
    const next = safeClamp(goal, this.#min, this.#max, this.#rest);
    if (next === this.#goal) return;
    if (next !== this.#rest && Math.abs(next - this.#goal) < (this.#max - this.#min) * STEP) return;
    const t = safeTime(now, 0);
    this.#from = this.at(t);
    this.#goal = next;
    this.#start = t;
    this.#end = t + safeClamp(seconds, 0.005, 10, 0.1);
    cancelScheduledValues(this.#param, t);
    setValueAtTime(this.#param, this.#from, t, this.#rest, this.#min, this.#max);
    linearRampToValueAtTime(this.#param, next, this.#end, this.#rest, this.#min, this.#max);
  }
}
