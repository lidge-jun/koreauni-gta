/**
 * What the people of the campus know: what the player has done so far, and what is new around Anam.
 *
 * deedsOf() sums up SaveV1.progress once, when a talk begins. openingOf() and storyOf() choose the words. dialogue.ts calls them only for
 * a context that carries deeds, so every older caller keeps the lines it had. Numbers and names come from the modules that own them.
 * The words of dialogue_campus_v3.ts join in only for a context that carries deedsV3, those of dialogue_campus_v4.ts only for deedsV4, and
 * those of dialogue_campus_v5.ts only for deedsV5.
 */
import type { Role } from '../../actors/npc_roles.ts';
import type { SavePort } from '../../contracts/save.ts';
import { LINE_SIGNS, SHELTER_COUNT } from '../../places/anam_bus_shelters/sites.ts';
import { COMPLETE_TITLE as GOURMET, countTasted, STALL_COUNT, STALL_SITES, TASTED_KEY, tastedMask } from '../../places/anam_food_stalls/sites.ts';
import { BIKE_STATIONS, BIKES_PER_STATION } from '../../places/campus_bike_stations/sites.ts';
import { BOARD_COUNT, COLLECTION_TITLE as NEWSHOUND, countRead, READ_KEY, readMask } from '../../places/campus_boards/sites.ts';
import { CLOCK_SITES } from '../../places/campus_clocks/sites.ts';
import { BOOTH_COUNT } from '../../places/campus_club_fair/sites.ts';
import { countSeen, SEEN_KEY, seenMask, VIEW_COUNT } from '../../places/campus_viewpoints/sites.ts';
import { COMPLETE_TITLE as DRIVER, MAX_KMH, MAX_STARS, recordKey, SPEED_TRAPS, starsFor, TOTAL_STARS, TRAP_COUNT } from '../anam_speed_traps/catalog.ts';
import { CODEX_COUNT, CODEX_RANK_KEY, CODEX_RANKS, codexKey } from '../campus_codex/catalog.ts';
import { BARISTA_KEY, PRESS_KEY, SHIFT_ORDERS, SHIFT_S, STUDY_KEY } from '../campus_jobs/catalog.ts';
import { countSolved, MILESTONES, QUESTION_COUNT, readMask as solvedMask, ROUND_SIZE, SOLVED_KEY } from '../campus_quiz/catalog.ts';
import { RIDES_KEY, ridesOf, STOPS } from '../campus_shuttle_travel/catalog.ts';
import { ALL3_KEY, ALL3_TITLE, SPORT_SPOTS, STAIRS } from '../campus_sports/catalog.ts';
import { EVENT_COUNT } from '../dynamic_events/catalog.ts';
import { ANAM_12_LANDMARKS, PHOTO_COMPLETE_TITLE as PHOTOGRAPHER, photoStampKey } from '../photo_challenge/catalog.ts';
import { deedsV3Of, isLocalV3, linesV3For, NO_DEEDS_V3, praiseV3For } from './dialogue_campus_v3.ts';
import { deedsV4Of, isLocalV4, linesV4For, NO_DEEDS_V4, praiseV4For } from './dialogue_campus_v4.ts';
import { deedsV5Of, isLocalV5, linesV5For, NO_DEEDS_V5, praiseV5For } from './dialogue_campus_v5.ts';
import { pickDet } from './types.ts';
import type { CampusZone, DialogueContext, TimeBand } from './types.ts';

// ---- what the player has done

export type DeedId =
  | 'legend' | 'titled' | 'photo_all' | 'quiz_half' | 'quiz_all' | 'stalls_all' | 'speed_stars' | 'speed_all' | 'shuttle_regular'
  | 'views_all' | 'boards_all' | 'press' | 'barista' | 'study' | 'sports_all' | 'night_clock' | 'night_plaza';
export type CampusDeeds = ReadonlySet<DeedId>;
export const NO_DEEDS: CampusDeeds = new Set<DeedId>();

/** Index into CODEX_RANKS from which people notice a title: the upper half of the list. */
export const TITLED_FROM = Math.floor(CODEX_RANKS.length / 2);
/** From this ride on the driver of the shuttle greets first. */
export const REGULAR_RIDES = 5;
/** Milestones of campus_codex for a walk after dark. */
export const NIGHT_CLOCK_ID = 'campus_clock_night', NIGHT_PLAZA_ID = 'night_democracy';

/** Reads anything. A value that no game could have written counts as nothing done. Of two steps of one deed only the higher one is told. */
export function deedsOf(progress: unknown): CampusDeeds {
  if (typeof progress !== 'object' || progress === null) return NO_DEEDS;
  const p = progress as Readonly<Record<string, unknown>>;
  const num = (key: string): number => { const v = p[key]; return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0; };
  const rank = Math.floor(num(CODEX_RANK_KEY)), quiz = countSolved(solvedMask(p[SOLVED_KEY]));
  // Records are kept in tenths of a km/h.
  const stars = SPEED_TRAPS.reduce((n, t) => n + starsFor(t, Math.min(MAX_KMH * 10, Math.round(num(recordKey(t.id))))), 0);
  const done: Readonly<Record<DeedId, boolean>> = {
    legend: rank === CODEX_RANKS.length - 1,
    titled: rank >= TITLED_FROM && rank < CODEX_RANKS.length - 1,
    photo_all: ANAM_12_LANDMARKS.every((l) => num(photoStampKey(l.id)) > 0),
    quiz_half: quiz >= MILESTONES[0]!.at && quiz < QUESTION_COUNT,
    quiz_all: quiz === QUESTION_COUNT,
    stalls_all: countTasted(tastedMask(p[TASTED_KEY])) === STALL_COUNT,
    speed_stars: stars >= MAX_STARS && stars < TOTAL_STARS,
    speed_all: stars === TOTAL_STARS,
    shuttle_regular: ridesOf(num(RIDES_KEY)) >= REGULAR_RIDES,
    views_all: countSeen(seenMask(p[SEEN_KEY])) === VIEW_COUNT,
    boards_all: countRead(readMask(p[READ_KEY])) === BOARD_COUNT,
    press: num(PRESS_KEY) > 0, barista: num(BARISTA_KEY) > 0, study: num(STUDY_KEY) > 0, sports_all: num(ALL3_KEY) > 0,
    night_clock: num(codexKey(NIGHT_CLOCK_ID)) > 0, night_plaza: num(codexKey(NIGHT_PLAZA_ID)) > 0,
  };
  return new Set((Object.keys(done) as DeedId[]).filter((id) => done[id]));
}

/** One look at a save. A save that is missing, broken or out of reach is one without deeds. */
export function readDeeds(save: Pick<SavePort, 'read'>): CampusDeeds {
  try {
    const r = save.read();
    return r.status === 'ok' ? deedsOf(r.save.progress) : NO_DEEDS;
  } catch { return NO_DEEDS; }
}

/** What a talk needs to know about the player: the deeds of both sets. */
export type TalkDeeds = Required<Pick<DialogueContext, 'deeds' | 'deedsV3'>>;
export const talkDeedsOf = (progress: unknown): TalkDeeds => ({ deeds: deedsOf(progress), deedsV3: deedsV3Of(progress) });
/** Both sets from a single look at a save. */
export function readTalkDeeds(save: Pick<SavePort, 'read'>): TalkDeeds {
  try {
    const r = save.read();
    if (r.status === 'ok') return talkDeedsOf(r.save.progress);
  } catch { /* The same as no save. */ }
  return { deeds: NO_DEEDS, deedsV3: NO_DEEDS_V3 };
}

/**
 * The same with the fourth set. This is what a talk in the running game uses: npc_talk.ts puts the whole answer into the context of the talk.
 * Real progress therefore brings the fifth set along. Without any the answer is what it always was.
 */
export type TalkDeedsV4 = Required<Pick<DialogueContext, 'deeds' | 'deedsV3' | 'deedsV4'>> & Pick<DialogueContext, 'deedsV5'>;
export const talkDeedsV4Of = (progress: unknown): TalkDeedsV4 => (typeof progress === 'object' && progress !== null
  ? talkDeedsV5Of(progress)
  : { ...talkDeedsOf(progress), deedsV4: deedsV4Of(progress) });
/** The first four sets from a single look at a save, and the fifth if the save can be read. */
export function readTalkDeedsV4(save: Pick<SavePort, 'read'>): TalkDeedsV4 {
  try {
    const r = save.read();
    if (r.status === 'ok') return talkDeedsV4Of(r.save.progress);
  } catch { /* The same as no save. */ }
  return { deeds: NO_DEEDS, deedsV3: NO_DEEDS_V3, deedsV4: NO_DEEDS_V4 };
}

/** All five sets, whatever the progress looks like. */
export type TalkDeedsV5 = Required<TalkDeedsV4>;
export const talkDeedsV5Of = (progress: unknown): TalkDeedsV5 => ({ ...talkDeedsOf(progress), deedsV4: deedsV4Of(progress), deedsV5: deedsV5Of(progress) });
/** All five sets from a single look at a save. */
export const readTalkDeedsV5 = (save: Pick<SavePort, 'read'>): TalkDeedsV5 => ({ deedsV5: NO_DEEDS_V5, ...readTalkDeedsV4(save) });

// ---- names and numbers

/** A renamed id must not leave a wrong fact behind, so it is an error. */
function site<T extends { readonly id: string }>(list: readonly T[], id: string): T {
  const found = list.find((q) => q.id === id);
  if (!found) throw new Error('dialogue_campus: no site ' + id);
  return found;
}
const bike = (id: string): string => site(BIKE_STATIONS, id).number;
const price = (id: string): string => site(STALL_SITES, id).priceWon.toLocaleString('ko-KR') + '원';
const { seoul_273: BRANCH, seoul_144: TRUNK } = LINE_SIGNS;
const LEGEND = CODEX_RANKS.at(-1)!.title, ROOKIE = CODEX_RANKS[0]!.title, SCHOLAR = MILESTONES.at(-1)!.title;
const HALF = MILESTONES[0]!.at, SIGHTS = ANAM_12_LANDMARKS.length, STOP_COUNT = STOPS.length, CLOCK_COUNT = CLOCK_SITES.length;

// ---- people who recognise the player

export interface Recognition { readonly deed: DeedId; readonly roles: readonly Role[]; readonly text: string }
const knows = (deed: DeedId, roles: Role | readonly Role[], text: string): Recognition => ({ deed, roles: typeof roles === 'string' ? [roles] : roles, text });

export const RECOGNITIONS: readonly Recognition[] = [
  knows('legend', ['student_m', 'student_f', 'student_padding'], `헐, ‘${LEGEND}’ 맞죠? 고대 생활 도감 ${CODEX_COUNT}종 얘기만 나오면 다들 그 이름을 대던데, 실물은 처음 봐요!`),
  knows('legend', 'cheerleader', `‘${LEGEND}’ 등장! 민주광장 응원석 맨 앞줄은 비워 뒀어요. 다 같이 이름 한 번 외쳐 드릴까요?`),
  knows('legend', 'graduate', `‘${LEGEND}’이라니, 저는 졸업할 때까지 못 단 칭호예요. 학사모 던지기 전에 사인 한 장 받아 둘게요!`),
  knows('legend', 'professor', `자네가 그 ‘${LEGEND}’인가? 교수회관에서도 자네 이야기가 나왔네. 이제 전공 책도 그만큼 채워 보게.`),
  knows('titled', ['student_m', 'student_f', 'student_padding'], `생활 도감 칭호가 벌써 상위권이던데요? 저는 아직 ‘${ROOKIE}’라서 마주칠 때마다 괜히 인사드리고 싶어요.`),
  knows('titled', 'cheerleader', '도감 상위 칭호 단 분이죠? 걸음걸이에서 티가 나요. 응원단에 딱 필요한 기세인데, 민주광장에서 한 번 뛰어 볼래요?'),
  knows('titled', 'graduate', '도감 칭호 봤어요. 저는 졸업반인데 저보다 학교를 더 잘 아시네요. 오늘은 제가 캠퍼스 안내를 받아야겠어요.'),
  knows('photo_all', 'graduate', `안암 ${SIGHTS}경 스탬프를 다 모은 분이죠? 본관 앞에서 졸업 사진 한 장만 부탁드려도 될까요? 구도는 믿고 맡길게요!`),
  knows('photo_all', 'student_f', `‘${PHOTOGRAPHER}’ 맞죠? 안암 ${SIGHTS}경 중에 참살이길 야경은 어떻게 찍었어요? 저는 늘 손가락이 같이 나와요.`),
  knows('photo_all', 'barista', `안암 ${SIGHTS}경을 완주한 분이죠? 카페 벽에 걸 사진을 찾던 중인데 법후 골목 사진 한 장만 걸게 해 주세요!`),
  knows('photo_all', 'nurse', `안암 ${SIGHTS}경에 저희 병원 메디컴플렉스도 들어간다면서요? 전부 찍은 분은 처음 봬요. 병동에도 한 장 걸고 싶네요.`),
  knows('quiz_half', 'ta', `고대 상식 퀴즈 ${HALF}문항 고지를 밟으셨죠? 조교실에 소문이 돌았어요. 남은 문제도 이 기세로 가시죠!`),
  knows('quiz_half', 'professor', `상식 퀴즈를 ${HALF}문항 이상 맞혔다더군. 기초가 탄탄하구먼. 남은 문항도 서두르지 말고 풀어 보게.`),
  knows('quiz_all', 'professor', `고대 상식 퀴즈 ${QUESTION_COUNT}문항을 모두 맞혔다지? ‘${SCHOLAR}’라는 칭호가 아깝지 않네. 다음 학기 특강을 부탁해도 되겠나?`),
  knows('quiz_all', 'ta', `‘${SCHOLAR}’님 오셨다! 퀴즈 ${QUESTION_COUNT}문항을 전부 맞힌 분이라고 연구실이 떠들썩했어요. 저는 논문도 아직인데…`),
  knows('quiz_all', 'student_m', `상식 퀴즈 ${QUESTION_COUNT}문항 다 맞힌 분이죠? 저 다음 주에 교양 시험인데 제발 과외 한 번만 해 주세요!`),
  knows('stalls_all', 'shopkeeper', `야식 포차 ${STALL_COUNT}곳을 다 돈 미식가가 왔네! 포차 사장님들이 칭찬을 얼마나 하는지 몰라. 오늘은 우리 가게도 평가해 줘요.`),
  knows('stalls_all', 'student_padding', `‘${GOURMET}’ 맞죠? 포차 ${STALL_COUNT}곳을 완주했다면서요. 토스트부터 컵밥까지 순서 좀 알려 주세요, 오늘 따라 돌게요!`),
  knows('stalls_all', 'rider', `야식 포차 ${STALL_COUNT}곳 다 가 본 분이죠? 저도 콜 끝나면 안암역 어묵 국물로 마무리해요. 다음엔 같이 한 그릇 하시죠!`),
  knows('speed_stars', 'rider', '스피드 단속에서 별을 여러 개 모았다면서요? 기사들 사이에서도 얘기가 돌아요. 그래도 골목에서는 꼭 서행입니다!'),
  knows('speed_stars', 'guard', '단속 카메라에 별이 여러 개 찍혔던데 본인 맞으시죠? 실력은 알겠으니 캠퍼스 안에서는 천천히 부탁드립니다.'),
  knows('speed_all', 'rider', `스피드 단속 ${TRAP_COUNT}곳에서 별 ${TOTAL_STARS}개! ‘${DRIVER}’를 여기서 만나네요. 제 헬멧에 사인 하나만 해 주세요!`),
  knows('speed_all', 'guard', `단속 ${TRAP_COUNT}곳 별 ${TOTAL_STARS}개를 다 모은 분이군요. 경비실에서도 유명합니다. 기록은 충분하니 이제 안전운전으로 전설이 되어 주세요.`),
  knows('speed_all', 'doctor', `단속 구간 별 ${TOTAL_STARS}개를 모은 전설의 드라이버라면서요? 운전 실력은 인정하지만 응급실에서는 절대 만나지 맙시다.`),
  knows('shuttle_regular', 'student_f', '고대셔틀에서 자주 뵌 분 같아요! 기사님이 먼저 인사하시던데요? 저도 셔틀 단골 되면 언덕 걱정은 끝이겠죠?'),
  knows('shuttle_regular', 'nurse', '셔틀 단골이시라면서요? 저도 출근할 때 고대셔틀을 타요. 안암병원 정류장에서 만나면 꼭 인사해요!'),
  knows('shuttle_regular', 'guard', `고대셔틀 기사님이 단골이라고 자랑하시던 분이네요. 정류장 ${STOP_COUNT}곳 순서는 저보다 잘 아시겠습니다.`),
  knows('views_all', 'graduate', `캠퍼스 전망대 ${VIEW_COUNT}곳을 다 봤다면서요? 저도 졸업 전에 인촌기념관 언덕에서 노을을 한 번 더 보려고요.`),
  knows('views_all', 'doctor', `전망대 ${VIEW_COUNT}곳을 전부 도셨다고요? 유산소 운동으로 그만한 게 없습니다. 심폐 기능은 걱정 없겠어요.`),
  knows('boards_all', 'student_m', `게시판 ${BOARD_COUNT}곳을 전부 읽은 ‘${NEWSHOUND}’이 있다던데 혹시 본인이세요? 요즘 제일 뜨거운 글이 뭐예요?`),
  knows('boards_all', 'professor', `교내 게시판 ${BOARD_COUNT}곳의 대자보를 끝까지 읽었다니 기특하군. 마지막 줄까지 읽는 학생이 요즘 귀하다네.`),
  knows('press', 'professor', '고대신문에 실린 자네 기사 잘 읽었네. 첫 문장이 좋더군. 다음에는 우리 연구실도 취재하러 오게.'),
  knows('press', 'student_f', '고대신문 기자님이시죠? 이번 기사 재밌게 읽었어요! 저 인터뷰 잘할 자신 있는데 언제든 불러 주세요.'),
  knows('press', 'cheerleader', '고대신문 기자님! 응원단 연습 취재는 언제 오세요? 목청 좋은 순서로 줄 세워 놓을게요!'),
  knows('barista', 'barista', '카페 테라스에서 알바하신 분 맞죠? 손이 빠르다고 소문났어요. 바쁜 날에 또 도와주시면 라떼는 제가 살게요!'),
  knows('barista', 'student_padding', '카페에서 주문받던 분 맞죠? 그날 마신 커피 덕분에 팀플에서 살아남았어요. 다음 근무는 언제예요?'),
  knows('barista', 'shopkeeper', '카페 알바 뛰었다면서? 손 빠른 학생이 있다고 상인들이 다 탐을 내더라. 우리 가게도 사람 구하는데 어때요?'),
  knows('study', 'ta', '라운지에서 집중 공부 끝까지 해낸 분이네요. 휴대폰을 한 번도 안 봤다면서요? 그 비결 학부생들한테 좀 전해 주세요.'),
  knows('study', 'professor', '라운지에서 집중해 공부하는 모습을 봤네. 그 습관이면 어떤 시험도 두렵지 않을 걸세.'),
  knows('sports_all', 'doctor', `농구, 스프린트, 계단 훈련까지 다 해낸 ‘${ALL3_TITLE}’이시죠? 과장이 아니었네요. 오늘은 스트레칭하고 푹 쉬세요.`),
  knows('sports_all', 'cheerleader', `‘${ALL3_TITLE}’이다! 운동 ${SPORT_SPOTS.length}종을 다 깬 체력이면 응원 동작 열 곡도 거뜬하겠어요. 연습 한번 나와 볼래요?`),
  knows('sports_all', 'student_padding', `운동 ${SPORT_SPOTS.length}종 완주한 ‘${ALL3_TITLE}’ 맞죠? 저는 애기능 계단 앞에만 서도 숨이 차는데 존경합니다…`),
  knows('night_clock', 'guard', '밤에 시계탑 앞에서 뵌 분이죠? 야간 순찰 돌 때 그 불빛을 보면 저도 마음이 놓입니다. 늦은 길 조심하세요.'),
  knows('night_plaza', 'cheerleader', '밤에 민주광장 들르셨던 분 맞죠? 저희 연습 소리 들렸어요? 다음에는 어깨동무하고 같이 뛰어요!'),
];

// ---- news, rumours and tips

export interface CampusLine {
  readonly text: string;
  /** Where the player stands. A missing condition fits always. */ readonly zone?: CampusZone;
  readonly bands?: readonly TimeBand[];
  readonly sky?: 'rain' | 'dry';
}
type When = Omit<CampusLine, 'text'>;
const tip = (text: string, when: When = {}): CampusLine => ({ text, ...when });
const RAIN: When = { sky: 'rain' }, NIGHT: When = { bands: ['late'] }, DAY: readonly TimeBand[] = ['morning', 'lunch', 'afternoon'];
const at = (zone: CampusZone, when: When = {}): When => ({ zone, ...when });

export const CAMPUS_LINES: Readonly<Record<Role, readonly CampusLine[]>> = {
  student_m: [
    tip('중도에 자리 없으면 중앙광장 지하 열람실로 가 보세요. 저는 오늘도 거기서 콘센트 옆자리를 노리는 중이에요.'),
    tip(`본관 앞 바닥에 있는 물음표 봤어요? 상식 퀴즈가 ${ROUND_SIZE}문제씩 나오는데 전공 시험보다 더 떨려요.`),
    tip(`지금쯤 야식 포차 ${STALL_COUNT}곳에 다 불이 들어왔을 거예요. 저는 법후 떡볶이로 시작해서 애기능 컵밥으로 끝내요.`, NIGHT),
    tip(`우산 없으면 스마트 승차대 지붕 밑이 최고예요. 안암역에서 ${BRANCH.number}번 기다리는 척하면 아무도 몰라요.`, RAIN),
    tip(`정문 따릉이 ${bike('main_gate')}에서 빌려 안암역 ${bike('anam_station')}에 반납해 봤어요? 막차 놓칠 뻔한 날 저를 살렸어요.`, at('main_campus', { sky: 'dry' })),
    tip(`이공계 언덕을 내려갈 땐 하나스퀘어 따릉이 ${bike('hana_square')}가 구세주예요. 올라올 때는 그냥 셔틀 타세요.`, at('science', { sky: 'dry' })),
  ],
  student_f: [
    tip(`사진 찍을 곳 찾으면 안암 ${SIGHTS}경부터 도세요. 참살이길은 밤에, 본관은 아침 햇살에 찍는 걸 추천해요!`),
    tip(`교내 게시판 ${BOARD_COUNT}곳에 붙은 글, 은근 재밌어요. 열람실 매너 안내문은 뜨끔해서 두 번 읽었어요.`),
    tip('하나스퀘어 시계탑은 밤에 시계판이 은은하게 빛나요. 예쁘긴 한데 몇 시인지 보고 나면 바로 현실이에요.', NIGHT),
    tip('비 오는 애기능 동산에서 새끼 고양이가 우산 밑에 숨어 있었대요. 누가 씌워 준 건지 괜히 마음이 찡했어요.', RAIN),
    tip('SK미래관 옆 육생비오톱에 수련 떠 있는 거 봤어요? 수업 가는 길에 잠깐 서 있기 딱 좋아요.', at('main_campus')),
    tip(`법후 골목은 종암로5길 쪽이 조용해요. 따릉이 ${bike('law_back')}에 자전거를 세워 두고 천천히 걸어 보세요.`, at('beophu', { sky: 'dry' })),
  ],
  student_padding: [
    tip(`언덕 오르기 싫은 날엔 고대셔틀이죠. 정류장이 ${STOP_COUNT}곳인데 정문에서 하나스퀘어까지 땀 한 방울 안 나요.`),
    tip(`버스 색부터 보세요. 초록색 ${BRANCH.number}번은 ${BRANCH.kind}이라 안암역에 서고, 파란색 ${TRUNK.number}번은 ${TRUNK.kind}이라 안암오거리로 가야 해요.`),
    tip(`정문 앞 고대토스트 먹어 봤어요? ${price('toast_main_gate')}이면 1교시를 버틸 힘이 생겨요. 뛰면서 먹다 흘리지만 마세요.`, { bands: ['morning'] }),
    tip('안암역 앞 주황 포장마차 어묵 국물은 무한 리필이에요. 밤에 과잠 지퍼 끝까지 올리고 마시면 부러울 게 없어요.', NIGHT),
    tip('비 오는 날 과잠은 우산이 못 돼요. 젖으면 두 배로 무거우니까 승차대 지붕 밑에서 잠깐 피했다 가세요.', RAIN),
    tip('검은벽 인공폭포 앞은 물소리가 정말 좋아요. 실험 망한 날엔 다들 약속한 것처럼 거기 모여 있더라고요.', at('science')),
  ],
  professor: [
    tip(`학생들이 바닥의 물음표 앞에 모여 있기에 봤더니 상식 퀴즈더군. ${QUESTION_COUNT}문항 중 두 문제는 나도 한참 망설였네.`),
    tip(`대자보는 서명까지 읽어 보게. 교내 게시판 ${BOARD_COUNT}곳에 요즘 학생들 생각이 다 담겨 있다네.`),
    tip('중앙도서관 앞 라운지에서 집중 공부를 해 보게. 휴대폰을 뒤집어 놓는 것이 첫걸음일세.', { bands: DAY }),
    tip('시계탑 차임을 들으니 자네나 나나 퇴근이 늦었군. 다음 정각이 울리면 하던 일을 덮고 들어가게.', NIGHT),
    tip('비에 젖은 본관 돌벽을 본 적 있나? 색이 짙어져 평소보다 더 근사하지. 우산은 챙겨서 보게.', RAIN),
    tip('육생비오톱에 잠시 들러 보게. 연못에 뜬 수련을 보고 있으면 막힌 문장이 풀리기도 한다네.', at('main_campus')),
    tip('검은벽 인공폭포 앞을 지나왔나? 나는 논문이 막히면 그 물소리를 들으러 간다네.', at('science')),
    tip('골목 초입 게시판에 고시식당 식단표가 붙어 있더군. 수요일 왕돈가스는 줄을 설 만하다네.', at('beophu')),
  ],
  guard: [
    tip(`안암동에 스피드 단속 구간이 ${TRAP_COUNT}곳입니다. 별점이 나온다고 일부러 밟는 분들이 계셔서 걱정이 많습니다.`),
    tip('다람쥐길에서 먹이 주시면 안 됩니다. 안내문도 붙어 있는데 다람쥐들이 벌써 과자 봉지 소리를 알아듣습니다.'),
    tip(`야간 순찰은 시계탑 ${CLOCK_COUNT}기를 따라 돕니다. 정문, 중앙광장, 민주광장, 하나스퀘어까지 불이 잘 들어왔는지 봐야죠.`, NIGHT),
    tip('중도에서 밤샘하고 나오셨나요? 가로등 켜진 큰길로 가세요. 다람쥐길은 이 시간에 다람쥐도 잡니다.', at('main_campus', NIGHT)),
    tip(`비가 오면 스마트 승차대 ${SHELTER_COUNT}기에 사람이 몰립니다. 지붕은 넉넉하니 뛰지 말고 천천히 피하세요.`, RAIN),
    tip(`정문 따릉이 대여소 ${bike('main_gate')}에 자전거가 ${BIKES_PER_STATION}대 있습니다. 반납할 때 꼭 끝까지 밀어 넣어 주세요.`, at('main_campus', { sky: 'dry' })),
    tip('애기능 동산 숲길은 전망이 좋은 만큼 발밑이 고르지 않습니다. 풍경은 멈춰 서서 감상하세요.', at('science')),
  ],
  doctor: [
    tip(`캠퍼스 전망대 ${VIEW_COUNT}곳을 도는 산책을 처방합니다. 인촌기념관 언덕만 올라도 심박수가 적당히 올라가요.`),
    tip(`애기능 계단 앞에서 ${STAIRS.durationS}초 체력 훈련을 하던데요? 시작하기 전에 발목부터 푸세요. 내일의 종아리가 고마워합니다.`),
    tip(`야식 포차 ${STALL_COUNT}곳이 유혹하는 시간이네요. 국물까지 다 드시면 내일 아침 얼굴이 먼저 압니다.`, NIGHT),
    tip(`비 오는 날엔 병원 앞 승차대 지붕 밑에서 ${BRANCH.number}번을 기다리세요. 젖은 보도를 뛰다 발목을 다치는 분이 많습니다.`, RAIN),
    tip(`병원 앞 따릉이 대여소 ${bike('hospital')}까지 걸어가면 준비운동이 딱 됩니다. 안장 높이부터 맞추고 출발하세요.`, at('hospital', { sky: 'dry' })),
    tip('병원 정원 게시판에 실습생이 자취방을 구하더군요. 뛰어서 4분 거리여야 한다는데 남의 일 같지 않았습니다.', at('hospital')),
  ],
  nurse: [
    tip('시험 기간에도 밥은 챙겨 드세요. 정문 앞 고대토스트엔 양배추랑 달걀이 들어가서 빈속에 먹기 좋아요.'),
    tip('애기능 숲길에서 고양이를 만나면 천천히 다가가세요. 급하게 만지다 할퀴어서 오는 학생이 꼭 있어요.'),
    tip(`나이트 근무 날엔 안암역 포장마차 가락우동 생각이 간절해요. ${price('tent_anam_station')}으로 이만한 위로가 없거든요.`, NIGHT),
    tip(`비 오는 날엔 초록색 ${BRANCH.number}번이 보여도 뛰지 마세요. 우산 들고 뛰다 넘어져서 오시는 분이 정말 많아요.`, RAIN),
    tip('안암병원 정류장에서 고대셔틀 타면 정문까지 편하게 가요. 근무 끝나고 언덕을 걷는 건 무리거든요.', at('hospital')),
    tip(`쉬는 시간엔 따릉이 대여소 ${bike('hospital')} 앞 광장에서 바람을 쐬어요. 5분만 서 있어도 머리가 맑아져요.`, at('hospital', { sky: 'dry' })),
  ],
  shopkeeper: [
    tip(`학생들이 생활 도감 ${CODEX_COUNT}종 채운다고 동네를 뱅뱅 돌더라. 도감도 좋지만 밥은 먹고 다녀야지!`),
    tip('시험 끝나는 날엔 참살이길에 빈자리가 없어요. 예약은 미리, 계산은 그날 목소리 제일 큰 사람이 하는 걸로!'),
    tip(`밤에는 야식 포차 ${STALL_COUNT}곳이 우리 경쟁 상대지. 그래도 법후 떡볶이 ${price('bunsik_beophu')}은 나도 인정해요.`, NIGHT),
    tip('비 오는 날엔 포차 국물 찾는 학생이 줄을 서요. 포장마차 비닐에 김이 서리면 한창 끓는다는 신호지.', RAIN),
    tip(`참살이길 붕어빵 리어카 봤어요? 3개에 ${price('bungeo_chamsari')}이라 나도 장사하다 말고 사 먹어요. 팥이 꼬리까지 꽉 찼어.`, at('chamsari')),
    tip('게시판에 야식 동아리 모집 글이 붙었던데 봤어요? 이름이 "한입만"이라는데 우리 가게 오면 한입으로 안 끝나지!', at('chamsari')),
    tip('법후까지 걸어오기 힘들면 고대셔틀을 타요. 법학관 후문에서 내리면 떡볶이 냄새가 먼저 마중 나와요.', at('beophu')),
  ],
  rider: [
    tip(`스피드 단속 ${TRAP_COUNT}곳 위치는 눈 감고도 외워요. 개운사길 커브 끝에도 하나 있으니 미리 속도 줄이세요.`),
    tip(`버스가 헷갈리면 색부터 보세요. ${BRANCH.kind} ${BRANCH.number}번은 초록, ${TRUNK.kind} ${TRUNK.number}번은 파랑이에요. 길 안내도 배달 기사 몫이죠.`),
    tip('야식 콜 끝나면 애기능 컵밥 카트로 가요. 2분이면 나오니까 제 배달보다 빠르더라고요.', NIGHT),
    tip('비 오는 날 인촌로 오르막은 정말 미끄러워요. 10분 늦어도 되니까 천천히 가자고 출발 전에 세 번 말해요.', RAIN),
    tip('병원 앞에서는 경적을 아끼고 손 인사를 해요. 환자분들 주무실까 봐 엔진 소리도 최대한 줄이고 지나가요.', at('hospital')),
    tip('참살이길에서는 걷는 사람이 먼저예요. 붕어빵 리어카 앞에 줄이 길면 저는 그냥 내려서 끌고 가요.', at('chamsari')),
    tip('법후 배달은 지도보다 냄새가 정확해요. 떡볶이 냄새가 나면 법학관 후문 셔틀 정류장 근처예요.', at('beophu')),
    tip('하나스퀘어 배달은 유리 지붕이 보이면 다 온 거예요. 다만 애기능 언덕에서 국물이 새면 그날 장사는 끝이죠.', at('science')),
  ],
  cheerleader: [
    tip(`동아리 박람회 천막 ${BOOTH_COUNT}동 가 봤어요? 민주광장 응원단 천막은 눈 감고도 찾아요. 제일 시끄러운 곳이거든요!`),
    tip('새내기 응원 연습은 매일 저녁 민주광장이에요! 동작은 틀려도 괜찮아요. 옆 사람도 틀리고 있거든요.'),
    tip('밤에 민주광장 지나가면 연습 소리가 들릴 거예요. 박자 틀리는 사람이 저니까 모른 척해 주세요!', { ...NIGHT, sky: 'dry' }),
    tip('비 온다고 함성까지 젖나요? 우산 아래서 뱃노래 한 번 부르면 추위가 싹 날아가요!', RAIN),
    tip('민주광장 시계탑 차임이 울리면 연습 시작이에요. 늦으면 뱃노래 독창이니까 같이 뛰어요!', at('main_campus')),
    tip('이공계 응원 연습은 하나스퀘어 시계탑 앞에서 모여요. 애기능 언덕을 뛰어오르면 목이 저절로 풀려요!', at('science')),
    tip('연습 끝나면 참살이길 붕어빵이 정답이에요. 3개 사서 셋이 나누면 싸울 일도 없어요!', at('chamsari')),
  ],
  graduate: [
    tip(`졸업 전에 전망대 ${VIEW_COUNT}곳은 꼭 가 보세요. 개운산 능선에서 보면 몇 년을 다닌 학교가 손바닥만 해요.`),
    tip(`신입생 때 ${TRUNK.number}번을 안암역에서 기다리다 첫 수업에 늦었어요. 거긴 초록색 ${BRANCH.kind} ${BRANCH.number}번 자리예요.`),
    tip('법후 고시촌 분식 매대에서 떡볶이 먹던 밤이 제일 그리울 것 같아요. 합격하면 순대도 추가하자고 했었는데.', NIGHT),
    tip('비 오는 날 본관 앞 물웅덩이에 비친 졸업 가운, 생각보다 근사해요. 우산 하나로 둘이 찍으면 더 좋고요.', RAIN),
    tip(`본관 앞에서 단체 졸업사진 찍는 걸 보면 좀 도와주세요. 캠퍼스에 돌발 이벤트가 ${EVENT_COUNT}종이나 된대요.`, at('main_campus', { bands: DAY, sky: 'dry' })),
    tip('육생비오톱을 졸업반이 되어서야 알았어요. SK미래관 바로 옆인데 왜 아무도 안 알려 줬을까요?', at('main_campus')),
    tip('참살이길 카페 테라스에서 알바하던 때가 엊그제 같아요. 호랑이 라떼 줄무늬는 지금도 눈 감고 그려요.', at('chamsari')),
  ],
  barista: [
    tip('흑당 줄무늬 들어간 호랑이 라떼가 제일 잘 나가요. 고연전 앞두면 주문이 어흥 하고 쏟아져요.'),
    tip('졸릴 땐 샷 추가보다 산책이 나을 때도 있어요. 중앙광장 한 바퀴 돌고 오시면 그때 시원하게 내려 드릴게요.', { sky: 'dry' }),
    tip('발표 앞둔 분께는 유자차를 권해요. 목이 편해야 준비한 말이 끝까지 나오거든요.'),
    tip('마감하고 나면 참살이길 붕어빵 리어카에 들러요. 종일 원두 향 맡다가 팥 냄새를 맡으면 퇴근이 실감 나요.', NIGHT),
    tip('비 오는 날엔 유자차가 많이 나가요. 창밖 우산 구경하면서 한 잔 드시면 과제 걱정이 반으로 줄어요.', RAIN),
    tip(`참살이길 카페 테라스에서 일일 알바를 구해요. ${SHIFT_S}초 안에 주문 ${SHIFT_ORDERS}개를 맞히면 되는데, 눈치 빠른 분 환영이에요!`, at('chamsari')),
    tip('법후 골목은 조용해서 원두 이야기하기 좋아요. 고대셔틀 타고 법학관 후문에서 내리시면 바로예요.', at('beophu')),
  ],
  ta: [
    tip(`상식 퀴즈는 ${ROUND_SIZE}문제를 다 맞히면 학점도 줘요. 조교인 제가 봐도 전공 과제보다 인심이 좋아요.`),
    tip(`정각에 시계탑이 울리면 과제 마감부터 떠올라요. 캠퍼스에 ${CLOCK_COUNT}기나 있어서 어디로 가도 들려요.`),
    tip(`애기능 학생회관 옆 컵밥 카트가 대학원생 야간 식당이에요. 스팸마요 ${price('cupbap_aegineung')}이면 새벽 실험도 버텨요.`, NIGHT),
    tip('비 오는 날엔 애기능 고양이들이 걱정돼서 실험하다 창밖만 봐요. 남는 우산 있으면 하나 씌워 주고 가세요.', RAIN),
    tip('실험 돌려 놓고 검은벽 인공폭포 앞에 서 있으면 대학원생 절반은 만나요. 다들 결과 기다리는 얼굴이에요.', at('science')),
    tip('하나스퀘어 유리 지붕에 비친 구름 보셨어요? 우리 랩엔 창문이 없어서 저는 거기서 날씨를 확인해요.', at('science', { bands: DAY, sky: 'dry' })),
    tip('중도 앞 라운지에서 집중 공부 한 번 하고 가세요. 휴대폰을 뒤집어 놓는 순간 절반은 끝난 거예요.', at('main_campus')),
  ],
};

// ---- choosing

/** How often a line that belongs to this place, hour or weather is preferred to one that fits always. */
const HERE_SHARE = 0.7;
/** How often a talk opens with news, and how often with a deed that was praised before. */
const NEWS_SHARE = 0.5, AGAIN_SHARE = 0.25;

type Scene = Pick<DialogueContext, 'role' | 'zone' | 'timeBand' | 'weather'>;
export const fits = (l: CampusLine, c: Scene): boolean =>
  (l.zone === undefined || l.zone === c.zone) && (l.bands === undefined || l.bands.includes(c.timeBand)) && (l.sky === undefined || (l.sky === 'rain') === (c.weather === 'rain'));

/** What this person can say about the campus right now. */
export const linesFor = (c: Scene): readonly CampusLine[] => CAMPUS_LINES[c.role].filter((l) => fits(l, c));

/** Nobody repeats a line before everything that fits was told once. Then the round starts again, without the line that was told last. */
function tell(here: readonly string[], always: readonly string[], heard: Set<string> | undefined, rng: () => number): string {
  const fresh = (list: readonly string[]): readonly string[] => list.filter((t) => !heard?.has(t));
  let a = fresh(here), b = fresh(always);
  if (a.length + b.length === 0) {
    const all = [...here, ...always], last = heard && [...heard].at(-1);
    for (const t of all) if (t !== last || all.length === 1) heard?.delete(t);
    a = fresh(here);
    b = fresh(always);
  }
  const text = pickDet(a.length > 0 && (b.length === 0 || rng() < HERE_SHARE) ? a : b, rng);
  heard?.add(text);
  return text;
}

/** Praise that was told before: the one that was told the longest time ago. The others stay told, so many deeds do not crowd out the news. */
function recall(known: readonly string[], heard: Set<string>): string {
  let oldest = known[0]!;
  for (const t of heard) if (known.includes(t)) { oldest = t; break; }
  // A set keeps the order in which its words came in.
  heard.delete(oldest);
  heard.add(oldest);
  return oldest;
}

/** News of the campus, mixed with the tips that a person always had. */
export function storyOf(ctx: DialogueContext, tips: readonly string[], rng: () => number): string {
  const here: string[] = [], always: string[] = [];
  for (const l of linesFor(ctx)) (l.zone ?? l.bands ?? l.sky ? here : always).push(l.text);
  if (ctx.deedsV3) for (const l of linesV3For(ctx)) (isLocalV3(l) ? here : always).push(l.text);
  if (ctx.deedsV4) for (const l of linesV4For(ctx)) (isLocalV4(l) ? here : always).push(l.text);
  if (ctx.deedsV5) for (const l of linesV5For(ctx)) (isLocalV5(l) ? here : always).push(l.text);
  return tell(here, [...always, ...tips], ctx.heard, rng);
}

/** First words of a talk: a deed that this person has not mentioned yet, or news. Null leaves them to the greeting of the hour. */
export function openingOf(ctx: DialogueContext, rng: () => number): string | null {
  const known = RECOGNITIONS.filter((r) => r.roles.includes(ctx.role) && ctx.deeds?.has(r.deed)).map((r) => r.text);
  if (ctx.deedsV3) known.push(...praiseV3For(ctx.role, ctx.deedsV3));
  if (ctx.deedsV4) known.push(...praiseV4For(ctx.role, ctx.deedsV4));
  if (ctx.deedsV5) known.push(...praiseV5For(ctx.role, ctx.deedsV5));
  if (ctx.deedsV3 || ctx.deedsV4 || ctx.deedsV5) {
    if (known.length > 0 && ctx.heard && known.every((t) => ctx.heard!.has(t))) {
      if (rng() < AGAIN_SHARE) return recall(known, ctx.heard);
      known.length = 0;
    }
  }
  if (known.some((t) => !ctx.heard?.has(t)) || (known.length > 0 && rng() < AGAIN_SHARE)) return tell([], known, ctx.heard, rng);
  if (rng() >= NEWS_SHARE) return null;
  const old = ctx.role === 'professor';
  const hello = ctx.affinity >= 4 ? (old ? '오, 반가운 얼굴이군. ' : '오, 자주 뵙는 반가운 얼굴이네요! ') : ctx.affinity >= 2 ? (old ? '음, 또 만났군. ' : '어, 또 만났네요! ') : '';
  return hello + storyOf(ctx, [], rng);
}
