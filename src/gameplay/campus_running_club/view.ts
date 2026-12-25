import { Cell, h } from '../../ui/dom.ts';
import { settings } from '../../ui/settings.ts';
import { clockText, COURSES, tenthsOf } from './catalog.ts';
import type { Course } from './catalog.ts';
import type { Run, RunReceipt } from './controller.ts';

/** Seconds between two looks at what stands around the card. */
const LOOK_S = 0.2;
/** Seconds the start signal stays in place of the clock. */
const GO_S = 0.7;

/**
 * Every selector starts at .crc-root with no specificity of its own, so nothing leaks out. Sizes are em of the size that src/ui uses.
 * The card hangs from the upper edge in the middle, above the runner, and never takes the mouse.
 */
export const CAMPUS_RUNNING_CLUB_CSS = `
:where(.crc-root) { position: absolute; inset: 0; z-index: 8; pointer-events: none; font: 400 clamp(14px, calc(9px + .47vw), 26px)/1.4 "Plex KR", Pretendard, "Apple SD Gothic Neo", sans-serif; color: #1a1715; letter-spacing: -0.01em; word-break: keep-all; font-variant-numeric: tabular-nums; }
:where(.crc-root)[data-large="true"] { font-size: clamp(16px, calc(11px + .52vw), 30px); }
:where(.crc-root)[hidden] { display: none; }
:where(.crc-root) * { box-sizing: border-box; margin: 0; }
:where(.crc-root) .crc-card { position: absolute; left: 50%; top: 0; width: min(29em, calc(100vw - 2em)); transform: translateX(-50%); background: #f7f4ee; border: 1px solid #8b0029; }
:where(.crc-root) .crc-head { display: flex; align-items: center; justify-content: space-between; gap: 1em; padding: .3em .8em .35em; background: #8b0029; color: #f7f4ee; }
:where(.crc-root) .crc-head strong { font-weight: 700; white-space: nowrap; }
:where(.crc-root) .crc-head span { font-size: .88em; white-space: nowrap; }
:where(.crc-root) .crc-body { display: grid; grid-template-columns: 7.6em 1fr; align-items: center; gap: .1em .9em; padding: .45em .8em .5em; }
:where(.crc-root) .crc-clock { grid-row: span 2; font: 700 2.05em/1.1 "Nanum Coding", monospace; letter-spacing: -.04em; white-space: nowrap; }
:where(.crc-root) .crc-clock[data-tone="count"] { color: #8b0029; }
:where(.crc-root) .crc-line { overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
:where(.crc-root) .crc-goals { display: flex; gap: .9em; font-size: .88em; white-space: nowrap; }
:where(.crc-root) .crc-goals span { color: #1a1715; }
:where(.crc-root) .crc-goals i { margin-right: .3em; color: #8b0029; font-style: normal; }
:where(.crc-root) .crc-goals .gone, :where(.crc-root) .crc-goals .gone i { color: #746b64; text-decoration: line-through; }
:where(.crc-root) .crc-pips { display: flex; gap: 3px; height: .32em; padding: 0 1px 1px; }
:where(.crc-root) .crc-pips i { flex: 1; background: #ddd3c8; }
:where(.crc-root) .crc-pips .on { background: #8b0029; }
:where(.crc-root) .crc-stars { color: #ddd3c8; font-size: 1.5em; line-height: 1.1; letter-spacing: .06em; }
:where(.crc-root) .crc-stars b { color: #8b0029; font-weight: 400; }
:where(.crc-root) .crc-foot { display: flex; justify-content: space-between; gap: 1em; padding: .35em .8em .4em; border-top: 1px solid rgba(139, 0, 41, .28); }
:where(.crc-root) .crc-foot strong { color: #8b0029; font-weight: 700; }
`;

/** Things of the HUD and of other modules that the card hangs below. */
export const NEIGHBOURS = [
  '.hud .tl > *', '.hud .tc > *', '.hud .tr > *', '.hud .mid > *', '.verdict',
  '.pa-dock', '.pa-eta-toast', '.pa-radio-toast', '.pc-hint', '.pc-receipt', '.ku-act', '.ni-card', '.cj-card', '.cj-chip', '.cs-card', '.ccx-card', '.afm-card', '.cb-card', '.ast-card',
].join(',');

export interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export const TOP_PX = 24;
export const GAP_PX = 10;

/** Highest free place for the card in the middle of the screen, as its distance from the upper edge. Without one in the upper half it stays at the top. */
export function placeCard(width: number, height: number, screenW: number, screenH: number, boxes: readonly Box[]): number {
  const left = (screenW - width) / 2 - GAP_PX, right = (screenW + width) / 2 + GAP_PX, inWay = boxes.filter((b) => b.right > b.left && b.bottom > b.top && b.right > left && b.left < right);
  let top = TOP_PX;
  for (let i = 0; i <= inWay.length; i++) {
    if (top + height > screenH / 2) break;
    const hit = inWay.find((b) => b.bottom > top - GAP_PX && b.top < top + height + GAP_PX);
    if (!hit) return top;
    top = Math.ceil(hit.bottom + GAP_PX);
  }
  return TOP_PX;
}

export const wonText = (n: number): string => '+₩' + n.toLocaleString('ko-KR');

interface Live { readonly el: HTMLElement; readonly run: Readonly<Run>; readonly clock: Cell; readonly line: Cell; readonly goals: readonly Cell[]; readonly pips: readonly HTMLElement[] }

/** The card of a run and of its result. Between two runs the page holds nothing of it apart from the style sheet. */
export class RunView {
  readonly #headless: boolean;
  #style: HTMLStyleElement | null = null;
  #root: HTMLElement | null = null;
  #live: Live | null = null;
  #result: { readonly el: HTMLElement; readonly receipt: RunReceipt } | null = null;
  #tenths = -1;
  #next = -1;
  #lookS = 0;
  /** Size of the window at the last look. */
  #width = 0;
  #height = 0;

  constructor(headless: boolean) { this.#headless = headless || typeof document === 'undefined'; }

  /** visible: false behind a menu, a drawer or the photo mode. */
  frame(dt: number, run: Readonly<Run> | null, receipt: RunReceipt | null, visible: boolean): void {
    if (this.#headless) return;
    if (run ? this.#live?.run !== run : this.#live !== null) { this.#live?.el.remove(); this.#live = null; }
    if (this.#result && (run || this.#result.receipt !== receipt)) { this.#result.el.remove(); this.#result = null; }
    if (run) { if (!this.#live) this.#openRun(run); this.#drawRun(this.#live!); }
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
  }

  #mount(el: HTMLElement): void {
    if (!this.#style) {
      this.#style = h<HTMLStyleElement>('style', { 'data-module': 'campus_running_club' }, CAMPUS_RUNNING_CLUB_CSS);
      document.head.append(this.#style);
    }
    if (!this.#root) {
      this.#root = h('div.crc-root', null);
      (document.getElementById('ui') ?? document.body).append(this.#root);
    }
    this.#root.dataset.large = String(settings.now.largeText);
    this.#root.append(el);
    this.#lookS = 0;
  }

  #head(course: Course, note: string): HTMLElement { return h('header.crc-head', null, h('strong', null, course.name), h('span', null, note)); }

  #openRun(run: Readonly<Run>): void {
    const { course } = run, clock = h('b.crc-clock', null), line = h('p.crc-line', null);
    const goals = ([['★★★', course.goldS], ['★★', course.silverS], ['★', course.bronzeS]] as const).map(([stars, s]) => h('span', null, h('i', null, stars), clockText(s * 10))), pips = course.checkpoints.map(() => h('i', null));
    const el = h('section.crc-card', { 'aria-label': '러닝 크루 타임어택' }, this.#head(course, '[Esc] 포기'), h('div.crc-body', null, clock, line, h('p.crc-goals', null, ...goals)), h('div.crc-pips', { 'aria-hidden': 'true' }, ...pips));
    this.#live = { el, run, clock: new Cell(clock), line: new Cell(line), goals: goals.map((q) => new Cell(q)), pips };
    this.#tenths = this.#next = -1;
    this.#mount(el);
  }

  /** The page is only touched when a digit or the checkpoint changes. */
  #drawRun({ run, clock, line, goals, pips, el }: Live): void {
    const { course } = run, counting = run.countdownS > 0, tenths = counting ? -1 - Math.ceil(run.countdownS - 1e-6) : Math.floor(run.t * 10);
    if (tenths !== this.#tenths) {
      this.#tenths = tenths;
      const calm = counting || run.t < GO_S;
      clock.text(counting ? String(-1 - tenths) : calm ? '출발!' : clockText(tenths));
      clock.el.dataset.tone = calm ? 'count' : 'run';
      goals[0]!.flag('gone', tenths > course.goldS * 10);
      goals[1]!.flag('gone', tenths > course.silverS * 10);
      goals[2]!.flag('gone', tenths > course.bronzeS * 10);
    }
    if (run.next === this.#next || !course.checkpoints[run.next]) return;
    this.#next = run.next;
    line.text('체크포인트 ' + (run.next + 1) + '/' + course.checkpoints.length + ' · ' + course.checkpoints[run.next]!.name);
    pips.forEach((p, i) => { p.classList.toggle('on', i < run.next); });
    el.dataset.next = String(run.next + 1);
  }

  #openResult(receipt: RunReceipt): void {
    const { course, tenths, stars, best, newBest, paid, bonus, total } = receipt, next = stars === 0 ? course.bronzeS : stars === 1 ? course.silverS : course.goldS;
    const says = newBest ? '최고 기록' : '최고 기록 ' + clockText(best), goal = stars === 3 ? '목표 달성' : '다음 목표 ' + clockText(tenthsOf(next));
    const el = h('section.crc-card', { role: 'status', 'aria-label': '러닝 크루 완주' }, this.#head(course, '완주'),
      h('div.crc-body', null, h('b.crc-clock', null, clockText(tenths)), h('p.crc-stars', { 'aria-label': '별 ' + stars + '개' }, h('b', null, '★'.repeat(stars)), '★'.repeat(3 - stars)), h('p.crc-line', null, says + ' · ' + goal)),
      h('footer.crc-foot', null, h('span', null, '모은 별 ' + total + '/' + COURSES.length * 3), h('strong', null, paid + bonus > 0 ? wonText(paid + bonus) : '추가 상금 없음')));
    this.#result = { el, receipt };
    this.#mount(el);
  }

  #place(): void {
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
    const { width, height } = el.getBoundingClientRect(), top = placeCard(width, height, innerWidth, innerHeight, boxes) + 'px';
    if (el.style.top !== top) el.style.top = top;
  }
}
