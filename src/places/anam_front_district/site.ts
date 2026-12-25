import type { LandmarkSite } from '../hana_sci/site.ts';

export { anchorsOf, floorsOf, readCollision, toGame as toMap, toSite } from '../hana_sci/site.ts';
/** Written by the build. x runs along the front from right to left as seen from the street, z leads into the building, y is the absolute height. */
export interface RoomSite extends LandmarkSite {
  buildingId: string;
  /** lamps for people in the room, in the frame of the site */ lamps: readonly { at: readonly [number, number, number]; colour: number; power: number; reach: number }[];
  /** ways through the room, x and z in the frame of the site: the open door, a round, the farthest corner. The tests walk them. */ walk: { door: readonly number[]; stops: readonly (readonly number[])[]; far: readonly number[] };
}
