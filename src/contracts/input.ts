export const ACTIONS = [
  'moveForward', 'moveBack', 'moveLeft', 'moveRight', 'jump', 'sprint', 'crouch', 'interact', 'shove', 'aim',
  'throttle', 'brake', 'steerLeft', 'steerRight', 'handbrake', 'horn', 'megaphone', 'roar', 'map', 'phone', 'pause',
] as const;
export type Action = (typeof ACTIONS)[number];
export type InputContext = 'foot' | 'vehicle' | 'ride' | 'menu';
export interface InputPort {
  /** 0..1 */ value(a: Action): number;
  /** True only on the tick the action went down. */ pressed(a: Action): boolean;
  released(a: Action): boolean;
  /** Radians of look movement since the last frame. */ readonly look: Readonly<{ dx: number; dy: number }>;
  readonly context: InputContext;
  setContext(c: InputContext): void;
  /** Holds an action for a number of ticks, through the same path as the keyboard. */
  inject(a: Action, value: number, ticks: number): void;
}
