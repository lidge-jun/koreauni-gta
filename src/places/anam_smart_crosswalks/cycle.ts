/**
 * When a strip is green, blinks and is red. Where the simulation has a signal for people, a strip follows it to the tick, like the lamps of the
 * city. The other crossings run a round of their own. The formulas are written once and used by the shader and by plain numbers.
 */
import type { WorldQuery } from '../../contracts/world.ts';
import type { Nav } from '../../world/nav.ts';
import { ALL_RED_S, BLINK_S, SignalPlan } from '../../city/props/signal_phase.ts';
import type { Control } from '../../city/props/signal_phase.ts';
import { CROSSWALK_SITES } from './sites.ts';
import type { CrosswalkSite } from './sites.ts';

/** Round of a crossing without a signal, seconds: 12 green, 4 blinking, 18 red. */
export const OWN_CYCLE_S = 34;
export const OWN_BLINK_AT_S = 12;
export const OWN_STOP_AT_S = 16;
/** A lamp needs this long to come on or go out, seconds. */
export const RAMP_S = 0.05;
/** Ticks of the game per second. */
export const TICKS = 60;

/** All in seconds. The round begins with green, blinks from blinkAt on and is red from stopAt on. shift is what the round is ahead of the clock. */
export interface Timing { readonly cycle: number; readonly shift: number; readonly blinkAt: number; readonly stopAt: number; /** follows a signal of the simulation */ readonly synced: boolean }

const wrap = (v: number, period: number): number => ((v % period) + period) % period;
/** The same times as lightsAt() in signal_phase.ts. */
export function timingOf(c: Control): Timing {
  const half = c.cycle / 2, stopAt = half - ALL_RED_S;
  return { cycle: c.cycle, shift: wrap(c.offset - c.walk * half, c.cycle), blinkAt: Math.max(0, stopAt - BLINK_S), stopAt, synced: true };
}
/** Neighbours without a signal do not all change at once. */
export const ownTiming = (index: number): Timing => ({ cycle: OWN_CYCLE_S, shift: (index * 13) % OWN_CYCLE_S, blinkAt: OWN_BLINK_AT_S, stopAt: OWN_STOP_AT_S, synced: false });

/** One timing for each site, so both ends of a crossing always agree. nav is not part of the shared world contract, see src/city/module.ts. */
export function timingsOf(world: WorldQuery, sites: readonly CrosswalkSite[] = CROSSWALK_SITES): Timing[] {
  const nav = (world as WorldQuery & { readonly nav?: Nav }).nav, plan = nav ? new SignalPlan(nav) : null;
  return sites.map((s, i) => {
    // The road runs across the way of the people.
    const control = plan?.at(s.at[0], s.at[1], Math.cos(s.yaw), -Math.sin(s.yaw));
    return control ? timingOf(control) : ownTiming(i);
  });
}

const gcd = (a: number, b: number): number => (b < 1e-6 ? a : gcd(b, a % b));
/** Seconds after which all rounds together begin again. The clock of the shader starts over there, so that it stays small and exact. */
export const commonPeriod = (timings: readonly Pick<Timing, 'cycle'>[]): number => timings.reduce((n, t) => (n * t.cycle) / gcd(n, t.cycle), 1);
/** Clock of the shader at a tick of the game, seconds. */
export const clockAt = (tick: number, period: number): number => (tick > 0 ? (tick % (period * TICKS)) / TICKS : 0);

/** What the formulas need, for numbers and for the nodes of a shader. */
export interface Maths<T> { plus(a: T, b: T | number): T; minus(a: T | number, b: T | number): T; times(a: T, b: T): T; mod(a: T, b: T | number): T; /** 0 before from, 1 after from + RAMP_S */ ramp(t: T, from: T | number): T }
/** Share of full light of both colours. */
export interface Levels<T> { readonly green: T; readonly red: T }

export function levels<T>(m: Maths<T>, clock: T, t: { readonly [K in 'cycle' | 'shift' | 'blinkAt' | 'stopAt']: T }): Levels<T> {
  const at = m.mod(m.plus(clock, t.shift), t.cycle), second = m.mod(clock, 1);
  const dark = m.minus(m.ramp(second, 0.5), m.ramp(second, 1 - RAMP_S)), blinks = m.ramp(at, t.blinkAt);
  const walk = m.minus(m.ramp(at, 0), m.ramp(at, m.minus(t.stopAt, RAMP_S)));
  return { green: m.times(walk, m.minus(1, m.times(blinks, dark))), red: m.minus(m.ramp(at, t.stopAt), m.ramp(at, m.minus(t.cycle, RAMP_S))) };
}
const NUMBERS: Maths<number> = { plus: (a, b) => a + b, minus: (a, b) => a - b, times: (a, b) => a * b, mod: (a, b) => a - b * Math.floor(a / b), ramp: (t, from) => Math.min(1, Math.max(0, (t - from) / RAMP_S)) };
export const levelsAt = (t: Timing, clock: number): Levels<number> => levels(NUMBERS, clock, t);
