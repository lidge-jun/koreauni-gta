export type Child = Node | string | null | undefined | false;
type Props = Record<string, string | number | boolean | ((e: never) => void) | null | undefined>;
const isSvg = new Set(['svg', 'path', 'circle', 'rect', 'g', 'line']);
/** Makes an element. Keys that start with "on" add listeners, the rest are attributes. */
export function h<T extends Element = HTMLElement>(tag: string, props: Props | null, ...children: Child[]): T {
  const [name, ...classes] = tag.split('.'), el = isSvg.has(name) ? document.createElementNS('http://www.w3.org/2000/svg', name) : document.createElement(name);
  if (classes.length) el.setAttribute('class', classes.join(' '));
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener); else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return el as unknown as T;
}
/** Remembers the last value so that an unchanged frame never touches the page. */
export class Cell {
  readonly el: HTMLElement; #text: string | null = null; #shown: boolean | null = null; readonly #flags = new Map<string, boolean>();
  constructor(el: HTMLElement) { this.el = el; }
  text(v: string): void { if (v !== this.#text) { this.#text = v; this.el.textContent = v; } }
  /** Sets a class only when it changes: writing the same class again would still make the page work out its style. */
  flag(name: string, v: boolean): void { if (this.#flags.get(name) === v) return; this.#flags.set(name, v); this.el.classList.toggle(name, v); }
  show(v: boolean): boolean { if (v === this.#shown) return false; this.#shown = v; this.el.classList.toggle('on', v); return true; }
}
export const icon = (paths: string): SVGElement => { const s = h<SVGElement>('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }); s.append(h<SVGElement>('path', { d: paths })); return s; };
