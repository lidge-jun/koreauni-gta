import type { Spot } from '../content.ts';

export const MODULE_NAME = 'anam_delivery_express';

/**
 * Keys that this module keeps in SaveV1.progress:
 *   delivery.done         finished deliveries
 *   delivery.bestStreak   most deliveries in a row without a failed or abandoned one
 *   delivery.earned       won that all deliveries together have paid
 */
export const DONE_KEY = 'delivery.done';
export const BEST_STREAK_KEY = 'delivery.bestStreak';
export const EARNED_KEY = 'delivery.earned';
/** Reason of 'money.changed'. */
export const PAY_REASON = 'delivery:pay';

/** Reach of E, metres. On foot from the player, in a vehicle from its body. */
export const PICKUP_RADIUS_M = 2.4;
export const DROP_RADIUS_M = 3;
/** Whoever stands on another floor is out of reach, metres. */
export const FLOOR_M = 2.4;
/** Rings of the pickup places are drawn up to this distance, metres. */
export const HUB_SHOW_M = 45;
export const MIN_SPOT_CLEARANCE_M = 3.5;
export const MIN_WALL_CLEARANCE_M = 0.6;
export const MIN_ROAD_CLEARANCE_M = 0.6;
/** Seconds that the receipt stays on screen. */
export const RECEIPT_S = 3.2;

export type HubId = 'hub_chamsari' | 'hub_anam' | 'hub_beophu';
export type DropId = 'main_gate' | 'central_plaza' | 'central_library' | 'lg_posco' | 'minju_plaza' | 'sk_future' | 'hana_square' | 'anam_hospital';

export interface PickupHub { readonly id: HubId; readonly label: string; readonly at: Spot }
export interface DropSpot { readonly id: DropId; readonly label: string; readonly at: Spot }

/**
 * All eleven places lie on open pavement or plazas of public/data/world.json. tests/gameplay/anam_delivery_express.test.ts measures their
 * distance to walls, roadways, terrain holes, stairs, water and everything else that answers E.
 */
export const PICKUP_HUBS: readonly PickupHub[] = [
  { id: 'hub_chamsari', label: '참살이길 먹자골목 픽업존', at: [-409, 462] },
  { id: 'hub_anam', label: '안암역 식당가 픽업존', at: [-389, 175] },
  { id: 'hub_beophu', label: '법후 골목 식당가 픽업존', at: [-79, -383.5] },
];

export const DROP_SPOTS: readonly DropSpot[] = [
  { id: 'main_gate', label: '고려대 정문 앞', at: [24, 6] },
  { id: 'central_plaza', label: '중앙광장 입구', at: [-28.5, 5.5] },
  { id: 'central_library', label: '중앙도서관 앞', at: [-9.5, -240.5] },
  { id: 'lg_posco', label: 'LG-POSCO경영관 앞', at: [63, -206.5] },
  { id: 'minju_plaza', label: '민주광장', at: [-139.5, 168] },
  { id: 'sk_future', label: 'SK미래관 앞', at: [-170, -14.5] },
  { id: 'hana_square', label: '하나스퀘어·과학도서관 앞', at: [-650, 350] },
  { id: 'anam_hospital', label: '안암병원 정문 보도', at: [-708, 199.5] },
];

export interface DeliveryOrder {
  readonly id: string;
  readonly hubId: HubId;
  readonly dropId: DropId;
  readonly menu: string;
  readonly customer: string;
  /** Won for any delivery in time. */
  readonly basePay: number;
  /** Most won for speed and a tidy bag. */
  readonly tipMax: number;
  /** Time limit in seconds. A runner on foot needs 65 to 92 % of it, and the test runs every way. A car arrives in time as well when it ignores one-way signs; around them some ways behind the law school and to the science campus take too long. */
  readonly limitS: number;
  /** Drinks and soups lose more with every knock. */
  readonly fragile: boolean;
  /** Hours of the day in which people order this, from and to. It may pass midnight. */
  readonly hours: readonly [from: number, to: number];
}

export const DELIVERY_ORDERS: readonly DeliveryOrder[] = [
  { id: 'chamsari_tteokbokki', hubId: 'hub_chamsari', dropId: 'minju_plaza', menu: '참살이 떡볶이 세트', customer: '응원 연습 중인 새내기', basePay: 5000, tipMax: 2200, limitS: 95, fragile: true, hours: [11, 21] },
  { id: 'chamsari_americano', hubId: 'hub_chamsari', dropId: 'hana_square', menu: '밤샘 아이스 아메리카노 4잔', customer: '종합설계 마감 조', basePay: 4500, tipMax: 2500, limitS: 90, fragile: true, hours: [19, 5] },
  { id: 'chamsari_gimbap', hubId: 'hub_chamsari', dropId: 'anam_hospital', menu: '병원 야근 김밥·어묵', customer: '병동 야간 근무 간호사', basePay: 5000, tipMax: 2400, limitS: 95, fragile: true, hours: [18, 3] },
  { id: 'chamsari_sandwich', hubId: 'hub_chamsari', dropId: 'hana_square', menu: '조모임 샌드위치 상자', customer: '과학도서관 조모임', basePay: 4500, tipMax: 1800, limitS: 90, fragile: false, hours: [7, 14] },
  { id: 'anam_jeyuk', hubId: 'hub_anam', dropId: 'central_library', menu: '안암 제육덮밥', customer: '열람실 시험기간 재학생', basePay: 5500, tipMax: 2500, limitS: 115, fragile: false, hours: [10, 16] },
  { id: 'anam_chicken', hubId: 'hub_anam', dropId: 'central_plaza', menu: '고연전 뒤풀이 치킨', customer: '응원단 뒤풀이 총무', basePay: 5000, tipMax: 2300, limitS: 90, fragile: false, hours: [17, 2] },
  { id: 'anam_kalguksu', hubId: 'hub_anam', dropId: 'anam_hospital', menu: '아침 해장 칼국수', customer: '당직 마친 인턴', basePay: 4000, tipMax: 1800, limitS: 75, fragile: true, hours: [5, 12] },
  { id: 'anam_dosirak', hubId: 'hub_anam', dropId: 'main_gate', menu: '견학단 도시락 꾸러미', customer: '정문 앞 견학 인솔자', basePay: 5000, tipMax: 2000, limitS: 95, fragile: false, hours: [9, 17] },
  { id: 'beophu_gukbap', hubId: 'hub_beophu', dropId: 'sk_future', menu: '법후 국밥', customer: '발표 앞둔 조장', basePay: 5500, tipMax: 2500, limitS: 105, fragile: true, hours: [11, 22] },
  { id: 'beophu_cupbap', hubId: 'hub_beophu', dropId: 'lg_posco', menu: '고시촌 컵밥 세트', customer: '경영학과 팀플 조', basePay: 4000, tipMax: 1800, limitS: 85, fragile: false, hours: [10, 20] },
  { id: 'beophu_ramyeon', hubId: 'hub_beophu', dropId: 'central_library', menu: '새벽 라면·주먹밥', customer: '막차 놓친 고시생', basePay: 3500, tipMax: 1500, limitS: 70, fragile: true, hours: [20, 6] },
  { id: 'beophu_latte', hubId: 'hub_beophu', dropId: 'lg_posco', menu: '아침 라떼·베이글', customer: '1교시 발표자', basePay: 4000, tipMax: 2000, limitS: 85, fragile: true, hours: [6, 11] },
];

export const hubOf = (id: HubId): PickupHub => PICKUP_HUBS.find((q) => q.id === id)!;
export const dropOf = (id: DropId): DropSpot => DROP_SPOTS.find((q) => q.id === id)!;

/** True while people order this, with the clock in minutes since midnight. */
export function wantedAt({ hours: [from, to] }: Pick<DeliveryOrder, 'hours'>, clockMinutes: number): boolean {
  const hour = Number.isFinite(clockMinutes) ? (((clockMinutes / 60) % 24) + 24) % 24 : 12;
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
}

/**
 * The order that waits at a pickup place. The same state always gives the same one: never the last finished order, before all others those that fit
 * the time of day, and among these the one that was finished the longest time ago.
 * history: ids of finished orders, the latest last. done: finished deliveries of the save, so that a new visit goes on somewhere else.
 */
export function nextOrder(hubId: HubId, clockMinutes: number, history: readonly string[], done: number): DeliveryOrder {
  const last = history[history.length - 1];
  const pool = DELIVERY_ORDERS.filter((q) => q.hubId === hubId && q.id !== last);
  const timely = pool.filter((q) => wantedAt(q, clockMinutes));
  const list = timely.length > 0 ? timely : pool;
  const first = Math.max(0, Math.floor(Number.isFinite(done) ? done : 0)) % list.length;
  let best = list[first]!;
  for (let i = 1; i < list.length; i++) {
    const q = list[(first + i) % list.length]!;
    if (history.lastIndexOf(q.id) < history.lastIndexOf(best.id)) best = q;
  }
  return best;
}

// ---- pay

const share = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Won for speed, in steps of 100: the share of the time that is left times the share of the bag that is whole. */
export const speedTip = (order: Pick<DeliveryOrder, 'tipMax' | 'limitS'>, leftS: number, condition: number): number =>
  Math.round((order.tipMax * share(leftS / order.limitS) * share(condition / 100)) / 100) * 100;

/** streak: deliveries in a row, this one included. */
export const comboBonus = (streak: number): number => (streak >= 3 ? 2000 : streak === 2 ? 1000 : 0);

// ---- what the bag suffers

/** Loss for fragile orders compared with the others. */
export const FRAGILE_FACTOR = 1.3;
/** One accident arrives as several events. Within this time only the worst of them counts, seconds. */
export const KNOCK_S = 0.6;

const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, Number.isFinite(v) ? v : low));
/** Percent lost when the player is hurt. amount: damage of 'entity.damaged'. */
export const hurtLoss = (amount: number): number => (amount > 0 ? clamp(amount * 1.1, 5, 45) : 0);
/** Slower knocks than this are ordinary riding, m/s. */
export const SOFT_JOLT = 2;
/** Percent lost in a crash. jolt: change of speed, m/s. */
export const crashLoss = (jolt: number): number => (jolt >= SOFT_JOLT ? clamp(jolt * 3.5, 6, 40) : 0);
/** Landings below these speeds are part of a jump or a hop, m/s. */
export const SOFT_LANDING_FOOT = 9;
export const SOFT_LANDING_RIDE = 5.5;
/** Percent lost in a hard landing. */
export const landingLoss = (speed: number, soft: number): number => (speed > soft ? clamp((speed - soft + 1) * 4, 4, 40) : 0);

export const won = (n: number): string => '₩' + Math.round(n).toLocaleString('ko-KR');
/** A counter of the save. Damaged values count as nothing, and so do those that one more delivery would not change. */
export const countOf = (value: unknown): number => (typeof value === 'number' && value > 0 && value < Number.MAX_SAFE_INTEGER ? Math.floor(value) : 0);
