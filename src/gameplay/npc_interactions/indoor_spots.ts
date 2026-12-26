import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import { EntityKind, SIM_INDEX_LIMIT, indexOf } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { yawOf } from '../../contracts/math.ts';
import type { Anchor, PlaceDefinition } from '../../contracts/place.ts';
import { cue, onCue } from '../../audio/cues.ts';
import type { Game } from '../game.ts';
import type { Interactable, Marker } from '../kit.ts';
import { MIN_EXP_VALUE, safeFinite, safePositive, safeTime } from '../ku_activities/synth.ts';
import type { SynthAudioContext } from '../ku_activities/synth.ts';
import { frameOf, inFrame } from '../sandbox/interiors.ts';
import { PLACES } from '../sandbox/rooms_plan.ts';
import type { BubbleEmitter } from './npc_talk.ts';
import { SHOP_CATALOG, mergeProgressIntoSave } from './regular.ts';
import type { AnamShopId, RegularBook } from './regular.ts';
import {
  KARAOKE_BEST_SAVE_KEY,
  KARAOKE_PLAYS_SAVE_KEY,
  PIANO_REACT_RADIUS_M,
  clamp,
  dist2D,
  formatWon,
  pickDet,
  wrapAngle,
} from './types.ts';
import type { BeatGrade, KaraokeState, KnowledgeCard } from './types.ts';

export const KARAOKE_BEATS = 6;
export const KARAOKE_BEAT_DURATION_S = 0.85;
export const KARAOKE_PERFECT_WINDOW_S = 0.12;
export const KARAOKE_GOOD_WINDOW_S = 0.24;
export const PHARMACY_SHIELD_S = 60;
export const FOCUS_BUFF_S = 60;
export const STRESS_RELIEF_S = 90;

const SPOT_VISIBLE_M = 34;
const FLOOR_TOLERANCE_M = 1.8;
const PIANO_REACT_DURATION_S = 4.5;
const PIANO_MAX_AUDIENCE = 6;

interface KaraokeSong {
  readonly title: string;
  /** 6-beat synth melody frequencies in Hz (strictly positive). */
  readonly notesHz: readonly [number, number, number, number, number, number];
}

const KARAOKE_SONGS: readonly KaraokeSong[] = [
  { title: '안암의 밤 (6박자 떼창 ver.)', notesHz: [523.25, 587.33, 659.25, 783.99, 659.25, 1046.5] },
  { title: '종강을 향해 달려라', notesHz: [440.0, 523.25, 587.33, 659.25, 783.99, 880.0] },
  { title: '민족의 아리아 (코노 숏컷)', notesHz: [392.0, 493.88, 587.33, 659.25, 587.33, 783.99] },
];

const BOOK_QUOTES: readonly { readonly title: string; readonly author: string; readonly quote: string }[] = [
  {
    title: '안암의 오후 산책',
    author: '고대앞 독립출판',
    quote: '"서두르지 않아도 괜찮아. 언덕을 다 오르면 어느새 시야가 탁 트이니까."',
  },
  {
    title: '빵 굽는 시간의 철학',
    author: '안암책빵 서재',
    quote: '"갓 구운 소금빵의 온기는 마감 전날의 불안도 잠깐 녹여 준다."',
  },
  {
    title: '캠퍼스 도서관 야상곡',
    author: '북악산 문학선',
    quote: '"책장을 넘기는 작은 소리가 모이면 계절을 건너는 파도가 된다."',
  },
  {
    title: '청춘의 여백',
    author: '안암 문고',
    quote: '"완벽한 답안보다 중요한 건, 오늘 잠깐 숨 고르며 웃을 수 있는 여유다."',
  },
];

const MAJOR_SHELF_CARDS: Readonly<
  Record<
    string,
    {
      readonly shelfTitle: string;
      readonly dept: string;
      readonly entries: readonly { readonly book: string; readonly text: string }[];
    }
  >
> = {
  central_library: {
    shelfTitle: '중앙도서관 전공서적 서가',
    dept: '인문·경영·법학 서가',
    entries: [
      {
        book: '《민법총칙 1000쪽 요약집》',
        text: '요약집이 1000쪽이면 원본은 도대체 몇 쪽일까? 그래도 첫 장 "신의성실의 원칙"만은 모두 외운다.',
      },
      {
        book: '《재무관리와 커피의 상관관계》',
        text: '기말고사 전날 아메리카노 섭취량과 NPV 계산 속도는 비선형으로 급증하다 새벽 3시에 수렴한다.',
      },
      {
        book: '《서양철학사: 나는 생각한다 고로 졸리다》',
        text: '칸트도 순수이성비판을 쓰며 열람실 콘센트 자리를 먼저 찾았을 것이다.',
      },
    ],
  },
  science_library: {
    shelfTitle: '과학도서관 전공서적 서가',
    dept: '이공·컴퓨터·물리 서가',
    entries: [
      {
        book: '《열역학 제0법칙: 아이스 아메리카노의 열평형》',
        text: '과제를 미루는 동안 얼음은 엔트로피 최대 상태로 수렴한다. 미적분보다 빠른 건 얼음 녹는 속도다.',
      },
      {
        book: '《알고리즘 개론: 내 코드가 돌아가는 이유》',
        text: '어젯밤엔 안 되던 코드가 오늘 아침에 돌아간다면 절대 건드리지 말 것 — 전산학 제1공리.',
      },
      {
        book: '《유기화학 육각형 그리기 마스터》',
        text: '벤젠 고리를 컴퍼스 없이 정육각형으로 그리게 되면 이미 화학과 3학년이다.',
      },
    ],
  },
  hana_square: {
    shelfTitle: '하나스퀘어 전공 라운지 서가',
    dept: '공학·반도체·로봇 서가',
    entries: [
      {
        book: '《디지털 논리설계와 밤샘의 미학》',
        text: '0과 1의 세계는 단순하지만, 납땜이 떨어진 브레드보드는 양자역학보다 예측하기 어렵다.',
      },
      {
        book: '《로봇공학 입문: 바퀴가 자꾸 왼쪽으로 휘는 이유》',
        text: '시뮬레이션에선 완벽했는데 현실 바닥 마찰계수가 배신했다. 일단 테이프를 붙이자.',
      },
    ],
  },
  sk_future: {
    shelfTitle: 'SK미래관 미래융합 서가',
    dept: 'AI·데이터·융합 서가',
    entries: [
      {
        book: '《딥러닝 손실함수와 학점의 경사하강법》',
        text: '학습률이 너무 크면 발산하고 너무 작으면 종강이 먼저 온다. 적당한 휴식이 최고의 정규화다.',
      },
      {
        book: '《팀플 협상론: 카톡 1이 안 사라질 때》',
        text: '회의록을 가장 먼저 여는 사람이 발표자가 된다는 전설은 지금도 유효하다.',
      },
    ],
  },
  jeonggyeong: {
    shelfTitle: '상남정경관 전공서적 서가',
    dept: '정치외교·경제·통계·행정 서가',
    entries: [
      {
        book: '《미시경제학: 안암 밥집의 균형가격》',
        text: '단골 스탬프 3개로 20% 할인을 받으면 소비자잉여가 극대화된다. 이것이 진정한 합리적 선택!',
      },
      {
        book: '《통계학 입문: p-value 0.051의 비극》',
        text: '표본을 하나만 더 모았더라면… 유의수준 앞에서 정경대생은 오늘도 겸손해진다.',
      },
    ],
  },
};

const PIANO_APPLAUSE_LINES = [
  '👏 와, 피아노 진짜 잘 치신다!',
  '👏 앵콜! 과제 잠깐 멈추고 듣는 중!',
  '🎵 라운지가 콘서트홀 같네요~',
  '👏 브라보! 귀가 호강합니다!',
  '🎵 이 멜로디 너무 좋아요!',
  '👏 멋져요! 한 곡 더 쳐 주세요!',
] as const;

/** Safe procedural synth for coin karaoke melody & beat hit feedback (headless-safe). */
export class KaraokeSynth {
  private ctx: SynthAudioContext | null;
  private readonly ownCtx: boolean;

  constructor(injected?: SynthAudioContext | null) {
    this.ctx = injected ?? null;
    this.ownCtx = injected === undefined;
  }

  private ensure(): SynthAudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void Promise.resolve(this.ctx.resume()).catch(() => {});
      return this.ctx;
    }
    if (!this.ownCtx || typeof AudioContext === 'undefined') return null;
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      return this.ctx;
    } catch {
      return null;
    }
  }

  note(hz: number, durationS = 0.42, gain = 0.2): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const f = safePositive(hz, 440, 80, 4800);
    const dur = safePositive(durationS, 0.35, 0.05, 2.0);
    const vol = safePositive(gain, 0.18, 0.01, 0.6);
    const t0 = safeTime(ctx.currentTime, 0.002);
    const t1 = safeTime(t0, dur);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(safeFinite(f, 440, 80, 4800), t0);
    osc.frequency.exponentialRampToValueAtTime(safePositive(f * 1.005, 442, 80, 5000), t1);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(MIN_EXP_VALUE, t1);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(safeTime(t1, 0.015));
  }

  grade(result: BeatGrade): void {
    if (result === 'perfect') {
      this.note(880, 0.14, 0.22);
    } else if (result === 'good') {
      this.note(659.25, 0.12, 0.16);
    } else {
      this.note(185, 0.15, 0.14);
    }
  }

  dispose(): void {
    if (this.ownCtx && this.ctx) {
      void Promise.resolve(this.ctx.close()).catch(() => {});
    }
    this.ctx = null;
  }
}

export type IndoorSpotKind =
  | 'hospital_kiosk'
  | 'pharmacy'
  | 'beophu_cafe_order'
  | 'beophu_cafe_seat'
  | 'beophu_diner_order'
  | 'beophu_diner_seat'
  | 'karaoke'
  | 'bakery_book'
  | 'bakery_bread'
  | 'anam_shop'
  | 'major_shelf';

export interface ResolvedIndoorSpot {
  readonly id: string;
  readonly placeId: string;
  readonly kind: IndoorSpotKind;
  readonly title: string;
  readonly verb: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly shopId?: AnamShopId;
  readonly basePrice?: number;
  readonly markerKind: Marker['kind'];
}

interface PianoListener {
  readonly pedId: EntityId;
  readonly borrowedFromSim: boolean;
  readonly baseYaw: number;
  remainingS: number;
  phase: number;
}

export interface IndoorSpotsSnapshot {
  readonly resolvedCount: number;
  readonly spotIds: readonly string[];
  readonly shieldS: number;
  readonly focusS: number;
  readonly stressReliefS: number;
  readonly karaoke: KaraokeState;
  readonly karaokeBest: number;
  readonly karaokePlays: number;
  readonly card: KnowledgeCard | null;
  readonly pianoReactingIds: readonly EntityId[];
}

function findAnchor(place: PlaceDefinition, ids: readonly string[]): Anchor | null {
  for (const id of ids) {
    const a = place.anchors.find((q) => q.id === id);
    if (a) return a;
  }
  return null;
}

function lerpAnchor(a: Anchor, b: Anchor, t: number): { x: number; y: number; z: number } {
  return {
    x: a.position.x + (b.position.x - a.position.x) * t,
    y: a.position.y,
    z: a.position.z + (b.position.z - a.position.z) * t,
  };
}

/**
 * Expanded Wave 2 + existing indoor spots, 6-beat coin karaoke rhythm minigame,
 * pharmacy 60s protective shield, campus major bookshelves, and 12m grand piano NPC audience reaction.
 */
export class IndoorSpotsManager {
  private readonly s: Services;
  private readonly rng: () => number;
  private readonly regular: RegularBook;
  private readonly bubbles: BubbleEmitter;
  private readonly synth: KaraokeSynth;
  private game: Game | null = null;
  private offCue: (() => void) | null = null;

  private spots: ResolvedIndoorSpot[] = [];
  private lastPlaceSig = '';
  private restCooldownS = 0;

  // Player buffs managed by indoor spots
  shieldS = 0;
  focusS = 0;
  stressReliefS = 0;

  // Knowledge / Book Quote card
  private card: { title: string; subtitle: string; body: string; buffLine: string; remainingS: number } | null = null;
  private quoteCursor = 0;
  private shelfCursor = 0;

  // Karaoke 6-beat state
  private karaokeActive = false;
  private karaokeSongIdx = 0;
  private karaokeSong: KaraokeSong = KARAOKE_SONGS[0]!;
  private karaokeElapsedS = 0;
  private karaokeLastBeatNoted = -1;
  private karaokeHits: (BeatGrade | null)[] = [];
  private karaokeRawPts = 0;
  private karaokeLastGrade: BeatGrade | null = null;
  private karaokeLastFlash: string | null = null;
  private karaokeBest = 0;
  private karaokePlays = 0;

  // Piano 12m NPC reaction state
  private readonly pianoListeners = new Map<EntityId, PianoListener>();
  private pendingPianoAt: { x: number; y: number; z: number } | null = null;
  private readonly nearPeds: EntityId[] = [];

  constructor(
    s: Services,
    rng: () => number,
    regular: RegularBook,
    bubbles: BubbleEmitter,
    synth?: KaraokeSynth,
  ) {
    this.s = s;
    this.rng = rng;
    this.regular = regular;
    this.bubbles = bubbles;
    this.synth = synth ?? new KaraokeSynth();
  }

  init(): void {
    if (!this.offCue) {
      this.offCue = onCue((c) => {
        if (c === 'piano') {
          const me = this.s.entities.get(this.s.entities.playerId);
          if (me) this.triggerPianoReaction(me.position);
        }
      });
    }
    this.refreshSpots();
  }

  attachGame(game: Game | null): void {
    this.game = game;
    if (game) {
      this.loadFromProgress(game.g.progress);
    }
  }

  loadFromProgress(progress: Readonly<Record<string, number>>): void {
    const best = progress[KARAOKE_BEST_SAVE_KEY];
    this.karaokeBest = typeof best === 'number' && Number.isFinite(best) && best >= 0 ? Math.floor(best) : 0;
    const plays = progress[KARAOKE_PLAYS_SAVE_KEY];
    this.karaokePlays = typeof plays === 'number' && Number.isFinite(plays) && plays >= 0 ? Math.floor(plays) : 0;
  }

  get isKaraokeActive(): boolean {
    return this.karaokeActive;
  }

  get activeCard(): KnowledgeCard | null {
    return this.card;
  }

  dismissCard(): void {
    this.card = null;
  }

  karaokeState(): KaraokeState {
    const beatIndex = this.karaokeActive
      ? clamp(Math.floor(this.karaokeElapsedS / KARAOKE_BEAT_DURATION_S), 0, KARAOKE_BEATS - 1)
      : 0;
    const beatPhase = this.karaokeActive
      ? clamp((this.karaokeElapsedS - beatIndex * KARAOKE_BEAT_DURATION_S) / KARAOKE_BEAT_DURATION_S, 0, 1)
      : 0;
    const score = Math.min(100, Math.round((this.karaokeRawPts / (KARAOKE_BEATS * 20)) * 100));
    return {
      active: this.karaokeActive,
      songTitle: this.karaokeSong.title,
      totalBeats: KARAOKE_BEATS,
      beatIndex,
      beatPhase,
      score,
      hits: [...this.karaokeHits],
      lastGrade: this.karaokeLastGrade,
      lastFlash: this.karaokeLastFlash,
    };
  }

  snapshot(): IndoorSpotsSnapshot {
    return {
      resolvedCount: this.spots.length,
      spotIds: this.spots.map((q) => q.id),
      shieldS: this.shieldS,
      focusS: this.focusS,
      stressReliefS: this.stressReliefS,
      karaoke: this.karaokeState(),
      karaokeBest: this.karaokeBest,
      karaokePlays: this.karaokePlays,
      card: this.card ? { ...this.card } : null,
      pianoReactingIds: [...this.pianoListeners.keys()],
    };
  }

  resolvedSpots(): readonly ResolvedIndoorSpot[] {
    this.refreshSpots();
    return this.spots;
  }

  /** Re-resolve indoor spots whenever registered places change. Only loaded places activate their spots. */
  refreshSpots(): void {
    const all = this.s.places.all();
    const sig = all.map((p) => p.id).join('|');
    if (sig === this.lastPlaceSig) return;
    this.lastPlaceSig = sig;
    const out: ResolvedIndoorSpot[] = [];

    // 1. 안암병원 아트리움 (hospital_district.atrium) — 로비 접수 키오스크
    const atrium = this.s.places.get('hospital_district.atrium');
    if (atrium) {
      const a = findAnchor(atrium, ['desk', 'waiting', 'front']);
      const pos = a?.position ?? atrium.center;
      out.push({
        id: 'ni:hospital.kiosk',
        placeId: atrium.id,
        kind: 'hospital_kiosk',
        title: '안암병원 접수 키오스크',
        verb: '건강검진 상태 체크',
        x: pos.x,
        y: pos.y,
        z: pos.z,
        radius: 2.3,
        markerKind: 'kiosk',
      });
    }

    // 2. 고대약국 (hospital_district.pharmacies) — 피로회복제/비타민 ₩2,500
    const pharm = this.s.places.get('hospital_district.pharmacies');
    if (pharm) {
      const a = findAnchor(pharm, ['counter', 'front']);
      const pos = a?.position ?? pharm.center;
      out.push({
        id: 'ni:hospital.pharmacy',
        placeId: pharm.id,
        kind: 'pharmacy',
        title: '고대약국 카운터',
        verb: '피로회복제·비타민 구매',
        x: pos.x,
        y: pos.y,
        z: pos.z,
        radius: 2.3,
        shopId: 'pharmacy',
        basePrice: 2500,
        markerKind: 'shop',
      });
    }

    // 3. 법후 카페 (beophu_cafe) — 아메리카노 주문 + 테이블 착석 회복
    const cafe = this.s.places.get('beophu_cafe');
    if (cafe) {
      const counter = findAnchor(cafe, ['beophu_cafe.counter', 'counter']);
      const deck = findAnchor(cafe, ['beophu_cafe.deck', 'deck', 'beophu_cafe.door', 'door']);
      const cPos = counter?.position ?? cafe.center;
      out.push({
        id: 'ni:beophu_cafe.order',
        placeId: cafe.id,
        kind: 'beophu_cafe_order',
        title: '카페 법후 카운터',
        verb: '아메리카노 주문',
        x: cPos.x,
        y: cPos.y,
        z: cPos.z,
        radius: 2.2,
        shopId: 'beophu_cafe',
        basePrice: 2500,
        markerKind: 'shop',
      });
      const seatPos = counter && deck ? lerpAnchor(counter, deck, 0.45) : { x: cPos.x + 2.2, y: cPos.y, z: cPos.z - 2.2 };
      out.push({
        id: 'ni:beophu_cafe.seat',
        placeId: cafe.id,
        kind: 'beophu_cafe_seat',
        title: '카페 법후 창가 테이블',
        verb: '테이블 착석 회복',
        x: seatPos.x,
        y: seatPos.y,
        z: seatPos.z,
        radius: 2.0,
        markerKind: 'activity',
      });
    }

    // 4. 법후 백반식당 (beophu_diner) — 백반 주문 + 테이블 착석 회복
    const diner = this.s.places.get('beophu_diner');
    if (diner) {
      const counter = findAnchor(diner, ['beophu_diner.counter', 'counter']);
      const door = findAnchor(diner, ['beophu_diner.door', 'door']);
      const cPos = counter?.position ?? diner.center;
      out.push({
        id: 'ni:beophu_diner.order',
        placeId: diner.id,
        kind: 'beophu_diner_order',
        title: '법후식당 카운터',
        verb: '집밥 백반 주문',
        x: cPos.x,
        y: cPos.y,
        z: cPos.z,
        radius: 2.2,
        shopId: 'beophu_diner',
        basePrice: 6000,
        markerKind: 'shop',
      });
      const seatPos = counter && door ? lerpAnchor(counter, door, 0.42) : { x: cPos.x - 1.8, y: cPos.y, z: cPos.z - 2.2 };
      out.push({
        id: 'ni:beophu_diner.seat',
        placeId: diner.id,
        kind: 'beophu_diner_seat',
        title: '법후식당 식탁',
        verb: '테이블 착석 회복',
        x: seatPos.x,
        y: seatPos.y,
        z: seatPos.z,
        radius: 2.0,
        markerKind: 'activity',
      });
    }

    // 5. 안암앞 코인노래연습장 (chamsari_karaoke) — ₩500 1곡 6박자 리듬
    const karaoke = this.s.places.get('chamsari_karaoke');
    if (karaoke) {
      const booth = findAnchor(karaoke, ['chamsari_karaoke.booth', 'booth', 'chamsari_karaoke.counter', 'counter']);
      const pos = booth?.position ?? karaoke.center;
      out.push({
        id: 'ni:chamsari_karaoke.booth',
        placeId: karaoke.id,
        kind: 'karaoke',
        title: '닥터브이 코인노래방 부스',
        verb: '1곡 부르기',
        x: pos.x,
        y: pos.y,
        z: pos.z,
        radius: 2.4,
        shopId: 'chamsari_karaoke',
        basePrice: 500,
        markerKind: 'activity',
      });
    }

    // 6. 안암책빵 (anam_bakery) — 오늘의 책 한 구절 읽기 + 갓 구운 빵 구매
    const bakery = this.s.places.get('anam_bakery');
    if (bakery) {
      const win = findAnchor(bakery, ['anam_bakery.window', 'window']);
      const counter = findAnchor(bakery, ['anam_bakery.counter', 'counter']);
      const bPos = win?.position ?? { x: bakery.center.x + 1.5, y: bakery.center.y, z: bakery.center.z - 1.5 };
      const cPos = counter?.position ?? bakery.center;
      out.push({
        id: 'ni:anam_bakery.book',
        placeId: bakery.id,
        kind: 'bakery_book',
        title: '안암책빵 오늘의 서재',
        verb: '오늘의 책 한 구절 읽기',
        x: bPos.x,
        y: bPos.y,
        z: bPos.z,
        radius: 2.2,
        markerKind: 'activity',
      });
      out.push({
        id: 'ni:anam_bakery.bread',
        placeId: bakery.id,
        kind: 'bakery_bread',
        title: '안암책빵 베이커리 카운터',
        verb: '갓 구운 소금빵 구매',
        x: cPos.x,
        y: cPos.y,
        z: cPos.z,
        radius: 2.2,
        shopId: 'anam_bakery',
        basePrice: 3000,
        markerKind: 'shop',
      });
    }

    // 7. 기존 anam_interiors 상가 (CU 고대점 / 와플앨리 / 팡이네분식) — 단골 스탬프 연동
    const anamShops: readonly { placeId: string; shopId: AnamShopId; anchor: string; title: string; verb: string; price: number }[] = [
      { placeId: 'shop_cu', shopId: 'shop_cu', anchor: 'shop_cu.till', title: 'CU 고대점 계산대', verb: '삼각김밥·우유 구매', price: 2500 },
      { placeId: 'shop_waffle', shopId: 'shop_waffle', anchor: 'shop_waffle.counter', title: '와플앨리 카운터', verb: '생크림 와플 구매', price: 3500 },
      { placeId: 'shop_bunsik', shopId: 'shop_bunsik', anchor: 'shop_bunsik.hall', title: '팡이네분식 카운터', verb: '떡볶이·순대 주문', price: 4500 },
    ];
    for (const sh of anamShops) {
      const place = this.s.places.get(sh.placeId);
      if (!place) continue;
      const a = findAnchor(place, [sh.anchor, 'counter', 'till', 'hall']);
      const pos = a?.position ?? place.center;
      out.push({
        id: `ni:${sh.shopId}.order`,
        placeId: place.id,
        kind: 'anam_shop',
        title: sh.title,
        verb: sh.verb,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        radius: 2.2,
        shopId: sh.shopId,
        basePrice: sh.price,
        markerKind: 'shop',
      });
    }

    // 8. 기존 도서관·하나스퀘어·SK미래관·정경관 보강 — 전공서적 서가 열람
    const shelfSpecs: readonly { placeId: string; anchors: readonly string[]; fallbackLocal?: readonly [number, number, number] }[] = [
      { placeId: 'central_library', anchors: ['lounge', 'desk'], fallbackLocal: [14.5, 0, -11.5] },
      { placeId: 'science_library', anchors: ['library.gallery', 'library.stacks'], fallbackLocal: [32, 9.8, 12] },
      { placeId: 'hana_square', anchors: ['hana.atrium'], fallbackLocal: [-30, 2.2, -38] },
      { placeId: 'sk_future', anchors: ['sk_future.atrium'], fallbackLocal: [4, 0, -24] },
      { placeId: 'jeonggyeong', anchors: ['lobby'], fallbackLocal: [-2.2, 0, -7.4] },
    ];
    for (const spec of shelfSpecs) {
      const place = this.s.places.get(spec.placeId);
      if (!place) continue;
      const meta = MAJOR_SHELF_CARDS[spec.placeId];
      if (!meta) continue;
      let pos: { x: number; y: number; z: number } | null = null;
      const a = findAnchor(place, spec.anchors);
      if (a) {
        pos = a.position;
      } else if (spec.fallbackLocal && PLACES[spec.placeId]) {
        const frame = frameOf(place, PLACES[spec.placeId]!.ref);
        if (frame) {
          const [gx, gz] = inFrame(frame, spec.fallbackLocal[0], spec.fallbackLocal[2]);
          pos = { x: gx, y: frame.y + spec.fallbackLocal[1], z: gz };
        }
      }
      pos ??= place.center;
      out.push({
        id: `ni:${spec.placeId}.major_shelf`,
        placeId: place.id,
        kind: 'major_shelf',
        title: meta.shelfTitle,
        verb: '전공서적 서가 열람',
        x: pos.x,
        y: pos.y,
        z: pos.z,
        radius: 2.3,
        markerKind: 'activity',
      });
    }

    this.spots = out;
  }

  /** Provide hints for NPC [2] 길/소문 묻기. */
  listHints(): readonly { readonly label: string; readonly kind: 'mission' | 'shop' | 'indoor'; readonly x: number; readonly z: number }[] {
    this.refreshSpots();
    return this.spots.map((q) => ({
      label: q.title,
      kind: q.shopId ? 'shop' : 'indoor',
      x: q.x,
      z: q.z,
    }));
  }

  /** Offer nearby indoor spots to Game.sandbox.offers(). */
  offers(free: boolean): { markers: Marker[]; actions: Interactable[] } {
    this.refreshSpots();
    const me = this.s.entities.get(this.s.entities.playerId);
    if (!me || !free) return { markers: [], actions: [] };

    const markers: Marker[] = [];
    const actions: Interactable[] = [];
    for (const spot of this.spots) {
      const d = dist2D(me.position.x, me.position.z, spot.x, spot.z);
      if (d > SPOT_VISIBLE_M || Math.abs(me.position.y - spot.y) > FLOOR_TOLERANCE_M) continue;
      markers.push({ id: spot.id, kind: spot.markerKind, at: [spot.x, spot.z], label: spot.title });
      actions.push({
        id: spot.id,
        at: [spot.x, spot.z],
        radius: spot.radius,
        text: () => {
          if (this.restCooldownS > 0 || this.karaokeActive) return null;
          if (spot.shopId && spot.basePrice !== undefined) {
            const finalPrice = this.regular.priceFor(spot.basePrice, spot.shopId);
            const tag = this.regular.isRegular(spot.shopId) ? ' (단골 20%↓)' : '';
            return `${spot.verb} ${formatWon(finalPrice)}${tag}`;
          }
          return spot.verb;
        },
        act: () => {
          this.interactSpot(spot.id);
        },
      });
    }
    return { markers, actions };
  }

  private currentMoney(): number {
    return this.game ? this.game.g.money : this.s.hud.money;
  }

  private spend(amount: number, reason: string): boolean {
    if (this.currentMoney() < amount) return false;
    if (this.game) {
      this.game.pay(-amount, reason);
    } else {
      this.s.hud.money = Math.max(0, this.s.hud.money - amount);
      this.s.events.emit('money.changed', { delta: -amount, balance: this.s.hud.money, reason });
    }
    return true;
  }

  private healPlayer(delta: number, full = false): void {
    const me = this.s.entities.get(this.s.entities.playerId);
    if (!me) return;
    const target = full ? me.maxHealth : Math.min(me.maxHealth, me.health + delta);
    this.s.entities.mutate(me.id, me.authority, (e) => {
      e.health = target;
    });
  }

  private grantStamina(seconds: number): void {
    if (this.game) {
      this.game.sandbox.eats.coffeeS = Math.max(this.game.sandbox.eats.coffeeS, seconds);
    } else {
      this.s.hud.stamina = 1;
    }
  }

  private persistAllProgress(): void {
    const patch: Record<string, number> = {};
    this.regular.writeToProgress(patch);
    if (this.karaokeBest > 0) patch[KARAOKE_BEST_SAVE_KEY] = this.karaokeBest;
    if (this.karaokePlays > 0) patch[KARAOKE_PLAYS_SAVE_KEY] = this.karaokePlays;

    if (this.game) {
      Object.assign(this.game.g.progress, patch);
      this.game.save();
    } else if (Object.keys(patch).length > 0) {
      mergeProgressIntoSave(this.s.save, patch, this.s.environment.clockMinutes);
    }
  }

  private announceShopVisit(shopId: AnamShopId): { stamps: number; isRegular: boolean; justPromoted: boolean; ownerLine: string } {
    const res = this.regular.recordVisit(shopId, this.game?.g.progress);
    this.persistAllProgress();
    const meta = SHOP_CATALOG[shopId];
    if (this.game) {
      this.game.voice.quip(meta.ownerTitle, res.ownerLine, 2);
      if (res.justPromoted) {
        this.game.voice.toast(`${meta.name} 단골 승급!`, '스탬프 3회 달성 · 다음 이용부터 20% 할인', 'good', 6);
      }
    }
    return res;
  }

  /** Execute an indoor spot interaction by spot ID (also directly callable by tests). */
  interactSpot(spotId: string): { ok: boolean; reason?: string; pricePaid?: number; regular?: boolean } {
    this.refreshSpots();
    const spot = this.spots.find((q) => q.id === spotId);
    if (!spot) return { ok: false, reason: 'not_found' };
    if (this.karaokeActive) return { ok: false, reason: 'busy' };

    const me = this.s.entities.get(this.s.entities.playerId);
    if (!me) return { ok: false, reason: 'no_player' };

    this.restCooldownS = 0.7;
    const motion = interactionsOf(this.s);
    if (spot.kind === 'beophu_cafe_seat' || spot.kind === 'beophu_diner_seat') motion?.play('benchSit', spot.x, spot.z);
    else if (spot.kind === 'bakery_book' || spot.kind === 'major_shelf') motion?.play('inspectPickup', spot.x, spot.z, 'plaque');
    else if (spot.kind === 'hospital_kiosk' || spot.kind === 'karaoke') motion?.play('kioskUse', spot.x, spot.z);
    else motion?.play('talk', spot.x, spot.z);

    switch (spot.kind) {
      case 'hospital_kiosk': {
        const hp = Math.round(me.health);
        const staminaPct = Math.round(this.s.hud.stamina * 100);
        const visits = this.game?.g.progress.treatments ?? 0;
        const shieldText = this.shieldS > 0 ? `보호막 ${Math.ceil(this.shieldS)}초 활성` : '보호막 미적용';
        const verdict =
          hp >= 90
            ? '최상 컨디션입니다! 지금처럼 건강을 유지하세요.'
            : hp >= 60
              ? '가벼운 피로가 보입니다. 약국 비타민이나 휴식을 권합니다.'
              : '체력이 많이 떨어져 있어요! 고대약국 피로회복제를 추천합니다.';
        if (hp < me.maxHealth) this.healPlayer(15, false);
        this.card = {
          title: '안암병원 건강검진 리포트',
          subtitle: `메디컴플렉스 키오스크 · 응급실 방문 ${visits}회`,
          body: `체력 ${hp}/100 · 스태미나 ${staminaPct}% · ${shieldText}. ${verdict}`,
          buffLine: hp < me.maxHealth ? '간단 응급 처치: 체력 +15 회복' : '건강 상태 양호 확인 완료',
          remainingS: 6.5,
        };
        cue('receipt');
        this.game?.voice.toast('건강검진 완료', `체력 ${hp}/100 · ${shieldText}`, 'info', 5);
        return { ok: true, pricePaid: 0 };
      }

      case 'pharmacy': {
        const shopId = spot.shopId!;
        const price = this.regular.priceFor(spot.basePrice!, shopId);
        if (!this.spend(price, 'pharmacy')) {
          cue('error');
          this.game?.voice.toast('잔액 부족', `고대약국 피로회복제 (${formatWon(price)} 필요)`, 'bad', 3.5);
          return { ok: false, reason: 'poor' };
        }
        this.healPlayer(100, true);
        this.grantStamina(PHARMACY_SHIELD_S);
        this.shieldS = PHARMACY_SHIELD_S;
        if (this.game) this.game.body.guard = true;
        const visit = this.announceShopVisit(shopId);
        cue('relief');
        this.game?.voice.toast(
          '고대약국 피로회복제·비타민',
          `체력·스태미나 완전 회복 + ${PHARMACY_SHIELD_S}초 보호막 (${formatWon(price)})`,
          'good',
          5.5,
        );
        return { ok: true, pricePaid: price, regular: visit.isRegular };
      }

      case 'beophu_cafe_order': {
        const shopId = spot.shopId!;
        const price = this.regular.priceFor(spot.basePrice!, shopId);
        if (!this.spend(price, 'beophu_cafe')) {
          cue('error');
          this.game?.voice.toast('잔액 부족', `아메리카노 (${formatWon(price)} 필요)`, 'bad', 3.5);
          return { ok: false, reason: 'poor' };
        }
        this.healPlayer(15, false);
        this.grantStamina(90);
        const visit = this.announceShopVisit(shopId);
        cue('coffee');
        this.game?.voice.toast('카페 법후 아메리카노', `스태미나 부스트 90초 · 체력 +15 (${formatWon(price)})`, 'good', 5);
        return { ok: true, pricePaid: price, regular: visit.isRegular };
      }

      case 'beophu_cafe_seat': {
        this.healPlayer(25, false);
        this.grantStamina(30);
        cue('relief');
        this.game?.voice.toast('카페 법후 테이블 휴식', '조용한 법후 골목 풍경을 보며 체력 +25 회복', 'good', 4.5);
        return { ok: true, pricePaid: 0 };
      }

      case 'beophu_diner_order': {
        const shopId = spot.shopId!;
        const price = this.regular.priceFor(spot.basePrice!, shopId);
        if (!this.spend(price, 'beophu_diner')) {
          cue('error');
          this.game?.voice.toast('잔액 부족', `집밥 백반 (${formatWon(price)} 필요)`, 'bad', 3.5);
          return { ok: false, reason: 'poor' };
        }
        this.healPlayer(100, true);
        if (this.game) {
          this.game.body.strongS = 60;
          this.game.body.guard = true;
        }
        const visit = this.announceShopVisit(shopId);
        cue('receipt');
        this.game?.voice.toast('법후식당 집밥 백반', `체력 완전 회복 · 60초 밀치기 강화 (${formatWon(price)})`, 'good', 5);
        return { ok: true, pricePaid: price, regular: visit.isRegular };
      }

      case 'beophu_diner_seat': {
        this.healPlayer(30, false);
        cue('relief');
        this.game?.voice.toast('법후식당 테이블 착석', '따끈한 보리차 한 잔으로 체력 +30 회복', 'good', 4.5);
        return { ok: true, pricePaid: 0 };
      }

      case 'karaoke': {
        const shopId = spot.shopId!;
        const price = this.regular.priceFor(spot.basePrice!, shopId);
        if (!this.spend(price, 'karaoke')) {
          cue('error');
          this.game?.voice.toast('잔액 부족', `코인노래방 1곡 (${formatWon(price)} 필요)`, 'bad', 3.5);
          return { ok: false, reason: 'poor' };
        }
        this.startKaraokeSession();
        return { ok: true, pricePaid: price, regular: this.regular.isRegular(shopId) };
      }

      case 'bakery_book': {
        const pick = BOOK_QUOTES[this.quoteCursor++ % BOOK_QUOTES.length]!;
        this.focusS = FOCUS_BUFF_S;
        this.grantStamina(35);
        this.card = {
          title: `안암책빵 · 오늘의 책 한 구절`,
          subtitle: `${pick.title} — ${pick.author}`,
          body: pick.quote,
          buffLine: `집중 버프 ${FOCUS_BUFF_S}초 · 스태미나 회복`,
          remainingS: 7.0,
        };
        cue('page');
        this.game?.voice.toast('오늘의 책 한 구절', `${pick.title} · 집중 버프 ${FOCUS_BUFF_S}초`, 'info', 5);
        return { ok: true, pricePaid: 0 };
      }

      case 'bakery_bread': {
        const shopId = spot.shopId!;
        const price = this.regular.priceFor(spot.basePrice!, shopId);
        if (!this.spend(price, 'anam_bakery')) {
          cue('error');
          this.game?.voice.toast('잔액 부족', `갓 구운 소금빵 (${formatWon(price)} 필요)`, 'bad', 3.5);
          return { ok: false, reason: 'poor' };
        }
        this.healPlayer(50, false);
        this.grantStamina(45);
        const visit = this.announceShopVisit(shopId);
        cue('receipt');
        this.game?.voice.toast('안암책빵 갓 구운 빵', `체력 +50 · 스태미나 회복 (${formatWon(price)})`, 'good', 5);
        return { ok: true, pricePaid: price, regular: visit.isRegular };
      }

      case 'anam_shop': {
        const shopId = spot.shopId!;
        const price = this.regular.priceFor(spot.basePrice!, shopId);
        if (!this.spend(price, shopId)) {
          cue('error');
          this.game?.voice.toast('잔액 부족', `${spot.title} (${formatWon(price)} 필요)`, 'bad', 3.5);
          return { ok: false, reason: 'poor' };
        }
        const healAmount = shopId === 'shop_bunsik' ? 65 : shopId === 'shop_waffle' ? 45 : 35;
        this.healPlayer(healAmount, false);
        this.grantStamina(40);
        if (shopId === 'shop_bunsik' && this.game) this.game.body.strongS = 45;
        const visit = this.announceShopVisit(shopId);
        cue('receipt');
        this.game?.voice.toast(spot.title, `체력 +${healAmount} 회복 (${formatWon(price)})`, 'good', 4.5);
        return { ok: true, pricePaid: price, regular: visit.isRegular };
      }

      case 'major_shelf': {
        const meta = MAJOR_SHELF_CARDS[spot.placeId];
        if (!meta) return { ok: false, reason: 'no_meta' };
        const entry = meta.entries[this.shelfCursor++ % meta.entries.length]!;
        this.focusS = FOCUS_BUFF_S;
        this.grantStamina(40);
        this.card = {
          title: meta.shelfTitle,
          subtitle: `${meta.dept} · ${entry.book}`,
          body: entry.text,
          buffLine: `전공 집중 버프 ${FOCUS_BUFF_S}초 활성`,
          remainingS: 7.0,
        };
        cue('page');
        this.game?.voice.toast(meta.shelfTitle, `${entry.book} · 집중 버프 ${FOCUS_BUFF_S}초`, 'info', 5);
        return { ok: true, pricePaid: 0 };
      }
    }
  }

  // ---- Coin Karaoke 6-beat timing rhythm mini-interaction

  private startKaraokeSession(): void {
    this.karaokeSong = KARAOKE_SONGS[this.karaokeSongIdx++ % KARAOKE_SONGS.length]!;
    this.karaokeActive = true;
    this.karaokeElapsedS = 0;
    this.karaokeLastBeatNoted = -1;
    this.karaokeHits = Array.from({ length: KARAOKE_BEATS }, () => null);
    this.karaokeRawPts = 0;
    this.karaokeLastGrade = null;
    this.karaokeLastFlash = '박자에 맞춰 [Space / E]!';
    cue('open');
  }

  /** Judge player beat input during the 6-beat karaoke session. */
  hitKaraokeBeat(): BeatGrade | null {
    if (!this.karaokeActive) return null;
    const beatIdx = clamp(Math.floor(this.karaokeElapsedS / KARAOKE_BEAT_DURATION_S), 0, KARAOKE_BEATS - 1);
    if (this.karaokeHits[beatIdx] !== null) return null;

    const targetCenterS = (beatIdx + 0.5) * KARAOKE_BEAT_DURATION_S;
    const deltaS = Math.abs(this.karaokeElapsedS - targetCenterS);
    let grade: BeatGrade;
    let pts: number;
    let flash: string;
    if (deltaS <= KARAOKE_PERFECT_WINDOW_S) {
      grade = 'perfect';
      pts = 20;
      flash = 'PERFECT! 🎤✨';
    } else if (deltaS <= KARAOKE_GOOD_WINDOW_S) {
      grade = 'good';
      pts = 12;
      flash = 'GOOD! 🎵';
    } else {
      grade = 'miss';
      pts = 0;
      flash = 'MISS… 박자가 어긋났어요';
    }

    this.karaokeHits[beatIdx] = grade;
    this.karaokeRawPts += pts;
    this.karaokeLastGrade = grade;
    this.karaokeLastFlash = flash;
    this.synth.grade(grade);
    cue(grade === 'miss' ? 'miss' : 'press');
    return grade;
  }

  cancelKaraoke(): void {
    if (!this.karaokeActive) return;
    this.karaokeActive = false;
    this.karaokeLastFlash = null;
    cue('back');
  }

  private finishKaraokeSession(): void {
    this.karaokeActive = false;
    const finalScore = Math.min(100, Math.round((this.karaokeRawPts / (KARAOKE_BEATS * 20)) * 100));
    const isNewBest = finalScore > this.karaokeBest;
    if (isNewBest) this.karaokeBest = finalScore;
    this.karaokePlays += 1;

    this.stressReliefS = STRESS_RELIEF_S;
    this.healPlayer(30, false);
    this.grantStamina(45);
    if (this.game && this.game.warning.points > 0) {
      this.game.warning.reset(Math.max(0, this.game.warning.points - 5));
    }
    this.announceShopVisit('chamsari_karaoke');
    cue('stamp');
    const bestNote = isNewBest ? ' · 최고 기록 갱신!' : ` · 최고 ${this.karaokeBest}점`;
    this.game?.voice.toast(
      `코노 완창 ${finalScore}점!`,
      `스트레스 해소 버프 ${STRESS_RELIEF_S}초 · 체력 +30${bestNote}`,
      finalScore >= 60 ? 'good' : 'info',
      6,
    );
  }

  // ---- Grand piano 12m NPC reaction

  /** Trigger nearby 12m NPCs to pause, turn toward the piano, nod gently, and show applause bubbles. */
  triggerPianoReaction(at: { x: number; y: number; z: number }): number {
    this.pendingPianoAt = { x: at.x, y: at.y, z: at.z };
    return this.processPianoReaction();
  }

  private processPianoReaction(): number {
    const at = this.pendingPianoAt;
    if (!at) return 0;
    this.pendingPianoAt = null;

    this.s.entities.query(at.x, at.z, PIANO_REACT_RADIUS_M, [EntityKind.Ped], this.nearPeds);
    let count = 0;

    for (let i = 0; i < this.nearPeds.length && count < PIANO_MAX_AUDIENCE; i++) {
      const id = this.nearPeds[i]!;
      const e = this.s.entities.get(id);
      if (!e || e.downedS > 0 || e.tags.has('hostile') || e.tags.has('mission') || e.tags.has('event')) continue;
      if (Math.abs(e.position.y - at.y) > 3.2) continue;

      let borrowedFromSim = false;
      const existing = this.pianoListeners.get(id);
      if (existing) {
        borrowedFromSim = existing.borrowedFromSim;
      } else if (e.authority === 'sim' && indexOf(id) < SIM_INDEX_LIMIT) {
        try {
          this.s.sim.takeover(id);
          this.s.entities.setAuthority(id, 'script');
          borrowedFromSim = true;
        } catch {
          borrowedFromSim = false;
        }
      }

      const faceYaw = yawOf(at.x - e.position.x, at.z - e.position.z);
      this.pianoListeners.set(id, {
        pedId: id,
        borrowedFromSim,
        baseYaw: faceYaw,
        remainingS: PIANO_REACT_DURATION_S,
        phase: count * 0.9,
      });

      const line = pickDet(PIANO_APPLAUSE_LINES, this.rng);
      this.bubbles.show(`piano:${id}`, id, '관객', line, 4.0, 'piano', 1.95);
      count++;
    }
    return count;
  }

  private releasePianoListener(l: PianoListener): void {
    this.pianoListeners.delete(l.pedId);
    if (l.borrowedFromSim) {
      const e = this.s.entities.get(l.pedId);
      if (e && e.authority === 'script') {
        this.s.entities.setAuthority(l.pedId, 'sim');
        try {
          this.s.sim.release(l.pedId);
        } catch {
          // Sim may have despawned or reset.
        }
      }
    }
  }

  /** Absorb damage while the 60s pharmacy protective shield is active. */
  onPlayerDamaged(amount: number): boolean {
    if (this.shieldS <= 0 || amount <= 0) return false;
    const me = this.s.entities.get(this.s.entities.playerId);
    if (!me) return false;
    this.s.entities.mutate(me.id, me.authority, (e) => {
      e.health = Math.min(e.maxHealth, e.health + amount);
    });
    this.game?.voice.quip('고대약국 보호막', `피로회복제 보호막이 피해(${Math.round(amount)})를 막아 냈습니다!`, 4);
    return true;
  }

  tick(dt: number, free: boolean): void {
    this.refreshSpots();
    this.restCooldownS = Math.max(0, this.restCooldownS - dt);
    this.shieldS = Math.max(0, this.shieldS - dt);
    this.focusS = Math.max(0, this.focusS - dt);
    this.stressReliefS = Math.max(0, this.stressReliefS - dt);

    if (this.card) {
      this.card.remainingS -= dt;
      if (this.card.remainingS <= 0) this.card = null;
    }

    // Update karaoke 6-beat timeline
    if (this.karaokeActive) {
      if (!free || this.s.hud.screen !== 'playing') {
        this.cancelKaraoke();
      } else {
        const beatIdx = Math.floor(this.karaokeElapsedS / KARAOKE_BEAT_DURATION_S);
        if (beatIdx < KARAOKE_BEATS && beatIdx > this.karaokeLastBeatNoted) {
          // Mark any previous unhit beat as miss
          if (this.karaokeLastBeatNoted >= 0 && this.karaokeHits[this.karaokeLastBeatNoted] === null) {
            this.karaokeHits[this.karaokeLastBeatNoted] = 'miss';
            this.karaokeLastGrade = 'miss';
            this.karaokeLastFlash = 'MISS… 놓쳤어요!';
          }
          this.karaokeLastBeatNoted = beatIdx;
          this.synth.note(this.karaokeSong.notesHz[beatIdx]!, 0.45, 0.2);
        }

        if (this.karaokeElapsedS > 0.05 && (this.s.input.pressed('jump') || this.s.input.pressed('interact'))) {
          this.hitKaraokeBeat();
        }

        this.karaokeElapsedS += dt;
        if (this.karaokeElapsedS >= KARAOKE_BEATS * KARAOKE_BEAT_DURATION_S) {
          for (let i = 0; i < KARAOKE_BEATS; i++) {
            if (this.karaokeHits[i] === null) this.karaokeHits[i] = 'miss';
          }
          this.finishKaraokeSession();
        }
      }
    }

    // Update piano audience nod/applause animation
    for (const l of this.pianoListeners.values()) {
      l.remainingS -= dt;
      l.phase += dt * 6.5;
      const e = this.s.entities.get(l.pedId);
      if (!e || e.downedS > 0 || l.remainingS <= 0) {
        l.remainingS = 0;
        continue;
      }
      if (e.authority === 'script') {
        const nodYaw = l.baseYaw + Math.sin(l.phase) * 0.14;
        const turn = wrapAngle(nodYaw - e.yaw);
        this.s.entities.mutate(l.pedId, 'script', (q) => {
          q.velocity.x = 0;
          q.velocity.y = 0;
          q.velocity.z = 0;
          q.yaw += clamp(turn, -8 * dt, 8 * dt);
        });
      }
    }
  }

  resolve(): void {
    for (const l of [...this.pianoListeners.values()]) {
      if (l.remainingS <= 0) this.releasePianoListener(l);
    }
    if (this.pendingPianoAt) {
      this.processPianoReaction();
    }
  }

  reset(): void {
    this.karaokeActive = false;
    this.karaokeElapsedS = 0;
    this.karaokeLastBeatNoted = -1;
    this.karaokeHits = [];
    this.karaokeRawPts = 0;
    this.karaokeLastGrade = null;
    this.karaokeLastFlash = null;
    this.card = null;
    this.shieldS = 0;
    this.focusS = 0;
    this.stressReliefS = 0;
    this.restCooldownS = 0;
    this.pendingPianoAt = null;
    for (const l of [...this.pianoListeners.values()]) this.releasePianoListener(l);
    this.pianoListeners.clear();
  }

  dispose(): void {
    this.reset();
    this.offCue?.();
    this.offCue = null;
    this.synth.dispose();
    this.game = null;
  }
}
