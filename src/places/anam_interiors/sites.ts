import { site as studentUnion } from './generated/student_union.ts';
import { site as memorial418 } from './generated/memorial_418.ts';
import { site as anamStation } from './generated/anam_station.ts';
import { site as shopCu } from './generated/shop_cu.ts';
import { site as shopWaffle } from './generated/shop_waffle.ts';
import { site as shopBunsik } from './generated/shop_bunsik.ts';

export const SITES = [studentUnion, memorial418, anamStation, shopCu, shopWaffle, shopBunsik] as const;
/** The station has no building of its own on the map. It needs its openings in the ground instead. */
export const OPENINGS = { site: anamStation.id, holes: ['anam_exit1', 'anam_exit2', 'anam_exit3', 'anam_exit4'] } as const;
/** For PLACE_BUILDING_IDS in src/contracts/place.ts. */
export const BUILDING_IDS: readonly string[] = SITES.flatMap((s) => s.buildingIds);
