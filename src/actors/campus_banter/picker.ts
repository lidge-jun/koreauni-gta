/**
 * Who chooses among all five sets. fits() and LinePicker of lines.ts know the places of the first four and stay as they are for their callers.
 * LinePickerV5 chooses by the same rules and knows the places of the fifth set as well: with the lines of the first four it makes the same choices
 * from the same random numbers. tests/actors/campus_banter.test.ts compares both.
 */
import { fits } from './lines.ts';
import { LINES_ALL_V5 } from './lines_v5.ts';
import type { BanterLine, BanterMoment } from './types.ts';

/** fits() for the lines of all five sets. */
export function fitsV5(line: BanterLine, now: BanterMoment): boolean {
  if (line.spotV5) {
    const site = now.spotsV5?.[line.spotV5.mark] ?? null;
    if (site === null || (line.spotV5.sites && !line.spotV5.sites.includes(site))) return false;
  }
  return fits(line, now);
}

/** The shares of lines.ts: a player whom people know, a place close by, the rain, the night, and the quarter at other times. */
const KNOWN_SHARE = 0.1;
const NEAR_SHARE = 0.6;
const RAIN_SHARE = 0.5;
const NIGHT_SHARE = 0.4;
const PLACE_SHARE = 0.85;
/** The last lines are not repeated while others fit. */
const REMEMBER = 24;
const isAboutPlayer = (l: BanterLine): boolean => l.deed !== undefined || l.fame !== undefined;
const isBesidePlace = (l: BanterLine): boolean => l.near !== undefined || l.spot !== undefined || l.spotV4 !== undefined || l.spotV5 !== undefined;

export class LinePickerV5 {
  private readonly rng: () => number;
  private readonly lines: readonly BanterLine[];
  private readonly recent: string[] = [];

  constructor(rng: () => number, lines: readonly BanterLine[] = LINES_ALL_V5) {
    this.rng = rng;
    this.lines = lines;
  }

  pick(now: BanterMoment): BanterLine | null {
    const fitting = this.lines.filter((l) => fitsV5(l, now));
    if (fitting.length === 0) return null;
    let pool = fitting.filter((l) => !this.recent.includes(l.id));
    if (pool.length === 0) {
      // Everything was said lately, so the oldest one comes round again.
      return fitting.reduce((a, b) => (this.recent.indexOf(b.id) < this.recent.indexOf(a.id) ? b : a));
    }
    const prefer = (share: number, wanted: (l: BanterLine) => boolean): boolean => {
      const some = pool.filter(wanted);
      if (some.length === 0 || this.rng() >= share) return false;
      pool = some;
      return true;
    };
    if (prefer(KNOWN_SHARE, isAboutPlayer)) return this.any(pool);
    const others = pool.filter((l) => !isAboutPlayer(l));
    if (others.length > 0) pool = others;
    if (!prefer(NEAR_SHARE, isBesidePlace) && !prefer(RAIN_SHARE, (l) => l.sky === 'rain') && !prefer(NIGHT_SHARE, (l) => l.light === 'night')) {
      prefer(PLACE_SHARE, (l) => l.at !== undefined);
    }
    return this.any(pool);
  }

  private any(pool: readonly BanterLine[]): BanterLine {
    return pool[Math.min(pool.length - 1, Math.floor(this.rng() * pool.length))]!;
  }

  /** Call it once the line is really on the screen. */
  remember(line: BanterLine): void {
    const known = this.recent.indexOf(line.id);
    if (known >= 0) this.recent.splice(known, 1);
    this.recent.push(line.id);
    if (this.recent.length > REMEMBER) this.recent.shift();
  }

  reset(): void {
    this.recent.length = 0;
  }
}
