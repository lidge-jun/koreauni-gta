import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import type { HudState } from '../../contracts/hud.ts';
import { gapTo, pick } from '../kit.ts';
import type { Interactable, Kit, Marker } from '../kit.ts';
import { KIOSKS } from './catalog.ts';
import type { KioskSpot } from './catalog.ts';
import { recoverCharacterStamina } from './seats.ts';
import type { WorldInteractionSynth } from './synth.ts';

const SHOWN_DIST = 36;
const REST_COOLDOWN_S = 1.2;

export const ATM_ALLOWANCE_KRW = 5000;
export const PRINT_REPORT_PRICE_KRW = 300;
export const VENDING_HEAL = 20;
export const VENDING_STAMINA = 0.45;
export const VENDING_BOOST_S = 12;
export const VENDING_BOOST_SPEED = 8.6;
export const LIBRARY_FOCUS_S = 120;

export const PRINTED_REPORT_KEY = 'printed_report';
export const ATM_ALLOWANCE_DAY_KEY = 'atm.allowanceDay';
export const ATM_WITHDRAWALS_KEY = 'atm.withdrawals';
export const LIBRARY_SEATS_KEY = 'library.seats';
export const VENDING_DRINKS_KEY = 'vending.drinks';

const PRINT_LINES = [
  '표지만 번듯해도 제출 마감 3분 전엔 A+처럼 보입니다.',
  '잉크 냄새와 함께 스태미나가 1% 빠져나갔지만 마음은 든든합니다.',
  '오타를 출력한 뒤에 발견하는 것이 대학생의 숙명입니다.',
  '스테이플러까지 완벽! 교수님 눈에 띄기 딱 좋은 리포트입니다.',
] as const;

const FOCUS_LINES = [
  '좌석 발권 완료! 오늘만큼은 휴대폰을 내려놓고 집중합니다.',
  '콘센트 있는 명당 자리 배정! 과제 효율이 두 배 오른 기분입니다.',
  '조용한 열람실 공기에 머리가 맑아집니다.',
] as const;

const won = (n: number): string => `${n.toLocaleString('ko-KR')}원`;

export interface KioskSnapshot {
  readonly printedReports: number;
  readonly drinksBought: number;
  readonly atmClaimedToday: boolean;
  readonly focusBuffS: number;
  readonly drinkBoostS: number;
  readonly lastSeatCode: string | null;
}

/**
 * Campus & commercial life machines:
 * - Vending machines (₩1,200~1,500): instant health + stamina + short speed boost + can-drop SFX
 * - Print / copy kiosks (₩300): increments SaveV1.progress['printed_report'] + witty academic comment
 * - Campus ATMs: balance inquiry + daily once-per-day ₩5,000 emergency allowance saved in SaveV1.progress
 * - Library seat kiosks: reading room seat reservation + focus buff toast + stamina restore
 */
export class KioskController {
  private readonly kit: Kit;
  private readonly synth: WorldInteractionSynth;
  private readonly spots: readonly KioskSpot[];
  private cooldownS = 0;
  private focusBuffS = 0;
  private drinkBoostS = 0;
  private lastSeatCode: string | null = null;

  constructor(kit: Kit, synth: WorldInteractionSynth, spots: readonly KioskSpot[] = KIOSKS) {
    this.kit = kit;
    this.synth = synth;
    this.spots = spots;
  }

  private today(): number {
    return Math.floor(this.kit.g.progress.day ?? 0) + 1;
  }

  private atmClaimedToday(): boolean {
    return (this.kit.g.progress[ATM_ALLOWANCE_DAY_KEY] ?? 0) === this.today();
  }

  snapshot(): KioskSnapshot {
    const p = this.kit.g.progress;
    return {
      printedReports: p[PRINTED_REPORT_KEY] ?? 0,
      drinksBought: p[VENDING_DRINKS_KEY] ?? 0,
      atmClaimedToday: this.atmClaimedToday(),
      focusBuffS: this.focusBuffS,
      drinkBoostS: this.drinkBoostS,
      lastSeatCode: this.lastSeatCode,
    };
  }

  offers(free: boolean): { markers: Marker[]; actions: Interactable[] } {
    if (!free) return { markers: [], actions: [] };
    const me = this.kit.body.me();
    if (me.vehicle !== null || me.downedS > 0 || this.kit.warning.level > 0) return { markers: [], actions: [] };

    const markers: Marker[] = [];
    const actions: Interactable[] = [];
    for (const spot of this.spots) {
      const d = gapTo(me.position, spot.at);
      if (d > SHOWN_DIST) continue;
      const id = `kiosk:${spot.id}`;
      markers.push({
        id,
        kind: spot.kind === 'vending' ? 'shop' : 'kiosk',
        at: spot.at,
        label: spot.label,
      });
      actions.push({
        id,
        at: spot.at,
        radius: spot.radius,
        text: () => (this.cooldownS > 0 ? null : this.promptLabel(spot)),
        act: () => { this.interact(spot); },
      });
    }
    return { markers, actions };
  }

  private promptLabel(spot: KioskSpot): string {
    switch (spot.kind) {
      case 'vending':
        return `${spot.detail} 뽑기 (${won(spot.price)})`;
      case 'printer':
        return `과제 리포트 출력 (${won(spot.price)})`;
      case 'atm':
        return this.atmClaimedToday() ? 'ATM 잔액 조회' : `ATM 비상금 인출 (+${won(ATM_ALLOWANCE_KRW)})`;
      case 'library_seat':
        return `${spot.detail} 좌석 발권`;
    }
  }

  interact(spot: KioskSpot): boolean {
    if (this.cooldownS > 0) return false;
    interactionsOf(this.kit.s)?.play('kioskUse', spot.at[0] - Math.sin(spot.yaw) * 0.7, spot.at[1] - Math.cos(spot.yaw) * 0.7);
    switch (spot.kind) {
      case 'vending':
        return this.useVending(spot);
      case 'printer':
        return this.usePrinter(spot);
      case 'atm':
        return this.useAtm(spot);
      case 'library_seat':
        return this.useLibrarySeat(spot);
    }
  }

  private useVending(spot: KioskSpot): boolean {
    const { kit } = this;
    if (kit.g.money < spot.price) {
      this.cooldownS = 0.6;
      kit.voice.toast(spot.label, `잔액이 부족합니다. (필요: ${won(spot.price)}, 보유: ${won(kit.g.money)})`, 'bad', 3.5);
      return false;
    }
    this.cooldownS = REST_COOLDOWN_S;
    kit.pay(-spot.price, 'vending');
    const me = kit.body.me();
    kit.s.entities.mutate(me.id, 'script', (e) => {
      e.health = Math.min(e.maxHealth, e.health + VENDING_HEAL);
    });
    recoverCharacterStamina(kit, VENDING_STAMINA);
    kit.body.boost(VENDING_BOOST_S, VENDING_BOOST_SPEED);
    this.drinkBoostS = VENDING_BOOST_S;
    kit.g.progress[VENDING_DRINKS_KEY] = (kit.g.progress[VENDING_DRINKS_KEY] ?? 0) + 1;
    this.synth.canDrop();
    kit.voice.toast(
      spot.detail,
      `덜컹! 체력 +${VENDING_HEAL}, 스태미나 회복, ${VENDING_BOOST_S}초간 가볍게 달립니다.`,
      'good',
      4.5,
    );
    return true;
  }

  private usePrinter(spot: KioskSpot): boolean {
    const { kit } = this;
    if (kit.g.money < spot.price) {
      this.cooldownS = 0.6;
      kit.voice.toast(spot.label, `출력비 ${won(spot.price)}이 부족합니다. 학점 위기!`, 'bad', 3.5);
      return false;
    }
    this.cooldownS = REST_COOLDOWN_S;
    kit.pay(-spot.price, 'print_report');
    const nextCount = (kit.g.progress[PRINTED_REPORT_KEY] ?? 0) + 1;
    kit.g.progress[PRINTED_REPORT_KEY] = nextCount;
    this.synth.printer();
    const quip = pick(PRINT_LINES, kit.rng);
    kit.voice.toast(
      `과제 리포트 출력 완료 (누적 ${nextCount}부)`,
      `${quip} (-${won(spot.price)})`,
      'good',
      5,
    );
    kit.save();
    return true;
  }

  private useAtm(spot: KioskSpot): boolean {
    const { kit } = this;
    this.cooldownS = REST_COOLDOWN_S;
    const today = this.today();
    const claimed = (kit.g.progress[ATM_ALLOWANCE_DAY_KEY] ?? 0) === today;
    if (!claimed) {
      kit.g.progress[ATM_ALLOWANCE_DAY_KEY] = today;
      kit.g.progress[ATM_WITHDRAWALS_KEY] = (kit.g.progress[ATM_WITHDRAWALS_KEY] ?? 0) + 1;
      kit.pay(ATM_ALLOWANCE_KRW, 'atm_allowance');
      this.synth.atm(true);
      kit.voice.toast(
        `${spot.label} · 비상금 인출`,
        `일일 비상 용돈 +${won(ATM_ALLOWANCE_KRW)} 인출! 현재 잔액 ${won(kit.g.money)}`,
        'good',
        5,
      );
      kit.save();
      return true;
    }
    this.synth.atm(false);
    kit.voice.toast(
      `${spot.label} · 잔액 조회`,
      `현재 보유 잔액 ${won(kit.g.money)} · 오늘의 비상금은 이미 인출했습니다.`,
      'info',
      4,
    );
    return true;
  }

  private useLibrarySeat(spot: KioskSpot): boolean {
    const { kit } = this;
    this.cooldownS = REST_COOLDOWN_S;
    const count = (kit.g.progress[LIBRARY_SEATS_KEY] ?? 0) + 1;
    kit.g.progress[LIBRARY_SEATS_KEY] = count;
    const section = ['A', 'B', 'C', 'D'][Math.floor(kit.rng() * 4)] ?? 'A';
    const seatNo = 10 + Math.floor(kit.rng() * 80);
    this.lastSeatCode = `${section}-${seatNo}`;
    this.focusBuffS = LIBRARY_FOCUS_S;
    recoverCharacterStamina(kit, 0.35);
    this.synth.libraryBeep();
    kit.voice.toast(
      `${spot.detail} · ${this.lastSeatCode}번 좌석 예약`,
      `집중 버프 ${LIBRARY_FOCUS_S}초 활성화! ${pick(FOCUS_LINES, kit.rng)}`,
      'good',
      5,
    );
    kit.save();
    return true;
  }

  tick(dt: number, free: boolean): void {
    this.cooldownS = Math.max(0, this.cooldownS - dt);
    if (free) {
      this.focusBuffS = Math.max(0, this.focusBuffS - dt);
      this.drinkBoostS = Math.max(0, this.drinkBoostS - dt);
    }
  }

  gauge(): HudState['gauge'] {
    if (this.drinkBoostS > 0) {
      return {
        label: `음료 부스트 ${Math.ceil(this.drinkBoostS)}초`,
        value: Math.min(1, this.drinkBoostS / VENDING_BOOST_S),
        goodWhenHigh: true,
      };
    }
    if (this.focusBuffS > 0) {
      return {
        label: `열람실 집중 ${Math.ceil(this.focusBuffS)}초`,
        value: Math.min(1, this.focusBuffS / LIBRARY_FOCUS_S),
        goodWhenHigh: true,
      };
    }
    return null;
  }

  reset(): void {
    this.cooldownS = 0;
    this.focusBuffS = 0;
    this.drinkBoostS = 0;
    this.lastSeatCode = null;
  }
}
