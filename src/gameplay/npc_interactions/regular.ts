import type { SavePort, SaveV1 } from '../../contracts/save.ts';
import {
  REGULAR_DISCOUNT_RATE,
  REGULAR_THRESHOLD,
  SHOP_STAMPS_SAVE_KEY,
  clamp,
  shopStampKey,
} from './types.ts';

export const ANAM_SHOP_IDS = [
  'pharmacy',
  'beophu_cafe',
  'beophu_diner',
  'anam_bakery',
  'chamsari_karaoke',
  'shop_cu',
  'shop_waffle',
  'shop_bunsik',
] as const;

export type AnamShopId = (typeof ANAM_SHOP_IDS)[number];

export interface ShopMeta {
  readonly id: AnamShopId;
  readonly name: string;
  readonly ownerTitle: string;
  readonly welcomeNormal: string;
  readonly welcomeRegular: string;
  readonly promotedLine: string;
}

export const SHOP_CATALOG: Readonly<Record<AnamShopId, ShopMeta>> = {
  pharmacy: {
    id: 'pharmacy',
    name: '고대약국',
    ownerTitle: '약사 선생님',
    welcomeNormal: '어서 오세요~ 요즘 밤샘 많이 하셨나 봐요. 피로회복제 챙겨 드릴게요.',
    welcomeRegular: '어머, 단골 학생 왔네! 오늘도 20% 단골 할인 챙겨 드릴게요. 몸 관리 잘해요!',
    promotedLine: '벌써 세 번째 방문이네요! 오늘부터 고대약국 단골 등록, 다음부터 20% 할인해 드릴게요!',
  },
  beophu_cafe: {
    id: 'beophu_cafe',
    name: '카페 법후',
    ownerTitle: '법후 바리스타',
    welcomeNormal: '어서 오세요! 법후 골목 조용하죠? 갓 내린 원두로 준비해 드릴게요.',
    welcomeRegular: '단골님 오셨다! 늘 드시던 그 농도로 20% 할인해서 딱 맞춰 드릴게요.',
    promotedLine: '스탬프 3개 완성! 이제 카페 법후 단골이세요. 다음 잔부터 20% 할인 들어갑니다!',
  },
  beophu_diner: {
    id: 'beophu_diner',
    name: '법후식당',
    ownerTitle: '법후식당 사장님',
    welcomeNormal: '학생 왔어? 오늘 제육이랑 된장찌개 끝내주게 끓였어. 얼른 앉아!',
    welcomeRegular: '우리 단골 왔네! 밥 고봉으로 담아 줄게, 20% 단골 할인도 잊지 말고!',
    promotedLine: '세 번이나 찾아줬으니 이제 우리 집 단골이지! 다음 끼니부터 20% 깎아 줄게!',
  },
  anam_bakery: {
    id: 'anam_bakery',
    name: '안암책빵',
    ownerTitle: '책빵 주인장',
    welcomeNormal: '방금 오븐에서 소금빵 나왔어요. 책 한 구절 읽고 천천히 쉬다 가세요.',
    welcomeRegular: '단골 손님 어서 오세요! 갓 구운 빵 20% 할인에 좋은 문장도 새로 걸어 뒀어요.',
    promotedLine: '안암책빵 단골 스탬프 3개 달성! 다음 빵부터 20% 단골 할인이 적용됩니다.',
  },
  chamsari_karaoke: {
    id: 'chamsari_karaoke',
    name: '닥터브이 코인노래연습장',
    ownerTitle: '코노 사장님',
    welcomeNormal: '어서 와요~ 시험 스트레스 풀기엔 1곡 딱이죠! 마이크 컨디션 최상입니다.',
    welcomeRegular: '단골 가수님 오셨네! 20% 단골 할인으로 서비스 에코까지 빵빵하게 넣어 드릴게요!',
    promotedLine: '벌써 3곡째! 닥터브이 단골 등극! 다음 곡부터 20% 할인된 가격으로 부르세요!',
  },
  shop_cu: {
    id: 'shop_cu',
    name: 'CU 고대점',
    ownerTitle: '편의점 점주님',
    welcomeNormal: '어서 오세요~ 참살이길 야식은 역시 삼각김밥이랑 바나나우유죠!',
    welcomeRegular: '자주 오는 고대생 단골이네! 20% 단골 할인 찍어 드릴게요, 야식 든든히 챙겨요!',
    promotedLine: 'CU 고대점 단골 스탬프 3회 적립! 다음부터 20% 단골 할인으로 챙겨 드려요!',
  },
  shop_waffle: {
    id: 'shop_waffle',
    name: '와플앨리',
    ownerTitle: '와플앨리 사장님',
    welcomeNormal: '바삭하게 구운 생크림 사과잼 와플 하나 금방 만들어 드릴게요!',
    welcomeRegular: '단골 왔다! 생크림 듬뿍 얹어 줄게, 20% 단골 할인까지 챙겨 가!',
    promotedLine: '와플앨리 3회 방문 단골 승급! 다음 와플부터 20% 할인 들어갑니다!',
  },
  shop_bunsik: {
    id: 'shop_bunsik',
    name: '팡이네분식',
    ownerTitle: '분식집 이모님',
    welcomeNormal: '어서 와~ 매콤달콤 떡볶이에 순대 한 접시 금방 내줄게!',
    welcomeRegular: '어이구 우리 단골 학생! 어묵 국물 더 줄게, 20% 단골 할인가로 먹어!',
    promotedLine: '세 번 왔으니 이제 팡이네 단골! 다음부터 20% 할인해 줄게, 자주 와!',
  },
};

export interface VisitResult {
  readonly shopId: AnamShopId;
  readonly stamps: number;
  readonly totalStamps: number;
  readonly isRegular: boolean;
  readonly justPromoted: boolean;
  readonly ownerLine: string;
}

/**
 * Anam commercial district regular-customer stamp book (단골 스탬프).
 * Persists per-shop counts in SaveV1.progress['shop.stamps.<shopId>'] and aggregate count in
 * SaveV1.progress['shop.stamps']. Reaching 3 visits promotes the player to '단골' with 20% discount.
 */
export class RegularBook {
  private readonly counts = new Map<AnamShopId, number>();

  constructor() {
    for (const id of ANAM_SHOP_IDS) this.counts.set(id, 0);
  }

  /** Hydrate counts from a SaveV1.progress record. */
  loadFromProgress(progress: Readonly<Record<string, number>>): void {
    let anyPerShop = false;
    for (const id of ANAM_SHOP_IDS) {
      const raw = progress[shopStampKey(id)];
      if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
        this.counts.set(id, Math.floor(raw));
        anyPerShop = true;
      } else {
        this.counts.set(id, 0);
      }
    }
    // If a save only supplied the aggregate key without per-shop subkeys, keep total coherent via beophu_cafe fallback.
    if (!anyPerShop) {
      const agg = progress[SHOP_STAMPS_SAVE_KEY];
      if (typeof agg === 'number' && Number.isFinite(agg) && agg > 0) {
        this.counts.set('beophu_cafe', Math.floor(agg));
      }
    }
  }

  /** Write both per-shop keys and aggregate SaveV1.progress['shop.stamps']. */
  writeToProgress(progress: Record<string, number>): void {
    let total = 0;
    for (const id of ANAM_SHOP_IDS) {
      const c = Math.max(0, Math.floor(this.counts.get(id) ?? 0));
      total += c;
      if (c > 0) progress[shopStampKey(id)] = c;
    }
    if (total > 0) {
      progress[SHOP_STAMPS_SAVE_KEY] = total;
    }
  }

  stampsOf(shopId: AnamShopId): number {
    return this.counts.get(shopId) ?? 0;
  }

  totalStamps(): number {
    let sum = 0;
    for (const v of this.counts.values()) sum += v;
    return sum;
  }

  isRegular(shopId: AnamShopId): boolean {
    return this.stampsOf(shopId) >= REGULAR_THRESHOLD;
  }

  /** Compute final KRW price applying 20% regular discount when eligible. */
  priceFor(basePrice: number, shopId: AnamShopId): number {
    const clean = Math.max(0, Math.round(basePrice));
    if (!this.isRegular(shopId)) return clean;
    return Math.max(0, Math.round(clean * (1 - REGULAR_DISCOUNT_RATE)));
  }

  /** Record a shop visit, persist into `progress`, and return regular promotion info & owner greeting. */
  recordVisit(shopId: AnamShopId, progress?: Record<string, number>): VisitResult {
    const prev = this.stampsOf(shopId);
    const next = prev + 1;
    this.counts.set(shopId, next);
    if (progress) this.writeToProgress(progress);

    const meta = SHOP_CATALOG[shopId];
    const justPromoted = prev < REGULAR_THRESHOLD && next >= REGULAR_THRESHOLD;
    const isRegular = next >= REGULAR_THRESHOLD;
    const ownerLine = justPromoted
      ? meta.promotedLine
      : isRegular
        ? meta.welcomeRegular
        : meta.welcomeNormal;

    return {
      shopId,
      stamps: next,
      totalStamps: this.totalStamps(),
      isRegular,
      justPromoted,
      ownerLine,
    };
  }

  snapshot(): { readonly totalStamps: number; readonly shops: Readonly<Record<AnamShopId, { stamps: number; regular: boolean }>> } {
    const shops = {} as Record<AnamShopId, { stamps: number; regular: boolean }>;
    for (const id of ANAM_SHOP_IDS) {
      const stamps = this.stampsOf(id);
      shops[id] = { stamps, regular: stamps >= REGULAR_THRESHOLD };
    }
    return { totalStamps: this.totalStamps(), shops };
  }

  reset(): void {
    for (const id of ANAM_SHOP_IDS) this.counts.set(id, 0);
  }
}

/** Helper to safely merge progress keys into a standalone SavePort when Game is absent. */
export function mergeProgressIntoSave(savePort: SavePort, patch: Readonly<Record<string, number>>, fallbackClock = 720): void {
  const existing = savePort.read();
  const savedAt = new Date().toISOString();
  let payload: SaveV1;
  if (existing.status === 'ok') {
    payload = {
      ...existing.save,
      savedAt,
      progress: { ...existing.save.progress, ...patch },
    };
  } else {
    payload = {
      version: 1,
      seed: 0,
      savedAt,
      clockMinutes: clamp(fallbackClock, 0, 1439.99),
      player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 3000, credits: 0, warningPoints: 0 },
      missions: {},
      collectibles: [],
      unlockedRespawns: [],
      progress: { ...patch },
    };
  }
  savePort.write(payload);
}
