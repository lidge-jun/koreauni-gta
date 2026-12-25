import { SAFE_LANDING } from '../combat.ts';
import type { Kit } from '../kit.ts';

export type Trick = '니어미스' | '드리프트' | '점프' | '윌리' | '콤보';
/** A trick within this time after the last one continues the chain, seconds. */
export const CHAIN_S = 5, MOST = 5, TOP_PAY = 1500, DAY_LIMIT = 40000;
const AIR = { foot: 1, ride: 0.7 }, DRIFT_S = 0.8, WHEELIE_S = 1, GRACE_S = 0.25;
/** Won for the n-th trick of a chain. */
export const trickPay = (base: number, chain: number): number => Math.round(Math.min(TOP_PAY, base * Math.min(MOST, chain)) / 100) * 100;

/** Sees near misses, air, drifts, wheelies and flying street furniture, and pays for them in free play. The titles are read by src/ui. */
export class Stunts {
  chain = 0; private chainS = 0; private airS = 0; private driftS = 0; private driftGap = 0; private wheelieS = 0; private smashed = 0; /** Activities have prizes of their own: there a trick only gets its card. */ private paid = true;
  private readonly kit: Kit; private readonly money: (n: number) => string;
  constructor(kit: Kit, money: (n: number) => string) { this.kit = kit; this.money = money; }
  reset(): void { this.chain = 0; this.chainS = this.airS = this.driftS = this.driftGap = this.wheelieS = 0; this.smashed = 0; }
  /** 0..1 of the time left to continue the chain, null without one. */
  get gauge(): number | null { return this.chain > 1 ? this.chainS / CHAIN_S : null; }

  /** Phase 'resolve', after the near misses of this tick are known. */
  resolve(dt: number, on: boolean, paid: boolean): void {
    if (!on) { this.reset(); return; }
    if (paid !== this.paid) { this.reset(); this.paid = paid; }
    const { kit } = this, { body, feel, s } = kit, me = body.me(), v = me.vehicle === null ? null : s.physics.vehicle(me.vehicle), c = body.character(), speed = body.speed();
    if ((this.chainS -= dt) <= 0) this.chain = 0;
    if (speed > 5) for (const m of feel.misses) this.score('니어미스', 200, `${m.gap.toFixed(1)}m 차이`);
    const up = v ? v.wheels.every((w) => !w.contact) : c ? !c.grounded : false;
    if (up) this.airS += dt; else { if (this.airS >= (v || body.mount ? AIR.ride : AIR.foot) && me.downedS === 0 && (v || body.mount || (c !== null && c.landingSpeed <= SAFE_LANDING))) this.score('점프', 300 + 500 * (this.airS - 0.7), `공중 체공 ${this.airS.toFixed(1)}초`); this.airS = 0; }
    const sliding = v !== null && !up && v.feel.slide > 0.45 && speed > 6;
    if (sliding) { this.driftS += dt; this.driftGap = 0; } else if (this.driftS > 0 && (this.driftGap += dt) > GRACE_S) { if (this.driftS >= DRIFT_S) this.score('드리프트', 200 * this.driftS, `${this.driftS.toFixed(1)}초`); this.driftS = 0; }
    if (v && !up && v.feel.wheelie > 0.2 && speed > 2) this.wheelieS += dt; else { if (this.wheelieS >= WHEELIE_S) this.score('윌리', 150 * this.wheelieS, `${this.wheelieS.toFixed(1)}초`); this.wheelieS = 0; }
    if (this.smashed > 0) { this.score('콤보', 100 * this.smashed, `물건 ${this.smashed}개 날림`); this.smashed = 0; }
  }
  /** Street furniture hit by the own vehicle, collected over the tick. */
  smash(): void { this.smashed++; }
  /** A real crash ends the chain. */
  crash(): void { this.chain = 0; this.chainS = 0; this.driftS = 0; }
  private score(kind: Trick, base: number, what: string): void {
    const { kit } = this, p = kit.g.progress, today = (p.day ?? 0) + 1;
    if (!this.paid) { this.chain++; this.chainS = CHAIN_S; kit.voice.toast(this.chain > 1 ? `${kind} ×${this.chain}` : kind, what, 'good', 2); return; }
    if (p.stuntDay !== today) { p.stuntDay = today; p.stuntPaid = 0; }
    this.chain++; this.chainS = CHAIN_S; p.stuntBest = Math.max(p.stuntBest ?? 0, this.chain);
    const pay = Math.min(trickPay(base, this.chain), DAY_LIMIT - p.stuntPaid); p.stuntPaid += pay;
    if (pay > 0) kit.pay(pay, 'stunt');
    kit.voice.toast(this.chain > 1 ? `${kind} ×${this.chain}` : kind, `${what} · ${pay > 0 ? `+${this.money(pay)}` : '오늘 상금은 다 받았습니다'}`, 'good', 2.5);
  }
}
