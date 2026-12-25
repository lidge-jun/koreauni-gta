/**
 * Curated, world.json-verified catalog of '안암 12경' (12 iconic Korea University & Anam photo landmarks)
 * for the independent GameModule `photo_challenge`.
 *
 * Every coordinate has been verified against public/data/world.json:
 * - strictly within world.bounds
 * - outside terrain holes (`world.holes`)
 * - on open outdoor ground/plaza (`world.buildingAt(x, z) === null`) directly at or fronting the landmark
 * - aligned with the real 3D landmark origins in src/places/ and src/gameplay/world_interactions/catalog.ts
 */

export type Spot2D = readonly [x: number, z: number];

export interface PhotoLandmark {
  /** Stable slug used for SaveV1.progress['photo12.<id>']. */
  readonly id: string;
  /** 1-based catalog order (1..12). */
  readonly index: number;
  /** Full Korean landmark name. */
  readonly name: string;
  /** Concise label shown in KU stamp / receipt toasts. */
  readonly shortName: string;
  /** District / campus zone name. */
  readonly district: string;
  /** Verified outdoor world XZ coordinates (metres). */
  readonly at: Spot2D;
  /** Nominal vertical aim height above terrain (metres). */
  readonly yOffset: number;
  /** Vertical landmark silhouette span above ground (metres) used for pitch framing tolerance. */
  readonly columnHeight: number;
  /** Photography composition tip / architectural commentary. */
  readonly hint: string;
  /** Reference to the canonical world.json / place asset this landmark represents. */
  readonly worldRef: string;
}

export const PHOTO_CHALLENGE_COUNT = 12;
export const PHOTO_MAX_DISTANCE_M = 55;
export const PHOTO_MAX_ANGLE_DEG = 32;
export const PHOTO_LANDMARK_REWARD = 1500;
export const PHOTO_COMPLETE_BONUS = 10000;
export const PHOTO_COMPLETE_TITLE = '안암 포토그래퍼';

export const PHOTO_PROGRESS_PREFIX = 'photo12.';
export const PHOTO_COUNT_KEY = 'photo12.count';
export const PHOTO_COMPLETE_KEY = 'photo12.complete';

export const photoStampKey = (id: string): string => `${PHOTO_PROGRESS_PREFIX}${id}`;

/**
 * 안암 12경 — 12 iconic Korea University & Anam photo stamp landmarks.
 */
export const ANAM_12_LANDMARKS: readonly PhotoLandmark[] = [
  {
    id: 'main_gate',
    index: 1,
    name: '고려대 정문',
    shortName: '고려대 정문',
    district: '정문 광장',
    at: [4.5, -0.8],
    yOffset: 4.0,
    columnHeight: 9.0,
    hint: '고려대 정문 석조 아치와 안암로 진입 축을 정면으로 담아 보세요.',
    worldRef: 'campus/main_gate (building 944932586)',
  },
  {
    id: 'main_hall',
    index: 2,
    name: '본관 석조 파사드',
    shortName: '본관 석조 파사드',
    district: '본관 잔디광장',
    at: [-153.2, -136.6],
    yOffset: 10.0,
    columnHeight: 22.0,
    hint: '1934년 준공된 튜더 고딕 양식 화강암 본관 파사드를 잔디 앞에서 프레임에 넣어 보세요.',
    worldRef: 'campus/main_hall (building 183044140)',
  },
  {
    id: 'tiger_statue',
    index: 3,
    name: '호상(호랑이상)',
    shortName: '호상',
    district: '캠퍼스 중심',
    at: [-216.0, 22.5],
    yOffset: 2.2,
    columnHeight: 5.0,
    hint: '포효하는 개교 60주년 기념 호상이 화면 중앙에 오도록 겨냥해 보세요.',
    worldRef: 'tripo_heroes/ku_tiger_statue',
  },
  {
    id: 'monument_418',
    index: 4,
    name: '4.18 기념탑',
    shortName: '4.18 기념탑',
    district: '민주광장',
    at: [-120.0, 110.0],
    yOffset: 3.4,
    columnHeight: 7.5,
    hint: '민주광장 6.8m 화강암·청동 4.18 기념탑의 수직 실루엣을 담아 보세요.',
    worldRef: 'campus_monuments/monument_418',
  },
  {
    id: 'central_plaza',
    index: 5,
    name: '중앙광장 지하캠퍼스',
    shortName: '중앙광장 지하캠퍼스',
    district: '중앙광장',
    at: [-34.0, 4.0],
    yOffset: 2.0,
    columnHeight: 6.5,
    hint: '지하 3층 복합캠퍼스 위 탁 트인 중앙광장 분수와 잔디를 넓게 담아 보세요.',
    worldRef: 'campus/central_plaza (world_interactions monument central_plaza)',
  },
  {
    id: 'central_library',
    index: 6,
    name: '중앙도서관',
    shortName: '중앙도서관',
    district: '도서관 광장',
    at: [7.9, -273.1],
    yOffset: 9.5,
    columnHeight: 24.0,
    hint: '고려대 중앙도서관 석조 계단과 전면 외관을 정면으로 촬영해 보세요.',
    worldRef: 'posco_lib/central_library (building 469055517)',
  },
  {
    id: 'inchon_hall',
    index: 7,
    name: '인촌기념관',
    shortName: '인촌기념관',
    district: '인촌 언덕',
    at: [-278.0, -149.0],
    yOffset: 8.5,
    columnHeight: 16.0,
    hint: '언덕 위 석조 열주가 돋보이는 인촌기념관 정면을 담아 보세요.',
    worldRef: 'biz_inchon/inchon_hall (building 392749251)',
  },
  {
    id: 'lg_posco',
    index: 8,
    name: 'LG-POSCO경영관',
    shortName: 'LG-POSCO경영관',
    district: '경영캠퍼스',
    at: [83.3, -206.8],
    yOffset: 9.0,
    columnHeight: 22.0,
    hint: '석조와 유리 아트리움이 어우러진 LG-POSCO경영관 전면 광장에서 촬영해 보세요.',
    worldRef: 'posco_lib/lg_posco (building 6913139)',
  },
  {
    id: 'squirrel_statue',
    index: 9,
    name: '다람쥐상',
    shortName: '다람쥐상',
    district: '다람쥐길',
    at: [-216.2, -124.2],
    yOffset: 0.9,
    columnHeight: 2.6,
    hint: '본관에서 인촌기념관으로 이어지는 다람쥐길 벤치의 다람쥐상을 가까이서 담아 보세요.',
    worldRef: 'tripo_heroes/ku_squirrel_statue',
  },
  {
    id: 'chamsari_night',
    index: 10,
    name: '참살이길 야경',
    shortName: '참살이길 야경',
    district: '참살이길',
    at: [-415.0, 430.0],
    yOffset: 3.2,
    columnHeight: 8.0,
    hint: '간판 불빛과 활기찬 상권이 이어지는 참살이길 중심 거리를 담아 보세요.',
    worldRef: 'chamsari_life/central_street',
  },
  {
    id: 'anam_hospital',
    index: 11,
    name: '안암병원 메디컴플렉스',
    shortName: '안암병원 메디컴플렉스',
    district: '안암병원 치유정원',
    at: [-636.0, 180.0],
    yOffset: 11.0,
    columnHeight: 24.0,
    hint: '치유정원 앞쪽에서 웅장한 안암병원 메디컴플렉스 전경을 프레임에 담아 보세요.',
    worldRef: 'hospital_district/anam_hospital (building 26628714)',
  },
  {
    id: 'beophu_alley',
    index: 12,
    name: '법후 골목길',
    shortName: '법후 골목길',
    district: '법후·개운사길',
    at: [52.0, -550.0],
    yOffset: 3.0,
    columnHeight: 8.0,
    hint: '정겨운 카페와 백반집 간판이 늘어선 법후 골목길의 풍경을 담아 보세요.',
    worldRef: 'beophu_district/beophu_alley',
  },
];

const LANDMARK_MAP = new Map<string, PhotoLandmark>(ANAM_12_LANDMARKS.map((l) => [l.id, l]));

export const landmarkById = (id: string): PhotoLandmark | undefined => LANDMARK_MAP.get(id);
