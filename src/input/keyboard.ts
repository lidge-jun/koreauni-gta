import { ACTIONS } from '../contracts/input.ts';
import type { Action, InputContext, InputPort } from '../contracts/input.ts';

const MAP: Record<InputContext, Partial<Record<string, Action>>> = {
  foot: { KeyW: 'moveForward', KeyS: 'moveBack', KeyA: 'moveLeft', KeyD: 'moveRight', ArrowUp: 'moveForward', ArrowDown: 'moveBack', ArrowLeft: 'moveLeft', ArrowRight: 'moveRight', Space: 'jump', ShiftLeft: 'sprint', KeyC: 'crouch', KeyF: 'shove', Mouse0: 'shove', KeyQ: 'megaphone' },
  vehicle: { KeyW: 'throttle', KeyS: 'brake', KeyA: 'steerLeft', KeyD: 'steerRight', ArrowUp: 'throttle', ArrowDown: 'brake', ArrowLeft: 'steerLeft', ArrowRight: 'steerRight', Space: 'handbrake', ShiftLeft: 'jump', KeyH: 'horn', KeyQ: 'horn' },
  ride: { KeyW: 'moveForward', KeyS: 'moveBack', KeyA: 'moveLeft', KeyD: 'moveRight', Space: 'jump', ShiftLeft: 'sprint', KeyC: 'crouch', KeyQ: 'roar', KeyR: 'roar', KeyF: 'shove' },
  menu: {},
};
const COMMON: Partial<Record<string, Action>> = { KeyE: 'interact', KeyM: 'map', Tab: 'phone', KeyP: 'phone', Escape: 'pause' };
const LOOK = 0.0022;

export function createInput() {
  const held = new Set<string>(), injected = new Map<Action, { value: number; ticks: number }>();
  const now = new Map<Action, number>(), before = new Map<Action, number>();
  // A tap shorter than one tick must still register, so presses are latched until a tick has seen them.
  const latched = new Set<string>();
  let context: InputContext = 'foot', dx = 0, dy = 0, pad = new Map<Action, number>();
  const look = { dx: 0, dy: 0 };
  const actionOf = (code: string): Action | undefined => MAP[context][code] ?? COMMON[code];
  const gamepad = (): void => {
    pad = new Map();
    const g = typeof navigator !== 'undefined' && navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p?.connected && p.mapping === 'standard') : null;
    if (!g) return;
    const axis = (i: number): number => { const v = g.axes[i] ?? 0; return Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85; };
    const b = (i: number): number => g.buttons[i]?.value ?? 0;
    const set = (a: Action, v: number): void => { if (v > 0.02) pad.set(a, Math.min(1, v)); };
    const x = axis(0), y = axis(1);
    if (context === 'vehicle') { set('steerLeft', -x); set('steerRight', x); set('throttle', b(7)); set('brake', b(6)); set('handbrake', b(0)); set('horn', b(10)); }
    else { set('moveLeft', -x); set('moveRight', x); set('moveForward', -y); set('moveBack', y); set('jump', b(0)); set('sprint', b(5)); set('shove', b(2)); set(context === 'ride' ? 'roar' : 'megaphone', b(4)); }
    set('interact', b(3)); set('map', b(8)); set('pause', b(9));
    dx -= axis(2) * 0.045; dy -= axis(3) * 0.035;
  };
  const port: InputPort = {
    value: (a) => now.get(a) ?? 0,
    pressed: (a) => (now.get(a) ?? 0) > 0.5 && (before.get(a) ?? 0) <= 0.5,
    released: (a) => (now.get(a) ?? 0) <= 0.5 && (before.get(a) ?? 0) > 0.5,
    look,
    get context() { return context; },
    setContext(c) { context = c; },
    inject(a, value, ticks) { if (ticks > 0) injected.set(a, { value, ticks }); else injected.delete(a); },
  };
  return {
    port,
    /** Once per tick, before every module. */
    sample(): void {
      before.clear();
      for (const [a, v] of now) before.set(a, v);
      now.clear();
      for (const code of [...held, ...latched]) { const a = actionOf(code); if (a) now.set(a, 1); }
      latched.clear();
      for (const [a, v] of pad) now.set(a, Math.max(v, now.get(a) ?? 0));
      for (const [a, i] of injected) { now.set(a, Math.max(i.value, now.get(a) ?? 0)); if (--i.ticks <= 0) injected.delete(a); }
    },
    /** Once per frame. */
    frame(): void { gamepad(); look.dx = dx; look.dy = dy; dx = 0; dy = 0; },
    clear(): void { held.clear(); latched.clear(); injected.clear(); now.clear(); before.clear(); dx = dy = 0; },
    attach(el: HTMLElement): () => void {
      const down = (e: KeyboardEvent): void => {
        if (!actionOf(e.code)) return;
        if (e.target instanceof HTMLInputElement) return;
        e.preventDefault();
        if (!e.repeat) { held.add(e.code); latched.add(e.code); }
      };
      const up = (e: KeyboardEvent): void => { held.delete(e.code); };
      const blur = (): void => { held.clear(); };
      const move = (e: MouseEvent): void => {
        if (document.pointerLockElement === el || (context !== 'menu' && (e.buttons & 1) !== 0 && document.activeElement === el)) {
          dx -= e.movementX * LOOK; dy -= e.movementY * LOOK;
        }
      };
      const fist = (e: MouseEvent): void => { if (e.button !== 0) return; if (e.type === 'mouseup') held.delete('Mouse0'); else if (document.pointerLockElement === el) { held.add('Mouse0'); latched.add('Mouse0'); } };
      addEventListener('mousedown', fist); addEventListener('mouseup', fist);
      const click = (): void => { if (context !== 'menu' && document.pointerLockElement !== el) void Promise.resolve(el.requestPointerLock()).catch(() => { /* the browser may refuse right after Escape; the next click asks again */ }); };
      addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', blur); addEventListener('mousemove', move); el.addEventListener('click', click);
      return () => { removeEventListener('mousedown', fist); removeEventListener('mouseup', fist); removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', blur); removeEventListener('mousemove', move); el.removeEventListener('click', click); };
    },
  };
}
export const isAction = (s: string): s is Action => (ACTIONS as readonly string[]).includes(s);
