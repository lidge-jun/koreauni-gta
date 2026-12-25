/**
 * The fourth set of dialogue: the hidden golden tigers, the drift zones, the finished quiz, the highest title of the codex, and talk about
 * the lanterns over the lanes, the sports grounds and the street events.
 *
 * dialogue_campus.ts mixes these words with its own, but only for a context that carries deedsV4. The first three sets stay as they were.
 * Names, numbers, keys and masks come from the modules that own them. Nobody gives away where a tiger stands: the chime is the only hint.
 */
import type { Role } from '../../actors/npc_roles.ts';
import { DISTRICT_LABELS, LANTERN_SPANS } from '../../places/anam_night_lanterns/sites.ts';
import type { LanternDistrict } from '../../places/anam_night_lanterns/sites.ts';
import { PROP_SITES } from '../../places/campus_sports_craft/sites.ts';
import {
  COMBO_FULL_S, COMBO_GAP_S, COMPLETE_KEY, COMPLETE_TITLE as DRIFT_KING, DRIFT_ZONES, MAX_MULTIPLIER, MAX_STARS, recordKey, recordOf, starsOf, TOTAL_STARS, ZONE_COUNT,
} from '../anam_drift_zones/catalog.ts';
import type { ZoneId } from '../anam_drift_zones/catalog.ts';
import { CODEX_CATEGORIES, CODEX_COUNT, CODEX_RANK_KEY, CODEX_RANKS } from '../campus_codex/catalog.ts';
import type { CodexCategoryId } from '../campus_codex/catalog.ts';
import { ALL_FOUND, COMPLETE_TITLE as TIGER_GUARDIAN, FOUND_KEY, HINT_RADIUS_M, maskOf, TIGER_TOTAL } from '../campus_hidden_tigers/catalog.ts';
import { countSolved, MILESTONES, QUESTION_COUNT, readMask, SOLVED_KEY } from '../campus_quiz/catalog.ts';
import { EVENT_COUNT, MOST_ACTIVE } from '../dynamic_events/catalog.ts';
import type { CampusLine } from './dialogue_campus.ts';
import type { CampusZone, DialogueContext } from './types.ts';

// ---- what the player has done

export type DeedIdV4 = 'tiger_first' | 'tiger_all' | 'drift_novice' | 'drift_king' | 'quiz_scholar' | 'codex_immortal';
export type CampusDeedsV4 = ReadonlySet<DeedIdV4>;
export const NO_DEEDS_V4: CampusDeedsV4 = new Set<DeedIdV4>();

/** Stars in all drift zones together from which people talk about a driver: as many as one zone can give. */
export const NOVICE_STARS = MAX_STARS;
/** Index of the highest title in CODEX_RANKS. */
export const TOP_RANK = CODEX_RANKS.length - 1;

/** Records and ranks are whole numbers. Everything else counts as nothing. */
const whole = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);

/** Reads anything. A value that no game could have written counts as nothing done. Of two steps of one deed only the higher one is told. */
export function deedsV4Of(progress: unknown): CampusDeedsV4 {
  if (typeof progress !== 'object' || progress === null) return NO_DEEDS_V4;
  const p = progress as Readonly<Record<string, unknown>>;
  const tigers = maskOf(p[FOUND_KEY]);
  const stars = DRIFT_ZONES.reduce((n, z) => n + starsOf(z, recordOf(whole(p[recordKey(z.id)]))), 0);
  const king = stars === TOTAL_STARS || p[COMPLETE_KEY] === 1;
  const done: Readonly<Record<DeedIdV4, boolean>> = {
    tiger_first: tigers > 0 && tigers !== ALL_FOUND, tiger_all: tigers === ALL_FOUND,
    drift_novice: stars >= NOVICE_STARS && !king, drift_king: king,
    quiz_scholar: countSolved(readMask(p[SOLVED_KEY])) === QUESTION_COUNT,
    codex_immortal: whole(p[CODEX_RANK_KEY]) === TOP_RANK,
  };
  return new Set((Object.keys(done) as DeedIdV4[]).filter((id) => done[id]));
}

// ---- names and numbers

/** A renamed id must not leave a wrong fact behind, so it is an error. */
function named<T extends { readonly id: string }>(list: readonly T[], id: T['id']): T {
  const found = list.find((q) => q.id === id);
  if (!found) throw new Error('dialogue_campus_v4: no entry ' + id);
  return found;
}
const zone = (id: ZoneId): string => named(DRIFT_ZONES, id).name;
/** Points for the third star. */
const goal = (id: ZoneId): string => named(DRIFT_ZONES, id).goals[2].toLocaleString('ko-KR') + '점';
const lantern = (id: string): string => named(LANTERN_SPANS, id).label;
const strings = (district: LanternDistrict): number => LANTERN_SPANS.filter((s) => s.district === district).length;
const page = (id: CodexCategoryId): string => named(CODEX_CATEGORIES, id).label;

const STRINGS = LANTERN_SPANS.length, DISTRICTS = Object.keys(DISTRICT_LABELS).length;
const GOALS = PROP_SITES.filter((s) => s.kind === 'goal').length;
const SCHOLAR = MILESTONES.at(-1)!.title, IMMORTAL = CODEX_RANKS[TOP_RANK]!.title, TOP_AT = CODEX_RANKS[TOP_RANK]!.at;
const TITLES = CODEX_RANKS.length, ROOKIE = CODEX_RANKS[0]!.title, COMMUTER = CODEX_RANKS[1]!.title;

// ---- people who recognise the player

export interface RecognitionV4 { readonly deed: DeedIdV4; readonly role: Role; readonly text: string }
const knows = (deed: DeedIdV4, role: Role, text: string): RecognitionV4 => ({ deed, role, text });

/** The second set already praises the quiz and the codex. Here both are noticed by the roles that had nothing to say about them. */
export const RECOGNITIONS_V4: readonly RecognitionV4[] = [
  knows('tiger_first', 'student_m', '황금 호랑이 상을 찾기 시작했다면서요? 저는 종소리를 휴대폰 알람인 줄 알고 그냥 지나쳤는데, 진짜 부럽네요.'),
  knows('tiger_first', 'student_padding', '혹시 황금 호랑이 찾아낸 분이에요? 저는 과잠 주머니에 손 넣고 걷다가 종소리를 세 번이나 놓쳤어요. 다음엔 같이 가요!'),
  knows('tiger_first', 'professor', '황금 호랑이를 찾아냈다지? 눈보다 귀를 먼저 연 모양이군. 남은 호랑이도 서두르지 말고 찾아보게.'),
  knows('tiger_first', 'nurse', '황금 호랑이 상을 찾으셨다면서요? 저는 전설인 줄만 알았어요. 찾는 재미에 빠져도 끼니는 거르지 마세요!'),
  knows('tiger_first', 'shopkeeper', '황금 호랑이를 찾았다는 학생이 왔네! 호랑이 본 날은 운수가 좋다더라. 덕분에 오늘 장사도 잘되겠어요.'),
  knows('tiger_first', 'ta', `황금 호랑이 찾기 시작하셨죠? 종소리가 ${HINT_RADIUS_M}m 안에서만 들리니까, 연구실을 나가야 확률이 올라간다는 게 제 결론이에요.`),
  knows('tiger_all', 'student_f', `‘${TIGER_GUARDIAN}’ 맞죠? 황금 호랑이 ${TIGER_TOTAL}종을 다 찾은 사람이 진짜 있었네요! 어디인지는 말하지 마세요, 저도 찾을래요.`),
  knows('tiger_all', 'professor', `자네가 ‘${TIGER_GUARDIAN}’로군. 황금 호랑이 ${TIGER_TOTAL}종을 모두 찾아낸 끈기라면 어떤 연구를 맡겨도 해내겠네.`),
  knows('tiger_all', 'doctor', `황금 호랑이 ${TIGER_TOTAL}종을 모두 걸어서 찾으셨다고요? 이보다 좋은 걷기 처방은 없습니다. 오늘은 발을 따뜻하게 하고 쉬세요.`),
  knows('tiger_all', 'cheerleader', `‘${TIGER_GUARDIAN}’ 등장! 황금 호랑이 ${TIGER_TOTAL}종을 다 만났으면 기운은 이미 충분해요. 오늘 구호는 먼저 외쳐 주세요!`),
  knows('tiger_all', 'graduate', `황금 호랑이 ${TIGER_TOTAL}종을 다 찾으셨다면서요? 저는 졸업을 앞두고도 종소리만 몇 번 들었어요. 전설의 주인공을 뵙네요.`),
  knows('tiger_all', 'barista', `‘${TIGER_GUARDIAN}’ 오셨네요! 오늘 호랑이 라떼에는 줄무늬를 ${TIGER_TOTAL}개 그려 드릴게요. 한 마리에 한 줄씩이에요.`),

  knows('drift_novice', 'student_m', '안암 드리프트 존에서 별 딴 분 맞죠? 타이어 소리만 듣고 무서운 분인 줄 알았는데, 생각보다 인상이 순하시네요.'),
  knows('drift_novice', 'student_f', `드리프트 존에서 별을 ${NOVICE_STARS}개 이상 모으셨다면서요? 저는 조수석에만 앉아도 눈부터 감는데, 코너 돌 때 무섭지 않아요?`),
  knows('drift_novice', 'professor', '드리프트에 입문했다더군. 미끄러지는 각도에도 마찰과 원심력의 이치가 있네. 다만 통학로에서는 천천히 몰게.'),
  knows('drift_novice', 'guard', '드리프트 존에서 별을 모으기 시작하셨군요. 실력은 코스 안에서만 보여 주시고, 캠퍼스 길에서는 서행 부탁드립니다.'),
  knows('drift_novice', 'doctor', '드리프트에 재미를 붙이셨다고 들었습니다. 안전벨트는 꼭 매시고, 목이나 어깨가 뻐근하면 그날은 그만 타세요.'),
  knows('drift_novice', 'rider', `드리프트 존에서 별 ${NOVICE_STARS}개 고지를 밟았다면서요? 차 꼬리가 흐르는 느낌을 익혀 두면 빗길에서도 덜 당황해요!`),
  knows('drift_novice', 'ta', '드리프트 입문하셨다면서요? 점수는 속도랑 미끄러지는 각도로 매긴대요. 제 물리 실험보다 결과가 잘 나왔네요.'),
  knows('drift_king', 'student_m', `‘${DRIFT_KING}’이 걸어 다니는 건 처음 봐요! 드리프트 존 ${ZONE_COUNT}곳에서 별 ${TOTAL_STARS}개를 다 따면 면허증 사진도 멋있게 나와요?`),
  knows('drift_king', 'student_padding', `드리프트 별 ${TOTAL_STARS}개를 싹 모은 ‘${DRIFT_KING}’ 맞죠? 저는 셔틀 맨 뒷자리에서도 멀미하는데, 과잠에 사인 하나만 해 주세요!`),
  knows('drift_king', 'guard', `드리프트 존 ${ZONE_COUNT}곳에서 별 ${TOTAL_STARS}개를 전부 받으신 분이군요. 대단합니다. 그래도 교문 안에서는 순찰차 뒤로 부탁드립니다.`),
  knows('drift_king', 'rider', `‘${DRIFT_KING}’을 여기서 뵙네요! 별 ${TOTAL_STARS}개면 기사들도 길을 비켜 드려야죠. 저는 ‘${zone('beophu_s_curve')}’에서 늘 별 하나가 모자라요.`),
  knows('drift_king', 'cheerleader', `‘${DRIFT_KING}’ 등장! 드리프트 존 ${ZONE_COUNT}곳 별 ${TOTAL_STARS}개를 다 딴 기세, 응원단 깃발로 받아 드릴게요. 이름 세 번 외칠까요?`),
  knows('drift_king', 'graduate', `드리프트 별 ${TOTAL_STARS}개를 다 채우셨다면서요? 저는 학점 채우는 데만 4년이 걸렸는데, 졸업식 날 운전 좀 부탁드려도 될까요?`),

  knows('quiz_scholar', 'student_f', `‘${SCHOLAR}’이 바로 앞에 계시네요! 상식 퀴즈 ${QUESTION_COUNT}문항을 다 맞힌 비결, 저한테만 살짝 알려 주시면 안 돼요?`),
  knows('quiz_scholar', 'student_padding', `상식 퀴즈 ${QUESTION_COUNT}문항 완독한 분이죠? 저는 첫 문제에서 과잠 지퍼만 올렸다 내렸다 했어요. 시험 전날에 꼭 좀 만나요!`),
  knows('quiz_scholar', 'nurse', `상식 퀴즈 ${QUESTION_COUNT}문항을 모두 맞히셨다면서요? 저희도 쉬는 시간에 서로 문제를 내거든요. 다음에는 한 팀 해 주세요!`),
  knows('quiz_scholar', 'shopkeeper', `‘${SCHOLAR}’ 손님이 오셨네! 퀴즈 ${QUESTION_COUNT}문항을 다 맞혔으면 우리 메뉴판도 금방 외우겠어. 머리 쓴 날은 든든히 먹어요.`),
  knows('quiz_scholar', 'cheerleader', `상식 퀴즈 ${QUESTION_COUNT}문항 올클리어! 정답 외칠 때 배에 힘주셨죠? 그 목소리면 응원단에서도 바로 앞줄이에요!`),
  knows('quiz_scholar', 'graduate', `‘${SCHOLAR}’이라는 칭호, 졸업장 옆에 나란히 걸어도 되겠어요. 저는 ${QUESTION_COUNT}문항을 풀다가 1학년부터 다시 다닌 기분이었거든요.`),
  knows('quiz_scholar', 'barista', `상식 퀴즈 ${QUESTION_COUNT}문항을 끝까지 맞히셨다면서요? ‘${SCHOLAR}’을 위한 커피는 진하게 내려 드릴게요. 오늘은 머리를 쉬게 해 주세요.`),

  knows('codex_immortal', 'guard', `‘${IMMORTAL}’ 칭호를 받으신 분이군요. 도감 ${CODEX_COUNT}종 중 ${TOP_AT}종 이상을 채우셨다니, 순찰 도는 저보다 길을 잘 아시겠습니다.`),
  knows('codex_immortal', 'doctor', `도감 최고 칭호 ‘${IMMORTAL}’를 받으셨다고요? 의사로서 불멸까지는 보증 못 합니다. 건강 검진은 제때 받으세요.`),
  knows('codex_immortal', 'nurse', `‘${IMMORTAL}’라면서요? 이름은 불멸이어도 잠은 주무셔야 해요. 도감을 ${TOP_AT}종 이상 채우느라 고생 많으셨어요!`),
  knows('codex_immortal', 'shopkeeper', `도감에서 제일 높은 ‘${IMMORTAL}’가 우리 골목에 떴네! 칭호 ${TITLES}개를 차례로 다 거쳤다면서요? 오늘은 곱빼기로 줄게요.`),
  knows('codex_immortal', 'rider', `도감 ${TITLES}번째 칭호 ‘${IMMORTAL}’를 다셨다면서요? 온 동네를 배달로 도는 저도 아직 반을 못 채웠어요. 코스 좀 짜 주세요!`),
  knows('codex_immortal', 'barista', `‘${IMMORTAL}’가 저희 단골이라니 영광이에요! 도감 최고 칭호를 단 분께는 컵에 이름 대신 호랑이를 그려 드려요.`),
  knows('codex_immortal', 'ta', `도감 ${CODEX_COUNT}종 중에 ${TOP_AT}종 이상이라니, 제 논문 참고 문헌보다 많네요. ‘${IMMORTAL}’가 되는 법으로 논문 한 편 써 주세요.`),
];

// ---- news, rumours and tips

type When = Omit<CampusLine, 'text'>;
const tip = (text: string, when: When = {}): CampusLine => ({ text, ...when });
/** The lanterns shine from dusk to dawn. They are burning at full strength during the whole of this band. */
const NIGHT: When = { bands: ['late'] }, RAIN: When = { sky: 'rain' };
const at = (place: CampusZone, when: When = {}): When => ({ zone: place, ...when });

/** On the map of the talks 녹지운동장 and 화정체육관 belong to 'hospital', and the stairs of 애기능 to 'science'. */
export const CAMPUS_LINES_V4: Readonly<Record<Role, readonly CampusLine[]>> = {
  student_m: [
    tip(`지금 참살이길 위에 초롱 줄이 ${strings('chamsari')}개나 켜져 있어요. 하나씩 세면서 걷다 보면 과제 생각이 잠깐 사라져요.`, at('chamsari', NIGHT)),
    tip(`녹지운동장 골대 ${GOALS}개에 그물까지 걸려 있어요. 공강에 몇 명만 모이면 바로 시합인데, 지면 음료수는 제가 사요.`, at('hospital')),
    tip(`드리프트 존 중에 ‘${zone('anam_ogeori_corner')}’가 제일 어렵대요. 별 ${MAX_STARS}개에 ${goal('anam_ogeori_corner')}이나 필요해서 구경만 해도 손에 땀이 나요.`),
    tip(`밤샘하고 나오는데 은은한 종소리가 들렸어요. 선배 말로는 ${HINT_RADIUS_M}m 안에 황금 호랑이가 숨어 있다는 뜻이래요.`),
    tip(`돌발 이벤트가 ${EVENT_COUNT}종이래요. 어제는 전단지 돌리는 분을 도와주다 수업에 늦었는데, 교수님이 안 믿어 주셨어요.`),
  ],
  student_f: [
    tip(`‘${lantern('beophu_1')}’에 전구 켜진 거 봤어요? 초롱 밑에서 사진 찍으면 따로 조명이 없어도 따뜻하게 나와요.`, at('beophu', NIGHT)),
    tip('애기능 숲길에 준비운동 안내판이 생겼어요. 목, 어깨, 옆구리, 다리 순서로 따라 하면 언덕이 조금 덜 무서워요.', at('science')),
    tip(`‘${zone('beophu_s_curve')}’에서는 드리프트 하는 차가 춤추듯 지나가요. 구경할 때는 보도 안쪽으로 한 걸음 물러서세요!`, at('beophu')),
    tip(`황금 호랑이 이야기 들었어요? ${TIGER_TOTAL}마리가 숨어 있다는데, 찾은 사람은 웃기만 하고 장소는 절대 안 알려 줘요.`),
    tip(`도감이 ${CODEX_CATEGORIES.length}갈래인데 저는 ‘${page('animal')}’ 칸부터 채웠어요. 다람쥐랑 눈 맞추는 게 제일 떨렸어요.`),
  ],
  student_padding: [
    tip('밤에 참살이길 초롱 밑에 서면 과잠이랑 불빛이 둘 다 크림슨이에요. 지나갈 때 한번 올려다보세요, 목도리 꼭 하고요!', NIGHT),
    tip('화정체육관 앞뜰 철봉은 높이가 3단이에요. 저는 제일 낮은 봉에 매달리기만 했는데도 다음 날 과잠을 못 벗었어요.', at('hospital')),
    tip('이어폰은 잠깐 빼고 걸어 봐요. 황금 호랑이 근처에 가면 종소리가 나는데, 저는 노래 듣다가 놓친 게 한두 번이 아니에요.'),
    tip(`돌발 이벤트가 ${EVENT_COUNT}종이라는데 제가 다닐 때는 늘 조용해요. 친구는 하루에 둘이나 만났다는데 비결이 뭘까요?`),
    tip(`도감 ${CODEX_COUNT}종 채우는 친구를 따라다니다 저도 시작했어요. 지금 칭호가 ‘${COMMUTER}’인데 통학 시간을 생각하면 딱 제 얘기죠.`),
  ],
  professor: [
    tip('밤에 법후 골목을 지나거든 고개를 들어 보게. 한지 초롱 사이로 전구가 이어진 모습이 옛 책의 삽화 같더군.', NIGHT),
    tip('애기능 숲길의 준비운동 안내판을 읽어 보았나? 운동 전 5분을 아끼다 보름을 앓은 제자가 여럿일세.', at('science')),
    tip('드리프트 존 이야기를 들어 보니 결국 마찰력 이야기더군. 운전대를 잡기 전에 교과서부터 펴 보게.'),
    tip('황금 호랑이 전설을 아나? 찾는 이는 많아도 듣는 이는 드물다네. 걸음을 늦추면 은은한 종소리가 먼저 말을 걸 걸세.'),
    tip(`도감 ${CODEX_COUNT}종을 채운다는 학생이 기념탑 앞에서 제일 오래 서 있었다더군. 숫자보다 그 마음이 귀하네.`),
  ],
  guard: [
    tip(`참살이길과 법후, 고대앞까지 ${DISTRICTS}곳에 초롱 ${STRINGS}줄이 켜져 있습니다. 위만 보고 걷다 부딪히는 분이 많으니 앞도 살펴 주세요.`, NIGHT),
    tip('녹지운동장에서 공을 차신 뒤에는 벤치에 두고 간 물건이 없는지 봐 주세요. 분실물 상자가 벌써 가득 찼습니다.', at('hospital')),
    tip(`드리프트 존 ${ZONE_COUNT}곳에는 코스 양 끝에 표지 기둥이 서 있습니다. 기둥이 보이면 보도 안쪽으로 걸어 주세요.`),
    tip('순찰을 돌다 보면 아무도 없는데 은은한 종소리가 들립니다. 선임께 여쭤보니 황금 호랑이도 근무 중이라고 하셨습니다.'),
    tip(`돌발 이벤트는 캠퍼스와 안암 일대에 ${EVENT_COUNT}종이 있습니다. 구급차 길 터 주기만큼은 꼭 도와주시기 바랍니다.`),
    tip('도감을 채우느라 밤에 시계탑 앞에 서 계신 분이 많습니다. 다 보셨으면 돌아가실 때는 밝은 큰길로 가세요.', NIGHT),
  ],
  doctor: [
    tip('초롱 켜진 골목을 10분만 걸어 보세요. 자기 전에 휴대폰 화면 대신 은은한 불빛을 보면 잠들기가 한결 편해집니다.', NIGHT),
    tip('화정체육관 앞뜰 평행봉은 어깨에 무리가 갈 수 있습니다. 처음이라면 3단 철봉에서 제일 낮은 봉에 매달리기부터 하세요.', at('hospital')),
    tip('애기능 숲길 안내판에 나온 준비운동 네 동작을 꼭 하고 뛰세요. 5분이면 충분하고, 그 5분이 몇 주를 아껴 줍니다.', at('science')),
    tip(`드리프트로 ‘${zone('gaeunsa_hairpin')}’처럼 급한 굽이를 돌면 목에 힘이 많이 들어갑니다. 한 번 달렸으면 한 번은 쉬세요.`),
    tip('황금 호랑이를 찾겠다고 밤새 걷는 분들이 계십니다. 종소리는 내일도 들리니 오늘은 푹 주무세요.'),
  ],
  nurse: [
    tip('퇴근길에 참살이길 초롱 불빛을 보면 하루가 스르륵 풀려요. 바람 불면 살짝 흔들리는데 그게 또 예뻐요.', at('chamsari', NIGHT)),
    tip('녹지운동장에서 뛰다가 무릎이 까지면 흐르는 물로 먼저 씻으세요. 반창고는 그다음이에요!', at('hospital')),
    tip('돌발 이벤트 중에 휠체어 어르신을 모셔다드리는 일이 있대요. 만나면 꼭 천천히 밀어 주세요. 급하면 어르신이 놀라세요.'),
    tip('황금 호랑이 종소리를 들으면 아픈 데가 낫는다는 말이 있어요. 의학적 근거는 없지만 저도 한번 들어 보고 싶어요.'),
    tip(`도감에서 ‘${page('night')}’ 칸을 채우다 감기 걸리는 분이 있어요. ${CODEX_COUNT}종은 어디 안 가니까 따뜻하게 입고 다니세요.`),
  ],
  shopkeeper: [
    tip(`‘${lantern('chamsari_3')}’ 앞 초롱이 켜지면 손님들 얼굴이 다 환해 보여요. 우리 골목 조명값은 웃음으로 받지!`, at('chamsari', NIGHT)),
    tip(`‘${lantern('beophu_2')}’에 초롱이 켜지면 배고픈 학생들이 불빛만 보고도 찾아와요. 간판보다 저 전구가 장사를 더 잘해!`, at('beophu', NIGHT)),
    tip('녹지운동장에서 한 게임 뛰고 온 학생들은 밥그릇 비우는 속도가 달라요. 밥은 더 줄 테니 천천히 먹어요!'),
    tip('황금 호랑이 찾는다고 종일 걷는 학생들이 많아요. 종소리도 배가 불러야 잘 들리니까 밥부터 먹고 가요!'),
    tip(`붕어빵이 다 떨어져서 줄 선 사람들이 발을 동동 구르던 거 봤어요? 그게 돌발 이벤트 ${EVENT_COUNT}종 중 하나래요.`),
    tip(`도감 채우는 학생들은 야식도 종류별로 먹으러 다녀요. ${CODEX_COUNT}종을 다 채우려면 위장부터 튼튼해야지!`),
  ],
  rider: [
    tip(`‘${zone('gaeunsa_hairpin')}’은 드리프트 존 중에 길이 제일 좁아요. 별 ${MAX_STARS}개 기준은 ${goal('gaeunsa_hairpin')}이니까 욕심내다 연석에 박지 마세요!`, at('hospital')),
    tip(`‘${zone('inchon_hill_bend')}’는 드리프트 코스 중에 제일 길어요. 짧게 끊지 말고 길게 미끄러져야 배율이 쭉쭉 붙어요.`, at('hospital')),
    tip(`‘${zone('anam_ogeori_corner')}’는 길이 넓어서 드리프트 각도가 시원하게 나와요. 별 ${MAX_STARS}개는 ${goal('anam_ogeori_corner')}이니 들어가는 속도가 중요해요.`, at('chamsari')),
    tip(`‘${zone('beophu_s_curve')}’는 방향 바꿀 때가 승부예요. ${COMBO_GAP_S}초 안에 꼬리를 반대로 넘겨야 드리프트 배율이 안 끊겨요.`, at('beophu')),
    tip(`밤 배달은 초롱 불빛이 길잡이예요. ‘${lantern('godae_ap_2')}’ 전구가 보이면 거기서부터는 내려서 끌고 가요.`, NIGHT),
    tip('황금 호랑이는 스쿠터 타고는 못 데려가요. 종소리가 들리면 내려서 걸어야 해요. 배달이 남았으면 그것부터 끝내고요!'),
    tip(`배달 가다 돌발 이벤트를 만나면 일단 세워요. ${EVENT_COUNT}종 중에 쏟아진 배달 음식 수습은 도저히 남의 일 같지 않거든요.`),
  ],
  cheerleader: [
    tip('연습 끝나고 초롱 켜진 참살이길을 다 같이 걸으면 개선 행진 같아요! 다들 목이 쉬어서 조용한 게 함정이에요.', at('chamsari', NIGHT)),
    tip('녹지운동장 스탠드 앞에 크림슨이랑 아이보리 응원 배너가 섰어요! 그 앞에 서면 목소리가 저절로 커져요.', at('hospital')),
    tip(`‘${zone('anam_ogeori_corner')}’에서 드리프트 성공하면 구경하던 사람들이 다 같이 박수 쳐요! 박자는 제가 맞출게요.`),
    tip('황금 호랑이 종소리, 저는 북소리 때문에 매번 놓쳐요! 찾은 사람 이름은 응원단이 구호로 외쳐 준다는 전설이 있어요.'),
    tip(`게릴라 응원도 돌발 이벤트 ${EVENT_COUNT}종에 들어가요! 박자만 맞추면 처음 보는 사람이랑도 금방 한 팀이 돼요.`),
  ],
  graduate: [
    tip(`법후 골목에 초롱이 ${strings('beophu')}줄이나 켜져 있어요. 제가 시험 준비할 때는 캄캄했는데, 후배들은 덜 외롭겠어요.`, at('beophu', NIGHT)),
    tip('화정체육관 야외 코트 옆에 공 보관함이 생겼더라고요. 신입생 때는 공 하나를 세 과가 돌려 썼는데 말이에요.', at('hospital')),
    tip('입학할 때 선배가 황금 호랑이를 찾으면 제때 졸업한다고 했어요. 종소리만 듣고 못 찾아서 제가 5년을 다녔나 봐요.'),
    tip('신입생한테 우산 씌워 주는 돌발 이벤트 만나 봤어요? 저도 1학년 때 누가 씌워 준 우산 덕에 이 학교가 좋아졌어요.', RAIN),
    tip(`도감 ${CODEX_COUNT}종을 넘겨 보면 대학 생활이 그대로 들어 있어요. 졸업 전에 빈칸 하나라도 더 채우고 싶네요.`),
  ],
  barista: [
    tip(`‘${lantern('chamsari_2')}’ 초롱이 켜지면 창가 자리부터 차요. 불빛이 라떼 거품에 비치는 이 시간을 제가 제일 좋아해요.`, at('chamsari', NIGHT)),
    tip('녹지운동장 가는 길이면 아이스로 드릴게요. 뛰기 전에는 반만 드시고, 나머지는 경기 끝나고 벤치에서 드세요.'),
    tip('마감하고 조용해지면 어디선가 종소리가 들려요. 손님들은 황금 호랑이라는데, 저는 아직도 컵 부딪히는 소리 같아요.'),
    tip(`새벽 커피를 부탁하는 돌발 이벤트가 있대요. ${EVENT_COUNT}종 중에 밤새운 사람한테 제일 고마운 일이 아닐까 싶어요.`),
    tip(`도감 들고 오시는 손님이 늘었어요. ${CODEX_COUNT}종 안에 카페 알바도 들어 있으니, 온 김에 한 칸 채우고 가세요!`),
  ],
  ta: [
    tip('애기능 계단 앞 코스 안내판 옆에 벤치가 있어요. 실험 실패한 날 앉아 있으면 계단 뛰는 사람들이 존경스러워요.', at('science')),
    tip(`드리프트 배율은 ${COMBO_FULL_S}초 동안 이어서 미끄러지면 최대 ${MAX_MULTIPLIER}배가 된대요. 그래프로 그려 봤는데 제 논문 그림보다 예뻐요.`),
    tip(`황금 호랑이 종소리는 ${HINT_RADIUS_M}m 안에서만 들려요. 가까워질수록 또렷해지니까 몇 걸음마다 멈춰서 비교하는 게 요령이에요.`),
    tip(`돌발 이벤트는 동시에 ${MOST_ACTIVE}개까지만 열려요. ${EVENT_COUNT}종을 표로 정리하다가 지도교수님께 들켜서 논문으로 돌아왔어요.`),
    tip(`도감 칭호는 ${TITLES}단계인데 ‘${ROOKIE}’로 시작해요. 대학원생도 새내기로 쳐 주니까 마음이 조금 젊어져요.`),
  ],
};

// ---- choosing

type Scene = Pick<DialogueContext, 'role' | 'zone' | 'timeBand' | 'weather'>;

/** True for a line that belongs to a place, an hour or a weather. */
export const isLocalV4 = (l: CampusLine): boolean => (l.zone ?? l.bands ?? l.sky) !== undefined;

/** What this person can say about the fourth set right now. */
export const linesV4For = (c: Scene): readonly CampusLine[] => CAMPUS_LINES_V4[c.role].filter((l) =>
  (l.zone === undefined || l.zone === c.zone) && (l.bands === undefined || l.bands.includes(c.timeBand)) && (l.sky === undefined || (l.sky === 'rain') === (c.weather === 'rain')));

/** What this person says about the deeds of the fourth set. */
export const praiseV4For = (role: Role, deeds: CampusDeedsV4): readonly string[] =>
  RECOGNITIONS_V4.filter((r) => r.role === role && deeds.has(r.deed)).map((r) => r.text);
