/**
 * The third set of dialogue: the club fair, the running club, the history walk, the buskers, the cat shelters, the delivery job and the
 * props that came with them.
 *
 * dialogue_campus.ts mixes these words with its own, but only for a context that carries deedsV3. The lists and the summary of the second
 * set stay as they were. Names, numbers, keys and masks come from the modules that own them.
 */
import type { Role } from '../../actors/npc_roles.ts';
import { KIOSK_SITES as COFFEE_SITES, LANTERN_SITES, PAYPHONE_SITES, RECYCLING_SITES } from '../../places/anam_v4_props_b2/sites.ts';
import { ALL_TIPPED, BUSK_FROM_MIN, BUSK_TO_MIN, BUSKING_SITES, COUNT_KEY, isPerforming, tipCount, TIPPED_KEY, tippedMask } from '../../places/campus_busking/sites.ts';
import type { BuskingSiteId } from '../../places/campus_busking/sites.ts';
import { CATS } from '../../places/campus_cat_shelters/cats.ts';
import { ALL_FED, COMPLETE_TITLE as CAT_GUARDIAN, FED_KEY, fedMask, SHELTER_COUNT } from '../../places/campus_cat_shelters/sites.ts';
import type { ShelterId } from '../../places/campus_cat_shelters/sites.ts';
import { BOOTH_TEXTS } from '../../places/campus_club_fair/booths.ts';
import { ALL_VISITED, BOOTH_COUNT, COMPLETE_TITLE as FAIR_GOER, VISITED_KEY, visitedMask } from '../../places/campus_club_fair/sites.ts';
import type { BoothKind } from '../../places/campus_club_fair/sites.ts';
import { ALL_READ, COMPLETE_TITLE as HISTORIAN, HISTORY_SITES, READ_KEY, readMask, SITE_COUNT as PANEL_COUNT } from '../../places/campus_history_walk/sites.ts';
import type { HistoryId } from '../../places/campus_history_walk/sites.ts';
import { HISTORY_STORIES } from '../../places/campus_history_walk/stories.ts';
import { TRUCK_SITES } from '../../places/ku_signature_props/sites.ts';
import { BEST_STREAK_KEY, comboBonus, countOf, DELIVERY_ORDERS, DONE_KEY, PICKUP_HUBS } from '../anam_delivery_express/catalog.ts';
import { ACE_TITLE, COMPLETE_KEY, COUNTDOWN_S, COURSES, recordKey, recordOf, starsOf } from '../campus_running_club/catalog.ts';
import type { CourseId } from '../campus_running_club/catalog.ts';
import type { CampusLine } from './dialogue_campus.ts';
import type { CampusZone, DialogueContext } from './types.ts';

// ---- what the player has done

export type DeedIdV3 =
  | 'club_some' | 'club_all' | 'run_stars' | 'run_ace' | 'history_some' | 'history_all' | 'busk_some' | 'busk_all' | 'cat_some' | 'cat_all'
  | 'delivery_first' | 'delivery_master';
export type CampusDeedsV3 = ReadonlySet<DeedIdV3>;
export const NO_DEEDS_V3: CampusDeedsV3 = new Set<DeedIdV3>();

/** Stars on all courses together from which people talk about a runner, and all that there are. */
export const RUNNER_STARS = 3;
export const ACE_STARS = COURSES.length * 3;
/** Deliveries in a row that make a master: the first streak that pays the full bonus. */
export const MASTER_STREAK = 3;

/** Counters and records are whole numbers. Everything else counts as nothing. */
const whole = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);

/** Reads anything. A value that no game could have written counts as nothing done. Of two steps of one deed only the higher one is told. */
export function deedsV3Of(progress: unknown): CampusDeedsV3 {
  if (typeof progress !== 'object' || progress === null) return NO_DEEDS_V3;
  const p = progress as Readonly<Record<string, unknown>>;
  const club = visitedMask(p[VISITED_KEY]), history = readMask(p[READ_KEY]), busk = tippedMask(p[TIPPED_KEY]), cats = fedMask(p[FED_KEY]);
  const stars = COURSES.reduce((n, c) => n + starsOf(c, recordOf(whole(p[recordKey(c.id)]))), 0);
  const ace = stars === ACE_STARS || p[COMPLETE_KEY] === 1;
  const master = countOf(whole(p[BEST_STREAK_KEY])) >= MASTER_STREAK;
  const done: Readonly<Record<DeedIdV3, boolean>> = {
    club_some: club > 0 && club !== ALL_VISITED, club_all: club === ALL_VISITED,
    run_stars: stars >= RUNNER_STARS && !ace, run_ace: ace,
    history_some: history > 0 && history !== ALL_READ, history_all: history === ALL_READ,
    // The number of tips still tells of a tip when the set of stages is damaged.
    busk_some: busk !== ALL_TIPPED && (busk > 0 || tipCount(p[COUNT_KEY]) > 0), busk_all: busk === ALL_TIPPED,
    cat_some: cats > 0 && cats !== ALL_FED, cat_all: cats === ALL_FED,
    delivery_first: countOf(whole(p[DONE_KEY])) > 0 && !master, delivery_master: master,
  };
  return new Set((Object.keys(done) as DeedIdV3[]).filter((id) => done[id]));
}

// ---- names and numbers

/** A renamed id must not leave a wrong fact behind, so it is an error. */
function named<T extends { readonly id: string }>(list: readonly T[], id: T['id']): T {
  const found = list.find((q) => q.id === id);
  if (!found) throw new Error('dialogue_campus_v3: no entry ' + id);
  return found;
}
const cat = (id: ShelterId): string => named(CATS, id).name;
const club = (id: BoothKind): string => named(BOOTH_TEXTS, id).name;
const song = (id: BuskingSiteId): string => named(BUSKING_SITES, id).song;
const year = (id: HistoryId): string => named(HISTORY_SITES, id).year;
const panel = (id: HistoryId): string => named(HISTORY_STORIES, id).title;
const course = (id: CourseId): string => named(COURSES, id).name;
const menu = (id: string): string => named(DELIVERY_ORDERS, id).menu;
const pad = (n: number): string => String(n).padStart(2, '0');
const digits = (min: number): string => pad(Math.floor(min / 60)) + ':' + pad(min % 60);
/** For the afternoon and the evening: 오후 3시, 밤 11시 30분. */
const spoken = (min: number): string => (min < 18 * 60 ? '오후 ' : '밤 ') + (Math.floor(min / 60) - 12) + '시' + (min % 60 ? ' ' + (min % 60) + '분' : '');

const CAT_NAMES = CATS.map((c) => c.name).join(', ');
const [CHEESE, TUXEDO, CALICO, BLACK, MACKEREL] = [cat('aegineung_cheese'), cat('sk_future_tuxedo'), cat('squirrel_calico'), cat('minju_black'), cat('central_mackerel')];
const STAGES = BUSKING_SITES.length, FROM = spoken(BUSK_FROM_MIN), TO = spoken(BUSK_TO_MIN);
const RUNS = COURSES.length, SHORTEST = COURSES.reduce((a, b) => (b.lengthM < a.lengthM ? b : a));
const HUBS = PICKUP_HUBS.length, TRUCKS = TRUCK_SITES.length, KIOSKS = COFFEE_SITES.length, BINS = RECYCLING_SITES.length, LANTERNS = LANTERN_SITES.length, PHONES = PAYPHONE_SITES.length;
const FULL_BONUS = comboBonus(MASTER_STREAK).toLocaleString('ko-KR') + '원';

// ---- people who recognise the player

export interface RecognitionV3 { readonly deed: DeedIdV3; readonly role: Role; readonly text: string }
const knows = (deed: DeedIdV3, role: Role, text: string): RecognitionV3 => ({ deed, role, text });

export const RECOGNITIONS_V3: readonly RecognitionV3[] = [
  knows('club_some', 'student_f', '동아리 박람회 천막에서 뵌 것 같아요! 저는 필름 사진 앞에서 한참 서 있었어요. 어느 부스가 제일 끌렸어요?'),
  knows('club_some', 'cheerleader', '박람회 천막 둘러보고 계시죠? 응원단 큰북은 치고 가셨어요? 한 번 치면 광장 건너편에서도 돌아본다니까요!'),
  knows('club_some', 'ta', `박람회 부스 구경하시는 거 봤어요. ${club('robotics')} 로봇팔이랑 악수해 보셨어요? 놓는 법은 이제 막 배웠대요.`),
  knows('club_some', 'professor', '동아리 박람회를 둘러보고 있다지? 전공 밖의 친구를 사귀기에 그만한 자리가 없네. 천천히 골라 보게.'),
  knows('club_all', 'student_m', `동아리 부스 ${BOOTH_COUNT}곳을 다 돈 분이죠? 저는 두 번째 천막에서 이미 가입 원서를 썼는데, 그 의지력이 부럽네요.`),
  knows('club_all', 'graduate', `‘${FAIR_GOER}’라니 대단해요! 저는 졸업할 때가 되어서야 못 가 본 동아리가 하나씩 아쉽더라고요.`),
  knows('club_all', 'cheerleader', `박람회 천막 ${BOOTH_COUNT}동을 전부 돌았다면서요? 그 발이면 응원단 합격이에요! 목청 시험은 민주광장에서 볼게요!`),
  knows('club_all', 'guard', `박람회 부스 ${BOOTH_COUNT}곳을 모두 도셨다고 들었습니다. 본관 잔디밭부터 민주광장까지 꽤 걸으셨을 텐데 고생 많으셨어요.`),

  knows('run_stars', 'student_padding', '러닝 크루 타임어택에서 별 모으고 계시죠? 저는 과잠 입고 뛰다가 첫 번째 체크포인트에서 조용히 걸어 나왔어요.'),
  knows('run_stars', 'doctor', '러닝 크루에서 별을 꽤 모으셨다면서요? 기록도 좋지만 뛰고 난 뒤 스트레칭까지 마쳐야 진짜 완주입니다.'),
  knows('run_stars', 'rider', '러닝 크루 코스에서 별을 여럿 땄다면서요? 참살이길에서 제 스쿠터를 앞지른 사람이 누군가 했더니 본인이셨네요!'),
  knows('run_stars', 'nurse', '요즘 러닝 크루에서 잘 뛰신다고 들었어요. 무릎은 괜찮으세요? 물은 출발하기 전에 조금씩 나눠 드세요.'),
  knows('run_ace', 'student_f', `‘${ACE_TITLE}’ 맞죠? 코스 ${RUNS}개에서 별 ${ACE_STARS}개를 다 모으다니, 같이 뛰면 저는 출발선에서 응원만 할게요!`),
  knows('run_ace', 'doctor', `러닝 크루 별 ${ACE_STARS}개를 전부 따셨다고요? 심폐 기능은 제가 배워야겠습니다. 그래도 일주일에 하루는 꼭 쉬세요.`),
  knows('run_ace', 'cheerleader', `러닝 크루 에이스 등장! 별 ${ACE_STARS}개면 응원가 한 곡은 통째로 바쳐야죠. 결승선에서 이름 크게 불러 드릴게요!`),
  knows('run_ace', 'guard', `러닝 크루 ${RUNS}개 코스에서 별 ${ACE_STARS}개를 모으신 분이군요. 순찰 돌다 뒷모습만 봤습니다. 정말 빠르시더군요.`),

  knows('history_some', 'professor', '역사 패널 앞에 서 있는 자네를 보았네. 연도를 외우는 데서 멈추지 말고 그 시절 학생들의 마음도 헤아려 보게.'),
  knows('history_some', 'graduate', '역사 산책 시작하셨죠? 매일 지나던 길인데 패널을 읽고 나면 본관 돌벽이 다르게 보이더라고요.'),
  knows('history_some', 'student_m', `역사 패널 읽던 분 맞죠? 저도 ‘${panel('boseong_1905')}’ 패널 덕분에 ${year('boseong_1905')}년이라는 숫자를 이제 안 헷갈려요.`),
  knows('history_some', 'guard', '역사 패널을 찬찬히 읽으시는 모습 봤습니다. 남은 패널도 둘러보세요. 밤에는 조명이 들어와서 읽기 편합니다.'),
  knows('history_all', 'professor', `역사 패널 ${PANEL_COUNT}곳을 모두 읽었다지? ${year('boseong_1905')}년 보성전문부터 오늘까지를 걸어서 배웠으니 귀한 공부를 했네.`),
  knows('history_all', 'ta', `‘${HISTORIAN}’ 하셨다면서요? 교양 과제로 답사 보고서 쓰는 학부생들한테 소개해도 될까요?`),
  knows('history_all', 'graduate', `역사 산책 ${PANEL_COUNT}곳을 완주하셨다니 저보다 낫네요. 저는 졸업 사진 찍다가 본관이 ${year('main_hall_1934')}년에 지어진 걸 알았어요.`),
  knows('history_all', 'student_f', `역사 패널 ${PANEL_COUNT}곳을 다 읽은 분이죠? 저는 ‘${panel('april18_1960')}’ 패널 앞에서 한참 말이 없어졌어요.`),

  knows('busk_some', 'barista', '버스킹에 팁 넣고 앵콜 받으신 분 맞죠? 저도 마감하고 나면 그 노래 들으러 가요. 좋은 관객이 많아져서 기뻐요.'),
  knows('busk_some', 'student_f', '버스킹 팁 넣으시는 거 봤어요! 덕분에 앵콜까지 들었어요. 다음 곡은 제가 박수로 보탤게요.'),
  knows('busk_some', 'shopkeeper', '버스킹 학생들한테 팁 챙겨 줬다면서? 그런 손님 덕에 골목이 살지. 다음에 오면 반찬 하나 더 얹어 줄게요.'),
  knows('busk_some', 'cheerleader', '버스킹 응원하신 분이다! 노래하는 사람한테는 앞줄 박수 한 번이 제일 커요. 저희 연습 때도 부탁드려요!'),
  knows('busk_all', 'student_padding', `버스킹 무대 ${STAGES}곳을 전부 응원한 분이죠? 민주광장, 참살이길, 하나스퀘어까지 다 도셨다니 귀가 호강했겠어요.`),
  knows('busk_all', 'barista', `무대 ${STAGES}곳 버스커들이 다 아는 그분이시네요! 오늘 커피는 ‘${song('chamsari_corner')}’에 맞춰 천천히 내려 드릴게요.`),
  knows('busk_all', 'graduate', `버스킹 무대 ${STAGES}곳에 모두 팁을 남기셨다면서요? 졸업하면 그 노래들이 제일 그리울 것 같아서 저도 따라 돌았어요.`),
  knows('busk_all', 'ta', `버스킹 ${STAGES}곳을 모두 응원하셨다면서요? ‘${song('hana_square')}’ 들으면서 실험 결과 기다리는 낙을 아시는 분이네요.`),

  knows('cat_some', 'student_padding', '고양이 급식소에 사료랑 물 채워 주신 분이죠? 그날 밥그릇 앞에서 꼬리가 하늘까지 올라간 애를 봤어요.'),
  knows('cat_some', 'nurse', '급식소 고양이들을 챙겨 주셨다면서요? 마음이 참 고와요. 돌본 다음에는 손도 꼭 깨끗이 씻으세요!'),
  knows('cat_some', 'guard', '급식소 물그릇 갈아 주시는 모습 봤습니다. 순찰 돌 때마다 고양이들 밥은 먹었나 걱정했는데 감사합니다.'),
  knows('cat_some', 'ta', `고양이 급식소 돌보기 시작하셨죠? 소문이 났는지 ${CHEESE}가 요즘 사람만 보면 배를 보이고 누워요.`),
  knows('cat_all', 'student_m', `‘${CAT_GUARDIAN}’ 맞죠? 급식소 ${SHELTER_COUNT}곳을 다 돌봤다던데, ${BLACK}가 저한테 눈길도 안 주는 이유를 알겠네요.`),
  knows('cat_all', 'student_f', `${CAT_NAMES}까지 다 챙긴 분이죠? ‘${CAT_GUARDIAN}’ 사인은 발도장으로 받나요?`),
  knows('cat_all', 'nurse', `‘${CAT_GUARDIAN}’시라면서요? 급식소 ${SHELTER_COUNT}곳을 다 챙기셨으니 오늘은 본인 저녁도 잘 챙겨 드세요.`),
  knows('cat_all', 'shopkeeper', `급식소 ${SHELTER_COUNT}곳 고양이를 다 챙긴 사람이 왔네! ‘${CAT_GUARDIAN}’한테는 밥 한 공기 더 줘야지. 든든히 먹고 가요.`),

  knows('delivery_first', 'rider', '첫 배달을 무사히 넘겼다면서요? 이제 같은 기사끼리네요! 국물 든 날은 턱 앞에서 속도만 줄여도 절반은 성공이에요.'),
  knows('delivery_first', 'shopkeeper', '배달 알바 시작했다면서? 우리 골목 음식이 식기 전에 날라 주니 얼마나 고마운지 몰라. 조심히 다녀요!'),
  knows('delivery_first', 'barista', `배달 알바 하신다면서요? ${menu('chamsari_americano')}을 안 흘리고 옮기면 그날은 제가 박수 쳐 드릴게요.`),
  knows('delivery_first', 'student_m', `혹시 배달 알바 하세요? 시험기간 열람실에서는 ${menu('anam_jeyuk')} 들고 오는 분이 천사로 보여요. 진짜예요.`),
  knows('delivery_master', 'rider', `${MASTER_STREAK}연속 이상 배달해 낸 달인이시죠? 기사들 사이에서도 얘기가 돌아요. 국물 지키는 법 좀 배웁시다!`),
  knows('delivery_master', 'shopkeeper', `연속 배달 달인이 왔네! 실수 없이 ${MASTER_STREAK}번 이상 이어 간 솜씨면 우리 가게 국밥도 마음 놓고 맡기지.`),
  knows('delivery_master', 'doctor', '연속 배달 기록이 대단하다고 들었습니다. 그럴수록 신호는 꼭 지키고 헬멧 끈은 매번 확인하세요.'),
  knows('delivery_master', 'nurse', '배달 달인이시라면서요? 야간 근무 때 김밥이랑 어묵이 따뜻하게 오면 병동 분위기가 달라져요. 늘 고마워요!'),
];

// ---- news, rumours and tips

export interface CampusLineV3 extends CampusLine {
  /** Only while the buskers play: at their hours and without rain. */ readonly busking?: true;
}
type When = Omit<CampusLineV3, 'text'>;
const tip = (text: string, when: When = {}): CampusLineV3 => ({ text, ...when });
const RAIN: When = { sky: 'rain' }, DRY: When = { sky: 'dry' }, NIGHT: When = { bands: ['late'] }, LIVE: When = { busking: true };
const at = (zone: CampusZone, when: When = {}): When => ({ zone, ...when });

export const CAMPUS_LINES_V3: Readonly<Record<Role, readonly CampusLineV3[]>> = {
  student_m: [
    tip(`고양이 급식소 ${SHELTER_COUNT}곳에 사는 애들 이름 알아요? ${CAT_NAMES}예요. 배고플 때 부르면 안 되는 이름들이죠.`),
    tip(`크림슨 푸드트럭은 민주광장이랑 하나스퀘어, 딱 ${TRUCKS}대예요. 공강에 어느 쪽으로 뛸지가 오늘의 제일 큰 고민이에요.`),
    tip(`러닝 크루 타임어택은 코스가 ${RUNS}개예요. 제일 짧은 ‘${SHORTEST.name}’도 ${SHORTEST.lengthM}m라서 만만하게 보면 큰일 나요.`),
    tip(`지금쯤 민주광장 무대에서 ‘${song('minju_square')}’이 나올 시간이에요. 과제는 앵콜까지 듣고 생각하려고요.`, LIVE),
    tip('막차 시간에 휴대폰까지 꺼졌다? 안암역 3번 출구 동쪽 길가에 공중전화 부스가 있어요. 제 경험담 맞아요.', NIGHT),
  ],
  student_f: [
    tip(`버스킹은 ${FROM}부터 ${TO}까지예요. 비 오면 쉬니까 하늘부터 보고 약속 잡으세요!`),
    tip(`역사 산책 패널이 ${PANEL_COUNT}곳인데 정문 안쪽 ‘${panel('boseong_1905')}’부터 읽으면 이야기가 순서대로 이어져요.`),
    tip('동아리 박람회에서 호영회 필름 사진 봤어요? 같은 돌계단을 아침, 점심, 해 질 녘에 찍었는데 전부 다른 곳 같아요.'),
    tip(`캠퍼스에 석등이 ${LANTERNS}곳 새로 생겼어요. 늦은 밤에 인촌기념관 산책로 석등 옆을 지나면 사극 주인공이 된 기분이에요.`, NIGHT),
    tip(`SK미래관 옆에 사는 고양이 ${TUXEDO}는 흰 셔츠에 검은 재킷 차림이에요. 발표 날 저보다 훨씬 단정해서 볼 때마다 반성해요.`, at('main_campus')),
  ],
  student_padding: [
    tip(`${MACKEREL}라는 고양이는 본관 앞길을 하루 두 번 돌아본대요. 출석률만 보면 저보다 훨씬 성실한 캠퍼스 주민이에요.`),
    tip(`거리 커피 키오스크가 ${KIOSKS}곳 있어요. 고려대역 3번 출구 쪽에서 한 잔 사면 언덕 오를 용기가 조금 생겨요.`),
    tip(`안암 배달 알바는 픽업존이 ${HUBS}곳이에요. 법후에서 국밥 받아 SK미래관까지 가 봤는데 제 저녁보다 소중하게 들었어요.`),
    tip(`러닝 크루 ‘${course('anam_street_run')}’은 참살이길에서 끝나요. 뛰자마자 뭘 먹을지 고민할 수 있는 고마운 코스죠.`),
    tip('비 오는 날엔 버스킹도 쉬어요. 악기에 덮개 씌운 걸 보면 저도 과잠 여미고 얌전히 집에 가게 돼요.', RAIN),
  ],
  professor: [
    tip(`본관은 박동진의 설계로 1933년에 착공해 ${year('main_hall_1934')}년에 준공했네. 화강석을 쌓은 고딕 양식이니 지나갈 때 한번 올려다보게.`, at('main_campus')),
    tip(`${year('boseong_1905')}년에 이용익이 보성전문학교를 세운 뜻이 교육구국일세. 정문 안쪽 역사 패널에 잘 적혀 있으니 읽어 보게.`),
    tip(`${year('april18_1960')}년 4월 18일, 학생 3,000여 명이 본관 앞에서 선언문을 채택했네. 민주광장 서쪽 패널 앞에서는 걸음을 늦추게.`),
    tip(`종합대학으로 승격한 해가 ${year('university_1946')}년일세. 정법, 경상, 문과 세 단과대학으로 출발했다는 걸 아는 학생이 드물더군.`),
    tip(`${CALICO}라는 고양이는 발소리만 듣고 단골을 알아본다더군. 나도 인촌기념관 산책로에서 출석을 인정받는 중일세.`),
    tip(`하나스퀘어 버스킹에서 재즈를 들려주더군. 휴대폰은 넣어 두고 ‘${song('hana_square')}’ 한 곡을 온전히 들어 보게.`, at('science', LIVE)),
  ],
  guard: [
    tip('고양이 급식소 안내판에 ‘사료 외 음식 금지’라고 적혀 있습니다. 사람 먹는 음식은 탈이 날 수 있으니 꼭 지켜 주세요.'),
    tip(`버스킹은 ${digits(BUSK_FROM_MIN)}부터 ${digits(BUSK_TO_MIN)}까지입니다. 무대 ${STAGES}곳 모두 옆이 통행로이니 구경은 한쪽으로 모여서 부탁드립니다.`),
    tip(`새 분리수거함은 본관, 민주광장, 하나스퀘어를 비롯해 ${BINS}곳에 있습니다. 컵 안의 얼음은 비우고 넣어 주시면 큰 도움이 됩니다.`),
    tip(`공중전화 부스가 ${PHONES}곳 있습니다. 휴대폰이 꺼졌을 때는 안암역이나 안암병원 앞 부스를 찾으시면 됩니다.`),
    tip('러닝 크루가 다람쥐길에서 전력으로 달립니다. 산책하실 때 한쪽으로 걸어 주시면 서로 안전합니다.', DRY),
    tip('야간 순찰 때는 본관 양옆 돌길의 석등을 하나씩 확인합니다. 길을 헷갈리시면 석등을 기준으로 방향을 잡으세요.', at('main_campus', NIGHT)),
  ],
  doctor: [
    tip(`역사 산책 패널 ${PANEL_COUNT}곳을 천천히 걸어 보세요. 식후 산책으로 좋고, 읽느라 멈추는 동안 숨도 고르게 됩니다.`, DRY),
    tip(`러닝 크루는 출발 전에 ${COUNTDOWN_S}초를 셉니다. 그전에 발목과 종아리 푸는 데 5분을 쓰세요. 부상이 훨씬 줄어듭니다.`),
    tip(`거리 커피 키오스크가 ${KIOSKS}곳이나 되더군요. 오후 늦은 커피는 한 잔만 줄여 보세요. 잠은 빌려 쓰면 이자가 큽니다.`),
    tip(`배달 알바 하는 학생들은 손목도 챙기세요. 연속 배달이 이어질수록 잠깐 멈춰서 어깨를 돌려 주는 게 좋습니다.`),
    tip('병원 앞 정류장 옆에 공중전화 부스가 있습니다. 보호자분 휴대폰이 꺼졌을 때 의외로 요긴하게 쓰입니다.', at('hospital')),
    tip('메디컴플렉스 신관은 2023년 7월에 운영을 시작했습니다. 하나스퀘어 광장 역사 패널에도 나오니 한번 읽어 보세요.', at('hospital')),
  ],
  nurse: [
    tip('급식소 고양이에게는 사료만 주세요. 소시지나 참치캔처럼 짠 음식은 고양이 몸에 부담이 돼요.'),
    tip('러닝 크루 뛰고 나서 어지러우면 바로 앉으세요. 참고 더 뛰다가 병원까지 오시는 분이 꼭 있어요.'),
    tip(`${MACKEREL}라는 고양이 아세요? 중앙광장 잔디에 사는 회색 줄무늬인데, 보고만 있어도 마음이 차분해져요.`),
    tip('퇴근길에 버스킹 한 곡 들으면 어깨가 풀려요. 참살이길 무대는 발라드라서 지친 날에 특히 잘 맞아요.', LIVE),
    tip('야간 근무 중에 배달 온 김밥이랑 어묵을 보면 눈물이 핑 돌아요. 국물까지 지켜 주신 기사님께 늘 고마워요.', NIGHT),
  ],
  shopkeeper: [
    tip(`배달 픽업존은 참살이길, 안암역, 법후 이렇게 ${HUBS}곳이에요. 가게마다 손이 모자라니 발 빠른 학생은 언제든 환영이지!`),
    tip(`고양이가 가게 앞에 와도 사람 음식은 안 줘요. 급식소가 ${SHELTER_COUNT}곳이나 있으니 거기 사료가 제일 좋은 밥이지.`),
    tip(`크림슨 푸드트럭이 ${TRUCKS}대라기에 나도 사 먹어 봤어요. 맛있긴 한데, 앉아서 먹는 밥은 우리 골목이 한 수 위지!`),
    tip('비 오는 날엔 배달 주문이 확 밀려요. 알바 학생들, 음식도 음식이지만 미끄러지지 않게 천천히 다녀요.', RAIN),
    tip('참살이길 먹자골목에 배달 픽업존이 있어요. 떡볶이 국물은 한 번 부딪히면 티가 나니까 살살 들고 가야 해!', at('chamsari')),
    tip('참살이길에 버스킹 노래가 깔리면 손님들 발걸음이 느려져요. 그럴 때 우리 가게 냄새가 한몫하지!', at('chamsari', LIVE)),
    tip(`${menu('beophu_gukbap')} 배달은 SK미래관까지 가요. 뚜껑은 내가 꽉 닫아 줄 테니까 부딪히지만 말고 다녀와요.`, at('beophu')),
  ],
  rider: [
    tip(`안암 배달 픽업존은 ${HUBS}곳이에요. 참살이길, 안암역, 법후 골목을 돌면서 그 시간에 많이 찾는 메뉴부터 잡으세요.`),
    tip('배달할 때 국물이랑 음료는 충격에 약해요. 똑같이 부딪혀도 다른 음식보다 더 많이 상하니까 턱 앞에서는 무조건 서행!'),
    tip(`배달은 이어서 성공할수록 보너스가 붙어요. ${MASTER_STREAK}연속부터는 한 건에 ${FULL_BONUS}씩 더 나오니까 급할수록 안전하게!`),
    tip('배달 가방은 높은 데서 뛰어내려도 상해요. 계단 옆 지름길보다 경사로가 결국 이득이라는 게 제 결론입니다.'),
    tip(`배달하고 남은 컵은 분리수거함에 버려요. 새로 놓인 것만 ${BINS}곳이니까 위치를 외워 두면 가방이 가벼워져요.`),
    tip('콜 기다릴 땐 민주광장 푸드트럭에서 간식 하나 사서 버스킹 무대로 걸어가요. 한 곡이면 피로가 풀리거든요.', LIVE),
    tip('비 오는 날 배달은 제한 시간보다 브레이크가 먼저예요. 늦어서 깎인 팁은 다음 콜에서 벌면 됩니다.', RAIN),
    tip('안암병원 배달은 정문 보도에서 건네면 돼요. 밤새 일하는 분들이 기다리시니까 어묵 국물은 꼭 지켜야죠.', at('hospital')),
    tip('하나스퀘어로 아이스 아메리카노 배달할 땐 급커브 금지예요. 얼음이 출렁이면 손님 표정도 같이 출렁여요.', at('science')),
  ],
  cheerleader: [
    tip(`정기 고연전은 ${year('goyeonjeon_1965')}년에 야구, 농구, 빙구, 럭비, 축구로 다시 열렸어요. 종목이 다섯이니 응원가도 다섯 배로 불러야죠!`),
    tip(`${BLACK}는 응원 소리에도 안 놀라는 고양이예요. 민주광장 나무 그늘에서 박자 맞춰 꼬리 흔드는 거 꼭 보세요!`),
    tip('연습 전에는 민주광장 푸드트럭에서 배를 채워요! 트럭이 크림슨색이라 줄만 서 있어도 응원석 같아요.'),
    tip(`러닝 크루 결승선에 응원이 필요하면 불러요! 별 ${ACE_STARS}개에 도전하는 사람한테는 큰북까지 들고 나갈게요.`),
    tip('지금 민주광장 무대에서 버스킹해요! 오늘은 북을 내려놓고 저도 앞줄에서 박수로 응원할게요.', at('main_campus', LIVE)),
  ],
  graduate: [
    tip(`‘${panel('april18_1960')}’ 패널은 민주광장 서쪽에 있어요. 졸업하기 전에 꼭 읽어 보세요. 늘 지나던 광장이 다르게 보여요.`),
    tip(`본관이 사적 제285호인 거 아셨어요? ${year('main_hall_1934')}년에 준공한 건물인데, 졸업 사진 배경으로 이만한 곳이 없죠.`),
    tip(`신입생 때는 공중전화 부스를 그냥 지나쳤는데 지금은 괜히 사진을 찍어요. 이 동네에 ${PHONES}곳이 있더라고요.`),
    tip('동아리 박람회 천막을 보면 첫 학기가 생각나요. 안암나눔 봉사단에서 분수 나눗셈을 다시 배웠거든요.'),
    tip('밤에 본관 옆 돌길 석등 앞에서 졸업 가운 입고 사진을 찍었어요. 부모님이 그 사진을 제일 좋아하세요.', NIGHT),
  ],
  barista: [
    tip(`거리 커피 키오스크 ${KIOSKS}곳도 저는 반가워요. 급할 땐 거기서, 여유 있을 땐 카페에서 드시면 되니까요.`),
    tip('배달 보낼 때 라떼 뚜껑은 두 번 눌러 닫아요. 음료는 충격에 약해서 기사님께도 천천히 가 달라고 부탁드려요.'),
    tip('다 마신 컵은 분리수거함에 부탁드려요. 참살이길과 법후에도 있어요. 남은 얼음은 먼저 비워 주세요!'),
    tip(`${CHEESE}라는 고양이는 사료 봉지 소리를 강의동에서도 듣는대요. 원두 봉지 들고 애기능을 지나다가 눈이 딱 마주쳤어요.`),
    tip(`지금 참살이길 무대에서 ‘${song('chamsari_corner')}’가 나와요. 따뜻한 라떼 들고 듣기에 딱 좋은 빠르기예요.`, at('chamsari', LIVE)),
  ],
  ta: [
    tip(`${club('robotics')} 부스의 작은 차는 사람 손 없이 트랙을 돌아요. 가끔 다람쥐를 보고 멈추는데 의도한 기능이래요.`),
    tip(`마감 전날이면 하나스퀘어까지 ${menu('chamsari_americano')}이 배달돼요. 종합설계 마감 조의 생명줄이에요.`, NIGHT),
    tip('과학도서관 서쪽 광장에 커피 키오스크가 있어요. 실험 돌려 놓고 다녀오면 타이머 울리기 전에 딱 돌아와요.'),
    tip('하나스퀘어 준공이 2006년 8월이에요. 그 광장 역사 패널에서 읽었는데, 제 연구실 의자가 더 오래된 것 같아요.'),
    tip(`애기능 ${CHEESE}는 앞발만 하얘요. 급식소에서는 사료만 먹으니까 랩에서 먹던 과자는 넣어 두세요. 눈빛에 지면 안 돼요.`, at('science')),
    tip('하나스퀘어 버스킹은 재즈예요. 카혼 소리에 맞춰 걸으면 연구실로 돌아가는 길이 조금 덜 슬퍼요.', at('science', LIVE)),
  ],
};

// ---- choosing

type Scene = Pick<DialogueContext, 'role' | 'zone' | 'timeBand' | 'weather' | 'clockMinutes'>;

/** True for a line that belongs to a place, an hour or a weather. */
export const isLocalV3 = (l: CampusLineV3): boolean => (l.zone ?? l.bands ?? l.sky ?? l.busking) !== undefined;

/** What this person can say about the new sights right now. */
export const linesV3For = (c: Scene): readonly CampusLineV3[] => CAMPUS_LINES_V3[c.role].filter((l) =>
  (l.zone === undefined || l.zone === c.zone) && (l.bands === undefined || l.bands.includes(c.timeBand))
  && (l.sky === undefined || (l.sky === 'rain') === (c.weather === 'rain')) && (!l.busking || isPerforming(c)));

/** What this person says about the new deeds of the player. */
export const praiseV3For = (role: Role, deeds: CampusDeedsV3): readonly string[] =>
  RECOGNITIONS_V3.filter((r) => r.role === role && deeds.has(r.deed)).map((r) => r.text);
