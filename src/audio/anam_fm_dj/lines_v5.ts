/**
 * Version 5: photo arches, murals, rooftop signs, lit crossings, autumn leaves, ceremonial flags, name stones, small things on the squares,
 * talk about autumn and the night, and answers to lost things, the call taxi and the codex. Names and numbers come from the modules that own them.
 */

import { TITLE as TAXI_TITLE, TITLE_RIDES } from '../../gameplay/anam_taxi_dispatch/catalog.ts';
import { CODEX_COUNT, CODEX_RANKS, milestoneById } from '../../gameplay/campus_codex/catalog.ts';
import { ITEM_TOTAL, LOST_FOUND_TITLE } from '../../gameplay/campus_lost_and_found/catalog.ts';
import { ROOF_SIGNS, ZONE_LABELS, type Zone as NeonZone } from '../../places/anam_rooftop_signs/sites.ts';
import { CROSSWALK_SITES } from '../../places/anam_smart_crosswalks/sites.ts';
import { DESIGNS } from '../../places/anam_street_murals/atlas.ts';
import { MURAL_SITES, type MuralZone } from '../../places/anam_street_murals/sites.ts';
import { CARPET_SITES, DISTRICT_LABELS } from '../../places/campus_autumn_carpet/sites.ts';
import { FRAME_COUNT, PHOTO_FRAME_SITES, type PhotoFrameId } from '../../places/campus_photo_frames/sites.ts';
import { FLAG_SITES, POLE_COUNT, SITE_COUNT as FLAG_ROWS } from '../../places/ku_ceremonial_flags/sites.ts';
import { MONOLITH_COUNT, MONOLITH_SITES, type MonolithId } from '../../places/ku_college_monoliths/sites.ts';
import { BOLLARD_SITES, RACK_SITES, TABLE_SITES } from '../../places/ku_plaza_props_b4/sites.ts';
import { BEST_STREAK, CODEX_LEGEND } from './feats.ts';
import type { DjLine } from './lines.ts';
import { linesOf, numeral } from './table.ts';

/** The entry with this id. A renamed id must not leave a wrong name behind, so it is an error. */
function named<T extends { readonly id: string }>(list: readonly T[], id: T['id']): T {
  const found = list.find((q) => q.id === id);
  if (!found) throw new Error('anam_fm_dj: nothing is called ' + id);
  return found;
}
/** Some labels go on after a word, a comma or in brackets. */
const short = (label: string): string => label.split(/,| \(/)[0]!, first = (label: string): string => label.split(' ')[0]!;
const ARCH = milestoneById('photo_frame_visit')!.title, ARCHES = numeral(FRAME_COUNT);
const arch = (id: PhotoFrameId) => named(PHOTO_FRAME_SITES, id);
const walls = (zone: MuralZone) => MURAL_SITES.filter((q) => q.zone === zone);
const murals = (zone: MuralZone): string => first(walls(zone)[0]!.label) + ' 벽화 ' + numeral(walls(zone).length) + ' 곳';
const MOTTO = DESIGNS[1].words.slice(0, 3).join(', '), CHEER = DESIGNS[3].words[0]!;
const neon = (id: string): string => "'" + named(ROOF_SIGNS, id).name + "'", quarter = (zone: NeonZone): string => short(ZONE_LABELS[zone]);
const crossing = (id: string): string => named(CROSSWALK_SITES, id).label;
const FLAGS = numeral(POLE_COUNT), SQUARE = short(named(FLAG_SITES, 'business').label);
const stone = (id: MonolithId): string => named(MONOLITH_SITES, id).name;
const RETURNED = numeral(ITEM_TOTAL), RIDES = numeral(TITLE_RIDES), COMBO = numeral(BEST_STREAK), LEGEND = "'" + CODEX_LEGEND.title + "'";

export const LINES_V5: readonly DjLine[] = linesOf([
  // ---- 1905 크림슨 포토 아치
  ['arch_four', `${ARCH}는 캠퍼스에 ${ARCHES} 곳입니다. 어디서 찍을까요?`, 'flash', 1, 'afternoon'],
  ['arch_view', `${arch('central_plaza').title} 포토 아치입니다. 뒤로 보이는 ${arch('central_plaza').view.name}까지 담아 보세요.`, 1, 'arch_plaza'],
  ['arch_tower', `${arch('minju_square').title} 아치 너머로 ${arch('minju_square').view.name}이 보입니다. 잠시 묵념도 좋겠네요.`, 1, 'arch_minju'],
  ['arch_glass', `포토 아치 뒤로 ${arch('hana_square').view.name}이 담깁니다. 실험복도 잘 어울려요.`, 1, 'arch_hana'],
  ['arch_lamp', `${arch('main_hall').title} 앞 포토 아치에 불이 들어왔습니다. 한 장 남기고 천천히 가세요.`, 2, 'arch_hall', 'late'],
  ['arch_alone', '포토 아치 앞에 혼자 서도 괜찮습니다. 옆자리는 이 곡이 채울게요.', 2, 'arch_minju'],
  ['cheer_arch', '크림슨 포토 아치 앞으로 모이세요! 하나, 둘, 셋에 호랑이 포즈!', 3, 'arch_plaza'],
  ['cheer_group', `${arch('main_hall').view.name}을 배경으로 단체 사진 갑시다! 뒷줄도 어깨동무!`, 3, 'arch_hall'],

  // ---- 안암 거리 벽화
  ['mural_ten', `안암 거리 벽화는 ${numeral(MURAL_SITES.length)} 곳입니다. 걷다가 벽도 한번 봐 주세요.`, 'flash', 1, 'lunch'],
  ['mural_roar', '벽화 속 호랑이가 입을 크게 벌렸습니다. 월요일 1교시 표정이네요.', 1, 'mural_tiger'],
  ['mural_words', `벽화에 ${MOTTO}가 적혀 있습니다. 오늘 필요한 건 무엇인가요?`, 1, 'mural_motto'],
  ['mural_street', `${murals('chamsari')}, 어디까지 보셨나요? 호랑이부터 찾아보세요.`, 1, 'chamsari', 'afternoon'],
  ['mural_cafe', '커피와 음악이 그려진 벽화 앞이네요. 이 곡도 그림에 어울렸으면 합니다.', 2, 'mural_music'],
  ['mural_law', `${murals('beophu')}은 그림이 모두 다릅니다. 천천히 돌아보세요.`, 2, 'beophu', 'dry'],
  ['mural_read', '벽에 적힌 세 낱말을 천천히 읽어 보세요. 다음 곡도 서두르지 않습니다.', 2, 'mural_motto'],
  ['cheer_wave', `${CHEER} 벽화 앞입니다! 크림슨 물결에 함성을 얹읍시다!`, 3, 'mural_wave'],
  ['cheer_roar', '벽화 호랑이가 포효합니다! 우리도 지지 말고 함성 갑시다!', 3, 'mural_tiger'],

  // ---- 야간 옥상 네온 간판
  ['neon_all', `안암 옥상 간판 ${numeral(ROOF_SIGNS.length)} 개에 불이 켜졌습니다. 고개를 들어 보세요.`, 'flash', 1, 'late'],
  ['neon_study', `옥상에 ${neon('study')} 불이 켜졌습니다. 오늘은 몇 시까지인가요?`, 1, 'neon_goryeodae', 'late'],
  ['neon_supper', `${neon('tteok')} 옥상 간판이 켜졌습니다. 저녁 메뉴 고민은 여기까지죠.`, 1, 'neon_chamsari', 'evening'],
  ['neon_game', `${quarter('ogeori')} 옥상 ${neon('pc')} 간판입니다. 딱 한 판, 믿어도 될까요?`, 1, 'neon_ogeori', 'late'],
  ['neon_photo', `${quarter('anam_ro')} 옥상 ${neon('photo')} 불빛 아래입니다. 졸업사진은 예약하셨나요?`, 1, 'neon_anam', 'late'],
  ['neon_books', `${neon('books')} 간판이 켜졌습니다. 책장 넘기는 속도로 한 곡 갑니다.`, 2, 'neon_goryeodae', 'late'],
  ['neon_comics', `${neon('comics')} 불빛 아래, 다음 권이 궁금한 밤에 어울리는 곡입니다.`, 2, 'neon_chamsari', 'late'],
  ['neon_wet', '비 내리는 밤, 옥상 네온이 번져 보입니다. 창가에 앉은 분께 드려요.', 2, 'night', 'rain'],
  ['cheer_gym', `${neon('gym')} 간판이 환합니다! 마지막 한 세트, 같이 셉시다!`, 3, 'neon_ogeori', 'late'],
  ['cheer_song', `${neon('karaoke')} 간판에 불이 들어왔습니다! 첫 곡은 응원가죠!`, 3, 'neon_chamsari', 'late'],

  // ---- LED 바닥신호등
  ['led_all', `LED 바닥신호등은 횡단보도 ${numeral(CROSSWALK_SITES.length)} 곳에 있습니다. 초록불에 건너세요.`, 'flash', 1, 'late'],
  ['led_phone', '바닥신호등 앞입니다. 휴대폰을 보던 분도 빨간불은 놓치지 마세요.', 1, 'led_crossing', 'late'],
  ['led_first', `${crossing('main_gate')} 횡단보도에도 바닥신호등이 있습니다. 뛰지 말고 건너세요.`, 1, 'led_gate'],
  ['led_three', `${first(crossing('anam_ogeori_north'))} 바닥신호등은 ${numeral(CROSSWALK_SITES.filter((q) => q.id.startsWith('anam_ogeori')).length)} 곳입니다. 깜빡이면 다음 신호에 건너세요.`, 'flash', 1, 'led_ogeori'],
  ['led_wet', '젖은 횡단보도에 바닥신호등 빛이 번집니다. 차량은 미리 멈춰 주세요.', 'flash', 1, 'led_crossing', 'rain'],
  ['led_wait', `${first(crossing('ku_station_north'))} 앞 바닥신호등이 초록으로 바뀔 때까지, 한 소절만 기다려요.`, 2, 'led_ku', 'late'],
  ['led_slow', `${first(crossing('anam_hospital_gate'))} 앞 횡단보도입니다. 천천히 건너도 이 곡은 기다립니다.`, 2, 'led_hospital'],
  ['cheer_led', '바닥신호등이 초록이면 출발입니다! 손 들고 박자 맞춰 건넙시다!', 3, 'led_crossing', 'late'],

  // ---- 은행·단풍 낙엽 카펫
  ['leaf_all', `은행잎과 단풍잎이 쌓인 자리는 ${numeral(CARPET_SITES.length)} 곳입니다. 등굣길에 밟아 보세요.`, 'flash', 1, 'morning', 'dry'],
  ['leaf_wind', '맑은 바람에 은행잎이 흩날립니다. 한 장은 책갈피로 챙기세요.', 1, 'leaf_gold', 'clear'],
  ['leaf_catch', '바람이 불 때마다 단풍잎이 맴돕니다. 떨어지는 잎을 잡으면 소원 하나요.', 1, 'leaf_crimson', 'clear'],
  ['leaf_slip', '젖은 은행잎은 꽤 미끄럽습니다. 오늘만큼은 보폭을 줄여 주세요.', 'flash', 1, 'leaf_gold', 'rain'],
  ['leaf_lane', `${DISTRICT_LABELS.central_plaza}입니다. 노란 잎이 날리는 쪽으로 걸어 보세요.`, 1, 'leaf_plaza', 'clear'],
  ['leaf_dark', '비에 젖은 단풍잎이 바닥에 붙었습니다. 색은 더 짙어졌네요.', 2, 'leaf_crimson', 'rain'],
  ['leaf_hush', '빗방울에 은행잎이 조용해졌습니다. 발소리도 같이 낮아지네요.', 2, 'leaf_gold', 'rain'],
  ['leaf_squirrel', `${DISTRICT_LABELS.squirrel_trail} 끝에 단풍이 쌓였습니다. 다람쥐도 바쁜 계절이네요.`, 2, 'leaf_trail', 'dry'],
  ['leaf_forest', `${DISTRICT_LABELS.aegi_woods}에 낙엽이 구릅니다. 이어폰 한쪽은 빼고 들어 보세요.`, 2, 'leaf_woods', 'clear'],
  ['cheer_maple', '단풍도 크림슨으로 물들었습니다! 오늘은 이 길이 응원석입니다!', 3, 'leaf_crimson', 'dry'],
  ['cheer_gold_leaf', '은행잎이 꽃가루처럼 날립니다! 입장 행진 시작합시다!', 3, 'leaf_gold', 'clear'],
  ['cheer_wet_leaf', '낙엽은 젖어도 응원은 젖지 않습니다! 발밑만 조심합시다!', 3, 'leaf_crimson', 'rain'],

  // ---- 의전 국기·교기 게양대
  ['pole_all', `의전 게양대 ${numeral(FLAG_ROWS)} 곳에 깃발 ${FLAGS} 기가 걸렸습니다. 등굣길에 찾아보세요.`, 'flash', 1, 'morning'],
  ['pole_three', '가운데가 태극기, 그 왼쪽이 크림슨 교기입니다. 잠깐 올려다보세요.', 1, 'flag_row'],
  ['pole_square', `${SQUARE} 게양대 앞입니다. 발표 전이라면 어깨부터 한번 펴세요.`, 1, 'flag_business'],
  ['pole_vane', '깃발이 바람을 타고 펄럭입니다. 오늘은 게양대가 풍향계네요.', 1, 'flag_row', 'clear'],
  ['pole_lamp', '게양대 아래에 등이 켜졌습니다. 깃발의 박자로 느린 곡을 드려요.', 2, 'flag_row', 'late'],
  ['pole_wet', '비에 젖은 깃발이 무거워 보입니다. 이 곡은 조금 가볍게 골랐어요.', 2, 'flag_row', 'rain'],
  ['cheer_pole', '크림슨 교기가 보입니까! 게양대 앞에서 응원 구호 한 번 갑시다!', 3, 'flag_row'],
  ['cheer_poles', `깃발 ${FLAGS} 기가 모두 우리 편입니다! 교호는 배에 힘을 주고 크게!`, 3, 'afternoon'],

  // ---- 단과대 화강암 표지석
  ['stone_all', `단과대와 건물 앞 화강암 표지석은 ${numeral(MONOLITH_COUNT)} 기입니다. 찾아보셨나요?`, 'flash', 1, 'lunch'],
  ['stone_study', `${stone('central_library')} 표지석 앞입니다. 이름을 봤으니 이제 들어가 볼까요?`, 1, 'stone_library'],
  ['stone_verdict', `${stone('school_of_law')} 표지석입니다. 답안지 글씨도 이만큼 또렷하면 좋겠네요.`, 1, 'stone_law'],
  ['stone_letters', '표지석에는 이름이 또렷합니다. 과제 첫 장에도 이름부터 적어 주세요.', 1, 'name_stone'],
  ['stone_rest', `${stone('sk_future_hall')} 표지석 옆에서 쉬어 가세요. 미래도 조금은 기다려 줍니다.`, 2, 'stone_future'],
  ['stone_notes', `${stone('science_library')} 표지석 앞입니다. 실험 노트는 잠깐 덮고 가도 됩니다.`, 2, 'stone_science'],
  ['stone_lamp', '표지석에 낮은 불빛이 들어왔습니다. 돌도 밤에는 부드러워 보이네요.', 2, 'name_stone', 'late'],
  ['cheer_dome', `${stone('tiger_dome')} 표지석 통과! 여기서부터 목소리를 아끼지 맙시다!`, 3, 'stone_dome'],
  ['cheer_stone', '표지석 앞에서 학과 이름 크게 한 번! 돌도 놀랄 만큼 갑시다!', 3, 'name_stone'],

  // ---- 호랑이 볼라드, 우산 거치대, 테이블, 킥보드 거치대
  ['bollard_all', `호랑이 석재 볼라드 ${numeral(BOLLARD_SITES.length)} 개가 길목을 지킵니다. 인사 한번 해 주세요.`, 'flash', 1, 'lunch'],
  ['bollard_eyes', '돌 호랑이와 눈이 마주쳐도 괜찮습니다. 사람은 지나가도 된답니다.', 1, 'tiger_bollard'],
  ['umbrella_shake', '바로 옆에 우산 거치대가 있습니다. 물기는 털고 꽂아 주세요.', 1, 'umbrella_stand', 'rain'],
  ['umbrella_lost', '맑은 날 우산 거치대를 보면, 두고 온 우산이 생각나지 않으세요?', 1, 'umbrella_stand', 'clear'],
  ['umbrella_song', '우산은 거치대에 맡기고, 비가 잦아들 때까지 한 곡 듣고 가세요.', 2, 'umbrella_stand', 'rain'],
  ['table_all', `야외 나무 테이블은 ${numeral(TABLE_SITES.length)} 곳입니다. 오늘 점심은 밖에서 어떠세요?`, 'flash', 1, 'lunch', 'dry'],
  ['table_lunch', '나무 테이블에 빈자리가 있다면, 책 대신 도시락을 펴 보세요.', 2, 'picnic_table', 'dry'],
  ['rack_all', `킥보드 거치대는 ${numeral(RACK_SITES.length)} 곳입니다. 다 탄 킥보드는 제자리에 부탁드려요.`, 'flash', 1, 'evening'],
  ['rack_here', '킥보드 거치대 앞입니다. 보도 한가운데는 비우고 여기에 세워 주세요.', 1, 'scooter_rack'],
  ['cheer_bollard', '돌 호랑이도 응원단입니다! 볼라드 옆에서 어흥 한 번!', 3, 'tiger_bollard'],
  ['cheer_table', '테이블에 둘러앉은 팀, 간식 뜯기 전에 구호부터 맞춥시다!', 3, 'picnic_table', 'dry'],
  ['cheer_rack', '킥보드는 세우고 응원은 출발합니다! 두 손이 비었으니 박수 세 번!', 3, 'scooter_rack'],

  // ---- 가을, 밤, 안암 생활
  ['fall_books', '독서의 계절이라지요. 전공책도 책으로 쳐 드리겠습니다.', 2, 'afternoon', 'dry'],
  ['fall_coat', '아침저녁으로 쌀쌀합니다. 가방에 겉옷 하나 넣어 두세요.', 1, 'morning'],
  ['fall_exam', '중간고사가 다가옵니다. 달력을 덮어도 날짜는 그대로더라고요.', 1, 'evening'],
  ['fall_smell', '은행 열매 냄새가 나는 계절입니다. 운동화 바닥을 확인하세요.', 1, 'morning', 'dry'],
  ['fall_sky', '하늘이 높은 날입니다. 점심은 창가 자리에 앉아 볼까요?', 1, 'lunch', 'clear'],
  ['fall_dusk', '가을 저녁은 금방 어두워집니다. 자전거는 전조등을 켜 주세요.', 'flash', 1, 'evening', 'dry'],
  ['life_rent', '이번 달 월세와 관리비는 보내셨나요? 자취생 안부 인사입니다.', 2, 'lunch'],
  ['life_laundry', '빨래방 건조기가 멈췄을 시간입니다. 양말 한 짝도 챙기세요.', 1, 'night'],
  ['life_group', '조별 과제 단톡방이 조용하다면, 먼저 인사 한 줄 남겨 보세요.', 1, 'evening'],
  ['fall_tea', '따뜻한 차가 식는 동안, 바빴던 하루도 천천히 식혀 보세요.', 2, 'evening'],
  ['fall_crickets', '창문을 조금 열면 풀벌레 소리가 들리는 밤입니다. 쉬어 가요.', 2, 'night', 'dry'],
  ['night_windows', '자취방 창문의 불이 하나둘 꺼집니다. 당신도 곧 쉬시길 바라요.', 2, 'night'],
  ['night_notes', '필기를 옮겨 적는 밤, 글씨가 흐트러지면 그때가 쉴 때입니다.', 2, 'night'],
  ['fall_rain', '가을비가 내립니다. 젖은 낙엽 냄새와 함께 낮은 음으로 시작할게요.', 2, 'rain'],
  ['life_nap', '공강에 책상에 엎드린 분, 이 곡이 끝나면 살짝 깨워 드리겠습니다.', 2, 'afternoon'],
  ['life_bread', '빵 굽는 냄새가 나는 아침입니다. 한 입이라도 먹고 들어가세요.', 2, 'morning'],
  ['cheer_season', '가을은 응원의 계절입니다! 목도리 두르고 목부터 풀어 둡시다!', 3, 'afternoon', 'dry'],
  ['cheer_dinner', '저녁 먹으러 가는 발걸음에 북소리를 붙입니다! 곱빼기 갑시다!', 3, 'evening'],
  ['cheer_last_bus', '늦게 귀가하는 여러분도 응원단입니다! 마음속으로 크게 외칩시다!', 3, 'night'],
  ['cheer_exam', '시험 기간에도 응원은 계속됩니다! 한 문제 더, 한 줄 더!', 3, 'late'],
  ['cheer_breakfast', '아침밥 먹은 사람 손! 그 힘으로 강의실까지 행진합시다!', 3, 'morning'],
  ['cheer_tray', '점심 줄에 선 여러분, 배에서 나는 소리도 북소리로 치겠습니다!', 3, 'lunch'],
]);

/** Answers to the deeds of featsV5Of(). They thank for lost things and never say where one lies. */
export const REACTIONS_V5: readonly DjLine[] = linesOf([
  ['did_return', '분실물 하나가 주인에게 돌아갔습니다. 찾아 주신 분, 고맙습니다.', 'back'],
  ['did_return_soft', '잃어버린 물건을 돌려준 분께, 마음이 놓이는 곡을 드립니다.', 'back', 2],
  ['did_return_cheer', '분실물이 주인 품으로 돌아갔습니다! 박수 크게 한 번 갑시다!', 'back', 3],
  ['did_return_all', `분실물 ${RETURNED} 개를 모두 돌려준 '${LOST_FOUND_TITLE}'께 감사를 전합니다.`, 'back_all'],
  ['did_angel_cheer', `'${LOST_FOUND_TITLE}'가 나왔습니다! 돌아온 물건 ${RETURNED} 개만큼 박수!`, 'back_all', 3],
  ['did_taxi', '안암 콜택시 첫 운행을 마친 분의 사연입니다. 손님이 웃으며 내렸답니다.', 'taxi'],
  ['did_taxi_soft', '첫 손님을 내려 드린 기사님, 빈 좌석에 이 곡을 태워 보냅니다.', 'taxi', 2],
  ['did_taxi_cheer', '콜택시 첫 운행 성공입니다! 문 닫는 소리에 맞춰 박수 한 번!', 'taxi', 3],
  ['did_combo', `콜택시 ${COMBO} 번 연속 성공입니다. 손님들 사이에 소문이 났겠네요.`, 'taxi_combo'],
  ['did_combo_cheer', `콜택시 ${COMBO} 번 연속 도착! 다음 손님도 부드럽게 모십시다!`, 'taxi_combo', 3],
  ['did_driver', `콜택시 ${RIDES} 번을 채운 '${TAXI_TITLE}'께 이 곡을 바칩니다.`, 'taxi_master'],
  ['did_driver_cheer', `'${TAXI_TITLE}' 등장! 경적 대신 북소리로 축하합니다!`, 'taxi_master', 3],
  ['did_legend', `도감 칭호 ${numeral(CODEX_RANKS.length)} 개의 끝, ${LEGEND}께 띄웁니다.`, 'codex_legend'],
  ['did_legend_cheer', `${LEGEND}이 나왔습니다! 모두 기립 박수!`, 'codex_legend', 3],
  ['did_codex_all', `고대 생활 도감 ${CODEX_COUNT}종을 모두 채운 분, 축하합니다. 빈칸이 없네요.`, 'codex_all'],
  ['did_codex_cheer', `도감 ${CODEX_COUNT}종이 다 찼습니다! 마지막 칸까지 응원한 보람이 있네요!`, 'codex_all', 3],
]);
