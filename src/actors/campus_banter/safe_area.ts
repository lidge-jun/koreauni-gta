import type { Box } from './types.ts';

/** Pixels between a bubble and the rim of the screen or a part of the interface. */
export const MARGIN_PX = 12;
/** A bubble that comes closer than this to its margin fades, so that it is gone before it touches anything. */
export const EDGE_FADE_PX = 24;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export interface HudLayout {
  readonly largeText?: boolean;
  /** Paper slips stack up over the keys at the bottom right. */ readonly slips?: boolean;
}

/**
 * Places of the interface, with room for what appears there from time to time. The sizes are those of src/ui/ui.css, where everything is
 * measured in em of a font that grows with the window, and of src/ui/phone_apps/styles.ts.
 */
export function hudZones(width: number, height: number, layout: HudLayout = {}): Box[] {
  const em = layout.largeText ? clamp(11 + width * 0.0052, 16, 30) : clamp(9 + width * 0.0047, 14, 26);
  const gap = 1.5 * em;
  const zone = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
  const middle = width / 2;
  const caption = Math.max(20 * em, Math.min(40 * em, width - 48.4 * em)) / 2;
  return [
    // Task and hint, with the short messages under them.
    zone(0, 0, gap + 23 * em, gap + 11 * em),
    // Clock, money and credits, with the warnings and cards that open under them.
    zone(width - 25 * em, 0, width, gap + 12 * em),
    // Radio card and messages from the phone.
    zone(middle - 18 * em, 0, middle + 18 * em, Math.max(170, 9 * em)),
    // Map, with the names of the street and the song over it.
    zone(0, height - gap - 18 * em, gap + 15 * em, height),
    // Prompt, answers and subtitles.
    zone(middle - caption, height - gap - 11 * em, middle + caption, height),
    // Keys, and the slips over them.
    zone(width - gap - 19 * em, height - gap - (layout.slips ? 35 : 10) * em, width, height),
    // Buttons of the phone apps.
    zone(width - 11 * em, height * 0.28 - 6 * em, width, height * 0.28 + 6 * em),
  ];
}

/** Pixels to the nearest place that must stay free, already without the margin. Negative when the box reaches into it. */
export function clearance(box: Box, width: number, height: number, zones: readonly Box[]): number {
  let least = Math.min(box.left, box.top, width - box.right, height - box.bottom);
  for (const z of zones) least = Math.min(least, Math.max(z.left - box.right, box.left - z.right, z.top - box.bottom, box.top - z.bottom));
  return Number.isFinite(least) ? least - MARGIN_PX : -Infinity;
}

export const overlaps = (a: Box, b: Box, room = 0): boolean =>
  a.left < b.right + room && b.left < a.right + room && a.top < b.bottom + room && b.top < a.bottom + room;
