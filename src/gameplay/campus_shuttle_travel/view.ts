import { cycleFocus, moveFocus } from '../../ui/focus.ts';
import type { Direction } from '../../ui/focus.ts';
import { h } from '../../ui/dom.ts';
import { settings } from '../../ui/settings.ts';
import { LOOP, rideMinutes, STOPS } from './catalog.ts';
import type { ShuttleStop } from './catalog.ts';
import type { MapPhase, Phase, RidePhase } from './controller.ts';

/** Seconds between two looks at what stands around the map. */
const LOOK_S = 0.2;

/**
 * Every selector starts at .cst-root with no specificity of its own, so nothing leaks out. Sizes are em of the size that src/ui uses.
 * The map takes the free middle of the screen, see placeMap. The transit card covers everything: behind it the player and the camera move.
 */
export const CAMPUS_SHUTTLE_CSS = `
:where(.cst-root) { position: absolute; inset: 0; z-index: 64; pointer-events: none; font: 400 clamp(14px, calc(9px + .47vw), 26px)/1.4 "Plex KR", Pretendard, "Apple SD Gothic Neo", sans-serif; color: #1a1715; letter-spacing: -0.01em; word-break: keep-all; font-variant-numeric: tabular-nums; }
:where(.cst-root)[data-large="true"] { font-size: clamp(16px, calc(11px + .52vw), 30px); }
:where(.cst-root) * { box-sizing: border-box; margin: 0; }
:where(.cst-root) .cst-map { position: absolute; left: 50%; top: 50%; width: min(35em, calc(100vw - 2em)); max-height: calc(100vh - 2em); display: flex; flex-direction: column; container-type: inline-size; transform: translate(-50%, -50%); background: #f7f4ee; border: 1px solid #8b0029; pointer-events: auto; }
:where(.cst-root) .cst-map[data-placed="true"] { transform: none; }
:where(.cst-root) .cst-head { display: flex; align-items: baseline; gap: .8em; padding: .55em .9em .6em; background: #8b0029; color: #f7f4ee; }
:where(.cst-root) .cst-head h2 { flex: 1; font: 800 1.2em/1.3 "Nanum Notice", "Plex KR", serif; }
:where(.cst-root) .cst-close { padding: 0 .2em; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
:where(.cst-root) .cst-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 14em 1fr; }
:where(.cst-root) .cst-plan { position: relative; border-right: 1px solid rgba(139, 0, 41, .28); }
:where(.cst-root) .cst-plan svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
:where(.cst-root) .cst-plan path { fill: none; stroke: #8b0029; stroke-width: 4; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
:where(.cst-root) .cst-node { position: absolute; width: 1.75em; height: 1.75em; padding: 0; transform: translate(-50%, -50%); border: 2px solid #8b0029; border-radius: 50%; background: #f7f4ee; color: #8b0029; font: 700 .95em/1 "Nanum Coding", monospace; text-align: center; cursor: pointer; }
:where(.cst-root) .cst-node:hover, :where(.cst-root) .cst-node[data-here="true"] { background: #8b0029; color: #f7f4ee; }
:where(.cst-root) .cst-node[data-here="true"] { cursor: default; }
:where(.cst-root) .cst-tag { position: absolute; padding: 0 .15em; background: #f7f4ee; font-size: .82em; line-height: 1.25; white-space: nowrap; transform: translate(-50%, 1.2em); }
:where(.cst-root) .cst-tag[data-side="right"] { transform: translate(1.3em, -50%); }
:where(.cst-root) .cst-tag[data-side="left"] { transform: translate(calc(-100% - 1.3em), -50%); }
:where(.cst-root) .cst-list { padding: 0; list-style: none; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #8b0029 transparent; }
:where(.cst-root) .cst-list li + li { border-top: 1px solid rgba(139, 0, 41, .18); }
:where(.cst-root) .cst-row { display: grid; grid-template-columns: 1.7em 1fr auto; align-items: center; gap: .7em; width: 100%; min-height: 3.05em; padding: .3em .9em .3em .7em; border: 0; background: none; color: inherit; font: inherit; letter-spacing: inherit; text-align: left; cursor: pointer; }
:where(.cst-root) .cst-row:hover:not(:disabled), :where(.cst-root) .cst-row:focus-visible { background: #ecdfd9; outline: none; }
:where(.cst-root) .cst-row:focus-visible { box-shadow: inset .24em 0 0 #8b0029; }
:where(.cst-root) .cst-row kbd { padding: .32em 0; background: #8b0029; color: #f7f4ee; font: 700 1em/1 "Nanum Coding", monospace; text-align: center; }
:where(.cst-root) .cst-row strong { display: block; font-weight: 600; line-height: 1.3; }
:where(.cst-root) .cst-row small { display: block; font-size: .82em; line-height: 1.3; color: #5f4f4a; }
:where(.cst-root) .cst-row span:last-child { font-size: .88em; white-space: nowrap; }
:where(.cst-root) .cst-row:disabled { background: #f1e6df; color: inherit; cursor: default; }
:where(.cst-root) .cst-row:disabled kbd { background: none; box-shadow: inset 0 0 0 1px #8b0029; color: #8b0029; }
:where(.cst-root) .cst-row:disabled span:last-child { color: #8b0029; font-weight: 600; }
:where(.cst-root) .cst-close:focus-visible { outline: 2px solid #f7f4ee; outline-offset: 2px; }
:where(.cst-root) .cst-foot { display: flex; justify-content: space-between; gap: 1em; padding: .4em .9em .45em; border-top: 1px solid #8b0029; font-size: .86em; }
@container (max-width: 27em) { :where(.cst-root) .cst-body { grid-template-columns: 1fr; } :where(.cst-root) .cst-plan { display: none; } }
:where(.cst-root) .cst-card { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 1.1em; padding: 2em; background: #8b0029; color: #f7f4ee; text-align: center; opacity: 0; visibility: hidden; transition: opacity .16s, visibility .16s; }
:where(.cst-root) .cst-card.on { opacity: 1; visibility: visible; pointer-events: auto; transition-duration: .09s; }
:where(.cst-root) .cst-card p { font: 800 clamp(1.3em, 2.6vw, 2.5em)/1.35 "Nanum Notice", "Plex KR", serif; text-wrap: balance; }
:where(.cst-root) .cst-track { position: relative; width: min(22em, 60vw); height: 2px; background: rgba(247, 244, 238, .45); }
:where(.cst-root) .cst-track i { position: absolute; left: 0; top: -.38em; width: 1.7em; height: .8em; background: #f7f4ee; }
:where(.cst-root) .cst-card small { font-size: 1em; }
@media (prefers-reduced-motion: reduce) { :where(.cst-root) .cst-card { transition: none; } }
`;

/** Everything of the HUD and of other modules that the map keeps clear of. */
export const NEIGHBOURS = [
  '.hud .tl > *', '.hud .tc > *', '.hud .tr > *', '.hud .mid > *', '.hud .bl > *', '.hud .br > *', '.hud .bc > *', '.hud .tape > *', '.verdict',
  '.pa-dock', '.pa-eta-toast', '.pa-radio-toast', '.pc-hint', '.pc-receipt', '.ku-act', '.ni-card', '.cj-card', '.cj-chip', '.cs-card', '.ccx-card', '.afm-card', '.cb-card', '.ast-card',
].join(',');

export interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export interface Placed { readonly left: number; readonly top: number; readonly width: number; readonly maxHeight: number }
export const GAP_PX = 10;
/** Below this size the map would be of no use, so then it lies over its neighbours. */
const LEAST_W = 250, LEAST_H = 200;

/**
 * The free middle of the screen. What crosses the vertical middle line bounds the map above or below, everything else bounds it at the side.
 * The map stands as near to the middle as these bounds allow.
 */
export function placeMap(width: number, height: number, screenW: number, screenH: number, boxes: readonly Box[]): Placed {
  let left = GAP_PX, right = screenW - GAP_PX, top = GAP_PX, bottom = screenH - GAP_PX;
  const cx = screenW / 2, cy = screenH / 2;
  for (const b of boxes) {
    if (!(b.right > b.left && b.bottom > b.top)) continue;
    if (b.left < cx && b.right > cx) { if ((b.top + b.bottom) / 2 < cy) top = Math.max(top, b.bottom + GAP_PX); else bottom = Math.min(bottom, b.top - GAP_PX); }
    else if (b.right <= cx) left = Math.max(left, b.right + GAP_PX);
    else right = Math.min(right, b.left - GAP_PX);
  }
  if (right - left < LEAST_W) { left = GAP_PX; right = screenW - GAP_PX; }
  if (bottom - top < LEAST_H) { top = GAP_PX; bottom = screenH - GAP_PX; }
  const w = Math.min(width, right - left), tall = Math.min(height, bottom - top);
  const between = (v: number, a: number, b: number): number => Math.round(Math.max(a, Math.min(b, v)));
  return { left: between(cx - w / 2, left, right - w), top: between(cy - tall / 2, top, bottom - tall), width: Math.floor(w), maxHeight: Math.floor(bottom - top) };
}

/** Where a stop lies on the plan, in percent, and on which side its name stands. A line map: north is up, distances are evened out. */
export const PLAN: Readonly<Record<ShuttleStop['id'], { readonly x: number; readonly y: number; readonly side: 'below' | 'left' | 'right' }>> = {
  law_back: { x: 60, y: 14, side: 'right' },
  central_plaza: { x: 82, y: 36, side: 'left' },
  main_gate: { x: 82, y: 60, side: 'left' },
  anam_station: { x: 60, y: 82, side: 'below' },
  hana_square: { x: 20, y: 82, side: 'below' },
  hospital: { x: 20, y: 54, side: 'right' },
};

export const cardText = (from: ShuttleStop, to: ShuttleStop): string => '고대 순환 셔틀 · ' + from.name + ' → ' + to.name;

export interface ShuttleViewDeps { choose(number: number): void; close(): void }

const ARROWS: Partial<Record<string, Direction>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/** The map of the line and the transit card. Between two rides the page holds nothing of them apart from the style sheet. */
export class ShuttleView {
  readonly #headless: boolean;
  readonly #deps: ShuttleViewDeps;
  #style: HTMLStyleElement | null = null;
  #root: HTMLElement | null = null;
  #map: { el: HTMLElement; phase: Readonly<MapPhase> } | null = null;
  #card: { el: HTMLElement; bus: HTMLElement; phase: Readonly<RidePhase> } | null = null;
  #cardLeftS = 0;
  #lookS = 0;
  /** The mouse was steering the view when the map opened. */
  #hadPointer = false;
  #releasing = false;

  constructor(headless: boolean, deps: ShuttleViewDeps) {
    this.#headless = headless || typeof document === 'undefined';
    this.#deps = deps;
    if (!this.#headless) document.addEventListener('pointerlockchange', this.#pointerChange, true);
  }

  get mapOpen(): boolean { return this.#map !== null; }
  get cardOn(): boolean { return this.#card !== null && this.#cardLeftS === 0; }

  /** phase: null behind a menu, too. resume: a map that has gone gives the mouse back to the view. */
  frame(dt: number, phase: Readonly<Phase> | null, rides: number, resume = true): void {
    if (this.#headless) return;
    if (phase?.kind === 'map') { if (this.#map?.phase !== phase) this.#openMap(phase, rides); } else this.#closeMap(resume);
    if (phase?.kind === 'ride') this.#drawCard(phase); else this.#hideCard(dt);
    if (this.#map && (this.#lookS -= dt) <= 0) this.#place();
  }

  /** Arrow keys and Tab walk through the stops. Enter and Space are left to the browser. */
  keydown(e: KeyboardEvent): void {
    const el = this.#map?.el;
    if (!el) return;
    const dir = ARROWS[e.code];
    if (dir) { e.preventDefault(); moveFocus(el, dir); } else if (e.code === 'Tab') { e.preventDefault(); cycleFocus(el, e.shiftKey); }
  }

  clear(): void {
    this.#closeMap(false);
    this.#card = null;
    this.#cardLeftS = 0;
    this.#root?.remove();
    this.#root = null;
  }

  dispose(): void {
    this.clear();
    this.#style?.remove();
    this.#style = null;
    if (!this.#headless) document.removeEventListener('pointerlockchange', this.#pointerChange, true);
  }

  // ---- page

  /**
   * src/ui opens the pause menu when the mouse is let go during play. Letting go for the map is no pause, so that one event ends here.
   * A click on the view takes the mouse back, which closes the map.
   */
  readonly #pointerChange = (e: Event): void => {
    if (document.pointerLockElement === null) {
      if (this.#releasing) e.stopImmediatePropagation();
      this.#releasing = false;
    } else if (this.#map) { this.#hadPointer = false; this.#deps.close(); }
  };

  #mount(): HTMLElement {
    if (!this.#style) {
      this.#style = h<HTMLStyleElement>('style', { 'data-module': 'campus_shuttle_travel' }, CAMPUS_SHUTTLE_CSS);
      document.head.append(this.#style);
    }
    if (!this.#root) {
      this.#root = h('div.cst-root', null);
      (document.getElementById('ui') ?? document.body).append(this.#root);
    }
    this.#root.dataset.large = String(settings.now.largeText);
    return this.#root;
  }

  #openMap(phase: Readonly<MapPhase>, rides: number): void {
    this.#closeMap(false);
    const root = this.#mount(), plan = STOPS.map((q) => PLAN[q.id]);
    const line = 'M' + LOOP.map((i) => plan[i]!.x + ' ' + plan[i]!.y).join('L') + 'Z';
    const pick = (i: number) => (): void => { this.#deps.choose(i + 1); };
    const place = (i: number): string => 'left:' + plan[i]!.x + '%;top:' + plan[i]!.y + '%';
    const el = h('section.cst-map', { role: 'dialog', 'aria-label': '고대 순환 셔틀 노선도' },
      h('header.cst-head', null, h('h2', null, '고대 순환 셔틀'), h('button.cst-close', { type: 'button', onclick: () => { this.#deps.close(); } }, 'Esc 닫기')),
      h('div.cst-body', null,
        h('div.cst-plan', { 'aria-hidden': 'true' },
          h('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none' }, h('path', { d: line })),
          ...STOPS.map((q, i) => h('span.cst-tag', { style: place(i), 'data-side': plan[i]!.side }, q.short)),
          ...STOPS.map((q, i) => h('button.cst-node', { type: 'button', tabindex: -1, style: place(i), 'data-here': String(q === phase.at), onclick: pick(i) }, String(i + 1)))),
        h('ol.cst-list', null, ...STOPS.map((q, i) => h('li', null,
          h('button.cst-row', { type: 'button', disabled: q === phase.at, onclick: pick(i) },
            h('kbd', null, String(i + 1)), h('span', null, h('strong', null, q.name), h('small', null, q.place)),
            h('span', null, q === phase.at ? '현재 위치' : '약 ' + rideMinutes(phase.at, q) + '분')))))),
      h('footer.cst-foot', null, h('span', null, '1~6 키나 클릭으로 정류장 선택'), h('span', null, '탑승 ' + rides.toLocaleString('ko-KR') + '회')));
    root.append(el);
    this.#map = { el, phase };
    this.#place();
    this.#hadPointer = document.pointerLockElement !== null;
    if (this.#hadPointer) {
      this.#releasing = true;
      document.exitPointerLock();
    }
    el.querySelector<HTMLElement>('.cst-row:not(:disabled)')?.focus({ preventScroll: true });
  }

  /** resume: give the mouse back to the view. */
  #closeMap(resume: boolean): void {
    if (!this.#map) return;
    this.#map.el.remove();
    this.#map = null;
    if (!resume) return;
    const view = document.getElementById('view');
    view?.focus({ preventScroll: true });
    if (this.#hadPointer && document.pointerLockElement === null) {
      void Promise.resolve(view?.requestPointerLock()).catch(() => { /* the browser may refuse; a click on the view asks again */ });
    }
  }

  #place(): void {
    this.#lookS = LOOK_S;
    const { el } = this.#map!, boxes: Box[] = [];
    for (const e of document.querySelectorAll<HTMLElement>(NEIGHBOURS)) {
      const box = e.getBoundingClientRect(), style = getComputedStyle(e);
      if (box.width > 0 && style.visibility !== 'hidden' && style.opacity !== '0') boxes.push(box);
    }
    // Measured at its own size, without the bounds of the last look.
    el.dataset.placed = 'false';
    el.style.cssText = '';
    const { width, height } = el.getBoundingClientRect();
    let to = placeMap(width, height, innerWidth, innerHeight, boxes);
    el.dataset.placed = 'true';
    el.style.width = to.width + 'px';
    // A narrower map can be of another height.
    if (to.width < width) to = { ...placeMap(to.width, el.getBoundingClientRect().height, innerWidth, innerHeight, boxes), width: to.width };
    el.style.maxHeight = to.maxHeight + 'px';
    el.style.left = to.left + 'px';
    el.style.top = to.top + 'px';
  }

  #drawCard(phase: Readonly<RidePhase>): void {
    if (this.#card?.phase !== phase) {
      this.#card?.el.remove();
      const bus = h('i', null), el = h('div.cst-card', { role: 'status' }, h('p', null, cardText(phase.from, phase.to)), h('div.cst-track', { 'aria-hidden': 'true' }, bus), h('small', null, '약 ' + phase.minutes + '분'));
      this.#mount().append(el);
      // The page has to know the card before it can fade in.
      void el.offsetWidth;
      el.classList.add('on');
      this.#card = { el, bus, phase };
      this.#cardLeftS = 0;
    }
    this.#card.bus.style.left = 'calc((100% - 1.7em) * ' + Math.min(1, phase.t / 0.6).toFixed(3) + ')';
  }

  #hideCard(dt: number): void {
    if (!this.#card) return;
    if (this.#cardLeftS === 0) { this.#card.el.classList.remove('on'); this.#cardLeftS = 0.2; return; }
    if ((this.#cardLeftS -= dt) > 0) return;
    this.#card.el.remove();
    this.#card = null;
    this.#cardLeftS = 0;
  }
}
