/** A line in one row: its id, its words, and what it asks for, in any order. */

import type { ChannelId } from './channels.ts';
import { ZONES, type DayPart, type Sky, type ZoneId } from './context.ts';
import type { FeatId } from './feats.ts';
import type { DjLine } from './lines.ts';
import { SPOTS, type SpotId } from './spots.ts';

/** A number is a station, a pair of numbers are DjLine.hours. */
type Ask = ChannelId | readonly [from: number, to: number] | 'flash' | DayPart | 'late' | Sky | 'dry' | ZoneId | SpotId | FeatId;
export type Row = readonly [id: string, text: string, ...asks: Ask[]];

const has = (list: readonly { readonly id: string }[], id: string): boolean => list.some((q) => q.id === id);

const ONES = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'], TENS = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
/** A number before a counter: 한 곳, 열두 개, 스무 곳, 서른 문항. */
export const numeral = (n: number): string => (n === 20 ? '스무' : n > 0 && n < 100 ? TENS[Math.floor(n / 10)]! + ONES[n % 10]! : String(n));

export const linesOf = (rows: readonly Row[]): DjLine[] => rows.map(([id, text, ...asks]) => {
  const line: Record<string, unknown> = { id, text, kind: 'dj' };
  const parts: string[] = [];
  for (const a of asks) {
    if (typeof a === 'number') line.channel = a;
    else if (typeof a !== 'string') line.hours = a;
    else if (a === 'flash') line.kind = a;
    else if (a === 'dry') line.sky = ['clear', 'cloudy'];
    else if (/^(clear|cloudy|rain)$/.test(a)) line.sky = [a];
    else if (/^(morning|lunch|afternoon|evening|night|late)$/.test(a)) {
      parts.push(...(a === 'late' ? ['evening', 'night'] : [a]));
      line.parts = parts;
    } else line[has(ZONES, a) ? 'zone' : has(SPOTS, a) ? 'spot' : 'feat'] = a;
  }
  return line as unknown as DjLine;
});
