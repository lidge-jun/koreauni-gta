/**
 * Placements of the independent GameModule 'ku_campus_props_b9': parasol sets before cafes, fire hydrants and utility boxes along the kerbs of
 * Anam, and stone planter urns at the edges of the squares of Korea University.
 *
 * The props carry no collider, so nothing in the game would steer around them. Every spot therefore keeps the whole footprint off the
 * carriageway, off the lines on which people walk, and clear of doors, openings of the terrain, water and stairs. The coordinates were searched
 * against world.json and nav.bin of the deployed game, the ground, houses and furniture that the city generator draws, the models and collision
 * meshes of the landmarks, the geometry of the other modules and the points of public/content, then frozen here.
 * tests/places/ku_campus_props_b9.test.ts repeats the checks.
 */
export const MODULE_NAME = 'ku_campus_props_b9';

/** Horizontal distance from the camera beyond which a prop is left out, metres. */
export const CULL_DISTANCE_M = 130;

/** Width that stays free for people. Half of it lies on each side of a walking line of nav.bin, all of it before a used side. */
export const MIN_PASSAGE_M = 1.8;
/** From the edge of the carriageway. */
export const MIN_ROAD_CLEARANCE_M = 0.35;
/** Hydrants and utility boxes stand beside the kerb: this far from the carriageway at most. */
export const MAX_KERB_DISTANCE_M = 1.6;
export const MIN_CROSSING_CLEARANCE_M = 1.5;
export const MIN_HOLE_CLEARANCE_M = 1.5;
export const MIN_WATER_CLEARANCE_M = 1.5;
export const MIN_STAIR_CLEARANCE_M = 1;
/** From the door of a landmark or of a surveyed shop. */
export const MIN_DOOR_CLEARANCE_M = 3;
/** From trees, lamps, poles and furniture of the city, and from the collision meshes of the landmarks. */
export const MIN_PROP_CLEARANCE_M = 0.8;
/** From everything that other modules place. */
export const MIN_MODULE_CLEARANCE_M = 2;
/** From places that answer E. */
export const MIN_SPOT_CLEARANCE_M = 2.5;
/** Between the footprints of two props of this module. */
export const MIN_OWN_CLEARANCE_M = 2.5;
/** From one hydrant to the next, also to those that world_impacts places along the main streets. */
export const MIN_HYDRANT_SPACING_M = 30;

/** Largest difference in height of the ground below one footprint, metres. */
export const MAX_RELIEF_M = 0.12;
/** Steepest ground below a footprint, as rise over run. */
export const MAX_SLOPE = 0.05;
/** Largest distance between the drawn ground and the base of a prop, metres. */
export const MAX_GAP_M = 0.03;

export type PropKind = 'cafe_parasol' | 'fire_hydrant' | 'stone_planter' | 'utility_box';
export type PropZone =
  | 'anam' | 'chamsari' | 'jegi' | 'beophu' | 'godae_ap' | 'ogeori' | 'hospital'
  | 'main_hall' | 'central_plaza' | 'business_plaza' | 'inchon_hall' | 'hana_square';

export interface PropSpec {
  readonly asset: string;
  /** Size of the model as measured with Box3, metres. It stands on y = 0, centred on x and z, and its front looks towards +z. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** plane: leans with the slope. upright: street furniture that was set plumb and only turns about y. */
  readonly footing: 'plane' | 'upright';
  /** Least distance from the footprint to a wall, metres. */
  readonly wall: number;
}

/** The open side of the parasol set, the outlet and the lettering of the hydrant and the doors of the utility box are their fronts. The urn is alike on all sides. */
export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  cafe_parasol: { asset: 'props.ku_anam_cafe_parasol_set', width: 1.962, height: 2.35, depth: 1.962, footing: 'plane', wall: 0.5 },
  fire_hydrant: { asset: 'props.ku_korean_street_fire_hydrant', width: 0.501, height: 0.92, depth: 0.411, footing: 'upright', wall: 1.8 },
  stone_planter: { asset: 'props.ku_campus_stone_planter_urn', width: 0.985, height: 1.35, depth: 0.945, footing: 'plane', wall: 1.8 },
  utility_box: { asset: 'props.ku_korean_street_utility_box', width: 1.187, height: 1.35, depth: 0.657, footing: 'upright', wall: 1.8 },
};
export const PROP_KINDS: readonly PropKind[] = ['cafe_parasol', 'fire_hydrant', 'stone_planter', 'utility_box'];

export interface PropSite {
  readonly id: string;
  readonly kind: PropKind;
  readonly zone: PropZone;
  /** Where it stands, in words. */
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** Radians about y. The front looks towards (sin yaw, cos yaw). */
  readonly yaw: number;
  /** Drawn paving above the terrain, metres. */
  readonly lift: number;
}

type Row = readonly [zone: PropZone, label: string, x: number, z: number, yaw: number, lift: number];
const sites = (kind: PropKind, rows: readonly Row[]): readonly PropSite[] =>
  rows.map(([zone, label, x, z, yaw, lift], i) => ({ id: kind + '_' + String(i + 1).padStart(2, '0'), kind, zone, label, x, z, yaw, lift }));

export const PARASOL_SITES = sites('cafe_parasol', [
  ['anam', '안암 고려대로22길, 카페안암동 창가 앞', -462.75, 265.25, -1.53, 0],
  ['chamsari', '참살이길 서쪽 골목, 와플앨리 건너편 포장 마당', -448.5, 516.5, 2.956, 0],
  ['jegi', '제기로 북쪽 보도, 카페 만유경 앞', 14.25, 186.75, 0.064, 0.13],
  ['beophu', '법후 북악산로, 카페 테라스 옆 포장 마당', 141.25, -481, -0.014, 0],
  ['godae_ap', '고대앞 제기로5길, 카페 loot 앞 길가', 86.5, 42, 0.982, 0],
]);
export const HYDRANT_SITES = sites('fire_hydrant', [
  ['chamsari', '참살이길 북쪽 입구, 서편 보도 가장자리', -422.75, 254.75, 1.605, 0.13],
  ['jegi', '제기로 남쪽 보도 가장자리', 73.5, 200.5, -3.089, 0.13],
  ['beophu', '법후 북악산로 보도 가장자리', -16, -376.5, -2.64, 0.13],
  ['ogeori', '안암오거리 동편, 약령시로 보도 가장자리', -371, 623, 2.243, 0.016],
  ['hospital', '안암병원 앞 고려대로 보도 가장자리', -600, 232.5, -3.1, 0.016],
]);
export const PLANTER_SITES = sites('stone_planter', [
  ['main_hall', '본관 앞길 석재 포장 가장자리', -165, -112, -2.319, 0],
  ['central_plaza', '중앙광장 남쪽 산책로 옆 잔디 가장자리', -26, 26.5, 0.517, 0],
  ['business_plaza', '경영대학 광장 서쪽 석재 포장 가장자리', 12.25, -225, 2.357, 0],
  ['inchon_hall', '인촌기념관 북쪽 석재 마당 가장자리', -310, -127, 0.147, 0],
  ['hana_square', '하나스퀘어 광장 남쪽 석재 포장 가장자리', -712, 393, 0.516, 0],
]);
export const BOX_SITES = sites('utility_box', [
  ['anam', '안암역 남쪽 고려대로24길 동편 보도 가장자리', -415.5, 299.5, 1.605, 0.13],
  ['chamsari', '참살이길 남쪽 동편 보도 가장자리', -407.5, 531, 1.609, 0.13],
  ['beophu', '법후 입구 북악산로 보도 가장자리', 72, -436.25, 0.617, 0.13],
  ['ogeori', '안암오거리 서편, 안암로 보도 가장자리', -435, 652.25, 1.398, 0.13],
  ['hospital', '안암병원 진입로 석재 보도 가장자리', -642, 186.75, 1.942, 0],
]);
export const PROP_SITES: readonly PropSite[] = [...PARASOL_SITES, ...HYDRANT_SITES, ...PLANTER_SITES, ...BOX_SITES];

/** A point of the footprint in the game: u along +x of the model, v along +z. */
export const pointOf = (s: Pick<PropSite, 'x' | 'z' | 'yaw'>, u: number, v: number): readonly [x: number, z: number] =>
  [s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw)];
