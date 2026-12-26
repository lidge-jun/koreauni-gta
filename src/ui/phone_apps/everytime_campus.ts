/**
 * What 고대생 write about the campus. Most posts answer to something the player has just done and are found by comparing SaveV1.progress with
 * the last look. The rest is everyday talk that follows the hour, the weather and the place. EverytimeFeed (everytime.ts) publishes all of it.
 */

import { skyOf } from '../../audio/anam_fm_dj/context.ts';
import type { Services } from '../../contracts/loop.ts';
import { BEST_STREAK_KEY, comboBonus, countOf, DONE_KEY, DROP_SPOTS, PICKUP_HUBS } from '../../gameplay/anam_delivery_express/catalog.ts';
import { COMPLETE_TITLE as DRIFT_TITLE, DRIFT_ZONES, MAX_SCORE, recordKey as driftKey, recordOf as driftOf, starsOf as driftStars, TOTAL_STARS as DRIFT_STARS, ZONE_COUNT } from '../../gameplay/anam_drift_zones/catalog.ts';
import { COMPLETE_TITLE as DRIVER_TITLE, MAX_KMH, recordKey, SPEED_TRAPS, starsFor, MAX_STARS, TOTAL_STARS, TRAP_COUNT } from '../../gameplay/anam_speed_traps/catalog.ts';
import { BEST_STREAK_KEY as TAXI_STREAK_KEY, comboBonus as taxiBonus, countOf as taxiCount, DONE_KEY as TAXI_KEY, STANDS, TAXI_STOPS, TITLE as TAXI_TITLE, TITLE_RIDES } from '../../gameplay/anam_taxi_dispatch/catalog.ts';
import { CODEX_COUNT, CODEX_MILESTONES, CODEX_RANK_KEY, CODEX_RANKS, codexKey, NIGHT_LEVEL } from '../../gameplay/campus_codex/catalog.ts';
import { COMPLETE_TITLE as TIGER_TITLE, FOUND_KEY, maskOf as foundMask, TIGER_SITES } from '../../gameplay/campus_hidden_tigers/catalog.ts';
import { BARISTA_KEY, BARISTA_REASON, DRINKS, JOB_SPOTS, PRESS_KEY, PRESS_REASON, PRESS_SITES, STUDY_KEY, STUDY_REASON } from '../../gameplay/campus_jobs/catalog.ts';
import { FOUND_KEY as LOST_KEY, ITEM_TOTAL, LOST_FOUND_TITLE, LOST_ITEMS, maskOf as lostMask } from '../../gameplay/campus_lost_and_found/catalog.ts';
import { CATEGORY_LABELS, MILESTONES, QUESTION_COUNT, QUESTIONS, QUIZ_SPOTS, readMask as solvedMask, ROUND_SIZE, SOLVED_KEY } from '../../gameplay/campus_quiz/catalog.ts';
import { RIDES_KEY, ridesOf, STOPS } from '../../gameplay/campus_shuttle_travel/catalog.ts';
import { ALL3_KEY, ALL3_TITLE, betterOf, SPORT_SPOTS, SPORTS_REASON, STAIRS } from '../../gameplay/campus_sports/catalog.ts';
import type { SportKind } from '../../gameplay/campus_sports/catalog.ts';
import { EVENT_COUNT, ZONES } from '../../gameplay/dynamic_events/catalog.ts';
import { ACE_TITLE, CHECKPOINT_RADIUS_M, clockText, COMPLETE_KEY as ACE_KEY, COURSES, recordKey as runKey, recordOf, starsOf } from '../../gameplay/campus_running_club/catalog.ts';
import { ANAM_12_LANDMARKS, PHOTO_COMPLETE_TITLE, photoStampKey } from '../../gameplay/photo_challenge/catalog.ts';
import { LINE_SIGNS, SHELTER_COUNT, SHELTER_SITES } from '../../places/anam_bus_shelters/sites.ts';
import { DISTRICT_LABELS, PATIO_SITES } from '../../places/anam_cafe_patios/sites.ts';
import type { PatioDistrict } from '../../places/anam_cafe_patios/sites.ts';
import { COMPLETE_TITLE as GOURMET_TITLE, STALL_COUNT, STALL_SITES, TASTED_KEY, tastedMask } from '../../places/anam_food_stalls/sites.ts';
import { LANTERN_SPANS } from '../../places/anam_night_lanterns/sites.ts';
import { ROOF_SIGNS, ZONE_LABELS as ROOF_LABELS } from '../../places/anam_rooftop_signs/sites.ts';
import { CROSSWALK_SITES } from '../../places/anam_smart_crosswalks/sites.ts';
import { BANNER_SITES } from '../../places/anam_street_banners/sites.ts';
import { MURAL_SITES } from '../../places/anam_street_murals/sites.ts';
import { EXIT_SITES } from '../../places/anam_subway_craft/sites.ts';
import { KIOSK_SITES, LANTERN_SITES, PAYPHONE_SITES } from '../../places/anam_v4_props_b2/sites.ts';
import { CARPET_SITES, DISTRICT_LABELS as CARPET_LABELS } from '../../places/campus_autumn_carpet/sites.ts';
import { BIKE_STATIONS, BIKES_PER_STATION } from '../../places/campus_bike_stations/sites.ts';
import { NOTICES } from '../../places/campus_boards/notices.ts';
import { BOARD_COUNT, BOARD_SITES, COLLECTION_TITLE, READ_KEY, readMask } from '../../places/campus_boards/sites.ts';
import { BUSK_FROM_MIN, BUSK_TO_MIN, BUSKING_SITES, COUNT_KEY, countTipped, SITE_COUNT as STAGE_COUNT, tipCount, TIPPED_KEY, tippedMask } from '../../places/campus_busking/sites.ts';
import { COMPLETE_TITLE as CAT_TITLE, FED_KEY, fedMask, SHELTER_SITES as CAT_SITES } from '../../places/campus_cat_shelters/sites.ts';
import { CLOCK_SITES } from '../../places/campus_clocks/sites.ts';
import { BOOTH_TEXTS } from '../../places/campus_club_fair/booths.ts';
import { BOOTH_SITES, COMPLETE_TITLE as FAIR_TITLE, VISITED_KEY, visitedMask } from '../../places/campus_club_fair/sites.ts';
import { COMPLETE_TITLE as HISTORY_TITLE, HISTORY_SITES, READ_KEY as HISTORY_KEY, readMask as historyMask } from '../../places/campus_history_walk/sites.ts';
import { HISTORY_STORIES } from '../../places/campus_history_walk/stories.ts';
import { FRAME_COUNT, PHOTO_FRAME_SITES } from '../../places/campus_photo_frames/sites.ts';
import { PROP_SITES as SPORT_PROPS } from '../../places/campus_sports_craft/sites.ts';
import { COMPLETE_TITLE as WALKER_TITLE, SEEN_KEY, seenMask, VIEW_SITES } from '../../places/campus_viewpoints/sites.ts';
import { SHUTTLE_BUS_SITES } from '../../places/ku_hero_props/sites.ts';
import { BOLLARD_SITES, UMBRELLA_SITES } from '../../places/ku_plaza_props_b4/sites.ts';
import { TRUCK_SITES } from '../../places/ku_signature_props/sites.ts';
import { SITES as WATER_SITES } from '../../places/water_craft/sites.ts';
import { clock } from '../format.ts';
import type { BoardCategory } from './everytime.ts';

export type CampusV3Topic = 'club_fair' | 'running_club' | 'history_walk' | 'campus_busking';
export type CampusV4Topic = 'hidden_tigers' | 'drift_zones' | 'cat_shelters' | 'delivery_express';
export type CampusV5Topic = 'lost_and_found' | 'taxi_dispatch';
export type CampusTopic =
  | 'board_read' | 'food_stall' | 'speed_trap' | 'shuttle_ride' | 'viewpoint' | 'quiz_solve'
  | 'codex_rank' | 'photo_stamp' | 'campus_job' | 'campus_sport' | 'campus_life' | 'campus_weather_night'
  | CampusV3Topic | CampusV4Topic | CampusV5Topic;

type P2 = readonly [x: number, z: number];
type Vars = Readonly<Record<string, string | number>>;

export interface CampusPost {
  /** The deed it answers to. For everyday talk: any, dry, day, night or rain. */
  readonly kind: string;
  readonly title: string; readonly body: string;
  /** Written for this post, so that an answer always fits. */
  readonly comments: readonly string[];
  /** Everyday talk names its own place. */
  readonly place?: string; readonly at?: P2;
}

/** A post that is due. Without a place the feed names the street or the building around the player. */
export interface CampusCue {
  readonly topic: CampusTopic; readonly post: CampusPost;
  /** Two cues with the same key within the cooldown are one. */
  readonly key: string;
  readonly place?: string; readonly vars: Vars;
}

const did = (kind: string, title: string, body: string, ...comments: string[]): CampusPost => ({ kind, title, body, comments });
const talk = (kind: 'any' | 'dry' | 'day' | 'night' | 'rain', place: string, at: P2, title: string, body: string, ...comments: string[]): CampusPost =>
  ({ kind, title, body, comments, place, at });

/** A renamed id must not leave a wrong fact behind, so it is an error. */
function site<T extends { readonly id: string }>(list: readonly T[], id: string): T {
  const found = list.find((q) => q.id === id);
  if (!found) throw new Error('everytime_campus: no site ' + id);
  return found;
}
const spot = (q: { readonly x: number; readonly z: number }): P2 => [q.x, q.z];
const bike = (id: string) => site(BIKE_STATIONS, id), stall = (id: string) => site(STALL_SITES, id), shelter = (id: string): P2 => spot(site(SHELTER_SITES, id));
const { seoul_273: BRANCH, seoul_144: TRUNK } = LINE_SIGNS;
const GATE = site(STOPS, 'main_gate').at, LIBRARY = site(JOB_SPOTS, 'study_library').at, HALL = site(PRESS_SITES, 'main_hall').at;
const MINJU = spot(site(BOARD_SITES, 'minju_plaza')), CHAMSARI = spot(site(BOARD_SITES, 'chamsari_plaza')), AEGINEUNG = spot(site(BOARD_SITES, 'aegineung_union'));
const HANA_CLOCK = spot(site(CLOCK_SITES, 'hana_square')), PLAZA_CLOCK = spot(site(CLOCK_SITES, 'central_plaza'));
const MINJU_NAME = site(BOARD_SITES, 'minju_plaza').label, HANA_NAME = site(STOPS, 'hana_square').short, ANAM_NAME = site(SHELTER_SITES, 'anam_station').name, KU_NAME = site(SHELTER_SITES, 'korea_univ_station').name;
const MINJU_TRUCK = site(TRUCK_SITES, 'food_truck_01'), HANA_TRUCK = site(TRUCK_SITES, 'food_truck_02');
const MINJU_STAGE = site(BUSKING_SITES, 'minju_square'), HANA_STAGE = site(BUSKING_SITES, 'hana_square');
const ANAM_EXIT = site(EXIT_SITES, 'anam_1'), ANAM_NIGHT_EXIT = site(EXIT_SITES, 'anam_3'), KU_EXIT = site(EXIT_SITES, 'korea_univ_1');
const ANAM_EXITS = EXIT_SITES.filter((q) => q.station === 'anam').length, KU_EXITS = EXIT_SITES.filter((q) => q.station === 'korea_univ').length;
const patio = (id: string): P2 => spot(site(PATIO_SITES, id)), patios = (district: PatioDistrict): number => PATIO_SITES.filter((q) => q.district === district).length;
const lantern = (id: string) => { const q = site(LANTERN_SPANS, id); return { label: q.label, street: q.street, at: [(q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2] as const }; };
const FOOD_STRING = lantern('chamsari_3'), SOUTH_STRING = lantern('chamsari_6'), CAFE_STRING = lantern('beophu_1'), GATE_STRING = lantern('beophu_3');
const CHAMSARI_STRINGS = LANTERN_SPANS.filter((q) => q.district === 'chamsari').length;
const GOAL = site(SPORT_PROPS, 'goal_south'), DUGOUT = site(SPORT_PROPS, 'dugout_home'), PULLUP = site(SPORT_PROPS, 'pullup_plaza'), WARMUP = site(SPORT_PROPS, 'sign_grove');
/** The place of a sport, as campus_sports names it. */
const court = (kind: SportKind): string => SPORT_SPOTS.find((q) => q.kind === kind)!.place;
const KIOSK = site(KIOSK_SITES, 'coffee_kiosk_02'), STONE = site(LANTERN_SITES, 'stone_lantern_03'), PHONE = site(PAYPHONE_SITES, 'payphone_booth_01');
const INCHON_QUIZ = site(QUIZ_SPOTS, 'inchon_hall'), HANA_QUIZ = site(QUIZ_SPOTS, 'hana_square');
const PLAZA_ARCH = site(PHOTO_FRAME_SITES, 'central_plaza'), HALL_ARCH = site(PHOTO_FRAME_SITES, 'main_hall'), MINJU_ARCH = site(PHOTO_FRAME_SITES, 'minju_square'), HANA_ARCH = site(PHOTO_FRAME_SITES, 'hana_square');
const TIGER_WALL = site(MURAL_SITES, 'chamsari_west'), MOTTO_WALL = site(MURAL_SITES, 'godae_20ga'), CHEER_WALL = site(MURAL_SITES, 'beophu_3gil'), COFFEE_WALL = site(MURAL_SITES, 'godae_brick');
const STUDY_NEON = site(ROOF_SIGNS, 'study'), TTEOK_NEON = site(ROOF_SIGNS, 'tteok'), PC_NEON = site(ROOF_SIGNS, 'pc'), PHOTO_NEON = site(ROOF_SIGNS, 'photo');
const GATE_WALK = site(CROSSWALK_SITES, 'main_gate'), ANAM_WALK = site(CROSSWALK_SITES, 'anam_station_west'), OGEORI_WALK = site(CROSSWALK_SITES, 'anam_ogeori_north'), HOSPITAL_WALK = site(CROSSWALK_SITES, 'anam_hospital_gate');
const PLAZA_LEAVES = site(CARPET_SITES, 'plaza_ginkgo_west'), GATE_LEAVES = site(CARPET_SITES, 'tiger_road'), MINJU_LEAVES = site(CARPET_SITES, 'minju_north'), ROAD_LEAVES = site(CARPET_SITES, 'anam_ro');
const GATE_BANNER = site(BANNER_SITES, 'gate_left'), GATE_TIGER = site(BOLLARD_SITES, 'tiger_bollard_01'), UMBRELLAS = site(UMBRELLA_SITES, 'umbrella_stand_01'), PARKED_BUS = site(SHUTTLE_BUS_SITES, 'shuttle_bus_01');
/** Some labels go on after a comma or in brackets. The feed shows only their beginning. */
const short = (label: string): string => label.split(/,| \(/)[0]!, firstWord = (label: string): string => label.split(' ')[0]!;
/** Rides in a row that bring the whole bonus of the taxi. */
const TAXI_COMBO = Array.from({ length: TITLE_RIDES }, (_, i) => i + 1).find((n) => taxiBonus(n) === taxiBonus(TITLE_RIDES))!;

interface Script { readonly board: BoardCategory; readonly cooldownS: number; readonly posts: readonly CampusPost[] }
export const CAMPUS_SCRIPTS: Readonly<Record<CampusTopic, Script>> = {
  board_read: { board: '캠퍼스 목격', cooldownS: 25, posts: [
    did('one', '{place} 게시판 앞에서 정독하는 사람 봄', '‘{poster}’ 글을 첫 줄부터 서명까지 다 읽고 가심. 요즘 보기 드문 진심임', '쓴 사람이 보면 울겠다', '나는 맨날 제목만 읽고 지나감', '거기 글씨 작아서 서서 읽기 힘든데 대단하네'),
    did('one', '방금 ‘{poster}’ 읽고 고개 끄덕인 분 누구', '{place} 게시판 지나가다 봤는데 표정이 거의 심사위원이었음', '표정 상상됨ㅋㅋ', '나도 그거 보고 한참 서 있었어', '게시판 정독러 은근 많더라'),
    did('one', '{place} 게시판 아직 읽는 사람 있구나', '‘{poster}’ 붙은 거 보고 나도 옆에서 같이 읽음. 교내 게시판 {total}곳 도는 중이고 여기가 {count}번째래', '나머지는 어디 있는지 아는 사람', '종이 게시판 감성은 못 이기지'),
    did('all', '교내 게시판 {total}곳 완독한 사람 나왔다', '마지막으로 읽은 게 {place} 게시판이래. 이제 학교 소식은 저분한테 물어보면 될 듯', '이 정도면 걸어 다니는 공지사항', '{total}곳 위치부터 공유 좀', `${COLLECTION_TITLE} 칭호 인정합니다`),
  ] },
  food_stall: { board: '자유게시판', cooldownS: 25, posts: [
    did('one', '{place}에서 {menu} 먹는 사람 때문에 나도 줄 섬', '냄새에 걸음이 멈춤. 야식 포차 {total}곳 중에 {count}곳째라는데 벌써 눈빛이 다름', '{menu} 지금도 남아 있음?', '저녁 먹었는데 배고파짐 책임져', '거기 사장님 손 진짜 빠르심'),
    did('one', '방금 {menu} 사 간 분 표정 봤음?', '{place} {label} 앞이었는데 첫입에 세상 다 가진 얼굴이었음', '그 표정 나도 안다', '과제 하다 말고 나갈 뻔', '{label} 정확히 어느 쪽에 있음?'),
    did('one', '{menu} {price}원이면 혜자 아님?', '{place} 지나가는데 한 분이 맛있게 드시길래 바로 따라 삼', '요즘 안암 물가에 그 정도면 감사하지', '통장 잔고 보다가 이 글 보고 나감'),
    did('all', '안암 야식 포차 {total}곳 다 돈 사람 실존', '{place}에서 {menu} 먹고 완주했다고 함. 토스트부터 컵밥까지 전부', '위장에 장학금 줘야 함', '다음은 {total}곳 하루 컷 도전 가자', `${GOURMET_TITLE} 칭호 드립니다`),
  ] },
  speed_trap: { board: '실시간 제보', cooldownS: 30, posts: [
    did('record', '{place} 단속 구간 {kmh}km/h 찍혔대', '별 {stars}개라는데 지나가는 소리부터 달랐음. 보행자 보이면 꼭 줄입시다', '카메라가 더 놀랐겠다', '기록은 인정인데 신호는 지키자', '내 차는 저 속도 내면 비명 지름'),
    did('record', '방금 {place} 지나간 차 신기록 아님?', '단속 카메라 번쩍하더니 {kmh}km/h 나옴. 별 {stars}개', '번쩍하는 거 나도 봄', '과태료 대신 별을 주는 동네'),
    did('star3', '{place} 별 3개 뜬 거 실화?', '{kmh}km/h로 통과함. 단속 카메라 앞에서 박수 칠 뻔', '별 3개는 처음 본다', '어떤 차였는지 제보 좀', '운전 학점 A+ 드립니다'),
    did('all', '스피드 단속 {traps}곳 별 {total}개 다 모은 사람 등장', '마지막 구간은 {place}, 기록은 {kmh}km/h. 카메라들이 이제 얼굴을 알아볼 듯', `${DRIVER_TITLE} 그 자체`, '별 {total}개면 은하수임', '이제 제발 천천히 다녀 주세요'),
  ] },
  shuttle_ride: { board: '교통·생활', cooldownS: 30, posts: [
    did('one', '고대셔틀에서 방금 내린 사람 표정이 너무 편안함', '{place} 정류장이었음. 순환 정류장 {stops}곳을 다 이어 주니까 언덕 오를 일이 없네', '셔틀 타면 언덕이 평지임', '다리 아낀 만큼 공부하자', '하나스퀘어 갈 때 맨날 탐'),
    did('one', '{place} 정류장 고대셔틀 지금 사람 많음?', '방금 한 분 여유롭게 내리시는 거 보고 나도 뛰어가는 중', '뛰면 탈 수 있음 파이팅', '자리 있었음 창가 추천'),
    did('one', '셔틀 타면 캠퍼스가 이렇게 작았나 싶음', '방금 {place}에 내린 사람은 땀도 안 났던데. 나는 걸어와서 이미 하루 체력 다 씀', '걸어가면 그건 등산이지', '순환이라 잘못 타도 언젠가 도착함'),
    did('regular', '고대셔틀 {count}번 탄 사람 인증 떴다', '{place} 정류장에서 기사님이 먼저 인사하심. 이 정도면 지정석 드려야 함', '기사님이랑 밥약 잡을 기세', '나보다 학교를 자주 도네', '셔틀 단골 부럽다'),
  ] },
  viewpoint: { board: '캠퍼스 목격', cooldownS: 25, posts: [
    did('one', '{place} 지금 분위기 미쳤다', '방금 어떤 분 한참 서서 {towards} 쪽 바라보다 가심. 나도 옆에서 같이 멍때림', '거기서 보면 학교가 달라 보임', '시험 망한 날 가면 위로됨', '사진보다 눈으로 봐야 하는 곳'),
    did('one', '캠퍼스 전망대 {total}곳 중에 여기가 최고 아님?', '{place} 포인트에서 한 분 감상 중이길래 따라 서 봄. {count}곳째 도는 중이라고 함', '나는 인촌기념관 언덕파', '올라갈 때 숨차는 게 유일한 단점'),
    did('one', '공강에 {place} 보러 가는 사람 있네', '부지런하다 진짜. 나는 그 시간에 과방에서 잤는데', '과방 잠도 인정', '공강 활용 만점', '다음엔 같이 가자고 해 봐'),
    did('all', '캠퍼스 전망대 {total}곳 다 본 사람 나옴', '마지막으로 {place}까지 보고 내려왔다는데 종아리가 남아나나', `${WALKER_TITLE} 인정`, '등산 동아리에서 모셔 가라', '{total}곳 순위 좀 알려 줘'),
  ] },
  quiz_solve: { board: '자유게시판', cooldownS: 30, posts: [
    did('one', '{place} 바닥 물음표에서 퀴즈 맞힌 사람 봄', '{category} 문제였는데 고민도 안 하고 고름. 지금 {count}/{total}문항째', '전공이 고대학이신가', '나 어제 같은 자리에서 틀림', '전공 시험도 사지선다였으면'),
    did('one', '고대 상식 퀴즈 은근 어렵지 않음?', '{place}에서 옆 사람이 {category} 문제 바로 맞히길래 자존심 상함', '나도 찍어서 맞힌 게 반임', '4년 다녔는데 모르는 거 나옴'),
    did('one', '방금 {category} 문제 맞힌 분 과외 받습니다', '{place} 퀴즈 앞에서 10분째 서 있는 사람임. 전체 {total}문항이라는데 갈 길이 멀다', '정답 스포는 금지', '직접 맞혀야 기억에 남음'),
    did('half', `고대 상식 퀴즈 ${MILESTONES[0]!.at}문항 넘긴 사람 떴다`, '{place}에서 {count}문항째 맞히고 바로 다음 문제 누르심', `${MILESTONES[0]!.title} 등극`, '나는 아직 세 문제인데', '새내기 때 이런 거 배웠나'),
    did('all', '고대 상식 퀴즈 {total}문항 완독자 등장', '{place}에서 마지막 문제까지 맞힘. 이제 직접 출제하셔야 할 듯', `칭호가 ‘${MILESTONES.at(-1)!.title}’라며`, '새터 강사로 추천합니다', '걸어 다니는 학교 안내 책자'),
  ] },
  codex_rank: { board: '자유게시판', cooldownS: 30, posts: [
    did('rank', '도감 칭호 ‘{rank}’ 달성한 사람 봄', '고대 생활 도감 {total}종 중에 {count}종 채웠다고 함. 학교를 제대로 즐기는 중', `나는 아직 ${CODEX_RANKS[0]!.title}인데`, '졸업 요건보다 진도가 빠름', '어떤 칸이 제일 어려웠는지 궁금'),
    did('rank', '방금 ‘{rank}’ 단 분 지나감', '{place}에서 마주쳤는데 도감 {count}/{total}이래. 걸음걸이부터 다르더라', '칭호 달면 자세도 펴지나 봄', '나도 오늘 한 칸 채우러 간다'),
    did('legend', '도감 최고 칭호 ‘{rank}’ 실물 영접함', '{total}종 중에 {count}종이라니. {place}에 계시던데 다들 인사드려라', '전설은 진짜 있었구나', '사인 받으러 지금 출발', '이분 학번이 어떻게 되심?'),
  ] },
  photo_stamp: { board: '캠퍼스 목격', cooldownS: 25, posts: [
    did('one', '{place} 찍는 사람 구도에 진심이더라', '안암 {total}경 스탬프 모으는 중이라고 함. 지금 {count}장째', '수평 맞추는 데만 5분 걸렸을 듯', '완성되면 에타에 올려 줘', '{total}경 지도 있는 사람?'),
    did('one', '방금 {place} 제대로 건진 분 계심', '셔터 소리 듣고 봤는데 화면이 엽서였음. 스탬프도 바로 찍힘', '폰 기종 뭔지 궁금', '배경화면으로 쓰게 공유 부탁', '나는 찍으면 손가락 나옴'),
    did('all', '안암 {total}경 완주한 사람 사진첩 보고 싶다', '마지막 스탬프는 {place}. 이 정도면 전시회 열어야 됨', `${PHOTO_COMPLETE_TITLE} 인정`, '홍보 책자에 실어 주세요', '전시회 하면 1등으로 감'),
  ] },
  campus_job: { board: '자유게시판', cooldownS: 30, posts: [
    did('barista', '{place}에서 주문받던 분 손이 안 보임', '밀린 주문 다 쳐내고 방금 퇴근하심. 이미 점장님 포스', '아아 맛있게 나오는 집임', '시급 올려 드려야 한다', '나는 첫날에 컵 세 개 깼는데'),
    did('barista', '카페 알바 방금 마감 친 분 고생하셨어요', `{place} 앞에서 앞치마 벗고 기지개 켜시는 거 봄. ${site(DRINKS, 'tiger_latte').name} 맛있었습니다`, '그 라떼 줄무늬 진짜임?', '퇴근길 발걸음이 제일 가벼움'),
    did('study', '{place} 지금 집중력 무슨 일', '옆자리 분 휴대폰 뒤집어 놓고 한 번도 안 봄. 나는 벌써 에타 켰는데', '에타 켠 시점에서 이미 졌음', '그 자리 앉으면 A+ 나옴?', '자극받고 나도 책 폈다'),
    did('study', '시험기간 집중 모드 켠 사람 봄', '{place}에서 집중 공부 끝내고 일어나는데 눈에서 빛이 났음', '나는 눈에서 눈물 나는데', '그 집중력 반만 나눠 주세요'),
    did('press', '고대신문 새 기사 방금 송고됐대', '{place} 취재하던 분 타자 소리가 장난 아니었음. 1면 기대 중', '1면에 내 인터뷰 실리나', '마감 맞춘 것부터 대단함', '편집장님 오늘은 웃으시겠다'),
    did('press', '{place}에서 취재하던 기자분 누구?', '수첩 들고 질문하더니 바로 기사 넘기심. 고대신문 챙겨 봐야겠다', '학보사 지원하고 싶어짐', '제목이 제일 궁금함'),
  ] },
  campus_sport: { board: '캠퍼스 목격', cooldownS: 30, posts: [
    did('hoops', '{place}에서 자유투 {record} 넣은 사람 누구임', '공 떠날 때 이미 들어갈 줄 알았음. 고연전 명단에 올려야 함', '손목 스냅이 남달랐음', '우리 과 농구부로 와 주세요', '나는 림도 못 맞히는데'),
    did('sprint', '{place} {record} 기록 실화냐', '{sport} 뛰는 거 봤는데 바람 소리가 들렸음', '9시 수업 늦었을 때 내 속도', '육상부에서 스카우트 온다', '무릎 안녕하신가'),
    did('stairs', '{place}에서 {record} 밟고 웃는 사람 봄', `{sport} ${STAIRS.durationS}초 동안 쉬지도 않더라. 나는 보기만 해도 숨참`, '애기능 계단은 원래 눈물의 계단', '내일 근육통 예약'),
    did('again', '{place}에서 {sport} 또 하는 사람 발견', '한 번 하고 끝낼 줄 알았는데 다시 자세 잡음. 이 꾸준함 배우고 싶다', '꾸준한 사람이 결국 이김', '운동 메이트 구하시는 건가'),
    did('all3', '농구, 스프린트, 계단까지 다 깬 사람 나왔다', '캠퍼스 운동 {total}종 전부 완료라고 함. 마지막은 {place}', `${ALL3_TITLE} 칭호 받을 만함`, '나는 계단 한 층에 하루 체력 다 씀', '체육대회 때 우리 과로 전과해 주세요'),
  ] },
  campus_life: { board: '교통·생활', cooldownS: 60, posts: [
    talk('any', '정문', spot(bike('main_gate')), `정문 따릉이 ${bike('main_gate').number} 지금 몇 대 남음?`, `안암역까지 걸어가긴 애매해서 타려고 함. 대여소 ${BIKE_STATIONS.length}곳 중에 여기가 제일 인기인 듯`, `방금 지나왔는데 ${BIKES_PER_STATION}대 있었음`, '안장 높이 꼭 맞추고 타', '내리막에서 브레이크 미리 잡아'),
    talk('dry', '하나스퀘어', spot(bike('hana_square')), '하나스퀘어에서 안암역까지 따릉이 타 본 사람', `${bike('hana_square').number}에서 빌려서 ${bike('anam_station').number}에 반납하면 되는 거지? 걷는 것보다 훨씬 나을 듯`, '내려가는 건 순식간임', '올라올 때는 책임 못 짐'),
    talk('any', '안암역', shelter('anam_station'), `안암역 승차대에서 ${TRUNK.number}번 기다리는 사람 봤다`, `거기는 ${BRANCH.number}번 ${BRANCH.kind}이랑 고대셔틀 타는 곳임. ${TRUNK.number}번 ${TRUNK.kind}은 안암오거리로 가야 함`, '나 1학년 때 저기서 20분 기다림', '누가 가서 알려 주고 와라'),
    talk('any', '고려대역', shelter('korea_univ_station'), `스마트 승차대 ${SHELTER_COUNT}기 중에 고려대역이 제일 한산함`, `${BRANCH.number}번만 서서 그런지 줄이 짧음. 앉아서 기다리기 딱 좋다`, '꿀자리 공개하면 어떡함', '거기 벤치 은근 편함'),
    talk('dry', '중앙광장', PLAZA_CLOCK, '정각에 시계탑 소리 들으면 마음이 급해짐', `정문, 중앙광장, 민주광장, 하나스퀘어까지 고대 시계탑 ${CLOCK_SITES.length}기가 정각마다 차임을 울림`, '차임 울리면 이미 지각임', '하나스퀘어 시계 보고 뛰는 사람 많음'),
    talk('any', '검은벽 인공폭포', spot(site(WATER_SITES, '786081237')), '검은벽 인공폭포 앞에서 멍때리는 중', '실험 망하고 나왔는데 물소리 들으니까 좀 낫다', '실험은 원래 망하면서 배우는 거', '물멍 명소 인정', '여름에 거기 지나가면 시원함'),
    talk('dry', '육생비오톱', spot(site(WATER_SITES, '802936071')), '육생비오톱에 수련 떠 있는 거 봤어?', 'SK미래관 옆 연못인데 수업 가는 길에 잠깐 서서 봄. 학교에 이런 데가 있었네', '4학년인데 처음 알았다', '조용해서 산책 코스로 최고'),
    talk('any', '중앙도서관', LIBRARY, '중도 앞인데 자리 잡기 실패함', '열람실 만석이라 라운지로 밀려남. 다들 왜 이렇게 열심히 해', '학기 내내 시험기간인 학교', '일찍 온 사람이 이기는 곳'),
    talk('day', '민주광장', MINJU, '민주광장 게시판 앞에 사람 모여 있던데', `새 대자보 붙은 듯. 교내 게시판 ${BOARD_COUNT}곳 중에 여기가 제일 북적임`, `${NOTICES[0]!.poster} 글이었음`, '점심 먹고 보러 가야지'),
    talk('day', '참살이길', CHAMSARI, '참살이길에서 뭐 먹지', '세 바퀴째 도는 중인데 결정을 못 하겠음. 추천 좀', '처음 본 집이 정답임', '그냥 줄 제일 긴 데로 가'),
    talk('any', '법후', site(STOPS, 'law_back').at, '법후에서 정문까지 셔틀이 빠름 걷는 게 빠름?', `고대셔틀 순환 정류장 ${STOPS.length}곳이라 한 번에 가긴 하는데 운동 삼아 걸을까 고민 중`, '지각이면 셔틀, 시간 남으면 산책', '언덕 한번 쳐다보고 결정해'),
    talk('dry', '본관', HALL, '캠퍼스에서 무슨 일이 자꾸 생김', `도토리 서리범 잡는 거 봤고 단체 졸업사진도 찍어 줌. 돌발 상황이 ${EVENT_COUNT}종은 된다던데`, '나는 버찌 따라가다 수업 놓침', '이 학교는 심심할 틈이 없음'),
    talk('day', '중앙광장', PLAZA_CLOCK, '중앙광장 잔디에 돗자리 편 사람 부럽다', '바람 좋은데 나만 지하 열람실로 내려가는 중', '나와서 10분만 누워', '지하에도 바깥공기 배달해 주세요'),
    talk('day', MINJU_NAME, spot(MINJU_TRUCK), '크림슨 푸드트럭 지금 줄 길어?', `${MINJU_TRUCK.label}에 서 있는 그 트럭 말하는 거임. 다음 수업까지 15분 남았는데 될까`, '냄새 맡은 순간 이미 늦음', '포장해서 걸으면 딱 맞음', '수업 끝나고 가면 마음이 편해'),
    talk('dry', HANA_NAME, spot(HANA_TRUCK), '이공캠에도 푸드트럭 있는 거 알았어?', `실험 끝나고 나오니까 ${HANA_TRUCK.label}에 딱 서 있음. 교내에 크림슨 트럭이 ${TRUCK_SITES.length}대라던데`, '실험 끝나고 먹으면 뭐든 맛있음', '민주광장 트럭이랑 비교 후기 부탁'),
    talk('any', ANAM_NAME, spot(ANAM_EXIT.pole), `${ANAM_NAME}에서 만나자고 하면 출구 번호까지 말해 줘`, `출구가 ${ANAM_EXITS}개라 맨날 엇갈림. 오늘은 ${ANAM_EXIT.exit}번 출구 6호선 안내판 앞이라고 콕 집어 말함`, '그래도 반대편으로 나오는 사람 꼭 있음', '그 사람이 나야', '안내판 앞이면 못 찾을 수가 없지'),
    talk('any', KU_NAME, spot(KU_EXIT.pole), `${KU_NAME} 출구가 ${KU_EXITS}개인 거 나만 몰랐나`, `맨날 ${KU_EXIT.exit}번 출구로만 다녔는데 6호선 안내판 보고 알았음. 지금까지 얼마나 돌아간 거지`, '늦은 날엔 강의실에서 가까운 출구가 정답', '한 번씩 다 나가 보면 은근 재밌음'),
    talk('day', DISTRICT_LABELS.chamsari, patio('patio.chamsari.01'), '카페 테라스 자리 나면 알려 줄 사람', `${DISTRICT_LABELS.chamsari}에 테라스 자리가 ${patios('chamsari')}곳 있는데 볕 드는 쪽은 늘 누가 먼저 앉아 있음`, '나 지금 일어나는 중', '점심시간만 피하면 앉을 만해'),
    talk('dry', DISTRICT_LABELS.beophu, patio('patio.beophu.01'), '법후 카페 테라스에서 과제하면 잘될까', '노트북 들고 나왔는데 지나가는 사람 구경하느라 한 시간 동안 한 줄 씀', '한 줄이면 많이 한 거임', '과제는 실내, 수다는 테라스'),
    talk('dry', DISTRICT_LABELS.godae_ap, patio('patio.godae_ap.02'), `안암 카페 테라스 ${PATIO_SITES.length}곳 도장 깨기 할 사람`, `오늘 ${DISTRICT_LABELS.godae_ap}부터 시작함. ${DISTRICT_LABELS.ogeori}까지 가려면 커피를 몇 잔 마셔야 하는 거지`, '디카페인으로 섞어 마셔', '케이크 맛있는 데 나오면 공유 좀'),
    talk('dry', MINJU_NAME, spot(MINJU_STAGE), '버스킹 몇 시에 하는지 아는 사람', `${clock(BUSK_FROM_MIN)}부터 ${clock(BUSK_TO_MIN)}까지고 비 오면 쉰다고 함. 무대는 교내랑 참살이길 합쳐서 ${STAGE_COUNT}곳`, `${MINJU_NAME}은 ‘${MINJU_STAGE.song}’ 추천`, '수업 끝나고 들르면 딱이네'),
  ] },
  campus_weather_night: { board: '자유게시판', cooldownS: 60, posts: [
    talk('rain', '정문', GATE, '지금 비 오는데 우산 없는 사람 나야 나', '정문에서 본관까지 뛰면 몇 분 걸림? 과잠이 우산이 될 수 있나', '과잠은 젖으면 더 무거움', '승차대 지붕 밑에서 잠깐 피해'),
    talk('rain', '애기능 동산', AEGINEUNG, '비 오는 애기능 동산 고양이 걱정됨', '나무 밑에 웅크리고 있던데 우산이라도 씌워 주고 싶다', '아까 누가 우산 씌워 주고 있었음', '젖은 고양이 보면 마음이 약해짐', '애기능 고양이는 우리가 지킨다'),
    talk('rain', '안암역', spot(stall('tent_anam_station')), '비 오는 날 포차 국물은 반칙임', '안암역 앞 주황 포장마차 비닐에 김 서린 거 보고 그냥 들어감', '어묵 국물 무한 리필이래', '빗소리 들으면서 우동 먹으면 끝', '나 지금 우산 들고 출발함'),
    talk('rain', '본관', HALL, '비 오는 본관 돌벽 색 진해진 거 봤어?', '우산 쓰고 지나가다 한 장 찍음. 오늘은 흐린 게 더 예쁘네', '비 오는 날 본관 분위기는 못 이김', '물웅덩이에 비친 것도 찍어 줘'),
    talk('night', '법후', spot(stall('bunsik_beophu')), '이 시간에 야식 포차 불 켜진 거 보면 못 참음', `토스트, 붕어빵, 우동, 떡볶이, 컵밥. ${STALL_COUNT}곳 중에 어디부터 갈까`, '법후 떡볶이 먹고 애기능 컵밥으로 마무리', '살은 내일의 내가 뺀다'),
    talk('night', '민주광장', MINJU, '민주광장에서 응원 연습하는 소리 들림', '밤인데도 다들 목이 안 쉼. 창문 열고 같이 따라 부르는 중', '입실렌티 벌써 준비하나', '박자 틀린 사람 나임', '내일 목소리 안 나올 듯'),
    talk('night', '하나스퀘어', HANA_CLOCK, '밤에 시계탑 불 들어온 거 예쁘다', '하나스퀘어 지나가는데 시계판이 은은하게 빛남. 덕분에 지금 몇 시인지 알고 절망함', '막차 시간 알려 주는 고마운 탑', '정각이면 차임까지 울림'),
    talk('night', '중앙도서관', LIBRARY, '중도에서 나왔더니 캠퍼스가 너무 조용함', '가로등만 켜져 있고 발소리밖에 안 들림. 이 시간 산책도 나쁘지 않네', '다람쥐도 자는 시간임', '조심히 들어가'),
    talk('night', '안암오거리', shelter('anam_ogeori'), `밤에 ${BRANCH.number}번이랑 ${TRUNK.number}번 헷갈리면 큰일 남`, `초록색이 ${BRANCH.kind} ${BRANCH.number}번, 파란색이 ${TRUNK.kind} ${TRUNK.number}번임. 졸린 눈으로 타지 말고 번호 꼭 보자`, '졸다가 종암까지 간 사람 여기 있음', '번호 안 보이면 색이라도 보자'),
    talk('night', '참살이길', CHAMSARI, '참살이길 야간 버스킹 듣다가 과제 잊음', '한 곡만 듣고 가려고 했는데 벌써 앵콜까지 들음', '앵콜은 못 참지', '과제는 새벽의 나에게 맡긴다'),
    talk('rain', MINJU_NAME, spot(MINJU_STAGE), '비 와서 오늘 버스킹은 쉬나 봐', `악기에 덮개 씌워 둔 거 보고 발길 돌림. 그치면 ‘${MINJU_STAGE.song}’ 다시 듣고 싶다`, '기타도 비 맞으면 감기 걸림', '비 그치면 바로 나간다'),
    talk('rain', HANA_NAME, spot(HANA_TRUCK), '비 오는 날 푸드트럭은 왜 더 맛있지', '한 손에 우산, 한 손에 종이 그릇 들고 서서 먹는 중. 불편한데 행복함', '뜨거운 국물까지 있으면 완벽한데', '우산 들어 줄 친구부터 구해'),
    talk('rain', DISTRICT_LABELS.chamsari, patio('patio.chamsari.02'), '비 맞는 테라스 의자 보니까 괜히 쓸쓸함', '어제 저기 앉아서 커피 마셨는데 오늘은 창가 자리에서 구경만 하는 중', '창가에서 빗소리 듣는 것도 좋지', '의자 마르면 다시 만나자'),
    talk('night', ANAM_NAME, spot(ANAM_NIGHT_EXIT.pole), '밤에 지하철 출구 안내판 보이면 마음이 놓임', `${ANAM_NIGHT_EXIT.exit}번 출구 앞인데 6호선 안내판에 불 들어와 있음. 이제 진짜 집에 간다`, '막차 시간부터 확인해', '오늘도 고생 많았어'),
    talk('night', HANA_NAME, spot(HANA_STAGE), '버스킹 앵콜 듣느라 실험실 복귀 늦음', `‘${HANA_STAGE.song}’ 한 곡만 듣고 온다는 게 앵콜까지 들어 버림. 공연은 ${clock(BUSK_TO_MIN)}까지래`, '교수님도 거기 계셨다던데', '야간 앵콜은 무죄'),
    talk('night', DISTRICT_LABELS.beophu, patio('patio.beophu.02'), '카페 테라스 램프 켜진 골목 분위기 좋다', '테이블마다 작은 불빛 하나씩 있는데 친구랑 말없이 앉아만 있어도 좋았음', '그 친구 소개 좀', '밤공기 쌀쌀하니까 겉옷 챙겨'),
  ] },
  club_fair: { board: '자유게시판', cooldownS: 25, posts: [
    did('one', '박람회 ‘{booth}’ 부스 앞에서 발 묶인 사람 봄', '{place}인데 ‘{tryOut}’ 체험 중이었음. 부스 {total}곳 중에 {count}곳째래', '한번 서면 설명 끝까지 듣게 됨', '나도 저러다 동아리 세 개 들어감', '체험 줄 길었어?'),
    did('one', '방금 ‘{booth}’ 부스 들른 분 눈이 반짝임', '{place}에서 포스터 앞에 한참 서 계셨음. 벌써 {count}/{total}곳째 도는 중이라고 함', '박람회 처음 가면 다 그래', '새내기 때 생각난다'),
    did('one', '동아리 박람회 ‘{booth}’ 부스 분위기 좋더라', '{place} 지나가는데 ‘{cloth}’ 적힌 천이 눈에 딱 들어옴. 옆 사람 따라 나도 구경함', '거기 부원들 친절함', '고학번도 구경 가도 되나', '학번은 아무도 안 물어봄'),
    did('all', '동아리 박람회 부스 {total}곳 다 돈 사람 나왔다', '마지막은 {place} ‘{booth}’ 부스였대. 받은 전단지만 모아도 책 한 권일 듯', `‘${FAIR_TITLE}’ 인정합니다`, '그래서 어디 가입했는지가 제일 궁금함', '나는 한 곳 고르다가 졸업함'),
  ] },
  running_club: { board: '캠퍼스 목격', cooldownS: 30, posts: [
    did('record', '‘{course}’ {time} 찍은 사람 봄', '결승 지점이 {place}인데 별 {stars}개 받아 감. 들어올 때까지 자세가 안 무너짐', '나는 시작 지점까지만 가도 숨참', '러닝 크루 모집하면 연락 주세요'),
    did('record', '러닝 크루 타임어택 기록 새로 나온 듯', '‘{course}’ 코스 {time}, 별 {stars}개. {place}에서 숨 고르면서 웃고 계셨음', '기록 깨면 힘든 것도 잊지', '물부터 드시라고 전해 줘', '다음 목표는 몇 초일까'),
    did('record', '‘{course}’ 코스 {time} 기록이면 어느 정도야?', '{place}에서 방금 들어온 분 기록임. 별 {stars}개라던데 나는 걷기도 벅찬 코스', '완주한 것부터 이미 대단함', '언덕 있는 코스면 더 인정'),
    did('star3', '‘{course}’ 별 {stars}개 뜬 거 봤음', '기록 {time}. {place} 결승 링 지나는 순간 구경하던 사람들 다 박수 침', '별 하나 받기도 힘들던데', '무슨 신발 신었는지 궁금', '마지막 직선에서 안 느려지는 게 비결'),
    did('star3', '러닝 크루에서 별 {stars}개짜리 기록 나왔다', '‘{course}’ 코스를 {time} 만에 들어옴. {place}에 있다가 바람만 느꼈음', '9시 수업에 늦을 일은 없겠네', '페이스 조절 강의 열어 주세요'),
    did('all', '러닝 크루 코스 {courses}개 별 {total}개 다 모은 사람 등장', '마지막은 ‘{course}’ {time}. {place}에서 다 같이 축하해 주는 분위기였음', `${ACE_TITLE} 맞네`, '이제 캠퍼스 지도 대신 저분 따라 뛰면 됨', '오늘은 푹 쉬세요'),
  ] },
  history_walk: { board: '캠퍼스 목격', cooldownS: 25, posts: [
    did('one', '{place} 역사 패널 앞에 한참 서 있는 사람 봄', '‘{title}’({year}) 패널 읽고 계셨음. 나도 옆에서 끝까지 같이 읽음', '맨날 지나치기만 했는데 읽어 봐야겠다', '출처까지 적혀 있어서 좋더라'),
    did('one', '‘{title}’ 패널 읽어 본 사람?', '{place}에 있는데 연도 표시가 {year}임. 다니는 학교 이야기인데 처음 제대로 읽어 봄', '학교 소개 때 듣고 잊고 있었네', '수업 가기 전에 한번 들러 볼게', '글이 짧아서 금방 읽혀'),
    did('one', '학교 역사 산책 {count}곳째 도는 분 만남', '{place}에서 ‘{title}’({year}) 읽고 다음 패널 찾으러 가심. 패널은 모두 {total}곳이래', `${HISTORY_SITES[0]!.year}부터 연도순으로 도는 것도 추천`, '부모님 오시면 같이 걷기 좋겠다'),
    did('all', '역사 산책 패널 {total}곳 다 읽은 사람 있다', '마지막은 {place} ‘{title}’ 패널이었다고 함. 이제 매일 걷는 길이 다르게 보일 듯', `‘${HISTORY_TITLE}’ 축하해`, '나도 주말에 천천히 돌아봐야지', '어느 패널이 제일 기억에 남았는지 궁금'),
  ] },
  campus_busking: { board: '자유게시판', cooldownS: 25, posts: [
    did('tip', '버스킹 ‘{song}’ 앵콜 받아 낸 분 감사합니다', '{place}인데 팁 넣자마자 한 곡 더 시작함. 옆에 있던 나까지 이득 봄', '이런 분들 덕분에 귀가 호강함', '나도 다음엔 잔돈 챙겨 간다', '박수라도 크게 치고 와'),
    did('tip', '지금 ‘{song}’ 듣는 사람 손', '{place} 지나가다 멈춤. 누가 팁 넣으니까 버스커분이 활짝 웃으면서 앵콜함', '저요 맨 뒤에 서 있음', '집 가는 길인데 발이 안 떨어짐'),
    did('tip', '‘{song}’ 음원으로 나오면 바로 산다', '{place}에서 앵콜까지 듣고 가는 길. 팁 넣은 분이 응원한 무대가 {total}곳 중 {count}곳이래', '녹음해 둔 사람 있으면 공유 좀', '현장에서 듣는 맛이 있지', '과제할 때 틀어 놓고 싶다'),
    did('all', '버스킹 무대 {total}곳 전부 응원한 사람 나옴', '마지막 곡은 ‘{song}’, 장소는 {place}. 지금까지 팁을 {tips}번 넣었다고 함', '버스커분들이 얼굴 다 외웠겠다', '이 정도면 공연 기획자 아니냐', '다음 무대는 어디서 보나요'),
  ] },
  hidden_tigers: { board: '캠퍼스 목격', cooldownS: 25, posts: [
    did('one', '{place} 쪽에서 황금 호랑이 찾은 사람 봄', '‘{name}’ 앞에 쪼그려 앉아서 한참 보고 가심. 숨은 호랑이 {total}마리 중에 {count}마리째래', '거기 매일 지나다니는데 왜 나는 못 봤지', '근처 가면 종소리 비슷한 거 들려', '나도 내일 공강에 찾아본다'),
    did('one', '학교에 금색 호랑이 숨어 있다는 거 진짜였네', '방금 {place} 쪽에서 한 분이 ‘{name}’ 찾아냄. 선배가 지어낸 얘기인 줄 알았는데 실물이 있음', '나도 여태 괴담인 줄', '위치 스포는 하지 말아 줘'),
    did('one', '‘{name}’ 찾은 분 눈썰미 뭐임', '{place} 쪽에서 통화하는 척 서성이더니 바로 찾아냄. 벌써 {count}/{total}이라던데 힌트 좀', '일단 구석진 데부터 보면 됨', '호랑이도 숨어 있느라 고생이 많다', '통화하는 척이 포인트네'),
    did('all', '숨은 황금 호랑이 {total}마리 다 찾은 사람 나왔다', '마지막으로 찾은 건 {place} 쪽 ‘{name}’. 문과대부터 이공캠까지 구석구석 다 돌았다는 거잖아', `${TIGER_TITLE} 칭호 받았대`, '졸업할 때까지 한 마리도 못 찾는 사람이 태반임', '밥 살 테니까 위치 좀 알려 주세요'),
    did('all', `‘${TIGER_TITLE}’ 칭호 단 사람 실제로 봄`, '{place} 쪽에서 {total}마리째 찾고 혼자 조용히 주먹 쥐시더라. 옆에서 보던 내가 다 뿌듯함', '나였으면 소리 질렀음', '이제 호랑이들도 새 집 알아봐야겠네'),
  ] },
  drift_zones: { board: '실시간 제보', cooldownS: 30, posts: [
    did('record', '{zone}에서 {score}점 찍은 차 봄', '{place} 지나가는데 타이어 소리 나서 봤더니 옆으로 미끄러지면서 돌고 있었음', '소리만 듣고 사고 난 줄 알았잖아', '타이어값이 더 걱정됨', '사람 보이면 그냥 천천히 가 주세요'),
    did('record', '방금 {place} 타이어 연기 뭐야', '‘{zone}’ 드리프트 기록 {score}점이래. 환기하려고 창문 열었다가 고무 냄새만 들어옴', '어쩐지 빨래에서 탄내 나더라', '나는 주차도 세 번에 나눠서 하는데'),
    did('record', '‘{zone}’ 도는 차 구경하다 수업 늦음', '{place}에서 {score}점 나오는 순간 처음 보는 옆 사람이랑 동시에 와 소리 냄. 드리프트 존이 {zones}곳이라며', '교수님한테 그대로 말씀드려 봐', '나머지는 어디인지 아는 사람'),
    did('all', '드리프트 존 {zones}곳 별 {total}개 다 딴 사람 나옴', '마지막이 ‘{zone}’ {score}점이었대. 이 동네 코너는 눈 감고도 돌 듯', `${DRIFT_TITLE} 인정할 수밖에`, '제발 눈은 뜨고 돌아 주세요', '운전 연수 좀 부탁드리고 싶다'),
    did('all', `‘${DRIFT_TITLE}’ 방금 {place}에 떴다`, '‘{zone}’ {score}점으로 남은 별까지 채워서 {total}개 완성. 구경하던 사람들 다 휴대폰 들고 있었음', '영상 찍은 사람 있으면 올려 줘', '타이어 가게 단골 되셨겠네'),
  ] },
  cat_shelters: { board: '자유게시판', cooldownS: 25, posts: [
    did('one', '{name} 사료 채워 주고 간 분 감사해요', '{place} 지나다가 봤는데 물까지 새로 갈아 놓으심. 지나가던 내가 다 고맙더라', '이런 분들 덕에 애들 털에 윤기가 남', '사람 먹는 거 말고 꼭 사료로 부탁드려요'),
    did('one', '방금 ‘{name}’ 밥 주는 사람 봄', '{place}인데 사료 붓는 소리부터 정성이 느껴짐. 급식소 {total}곳 중에 {count}곳째 도는 중이래', '사료 소리는 고양이가 기가 막히게 알아듣지', '고양이가 나보다 잘 챙겨 먹네', '나머지 급식소도 들러 주시려나'),
    did('one', '공강에 고양이 급식소 들르는 사람 있더라', '{place}에 ‘{name}’ 있는 거 알았어? 사료랑 물만 채우고 조용히 가시던데 좀 멋있었음', '조용히 하고 가는 게 제일 멋있음', '다음 공강에 나도 들러 볼게'),
    did('all', '고양이 급식소 {total}곳 다 챙긴 사람 있대', '마지막으로 들른 데가 ‘{name}’. 오늘 캠퍼스 고양이들 전부 배부르겠다', `‘${CAT_TITLE}’ 칭호 잘 어울린다`, '고양이들 사이에서 소문 다 났을 듯', '고양이가 투표하면 총학생회장 당선임'),
  ] },
  delivery_express: { board: '교통·생활', cooldownS: 30, posts: [
    did('first', '{place}에 퀵배달 처음 온 라이더 봄', '첫 배달이라면서 봉투를 두 손으로 건네주심. 받는 분이 더 감동한 얼굴이었음', '첫 배달은 원래 손이 떨림', '봉투 두 손으로 드린 데서 이미 합격', '안전하게만 다녀 주세요'),
    did('first', '안암 퀵배달 새로 시작한 분 있나 봐', '방금 {place}에서 첫 건 끝내고 숨 고르시던데. 배달지가 {drops}곳이라니까 길부터 외워야 할 듯', '안암 언덕 배달은 쉽지 않지', '한 학기면 골목까지 다 외움'),
    did('first', '나 방금 퀵배달 첫 손님 된 듯', '{place}에서 받았는데 라이더분이 제가 첫 배달이라고 하심. 시간 맞춰 와 주셔서 기분 좋게 받음', '첫 손님은 평생 기억나더라', '후기 꼭 남겨 드려'),
    did('combo', '퀵배달 {streak}연속 성공한 라이더 나타남', '{place}에 내려놓자마자 다음 주문 받으러 가심. 한 번도 안 늦었다는 게 신기함', '연속으로 하면 보너스도 붙는대', '밥은 드시고 다니는 거 맞죠'),
    did('regular', '안암 퀵배달 {done}건 채운 분 봄', '방금 {place}까지 배달한 게 벌써 {done}번째래. 픽업존 {hubs}곳 사장님들이랑 다 아는 사이일 듯', '이쯤이면 지도 앱이 필요 없겠다', '점심시간마다 보이는 그분인가', '무릎 보호대라도 사 드리고 싶다'),
  ] },
  // Only what has just come back is named. Where the others lie is for the player to find out.
  lost_and_found: { board: '자유게시판', cooldownS: 25, posts: [
    did('one', '‘{name}’ 주인 찾아 준 천사 어디 계심', '{place}에서 주워서 주인한테 바로 돌려줬대. 분실물 {total}개 중에 {count}개째 찾아 준 거라고 함', '이런 사람이 있어서 아직 살 만하다', '주인분 지금 울고 계실 듯', '나도 저번 학기에 하나 돌려받음'),
    did('one', '에타 분실물 글 보고 진짜 찾아 주는 사람 있네', '방금 {place} 쪽에서 ‘{name}’ 챙겨서 주인한테 연락하는 거 봄. 벌써 {count}/{total}이래', '나는 글만 보고 지나쳤는데 반성함', '사례는 밥약으로 합시다'),
    did('one', '잃어버린 ‘{name}’ 방금 돌려받았어요', '포기하고 있었는데 {place}에서 찾아 주셨어요. 지금까지 주인 찾아 준 물건이 {count}개래요. 성함이라도 여쭤볼걸 ㅠㅠ', '찾아서 다행이다 진짜', '이제 이름표 꼭 붙여 놓자', '찾아 주신 분 복 받으세요'),
    did('all', `분실물 ${ITEM_TOTAL}개 전부 주인 찾아 준 사람 나옴`, '마지막으로 돌려준 게 ‘{name}’. 캠퍼스 구석구석 걸어 다니면서 하나씩 다 찾아 줬다는 거잖아', `‘${LOST_FOUND_TITLE}’ 칭호 받을 만하다`, '학생지원팀에서 상 줘야 함', '제 멘탈도 찾아 주실 수 있나요'),
    did('all', `‘${LOST_FOUND_TITLE}’ 칭호 단 분 방금 봄`, '{place} 쪽에서 ‘{name}’까지 돌려주고 {total}개를 다 채우심. 박수 치고 싶었는데 부끄러워서 눈으로만 쳤다', '눈으로 치는 박수 뭔데ㅋㅋ', '덕분에 분실물 게시판이 조용해졌네'),
  ] },
  taxi_dispatch: { board: '교통·생활', cooldownS: 30, posts: [
    did('ride', '안암 콜택시 타고 방금 {place} 도착함', '급하게 불렀는데 시간 안에 딱 내려 주심. 이 기사님 지금까지 운행 {done}번 하셨대', '나도 지각할 때마다 신세 지는 중', '기사님 다음에 또 만나고 싶다', '택시비보다 출석 점수가 더 비싸긴 해'),
    did('ride', '{place}에 콜택시 서는 거 봤는데 기사님 친절하더라', `손님 내릴 때까지 기다렸다가 인사해 주심. 승강장이 ${STANDS.length}곳이라던데 ${STANDS[0]!.label} 말고 어디 있는지 아는 사람`, '지하철역 앞에도 있어서 편함', '지각 위기 때 알아 두면 좋음'),
    did('combo', '콜택시 {streak}연속으로 손님 모신 기사님 등장', '방금 {place}에도 시간 안에 도착하심. 한 번도 안 끊겼다니까 내비보다 정확한 듯', '연속으로 하면 보너스도 나온대', '화장실은 언제 가시는 거지', '나는 연속 지각 기록만 있는데'),
    did('master', `콜택시 운행 ${TITLE_RIDES}번 채운 기사님 나왔다`, '이번 손님이 {place}에서 내리면서 박수 쳤다고 함. 안암 골목은 이제 지도 없이 다니실 듯', `‘${TAXI_TITLE}’ 칭호 축하드려요`, '다음에 타면 사인 부탁드려야지', '퇴근은 하고 다니시는 거죠'),
    did('master', `‘${TAXI_TITLE}’ 칭호 단 택시 타 본 사람`, '{place}에서 손님 내려 주시는 거 봤는데 벌써 {done}번째 운행이래. 내리는 분 표정이 너무 편안했음', '별점 다섯 개로는 모자라다', '면접 보러 가는 날 꼭 이분이 와 주셨으면'),
  ] },
};
/** The topics that came with V3. CAMPUS_TOPICS stays the list of the twelve from V2, whose tests count them. */
export const CAMPUS_V3_TOPICS: readonly CampusV3Topic[] = ['club_fair', 'running_club', 'history_walk', 'campus_busking'];
/** The topics that came with V4. They are looked up like every other one, but left out when the scripts are listed: the tests of V3 count sixteen there. */
export const CAMPUS_V4_TOPICS: readonly CampusV4Topic[] = ['hidden_tigers', 'drift_zones', 'cat_shelters', 'delivery_express'];
/** The topics that came with V5, left out of the list for the same reason. */
export const CAMPUS_V5_TOPICS: readonly CampusV5Topic[] = ['lost_and_found', 'taxi_dispatch'];
for (const topic of [...CAMPUS_V4_TOPICS, ...CAMPUS_V5_TOPICS]) Object.defineProperty(CAMPUS_SCRIPTS, topic, { enumerable: false });
const LISTED_TOPICS = Object.keys(CAMPUS_SCRIPTS) as CampusTopic[], ALL_TOPICS: readonly CampusTopic[] = [...LISTED_TOPICS, ...CAMPUS_V4_TOPICS, ...CAMPUS_V5_TOPICS];
export const CAMPUS_TOPICS = LISTED_TOPICS.filter((t) => !(CAMPUS_V3_TOPICS as readonly CampusTopic[]).includes(t));

/** Everyday talk of V4. It is published under the two topics from before, in a list of its own because the tests of V3 check every later post of those scripts against their places. */
export const CAMPUS_V4_TALK: Readonly<Record<'campus_life' | 'campus_weather_night', readonly CampusPost[]>> = {
  campus_life: [
    talk('dry', court('sprint'), spot(GOAL), '녹지 골대에 그물 달려 있으니까 찰 맛 난다', '이제 들어갔네 안 들어갔네로 안 싸워도 됨. 물론 내가 찬 공은 여전히 안 들어감', '공은 잘못 없음', '골키퍼 자리 비면 불러 줘'),
    talk('day', court('sprint'), spot(DUGOUT), '공강에 녹지운동장에서 공 찰 사람', `지금 다섯 명 모였고 ${DUGOUT.label}에 짐 놔둠. 축구화 없어도 됨`, '운동화도 되면 나 지금 감', '두 시 수업 전까지만 뛸게', '못해도 끼워 주나요'),
    talk('dry', court('hoops'), spot(PULLUP), '화정체육관 앞 철봉에서 한 개도 못 함', '옆에서 열다섯 개 하시는 분 보고 스트레칭만 하다 옴. 제일 낮은 봉에 매달리는 것부터 다시 시작한다', '매달려 있기만 해도 운동임', '나는 가방만 걸어 두고 옴', '한 달 뒤에 후기 올려 줘'),
    talk('day', court('stairs'), spot(WARMUP), '애기능 준비운동 안내판 따라 해 본 사람', '그림대로 몸만 풀었는데 이미 힘듦. 계단은 내일 뛰기로 하고 옆 벤치에 앉아 있음', '몸 푸는 것도 운동으로 쳐 주자', '벤치가 옆에 있는 이유가 다 있음'),
    talk('any', KIOSK.label.split(',')[0]!, spot(KIOSK), '과도 옆 커피 키오스크 덕에 살았다', `과제하다 졸려서 나왔는데 바로 보임. 이런 길거리 키오스크가 안암에 ${KIOSK_SITES.length}곳 있다던데 나머지는 어디야`, '참살이길 남쪽 끝에서 하나 봤음', '커피 마시고 더 졸린 건 나뿐인가'),
    talk('any', STONE.label, spot(STONE), '본관 옆 석등 원래 있었나', '돌길 걷다가 처음 눈에 들어옴. 화강암이라 그런지 옛날부터 있던 것처럼 잘 어울린다', '나도 매일 지나가면서 몰랐네', '부모님 오셨을 때 저 앞에서 사진 찍어 드림'),
    talk('any', PHONE.label, spot(PHONE), '안암역 앞에 공중전화 아직도 있네', '휴대폰 꺼져서 진짜 들어갈 뻔함. 근데 외우는 번호가 엄마밖에 없더라', '엄마 번호라도 외우는 게 어디야', '새내기들은 써 본 적도 없을걸', '동전부터 구해야 하는 게 문제'),
    talk('any', INCHON_QUIZ.label, INCHON_QUIZ.at, `고대 상식 퀴즈 ${QUESTION_COUNT}문항 답 다 외운 선배 있다던데`, `한 번에 ${ROUND_SIZE}문제씩 나오는데 그 선배는 문제 끝까지 읽지도 않고 고른다고 함. 소문 맞아?`, '그 선배 졸업은 하셨대?', '전공책을 그렇게 외웠어야 했는데'),
    talk('any', ZONES.chamsari, CHAMSARI, `안암 돌발 상황 ${EVENT_COUNT}종 다 겪은 사람 있다는 소문`, '친구는 참살이길에서만 벌써 몇 개 봤다는데 나는 맨날 다녀도 왜 이렇게 조용하지', '이어폰 빼고 다녀 봐', '조용한 것도 복이다'),
    talk('any', HANA_QUIZ.label, HANA_QUIZ.at, `퀴즈 ${QUESTION_COUNT}문항이랑 돌발 상황 ${EVENT_COUNT}종 중에 뭐가 더 빡셈?`, '과방에서 한 시간째 싸우는 중. 퀴즈파는 외우면 끝이라 하고 돌발파는 운이 있어야 한다고 함', '돌발은 시간이랑 날씨도 타서 더 어려움', '둘 다 중간고사보다는 쉬움', '그 과방 분위기 좋아 보인다'),
  ],
  campus_weather_night: [
    talk('night', FOOD_STRING.label, FOOD_STRING.at, '참살이길 초롱 켜지니까 딴 동네 같음', '밥 먹으러 나왔다가 위만 보고 걷는 중. 전구 사이로 빨간 초롱 섞여 있는 게 예쁘다', '위만 보다 전봇대랑 인사함', '저 밑에서 찍으면 얼굴도 잘 나와'),
    talk('night', SOUTH_STRING.label, SOUTH_STRING.at, '과제 끝내고 초롱불 밑으로 걸어가는 중', `참살이길에 초롱 걸린 줄이 ${CHAMSARI_STRINGS}줄이더라. 하나씩 세면서 걷다 보니 벌써 끝까지 옴`, '그걸 셌다는 게 더 대단함', '오늘 고생한 사람한테 주는 조명이네'),
    talk('night', GATE_STRING.label, GATE_STRING.at, '법후 골목 초롱 언제부터 이렇게 예뻤지', '시험 준비할 때는 땅만 보고 다녀서 몰랐음. 바람 불면 살짝 흔들리는데 한참 서서 봤다', '땅만 보고 다녔다는 말이 왜 슬프냐', '붙고 나서 다시 보면 더 예쁠걸'),
    talk('night', CAFE_STRING.label, CAFE_STRING.at, '전구 불빛 때문에 집 앞을 두 번 지나침', `${CAFE_STRING.street} 카페 골목인데 통화하면서 걷다가 괜히 한 바퀴 더 돎. 밤에는 여기가 제일 좋다`, '누구랑 통화했는지부터 말해', '그 골목은 불 켜진 다음이 진짜임'),
  ],
};

/** Everyday talk of V5, again in a list of its own: photo arches, murals, roof signs, lit crossings, fallen leaves, banners and the furniture of the squares. */
export const CAMPUS_V5_TALK: Readonly<Record<'campus_life' | 'campus_weather_night', readonly CampusPost[]>> = {
  campus_life: [
    talk('day', PLAZA_ARCH.title, spot(PLAZA_ARCH), `${PLAZA_ARCH.title} 크림슨 아치에서 사진 찍을 때 꿀팁`, `정면에서 몇 걸음만 물러서면 뒤에 ${PLAZA_ARCH.view.name}까지 한 번에 담김. 나는 그걸 모르고 열 장 버렸다`, '뒷사람한테 부탁하면 다 찍어 주심', '열 장이면 양호한데 나는 삼십 장', '과잠 입고 찍으면 완성'),
    talk('dry', HALL_ARCH.title, spot(HALL_ARCH), `부모님이랑 ${HALL_ARCH.title} 앞 포토 아치 다녀옴`, '엄마가 1905 적힌 거 보고 학교가 이렇게 오래됐냐고 놀라심. 결국 아빠 독사진만 스무 장 찍고 옴', '아버님 프로필 사진 바뀌셨겠네', '이런 효도가 진짜 효도지'),
    talk('dry', MINJU_ARCH.title, spot(MINJU_ARCH), `${MINJU_ARCH.title} 포토 아치 뒤로 보이는 거 ${MINJU_ARCH.view.name} 맞지?`, '친구 찍어 주다가 처음 눈에 들어옴. 웃으면서 갔다가 괜히 차분해져서 한 바퀴 돌고 왔다', '맞음 아치 사이로 보이게 찍으면 돼', '나도 그 앞에서는 목소리 낮추게 되더라'),
    talk('dry', short(TIGER_WALL.label), spot(TIGER_WALL), '참살이길 벽에 있는 호랑이 그림 크기 실화냐', '밥 먹으러 가다가 눈 마주쳐서 움찔함. 포효하는 얼굴인데 보다 보니 시험 기간의 나 같기도 함', '그 호랑이는 잠이라도 잤겠지', '나는 지나갈 때마다 인사함', '배고플 때 보면 더 무서움'),
    talk('any', short(MOTTO_WALL.label), spot(MOTTO_WALL), '고대앞 벽화에 자유 정의 진리 써 있는 거 봤어?', '지각해서 뛰어가는데 정의라는 글자가 나를 쳐다보는 느낌이었음. 라틴어도 있던데 읽을 줄 아는 사람', '리베르타스 유스티티아 베리타스', '뛰면서 그걸 다 읽은 게 더 대단함', '교양 라틴어 들은 보람이 여기서 나오네'),
    talk('day', CHEER_WALL.label, spot(CHEER_WALL), '법후 입실렌티 벽화 앞에서 응원가 나올 뻔', '빌라 벽에 크림슨 물결이 쫙 그려져 있음. 혼자 걷다가 속으로 박자 타고 있는 나를 발견함', '속으로만 해서 다행이다', '응원단 출신은 저기 그냥 못 지나감'),
    talk('dry', short(COFFEE_WALL.label), spot(COFFEE_WALL), '벽돌 벽에 커피랑 음악 그려진 골목 분위기 좋더라', `고대앞에서 길 잘못 들었다가 발견함. 안암 거리 벽화가 모두 ${MURAL_SITES.length}점이라던데 하나씩 찾아볼 생각`, '길 잘못 든 보람이 있네', '그림 보니까 커피 마시고 싶어짐', '찾으면 지도에 찍어서 공유해 줘'),
    talk('dry', CARPET_LABELS[PLAZA_LEAVES.district], spot(PLAZA_LEAVES.tree), '중앙광장 은행나무길 지금 완전 노란 카펫임', '바람 불 때마다 잎이 빙글빙글 떠다님. 동영상 찍다가 수업 3분 남은 거 보고 뛰는 중', '은행 열매만 조심하면 완벽함', '떨어지는 잎 잡으면 A+ 받는대', '교수님도 거기서 사진 찍고 계시더라'),
    talk('dry', CARPET_LABELS[GATE_LEAVES.district], spot(GATE_LEAVES.tree), '정문 호랑이길 단풍 밟는 소리 들어 봐', `바스락거리는 게 좋아서 일부러 낙엽 쌓인 쪽으로만 걸음. 이렇게 잎이 깔린 나무가 안암에 ${CARPET_SITES.length}그루나 됨`, '이어폰 빼고 걸을 이유가 생겼네', '빨간 잎은 책갈피로 딱임'),
    talk('any', GATE_BANNER.label, spot(GATE_BANNER), '정문 앞 가로등에 크림슨 배너 걸린 거 봐', `민족고대 네 글자 보고 괜히 어깨 펴고 걸음. 안암역부터 중앙광장까지 배너가 ${BANNER_SITES.length}장이나 걸려 있대`, '바람에 흔들리면 두 배로 멋있음', '새내기 때 저 밑에서 사진 찍었지', '지각할 때는 어깨 말고 보폭을 펴야 함'),
    talk('dry', short(GATE_TIGER.label), spot(GATE_TIGER), '정문 호랑이 석재 볼라드 은근 귀엽지 않음?', '진입로 양쪽에 하나씩 서서 들어오는 사람 구경함. 아침마다 머리 한번 쓰다듬고 등교하는 중', '쓰다듬으면 학점 오른다고 소문내자', '머리만 반질반질해지겠네', '돌이라서 겨울에는 손 시림'),
    talk('day', firstWord(PARKED_BUS.label), spot(PARKED_BUS), '교우회관 앞에 서 있는 크림슨 셔틀버스 봤어?', `주차 마당에 딱 서 있는데 실물 색이 훨씬 예쁨. 이공캠 쪽에도 있어서 모두 ${SHUTTLE_BUS_SITES.length}대라고 함`, '저 앞에서 졸업 사진 찍고 싶다', '창가 자리는 내가 먼저 맡음'),
  ],
  campus_weather_night: [
    talk('night', HANA_ARCH.title, spot(HANA_ARCH), `밤에 ${HANA_ARCH.title} 포토 아치 불 들어온 거 봄?`, `실험 끝나고 나오다가 은은하게 켜져 있길래 혼자 한 장 찍음. 교내에 이런 아치가 ${FRAME_COUNT}곳이래`, '혼자 찍은 게 제일 잘 나옴', '나머지도 밤에 돌아 볼까', '실험 끝난 표정까지 담겼겠네'),
    talk('night', ROOF_LABELS[STUDY_NEON.zone], spot(STUDY_NEON), '고려대로 옥상 간판 불 켜지면 하루가 안 끝난 기분', `집에 가는 길인데 ‘${STUDY_NEON.name}’ 간판이 눈에 들어옴. 저 불빛 보고 다시 책 펴러 올라간 사람 접니다`, '간판이 영업을 너무 잘하네', '올라가서 에타 켠 거 다 보임', '오늘은 그냥 집에 가자'),
    talk('night', short(ROOF_LABELS[TTEOK_NEON.zone]), spot(TTEOK_NEON), `밤에 ‘${TTEOK_NEON.name}’ 네온 보고 그냥 지나간 사람 있어?`, '참살이길 걷다가 옥상 간판 불빛에 홀려서 결국 포장함. 다이어트는 이번 학기도 휴학이다', '다이어트는 졸업하고 하는 거임', '네온 색이 이미 매운맛', '순대도 같이 샀지?'),
    talk('night', ROOF_LABELS[PC_NEON.zone], spot(PC_NEON), `안암오거리 약속은 ‘${PC_NEON.name}’ 간판 밑이 국룰`, '옥상에 네온 켜지면 멀리서도 보여서 길치도 찾아옴. 문제는 다들 만나자마자 간판 따라 들어간다는 거', '그래서 팀플이 사라졌구나', '한 판만 한다더니 두 시간째', '길 설명하기 제일 쉬운 동네'),
    talk('night', ROOF_LABELS[PHOTO_NEON.zone], spot(PHOTO_NEON), '안암로 사진관 옥상 간판 보고 졸업 실감 남', `네온에 졸업이라고 적혀 있는 걸 이제야 봄. 안암 옥상 간판이 ${ROOF_SIGNS.length}개라는데 하필 저게 눈에 들어오네`, '졸업 사진 전날에는 야식 금지', '나는 증명 글자만 보임 취준생이라', '아직 한 학기 남았잖아 울지 마'),
    talk('night', GATE_WALK.label, GATE_WALK.at, '정문 앞 횡단보도 바닥에 불 들어오는 거 좋다', `고개 숙이고 폰 보다가 바닥이 빨개서 멈춤. 밤에 ${GATE_WALK.road} 건널 때 은근히 도움 됨`, '그래도 폰은 넣고 건너자', '과제 하느라 고개 못 드는 사람용임', '바닥만 봐도 신호를 아는 세상'),
    talk('night', short(ANAM_WALK.label), ANAM_WALK.at, '안암역 교차로 바닥에 초록불 깜빡이면 뛰지 마', '방금 뛰다가 신발 벗겨진 사람임. LED가 몇 번 깜빡이더니 바로 빨간색으로 바뀌더라. 다음 신호 기다리자', '신발 한 짝은 무사함?', '막차면 이해한다', '기다리는 동안 숨 고르면 되지'),
    talk('night', OGEORI_WALK.label, OGEORI_WALK.at, '안암오거리 바닥신호등 밤에 보면 런웨이 같음', '초록 LED 줄 따라 건너는데 괜히 걸음걸이에 힘이 들어감. 옆에 있던 분도 그런 눈치였음', '옆에 있던 사람인데 들켰네', '포즈 잡다가 신호 바뀐다'),
    talk('night', HOSPITAL_WALK.label, HOSPITAL_WALK.at, '안암병원 앞 바닥신호등 부모님이 좋아하심', `밤에 병원 다녀오시는데 발밑이 환해서 건너기 편하다고 하심. 이런 횡단보도가 안암에 ${CROSSWALK_SITES.length}곳이래`, '부모님 건강하시길', '밤길에는 발밑 밝은 게 최고지', '우리 본가 앞에도 깔아 줬으면'),
    talk('rain', CARPET_LABELS[MINJU_LEAVES.district], spot(MINJU_LEAVES.tree), '비 오니까 민주광장 단풍잎이 바닥에 딱 붙었네', '젖어서 색이 더 진해짐. 예쁘긴 한데 미끄러우니까 뛰지 말 것. 방금 나 혼자 스케이트 탈 뻔했다', '미끄러지면서 턴 한 사람 봄', '젖은 단풍이 사진은 더 잘 나옴', '오늘은 운동화 신고 나와'),
    talk('rain', CARPET_LABELS[ROAD_LEAVES.district], spot(ROAD_LEAVES.tree), '비 맞은 안암로 은행잎 밟을 때 조심해', '바람에 날리던 잎이 오늘은 보도에 얌전히 깔려 있음. 우산 쓰고 그 위로 걷는데 발밑만 노랗다', '신발 밑창에 한 장씩 붙어 옴', '우산 위에도 한 장 붙어 있더라'),
    talk('rain', firstWord(UMBRELLAS.label), spot(UMBRELLAS), '중도 앞 우산 거치대에 꽂을 때 자리 기억해 둬', '나올 때 보니까 전부 검은 우산이라 내 거 찾는 데 5분 걸림. 손잡이에 뭐라도 묶어 두자', '남의 우산 들고 가지 맙시다', '노란 우산 산 사람이 승자', '거치대 덕분에 바닥은 안 젖어서 좋음'),
  ],
};

const templateOf = ({ board, cooldownS, posts }: Script) => ({ board, cooldownS, posts: posts.map((p) => [p.title, p.body] as const), comments: posts.flatMap((p) => p.comments) });
/** The same words in the shape of FEED_TEMPLATES. */
export const CAMPUS_TEMPLATES = Object.fromEntries(ALL_TOPICS.map((t) => [t, templateOf(CAMPUS_SCRIPTS[t])])) as Record<CampusTopic, ReturnType<typeof templateOf>>;

const DAILY = (['campus_life', 'campus_weather_night'] as const).flatMap((topic) => [
  ...[...CAMPUS_SCRIPTS[topic].posts, ...CAMPUS_V4_TALK[topic]].map((post) => ({ topic, post, local: false })), ...CAMPUS_V5_TALK[topic].map((post) => ({ topic, post, local: true })),
]);
/** Talk of V5 comes up at once within this distance of its place, about as far as the things it is about are drawn, metres. From farther away it waits until all the talk from before was said. */
const LOCAL_M = 120;

type JobId = 'barista' | 'study' | 'press';
const JOBS: readonly (readonly [kind: JobId, key: string, reason: string])[] = [['barista', BARISTA_KEY, BARISTA_REASON], ['study', STUDY_KEY, STUDY_REASON], ['press', PRESS_KEY, PRESS_REASON]];
const RECORD: Readonly<Record<SportKind, (v: number) => string>> = { hoops: (v) => v + '골', sprint: (v) => v.toFixed(1) + '초', stairs: (v) => v + '계단' };

/** Everything in a save that the feed talks about. Sets are bits, as in the save. */
interface Marks {
  readonly boards: number; readonly stalls: number; readonly views: number; readonly quiz: number; readonly photos: number;
  readonly rides: number; readonly rank: number; readonly codex: number; readonly all3: number;
  /** Tenths of a km/h. */ readonly speed: readonly number[]; readonly jobs: readonly number[]; readonly sports: readonly number[];
  readonly booths: number; readonly panels: number; readonly stages: number; readonly tips: number; readonly ace: number;
  /** Best times of the running club in tenths of a second, 0 for none. */ readonly runs: readonly number[];
  readonly tigers: number; readonly cats: number; /** Best scores of the drift zones. */ readonly drifts: readonly number[];
  readonly deliveries: number; readonly streak: number;
  readonly lost: number; readonly fares: number; /** Most fares in a row. */ readonly fareStreak: number;
}

/** Reads anything. A value that no game could have written counts as nothing done. */
function marksOf(p: Readonly<Record<string, unknown>>): Marks {
  const num = (key: string): number => { const v = p[key]; return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0; };
  const whole = (key: string): number => { const v = p[key]; return Number.isSafeInteger(v) ? v as number : 0; };
  // A count beyond the limit of the taxi, and a row longer than all rides together, are damage as well.
  const taxi = (key: string): number => { const v = whole(key); return taxiCount(v) === v ? v : 0; };
  const fares = taxi(TAXI_KEY), fareStreak = taxi(TAXI_STREAK_KEY);
  return {
    boards: readMask(p[READ_KEY]), stalls: tastedMask(p[TASTED_KEY]), views: seenMask(p[SEEN_KEY]), quiz: solvedMask(p[SOLVED_KEY]),
    photos: ANAM_12_LANDMARKS.reduce((mask, l) => (num(photoStampKey(l.id)) > 0 ? mask | (1 << l.index) : mask), 0),
    rides: ridesOf(num(RIDES_KEY)), rank: Math.min(CODEX_RANKS.length - 1, Math.floor(num(CODEX_RANK_KEY))),
    codex: CODEX_MILESTONES.filter((m) => num(codexKey(m.id)) > 0).length, all3: num(ALL3_KEY),
    speed: SPEED_TRAPS.map((t) => Math.min(MAX_KMH * 10, Math.round(num(recordKey(t.id))))),
    jobs: JOBS.map(([, key]) => num(key)), sports: SPORT_SPOTS.map((q) => num(q.progressKey)),
    booths: visitedMask(p[VISITED_KEY]), panels: historyMask(p[HISTORY_KEY]), stages: tippedMask(p[TIPPED_KEY]), tips: tipCount(p[COUNT_KEY]), ace: p[ACE_KEY] === 1 ? 1 : 0,
    runs: COURSES.map((c) => recordOf(num(runKey(c.id))) ?? 0),
    tigers: foundMask(p[FOUND_KEY]), cats: fedMask(p[FED_KEY]), deliveries: countOf(whole(DONE_KEY)), streak: countOf(whole(BEST_STREAK_KEY)),
    drifts: DRIFT_ZONES.map((z) => { const score = whole(driftKey(z.id)); return score <= MAX_SCORE ? driftOf(score) : 0; }),
    lost: lostMask(p[LOST_KEY]), fares, fareStreak: fareStreak <= fares ? fareStreak : 0,
  };
}
const NOTHING = marksOf({});

/** The most that was ever seen. A value that breaks for a moment and comes back is no news. */
function union(a: Marks, b: Marks): Marks {
  const { max } = Math, most = (x: readonly number[], y: readonly number[]): number[] => x.map((v, i) => max(v, y[i]!));
  return {
    boards: a.boards | b.boards, stalls: a.stalls | b.stalls, views: a.views | b.views, quiz: a.quiz | b.quiz, photos: a.photos | b.photos,
    rides: max(a.rides, b.rides), rank: max(a.rank, b.rank), codex: max(a.codex, b.codex), all3: max(a.all3, b.all3), speed: most(a.speed, b.speed), jobs: most(a.jobs, b.jobs),
    sports: a.sports.map((v, i) => (b.sports[i]! > 0 ? betterOf(SPORT_SPOTS[i]!.kind, v, b.sports[i]!) : v)),
    booths: a.booths | b.booths, panels: a.panels | b.panels, stages: a.stages | b.stages, tips: max(a.tips, b.tips), ace: max(a.ace, b.ace),
    runs: a.runs.map((v, i) => (v > 0 && b.runs[i]! > 0 ? Math.min(v, b.runs[i]!) : v || b.runs[i]!)),
    tigers: a.tigers | b.tigers, cats: a.cats | b.cats, drifts: most(a.drifts, b.drifts), deliveries: max(a.deliveries, b.deliveries), streak: max(a.streak, b.streak),
    lost: a.lost | b.lost, fares: max(a.fares, b.fares), fareStreak: max(a.fareStreak, b.fareStreak),
  };
}

/** Shortest time between two looks at the save, which parses all of it, and the time without any sign that something was done. */
export const LOOK_EVERY_S = 1.5, IDLE_LOOK_S = 10;
/** How long a sign keeps the feed looking. */
const AWAKE_S = 6;
/** Time between two everyday posts, and the least time between one of them and any other post before it. */
export const DAILY_MIN_S = 95, DAILY_MAX_S = 145, QUIET_S = 20;
/** A longer step than JUMP_M within one tick is a ride with the shuttle, metres. */
const JUMP_M = 12, TRAP_NEAR_M = 60;
const FINISHES = COURSES.map((c) => c.checkpoints.at(-1)!);
/** Both ends of a drift zone can be its finish. A first record without a star pays nothing, so the gate itself is the sign. */
const DRIFT_GATES = DRIFT_ZONES.flatMap((z) => [z.points[0]!, z.points.at(-1)!]).map(([x, z]): P2 => [x, z]), GATE_NEAR_M = 25;
/** Every so many deliveries are worth a post. */
const REGULAR_EVERY = 5;

export class CampusLife {
  readonly #s: Services;
  #rng: () => number = () => 0; #off: (() => void) | null = null;
  /** Null until a save could be read. */
  #known: Marks | null = null;
  #nowS = 0; #lookedS = 0; #awakeUntilS = -1; #dailyInS = 0;
  readonly #paid = new Set<string>(); readonly #turn = new Map<string, number>(); readonly #said = new Map<CampusPost, number>();
  #at: P2 | null = null; #atFinish = false;

  constructor(s: Services) { this.#s = s; }
  /** Old deeds are no news, so the save as it is now is only the starting point. */
  start(): void {
    this.#off ??= this.#s.events.on('money.changed', (e) => {
      if (JOBS.some((j) => j[2] === e.reason) || e.reason.startsWith(SPORTS_REASON)) this.#paid.add(e.reason);
      this.#awakeUntilS = this.#nowS + AWAKE_S;
    });
    this.reset();
  }

  reset(): void {
    this.#rng = this.#s.random('phone_apps.everytime.campus');
    this.#nowS = this.#lookedS = 0; this.#awakeUntilS = -1; this.#at = null; this.#atFinish = false;
    for (const list of [this.#paid, this.#turn, this.#said]) list.clear();
    this.#dailyInS = this.#pause();
    this.#known = this.#off ? this.#read() : null;
  }

  dispose(): void {
    this.#off?.();
    this.#off = this.#known = null;
    this.#paid.clear();
  }

  /** The player is in the game, behind the title and outside the pause menu. */
  get live(): boolean { const { screen } = this.#s.hud; return this.#off !== null && screen !== 'title' && screen !== 'paused'; }

  /** Every post of the feed, whatever it is about, holds the next everyday one back. */
  settle(): void { this.#dailyInS = Math.max(this.#dailyInS, QUIET_S); }

  tick(dt: number): CampusCue[] {
    this.#nowS += dt;
    if (!this.live) return [];
    if (this.#sign()) this.#awakeUntilS = this.#nowS + AWAKE_S;
    const cues = this.#nowS - this.#lookedS >= (this.#nowS <= this.#awakeUntilS ? LOOK_EVERY_S : IDLE_LOOK_S) ? this.#look() : [];
    this.#dailyInS -= dt;
    if (this.#dailyInS <= 0) { this.#dailyInS = this.#pause(); cues.push(this.daily()); }
    return cues;
  }

  /** What is said least comes first, local talk from elsewhere after the rest, then the weather of the moment, then the place nearest to the player. */
  daily(): CampusCue {
    const { environment: env } = this.#s, rain = skyOf(env.weather, env.rain) === 'rain', dark = env.night >= NIGHT_LEVEL, me = this.#me();
    const fits = (kind: string): boolean => kind === 'any' || (kind === 'rain' ? rain : !rain && (kind === 'dry' || (kind === 'night') === dark));
    const said = (p: CampusPost): number => this.#said.get(p) ?? 0, far = (p: CampusPost): number => (me ? Math.hypot(p.at![0] - me[0], p.at![1] - me[1]) : 0);
    const waits = (d: (typeof DAILY)[number]): boolean => d.local && far(d.post) > LOCAL_M;
    const { topic, post } = DAILY.filter((d) => fits(d.post.kind)).sort((a, b) => said(a.post) - said(b.post) || Number(waits(a)) - Number(waits(b)) || Number(a.topic === 'campus_life') - Number(b.topic === 'campus_life') || far(a.post) - far(b.post))[0]!;
    this.#said.set(post, said(post) + 1);
    return { topic, post, key: topic, place: post.place, vars: {} };
  }

  #pause(): number { return DAILY_MIN_S + this.#rng() * (DAILY_MAX_S - DAILY_MIN_S); }
  #me(): P2 | null { const { entities } = this.#s, p = entities.get(entities.playerId)?.position; return p ? [p.x, p.z] : null; }

  /** Signs that cost nothing to see, besides 'money.changed'. Boards and views answer E, a ride moves the player, a record needs a trap or a drift gate and a run ends at its finish. */
  #sign(): boolean {
    const { entities, input } = this.#s, last = this.#at, me = this.#at = this.#me();
    if (input?.pressed('interact')) return true;
    if (!me) return false;
    const near = (p: P2, r: number): boolean => Math.hypot(me[0] - p[0], me[1] - p[1]) <= r;
    // Only the step into the ring counts, so that standing there does not keep the feed looking.
    const was = this.#atFinish;
    this.#atFinish = FINISHES.some((f) => near(f.at, CHECKPOINT_RADIUS_M));
    if (this.#atFinish && !was) return true;
    return (last !== null && !near(last, JUMP_M)) || ((entities.get(entities.playerId)?.vehicle ?? null) !== null && (SPEED_TRAPS.some((t) => near(t.at, TRAP_NEAR_M)) || DRIFT_GATES.some((q) => near(q, GATE_NEAR_M))));
  }

  /** Null for a save that is broken or out of reach. */
  #read(): Marks | null {
    try {
      const r = this.#s.save.read();
      if (r.status === 'empty') return NOTHING;
      const progress: unknown = r.status === 'ok' ? r.save.progress : null;
      return typeof progress === 'object' && progress !== null ? marksOf(progress as Record<string, unknown>) : null;
    } catch { return null; }
  }

  #look(): CampusCue[] {
    this.#lookedS = this.#nowS;
    const read = this.#read(), paid = new Set(this.#paid);
    this.#paid.clear();
    // An empty save is a new game: everything can be done for the first time again.
    const before = read === NOTHING ? NOTHING : this.#known ?? read ?? NOTHING, now = read ? union(before, read) : before;
    if (read) this.#known = now;
    return this.#deeds(before, now, paid);
  }

  /** At most one post for each topic. The greatest deed wins. */
  #deeds(before: Marks, now: Marks, paid: ReadonlySet<string>): CampusCue[] {
    const cues: CampusCue[] = [], me = this.#me();
    /** first: which of the posts begins. Without it a deed that comes once in a game would always be told in the same words. */
    const say = (topic: CampusTopic, kind: string, key: string, place: string | undefined, vars: Vars, first = 0): void => {
      const posts = CAMPUS_SCRIPTS[topic].posts.filter((p) => p.kind === kind), slot = topic + ':' + kind, turn = this.#turn.get(slot) ?? first;
      this.#turn.set(slot, turn + 1);
      cues.push({ topic, post: posts[turn % posts.length]!, key: topic + ':' + key, place, vars });
    };
    const near = <T extends { readonly at: P2 }>(list: readonly T[]): T =>
      me ? list.reduce((a, b) => (Math.hypot(b.at[0] - me[0], b.at[1] - me[1]) < Math.hypot(a.at[0] - me[0], a.at[1] - me[1]) ? b : a)) : list[0]!;
    /** One more of a set, or the whole set. */
    const collect = <T extends { readonly id: string; readonly index: number }>(topic: CampusTopic, set: 'boards' | 'stalls' | 'views' | 'quiz' | 'photos' | 'booths' | 'panels' | 'tigers' | 'cats' | 'lost', list: readonly T[], place: (q: T) => string, vars: (q: T) => Vars = () => ({})): void => {
      const has = (mask: number, q: T): boolean => (mask & (1 << q.index)) !== 0, fresh = list.filter((q) => has(now[set], q) && !has(before[set], q)).at(-1);
      if (!fresh) return;
      const count = list.filter((q) => has(now[set], q)).length, was = list.filter((q) => has(before[set], q)).length, half = MILESTONES[0]!.at;
      const kind = count === list.length ? 'all' : topic === 'quiz_solve' && was < half && count >= half ? 'half' : 'one';
      say(topic, kind, kind !== 'one' ? kind : topic === 'quiz_solve' ? 'one' : fresh.id, place(fresh), { count, total: list.length, ...vars(fresh) }, ([...CAMPUS_V4_TOPICS, ...CAMPUS_V5_TOPICS] as readonly CampusTopic[]).includes(topic) ? fresh.index : 0);
    };

    collect('board_read', 'boards', BOARD_SITES, (q) => q.label, (q) => ({ poster: NOTICES[q.index]!.poster }));
    collect('food_stall', 'stalls', STALL_SITES, (q) => q.place, (q) => ({ menu: q.menu, label: q.label, price: q.priceWon.toLocaleString('ko-KR') }));
    collect('viewpoint', 'views', VIEW_SITES, (q) => q.name, (q) => ({ towards: q.towards }));
    collect('photo_stamp', 'photos', ANAM_12_LANDMARKS, (l) => l.shortName);
    collect('quiz_solve', 'quiz', QUESTIONS, () => near(QUIZ_SPOTS).label, (q) => ({ category: CATEGORY_LABELS[q.category] }));
    collect('club_fair', 'booths', BOOTH_SITES, (q) => q.place, (q) => { const t = site(BOOTH_TEXTS, q.id); return { booth: t.name, cloth: t.cloth, tryOut: t.tryOut }; });
    collect('history_walk', 'panels', HISTORY_SITES, (q) => q.place, (q) => ({ year: q.year, title: site(HISTORY_STORIES, q.id).title }));
    collect('hidden_tigers', 'tigers', TIGER_SITES, (q) => q.zone, (q) => ({ name: q.name }));
    collect('cat_shelters', 'cats', CAT_SITES, (q) => q.place, (q) => ({ name: q.name }));
    collect('lost_and_found', 'lost', LOST_ITEMS, (q) => q.zone, (q) => ({ name: q.name }));

    const stars = (m: Marks, i: number): number => starsFor(SPEED_TRAPS[i]!, m.speed[i]!), sum = (m: Marks): number => SPEED_TRAPS.reduce((n, _, i) => n + stars(m, i), 0);
    const passed = SPEED_TRAPS.findLastIndex((_, i) => now.speed[i]! > before.speed[i]! && stars(now, i) > 0);
    if (passed >= 0) {
      const trap = SPEED_TRAPS[passed]!, got = stars(now, passed);
      const kind = sum(now) === TOTAL_STARS && sum(before) < TOTAL_STARS ? 'all' : got === MAX_STARS && stars(before, passed) < MAX_STARS ? 'star3' : 'record';
      say('speed_trap', kind, kind + ':' + trap.id, trap.name, { kmh: (now.speed[passed]! / 10).toFixed(1), stars: got, total: TOTAL_STARS, traps: TRAP_COUNT });
    }
    if (now.rides > before.rides) say('shuttle_ride', now.rides >= 5 ? 'regular' : 'one', 'ride', near(STOPS).short, { count: now.rides, stops: STOPS.length });

    const medals = (m: Marks, i: number): number => starsOf(COURSES[i]!, m.runs[i]! || null), medalSum = (m: Marks): number => COURSES.reduce((n, _, i) => n + medals(m, i), 0), allMedals = COURSES.length * 3;
    // The title can also come with a run that beats nothing, when a save had all the stars without it.
    const ace = medalSum(now) === allMedals && (now.ace > before.ace || medalSum(before) < allMedals);
    const faster = COURSES.findLastIndex((_, i) => now.runs[i] !== before.runs[i] && medals(now, i) > 0), ran = faster >= 0 ? faster : ace ? FINISHES.indexOf(near(FINISHES)) : -1;
    if (ran >= 0) {
      const course = COURSES[ran]!, got = medals(now, ran), kind = ace ? 'all' : got === 3 && medals(before, ran) < 3 ? 'star3' : 'record';
      say('running_club', kind, kind + ':' + course.id, FINISHES[ran]!.name, { course: course.name, time: clockText(now.runs[ran]!), stars: got, total: allMedals, courses: COURSES.length });
    }
    const tipped = BUSKING_SITES.findLast((q) => ((now.stages & ~before.stages) & (1 << q.index)) !== 0);
    // A second tip leaves no new bit, only a higher count: then it was the stage beside the player.
    const stage = tipped ?? (now.tips > before.tips ? near(BUSKING_SITES.map((q) => ({ at: spot(q), q }))).q : undefined);
    if (stage) {
      const count = countTipped(now.stages), kind = tipped && count === STAGE_COUNT ? 'all' : 'tip';
      say('campus_busking', kind, kind + ':' + stage.id, stage.label, { song: stage.song, count, total: STAGE_COUNT, tips: Math.max(now.tips, count) });
    }
    if (now.rank > before.rank) say('codex_rank', now.rank === CODEX_RANKS.length - 1 ? 'legend' : 'rank', String(now.rank), undefined, { rank: CODEX_RANKS[now.rank]!.title, count: now.codex, total: CODEX_COUNT });

    const won = (m: Marks, i: number): number => driftStars(DRIFT_ZONES[i]!, m.drifts[i]!), wonSum = (m: Marks): number => DRIFT_ZONES.reduce((n, _, i) => n + won(m, i), 0);
    // The first record of a zone and every new star. A few points more are no news.
    const drifted = DRIFT_ZONES.findLastIndex((_, i) => now.drifts[i]! > 0 && (before.drifts[i] === 0 || won(now, i) > won(before, i)));
    if (drifted >= 0) {
      const zone = DRIFT_ZONES[drifted]!, kind = wonSum(now) === DRIFT_STARS ? 'all' : 'record';
      say('drift_zones', kind, kind + ':' + zone.id, zone.place, { zone: zone.name, score: now.drifts[drifted]!.toLocaleString('ko-KR'), total: DRIFT_STARS, zones: ZONE_COUNT }, drifted);
    }
    if (now.deliveries > before.deliveries) {
      const rounds = (m: Marks): number => Math.floor(m.deliveries / REGULAR_EVERY), drop = near(DROP_SPOTS);
      const kind = rounds(now) > rounds(before) ? 'regular' : comboBonus(now.streak) > comboBonus(before.streak) ? 'combo' : before.deliveries === 0 ? 'first' : null;
      if (kind) say('delivery_express', kind, kind, drop.label, { done: now.deliveries, streak: now.streak, drops: DROP_SPOTS.length, hubs: PICKUP_HUBS.length }, DROP_SPOTS.indexOf(drop));
    }
    if (now.fares > before.fares) {
      const stop = near(TAXI_STOPS), reached = (count: (m: Marks) => number, goal: number): boolean => count(before) < goal && count(now) >= goal;
      const kind = reached((m) => m.fares, TITLE_RIDES) ? 'master' : reached((m) => m.fareStreak, TAXI_COMBO) ? 'combo' : 'ride';
      say('taxi_dispatch', kind, kind, stop.label, { done: now.fares, streak: now.fareStreak }, TAXI_STOPS.indexOf(stop));
    }

    const job = JOBS.findLast(([, , reason], i) => now.jobs[i]! > before.jobs[i]! || paid.has(reason))?.[0];
    if (job) say('campus_job', job, job, job === 'press' ? near(PRESS_SITES).name : near(JOB_SPOTS.filter((q) => q.kind === job)).label, {});
    const better = SPORT_SPOTS.findLastIndex((_, i) => now.sports[i] !== before.sports[i]), again = SPORT_SPOTS.findLastIndex((q) => paid.has(SPORTS_REASON + q.kind));
    const sport = SPORT_SPOTS[better >= 0 ? better : again];
    if (sport) {
      const kind = now.all3 > before.all3 ? 'all3' : better >= 0 ? sport.kind : 'again';
      say('campus_sport', kind, kind === 'all3' ? kind : sport.kind, sport.place, { sport: sport.title, record: better >= 0 ? RECORD[sport.kind](now.sports[better]!) : '', total: SPORT_SPOTS.length });
    }
    return cues;
  }
}
