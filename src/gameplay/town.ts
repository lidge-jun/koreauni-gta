import { shopIncome } from './economy.ts';
import type { Goods } from './content.ts';
import { gapTo, pick } from './kit.ts';
import type { Interactable, Kit, Marker } from './kit.ts';
import type { Missions } from './mission.ts';

const KIOSK_S = 4, KIOSK_AGAIN_S = 90, KIOSK_MAX_LEVEL = 3, LUCK_DAYS = 1, HOME = 'home.rooftop', CAR = 'own.hatchback';
const won = (n: number): string => `${n.toLocaleString('ko-KR')}원`;
/** Everything on the map that is always there: appeal kiosks, wardrobes, shops, the squirrel statue, tiger tracks and purchases. */
export class Town {
  private readonly kit: Kit;
  private readonly missions: Missions;
  private filing: { at: readonly [number, number]; left: number } | null = null;
  private kioskReadyS = 0;
  private hinted: string | null = null;
  constructor(kit: Kit, missions: Missions) { this.kit = kit; this.missions = missions; }
  reset(): void { this.filing = null; this.kioskReadyS = 0; this.hinted = null; }

  /** Kiosks and wardrobes stay usable while an activity runs, because warnings do not wait. */
  escapes(): { markers: Marker[]; actions: Interactable[] } {
    const { kit } = this, { warning, content: { map } } = kit, markers: Marker[] = [], actions: Interactable[] = [];
    if (warning.level === 0) return { markers, actions };
    const pursuit = kit.s.sim.pursuit.state;
    for (const k of map.kiosks) {
      if (warning.level <= KIOSK_MAX_LEVEL) markers.push({ id: `kiosk:${k.id}`, kind: 'kiosk', at: k.at, label: '무인 접수기' });
      actions.push({
        id: `kiosk:${k.id}`, at: k.at, radius: 2,
        text: () => warning.level > KIOSK_MAX_LEVEL ? '접수기: 4단계부터는 총장님 결재가 필요합니다' : kit.timeS < this.kioskReadyS ? `접수기 점검 중 ${Math.ceil(this.kioskReadyS - kit.timeS)}초` : this.filing ? null : '소명서 제출 (4초)',
        act: () => { if (warning.level <= KIOSK_MAX_LEVEL && kit.timeS >= this.kioskReadyS && !this.filing) { this.filing = { at: k.at, left: KIOSK_S }; kit.voice.quip(null, pick(map.lines['kiosk.start'], kit.rng)); } },
      });
    }
    for (const w of map.wardrobes) {
      markers.push({ id: `wardrobe:${w.id}`, kind: 'shop', at: w.at, label: w.label });
      actions.push({
        id: `wardrobe:${w.id}`, at: w.at, radius: 2,
        text: () => warning.disguised ? null : pursuit === 'chasing' ? '보는 눈이 있어서 갈아입을 수 없습니다' : `과잠 바꿔 입기 ${won(map.wardrobePrice)}`,
        act: () => {
          if (warning.disguised || pursuit === 'chasing') return;
          if (kit.g.money < map.wardrobePrice) { kit.voice.quip(null, pick(map.lines.poor, kit.rng), 2); return; }
          kit.pay(-map.wardrobePrice, 'wardrobe'); warning.disguised = true; kit.s.sim.disguise(0.4);
          kit.s.entities.mutate(kit.s.entities.playerId, 'script', (e) => { const second = e.tags.has('outfit:1'); e.tags.delete('outfit:1'); e.tags.delete('outfit:2'); e.tags.add(second ? 'outfit:2' : 'outfit:1'); });
          kit.voice.quip(null, pick(map.lines.disguise, kit.rng), 2);
        },
      });
    }
    return { markers, actions };
  }
  /** Progress of the paper at the kiosk, 0..1. */
  get filingShare(): number | null { return this.filing ? 1 - this.filing.left / KIOSK_S : null; }

  offers(): { markers: Marker[]; actions: Interactable[] } {
    const { kit, missions } = this, { g, content: { map } } = kit, p = kit.body.me().position, markers: Marker[] = [], actions: Interactable[] = [];
    const shop = missions.def('shop');
    if (missions.closed(shop) === null) for (const q of map.shops) {
      if (kit.has(`shop.${q.id}`)) continue;
      if (gapTo(p, q.at) < 260) markers.push({ id: `shop:${q.id}`, kind: 'shop', at: q.at, label: q.label });
      actions.push({ id: `shop:${q.id}`, at: q.at, radius: 2, text: () => `${q.label}: ${q.request}`, act: () => { missions.begin({ ...shop, title: q.label, at: q.at }); } });
    }
    const tiger = missions.def('tiger');
    if (missions.closed(tiger) === null) for (const t of map.tigers) {
      if (g.collectibles.has(`tiger:${t.id}`)) continue;
      const d = gapTo(p, t.at);
      if (d > 110) continue;
      markers.push({ id: `tiger:${t.id}`, kind: 'tiger', at: t.at, label: '커다란 발자국' });
      if (d < 45 && this.hinted !== t.id) { this.hinted = t.id; kit.voice.quip(null, t.hint, 60); }
      actions.push({ id: `tiger:${t.id}`, at: t.at, radius: 5, text: () => '발자국 따라가기', act: () => { missions.begin({ ...tiger, title: t.label, at: t.at }); } });
    }
    for (const o of map.goods) actions.push({
      id: `goods:${o.id}`, at: o.at, radius: 2, text: () => !kit.has(o.key) ? `${o.label} ${won(o.price)}` : o.key === HOME ? '옥탑방 들어가기' : null, act: () => { if (kit.has(o.key) && o.key === HOME) this.rooftop(); else this.buy(o); },
    });
    const { statue } = map;
    actions.push({ id: 'statue', at: statue.at, radius: 2, text: () => this.gift().text, act: () => { this.gift().act(); } });
    markers.push({ id: 'statue', kind: 'activity', at: statue.at, label: statue.label });
    if (kit.body.me().health < 45) markers.push({ id: 'hospital', kind: 'hospital', at: map.hospital.at, label: '안암병원' });
    return { markers, actions };
  }
  private buy(o: Goods): void {
    const { kit } = this;
    if (kit.has(o.key)) return;
    if (kit.g.money < o.price) { kit.voice.quip(null, pick(kit.content.map.lines.poor, kit.rng), 2); return; }
    kit.pay(-o.price, o.id); kit.g.progress[o.key] = 1;
    if (o.key === HOME) kit.g.respawns.add('rooftop');
    if (o.key === CAR) this.park();
    kit.voice.toast(o.label, o.line, 'good', 6); kit.save();
  }

  /** Set by the game: what the rooftop room offers. */ rooftop: () => void = () => { this.sleep(); };
  /** Set by the game: money that friends earned overnight. */ overnight: () => number = () => 0;

  /** The own car waits where it was bought, once for every start of the game. */
  park(): void {
    const { kit } = this, o = kit.content.map.goods.find((g) => g.key === CAR), road = o ? kit.s.world.nearestRoad(o.at[0], o.at[1], { drivable: true, mainComponentOnly: true, maxDistance: 60 }) : null;
    if (road && kit.has(CAR)) kit.body.spawnVehicle('hatchback', road.point.x, road.point.z, Math.atan2(-road.tangent.x, -road.tangent.z));
  }
  /** Sleeping ends the day: shops pay, wounds are gone, and the night activities wait for the evening. */
  sleep(): void {
    const { kit } = this;
    this.newDay(); kit.s.environment.setClock(450); kit.s.entities.mutate(kit.s.entities.playerId, 'script', (e) => { e.health = e.maxHealth; });
    kit.voice.say([[null, pick(kit.content.map.lines.morning, kit.rng)]], true); kit.save();
  }
  /**
   * The bronze squirrel takes snacks and one scarf. Real squirrels are rare and bring luck for a day; the common tree squirrels
   * steal the snack. Every gift raises the odds, the scarf most of all.
   */
  private gift(): { text: string; act: () => void } {
    const { kit } = this, { statue, lines } = kit.content.map, p = kit.g.progress, dressed = kit.has('statue.outfit'), gifts = p['statue.gifts'] ?? 0;
    const outfit = gifts >= 2 && !dressed, price = outfit ? statue.outfitPrice : statue.snackPrice;
    return {
      text: `다람쥐 동상에 ${outfit ? '목도리 둘러 주기' : '과자 바치기'} ${won(price)}`,
      act: () => {
        if (kit.g.money < price) { kit.voice.quip(null, pick(lines.poor, kit.rng), 2); return; }
        kit.pay(-price, 'statue'); p['statue.gifts'] = gifts + 1;
        if (outfit) { p['statue.outfit'] = 1; kit.voice.say([[null, pick(lines['statue.outfit'], kit.rng)]], true); kit.save(); return; }
        if (kit.rng() < squirrelOdds(gifts, dressed)) {
          const first = !kit.has('statue.met'), next = kit.content.map.tigers.find((t) => !kit.g.collectibles.has(`tiger:${t.id}`));
          p['statue.met'] = 1; p.luckUntilDay = (p.day ?? 0) + LUCK_DAYS;
          kit.voice.say([[null, pick(lines['statue.squirrel'], kit.rng)], ...(next ? [['다람쥐', next.hint] as const] : [])], true);
          kit.voice.toast('다람쥐의 축복', '하루 동안 모든 벌이 +10%', 'good', 6);
          if (first) kit.credit(2, 'statue');
        } else {
          const stolen = Math.min(500, Math.max(0, kit.g.money));
          if (stolen > 0) kit.pay(-stolen, 'tree-squirrel');
          kit.voice.say([[null, pick(lines['statue.thief'], kit.rng)]], true);
        }
        kit.save();
      },
    };
  }

  /** A new game day: lit signs pay for up to three days. */
  newDay(): void {
    const { kit } = this, p = kit.g.progress;
    p.day = (p.day ?? 0) + 1;
    const lit = kit.content.map.shops.filter((q) => kit.has(`shop.${q.id}`)).length, sum = shopIncome(lit, p.day - (p.shopDay ?? 0));
    p.shopDay = p.day;
    const shift = this.overnight(); if (shift > 0) { kit.pay(shift, 'handover'); kit.voice.toast('새 알바생의 배달 몫', won(shift), 'good'); }
    if (sum > 0) { kit.pay(sum, 'shops'); kit.voice.toast('상권 정산', `켜진 간판 ${lit}개, ${won(sum)}`, 'good'); }
  }
  tick(dt: number): void {
    const { kit } = this;
    if (!this.filing) return;
    if (gapTo(kit.body.me().position, this.filing.at) > 2.6 || kit.body.me().downedS > 0 || kit.warning.level === 0) { this.filing = null; kit.voice.quip(null, pick(kit.content.map.lines['kiosk.left'], kit.rng), 2); return; }
    this.filing.left -= dt;
    if (this.filing.left > 0) return;
    this.filing = null; this.kioskReadyS = kit.timeS + KIOSK_AGAIN_S;
    kit.warning.drop();
    kit.voice.say([['접수기', pick(kit.content.map.lines['kiosk.done'], kit.rng)]], true);
  }
}
export const squirrelOdds = (gifts: number, dressed: boolean): number => Math.min(0.75, 0.12 + gifts * 0.08 + (dressed ? 0.25 : 0));
