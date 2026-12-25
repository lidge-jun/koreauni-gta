/**
 * The third set of lines: what people say beside the history panels, the buskers, the cat shelters, the pickup places of the delivery riders and
 * the food trucks, and about a player who has finished one of these activities. Places, years, menus, titles and counts come from the modules
 * that own them. LINES stays the first two sets; whoever wants all three takes LINES_ALL.
 */
import { DELIVERY_ORDERS, PICKUP_HUBS } from '../../gameplay/anam_delivery_express/catalog.ts';
import type { DeliveryOrder } from '../../gameplay/anam_delivery_express/catalog.ts';
import { COURSES } from '../../gameplay/campus_running_club/catalog.ts';
import { BUSKING_SITES, isBuskingHour, isDry, TIP_WON } from '../../places/campus_busking/sites.ts';
import type { BuskingSiteId, Sky } from '../../places/campus_busking/sites.ts';
import { COMPLETE_TITLE as CAT_GUARDIAN, SHELTER_COUNT, SHELTER_SITES } from '../../places/campus_cat_shelters/sites.ts';
import type { ShelterId } from '../../places/campus_cat_shelters/sites.ts';
import { BOOTH_COUNT } from '../../places/campus_club_fair/sites.ts';
import { HISTORY_SITES, SITE_COUNT as PANEL_COUNT } from '../../places/campus_history_walk/sites.ts';
import type { HistoryId } from '../../places/campus_history_walk/sites.ts';
import { TRUCK_SITES } from '../../places/ku_signature_props/sites.ts';
import type { PropZone } from '../../places/ku_signature_props/sites.ts';
import { RUN_STARS, STREAK_FROM } from './fame.ts';
import { LINES } from './lines.ts';
import type { BanterLine, CampusSpot, FameId, NearSpots, Stage } from './types.ts';

// ---- places

/** Whoever walks past one of these places within this horizontal distance may talk about it, metres. */
export const SPOT_RADIUS_M = 22;

interface Place { readonly id: string; readonly x: number; readonly z: number }
export const SPOT_SITES: Readonly<Record<CampusSpot, readonly Place[]>> = {
  history_walk: HISTORY_SITES,
  campus_busking: BUSKING_SITES,
  cat_shelters: SHELTER_SITES,
  delivery_hubs: PICKUP_HUBS.map((q) => ({ id: q.id, x: q.at[0], z: q.at[1] })),
  food_trucks: TRUCK_SITES,
};
export const SPOTS = Object.keys(SPOT_SITES) as readonly CampusSpot[];

/** All places in a row, those of one kind next to each other. Kind k lies between FIRST[k] and FIRST[k + 1]. */
const ALL = SPOTS.flatMap((mark) => SPOT_SITES[mark]);
const IDS: readonly string[] = ALL.map((s) => s.id);
const X = Float64Array.from(ALL, (s) => s.x);
const Z = Float64Array.from(ALL, (s) => s.z);
const FIRST = new Uint16Array(SPOTS.length + 1);
SPOTS.forEach((mark, k) => { FIRST[k + 1] = FIRST[k]! + SPOT_SITES[mark].length; });

export const noSpots = (): NearSpots => ({ history_walk: null, campus_busking: null, cat_shelters: null, delivery_hubs: null, food_trucks: null });

/** Writes the closest place of every kind within reach into the given object, and makes no new one. A broken position is near nothing. */
export function spotsNear(x: number, z: number, out: NearSpots): NearSpots {
  for (let k = 0; k < SPOTS.length; k++) {
    let best: string | null = null;
    let gap = SPOT_RADIUS_M * SPOT_RADIUS_M;
    for (let i = FIRST[k]!; i < FIRST[k + 1]!; i++) {
      const dx = X[i]! - x;
      const dz = Z[i]! - z;
      const d = dx * dx + dz * dz;
      if (!(d <= gap)) continue;
      gap = d;
      best = IDS[i]!;
    }
    out[SPOTS[k]!] = best;
  }
  return out;
}

/** What the buskers do at this hour and in this weather, by their own rules. */
export const stageAt = (clockMinutes: number, sky: Sky): Stage => (!isBuskingHour(clockMinutes) ? 'closed' : isDry(sky) ? 'playing' : 'resting');

// ---- names and numbers of the other modules

/** A renamed id must not silence a line, so it is an error. */
function owned<T extends { readonly id: string }>(list: readonly T[], id: T['id']): T {
  const found = list.find((q) => q.id === id);
  if (!found) throw new Error('campus_banter: a line has lost ' + id);
  return found;
}
const year = (id: HistoryId): string => parseInt(owned(HISTORY_SITES, id).year, 10) + '년';
const order = (id: string): DeliveryOrder => owned(DELIVERY_ORDERS, id);
const trucksAt = (zone: PropZone): readonly string[] => {
  const ids = TRUCK_SITES.filter((s) => s.zone === zone).map((s) => s.id);
  if (ids.length === 0) throw new Error('campus_banter: a line has lost its truck at ' + zone);
  return ids;
};

// ---- lines

const h = (hour: number, minute = 0): number => hour * 60 + minute;
type When = Omit<BanterLine, 'id' | 'text' | 'near' | 'deed' | 'spot' | 'fame'>;
type Row = readonly [id: string, text: string, when?: When];
const STUDENT: When = { who: 'student' };

/** Sites: only beside these of its kind. Null: beside all of them. */
const beside = (mark: CampusSpot, sites: readonly string[] | null, always: When, rows: readonly Row[]): BanterLine[] =>
  rows.map(([id, text, when]) => ({ id: mark + '.' + id, text, ...always, ...when, spot: sites ? { mark, sites } : { mark } }));
const panel = (id: HistoryId, rows: readonly Row[]): BanterLine[] => beside('history_walk', [owned(HISTORY_SITES, id).id], {}, rows);
const stage = (id: BuskingSiteId, rows: readonly Row[]): BanterLine[] => beside('campus_busking', [owned(BUSKING_SITES, id).id], { stage: 'playing' }, rows);
const shelter = (id: ShelterId, rows: readonly Row[]): BanterLine[] => beside('cat_shelters', [owned(SHELTER_SITES, id).id], {}, rows);
/** About one order, at the place and in the hours in which it is wanted. */
const orderLine = (id: string, name: string, text: string): BanterLine[] => {
  const { hubId, hours: [from, to] } = order(id);
  return beside('delivery_hubs', [owned(PICKUP_HUBS, hubId).id], { hours: [h(from), h(to)] }, [[name, text]]);
};

const AT_SPOTS: readonly BanterLine[] = [
  ...beside('history_walk', null, {}, [
    ['read', '역사 패널 읽고 가자'],
    ['tour', '역사 패널 ' + PANEL_COUNT + '곳 다 돌아볼까?'],
    ['proud', '읽다 보니 괜히 뿌듯하네'],
    ['guide', '후배 오면 여기 보여 줘야지', STUDENT],
  ]),
  ...panel('boseong_1905', [
    ['boseong_start', year('boseong_1905') + ' 보성전문이 시작이래'],
    ['boseong_root', '고대 뿌리가 보성전문이구나'],
    ['boseong_founder', '이용익 선생이 세운 학교래'],
  ]),
  ...panel('main_hall_1934', [
    ['hall_year', '본관이 ' + year('main_hall_1934') + '에 지어졌대'],
    ['hall_heritage', '본관이 나라에서 정한 사적이래'],
    ['hall_granite', '화강석 본관 볼수록 멋지다'],
  ]),
  ...panel('university_1946', [
    ['university_year', year('university_1946') + '에 고려대가 됐구나'],
    ['university_president', '초대 총장이 현상윤 선생이래'],
  ]),
  ...panel('april18_1960', [
    ['april_remember', '4·18 의거, 잊지 말자'],
    ['april_led', '4·18이 4·19로 이어졌대'],
    ['april_crowd', '선배들 3천여 명이 나섰대'],
  ]),
  ...panel('goyeonjeon_1965', [
    ['goyeonjeon_five', '고연전은 다섯 종목이지'],
    ['goyeonjeon_win', '올해 고연전도 꼭 이기자!', STUDENT],
    ['goyeonjeon_year', '고연전이 ' + year('goyeonjeon_1965') + '에 재개됐대'],
  ]),
  ...panel('science_med_campus', [
    ['science_year', '하나스퀘어 ' + year('science_med_campus') + ' 준공이래'],
    ['science_wing', '안암병원 신관은 2023년생이네'],
  ]),

  ...beside('campus_busking', null, { stage: 'playing' }, [
    ['encore', '앵콜! 앵콜!'],
    ['title', '이 노래 제목 뭐지?'],
    ['one_more', '한 곡만 더 듣고 가자'],
    ['live', '라이브라 그런지 더 좋다'],
    ['tip', '버스킹 팁 ' + TIP_WON.toLocaleString('ko-KR') + '원 넣고 왔어'],
    ['clap', '박수 한번 크게 쳐 주자'],
  ]),
  ...stage('minju_square', [
    ['minju_guitar', '민광에 통기타 소리 좋다'],
    ['minju_request', '신청곡도 받아 준대'],
  ]),
  ...stage('chamsari_corner', [
    ['chamsari_ballad', '이 발라드 밤거리에 딱이다', { light: 'night' }],
    ['chamsari_keys', '건반 소리 완전 감성이네'],
  ]),
  ...stage('hana_square', [
    ['hana_jazz', '하스에서 재즈라니 멋지다'],
    ['hana_cajon', '카혼 박자에 어깨가 들썩여'],
  ]),
  ...beside('campus_busking', null, { stage: 'resting' }, [
    ['rain_off', '비 와서 버스킹 쉬나 봐'],
    ['rain_wait', '비 그치면 버스킹 하겠지?'],
    ['rain_cover', '악기 젖을까 봐 덮어 놨네'],
    ['rain_miss', '오늘은 노래 못 듣겠네'],
  ]),

  ...beside('cat_shelters', null, {}, [
    ['only_food', '사료만 줘야지, 간식은 참자'],
    ['water', '물그릇도 채워 줘야겠다'],
    ['quiet', '쉿, 고양이 놀라겠다'],
    ['thanks', '고양이 밥 챙기는 분 최고야'],
    ['count', '이런 급식소가 ' + SHELTER_COUNT + '곳이나 있대'],
  ]),
  ...shelter('aegineung_cheese', [
    ['cheese_belly', '치즈는 처음 봐도 배 보인대'],
    ['cheese_paws', '치즈는 앞발만 하얗대'],
  ]),
  ...shelter('sk_future_tuxedo', [
    ['tuxedo_suit', '턱시도는 늘 정장 차림이네'],
    ['tuxedo_talk', '턱시도야, 발표 대신 해 줘', STUDENT],
  ]),
  ...shelter('squirrel_calico', [
    ['calico_steps', '삼색이는 발소리로 알아본대'],
    ['calico_truce', '삼색이랑 다람쥐 휴전 중이래'],
  ]),
  ...shelter('minju_black', [
    ['black_eyes', '까망이는 밤에 눈만 보여', { light: 'night' }],
    ['black_cheer', '까망이 응원 소리도 안 무섭대'],
  ]),
  ...shelter('central_mackerel', [
    ['mackerel_round', '고등어 순찰 돌 시간이네'],
    ['mackerel_name', '이름이 고등어래, 귀엽다'],
  ]),

  ...beside('delivery_hubs', null, {}, [
    ['ready', '라이더님, 포장 나왔어요!'],
    ['wait', '포장 주문 언제 나오지?'],
    ['job', '배달 알바 나도 해 볼까?', STUDENT],
    ['soup', '국물 안 새게 들고 가야 해'],
    ['fast', '저 라이더 엄청 빠르네'],
    ['takeout', '배달보다 포장이 빠르겠지?'],
    ['careful', '배달 오토바이 온다, 조심!'],
  ]),
  ...orderLine('chamsari_tteokbokki', 'chamsari_tteokbokki', order('chamsari_tteokbokki').menu + ' 나왔다'),
  ...orderLine('chamsari_sandwich', 'chamsari_sandwich', '조모임 샌드위치 찾으러 왔어'),
  ...orderLine('anam_jeyuk', 'anam_jeyuk', order('anam_jeyuk').menu + ' 포장이요!'),
  ...orderLine('anam_chicken', 'anam_chicken', '뒤풀이 치킨 포장 언제 되지?'),
  ...orderLine('beophu_gukbap', 'beophu_gukbap', order('beophu_gukbap').menu + '도 포장된대'),
  ...orderLine('beophu_cupbap', 'beophu_cupbap', order('beophu_cupbap').menu + ' 주세요'),

  ...beside('food_trucks', null, { hours: [h(11), h(21)] }, [
    ['two', '줄 선 김에 두 개 시키자'],
    ['smell', '냄새에 이끌려 줄 섰어'],
    ['quick', '줄 금방 줄어, 기다리자'],
    ['crimson', '크림슨 트럭 보니 배고프다'],
    ['bite', '한 입만! 딱 한 입만!'],
    ['undecided', '뭐 먹을지 아직 못 골랐어'],
    ['save_place', '줄 좀 맡아 줘, 금방 올게'],
  ]),
  ...beside('food_trucks', trucksAt('minju_plaza'), { hours: [h(11), h(21)] }, [
    ['minju_smell', '민광이 온통 맛있는 냄새야'],
    ['minju_after', '응원 연습 끝나고 먹자', STUDENT],
  ]),
  ...beside('food_trucks', trucksAt('hana_square'), { hours: [h(11), h(21)] }, [
    ['hana_smell', '실험하다 냄새 맡고 나왔어', STUDENT],
    ['hana_queue', '하스 지나다 줄부터 섰네'],
  ]),
];

const known = (fame: FameId, rows: readonly Row[]): BanterLine[] => rows.map(([id, text, when]) => ({ id: 'fame.' + id, text, ...when, fame }));

const ABOUT_PLAYER: readonly BanterLine[] = [
  ...known('history_all', [
    ['history_all', '역사 패널 ' + PANEL_COUNT + '곳 완독했대'],
    ['history_scholar', '저분이 고대 역사 박사래'],
    ['history_ask', '학교 역사는 저분한테 묻자', STUDENT],
    ['history_end', '패널 글을 다 읽은 분이야'],
  ]),
  ...known('busking_all', [
    ['busking_all', '버스킹 ' + BUSKING_SITES.length + '곳 다 응원했대'],
    ['busking_known', '버스커들이 아는 그분이다'],
    ['busking_tipper', '버스킹 팁 주던 분 맞지?'],
    ['busking_encore', '앵콜을 부르는 분이래'],
  ]),
  ...known('cats_all', [
    ['cats_title', CAT_GUARDIAN + '님이다!'],
    ['cats_all', '급식소 ' + SHELTER_COUNT + '곳 다 돌봤대'],
    ['cats_follow', '냥이들이 따르는 그분이야'],
    ['cats_meal', '고양이 밥 챙겨 준 분이지?'],
  ]),
  ...known('courier', [
    ['courier_name', '배달 잘한다고 소문난 분이야'],
    ['courier_job', '안암 배달 알바 하던 분이다'],
    ['courier_mine', '내 배달도 저분이 왔으면'],
  ]),
  ...known('courier_streak', [
    ['streak_who', STREAK_FROM + '연속 배달 그분 맞지?'],
    ['streak_ace', '연속 배달 장인이 떴다!'],
    ['streak_row', '배달을 연달아 성공했대'],
  ]),
  ...known('fair_all', [
    ['fair_all', '박람회 부스 ' + BOOTH_COUNT + '곳 다 돌았대'],
    ['fair_wanted', '동아리마다 모셔 가려 한대'],
    ['fair_join', '우리 동아리 들어오세요!', STUDENT],
  ]),
  ...known('running_ace', [
    ['running_title', '어, 러닝 크루 에이스다!'],
    ['running_stars', '러닝 크루 별 ' + RUN_STARS + '개 그분이다'],
    ['running_courses', '러닝 코스 ' + COURSES.length + '개 다 별 셋이래'],
    ['running_pace', '저분 따라 뛰면 숨차겠다'],
  ]),
];

export const LINES_V3: readonly BanterLine[] = [...AT_SPOTS, ...ABOUT_PLAYER];
/** All three sets, as the game uses them. */
export const LINES_ALL: readonly BanterLine[] = [...LINES, ...LINES_V3];
