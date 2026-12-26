import { Cell, h } from '../../ui/dom.ts';
import { settings } from '../../ui/settings.ts';
import { NEIGHBOURS as DRIFT_NEIGHBOURS, placeCard } from '../anam_drift_zones/view.ts';
import type { Box, Spot } from '../anam_drift_zones/view.ts';
import { decimetres, goalDm, JUMP_COUNT, MAX_DM } from './catalog.ts';
import type { StuntJump } from './catalog.ts';
import type { Flight } from './controller.ts';
import type { FailReason, StuntReceipt } from './ledger.ts';

/** Seconds between two looks at what stands around the card. */
const LOOK_S = 0.2;

/**
 * Every selector starts at .asj-root with no specificity of its own, so nothing leaks out. Sizes are em of the size that src/ui uses.
 * The card hangs from the upper edge in the middle, above the car, and never takes the mouse.
 */
export const ANAM_STUNT_JUMPS_CSS = `
:where(.asj-root) { position: absolute; inset: 0; z-index: 8; pointer-events: none; font: 400 clamp(14px, calc(9px + .47vw), 26px)/1.4 "Plex KR", Pretendard, "Apple SD Gothic Neo", sans-serif; color: #1a1715; letter-spacing: -0.01em; word-break: keep-all; font-variant-numeric: tabular-nums; }
:where(.asj-root)[data-large="true"] { font-size: clamp(16px, calc(11px + .52vw), 30px); }
:where(.asj-root)[hidden] { display: none; }
:where(.asj-root) * { box-sizing: border-box; margin: 0; }
:where(.asj-root) .asj-card { position: absolute; left: 0; top: 0; width: min(25em, calc(100vw - 2em)); background: #f7f4ee; border: 1px solid #8b0029; }
:where(.asj-root) .asj-head { display: flex; align-items: center; justify-content: space-between; gap: 1em; padding: .26em .8em .3em; background: #8b0029; color: #f7f4ee; }
:where(.asj-root) .asj-head strong { overflow: hidden; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
:where(.asj-root) .asj-head span { font-size: .88em; white-space: nowrap; }
:where(.asj-root) .asj-body { display: flex; align-items: center; justify-content: space-between; gap: .9em; padding: .3em .8em .36em; }
:where(.asj-root) .asj-far { font: 700 2.05em/1.15 "Nanum Coding", monospace; letter-spacing: -.04em; white-space: nowrap; }
:where(.asj-root) .asj-far[data-tone="good"] { color: #8b0029; }
:where(.asj-root) .asj-right { text-align: right; white-space: nowrap; }
:where(.asj-root) .asj-air { font: 700 1.1em/1.2 "Nanum Coding", monospace; }
:where(.asj-root) .asj-line { font-size: .88em; }
:where(.asj-root) .asj-bar { height: .32em; background: #ddd3c8; }
:where(.asj-root) .asj-bar i { display: block; width: 100%; height: 100%; background: #8b0029; transform: scaleX(0); transform-origin: 0 50%; }
:where(.asj-root) .asj-foot { display: flex; justify-content: space-between; gap: 1em; padding: .3em .8em .36em; border-top: 1px solid rgba(139, 0, 41, .28); white-space: nowrap; }
:where(.asj-root) .asj-foot strong { color: #8b0029; font-weight: 700; }
`;

/** Things of the HUD and of other modules that the card keeps clear of. */
export const NEIGHBOURS = DRIFT_NEIGHBOURS + ',.adz-card,.atd-card';

/** Every number that the card can show, so that a flight writes no new text. */
const TENTHS: readonly string[] = Array.from({ length: MAX_DM + 1 }, (_, i) => (i / 10).toFixed(1));
export const tenthsText = (tenths: number): string => TENTHS[Math.min(MAX_DM, Math.max(0, tenths))] ?? TENTHS[0]!;
export const metresText = (dm: number): string => tenthsText(dm) + 'm';
export const wonText = (n: number): string => '+₩' + n.toLocaleString('ko-KR');
export const goalText = (jump: Pick<StuntJump, 'goalM'>): string => '목표 ' + metresText(goalDm(jump));

export const FAILURES: Readonly<Record<FailReason, string>> = {
  short: '거리 부족', flipped: '착지 실패 · 차가 뒤집힘', crash: '착지 실패 · 충돌', thrown: '착지 실패 · 낙마', onfoot: '비행 중 하차', downed: '탑승자 부상', moved: '측정 이탈',
};

interface Live { readonly el: HTMLElement; readonly flight: Readonly<Flight>; readonly far: Cell; readonly air: Cell; readonly bar: HTMLElement }

/** The card of a flight and of its result. Between two jumps the page holds nothing of it apart from the style sheet. */
export class StuntView {
  readonly #headless: boolean;
  #style: HTMLStyleElement | null = null;
  #root: HTMLElement | null = null;
  #live: Live | null = null;
  #result: { readonly el: HTMLElement; readonly receipt: StuntReceipt } | null = null;
  #dm = -1;
  #tenths = -1;
  #lookS = 0;
  /** Size of the window at the last look. */
  #width = 0;
  #height = 0;
  #at: Spot | null = null;

  constructor(headless: boolean) { this.#headless = headless || typeof document === 'undefined'; }

  /** visible: false behind a menu, a drawer or the photo mode. */
  frame(dt: number, flight: Readonly<Flight> | null, receipt: StuntReceipt | null, visible: boolean): void {
    if (this.#headless) return;
    if (flight ? this.#live?.flight !== flight : this.#live !== null) { this.#live?.el.remove(); this.#live = null; }
    if (this.#result && (flight || this.#result.receipt !== receipt)) { this.#result.el.remove(); this.#result = null; }
    if (flight) { if (!this.#live) this.#openFlight(flight); this.#drawFlight(this.#live!); }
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
      this.#style = h<HTMLStyleElement>('style', { 'data-module': 'anam_stunt_jumps' }, ANAM_STUNT_JUMPS_CSS);
      document.head.append(this.#style);
    }
    if (!this.#root) {
      this.#root = h('div.asj-root', null);
      (document.getElementById('ui') ?? document.body).append(this.#root);
    }
    this.#root.dataset.large = String(settings.now.largeText);
    this.#root.append(el);
    this.#at = null;
    this.#lookS = 0;
  }

  #head(jump: StuntJump, note: string): HTMLElement { return h('header.asj-head', null, h('strong', null, jump.name), h('span', null, note)); }

  #openFlight(flight: Readonly<Flight>): void {
    const far = h('span', null), air = h('span', null), bar = h('i', null);
    const el = h('section.asj-card', { 'aria-label': '스턴트 점프 비거리' }, this.#head(flight.jump, '스턴트 점프'),
      h('div.asj-body', null, h('b.asj-far', null, far, 'm'), h('div.asj-right', null, h('p.asj-air', null, '체공 ', air, 's'), h('p.asj-line', null, goalText(flight.jump)))), h('div.asj-bar', { 'aria-hidden': 'true' }, bar));
    this.#live = { el, flight, far: new Cell(far), air: new Cell(air), bar };
    this.#dm = this.#tenths = -1;
    this.#mount(el);
  }

  /** The page is only touched when something that can be read changes. */
  #drawFlight({ flight, far, air, bar }: Live): void {
    const dm = decimetres(flight.distance), tenths = decimetres(flight.airS);
    if (dm !== this.#dm) {
      this.#dm = dm;
      far.text(tenthsText(dm));
      bar.style.transform = 'scaleX(' + Math.min(1, dm / goalDm(flight.jump)) + ')';
    }
    if (tenths !== this.#tenths) { this.#tenths = tenths; air.text(tenthsText(tenths)); }
  }

  #openResult(receipt: StuntReceipt): void {
    const { jump, dm, airS, success, failure, best, newBest, paid, bonus, fame, cleared } = receipt, won = paid + bonus;
    const line = failure !== null && failure !== 'short' ? FAILURES[failure] : (newBest ? '최고 기록' : '최고 ' + metresText(best)) + ' · ' + goalText(jump);
    const el = h('section.asj-card', { role: 'status', 'aria-label': '스턴트 점프 결과' }, this.#head(jump, success ? '성공' : failure === 'short' ? FAILURES.short : '실패'),
      h('div.asj-body', null, h('b.asj-far', { 'data-tone': success ? 'good' : 'calm' }, metresText(dm)), h('div.asj-right', null, h('p.asj-air', null, '체공 ' + tenthsText(decimetres(airS)) + 's'), h('p.asj-line', null, line))),
      h('footer.asj-foot', null, h('span', null, '성공한 점프대 ' + cleared + '/' + JUMP_COUNT), h('strong', null, won > 0 ? wonText(won) + (fame > 0 ? ' · 명성 +' + fame : '') : success ? '추가 상금 없음' : '다시 도전하세요')));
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
