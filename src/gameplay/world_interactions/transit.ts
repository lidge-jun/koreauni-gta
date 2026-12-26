import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import type { HudState } from '../../contracts/hud.ts';
import { gapTo, pick } from '../kit.ts';
import type { Interactable, Kit, Marker } from '../kit.ts';
import { TRANSIT_SPOTS } from './catalog.ts';
import type { BikeStationSpot, BitSpot, StreetBoothSpot, TransitSpot } from './catalog.ts';
import { recoverCharacterStamina } from './seats.ts';
import type { WorldInteractionSynth } from './synth.ts';

const SHOWN_DIST = 38;
const COOLDOWN_S = 1.0;

export const BIKE_CRUISE_SPEED = 7.8;
export const SNACK_HEAL = 18;
export const SNACK_STAMINA = 0.4;
export const PHOTOS_TAKEN_KEY = 'photos.taken';
export const STREET_SNACKS_KEY = 'street_snacks';
export const BIKE_RENTALS_KEY = 'bike.rentals';

const won = (n: number): string => `${n.toLocaleString('ko-KR')}원`;

export interface BitArrival {
  readonly line: string;
  readonly label: string;
  readonly etaMin: number;
  readonly status: 'soon' | 'normal' | 'first_bus';
  readonly text: string;
}

export interface BitBoardReport {
  readonly clockText: string;
  readonly isPeak: boolean;
  readonly isLateNight: boolean;
  readonly arrivals: readonly BitArrival[];
}

/** Formats 0..1440 game clock minutes into HH:MM. */
export function formatClock(clockMinutes: number): string {
  const safe = Number.isFinite(clockMinutes) ? ((clockMinutes % 1440) + 1440) % 1440 : 0;
  const total = Math.floor(safe);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Pure, deterministic real-time arrival calculation coupled to `environment.clockMinutes`:
 * - Peak rush (07:30-09:30, 17:30-19:30): shorter headway
 * - Regular daytime (05:15-23:45): normal headway
 * - Late night (23:45-05:15): first-bus countdown to 05:15
 */
export function computeBitArrivals(spot: BitSpot, clockMinutes: number): BitBoardReport {
  const safe = Number.isFinite(clockMinutes) ? ((clockMinutes % 1440) + 1440) % 1440 : 0;
  const nowMin = Math.floor(safe);
  const isPeak = (nowMin >= 450 && nowMin <= 570) || (nowMin >= 1050 && nowMin <= 1170);
  const isLateNight = nowMin >= 1425 || nowMin < 315;
  const firstBusMin = nowMin >= 1425 ? 1440 - nowMin + 315 : 315 - nowMin;

  const arrivals: BitArrival[] = spot.routes.map((r) => {
    if (isLateNight) {
      const eta = firstBusMin + r.offsetMin;
      return {
        line: r.line,
        label: r.label,
        etaMin: eta,
        status: 'first_bus',
        text: `${r.line} 막차종료 (첫차 ${eta}분 후)`,
      };
    }
    const headway = Math.max(2, isPeak ? r.peakMin : r.normalMin);
    const rem = (headway - ((nowMin + r.offsetMin) % headway)) % headway;
    const eta = rem === 0 ? 1 : rem;
    const soon = eta <= 2;
    return {
      line: r.line,
      label: r.label,
      etaMin: eta,
      status: soon ? 'soon' : 'normal',
      text: soon ? `${r.line} 곧 도착 (${eta}분)` : `${r.line} ${eta}분 후`,
    };
  });

  return {
    clockText: formatClock(safe),
    isPeak,
    isLateNight,
    arrivals,
  };
}

export interface TransitSnapshot {
  readonly bikeRented: boolean;
  readonly rentedFrom: string | null;
  readonly lastBitReport: BitBoardReport | null;
  readonly photosTaken: number;
  readonly streetSnacks: number;
}

/**
 * Transit & commercial streetlife interactions:
 * - Bus stop BIT displays coupled to environment.clockMinutes
 * - Ddareungi bike stations (rent/return state toggle + gentle movement speed buff)
 * - Chamsari 4-cut photo booths & bungeoppang/hotteok street stalls (>= 2.5m clear of eats.ts)
 */
export class TransitController {
  private readonly kit: Kit;
  private readonly synth: WorldInteractionSynth;
  private readonly spots: readonly TransitSpot[];
  private cooldownS = 0;
  private bikeRented = false;
  private rentedFrom: string | null = null;
  private lastBitReport: BitBoardReport | null = null;

  constructor(kit: Kit, synth: WorldInteractionSynth, spots: readonly TransitSpot[] = TRANSIT_SPOTS) {
    this.kit = kit;
    this.synth = synth;
    this.spots = spots;
  }

  get hasBike(): boolean {
    return this.bikeRented;
  }

  snapshot(): TransitSnapshot {
    const p = this.kit.g.progress;
    return {
      bikeRented: this.bikeRented,
      rentedFrom: this.rentedFrom,
      lastBitReport: this.lastBitReport,
      photosTaken: p[PHOTOS_TAKEN_KEY] ?? 0,
      streetSnacks: p[STREET_SNACKS_KEY] ?? 0,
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
      const id = `transit:${spot.id}`;
      markers.push({
        id,
        kind: spot.kind === 'snack_stall' || spot.kind === 'photo_booth' ? 'shop' : 'kiosk',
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

  private promptLabel(spot: TransitSpot): string {
    switch (spot.kind) {
      case 'bit':
        return '버스·셔틀 도착정보 확인';
      case 'bike':
        return this.bikeRented ? '따릉이 반납하기' : '따릉이 대여하기 (정기권)';
      case 'photo_booth':
        return `${spot.item} (${won(spot.price)})`;
      case 'snack_stall':
        return `${spot.item} 사기 (${won(spot.price)})`;
    }
  }

  interact(spot: TransitSpot): boolean {
    if (this.cooldownS > 0) return false;
    interactionsOf(this.kit.s)?.play(spot.kind === 'photo_booth' ? 'photoPose' : 'kioskUse',
      spot.at[0] - Math.sin(spot.yaw) * 0.85, spot.at[1] - Math.cos(spot.yaw) * 0.85, spot.kind === 'snack_stall' ? 'counter' : undefined);
    switch (spot.kind) {
      case 'bit':
        this.checkBit(spot);
        return true;
      case 'bike':
        this.toggleBike(spot);
        return true;
      case 'photo_booth':
        return this.usePhotoBooth(spot);
      case 'snack_stall':
        return this.useSnackStall(spot);
    }
  }

  checkBit(spot: BitSpot): BitBoardReport {
    this.cooldownS = COOLDOWN_S;
    const report = computeBitArrivals(spot, this.kit.s.environment.clockMinutes);
    this.lastBitReport = report;
    this.synth.busBitBeep();
    const tag = report.isLateNight ? '심야' : report.isPeak ? '혼잡 시간대' : '정상 운행';
    const summary = report.arrivals.map((a) => a.text).join(' · ');
    this.kit.voice.toast(`[${report.clockText}] ${spot.label} (${tag})`, summary, 'info', 5.5);
    return report;
  }

  toggleBike(spot: BikeStationSpot): boolean {
    this.cooldownS = COOLDOWN_S;
    this.bikeRented = !this.bikeRented;
    if (this.bikeRented) {
      this.rentedFrom = spot.id;
      this.kit.g.progress[BIKE_RENTALS_KEY] = (this.kit.g.progress[BIKE_RENTALS_KEY] ?? 0) + 1;
      this.synth.bikeBell(true);
      this.kit.voice.toast(
        `${spot.label} · 따릉이 대여 완료`,
        `이동 속도 소폭 버프 적용! ${spot.nearbyHint}`,
        'good',
        5,
      );
    } else {
      this.rentedFrom = null;
      this.synth.bikeBell(false);
      this.kit.voice.toast(
        `${spot.label} · 따릉이 반납 완료`,
        '정상 반납되었습니다. 다음 이동 시 가까운 거치대에서 다시 빌릴 수 있습니다.',
        'info',
        4,
      );
    }
    return this.bikeRented;
  }

  private usePhotoBooth(spot: StreetBoothSpot): boolean {
    const { kit } = this;
    if (kit.g.money < spot.price) {
      this.cooldownS = 0.6;
      kit.voice.toast(spot.label, `촬영비 ${won(spot.price)}이 부족합니다.`, 'bad', 3.5);
      return false;
    }
    this.cooldownS = COOLDOWN_S;
    kit.pay(-spot.price, 'photo_booth');
    const count = (kit.g.progress[PHOTOS_TAKEN_KEY] ?? 0) + 1;
    kit.g.progress[PHOTOS_TAKEN_KEY] = count;
    this.synth.cameraShutter();
    kit.voice.toast(
      `${spot.item} 완성! (누적 ${count}장)`,
      pick(spot.lines, kit.rng),
      'good',
      5,
    );
    kit.save();
    return true;
  }

  private useSnackStall(spot: StreetBoothSpot): boolean {
    const { kit } = this;
    if (kit.g.money < spot.price) {
      this.cooldownS = 0.6;
      kit.voice.toast(spot.label, `간식값 ${won(spot.price)}이 부족합니다. 지갑을 털어 봐도 동전이 없네요.`, 'bad', 3.5);
      return false;
    }
    this.cooldownS = COOLDOWN_S;
    kit.pay(-spot.price, 'street_snack');
    const me = kit.body.me();
    kit.s.entities.mutate(me.id, 'script', (e) => {
      e.health = Math.min(e.maxHealth, e.health + SNACK_HEAL);
    });
    recoverCharacterStamina(kit, SNACK_STAMINA);
    const count = (kit.g.progress[STREET_SNACKS_KEY] ?? 0) + 1;
    kit.g.progress[STREET_SNACKS_KEY] = count;
    this.synth.snackSizzle();
    kit.voice.toast(
      `${spot.item} (+체력 ${SNACK_HEAL})`,
      pick(spot.lines, kit.rng),
      'good',
      4.5,
    );
    kit.save();
    return true;
  }

  tick(dt: number, free: boolean, sitting: boolean): void {
    this.cooldownS = Math.max(0, this.cooldownS - dt);
    const me = this.kit.body.me();
    if (this.bikeRented && free && !sitting && me.vehicle === null && me.downedS === 0) {
      if (this.kit.body.cruise < BIKE_CRUISE_SPEED) {
        this.kit.body.cruise = BIKE_CRUISE_SPEED;
      }
    }
  }

  gauge(): HudState['gauge'] {
    if (!this.bikeRented) return null;
    return {
      label: '따릉이 이용 중',
      value: 1,
      goodWhenHigh: true,
    };
  }

  reset(): void {
    this.cooldownS = 0;
    this.bikeRented = false;
    this.rentedFrom = null;
    this.lastBitReport = null;
  }
}
