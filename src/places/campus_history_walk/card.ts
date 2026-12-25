import { COMPLETE_REWARD_WON, HISTORY_SITES, SITE_COUNT, won } from './sites.ts';
import type { HistorySite } from './sites.ts';
import { HISTORY_STORIES } from './stories.ts';
import type { HistoryStory } from './stories.ts';
import type { ReadResult } from './visits.ts';

export interface CardContent extends ReadResult {
  readonly site: HistorySite;
  readonly story: HistoryStory;
}

export const cardFor = (site: HistorySite, result: ReadResult): CardContent => ({ site, story: HISTORY_STORIES[site.index]!, ...result });

/**
 * The card stands in the left column above the map dial, at the place that campus_boards uses for its notices. That keeps it clear of the
 * mission slip and the phone buttons on the right and of hints and prompts in the middle. Sizes follow src/ui/ui.css.
 */
export const CARD_CSS = [
  ':where(.hw-root) { --hw-gap: 1.5em; --hw-dial: 12.6em; position: absolute; inset: 0; z-index: 5; pointer-events: none; font: 400 clamp(14px, calc(9px + .47vw), 26px)/1.5 "Plex KR", Pretendard, "Apple SD Gothic Neo", sans-serif; color: #1a1715; letter-spacing: -.01em; word-break: keep-all; overflow-wrap: anywhere; }',
  ':where(.hw-root) *, :where(.hw-root) *::before { box-sizing: border-box; margin: 0; }',
  '#ui:has(.ui.large) :where(.hw-root) { font-size: clamp(16px, calc(11px + .52vw), 30px); }',
  '#ui.pa-photo-active .hw-root, #ui:has(.ui.shooting) .hw-root { display: none; }',
  ':where(.hw-root) .hw-card { position: absolute; left: var(--hw-gap); bottom: calc(var(--hw-gap) + var(--hw-dial) + 3.6em); width: min(27em, calc(100vw - 23.5em - 3 * var(--hw-gap))); max-height: calc(100vh - 2 * var(--hw-gap) - var(--hw-dial) - 3.6em); display: flex; flex-direction: column; background: #f6f1e7; border: 1px solid #1a1715; pointer-events: auto; animation: hw-in 180ms cubic-bezier(.2, .8, .3, 1); }',
  ':where(.hw-root) .hw-head { flex: none; padding: .75em 1.1em .8em; background: #8b0029; color: #f6f1e7; }',
  ':where(.hw-root) .hw-row { display: flex; align-items: baseline; justify-content: space-between; gap: 1em; font-size: .84em; }',
  ':where(.hw-root) .hw-number { white-space: nowrap; }',
  ':where(.hw-root) .hw-title { display: flex; align-items: baseline; gap: .5em; margin: .2em 0 .05em; font: 800 1.36em/1.3 "Nanum Notice", "Plex KR", serif; }',
  ':where(.hw-root) .hw-year { flex: none; }',
  ':where(.hw-root) .hw-name { text-wrap: balance; }',
  ':where(.hw-root) .hw-body { flex: 0 1 auto; min-height: 0; overflow-y: auto; padding: .85em 1.1em .8em; display: grid; gap: .5em; font-size: .96em; }',
  ':where(.hw-root) .hw-source { padding-top: .5em; border-top: 1px solid rgba(26, 23, 21, .22); font-size: .84em; }',
  ':where(.hw-root) .hw-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 1em; padding: .5em 1.1em .55em; border-top: 1px solid rgba(26, 23, 21, .22); font-size: .84em; }',
  ':where(.hw-root) .hw-foot[data-complete="true"] { background: #1a1715; color: #f6f1e7; font-weight: 600; }',
  // One badge with its year for every panel.
  ':where(.hw-root) .hw-marks { flex: none; display: grid; grid-template-columns: repeat(6, 1fr); gap: .3em; padding: .15em 1.1em .7em; }',
  ':where(.hw-root) .hw-mark { padding: .16em 0; border: 1px solid rgba(26, 23, 21, .4); font: 700 .84em/1.4 "Nanum Notice", "Plex KR", serif; text-align: center; white-space: nowrap; }',
  ':where(.hw-root) .hw-mark[data-seen="true"] { background: #1a1715; border-color: #1a1715; color: #f6f1e7; }',
  ':where(.hw-root) .hw-mark[data-now="true"] { background: #8b0029; border-color: #8b0029; color: #f6f1e7; }',
  ':where(.hw-root) .hw-close { flex: none; padding: .2em .1em; border: 0; background: none; color: inherit; font: inherit; white-space: nowrap; cursor: pointer; }',
  ':where(.hw-root) .hw-close:hover { text-decoration: underline; text-underline-offset: .2em; }',
  ':where(.hw-root) .hw-close:focus-visible { outline: .16em solid #8b0029; outline-offset: .14em; }',
  ':where(.hw-root) .hw-foot[data-complete="true"] .hw-close:focus-visible { outline-color: #f6f1e7; }',
  ':where(.hw-root) .hw-close kbd { font: 700 1em/1 "Nanum Coding", monospace; }',
  '@keyframes hw-in { from { opacity: 0; transform: translateX(-.8em); } }',
  '@media (max-width: 900px) { :where(.hw-root) { --hw-gap: 1em; --hw-dial: 11.2em; } :where(.hw-root) .hw-card { width: min(27em, calc(100vw - 21em - 3 * var(--hw-gap))); } }',
  // On a narrow window the slip fills the upper part and the prompt wraps into a tall column, so the card takes the full width between them.
  '@media (max-width: 720px) { :where(.hw-root) .hw-card { top: calc(var(--hw-gap) + 17em); bottom: auto; width: calc(100vw - 2 * var(--hw-gap)); max-height: max(8em, calc(100vh - 2 * var(--hw-gap) - 41em)); } }',
  '@media (prefers-reduced-motion: reduce) { :where(.hw-root) .hw-card { animation: none; } }',
].join('\n');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, name: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = name;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The card of a panel on the screen. It never pauses the game and does nothing without a page, as in Node. */
export class HistoryCard {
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
      this.#style.dataset.module = 'campus_history_walk';
      this.#style.textContent = CARD_CSS;
      document.head.append(this.#style);
    }
    const root = el('div', 'hw-root');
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

  #card({ site, story, mask, count, rewardWon }: CardContent): HTMLElement {
    const card = el('section', 'hw-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'false');
    card.setAttribute('aria-labelledby', 'hw-title');

    const head = el('header', 'hw-head');
    const row = el('div', 'hw-row');
    row.append(el('span', 'hw-place', site.place), el('span', 'hw-number', '역사 패널 ' + (site.index + 1) + '/' + SITE_COUNT));
    const title = el('h2', 'hw-title');
    title.id = 'hw-title';
    title.append(el('span', 'hw-year', site.year), el('span', 'hw-name', story.title));
    head.append(row, title);

    const body = el('div', 'hw-body');
    for (const line of story.body) body.append(el('p', 'hw-line', line));
    body.append(el('p', 'hw-source', '자료 ' + story.source));

    const marks = el('div', 'hw-marks');
    marks.setAttribute('role', 'img');
    marks.setAttribute('aria-label', '역사 패널 ' + SITE_COUNT + '곳 가운데 ' + count + '곳을 읽음');
    for (const s of HISTORY_SITES) {
      const m = el('span', 'hw-mark', s.year);
      m.dataset.seen = String((mask & (1 << s.index)) !== 0);
      m.dataset.now = String(s === site);
      marks.append(m);
    }

    const foot = el('footer', 'hw-foot');
    foot.dataset.complete = String(rewardWon > 0);
    const state = el('span', 'hw-state', rewardWon > 0 ? '역사 산책 완주 +' + won(rewardWon) : '읽은 패널 ' + count + '/' + SITE_COUNT);
    state.title = '패널 ' + SITE_COUNT + '곳을 모두 읽으면 ' + won(COMPLETE_REWARD_WON);
    const close = el('button', 'hw-close');
    close.type = 'button';
    close.append(el('kbd', 'hw-key', 'E'), ' 닫기');
    close.addEventListener('click', () => { this.#onClose(); });
    foot.append(state, close);

    card.append(head, body, marks, foot);
    return card;
  }
}
