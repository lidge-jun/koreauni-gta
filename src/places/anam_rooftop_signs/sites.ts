/**
 * Placements of the independent GameModule 'anam_rooftop_signs': sixteen lit signs on the roofs of shop buildings along 안암로, 고려대로 and
 * 참살이길 and around 안암오거리, each on the roof edge above its street.
 *
 * The walls and roof heights come from the houses that the city really draws, that is world.json corrected by the shop surveys. The places were
 * searched on that map by free roof and by how much of the streets can see them, then frozen here.
 * tests/places/anam_rooftop_signs.test.ts repeats the checks.
 *
 * Frame of a sign: u along the wall, to the right for somebody who looks at the sign, y up from the roof slab, z out of the wall towards the
 * street. z = 0 is the outer face of the wall, so everything of a sign has a negative z.
 */
export const MODULE_NAME = 'anam_rooftop_signs';

/** Signs farther than this from the camera on the ground plane are not drawn, metres. */
export const CULL_DISTANCE_M = 220;
export const MAX_DRAW_CALLS = 2;
/** Least distance between two signs, metres. */
export const MIN_SPACING_M = 12;
/** Night factor of the environment up to which the signs are dark, and from which they shine at full strength. */
export const GLOW_FROM = 0.3;
export const GLOW_FULL = 0.6;

/**
 * Where a sign may stand behind the outer face of its wall, metres. In front of it lie the parapet of the city (0.21 with its coping) and the
 * roof edge of skyline_craft (0.27). The machines of skyline_craft begin 2 m behind the wall.
 */
export const STAND = { front: 0.3, back: 1.95 } as const;
/** The lit box starts above the parapet and above both kinds of guard rail, the higher of which ends 1.6 m above the slab. */
export const LIFT_M = 1.75;

export type Zone = 'goryeodae_ro' | 'chamsari' | 'ogeori' | 'anam_ro';
export const ZONE_LABELS: Readonly<Record<Zone, string>> = {
  goryeodae_ro: '고려대로',
  chamsari: '참살이길 (고려대로24길)',
  ogeori: '안암오거리',
  anam_ro: '안암로',
};
export type Look = 'crimson' | 'amber' | 'teal' | 'coral' | 'ivory';
export type Icon = 'copy' | 'key' | 'book' | 'clock' | 'bowl' | 'mic' | 'bubble' | 'drumstick' | 'pad' | 'balls' | 'dumbbell' | 'peak' | 'brush' | 'camera' | 'letters' | 'dice';

export interface RoofSign {
  readonly id: string;
  readonly zone: Zone;
  /** Name on the sign. All of them are invented and describe a trade. */ readonly name: string;
  /** Main line as it is drawn. Upright signs stack its letters. */ readonly big: string;
  /** Upright signs: small line above the letters. */ readonly top?: string;
  /** Small line about what is sold. */ readonly sub: string;
  readonly look: Look;
  readonly icon: Icon;
  readonly upright: boolean;
  /** Size of the lit box, metres. */ readonly width: number;
  readonly height: number;
  /** World id of the house. */ readonly building: string;
  /** Point on the outer face of the wall below the middle of the sign. */ readonly x: number;
  readonly z: number;
  /** The wall looks towards (sin yaw, cos yaw). */ readonly yaw: number;
  /** Height of the roof slab on the map. */ readonly roofY: number;
}

type Place = readonly [building: string, x: number, z: number, yaw: number, roofY: number];
type Words = Pick<RoofSign, 'name' | 'big' | 'top' | 'sub' | 'look' | 'icon'>;
const flat = (id: string, zone: Zone, width: number, height: number, words: Words, [building, x, z, yaw, roofY]: Place): RoofSign => ({ id, zone, ...words, upright: false, width, height, building, x, z, yaw, roofY });
const tall = (id: string, zone: Zone, width: number, height: number, words: Words, place: Place): RoofSign => ({ ...flat(id, zone, width, height, words, place), upright: true });

export const ROOF_SIGNS: readonly RoofSign[] = [
  flat('copy', 'goryeodae_ro', 5.2, 1.4, { name: '안암 복사·제본', big: '안암 복사·제본', sub: '논문 제본 · 대형 출력 · 스캔', look: 'teal', icon: 'copy' }, ['71e29b44-4547-47b9-836e-e6b08429473e', -383.409, 225.588, -3.08736, 24.6652]),
  tall('estate', 'goryeodae_ro', 1.5, 4, { name: '안암역 부동산', big: '부동산', top: '안암역', sub: '원룸 · 전세', look: 'ivory', icon: 'key' }, ['f2b44b98-e046-4f24-bae3-76af4dd2fe93', -433.072, 199.846, 0.52135, 25.6443]),
  flat('books', 'goryeodae_ro', 4.4, 1.5, { name: '고대 서점', big: '고대 서점', sub: '전공 서적 · 헌책 매입', look: 'crimson', icon: 'book' }, ['vw17198-22265', -279.143, 221.2, -3.04493, 24.5406]),
  flat('study', 'goryeodae_ro', 5.8, 1.5, { name: '24시 스터디카페', big: '24시 스터디카페', sub: '1인석 · 그룹 스터디룸', look: 'ivory', icon: 'clock' }, ['vw16556-21871', -341.115, 197.926, 0.03707, 35.7767]),
  flat('tteok', 'chamsari', 4.6, 1.5, { name: '안암 떡볶이', big: '안암 떡볶이', sub: '떡볶이 · 순대 · 모둠 튀김', look: 'coral', icon: 'bowl' }, ['vw15698-23178', -423.818, 318.641, 1.58997, 29.6416]),
  tall('karaoke', 'chamsari', 1.6, 4.4, { name: '참살이 노래연습장', big: '노래연습장', top: '참살이', sub: '최신곡 완비', look: 'teal', icon: 'mic' }, ['86206ebe-7c56-4a51-a4a1-845ebfa2587b', -421, 401.95, 1.5708, 31.3919]),
  flat('comics', 'chamsari', 5.2, 1.4, { name: '참살이 만화카페', big: '참살이 만화카페', sub: '만화 · 라면 · 다락방', look: 'amber', icon: 'bubble' }, ['d856cd52-dd80-4917-bf6d-9a8a92bdba0e', -419.255, 422.89, 1.56184, 29.3685]),
  flat('chicken', 'chamsari', 5.2, 1.55, { name: '안암 치킨·호프', big: '안암 치킨·호프', sub: '옛날 통닭 · 생맥주', look: 'crimson', icon: 'drumstick' }, ['00755d04-e76b-493a-bd0d-96496259f616', -402.056, 524.419, -1.50854, 18.2576]),
  flat('pc', 'ogeori', 5.8, 1.7, { name: '호랑이 PC방', big: '호랑이 PC방', sub: '전 좌석 고사양 · 24시간', look: 'amber', icon: 'pad' }, ['x-og-77', -402, 557.5, -1.5708, 16.8104]),
  flat('billiards', 'ogeori', 4.6, 1.4, { name: '안암 당구장', big: '안암 당구장', sub: '대대 · 중대 · 포켓볼', look: 'teal', icon: 'balls' }, ['vw16562-25739', -349.335, 569.82, -2.20837, 13.8319]),
  flat('gym', 'ogeori', 5.6, 1.7, { name: '고대 헬스·PT', big: '고대 헬스·PT', sub: '웨이트 · 샤워실 · 학생 할인', look: 'crimson', icon: 'dumbbell' }, ['vw16755-25420', -324.803, 547.726, -0.61204, 27.8478]),
  tall('climbing', 'ogeori', 1.7, 4.6, { name: '고대 클라이밍', big: '클라이밍', top: '고대', sub: '일일 체험', look: 'coral', icon: 'peak' }, ['vw14910-26805', -498.498, 670.048, 2.27184, 24.9762]),
  flat('stationery', 'anam_ro', 5.4, 1.35, { name: '고려 문구·화방', big: '고려 문구·화방', sub: '필기구 · 미술 재료 · 제도 용품', look: 'ivory', icon: 'brush' }, ['vw19520-21608', -65.428, 162.844, -2.00644, 17.7]),
  tall('photo', 'anam_ro', 1.5, 3.8, { name: '안암 사진관', big: '사진관', top: '안암', sub: '증명 · 졸업', look: 'amber', icon: 'camera' }, ['vw18440-22313', -155.073, 234.985, 0.58724, 23.2371]),
  flat('language', 'anam_ro', 4.8, 1.6, { name: '안암 어학원', big: '안암 어학원', sub: '토익 · 회화 · 교환학생', look: 'teal', icon: 'letters' }, ['vw17332-23797', -267.125, 391.153, 0.97974, 27.9615]),
  flat('board', 'anam_ro', 5.4, 1.3, { name: '안암 보드게임카페', big: '안암 보드게임카페', sub: '보드게임 300종 · 음료', look: 'coral', icon: 'dice' }, ['vw16766-24693', -319.646, 462.995, 2.49665, 26.6061]),
];

/** A point of a sign's frame on the map. */
export function pointOf(s: Pick<RoofSign, 'x' | 'z' | 'yaw'>, u: number, z: number): readonly [x: number, z: number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + u * cos + z * sin, s.z - u * sin + z * cos];
}

/** 0 up to night = GLOW_FROM, 1 from GLOW_FULL on, without a jump in between. Anything that is not a number counts as day. */
export function glowOf(night: number | undefined): number {
  if (night === undefined || !Number.isFinite(night)) return 0;
  const t = Math.max(0, Math.min(1, (night - GLOW_FROM) / (GLOW_FULL - GLOW_FROM)));
  return t * t * (3 - 2 * t);
}
