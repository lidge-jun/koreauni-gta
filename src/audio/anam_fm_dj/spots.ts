/**
 * Smaller places the hosts know besides the eight zones: a bus shelter, a pond, a speed camera. The positions come from the modules that
 * draw these things, so a talk about a place always fits the map.
 */

import { DRIFT_ZONES, type ZoneId as DriftId } from '../../gameplay/anam_drift_zones/catalog.ts';
import { SPEED_TRAPS } from '../../gameplay/anam_speed_traps/catalog.ts';
import { QUIZ_SPOTS } from '../../gameplay/campus_quiz/catalog.ts';
import { COURSES } from '../../gameplay/campus_running_club/catalog.ts';
import { STOPS } from '../../gameplay/campus_shuttle_travel/catalog.ts';
import { LANTERN_SPANS, type LanternDistrict } from '../../places/anam_night_lanterns/sites.ts';
import { pointOf as beforeSign, ROOF_SIGNS, type Zone as NeonZone, ZONE_LABELS } from '../../places/anam_rooftop_signs/sites.ts';
import { CROSSWALK_SITES } from '../../places/anam_smart_crosswalks/sites.ts';
import { type DesignIndex, MURAL_SITES, pointOf as beforeWall } from '../../places/anam_street_murals/sites.ts';
import { KIOSK_SITES } from '../../places/anam_v4_props_b2/sites.ts';
import { CARPET_SITES, type District, DISTRICT_LABELS } from '../../places/campus_autumn_carpet/sites.ts';
import { BOARD_SITES } from '../../places/campus_boards/sites.ts';
import { AUDIBLE_M, BUSKING_SITES } from '../../places/campus_busking/sites.ts';
import { CLOCK_SITES } from '../../places/campus_clocks/sites.ts';
import { HISTORY_SITES } from '../../places/campus_history_walk/sites.ts';
import { PHOTO_FRAME_SITES, type PhotoFrameId } from '../../places/campus_photo_frames/sites.ts';
import { PROP_SITES, type PropZone } from '../../places/campus_sports_craft/sites.ts';
import { FLAG_SITES } from '../../places/ku_ceremonial_flags/sites.ts';
import { MONOLITH_SITES, type MonolithId } from '../../places/ku_college_monoliths/sites.ts';
import { BOLLARD_SITES, RACK_SITES, TABLE_SITES, UMBRELLA_SITES } from '../../places/ku_plaza_props_b4/sites.ts';
import { TRUCK_SITES } from '../../places/ku_signature_props/sites.ts';
import { SITES as WATER_SITES } from '../../places/water_craft/sites.ts';
import { BIKE_STATIONS, BOOTH_SITES, CAT_SITES, EXIT_SITES, PATIO_SITES, SHELTER_SITES, STALL_SITES, VIEW_SITES } from '../campus_life_sfx/sites.ts';

export type SpotId =
  | 'anam_station' | 'minju_plaza' | 'law_back' | 'inchon_hill' | 'black_wall' | 'biotope' | 'speed_road'
  | 'club_fair' | 'truck_minju' | 'truck_hana' | 'cafe_patio' | 'ku_station' | 'run_start' | 'bike_station'
  | 'arch_plaza' | 'arch_hall' | 'arch_minju' | 'arch_hana' | 'mural_tiger' | 'mural_motto' | 'mural_music' | 'mural_wave'
  | 'neon_goryeodae' | 'neon_chamsari' | 'neon_ogeori' | 'neon_anam' | 'led_crossing' | 'led_gate' | 'led_ogeori' | 'led_ku' | 'led_hospital'
  | 'leaf_gold' | 'leaf_crimson' | 'leaf_plaza' | 'leaf_trail' | 'leaf_woods' | 'flag_row' | 'flag_business'
  | 'name_stone' | 'stone_library' | 'stone_law' | 'stone_future' | 'stone_science' | 'stone_dome'
  | 'tiger_bollard' | 'umbrella_stand' | 'picnic_table' | 'scooter_rack'
  | 'drift_gaeunsa' | 'drift_inchon' | 'drift_ogeori' | 'drift_beophu' | 'lantern_chamsari' | 'lantern_beophu' | 'lantern_anam'
  | 'nokji_field' | 'hwajeong_gym' | 'aegineung' | 'busking_minju' | 'busking_chamsari' | 'busking_hana'
  | 'history_panel' | 'cat_shelter' | 'coffee_kiosk' | 'quiz_spot';

export interface TalkSpot {
  readonly id: SpotId;
  readonly label: string;
  /** World metres, x and z. */
  readonly at: readonly (readonly [x: number, z: number])[];
  /** Metres around each of them. */
  readonly radius: number;
  /** Only a driver is told about it. */
  readonly driving?: boolean;
}

interface Site { readonly id?: string; readonly x: number; readonly z: number }
const all = (list: readonly Site[]): [number, number][] => list.map((q) => [q.x, q.z]);
/** The place of this id. A renamed id must not silence a spot, so it is an error. */
function placed(list: readonly Site[], id: string): [number, number][] {
  const found = list.filter((q) => q.id === id);
  if (!found.length) throw new Error('anam_fm_dj: no site ' + id);
  return all(found);
}
const spot = (id: SpotId, label: string, radius: number, at: TalkSpot['at'], driving = false): TalkSpot => ({ id, label, at, radius, driving });
/** Centreline of a drift zone. */
const course = (id: DriftId): TalkSpot['at'] => DRIFT_ZONES.find((q) => q.id === id)!.points.map((p) => [p[0], p[1]]);
/** The ground below the middle of each string of lanterns. */
const below = (district: LanternDistrict): TalkSpot['at'] => LANTERN_SPANS.filter((q) => q.district === district).map((q) => [(q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2]);
const sports = (zone: PropZone): TalkSpot['at'] => all(PROP_SITES.filter((q) => q.zone === zone));
/** Where people stand to look at the murals of a design, and in the street below the signs of a quarter, metres before the wall. */
const before = (design: DesignIndex): TalkSpot['at'] => MURAL_SITES.filter((q) => q.design === design).map((q) => beforeWall(q, 0, 4));
const under = (id: SpotId, zone: NeonZone): TalkSpot => spot(id, ZONE_LABELS[zone] + ' 옥상 간판', 30, ROOF_SIGNS.filter((q) => q.zone === zone).map((q) => beforeSign(q, 0, 8)));
const arch = (id: SpotId, site: PhotoFrameId): TalkSpot => spot(id, PHOTO_FRAME_SITES.find((q) => q.id === site)!.title + ' 포토 아치', 16, placed(PHOTO_FRAME_SITES, site));
const stone = (id: SpotId, site: MonolithId): TalkSpot => spot(id, MONOLITH_SITES.find((q) => q.id === site)!.name + ' 표지석', 14, placed(MONOLITH_SITES, site));
/** Middles of the crossings whose id begins with one of these. As above, an id that is gone is an error. */
const crossings = (...ids: string[]): TalkSpot['at'] => ids.flatMap((id) => {
  const found = CROSSWALK_SITES.filter((q) => q.id.startsWith(id));
  if (!found.length) throw new Error('anam_fm_dj: no crossing ' + id);
  return found.map((q) => q.at);
});
/** The trees that have shed the leaves. */
const trees = (kind: 'ginkgo' | 'maple'): TalkSpot['at'] => all(CARPET_SITES.map((q) => q.tree).filter((q) => q.kind === kind));
const leaves = (id: SpotId, district: District): TalkSpot => spot(id, DISTRICT_LABELS[district] + ' 낙엽', 12, all(CARPET_SITES.filter((q) => q.district === district).map((q) => q.tree)));

export const SPOTS: readonly TalkSpot[] = [
  spot('anam_station', '안암역', 42, [
    ...placed(SHELTER_SITES, 'anam_station'), ...placed(STALL_SITES, 'tent_anam_station'), ...STOPS.filter((q) => q.id === 'anam_station').map((q) => q.at),
  ]),
  spot('minju_plaza', '민주광장', 45, [...placed(CLOCK_SITES, 'minju_plaza'), ...placed(BOARD_SITES, 'minju_plaza')]),
  spot('law_back', '법후 초입', 45, placed(STALL_SITES, 'bunsik_beophu')),
  spot('inchon_hill', '인촌기념관 언덕', 45, [...placed(VIEW_SITES, 'inchon_hill'), ...placed(WATER_SITES, '786079695')]),
  spot('black_wall', '검은벽 인공폭포', 38, placed(WATER_SITES, '786081237')),
  spot('biotope', '육생비오톱', 30, placed(WATER_SITES, '802936071')),
  spot('speed_road', '스피드 단속 구간', 70, SPEED_TRAPS.map((t) => t.at), true),
  spot('club_fair', '동아리 박람회', 25, all(BOOTH_SITES)),
  spot('truck_minju', '민주광장 푸드트럭', 25, placed(TRUCK_SITES, 'food_truck_01')),
  spot('truck_hana', '하나스퀘어 푸드트럭', 25, placed(TRUCK_SITES, 'food_truck_02')),
  spot('cafe_patio', '카페 테라스', 22, all(PATIO_SITES)),
  spot('ku_station', '고려대역', 40, all(EXIT_SITES.filter((q) => q.station === 'korea_univ').map((q) => q.stairs))),
  spot('run_start', '러닝 크루 출발점', 20, COURSES.map((c) => c.start)),
  spot('bike_station', '따릉이 대여소', 18, all(BIKE_STATIONS)),
  // Version 5. The spots of version 4 stay the last ones.
  arch('arch_plaza', 'central_plaza'),
  arch('arch_hall', 'main_hall'),
  arch('arch_minju', 'minju_square'),
  arch('arch_hana', 'hana_square'),
  spot('mural_tiger', '호랑이 벽화', 18, before(0)),
  spot('mural_motto', '자유·정의·진리 벽화', 18, before(1)),
  spot('mural_music', '음악과 커피 벽화', 18, before(2)),
  spot('mural_wave', '크림슨 물결 벽화', 18, before(3)),
  under('neon_goryeodae', 'goryeodae_ro'),
  under('neon_chamsari', 'chamsari'),
  under('neon_ogeori', 'ogeori'),
  under('neon_anam', 'anam_ro'),
  spot('led_crossing', '바닥신호등 횡단보도', 18, crossings('')),
  spot('led_gate', '정문 앞 바닥신호등', 18, crossings('main_gate')),
  spot('led_ogeori', '안암오거리 바닥신호등', 18, crossings('anam_ogeori')),
  spot('led_ku', '고려대역 바닥신호등', 18, crossings('ku_station_north', 'ku_station_exit')),
  spot('led_hospital', '안암병원 바닥신호등', 18, crossings('anam_hospital')),
  spot('leaf_gold', '은행잎 카펫', 12, trees('ginkgo')),
  spot('leaf_crimson', '단풍잎 카펫', 12, trees('maple')),
  leaves('leaf_plaza', 'central_plaza'),
  leaves('leaf_trail', 'squirrel_trail'),
  leaves('leaf_woods', 'aegi_woods'),
  spot('flag_row', '의전 게양대', 20, all(FLAG_SITES)),
  spot('flag_business', '경영대학 광장 게양대', 20, placed(FLAG_SITES, 'business')),
  spot('name_stone', '단과대 표지석', 14, all(MONOLITH_SITES)),
  stone('stone_library', 'central_library'),
  stone('stone_law', 'school_of_law'),
  stone('stone_future', 'sk_future_hall'),
  stone('stone_science', 'science_library'),
  stone('stone_dome', 'tiger_dome'),
  spot('tiger_bollard', '호랑이 볼라드', 12, all(BOLLARD_SITES)),
  spot('umbrella_stand', '우산 거치대', 12, all(UMBRELLA_SITES)),
  spot('picnic_table', '야외 테이블', 12, all(TABLE_SITES)),
  spot('scooter_rack', '킥보드 거치대', 14, all(RACK_SITES)),
  spot('drift_gaeunsa', '개운사길 드리프트 존', 14, course('gaeunsa_hairpin'), true),
  spot('drift_inchon', '이공계 언덕 드리프트 존', 14, course('inchon_hill_bend'), true),
  spot('drift_ogeori', '안암오거리 드리프트 존', 18, course('anam_ogeori_corner'), true),
  spot('drift_beophu', '법후 드리프트 존', 14, course('beophu_s_curve'), true),
  spot('lantern_chamsari', '참살이길 초롱 골목', 28, below('chamsari')),
  spot('lantern_beophu', '법후 초롱 골목', 28, below('beophu')),
  spot('lantern_anam', '안암역 초롱 골목', 28, below('godae_ap')),
  spot('nokji_field', '녹지운동장', 32, sports('nokji_field')),
  spot('hwajeong_gym', '화정체육관 앞뜰', 24, sports('hwajeong_gym')),
  spot('aegineung', '애기능 계단', 20, sports('aegineung')),
  spot('busking_minju', '민주광장 버스킹 무대', AUDIBLE_M, placed(BUSKING_SITES, 'minju_square')),
  spot('busking_chamsari', '참살이길 버스킹 코너', AUDIBLE_M, placed(BUSKING_SITES, 'chamsari_corner')),
  spot('busking_hana', '하나스퀘어 버스킹 무대', AUDIBLE_M, placed(BUSKING_SITES, 'hana_square')),
  spot('history_panel', '역사 산책 패널', 18, all(HISTORY_SITES)),
  spot('cat_shelter', '길고양이 급식소', 18, all(CAT_SITES)),
  spot('coffee_kiosk', '커피 키오스크', 18, all(KIOSK_SITES)),
  spot('quiz_spot', '상식 퀴즈 물음표', 18, QUIZ_SPOTS.map((q) => q.at)),
];

/** Every spot the point lies in. They may overlap. */
export function spotsAt(x: number, z: number, driving: boolean): SpotId[] {
  // Written so that a position that is not a number is nowhere.
  return SPOTS.filter((s) => (driving || !s.driving) && s.at.some((p) => Math.hypot(x - p[0], z - p[1]) <= s.radius)).map((s) => s.id);
}
