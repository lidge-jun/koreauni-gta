/**
 * The fifth set of lines: what people say beside the photo arches, the murals, the autumn leaves, the flagpoles, the name stones and the taxi
 * stands, below the rooftop signs, at the lit crossings and beside the props of the squares, about a player who has returned lost things, driven
 * the taxi or filled the codex, and about autumn and the night. Places, names, titles and counts come from the modules that own them.
 * LINES_ALL_V4 stays the first four sets; whoever wants all five takes LINES_ALL_V5 and the picker of picker.ts.
 */
import { STANDS, TITLE as BEST_DRIVER, TITLE_RIDES } from '../../gameplay/anam_taxi_dispatch/catalog.ts';
import type { StandId } from '../../gameplay/anam_taxi_dispatch/catalog.ts';
import { CODEX_COUNT, CODEX_RANKS } from '../../gameplay/campus_codex/catalog.ts';
import { ITEM_TOTAL, LOST_FOUND_TITLE } from '../../gameplay/campus_lost_and_found/catalog.ts';
import { ROOF_SIGNS } from '../../places/anam_rooftop_signs/sites.ts';
import { CROSSWALK_SITES } from '../../places/anam_smart_crosswalks/sites.ts';
import { DESIGNS } from '../../places/anam_street_murals/atlas.ts';
import { MURAL_SITES } from '../../places/anam_street_murals/sites.ts';
import type { DesignIndex, MuralZone } from '../../places/anam_street_murals/sites.ts';
import { CARPET_SITES, DISTRICT_LABELS } from '../../places/campus_autumn_carpet/sites.ts';
import type { CarpetSite, District } from '../../places/campus_autumn_carpet/sites.ts';
import { HEADLINE as ARCH_HEADLINE } from '../../places/campus_photo_frames/sign.ts';
import { PHOTO_FRAME_SITES } from '../../places/campus_photo_frames/sites.ts';
import type { PhotoFrameId, PhotoFrameSite } from '../../places/campus_photo_frames/sites.ts';
import { FLAG_SITES, POLES } from '../../places/ku_ceremonial_flags/sites.ts';
import type { FlagSiteId } from '../../places/ku_ceremonial_flags/sites.ts';
import { HEADLINE as STONE_HEADLINE } from '../../places/ku_college_monoliths/plaque.ts';
import { MONOLITH_COUNT, MONOLITH_SITES } from '../../places/ku_college_monoliths/sites.ts';
import type { MonolithId } from '../../places/ku_college_monoliths/sites.ts';
import { BOLLARD_SITES, PROP_SITES, RACK_SITES, TABLE_SITES, UMBRELLA_SITES } from '../../places/ku_plaza_props_b4/sites.ts';
import { TRUCK_SITES } from '../../places/ku_signature_props/sites.ts';
import { TAXI_STREAK_FROM } from './fame.ts';
import { SPOT_RADIUS_M } from './lines_v3.ts';
import { LINES_ALL_V4 } from './lines_v4.ts';
import type { BanterLine, BanterZone, CampusSpotV5, FameId, NearSpotsV5 } from './types.ts';

// ---- places

interface Place { readonly id: string; readonly x: number; readonly z: number }
/** Middle of the leaves, as placeCarpet() of campus_autumn_carpet works it out on open ground. The trunk stands beside them. */
const middleOf = ({ id, patches }: CarpetSite): Place => ({
  id, x: patches.reduce((n, p) => n + p[0], 0) / patches.length, z: patches.reduce((n, p) => n + p[1], 0) / patches.length,
});
export const SPOT_SITES_V5: Readonly<Record<CampusSpotV5, readonly Place[]>> = {
  photo_frames: PHOTO_FRAME_SITES,
  street_murals: MURAL_SITES,
  autumn_carpet: CARPET_SITES.map(middleOf),
  ceremonial_flags: FLAG_SITES,
  college_monoliths: MONOLITH_SITES,
  taxi_stands: STANDS.map(({ id, at }) => ({ id, x: at[0], z: at[1] })),
  roof_signs: ROOF_SIGNS,
  smart_crosswalks: CROSSWALK_SITES.map(({ id, at }) => ({ id, x: at[0], z: at[1] })),
  plaza_props: PROP_SITES,
};
export const SPOTS_V5 = Object.keys(SPOT_SITES_V5) as readonly CampusSpotV5[];

/** All places in a row, those of one kind next to each other. Kind k lies between FIRST[k] and FIRST[k + 1]. */
const ALL = SPOTS_V5.flatMap((mark) => SPOT_SITES_V5[mark]);
const IDS: readonly string[] = ALL.map((s) => s.id);
const X = Float64Array.from(ALL, (s) => s.x);
const Z = Float64Array.from(ALL, (s) => s.z);
const FIRST = new Uint16Array(SPOTS_V5.length + 1);
SPOTS_V5.forEach((mark, k) => { FIRST[k + 1] = FIRST[k]! + SPOT_SITES_V5[mark].length; });

export const noSpotsV5 = (): NearSpotsV5 => ({
  photo_frames: null, street_murals: null, autumn_carpet: null, ceremonial_flags: null, college_monoliths: null, taxi_stands: null, roof_signs: null, smart_crosswalks: null, plaza_props: null,
});

/** spotsNear() for the places of this set, with the same reach. It makes no new object either. */
export function spotsNearV5(x: number, z: number, out: NearSpotsV5): NearSpotsV5 {
  for (let k = 0; k < SPOTS_V5.length; k++) {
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
    out[SPOTS_V5[k]!] = best;
  }
  return out;
}

/**
 * Leaves and tables are nobody's errand, so this close to a food truck they leave the talk of a dry day to the truck and keep their lines for the
 * morning, the dark and the rain. Test 55 holds the game to that on 민주광장.
 */
const besideTruck = (mark: CampusSpotV5, { id }: { readonly id: string }): boolean => {
  // Kinds share ids such as main_gate, so the kind belongs to the question.
  const place = SPOT_SITES_V5[mark].find((q) => q.id === id)!;
  return TRUCK_SITES.some((t) => (t.x - place.x) ** 2 + (t.z - place.z) ** 2 <= SPOT_RADIUS_M * SPOT_RADIUS_M);
};

// ---- names of the other modules

/** A renamed place must not silence a line, so it is an error. */
function idsOf<T extends { readonly id: string }>(sites: readonly T[], wanted: (site: T) => boolean): readonly string[] {
  const ids = sites.filter(wanted).map((s) => s.id);
  if (ids.length === 0) throw new Error('campus_banter: a line has lost its place');
  return ids;
}
function owned<T extends { readonly id: string }>(sites: readonly T[], id: T['id']): T {
  const found = sites.find((q) => q.id === id);
  if (!found) throw new Error('campus_banter: a line has lost ' + id);
  return found;
}
/** The year that stands on an arch or a stone. */
function yearIn(headline: string): string {
  const year = /\d{4}/.exec(headline);
  if (!year) throw new Error('campus_banter: a line has lost its year');
  return year[0];
}
const MOTTO = DESIGNS[1].words.slice(0, 3).join(', ');

// ---- lines

const h = (hour: number, minute = 0): number => hour * 60 + minute;
const PLAZA: readonly BanterZone[] = ['main_gate', 'central_plaza', 'main_hall'];
const CAMPUS: readonly BanterZone[] = [...PLAZA, 'minju', 'campus'];
const STREET: readonly BanterZone[] = ['chamsari', 'ogeori', 'godaeap', 'beophu'];
type When = Omit<BanterLine, 'id' | 'text' | 'near' | 'deed' | 'spot' | 'stage' | 'fame' | 'spotV4' | 'spotV5'>;
type Row = readonly [id: string, text: string, when?: When];
const STUDENT: When = { who: 'student' };
const DRY: When = { sky: 'dry' };
const CLEAR: When = { sky: 'clear' };
const RAIN: When = { sky: 'rain' };
const NIGHT: When = { light: 'night' };
/** After dark, when nobody holds an umbrella. */
const LIT: When = { sky: 'dry', light: 'night' };

/** Sites: only beside these of its kind. Null: beside all of them. */
const beside = (mark: CampusSpotV5, sites: readonly string[] | null, always: When, rows: readonly Row[]): BanterLine[] =>
  rows.map(([id, text, when]) => ({ id: mark + '.' + id, text, ...always, ...when, spotV5: sites ? { mark, sites } : { mark } }));

const arch = (id: PhotoFrameId, text: (site: PhotoFrameSite) => string, when?: When): BanterLine[] => {
  const site = owned(PHOTO_FRAME_SITES, id);
  return beside('photo_frames', [site.id], {}, [[id, text(site), when]]);
};
const painted = (design: DesignIndex, rows: readonly Row[]): BanterLine[] => beside('street_murals', idsOf(MURAL_SITES, (s) => s.design === design), {}, rows);
const wallsOf = (zone: MuralZone, rows: readonly Row[]): BanterLine[] => beside('street_murals', idsOf(MURAL_SITES, (s) => s.zone === zone), {}, rows);
/** Leaves by day, away from the food trucks. */
const leaves = (wanted: (site: CarpetSite) => boolean, rows: readonly Row[]): BanterLine[] => beside('autumn_carpet', idsOf(CARPET_SITES, (s) => wanted(s) && !besideTruck('autumn_carpet', s)), DRY, rows);
const leavesOf = (district: District, id: string, text: (label: string) => string): BanterLine[] => leaves((s) => s.district === district, [[id, text(DISTRICT_LABELS[district])]]);
const row = (id: FlagSiteId, text: string, when?: When): BanterLine[] => beside('ceremonial_flags', [owned(FLAG_SITES, id).id], {}, [[id, text, when]]);
/** About one stone, by the name that is cut into it. */
const stone = (id: MonolithId, rest: string): BanterLine[] => {
  const site = owned(MONOLITH_SITES, id);
  return beside('college_monoliths', [site.id], {}, [[id, site.name + rest]]);
};
const stand = (id: StandId, rows: readonly Row[]): BanterLine[] => beside('taxi_stands', [owned(STANDS, id).id], {}, rows);
/** About one sign, by the name that it shows. */
const sign = (id: string, rest: string): BanterLine[] => {
  const site = owned(ROOF_SIGNS, id);
  return beside('roof_signs', [site.id], NIGHT, [[id, site.name + rest]]);
};
const prop = (sites: typeof PROP_SITES, wanted: (site: (typeof PROP_SITES)[number]) => boolean, always: When, rows: readonly Row[]): BanterLine[] =>
  beside('plaza_props', idsOf(sites, wanted), always, rows);
const every = (): boolean => true;

const AT_SPOTS: readonly BanterLine[] = [
  ...beside('photo_frames', null, {}, [
    ['year', yearIn(ARCH_HEADLINE) + ' 아치 앞에서 한 장 찍자', DRY],
    ['colour', '크림슨 아치 색감 미쳤다'],
    ['graduation', '졸업 사진은 여기서 찍을래', { sky: 'dry', who: 'student' }],
    ['middle', '아치 가운데 딱 서 봐'],
    ['queue', '뒤에 줄 섰어, 얼른 찍자', { sky: 'dry', light: 'day' }],
    ['together', '다 같이 아치 밑으로 모여!'],
    ['count', '포토 아치가 ' + PHOTO_FRAME_SITES.length + '곳이나 된대'],
    ['profile', '프사 바꿀 때 됐다, 찍어 줘', DRY],
    ['rain', '비 오는 날 아치도 분위기 있네', RAIN],
    ['night', '밤엔 아치에 불 들어온다', NIGHT],
    ['night_face', '아치 조명이 얼굴에 잘 받네', LIT],
  ]),
  ...arch('central_plaza', (s) => s.title + ' 아치가 사진 명당이래'),
  ...arch('main_hall', (s) => '아치 사이로 ' + s.view.name + '이 쏙 들어와'),
  ...arch('minju_square', (s) => '아치 뒤로 ' + s.view.name + ' 보인다'),
  ...arch('hana_square', (s) => s.view.name + ' 배경 좋다'),

  ...beside('street_murals', null, {}, [
    ['detour', '벽화 보러 일부러 돌아왔어'],
    ['who', '이 벽화 누가 그렸을까?'],
    ['selfie', '벽화 앞에서 인증샷 남기자', DRY],
    ['wall', '밋밋하던 벽이 확 살았네'],
    ['count', '안암 벽화가 ' + MURAL_SITES.length + '점이나 된대'],
    ['rain', '비가 와도 벽화는 선명하네', RAIN],
    ['night', '밤길에 벽화 보니 반갑네', NIGHT],
  ]),
  ...painted(0, [
    ['tiger_roar', '벽화 호랑이가 포효한다!'],
    ['tiger_eyes', '벽 속 호랑이랑 눈 마주쳤어'],
    ['tiger_leap', '호랑이가 벽을 뚫고 나오겠다'],
  ]),
  ...painted(1, [
    ['motto', MOTTO + '! 고대답다'],
    ['motto_big', '벽에 교훈이 크게 적혀 있네'],
    ['motto_arches', '그림 속 돌아치가 진짜 같다'],
  ]),
  ...painted(2, [
    ['music_coffee', '벽화 보니 커피가 당긴다'],
    ['music_guitar', '벽화 속 통기타 치고 싶다'],
    ['music_notes', '커피잔 위로 음표가 떠다니네'],
  ]),
  ...painted(3, [
    ['wave_cheer', DESIGNS[3].words[0] + '! 벽화만 봐도 신나'],
    ['wave_crimson', '벽화에 크림슨 물결이 친다'],
    ['wave_hum', '벽화 보다가 응원가 흥얼거렸어'],
  ]),
  ...wallsOf('beophu', [['beophu', '법후에도 벽화가 생겼네']]),
  ...wallsOf('godae_front', [['godae_front', '고대앞 벽화 이제야 봤네']]),

  ...leaves(every, [
    ['crunch', '바스락 소리에 걸음이 느려져'],
    ['carpet', '낙엽이 융단처럼 깔렸네'],
    ['whirl', '바람 부니까 낙엽이 빙빙 돈다', CLEAR],
    ['dance', '낙엽이 발밑에서 춤을 춘다', CLEAR],
    ['bookmark', '예쁜 잎 골라 책갈피 하자'],
  ]),
  ...leaves((s) => s.tree.kind === 'ginkgo', [
    ['ginkgo_gold', '은행잎이 온통 금빛이다', { light: 'day' }],
    ['ginkgo_heart', '은행잎 모아서 하트 만들자'],
  ]),
  ...leaves((s) => s.tree.kind === 'maple', [
    ['maple_crimson', '단풍잎도 크림슨색이네', { light: 'day' }],
    ['maple_palm', '단풍잎이 손바닥만 하다'],
  ]),
  ...leavesOf('central_plaza', 'central_plaza', (label) => label + ' 걷자'),
  ...leavesOf('squirrel_trail', 'squirrel_trail', (label) => label + ' 단풍이 제일 곱다'),
  ...leavesOf('inchon_hill', 'inchon_hill', () => '인촌 언덕 단풍 보러 왔어'),
  ...leavesOf('aegi_woods', 'aegi_woods', (label) => label + '은 가을이 제맛'),
  ...leavesOf('chamsari', 'chamsari', (label) => label + '부터 가을이네'),
  ...beside('autumn_carpet', null, {}, [
    ['morning_first', '아침 낙엽은 내가 먼저 밟지', { sky: 'dry', hours: [h(6), h(11)] }],
    ['morning_broom', '저 낙엽은 누가 다 쓸지?', { sky: 'dry', hours: [h(6), h(11)] }],
    ['night', '밤에 걷는 낙엽길도 좋다', LIT],
    ['rain_shoe', '젖은 낙엽이 신발에 붙었어', RAIN],
    ['rain_silent', '비 맞아서 바스락 소리가 안 나', RAIN],
    ['rain_slow', '낙엽 젖었다, 살살 걸어', RAIN],
    ['rain_colour', '비에 젖으니 색이 더 진하다', RAIN],
  ]),

  ...beside('ceremonial_flags', null, {}, [
    ['taegeukgi', '태극기 펄럭이는 것 좀 봐', DRY],
    ['three', '깃대 ' + POLES.length + '개가 나란히 섰네'],
    ['tallest', '가운데 깃대가 제일 높네'],
    ['proud', '교기 보니까 어깨가 펴진다'],
    ['tiger', '교기에 호랑이가 그려져 있어'],
    ['meet', '게양대 밑에서 보자'],
    ['wind', '깃발 보니 바람이 꽤 분다', CLEAR],
    ['count', '교내 게양대가 ' + FLAG_SITES.length + '곳이래'],
    ['rain_droop', '비에 젖어 깃발이 축 처졌네', RAIN],
    ['rain_heavy', '비 오는 날 깃발은 무거워 보여', RAIN],
    ['night_lit', '밤에도 태극기에 조명 켜 주네', NIGHT],
    ['night_fine', '조명 받은 깃발이 근사하다', NIGHT],
  ]),
  ...row('main_gate', '정문 들어서면 깃발부터 보여'),
  ...row('main_hall', '본관 앞 태극기 늠름하다'),
  ...row('minju_square', '민광 깃발 아래로 모이자!'),
  ...row('business', '경영대 광장에 교기 걸렸네'),
  ...row('hana_square', '하스 광장 깃발 시원하네', DRY),

  ...beside('college_monoliths', null, {}, [
    ['granite', '화강암에 이름을 새겨 놨네'],
    ['way', '표지석 덕에 길 안 헤맸어'],
    ['year', '표지석에 ' + yearIn(STONE_HEADLINE) + '라고 적혀 있어'],
    ['own', '우리 과 건물도 표지석 있다', STUDENT],
    ['first_day', '표지석 옆에서 입학 인증샷!', { sky: 'dry', who: 'student' }],
    ['count', '교내 표지석이 ' + MONOLITH_COUNT + '개래'],
    ['rain', '표지석에 빗방울이 맺혔네', RAIN],
    ['night', '밤엔 표지석 글자가 빛난다', NIGHT],
  ]),
  ...stone('central_library', ' 표지석 번듯하다'),
  ...stone('political_science', ' 표지석 앞에서 봐'),
  ...stone('liberal_arts', ' 표지석 글씨 곱다'),
  ...stone('business_school', ' 이름이 돌에 새겨졌네'),
  ...stone('school_of_law', ' 표지석 묵직하네'),
  ...stone('sk_future_hall', ' 표지석 세련됐다'),
  ...stone('samsung_hall', ' 이름 참 길다'),
  ...stone('hana_science_hall', '이 여기였구나'),
  ...stone('engineering', ' 표지석 옆에서 쉬자'),
  ...stone('life_sciences', ' 표지석 찾았다'),
  ...stone('science_library', ' 표지석 반들반들해'),
  ...stone('tiger_dome', ' 표지석 듬직하네'),

  ...beside('taxi_stands', null, {}, [
    ['wait', '콜택시 여기서 기다리면 되지?'],
    ['or_walk', '콜택시 부를까, 그냥 걸을까'],
    ['found', '콜택시 승차장이 여기였네'],
    ['kind', '콜택시 기사님 친절하다더라'],
    ['luggage', '짐 많은데 택시 타고 가자'],
    ['share', '택시비는 반반이다?'],
    ['count', '콜택시 승차장이 ' + STANDS.length + '곳 있대'],
    ['late_class', '지각이다, 콜택시 잡자!', { who: 'student', hours: [h(8), h(11)] }],
    ['rain', '비 오니까 택시 타고 가자', RAIN],
    ['rain_hard', '비 오면 택시 잡기 힘든데', RAIN],
    ['last_train', '막차 끊겼어, 택시 타자', { light: 'night', hours: [h(0, 30), h(5)] }],
    ['night', '늦은 밤엔 택시가 마음 편해', { light: 'night', hours: [h(21), h(5)] }],
  ]),
  ...stand('main_gate', [['main_gate', '정문 앞 택시 승차장에서 봐']]),
  ...stand('anam_station', [['anam_station', '안암역에서 콜택시로 갈아타자']]),
  ...stand('korea_univ_station', [['korea_univ_station', '고려대역에서 택시로 갈까?']]),
  ...stand('anam_hospital', [['anam_hospital', '퇴원하는 날엔 택시 타야지']]),

  ...beside('roof_signs', null, NIGHT, [
    ['alley', '옥상 네온이 길까지 비춘다'],
    ['anam', '네온 간판 보니 안암 밤답다'],
    ['guide', '저 옥상 간판만 보고 찾아왔어'],
    ['selfie', '네온 배경으로 셀카 한 장', LIT],
    ['rain', '젖은 길에 네온이 번진다', RAIN],
  ]),
  ...sign('pc', ' 간판 눈부시다'),
  ...sign('tteok', ' 네온에 홀렸다'),
  ...sign('study', ' 불 밝네'),
  ...sign('karaoke', ' 불 켜졌다'),
  ...sign('climbing', ' 간판 엄청 크네'),
  ...sign('photo', ' 간판 레트로하다'),

  ...beside('smart_crosswalks', null, NIGHT, [
    ['green', '바닥에 초록불 뜨면 건너자'],
    ['red', '바닥이 빨가면 멈춰야 돼'],
    ['safe', '바닥신호등 덕에 밤길 안심'],
    ['phone', '폰 보다가 바닥신호등 봤어'],
    ['led', '횡단보도 바닥에 LED가 있네'],
    ['count', '바닥신호등이 ' + CROSSWALK_SITES.length + '군데나 있대'],
    ['rain', '빗길에도 바닥신호등은 보여', RAIN],
  ]),
  ...beside('smart_crosswalks', [owned(CROSSWALK_SITES, 'main_gate').id], NIGHT, [['main_gate', '정문 앞 횡단보도 번쩍인다']]),
  ...beside('smart_crosswalks', idsOf(CROSSWALK_SITES, (s) => s.label.startsWith('안암오거리')), NIGHT, [['ogeori', '오거리 바닥신호등 환하다']]),

  ...prop(BOLLARD_SITES, every, {}, [
    ['bollard_cute', '호랑이 볼라드 너무 귀엽다'],
    ['bollard_guard', '돌호랑이가 길을 지키네'],
    ['bollard_pat', '볼라드 호랑이 쓰다듬고 가자', DRY],
  ]),
  ...prop(BOLLARD_SITES, (s) => s.zone === 'main_hall', {}, [['bollard_hall', '본관 앞길도 호랑이가 지켜']]),
  ...prop(UMBRELLA_SITES, every, {}, [
    ['umbrella_put', '우산은 거치대에 꽂고 가자', RAIN],
    ['umbrella_gone', '거치대에 둔 우산이 없어졌어', { sky: 'rain', needs: 'no_umbrella' }],
    ['umbrella_left', '거치대에 우산 두고 갈 뻔했네', DRY],
  ]),
  ...prop(TABLE_SITES, (s) => !besideTruck('plaza_props', s), DRY, [
    ['table_gimbap', '피크닉 테이블에서 김밥 먹자', { hours: [h(11), h(15)] }],
    ['table_work', '나무 테이블에서 조모임 하자', { light: 'day', who: 'student' }],
    ['table_rest', '테이블 비었다, 좀 앉자'],
  ]),
  ...prop(TABLE_SITES, every, DRY, [['table_morning', '아침부터 야외 테이블 맡았어', { hours: [h(7), h(11)] }]]),
  ...prop(RACK_SITES, every, {}, [
    ['rack_park', '킥보드는 거치대에 세워 둬'],
    ['rack_neat', '킥보드가 줄 맞춰 서 있네'],
    ['rack_helmet', '킥보드 탈 땐 헬멧 써야지', DRY],
  ]),
];

const known = (fame: FameId, rows: readonly Row[]): BanterLine[] => rows.map(([id, text, when]) => ({ id: 'fame.' + id, text, ...when, fame }));

/** Nobody says what was lost or where. Whoever still looks for the rest must find it alone. */
const ABOUT_PLAYER: readonly BanterLine[] = [
  ...known('lost_first', [
    ['lost_owner', '분실물 주인 찾아 준 분이래'],
    ['lost_returned', '잃어버린 물건 돌려줬다며?'],
    ['lost_warm', '저런 분 덕에 마음이 훈훈해'],
    ['lost_thanks', '물건 주인이 엄청 고마워했대'],
    ['lost_me_too', '나도 뭐 주우면 돌려줘야지'],
  ]),
  ...known('lost_all', [
    ['lost_title', LOST_FOUND_TITLE + '다!'],
    ['lost_title_who', '저분이 ' + LOST_FOUND_TITLE + '래'],
    ['lost_all', '분실물 ' + ITEM_TOTAL + '종 다 찾아 줬대'],
    ['lost_ask', '뭐 잃어버리면 저분께 가자'],
    ['lost_wings', '등에 날개 있는 거 아니야?'],
    ['lost_relief', '저분 있으면 분실물 걱정 끝'],
  ]),
  ...known('taxi_first', [
    ['taxi_first', '콜택시 첫 운행 해낸 분이래'],
    ['taxi_drives', '저분 안암에서 콜택시 몬다며?'],
    ['taxi_hello', '콜택시 기사님 안녕하세요!'],
    ['taxi_ride', '저분 콜택시 한번 타 볼까?'],
  ]),
  ...known('taxi_streak', [
    ['taxi_streak', '콜택시 ' + TAXI_STREAK_FROM + '연속 성공한 분이야'],
    ['taxi_on_time', '콜택시 손님마다 제때 내려 줬대'],
    ['taxi_row', '손님을 연달아 모신 기사님?'],
    ['taxi_flow', '콜택시 운행이 물 흐르듯 한대'],
  ]),
  ...known('taxi_master', [
    ['taxi_title', BEST_DRIVER + ' 떴다!'],
    ['taxi_title_who', '저분이 ' + BEST_DRIVER + '래'],
    ['taxi_rides', '콜택시 ' + TITLE_RIDES + '번 완주한 분이래'],
    ['taxi_trust', '급할 땐 저분 콜택시가 최고'],
    ['taxi_nap', '저분 차에선 잠이 솔솔 온대'],
    ['taxi_wish', '내 콜택시도 저분이 왔으면'],
  ]),
  ...known('codex_half', [
    ['codex_half', '도감 ' + CODEX_COUNT + '종 중 절반은 채웠대'],
    ['codex_half_done', '도감을 벌써 반이나 채웠어?'],
    ['codex_half_fun', '도감 채우는 재미에 빠졌나 봐'],
  ]),
  ...known('codex_full', [
    ['codex_full', '도감 ' + CODEX_COUNT + '종을 싹 다 채웠대'],
    ['codex_ranks', '칭호 ' + CODEX_RANKS.length + '개를 다 거친 분이야'],
    ['codex_no_gap', '도감에 빈칸이 하나도 없대'],
    ['codex_finished', '도감 완성한 사람 처음 본다'],
  ]),
];

/** Each belongs to an hour, to the dark or to the rain, so a dry afternoon keeps the talk of the sets before. */
const EVERY_DAY: readonly BanterLine[] = [
  { id: 'v5.morning_maple', text: '아침 햇살에 단풍이 곱다', at: CAMPUS, sky: 'clear', hours: [h(7), h(10)] },
  { id: 'v5.morning_breath', text: '입김 나는 거 보니 늦가을', sky: 'dry', hours: [h(5), h(8)] },
  { id: 'v5.dusk_short', text: '해가 부쩍 짧아졌네', sky: 'dry', hours: [h(17), h(19)] },
  { id: 'v5.night_campus', text: '캠퍼스 야경 보러 나왔지', at: CAMPUS, sky: 'dry', light: 'night' },
  { id: 'v5.night_round', text: '야경 보면서 한 바퀴 돌자', at: CAMPUS, sky: 'dry', light: 'night' },
  { id: 'v5.night_rustle', text: '밤바람에 낙엽 구르는 소리', at: CAMPUS, sky: 'dry', light: 'night' },
  { id: 'v5.night_mood', text: '가을밤이라 괜히 감성 돋네', at: STREET, sky: 'dry', light: 'night' },
  { id: 'v5.night_ogeori', text: '오거리 야경 은근 볼만하다', at: ['ogeori'], sky: 'dry', light: 'night' },
  { id: 'v5.rain_autumn', text: '가을비 그치면 더 추워진대', sky: 'rain' },
  { id: 'v5.rain_maple', text: '이 비에 단풍 다 지겠다', at: CAMPUS, sky: 'rain' },
  { id: 'v5.rain_lights', text: '물웅덩이에 불빛이 비친다', sky: 'rain', light: 'night' },
];

export const LINES_V5: readonly BanterLine[] = [...AT_SPOTS, ...ABOUT_PLAYER, ...EVERY_DAY];
/** All five sets, as the game uses them. */
export const LINES_ALL_V5: readonly BanterLine[] = [...LINES_ALL_V4, ...LINES_V5];
