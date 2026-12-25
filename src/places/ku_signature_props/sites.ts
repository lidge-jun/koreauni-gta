/**
 * Placements of the independent GameModule 'ku_signature_props': guard booths, crimson food trucks, Korean postboxes and campus guide kiosks
 * at fourteen spots on the Korea University campus and in the streets of Anam.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole footprint off the
 * carriageway, off the lines on which people walk, and clear of walls, openings of the terrain, water and stairs. The coordinates were searched
 * against public/data/world.json and nav.bin, the furniture of the city generator, the geometry of the landmark models and the placements of
 * the other modules, then frozen here. tests/places/ku_signature_props.test.ts repeats the checks.
 */
export const MODULE_NAME = 'ku_signature_props';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 130;

/** Clearances that every footprint keeps, metres. */
export const MIN_WALL_CLEARANCE_M = 0.6;
/** Width that stays free for people. Half of it lies on each side of a walking line of nav.bin. */
export const MIN_PASSAGE_M = 1.8;
/** From the edge of the carriageway. */
export const MIN_ROAD_CLEARANCE_M = 0.5;
export const MIN_CROSSING_CLEARANCE_M = 1;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_STAIR_CLEARANCE_M = 1;
/** From trees, lamps, furniture and everything that other modules draw. */
export const MIN_PROP_CLEARANCE_M = 0.6;
/** From places that answer E. */
export const MIN_SPOT_CLEARANCE_M = 3;
/** Food trucks from the night stalls of anam_food_stalls. */
export const MIN_STALL_CLEARANCE_M = 25;
/** Kiosks from bulletin boards and signposts. */
export const MIN_BOARD_CLEARANCE_M = 8;

/** Largest difference in height of the ground below one footprint, metres. */
export const MAX_RELIEF_M = 0.12;
/** Largest distance between the ground and the plane on which a food truck stands, metres. */
export const MAX_PLANE_ERROR_M = 0.03;
/** Largest gap allowed below an upright prop, metres. */
export const MAX_FLOAT_M = 0.015;
/** An upright prop stands this far below the lowest ground of its footprint, so that no light shows under it. */
export const SINK_M = 0.01;
/** Height of a raised pavement above the terrain that world.ground() reports. The same as KERB_HEIGHT in src/city/core/data.ts. */
export const PAVEMENT_LIFT_M = 0.13;

export type PropKind = 'guard_booth' | 'food_truck' | 'postbox' | 'guide_kiosk';
export type PropZone =
  | 'main_gate' | 'science_campus' | 'anam_hospital' | 'minju_plaza' | 'hana_square' | 'anam_station' | 'chamsari' | 'beophu' | 'central_plaza' | 'godae_crossing';

export interface PropSpec {
  readonly asset: string;
  /** Size of the model as measured with Box3, metres. It stands on y = 0. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** The side that people use, in the frame of the model: door, slot and screen look towards +z, the serving hatch of the truck towards -x. */
  readonly front: '+z' | '-x';
  /** plane: wheels follow the slope. upright: a thing that was set down plumb and only turns about y. */
  readonly footing: 'plane' | 'upright';
  /** Free ground in front of the used side, metres. */
  readonly openM: number;
}

export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  guard_booth: { asset: 'props.ku_guard_booth', width: 1.902, height: 2.55, depth: 1.9, front: '+z', footing: 'upright', openM: 1.5 },
  food_truck: { asset: 'props.ku_crimson_food_truck', width: 2.497, height: 2.558, depth: 4.6, front: '-x', footing: 'plane', openM: 8 },
  postbox: { asset: 'props.ku_korean_postbox', width: 0.473, height: 1.35, depth: 0.475, front: '+z', footing: 'upright', openM: 1.2 },
  guide_kiosk: { asset: 'props.ku_campus_guide_kiosk', width: 0.937, height: 2.1, depth: 0.547, front: '+z', footing: 'upright', openM: 2 },
};
export const PROP_KINDS: readonly PropKind[] = ['guard_booth', 'food_truck', 'postbox', 'guide_kiosk'];

export interface PropSite {
  readonly id: string;
  readonly kind: PropKind;
  readonly zone: PropZone;
  /** Where it stands, in words. */
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** Radians about y. +z of the model looks towards (sin yaw, cos yaw), -x towards (-cos yaw, sin yaw). */
  readonly yaw: number;
  /** Drawn paving above the terrain, metres. */
  readonly lift: number;
}

export const BOOTH_SITES: readonly PropSite[] = [
  { id: 'guard_booth_01', kind: 'guard_booth', zone: 'main_gate', label: '고려대 정문 북쪽 진입로 옆 보도 가장자리', x: 26.5, z: -0.5, yaw: -2.9, lift: 0 },
  { id: 'guard_booth_02', kind: 'guard_booth', zone: 'science_campus', label: '자연계 캠퍼스 북문 진입로 옆', x: -587.6, z: 245, yaw: -1.4, lift: 0 },
  { id: 'guard_booth_03', kind: 'guard_booth', zone: 'anam_hospital', label: '고대안암병원 정문 서쪽 진입 마당', x: -681.6, z: 194.5, yaw: 0.1, lift: 0 },
];

export const TRUCK_SITES: readonly PropSite[] = [
  { id: 'food_truck_01', kind: 'food_truck', zone: 'minju_plaza', label: '민주광장 서쪽 가장자리', x: -117.25, z: 102, yaw: 2.4, lift: 0 },
  { id: 'food_truck_02', kind: 'food_truck', zone: 'hana_square', label: '하나스퀘어 광장 서쪽', x: -728.75, z: 366, yaw: 2.7, lift: 0 },
];

export const POSTBOX_SITES: readonly PropSite[] = [
  { id: 'postbox_01', kind: 'postbox', zone: 'main_gate', label: '고려대 정문 앞 안암로 보도', x: 23.5, z: 9.75, yaw: -1.372, lift: PAVEMENT_LIFT_M },
  { id: 'postbox_02', kind: 'postbox', zone: 'anam_station', label: '안암역 1번 출구 옆 보도', x: -463.6, z: 201.7, yaw: 0.022, lift: PAVEMENT_LIFT_M },
  { id: 'postbox_03', kind: 'postbox', zone: 'chamsari', label: '참살이길 북쪽 초입 보도', x: -417, z: 255.75, yaw: 1.604, lift: PAVEMENT_LIFT_M },
  { id: 'postbox_04', kind: 'postbox', zone: 'beophu', label: '법후 골목 초입', x: -85.6, z: -372.5, yaw: 2.9, lift: 0 },
  { id: 'postbox_05', kind: 'postbox', zone: 'anam_hospital', label: '고대안암병원 앞 보도', x: -676, z: 209.25, yaw: 0.008, lift: PAVEMENT_LIFT_M },
];

export const KIOSK_SITES: readonly PropSite[] = [
  { id: 'guide_kiosk_01', kind: 'guide_kiosk', zone: 'central_plaza', label: '본관·중앙광장 분기점', x: -114, z: -63.5, yaw: 0.836, lift: 0 },
  { id: 'guide_kiosk_02', kind: 'guide_kiosk', zone: 'minju_plaza', label: '민주광장 북쪽 진입로', x: -95.25, z: 82.75, yaw: -2.302, lift: 0 },
  { id: 'guide_kiosk_03', kind: 'guide_kiosk', zone: 'science_campus', label: '애기능·하나스퀘어 분기점', x: -730.25, z: 407, yaw: -2.626, lift: 0 },
  { id: 'guide_kiosk_04', kind: 'guide_kiosk', zone: 'godae_crossing', label: '안암역에서 정문으로 가는 고대앞사거리 보도', x: -127.75, z: 180, yaw: 0.738, lift: 0 },
];

export const PROP_SITES: readonly PropSite[] = [...BOOTH_SITES, ...TRUCK_SITES, ...POSTBOX_SITES, ...KIOSK_SITES];

/** A point of the footprint in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];

/** Unit direction on the ground in which the used side looks. */
export const frontOf = (s: Pick<PropSite, 'kind' | 'yaw'>): readonly [x: number, z: number] =>
  PROPS[s.kind].front === '-x' ? [-Math.cos(s.yaw), Math.sin(s.yaw)] : [Math.sin(s.yaw), Math.cos(s.yaw)];
