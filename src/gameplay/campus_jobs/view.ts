import { h } from '../../ui/dom.ts';
import { countdown } from '../../ui/format.ts';
import { settings } from '../../ui/settings.ts';
import { FOCUS_S, SHIFT_ORDERS, SHIFT_S, STUDY_S } from './catalog.ts';
import type { BaristaRun, CampusJobs, FrontPage, StudyRun } from './jobs.ts';

/** Seconds a front page stays. The time stands still behind photo mode and menus. */
export const FRONT_S = 7;
/** Seconds between two looks at the text size, the cards of others and the height of the subtitles. */
const LOOK_S = 0.2;

/**
 * Every selector starts at .cj-root with no specificity of its own, so nothing leaks out. Sizes are em of the size that src/ui uses.
 * The card stands above the prompt, the subtitles and the hint of the photo challenge; --cj-lift raises it over long subtitles. The chips
 * stand left of the column that .verdict and the stamp card use, and under the clock in the middle when the window is too narrow for that.
 * One above the other they reach down to the stamp card and to the news of phone_apps, so the lower chip leaves while one of these is there.
 * From 1680 pixels on they stand side by side above both.
 */
export const CAMPUS_JOBS_CSS = `
:where(.cj-root) { position: absolute; inset: 0; z-index: 60; pointer-events: none; font: 400 clamp(14px, calc(9px + .47vw), 26px)/1.45 "Plex KR", Pretendard, "Apple SD Gothic Neo", sans-serif; color: #1a1715; letter-spacing: -0.01em; word-break: keep-all; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
:where(.cj-root)[data-large="true"] { font-size: clamp(16px, calc(11px + .52vw), 30px); }
:where(.cj-root)[hidden] { display: none; }
:where(.cj-root) * { box-sizing: border-box; margin: 0; }
:where(.cj-root) .cj-card { position: absolute; left: 50%; bottom: max(184px, 14em, var(--cj-lift, 0px)); width: min(33em, calc(100vw - 42em)); transform: translateX(-50%); background: #f6f1e7; border: 1px solid #1a1715; }
:where(.cj-root) .cj-head { display: flex; justify-content: space-between; align-items: baseline; gap: 1em; padding: .4em .85em; border-bottom: 1px solid rgba(26, 23, 21, .22); font-size: .86em; }
:where(.cj-root) .cj-head b { font-weight: 600; }
:where(.cj-root) .cj-head span { color: #5c544c; white-space: nowrap; }
:where(.cj-root) .cj-head em { margin-left: .8em; font: 700 1.15em/1 "Nanum Coding", monospace; color: #8b0029; }
:where(.cj-root) .cj-say { padding: .55em .85em .5em; }
:where(.cj-root) .cj-say small { display: block; font-size: .82em; color: #5c544c; }
:where(.cj-root) .cj-say p { font-size: 1.06em; font-weight: 600; line-height: 1.4; }
:where(.cj-root) .cj-keys { display: grid; grid-template-columns: repeat(3, 1fr); gap: .4em; padding: 0 .85em .65em; }
:where(.cj-root) .cj-key { display: flex; align-items: center; gap: .5em; padding: .35em .5em .35em .35em; border: 1px solid rgba(26, 23, 21, .34); font-size: .92em; line-height: 1.25; }
:where(.cj-root) .cj-key kbd { flex: none; min-width: 1.7em; padding: .36em 0; background: #1a1715; color: #f6f1e7; font: 700 1em/1 "Nanum Coding", monospace; text-align: center; }
:where(.cj-root) .cj-key[data-mark="right"] { border-color: #1a1715; background: #1a1715; color: #f6f1e7; }
:where(.cj-root) .cj-key[data-mark="right"] kbd { background: #f6f1e7; color: #1a1715; }
:where(.cj-root) .cj-key[data-mark="wrong"] { border-color: #8b0029; color: #8b0029; text-decoration: line-through; }
:where(.cj-root) .cj-key[data-mark="wrong"] kbd { background: #8b0029; }
:where(.cj-root) .cj-bar { height: 4px; background: rgba(26, 23, 21, .14); overflow: hidden; }
:where(.cj-root) .cj-bar i { display: block; height: 100%; background: #8b0029; transform-origin: 0 50%; }
:where(.cj-root) .cj-front { padding: .6em 1em .7em; text-align: center; animation: cj-in 180ms cubic-bezier(.2, .8, .3, 1); }
:where(.cj-root) .cj-mast { display: flex; justify-content: space-between; align-items: baseline; padding-bottom: .3em; border-bottom: 3px double #1a1715; font-size: .8em; color: #5c544c; }
:where(.cj-root) .cj-mast b { font: 800 1.5em/1.1 "Nanum Notice", "Plex KR", serif; color: #8b0029; }
:where(.cj-root) .cj-title { padding: .5em 0 .4em; font: 800 1.4em/1.35 "Nanum Notice", "Plex KR", serif; text-wrap: balance; }
:where(.cj-root) .cj-by { font-size: .86em; color: #5c544c; }
:where(.cj-root) .cj-by b { font: 700 1.1em/1 "Nanum Coding", monospace; color: #1a1715; }
:where(.cj-root) .cj-chips { position: absolute; top: 1.5em; right: max(25.4em, 414px); width: 7em; display: grid; gap: .35em; }
:where(.cj-root) .cj-chip { padding: .3em .55em .35em; background: #f6f1e7; border: 1px solid #1a1715; }
:where(.cj-root) .cj-chip p { display: flex; justify-content: space-between; align-items: baseline; font-size: .8em; white-space: nowrap; }
:where(.cj-root) .cj-chip b { font: 700 1.05em/1.3 "Nanum Coding", monospace; }
:where(.cj-root) .cj-chip strong { display: block; font-size: .86em; font-weight: 600; line-height: 1.35; white-space: nowrap; }
:where(.cj-root) .cj-chip[data-chip="focus"] { background: #8b0029; border-color: #8b0029; color: #f6f1e7; }
:where(.cj-root) .cj-chip .cj-bar { height: 2px; margin-top: .25em; background: rgba(246, 241, 231, .3); }
:where(.cj-root) .cj-chip .cj-bar i { background: #f6f1e7; }
:where(.cj-root) .cj-chip[data-near="true"] b, :where(.cj-root) .cj-chip[data-near="true"] strong { color: #8b0029; }
@keyframes cj-in { from { opacity: 0; } }
:where(.cj-root)[data-busy="true"] .cj-chip[data-chip="press"] { display: none; }
@media (min-width: 1680px) { :where(.cj-root) .cj-chips { grid-auto-flow: column; grid-auto-columns: 7em; align-items: start; width: auto; } :where(.cj-root)[data-busy="true"] .cj-chip[data-chip="press"] { display: block; } }
@media (min-width: 1680px) and (max-width: 2259px) { :where(.cj-root)[data-large="true"] .cj-chips { grid-auto-flow: row; } :where(.cj-root)[data-large="true"][data-busy="true"] .cj-chip[data-chip="press"] { display: none; } }
@media (max-width: 1359px) { :where(.cj-root) .cj-chips { right: 25.4em; } }
@media (max-width: 1279px) { :where(.cj-root) .cj-chips { top: 8.8em; right: calc(50% - 3.5em); } }
@media (max-width: 1659px) { :where(.cj-root)[data-large="true"] .cj-chips { top: 8.8em; right: calc(50% - 3.5em); } }
@media (max-width: 860px) { :where(.cj-root) .cj-card { bottom: 17em; width: calc(100vw - 2em); } }
@media (max-width: 930px) { :where(.cj-root) .cj-chips, :where(.cj-root)[data-large="true"] .cj-chips { top: 30%; right: auto; left: 1em; } }
@media (prefers-reduced-motion: reduce) { :where(.cj-root) .cj-front { animation: none; } }
`;

const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');
const scale = (share: number): string => 'scaleX(' + Math.max(0, Math.min(1, share)).toFixed(3) + ')';

interface Card {
  readonly key: string;
  readonly el: HTMLElement;
  /** Parts that change from frame to frame. */
  readonly time: HTMLElement | null;
  readonly fill: HTMLElement | null;
}
interface Chip { readonly el: HTMLElement; readonly value: HTMLElement; readonly name: HTMLElement | null; readonly fill: HTMLElement | null }

/** phone_apps marks #ui in photo mode; src/ui marks its own layer while the phone camera is up. */
const inPhotoView = (): boolean => document.querySelector('#ui.pa-photo-active, #ui .ui.shooting') !== null;

/** One card at the bottom and up to two chips at the top. The page holds nothing of it until there is something to show, and it never takes the mouse. */
export class JobsView {
  readonly #headless: boolean;
  #style: HTMLStyleElement | null = null;
  #root: HTMLElement | null = null;
  #chips: HTMLElement | null = null;
  #card: Card | null = null;
  #focus: Chip | null = null;
  #press: Chip | null = null;
  #front: FrontPage | null = null;
  #frontLeftS = 0;
  /** Seconds until the next look at what stands around. */
  #lookS = 0;

  constructor(headless: boolean) {
    this.#headless = headless || typeof document === 'undefined';
  }

  /** The front page on screen, or waiting for it. */
  get front(): FrontPage | null { return this.#frontLeftS > 0 ? this.#front : null; }

  frame(dt: number, jobs: CampusJobs, playing: boolean): void {
    if (jobs.front !== this.#front) { this.#front = jobs.front; this.#frontLeftS = this.#front ? FRONT_S : 0; }
    // Most of the time there is nothing to show, and then the page is not even looked at.
    const idle = !jobs.routine && this.#frontLeftS <= 0 && jobs.focusS <= 0 && !jobs.assignment;
    const visible = playing && !idle && (this.#headless || !inPhotoView()), calm = visible && !jobs.suspended;
    if (calm) this.#frontLeftS = Math.max(0, this.#frontLeftS - dt);
    if (this.#headless) return;

    const r = visible ? jobs.routine : null, front = calm ? this.front : null, focusS = calm ? jobs.focusS : 0, site = calm ? jobs.assignment : null;
    if (!r && !front && focusS <= 0 && !site) { if (this.#root) this.#root.hidden = true; return; }

    const root = this.#mount();
    root.hidden = false;
    if ((this.#lookS -= dt) <= 0) { this.#lookS = LOOK_S; this.#lookAround(root); }
    if (r?.kind === 'barista') this.#drawShift(r);
    else if (r) this.#drawStudy(r as StudyRun);
    else if (front) this.#show('front:' + front.issue, () => ({ el: this.#page(front), time: null, fill: null }));
    else this.#dropCard();
    this.#drawFocus(focusS);
    this.#drawPress(site?.name ?? null, jobs.assignmentM ?? 0, jobs.canFile);
  }

  clear(): void {
    this.#front = null;
    this.#frontLeftS = 0;
    this.#card = this.#focus = this.#press = null;
    this.#lookS = 0;
    this.#root?.remove();
    this.#root = this.#chips = null;
  }

  dispose(): void {
    this.clear();
    this.#style?.remove();
    this.#style = null;
  }

  // ---- page

  #mount(): HTMLElement {
    if (!this.#style) {
      this.#style = h<HTMLStyleElement>('style', { 'data-module': 'campus_jobs' }, CAMPUS_JOBS_CSS);
      document.head.append(this.#style);
    }
    if (!this.#root) {
      this.#chips = h('div.cj-chips', null);
      this.#root = h('div.cj-root', null, this.#chips);
      (document.getElementById('ui') ?? document.body).append(this.#root);
    }
    return this.#root;
  }

  #lookAround(root: HTMLElement): void {
    root.dataset.large = String(settings.now.largeText);
    root.dataset.busy = String(document.querySelector('.pc-receipt.on, .pa-eta-toast.on') !== null);
    const middle = document.querySelector('.hud .bc');
    if (middle) root.style.setProperty('--cj-lift', Math.ceil(window.innerHeight - middle.getBoundingClientRect().top + 6) + 'px');
  }

  #show(key: string, make: () => Omit<Card, 'key'>): Card {
    if (this.#card?.key !== key) {
      this.#dropCard();
      this.#card = { key, ...make() };
      this.#root!.append(this.#card.el);
    }
    return this.#card!;
  }

  #dropCard(): void {
    this.#card?.el.remove();
    this.#card = null;
  }

  #drawShift(r: Readonly<BaristaRun>): void {
    const order = r.orders[Math.min(r.index, r.orders.length - 1)]!, { answer } = r;
    const card = this.#show('shift:' + r.index + ':' + (answer ? answer.picked : '-'), () => {
      const time = h('em', null), fill = h('i', null);
      const said = answer ? (answer.right ? '딩동! ' + order.drink.name + ' 나왔습니다.' : '앗, 저는 ' + order.drink.name + ' 시켰는데요.') : order.line;
      const mark = (i: number): string | null => (!answer ? null : order.options[i] === order.drink ? 'right' : i === answer.picked ? 'wrong' : null);
      return {
        time, fill,
        el: h('section.cj-card', { 'aria-label': '카페 알바' },
          h('header.cj-head', null, h('b', null, r.spot.label + ', 주문 ' + (r.index + 1) + '/' + SHIFT_ORDERS), h('span', null, 'Esc 그만두기', time)),
          h('div.cj-say', { role: 'status' }, h('small', null, order.customer), h('p', null, said)),
          h('div.cj-keys', null, ...order.options.map((o, i) => h('div.cj-key', { 'data-mark': mark(i) }, h('kbd', null, String(i + 1)), h('span', null, o.name)))),
          h('div.cj-bar', null, fill)),
      };
    });
    this.#clock(card, r.leftS, r.leftS / SHIFT_S);
  }

  #drawStudy(r: Readonly<StudyRun>): void {
    const card = this.#show('study', () => {
      const time = h('em', null), fill = h('i', null);
      return {
        time, fill,
        el: h('section.cj-card', { 'aria-label': '집중 공부' },
          h('header.cj-head', null, h('b', null, r.spot.label), h('span', null, '움직이거나 Esc를 누르면 취소', time)),
          h('div.cj-say', { role: 'status' }, h('small', null, '시험기간 집중 공부'), h('p', null, r.line)),
          h('div.cj-bar', null, fill)),
      };
    });
    this.#clock(card, STUDY_S - r.t, r.t / STUDY_S);
  }

  #page(f: FrontPage): HTMLElement {
    return h('section.cj-card.cj-front', { role: 'status' },
      h('div.cj-mast', null, h('span', null, '1면'), h('b', null, '고대신문'), h('span', null, '취재 ' + f.issue + '호')),
      h('p.cj-title', null, f.headline),
      h('p.cj-by', null, f.site + (f.method === 'photo' ? ' 현장 사진' : ' 현장 인터뷰') + ', 취재비 ', h('b', null, won(f.paid))));
  }

  #clock(card: Card, leftS: number, share: number): void {
    const text = countdown(leftS), at = scale(share);
    if (card.time && card.time.textContent !== text) card.time.textContent = text;
    if (card.fill && card.fill.style.transform !== at) card.fill.style.transform = at;
  }

  #drawFocus(leftS: number): void {
    if (leftS <= 0) { this.#focus?.el.remove(); this.#focus = null; return; }
    if (!this.#focus) {
      const value = h('b', null), fill = h('i', null);
      this.#focus = { value, name: null, fill, el: h('div.cj-chip', { 'data-chip': 'focus' }, h('p', null, '집중 버프', value), h('div.cj-bar', null, fill)) };
      this.#chips!.prepend(this.#focus.el);
    }
    const { value, fill } = this.#focus, text = countdown(leftS), at = scale(Math.ceil(leftS) / FOCUS_S);
    if (value.textContent !== text) { value.textContent = text; fill!.style.transform = at; }
  }

  #drawPress(site: string | null, metres: number, near: boolean): void {
    if (site === null) { this.#press?.el.remove(); this.#press = null; return; }
    if (!this.#press) {
      const value = h('b', null), name = h('strong', null);
      this.#press = { value, name, fill: null, el: h('div.cj-chip', { 'data-chip': 'press' }, h('p', null, '취재', value), name) };
      this.#chips!.append(this.#press.el);
    }
    const { el, value, name } = this.#press, text = near ? 'E · K' : Math.round(metres) + 'm';
    if (name!.textContent !== site) name!.textContent = site;
    if (value.textContent !== text) value.textContent = text;
    if (el.dataset.near !== String(near)) el.dataset.near = String(near);
  }
}
