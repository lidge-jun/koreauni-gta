/**
 * Placements and rules of the independent GameModule 'campus_bike_stations': six Seoul public bike stations around the campus.
 *
 * The stations carry no collider, so nothing in the game would steer around them. The coordinates were searched on public/data/world.json and
 * nav.bin (outlines, doors, roadways, crossings, footpaths, stairs, openings, water, slope), the paving that the city generator really draws, its
 * furniture, what the other modules put near the ground and every spot that answers E, then frozen here. World.ground() calls lawns and asphalt
 * beside the campus 'sidewalk', so the drawn material decides. tests/places/campus_bike_stations.test.ts repeats the checks.
 *
 * Frame of a station: u runs to the right of the person who takes a bike, v towards that person. The rail stands at the back.
 */
export const MODULE_NAME = 'campus_bike_stations';
export const BIKE_ASSET = 'props.ku_ddareungi_bike';
/** Signature green of the service. */
export const GREEN = '#2db400';

/** Horizontal distance from the camera beyond which a station is left out, metres. */
export const CULL_DISTANCE_M = 120;
/** Rail, pillar and signs. The bikes come on top, one for every clone. */
export const MAX_DRAW_CALLS = 3;
export const BIKES_PER_STATION = 3;

/** Half width and half depth of a station with its bikes, metres. */
export const HALF_W_M = 1.8;
export const HALF_D_M = 0.9;
/** Middle of each of the four docks. */
export const DOCK_U_M = [-0.78, -0.06, 0.66, 1.38] as const;
/** Middle of the model of a bike. Its front tyre then ends 5 cm before the docking post. */
export const BIKE_V_M = 0.085;
export const KIOSK_U_M = -1.53;
export const KIOSK_V_M = -0.72;
/** Size of the model, metres. Its front looks towards +z and its tyres stand on y = 0. */
export const BIKE_SIZE_M = { width: 0.587, height: 1.042, length: 1.53 } as const;
/** Where the tyres touch the ground, along the model. */
export const TYRES_M = { front: 0.475, back: -0.455 } as const;

/** Clearances that every station keeps, metres. */
export const MIN_WALL_CLEARANCE_M = 2;
export const MIN_ROAD_CLEARANCE_M = 0.6;
/** From the middle of any lane of the simulated traffic. */
export const MIN_LANE_CLEARANCE_M = 2.2;
export const MIN_CROSSING_CLEARANCE_M = 1.5;
/** Free passage. Half of it on each side of every line on which people walk. */
export const MIN_PASSAGE_M = 1.8;
export const MIN_HOLE_CLEARANCE_M = 2;
export const MIN_WATER_CLEARANCE_M = 2;
export const MIN_STAIR_CLEARANCE_M = 1;
export const MIN_PROP_CLEARANCE_M = 0.5;
/** From every spot of world_interactions. */
export const MIN_SPOT_CLEARANCE_M = 3;
/** From the stops of the campus shuttle and from the viewpoints. */
export const MIN_STOP_CLEARANCE_M = 3.5;
/** Largest distance between a tyre and the drawn ground, metres. */
export const MAX_WHEEL_GAP_M = 0.02;
/** Height of a raised pavement above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;

export type StationZone = 'anam_station' | 'main_gate' | 'korea_univ_station' | 'hana_square' | 'hospital' | 'law_back';

export interface BikeStation {
  readonly id: StationZone;
  /** As printed on the sign. */
  readonly number: string;
  readonly name: string;
  /** Where it stands, in words. */
  readonly place: string;
  readonly x: number;
  readonly z: number;
  /** Radians about y. Bikes are taken out towards (sin yaw, cos yaw). */
  readonly yaw: number;
  /** Drawn paving above the terrain, metres. */
  readonly lift: number;
  /** The dock without a bike, 0 to 3. */
  readonly empty: number;
}

/** The order is that of the names in the atlas. */
export const BIKE_STATIONS: readonly BikeStation[] = [
  { id: 'anam_station', number: '#1304', name: '안암역 앞', place: '안암역 4번 출구 옆 고려대로22길 길가 포장면', x: -460, z: 244, yaw: 0.001, lift: 0, empty: 2 },
  { id: 'main_gate', number: '#1308', name: '고려대 정문', place: '정문 앞 안암로 보도 뒤 잔디 가장자리', x: 5.875, z: 26.625, yaw: 0.9, lift: 0, empty: 0 },
  { id: 'korea_univ_station', number: '#1312', name: '고려대역 앞', place: '고려대역 3번 출구 옆 높인 보도', x: 208.6, z: -260.6, yaw: 1.537, lift: PAVEMENT_LIFT_M, empty: 3 },
  { id: 'hana_square', number: '#1315', name: '하나스퀘어 앞', place: '하나스퀘어 북쪽 진입로 옆 석재 포장', x: -742, z: 354.5, yaw: 0.521, lift: 0, empty: 1 },
  { id: 'hospital', number: '#1319', name: '고대안암병원 앞', place: '메디컴플렉스 앞 보도블록 광장', x: -606, z: 50, yaw: 5.236, lift: 0.022, empty: 2 },
  { id: 'law_back', number: '#1322', name: '법학관 후문', place: '법후 종암로5길 보도 안쪽 포장면', x: -104.5, z: -457, yaw: 2.975, lift: 0, empty: 1 },
];

/** A point of a station on the map. */
export const pointOf = (s: Pick<BikeStation, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
