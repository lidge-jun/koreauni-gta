/**
 * Smaller places the hosts know besides the eight zones: a bus shelter, a pond, a speed camera. The positions come from the modules that
 * draw these things, so a talk about a place always fits the map.
 */

import { SPEED_TRAPS } from '../../gameplay/anam_speed_traps/catalog.ts';
import { COURSES } from '../../gameplay/campus_running_club/catalog.ts';
import { STOPS } from '../../gameplay/campus_shuttle_travel/catalog.ts';
import { BOARD_SITES } from '../../places/campus_boards/sites.ts';
import { CLOCK_SITES } from '../../places/campus_clocks/sites.ts';
import { TRUCK_SITES } from '../../places/ku_signature_props/sites.ts';
import { SITES as WATER_SITES } from '../../places/water_craft/sites.ts';
import { BIKE_STATIONS, BOOTH_SITES, EXIT_SITES, PATIO_SITES, SHELTER_SITES, STALL_SITES, VIEW_SITES } from '../campus_life_sfx/sites.ts';

export type SpotId =
  | 'anam_station' | 'minju_plaza' | 'law_back' | 'inchon_hill' | 'black_wall' | 'biotope' | 'speed_road'
  | 'club_fair' | 'truck_minju' | 'truck_hana' | 'cafe_patio' | 'ku_station' | 'run_start' | 'bike_station';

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
];

/** Every spot the point lies in. They may overlap. */
export function spotsAt(x: number, z: number, driving: boolean): SpotId[] {
  // Written so that a position that is not a number is nowhere.
  return SPOTS.filter((s) => (driving || !s.driving) && s.at.some((p) => Math.hypot(x - p[0], z - p[1]) <= s.radius)).map((s) => s.id);
}
