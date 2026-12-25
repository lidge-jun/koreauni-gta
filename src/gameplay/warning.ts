/** Academic warnings: points, levels 1 to 5, and the ways out. Pure rules, no services. */
export const THRESHOLDS = [10, 30, 60, 100, 150] as const;
export interface LevelRule { name: string; line: string; /** metres */ searchRadius: number; /** seconds out of sight */ hideS: number }
export const LEVELS: readonly LevelRule[] = [
  { name: '주의', line: '조교가 이름을 물어봅니다. 뛰세요.', searchRadius: 40, hideS: 8 },
  { name: '면담', line: '학사팀이 킥보드를 빌렸습니다. 법인카드로요.', searchRadius: 65, hideS: 14 },
  { name: '경고', line: '순찰 카트 출동. 드론이 학번을 읽고 있습니다.', searchRadius: 100, hideS: 22 },
  { name: '제적 예고', line: '셔틀이 길을 막습니다. 이번엔 정시에 왔네요.', searchRadius: 150, hideS: 32 },
  { name: '졸업 불가', line: '졸업이 당신을 피하고 있습니다.', searchRadius: 220, hideS: 45 },
];
export const levelOf = (points: number): number => { let l = 0; while (l < THRESHOLDS.length && points >= THRESHOLDS[l]) l++; return l; };
export type Pursuit = 'none' | 'suspicious' | 'chasing' | 'searching';
/** The same kind of offence counts once in this many seconds. */
export const REPEAT_S = 10;
export const DISGUISE = 0.4;

export interface HideInput {
  pursuit: Pursuit; /** 0..1 from the simulation while it searches */ simEscape: number;
  /** metres from the place where the player was last seen */ distance: number;
  /** True in the hospital quiet zone, where hiding does not count. */ frozen: boolean;
}
export class Warning {
  points = 0;
  /** 0..1 progress of losing the pursuers. */ escape = 0;
  disguised = false;
  private hidden = 0;
  private readonly last = new Map<string, number>();

  get level(): number { return levelOf(this.points); }
  /** Returns the points that were really added. */
  add(kind: string, points: number, nowS: number): number {
    const before = this.last.get(kind);
    if (points <= 0 || (before !== undefined && nowS - before < REPEAT_S)) return 0;
    this.last.set(kind, nowS);
    this.points += points; this.hidden = 0; this.escape = 0;
    return points;
  }
  hideS(): number { return this.level === 0 ? 0 : LEVELS[this.level - 1].hideS * (this.disguised ? 1 - DISGUISE : 1); }
  /**
   * Returns true on the tick the warning is cleared. While pursuers search, the simulation reports the progress.
   * While nobody is after the player, time counts only outside the search circle around the last sighting.
   */
  tick(dt: number, i: HideInput): boolean {
    const level = this.level;
    if (level === 0) { this.escape = 0; return false; }
    if (i.pursuit === 'chasing' || i.pursuit === 'suspicious') this.hidden = 0;
    else if (!i.frozen) {
      if (i.pursuit === 'searching') this.hidden = Math.max(this.hidden, i.simEscape * this.hideS());
      else this.hidden = i.distance >= LEVELS[level - 1].searchRadius ? this.hidden + dt : Math.max(0, this.hidden - dt * 0.5);
    }
    this.escape = Math.min(1, this.hidden / this.hideS());
    if (this.escape < 1 - 1e-9 || i.frozen) return false;
    this.clear();
    return true;
  }
  /** Someone saw the player again: hiding starts from nothing. */
  seenAgain(): void { this.hidden = 0; this.escape = 0; }
  /** One level down, to the start of the level below. */
  drop(): void { const l = this.level; this.points = l <= 1 ? 0 : THRESHOLDS[l - 2]; this.hidden = 0; this.escape = 0; if (this.points === 0) this.disguised = false; }
  clear(): void { this.points = 0; this.hidden = 0; this.escape = 0; this.disguised = false; }
  reset(points: number): void { this.clear(); this.last.clear(); this.points = Math.max(0, points); }
}
