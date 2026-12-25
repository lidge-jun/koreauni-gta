import { BOOTH_TEXTS } from './booths.ts';
import type { BoothText } from './booths.ts';
import { BOOTH_COUNT, BOOTH_SITES, COMPLETE_REWARD_WON, won } from './sites.ts';
import type { BoothSite } from './sites.ts';
import type { VisitResult } from './visits.ts';

export interface CardContent extends VisitResult {
  readonly site: BoothSite;
  readonly text: BoothText;
}

export const cardFor = (site: BoothSite, result: VisitResult): CardContent => ({ site, text: BOOTH_TEXTS[site.index]!, ...result });

/**
 * The card stands in the left column above the map dial, at the place that campus_boards uses for its notices. That keeps it clear of the
 * mission slip and the phone buttons on the right and of hints and prompts in the middle. Sizes follow src/ui/ui.css.
 */
export const CARD_CSS = [
  ':where(.cf-root) { --cf-gap: 1.5em; --cf-dial: 12.6em; position: absolute; inset: 0; z-index: 5; pointer-events: none; font: 400 clamp(14px, calc(9px + .47vw), 26px)/1.5 "Plex KR", Pretendard, "Apple SD Gothic Neo", sans-serif; color: #1a1715; letter-spacing: -.01em; word-break: keep-all; overflow-wrap: anywhere; }',
  ':where(.cf-root) *, :where(.cf-root) *::before { box-sizing: border-box; margin: 0; }',
  '#ui:has(.ui.large) :where(.cf-root) { font-size: clamp(16px, calc(11px + .52vw), 30px); }',
  '#ui.pa-photo-active .cf-root, #ui:has(.ui.shooting) .cf-root { display: none; }',
  ':where(.cf-root) .cf-card { position: absolute; left: var(--cf-gap); bottom: calc(var(--cf-gap) + var(--cf-dial) + 3.6em); width: min(27em, calc(100vw - 23.5em - 3 * var(--cf-gap))); max-height: calc(100vh - 2 * var(--cf-gap) - var(--cf-dial) - 3.6em); display: flex; flex-direction: column; background: #f6f1e7; border: 1px solid #1a1715; pointer-events: auto; animation: cf-in 180ms cubic-bezier(.2, .8, .3, 1); }',
  ':where(.cf-root) .cf-head { flex: none; padding: .75em 1.1em .8em; background: #8b0029; color: #f6f1e7; }',
  ':where(.cf-root) .cf-row { display: flex; align-items: baseline; justify-content: space-between; gap: 1em; font-size: .84em; }',
  ':where(.cf-root) .cf-number { white-space: nowrap; }',
  ':where(.cf-root) .cf-name { margin: .2em 0 .05em; font: 800 1.42em/1.3 "Nanum Notice", "Plex KR", serif; text-wrap: balance; }',
  ':where(.cf-root) .cf-call { font-weight: 600; }',
  ':where(.cf-root) .cf-body { flex: 0 1 auto; min-height: 0; overflow-y: auto; padding: .85em 1.1em .8em; display: grid; gap: .5em; font-size: .96em; }',
  ':where(.cf-root) .cf-try { margin-top: .2em; padding: .55em 0 0; border-top: 1px solid #1a1715; }',
  ':where(.cf-root) .cf-try b { display: block; font-size: .86em; color: #8b0029; }',
  ':where(.cf-root) .cf-sign { font: 800 1em/1.4 "Nanum Notice", "Plex KR", serif; text-align: right; }',
  ':where(.cf-root) .cf-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 1em; padding: .5em 1.1em .55em; border-top: 1px solid rgba(26, 23, 21, .22); font-size: .84em; }',
  ':where(.cf-root) .cf-foot[data-complete="true"] { background: #1a1715; color: #f6f1e7; font-weight: 600; }',
  ':where(.cf-root) .cf-marks { display: inline-flex; gap: .24em; margin-left: .55em; vertical-align: -.06em; }',
  // One small tent for every booth.
  ':where(.cf-root) .cf-mark { width: .95em; height: .8em; border: 1px solid currentColor; clip-path: polygon(50% 0, 100% 42%, 100% 100%, 0 100%, 0 42%); background: rgba(26, 23, 21, .2); }',
  ':where(.cf-root) .cf-mark[data-seen="true"] { background: #1a1715; }',
  ':where(.cf-root) .cf-mark[data-now="true"] { background: #8b0029; border-color: #8b0029; }',
  ':where(.cf-root) .cf-foot[data-complete="true"] .cf-mark { background: #f6f1e7; border-color: #f6f1e7; }',
  ':where(.cf-root) .cf-close { flex: none; padding: .2em .1em; border: 0; background: none; color: inherit; font: inherit; white-space: nowrap; cursor: pointer; }',
  ':where(.cf-root) .cf-close:hover { text-decoration: underline; text-underline-offset: .2em; }',
  ':where(.cf-root) .cf-close:focus-visible { outline: .16em solid #8b0029; outline-offset: .14em; }',
  ':where(.cf-root) .cf-foot[data-complete="true"] .cf-close:focus-visible { outline-color: #f6f1e7; }',
  ':where(.cf-root) .cf-close kbd { font: 700 1em/1 "Nanum Coding", monospace; }',
  '@keyframes cf-in { from { opacity: 0; transform: translateX(-.8em); } }',
  '@media (max-width: 900px) { :where(.cf-root) { --cf-gap: 1em; --cf-dial: 11.2em; } :where(.cf-root) .cf-card { width: min(27em, calc(100vw - 21em - 3 * var(--cf-gap))); } }',
  // On a narrow window the slip fills the upper part and the prompt wraps into a tall column, so the card takes the full width between them.
  '@media (max-width: 720px) { :where(.cf-root) .cf-card { top: calc(var(--cf-gap) + 17em); bottom: auto; width: calc(100vw - 2 * var(--cf-gap)); max-height: max(8em, calc(100vh - 2 * var(--cf-gap) - 41em)); } }',
  '@media (prefers-reduced-motion: reduce) { :where(.cf-root) .cf-card { animation: none; } }',
].join('\n');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, name: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = name;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The card of a booth on the screen. It never pauses the game and does nothing without a page, as in Node. */
export class BoothCard {
  readonly #onClose: () => void;
  readonly #headless: boolean;
  #style: HTMLStyleElement | null = null;
  #root: HTMLElement | null = null;
  #content: CardContent | null = null;

  constructor(onClose: () => void, headless = false) {
    this.#onClose = onClose;
    this.#headless = headless || typeof document === 'undefined';
  }

  get content(): CardContent | null {
    return this.#content;
  }

  show(content: CardContent): void {
    this.hide();
    this.#content = content;
    if (this.#headless) return;
    if (!this.#style) {
      this.#style = document.createElement('style');
      this.#style.dataset.module = 'campus_club_fair';
      this.#style.textContent = CARD_CSS;
      document.head.append(this.#style);
    }
    const root = el('div', 'cf-root');
    root.append(this.#card(content));
    (document.getElementById('ui') ?? document.body).append(root);
    this.#root = root;
  }

  hide(): void {
    this.#content = null;
    this.#root?.remove();
    this.#root = null;
  }

  dispose(): void {
    this.hide();
    this.#style?.remove();
    this.#style = null;
  }

  #card({ site, text, mask, count, rewardWon }: CardContent): HTMLElement {
    const card = el('section', 'cf-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'false');
    card.setAttribute('aria-labelledby', 'cf-name');

    const head = el('header', 'cf-head');
    const row = el('div', 'cf-row');
    row.append(el('span', 'cf-place', site.place), el('span', 'cf-number', text.kind + ' ' + (site.index + 1) + '/' + BOOTH_COUNT));
    const name = el('h2', 'cf-name', text.name);
    name.id = 'cf-name';
    head.append(row, name, el('p', 'cf-call', text.call));

    const body = el('div', 'cf-body');
    for (const line of text.body) body.append(el('p', 'cf-line', line));
    const tryOut = el('p', 'cf-try');
    tryOut.append(el('b', 'cf-label', '오늘의 체험'), text.tryOut);
    body.append(tryOut, el('p', 'cf-sign', text.sign));

    const foot = el('footer', 'cf-foot');
    foot.dataset.complete = String(rewardWon > 0);
    const state = el('span', 'cf-state', rewardWon > 0 ? '박람회 완주 +' + won(rewardWon) : '둘러본 부스 ' + count + '/' + BOOTH_COUNT);
    state.title = '부스 ' + BOOTH_COUNT + '곳을 모두 둘러보면 ' + won(COMPLETE_REWARD_WON);
    const marks = el('span', 'cf-marks');
    marks.setAttribute('aria-hidden', 'true');
    for (const s of BOOTH_SITES) {
      const m = el('i', 'cf-mark');
      m.dataset.seen = String((mask & (1 << s.index)) !== 0);
      m.dataset.now = String(s === site);
      marks.append(m);
    }
    state.append(marks);
    const close = el('button', 'cf-close');
    close.type = 'button';
    close.append(el('kbd', 'cf-key', 'E'), ' 닫기');
    close.addEventListener('click', () => { this.#onClose(); });
    foot.append(state, close);

    card.append(head, body, foot);
    return card;
  }
}
