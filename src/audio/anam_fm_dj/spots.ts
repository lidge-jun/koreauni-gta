/**
 * Smaller places the hosts know besides the eight zones: a bus shelter, a pond, a speed camera. The positions come from the modules that
 * draw these things, so a talk about a place always fits the map.
 */

import { SPEED_TRAPS } from '../../gameplay/anam_speed_traps/catalog.ts';
import { STOPS } from '../../gameplay/campus_shuttle_travel/catalog.ts';
import { SHELTER_SITES } from '../../places/anam_bus_shelters/sites.ts';
import { STALL_SITES } from '../../places/anam_food_stalls/sites.ts';
import { BOARD_SITES } from '../../places/campus_boards/sites.ts';
import { CLOCK_SITES } from '../../places/campus_clocks/sites.ts';
import { VIEW_SITES } from '../../places/campus_viewpoints/sites.ts';
import { SITES as WATER_SITES } from '../../places/water_craft/sites.ts';

export type SpotId = 'anam_station' | 'minju_plaza' | 'law_back' | 'inchon_hill' | 'black_wall' | 'biotope' | 'speed_road';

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

/** Places of these ids in one list. A renamed id must not silence a spot, so it is an error. */
function placed(list: readonly { readonly id: string; readonly x: number; readonly z: number }[], ...ids: string[]): [number, number][] {
  return ids.map((id) => {
    const site = list.find((q) => q.id === id);
    if (!site) throw new Error('anam_fm_dj: no site ' + id);
    return [site.x, site.z];
  });
}

export const SPOTS: readonly TalkSpot[] = [
  {
    id: 'anam_station', label: '안암역', radius: 42,
    at: [...placed(SHELTER_SITES, 'anam_station'), ...placed(STALL_SITES, 'tent_anam_station'), ...STOPS.filter((q) => q.id === 'anam_station').map((q) => q.at)],
  },
  { id: 'minju_plaza', label: '민주광장', radius: 45, at: [...placed(CLOCK_SITES, 'minju_plaza'), ...placed(BOARD_SITES, 'minju_plaza')] },
  { id: 'law_back', label: '법후 초입', radius: 45, at: placed(STALL_SITES, 'bunsik_beophu') },
  { id: 'inchon_hill', label: '인촌기념관 언덕', radius: 45, at: [...placed(VIEW_SITES, 'inchon_hill'), ...placed(WATER_SITES, '786079695')] },
  { id: 'black_wall', label: '검은벽 인공폭포', radius: 38, at: placed(WATER_SITES, '786081237') },
  { id: 'biotope', label: '육생비오톱', radius: 30, at: placed(WATER_SITES, '802936071') },
  { id: 'speed_road', label: '스피드 단속 구간', radius: 70, at: SPEED_TRAPS.map((t) => t.at), driving: true },
];

/** Every spot the point lies in. They may overlap. */
export function spotsAt(x: number, z: number, driving: boolean): SpotId[] {
  // Written so that a position that is not a number is nowhere.
  return SPOTS.filter((s) => (driving || !s.driving) && s.at.some((p) => Math.hypot(x - p[0], z - p[1]) <= s.radius)).map((s) => s.id);
}
