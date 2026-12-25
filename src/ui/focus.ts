export type Direction = 'up' | 'down' | 'left' | 'right';
export interface Box { x: number; y: number; w: number; h: number }
/** Best neighbour in a direction, or -1. Sideways distance counts double so that columns stay together. */
export function neighbour(from: Box, boxes: readonly Box[], dir: Direction): number {
  const cx = from.x + from.w / 2, cy = from.y + from.h / 2; let best = -1, score = Infinity;
  boxes.forEach((b, i) => {
    const dx = b.x + b.w / 2 - cx, dy = b.y + b.h / 2 - cy, along = dir === 'up' ? -dy : dir === 'down' ? dy : dir === 'left' ? -dx : dx;
    if (along < 3) return;
    const gap = dir === 'up' || dir === 'down' ? Math.max(0, Math.abs(dx) - (b.w + from.w) / 2) : Math.max(0, Math.abs(dy) - (b.h + from.h) / 2), off = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
    const s = along + gap * 3 + off * 0.35; if (s < score) { score = s; best = i; }
  });
  return best;
}
const SELECTOR = 'button:not(:disabled),input:not(:disabled),a[href],[tabindex="0"]';
export const focusable = (root: Element): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(SELECTOR)].filter((e) => e.offsetParent !== null);
export function moveFocus(root: Element, dir: Direction): boolean {
  const list = focusable(root), now = document.activeElement as HTMLElement | null; if (!list.length) return false;
  if (!now || !list.includes(now)) { list[0].focus(); return true; }
  const box = (e: HTMLElement): Box => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, others = list.filter((e) => e !== now), k = neighbour(box(now), others.map(box), dir);
  if (k < 0) return false; others[k].focus(); others[k].scrollIntoView({ block: 'nearest' }); return true;
}
export function cycleFocus(root: Element, back: boolean): void { const list = focusable(root); if (!list.length) return; const i = list.indexOf(document.activeElement as HTMLElement); list[(i + (back ? -1 : 1) + list.length) % list.length].focus(); }

/** Menu buttons of a standard gamepad. Held directions repeat. */
export class PadMenu {
  #down = new Set<string>(); #next = 0;
  /** Buttons already held when a menu opens must be released first. */ arm(): void { this.#down = new Set(this.#read()); this.#next = performance.now() + 380; }
  #read(): string[] {
    const p = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard'); if (!p) return [];
    const b = (i: number): boolean => p.buttons[i]?.pressed ?? false, x = p.axes[0] ?? 0, y = p.axes[1] ?? 0, out: string[] = [];
    if (b(12) || y < -0.6) out.push('up'); if (b(13) || y > 0.6) out.push('down'); if (b(14) || x < -0.6) out.push('left'); if (b(15) || x > 0.6) out.push('right'); if (b(0)) out.push('ok'); if (b(1)) out.push('back'); if (b(4)) out.push('less'); if (b(5)) out.push('more'); return out;
  }
  poll(): string[] { const now = this.#read(), t = performance.now(), fresh = now.filter((k) => !this.#down.has(k)); if (fresh.length) this.#next = t + 380; const again = !fresh.length && t > this.#next ? now.filter((k) => ['up', 'down', 'left', 'right'].includes(k)) : []; if (again.length) this.#next = t + 110; this.#down = new Set(now); return [...fresh, ...again]; }
}
