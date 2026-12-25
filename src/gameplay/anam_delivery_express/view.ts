import { h } from '../../ui/dom.ts';
import { countdown } from '../../ui/format.ts';
import { settings } from '../../ui/settings.ts';
import { won } from './catalog.ts';
import type { DeliveryRun, Receipt } from './controller.ts';

/** Seconds between two looks at what else stands at the top of the screen. */
const LOOK_S = 0.2;
/** The receipt fades during its last moment, seconds. */
const FADE_S = 0.4;
const LATE_S = 15;
export const TICKET_TOP_PX = 6;
export const TICKET_GAP_PX = 8;
/** The radio card hangs 64 px below the upper edge, so the ticket keeps less room below itself than beside. */
export const TICKET_ROW_GAP_PX = 2;

/**
 * Every selector starts at .ade-root with no weight of its own, so nothing leaks out. The ticket is a strip along the upper edge, less than 72 px
 * tall in every text size: the radio card and the news of phone_apps begin below it.
 */
export const DELIVERY_CSS = `
:where(.ade-root) { position: absolute; inset: 0; z-index: 3; pointer-events: none; overflow: hidden; font: 400 13px/1.25 "Plex KR", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; color: #1a1715; letter-spacing: -.01em; word-break: keep-all; font-variant-numeric: tabular-nums; }
:where(.ade-root)[data-large="true"] { font-size: 15px; }
:where(.ade-root)[hidden] { display: none; }
:where(.ade-root) * { box-sizing: border-box; margin: 0; }
:where(.ade-root) .ade-card { position: absolute; top: 6px; left: 50%; width: min(29em, calc(100vw - 24px)); padding: .25em .75em .3em; background: #f6f1e7; border: 1px solid #1a1715; transition: opacity .35s ease; }
:where(.ade-root) .ade-card[data-fade="true"] { opacity: 0; }
:where(.ade-root) .ade-row { display: flex; align-items: center; gap: .9em; }
:where(.ade-root) .ade-what { flex: 1; min-width: 0; }
:where(.ade-root) .ade-what > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
:where(.ade-root) .ade-small { font-size: .85em; color: #5c544c; }
:where(.ade-root) .ade-main { font-weight: 600; }
:where(.ade-root) .ade-side { font: 700 1em/1 "Nanum Coding", monospace; color: #5c544c; white-space: nowrap; }
:where(.ade-root) .ade-figure { min-width: 2.6em; font: 700 1.55em/1 "Nanum Coding", monospace; text-align: right; white-space: nowrap; }
:where(.ade-root) .ade-foot { display: flex; align-items: center; gap: .6em; height: 1.2em; margin-top: .1em; font-size: .85em; color: #5c544c; white-space: nowrap; }
:where(.ade-root) .ade-bar { flex: 1; height: 5px; background: rgba(26, 23, 21, .16); overflow: hidden; }
:where(.ade-root) .ade-bar i { display: block; height: 100%; background: #1a1715; transform-origin: 0 50%; transition: transform .16s ease-out; }
:where(.ade-root) .ade-foot kbd { padding: .1em .4em; background: #1a1715; color: #f6f1e7; font: 700 .95em/1.1 "Nanum Coding", monospace; }
:where(.ade-root) .ade-foot [hidden] { display: none; }
:where(.ade-root) .ade-card[data-late="true"] .ade-figure, :where(.ade-root) .ade-card[data-tone="done"] .ade-figure { color: #8b0029; }
:where(.ade-root) .ade-card[data-worn="true"] .ade-pack { color: #8b0029; font-weight: 600; }
:where(.ade-root) .ade-card[data-worn="true"] .ade-bar i { background: #8b0029; }
:where(.ade-root) .ade-card[data-tone="done"] .ade-main { font-weight: 500; }
@media (prefers-reduced-motion: reduce) { :where(.ade-root) .ade-card, :where(.ade-root) .ade-bar i { transition: none; } }
`;

// ---- what the ticket says

export interface Ticket {
  readonly tone: 'run' | 'done' | 'failed';
  readonly small: string;
  readonly main: string;
  readonly side: string;
  readonly figure: string;
  /** Text in front of the bar. */ readonly pack: string;
  /** 0..1, or null without a bar. */ readonly bar: number | null;
  readonly escape: boolean;
  readonly late: boolean;
  readonly worn: boolean;
}

export function runTicket(run: DeliveryRun, distanceM: number): Ticket {
  const left = Math.max(0, Math.round(run.condition));
  return {
    tone: 'run', small: run.order.menu + ' · ' + run.order.customer, main: run.drop.label, side: Math.round(Math.max(0, distanceM)) + 'm', figure: countdown(run.leftS),
    pack: '포장 ' + left + '%', bar: run.condition / 100, escape: true, late: run.leftS <= LATE_S, worn: left < 40,
  };
}

export function receiptTicket(r: Receipt): Ticket {
  const base = { side: '', bar: null, escape: false, late: false, worn: false } as const;
  if (r.failure !== null) {
    const late = r.failure === 'late';
    return { ...base, tone: 'failed', small: '배달 실패 · ' + r.order.menu, main: late ? '제한 시간이 지났습니다' : '포장이 터져 돌려보냈습니다', figure: won(0), pack: '연속 배달이 끊겼습니다' };
  }
  const parts = ['배달료 ' + won(r.base), '속도 팁 ' + won(r.tip), ...(r.combo > 0 ? ['콤보 ' + won(r.combo)] : [])];
  return { ...base, tone: 'done', small: '배달 완료 · ' + r.order.menu + ' → ' + r.drop.label, main: parts.join(' + '), figure: won(r.paid), pack: r.streak + '연속 성공 · 최고 ' + r.best + '연속' };
}

// ---- where it stands

/** Everything that may stand near the upper edge. The ticket keeps off all of it. */
export const NEIGHBOURS = [
  '.hud .tl > *', '.hud .tc > *', '.hud .tr > *', '.hud .mid > *', '.hud .bl > *', '.hud .bc > *', '.hud .br > *', '.hud .tape > *', '.verdict', '.way',
  '.pa-dock', '.pa-eta-toast', '.pa-radio-toast', '.pc-hint', '.pc-receipt', '.afm-card', '.ccx-card', '.ast-card', '.ku-act', '.ni-card', '.cj-chip', '.cj-card', '.cs-card', '.crc-card', '.cb-card', '.cf-card', '.hw-card',
].join(', ');

export interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** The highest free place, and in that row the one nearest to the middle. Without any free place it stays at the top in the middle. */
export function placeTicket(width: number, height: number, screenW: number, screenH: number, boxes: readonly Box[]): { left: number; top: number } {
  const gap = TICKET_GAP_PX, below = TICKET_ROW_GAP_PX, middle = (screenW - width) / 2, solid = boxes.filter((b) => b.right > b.left && b.bottom > b.top);
  const rows = [TICKET_TOP_PX, ...solid.map((b) => b.bottom + below)].filter((y) => y >= TICKET_TOP_PX && y + height <= screenH - gap).sort((a, b) => a - b);
  for (const top of rows) {
    const inRow = solid.filter((b) => b.top < top + height + below && b.bottom > top - below);
    const free = [middle, ...inRow.flatMap((b) => [b.left - gap - width, b.right + gap])]
      .filter((x) => x >= Math.min(gap, middle) && x + width <= Math.max(screenW - gap, middle + width) && inRow.every((b) => b.right + gap <= x + 1e-6 || b.left - gap >= x + width - 1e-6))
      .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    if (free.length > 0) return { left: Math.round(free[0]!), top: Math.round(top) };
  }
  return { left: Math.round(middle), top: TICKET_TOP_PX };
}

interface Parts {
  readonly root: HTMLElement; readonly style: HTMLElement; readonly card: HTMLElement; readonly small: HTMLElement; readonly main: HTMLElement; readonly side: HTMLElement;
  readonly figure: HTMLElement; readonly pack: HTMLElement; readonly bar: HTMLElement; readonly fill: HTMLElement; readonly key: HTMLElement;
}

/** The ticket of the running delivery, and for a moment the receipt. The page holds nothing of it before the first order. */
export class DeliveryView {
  readonly #headless: boolean;
  #parts: Parts | null = null;
  readonly #was = new Map<string, string>();
  #lookS = 0;

  constructor(headless = false) { this.#headless = headless || typeof document === 'undefined'; }

  /** ticket: null shows nothing. leftS: seconds until a receipt goes. */
  frame(dt: number, ticket: Ticket | null, leftS = Infinity): void {
    if (this.#headless) return;
    if (ticket === null) { if (this.#parts) this.#set('hidden', 'true', () => { this.#parts!.root.hidden = true; }); return; }
    const p = (this.#parts ??= this.#build()), { dataset } = p.card;
    const words: readonly (readonly [string, HTMLElement, string])[] = [['small', p.small, ticket.small], ['main', p.main, ticket.main], ['side', p.side, ticket.side], ['figure', p.figure, ticket.figure], ['pack', p.pack, ticket.pack]];
    for (const [name, el, value] of words) this.#set(name, value, (v) => { el.textContent = v; });
    this.#set('tone', ticket.tone, (v) => { dataset.tone = v; });
    this.#set('late', String(ticket.late), (v) => { dataset.late = v; });
    this.#set('worn', String(ticket.worn), (v) => { dataset.worn = v; });
    this.#set('fade', String(leftS < FADE_S), (v) => { dataset.fade = v; });
    this.#set('bar', ticket.bar === null ? '' : Math.min(1, Math.max(0, ticket.bar)).toFixed(3), (v) => {
      p.bar.hidden = v === '';
      if (v !== '') p.fill.style.transform = 'scaleX(' + v + ')';
    });
    this.#set('escape', String(ticket.escape), (v) => { p.key.hidden = v !== 'true'; });
    this.#set('large', String(settings.now.largeText), (v) => { p.root.dataset.large = v; });
    const fresh = this.#was.get('hidden') !== 'false';
    this.#set('hidden', 'false', () => { p.root.hidden = false; });
    this.#lookS -= dt;
    if (fresh || this.#lookS <= 0) this.#place(p);
  }

  /** Runs f only when the value differs from the last frame. */
  #set(name: string, value: string, f: (v: string) => void): void {
    if (this.#was.get(name) === value) return;
    this.#was.set(name, value);
    f(value);
  }

  #build(): Parts {
    const small = h('span.ade-small', null), main = h('strong.ade-main', null), side = h('b.ade-side', null), figure = h('b.ade-figure', null);
    const pack = h('span.ade-pack', null), fill = h('i', null), bar = h('div.ade-bar', { 'aria-hidden': 'true' }, fill), key = h('span.ade-key', null, h('kbd', null, 'Esc'), ' 취소');
    const card = h('section.ade-card', { role: 'region', 'aria-label': '배달 주문표' }, h('div.ade-row', null, h('div.ade-what', null, small, main), side, figure), h('div.ade-foot', null, pack, bar, key));
    const root = h('div.ade-root', null, card), style = h('style', null, DELIVERY_CSS);
    document.head.append(style);
    (document.getElementById('ui') ?? document.body).append(root);
    return { root, style, card, small, main, side, figure, pack, bar, fill, key };
  }

  #place(p: Parts): void {
    this.#lookS = LOOK_S;
    const boxes: Box[] = [];
    for (const e of document.querySelectorAll<HTMLElement>(NEIGHBOURS)) {
      const box = e.getBoundingClientRect();
      if (box.width === 0) continue;
      const style = getComputedStyle(e);
      if (style.visibility !== 'hidden' && style.opacity !== '0') boxes.push(box);
    }
    const { width, height } = p.card.getBoundingClientRect(), { left, top } = placeTicket(width, height, innerWidth, innerHeight, boxes);
    this.#set('left', left + 'px', (v) => { p.card.style.left = v; });
    this.#set('top', top + 'px', (v) => { p.card.style.top = v; });
  }

  dispose(): void {
    this.#parts?.root.remove();
    this.#parts?.style.remove();
    this.#parts = null;
    this.#was.clear();
    this.#lookS = 0;
  }
}
