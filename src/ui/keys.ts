import type { Action, InputPort } from '../contracts/input.ts';
import { Cell, h } from './dom.ts';
import type { RideKind } from './ride.ts';

/** code: KeyboardEvent.code that src/input/keyboard.ts maps to the action. The radio key belongs to the interface and has no action. */
export interface KeyTip { cap: string; code: string; action: Action | null; text: string }
const k = (cap: string, code: string, action: Action | null, text: string): KeyTip => ({ cap, code, action, text });
const SCREENS = [k('M', 'KeyM', 'map', '지도'), k('P', 'KeyP', 'phone', '폰')];
/** Shown in the corner while playing. tests/ui checks every key against the real key map. */
export const TIPS: Readonly<Record<RideKind, readonly KeyTip[]>> = {
  foot: [k('E', 'KeyE', 'interact', '타기, 상호작용'), k('F', 'KeyF', 'shove', '밀치기'), k('Q', 'KeyQ', 'megaphone', '확성기'), k('Space', 'Space', 'jump', '점프'), k('Shift', 'ShiftLeft', 'sprint', '달리기'), k('C', 'KeyC', 'crouch', '앉기'), ...SCREENS],
  car: [k('E', 'KeyE', 'interact', '내리기'), k('H', 'KeyH', 'horn', '경적'), k('Space', 'Space', 'handbrake', '핸드브레이크'), k('R', 'KeyR', null, '라디오'), ...SCREENS],
  scooter: [k('E', 'KeyE', 'interact', '내리기'), k('H', 'KeyH', 'horn', '경적'), k('Space', 'Space', 'handbrake', '핸드브레이크'), k('Shift', 'ShiftLeft', 'jump', '폴짝'), k('R', 'KeyR', null, '라디오'), ...SCREENS],
  tiger: [k('E', 'KeyE', 'interact', '내리기'), k('R', 'KeyR', 'roar', '포효'), k('Shift', 'ShiftLeft', 'sprint', '질주'), k('Space', 'Space', 'jump', '도약'), ...SCREENS],
  skate: [k('E', 'KeyE', 'interact', '상호작용'), k('F', 'KeyF', 'shove', '밀치기'), k('Q', 'KeyQ', 'megaphone', '확성기'), k('Shift', 'ShiftLeft', 'sprint', '질주'), k('Space', 'Space', 'jump', '점프'), k('C', 'KeyC', 'crouch', '앉기'), ...SCREENS],
  chair: [k('E', 'KeyE', 'interact', '내리기'), k('Shift', 'ShiftLeft', 'sprint', '밀고 가속'), k('Space', 'Space', 'jump', '점프'), ...SCREENS],
};

/** Keys that work right now. Every set is built once, so changing the ride only swaps which one is visible. */
export class KeyStrip {
  readonly root = h('div.strip', { 'aria-label': '지금 쓸 수 있는 키' }); readonly #sets = new Map<RideKind, { box: Cell; tips: { action: Action | null; el: HTMLElement; down: boolean }[]; news: Cell }>(); #now: RideKind | null = null; #count = -1;
  constructor() {
    for (const kind of Object.keys(TIPS) as RideKind[]) {
      const news = new Cell(h('b.count', null)), tips = TIPS[kind].map((t) => ({ action: t.action, down: false, el: h('span.tip', null, h('kbd', null, t.cap), h('span', null, t.text), t.action === 'phone' ? news.el : null) }));
      const box = new Cell(h('div.tips', null, ...tips.map((t) => t.el))); this.#sets.set(kind, { box, tips, news }); this.root.append(box.el);
    }
  }
  /** unread: news waiting on the phone. */
  update(kind: RideKind, input: InputPort, unread: number): void {
    if (kind !== this.#now) { this.#now = kind; for (const [k, v] of this.#sets) v.box.show(k === kind); }
    const set = this.#sets.get(kind)!; for (const t of set.tips) { if (!t.action) continue; const down = input.value(t.action) > 0.5; if (down !== t.down) { t.down = down; t.el.classList.toggle('down', down); } }
    const n = Math.min(99, unread); if (n !== this.#count) { this.#count = n; for (const v of this.#sets.values()) { if (n > 0) v.news.text(String(n)); v.news.show(n > 0); } }
  }
}
