import type { Vec3 } from './math.ts';

/** Written by src/gameplay, drawn by src/ui. Nothing else writes it. */
export interface HudState {
  objective: string | null;
  /** One line of help. */ hint: string | null;
  subtitle: { speaker: string | null; text: string; untilTick: number } | null;
  prompt: { key: string; text: string } | null;
  timer: { label: string; remainingS: number; warnBelowS: number } | null;
  /** 0..1 */ gauge: { label: string; value: number; goodWhenHigh: boolean } | null;
  markers: { id: string; kind: 'objective' | 'activity' | 'shop' | 'tiger' | 'kiosk' | 'hospital'; position: Vec3; label: string }[];
  route: readonly Vec3[] | null;
  /** 0..5 */ warning: number;
  /** 0..1 progress of losing the pursuers. */ escape: number;
  money: number; credits: number;
  /** 0..100 */ health: number; /** 0..1 */ stamina: number;
  toasts: { id: number; title: string; body: string; tone: 'good' | 'bad' | 'info'; untilTick: number }[];
  screen: 'title' | 'playing' | 'paused' | 'map' | 'phone' | 'credits' | 'result';
  result: { title: string; line: string; rewards: readonly string[]; medal: 'gold' | 'clear' | 'fail' } | null;
}
export const emptyHud = (): HudState => ({
  objective: null, hint: null, subtitle: null, prompt: null, timer: null, gauge: null, markers: [], route: null,
  warning: 0, escape: 0, money: 0, credits: 0, health: 100, stamina: 1, toasts: [], screen: 'title', result: null,
});
