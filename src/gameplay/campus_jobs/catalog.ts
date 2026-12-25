import type { Spot } from '../content.ts';

/**
 * Keys that this module keeps in SaveV1.progress:
 *   jobs.barista      finished shifts with at least one right drink
 *   jobs.study        finished study sessions
 *   jobs.press        filed articles
 *   jobs.studyDay     game day + 1 of the last study session
 *   jobs.pressSite    1-based place in PRESS_SITES of the open assignment, 0 without one
 */
export const BARISTA_KEY = 'jobs.barista';
export const STUDY_KEY = 'jobs.study';
export const PRESS_KEY = 'jobs.press';
export const STUDY_DAY_KEY = 'jobs.studyDay';
export const PRESS_SITE_KEY = 'jobs.pressSite';

/** Reasons of 'money.changed'. */
export const BARISTA_REASON = 'jobs:barista';
export const STUDY_REASON = 'jobs:study';
export const PRESS_REASON = 'jobs:press';

export type JobKind = 'barista' | 'study' | 'press';

export interface JobSpot {
  readonly id: string;
  readonly kind: JobKind;
  readonly label: string;
  readonly at: Spot;
}

/** Reach of E, metres. */
export const JOB_RADIUS = 2.2;

/**
 * All five places stand on the open pavement of public/data/world.json: outside buildings, drivable roads and terrain holes, and at
 * least 3 m from every other place that answers E. tests/gameplay/campus_jobs.test.ts measures all of it again.
 */
export const JOB_SPOTS: readonly JobSpot[] = [
  { id: 'cafe_chamsari', kind: 'barista', label: '참살이길 카페 테라스', at: [-403, 479] },
  { id: 'cafe_anam', kind: 'barista', label: '안암역 카페 테라스', at: [-375, 183] },
  { id: 'study_library', kind: 'study', label: '중앙도서관 앞 라운지', at: [0.5, -261] },
  { id: 'study_posco', kind: 'study', label: 'LG-POSCO경영관 앞 라운지', at: [76, -201] },
  { id: 'press_minju', kind: 'press', label: '민주광장 학보사 게시판', at: [-111, 97] },
];

export const START_TEXT: Readonly<Record<JobKind, string>> = {
  barista: '카페 알바 시작',
  study: '시험기간 집중 공부',
  press: '고대신문 오늘의 취재 받기',
};

// ---- cafe

export const SHIFT_S = 45;
export const SHIFT_ORDERS = 3;
/** How long the answer to an order stays before the next customer, seconds. */
export const ANSWER_S = 0.9;
/** Whoever walks this far from the counter has left the shift, metres. */
export const SHIFT_LEASH_M = 5;
/** Won for 0, 1, 2 and 3 right drinks. */
export const SHIFT_PAY: readonly number[] = [0, 4500, 6000, 7500];

export interface Drink {
  readonly id: string;
  readonly name: string;
  /** What a customer says who wants it, without its name. */
  readonly orders: readonly string[];
}

export const DRINKS: readonly Drink[] = [
  { id: 'iced_americano', name: '아이스 아메리카노', orders: ['얼음 가득, 원두랑 물만요. 오늘 밤새워야 해서요.', '제일 쓰고 시원한 걸로요. 팀플이 이미 달달하거든요.'] },
  { id: 'vanilla_latte', name: '바닐라 라떼', orders: ['우유 넣은 커피에 바닐라 시럽 두 번이요.', '커피는 마시고 싶은데 쓴 건 싫어요. 바닐라 향으로요.'] },
  { id: 'yuja_tea', name: '유자차', orders: ['커피 말고 유자청 듬뿍 넣은 따뜻한 차요.', '발표 전이라 목에 좋은 새콤한 차로 주세요.'] },
  { id: 'tiger_latte', name: '호랑이 라떼', orders: ['흑당 줄무늬가 어흥 하는 그 라떼요.', '고연전 이긴 기념이니까 줄무늬 있는 걸로요.'] },
  { id: 'choco_frappe', name: '초코 프라페', orders: ['카페인 빼고, 초콜릿이랑 얼음 갈아 주세요.', '당 떨어졌어요. 휘핑 올린 초콜릿으로요.'] },
  { id: 'berry_smoothie', name: '딸기 스무디', orders: ['빨간 과일 통째로 갈아 주세요. 씨까지요.', '아침 대신 과일 마실래요. 딸기 들어간 걸로요.'] },
];

export const CUSTOMERS: readonly string[] = [
  '경영학과 새내기', '국문과 3학년', '체육교육과 주장', '기계공학부 대학원생', '미디어학부 복학생', '의예과 2학년', '응원단 신입', '통계학과 조교',
];

// ---- study

export const STUDY_S = 8;
/** E may finish a session early from here on, seconds. The key press that began it must not end it too. */
export const STUDY_EARLY_S = 1.5;
/** Steps in this first moment do not count: whoever arrives running still has the key down. */
export const STUDY_SETTLE_S = 0.4;
/** Being pushed this far ends the session, metres. */
export const STUDY_LEASH_M = 0.9;
export const STUDY_BONUS = 1500;
export const STUDY_COOLDOWN_S = 90;
export const FOCUS_S = 180;
/** Stamina that comes back every second on top of the usual, as a share of the whole. */
export const FOCUS_STAMINA_PER_S = 0.05;

export const STUDY_LINES: readonly string[] = [
  '휴대폰을 뒤집어 놓고 첫 장을 폅니다.',
  '형광펜은 정말 중요한 줄에만 칠합니다.',
  '족보보다 강의록. 오늘만은 그렇습니다.',
  '옆자리 타자 소리가 빗소리처럼 들립니다.',
];

// ---- newspaper

export const PRESS_FEE = 5000;
export const PRESS_RADIUS_M = 18;

export interface PressSite {
  readonly id: string;
  readonly name: string;
  readonly at: Spot;
  readonly headlines: readonly string[];
}

export const PRESS_SITES: readonly PressSite[] = [
  { id: 'main_hall', name: '본관', at: [-146, -130], headlines: ['본관 앞 비둘기, 올해도 무단 청강 계속', '본관 잔디 "들어가지 마시오", 잔디만 못 읽어'] },
  { id: 'central_library', name: '중앙도서관', at: [7.9, -273.1], headlines: ['열람실 만석, 앉아 있는 건 가방 214개', '도서관 연체료, 마침내 책값 추월'] },
  { id: 'inchon_hall', name: '인촌기념관', at: [-278, -149], headlines: ['인촌기념관 언덕, 지각생 하체 훈련장으로 재평가', '인촌기념관 계단서 시작한 고백, 메아리가 먼저 거절'] },
  { id: 'tiger_statue', name: '호상', at: [-216, 22.5], headlines: ['호상 만지면 A+? 본지 기자 세 번 만지고 C+', '호랑이상 단독 인터뷰 "어흥" 외 답변 거부'] },
  { id: 'central_plaza', name: '중앙광장', at: [-34, 4], headlines: ['중앙광장 돗자리, 공강 시간표보다 빨리 매진', '잔디밭 짜장면 배달, 새내기보다 길 잘 찾아'] },
  { id: 'lg_posco', name: '경영관', at: [83.3, -206.8], headlines: ['경영관 팀플, 세 시간 회의 끝에 다음 회의 확정', '케이스 스터디 결론 "소통 부족", 조원끼리도 몰라'] },
];
