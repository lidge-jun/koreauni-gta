/** When the lights for people change. A pure function of the game clock, so every player and every replay sees the same. */
import { SIGNAL_BLINK, SIGNAL_CYCLE } from './config.ts';

/** walk: the green man shows. left: whole seconds until people have to be across, 0 while the red man shows. */
export interface WalkLight { readonly walk: boolean; readonly blinking: boolean; readonly left: number }

/** phase 1 is green while phase 0 is red. */
export function walkLight(clockMinutes: number, phase: 0 | 1): WalkLight {
  const half = SIGNAL_CYCLE / 2, clock = Number.isFinite(clockMinutes) ? clockMinutes : 0;
  const t = (((clock + phase * half) % SIGNAL_CYCLE) + SIGNAL_CYCLE) % SIGNAL_CYCLE;
  if (t >= half) return { walk: false, blinking: false, left: 0 };
  return { walk: true, blinking: half - t <= SIGNAL_BLINK, left: Math.ceil(half - t) };
}
/** The bright half of a blink. When the game clock races, as in the clock tower task, the lamp stays steady instead of flickering. */
export const blinkOn = (clockMinutes: number, timeScale: number): boolean => timeScale > 3 || (((clockMinutes % 1) + 1) % 1) < 0.5;
