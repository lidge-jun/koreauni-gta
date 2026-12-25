/**
 * 고려대 숨은 호랑이 배지 15종: where they hide, what they pay and how SaveV1 remembers them.
 *
 * Every position was checked against public/data/world.json and is checked again by tests/gameplay/tiger_badges.test.ts:
 * outdoors on dry ground, outside buildings and terrain holes, at least 1.5 m from every carriageway and 2.5 m from every
 * interaction, and connected to the main gate on foot.
 */
export const MODULE_NAME = 'tiger_badges';

export interface TigerBadge {
  /** Stored as SaveV1.progress['badge.<id>'] = 1. */
  readonly id: string;
  /** Part of the campus or of Anam-dong it belongs to. */
  readonly zone: string;
  readonly name: string;
  readonly at: readonly [x: number, z: number];
  /** Shown when the badge is found. */
  readonly line: string;
}

export interface BadgeMilestone {
  /** Number of badges that pays the bonus. */
  readonly at: number;
  readonly bonusWon: number;
  readonly title: string;
  readonly line: string;
}

/** Metres on the ground plane. */
export const PICKUP_RADIUS_M = 1.7;
/** A player in the station below or on a roof above does not reach a badge. */
export const PICKUP_HEIGHT_M = 2.5;
/** Within this distance an undiscovered badge can be heard. */
export const SENSE_RADIUS_M = 12;
export const SENSE_COOLDOWN_S = 6;

export const BADGE_REWARD_WON = 2000;
export const BADGE_REWARD_REASON = 'tiger_badge';
export const BADGE_BONUS_REASON = 'tiger_badge_milestone';

export const BADGE_COUNT_KEY = 'badges.count';
export const badgeKey = (id: string): string => 'badge.' + id;

export const TIGER_BADGES: readonly TigerBadge[] = [
  { id: 'main_gate', zone: '정문', name: '새내기 호랑이', at: [9, -4], line: '정문 옆 잔디에서 새내기를 기다리던 배지입니다.' },
  { id: 'central_plaza', zone: '중앙광장', name: '호랑이길 호랑이', at: [-36, 27], line: '이름대로 호랑이길 옆에 숨어 있었습니다.' },
  { id: 'main_hall', zone: '본관', name: '석탑 호랑이', at: [-117, -129], line: '본관 앞 잔디를 1934년부터 지켜봤다고 합니다.' },
  { id: 'inchon_hall', zone: '인촌기념관', name: '무대 뒤 호랑이', at: [-254, -181], line: '인촌기념관 옆 숲에서 공연 소리를 듣고 있었습니다.' },
  { id: 'central_library', zone: '중앙도서관', name: '밤샘 호랑이', at: [-29, -254], line: '도서관 자리를 못 잡아 밖에서 밤을 새웠습니다.' },
  { id: 'squirrel_path', zone: '다람쥐길', name: '도토리 호랑이', at: [-195, -128], line: '다람쥐 몰래 도토리를 세고 있었습니다.' },
  { id: 'aegineung', zone: '애기능', name: '산책 호랑이', at: [-642, 484], line: '애기능 산책로를 하루에 세 바퀴씩 돕니다.' },
  { id: 'hana_square', zone: '하나스퀘어', name: '이공계 호랑이', at: [-739, 358], line: '하나스퀘어 위에서 실험 결과를 기다립니다.' },
  { id: 'hwajeong_gym', zone: '화정체육관', name: '응원단 호랑이', at: [-753, -439], line: '화정체육관 앞에서 응원 동작을 연습합니다.' },
  { id: 'anam_hospital', zone: '안암병원', name: '백의의 호랑이', at: [-685, 198], line: '안암병원 앞에서 모두의 쾌유를 빌고 있습니다.' },
  { id: 'chamsari_street', zone: '참살이길', name: '단골 호랑이', at: [-441, 490], line: '참살이길 뒷골목 맛집을 전부 외웁니다.' },
  { id: 'anam_ogeori', zone: '안암오거리', name: '신호 대기 호랑이', at: [-449, 636], line: '안암오거리의 모든 신호를 기억합니다.' },
  { id: 'law_back_gate', zone: '법후', name: '판례 호랑이', at: [-138, -320], line: '법대 후문에서 판례를 외우다 잠들었습니다.' },
  { id: 'korea_univ_station', zone: '고려대역', name: '첫차 호랑이', at: [175, -166], line: '고려대역에서 늘 첫차를 탑니다.' },
  { id: 'gaeunsa_entrance', zone: '개운사입구', name: '풍경 소리 호랑이', at: [-411, 275], line: '개운사 풍경 소리가 들리는 길목을 좋아합니다.' },
];
export const BADGE_TOTAL = TIGER_BADGES.length;

export const GUARDIAN_TITLE = '안암 호랑이 수호자';
export const BADGE_MILESTONES: readonly BadgeMilestone[] = [
  { at: 5, bonusWon: 5000, title: '호랑이 배지 5개 달성', line: '호랑이들이 당신을 알아보기 시작했습니다.' },
  { at: 10, bonusWon: 10000, title: '호랑이 배지 10개 달성', line: '이제 다섯 마리만 더 찾으면 됩니다.' },
  { at: 15, bonusWon: 25000, title: GUARDIAN_TITLE, line: '숨은 호랑이 배지 15개를 모두 찾았습니다. 축하합니다!' },
];
