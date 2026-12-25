import type { Box } from './types.ts';

/**
 * Every selector starts at .cb-root with no weight of its own, so nothing leaks out and nothing outside is overruled.
 * campus_boards has a cb-root and cb-line of its own, whose lines lie deeper inside its card. The > keeps them out.
 */
export const CAMPUS_BANTER_CSS = `
:where(.cb-root) { position: absolute; inset: 0; pointer-events: none; overflow: hidden; font-family: "Plex KR", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; }
:where(.cb-root)[hidden] { display: none; }
:where(.cb-root) > .cb-line { position: absolute; left: 0; top: 0; box-sizing: border-box; padding: 0.42em 0 0.5em; background: #f6f1e7; color: #1a1715; border: 1px solid #1a1715; font-size: 1em; font-weight: 500; line-height: 1.4; letter-spacing: -0.01em; text-align: center; white-space: nowrap; pointer-events: none; will-change: transform, opacity; }
:where(.cb-root) > .cb-line::after { content: ""; position: absolute; left: 50%; top: 100%; width: 2px; height: 0.6em; margin-left: -1px; background: #8b0029; }
`;

const STEM_EM = 0.6;
/** Line height, padding and border of the CSS above. */
const HEIGHT_EM = 1.4 + 0.42 + 0.5;
const SIDE_EM = 0.8;

export const fontPx = (width: number): number => Math.min(20, Math.max(14, 9 + width * 0.0035));

/** Hangul fills the square of its letter; other signs are narrower. A little too wide is fine because the text is centred. */
export function sizeOf(text: string, font: number): { width: number; height: number } {
  let em = 0;
  for (const c of text) em += c >= '\u1100' ? 0.95 : c === ' ' ? 0.28 : 0.6;
  return { width: Math.ceil((em + 2 * SIDE_EM) * font), height: Math.ceil(HEIGHT_EM * font) + 2 };
}

/** Box of a bubble whose stem ends at the given point of the screen. The stem belongs to it. */
export function boxAt(x: number, y: number, size: Readonly<{ width: number; height: number }>, font: number): Box {
  return { left: x - size.width / 2, right: x + size.width / 2, top: y - size.height - STEM_EM * font, bottom: y };
}

/** One line on the page. It writes only what has changed. */
export class LineNode {
  readonly el: HTMLElement;
  private transform = '';
  private opacity = '';

  constructor(text: string, width: number) {
    this.el = document.createElement('div');
    this.el.className = 'cb-line';
    this.el.textContent = text;
    this.el.style.width = `${width}px`;
  }

  place(box: Box, opacity: number): void {
    const transform = `translate(${Math.round(box.left)}px,${Math.round(box.top)}px)`;
    const shade = opacity.toFixed(2);
    if (transform !== this.transform) this.el.style.transform = this.transform = transform;
    if (shade !== this.opacity) this.el.style.opacity = this.opacity = shade;
  }
}

/** The layer below the interface. It comes into being with the first bubble. */
export class BanterLayer {
  private root: HTMLElement | null = null;
  private style: HTMLElement | null = null;
  private font = 0;

  add(text: string, width: number, font: number): LineNode {
    const root = this.open();
    if (font !== this.font) {
      this.font = font;
      root.style.fontSize = `${font}px`;
    }
    const node = new LineNode(text, width);
    root.append(node.el);
    root.hidden = false;
    return node;
  }

  rest(): void {
    if (this.root && !this.root.hidden) this.root.hidden = true;
  }

  dispose(): void {
    this.root?.remove();
    this.style?.remove();
    this.root = this.style = null;
    this.font = 0;
  }

  private open(): HTMLElement {
    if (this.root) return this.root;
    this.style = document.createElement('style');
    this.style.textContent = CAMPUS_BANTER_CSS;
    document.head.append(this.style);
    this.root = document.createElement('div');
    this.root.className = 'cb-root';
    this.root.setAttribute('aria-hidden', 'true');
    // First in line, so that the interface is drawn over it.
    (document.getElementById('ui') ?? document.body).prepend(this.root);
    return this.root;
  }
}
