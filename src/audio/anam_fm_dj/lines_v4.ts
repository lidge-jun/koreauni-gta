/** Version 4: drift zones, lanterns at night, sports, buskers, history panels, cats, coffee, the quiz and street news. Names and numbers come from the modules that own them. */

import { COMPLETE_TITLE as DRIFT_TITLE, DRIFT_ZONES, TOTAL_STARS, ZONE_COUNT, type ZoneId as DriftId } from '../../gameplay/anam_drift_zones/catalog.ts';
import { PICKUP_HUBS } from '../../gameplay/anam_delivery_express/catalog.ts';
import { COMPLETE_TITLE as STATUE_TITLE, TIGER_TOTAL } from '../../gameplay/campus_hidden_tigers/catalog.ts';
import { MILESTONES, QUESTION_COUNT, ROUND_SIZE } from '../../gameplay/campus_quiz/catalog.ts';
import { EVENT_COUNT } from '../../gameplay/dynamic_events/catalog.ts';
import { LANTERN_SPANS, type LanternDistrict } from '../../places/anam_night_lanterns/sites.ts';
import { KIOSK_SITES } from '../../places/anam_v4_props_b2/sites.ts';
import { BUSK_FROM_MIN, BUSK_TO_MIN, BUSKING_SITES, TIP_WON, type BuskingSiteId } from '../../places/campus_busking/sites.ts';
import { COMPLETE_TITLE as CAT_TITLE, SHELTER_COUNT, SHELTER_SITES, type ShelterId } from '../../places/campus_cat_shelters/sites.ts';
import { COMPLETE_TITLE as HISTORY_TITLE, HISTORY_SITES, SITE_COUNT as PANEL_COUNT, type HistoryId } from '../../places/campus_history_walk/sites.ts';
import { PROP_SITES, type PropKind } from '../../places/campus_sports_craft/sites.ts';
import { hourName } from './context.ts';
import { RIDER_DELIVERIES } from './feats.ts';
import type { DjLine } from './lines.ts';
import { linesOf } from './table.ts';

const ONES = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'], TENS = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
/** A number before a counter: 한 곳, 열두 개, 스무 곳, 서른 문항. */
export const numeral = (n: number): string => (n === 20 ? '스무' : n > 0 && n < 100 ? TENS[Math.floor(n / 10)]! + ONES[n % 10]! : String(n));

const drift = (id: DriftId): string => DRIFT_ZONES.find((q) => q.id === id)!.name;
const strings = (district: LanternDistrict): string => numeral(LANTERN_SPANS.filter((q) => q.district === district).length);
const props = (kind: PropKind): string => numeral(PROP_SITES.filter((q) => q.kind === kind).length);
const song = (id: BuskingSiteId): string => BUSKING_SITES.find((q) => q.id === id)!.song;
const cats = (id: ShelterId): string => SHELTER_SITES.find((q) => q.id === id)!.name;
const year = (id: HistoryId): string => HISTORY_SITES.find((q) => q.id === id)!.year;
const STARS = numeral(TOTAL_STARS), QUESTIONS = numeral(QUESTION_COUNT), SCHOLAR = MILESTONES.find((q) => q.at === QUESTION_COUNT)!.title;
const BUSK: readonly [number, number] = [BUSK_FROM_MIN, BUSK_TO_MIN];

export const LINES_V4: readonly DjLine[] = linesOf([
  // 89.1 KUBS
  ['drift_open', `안암 드리프트 존은 ${numeral(ZONE_COUNT)} 곳입니다. 별은 ${STARS} 개까지 모을 수 있습니다.`, 'flash', 1, 'evening'],
  ['drift_hairpin', `${drift('gaeunsa_hairpin')}입니다. 들어가기 전에 속도부터 줄이세요.`, 1, 'drift_gaeunsa'],
  ['drift_hill', `${drift('inchon_hill_bend')}입니다. 핸들은 천천히 돌리세요.`, 1, 'drift_inchon'],
  ['drift_corner', `${drift('anam_ogeori_corner')}입니다. 신호와 보행자가 먼저입니다.`, 'flash', 1, 'drift_ogeori'],
  ['drift_curve', `${drift('beophu_s_curve')}입니다. 한 번 꺾고, 반대로 한 번 더요.`, 1, 'drift_beophu'],
  ['lantern_six', `참살이길에 초롱 ${strings('chamsari')} 줄이 켜졌습니다. 고개를 들어 보세요.`, 'flash', 1, 'lantern_chamsari', 'late'],
  ['lantern_law', `법후 골목의 초롱 ${strings('beophu')} 줄이 밤길을 비춥니다. 천천히 걸으세요.`, 1, 'lantern_beophu', 'late'],
  ['field_goals', `녹지운동장 골대는 ${props('goal')} 개입니다. 슛보다 준비운동이 먼저입니다.`, 1, 'nokji_field'],
  ['gym_bars', '화정체육관 앞뜰에 철봉과 평행봉이 있습니다. 한 개부터 시작하세요.', 1, 'hwajeong_gym'],
  ['grove_sign', '애기능 계단 앞입니다. 안내판을 보며 발목부터 풀어 보세요.', 1, 'aegineung'],
  ['busk_three', `버스킹 무대 ${numeral(BUSKING_SITES.length)} 곳은 ${hourName(BUSK_FROM_MIN / 60)}에 열립니다. 박수는 무료입니다.`, 'flash', 1, 'dry', BUSK],
  ['busk_song', `지금 이 무대의 곡은 '${song('minju_square')}'입니다.`, 1, 'busking_minju', 'dry', BUSK],
  ['busk_tip', `하나스퀘어 버스킹 팁은 ${TIP_WON.toLocaleString('ko-KR')}원입니다. 앵콜이 따라옵니다.`, 1, 'busking_hana', 'dry', BUSK],
  ['history_six', `역사 산책 패널은 ${numeral(PANEL_COUNT)} 곳입니다. ${year('boseong_1905')}년부터 걸어 보세요.`, 'flash', 1, 'morning'],
  ['history_read', '역사 산책 패널 앞입니다. 연도를 하나씩 따라가 보세요.', 1, 'history_panel'],
  ['history_hall', `본관 앞 패널에는 ${year('main_hall_1934')}년 이야기가 있습니다. 외벽도 함께 보세요.`, 1, 'main_hall'],
  ['cat_five', `캠퍼스 길고양이 급식소는 ${numeral(SHELTER_COUNT)} 곳입니다. 물그릇도 살펴 주세요.`, 'flash', 1, 'morning'],
  ['cat_hush', '급식소 앞에서는 발소리를 낮춰 주세요. 식사 중일지도 모릅니다.', 1, 'cat_shelter'],
  ['cat_minju', `${cats('minju_black')}는 나무 그늘에 있습니다. 찾으셨나요?`, 1, 'minju_plaza'],
  ['kiosk_three', `길거리 커피 키오스크는 ${numeral(KIOSK_SITES.length)} 곳입니다. 첫 수업 전에 들러 볼까요?`, 'flash', 1, 'morning'],
  ['kiosk_cup', '커피 키오스크 앞입니다. 빈 컵은 분리수거함까지 부탁드립니다.', 1, 'coffee_kiosk'],
  ['quiz_thirty', `고대 상식 퀴즈 ${QUESTIONS} 문항, 오늘은 몇 문제까지 맞히시겠어요?`, 1, 'afternoon'],
  ['quiz_mark', `퀴즈 물음표 앞입니다. 한 번에 ${numeral(ROUND_SIZE)} 문제, 보기는 끝까지 읽으세요.`, 1, 'quiz_spot'],
  ['statue_ten', `황금 호랑이 상 ${numeral(TIGER_TOTAL)} 개가 캠퍼스와 골목에 숨어 있습니다.`, 'flash', 1, 'lunch'],
  ['rider_hubs', `안암 퀵배달 픽업존은 ${numeral(PICKUP_HUBS.length)} 곳입니다. 음식이 식기 전에 출발하세요.`, 1, 'evening'],
  ['news_forty', `안암 거리 소식은 ${numeral(EVENT_COUNT)} 가지입니다. 오늘은 무엇을 만날까요?`, 'flash', 1],
  ['news_bun', '참살이길 붕어빵 리어카에 줄이 깁니다. 반죽이 곧 떨어진답니다.', 'flash', 1, 'chamsari', 'dry', [840, 1320]],
  ['news_flyer', '참살이길 두 가게가 전단지로 맞붙었습니다. 한 장씩만 받으세요.', 'flash', 1, 'chamsari', 'dry', [660, 1260]],
  ['news_school', '안암오거리에 등교하는 아이들이 있습니다. 차량은 먼저 멈춰 주세요.', 'flash', 1, 'anam_ogeori', [420, 570]],
  ['news_siren', '안암병원 입구로 구급차가 들어옵니다. 길 한쪽을 비워 주세요.', 'flash', 1, 'hospital', 'late'],
  ['news_gown', '본관 앞에서 단체 졸업사진을 찍습니다. 사진사를 기다린답니다.', 'flash', 1, 'main_hall', 'dry', [540, 1050]],
  ['news_parked', '개운사길 골목이 주차된 차로 막혔습니다. 차주를 찾습니다.', 'flash', 1, 'evening'],
  ['news_umbrella', '비 오는 정류장에 우산 없는 신입생이 있습니다. 한쪽을 내어 주세요.', 'flash', 1, 'rain'],

  // 93.5 로파이
  ['drift_after', 'S커브를 빠져나온 분, 이제 창문을 내리고 천천히 달려요.', 2, 'drift_beophu', 'dry'],
  ['drift_dark', '언덕길을 오르는 밤, 전조등 끝에 이 곡을 걸어 둡니다.', 2, 'drift_inchon', 'late'],
  ['lantern_step', '참살이길 초롱 아래에서는 발걸음도 박자를 늦춥니다.', 2, 'lantern_chamsari', 'late'],
  ['lantern_bag', '법후 초롱 불빛에 책가방 그림자가 길어집니다. 고생했어요.', 2, 'lantern_beophu', 'late'],
  ['lantern_way', '안암역 골목 초롱이 흔들립니다. 집에 가는 길에 한 곡 드려요.', 2, 'lantern_anam', 'late'],
  ['lantern_wet', '비 내리는 참살이길, 젖은 바닥에 초롱 불빛이 번집니다.', 2, 'lantern_chamsari', 'late', 'rain'],
  ['lantern_open', '골목마다 초롱이 켜진 시간, 창문을 조금 열고 들어 보세요.', 2, 'late', 'dry'],
  ['field_empty', '해가 진 녹지운동장, 빈 골대 옆에서 한 곡 듣고 가세요.', 2, 'nokji_field', 'late', 'dry'],
  ['gym_rest', '화정체육관 벤치에서 숨을 고르는 분께 느린 곡을 드립니다.', 2, 'hwajeong_gym'],
  ['grove_leaf', '애기능 숲길 벤치에 앉은 분, 나뭇잎 소리도 같이 들어 보세요.', 2, 'aegineung', 'dry'],
  ['busk_ballad', '참살이길 버스킹 코너에 발라드가 흐릅니다. 잠깐 멈춰 볼까요.', 2, 'busking_chamsari', 'dry', BUSK],
  ['busk_jazz', '하나스퀘어의 저녁 재즈, 실험을 마친 손끝이 박자를 탑니다.', 2, 'busking_hana', 'evening', 'dry'],
  ['busk_rain', '비 오는 날에는 버스킹 무대도 쉽니다. 빈자리는 이 곡이 채울게요.', 2, 'rain'],
  ['history_slow', '오래된 연도를 읽는 분께 낮은 피아노를 깔아 드립니다.', 2, 'history_panel'],
  ['cat_bowl', '작은 밥그릇이 비워지는 동안 볼륨을 조금 낮추겠습니다.', 2, 'cat_shelter'],
  ['cat_night', '늦은 밤 급식소에도 단골이 옵니다. 눈인사만 건네고 가세요.', 2, 'cat_shelter', 'late'],
  ['kiosk_sip', '커피 키오스크 차양 아래, 서두르지 말고 한 모금 드세요.', 2, 'coffee_kiosk'],
  ['quiz_wait', '퀴즈 답이 떠오르지 않으면 이 곡의 후렴까지 기다려 보세요.', 2, 'quiz_spot'],
  ['news_dawn', '새벽 고시원에 아직 불 켜진 방이 있습니다. 커피 한 잔만큼 쉬어요.', 2, [0, 360]],
  ['news_garden', '병원 정원에 작은 연주가 열립니다. 담요 하나 더 챙기세요.', 2, 'hospital', 'dry', [780, 1200]],
  ['news_strings', '인촌기념관 앞에서 현악 동아리가 줄을 고릅니다. 귀 기울여 보세요.', 2, 'inchon_hill', 'dry', [840, 1140]],
  ['news_snack', '과학도서관 앞에서 야식을 나눕니다. 시험공부는 먹고 이어 가세요.', 2, 'science', 'dry', [1140, 1440]],

  // 101.9 응원가
  ['cheer_drift', `드리프트 존 별 ${STARS} 개면 ${DRIFT_TITLE}입니다! 끝까지 응원합니다!`, 3, 'afternoon', 'evening'],
  ['cheer_hairpin', '개운사길 헤어핀! 타이어 소리보다 응원 소리가 더 큽니다!', 3, 'drift_gaeunsa'],
  ['cheer_corner', '안암오거리 빅 코너! 크게 돌고, 신호 앞에서는 멈춥시다!', 3, 'drift_ogeori'],
  ['cheer_lantern', '초롱 불빛이 응원봉 같습니다! 참살이길, 박수 세 번!', 3, 'lantern_chamsari', 'late'],
  ['cheer_field', '녹지운동장 스탠드, 크림슨 배너 앞에서 구호 한 번 갑시다!', 3, 'nokji_field'],
  ['cheer_flags', `코너 깃발 ${props('corner_flag')} 개가 펄럭입니다! 녹지운동장, 함성 준비됐습니까?`, 3, 'nokji_field'],
  ['cheer_court', '화정체육관 농구 코트, 공 튀는 소리에 북소리를 얹습니다!', 3, 'hwajeong_gym'],
  ['cheer_grove', '애기능 계단은 응원단의 체력 훈련장입니다! 한 층 더 갑시다!', 3, 'aegineung'],
  ['cheer_encore', '민주광장 버스킹에 박수를 보탭시다! 앵콜은 크게 외치세요!', 3, 'busking_minju', 'dry', BUSK],
  ['cheer_chorus', '참살이길 버스킹 코너, 후렴은 우리가 함께 부릅시다!', 3, 'busking_chamsari', 'dry', BUSK],
  ['cheer_history', `패널 ${numeral(PANEL_COUNT)} 곳을 돌면 ${HISTORY_TITLE}! 힘차게 행진합시다!`, 3, 'history_panel'],
  ['cheer_cat', '고양이가 식사 중입니다! 응원은 마음속으로만 크게 외칩시다!', 3, 'cat_shelter'],
  ['cheer_kiosk', '커피 한 잔으로 후반전 시작합니다! 컵 들고 구호 한 번!', 3, 'coffee_kiosk'],
  ['cheer_quiz', `${QUESTIONS} 문항을 다 맞히면 ${SCHOLAR}! 오답에도 박수를 보냅니다!`, 3, 'quiz_spot'],
  ['cheer_rider', '퀵배달 라이더를 응원합니다! 국물은 두고 어깨만 흔듭시다!', 3, 'evening'],
  ['cheer_sticks', '민주광장에 응원봉이 켜졌습니다! 밤 응원 연습에 합류하세요!', 3, 'minju_plaza', 'dry', [1110, 1410]],
  ['cheer_flag', '정문 앞에 붉은 깃발이 펼쳐졌습니다! 게릴라 응원 시작합니다!', 3, 'main_gate', 'dry', [720, 1260]],
  ['cheer_late_run', '지각 직전인 학생이 안암역 3번 출구를 나섰습니다! 끝까지 달립시다!', 3, 'anam_station', [450, 600]],
]);

/** Answers to the deeds of featsV4Of(). */
export const REACTIONS_V4: readonly DjLine[] = linesOf([
  ['did_feed', '길고양이 급식소에 첫 밥을 채운 분, 단골 한 마리가 생겼습니다.', 'feed'],
  ['did_feed_all', `급식소 ${numeral(SHELTER_COUNT)} 곳을 모두 돌본 ${CAT_TITLE}께 골골송을 보냅니다.`, 'feed_all'],
  ['did_ride', '안암 퀵배달 첫 배달을 마친 분의 사연입니다. 음식은 무사했답니다.', 'ride'],
  ['did_rider', `배달을 ${numeral(RIDER_DELIVERIES)} 번 이상 뛴 라이더께 신호 대기용 한 곡을 드립니다.`, 'rider'],
  ['did_statue', '첫 황금 호랑이 상을 찾은 분, 호랑이가 먼저 알아봤답니다.', 'statue'],
  ['did_statue_all', `호랑이 상 ${numeral(TIGER_TOTAL)} 개를 모두 찾은 ${STATUE_TITLE}께 띄웁니다.`, 'statue_all'],
  ['did_drift', '드리프트 존에서 첫 별을 받은 분, 타이어도 잠시 쉬게 해 주세요.', 'drift'],
  ['did_drift_all', `별 ${STARS} 개를 모두 모은 ${DRIFT_TITLE}의 신청곡, 지금 나갑니다.`, 'drift_all'],
]);
