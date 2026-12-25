/**
 * The fourth set of lines: what people say below the night lanterns, at the sports grounds, at the gates of the drift zones and beside the
 * coffee kiosks, stone lanterns and payphones, about a player who has finished one of the newer collections, and about the hour and the
 * weather. Places, names, titles and counts come from the modules that own them. LINES_ALL stays the first three sets; whoever wants all four
 * takes LINES_ALL_V4.
 */
import { COMPLETE_TITLE as DRIFT_KING, DRIFT_ZONES, MAX_STARS, TOTAL_STARS, ZONE_COUNT } from '../../gameplay/anam_drift_zones/catalog.ts';
import type { ZoneId } from '../../gameplay/anam_drift_zones/catalog.ts';
import { courseOf } from '../../gameplay/anam_drift_zones/course.ts';
import { CODEX_RANKS } from '../../gameplay/campus_codex/catalog.ts';
import { COMPLETE_TITLE as TIGER_GUARDIAN, TIGER_TOTAL } from '../../gameplay/campus_hidden_tigers/catalog.ts';
import { MILESTONES, QUESTION_COUNT } from '../../gameplay/campus_quiz/catalog.ts';
import { LANTERN_SPANS } from '../../places/anam_night_lanterns/sites.ts';
import type { LanternDistrict } from '../../places/anam_night_lanterns/sites.ts';
import { KIOSK_SITES, LANTERN_SITES, PAYPHONE_SITES } from '../../places/anam_v4_props_b2/sites.ts';
import type { PropZone } from '../../places/anam_v4_props_b2/sites.ts';
import { PROP_SITES } from '../../places/campus_sports_craft/sites.ts';
import type { PropKind as SportsKind, PropZone as SportsZone } from '../../places/campus_sports_craft/sites.ts';
import { LINES_ALL, SPOT_RADIUS_M } from './lines_v3.ts';
import type { BanterLine, BanterZone, CampusSpotV4, FameId, NearSpotsV4 } from './types.ts';

// ---- places

interface Place { readonly id: string; readonly x: number; readonly z: number }
/** A string of lanterns counts from its middle. A drift zone has a gate at both ends, and both carry the id of the zone. */
export const SPOT_SITES_V4: Readonly<Record<CampusSpotV4, readonly Place[]>> = {
  night_lanterns: LANTERN_SPANS.map(({ id, a, b }) => ({ id, x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2 })),
  sports_courts: PROP_SITES,
  drift_zones: DRIFT_ZONES.flatMap((zone) => courseOf(zone).gates.map(({ x, z }) => ({ id: zone.id, x, z }))),
  v4_street_props: [...KIOSK_SITES, ...LANTERN_SITES, ...PAYPHONE_SITES],
};
export const SPOTS_V4 = Object.keys(SPOT_SITES_V4) as readonly CampusSpotV4[];

/** All places in a row, those of one kind next to each other. Kind k lies between FIRST[k] and FIRST[k + 1]. */
const ALL = SPOTS_V4.flatMap((mark) => SPOT_SITES_V4[mark]);
const IDS: readonly string[] = ALL.map((s) => s.id);
const X = Float64Array.from(ALL, (s) => s.x);
const Z = Float64Array.from(ALL, (s) => s.z);
const FIRST = new Uint16Array(SPOTS_V4.length + 1);
SPOTS_V4.forEach((mark, k) => { FIRST[k + 1] = FIRST[k]! + SPOT_SITES_V4[mark].length; });

export const noSpotsV4 = (): NearSpotsV4 => ({ night_lanterns: null, sports_courts: null, drift_zones: null, v4_street_props: null });

/** spotsNear() for the places of this set, with the same reach. It makes no new object either. */
export function spotsNearV4(x: number, z: number, out: NearSpotsV4): NearSpotsV4 {
  for (let k = 0; k < SPOTS_V4.length; k++) {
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
    out[SPOTS_V4[k]!] = best;
  }
  return out;
}

// ---- names of the other modules

/** A renamed place must not silence a line, so it is an error. */
function idsOf<T extends { readonly id: string }>(sites: readonly T[], wanted: (site: T) => boolean): readonly string[] {
  const ids = sites.filter(wanted).map((s) => s.id);
  if (ids.length === 0) throw new Error('campus_banter: a line has lost its place');
  return ids;
}
const nameOf = (id: ZoneId): string => {
  const zone = DRIFT_ZONES.find((q) => q.id === id);
  if (!zone) throw new Error('campus_banter: a line has lost ' + id);
  return zone.name;
};
const TOP_TITLE = CODEX_RANKS.at(-1)!.title;
const SCHOLAR = MILESTONES.at(-1)!.title;

// ---- lines

const h = (hour: number, minute = 0): number => hour * 60 + minute;
const PLAZA: readonly BanterZone[] = ['main_gate', 'central_plaza', 'main_hall'];
const CAMPUS: readonly BanterZone[] = [...PLAZA, 'minju', 'campus'];
const STREET: readonly BanterZone[] = ['chamsari', 'ogeori', 'godaeap', 'beophu'];
type When = Omit<BanterLine, 'id' | 'text' | 'near' | 'deed' | 'spot' | 'stage' | 'fame' | 'spotV4'>;
type Row = readonly [id: string, text: string, when?: When];
const STUDENT: When = { who: 'student' };
const DRY: When = { sky: 'dry' };

/** Sites: only beside these of its kind. Null: beside all of them. */
const beside = (mark: CampusSpotV4, sites: readonly string[] | null, always: When, rows: readonly Row[]): BanterLine[] =>
  rows.map(([id, text, when]) => ({ id: mark + '.' + id, text, ...always, ...when, spotV4: sites ? { mark, sites } : { mark } }));

/** The lanterns shine after dark, and nobody stops below them in the rain. */
const LIT: When = { sky: 'dry', light: 'night' };
const strings = (district: LanternDistrict, rows: readonly Row[]): BanterLine[] => beside('night_lanterns', idsOf(LANTERN_SPANS, (s) => s.district === district), LIT, rows);
const ground = (zone: SportsZone, rows: readonly Row[]): BanterLine[] => beside('sports_courts', idsOf(PROP_SITES, (s) => s.zone === zone), DRY, rows);
const fitting = (kinds: readonly SportsKind[], rows: readonly Row[]): BanterLine[] => beside('sports_courts', idsOf(PROP_SITES, (s) => kinds.includes(s.kind)), DRY, rows);
const gate = (id: ZoneId, rows: readonly Row[]): BanterLine[] => beside('drift_zones', idsOf(DRIFT_ZONES, (q) => q.id === id), {}, rows);
/** Beside the props of one kind, or beside those of them in one zone. */
const prop = (sites: typeof KIOSK_SITES, zone: PropZone | null, always: When, rows: readonly Row[]): BanterLine[] =>
  beside('v4_street_props', idsOf(sites, (s) => zone === null || s.zone === zone), always, rows);
const OPEN: When = { hours: [h(8), h(21)] };

const AT_SPOTS: readonly BanterLine[] = [
  ...beside('night_lanterns', null, LIT, [
    ['look_up', '위 좀 봐, 초롱에 불 켜졌어'],
    ['photo', '초롱 밑에서 한 장 찍자'],
    ['glow', '골목에 은은한 불빛 좋다'],
    ['hanji', '전구 사이에 한지 초롱이네'],
    ['sway', '바람에 초롱이 살랑거린다'],
    ['walk', '초롱 따라 한 바퀴 걷자'],
    ['date', '여기 데이트 코스로 딱이네'],
    ['home', '집 가는 길이 환해서 좋다'],
    ['again', '내일 밤에도 여기로 오자'],
  ]),
  ...strings('chamsari', [
    ['chamsari_visit', '참살이길 초롱 보러 왔어'],
    ['chamsari_round', '초롱 아래서 한잔 더 할까?', { hours: [h(19), h(1)] }],
    ['chamsari_mood', '참살이길은 밤이 진짜지'],
  ]),
  ...strings('beophu', [
    ['beophu_alley', '법후 골목도 밤엔 예쁘구나'],
    ['beophu_mood', '법후 초롱 골목 분위기 좋다'],
    ['beophu_break', '책 덮고 나온 보람 있네', STUDENT],
  ]),
  ...strings('godae_ap', [
    ['godae_ap_meet', '고대앞 초롱 밑에서 만나자'],
    ['godae_ap_station', '안암역 골목도 초롱 달았네'],
  ]),

  ...beside('sports_courts', null, {}, [
    ['warm_up', '운동 전에 몸부터 풀자', DRY],
    ['shoes', '운동화 신고 올걸 그랬다', DRY],
    ['sweat', '땀 흘리니까 개운하다', DRY],
    ['rain', '비 오니까 운동은 내일 하자', { sky: 'rain' }],
  ]),
  ...ground('nokji_field', [
    ['nokji_goal', '녹지운동장 골대 번듯하네'],
    ['nokji_five', '공 차게 다섯 명만 모여라', STUDENT],
    ['nokji_keeper', '골키퍼 할 사람 없어?'],
    ['nokji_banner', '응원 배너 보니 힘이 난다'],
    ['nokji_sprint', '저 끝까지 전력 질주 어때?'],
  ]),
  ...fitting(['dugout'], [['nokji_dugout', '벤치에서 물 좀 마시자']]),
  ...ground('hwajeong_gym', [
    ['hwajeong_meet', '화정체육관 앞으로 모여!'],
    ['hwajeong_hoops', '농구 한 판 할 사람?'],
  ]),
  ...fitting(['pullup_bars', 'parallel_bars'], [
    ['hwajeong_pullup', '턱걸이 딱 한 개만 더!'],
    ['hwajeong_parallel', '평행봉 하다 팔 떨린다'],
  ]),
  ...fitting(['court_set'], [['hwajeong_balls', '공 보관함에 공 넣고 가자']]),
  ...ground('aegineung', [
    ['aegineung_stairs', '애기능 계단 오르기 도전!'],
    ['aegineung_breath', '계단 몇 칸에 벌써 숨차네'],
    ['aegineung_board', '안내판 보고 따라 해 보자'],
  ]),

  ...beside('drift_zones', null, {}, [
    ['here', '여기가 그 드리프트 존이래'],
    ['pylons', '파일런 사이가 출발선이래'],
    ['cross', '차 오나 잘 보고 건너자'],
    ['kerb', '구경은 인도에서만 하자'],
    ['sideways', '차가 옆으로 간다니 신기해'],
    ['stars', '존 ' + ZONE_COUNT + '곳에 별이 ' + TOTAL_STARS + '개래'],
    ['walker', '난 그냥 얌전히 걸을래'],
    ['rain', '비 와서 더 미끄럽겠다', { sky: 'rain' }],
    ['night', '밤엔 타이어 소리 다 들려', { light: 'night' }],
  ]),
  ...gate('gaeunsa_hairpin', [
    ['gaeunsa_name', nameOf('gaeunsa_hairpin') + ' 여기구나'],
    ['gaeunsa_temple', '절 가는 길에 헤어핀이라니'],
  ]),
  ...gate('inchon_hill_bend', [
    ['inchon_name', nameOf('inchon_hill_bend') + ' 맞지?'],
    ['inchon_slope', '언덕에서 미끄러지면 아찔해'],
  ]),
  ...gate('anam_ogeori_corner', [
    ['ogeori_name', nameOf('anam_ogeori_corner') + ' 여기지?'],
    ['ogeori_wide', '오거리 코너가 넓긴 넓다'],
  ]),
  ...gate('beophu_s_curve', [
    ['beophu_name', nameOf('beophu_s_curve') + ' 맞네'],
    ['beophu_winding', '북악산로 진짜 구불구불해'],
  ]),

  ...prop(KIOSK_SITES, null, OPEN, [
    ['kiosk_found', '커피 키오스크 여기 있었네'],
    ['kiosk_class', '수업 전에 커피 하나 사자', { who: 'student', hours: [h(8), h(16)] }],
    ['kiosk_taste', '길거리 커피도 꽤 맛있네'],
    ['kiosk_smell', '커피 향에 발길이 멈췄네'],
    ['kiosk_no_queue', '줄 없을 때 커피 사 두자'],
    ['kiosk_rain', '비 오는 날엔 따뜻한 커피지', { sky: 'rain' }],
  ]),
  ...prop(KIOSK_SITES, 'chamsari', OPEN, [['kiosk_chamsari', '참살이길 끝에서 커피 한잔']]),
  ...prop(KIOSK_SITES, 'science_library', OPEN, [['kiosk_library', '과도 옆에 커피 파니까 좋다', STUDENT]]),
  ...prop(KIOSK_SITES, 'korea_univ_station', OPEN, [['kiosk_station', '고려대역 나오면 커피부터']]),
  ...prop(LANTERN_SITES, null, {}, [
    ['lantern_granite', '화강암 석등 묵직하다'],
    ['lantern_photo', '석등 옆에서 사진 찍을래', DRY],
    ['lantern_count', '이런 석등이 ' + LANTERN_SITES.length + '개나 있대'],
    ['lantern_night', '밤에 석등 보니 운치 있다', LIT],
  ]),
  ...prop(LANTERN_SITES, 'main_hall', {}, [['lantern_hall', '본관 돌길에 석등 어울린다']]),
  ...prop(LANTERN_SITES, 'inchon_hall', {}, [['lantern_inchon', '인촌 산책로 석등 멋스럽네']]),
  ...prop(LANTERN_SITES, 'central_plaza_top', {}, [['lantern_plaza', '계단 위 석등에서 만나자']]),
  ...prop(PAYPHONE_SITES, null, {}, [
    ['payphone_still', '공중전화가 아직도 있네'],
    ['payphone_coin', '동전 있어? 전화 걸어 보자'],
    ['payphone_battery', '폰 꺼지면 공중전화뿐이지'],
    ['payphone_number', '외우는 번호가 집뿐이야'],
  ]),
  ...prop(PAYPHONE_SITES, 'anam_station', {}, [['payphone_anam', '안암역 공중전화 앞이야']]),
  ...prop(PAYPHONE_SITES, 'korea_univ_station', {}, [['payphone_ku', '고려대역 공중전화 앞에서 봐']]),
  ...prop(PAYPHONE_SITES, 'anam_hospital', {}, [['payphone_hospital', '병원 앞 공중전화 찾았다']]),
  ...prop(PAYPHONE_SITES, 'beophu', {}, [['payphone_beophu', '법후에 공중전화가 다 있네']]),
];

const known = (fame: FameId, rows: readonly Row[]): BanterLine[] => rows.map(([id, text, when]) => ({ id: 'fame.' + id, text, ...when, fame }));

const ABOUT_PLAYER: readonly BanterLine[] = [
  ...known('tiger_found', [
    ['tiger_found', '황금 호랑이 찾은 분이래'],
    ['tiger_me_too', '나도 황금 호랑이 찾아볼래'],
    ['tiger_heard', '숨은 호랑이를 봤다던데?'],
    ['tiger_where', '호랑이 상 어디서 찾았을까'],
  ]),
  ...known('tiger_all', [
    ['tiger_title', TIGER_GUARDIAN + '다!'],
    ['tiger_all', '황금 호랑이 ' + TIGER_TOTAL + '종 다 찾았대'],
    ['tiger_places', '호랑이 상 위치 다 아는 분'],
    ['tiger_hide', '호랑이도 저분껜 못 숨는대'],
  ]),
  ...known('drift_first', [
    ['drift_star', '드리프트 별 딴 사람이래'],
    ['drift_new', '드리프트 존 입문했다며?'],
    ['drift_learning', '저분 드리프트 배우는 중이래'],
    ['drift_corner', '코너 돌고 별 받은 분이다'],
  ]),
  ...known('drift_king', [
    ['drift_title', DRIFT_KING + ' 떴다!'],
    ['drift_all', '드리프트 별 ' + TOTAL_STARS + '개 그분이야'],
    ['drift_zones', '드리프트 ' + ZONE_COUNT + '곳 다 별 ' + MAX_STARS + '개래'],
    ['drift_ride', '저분 차 옆자리는 무섭겠다'],
  ]),
  ...known('quiz_full', [
    ['trivia_all', '고대 상식 ' + QUESTION_COUNT + '문항 완독했대'],
    ['trivia_title', '저분이 ' + SCHOLAR + '이래'],
    ['trivia_heart', '상식 문제를 통째로 외웠대'],
    ['trivia_none_left', '이제 낼 퀴즈가 없는 분이야'],
  ]),
  ...known('codex_top', [
    ['codex_arrives', '와, ' + TOP_TITLE + ' 떴다!'],
    ['codex_who', '저분이 ' + TOP_TITLE + '래'],
    ['codex_highest', '도감 최고 칭호를 땄대'],
    ['codex_filled', '도감을 저만큼 채우다니'],
    ['codex_awe', '최고 칭호는 처음 본다'],
  ]),
];

/** Each belongs to an hour, to the dark or to the rain, so a dry afternoon keeps the talk of the sets before. */
const EVERY_DAY: readonly BanterLine[] = [
  { id: 'v4.dawn_four', text: '새벽 네 시는 좀 심했다', hours: [h(4), h(5)] },
  { id: 'v4.morning_bed', text: '이불 밖은 역시 춥다', hours: [h(6), h(9)] },
  { id: 'v4.morning_sun', text: '해 뜨는 거 보면서 등교했어', at: CAMPUS, sky: 'dry', who: 'student', hours: [h(6, 30), h(8, 30)] },
  { id: 'v4.morning_class', text: '첫 수업 가는 발이 무겁다', at: CAMPUS, who: 'student', hours: [h(8), h(10)] },
  { id: 'v4.lunch_ladder', text: '점심 메뉴 사다리 타자', hours: [h(11), h(13)] },
  { id: 'v4.lunch_end', text: '점심시간 끝나기 전에 가자', hours: [h(12, 20), h(13, 20)] },
  { id: 'v4.evening_wind', text: '저녁 되니까 바람이 차다', sky: 'dry', hours: [h(18), h(21)] },
  { id: 'v4.evening_coat', text: '슬슬 코트 꺼낼 때가 됐네', hours: [h(18), h(23)] },
  { id: 'v4.evening_done', text: '오늘 하루도 고생했어', hours: [h(19), h(24)] },
  { id: 'v4.night_store', text: '집 가기 전에 편의점 들르자', light: 'night', hours: [h(20), h(1)] },
  { id: 'v4.night_stars', text: '하늘 봐, 별이 좀 보인다', sky: 'clear', light: 'night' },
  { id: 'v4.night_steps', text: '만 보 채우고 들어갈래', sky: 'dry', light: 'night', hours: [h(19), h(24)] },
  { id: 'v4.night_street', text: '밤인데도 거리가 북적이네', at: STREET, sky: 'dry', light: 'night', hours: [h(19), h(23)] },
  { id: 'v4.rain_ramen', text: '비 오는 밤엔 라면이지', sky: 'rain', light: 'night' },
  { id: 'v4.rain_blanket', text: '비 오니까 집에 눕고 싶다', sky: 'rain' },
  { id: 'v4.rain_cafe', text: '비 그칠 때까지 카페 가자', sky: 'rain', hours: [h(9), h(21)] },
  { id: 'v4.rain_bus', text: '빗길이라 버스 늦겠다', at: STREET, sky: 'rain', hours: [h(5), h(24)] },
  { id: 'v4.rain_window', text: '비 구경엔 창가 자리지', sky: 'rain', hours: [h(9), h(21)] },
];

export const LINES_V4: readonly BanterLine[] = [...AT_SPOTS, ...ABOUT_PLAYER, ...EVERY_DAY];
/** All four sets, as the game uses them. */
export const LINES_ALL_V4: readonly BanterLine[] = [...LINES_ALL, ...LINES_V4];
