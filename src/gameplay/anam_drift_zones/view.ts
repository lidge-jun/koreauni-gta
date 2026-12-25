import { Cell, h } from '../../ui/dom.ts';
import { settings } from '../../ui/settings.ts';
import { MAX_STARS, starsOf, TOTAL_STARS } from './catalog.ts';
import type { DriftZone } from './catalog.ts';
import type { Run } from './controller.ts';
import type { DriftReceipt } from './ledger.ts';
import type { DriftMeter } from './meter.ts';

/** Seconds between two looks at what stands around the card. */
const LOOK_S = 0.2;

/**
 * Every selector starts at .adz-root with no specificity of its own, so nothing leaks out. Sizes are em of the size that src/ui uses.
 * The card hangs from the upper edge in the middle, above the car, and never takes the mouse.
 */
export const ANAM_DRIFT_ZONES_CSS = `
:where(.adz-root) { position: absolute; inset: 0; z-index: 8; pointer-events: none; font: 400 clamp(14px, calc(9px + .47vw), 26px)/1.4 "Plex KR", Pretendard, "Apple SD Gothic Neo", sans-serif; color: #1a1715; letter-spacing: -0.01em; word-break: keep-all; font-variant-numeric: tabular-nums; }
:where(.adz-root)[data-large="true"] { font-size: clamp(16px, calc(11px + .52vw), 30px); }
:where(.adz-root)[hidden] { display: none; }
:where(.adz-root) * { box-sizing: border-box; margin: 0; }
:where(.adz-root) .adz-card { position: absolute; left: 0; top: 0; width: min(25em, calc(100vw - 2em)); background: #f7f4ee; border: 1px solid #8b0029; }
:where(.adz-root) .adz-head { display: flex; align-items: center; justify-content: space-between; gap: 1em; padding: .26em .8em .3em; background: #8b0029; color: #f7f4ee; }
:where(.adz-root) .adz-head strong { overflow: hidden; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
:where(.adz-root) .adz-head span { font-size: .88em; white-space: nowrap; }
:where(.adz-root) .adz-body { display: flex; align-items: center; justify-content: space-between; gap: .9em; padding: .3em .8em .36em; }
:where(.adz-root) .adz-score { font: 700 2.05em/1.15 "Nanum Coding", monospace; letter-spacing: -.04em; white-space: nowrap; }
:where(.adz-root) .adz-times { margin-left: .5em; padding: .1em .5em .14em; border: 1px solid #8b0029; color: #8b0029; font: 700 1.1em/1.2 "Nanum Coding", monospace; white-space: nowrap; }
:where(.adz-root) .adz-times[data-tone="hot"] { background: #8b0029; color: #f7f4ee; }
:where(.adz-root) .adz-left { display: flex; align-items: center; min-width: 0; }
:where(.adz-root) .adz-right { text-align: right; white-space: nowrap; }
:where(.adz-root) .adz-stars { font-size: 1.3em; line-height: 1.15; letter-spacing: .06em; }
:where(.adz-root) .adz-stars i { color: #cfc3b6; font-style: normal; }
:where(.adz-root) .adz-stars .on { color: #8b0029; }
:where(.adz-root) .adz-line { font-size: .88em; }
:where(.adz-root) .adz-bar { height: .32em; background: #ddd3c8; }
:where(.adz-root) .adz-bar i { display: block; width: 100%; height: 100%; background: #8b0029; transform: scaleX(0); transform-origin: 0 50%; }
:where(.adz-root) .adz-foot { display: flex; justify-content: space-between; gap: 1em; padding: .3em .8em .36em; border-top: 1px solid rgba(139, 0, 41, .28); white-space: nowrap; }
:where(.adz-root) .adz-foot strong { color: #8b0029; font-weight: 700; }
`;

/** Things of the HUD and of other modules that the card keeps clear of. */
export const NEIGHBOURS = [
  '.hud .tl > *', '.hud .tc > *', '.hud .tr > *', '.hud .mid > *', '.hud .bl > *', '.hud .br > *', '.hud .bc > *', '.hud .tape > *', '.verdict', '.way',
  '.pa-dock', '.pa-eta-toast', '.pa-radio-toast', '.pc-hint', '.pc-receipt', '.ku-act', '.ni-card', '.cj-card', '.cj-chip', '.cs-card', '.ccx-card', '.afm-card', '.cb-card', '.ast-card', '.crc-card', '.cst-card', '.cq-card',
  // Modules that joined the game after 565b965. A name that is not on the page costs nothing.
  '.ade-card', '.cf-card', '.hw-card',
].join(',');

export interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export interface Spot { readonly left: number; readonly top: number }
export const TOP_PX = 24;
export const GAP_PX = 10;
const STEP_PX = 12;
/** The road in the middle of the screen stays in view: the card never reaches below this share of the window. */
const LOWEST = 0.5;

/** Free place nearest to the middle of the upper edge, or null when the upper half has none. */
export function placeCard(width: number, height: number, screenW: number, screenH: number, boxes: readonly Box[]): Spot | null {
  const centre = Math.round((screenW - width) / 2), solid = boxes.filter((b) => b.right > b.left && b.bottom > b.top);
  const free = (left: number, top: number): boolean => left >= GAP_PX && left + width <= screenW - GAP_PX && !solid.some((b) => b.left < left + width + GAP_PX && b.right > left - GAP_PX && b.top < top + height + GAP_PX && b.bottom > top - GAP_PX);
  let best: Spot | null = null, cost = Infinity;
  for (let top = TOP_PX; top + height <= screenH * LOWEST && top - TOP_PX < cost; top += STEP_PX) {
    for (let side = 0; side <= screenW / 2 && side * 1.5 + top - TOP_PX < cost; side += STEP_PX) {
      const left = free(centre - side, top) ? centre - side : free(centre + side, top) ? centre + side : null;
      if (left === null) continue;
      best = { left, top };
      cost = side * 1.5 + top - TOP_PX;
      break;
    }
  }
  return best;
}

export const pointsText = (n: number): string => n.toLocaleString('ko-KR');
export const wonText = (n: number): string => '+₩' + n.toLocaleString('ko-KR');
export const timesText = (multiplier: number): string => '×' + (Math.floor(multiplier * 10 + 1e-6) / 10).toFixed(1);
const goalText = (zone: DriftZone, score: number): string => {
  const stars = starsOf(zone, score);
  return stars === 3 ? '별 3개 달성' : '다음 별 ' + pointsText(zone.goals[stars]);
};

interface Live { readonly el: HTMLElement; readonly run: Readonly<Run>; readonly score: Cell; readonly times: Cell; readonly line: Cell; readonly stars: readonly HTMLElement[]; readonly bar: HTMLElement }

/** The card of a run and of its result. Between two runs the page holds nothing of it apart from the style sheet. */
export class DriftView {
  readonly #headless: boolean;
  #style: HTMLStyleElement | null = null;
  #root: HTMLElement | null = null;
  #live: Live | null = null;
  #result: { readonly el: HTMLElement; readonly receipt: DriftReceipt } | null = null;
  #score = -1;
  #tenths = -1;
  #percent = -1;
  #stars = -1;
  #lookS = 0;
  /** Size of the window at the last look. */
  #width = 0;
  #height = 0;
  #at: Spot | null = null;

  constructor(headless: boolean) { this.#headless = headless || typeof document === 'undefined'; }

  /** visible: false behind a menu, a drawer or the photo mode. */
  frame(dt: number, run: Readonly<Run> | null, meter: DriftMeter | null, receipt: DriftReceipt | null, visible: boolean): void {
    if (this.#headless) return;
    if (run ? this.#live?.run !== run : this.#live !== null) { this.#live?.el.remove(); this.#live = null; }
    if (this.#result && (run || this.#result.receipt !== receipt)) { this.#result.el.remove(); this.#result = null; }
    if (run && meter) { if (!this.#live) this.#openRun(run); this.#drawRun(this.#live!, meter); }
    else if (receipt && !this.#result) this.#openResult(receipt);
    const root = this.#root;
    if (!root) return;
    if (!this.#live && !this.#result) { this.#unmount(); return; }
    if (root.hidden === visible) root.hidden = !visible;
    // At once in a window of another size, where the place of the last look means nothing.
    if (visible && ((this.#lookS -= dt) <= 0 || innerWidth !== this.#width || innerHeight !== this.#height)) this.#place();
  }

  clear(): void {
    this.#live = null;
    this.#result = null;
    this.#unmount();
  }

  dispose(): void {
    this.clear();
    this.#style?.remove();
    this.#style = null;
  }

  // ---- parts

  #unmount(): void {
    this.#root?.remove();
    this.#root = null;
    this.#at = null;
  }

  #mount(el: HTMLElement): void {
    if (!this.#style) {
      this.#style = h<HTMLStyleElement>('style', { 'data-module': 'anam_drift_zones' }, ANAM_DRIFT_ZONES_CSS);
      document.head.append(this.#style);
    }
    if (!this.#root) {
      this.#root = h('div.adz-root', null);
      (document.getElementById('ui') ?? document.body).append(this.#root);
    }
    this.#root.dataset.large = String(settings.now.largeText);
    this.#root.append(el);
    this.#at = null;
    this.#lookS = 0;
  }

  #head(zone: DriftZone, note: string): HTMLElement { return h('header.adz-head', null, h('strong', null, zone.name), h('span', null, note)); }
  #starRow(stars: number): HTMLElement[] { return Array.from({ length: MAX_STARS }, (_, i) => h(i < stars ? 'i.on' : 'i', null, '★')); }

  #openRun(run: Readonly<Run>): void {
    const { zone } = run.course, score = h('b.adz-score', null), times = h('b.adz-times', null), line = h('p.adz-line', null), stars = this.#starRow(0), bar = h('i', null);
    const el = h('section.adz-card', { 'aria-label': '드리프트 존 점수' }, this.#head(zone, '드리프트 존'),
      h('div.adz-body', null, h('div.adz-left', null, score, times), h('div.adz-right', null, h('p.adz-stars', { 'aria-hidden': 'true' }, ...stars), line)), h('div.adz-bar', { 'aria-hidden': 'true' }, bar));
    this.#live = { el, run, score: new Cell(score), times: new Cell(times), line: new Cell(line), stars, bar };
    this.#score = this.#tenths = this.#percent = this.#stars = -1;
    this.#mount(el);
  }

  /** The page is only touched when something that can be read changes. */
  #drawRun({ run, score, times, line, stars, bar }: Live, meter: DriftMeter): void {
    const { zone } = run.course, points = meter.score, tenths = Math.floor(meter.multiplier * 10 + 1e-6), percent = Math.round(run.progress * 100), reached = starsOf(zone, points);
    if (points !== this.#score) { this.#score = points; score.text(pointsText(points)); }
    if (tenths !== this.#tenths) {
      this.#tenths = tenths;
      times.text(timesText(meter.multiplier));
      times.el.dataset.tone = tenths > 10 ? 'hot' : 'calm';
    }
    if (percent !== this.#percent) { this.#percent = percent; bar.style.transform = 'scaleX(' + percent / 100 + ')'; }
    if (reached === this.#stars) return;
    this.#stars = reached;
    line.text(goalText(zone, points));
    stars.forEach((q, i) => { q.classList.toggle('on', i < reached); });
  }

  #openResult(receipt: DriftReceipt): void {
    const { zone, score, stars, best, newBest, paid, bonus, total } = receipt;
    const el = h('section.adz-card', { role: 'status', 'aria-label': '드리프트 존 완주' }, this.#head(zone, '완주'),
      h('div.adz-body', null, h('b.adz-score', null, pointsText(score)), h('div.adz-right', null, h('p.adz-stars', { 'aria-label': '별 ' + stars + '개' }, ...this.#starRow(stars)), h('p.adz-line', null, (newBest ? '최고 기록' : '최고 ' + pointsText(best)) + ' · ' + goalText(zone, best)))),
      h('footer.adz-foot', null, h('span', null, '모은 별 ' + total + '/' + TOTAL_STARS), h('strong', null, paid + bonus > 0 ? wonText(paid + bonus) : '추가 상금 없음')));
    this.#result = { el, receipt };
    this.#mount(el);
  }

  /** Stays where it is until something else needs the place. Without a free place it waits unseen instead of covering something. */
  #place(): void {
    const resized = innerWidth !== this.#width || innerHeight !== this.#height;
    this.#lookS = LOOK_S;
    this.#width = innerWidth;
    this.#height = innerHeight;
    const el = this.#live?.el ?? this.#result?.el;
    if (!el) return;
    const boxes: Box[] = [];
    for (const e of document.querySelectorAll<HTMLElement>(NEIGHBOURS)) {
      const box = e.getBoundingClientRect(), style = getComputedStyle(e);
      if (box.width > 0 && style.visibility !== 'hidden' && style.opacity !== '0') boxes.push(box);
    }
    const { width, height } = el.getBoundingClientRect(), at = this.#at;
    if (at && !resized && !boxes.some((b) => b.left < at.left + width && b.right > at.left && b.top < at.top + height && b.bottom > at.top)) return;
    const next = placeCard(width, height, innerWidth, innerHeight, boxes);
    this.#at = next;
    el.style.visibility = next ? '' : 'hidden';
    if (!next) return;
    el.style.left = next.left + 'px';
    el.style.top = next.top + 'px';
  }
}
