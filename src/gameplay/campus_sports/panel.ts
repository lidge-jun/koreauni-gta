import type { PanelView, Pip } from './challenges.ts';

/** Every selector starts with :where(.cs-root), so nothing leaks out and nothing outweighs the rules of the page. */
export const SPORTS_CSS = `
:where(.cs-root){position:fixed;inset:0;z-index:4;pointer-events:none;color:#1a1715;font:400 clamp(13px,calc(9px + .4vw),19px)/1.35 "Plex KR","Noto Sans KR",sans-serif;letter-spacing:-.01em;word-break:keep-all;font-variant-numeric:tabular-nums}
:where(.cs-root)[hidden]{display:none}
:where(.cs-root) :where(*){box-sizing:border-box;margin:0}
:where(.cs-root) .cs-card{position:absolute;left:50%;bottom:184px;width:min(26em,calc(100vw - 24px));transform:translateX(-50%);padding:.7em .95em .65em;background:#f6f1e7;border-top:3px solid #8b0029;box-shadow:0 .16em .65em rgba(26,23,21,.24)}
:where(.cs-root) .cs-head{display:flex;align-items:baseline;gap:.75em}
:where(.cs-root) .cs-title{flex:1;min-width:0;font:800 1.08em/1.3 "Nanum Notice","Noto Serif KR",serif}
:where(.cs-root) .cs-figure{font:700 1.65em/1 "Nanum Coding",monospace;letter-spacing:-.03em}
:where(.cs-root) .cs-unit{font-size:.88em;white-space:nowrap}
:where(.cs-root) .cs-line{margin-top:.12em;font-size:.92em;min-height:1.35em}
:where(.cs-root) .cs-card[data-tone=good] .cs-line,:where(.cs-root) .cs-card[data-tone=bad] .cs-line{font-weight:600;color:#8b0029}
:where(.cs-root) .cs-bar{position:relative;height:.95em;margin:.5em 0 .6em;background:#ddd5c6;overflow:hidden}
:where(.cs-root) .cs-zone{position:absolute;inset:0 auto 0 0;background:#8b0029}
:where(.cs-root) .cs-fill{position:absolute;inset:0;background:#1a1715;transform:scaleX(0);transform-origin:0 50%}
:where(.cs-root) .cs-needle{position:absolute;inset:0}
:where(.cs-root) .cs-needle::before{content:"";position:absolute;left:-3px;top:0;bottom:0;width:6px;background:#1a1715;border:solid #f6f1e7;border-width:0 1px}
:where(.cs-root) .cs-mark{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:#8b0029;box-shadow:0 0 0 1px #f6f1e7}
:where(.cs-root) .cs-foot{display:flex;align-items:center;justify-content:space-between;gap:.9em}
:where(.cs-root) .cs-pips{display:flex;gap:.4em}
:where(.cs-root) .cs-pip{width:.8em;height:.8em;border:2px solid rgba(26,23,21,.45);border-radius:50%}
:where(.cs-root) .cs-pip[data-pip=now]{border-color:#1a1715}
:where(.cs-root) .cs-pip[data-pip=made]{border-color:#8b0029;background:#8b0029}
:where(.cs-root) .cs-pip[data-pip=missed]{border-color:rgba(26,23,21,.45);background:linear-gradient(135deg,transparent 42%,#1a1715 42% 58%,transparent 58%)}
:where(.cs-root) .cs-keys{display:flex;flex-wrap:wrap;gap:.25em .85em;margin-left:auto;font-size:.88em}
:where(.cs-root) .cs-key{display:inline-flex;align-items:center;gap:.4em;white-space:nowrap}
:where(.cs-root) .cs-key kbd{padding:.2em .45em;background:#1a1715;color:#f6f1e7;font:700 .95em/1.1 "Nanum Coding",monospace}
`;

/** Things at the edges of the screen that the card must not touch. */
export const NEIGHBOURS = [
  '.hud .bc > *', '.hud .bl > *', '.hud .br > *', '.hud .tc > *', '.hud .tape > *', '.verdict',
  '.pa-dock', '.pa-eta-toast', '.pc-hint', '.pc-receipt', '.ku-act', '.ni-card', '.cj-card', '.cj-chip',
].join(',');

export interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export const CARD_BOTTOM_PX = 184;
export const CARD_GAP_PX = 10;

/**
 * Lowest place for the card, as the distance of its lower edge from the bottom of the window.
 * It climbs over whatever is in the way. Without any free place it stays at the usual one.
 */
export function placeCard(width: number, height: number, screenW: number, screenH: number, boxes: readonly Box[], base = CARD_BOTTOM_PX): number {
  const left = (screenW - width) / 2 - CARD_GAP_PX;
  const right = (screenW + width) / 2 + CARD_GAP_PX;
  const inWay = boxes.filter((b) => b.right > left && b.left < right && b.right > b.left && b.bottom > b.top);
  let bottom = base;
  for (let i = 0; i <= inWay.length; i++) {
    const low = screenH - bottom;
    const high = low - height;
    if (high < CARD_GAP_PX) break;
    const hit = inWay.find((b) => b.bottom > high - CARD_GAP_PX && b.top < low + CARD_GAP_PX);
    if (!hit) return Math.round(bottom);
    bottom = Math.max(bottom + 1, screenH - hit.top + CARD_GAP_PX);
  }
  return Math.max(0, Math.min(base, Math.round(screenH - height - CARD_GAP_PX)));
}

interface Parts {
  root: HTMLElement; style: HTMLElement; card: HTMLElement; title: HTMLElement; figure: HTMLElement; unit: HTMLElement;
  line: HTMLElement; bar: HTMLElement; zone: HTMLElement; fill: HTMLElement; needle: HTMLElement; pips: HTMLElement; keys: HTMLElement;
}
const SINK_AFTER_S = 0.8;

/** The compact card of the running challenge. The game goes on behind it. */
export class SportsPanel {
  private parts: Parts | null = null;
  private readonly was = new Map<string, string>();
  private bottom = CARD_BOTTOM_PX;
  private lowS = 0;
  private readonly headless: boolean;

  constructor(headless = false) { this.headless = headless; }

  private build(): Parts {
    const make = (tag: string, name: string, parent: HTMLElement): HTMLElement => {
      const e = document.createElement(tag);
      e.className = name;
      parent.append(e);
      return e;
    };
    const style = document.createElement('style');
    style.textContent = SPORTS_CSS;
    document.head.append(style);
    const root = make('div', 'cs-root', document.getElementById('ui') ?? document.body);
    const card = make('div', 'cs-card', root);
    const head = make('div', 'cs-head', card);
    const title = make('strong', 'cs-title', head);
    const figure = make('b', 'cs-figure', head);
    const unit = make('span', 'cs-unit', head);
    const line = make('p', 'cs-line', card);
    const bar = make('div', 'cs-bar', card);
    bar.setAttribute('aria-hidden', 'true');
    const zone = make('i', 'cs-zone', bar);
    const fill = make('i', 'cs-fill', bar);
    const needle = make('i', 'cs-needle', bar);
    const foot = make('div', 'cs-foot', card);
    const pips = make('div', 'cs-pips', foot);
    pips.setAttribute('aria-hidden', 'true');
    const keys = make('div', 'cs-keys', foot);
    return (this.parts = { root, style, card, title, figure, unit, line, bar, zone, fill, needle, pips, keys });
  }

  /** Runs f only when the value differs from the last frame. */
  private on(key: string, value: string, f: (v: string) => void): void {
    if (this.was.get(key) === value) return;
    this.was.set(key, value);
    f(value);
  }

  frame(view: PanelView | null, dt = 0): void {
    if (this.headless || typeof document === 'undefined') return;
    if (view === null) {
      if (this.parts && !this.parts.root.hidden) this.parts.root.hidden = true;
      return;
    }
    const p = this.parts ?? this.build();
    const fresh = p.root.hidden !== false || this.was.size === 0;
    p.root.hidden = false;
    this.on('title', view.title, (v) => { p.title.textContent = v; });
    this.on('figure', view.figure, (v) => { p.figure.textContent = v; });
    this.on('unit', view.unit, (v) => { p.unit.textContent = v; });
    this.on('line', view.line, (v) => { p.line.textContent = v; });
    this.on('tone', view.tone, (v) => { p.card.dataset.tone = v; });
    const { value, needle, zone, marks } = view.bar;
    this.on('needle', String(needle), () => { p.needle.style.display = needle ? '' : 'none'; p.fill.style.display = needle ? 'none' : ''; });
    this.on('value', value.toFixed(4), (v) => { if (needle) p.needle.style.transform = `translateX(${Number(v) * 100}%)`; else p.fill.style.transform = `scaleX(${v})`; });
    this.on('zone', zone ? zone.map((q) => q.toFixed(4)).join() : '', () => {
      p.zone.style.display = zone ? '' : 'none';
      if (zone) { p.zone.style.left = `${zone[0] * 100}%`; p.zone.style.width = `${(zone[1] - zone[0]) * 100}%`; }
    });
    this.on('marks', marks.map((q) => q.toFixed(4)).join(), () => {
      for (const old of [...p.bar.querySelectorAll('.cs-mark')]) old.remove();
      for (const at of marks) { const e = document.createElement('i'); e.className = 'cs-mark'; e.style.left = `${at * 100}%`; p.bar.append(e); }
    });
    this.on('pips', view.pips?.join() ?? '', () => { p.pips.replaceChildren(...(view.pips ?? []).map((q: Pip) => { const e = document.createElement('i'); e.className = 'cs-pip'; e.dataset.pip = q; return e; })); });
    this.on('keys', view.keys.flat().join(), () => {
      p.keys.replaceChildren(...view.keys.map(([key, label]) => {
        const e = document.createElement('span'), k = document.createElement('kbd');
        e.className = 'cs-key';
        k.textContent = key;
        e.append(k, label);
        return e;
      }));
    });
    this.place(p, dt, fresh);
  }

  /** Climbs at once when something appears below, and comes down a moment after it has gone. */
  private place(p: Parts, dt: number, fresh: boolean): void {
    const boxes: Box[] = [];
    for (const e of document.querySelectorAll<HTMLElement>(NEIGHBOURS)) {
      const box = e.getBoundingClientRect();
      // The photo hint fades in at a fixed place, so its place is always kept free.
      if (box.width === 0 || (!e.classList.contains('pc-hint') && getComputedStyle(e).visibility === 'hidden')) continue;
      boxes.push(box);
    }
    const { width, height } = p.card.getBoundingClientRect();
    const want = placeCard(width, height, innerWidth, innerHeight, boxes);
    this.lowS = want < this.bottom ? this.lowS + dt : 0;
    if (fresh || want > this.bottom || this.lowS > SINK_AFTER_S) { this.bottom = want; this.lowS = 0; }
    this.on('bottom', `${this.bottom}px`, (v) => { p.card.style.bottom = v; });
  }

  dispose(): void {
    this.parts?.root.remove();
    this.parts?.style.remove();
    this.parts = null;
    this.was.clear();
    this.bottom = CARD_BOTTOM_PX;
  }
}
