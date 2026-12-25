import type { ViewSite } from './sites.ts';

export const CARD_KEYS = 'Esc·E·이동키로 돌아가기';

/**
 * One line at the lower edge. While it is on the page, the parts of the HUD that lie over the picture step back; the slips with news on
 * the right stay. The text wraps on a narrow window instead of running over the edge.
 */
export const CARD_CSS = [
  ':where(.cv-root) { position: absolute; inset: 0; z-index: 5; pointer-events: none; font: 400 clamp(14px, calc(9px + .47vw), 26px)/1.5 "Plex KR", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", sans-serif; letter-spacing: -.01em; word-break: keep-all; overflow-wrap: anywhere; transition: opacity .5s; }',
  ':where(.cv-root) *, :where(.cv-root) *::before { box-sizing: border-box; margin: 0; pointer-events: none; }',
  '#ui:has(.ui.large) :where(.cv-root) { font-size: clamp(16px, calc(11px + .52vw), 30px); }',
  ':where(.cv-root)[data-leaving="true"] { opacity: 0; }',
  ':where(.cv-root) .cv-card { position: absolute; left: 50%; bottom: 2.4em; transform: translateX(-50%); width: max-content; max-width: calc(100% - 3em); display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: .1em 1.1em; padding: .72em 1.4em .78em; background: #f6f1e7; color: #1a1715; border-top: .26em solid #8b0029; box-shadow: 0 .2em 1.4em rgba(26, 23, 21, .3); text-align: center; animation: cv-in .7s cubic-bezier(.2, .8, .3, 1) .35s backwards; }',
  ':where(.cv-root) .cv-card > * { min-width: 0; max-width: 100%; }',
  ':where(.cv-root) .cv-name { font: 800 1.14em/1.35 "Nanum Notice", "Nanum Myeongjo", "Noto Serif CJK KR", serif; color: #8b0029; }',
  ':where(.cv-root) .cv-line { font-size: 1em; }',
  ':where(.cv-root) .cv-keys { font-size: .82em; color: #5c544c; white-space: nowrap; }',
  '#ui:has(.cv-root) .hud > :not(.tape), #ui:has(.cv-root) .way, #ui:has(.cv-root) .pa-dock, #ui:has(.cv-root) .pc-hint { opacity: 0; visibility: hidden; }',
  '#ui.pa-photo-active .cv-root, #ui:has(.ui.shooting) .cv-root { display: none; }',
  '@keyframes cv-in { from { opacity: 0; transform: translate(-50%, .7em); } }',
  '@media (max-width: 720px) { :where(.cv-root) .cv-card { bottom: 1.2em; max-width: calc(100% - 1.6em); padding: .6em 1em .66em; } }',
  '@media (prefers-reduced-motion: reduce) { :where(.cv-root) .cv-card { animation: none; } :where(.cv-root) { transition: none; } }',
].join('\n');

/** The caption of a view. It never takes the mouse, and does nothing without a page, as in Node. */
export class ViewCard {
  readonly #headless: boolean;
  #style: HTMLStyleElement | null = null;
  #root: HTMLElement | null = null;
  #site: ViewSite | null = null;

  constructor(headless = false) {
    this.#headless = headless || typeof document === 'undefined';
  }

  get site(): ViewSite | null {
    return this.#site;
  }

  get element(): HTMLElement | null {
    return this.#root;
  }

  show(site: ViewSite): void {
    this.hide();
    this.#site = site;
    if (this.#headless) return;
    this.#style = document.createElement('style');
    this.#style.dataset.module = 'campus_viewpoints';
    this.#style.textContent = CARD_CSS;
    document.head.append(this.#style);
    const root = document.createElement('div');
    root.className = 'cv-root';
    const card = document.createElement('p');
    card.className = 'cv-card';
    card.setAttribute('role', 'status');
    for (const [name, text] of [['cv-name', site.name], ['cv-line', site.line], ['cv-keys', CARD_KEYS]] as const) {
      const part = document.createElement('span');
      part.className = name;
      part.textContent = text;
      card.append(part);
    }
    root.append(card);
    (document.getElementById('ui') ?? document.body).append(root);
    this.#root = root;
  }

  /** Lets the caption fade while the camera returns. hide() takes it off the page. */
  fade(): void {
    if (this.#root) this.#root.dataset.leaving = 'true';
  }

  /** Leaves nothing on the page, the style sheet included. */
  hide(): void {
    this.#site = null;
    this.#root?.remove();
    this.#root = null;
    this.#style?.remove();
    this.#style = null;
  }
}
