/**
 * Placements of the independent GameModule 'anam_parked_fleet': five Seoul taxis and six delivery scooters that stand parked around the campus.
 *
 * The vehicles carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole body off the
 * carriageway, off the lanes of the simulated traffic and off the lines on which people walk. The coordinates were searched against
 * public/data/world.json and nav.bin (outlines, roadways, footpaths, crossings, stairs, openings, water), the furniture of the city generator,
 * the placements of the other modules and the points of public/content, then frozen here.
 * tests/places/anam_parked_fleet.test.ts repeats the checks.
 */
export const MODULE_NAME = 'anam_parked_fleet';

/** Horizontal distance from the camera beyond which a vehicle is left out, metres. */
export const CULL_DISTANCE_M = 120;

/** Clearances that every body keeps, metres. */
export const MIN_PASSAGE_M = 1.8;
/** From the edge of the carriageway. */
export const MIN_ROAD_CLEARANCE_M = 0.15;
/** From the middle of any lane of the simulated traffic. The widest vehicle reaches 1.25 m to its side. */
export const MIN_LANE_CLEARANCE_M = 2.2;
export const MIN_CROSSING_CLEARANCE_M = 1;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_STAIR_CLEARANCE_M = 1;
export const MIN_PROP_CLEARANCE_M = 0.35;
/** From places that answer E and from the people and items of the missions. */
export const MIN_SPOT_CLEARANCE_M = 1.3;
/** Largest distance between a tyre and the drawn ground, metres. */
export const MAX_WHEEL_GAP_M = 0.04;
/** Height of a raised pavement above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;

export type VehicleKind = 'taxi' | 'scooter';
export type FleetZone = 'anam_station' | 'korea_univ_station' | 'anam_hospital' | 'chamsari' | 'beophu' | 'godae_front' | 'anam_ogeori';

export interface VehicleSpec {
  readonly asset: string;
  /** Size of the model, metres. The front looks towards +z, the wheels stand on y = 0. */
  readonly length: number;
  readonly width: number;
  readonly height: number;
  /** Where the tyres touch the ground: half the track, and half the wheelbase. A scooter has both wheels in the middle. */
  readonly halfTrack: number;
  readonly halfBase: number;
}
export const VEHICLES: Readonly<Record<VehicleKind, VehicleSpec>> = {
  taxi: { asset: 'props.ku_seoul_taxi', length: 4.75, width: 2.03, height: 1.64, halfTrack: 0.8, halfBase: 1.4 },
  scooter: { asset: 'props.ku_delivery_scooter', length: 1.85, width: 0.75, height: 1.25, halfTrack: 0, halfBase: 0.65 },
};

export interface FleetSite {
  readonly id: string;
  readonly kind: VehicleKind;
  readonly zone: FleetZone;
  /** Where it stands, in words. */
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** Radians about y. The front looks towards (sin yaw, cos yaw). */
  readonly yaw: number;
  /** Drawn paving above the terrain, metres. */
  readonly lift: number;
}

type Row = readonly [zone: FleetZone, label: string, x: number, z: number, yaw: number, lift: number];
const TAXI_ROWS: readonly Row[] = [
  ['anam_station', '안암역 4번 출구 옆 고려대로22길 갓길', -464.8, 245.2, 0.056, 0],
  ['korea_univ_station', '고려대역 4번 출구 옆 고산자로62길 갓길', 239.2, -146.2, 0.019, 0],
  ['anam_hospital', '고대안암병원 메디컴플렉스 앞 하차 순환로 갓길', -617.8, 41.6, -0.683, 0],
  ['chamsari', '참살이길 북쪽 입구 보도 갓길', -416.54, 262, -3.108, PAVEMENT_LIFT_M],
  ['beophu', '법후 입구 노면 주차장', -96.3, -381.7, 0.333, 0],
];
const SCOOTER_ROWS: readonly Row[] = [
  ['chamsari', '참살이길 북쪽 상가 앞', -416.63, 274.79, -3.108, PAVEMENT_LIFT_M],
  ['chamsari', '참살이길 가운데 상가 앞', -414.1, 348.8, -3.11, PAVEMENT_LIFT_M],
  ['godae_front', '고대앞 제기로5길 식당가 동쪽', 89.77, 36.15, 0.981, 0],
  ['godae_front', '고대앞 제기로5길 식당가 서쪽', 52.24, 84.53, -0.71, 0],
  ['beophu', '법후 종암로5길 상가 앞', -66.86, -402.05, 1.931, 0],
  ['anam_ogeori', '안암오거리 서쪽 상가 골목', -453.89, 606.15, 1.196, 0],
];
const sites = (kind: VehicleKind, rows: readonly Row[]): readonly FleetSite[] =>
  rows.map(([zone, label, x, z, yaw, lift], i) => ({ id: kind + '_' + String(i + 1).padStart(2, '0'), kind, zone, label, x, z, yaw, lift }));

export const TAXI_SITES = sites('taxi', TAXI_ROWS);
export const SCOOTER_SITES = sites('scooter', SCOOTER_ROWS);
export const FLEET_SITES: readonly FleetSite[] = [...TAXI_SITES, ...SCOOTER_SITES];
