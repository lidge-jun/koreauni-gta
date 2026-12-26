import { h } from '../../ui/dom.ts';
import { countdown } from '../../ui/format.ts';
import { settings } from '../../ui/settings.ts';
import { NEIGHBOURS as DRIFT_NEIGHBOURS, placeCard } from '../anam_drift_zones/view.ts';
import type { Box } from '../anam_drift_zones/view.ts';
import { LEAVE_S, won } from './catalog.ts';
import type { TaxiReceipt, TaxiRun } from './controller.ts';

export type { Box };

/** Seconds between two looks at what stands around the card. */
const LOOK_S = 0.2;
/** Seconds that a better place has to stay free before the card goes back to it. */
const RETURN_S = 1.5;
const LATE_S = 15;

/**
 * Every selector starts at .atd-root with no weight of its own, so nothing leaks out. Sizes are em of the size that src/ui uses.
 * The card is the meter of a taxi: it hangs from the upper edge and never takes the mouse.
 */
export const TAXI_CSS = `
:where(.atd-root) { position: absolute; inset: 0; z-index: 8; pointer-events: none; font: 400 clamp(13px, calc(8.5px + .4vw), 24px)/1.35 "Plex KR", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; color: #1a1715; letter-spacing: -.01em; word-break: keep-all; font-variant-numeric: tabular-nums; }
:where(.atd-root)[data-large="true"] { font-size: clamp(15px, calc(10.5px + .46vw), 28px); }
:where(.atd-root)[hidden], :where(.atd-root) [hidden] { display: none; }
:where(.atd-root) * { box-sizing: border-box; margin: 0; }
:where(.atd-root) .atd-card { position: absolute; left: 0; top: 0; width: min(25em, calc(100vw - 2em)); background: #f7f4ee; border: 1px solid #8b0029; }
:where(.atd-root) .atd-head { display: flex; align-items: baseline; justify-content: space-between; gap: 1em; padding: .28em .8em .32em; background: #8b0029; color: #f7f4ee; white-space: nowrap; }
:where(.atd-root) .atd-title { overflow: hidden; font-weight: 700; text-overflow: ellipsis; }
:where(.atd-root) .atd-note { font-size: .88em; }
:where(.atd-root) .atd-body { display: flex; align-items: center; gap: .7em; padding: .4em .8em .3em; }
:where(.atd-root) .atd-arrow { flex: none; width: 1.9em; height: 1.9em; fill: #8b0029; }
:where(.atd-root) .atd-where { flex: 1; min-width: 0; }
:where(.atd-root) .atd-main { display: block; overflow: hidden; font-weight: 700; font-size: 1.1em; text-overflow: ellipsis; white-space: nowrap; }
:where(.atd-root) .atd-line { font-size: .9em; }
:where(.atd-root) .atd-figure { font: 700 1.9em/1.1 "Nanum Coding", monospace; letter-spacing: -.04em; white-space: nowrap; }
:where(.atd-root) .atd-card[data-late="true"] .atd-figure, :where(.atd-root) .atd-card[data-tone="done"] .atd-figure { color: #8b0029; }
:where(.atd-root) .atd-foot { display: flex; align-items: center; gap: .7em; padding: .28em .8em .4em; font-size: .9em; white-space: nowrap; }
:where(.atd-root) .atd-bar { flex: 1; height: .42em; background: #ddd3c8; overflow: hidden; }
:where(.atd-root) .atd-bar i { display: block; height: 100%; background: #1a1715; transform-origin: 0 50%; transition: transform .16s ease-out; }
:where(.atd-root) .atd-card[data-rough="true"] .atd-bar i { background: #8b0029; }
:where(.atd-root) .atd-card[data-rough="true"] .atd-mood { color: #8b0029; font-weight: 700; }
:where(.atd-root) .atd-foot kbd { padding: .06em .4em; background: #1a1715; color: #f7f4ee; font: 700 .92em/1.2 "Nanum Coding", monospace; }
@media (prefers-reduced-motion: reduce) { :where(.atd-root) .atd-bar i { transition: none; } }
`;

// ---- what the card says

export interface Card {
  readonly tone: 'run' | 'done' | 'failed';
  readonly title: string;
  readonly note: string;
  /** Radians to the right, or null without an arrow. */ readonly turn: number | null;
  readonly main: string;
  readonly line: string;
  readonly figure: string;
  readonly mood: string;
  /** 0..1, or null without a bar. */ readonly bar: number | null;
  readonly escape: boolean;
  readonly late: boolean;
  readonly rough: boolean;
}

export const distanceText = (m: number): string => (m >= 1000 ? (m / 1000).toFixed(1) + 'km' : Math.round(Math.max(0, m) / 10) * 10 + 'm');

export function runCard(run: TaxiRun): Card {
  const mood = run.comfort > 0 ? Math.max(1, Math.round(run.comfort)) : 0;
  return {
    tone: 'run', title: run.ride.passenger, note: '기본 ' + won(run.ride.basePay), turn: run.awayS > 0 ? null : run.turn, main: run.to.label,
    line: run.awayS > 0 ? '차로 돌아가세요 · ' + Math.max(1, Math.ceil(LEAVE_S - run.awayS)) + '초' : run.near ? '금색 표시 안에 차를 세우세요' : distanceText(run.distanceM) + ' 남음',
    figure: countdown(run.leftS), mood: '승차감 ' + mood + '%', bar: run.comfort / 100, escape: true, late: run.leftS <= LATE_S, rough: mood < 50,
  };
}

export function receiptCard(r: TaxiReceipt): Card {
  const base = { turn: null, bar: null, escape: false, late: false, rough: false } as const;
  if (r.failure !== null) return {
    ...base, tone: 'failed', title: '운행 실패', note: r.ride.passenger, main: r.failure === 'late' ? '제한 시간이 지났습니다' : '손님이 중간에 내렸습니다',
    line: r.failure === 'late' ? '손님이 걸어가기로 했습니다' : '부딪히지 않게 몰아야 합니다', figure: won(0), mood: '연속 운행이 끊겼습니다',
  };
  const tips = [...(r.time > 0 ? ['시간 팁 ' + won(r.time)] : []), ...(r.smooth > 0 ? ['승차감 팁 ' + won(r.smooth)] : []), ...(r.combo > 0 ? ['연속 ' + won(r.combo)] : [])];
  return {
    ...base, tone: 'done', title: '운행 완료', note: r.to.label, main: '기본 ' + won(r.base), line: tips.length > 0 ? tips.join(' + ') : '팁 없음', figure: won(r.paid),
    mood: r.streak + '연속 · 최고 ' + r.best + '연속 · 누적 ' + r.done.toLocaleString('ko-KR') + '회',
  };
}

// ---- where it stands

/** Things of the HUD and of other modules that the card keeps clear of. */
export const NEIGHBOURS = DRIFT_NEIGHBOURS + ',.adz-card,.relock.on,.dyn .say';

interface Parts {
  readonly root: HTMLElement; readonly style: HTMLElement; readonly card: HTMLElement; readonly title: HTMLElement; readonly note: HTMLElement; readonly arrow: SVGElement; readonly main: HTMLElement; readonly line: HTMLElement;
  readonly figure: HTMLElement; readonly mood: HTMLElement; readonly bar: HTMLElement; readonly fill: HTMLElement; readonly key: HTMLElement;
}
const WORDS = ['title', 'note', 'main', 'line', 'figure', 'mood'] as const;
const SVG = 'http://www.w3.org/2000/svg';

/** The card of the running ride, and for a moment the receipt. The page holds nothing of it before the first passenger. */
export class TaxiView {
  readonly #headless: boolean;
  #parts: Parts | null = null;
  readonly #was = new Map<string, string>();
  #lookS = 0;
  /** Seconds that a better place than the present one has been free. */
  #betterS = 0;
  /** Size of the window at the last look, and where the card stands. */
  #width = 0;
  #height = 0;
  /** Sees notices open, so that the card steps aside before they are painted. */
  #watch: MutationObserver | null = null;
  #at: { readonly left: number; readonly top: number } | null = null;

  constructor(headless = false) { this.#headless = headless || typeof document === 'undefined'; }

  /** null shows nothing. */
  frame(dt: number, card: Card | null): void {
    if (this.#headless) return;
    if (card === null) {
      if (this.#parts) this.#set('hidden', 'true', () => { this.#parts!.root.hidden = true; this.#watch?.disconnect(); });
      return;
    }
    const p = (this.#parts ??= this.#build()), { dataset } = p.card;
    for (const name of WORDS) this.#set(name, card[name], (v) => { p[name].textContent = v; });
    this.#set('tone', card.tone, (v) => { dataset.tone = v; });
    this.#set('late', String(card.late), (v) => { dataset.late = v; });
    this.#set('rough', String(card.rough), (v) => { dataset.rough = v; });
    this.#set('turn', card.turn === null ? '' : String(Math.round((card.turn * 180) / Math.PI / 3) * 3), (v) => {
      p.arrow.style.display = v === '' ? 'none' : '';
      if (v !== '') p.arrow.style.transform = 'rotate(' + v + 'deg)';
    });
    this.#set('bar', card.bar === null ? '' : Math.min(1, Math.max(0, card.bar)).toFixed(2), (v) => {
      p.bar.hidden = v === '';
      if (v !== '') p.fill.style.transform = 'scaleX(' + v + ')';
    });
    this.#set('escape', String(card.escape), (v) => { p.key.hidden = v !== 'true'; });
    this.#set('large', String(settings.now.largeText), (v) => { p.root.dataset.large = v; });
    const fresh = this.#was.get('hidden') !== 'false';
    this.#set('hidden', 'false', () => { p.root.hidden = false; this.#listen(p); });
    this.#lookS -= dt;
    this.#betterS += dt;
    // At once in a window of another size, where the place of the last look means nothing.
    if (fresh || this.#lookS <= 0 || innerWidth !== this.#width || innerHeight !== this.#height) this.#place(p);
  }

  /** Runs f only when the value differs from the last frame. */
  #set(name: string, value: string, f: (v: string) => void): void {
    if (this.#was.get(name) === value) return;
    this.#was.set(name, value);
    f(value);
  }

  #build(): Parts {
    const title = h('strong.atd-title', null), note = h('span.atd-note', null), main = h('strong.atd-main', null), line = h('p.atd-line', null), figure = h('b.atd-figure', null);
    const mood = h('span.atd-mood', null), fill = h('i', null), bar = h('div.atd-bar', { 'aria-hidden': 'true' }, fill), key = h('span.atd-key', null, h('kbd', null, 'Esc'), ' 포기');
    const arrow = document.createElementNS(SVG, 'svg'), path = document.createElementNS(SVG, 'path');
    arrow.setAttribute('class', 'atd-arrow');
    arrow.setAttribute('viewBox', '0 0 24 24');
    arrow.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', 'M12 1.5 21 21l-9-4.6L3 21z');
    arrow.append(path);
    const body = h('div.atd-body', null, h('div.atd-where', null, main, line), figure);
    body.prepend(arrow);
    const card = h('section.atd-card', { role: 'region', 'aria-label': '콜택시 운행' }, h('header.atd-head', null, title, note), body, h('div.atd-foot', null, mood, bar, key));
    const root = h('div.atd-root', null, card), style = h('style', { 'data-module': 'anam_taxi_dispatch' }, TAXI_CSS);
    document.head.append(style);
    (document.getElementById('ui') ?? document.body).append(root);
    return { root, style, card, title, note, arrow, main, line, figure, mood, bar, fill, key };
  }

  /** The browser calls back after the scripts of a frame and before it paints. Words and numbers that change are of no interest. */
  #listen(p: Parts): void {
    if (typeof MutationObserver === 'undefined' || !p.root.parentElement) return;
    this.#watch ??= new MutationObserver((list) => {
      if (this.#parts && list.some((m) => !this.#parts!.root.contains(m.target) && (m.type === 'attributes' || [...m.addedNodes].some((n) => n.nodeType === 1)))) this.#place(this.#parts);
    });
    this.#watch.observe(p.root.parentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  }

  /** Stays where it is until something else needs the place, or a better one has been free for a while. Without a free place it waits unseen instead of covering something. */
  #place(p: Parts): void {
    const resized = innerWidth !== this.#width || innerHeight !== this.#height;
    this.#lookS = LOOK_S;
    this.#width = innerWidth;
    this.#height = innerHeight;
    const boxes: Box[] = [];
    for (const e of document.querySelectorAll<HTMLElement>(NEIGHBOURS)) {
      const box = e.getBoundingClientRect();
      if (box.width === 0) continue;
      const style = getComputedStyle(e);
      // A notice that has just been switched on starts its way in with an opacity of 0.
      if (style.visibility !== 'hidden' && (style.opacity !== '0' || e.classList.contains('on'))) boxes.push(box);
    }
    const { width, height } = p.card.getBoundingClientRect(), at = this.#at;
    const next = placeCard(width, height, innerWidth, innerHeight, boxes), better = at !== null && next !== null && next.top < at.top;
    if (!better) this.#betterS = 0;
    const free = at !== null && !boxes.some((b) => b.left < at.left + width && b.right > at.left && b.top < at.top + height && b.bottom > at.top);
    if (free && !resized && !(better && this.#betterS >= RETURN_S)) return;
    this.#betterS = 0;
    this.#at = next;
    p.card.style.visibility = next ? '' : 'hidden';
    if (!next) return;
    p.card.style.left = next.left + 'px';
    p.card.style.top = next.top + 'px';
  }

  dispose(): void {
    this.#watch?.disconnect();
    this.#watch = null;
    this.#parts?.root.remove();
    this.#parts?.style.remove();
    this.#parts = null;
    this.#at = null;
    this.#was.clear();
    this.#lookS = this.#betterS = this.#width = this.#height = 0;
  }
}
