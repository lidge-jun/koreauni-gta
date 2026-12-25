/** What is open when: a player without a screen who only looks at conditions, credits and flags. */
import type { ActivityDef, Content } from '../../src/gameplay/content.ts';
import type { Condition, Mission } from '../../src/gameplay/script/format.ts';

export const missionOf = (d: ActivityDef): Mission | null => (d.kind === 'script' ? (d.params.mission as Mission) : null);
/** Activities that a mission plays as one of its steps. */
export const inside = (m: Mission): string[] => m.steps.flatMap((s) => (s.play ? [s.play.activity] : []));
/** Things the player waits for or brings about, not things that can be locked. */
const FREE = ['weather', 'night', 'clock', 'held', 'surface', 'seat', 'riding', 'speed', 'warning', 'inside'];
export const needsMoment = (c: Condition | undefined): boolean => c !== undefined && Object.keys(FREE_IN(c)).length > 0;
function FREE_IN(c: Condition): Record<string, true> { const [k, v] = Object.entries(c)[0] as [string, unknown]; if (k === 'all' || k === 'any') return Object.assign({}, ...(v as Condition[]).map(FREE_IN)); if (k === 'not') return FREE_IN(v as Condition); return FREE.includes(k) ? { [k]: true } : {}; }

export class Progress {
  readonly done = new Set<string>(); readonly flags = new Set<string>(); credits = 0; money = 3000;
  private readonly c: Content;
  constructor(c: Content) { this.c = c; this.finish('opening'); }
  is(c: Condition | undefined): boolean {
    if (!c) return true; const [k, v] = Object.entries(c)[0] as [string, never];
    switch (k) {
      case 'all': return (v as Condition[]).every((x) => this.is(x)); case 'any': return (v as Condition[]).some((x) => this.is(x)); case 'not': return !this.is(v as Condition);
      case 'done': return this.done.has(v); case 'flag': return this.flags.has(v); case 'credits': return this.credits >= v; case 'money': return this.money >= v;
      default: if (FREE.includes(k)) return true; throw new Error('unknown condition ' + k);
    }
  }
  /** Everything that can be started now for the first time. Tigers and shops count once each, however many are left. */
  open(): ActivityDef[] { return [...this.c.activities, ...this.c.missions].filter((d) => !this.done.has(d.id) && this.credits >= d.unlock && this.is(missionOf(d)?.when)); }
  finish(id: string): void {
    this.done.add(id);
    // The first five minutes end with a race, a delivery, a chase and one tiger.
    if (id === 'opening') { for (const a of this.c.opening.steps) if (a.type === 'activity') this.finish(a.id); return; }
    const d = [...this.c.activities, ...this.c.missions].find((x) => x.id === id)!, m = missionOf(d);
    this.credits += d.credits; this.money += d.money;
    if (m) { for (const f of m.reward.flags ?? []) this.flags.add(f); for (const f of JSON.stringify(m.steps).matchAll(/"flag":"([^"]+)"/g)) this.flags.add(f[1]); }
  }
}
export const seeded = (seed: number): (() => number) => { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
