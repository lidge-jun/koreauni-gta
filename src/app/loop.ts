import { FIXED_DT, FRAME_PHASES, MAX_SUBSTEPS, TICK_PHASES } from '../contracts/loop.ts';
import type { FrameCtx, GameModule, TickCtx } from '../contracts/loop.ts';

export interface LoopHooks {
  beforeTick(tick: number): void;
  /** After 'resolve': event delivery. */ afterTick(tick: number): void;
  onError(module: string, phase: string, e: unknown): void;
}
export interface Loop {
  readonly tick: number; readonly droppedTicks: number;
  runTicks(n: number): void;
  runFrame(frameDt: number, alpha: number): void;
  /** Real-time update from an animation frame, seconds since the last one. */ advance(dt: number): void;
  reset(): void;
  mode: 'realtime' | 'manual';
}

/** Longest time that one frame may stand for, seconds. After a hidden tab or a sleeping computer the game goes on where it was. */
const LONGEST_FRAME = 0.25;

export function createLoop(modules: readonly GameModule[], hooks: LoopHooks): Loop {
  let tick = 0, dropped = 0, acc = 0;
  const guard = (name: string, phase: string, f: () => void): void => { try { f(); } catch (e) { hooks.onError(name, phase, e); } };
  const loop: Loop = {
    mode: 'realtime',
    get tick() { return tick; },
    get droppedTicks() { return dropped; },
    runTicks(n) {
      for (let i = 0; i < n; i++) {
        tick++;
        const ctx: TickCtx = { tick, dt: FIXED_DT, timeS: tick * FIXED_DT };
        guard('loop', 'beforeTick', () => { hooks.beforeTick(tick); });
        for (const phase of TICK_PHASES) for (const m of modules) { const f = m.tick?.[phase]; if (f) guard(m.name, phase, () => f(ctx)); }
        guard('loop', 'afterTick', () => { hooks.afterTick(tick); });
      }
    },
    runFrame(frameDt, alpha) {
      const ctx: FrameCtx = { frameDt, alpha, tick };
      for (const phase of FRAME_PHASES) for (const m of modules) { const f = m.frame?.[phase]; if (f) guard(m.name, phase, () => f(ctx)); }
    },
    advance(dt) {
      if (loop.mode === 'manual') return;
      // Also 0 for a time that is no number: it would stay in the rest of the last tick, and no tick would ever run again.
      const step = dt > 0 ? Math.min(dt, LONGEST_FRAME) : 0;
      acc += step;
      let n = Math.floor(acc / FIXED_DT + 1e-9);
      if (n > MAX_SUBSTEPS) { dropped += n - MAX_SUBSTEPS; acc -= (n - MAX_SUBSTEPS) * FIXED_DT; n = MAX_SUBSTEPS; }
      acc = Math.max(0, acc - n * FIXED_DT);
      loop.runTicks(n);
      loop.runFrame(step, Math.min(1, acc / FIXED_DT));
    },
    reset() { tick = 0; dropped = 0; acc = 0; },
  };
  return loop;
}
