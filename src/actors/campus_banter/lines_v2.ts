/**
 * The second set of lines: what people say beside the sights of the campus and of Anam, about a player they recognise, and about the hour and
 * the weather. Places, prices, bus lines and titles come from the modules that own them, so a line cannot contradict what stands there.
 */
import { SPEED_TRAPS, TOTAL_STARS } from '../../gameplay/anam_speed_traps/catalog.ts';
import { CODEX_RANKS } from '../../gameplay/campus_codex/catalog.ts';
import { MILESTONES, QUESTION_COUNT } from '../../gameplay/campus_quiz/catalog.ts';
import { ANAM_12_LANDMARKS } from '../../gameplay/photo_challenge/catalog.ts';
import { LINE_SIGNS, linesAt, SHELTER_SITES } from '../../places/anam_bus_shelters/sites.ts';
import { PATIO_SITES } from '../../places/anam_cafe_patios/sites.ts';
import { STALL_SITES } from '../../places/anam_food_stalls/sites.ts';
import type { StallKind } from '../../places/anam_food_stalls/sites.ts';
import { EXIT_SITES } from '../../places/anam_subway_craft/sites.ts';
import { BIKE_STATIONS, BIKES_PER_STATION } from '../../places/campus_bike_stations/sites.ts';
import { CLOCK_SITES } from '../../places/campus_clocks/sites.ts';
import { BOOTH_SITES } from '../../places/campus_club_fair/sites.ts';
import type { TransitLineId } from '../../places/campus_transit/routes.ts';
import { TRUCK_SITES } from '../../places/ku_signature_props/sites.ts';
import type { BanterLine, BanterZone, Landmark, NearSites } from './types.ts';

// ---- sights

/** Whoever walks past a sight within this horizontal distance may talk about it, metres. */
export const LANDMARK_RADIUS_M = 22;

interface Spot { readonly id: string; readonly x: number; readonly z: number }
export const LANDMARK_SITES: Readonly<Record<Landmark, readonly Spot[]>> = {
  club_fair: BOOTH_SITES,
  food_truck: TRUCK_SITES,
  night_stall: STALL_SITES,
  cafe_patio: PATIO_SITES,
  subway: EXIT_SITES.map((e) => ({ id: e.id, x: e.stairs.x, z: e.stairs.z })),
  bike: BIKE_STATIONS,
  clock: CLOCK_SITES,
  speed_trap: SPEED_TRAPS.map((t) => ({ id: t.id, x: t.at[0], z: t.at[1] })),
  bus_shelter: SHELTER_SITES,
};
export const LANDMARKS = Object.keys(LANDMARK_SITES) as readonly Landmark[];

/** All sights in a row, those of one kind next to each other. Kind k lies between FIRST[k] and FIRST[k + 1]. */
const ALL = LANDMARKS.flatMap((mark) => LANDMARK_SITES[mark]);
const IDS: readonly string[] = ALL.map((s) => s.id);
const X = Float64Array.from(ALL, (s) => s.x);
const Z = Float64Array.from(ALL, (s) => s.z);
const FIRST = new Uint16Array(LANDMARKS.length + 1);
LANDMARKS.forEach((mark, k) => { FIRST[k + 1] = FIRST[k]! + LANDMARK_SITES[mark].length; });

export const nowhere = (): NearSites => ({
  club_fair: null, food_truck: null, night_stall: null, cafe_patio: null, subway: null, bike: null, clock: null, speed_trap: null, bus_shelter: null,
});

/** Writes the closest sight of every kind within reach into the given object, and makes no new one. A broken position is near nothing. */
export function landmarksNear(x: number, z: number, out: NearSites): NearSites {
  for (let k = 0; k < LANDMARKS.length; k++) {
    let best: string | null = null;
    let gap = LANDMARK_RADIUS_M * LANDMARK_RADIUS_M;
    for (let i = FIRST[k]!; i < FIRST[k + 1]!; i++) {
      const dx = X[i]! - x;
      const dz = Z[i]! - z;
      const d = dx * dx + dz * dz;
      if (!(d <= gap)) continue;
      gap = d;
      best = IDS[i]!;
    }
    out[LANDMARKS[k]!] = best;
  }
  return out;
}

/** Minutes before and after the full hour that count as the hour. */
export const CHIME_MIN = 3;
export function chimes(when: 'before' | 'after', clockMinutes: number): boolean {
  const m = ((clockMinutes % 60) + 60) % 60;
  return when === 'before' ? m >= 60 - CHIME_MIN : m <= CHIME_MIN;
}

// ---- names and numbers of the other modules

/** A renamed id must not silence a line, so it is an error. */
function idsOf<T extends { readonly id: string }>(sites: readonly T[], wanted: (site: T) => boolean): readonly string[] {
  const ids = sites.filter(wanted).map((s) => s.id);
  if (ids.length === 0) throw new Error('campus_banter: a line has lost its place');
  return ids;
}
const booth = (id: (typeof BOOTH_SITES)[number]['id']): readonly string[] => idsOf(BOOTH_SITES, (s) => s.id === id);
const stall = (kind: StallKind): readonly string[] => idsOf(STALL_SITES, (s) => s.kind === kind);
const price = (kind: StallKind): string => STALL_SITES.find((s) => s.kind === kind)!.priceWon.toLocaleString('ko-KR') + '원';
const servedBy = (line: TransitLineId): readonly string[] => idsOf(SHELTER_SITES, (s) => linesAt(s).some((l) => l.id === line));
const { seoul_273: BRANCH, seoul_144: TRUNK } = LINE_SIGNS;
const LEGEND = CODEX_RANKS.at(-1)!;
const SIGHTS = ANAM_12_LANDMARKS.length;
const SCHOLAR = MILESTONES.at(-1)!.title;

// ---- lines

const h = (hour: number, minute = 0): number => hour * 60 + minute;
const PLAZA: readonly BanterZone[] = ['main_gate', 'central_plaza', 'main_hall'];
const CAMPUS: readonly BanterZone[] = [...PLAZA, 'minju', 'campus'];

type When = Omit<BanterLine, 'id' | 'text' | 'near' | 'deed'>;
/** Sites: only beside these of its kind. Null: beside all of them. */
type Row = readonly [id: string, text: string, sites: readonly string[] | null, when?: When];
const beside = (mark: Landmark, always: When, rows: readonly Row[]): BanterLine[] =>
  rows.map(([id, text, sites, when]) => ({ id: `${mark}.${id}`, text, ...always, ...when, near: sites ? { mark, sites } : { mark } }));
const STUDENT: When = { who: 'student' };

const AT_LANDMARKS: readonly BanterLine[] = [
  ...beside('club_fair', { light: 'day', hours: [h(9), h(18)] }, [
    ['cheer_loud', '응원단 소리 우렁차다!', booth('cheer')],
    ['cheer_voice', '목청만 가져오면 된대', booth('cheer')],
    ['cheer_drum', '큰북 한번 쳐 보고 갈까?', booth('cheer')],
    ['band_try', '밴드 합주 체험 해 볼래?', booth('band'), STUDENT],
    ['band_concert', '크림슨 정기공연 언제지?', booth('band')],
    ['band_bass', '베이스 칠 사람 찾는대', booth('band')],
    ['photo_nice', '호영회 사진 멋지네', booth('photo')],
    ['photo_film', '필름 사진 분위기 좋다', booth('photo')],
    ['robot_hand', '로봇팔이랑 악수했어!', booth('robotics')],
    ['robot_car', '저 작은 차 혼자 달리네!', booth('robotics')],
    ['robot_solder', '납땜도 가르쳐 준대', booth('robotics')],
    ['volunteer_mentor', '우리도 멘토링 해 볼까?', booth('volunteer'), STUDENT],
    ['volunteer_books', '헌 교재 여기 내면 된대', booth('volunteer')],
    ['goods_scarf', '크림슨 머플러 예쁘다', booth('goods')],
    ['goods_badge', '호랑이 배지 귀엽다!', booth('goods')],
    ['two_clubs', '동아리 두 개는 무리겠지?', null, STUDENT],
  ]),
  ...beside('food_truck', { hours: [h(11), h(21)] }, [
    ['queue', '푸드트럭 줄 길다', null],
    ['waffle', '와플 냄새 진짜 좋다', null],
    ['crimson', '트럭도 크림슨색이네', null],
    ['instead', '학식 말고 푸드트럭 어때?', null, STUDENT],
    ['snack', '수업 전에 간식 하나만', null, { who: 'student', hours: [h(11), h(17)] }],
    ['minju', '민광 푸드트럭에서 보자', idsOf(TRUCK_SITES, (s) => s.zone === 'minju_plaza')],
    ['hana', '하스 앞 푸드트럭 왔다!', idsOf(TRUCK_SITES, (s) => s.zone === 'hana_square')],
  ]),
  ...beside('night_stall', { hours: [h(17), h(2)] }, [
    ['toast_smell', '고대토스트 냄새 못 참지', stall('toast')],
    ['toast_price', `토스트 ${price('toast')}이면 든든해`, stall('toast')],
    ['bungeo_price', `${STALL_SITES.find((s) => s.kind === 'bungeo')!.menu} ${price('bungeo')}이래`, stall('bungeo')],
    ['bungeo_head', '붕어빵은 머리부터 먹지?', stall('bungeo')],
    ['bungeo_filling', '팥이 꼬리까지 꽉 찼어', stall('bungeo')],
    ['tent_broth', '어묵 국물 무한 리필이래', stall('tent')],
    ['tent_price', `어묵·우동 ${price('tent')}이네`, stall('tent')],
    ['tent_udon', '가락우동 한 그릇 하고 가자', stall('tent')],
    ['bunsik_hot', '법후 떡볶이 매콤하다', stall('bunsik')],
    ['bunsik_price', `떡볶이 ${price('bunsik')}이면 되네`, stall('bunsik')],
    ['bunsik_both', '떡볶이에 어묵까지 먹자', stall('bunsik')],
    ['cupbap_price', `스팸마요 ${price('cupbap')}이래`, stall('cupbap')],
    ['cupbap_fast', '컵밥 2분이면 나온대', stall('cupbap')],
    ['cupbap_lab', '실험 끝나면 컵밥이지', stall('cupbap'), STUDENT],
    ['lamp', '포차 불빛 보니 배고프다', null, { light: 'night' }],
  ]),
  ...beside('cafe_patio', { sky: 'clear', light: 'day' }, [
    ['seat', '야외석 자리 났다, 앉자', null],
    ['latte', '테라스에서 라떼 한잔?', null],
    ['sun', '햇볕 좋은데 밖에 앉자', null],
    ['coffee', '커피 한 잔만 하고 가자', null],
    ['study', '테라스가 공부 더 잘돼', null, STUDENT],
    ['cake', '케이크도 하나 시킬까?', null],
    ['laptop', '노트북 펴기 딱 좋은 자리', null, STUDENT],
    ['chamsari', '참살이 테라스 운치 있다', idsOf(PATIO_SITES, (s) => s.district === 'chamsari')],
  ]),
  ...beside('subway', { hours: [h(5, 30), h(0, 30)] }, [
    ['commute', '난 6호선 타고 통학해', null, STUDENT],
    ['late', '6호선 놓쳐서 지각이야', null, { who: 'student', hours: [h(8), h(11)] }],
    ['work', '출근길 6호선 꽉 찼더라', null, { hours: [h(7), h(10)] }],
    ['home', '퇴근길 6호선 붐비겠다', null, { hours: [h(17), h(20)] }],
    ['last', '6호선 막차 시간 확인했어?', null, { hours: [h(22), h(0, 30)] }],
    ['which_exit', '몇 번 출구로 나가야 돼?', null],
    ['anam_meet', '안암역 앞에서 만나자', idsOf(EXIT_SITES, (e) => e.station === 'anam')],
    ['anam_next', '한 정거장이면 고려대역', idsOf(EXIT_SITES, (e) => e.station === 'anam')],
    ['ku_meet', '고려대역 앞에서 기다릴게', idsOf(EXIT_SITES, (e) => e.station === 'korea_univ')],
    ['ku_next', '안암역까지 한 정거장이야', idsOf(EXIT_SITES, (e) => e.station === 'korea_univ')],
  ]),
  ...beside('bike', { sky: 'clear', hours: [h(6), h(23)] }, [
    ['which', '따릉이 탈까, 셔틀 탈까?', null],
    ['hill', '언덕은 셔틀이 답이야', null],
    ['downhill', '내리막은 따릉이가 최고', null],
    ['return', '따릉이 반납하고 갈게', null],
    ['left', `따릉이 ${BIKES_PER_STATION}대 남았네`, null],
    ['saddle', '안장 높이부터 맞추자', null],
    ['weather', '날 맑은데 따릉이 타자', null, { light: 'day' }],
    ['legs', '따릉이로 언덕은 무리야', null],
  ]),
  ...beside('clock', {}, [
    ['soon', '시계탑 보니 곧 정각이네', null, { chime: 'before' }],
    ['run', '곧 정각이야, 뛰자!', null, { chime: 'before', who: 'student', hours: [h(8, 30), h(18)] }],
    ['struck', '시계탑 봐, 딱 정각이야', null, { chime: 'after' }],
    ['hour_gone', '벌써 한 시간이 지났네', null, { chime: 'after' }],
    ['glow', '밤 시계탑 불빛 예쁘다', null, { light: 'night' }],
    ['lit', '시계탑에 불 들어왔네', null, { light: 'night' }],
    ['meet', '불 켜진 시계탑 앞에서 봐', null, { light: 'night' }],
    ['go_home', '시계탑 보니 집 갈 시간', null, { light: 'night', hours: [h(21), h(2)] }],
  ]),
  ...beside('speed_trap', {}, [
    ['camera', '여기 단속 카메라 있어', null],
    ['caught', '과속하면 바로 찍힌다', null],
    ['slow', '카메라 앞에선 천천히!', null],
    ['ticket', '과속 딱지 또 날아왔대', null],
    ['driver', '운전할 때 여기 조심해', null],
    ['zone', '여기 단속 구간이잖아', null],
    ['curve', '이 커브는 천천히 돌아야 해', idsOf(SPEED_TRAPS, (t) => t.id === 'gaeunsa_curve')],
    ['uphill', '오르막이라고 밟으면 찍혀', idsOf(SPEED_TRAPS, (t) => t.id === 'inchonro_hill')],
  ]),
  ...beside('bus_shelter', { hours: [h(5), h(24)] }, [
    ['branch_colour', `초록색 ${BRANCH.number}번 타면 돼`, servedBy('seoul_273')],
    ['branch_kind', `${BRANCH.number}번은 ${BRANCH.kind}이라 초록색`, servedBy('seoul_273')],
    ['branch_when', `${BRANCH.number}번 언제 오지?`, servedBy('seoul_273')],
    ['branch_to', `혜화 갈 땐 ${BRANCH.number}번이지`, servedBy('seoul_273')],
    ['trunk_colour', `파란색 ${TRUNK.number}번 타면 돼`, servedBy('seoul_144')],
    ['trunk_kind', `${TRUNK.number}번은 ${TRUNK.kind}이라 파란색`, servedBy('seoul_144')],
    ['trunk_queue', `${TRUNK.number}번 줄 여기 맞죠?`, servedBy('seoul_144')],
    ['trunk_to', `종로 가려면 ${TRUNK.number}번 타자`, servedBy('seoul_144')],
    ['shuttle', '고대셔틀도 여기 서지?', servedBy('ku_shuttle')],
    ['rain', '승차대에서 비 좀 피하자', null, { sky: 'rain' }],
    ['bench', '승차대 의자에 앉아 있자', null],
  ]),
];

const known = (deed: NonNullable<BanterLine['deed']>, rows: readonly (readonly [id: string, text: string, when?: When])[]): BanterLine[] =>
  rows.map(([id, text, when]) => ({ id: `known.${id}`, text, ...when, deed }));

const ABOUT_PLAYER: readonly BanterLine[] = [
  ...known('legend', [
    ['legend_there', `어, ${LEGEND.title}다!`],
    ['legend_first', '레전드 실물 처음 봐!'],
    ['legend_codex', `도감 ${LEGEND.at}종 채운 분이래`],
    ['legend_hello', '레전드한테 인사해 볼까?', STUDENT],
  ]),
  ...known('titled', [
    ['titled_high', '도감 칭호 높은 분이다'],
    ['titled_seen', '저분 칭호 봤어? 대단해'],
    ['titled_knows', '저분은 학교를 다 꿰고 있대', STUDENT],
  ]),
  ...known('photo_all', [
    ['photo_all', `${SIGHTS}경 다 찍은 분!`],
    ['photo_done', `안암 ${SIGHTS}경 완주했대`],
    ['photo_good', '저분 사진 그렇게 잘 찍는대'],
    ['photo_us', `우리도 ${SIGHTS}경 돌아볼까?`],
  ]),
  ...known('speed_all', [
    ['speed_legend', '저 사람, 단속 전설이래'],
    ['speed_stars', `별 ${TOTAL_STARS}개 그 드라이버다!`],
    ['speed_driver', '전설의 드라이버 아니야?'],
  ]),
  ...known('quiz_all', [
    ['quiz_all', `퀴즈 ${QUESTION_COUNT}문제 다 맞혔대`],
    ['quiz_scholar', `${SCHOLAR}님 지나가신다`],
    ['quiz_full', '상식 퀴즈 만점자다!'],
    ['quiz_tutor', '저분한테 과외받고 싶다', STUDENT],
  ]),
];

/** The city always looks like late October, with leaves on the ground and a sunset shortly before six. */
const EVERY_DAY: readonly BanterLine[] = [
  { id: 'rain_two', text: '우산 하나로 둘이 쓰자', sky: 'rain' },
  { id: 'rain_buy', text: '편의점에서 우산 하나 사자', sky: 'rain', needs: 'no_umbrella' },
  { id: 'rain_forgot', text: '우산 또 집에 두고 왔어', sky: 'rain', needs: 'no_umbrella' },
  { id: 'rain_sound', text: '빗소리 들으니까 졸리다', sky: 'rain' },
  { id: 'rain_leaves', text: '젖은 낙엽 미끄러우니 조심', sky: 'rain' },
  { id: 'rain_bus', text: '버스 올 때까지 우산 쓰자', at: ['godaeap', 'ogeori'], sky: 'rain', hours: [h(5), h(24)] },
  { id: 'rain_night', text: '비 오는 밤거리 운치 있다', sky: 'rain', light: 'night' },
  { id: 'rain_class', text: '비 오는데 휴강 안 하나?', at: CAMPUS, sky: 'rain', who: 'student', hours: [h(8), h(16)] },
  { id: 'late_break', text: '밤샘하다 바람 쐬러 나왔어', at: PLAZA, light: 'night', who: 'student', hours: [h(22), h(5)] },
  { id: 'late_library', text: '오늘도 중도에서 밤새우네', at: PLAZA, light: 'night', who: 'student', hours: [h(22), h(5)] },
  { id: 'late_first_train', text: '첫차 다닐 때까지 버티자', light: 'night', hours: [h(1), h(5)] },
  { id: 'late_dawn', text: '벌써 새벽이야, 들어가자', light: 'night', hours: [h(0), h(5)] },
  { id: 'late_quiet', text: '새벽 캠퍼스 정말 조용하다', at: CAMPUS, light: 'night', hours: [h(1), h(6)] },
  { id: 'night_lamps', text: '가로등 켜진 길로 가자', light: 'night' },
  { id: 'night_air', text: '밤공기 선선해서 좋다', sky: 'dry', light: 'night' },
  { id: 'morning_air', text: '아침 공기 상쾌하다', sky: 'dry', hours: [h(6), h(9)] },
  { id: 'morning_meal', text: '아침은 먹고 나왔어?', hours: [h(7), h(10)] },
  { id: 'after_lunch', text: '점심 먹으니까 졸리다', hours: [h(13), h(15)] },
  { id: 'sunset', text: '오늘 노을 진짜 예쁘다', sky: 'clear', hours: [h(17), h(18)] },
  { id: 'autumn_leaves', text: '낙엽 밟는 소리 좋다', sky: 'dry' },
  { id: 'autumn_ginkgo', text: '은행 밟았나 봐, 냄새나', sky: 'dry' },
  { id: 'autumn_photo', text: '단풍 배경으로 한 장 찍자', sky: 'clear', light: 'day' },
];

export const LINES_V2: readonly BanterLine[] = [...AT_LANDMARKS, ...ABOUT_PLAYER, ...EVERY_DAY];
