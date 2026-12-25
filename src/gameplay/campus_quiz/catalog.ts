/**
 * Questions, places and rewards of the campus quiz.
 *
 * Keys that this module keeps in SaveV1.progress:
 *   quiz.solved     bit n is set once the question with index n has been answered correctly, 0..1048575
 *   quiz.reward10   1 after the bonus for ten questions was paid
 *   quiz.reward20   1 after the bonus for all twenty was paid
 */
export const MODULE_NAME = 'campus_quiz';
export const SOLVED_KEY = 'quiz.solved';
export const REWARD10_KEY = 'quiz.reward10';
export const REWARD20_KEY = 'quiz.reward20';

/** Start of every reason in 'money.changed' and 'credits.changed'. */
export const QUIZ_REASON = 'quiz:';
export const ROUND_SIZE = 3;
export const RIGHT_WON = 500;
export const PERFECT_WON = 1000;
export const PERFECT_CREDITS = 1;

export interface QuizMilestone {
  readonly at: number;
  readonly key: string;
  readonly won: number;
  readonly title: string;
}
export const MILESTONES: readonly QuizMilestone[] = [
  { at: 10, key: REWARD10_KEY, won: 3000, title: '안암 상식왕' },
  { at: 20, key: REWARD20_KEY, won: 5000, title: '고대 박사' },
];

export const PROMPT_TEXT = '고대 상식 퀴즈 도전';

// ---- places

export type Spot = readonly [x: number, z: number];
export interface QuizSpot {
  readonly id: string;
  readonly label: string;
  readonly at: Spot;
  /** The question mark on the ground is read by somebody who looks towards (-sin yaw, -cos yaw). */
  readonly yaw: number;
}

/** Reach of E, metres. */
export const QUIZ_RADIUS_M = 2.5;
/** Walking this far from the marker closes the card, metres. */
export const LEASH_M = 5;
/** A floor above or below the marker is out of reach, metres. */
export const FLOOR_M = 2.4;
export const MIN_SPOT_CLEARANCE_M = 3.5;
export const CULL_DISTANCE_M = 110;
export const MARKER_RADIUS_M = 0.75;

/**
 * Searched on public/data/world.json: level open ground outside buildings, roadways, terrain openings, stairs, water and doorways, and away
 * from everything else that answers E. tests/gameplay/campus_quiz.test.ts measures all of it again. The terrace of 인촌기념관 lies 1.5 m
 * above the terrain and is known only to its own model, so that marker keeps to the path beside it.
 */
export const QUIZ_SPOTS: readonly QuizSpot[] = [
  { id: 'main_gate', label: '정문 중앙광장', at: [-29, 20.5], yaw: 0.83 },
  { id: 'main_hall', label: '본관 앞', at: [-123.5, -124], yaw: 0.83 },
  { id: 'inchon_hall', label: '인촌기념관 앞', at: [-256, -165.5], yaw: 1.4 },
  { id: 'hana_square', label: '하나스퀘어 앞', at: [-672, 328.5], yaw: 3.14 },
];

// ---- questions

export type QuizCategory = 'history' | 'campus' | 'anam' | 'culture';
export const CATEGORY_LABELS: Readonly<Record<QuizCategory, string>> = { history: '역사', campus: '캠퍼스', anam: '안암', culture: '고대문화' };

export interface QuizQuestion {
  /** Bit in the save. Never reorder. */
  readonly index: number;
  readonly id: string;
  readonly category: QuizCategory;
  readonly text: string;
  readonly choices: readonly [string, string, string, string];
  /** Index into choices. */
  readonly answer: 0 | 1 | 2 | 3;
  /** One line that is shown after the answer. */
  readonly note: string;
}

type Row = Omit<QuizQuestion, 'index'>;
const ROWS: readonly Row[] = [
  // History. Sources: 고려대학교 대학 개황, 고려대학교 연혁.
  {
    id: 'founded', category: 'history', text: '고려대학교의 전신인 보성전문학교가 설립된 해는?',
    choices: ['1885년', '1905년', '1919년', '1932년'], answer: 1, note: '보성전문학교는 1905년에 설립됐고, 고려대학교는 이 해를 개교 연도로 삼습니다.',
  },
  {
    id: 'founder', category: 'history', text: '보성전문학교를 설립한 인물은?',
    choices: ['안창호', '서재필', '이용익', '조만식'], answer: 2, note: '대한제국의 관료였던 이용익이 보성전문학교를 설립했습니다.',
  },
  {
    id: 'inchon', category: 'history', text: "인촌기념관의 '인촌'은 누구의 호일까요?",
    choices: ['김성수', '이용익', '손병희', '박동진'], answer: 0, note: '인촌 김성수는 1932년 재단법인 중앙학원의 보성전문학교 인수를 이끌었습니다.',
  },
  {
    id: 'university', category: 'history', text: "종합대학 인가를 받아 '고려대학교'라는 교명을 쓰기 시작한 해는?",
    choices: ['1934년', '1946년', '1953년', '1960년'], answer: 1, note: '1946년 8월 종합대학 설립 인가를 받으며 교명을 고려대학교로 정했습니다.',
  },
  {
    id: 'april18', category: 'history', text: '4.18 기념탑이 기리는 고려대 학생 시위가 도화선이 된 역사적 사건은?',
    choices: ['3·1운동', '6·10 만세운동', '4·19혁명', '5·18 민주화운동'], answer: 2, note: '1960년 4월 18일 고려대 학생들의 시위는 이튿날 4·19혁명으로 이어졌습니다.',
  },
  // Campus. Sources: 고려대학교 지속가능원, 성북마을아카이브, 장서각, the places of this repository.
  {
    id: 'main_hall', category: 'campus', text: '고려대학교 본관이 사적으로 지정될 때 받은 번호는?',
    choices: ['제285호', '제286호', '제284호', '제124호'], answer: 0, note: '본관은 박동진이 설계해 1934년 준공했고, 1981년 사적 제285호로 지정됐습니다.',
  },
  {
    id: 'aegineung', category: 'campus', text: '자연계 캠퍼스의 애기능은 정조의 어느 후궁이 묻혔던 자리일까요?',
    choices: ['의빈 성씨', '수빈 박씨', '화빈 윤씨', '원빈 홍씨'], answer: 3, note: '원빈 홍씨의 묘인 인명원이 있던 자리이며, 묘는 1950년 서삼릉으로 옮겼습니다.',
  },
  {
    id: 'hana_square', category: 'campus', text: '지하에 학생 복지·학습 공간을 둔 하나스퀘어가 있는 곳은?',
    choices: ['인문사회계 캠퍼스', '세종캠퍼스', '자연계 캠퍼스', '구로병원'], answer: 2, note: '하나스퀘어는 안암의 자연계 캠퍼스에 있는 지하 복합 공간입니다.',
  },
  {
    id: 'central_plaza', category: 'campus', text: '정문 안쪽에 있으며, 지상은 잔디광장이고 지하는 학습·편의 공간인 곳은?',
    choices: ['민주광장', '중앙광장', '화정체육관', '녹지운동장'], answer: 1, note: '중앙광장은 인문사회계 캠퍼스의 중심 광장으로, 지하에 열람실과 편의시설이 있습니다.',
  },
  {
    id: 'squirrel_path', category: 'campus', text: '본관 뒤편에서 인촌기념관 쪽으로 이어지는 교내 산책로의 이름은?',
    choices: ['호랑이길', '까치길', '토끼길', '다람쥐길'], answer: 3, note: '숲을 끼고 본관과 인촌기념관 사이를 잇는 이 길을 다람쥐길이라고 부릅니다.',
  },
  // Anam. Sources: 서울 지하철 6호선, the road names of world.json.
  {
    id: 'anam_line', category: 'anam', text: '안암역을 지나는 서울 지하철 노선은?',
    choices: ['1호선', '2호선', '4호선', '6호선'], answer: 3, note: '안암역은 서울 지하철 6호선의 역입니다.',
  },
  {
    id: 'next_station', category: 'anam', text: '지하철 안암역과 선로로 바로 이어진 이웃 역은?',
    choices: ['제기동역', '고려대역', '성신여대입구역', '월곡역'], answer: 1, note: '6호선은 보문역, 안암역, 고려대역 순서로 이어집니다.',
  },
  {
    id: 'chamsari', category: 'anam', text: '안암의 대학가 골목 참살이길에 붙은 도로명은?',
    choices: ['고려대로24길', '안암로5길', '개운사길', '안암로12길'], answer: 0, note: '안암역 근처의 상권 골목인 고려대로24길을 흔히 참살이길이라고 부릅니다.',
  },
  {
    id: 'district', category: 'anam', text: '고려대학교 안암캠퍼스가 있는 안암동은 서울의 어느 구에 속할까요?',
    choices: ['종로구', '강북구', '성북구', '노원구'], answer: 2, note: '안암동은 서울특별시 성북구에 속합니다.',
  },
  {
    id: 'station_name', category: 'anam', text: '안암역 이름 옆 괄호 안에 함께 적는 이름은?',
    choices: ['고대병원앞', '종암', '돈암', '서울과기대'], answer: 0, note: "안암역의 부역명은 '고대병원앞'이며, 고려대 안암병원이 가까이 있습니다.",
  },
  // Culture. Sources: the school motto, colour and animal, 정기 고연전.
  {
    id: 'ipselenti', category: 'culture', text: '고려대학교 응원단이 주관하는 응원 축제의 이름은?',
    choices: ['아카라카', '입실렌티', '에스카라', '라치오스'], answer: 1, note: '입실렌티는 고려대 학생들이 함께 응원가를 부르고 춤추는 응원 축제입니다.',
  },
  {
    id: 'tiger', category: 'culture', text: "교내 조형물 '호상'이 나타내는 동물은?",
    choices: ['독수리', '사자', '곰', '호랑이'], answer: 3, note: '호상은 호랑이상이라는 뜻이며, 호랑이는 고려대학교를 상징하는 동물입니다.',
  },
  {
    id: 'crimson', category: 'culture', text: '고려대학교를 상징하는 색은?',
    choices: ['크림슨', '로열 블루', '포레스트 그린', '오렌지'], answer: 0, note: '고려대학교의 교색은 짙은 붉은빛의 크림슨입니다.',
  },
  {
    id: 'motto', category: 'culture', text: '고려대학교의 교훈은?',
    choices: ['진리는 나의 빛', '의에 죽고 참에 살자', '자유·정의·진리', '진리가 너희를 자유케 하리라'], answer: 2, note: '고려대학교의 교훈은 자유·정의·진리입니다.',
  },
  {
    id: 'rivalry', category: 'culture', text: '정기 고연전에서 겨루는 다섯 종목에 들지 않는 것은?',
    choices: ['야구', '배구', '럭비', '아이스하키'], answer: 1, note: '정기전은 야구, 농구, 아이스하키, 럭비, 축구 다섯 종목으로 치릅니다.',
  },
];

export const QUESTIONS: readonly QuizQuestion[] = ROWS.map((q, index) => ({ index, ...q }));
export const QUESTION_COUNT = QUESTIONS.length;
export const ALL_SOLVED = 2 ** QUESTION_COUNT - 1;

/** The set of solved questions in a stored value. Values that no game could have written count as nothing solved. */
export const readMask = (value: unknown): number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= ALL_SOLVED ? value : 0;

export function countSolved(mask: number): number {
  let n = 0;
  for (const q of QUESTIONS) if (mask & (1 << q.index)) n++;
  return n;
}

/** Entries of a list in random order. */
export function shuffled<T>(list: readonly T[], rng: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const k = Math.min(i, Math.floor(rng() * (i + 1)));
    [out[i], out[k]] = [out[k]!, out[i]!];
  }
  return out;
}

/** Three different questions. Those that are not solved yet come first. */
export function drawRound(mask: number, rng: () => number): QuizQuestion[] {
  const isOpen = (q: QuizQuestion): boolean => (mask & (1 << q.index)) === 0;
  return [...shuffled(QUESTIONS.filter(isOpen), rng), ...shuffled(QUESTIONS.filter((q) => !isOpen(q)), rng)].slice(0, ROUND_SIZE);
}
