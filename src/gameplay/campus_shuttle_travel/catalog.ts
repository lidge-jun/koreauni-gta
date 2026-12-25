/**
 * The six stops of the KU campus shuttle.
 *
 * The coordinates were chosen on public/data/world.json and then measured in the running game: paving under the feet, level ground below
 * the whole ring, off buildings, carriageways, terrain holes and street furniture, and more than 3.5 m away from everything else that E
 * does. tests/gameplay/campus_shuttle_travel.test.ts repeats the checks that need no running city.
 */
export type Spot = readonly [x: number, z: number];

export interface ShuttleStop {
  readonly id: 'main_gate' | 'central_plaza' | 'anam_station' | 'hana_square' | 'hospital' | 'law_back';
  readonly name: string;
  /** Short form for the map, the transit card and narrow places. */
  readonly short: string;
  readonly place: string;
  readonly at: Spot;
  /** Where the player looks on arrival: away from the road, with open ground ahead and no wall or tree at the camera behind. Radians, see contracts/math.ts. */
  readonly yaw: number;
}

const deg = (d: number): number => (d * Math.PI) / 180;

export const STOPS: readonly ShuttleStop[] = [
  { id: 'main_gate', name: '고려대 정문', short: '정문', place: '정문·안암로', at: [-12, 33.5], yaw: deg(75) },
  { id: 'central_plaza', name: '중앙광장·본관', short: '중앙광장', place: '본관 앞길', at: [-123.5, -117], yaw: deg(240) },
  { id: 'anam_station', name: '안암역·참살이길', short: '안암역', place: '참살이길 입구', at: [-371, 197.25], yaw: deg(315) },
  { id: 'hana_square', name: '이공계·하나스퀘어', short: '하나스퀘어', place: '자연계 캠퍼스', at: [-692, 383.5], yaw: deg(0) },
  { id: 'hospital', name: '고대안암병원', short: '안암병원', place: '메디컴플렉스', at: [-688, 201], yaw: deg(345) },
  { id: 'law_back', name: '법학관 후문', short: '법후', place: '법후 골목', at: [-98.5, -399], yaw: deg(105) },
];

/** The order in which the line on the map joins the stops, as indices into STOPS. */
export const LOOP: readonly number[] = [0, 1, 5, 4, 3, 2];

/** Metres around a stop within which E opens the map. */
export const BOARD_RADIUS_M = 3;
/** Distance that a stop keeps from every other place that answers E, metres. */
export const MIN_SPOT_GAP_M = 3.5;
/** Height difference to a stop above which the player is on another floor, metres. */
export const FLOOR_M = 2.4;
export const ARRIVAL_LIFT_M = 0.05;

/** Seconds the transit card is shown before the player is moved. */
export const CARD_S = 0.45;
/** After the move the card stays until the camera has arrived, but no shorter and no longer than this, seconds. */
export const REVEAL_MIN_S = 0.3;
export const REVEAL_MAX_S = 1.2;
/** The camera has arrived when it is this close to the player, metres. Its own arm is 4.2 m long. */
export const CAMERA_NEAR_M = 6;

/** Key of SaveV1.progress: rides so far. */
export const RIDES_KEY = 'shuttle.rides';
export const PROMPT = '고대 순환 셔틀 탑승';

export const CELEBRATIONS: Readonly<Record<number, { readonly title: string; readonly body: string }>> = {
  1: { title: '첫 셔틀 탑승', body: '고대 순환 셔틀을 처음 탔습니다. 여섯 정류장 어디서든 탈 수 있습니다.' },
  5: { title: '셔틀 5회 탑승', body: '이제 기사님이 먼저 인사합니다.' },
};

const gap = (a: Spot, b: Spot): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const LONGEST_M = Math.max(...STOPS.flatMap((a) => STOPS.map((b) => gap(a.at, b.at))));

/** Game minutes of a ride, 3 to 5 by distance. */
export const rideMinutes = (from: ShuttleStop, to: ShuttleStop): number => 3 + Math.round((2 * gap(from.at, to.at)) / LONGEST_M);

/** Rides in a save. Anything that is no count is none. */
export const ridesOf = (value: number | undefined): number => (value !== undefined && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
