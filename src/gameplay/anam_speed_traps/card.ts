import { CARD_S, MAX_STARS } from './catalog.ts';
import type { PassReceipt } from './ledger.ts';

/** Every selector starts at .ast-root with no weight of its own, so nothing leaks out and nothing outside is overruled. */
export const SPEED_CARD_CSS = `
:where(.ast-root) { position: absolute; inset: 0; z-index: 3; pointer-events: none; overflow: hidden; color: #1a1715; font: 400 14px/1.4 "Plex KR", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; letter-spacing: -0.01em; word-break: keep-all; font-variant-numeric: tabular-nums; }
:where(.ast-root) .ast-card { position: absolute; left: 0; top: 0; box-sizing: border-box; width: min(296px, calc(100vw - 24px)); padding: 9px 13px 11px; background: #f6f1e7; border: 1px solid #1a1715; border-top: 3px solid #8b0029; pointer-events: none; visibility: hidden; opacity: 0; }
:where(.ast-root) .ast-card.on { visibility: visible; opacity: 1; animation: ast-in 160ms ease-out; }
:where(.ast-root) .ast-head { display: flex; align-items: baseline; gap: 8px; font-size: 12px; white-space: nowrap; }
:where(.ast-root) .ast-kind { font-weight: 600; color: #8b0029; }
:where(.ast-root) .ast-name { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; text-align: right; color: #5c544c; }
:where(.ast-root) .ast-main { display: flex; align-items: center; gap: 6px; margin-top: 3px; }
:where(.ast-root) .ast-speed { font: 700 32px/1.1 "Nanum Coding", monospace; letter-spacing: -0.04em; }
:where(.ast-root) .ast-unit { align-self: flex-end; padding-bottom: 4px; font: 700 13px/1 "Nanum Coding", monospace; color: #5c544c; }
:where(.ast-root) .ast-stars { display: flex; gap: 4px; margin-left: auto; }
:where(.ast-root) .ast-star { width: 22px; height: 22px; background: #d3c9b8; clip-path: polygon(50% 2%, 62% 36%, 98% 37%, 69% 58%, 79% 93%, 50% 72%, 21% 93%, 31% 58%, 2% 37%, 38% 36%); }
:where(.ast-root) .ast-star.on { background: #8b0029; }
:where(.ast-root) .ast-foot { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-top: 5px; padding-top: 5px; border-top: 1px solid rgba(26, 23, 21, 0.22); font-size: 13px; white-space: nowrap; }
:where(.ast-root) .ast-pay { font-weight: 600; color: #8b0029; }
@keyframes ast-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { :where(.ast-root) .ast-card.on { animation: none; } }
`;

/** Parts of the interface the card must never touch. */
export const NEIGHBOURS = [
  '.hud .todo.on', '.hud .hint.on', '.hud .time.on', '.hud .gauge.on', '.hud .ledger', '.hud .notice.on', '.hud .punch.on', '.hud .slip',
  '.hud .prompt.on', '.hud .ask.on', '.hud .echo.on', '.hud .sub.on', '.hud .speed.on', '.hud .dial', '.hud .strip', '.hud .street.on', '.hud .onair.on', '.verdict.on', '.relock.on',
  '.afm-card.on', '.pa-dock.on', '.pa-eta-toast.on', '.pa-radio-toast.on', '.pa-drawer.on', '.pc-hint.on', '.pc-receipt.on',
  '.ccx-card', '.ccx-panel', '.ku-act', '.ni-card:not([hidden])', '.cj-chip', '.cj-card', '.cs-card',
].join(', ');

export interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export interface Spot { readonly left: number; readonly top: number }

/**
 * Upper edge of the card, below the place of the radio card. That one opens at 64 px at any moment, also while this card is up, and is at most
 * RADIO_CARD_PX high.
 */
export const RADIO_CARD_TOP_PX = 64;
export const RADIO_CARD_PX = 104;
export const CARD_GAP_PX = 10;
export const CARD_TOP_PX = RADIO_CARD_TOP_PX + RADIO_CARD_PX + CARD_GAP_PX;
/** The middle of the road stays visible: the card never starts below this share of the window. */
const LOWEST = 0.5;
const STEP_PX = 12;

export const overlaps = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Free place nearest to the usual one, which is centred at CARD_TOP_PX. Null when the window has none. */
export function placeCard(width: number, height: number, screenW: number, screenH: number, boxes: readonly Box[]): Spot | null {
  const centre = Math.round((screenW - width) / 2);
  const solid = boxes.filter((b) => b.right > b.left && b.bottom > b.top);
  const free = (left: number, top: number): boolean => {
    if (left < CARD_GAP_PX || left + width > screenW - CARD_GAP_PX || top + height > screenH - CARD_GAP_PX) return false;
    const mine: Box = { left: left - CARD_GAP_PX, right: left + width + CARD_GAP_PX, top: top - CARD_GAP_PX, bottom: top + height + CARD_GAP_PX };
    return !solid.some((b) => overlaps(mine, b));
  };
  let best: Spot | null = null;
  let cost = Infinity;
  for (let top = CARD_TOP_PX; top <= Math.max(CARD_TOP_PX, screenH * LOWEST); top += STEP_PX) {
    const down = top - CARD_TOP_PX;
    if (down >= cost) break;
    for (let side = 0; side * 1.5 + down < cost && side <= screenW / 2; side += STEP_PX) {
      const left = free(centre - side, top) ? centre - side : free(centre + side, top) ? centre + side : null;
      if (left === null) continue;
      best = { left, top };
      cost = side * 1.5 + down;
      break;
    }
  }
  return best;
}

export interface CardText {
  readonly name: string;
  readonly speed: string;
  /** Stars of this pass. */
  readonly stars: number;
  readonly line: string;
  readonly pay: string;
}

const kmh = (tenths: number): string => (tenths / 10).toFixed(1);
export const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');

export function textOf(r: PassReceipt): CardText {
  const next = r.trap.starsKmh[r.bestStars];
  const line = r.newBest ? '최고 기록' + (next === undefined ? '' : ', 다음 별 ' + next + ' km/h') : '최고 ' + kmh(r.best) + ' km/h' + (next === undefined ? '' : ', 다음 별 ' + next);
  return { name: r.trap.name, speed: kmh(r.tenths), stars: r.stars, line, pay: r.rewardWon > 0 ? '+' + won(r.rewardWon) : '' };
}

interface Parts { root: HTMLElement; style: HTMLElement; card: HTMLElement; name: HTMLElement; speed: HTMLElement; stars: HTMLElement[]; starBox: HTMLElement; line: HTMLElement; pay: HTMLElement }

/** Result of a pass. It takes no clicks, stops nothing and gives way to everything else on the screen. */
export class SpeedCard {
  #parts: Parts | null = null;
  #text: CardText | null = null;
  #left = 0;
  #spot: Spot | null = null;

  get shown(): CardText | null { return this.#text; }
  get leftS(): number { return this.#left; }

  /** Without a page the card only keeps its state. */
  mount(): void {
    if (this.#parts || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    const make = (tag: string, name: string, parent?: HTMLElement): HTMLElement => {
      const el = document.createElement(tag);
      el.className = name;
      parent?.append(el);
      return el;
    };
    const style = document.createElement('style');
    style.textContent = SPEED_CARD_CSS;
    const root = make('div', 'ast-root');
    const card = make('div', 'ast-card', root);
    card.setAttribute('role', 'status');
    card.setAttribute('aria-live', 'polite');
    const head = make('div', 'ast-head', card);
    make('span', 'ast-kind', head).textContent = '과속 단속 결과';
    const name = make('span', 'ast-name', head);
    const main = make('div', 'ast-main', card);
    const speed = make('b', 'ast-speed', main);
    make('span', 'ast-unit', main).textContent = 'km/h';
    const starBox = make('span', 'ast-stars', main);
    starBox.setAttribute('role', 'img');
    const stars = Array.from({ length: MAX_STARS }, () => make('i', 'ast-star', starBox));
    const foot = make('div', 'ast-foot', card);
    const line = make('span', 'ast-line', foot);
    const pay = make('span', 'ast-pay', foot);
    document.head.append(style);
    (document.getElementById('ui') ?? document.body).append(root);
    this.#parts = { root, style, card, name, speed, stars, starBox, line, pay };
  }

  show(text: CardText): void {
    this.#text = text;
    this.#left = CARD_S;
    this.#spot = null;
    const p = this.#parts;
    if (!p) return;
    p.card.classList.remove('on');
    p.name.textContent = text.name;
    p.speed.textContent = text.speed;
    p.stars.forEach((el, i) => { el.classList.toggle('on', i < text.stars); });
    p.starBox.setAttribute('aria-label', '별 ' + MAX_STARS + '개 중 ' + text.stars + '개');
    p.line.textContent = text.line;
    p.pay.textContent = text.pay;
  }

  hide(): void {
    this.#text = null;
    this.#left = 0;
    this.#spot = null;
    this.#parts?.card.classList.remove('on');
  }

  /** covered: a menu or the photo mode is open. The card waits behind it and keeps its time. */
  update(dt: number, covered: boolean): void {
    if (!this.#text) return;
    if (covered) {
      this.#spot = null;
      this.#parts?.card.classList.remove('on');
      return;
    }
    if (this.#left <= 0) {
      this.hide();
      return;
    }
    this.#place();
    this.#left -= Number.isFinite(dt) && dt > 0 ? dt : 0;
  }

  /** Stays where it is until something else needs the place. */
  #place(): void {
    const p = this.#parts;
    if (!p || typeof document.querySelectorAll !== 'function') return;
    const { width, height } = p.card.getBoundingClientRect();
    const boxes: Box[] = [];
    for (const el of document.querySelectorAll(NEIGHBOURS)) boxes.push(el.getBoundingClientRect());
    const at = this.#spot;
    if (at && at.left + width <= innerWidth && at.top + height <= innerHeight && !boxes.some((b) => b.right > b.left && b.bottom > b.top && overlaps({ ...at, right: at.left + width, bottom: at.top + height }, b))) return;
    this.#spot = placeCard(width, height, innerWidth, innerHeight, boxes);
    p.card.classList.toggle('on', this.#spot !== null);
    if (!this.#spot) return;
    p.card.style.left = this.#spot.left + 'px';
    p.card.style.top = this.#spot.top + 'px';
  }

  dispose(): void {
    this.hide();
    this.#parts?.root.remove();
    this.#parts?.style.remove();
    this.#parts = null;
  }
}
