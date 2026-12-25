import type { Eat } from '../content.ts';
import { gapTo, pick } from '../kit.ts';
import type { Interactable, Kit, Marker } from '../kit.ts';

export const COFFEE_S = 90, COFFEE_SPEED = 9, STRONG_S = 60;
const REST_S = 2, SHOWN = 45, TITLES = 8, SET_PRIZE = 20000;
/** One capsule: chance, then what is inside. On average it gives back less than it costs. */
export type Prize = 'candy' | 'coin' | 'jacket' | 'title' | 'purse' | 'jackpot';
export const PRIZES: readonly { prize: Prize; share: number; won: number }[] = [
  { prize: 'candy', share: 0.4, won: 0 }, { prize: 'coin', share: 0.2, won: 500 }, { prize: 'jacket', share: 0.16, won: 0 },
  { prize: 'title', share: 0.18, won: 0 }, { prize: 'purse', share: 0.05, won: 3000 }, { prize: 'jackpot', share: 0.01, won: 10000 },
];
export function draw(x: number): { prize: Prize; won: number } { for (const p of PRIZES) if ((x -= p.share) < 0) return p; return PRIZES[0]; }

/** Shops on the street: coffee to run on, a meal to stand on, and capsules that nobody needs. */
export class Eats {
  coffeeS = 0; private restS = 0;
  private readonly kit: Kit; private readonly money: (n: number) => string;
  constructor(kit: Kit, money: (n: number) => string) { this.kit = kit; this.money = money; }
  reset(): void { this.coffeeS = 0; this.restS = 0; }
  tick(dt: number, free: boolean): void {
    this.restS = Math.max(0, this.restS - dt);
    // Coffee waits while an activity runs: medals are won with the own legs.
    if (free) this.coffeeS = Math.max(0, this.coffeeS - dt);
    this.kit.body.cruise = free && this.coffeeS > 0 ? COFFEE_SPEED : 0;
  }
  offers(): { markers: Marker[]; actions: Interactable[] } {
    const { kit } = this, p = kit.body.me().position, markers: Marker[] = [], actions: Interactable[] = [];
    for (const e of kit.content.map.eats) {
      const d = gapTo(p, e.at); if (d > SHOWN) continue;
      markers.push({ id: `eat:${e.id}`, kind: 'shop', at: e.at, label: e.label });
      actions.push({ id: `eat:${e.id}`, at: e.at, radius: 2, text: () => (this.restS > 0 ? null : `${e.item} ${this.money(e.price)}`), act: () => { this.buy(e); } });
    }
    return { markers, actions };
  }
  private line(key: string): string { return pick(this.kit.content.map.lines[key], this.kit.rng); }
  private buy(e: Eat): void {
    const { kit } = this, { body, voice } = kit;
    if (kit.g.money < e.price) { voice.quip(null, this.line('poor'), 2); return; }
    this.restS = REST_S; kit.pay(-e.price, 'eat');
    if (e.kind === 'cafe') { this.coffeeS = COFFEE_S; voice.toast(e.item, `${COFFEE_S}초 동안 지치지 않고 25% 빨리 달립니다`, 'good', 5); voice.quip('나', this.line('eat.cafe'), 4); }
    else if (e.kind === 'meal') {
      kit.s.entities.mutate(kit.s.entities.playerId, 'script', (m) => { m.health = m.maxHealth; }); body.strongS = STRONG_S; body.guard = true;
      voice.toast(e.item, `체력 회복, ${STRONG_S}초 동안 밀치기 강화, 넘어짐 한 번 방어`, 'good', 5); voice.quip('나', this.line('eat.meal'), 4);
    } else this.capsule(e.item);
  }
  private capsule(item: string): void {
    const { kit } = this, { voice, g } = kit, { prize, won } = draw(kit.rng()), tell = (body: string, good = true): void => { voice.toast(item, body, good ? 'good' : 'info', 5); };
    if (prize === 'candy') { kit.s.entities.mutate(kit.s.entities.playerId, 'script', (m) => { m.health = Math.min(m.maxHealth, m.health + 5); }); tell(this.line('gacha.candy'), false); }
    else if (prize === 'jacket') { kit.s.entities.mutate(kit.s.entities.playerId, 'script', (m) => { const second = m.tags.has('outfit:1'); m.tags.delete('outfit:1'); m.tags.delete('outfit:2'); m.tags.add(second ? 'outfit:2' : 'outfit:1'); }); tell(this.line('gacha.jacket')); }
    else if (prize === 'title') {
      const names = kit.content.map.lines['gacha.titles'], n = Math.floor(kit.rng() * TITLES), key = `gacha.${n}`, fresh = !kit.has(key); g.progress[key] = 1;
      const have = names.filter((_x, i) => kit.has(`gacha.${i}`)).length; tell(`칭호 "${names[n]}" ${fresh ? `획득 (${have}/${TITLES})` : '중복. 두 배로 자랑스럽습니다'}`);
      if (fresh && have === TITLES) { kit.pay(SET_PRIZE, 'gacha'); voice.toast('칭호 수집 완료', `상금 ${this.money(SET_PRIZE)}`, 'good', 7); }
    } else { kit.pay(won, 'gacha'); tell(`${this.line(`gacha.${prize}`)} +${this.money(won)}`); }
    kit.save();
  }
}
