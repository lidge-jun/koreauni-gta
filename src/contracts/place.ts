import type { Vec3 } from './math.ts';
import type { BuildingId, FloorSpec } from './world.ts';

export type AnchorKind = 'respawn' | 'ambulanceBay' | 'door' | 'mission' | 'vehicleSpawn' | 'view';
export interface Anchor { id: string; kind: AnchorKind; position: Vec3; yaw: number }
export interface PlaceDefinition {
  id: string; label: string; buildingIds: readonly BuildingId[];
  center: Vec3; /** metres */ preloadRadius: number; activeRadius: number;
  anchors: readonly Anchor[];
  floors: readonly FloorSpec[];
  load(level: 'exterior' | 'interior'): Promise<void>;
  unload(level: 'exterior' | 'interior'): void;
}
export interface PlaceRegistry {
  register(p: PlaceDefinition): void;
  get(id: string): PlaceDefinition | null;
  all(): readonly PlaceDefinition[];
  nearestAnchor(kind: AnchorKind, p: Vec3): { placeId: string; anchor: Anchor } | null;
}
/** Buildings that place modules draw and collide. The generic city skips them. Only the parent edits this list. */
export const PLACE_BUILDING_IDS: readonly string[] = [
  '944932586', // 고려대학교 정문
  '183044140', // 고려대학교 본관
  '448208838', // 경영본관
  '469055518', // 현대자동차경영관
  '1510209716', // 현대자동차경영관 연결 통로 1
  '1510209717', // 현대자동차경영관 연결 통로 2
  '392749251', // 인촌기념관
  '744727180', // SK미래관
  '435326229', // 백주년기념삼성관
  '6913139', // LG-POSCO경영관
  '469055517', // 중앙도서관
  '468227413', // 미디어관
  'vw17232-21529', // 미디어관 겹침 측량 건물
  '172669887', // 상남정경관
  '469055523', // 파이빌99
  '448207388', // 해송법학도서관
  '1460707417', // 인문사회관
  '803710534', // 하나스퀘어 유리건물 1
  '804525738', // 하나스퀘어 유리건물 2
  '26628700', // 과학도서관
  '435326231', // 한투스퀘어 학생회관
  '435326230', // 4.18기념관
  'x-og-56', // CU 고대점
  '4ceead3e-6507-4cc6-ac48-45d5045c3dc1', // 와플앨리
  'x-og-47', // 팡이네분식
  '91977db1-d0d5-4297-a739-a05989ac1c1a', // 닥터브이 코인노래연습장
  'vw20405-20313', // 안암책빵
  '26628714', // 고려대학교 안암병원
  '1342060850', // 고려대학교 안암병원 신관/별관
  '1342060851', // 고려대학교 안암병원 부속동
  '393234307', // 고려대학교 아이스링크
  '26628715', // 고려대학교 의과대학
  '1342060853', // 문숙의학관
  '1342060859', // 문숙의학관 연결 통로
  '448711918', // 우정간호학관
  'vw14607-22381', // 약국거리 고대약국
  'f4254a24-b36a-47d0-9c43-116fce550b75', // 약국거리 안암온누리약국·메디칼약국
  '7bb5ac10-cd85-49db-b217-cebec297b5d7', // 약국거리 대학약국
  '31318b3c-b997-43db-812c-462e4efc96da', // 카페 법후 (종암로3길)
  'dffe6938-7b11-43a4-941d-bd1c6dae076d', // 법후식당 (북악산로27길 모퉁이)
];
