/** The on-air card below the top middle of the screen. It takes no clicks and gives way to everything else. */

import { safeClamp } from '../campus_ambience/safe_audio.ts';

export const CARD_S = 4.5;
/** Seconds between two looks at the neighbours while the card is up. */
const LOOK_S = 0.1;

export type CardKind = 'dj' | 'flash' | 'hour' | 'tune';
export interface CardText {
  readonly kind: CardKind;
  readonly frequency: string;
  readonly station: string;
  readonly text: string;
  /** Keys that do something here, with what they do. */
  readonly keys?: readonly (readonly [key: string, does: string])[];
}
const LABELS: Readonly<Record<CardKind, string>> = { dj: '온에어', flash: '안암 속보', hour: '정각 시보', tune: '라디오' };

/** Every selector starts at .afm-root with no weight of its own, so nothing leaks out and nothing outside is overruled. */
export const ANAM_FM_CSS = `
:where(.afm-root) { position: absolute; inset: 0; z-index: 2; pointer-events: none; overflow: hidden; font: 400 14px/1.45 "Plex KR", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; letter-spacing: -0.01em; word-break: keep-all; overflow-wrap: anywhere; }
:where(.afm-root) .afm-card { position: absolute; top: 64px; left: 50%; box-sizing: border-box; width: clamp(224px, calc(100vw - 690px), 380px); padding: 8px 12px 10px; transform: translate(-50%, -6px); background: #f6f1e7; color: #1a1715; border: 1px solid #1a1715; pointer-events: none; opacity: 0; visibility: hidden; transition: opacity 280ms ease, transform 280ms ease, visibility 0s linear 280ms; }
:where(.afm-root) .afm-card.on { opacity: 1; visibility: visible; transform: translate(-50%, 0); transition: opacity 160ms ease, transform 200ms ease, visibility 0s; }
:where(.afm-root) .afm-card.cut { transition: none; }
:where(.afm-root) .afm-card.narrow { width: 236px; }
:where(.afm-root) .afm-head { display: flex; align-items: baseline; gap: 8px; font-size: 12px; white-space: nowrap; }
:where(.afm-root) .afm-freq { font: 700 14px/1.3 "Nanum Coding", monospace; color: #8b0029; }
:where(.afm-root) .afm-name { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; color: #5c544c; }
:where(.afm-root) .afm-kind { font-weight: 600; color: #8b0029; }
:where(.afm-root) .afm-card[data-kind="flash"] .afm-kind { padding: 0 6px; background: #8b0029; color: #f6f1e7; }
:where(.afm-root) .afm-text { margin: 4px 0 0; font-weight: 600; text-wrap: pretty; }
:where(.afm-root) .afm-keys { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 6px; font-size: 12px; color: #5c544c; }
:where(.afm-root) .afm-keys:empty { display: none; }
:where(.afm-root) .afm-keys kbd { display: inline-block; min-width: 18px; margin-right: 5px; padding: 1px 0 2px; background: #1a1715; color: #f6f1e7; font: 700 12px/1.3 "Nanum Coding", monospace; text-align: center; }
@media (prefers-reduced-motion: reduce) { :where(.afm-root) .afm-card, :where(.afm-root) .afm-card.on { transition: none; transform: translate(-50%, 0); } }
`;

/** Parts of the interface the card must never touch. */
export const NEIGHBOURS = [
  '.hud .todo.on', '.hud .hint.on', '.hud .time.on', '.hud .gauge.on', '.hud .ledger', '.hud .notice.on', '.hud .punch.on',
  '.hud .prompt.on', '.hud .ask.on', '.hud .echo.on', '.hud .sub.on', '.hud .speed.on', '.hud .dial', '.verdict.on',
  '.pa-dock.on', '.pa-eta-toast.on', '.pa-radio-toast.on', '.pa-drawer.on', '.pc-hint.on', '.pc-receipt.on',
  '.ccx-card', '.ccx-panel', '.ku-act', '.ni-card:not([hidden])', '.cj-chip', '.cj-card',
].join(', ');

interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export const overlaps = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

export class OnAirCard {
  #root: HTMLElement | null = null;
  #style: HTMLElement | null = null;
  #card: HTMLElement | null = null;
  #freq: HTMLElement | null = null;
  #name: HTMLElement | null = null;
  #kind: HTMLElement | null = null;
  #text: HTMLElement | null = null;
  #keys: HTMLElement | null = null;
  #left = 0;
  #look = 0;
  #shown: CardText | null = null;

  /** Without a page the card only keeps its state. */
  mount(): void {
    if (this.#root || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    const make = (tag: string, name: string): HTMLElement => {
      const el = document.createElement(tag);
      el.className = name;
      return el;
    };
    this.#style = document.createElement('style');
    this.#style.textContent = ANAM_FM_CSS;
    this.#root = make('div', 'afm-root');
    this.#card = make('div', 'afm-card');
    // The host talks all the time, so a screen reader hears it only when it has nothing else to say.
    this.#card.setAttribute('role', 'status');
    this.#card.setAttribute('aria-live', 'polite');
    const head = make('div', 'afm-head');
    this.#freq = make('span', 'afm-freq');
    this.#name = make('span', 'afm-name');
    this.#kind = make('span', 'afm-kind');
    this.#text = make('p', 'afm-text');
    this.#keys = make('div', 'afm-keys');
    head.append(this.#freq, this.#name, this.#kind);
    this.#card.append(head, this.#text, this.#keys);
    this.#root.append(this.#card);
    document.head.append(this.#style);
    (document.getElementById('ui') ?? document.body).append(this.#root);
  }

  /** What is on the screen now. */
  get shown(): CardText | null { return this.#shown; }
  get leftS(): number { return this.#left; }

  /** False when a neighbour is in the way; then nothing is shown. */
  show(text: CardText): boolean {
    if (this.#card) {
      this.#freq!.textContent = text.frequency;
      this.#name!.textContent = text.station;
      this.#kind!.textContent = LABELS[text.kind];
      this.#text!.textContent = text.text;
      this.#keys!.replaceChildren(...(text.keys ?? []).map(([key, does]) => {
        const item = document.createElement('span'), cap = document.createElement('kbd');
        cap.textContent = key;
        item.append(cap, does);
        return item;
      }));
      this.#card.dataset.kind = text.kind;
      // On smaller screens the chips of campus_jobs reach into the wide card but leave room for the narrow one.
      this.#card.classList.remove('narrow');
      if (this.#blocked()) this.#card.classList.add('narrow');
      if (this.#card.classList.contains('narrow') && this.#blocked()) {
        this.hide(true);
        return false;
      }
      this.#card.classList.remove('cut');
      this.#card.classList.add('on');
    }
    this.#shown = text;
    this.#left = CARD_S;
    this.#look = LOOK_S;
    return true;
  }

  /** now: without fading, because something else needs the place. */
  hide(now = false): void {
    this.#shown = null;
    this.#left = 0;
    this.#card?.classList.toggle('cut', now);
    this.#card?.classList.remove('on');
  }

  update(dt: number): void {
    if (!this.#shown) return;
    const step = safeClamp(dt, 0, 1, 0);
    this.#left -= step;
    if (this.#left <= 1e-6) {
      this.hide();
      return;
    }
    this.#look -= step;
    if (this.#look > 0) return;
    this.#look = LOOK_S;
    if (this.#blocked()) this.hide(true);
  }

  dispose(): void {
    this.hide(true);
    this.#root?.remove();
    this.#style?.remove();
    this.#root = this.#style = this.#card = this.#freq = this.#name = this.#kind = this.#text = this.#keys = null;
  }

  #blocked(): boolean {
    if (!this.#card || typeof document.querySelectorAll !== 'function') return false;
    const own = this.#card.getBoundingClientRect();
    // The card slides in from a little above its place.
    const mine: Box = { left: own.left, right: own.right, top: own.top, bottom: own.bottom + 6 };
    for (const el of document.querySelectorAll(NEIGHBOURS)) {
      const box = el.getBoundingClientRect();
      if (box.width > 0 && box.height > 0 && overlaps(mine, box)) return true;
    }
    return false;
  }
}
