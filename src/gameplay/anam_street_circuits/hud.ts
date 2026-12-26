import type { FrameCtx } from '../../contracts/loop.ts';
import { Cell, h } from '../../ui/dom.ts';
import { settings } from '../../ui/settings.ts';
import { NEIGHBOURS as DRIFT_NEIGHBOURS, placeCard } from '../anam_drift_zones/view.ts';
import type { Box, Spot } from '../anam_drift_zones/view.ts';
import { clockText, MAX_STARS, OFF_S, starsOf, tenthsOf, TOTAL_STARS, wonText } from './catalog.ts';
import type { Circuit, Stars } from './catalog.ts';
import type { CircuitReceipt, Notice, Race } from './controller.ts';

/** Seconds between two looks at what stands around the card. */
const LOOK_S = 0.2;
/** Seconds that GO stays in the place of the clock. */
const GO_S = 0.8;

/**
 * Every selector starts at .asc-root with no specificity of its own, so nothing leaks out. Sizes are em of the size that src/ui uses.
 * The card hangs from the upper edge in the middle, above the car, and never takes the mouse.
 */
export const ANAM_STREET_CIRCUITS_CSS = `
:where(.asc-root) { position: absolute; inset: 0; z-index: 8; pointer-events: none; font: 400 clamp(14px, calc(9px + .47vw), 26px)/1.4 "Plex KR", Pretendard, "Apple SD Gothic Neo", sans-serif; color: #1a1715; letter-spacing: -0.01em; word-break: keep-all; font-variant-numeric: tabular-nums; }
:where(.asc-root)[data-large="true"] { font-size: clamp(16px, calc(11px + .52vw), 30px); }
:where(.asc-root)[hidden] { display: none; }
:where(.asc-root) * { box-sizing: border-box; margin: 0; }
:where(.asc-root) .asc-card { position: absolute; left: 0; top: 0; width: min(26em, calc(100vw - 2em)); background: #f7f4ee; border: 1px solid #8b0029; }
:where(.asc-root) .asc-head { display: flex; align-items: center; justify-content: space-between; gap: 1em; padding: .26em .8em .3em; background: #8b0029; color: #f7f4ee; }
:where(.asc-root) .asc-head strong { overflow: hidden; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
:where(.asc-root) .asc-head span { font-size: .88em; white-space: nowrap; }
:where(.asc-root) .asc-body { display: flex; align-items: center; justify-content: space-between; gap: .9em; padding: .3em .8em .2em; }
:where(.asc-root) .asc-clock { font: 700 2.05em/1.15 "Nanum Coding", monospace; letter-spacing: -.04em; white-space: nowrap; }
:where(.asc-root) .asc-clock[data-tone="count"] { color: #8b0029; }
:where(.asc-root) .asc-goals { text-align: right; font-size: .88em; line-height: 1.3; white-space: nowrap; }
:where(.asc-root) .asc-goals span { display: block; }
:where(.asc-root) .asc-goals i { color: #8b0029; font-style: normal; }
:where(.asc-root) .asc-goals .gone { opacity: .42; text-decoration: line-through; }
:where(.asc-root) .asc-next { display: flex; align-items: center; gap: .5em; padding: .16em .8em .36em; white-space: nowrap; }
:where(.asc-root) .asc-next p { overflow: hidden; text-overflow: ellipsis; }
:where(.asc-root) .asc-next b { margin-left: auto; font-weight: 700; }
:where(.asc-root) .asc-arrow { flex: none; width: 1.15em; height: 1.15em; fill: #8b0029; }
:where(.asc-root) .asc-card[data-off="true"] .asc-next { background: #8b0029; color: #f7f4ee; }
:where(.asc-root) .asc-card[data-off="true"] .asc-arrow { fill: #f7f4ee; }
:where(.asc-root) .asc-pips { display: flex; gap: 2px; height: .32em; background: #f7f4ee; }
:where(.asc-root) .asc-pips i { flex: 1; background: #ddd3c8; }
:where(.asc-root) .asc-pips .on { background: #8b0029; }
:where(.asc-root) .asc-stars { font-size: 1.3em; line-height: 1.15; letter-spacing: .06em; text-align: right; }
:where(.asc-root) .asc-stars i { color: #cfc3b6; font-style: normal; }
:where(.asc-root) .asc-stars .on { color: #8b0029; }
:where(.asc-root) .asc-line { font-size: .88em; text-align: right; white-space: nowrap; }
:where(.asc-root) .asc-foot { display: flex; justify-content: space-between; gap: 1em; padding: .3em .8em .36em; border-top: 1px solid rgba(139, 0, 41, .28); white-space: nowrap; }
:where(.asc-root) .asc-foot strong { color: #8b0029; font-weight: 700; }
:where(.asc-root) .asc-note { padding: .4em .8em .46em; }
`;

/** Things of the HUD and of other modules that the card keeps clear of. */
export const NEIGHBOURS = DRIFT_NEIGHBOURS + ',.adz-card,.atd-card,.relock.on,.dyn .say';

const secondsText = (s: number): string => clockText(tenthsOf(s));
/** Slowest time that is still good for so many stars. */
const goalOf = (circuit: Circuit, stars: number): number => circuit.starsS[stars - 1]!;
/** The arrow turns in steps of five degrees, so that a straight road leaves the page alone. */
export const degreesOf = (turn: number): number => (Number.isFinite(turn) ? Math.round((turn * 180) / Math.PI / 5) * 5 : 0);
/** Far away in steps of ten metres. */
export const metresText = (m: number): string => (m >= 100 ? Math.round(m / 10) * 10 : Math.round(m)) + ' m';

interface Live {
  readonly el: HTMLElement; readonly race: Readonly<Race>; readonly note: Cell; readonly clock: Cell; readonly goals: readonly Cell[]; readonly line: Cell; readonly distance: Cell; readonly arrow: SVGElement; readonly pips: readonly HTMLElement[];
}

/** The card of a race, of its result and of the help beside a start. Otherwise the page holds nothing of it apart from the style sheet. */
export class CircuitHud {
  readonly #headless: boolean;
  #style: HTMLStyleElement | null = null;
  #root: HTMLElement | null = null;
  #live: Live | null = null;
  /** The result or the line of help, and what it was made from. */
  #still: { readonly el: HTMLElement; readonly of: CircuitReceipt | Notice } | null = null;
  #tenths = NaN;
  #next = -1;
  #degrees = NaN;
  #off = -1;
  #lookS = 0;
  /** Size of the window at the last look. */
  #width = 0;
  #height = 0;
  #at: Spot | null = null;

  constructor(headless = false) { this.#headless = headless || typeof document === 'undefined'; }

  /**
   * visible: false behind a menu, a drawer or the photo mode. It takes the frame as it is, because a loose fraction would be made anew for every call.
   */
  frame(c: Readonly<Pick<FrameCtx, 'frameDt'>>, race: Readonly<Race> | null, receipt: CircuitReceipt | null, notice: Notice | null, visible: boolean): void {
    if (this.#headless) return;
    const still = race ? null : receipt ?? notice;
    if (this.#live && this.#live.race !== race) { this.#live.el.remove(); this.#live = null; }
    if (this.#still && this.#still.of !== still) { this.#still.el.remove(); this.#still = null; }
    if (race) { if (!this.#live) this.#openRace(race); this.#drawRace(this.#live!); }
    else if (still && !this.#still) this.#open(still, 'tenths' in still ? this.#result(still) : this.#help(still));
    const root = this.#root;
    if (!root) return;
    if (!this.#live && !this.#still) { this.#unmount(); return; }
    if (root.hidden === visible) root.hidden = !visible;
    // At once in a window of another size, where the place of the last look means nothing.
    if (visible && ((this.#lookS -= c.frameDt) <= 0 || innerWidth !== this.#width || innerHeight !== this.#height)) this.#place();
  }

  clear(): void {
    this.#live = this.#still = null;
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
      this.#style = h<HTMLStyleElement>('style', { 'data-module': 'anam_street_circuits' }, ANAM_STREET_CIRCUITS_CSS);
      document.head.append(this.#style);
    }
    if (!this.#root) {
      this.#root = h('div.asc-root', null);
      (document.getElementById('ui') ?? document.body).append(this.#root);
    }
    this.#root.dataset.large = String(settings.now.largeText);
    this.#root.append(el);
    this.#at = null;
    this.#lookS = 0;
  }

  #head(circuit: Circuit, note: HTMLElement): HTMLElement { return h('header.asc-head', null, h('strong', null, circuit.name), note); }
  #starRow(stars: Stars): HTMLElement[] { return Array.from({ length: MAX_STARS }, (_, i) => h(i < stars ? 'i.on' : 'i', null, '★')); }

  #openRace(race: Readonly<Race>): void {
    const { circuit } = race.course, note = h('span', null), clock = h('b.asc-clock', null), line = h('p', null), distance = h('b', null), pips = circuit.checkpoints.map(() => h('i', null));
    const goals = [3, 2, 1].map((n) => h('span', null, h('i', null, '★'.repeat(n)), ' ' + secondsText(goalOf(circuit, n)))), arrow = h<SVGElement>('svg', { viewBox: '0 0 24 24', class: 'asc-arrow', 'aria-hidden': 'true' }, h<SVGElement>('path', { d: 'M12 1.5 21 21l-9-4.6L3 21z' }));
    const el = h('section.asc-card', { 'aria-label': '서킷 타임어택' }, this.#head(circuit, note), h('div.asc-body', null, clock, h('p.asc-goals', null, ...goals)), h('div.asc-next', null, arrow, line, distance), h('div.asc-pips', { 'aria-hidden': 'true' }, ...pips));
    this.#live = { el, race, note: new Cell(note), clock: new Cell(clock), goals: goals.map((q) => new Cell(q)), line: new Cell(line), distance: new Cell(distance), arrow, pips };
    this.#tenths = this.#degrees = NaN;
    this.#next = this.#off = -1;
    this.#mount(el);
  }

  /** The page is only touched when something that can be read changes. */
  #drawRace({ el, race, note, clock, goals, line, distance, arrow, pips }: Live): void {
    const { circuit } = race.course, { checkpoints } = circuit, counting = race.countdownS > 0, tenths = counting ? -Math.ceil(race.countdownS - 1e-6) : Math.floor(race.t * 10);
    if (tenths !== this.#tenths) {
      this.#tenths = tenths;
      const calm = counting || race.t < GO_S;
      clock.text(counting ? String(-tenths) : calm ? '출발!' : clockText(tenths));
      clock.el.dataset.tone = calm ? 'count' : 'run';
      goals.forEach((q, i) => { q.flag('gone', tenths > goalOf(circuit, MAX_STARS - i) * 10); });
    }
    const to = checkpoints[race.next], off = race.offS > 0 ? Math.ceil(OFF_S - race.offS) : 0;
    if (!to) return;
    if (race.next !== this.#next || off !== this.#off) {
      this.#next = race.next;
      this.#off = off;
      note.text('체크포인트 ' + race.next + '/' + checkpoints.length);
      line.text(off > 0 ? '코스를 벗어났습니다 · ' + off + '초 안에 복귀' : (race.next === checkpoints.length - 1 ? '결승 · ' : '다음 · ') + to.name);
      el.dataset.off = String(off > 0);
      pips.forEach((p, i) => { p.classList.toggle('on', i < race.next); });
    }
    distance.text(metresText(race.distanceM));
    const degrees = degreesOf(race.turn);
    if (degrees === this.#degrees) return;
    this.#degrees = degrees;
    arrow.style.transform = 'rotate(' + degrees + 'deg)';
  }

  #open(of: CircuitReceipt | Notice, el: HTMLElement): void {
    this.#still = { el, of };
    this.#mount(el);
  }

  #result({ circuit, tenths, stars, best, newBest, paid, bonus, total }: CircuitReceipt): HTMLElement {
    const reached = starsOf(circuit, best), goal = reached === MAX_STARS ? '별 3개 달성' : '다음 목표 ' + secondsText(goalOf(circuit, reached + 1));
    return h('section.asc-card', { role: 'status', 'aria-label': '서킷 완주' }, this.#head(circuit, h('span', null, '완주')),
      h('div.asc-body', null, h('b.asc-clock', null, clockText(tenths)), h('div', null, h('p.asc-stars', { 'aria-label': '별 ' + stars + '개' }, ...this.#starRow(stars)), h('p.asc-line', null, (newBest ? '최고 기록' : '최고 ' + clockText(best)) + ' · ' + goal))),
      h('footer.asc-foot', null, h('span', null, '모은 별 ' + total + '/' + TOTAL_STARS), h('strong', null, paid + bonus > 0 ? wonText(paid + bonus) : '추가 상금 없음')));
  }

  #help({ circuit, text }: Notice): HTMLElement {
    return h('section.asc-card', { role: 'status', 'aria-label': '서킷 안내' }, this.#head(circuit, h('span', null, '서킷 타임어택')), h('p.asc-note', null, text));
  }

  /** Stays where it is until something else needs the place. Without a free place it waits unseen instead of covering something. */
  #place(): void {
    const resized = innerWidth !== this.#width || innerHeight !== this.#height;
    this.#lookS = LOOK_S;
    this.#width = innerWidth;
    this.#height = innerHeight;
    const el = this.#live?.el ?? this.#still?.el;
    if (!el) return;
    const boxes: Box[] = [];
    for (const e of document.querySelectorAll<HTMLElement>(NEIGHBOURS)) {
      const box = e.getBoundingClientRect(), style = getComputedStyle(e);
      if (box.width > 0 && style.visibility !== 'hidden' && (style.opacity !== '0' || e.classList.contains('on'))) boxes.push(box);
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
