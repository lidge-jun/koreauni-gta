import { gapTo } from '../kit.ts';
import type { Kit } from '../kit.ts';

const NEAR = 9, AGAIN = 40, FINE_OVER = 20, FINE_POINTS = 3;
/** Won for a new record: more for every km/h above the old one. */
export const recordPay = (kmh: number, old: number): number => Math.min(3000, 500 + Math.max(0, Math.round(kmh - old)) * 50);
/** Speed cameras. Each one remembers the fastest pass, and the academic office reads the pictures too. */
export class Traps {
  private readonly kit: Kit; private readonly money: (n: number) => string; private readonly passed = new Set<string>();
  constructor(kit: Kit, money: (n: number) => string) { this.kit = kit; this.money = money; }
  reset(): void { this.passed.clear(); }
  tick(free: boolean): void {
    const { kit } = this, { body, g } = kit, p = body.me().position;
    for (const t of kit.content.map.speedTraps) {
      const d = gapTo(p, t.at); if (d > AGAIN) { this.passed.delete(t.id); continue; }
      if (d > NEAR || this.passed.has(t.id) || (!body.driving && !body.mount)) continue;
      this.passed.add(t.id); const kmh = Math.round(body.speed() * 3.6);
      if (!free || kmh <= t.limitKmh) continue;
      const key = `trap.${t.id}`, old = g.progress[key] ?? 0, best = kmh > old, pay = best ? recordPay(kmh, old || t.limitKmh) : 0;
      if (best) { g.progress[key] = kmh; kit.pay(pay, 'speed-camera'); }
      kit.voice.toast('과속 단속', `${t.label} 시속 ${kmh}km · ${best ? `신기록 +${this.money(pay)}` : `기록 ${old}km`}`, best ? 'good' : 'bad', 4);
      kit.crime('traffic', kmh > t.limitKmh + FINE_OVER ? FINE_POINTS * 2 : FINE_POINTS);
    }
  }
}
