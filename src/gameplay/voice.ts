import type { HudState } from '../contracts/hud.ts';
import type { Line } from './content.ts';

type Toast = HudState['toasts'][number];
/** Subtitles one after the other, and short notices. */
export class Voice {
  private readonly queue: { line: Line; ticks: number }[] = [];
  private current: HudState['subtitle'] = null;
  private readonly toasts: Toast[] = [];
  private nextToast = 1;
  private now = 0;
  private readonly recent = new Map<string, number>();

  /** Reading time: about 12 Korean characters a second, never under 1.8 seconds. */
  private static ticks(text: string): number { return Math.round(Math.max(1.8, 0.9 + text.length / 12) * 60); }
  say(lines: readonly Line[], now = false): void {
    if (now) { this.queue.length = 0; this.current = null; }
    for (const line of lines) this.queue.push({ line, ticks: Voice.ticks(line[1]) });
  }
  /** A line that may be skipped when others are waiting. The same text is not repeated within the given seconds. */
  quip(speaker: string | null, text: string, everyS = 12): void {
    const last = this.recent.get(text);
    if (this.queue.length > 1 || (last !== undefined && this.now - last < everyS * 60)) return;
    this.recent.set(text, this.now);
    this.say([[speaker, text]], true);
  }
  toast(title: string, body: string, tone: Toast['tone'] = 'info', seconds = 4): void {
    this.toasts.push({ id: this.nextToast++, title, body, tone, untilTick: this.now + Math.round(seconds * 60) });
    if (this.toasts.length > 3) this.toasts.shift();
  }
  get busy(): boolean { return this.current !== null || this.queue.length > 0; }
  tick(tick: number, hud: HudState): void {
    this.now = tick;
    if (this.current && tick >= this.current.untilTick) this.current = null;
    if (!this.current) { const n = this.queue.shift(); if (n) this.current = { speaker: n.line[0], text: n.line[1], untilTick: tick + n.ticks }; }
    for (let i = this.toasts.length - 1; i >= 0; i--) if (tick >= this.toasts[i].untilTick) this.toasts.splice(i, 1);
    hud.subtitle = this.current; hud.toasts = [...this.toasts];
  }
  clear(): void { this.queue.length = 0; this.current = null; this.toasts.length = 0; this.recent.clear(); }
}
