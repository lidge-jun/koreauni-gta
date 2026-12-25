import { NOTICES } from './notices.ts';
import type { Notice } from './notices.ts';
import { BOARD_COUNT, BOARD_SITES, COLLECTION_TITLE, COMPLETE_REWARD_WON } from './sites.ts';
import type { BoardSite } from './sites.ts';

export interface CardContent {
  readonly site: BoardSite;
  readonly notice: Notice;
  /** Bit n is set for every board that has been read, this one included. */
  readonly mask: number;
  readonly count: number;
  /** Won paid by this very notice, 0 unless it was the last of the eight. */
  readonly rewardWon: number;
}

/**
 * The card stands in the left column, above the map dial. That keeps it clear of the mission slip and the phone buttons on the right and
 * of the hints and prompts in the middle of the lower edge, at every size of the window. Sizes follow src/ui/ui.css: the same font size
 * and gap, and the dial with the street name on it at the bottom.
 */
export const CARD_CSS = [
  ':where(.cb-root) { --cb-gap: 1.5em; --cb-dial: 12.6em; position: absolute; inset: 0; z-index: 5; pointer-events: none; font: 400 clamp(14px, calc(9px + .47vw), 26px)/1.5 "Plex KR", Pretendard, "Apple SD Gothic Neo", sans-serif; color: #1a1715; letter-spacing: -.01em; word-break: keep-all; overflow-wrap: anywhere; }',
  ':where(.cb-root) *, :where(.cb-root) *::before { box-sizing: border-box; margin: 0; }',
  '#ui:has(.ui.large) :where(.cb-root) { font-size: clamp(16px, calc(11px + .52vw), 30px); }',
  '#ui.pa-photo-active .cb-root, #ui:has(.ui.shooting) .cb-root { display: none; }',
  ':where(.cb-root) .cb-card { position: absolute; left: var(--cb-gap); bottom: calc(var(--cb-gap) + var(--cb-dial) + 3.6em); width: min(27em, calc(100vw - 23.5em - 3 * var(--cb-gap))); max-height: calc(100vh - 2 * var(--cb-gap) - var(--cb-dial) - 3.6em); display: flex; flex-direction: column; background: #f6f1e7; border: 1px solid #1a1715; border-top: .32em solid #8b0029; pointer-events: auto; animation: cb-in 180ms cubic-bezier(.2, .8, .3, 1); }',
  ':where(.cb-root) .cb-head { flex: none; padding: .75em 1.1em .7em; border-bottom: 1px solid #1a1715; }',
  ':where(.cb-root) .cb-row { display: flex; align-items: baseline; justify-content: space-between; gap: 1em; }',
  ':where(.cb-root) .cb-place { font-size: .86em; font-weight: 600; color: #8b0029; }',
  ':where(.cb-root) .cb-meta { font-size: .82em; color: #5c544c; white-space: nowrap; }',
  ':where(.cb-root) .cb-title { margin: .22em 0 .1em; font: 800 1.4em/1.3 "Nanum Notice", "Plex KR", serif; text-wrap: balance; }',
  ':where(.cb-root) .cb-body { flex: 0 1 auto; min-height: 0; overflow-y: auto; padding: .8em 1.1em .75em; display: grid; gap: .5em; font-size: .96em; }',
  ':where(.cb-root) .cb-sign { font: 800 1em/1.4 "Nanum Notice", "Plex KR", serif; text-align: right; }',
  ':where(.cb-root) .cb-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 1em; padding: .5em 1.1em .55em; border-top: 1px solid rgba(26, 23, 21, .22); font-size: .84em; }',
  ':where(.cb-root) .cb-foot[data-complete="true"] { background: #8b0029; color: #f6f1e7; font-weight: 600; }',
  ':where(.cb-root) .cb-marks { display: inline-flex; gap: .22em; margin-left: .55em; vertical-align: -.06em; }',
  ':where(.cb-root) .cb-mark { width: .72em; height: .72em; border: 1px solid currentColor; }',
  ':where(.cb-root) .cb-mark[data-read="true"] { background: currentColor; }',
  ':where(.cb-root) .cb-mark[data-now="true"] { background: #8b0029; border-color: #8b0029; }',
  ':where(.cb-root) .cb-foot[data-complete="true"] .cb-mark { background: #f6f1e7; border-color: #f6f1e7; }',
  ':where(.cb-root) .cb-close { flex: none; padding: .2em .1em; border: 0; background: none; color: inherit; font: inherit; white-space: nowrap; cursor: pointer; }',
  ':where(.cb-root) .cb-close:hover { text-decoration: underline; text-underline-offset: .2em; }',
  ':where(.cb-root) .cb-close:focus-visible { outline: .16em solid #8b0029; outline-offset: .14em; }',
  ':where(.cb-root) .cb-close kbd { font: 700 1em/1 "Nanum Coding", monospace; }',
  '@keyframes cb-in { from { opacity: 0; transform: translateX(-.8em); } }',
  '@media (max-width: 900px) { :where(.cb-root) { --cb-gap: 1em; --cb-dial: 11.2em; } :where(.cb-root) .cb-card { width: min(27em, calc(100vw - 21em - 3 * var(--cb-gap))); } }',
  // On a narrow window the slip fills the upper part and the prompt wraps into a tall column, so the card takes the full width between them.
  '@media (max-width: 720px) { :where(.cb-root) .cb-card { top: calc(var(--cb-gap) + 17em); bottom: auto; width: calc(100vw - 2 * var(--cb-gap)); max-height: max(8em, calc(100vh - 2 * var(--cb-gap) - 41em)); } }',
  '@media (prefers-reduced-motion: reduce) { :where(.cb-root) .cb-card { animation: none; } }',
].join('\n');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, name: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = name;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The notice on the screen. It never pauses the game and does nothing without a page, as in Node. */
export class NoticeCard {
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

  get element(): HTMLElement | null {
    return this.#root;
  }

  show(content: CardContent): void {
    this.hide();
    this.#content = content;
    if (this.#headless) return;
    if (!this.#style) {
      this.#style = document.createElement('style');
      this.#style.dataset.module = 'campus_boards';
      this.#style.textContent = CARD_CSS;
      document.head.append(this.#style);
    }
    const root = el('div', 'cb-root');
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

  #card({ site, notice, mask, count, rewardWon }: CardContent): HTMLElement {
    const card = el('section', 'cb-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'false');
    card.setAttribute('aria-labelledby', 'cb-title');

    const head = el('header', 'cb-head');
    const row = el('div', 'cb-row');
    row.append(el('span', 'cb-place', site.label + ' 게시판'), el('span', 'cb-meta', notice.kind + ' ' + (site.index + 1) + '/' + BOARD_COUNT));
    const title = el('h2', 'cb-title', notice.title);
    title.id = 'cb-title';
    head.append(row, title, el('p', 'cb-meta', notice.by + ', ' + notice.posted + ' 게시'));

    const body = el('div', 'cb-body');
    for (const line of notice.body) body.append(el('p', 'cb-line', line));
    body.append(el('p', 'cb-sign', notice.sign));

    const foot = el('footer', 'cb-foot');
    foot.dataset.complete = String(rewardWon > 0);
    const state = el('span', 'cb-state', rewardWon > 0 ? COLLECTION_TITLE + ' 완독 +₩' + rewardWon.toLocaleString('ko-KR') : COLLECTION_TITLE + ' ' + count + '/' + BOARD_COUNT);
    const marks = el('span', 'cb-marks');
    marks.setAttribute('aria-hidden', 'true');
    for (const s of BOARD_SITES) {
      const m = el('i', 'cb-mark');
      m.dataset.read = String((mask & (1 << s.index)) !== 0);
      m.dataset.now = String(s === site);
      marks.append(m);
    }
    state.append(marks);
    state.title = '게시판 ' + BOARD_COUNT + '곳을 모두 읽으면 ₩' + COMPLETE_REWARD_WON.toLocaleString('ko-KR');
    const close = el('button', 'cb-close');
    close.type = 'button';
    close.append(el('kbd', 'cb-key', 'E'), ' 닫기');
    close.addEventListener('click', () => { this.#onClose(); });
    foot.append(state, close);

    card.append(head, body, foot);
    return card;
  }
}

export const cardFor = (site: BoardSite, more: Omit<CardContent, 'site' | 'notice'>): CardContent => ({ site, notice: NOTICES[site.index]!, ...more });
