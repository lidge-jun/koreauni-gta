/**
 * Curated, world.json-verified catalog of interactive campus & Anam facilities
 * for the independent GameModule `world_interactions`.
 *
 * Every coordinate is:
 * - on solid ground in public/data/world.json (outside terrain holes)
 * - outside every building footprint (`world.buildingAt(x, z) === null`)
 * - clear of drivable road carriageways (sidewalk / plaza / park / terrace)
 * - >= 2.5 m clear of all fixed E interactables (eats, interiors, cats, shops,
 *   kiosks, wardrobes, statue, travel, ku_activities, dynamic_events, boards, Beojji)
 * - interaction radius strictly <= 2.4 m.
 */

export type Spot = readonly [x: number, z: number];

export type SeatKind = 'bench' | 'steps' | 'terrace';

export interface SeatSpot {
  readonly id: string;
  readonly label: string;
  readonly district: string;
  readonly kind: SeatKind;
  readonly at: Spot;
  readonly yaw: number;
  readonly radius: number;
  /** True when an existing 3D prop (hospital_district / chamsari_life / anam_front_district) already stands here. */
  readonly hasProp: boolean;
  readonly lines: readonly string[];
}

export type KioskKind = 'vending' | 'printer' | 'atm' | 'library_seat';

export interface KioskSpot {
  readonly id: string;
  readonly kind: KioskKind;
  readonly label: string;
  readonly at: Spot;
  readonly yaw: number;
  readonly radius: number;
  readonly hasProp: boolean;
  /** Price in KRW (0 for ATM / library seat reservation). */
  readonly price: number;
  /** Drink name, reading room name, or branch label. */
  readonly detail: string;
}

export interface MonumentSpot {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly at: Spot;
  readonly yaw: number;
  readonly radius: number;
  readonly hasProp: boolean;
  readonly lore: string;
  readonly wit: string;
}

export interface BitRoute {
  readonly line: string;
  readonly label: string;
  readonly peakMin: number;
  readonly normalMin: number;
  readonly offsetMin: number;
  readonly nightOnly?: boolean;
}

export interface BitSpot {
  readonly id: string;
  readonly kind: 'bit';
  readonly label: string;
  readonly at: Spot;
  readonly yaw: number;
  readonly radius: number;
  readonly hasProp: boolean;
  readonly routes: readonly BitRoute[];
}

export interface BikeStationSpot {
  readonly id: string;
  readonly kind: 'bike';
  readonly label: string;
  readonly at: Spot;
  readonly yaw: number;
  readonly radius: number;
  readonly hasProp: boolean;
  readonly nearbyHint: string;
}

export interface StreetBoothSpot {
  readonly id: string;
  readonly kind: 'photo_booth' | 'snack_stall';
  readonly label: string;
  readonly item: string;
  readonly price: number;
  readonly at: Spot;
  readonly yaw: number;
  readonly radius: number;
  readonly hasProp: boolean;
  readonly lines: readonly string[];
}

export type TransitSpot = BitSpot | BikeStationSpot | StreetBoothSpot;

export const MAX_INTERACT_RADIUS = 2.4;

/** 20 validated resting spots across Central Plaza, Main Hall lawn, Aegineung, Inchon Hall, Hospital Garden, and Chamsari-gil. */
export const SEATS: readonly SeatSpot[] = [
  // ---- 중앙광장 (4) ----
  {
    id: 'seat.cp.south_steps',
    label: '중앙광장 남쪽 계단',
    district: '중앙광장',
    kind: 'steps',
    at: [-43.7, -0.2],
    yaw: 0.82,
    radius: 2.1,
    hasProp: false,
    lines: [
      '중앙광장 계단에 앉아 있으면 1교시 지각도 남의 일 같습니다.',
      '잔디 위로 바람이 지나갑니다. 과제 마감은 잠깐 잊어도 됩니다.',
    ],
  },
  {
    id: 'seat.cp.east_bench',
    label: '중앙광장 동측 벤치',
    district: '중앙광장',
    kind: 'bench',
    at: [-2, -40],
    yaw: -0.78,
    radius: 2.0,
    hasProp: false,
    lines: [
      '정문으로 쏟아지는 학생들 사이에서 유일하게 여유로운 자리입니다.',
      '햇볕이 좋아서 공강 두 시간이 순식간에 지나갑니다.',
    ],
  },
  {
    id: 'seat.cp.north_steps',
    label: '중앙광장 북측 계단',
    district: '중앙광장',
    kind: 'steps',
    at: [1.7, -52],
    yaw: -0.9,
    radius: 2.1,
    hasProp: false,
    lines: [
      '백주년기념삼성관 쪽에서 올라오는 커피 향이 은은합니다.',
      '계단에 걸터앉아 노을을 기다리는 사람이 늘 한둘은 있습니다.',
    ],
  },
  {
    id: 'seat.cp.west_rim',
    label: '중앙광장 서측 잔디 쉼터',
    district: '중앙광장',
    kind: 'bench',
    at: [-72, -104],
    yaw: 0.85,
    radius: 2.1,
    hasProp: false,
    lines: [
      '본관 지붕선이 한눈에 들어오는 숨은 명당입니다.',
      '잠깐 숨 고르기에 이만한 자리가 없습니다.',
    ],
  },

  // ---- 본관 잔디 (3) ----
  {
    id: 'seat.mainhall.lawn1',
    label: '본관 잔디 남쪽 벤치',
    district: '본관 잔디',
    kind: 'bench',
    at: [-125, -112],
    yaw: 0.79,
    radius: 2.0,
    hasProp: false,
    lines: [
      '고딕 석조 본관을 올려다보면 왠지 학점도 클래식해지는 기분입니다.',
      '졸업사진 찍는 행렬이 지나가는 걸 느긋하게 구경합니다.',
    ],
  },
  {
    id: 'seat.mainhall.lawn2',
    label: '본관 잔디 동쪽 쉼터',
    district: '본관 잔디',
    kind: 'bench',
    at: [-114, -124],
    yaw: 0.85,
    radius: 2.0,
    hasProp: false,
    lines: [
      '오래된 화강암 벽이 오후 햇살을 따뜻하게 반사합니다.',
      '잔디 냄새 맡으며 5분만 쉬면 머리가 맑아집니다.',
    ],
  },
  {
    id: 'seat.mainhall.side',
    label: '본관 서측 가로수 벤치',
    district: '본관 잔디',
    kind: 'bench',
    at: [-138, -104],
    yaw: 0.65,
    radius: 2.0,
    hasProp: false,
    lines: [
      '나무 그늘이 딱 한 사람 분량으로 떨어집니다.',
      '수업 종소리 대신 나뭇잎 스치는 소리가 들립니다.',
    ],
  },

  // ---- 애기능 (3) ----
  {
    id: 'seat.aegi.top',
    label: '애기능 동산 정상 벤치',
    district: '애기능',
    kind: 'bench',
    at: [-636, 476],
    yaw: 0.45,
    radius: 2.1,
    hasProp: false,
    lines: [
      '자연계 캠퍼스가 한눈에 내려다보이는 애기능 쉼터입니다.',
      '실험 보고서 쓰다 막히면 여기 올라와 바람을 쐽니다.',
    ],
  },
  {
    id: 'seat.aegi.east',
    label: '애기능 동쪽 산책 벤치',
    district: '애기능',
    kind: 'bench',
    at: [-624, 486],
    yaw: 1.2,
    radius: 2.0,
    hasProp: false,
    lines: [
      '언덕을 오른 보람이 있는 시원한 바람입니다.',
      '이공계 캠퍼스 최고의 산책 코스라 불릴 만합니다.',
    ],
  },
  {
    id: 'seat.aegi.south',
    label: '애기능 남쪽 숲 벤치',
    district: '애기능',
    kind: 'bench',
    at: [-644, 492],
    yaw: -0.35,
    radius: 2.0,
    hasProp: false,
    lines: [
      '멀리 안암오거리 소음이 부드럽게 잦아듭니다.',
      '도시 한복판에서 잠시 숲속에 들어온 기분입니다.',
    ],
  },

  // ---- 인촌기념관 (2) ----
  {
    id: 'seat.inchon.plaza1',
    label: '인촌기념관 앞 석조 계단',
    district: '인촌기념관',
    kind: 'steps',
    at: [-274, -146],
    yaw: 0.83,
    radius: 2.1,
    hasProp: false,
    lines: [
      '인촌기념관 언덕 위에서 내려다보는 캠퍼스 풍경이 일품입니다.',
      '다람쥐길 오르느라 뻐근한 다리가 금세 풀립니다.',
    ],
  },
  {
    id: 'seat.inchon.plaza2',
    label: '인촌기념관 광장 벤치',
    district: '인촌기념관',
    kind: 'bench',
    at: [-268, -154],
    yaw: 0.9,
    radius: 2.0,
    hasProp: false,
    lines: [
      '입학식 날의 설렘이 남아 있는 조용한 광장입니다.',
      '잠시 눈을 감고 호흡을 고릅니다.',
    ],
  },

  // ---- 안암병원 정원 (4, attached to real hospital_district props) ----
  {
    id: 'seat.hosp.garden1',
    label: '안암병원 치유정원 서측 벤치',
    district: '안암병원 정원',
    kind: 'bench',
    at: [-623.9, 187.6],
    yaw: 0.35,
    radius: 2.0,
    hasProp: true,
    lines: [
      '정원 은행나무 아래서 잠시 숨을 돌립니다. 병원 구역답게 고요합니다.',
      '따뜻한 햇살과 정갈한 화단이 마음을 가라앉혀 줍니다.',
    ],
  },
  {
    id: 'seat.hosp.garden2',
    label: '안암병원 치유정원 동측 벤치',
    district: '안암병원 정원',
    kind: 'bench',
    at: [-612.2, 186.8],
    yaw: -0.25,
    radius: 2.0,
    hasProp: true,
    lines: [
      '셔틀버스 기다리며 앉아 있기 딱 좋은 정원 벤치입니다.',
      '몸도 마음도 한결 가벼워집니다.',
    ],
  },
  {
    id: 'seat.hosp.garden3',
    label: '안암병원 정원 화단 벤치',
    district: '안암병원 정원',
    kind: 'bench',
    at: [-626.8, 197.7],
    yaw: 1.2,
    radius: 2.0,
    hasProp: true,
    lines: [
      '소나무 향과 함께 피로가 천천히 풀립니다.',
      '무리하지 말고 잠깐 쉬어 가라는 의사 선생님의 말씀이 떠오릅니다.',
    ],
  },
  {
    id: 'seat.hosp.court1',
    label: '의과대학 안뜰 플랜터 벤치',
    district: '안암병원 정원',
    kind: 'bench',
    at: [-618.6, 11.4],
    yaw: -0.4,
    radius: 2.0,
    hasProp: true,
    lines: [
      '두꺼운 전공서적 들고 오가는 의대생들 사이에서 잠깐 휴식합니다.',
      '조용한 안뜰 공기가 상쾌합니다.',
    ],
  },

  // ---- 참살이길 테라스 & 안암 상가 (4, attached to real chamsari_life / anam_front_district props) ----
  {
    id: 'seat.chamsari.terrace1',
    label: '참살이길 노천 테라스',
    district: '참살이길',
    kind: 'terrace',
    at: [-408.2, 419.7],
    yaw: -1.67,
    radius: 2.0,
    hasProp: true,
    lines: [
      '참살이길 활기를 바로 옆에서 느끼며 다리를 뻗습니다.',
      '저녁 메뉴 고민만으로도 시간이 즐거워지는 거리입니다.',
    ],
  },
  {
    id: 'seat.chamsari.terrace2',
    label: '참살이길 골목 테라스',
    district: '참살이길',
    kind: 'terrace',
    at: [-386.1, 435],
    yaw: -3.04,
    radius: 2.0,
    hasProp: true,
    lines: [
      '조금 한적한 옆골목 테라스라 잠시 쉬어 가기 좋습니다.',
      '지나가는 고양이와 눈이 마주칠 것 같은 분위기입니다.',
    ],
  },
  {
    id: 'seat.chamsari.bench1',
    label: '참살이길 하단 가로 벤치',
    district: '참살이길',
    kind: 'bench',
    at: [-415.7, 495.1],
    yaw: 1.6,
    radius: 2.0,
    hasProp: true,
    lines: [
      '오거리로 내려가기 전 잠깐 쉬는 안암 단골 벤치입니다.',
      '불빛과 음식 냄새가 어우러져 활기찹니다.',
    ],
  },
  {
    id: 'seat.chamsari.bench2',
    label: '참살이길 중앙 쉼터 벤치',
    district: '참살이길',
    kind: 'bench',
    at: [-418.8, 412.3],
    yaw: 1.6,
    radius: 2.0,
    hasProp: true,
    lines: [
      '동기들과 약속 시간 기다리며 앉아 있던 바로 그 벤치입니다.',
      '잠깐 앉아 숨을 돌리니 다시 걸을 힘이 납니다.',
    ],
  },
];

/** Campus & Anam daily-life machines: 6 vending machines, 4 printers, 3 ATMs, 3 library seat kiosks. */
export const KIOSKS: readonly KioskSpot[] = [
  // ---- 음료 자판기 (6) ----
  {
    id: 'vend.chamsari',
    kind: 'vending',
    label: '참살이길 음료 자판기',
    at: [-419.6, 437.5],
    yaw: -3.13,
    radius: 2.0,
    hasProp: true,
    price: 1300,
    detail: '시원한 이온음료',
  },
  {
    id: 'vend.godaeap',
    kind: 'vending',
    label: '고대앞 음료 자판기',
    at: [65.9, -4.9],
    yaw: -2.19,
    radius: 2.0,
    hasProp: true,
    price: 1200,
    detail: '달콤한 캔커피',
  },
  {
    id: 'vend.jeonghu',
    kind: 'vending',
    label: '정후 음료 자판기',
    at: [-359.2, 200.3],
    yaw: 0.06,
    radius: 2.0,
    hasProp: true,
    price: 1200,
    detail: '탄산 사이다',
  },
  {
    id: 'vend.sk_future',
    kind: 'vending',
    label: 'SK미래관 앞 음료 자판기',
    at: [-92.1, 16.6],
    yaw: 2.44,
    radius: 2.0,
    hasProp: false,
    price: 1500,
    detail: '에너지 드링크',
  },
  {
    id: 'vend.woodang',
    kind: 'vending',
    label: '우당교양관 앞 음료 자판기',
    at: [-232.8, 135.8],
    yaw: 0.85,
    radius: 2.0,
    hasProp: false,
    price: 1300,
    detail: '복숭아 아이스티',
  },
  {
    id: 'vend.hana_sci',
    kind: 'vending',
    label: '하나스퀘어 음료 자판기',
    at: [-665.2, 346.8],
    yaw: 0.54,
    radius: 2.0,
    hasProp: false,
    price: 1400,
    detail: '콜드브루 캔커피',
  },

  // ---- 교내 무인 출력기 / 복사기 (4) ----
  {
    id: 'print.central_plaza',
    kind: 'printer',
    label: '중앙광장 무인 출력기',
    at: [-52.9, 10.3],
    yaw: 0.85,
    radius: 2.0,
    hasProp: false,
    price: 300,
    detail: '중앙광장 복사실',
  },
  {
    id: 'print.woodang',
    kind: 'printer',
    label: '우당교양관 무인 복사기',
    at: [-228, 146],
    yaw: 0.85,
    radius: 2.0,
    hasProp: false,
    price: 300,
    detail: '우당교양관 로비',
  },
  {
    id: 'print.hana_square',
    kind: 'printer',
    label: '하나스퀘어 무인 출력기',
    at: [-692, 358],
    yaw: 0.54,
    radius: 2.0,
    hasProp: false,
    price: 300,
    detail: '하나스퀘어 출력존',
  },
  {
    id: 'print.jeonggyeong',
    kind: 'printer',
    label: '정경관 인근 무인 복사기',
    at: [-308.3, 119.5],
    yaw: 0.85,
    radius: 2.0,
    hasProp: false,
    price: 300,
    detail: '정경관 앞 출력부스',
  },

  // ---- 캠퍼스 ATM (3) ----
  {
    id: 'atm.central_plaza',
    kind: 'atm',
    label: '중앙광장 캠퍼스 ATM',
    at: [1.5, -24],
    yaw: 0.85,
    radius: 2.0,
    hasProp: false,
    price: 0,
    detail: '중앙광장 지점',
  },
  {
    id: 'atm.ogeori',
    kind: 'atm',
    label: '안암오거리 ATM',
    at: [-416, 558],
    yaw: 1.57,
    radius: 2.0,
    hasProp: false,
    price: 0,
    detail: '안암오거리 코너',
  },
  {
    id: 'atm.hospital',
    kind: 'atm',
    label: '안암병원 로비 앞 ATM',
    at: [-616, 198],
    yaw: 0.2,
    radius: 2.0,
    hasProp: false,
    price: 0,
    detail: '안암병원 정원 입구',
  },

  // ---- 도서관 좌석발권 키오스크 (3) ----
  {
    id: 'lib.central',
    kind: 'library_seat',
    label: '중앙도서관 좌석발권기',
    at: [12, -268],
    yaw: 0.86,
    radius: 2.0,
    hasProp: false,
    price: 0,
    detail: '중앙도서관 제1열람실',
  },
  {
    id: 'lib.science',
    kind: 'library_seat',
    label: '과학도서관 좌석발권기',
    at: [-673.9, 384.1],
    yaw: 0.54,
    radius: 2.0,
    hasProp: false,
    price: 0,
    detail: '과학도서관 알파열람실',
  },
  {
    id: 'lib.samsung',
    kind: 'library_seat',
    label: '백주년기념삼성관 좌석발권기',
    at: [6, -106],
    yaw: -0.68,
    radius: 2.0,
    hasProp: false,
    price: 0,
    detail: '백주년기념관 CD-LOUNGE',
  },
];

/** 13 iconic KU monuments, statues & architectural landmarks for the inspection compendium. */
export const MONUMENTS: readonly MonumentSpot[] = [
  {
    id: 'tiger_statue',
    name: '호상 (호랑이 동상)',
    subtitle: '개교 60주년 기념 상징조형물',
    at: [-214, 24.5],
    yaw: 0.79,
    radius: 2.3,
    hasProp: true,
    lore: '1965년 개교 60주년을 맞아 세워진 고려대의 상징 호상입니다. 포효하는 자세로 캠퍼스 중심을 지킵니다.',
    wit: '시험 전날 눈을 마주치면 왠지 벼락치기 효율이 올라간다는 속설이 있습니다.',
  },
  {
    id: 'squirrel_statue',
    name: '다람쥐 동상',
    subtitle: '다람쥐길의 마스코트',
    at: [-212.8, -122.2],
    yaw: 0.86,
    radius: 2.2,
    hasProp: true,
    lore: '인촌기념관으로 오르는 다람쥐길 벤치에 자리한 귀여운 동상입니다. 캠퍼스 명소 인증샷 성지로 꼽힙니다.',
    wit: '가끔 벤치 위에 도토리 대신 에너지드링크가 놓여 있기도 합니다.',
  },
  {
    id: 'inchon_memorial',
    name: '인촌 동상 · 인촌기념관',
    subtitle: '설립자 인촌 김성수 선생 기념관',
    at: [-278, -149],
    yaw: 0.83,
    radius: 2.3,
    hasProp: false,
    lore: '1991년 인촌 김성수 선생 탄생 100주년을 기념해 건립된 석조 기념관입니다. 입학식과 주요 학술 행사가 열립니다.',
    wit: '언덕 끝까지 걸어 올라오고 나면 체력 점수는 이미 만점입니다.',
  },
  {
    id: 'main_hall_arch',
    name: '본관 석조 아치',
    subtitle: '사적 제285호 · 1934년 준공',
    at: [-146, -130],
    yaw: 0.86,
    radius: 2.3,
    hasProp: false,
    lore: '1934년 박동진 건축가가 설계한 튜더 고딕 양식의 화강암 본관입니다. 보성전문 시절부터 안암의 중심을 지켜 왔습니다.',
    wit: '아치 아래서 사진 찍으면 누구든 캠퍼스 홍보 브로슈어 모델이 됩니다.',
  },
  {
    id: 'memorial_418',
    name: '4.18 기념탑 · 기념관',
    subtitle: '1960년 4.18 고대생 의거 기념',
    at: [-122, 130],
    yaw: 0.88,
    radius: 2.3,
    hasProp: false,
    lore: '1960년 4월 18일 민주주의를 외치며 거리로 나선 고대생들의 뜻을 기리는 공간입니다. 매년 4.18 구국대장정이 이어집니다.',
    wit: '오늘의 자유로운 캠퍼스 산책이 어디서 왔는지 잠시 생각하게 됩니다.',
  },
  {
    id: 'central_plaza',
    name: '중앙광장 분수 · 잔디',
    subtitle: '지하 3층 복합광장 위 녹지 쉼터',
    at: [-34, 4],
    yaw: 0.85,
    radius: 2.3,
    hasProp: false,
    lore: '2002년 완공된 국내 최초 대규모 지하 캠퍼스 광장입니다. 위로는 푸른 잔디와 분수가, 아래로는 열람실과 편의시설이 펼쳐집니다.',
    wit: '봄날 잔디에 돗자리 펴면 강의실보다 출석률이 높아집니다.',
  },
  {
    id: 'aegineung',
    name: '애기능 동산',
    subtitle: '자연계 캠퍼스의 푸른 언덕',
    at: [-638, 466],
    yaw: 0.5,
    radius: 2.3,
    hasProp: false,
    lore: '이공계 캠퍼스 한가운데 자리한 숲속 언덕입니다. 예로부터 이공계 학생들의 쉼터이자 축제의 무대였습니다.',
    wit: '인문계 친구에게 애기능 위치를 설명하면 10분은 걸립니다.',
  },
  {
    id: 'business_main',
    name: '경영본관',
    subtitle: '국내 최초 경영대학의 본산',
    at: [66, -242],
    yaw: -0.73,
    radius: 2.3,
    hasProp: false,
    lore: '1905년 보성전문 이재학과에서 출발한 고려대 경영대학의 중심 건물입니다. 고풍스러운 석조 파사드가 인상적입니다.',
    wit: '문 앞에서 정장 입은 발표 조원을 마주칠 확률이 매우 높습니다.',
  },
  {
    id: 'lg_posco',
    name: 'LG-POSCO경영관',
    subtitle: '현대적 석조·유리 아트리움',
    at: [76.2, -210.8],
    yaw: -2.35,
    radius: 2.3,
    hasProp: false,
    lore: '2003년 개관한 경영대학의 대표 현대 건물로, 경사진 대지를 살린 계단식 로비와 아트리움이 특징입니다.',
    wit: '분명 1층으로 들어갔는데 안내판에는 3층이라고 적혀 있어 처음엔 누구나 당황합니다.',
  },
  {
    id: 'anam_hospital',
    name: '안암병원 메디컴플렉스',
    subtitle: '안암의 생명선 · 최첨단 의료단지',
    at: [-636, 200],
    yaw: 0.2,
    radius: 2.3,
    hasProp: false,
    lore: '고려대학교 의료원의 핵심 병원인 안암병원 메디컴플렉스입니다. 넓은 치유정원과 24시간 응급의료센터를 갖추고 있습니다.',
    wit: '안암에서 과하게 달리다 넘어지면 결국 친숙해지는 고마운 곳입니다.',
  },
  {
    id: 'samsung_centennial',
    name: '백주년기념삼성관',
    subtitle: '개교 100주년 기념 박물관·도서관',
    at: [1, -112],
    yaw: -0.68,
    radius: 2.3,
    hasProp: false,
    lore: '2005년 개교 100주년을 기념해 세워진 랜드마크로, 고려대학교 박물관과 디지털도서관, 열람실이 함께 자리합니다.',
    wit: '국보급 문화재 바로 옆에서 시험 족보를 외우는 독특한 경험이 가능합니다.',
  },
  {
    id: 'hana_square',
    name: '하나스퀘어 · 이공계 광장',
    subtitle: '유리 파빌리온과 지하 복합라운지',
    at: [-710, 366],
    yaw: 0.54,
    radius: 2.3,
    hasProp: false,
    lore: '자연계 캠퍼스의 심장부로, 유리 천창 아래 전시홀·카페·피아노 라운지·과학도서관 통로가 연결되어 있습니다.',
    wit: '지하인데 하늘이 훤히 보여서 밤샘 과제 중에도 해 뜨는 걸 실시간으로 목격합니다.',
  },
  {
    id: 'main_gate',
    name: '고려대학교 정문 석조 게이트',
    subtitle: '자유 · 정의 · 진리의 관문',
    at: [8, 2],
    yaw: 0.87,
    radius: 2.3,
    hasProp: false,
    lore: '화강암 기둥과 웅장한 아치로 이루어진 고려대의 얼굴입니다. 수많은 새내기와 졸업생이 이 문을 지나갔습니다.',
    wit: '안암에서의 모든 모험은 결국 이 돌문에서 시작됩니다.',
  },
];

/** Transit & Chamsari streetlife spots: 4 BIT bus displays, 4 Ddareungi bike racks, 5 photo booths & snack stalls. */
export const TRANSIT_SPOTS: readonly TransitSpot[] = [
  // ---- 정류장 BIT 전광판 (4, attached to real bus/shuttle shelters) ----
  {
    id: 'bit.ogeori',
    kind: 'bit',
    label: '안암오거리 정류장 BIT',
    at: [-432.3, 582.6],
    yaw: 0.67,
    radius: 2.2,
    hasProp: true,
    routes: [
      { line: '273', label: '신촌·혜화 방면', peakMin: 5, normalMin: 9, offsetMin: 2 },
      { line: '144', label: '강남·신사 방면', peakMin: 6, normalMin: 11, offsetMin: 5 },
      { line: '성북04', label: '안암·성신여대 순환', peakMin: 4, normalMin: 8, offsetMin: 1 },
    ],
  },
  {
    id: 'bit.godaeap',
    kind: 'bit',
    label: '고대앞 정류장 BIT',
    at: [83.6, -64.1],
    yaw: 0.93,
    radius: 2.2,
    hasProp: true,
    routes: [
      { line: '101', label: '동대문·종로 방면', peakMin: 5, normalMin: 9, offsetMin: 1 },
      { line: '173', label: '신촌·서대문 방면', peakMin: 7, normalMin: 12, offsetMin: 4 },
      { line: '교내셔틀', label: '정문→애기능→안암학사', peakMin: 6, normalMin: 10, offsetMin: 3 },
    ],
  },
  {
    id: 'bit.hospital',
    kind: 'bit',
    label: '안암병원 셔틀 정류장 BIT',
    at: [-602.9, 188.4],
    yaw: 1.57,
    radius: 2.2,
    hasProp: true,
    routes: [
      { line: '병원셔틀', label: '안암역↔메디컴플렉스', peakMin: 5, normalMin: 8, offsetMin: 2 },
      { line: '교내셔틀', label: '이공계↔중앙광장 순환', peakMin: 6, normalMin: 10, offsetMin: 5 },
      { line: '성북20', label: '고대병원·안암동 순환', peakMin: 7, normalMin: 12, offsetMin: 1 },
    ],
  },
  {
    id: 'bit.anamyeok',
    kind: 'bit',
    label: '안암역 정류장 BIT',
    at: [-368, 223.9],
    yaw: -3.07,
    radius: 2.2,
    hasProp: true,
    routes: [
      { line: '273', label: '고려대·종로 방면', peakMin: 5, normalMin: 9, offsetMin: 3 },
      { line: '1111', label: '성북동·번동 방면', peakMin: 7, normalMin: 13, offsetMin: 6 },
      { line: '성북04', label: '고대병원·개운사 방면', peakMin: 4, normalMin: 8, offsetMin: 2 },
    ],
  },

  // ---- 따릉이 거치대 (4, attached to real anam_front_district bike_station props) ----
  {
    id: 'bike.godaeap',
    kind: 'bike',
    label: '고대앞 따릉이 거치대',
    at: [-6.1, 45.4],
    yaw: -2.25,
    radius: 2.2,
    hasProp: true,
    nearbyHint: '정문 사거리·고려대역 방면 자전거 도로와 바로 연결됩니다.',
  },
  {
    id: 'bike.chamsari',
    kind: 'bike',
    label: '참살이길·안암로 따릉이 거치대',
    at: [-330.6, 489.2],
    yaw: 0.95,
    radius: 2.2,
    hasProp: true,
    nearbyHint: '안암오거리·참살이길 골목 사이 킥보드/자전거 환승 거점입니다.',
  },
  {
    id: 'bike.anamyeok',
    kind: 'bike',
    label: '안암역 따릉이 거치대',
    at: [-424.7, 252.4],
    yaw: 1.6,
    radius: 2.2,
    hasProp: true,
    nearbyHint: '안암역 3번 출구와 참살이길 초입, 근처 공유 킥보드도 자주 보입니다.',
  },
  {
    id: 'bike.ogeori',
    kind: 'bike',
    label: '안암오거리 따릉이 거치대',
    at: [-413.4, 569.6],
    yaw: 1.61,
    radius: 2.2,
    hasProp: true,
    nearbyHint: '성북천 자전거길로 내려가기 가장 좋은 대여소입니다.',
  },

  // ---- 참살이길 네컷 포토부스 & 붕어빵/호떡 가판대 (5, attached to real props, >= 2.5m clear of eats.ts!) ----
  {
    id: 'photo.chamsari',
    kind: 'photo_booth',
    label: '참살이길 네컷 포토부스',
    item: '안암네컷 촬영',
    price: 2000,
    at: [-424.1, 273.7],
    yaw: 1.63,
    radius: 2.1,
    hasProp: true,
    lines: [
      '1컷 브이, 2컷 호랑이 발톱, 3컷 과잠 뽐내기, 4컷 급히 웃기 — 완벽합니다!',
      '크림슨 프레임에 안암 날짜 스탬프가 예쁘게 찍혔습니다.',
      '필터 덕분에 어젯밤 밤샘 흔적이 감쪽같이 사라졌습니다.',
    ],
  },
  {
    id: 'photo.jeonghu',
    kind: 'photo_booth',
    label: '정후 네컷 포토부스',
    item: '정후네컷 촬영',
    price: 2000,
    at: [-328.5, 231.6],
    yaw: 0.17,
    radius: 2.1,
    hasProp: true,
    lines: [
      '선글라스 소품 쓰고 4컷 완성! 벽면에 붙여 둘 만한 베스트 컷입니다.',
      '조명이 좋아서 학생증 사진보다 열 배 잘 나왔습니다.',
    ],
  },
  {
    id: 'stall.bungeo_ogeori',
    kind: 'snack_stall',
    label: '안암오거리 붕어빵 가판대',
    item: '따끈한 붕어빵 3마리',
    price: 1000,
    at: [-414.7, 539.2],
    yaw: 1.57,
    radius: 2.0,
    hasProp: true,
    lines: [
      '팥 2마리에 슈크림 1마리! 꼬리까지 바삭하게 구워 주셨습니다.',
      '종이봉투에서 김이 모락모락 올라오니 체력도 기분도 확 올라갑니다.',
    ],
  },
  {
    id: 'stall.bungeo_godaeap',
    kind: 'snack_stall',
    label: '고대앞 붕어빵 가판대',
    item: '바삭한 슈크림 붕어빵',
    price: 1000,
    at: [83.9, 36.2],
    yaw: 1.24,
    radius: 2.0,
    hasProp: true,
    lines: [
      '하교길 주머니에 천 원짜리 한 장이 빛나는 순간입니다.',
      '달콤한 슈크림 한 입에 발걸음이 한결 가벼워집니다.',
    ],
  },
  {
    id: 'stall.hotteok_chamsari',
    kind: 'snack_stall',
    label: '참살이길 씨앗호떡 가판대',
    item: '꿀 가득 씨앗호떡',
    price: 1500,
    at: [-416.6, 478.5],
    yaw: 1.6,
    radius: 2.0,
    hasProp: true,
    lines: [
      '고소한 견과류와 뜨거운 꿀이 입안 가득 퍼집니다. 혀 조심!',
      '참살이길 저녁 바람에는 역시 갓 구운 호떡이 최고입니다.',
    ],
  },
];

export interface InteractionPointRef {
  readonly id: string;
  readonly category: 'seat' | 'kiosk' | 'monument' | 'transit';
  readonly at: Spot;
  readonly radius: number;
}

/** Flat list of every interaction point for spatial / collision / clearance verification. */
export function allInteractionPoints(): readonly InteractionPointRef[] {
  return [
    ...SEATS.map((s) => ({ id: s.id, category: 'seat' as const, at: s.at, radius: s.radius })),
    ...KIOSKS.map((k) => ({ id: k.id, category: 'kiosk' as const, at: k.at, radius: k.radius })),
    ...MONUMENTS.map((m) => ({ id: `mon:${m.id}`, category: 'monument' as const, at: m.at, radius: m.radius })),
    ...TRANSIT_SPOTS.map((t) => ({ id: t.id, category: 'transit' as const, at: t.at, radius: t.radius })),
  ];
}
