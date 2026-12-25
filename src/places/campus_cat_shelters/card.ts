import type { CareResult } from './care.ts';
import { CATS, portrait, sayingOf } from './cats.ts';
import type { CatProfile } from './cats.ts';
import { COMPLETE_REWARD_WON, SHELTER_COUNT, SHELTER_SITES, won } from './sites.ts';
import type { ShelterSite } from './sites.ts';

export interface CardContent extends CareResult {
  readonly site: ShelterSite;
  readonly cat: CatProfile;
  readonly saying: string;
}

export const cardFor = (site: ShelterSite, result: CareResult, day: unknown): CardContent => {
  const cat = CATS[site.index]!;
  return { site, cat, saying: sayingOf(cat, day), ...result };
};

/**
 * The card stands in the left column above the map dial, at the place that campus_boards uses for its notices.
 *
 * Root and card carry the names cs-root and cs-card, by which other modules know that a card is open. campus_sports styles the same two
 * names for its own panel, so every rule here hangs on ccs-root and is specific enough to win, and nothing here reaches that panel.
 */
export const CARD_CSS = [
  '.ccs-root.cs-root { --ccs-gap: 1.5em; --ccs-dial: 12.6em; position: absolute; inset: 0; z-index: 5; pointer-events: none; font: 400 clamp(14px, calc(9px + .47vw), 26px)/1.5 "Plex KR", Pretendard, "Apple SD Gothic Neo", sans-serif; color: #1a1715; letter-spacing: -.01em; word-break: keep-all; overflow-wrap: anywhere; font-variant-numeric: normal; }',
  '.ccs-root *, .ccs-root *::before { box-sizing: border-box; margin: 0; }',
  '#ui:has(.ui.large) .ccs-root { font-size: clamp(16px, calc(11px + .52vw), 30px); }',
  '#ui.pa-photo-active .ccs-root, #ui:has(.ui.shooting) .ccs-root { display: none; }',
  '.ccs-root .ccs-card { position: absolute; left: var(--ccs-gap); bottom: calc(var(--ccs-gap) + var(--ccs-dial) + 3.6em); width: min(27em, calc(100vw - 23.5em - 3 * var(--ccs-gap))); max-height: calc(100vh - 2 * var(--ccs-gap) - var(--ccs-dial) - 3.6em); display: flex; flex-direction: column; padding: 0; transform: none; background: #f6f1e7; border: 1px solid #1a1715; box-shadow: none; pointer-events: auto; animation: ccs-in 180ms cubic-bezier(.2, .8, .3, 1); }',
  '.ccs-root .ccs-head { flex: none; display: flex; align-items: center; gap: .9em; padding: .75em 1.1em .8em; background: #8b0029; color: #f6f1e7; }',
  '.ccs-root .ccs-face { flex: none; width: 4.1em; height: 4.1em; padding: .3em; background: #f6f1e7; border-radius: 50%; }',
  '.ccs-root .ccs-face img { display: block; width: 100%; height: 100%; }',
  '.ccs-root .ccs-title { min-width: 0; }',
  '.ccs-root .ccs-place { font-size: .84em; }',
  '.ccs-root .ccs-name { margin: .1em 0 0; font: 800 1.5em/1.3 "Nanum Notice", "Plex KR", serif; }',
  '.ccs-root .ccs-shelter { font-weight: 600; font-size: .92em; }',
  '.ccs-root .ccs-body { flex: 0 1 auto; min-height: 0; overflow-y: auto; padding: .85em 1.1em .8em; display: grid; gap: .6em; font-size: .96em; }',
  '.ccs-root .ccs-facts { display: grid; grid-template-columns: max-content 1fr; gap: .35em .9em; }',
  '.ccs-root .ccs-facts dt { font-size: .86em; line-height: 1.75; font-weight: 600; color: #8b0029; }',
  '.ccs-root .ccs-facts .ccs-saying { font: 800 1em/1.5 "Nanum Notice", "Plex KR", serif; }',
  '.ccs-root .ccs-result { padding: .55em 0 0; border-top: 1px solid #1a1715; font-weight: 600; }',
  '.ccs-root .ccs-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 1em; padding: .5em 1.1em .55em; border-top: 1px solid rgba(26, 23, 21, .22); font-size: .84em; }',
  '.ccs-root .ccs-foot[data-complete="true"] { background: #1a1715; color: #f6f1e7; font-weight: 600; }',
  '.ccs-root .ccs-marks { display: inline-flex; gap: .24em; margin-left: .55em; vertical-align: -.06em; }',
  // One small house for every shelter.
  '.ccs-root .ccs-mark { width: .95em; height: .85em; clip-path: polygon(50% 0, 100% 45%, 100% 100%, 0 100%, 0 45%); background: rgba(26, 23, 21, .28); }',
  '.ccs-root .ccs-mark[data-fed="true"] { background: #1a1715; }',
  '.ccs-root .ccs-mark[data-now="true"] { background: #8b0029; }',
  '.ccs-root .ccs-foot[data-complete="true"] .ccs-mark { background: #f6f1e7; }',
  '.ccs-root .ccs-close { flex: none; padding: .2em .1em; border: 0; background: none; color: inherit; font: inherit; white-space: nowrap; cursor: pointer; }',
  '.ccs-root .ccs-close:hover { text-decoration: underline; text-underline-offset: .2em; }',
  '.ccs-root .ccs-close:focus-visible { outline: .16em solid #8b0029; outline-offset: .14em; }',
  '.ccs-root .ccs-foot[data-complete="true"] .ccs-close:focus-visible { outline-color: #f6f1e7; }',
  '.ccs-root .ccs-close kbd { font: 700 1em/1 "Nanum Coding", monospace; }',
  '@keyframes ccs-in { from { opacity: 0; transform: translateX(-.8em); } }',
  '@media (max-width: 900px) { .ccs-root.cs-root { --ccs-gap: 1em; --ccs-dial: 11.2em; } .ccs-root .ccs-card { width: min(27em, calc(100vw - 21em - 3 * var(--ccs-gap))); } }',
  // On a narrow window the slip fills the upper part and the prompt wraps into a tall column, so the card takes the full width between them.
  '@media (max-width: 720px) { .ccs-root .ccs-card { top: calc(var(--ccs-gap) + 17em); bottom: auto; width: calc(100vw - 2 * var(--ccs-gap)); max-height: max(8em, calc(100vh - 2 * var(--ccs-gap) - 41em)); } }',
  '@media (prefers-reduced-motion: reduce) { .ccs-root .ccs-card { animation: none; } }',
].join('\n');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, name: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = name;
  if (text !== undefined) e.textContent = text;
  return e;
}

export const resultLine = ({ fresh }: Pick<CareResult, 'fresh'>): string =>
  fresh ? '사료를 가득 담고 물을 새로 갈았습니다.' : '그릇은 이미 넉넉합니다. 물만 한 번 더 갈았습니다.';

/** The card of a cat on the screen. It never pauses the game and does nothing without a page, as in Node. */
export class CareCard {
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
      this.#style.dataset.module = 'campus_cat_shelters';
      this.#style.textContent = CARD_CSS;
      document.head.append(this.#style);
    }
    const root = el('div', 'cs-root ccs-root');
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

  #card(content: CardContent): HTMLElement {
    const { site, cat, saying, mask, count, rewardWon } = content;
    const card = el('section', 'cs-card ccs-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'false');
    card.setAttribute('aria-labelledby', 'ccs-name');

    const head = el('header', 'ccs-head');
    const face = el('div', 'ccs-face');
    const img = el('img', 'ccs-portrait');
    img.alt = '';
    img.src = 'data:image/svg+xml,' + encodeURIComponent(portrait(cat));
    face.append(img);
    const title = el('div', 'ccs-title');
    const name = el('h2', 'ccs-name', cat.name);
    name.id = 'ccs-name';
    title.append(el('p', 'ccs-place', site.place), name, el('p', 'ccs-shelter', site.name));
    head.append(face, title);

    const body = el('div', 'ccs-body');
    const facts = el('dl', 'ccs-facts');
    facts.append(
      el('dt', 'ccs-label', '특징'), el('dd', 'ccs-fact', cat.trait),
      el('dt', 'ccs-label', '좋아하는 자리'), el('dd', 'ccs-fact', cat.spot),
      el('dt', 'ccs-label', '오늘의 한마디'), el('dd', 'ccs-saying', saying),
    );
    body.append(facts, el('p', 'ccs-result', resultLine(content)));

    const foot = el('footer', 'ccs-foot');
    foot.dataset.complete = String(rewardWon > 0);
    const state = el('span', 'ccs-state', rewardWon > 0 ? '급식소 ' + SHELTER_COUNT + '곳 완료 +' + won(rewardWon) : '돌본 급식소 ' + count + '/' + SHELTER_COUNT);
    state.title = '급식소 ' + SHELTER_COUNT + '곳을 모두 돌보면 ' + won(COMPLETE_REWARD_WON);
    const marks = el('span', 'ccs-marks');
    marks.setAttribute('aria-hidden', 'true');
    for (const s of SHELTER_SITES) {
      const m = el('i', 'ccs-mark');
      m.dataset.fed = String((mask & (1 << s.index)) !== 0);
      m.dataset.now = String(s === site);
      marks.append(m);
    }
    state.append(marks);
    const close = el('button', 'ccs-close');
    close.type = 'button';
    close.append(el('kbd', 'ccs-key', 'E'), ' 닫기');
    close.addEventListener('click', () => { this.#onClose(); });
    foot.append(state, close);

    card.append(head, body, foot);
    return card;
  }
}
