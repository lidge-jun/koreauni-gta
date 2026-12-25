import { site as bakery } from './generated/anam_bakery.ts';
import { site as karaoke } from './generated/chamsari_karaoke.ts';
import type { RoomSite } from './site.ts';

/** The two houses of this lane that people can walk into. */
export const ROOMS: readonly RoomSite[] = [karaoke, bakery];
/** For PLACE_BUILDING_IDS in src/contracts/place.ts. */
export const BUILDING_IDS: readonly string[] = ROOMS.map((r) => r.buildingId);
