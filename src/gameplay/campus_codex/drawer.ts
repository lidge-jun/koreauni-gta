import { h } from '../../ui/dom.ts';
import { CODEX_CATEGORIES, CODEX_COUNT, CODEX_RANKS } from './catalog.ts';
import type { CodexCategoryId } from './catalog.ts';
import type { CodexItem, CodexSnapshot } from './tracker.ts';

export type CodexTab = CodexCategoryId | 'all';

export interface CodexCard {
  readonly kind: 'milestone' | 'rank';
  readonly label: string;
  readonly title: string;
  readonly note: string;
}

const CARD_S = 4.2;
const RANK_CARD_S = 5.6;
const TABS: readonly { id: CodexTab; label: string }[] = [{ id: 'all', label: '전체' }, ...CODEX_CATEGORIES];

/** Every selector starts at .ccx-root with no specificity of its own, so nothing leaks out and nothing outside is overruled. */
export const CAMPUS_CODEX_CSS = `
:where(.ccx-root) { position: absolute; inset: 0; z-index: 62; pointer-events: none; font: 400 14px/1.5 "Plex KR", Pretendard, "Apple SD Gothic Neo", sans-serif; color: #1a1715; letter-spacing: -0.01em; word-break: keep-all; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
:where(.ccx-root) .ccx-panel { position: absolute; top: 0; right: 0; bottom: 0; width: min(432px, 100vw); display: flex; flex-direction: column; background: #f6f1e7; border-left: 1px solid #1a1715; pointer-events: auto; animation: ccx-in 180ms cubic-bezier(0.2, 0.8, 0.3, 1); }
:where(.ccx-root) .ccx-head { padding: 22px 24px 18px; border-bottom: 1px solid #1a1715; }
:where(.ccx-root) .ccx-bar { display: flex; align-items: center; justify-content: space-between; }
:where(.ccx-root) .ccx-name { margin: 0; font: 800 23px/1.3 "Nanum Notice", "Plex KR", serif; }
:where(.ccx-root) .ccx-close { width: 36px; height: 36px; margin: -6px -8px -6px 0; padding: 0; border: 0; background: none; color: #1a1715; font: 400 24px/1 "Plex KR", sans-serif; cursor: pointer; }
:where(.ccx-root) .ccx-close:hover { color: #8b0029; }
:where(.ccx-root) .ccx-state { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-top: 14px; }
:where(.ccx-root) .ccx-rank { display: inline-block; padding: 4px 10px 5px; background: #8b0029; color: #f6f1e7; font-weight: 600; }
:where(.ccx-root) .ccx-next { margin: 7px 0 0; font-size: 13px; color: #5c544c; }
:where(.ccx-root) .ccx-count { font: 700 34px/1 "Nanum Coding", monospace; letter-spacing: -0.04em; white-space: nowrap; }
:where(.ccx-root) .ccx-count small { font-size: 16px; color: #5c544c; }
:where(.ccx-root) .ccx-track { position: relative; height: 8px; margin-top: 14px; border: 1px solid #1a1715; }
:where(.ccx-root) .ccx-fill { height: 100%; background: #8b0029; transform-origin: 0 50%; transition: transform 240ms ease; }
:where(.ccx-root) .ccx-mark { position: absolute; top: 0; bottom: 0; width: 1px; background: #1a1715; }
:where(.ccx-root) .ccx-filter { padding: 14px 24px 8px; border-bottom: 1px solid #1a1715; }
:where(.ccx-root) .ccx-tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
:where(.ccx-root) .ccx-tab { display: flex; justify-content: space-between; align-items: center; gap: 6px; min-width: 0; min-height: 36px; padding: 6px 9px; border: 1px solid rgba(26, 23, 21, 0.35); background: none; color: #1a1715; font: 400 13px/1.5 "Plex KR", sans-serif; letter-spacing: inherit; white-space: nowrap; text-align: left; cursor: pointer; }
:where(.ccx-root) .ccx-tab span { font: 400 12px/1 "Nanum Coding", monospace; letter-spacing: -0.04em; color: #5c544c; }
:where(.ccx-root) .ccx-tab:hover { border-color: #8b0029; color: #8b0029; }
:where(.ccx-root) .ccx-tab[aria-selected="true"] { background: #1a1715; border-color: #1a1715; color: #f6f1e7; font-weight: 600; }
:where(.ccx-root) .ccx-tab[aria-selected="true"] span { color: #f6f1e7; }
:where(.ccx-root) .ccx-only { display: flex; align-items: center; gap: 8px; min-height: 36px; margin-top: 4px; padding: 0; border: 0; background: none; color: #1a1715; font: 400 13px/1.5 "Plex KR", sans-serif; letter-spacing: inherit; cursor: pointer; }
:where(.ccx-root) .ccx-only:hover { color: #8b0029; }
:where(.ccx-root) .ccx-only i { width: 14px; height: 14px; border: 1px solid #1a1715; }
:where(.ccx-root) .ccx-only[aria-checked="true"] i { background: #8b0029; border-color: #8b0029; box-shadow: inset 0 0 0 2px #f6f1e7; }
:where(.ccx-root) .ccx-tab:focus-visible, :where(.ccx-root) .ccx-only:focus-visible, :where(.ccx-root) .ccx-close:focus-visible, :where(.ccx-root) .ccx-list:focus-visible { outline: 2px solid #8b0029; outline-offset: -3px; }
:where(.ccx-root) .ccx-only:focus-visible { outline-offset: 2px; }
:where(.ccx-root) .ccx-list { flex: 1; min-height: 0; margin: 0; padding: 0 24px 12px; list-style: none; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #8b0029 transparent; }
:where(.ccx-root) .ccx-item { display: grid; grid-template-columns: 1fr auto; column-gap: 16px; align-items: center; padding: 13px 0; border-bottom: 1px solid rgba(26, 23, 21, 0.2); }
:where(.ccx-root) .ccx-item:last-child { border-bottom: 0; }
:where(.ccx-root) .ccx-title { margin: 0; font: 600 15px/1.45 "Plex KR", sans-serif; }
:where(.ccx-root) .ccx-hint { margin: 2px 0 0; font-size: 13px; color: #5c544c; }
:where(.ccx-root) .ccx-none { padding: 28px 0; color: #5c544c; }
:where(.ccx-root) .ccx-side { text-align: right; font: 400 13px/1.5 "Nanum Coding", monospace; color: #5c544c; white-space: nowrap; }
:where(.ccx-root) .ccx-side b { display: block; font-weight: 700; color: #1a1715; }
:where(.ccx-root) .ccx-item[data-done="true"] .ccx-side b { color: #8b0029; }
:where(.ccx-root) .ccx-foot { padding: 10px 24px 12px; border-top: 1px solid #1a1715; font-size: 13px; color: #5c544c; }
:where(.ccx-root) .ccx-card { position: absolute; top: 72px; right: 22px; width: min(288px, calc(100vw - 32px)); padding: 11px 14px 12px; background: #f6f1e7; border: 1px solid #1a1715; animation: ccx-in 180ms cubic-bezier(0.2, 0.8, 0.3, 1); }
:where(.ccx-root) .ccx-card[data-kind="rank"] { background: #8b0029; border-color: #8b0029; color: #f6f1e7; }
:where(.ccx-root) .ccx-label { margin: 0; font-size: 12px; color: #8b0029; }
:where(.ccx-root) .ccx-card[data-kind="rank"] .ccx-label, :where(.ccx-root) .ccx-card[data-kind="rank"] .ccx-hint { color: #f6f1e7; }
@media (max-width: 480px) { :where(.ccx-root) .ccx-head { padding: 18px 16px 16px; } :where(.ccx-root) .ccx-filter { padding: 12px 16px 6px; } :where(.ccx-root) .ccx-tab { padding: 6px 7px; gap: 4px; } :where(.ccx-root) .ccx-list { padding: 0 16px 12px; } :where(.ccx-root) .ccx-foot { padding: 10px 16px 12px; } }
@keyframes ccx-in { from { opacity: 0; transform: translateX(16px); } }
@media (prefers-reduced-motion: reduce) { :where(.ccx-root) .ccx-panel, :where(.ccx-root) .ccx-card { animation: none; } :where(.ccx-root) .ccx-fill { transition: none; } }
`;

const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');

export interface CampusCodexDrawerDeps {
  readonly headless: boolean;
  /** The drawer may open: the game is on screen, without a menu or a camera view. */
  allowed(): boolean;
  snapshot(): CodexSnapshot;
}

/**
 * The drawer on the right edge and the small cards at the top right.
 * While it is closed and no card is due, the page holds no element of it apart from the style sheet.
 * Without a document it keeps the same state and draws nothing.
 */
export class CampusCodexDrawer {
  readonly #deps: CampusCodexDrawerDeps;
  readonly #headless: boolean;
  #tab: CodexTab = 'all';
  #pendingOnly = false;
  #open = false;
  #style: HTMLStyleElement | null = null;
  #panel: { root: HTMLElement; list: HTMLElement; tabs: Map<CodexTab, HTMLElement>; only: HTMLElement; rank: HTMLElement; next: HTMLElement; count: HTMLElement; track: HTMLElement; fill: HTMLElement } | null = null;
  #drawn = '';
  readonly #cards: CodexCard[] = [];
  #cardLeftS = 0;
  #cardRoot: HTMLElement | null = null;
  /** The mouse was steering the view when the drawer opened. */
  #hadPointer = false;
  #releasing = false;

  constructor(deps: CampusCodexDrawerDeps) {
    this.#deps = deps;
    this.#headless = deps.headless || typeof document === 'undefined';
    if (!this.#headless) document.addEventListener('pointerlockchange', this.#pointerChange, true);
  }

  get isOpen(): boolean { return this.#open; }
  get tab(): CodexTab { return this.#tab; }
  get pendingOnly(): boolean { return this.#pendingOnly; }
  /** Cards that are shown or waiting, the current one first. */
  get cards(): readonly CodexCard[] { return this.#cards; }

  open(): boolean {
    if (this.#open) return true;
    if (!this.#deps.allowed()) return false;
    this.#open = true;
    if (this.#headless) return true;
    this.#mountPanel();
    this.refresh();
    this.#hadPointer = document.pointerLockElement !== null;
    if (this.#hadPointer) {
      this.#releasing = true;
      document.exitPointerLock();
    }
    this.#panel?.tabs.get(this.#tab)?.focus({ preventScroll: true });
    return true;
  }

  /** resume: give the mouse back to the view, when the player closes the drawer. */
  close(resume = true): void {
    if (!this.#open) return;
    this.#open = false;
    this.#panel?.root.remove();
    this.#panel = null;
    this.#drawn = '';
    if (this.#headless || !resume) return;
    const view = document.getElementById('view');
    view?.focus({ preventScroll: true });
    if (this.#hadPointer && document.pointerLockElement === null) {
      void Promise.resolve(view?.requestPointerLock()).catch(() => { /* the browser may refuse; a click on the view asks again */ });
    }
  }

  toggle(): boolean {
    if (this.#open) this.close();
    else this.open();
    return this.#open;
  }

  select(tab: CodexTab): void {
    if (!TABS.some((t) => t.id === tab)) return;
    this.#tab = tab;
    if (this.#panel) this.#panel.list.scrollTop = 0;
    this.refresh();
  }

  /** Leaves out what is already unlocked, in every category. */
  showPendingOnly(on: boolean): void {
    this.#pendingOnly = on;
    if (this.#panel) this.#panel.list.scrollTop = 0;
    this.refresh();
  }

  /** Draws what changed. */
  refresh(): void {
    const panel = this.#panel;
    if (!panel) return;
    const s = this.#deps.snapshot();
    const key = this.#tab + this.#pendingOnly + s.items.map((i) => (i.unlocked ? 'x' : i.value)).join();
    if (key === this.#drawn) return;
    this.#drawn = key;

    panel.rank.textContent = s.title;
    panel.next.textContent = s.nextTitle ? '다음 칭호 ' + s.nextTitle + '까지 ' + s.toNext + '개' : '모든 칭호를 얻었습니다';
    panel.count.replaceChildren(String(s.count), h('small', null, ' / ' + s.total));
    panel.track.setAttribute('aria-valuenow', String(s.count));
    panel.fill.style.transform = 'scaleX(' + s.count / s.total + ')';
    for (const [id, el] of panel.tabs) {
      el.setAttribute('aria-selected', String(id === this.#tab));
      el.tabIndex = id === this.#tab ? 0 : -1;
      const n = id === 'all' ? s : s.categories[id];
      el.lastElementChild!.textContent = n.count + '/' + n.total;
    }
    const top = panel.list.scrollTop;
    const rows = s.items.filter((i) => (this.#tab === 'all' || i.milestone.category === this.#tab) && !(this.#pendingOnly && i.unlocked));
    panel.only.setAttribute('aria-checked', String(this.#pendingOnly));
    panel.list.replaceChildren(...(rows.length > 0 ? rows.map((i) => this.#row(i)) : [h('li.ccx-none', null, this.#tab === 'all' ? '도감을 모두 채웠습니다.' : '이 분류는 모두 기록했습니다.')]));
    panel.list.scrollTop = top;
  }

  notify(card: CodexCard): void {
    this.#cards.push(card);
  }

  clearCards(): void {
    this.#cards.length = 0;
    this.#cardLeftS = 0;
    this.#dropCard();
  }

  frame(dt: number): void {
    if (this.#open && !this.#deps.allowed()) this.close(false);
    const card = this.#cards[0];
    if (!card) return;
    // The slip of a mission and the stamp of the photo challenge use the same corner and go first.
    if (this.#open || !this.#deps.allowed() || this.#cornerTaken()) { this.#dropCard(); return; }
    if (this.#cardLeftS <= 0) this.#cardLeftS = card.kind === 'rank' ? RANK_CARD_S : CARD_S;
    if (!this.#cardRoot) this.#mountCard(card);
    this.#cardLeftS -= dt;
    if (this.#cardLeftS > 0) return;
    this.#cards.shift();
    this.#dropCard();
  }

  dispose(): void {
    this.close(false);
    this.clearCards();
    this.#style?.remove();
    this.#style = null;
    if (!this.#headless) document.removeEventListener('pointerlockchange', this.#pointerChange, true);
  }

  // ---- page

  /**
   * src/ui opens the pause menu when the mouse is let go during play. Letting go for the drawer is no pause, so that one event ends here.
   * A click on the view takes the mouse back, which closes the drawer.
   */
  readonly #pointerChange = (e: Event): void => {
    if (document.pointerLockElement === null) {
      if (this.#releasing) e.stopImmediatePropagation();
      this.#releasing = false;
    } else if (this.#open) this.close(false);
  };

  #cornerTaken(): boolean {
    return !this.#headless && document.querySelector('.pc-receipt.on, .verdict.on') !== null;
  }

  #host(): HTMLElement {
    if (!this.#style) {
      this.#style = h<HTMLStyleElement>('style', { 'data-module': 'campus_codex' }, CAMPUS_CODEX_CSS);
      document.head.append(this.#style);
    }
    return document.getElementById('ui') ?? document.body;
  }

  #mountPanel(): void {
    const tabs = new Map(TABS.map((t) => [t.id, h<HTMLElement>('button.ccx-tab', { type: 'button', role: 'tab', onclick: () => { this.select(t.id); } }, t.label, h('span', null))]));
    const only = h('button.ccx-only', { type: 'button', role: 'switch', 'aria-checked': 'false', onclick: () => { this.showPendingOnly(!this.#pendingOnly); } }, h('i', { 'aria-hidden': 'true' }), '미달성만 보기');
    const rank = h('span.ccx-rank', null), next = h('p.ccx-next', null), count = h('div.ccx-count', null), fill = h('div.ccx-fill', null);
    const track = h('div.ccx-track', { role: 'progressbar', 'aria-label': '도감 진행률', 'aria-valuemin': 0, 'aria-valuemax': CODEX_COUNT }, fill,
      ...CODEX_RANKS.slice(1).map((r) => h('i.ccx-mark', { style: 'left:' + (r.at / CODEX_COUNT) * 100 + '%' })));
    const list = h('ul.ccx-list', { tabindex: 0, 'aria-label': '도감 기록' });
    const root = h('div.ccx-root', { 'data-part': 'drawer' },
      h('section.ccx-panel', { role: 'dialog', 'aria-label': '고대 생활 도감' },
        h('header.ccx-head', null,
          h('div.ccx-bar', null, h('h2.ccx-name', null, '고대 생활 도감'), h('button.ccx-close', { type: 'button', 'aria-label': '도감 닫기', onclick: () => { this.close(); } }, '×')),
          h('div.ccx-state', null, h('div', null, rank, next), count),
          track),
        h('div.ccx-filter', null, h('div.ccx-tabs', { role: 'tablist', 'aria-label': '도감 분류' }, ...tabs.values()), only),
        list,
        h('footer.ccx-foot', null, 'J 또는 Esc로 닫기')));
    this.#host().append(root);
    this.#panel = { root, list, tabs, only, rank, next, count, track, fill };
  }

  /** Arrow keys go through the tabs, which lie in rows of three. */
  keydown(e: KeyboardEvent): void {
    const step = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : e.code === 'ArrowDown' ? 3 : e.code === 'ArrowUp' ? -3 : 0;
    if (step === 0 || !this.#panel || document.activeElement?.getAttribute('role') !== 'tab') return;
    e.preventDefault();
    const at = TABS.findIndex((t) => t.id === this.#tab);
    this.select(TABS[(at + step + TABS.length) % TABS.length]!.id);
    this.#panel?.tabs.get(this.#tab)?.focus({ preventScroll: true });
  }

  #row({ milestone, unlocked, value, target }: CodexItem): HTMLElement {
    const state = unlocked ? '기록 완료' : target > 1 ? value.toLocaleString('ko-KR') + '/' + target.toLocaleString('ko-KR') : '미기록';
    return h('li.ccx-item', { 'data-done': String(unlocked) },
      h('div', null, h('h3.ccx-title', null, milestone.title), h('p.ccx-hint', null, milestone.hint)),
      h('div.ccx-side', null, h('b', null, state), won(milestone.rewardWon)));
  }

  #mountCard(card: CodexCard): void {
    if (this.#headless) return;
    this.#cardRoot = h('div.ccx-root', { 'data-part': 'card' },
      h('aside.ccx-card', { role: 'status', 'data-kind': card.kind },
        h('p.ccx-label', null, card.label), h('p.ccx-title', null, card.title), h('p.ccx-hint', null, card.note)));
    this.#host().append(this.#cardRoot);
  }

  #dropCard(): void {
    this.#cardRoot?.remove();
    this.#cardRoot = null;
  }
}
